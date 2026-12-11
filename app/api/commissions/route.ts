import { NextRequest, NextResponse } from 'next/server'
import { requireRole, requireUser } from '@/lib/apiAuth'
import { logAuditEvent } from '@/lib/audit'
import { buildArtworkFolderPath, deleteDocument, uploadDocument } from '@/lib/sharepoint'
import { annualStandardCommissionRates, STANDARD_RATE, REDUCED_RATE } from '@/lib/commissionRates'

const EDITOR_ROLES = ['Editor', 'Administrator'] as const
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type BuyerContact = {
  id: string
  company_name: string | null
  first_name: string | null
  last_name: string | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

type CorrectedCommission = { artworkId: string; commissionAmount: number }

function isCorrectedCommission(value: unknown): value is CorrectedCommission {
  return isRecord(value) &&
    typeof value.artworkId === 'string' &&
    typeof value.commissionAmount === 'number' &&
    Number.isFinite(value.commissionAmount) &&
    value.commissionAmount >= 0
}

function parseHttpUrl(value: unknown) {
  if (typeof value !== 'string' || value.trim() === '') return null
  if (/^\/api\/documents\/[0-9a-f-]{36}\/open$/i.test(value)) return value

  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

function normalize(value: string | null | undefined) {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function commissionCompany(contact: BuyerContact | null) {
  const companyName = normalize(contact?.company_name)
  const personName = `${normalize(contact?.first_name)} ${normalize(contact?.last_name)}`.trim()
  if (companyName.includes('florac')) return 'Florac'
  if (personName === 'leopold meyer') return 'Léopold Meyer'
  return null
}

export async function GET(request: NextRequest) {
  const authorization = await requireUser(request)
  if (authorization.response) return authorization.response

  const { supabase } = authorization
  const [
    artworksResult,
    fxRatesResult,
    commissionRatesResult,
    clientCommissionRatesResult,
    invoicesResult,
    correctionInvoicesResult,
  ] = await Promise.all([
    supabase
      .from('artworks')
      .select(`
        id,
        title,
        medium,
        year_execution,
        year_execution_start,
        date_acquisition,
        cost_amount,
        cost_currency,
        commission_blondeau,
        auctions,
        sold_hammer,
        auction_currency,
        buyer:contacts!artworks_buyer_contact_id_fkey(id, company_name, first_name, last_name),
        proposedBy:contacts!artworks_proposed_by_id_fkey(id, company_name, first_name, last_name),
        artwork_proposals (
          contact:contacts!artwork_proposals_contact_id_fkey(id, company_name, first_name, last_name)
        ),
        artist:artists(first_name, last_name)
      `)
      .eq('status', 'Bought')
      .not('date_acquisition', 'is', null)
      .not('cost_amount', 'is', null)
      .not('cost_currency', 'is', null)
      .order('date_acquisition', { ascending: true }),
    supabase
      .from('fx_rates_history')
      .select('rate_date, from_currency, to_currency, rate')
      .eq('to_currency', 'USD'),
    supabase.from('artwork_commission_rates').select('artwork_id, rate'),
    supabase.from('client_commission_rates').select('buyer_contact_id, rate'),
    supabase.from('artwork_commission_invoices').select('artwork_id, invoiced_at, invoice_url'),
    supabase
      .from('artwork_commission_correction_invoices')
      .select('calendar_year, company, invoiced_at, invoice_url'),
  ])

  const error =
    artworksResult.error ??
    fxRatesResult.error ??
    commissionRatesResult.error ??
    clientCommissionRatesResult.error ??
    invoicesResult.error ??
    correctionInvoicesResult.error
  if (error) {
    console.error('LOAD COMMISSIONS ERROR:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  const artworks = (artworksResult.data ?? []).filter((artwork) => {
    const buyer = Array.isArray(artwork.buyer) ? artwork.buyer[0] : artwork.buyer
    return buyer != null
  })
  const fxRates = fxRatesResult.data ?? []
  const commissionRates = commissionRatesResult.data ?? []
  const clientCommissionRates = clientCommissionRatesResult.data ?? []
  const invoices = invoicesResult.data ?? []
  const correctionInvoices = correctionInvoicesResult.data ?? []
  const ratesByArtworkId = new Map(
    commissionRates.map((commissionRate) => [commissionRate.artwork_id, Number(commissionRate.rate)])
  )
  const ratesByBuyerContactId = new Map(
    clientCommissionRates.map((commissionRate) => [
      commissionRate.buyer_contact_id,
      Number(commissionRate.rate),
    ])
  )
  const fxRatesByKey = new Map(
    fxRates.map((fxRate) => [
      `${fxRate.rate_date}:${fxRate.from_currency}:${fxRate.to_currency}`,
      Number(fxRate.rate),
    ])
  )
  const invoicesByArtworkId = new Map(invoices.map((invoice) => [invoice.artwork_id, invoice.invoiced_at]))
  const correctionInvoicesByKey = new Map(
    correctionInvoices.map((invoice) => [
      `${invoice.calendar_year}:${invoice.company}`,
      invoice,
    ])
  )
  const calculatedCommissions: Record<string, number | null> = {}
  const initialCommissionAmounts: Record<string, number> = {}
  const correctionInvoiceDates: Record<string, string> = {}

  const historicalArtworks = artworks.filter((artwork) => {
    const buyer = Array.isArray(artwork.buyer) ? artwork.buyer[0] : artwork.buyer
    return commissionCompany(buyer ?? null) !== null
  })

  for (const year of new Set(historicalArtworks.map((artwork) => artwork.date_acquisition.slice(0, 4)))) {
    const annualArtworks = historicalArtworks
      .filter((artwork) => artwork.date_acquisition.slice(0, 4) === year)
      .sort((first, second) => first.date_acquisition.localeCompare(second.date_acquisition))
    const standardRates = annualStandardCommissionRates(annualArtworks.map(artwork => {
      const conversionRate =
        artwork.cost_currency === 'USD'
          ? 1
          : fxRatesByKey.get(
              `${artwork.date_acquisition.slice(0, 10)}:${artwork.cost_currency}:USD`
            ) ?? null
      return {
        id: artwork.id,
        acquisitionDate: artwork.date_acquisition,
        purchaseUsd: conversionRate === null ? null : Number(artwork.cost_amount) * conversionRate,
        exceptionalRate:
          ratesByArtworkId.get(artwork.id) ??
          ratesByBuyerContactId.get(
            (Array.isArray(artwork.buyer) ? artwork.buyer[0] : artwork.buyer)?.id ?? ''
          ) ??
          null,
        invoicedAt: invoicesByArtworkId.get(artwork.id) ?? null,
      }
    }))

    for (const artwork of annualArtworks) {
      const exceptionalRate = ratesByArtworkId.get(artwork.id)
      const buyer = Array.isArray(artwork.buyer) ? artwork.buyer[0] : artwork.buyer
      const clientRate = ratesByBuyerContactId.get(buyer?.id ?? '')
      const standardRate = standardRates.get(artwork.id)!
      const appliedRate = exceptionalRate ?? clientRate ?? standardRate
      const commissionBase = artwork.auctions ? artwork.sold_hammer : artwork.cost_amount
      const company = commissionCompany(buyer ?? null)
      const correctionInvoice =
        company !== null &&
        exceptionalRate === undefined &&
        clientRate === undefined &&
        appliedRate === STANDARD_RATE &&
        invoicesByArtworkId.get(artwork.id) &&
        correctionInvoicesByKey.get(`${year}:${company}`)

      if (correctionInvoice) {
        correctionInvoiceDates[artwork.id] = correctionInvoice.invoiced_at
        if (artwork.commission_blondeau !== null) {
          initialCommissionAmounts[artwork.id] =
            (Number(artwork.commission_blondeau) / REDUCED_RATE) * STANDARD_RATE
        }
      }

      calculatedCommissions[artwork.id] =
        commissionBase === null
          ? null
          : Number(commissionBase) * (correctionInvoice ? REDUCED_RATE : appliedRate)
    }
  }

  for (const artwork of artworks) {
    if (Object.hasOwn(calculatedCommissions, artwork.id)) continue
    const buyer = Array.isArray(artwork.buyer) ? artwork.buyer[0] : artwork.buyer
    const appliedRate =
      ratesByArtworkId.get(artwork.id) ??
      ratesByBuyerContactId.get(buyer?.id ?? '') ??
      null
    const commissionBase = artwork.auctions ? artwork.sold_hammer : artwork.cost_amount
    calculatedCommissions[artwork.id] =
      commissionBase === null || appliedRate === null
        ? null
        : Number(commissionBase) * appliedRate
  }

  return NextResponse.json({
    artworks,
    fxRates,
    commissionRates,
    clientCommissionRates,
    invoices,
    correctionInvoices,
    calculatedCommissions,
    initialCommissionAmounts,
    correctionInvoiceDates,
  })
}

export async function PUT(request: NextRequest) {
  const authorization = await requireRole(EDITOR_ROLES, request)
  if (authorization.response) return authorization.response

  const body = await request.json()
  const buyerContactId = body?.buyerContactId
  const artworkId = body?.artworkId
  const rate = body?.rate

  if (typeof buyerContactId === 'string') {
    if (rate === null) {
      const { error } = await authorization.supabase
        .from('client_commission_rates')
        .delete()
        .eq('buyer_contact_id', buyerContactId)

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 })
      }
    } else {
      const numericRate = typeof rate === 'number' ? rate : Number(rate)
      if (!Number.isFinite(numericRate) || numericRate < 0 || numericRate > 1) {
        return NextResponse.json(
          { error: 'The client commission rate must be between 0% and 100%.' },
          { status: 400 }
        )
      }

      const { error } = await authorization.supabase
        .from('client_commission_rates')
        .upsert(
          {
            buyer_contact_id: buyerContactId,
            rate: numericRate,
            updated_by: authorization.userId,
          },
          { onConflict: 'buyer_contact_id' }
        )

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 })
      }
    }

    await logAuditEvent({
      actorId: authorization.userId,
      action: 'client_commission_rate_update',
      outcome: 'success',
      subjectType: 'contact',
      subjectId: buyerContactId,
    })

    return NextResponse.json({ success: true })
  }

  if (typeof artworkId !== 'string') {
    return NextResponse.json({ error: 'Œuvre invalide.' }, { status: 400 })
  }

  if (rate === null) {
    const { error } = await authorization.supabase
      .from('artwork_commission_rates')
      .delete()
      .eq('artwork_id', artworkId)

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
  } else {
    const numericRate = typeof rate === 'number' ? rate : Number(rate)
    if (!Number.isFinite(numericRate) || numericRate < 0 || numericRate > 1) {
      return NextResponse.json(
        { error: 'Le taux doit être compris entre 0 % et 100 %.' },
        { status: 400 }
      )
    }

    const { error } = await authorization.supabase
      .from('artwork_commission_rates')
      .upsert(
        {
          artwork_id: artworkId,
          rate: numericRate,
          updated_by: authorization.userId,
        },
        { onConflict: 'artwork_id' }
      )

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
  }

  await logAuditEvent({
    actorId: authorization.userId,
    action: 'artwork_commission_rate_update',
    outcome: 'success',
    subjectType: 'artwork',
    subjectId: artworkId,
  })

  return NextResponse.json({ success: true })
}

