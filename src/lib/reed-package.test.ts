import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import { IDBFactory } from 'fake-indexeddb'
import {
  addReedImages, isReedImageUnavailable, isReedLocal, readReedImage, reedImageRef, reedImageRevision,
  reedPreviewBlob, reportReedImage, saveReedImage, subscribeReedImages,
} from './reed-assets'
import { exportReed, hasReedTemplates, importReed } from './reed-package'

const original = new Blob([Uint8Array.of(255, 216, 255, 4)], { type: 'image/jpeg' })
const output = new Blob([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10, 9)], { type: 'image/png' })
const article = {
  name: '测试文章',
  content: '![图甲](img:one "title")\n\n![图乙](<img:one>)\n\n~~~md\n![例](img:one)\n~~~\n\n<!-- ![隐藏](img:one) -->',
  id: 'private-id',
  source: 'agent:private-source',
  baseHash: 'private-hash',
  remoteMcp: { token: 'private-token' },
  layout: {
    themeId: 'golden',
    sig: { layout: 'A', proof: 'B', review: 'C', token: 'private-sig' },
    card: { template: 'reed', ratio: '3:4', background: 'night' },
    long: { template: 'custom.public-blue-tech-recap', variant: 'blue', width: 1440, format: 'png' },
    picks: { reed: { colors: { night: { '--paper': '#fefefe' } }, fonts: {} }, unused: { colors: {}, fonts: {} } },
    apiKey: 'private-key',
  },
}

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Unexpected network') }))
})

afterEach(() => vi.unstubAllGlobals())

