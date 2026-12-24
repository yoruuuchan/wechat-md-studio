import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { ArticleLayout } from '../contracts/article-layout'

// The database path is read when the connection module loads, so it has to be
// set before docs-router (and therefore connection) is imported.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mopai-docs-'))
process.env.DATABASE_URL = `file:${path.join(dir, 'docs.db')}`

const { docsRouter } = await import('./docs-router')
const { createVisitorResolver } = await import('./lib/visitor')
const { contentHash, documentHash } = await import('./lib/doc-hash')
const { getDb } = await import('./queries/connection')
const { docs } = await import('../db/schema')
const { eq } = await import('drizzle-orm')

const user = {
  id: 1,
  unionId: 'u1',
  name: null,
  email: null,
  avatar: null,
  role: 'user' as const,
  createdAt: new Date(),
  updatedAt: new Date(),
  lastSignInAt: new Date(),
}

/** One caller per "device"; both write rows owned by the same account. */
function client(id = 1) {
  return docsRouter.createCaller({
    req: new Request('http://test/'),
    resHeaders: new Headers(),
    clientIp: '203.0.113.10',
    visitorIdentity: createVisitorResolver(new Headers(), new Headers()),
    user: { ...user, id },
  })
}
const caller = client()
const stranger = client(2)

const save = (id: string, content: string, extra: Record<string, unknown> = {}) =>
  caller.saveToDrafts({ id, name: id, content, updatedAt: Date.now(), ...extra })

describe('the recycle bin', () => {
  it('moves a doc out of every live list without destroying it', async () => {
    await save('a', '正文甲')
    expect((await caller.list()).items.map((d) => d.id)).toContain('a')

    const removed = await caller.remove({ id: 'a' })
    expect(removed).toEqual({ ok: true, removed: true })
    expect((await caller.list()).items.map((d) => d.id)).not.toContain('a')
    expect((await caller.drafts()).items.map((d) => d.id)).not.toContain('a')
    const trash = await caller.trash()
    expect(trash.map((d) => d.id)).toEqual(['a'])
    expect(trash[0].deletedAt).not.toBeNull()
  })

  it('reports when the account had no row to trash', async () => {
    // A local-only draft reaches this door too; the client must keep its own
    // copy when the account never held the article.
    const res = await caller.remove({ id: 'never-pushed' })
    expect(res).toEqual({ ok: true, removed: false })
    expect((await caller.trash()).map((d) => d.id)).not.toContain('never-pushed')
  })

  it('restores the content, not just the row', async () => {
    const res = await caller.restore({ id: 'a' })
    expect(res.doc?.content).toBe('正文甲')
    expect((await caller.get({ id: 'a' })).doc?.content).toBe('正文甲')
    expect(await caller.trash()).toEqual([])
  })

  it('keeps a trashed doc trashed when an auto-save lands on it', async () => {
    // The client holds the hash from its last sync; the debounced save can be
    // in flight when the delete happens, so the write itself still goes through
    // — but the row must stay in the bin.
    const live = (await caller.get({ id: 'a' })).doc!
    await caller.remove({ id: 'a' })
    const res = await caller.save({
      id: 'a',
      name: 'a',
      content: '改过的正文',
      updatedAt: Date.now(),
      baseHash: live.hash,
    })
    expect(res.ok).toBe(true)
    expect((await caller.list()).items.map((d) => d.id)).not.toContain('a')
    expect((await caller.trash()).map((d) => d.id)).toEqual(['a'])
    await caller.restore({ id: 'a' })
  })

  it('lets saving to the drafts box bring a trashed doc back', async () => {
    const live = (await caller.get({ id: 'a' })).doc!
    await caller.remove({ id: 'a' })
    // Also a compare-and-swap: the explicit save carries the base it saw.
    const res = await caller.saveToDrafts({
      id: 'a',
      name: 'a',
      content: '正文甲',
      updatedAt: Date.now(),
      baseHash: live.hash,
    })
    expect(res.ok).toBe(true)
    expect((await caller.list()).items.map((d) => d.id)).toContain('a')
    expect(await caller.trash()).toEqual([])
  })

  it('purges for good, and a later restore finds nothing', async () => {
    await save('b', '正文乙')
    await caller.remove({ id: 'b' })
    await caller.purge({ id: 'b' })
    expect(await caller.trash()).toEqual([])
    const res = await caller.restore({ id: 'b' })
    expect(res.doc).toBeUndefined()
    expect((await caller.list()).items.map((d) => d.id)).not.toContain('b')
    expect((await caller.get({ id: 'b' })).doc).toBeNull()
  })

  it('never touches another owner’s rows', async () => {
    await save('c', '正文丙')
    await stranger.remove({ id: 'c' })
    expect((await caller.list()).items.map((d) => d.id)).toContain('c')
    expect(await stranger.trash()).toEqual([])
    expect((await stranger.get({ id: 'c' })).doc).toBeNull()
    expect(await stranger.list()).toMatchObject({ total: 0, items: [] })
  })
})

