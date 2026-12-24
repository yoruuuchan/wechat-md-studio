import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { applyWholeEdition } from '@contracts/edition'
import { articleLayoutSchema, type ArticleLayout } from '@contracts/article-layout'
import { addImageKeys, layoutTexts } from '@contracts/brand'
import { applyBrand, newLayout, saveLayoutDefault, reusableLayout } from './article-layout'
import { readBrands, savedBrandTexts, writeBrandEntry } from './brand-presets'
import { publication } from './publication'
import { leaseNeedsReview, leaseView, sharedText, withRemoteText } from './edition-lease'
import { exportReed, importReed } from './reed-package'
import { saveReedImage } from './reed-assets'
import { rewriteLayoutImages } from './reed-document'
import type { DocRecord } from './store'

const source = '# Shared\n\nOriginal'
const layout: ArticleLayout = {
  themeId: 'golden',
  sig: { layout: 'Lin', proof: '', review: '' },
  card: { ratio: '1:1', background: 'night', template: 'reed' },
  long: { template: 'custom.public-blue-tech-recap', variant: 'blue', width: 1440, format: 'png' },
  picks: { unused: { fonts: {}, colors: {} } },
  footer: { signature: true, image: 'img:qr', follow: 'Find us', recommendations: '![Past](img:archive)' },
  typography: { bodySize: 16, accent: '#2389ab' },
  editions: { cards: { title: 'Compact', ending: '![Other](img:other)', cover: 'img:other' }, long: { title: 'Long' } },
}
const doc: DocRecord = {
  id: 'original', name: 'A', content: source, layout, updatedAt: 10, savedAt: null, deletedAt: null,
  remoteMcp: { id: 'lease', name: 'AI version', baseHash: 'hash', edition: { mode: 'cards', key: 'different-lease' } },
}
beforeEach(() => {
  const entries = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => entries.get(k) ?? null, setItem: (k: string, v: string) => entries.set(k, v) })
  vi.stubGlobal('indexedDB', new IDBFactory())
})
afterEach(() => vi.unstubAllGlobals())

describe('brand, edition and source separation', () => {
  it('keeps private platform text out of presets, snippets and new articles', () => {
    const preset = reusableLayout({ ...layout, manualDiagrams: true })
    expect(preset.editions).toBeUndefined()
    expect(preset.manualDiagrams).toBeUndefined()
    expect(preset.picks).toEqual({})
    writeBrandEntry('brands', 'Weekly', layout)
    writeBrandEntry('snippets', 'Invite', '![Join](img:invite)')
    const saved = readBrands().brands[0].layout
    expect(saved).toEqual(preset)
    expect(savedBrandTexts().join(' ')).not.toContain('Compact')
    expect(savedBrandTexts().join(' ')).toContain('img:invite')
    saveLayoutDefault(layout)
    expect(newLayout(layout)).toEqual(preset)
    expect(applyBrand({ ...layout, manualDiagrams: true }, saved)).toMatchObject({ editions: layout.editions, manualDiagrams: true })
    writeBrandEntry('brands', 'Weekly')
    expect(readBrands().brands).toHaveLength(0)
    expect(layout.footer?.image).toBe('img:qr')
  })

  it('appends the footer only to WeChat, once, without changing the Markdown', () => {
    for (const s of [source, source + '\n\n@signature']) {
      const view = publication(s, 'wechat', layout)
      expect(view.source).toBe(s)
      expect(view.doc.blocks.filter(b => b.type === 'signature')).toHaveLength(1)
      expect(view.doc.blocks.filter(b => b.type === 'image').map(b => b.src)).toEqual(['img:qr', 'img:archive'])
    }
    expect(publication(source, 'cards', layout).source).toContain('# Compact')
    expect(publication(source, 'long', layout).source).toContain('# Long')
    expect(publication('', 'wechat', layout).doc.blocks).toHaveLength(0)
  })

  it('pauses the platform lease if a previously hidden paragraph no longer matches', () => {
    const record = { ...doc, layout: { ...layout, editions: { cards: { edits: [
      { original: 'Original', occurrence: 1, count: 1, hidden: true },
    ] } } } }
    expect(sharedText(record)).not.toContain('Original')
    expect(leaseNeedsReview(record)).toBe(false)
    expect(leaseNeedsReview({ ...record, content: source + ' changed' })).toBe(true)
    expect(leaseNeedsReview({ ...record, content: source + ' changed' }, 'wechat')).toBe(false)
  })

  it('projects and writes only the leased platform, even when AI renames the file', () => {
    const remote = { name: 'Completely different', content: '# New\n\nAbridged', updatedAt: 50, hash: 'remote' }
    expect(leaseView(doc)).toEqual({ name: 'AI version', content: sharedText(doc, 'cards') })
    expect(sharedText(doc)).not.toContain('Find us')
    const result = withRemoteText(doc, remote)
    expect(result.name).toEqual(doc.name)
    expect(result.content).toBe(source)
    expect(sharedText(result)).toBe(remote.content)
    expect(result.layout?.editions?.long).toEqual(layout.editions?.long)
    expect(result.layout?.footer).toEqual(layout.footer)
    expect(withRemoteText({ ...doc, remoteMcp: null }, remote).content).toBe(remote.content)
    expect(publication('new draft', 'cards', result.layout).stale).toBe(true)
  })

  it('preserves long platform versions and rejects invalid CSS or image input', () => {
    expect(articleLayoutSchema.safeParse({ ...layout, editions: applyWholeEdition(source, 'long', layout.editions, 'a'.repeat(80_000)) }).success).toBe(true)
    expect(articleLayoutSchema.safeParse({ ...layout, typography: { bodyColor: 'red;display:none' } }).success).toBe(false)
    expect(articleLayoutSchema.safeParse({ ...layout, footer: { image: 'x)bad' } }).success).toBe(false)
  })

  it('archives pictures used only by a brand or edition and remaps every reference', async () => {
    const keys = new Set<string>()
    for (const text of layoutTexts(layout)) addImageKeys(keys, text)
    expect([...keys].sort()).toEqual(['archive', 'other', 'qr'])
    const png = new Blob([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10, 9)], { type: 'image/png' })
    for (const key of keys) await saveReedImage('img:' + key, png, png)
    const packed = await exportReed([doc])
    expect(packed.imageCount).toBe(3)
    const { docs: [restored] } = await importReed(packed.blob)
    expect(restored.layout?.typography).toEqual(layout.typography)
    expect(restored.layout?.footer?.image).toMatch(/^reed-local:/)
    const cover = restored.layout?.editions?.cards?.cover
    expect(cover).toMatch(/^reed-local:/)
    expect(restored.layout?.editions?.cards?.ending).toContain(cover)
    const again = rewriteLayoutImages(restored.layout!, new Map([[cover!, 'img:published']]))
    expect(again.editions?.cards?.ending).toBe('![Other](img:published)')
    expect(again.editions?.cards?.cover).toBe('img:published')
  })
})
