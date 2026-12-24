import { z } from 'zod'
import { articleLayoutSchema } from '@contracts/article-layout'
import { layoutTexts } from '@contracts/brand'
import { reusableLayout, type ArticleLayout } from './article-layout'

const library = z.object({
  brands: z.array(z.object({ name: z.string().min(1).max(60), layout: articleLayoutSchema })),
  snippets: z.array(z.object({ name: z.string().min(1).max(60), text: z.string().min(1).max(12000) })),
})
export type BrandLibrary = z.infer<typeof library>
export const BRAND_KEY = 'reed.brands.v1'

// Throw on read failure so a transient error cannot replace a library with an empty one.
export function readBrands(): BrandLibrary {
  const raw = localStorage.getItem(BRAND_KEY)
  return raw ? library.parse(JSON.parse(raw)) : { brands: [], snippets: [] }
}

export function writeBrandEntry(kind: 'brands' | 'snippets', name: string, value?: ArticleLayout | string) {
  const current = readBrands()
  const entries = current[kind].filter(item => item.name !== name)
  const item = typeof value === 'string' ? { name, text: value } : value ? { name, layout: reusableLayout(value) } : null
  const next = library.parse({ ...current, [kind]: item ? [item, ...entries] : entries })
  localStorage.setItem(BRAND_KEY, JSON.stringify(next))
  return next
}

export function savedBrandTexts() {
  const { brands, snippets } = readBrands()
  const saved = localStorage.getItem('reed.layout.defaults.v1')
  return [
    ...brands.flatMap(item => layoutTexts(item.layout)),
    ...snippets.map(item => item.text),
    ...(saved ? layoutTexts(articleLayoutSchema.parse(JSON.parse(saved))) : []),
  ]
}
