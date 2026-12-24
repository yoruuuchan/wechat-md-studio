import { afterAll, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { documentHash } from '../lib/doc-hash'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reed-docs-upgrade-'))
const file = path.join(dir, 'legacy.db')
const legacy = new DatabaseSync(file)
// The previous release created hash before appending deletedAt and source.
// Keep its original v2 token independent of the current hash implementation.
legacy.exec(`
  CREATE TABLE docs (
    id TEXT PRIMARY KEY,
    ownerId INTEGER NOT NULL,
    name TEXT NOT NULL,
    content TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL,
    savedAt INTEGER,
    hash TEXT,
    deletedAt INTEGER,
    source TEXT
  );
  INSERT INTO docs VALUES ('old', 1, '旧稿件', '原有正文', 100, 102, 101, 'be1cfab8eee7fde9', NULL, 'agent:test');
`)
legacy.close()
process.env.DATABASE_URL = `file:${file}`
const { getDb, getSqlite } = await import('./connection')
const { docs } = await import('../../db/schema')

afterAll(() => {
  getSqlite().close()
  fs.unlinkSync(file)
  fs.rmdirSync(dir)
})

it('adds nullable layout to pre-layout documents without changing metadata or version', async () => {
  const [doc] = await getDb().select().from(docs)
  expect(doc).toMatchObject({
    id: 'old', ownerId: 1, name: '旧稿件', content: '原有正文',
    createdAt: new Date(100_000), updatedAt: new Date(102_000), savedAt: new Date(101_000),
    deletedAt: null, source: 'agent:test', hash: 'be1cfab8eee7fde9', layout: null,
  })
  expect(documentHash(doc.name, doc.content, doc.layout)).toBe(doc.hash)
})
