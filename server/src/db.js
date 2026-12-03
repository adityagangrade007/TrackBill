import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
export const db = new DatabaseSync(process.env.DB_FILE || path.join(dir, '..', 'trackbill.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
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
CREATE INDEX IF NOT EXISTS idx_docs_user_type ON documents(user_id, type, date);
`);

for (const sql of ["ALTER TABLE users ADD COLUMN is_superadmin INTEGER DEFAULT 0", "ALTER TABLE users ADD COLUMN disabled INTEGER DEFAULT 0", "ALTER TABLE users ADD COLUMN owner_id INTEGER", "ALTER TABLE users ADD COLUMN role TEXT DEFAULT 'owner'", "ALTER TABLE documents ADD COLUMN share_token TEXT", "ALTER TABLE companies ADD COLUMN doc_settings TEXT DEFAULT '{}'", "ALTER TABLE companies ADD COLUMN gst_scheme TEXT DEFAULT ''", "ALTER TABLE companies ADD COLUMN logo TEXT DEFAULT ''"]) { try { db.exec(sql); } catch { /* column exists */ } }
db.exec(`CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, date TEXT NOT NULL, category TEXT DEFAULT 'General', payee TEXT DEFAULT '',
  amount REAL NOT NULL, gst_amount REAL DEFAULT 0, mode TEXT DEFAULT 'Cash', notes TEXT DEFAULT ''
);`);

export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
