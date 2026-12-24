/**
 * Long-image content model.
 *
 * The engine reads Reed's semantic AST, not a second Markdown dialect. A long
 * image is one continuous page: an optional header, any number of H2 sections
 * (each with a photo group), separators, and an optional closing block after
 * the last standalone `---`.
 */
import type { Block, Doc } from './types'
import { commentRanges, isInComment } from './comments'
import { fencedRanges, isInFence } from './fences'
import { imageOnlyLine } from './parse'

export const LONG_WIDTH = 540
export const LONG_EXPORT_WIDTHS = [1080, 1440] as const
export type LongExportWidth = (typeof LONG_EXPORT_WIDTHS)[number]
export const LONG_FORMATS = ['jpg', 'png'] as const
export type LongFormat = (typeof LONG_FORMATS)[number]

export interface LongPhoto {
  src: string
  alt: string
  line: number
}

export type LongContentBlock =
  | { type: 'photos'; photos: LongPhoto[] }
  | { type: 'separator'; line: number }
  | { type: 'html'; html: string }

export interface LongSection {
  line: number
  title: string
  kicker: string
  /** The first paragraph of the section, styled as the section's introduction. */
  lede: string
  blocks: LongContentBlock[]
}

export interface LongDocument {
  /** A first-level heading or an explicit image can start a header. */
  hasHeader: boolean
  title: string
  subtitle: string
  cover: string
  coverLine?: number
  preamble: LongContentBlock[]
  sections: LongSection[]
  /** Rendered footer content; empty when there is no closing `---`. */
  footer: string
  hasFooter: boolean
}

export interface PhotoLayoutItem {
  width: number
  height: number
}

export interface PhotoRow {
  items: PhotoLayoutItem[]
  height: number
}

/** How many photos share each row: pairs, with the first photo alone when the count is odd. */
export function photoRowSizes(count: number): number[] {
  if (count <= 0) return []
  if (count === 1) return [1]
  if (count % 2 === 0) return Array.from({ length: count / 2 }, () => 2)
  return [1, ...Array.from({ length: (count - 1) / 2 }, () => 2)]
}

/**
 * Equal-height rows that fill the available width. Each image keeps its own
 * aspect ratio, so a mixed landscape/portrait pair gets two different widths
 * with one shared height. No cropping happens here.
 */
export function layoutPhotoGroup(
  aspects: readonly number[],
  contentWidth: number,
  gap: number,
): PhotoRow[] {
  const rows: PhotoRow[] = []
  let index = 0
  for (const count of photoRowSizes(aspects.length)) {
    const slice = aspects.slice(index, index + count).map((aspect) => (Number.isFinite(aspect) && aspect > 0 ? aspect : 1))
    index += count
    const available = Math.max(1, contentWidth - gap * (count - 1))
    const sum = slice.reduce((total, aspect) => total + aspect, 0)
    const height = Math.max(1, available / sum)
    rows.push({
      height: Math.round(height * 100) / 100,
      items: slice.map((aspect) => ({
        width: Math.round(height * aspect * 100) / 100,
        height: Math.round(height * 100) / 100,
      })),
    })
  }
  return rows
}

/**
 * Rough width of a heading in full-width characters: CJK counts 1, anything
 * else about half. Templates divide by it to fit a long title on one line.
 */
export function textUnits(text: string): number {
  let units = 0
  for (const char of text) units += /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(char) ? 1 : 0.55
  return Math.max(1, Math.round(units * 10) / 10)
}

/** Target width for an embedded photo: display px × export scale, never up. */
export function resampledPhotoWidth(displayWidth: number, scale: number, naturalWidth: number): number {
  return Math.max(1, Math.min(naturalWidth, Math.ceil(displayWidth * scale)))
}

function paragraphText(block: Extract<Block, { type: 'paragraph' }>): string {
  return block.segs.map((seg) => seg.text).join('').trim()
}

function isFooterLine(source: string, line: number): boolean {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  return (lines[line] ?? '').trim() === '---'
}

