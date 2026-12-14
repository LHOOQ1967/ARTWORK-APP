'use client'

import { formatArtworkYears } from '@/lib/artworkYears'

import Link from 'next/link'
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { toCardinal as numberToFrenchWords } from 'n2words/fr-FR'
import { privateImageUrl } from '@/lib/privateImageUrl'
import ValuationFilters, { useValuationArtworks } from '@/components/artwork/ValuationFilters'
import { getInventoryBuyerOptions, type InventoryBuyer } from '@/lib/inventoryBuyers'
import { inventoryLocationLabel, type InventoryLocation } from '@/lib/inventoryLocation'
import { defaultValuationExpertId, suggestedSecondValuationExpertId } from '@/lib/valuationExperts'
import { formatDisplayDate } from '@/lib/displayDate'
import { useSessionProfile } from '@/contexts/SessionContext'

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
  amount: number
  currency: string | null
}

type HistoryColumn =
  | { kind: 'valuation'; date: string; expertId: string; label: string }
  | { kind: 'insurance'; date: string; label: string }

const MAX_COMPARISON_DATES = 5

function historyDateLabel(date: string) {
  return date ? formatDisplayDate(date) : 'Undated'
}

function valuationOnDate(values: Valuation[] | undefined, date: string, asOf: boolean) {
  return values?.find(value => asOf ? value.valuation_date <= date : value.valuation_date === date) ?? null
}

