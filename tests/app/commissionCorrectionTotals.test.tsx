import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CommissionsPage from '@/app/(protected)/commissions/page'
import { formatDisplayDate } from '@/lib/displayDate'

const mocks = vi.hoisted(() => ({ states: [] as unknown[], index: 0 }))
vi.mock('react', async importOriginal => ({
  ...await importOriginal<typeof import('react')>(),
  useState: (initial: unknown) => [mocks.states[mocks.index++] ?? initial, vi.fn()],
}))
vi.mock('@/contexts/ClientFilterContext', () => ({
  useClientFilter: () => ({ matchesClient: () => true, isFilterActive: false }),
}))
vi.mock('@/lib/fetchWithAuth', () => ({ fetchWithAuth: vi.fn() }))
vi.mock('xlsx-js-style', () => ({}))

function artwork(id: string, amount: number, currency = 'USD') {
  return {
    id, title: id, date_acquisition: '2026-01-01', cost_amount: amount,
    cost_currency: currency, auctions: false, medium: null,
    year_execution: 2026,
    buyer: {
      id: 'florac',
      company_name: 'Florac',
      first_name: null,
      last_name: null,
      is_client: false,
    },
    artist: null,
    proposedBy: { id: 'proposer', company_name: 'Proposing gallery', first_name: null, last_name: null },
    artwork_proposals: [{ contact: {
      id: 'florac-recipient',
      company_name: 'Florac recipient',
      first_name: null,
      last_name: null,
    } }],
  }
}

function marieJeanneArtwork() {
  return {
    ...artwork('mjm-artwork', 20000),
    buyer: {
      id: 'mjm',
      company_name: null,
      first_name: 'Marie-Jeanne',
      last_name: 'Meyer',
      is_client: false,
    },
    artwork_proposals: [{ contact: {
      id: 'septieme',
      company_name: 'Septième',
      first_name: null,
      last_name: null,
    } }],
  }
}

