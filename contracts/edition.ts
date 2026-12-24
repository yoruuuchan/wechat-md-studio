import { z } from 'zod'

const markdown = z.string().max(2_000_000)
const blockEditSchema = z.object({
  original: markdown.min(1),
  occurrence: z.number().int().positive(),
  count: z.number().int().positive(),
  before: markdown.optional(),
  after: markdown.optional(),
  replacement: markdown.optional(),
  hidden: z.boolean().optional(),
  breakBefore: z.boolean().optional(),
}).refine(edit => edit.occurrence <= edit.count)

const editionSchema = z.object({
  whole: z.object({ base: markdown, source: markdown }).optional(),
  edits: z.array(blockEditSchema).max(10_000).optional(),
  title: z.string().max(2000).regex(/^[^\r\n]+$/).optional(),
  titleOriginal: markdown.optional(),
  ending: markdown.optional(),
  cover: z.string().max(8192).regex(/^(?:img:|reed-local:|(?:https?:)?\/\/)[^\s<>]+$/i).optional(),
})

export const editionsSchema = z.object({
  wechat: editionSchema.optional(), cards: editionSchema.optional(), long: editionSchema.optional(),
}).refine(value => JSON.stringify(value).length <= 16_000_000)
export type Editions = z.infer<typeof editionsSchema>
export type Edition = z.infer<typeof editionSchema>
export type EditionEdit = z.infer<typeof blockEditSchema>
export type EditionMode = keyof Editions

/** A whole rewrite replaces this edition only. Keep the exact source for
 * change detection, including after portable image references are rewritten.
 */
export function applyWholeEdition(
  source: string, mode: EditionMode, editions: Editions | undefined, markdown: string,
): Editions {
  return { ...editions, [mode]: { whole: { base: source, source: markdown } } }
}

/** Visit Markdown separately from the cover, which is a raw image destination.
 * Include anchors so a portable import cannot orphan edits to an image block.
 */
export function mapEditionText(editions: Editions, markdownFn: (s: string) => string, imageFn: (s: string) => string): Editions
export function mapEditionText(editions: Editions | undefined, markdownFn: (s: string) => string, imageFn: (s: string) => string): Editions | undefined
export function mapEditionText(
  editions: Editions | undefined, markdownFn: (s: string) => string, imageFn: (s: string) => string,
): Editions | undefined {
  if (!editions) return
  const result: Editions = {}
  for (const mode of ['wechat', 'cards', 'long'] as const) {
    const current = editions[mode]
    if (!current) continue
    const next = { ...current }
    if (current.whole) next.whole = { base: markdownFn(current.whole.base), source: markdownFn(current.whole.source) }
    if (current.edits) next.edits = current.edits.map(edit => {
      const mapped = { ...edit, original: markdownFn(edit.original) }
      for (const key of ['before', 'after', 'replacement'] as const) {
        if (edit[key] !== undefined) mapped[key] = markdownFn(edit[key])
      }
      return mapped
    })
    for (const key of ['title', 'titleOriginal', 'ending'] as const) {
      if (current[key] !== undefined) next[key] = markdownFn(current[key])
    }
    if (current.cover) next.cover = imageFn(current.cover)
    result[mode] = next
  }
  return result
}

/** Existing document image collectors can consume each string as Markdown. */
export function editionTexts(editions?: Editions): string[] {
  const texts: string[] = []
  mapEditionText(editions, text => { texts.push(text); return text }, src => {
    texts.push(`![](<${src}>)`)
    return src
  })
  return texts
}
