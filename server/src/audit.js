// Activity log: records who changed what. Runs as middleware after auth, so every write route is covered
// without touching the handlers. A logging failure must never break the request it describes.
import { db } from './db.js';
import { publish } from './realtime.js';

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const lineKey = (l) => [l.name, Number(l.qty), Number(l.rate), Number(l.gst_rate), Number(l.discount_pct || 0)].join('|');

async function docSnapshot(uid, id) {
  const d = await db.prepare('SELECT * FROM documents WHERE id=? AND user_id=?').get(id, uid);
  if (!d) return null;
  d.items = await db.prepare('SELECT name,qty,rate,gst_rate,discount_pct FROM document_items WHERE document_id=? ORDER BY id').all(id);
  return d;
}

// What to look up before the handler runs, so edits and deletes can say what the record was.
async function before(req) {
  const { method, path, uid } = req;
  if (method === 'GET') return null;
  let m;
  if ((m = path.match(/^\/documents\/(\d+)/))) return { kind: 'doc', row: await docSnapshot(uid, m[1]) };
  if ((m = path.match(/^\/parties\/(\d+)$/))) return { kind: 'party', row: await db.prepare('SELECT * FROM parties WHERE id=? AND user_id=?').get(m[1], uid) };
  if ((m = path.match(/^\/items\/(\d+)$/))) return { kind: 'item', row: await db.prepare('SELECT * FROM items WHERE id=? AND user_id=?').get(m[1], uid) };
  if ((m = path.match(/^\/expenses\/(\d+)$/))) return { kind: 'expense', row: await db.prepare('SELECT * FROM expenses WHERE id=? AND user_id=?').get(m[1], uid) };
  if ((m = path.match(/^\/payments\/(\d+)$/))) {
    const p = await db.prepare('SELECT p.*, d.number, d.type doc_type FROM payments p JOIN documents d ON d.id=p.document_id WHERE p.id=? AND p.user_id=?').get(m[1], uid);
    return { kind: 'payment', row: p };
  }
  if ((m = path.match(/^\/recurring\/(\d+)$/))) return { kind: 'recurring', row: await db.prepare('SELECT * FROM recurring WHERE id=? AND user_id=?').get(m[1], uid) };
  if (path === '/company') return { kind: 'company', row: await db.prepare('SELECT * FROM companies WHERE user_id=?').get(uid) };
  if ((m = path.match(/^\/users\/(\d+)$/))) return { kind: 'user', row: await db.prepare('SELECT id,name,email,role FROM users WHERE id=?').get(m[1]) };
  return null;
}

const diff = (a, b, fields) => fields.filter((f) => String(a?.[f] ?? '') !== String(b?.[f] ?? ''));

