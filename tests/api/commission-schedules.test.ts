import { NextRequest, NextResponse } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ requireRole: vi.fn(), requireUser: vi.fn(), audit: vi.fn() }))
vi.mock('@/lib/apiAuth', () => ({ requireRole: mocks.requireRole, requireUser: mocks.requireUser }))
vi.mock('@/lib/audit', () => ({ logAuditEvent: mocks.audit }))

import { GET, PUT } from '@/app/api/commission-schedules/route'

const contactId = '11111111-1111-4111-8111-111111111111'
const artworkId = '22222222-2222-4222-8222-222222222222'
const schedule = {
  basis: 'annual',
  currency: 'EUR',
  effectiveFrom: '2026-03-01',
  tiers: [{ threshold: 0, rate: 0.08 }, { threshold: 5_000_000, rate: 0.07 }],
}

function request(body: unknown) {
  return new NextRequest('http://localhost/api/commission-schedules', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('recipient commission schedules', () => {
  const upsert = vi.fn()
  const from = vi.fn()

  beforeEach(() => {
    vi.resetAllMocks()
    upsert.mockResolvedValue({ error: null })
    from.mockReturnValue({ upsert })
    mocks.requireRole.mockResolvedValue({
      response: null,
      userId: 'editor-id',
      supabase: { from },
    })
  })

  it('loads all recipient schedules and preserves the numeric invoice amount', async () => {
    const dataByTable: Record<string, unknown[]> = {
      recipient_commission_schedules: [{
        contact_id: contactId,
        calendar_year: 2026,
        basis: 'annual',
        currency: 'EUR',
        effective_from: '2026-03-01',
        tiers: schedule.tiers,
      }],
      recipient_commission_overrides: [{ artwork_id: artworkId, contact_id: contactId, rate: 0.05 }],
      recipient_commission_invoices: [{
        artwork_id: artworkId,
        contact_id: contactId,
        invoiced_at: '2026-12-01',
        invoice_url: null,
        commission_amount: '800.25',
        commission_currency: 'EUR',
      }],
      recipient_commission_corrections: [],
      recipient_commission_correction_lines: [],
    }
    const from = vi.fn((table: string) => {
      const query = {
        select: vi.fn(() => query),
        order: vi.fn(() => query),
        range: vi.fn(async () => ({ data: dataByTable[table], error: null })),
      }
      return query
    })
    mocks.requireUser.mockResolvedValue({
      response: null,
      supabase: { from },
    })

    const response = await GET(new NextRequest('http://localhost/api/commission-schedules'))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      schedules: [{ contact_id: contactId, effective_from: '2026-03-01' }],
      overrides: [{ artwork_id: artworkId, contact_id: contactId }],
      invoices: [{ artwork_id: artworkId, commission_amount: 800.25, commission_currency: 'EUR' }],
      corrections: [],
      correctionLines: [],
    })
  })

  it('saves the schedule by recipient and calendar year', async () => {
    const response = await PUT(request({ kind: 'schedule', contactId, calendarYear: 2026, schedule }))
    expect(response.status).toBe(200)
    expect(from).toHaveBeenCalledWith('recipient_commission_schedules')
    expect(upsert).toHaveBeenCalledWith({
      contact_id: contactId,
      calendar_year: 2026,
      basis: 'annual',
      currency: 'EUR',
      effective_from: '2026-03-01',
      tiers: schedule.tiers,
      updated_by: 'editor-id',
    }, { onConflict: 'contact_id,calendar_year' })
  })

  it.each([
    { ...schedule, effectiveFrom: '2025-01-01' },
    { ...schedule, effectiveFrom: '2026-02-30' },
    { ...schedule, tiers: [{ threshold: 0, rate: 0.08 }, { threshold: 100, rate: 0.09 }] },
  ])('rejects invalid schedules', async invalid => {
    expect((await PUT(request({ kind: 'schedule', contactId, calendarYear: 2026, schedule: invalid }))).status).toBe(400)
    expect(upsert).not.toHaveBeenCalled()
  })

  it('stores an artwork override separately for each proposed-to contact', async () => {
    const response = await PUT(request({ kind: 'override', contactId, artworkId, rate: 0 }))
    expect(response.status).toBe(200)
    expect(from).toHaveBeenCalledWith('recipient_commission_overrides')
    expect(upsert).toHaveBeenCalledWith({
      artwork_id: artworkId,
      contact_id: contactId,
      rate: 0,
      updated_by: 'editor-id',
    }, { onConflict: 'artwork_id,contact_id' })
  })

  it('rejects writes when the user cannot edit', async () => {
    mocks.requireRole.mockResolvedValue({ response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) })
    expect((await PUT(request({ kind: 'schedule', contactId, calendarYear: 2026, schedule }))).status).toBe(403)
    expect(from).not.toHaveBeenCalled()
  })
})
