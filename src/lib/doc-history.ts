import { sameLayout } from '@contracts/article-layout'
import { toast } from 'sonner'
import { createDoc, type DocRecord } from './store'
import { t } from './i18n'

export const HISTORY_LIMIT = { auto: 20, named: 10 }
type Article = Pick<DocRecord, 'name' | 'content' | 'layout' | 'contentLoaded'>
export interface DocVersion extends Article {
  id: number
  docId: string
  at: number
  kind: 'auto' | 'named' | 'remote'
  label?: string
}

export function sameVersion(a: Article, b: Article): boolean {
  return a.content === b.content && sameLayout(a.layout, b.layout)
}

/** Copy only user-authored fields. In particular, never inherit a lease or sync base. */
export function copyArticle(article: Article, restored = false): DocRecord {
  if (article.contentLoaded === false) throw new Error(t('library.unloaded'))
  const suffix = t(restored ? 'history.restoredSuffix' : 'library.copySuffix')
  const name = (article.name || t('common.unnamedDoc')).slice(0, 200 - suffix.length) + suffix
  return {
    ...createDoc(), name, content: article.content, autoName: false,
    layout: article.layout && structuredClone(article.layout),
  }
}

// Keep upgrades, quota errors and the lifetime of this cache independent of the body store.
function openHistory(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('reed.history', 1)
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('versions', { keyPath: 'id', autoIncrement: true })
      store.createIndex('byDoc', 'docId')
      store.createIndex('byGroup', ['docId', 'group'])
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore, done: (value: T) => void) => void): Promise<T> {
  const db = await openHistory()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('versions', mode)
      let result: T
      tx.oncomplete = () => resolve(result)
      tx.onabort = () => reject(tx.error ?? new Error('History transaction aborted'))
      run(tx.objectStore('versions'), value => { result = value })
    })
  } finally {
    db.close()
  }
}

const listeners = new Set<(docId: string) => void>()
export function subscribeToHistory(listener: (docId: string) => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export async function saveVersion(
  doc: DocRecord, reason: { kind: 'named'; label: string } | { kind: 'auto' | 'remote' } = { kind: 'auto' },
): Promise<boolean> {
  if (doc.deletedAt || doc.contentLoaded === false) return false
  const entry = { docId: doc.id, name: doc.name, content: doc.content, layout: doc.layout, at: Date.now(), ...reason }
  const saved = await transaction<boolean>('readwrite', (store, done) => {
    // Compare, insert and prune inside one transaction even when two tabs fire together.
    const latest = store.index('byDoc').openCursor(doc.id, 'prev')
    latest.onsuccess = () => {
      const previous: DocVersion | undefined = latest.result?.value
      if (previous && reason.kind !== 'named' && sameVersion(previous, entry)) {
        if (reason.kind === 'remote' && previous.kind === 'auto') {
          store.put({ ...previous, kind: 'remote' })
          done(true)
        } else done(false)
        return
      }
      const group = reason.kind === 'named' ? 'named' : 'auto'
      const limit = HISTORY_LIMIT[group]
      const keys = store.index('byGroup').getAllKeys([doc.id, group])
      keys.onsuccess = () => {
        for (const id of keys.result.slice(0, Math.max(0, keys.result.length + 1 - limit))) store.delete(id)
        store.add({ ...entry, group })
        done(true)
      }
    }
  })
  if (saved) listeners.forEach(notify => notify(doc.id))
  return saved
}

export function listVersions(docId: string): Promise<DocVersion[]> {
  return transaction('readonly', (store, done) => {
    const request = store.index('byDoc').getAll(docId)
    request.onsuccess = () => done(request.result.reverse())
  })
}

export async function deleteVersions(docId: string): Promise<void> {
  await transaction<void>('readwrite', (store, done) => {
    const request = store.index('byDoc').getAllKeys(docId)
    request.onsuccess = () => {
      for (const key of request.result) store.delete(key)
      done()
    }
  })
  listeners.forEach(notify => notify(docId))
}

export async function checkpointBeforeReplace(doc: DocRecord) {
  try {
    await saveVersion(doc, { kind: 'remote' })
  } catch {
    toast.error(t('history.writeError'), { id: 'history-error' })
  }
}
