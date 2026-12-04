// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CommissionRatesPage from '@/app/(protected)/commissions/rates/page'

const mocks = vi.hoisted(() => ({ fetchWithAuth: vi.fn() }))
vi.mock('@/lib/fetchWithAuth', () => ({ fetchWithAuth: mocks.fetchWithAuth }))

let container: HTMLDivElement
let root: Root

const artwork = {
  id: 'artwork-1',
  title: 'Artwork',
  date_acquisition: `${new Date().getFullYear()}-02-01`,
  artist: {
    first_name: 'Jane',
    last_name: 'Doe',
  },
  artwork_proposals: [{
    contact: {
      id: 'recipient-1',
      company_name: 'Recipient',
      first_name: null,
      last_name: null,
    },
  }],
}

async function clickButton(text: string) {
  const button = Array.from(container.querySelectorAll('button'))
    .find((candidate) => candidate.textContent === text)
  if (!button) throw new Error(`Missing button ${text}`)
  await act(async () => button.click())
}

async function setValue(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('commission rates page', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    mocks.fetchWithAuth
      .mockResolvedValueOnce(Response.json({ artworks: [artwork] }))
      .mockResolvedValueOnce(Response.json({ schedules: [], overrides: [] }))
      .mockResolvedValue(Response.json({ success: true }))
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('keeps schedule and artwork override editing on the dedicated page', async () => {
    await act(async () => root.render(<CommissionRatesPage />))

    expect(container.querySelector('h1')?.textContent).toBe('Commission rates')
    expect(container.textContent).toContain('Schedules by client')
    expect(container.textContent).toContain('Artwork-specific rate overrides')
    expect(Array.from(container.querySelectorAll('th')).map((header) => header.textContent))
      .toEqual(['Purchase date', 'Artist', 'Artwork', 'Proposed to', 'Override rate'])
    const artistLink = container.querySelector<HTMLAnchorElement>('a[href="/artworks/print/artwork-1"]')
    expect(artistLink?.textContent).toBe('Jane Doe')
    const filters = container.querySelector('.no-print.flex.flex-wrap.items-end')!
    const filterLabels = Array.from(filters.querySelectorAll('label'))
    expect(filterLabels[0].textContent?.trim()).toMatch(/^Year/)
    expect(filterLabels[1].textContent?.trim()).toMatch(/^Clients/)
    expect(filterLabels[0].querySelector('span')?.classList.contains('font-bold')).toBe(true)
    expect(filterLabels[1].querySelector('span')?.classList.contains('font-bold')).toBe(true)
    expect(Array.from(container.querySelectorAll('label')).some(
      (label) => label.textContent?.trim().startsWith('Clients')
    )).toBe(true)
    expect(container.querySelector('select')?.classList.contains('w-24')).toBe(true)
    const legend = Array.from(container.querySelectorAll('legend'))
      .find((candidate) => candidate.textContent === 'Recipient')
    expect(legend?.classList.contains('font-bold')).toBe(true)
    const scheduleLabels = Array.from(container.querySelector('fieldset')!.querySelectorAll('label'))
    expect(scheduleLabels[0].textContent?.trim()).toMatch(/^Effective from/)
    expect(scheduleLabels[1].textContent?.trim()).toMatch(/^Basis/)
    expect(scheduleLabels[2].textContent?.trim()).toMatch(/^Schedule currency/)
    expect(scheduleLabels[0].querySelector('input')?.classList.contains('w-40')).toBe(true)
    expect(scheduleLabels[1].querySelector('select')?.classList.contains('w-44')).toBe(true)
    expect(scheduleLabels[2].querySelector('input')?.classList.contains('w-24')).toBe(true)
    expect(container.textContent).toContain('Artwork')

    const rateLabel = scheduleLabels.find((label) => label.textContent?.startsWith('Commission rate'))!
    const scheduleRate = rateLabel.querySelector<HTMLInputElement>('input')!
    expect(scheduleRate.value).toBe('8')
    await setValue(scheduleRate, '6.678')
    expect(scheduleRate.value).toBe('6.68')
    await setValue(scheduleRate, '0')
    expect(scheduleRate.value).toBe('')
    await setValue(scheduleRate, '8')

    await clickButton('Add tier')
    const secondThreshold = container.querySelector<HTMLInputElement>(
      '[aria-label="Recipient tier 2 threshold"]'
    )!
    expect(secondThreshold.value).toBe('100,000')
    const lastTierRow = secondThreshold.closest('div.flex.flex-wrap.items-end.gap-2')!
    expect(Array.from(lastTierRow.querySelectorAll('button')).map((button) => button.textContent))
      .toEqual(['Remove tier', 'Add tier', 'Save schedule'])
    const addTierButton = Array.from(lastTierRow.querySelectorAll('button'))
      .find((button) => button.textContent === 'Add tier')!
    expect(addTierButton.parentElement?.classList.contains('ml-auto')).toBe(true)

    await clickButton('Save schedule')
    const scheduleRequest = mocks.fetchWithAuth.mock.calls[2]
    expect(scheduleRequest[0]).toBe('/api/commission-schedules')
    expect(JSON.parse(scheduleRequest[1].body)).toMatchObject({
      kind: 'schedule',
      contactId: 'recipient-1',
      calendarYear: new Date().getFullYear(),
    })

    const numberInputs = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="number"]'))
    const overrideInput = numberInputs[numberInputs.length - 1]
    expect(overrideInput).toBeDefined()
    await setValue(overrideInput, '6.5')
    await clickButton('Save rate')

    const overrideRequest = mocks.fetchWithAuth.mock.calls[3]
    expect(overrideRequest[0]).toBe('/api/commission-schedules')
    expect(JSON.parse(overrideRequest[1].body)).toEqual({
      kind: 'override',
      contactId: 'recipient-1',
      artworkId: 'artwork-1',
      rate: 0.065,
    })
  })
})
