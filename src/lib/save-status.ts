import { sameLayout } from '@contracts/article-layout'
import type { DocRecord } from './store'

export type SavedVersion = Pick<DocRecord, 'name' | 'content' | 'layout'>
export interface LocalSaveReceipt extends DocRecord {
  at: number | null
}

export interface ArticleSaveStatus {
  id: string
  local: 'loading' | 'saving' | 'saved' | 'error'
  localSavedAt: number | null
  cloud: 'signed-out' | 'unarchived' | 'loading' | 'pending' | 'saving' | 'synced' | 'conflict' | 'error'
  recovery?: DocRecord['recovery']
}

export function sameSavedVersion(a: SavedVersion | undefined, b: SavedVersion): boolean {
  return a?.name === b.name && a.content === b.content && sameLayout(a.layout, b.layout)
}

/**
 * The reply to an explicit save can say `missing`: the row was purged on another
 * device between the server's read and its compare-and-swap. The local body
 * stays, but the article is no longer in the archive, and the old save base no
 * longer describes any row — both claims are dropped, so nothing reads "synced"
 * and the next successful archive still starts from an explicit action.
 */
export function unarchiveAfterMissing<T extends Pick<DocRecord, 'savedAt' | 'baseHash'>>(doc: T): T {
  return { ...doc, savedAt: null, baseHash: null }
}

export function sameLocalReceipt(a: LocalSaveReceipt | undefined, b: DocRecord): boolean {
  return Boolean(a && a.id === b.id && sameSavedVersion(a, b) &&
    a.autoName === b.autoName && a.updatedAt === b.updatedAt && a.localRevision === b.localRevision &&
    a.savedAt === b.savedAt && a.deletedAt === b.deletedAt &&
    (a.baseHash ?? null) === (b.baseHash ?? null) && (a.source ?? null) === (b.source ?? null) &&
    (a.contentLoaded !== false) === (b.contentLoaded !== false) && a.bodyState === b.bodyState &&
    a.recovery?.kind === b.recovery?.kind && a.recovery?.at === b.recovery?.at &&
    JSON.stringify(a.remoteMcp ?? null) === JSON.stringify(b.remoteMcp ?? null))
}

/** Derive status for one article; a different article's request is never proof. */
export function articleSaveStatus(input: {
  doc: DocRecord
  enabled: boolean
  settled: boolean
  localReceipt?: LocalSaveReceipt
  localFailed: boolean
  cloudVersion?: SavedVersion
  cloudSaving: boolean
  cloudFailed: boolean
  cloudLoadFailed: boolean
  conflict: boolean
}): ArticleSaveStatus {
  const { doc } = input
  const readable = doc.contentLoaded !== false
  const stored = readable && sameLocalReceipt(input.localReceipt, doc)
  const local = !readable
    ? doc.bodyState === 'read-failed' || doc.bodyState === 'missing' ? 'error' : 'loading'
    : stored ? 'saved' : input.localFailed ? 'error' : 'saving'
  let cloud: ArticleSaveStatus['cloud']
  if (!input.enabled) cloud = 'signed-out'
  else if (input.conflict) cloud = 'conflict'
  else if (input.cloudSaving) cloud = 'saving'
  else if (doc.savedAt !== null && sameSavedVersion(input.cloudVersion, doc)) cloud = 'synced'
  else if (input.cloudFailed) cloud = 'error'
  else if (doc.savedAt === null) cloud = 'unarchived'
  else if (input.cloudLoadFailed) cloud = 'error'
  else if (!input.settled || !readable) cloud = 'loading'
  else cloud = 'pending'
  return {
    id: doc.id,
    local,
    localSavedAt: stored ? input.localReceipt?.at ?? null : null,
    cloud,
    recovery: doc.recovery,
  }
}