function photoItems(block: Extract<BuildBlock, { type: 'image' | 'gallery' | 'carousel' | 'rawPhotos' }>): LongPhoto[] {
  if (block.type === 'rawPhotos') return block.photos
  if (block.type === 'image') return [{ src: block.src, alt: block.alt, line: block.line }]
  return block.items.map((item) => ({ src: item.src, alt: item.alt, line: block.line }))
}

/**
 * Split the AST into the long-image model. `render` converts non-photo blocks
 * to HTML; photo grouping stays here so row layout can be tested without a DOM.
 */
interface RawPhotosBlock {
  type: 'rawPhotos'
  photos: LongPhoto[]
  line: number
  lineEnd: number
}

type BuildBlock = Block | RawPhotosBlock

/**
 * Runs of image-only source lines. Markdown merges these into one paragraph
 * and Reed's AST intentionally drops inline images, so the long engine reads
 * the same lines back at the source level, with the parser's own image
 * grammar, and skips lines inside code fences and HTML comments, which are
 * examples, not photos.
 */
export function scanPhotoRuns(source: string): { start: number; end: number; photos: LongPhoto[] }[] {
  const text = source.replace(/\r\n?/g, '\n')
  const fences = fencedRanges(text)
  const comments = commentRanges(text, fences)
  const lines = text.split('\n')
  const runs: { start: number; end: number; photos: LongPhoto[] }[] = []
  let current: { start: number; end: number; photos: LongPhoto[] } | null = null
  let offset = 0
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    const lineStart = offset
    offset += line.length + 1
    const hidden = isInFence(fences, lineStart) || isInComment(comments, lineStart)
    const images = hidden ? null : imageOnlyLine(line)
    if (!images) {
      if ((hidden || line.trim()) && current) { runs.push(current); current = null }
      continue
    }
    if (!current) current = { start: index, end: index + 1, photos: [] }
    for (const image of images) current.photos.push({ alt: image.alt, src: image.src, line: index })
    current.end = index + 1
  }
  if (current) runs.push(current)
  return runs
}

/**
 * Split the AST into the long-image model. `render` converts non-photo blocks
 * to HTML; `renderPhotos` builds photo-group markup for the closing block,
 * where the section photo markup is not available.
 */
