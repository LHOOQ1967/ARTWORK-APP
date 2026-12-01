import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import ArtworkSheet from '@/components/artwork/ArtworkSheet'
import ArtworkList from '@/components/artwork/ArtworkList'
import type { ArtworkPrint } from '@/app/(protected)/types/artwork'

const session = vi.hoisted(() => ({ role: 'Editor' as string | undefined, hasAllClientsAccess: false }))
const navigation = vi.hoisted(() => ({ returnTo: null as string | null }))
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(navigation.returnTo ? { returnTo: navigation.returnTo } : {}),
  useRouter: () => ({ push: vi.fn() }),
}))
vi.mock('@/contexts/SessionContext', () => ({
  useSessionProfile: () => session,
}))
vi.mock('@/components/artwork/ArtworkViewerComment', () => ({
  default: () => null,
}))
vi.mock('@/lib/supabaseBrowser', () => ({ supabase: {} }))
vi.mock('@/components/artwork/CertificateLocation', () => ({
  CertificateAddress: () => null,
  CertificateLocationHistory: ({ artworkId, hideWhenEmpty, plain }: { artworkId: string; hideWhenEmpty: boolean; plain: boolean }) => (
    <button aria-label="View certificate location history" data-artwork={artworkId} data-hide-empty={String(hideWhenEmpty)} data-plain={String(plain)}>History</button>
  ),
}))

