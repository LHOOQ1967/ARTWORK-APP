import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ requireUser: vi.fn(), requireRole: vi.fn() }))
vi.mock('@/lib/apiAuth', () => ({
  requireUser: mocks.requireUser,
  requireRole: mocks.requireRole,
}))
vi.mock('@/lib/audit', () => ({ logAuditEvent: vi.fn() }))
vi.mock('@/lib/sharepoint', () => ({
  buildArtworkFolderPath: vi.fn(), deleteDocument: vi.fn(), uploadDocument: vi.fn(),
}))
import { GET, PUT } from '@/app/api/commissions/route'

function artwork(id: string, date: string, amount: number, buyer: {
  id: string
  company_name: string | null; first_name: string | null; last_name: string | null
  is_client: boolean
} = { id: 'florac', company_name: 'Florac', first_name: null, last_name: null, is_client: true }) {
  return {
    id, date_acquisition: date, cost_amount: amount, cost_currency: 'USD',
    commission_blondeau: null, auctions: false, sold_hammer: null, buyer,
    proposedBy: null,
  }
}

describe('commission API annual rates', () => {
  beforeEach(() => vi.resetAllMocks())

  it('matches the UI rule for invoice dates, exceptions, both buyers and separate years', async () => {
    const data = {
      artworks: [
        artwork('unpaid', '2026-09-29', 10_000),
        artwork('paid-before', '2026-09-29', 10_000),
        artwork('paid-after', '2026-09-29', 10_000),
        { ...artwork('exception', '2026-10-08', 6_400_000), commission_blondeau: 0 },
        artwork('threshold', '2026-10-14', 4_970_000, {
          id: 'leopold',
          company_name: null,
          first_name: 'Léopold',
          last_name: 'Meyer',
          is_client: false,
        }),
        artwork('next-year', '2027-01-01', 10_000),
        {
          ...artwork('new-client-unconfigured', '2026-10-15', 5_000_000, {
            id: 'mjm',
            company_name: null,
            first_name: 'Marie-Jeanne',
            last_name: 'Meyer',
            is_client: false,
          }),
          artwork_proposals: [{
            contact: { id: 'septieme', company_name: 'Septième', first_name: null, last_name: null },
          }],
        },
        artwork('new-client-configured', '2026-10-16', 1_000, {
          id: 'septieme-client',
          company_name: 'Septième',
          first_name: null,
          last_name: null,
          is_client: true,
        }),
      ],
      artwork_commission_rates: [{ artwork_id: 'exception', rate: 0 }],
      client_commission_rates: [{ buyer_contact_id: 'septieme-client', rate: 0.12 }],
      artwork_commission_invoices: [
        { artwork_id: 'paid-before', invoiced_at: '2026-10-13' },
        { artwork_id: 'paid-after', invoiced_at: '2026-10-14' },
      ],
      artwork_commission_correction_invoices: [],
      fx_rates_history: [],
    }
    const artworkSelect = vi.fn()
    mocks.requireUser.mockResolvedValue({
      response: null,
      supabase: {
        from: (table: keyof typeof data) => {
          const query = Object.assign(Promise.resolve({ data: data[table], error: null }), {
            select: table === 'artworks' ? artworkSelect : vi.fn(),
            eq: vi.fn(), not: vi.fn(), order: vi.fn(),
          })
          for (const method of ['select', 'eq', 'not', 'order'] as const) query[method].mockReturnValue(query)
          return query
        },
      },
    })
    const response = await GET(new NextRequest('http://localhost/api/commissions'))
    expect(response.status).toBe(200)
    const payload = await response.json()
    expect(payload.calculatedCommissions).toEqual({
      unpaid: 10_000 * 0.07,
      'paid-before': 10_000 * 0.08,
      'paid-after': 10_000 * 0.07,
      exception: 0,
      threshold: 4_970_000 * 0.07,
      'next-year': 10_000 * 0.08,
      'new-client-unconfigured': null,
      'new-client-configured': 1_000 * 0.12,
    })
    expect(payload.correctionInvoiceDates).toEqual({})
    expect(payload.artworks.map((item: { id: string }) => item.id)).toContain(
      'new-client-unconfigured'
    )
    expect(payload.artworks.map((item: { id: string }) => item.id)).toContain('threshold')
    expect(artworkSelect).toHaveBeenCalledWith(
      expect.stringContaining('artwork_proposals')
    )
    expect(artworkSelect).toHaveBeenCalledWith(
      expect.stringContaining('artwork_proposals_contact_id_fkey')
    )
    expect(payload.artworks.find((item: { id: string }) => item.id === 'new-client-unconfigured')
      .artwork_proposals[0].contact.company_name).toBe('Septième')
  })

  it('saves and clears a client default rate', async () => {
    const query = {
      delete: vi.fn(),
      eq: vi.fn(),
      upsert: vi.fn().mockResolvedValue({ error: null }),
    }
    query.delete.mockReturnValue(query)
    query.eq.mockReturnValue(query)
    const supabase = { from: vi.fn(() => query) }
    mocks.requireRole.mockResolvedValue({
      response: null,
      supabase,
      userId: 'editor-id',
    })

    const saveResponse = await PUT(new NextRequest('http://localhost/api/commissions', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ buyerContactId: 'buyer-id', rate: 0.12 }),
    }))
    expect(saveResponse.status).toBe(200)
    expect(supabase.from).toHaveBeenCalledWith('client_commission_rates')
    expect(query.upsert).toHaveBeenCalledWith(
      { buyer_contact_id: 'buyer-id', rate: 0.12, updated_by: 'editor-id' },
      { onConflict: 'buyer_contact_id' }
    )

    const clearResponse = await PUT(new NextRequest('http://localhost/api/commissions', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ buyerContactId: 'buyer-id', rate: null }),
    }))
    expect(clearResponse.status).toBe(200)
    expect(query.delete).toHaveBeenCalled()
    expect(query.eq).toHaveBeenCalledWith('buyer_contact_id', 'buyer-id')
  })
})
