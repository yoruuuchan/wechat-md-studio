// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { layoutLongPhotoGroups, leadItems, paragraphKind, renderLongArticle } from './long-image-render'
import { parseMarkdown } from './parse'
import { staticLine } from './preview-edit'
import type { LoadedLongTemplate } from './card-template'

const metrics = { padX: 24, contentWidth: 492, photoGap: 6, photoInset: 0 }

function group(captions: (string | null)[]): HTMLElement {
  const root = document.createElement('div')
  root.innerHTML = `<div class="reed-long-photos"><div class="reed-long-photo-frame"><div class="reed-long-photo-row">${captions.map((caption) =>
    `<figure class="reed-long-photo"><img data-natural-width="400" data-natural-height="300">${
      caption === null ? '' : `<figcaption class="reed-long-photo-caption" hidden>${caption}</figcaption>`}</figure>`,
  ).join('')}</div></div></div>`
  document.body.append(root)
  return root
}

afterEach(() => { document.body.replaceChildren() })

describe('photo captions', () => {
  it('keeps the fixed photo box when the template leaves captions hidden', () => {
    const root = group(['签到处', null])
    layoutLongPhotoGroups(root, metrics)
    const figures = [...root.querySelectorAll<HTMLElement>('.reed-long-photo')]
    for (const figure of figures) {
      expect(figure.style.height).toMatch(/px$/)
      expect(figure.querySelector('img')!.style.height).toBe('100%')
    }
  })

  it('lets a shown caption hang under a photo that keeps the row height', () => {
    // In Chrome a template's `display: block` beats the UA's [hidden] rule;
    // jsdom always reports [hidden] as none, so model "shown" by dropping it.
    const root = group(['签到处', null])
    root.querySelector('.reed-long-photo-caption')!.removeAttribute('hidden')
    layoutLongPhotoGroups(root, metrics)
    const [withCaption, without] = [...root.querySelectorAll<HTMLElement>('.reed-long-photo')]
    expect(withCaption.style.height).toBe('auto')
    expect(withCaption.querySelector('img')!.style.height).toMatch(/^\d+(\.\d+)?px$/)
    // A photo without a caption in the same template keeps its fixed box.
    expect(without.style.height).toBe(withCaption.querySelector('img')!.style.height)
  })
})

describe('paragraph shapes', () => {
  it('reads a bold opening run as a lead-in label', () => {
    expect(paragraphKind([{ text: '导语', bold: true }, { text: ' 近日，大会顺利举行。' }])).toBe('lead')
  })

  it('reads a short all-bold paragraph as a label line', () => {
    expect(paragraphKind([{ text: '大会要点', bold: true }])).toBe('label')
    expect(paragraphKind([{ text: '要点', bold: true }, { text: ' ' }])).toBe('label')
  })

  it('leaves ordinary and long bold paragraphs alone', () => {
    expect(paragraphKind([{ text: '我们' }, { text: '很', bold: true }, { text: '好' }])).toBeNull()
    expect(paragraphKind([{ text: '这是一整段加粗而且相当长的句子，不应该被当成标签' , bold: true }])).toBeNull()
    expect(paragraphKind([{ text: '只有加粗', bold: true }, { text: '加粗', bold: true }])).toBe('label')
    expect(paragraphKind([])).toBeNull()
  })
})

describe('lists of figures and named steps', () => {
  const list = (items: { text: string; bold?: boolean }[][]) => ({
    type: 'list' as const, ordered: false, start: 1, line: 0, endLine: 0,
    items: items.map((segs, id) => ({ id, parts: [{ type: 'paragraph' as const, segs }] })),
  }) as unknown as Parameters<typeof leadItems>[0]

  it('marks a list whose every item opens with a bold run', () => {
    expect(leadItems(list([[{ text: '10倍', bold: true }, { text: ' 推理速度' }], [{ text: '60%', bold: true }, { text: ' 成本下降' }]]))).toBe(true)
  })

  it('leaves a list alone when any item does not', () => {
    expect(leadItems(list([[{ text: '10倍', bold: true }, { text: ' 推理速度' }], [{ text: '普通一项' }]]))).toBe(false)
    expect(leadItems(list([]))).toBe(false)
  })
})