beforeEach(() => {
  session.role = 'Editor'
  session.hasAllClientsAccess = false
  navigation.returnTo = null
  vi.spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

function render(prices: Partial<ArtworkPrint>) {
  return renderToStaticMarkup(
    <ArtworkSheet artwork={{ id: 'work', auctions: true, auction_currency: 'USD', ...prices }} canEdit />
  )
}

describe('factsheet auction prices', () => {
  it('hides certificate location when none is specified', () => {
    expect(render({})).not.toContain('Certificate location')
  })

  it('shows certificate location when a contact or address is specified', () => {
    expect(render({
      certificate_location_contact_id: 'contact',
      certificateLocation: { id: 'contact', company_name: 'Certificate Archive' },
    })).toContain('Certificate location')
    expect(render({
      certificate_location_address_id: 'address',
    })).toContain('Certificate location')
  })

  it('places the plain history link beside Certificate Yes, independently of the current location', () => {
    const html = render({ certificate: true })
    expect(html).toMatch(/>Certificate<\/div><div[^>]*>Yes<button aria-label="View certificate location history" data-artwork="work" data-hide-empty="true" data-plain="true">History<\/button><\/div>/)
    expect(html).not.toContain('Certificate location</span>')
    expect(render({ certificate: false, certificate_location_contact_id: 'contact' })).not.toContain('View certificate location history')
  })

  it('displays stored local sale time unchanged rather than converting it to Geneva', () => {
    const html = render({ sale_date: '2026-11-17', sale_time: '18:30:00' })
    expect(html).toContain('17.11.2026 at 18:30 (local time)')
  })
  it.each(['10:00:00', null])('keeps the auction header date consistent with the metadata (time: %s)', sale_time => {
    const html = render({ sale_date: '2026-11-17', sale_time })
    const header = html.match(/<h2[^>]*>([\s\S]*?)<\/h2>/)![1]
    expect(header).toBe(sale_time ? '17.11.2026 at 10:00' : '17.11.2026')
    expect(html).toContain(sale_time ? '17.11.2026 at 10:00 (local time)' : '17.11.2026')
  })
  it('separates left-side badges from right-side actions', () => {
    const html = render({ priority: 'High', quality: 8, status: 'Viewed' })
    const badges = html.match(/aria-label="Artwork priority, rating and status"[^>]*>([\s\S]*?)<\/div>/)?.[1]
    const actions = html.match(/aria-label="Factsheet actions"[^>]*>([\s\S]*?)<\/div>/)?.[1]
    expect(badges).toContain('[High]')
    expect(badges).toContain('8/10')
    expect(badges).not.toContain('>Back<')
    expect(actions).toContain('>Back<')
    expect(actions).toContain('>Print<')
    expect(actions).toContain('>Edit<')
    expect(html).toMatch(/aria-label="Factsheet actions"[^>]*margin-left:auto/)
  })

  it('places Back immediately before Print without separating the buttons', () => {
    const html = render({})
    expect(html).toMatch(/<a[^>]*class="no-print edit-button"[^>]*>Back<\/a><button[^>]*>Print<\/button>/)
    expect(html).not.toContain('margin-right:auto')
  })

  it('includes the original filtered list in the Edit link', () => {
    navigation.returnTo = '/artworks/active?marketType=auction&search=bronze'
    const html = render({})
    const editHref = html.match(/href="([^"]*\/artworks\/work\/edit[^"]*)"/)?.[1]
    expect(editHref).toBeDefined()
    expect(new URL(editHref!, 'http://localhost').searchParams.get('returnTo')).toBe(navigation.returnTo)
  })
  it.each(['Editor', 'Administrator'])('shows proposal recipients alongside the proposer for %s', role => {
    session.role = role
    const html = render({
      proposedBy: { id: 'gallery', company_name: 'Proposing Gallery' },
      proposals: [
        { id: 'p1', contact_label: 'Florac' },
        { id: 'p2', contact_label: 'Florac' },
        { id: 'p3', contact: { id: 'client', first_name: 'Léopold', last_name: 'Meyer' } },
      ],
    })
    const header = html.match(/<h2[^>]*>([\s\S]*?)<\/h2>/)![1]
    expect(header).toContain('Proposing Gallery')
    expect(header).not.toContain('Proposed to:')
    expect(html).toContain('text-align:right')
    expect(html).toContain('margin-left:auto')
    expect(html).toContain('Proposed to: Florac, Léopold Meyer')
    expect(header).not.toContain('no-print')
  })

  it.each(['Viewer', undefined, 'Unknown'])('hides recipients for role %s even if data and canEdit are supplied', role => {
    session.role = role
    const html = render({ proposals: [{ id: 'p1', contact_label: 'Private Buyer' }] })
    expect(html).not.toContain('Proposed to:')
    expect(html).not.toContain('Private Buyer')
  })

  it('shows recipients on a global Viewer factsheet without edit controls', () => {
    session.role = 'Viewer'
    session.hasAllClientsAccess = true
    const html = renderToStaticMarkup(<ArtworkSheet canEdit={false} artwork={{
      id: 'work', proposals: [{ id: 'proposal', contact_label: 'Client Two' }],
    }} />)
    expect(html).toContain('Proposed to: Client Two')
    expect(html).not.toContain('>Edit<')
  })

  it.each([true, false])('limits list recipients and collection buyers to all-client Viewers (%s)', granted => {
    session.role = 'Viewer'
    session.hasAllClientsAccess = granted
    const artwork = {
      id: 'work', proposals: [{ contact_id: 'client', contact_label: 'Client Two' }],
      buyer: { id: 'buyer', company_name: 'Buyer Two' },
    }
    const proposals = renderToStaticMarkup(<ArtworkList artworks={[artwork]} />)
    const collection = renderToStaticMarkup(<ArtworkList artworks={[artwork]} mode="bought" />)
    expect(proposals.includes('Client Two')).toBe(granted)
    expect(proposals.includes('Proposed to')).toBe(granted)
    expect(collection.includes('Buyer Two')).toBe(granted)
    expect(collection.includes('>Buyer<')).toBe(granted)
    expect(collection).not.toContain('<select')
  })

  it('supports artwork_proposals and proposedTo contacts without a proposer', () => {
    const html = render({
      artwork_proposals: [{ id: 'p1', proposedTo: { id: 'contact', company_name: 'Buyer Company' } }],
    })
    expect(html).toContain('Proposed to: ')
    expect(html).toContain('Buyer Company')
  })

  it('omits the recipient label when proposals are empty or lack a contact name', () => {
    expect(render({ proposals: [{ id: 'p1' }] })).not.toContain('Proposed to:')
    expect(render({ proposals: [] })).not.toContain('Proposed to:')
  })

  it('shows collapsible link categories and keeps gallery images separate', () => {
    const html = render({ documents: [
      { id: 'general', artwork_id: 'work', document_type: 'link', label: 'Certificate', url: '/certificate' },
      { id: 'photos', artwork_id: 'work', document_type: 'link', label: 'Photo archive', url: '/photos', link_category: 'images' },
      { id: 'book', artwork_id: 'work', document_type: 'link', label: 'Catalogue scan', url: '/book', link_category: 'exhibitions_literature', storage_provider: 'sharepoint' },
    ] })
    expect(html).toContain('General (1)')
    expect(html).toContain('Images (1)')
    expect(html).toContain('Exhibitions &amp; Literature (1)')
    expect(html.match(/<details /g)).toHaveLength(3)
    expect(html).toContain('href="/book"')
    expect(html).toContain('aria-label="Download all SharePoint files as ZIP"')
    expect(html).toContain('href="/api/artworks/work/documents/download"')
    expect(html).not.toContain('Download by category')
    expect(html).not.toContain(' / </')
  })

  it('orders general fixed links first, manual links by position, and OneDrive last', () => {
    const labels = [
      ['Dossier One Drive', 1],
      ['Manual link B', 8],
      ['Raport de condition Héritier', 2],
      ['Certificat', 7],
      ['Résultat ventes', 9],
      ['Manual link A', 6],
      ['Facture Commission', 5],
      ["Facture d'achat", 4],
      ['Fiche Blondeau', 3],
    ] as const
    const html = render({
      documents: labels.map(([label, position], index) => ({
        id: `doc-${index}`,
        artwork_id: 'work',
        document_type: 'link' as const,
        label,
        url: `/doc-${index}`,
        link_category: 'general' as const,
        position,
      })),
    })
    const expectedLabels = [
      'Fiche Blondeau',
      "Facture d'achat",
      'Facture Commission',
      'Résultat ventes',
      'Certificat',
      'Raport de condition Héritier',
      'Manual link A',
      'Manual link B',
      'Dossier One Drive',
    ]
    const positions = expectedLabels.map(label =>
      html.indexOf(label === "Facture d'achat" ? 'Facture d&#x27;achat' : label)
    )
    expect(expectedLabels.filter((_, index) => positions[index] === -1)).toEqual([])
    expect(positions).toEqual([...positions].sort((a, b) => a - b))
  })

  it('shows the heir condition report both in its dedicated row and under Links', () => {
    const html = render({
      documents: [{
        id: 'heir-report',
        artwork_id: 'work',
        document_type: 'link',
        label: 'Condition Report Héritier',
        url: '/heir-report',
        link_category: 'general',
      }],
    })
    expect(html.match(/>Condition Report Héritier<\/a>/g)).toHaveLength(2)
  })

  it('does not show the ZIP action when links are not stored in SharePoint', () => {
    const html = render({ documents: [
      { id: 'general', artwork_id: 'work', document_type: 'link', label: 'Certificate', url: '/certificate' },
    ] })
    expect(html).not.toContain('Download all SharePoint files as ZIP')
  })

  it('omits empty link groups', () => {
    const html = render({ documents: [
      { id: 'general', artwork_id: 'work', document_type: 'link', label: 'Certificate', url: '/certificate' },
    ] })
    expect(html).toContain('General (1)')
    expect(html).not.toContain('Images (0)')
    expect(html).not.toContain('Exhibitions &amp; Literature')
  })

  it('shows a clickable score between Priority and Status without Quality or History labels', () => {
    const html = render({ priority: 'High', quality: 8, status: 'Viewed' })
    const priorityIndex = html.indexOf('[High]')
    const qualityIndex = html.indexOf('>8/10</button>')
    const historyIndex = html.indexOf('View quality history')
    const statusIndex = html.indexOf('>Viewed</span>')
    expect(priorityIndex).toBeGreaterThanOrEqual(0)
    expect(qualityIndex).toBeGreaterThan(priorityIndex)
    expect(historyIndex).toBeGreaterThan(priorityIndex)
    expect(qualityIndex).toBeGreaterThan(historyIndex)
    expect(statusIndex).toBeGreaterThan(qualityIndex)
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).not.toContain('Quality:')
    expect(html).not.toMatch(/aria-label="View quality history"[^>]*>History<\/button>/)
  })

  it('shows unrated Quality on the factsheet', () => {
    expect(render({ quality: null })).toContain('>Not rated</button>')
  })

  it('displays execution year ranges using a slash', () => {
    const html = render({ title: 'Test work', year_execution_start: 2024, year_execution: 2026 })
    expect(html).toContain('2024/2026')
    expect(html).not.toContain('2024–2026')
  })

  it('preserves single-year factsheets', () => {
    const html = render({ title: 'Test work', year_execution: 2026 })
    expect(html).toContain('2026')
    expect(html).not.toContain('/2026')
  })

  it('shows edition after dimensions', () => {
    const html = render({ signature: 'Signed lower right', edition: '3/10', height_cm: 96, width_cm: 45 })
    expect(html).toContain('>3/10</div>')
    expect(html).not.toContain('Edition:')
    expect(html.indexOf('96 × 45')).toBeGreaterThan(-1)
    expect(html.indexOf('96 × 45')).toBeLessThan(html.indexOf('>3/10</div>'))
  })

  it('hides edition when it is not provided', () => {
    expect(render({ edition: null })).not.toContain('Edition:')
  })

  it('shows a premium-only Blondeau suggestion', () => {
    const html = render({ auction_max_hammer: null, auction_max_premium: 125000 })
    expect(html).toContain('Suggestion B.')
    expect(html).toContain('(premium)')
    expect(html).not.toContain('(hammer)')
  })

  it('shows premium-only auction results with their own currency', () => {
    const html = render({ sold_hammer: null, sold_premium: 150000, sold_premium_currency: 'CHF' })
    expect(html).toContain('Sold')
    expect(html).toContain('CHF')
    expect(html).toContain('(premium)')
    expect(html).not.toContain('(hammer)')
  })

  it('shows both components of suggestions and results', () => {
    const html = render({
      auction_max_hammer: 100000, auction_max_premium: 125000,
      sold_hammer: 110000, sold_premium: 135000,
    })
    expect(html.match(/\(hammer\)/g)).toHaveLength(2)
    expect(html.match(/\(premium\)/g)).toHaveLength(2)
  })

  it('retains zero values instead of hiding the rows', () => {
    const html = render({ auction_max_hammer: 0, sold_premium: 0 })
    expect(html).toContain('USD 0 (hammer)')
    expect(html).toContain('USD 0 (premium)')
  })

  it('hides rows when no amount is recorded', () => {
    const html = render({})
    expect(html).not.toContain('Suggestion B.')
    expect(html).not.toContain('(hammer)')
    expect(html).not.toContain('(premium)')
  })
});
