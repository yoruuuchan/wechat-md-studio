import { footerParts } from '@contracts/brand'
import type { ArticleLayout } from '@contracts/article-layout'
import type { EditionMode } from '@contracts/edition'
import { parseMarkdown } from './parse'
import { projectEdition } from './edition'

/** The editable platform text excludes brand furniture. Append it to the WeChat
 * rendition only. Keeping the two parses separate also protects an unfinished
 * fenced block from swallowing the footer. */
export function publication(source: string, mode: EditionMode, layout?: Pick<ArticleLayout, 'editions' | 'footer'>) {
  const edition = projectEdition(source, mode, layout?.editions)
  const doc = parseMarkdown(edition.source)
  const footer = mode === 'wechat' && edition.source.trim() ? layout?.footer : undefined
  const extra = footerParts(footer)
  if (footer?.signature && !doc.blocks.some(b => b.type === 'signature')) extra.unshift('@signature')
  if (!extra.length) return { ...edition, doc, footerLine: Infinity }
  const footerLine = edition.source.split(/\r\n?|\n/).length + 1
  const suffix = extra.join('\n\n')
  const blocks = parseMarkdown(suffix).blocks.map(b => ({ ...b, line: b.line + footerLine, lineEnd: b.lineEnd + footerLine }))
  return { ...edition, doc: { ...doc, blocks: [...doc.blocks, ...blocks] }, footerLine }
}
