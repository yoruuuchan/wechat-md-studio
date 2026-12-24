/** User-initiated, local-only draft exchange. Load this module on demand. */
import JSZip from 'jszip'
import { z } from 'zod'
import { MaxImageBytes } from '@contracts/constants'
import { sniffImageMime } from '../../api/lib/image-type'
import {
  activateCardTemplate, deactivateCardTemplate, parseCardTemplateSource, type CardTemplateSourceRecord,
} from './card-template'
import { CARD_TEMPLATE_LIMITS, CardTemplateError } from './card-template-format'
import { readArchiveEntry } from './card-template-security'
import { deleteCardTemplateRecord, listCardTemplateRecords, saveCardTemplateRecord } from './card-template-store'
import { addReedImages, isReedLocal, readReedImage, ReedError, type ReedImage } from './reed-assets'
import { documents, resources, restoreReferences, type ReedSource } from './reed-document'

export { hasReedTemplates } from './reed-document'
export { ReedError } from './reed-assets'

const MiB = 1024 * 1024
const LIMIT = {
  file: 128 * MiB, unpacked: 160 * MiB, manifest: 32 * MiB, original: 64 * MiB,
  images: 512, templates: 16, templateContents: 64 * MiB,
}
const mime = z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const manifestSchema = z.object({
  format: z.literal('reed'),
  version: z.literal(1),
  docs: documents,
  images: z.array(z.object({
    ref: z.string().min(1).max(2048),
    rendered: mime,
    original: z.union([mime, z.literal('same'), z.literal('missing')]),
  }).strict()).max(LIMIT.images),
  templates: z.array(z.string().max(160)).max(LIMIT.templates),
}).strict()
type Manifest = z.infer<typeof manifestSchema>

function checkSize(actual: number, max: number) {
  if (actual > max) throw new ReedError('limit')
}

function receipt(manifest: Manifest, used: ReturnType<typeof resources>) {
  return {
    imageCount: manifest.images.length,
    templateCount: manifest.templates.length,
    missingImages: used.images.size - manifest.images.filter((image) => image.original !== 'missing').length,
    missingTemplates: used.templates.size - manifest.templates.length,
  }
}

function imagePath(index: number, part: 'rendered' | 'original', type: string) {
  return 'images/' + (index + 1) + '-' + part + '.' + type.slice(6)
}

function templatePath(index: number) {
  return 'templates/' + (index + 1) + '.reedcard'
}

async function templateRecords() {
  try {
    return await listCardTemplateRecords()
  } catch (error) {
    throw new ReedError('storage', error)
  }
}

export async function exportReed(input: readonly ReedSource[], options: { includeTemplates?: boolean } = {}) {
  if (input.some((doc) => doc.contentLoaded === false || doc.bodyState)) throw new ReedError('unreadable')
  const parsed = documents.safeParse(input)
  if (!parsed.success) throw new ReedError('invalid')
  const manifest: Manifest = { format: 'reed', version: 1, docs: parsed.data, images: [], templates: [] }
  const used = resources(manifest.docs)
  const zip = new JSZip()
  let total = 0
  const add = (name: string, bytes: Uint8Array) => {
    total += bytes.byteLength
    checkSize(total, LIMIT.file)
    zip.file(name, bytes, { createFolders: false })
  }
  // Do not fetch remote images, follow links, or inspect unreferenced local files.
  for (const ref of used.images) {
    const image = await readReedImage(ref)
    if (!image) continue
    const index = manifest.images.length
    checkSize(index + 1, LIMIT.images)
    checkSize(image.rendered.size, MaxImageBytes)
    const out = new Uint8Array(await image.rendered.arrayBuffer())
    const rendered = sniffImageMime(out)
    if (!rendered) continue
    add(imagePath(index, 'rendered', rendered), out)
    let original: Manifest['images'][number]['original'] = image.originalMissing ? 'missing' : 'same'
    if (!image.originalMissing && image.original !== image.rendered) {
      checkSize(image.original.size, LIMIT.original)
      const bytes = new Uint8Array(await image.original.arrayBuffer())
      original = sniffImageMime(bytes) ?? 'missing'
      if (original !== 'missing') add(imagePath(index, 'original', original), bytes)
    }
    manifest.images.push({ ref, rendered, original })
  }
  if (options.includeTemplates && used.templates.size) {
    const records = await templateRecords()
    let expanded = 0
    for (const id of used.templates) {
      const record = records.find((item) => item.template === id)
      if (!record) continue
      checkSize(manifest.templates.length + 1, LIMIT.templates)
      checkSize(record.raw.byteLength, CARD_TEMPLATE_LIMITS.archiveBytes)
      for (const file of record.parsed.files) expanded += file.bytes.byteLength
      checkSize(expanded, LIMIT.templateContents)
      add(templatePath(manifest.templates.length), new Uint8Array(record.raw))
      manifest.templates.push(id)
    }
  }
  const json = new TextEncoder().encode(JSON.stringify(manifest))
  checkSize(json.byteLength, LIMIT.manifest)
  add('manifest.json', json)
  const buffer = await zip.generateAsync({ type: 'arraybuffer', compression: 'STORE' })
  checkSize(buffer.byteLength, LIMIT.file)
  return { blob: new Blob([buffer], { type: 'application/zip' }), ...receipt(manifest, used) }
}