export function buildLongDocument(
  doc: Doc,
  source: string,
  render: (blocks: readonly Block[]) => string,
  renderPhotos: (photos: readonly LongPhoto[]) => string = () => '',
  selectedCover?: string,
): LongDocument {
  const blocks: BuildBlock[] = [...doc.blocks]
  for (const run of scanPhotoRuns(source)) {
    const represented = blocks.some((block) => {
      if (block.type === 'image') return block.line >= run.start && block.line < run.end
      // A gallery/carousel container starts before the image-only lines it
      // holds, so its span rather than its first line proves the run is
      // accounted for. Without this the same photos were added twice: once by
      // the block and once as a raw run.
      if (block.type === 'gallery' || block.type === 'carousel') {
        return block.items.length > 0 && block.line < run.end && block.lineEnd > run.start
      }
      return false
    })
    const overlapped = blocks.some((block) =>
      block.type === 'paragraph' && block.line < run.end && block.lineEnd > run.start)
    if (represented || overlapped) continue
    blocks.push({ type: 'rawPhotos', photos: run.photos, line: run.start, lineEnd: run.end })
  }
  blocks.sort((a, b) => a.line - b.line)

  let hasHeader = Boolean(selectedCover)
  let title = ''
  let subtitle = ''
  let cover = selectedCover ?? ''
  let coverLine: number | undefined
  let start = 0
  const firstHeading = blocks.findIndex((block) => block.type === 'heading' && !block.numbered)
  if (firstHeading >= 0) {
    hasHeader = true
    const heading = blocks[firstHeading] as Extract<Block, { type: 'heading' }>
    title = heading.title.trim()
    start = firstHeading + 1
    const candidate = blocks[start]
    if (candidate?.type === 'paragraph' && paragraphText(candidate).trim().length > 0 && paragraphText(candidate).length <= 60) {
      subtitle = paragraphText(candidate)
      start++
    }
  }

  let footerAt = -1
  for (let index = blocks.length - 1; index >= start; index--) {
    const block = blocks[index]
    if (block.type === 'hr' && isFooterLine(source, block.line) && index < blocks.length - 1) {
      footerAt = index
      break
    }
  }
  const footerBlocks = footerAt >= 0 ? blocks.slice(footerAt + 1) : []
  const bodyEnd = footerAt >= 0 ? footerAt : blocks.length

  if (hasHeader) {
    // Only the chosen photo in the preamble moves into the header. A cover
    // picked from a later section also stays in its original context.
    let inPreamble = true
    for (let index = start; index < blocks.length; index++) {
      const block = blocks[index]
      if (index >= bodyEnd || (block.type === 'heading' && block.numbered)) inPreamble = false
      if (!inPreamble && !selectedCover) break
      if (block.type !== 'image' && block.type !== 'gallery' && block.type !== 'carousel' && block.type !== 'rawPhotos') continue
      const photos = photoItems(block)
      const chosen = selectedCover ? photos.find((photo) => photo.src === selectedCover) : photos[0]
      if (!chosen) continue
      cover = chosen.src
      coverLine = chosen.line
      if (!inPreamble) break
      // Replace only our local copy, never the parser's gallery/array.
      blocks[index] = {
        type: 'rawPhotos', photos: photos.filter((photo) => photo !== chosen),
        line: block.line, lineEnd: block.lineEnd,
      }
      break
    }
  }

  const preamble: LongContentBlock[] = []
  const sections: LongSection[] = []
  let section: LongSection | null = null
  let pendingHtml: Block[] = []
  let pendingPhotos: LongPhoto[] = []

  const flushHtml = () => {
    if (!pendingHtml.length) return
    const html = render(pendingHtml)
    if (section) section.blocks.push({ type: 'html', html })
    else preamble.push({ type: 'html', html })
    pendingHtml = []
  }
  const flushPhotos = () => {
    if (!pendingPhotos.length) return
    const photos = pendingPhotos
    pendingPhotos = []
    if (section) section.blocks.push({ type: 'photos', photos })
    else preamble.push({ type: 'photos', photos })
  }

  for (let index = start; index < bodyEnd; index++) {
    const block = blocks[index]
    if (block.type === 'heading' && block.numbered) {
      flushPhotos()
      flushHtml()
      section = { line: block.line, title: block.title.trim(), kicker: block.kicker.trim(), lede: '', blocks: [] }
      sections.push(section)
      continue
    }
    if (block.type === 'rawPhotos') {
      if (!block.photos.length) continue
      flushHtml()
      pendingPhotos.push(...block.photos)
      continue
    }
    if (block.type === 'image' || block.type === 'gallery' || block.type === 'carousel') {
      flushHtml()
      pendingPhotos.push(...photoItems(block))
      continue
    }
    flushPhotos()
    if (block.type === 'hr') {
      flushHtml()
      if (section) section.blocks.push({ type: 'separator', line: block.line })
      else preamble.push({ type: 'separator', line: block.line })
      continue
    }
    if (section && section.blocks.length === 0 && !section.lede && block.type === 'paragraph') {
      section.lede = render([block]).replace(/^<p(?=[\s>])/, '<p class="reed-long-lede"')
      continue
    }
    pendingHtml.push(block)
  }
  flushPhotos()
  flushHtml()

  return {
    hasHeader,
    title,
    subtitle,
    cover,
    coverLine,
    preamble,
    sections,
    footer: footerBlocks.length
      ? footerBlocks.map((block) => {
        // A QR code, logo or signature picture in the closing block is a
        // photo like any other. Image blocks and multi-image containers have
        // no renderer in the body markup, so they would silently disappear if
        // they went through `render`; give them the footer's photo-group markup
        // so they reach image preparation and the export pipeline too.
        if (block.type === 'rawPhotos') return renderPhotos(block.photos)
        if (block.type === 'image' || block.type === 'gallery' || block.type === 'carousel') {
          return renderPhotos(photoItems(block))
        }
        return render([block])
      }).join('')
      : '',
    hasFooter: footerBlocks.length > 0,
  }
}
