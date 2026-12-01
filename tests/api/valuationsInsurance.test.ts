import { NextResponse } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ requireRole: vi.fn() }))
vi.mock('@/lib/apiAuth', () => ({ requireRole: mocks.requireRole }))
vi.mock('@/lib/audit', () => ({ logAuditEvent: vi.fn() }))
import { POST } from '@/app/api/valuations/insurance/route'

function request(body: unknown) {
  return new Request('http://localhost/api/valuations/insurance', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as never
}

beforeEach(() => vi.clearAllMocks())

describe('insurance value upsert', () => {
  it('requires an editor role', async () => {
    mocks.requireRole.mockResolvedValue({ response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) })
    const response = await POST(request({ insuranceDate: '2026-12-01', values: [] }))
    expect(response.status).toBe(403)
    expect(mocks.requireRole).toHaveBeenCalledWith(['Editor', 'Administrator'])
  })

  it.each([
    [{ insuranceDate: 'not-a-date', values: [{ artworkId: 'work', amount: 1, currency: 'EUR' }] }],
    [{ insuranceDate: '2026-12-01', values: [] }],
    [{ insuranceDate: '2026-12-01', values: [{ artworkId: 'work', amount: -1, currency: 'EUR' }] }],
    [{ insuranceDate: '2026-12-01', values: [{ artworkId: 'work', amount: 1, currency: 'XXX' }] }],
  ])('rejects invalid payloads %#', async (body) => {
    mocks.requireRole.mockResolvedValue({ response: null, userId: 'user-1', supabase: { from: vi.fn() } })
    const response = await POST(request(body))
    expect(response.status).toBe(400)
  })

  it('upserts values and syncs the artwork current insurance value with the latest entry', async () => {
    const saved = [{ id: 'ins-1', artwork_id: 'work-a', insurance_date: '2026-12-01', amount: 500, currency: 'CHF' }]
    const select = vi.fn(async () => ({ data: saved, error: null }))
    const upsert = vi.fn(() => ({ select }))
    const maybeSingle = vi.fn(async () => ({ data: { amount: 500, currency: 'CHF' }, error: null }))
    const latestQuery = {
      select: vi.fn(() => latestQuery),
      eq: vi.fn(() => latestQuery),
      order: vi.fn(() => latestQuery),
      limit: vi.fn(() => latestQuery),
      maybeSingle,
    }
    const updateEq = vi.fn(async () => ({ error: null }))
    const update = vi.fn(() => ({ eq: updateEq }))
    const from = vi.fn((table: string) =>
      table === 'artworks' ? { update } : { upsert, ...latestQuery })
    mocks.requireRole.mockResolvedValue({ response: null, userId: 'user-1', supabase: { from } })

    const response = await POST(request({
      insuranceDate: '2026-12-01',
      values: [{ artworkId: 'work-a', amount: 500, currency: 'chf' }],
    }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ insuranceValues: saved })
    expect(upsert).toHaveBeenCalledWith(
      [{ artwork_id: 'work-a', insurance_date: '2026-12-01', amount: 500, currency: 'CHF', created_by: 'user-1' }],
      { onConflict: 'artwork_id,insurance_date' },
    )
    expect(update).toHaveBeenCalledWith({ insurance_value: 500, insurance_currency: 'CHF' })
    expect(updateEq).toHaveBeenCalledWith('id', 'work-a')
  })
})
