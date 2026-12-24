import type { Edition, EditionEdit, EditionMode, Editions } from '@contracts/edition'
import { imageOnlyLine, parseMarkdown } from './parse'
import { scanPhotoRuns } from './long-image'

export { applyWholeEdition } from '@contracts/edition'
export type { Edition, EditionEdit, EditionMode, Editions } from '@contracts/edition'

export interface EditionProjection {
  source: string
  changed: boolean
  stale: boolean
  cover?: string
}

type Override = Pick<EditionEdit, 'replacement' | 'hidden' | 'breakBefore'>

export interface EditionRow {
  line: number
  lineEnd: number
  anchor: Omit<EditionEdit, keyof Override>
  edit?: EditionEdit
  start?: number
  end?: number
}

const lf = (source: string) => source.replace(/\r\n?/g, '\n')

// Match parseMarkdown's front matter without shifting any source line.
function photoRuns(markdown: string) {
  const body = lf(markdown).replace(/^\s*---\n[\s\S]*?\n---\n?/, meta => meta.replace(/[^\n]/g, ''))
  return scanPhotoRuns(body)
}

/** Match exact Markdown, never a line number or the closest-looking paragraph.
 * A duplicate additionally needs its original multiplicity and neighbours.
 */
function sourceRows(source: string, lines: string[], edits: EditionEdit[]) {
  const blocks = parseMarkdown(source).blocks
  const title = blocks.find(block => block.type === 'heading' && !block.numbered)
  const spans = blocks.map(({ line, lineEnd }) => ({ line, lineEnd }))
  // Long images also recognise adjacent photos that Markdown folds into one
  // paragraph. Include those source lines without splitting a gallery or fence.
  if (source.includes('![')) {
    let index = 0
    for (const run of photoRuns(source)) {
      for (let line = run.start; line < run.end; line++) {
        while (index < blocks.length && blocks[index].lineEnd <= line) index++
        if (blocks[index]?.line <= line || !imageOnlyLine(lines[line])) continue
        spans.push({ line, lineEnd: line + 1 })
      }
    }
    spans.sort((a, b) => a.line - b.line)
  }

  const rows: EditionRow[] = []
  const byText = new Map<string, EditionRow[]>()
  for (const { line, lineEnd } of spans) {
    // Some Markdown list tokens include the trailing blank separator.
    let end = Math.min(lineEnd, lines.length)
    while (end > line + 1 && !lines[end - 1].trim()) end--
    const original = lines.slice(line, end).join('\n')
    if (!original || (rows.at(-1)?.lineEnd ?? 0) > line) continue
    const matches = byText.get(original) ?? []
    const row = { line, lineEnd: end, anchor: { original, occurrence: matches.length + 1, count: 1 } }
    matches.push(row)
    byText.set(original, matches)
    rows.push(row)
  }
  rows.forEach(({ anchor }, index) => {
    anchor.count = byText.get(anchor.original)!.length
    if (anchor.count > 1) {
      anchor.before = rows[index - 1]?.anchor.original
      anchor.after = rows[index + 1]?.anchor.original
    }
  })
  const conflicts: EditionEdit[] = []
  for (const edit of edits) {
    const row = byText.get(edit.original)?.[edit.occurrence - 1]
    if (!row || row.line === title?.line || row.edit || row.anchor.count !== edit.count ||
      (edit.count > 1 && (row.anchor.before !== edit.before || row.anchor.after !== edit.after))) {
      conflicts.push(edit)
    } else row.edit = edit
  }
  return {
    rows, conflicts, titleRow: rows.find(row => row.line === title?.line),
    originalTitle: title?.type === 'heading' ? title.title : '',
  }
}

export function editionImages(markdown: string): { src: string; alt: string }[] {
  if (!markdown.includes('![')) return []
  const seen = new Set<string>()
  const images = []
  for (const { photos } of photoRuns(markdown)) {
    for (const { src, alt } of photos) {
      if (!/^(?:img:|reed-local:|(?:https?:)?\/\/)[^\s<>]+$/i.test(src) || seen.has(src)) continue
      seen.add(src)
      images.push({ src, alt })
    }
  }
  return images
}

/** Edit a single row without replacing another platform or its neighbours. */
export function editEditionRow(edition: Edition, row: EditionRow, change: Override): Edition {
  const edits = (edition.edits ?? []).filter(edit => edit !== row.edit)
  const next = { ...row.edit, ...change }
  const edit: EditionEdit = { ...row.anchor }
  if (next.replacement !== undefined && next.replacement !== row.anchor.original) edit.replacement = next.replacement
  if (next.hidden) edit.hidden = true
  if (next.breakBefore) edit.breakBefore = true
  if (edit.hidden || edit.breakBefore || edit.replacement !== undefined) edits.push(edit)
  return { ...edition, edits }
}