describe('compare-and-swap saves', () => {
  it('keeps a stale save out and hands back the current text', async () => {
    const created = await save('cas-1', '第一版')
    const deviceA = client()
    const deviceB = client()

    // Both devices read the same version.
    const seenByA = (await deviceA.get({ id: 'cas-1' })).doc!
    const seenByB = (await deviceB.get({ id: 'cas-1' })).doc!
    expect(seenByA.hash).toBe(created.hash)
    expect(seenByB.hash).toBe(created.hash)

    // A writes first.
    const aSave = await deviceA.save({
      id: 'cas-1',
      name: 'cas-1',
      content: '第二版（A 写的）',
      updatedAt: Date.now(),
      baseHash: seenByA.hash,
    })
    expect(aSave).toMatchObject({ ok: true, missing: false })

    // B, holding the stale base, must not overwrite A's text.
    const bSave = await deviceB.save({
      id: 'cas-1',
      name: 'cas-1',
      content: '第二版（B 写的）',
      updatedAt: Date.now(),
      baseHash: seenByB.hash,
    })
    expect(bSave.ok).toBe(false)
    if (bSave.ok) throw new Error('unreachable')
    expect(bSave.conflict).toBe(true)
    expect(bSave.current.content).toBe('第二版（A 写的）')
    // Timestamp columns are stored at second granularity, so compare at that
    // resolution (this is exactly why `updatedAt` is not the lock).
    expect(created.savedAt).not.toBeNull()
    expect(bSave.current.savedAt).toBe(Math.floor((created.savedAt ?? 0) / 1000) * 1000)

    // The stored text is still A's version, not B's.
    expect((await caller.get({ id: 'cas-1' })).doc?.content).toBe('第二版（A 写的）')

    // Reading the conflict payload and retrying is the recovery path.
    const retry = await deviceB.save({
      id: 'cas-1',
      name: 'cas-1',
      content: '第三版（B 在 A 的基础上改的）',
      updatedAt: Date.now(),
      baseHash: bSave.current.hash,
    })
    expect(retry).toMatchObject({ ok: true })
    expect((await caller.get({ id: 'cas-1' })).doc?.content).toBe('第三版（B 在 A 的基础上改的）')
  })

  it('accepts an identical re-save even without a base hash', async () => {
    await save('cas-2', '没有变化')
    const res = await caller.save({
      id: 'cas-2',
      name: 'cas-2',
      content: '没有变化',
      updatedAt: Date.now(),
      baseHash: null,
    })
    expect(res).toMatchObject({ ok: true, missing: false })
  })

  it('versions a name-only edit and protects concurrent renames', async () => {
    const created = await save('cas-name', '名称并发测试')
    const deviceA = client()
    const deviceB = client()
    const seenByA = (await deviceA.get({ id: 'cas-name' })).doc!
    const seenByB = (await deviceB.get({ id: 'cas-name' })).doc!
    expect(seenByA.hash).toBe(created.hash)
    expect(seenByB.hash).toBe(created.hash)

    const first = await deviceA.save({
      id: 'cas-name',
      name: 'A 改的名字',
      content: '名称并发测试',
      updatedAt: Date.now(),
      baseHash: seenByA.hash,
    })
    expect(first.ok).toBe(true)
    if (!first.ok) throw new Error('unreachable')

    const stale = await deviceB.save({
      id: 'cas-name',
      name: 'B 改的名字',
      content: '名称并发测试',
      updatedAt: Date.now(),
      baseHash: seenByB.hash,
    })
    expect(stale.ok).toBe(false)
    if (stale.ok) throw new Error('unreachable')
    expect(stale.current).toMatchObject({ name: 'A 改的名字', content: '名称并发测试' })
    expect(stale.current.hash).toBe(first.hash)
  })

  it('accepts a legacy content hash once and upgrades it with the first edit', async () => {
    await save('cas-legacy', '旧版正文')
    const legacy = contentHash('旧版正文')
    await getDb().update(docs).set({ hash: legacy }).where(eq(docs.id, 'cas-legacy'))

    const res = await caller.save({
      id: 'cas-legacy',
      name: '旧版改名',
      content: '旧版正文',
      updatedAt: Date.now(),
      baseHash: legacy,
    })
    expect(res.ok).toBe(true)
    if (!res.ok) throw new Error('unreachable')
    expect(res.hash).toBe(documentHash('旧版改名', '旧版正文'))
    expect((await caller.get({ id: 'cas-legacy' })).doc).toMatchObject({
      name: '旧版改名',
      content: '旧版正文',
      hash: res.hash,
    })
  })

  it('reports missing instead of resurrecting a purged article', async () => {
    await save('cas-3', '要被彻底删掉的')
    await caller.remove({ id: 'cas-3' })
    await caller.purge({ id: 'cas-3' })
    const res = await caller.save({
      id: 'cas-3',
      name: 'cas-3',
      content: '还想自动保存回来',
      updatedAt: Date.now(),
    })
    expect(res).toMatchObject({ ok: true, missing: true })
    expect((await caller.get({ id: 'cas-3' })).doc).toBeNull()
  })

  it('applies the same lock to saveToDrafts', async () => {
    const created = await save('cas-4', '草稿第一版')
    const deviceB = client()
    await caller.save({
      id: 'cas-4',
      name: 'cas-4',
      content: '自动保存第二版',
      updatedAt: Date.now(),
      baseHash: created.hash,
    })

    const stale = await deviceB.saveToDrafts({
      id: 'cas-4',
      name: 'cas-4',
      content: 'B 直接存草稿',
      updatedAt: Date.now(),
      baseHash: created.hash,
    })
    expect(stale.ok).toBe(false)
    if (stale.ok) throw new Error('unreachable')
    expect(stale.current.content).toBe('自动保存第二版')
    expect((await caller.get({ id: 'cas-4' })).doc?.content).toBe('自动保存第二版')
  })

  it('still inserts when the row does not exist yet', async () => {
    const res = await caller.saveToDrafts({
      id: 'cas-5',
      name: 'cas-5',
      content: '新归档的稿子',
      updatedAt: Date.now(),
      baseHash: null,
    })
    expect(res).toMatchObject({ ok: true, conflict: false })
    expect((await caller.get({ id: 'cas-5' })).doc?.content).toBe('新归档的稿子')
  })
})