export async function PATCH(request: NextRequest) {
  const authorization = await requireRole(EDITOR_ROLES, request)
  if (authorization.response) return authorization.response

  const body = await request.json()
  const rateDate = body?.rateDate
  const fromCurrency =
    typeof body?.fromCurrency === 'string' ? body.fromCurrency.toUpperCase() : ''
  const rate = typeof body?.rate === 'number' ? body.rate : Number(body?.rate)

  if (
    typeof rateDate !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(rateDate) ||
    !/^[A-Z]{3}$/.test(fromCurrency) ||
    !Number.isFinite(rate) ||
    rate <= 0
  ) {
    return NextResponse.json({ error: 'Taux de change invalide.' }, { status: 400 })
  }

  const { error } = await authorization.supabase.from('fx_rates_history').upsert(
    {
      rate_date: rateDate,
      from_currency: fromCurrency,
      to_currency: 'USD',
      rate,
    },
    { onConflict: 'rate_date,from_currency,to_currency' }
  )

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 })
  }

  await logAuditEvent({
    actorId: authorization.userId,
    action: 'fx_rate_upsert',
    outcome: 'success',
    subjectType: 'fx_rate',
    subjectId: `${rateDate}:${fromCurrency}:USD`,
  })

  return NextResponse.json({
    fxRate: {
      rate_date: rateDate,
      from_currency: fromCurrency,
      to_currency: 'USD',
      rate,
    },
  })
}

