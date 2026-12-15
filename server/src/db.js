// Database layer on libSQL (SQLite-compatible).
//  - Production: Turso  -> set TURSO_DATABASE_URL (libsql://...) and TURSO_AUTH_TOKEN
//  - Development/tests: a local SQLite file (DB_FILE, default server/trackbill.db) or ':memory:'
import { AsyncLocalStorage } from 'node:async_hooks';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@libsql/client';

const dir = path.dirname(fileURLToPath(import.meta.url));
const dbFile = process.env.DB_FILE || path.join(dir, '..', 'trackbill.db');
const remote = !!process.env.TURSO_DATABASE_URL;
const url = remote ? process.env.TURSO_DATABASE_URL : dbFile === ':memory:' ? ':memory:' : `file:${dbFile}`;

export const dbKind = remote ? 'turso' : dbFile === ':memory:' ? 'memory' : 'local-file';
if (process.env.NODE_ENV === 'production' && !remote) {
  console.warn('WARNING: TURSO_DATABASE_URL is not set. Using a local database file, which is DELETED on most free hosts when the service restarts.');
}

const client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN || undefined });
const scope = new AsyncLocalStorage(); // holds the open transaction for the current request, if any

const clean = (a) => (a === undefined ? null : typeof a === 'boolean' ? Number(a) : a);
// DB_LATENCY_MS simulates a remote database's network round trip (for benchmarking only).
const LATENCY = Number(process.env.DB_LATENCY_MS) || 0;
const run = async (sql, args = []) => {
  if (LATENCY) await new Promise((r) => setTimeout(r, LATENCY));
  return (scope.getStore() || client).execute({ sql, args: args.map(clean) });
};
const plain = (rs) => rs.rows.map((r) => Object.fromEntries(rs.columns.map((c, i) => [c, r[i]])));

// Same shape as before, but every call returns a promise: await db.prepare(sql).get(...args)
export const db = {
  prepare: (sql) => ({
    get: async (...a) => plain(await run(sql, a))[0],
    all: async (...a) => plain(await run(sql, a)),
    run: async (...a) => {
      const r = await run(sql, a);
      return { changes: r.rowsAffected, lastInsertRowid: Number(r.lastInsertRowid ?? 0) };
    },
  }),
};

// Run many statements in one round trip (and one transaction). Each item is { sql, args }.
db.batch = async (statements) => {
  if (LATENCY) await new Promise((r) => setTimeout(r, LATENCY));
  const stmts = statements.map((s) => ({ sql: s.sql, args: (s.args || []).map(clean) }));
  const open = scope.getStore();
  return open ? open.batch(stmts) : client.batch(stmts, 'write');
};

