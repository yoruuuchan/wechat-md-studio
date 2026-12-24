// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { parseMarkdown } from './parse'
import { collectMaterials } from './render'
import { buildPreflight } from './preflight'
import { renderCardArticle } from './cards-render'
import { withVisibleUrls, type StaticOutput } from './static-output'

const sig = { layout: 'Yoru', review: 'Reviewer', proof: '' }

function check(source: string, kind: StaticOutput['kind'] = 'cards', options: {
  visible?: boolean; failed?: string[]; select?: string
} = {}) {
  const doc = parseMarkdown(source)
  const resolveImage = (src: string) => src.replace(/^img:/, 'https://example.org/')
  const root = renderCardArticle(options.visible ? withVisibleUrls(doc) : doc, {
    source, height: 720, template: 'reed', background: 'paper', accent: '#000', dark: false, sig,
    resolveImage, resolveMath: () => null, resolveDiagram: () => null,
  })
  if (options.select) root.replaceChildren(...root.querySelectorAll(options.select))
  const report = buildPreflight({
    blocks: doc.blocks, materials: collectMaterials(doc), mathStatus: () => 'rendered',
    mathEngineUnavailable: false, diagrams: [], rendererWarnings: ['WeChat footnotes'],
    staticOutput: { kind, revision: {}, roots: [root], failedImages: options.failed ?? [] },
    sampleSignature: true, urlsShown: options.visible, resolveImage,
  })
  return { report, root, doc }
}

describe('static publish checks', () => {
  it('only checks figures, links and credits on the selected page', () => {
    const source = '# Head\n\n![one]()\n\n![two]()\n\n[go](https://example.org)\n\n@signature'
    const cover = check(source, 'single', { select: 'h1' })
    expect(cover.report.items).toHaveLength(0)
    const image = check(source, 'single', { select: '[data-reed-figure="2"]' })
    expect(image.report.items.map((item) => item.location?.occurrence)).toEqual([2])
    const all = check(source)
    expect(all.report.warnings.map((item) => item.code)).toEqual([
      'image-placeholder', 'image-placeholder', 'sample-signature', 'static-link',
    ])
    expect(all.report.mustFix).toBe(false)
  })

  it('maps a failed decoded image back to the Markdown source, including an uploaded key', () => {
    const source = '![local](reed-local:photo)\n\n![hosted](img:photo)'
    expect(check(source, 'long').report.items).toHaveLength(0)
    const { report } = check(source, 'long', { failed: ['https://example.org/photo'] })
    expect(report.blockers).toHaveLength(1)
    expect(report.blockers[0].location).toMatchObject({ line: 2, panel: 'materials', occurrence: 2 })
    expect(report.mustFix).toBe(true)
  })

  it('shows a URL once across emphasis runs and leaves the source untouched', () => {
    const source = '[Read **this**](https://example.org)\n\n- [guide](https://example.org/guide)\n\n<https://example.net>'
    expect(check(source).report.warnings.map((item) => item.location?.line)).toEqual([0, 2])
    const { root, doc, report } = check(source, 'long', { visible: true })
    expect(report.items).toEqual([])
    expect(root.textContent).toContain('Read this (https://example.org)')
    expect(root.textContent).toContain('guide (https://example.org/guide)')
    expect(root.textContent?.split('https://example.net')).toHaveLength(2)
    expect(doc).toEqual(parseMarkdown(source))
  })

  it('recognizes a link after the title has absorbed it as a plain subtitle', () => {
    const doc = parseMarkdown('# Head\n\n[Read](https://example.org)')
    const root = document.createElement('div')
    root.innerHTML = '<div class="xhs-cover-copy"><h1>Head</h1><p>Read</p></div>'
    const report = buildPreflight({
      blocks: doc.blocks, materials: [], mathStatus: () => 'rendered', mathEngineUnavailable: false,
      diagrams: [], rendererWarnings: [], staticOutput: { kind: 'single', revision: {}, roots: [root], failedImages: [] },
    })
    expect(report.warnings.map((item) => item.code)).toEqual(['static-link'])
  })
})
