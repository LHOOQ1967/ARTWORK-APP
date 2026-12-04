// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TransportsPage from '@/app/(protected)/transports/page'

const mocks = vi.hoisted(() => ({ fetchWithAuth: vi.fn() }))
vi.mock('@/lib/fetchWithAuth', () => ({ fetchWithAuth: mocks.fetchWithAuth }))
vi.mock('@/contexts/ClientFilterContext', () => ({
  useClientFilter: () => ({ matchesClient: () => true }),
}))
vi.mock('@/components/ui/SearchSelect', () => ({
  default: ({ label, valueId, onChangeId, options, className, labelClassName }: {
    label: string; valueId: string; onChangeId: (id: string) => void; options: { id: string; label: string }[]; className?: string; labelClassName?: string
  }) => (
    <label className={className}><span className={labelClassName}>{label}</span><select value={valueId} onChange={(event) => onChangeId(event.target.value)}>
      <option value="all">Select</option>
      {options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
    </select></label>
  ),
}))

const transport = {
  id: 'transport-1', artwork_id: 'artwork-1', instruction_date: null,
  transport_date: null, arrival_date: null, instruction_contact_id: null,
  notes: '', final_invoice_pdf_url: 'https://example.com/old-invoice.pdf',
  artwork: { title: 'Artwork', artist: null }, image_url: null,
  quotes: [], origin: null, destination: null,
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
  const button = Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'Save')!
  await act(async () => button.click())
}

