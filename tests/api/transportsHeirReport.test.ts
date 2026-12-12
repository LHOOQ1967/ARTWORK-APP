import { NextRequest } from 'next/server'
import { describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>
const tables: Record<string, Row[]> = {}

function builder(rows: Row[]) {
  const filters: Array<(row: Row) => boolean> = []
  const chain: Record<string, unknown> = {}
  const result = () => ({ data: rows.filter(row => filters.every(filter => filter(row))), error: null })
  chain.select = () => chain
  chain.order = () => chain
  chain.eq = (key: string, value: unknown) => { filters.push(row => row[key] === value); return chain }
  chain.in = (key: string, values: unknown[]) => { filters.push(row => values.includes(row[key])); return chain }
  chain.then = (resolve: (value: unknown) => unknown) => resolve(result())
  return chain
}

vi.mock('@/lib/apiAuth', () => ({
  requireUser: async () => ({
    role: 'Viewer',
    supabase: { from: (table: string) => builder(tables[table] ?? []) },
  }),
  requireRole: vi.fn(),
}))

import { GET } from '@/app/api/transports/route'

describe('GET /api/transports heir condition report link', () => {
  it('uses the linked document, then falls back to a document labelled as the heir report', async () => {
    tables.artwork_transports = [
      { id: 't1', artwork_id: 'a1', artwork: { rapport_heritier_document_id: 'doc-1' } },
      { id: 't2', artwork_id: 'a2', artwork: { rapport_heritier_document_id: null } },
      { id: 't3', artwork_id: 'a3', artwork: { rapport_heritier_document_id: null } },
    ]
    tables.documents = [
      { id: 'doc-1', artwork_id: 'a1', document_type: 'onedrive', label: 'Other', url: 'https://sp.example/linked' },
      { id: 'doc-2', artwork_id: 'a2', document_type: 'onedrive', label: 'Condition Report Héritier', url: 'https://sp.example/by-label' },
      { id: 'doc-3', artwork_id: 'a3', document_type: 'onedrive', label: 'Facture', url: 'https://sp.example/invoice' },
    ]
    const response = await GET(new NextRequest('http://localhost/api/transports'))
    const { transports } = await response.json() as { transports: Array<{ id: string, heir_condition_report_url: string | null }> }
    expect(transports.map(transport => transport.heir_condition_report_url)).toEqual([
      'https://sp.example/linked', 'https://sp.example/by-label', null,
    ])
  })
})
