// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EntryPage from '@/app/(protected)/valuations/page'
import HistoryPage from '@/app/(protected)/valuations/history/page'
import { formatDisplayDate } from '@/lib/displayDate'

const mocks = vi.hoisted(() => ({
  clientId: null as string | null,
  pendingClient: false,
  setClient: vi.fn(),
  buildExport: vi.fn(),
}))
vi.mock('@/lib/valuationHistoryExcel', () => ({ buildValuationHistoryWorkbook: mocks.buildExport }))
vi.mock('@/contexts/ClientFilterContext', () => ({
  useClientFilter: () => ({
    canSelectClient: true,
    clients: [{ id: 'client', label: 'Client A' }, { id: 'other-client', label: 'Client B' }],
    selectedClientId: mocks.clientId,
    setSelectedClientId: mocks.setClient,
    matchesClient: (id: string) => !mocks.clientId || (!mocks.pendingClient &&
      (mocks.clientId === 'other-client' ? id === 'work-c' : id !== 'work-c')),
  }),
}))

const artworks = [
  { id: 'work-a', title: 'Work A', buyer_contact_id: 'buyer-a', company_name: 'Florac', cost_amount: 10 },
  { id: 'work-b', title: 'Work B', buyer_contact_id: 'buyer-b', company_name: 'Other buyer', cost_amount: 20 },
  { id: 'work-c', title: 'Work C', buyer_contact_id: 'buyer-b', company_name: 'Other buyer', cost_amount: 30 },
].map(row => ({
  ...row, buyer_first_name: null, buyer_last_name: null, artist: null,
  year_execution: null, image_url: null, date_acquisition: null, cost_currency: 'EUR',
  purchase_cost: 0, commission_blondeau: 0, fx_rate_to_eur: 1,
}))
const contacts = [{ id: 'expert', company_name: 'Expert', first_name: null, last_name: null }]
let container: HTMLDivElement
let root: Root

async function select(label: string, value: string) {
  const control = Array.from(container.querySelectorAll('label'))
    .find(element => element.firstChild?.textContent === label)?.querySelector('select')
  if (!control) throw new Error(`Missing ${label} filter`)
  await act(async () => {
    control.value = value
    control.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

function historyTable() {
  return container.querySelector<HTMLTableElement>('.no-print > table.valuations-history-table')!
}

async function setAllValuations(checked: boolean) {
  const control = Array.from(container.querySelectorAll('label'))
    .find(element => element.textContent?.trim() === 'All valuations')?.querySelector('input')
  if (!control) throw new Error('Missing All valuations checkbox')
  if (control.checked !== checked) await act(async () => control.click())
}

beforeEach(() => {
  mocks.clientId = null
  mocks.pendingClient = false
  mocks.setClient.mockReset()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ artworks, contacts, valuations: [] })))
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

describe.each([['entry', EntryPage], ['history', HistoryPage]])('%s valuation filters', (_name, Page) => {
  it('limits buyers to the selected client and resets an incompatible selection', async () => {
    const scopedArtworks = [
      artworks[0], artworks[1],
      { ...artworks[2], buyer_contact_id: 'buyer-c', company_name: 'Third buyer' },
    ]
    mocks.setClient.mockImplementation((id) => { mocks.clientId = id })
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ artworks: scopedArtworks, contacts, valuations: [] }))
    await act(async () => root.render(<Page />))
    const buyerSelect = () => Array.from(container.querySelectorAll('label'))
      .find(element => element.firstChild?.textContent === 'Buyer')!.querySelector('select')!
    const buyerOptions = () => Array.from(buyerSelect().options, option => option.value)

    expect(buyerOptions()).toEqual(['', 'buyer-a', 'buyer-b', 'buyer-c'])
    await select('Buyer', 'buyer-a')
    await select('Client', 'client')
    await act(async () => root.render(<Page />))
    expect(buyerOptions()).toEqual(['', 'buyer-a', 'buyer-b'])
    expect(buyerSelect().value).toBe('')
    expect(container.textContent).toContain('Work A')
    expect(container.textContent).toContain('Work B')
    expect(container.textContent).not.toContain('Work C')

    await select('Buyer', 'buyer-b')
    mocks.clientId = 'other-client'
    mocks.pendingClient = true
    await act(async () => root.render(<Page />))
    expect(buyerOptions()).toEqual([''])
    mocks.pendingClient = false
    await act(async () => root.render(<Page />))
    expect(buyerOptions()).toEqual(['', 'buyer-c'])
    expect(buyerSelect().value).toBe('')
    expect(container.textContent).toContain('Work C')
    expect(container.textContent).not.toContain('Work B')

    await select('Client', '')
    await act(async () => root.render(<Page />))
    expect(buyerOptions()).toEqual(['', 'buyer-a', 'buyer-b', 'buyer-c'])
  })

  it('combines client and buyer filters and restores all buyers', async () => {
    mocks.setClient.mockImplementation((id) => { mocks.clientId = id })
    await act(async () => root.render(<Page />))
    expect(container.textContent).toContain('Work A')
    expect(container.textContent).toContain('Work B')
    expect(container.textContent).toContain('Work C')
    await select('Client', 'client')
    await act(async () => root.render(<Page />))
    expect(container.textContent).not.toContain('Work C')
    await select('Buyer', 'buyer-b')
    expect(container.textContent).not.toContain('Work A')
    expect(container.textContent).toContain('Work B')
    expect(container.textContent).not.toContain('Work C')
    await select('Buyer', '')
    expect(container.textContent).toContain('Work A')
    expect(container.textContent).toContain('Work B')
  })
})

it('saves only visible artworks and retains hidden drafts', async () => {
  const fetchMock = vi.mocked(fetch)
  fetchMock.mockResolvedValueOnce(Response.json({ artworks, contacts, valuations: [] }))
    .mockResolvedValueOnce(Response.json({ valuations: [{
      id: 'valuation-b', artwork_id: 'work-b', expert_contact_id: 'expert',
      valuation_date: '2026-01-01', amount: 200, currency: 'EUR', notes: '',
    }] }))
  await act(async () => root.render(<EntryPage />))
  await select('Expert 1', 'expert')

  async function enterAmount(work: string, value: string) {
    const input = container.querySelector<HTMLInputElement>(`input[aria-label="Montant de l’évaluation de ${work}"]`)
    if (!input) throw new Error(`Missing amount for ${work}`)
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })

  }
  await enterAmount('Work A', '100')
  await select('Buyer', 'buyer-b')
  await enterAmount('Work B', '200')
  const button = Array.from(container.querySelectorAll('button'))
    .find(element => element.textContent === 'Save valuations')!
  await act(async () => button.click())
  const request = JSON.parse(String(fetchMock.mock.calls[1][1]?.body))
  expect(request.valuations.map((entry: { artworkId: string }) => entry.artworkId)).toEqual(['work-b'])
  await select('Buyer', 'buyer-a')
  expect(container.querySelector<HTMLInputElement>('input[aria-label="Montant de l’évaluation de Work A"]')?.value).toBe('100')
})

