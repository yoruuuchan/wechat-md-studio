import type { Typography } from '@contracts/typography'
import { esc, type Theme } from './theme-kit'
import { ext, type ExtendedTheme } from './theme-fallbacks'

type Declarations = Record<string, string | undefined>

const px = (value?: number) => value === undefined ? undefined : `${value}px`

// Do not leave conflicting shorthand and longhand declarations for the
// clipboard importer. Preserve horizontal margins, including asymmetric ones.
function mergeMargins(declarations: string[], css: Declarations) {
  if (!css['margin-top'] && !css['margin-bottom']) return declarations
  const sides = ['margin-top', 'margin-right', 'margin-bottom', 'margin-left']
  let margins = ['0', '0', '0', '0']
  const rest = declarations.filter(decl => {
    const [name, value = ''] = decl.split(':').map(part => part.trim())
    if (name === 'margin') {
      const [top, right = top, bottom = top, left = right] = value.split(/\s+/)
      margins = [top, right, bottom, left]
    } else if (sides.includes(name)) margins[sides.indexOf(name)] = value
    else return true
    return false
  })
  return [...rest, 'margin:' + sides.map((side, i) => css[side] ?? margins[i]).join(' ')]
}

/**
 * Only edit opening tags emitted by the built-in themes. Their text and src
 * attributes are escaped, so a literal example in an article cannot match.
 * Keeping this synchronous and DOM-free also covers server-side exports.
 */
function styled(tag: string, css: Declarations) {
  const additions: string[] = []
  for (const [key, value] of Object.entries(css)) {
    if (value !== undefined) additions.push(`${key}:${value}`)
  }
  if (!additions.length) return tag
  if (!tag.includes(' style="')) return tag.replace(/^<\w+/, start => `${start} style="${additions.join(';')};"`)
  return tag.replace(/ style="([^"]*)"/, (_, before: string) => {
    const kept = before.split(';').filter(decl => {
      const name = decl.split(':', 1)[0].trim().toLowerCase()
      if (css.background && (name === 'background-color' || name === 'background-image')) return false
      return name && css[name] === undefined
    })
    const result = mergeMargins([...kept, ...additions], css)
    return ` style="${result.join(';')};"`
  })
}

function first(html: string, css: Declarations) {
  return html.replace(/^<\w+\b[^>]*>/, tag => styled(tag, css))
}

function heading(html: string, title: string, prefs: Typography) {
  const align = prefs.headingAlign
  const justify = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : align
  const titleStyle = { 'font-size': px(prefs.headingSize), color: prefs.headingColor }
  // Some hand-written themes place the title in a paragraph between a
  // number and a kicker. Keep their smaller labels out of the title style.
  const leaf = html.indexOf(`>${esc(title)}</span>`)
  const tags = /<(?:section|p|h[1-6])\b[^>]*>/g
  let titleBlock = -1
  for (const tag of html.matchAll(tags)) {
    if (tag[0].startsWith('<h')) {
      titleBlock = tag.index
      break
    }
    if (tag.index < leaf) titleBlock = tag.index
  }
  const aligned = html.replace(tags, (tag, index) => styled(tag, {
    ...(index === titleBlock ? titleStyle : {}),
    'text-align': align,
    'justify-content': /display:\s*flex/.test(tag) ? justify : undefined,
    'margin-top': index === 0 ? px(prefs.headingBefore) : undefined,
    'margin-bottom': index === 0 ? px(prefs.headingAfter) : undefined,
  }))
  // Imported themes sometimes set an explicit colour or size on the leaf.
  return aligned.replace(/<span style="[^"]*" leaf="">/g, tag => styled(tag, titleStyle))
}

