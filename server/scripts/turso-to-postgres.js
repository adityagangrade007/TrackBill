// One-time copy of an existing Turso/SQLite database into Postgres (Supabase).
//   TURSO_DATABASE_URL=libsql://... TURSO_AUTH_TOKEN=... DATABASE_URL=postgresql://... node scripts/turso-to-postgres.js
// Safe to re-run: rows that already exist (same id) are skipped. Start the new server once first so the tables exist.
import { createClient } from '@libsql/client';
import pg from 'pg';

const src = createClient({ url: process.env.TURSO_DATABASE_URL, authToken: process.env.TURSO_AUTH_TOKEN || undefined });
const dst = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL) ? undefined : { rejectUnauthorized: false } });

// Parents first so references line up.
const TABLES = ['users', 'companies', 'parties', 'items', 'documents', 'document_items', 'payments', 'expenses', 'activity_log', 'app_settings', 'push_subscriptions', 'recurring'];
const SEQ = { companies: null, app_settings: null };

for (const t of TABLES) {
  const rs = await src.execute(`SELECT * FROM ${t}`);
  const cols = rs.columns;
  let n = 0;
  for (const row of rs.rows) {
    const vals = cols.map((c, i) => (row[i] === undefined ? null : typeof row[i] === 'bigint' ? Number(row[i]) : row[i]));
    const r = await dst.query(`INSERT INTO ${t}(${cols.join(',')}) VALUES(${cols.map((_, i) => '$' + (i + 1)).join(',')}) ON CONFLICT DO NOTHING`, vals);
    n += r.rowCount;
  }
  if (!(t in SEQ)) await dst.query(`SELECT setval(pg_get_serial_sequence('${t}','id'), COALESCE((SELECT MAX(id) FROM ${t}),0)+1, false)`);
  console.log(`${t}: ${rs.rows.length} found, ${n} copied`);
}
await dst.end();