it('saves corrected insurance values with the entry date and shows the latest value', async () => {
  const todayIso = new Date().toISOString().slice(0, 10)
  const fetchMock = vi.mocked(fetch)
  fetchMock.mockResolvedValueOnce(Response.json({
    artworks, contacts, valuations: [],
    insuranceValues: [{ id: 'ins-1', artwork_id: 'work-a', insurance_date: '2025-05-01', amount: 400, currency: 'CHF' }],
  })).mockResolvedValueOnce(Response.json({
    insuranceValues: [{ id: 'ins-2', artwork_id: 'work-a', insurance_date: todayIso, amount: 500, currency: 'CHF' }],
  }))
  await act(async () => root.render(<EntryPage />))
  expect(container.textContent).toContain(`Latest: CHF 400 (${formatDisplayDate('2025-05-01')})`)
  const currency = container.querySelector<HTMLSelectElement>('select[aria-label="Insurance currency for Work A"]')!
  expect(currency.value).toBe('CHF')
  const input = container.querySelector<HTMLInputElement>('input[aria-label="Insurance value for Work A"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '500')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const button = Array.from(container.querySelectorAll('button'))
    .find(element => element.textContent === 'Save valuations')!
  await act(async () => button.click())
  const [url, init] = fetchMock.mock.calls[1]
  expect(url).toBe('/api/valuations/insurance')
  expect(JSON.parse(String(init?.body))).toEqual({
    insuranceDate: todayIso,
    values: [{ artworkId: 'work-a', amount: 500, currency: 'CHF' }],
  })
  expect(container.textContent).toContain('1 insurance value saved.')
  expect(container.textContent).toContain(`Latest: CHF 500 (${formatDisplayDate(todayIso)})`)
})

it('shows the latest fair market value for each expert and preserves existing notes when saving', async () => {
  const todayIso = new Date().toISOString().slice(0, 10)
  const experts = [
    { id: 'blondeau', company_name: 'Blondeau & Cie', first_name: null, last_name: null },
    { id: 'other', company_name: 'Other expert', first_name: null, last_name: null },
  ]
  const current = {
    id: 'current', artwork_id: 'work-a', expert_contact_id: 'blondeau',
    valuation_date: todayIso, amount: 300, currency: 'EUR', notes: 'Existing note',
  }
  const fetchMock = vi.mocked(fetch)
  fetchMock.mockResolvedValueOnce(Response.json({
    artworks: [artworks[0]], contacts: experts, insuranceValues: [],
    valuations: [
      { ...current, id: 'old', valuation_date: '2000-01-01', amount: 100 },
      current,
      { ...current, id: 'other', expert_contact_id: 'other', valuation_date: '2001-01-01', amount: 75, currency: 'CHF' },
    ],
  })).mockResolvedValueOnce(Response.json({ valuations: [{ ...current, amount: 350 }] }))
  await act(async () => root.render(<EntryPage />))
  await select('Expert 2 (optional)', 'other')
  const table = container.querySelector('table')!
  const headers = Array.from(table.querySelectorAll('thead th'))
  expect(headers[1].textContent).toBe('Fair Market ValueBlondeau & Cie')
  expect(headers[2].textContent).toBe('Fair Market ValueOther expert')
  const cells = table.querySelector('tbody tr')!.children
  expect(cells[1].textContent).toContain(`Latest: EUR 300 (${formatDisplayDate(todayIso)})`)
  expect(cells[2].textContent).toContain(`Latest: CHF 75 (${formatDisplayDate('2001-01-01')})`)
  expect(container.querySelector('input[placeholder="Note facultative"]')).toBeNull()
  const date = container.querySelector<HTMLInputElement>('input[type="date"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(date, '2000-01-01')
    date.dispatchEvent(new Event('input', { bubbles: true }))
    date.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(cells[1].textContent).toContain(`Latest: EUR 300 (${formatDisplayDate(todayIso)})`)
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(date, todayIso)
    date.dispatchEvent(new Event('input', { bubbles: true }))
    date.dispatchEvent(new Event('change', { bubbles: true }))
  })
  const amount = cells[1].querySelector<HTMLInputElement>('input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(amount, '350')
    amount.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => Array.from(container.querySelectorAll('button'))
    .find(button => button.textContent === 'Save valuations')!.click())
  const request = JSON.parse(String(fetchMock.mock.calls[1][1]?.body))
  expect(request.valuations).toMatchObject([{ artworkId: 'work-a', amount: 350, notes: 'Existing note' }])
  expect(cells[1].textContent).toContain(`Latest: EUR 350 (${formatDisplayDate(todayIso)})`)
})

it('saves a valuation under the default expert without requiring a selection', async () => {
  const expert = { id: 'blondeau', company_name: 'Blondeau & Cie', first_name: null, last_name: null }
  const fetchMock = vi.mocked(fetch)
  fetchMock.mockResolvedValueOnce(Response.json({ artworks, contacts: [expert], valuations: [] }))
    .mockResolvedValueOnce(Response.json({ valuations: [] }))
  await act(async () => root.render(<EntryPage />))
  const input = container.querySelector<HTMLInputElement>('input[aria-label="Montant de l’évaluation de Work A"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '100')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const button = Array.from(container.querySelectorAll('button'))
    .find(element => element.textContent === 'Save valuations')!
  await act(async () => button.click())
  const request = JSON.parse(String(fetchMock.mock.calls[1][1]?.body))
  expect(request.valuations).toMatchObject([{ artworkId: 'work-a', expertContactId: 'blondeau', amount: 100 }])
})

it('allows either expert to be the only expert in the history and its totals', async () => {
  const experts = [
    { id: 'paul', company_name: 'Paul Coulon', first_name: null, last_name: null },
    { id: 'blondeau', company_name: 'Blondeau & Cie', first_name: null, last_name: null },
  ]
  const valuations = [
    { id: 'v1', artwork_id: 'work-a', expert_contact_id: 'paul', valuation_date: '2025-01-01', amount: 100, currency: 'EUR' },
    { id: 'v2', artwork_id: 'work-a', expert_contact_id: 'blondeau', valuation_date: '2026-01-01', amount: 200, currency: 'EUR' },
  ]
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ artworks, contacts: experts, valuations }))
  await act(async () => root.render(<HistoryPage />))
  await select('Expert 1', 'paul')
  await select('Expert 2 (optional)', 'blondeau')
  const table = historyTable
  const headings = () => Array.from(table().querySelectorAll('thead button')).map(button => button.textContent)
  expect(headings().filter(label => label?.includes('Paul Coulon'))).toHaveLength(2)
  expect(headings().filter(label => label?.includes('Blondeau & Cie'))).toHaveLength(2)
  expect(table().querySelector('thead')?.textContent).toContain(formatDisplayDate('2025-01-01'))
  expect(table().querySelector('thead')?.textContent).toContain(formatDisplayDate('2026-01-01'))

  await select('Expert 2 (optional)', '')
  expect(headings().some(label => label?.includes('Paul Coulon'))).toBe(true)
  expect(headings().some(label => label?.includes('Blondeau & Cie'))).toBe(false)
  expect(table().querySelector('thead')?.textContent).toContain(formatDisplayDate('2025-01-01'))
  expect(table().querySelector('thead')?.textContent).not.toContain(formatDisplayDate('2026-01-01'))
  expect(table().querySelector('tbody tr')?.children).toHaveLength(7)

  await select('Expert 2 (optional)', 'blondeau')
  await select('Expert 1', '')
  expect(headings().some(label => label?.includes('Paul Coulon'))).toBe(false)
  expect(headings().some(label => label?.includes('Blondeau & Cie'))).toBe(true)
  expect(table().querySelector('thead')?.textContent).not.toContain(formatDisplayDate('2025-01-01'))
  expect(table().querySelector('thead')?.textContent).toContain(formatDisplayDate('2026-01-01'))
  expect(table().querySelector('tbody tr')?.children).toHaveLength(7)
})

