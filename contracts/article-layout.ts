import { z } from 'zod'
import { footerSchema } from './brand'
import { typographySchema } from './typography'
import { editionsSchema } from './edition'

const text = z.string().max(250)
const key = z.string().min(1).max(200).refine(k => !['__proto__', 'prototype', 'constructor'].includes(k))
const font = z.discriminatedUnion('source', [
  z.object({ source: z.literal('builtin'), family: text }),
  z.object({ source: z.literal('user'), id: text }),
])
const picks = z.record(key, z.object({
  colors: z.record(key, z.record(key, text)),
  fonts: z.record(key, font),
}))

/** Only declarative choices. Template code, font bytes and UI preferences stay out of documents. */
export const articleLayoutSchema = z.object({
  themeId: key,
  sig: z.object({ layout: text, proof: text, review: text }),
  card: z.object({ ratio: z.enum(['3:4', '1:1', '9:16']), template: key, background: text }),
  long: z.object({ template: key, variant: text, width: z.union([z.literal(1080), z.literal(1440)]), format: z.enum(['jpg', 'png']) }),
  picks,
  typography: typographySchema.optional(),
  footer: footerSchema.optional(),
  editions: editionsSchema.optional(),
  manualDiagrams: z.boolean().optional(),
}).refine(v => JSON.stringify({ ...v, editions: undefined, footer: undefined, typography: undefined }).length <= 65536
  && (!v.editions || JSON.stringify(v.editions).length <= 16_000_000))

export type ArticleLayout = z.infer<typeof articleLayoutSchema>

function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry
    return Object.fromEntries(Object.keys(entry).sort().map(key => [key, entry[key]]))
  })
}

export function sameLayout(a?: ArticleLayout | null, b?: ArticleLayout | null): boolean {
  return a === b || stableJson(a ?? null) === stableJson(b ?? null)
}

/** Keep old article and external editor tokens stable until a layout is actually saved. */
export function documentPayload(name: string, content: string, layout?: ArticleLayout | null): string {
  return layout == null ? 'mopai-document-v2\0' + name + '\0' + content
    : 'reed-document-v3\0' + stableJson([name, content, layout])
}
