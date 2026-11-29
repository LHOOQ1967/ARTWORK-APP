import { NextResponse } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ requireRole: vi.fn() }))
vi.mock('@/lib/apiAuth', () => ({ requireRole: mocks.requireRole }))
vi.mock('@/lib/audit', () => ({ logAuditEvent: vi.fn() }))
import { GET } from '@/app/api/valuations/route'

beforeEach(() => vi.clearAllMocks())

describe('valuation data', () => {
  it('requires an editor role', async () => {
    mocks.requireRole.mockResolvedValue({ response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) })
    expect((await GET()).status).toBe(403)
    expect(mocks.requireRole).toHaveBeenCalledWith(['Editor', 'Administrator'])
  })

  it('loads all bought artworks and paginates data without losing buyer fields', async () => {
    const artwork = (id: string, buyer: string) => ({
      id, buyer_contact_id: buyer, company_name: buyer, buyer_first_name: null,
      buyer_last_name: null, first_name: 'Artist', last_name: 'Name',
    })
    const ranges: Record<string, Array<[number, number]>> = {}
    const from = vi.fn((table: string) => {
      const query = {
        select: vi.fn(() => query),
        order: vi.fn(() => query),
        in: vi.fn((_column: string, ids: string[]) => Promise.resolve({
          data: ids.map(id => ({
            id, medium: 'Bronze', signature: 'Signed', edition: '2/3',
            height_cm: 96, width_cm: 45, depth_cm: 47, notes: null,
          })),
          error: null,
        })),
        range: vi.fn((start: number, end: number) => {
          ;(ranges[table] ??= []).push([start, end])
          const data = table === 'v_inventory_bought'
            ? start === 0
              ? Array.from({ length: 1000 }, (_, i) => artwork(`work-${i}`, 'Florac'))
              : [artwork('other-work', 'Other buyer')]
            : []
          return Promise.resolve({ data, error: null })
        }),
      }
      return query
    })
    mocks.requireRole.mockResolvedValue({ response: null, supabase: { from } })
    const response = await GET()
    const result = await response.json()
    expect(response.status).toBe(200)
    expect(result.artworks).toHaveLength(1001)
    expect(result.artworks[1000]).toMatchObject({
      id: 'other-work', buyer_contact_id: 'Other buyer',
      artist: { first_name: 'Artist', last_name: 'Name' },
      medium: 'Bronze', signature: 'Signed', edition: '2/3',
      height_cm: 96, width_cm: 45, depth_cm: 47,
    })
    expect(ranges.v_inventory_bought).toEqual([[0, 999], [1000, 1999]])
    expect(from).not.toHaveBeenCalledWith('v_inventory_bought_florac')
  })

  it('returns an error when a later page fails', async () => {
    const from = vi.fn((table: string) => {
      const query = {
        select: () => query,
        order: () => query,
        range: (start: number) => Promise.resolve(table !== 'v_inventory_bought'
          ? { data: [], error: null }
          : start === 0
            ? { data: Array.from({ length: 1000 }, () => ({})), error: null }
            : { data: null, error: { message: 'Page failed' } }),
      }
      return query
    })
    mocks.requireRole.mockResolvedValue({ response: null, supabase: { from } })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const response = await GET()
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'Page failed' })
    log.mockRestore()
  })

  it('returns an error if an artwork description cannot be loaded', async () => {
    const from = vi.fn((table: string) => {
      const query = {
        select: () => query,
        order: () => query,
        range: () => Promise.resolve({
          data: table === 'v_inventory_bought' ? [{ id: 'work' }] : [], error: null,
        }),
        in: () => Promise.resolve({ data: [], error: null }),
      }
      return query
    })
    mocks.requireRole.mockResolvedValue({ response: null, supabase: { from } })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const response = await GET()
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'Unable to load artwork details.' })
    log.mockRestore()
  })

  it('surfaces errors from artwork detail queries', async () => {
    const from = vi.fn((table: string) => {
      const query = {
        select: () => query,
        order: () => query,
        range: () => Promise.resolve({
          data: table === 'v_inventory_bought' ? [{ id: 'work' }] : [], error: null,
        }),
        in: () => Promise.resolve({ data: null, error: { message: 'Details failed' } }),
      }
      return query
    })
    mocks.requireRole.mockResolvedValue({ response: null, supabase: { from } })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const response = await GET()
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'Details failed' })
    log.mockRestore()
  })
})
