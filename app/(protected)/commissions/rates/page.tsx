'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { fetchWithAuth } from '@/lib/fetchWithAuth'
import { formatDisplayDate } from '@/lib/displayDate'
import {
  isCommissionSchedule,
  STANDARD_RATE,
  type CommissionSchedule,
} from '@/lib/commissionRates'

type Contact = {
  id: string
  company_name: string | null
  first_name: string | null
  last_name: string | null
}

type Artwork = {
  id: string
  title: string | null
  date_acquisition: string
  artist: { first_name: string | null; last_name: string | null } | null
  artwork_proposals: { contact: Contact | null }[]
}

type RecipientSchedule = Omit<CommissionSchedule, 'effectiveFrom'> & {
  contact_id: string
  calendar_year: number
  effective_from: string
}

type RecipientOverride = {
  artwork_id: string
  contact_id: string
  rate: number
}

type OverrideRow = {
  artwork: Artwork
  contact: Contact
  key: string
  rate: number | undefined
}

function contactLabel(contact: Contact) {
  return contact.company_name || [contact.first_name, contact.last_name].filter(Boolean).join(' ') || '—'
}

function artistLabel(artwork: Artwork) {
  return [artwork.artist?.first_name, artwork.artist?.last_name].filter(Boolean).join(' ')
}

function proposedToContacts(artwork: Artwork) {
  const contacts = new Map<string, Contact>()
  for (const proposal of artwork.artwork_proposals ?? []) {
    if (proposal.contact) contacts.set(proposal.contact.id, proposal.contact)
  }
  return [...contacts.values()]
}

function recipientKey(artworkId: string, contactId: string) {
  return `${artworkId}:${contactId}`
}

function formatRateInput(rate: number | undefined) {
  if (rate === undefined || rate === 0) return ''
  return String(Number((rate * 100).toFixed(2)))
}

function formatThreshold(value: number) {
  if (!Number.isFinite(value)) return ''
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value)
}