describe('article layout sync', () => {
  const layout = {
    themeId: 'golden',
    sig: { layout: '甲', proof: '乙', review: '丙' },
    card: { template: 'reed', ratio: '3:4', background: 'night' },
    long: { template: 'custom.public-blue-tech-recap', variant: 'blue', width: 1440, format: 'png' },
    picks: {
      reed: {
        colors: { night: { '--paper': '#fafafa', '--ink': '#111111' } },
        fonts: { '--body': { source: 'builtin', family: 'Noto Sans SC' } },
      },
    },
    manualDiagrams: true,
  } satisfies ArticleLayout
  const article = { name: '排版测试', content: '同一份正文', updatedAt: 1_700_000_000_000 }
  const originalHash = documentHash(article.name, article.content, layout)

  it('round-trips a draft through another device, backup export and restore', async () => {
    const id = 'layout-draft'
    const other = client()
    const saved = await caller.saveToDrafts({ id, ...article, layout })
    expect(saved).toMatchObject({ ok: true, hash: originalHash })
    expect(originalHash).not.toBe(documentHash(article.name, article.content))
    const expected = { id, name: article.name, content: article.content, layout, hash: originalHash }
    expect((await other.get({ id })).doc).toMatchObject(expected)
    expect((await other.getMany({ ids: [id] })).docs).toMatchObject([expected])
    await caller.remove({ id })
    expect((await other.restore({ id })).doc).toMatchObject(expected)
  })

  it('keeps the stored layout and version when an import replays the same text', async () => {
    const id = 'layout-import'
    const first = await caller.importLocal({ docs: [{ id, ...article, layout }] })
    expect(first).toEqual({ imported: 1, hashes: { [id]: originalHash } })
    const replay = await caller.importLocal({
      docs: [{ id, ...article, layout: { ...layout, themeId: 'paper' } }],
    })
    expect(replay).toEqual({ imported: 0, hashes: first.hashes })
    expect((await caller.get({ id })).doc).toMatchObject({ layout, hash: originalHash, savedAt: null })
  })

  it.each(['save', 'saveToDrafts'] as const)('%s accepts the same layout with reordered color keys and no base', async method => {
    const id = `layout-reordered-${method}`
    await caller.saveToDrafts({ id, ...article, layout })
    const colors = { night: { '--ink': '#111111', '--paper': '#fafafa' } }
    const reordered = { ...layout, picks: { reed: { ...layout.picks.reed, colors } } }
    expect(documentHash(article.name, article.content, reordered)).toBe(originalHash)
    const saved = await caller[method]({ id, ...article, layout: reordered })
    expect(saved).toMatchObject({ ok: true, hash: originalHash })
  })

  it.each(['save', 'saveToDrafts'] as const)('%s versions layout-only edits and rejects stale layouts', async method => {
    const id = `layout-stale-${method}`
    const other = client()
    await caller.saveToDrafts({ id, ...article, layout })
    const changed: ArticleLayout = { ...layout, card: { ...layout.card, ratio: '1:1' } }
    const hash = documentHash(article.name, article.content, changed)
    const saved = await caller[method]({ id, ...article, layout: changed, baseHash: originalHash })
    expect(saved).toMatchObject({ ok: true, hash, savedAt: article.updatedAt })
    expect(hash).not.toBe(originalHash)
    expect((await other.list()).items.find(row => row.id === id)?.hash).toBe(hash)
    const stale = { id, ...article, layout, baseHash: originalHash }
    const current = { id, content: article.content, layout: changed, hash }
    const conflict = { ok: false, conflict: true, current }
    expect(await other[method](stale)).toMatchObject(conflict)
    expect((await caller.get({ id })).doc).toMatchObject(current)
  })

  it('allows only one of two simultaneous edits to the same layout', async () => {
    const id = 'layout-race'
    await caller.saveToDrafts({ id, ...article, layout })
    const choices = [{ ...layout, themeId: 'paper' }, { ...layout, manualDiagrams: false }]
    const results = await Promise.all(choices.map(choice =>
      client().save({ id, ...article, layout: choice, baseHash: originalHash }),
    ))
    expect(results.filter(result => result.ok)).toHaveLength(1)
    const winner = results.findIndex(result => result.ok)
    const hash = documentHash(article.name, article.content, choices[winner])
    const current = { layout: choices[winner], hash }
    expect(results[winner]).toMatchObject({ hash })
    expect(results[1 - winner]).toMatchObject({ ok: false, conflict: true, current })
    expect((await caller.get({ id })).doc).toMatchObject(current)
  })

  it.each(['save', 'saveToDrafts'] as const)('preserves layout when an older client calls %s', async method => {
    const id = `layout-legacy-${method}`
    await caller.saveToDrafts({ id, ...article, layout })
    const content = '旧客户端改了正文'
    const saved = await client()[method]({ id, ...article, content, baseHash: originalHash })
    const hash = documentHash(article.name, content, layout)
    expect(saved).toMatchObject({ ok: true, hash })
    expect((await caller.get({ id })).doc).toMatchObject({ content, layout, hash })
  })
})

