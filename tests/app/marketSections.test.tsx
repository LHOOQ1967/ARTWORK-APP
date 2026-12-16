// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  sections: [] as Record<string, unknown>[],
  items: [] as Record<string, unknown>[],
  files: [] as Record<string, unknown>[],
  links: [] as Record<string, unknown>[],
  sessions: [] as Record<string, unknown>[],
  role: 'Editor',
  writes: [] as { table: string; operation: string; values: unknown }[],
  sessionWriteError: null as { message: string } | null,
  sectionWriteError: null as { message: string } | null,
}))

vi.mock('@/lib/supabaseBrowser', () => ({
  supabase: {
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'editor' } }, error: null }) },
    from: mocks.from,
  },
}))

import MarketPage from '@/app/(protected)/market/page'

let container: HTMLDivElement
let root: Root

const section = (id: string, title: string, category: string, startDate: string) => ({
  id,
  title,
  category,
  start_date: startDate,
  end_date: startDate,
  importance: 3,
  viewed_by_blondeau: false,
  website_url: null as string | null,
  notes: null,
  position: 0,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
})

const item = (id: string, sectionId: string, label: string) => ({
  id,
  section_id: sectionId,
  item_type: 'web_link',
  label,
  web_url: 'https://example.com',
  added_at: '2026-01-01',
  notes: null,
  position: 0,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  auction_house: null,
  auction_datetime: '2099-12-01T12:00:00',
  lot_info: null,
  catalogue_status: 'Received',
  paddle_places: 'Yes 1',
  document_id: null,
  document_url: null,
  document_type: null,
})

async function renderPage() {
  await act(async () => root.render(<MarketPage />))
}

