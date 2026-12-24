import { afterEach, describe, expect, it, vi } from 'vitest'
import 'fake-indexeddb/auto'
import { deleteVersions, copyArticle, saveVersion, listVersions, HISTORY_LIMIT } from './doc-history'
import { articleMatches, articleStats } from './doc-library'
import { createDoc, type DocRecord } from './store'
import type { ArticleLayout } from './article-layout'

const layout: ArticleLayout = {
  themeId: 'golden',
  sig: { layout: 'Jo', proof: '', review: '' },
  card: { ratio: '3:4', template: 'paper', background: '' },
  long: { template: 'paper', variant: 'light', width: 1080, format: 'jpg' },
  picks: {},
}
afterEach(() => vi.unstubAllGlobals())

describe('article library', () => {
  it('searches loaded text and all titles, never placeholder text', () => {
    const doc = { ...createDoc(), name: 'Title', content: 'Body' }
    expect(articleMatches(doc, ' BODY ')).toBe(true)
    expect(articleMatches({ ...doc, contentLoaded: false }, 'title')).toBe(true)
    expect(articleMatches({ ...doc, contentLoaded: false }, 'body')).toBe(false)
    expect(articleStats(createDoc().content)).toEqual({ chars: 0, images: 0 })
    expect(articleStats('![x](image)\n\n![y]()').images).toBe(2)
  })

  it('retains layout independently and never copies sync, owner or lease information', async () => {
    const doc: DocRecord = {
      ...createDoc(), content: 'author', savedAt: 1, baseHash: 'cloud', source: 'agent',
      name: 'n'.repeat(200), layout, remoteMcp: { id: 'lease', name: 'AI', baseHash: 'base' },
      localRevision: 7, localSavedAt: 1, autoName: true,
    }
    await saveVersion(doc, { kind: 'named', label: 'First' })
    const [version] = await listVersions(doc.id)
    for (const value of [version, copyArticle(doc), copyArticle(version, true)]) {
      expect(value.id).not.toBe(doc.id)
      expect(value.content).toBe(doc.content)
      expect(value.name.length).toBeLessThanOrEqual(200)
      expect(value.layout).toEqual(layout)
      expect(value.layout).not.toBe(layout)
      expect(value).not.toHaveProperty('remoteMcp')
      expect(value).not.toHaveProperty('source')
      expect(value).not.toHaveProperty('localRevision')
      expect(value).not.toHaveProperty('localSavedAt')
      expect('baseHash' in value ? value.baseHash : null).toBeNull()
      expect('savedAt' in value ? value.savedAt : null).toBeNull()
    }
    expect(copyArticle(version, true).autoName).toBe(false)
  })
})

describe('per-article IndexedDB history', () => {
  it('deduplicates metadata and concurrent writes, and captures changes in content or layout', async () => {
    const doc = { ...createDoc(), content: 'draft', layout }
    const result = await Promise.all([saveVersion(doc), saveVersion({ ...doc, name: 'new', layout: structuredClone(layout) })])
    expect(result.filter(Boolean)).toHaveLength(1)
    expect(await saveVersion({ ...doc, updatedAt: 12 })).toBe(false)
    await saveVersion(doc, { kind: 'remote' })
    await saveVersion({ ...doc, layout: { ...layout, themeId: 'other' } })
    await saveVersion({ ...doc, content: 'final' })
    expect((await listVersions(doc.id)).map(v => [v.content, v.layout?.themeId, v.kind])).toEqual([
      ['final', 'golden', 'auto'], ['draft', 'other', 'auto'], ['draft', 'golden', 'remote'],
    ])
  })

  it('never stores a stub or deleted document and reports storage failure', async () => {
    const doc = createDoc()
    expect(await saveVersion({ ...doc, contentLoaded: false })).toBe(false)
    expect(await saveVersion({ ...doc, deletedAt: Date.now() })).toBe(false)
    expect(() => copyArticle({ ...doc, contentLoaded: false })).toThrow()
    expect(await listVersions(doc.id)).toEqual([])
    vi.stubGlobal('indexedDB', undefined)
    await expect(saveVersion(doc)).rejects.toThrow()
    await expect(listVersions(doc.id)).rejects.toThrow()
  })

  it('prunes auto and AI versions separately from named versions and other articles', async () => {
    const first = createDoc(), second = createDoc()
    await saveVersion(second)
    for (let i = 0; i <= HISTORY_LIMIT.named; i++) await saveVersion(first, { kind: 'named', label: String(i) })
    for (let i = 0; i <= HISTORY_LIMIT.auto; i++) {
      await saveVersion({ ...first, content: String(i) }, { kind: i % 2 === 0 ? 'auto' : 'remote' })
    }
    const versions = await listVersions(first.id)
    expect(versions.filter(v => v.kind === 'named')).toHaveLength(HISTORY_LIMIT.named)
    expect(versions.filter(v => v.kind !== 'named')).toHaveLength(HISTORY_LIMIT.auto)
    expect(versions.at(-1)?.label).toBe('1')
    expect(versions[0].content).toBe(String(HISTORY_LIMIT.auto))
    await deleteVersions(first.id)
    expect(await listVersions(first.id)).toHaveLength(0)
    expect(await listVersions(second.id)).toHaveLength(1)
  })
})
