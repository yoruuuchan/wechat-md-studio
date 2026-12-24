/** Local source files and rendered bytes share one immutable image reference. */
export interface ReedImage {
  ref: string
  original: Blob
  rendered: Blob
  /** A partial import uses the rendered copy as the only available recrop source. */
  originalMissing?: boolean
}

export class ReedError extends Error {
  readonly code: 'invalid' | 'limit' | 'storage' | 'unreadable'

  constructor(code: ReedError['code'], cause?: unknown) {
    super(code, { cause })
    this.name = 'ReedError'
    this.code = code
  }
}

const STORE = 'images'
const LOCAL = /^reed-local:[\w-]{1,128}$/
const PUBLIC = /^img:[\w.\u4e00-\u9fff-]{1,200}$/

export function isReedLocal(src: string): boolean {
  return LOCAL.test(src)
}

/** Accept this site's exact image route, never a third party with a similar path. */
export function reedImageRef(src: string): string | undefined {
  if (isReedLocal(src)) return src
  if (src.startsWith('img:')) {
    try {
      const ref = decodeURIComponent(src)
      if (PUBLIC.test(ref)) return ref
    } catch { /* Not a reference we can look up. */ }
    return
  }
  if (typeof location === 'undefined' || !src.includes('/api/img/')) return
  try {
    const url = new URL(src, location.href)
    if (url.origin !== location.origin || url.search || url.hash || url.username || url.password) return
    const key = /^\/api\/img\/([^/]+)$/.exec(url.pathname)?.[1]
    if (key) return reedImageRef('img:' + key)
  } catch { /* An invalid URL cannot name a local copy. */ }
}

/** A separate database avoids upgrading or blocking document persistence. */
function openImages(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('mopai.reed-images', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'ref' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('IndexedDB blocked'))
  })
}

async function transact<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => () => T): Promise<T> {
  let db: IDBDatabase | undefined
  try {
    db = await openImages()
    const tx = db.transaction(STORE, mode)
    return await new Promise<T>((resolve, reject) => {
      tx.onabort = () => reject(tx.error)
      try {
        const result = action(tx.objectStore(STORE))
        tx.oncomplete = () => resolve(result())
      } catch (error) {
        tx.abort()
        reject(error)
      }
    })
  } catch (error) {
    throw new ReedError('storage', error)
  } finally {
    db?.close()
  }
}

export function readReedImage(src: string): Promise<ReedImage | undefined> {
  const ref = reedImageRef(src)
  if (!ref) return Promise.resolve(undefined)
  return transact('readonly', (store) => {
    const request = store.get(ref) as IDBRequest<ReedImage | undefined>
    return () => request.result
  })
}

/** A duplicate or quota failure aborts the entire import, including earlier rows. */
export async function addReedImages(images: readonly ReedImage[]): Promise<void> {
  if (!images.length) return
  await transact('readwrite', (store) => {
    for (const image of images) {
      const ref = reedImageRef(image.ref)
      if (!ref || !image.original.size || !image.rendered.size) throw new Error('Invalid image')
      store.add({ ref, original: image.original, rendered: image.rendered, originalMissing: image.originalMissing })
    }
    return () => undefined
  })
}

export function saveReedImage(ref: string, original: Blob, rendered: Blob): Promise<void> {
  return addReedImages([{ ref, original, rendered }])
}

// Public reachability is an observation for this tab, never a durable verdict.
const unavailable = new Set<string>()
const listeners = new Set<() => void>()
let revision = 0

export function subscribeReedImages(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function reedImageRevision(): number {
  return revision
}

export function isReedImageUnavailable(src: string): boolean {
  return unavailable.has(reedImageRef(src) ?? '')
}

export function reportReedImage(src: string, ready: boolean): void {
  const ref = reedImageRef(src)
  if (!ref || isReedLocal(ref)) return
  const alreadyReady = !unavailable.has(ref)
  if (alreadyReady === ready) return
  if (ready) unavailable.delete(ref)
  else unavailable.add(ref)
  revision++
  for (const listener of listeners) listener()
}

/** Raster outputs can use local bytes. A local reference must never hit fetch. */
export async function reedPreviewBlob(src: string, fetchRemote: () => Promise<Blob>, signal: AbortSignal): Promise<Blob> {
  const ref = reedImageRef(src)
  if (!ref) return fetchRemote()
  if (!isReedLocal(ref)) {
    try {
      const blob = await fetchRemote()
      reportReedImage(ref, true)
      return blob
    } catch (error) {
      signal.throwIfAborted()
      reportReedImage(ref, false)
      const image = await readReedImage(ref)
      if (!image) throw error
      return image.rendered
    }
  }
  const image = await readReedImage(ref)
  if (!image) throw new ReedError('unreadable')
  return image.rendered
}