async function setInputValue(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

function viewedCheckbox(title: string) {
  return [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
    .find((input) => input.getAttribute('aria-label') === `Viewed by Blondeau & Cie: ${title}`)!
}

describe('Art Market section auction fields', () => {
  beforeEach(() => {
    sessionStorage.clear()
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    mocks.sections = [
      section('auction', 'Auction section', 'Ventes aux enchères', '2099-12-01'),
      section('fair', 'Fair section', 'Foire', '2099-12-15'),
    ]
    mocks.items = [
      item('auction-item', 'auction', 'Auction lot'),
      item('fair-item', 'fair', 'Fair resource'),
    ]
    mocks.files = []
    mocks.links = []
    mocks.sessions = []
    mocks.writes = []
    mocks.sessionWriteError = null
    mocks.sectionWriteError = null
    mocks.role = 'Editor'
    mocks.from.mockImplementation((table: string) => {
      const result = table === 'profiles'
        ? { data: { role: mocks.role }, error: null }
        : { data: table === 'market_sections' ? mocks.sections
          : table === 'market_auction_files' ? mocks.files
          : table === 'market_auction_file_links' ? mocks.links
          : table === 'market_auction_sessions' ? mocks.sessions : mocks.items, error: null }
      let operation = ''
      const chain = {
        select: vi.fn(() => chain),
        eq: vi.fn(() => chain),
        order: vi.fn(() => chain),
        maybeSingle: vi.fn().mockResolvedValue(result),
        single: vi.fn().mockResolvedValue({ data: { id: 'new-item' }, error: null }),
        insert: vi.fn((values: unknown) => { mocks.writes.push({ table, operation: 'insert', values }); return chain }),
        update: vi.fn((values: unknown) => { operation = 'update'; mocks.writes.push({ table, operation, values }); return chain }),
        upsert: vi.fn((values: unknown) => { operation = 'upsert'; mocks.writes.push({ table, operation, values }); return chain }),
        delete: vi.fn(() => { mocks.writes.push({ table, operation: 'delete', values: null }); return chain }),
        in: vi.fn(() => chain),
        then: (resolve: (value: typeof result | { data: null; error: { message: string } }) => unknown) => Promise.resolve(
          table === 'market_sections' && operation === 'update' && mocks.sectionWriteError
            ? { data: null, error: mocks.sectionWriteError }
            : table === 'market_auction_sessions' && operation === 'upsert' && mocks.sessionWriteError
            ? { data: null, error: mocks.sessionWriteError }
            : result
        ).then(resolve),
      }
      return chain
    })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('shows section toggles only for resources and styles titles by category', async () => {
    mocks.sections.push(
      { ...section('museum', 'Museum section', 'Autre', '2099-12-20'), website_url: 'https://example.com', notes: 'Exhibition note' },
      section('gallery', 'Gallery section', 'Galerie', '2099-12-21'),
    )
    await renderPage()

    const heading = (title: string) => [...container.querySelectorAll('h2')].find((element) => element.textContent === title)!
    const auction = heading('Auction section')
    const fair = heading('Fair section')
    const museum = heading('Museum section')
    const gallery = heading('Gallery section')
    expect(container.querySelectorAll('[aria-label="Expand section"]')).toHaveLength(2)
    expect(museum.parentElement!.querySelector('[aria-label="Expand section"]')).toBeNull()
    expect(gallery.parentElement!.querySelector('[aria-label="Expand section"]')).toBeNull()
    expect(auction.style.color).toBe('rgb(185, 28, 28)')
    expect(fair.style.color).toBe('rgb(29, 78, 216)')
    expect(museum.style.color).toBe('rgb(21, 128, 61)')
    expect(museum.querySelector('a')!.style.color).toBe('inherit')
    const note = [...museum.parentElement!.parentElement!.querySelectorAll('p')]
      .find((element) => element.textContent === 'Exhibition note')!
    expect(note.style.marginTop).toBe('5px')
    expect(gallery.style.color).toBe('rgb(15, 23, 42)')
    const date = auction.nextElementSibling as HTMLElement
    expect(date.style.fontSize).toBe(auction.style.fontSize)
    expect(date.style.fontWeight).toBe('400')
    expect(date.nextElementSibling?.getAttribute('aria-label')).toBe('Expand section')
    expect(auction.parentElement!.textContent).not.toMatch(/resources?|ressources?|📁/i)
    await act(async () => auction.parentElement!.querySelector<HTMLButtonElement>('[aria-label="Expand section"]')!.click())
    expect(container.textContent).toContain('Auction lot')
  })

  it('shows sorting controls only for the expanded section', async () => {
    mocks.sections.push(section('empty', 'Empty section', 'Foire', '2099-12-20'))
    await renderPage()

    const header = (title: string) => [...container.querySelectorAll('h2')]
      .find((element) => element.textContent === title)!.parentElement!.parentElement!.parentElement!
    const buttons = (title: string) => [...header(title).querySelectorAll('button')].map((button) => button.textContent)
    expect(buttons('Auction section')).not.toContain('Sale Date')
    expect(buttons('Fair section')).not.toContain('Alpha')
    expect(buttons('Empty section')).not.toContain('Creation')
    expect(header('Auction section').querySelector('[aria-label="Edit Auction section"]')).not.toBeNull()

    await act(async () => header('Auction section').querySelector<HTMLButtonElement>('[aria-label="Expand section"]')!.click())
    expect(buttons('Auction section')).toEqual(expect.arrayContaining(['Sale Date', 'Alpha', 'Creation']))
    expect(buttons('Fair section')).not.toContain('Alpha')

    await act(async () => header('Fair section').querySelector<HTMLButtonElement>('[aria-label="Expand section"]')!.click())
    expect(buttons('Fair section')).toEqual(expect.arrayContaining(['Alpha', 'Creation']))
    expect(buttons('Fair section')).not.toContain('Sale Date')
    await act(async () => header('Auction section').querySelector<HTMLButtonElement>('[aria-label="Collapse section"]')!.click())
    expect(buttons('Auction section')).not.toContain('Sale Date')
    expect(buttons('Auction section')).not.toContain('Alpha')
    expect(buttons('Fair section')).toContain('Alpha')
  })

  it('offers the renamed category and saves galleries in create and edit forms', async () => {
    mocks.sections.push(section('museum', 'Museum section', 'Autre', '2099-12-20'))
    await renderPage()
    const createCategory = container.querySelector<HTMLSelectElement>('#section-category')!
    expect([...createCategory.options].map((option) => [option.value, option.textContent])).toEqual([
      ['Foire', 'Fair'],
      ['Ventes aux enchères', 'Auction'],
      ['Autre', 'Museums / Foundations'],
      ['Galerie', 'Gallery'],
    ])
    await setInputValue(container.querySelector<HTMLInputElement>('#section-title')!, 'New gallery')
    await act(async () => {
      createCategory.value = 'Galerie'
      createCategory.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => createCategory.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(mocks.writes).toContainEqual(expect.objectContaining({
      table: 'market_sections', operation: 'insert', values: expect.objectContaining({ category: 'Galerie' }),
    }))

    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Edit Museum section"]')!.click())
    const editCategory = container.querySelector<HTMLSelectElement>('#section-category-museum')!
    expect(editCategory.value).toBe('Autre')
    expect(editCategory.selectedOptions[0].textContent).toBe('Museums / Foundations')
    await act(async () => {
      editCategory.value = 'Galerie'
      editCategory.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => editCategory.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(mocks.writes).toContainEqual(expect.objectContaining({
      table: 'market_sections', operation: 'update', values: expect.objectContaining({ category: 'Galerie' }),
    }))
  })

  it('displays and saves section importance from one to five stars', async () => {
    await renderPage()

    expect(container.querySelector('h1')?.textContent).toBe('Exhibitions and Art Market events')
    const auctionHeading = [...container.querySelectorAll('h2')]
      .find((element) => element.textContent === 'Auction section')!
    const sectionDate = auctionHeading.parentElement!.querySelector('[style*="font-weight: 400"]')!
    expect(sectionDate.textContent).toContain('2099')
    expect(sectionDate.querySelector('[aria-label="Set importance to 3 stars"][aria-pressed="true"]')).not.toBeNull()
    expect(sectionDate.textContent!.indexOf('2099')).toBeLessThan(sectionDate.textContent!.indexOf('✦'))
    const starButton = sectionDate.querySelector<HTMLButtonElement>('[aria-label^="Set importance to"]')!
    expect(starButton.style.minHeight).toBe('0px')
    expect(starButton.style.borderRadius).toBe('0px')
    expect(starButton.style.boxShadow).toBe('none')
    expect(starButton.style.padding).toBe('0px')
    expect(starButton.parentElement!.style.gap).toBe('0px')

    await act(async () => sectionDate.querySelector<HTMLButtonElement>('[aria-label="Set importance to 5 stars"]')!.click())
    expect(mocks.writes).toContainEqual(expect.objectContaining({
      table: 'market_sections',
      operation: 'update',
      values: { importance: 5 },
    }))

    const createSectionForm = container.querySelector<HTMLInputElement>('#section-title')!.closest('form')!
    await act(async () => createSectionForm.querySelector<HTMLButtonElement>('[aria-label="Set importance to 4 stars"]')!.click())
    await setInputValue(container.querySelector<HTMLInputElement>('#section-title')!, 'Five-star fair')
    await act(async () => createSectionForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(mocks.writes).toContainEqual(expect.objectContaining({
      table: 'market_sections',
      operation: 'insert',
      values: expect.objectContaining({ title: 'Five-star fair', importance: 4 }),
    }))

    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Edit Fair section"]')!.click())
    const editSectionForm = container.querySelector<HTMLInputElement>('#section-title-fair')!.closest('form')!
    await act(async () => editSectionForm.querySelector<HTMLButtonElement>('[aria-label="Set importance to 2 stars"]')!.click())
    await act(async () => editSectionForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(mocks.writes).toContainEqual(expect.objectContaining({
      table: 'market_sections',
      operation: 'update',
      values: expect.objectContaining({ importance: 2 }),
    }))
  })

  it('keeps section importance read-only for viewers', async () => {
    mocks.role = 'Viewer'
    await renderPage()

    expect(container.querySelector('[aria-label="Importance: 3 out of 5 stars"]')).not.toBeNull()
    expect(container.querySelector('[aria-label^="Set importance to"]')).toBeNull()
  })

  it('saves and restores viewed status across section and fair views', async () => {
    await renderPage()
    expect(container.textContent).toContain(': View by Blondeau & Cie.')
    const checkbox = () => viewedCheckbox('Fair section')
    expect(checkbox().checked).toBe(false)
    await act(async () => checkbox().click())
    expect(mocks.writes).toContainEqual({
      table: 'market_sections', operation: 'update', values: { viewed_by_blondeau: true },
    })
    expect(checkbox().checked).toBe(true)

    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'Fairs calendar')!.click())
    expect(checkbox().checked).toBe(true)
    await act(async () => checkbox().click())
    expect(mocks.writes).toContainEqual({
      table: 'market_sections', operation: 'update', values: { viewed_by_blondeau: false },
    })
    expect(checkbox().checked).toBe(false)

    mocks.sections[1].viewed_by_blondeau = true
    await act(async () => root.unmount())
    root = createRoot(container)
    await renderPage()
    expect(checkbox().checked).toBe(true)
  })

  it('shows only checked viewed statuses read-only for viewers in both views', async () => {
    mocks.role = 'Viewer'
    mocks.sections[0].viewed_by_blondeau = true
    await renderPage()
    const checkbox = viewedCheckbox('Auction section')
    expect(checkbox.checked).toBe(true)
    expect(checkbox.disabled).toBe(true)
    await act(async () => checkbox.click())
    expect(mocks.writes).toHaveLength(0)
    expect(viewedCheckbox('Fair section')).toBeUndefined()

    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'Fairs calendar')!.click())
    expect(viewedCheckbox('Fair section')).toBeUndefined()
    mocks.sections[1].viewed_by_blondeau = true
    await act(async () => root.unmount())
    root = createRoot(container)
    await renderPage()
    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'Fairs calendar')!.click())
    expect(viewedCheckbox('Fair section').checked).toBe(true)
    expect(viewedCheckbox('Fair section').disabled).toBe(true)
  })

  it('reports a viewed-status save failure without changing the displayed value', async () => {
    mocks.sectionWriteError = { message: 'Permission denied' }
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
    await renderPage()
    const checkbox = viewedCheckbox('Fair section')
    await act(async () => checkbox.click())
    expect(checkbox.checked).toBe(false)
    expect(checkbox.disabled).toBe(false)
    expect(container.textContent).toContain('Unable to update viewed status: Permission denied')
    expect(errorLog).toHaveBeenCalledWith('UPDATE MARKET SECTION VIEWED ERROR', mocks.sectionWriteError)
  })

  it('only shows Catalogue and Paddle/Places for auction sections in calendar and section views', async () => {
    await renderPage()

    const sectionsButton = [...container.querySelectorAll('button')]
      .find((button) => button.textContent === 'Sections')!
    const calendarButton = [...container.querySelectorAll('button')]
      .find((button) => button.textContent === 'Auction calendar')!
    expect(sectionsButton.getAttribute('aria-pressed')).toBe('true')

    await act(async () => calendarButton.click())
    expect(container.querySelectorAll('[aria-label^="Catalogue status for"]')).toHaveLength(1)
    expect(container.querySelector('[aria-label="Paddle/Places for Auction lot"]')).not.toBeNull()
    expect(container.querySelector('[aria-label="Paddle/Places for Fair resource"]')).toBeNull()

    await act(async () => sectionsButton.click())
    const expandButtons = container.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand section"]')
    await act(async () => expandButtons.forEach((button) => button.click()))

    expect(container.querySelectorAll('[aria-label^="Catalogue status for"]')).toHaveLength(1)
    expect(container.querySelector('[aria-label="Paddle/Places for Auction lot"]')).not.toBeNull()
    expect(container.querySelector('[aria-label="Paddle/Places for Fair resource"]')).toBeNull()
  })

  it('lists only upcoming fairs in the Fairs calendar', async () => {
    mocks.sections.push(section('past-fair', 'Past fair', 'Foire', '2000-01-01'))
    mocks.sections.push({ ...section('linked-fair', 'Linked fair', 'Foire', '2099-11-29'), website_url: 'www.artbasel.com' })
    await renderPage()

    const fairsButton = [...container.querySelectorAll('button')]
      .find((button) => button.textContent === 'Fairs calendar')!
    await act(async () => fairsButton.click())

    const table = container.querySelector('table[aria-label="Fairs calendar"]')!
    expect(table).not.toBeNull()
    expect(table.textContent).toContain('Fair section')
    expect(table.textContent).not.toContain('Fair resource')
    expect(table.textContent).not.toContain('Auction section')
    expect(table.textContent).not.toContain('Past fair')
    const fairLink = [...table.querySelectorAll('a')].find((link) => link.textContent === 'Linked fair')!
    expect(fairLink.getAttribute('href')).toBe('https://www.artbasel.com')
    expect(fairLink.getAttribute('target')).toBe('_blank')
    expect([...table.querySelectorAll('a')].some((link) => link.textContent === 'Fair section')).toBe(false)
  })

  it('hides past sections until the Past heading is expanded', async () => {
    mocks.sections.push(section('past-sec', 'Past section', 'Foire', '2000-01-01'))
    await renderPage()

    const sectionTitles = () =>
      [...container.querySelectorAll('h2')].map((heading) => heading.textContent)

    expect(sectionTitles()).not.toContain('Past section')

    const showPastButton = container.querySelector<HTMLButtonElement>('button[aria-label="Show past sections"]')!
    await act(async () => showPastButton.click())
    expect(sectionTitles()).toContain('Past section')

    const hidePastButton = container.querySelector<HTMLButtonElement>('button[aria-label="Hide past sections"]')!
    await act(async () => hidePastButton.click())
    expect(sectionTitles()).not.toContain('Past section')
  })

  it('groups future sections by start month and year, with unknown dates last', async () => {
    mocks.sections = [
      section('jan', 'January event', 'Foire', '2100-01-03'),
      section('dec2', 'Second December event', 'Foire', '2099-12-20'),
      { ...section('unknown', 'Unknown start event', 'Autre', '2099-11-01'), start_date: null },
      section('dec1', 'First December event', 'Foire', '2099-12-01'),
      { ...section('ongoing', 'Ongoing event', 'Foire', '2000-02-01'), end_date: '2099-12-31' },
      section('past', 'Past event', 'Foire', '2000-03-01'),
    ]
    await renderPage()

    const headings = () => [...container.querySelectorAll('h2, h3')].map((heading) => heading.textContent)
    const visible = headings()
    expect(visible.indexOf('Future')).toBeLessThan(visible.indexOf('February 2000'))
    expect(visible.indexOf('February 2000')).toBeLessThan(visible.indexOf('Ongoing event'))
    expect(visible.indexOf('December 2099')).toBeLessThan(visible.indexOf('First December event'))
    expect(visible.indexOf('First December event')).toBeLessThan(visible.indexOf('Second December event'))
    expect(visible.filter((heading) => heading === 'December 2099')).toHaveLength(1)
    expect(visible.indexOf('Second December event')).toBeLessThan(visible.indexOf('January 2100'))
    expect(visible.indexOf('January 2100')).toBeLessThan(visible.indexOf('January event'))
    expect(visible.indexOf('January event')).toBeLessThan(visible.indexOf('Start date not specified'))
    expect(visible.indexOf('Start date not specified')).toBeLessThan(visible.indexOf('Unknown start event'))
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Show past sections"]')!.click())
    expect(headings()).toContain('Past event')
    expect(headings()).not.toContain('March 2000')
  })

  it('orders calendar sections by their nearest upcoming sale', async () => {
    mocks.sections = [
      section('early-section', 'Early section', 'Ventes aux enchères', '2099-01-01'),
      section('late-section', 'Late section', 'Ventes aux enchères', '2099-02-01'),
    ]
    mocks.items = [
      { ...item('later-sale', 'early-section', 'Later sale'), auction_datetime: '2099-12-20T10:00:00' },
      { ...item('sooner-sale', 'late-section', 'Sooner sale'), auction_datetime: '2099-12-05T10:00:00' },
    ]
    await renderPage()
    await act(async () => [...container.querySelectorAll('button')]
      .find((button) => button.textContent === 'Auction calendar')!.click())
    const text = container.querySelector('table[aria-label="Auction calendar"]')!.textContent!
    expect(text.indexOf('Sooner sale')).toBeGreaterThan(-1)
    expect(text.indexOf('Sooner sale')).toBeLessThan(text.indexOf('Later sale'))
    expect(text.indexOf('Late section')).toBeLessThan(text.indexOf('Early section'))
  })

  it('shows one calendar row per sale time with its lot/page note', async () => {
    mocks.items = [
      { ...item('auction-item', 'auction', 'Auction lot'), lot_info: 'Lot 25, p. 48' },
    ]
    mocks.sessions = [
      { id: 'sess-1', item_id: 'auction-item', session_datetime: '2099-12-02T10:00:00', lot_info: 'Lot 7, p. 12' },
    ]
    await renderPage()

    const calendarButton = [...container.querySelectorAll('button')]
      .find((button) => button.textContent === 'Auction calendar')!
    await act(async () => calendarButton.click())

    const table = container.querySelector('table[aria-label="Auction calendar"]')!
    const rows = [...table.querySelectorAll('tbody tr')].filter((row) => row.querySelector('td'))
    expect(rows).toHaveLength(2)
    expect(rows[0].textContent).toContain('Lot 25, p. 48')
    expect(rows[1].textContent).toContain('Lot 7, p. 12')
    expect(rows[0].textContent).not.toContain('Lot / page:')
    expect(rows[1].textContent).not.toContain('Lot / page:')
    expect(rows[1].textContent).toContain('Auction lot')
    // Catalogue/Paddle controls stay on the sale's first row only.
    expect(table.querySelectorAll('[aria-label^="Catalogue status for"]')).toHaveLength(1)
  })

  it('creates additional sale times on the main sale date and requires complete times', async () => {
    await renderPage()
    const addTime = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Add sale time'))!
    await act(async () => addTime.click())
    expect(container.querySelector('[aria-label="Additional sale date 1"]')).toBeNull()
    const extraTime = container.querySelector<HTMLInputElement>('[aria-label="Additional sale time 1"]')!
    const extraLot = container.querySelector<HTMLInputElement>('[aria-label="Lot / page for additional sale time 1"]')!
    expect(extraLot.placeholder).toContain('first and last lot numbers and the total number of lots')
    await setInputValue(container.querySelector<HTMLInputElement>('#item-auction-date')!, '2099-12-01')
    await setInputValue(container.querySelector<HTMLInputElement>('#item-auction-time')!, '10:00')
    await setInputValue(container.querySelector<HTMLInputElement>('#item-lot-info')!, 'Lots 1–40, total 40')
    await setInputValue(container.querySelector<HTMLInputElement>('#item-label')!, 'Test sale')
    await setInputValue(container.querySelector<HTMLInputElement>('#item-url')!, 'https://example.com')
    const form = extraTime.closest('form')!
    await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(container.textContent).toContain('Enter a time for each additional sale time.')
    expect(mocks.writes).toHaveLength(0)
    await setInputValue(extraTime, '15:30')
    await setInputValue(extraLot, 'Lots 41–70, total 30')
    await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(mocks.writes.find((write) => write.table === 'market_auction_sessions')?.values).toEqual([
      { item_id: 'new-item', session_datetime: '2099-12-01T15:30:00', lot_info: 'Lots 41–70, total 30' },
    ])
  })

  it('shows house and city before the sale and an Outlook link for each time', async () => {
    mocks.items = [{ ...item('auction-item', 'auction', 'Auction lot'), auction_house: "Christie's", auction_city: 'Paris', lot_info: 'Lots 1–40' }]
    mocks.sessions = [{ id: 'sess-1', item_id: 'auction-item', session_datetime: '2099-12-01T15:30:00', lot_info: 'Lots 41–70' }]
    await renderPage()
    await act(async () => container.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand section"]').forEach(button => button.click()))
    const title = [...container.querySelectorAll('a')].find((link) => link.textContent === 'Auction lot')!
    expect([...title.parentElement!.children].map((element) => element.textContent).slice(0, 3)).toEqual(["Christie's", 'Paris:', 'Auction lot'])
    const links = [...container.querySelectorAll<HTMLAnchorElement>('a[aria-label^="Create an Outlook meeting for Auction lot at"]')]
    expect(links).toHaveLength(2)
    expect(links.map((link) => new URL(link.href).searchParams.get('startdt'))).toEqual([
      '2099-12-01T11:00:00.000Z', '2099-12-01T14:30:00.000Z',
    ])
    expect(links[0].parentElement?.textContent).toContain('12:00')
    expect(links[1].parentElement?.textContent).toContain('15:30')
    // Sale times share the line of the sale title.
    expect(links[0].parentElement?.parentElement).toBe(title.parentElement)
    expect(links[1].parentElement?.parentElement).toBe(title.parentElement)
    expect(links[0].parentElement?.textContent).toContain('Lots 1–40')
    expect(links[1].parentElement?.textContent).toContain('Lots 41–70')
    expect(links[0].parentElement?.textContent).not.toContain('Lot / page:')
    expect(links[1].parentElement?.textContent).not.toContain('Lot / page:')
    expect(title.parentElement!.parentElement!.textContent!.match(/Paris/g)).toHaveLength(1)
  })

  it('does not add a city separator when the city is missing', async () => {
    mocks.items = [{ ...item('auction-item', 'auction', 'Auction lot'), auction_house: "Christie's", auction_city: null }]
    await renderPage()
    await act(async () => container.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand section"]').forEach(button => button.click()))
    const title = [...container.querySelectorAll('a')].find((link) => link.textContent === 'Auction lot')!
    expect([...title.parentElement!.children].map((element) => element.textContent).slice(0, 2)).toEqual(["Christie's", 'Auction lot'])
  })

  it('moves same-day times with the sale date while preserving older different-day times', async () => {
    mocks.sessions = [
      { id: 'same-day', item_id: 'auction-item', session_datetime: '2099-12-01T15:00:00', lot_info: null },
      { id: 'legacy', item_id: 'auction-item', session_datetime: '2099-12-02T10:00:00', lot_info: 'Old lots' },
    ]
    await renderPage()
    await act(async () => container.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand section"]').forEach(button => button.click()))
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Edit Auction lot"]')!.click())
    expect(container.textContent).toContain('Previously saved sale times on a different date keep their original date.')
    const dateLabel = [...container.querySelectorAll('label')].find((label) => label.textContent === 'Date de vente')!
    await setInputValue(dateLabel.parentElement!.querySelector('input')!, '2099-12-03')
    const saveButton = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Save')!
    await act(async () => saveButton.click())
    expect(mocks.writes.find((write) => write.table === 'market_auction_sessions' && write.operation === 'upsert')?.values).toEqual([
      { id: 'same-day', item_id: 'auction-item', session_datetime: '2099-12-03T15:00:00', lot_info: null },
      { id: 'legacy', item_id: 'auction-item', session_datetime: '2099-12-02T10:00:00', lot_info: 'Old lots' },
    ])
    expect(mocks.writes.some((write) => write.table === 'market_auction_sessions' && write.operation === 'delete')).toBe(false)
  })

  it('does not delete existing times when saving additional times fails', async () => {
    mocks.sessions = [
      { id: 'keep', item_id: 'auction-item', session_datetime: '2099-12-01T15:00:00', lot_info: null },
      { id: 'remove', item_id: 'auction-item', session_datetime: '2099-12-01T16:00:00', lot_info: null },
    ]
    mocks.sessionWriteError = { message: 'Save failed' }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await renderPage()
    await act(async () => container.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand section"]').forEach(button => button.click()))
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Edit Auction lot"]')!.click())
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Remove additional sale time 2"]')!.click())
    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'Save')!.click())
    expect(container.textContent).toContain('additional sale times could not be saved: Save failed')
    expect(mocks.writes.some((write) => write.table === 'market_auction_sessions' && write.operation === 'delete')).toBe(false)
  })

  it('keeps unsaved entries when leaving the page and clears them once saved forms are empty', async () => {
    await renderPage()
    const sectionsButton = [...container.querySelectorAll('button')]
      .find((button) => button.textContent === 'Sections')!
    await act(async () => sectionsButton.click())
    await setInputValue(container.querySelector<HTMLInputElement>('#section-title')!, 'Art Basel 2027')
    await setInputValue(container.querySelector<HTMLInputElement>('#item-label')!, 'Draft resource')
    await act(async () => root.unmount())

    root = createRoot(container)
    await renderPage()
    const restoredButton = [...container.querySelectorAll('button')]
      .find((button) => button.textContent === 'Sections')!
    await act(async () => restoredButton.click())
    expect(container.querySelector<HTMLInputElement>('#section-title')!.value).toBe('Art Basel 2027')
    expect(container.querySelector<HTMLInputElement>('#item-label')!.value).toBe('Draft resource')
    expect(container.textContent).toContain('Unsaved entries were restored')

    await setInputValue(container.querySelector<HTMLInputElement>('#section-title')!, '')
    await setInputValue(container.querySelector<HTMLInputElement>('#item-label')!, '')
    expect(sessionStorage.getItem('artmuse_market_page_draft_v1')).toBeNull()
  })

  it('does not restore entries for viewers', async () => {
    sessionStorage.setItem('artmuse_market_page_draft_v1', JSON.stringify({
      savedAt: Date.now(), draft: { sectionForm: { title: 'Hidden' } },
    }))
    mocks.role = 'Viewer'
    await renderPage()
    expect(container.textContent).not.toContain('Unsaved entries were restored')
  })

  it('only offers upcoming sections when adding a resource, the nearest first', async () => {
    mocks.sections = [
      section('far', 'Far fair', 'Foire', '2099-12-30'),
      section('past-sec', 'Past section', 'Foire', '2000-01-01'),
      section('auction', 'Auction section', 'Ventes aux enchères', '2099-12-01'),
      section('fair', 'Fair section', 'Foire', '2099-11-15'),
    ]
    await renderPage()
    const sectionSelect = [...container.querySelectorAll('select')]
      .find((select) => select.querySelector('option[value="fair"]'))!
    const values = [...sectionSelect.options].map((option) => option.value)
    expect(values).toEqual(['', 'fair', 'auction', 'far'])
    expect(sectionSelect.value).toBe('fair')
  })

  it('saves an Online auction with start and end dates and no sale time', async () => {
    await renderPage()
    const typeSelect = container.querySelector<HTMLSelectElement>('#item-auction-type')!
    expect(typeSelect.value).toBe('Live')
    await act(async () => {
      typeSelect.value = 'Online'
      typeSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(container.querySelector('#item-auction-date')).toBeNull()
    expect(container.querySelector('#item-auction-time')).toBeNull()
    expect([...container.querySelectorAll('button')].some((button) => button.textContent?.includes('Add sale time'))).toBe(false)
    await setInputValue(container.querySelector<HTMLInputElement>('#item-label')!, 'Online sale')
    await setInputValue(container.querySelector<HTMLInputElement>('#item-url')!, 'https://example.com')
    const form = typeSelect.closest('form')!
    await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(container.textContent).toContain('Enter the start and end dates of the online auction.')
    await setInputValue(container.querySelector<HTMLInputElement>('#item-online-start')!, '2099-12-05')
    await setInputValue(container.querySelector<HTMLInputElement>('#item-online-end')!, '2099-12-01')
    await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(container.textContent).toContain('Enter the start and end times of the online auction.')
    await setInputValue(container.querySelector<HTMLInputElement>('#item-online-start-time')!, '10:00')
    await setInputValue(container.querySelector<HTMLInputElement>('#item-online-end-time')!, '18:30')
    await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(container.textContent).toContain('end must not be before its start')
    expect(mocks.writes).toHaveLength(0)
    await setInputValue(container.querySelector<HTMLInputElement>('#item-online-end')!, '2099-12-12')
    await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(mocks.writes.find((write) => write.table === 'market_section_items')?.values).toMatchObject({
      auction_type: 'Online',
      online_start_date: '2099-12-05',
      online_end_date: '2099-12-12',
      online_start_time: '10:00',
      online_end_time: '18:30',
      auction_datetime: null,
    })
  })

  it('shows the date range of an Online auction in the list', async () => {
    mocks.items = [{
      ...item('auction-item', 'auction', 'Online sale'),
      auction_datetime: null,
      auction_type: 'Online',
      online_start_date: '2099-12-05',
      online_end_date: '2099-12-12',
      online_start_time: '10:00:00',
      online_end_time: '18:30:00',
    }]
    await renderPage()
    await act(async () => container.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand section"]').forEach(button => button.click()))
    expect(container.textContent).toMatch(/Online · .*10:00 – .*18:30 \(heure locale\)/)
  })

  it('sorts sales chronologically, finished first, using the end date of online sales', async () => {
    const dated = (id: string, label: string, fields: Record<string, unknown>) => ({
      ...item(id, 'auction', label), auction_datetime: null, ...fields,
    })
    mocks.items = [
      dated('old', 'Old sale', { auction_datetime: '2000-01-01T10:00:00' }),
      dated('recent', 'Recent sale', { auction_datetime: '2001-01-01T10:00:00' }),
      dated('far', 'Far sale', { auction_datetime: '2099-12-31T10:00:00' }),
      dated('online', 'Online sale', { auction_type: 'Online', online_start_date: '2099-01-01', online_end_date: '2099-06-30' }),
      dated('undated', 'Undated sale', {}),
    ]
    await renderPage()
    await act(async () => container.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand section"]').forEach(button => button.click()))
    const order = ['Old sale', 'Recent sale', 'Online sale', 'Far sale', 'Undated sale']
    const text = container.textContent!
    const positions = order.map((label) => text.indexOf(label))
    expect(positions.every((position) => position >= 0)).toBe(true)
    expect([...positions].sort((a, b) => a - b)).toEqual(positions)
  })

  it('only offers the Catalogue field when the selected section is an auction', async () => {
    await renderPage()
    const sectionsButton = [...container.querySelectorAll('button')]
      .find((button) => button.textContent === 'Sections')!
    await act(async () => sectionsButton.click())
    expect(container.querySelector('#item-catalogue')).not.toBeNull()

    const sectionSelect = [...container.querySelectorAll('select')]
      .find((select) => select.querySelector('option[value="fair"]'))!
    await act(async () => {
      sectionSelect.value = 'fair'
      sectionSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(container.querySelector('#item-catalogue')).toBeNull()
  })

  it('shows PDFs and offers only catalogues from the same section', async () => {
    mocks.items.push(item('auction-item-2', 'auction', 'Second lot'))
    mocks.files = [
      { id: 'cat', section_id: 'auction', kind: 'catalogue', file_name: 'sale.pdf' },
      { id: 'result', section_id: 'auction', kind: 'result', file_name: 'result.pdf' },
      { id: 'other', section_id: 'fair', kind: 'catalogue', file_name: 'other.pdf' },
    ]
    mocks.links = [
      { item_id: 'auction-item', section_id: 'auction', kind: 'catalogue', file_id: 'cat' },
      { item_id: 'auction-item', section_id: 'auction', kind: 'result', file_id: 'result' },
    ]
    await renderPage()
    await act(async () => container.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand section"]').forEach(button => button.click()))
    expect(container.querySelector('a[href="/api/market/auction-files/cat"]')?.textContent).toBe('Catalogue PDF')
    expect(container.querySelector('a[href="/api/market/auction-files/result"]')?.textContent).toBe('Result PDF')
    // Items that already have a file no longer offer an Upload control.
    expect(container.querySelector('[aria-label="Upload Catalogue PDF for Auction lot"]')).toBeNull()
    const select = container.querySelector<HTMLSelectElement>('[aria-label="Choose existing catalogue for Second lot"]')!
    expect([...select.options].map(option => option.value)).toEqual(['', 'cat'])
    expect(container.querySelector('[aria-label="Upload Result PDF for Fair resource"]')).toBeNull()
    const fetchMock = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', fetchMock)
    await act(async () => {
      select.value = 'cat'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(fetchMock).toHaveBeenCalledWith('/api/market/items/auction-item-2/auction-files', expect.objectContaining({
      method: 'PUT', body: JSON.stringify({ fileId: 'cat' }),
    }))
  })

  it('hides the Upload control when a catalogue exists and lets viewers open files without editing', async () => {
    mocks.items.push(item('auction-item-2', 'auction', 'Second lot'))
    mocks.files = [{ id: 'cat', section_id: 'auction', kind: 'catalogue', file_name: 'sale.pdf' }]
    mocks.links = ['auction-item', 'auction-item-2'].map(itemId => ({
      item_id: itemId, section_id: 'auction', kind: 'catalogue', file_id: 'cat',
    }))
    await renderPage()
    await act(async () => container.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand section"]').forEach(button => button.click()))
    expect(container.querySelector('[aria-label="Upload Catalogue PDF for Auction lot"]')).toBeNull()
    expect(container.querySelector('[aria-label="Upload Catalogue PDF for Second lot"]')).toBeNull()
    expect(container.querySelector('[aria-label="Upload Result PDF for Auction lot"]')).not.toBeNull()

    await act(async () => root.unmount())
    root = createRoot(container)
    mocks.role = 'Viewer'
    await renderPage()
    await act(async () => container.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand section"]').forEach(button => button.click()))
    expect(container.querySelector('a[href="/api/market/auction-files/cat"]')).not.toBeNull()
    expect(container.querySelector('[aria-label="Upload Result PDF for Auction lot"]')).toBeNull()
  })
})
