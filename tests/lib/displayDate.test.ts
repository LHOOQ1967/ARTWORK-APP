// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatDisplayDate, formatDisplayDateTime } from '@/lib/displayDate'

afterEach(() => vi.restoreAllMocks())

describe('display dates', () => {
  it('uses the browser language for date-only values', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('fr-CH')
    expect(formatDisplayDate('2026-10-16')).toBe('16.10.2026')
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US')
    expect(formatDisplayDate('2026-10-16')).toBe('10/16/2026')
  })

  it('keeps date-only values in UTC and rejects invalid dates', () => {
    expect(formatDisplayDate('2026-01-01', 'fr-CH')).toBe('01.01.2026')
    expect(formatDisplayDate('2026-02-30', 'fr-CH')).toBe('—')
    expect(formatDisplayDate(null, 'fr-CH')).toBe('—')
  })

  it('formats timestamps using the browser locale', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('fr-CH')
    const value = '2026-10-16T12:34:00Z'
    expect(formatDisplayDateTime(value)).toBe(new Intl.DateTimeFormat('fr-CH', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    }).format(new Date(value)))
  })
})
