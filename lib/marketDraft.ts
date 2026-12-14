export const MARKET_DRAFT_KEY = 'artmuse_market_page_draft_v1'
export const MARKET_DRAFT_MAX_AGE_MS = 12 * 60 * 60 * 1000

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function loadMarketDraft<T extends object>(storage: DraftStorage, now = Date.now()): T | null {
  try {
    const raw = storage.getItem(MARKET_DRAFT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { savedAt?: unknown; draft?: unknown }
    if (
      typeof parsed.savedAt !== 'number' ||
      now - parsed.savedAt > MARKET_DRAFT_MAX_AGE_MS ||
      !parsed.draft || typeof parsed.draft !== 'object'
    ) {
      storage.removeItem(MARKET_DRAFT_KEY)
      return null
    }
    return parsed.draft as T
  } catch {
    return null
  }
}

// An empty draft removes the cache so finished or cancelled entries are never restored.
export function saveMarketDraft(storage: DraftStorage, draft: object, now = Date.now()) {
  try {
    if (Object.keys(draft).length === 0) {
      storage.removeItem(MARKET_DRAFT_KEY)
    } else {
      storage.setItem(MARKET_DRAFT_KEY, JSON.stringify({ savedAt: now, draft }))
    }
  } catch {
    // Storage can be full or unavailable; the cache is best effort.
  }
}