describe('importLocal', () => {
  it('is insert-only and reports the stored hash for every id', async () => {
    const first = await caller.importLocal({
      docs: [
        { id: 'imp-1', name: '本地稿', content: '浏览器里的正文', updatedAt: Date.now(), baseHash: null },
      ],
    })
    expect(first.imported).toBe(1)
    expect(first.hashes['imp-1']).toBe(documentHash('本地稿', '浏览器里的正文'))

    // A replay with different content must not clobber what is stored — the
    // merge that produces the local copy has its own place to put conflicts.
    const replay = await caller.importLocal({
      docs: [
        { id: 'imp-1', name: '本地稿', content: '重放时不一样的正文', updatedAt: Date.now(), baseHash: null },
      ],
    })
    expect(replay.imported).toBe(0)
    expect(replay.hashes['imp-1']).toBe(documentHash('本地稿', '浏览器里的正文'))
    expect((await caller.get({ id: 'imp-1' })).doc?.content).toBe('浏览器里的正文')

    // Imported work is a working copy, not an archived draft.
    expect((await caller.drafts()).items.map((d) => d.id)).not.toContain('imp-1')
    expect((await caller.list()).items.map((d) => d.id)).toContain('imp-1')
  })

  it('imports a 501-article backup in bounded batches', async () => {
    const bulk = client(22)
    const batchSize = 100
    const incoming = Array.from({ length: 501 }, (_, i) => ({
      id: `bulk-import-${i}`,
      name: `批量稿件 ${i}`,
      content: `批量正文 ${i}`,
      updatedAt: 1_700_000_000_000 + i,
      baseHash: null,
    }))
    let imported = 0
    for (let i = 0; i < incoming.length; i += batchSize) {
      const res = await bulk.importLocal({
        docs: incoming.slice(i, i + batchSize),
      })
      imported += res.imported
    }
    expect(imported).toBe(501)

    const stored = await getDb()
      .select({ id: docs.id, name: docs.name, content: docs.content })
      .from(docs)
      .where(eq(docs.ownerId, 22))
    expect(stored).toHaveLength(501)
    expect(stored.find((d) => d.id === 'bulk-import-500')).toMatchObject({
      name: '批量稿件 500',
      content: '批量正文 500',
    })
  })

  it('moves a 205-article backup in 100 / 100 / 5 batches and keeps every full body', async () => {
    const bulk = client(23)
    const incoming = Array.from({ length: 205 }, (_, i) => ({
      id: `chunk-import-${i}`,
      name: `分批稿件 ${i}`,
      content: `---\ntitles:\n  - 分批稿件 ${i}\n---\n\n## 第 ${i} 节\n\n正文 ${i} BODY-MARKER-${i}-END`,
      updatedAt: 1_700_100_000_000 + i,
      baseHash: null,
    }))

    // The client-side batching contract is what the browser sends: exact
    // 100-article requests, a short final chunk, and a per-id stored hash.
    const requestSizes: number[] = []
    let imported = 0
    for (let i = 0; i < incoming.length; i += 100) {
      const batch = incoming.slice(i, i + 100)
      requestSizes.push(batch.length)
      const res = await bulk.importLocal({ docs: batch })
      expect(res.imported).toBe(batch.length)
      for (const entry of batch) {
        expect(res.hashes[entry.id]).toBe(await documentHash(entry.name, entry.content))
      }
      imported += res.imported
    }
    expect(requestSizes).toEqual([100, 100, 5])
    expect(imported).toBe(205)

    // Every one of the 205 rows comes back with its complete name and body.
    // getMany takes at most 200 ids, so this is two calls, not 205 `get`s.
    const head = await bulk.getMany({ ids: incoming.slice(0, 200).map((d) => d.id) })
    const tail = await bulk.getMany({ ids: incoming.slice(200).map((d) => d.id) })
    const stored = [...head.docs, ...tail.docs]
    expect(stored).toHaveLength(205)
    for (const expected of incoming) {
      const row = stored.find((d) => d.id === expected.id)
      expect(row).toBeDefined()
      expect(row!.name).toBe(expected.name)
      expect(row!.content).toBe(expected.content)
      expect(row!.hash).toBe(await documentHash(expected.name, expected.content))
      // An import is a working copy until the owner saves it to the drafts box.
      expect(row!.savedAt).toBeNull()
    }
    expect((await bulk.get({ id: 'chunk-import-204' })).doc?.content).toBe(
      incoming[204].content,
    )

    // Working copies are listed (savedAt null), but do not appear in drafts.
    const firstPage = await bulk.list({ limit: 200, offset: 0 })
    expect(firstPage.total).toBe(205)
    expect(firstPage.items).toHaveLength(200)
    expect(firstPage.hasMore).toBe(true)
    expect(firstPage.items.every((d) => d.savedAt === null)).toBe(true)
    const secondPage = await bulk.list({ limit: 200, offset: 200 })
    expect(secondPage.items).toHaveLength(5)
    expect(secondPage.hasMore).toBe(false)

    const drafts = await bulk.drafts({ limit: 200, offset: 0 })
    expect(drafts.total).toBe(0)
    expect(drafts.items).toEqual([])
  })

  it('answers a same-id replay with the stored hash and never overwrites the body', async () => {
    const replay = client(24)
    const firstBody = '第一次导入的正文 ==保留=='
    const first = await replay.importLocal({
      docs: [
        {
          id: 'replay-1',
          name: '重放稿',
          content: firstBody,
          updatedAt: 1_700_200_000_000,
          baseHash: null,
        },
      ],
    })
    expect(first.imported).toBe(1)
    const storedHash = await documentHash('重放稿', firstBody)
    expect(first.hashes['replay-1']).toBe(storedHash)

    // A replay with a different body is insert-only: nothing is overwritten,
    // and the reply's hash is the server's row, not the incoming text.
    const incomingBody = '重放时不一样的正文 ==新=='
    const replayRes = await replay.importLocal({
      docs: [
        {
          id: 'replay-1',
          name: '重放稿',
          content: incomingBody,
          updatedAt: 1_700_200_999_000,
          baseHash: null,
        },
      ],
    })
    expect(replayRes.imported).toBe(0)
    expect(replayRes.hashes['replay-1']).toBe(storedHash)
    expect(replayRes.hashes['replay-1']).not.toBe(
      await documentHash('重放稿', incomingBody),
    )

    const got = await replay.get({ id: 'replay-1' })
    expect(got.doc?.content).toBe(firstBody)
    expect(got.doc?.hash).toBe(storedHash)
    expect(got.doc?.savedAt).toBeNull()
    expect((await replay.list({ limit: 200, offset: 0 })).items.map((d) => d.id)).toEqual([
      'replay-1',
    ])
    expect((await replay.drafts({ limit: 200, offset: 0 })).items).toEqual([])
  })
})