function acquiredOnDate(artwork: Artwork, date: string) {
  return !date || !artwork.date_acquisition || artwork.date_acquisition <= date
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
  const { user } = useSessionProfile()
  const reportStorageKey = user ? `artmuse_valuation_report_text:${user.id}` : null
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
  const [selectedDatesOverride, setSelectedDates] = useState<string[] | null | undefined>(undefined)
  const [comparisonDateError, setComparisonDateError] = useState('')
  const [sort, setSort] = useState<Sort>({ key: 'artist', direction: 'asc' })
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')
  const [exportError, setExportError] = useState('')
  const [exportReady, setExportReady] = useState(false)
  const [exportDownloadUrl, setExportDownloadUrl] = useState('')
  const [subtitleOverride, setSubtitleOverride] = useState<string | null>(null)
  const [reportDraft, setReportDraft] = useState<{
    key: string
    text: string
    amount: string | null
  } | null>(null)
  const [reportStorageError, setReportStorageError] = useState('')
  const reportTextOverride = reportDraft?.key === reportStorageKey ? reportDraft?.text ?? null : null
  const reportAmountAtEdit = reportDraft?.key === reportStorageKey ? reportDraft?.amount ?? null : null

  useEffect(() => {
    if (!exportDownloadUrl) return
    return () => URL.revokeObjectURL(exportDownloadUrl)
  }, [exportDownloadUrl])

  useEffect(() => {
    if (!reportStorageKey) return
    try {
      const raw = localStorage.getItem(reportStorageKey)
      if (raw === null) {
        setReportDraft(null)
      } else {
        const stored: unknown = JSON.parse(raw)
        if (!stored || typeof stored !== 'object' ||
          !('text' in stored) || typeof stored.text !== 'string' ||
          !('amount' in stored) || (stored.amount !== null && typeof stored.amount !== 'string')) {
          throw new Error('Invalid saved valuation report text.')
        }
        setReportDraft({ key: reportStorageKey, text: stored.text, amount: stored.amount })
      }
      setReportStorageError('')
    } catch (cause) {
      console.error('LOAD VALUATION REPORT TEXT FAILED:', cause)
      setReportStorageError('Unable to restore the saved report text from this browser.')
    }
  }, [reportStorageKey])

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

  const recordedFairMarketDates = useMemo(() => {
    const clientArtworkIds = new Set(clientArtworks.map(artwork => artwork.id))
    return [...new Set(valuations
      .filter(value => clientArtworkIds.has(value.artwork_id))
      .map(value => value.valuation_date))]
      .sort((first, second) => second.localeCompare(first))
  }, [clientArtworks, valuations])

  const selectedDates = useMemo(() => selectedDatesOverride === undefined
    ? recordedFairMarketDates.slice(0, 1) : selectedDatesOverride,
  [selectedDatesOverride, recordedFairMarketDates])

  const historicalInsuranceValues = useMemo(() => {
    const datedArtworkIds = new Set(insuranceValues.map(value => value.artwork_id))
    return [
      ...insuranceValues,
      ...allArtworks.flatMap(artwork => !datedArtworkIds.has(artwork.id) && artwork.insurance_value != null
        ? [{
          artwork_id: artwork.id, insurance_date: '', amount: artwork.insurance_value,
          currency: artwork.insurance_currency,
        }] : []),
    ]
  }, [allArtworks, insuranceValues])

  const comparisonDates = useMemo(() => selectedDates === null ? null
    : selectedDates.filter(Boolean).sort((first, second) => second.localeCompare(first)), [selectedDates])

  const filteredRows = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase('fr')
    return artworks.filter(artwork =>
      (!comparisonDates?.length || comparisonDates.some(date => acquiredOnDate(artwork, date))) &&
      (!normalizedQuery || artworkLabel(artwork).toLocaleLowerCase('fr').includes(normalizedQuery)))
  }, [artworks, comparisonDates, query])

  const displayedArtworks = useMemo(
    () => new Map(filteredRows.map(artwork => [artwork.id, artwork])),
    [filteredRows]
  )

  const displayedValuations = useMemo(() => {
    const selectedExperts = new Set([displayedFirstExpertId, displayedSecondExpertId])
    const grouped = new Map<string, Map<string, Valuation[]>>()
    for (const valuation of valuations) {
      if (!displayedArtworks.has(valuation.artwork_id) ||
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
        if (comparisonDates === null && historyMode === 'latest') byExpert.set(expertId, values.slice(0, 1))
      }
    }
    return grouped
  }, [displayedArtworks, displayedFirstExpertId, displayedSecondExpertId, historyMode, valuations, comparisonDates])

  const displayedInsurance = useMemo(() => {
    const byArtwork = new Map<string, Map<string, InsuranceValue>>()
    const sorted = [...historicalInsuranceValues].sort((first, second) => second.insurance_date.localeCompare(first.insurance_date))
    for (const value of sorted) {
      const artwork = displayedArtworks.get(value.artwork_id)
      if (!artwork) continue
      const dates = comparisonDates === null ? [value.insurance_date]
        : value.insurance_date ? comparisonDates.filter(date => value.insurance_date <= date && acquiredOnDate(artwork, date))
          : comparisonDates.length ? [''] : []
      const values = byArtwork.get(value.artwork_id) ?? new Map<string, InsuranceValue>()
      for (const date of dates) {
        if (values.has(date) || (comparisonDates === null && historyMode === 'latest' && values.size > 0)) continue
        values.set(date, value)
      }
      if (values.size) byArtwork.set(value.artwork_id, values)
    }
    return byArtwork
  }, [historicalInsuranceValues, displayedArtworks, comparisonDates, historyMode])

  const dateTotals = useMemo(() => {
    const totals = new Map<string, Map<string, Map<string, number>>>()
    for (const [artworkId, byExpert] of displayedValuations) {
      const artwork = displayedArtworks.get(artworkId)!
      for (const values of byExpert.values()) {
        const datedValues = comparisonDates === null
          ? values.map(value => [value.valuation_date, value] as const)
          : comparisonDates.filter(date => acquiredOnDate(artwork, date))
            .map(date => [date, valuationOnDate(values, date, true)] as const)
        for (const [date, valuation] of datedValues) {
          if (!valuation) continue
          const experts = totals.get(date) ?? new Map<string, Map<string, number>>()
          const amounts = experts.get(valuation.expert_contact_id) ?? new Map<string, number>()
          amounts.set(valuation.currency, (amounts.get(valuation.currency) ?? 0) + valuation.amount)
          experts.set(valuation.expert_contact_id, amounts)
          totals.set(date, experts)
        }
      }
    }
    return [...totals.entries()].sort(([first], [second]) => second.localeCompare(first))
  }, [displayedValuations, displayedArtworks, comparisonDates])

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
          if (comparisonDates !== null && !acquiredOnDate(artwork, activeSort.date)) return null
          return valuationOnDate(displayedValuations.get(artwork.id)?.get(activeSort.expertId),
            activeSort.date, comparisonDates !== null)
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
  }, [filteredRows, displayedValuations, activeSort, comparisonDates])

  function acquisitionTotalFor(artworks: Artwork[]) {
    if (!artworks.length) return null
    let total = 0
    for (const artwork of artworks) {
      const cost = getTotalAcquisitionCost(artwork)
      if (cost === null) return null
      total += cost
    }
    return total
  }
  const acquisitionTotal = acquisitionTotalFor(rows)

  const insuranceDateTotals = useMemo(() => {
    const totals = new Map<string, Map<string, number>>()
    for (const values of displayedInsurance.values()) {
      for (const [date, value] of values) {
        const amounts = totals.get(date) ?? new Map<string, number>()
        if (value.currency) {
          const currency = value.currency.toUpperCase()
          amounts.set(currency, (amounts.get(currency) ?? 0) + value.amount)
        }
        totals.set(date, amounts)
      }
    }
    return totals
  }, [displayedInsurance])

  function changeSort(next: Omit<Extract<Sort, { key: 'valuation' }>, 'direction'> | { key: 'artist' | 'title' | 'acquisitionDate' | 'acquisitionCost' }) {
    const same = activeSort.key === next.key &&
      (activeSort.key !== 'valuation' || (next.key === 'valuation' && activeSort.date === next.date && activeSort.expertId === next.expertId))
    setSort({ ...next, direction: same && activeSort.direction === 'asc' ? 'desc' : 'asc' })
  }

  function valuationFor(artworkId: string, expertId: string, date: string) {
    const artwork = displayedArtworks.get(artworkId)
    if (!artwork || (comparisonDates !== null && !acquiredOnDate(artwork, date))) return null
    return valuationOnDate(displayedValuations.get(artworkId)?.get(expertId), date, comparisonDates !== null)
  }

  const visibleDates = comparisonDates !== null
    ? [
      ...((showFairMarketValue && selectedExpertIds.length > 0) || showInsurance ? comparisonDates : []),
      ...(showInsurance && insuranceDateTotals.has('') ? [''] : []),
    ]
    : [...new Set([
    ...(showFairMarketValue ? dateTotals.map(([date]) => date) : []),
    ...(showInsurance ? insuranceDateTotals.keys() : []),
    ...(showInsurance && !historicalInsuranceValues.some(value => displayedArtworks.has(value.artwork_id)) ? [''] : []),
  ])].sort((first, second) => second.localeCompare(first))
  const columns: HistoryColumn[] = visibleDates.flatMap(date => [
    ...(showFairMarketValue && ((comparisonDates !== null && Boolean(date)) || dateTotals.some(([key]) => key === date))
      ? selectedExpertIds.map(expertId => ({
        kind: 'valuation' as const, date, expertId,
        label: contactLabel(contacts.find(contact => contact.id === expertId) ?? null),
      })) : []),
    ...(showInsurance && ((comparisonDates !== null && Boolean(date)) || insuranceDateTotals.has(date) || date === '')
      ? [{ kind: 'insurance' as const, date, label: 'Insurance value' }] : []),
  ])

  function valueFor(artworkId: string, column: HistoryColumn) {
    return column.kind === 'insurance'
      ? displayedInsurance.get(artworkId)?.get(column.date) ?? null
      : valuationFor(artworkId, column.expertId, column.date)
  }

  function totalsFor(column: HistoryColumn) {
    const amounts = column.kind === 'insurance' ? insuranceDateTotals.get(column.date)
      : dateTotals.find(([date]) => date === column.date)?.[1].get(column.expertId)
    return [...(amounts ?? new Map<string, number>()).entries()]
      .sort(([first], [second]) => first.localeCompare(second))
  }

  const buyerTitle = getInventoryBuyerOptions(clientArtworks)
    .find(buyer => buyer.id === effectiveBuyerId)?.label ?? 'All buyers'
  const reportDates = visibleDates.filter(Boolean)
  const latestDate = reportDates[0]
  const populatedColumns = columns.filter(column =>
    rows.some(artwork => valueFor(artwork.id, column)))
  const mixedReport = showFairMarketValue && showInsurance
  const reportSummaries = populatedColumns.map(column => {
    let total: { amount: number; currency: string } | null = null
    const values = rows.filter(artwork => comparisonDates === null || acquiredOnDate(artwork, column.date))
      .map(artwork => valueFor(artwork.id, column))
    const amounts = totalsFor(column)
    if (mixedReport && amounts.length === 1) {
      total = { currency: amounts[0][0], amount: amounts[0][1] }
    } else if (!mixedReport && values.every((value): value is NonNullable<typeof value> & { currency: string } => value != null && Boolean(value.currency))) {
      const currencies = new Set(values.map(value => value.currency.toUpperCase()))
      if (currencies.size === 1) {
        total = { amount: values.reduce((sum, value) => sum + value.amount, 0), currency: values[0].currency }
      }
    }
    const amount = total ? formatValuationAmount(total.amount, total.currency) : null
    const roundedTotal = total ? Math.round(total.amount) : null
    const wordsError = roundedTotal !== null && !Number.isSafeInteger(roundedTotal)
    const words = roundedTotal !== null && !wordsError ? numberToFrenchWords(roundedTotal) : null
    const text = amount === null ? '[montant total]' : words === null ? amount : `${amount} (${words})`
    return { column, amount, text, wordsError }
  })
  const reportLines = (['valuation', 'insurance'] as const).flatMap(kind => {
    const label = kind === 'valuation' ? 'Fair market value' : 'Insurance value'
    const summaries = reportSummaries.filter(summary => summary.column.kind === kind)
    if (!summaries.length) return [`${label}: [montant total]`]
    return summaries.map(({ column, text }) =>
      `${label} (${column.kind === 'valuation' ? `${column.label}, ` : ''}${historyDateLabel(column.date)}): ${text}`)
  })
  const singleSummary = reportSummaries.length === 1 ? reportSummaries[0] : null
  const reportAmount = mixedReport ? reportLines.join('\n') : singleSummary?.amount ?? null
  const reportAmountWordsError = mixedReport
    ? reportSummaries.some(summary => summary.wordsError)
    : singleSummary?.wordsError ?? false
  const reportAmountDescription = mixedReport
    ? `.\n\n${reportLines.join('\n')}\n\n`
    : ` pour un montant total de ${singleSummary?.text ?? '[montant total]'}. `
  const valuationDescription = showFairMarketValue && showInsurance
    ? "valeur de marché et valeur d'assurance"
    : showInsurance ? "valeur d'assurance" : showFairMarketValue ? 'valeur de marché' : 'valeur'
  const reportTextDate = latestDate
    ? new Intl.DateTimeFormat('fr-CH', { dateStyle: 'long', timeZone: 'UTC' })
      .format(new Date(`${latestDate}T00:00:00Z`))
    : '[date]'
  const defaultSubtitle = [
    showFairMarketValue && `Estimation à la valeur du marché au ${reportTextDate}`,
    showInsurance && `Estimation à la valeur d'assurance au ${reportTextDate}`,
  ].filter(Boolean).join(' et ')
  const subtitle = subtitleOverride ?? defaultSubtitle
  const signatureDate = new Intl.DateTimeFormat('fr-CH', { dateStyle: 'long', timeZone: 'Europe/Zurich' }).format(new Date())
  const defaultReportText = `Estimation pour ${valuationDescription} établie le ${reportTextDate} à Genève${reportAmountDescription}Cette estimation représente une valeur de remplacement et non une valeur de vente.\n\nCet inventaire ne peut - en aucun cas - constituer une garantie descriptive d'authenticité ou d'attribution.\nL'estimation s'y rattachant est donnée à titre purement indicatif et - en aucun cas - ne peut constituer ou servir de garantie pour une quelconque transaction commerciale, de caution, de réalisation, d'échange ou de partage.\n\n\nBlondeau & Cie\n\n\n\nGenève, le ${signatureDate}`
  const reportText = reportTextOverride ?? defaultReportText

  function updateReportText(text: string | null) {
    if (!reportStorageKey) return
    const saved = text === null ? null : { text, amount: reportAmount }
    setReportDraft(saved === null ? null : { key: reportStorageKey, ...saved })
    try {
      if (saved === null) localStorage.removeItem(reportStorageKey)
      else localStorage.setItem(reportStorageKey, JSON.stringify(saved))
      setReportStorageError('')
    } catch (cause) {
      console.error('SAVE VALUATION REPORT TEXT FAILED:', cause)
      setReportStorageError(text === null
        ? 'Unable to reset the saved report text in this browser. The previous text may return when you reopen this page.'
        : 'Unable to save the report text in this browser. Your changes will not be remembered after leaving this page.')
    }
  }

  async function exportExcel() {
    setExportError('')
    setExportReady(false)
    setExportDownloadUrl('')
    setExporting(true)
    try {
      const { buildValuationHistoryWorkbook } = await import('@/lib/valuationHistoryExcel')
      const workbook = await buildValuationHistoryWorkbook({
        title: buyerTitle,
        subtitle,
        reportText,
        columns: columns.map(column => ({
          date: column.date, expert: column.label,
          ...(column.kind === 'insurance' ? { kind: 'insurance' as const } : {}),
        })),
        showAcquisitionDate,
        showAcquisitionCost,
        showLocation,
        showInsurance: columns.some(column => column.kind === 'insurance'),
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
          notAcquired: columns.map(column => comparisonDates !== null && !acquiredOnDate(artwork, column.date)),
          valuations: columns.map(column => {
            if (column.kind === 'valuation') return valuationFor(artwork.id, column.expertId, column.date)
            const value = displayedInsurance.get(artwork.id)?.get(column.date)
            return value ? { valuation_date: value.insurance_date, amount: value.amount, currency: value.currency } : null
          }),
        })),
        totals: columns.map(totalsFor),
      })
      const buffer = await workbook.xlsx.writeBuffer()
      const url = URL.createObjectURL(new Blob([new Uint8Array(buffer)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }))
      setExportDownloadUrl(url)
      const link = document.createElement('a')
      link.href = url
      link.download = 'valuation-history.xlsx'
      link.style.display = 'none'
      document.body.append(link)
      try {
        link.click()
      } finally {
        link.remove()
      }
      setExportReady(true)
    } catch (cause) {
      console.error('EXPORT VALUATION HISTORY ERROR:', cause)
      setExportError(cause instanceof Error ? cause.message : 'Unable to export valuation history.')
    } finally {
      setExporting(false)
    }
  }

  function renderTable(dates: string[], print = false) {
    const groups = dates.map(date => ({ date, columns: columns.filter(column => column.date === date) }))
    const tableColumns = groups.flatMap(group => group.columns)
    const headerRows = dates.length ? 2 : 1
    const tableRows = print && comparisonDates !== null && dates.some(Boolean)
      ? rows.filter(artwork => dates.some(date => date && acquiredOnDate(artwork, date)))
      : rows
    const tableAcquisitionTotal = print ? acquisitionTotalFor(tableRows) : acquisitionTotal
    return (
      <table className="valuations-history-table w-full border-collapse text-sm"
        style={{ '--valuation-min-width': `${26 + 7 * Number(showAcquisitionDate) + 10 * Number(showLocation) + 9 * (Number(showAcquisitionCost) + tableColumns.length)}rem` } as CSSProperties}>
        <colgroup>
          <col className="valuation-image-column" />
          {showAcquisitionDate && <col className="valuation-acquisition-date-column" />}
          <col className="valuation-artist-column" />
          <col />
          {showLocation && <col className="valuation-location-column" />}
          {showAcquisitionCost && <col className="valuation-amount-column" />}
        </colgroup>
        {groups.map(({ date, columns: groupColumns }) => (
          <colgroup key={date}>
            {groupColumns.map((_, index) => <col key={index} className="valuation-amount-column" />)}
          </colgroup>
        ))}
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
            {groups.map(({ date, columns: groupColumns }) => (
              <th key={date} className="valuation-date-start p-3 text-center" scope="colgroup" colSpan={groupColumns.length}>{historyDateLabel(date)}</th>
            ))}
          </tr>
          {dates.length > 0 && (
            <tr className="border-b bg-gray-50 text-left">
              {groups.flatMap(({ date, columns: groupColumns }) => groupColumns.map((column, index) => {
                if (column.kind === 'insurance') {
                  return <th key={`${date}:insurance`} scope="col" className={`p-3 text-right${index === 0 ? ' valuation-date-start' : ''}`}>Insurance value</th>
                }
                const { expertId, label } = column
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
          {tableRows.map(artwork => {
            const description = artworkDescription(artwork)
            const artist = [artwork.artist?.first_name, artwork.artist?.last_name].filter(Boolean).join(' ')
            return (
              <tr key={artwork.id} className="border-b align-top">
                <td className="p-3">
                  {artwork.image_url ? (
                    <img src={privateImageUrl(artwork.image_url, !print)} alt={artwork.title ?? 'Artwork'}
                      loading={print ? undefined : 'lazy'} decoding={print ? undefined : 'async'}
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
                {groups.flatMap(({ date, columns: groupColumns }) => groupColumns.map((column, index) => {
                  const value = valueFor(artwork.id, column)
                  return (
                    <td key={`${date}:${column.kind === 'insurance' ? 'insurance' : column.expertId}`} className={`valuation-amount p-3 text-right tabular-nums${index === 0 ? ' valuation-date-start' : ''}`}>
                      {comparisonDates !== null && !acquiredOnDate(artwork, date)
                        ? 'Not acquired'
                        : value?.amount === 0 || !value
                        ? 'For reference'
                        : value?.currency ? formatValuationAmount(value.amount, value.currency) : '—'}
                    </td>
                  )
                }))}
              </tr>
            )
          })}
        </tbody>
        {tableRows.length > 0 && (dates.length > 0 || showAcquisitionCost) && (
          <tfoot>
            <tr className="border-t bg-gray-50 align-top">
              <td colSpan={3 + Number(showAcquisitionDate) + Number(showLocation)} className="p-3 text-right font-semibold">Total</td>
              {showAcquisitionCost && (
                <td className="valuation-amount p-3 text-right tabular-nums">
                  {tableAcquisitionTotal === null ? 'Incomplete (missing cost or rate)' : formatAmount(tableAcquisitionTotal, 'EUR')}
                </td>
              )}
              {groups.flatMap(({ date, columns: groupColumns }) => groupColumns.map((column, index) => {
                const amounts = totalsFor(column)
                return (
                  <td key={`${date}:${column.kind === 'insurance' ? 'insurance' : column.expertId}`} className={`valuation-amount p-3 text-right tabular-nums font-normal${index === 0 ? ' valuation-date-start' : ''}`}>
                    {amounts.length ? amounts.map(([currency, amount]) => formatValuationAmount(amount, currency)).join(' / ') : '—'}
                  </td>
                )
              }))}
            </tr>
          </tfoot>
        )}
      </table>
    )
  }

  const printDates: string[][] = []
  const printColumnLimit = Math.max(1, 3 - Number(showAcquisitionCost))
  for (const date of visibleDates) {
    const currentPage = printDates[printDates.length - 1]
    const currentCount = columns.filter(column => currentPage?.includes(column.date)).length
    const dateCount = columns.filter(column => column.date === date).length
    if (!currentPage || comparisonDates !== null || currentCount + dateCount > printColumnLimit) printDates.push([date])
    else currentPage.push(date)
  }
  if (!printDates.length) printDates.push([])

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
          <input type="checkbox" className="accent-[#006b42]" checked={showAcquisitionDate} onChange={(event) => setShowAcquisitionDate(event.target.checked)} />
          Show acquisition date
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-[#006b42]" checked={showAcquisitionCost} onChange={(event) => setShowAcquisitionCost(event.target.checked)} />
          Show acquisition cost
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-[#006b42]" checked={showLocation} onChange={(event) => setShowLocation(event.target.checked)} />
          Show location
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-[#006b42]" checked={showFairMarketValue} onChange={(event) => setShowFairMarketValue(event.target.checked)} />
          Show Fair Market Value
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-[#006b42]" checked={showInsurance} onChange={(event) => setShowInsurance(event.target.checked)} />
          Show insurance value
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-[#006b42]" checked={historyMode === 'all'}
            onChange={(event) => {
              setHistoryMode(event.target.checked ? 'all' : 'latest')
              setSelectedDates(null)
              setComparisonDateError('')
            }} />
          All valuations
        </label>
      </div>
      <fieldset className="no-print rounded border p-4">
        <legend className="px-1 text-sm font-medium">Evaluation dates</legend>
        <p className="mb-3 text-sm text-gray-600">Evaluation date defaults to the latest recorded fair market value date for the selected client. You can change it and choose up to four comparison dates. Each date shows the latest fair market value for each artwork and expert, and the latest insurance value, recorded on or before that date. Artworks are excluded from dates before their acquisition; artworks without an acquisition date remain visible. Undated insurance values are shown separately as a reference, never assigned to a comparison date. Zero and missing values are shown as For reference. Select All dates to return to the recorded valuation history.</p>
        {!loading && !error && (
          <div className="mb-3 text-sm">
            <p className="font-medium">Recorded fair market value dates</p>
            {recordedFairMarketDates.length > 0 ? (
              <ul aria-label="Recorded fair market value dates" className="mt-1 flex flex-wrap gap-2">
                {recordedFairMarketDates.map(date => (
                  <li key={date} className="rounded bg-gray-100 px-2 py-1">{historyDateLabel(date)}</li>
                ))}
              </ul>
            ) : (
              <p className="text-gray-600">No recorded fair market value dates for this client.</p>
            )}
          </div>
        )}
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="accent-[#006b42]" checked={selectedDates === null} onChange={event => {
              setSelectedDates(event.target.checked ? null : undefined)
              setHistoryMode('all')
              setComparisonDateError('')
            }} />
            All dates
          </label>
          {selectedDates !== null && Array.from({ length: MAX_COMPARISON_DATES }, (_, index) => (
            <label key={index} className="flex flex-col gap-1 text-sm">
              {index === 0 ? 'Evaluation date' : `Comparison date ${index}`}
              <input type="date" className="rounded border bg-white px-3 py-2"
                min="0001-01-01" max="9999-12-31"
                value={selectedDates[index] ?? ''} onChange={event => {
                  const date = event.target.value
                  if (!event.target.validity.valid) {
                    setComparisonDateError('Choose a valid date between years 1 and 9999.')
                    return
                  }
                  if (date && selectedDates.some((value, position) => position !== index && value === date)) {
                    setComparisonDateError('Choose different comparison dates. This date is already selected.')
                    return
                  }
                  setSelectedDates(previous => Array.from({ length: MAX_COMPARISON_DATES },
                    (_, position) => position === index ? date : (previous ?? selectedDates)?.[position] ?? ''))
                  setComparisonDateError('')
                }} />
            </label>
          ))}
        </div>
        {comparisonDateError && <p role="alert" className="mt-3 text-sm text-red-800">{comparisonDateError}</p>}
        {comparisonDates !== null && comparisonDates.length === 0 && (
          <p role="status" className="mt-3 text-sm text-gray-600">No dates selected. Choose an evaluation date and up to four comparison dates, or select All dates.</p>
        )}
      </fieldset>
      <p className="text-sm text-gray-600">
        Totals include the displayed valuations, grouped by date. For reference entries do not add an amount.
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
        <p className="text-sm text-gray-600">The default subtitle uses the displayed valuation types and latest visible valuation date, in French. You can edit or clear it. Reset restores this default.</p>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Report text
          <textarea className="min-h-40 rounded border px-3 py-2" value={reportText}
            disabled={!reportStorageKey} onChange={event => updateReportText(event.target.value)} />
        </label>
        <p className="text-sm text-gray-600">Your last edited report text is remembered in this browser for your account. Reset restores the original template with the valuation date, total in figures and words, and the Blondeau &amp; Cie signature followed by today&apos;s date in Genève.</p>
        {mixedReport && <p className="text-sm text-gray-600">Fair market and insurance totals are listed separately by date and expert, without adding different estimates together.</p>}
        {reportAmountWordsError && reportTextOverride === null && (
          <p role="alert" className="text-sm text-red-800">The total is too large to express reliably in words. Review and edit the report text before exporting or printing.</p>
        )}
        {reportStorageError && <p role="alert" className="text-sm text-red-800">{reportStorageError}</p>}
        {reportTextOverride !== null && reportAmountAtEdit !== reportAmount && (
          <p role="status" className="text-sm text-amber-800">The calculated total has changed. Review the report text before exporting or printing.</p>
        )}
        <button type="button" className="w-fit text-sm underline" disabled={!reportStorageKey} onClick={() => updateReportText(null)}>Reset report text</button>
      </div>

      <div className="no-print flex gap-3">
        <button type="button" className="edit-button" onClick={() => window.print()} disabled={Boolean(comparisonDateError)}>
          Imprimer les évaluations
        </button>
        <button type="button" className="edit-button" onClick={exportExcel} disabled={loading || exporting || Boolean(error) || Boolean(comparisonDateError)}>
          {exporting ? 'Exporting...' : 'Export to Excel'}
        </button>
      </div>

      {error && <p className="rounded border border-red-300 bg-red-50 p-3 text-red-800">{error}</p>}
      {exporting && <p className="no-print text-sm text-gray-600" role="status">Preparing Excel export...</p>}
      {exportReady && <p className="no-print text-sm text-green-700" role="status">
        Excel file prepared. If the download did not start, <a className="underline" href={exportDownloadUrl} download="valuation-history.xlsx">download the file</a>.
      </p>}
      {exportError && <p role="alert" className="no-print rounded border border-red-300 bg-red-50 p-3 text-red-800">{exportError}</p>}
      {loading ? (
        <p className="text-sm text-gray-500">Chargement…</p>
      ) : (
        <>
          <div className="no-print overflow-x-auto">{renderTable(visibleDates)}</div>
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
