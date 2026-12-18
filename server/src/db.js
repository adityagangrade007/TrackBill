// Database layer on PostgreSQL.
//  - Production: Supabase (or any Postgres) -> set DATABASE_URL (use the "Connection pooling" string from Supabase)
//  - Development/tests: PGlite, an in-process Postgres. DB_FILE is its folder (default server/.pgdata) or ':memory:'
import { AsyncLocalStorage } from 'node:async_hooks';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';

const dir = path.dirname(fileURLToPath(import.meta.url));
const dbFile = process.env.DB_FILE || path.join(dir, '..', '.pgdata');
const remote = !!process.env.DATABASE_URL;

export const dbKind = remote ? 'postgres' : dbFile === ':memory:' ? 'memory' : 'local-file';
if (process.env.NODE_ENV === 'production' && !remote) {
  console.warn('WARNING: DATABASE_URL is not set. Using a local database folder, which is DELETED on most free hosts when the service restarts.');
}

// Counts and sums come back as bigint/numeric (strings by default); the app expects plain numbers.
const toNum = (v) => (v === null ? null : Number(v));
let pool = null; let lite = null;
if (remote) {
  pg.types.setTypeParser(20, toNum); pg.types.setTypeParser(1700, toNum);
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL) ? undefined : { rejectUnauthorized: false }, max: Number(process.env.DB_POOL) || 5 });
  pool.on('error', (e) => console.error('database pool error:', e.message));
} else {
  lite = new PGlite(dbFile === ':memory:' ? undefined : dbFile, { parsers: { 20: toNum, 1700: toNum } });
  await lite.waitReady;
}
const scope = new AsyncLocalStorage(); // holds the open transaction for the current request, if any

const clean = (a) => (a === undefined ? null : typeof a === 'boolean' ? Number(a) : a);
// DB_LATENCY_MS simulates a remote database's network round trip (for benchmarking only).
const LATENCY = Number(process.env.DB_LATENCY_MS) || 0;

// The queries are written with ? placeholders and SQLite-style INSERT OR IGNORE / lastInsertRowid; translate them here.
const NO_ID = /^\s*INSERT\s+(?:OR\s+IGNORE\s+)?INTO\s+(companies|app_settings)\b/i;
function translate(sql) {
  let n = 0;
  let out = sql.replace(/\?/g, () => `$${++n}`);
  if (/^\s*INSERT\s+OR\s+IGNORE/i.test(out)) out = out.replace(/INSERT\s+OR\s+IGNORE/i, 'INSERT') + ' ON CONFLICT DO NOTHING';
  out = out.replace(/\bLIKE\b/g, 'ILIKE'); // SQLite's LIKE ignores case; Postgres' does not
  if (/^\s*INSERT/i.test(out) && !/\bRETURNING\b/i.test(out) && !NO_ID.test(out)) out += ' RETURNING id';
  return out;
}
const exec = async (conn, sql, args = []) => {
  const q = translate(sql);
  const r = await conn.query(q, args.map(clean));
  return { rows: r.rows, count: r.rowCount ?? r.affectedRows ?? 0 };
};
const run = async (sql, args = []) => {
  if (LATENCY) await new Promise((r) => setTimeout(r, LATENCY));
  return exec(scope.getStore() || pool || lite, sql, args);
};

// Same shape as before, but every call returns a promise: await db.prepare(sql).get(...args)
export const db = {
  prepare: (sql) => ({
    get: async (...a) => (await run(sql, a)).rows[0],
    all: async (...a) => (await run(sql, a)).rows,
    run: async (...a) => {
      const r = await run(sql, a);
      return { changes: r.count, lastInsertRowid: Number(r.rows[0]?.id ?? 0) };
    },
  }),
};

// Run many statements in one transaction. Each item is { sql, args }.
db.batch = async (statements) => {
  const go = async () => { for (const s of statements) await run(s.sql, s.args || []); };
  if (scope.getStore()) return go();
  return tx(go);
};