it('does not select the same expert twice when only one contact exists', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({
    artworks,
    contacts: [{ id: 'blondeau', company_name: 'Blondeau & Cie', first_name: null, last_name: null }],
    valuations: [{ id: 'v', artwork_id: 'work-a', expert_contact_id: 'blondeau', valuation_date: '2026-01-01', amount: 10, currency: 'EUR' }],
  }))
  await act(async () => root.render(<HistoryPage />))
  const headings = Array.from(historyTable().querySelectorAll('thead button')).map(button => button.textContent)
  expect(headings.filter(text => text?.includes('Blondeau & Cie'))).toHaveLength(1)
  expect(historyTable().querySelector('tbody tr')?.children).toHaveLength(7)
})

it('uses the browser region for acquisition and valuation dates on screen and in print', async () => {
  const language = vi.spyOn(navigator, 'language', 'get').mockReturnValue('fr-CH')
  try {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({
      artworks: [{ ...artworks[0], date_acquisition: '2026-10-16' }],
      contacts: [{ id: 'blondeau', company_name: 'Blondeau & Cie', first_name: null, last_name: null }],
      valuations: [{ id: 'v', artwork_id: 'work-a', expert_contact_id: 'blondeau', valuation_date: '2025-01-02', amount: 10, currency: 'EUR' }],
    }))
    await act(async () => root.render(<HistoryPage />))
    for (const table of container.querySelectorAll('table.valuations-history-table')) {
      expect(table.querySelector('thead th[scope="colgroup"]')?.textContent).toBe('02.01.2025')
      expect(table.querySelector('tbody .valuation-acquisition-date')?.textContent).toBe('16.10.2026')
    }
  } finally {
    language.mockRestore()
  }
})

it('retains valuation amounts and totals above the column sizing example', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({
    artworks,
    contacts: [{ id: 'blondeau', company_name: 'Blondeau & Cie', first_name: null, last_name: null }],
    valuations: [
      { id: 'v1', artwork_id: 'work-a', expert_contact_id: 'blondeau', valuation_date: '2026-10-16', amount: 99999999, currency: 'CHF' },
      { id: 'v2', artwork_id: 'work-b', expert_contact_id: 'blondeau', valuation_date: '2026-10-16', amount: 1000000000, currency: 'CHF' },
    ],
  }))
  await act(async () => root.render(<HistoryPage />))
  const amounts = Array.from(historyTable().querySelectorAll('tbody .valuation-amount:last-child'), cell => cell.textContent)
  expect(amounts[0]).toBe(`CHF ${new Intl.NumberFormat('fr-CH').format(99999999)}`)
  expect(amounts[1]).toBe(`CHF ${new Intl.NumberFormat('fr-CH').format(1000000000)}`)
  expect(historyTable().querySelector('tfoot .valuation-amount:last-child')?.textContent)
    .toBe(`CHF ${new Intl.NumberFormat('fr-CH').format(1099999999)}`)
})

it('totals valuations by exact date, expert and currency for the filtered artworks', async () => {
  const experts = [
    { id: 'paul', company_name: 'Paul Coulon', first_name: null, last_name: null },
    { id: 'blondeau', company_name: 'Blondeau & Cie', first_name: null, last_name: null },
  ]
  const valuations = [
    { id: 'v1', artwork_id: 'work-a', expert_contact_id: 'paul', valuation_date: '2026-10-16', amount: 100, currency: 'EUR' },
    { id: 'v2', artwork_id: 'work-b', expert_contact_id: 'paul', valuation_date: '2026-10-16', amount: 50, currency: 'EUR' },
    { id: 'v3', artwork_id: 'work-c', expert_contact_id: 'paul', valuation_date: '2026-10-16', amount: 70, currency: 'USD' },
    { id: 'v4', artwork_id: 'work-a', expert_contact_id: 'paul', valuation_date: '2026-10-17', amount: 200, currency: 'EUR' },
    { id: 'v5', artwork_id: 'work-a', expert_contact_id: 'blondeau', valuation_date: '2026-10-16', amount: 25, currency: 'EUR' },
  ]
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ artworks, contacts: experts, valuations }))
  await act(async () => root.render(<HistoryPage />))
  await select('Expert 1', 'paul')
  await select('Expert 2 (optional)', 'blondeau')
  const totals = () => historyTable().querySelector('tfoot tr')!
  expect(historyTable().querySelector('thead')?.textContent).toContain(formatDisplayDate('2026-10-17'))
  expect(historyTable().querySelector('thead')?.textContent).toContain(formatDisplayDate('2026-10-16'))
  expect(Array.from(totals().children, cell => cell.textContent))
    .toEqual(['Total', 'EUR 60', 'EUR 200', '—', 'EUR 150 / USD 70', 'EUR 25'])

  function expectDateGroups(fixedColumns: number) {
    for (const table of container.querySelectorAll<HTMLTableElement>('table.valuations-history-table')) {
      const dateHeaders = table.querySelectorAll('thead th[scope="colgroup"]')
      const expectedDates = table === historyTable() ? 2 : 1
      expect(dateHeaders).toHaveLength(expectedDates)
      for (const header of dateHeaders) {
        expect(header.classList.contains('text-center')).toBe(true)
        expect(header.classList.contains('valuation-date-start')).toBe(true)
      }
      for (const row of table.querySelectorAll('tbody tr')) {
        expect(Array.from(row.children).map((cell, index) => cell.classList.contains('valuation-date-start') ? index : -1).filter(index => index >= 0))
          .toEqual(Array.from({ length: expectedDates }, (_, index) => fixedColumns + index * 2))
      }
      expect(table.querySelectorAll('thead tr:nth-child(2) .valuation-date-start')).toHaveLength(expectedDates)
      expect(table.querySelectorAll('tfoot .valuation-date-start')).toHaveLength(expectedDates)
    }
  }
  expectDateGroups(6)
  const costCheckbox = Array.from(container.querySelectorAll('label'))
    .find(element => element.textContent?.trim() === 'Show acquisition cost')!.querySelector('input')!
  await act(async () => costCheckbox.click())
  expectDateGroups(5)
  await act(async () => costCheckbox.click())

  await select('Buyer', 'buyer-b')
  expect(Array.from(totals().children, cell => cell.textContent))
    .toEqual(['Total', 'EUR 50', 'EUR 50 / USD 70', '—'])
})