// Returns { action, entity, entity_id, label, detail } or null when the request is not worth logging.
function describe(req, pre, out) {
  const { method, path } = req, b = req.body || {}, row = pre?.row;
  let m;
  if (path === '/documents' && method === 'POST') return { action: 'create', entity: out.type, entity_id: out.id, label: out.number, detail: `${out.party_name || 'Walk-in'} · ${inr(out.total)}` };
  if ((m = path.match(/^\/documents\/(\d+)$/))) {
    if (method === 'DELETE' && row) return { action: 'delete', entity: row.type, entity_id: row.id, label: row.number, detail: `${row.party_name || 'Walk-in'} · ${inr(row.total)}` };
    if (method === 'PUT' && row) {
      const ch = [];
      if (Number(row.total) !== Number(out.total)) ch.push(`total ${inr(row.total)} → ${inr(out.total)}`);
      if (row.party_name !== out.party_name) ch.push(`party ${row.party_name || '—'} → ${out.party_name || '—'}`);
      for (const f of diff(row, out, ['date', 'due_date', 'notes', 'place_of_supply'])) ch.push(f.replace('_', ' ') + ' changed');
      const was = row.items.map(lineKey).join(';'), now = (out.items || []).map(lineKey).join(';');
      if (was !== now) ch.push(`items changed (${row.items.length} → ${(out.items || []).length} lines)`);
      return { action: 'update', entity: out.type, entity_id: out.id, label: out.number, detail: ch.join(', ') || 'saved with no visible change' };
    }
  }
  if ((m = path.match(/^\/documents\/(\d+)\/(status|convert|share|duplicate|einvoice|eway|payments)$/))) {
    const [, id, sub] = m, name = row?.number || out.number, type = row?.type || out.type;
    const base = { entity: type, entity_id: Number(id), label: name };
    if (sub === 'status') return { ...base, action: 'status', detail: `${row?.status} → ${out.status}` };
    if (sub === 'convert') return { ...base, action: 'convert', detail: `converted into ${out.type.replace('_', ' ')} ${out.number}` };
    if (sub === 'share') return { ...base, action: method === 'DELETE' ? 'unshare' : 'share', detail: method === 'DELETE' ? 'public link turned off' : 'public link created' };
    if (sub === 'duplicate') return { ...base, action: 'create', detail: `duplicate of ${name} → ${out.number}` };
    if (sub === 'einvoice') return { ...base, action: 'einvoice', detail: 'e-invoice generated' };
    if (sub === 'eway') return { ...base, action: 'eway', detail: 'e-way bill generated' };
    if (sub === 'payments') return { ...base, action: 'payment', detail: `${inr(b.amount)} received via ${b.mode || 'Cash'}${b.reference ? ' (' + b.reference + ')' : ''}` };
  }
  if (method === 'DELETE' && pre?.kind === 'payment' && row) return { action: 'payment_removed', entity: row.doc_type, entity_id: row.document_id, label: row.number, detail: `${inr(row.amount)} via ${row.mode} removed` };
  if (pre?.kind === 'party' || path === '/parties') {
    const type = row?.type || out.type || b.type;
    if (method === 'POST') return { action: 'create', entity: type, entity_id: out.id, label: out.name, detail: [out.phone, out.gstin].filter(Boolean).join(' · ') };
    if (method === 'DELETE' && row) return { action: 'delete', entity: type, entity_id: row.id, label: row.name, detail: '' };
    if (method === 'PUT' && row) return { action: 'update', entity: type, entity_id: row.id, label: out.name, detail: diff(row, out, ['name', 'contact_person', 'gstin', 'phone', 'email', 'address', 'city', 'state']).map((f) => f.replace('_', ' ')).join(', ').replace(/^(.+)$/, '$1 changed') || 'saved with no visible change' };
  }
  if (pre?.kind === 'item' || path === '/items') {
    if (method === 'POST') return { action: 'create', entity: 'item', entity_id: out.id, label: out.name, detail: `price ${inr(out.sale_price)}` };
    if (method === 'DELETE' && row) return { action: 'delete', entity: 'item', entity_id: row.id, label: row.name, detail: '' };
    if (method === 'PUT' && row) return { action: 'update', entity: 'item', entity_id: row.id, label: out.name, detail: diff(row, out, ['name', 'hsn', 'unit', 'sale_price', 'purchase_price', 'gst_rate', 'stock', 'min_stock']).map((f) => `${f.replace('_', ' ')} ${row[f]} → ${out[f]}`).join(', ') || 'saved with no visible change' };
  }
  if (path === '/expenses' && method === 'POST') return { action: 'create', entity: 'expense', entity_id: out.id, label: out.payee || out.category, detail: `${out.category} · ${inr(out.amount)}` };
  if (pre?.kind === 'expense' && method === 'DELETE' && row) return { action: 'delete', entity: 'expense', entity_id: row.id, label: row.payee || row.category, detail: `${row.category} · ${inr(row.amount)}` };
  if ((m = path.match(/^\/import\/(documents\/)?(\w+)$/)) && method === 'POST') return { action: 'import', entity: m[2], label: 'CSV import', detail: `${out.created ?? 0} added${out.skipped ? `, ${out.skipped} skipped` : ''}${out.errorCount ? `, ${out.errorCount} rows had errors` : ''}` };
  if (path === '/recurring' && method === 'POST') return { action: 'create', entity: 'recurring', entity_id: out.id, label: out.name, detail: `${out.frequency}, first invoice ${out.next_date}` };
  if (path === '/recurring/run') return out.created ? { action: 'create', entity: 'recurring', label: 'Run due now', detail: `${out.created} invoice(s) created` } : null;
  if (pre?.kind === 'recurring' && row) {
    if (method === 'DELETE') return { action: 'delete', entity: 'recurring', entity_id: row.id, label: row.name, detail: '' };
    if (method === 'PATCH') return { action: 'update', entity: 'recurring', entity_id: row.id, label: row.name, detail: 'active' in b ? (b.active ? 'resumed' : 'paused') : diff(row, out, ['name', 'frequency', 'next_date', 'end_date']).join(', ') + ' changed' };
  }
  if (path === '/company' && method === 'PUT') {
    const fields = ['name', 'gstin', 'address', 'city', 'state', 'pincode', 'phone', 'email', 'bank_details', 'upi_id', 'terms', 'gst_scheme', 'logo', 'doc_settings'];
    const changed = fields.filter((f) => f in b && String(row?.[f] ?? '') !== String(f === 'doc_settings' ? JSON.stringify(b[f] || {}) : b[f] ?? ''));
    return { action: 'update', entity: 'settings', label: 'Business settings', detail: changed.length ? changed.map((f) => f.replace('_', ' ')).join(', ') + ' changed' : 'saved with no changes' };
  }
  if (path === '/account/password') return { action: 'password', entity: 'account', label: 'Own password', detail: 'password changed' };
  if (path === '/account' && method === 'PUT') return { action: 'update', entity: 'account', label: 'Own profile', detail: '' };
  if (path === '/users' && method === 'POST') return { action: 'create', entity: 'team', entity_id: out.id, label: out.name || b.name, detail: `${out.email || b.email} · role ${out.role || b.role}` };
  if (pre?.kind === 'user' && row) {
    if (method === 'DELETE') return { action: 'delete', entity: 'team', entity_id: row.id, label: row.name, detail: row.email };
    if (method === 'PATCH') return { action: 'update', entity: 'team', entity_id: row.id, label: row.name, detail: b.role && b.role !== row.role ? `role ${row.role} → ${b.role}` : b.password ? 'password reset' : 'updated' };
  }
  return null;
}