describe('transport final invoice upload UI', () => {
  beforeEach(() => {
    vi.resetAllMocks()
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
    const artworkBlock = card.querySelector('a[href="/artworks/print/artwork-1"]')!.parentElement!
    expect(artworkBlock.className).toContain('flex-[0_1_18rem]')
    const grouping = Array.from(card.querySelectorAll('label')).find(label => label.textContent?.startsWith('Add an existing shipment'))!
    expect(grouping.parentElement!.parentElement).toBe(artworkBlock.parentElement)
    expect(grouping.className).toContain('!flex-[0_1_360px]')
    expect(grouping.querySelector('span')!.className).toContain('!font-normal')
    expect(card.textContent).not.toContain('Only undelivered shipments')
    const buyer = Array.from(card.querySelectorAll('p')).find(p => p.textContent?.startsWith('Buyer:'))!
    expect(buyer.querySelector('.font-semibold, .font-bold')).toBeNull()
    const location = Array.from(card.querySelectorAll('p')).find(p => p.textContent?.startsWith('Current location:'))!
    const destination = Array.from(card.querySelectorAll('p')).find(p => p.textContent?.startsWith('Destination:'))!
    expect(location.textContent).toBe('Current location: Storage — 1 Main Street, Geneva')
    expect(destination.textContent).toBe('Destination: Storage — 1 Main Street, Geneva')
    expect(location.querySelector('.font-semibold, .font-bold')).toBeNull()
    expect(destination.querySelector('.font-semibold, .font-bold')).toBeNull()
    expect(location.querySelector('span.text-gray-600')!.classList.contains('block')).toBe(false)
    expect(location.parentElement).toBe(destination.parentElement)
    expect(location.parentElement!.className).toContain('col-start-2')
    expect(location.parentElement!.parentElement!.className).toContain('grid-cols-[7rem_minmax(0,1fr)]')
    expect(location.parentElement!.className).not.toContain('grid-cols-2')
    const status = container.querySelector('fieldset label')!
    expect(status.className).toContain('text-[21px]')
    expect(status.querySelector('input')!.className).toContain('w-[21px]')
    const packingLabels = ['Crate', 'Framed artwork'].map(text =>
      Array.from(card.querySelectorAll('label')).find(item => item.textContent?.trim() === text)!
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
    expect(instructions.querySelector('span')!.className).toContain('!font-normal')
    const notes = Array.from(card.querySelectorAll('label')).find(label => label.textContent?.trim() === 'Notes')!
    expect(notes.querySelector('input')!.className).toContain('w-[318px]')
    expect(card.textContent!.indexOf('Crate')).toBeLessThan(card.textContent!.indexOf('Add quote'))
  })

  it('hides empty quote labels but keeps adding quotes available and shows the heading once populated', async () => {
    const quote = {
      id: 'quote', transport_id: transport.id, carrier_contact_id: null,
      requested_date: null, quote_date: null, amount: null, currency: 'CHF',
      submitted_to_buyer_date: null, accepted_date: null, quote_pdf_url: null,
    }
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

  it('keeps the location history delete button next to its location', async () => {
    mocks.fetchWithAuth.mockResolvedValueOnce(load()).mockResolvedValueOnce(Response.json({
      history: [{ id: 'history', started_at: '2026-01-01', contact: null, address: null }],
    }))
    await act(async () => root.render(<TransportsPage />))
    const history = Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'Location history')!
    await act(async () => history.click())
    const remove = container.querySelector<HTMLButtonElement>('button[aria-label="Delete this history entry"]')!
    expect(remove.previousElementSibling?.tagName).toBe('SPAN')
    expect(remove.style.marginLeft).toBe('0px')
  })

  it('saves packing details for the artwork', async () => {
    mocks.fetchWithAuth.mockResolvedValueOnce(load())
      .mockResolvedValueOnce(Response.json({ ok: true }))
      .mockResolvedValueOnce(load())
    await act(async () => root.render(<TransportsPage />))
    const labels = Array.from(container.querySelectorAll('label'))
    const crate = labels.find(label => label.textContent?.trim() === 'Crate')!.querySelector('input')!
    const framed = labels.find(label => label.textContent?.trim() === 'Framed artwork')!.querySelector('input')!
    const dimensions = container.querySelector<HTMLInputElement>('input[aria-label="Crate dimensions"]')!
    await act(async () => {
      crate.click()
      framed.click()
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(dimensions, '120 x 80 cm')
      dimensions.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await save()
    expect(JSON.parse(mocks.fetchWithAuth.mock.calls[1][1].body)).toMatchObject({
      has_crate: true, crate_dimensions: '120 x 80 cm', is_framed: true,
    })
  })

  it('groups manually, displays artwork-specific details and removes a grouped artwork', async () => {
      const primary = {
        ...transport, id: 'primary', artwork_id: 'a', destination_contact_id: 'destination',
        destination_address_id: 'address', artwork: { title: 'Primary artwork', artist: null },
      }
      const secondary = {
        ...transport, id: 'secondary', artwork_id: 'b', destination_contact_id: 'destination',
        destination_address_id: 'address', artwork: { title: 'Second artwork', artist: null },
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
        .find(label => label.textContent?.startsWith('Add an existing shipment'))!.querySelector('select')!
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
      expect(child.classList.contains('bg-transparent')).toBe(true)
      expect(child.querySelector<HTMLInputElement>('input[value="40 x 30 cm"]')).not.toBeNull()
      expect(child.querySelector('input[aria-label="Framed artwork dimensions"]')).not.toBeNull()
      const childCrate = child.querySelector('input[aria-label="Crate dimensions"]')!
      const childFramed = child.querySelector('input[aria-label="Framed artwork dimensions"]')!
      expect(childCrate.parentElement!.parentElement).toBe(childFramed.parentElement!.parentElement)
      expect(childCrate.parentElement!.className).toContain('text-sm')
      expect(childFramed.parentElement!.className).toContain('text-sm')
      expect(child.textContent).not.toContain('Crate dimensions')
      expect(child.textContent).not.toContain('Framed artwork dimensions')
      const childNotes = Array.from(child.querySelectorAll('label')).find(label => label.textContent?.trim() === 'Notes')!
      expect(childNotes.querySelector('input')!.className).toContain('w-[318px]')
      expect(child.textContent).toContain('Previous invoice')
      expect(container.textContent).toContain('Quote date')
      const groupedCard = container.querySelector('a[href="/artworks/print/a"]')!.closest('section')!
      const primaryPacking = groupedCard.querySelector('input[aria-label="Crate dimensions"]')!
      expect(primaryPacking.compareDocumentPosition(child) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(child.querySelector('label')!.className).not.toContain('w-40')
      expect(Array.from(groupedCard.querySelectorAll('button')).find(button => button.textContent === 'Save')?.disabled).toBe(false)
      expect(Array.from(groupedCard.querySelectorAll('button')).filter(button => button.textContent === 'Delete').slice(-1)[0]?.disabled).toBe(true)
      const saveDetails = Array.from(child.querySelectorAll('button')).find(button => button.textContent === 'Save artwork details')!
      await act(async () => saveDetails.click())
      expect(mocks.fetchWithAuth.mock.calls[3][0]).toBe('/api/transports/secondary')
      expect(JSON.parse(mocks.fetchWithAuth.mock.calls[3][1].body).crate_dimensions).toBe('40 x 30 cm')
      const remove = Array.from(child.querySelectorAll('button')).find(button => button.textContent === 'Remove from shipment')!
      await act(async () => remove.click())
      expect(mocks.fetchWithAuth.mock.calls[5][1].method).toBe('DELETE')
      expect(JSON.parse(mocks.fetchWithAuth.mock.calls[5][1].body)).toEqual({ member_id: 'secondary' })
      vi.restoreAllMocks()
  })

  it('does not expose the primary artwork or its invoice when only a grouped member matches the filter', async () => {
    mocks.fetchWithAuth.mockResolvedValueOnce(Response.json({
      transports: [
        { ...transport, id: 'primary', artwork_id: 'a', artwork: { title: 'Private primary', artist: null } },
        { ...transport, id: 'secondary', artwork_id: 'b', group_leader_id: 'primary',
          artwork: { title: 'Visible member', artist: null }, final_invoice_pdf_url: 'https://example.com/secondary.pdf' },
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
    expect(container.textContent).toContain('Visible member')
    expect(container.textContent).toContain('The primary shipment is not visible.')
    expect(container.querySelector('a[href="https://example.com/old-invoice.pdf"]')).toBeNull()
    expect(container.querySelector('a[href="https://example.com/secondary.pdf"]')).toBeNull()
  })
})