// Run fn inside a transaction; every db call made (directly or via helpers) joins it. Rolls back on error.
export async function tx(fn) {
  if (scope.getStore()) return fn(); // already inside a transaction
  if (lite) return lite.transaction((t) => scope.run(t, fn));
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const result = await scope.run(c, fn);
    await c.query('COMMIT');
    return result;
  } catch (e) {
    try { await c.query('ROLLBACK'); } catch { /* connection already gone */ }
    throw e;
  } finally {
    c.release();
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
  created_at TEXT DEFAULT to_char(now() at time zone 'utc','YYYY-MM-DD HH24:MI:SS')
);
CREATE TABLE IF NOT EXISTS companies (
  user_id SERIAL PRIMARY KEY REFERENCES users(id), name TEXT DEFAULT '', gstin TEXT DEFAULT '', address TEXT DEFAULT '',
  city TEXT DEFAULT '', state TEXT DEFAULT '', pincode TEXT DEFAULT '', phone TEXT DEFAULT '', email TEXT DEFAULT '',
  bank_details TEXT DEFAULT '', terms TEXT DEFAULT 'Goods once sold will not be taken back.', composition INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS parties (
  id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL, type TEXT NOT NULL, name TEXT NOT NULL, contact_person TEXT DEFAULT '',
  gstin TEXT DEFAULT '', phone TEXT DEFAULT '', email TEXT DEFAULT '', address TEXT DEFAULT '', city TEXT DEFAULT '',
  state TEXT DEFAULT '', created_at TEXT DEFAULT to_char(now() at time zone 'utc','YYYY-MM-DD HH24:MI:SS')
);
CREATE TABLE IF NOT EXISTS items (
  id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL, name TEXT NOT NULL, description TEXT DEFAULT '', hsn TEXT DEFAULT '',
  unit TEXT DEFAULT 'NOS', sale_price DOUBLE PRECISION DEFAULT 0, purchase_price DOUBLE PRECISION DEFAULT 0, gst_rate DOUBLE PRECISION DEFAULT 18,
  stock DOUBLE PRECISION DEFAULT 0, min_stock DOUBLE PRECISION DEFAULT 0, track_stock INTEGER DEFAULT 1, created_at TEXT DEFAULT to_char(now() at time zone 'utc','YYYY-MM-DD HH24:MI:SS')
);
CREATE TABLE IF NOT EXISTS documents (
  id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL, type TEXT NOT NULL, number TEXT NOT NULL, date TEXT NOT NULL, due_date TEXT,
  party_id INTEGER, party_name TEXT DEFAULT '', party_gstin TEXT DEFAULT '', party_address TEXT DEFAULT '', place_of_supply TEXT DEFAULT '',
  status TEXT DEFAULT 'open', subtotal DOUBLE PRECISION DEFAULT 0, discount_total DOUBLE PRECISION DEFAULT 0, taxable DOUBLE PRECISION DEFAULT 0,
  cgst DOUBLE PRECISION DEFAULT 0, sgst DOUBLE PRECISION DEFAULT 0, igst DOUBLE PRECISION DEFAULT 0, round_off DOUBLE PRECISION DEFAULT 0, total DOUBLE PRECISION DEFAULT 0,
  paid DOUBLE PRECISION DEFAULT 0, notes TEXT DEFAULT '', terms TEXT DEFAULT '', ref_id INTEGER, irn TEXT DEFAULT '', eway_no TEXT DEFAULT '',
  created_at TEXT DEFAULT to_char(now() at time zone 'utc','YYYY-MM-DD HH24:MI:SS')
);
CREATE TABLE IF NOT EXISTS document_items (
  id SERIAL PRIMARY KEY, document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE, item_id INTEGER,
  name TEXT, hsn TEXT DEFAULT '', unit TEXT DEFAULT 'NOS', qty DOUBLE PRECISION, rate DOUBLE PRECISION, discount_pct DOUBLE PRECISION DEFAULT 0, gst_rate DOUBLE PRECISION DEFAULT 0,
  taxable DOUBLE PRECISION DEFAULT 0, tax DOUBLE PRECISION DEFAULT 0, total DOUBLE PRECISION DEFAULT 0
);
CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL, document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  date TEXT NOT NULL, amount DOUBLE PRECISION NOT NULL, mode TEXT DEFAULT 'Cash', reference TEXT DEFAULT '', notes TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS expenses (
  id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL, date TEXT NOT NULL, category TEXT DEFAULT 'General', payee TEXT DEFAULT '',
  amount DOUBLE PRECISION NOT NULL, gst_amount DOUBLE PRECISION DEFAULT 0, mode TEXT DEFAULT 'Cash', notes TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_docs_user_type ON documents(user_id, type, date);
CREATE INDEX IF NOT EXISTS idx_items_user ON items(user_id);
CREATE INDEX IF NOT EXISTS idx_parties_user ON parties(user_id, type);
CREATE INDEX IF NOT EXISTS idx_payments_doc ON payments(document_id);
CREATE INDEX IF NOT EXISTS idx_docitems_doc ON document_items(document_id);
CREATE TABLE IF NOT EXISTS activity_log (
  id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL, actor_id INTEGER, actor_name TEXT DEFAULT '', actor_role TEXT DEFAULT '',
  action TEXT NOT NULL, entity TEXT DEFAULT '', entity_id INTEGER, label TEXT DEFAULT '', detail TEXT DEFAULT '', created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_user ON activity_log(user_id, id);
CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL, login_id INTEGER NOT NULL, endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
  last_digest TEXT DEFAULT '', created_at TEXT DEFAULT to_char(now() at time zone 'utc','YYYY-MM-DD HH24:MI:SS')
);
CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id);
CREATE TABLE IF NOT EXISTS recurring (
  id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'invoice', party_id INTEGER,
  template TEXT NOT NULL, amount DOUBLE PRECISION DEFAULT 0, frequency TEXT NOT NULL, anchor_day INTEGER, next_date TEXT NOT NULL, end_date TEXT,
  due_days INTEGER, active INTEGER DEFAULT 1, last_run TEXT, run_count INTEGER DEFAULT 0, last_doc_id INTEGER, last_error TEXT,
  created_by INTEGER, created_at TEXT DEFAULT to_char(now() at time zone 'utc','YYYY-MM-DD HH24:MI:SS')
);
CREATE INDEX IF NOT EXISTS idx_recurring_due ON recurring(active, next_date);
CREATE TABLE IF NOT EXISTS plan_orders (
  id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL, plan TEXT NOT NULL, amount DOUBLE PRECISION NOT NULL, order_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'created', payment_id TEXT, valid_until TEXT,
  created_at TEXT DEFAULT to_char(now() at time zone 'utc','YYYY-MM-DD HH24:MI:SS'), paid_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_plan_orders_user ON plan_orders(user_id);
CREATE TABLE IF NOT EXISTS plan_events (
  id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL, kind TEXT NOT NULL, from_plan TEXT, to_plan TEXT, until TEXT, amount DOUBLE PRECISION,
  actor TEXT NOT NULL DEFAULT 'system', note TEXT, created_at TEXT DEFAULT to_char(now() at time zone 'utc','YYYY-MM-DD HH24:MI:SS')
);
CREATE INDEX IF NOT EXISTS idx_plan_events_user ON plan_events(user_id);
ALTER TABLE plan_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE parties ENABLE ROW LEVEL SECURITY;
ALTER TABLE items ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE recurring ENABLE ROW LEVEL SECURITY;
`;

// Columns added after the first release (existing databases get them; new ones already have them from earlier versions).
const MIGRATIONS = [
  'ALTER TABLE users ADD COLUMN IF NOT EXISTS is_superadmin INTEGER DEFAULT 0',
  'ALTER TABLE users ADD COLUMN IF NOT EXISTS disabled INTEGER DEFAULT 0',
  'ALTER TABLE users ADD COLUMN IF NOT EXISTS owner_id INTEGER',
  "ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT DEFAULT 'owner'",
  'ALTER TABLE documents ADD COLUMN IF NOT EXISTS share_token TEXT',
  "ALTER TABLE companies ADD COLUMN IF NOT EXISTS doc_settings TEXT DEFAULT '{}'",
  "ALTER TABLE companies ADD COLUMN IF NOT EXISTS gst_scheme TEXT DEFAULT ''",
  "ALTER TABLE companies ADD COLUMN IF NOT EXISTS logo TEXT DEFAULT ''",
  "ALTER TABLE companies ADD COLUMN IF NOT EXISTS upi_id TEXT DEFAULT ''",
  "ALTER TABLE companies ADD COLUMN IF NOT EXISTS stamp TEXT DEFAULT ''",
  'CREATE INDEX IF NOT EXISTS idx_docs_share ON documents(share_token)',
  'ALTER TABLE users ADD COLUMN IF NOT EXISTS plan TEXT',
  'ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_until TEXT',
  'ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_remind TEXT',
  "INSERT INTO plan_events(user_id,kind,to_plan,actor,created_at) SELECT id,'joined',COALESCE(plan,'free'),'system',created_at FROM users WHERE owner_id IS NULL AND is_superadmin=0 AND NOT EXISTS (SELECT 1 FROM plan_events e WHERE e.user_id=users.id AND e.kind='joined')",
  // accounts that existed before plans were introduced keep full access (new sign-ups start on Free)
  "UPDATE users SET plan='pro' WHERE plan IS NULL",
];

if (lite) await lite.exec(SCHEMA); else await pool.query(SCHEMA);
for (const sql of MIGRATIONS) await (lite || pool).query(sql);