const VERB = { create: 'created', update: 'edited', delete: 'deleted', payment: 'recorded a payment on', payment_removed: 'removed a payment from', status: 'changed the status of', convert: 'converted', import: 'imported', share: 'shared', unshare: 'stopped sharing' };
export const auditMiddleware = (getUser) => async (req, res, next) => {
  if (req.method === 'GET' || req.method === 'OPTIONS' || req.path.startsWith('/admin') || req.path.startsWith('/scan') || req.path.startsWith('/activity')) return next();
  const snap = { method: req.method, path: req.path, body: req.body }; // req.path is rewritten once the response is sent
  let pre = null, out;
  try { pre = await before(req); } catch { /* logging only */ }
  const json = res.json.bind(res);
  res.json = (body) => { out = body; return json(body); };
  res.on('finish', async () => {
    if (res.statusCode >= 400 || !out) return;
    try {
      const ev = describe(snap, pre, out);
      if (!ev) return;
      const u = await getUser(req.userId);
      await db.prepare('INSERT INTO activity_log(user_id,actor_id,actor_name,actor_role,action,entity,entity_id,label,detail,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
        .run(req.uid, req.userId, u?.name || '', req.role, ev.action, String(ev.entity || ''), ev.entity_id ?? null, String(ev.label || '').slice(0, 200), String(ev.detail || '').slice(0, 500), new Date().toISOString());
      const noun = ev.entity && !['settings', 'team', 'account'].includes(ev.entity) ? ev.entity.replace('_', ' ') : '';
      publish(req.uid, { type: 'activity', actor_id: req.userId, text: `${u?.name || 'Someone'} ${VERB[ev.action] || ev.action} ${noun} ${ev.label || ''}`.replace(/\s+/g, ' ').trim() });
    } catch (e) { console.error('activity log failed:', e.message); }
  });
  next();
};

export async function listActivity(uid, q) {
  const w = ['user_id=?'], a = [uid];
  if (q.entity) { w.push('entity=?'); a.push(q.entity); }
  if (q.action) { w.push('action=?'); a.push(q.action); }
  if (q.actor) { w.push('actor_id=?'); a.push(Number(q.actor)); }
  if (q.from) { w.push('created_at>=?'); a.push(q.from); }
  if (q.to) { w.push('created_at<=?'); a.push(q.to); }
  if (q.q) { w.push('(label LIKE ? OR detail LIKE ? OR actor_name LIKE ?)'); a.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`); }
  return { where: w.join(' AND '), args: a };
}
