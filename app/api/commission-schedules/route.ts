import { NextRequest, NextResponse } from 'next/server'
import { requireRole, requireUser } from '@/lib/apiAuth'
import { logAuditEvent } from '@/lib/audit'
import { isCommissionSchedule } from '@/lib/commissionRates'

const EDITOR_ROLES = ['Editor', 'Administrator'] as const
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function loadAllPages<T>(
  loadPage: (offset: number, end: number) => PromiseLike<{
    data: T[] | null
    error: { message: string } | null
  }>
) {
  const rows: T[] = []
  const pageSize = 1000
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await loadPage(offset, offset + pageSize - 1)
    if (error) return { data: null, error }
    rows.push(...(data ?? []))
    if ((data?.length ?? 0) < pageSize) return { data: rows, error: null }
  }
}

export async function GET(request: NextRequest) {
  const authorization = await requireUser(request)
  if (authorization.response) return authorization.response
  const { supabase } = authorization
  const [schedules, overrides, invoices, corrections, lines] = await Promise.all([
    loadAllPages((start, end) => supabase.from('recipient_commission_schedules')
      .select('contact_id, calendar_year, basis, currency, effective_from, tiers')
      .order('contact_id').order('calendar_year').range(start, end)),
    loadAllPages((start, end) => supabase.from('recipient_commission_overrides')
      .select('artwork_id, contact_id, rate')
      .order('artwork_id').order('contact_id').range(start, end)),
    loadAllPages((start, end) => supabase.from('recipient_commission_invoices')
      .select('artwork_id, contact_id, invoiced_at, invoice_url, commission_amount, commission_currency')
      .order('artwork_id').order('contact_id').range(start, end)),
    loadAllPages((start, end) => supabase.from('recipient_commission_corrections')
      .select('id, contact_id, calendar_year, invoiced_at, invoice_url')
      .order('id').range(start, end)),
    loadAllPages((start, end) => supabase.from('recipient_commission_correction_lines')
      .select('correction_id, artwork_id, amount, currency')
      .order('correction_id').order('artwork_id').range(start, end)),
  ])
  const error = schedules.error ?? overrides.error ?? invoices.error ?? corrections.error ?? lines.error
  if (error) {
    console.error('LOAD RECIPIENT COMMISSIONS ERROR:', error)
    return NextResponse.json({ error: 'Unable to load recipient commissions.' }, { status: 500 })
  }
  return NextResponse.json({
    schedules: schedules.data,
    overrides: overrides.data,
    invoices: invoices.data?.map(invoice => ({
      ...invoice,
      commission_amount: Number(invoice.commission_amount),
    })),
    corrections: corrections.data,
    correctionLines: lines.data,
  })
}

export async function PUT(request: NextRequest) {
  const authorization = await requireRole(EDITOR_ROLES, request)
  if (authorization.response) return authorization.response

  const body: unknown = await request.json()
  if (!isRecord(body) || typeof body.contactId !== 'string' || !UUID.test(body.contactId)) {
    return NextResponse.json({ error: 'Invalid commission contact.' }, { status: 400 })
  }

  if (body.kind === 'schedule') {
    if (
      typeof body.calendarYear !== 'number' ||
      !Number.isInteger(body.calendarYear) ||
      body.calendarYear < 2000 ||
      body.calendarYear > 2100 ||
      !isCommissionSchedule(body.schedule) ||
      Number(body.schedule.effectiveFrom.slice(0, 4)) !== body.calendarYear
    ) {
      return NextResponse.json({ error: 'Invalid commission schedule.' }, { status: 400 })
    }

    const { error } = await authorization.supabase.from('recipient_commission_schedules').upsert({
      contact_id: body.contactId,
      calendar_year: body.calendarYear,
      basis: body.schedule.basis,
      currency: body.schedule.currency,
      effective_from: body.schedule.effectiveFrom,
      tiers: body.schedule.tiers,
      updated_by: authorization.userId,
    }, { onConflict: 'contact_id,calendar_year' })
    if (error) {
      console.error('SAVE COMMISSION SCHEDULE ERROR:', error)
      return NextResponse.json({ error: 'Unable to save the commission schedule.' }, { status: 500 })
    }
    await logAuditEvent({
      actorId: authorization.userId,
      action: 'recipient_commission_schedule_update',
      outcome: 'success',
      subjectType: 'contact',
      subjectId: body.contactId,
    })
    return NextResponse.json({ success: true })
  }

  if (body.kind === 'override' && typeof body.artworkId === 'string' && UUID.test(body.artworkId)) {
    if (body.rate !== null && (
      typeof body.rate !== 'number' || !Number.isFinite(body.rate) || body.rate < 0 || body.rate > 1
    )) {
      return NextResponse.json({ error: 'The artwork rate must be between 0% and 100%.' }, { status: 400 })
    }
    const query = authorization.supabase.from('recipient_commission_overrides')
    const { error } = body.rate === null
      ? await query.delete().eq('artwork_id', body.artworkId).eq('contact_id', body.contactId)
      : await query.upsert({
        artwork_id: body.artworkId,
        contact_id: body.contactId,
        rate: body.rate,
        updated_by: authorization.userId,
      }, { onConflict: 'artwork_id,contact_id' })
    if (error) {
      console.error('SAVE RECIPIENT COMMISSION OVERRIDE ERROR:', error)
      return NextResponse.json({ error: 'Unable to save the artwork rate.' }, { status: 500 })
    }
    await logAuditEvent({
      actorId: authorization.userId,
      action: 'recipient_commission_override_update',
      outcome: 'success',
      subjectType: 'artwork',
      subjectId: body.artworkId,
    })
    return NextResponse.json({ success: true })
  }

  return NextResponse.json({ error: 'Invalid commission update.' }, { status: 400 })
}