/** Drop empty state entirely so a reset keeps genuinely old documents intact. */
export function replaceEdition(editions: Editions | undefined, mode: EditionMode, edition: Edition): Editions | undefined {
  const result = { ...editions }
  const next: Edition = {}
  if (edition.whole) next.whole = edition.whole
  if (edition.edits?.length) next.edits = edition.edits
  if (edition.cover) next.cover = edition.cover
  if (edition.title?.trim()) {
    next.title = edition.title.trim()
    if (edition.titleOriginal !== undefined) next.titleOriginal = edition.titleOriginal
  }
  if (edition.ending?.trim()) next.ending = edition.ending
  if (Object.keys(next).length) result[mode] = next
  else delete result[mode]
  return Object.keys(result).length ? result : undefined
}

/** Keep the original Markdown between blocks, including front matter, editor
 * notes and empty lines. A replacement can yield several preview blocks. Each
 * still selects the one source block that owns it.
 */
export function inspectEdition(source: string, mode: EditionMode, edition: Edition = {}) {
  const base = edition.whole?.source ?? source
  const normalized = lf(base)
  const lines = normalized.split('\n')
  const { rows, conflicts, titleRow, originalTitle } = sourceRows(normalized, lines, edition.edits ?? [])
  const wholeChanged = Boolean(edition.whole && lf(edition.whole.base) !== lf(source))
  const titleChanged = Boolean(edition.title && edition.titleOriginal !== undefined && edition.titleOriginal !== originalTitle)
  const heading = titleChanged ? '' : edition.title?.trim()
  const output: string[] = []
  const sourceLines: (number | undefined)[] = []
  const put = (line: string, index?: number) => {
    output.push(line)
    sourceLines.push(edition.whole ? undefined : index)
  }
  let cursor = 0
  const copyUntil = (end: number) => {
    while (cursor < end) {
      put(lines[cursor], cursor)
      cursor++
    }
  }
  let titleLine: number | undefined
  if (heading && !titleRow) {
    copyUntil(rows[0]?.line ?? lines.length)
    if (!rows.length && output.at(-1)?.trim()) put('')
    titleLine = output.length
    put('# ' + heading)
    put('')
  }
  let hasBody = titleLine !== undefined
  let removedStart = false
  for (const row of rows) {
    copyUntil(row.line)
    const edit = row.edit
    // A card separator exposed by hiding the first section can otherwise
    // turn all content up to the next separator into front matter.
    if (edit?.hidden || (removedStart && !hasBody && (edit?.replacement ?? row.anchor.original).trim() === '---')) {
      if (!hasBody) removedStart = true
      cursor = row.lineEnd
      if (output.at(-1)?.trim()) put('')
      continue
    }
    if (mode === 'cards' && edit?.breakBefore && hasBody) {
      if (output.at(-1)?.trim()) put('')
      put('---', row.line)
      put('')
    }
    row.start = output.length
    if (row === titleRow) titleLine = row.start
    const replacement = row === titleRow && heading ? '# ' + heading : edit?.replacement
    if (replacement !== undefined) {
      for (const line of lf(replacement).split('\n')) put(line, row.line)
      cursor = row.lineEnd
    } else copyUntil(row.lineEnd)
    row.end = output.length
    if ((replacement ?? row.anchor.original).trim()) hasBody = true
    else if (!hasBody) removedStart = true
  }
  copyUntil(lines.length)
  let endingLine: number | undefined
  if (edition.ending?.trim()) {
    if (output.at(-1)?.trim()) put('')
    endingLine = output.length
    for (const line of lf(edition.ending).split('\n')) put(line)
  }
  const text = output.join('\n') === normalized ? base : output.join(base.match(/\r\n?|\n/)?.[0] ?? '\n')
  const coverChanged = Boolean(edition.cover && !editionImages(text).some(image => image.src === edition.cover))
  const projection: EditionProjection = {
    source: text,
    changed: Boolean(edition.whole || edition.title?.trim() || edition.ending?.trim() || edition.edits?.length || edition.cover),
    stale: wholeChanged || titleChanged || coverChanged || conflicts.length > 0,
    ...(edition.cover && !coverChanged ? { cover: edition.cover } : {}),
  }
  return {
    projection, rows, sourceLines, titleRow, titleLine, endingLine, originalTitle,
    conflicts, wholeChanged, titleChanged, coverChanged,
  }
}

export function projectEdition(source: string, mode: EditionMode, editions?: Editions): EditionProjection {
  const edition = editions?.[mode]
  if (!edition) return { source, changed: false, stale: false }
  return inspectEdition(source, mode, edition).projection
}

/** A synthetic line or a whole rewrite has no reliable location in the source. */
export function editionSourceLine(source: string, mode: EditionMode, editions: Editions | undefined, line: number) {
  const edition = editions?.[mode]
  if (!edition) return line
  return inspectEdition(source, mode, edition).sourceLines[line]
}
