import { articleLayoutSchema, type ArticleLayout } from '@contracts/article-layout'
import { DEFAULT_CARD_OPTIONS, loadCardOptions } from './card-options'
import { DEFAULT_LONG_OPTIONS, loadLongOptions } from './long-options'
import { loadTemplateCustomStore, normalizeTemplateCustomStore } from './template-custom'
import type { AppSettings, DocRecord } from './store'
import { t } from './i18n'

export type { ArticleLayout }
const DEFAULT_KEY = 'reed.layout.defaults.v1'

export function readLayout(input: unknown): ArticleLayout | undefined {
  const result = articleLayoutSchema.safeParse(input)
  if (!result.success) return
  const layout = result.data
  layout.picks = normalizeTemplateCustomStore(layout.picks)
  return layout
}

/** The previous global settings are no longer mutated when a document changes. */
export function previousLayout(settings: Pick<AppSettings, 'themeId' | 'sig'>): ArticleLayout {
  return {
    themeId: settings.themeId,
    sig: settings.sig,
    card: loadCardOptions() ?? DEFAULT_CARD_OPTIONS,
    long: loadLongOptions() ?? DEFAULT_LONG_OPTIONS,
    picks: loadTemplateCustomStore(),
  }
}

export function newLayout(settings: Pick<AppSettings, 'themeId' | 'sig'>): ArticleLayout {
  try {
    const saved = readLayout(JSON.parse(localStorage.getItem(DEFAULT_KEY) ?? 'null'))
    if (saved) return saved
  } catch { /* A private window may not have local storage. */ }
  const layout = previousLayout(settings)
  if (Object.values(layout.sig).every(value => value === 'Yoru')) {
    layout.sig = { layout: '', proof: '', review: '' }
  }
  return layout
}

// Never transfer article text, sharing state or the import permission flag to a new draft.
export function reusableLayout(layout: ArticleLayout): ArticleLayout {
  const { themeId, card, long, picks, sig, footer, typography } = layout
  return structuredClone({ themeId, card, long, sig, footer, typography,
    picks: Object.fromEntries(Object.entries(picks).filter(([key]) => key === card.template || key === long.template)),
  })
}

export function applyBrand(layout: ArticleLayout, preset: ArticleLayout): ArticleLayout {
  return { ...reusableLayout(preset), editions: layout.editions, manualDiagrams: layout.manualDiagrams }
}

export function saveLayoutDefault(layout: ArticleLayout) {
  localStorage.setItem(DEFAULT_KEY, JSON.stringify(reusableLayout(layout)))
}

export function suggestedName(content: string): string {
  const body = content.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '').replace(/<!--[\s\S]*?-->/g, '')
  const title = body.match(/^#{1,6}[ \t]+(.+)/m)?.[1] ?? body.match(/^(?!\s*(?:!\[|:::|@signature|---|```))[^\n]*\S.*$/m)?.[0] ?? ''
  return Array.from(title.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/(\*\*|==|~~|__)/g, '')
    .replace(/^\s*(?:[-*+>]\s+|[A-Z0-9 ]+\s*\|\s*)/, '').trim()).slice(0, 60).join('')
}

export function updateArticle(doc: DocRecord, patch: Partial<DocRecord>): DocRecord {
  const next = { ...doc, ...patch, updatedAt: Date.now() }
  if (patch.name !== undefined) next.autoName = false
  else if (patch.content !== undefined && (doc.autoName ?? (!doc.name || doc.name === t('common.unnamedDoc')))) {
    next.autoName = true
    next.name = suggestedName(patch.content) || t('common.unnamedDoc')
  }
  return next
}
