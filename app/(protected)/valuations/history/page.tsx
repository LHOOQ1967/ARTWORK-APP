'use client'

import { formatArtworkYears } from '@/lib/artworkYears'

import Link from 'next/link'
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { privateImageUrl } from '@/lib/privateImageUrl'
import ValuationFilters, { useValuationArtworks } from '@/components/artwork/ValuationFilters'
import { getInventoryBuyerOptions, type InventoryBuyer } from '@/lib/inventoryBuyers'
import { inventoryLocationLabel, type InventoryLocation } from '@/lib/inventoryLocation'
import { defaultValuationExpertId, suggestedSecondValuationExpertId } from '@/lib/valuationExperts'
import { formatDisplayDate } from '@/lib/displayDate'

type Contact = {
  id: string
  company_name: string | null
  first_name: string | null
  last_name: string | null
}

type Artwork = InventoryBuyer & InventoryLocation & {
  id: string
  image_url: string | null
  title: string | null
  year_execution: number | null
  year_execution_start?: number | null
  medium: string | null
  signature: string | null
  edition: string | null
  height_cm: number | null
  width_cm: number | null
  depth_cm: number | null
  notes: string | null
  date_acquisition: string | null
  cost_amount: number | null
  cost_currency: string | null
  purchase_cost: number | null
  commission_blondeau: number | null
  fx_rate_to_eur: number | null
  insurance_value: number | null
  insurance_currency: string | null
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
  created_at?: string | null
  amount: number
  currency: string
  notes: string | null
  expert: Contact | null
}

type InsuranceValue = {
  artwork_id: string
  insurance_date: string
}

type Sort =
  | { key: 'artist' | 'title' | 'acquisitionDate' | 'acquisitionCost'; direction: 'asc' | 'desc' }
  | { key: 'valuation'; date: string; expertId: string; direction: 'asc' | 'desc' }

function SortHeader({ label, sortLabel, active, direction, onClick, rowSpan, dateGroupStart }: {
  label: string
  sortLabel?: string
  active: boolean
  direction: 'asc' | 'desc'
  onClick: () => void
  rowSpan?: number
  dateGroupStart?: boolean
}) {
  return (
    <th className={`p-3${dateGroupStart ? ' valuation-date-start' : ''}`} scope="col" rowSpan={rowSpan} aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="table-sort-button text-left select-none" onClick={onClick}
        aria-label={`Sort by ${sortLabel ?? label}`} title={`Sort by ${sortLabel ?? label}`}>
        {label}<span aria-hidden="true" className={active ? 'ml-1 text-black' : 'ml-1 text-gray-300'}>
          {active ? (direction === 'asc' ? '↑' : '↓') : '↕'}
        </span>
      </button>
      <span className="print-text">{label}</span>
    </th>
  )
}

function contactLabel(contact: Contact | null) {
  if (!contact) return 'Expert inconnu'
  return (
    contact.company_name ||
    [contact.first_name, contact.last_name].filter(Boolean).join(' ') ||
    'Contact sans nom'
  )
}

function artworkLabel(artwork: Artwork | undefined) {
  if (!artwork) return 'Œuvre supprimée'
  const artist = artwork.artist
    ? [artwork.artist.first_name, artwork.artist.last_name].filter(Boolean).join(' ')
    : ''
  const title = [artwork.title, formatArtworkYears(artwork.year_execution, artwork.year_execution_start)].filter(Boolean).join(', ')
  return [artist, title].filter(Boolean).join(' — ') || 'Œuvre sans titre'
}

function artworkDescription(artwork: Artwork) {
  const year = formatArtworkYears(artwork.year_execution, artwork.year_execution_start)
  // Historical imports preserve approximate years on the first line of the notes.
  const firstNote = artwork.notes?.split('\n')[0]?.trim()
  const approximateYear = !artwork.year_execution_start && year &&
    firstNote?.toLowerCase() === `circa ${year}`
  const title = [artwork.title, approximateYear ? firstNote : year].filter(Boolean).join(', ')
  const dimensions = [artwork.height_cm, artwork.width_cm, artwork.depth_cm]
    .filter((value): value is number => value != null && Number.isFinite(value) && value > 0)
  return [
    title,
    artwork.medium,
    artwork.signature,
    dimensions.length ? `${dimensions.join(' x ')} cm` : null,
    artwork.edition,
  ].filter((line): line is string => Boolean(line?.trim()))
}

