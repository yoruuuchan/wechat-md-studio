import { footerSchema, layoutTexts } from '@contracts/brand'
import { editionsSchema, mapEditionText } from '@contracts/edition'
import { typographySchema } from '@contracts/typography'
import { z } from 'zod'
import { isSafeColor } from './card-template-format'
import { parseMarkdown } from './parse'
import { isPublicCardTemplateId } from './public-card-templates'
import { ReedError, reedImageRef } from './reed-assets'
import { collectMaterials, locateImage } from './render'

/** Never serialize a DocRecord, settings, credentials or template registry wholesale. */
export interface ReedSource {
  name: string
  content: string
  layout?: unknown
  contentLoaded?: boolean
  bodyState?: string
}

const key = z.string().max(160).regex(/^[\w.-]+$/).refine((value) => !Object.hasOwn(Object.prototype, value))
const slot = z.string().max(100).regex(/^--[\w-]+$/)
const pick = z.object({
  colors: z.record(key, z.record(slot, z.string().max(100).refine(isSafeColor))),
  fonts: z.record(slot, z.discriminatedUnion('source', [
    z.object({ source: z.literal('builtin'), family: z.string().max(180) }),
    z.object({ source: z.literal('user'), id: key }),
  ])),
})
const signature = z.string().max(4096)
const layout = z.object({
  themeId: z.string().max(200).optional(),
  sig: z.object({ layout: signature, proof: signature, review: signature }).optional(),
  card: z.object({ template: key, ratio: z.string().max(16), background: key }).optional(),
  long: z.object({ template: key, variant: key, width: z.number(), format: key }).optional(),
  picks: z.record(key, pick).optional(),
  typography: typographySchema.optional(),
  footer: footerSchema.optional(),
  editions: editionsSchema.optional(),
}).transform((value) => {
  if (value.picks) {
    // Older sessions may hold picks for every template on this device.
    const used = [value.card?.template, value.long?.template]
    value.picks = Object.fromEntries(Object.entries(value.picks).filter(([id]) => used.includes(id)))
  }
  return value
})

export const documents = z.array(z.object({
  name: z.string().max(200),
  content: z.string().max(2_000_000),
  layout: layout.optional(),
})).min(1).max(10_000)

export type ReedDocument = z.infer<typeof documents>[number]

function templatesOf(doc: ReedSource): string[] {
  const value = doc.layout as ReedDocument['layout']
  return [value?.card?.template, value?.long?.template].filter((id): id is string =>
    typeof id === 'string' && id.startsWith('custom.') && !isPublicCardTemplateId(id))
}

export function hasReedTemplates(docs: readonly ReedSource[]): boolean {
  return docs.some((doc) => templatesOf(doc).length > 0)
}

function materials(content: string) {
  return content.includes('![') ? collectMaterials(parseMarkdown(content)) : []
}

export function resources(docs: ReedDocument[]) {
  const images = new Set<string>()
  const templates = new Set<string>()
  for (const doc of docs) {
    for (const id of templatesOf(doc)) templates.add(id)
    const items = [doc.content, ...new Set(layoutTexts(doc.layout))].flatMap(materials)
    if (items.length > 2048) throw new ReedError('limit')
    for (const { src } of items) {
      if (src && !src.startsWith('data:')) images.add(src)
    }
  }
  return { images, templates }
}

/** Only replace image destinations. Text, notes, fenced examples and titles stay intact. */
export function restoreReferences(
  doc: ReedDocument, images: ReadonlyMap<string, string>, templates: ReadonlyMap<string, string>,
): void {
  const value = doc.layout
  if (value) {
    for (const option of [value.card, value.long]) {
      if (option) option.template = templates.get(option.template) ?? option.template
    }
    if (value.picks) {
      value.picks = Object.fromEntries(Object.entries(value.picks)
        .map(([id, entry]) => [templates.get(id) ?? id, entry]))
    }
  }
  if (!images.size) return
  const mapText = (text: string) => rewriteImageDestinations(text, images)
  doc.content = mapText(doc.content)
  if (value) Object.assign(value, rewriteLayoutImages(value, images))
}

export function rewriteLayoutImages<T extends Pick<NonNullable<ReedDocument['layout']>, 'editions' | 'footer'>>(
  value: T, images: ReadonlyMap<string, string>,
): T {
  const address = (src: string) => images.get(src) ?? src
  const text = (s: string) => rewriteImageDestinations(s, images)
  const next = { ...value }
  if (value.editions) next.editions = mapEditionText(value.editions, text, address)
  if (value.footer) {
    const f = value.footer
    next.footer = { ...f, image: f.image && address(f.image), follow: f.follow && text(f.follow),
      recommendations: f.recommendations && text(f.recommendations) }
  }
  return next
}

export function rewriteImageDestinations(content: string, images: ReadonlyMap<string, string>) {
  const replacements = []
  for (const item of materials(content)) {
    const target = images.get(item.src)
    if (!target) continue
    const span = locateImage(content, item.alt, item.occurrence)
    if (!span) throw new ReedError('invalid')
    const dest = /^(\s*<?)([^\s>]+)/.exec(content.slice(span.openEnd, span.end))
    if (!dest) throw new ReedError('invalid')
    const ref = reedImageRef(item.src)
    if (dest[2] !== item.src && (!ref || reedImageRef(dest[2]) !== ref)) throw new ReedError('invalid')
    const from = span.openEnd + dest[1].length
    replacements.push({ from, to: from + dest[2].length, target })
  }
  let text = ''
  let cursor = 0
  for (const { from, to, target } of replacements) {
    text += content.slice(cursor, from) + target
    cursor = to
  }
  content = text + content.slice(cursor)
  if (content.length > 2_000_000) throw new ReedError('limit')
  return content
}