export default function CommissionRatesPage() {
  const [artworks, setArtworks] = useState<Artwork[]>([])
  const [schedules, setSchedules] = useState<RecipientSchedule[]>([])
  const [overrides, setOverrides] = useState<RecipientOverride[]>([])
  const [draftSchedules, setDraftSchedules] = useState<Record<string, CommissionSchedule>>({})
  const [thresholdDrafts, setThresholdDrafts] = useState<Record<string, string>>({})
  const [draftRates, setDraftRates] = useState<Record<string, string>>({})
  const [year, setYear] = useState('')
  const [proposedToId, setProposedToId] = useState('all')
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    let timeout: ReturnType<typeof setTimeout>

    async function load() {
      setLoading(true)
      setLoadFailed(false)
      setError('')
      try {
        await Promise.race([
          loadData(),
          new Promise<never>((_, reject) => {
            timeout = setTimeout(() => {
              controller.abort()
              reject(new Error('Loading commission rates timed out. Please try again.'))
            }, 30_000)
          }),
        ])
      } catch (loadError) {
        if (cancelled) return
        console.error('LOAD COMMISSION RATES ERROR:', loadError)
        setError(loadError instanceof Error ? loadError.message : 'Unable to load commission rates.')
        setLoadFailed(true)
      } finally {
        clearTimeout(timeout)
        if (!cancelled) setLoading(false)
      }
    }

    async function loadData() {
      const [artworksResponse, schedulesResponse] = await Promise.all([
        fetchWithAuth('/api/commissions', { signal: controller.signal }),
        fetchWithAuth('/api/commission-schedules', { signal: controller.signal }),
      ])
      if (cancelled || controller.signal.aborted) return
      if (
        !artworksResponse.headers.get('content-type')?.includes('application/json') ||
        !schedulesResponse.headers.get('content-type')?.includes('application/json')
      ) {
        throw new Error('Unable to load commission rates: the server returned an unexpected response.')
      }
      const artworkPayload = (await artworksResponse.json()) as {
        artworks?: Artwork[]
        error?: string
      }
      const schedulePayload = (await schedulesResponse.json()) as {
        schedules?: RecipientSchedule[]
        overrides?: RecipientOverride[]
        error?: string
      }
      if (cancelled || controller.signal.aborted) return
      if (!artworksResponse.ok) {
        throw new Error(artworkPayload.error ?? `Unable to load artworks (HTTP ${artworksResponse.status}).`)
      }
      if (!schedulesResponse.ok) {
        throw new Error(schedulePayload.error ?? `Unable to load commission rates (HTTP ${schedulesResponse.status}).`)
      }
      if (
        !Array.isArray(artworkPayload.artworks) ||
        !Array.isArray(schedulePayload.schedules) ||
        !Array.isArray(schedulePayload.overrides)
      ) {
        throw new Error('Unable to load commission rates: the server returned invalid data.')
      }
      setArtworks(artworkPayload.artworks)
      setSchedules(schedulePayload.schedules)
      setOverrides(schedulePayload.overrides)
      setDraftSchedules(Object.fromEntries(schedulePayload.schedules.map((schedule) => [
        `${schedule.calendar_year}:${schedule.contact_id}`,
        {
          basis: schedule.basis,
          currency: schedule.currency,
          effectiveFrom: schedule.effective_from,
          tiers: schedule.tiers,
        },
      ])))
    }

    void load()
    return () => {
      cancelled = true
      clearTimeout(timeout)
      controller.abort()
    }
  }, [loadAttempt])

  const years = useMemo(() => [...new Set([
    String(new Date().getFullYear()),
    ...artworks.map((artwork) => artwork.date_acquisition.slice(0, 4)),
    ...schedules.map((schedule) => String(schedule.calendar_year)),
  ])].sort((first, second) => second.localeCompare(first)), [artworks, schedules])
  const selectedYear = year || years[0] || String(new Date().getFullYear())

  const recipientOptions = useMemo(() => {
    const options = new Map<string, string>()
    for (const artwork of artworks) {
      for (const contact of proposedToContacts(artwork)) {
        options.set(contact.id, contactLabel(contact))
      }
    }
    return [...options].map(([id, label]) => ({ id, label }))
      .sort((first, second) => first.label.localeCompare(second.label))
  }, [artworks])

  const selectedRecipients = proposedToId === 'all'
    ? recipientOptions
    : recipientOptions.filter((option) => option.id === proposedToId)
  const overridesByKey = useMemo(
    () => new Map(overrides.map((override) => [
      recipientKey(override.artwork_id, override.contact_id),
      Number(override.rate),
    ])),
    [overrides]
  )
  const overrideRows = useMemo<OverrideRow[]>(() => artworks
    .filter((artwork) => artwork.date_acquisition.slice(0, 4) === selectedYear)
    .flatMap((artwork) => proposedToContacts(artwork)
      .filter((contact) => proposedToId === 'all' || contact.id === proposedToId)
      .map((contact) => {
        const key = recipientKey(artwork.id, contact.id)
        return { artwork, contact, key, rate: overridesByKey.get(key) }
      }))
    .sort((first, second) =>
      second.artwork.date_acquisition.localeCompare(first.artwork.date_acquisition) ||
      first.artwork.title?.localeCompare(second.artwork.title ?? '') || 0
    ), [artworks, overridesByKey, proposedToId, selectedYear])

  function defaultSchedule(): CommissionSchedule {
    return {
      basis: 'annual',
      currency: 'USD',
      effectiveFrom: `${selectedYear}-01-01`,
      tiers: [{ threshold: 0, rate: STANDARD_RATE }],
    }
  }

  function scheduleKey(contactId: string) {
    return `${selectedYear}:${contactId}`
  }

  function thresholdKey(contactId: string, index: number) {
    return `${scheduleKey(contactId)}:${index}`
  }

  function clearThresholdDrafts(contactId: string) {
    const prefix = `${scheduleKey(contactId)}:`
    setThresholdDrafts((previous) => Object.fromEntries(
      Object.entries(previous).filter(([key]) => !key.startsWith(prefix))
    ))
  }

  function scheduleDraft(contactId: string) {
    return draftSchedules[scheduleKey(contactId)] ?? defaultSchedule()
  }

  function updateScheduleDraft(
    contactId: string,
    update: (schedule: CommissionSchedule) => CommissionSchedule
  ) {
    const key = scheduleKey(contactId)
    setDraftSchedules((previous) => ({
      ...previous,
      [key]: update(previous[key] ?? defaultSchedule()),
    }))
  }

  async function saveSchedule(contactId: string) {
    const key = scheduleKey(contactId)
    const schedule = scheduleDraft(contactId)
    if (!isCommissionSchedule(schedule) || Number(schedule.effectiveFrom.slice(0, 4)) !== Number(selectedYear)) {
      setError('Enter a valid schedule with descending rates and thresholds for the selected year.')
      return
    }
    setError('')
    setSavingId(key)
    try {
      const response = await fetchWithAuth('/api/commission-schedules', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'schedule', contactId, calendarYear: Number(selectedYear), schedule }),
      })
      const payload = (await response.json()) as { error?: string }
      if (!response.ok) throw new Error(payload.error ?? 'Unable to save the commission schedule.')
      setSchedules((previous) => [
        ...previous.filter((item) => !(item.contact_id === contactId && item.calendar_year === Number(selectedYear))),
        {
          contact_id: contactId,
          calendar_year: Number(selectedYear),
          basis: schedule.basis,
          currency: schedule.currency,
          effective_from: schedule.effectiveFrom,
          tiers: schedule.tiers,
        },
      ])
      setDraftSchedules((previous) => ({ ...previous, [key]: schedule }))
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save the commission schedule.')
    } finally {
      setSavingId(null)
    }
  }

  async function saveOverride(artworkId: string, contactId: string, key: string, currentRate: number | undefined) {
    const value = draftRates[key] ?? formatRateInput(currentRate)
    const rate = value.trim() === '' ? null : Number(value) / 100
    if (rate !== null && (!Number.isFinite(rate) || rate < 0 || rate > 1)) {
      setError('The artwork rate must be between 0% and 100%.')
      return
    }
    setError('')
    setSavingId(key)
    try {
      const response = await fetchWithAuth('/api/commission-schedules', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'override', contactId, artworkId, rate }),
      })
      const payload = (await response.json()) as { error?: string }
      if (!response.ok) throw new Error(payload.error ?? 'Unable to save the artwork rate.')
      setOverrides((previous) => [
        ...previous.filter((override) => !(override.artwork_id === artworkId && override.contact_id === contactId)),
        ...(rate === null ? [] : [{ artwork_id: artworkId, contact_id: contactId, rate }]),
      ])
      setDraftRates((previous) => {
        const next = { ...previous }
        delete next[key]
        return next
      })
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save the artwork rate.')
    } finally {
      setSavingId(null)
    }
  }

  return (
    <div className="space-y-6 p-6 pt-20">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Commission rates</h1>
          <p className="text-sm text-gray-600">
            Manage schedules and artwork-specific rates by proposed-to contact. Buyer rates are not used as a fallback.
          </p>
        </div>
        <Link className="edit-button no-print" href="/commissions">
          Commissions
        </Link>
      </header>

      <div className="no-print flex flex-wrap items-end gap-3 rounded border bg-gray-50 p-4">
        <label className="flex flex-col gap-1 text-sm font-medium">
          <span className="font-bold">Year</span>
          <select
            className="w-24 rounded border bg-white px-3 py-2"
            value={selectedYear}
            onChange={(event) => setYear(event.target.value)}
          >
            {years.map((availableYear) => (
              <option key={availableYear} value={availableYear}>{availableYear}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          <span className="font-bold">Clients</span>
          <select
            className="w-48 rounded border bg-white px-3 py-2"
            value={proposedToId}
            onChange={(event) => setProposedToId(event.target.value)}
          >
            <option value="all">All clients</option>
            {recipientOptions.map((option) => (
              <option key={option.id} value={option.id}>{option.label}</option>
            ))}
          </select>
        </label>
      </div>

      {error && <p className="rounded border border-red-300 bg-red-50 p-3 text-red-700" role="alert">{error}</p>}

      {loading ? (
        <p className="text-sm text-gray-500">Loading commission rates…</p>
      ) : loadFailed ? (
        <button className="edit-button" type="button" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>
          Retry loading commission rates
        </button>
      ) : (
        <>
          <section className="no-print space-y-4 rounded border p-4">
            <div>
              <h2 className="font-semibold">Schedules by client</h2>
              <p className="text-sm text-gray-600">
                Annual schedules use the qualifying annual purchase total; purchase schedules apply tiers to each commission base.
                Existing invoices are not changed.
              </p>
            </div>
            {selectedRecipients.length === 0 ? (
              <p className="text-sm text-gray-600">No proposed-to contacts found.</p>
            ) : (
              <div className="space-y-4">
                {selectedRecipients.map((contact) => {
                  const schedule = scheduleDraft(contact.id)
                  const isSaved = schedules.some(
                    (item) => item.contact_id === contact.id && item.calendar_year === Number(selectedYear)
                  )
                  return (
                    <fieldset key={contact.id} className="rounded border p-3">
                      <legend className="px-1 font-bold">
                        {contact.label}
                      </legend>
                      <div className="mt-2 flex flex-wrap items-end gap-3">
                        <label className="flex flex-col gap-1 text-sm">
                          Effective from
                          <input
                            aria-label={`Effective date for ${contact.label}`}
                            className="w-40 rounded border px-2 py-1"
                            type="date"
                            value={schedule.effectiveFrom}
                            onChange={(event) =>
                              updateScheduleDraft(contact.id, (current) => ({
                                ...current,
                                effectiveFrom: event.target.value,
                              }))
                            }
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-sm">
                          Basis
                          <select
                            aria-label={`Commission basis for ${contact.label}`}
                            className="w-44 rounded border px-2 py-1"
                            value={schedule.basis}
                            onChange={(event) =>
                              updateScheduleDraft(contact.id, (current) => ({
                                ...current,
                                basis: event.target.value as CommissionSchedule['basis'],
                              }))
                            }
                          >
                            <option value="annual">Annual purchases</option>
                            <option value="purchase">Per purchase</option>
                          </select>
                        </label>
                        <label className="flex flex-col gap-1 text-sm">
                          Schedule currency
                          <input
                            aria-label={`Schedule currency for ${contact.label}`}
                            className="w-24 rounded border px-2 py-1 uppercase"
                            maxLength={3}
                            value={schedule.currency}
                            onChange={(event) =>
                              updateScheduleDraft(contact.id, (current) => ({
                                ...current,
                                currency: event.target.value.toUpperCase(),
                              }))
                            }
                          />
                        </label>
                      </div>
                      <div className="mt-3 space-y-2">
                        {schedule.tiers.map((tier, index) => {
                          const key = thresholdKey(contact.id, index)
                          return (
                          <div key={`${contact.id}:${index}`} className="flex flex-wrap items-end gap-2">
                            <label className="flex flex-col gap-1 text-sm">
                              {index === 0 ? 'Starting threshold' : 'Threshold'}
                              <input
                                aria-label={`${contact.label} tier ${index + 1} threshold`}
                                className="w-40 rounded border px-2 py-1 text-right"
                                type="text"
                                inputMode="decimal"
                                value={thresholdDrafts[key] ?? formatThreshold(tier.threshold)}
                                disabled={index === 0}
                                onChange={(event) => {
                                  const inputValue = event.target.value
                                  const threshold = inputValue.trim() === ''
                                    ? Number.NaN
                                    : Number(inputValue.replace(/,/g, ''))
                                  setThresholdDrafts((previous) => ({
                                    ...previous,
                                    [key]: inputValue,
                                  }))
                                  updateScheduleDraft(contact.id, (current) => ({
                                    ...current,
                                    tiers: current.tiers.map((item, tierIndex) =>
                                      tierIndex === index
                                        ? { ...item, threshold }
                                        : item
                                    ),
                                  }))
                                }}
                                onBlur={() => {
                                  const inputValue = thresholdDrafts[key]
                                  if (inputValue === undefined) return
                                  const threshold = inputValue.trim() === ''
                                    ? Number.NaN
                                    : Number(inputValue.replace(/,/g, ''))
                                  if (!Number.isFinite(threshold) || threshold < 0) {
                                    setError('Enter a valid non-negative threshold.')
                                    return
                                  }
                                  setError('')
                                  updateScheduleDraft(contact.id, (current) => ({
                                    ...current,
                                    tiers: current.tiers.map((item, tierIndex) =>
                                      tierIndex === index ? { ...item, threshold } : item
                                    ),
                                  }))
                                  setThresholdDrafts((previous) => {
                                    const next = { ...previous }
                                    delete next[key]
                                    return next
                                  })
                                }}
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-sm">
                              Commission rate
                              <span className="flex items-center gap-1">
                                <input
                                  aria-label={`${contact.label} tier ${index + 1} rate`}
                                  className="w-24 rounded border px-2 py-1 text-right"
                                  type="number"
                                  min="0"
                                  max="100"
                                  step="0.01"
                                  value={formatRateInput(tier.rate)}
                                  onChange={(event) =>
                                    updateScheduleDraft(contact.id, (current) => ({
                                      ...current,
                                      tiers: current.tiers.map((item, tierIndex) =>
                                        tierIndex === index
                                          ? { ...item, rate: Number(event.target.value) / 100 }
                                          : item
                                      ),
                                    }))
                                  }
                                />
                                <span>%</span>
                              </span>
                            </label>
                            {index > 0 && (
                              <button
                                className="edit-button action-delete"
                                type="button"
                                onClick={() => {
                                  clearThresholdDrafts(contact.id)
                                  updateScheduleDraft(contact.id, (current) => ({
                                    ...current,
                                    tiers: current.tiers.filter((_, tierIndex) => tierIndex !== index),
                                  }))
                                }}
                              >
                                Remove tier
                              </button>
                            )}
                            {index === schedule.tiers.length - 1 && (
                              <div className="ml-auto flex flex-wrap items-center gap-2">
                                <button
                                  className="edit-button"
                                  type="button"
                                  onClick={() => {
                                    clearThresholdDrafts(contact.id)
                                    updateScheduleDraft(contact.id, (current) => ({
                                      ...current,
                                      tiers: [
                                        ...current.tiers,
                                        {
                                          threshold: (current.tiers[current.tiers.length - 1]?.threshold ?? 0) + 100_000,
                                          rate: Math.max(0, (current.tiers[current.tiers.length - 1]?.rate ?? STANDARD_RATE) - 0.01),
                                        },
                                      ],
                                    }))
                                  }}
                                >
                                  Add tier
                                </button>
                                <button
                                  className="edit-button action-save"
                                  type="button"
                                  disabled={savingId === scheduleKey(contact.id)}
                                  onClick={() => void saveSchedule(contact.id)}
                                >
                                  {savingId === scheduleKey(contact.id) ? 'Saving…' : 'Save schedule'}
                                </button>
                                <span className="text-sm text-gray-600">
                                  {isSaved ? `Saved for ${selectedYear}` : 'No schedule saved; commission is not calculated.'}
                                </span>
                              </div>
                            )}
                          </div>
                          )
                        })}
                      </div>
                    </fieldset>
                  )
                })}
              </div>
            )}
          </section>

          <section className="no-print space-y-4 rounded border p-4">
            <div>
              <h2 className="font-semibold">Artwork-specific rate overrides</h2>
              <p className="text-sm text-gray-600">
                Enter an override for a specific artwork and recipient. Leave the field blank and save to remove the override.
                Without an override or a saved schedule, commission is not calculated.
              </p>
            </div>
            {overrideRows.length === 0 ? (
              <p className="text-sm text-gray-600">No artworks found for this year and recipient.</p>
            ) : (
              <div className="overflow-x-auto rounded border">
                <table className="w-full border-collapse text-sm">
                  <thead className="bg-gray-50 text-left">
                    <tr className="border-b">
                      <th className="p-3">Purchase date</th>
                      <th className="p-3">Artist</th>
                      <th className="p-3">Artwork</th>
                      <th className="p-3">Proposed to</th>
                      <th className="p-3">Override rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overrideRows.map(({ artwork, contact, key, rate }) => (
                      <tr className="border-b" key={key}>
                        <td className="p-3 whitespace-nowrap">{formatDisplayDate(artwork.date_acquisition)}</td>
                        <td className="p-3">
                          {artistLabel(artwork)
                            ? <Link className="underline" href={`/artworks/print/${artwork.id}`}>{artistLabel(artwork)}</Link>
                            : '—'}
                        </td>
                        <td className="p-3">{artwork.title || 'Untitled'}</td>
                        <td className="p-3">{contactLabel(contact)}</td>
                        <td className="p-3">
                          <div className="flex min-w-44 items-center gap-2">
                            <input
                              aria-label={`Recipient override rate for ${artwork.title || 'Untitled'} and ${contactLabel(contact)}`}
                              className="w-24 rounded border px-2 py-1 text-right"
                              type="number"
                              min="0"
                              max="100"
                              step="0.01"
                              placeholder="Set rate"
                              value={draftRates[key] ?? formatRateInput(rate)}
                              onChange={(event) =>
                                setDraftRates((previous) => ({
                                  ...previous,
                                  [key]: event.target.value,
                                }))
                              }
                            />
                            <span>%</span>
                            <button
                              className="edit-button action-save"
                              type="button"
                              disabled={savingId === key}
                              onClick={() => void saveOverride(artwork.id, contact.id, key, rate)}
                            >
                              {savingId === key ? 'Saving…' : 'Save rate'}
                            </button>
                          </div>
                          <p className="mt-1 text-xs text-gray-600">
                            {rate === undefined ? 'No artwork-specific override' : 'Saved override'}
                          </p>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}
