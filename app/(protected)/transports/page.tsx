'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'
import SearchSelect from '@/components/ui/SearchSelect'
import { fetchWithAuth } from '@/lib/fetchWithAuth'
import { useClientFilter } from '@/contexts/ClientFilterContext'
import { privateImageUrl } from '@/lib/privateImageUrl'
import { addressLabel, type ContactAddress } from '@/components/contacts/ContactAddressSelect'
import CommissionInvoiceFileInput from '@/components/CommissionInvoiceFileInput'
import {
  artworkLabel, contactLabel, groupShipments, shipmentGroupStatus, STATUSES,
  type ArtworkOption, type ContactRef, type Quote, type Transport,
} from '@/lib/shipmentPresentation'

const CURRENCIES = ['CHF', 'EUR', 'USD', 'GBP', 'HKD'] as const
const CONTACT_FIELD_STYLES = {
  labelClassName: '!mb-1 !font-medium !tracking-normal',
  inputClassName: '!h-[38px] !rounded !border-black !py-2 !pr-16 !text-sm !font-medium',
  resetButtonClassName: '!top-1/2 !-translate-y-1/2 !min-h-0 !h-7 !rounded !py-0 !text-xs',
}

function PlaceLine({
  label,
  contact,
  address,
  bold = false,
}: Readonly<{
  label: string
  contact: ContactRef | null | undefined
  address: Partial<ContactAddress> | null | undefined
  bold?: boolean
}>) {
  return (
    <p>
      {label}: <span className={bold ? 'font-bold' : undefined}>
        {contactLabel(contact)}
        {address && <span className="text-gray-600"> — {addressLabel(address)}</span>}
      </span>
    </p>
  )
}

function ShipmentCheckbox({
  label, value, symbol, disabled = false, title, onChange,
}: Readonly<{
  label: string
  value: boolean | null
  symbol?: string
  disabled?: boolean
  title?: string
  onChange: () => void
}>) {
  return (
    <span className="relative inline-flex h-[21px] w-[21px] shrink-0">
      <input type="checkbox" aria-label={label} aria-checked={value === null ? 'mixed' : value}
        checked={value === true} disabled={disabled}
        ref={(input) => { if (input) input.indeterminate = value === null }}
        title={title}
        className={`m-0 h-[21px] w-[21px] rounded-sm border ${value === true ? 'accent-[#006b42]' : `appearance-none bg-white ${value === false ? 'border-red-600' : 'border-gray-500'}`}`}
        onChange={onChange} />
      {value !== true && (
        <span aria-hidden="true"
         className={`pointer-events-none absolute inset-0 flex items-center justify-center leading-none ${
           symbol === 'x' ? 'text-[19px] font-black text-red-600' : 'text-sm text-black'}`}>
         {symbol}
        </span>
      )}
    </span>
  )
}

function PackingCheckbox({
  label, value, disabled, onChange,
}: Readonly<{
  label: string
  value: boolean | null
  disabled: boolean
  onChange: (value: boolean | null) => void
}>) {
  const state = value === null ? 'Unknown' : value ? 'Yes' : 'No'
  return (
    <label className="flex max-w-full shrink-0 items-center gap-2 text-[16.8px] font-medium">
      <ShipmentCheckbox label={label} value={value} disabled={disabled}
        symbol={value === null ? '?' : value ? undefined : 'x'}
        title={`${label}: ${state}. Checkmark = Yes, x = No, ? = Unknown. Click to change.`}
        onChange={() => onChange(value === null ? true : value ? false : null)} />
      {label}
    </label>
  )
}

function PackingDimensions({
  label, state, value, disabled, placeholder, onChange,
}: Readonly<{
  label: string
  state: boolean | null
  value: string
  disabled: boolean
  placeholder: string
  onChange: (value: string) => void
}>) {
  return (
    <input aria-label={label} className="w-52 max-w-full rounded border px-3 py-2"
      disabled={disabled} readOnly={state !== true} placeholder={placeholder}
      value={state === true ? value : state === false ? 'No' : 'Unknown'}
      onChange={(event) => { if (state === true) onChange(event.target.value) }} />
  )
}

