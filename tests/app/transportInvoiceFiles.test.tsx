// @vitest-environment jsdom
import { act, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TransportsPage from '@/app/(protected)/transports/page'

const mocks = vi.hoisted(() => ({ fetchWithAuth: vi.fn(), realSearchSelect: false }))
vi.mock('@/lib/fetchWithAuth', () => ({ fetchWithAuth: mocks.fetchWithAuth }))
vi.mock('@/contexts/ClientFilterContext', () => ({
  useClientFilter: () => ({ matchesClient: () => true }),
}))
vi.mock('@/components/ui/SearchSelect', async (importOriginal) => {
  const { default: SearchSelect } = await importOriginal<typeof import('@/components/ui/SearchSelect')>()
  return {
    default: (props: ComponentProps<typeof SearchSelect>) => mocks.realSearchSelect ? <SearchSelect {...props} /> : (
      <label className={props.className}><span className={props.labelClassName}>{props.label}</span><select value={props.valueId} onChange={(event) => props.onChangeId(event.target.value)}>
        <option value="all">{props.allLabel ?? 'Select'}</option>
        {props.options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
      </select></label>
    ),
  }
})

const transport = {
  id: 'transport-1', artwork_id: 'artwork-1', instruction_date: null,
  transport_date: null, arrival_date: null, instruction_contact_id: null,
  notes: '', final_invoice_pdf_url: 'https://example.com/old-invoice.pdf',
  has_crate: null, is_framed: null,
  artwork: { title: 'Artwork', artist: null }, image_url: null,
  quotes: [], origin: null, destination: null,
}
const quote = {
  id: 'quote', transport_id: transport.id, carrier_contact_id: null,
  requested_date: null, quote_date: null, amount: null, currency: 'CHF',
  submitted_to_buyer_date: null, accepted_date: null, quote_pdf_url: null,
}
let container: HTMLDivElement
let root: Root
function load(canEdit = true, invoiceUrl = transport.final_invoice_pdf_url) {
  return Response.json({
    transports: [{ ...transport, final_invoice_pdf_url: invoiceUrl }],
    artworks: [], contacts: [], canEdit,
  })
}
async function selectFile() {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!
  await act(async () => {
    Object.defineProperty(input, 'files', {
      configurable: true, value: [new File(['invoice'], 'Transport.pdf', { type: 'application/pdf' })],
    })
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
}
async function save() {
  const button = container.querySelector<HTMLButtonElement>('button[aria-label="Save shipment"]')!
  await act(async () => button.click())
}

describe('transport final invoice upload UI', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.realSearchSelect = false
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

  it('replaces URL entry with a file picker and keeps legacy invoice access', async () => {
    mocks.fetchWithAuth.mockResolvedValueOnce(load())
    await act(async () => root.render(<TransportsPage />))
    expect(container.querySelector('input[type="url"]')).toBeNull()
    expect(container.textContent).toContain('Add Invoice')
    expect(container.querySelector('a[href="https://example.com/old-invoice.pdf"]')?.textContent).toBe('Open final invoice')
  })

  it('shows the artwork heir condition report on the crate and framed artwork line', async () => {
    const reportUrl = 'https://example.com/heir-report.pdf'
    mocks.fetchWithAuth.mockResolvedValueOnce(Response.json({
      transports: [
        { ...transport, artwork: { ...transport.artwork, rapport_heritier: true },
          heir_condition_report_url: reportUrl },
        { ...transport, id: 'transport-2', artwork_id: 'artwork-2', artwork: { ...transport.artwork, rapport_heritier: false } },
      ],
      artworks: [], contacts: [], canEdit: false,
    }))
    await act(async () => root.render(<TransportsPage />))
    const cards = Array.from(container.querySelectorAll('section.rounded'))
    const rows = cards.map(card => card.querySelector('input[aria-label="Crate"]')!
      .closest('label')!.parentElement!.parentElement!)
    const checkbox = (row: Element) => row.querySelector<HTMLInputElement>('input[aria-label="Condition Report Héritier"]')!
    expect(rows[0].textContent).toContain('Condition Report Héritier')
    expect(checkbox(rows[0]).checked).toBe(true)
    expect(rows[0].querySelector('a')?.getAttribute('href')).toBe(reportUrl)
    expect(checkbox(rows[1]).checked).toBe(false)
    expect(checkbox(rows[1]).getAttribute('aria-checked')).toBe('false')
    expect(rows[1].querySelector('a')).toBeNull()
    expect(checkbox(rows[0]).disabled).toBe(true)
  })

  it('lets editors set the shipment heir condition report and saves it', async () => {
    mocks.fetchWithAuth.mockResolvedValueOnce(Response.json({
      transports: [{ ...transport, heir_condition_report: null, artwork: { ...transport.artwork, rapport_heritier: true } }],
      artworks: [], contacts: [], canEdit: true,
    })).mockResolvedValueOnce(Response.json({ ok: true })).mockResolvedValueOnce(load())
    await act(async () => root.render(<TransportsPage />))
    const heir = container.querySelector<HTMLInputElement>('input[aria-label="Condition Report Héritier"]')!
    expect(heir.checked).toBe(true)
    await act(async () => heir.click())
    expect(heir.getAttribute('aria-checked')).toBe('false')
    await save()
    expect(JSON.parse(mocks.fetchWithAuth.mock.calls[1][1].body)).toMatchObject({ heir_condition_report: false })
  })

  it('saves a file with the transport fields as multipart and shows the new document link', async () => {
    const invoiceUrl = '/api/documents/invoice-1/open'
    mocks.fetchWithAuth.mockResolvedValueOnce(load())
      .mockResolvedValueOnce(Response.json({ ok: true }))
      .mockResolvedValueOnce(load(true, invoiceUrl))
    await act(async () => root.render(<TransportsPage />))
    await selectFile()
    await save()
    const [url, options] = mocks.fetchWithAuth.mock.calls[1]
    expect(url).toBe('/api/transports/transport-1')
    expect(options.method).toBe('PATCH')
    expect(options.headers).toBeUndefined()
    expect(options.body).toBeInstanceOf(FormData)
    expect(options.body.get('file').name).toBe('Transport.pdf')
    expect(JSON.parse(options.body.get('transport'))).not.toHaveProperty('final_invoice_pdf_url')
    expect(container.querySelector(`a[href="${invoiceUrl}"]`)).not.toBeNull()
    expect(container.querySelector('[title="Transport.pdf"]')).toBeNull()
  })

  it('keeps the selected invoice after a failed save for retry', async () => {
    mocks.fetchWithAuth.mockResolvedValueOnce(load())
      .mockResolvedValueOnce(Response.json({ error: 'SharePoint upload failed.' }, { status: 502 }))
    await act(async () => root.render(<TransportsPage />))
    await selectFile()
    await save()
    expect(container.textContent).toContain('SharePoint upload failed.')
    expect(container.querySelector('[title="Transport.pdf"]')).not.toBeNull()
    expect(container.querySelector('a[href="https://example.com/old-invoice.pdf"]')).not.toBeNull()
  })

  it('does not clear the existing invoice during a save without a new file', async () => {
    mocks.fetchWithAuth.mockResolvedValueOnce(load())
      .mockResolvedValueOnce(Response.json({ ok: true }))
      .mockResolvedValueOnce(load())
    await act(async () => root.render(<TransportsPage />))
    await save()
    const options = mocks.fetchWithAuth.mock.calls[1][1]
    expect(options.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(JSON.parse(options.body)).not.toHaveProperty('final_invoice_pdf_url')
  })

  it('uses compact searchable contact fields and icon-only shipment and quote actions', async () => {
    mocks.realSearchSelect = true
    const contacts = [
      { id: 'instructions-contact', company_name: 'Instruction contact', first_name: null, last_name: null },
      { id: 'carrier-contact', company_name: 'Carrier contact', first_name: null, last_name: null },
    ]
    const response = (includeQuote = true) => Response.json({
      transports: [{ ...transport, quotes: includeQuote ? [quote] : [] }],
      artworks: [], contacts, canEdit: true,
    })
    mocks.fetchWithAuth.mockResolvedValueOnce(response())
      .mockResolvedValueOnce(Response.json({ ok: true })).mockResolvedValueOnce(response())
      .mockResolvedValueOnce(Response.json({ ok: true })).mockResolvedValueOnce(response())
      .mockResolvedValueOnce(Response.json({ ok: true })).mockResolvedValueOnce(response(false))
    await act(async () => root.render(<TransportsPage />))

    for (const field of [
      { label: 'Instructions given to', date: 'Shipment instructions', width: '!w-60', basis: '!flex-[0_1_240px]', contact: contacts[0] },
      { label: 'Carrier', date: 'Quote requested', width: '!w-[180px]', basis: '!flex-[0_1_180px]', contact: contacts[1] },
    ]) {
      const heading = Array.from(container.querySelectorAll<HTMLDivElement>('div')).find(div => div.textContent === field.label)!
      const wrapper = heading.parentElement!
      const input = wrapper.querySelector('input')!
      const date = Array.from(container.querySelectorAll('label'))
        .find(label => label.textContent?.trim() === field.date)!.querySelector('input')!
      expect(wrapper.classList.contains(field.width)).toBe(true)
      expect(wrapper.classList.contains(field.basis)).toBe(true)
      expect(heading.classList.contains('!font-medium')).toBe(true)
      for (const style of ['h-[38px]', 'rounded', 'border-black', 'py-2']) {
        expect(input.classList.contains(`!${style}`)).toBe(true)
        expect(date.classList.contains(style)).toBe(true)
      }
      const clear = wrapper.querySelector('button')!
      expect(clear.classList.contains('!h-7')).toBe(true)
      expect(clear.classList.contains('!top-1/2')).toBe(true)
      await act(async () => input.focus())
      const option = Array.from(wrapper.querySelectorAll('div'))
        .find(div => div.textContent === field.contact.company_name)!
      await act(async () => option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
      expect(input.value).toBe(field.contact.company_name)
    }

    const actions = container.querySelectorAll<HTMLButtonElement>('button.action-save, button.action-delete')
    expect(actions).toHaveLength(4)
    for (const action of actions) {
      expect(action.textContent).toBe('')
      expect(action.classList.contains('action-icon-only')).toBe(true)
      expect(action.getAttribute('aria-label')).toBeTruthy()
      expect(action.title).toBe(action.getAttribute('aria-label'))
    }
    await save()
    expect(JSON.parse(mocks.fetchWithAuth.mock.calls[1][1].body).instruction_contact_id).toBe(contacts[0].id)
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Save quote"]')!.click())
    expect(mocks.fetchWithAuth.mock.calls[3][0]).toBe('/api/transports/transport-1/quotes/quote')
    expect(JSON.parse(mocks.fetchWithAuth.mock.calls[3][1].body).carrier_contact_id).toBe(contacts[1].id)
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Delete quote"]')!.click())
    expect(mocks.fetchWithAuth.mock.calls[5][1].method).toBe('DELETE')
    expect(container.querySelector('button[aria-label="Save quote"]')).toBeNull()
  })

  it('keeps invoice reading but hides upload and save controls for Viewers', async () => {
    mocks.fetchWithAuth.mockResolvedValueOnce(load(false))
    await act(async () => root.render(<TransportsPage />))
    expect(container.querySelector('input[type="file"]')).toBeNull()
    expect(container.textContent).not.toContain('Add Invoice')
    expect(container.querySelector('a[href="https://example.com/old-invoice.pdf"]')).not.toBeNull()
  })

  it('shows the buyer and sorts transports by status then by acquisition date', async () => {
    const entry = (id: string, title: string, options: {
      arrival_date?: string | null
      artwork?: Record<string, unknown>
    } = {}) => ({
      ...transport, id, artwork_id: `artwork-${id}`, final_invoice_pdf_url: null,
      arrival_date: options.arrival_date ?? null,
      artwork: { title, artist: null, date_acquisition: null, buyer: null, ...(options.artwork ?? {}) },
    })
    mocks.fetchWithAuth.mockResolvedValueOnce(Response.json({
      transports: [
        entry('delivered', 'Delivered work', { arrival_date: '2026-01-01' }),
        entry('old', 'Old pending work', { artwork: { date_acquisition: '2020-01-01' } }),
        entry('recent', 'Recent pending work', {
          artwork: {
            date_acquisition: '2026-01-01',
            buyer: { id: 'buyer', company_name: 'Florac Works', first_name: null, last_name: null },
          },
        }),
      ],
      artworks: [], contacts: [], canEdit: false,
    }))
    await act(async () => root.render(<TransportsPage />))
    const titles = Array.from(container.querySelectorAll('section a.underline'), link => link.textContent)
    expect(titles).toEqual(['Recent pending work', 'Old pending work', 'Delivered work'])
    const recentSection = Array.from(container.querySelectorAll('section'))
      .find(section => section.textContent?.includes('Recent pending work'))!
    expect(recentSection.textContent).toContain('Buyer: Florac Works')
    expect(recentSection.textContent!.indexOf('Buyer:')).toBeLessThan(recentSection.textContent!.indexOf('Recent pending work'))
  })

  it('starts with every status selected and filters shipments by multiple statuses', async () => {
    mocks.fetchWithAuth.mockResolvedValueOnce(Response.json({
      transports: [
        { ...transport, artwork: { title: 'Pending work', artist: null } },
        { ...transport, id: 'delivered', artwork_id: 'other', arrival_date: '2026-01-01', artwork: { title: 'Delivered work', artist: null } },
      ],
      artworks: [], contacts: [], canEdit: false,
    }))
    await act(async () => root.render(<TransportsPage />))
    const statuses = Array.from(container.querySelectorAll<HTMLInputElement>('fieldset input[type=checkbox]'))
    expect(statuses).toHaveLength(6)
    expect(statuses.every(input => input.checked)).toBe(true)
    for (const input of statuses) {
      expect(input.classList.contains('accent-[#006b42]')).toBe(true)
      expect(input.classList.contains('appearance-none')).toBe(false)
      expect(input.classList.contains('w-[21px]')).toBe(false)
    }
    await act(async () => statuses[0].click())
    expect(container.textContent).not.toContain('Pending work')
    expect(container.textContent).toContain('Delivered work')
    await act(async () => statuses[5].click())
    expect(container.textContent).toContain('No shipments.')
  })

  it('places grouping controls beside the artwork and formats locations and controls', async () => {
    const contact = { id: 'one', company_name: 'Storage', first_name: null, last_name: null }
    const address = { address: '1 Main Street', city: 'Geneva' }
    mocks.fetchWithAuth.mockResolvedValueOnce(Response.json({
      transports: [{
        ...transport, artwork: { title: 'Artwork', artist: null, buyer: contact, location: contact, location_address: address },
        destination: contact, destination_address: address,
      }],
      artworks: [], contacts: [], canEdit: true,
    }))
    await act(async () => root.render(<TransportsPage />))
    expect(container.querySelector('a[href="/transports/summary"]')?.textContent).toBe('Shipment summary')
    const card = container.querySelector('a[href="/artworks/print/artwork-1"]')!.closest('section')!
    expect(card.classList.contains('border-4')).toBe(true)
    const artworkBlock = card.querySelector('a[href="/artworks/print/artwork-1"]')!.parentElement!
    expect(artworkBlock.className).toContain('flex-[0_1_18rem]')
    const grouping = Array.from(card.querySelectorAll('label')).find(label => label.textContent?.startsWith('Add an artwork'))!
    expect(grouping.querySelector('option[value="all"]')?.textContent).toBe('Select an artwork')
    expect(grouping.parentElement!.parentElement).toBe(artworkBlock.parentElement)
    expect(grouping.className).toContain('!flex-[0_1_360px]')
    expect(grouping.querySelector('span')!.className).toContain('!font-normal')
    expect(card.textContent).not.toContain('Only undelivered shipments')
    const buyer = Array.from(card.querySelectorAll('p')).find(p => p.textContent?.startsWith('Buyer:'))!
    expect(buyer.querySelector('.font-semibold, .font-bold')).toBeNull()
    const location = Array.from(card.querySelectorAll('p')).find(p => p.textContent?.startsWith('Current location:'))!
    const destination = Array.from(card.querySelectorAll('p')).find(p => p.textContent?.startsWith('Destination:'))!
    expect(location.textContent).toContain('Current location: Storage — 1 Main Street, Geneva')
    expect(location.querySelector('button')).toBeNull()
    expect(destination.textContent).toBe('Destination: Storage — 1 Main Street, Geneva')
    expect(location.querySelector('.font-semibold, .font-bold')).toBeNull()
    expect(destination.classList.contains('font-bold')).toBe(false)
    expect(destination.querySelector('span.font-bold')?.textContent).toBe('Storage — 1 Main Street, Geneva')
    expect(location.querySelector('span.text-gray-600')!.classList.contains('block')).toBe(false)
    expect(location.parentElement).toBe(destination.parentElement)
    expect(location.parentElement!.className).toContain('col-start-2')
    expect(location.parentElement!.parentElement!.className).toContain('grid-cols-[7rem_minmax(0,1fr)]')
    expect(location.parentElement!.className).not.toContain('grid-cols-2')
    const status = container.querySelector('fieldset label')!
    expect(status.className).not.toContain('text-[21px]')
    expect(status.querySelector('input')!.className).toContain('accent-[#006b42]')
    const packingLabels = ['Crate', 'Framed artwork'].map(text =>
      card.querySelector(`input[aria-label="${text}"]`)!.closest('label')!
    )
    for (const label of packingLabels) {
      expect(label.className).toContain('text-[16.8px]')
      expect(label.className).not.toContain('w-40')
      expect(label.parentElement!.parentElement!.className).toContain('ml-32')
    }
    expect(packingLabels[0].parentElement!.parentElement).toBe(packingLabels[1].parentElement!.parentElement)
    expect(packingLabels[0].parentElement!.parentElement!.className).toContain('flex-wrap')
    expect(card.textContent).not.toContain('Crate dimensions')
    expect(card.textContent).not.toContain('Framed artwork dimensions')
    expect(card.querySelector('input[aria-label="Crate dimensions"]')?.parentElement?.className).toContain('text-sm')
    expect(card.querySelector('input[aria-label="Framed artwork dimensions"]')?.parentElement?.className).toContain('text-sm')
    const instructions = Array.from(card.querySelectorAll('label')).find(label => label.textContent?.startsWith('Instructions given to'))!
    expect(instructions.className).toContain('!flex-[0_1_240px]')
    expect(instructions.querySelector('span')!.className).toContain('!font-medium')
    expect(card.textContent).toContain('Shipment instructions')
    expect(card.textContent).toContain('Shipment date')
    expect(card.textContent).not.toContain('Transport instructions')
    expect(card.textContent).not.toContain('Transport date')
    const notes = Array.from(card.querySelectorAll('label')).find(label => label.textContent?.trim() === 'Notes')!
    expect(notes.querySelector('input')!.className).toContain('w-[318px]')
    expect(card.textContent!.indexOf('Crate')).toBeLessThan(card.textContent!.indexOf('Add quote'))
  })

  it('hides empty quote labels but keeps adding quotes available and shows the heading once populated', async () => {
    mocks.fetchWithAuth.mockResolvedValueOnce(load())
      .mockResolvedValueOnce(Response.json({ ok: true }))
      .mockResolvedValueOnce(Response.json({
        transports: [{ ...transport, quotes: [quote] }], artworks: [], contacts: [], canEdit: true,
      }))
    await act(async () => root.render(<TransportsPage />))
    expect(container.querySelector('h3')?.textContent).not.toBe('Quotes')
    expect(container.textContent).not.toContain('No quotes.')
    const add = Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'Add quote')!
    await act(async () => add.click())
    expect(mocks.fetchWithAuth.mock.calls[1][0]).toBe('/api/transports/transport-1/quotes')
    const heading = Array.from(container.querySelectorAll('h3')).find(h => h.textContent === 'Quotes')!
    expect(heading).toBeDefined()
    expect(container.textContent!.indexOf('Crate')).toBeLessThan(container.textContent!.indexOf('Quotes'))
    expect(container.textContent!.indexOf('Framed artwork')).toBeLessThan(container.textContent!.indexOf('Quotes'))
    expect(container.textContent).toContain('Quote requested')
  })

  it.each([
    { current: 'Geneva', destination: 'Paris', fallback: 'London', expected: 'Geneva — Paris' },
    { current: 'Geneva', destination: null, fallback: 'London', expected: 'Geneva — London' },
    { current: null, destination: null, fallback: null, expected: '— — —' },
  ])('shows city information beside Quotes: $expected', async ({ current, destination, fallback, expected }) => {
    mocks.fetchWithAuth.mockResolvedValueOnce(Response.json({
      transports: [{
        ...transport, quotes: [quote],
        artwork: {
          ...transport.artwork, location_address: current ? { city: current } : null,
          artwork_destination_address: fallback ? { city: fallback } : null,
        },
        destination_address: destination ? { city: destination } : null,
      }],
      artworks: [], contacts: [], canEdit: false,
    }))
    await act(async () => root.render(<TransportsPage />))
    const heading = container.querySelector('h3')!
    expect(heading.textContent).toBe('Quotes')
    expect(heading.classList.contains('font-semibold')).toBe(true)
    expect(heading.classList.contains('w-32')).toBe(false)
    expect(heading.parentElement!.classList.contains('gap-x-1')).toBe(true)
    expect(heading.nextElementSibling?.textContent?.trim()).toBe(expected)
    expect(heading.nextElementSibling?.classList.contains('font-normal')).toBe(true)
  })

  it('lists distinct current and destination cities for consolidated artworks', async () => {
    mocks.fetchWithAuth.mockResolvedValueOnce(Response.json({
      transports: [
        {
          ...transport, id: 'primary', artwork_id: 'a', quotes: [{ ...quote, transport_id: 'primary' }],
          artwork: { ...transport.artwork, location_address: { city: 'Geneva' } },
          destination_address: { city: 'Paris' },
        },
        {
          ...transport, id: 'member-b', artwork_id: 'b', group_leader_id: 'primary',
          artwork: {
            ...transport.artwork, location_address: { city: 'Lausanne' },
            artwork_destination_address: { city: 'London' },
          },
        },
        {
          ...transport, id: 'member-c', artwork_id: 'c', group_leader_id: 'primary',
          artwork: { ...transport.artwork, location_address: { city: 'Geneva' } },
          destination_address: { city: 'Paris' },
        },
      ],
      artworks: [], contacts: [], canEdit: false,
    }))
    await act(async () => root.render(<TransportsPage />))
    expect(container.querySelector('h3')!.nextElementSibling?.textContent?.trim())
      .toBe('Geneva, Lausanne — Paris, London')
  })

  it.each([null, '2026-01-01'])('does not show location history for a shipment with arrival date %s', async (arrivalDate) => {
    mocks.fetchWithAuth.mockResolvedValueOnce(Response.json({
      transports: [{ ...transport, arrival_date: arrivalDate }],
      artworks: [], contacts: [], canEdit: true,
    }))
    await act(async () => root.render(<TransportsPage />))
    expect(container.textContent).not.toContain('Location history')
    expect(container.querySelector('button[aria-label="Delete this history entry"]')).toBeNull()
    expect(mocks.fetchWithAuth).toHaveBeenCalledTimes(1)
  })

  it('saves packing details for the artwork', async () => {
    mocks.fetchWithAuth.mockResolvedValueOnce(load())
      .mockResolvedValueOnce(Response.json({ ok: true }))
      .mockResolvedValueOnce(load())
    await act(async () => root.render(<TransportsPage />))
    const crate = container.querySelector<HTMLInputElement>('input[aria-label="Crate"]')!
    const framed = container.querySelector<HTMLInputElement>('input[aria-label="Framed artwork"]')!
    const dimensions = container.querySelector<HTMLInputElement>('input[aria-label="Crate dimensions"]')!
    await act(async () => {
      crate.click()
      framed.click()
    })
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(dimensions, '120 x 80 cm')
      dimensions.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await save()
    expect(JSON.parse(mocks.fetchWithAuth.mock.calls[1][1].body)).toMatchObject({
      has_crate: true, crate_dimensions: '120 x 80 cm', is_framed: true,
    })
  })

  it.each([false, null])('shows packing status for %s without overwriting stored dimensions', async (initialState) => {
    mocks.fetchWithAuth.mockResolvedValueOnce(Response.json({
      transports: [{
        ...transport, has_crate: initialState, is_framed: initialState,
        crate_dimensions: '120 x 80 cm', framed_dimensions: '100 x 70 cm',
      }],
      artworks: [], contacts: [], canEdit: true,
    })).mockResolvedValueOnce(Response.json({ ok: true })).mockResolvedValueOnce(load())
    await act(async () => root.render(<TransportsPage />))
    const controls = ['Crate', 'Framed artwork'].map(label =>
      container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
    )
    const dimensions = ['Crate dimensions', 'Framed artwork dimensions'].map(label =>
      container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
    )
    for (const input of dimensions) {
      expect(input.value).toBe(initialState === false ? 'No' : 'Unknown')
      expect(input.readOnly).toBe(true)
    }
    for (let step = 0; step < (initialState === false ? 2 : 1); step++) {
      await act(async () => { controls.forEach(control => control.click()) })
    }
    expect(dimensions.map(input => input.value)).toEqual(['120 x 80 cm', '100 x 70 cm'])
    expect(dimensions.every(input => !input.readOnly)).toBe(true)
    await act(async () => { controls.forEach(control => control.click()) })
    for (const input of dimensions) {
      expect(input.value).toBe('No')
      expect(input.readOnly).toBe(true)
    }
    await save()
    expect(JSON.parse(mocks.fetchWithAuth.mock.calls[1][1].body)).toMatchObject({
      has_crate: false, is_framed: false,
      crate_dimensions: '120 x 80 cm', framed_dimensions: '100 x 70 cm',
    })
  })

  it('cycles both packing squares through Yes, No and Unknown and saves Unknown', async () => {
    mocks.fetchWithAuth.mockResolvedValueOnce(load())
      .mockResolvedValueOnce(Response.json({ ok: true }))
      .mockResolvedValueOnce(load())
    await act(async () => root.render(<TransportsPage />))
    const controls = ['Crate', 'Framed artwork'].map(label =>
      container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
    )
    for (const control of controls) {
      expect(control.indeterminate).toBe(true)
      expect(control.getAttribute('aria-checked')).toBe('mixed')
      expect(control.nextElementSibling?.textContent).toBe('?')
      expect(control.classList.contains('w-[21px]')).toBe(true)
    }
    for (const value of [true, false, null]) {
      await act(async () => {
        controls.forEach(control => control.click())
      })
      for (const control of controls) {
        expect(control.checked).toBe(value === true)
        expect(control.classList.contains('accent-[#006b42]')).toBe(value === true)
        expect(control.classList.contains('appearance-none')).toBe(value !== true)
        expect(control.indeterminate).toBe(value === null)
        expect(control.getAttribute('aria-checked')).toBe(value === null ? 'mixed' : String(value))
        expect(control.nextElementSibling?.textContent).toBe(value === null ? '?' : value ? undefined : 'x')
      }
    }
    await save()
    expect(JSON.parse(mocks.fetchWithAuth.mock.calls[1][1].body)).toMatchObject({
      has_crate: null, is_framed: null, crate_dimensions: '', framed_dimensions: '',
    })
  })

  it('preserves known Yes and No packing states and prevents Viewer edits', async () => {
    mocks.fetchWithAuth.mockResolvedValueOnce(Response.json({
      transports: [{ ...transport, has_crate: false, is_framed: true }],
      artworks: [], contacts: [], canEdit: false,
    }))
    await act(async () => root.render(<TransportsPage />))
    const crate = container.querySelector<HTMLInputElement>('input[aria-label="Crate"]')!
    const framed = container.querySelector<HTMLInputElement>('input[aria-label="Framed artwork"]')!
    expect(crate.checked).toBe(false)
    expect(crate.indeterminate).toBe(false)
    expect(crate.nextElementSibling?.textContent).toBe('x')
    expect(framed.checked).toBe(true)
    expect(framed.nextElementSibling).toBeNull()
    expect(framed.classList.contains('appearance-none')).toBe(false)
    expect(crate.disabled).toBe(true)
    expect(framed.disabled).toBe(true)
  })

  it('groups different destinations, keeps artwork-specific controls and removes a grouped artwork', async () => {
      const primary = {
        ...transport, id: 'primary', artwork_id: 'a', destination_contact_id: 'destination',
        destination_address_id: 'address', artwork: { title: 'Primary artwork', artist: null },
      }
      const secondary = {
        ...transport, id: 'secondary', artwork_id: 'b', destination_contact_id: 'other-destination',
        destination_address_id: 'other-address', artwork: { title: 'Second artwork', artist: null },
        destination: { id: 'other-destination', company_name: 'Other gallery' },
        destination_address: { city: 'Paris' }, has_crate: false, is_framed: true,
        framed_dimensions: '50 x 40 cm',
        notes: 'Keep the existing note',
        final_invoice_pdf_url: 'https://example.com/secondary.pdf', crate_dimensions: '40 x 30 cm',
        quotes: [{
          id: 'quote-b', transport_id: 'secondary', carrier_contact_id: null,
          requested_date: null, quote_date: null, amount: 200, currency: 'CHF',
          submitted_to_buyer_date: null, accepted_date: null, quote_pdf_url: null,
        }],
      }
      const payload = (grouped: boolean) => Response.json({
        transports: [primary, { ...secondary, group_leader_id: grouped ? 'primary' : null }],
        artworks: [], contacts: [], canEdit: true,
      })
      mocks.fetchWithAuth.mockResolvedValueOnce(payload(false))
        .mockResolvedValueOnce(Response.json({ ok: true })).mockResolvedValueOnce(payload(true))
        .mockResolvedValueOnce(Response.json({ ok: true })).mockResolvedValueOnce(payload(true))
        .mockResolvedValueOnce(Response.json({ ok: true })).mockResolvedValueOnce(payload(false))
      vi.spyOn(window, 'confirm').mockReturnValue(true)
      await act(async () => root.render(<TransportsPage />))
      const primaryCard = Array.from(container.querySelectorAll('section'))
        .find(section => section.textContent?.includes('Primary artwork'))!
      const select = Array.from(primaryCard.querySelectorAll('label'))
        .find(label => label.textContent?.startsWith('Add an artwork'))!.querySelector('select')!
      expect(select.querySelector('option[value="secondary"]')).not.toBeNull()
      await act(async () => {
        select.value = 'secondary'
        select.dispatchEvent(new Event('change', { bubbles: true }))
      })
      const add = Array.from(primaryCard.querySelectorAll('button')).find(button => button.textContent === 'Add to shipment')!
      await act(async () => add.click())
      expect(mocks.fetchWithAuth.mock.calls[1][0]).toBe('/api/transports/primary/group')
      expect(JSON.parse(mocks.fetchWithAuth.mock.calls[1][1].body)).toEqual({ member_id: 'secondary' })
      const child = container.querySelector('a[href="/artworks/print/b"]')!.closest('div.space-y-3')!
      expect(child.textContent).toContain('Second artwork')
      const location = Array.from(child.querySelectorAll('p')).find(p => p.textContent?.startsWith('Current location:'))!
      expect(location.querySelector('button')).toBeNull()
      expect(child.textContent).not.toContain('Location history')
      const destination = Array.from(child.querySelectorAll('p')).find(p => p.textContent?.startsWith('Destination:'))!
      expect(destination.textContent).toBe('Destination: Other gallery — Paris')
      expect(destination.classList.contains('font-bold')).toBe(false)
      expect(destination.querySelector('span.font-bold')?.textContent).toBe('Other gallery — Paris')
      expect(child.classList.contains('bg-transparent')).toBe(true)
      expect(child.classList.contains('border')).toBe(true)
      expect(child.classList.contains('border-4')).toBe(false)
      expect(child.querySelector<HTMLInputElement>('input[aria-label="Crate dimensions"]')?.value).toBe('No')
      expect(child.querySelector<HTMLInputElement>('input[aria-label="Framed artwork dimensions"]')?.value).toBe('50 x 40 cm')
      expect(child.querySelector('input[aria-label="Framed artwork dimensions"]')).not.toBeNull()
      const childCrate = child.querySelector('input[aria-label="Crate dimensions"]')!
      const childFramed = child.querySelector('input[aria-label="Framed artwork dimensions"]')!
      expect(childCrate.parentElement!.parentElement).toBe(childFramed.parentElement!.parentElement)
      expect(childCrate.parentElement!.className).toContain('text-sm')
      expect(childFramed.parentElement!.className).toContain('text-sm')
      expect(child.textContent).not.toContain('Crate dimensions')
      expect(child.textContent).not.toContain('Framed artwork dimensions')
      expect(Array.from(child.querySelectorAll('label')).find(label => label.textContent?.trim() === 'Notes')).toBeUndefined()
      expect(child.textContent).toContain('Previous invoice')
      expect(container.textContent).toContain('Quote date')
      const groupedCard = container.querySelector('a[href="/artworks/print/a"]')!.closest('section')!
      expect(groupedCard.classList.contains('border-4')).toBe(true)
      const primaryPacking = groupedCard.querySelector('input[aria-label="Crate dimensions"]')!
      expect(primaryPacking.compareDocumentPosition(child) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(child.querySelector('label')!.className).not.toContain('w-40')
      expect(groupedCard.querySelector<HTMLButtonElement>('button[aria-label="Save shipment"]')?.disabled).toBe(false)
      expect(groupedCard.querySelector<HTMLButtonElement>('button[aria-label="Delete shipment"]')?.disabled).toBe(true)
      const saveDetails = child.querySelector<HTMLButtonElement>('button[aria-label="Save artwork details"]')!
      const remove = child.querySelector<HTMLButtonElement>('button[aria-label="Remove from shipment"]')!
      expect(saveDetails.parentElement!.parentElement).toBe(child.firstElementChild)
      expect(saveDetails.parentElement!.classList.contains('ml-auto')).toBe(true)
      expect(remove.parentElement).toBe(saveDetails.parentElement)
      for (const action of [saveDetails, remove]) {
        expect(action.textContent).toBe('')
        expect(action.classList.contains('action-icon-only')).toBe(true)
        expect(action.title).toBe(action.getAttribute('aria-label'))
      }
      expect(saveDetails.classList.contains('action-save')).toBe(true)
      expect(remove.classList.contains('action-delete')).toBe(true)
      const crateFlag = child.querySelector<HTMLInputElement>('input[aria-label="Crate"]')!
      const framedFlag = child.querySelector<HTMLInputElement>('input[aria-label="Framed artwork"]')!
      expect(crateFlag.getAttribute('aria-checked')).toBe('false')
      expect(framedFlag.getAttribute('aria-checked')).toBe('true')
      expect(crateFlag.nextElementSibling?.textContent).toBe('x')
      expect(framedFlag.nextElementSibling).toBeNull()
      expect(framedFlag.classList.contains('appearance-none')).toBe(false)
      await act(async () => {
        crateFlag.click()
        framedFlag.click()
      })
      expect(child.querySelector<HTMLInputElement>('input[aria-label="Crate dimensions"]')?.value).toBe('Unknown')
      expect(child.querySelector<HTMLInputElement>('input[aria-label="Framed artwork dimensions"]')?.value).toBe('No')
      await act(async () => saveDetails.click())
      expect(mocks.fetchWithAuth.mock.calls[3][0]).toBe('/api/transports/secondary')
      expect(JSON.parse(mocks.fetchWithAuth.mock.calls[3][1].body)).toMatchObject({
        crate_dimensions: '40 x 30 cm', framed_dimensions: '50 x 40 cm', has_crate: null, is_framed: false,
      })
      expect(JSON.parse(mocks.fetchWithAuth.mock.calls[3][1].body)).not.toHaveProperty('notes')
      await act(async () => remove.click())
      expect(mocks.fetchWithAuth.mock.calls[5][1].method).toBe('DELETE')
      expect(JSON.parse(mocks.fetchWithAuth.mock.calls[5][1].body)).toEqual({ member_id: 'secondary' })
      vi.restoreAllMocks()
  })

  it('does not expose the primary artwork or its invoice when only a grouped member matches the filter', async () => {
    mocks.fetchWithAuth.mockResolvedValueOnce(Response.json({
      transports: [
        {
          ...transport, id: 'primary', artwork_id: 'a',
          artwork: { title: 'Private primary', artist: null, location_address: { city: 'Hidden origin' } },
          destination_address: { city: 'Hidden destination' },
        },
        { ...transport, id: 'secondary', artwork_id: 'b', group_leader_id: 'primary',
          artwork: { title: 'Visible member', artist: null, location_address: { city: 'Geneva' } },
          destination_address: { city: 'Paris' }, quotes: [{ ...quote, transport_id: 'secondary' }],
          final_invoice_pdf_url: 'https://example.com/secondary.pdf' },
      ],
      artworks: [], contacts: [], canEdit: true,
    }))
    await act(async () => root.render(<TransportsPage />))
    const search = container.querySelector<HTMLInputElement>('input[placeholder="Search artwork"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'Visible member')
      search.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(container.textContent).not.toContain('Private primary')
    expect(container.textContent).not.toContain('Hidden origin')
    expect(container.textContent).not.toContain('Hidden destination')
    expect(container.querySelector('h3')!.nextElementSibling?.textContent?.trim())
      .toBe('Geneva — Paris')
    expect(container.textContent).toContain('Visible member')
    expect(container.textContent).toContain('The primary shipment is not visible.')
    expect(container.querySelector('a[href="https://example.com/old-invoice.pdf"]')).toBeNull()
    expect(container.querySelector('a[href="https://example.com/secondary.pdf"]')).toBeNull()
  })
})
