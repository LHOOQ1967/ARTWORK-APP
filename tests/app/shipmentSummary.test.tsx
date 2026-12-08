// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ShipmentSummaryPage from '@/app/(protected)/transports/summary/page'

const mocks = vi.hoisted(() => ({ fetchWithAuth: vi.fn(), matchesClient: vi.fn() }))
vi.mock('@/lib/fetchWithAuth', () => ({ fetchWithAuth: mocks.fetchWithAuth }))
vi.mock('@/contexts/ClientFilterContext', () => ({
  useClientFilter: () => ({ matchesClient: mocks.matchesClient }),
}))

const contact = (name: string) => ({ id: name, company_name: name, first_name: null, last_name: null })
const shipment = (id: string, title: string) => ({
  id, artwork_id: id, group_leader_id: null, instruction_date: '2026-01-02',
  transport_date: '2026-01-03', arrival_date: null,
  artwork: {
    title, year_execution: 2020, year_execution_start: 2019,
    artist: { first_name: 'Jane', last_name: 'Doe' }, buyer: contact('Buyer'),
    location: contact('Storage'), location_address: { address: '1 Main Street', city: 'Geneva' },
  },
  destination: contact('Gallery'), destination_address: { city: 'Paris' },
  quotes: [],
})
let container: HTMLDivElement
let root: Root

describe('shipment summary', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.matchesClient.mockReturnValue(true)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })
  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  })

  it('lists every artwork with shared group status and dates and its own locations', async () => {
    const primary = { ...shipment('a', 'First work'), instruction_date: null, transport_date: null }
    const member = {
      ...shipment('b', 'Second work'), group_leader_id: 'a', instruction_date: null, transport_date: null,
      quotes: [{ accepted_date: '2026-01-04' }],
    }
    const single = shipment('c', 'Single work')
    mocks.fetchWithAuth.mockResolvedValueOnce(Response.json({ transports: [primary, member, single] }))
    await act(async () => root.render(<ShipmentSummaryPage />))
    const rows = Array.from(container.querySelectorAll<HTMLTableRowElement>('tbody tr'))
    expect(rows).toHaveLength(3)
    const first = rows.find(row => row.textContent?.includes('First work'))!
    const second = rows.find(row => row.textContent?.includes('Second work'))!
    const alone = rows.find(row => row.textContent?.includes('Single work'))!
    expect(first.textContent).toContain('Buyer')
    expect(first.textContent).toContain('Jane Doe')
    expect(first.textContent).toContain('First work, 2019/2020')
    expect(first.textContent).toContain('Storage — 1 Main Street, Geneva')
    expect(first.textContent).toContain('Gallery — Paris')
    expect(first.cells[4].classList.contains('font-bold')).toBe(true)
    expect(first.textContent).toContain('Quote accepted')
    expect(second.textContent).toContain('Quote accepted')
    expect(first.textContent).toContain('Consolidated shipment')
    expect(second.textContent).toContain('Consolidated shipment')
    expect(alone.textContent).not.toContain('Consolidated shipment')
    expect(alone.textContent).toContain('In transit')
    expect(alone.cells[6].textContent).not.toBe('—')
    expect(alone.cells[7].textContent).not.toBe('—')
    expect(alone.cells[8].textContent).toBe('—')
    expect(container.querySelector('a[href="/transports"]')).not.toBeNull()
    const headings = Array.from(container.querySelectorAll('th'), th => th.textContent)
    expect(headings).toContain('Shipment instructions')
    expect(headings).toContain('Shipment date')
  })

  it('filters artworks without revealing the primary and uses the visible member’s shared dates', async () => {
    mocks.matchesClient.mockImplementation((id: string) => id !== 'a')
    mocks.fetchWithAuth.mockResolvedValueOnce(Response.json({ transports: [
      { ...shipment('a', 'Private primary'), arrival_date: '2026-01-04', quotes: [{ accepted_date: '2026-01-04' }] },
      { ...shipment('b', 'Visible member'), group_leader_id: 'a' },
    ] }))
    await act(async () => root.render(<ShipmentSummaryPage />))
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1)
    expect(container.textContent).not.toContain('Private primary')
    expect(container.textContent).toContain('Visible member')
    expect(container.textContent).toContain('Consolidated shipment')
    expect(container.querySelector<HTMLTableRowElement>('tbody tr')!.cells[5].textContent).toBe('In transit')
    expect(container.querySelector<HTMLTableRowElement>('tbody tr')!.cells[6].textContent).not.toBe('—')
  })

  it('repeats the shared dates and status for each consolidated artwork', async () => {
    mocks.fetchWithAuth.mockResolvedValueOnce(Response.json({ transports: [
      { ...shipment('a', 'First'), arrival_date: '2026-01-04' },
      { ...shipment('b', 'Second'), group_leader_id: 'a', arrival_date: '2026-01-04' },
    ] }))
    await act(async () => root.render(<ShipmentSummaryPage />))
    const [first, second] = Array.from(container.querySelectorAll<HTMLTableRowElement>('tbody tr'))
    for (const index of [5, 6, 7, 8]) {
      expect(first.cells[index].textContent).toBe(second.cells[index].textContent)
      expect(first.cells[index].textContent).not.toBe('—')
    }
    expect(first.cells[5].textContent).toBe('Delivered')
  })

  it('shows loading errors rather than an empty success state', async () => {
    mocks.fetchWithAuth.mockRejectedValueOnce(new Error('Network unavailable'))
    await act(async () => root.render(<ShipmentSummaryPage />))
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Network unavailable')
    expect(container.textContent).not.toContain('No shipments.')
  })
})