it('shows all historical valuations or only the most recent for each artwork and expert', async () => {
  const experts = [
    { id: 'blondeau', company_name: 'Blondeau & Cie', first_name: null, last_name: null },
    { id: 'other', company_name: 'Other expert', first_name: null, last_name: null },
  ]
  const valuations = [
    ...Array.from({ length: 7 }, (_, index) => ({
      id: `old-${index}`, artwork_id: 'work-a', expert_contact_id: 'blondeau',
      valuation_date: `202${index}-01-01`, amount: (index + 1) * 100, currency: 'EUR',
    })),
    { id: 'other', artwork_id: 'work-a', expert_contact_id: 'other', valuation_date: '2024-01-01', amount: 25, currency: 'CHF' },
    { id: 'second-work', artwork_id: 'work-b', expert_contact_id: 'blondeau', valuation_date: '2022-01-01', amount: 50, currency: 'EUR' },
  ]
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ artworks, contacts: experts, valuations }))
  await act(async () => root.render(<HistoryPage />))
  await select('Expert 2 (optional)', 'other')
  const workA = () => historyTable().querySelectorAll('tbody tr')[0]
  expect(historyTable().querySelector('thead')?.textContent).toContain(formatDisplayDate('2020-01-01'))
  expect(workA().textContent).toContain('EUR 100')
  expect(historyTable().querySelectorAll('thead tr:first-child th[colspan]')).toHaveLength(7)
  const printPages = Array.from(container.querySelectorAll('.valuations-history-print-page'))
  expect(printPages).toHaveLength(7)
  expect(printPages.map(page => page.querySelectorAll('thead tr:first-child th[colspan]').length))
    .toEqual([1, 1, 1, 1, 1, 1, 1])

  await setAllValuations(false)
  expect(historyTable().querySelector('thead')?.textContent).toContain(formatDisplayDate('2026-01-01'))
  expect(historyTable().querySelector('thead')?.textContent).toContain(formatDisplayDate('2024-01-01'))
  expect(historyTable().querySelector('thead')?.textContent).not.toContain(formatDisplayDate('2020-01-01'))
  expect(historyTable().querySelectorAll('thead tr:first-child th[colspan]')).toHaveLength(3)
  expect(historyTable().querySelector('tfoot')?.textContent).toContain('EUR 50')

  await select('Buyer', 'buyer-b')
  expect(historyTable().querySelector('thead')?.textContent).not.toContain(formatDisplayDate('2026-01-01'))
  expect(historyTable().querySelector('tfoot')?.textContent).toContain('EUR 50')
  await setAllValuations(true)
  await select('Buyer', '')
  expect(historyTable().querySelectorAll('thead tr:first-child th[colspan]')).toHaveLength(7)
  expect(workA().textContent).toContain('EUR 100')
})

it('sorts artworks by visible columns and links artists to the artwork factsheet', async () => {
  const sortedArtworks = [
    { ...artworks[0], artist: { first_name: 'Alice', last_name: 'Zola' }, date_acquisition: '2022-01-01', cost_amount: 10 },
    { ...artworks[1], artist: { first_name: 'Bob', last_name: 'Brown' }, date_acquisition: '2020-01-01', cost_amount: 50 },
    { ...artworks[2], artist: { first_name: 'Cleo', last_name: 'Alpha' }, date_acquisition: null, cost_amount: null },
    { ...artworks[2], id: 'work-d', title: 'Work D', artist: { first_name: 'David', last_name: 'Delta' }, date_acquisition: '2021-01-01', cost_amount: 20 },
  ]
  const experts = [
    { id: 'blondeau', company_name: 'Blondeau & Cie', first_name: null, last_name: null },
    { id: 'other', company_name: 'Other expert', first_name: null, last_name: null },
  ]
  const valuations = [
    { id: 'a', artwork_id: 'work-a', expert_contact_id: 'blondeau', valuation_date: '2026-01-01', amount: 200, currency: 'EUR' },
    { id: 'b', artwork_id: 'work-b', expert_contact_id: 'blondeau', valuation_date: '2026-01-01', amount: 1, currency: 'USD' },
    { id: 'd', artwork_id: 'work-d', expert_contact_id: 'blondeau', valuation_date: '2026-01-01', amount: 100, currency: 'EUR' },
    { id: 'other', artwork_id: 'work-a', expert_contact_id: 'other', valuation_date: '2026-01-01', amount: 20, currency: 'CHF' },
    { id: 'older-b', artwork_id: 'work-b', expert_contact_id: 'blondeau', valuation_date: '2025-01-01', amount: 500, currency: 'EUR' },
    { id: 'older-d', artwork_id: 'work-d', expert_contact_id: 'blondeau', valuation_date: '2025-01-01', amount: 20, currency: 'EUR' },
  ]
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ artworks: sortedArtworks, contacts: experts, valuations }))
  await act(async () => root.render(<HistoryPage />))
  await select('Expert 2 (optional)', 'other')
  const titles = () => Array.from(historyTable().querySelectorAll('tbody tr'), row => row.children[3].textContent)
  const clickHeading = async (label: string) => {
    const button = Array.from(historyTable().querySelectorAll<HTMLButtonElement>('thead button'))
      .find(element => element.getAttribute('title') === `Sort by ${label}`)
    if (!button) throw new Error(`Missing sort header: ${label}`)
    await act(async () => button.click())
  }
  expect(titles()).toEqual(['Work C', 'Work B', 'Work D', 'Work A'])
  const artistLink = Array.from(historyTable().querySelectorAll('tbody a')).find(link => link.textContent === 'Alice Zola')!
  expect(artistLink.getAttribute('href')).toBe('/artworks/print/work-a')
  const printArtistCell = container.querySelector('.valuations-history-print-page .valuation-artist')!
  expect(printArtistCell.querySelector('a')).toBeNull()
  expect(printArtistCell.querySelector('.underline')).toBeNull()
  const printTitleCell = container.querySelector('.valuations-history-print-page tbody tr')!.children[3]
  expect(printTitleCell.querySelector('div.underline')).not.toBeNull()
  expect(printTitleCell.querySelectorAll('div.underline')).toHaveLength(1)
  const dateButton = Array.from(historyTable().querySelectorAll<HTMLButtonElement>('thead button'))
    .find(button => button.title === 'Sort by Acquisition date')!
  expect(dateButton.textContent).toContain('↕')

  await clickHeading('Artist')
  expect(titles()).toEqual(['Work A', 'Work D', 'Work B', 'Work C'])
  await clickHeading('Acquisition date')
  expect(dateButton.textContent).toContain('↑')
  expect(titles()).toEqual(['Work B', 'Work D', 'Work A', 'Work C'])
  await clickHeading('Acquisition date')
  expect(titles()).toEqual(['Work A', 'Work D', 'Work B', 'Work C'])
  await clickHeading('Acquisition cost')
  expect(titles()).toEqual(['Work A', 'Work D', 'Work B', 'Work C'])
  await clickHeading('Acquisition cost')
  expect(titles()).toEqual(['Work B', 'Work D', 'Work A', 'Work C'])
  await clickHeading(`Blondeau & Cie, ${formatDisplayDate('2026-01-01')}`)
  expect(titles()).toEqual(['Work D', 'Work A', 'Work B', 'Work C'])
  await clickHeading(`Blondeau & Cie, ${formatDisplayDate('2026-01-01')}`)
  expect(titles()).toEqual(['Work A', 'Work D', 'Work B', 'Work C'])
  await clickHeading(`Other expert, ${formatDisplayDate('2026-01-01')}`)
  expect(titles()[0]).toBe('Work A')
  const oldDateExpert = historyTable().querySelectorAll<HTMLButtonElement>('thead tr:nth-child(2) button')[2]
  await act(async () => oldDateExpert.click())
  expect(titles()).toEqual(['Work D', 'Work B', 'Work C', 'Work A'])
  await clickHeading('Title')
  expect(titles()).toEqual(['Work A', 'Work B', 'Work C', 'Work D'])
  expect(historyTable().querySelector('button[title="Sort by Title"]')?.closest('th')?.getAttribute('aria-sort')).toBe('ascending')
  await clickHeading('Title')
  expect(titles()).toEqual(['Work D', 'Work C', 'Work B', 'Work A'])
})

