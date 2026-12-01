// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ArtworkValueSummary } from '@/components/artwork/ArtworkValueHistory'
import { formatDisplayDate } from '@/lib/displayDate'

const store = vi.hoisted(() => ({ results: new Map<string, { data: unknown[] | null; error: { message: string } | null }>() }))
vi.mock('@/lib/supabaseBrowser', () => ({
  supabase: {
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        order: () => query,
        then: (resolve: (value: unknown) => void) =>
          resolve(store.results.get(table) ?? { data: [], error: null }),
      }
      return query
    },
  },
}))

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  store.results.clear()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function () { this.open = true }
  }
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

describe('artwork value summary', () => {
  it('shows the latest insurance value with its history', async () => {
    store.results.set('artwork_insurance_values', {
      data: [
        { id: 'new', insurance_date: '2026-10-16', amount: 500, currency: 'CHF' },
        { id: 'old', insurance_date: '2024-01-01', amount: 400, currency: 'CHF' },
      ],
      error: null,
    })
    await act(async () => root.render(<ArtworkValueSummary artworkId="work" kind="insurance" />))
    expect(container.textContent).toContain('Insurance')
    expect(container.textContent).toContain(`CHF 500 (${formatDisplayDate('2026-10-16')})`)
    expect(container.textContent).not.toContain('CHF 400')
    const history = Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'History')!
    await act(async () => history.click())
    const dialog = document.querySelector('dialog')!
    expect(dialog.textContent).toContain('Insurance value history')
    expect(dialog.textContent).toContain(`${formatDisplayDate('2024-01-01')}`)
    expect(dialog.textContent).toContain('CHF 400')
  })

  it('shows the latest valuation with its expert and history', async () => {
    store.results.set('artwork_valuations', {
      data: [
        { id: 'new', valuation_date: '2026-01-01', amount: 1200, currency: 'EUR', expert: { company_name: 'Blondeau & Cie', first_name: null, last_name: null } },
        { id: 'old', valuation_date: '2025-01-01', amount: 900, currency: 'EUR', expert: { company_name: null, first_name: 'Paul', last_name: 'Coulon' } },
      ],
      error: null,
    })
    await act(async () => root.render(<ArtworkValueSummary artworkId="work" kind="valuation" />))
    expect(container.textContent).toContain('Valuation')
    const formatted = new Intl.NumberFormat('fr-CH', { maximumFractionDigits: 2 }).format(1200)
    expect(container.textContent).toContain(`EUR ${formatted} (${formatDisplayDate('2026-01-01')}, Blondeau & Cie)`)
    const history = Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'History')!
    await act(async () => history.click())
    const dialog = document.querySelector('dialog')!
    expect(dialog.textContent).toContain('Valuation history')
    expect(dialog.textContent).toContain('Paul Coulon')
    expect(dialog.textContent).toContain('EUR 900')
  })

  it('renders nothing when there is no history', async () => {
    await act(async () => root.render(<ArtworkValueSummary artworkId="work" kind="insurance" />))
    expect(container.textContent).toBe('')
  })
})
