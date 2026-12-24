import { z } from 'zod'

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
  manualDiagrams: z.boolean().optional(),
}).refine(v => JSON.stringify(v).length <= 65536)

export type ArticleLayout = z.infer<typeof articleLayoutSchema>

/** Keep old article and external editor tokens stable until a layout is actually saved. */
export function documentPayload(name: string, content: string, layout?: ArticleLayout | null): string {
  return layout == null ? `mopai-document-v2\0${name}\0${content}`
    : 'reed-document-v3\0' + JSON.stringify([name, content, layout], (_key, value) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return value
      return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
    })
}