it('hides fair market value columns in the screen, print and Excel export', async () => {
  const experts = [{ id: 'blondeau', company_name: 'Blondeau & Cie', first_name: null, last_name: null }]
  const valuations = [{
    id: 'v', artwork_id: 'work-b', expert_contact_id: 'blondeau',
    valuation_date: '2026-01-01', amount: 100, currency: 'EUR',
  }]
  const insuredArtworks = artworks.map((artwork, index) => ({
    ...artwork,
    insurance_value: index === 0 ? 500 : null,
    insurance_currency: index === 0 ? 'CHF' : null,
  }))
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ artworks: insuredArtworks, contacts: experts, valuations }))
  mocks.buildExport.mockReset().mockResolvedValue({ xlsx: { writeBuffer: async () => new Uint8Array([1]) } })
  vi.stubGlobal('URL', Object.assign(class extends URL {}, {
    createObjectURL: vi.fn().mockReturnValue('blob:export'),
    revokeObjectURL: vi.fn(),
  }))
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  try {
    await act(async () => root.render(<HistoryPage />))
    const checkbox = Array.from(container.querySelectorAll('label'))
      .find(label => label.textContent?.trim() === 'Show Fair Market Value')!.querySelector('input')!
    expect(checkbox.checked).toBe(true)
    expect(historyTable().textContent).toContain('EUR 100')
    const insurance = Array.from(container.querySelectorAll('label'))
      .find(label => label.textContent?.trim() === 'Show insurance value')!.querySelector('input')!
    await act(async () => insurance.click())
    const sortValuation = Array.from(historyTable().querySelectorAll<HTMLButtonElement>('thead button'))
      .find(button => button.title === `Sort by Blondeau & Cie, ${formatDisplayDate('2026-01-01')}`)!
    await act(async () => sortValuation.click())
    expect(historyTable().querySelector('tbody tr')?.children[3].textContent).toContain('Work B')
    await act(async () => checkbox.click())
    expect(historyTable().querySelector('tbody tr')?.children[3].textContent).toContain('Work A')
    for (const table of container.querySelectorAll('table.valuations-history-table')) {
      expect(table.querySelector('thead')?.textContent).not.toContain('Blondeau & Cie')
      expect(table.querySelector('tbody')?.textContent).not.toContain('EUR 100')
      expect(table.querySelector('tbody')?.textContent).toContain('CHF 500')
    }
    await act(async () => Array.from(container.querySelectorAll('button'))
      .find(button => button.textContent === 'Export to Excel')!.click())
    const exported = mocks.buildExport.mock.calls.at(-1)![0]
    expect(exported.columns).toEqual([])
    expect(exported.totals).toEqual([])
    expect(exported.showInsurance).toBe(true)
    expect(exported.rows.every((row: { valuations: unknown[] }) => row.valuations.length === 0)).toBe(true)
    await act(async () => checkbox.click())
    expect(historyTable().textContent).toContain('EUR 100')
  } finally {
    click.mockRestore()
  }
})

it('shows zero and missing fair market valuations as reference without changing totals', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({
    artworks: artworks.map((artwork, index) => ({
      ...artwork,
      insurance_value: index === 0 ? 0 : null,
      insurance_currency: index === 0 ? 'CHF' : null,
    })),
    contacts: [{ id: 'expert', company_name: 'Expert', first_name: null, last_name: null }],
    valuations: [{ id: 'zero', artwork_id: 'work-a', expert_contact_id: 'expert', valuation_date: '2026-01-01', amount: 0, currency: 'EUR' }],
  }))
  await act(async () => root.render(<HistoryPage />))
  const insurance = Array.from(container.querySelectorAll('label'))
    .find(label => label.textContent?.trim() === 'Show insurance value')!.querySelector('input')!
  await act(async () => insurance.click())
  for (const table of container.querySelectorAll('table.valuations-history-table')) {
    expect(table.querySelector('thead')?.textContent).toContain('Fair market value - Expert')
    const rows = table.querySelectorAll('tbody tr')
    expect(rows[0].textContent?.match(/For reference/g)).toHaveLength(2)
    expect(rows[1].textContent?.match(/For reference/g)).toHaveLength(1)
    expect(table.querySelector('tfoot')?.textContent).toContain('EUR 0')
    expect(table.querySelector('tfoot')?.textContent).toContain('CHF 0')
  }
})

it('displays valuation and insurance amounts and totals without decimal places', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({
    artworks: [{ ...artworks[0], insurance_value: 250.75, insurance_currency: 'CHF' }],
    contacts: [{ id: 'expert', company_name: 'Expert', first_name: null, last_name: null }],
    valuations: [{ id: 'v', artwork_id: 'work-a', expert_contact_id: 'expert', valuation_date: '2026-01-01', amount: 1234.55, currency: 'EUR' }],
  }))
  await act(async () => root.render(<HistoryPage />))
  const insurance = Array.from(container.querySelectorAll('label'))
    .find(label => label.textContent?.trim() === 'Show insurance value')!.querySelector('input')!
  await act(async () => insurance.click())
  for (const table of container.querySelectorAll('table.valuations-history-table')) {
    const body = table.querySelector('tbody')!.textContent!
    const footer = table.querySelector('tfoot')!.textContent!
    expect(body).toContain(`EUR ${new Intl.NumberFormat('fr-CH').format(1235)}`)
    expect(body).toContain('CHF 251')
    expect(footer).toContain(`EUR ${new Intl.NumberFormat('fr-CH').format(1235)}`)
    expect(footer).toContain('CHF 251')
  }
})

