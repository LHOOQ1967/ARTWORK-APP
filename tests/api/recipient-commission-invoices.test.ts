import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ requireRole: vi.fn(), audit: vi.fn() }))
vi.mock('@/lib/apiAuth', () => ({ requireRole: mocks.requireRole }))
vi.mock('@/lib/audit', () => ({ logAuditEvent: mocks.audit }))
vi.mock('@/lib/sharepoint', () => ({
  buildArtworkFolderPath: vi.fn(),
  deleteDocument: vi.fn(),
  uploadDocument: vi.fn(),
}))

import { DELETE, POST } from '@/app/api/commissions/route'

const artworkId = '22222222-2222-4222-8222-222222222222'
const contactId = '11111111-1111-4111-8111-111111111111'

describe('recipient commission invoices', () => {
  const from = vi.fn()
  const upsert = vi.fn()
  const deleteQuery = vi.fn()
  const eq = vi.fn()

  beforeEach(() => {
    vi.resetAllMocks()
    upsert.mockResolvedValue({ error: null })
    deleteQuery.mockReturnValue({ eq })
    eq.mockReturnValue({ eq })
    from.mockImplementation((table: string) => {
      if (table === 'recipient_commission_invoices') {
        return { upsert: table === 'recipient_commission_invoices' ? upsert : undefined, delete: deleteQuery }
      }
      return {}
    })
    mocks.requireRole.mockResolvedValue({
      response: null,
      userId: 'editor-id',
      supabase: { from },
    })
  })

  it('saves an invoice for the proposed-to contact without changing the legacy invoice table', async () => {
    const response = await POST(new NextRequest('http://localhost/api/commissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'recipient',
        artworkId,
        contactId,
        invoicedAt: '2026-12-01',
        invoiceUrl: '',
        commissionAmount: 800,
        commissionCurrency: 'USD',
      }),
    }))

    expect(response.status).toBe(200)
    expect(from).toHaveBeenCalledWith('recipient_commission_invoices')
    expect(upsert).toHaveBeenCalledWith({
      artwork_id: artworkId,
      contact_id: contactId,
      invoiced_at: '2026-12-01',
      invoice_url: null,
      commission_amount: 800,
      commission_currency: 'USD',
      created_by: 'editor-id',
    }, { onConflict: 'artwork_id,contact_id' })
    expect(from).not.toHaveBeenCalledWith('artwork_commission_invoices')
  })

  it('deletes only the matching recipient invoice', async () => {
    const response = await DELETE(new NextRequest('http://localhost/api/commissions', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'recipient', artworkId, contactId }),
    }))

    expect(response.status).toBe(200)
    expect(from).toHaveBeenCalledWith('recipient_commission_invoices')
    expect(deleteQuery).toHaveBeenCalledOnce()
    expect(eq).toHaveBeenCalledWith('artwork_id', artworkId)
    expect(eq).toHaveBeenCalledWith('contact_id', contactId)
  })

  it('rejects recipient invoices without a valid contact ID', async () => {
    const response = await POST(new NextRequest('http://localhost/api/commissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'recipient',
        artworkId,
        contactId: 'not-a-uuid',
        invoicedAt: '2026-12-01',
        commissionAmount: 800,
        commissionCurrency: 'USD',
      }),
    }))

    expect(response.status).toBe(400)
    expect(from).not.toHaveBeenCalled()
  })
})
