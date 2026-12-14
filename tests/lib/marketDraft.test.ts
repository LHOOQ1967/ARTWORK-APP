import { describe, expect, it } from 'vitest'
import { loadMarketDraft, MARKET_DRAFT_KEY, MARKET_DRAFT_MAX_AGE_MS, saveMarketDraft } from '@/lib/marketDraft'

function memoryStorage() {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
    removeItem: (key: string) => { data.delete(key) },
  }
}

describe('market draft cache', () => {
  it('round-trips a draft and removes the cache when it is empty', () => {
    const storage = memoryStorage()
    saveMarketDraft(storage, { sectionForm: { title: 'Art Basel' } }, 1000)
    expect(loadMarketDraft(storage, 2000)).toEqual({ sectionForm: { title: 'Art Basel' } })
    saveMarketDraft(storage, {}, 3000)
    expect(storage.data.has(MARKET_DRAFT_KEY)).toBe(false)
  })

  it('discards expired or corrupted drafts', () => {
    const storage = memoryStorage()
    saveMarketDraft(storage, { itemForm: { label: 'x' } }, 0)
    expect(loadMarketDraft(storage, MARKET_DRAFT_MAX_AGE_MS + 1)).toBeNull()
    expect(storage.data.has(MARKET_DRAFT_KEY)).toBe(false)
    storage.data.set(MARKET_DRAFT_KEY, '{not json')
    expect(loadMarketDraft(storage)).toBeNull()
  })
})