/** Enforce both the declared sizes and actual bytes while JSZip streams each entry. */
async function reader(file: Blob) {
  checkSize(file.size, LIMIT.file)
  const zip = await JSZip.loadAsync(await file.arrayBuffer())
  const files = new Map<string, JSZip.JSZipObject>()
  const entries = Object.values(zip.files)
  checkSize(entries.length, 1 + LIMIT.images * 2 + LIMIT.templates)
  for (const entry of entries) {
    if (entry.dir || (entry.unsafeOriginalName && entry.unsafeOriginalName !== entry.name)) {
      throw new ReedError('invalid')
    }
    files.set(entry.name, entry)
  }
  let remaining = LIMIT.unpacked
  const read = async (path: string, limit: number) => {
    const entry = files.get(path)
    if (!entry) throw new ReedError('invalid')
    files.delete(path)
    const allowed = Math.min(remaining, limit)
    const size = (entry as unknown as { _data?: { uncompressedSize: number } })._data?.uncompressedSize
    if (size !== undefined) checkSize(size, allowed)
    const bytes = await readArchiveEntry(entry, allowed)
    remaining -= bytes.byteLength
    return bytes
  }
  const readImage = async (index: number, part: 'original' | 'rendered', type: string) => {
    const bytes = await read(imagePath(index, part, type), part === 'original' ? LIMIT.original : MaxImageBytes)
    if (sniffImageMime(bytes) !== type) throw new ReedError('invalid')
    return new Blob([bytes.buffer as ArrayBuffer], { type })
  }
  return { read, readImage, files }
}

function freshId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** A private template copy gets a new runtime id and stays out of account sync. */
async function install(templates: CardTemplateSourceRecord[], images: ReedImage[]) {
  const installed: CardTemplateSourceRecord[] = []
  try {
    for (const template of templates) {
      await activateCardTemplate(template)
      installed.push(template)
      await saveCardTemplateRecord(template)
    }
    await addReedImages(images)
  } catch (error) {
    for (const template of installed) deactivateCardTemplate(template.template)
    await Promise.allSettled(installed.map((template) => deleteCardTemplateRecord(template.id)))
    throw new ReedError('storage', error)
  }
  if (installed.length) window.dispatchEvent(new Event('reed:templates-imported'))
}

async function unpack(file: Blob) {
  const { read, readImage, files } = await reader(file)
  const text = new TextDecoder('utf-8', { fatal: true }).decode(await read('manifest.json', LIMIT.manifest))
  const manifest = manifestSchema.parse(JSON.parse(text))
  const used = resources(manifest.docs)
  const images: ReedImage[] = []
  const references = new Map<string, string>()
  for (const [index, item] of manifest.images.entries()) {
    if (!used.images.has(item.ref) || references.has(item.ref)) throw new ReedError('invalid')
    const ref = 'reed-local:' + freshId()
    const rendered = await readImage(index, 'rendered', item.rendered)
    const original = item.original === 'same' || item.original === 'missing' ? rendered
      : await readImage(index, 'original', item.original)
    references.set(item.ref, ref)
    images.push({ ref, original, rendered, originalMissing: item.original === 'missing' })
  }
  // A missing asset must not accidentally bind to an existing local file by id.
  for (const ref of used.images) {
    if (isReedLocal(ref) && !references.has(ref)) references.set(ref, 'reed-local:' + freshId())
  }
  const templates: CardTemplateSourceRecord[] = []
  const templateIds = new Map<string, string>()
  let expanded = 0
  for (const [index, id] of manifest.templates.entries()) {
    if (!used.templates.has(id) || templateIds.has(id)) throw new ReedError('invalid')
    const bytes = await read(templatePath(index), CARD_TEMPLATE_LIMITS.archiveBytes)
    const record = await parseCardTemplateSource(bytes.buffer as ArrayBuffer, 'portable-' + freshId())
    for (const file of record.parsed.files) expanded += file.bytes.byteLength
    checkSize(expanded, LIMIT.templateContents)
    if (manifest.docs.some(({ layout }) => record.parsed.manifest.kind === 'long'
      ? layout?.card?.template === id : layout?.long?.template === id)) throw new ReedError('invalid')
    record.localOnly = true
    templates.push(record)
    templateIds.set(id, record.template)
  }
  if (files.size) throw new ReedError('invalid')
  for (const doc of manifest.docs) restoreReferences(doc, references, templateIds)
  // All paths, assets, documents and nested template packages passed validation.
  await install(templates, images)
  return { docs: manifest.docs, ...receipt(manifest, used) }
}

export async function importReed(file: Blob) {
  try {
    return await unpack(file)
  } catch (error) {
    if (error instanceof ReedError) throw error
    if (error instanceof CardTemplateError && error.code.startsWith('archive-too-large')) {
      throw new ReedError('limit', error)
    }
    throw new ReedError('invalid', error)
  }
}