describe('commission correction USD totals', () => {
  beforeEach(() => {
    mocks.index = 0
    mocks.states = [
      [
        artwork('usd-artwork', 10000),
        artwork('eur-artwork', 20000, 'EUR'),
        { ...artwork('threshold-artwork', 5000000), date_acquisition: '2026-02-01' },
      ],
      [{ rate_date: '2026-01-01', from_currency: 'EUR', to_currency: 'USD', rate: 1.5 }],
      {},
      {},
      [{
        contact_id: 'florac-recipient',
        calendar_year: 2026,
        basis: 'annual',
        currency: 'USD',
        effective_from: '2026-01-01',
        tiers: [{ threshold: 0, rate: 0.08 }, { threshold: 5_000_000, rate: 0.07 }],
      }],
      [],
      [],
      {
        'usd-artwork': { invoiced_at: '2026-01-02' },
        'eur-artwork': { invoiced_at: '2026-01-02' },
      },
      {},
      '2026',
      'all',
      false,
      null,
      {},
      {},
      {},
      {},
      ['Florac'],
      {},
      '',
      null,
      false,
      0,
      false,
    ]
  })

  it('groups buyers by the proposed-to contact rather than the proposer', () => {
    const septieme = {
      id: 'septieme',
      company_name: 'Septième',
      first_name: null,
      last_name: null,
    }
    mocks.states[0] = [
      { ...artwork('florac-artwork', 10000), artwork_proposals: [{ contact: septieme }] },
      {
        ...artwork('leopold-artwork', 15000),
        buyer: {
          id: 'leopold',
          company_name: null,
          first_name: 'Léopold',
          last_name: 'Meyer',
          is_client: false,
        },
        artwork_proposals: [{ contact: septieme }],
      },
      marieJeanneArtwork(),
    ]
    mocks.states[17] = []
    const html = renderToStaticMarkup(<CommissionsPage />)

    expect(html).toContain('Proposed to: Septième')
    expect(html).not.toContain('Proposed to: Proposing gallery')
    expect(html).toContain('Buyer: Florac')
    expect(html).toContain('Buyer: Léopold Meyer')
    expect(html).toContain('Buyer: Marie-Jeanne Meyer')
    expect(html).toContain('Commission rates')
    expect(html).toContain('href="/commissions/rates"')
    expect(html).not.toContain('Commission basis for Septième')
    expect(html).not.toContain('Recipient rate override for')
    const artworkRow = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
      .find(([, row]) => row.includes('mjm-artwork'))![1]
    expect(artworkRow).toContain('Rate required')
    expect(artworkRow).toContain('—')
  })

  it('shows an artwork under each proposal recipient without double-counting its commission', () => {
    const artworkWithMultipleRecipients = marieJeanneArtwork()
    artworkWithMultipleRecipients.artwork_proposals.push({
      contact: { id: 'other', company_name: 'Other recipient', first_name: null, last_name: null },
    })
    mocks.states[0] = [artworkWithMultipleRecipients]
    mocks.states[4] = [
      { contact_id: 'septieme', calendar_year: 2026, basis: 'annual', currency: 'USD',
        effective_from: '2026-01-01', tiers: [{ threshold: 0, rate: 0.15 }] },
      { contact_id: 'other', calendar_year: 2026, basis: 'annual', currency: 'USD',
        effective_from: '2026-01-01', tiers: [{ threshold: 0, rate: 0.1 }] },
    ]
    mocks.states[17] = []
    const html = renderToStaticMarkup(<CommissionsPage />)
    expect(html).toContain('Proposed to: Septième')
    expect(html).toContain('Proposed to: Other recipient')
    expect(html.match(/Invoice date for mjm-artwork/g)).toHaveLength(2)
    const table = html.match(/<table class="w-full border-collapse text-sm">([\s\S]*?)<\/table>/)![1]
    const footer = table.match(/<tfoot[\s\S]*?<\/tfoot>/)![0]
    expect(footer).toContain('Total invoiced up to 1st threshold')
    expect(footer).toContain('Total invoiced at 2nd threshold')
    expect([...footer.matchAll(/<tr[^>]*>/g)]).toHaveLength(7)
  })

  it('shows threshold and invoicing totals with currency and USD values on each row', () => {
    mocks.states[7] = {
      'usd-artwork': { invoiced_at: '2026-01-02' },
      'eur-artwork': { invoiced_at: '2026-01-02' },
      'threshold-artwork': { invoiced_at: '2026-03-01' },
    }
    mocks.states[8] = {}
    mocks.states[17] = []
    const html = renderToStaticMarkup(<CommissionsPage />)
    const table = html.match(/<table class="w-full border-collapse text-sm">([\s\S]*?)<\/table>/)![1]
    const footer = table.match(/<tfoot[\s\S]*?<\/tfoot>/)![0]
    const rows = [...footer.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(([, row]) => row)

    expect(rows).toHaveLength(7)
    expect(rows[0]).toContain('Total invoiced up to 1st threshold')
    expect(rows[0]).toContain('USD 800')
    expect(rows[0]).toContain("EUR 1&#x27;600")
    expect(rows[0]).toContain("Total USD 3&#x27;200")
    for (const row of rows) {
      expect(row).toMatch(/class="whitespace-nowrap font-normal">USD /)
      expect(row).toMatch(/class="whitespace-nowrap font-normal">EUR /)
      expect(row).toMatch(/class="whitespace-nowrap font-normal">GBP /)
      expect(row).toMatch(/class="whitespace-nowrap border-l pl-3 font-bold">Total USD /)
    }
    expect(rows[1]).toContain('Threshold correction')
    expect(rows[1]).toContain('USD 100')
    expect(rows[1]).toContain('EUR 200')
    expect(rows[1]).toContain('Total USD 400')
    expect(rows[2]).toContain('Total after 1st-threshold correction')
    expect(rows[2]).toContain('USD 700')
    expect(rows[2]).toContain("EUR 1&#x27;400")
    expect(rows[2]).toContain("Total USD 2&#x27;800")
    expect(rows[3]).toContain('Total invoiced at 2nd threshold')
    expect(rows[3]).toContain("USD 350&#x27;000")
    expect(rows[4]).toContain('Total invoiced at special rates')
    expect(rows[4]).toContain('Total USD 0')
    expect(rows[5]).toContain('Grand total invoiced')
    expect(rows[5]).toContain("USD 350&#x27;700")
    expect(rows[5]).toContain("Total USD 352&#x27;800")
    expect(rows[6]).toContain('Commissions to invoice')
    expect(rows[6]).toContain('Total USD 0')
  })

  it('includes special invoices once and classifies Septième 2026 overrides at 7% in the second threshold', () => {
    const septieme = marieJeanneArtwork()
    const other = artwork('other-seven', 1000)
    const firstSpecial = artwork('special-eight', 1000, 'EUR')
    const otherSpecial = artwork('special-fifteen', 1000)
    const unknown = artwork('unknown', 0)
    mocks.states[0] = [
      { ...septieme, id: 'septieme-seven', title: 'septieme-seven', cost_amount: 123 },
      other,
      firstSpecial,
      otherSpecial,
      unknown,
      { ...septieme, id: 'unpaid', title: 'unpaid', cost_amount: 1000 },
    ]
    mocks.states[4] = []
    mocks.states[5] = [
      { artwork_id: 'septieme-seven', contact_id: 'septieme', rate: 0.07 },
      { artwork_id: 'other-seven', contact_id: 'florac-recipient', rate: 0.07 },
      { artwork_id: 'special-eight', contact_id: 'florac-recipient', rate: 0.08 },
      { artwork_id: 'special-fifteen', contact_id: 'florac-recipient', rate: 0.15 },
      { artwork_id: 'unpaid', contact_id: 'septieme', rate: 0.07 },
    ]
    mocks.states[6] = [
      { artwork_id: 'septieme-seven', contact_id: 'septieme', invoiced_at: '2026-03-01', commission_amount: 8.61, commission_currency: 'USD' },
      { artwork_id: 'other-seven', contact_id: 'florac-recipient', invoiced_at: '2026-03-01', commission_amount: 70, commission_currency: 'USD' },
      { artwork_id: 'special-eight', contact_id: 'florac-recipient', invoiced_at: '2026-03-01', commission_amount: 80, commission_currency: 'EUR' },
      { artwork_id: 'special-fifteen', contact_id: 'florac-recipient', invoiced_at: '2026-03-01', commission_amount: 150, commission_currency: 'USD' },
      { artwork_id: 'unknown', contact_id: 'florac-recipient', invoiced_at: '2026-03-01', commission_amount: 25, commission_currency: 'USD' },
    ]
    mocks.states[7] = {}
    mocks.states[8] = {}
    mocks.states[17] = []
    const html = renderToStaticMarkup(<CommissionsPage />)
    const table = html.match(/<table class="w-full border-collapse text-sm">([\s\S]*?)<\/table>/)![1]
    const footer = table.match(/<tfoot[\s\S]*?<\/tfoot>/)![0]
    const rows = [...footer.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(([, row]) => row)

    expect(rows).toHaveLength(8)
    expect(rows[0]).toContain('Total USD 0')
    expect(rows[3]).toContain('Total invoiced at 2nd threshold')
    expect(rows[3]).toContain('Total USD 9')
    expect(rows[4]).toContain('Total invoiced at special rates')
    expect(rows[4]).toContain('USD 220')
    expect(rows[4]).toContain('EUR 80')
    expect(rows[4]).toContain('Total USD 340')
    expect(rows[5]).toContain('Invoiced commissions with unavailable rate')
    expect(rows[5]).toContain('Total USD 25')
    expect(rows[6]).toContain('Grand total invoiced')
    expect(rows[6]).toContain('USD 254')
    expect(rows[6]).toContain('EUR 80')
    expect(rows[6]).toContain('Total USD 374')
    expect(rows[7]).toContain('Commissions to invoice')
    expect(rows[7]).toContain('Total USD 70')
  })

  it('keeps an exceptional 7% rate for Septième outside 2026 in special rates', () => {
    const septieme = marieJeanneArtwork()
    mocks.states[0] = [{ ...septieme, date_acquisition: '2027-01-01' }]
    mocks.states[4] = []
    mocks.states[5] = [{ artwork_id: 'mjm-artwork', contact_id: 'septieme', rate: 0.07 }]
    mocks.states[6] = [{
      artwork_id: 'mjm-artwork', contact_id: 'septieme', invoiced_at: '2027-02-01',
      commission_amount: 1400, commission_currency: 'USD',
    }]
    mocks.states[7] = {}
    mocks.states[8] = {}
    mocks.states[9] = '2027'
    mocks.states[17] = []
    const html = renderToStaticMarkup(<CommissionsPage />)
    const table = html.match(/<table class="w-full border-collapse text-sm">([\s\S]*?)<\/table>/)![1]
    const footer = table.match(/<tfoot[\s\S]*?<\/tfoot>/)![0]
    const rows = [...footer.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(([, row]) => row)

    expect(rows[3]).toContain('Total USD 0')
    expect(rows[4]).toContain("Total USD 1&#x27;400")
    expect(rows[5]).toContain("Total USD 1&#x27;400")
  })

  it('classifies a shared legacy Septième invoice only once in the second threshold', () => {
    const shared = marieJeanneArtwork()
    shared.artwork_proposals.unshift({
      contact: { id: 'other', company_name: 'Other recipient', first_name: null, last_name: null },
    })
    mocks.states[0] = [shared]
    mocks.states[2] = { 'mjm-artwork': 0.07 }
    mocks.states[4] = []
    mocks.states[6] = []
    mocks.states[7] = { 'mjm-artwork': { invoiced_at: '2026-02-01' } }
    mocks.states[8] = {}
    mocks.states[17] = []
    const html = renderToStaticMarkup(<CommissionsPage />)
    const table = html.match(/<table class="w-full border-collapse text-sm">([\s\S]*?)<\/table>/)![1]
    const footer = table.match(/<tfoot[\s\S]*?<\/tfoot>/)![0]
    const rows = [...footer.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(([, row]) => row)

    expect(rows[3]).toContain("Total USD 1&#x27;400")
    expect(rows[4]).toContain('Total USD 0')
    expect(rows[5]).toContain("Total USD 1&#x27;400")
  })

  it('does not show a partial USD grand total when a special-rate invoice lacks an exchange rate', () => {
    mocks.states[0] = [artwork('special-eur', 1000, 'EUR')]
    mocks.states[1] = []
    mocks.states[4] = []
    mocks.states[5] = [{ artwork_id: 'special-eur', contact_id: 'florac-recipient', rate: 0.1 }]
    mocks.states[6] = [{
      artwork_id: 'special-eur', contact_id: 'florac-recipient', invoiced_at: '2026-02-01',
      commission_amount: 100, commission_currency: 'EUR',
    }]
    mocks.states[7] = {}
    mocks.states[8] = {}
    mocks.states[17] = []
    const html = renderToStaticMarkup(<CommissionsPage />)
    const table = html.match(/<table class="w-full border-collapse text-sm">([\s\S]*?)<\/table>/)![1]
    const footer = table.match(/<tfoot[\s\S]*?<\/tfoot>/)![0]
    const rows = [...footer.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(([, row]) => row)

    expect(rows[4]).toContain('EUR 100')
    expect(rows[4]).toContain('Total USD —')
    expect(rows[5]).toContain('Total USD —')
    expect(html).toContain('Some totals are unavailable')
  })

  it('keeps a saved invoice with a changed base currency in the unavailable-rate total', () => {
    mocks.states[0] = [artwork('changed-currency', 1000, 'EUR')]
    mocks.states[4] = []
    mocks.states[5] = [{ artwork_id: 'changed-currency', contact_id: 'florac-recipient', rate: 0.07 }]
    mocks.states[6] = [{
      artwork_id: 'changed-currency', contact_id: 'florac-recipient', invoiced_at: '2026-02-01',
      commission_amount: 70, commission_currency: 'USD',
    }]
    mocks.states[7] = {}
    mocks.states[8] = {}
    mocks.states[17] = []
    const html = renderToStaticMarkup(<CommissionsPage />)
    const table = html.match(/<table class="w-full border-collapse text-sm">([\s\S]*?)<\/table>/)![1]
    const footer = table.match(/<tfoot[\s\S]*?<\/tfoot>/)![0]
    const rows = [...footer.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(([, row]) => row)

    expect(rows[5]).toContain('Invoiced commissions with unavailable rate')
    expect(rows[5]).toContain('Total USD 70')
    expect(rows[6]).toContain('Grand total invoiced')
    expect(rows[6]).toContain('Total USD 70')
  })

  it('filters by the proposal recipient, not the proposer', () => {
    mocks.states[0] = [marieJeanneArtwork(), artwork('other-artwork', 10000)]
    mocks.states[10] = 'septieme'
    mocks.states[17] = []
    const html = renderToStaticMarkup(<CommissionsPage />)
    expect(html).toContain('mjm-artwork')
    expect(html).not.toContain('other-artwork')
    expect(html).toContain('Proposed to: Septième')
  })

  it('requires a proposed-to schedule instead of falling back to the buyer rate', () => {
    mocks.states[0] = [marieJeanneArtwork()]
    mocks.states[3] = { mjm: 0.15 }
    mocks.states[17] = []
    const html = renderToStaticMarkup(<CommissionsPage />)
    const artworkRow = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
      .find(([, row]) => row.includes('mjm-artwork'))![1]
    expect(artworkRow).toContain('Rate required')
    expect(artworkRow).not.toContain('15.00 %')
    expect(artworkRow).not.toContain('USD 3&#x27;000')
  })

  it('uses a recipient-specific artwork override instead of the buyer rate', () => {
    mocks.states[0] = [marieJeanneArtwork()]
    mocks.states[5] = [{ artwork_id: 'mjm-artwork', contact_id: 'septieme', rate: 0.2 }]
    mocks.states[3] = { mjm: 0.15 }
    mocks.states[17] = []
    const html = renderToStaticMarkup(<CommissionsPage />)
    const artworkRow = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
      .find(([, row]) => row.includes('mjm-artwork'))![1]
    expect(artworkRow).toContain('20.00 %')
    expect(artworkRow).toContain('USD 4&#x27;000')
  })

  it('does not apply the historical correction to an explicit client rate', () => {
    mocks.states[0] = [
      artwork('florac-custom-rate', 10000),
      {
        ...artwork('leopold-threshold', 5000000),
        buyer: {
          id: 'leopold',
          company_name: null,
          first_name: 'Léopold',
          last_name: 'Meyer',
          is_client: false,
        },
        date_acquisition: '2026-02-01',
      },
    ]
    mocks.states[3] = { florac: 0.08 }
    mocks.states[7] = { 'florac-custom-rate': { invoiced_at: '2026-01-02' } }
    const html = renderToStaticMarkup(<CommissionsPage />)
    const row = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
      .find(([, cells]) => cells.includes('florac-custom-rate'))![1]
    expect(row).toContain('8.00 %')
    expect(row).not.toContain('<del>')
    expect(html).toContain('Print Florac</button>')
    expect(html).not.toContain('USD -100')
  })

  it('totals only the displayed correction rows in the two USD columns', () => {
    const html = renderToStaticMarkup(<CommissionsPage />)
    const detailTable = html.match(/<table class="w-full text-sm">([\s\S]*?)<\/table>/)?.[1]
    expect(detailTable).toBeDefined()
    const footer = detailTable!.match(/<tfoot[\s\S]*?<\/tfoot>/)?.[0]
    expect(footer).toContain('scope="row" colSpan="5"')
    expect(footer).toContain('Total')
    expect(footer).toContain('USD -400')
    expect(footer).toContain("USD 2&#x27;800")
    expect(footer).toContain("USD 3&#x27;200")
    expect(footer?.match(/USD /g)).toHaveLength(3)
    expect(footer).not.toContain('EUR')
    const header = detailTable!.match(/<thead[\s\S]*?<\/thead>/)![0]
    expect(header).not.toContain('Correction −1 % (currency)')
    expect(header).toContain('>Commissions (currency)</th>')
    expect(header).toContain('>Commissions USD</th>')
    expect(header).toMatch(/<tr><th[^>]*>Purchase date<\/th><th[^>]*>Artist<\/th>/)
    expect(header).toMatch(/Correction −1 % USD<\/th><\/tr><\/thead>$/)
    const body = detailTable!.match(/<tbody>([\s\S]*?)<\/tbody>/)![1]
    const euroRow = [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
      .find(([, row]) => row.includes('eur-artwork'))![1]
    const cells = [...euroRow.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)]
    expect(cells).toHaveLength(7)
    expect(header).toContain('>Rate</th><th')
    expect(cells[0][1]).toBe(formatDisplayDate('2026-01-01'))
    expect(cells[3][1]).toContain('<del>8 %</del>')
    expect(cells[3][1]).toContain('<p class="font-bold text-green-700">7 %</p>')
    expect(cells[4][1]).toContain("<del>EUR 1&#x27;600</del>")
    expect(cells[4][1]).toContain("EUR 1&#x27;400")
    expect(cells[5][1]).toContain("<del>USD 2&#x27;400</del>")
    expect(cells[5][1]).toContain("USD 2&#x27;100")
    expect(cells[6][1]).toBe('USD -300')
  })

  it('offers separate print buttons for Florac and Leopold Meyer', () => {
    const html = renderToStaticMarkup(<CommissionsPage />)
    expect(html).toContain('Print Florac</button>')
    expect(html).toContain('Print Léopold Meyer</button>')
  })

  it('reduces earlier uninvoiced purchases to 7% without adding them to corrections', () => {
    mocks.states[7] = { 'usd-artwork': { invoiced_at: '2026-01-02' } }
    const html = renderToStaticMarkup(<CommissionsPage />)
    const table = html.match(/<table class="w-full border-collapse text-sm">([\s\S]*?)<\/table>/)![1]
    const body = table.match(/<tbody>([\s\S]*?)<\/tbody>/)![1]
    const euroRow = [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
      .find(([, row]) => row.includes('eur-artwork'))![1]
    expect(euroRow).toContain('7.00 %')
    expect(euroRow).toContain("EUR 1&#x27;400")
    expect(euroRow).toContain("USD 2&#x27;100")
    expect(euroRow).not.toContain('<del>')
    const detailTable = html.match(/<table class="w-full text-sm">([\s\S]*?)<\/table>/)![1]
    expect(detailTable).not.toContain('eur-artwork')
    expect(detailTable).toContain('usd-artwork')
  })

  it('keeps legacy artwork invoices read-only while retaining their invoice access', () => {
    mocks.states[2] = { 'usd-artwork': 0 }
    mocks.states[7] = {
      'usd-artwork': { invoiced_at: '2026-01-02', invoice_url: 'https://example.com/invoice.pdf' },
      'eur-artwork': { invoiced_at: '2026-01-02' },
    }
    const html = renderToStaticMarkup(<CommissionsPage />)
    const table = html.match(/<table class="w-full border-collapse text-sm">([\s\S]*?)<\/table>/)![1]
    const body = table.match(/<tbody>([\s\S]*?)<\/tbody>/)![1]
    const rows = [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
    const zeroRow = rows.find(([, row]) => row.includes('usd-artwork'))![1]
    expect(zeroRow).not.toContain('Add Invoice')
    expect(zeroRow).not.toContain('>Save</button>')
    expect(zeroRow).toContain('Open invoice')
    expect(zeroRow).not.toContain('Recipient rate override for')
    const normalRow = rows.find(([, row]) => row.includes('eur-artwork'))![1]
    expect(normalRow).not.toContain('Add Invoice')
    expect(normalRow).not.toContain('>Save</button>')
  })

  it.each(['Florac', 'Léopold Meyer'])('prepares only %s for printing without opening screen details', company => {
    mocks.states[17] = []
    mocks.states[20] = company
    const html = renderToStaticMarkup(<CommissionsPage />)
    expect(html.match(/<table class="w-full text-sm">/g)).toHaveLength(1)
    expect(html).toContain('hidden mt-3 overflow-x-auto border-t pt-3 correction-details')
    expect(html).toMatch(/<tr><th[^>]*>Purchase date<\/th><th[^>]*>Artist<\/th>/)
    expect(html).toContain('scope="row" colSpan="5"')
    expect(html).not.toContain('Hide details</button>')
  })

  it('stacks Proposed by above Buyer without a separate column and keeps totals aligned', () => {
    const html = renderToStaticMarkup(<CommissionsPage />)
    const table = html.match(/<table class="w-full border-collapse text-sm">([\s\S]*?)<\/table>/)![1]
    const header = table.match(/<thead[\s\S]*?<\/thead>/)![0]
    expect(header).toContain('<p>Proposed by</p><p class="italic font-bold">Buyer</p>')
    expect(header).not.toContain('Company')
    expect(header.match(/<th /g)).toHaveLength(12)
    const body = table.match(/<tbody>([\s\S]*?)<\/tbody>/)![1]
    const rows = [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
    const artworkRows = rows.filter(([, row]) =>
      row.includes('usd-artwork') || row.includes('eur-artwork') || row.includes('threshold-artwork')
    )
    expect(artworkRows).toHaveLength(3)
    for (const [, row] of artworkRows) {
      expect(row).toContain('<p>Proposing gallery</p><p class="italic font-bold">Florac</p>')
      expect(row.match(/<td /g)).toHaveLength(12)
      const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)]
      expect(cells[10][1]).toContain('Invoice date for')
      if (row.includes('threshold-artwork')) {
        expect(cells[10][1]).not.toContain('disabled=""')
        expect(cells[11][1]).not.toContain('Recipient rate override')
        expect(cells[11][1]).toContain('Add Invoice')
      } else {
        expect(cells[10][1]).toContain('disabled=""')
        expect(cells[10][1]).not.toContain('Add Invoice')
        expect(cells[10][1]).not.toContain('>Save</button>')
        expect(cells[11][1]).not.toContain('Recipient rate override')
        expect(cells[11][1]).not.toContain('Add Invoice')
      }
    }
    const footer = table.match(/<tfoot[\s\S]*?<\/tfoot>/)![0]
    for (const [, row] of footer.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
      const cells = [...row.matchAll(/<td([^>]*)>/g)]
      const columns = cells.reduce((sum, [, attributes]) => {
        return sum + Number(attributes.match(/colSpan="(\d+)"/)?.[1] ?? 1)
      }, 0)
      expect(columns).toBe(12)
    }
  })

  it('shows old commissions struck through above bold green corrected amounts in both currencies', () => {
    const html = renderToStaticMarkup(<CommissionsPage />)
    const table = html.match(/<table class="w-full border-collapse text-sm">([\s\S]*?)<\/table>/)![1]
    const body = table.match(/<tbody>([\s\S]*?)<\/tbody>/)![1]
    const rows = [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
    const euroRow = rows.find(([, row]) => row.includes('eur-artwork'))![1]
    expect(euroRow).toContain("<del>EUR 1&#x27;600</del>")
    expect(euroRow).toContain("<del>USD 2&#x27;400</del>")
    expect(euroRow).toContain(
      '<div class="font-bold text-green-700"><p>EUR 1&#x27;400</p><p class="text-xs">USD 2&#x27;100</p></div>'
    )
    expect(euroRow).toContain('<del>8.00 %</del>')
    expect(euroRow).toContain('<del>8.00 %</del><p class="text-xs" aria-hidden="true"> </p><p class="font-bold text-green-700">7 %</p>')
    expect(euroRow).not.toContain('(7 %)')
    const commissionCell = [...euroRow.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)][9][1]
    expect(commissionCell).not.toContain('<a')
    expect(euroRow).not.toContain('corrected to')
    expect(euroRow.indexOf('<del>')).toBeLessThan(euroRow.indexOf('font-bold text-green-700'))
    expect(euroRow).toContain('<p class="text-xs font-bold text-red-700">USD 300</p>')
    expect(euroRow.indexOf('USD 2&#x27;100')).toBeLessThan(euroRow.indexOf('USD 300'))
    const usdRow = rows.find(([, row]) => row.includes('usd-artwork'))![1]
    expect(usdRow).toContain('<p class="text-xs font-bold text-red-700">USD 100</p>')
    const thresholdRow = rows.find(([, row]) => row.includes('threshold-artwork'))![1]
    expect(thresholdRow).not.toContain('<del>')
    expect(thresholdRow).not.toContain('font-bold text-green-700')
    expect(thresholdRow).not.toContain('font-bold text-red-700')
    expect(thresholdRow).toContain('7.00 %')
  })
})