it('prepares an editable report using the selected buyer and latest visible valuation date', async () => {
  const expert = { id: 'expert', company_name: 'Expert', first_name: null, last_name: null }
  const valuations = [
    { id: 'one', artwork_id: 'work-b', expert_contact_id: 'expert', valuation_date: '2026-10-16', amount: 100, currency: 'EUR' },
    { id: 'two', artwork_id: 'work-c', expert_contact_id: 'expert', valuation_date: '2026-10-16', amount: 50, currency: 'EUR' },
  ]
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({
    artworks: artworks.map(artwork => ({ ...artwork, insurance_value: 200, insurance_currency: 'CHF' })),
    contacts: [expert], valuations,
    insuranceValues: [{ artwork_id: 'work-b', insurance_date: '2026-11-20' }],
  }))
  mocks.buildExport.mockReset().mockResolvedValue({ xlsx: { writeBuffer: async () => new Uint8Array([1]) } })
  vi.stubGlobal('URL', Object.assign(class extends URL {}, {
    createObjectURL: vi.fn().mockReturnValue('blob:export'),
    revokeObjectURL: vi.fn(),
  }))
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  try {
    await act(async () => root.render(<HistoryPage />))
    await select('Buyer', 'buyer-b')
    const reportSubtitle = Array.from(container.querySelectorAll('label'))
      .find(label => label.textContent?.trim() === 'Report subtitle')!.querySelector('input')!
    const reportText = container.querySelector<HTMLTextAreaElement>('textarea')!
    expect(reportSubtitle.value).toBe('Fair market value on 16 October 2026')
    expect(reportText.value).toContain('montant total de EUR 150')
    expect(reportText.value).toContain('[date]')
    expect(reportText.value).toContain('[lieu]')
    expect(reportText.value).toContain('[signature]')
    const insurance = Array.from(container.querySelectorAll('label'))
      .find(label => label.textContent?.trim() === 'Show insurance value')!.querySelector('input')!
    await act(async () => insurance.click())
    expect(reportSubtitle.value).toBe('Fair market value and insurance value on 20 November 2026')
    expect(reportText.value).toContain('[montant total]')
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(reportSubtitle, 'Custom subtitle')
      reportSubtitle.dispatchEvent(new Event('input', { bubbles: true }))
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(reportText, 'Custom first line\nSecond line')
      reportText.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => insurance.click())
    expect(reportSubtitle.value).toBe('Custom subtitle')
    expect(reportText.value).toBe('Custom first line\nSecond line')
    expect(container.textContent).toContain('The calculated total has changed.')
    const printPages = container.querySelectorAll('.valuations-history-print-page')
    expect(printPages[printPages.length - 1].textContent).toContain('Custom first line')
    expect(printPages[printPages.length - 1].textContent).toContain('Second line')
    await act(async () => Array.from(container.querySelectorAll('button'))
      .find(button => button.textContent === 'Export to Excel')!.click())
    expect(mocks.buildExport.mock.calls.at(-1)![0]).toMatchObject({
      title: 'Other buyer', subtitle: 'Custom subtitle', reportText: 'Custom first line\nSecond line',
    })
    await act(async () => Array.from(container.querySelectorAll('button'))
      .find(button => button.textContent === 'Reset subtitle')!.click())
    expect(reportSubtitle.value).toBe('Fair market value on 16 October 2026')
  } finally {
    click.mockRestore()
  }
})

it('does not combine incomplete, multi-currency or separate estimates into a report total', async () => {
  const expert = { id: 'expert', company_name: 'Expert', first_name: null, last_name: null }
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({
    artworks: artworks.map((artwork, index) => ({
      ...artwork,
      insurance_value: index === 0 ? 300 : index === 1 ? 400 : null,
      insurance_currency: index < 2 ? 'CHF' : null,
    })),
    contacts: [expert],
    valuations: [
      { id: 'a', artwork_id: 'work-a', expert_contact_id: 'expert', valuation_date: '2026-10-16', amount: 10, currency: 'EUR' },
      { id: 'b', artwork_id: 'work-b', expert_contact_id: 'expert', valuation_date: '2026-10-16', amount: 20, currency: 'CHF' },
      { id: 'c', artwork_id: 'work-c', expert_contact_id: 'expert', valuation_date: '2026-10-16', amount: 30, currency: 'EUR' },
      { id: 'old', artwork_id: 'work-a', expert_contact_id: 'expert', valuation_date: '2025-01-01', amount: 5, currency: 'EUR' },
    ],
    insuranceValues: [
      { artwork_id: 'work-a', insurance_date: '2026-09-10' },
      { artwork_id: 'work-b', insurance_date: '2026-11-20' },
    ],
  }))
  await act(async () => root.render(<HistoryPage />))
  const text = container.querySelector<HTMLTextAreaElement>('textarea')!
  const subtitle = Array.from(container.querySelectorAll('label'))
    .find(label => label.textContent?.trim() === 'Report subtitle')!.querySelector('input')!
  expect(text.value).toContain('[montant total]')
  await select('Buyer', 'buyer-a')
  expect(text.value).toContain('[montant total]')
  await setAllValuations(false)
  expect(text.value).toContain('montant total de EUR 10')
  await select('Buyer', 'buyer-b')
  expect(text.value).toContain('[montant total]')
  const market = Array.from(container.querySelectorAll('label'))
    .find(label => label.textContent?.trim() === 'Show Fair Market Value')!.querySelector('input')!
  const insurance = Array.from(container.querySelectorAll('label'))
    .find(label => label.textContent?.trim() === 'Show insurance value')!.querySelector('input')!
  await act(async () => { market.click(); insurance.click() })
  expect(subtitle.value).toBe('Insurance value on 20 November 2026')
  expect(text.value).toContain('[montant total]')
  await select('Buyer', 'buyer-a')
  expect(subtitle.value).toBe('Insurance value on 10 September 2026')
  expect(text.value).toContain('montant total de CHF 300')
})

it('exports the filtered artworks, visible valuations and corresponding totals', async () => {
  const experts = [{ id: 'blondeau', company_name: 'Blondeau & Cie', first_name: null, last_name: null }]
  const valuations = [
    { id: 'a', artwork_id: 'work-a', expert_contact_id: 'blondeau', valuation_date: '2026-01-01', amount: 10, currency: 'EUR' },
    { id: 'b1', artwork_id: 'work-b', expert_contact_id: 'blondeau', valuation_date: '2025-01-01', amount: 20, currency: 'EUR' },
    { id: 'b2', artwork_id: 'work-b', expert_contact_id: 'blondeau', valuation_date: '2026-01-01', amount: 30, currency: 'EUR' },
  ]
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ artworks, contacts: experts, valuations }))
  mocks.buildExport.mockResolvedValue({ xlsx: { writeBuffer: async () => new Uint8Array([1, 2]) } })
  const objectUrl = vi.fn().mockReturnValue('blob:export')
  vi.stubGlobal('URL', Object.assign(class extends URL {}, {
    createObjectURL: objectUrl,
    revokeObjectURL: vi.fn(),
  }))
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  await act(async () => root.render(<HistoryPage />))
  await select('Buyer', 'buyer-b')
  await setAllValuations(false)
  await act(async () => {
    Array.from(container.querySelectorAll('button'))
      .find(button => button.textContent === 'Export to Excel')!.click()
  })
  await vi.waitFor(() => expect(click).toHaveBeenCalledOnce())
  const exported = mocks.buildExport.mock.calls.at(-1)![0]
  expect(exported.columns).toEqual([{ date: '2026-01-01', expert: 'Blondeau & Cie' }])
  expect(exported.rows.map((row: { description: string }) => row.description)).toEqual(['Work B', 'Work C'])
  expect(exported.rows[0].valuations[0].id).toBe('b2')
  expect(exported.totals).toEqual([[['EUR', 30]]])
  expect(exported.acquisitionTotal).toBe(50)
  expect(objectUrl).toHaveBeenCalledOnce()
  expect(container.querySelector('[role="status"]')?.textContent)
    .toBe('Excel file prepared. Your download has been requested.')
  click.mockRestore()
})

