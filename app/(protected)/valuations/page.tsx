'use client'

import { formatArtworkYears } from '@/lib/artworkYears'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import ValuationFilters, { useValuationArtworks } from '@/components/artwork/ValuationFilters'
import type { InventoryBuyer } from '@/lib/inventoryBuyers'
import { defaultValuationExpertId, suggestedSecondValuationExpertId } from '@/lib/valuationExperts'
import { formatDisplayDate } from '@/lib/displayDate'

const CURRENCIES = ['CHF', 'EUR', 'USD', 'GBP', 'HKD'] as const

const amountDisplayFormat = new Intl.NumberFormat('fr-CH', { maximumFractionDigits: 2 })

function formatAmountInput(amount: number) {
  return amountDisplayFormat.format(amount)
}

type Contact = {
  id: string
  company_name: string | null
  first_name: string | null
  last_name: string | null
}

type Artwork = InventoryBuyer & {
  id: string
  title: string | null
  year_execution: number | null
  year_execution_start?: number | null
  artist: {
    first_name: string | null
    last_name: string | null
  } | null
}

type Valuation = {
  id: string
  artwork_id: string
  expert_contact_id: string
  valuation_date: string
  amount: number
  currency: string
  notes: string | null
  created_at: string
}

type InsuranceValue = {
  id: string
  artwork_id: string
  insurance_date: string
  amount: number
  currency: string
}

type Draft = {
  amount: string
  currency: string
  notes: string
}

type InsuranceDraft = {
  amount: string
  currency: string
}

type ValuationEntry = {
  artworkId: string
  expertContactId: string
  amount: number
  currency: string
  notes: string
}

type InsuranceEntry = {
  artworkId: string
  amount: number
  currency: string
}

function contactLabel(contact: Contact) {
  return (
    contact.company_name ||
    [contact.first_name, contact.last_name].filter(Boolean).join(' ') ||
    'Contact sans nom'
  )
}

function artworkLabel(artwork: Artwork) {
  const artist = artwork.artist
    ? [artwork.artist.first_name, artwork.artist.last_name].filter(Boolean).join(' ')
    : ''
  const title = [artwork.title, formatArtworkYears(artwork.year_execution, artwork.year_execution_start)].filter(Boolean).join(', ')
  return [artist, title].filter(Boolean).join(' — ') || 'Œuvre sans titre'
}

function compareArtworks(first: Artwork, second: Artwork) {
  const compare = (firstValue: string | null | undefined, secondValue: string | null | undefined) =>
    (firstValue ?? '').localeCompare(secondValue ?? '', 'fr', {
      sensitivity: 'base',
    })

  return (
    compare(first.artist?.last_name, second.artist?.last_name) ||
    compare(first.artist?.first_name, second.artist?.first_name) ||
    compare(first.title, second.title) ||
    (first.year_execution ?? 0) - (second.year_execution ?? 0)
  )
}

function today() {
  return new Date().toISOString().slice(0, 10)
}

