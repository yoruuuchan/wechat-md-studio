import { previewOnlyHtml } from './reed-preview'
// Adapted from https://github.com/woodti/mopai (MIT); see LICENSES/woodti-mopai-LICENSE.txt.
import type { Block, Doc, InlineSeg, ListBlock, SignatureConfig } from './types'
import { isReedLocal } from './reed-assets'
import { scanPhotoRuns } from './long-image'
import type { DiagramResolver, ImageResolver, MathResolver } from './render'
import { esc } from './theme-kit'
import { t } from './i18n'
import { cardMetrics, type CardBackground, type CardTemplateId } from './cards'
import { applyTemplateCustomVars } from './template-custom'

export function inline(segs: InlineSeg[]): string {
  return segs.map((seg) => {
    if (seg.text === '\n') return '<br>'
    let text = esc(seg.text)
    if (seg.code) text = `<code>${text}</code>`
    if (seg.bold) text = `<strong>${text}</strong>`
    if (seg.mark) text = `<mark>${text}</mark>`
    if (seg.italic) text = `<em>${text}</em>`
    if (seg.strike) text = `<del>${text}</del>`
    if (seg.link) text = `<span class="xhs-link" data-reed-link="${esc(seg.link)}">${text}</span>`
    return text
  }).join('')
}

export function listHtml(list: ListBlock): string {
  const tag = list.ordered ? 'ol' : 'ul'
  return `<${tag}${list.ordered ? ` start="${list.start}"` : ''}>${list.items.map((item, i) =>
    `<li${list.ordered ? ` value="${list.start + i}"` : ''}>${item.parts.map((part) =>
      part.type === 'list' ? listHtml(part.list) : `<p>${inline(part.segs)}</p>`,
    ).join('')}</li>`,
  ).join('')}</${tag}>`
}

/** The static renderers own these outer tags. Split fragments clone the tag
 * and retain the same block anchor, including on later pages. */
export function withSourceLine(html: string, line: number): string {
  return html.replace(/^<\w+/, `$& data-reed-line="${line}"`)
}

/** Reuse the title area of a custom cover. A template without a suitable
 * title area uses the built-in photo layout instead of losing the image. */
export function insertCoverImage(fragment: DocumentFragment, imageHtml: string): boolean {
  const box = fragment.querySelector<HTMLElement>('[data-fit-box], .xhs-cover-copy')
  const title = box?.querySelector<HTMLElement>('[data-fit-cover-title], h1')
  if (!box || !title) return false
  title.dataset.fitCoverTitle = ''
  const photo = document.createElement('div')
  photo.className = 'xhs-cover-photo'
  photo.innerHTML = imageHtml
  box.prepend(photo)
  // Use the template's free space above and below its text for the photo.
  box.style.marginBlock = 'auto'
  return true
}

