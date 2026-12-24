// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { typographySchema, type Typography } from '@contracts/typography'
import { currentLang, ensureLanguageLoaded, setLanguage } from './i18n'
import { parseMarkdown } from './parse'
import { renderDoc } from './render'
import { goldenTheme, paperEditorialTheme, THEMES, type Theme } from './themes'

const sig = { layout: 'L', proof: 'P', review: 'R' }
const groups = [
  '![single caption](img:cover)',
  ':::carousel 4:3 slides\n![slide one](img:a)\n![slide two](img:b)\n:::',
  ':::gallery 2 4:3 grid\n![cell one](img:c)\n![cell two](img:d)\n:::',
  'tail',
].join('\n\n')
const source = ['# Header', '## Intro | Main', '### Small', 'Body **bold** ==mark==', groups].join('\n\n')
const doc = parseMarkdown(source)
const resolveImg = (src: string) => `https://example.test/${src.slice(4)}#1677FF`
const custom: Typography = {
  bodySize: 18, bodyColor: '#345678', lineHeight: 1.9, letterSpacing: 1.5, paragraphGap: 12, indent: 0,
  headingSize: 24, headingColor: '#aabbcc', headingAlign: 'center', headingNumbering: false,
  headingBefore: 8, headingAfter: 0, boldColor: '#765432', highlight: '#ffcc88', underline: false,
  imageRadius: 14, imageCaptions: false, imageNumbers: false, imageBefore: 16, imageAfter: 8,
  pageGutter: 24, background: '#fafafa', accent: '#dd4422',
}

function render(source: string, prefs: Typography, theme: Theme = goldenTheme) {
  const result = renderDoc(parseMarkdown(source), theme, sig, resolveImg, undefined, undefined, prefs)
  const shell = document.createElement('div')
  shell.innerHTML = result.html
  return { ...result, root: shell.firstElementChild as HTMLElement }
}

describe('article typography', () => {
  it('leaves every theme unchanged without overrides, including after a customized render', () => {
    expect(typographySchema.parse(custom)).toEqual(custom)
    for (const theme of THEMES) {
      const original = renderDoc(doc, theme, sig, resolveImg)
      const changed = renderDoc(doc, theme, sig, resolveImg, undefined, undefined, custom)
      expect(changed.stats, theme.id).toEqual(original.stats)
      expect(changed.html, theme.id).toContain('max-width:629px;')
      expect(changed.html, theme.id).toContain('font-size:18px;color:#345678;')
      expect(changed.html, theme.id).toContain('font-size:24px;color:#aabbcc;')
      expect(changed.html, theme.id).toContain('background:#ffcc88;')
      expect(changed.html, theme.id).toContain('color:#765432;')
      expect(changed.html.match(/<img [^>]*border-radius:14px;/g), theme.id).toHaveLength(5)
      expect(changed.html, theme.id).not.toMatch(/single caption|slide one|cell two/)
      expect(renderDoc(doc, theme, sig, resolveImg, undefined, undefined, {}), theme.id).toEqual(original)
    }
  })

  it('uses only declared values and fails closed even for direct calls outside the layout parser', () => {
    const original = renderDoc(doc, goldenTheme, sig)
    for (const invalid of [
      { accent: '#123456;" onload="evil' }, { bodySize: 100 }, { lineHeight: 'calc(2)' },
      { headingAlign: 'left;position:absolute' }, { imageRadius: -1 }, { imageCaptions: 'false' },
      { background: 'url(https://example.test)' }, { css: 'display:none' },
    ]) {
      expect(typographySchema.safeParse(invalid).success).toBe(false)
      expect(renderDoc(doc, goldenTheme, sig, undefined, undefined, undefined, invalid as Typography)).toEqual(original)
    }
  })

  it('overrides paragraph, emphasis, heading and page styles without rewriting prose or URLs', () => {
    const { root, html } = render('## Intro | Title\n\n#1677FF **bold** ==mark==\n\n![alt](img:cover)', {
      ...custom, headingNumbering: true, underline: true,
    })
    expect(root.style.maxWidth).toBe('629px')
    expect(root.style.paddingLeft).toBe('')
    expect(root.textContent).toContain('01 / Intro')
    expect(root.textContent).toContain('#1677FF')
    expect(html).toContain('border-left:3px solid #dd4422')
    expect(root.querySelector('img')?.getAttribute('src')).toBe('https://example.test/cover#1677FF')
    const heading = root.querySelector('h3')!
    expect(heading.style.fontSize).toBe('24px')
    expect(heading.style.textAlign).toBe('center')
    expect(heading.parentElement!.style.marginTop).toBe('8px')
    expect(heading.parentElement!.style.marginBottom).toBe('0px')
    const body = root.children[1] as HTMLElement
    expect(body.style.fontSize).toBe('18px')
    expect(body.style.letterSpacing).toBe('1.5px')
    expect(body.style.lineHeight).toBe('1.9')
    expect(body.style.textIndent).toBe('0em')
    expect(body.style.marginBottom).toBe('12px')
    expect(html).toContain('border-bottom:2px solid currentColor;')
  })

  it('preserves default first-paragraph handling when only a color changes', () => {
    const { root } = render('First\n\nSecond', { bodyColor: '#123456' }, paperEditorialTheme)
    expect(Array.from(root.querySelectorAll('p'), p => p.style.textIndent)).toEqual(['0px', '2em'])
  })

  it('keeps the carousel and grid fluid and scroll offsets accurate after caption removal', () => {
    const { root, blockOffsets } = render(groups, custom)
    const [single, , , tail] = blockOffsets
    const image = root.children[single] as HTMLElement
    expect(image.style.marginTop).toBe('16px')
    expect(image.style.marginBottom).toBe('8px')
    expect(root.children[tail].textContent).toBe('tail')
    expect(root.querySelector('[style*="overflow-x:auto"] [style*="width:88%"]')).toBeTruthy()
    expect(root.querySelector('[style*="width:49%"]')).toBeTruthy()
    for (const img of root.querySelectorAll('img')) {
      expect(img.style.width).toBe('100%')
      expect(img.style.height).toBe('auto')
    }
  })

  it('can hide numbering alone in both languages without consuming user text', async () => {
    const previous = currentLang()
    try {
      await ensureLanguageLoaded('en')
      for (const lang of ['en', 'zh'] as const) {
        setLanguage(lang)
        const { root } = render(groups, { imageNumbers: false })
        expect(root.textContent).toContain('single caption')
        expect(root.textContent).toContain('slide one')
        expect(root.textContent).not.toMatch(/图\d|Fig\. \d/)
      }
    } finally {
      setLanguage(previous)
    }
  })

  it('keeps placeholders readable, supports numbers alone and treats uploaded diagrams as figures', () => {
    const source = '![not yet uploaded]()\n\n![photo](img:photo)\n\n```mermaid\nflowchart LR\n A-->B\n```'
    const diagram = renderDoc(parseMarkdown(source), goldenTheme, sig, resolveImg, undefined, () => 'img:diagram', {
      imageCaptions: false, imageNumbers: true, imageRadius: 16,
    })
    expect(diagram.html).toContain('not yet uploaded')
    expect(diagram.html).toMatch(/(?:图|Fig\. )2<\/span>/)
    expect(diagram.html).toMatch(/(?:图|Fig\. )3<\/span>/)
    expect(diagram.html.match(/border-radius:16px;/g)).toHaveLength(2)
    expect(diagram.stats.images).toBe(3)
  })
})