describe('portable project archives', () => {
  it('round-trips a library with fresh local assets, original bytes, layout and no account state', async () => {
    await saveReedImage('img:one', original, output)
    await saveReedImage('img:unrelated', output, output)
    const result = await exportReed([article, { name: 'Empty', content: '' }])
    expect(result).toMatchObject({ imageCount: 1, missingImages: 0, templateCount: 0, missingTemplates: 0 })
    const zip = await JSZip.loadAsync(await result.blob.arrayBuffer())
    expect(Object.keys(zip.files).sort()).toEqual(['images/1-original.jpeg', 'images/1-rendered.png', 'manifest.json'])
    const manifest = await zip.file('manifest.json')!.async('string')
    expect(manifest).not.toMatch(/private-|unrelated|unused|remoteMcp|apiKey/)
    expect(JSON.parse(manifest).docs[0].content).toBe(article.content)

    // A fresh browser cannot depend on the exporting tab's database.
    vi.stubGlobal('indexedDB', new IDBFactory())
    const { docs, imageCount } = await importReed(result.blob)
    expect(imageCount).toBe(1)
    const ref = docs[0].content.match(/reed-local:\w+/)?.[0] ?? ''
    expect(isReedLocal(ref)).toBe(true)
    expect(docs[0].content).toBe(article.content.replace('img:one', ref).replace('img:one', ref))
    expect(docs[0].layout?.sig).toEqual({ layout: 'A', proof: 'B', review: 'C' })
    expect(docs[0].layout?.card).toEqual(article.layout.card)
    expect(docs[0].layout?.long).toEqual(article.layout.long)
    expect(docs[0].layout?.picks).toEqual({ reed: article.layout.picks.reed })
    expect(docs[1]).toEqual({ name: 'Empty', content: '' })
    const image = await readReedImage(ref)
    expect(await image?.original.arrayBuffer()).toEqual(await original.arrayBuffer())
    expect(await image?.rendered.arrayBuffer()).toEqual(await output.arrayBuffer())
    const again = await importReed(result.blob)
    expect(again.docs[0].content).not.toContain(ref)
    expect(await exportReed(docs)).toMatchObject({ imageCount: 1, missingImages: 0 })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('preserves non-Latin keys, captions, carousel frames and source order', async () => {
    const content = ':::carousel 4:3\n![同](img:山.png)\n![同](img:b)\n:::'
    await saveReedImage('img:山.png', original, original)
    await saveReedImage('img:b', output, output)
    const result = await exportReed([{ name: 'x', content }])
    const restored = await importReed(result.blob)
    expect(restored.imageCount).toBe(2)
    expect(restored.docs[0].content).toMatch(/^:::carousel 4:3\n!\[同\]\(reed-local:\w+\)\n!\[同\]\(reed-local:\w+\)\n:::$/)
    expect((await readReedImage(restored.docs[0].content.match(/reed-local:\w+/)![0]))?.rendered.type).toBe('image/jpeg')
  })

  it('reports missing and external images without fetching them or binding missing ids to a reader’s private assets', async () => {
    const content = '![A](img:lost)\n\n![B](https://elsewhere.test/42.png)\n\n![C](reed-local:secret)'
    const result = await exportReed([{ name: 'X', content }])
    expect(result.missingImages).toBe(3)
    await saveReedImage('reed-local:secret', original, output)
    const restored = await importReed(result.blob)
    expect(restored.missingImages).toBe(3)
    expect(restored.docs[0].content).not.toContain('reed-local:secret')
    expect(restored.docs[0].content).toContain('![B](https://elsewhere.test/42.png)')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('requires explicit template inclusion and omits built-ins', async () => {
    const custom = { ...article, content: '', layout: { card: { ...article.layout.card, template: 'custom.mine' } } }
    expect(hasReedTemplates([article])).toBe(false)
    expect(hasReedTemplates([custom])).toBe(true)
    vi.stubGlobal('indexedDB', undefined)
    const pack = await exportReed([custom])
    expect(pack.missingTemplates).toBe(1)
    expect((await importReed(pack.blob)).missingTemplates).toBe(1)
    await expect(exportReed([custom], { includeTemplates: true })).rejects.toMatchObject({ code: 'storage' })
  })

  it('keeps the rendered photo and reports a missing original across successive backups', async () => {
    const unsupported = new Blob(['<svg/>'], { type: 'image/svg+xml' })
    await saveReedImage('img:one', unsupported, output)
    const file = await exportReed([article])
    expect(file).toMatchObject({ imageCount: 1, missingImages: 1 })
    const restored = await importReed(file.blob)
    expect(restored.missingImages).toBe(1)
    expect((await exportReed(restored.docs)).missingImages).toBe(1)
  })

  it('rejects unavailable source documents, malformed files and oversize inputs before reading', async () => {
    await expect(exportReed([{ ...article, contentLoaded: false }])).rejects.toMatchObject({ code: 'unreadable' })
    await expect(exportReed([{ ...article, bodyState: 'missing' }])).rejects.toMatchObject({ code: 'unreadable' })
    await expect(importReed(new Blob(['bad']))).rejects.toMatchObject({ code: 'invalid' })
    await expect(importReed({ size: 129 * 1024 * 1024 } as Blob)).rejects.toMatchObject({ code: 'limit' })
  })

  it('rejects unexpected paths, missing binaries, invalid image bytes and wrong format versions', async () => {
    await saveReedImage('img:one', original, output)
    const pack = await exportReed([article])
    for (const damage of [
      (zip: JSZip) => zip.file('../extra', 'surprise'),
      (zip: JSZip) => zip.remove('images/1-rendered.png'),
      (zip: JSZip) => zip.file('images/1-rendered.png', '<svg/>', { createFolders: false }),
      (zip: JSZip) => zip.file('manifest.json', '{"version":2}'),
    ]) {
      const zip = damage(await JSZip.loadAsync(await pack.blob.arrayBuffer()))
      const broken = new Blob([await zip.generateAsync({ type: 'arraybuffer' })])
      await expect(importReed(broken)).rejects.toMatchObject({ code: 'invalid' })
    }
  })
})

describe('local image store and preview', () => {
  it('reports a storage failure instead of claiming to have retained a local copy', async () => {
    vi.stubGlobal('indexedDB', undefined)
    await expect(saveReedImage('img:a', original, output)).rejects.toMatchObject({ code: 'storage' })
    await expect(readReedImage('img:a')).rejects.toMatchObject({ code: 'storage' })
    expect(await readReedImage('https://external.test/no-copy.jpg')).toBeUndefined()
  })

  it('never overwrites an old image and rolls back earlier writes on collision', async () => {
    await saveReedImage('img:a', original, output)
    await expect(addReedImages([
      { ref: 'img:b', original, rendered: output }, { ref: 'img:a', original, rendered: original },
    ])).rejects.toMatchObject({ code: 'storage' })
    expect(await readReedImage('img:b')).toBeUndefined()
    expect((await readReedImage('img:a'))?.rendered.type).toBe('image/png')
  })

  it('distinguishes same-site images from unrelated URLs with the same key', () => {
    vi.stubGlobal('location', new URL('https://example.test/app'))
    expect(reedImageRef('/api/img/a')).toBe('img:a')
    expect(reedImageRef('https://example.test/api/img/%E5%B1%B1.png')).toBe('img:山.png')
    expect(reedImageRef('https://other.test/api/img/a')).toBeUndefined()
    expect(reedImageRef('img:../x')).toBeUndefined()
  })

  it('falls back after a public failure, reports it, and never calls fetch for a local reference', async () => {
    const signal = new AbortController().signal
    const onChange = vi.fn()
    const unsubscribe = subscribeReedImages(onChange)
    const before = reedImageRevision()
    await saveReedImage('img:expired', original, output)
    await saveReedImage('reed-local:x', original, output)
    const read = vi.fn().mockRejectedValue(new Error('offline'))
    expect((await reedPreviewBlob('img:expired', read, signal)).type).toBe('image/png')
    expect((await reedPreviewBlob('reed-local:x', read, signal)).type).toBe('image/png')
    expect(read).toHaveBeenCalledOnce()
    expect(isReedImageUnavailable('img:expired')).toBe(true)
    reportReedImage('img:expired', true)
    expect(isReedImageUnavailable('img:expired')).toBe(false)
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(reedImageRevision()).toBe(before + 2)
    unsubscribe()
  })
})
