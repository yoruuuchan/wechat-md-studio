import type { DocMeta } from './types'

/** Only edit the three fields understood by the parser. Preserve notes, custom
 * keys and their lists, the body and the source file's line endings. */
export function writeArticleInfo(source: string, values: DocMeta): string {
  const eol = source.match(/\r\n?|\n/)?.[0] ?? '\n'
  const block = source.match(/^(\s*?)---(?:\r\n?|\n)([\s\S]*?)(?:\r\n?|\n)---(?=\r\n?|\n|$)/)
  const rows: string[] = []
  let titles = false
  if (block) {
    for (const row of block[2].split(/\r\n?|\n/)) {
      const key = /^(\w[\w-]*)\s*:/.exec(row)?.[1]
      if (key) titles = key === 'titles'
      if (key === 'titles' || key === 'cover' || key === 'author' || (titles && /^\s+-\s+/.test(row))) continue
      rows.push(row)
    }
  }
  const clean = (text: string) => text.replace(/[\r\n]+/g, ' ').trim()
  const candidates = values.titles.map(clean).filter(Boolean)
  if (candidates.length) rows.push('titles:', ...candidates.map(text => '  - ' + text))
  if (clean(values.author)) rows.push('author: ' + clean(values.author))
  if (clean(values.cover)) rows.push('cover: ' + clean(values.cover))
  if (!rows.some(line => line.trim())) {
    return block ? block[1] + source.slice(block[0].length).replace(/^(?:\r\n?|\n){1,2}/, '') : source
  }
  const header = ['---', ...rows, '---'].join(eol)
  return block ? block[1] + header + source.slice(block[0].length) : header + eol + eol + source
}
