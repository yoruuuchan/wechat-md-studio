import { DatabaseSync } from 'node:sqlite'
import { drizzle } from 'drizzle-orm/sqlite-proxy'
import fs from 'node:fs'
import path from 'node:path'
import { env } from '../lib/env'
import { documentHash } from '../lib/doc-hash'
import * as schema from '@db/schema'

/**
 * SQLite via Node's built-in driver — no external process, no extra memory.
 * Drizzle has no `node:sqlite` driver yet, so `sqlite-proxy` is driven by a
 * callback that runs each statement synchronously and hands back rows.
 *
 * IMPORTANT: use core queries (`select/insert/update/delete`), not the
 * relational API (`db.query.<table>.findFirst`). Drizzle's relational layer
 * maps rows by column *name*, while sqlite-proxy supplies positional values, so
 * findFirst returns rows of nulls regardless of what the driver does. Core
 * queries use the positional path this driver is built for.
 */
function resolveDbPath(): string {
  const raw = env.databaseUrl || 'file:./mopai.db'
  const withoutScheme = raw.startsWith('file:') ? raw.slice('file:'.length) : raw
  return path.resolve(withoutScheme)
}

function openDatabase(): DatabaseSync {
  const file = resolveDbPath()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  // Uploads reserve their quota with `BEGIN IMMEDIATE`, which is also how two
  // service processes sharing this file stay honest with each other. Wait for
  // the other writer instead of turning a normal burst into SQLITE_BUSY / 500.
  db.exec('PRAGMA busy_timeout = 5000')
  // Tables, created on first use — no migration tooling needed at this size.
  db.exec(`
    CREATE TABLE IF NOT EXISTS files (
      key TEXT PRIMARY KEY,
      ownerId INTEGER NOT NULL,
      name TEXT,
      size INTEGER NOT NULL,
      createdAt INTEGER NOT NULL,
      visitor TEXT
    );

    CREATE TABLE IF NOT EXISTS docs (
      id TEXT PRIMARY KEY,
      ownerId INTEGER NOT NULL,
      name TEXT NOT NULL,
      content TEXT NOT NULL,
      createdAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL,
      savedAt INTEGER,
      deletedAt INTEGER,
      source TEXT,
      hash TEXT,
      layout TEXT
    );

    CREATE INDEX IF NOT EXISTS docs_owner_updated
      ON docs (ownerId, updatedAt DESC);
  `)

  // Added after the first release: an existing database has docs without the
  // column, so bring it up to date rather than requiring a manual step.
  const columns = db.prepare('PRAGMA table_info(docs)').all() as { name: string }[]
  if (!columns.some((c) => c.name === 'savedAt')) {
    db.exec('ALTER TABLE docs ADD COLUMN savedAt INTEGER')
  }
  // Same story for the recycle bin: rows written before it existed are simply
  // not in it.
  if (!columns.some((c) => c.name === 'deletedAt')) {
    db.exec('ALTER TABLE docs ADD COLUMN deletedAt INTEGER')
  }
  // …and for provenance: a row with no `source` predates the agent API, which
  // reads as "written in the browser" — the same as a row created there.
  if (!columns.some((c) => c.name === 'source')) {
    db.exec('ALTER TABLE docs ADD COLUMN source TEXT')
  }
  // …and for the concurrency token (api/lib/doc-hash.ts). NULL on rows written
  // before it existed; runMigrations backfills them so compare-and-swap has a
  // real value to compare against.
  if (!columns.some((c) => c.name === 'hash')) {
    db.exec('ALTER TABLE docs ADD COLUMN hash TEXT')
  }

  if (!columns.some((c) => c.name === 'layout')) {
    db.exec('ALTER TABLE docs ADD COLUMN layout TEXT')
  }

  // Same for uploads that arrive without a login: older databases have no
  // `visitor` column, and every anonymous query filters on it. ALTER appends,
  // which is why the column is declared last in db/schema.ts too. The index has
  // to wait for the column — on an upgraded database the CREATE TABLE above is a
  // no-op, so indexing it there would fail.
  const fileColumns = db.prepare('PRAGMA table_info(files)').all() as { name: string }[]
  if (!fileColumns.some((c) => c.name === 'visitor')) {
    db.exec('ALTER TABLE files ADD COLUMN visitor TEXT')
  }
  db.exec('CREATE INDEX IF NOT EXISTS files_owner_visitor ON files (ownerId, visitor)')

  // Anonymous MCP collaboration reuses docs for bodies/hash, with a separate
  // visitor-bound lease. These rows never enter the owner's draft box.
  db.exec(`
    CREATE TABLE IF NOT EXISTS remote_mcp_connections (
      id TEXT PRIMARY KEY,
      visitor TEXT NOT NULL,
      localDocId TEXT NOT NULL,
      docId TEXT NOT NULL UNIQUE,
      tokenHash TEXT NOT NULL UNIQUE,
      createdAt INTEGER NOT NULL,
      expiresAt INTEGER NOT NULL,
      source TEXT,
      UNIQUE (visitor, localDocId)
    );
    CREATE INDEX IF NOT EXISTS remote_mcp_expiry ON remote_mcp_connections (expiresAt);
  `)
  const remoteMcpColumns = db.prepare('PRAGMA table_info(remote_mcp_connections)').all() as {
    name: string
  }[]
  if (!remoteMcpColumns.some((c) => c.name === 'source')) {
    db.exec('ALTER TABLE remote_mcp_connections ADD COLUMN source TEXT')
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS remote_mcp_source_expiry
      ON remote_mcp_connections (source, expiresAt);
    CREATE TABLE IF NOT EXISTS remote_mcp_source_budget (
      source TEXT NOT NULL,
      day TEXT NOT NULL,
      count INTEGER NOT NULL,
      PRIMARY KEY (source, day)
    );
  `)

  // In-flight anonymous uploads. `CREATE TABLE IF NOT EXISTS` is the whole
  // migration: an existing database picks the table up on the next boot and no
  // row from before this feature exists, because reservations are ephemeral.
  // `files` is untouched, so its declared column order (and the positional
  // mapping HANDOFF pitfall 9 warns about) stays as it was.
  db.exec(`
    CREATE TABLE IF NOT EXISTS anon_upload_reservations (
      token TEXT PRIMARY KEY,
      visitor TEXT NOT NULL,
      objectKey TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      state TEXT NOT NULL,
      createdAt INTEGER NOT NULL,
      expiresAt INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS anon_upload_reservations_sweep
      ON anon_upload_reservations (state, expiresAt);
  `)

  // Owner-only card template archives, synced across the owner's devices. The
// server stores the original zip and metadata, never the parsed template; the
// browser runs the same upload validation on download. CREATE IF NOT EXISTS is
// the whole migration because no earlier release had this table.
  db.exec(`
    CREATE TABLE IF NOT EXISTS card_templates (
      id TEXT PRIMARY KEY,
      ownerId INTEGER NOT NULL,
      name TEXT NOT NULL,
      version TEXT NOT NULL,
      sha256 TEXT NOT NULL,
      size INTEGER NOT NULL,
      uploadedAt INTEGER NOT NULL,
      zip BLOB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS card_templates_owner_uploaded
      ON card_templates (ownerId, uploadedAt DESC);
    CREATE TABLE IF NOT EXISTS card_template_tombstones (
      ownerId INTEGER NOT NULL,
      id TEXT NOT NULL,
      deletedAt INTEGER NOT NULL,
      PRIMARY KEY (ownerId, id)
    );
    CREATE INDEX IF NOT EXISTS card_template_tombstones_owner_deleted
      ON card_template_tombstones (ownerId, deletedAt DESC);
  `)

  // Owner-only cloud drafts of the motion composer (/motion/): the composer's
  // own JSON as text, with what the list shows beside it. CREATE IF NOT EXISTS
  // is the whole migration because no earlier release had this table.
  db.exec(`
    CREATE TABLE IF NOT EXISTS motion_drafts (
      id TEXT PRIMARY KEY,
      ownerId INTEGER NOT NULL,
      name TEXT NOT NULL,
      scenes INTEGER NOT NULL,
      size INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL,
      body TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS motion_drafts_owner_updated
      ON motion_drafts (ownerId, updatedAt DESC);
  `)

  // One-off data migrations, recorded so they never run twice.
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      name TEXT PRIMARY KEY,
      runAt INTEGER NOT NULL
    );
  `)
  runMigrations(db)

  return db
}

/**
 * Backfill `savedAt` for articles written before 草稿箱 existed.
 *
 * `savedAt` was added later, so every article from the first release has NULL
 * there. NULL means "working copy, not archived", which is why those articles
 * never showed up in 草稿箱 — the owner saw them in the editor but found an
 * empty archive, and would have lost them with the browser cache. Stamping them
 * with `savedAt = updatedAt` puts them back in the archive.
 *
 * The cut-off is the moment this migration first runs: only rows that already
 * existed are backfilled, so a brand-new working copy created afterwards still
 * stays out of 草稿箱 until the owner saves it.
 *
 * Timestamp columns with `mode: 'timestamp'` hold *seconds*, so the cut-off is
 * seconds too. Comparing against Date.now() would be off by a factor of 1000
 * and pull in every row, including fresh working copies.
 */
export const SAVEDAT_BACKFILL = 'backfill-savedAt-from-pre-drafts-articles'

export function backfillSavedAt(db: DatabaseSync, cutoffSeconds = Math.floor(Date.now() / 1000)): number {
  const result = db
    .prepare(
      `UPDATE docs SET savedAt = updatedAt
       WHERE savedAt IS NULL AND updatedAt < ?`,
    )
    .run(cutoffSeconds)
  return Number(result.changes)
}

export const DOCHASH_BACKFILL = 'backfill-doc-hash-from-content'

/**
 * Compute `docs.hash` for articles written before the column existed.
 *
 * The concurrency token is derived from the article name and content, so
 * backfilling it is mechanical — but it has to actually be done: NULL would make the
 * compare-and-swap predicate match nothing and every save would come back as a
 * conflict. Runs once at boot against upgraded databases only (fresh tables get
 * the column filled by their writers).
 */
export function backfillDocHashes(db: DatabaseSync): number {
  const rows = db.prepare('SELECT id, name, content FROM docs WHERE hash IS NULL').all() as {
    id: string
    name: string
    content: string
  }[]
  if (!rows.length) return 0
  const update = db.prepare('UPDATE docs SET hash = ? WHERE id = ?')
  for (const row of rows) update.run(documentHash(row.name, row.content), row.id)
  return rows.length
}

function migrationRan(db: DatabaseSync, name: string): boolean {
  return db.prepare('SELECT name FROM _migrations WHERE name = ?').get(name) !== undefined
}

function recordMigration(db: DatabaseSync, name: string, at: number): void {
  db.prepare('INSERT INTO _migrations (name, runAt) VALUES (?, ?)').run(name, at)
}

/** Runs every one-off migration that has not run yet; returns rows touched. */
export function runMigrations(db: DatabaseSync, cutoffSeconds = Math.floor(Date.now() / 1000)): number {
  let changed = 0

  if (!migrationRan(db, SAVEDAT_BACKFILL)) {
    const n = backfillSavedAt(db, cutoffSeconds)
    recordMigration(db, SAVEDAT_BACKFILL, cutoffSeconds)
    if (n > 0) {
      console.log(`[migrate] archived ${n} article(s) written before the drafts box existed`)
    }
    changed += n
  }

  if (!migrationRan(db, DOCHASH_BACKFILL)) {
    const n = backfillDocHashes(db)
    recordMigration(db, DOCHASH_BACKFILL, cutoffSeconds)
    if (n > 0) {
      console.log(`[migrate] computed the concurrency hash for ${n} article(s)`)
    }
    changed += n
  }

  return changed
}

let instance: ReturnType<typeof drizzle<typeof schema>>
let sqlite: DatabaseSync

export function getDb() {
  if (!instance) {
    const db = openDatabase()
    sqlite = db
    instance = drizzle(
      async (sqlText, params, method) => {
        const stmt = db.prepare(sqlText)
        if (method === 'run') {
          const r = stmt.run(...(params as never[]))
          return { rows: [{ changes: Number(r.changes), lastInsertRowid: r.lastInsertRowid }] }
        }
        if (method === 'get') {
          const row = stmt.get(...(params as never[]))
          // drizzle does `clientResult.rows` and hands that straight to the
          // field mapper, so a hit is the row's values in column order and a
          // miss is undefined. An array here would be read as "row whose first
          // column is an array", i.e. every field null.
          if (row === undefined) return { rows: undefined as unknown as unknown[] }
          return { rows: Object.values(row) as unknown as unknown[] }
        }
        return {
          rows: stmt.all(...(params as never[])).map((row) => Object.values(row)),
        }
      },
      { schema },
    )
  }
  return instance
}

/** The same connection, for short atomic lease/body transactions. */
export function getSqlite(): DatabaseSync {
  getDb()
  return sqlite
}