export async function POST(request: NextRequest) {
  const authorization = await requireRole(EDITOR_ROLES, request)
  if (authorization.response) return authorization.response
  const { supabase } = authorization

  const multipart = request.headers.get('content-type')?.includes('multipart/form-data')
  let form: FormData | null = null
  let parsed: unknown
  try {
    form = multipart ? await request.formData() : null
    parsed = form ? JSON.parse(String(form.get('invoice'))) : await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid invoice payload.' }, { status: 400 })
  }
  if (!isRecord(parsed)) {
    return NextResponse.json({ error: 'Invalid invoice payload.' }, { status: 400 })
  }
  const body = parsed
  const files = form?.getAll('file') ?? []
  const file = files[0]
  if (form && (files.length !== 1 || !(file instanceof File) || file.size === 0)) {
    return NextResponse.json({ error: 'Select exactly one non-empty invoice file.' }, { status: 400 })
  }
  if (file instanceof File && file.size > 100 * 1024 * 1024) {
    return NextResponse.json({ error: 'File too large. Maximum size: 100 MB.' }, { status: 413 })
  }
  const invoicedAt = body?.invoicedAt
  if (typeof invoicedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(invoicedAt)) {
    return NextResponse.json({ error: 'Invalid invoice date.' }, { status: 400 })
  }
  const hasInvoiceUrl = body?.invoiceUrl !== undefined
  let invoiceUrl = hasInvoiceUrl ? parseHttpUrl(body.invoiceUrl) : undefined
  if (hasInvoiceUrl && body.invoiceUrl !== '' && invoiceUrl === null) {
    return NextResponse.json({ error: 'Invalid invoice link.' }, { status: 400 })
  }

  const isArtworkInvoice = body?.kind === 'artwork' && typeof body.artworkId === 'string'
  const isRecipientInvoice = body?.kind === 'recipient' &&
    typeof body.artworkId === 'string' && UUID.test(body.artworkId) &&
    typeof body.contactId === 'string' && UUID.test(body.contactId)
  const isCorrectionInvoice = body?.kind === 'correction' &&
    typeof body.calendarYear === 'number' && Number.isInteger(body.calendarYear) &&
    body.calendarYear >= 2000 && body.calendarYear <= 2100 &&
    (body.company === 'Florac' || body.company === 'Léopold Meyer')
  const commissionAmount = Number(body?.commissionAmount)
  let artworkCommissions: CorrectedCommission[] = []
  if (isArtworkInvoice || isRecipientInvoice) {
    if (!Number.isFinite(commissionAmount) || commissionAmount < 0) {
      return NextResponse.json({ error: 'Invalid commission amount.' }, { status: 400 })
    }
    if (isRecipientInvoice && (
      typeof body.commissionCurrency !== 'string' ||
      !/^[A-Z]{3}$/.test(body.commissionCurrency)
    )) {
      return NextResponse.json({ error: 'Invalid commission currency.' }, { status: 400 })
    }
  } else if (isCorrectionInvoice) {
    const corrections: unknown = body.artworkCommissions
    if (
      !Array.isArray(corrections) ||
      !corrections.every(isCorrectedCommission)
    ) {
      return NextResponse.json({ error: 'Invalid corrected commissions.' }, { status: 400 })
    }
    artworkCommissions = corrections
  } else {
    return NextResponse.json({ error: 'Invalid invoice.' }, { status: 400 })
  }

  let uploaded: Awaited<ReturnType<typeof uploadDocument>> | undefined
  const documentIds: string[] = []
  async function cleanupUpload() {
    if (!uploaded) return
    try {
      await deleteDocument(uploaded.driveId, uploaded.id)
    } catch (error) {
      console.error('COMMISSION INVOICE FILE CLEANUP ERROR:', error)
    }
    if (documentIds.length) {
      const { error } = await supabase.from('documents').delete().in('id', documentIds)
      if (error) console.error('COMMISSION INVOICE METADATA CLEANUP ERROR:', error)
    }
  }

  if (file instanceof File) {
    const artworkIds = isArtworkInvoice || isRecipientInvoice
      ? [String(body.artworkId)]
      : [...new Set(artworkCommissions.map(item => item.artworkId))]
    if (!artworkIds.length) {
      return NextResponse.json({ error: 'An invoice file must be attached to at least one artwork.' }, { status: 400 })
    }
    const { data: artworks, error: artworkError } = await supabase.from('artworks')
      .select('id, title, artist:artists(first_name, last_name)').in('id', artworkIds)
    if (artworkError) {
      console.error('COMMISSION INVOICE ARTWORK LOAD ERROR:', artworkError)
      return NextResponse.json({ error: 'Unable to load invoice artworks.' }, { status: 500 })
    }
    if (!artworks || artworks.length !== artworkIds.length) {
      return NextResponse.json({ error: 'Invoice artwork not found.' }, { status: 404 })
    }
    const artwork = artworks[0]
    const artist = Array.isArray(artwork.artist) ? artwork.artist[0] : artwork.artist
    try {
      uploaded = await uploadDocument({
        folderPath: buildArtworkFolderPath({
          artworkId: artwork.id,
          artworkTitle: artwork.title,
          artistName: artist ? [artist.last_name, artist.first_name].filter(Boolean).join(' ') : null,
        }),
        fileName: file.name,
        content: await file.arrayBuffer(),
        mimeType: file.type,
      })
    } catch (error) {
      console.error('COMMISSION INVOICE UPLOAD ERROR:', error)
      return NextResponse.json({ error: 'SharePoint upload failed.' }, { status: 502 })
    }
    const item = uploaded
    const documents = artworkIds.map(artworkId => ({
      id: crypto.randomUUID(),
      artwork_id: artworkId,
      document_type: 'link',
      label: isArtworkInvoice
        ? 'Facture Commission'
        : isRecipientInvoice
          ? 'Recipient commission invoice'
          : `Commission correction invoice ${body.calendarYear}`,
      visibility: 'all_clients',
      recipient_contact_id: null,
      link_category: 'general',
      storage_provider: 'sharepoint',
      legacy_url: hasInvoiceUrl ? body.invoiceUrl : null,
      sharepoint_drive_id: item.driveId,
      sharepoint_item_id: item.id,
      sharepoint_web_url: item.webUrl,
      file_name: item.name,
      mime_type: item.mimeType || file.type || null,
      size_bytes: item.size,
    }))
    documentIds.push(...documents.map(document => document.id))
    const { error } = await supabase.from('documents').insert(
      documents.map(document => ({ ...document, url: `/api/documents/${document.id}/open` }))
    )
    if (error) {
      console.error('COMMISSION INVOICE FILE SAVE ERROR:', error)
      await cleanupUpload()
      return NextResponse.json({ error: 'Unable to save invoice file.' }, { status: 500 })
    }
    invoiceUrl = `/api/documents/${documentIds[0]}/open`
  }

  const recipientInvoice = isRecipientInvoice
    ? {
        artwork_id: body.artworkId as string,
        contact_id: body.contactId as string,
        invoiced_at: invoicedAt,
        invoice_url: invoiceUrl ?? null,
        commission_amount: commissionAmount,
        commission_currency: body.commissionCurrency as string,
        created_by: authorization.userId,
      }
    : null
  const { error } = isRecipientInvoice
    ? await authorization.supabase.from('recipient_commission_invoices').upsert(
        recipientInvoice!,
        { onConflict: 'artwork_id,contact_id' }
      )
    : isArtworkInvoice
      ? await authorization.supabase.rpc('record_artwork_commission_invoice', {
        p_artwork_id: body.artworkId,
        p_invoiced_at: invoicedAt,
        p_invoice_url: invoiceUrl,
        p_commission_amount: commissionAmount,
        p_created_by: authorization.userId,
      })
      : await authorization.supabase.rpc('record_artwork_commission_correction_invoice', {
        p_calendar_year: body.calendarYear,
        p_company: body.company,
        p_invoiced_at: invoicedAt,
        p_invoice_url: invoiceUrl,
        p_created_by: authorization.userId,
        p_artwork_commissions: artworkCommissions.map((item) => ({
          artwork_id: item.artworkId,
          commission_amount: item.commissionAmount,
        })),
      })
  if (error) {
    await cleanupUpload()
    return NextResponse.json({ error: error.message }, { status: 400 })
  }
  if (isRecipientInvoice) {
    await logAuditEvent({
      actorId: authorization.userId,
      action: 'recipient_commission_invoice_update',
      outcome: 'success',
      subjectType: 'artwork',
      subjectId: body.artworkId as string,
    })
  }
  return NextResponse.json(isRecipientInvoice
    ? { recipientInvoice }
    : isArtworkInvoice
      ? {
      invoice: {
        artwork_id: body.artworkId,
        invoiced_at: invoicedAt,
        invoice_url: invoiceUrl ?? null,
      },
    }
      : {
      correctionInvoice: {
        calendar_year: body.calendarYear,
        company: body.company,
        invoiced_at: invoicedAt,
        invoice_url: invoiceUrl ?? null,
      },
    })
}