// Run fn inside a transaction; every db call made (directly or via helpers) joins it. Rolls back on error.
export async function tx(fn) {
  if (scope.getStore()) return fn(); // already inside a transaction
  const t = await client.transaction('write');
  try {
    const result = await scope.run(t, fn);
    await t.commit();
    return result;
  } catch (e) {
    try { await t.rollback(); } catch { /* connection already gone */ }
    throw e;
  } finally {
    t.close();
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS companies (
  user_id INTEGER PRIMARY KEY REFERENCES users(id), name TEXT DEFAULT '', gstin TEXT DEFAULT '', address TEXT DEFAULT '',
  city TEXT DEFAULT '', state TEXT DEFAULT '', pincode TEXT DEFAULT '', phone TEXT DEFAULT '', email TEXT DEFAULT '',
  bank_details TEXT DEFAULT '', terms TEXT DEFAULT 'Goods once sold will not be taken back.', composition INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS parties (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, type TEXT NOT NULL, name TEXT NOT NULL, contact_person TEXT DEFAULT '',
  gstin TEXT DEFAULT '', phone TEXT DEFAULT '', email TEXT DEFAULT '', address TEXT DEFAULT '', city TEXT DEFAULT '',
  state TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, name TEXT NOT NULL, description TEXT DEFAULT '', hsn TEXT DEFAULT '',
  unit TEXT DEFAULT 'NOS', sale_price REAL DEFAULT 0, purchase_price REAL DEFAULT 0, gst_rate REAL DEFAULT 18,
  stock REAL DEFAULT 0, min_stock REAL DEFAULT 0, track_stock INTEGER DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, type TEXT NOT NULL, number TEXT NOT NULL, date TEXT NOT NULL, due_date TEXT,
  party_id INTEGER, party_name TEXT DEFAULT '', party_gstin TEXT DEFAULT '', party_address TEXT DEFAULT '', place_of_supply TEXT DEFAULT '',
  status TEXT DEFAULT 'open', subtotal REAL DEFAULT 0, discount_total REAL DEFAULT 0, taxable REAL DEFAULT 0,
  cgst REAL DEFAULT 0, sgst REAL DEFAULT 0, igst REAL DEFAULT 0, round_off REAL DEFAULT 0, total REAL DEFAULT 0,
  paid REAL DEFAULT 0, notes TEXT DEFAULT '', terms TEXT DEFAULT '', ref_id INTEGER, irn TEXT DEFAULT '', eway_no TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS document_items (
  id INTEGER PRIMARY KEY, document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE, item_id INTEGER,
  name TEXT, hsn TEXT DEFAULT '', unit TEXT DEFAULT 'NOS', qty REAL, rate REAL, discount_pct REAL DEFAULT 0, gst_rate REAL DEFAULT 0,
  taxable REAL DEFAULT 0, tax REAL DEFAULT 0, total REAL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  date TEXT NOT NULL, amount REAL NOT NULL, mode TEXT DEFAULT 'Cash', reference TEXT DEFAULT '', notes TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, date TEXT NOT NULL, category TEXT DEFAULT 'General', payee TEXT DEFAULT '',
  amount REAL NOT NULL, gst_amount REAL DEFAULT 0, mode TEXT DEFAULT 'Cash', notes TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_docs_user_type ON documents(user_id, type, date);
CREATE INDEX IF NOT EXISTS idx_items_user ON items(user_id);
CREATE INDEX IF NOT EXISTS idx_parties_user ON parties(user_id, type);
CREATE INDEX IF NOT EXISTS idx_payments_doc ON payments(document_id);
CREATE INDEX IF NOT EXISTS idx_docitems_doc ON document_items(document_id);
CREATE TABLE IF NOT EXISTS activity_log (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, actor_id INTEGER, actor_name TEXT DEFAULT '', actor_role TEXT DEFAULT '',
  action TEXT NOT NULL, entity TEXT DEFAULT '', entity_id INTEGER, label TEXT DEFAULT '', detail TEXT DEFAULT '', created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_user ON activity_log(user_id, id);
CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, login_id INTEGER NOT NULL, endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
  last_digest TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id);
CREATE TABLE IF NOT EXISTS recurring (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'invoice', party_id INTEGER,
  template TEXT NOT NULL, amount REAL DEFAULT 0, frequency TEXT NOT NULL, anchor_day INTEGER, next_date TEXT NOT NULL, end_date TEXT,
  due_days INTEGER, active INTEGER DEFAULT 1, last_run TEXT, run_count INTEGER DEFAULT 0, last_doc_id INTEGER, last_error TEXT,
  created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_recurring_due ON recurring(active, next_date);
`;

// Columns added after the first release. Each is attempted once; "duplicate column" means it already exists.
const MIGRATIONS = [
  'ALTER TABLE users ADD COLUMN is_superadmin INTEGER DEFAULT 0',
  'ALTER TABLE users ADD COLUMN disabled INTEGER DEFAULT 0',
  'ALTER TABLE users ADD COLUMN owner_id INTEGER',
  "ALTER TABLE users ADD COLUMN role TEXT DEFAULT 'owner'",
  'ALTER TABLE documents ADD COLUMN share_token TEXT',
  "ALTER TABLE companies ADD COLUMN doc_settings TEXT DEFAULT '{}'",
  "ALTER TABLE companies ADD COLUMN gst_scheme TEXT DEFAULT ''",
  "ALTER TABLE companies ADD COLUMN logo TEXT DEFAULT ''",
  "ALTER TABLE companies ADD COLUMN upi_id TEXT DEFAULT ''",
  "ALTER TABLE companies ADD COLUMN stamp TEXT DEFAULT ''",
];

if (!remote && dbFile !== ':memory:') await client.execute('PRAGMA journal_mode = WAL');
await client.executeMultiple(SCHEMA);
for (const sql of MIGRATIONS) {
  try { await client.execute(sql); } catch (e) { if (!/duplicate column/i.test(String(e.message))) throw e; }
}
await client.execute('CREATE INDEX IF NOT EXISTS idx_docs_share ON documents(share_token)');
