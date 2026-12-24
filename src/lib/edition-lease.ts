import { applyWholeEdition, type EditionMode } from '@contracts/edition'
import type { RemoteMcpBinding, RemoteMcpDoc, RemoteMcpSnapshot } from '@contracts/remote-mcp'
import { previousLayout } from './article-layout'
import { projectEdition } from './edition'
import { loadSettings, type DocRecord } from './store'

/** The server still grants access to a single text file. Give each platform a
 * separate lease key, so a token issued for the source can never be reused. */
export function sharedText(doc: DocRecord, mode: EditionMode | undefined = doc.remoteMcp?.edition?.mode) {
  if (!mode) return doc.content
  return projectEdition(doc.content, mode, doc.layout?.editions).source
}

// An orphaned "hide" edit may expose a previously hidden paragraph. Never
// send a fallback projection to an external editor before the author reviews it.
export function leaseNeedsReview(doc: DocRecord, mode = doc.remoteMcp?.edition?.mode) {
  return !!mode && projectEdition(doc.content, mode, doc.layout?.editions).stale
}

export function leaseView(doc: DocRecord) {
  return doc.remoteMcp?.edition
    ? { name: doc.remoteMcp.name, content: sharedText(doc) }
    : { name: doc.name, content: doc.content }
}

export function leaseKey(doc: DocRecord) {
  return doc.remoteMcp?.edition?.key ?? doc.id
}

export function bindingOf(snapshot: RemoteMcpSnapshot, edition?: RemoteMcpBinding['edition']): RemoteMcpBinding {
  return { id: snapshot.connection.id, baseHash: snapshot.doc.hash, name: snapshot.doc.name, ...(edition && { edition }) }
}

/** A change made while a read was in flight always wins. A platform rewrite
 * keeps its former base if the author already needed to review source changes. */
export function sameLeaseView(before: DocRecord, after: DocRecord) {
  if (before.remoteMcp?.id !== after.remoteMcp?.id || before.content !== after.content || before.name !== after.name) return false
  const mode = before.remoteMcp?.edition?.mode
  return !mode || before.layout?.editions?.[mode] === after.layout?.editions?.[mode] || sharedText(before) === sharedText(after)
}

export function withRemoteText(doc: DocRecord, remote: RemoteMcpDoc): DocRecord {
  const mode = doc.remoteMcp?.edition?.mode
  if (!mode) return { ...doc, content: remote.content, name: remote.name, updatedAt: remote.updatedAt, autoName: doc.name === remote.name && doc.autoName }
  if (sharedText(doc) === remote.content) return doc
  const layout = doc.layout ?? previousLayout(loadSettings())
  const previous = layout.editions?.[mode]
  const editions = applyWholeEdition(previous?.whole?.base ?? doc.content, mode, layout.editions, remote.content)
  if (previous?.cover) editions[mode]!.cover = previous.cover
  return { ...doc, layout: { ...layout, editions }, updatedAt: Math.max(remote.updatedAt, Date.now()) }
}