export async function DELETE(request: NextRequest) {
  const authorization = await requireRole(EDITOR_ROLES, request)
  if (authorization.response) return authorization.response

  const body = await request.json()

  if (
    body?.kind === 'recipient' &&
    typeof body.artworkId === 'string' && UUID.test(body.artworkId) &&
    typeof body.contactId === 'string' && UUID.test(body.contactId)
  ) {
    const { error } = await authorization.supabase
      .from('recipient_commission_invoices')
      .delete()
      .eq('artwork_id', body.artworkId)
      .eq('contact_id', body.contactId)
    if (error) {
      console.error('DELETE RECIPIENT COMMISSION INVOICE ERROR:', error)
      return NextResponse.json({ error: 'Unable to delete the recipient invoice.' }, { status: 500 })
    }
    await logAuditEvent({
      actorId: authorization.userId,
      action: 'recipient_commission_invoice_delete',
      outcome: 'success',
      subjectType: 'artwork',
      subjectId: body.artworkId,
    })
    return NextResponse.json({ success: true })
  }

  if (body?.kind === 'artwork' && typeof body.artworkId === 'string') {
    const { error } = await authorization.supabase
      .from('artwork_commission_invoices')
      .delete()
      .eq('artwork_id', body.artworkId)

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }

    await logAuditEvent({
      actorId: authorization.userId,
      action: 'artwork_commission_invoice_delete',
      outcome: 'success',
      subjectType: 'artwork',
      subjectId: body.artworkId,
    })

    return NextResponse.json({ success: true })
  }

  return NextResponse.json({ error: 'Suppression de facture invalide.' }, { status: 400 })
}