it('shows export progress and clears the success message if the next export fails', async () => {
  let completeExport!: (value: { xlsx: { writeBuffer: () => Promise<Uint8Array> } }) => void
  mocks.buildExport.mockReset()
    .mockReturnValueOnce(new Promise(resolve => { completeExport = resolve }))
    .mockRejectedValueOnce(new Error('Export failed'))
  vi.stubGlobal('URL', Object.assign(class extends URL {}, {
    createObjectURL: vi.fn().mockReturnValue('blob:export'),
    revokeObjectURL: vi.fn(),
  }))
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    await act(async () => root.render(<HistoryPage />))
    const exportButton = Array.from(container.querySelectorAll('button'))
      .find(button => button.textContent === 'Export to Excel')!
    await act(async () => exportButton.click())
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Preparing Excel export...')
    await act(async () => completeExport({ xlsx: { writeBuffer: async () => new Uint8Array([1, 2]) } }))
    expect(container.querySelector('[role="status"]')?.textContent)
      .toBe('Excel file prepared. Your download has been requested.')
    await act(async () => exportButton.click())
    expect(container.querySelector('[role="status"]')).toBeNull()
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Export failed')
  } finally {
    click.mockRestore()
    log.mockRestore()
  }
})

it('can hide acquisition costs and distinguishes missing costs from zero', async () => {
  const costArtworks = [
    { ...artworks[0], cost_amount: null, purchase_cost: 0 },
    { ...artworks[1], cost_amount: 100, commission_blondeau: 10, purchase_cost: 5, fx_rate_to_eur: 2 },
    { ...artworks[2], cost_amount: 0 },
  ]
  const valuations = [
    { id: 'v1', artwork_id: 'work-a', expert_contact_id: 'expert', valuation_date: '2026-10-16', amount: 100, currency: 'EUR' },
  ]
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ artworks: costArtworks, contacts, valuations }))
  await act(async () => root.render(<HistoryPage />))
  await select('Expert 1', 'expert')
  const rows = () => Array.from(historyTable().querySelectorAll('tbody tr'))
  expect(rows().map(row => row.children[5].textContent)).toEqual(['—', 'EUR 225', 'EUR 0'])
  expect(historyTable().querySelector('tfoot tr')?.children[1].textContent).toBe('Incomplete (missing cost or rate)')
  expect(container.querySelector('.valuations-history-print-page tfoot tr')?.children[1].textContent)
    .toBe('Incomplete (missing cost or rate)')
  await select('Buyer', 'buyer-b')
  expect(historyTable().querySelector('tfoot tr')?.children[1].textContent).toBe('EUR 225')
  expect(container.querySelector('.valuations-history-print-page tfoot tr')?.children[1].textContent).toBe('EUR 225')
  await select('Buyer', '')
  const checkbox = Array.from(container.querySelectorAll('label'))
    .find(element => element.textContent?.trim() === 'Show acquisition cost')!.querySelector('input')!
  expect(checkbox.checked).toBe(true)
  await act(async () => checkbox.click())
  expect(historyTable().querySelector('thead')?.textContent).not.toContain('Acquisition cost')
  expect(rows()[0].children).toHaveLength(6)
  expect(historyTable().querySelector('tfoot td')?.getAttribute('colspan')).toBe('5')
  expect(historyTable().querySelector('tfoot')?.textContent).toContain('EUR 100')
  await act(async () => checkbox.click())
  expect(historyTable().querySelector('thead')?.textContent).toContain('Acquisition cost')
  expect(historyTable().querySelector('tfoot td')?.getAttribute('colspan')).toBe('5')
})

it('toggles the acquisition date, location and insurance columns', async () => {
  const insuredArtworks = [
    { ...artworks[0], date_acquisition: '2026-01-02', insurance_value: 500, insurance_currency: 'CHF', has_ongoing_transport: true, location_contact_name: 'Geneva Freeport' },
    { ...artworks[1], insurance_value: 100, insurance_currency: 'CHF' },
    { ...artworks[2], insurance_value: null, insurance_currency: null },
  ]
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ artworks: insuredArtworks, contacts, valuations: [] }))
  await act(async () => root.render(<HistoryPage />))
  const toggle = async (label: string) => {
    const control = Array.from(container.querySelectorAll('label'))
      .find(element => element.textContent?.trim() === label)?.querySelector('input')
    if (!control) throw new Error(`Missing ${label} checkbox`)
    await act(async () => control.click())
  }
  expect(historyTable().querySelector('thead')?.textContent).toContain('Acquisition date')
  expect(historyTable().querySelector('thead')?.textContent).toContain('Location')
  expect(historyTable().querySelector('tbody tr')?.children[4].textContent).toContain('Geneva Freeport')
  expect(historyTable().querySelector('thead')?.textContent).not.toContain('Insurance value')
  await toggle('Show location')
  expect(historyTable().querySelector('thead')?.textContent).not.toContain('Location')
  await toggle('Show acquisition date')
  expect(historyTable().querySelector('thead')?.textContent).not.toContain('Acquisition date')
  expect(historyTable().querySelector('tbody tr')?.children).toHaveLength(4)
  expect(historyTable().querySelector('tfoot td')?.getAttribute('colspan')).toBe('3')
  await toggle('Show insurance value')
  expect(historyTable().querySelector('thead')?.textContent).toContain('Insurance value')
  const bodyRows = Array.from(historyTable().querySelectorAll('tbody tr'))
  expect(bodyRows.map(row => row.lastElementChild?.textContent)).toEqual(['CHF 500', 'CHF 100', '—'])
  expect(historyTable().querySelector('tfoot tr')?.lastElementChild?.textContent).toBe('CHF 600')
  expect(container.querySelector('.valuations-history-print-page thead')?.textContent).toContain('Insurance value')
})

it('shows the acquisition total even when no valuation is selected', async () => {
  await act(async () => root.render(<HistoryPage />))
  const footer = historyTable().querySelector('tfoot tr')!
  expect(footer.children[1].textContent).toBe('EUR 60')
  await select('Buyer', 'buyer-a')
  expect(historyTable().querySelector('tfoot tr')?.children[1].textContent).toBe('EUR 10')
})

it('marks the acquisition total incomplete when an exchange rate is missing', async () => {
  const costArtworks = [{ ...artworks[0], cost_amount: 100, fx_rate_to_eur: null }]
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ artworks: costArtworks, contacts, valuations: [] }))
  await act(async () => root.render(<HistoryPage />))
  expect(historyTable().querySelector('tfoot tr')?.children[1].textContent).toBe('Incomplete (missing cost or rate)')
})

