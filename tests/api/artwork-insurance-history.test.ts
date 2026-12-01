import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  upsert: vi.fn(),
  currentMaybeSingle: vi.fn(),
  updatedMaybeSingle: vi.fn(),
  update: vi.fn(),
}))
vi.mock('@/lib/apiAuth', () => ({ requireRole: mocks.requireRole, requireUser: vi.fn() }))
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: {} }))
vi.mock('@/lib/audit', () => ({ logAuditEvent: vi.fn() }))

import { PATCH } from '@/app/api/artworks/[id]/route'

function patch(body: unknown) {
  return PATCH(
    new NextRequest('http://localhost/api/artworks/artwork-1', {
      method: 'PATCH', body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: 'artwork-1' }) }
  )
}

describe('artwork insurance value history', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const from = (table: string) => table === 'artwork_insurance_values'
      ? { upsert: mocks.upsert }
      : {
          select: () => ({ eq: () => ({ maybeSingle: mocks.currentMaybeSingle }) }),
          update: mocks.update,
        }
    mocks.update.mockReturnValue({ eq: () => ({ select: () => ({ maybeSingle: mocks.updatedMaybeSingle }) }) })
    mocks.requireRole.mockResolvedValue({ userId: 'editor-1', supabase: { from } })
    mocks.currentMaybeSingle.mockResolvedValue({ data: { insurance_value: 400, insurance_currency: 'CHF' }, error: null })
    mocks.updatedMaybeSingle.mockResolvedValue({ data: { id: 'artwork-1', insurance_value: 500, insurance_currency: 'CHF' }, error: null })
    mocks.upsert.mockResolvedValue({ error: null })
  })

  it('records a history entry at the provided date when the value changes', async () => {
    const response = await patch({ insurance_value: 500, insurance_date: '2026-11-30' })
    expect(response.status).toBe(200)
    expect(mocks.upsert).toHaveBeenCalledWith(
      { artwork_id: 'artwork-1', insurance_date: '2026-11-30', amount: 500, currency: 'CHF', created_by: 'editor-1' },
      { onConflict: 'artwork_id,insurance_date' },
    )
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ insurance_value: 500 }))
    expect(mocks.update).toHaveBeenCalledWith(expect.not.objectContaining({ insurance_date: expect.anything() }))
  })

  it('defaults the history date to today', async () => {
    const response = await patch({ insurance_value: 500 })
    expect(response.status).toBe(200)
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ insurance_date: new Date().toISOString().slice(0, 10) }),
      { onConflict: 'artwork_id,insurance_date' },
    )
  })

  it('records a history entry when only the currency changes', async () => {
    mocks.updatedMaybeSingle.mockResolvedValue({ data: { id: 'artwork-1', insurance_value: 400, insurance_currency: 'EUR' }, error: null })
    const response = await patch({ insurance_currency: 'EUR' })
    expect(response.status).toBe(200)
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 400, currency: 'EUR' }),
      { onConflict: 'artwork_id,insurance_date' },
    )
  })

  it('skips the history when the value is unchanged', async () => {
    mocks.updatedMaybeSingle.mockResolvedValue({ data: { id: 'artwork-1', insurance_value: 400, insurance_currency: 'CHF' }, error: null })
    const response = await patch({ insurance_value: 400 })
    expect(response.status).toBe(200)
    expect(mocks.upsert).not.toHaveBeenCalled()
  })

  it('skips the history when the insurance value is cleared', async () => {
    mocks.updatedMaybeSingle.mockResolvedValue({ data: { id: 'artwork-1', insurance_value: null, insurance_currency: 'CHF' }, error: null })
    const response = await patch({ insurance_value: null })
    expect(response.status).toBe(200)
    expect(mocks.upsert).not.toHaveBeenCalled()
  })

  it('rejects an invalid insurance date', async () => {
    const response = await patch({ insurance_value: 500, insurance_date: 'not-a-date' })
    expect(response.status).toBe(400)
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.upsert).not.toHaveBeenCalled()
  })

  it('reports a history write failure after the artwork update', async () => {
    mocks.upsert.mockResolvedValue({ error: { message: 'History write failed' } })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const response = await patch({ insurance_value: 500 })
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({
      error: 'Artwork saved, but the insurance value history could not be recorded.',
    })
    log.mockRestore()
  })
})
