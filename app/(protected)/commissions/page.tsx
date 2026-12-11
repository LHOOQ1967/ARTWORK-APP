'use client'

import { formatArtworkYears } from '@/lib/artworkYears'
import { formatDisplayDate } from '@/lib/displayDate'

import Link from 'next/link'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { printCommissionCorrections } from '@/lib/printCommissionCorrections'
import * as XLSX from 'xlsx-js-style'
import { excelPageMargins } from '@/lib/excelPageMargins'
import { fetchWithAuth } from '@/lib/fetchWithAuth'
import { useClientFilter } from '@/contexts/ClientFilterContext'
import CommissionInvoiceFileInput from '@/components/CommissionInvoiceFileInput'
import {
  annualStandardCommissionRates,
  calculateScheduledCommissions,
  convertCommissionCurrency,
  THRESHOLD_USD,
  STANDARD_RATE,
  REDUCED_RATE,
  type CommissionSchedule,
} from '@/lib/commissionRates'

type LegacyCompany = 'Florac' | 'Léopold Meyer'

const DISPLAY_CURRENCIES = ['USD', 'GBP', 'EUR'] as const

type Contact = {
  id: string
  company_name: string | null
  first_name: string | null
  last_name: string | null
}

type Artwork = {
  id: string
  title: string | null
  medium: string | null
  year_execution: number | null
  year_execution_start?: number | null
  date_acquisition: string
  cost_amount: number
  cost_currency: string
  auctions: boolean | null
  sold_hammer: number | null
  auction_currency: string | null
  buyer: Contact | null
  proposedBy: Contact | null
  artwork_proposals: { contact: Contact | null }[]
  artist: { first_name: string | null; last_name: string | null } | null
}

type FxRate = {
  rate_date: string
  from_currency: string
  to_currency: string
  rate: number
}

type CommissionRate = {
  artwork_id: string
  rate: number
}

type ClientCommissionRate = {
  buyer_contact_id: string
  rate: number
}

type Invoice = {
  artwork_id: string
  invoiced_at: string
  invoice_url: string | null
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

type RecipientInvoice = {
  artwork_id: string
  contact_id: string
  invoiced_at: string
  invoice_url: string | null
  commission_amount: number
  commission_currency: string
}

type CorrectionInvoice = {
  calendar_year: number
  company: LegacyCompany
  invoiced_at: string
  invoice_url: string | null
}

type CommissionRow = Artwork & {
  recipient: Contact | null
  recipientContactId: string | null
  invoiceKey: string
  legacyInvoice: boolean
  company: string
  buyerContactId: string
  legacyCompany: LegacyCompany | null
  year: string
  purchaseUsd: number | null
  clientRate: number | null
  exceptionalRate: number | null
  standardRate: number | null
  appliedRate: number | null
  commissionBase: number | null
  commissionCurrency: string
  commissionBaseUsd: number | null
  commission: number | null
  commissionUsd: number | null
  invoicedAt: string | null
  invoiceUrl: string | null
  isCorrectionApplied?: boolean
  originalCommission?: number | null
  originalCommissionUsd?: number | null
}

function normalize(value: string | null | undefined) {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function companyForArtwork(artwork: Artwork): LegacyCompany | null {
  const company = normalize(artwork.buyer?.company_name)
  const buyerName = `${normalize(artwork.buyer?.first_name)} ${normalize(
    artwork.buyer?.last_name
  )}`.trim()
  if (company.includes('florac')) return 'Florac'
  if (buyerName === 'leopold meyer') return 'Léopold Meyer'
  return null
}

function formatNumber(value: number, maximumFractionDigits = 0) {
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits,
  })
    .format(value)
    .replace(/,/g, "'")
}

function formatMoney(value: number | null, currency: string) {
  return value === null ? '—' : `${currency} ${formatNumber(value)}`
}

function totalsByCurrencyWithDefaults(totals: Record<string, number | null>) {
  const preferred = DISPLAY_CURRENCIES.map(
    (currency) => [currency, Object.hasOwn(totals, currency) ? totals[currency] : 0] as const
  )
  const others = Object.entries(totals).filter(
    ([currency]) =>
      !DISPLAY_CURRENCIES.includes(currency as (typeof DISPLAY_CURRENCIES)[number])
  )
  return [...preferred, ...others]
}

function commissionTotalsByCurrency(
  rows: CommissionRow[],
  amountForRow: (row: CommissionRow) => number | null = (row) => row.commission
) {
  const totals = rows.reduce<Record<string, number | null>>((result, row) => {
    const previous = Object.hasOwn(result, row.commissionCurrency) ? result[row.commissionCurrency] : 0
    const amount = amountForRow(row)
    result[row.commissionCurrency] = previous === null || amount === null ? null : previous + amount
    return result
  }, {})
  return totalsByCurrencyWithDefaults(totals)
}

function commissionTotalUsd(
  rows: CommissionRow[],
  amountForRow: (row: CommissionRow) => number | null = (row) => row.commissionUsd
) {
  return rows.reduce<number | null>((total, row) => {
    const amount = amountForRow(row)
    return total === null || amount === null ? null : total + amount
  }, 0)
}

function combineCurrencyTotals(
  first: readonly (readonly [string, number | null])[],
  second: readonly (readonly [string, number | null])[],
  secondMultiplier = 1
) {
  const totals: Record<string, number | null> = {}
  for (const [currency, amount] of first) totals[currency] = amount
  for (const [currency, amount] of second) {
    const previous = Object.hasOwn(totals, currency) ? totals[currency] : 0
    totals[currency] = previous === null || amount === null ? null : previous + amount * secondMultiplier
  }
  return totalsByCurrencyWithDefaults(totals)
}

function addTotals(...amounts: (number | null)[]) {
  return amounts.reduce<number | null>(
    (total, amount) => total === null || amount === null ? null : total + amount,
    0
  )
}

function formatDate(value: string) {
  return formatDisplayDate(value.slice(0, 10))
}

function artistLabel(artwork: Artwork) {
  return [artwork.artist?.last_name, artwork.artist?.first_name]
    .filter(Boolean)
    .join(' ')
}

function titleLabel(artwork: Artwork) {
  return [artwork.title, formatArtworkYears(artwork.year_execution, artwork.year_execution_start)].filter(Boolean).join(', ')
}

function contactLabel(contact: Contact | null) {
  return (
    contact?.company_name ||
    [contact?.first_name, contact?.last_name].filter(Boolean).join(' ') ||
    '—'
  )
}

function proposedToContacts(artwork: Artwork) {
  const contacts = new Map<string, Contact>()
  for (const proposal of artwork.artwork_proposals) {
    if (proposal.contact) contacts.set(proposal.contact.id, proposal.contact)
  }
  return [...contacts.values()]
}

function recipientKey(artworkId: string, contactId: string) {
  return `${artworkId}:${contactId}`
}

function uniqueLegacyInvoiceRows<T extends { id: string; legacyInvoice: boolean }>(rows: T[]) {
  const seen = new Set<string>()
  return rows.filter((row) => {
    if (!row.legacyInvoice) return true
    if (seen.has(row.id)) return false
    seen.add(row.id)
    return true
  })
}

function invoicedRateCategory(row: CommissionRow): 'first' | 'second' | 'special' | 'unknown' {
  const rate = row.appliedRate
  if (rate === null || !Number.isFinite(rate)) return 'unknown'
  const isFirstRate = Math.abs(rate - STANDARD_RATE) < 1e-10
  const isSecondRate = Math.abs(rate - REDUCED_RATE) < 1e-10
  const isSpecialRate = row.exceptionalRate !== null || row.clientRate !== null
  const isSeptieme = row.legacyInvoice
    ? proposedToContacts(row).some((contact) => normalize(contact.company_name).trim() === 'septieme')
    : normalize(row.recipient?.company_name).trim() === 'septieme'
  const isSeptieme2026SecondRate =
    row.year === '2026' && isSeptieme && isSecondRate

  if (isSeptieme2026SecondRate) return 'second'
  if (isSpecialRate) return 'special'
  if (isFirstRate) return 'first'
  if (isSecondRate) return 'second'
  return 'special'
}