describe.each([['entry', EntryPage], ['history', HistoryPage]])('%s expert defaults', (_name, Page) => {
  it('defaults to Blondeau only and preserves an explicit empty first expert', async () => {
    const experts = [
      { id: 'paul', company_name: 'Paul Coulon', first_name: null, last_name: null },
      { id: 'blondeau', company_name: 'Blondeau & Cie', first_name: null, last_name: null },
    ]
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ artworks, contacts: experts, valuations: [] }))
    await act(async () => root.render(<Page />))
    const expertSelect = (label: string) => Array.from(container.querySelectorAll('label'))
      .find(element => element.firstChild?.textContent === label)!.querySelector('select')!
    expect(expertSelect('Expert 1').value).toBe('blondeau')
    expect(expertSelect('Expert 2 (optional)').value).toBe('')
    await select('Expert 1', '')
    expect(expertSelect('Expert 1').value).toBe('')
    await select('Expert 2 (optional)', 'blondeau')
    expect(expertSelect('Expert 2 (optional)').value).toBe('blondeau')
  })

  it('does not silently select a different expert if Blondeau is absent', async () => {
    await act(async () => root.render(<Page />))
    const first = Array.from(container.querySelectorAll('label'))
      .find(element => element.firstChild?.textContent === 'Expert 1')!.querySelector('select')!
    expect(first.value).toBe('')
  })
})

describe.each([['entry', EntryPage], ['history', HistoryPage]])('%s historical second expert', (_name, Page) => {
  const experts = [
    { id: 'blondeau', company_name: 'Blondeau & Cie', first_name: null, last_name: null },
    { id: 'paul', company_name: 'Paul Coulon', first_name: null, last_name: null },
    { id: 'other', company_name: 'Other expert', first_name: null, last_name: null },
  ]
  const valuations = [
    { id: 'a', artwork_id: 'work-a', expert_contact_id: 'paul', valuation_date: '2024-01-01', created_at: '2024-01-01T10:00:00Z' },
    { id: 'b-paul', artwork_id: 'work-b', expert_contact_id: 'paul', valuation_date: '2025-01-01', created_at: '2025-01-01T09:00:00Z' },
    { id: 'b-other', artwork_id: 'work-b', expert_contact_id: 'other', valuation_date: '2025-01-01', created_at: '2025-01-01T10:00:00Z' },
    { id: 'c', artwork_id: 'work-c', expert_contact_id: 'paul', valuation_date: '2026-01-01', created_at: '2026-01-01T10:00:00Z' },
    { id: 'first', artwork_id: 'work-a', expert_contact_id: 'blondeau', valuation_date: '2029-01-01' },
    { id: 'unknown', artwork_id: 'work-a', expert_contact_id: 'unknown', valuation_date: '2030-01-01' },
    { id: 'outside', artwork_id: 'missing', expert_contact_id: 'other', valuation_date: '2031-01-01' },
  ].map(valuation => ({ ...valuation, amount: 100, currency: 'EUR', notes: null }))

  function expert(label: string) {
    return Array.from(container.querySelectorAll('label'))
      .find(element => element.firstChild?.textContent === label)!.querySelector('select')!
  }

  it('selects the most recent other expert for the selected client and buyer', async () => {
    mocks.setClient.mockImplementation(id => { mocks.clientId = id })
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ artworks, contacts: experts, valuations }))
    await act(async () => root.render(<Page />))
    expect(expert('Expert 1').value).toBe('blondeau')
    expect(expert('Expert 2 (optional)').value).toBe('paul')
    expect(container.textContent).toContain('Selected from the latest valuation')

    await select('Buyer', 'buyer-b')
    expect(expert('Expert 2 (optional)').value).toBe('paul')
    await select('Client', 'client')
    await act(async () => root.render(<Page />))
    expect(expert('Expert 2 (optional)').value).toBe('other')
    await select('Buyer', 'buyer-a')
    expect(expert('Expert 2 (optional)').value).toBe('paul')

    await select('Expert 2 (optional)', '')
    await select('Buyer', 'buyer-b')
    expect(expert('Expert 2 (optional)').value).toBe('')
    await select('Expert 2 (optional)', 'paul')
    await select('Buyer', 'buyer-a')
    expect(expert('Expert 2 (optional)').value).toBe('paul')
  })

  it('recomputes the automatic second expert when the first is changed to the suggested expert', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ artworks, contacts: experts, valuations }))
    await act(async () => root.render(<Page />))
    const paulOption = Array.from(expert('Expert 1').options).find(option => option.value === 'paul')!
    expect(paulOption.disabled).toBe(false)
    await select('Expert 1', 'paul')
    expect(expert('Expert 1').value).toBe('paul')
    expect(expert('Expert 2 (optional)').value).toBe('blondeau')
  })
})

it('saves a value under the automatically selected second expert', async () => {
  const experts = [
    { id: 'blondeau', company_name: 'Blondeau & Cie', first_name: null, last_name: null },
    { id: 'paul', company_name: 'Paul Coulon', first_name: null, last_name: null },
  ]
  const valuations = [{
    id: 'previous', artwork_id: 'work-a', expert_contact_id: 'paul',
    valuation_date: '2020-01-01', amount: 100, currency: 'EUR', notes: '',
  }]
  const fetchMock = vi.mocked(fetch)
  fetchMock.mockResolvedValueOnce(Response.json({ artworks, contacts: experts, valuations }))
    .mockResolvedValueOnce(Response.json({ valuations: [] }))
  await act(async () => root.render(<EntryPage />))
  const row = container.querySelector('tbody tr')!
  const input = row.querySelectorAll<HTMLInputElement>('input[inputmode="decimal"]')[1]
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '250')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const button = Array.from(container.querySelectorAll('button'))
    .find(element => element.textContent === 'Save valuations')!
  await act(async () => button.click())
  const request = JSON.parse(String(fetchMock.mock.calls[1][1]?.body))
  expect(request.valuations).toMatchObject([{ artworkId: 'work-a', expertContactId: 'paul', amount: 250 }])
})

it('displays the artwork description in the requested order and omits missing fields', async () => {
  const described = [
    { ...artworks[0], title: 'Hurlou', year_execution: 1957, medium: 'Bronze', signature: 'Monogrammé',
      height_cm: 96, width_cm: 45, depth_cm: 47, edition: 'Edition N° 2/3', notes: null },
    { ...artworks[1], title: 'Composition', year_execution: 1955, medium: 'Huile sur toile', signature: null,
      height_cm: 130, width_cm: 96, depth_cm: null, edition: null, notes: 'circa 1955\nCatalogue reference' },
    { ...artworks[2], title: 'Partial', year_execution: 1970, medium: null, signature: null,
      height_cm: 0, width_cm: 80, depth_cm: null, edition: null, notes: 'circa 1955' },
  ]
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ artworks: described, contacts, valuations: [] }))
  await act(async () => root.render(<HistoryPage />))
  const description = (title: string) => Array.from(historyTable().querySelectorAll('tbody tr'))
    .find(row => row.textContent?.includes(title))!.children[3]
  expect(Array.from(description('Hurlou').children, line => line.textContent))
    .toEqual(['Hurlou, 1957', 'Bronze', 'Monogrammé', '96 x 45 x 47 cm', 'Edition N° 2/3'])
  expect(Array.from(description('Composition').children, line => line.textContent))
    .toEqual(['Composition, circa 1955', 'Huile sur toile', '130 x 96 cm'])
  expect(Array.from(description('Partial').children, line => line.textContent))
    .toEqual(['Partial, 1970', '80 cm'])
})