function figure(html: string, caption: string, prefs: Typography, group: boolean) {
  const single = !group && html.includes('<img ')
  const cap = html.lastIndexOf('<p ')
  // All themes emit the group caption as a final sibling, but a single
  // figure wraps it inside the outer section. Do this before block offsets
  // are measured so scroll sync still counts real children.
  if (!caption && cap >= 0) html = html.slice(0, cap) + html.slice(html.indexOf('</p>', cap) + 4)
  const strip = html.indexOf('overflow-x:auto')
  const tail = group && caption ? cap
    : group && strip >= 0 ? html.lastIndexOf('<section', strip) : 0
  const frame = single ? html.indexOf('<', html.indexOf('>') + 1) : -1
  return html.replace(/<(?:img|p|section)\b[^>]*>/g, (tag, index) => {
    if (tag.startsWith('<img ')) return styled(tag, { 'border-radius': px(prefs.imageRadius) })
    const clearBefore = index === frame && prefs.imageBefore !== undefined
    const clearAfter = single && index === (caption ? cap : frame) && prefs.imageAfter !== undefined
    return styled(tag, {
      'margin-top': index === 0 ? px(prefs.imageBefore) : clearBefore ? '0' : undefined,
      'margin-bottom': index === tail ? px(prefs.imageAfter) : clearAfter ? '0' : undefined,
    })
  })
}

/** Decorate a theme for one render. Never mutate the shared theme registry. */
export function withTypography(base: Theme, prefs: Typography): ExtendedTheme {
  const original = base.ui.accent.toLowerCase()
  const color = prefs.accent
  const accent = (html: string, containsSegments = false) => {
    if (!color) return html
    // Inline segments already carry their own overrides. When wrapping
    // them, only tint the surrounding block, never an explicit text pick.
    const tags = containsSegments ? /<(?:p|section|blockquote|li|ol|ul|th|td)\b[^>]*>/g : /<\w+\b[^>]*>/g
    return html.replace(tags, tag =>
      tag.replace(/ style="[^"]*"/, css =>
        css.replace(/#[\da-f]{3,8}\b/gi, token => token.toLowerCase() === original ? color : token)))
  }
  const body = {
    'font-size': px(prefs.bodySize),
    color: prefs.bodyColor,
    'line-height': prefs.lineHeight?.toString(),
    'letter-spacing': px(prefs.letterSpacing),
  }
  const slides = (items: { src: string; alt: string }[]) =>
    prefs.imageCaptions === false ? items.map(item => item.src ? { ...item, alt: '' } : item) : items
  const extra = ext(base)
  const table = base.tableBlock
  return {
    ...base,
    root: inner => first(base.root(inner), {
      // WeChat can nest pasted roots. A cap, unlike padding, is idempotent.
      'max-width': prefs.pageGutter === undefined ? undefined : px(677 - 2 * prefs.pageGutter),
      background: prefs.background,
    }),
    paragraph: (inner, options) => first(base.paragraph(inner, options), {
      ...body,
      'text-indent': prefs.indent === undefined ? undefined : `${prefs.indent}em`,
      'margin-top': px(prefs.paragraphGap),
      'margin-bottom': px(prefs.paragraphGap),
    }),
    listBlock: (...args) => accent(base.listBlock(...args), true).replace(/<(?:li|p)\b[^>]*>/g, tag => styled(tag, body)),
    tableBlock: table && ((...args) => accent(table(...args), true)),
    heading: (n, kicker, title) => heading(accent(base.heading(n, kicker, title)), title, prefs),
    subheading: title => heading(accent(base.subheading(title)), title, prefs),
    seg: segment => {
      const html = base.seg(segment)
      if (segment.mark) return first(accent(html), {
        'border-bottom': prefs.underline === undefined ? undefined : prefs.underline ? '2px solid currentColor' : 'none',
        'text-decoration': prefs.underline === undefined ? undefined : 'none',
        background: prefs.highlight,
      })
      if (segment.bold) return first(accent(html), { color: prefs.boldColor })
      return html
    },
    imageBlock: (src, caption) => figure(accent(base.imageBlock(src, caption)), caption, prefs, false),
    carousel: (title, caption, items, ratio) =>
      figure(accent(base.carousel(title, caption, slides(items), ratio)), caption, prefs, true),
    gallery: (title, caption, items, ratio, cols) =>
      figure(accent(extra.gallery(title, caption, slides(items), ratio, cols)), caption, prefs, true),
    center: inner => accent(base.center(inner), true),
    quoteCard: inner => accent(base.quoteCard(inner), true),
    quoteBox: paras => accent(base.quoteBox(paras), true),
    hr: () => accent(base.hr()),
    signature: sig => accent(base.signature(sig)),
    footnoteRef: index => accent(extra.footnoteRef(index)),
    footnotes: items => accent(extra.footnotes(items)),
  }
}