describe('the metadata list', () => {
  it('never ships article bodies and carries the concurrency hash', async () => {
    const marker = '这段话只应该出现在正文读取里-marker-9c1f'
    const res = await caller.saveToDrafts({
      id: 'meta-1',
      name: '元数据测试',
      content: `正文 ${marker}`,
      updatedAt: Date.now(),
      baseHash: null,
    })
    const listed = await caller.list({ limit: 200, offset: 0 })
    const row = listed.items.find((d) => d.id === 'meta-1')!
    expect(row).toBeDefined()
    expect(row.hash).toBe(res.hash)
    expect(row.hash).toBe(documentHash('元数据测试', `正文 ${marker}`))
    expect(JSON.stringify(listed)).not.toContain(marker)
    expect(row).not.toHaveProperty('content')
  })

  it('pages through the archive newest first and reports the total', async () => {
    const pager = client(9)
    for (let i = 1; i <= 5; i++) {
      await pager.saveToDrafts({
        id: `page-${i}`,
        name: `第${i}篇`,
        content: `正文 ${i}`,
        updatedAt: 1_700_000_000_000 + i * 1000,
        baseHash: null,
      })
    }
    const first = await pager.list({ limit: 2, offset: 0 })
    expect(first.total).toBe(5)
    expect(first.items.map((d) => d.id)).toEqual(['page-5', 'page-4'])
    expect(first.hasMore).toBe(true)

    const second = await pager.list({ limit: 2, offset: 2 })
    expect(second.items.map((d) => d.id)).toEqual(['page-3', 'page-2'])

    const last = await pager.list({ limit: 2, offset: 4 })
    expect(last.items.map((d) => d.id)).toEqual(['page-1'])
    expect(last.hasMore).toBe(false)
  })

  it('does not ship the archive with the list, however large it gets', async () => {
    const bulk = client(21)
    const markers: string[] = []
    for (let i = 0; i < 25; i++) {
      const marker = `列表标记-${i}-unique-body-token`
      markers.push(marker)
      await bulk.saveToDrafts({
        id: `bulk-${i}`,
        name: `批量 ${i}`,
        content: `正文内容 ${marker}`,
        updatedAt: Date.now(),
        baseHash: null,
      })
    }
    const page = await bulk.list({ limit: 10, offset: 0 })
    expect(page.total).toBe(25)
    expect(page.items).toHaveLength(10)
    expect(page.hasMore).toBe(true)
    // Not a single body rides along, on this page or any other.
    const wire = JSON.stringify(page)
    for (const marker of markers) expect(wire).not.toContain(marker)
    const secondPage = await bulk.list({ limit: 100, offset: 10 })
    const wire2 = JSON.stringify(secondPage)
    for (const marker of markers) expect(wire2).not.toContain(marker)
  })

  it('serves the body on demand and hides trashed articles', async () => {
    const res = await caller.saveToDrafts({
      id: 'meta-2',
      name: '按需读取',
      content: '只有 get 才拿得到的正文',
      updatedAt: Date.now(),
      baseHash: null,
    })
    const got = await caller.get({ id: 'meta-2' })
    expect(got.doc?.content).toBe('只有 get 才拿得到的正文')
    expect(got.doc?.hash).toBe(res.hash)
    expect((await caller.get({ id: 'no-such-doc' })).doc).toBeNull()

    await caller.remove({ id: 'meta-2' })
    expect((await caller.get({ id: 'meta-2' })).doc).toBeNull()
  })

  it('batches contents for a bundle export, live ids only', async () => {
    await caller.saveToDrafts({ id: 'many-1', name: '批量一', content: '批量正文一', updatedAt: Date.now(), baseHash: null })
    await caller.saveToDrafts({ id: 'many-2', name: '批量二', content: '批量正文二', updatedAt: Date.now(), baseHash: null })
    await caller.remove({ id: 'many-2' })

    const res = await caller.getMany({ ids: ['many-1', 'many-2', 'missing-id'] })
    expect(res.docs.map((d) => d.id)).toEqual(['many-1'])
    expect(res.docs[0].content).toBe('批量正文一')
    expect(res.docs[0].hash).toBe(documentHash('批量一', '批量正文一'))
  })
})

