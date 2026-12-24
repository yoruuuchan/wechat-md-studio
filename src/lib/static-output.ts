import type { Block, Doc, InlineSeg, ListBlock } from './types'

/** The measured layout selected for export. A fresh pagination replaces it. */
export interface StaticOutput {
  revision: object
  kind: 'single' | 'cards' | 'long'
  roots: HTMLElement[]
  failedImages: readonly string[]
}

type Link = { url: string; label: string; line: number }

/** Keep links in lists, table cells and quotes on the same path as paragraphs.
 * Adjacent bold/italic runs can all belong to the very same Markdown link.
 */
function mapLinks(blocks: readonly Block[], visit: (link: Link) => boolean): Block[] {
  return blocks.map((block): Block => {
    const inline = (segs: InlineSeg[]) => {
      const out: InlineSeg[] = []
      for (let i = 0; i < segs.length; i++) {
        const url = segs[i].link
        if (!url || url.startsWith('#')) { out.push(segs[i]); continue }
        const start = i
        while (segs[i + 1]?.link === url) i++
        const runs = segs.slice(start, i + 1)
        const label = runs.map((seg) => seg.text).join('')
        out.push(...runs)
        if (!label.includes(url) && visit({ url, label, line: block.line })) {
          out.push({ text: ` (${url})` })
        }
      }
      return out
    }
    const list = (value: ListBlock): ListBlock => ({
      ...value,
      items: value.items.map((item) => ({
        ...item, parts: item.parts.map((part) => part.type === 'list'
          ? { ...part, list: list(part.list) }
          : { ...part, segs: inline(part.segs) }),
      })),
    })
    switch (block.type) {
      case 'paragraph':
      case 'quoteCard':
      case 'center': return { ...block, segs: inline(block.segs) }
      case 'quoteBox': return { ...block, paras: block.paras.map(inline) }
      case 'list': return { ...block, ...list(block) }
      case 'table': return { ...block, head: block.head.map(inline), rows: block.rows.map((row) => row.map(inline)) }
      default: return block
    }
  })
}

/** Reflow only the static preview. The Markdown and WeChat references stay intact. */
export function withVisibleUrls(doc: Doc): Doc {
  return { ...doc, blocks: mapLinks(doc.blocks, () => true) }
}

/** Only flag a real wrap between the last two glyphs of a plain CJK headline.
 * Skip hidden, decorated and unmeasurable titles instead of estimating by length.
 */
function orphanedTitle(title: HTMLElement): boolean {
  const text = title.firstChild
  if (title.childNodes.length !== 1 || !text || text.nodeType !== Node.TEXT_NODE) return false
  const value = text.textContent?.trimEnd() ?? ''
  if (!/[\u3400-\u9fff]{2}$/.test(value)) return false
  const range = title.ownerDocument.createRange()
  if (typeof range.getBoundingClientRect !== 'function') return false
  range.setStart(text, value.length - 2)
  range.setEnd(text, value.length - 1)
  const previous = range.getBoundingClientRect()
  range.setStart(text, value.length - 1)
  range.setEnd(text, value.length)
  const last = range.getBoundingClientRect()
  return last.height > 0 && previous.height > 0 && last.top - previous.top > previous.height * 0.75
}

export function inspectStaticOutput(blocks: readonly Block[], output: StaticOutput, urlsShown: boolean) {
  const figures = new Set<number>()
  const hiddenUrls = new Set<string>()
  const links: Link[] = []
  let signature = false
  let titleWrap = false
  const headingIndex = blocks.findIndex((block) => block.type === 'heading' && !block.numbered)
  const heading = blocks[headingIndex]
  const next = heading && blocks[headingIndex + 1]
  let subtitleLine: number | undefined
  for (const root of output.roots) {
    for (const figure of root.querySelectorAll<HTMLElement>('[data-reed-figure]')) {
      figures.add(Number(figure.dataset.reedFigure))
    }
    for (const el of root.querySelectorAll<HTMLElement>('[data-reed-link]')) {
      if (el.dataset.reedLink) hiddenUrls.add(el.dataset.reedLink)
    }
    const subtitle = root.querySelector('.xhs-cover-copy p, [data-slot="subtitle"]')
    if (subtitle?.textContent && next) {
      // Pagination flattens a short paragraph into a plain-text subtitle.
      if (next.type === 'paragraph' || next.type === 'center') {
        const label = next.segs.map((seg) => seg.text).join('').trim()
        if (label.toLowerCase() === subtitle.textContent.trim().toLowerCase()) subtitleLine = next.line
      } else if (next.type === 'signature' && subtitle.textContent.includes('Yoru')) signature = true
    }
    for (const el of root.querySelectorAll('.xhs-signature, .reed-long-signature')) {
      if (el.textContent?.includes('Yoru') && getComputedStyle(el).display !== 'none') signature = true
    }
    const title = root.querySelector<HTMLElement>('[data-fit-cover-title], .xhs-cover-copy h1, [data-slot="title"]')
    if (heading?.type === 'heading' && title?.textContent === heading.title && orphanedTitle(title)) titleWrap = true
  }
  if (!urlsShown && (hiddenUrls.size || subtitleLine !== undefined)) {
    const seen = new Set<string>()
    mapLinks(blocks, (link) => {
      if (!seen.has(link.url) && (hiddenUrls.has(link.url) || subtitleLine === link.line)) {
        links.push(link)
        seen.add(link.url)
      }
      return false
    })
  }
  return { figures, links, signature, titleWrap }
}
