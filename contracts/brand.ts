import { z } from 'zod'
import { editionTexts, type Editions } from './edition'

export const footerSchema = z.object({
  signature: z.boolean().optional(),
  follow: z.string().max(1000).optional(),
  image: z.string().max(2048).regex(/^(?:https?:\/\/|img:|reed-local:)[^\s<>]+$/i).optional(),
  caption: z.string().max(200).optional(),
  recommendations: z.string().max(12000).optional(),
})
export type Footer = z.infer<typeof footerSchema>

export function footerParts(footer?: Footer): string[] {
  if (!footer) return []
  const { follow, image, caption, recommendations } = footer
  const alt = (caption ?? '').replace(/[[\]\r\n\\]/g, ' ').trim()
  return [follow?.trim(), image ? '!' + '[' + alt + '](<' + image + '>)' : '', recommendations?.trim()]
    .filter((s): s is string => !!s)
}

/** Include images used only by an edition or saved footer when deciding if a file is unused. */
export function layoutTexts(layout?: { editions?: Editions, footer?: Footer } | null): string[] {
  return [...footerParts(layout?.footer), ...editionTexts(layout?.editions)]
}

export function addImageKeys(keys: Set<string>, text: string) {
  for (const m of text.matchAll(/img:([^\s)\]>]+)/g)) {
    keys.add(m[1])
    try { keys.add(decodeURIComponent(m[1])) } catch { /* Keep the literal key. */ }
  }
}
