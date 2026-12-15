// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  role: 'Administrator',
  matchesClient: (id: string): boolean => Boolean(id),
}))

vi.mock('@/lib/supabaseBrowser', () => ({ supabase: { from: mocks.from } }))
vi.mock('@/contexts/SessionContext', () => ({
  useSessionProfile: () => ({ role: mocks.role }),
}))
vi.mock('@/contexts/ClientFilterContext', () => ({
  useClientFilter: () => ({ matchesClient: mocks.matchesClient }),
}))
vi.mock('@/components/artwork/ArtworkListUpdated', () => ({
  default: ({ artworks }: { artworks: { id: string; title: string }[] }) => (
    <ul>{artworks.map((artwork) => <li key={artwork.id}>{artwork.title}</li>)}</ul>
  ),
}))

import ArtworksUpdatedPage from '@/components/pages/ArtworksUpdatedPage'
import {
  fetchPendingInvoiceDestinationCount,
  isPendingInvoiceDestination,
  PENDING_INVOICE_BUYER_ID,
} from '@/lib/pendingInvoiceDestination'

const oldDate = '2020-01-01T00:00:00Z'
const artworks = [
  { id: 'cleared', title: 'Untitled (Leave Key on Hook)', acquired: true, buyer_contact_id: null, status: 'Bought' },
  { id: 'placeholder', title: 'Placeholder buyer', acquired: true, buyer_contact_id: PENDING_INVOICE_BUYER_ID, status: 'Bought' },
  { id: 'assigned', title: 'Assigned buyer', acquired: true, buyer_contact_id: 'buyer', status: 'Bought' },
  { id: 'draft', title: 'Draft without buyer', acquired: false, buyer_contact_id: null, status: 'Draft' },
].map((artwork) => ({ ...artwork, created_at: oldDate, updated_at: oldDate }))

// Evaluate the pending-queue portion of the PostgREST filter so the test also
// catches missing server-side branches for artworks older than seven days.
function matchesPendingFilter(filter: string, artwork: typeof artworks[number]) {
  return (filter.includes(`buyer_contact_id.eq.${PENDING_INVOICE_BUYER_ID}`) &&
      artwork.buyer_contact_id === PENDING_INVOICE_BUYER_ID) ||
    (filter.includes('and(acquired.eq.true,buyer_contact_id.is.null)') &&
      artwork.acquired && artwork.buyer_contact_id === null)
}

let container: HTMLDivElement
let root: Root

describe('pending invoice destination', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    mocks.role = 'Administrator'
    mocks.matchesClient = () => true
    mocks.from.mockImplementation(() => ({
      select: () => ({
        gte: () => ({
          order: async () => ({ data: [], error: null }),
        }),
        or: (filter: string) => {
          const result = {
            data: artworks.filter((artwork) => matchesPendingFilter(filter, artwork)),
            error: null,
          }
          return { ...result, limit: async () => result }
        },
      }),
    }))
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it.each(['Administrator', 'Viewer'])('shows old acquisitions with a cleared buyer for %s', async (role) => {
    mocks.role = role
    await act(async () => root.render(<ArtworksUpdatedPage />))

    const pending = container.querySelector('.updated-attention-card')!
    expect(pending.textContent).toContain('Untitled (Leave Key on Hook)')
    expect(pending.textContent).toContain('Placeholder buyer')
    expect(pending.textContent).not.toContain('Assigned buyer')
    expect(pending.textContent).not.toContain('Draft without buyer')
    expect(container.querySelector('.updated-section')!.textContent).not.toContain('Untitled')
    expect(mocks.from).toHaveBeenCalledWith(
      role === 'Viewer' ? 'viewer_artworks_full_secure' : 'artworks_full_admin'
    )
  })

  it('keeps the pending queue scoped to the selected client', async () => {
    mocks.matchesClient = (id) => id !== 'cleared'
    await act(async () => root.render(<ArtworksUpdatedPage />))
    expect(container.textContent).not.toContain('Untitled (Leave Key on Hook)')
    expect(container.textContent).toContain('Placeholder buyer')
  })

  it.each(['Administrator', 'Viewer'])('counts the same pending acquisitions for %s', async (role) => {
    expect(await fetchPendingInvoiceDestinationCount(role)).toBe(2)
    expect(mocks.from).toHaveBeenCalledWith(
      role === 'Viewer' ? 'viewer_artworks_full_secure' : 'artworks'
    )
  })

  it.each([
    [true, null, true],
    [false, null, false],
    [null, null, false],
    [true, 'buyer', false],
    [false, PENDING_INVOICE_BUYER_ID, true],
  ] as const)('classifies acquired=%s buyer=%s as pending=%s', (acquired, buyer_contact_id, expected) => {
    expect(isPendingInvoiceDestination({ acquired, buyer_contact_id })).toBe(expected)
  })
})