function compareArtworks(first: Artwork | undefined, second: Artwork | undefined) {
  const compare = (firstValue: string | null | undefined, secondValue: string | null | undefined) =>
    (firstValue ?? '').localeCompare(secondValue ?? '', 'fr', {
      sensitivity: 'base',
    })

  return (
    compare(first?.artist?.last_name, second?.artist?.last_name) ||
    compare(first?.artist?.first_name, second?.artist?.first_name) ||
    compare(first?.title, second?.title) ||
    (first?.year_execution ?? 0) - (second?.year_execution ?? 0)
  )
}

function formatAmount(amount: number, currency: string) {
  return `${currency} ${new Intl.NumberFormat('fr-CH', {
    maximumFractionDigits: 2,
  }).format(amount)}`
}

function formatValuationAmount(amount: number, currency: string) {
  return `${currency} ${new Intl.NumberFormat('fr-CH', {
    maximumFractionDigits: 0,
  }).format(amount)}`
}

function getTotalAcquisitionCost(artwork: Artwork) {
  if (artwork.cost_amount === null) return null
  const foreignSubtotal =
    artwork.cost_amount + (artwork.commission_blondeau ?? 0)
  const fees = artwork.purchase_cost ?? 0

  if (foreignSubtotal === 0) return fees
  if (artwork.fx_rate_to_eur === null) return null

  return foreignSubtotal * artwork.fx_rate_to_eur + fees
}

function formatTotalAcquisitionCost(artwork: Artwork) {
  const total = getTotalAcquisitionCost(artwork)
  return total === null ? '—' : formatAmount(total, 'EUR')
}

