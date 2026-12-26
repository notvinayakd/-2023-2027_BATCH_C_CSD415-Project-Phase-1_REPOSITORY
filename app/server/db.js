// The database. A hosted site uses the Postgres server at DATABASE_URL. On your own
// computer the same SQL runs on PGlite, a Postgres that lives in a folder.
import { mkdirSync } from 'node:fs'
import { config } from './config.js'

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS nonces (
    nonce       text PRIMARY KEY,
    expires_at  timestamptz NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash  text PRIMARY KEY,
    wallet      text NOT NULL,
    expires_at  timestamptz NOT NULL
  );
  CREATE TABLE IF NOT EXISTS files (
    escrow       text NOT NULL,
    hash         text NOT NULL,
    name         text NOT NULL,
    type         text NOT NULL,
    size         integer NOT NULL,
    parts        integer NOT NULL,
    uploaded_by  text NOT NULL,
    uploaded_at  timestamptz NOT NULL DEFAULT now(),
    complete     boolean NOT NULL DEFAULT false,
    PRIMARY KEY (escrow, hash, uploaded_by)
  );
  CREATE TABLE IF NOT EXISTS file_parts (
    escrow       text NOT NULL,
    hash         text NOT NULL,
    uploaded_by  text NOT NULL,
    part         integer NOT NULL,
    bytes        bytea NOT NULL,
    PRIMARY KEY (escrow, hash, uploaded_by, part),
    FOREIGN KEY (escrow, hash, uploaded_by) REFERENCES files ON DELETE CASCADE
  );
`

async function connect() {
  if (config.databaseUrl) {
    const { default: pg } = await import('pg')
    const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 5, connectionTimeoutMillis: 15000 })
    pool.on('error', (err) => console.error('[db] idle connection lost:', err.message))
    // The lock stops two servers that start together from creating the tables twice.
    await pool.query(`BEGIN; SELECT pg_advisory_xact_lock(710043); ${SCHEMA} COMMIT;`)
    return pool
  }
  const { PGlite } = await import('@electric-sql/pglite')
  if (!config.dataDir.startsWith('memory:')) mkdirSync(config.dataDir, { recursive: true })
  const lite = await PGlite.create(config.dataDir)
  await lite.exec(SCHEMA)
  return { query: (sql, params) => lite.query(sql, params), end: () => lite.close() }
}

let opening = null

/** Runs one SQL statement and returns its rows. Connects on first use. */
export async function query(sql, params = []) {
  opening ??= connect().catch((err) => {
    opening = null // so the next request tries again
    throw err
  })
  return (await (await opening).query(sql, params)).rows
}

export async function close() {
  const connection = await opening
  opening = null
  await connection?.end()
}
