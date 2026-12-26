// The database. A hosted site uses the Postgres server at DATABASE_URL. On your own computer
// the same SQL runs on PGlite, a Postgres that lives in a folder and needs no installation.

const fs = require('fs');
const { config } = require('../config');
const { sampleRows } = require('./samples');

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS shipments (
    tracking_no       text PRIMARY KEY,
    sender_id         text NOT NULL,
    transport_doc_no  text NOT NULL,
    origin_city       text NOT NULL,
    origin_country    text NOT NULL,
    recipient_name    text NOT NULL,
    street            text NOT NULL,
    city              text NOT NULL,
    country           text NOT NULL,
    packages          integer NOT NULL,
    weight_kg         numeric(9, 3) NOT NULL,
    contents          text NOT NULL,
    status            text NOT NULL,
    status_set_by     text NOT NULL,
    status_set_at     text NOT NULL
  );
  CREATE TABLE IF NOT EXISTS shipment_events (
    id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tracking_no  text NOT NULL REFERENCES shipments (tracking_no) ON DELETE CASCADE,
    status       text NOT NULL,
    set_by       text NOT NULL,
    set_at       text NOT NULL
  );
  CREATE INDEX IF NOT EXISTS shipment_events_by_shipment ON shipment_events (tracking_no, id);
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash  text PRIMARY KEY,
    account_id  text NOT NULL,
    expires_at  timestamptz NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sign_in_attempts (
    address       text PRIMARY KEY,
    attempts      integer NOT NULL,
    window_ends   timestamptz NOT NULL
  );
`;

async function connect() {
  if (config.databaseUrl) {
    const { Pool } = require('pg');
    const pool = new Pool({ connectionString: config.databaseUrl, max: 5, connectionTimeoutMillis: 15000 });
    pool.on('error', (err) => console.error('[db] idle connection lost:', err.message));
    return {
      query: (sql, params) => pool.query(sql, params),
      // The lock stops two servers that start together from creating the tables twice.
      script: (sql) => pool.query(`BEGIN; SELECT pg_advisory_xact_lock(710042); ${sql} COMMIT;`),
      close: () => pool.end()
    };
  }
  const { PGlite } = require('@electric-sql/pglite');
  if (config.dataDir !== 'memory://') fs.mkdirSync(config.dataDir, { recursive: true });
  const lite = await PGlite.create(config.dataDir);
  return {
    query: (sql, params) => lite.query(sql, params),
    script: (sql) => lite.exec(sql),
    close: () => lite.close()
  };
}

async function addSamples(connection) {
  const { shipments, events } = sampleRows();
  // One statement, so a database is never left with half of the samples.
  await connection.query(`
    WITH added AS (
      INSERT INTO shipments
      SELECT * FROM json_populate_recordset(null::shipments, $1::json)
      WHERE NOT EXISTS (SELECT 1 FROM shipments)
      ON CONFLICT DO NOTHING
      RETURNING tracking_no
    )
    INSERT INTO shipment_events (tracking_no, status, set_by, set_at)
    SELECT e.tracking_no, e.status, e.set_by, e.set_at
    FROM json_to_recordset($2::json) AS e(n int, tracking_no text, status text, set_by text, set_at text)
    JOIN added USING (tracking_no)
    ORDER BY e.n`, [JSON.stringify(shipments), JSON.stringify(events)]);
}

let opening = null;

/** Connects on first use, then reuses the connection. A failed attempt is retried next time. */
function open() {
  opening ??= (async () => {
    const connection = await connect();
    try {
      await connection.script(SCHEMA);
      if (config.testingPhase) await addSamples(connection);
      return connection;
    } catch (err) {
      await connection.close().catch(() => {});
      throw err;
    }
  })().catch((err) => { opening = null; throw err; });
  return opening;
}

/** Runs one SQL statement and returns its rows. */
async function query(sql, params = []) {
  const connection = await open();
  return (await connection.query(sql, params)).rows;
}

/** Empties the shipments and puts the samples back. Used by "npm run reset". */
async function reset() {
  const connection = await open();
  await connection.query('DELETE FROM shipments');
  await addSamples(connection);
}

async function close() {
  if (!opening) return;
  const connection = await opening;
  opening = null;
  await connection.close();
}

module.exports = { query, reset, close };