export default function ValuationsEntryPage() {
  const [allArtworks, setArtworks] = useState<Artwork[]>([])
  const [buyerId, setBuyerId] = useState('')
  const { clientArtworks, filteredArtworks: artworks, effectiveBuyerId } = useValuationArtworks(allArtworks, buyerId)
  const [contacts, setContacts] = useState<Contact[]>([])
  const [valuations, setValuations] = useState<Valuation[]>([])
  const [insuranceValues, setInsuranceValues] = useState<InsuranceValue[]>([])
  const [valuationDate, setValuationDate] = useState(today)
  const [firstExpertId, setFirstExpertId] = useState<string | null>(null)
  const [secondExpertId, setSecondExpertId] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [insuranceDrafts, setInsuranceDrafts] = useState<Record<string, InsuranceDraft>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let cancelled = false

    async function loadData() {
      const response = await fetch('/api/valuations')
      const payload = (await response.json()) as {
        artworks?: Artwork[]
        contacts?: Contact[]
        valuations?: Valuation[]
        insuranceValues?: InsuranceValue[]
        error?: string
      }

      if (cancelled) return

      if (!response.ok) {
        setError(payload.error ?? 'Impossible de charger les évaluations.')
      } else {
        setArtworks(payload.artworks ?? [])
        setContacts(payload.contacts ?? [])
        setValuations(payload.valuations ?? [])
        setInsuranceValues(payload.insuranceValues ?? [])
      }
      setLoading(false)
    }

    void loadData()
    return () => {
      cancelled = true
    }
  }, [])

  const displayedFirstExpertId = firstExpertId ?? defaultValuationExpertId(contacts)
  const displayedSecondExpertId = useMemo(
    () => secondExpertId ?? suggestedSecondValuationExpertId(contacts, artworks, valuations, displayedFirstExpertId),
    [secondExpertId, contacts, artworks, valuations, displayedFirstExpertId]
  )
  const selectedExperts = useMemo(
    () => [displayedFirstExpertId, displayedSecondExpertId].filter(Boolean),
    [displayedFirstExpertId, displayedSecondExpertId]
  )

  const sortedArtworks = useMemo(
    () => [...artworks].sort(compareArtworks),
    [artworks]
  )

  const latestValuations = useMemo(() => {
    const latest = new Map<string, Valuation>()
    for (const valuation of valuations) {
      const key = `${valuation.artwork_id}:${valuation.expert_contact_id}`
      const previous = latest.get(key)
      if (!previous || valuation.valuation_date > previous.valuation_date) latest.set(key, valuation)
    }
    return latest
  }, [valuations])

  function draftKey(artworkId: string, expertId: string) {
    return `${valuationDate}:${artworkId}:${expertId}`
  }

  function existingValuation(artworkId: string, expertId: string) {
    return valuations.find(
      (valuation) =>
        valuation.artwork_id === artworkId &&
        valuation.expert_contact_id === expertId &&
        valuation.valuation_date === valuationDate
    )
  }

  function getDraft(artworkId: string, expertId: string): Draft {
    const key = draftKey(artworkId, expertId)
    const draft = drafts[key]
    if (draft) return draft

    const existing = existingValuation(artworkId, expertId)
    const latest = latestValuations.get(`${artworkId}:${expertId}`)
    return {
      amount: existing ? formatAmountInput(existing.amount) : latest ? formatAmountInput(latest.amount) : '',
      currency: existing?.currency ?? latest?.currency ?? 'EUR',
      notes: existing?.notes ?? '',
    }
  }

  function updateDraft(
    artworkId: string,
    expertId: string,
    changes: Partial<Draft>
  ) {
    const key = draftKey(artworkId, expertId)
    setDrafts((previous) => ({
      ...previous,
      [key]: { ...getDraft(artworkId, expertId), ...changes },
    }))
  }

  function insuranceDraftKey(artworkId: string) {
    return `${valuationDate}:${artworkId}`
  }

  function existingInsurance(artworkId: string) {
    return insuranceValues.find(
      (value) => value.artwork_id === artworkId && value.insurance_date === valuationDate
    )
  }

  function latestInsurance(artworkId: string) {
    return insuranceValues
      .filter((value) => value.artwork_id === artworkId)
      .sort((first, second) => second.insurance_date.localeCompare(first.insurance_date))[0]
  }

  function getInsuranceDraft(artworkId: string): InsuranceDraft {
    const draft = insuranceDrafts[insuranceDraftKey(artworkId)]
    if (draft) return draft

    const existing = existingInsurance(artworkId)
    const latest = latestInsurance(artworkId)
    return {
      amount: existing ? formatAmountInput(existing.amount) : latest ? formatAmountInput(latest.amount) : '',
      currency: existing?.currency ?? latest?.currency ?? 'EUR',
    }
  }

  function updateInsuranceDraft(artworkId: string, changes: Partial<InsuranceDraft>) {
    const key = insuranceDraftKey(artworkId)
    setInsuranceDrafts((previous) => ({
      ...previous,
      [key]: { ...getInsuranceDraft(artworkId), ...changes },
    }))
  }

  async function saveValuations() {
    setError('')
    setNotice('')

    const entries: ValuationEntry[] = []
    const insuranceEntries: InsuranceEntry[] = []
    let hasInvalidAmount = false

    function parseAmount(raw: string) {
      // Strip thousands separators (apostrophes and spaces, including the
      // U+2019/U+202F characters produced by fr-CH formatting).
      const amount = Number(raw.replace(/[\s'’]/g, '').replace(',', '.'))
      return Number.isFinite(amount) && amount >= 0 ? amount : null
    }

    for (const artwork of artworks) {
      for (const expertContactId of selectedExperts) {
        const draft = getDraft(artwork.id, expertContactId)
        if (draft.amount.trim() === '') continue

        const amount = parseAmount(draft.amount)
        if (amount === null) {
          hasInvalidAmount = true
          continue
        }

        entries.push({
          artworkId: artwork.id,
          expertContactId,
          amount,
          currency: draft.currency,
          notes: draft.notes,
        })
      }

      const insuranceDraft = getInsuranceDraft(artwork.id)
      if (insuranceDraft.amount.trim() !== '') {
        const amount = parseAmount(insuranceDraft.amount)
        if (amount === null) {
          hasInvalidAmount = true
        } else {
          insuranceEntries.push({
            artworkId: artwork.id,
            amount,
            currency: insuranceDraft.currency,
          })
        }
      }
    }

    if (hasInvalidAmount) {
      setError('Les montants doivent être des nombres positifs ou nuls.')
      return
    }

    if (entries.length === 0 && insuranceEntries.length === 0) {
      setError('Saisissez au moins un montant avant d’enregistrer.')
      return
    }

    setSaving(true)
    try {
      let savedValuations: Valuation[] = []
      let savedInsurance: InsuranceValue[] = []

      if (entries.length > 0) {
        const response = await fetch('/api/valuations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ valuationDate, valuations: entries }),
        })
        const payload = (await response.json()) as {
          valuations?: Valuation[]
          error?: string
        }
        if (!response.ok) {
          setError(payload.error ?? 'Impossible d’enregistrer les évaluations.')
          return
        }
        savedValuations = payload.valuations ?? []
      }

      if (insuranceEntries.length > 0) {
        const response = await fetch('/api/valuations/insurance', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ insuranceDate: valuationDate, values: insuranceEntries }),
        })
        const payload = (await response.json()) as {
          insuranceValues?: InsuranceValue[]
          error?: string
        }
        if (!response.ok) {
          setError(payload.error ?? 'Unable to save the insurance values.')
          return
        }
        savedInsurance = payload.insuranceValues ?? []
      }

      if (savedValuations.length > 0) {
        setValuations((previous) => [
          ...previous.filter(
            (valuation) => !savedValuations.some((item) => item.id === valuation.id)
          ),
          ...savedValuations,
        ])
        setDrafts((previous) => {
          const remaining = { ...previous }
          for (const entry of entries) delete remaining[draftKey(entry.artworkId, entry.expertContactId)]
          return remaining
        })
      }
      if (savedInsurance.length > 0) {
        setInsuranceValues((previous) => [
          ...previous.filter(
            (value) => !savedInsurance.some((item) => item.id === value.id)
          ),
          ...savedInsurance,
        ])
        setInsuranceDrafts((previous) => {
          const remaining = { ...previous }
          for (const entry of insuranceEntries) delete remaining[insuranceDraftKey(entry.artworkId)]
          return remaining
        })
      }

      const parts: string[] = []
      if (savedValuations.length > 0) {
        parts.push(`${savedValuations.length} évaluation${savedValuations.length > 1 ? 's' : ''} enregistrée${savedValuations.length > 1 ? 's' : ''}.`)
      }
      if (savedInsurance.length > 0) {
        parts.push(`${savedInsurance.length} insurance value${savedInsurance.length > 1 ? 's' : ''} saved.`)
      }
      setNotice(parts.join(' '))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="p-6 pt-20 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Saisie des évaluations</h1>
          <p className="text-sm text-gray-600">
            Renseignez un ou deux experts et leurs montants pour la date d’évaluation.
          </p>
        </div>
        <Link className="edit-button" href="/valuations/history">
          Consulter l’historique
        </Link>
      </div>

      <ValuationFilters artworks={clientArtworks} buyerId={effectiveBuyerId} setBuyerId={setBuyerId} />

      <div className="grid gap-4 rounded border bg-gray-50 p-4 md:grid-cols-3">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Date d’évaluation
          <input
            className="rounded border bg-white px-3 py-2"
            type="date"
            value={valuationDate}
            onChange={(event) => setValuationDate(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Expert 1
          <select
            className="rounded border bg-white px-3 py-2"
            value={displayedFirstExpertId}
            onChange={(event) => setFirstExpertId(event.target.value)}
          >
            <option value="">Sélectionner un contact</option>
            {contacts.map((contact) => (
              <option key={contact.id} value={contact.id} disabled={secondExpertId !== null && contact.id === displayedSecondExpertId}>
                {contactLabel(contact)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Expert 2 (optional)
          <select
            className="rounded border bg-white px-3 py-2"
            value={displayedSecondExpertId}
            onChange={(event) => setSecondExpertId(event.target.value)}
          >
            <option value="">No second expert</option>
            {contacts.map((contact) => (
              <option key={contact.id} value={contact.id} disabled={contact.id === displayedFirstExpertId}>
                {contactLabel(contact)}
              </option>
            ))}
          </select>
          {secondExpertId === null && displayedSecondExpertId && (
            <span className="text-xs font-normal text-gray-600">Selected from the latest valuation for the chosen client and buyer.</span>
          )}
        </label>
      </div>

      {error && <p className="rounded border border-red-300 bg-red-50 p-3 text-red-800">{error}</p>}
      {notice && <p className="rounded border border-green-300 bg-green-50 p-3 text-green-800">{notice}</p>}

      {loading ? (
        <p className="text-sm text-gray-500">Chargement…</p>
      ) : (
        <div className="overflow-x-auto rounded border">
          <table className="w-full min-w-[980px] border-collapse text-sm">
            <thead className="bg-gray-50 text-left">
              <tr className="border-b">
                <th className="p-3">Œuvre</th>
                {[displayedFirstExpertId, displayedSecondExpertId].map((expertId, index) => (
                  <th key={index} className="min-w-[260px] p-3">
                    <span className="block">Fair Market Value</span>
                    {expertId
                      ? contactLabel(
                          contacts.find((contact) => contact.id === expertId) ?? {
                            id: expertId,
                            company_name: null,
                            first_name: null,
                            last_name: null,
                          }
                        )
                      : `Expert ${index + 1}`}
                  </th>
                ))}
                <th className="min-w-[220px] p-3">Insurance value</th>
              </tr>
            </thead>
            <tbody>
              {sortedArtworks.map((artwork) => (
                <tr key={artwork.id} className="border-b align-top">
                  <td className="p-3 font-medium">{artworkLabel(artwork)}</td>
                  {[displayedFirstExpertId, displayedSecondExpertId].map((expertId, index) => {
                    if (!expertId) {
                      return <td key={index} className="p-3 text-gray-400">Sélectionnez un expert</td>
                    }
                    const draft = getDraft(artwork.id, expertId)
                    const latest = latestValuations.get(`${artwork.id}:${expertId}`)
                    return (
                      <td key={expertId} className="p-3">
                        <div className="flex gap-2">
                          <select
                            aria-label={`Devise de l’évaluation de ${artworkLabel(artwork)}`}
                            className="w-20 rounded border bg-white px-2 py-1"
                            value={draft.currency}
                            onChange={(event) =>
                              updateDraft(artwork.id, expertId, { currency: event.target.value })
                            }
                          >
                            {CURRENCIES.map((currency) => (
                              <option key={currency} value={currency}>{currency}</option>
                            ))}
                          </select>
                          <input
                            aria-label={`Montant de l’évaluation de ${artworkLabel(artwork)}`}
                            className="w-full rounded border px-2 py-1 text-right"
                            inputMode="decimal"
                            placeholder="Montant"
                            value={draft.amount}
                            onChange={(event) =>
                              updateDraft(artwork.id, expertId, { amount: event.target.value })
                            }
                          />
                        </div>
                        {latest && (
                          <p className="mt-1 text-xs text-gray-500">
                            Latest: {latest.currency} {new Intl.NumberFormat('fr-CH', { maximumFractionDigits: 2 }).format(latest.amount)} ({formatDisplayDate(latest.valuation_date)})
                          </p>
                        )}
                      </td>
                    )
                  })}
                  {(() => {
                    const insuranceDraft = getInsuranceDraft(artwork.id)
                    const latest = latestInsurance(artwork.id)
                    return (
                      <td className="p-3">
                        <div className="flex gap-2">
                          <select
                            aria-label={`Insurance currency for ${artworkLabel(artwork)}`}
                            className="w-20 rounded border bg-white px-2 py-1"
                            value={insuranceDraft.currency}
                            onChange={(event) =>
                              updateInsuranceDraft(artwork.id, { currency: event.target.value })
                            }
                          >
                            {CURRENCIES.map((currency) => (
                              <option key={currency} value={currency}>{currency}</option>
                            ))}
                          </select>
                          <input
                            aria-label={`Insurance value for ${artworkLabel(artwork)}`}
                            className="w-full rounded border px-2 py-1 text-right"
                            inputMode="decimal"
                            placeholder="Amount"
                            value={insuranceDraft.amount}
                            onChange={(event) =>
                              updateInsuranceDraft(artwork.id, { amount: event.target.value })
                            }
                          />
                        </div>
                        {latest && (
                          <p className="mt-1 text-xs text-gray-500">
                            Latest: {latest.currency} {new Intl.NumberFormat('fr-CH', { maximumFractionDigits: 2 }).format(latest.amount)} ({formatDisplayDate(latest.insurance_date)})
                          </p>
                        )}
                      </td>
                    )
                  })()}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <button
        type="button"
        className="edit-button action-save"
        disabled={saving || loading}
        onClick={() => void saveValuations()}
      >
        {saving ? 'Saving…' : 'Save valuations'}
      </button>
    </div>
  )
}