describe('the drafts box', () => {
  it('derives card stats server-side without shipping bodies', async () => {
    const body = [
      '---',
      'titles:',
      '  - 草稿卡片',
      '---',
      '',
      '## KICKER | 第一节 起点',
      '',
      '![图注](img:key-1)',
      '',
      ':::carousel 4:3 一组图',
      '![a](img:key-2)',
      ':::',
      '',
      '## 第二节',
    ].join('\n')
    await caller.saveToDrafts({ id: 'draft-1', name: '草稿卡片', content: body, updatedAt: Date.now(), baseHash: null })

    const page = await caller.drafts({ q: '', sort: 'savedAt', withImages: false, limit: 100, offset: 0 })
    const card = page.items.find((c) => c.id === 'draft-1')!
    expect(card).toBeDefined()
    expect(card.chars).toBe(body.replace(/\s/g, '').length)
    expect(card.images).toBe(2)
    expect(card.carousels).toBe(1)
    expect(card.hasImages).toBe(true)
    expect(card.headings).toEqual(['第一节 起点', '第二节'])
    expect(JSON.stringify(page)).not.toContain('img:key-1')
    expect(card).not.toHaveProperty('content')
  })

  it('searches the body server-side and filters on images', async () => {
    await caller.saveToDrafts({ id: 'draft-2', name: '普通稿', content: '里面有 特殊词条 这个词', updatedAt: Date.now(), baseHash: null })
    await caller.saveToDrafts({ id: 'draft-3', name: '带图稿', content: '词条 也有，还带 ![图](img:k)', updatedAt: Date.now(), baseHash: null })

    const byBody = await caller.drafts({ q: '特殊词条', sort: 'savedAt', withImages: false, limit: 100, offset: 0 })
    expect(byBody.items.map((c) => c.id)).toEqual(['draft-2'])
    expect(byBody.total).toBe(1)

    const withImages = await caller.drafts({ q: '词条', sort: 'savedAt', withImages: true, limit: 100, offset: 0 })
    expect(withImages.items.map((c) => c.id)).toEqual(['draft-3'])

    const sorted = await caller.drafts({ q: '', sort: 'images', withImages: false, limit: 100, offset: 0 })
    expect(sorted.items[0].images).toBeGreaterThanOrEqual(sorted.items.at(-1)!.images)
  })

  it('pages the drafts box and keeps the count stable', async () => {
    const pager = client(11)
    for (let i = 1; i <= 4; i++) {
      await pager.saveToDrafts({
        id: `dpage-${i}`,
        name: `草稿${i}`,
        content: `草稿正文${i}`,
        updatedAt: Date.now(),
        baseHash: null,
      })
    }
    const page1 = await pager.drafts({ q: '', sort: 'savedAt', withImages: false, limit: 2, offset: 0 })
    expect(page1.total).toBe(4)
    expect(page1.items).toHaveLength(2)
    const page2 = await pager.drafts({ q: '', sort: 'savedAt', withImages: false, limit: 2, offset: 2 })
    expect(page2.items).toHaveLength(2)
    const ids = new Set([...page1.items, ...page2.items].map((c) => c.id))
    expect(ids.size).toBe(4)
  })
})