/** A second presentation of Reed's semantic AST, never a second Markdown parser. */
export function renderCardArticle(doc: Doc, options: {
  source: string
  cover?: string
  height: number
  template: CardTemplateId
  /** CSS key for `data-template`; runtime metrics still come from `template`. */
  renderTemplate?: string
  /** Unique uploaded-template id used by the scoped stylesheet. */
  templateSource?: string
  background: CardBackground
  accent: string
  dark: boolean
  sig: SignatureConfig
  resolveImage: ImageResolver
  resolveMath: MathResolver
  resolveDiagram: DiagramResolver
  /** Reader's colour / font picks; pagination must measure with them. */
  customVars?: Readonly<Record<string, string>>
}): HTMLElement {
  const root = document.createElement('section')
  const metrics = cardMetrics(options.template)
  root.className = 'xhs-body'
  root.dataset.template = options.renderTemplate ?? options.template
  if (options.templateSource) root.dataset.cardTemplateSource = options.templateSource
  root.dataset.variant = options.background
  root.style.width = `${metrics.contentWidth}px`
  root.style.setProperty('--xhs-accent', options.accent)
  applyTemplateCustomVars(root, options.customVars ?? {})
  root.dataset.night = String(options.dark)
  const lines = options.source.replace(/\r\n?/g, '\n').split('\n')
  const maxImageHeight = Math.floor((options.height - metrics.padTop - metrics.padBottom) * 0.72)
  const image = (src: string, alt: string, occurrence?: number) => `<figure${occurrence ? ` data-reed-figure="${occurrence}"` : ''}>${src
    ? `<img src="${esc(options.resolveImage(src))}" alt="${esc(alt)}" style="max-height:${maxImageHeight}px">`
    : `<p class="xhs-placeholder">${esc(t('theme.pendingImage'))}</p>`
  }${alt ? `<figcaption>${esc(alt)}</figcaption>` : ''}</figure>`
  // Numbered headings are useful to templates that print a section index. The
  // attributes are presentation-only and do not affect the parsed docs.
  let headingNumber = 0
  let subheadingNumber = 0
  const render = (block: Block) => {
    switch (block.type) {
      case 'paragraph': return `<p>${inline(block.segs)}</p>`
      case 'heading': {
        const tag = block.numbered ? 'h2' : 'h1'
        const number = block.numbered ? ` data-card-number="${++headingNumber}"` : ''
        if (block.numbered) subheadingNumber = 0
        return `<${tag}${number}>${block.kicker ? `<small>${esc(block.kicker)} · </small>` : ''}${esc(block.title)}</${tag}>`
      }
      case 'subheading': return `<h3 data-card-number="${headingNumber}.${++subheadingNumber}">${esc(block.title)}</h3>`
      case 'center': return `<p class="xhs-center">${inline(block.segs)}</p>`
      case 'quoteCard': return `<blockquote><p>${inline(block.segs)}</p></blockquote>`
      case 'quoteBox': return `<blockquote>${block.paras.map((p) => `<p>${inline(p)}</p>`).join('')}</blockquote>`
      case 'list': return listHtml(block)
      case 'table': {
        const cell = (tag: string, segs: InlineSeg[], i: number) =>
          `<${tag} style="text-align:${block.align[i] ?? 'left'}">${inline(segs)}</${tag}>`
        return `<table><thead><tr>${block.head.map((c, i) => cell('th', c, i)).join('')}</tr></thead><tbody>${block.rows.map((row) =>
          `<tr>${row.map((c, i) => cell('td', c, i)).join('')}</tr>`,
        ).join('')}</tbody></table>`
      }
      case 'code': {
        if (block.lang.split(/\s/)[0] === 'mermaid') {
          const src = options.resolveDiagram(block.code)
          if (src) return image(src, block.lang.slice('mermaid'.length).trim())
        }
        return `<pre><code>${esc(block.code)}</code></pre>`
      }
      case 'image': return image(block.src, block.alt, block.occurrence)
      // A static card presents every image; a horizontal carousel cannot be
      // swiped inside a PNG. Separate figures also give pagination useful units.
      case 'carousel':
      case 'gallery': return block.items.map((item) =>
        withSourceLine(image(item.src, item.alt, item.occurrence), block.line)).join('')
      case 'math': return `<div class="xhs-math">${options.resolveMath(block.tex, block.display) ?? `<pre>${esc(block.tex)}</pre>`}</div>`
      case 'signature': return `<p class="xhs-signature">${Object.values(options.sig).filter(Boolean).map(esc).join(' · ')}</p>`
      case 'hr': return lines[block.line]?.trim() === '---' ? '<hr data-card-break>' : '<hr>'
    }
  }
  root.innerHTML = previewOnlyHtml(doc.blocks.map((block) => {
    const html = render(block)
    return block.type === 'carousel' || block.type === 'gallery' ? html : withSourceLine(html, block.line)
  }).join(''))
  // Reuse the exact body image when possible. An independent cover goes through
  // the same decoder, local-image lookup and failure reporting before pagination.
  if (options.cover) {
    const src = options.resolveImage(options.cover)
    let chosen = Array.from(root.querySelectorAll<HTMLImageElement>('figure img')).find((img) =>
      (img.dataset.reedLocal ?? img.getAttribute('src')) === src)
    if (!chosen) {
      // Adjacent image-only lines may have no standalone block in the AST.
      const photo = scanPhotoRuns(options.source).flatMap(run => run.photos)
        .find(item => item.src === options.cover)
      chosen = document.createElement('img')
      chosen.setAttribute(isReedLocal(src) ? 'data-reed-local' : 'src', src)
      if (photo) chosen.dataset.reedLine = String(photo.line)
      chosen.alt = photo?.alt ?? ''
      root.append(chosen)
    }
    chosen.dataset.cardCover = ''
  }
  return root
}
