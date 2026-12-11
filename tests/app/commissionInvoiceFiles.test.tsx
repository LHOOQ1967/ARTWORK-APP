// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ExcelJS from 'exceljs'
import * as XLSX from 'xlsx-js-style'
import CommissionInvoiceFileInput from '@/components/CommissionInvoiceFileInput'
import CommissionsPage from '@/app/(protected)/commissions/page'

const mocks = vi.hoisted(() => ({ fetchWithAuth: vi.fn(), matchesClient: vi.fn(() => true), writeFile: vi.fn() }))
vi.mock('@/lib/fetchWithAuth', () => ({ fetchWithAuth: mocks.fetchWithAuth }))
vi.mock('@/contexts/ClientFilterContext', () => ({
  useClientFilter: () => ({ matchesClient: mocks.matchesClient, isFilterActive: false }),
}))
vi.mock('xlsx-js-style', async importOriginal => {
  const actual = await importOriginal<typeof import('xlsx-js-style') & { default: typeof import('xlsx-js-style') }>()
  return { ...actual.default, ...actual, writeFile: mocks.writeFile }
})

let container: HTMLDivElement
let root: Root

function FileInput({ disabled = false }: { disabled?: boolean }) {
  const [file, setFile] = useState<File>()
  return <CommissionInvoiceFileInput label="Invoice file" file={file} disabled={disabled} onChange={setFile} />
}
function file(name = 'Invoice.pdf', size?: number) {
  const result = new File(['invoice'], name, { type: 'application/pdf' })
  if (size !== undefined) Object.defineProperty(result, 'size', { value: size })
  return result
}
async function selectFiles(files: File[], selector = 'input[type="file"]') {
  const input = container.querySelector<HTMLInputElement>(selector)!
  await act(async () => {
    Object.defineProperty(input, 'files', { configurable: true, value: files })
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
}
async function clickButton(text: string) {
  const button = Array.from(container.querySelectorAll('button')).find(button => button.textContent === text)
  if (!button) throw new Error(`Missing button ${text}`)
  await act(async () => button.click())
}
async function clickRowButton(text: string) {
  const row = container.querySelector<HTMLInputElement>('[aria-label^="Invoice date for"]')?.closest('tr')
  const button = Array.from(row?.querySelectorAll('button') ?? []).filter(button => button.textContent === text).pop()
  if (!button) throw new Error(`Missing ${text} button for the invoice row`)
  await act(async () => button.click())
}
async function date(value: string, selector = 'input[aria-label^="Invoice date for"]') {
  const input = container.querySelector<HTMLInputElement>(selector)!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function dropFiles(files: File[]) {
  const zone = container.querySelector('input[type="file"]')!.parentElement!
  await act(async () => {
    const event = new Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', { value: { files } })
    zone.dispatchEvent(event)
  })
}
const artwork = {
  id: 'art-1', title: 'Artwork', medium: null, year_execution: 2026,
  date_acquisition: '2026-01-01', cost_amount: 10000, cost_currency: 'USD',
  auctions: false, sold_hammer: null, auction_currency: null,
  buyer: {
    id: 'florac',
    company_name: 'Florac',
    first_name: null,
    last_name: null,
    is_client: true,
  },
  proposedBy: null, artist: null,
  artwork_proposals: [{ contact: {
    id: 'recipient-1',
    company_name: 'Recipient',
    first_name: null,
    last_name: null,
  } }],
}
function loadResponse(existingUrl?: string, withCorrection = false) {
  return Response.json({
    artworks: withCorrection ? [artwork, {
      ...artwork, id: 'art-2', title: 'Second artwork',
      date_acquisition: '2026-02-01', cost_amount: 5000000,
    }] : [artwork],
    invoices: existingUrl ? [{
      artwork_id: 'art-1', invoiced_at: withCorrection ? '2026-01-03' : '2026-10-25', invoice_url: existingUrl,
    }] : [],
    correctionInvoices: [], fxRates: [], commissionRates: [], clientCommissionRates: [],
  })
}
function loadScheduleResponse(invoiceUrl?: string, includeThreshold = false) {
  return Response.json({
    schedules: [{
      contact_id: 'recipient-1',
      calendar_year: 2026,
      basis: 'annual',
      currency: 'USD',
      effective_from: '2026-01-01',
      tiers: includeThreshold
        ? [{ threshold: 0, rate: 0.08 }, { threshold: 5_000_000, rate: 0.07 }]
        : [{ threshold: 0, rate: 0.08 }],
    }],
    overrides: [],
    invoices: invoiceUrl ? [{
      artwork_id: 'art-1',
      contact_id: 'recipient-1',
      invoiced_at: '2026-01-02',
      invoice_url: invoiceUrl,
      commission_amount: 800,
      commission_currency: 'USD',
    }] : [],
  })
}
function queueLoad(
  commissionResponse: Response = loadResponse(),
  scheduleResponse: Response = loadScheduleResponse()
) {
  mocks.fetchWithAuth.mockResolvedValueOnce(commissionResponse).mockResolvedValueOnce(scheduleResponse)
}

describe('commission invoice file input', () => {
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
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('writes the requested print margins in the commission export', async () => {
    queueLoad()
    await act(async () => root.render(<CommissionsPage />))
    await clickButton('Export to Excel')
    const workbook = mocks.writeFile.mock.calls[0][0] as XLSX.WorkBook
    const restored = new ExcelJS.Workbook()
    await restored.xlsx.load(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }))
    expect(restored.getWorksheet('Commissions')!.pageSetup.margins).toEqual({
      top: 2 / 2.54, bottom: 1 / 2.54, left: 1.5 / 2.54, right: 1 / 2.54,
      header: 0.5 / 2.54, footer: 0.5 / 2.54,
    })
  })

  it.each([
    ['a network failure', () => Promise.reject(new Error('Network unavailable')), 'Network unavailable'],
    ['an HTML error page', () => Promise.resolve(new Response('<html>Server error</html>', {
      status: 502, headers: { 'Content-Type': 'text/html' },
    })), 'HTTP 502'],
    ['an API error', () => Promise.resolve(Response.json({ error: 'Database unavailable' }, { status: 500 })), 'Database unavailable'],
    ['invalid data', () => Promise.resolve(Response.json({})), 'invalid commission data'],
  ])('stops loading and offers retry after %s', async (_label, response, message) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.fetchWithAuth
      .mockImplementationOnce(response).mockResolvedValueOnce(loadScheduleResponse())
    queueLoad()
    await act(async () => root.render(<CommissionsPage />))
    expect(container.textContent).not.toContain('Loading…')
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(message)
    await clickButton('Retry loading commissions')
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(container.textContent).toContain('Artwork')
    expect(mocks.fetchWithAuth).toHaveBeenCalledTimes(4)
  })

  it('times out even if authentication never resolves, then permits a retry', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.fetchWithAuth.mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce(loadScheduleResponse())
    queueLoad()
    await act(async () => root.render(<CommissionsPage />))
    expect(container.textContent).toContain('Loading…')
    await act(async () => vi.advanceTimersByTimeAsync(30_000))
    expect(container.textContent).not.toContain('Loading…')
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('timed out')
    expect(mocks.fetchWithAuth.mock.calls[0][1].signal.aborted).toBe(true)
    await clickButton('Retry loading commissions')
    expect(container.textContent).toContain('Artwork')
  })

  it('renders a compact single-line Add Invoice button and a single-file picker', async () => {
    await act(async () => root.render(<FileInput />))
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!
    expect(input.multiple).toBe(false)
    expect(input.hidden).toBe(true)
    const button = container.querySelector('button')!
    expect(button.textContent).toBe('Add Invoice')
    expect(button.className).toContain('whitespace-nowrap')
    expect(button.parentElement?.className).toContain('inline-flex')
    const click = vi.spyOn(input, 'click')
    await clickButton('Add Invoice')
    expect(click).toHaveBeenCalledOnce()
  })

  it('replaces the selection instead of appending and allows clearing it', async () => {
    await act(async () => root.render(<FileInput />))
    await selectFiles([file('First.pdf')])
    await selectFiles([file('Second.pdf')])
    expect(container.textContent).toContain('Second.pdf')
    expect(container.textContent).not.toContain('First.pdf')
    const remove = container.querySelector<HTMLButtonElement>('[aria-label="Remove selected file Second.pdf"]')!
    expect(remove.className).toContain('action-delete')
    await act(async () => remove.click())
    expect(container.textContent).not.toContain('Second.pdf')
  })

  it('rejects a multiple-file drop and keeps the previous selection', async () => {
    await act(async () => root.render(<FileInput />))
    await selectFiles([file('Existing.pdf')])
    await dropFiles([file('First.pdf'), file('Second.pdf')])
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('only one')
    expect(container.textContent).toContain('Existing.pdf')
    expect(container.textContent).not.toContain('First.pdf')
  })

  it('accepts a single dropped file', async () => {
    await act(async () => root.render(<FileInput />))
    await dropFiles([file('Dropped.pdf')])
    expect(container.textContent).toContain('Dropped.pdf')
  })

  it.each([
    [0, 'This file is empty.'],
    [100 * 1024 * 1024 + 1, 'File too large. Maximum size: 100 MB.'],
  ])('rejects invalid file size %s', async (size, message) => {
    await act(async () => root.render(<FileInput />))
    await selectFiles([file('Invalid.pdf', size)])
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(message)
    expect(container.querySelector('[title="Invalid.pdf"]')).toBeNull()
  })

  it('accepts exactly 100 MB', async () => {
    await act(async () => root.render(<FileInput />))
    await selectFiles([file('Maximum.pdf', 100 * 1024 * 1024)])
    expect(container.textContent).toContain('Maximum.pdf')
    expect(container.querySelector('[role="alert"]')).toBeNull()
  })

  it('blocks selection and drops while saving', async () => {
    await act(async () => root.render(<FileInput disabled />))
    expect(container.querySelector('button')?.disabled).toBe(true)
    expect(container.querySelector('input')?.disabled).toBe(true)
    await dropFiles([file('Ignored.pdf')])
    expect(container.textContent).not.toContain('Ignored.pdf')
  })

  it('saves the invoice date and exactly one selected file together', async () => {
    queueLoad()
    mocks.fetchWithAuth.mockResolvedValueOnce(Response.json({
      recipientInvoice: {
        artwork_id: 'art-1', contact_id: 'recipient-1', invoiced_at: '2026-10-26',
        invoice_url: '/api/documents/file-1/open', commission_amount: 800, commission_currency: 'USD',
      },
    }))
    await act(async () => root.render(<CommissionsPage />))
    await date('2026-10-26')
    await selectFiles([file()])
    expect(mocks.fetchWithAuth).toHaveBeenCalledTimes(2)
    await clickRowButton('Save')
    const [url, options] = mocks.fetchWithAuth.mock.calls[2]
    expect(url).toBe('/api/commissions')
    expect(options.headers).toBeUndefined()
    expect(options.body.getAll('file')).toHaveLength(1)
    expect(options.body.get('file').name).toBe('Invoice.pdf')
    expect(JSON.parse(options.body.get('invoice'))).toEqual({
      kind: 'recipient', artworkId: 'art-1', contactId: 'recipient-1',
      invoicedAt: '2026-10-26', invoiceUrl: '', commissionAmount: 800,
      commissionCurrency: 'USD',
    })
    expect(container.querySelector('a[href="/api/documents/file-1/open"]')).not.toBeNull()
    expect(container.querySelector('[title="Invoice.pdf"]')).toBeNull()
  })

  it('does not allow changing a legacy artwork-level invoice', async () => {
    const existingUrl = 'https://onedrive.example/invoice.pdf'
    queueLoad(loadResponse(existingUrl))
    await act(async () => root.render(<CommissionsPage />))
    const invoiceDate = container.querySelector<HTMLInputElement>('[aria-label^="Invoice date for"]')!
    expect(invoiceDate.disabled).toBe(true)
    expect(container.querySelector(`a[href="${existingUrl}"]`)).not.toBeNull()
  })

  it('shows the recipient invoice link below its date while keeping rate controls off the commissions page', async () => {
    const invoiceUrl = 'https://example.com/artwork-invoice.pdf'
    queueLoad(loadResponse(), loadScheduleResponse(invoiceUrl))
    await act(async () => root.render(<CommissionsPage />))
    const invoiceDate = container.querySelector<HTMLInputElement>('[aria-label^="Invoice date for"]')!
    const link = container.querySelector<HTMLAnchorElement>(`a[href="${invoiceUrl}"]`)!
    const actions = invoiceDate.nextElementSibling!
    expect(link.parentElement).toBe(actions)
    expect(actions.classList.contains('flex')).toBe(true)
    expect(actions.classList.contains('min-w-max')).toBe(true)
    expect(actions.classList.contains('flex-wrap')).toBe(false)
    const fileInput = container.querySelector<HTMLInputElement>('[aria-label^="Invoice file for"]')!
    const fileCell = fileInput.closest('td')!
    const buttons = fileCell.querySelector('.mt-2.flex')!
    expect(buttons.classList.contains('flex')).toBe(true)
    expect(Array.from(buttons.querySelectorAll('button')).map(button => button.textContent))
      .toEqual(['Add Invoice', 'Save'])
    expect(container.querySelector('[aria-label^="Recipient rate override"]')).toBeNull()
    expect(link.closest('td')?.querySelector('button')).toBeNull()
    expect(link.classList.contains('font-bold')).toBe(true)
    expect(link.closest('td')).toBe(invoiceDate.closest('td'))
    expect(link.closest('td')).not.toBe(fileCell)
    expect(link.target).toBe('_blank')
    expect(link.hasAttribute('data-print-exclude')).toBe(true)
  })

  it('preserves the selected file after a failed save so it can be retried', async () => {
    queueLoad()
    mocks.fetchWithAuth.mockResolvedValueOnce(Response.json(
      { error: 'SharePoint upload failed.' }, { status: 502 }
    ))
    await act(async () => root.render(<CommissionsPage />))
    await date('2026-10-26')
    await selectFiles([file()])
    await clickRowButton('Save')
    expect(container.textContent).toContain('SharePoint upload failed.')
    expect(container.querySelector('[title="Invoice.pdf"]')).not.toBeNull()
  })

  it('keeps the reduced 7% amount after saving an earlier uninvoiced purchase', async () => {
    queueLoad(loadResponse(undefined, true), loadScheduleResponse(undefined, true))
    mocks.fetchWithAuth.mockResolvedValueOnce(Response.json({
      recipientInvoice: {
        artwork_id: 'art-1', contact_id: 'recipient-1', invoiced_at: '2026-10-26',
        invoice_url: null, commission_amount: 700, commission_currency: 'USD',
      },
    }))
    await act(async () => root.render(<CommissionsPage />))
    const selector = '[aria-label^="Invoice date for"]'
    await date('2026-10-26', selector)
    const invoiceDate = container.querySelector<HTMLInputElement>(selector)!
    const row = invoiceDate.closest('tr')!
    const save = Array.from(row.querySelectorAll('button')).filter(button => button.textContent === 'Save').pop()!
    await act(async () => save.click())
    expect(JSON.parse(mocks.fetchWithAuth.mock.calls[2][1].body).commissionAmount).toBeCloseTo(700)
    expect(row.textContent).toContain('7.00 %')
    expect(row.textContent).not.toContain('8.00 %')
    expect(invoiceDate.value).toBe('2026-10-26')
  })

  it('uses the same single-file control for annual corrections', async () => {
    queueLoad(loadResponse('https://example.com/old.pdf', true))
    mocks.fetchWithAuth.mockResolvedValueOnce(Response.json({
        correctionInvoice: {
          calendar_year: 2026, company: 'Florac', invoiced_at: '2026-10-26',
          invoice_url: '/api/documents/correction-1/open',
        },
      }))
    await act(async () => root.render(<CommissionsPage />))
    await date('2026-10-26', '[aria-label="Correction invoice date for Florac"]')
    await selectFiles([file('Correction.pdf')], '[aria-label="Correction invoice file for Florac"]')
    const correctionSection = Array.from(container.querySelectorAll('section'))
      .find(section => section.textContent?.includes('Commission corrections to invoice'))!
    const saveButton = Array.from(correctionSection.querySelectorAll('button'))
      .find(button => button.textContent === 'Save')!
    await act(async () => saveButton.click())
    const form = mocks.fetchWithAuth.mock.calls[2][1].body
    expect(form.getAll('file')).toHaveLength(1)
    expect(JSON.parse(form.get('invoice'))).toEqual({
      kind: 'correction', calendarYear: 2026, company: 'Florac',
      invoicedAt: '2026-10-26', invoiceUrl: '',
      artworkCommissions: [{ artworkId: 'art-1', commissionAmount: 700.0000000000001 }],
    })
    const link = container.querySelector<HTMLAnchorElement>('a[href="/api/documents/correction-1/open"]')!
    const actions = link.parentElement!
    expect(actions.previousElementSibling?.tagName).toBe('LABEL')
    expect(actions.previousElementSibling?.querySelector('input[type="date"]')?.getAttribute('value')).toBe('2026-10-26')
    expect(actions.classList.contains('flex')).toBe(true)
    expect(actions.classList.contains('min-w-max')).toBe(true)
    const buttons = link.nextElementSibling!
    expect(buttons.classList.contains('ml-auto')).toBe(true)
    expect(Array.from(buttons.querySelectorAll('button')).map(button => button.textContent))
      .toEqual(['Add Invoice', 'Save'])
    expect(link.classList.contains('font-bold')).toBe(true)
  })
})