function initialHeirReport(transport: Transport) {
  if (transport.heir_condition_report !== undefined && transport.heir_condition_report !== null) {
    return transport.heir_condition_report
  }
  return transport.heir_condition_report_url ? true : transport.artwork?.rapport_heritier ?? null
}

function HeirConditionReport({
  transport, value, disabled, onChange,
}: Readonly<{
  transport: Transport
  value: boolean | null
  disabled: boolean
  onChange: (value: boolean | null) => void
}>) {
  const label = 'Condition Report Héritier'
  const url = transport.heir_condition_report_url
  const state = value === null ? 'Unknown' : value ? 'Yes' : 'No'
  return (
    <label className="flex max-w-full shrink-0 items-center gap-2 text-[16.8px] font-medium">
      <ShipmentCheckbox label={label} value={value} disabled={disabled}
        symbol={value === null ? '?' : value ? undefined : 'x'}
        title={`${label}: ${state}. Checkmark = Yes, x = No, ? = Unknown. Click to change.`}
        onChange={() => onChange(value === null ? true : value ? false : null)} />
      {url ? (
        <a className="text-[#007a5e] underline" href={url} target="_blank" rel="noopener noreferrer">
          {label}
        </a>
      ) : label}
    </label>
  )
}

async function send(url: string, method: string, body?: unknown) {
  const isForm = body instanceof FormData
  const response = await fetchWithAuth(url, {
    method,
    headers: isForm ? undefined : { 'Content-Type': 'application/json' },
    body: isForm ? body : body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { error?: string }
    throw new Error(payload.error ?? `Unable to save transport (HTTP ${response.status}).`)
  }
}

export default function TransportsPage() {
  const { matchesClient } = useClientFilter()
  const [transports, setTransports] = useState<Transport[]>([])
  const [artworks, setArtworks] = useState<ArtworkOption[]>([])
  const [contacts, setContacts] = useState<ContactRef[]>([])
  const [canEdit, setCanEdit] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [statusFilter, setStatusFilter] = useState<string[]>(STATUSES)
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  const [newArtworkId, setNewArtworkId] = useState('all')
  const [artworkIdFilter, setArtworkIdFilter] = useState<string | null>(null)

  useEffect(() => {
    const param = new URLSearchParams(window.location.search).get('artworkId')
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (param) setArtworkIdFilter(param)
  }, [])

  const load = useCallback(async () => {
    const response = await fetchWithAuth('/api/transports')
    const payload = (await response.json().catch(() => ({}))) as {
      transports?: Transport[]
      artworks?: ArtworkOption[]
      contacts?: ContactRef[]
      canEdit?: boolean
      error?: string
    }
    if (!response.ok) {
      setError(payload.error ?? 'Unable to load shipments.')
    } else {
      setTransports(payload.transports ?? [])
      setArtworks(payload.artworks ?? [])
      setContacts(payload.contacts ?? [])
      setCanEdit(Boolean(payload.canEdit))
      setError('')
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  const contactOptions = useMemo(
    () => contacts.map((contact) => ({ id: contact.id, label: contactLabel(contact) })),
    [contacts]
  )
  const artworkOptions = useMemo(
    () =>
      [...artworks]
        .sort((a, b) => Number(b.status === 'Bought') - Number(a.status === 'Bought'))
        .map((artwork) => ({
        id: artwork.id,
        label: artwork.status
          ? `${artworkLabel(artwork)} [${artwork.status}]`
          : artworkLabel(artwork),
      })),
    [artworks]
  )

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return groupShipments(transports)
      .map(({ id, members: allMembers }) => {
        const members = allMembers.filter((transport) =>
          matchesClient(transport.artwork_id) &&
          (!artworkIdFilter || transport.artwork_id === artworkIdFilter) &&
          (!needle || artworkLabel(transport.artwork).toLowerCase().includes(needle))
        )
        if (!members.length) return null
        const main = members.find((item) => item.id === id) ?? members[0]
        const status = shipmentGroupStatus(main, allMembers)
        if (!statusFilter.includes(status)) return null
        return { id, main, members, allMembers, status }
      })
      .filter((group): group is NonNullable<typeof group> => group !== null)
      .sort((a, b) => {
        const statusDiff =
          STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status)
        if (statusDiff) return statusDiff
        // Most recent acquisitions first; artworks without a date come last.
        const aDate = a.main.artwork?.date_acquisition ?? ''
        const bDate = b.main.artwork?.date_acquisition ?? ''
        return bDate.localeCompare(aDate)
      })
  }, [transports, statusFilter, search, matchesClient, artworkIdFilter])

  async function run(action: () => Promise<void>) {
    try {
      setError('')
      await action()
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete the operation.')
    }
  }

  async function createTransport() {
    const artwork = artworks.find((item) => item.id === newArtworkId)
    if (!artwork) return
    setCreating(true)
    await run(async () => {
      await send('/api/transports', 'POST', {
        artwork_id: artwork.id,
        origin_contact_id: artwork.location_contact_id,
        destination_contact_id: artwork.destination_contact_id,
        origin_address_id: artwork.location_address_id,
        destination_address_id: artwork.destination_address_id,
      })
      setNewArtworkId('all')
    })
    setCreating(false)
  }

  return (
    <div className="p-6 pt-20 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Shipments</h1>
          <p className="text-sm text-gray-600">
            Artwork shipping quotes, instructions and deliveries.
          </p>
        </div>
        <Link className="edit-button" href="/transports/summary">
          Shipment summary
        </Link>
      </div>

      {error && <p className="rounded border border-red-300 bg-red-50 p-3 text-red-800">{error}</p>}

      {canEdit && (
        <section className="flex flex-wrap items-end gap-3 rounded border bg-gray-50 p-4">
          <SearchSelect
            label="New shipment for artwork"
            valueId={newArtworkId}
            onChangeId={setNewArtworkId}
            options={artworkOptions}
            allLabel="Clear"
          />
          <button
            className="edit-button"
            type="button"
            disabled={newArtworkId === 'all' || creating}
            onClick={() => void createTransport()}
          >
            Create shipment
          </button>
        </section>
      )}

      <section className="flex flex-wrap gap-3">
        <input
          className="rounded border bg-white px-3 py-2"
          placeholder="Search artwork"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <legend className="text-sm font-semibold">Status</legend>
          {STATUSES.map((status) => (
            <label key={status} className="flex items-center gap-2">
              <input type="checkbox" aria-label={status} className="accent-[#006b42]"
                checked={statusFilter.includes(status)}
                onChange={() => setStatusFilter((previous) =>
                  previous.includes(status) ? previous.filter((item) => item !== status) : [...previous, status]
                )}
              />
              {status}
            </label>
          ))}
        </fieldset>
        {artworkIdFilter && (
          <button
            className="edit-button"
            type="button"
            onClick={() => setArtworkIdFilter(null)}
          >
            Show all shipments
          </button>
        )}
      </section>

      {loading ? (
        <p>Loading…</p>
      ) : visible.length === 0 ? (
        <p className="text-gray-600">No shipments.</p>
      ) : (
        <div className="space-y-4">
          {visible.map((group) => (
            <TransportCard
              key={`${group.id}:${group.main.id}:${group.allMembers.flatMap((item) => item.quotes).map((q) => q.id).join(',')}`}
              transport={{ ...group.main, quotes: group.members.flatMap((item) => item.quotes) }}
              members={group.members}
              status={group.status}
              isPrimaryVisible={group.main.id === group.id}
              hasGroupedArtworks={group.allMembers.length > 1}
              canEdit={canEdit && group.main.id === group.id}
              candidates={transports.filter((item) =>
                item.id !== group.id && !item.group_leader_id &&
                !transports.some((other) => other.group_leader_id === item.id) &&
                !item.arrival_date && !group.main.arrival_date &&
                !group.allMembers.some((member) => member.artwork_id === item.artwork_id) &&
                matchesClient(item.artwork_id)
              )}
              contactOptions={contactOptions}
              run={run}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function TransportCard({
  transport,
  members,
  status,
  isPrimaryVisible,
  hasGroupedArtworks,
  canEdit,
  candidates,
  contactOptions,
  run,
}: Readonly<{
  transport: Transport
  members: Transport[]
  status: string
  isPrimaryVisible: boolean
  hasGroupedArtworks: boolean
  canEdit: boolean
  candidates: Transport[]
  contactOptions: { id: string; label: string }[]
  run: (action: () => Promise<void>) => Promise<void>
}>) {
  const [dates, setDates] = useState({
    instruction_date: transport.instruction_date ?? '',
    transport_date: transport.transport_date ?? '',
    arrival_date: transport.arrival_date ?? '',
  })
  const [instructionContactId, setInstructionContactId] = useState(
    transport.instruction_contact_id ?? 'all'
  )
  const [notes, setNotes] = useState(transport.notes ?? '')
  const [hasCrate, setHasCrate] = useState<boolean | null>(transport.has_crate ?? null)
  const [crateDimensions, setCrateDimensions] = useState(transport.crate_dimensions ?? '')
  const [isFramed, setIsFramed] = useState<boolean | null>(transport.is_framed ?? null)
  const [framedDimensions, setFramedDimensions] = useState(transport.framed_dimensions ?? '')
  const [heirReport, setHeirReport] = useState<boolean | null>(initialHeirReport(transport))
  const [finalInvoiceFile, setFinalInvoiceFile] = useState<File>()
  const [saving, setSaving] = useState(false)
  const [candidateId, setCandidateId] = useState('all')
  const currentCities = [...new Set(members.map((member) =>
    member.artwork?.location_address?.city?.trim() || '—'
  ))].join(', ')
  const destinationCities = [...new Set(members.map((member) =>
    (member.destination_address ?? member.artwork?.artwork_destination_address)?.city?.trim() || '—'
  ))].join(', ')

  const dateField = (key: keyof typeof dates, label: string) => (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      <input
        type="date"
        className="h-[38px] w-40 max-w-full rounded border border-black bg-white px-3 py-2"
        disabled={!canEdit || saving}
        value={dates[key]}
        onChange={(event) => setDates((prev) => ({ ...prev, [key]: event.target.value }))}
      />
    </label>
  )

  return (
    <section className="space-y-4 rounded border-4 p-4">
      <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-4">
        {transport.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={privateImageUrl(transport.image_url)}
            alt={transport.artwork?.title ?? 'Artwork'}
            className="row-span-2 h-28 w-28 rounded object-cover"
          />
        ) : (
          <div className="row-span-2 flex h-28 w-28 items-center justify-center rounded bg-gray-100 text-xs text-gray-400">
            img
          </div>
        )}
        <div className="flex min-w-0 flex-wrap items-start gap-3">
          <div className="min-w-0 flex-[0_1_18rem]">
            {transport.artwork?.buyer && (
              <p>Buyer: {contactLabel(transport.artwork.buyer)}</p>
            )}
            <Link
              className="underline"
              href={`/artworks/print/${transport.artwork_id}`}
            >
              {artworkLabel(transport.artwork)}
            </Link>
          </div>
          {canEdit && (
            <div className="flex min-w-0 max-w-full flex-wrap items-end gap-3">
              <SearchSelect
                label="Add an artwork"
                valueId={candidateId}
                onChangeId={setCandidateId}
                options={candidates.map((item) => ({ id: item.id, label: artworkLabel(item.artwork) }))}
                allLabel="Select an artwork"
                className="!w-[360px] !min-w-0 !flex-[0_1_360px]"
                labelClassName="!font-normal"
              />
              <button type="button" className="edit-button" disabled={candidateId === 'all'}
                onClick={() => {
                  if (!window.confirm('Group these shipments? The primary shipment’s dates, instructions and invoice will apply. Both sets of quotes will be kept.')) return
                  void run(async () => {
                    await send(`/api/transports/${transport.id}/group`, 'POST', { member_id: candidateId })
                    setCandidateId('all')
                  })
                }}>
                Add to shipment
              </button>
            </div>
          )}
          <span
            className={`ml-auto rounded bg-gray-100 px-3 py-1 text-[21px] font-bold ${
              status === 'Delivered' ? 'text-green-700' : 'text-red-700'
            }`}
          >
            {status}
          </span>
        </div>
        <div className="col-start-2 mt-2 grid min-w-0 gap-y-1 break-words text-base">
          <PlaceLine
            label={transport.arrival_date ? 'Previous location' : 'Current location'}
            contact={transport.arrival_date ? transport.origin : transport.artwork?.location}
            address={transport.arrival_date ? transport.origin_address : transport.artwork?.location_address}
          />
          <PlaceLine bold
            label={transport.arrival_date ? 'Delivered to' : 'Destination'}
            contact={transport.arrival_date ? transport.destination : transport.destination ?? transport.artwork?.artwork_destination}
            address={transport.arrival_date ? transport.destination_address : transport.destination_address ?? transport.artwork?.artwork_destination_address}
          />
        </div>
      </div>

      {!isPrimaryVisible && (
        <p className="text-sm text-gray-600">The primary shipment is not visible. Clear filters or request access to edit the group.</p>
      )}
      <div className="ml-32 flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-3 text-sm font-medium">
          <PackingCheckbox label="Crate" value={hasCrate} disabled={!canEdit || saving} onChange={setHasCrate} />
          <PackingDimensions label="Crate dimensions" state={hasCrate} value={crateDimensions}
            disabled={!canEdit || saving} placeholder="e.g. 120 x 80 x 50 cm" onChange={setCrateDimensions} />
        </div>
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-3 text-sm font-medium">
          <PackingCheckbox label="Framed artwork" value={isFramed} disabled={!canEdit || saving} onChange={setIsFramed} />
          <PackingDimensions label="Framed artwork dimensions" state={isFramed} value={framedDimensions}
            disabled={!canEdit || saving} placeholder="e.g. 120 x 80 x 10 cm" onChange={setFramedDimensions} />
        </div>
        <HeirConditionReport transport={transport} value={heirReport} disabled={!canEdit || saving}
          onChange={setHeirReport} />
      </div>

      {members.filter((item) => item.id !== transport.id).map((item) => (
        <GroupedArtwork key={item.id} transport={item} leaderId={transport.id} canEdit={canEdit} run={run} />
      ))}

      {(transport.quotes.length > 0 || canEdit) && (
        <div>
          {transport.quotes.length > 0 && (
            <div className="mb-2 flex flex-wrap items-center gap-x-1 gap-y-1">
              <h3 className="shrink-0 font-semibold">Quotes</h3>
              <span className="min-w-0 font-normal">
                {currentCities} — {destinationCities}
              </span>
            </div>
          )}
          <div className="space-y-2">
            {transport.quotes.map((quote) => (
              <QuoteRow
                key={`${quote.id}:${quote.accepted_date ?? ''}`}
                quote={quote}
                canEdit={canEdit}
                contactOptions={contactOptions}
                run={run}
              />
            ))}
          </div>
          {canEdit && (
            <button
              className="edit-button mt-2"
              type="button"
              onClick={() =>
                void run(() =>
                  send(`/api/transports/${transport.id}/quotes`, 'POST', {
                    requested_date: new Date().toISOString().slice(0, 10),
                  })
                )
              }
            >
              Add quote
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3">
        {dateField('instruction_date', 'Shipment instructions')}
        {canEdit ? (
          <SearchSelect
            label="Instructions given to"
            valueId={instructionContactId}
            onChangeId={setInstructionContactId}
            options={contactOptions}
            allLabel="Clear"
            className="!w-60 !min-w-0 !flex-[0_1_240px]"
            {...CONTACT_FIELD_STYLES}
          />
        ) : (
          <div className="flex flex-col gap-1 text-sm font-normal">
            Instructions given to
            <span className="py-2 font-normal">
              {contactOptions.find((o) => o.id === transport.instruction_contact_id)?.label ??
                '—'}
            </span>
          </div>
        )}
        {dateField('transport_date', 'Shipment date')}
        {dateField('arrival_date', 'Arrival at destination')}
        <label className="flex flex-col gap-1 text-sm font-medium">
          Notes
          <input
            className="w-[318px] max-w-full rounded border bg-white px-3 py-2"
            disabled={!canEdit || saving}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </label>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        {canEdit && (
          <CommissionInvoiceFileInput
            label={`Final invoice file for ${artworkLabel(transport.artwork)}`}
            file={finalInvoiceFile}
            disabled={saving}
            onChange={setFinalInvoiceFile}
          />
        )}
        {isPrimaryVisible && transport.final_invoice_pdf_url && (
          <a
            className="pb-2 text-sm font-medium text-blue-700 underline"
            href={transport.final_invoice_pdf_url}
            target="_blank"
            rel="noreferrer"
          >
            Open final invoice
          </a>
        )}
        {canEdit && (
          <div className="ml-auto flex gap-3">
            <button
              className="edit-button action-save action-icon-only"
              type="button"
              aria-label={saving ? 'Saving shipment' : 'Save shipment'}
              title={saving ? 'Saving shipment' : 'Save shipment'}
              aria-busy={saving}
              disabled={saving}
              onClick={() =>
                void run(async () => {
                  setSaving(true)
                  try {
                    const changes = {
                      instruction_date: dates.instruction_date || null,
                      instruction_contact_id:
                        instructionContactId === 'all' ? null : instructionContactId,
                      transport_date: dates.transport_date || null,
                      arrival_date: dates.arrival_date || null,
                      notes,
                      has_crate: hasCrate,
                      crate_dimensions: crateDimensions,
                      is_framed: isFramed,
                      framed_dimensions: framedDimensions,
                      heir_condition_report: heirReport,
                    }
                    let body: typeof changes | FormData = changes
                    if (finalInvoiceFile) {
                      body = new FormData()
                      body.set('transport', JSON.stringify(changes))
                      body.set('file', finalInvoiceFile)
                    }
                    await send(`/api/transports/${transport.id}`, 'PATCH', body)
                    setFinalInvoiceFile(undefined)
                  } finally {
                    setSaving(false)
                  }
                })
              }
            />
            <button
              className="edit-button action-delete action-icon-only"
              type="button"
              aria-label="Delete shipment"
              title="Delete shipment"
              disabled={saving || hasGroupedArtworks}
              onClick={() => {
                if (!window.confirm('Delete this shipment and its quotes?')) return
                void run(() => send(`/api/transports/${transport.id}`, 'DELETE'))
              }}
            />
            {hasGroupedArtworks && <span className="text-sm text-gray-600">Remove grouped artworks before deleting.</span>}
          </div>
        )}
      </div>

    </section>
  )
}

function GroupedArtwork({
  transport, leaderId, canEdit, run,
}: Readonly<{
  transport: Transport
  leaderId: string
  canEdit: boolean
  run: (action: () => Promise<void>) => Promise<void>
}>) {
  const [hasCrate, setHasCrate] = useState<boolean | null>(transport.has_crate ?? null)
  const [crateDimensions, setCrateDimensions] = useState(transport.crate_dimensions ?? '')
  const [isFramed, setIsFramed] = useState<boolean | null>(transport.is_framed ?? null)
  const [framedDimensions, setFramedDimensions] = useState(transport.framed_dimensions ?? '')
  const [heirReport, setHeirReport] = useState<boolean | null>(initialHeirReport(transport))

  return (
    <div className="space-y-3 rounded border bg-transparent p-3">
      <div className="flex items-start gap-4">
        {transport.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={privateImageUrl(transport.image_url)} alt={transport.artwork?.title ?? 'Artwork'}
            className="h-28 w-28 shrink-0 rounded object-cover" />
        ) : (
          <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded bg-gray-100 text-xs text-gray-400">img</div>
        )}
        <div className="min-w-0 flex-1">
          {transport.artwork?.buyer && (
            <p>Buyer: {contactLabel(transport.artwork.buyer)}</p>
          )}
          <Link className="underline" href={`/artworks/print/${transport.artwork_id}`}>
            {artworkLabel(transport.artwork)}
          </Link>
          <div className="mt-2 grid gap-y-1">
            <PlaceLine label={transport.arrival_date ? 'Previous location' : 'Current location'}
              contact={transport.arrival_date ? transport.origin : transport.artwork?.location}
              address={transport.arrival_date ? transport.origin_address : transport.artwork?.location_address} />
            <PlaceLine bold label={transport.arrival_date ? 'Delivered to' : 'Destination'}
              contact={transport.destination ?? transport.artwork?.artwork_destination}
              address={transport.destination_address ?? transport.artwork?.artwork_destination_address} />
          </div>
        </div>
        {canEdit && (
          <div className="ml-auto flex shrink-0 gap-2">
            <button type="button" className="edit-button action-save action-icon-only"
              aria-label="Save artwork details" title="Save artwork details"
              onClick={() => void run(() =>
                send(`/api/transports/${transport.id}`, 'PATCH', {
                  has_crate: hasCrate, crate_dimensions: crateDimensions,
                  is_framed: isFramed, framed_dimensions: framedDimensions,
                  heir_condition_report: heirReport,
                }))} />
            <button type="button" className="edit-button action-delete action-icon-only"
              aria-label="Remove from shipment" title="Remove from shipment"
              onClick={() => {
                if (!window.confirm('Remove this artwork from the shipment? Its current dates and its own quotes will be kept.')) return
                void run(() => send(`/api/transports/${leaderId}/group`, 'DELETE', { member_id: transport.id }))
              }} />
          </div>
        )}
      </div>
      <div className="ml-32 flex flex-wrap items-end gap-4">
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-3 text-sm font-medium">
            <PackingCheckbox label="Crate" value={hasCrate} disabled={!canEdit} onChange={setHasCrate} />
            <PackingDimensions label="Crate dimensions" state={hasCrate} value={crateDimensions}
              disabled={!canEdit} placeholder="e.g. 120 x 80 x 50 cm" onChange={setCrateDimensions} />
          </div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-3 text-sm font-medium">
            <PackingCheckbox label="Framed artwork" value={isFramed} disabled={!canEdit} onChange={setIsFramed} />
            <PackingDimensions label="Framed artwork dimensions" state={isFramed} value={framedDimensions}
              disabled={!canEdit} placeholder="e.g. 120 x 80 x 10 cm" onChange={setFramedDimensions} />
          </div>
          <HeirConditionReport transport={transport} value={heirReport} disabled={!canEdit}
            onChange={setHeirReport} />
        </div>
      </div>
      {transport.final_invoice_pdf_url && (
        <div className="flex flex-wrap items-center gap-3">
          <a className="text-sm text-blue-700 underline" href={transport.final_invoice_pdf_url}
            target="_blank" rel="noreferrer">Previous invoice (not the shipment invoice)</a>
        </div>
      )}
    </div>
  )
}

function QuoteRow({
  quote,
  canEdit,
  contactOptions,
  run,
}: Readonly<{
  quote: Quote
  canEdit: boolean
  contactOptions: { id: string; label: string }[]
  run: (action: () => Promise<void>) => Promise<void>
}>) {
  const [draft, setDraft] = useState({
    carrier_contact_id: quote.carrier_contact_id ?? 'all',
    requested_date: quote.requested_date ?? '',
    quote_date: quote.quote_date ?? '',
    amount: quote.amount === null ? '' : String(quote.amount),
    currency: quote.currency,
    submitted_to_buyer_date: quote.submitted_to_buyer_date ?? '',
    accepted_date: quote.accepted_date ?? '',
  })
  const [quoteFile, setQuoteFile] = useState<File>()

  const set = (key: keyof typeof draft, value: string) =>
    setDraft((prev) => ({ ...prev, [key]: value }))

  const input = 'h-[38px] rounded border border-black bg-white px-3 py-2'
  const label = 'flex flex-col gap-1 text-sm font-medium'

  return (
    <div
      className={`flex flex-wrap items-end gap-3 rounded border p-3 ${
        quote.accepted_date ? 'border-green-300 bg-green-50' : 'bg-gray-50'
      }`}
    >
      {quote.accepted_date && (
        <span className="mb-2 rounded bg-green-100 px-2 py-1 text-sm font-medium text-green-800">
          Accepted
        </span>
      )}
      <label className={label}>
        Quote requested
        <input type="date" className={`${input} w-36`} disabled={!canEdit} value={draft.requested_date}
          onChange={(event) => set('requested_date', event.target.value)} />
      </label>
      <label className={label}>
        Quote date
        <input type="date" className={`${input} w-36`} disabled={!canEdit} value={draft.quote_date}
          onChange={(event) => set('quote_date', event.target.value)} />
      </label>
      {canEdit ? (
        <SearchSelect
          label="Carrier"
          valueId={draft.carrier_contact_id}
          onChangeId={(id) => set('carrier_contact_id', id)}
          options={contactOptions}
          allLabel="Clear"
          className="!w-[180px] !min-w-0 !flex-[0_1_180px]"
          {...CONTACT_FIELD_STYLES}
        />
      ) : (
        <div className={label}>
          Carrier
          <span className="py-2">
            {contactOptions.find((option) => option.id === quote.carrier_contact_id)?.label ?? '—'}
          </span>
        </div>
      )}
      <label className={label}>
        Amount
        <span className="flex gap-1">
          <select className={input} disabled={!canEdit} value={draft.currency}
            onChange={(event) => set('currency', event.target.value)}>
            {CURRENCIES.map((currency) => (
              <option key={currency} value={currency}>{currency}</option>
            ))}
          </select>
          <input type="number" min="0" step="0.01" className={`${input} w-32`} disabled={!canEdit}
            value={draft.amount} onChange={(event) => set('amount', event.target.value)} />
        </span>
      </label>
      <label className={label}>
        Submitted to buyer
        <input type="date" className={`${input} w-36`} disabled={!canEdit} value={draft.submitted_to_buyer_date}
          onChange={(event) => set('submitted_to_buyer_date', event.target.value)} />
      </label>
      <label className={label}>
        Accepted on
        <input type="date" className={`${input} w-36`} disabled={!canEdit} value={draft.accepted_date}
          onChange={(event) => set('accepted_date', event.target.value)} />
      </label>
      {canEdit && (
        <div className="space-y-1">
          <p className="text-sm font-medium">Quote file</p>
          <CommissionInvoiceFileInput
            label="Quote file"
            buttonLabel="Add quote file"
            file={quoteFile}
            onChange={setQuoteFile}
          />
        </div>
      )}
      {quote.quote_pdf_url && (
        <a
          className="pb-2 text-sm font-medium text-blue-700 underline"
          href={quote.quote_pdf_url}
          target="_blank"
          rel="noreferrer"
        >
          Open quote
        </a>
      )}
      {canEdit && (
        <>
          {!quote.accepted_date && (
            <button
              className="edit-button"
              type="button"
              onClick={() =>
                void run(() =>
                  send(`/api/transports/${quote.transport_id}/quotes/${quote.id}`, 'PATCH', {
                    accepted_date: new Date().toISOString().slice(0, 10),
                  })
                )
              }
            >
              Accept quote
            </button>
          )}
          <button
            className="edit-button action-save action-icon-only"
            type="button"
            aria-label="Save quote"
            title="Save quote"
            onClick={() =>
              void run(async () => {
                const changes = {
                  carrier_contact_id:
                    draft.carrier_contact_id === 'all' ? null : draft.carrier_contact_id,
                  requested_date: draft.requested_date || null,
                  quote_date: draft.quote_date || null,
                  amount: draft.amount === '' ? null : Number(draft.amount),
                  currency: draft.currency,
                  submitted_to_buyer_date: draft.submitted_to_buyer_date || null,
                  accepted_date: draft.accepted_date || null,
                }
                let body: typeof changes | FormData = changes
                if (quoteFile) {
                  body = new FormData()
                  body.set('quote', JSON.stringify(changes))
                  body.set('file', quoteFile)
                }
                await send(`/api/transports/${quote.transport_id}/quotes/${quote.id}`, 'PATCH', body)
                setQuoteFile(undefined)
              })
            }
          />
          <button
            className="edit-button action-delete action-icon-only"
            type="button"
            aria-label="Delete quote"
            title="Delete quote"
            onClick={() =>
              void run(() =>
                send(`/api/transports/${quote.transport_id}/quotes/${quote.id}`, 'DELETE')
              )
            }
          />
        </>
      )}
    </div>
  )
}