function buyerLabel(contact: Artwork['buyer']) {
  return (
    contact?.company_name ||
    [contact?.first_name, contact?.last_name].filter(Boolean).join(' ') ||
    '—'
  )
}

function rateToUsd(
  currency: string,
  date: string,
  ratesByKey: Map<string, number>
) {
  if (currency === 'USD') return 1
  const isoDate = date.slice(0, 10)
  return ratesByKey.get(`${isoDate}:${currency}:USD`) ?? null
}

function exportWorkbook(rows: CommissionRow[], year: string, groupLabel: string) {
  const commissionTotals = Object.entries(
    rows.reduce<Record<string, number>>((totals, row) => {
      totals[row.commissionCurrency] =
        (totals[row.commissionCurrency] ?? 0) + (row.commission ?? 0)
      return totals
    }, {})
  )
  const worksheet = XLSX.utils.aoa_to_sheet([
    [`Blondeau & Cie commissions — ${groupLabel} — ${year}`],
    [],
    [
      'Purchase date',
      'Buyer',
      'Artist',
      'Title',
      'Medium',
      'Proposed to',
      'Purchase price',
      'Currency',
      'Purchase price USD',
      'Commission base',
      'Base currency',
      'FX to USD',
      'Commission rate',
      'Commission',
      'Commission USD',
      'Commission currency',
      'Exceptional rate',
    ],
    ...rows.map((row) => [
      formatDate(row.date_acquisition),
      row.company,
      artistLabel(row),
      titleLabel(row),
      row.medium ?? '',
      row.recipient ? contactLabel(row.recipient) : '',
      row.cost_amount,
      row.cost_currency,
      row.purchaseUsd ?? '',
      row.commissionBase ?? '',
      row.commissionCurrency,
      row.commissionCurrency === 'USD'
        ? 1
        : row.commissionUsd === null || row.commission === null
          ? ''
          : row.commissionUsd / row.commission,
      row.appliedRate,
      row.commission ?? '',
      row.commissionUsd ?? '',
      row.commissionCurrency,
      row.exceptionalRate ?? '',
    ]),
    [],
    ...commissionTotals.map(([currency, amount], index) => [
      index === 0 ? 'TOTAL' : '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      index === 0 ? rows.reduce((sum, row) => sum + (row.purchaseUsd ?? 0), 0) : '',
      '',
      '',
      '',
      '',
      '',
      amount,
      currency,
      '',
    ]),
  ])

  worksheet['!margins'] = { ...excelPageMargins }
  worksheet['!cols'] = [
    { wch: 12 },
    { wch: 16 },
    { wch: 25 },
    { wch: 36 },
    { wch: 32 },
    { wch: 30 },
    { wch: 16 },
    { wch: 10 },
    { wch: 18 },
    { wch: 18 },
    { wch: 14 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
  ]
  worksheet['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 14 } }]

  for (let column = 0; column <= 14; column += 1) {
    const cell = XLSX.utils.encode_cell({ r: 2, c: column })
    worksheet[cell].s = {
      fill: { fgColor: { rgb: '006039' } },
      font: { color: { rgb: 'FFFFFF' }, bold: true },
      alignment: { horizontal: 'center' },
    }
  }
  ;['I', 'L', 'M', 'O'].forEach((column) => {
    for (let row = 3; row <= rows.length + 4; row += 1) {
      const cell = worksheet[`${column}${row}`]
      if (cell) cell.z = column === 'L' || column === 'O' ? '0.00%' : '#,##0'
    }
  })

  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Commissions')
  const companyFileLabel = groupLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  XLSX.writeFile(workbook, `commissions-${companyFileLabel}-${year}.xlsx`)
}

export default function CommissionsPage() {
  const { matchesClient, isFilterActive: isClientFilterActive } = useClientFilter()
  const [artworks, setArtworks] = useState<Artwork[]>([])
  const [fxRates, setFxRates] = useState<FxRate[]>([])
  const [exceptionalRates, setExceptionalRates] = useState<Record<string, number>>({})
  const [clientCommissionRates, setClientCommissionRates] = useState<Record<string, number>>({})
  const [recipientSchedules, setRecipientSchedules] = useState<RecipientSchedule[]>([])
  const [recipientOverrides, setRecipientOverrides] = useState<RecipientOverride[]>([])
  const [recipientInvoices, setRecipientInvoices] = useState<RecipientInvoice[]>([])
  const [invoices, setInvoices] = useState<Record<string, Invoice>>({})
  const [correctionInvoices, setCorrectionInvoices] = useState<Record<string, CorrectionInvoice>>({})
  const [year, setYear] = useState('')
  const [proposedToId, setProposedToId] = useState('all')
  const [loading, setLoading] = useState(true)
  const [savingInvoiceId, setSavingInvoiceId] = useState<string | null>(null)
  const [draftInvoiceDates, setDraftInvoiceDates] = useState<Record<string, string>>({})
  const [draftInvoiceFiles, setDraftInvoiceFiles] = useState<Record<string, File | undefined>>({})
  const [draftCorrectionDates, setDraftCorrectionDates] = useState<Record<string, string>>({})
  const [draftCorrectionFiles, setDraftCorrectionFiles] = useState<Record<string, File | undefined>>({})
  const [shownCorrectionCompanies, setShownCorrectionCompanies] = useState<LegacyCompany[]>([])
  const [draftFxRates, setDraftFxRates] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [printingCorrectionCompany, setPrintingCorrectionCompany] = useState<LegacyCompany | null>(null)
  const correctionTables = useRef<Partial<Record<LegacyCompany, HTMLTableElement>>>({})
  const commissionsTable = useRef<HTMLTableElement>(null)
  const [printingCommissions, setPrintingCommissions] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [loadFailed, setLoadFailed] = useState(false)

  async function printCommissions(calendarYear: string) {
    if (!commissionsTable.current) return
    setPrintingCommissions(true)
    try {
      await printCommissionCorrections(
        commissionsTable.current,
        `Commissions — ${selectedRecipientLabel} — ${calendarYear}`,
        true
      )
    } catch (printError) {
      setError(printError instanceof Error ? printError.message : 'Unable to print commissions.')
    } finally {
      setPrintingCommissions(false)
    }
  }

  async function printCorrections(correctionCompany: LegacyCompany, calendarYear: string) {
    flushSync(() => setPrintingCorrectionCompany(correctionCompany))
    try {
      const table = correctionTables.current[correctionCompany]
      if (!table) throw new Error('Unable to find the correction table to print.')
      await printCommissionCorrections(
        table,
        `Correction commissions — ${correctionCompany === 'Florac' ? 'Florac Works' : correctionCompany} — ${calendarYear}`
      )
    } catch (printError) {
      setError(printError instanceof Error ? printError.message : 'Unable to print commission corrections.')
    } finally {
      setPrintingCorrectionCompany(null)
    }
  }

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
              reject(new Error('Loading commissions timed out. Please try again.'))
              controller.abort()
            }, 30_000)
          }),
        ])
      } catch (loadError) {
        if (cancelled) return
        console.error('LOAD COMMISSIONS ERROR:', loadError)
        setError(loadError instanceof Error ? loadError.message : 'Unable to load commissions.')
        setLoadFailed(true)
      } finally {
        clearTimeout(timeout)
        if (!cancelled) setLoading(false)
      }
    }

    async function loadData() {
      const [response, scheduleResponse] = await Promise.all([
        fetchWithAuth('/api/commissions', { signal: controller.signal }),
        fetchWithAuth('/api/commission-schedules', { signal: controller.signal }),
      ])
      if (cancelled || controller.signal.aborted) return
      if (!response.headers.get('content-type')?.includes('application/json') ||
          !scheduleResponse.headers.get('content-type')?.includes('application/json')) {
        throw new Error(`Unable to load commissions: the server returned an unexpected response (HTTP ${response.status}).`)
      }
      const payload = (await response.json()) as {
        artworks?: Artwork[]
        fxRates?: FxRate[]
        commissionRates?: CommissionRate[]
        clientCommissionRates?: ClientCommissionRate[]
        invoices?: Invoice[]
        correctionInvoices?: CorrectionInvoice[]
        error?: string
      }
      const schedulePayload = (await scheduleResponse.json()) as {
        schedules?: RecipientSchedule[]
        overrides?: RecipientOverride[]
        invoices?: RecipientInvoice[]
        error?: string
      }
      if (cancelled || controller.signal.aborted) return

      if (!response.ok) {
        throw new Error(payload.error ?? `Unable to load commissions (HTTP ${response.status}).`)
      }
      if (!scheduleResponse.ok) {
        throw new Error(schedulePayload.error ?? `Unable to load commission schedules (HTTP ${scheduleResponse.status}).`)
      }
      {
        if (!payload || !Array.isArray(payload.artworks) || !Array.isArray(payload.fxRates) ||
            !Array.isArray(payload.commissionRates) || !Array.isArray(payload.invoices) ||
            !Array.isArray(payload.clientCommissionRates) ||
            !Array.isArray(payload.correctionInvoices) ||
            !schedulePayload || !Array.isArray(schedulePayload.schedules) ||
            !Array.isArray(schedulePayload.overrides) || !Array.isArray(schedulePayload.invoices)) {
          throw new Error('Unable to load commissions: the server returned invalid commission data.')
        }
        setArtworks(payload.artworks ?? [])
        setFxRates(payload.fxRates ?? [])
        setExceptionalRates(
          Object.fromEntries(
            (payload.commissionRates ?? []).map((commissionRate) => [
              commissionRate.artwork_id,
              Number(commissionRate.rate),
            ])
          )
        )
        setClientCommissionRates(
          Object.fromEntries(
            (payload.clientCommissionRates ?? []).map((commissionRate) => [
              commissionRate.buyer_contact_id,
              Number(commissionRate.rate),
            ])
          )
        )
        setRecipientSchedules(schedulePayload.schedules)
        setRecipientOverrides(schedulePayload.overrides)
        setRecipientInvoices(schedulePayload.invoices)
        setInvoices(
          Object.fromEntries(
            (payload.invoices ?? []).map((invoice) => [invoice.artwork_id, invoice])
          )
        )
        setCorrectionInvoices(
          Object.fromEntries(
            (payload.correctionInvoices ?? []).map((invoice) => [
              `${invoice.calendar_year}:${invoice.company}`,
              invoice,
            ])
          )
        )
      }
    }

    void load()
    return () => {
      cancelled = true
      clearTimeout(timeout)
      controller.abort()
    }
  }, [loadAttempt])

  const years = useMemo(
    () =>
      [...new Set(artworks.map((artwork) => artwork.date_acquisition.slice(0, 4)))].sort(
        (first, second) => second.localeCompare(first)
      ),
    [artworks]
  )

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

  const selectedRecipientLabel =
    proposedToId === 'all'
      ? 'All recipients'
      : recipientOptions.find((option) => option.id === proposedToId)?.label ?? 'Recipient'

  const annualRows = useMemo(() => {
    const ratesByKey = new Map(
      fxRates.map((rate) => [
        `${rate.rate_date}:${rate.from_currency}:${rate.to_currency}`,
        Number(rate.rate),
      ])
    )
    const rateByArtworkId = exceptionalRates
    const annualArtworks = artworks
      .map((artwork) => {
        if (artwork.date_acquisition.slice(0, 4) !== selectedYear) return null
        if (!artwork.buyer?.id) return null
        const artworkCompany = companyForArtwork(artwork)
        const exceptionalRate = rateByArtworkId[artwork.id] ?? null
        const clientRate = clientCommissionRates[artwork.buyer.id] ?? null
        const conversionRate = rateToUsd(
          artwork.cost_currency,
          artwork.date_acquisition,
          ratesByKey
        )
        return {
          ...artwork,
          company: buyerLabel(artwork.buyer),
          buyerContactId: artwork.buyer.id,
          legacyCompany: artworkCompany,
          year: selectedYear,
          purchaseUsd: conversionRate === null ? null : artwork.cost_amount * conversionRate,
          clientRate,
          exceptionalRate,
        }
      })
      .filter((artwork): artwork is NonNullable<typeof artwork> => artwork !== null)

    const orderedArtworks = annualArtworks
      .sort((first, second) => first.date_acquisition.localeCompare(second.date_acquisition))
    const historicalArtworks = orderedArtworks.filter((artwork) => artwork.legacyCompany !== null)
    const standardRates = annualStandardCommissionRates(historicalArtworks.map(artwork => ({
      id: artwork.id,
      acquisitionDate: artwork.date_acquisition,
      purchaseUsd: artwork.purchaseUsd,
      exceptionalRate: artwork.exceptionalRate ?? artwork.clientRate,
      invoicedAt: invoices[artwork.id]?.invoiced_at ?? null,
    })))
    return orderedArtworks.map((artwork) => {
        const standardRate = standardRates.get(artwork.id) ?? null
        const appliedRate = artwork.exceptionalRate ?? artwork.clientRate ?? standardRate
        const isAuction = artwork.auctions === true
        const commissionBase =
          isAuction ? artwork.sold_hammer : artwork.cost_amount
        const commissionCurrency =
          isAuction ? artwork.auction_currency ?? artwork.cost_currency : artwork.cost_currency
        const commissionConversionRate = rateToUsd(
          commissionCurrency,
          artwork.date_acquisition,
          ratesByKey
        )
        return {
          ...artwork,
          standardRate,
          appliedRate,
          commissionBase,
          commissionCurrency,
          commissionBaseUsd:
            commissionBase === null || commissionConversionRate === null
              ? null
              : commissionBase * commissionConversionRate,
          commission: commissionBase === null || appliedRate === null ? null : commissionBase * appliedRate,
          commissionUsd:
            commissionBase === null || commissionConversionRate === null || appliedRate === null
              ? null
              : commissionBase * appliedRate * commissionConversionRate,
          invoicedAt: invoices[artwork.id]?.invoiced_at ?? null,
          invoiceUrl: invoices[artwork.id]?.invoice_url ?? null,
        }
      })
  }, [artworks, clientCommissionRates, exceptionalRates, fxRates, invoices, selectedYear])

  const scheduledRows = useMemo(() => {
    const ratesByKey = new Map(
      fxRates.map((rate) => [
        `${rate.rate_date}:${rate.from_currency}:${rate.to_currency}`,
        Number(rate.rate),
      ])
    )
    const schedulesByContact = new Map(
      recipientSchedules
        .filter((schedule) => schedule.calendar_year === Number(selectedYear))
        .map((schedule) => [schedule.contact_id, {
          basis: schedule.basis,
          currency: schedule.currency,
          effectiveFrom: schedule.effective_from,
          tiers: schedule.tiers,
        } satisfies CommissionSchedule])
    )
    const overridesByKey = new Map(
      recipientOverrides.map((override) => [
        recipientKey(override.artwork_id, override.contact_id),
        Number(override.rate),
      ])
    )
    const invoicesByKey = new Map(
      recipientInvoices.map((invoice) => [
        recipientKey(invoice.artwork_id, invoice.contact_id),
        invoice,
      ])
    )
    const resultsByKey = new Map<string, ReturnType<typeof calculateScheduledCommissions> extends Map<string, infer T> ? T : never>()

    for (const [contactId, schedule] of schedulesByContact) {
      const purchases = annualRows
        .filter((row) => proposedToContacts(row).some((contact) => contact.id === contactId))
        .map((row) => ({
          id: row.id,
          acquisitionDate: row.date_acquisition,
          purchaseAmount: Number(row.cost_amount),
          purchaseCurrency: row.cost_currency,
          commissionBase: row.commissionBase === null ? null : Number(row.commissionBase),
          commissionCurrency: row.commissionCurrency,
          overrideRate: overridesByKey.get(recipientKey(row.id, contactId)) ?? null,
        }))
      const results = calculateScheduledCommissions(
        schedule,
        purchases,
        (amount, from, to, date) => convertCommissionCurrency(amount, from, to, date, ratesByKey)
      )
      for (const [artworkId, result] of results) {
        resultsByKey.set(recipientKey(artworkId, contactId), result)
      }
    }

    return annualRows.flatMap((row) => {
      const recipients = proposedToContacts(row)
      const contacts: (Contact | null)[] = recipients.length > 0 ? recipients : [null]
      return contacts.map((recipient) => {
        const contactId = recipient?.id ?? null
        const key = contactId ? recipientKey(row.id, contactId) : ''
        const recipientInvoice = contactId ? invoicesByKey.get(key) : undefined
        const legacyInvoice = !recipientInvoice && row.invoicedAt !== null
        const overrideRate = contactId ? overridesByKey.get(key) ?? null : null
        const scheduleResult = contactId ? resultsByKey.get(key) : undefined
        const commissionBase = row.commissionBase
        let appliedRate: number | null = null
        let commission: number | null = null
        let commissionCurrency = row.commissionCurrency
        const invoicedAt = recipientInvoice?.invoiced_at ?? row.invoicedAt
        const invoiceUrl = recipientInvoice?.invoice_url ?? row.invoiceUrl

        if (legacyInvoice) {
          appliedRate = row.appliedRate
          commission = row.commission
        } else if (recipientInvoice) {
          commissionCurrency = recipientInvoice.commission_currency
          commission = Number(recipientInvoice.commission_amount)
          appliedRate = commissionBase === null || commissionBase === 0 || commissionCurrency !== row.commissionCurrency
            ? null
            : commission / commissionBase
        } else if (scheduleResult) {
          appliedRate = scheduleResult.rate
          commission = scheduleResult.amount
        } else if (overrideRate !== null && commissionBase !== null) {
          appliedRate = overrideRate
          commission = commissionBase * overrideRate
        }

        const commissionConversionRate = rateToUsd(
          commissionCurrency,
          row.date_acquisition,
          ratesByKey
        )
        return {
          ...row,
          recipient,
          recipientContactId: contactId,
          invoiceKey: contactId ? key : row.id,
          legacyInvoice: Boolean(legacyInvoice),
          exceptionalRate: legacyInvoice ? row.exceptionalRate : overrideRate,
          clientRate: legacyInvoice ? row.clientRate : null,
          standardRate: legacyInvoice ? row.standardRate : scheduleResult?.rate ?? null,
          appliedRate,
          commissionCurrency,
          commission,
          commissionUsd:
            commission === null || commissionConversionRate === null
              ? null
              : commission * commissionConversionRate,
          invoicedAt,
          invoiceUrl,
          missingExchangeRate: scheduleResult?.missingExchangeRate ?? false,
        }
      })
    })
  }, [
    annualRows,
    fxRates,
    recipientInvoices,
    recipientOverrides,
    recipientSchedules,
    selectedYear,
  ])

  const rows = useMemo(
    () =>
      scheduledRows.filter(
        (row) =>
          (proposedToId === 'all' || row.recipientContactId === proposedToId) &&
          matchesClient(row.id)
      ),
    [scheduledRows, proposedToId, matchesClient]
  )

  const annualQualifyingUsd = useMemo(() => {
    const ratesByKey = new Map(
      fxRates.map((rate) => [
        `${rate.rate_date}:${rate.from_currency}:${rate.to_currency}`,
        Number(rate.rate),
      ])
    )

    return artworks.reduce((sum, artwork) => {
      if (
        companyForArtwork(artwork) === null ||
        artwork.date_acquisition.slice(0, 4) !== selectedYear ||
        exceptionalRates[artwork.id] !== undefined ||
        clientCommissionRates[artwork.buyer?.id ?? ''] !== undefined
      ) {
        return sum
      }

      const conversionRate = rateToUsd(
        artwork.cost_currency,
        artwork.date_acquisition,
        ratesByKey
      )
      return sum + (conversionRate === null ? 0 : artwork.cost_amount * conversionRate)
    }, 0)
  }, [artworks, clientCommissionRates, exceptionalRates, fxRates, selectedYear])

  const standardRate = annualQualifyingUsd >= THRESHOLD_USD ? REDUCED_RATE : STANDARD_RATE

  const invoicedRows = useMemo(
    () => uniqueLegacyInvoiceRows(rows.filter((row) => row.invoicedAt !== null)),
    [rows]
  )

  const firstThresholdInvoicedRows = useMemo(
    () => invoicedRows.filter((row) => invoicedRateCategory(row) === 'first'),
    [invoicedRows]
  )

  const secondThresholdInvoicedRows = useMemo(
    () => invoicedRows.filter((row) => invoicedRateCategory(row) === 'second'),
    [invoicedRows]
  )

  const specialRateInvoicedRows = useMemo(
    () => invoicedRows.filter((row) => invoicedRateCategory(row) === 'special'),
    [invoicedRows]
  )

  const unknownRateInvoicedRows = useMemo(
    () => invoicedRows.filter((row) => invoicedRateCategory(row) === 'unknown'),
    [invoicedRows]
  )

  const commissionsToInvoiceRows = useMemo(
    () => rows.filter((row) => row.invoicedAt === null),
    [rows]
  )

  const commissionsToInvoiceUsdTotal = useMemo(
    () => commissionTotalUsd(commissionsToInvoiceRows),
    [commissionsToInvoiceRows]
  )

  const commissionsToInvoiceTotalsByCurrency = useMemo(
    () => commissionTotalsByCurrency(commissionsToInvoiceRows),
    [commissionsToInvoiceRows]
  )

  const correctionSummaries = useMemo(() => {
    if (annualQualifyingUsd < THRESHOLD_USD) return []

    return (['Florac', 'Léopold Meyer'] as const).map((correctionCompany) => {
      const amount = annualRows
        .filter(
          (row) =>
            row.legacyCompany === correctionCompany &&
            row.exceptionalRate === null &&
            row.clientRate === null &&
            row.appliedRate === STANDARD_RATE &&
            row.invoicedAt !== null
        )
        .reduce((sum, row) => sum - (row.commissionBaseUsd ?? 0) * 0.01, 0)
      const key = `${selectedYear}:${correctionCompany}`
      return {
        company: correctionCompany,
        amount,
        invoicedAt: correctionInvoices[key]?.invoiced_at ?? null,
        invoiceUrl: correctionInvoices[key]?.invoice_url ?? null,
        key,
      }
    })
  }, [annualQualifyingUsd, annualRows, correctionInvoices, selectedYear])

  const displayedCorrections = useMemo(
    () =>
      correctionSummaries.filter(
        (correction) =>
          (proposedToId === 'all' ||
            rows.some((row) => row.legacyCompany === correction.company)) &&
          (!isClientFilterActive || rows.some((row) => row.legacyCompany === correction.company))
      ),
    [correctionSummaries, isClientFilterActive, proposedToId, rows]
  )

  const firstThresholdInvoicedTotalsByCurrency = useMemo(
    () => commissionTotalsByCurrency(firstThresholdInvoicedRows),
    [firstThresholdInvoicedRows]
  )

  const firstThresholdInvoicedUsdTotal = useMemo(
    () => commissionTotalUsd(firstThresholdInvoicedRows),
    [firstThresholdInvoicedRows]
  )

  const secondThresholdInvoicedTotalsByCurrency = useMemo(
    () => commissionTotalsByCurrency(secondThresholdInvoicedRows),
    [secondThresholdInvoicedRows]
  )

  const secondThresholdInvoicedUsdTotal = useMemo(
    () => commissionTotalUsd(secondThresholdInvoicedRows),
    [secondThresholdInvoicedRows]
  )

  const thresholdCorrectionRows = useMemo(
    () => annualQualifyingUsd < THRESHOLD_USD
      ? []
      : uniqueLegacyInvoiceRows(rows).filter(
        (row) =>
          row.legacyInvoice &&
          row.legacyCompany !== null &&
          row.exceptionalRate === null &&
          row.clientRate === null &&
          row.appliedRate === STANDARD_RATE &&
          row.invoicedAt !== null
      ),
    [annualQualifyingUsd, rows]
  )

  const thresholdCorrectionTotalsByCurrency = useMemo(
    () =>
      commissionTotalsByCurrency(
        thresholdCorrectionRows,
        (row) => row.commissionBase === null ? null : row.commissionBase * 0.01
      ),
    [thresholdCorrectionRows]
  )

  const thresholdCorrectionUsdTotal = useMemo(
    () =>
      commissionTotalUsd(
        thresholdCorrectionRows,
        (row) => row.commissionBaseUsd === null ? null : row.commissionBaseUsd * 0.01
      ),
    [thresholdCorrectionRows]
  )

  const invoicedFirstThresholdNetTotalsByCurrency = useMemo(
    () =>
      combineCurrencyTotals(
        firstThresholdInvoicedTotalsByCurrency,
        thresholdCorrectionTotalsByCurrency,
        -1
      ),
    [firstThresholdInvoicedTotalsByCurrency, thresholdCorrectionTotalsByCurrency]
  )

  const invoicedFirstThresholdNetUsdTotal = addTotals(
    firstThresholdInvoicedUsdTotal,
    thresholdCorrectionUsdTotal === null ? null : -thresholdCorrectionUsdTotal
  )

  const grandInvoicedTotalsByCurrency = useMemo(
    () =>
      combineCurrencyTotals(
        combineCurrencyTotals(
          invoicedFirstThresholdNetTotalsByCurrency,
          secondThresholdInvoicedTotalsByCurrency
        ),
        commissionTotalsByCurrency([...specialRateInvoicedRows, ...unknownRateInvoicedRows])
      ),
    [invoicedFirstThresholdNetTotalsByCurrency, secondThresholdInvoicedTotalsByCurrency, specialRateInvoicedRows, unknownRateInvoicedRows]
  )

  const grandInvoicedUsdTotal = addTotals(
    invoicedFirstThresholdNetUsdTotal,
    secondThresholdInvoicedUsdTotal,
    commissionTotalUsd(specialRateInvoicedRows),
    commissionTotalUsd(unknownRateInvoicedRows)
  )

  function renderCurrencyTotals(
    totals: readonly (readonly [string, number | null])[],
    usdTotal: number | null
  ) {
    return (
      <div className="flex flex-nowrap items-baseline justify-end gap-3 tabular-nums">
        {totals.map(([currency, amount]) => (
          <span key={currency} className="whitespace-nowrap font-normal">
            {amount === null ? `${currency} —` : formatMoney(amount, currency)}
          </span>
        ))}
        <span className="whitespace-nowrap border-l pl-3 font-bold">
          Total USD {usdTotal === null ? '—' : formatNumber(usdTotal)}
        </span>
      </div>
    )
  }

  const tableRows = useMemo<CommissionRow[]>(
    () =>
      rows.map((row) => {
        const isCorrectionShown =
          row.legacyInvoice &&
          proposedToContacts(row).length === 1 &&
          row.legacyCompany !== null &&
          (shownCorrectionCompanies.includes(row.legacyCompany) ||
            correctionInvoices[`${selectedYear}:${row.legacyCompany}`]?.invoiced_at !== undefined) &&
          row.exceptionalRate === null &&
          row.clientRate === null &&
          row.appliedRate === STANDARD_RATE &&
          row.invoicedAt !== null &&
          row.commissionBase !== null

        if (!isCorrectionShown || row.commissionBase === null) return row

        return {
          ...row,
          appliedRate: REDUCED_RATE,
          originalCommission: row.commission,
          originalCommissionUsd: row.commissionUsd,
          commission: row.commissionBase * REDUCED_RATE,
          commissionUsd:
            row.commissionBaseUsd === null
              ? null
              : row.commissionBaseUsd * REDUCED_RATE,
          isCorrectionApplied: true,
        }
      }),
    [correctionInvoices, rows, selectedYear, shownCorrectionCompanies]
  )

  const groupedRows = useMemo(() => {
    const groups = new Map<string, {
      id: string
      label: string
      buyers: Map<string, { id: string; label: string; rows: CommissionRow[] }>
    }>()

    for (const row of tableRows) {
      const recipientId = row.recipientContactId ?? 'unknown'
      let group = groups.get(recipientId)
      if (!group) {
        group = {
          id: recipientId,
          label: row.recipient ? contactLabel(row.recipient) : 'No proposed-to contact',
          buyers: new Map(),
        }
        groups.set(recipientId, group)
      }

      let buyer = group.buyers.get(row.buyerContactId)
      if (!buyer) {
        buyer = {
          id: row.buyerContactId,
          label: row.company,
          rows: [],
        }
        group.buyers.set(row.buyerContactId, buyer)
      }
      buyer.rows.push(row)
    }

    return [...groups.values()].map((group) => ({
      ...group,
      buyers: [...group.buyers.values()],
    }))
  }, [tableRows])

  function correctionRowsForCompany(correctionCompany: LegacyCompany) {
    return annualRows.filter(
      (row) =>
        row.legacyCompany === correctionCompany &&
        row.exceptionalRate === null &&
        row.clientRate === null &&
        row.appliedRate === STANDARD_RATE &&
        row.invoicedAt !== null &&
        row.commissionBase !== null &&
        row.commissionBaseUsd !== null
    )
  }

  function fxKey(rateDate: string, fromCurrency: string) {
    return `${rateDate}:${fromCurrency}:USD`
  }

  function getFxRate(rateDate: string, fromCurrency: string) {
    return fxRates.find(
      (fxRate) =>
        fxRate.rate_date === rateDate &&
        fxRate.from_currency === fromCurrency &&
        fxRate.to_currency === 'USD'
    )
  }

  async function saveFxRate(rateDate: string, fromCurrency: string) {
    const key = fxKey(rateDate, fromCurrency)
    if (!Object.hasOwn(draftFxRates, key)) return

    const rate = Number(draftFxRates[key])
    if (!Number.isFinite(rate) || rate <= 0) {
      setError('The exchange rate must be greater than zero.')
      return
    }

    setError('')
    try {
      const response = await fetchWithAuth('/api/commissions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rateDate, fromCurrency, rate }),
      })
      const payload = (await response.json()) as { error?: string; fxRate?: FxRate }
      const savedFxRate = payload.fxRate
      if (!response.ok || !savedFxRate) {
        throw new Error(payload.error ?? 'Unable to save the exchange rate.')
      }
      setFxRates((previous) => [
        ...previous.filter(
          (fxRate) =>
            !(
              fxRate.rate_date === rateDate &&
              fxRate.from_currency === fromCurrency &&
              fxRate.to_currency === 'USD'
            )
        ),
        savedFxRate,
      ])
      setDraftFxRates((previous) => {
        const next = { ...previous }
        delete next[key]
        return next
      })
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save.')
    }
  }

  async function saveRecipientInvoice(row: CommissionRow) {
    if (savingInvoiceId) return
    if (!row.recipientContactId || row.legacyInvoice) {
      setError('Existing artwork invoices cannot be changed here.')
      return
    }
    const artworkId = row.id
    const contactId = row.recipientContactId
    const key = row.invoiceKey
    const hasDraftDate = Object.hasOwn(draftInvoiceDates, key)
    const invoicedAt = hasDraftDate
      ? draftInvoiceDates[key]
      : row.invoicedAt ?? ''
    if (!invoicedAt) {
      if (draftInvoiceFiles[key] || !row.invoicedAt) {
        setError('Choose an invoice date before saving an invoice file.')
        return
      }

      setError('')
      setSavingInvoiceId(key)
      try {
        const response = await fetchWithAuth('/api/commissions', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: 'recipient', artworkId, contactId }),
        })
        const payload = (await response.json()) as { error?: string }
        if (!response.ok) {
          throw new Error(payload.error ?? 'Unable to delete the invoice.')
        }
        setRecipientInvoices((previous) =>
          previous.filter((invoice) => !(invoice.artwork_id === artworkId && invoice.contact_id === contactId))
        )
        setDraftInvoiceDates((previous) => {
          const next = { ...previous }
          delete next[key]
          return next
        })
        setDraftInvoiceFiles((previous) => {
          const next = { ...previous }
          delete next[key]
          return next
        })
      } catch (saveError) {
        setError(saveError instanceof Error ? saveError.message : 'Unable to delete.')
      } finally {
        setSavingInvoiceId(null)
      }
      return
    }
    if (row.commission === null) {
      setError('The commission cannot be calculated without a commission base and exchange rate.')
      return
    }
    const invoiceUrl = row.invoiceUrl ?? ''
    const file = draftInvoiceFiles[key]
    const invoice = {
      kind: 'recipient',
      artworkId,
      contactId,
      invoicedAt,
      invoiceUrl,
      commissionAmount: row.commission,
      commissionCurrency: row.commissionCurrency,
    }
    const form = new FormData()
    if (file) {
      form.append('file', file)
      form.append('invoice', JSON.stringify(invoice))
    }

    setError('')
    setSavingInvoiceId(key)
    try {
      const response = await fetchWithAuth('/api/commissions', {
        method: 'POST',
        headers: file ? undefined : { 'Content-Type': 'application/json' },
        body: file ? form : JSON.stringify(invoice),
      })
      const payload = (await response.json()) as { error?: string; recipientInvoice?: RecipientInvoice }
      if (!response.ok || !payload.recipientInvoice) {
        throw new Error(payload.error ?? 'Unable to save the invoice.')
      }
      setRecipientInvoices((previous) => [
        ...previous.filter((invoiceItem) =>
          !(invoiceItem.artwork_id === artworkId && invoiceItem.contact_id === contactId)
        ),
        payload.recipientInvoice!,
      ])
      setDraftInvoiceDates((previous) => {
        const next = { ...previous }
        delete next[key]
        return next
      })
      setDraftInvoiceFiles((previous) => {
        const next = { ...previous }
        delete next[key]
        return next
      })
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save.')
    } finally {
      setSavingInvoiceId(null)
    }
  }

  async function saveCorrectionInvoice(
    correctionCompany: LegacyCompany,
    key: string,
    correctionRows: { id: string; commissionBase: number | null }[]
  ) {
    if (savingInvoiceId) return
    const invoicedAt =
      draftCorrectionDates[key] ?? correctionInvoices[key]?.invoiced_at
    if (!invoicedAt) return
    const invoiceUrl = correctionInvoices[key]?.invoice_url ?? ''
    const file = draftCorrectionFiles[key]
    const invoice = {
      kind: 'correction',
      calendarYear: Number(selectedYear),
      company: correctionCompany,
      invoicedAt,
      invoiceUrl,
      artworkCommissions: correctionRows.map((row) => ({
        artworkId: row.id,
        commissionAmount: row.commissionBase! * REDUCED_RATE,
      })),
    }
    const form = new FormData()
    if (file) {
      form.append('file', file)
      form.append('invoice', JSON.stringify(invoice))
    }

    setError('')
    setSavingInvoiceId(key)
    try {
      const response = await fetchWithAuth('/api/commissions', {
        method: 'POST',
        headers: file ? undefined : { 'Content-Type': 'application/json' },
        body: file ? form : JSON.stringify(invoice),
      })
      const payload = (await response.json()) as {
        error?: string
        correctionInvoice?: CorrectionInvoice
      }
      if (!response.ok || !payload.correctionInvoice) {
        throw new Error(payload.error ?? 'Unable to save the correction.')
      }
      setCorrectionInvoices((previous) => ({
        ...previous,
        [`${payload.correctionInvoice!.calendar_year}:${payload.correctionInvoice!.company}`]:
          payload.correctionInvoice!,
      }))
      setDraftCorrectionDates((previous) => {
        const next = { ...previous }
        delete next[key]
        return next
      })
      setDraftCorrectionFiles((previous) => {
        const next = { ...previous }
        delete next[key]
        return next
      })
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save.')
    } finally {
      setSavingInvoiceId(null)
    }
  }

  return (
    <div className="p-6 pt-20 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Commissions</h1>
          <p className="text-sm text-gray-600">
            Commissions are calculated for each proposed-to contact and grouped by buyer. A saved schedule is required; buyer rates are not used as a fallback.
          </p>
          <p className="text-sm text-gray-600">
            Existing artwork invoices remain unchanged. New invoices are tracked separately for each proposed-to contact.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className="edit-button no-print" href="/commissions/rates">
            Commission rates
          </Link>
          <Link className="edit-button no-print" href="/inventory">
            Inventory
          </Link>
        </div>
      </div>

      <div className="no-print grid gap-3 rounded border bg-gray-50 p-4 md:grid-cols-4">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Year
          <select
            className="rounded border bg-white px-3 py-2"
            value={selectedYear}
            onChange={(event) => setYear(event.target.value)}
          >
            {years.map((availableYear) => (
              <option key={availableYear} value={availableYear}>
                {availableYear}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Proposed to
          <select
            className="rounded border bg-white px-3 py-2"
            value={proposedToId}
            onChange={(event) => setProposedToId(event.target.value)}
          >
            <option value="all">All recipients</option>
            {recipientOptions.map((option) => (
              <option key={option.id} value={option.id}>{option.label}</option>
            ))}
          </select>
        </label>
        <div className="text-sm">
          <p className="font-medium">Legacy annual total (Florac and Léopold Meyer)</p>
          <p className="text-lg font-semibold">{formatMoney(annualQualifyingUsd, 'USD')}</p>
          <p className="text-gray-600">Standard rate: {(standardRate * 100).toFixed(0)} %</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <button className="edit-button" type="button" onClick={() => exportWorkbook(rows, selectedYear, selectedRecipientLabel)}>
            Export to Excel
          </button>
          <button className="edit-button" type="button" disabled={loading || printingCommissions} onClick={() => void printCommissions(selectedYear)}>
            {printingCommissions ? 'Preparing print...' : 'Print'}
          </button>
        </div>
      </div>

      {error && <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-red-800">{error}</p>}
      {loadFailed && (
        <button className="edit-button" type="button" onClick={() => setLoadAttempt(previous => previous + 1)}>
          Retry loading commissions
        </button>
      )}
      {displayedCorrections.length > 0 && (
        <section className="rounded border border-amber-300 bg-amber-50 p-4">
          <h2 className="font-semibold">Commission corrections to invoice</h2>
          <p className="mb-3 text-sm text-gray-700">
            The annual USD 5&apos;000&apos;000 threshold has been reached. Corrections cover all qualifying artworks for the buyer for the year, regardless of the proposed-to filter.
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            {displayedCorrections.map((correction) => {
              const dateValue =
                draftCorrectionDates[correction.key] ?? correction.invoicedAt ?? ''
              const correctionRows = correctionRowsForCompany(correction.company)
              const correctionUsdTotal = correctionRows.reduce(
                (total, row) => total - row.commissionBaseUsd! * 0.01,
                0
              )
              const newCommissionUsdTotal = correctionRows.reduce(
                (total, row) => total + row.commissionBaseUsd! * REDUCED_RATE,
                0
              )
              const originalCommissionUsdTotal = correctionRows.reduce(
                (total, row) => total + row.commissionBaseUsd! * STANDARD_RATE,
                0
              )
              const showsCorrectionRows = shownCorrectionCompanies.includes(correction.company)
              return (
                <div
                  key={correction.key}
                  className="rounded border border-amber-200 bg-white p-3"
                >
                  <button
                    className="edit-button no-print mb-3"
                    type="button"
                    disabled={correctionRows.length === 0 || savingInvoiceId !== null || printingCorrectionCompany !== null}
                    onClick={() => void printCorrections(correction.company, selectedYear)}
                  >
                    Print {correction.company}
                  </button>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="min-w-48">
                      <p className="font-medium">{correction.company}</p>
                      <p className="text-lg font-semibold">{formatMoney(correction.amount, 'USD')}</p>
                    </div>
                    <div>
                      <label className="flex items-center gap-2 text-sm">
                        Invoiced on
                        <input
                          aria-label={`Correction invoice date for ${correction.company}`}
                          className="rounded border px-2 py-1"
                          type="date"
                          disabled={savingInvoiceId !== null}
                          value={dateValue}
                          onChange={(event) =>
                            setDraftCorrectionDates((previous) => ({
                              ...previous,
                              [correction.key]: event.target.value,
                            }))
                          }
                        />
                      </label>
                      <div className="mt-2 flex min-w-max items-center gap-3">
                        {correction.invoiceUrl && (
                          <a
                            className="whitespace-nowrap text-sm font-bold text-blue-700 underline"
                            data-print-exclude
                            href={correction.invoiceUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open invoice
                          </a>
                        )}
                        <div className="ml-auto flex shrink-0 items-center gap-2">
                          <CommissionInvoiceFileInput
                            label={`Correction invoice file for ${correction.company}`}
                            file={draftCorrectionFiles[correction.key]}
                            disabled={savingInvoiceId !== null}
                            onChange={file => setDraftCorrectionFiles(previous => ({
                              ...previous, [correction.key]: file,
                            }))}
                          />
                          <button
                            className="edit-button whitespace-nowrap action-save"
                            type="button"
                            disabled={!dateValue || savingInvoiceId !== null}
                            onClick={() =>
                              void saveCorrectionInvoice(
                                correction.company,
                                correction.key,
                                correctionRows
                              )
                            }
                          >
                            {savingInvoiceId === correction.key ? 'Saving...' : 'Save'}
                          </button>
                        </div>
                      </div>
                    </div>
                    <button
                      className="edit-button"
                      type="button"
                      onClick={() =>
                        setShownCorrectionCompanies((previous) =>
                          previous.includes(correction.company)
                            ? previous
                            : [...previous, correction.company]
                        )
                      }
                    >
                      View artworks to correct ({correctionRows.length})
                    </button>
                    {showsCorrectionRows && (
                      <button
                        className="edit-button"
                        type="button"
                        onClick={() =>
                          setShownCorrectionCompanies((previous) =>
                            previous.filter((companyName) => companyName !== correction.company)
                          )
                        }
                      >
                        Hide details
                      </button>
                    )}
                  </div>
                  {(showsCorrectionRows || printingCorrectionCompany === correction.company) && (
                    <div className={`${showsCorrectionRows ? '' : 'hidden '}mt-3 overflow-x-auto border-t pt-3 correction-details`}>
                      <table
                        className="w-full text-sm"
                        ref={table => {
                          if (table) correctionTables.current[correction.company] = table
                          else delete correctionTables.current[correction.company]
                        }}
                      >
                        <thead className="text-left">
                          <tr>
                            <th className="pb-2 pr-3 text-left">Purchase date</th>
                            <th className="pb-2 pr-3">Artist</th>
                            <th className="pb-2 pr-3">Title</th>
                            <th className="pb-2 text-right">Rate</th>
                            <th className="pb-2 text-right">Commissions (currency)</th>
                            <th className="pb-2 text-right">Commissions USD</th>
                            <th className="pb-2 text-right">Correction −1 % USD</th>
                          </tr>
                        </thead>
                        <tbody>
                          {correctionRows.map((row) => (
                            <tr key={row.id} className="border-t">
                              <td className="py-2 pr-3 text-left whitespace-nowrap">
                                {formatDate(row.date_acquisition)}
                              </td>
                              <td className="py-2 pr-3 font-medium">
                                {artistLabel(row) ? (
                                  <Link className="underline" href={`/artworks/print/${row.id}`}>
                                    {artistLabel(row)}
                                  </Link>
                                ) : (
                                  '—'
                                )}
                              </td>
                              <td className="py-2 pr-3">{titleLabel(row) || '—'}</td>
                              <td className="py-2 text-right tabular-nums">
                                <p><del>{(STANDARD_RATE * 100).toFixed(0)} %</del></p>
                                <p className="font-bold text-green-700">{(REDUCED_RATE * 100).toFixed(0)} %</p>
                              </td>
                              <td className="py-2 text-right tabular-nums">
                                <p><del>{formatMoney(row.commissionBase! * STANDARD_RATE, row.commissionCurrency)}</del></p>
                                <p className="font-bold text-green-700">
                                  {formatMoney(row.commissionBase! * REDUCED_RATE, row.commissionCurrency)}
                                </p>
                              </td>
                              <td className="py-2 text-right tabular-nums">
                                <p><del>{formatMoney(row.commissionBaseUsd! * STANDARD_RATE, 'USD')}</del></p>
                                <p className="font-bold text-green-700">
                                  {formatMoney(row.commissionBaseUsd! * REDUCED_RATE, 'USD')}
                                </p>
                              </td>
                              <td className="py-2 text-right tabular-nums font-bold text-red-700">
                                {formatMoney(-row.commissionBaseUsd! * 0.01, 'USD')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot className="border-t font-semibold">
                          <tr>
                            <th scope="row" colSpan={5} className="py-2 pr-3 text-left">Total</th>
                            <td className="py-2 text-right tabular-nums">
                              <p><del>{formatMoney(originalCommissionUsdTotal, 'USD')}</del></p>
                              <p className="font-bold text-green-700">{formatMoney(newCommissionUsdTotal, 'USD')}</p>
                            </td>
                            <td className="py-2 text-right tabular-nums font-bold text-red-700">
                              {formatMoney(correctionUsdTotal, 'USD')}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      )}
      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : loadFailed ? null : (
        <div className="overflow-x-auto rounded border">
          <table className="w-full border-collapse text-sm" ref={commissionsTable}>
            <thead className="bg-gray-50 text-left">
              <tr className="border-b">
                <th className="p-3">Purchase date</th>
                <th className="p-3">
                  <p>Proposed by</p>
                  <p className="italic font-bold">Buyer</p>
                </th>
                <th className="p-3">Artist</th>
                <th className="p-3">Title</th>
                <th className="p-3 text-right">Purchase price</th>
                <th className="p-3 text-right">Purchase price USD</th>
                <th className="p-3 text-right no-print">FX → USD</th>
                <th className="p-3 text-right">Commission base</th>
                <th className="p-3 text-right">Rate</th>
                <th className="p-3 text-right">Commission</th>
                <th className="p-3 no-print">Invoiced on</th>
                <th className="p-3 no-print">Invoice file</th>
              </tr>
            </thead>
            <tbody>
              {groupedRows.map((recipientGroup) => (
                <Fragment key={recipientGroup.id}>
                  <tr className="border-b bg-gray-100 font-semibold">
                    <td className="p-3" colSpan={12}>Proposed to: {recipientGroup.label}</td>
                  </tr>
                  {recipientGroup.buyers.map((buyerGroup) => (
                    <Fragment key={`${recipientGroup.id}:${buyerGroup.id}`}>
                      <tr className="border-b bg-gray-50 font-medium">
                        <td className="p-3 pl-6" colSpan={12}>Buyer: {buyerGroup.label}</td>
                      </tr>
                      {buyerGroup.rows.map((row) => (
                  <tr key={row.invoiceKey} className="border-b align-top">
                    <td className="p-3 whitespace-nowrap">{formatDate(row.date_acquisition)}</td>
                    <td className="p-3">
                      <p>{contactLabel(row.proposedBy)}</p>
                      <p className="italic font-bold">{row.company}</p>
                    </td>
                    <td className="p-3 font-medium">
                      {artistLabel(row) ? (
                        <Link className="underline" href={`/artworks/print/${row.id}`}>
                          {artistLabel(row)}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="p-3">
                      <p>{titleLabel(row) || '—'}</p>
                      {row.medium && <p className="text-xs text-gray-600">{row.medium}</p>}
                    </td>
                    <td className="p-3 text-right tabular-nums">
                      {formatMoney(row.cost_amount, row.cost_currency)}
                    </td>
                    <td className={`p-3 text-right tabular-nums ${row.purchaseUsd === null ? 'text-red-700' : ''}`}>
                      {formatMoney(row.purchaseUsd, 'USD')}
                    </td>
                    <td className="p-3 no-print">
                      {(() => {
                        const rateDate = row.date_acquisition.slice(0, 10)
                        const key = fxKey(rateDate, row.cost_currency)
                        const existingRate = getFxRate(rateDate, row.cost_currency)
                        return row.cost_currency === 'USD' ? (
                          <span className="text-sm">1.0000</span>
                        ) : (
                          <input
                            aria-label={`${row.cost_currency} to USD exchange rate on ${formatDisplayDate(rateDate)}`}
                            className="w-24 rounded border px-2 py-1 text-right"
                            type="number"
                            min="0"
                            step="0.0001"
                            placeholder="rate"
                            value={draftFxRates[key] ?? (existingRate ? String(existingRate.rate) : '')}
                            onChange={(event) =>
                              setDraftFxRates((previous) => ({
                                ...previous,
                                [key]: event.target.value,
                              }))
                            }
                            onBlur={() => void saveFxRate(rateDate, row.cost_currency)}
                          />
                        )
                      })()}
                    </td>
                    <td className="p-3 text-right tabular-nums">
                      {formatMoney(row.commissionBase, row.commissionCurrency)}
                      {row.auctions && (
                        <p className={`text-xs ${row.sold_hammer === null ? 'text-red-700' : 'text-gray-600'}`}>
                          {row.sold_hammer === null ? 'missing hammer price' : 'hammer price'}
                        </p>
                      )}
                    </td>
                    <td className="p-3 text-right tabular-nums">
                      {row.isCorrectionApplied ? (
                        <>
                          <del>{(STANDARD_RATE * 100).toFixed(2)} %</del>
                          <p className="text-xs" aria-hidden="true">&nbsp;</p>
                          <p className="font-bold text-green-700">7 %</p>
                        </>
                      ) : (
                        <>{row.appliedRate === null ? 'Rate required' : `${(row.appliedRate * 100).toFixed(2)} %`}</>
                      )}
                      {row.exceptionalRate !== null && (
                        <p className="text-xs text-amber-700">exceptional</p>
                      )}
                    </td>
                    <td className="p-3 text-right font-medium tabular-nums">
                      {row.isCorrectionApplied ? (
                        <>
                          <div className="text-gray-600">
                            <p><del>{formatMoney(row.originalCommission ?? null, row.commissionCurrency)}</del></p>
                            <p className="text-xs"><del>{formatMoney(row.originalCommissionUsd ?? null, 'USD')}</del></p>
                          </div>
                          <div className="font-bold text-green-700">
                            <p>{formatMoney(row.commission, row.commissionCurrency)}</p>
                            <p className="text-xs">{formatMoney(row.commissionUsd, 'USD')}</p>
                          </div>
                          <p className="text-xs font-bold text-red-700">
                            {formatMoney(
                              row.originalCommissionUsd == null || row.commissionUsd === null
                                ? null
                                : row.originalCommissionUsd - row.commissionUsd,
                              'USD'
                            )}
                          </p>
                        </>
                      ) : (
                        <>
                          {formatMoney(row.commission, row.commissionCurrency)}
                          <p className={`text-xs ${row.commissionUsd === null ? 'text-red-700' : 'text-gray-600'}`}>
                            {formatMoney(row.commissionUsd, 'USD')}
                          </p>
                        </>
                      )}
                    </td>
                    <td className="p-3 no-print">
                      <input
                        aria-label={`Invoice date for ${titleLabel(row)}`}
                        className="rounded border px-2 py-1"
                        type="date"
                        disabled={savingInvoiceId !== null || row.legacyInvoice || !row.recipientContactId}
                        value={draftInvoiceDates[row.invoiceKey] ?? row.invoicedAt ?? ''}
                        onChange={(event) =>
                          setDraftInvoiceDates((previous) => ({
                            ...previous,
                            [row.invoiceKey]: event.target.value,
                          }))
                        }
                      />
                      <div className="mt-2 flex min-w-max items-center gap-3">
                        {row.invoiceUrl && (
                          <a
                            className="whitespace-nowrap text-sm font-bold text-blue-700 underline"
                            data-print-exclude
                            href={row.invoiceUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open invoice
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="p-3 no-print">
                      {row.recipientContactId && !row.legacyInvoice && (
                        <div className="mt-2 flex min-w-max items-center gap-2">
                          <CommissionInvoiceFileInput
                            label={`Invoice file for ${titleLabel(row)}`}
                            file={draftInvoiceFiles[row.invoiceKey]}
                            disabled={savingInvoiceId !== null}
                            onChange={file => setDraftInvoiceFiles(previous => ({
                              ...previous, [row.invoiceKey]: file,
                            }))}
                          />
                          <button
                            className="edit-button whitespace-nowrap action-save"
                            type="button"
                            disabled={savingInvoiceId !== null}
                            onClick={() => void saveRecipientInvoice(row)}
                          >
                            {savingInvoiceId === row.invoiceKey ? 'Saving...' : 'Save'}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                      ))}
                    </Fragment>
                  ))}
                </Fragment>
              ))}
            </tbody>
            <tfoot className="border-t bg-gray-50 font-semibold">
              <tr>
                <td className="p-3 whitespace-nowrap" colSpan={9}>Total invoiced up to 1st threshold</td>
                <td className="p-3 text-right">{renderCurrencyTotals(
                  firstThresholdInvoicedTotalsByCurrency,
                  firstThresholdInvoicedUsdTotal
                )}</td>
                <td className="no-print" />
                <td className="no-print" />
              </tr>
              <tr>
                <td className="p-3 whitespace-nowrap" colSpan={9}>Threshold correction</td>
                <td className="p-3 text-right">{renderCurrencyTotals(
                  thresholdCorrectionTotalsByCurrency,
                  thresholdCorrectionUsdTotal
                )}</td>
                <td className="no-print" />
                <td className="no-print" />
              </tr>
              <tr>
                <td className="p-3 whitespace-nowrap" colSpan={9}>Total after 1st-threshold correction</td>
                <td className="p-3 text-right">{renderCurrencyTotals(
                  invoicedFirstThresholdNetTotalsByCurrency,
                  invoicedFirstThresholdNetUsdTotal
                )}</td>
                <td className="no-print" />
                <td className="no-print" />
              </tr>
              <tr>
                <td className="p-3 whitespace-nowrap" colSpan={9}>Total invoiced at 2nd threshold</td>
                <td className="p-3 text-right">{renderCurrencyTotals(
                  secondThresholdInvoicedTotalsByCurrency,
                  secondThresholdInvoicedUsdTotal
                )}</td>
                <td className="no-print" />
                <td className="no-print" />
              </tr>
              <tr>
                <td className="p-3 whitespace-nowrap" colSpan={9}>Total invoiced at special rates</td>
                <td className="p-3 text-right">{renderCurrencyTotals(
                  commissionTotalsByCurrency(specialRateInvoicedRows),
                  commissionTotalUsd(specialRateInvoicedRows)
                )}</td>
                <td className="no-print" />
                <td className="no-print" />
              </tr>
              {unknownRateInvoicedRows.length > 0 && (
                <tr>
                  <td className="p-3 whitespace-nowrap" colSpan={9}>Invoiced commissions with unavailable rate</td>
                  <td className="p-3 text-right">{renderCurrencyTotals(
                    commissionTotalsByCurrency(unknownRateInvoicedRows),
                    commissionTotalUsd(unknownRateInvoicedRows)
                  )}</td>
                  <td className="no-print" />
                  <td className="no-print" />
                </tr>
              )}
              <tr>
                <td className="p-3 whitespace-nowrap" colSpan={9}>Grand total invoiced</td>
                <td className="p-3 text-right">{renderCurrencyTotals(
                  grandInvoicedTotalsByCurrency,
                  grandInvoicedUsdTotal
                )}</td>
                <td className="no-print" />
                <td className="no-print" />
              </tr>
              <tr>
                <td className="p-3 whitespace-nowrap" colSpan={9}>Commissions to invoice</td>
                <td className="p-3 text-right">{renderCurrencyTotals(
                  commissionsToInvoiceTotalsByCurrency,
                  commissionsToInvoiceUsdTotal
                )}</td>
                <td className="no-print" />
                <td className="no-print" />
              </tr>
            </tfoot>
          </table>
          {rows.some((row) => row.commission === null || row.commissionUsd === null) && (
            <p className="p-3 text-sm text-red-700">
              Some totals are unavailable because a commission rate, commission base, or exchange rate is missing.
            </p>
          )}
          {rows.some((row) => row.purchaseUsd === null) && (
            <p className="p-3 text-sm text-red-700">
              Some prices cannot be converted to USD: enter the exchange rate for the purchase date in Inventory.
            </p>
          )}
        </div>
      )}
    </div>
  )
}
