// @vitest-environment jsdom
import { Blob as NodeBlob } from 'node:buffer'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deactivateCardTemplate, getLoadedCardTemplate, parseCardTemplateSource } from './card-template'
import { closeCardTemplateStore, listCardTemplateRecords, saveCardTemplateRecord } from './card-template-store'
import { isReedImageUnavailable, saveReedImage } from './reed-assets'
import { exportReed, importReed } from './reed-package'
import { hasPreviewOnlyImage, previewOnlyHtml, watchReedPreview } from './reed-preview'

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('Blob', NodeBlob)
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unexpected network')))
  URL.createObjectURL = vi.fn(() => 'blob:test-only')
  URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
  closeCardTemplateStore()
  vi.unstubAllGlobals()
})

describe('local-only preview', () => {
  it('restores a local image, prevents its selection from being shared and releases the object URL', async () => {
    const root = document.createElement('section')
    const image = new Blob(['image'], { type: 'image/png' })
    await saveReedImage('reed-local:abc', image, image)
    root.innerHTML = previewOnlyHtml('<p>hello</p><img src="reed-local:abc"/><img src="reed-local:abc"/>')
    expect(root.querySelector('img')!.hasAttribute('src')).toBe(false)
    expect(hasPreviewOnlyImage(root.innerHTML)).toBe(true)
    const stop = watchReedPreview(root)
    await vi.waitFor(() => expect(root.querySelectorAll('img[src="blob:test-only"]')).toHaveLength(2))
    expect(URL.createObjectURL).toHaveBeenCalledOnce()
    expect(hasPreviewOnlyImage(root.innerHTML)).toBe(true)
    expect(hasPreviewOnlyImage('<p>blob:abc</p><img src="https://example.test/api/img/abc">')).toBe(false)
    stop()
    await vi.waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-only'))
    expect(fetch).not.toHaveBeenCalled()
  })

  it('flags an expired URL even when a local copy loads successfully', async () => {
    const root = document.createElement('section')
    const image = new Blob(['image'], { type: 'image/png' })
    await saveReedImage('img:expired', image, image)
    root.innerHTML = previewOnlyHtml('<img src="/api/img/expired">')
    const stop = watchReedPreview(root)
    root.querySelector('img')!.dispatchEvent(new Event('error'))
    await vi.waitFor(() => expect(root.querySelector('img')?.src).toBe('blob:test-only'))
    root.querySelector('img')!.dispatchEvent(new Event('load'))
    expect(isReedImageUnavailable('img:expired')).toBe(true)
    stop()
  })

  it('reports missing local bytes without asking a server for a private reference', async () => {
    const root = document.createElement('section')
    root.innerHTML = previewOnlyHtml('<img src="reed-local:missing">')
    const missing = vi.fn()
    const stop = watchReedPreview(root, missing)
    await vi.waitFor(() => expect(missing).toHaveBeenCalledOnce())
    expect(fetch).not.toHaveBeenCalled()
    stop()
  })
})

describe('portable custom templates', () => {
  it('only bundles an authorized template and imports a new local instance including its picks', async () => {
    const source = 'examples/card-templates/example'
    const zip = new JSZip()
    for (const path of readdirSync(source, { recursive: true, encoding: 'utf8' })) {
      if (path.includes('.')) zip.file(path.replace(/\\/g, '/'), readFileSync(join(source, path)))
    }
    const record = await parseCardTemplateSource(await zip.generateAsync({ type: 'arraybuffer' }), 'example')
    await saveCardTemplateRecord(record)
    const pick = { colors: { paper: { '--ink': '#000' } }, fonts: {} }
    const doc = {
      name: 'Article', content: '# Hello',
      layout: {
        card: { template: record.template, ratio: '3:4', background: 'paper' },
        picks: { [record.template]: pick },
      },
    }
    expect(await exportReed([doc])).toMatchObject({ missingTemplates: 1, templateCount: 0 })
    const pack = await exportReed([doc], { includeTemplates: true })
    expect(pack).toMatchObject({ missingTemplates: 0, templateCount: 1 })
    const changed = vi.fn()
    window.addEventListener('reed:templates-imported', changed, { once: true })
    const restored = await importReed(pack.blob)
    expect(restored.templateCount).toBe(1)
    expect(changed).toHaveBeenCalledOnce()
    const id = restored.docs[0].layout?.card?.template ?? ''
    expect(id).toMatch(/^custom\.portable-/)
    expect(restored.docs[0].layout?.picks).toEqual({ [id]: pick })
    expect(getLoadedCardTemplate(id)?.manifest.id).toBe(record.parsed.manifest.id)
    const all = await listCardTemplateRecords()
    expect(all).toHaveLength(2)
    expect(all.find((item) => item.template === id)?.localOnly).toBe(true)
    expect(all.find((item) => item.id === record.id)?.raw).toEqual(record.raw)
    expect(fetch).not.toHaveBeenCalled()
    deactivateCardTemplate(id)
  })
})