describe('empty image placeholders, signature roles, and header flag', () => {
  const loaded: LoadedLongTemplate = {
    kind: 'long',
    template: 'custom.test',
    renderId: 'test',
    manifest: {
      format: 'reed-card-template',
      formatVersion: 1,
      kind: 'long',
      id: 'test',
      renderId: 'test',
      name: 'Test',
      version: '1.0.0',
      author: 'Reed',
      description: '',
      variants: [{ id: 'blue', name: 'Blue', dark: true, tokens: {} }],
      metrics,
      fonts: [],
      pages: { header: 'pages/header.html', footer: 'pages/footer.html' },
      styles: ['styles/template.css'],
      customize: { colors: [], fonts: [] },
    },
    summary: {
      kind: 'long', id: 'test', template: 'custom.test', name: 'Test', version: '1.0.0',
      author: 'Reed', variants: [{ id: 'blue', name: 'Blue' }], ratios: [],
    },
    files: new Map(),
    packageFontCss: '',
    style: null,
    fonts: [],
    pages: {
      header: '<header class="head" data-when-cover="false"><h1 data-slot="title"></h1></header>',
      footer: '<footer class="foot"><div data-slot="content"></div></footer>',
    },
  }

  const baseOptions = (source: string, lang: 'zh' | 'en' = 'zh') => ({
    source,
    lang,
    template: loaded.template,
    renderTemplate: loaded.renderId,
    templateSource: loaded.template,
    variant: 'blue',
    dark: true,
    metrics,
    sig: { layout: 'Yoru', proof: 'Yoru', review: 'Yoru' },
    resolveImage: (src: string) => src,
    resolveMath: () => null,
    resolveDiagram: () => null,
  })

  it('replaces the automatic cover and locates sections, grouped photos and footer after layout', () => {
    const md = [
      '# 记录', '', '副标题', '', '![原头图](img:old)', '',
      '## 章节', '', '导语', '', '正文 **重要**', '',
      '![甲](reed-local:chosen)', '![乙](img:other)', '', '---', '', '@signature',
    ].join('\n')
    const doc = parseMarkdown(md)
    const { root, model } = renderLongArticle(doc, { ...baseOptions(md), cover: 'reed-local:chosen' }, {
      ...loaded, pages: {
        ...loaded.pages,
        header: '<header><h1 data-slot="title"></h1><p data-slot="subtitle"></p><img data-slot="cover"></header>',
      },
    })
    expect(model.cover).toBe('reed-local:chosen')
    expect(root.querySelector('[data-slot="cover"]')?.getAttribute('data-reed-local')).toBe('reed-local:chosen')
    expect(root.querySelector('.reed-long-preamble img')?.getAttribute('src')).toBe('img:old')
    layoutLongPhotoGroups(root, metrics)
    const line = (selector: string) => staticLine(root, root.querySelector(selector)!, doc.blocks)
    expect(line('[data-slot="title"]')).toBe(0)
    expect(line('[data-slot="subtitle"]')).toBe(2)
    expect(line('[data-slot="cover"]')).toBe(12)
    expect(line('.reed-long-preamble img')).toBe(4)
    expect(line('.reed-long-section-head span')).toBe(6)
    expect(line('.reed-long-lede')).toBe(8)
    expect(line('.reed-long-section-body strong')).toBe(10)
    expect(line('.reed-long-section-body [data-reed-local]')).toBe(12)
    expect(line('.reed-long-section-body img[src="img:other"]')).toBe(13)
    expect(line('footer .reed-long-signature')).toBe(17)
  })

  it('keeps a selected image in the header of a slotless template and a document without H1', () => {
    const md = '## 第一节\n\n正文'
    const { root, model } = renderLongArticle(parseMarkdown(md), {
      ...baseOptions(md), cover: 'img:chosen', resolveImage: src => '/api/img/' + src.slice(4),
    }, loaded)
    expect(model.hasHeader).toBe(true)
    expect(root.querySelector('img[data-slot="cover"]')?.getAttribute('src')).toBe('/api/img/chosen')
    expect(root.querySelector('.reed-long-section-body')?.textContent).toBe('正文')
  })

  it('moves only the selected preamble photo and leaves the parser output reusable', () => {
    const md = '# 标题\n\n:::gallery 2\n![甲](img:a)\n![乙](img:b)\n![丙](img:c)\n:::'
    const doc = parseMarkdown(md)
    const { root } = renderLongArticle(doc, { ...baseOptions(md), cover: 'img:b' }, loaded)
    expect([...root.querySelectorAll('img')].map(img => img.getAttribute('src'))).toEqual(['img:b', 'img:a', 'img:c'])
    expect(renderLongArticle(doc, baseOptions(md), loaded).model.cover).toBe('img:a')
  })

  it('renders empty-src photos as localized placeholders without broken <img> tags', () => {
    const md = ['## IMAGES | 图片', '', '![图片占位：说明文字]()', '', '![]()'].join('\n')
    const { root: zhRoot } = renderLongArticle(parseMarkdown(md), baseOptions(md, 'zh'), loaded)
    expect(zhRoot.querySelectorAll('img')).toHaveLength(0)
    const placeholders = [...zhRoot.querySelectorAll<HTMLElement>('.reed-long-photo[data-placeholder]')]
    expect(placeholders).toHaveLength(2)
    expect(placeholders[0].querySelector('.reed-long-photo-placeholder-label')?.textContent).toBe('待插入图片')
    expect(placeholders[0].querySelector('.reed-long-photo-placeholder-alt')?.textContent).toBe('图片占位：说明文字')
    expect(placeholders[1].querySelector('.reed-long-photo-placeholder-alt')).toBeNull()

    layoutLongPhotoGroups(zhRoot, metrics)
    const width = Number.parseFloat(placeholders[0].style.width)
    const height = Number.parseFloat(placeholders[0].style.height)
    // Consecutive image-only blocks group into a 2-photo row: (492 - 6) / 2 = 243.
    expect(width).toBeCloseTo(243, 0)
    expect(height).toBeCloseTo(243 / (16 / 9), 0)

    const { root: enRoot } = renderLongArticle(parseMarkdown(md), baseOptions(md, 'en'), loaded)
    expect(enRoot.querySelector('.reed-long-photo-placeholder-label')?.textContent).toBe('Image placeholder')
  })

  it('formats @signature with localized role labels and skips empty roles', () => {
    const md = ['## Section', '', 'Body', '', '---', '', '@signature'].join('\n')
    const { root: zhRoot } = renderLongArticle(parseMarkdown(md), baseOptions(md, 'zh'), loaded)
    expect(zhRoot.querySelector('.reed-long-signature')?.textContent).toBe('排版 Yoru · 校对 Yoru · 审核 Yoru')

    const { root: enRoot } = renderLongArticle(parseMarkdown(md), baseOptions(md, 'en'), loaded)
    expect(enRoot.querySelector('.reed-long-signature')?.textContent).toBe('Layout Yoru · Proofread Yoru · Review Yoru')

    const { root: partialRoot } = renderLongArticle(parseMarkdown(md), {
      ...baseOptions(md, 'zh'),
      sig: { layout: 'Yoru', proof: '', review: 'Akari' },
    }, loaded)
    expect(partialRoot.querySelector('.reed-long-signature')?.textContent).toBe('排版 Yoru · 审核 Akari')
  })

  it('records data-has-header on the root so headerless docs can frame the top', () => {
    const noHeader = ['导语 ==重点==', '', '## 一节', '', '正文'].join('\n')
    const { root: plainRoot } = renderLongArticle(parseMarkdown(noHeader), baseOptions(noHeader), loaded)
    expect(plainRoot.dataset.hasHeader).toBe('false')
    expect(plainRoot.querySelector('.reed-long-preamble mark')?.textContent).toBe('重点')

    const withHeader = ['# 标题', '', '## 一节', '', '正文'].join('\n')
    const { root: headedRoot } = renderLongArticle(parseMarkdown(withHeader), baseOptions(withHeader), loaded)
    expect(headedRoot.dataset.hasHeader).toBe('true')
  })
})