export default function ValuationsHistoryPage() {
  const [allArtworks, setArtworks] = useState<Artwork[]>([])
  const [buyerId, setBuyerId] = useState('')
  const { clientArtworks, filteredArtworks: artworks, effectiveBuyerId } = useValuationArtworks(allArtworks, buyerId)
  const [contacts, setContacts] = useState<Contact[]>([])
  const [valuations, setValuations] = useState<Valuation[]>([])
  const [insuranceValues, setInsuranceValues] = useState<InsuranceValue[]>([])
  const [firstExpertId, setFirstExpertId] = useState<string | null>(null)
  const [secondExpertId, setSecondExpertId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [showAcquisitionCost, setShowAcquisitionCost] = useState(true)
  const [showAcquisitionDate, setShowAcquisitionDate] = useState(true)
  const [showLocation, setShowLocation] = useState(true)
  const [showInsurance, setShowInsurance] = useState(false)
  const [showFairMarketValue, setShowFairMarketValue] = useState(true)
  const [historyMode, setHistoryMode] = useState<'all' | 'latest'>('all')
  const [sort, setSort] = useState<Sort>({ key: 'artist', direction: 'asc' })
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')
  const [exportError, setExportError] = useState('')
  const [exportReady, setExportReady] = useState(false)
  const [subtitleOverride, setSubtitleOverride] = useState<string | null>(null)
  const [reportTextOverride, setReportTextOverride] = useState<string | null>(null)
  const [reportAmountAtEdit, setReportAmountAtEdit] = useState<string | null>(null)

  useEffect(() => {
    async function loadData() {
      const response = await fetch('/api/valuations')
      const payload = (await response.json()) as {
        artworks?: Artwork[]
        contacts?: Contact[]
        valuations?: Valuation[]
        insuranceValues?: InsuranceValue[]
        error?: string
      }

      if (!response.ok) {
        setError(payload.error ?? 'Impossible de charger l’historique.')
      } else {
        setArtworks(payload.artworks ?? [])
        setContacts(payload.contacts ?? [])
        setValuations(payload.valuations ?? [])
        setInsuranceValues(payload.insuranceValues ?? [])
      }
      setLoading(false)
    }

    void loadData()
  }, [])

  const availableExperts = contacts

  const displayedFirstExpertId = firstExpertId ?? defaultValuationExpertId(availableExperts)
  const displayedSecondExpertId = useMemo(
    () => secondExpertId ?? suggestedSecondValuationExpertId(contacts, artworks, valuations, displayedFirstExpertId),
    [secondExpertId, contacts, artworks, valuations, displayedFirstExpertId]
  )
  const selectedExpertIds = [displayedFirstExpertId, displayedSecondExpertId].filter(Boolean)

  const filteredRows = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase('fr')
    return artworks
      .filter((artwork) => {
        if (!normalizedQuery) return true
        return artworkLabel(artwork)
          .toLocaleLowerCase('fr')
          .includes(normalizedQuery)
      })
  }, [artworks, query])

  const displayedArtworkIds = useMemo(
    () => new Set(filteredRows.map((artwork) => artwork.id)),
    [filteredRows]
  )

  const displayedValuations = useMemo(() => {
    const selectedExperts = new Set([displayedFirstExpertId, displayedSecondExpertId])
    const grouped = new Map<string, Map<string, Valuation[]>>()
    for (const valuation of valuations) {
      if (!displayedArtworkIds.has(valuation.artwork_id) ||
        !selectedExperts.has(valuation.expert_contact_id)) continue
      const byExpert = grouped.get(valuation.artwork_id) ?? new Map<string, Valuation[]>()
      const values = byExpert.get(valuation.expert_contact_id) ?? []
      values.push(valuation)
      byExpert.set(valuation.expert_contact_id, values)
      grouped.set(valuation.artwork_id, byExpert)
    }
    for (const byExpert of grouped.values()) {
      for (const [expertId, values] of byExpert) {
        values.sort((first, second) => second.valuation_date.localeCompare(first.valuation_date))
        if (historyMode === 'latest') byExpert.set(expertId, values.slice(0, 1))
      }
    }
    return grouped
  }, [displayedArtworkIds, displayedFirstExpertId, displayedSecondExpertId, historyMode, valuations])

  const dateTotals = useMemo(() => {
    const totals = new Map<string, Map<string, Map<string, number>>>()
    for (const byExpert of displayedValuations.values()) {
      for (const values of byExpert.values()) {
        for (const valuation of values) {
          const experts = totals.get(valuation.valuation_date) ?? new Map<string, Map<string, number>>()
          const amounts = experts.get(valuation.expert_contact_id) ?? new Map<string, number>()
          amounts.set(valuation.currency, (amounts.get(valuation.currency) ?? 0) + valuation.amount)
          experts.set(valuation.expert_contact_id, amounts)
          totals.set(valuation.valuation_date, experts)
        }
      }
    }
    return [...totals.entries()].sort(([first], [second]) => second.localeCompare(first))
  }, [displayedValuations])

  const activeSort = useMemo<Sort>(() => {
    if ((sort.key === 'acquisitionCost' && !showAcquisitionCost) ||
      (sort.key === 'acquisitionDate' && !showAcquisitionDate) ||
      (sort.key === 'valuation' && (!showFairMarketValue ||
        (sort.expertId !== displayedFirstExpertId && sort.expertId !== displayedSecondExpertId) ||
        !dateTotals.some(([date]) => date === sort.date)
      ))) {
      return { key: 'artist', direction: 'asc' }
    }
    return sort
  }, [sort, showAcquisitionCost, showAcquisitionDate, showFairMarketValue, displayedFirstExpertId, displayedSecondExpertId, dateTotals])

  const rows = useMemo(() => {
    function value(artwork: Artwork) {
      switch (activeSort.key) {
        case 'artist':
          return [artwork.artist?.last_name, artwork.artist?.first_name].filter(Boolean).join(' ') || null
        case 'title':
          return artwork.title?.trim() || null
        case 'acquisitionDate':
          return artwork.date_acquisition || null
        case 'acquisitionCost':
          return getTotalAcquisitionCost(artwork)
        case 'valuation':
          return displayedValuations.get(artwork.id)?.get(activeSort.expertId)
            ?.find(valuation => valuation.valuation_date === activeSort.date) ?? null
      }
    }

    return [...filteredRows].sort((first, second) => {
      const a = value(first)
      const b = value(second)
      if (a == null || b == null) {
        if (a == null && b != null) return 1
        if (b == null && a != null) return -1
      } else {
        let comparison: number
        if (typeof a === 'object' && typeof b === 'object') {
          const currency = a.currency.localeCompare(b.currency)
          if (currency) return currency
          comparison = a.amount - b.amount
        } else if (typeof a === 'number' && typeof b === 'number') {
          comparison = a - b
        } else {
          comparison = String(a).localeCompare(String(b), 'en', { sensitivity: 'base', numeric: true })
        }
        if (comparison) return activeSort.direction === 'asc' ? comparison : -comparison
      }
      return compareArtworks(first, second) || first.id.localeCompare(second.id)
    })
  }, [filteredRows, displayedValuations, activeSort])

  const acquisitionTotal = useMemo(() => {
    if (!rows.length) return null
    let total = 0
    for (const artwork of rows) {
      const cost = getTotalAcquisitionCost(artwork)
      if (cost === null) return null
      total += cost
    }
    return total
  }, [rows])

  const insuranceTotals = useMemo(() => {
    const totals = new Map<string, number>()
    for (const artwork of rows) {
      if (artwork.insurance_value == null || !artwork.insurance_currency) continue
      const currency = artwork.insurance_currency.toUpperCase()
      totals.set(currency, (totals.get(currency) ?? 0) + artwork.insurance_value)
    }
    return [...totals.entries()].sort(([first], [second]) => first.localeCompare(second))
  }, [rows])

  function changeSort(next: Omit<Extract<Sort, { key: 'valuation' }>, 'direction'> | { key: 'artist' | 'title' | 'acquisitionDate' | 'acquisitionCost' }) {
    const same = activeSort.key === next.key &&
      (activeSort.key !== 'valuation' || (next.key === 'valuation' && activeSort.date === next.date && activeSort.expertId === next.expertId))
    setSort({ ...next, direction: same && activeSort.direction === 'asc' ? 'desc' : 'asc' })
  }

  function valuationFor(artworkId: string, expertId: string, date: string) {
    return displayedValuations.get(artworkId)?.get(expertId)?.find(value => value.valuation_date === date) ?? null
  }

  const visibleDateTotals = showFairMarketValue ? dateTotals : []
  const columns = visibleDateTotals.flatMap(([date]) => selectedExpertIds.map(expertId => ({
    date, expertId, label: contactLabel(contacts.find(contact => contact.id === expertId) ?? null),
  })))

  const buyerTitle = getInventoryBuyerOptions(clientArtworks)
    .find(buyer => buyer.id === effectiveBuyerId)?.label ?? 'All buyers'
  const reportDates = [
    ...(showFairMarketValue ? dateTotals.map(([date]) => date) : []),
    ...(showInsurance ? insuranceValues
      .filter(value => displayedArtworkIds.has(value.artwork_id))
      .map(value => value.insurance_date) : []),
  ].sort((first, second) => second.localeCompare(first))
  const latestDate = reportDates[0]
  const reportDate = latestDate
    ? new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' })
      .format(new Date(`${latestDate}T00:00:00Z`))
    : '[date]'
  const reportType = showFairMarketValue && showInsurance
    ? 'Fair market value and insurance value'
    : showInsurance ? 'Insurance value' : showFairMarketValue ? 'Fair market value' : 'Valuation history'
  const subtitle = subtitleOverride ?? `${reportType} on ${reportDate}`

  const populatedColumns = columns.filter(({ date, expertId }) =>
    rows.some(artwork => valuationFor(artwork.id, expertId, date)))
  let reportAmount: string | null = null
  if (rows.length && showFairMarketValue && !showInsurance && populatedColumns.length === 1) {
    const { date, expertId } = populatedColumns[0]
    const values = rows.map(artwork => valuationFor(artwork.id, expertId, date))
    if (values.every((value): value is Valuation => value != null)) {
      const currencies = new Set(values.map(value => value.currency.toUpperCase()))
      if (currencies.size === 1) {
        reportAmount = formatValuationAmount(values.reduce((sum, value) => sum + value.amount, 0), values[0].currency)
      }
    }
  } else if (rows.length && showInsurance && !showFairMarketValue &&
    rows.every(artwork => artwork.insurance_value != null && artwork.insurance_currency)) {
    if (insuranceTotals.length === 1) reportAmount = formatValuationAmount(insuranceTotals[0][1], insuranceTotals[0][0])
  }
  const valuationDescription = showFairMarketValue && showInsurance
    ? "valeur de marché et valeur d'assurance"
    : showInsurance ? "valeur d'assurance" : showFairMarketValue ? 'valeur de marché' : 'valeur'
  const defaultReportText = `Estimation pour ${valuationDescription} établie le [date] à [lieu] pour un montant total de ${reportAmount ?? '[montant total]'}. Cette estimation représente une valeur de remplacement et non une valeur de vente.\n\nCet inventaire ne peut - en aucun cas - constituer une garantie descriptive d'authenticité ou d'attribution.\nL'estimation s'y rattachant est donnée à titre purement indicatif et - en aucun cas - ne peut constituer ou servir de garantie pour une quelconque transaction commerciale, de caution, de réalisation, d'échange ou de partage.\n\n[signature]\n\n[lieu], le [date]`
  const reportText = reportTextOverride ?? defaultReportText

  async function exportExcel() {
    setExportError('')
    setExportReady(false)
    setExporting(true)
    try {
      const { buildValuationHistoryWorkbook } = await import('@/lib/valuationHistoryExcel')
      const workbook = await buildValuationHistoryWorkbook({
        title: buyerTitle,
        subtitle,
        reportText,
        columns: columns.map(({ date, label }) => ({ date, expert: label })),
        showAcquisitionDate,
        showAcquisitionCost,
        showLocation,
        showInsurance,
        acquisitionTotal,
        rows: rows.map(artwork => ({
          imageUrl: artwork.image_url,
          artist: [artwork.artist?.first_name, artwork.artist?.last_name].filter(Boolean).join(' '),
          description: artworkDescription(artwork).join('\n'),
          location: inventoryLocationLabel(artwork),
          acquisitionDate: artwork.date_acquisition,
          acquisitionCost: getTotalAcquisitionCost(artwork),
          insuranceValue: artwork.insurance_value,
          insuranceCurrency: artwork.insurance_currency,
          valuations: columns.map(({ date, expertId }) => valuationFor(artwork.id, expertId, date)),
        })),
        totals: columns.map(({ date, expertId }) =>
          [...(dateTotals.find(([key]) => key === date)?.[1].get(expertId) ?? new Map<string, number>()).entries()]
            .sort(([first], [second]) => first.localeCompare(second))),
      })
      const buffer = await workbook.xlsx.writeBuffer()
      const url = URL.createObjectURL(new Blob([new Uint8Array(buffer)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }))
      try {
        const link = document.createElement('a')
        link.href = url
        link.download = 'valuation-history.xlsx'
        link.click()
      } finally {
        URL.revokeObjectURL(url)
      }
      setExportReady(true)
    } catch (cause) {
      console.error('EXPORT VALUATION HISTORY ERROR:', cause)
      setExportError(cause instanceof Error ? cause.message : 'Unable to export valuation history.')
    } finally {
      setExporting(false)
    }
  }

  function renderTable(dates: typeof dateTotals, print = false) {
    const headerRows = dates.length ? 2 : 1
    return (
      <table className="valuations-history-table w-full border-collapse text-sm"
        style={{ '--valuation-min-width': `${26 + 7 * Number(showAcquisitionDate) + 10 * Number(showLocation) + 9 * (Number(showAcquisitionCost) + Number(showInsurance) + dates.length * selectedExpertIds.length)}rem` } as CSSProperties}>
        <colgroup>
          <col className="valuation-image-column" />
          {showAcquisitionDate && <col className="valuation-acquisition-date-column" />}
          <col className="valuation-artist-column" />
          <col />
          {showLocation && <col className="valuation-location-column" />}
          {showAcquisitionCost && <col className="valuation-amount-column" />}
        </colgroup>
        {dates.map(([date]) => (
          <colgroup key={date}>
            {selectedExpertIds.map(expertId => <col key={expertId} className="valuation-amount-column" />)}
          </colgroup>
        ))}
        {showInsurance && (
          <colgroup>
            <col className="valuation-amount-column" />
          </colgroup>
        )}
        <thead>
          <tr className="border-y bg-gray-50 text-left">
            <th className="p-3" rowSpan={headerRows}>Image</th>
            {showAcquisitionDate && (
              <SortHeader label="Acquisition date" rowSpan={headerRows} active={activeSort.key === 'acquisitionDate'}
                direction={activeSort.direction} onClick={() => changeSort({ key: 'acquisitionDate' })} />
            )}
            <SortHeader label="Artist" rowSpan={headerRows} active={activeSort.key === 'artist'}
              direction={activeSort.direction} onClick={() => changeSort({ key: 'artist' })} />
            <SortHeader label="Title, year, medium, dimensions" sortLabel="Title" rowSpan={headerRows}
              active={activeSort.key === 'title'} direction={activeSort.direction} onClick={() => changeSort({ key: 'title' })} />
            {showLocation && <th className="p-3" rowSpan={headerRows}>Location</th>}
            {showAcquisitionCost && (
              <SortHeader label="Acquisition cost" rowSpan={headerRows} active={activeSort.key === 'acquisitionCost'}
                direction={activeSort.direction} onClick={() => changeSort({ key: 'acquisitionCost' })} />
            )}
            {dates.map(([date]) => (
              <th key={date} className="valuation-date-start p-3 text-center" scope="colgroup" colSpan={selectedExpertIds.length}>{formatDisplayDate(date)}</th>
            ))}
            {showInsurance && (
              <th className="valuation-date-start p-3 text-right" rowSpan={headerRows}>Insurance value</th>
            )}
          </tr>
          {dates.length > 0 && (
            <tr className="border-b bg-gray-50 text-left">
              {dates.flatMap(([date]) => selectedExpertIds.map((expertId, index) => {
                const label = contactLabel(contacts.find(contact => contact.id === expertId) ?? null)
                return (
                  <SortHeader key={`${date}:${expertId}`} label={`Fair market value - ${label}`} sortLabel={`${label}, ${formatDisplayDate(date)}`} dateGroupStart={index === 0}
                    active={activeSort.key === 'valuation' && activeSort.date === date && activeSort.expertId === expertId}
                    direction={activeSort.direction} onClick={() => changeSort({ key: 'valuation', date, expertId })} />
                )
              }))}
            </tr>
          )}
        </thead>
        <tbody>
          {rows.map(artwork => {
            const description = artworkDescription(artwork)
            const artist = [artwork.artist?.first_name, artwork.artist?.last_name].filter(Boolean).join(' ')
            return (
              <tr key={artwork.id} className="border-b align-top">
                <td className="p-3">
                  {artwork.image_url ? (
                    <img src={privateImageUrl(artwork.image_url)} alt={artwork.title ?? 'Artwork'}
                      className="h-[4.32rem] w-[4.32rem] rounded object-contain" />
                  ) : (
                    <div className="flex h-[4.32rem] w-[4.32rem] items-center justify-center rounded bg-gray-100 text-xs text-gray-400">
                      img
                    </div>
                  )}
                </td>
                {showAcquisitionDate && (
                  <td className="valuation-acquisition-date p-3 text-right whitespace-nowrap">{formatDisplayDate(artwork.date_acquisition)}</td>
                )}
                <td className="valuation-artist p-3">
                  {artist
                    ? print
                      ? <span>{artist}</span>
                      : <Link className="underline" href={`/artworks/print/${artwork.id}`}>{artist}</Link>
                    : '—'}
                </td>
                <td className="p-3">
                  {description.map((line, index) => (
                    <div key={index} className={print && index === 0 ? 'whitespace-pre-line underline' : 'whitespace-pre-line'}>{line}</div>
                  ))}
                  {description.length === 0 && '—'}
                </td>
                {showLocation && (
                  <td className="p-3">{inventoryLocationLabel(artwork)}</td>
                )}
                {showAcquisitionCost && (
                  <td className="valuation-amount p-3 text-right tabular-nums">{formatTotalAcquisitionCost(artwork)}</td>
                )}
                {dates.flatMap(([date]) => selectedExpertIds.map((expertId, index) => {
                  const valuation = valuationFor(artwork.id, expertId, date)
                  return (
                    <td key={`${date}:${expertId}`} className={`valuation-amount p-3 text-right tabular-nums${index === 0 ? ' valuation-date-start' : ''}`}>
                      {!valuation || valuation.amount === 0 ? 'For reference' : formatValuationAmount(valuation.amount, valuation.currency)}
                    </td>
                  )
                }))}
                {showInsurance && (
                  <td className="valuation-amount valuation-date-start p-3 text-right tabular-nums">
                    {artwork.insurance_value != null && artwork.insurance_currency
                      ? (artwork.insurance_value === 0 ? 'For reference' : formatValuationAmount(artwork.insurance_value, artwork.insurance_currency))
                      : '—'}
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
        {rows.length > 0 && (dates.length > 0 || showAcquisitionCost || showInsurance) && (
          <tfoot>
            <tr className="border-t bg-gray-50 align-top">
              <td colSpan={3 + Number(showAcquisitionDate) + Number(showLocation)} className="p-3 text-right font-semibold">Total</td>
              {showAcquisitionCost && (
                <td className="valuation-amount p-3 text-right tabular-nums">
                  {acquisitionTotal === null ? 'Incomplete (missing cost or rate)' : formatAmount(acquisitionTotal, 'EUR')}
                </td>
              )}
              {dates.flatMap(([date, experts]) => selectedExpertIds.map((expertId, index) => {
                const amounts = [...(experts.get(expertId) ?? new Map<string, number>()).entries()]
                  .sort(([first], [second]) => first.localeCompare(second))
                return (
                  <td key={`${date}:${expertId}`} className={`valuation-amount p-3 text-right tabular-nums font-normal${index === 0 ? ' valuation-date-start' : ''}`}>
                    {amounts.length ? amounts.map(([currency, amount]) => formatValuationAmount(amount, currency)).join(' / ') : '—'}
                  </td>
                )
              }))}
              {showInsurance && (
                <td className="valuation-amount valuation-date-start p-3 text-right tabular-nums font-normal">
                  {insuranceTotals.length ? insuranceTotals.map(([currency, amount]) => formatValuationAmount(amount, currency)).join(' / ') : '—'}
                </td>
              )}
            </tr>
          </tfoot>
        )}
      </table>
    )
  }

  const datesPerPrintPage = Math.max(1, Math.floor((3 - Number(showAcquisitionCost) - Number(showInsurance)) / Math.max(1, selectedExpertIds.length)))
  const printDates = visibleDateTotals.length
    ? Array.from({ length: Math.ceil(visibleDateTotals.length / datesPerPrintPage) }, (_, index) =>
      visibleDateTotals.slice(index * datesPerPrintPage, (index + 1) * datesPerPrintPage))
    : [[]]

  return (
    <div className="valuations-history-print p-6 pt-20 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Historique des évaluations</h1>
          <p className="text-sm text-gray-600">
            {historyMode === 'all'
              ? 'All valuations by expert and artwork.'
              : 'Most recent valuation for each expert and artwork.'}
          </p>
        </div>
        <Link className="edit-button no-print" href="/valuations">
          Saisir des évaluations
        </Link>
      </div>

      <ValuationFilters artworks={clientArtworks} buyerId={effectiveBuyerId} setBuyerId={setBuyerId} />

      <div className="no-print grid gap-3 rounded border bg-gray-50 p-4 md:grid-cols-3">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Expert 1
          <select
            className="rounded border bg-white px-3 py-2"
            value={displayedFirstExpertId}
            onChange={(event) => setFirstExpertId(event.target.value)}
          >
            <option value="">No expert</option>
            {availableExperts.map((contact) => (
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
            {availableExperts.map((contact) => (
              <option key={contact.id} value={contact.id} disabled={contact.id === displayedFirstExpertId}>
                {contactLabel(contact)}
              </option>
            ))}
          </select>
          {secondExpertId === null && displayedSecondExpertId && (
            <span className="text-xs font-normal text-gray-600">Selected from the latest valuation for the chosen client and buyer.</span>
          )}
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Recherche
          <input
            className="rounded border bg-white px-3 py-2"
            placeholder="Œuvre, expert ou note"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      </div>

      <div className="no-print flex flex-wrap gap-6">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={showAcquisitionDate} onChange={(event) => setShowAcquisitionDate(event.target.checked)} />
          Show acquisition date
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={showAcquisitionCost} onChange={(event) => setShowAcquisitionCost(event.target.checked)} />
          Show acquisition cost
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={showLocation} onChange={(event) => setShowLocation(event.target.checked)} />
          Show location
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={showFairMarketValue} onChange={(event) => setShowFairMarketValue(event.target.checked)} />
          Show Fair Market Value
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={showInsurance} onChange={(event) => setShowInsurance(event.target.checked)} />
          Show insurance value
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={historyMode === 'all'}
            onChange={(event) => setHistoryMode(event.target.checked ? 'all' : 'latest')} />
          All valuations
        </label>
      </div>
      <p className="text-sm text-gray-600">
        Totals include the displayed valuations, grouped by date.
      </p>
      <p className="no-print text-sm text-gray-600">
        Click a column heading to sort. Valuation amounts are grouped by currency.
      </p>

      <div className="no-print grid gap-3">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Report subtitle
          <input className="rounded border px-3 py-2" value={subtitle} onChange={event => setSubtitleOverride(event.target.value)} />
        </label>
        <button type="button" className="w-fit text-sm underline" onClick={() => setSubtitleOverride(null)}>Reset subtitle</button>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Report text
          <textarea className="min-h-40 rounded border px-3 py-2" value={reportText} onChange={event => {
            setReportTextOverride(event.target.value)
            setReportAmountAtEdit(reportAmount)
          }} />
        </label>
        {reportTextOverride !== null && reportAmountAtEdit !== reportAmount && (
          <p role="status" className="text-sm text-amber-800">The calculated total has changed. Review the report text before exporting or printing.</p>
        )}
        <button type="button" className="w-fit text-sm underline" onClick={() => setReportTextOverride(null)}>Reset report text</button>
      </div>

      <div className="no-print flex gap-3">
        <button type="button" className="edit-button" onClick={() => window.print()}>
          Imprimer les évaluations
        </button>
        <button type="button" className="edit-button" onClick={exportExcel} disabled={loading || exporting || Boolean(error)}>
          {exporting ? 'Exporting...' : 'Export to Excel'}
        </button>
      </div>

      {error && <p className="rounded border border-red-300 bg-red-50 p-3 text-red-800">{error}</p>}
      {exporting && <p className="no-print text-sm text-gray-600" role="status">Preparing Excel export...</p>}
      {exportReady && <p className="no-print text-sm text-green-700" role="status">Excel file prepared. Your download has been requested.</p>}
      {exportError && <p role="alert" className="no-print rounded border border-red-300 bg-red-50 p-3 text-red-800">{exportError}</p>}
      {loading ? (
        <p className="text-sm text-gray-500">Chargement…</p>
      ) : (
        <>
          <div className="no-print overflow-x-auto">{renderTable(visibleDateTotals)}</div>
          {printDates.map((dates, index) => (
            <div key={index} className="print-text valuations-history-print-page">
              {renderTable(dates, true)}
              {index === printDates.length - 1 && reportText && (
                <div className="mt-6">
                  {reportText.split('\n').map((line, lineIndex) => (
                    <p key={lineIndex} className="min-h-[1em] whitespace-pre-wrap">{line}</p>
                  ))}
                </div>
              )}
            </div>
          ))}
        </>
      )}

      {!loading && rows.length === 0 && (
        <p className="py-6 text-center text-gray-500">Aucune évaluation trouvée.</p>
      )}
    </div>
  )
}
