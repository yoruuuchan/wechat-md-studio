import { sanitizeFavoriteIds } from './favorites'
import type { DocRecord } from './store'

export const DOC_FAVORITES_KEY = 'reed.doc-favorites.v1'

export function readDocFavorites(): string[] {
  try {
    return sanitizeFavoriteIds(JSON.parse(localStorage.getItem(DOC_FAVORITES_KEY) ?? '[]'))
  } catch {
    return []
  }
}

export function articleMatches(doc: DocRecord, query: string): boolean {
  const text = query.trim().toLowerCase()
  return !text || doc.name.toLowerCase().includes(text) ||
    (doc.contentLoaded !== false && doc.content.toLowerCase().includes(text))
}

export function articleStats(content: string) {
  // Ignore the empty metadata block that even a new article starts with.
  const body = content.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '')
  return {
    chars: body.replace(/\s/g, '').length,
    images: body.match(/!\[[^\]\n]*\]\(/g)?.length ?? 0,
  }
}
