import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_FILE = ':memory:'; process.env.NODE_ENV = 'test';
process.env.SUPERADMIN_EMAIL = 'Boss@Platform.IN';
process.env.SUPERADMIN_PASSWORD = 'bossPass123';
process.env.RAZORPAY_KEY_ID = 'rzp_test_key'; process.env.RAZORPAY_KEY_SECRET = 'rzp_secret'; process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec';
// Razorpay is never called for real in tests: its order API is answered here.
const realFetch = globalThis.fetch; let orderSeq = 0;
globalThis.fetch = async (url, opts) => (String(url).startsWith('https://api.razorpay.com/v1/orders')
  ? new Response(JSON.stringify({ id: `order_T${++orderSeq}`, amount: JSON.parse(opts.body).amount, currency: 'INR' }), { status: 200, headers: { 'content-type': 'application/json' } })
  : realFetch(url, opts));
const { default: app } = await import('../src/app.js');
const { db } = await import('../src/db.js');
const crypto = await import('node:crypto');
const sign = (text, secret) => crypto.createHmac('sha256', secret).update(text).digest('hex');

let server, base;
before(() => new Promise((res) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}/api`; res(); }); }));
after(() => new Promise((res) => server.close(res)));

const call = async (method, path, { token, body, raw } = {}) => {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
};
let n = 0;
// New accounts start on Free; most tests need every feature, so they are moved to Pro unless a plan is given.
async function signup(company = 'Acme', plan = 'pro') {
  const email = `u${++n}@test.in`;
  const r = await call('POST', '/auth/register', { body: { name: 'U' + n, email, password: 'secret1', company } });
  assert.equal(r.status, 200);
  if (plan !== 'free') await db.prepare('UPDATE users SET plan=? WHERE email=?').run(plan, email);
  return { token: r.body.token, email };
}
async function setup(state = 'Karnataka', scheme = 'gst') {
  const { token, email } = await signup();
  const me = (await call('GET', '/me', { token })).body;
  await call('PUT', '/company', { token, body: { ...me.company, state, gstin: '29ABCDE1234F1Z5', gst_scheme: scheme } });
  const cust = (await call('POST', '/parties', { token, body: { type: 'customer', name: 'Cust', state: 'Karnataka' } })).body;
  const far = (await call('POST', '/parties', { token, body: { type: 'customer', name: 'Far', state: 'Kerala' } })).body;
  const item = (await call('POST', '/items', { token, body: { name: 'Widget', sale_price: 100, purchase_price: 60, gst_rate: 18, stock: 10 } })).body;
  return { token, email, cust, far, item };
}
const inv = (ctx, qty = 2, extra = {}) => call('POST', '/documents', { token: ctx.token, body: { type: 'invoice', party_id: ctx.cust.id, items: [{ item_id: ctx.item.id, name: 'Widget', qty, rate: 100, gst_rate: 18 }], ...extra } });
const stock = async (ctx) => (await call('GET', '/items', { token: ctx.token })).body.find((i) => i.id === ctx.item.id).stock;

test('auth: register, login, wrong password, duplicate email, short password', async () => {
  const { email } = await signup();
  assert.equal((await call('POST', '/auth/login', { body: { email, password: 'secret1' } })).status, 200);
  assert.equal((await call('POST', '/auth/login', { body: { email, password: 'nope' } })).status, 401);
  assert.equal((await call('POST', '/auth/register', { body: { name: 'x', email, password: 'secret1' } })).status, 409);
  assert.equal((await call('POST', '/auth/register', { body: { name: 'x', email: 'new@t.in', password: '123' } })).status, 400);
});

test('auth: protected routes need a valid token; malformed JSON gives 400', async () => {
  assert.equal((await call('GET', '/items')).status, 401);
  assert.equal((await call('GET', '/items', { token: 'garbage' })).status, 401);
  assert.equal((await call('POST', '/auth/login', { raw: '{bad' })).status, 400);
});

test('auth: repeated failed logins are throttled', async () => {
  const { email } = await signup();
  for (let i = 0; i < 10; i++) assert.equal((await call('POST', '/auth/login', { body: { email, password: 'bad' } })).status, 401);
  assert.equal((await call('POST', '/auth/login', { body: { email, password: 'bad' } })).status, 429);
  assert.equal((await call('POST', '/auth/login', { body: { email, password: 'secret1' } })).status, 429);
});

test('invoice: intra-state gets CGST+SGST, inter-state gets IGST', async () => {
  const c = await setup();
  const a = (await inv(c)).body;
  assert.deepEqual([a.cgst, a.sgst, a.igst, a.total], [18, 18, 0, 236]);
  const b = (await inv(c, 2, { party_id: c.far.id })).body;
  assert.deepEqual([b.cgst, b.sgst, b.igst, b.total], [0, 0, 36, 236]);
});

test('non-GST and composition schemes charge no tax', async () => {
  for (const scheme of ['nongst', 'composition']) {
    const c = await setup('Karnataka', scheme);
    const d = (await inv(c)).body;
    assert.equal(d.total, 200); assert.equal(d.cgst + d.sgst + d.igst, 0);
  }
});

test('numbering is sequential, honours prefix and next number, and never duplicates', async () => {
  const c = await setup();
  const [a, b] = [(await inv(c)).body, (await inv(c)).body];
  assert.match(a.number, /^INV\/\d\d-\d\d\/0001$/); assert.match(b.number, /\/0002$/);
  const me = (await call('GET', '/me', { token: c.token })).body;
  await call('PUT', '/company', { token: c.token, body: { ...me.company, doc_settings: { invoice: { prefix: 'tb', next: 50 } } } });
  assert.match((await inv(c)).body.number, /^TB\/\d\d-\d\d\/0050$/);
  assert.equal((await call('PUT', '/company', { token: c.token, body: { ...me.company, doc_settings: { invoice: { prefix: 'bad prefix!' } } } })).status, 400);
});

test('company: UPI ID is validated, saved, and exposed on the public share link', async () => {
  const c = await setup();
  const me = (await call('GET', '/me', { token: c.token })).body;
  assert.equal((await call('PUT', '/company', { token: c.token, body: { ...me.company, upi_id: 'not a upi id' } })).status, 400);
  const ok = await call('PUT', '/company', { token: c.token, body: { ...me.company, upi_id: ' shop@okhdfcbank ' } });
  assert.equal(ok.status, 200); assert.equal(ok.body.upi_id, 'shop@okhdfcbank');
  const d = (await inv(c)).body;
  const share = (await call('POST', `/documents/${d.id}/share`, { token: c.token })).body;
  const tok = share.token || String(share.url || '').split('/').pop();
  const pub = await call('GET', `/public/${tok}`);
  assert.equal(pub.body.company.upi_id, 'shop@okhdfcbank');
});

test('activity log: records who did what, owner/admin can read it, others cannot', async () => {
  const c = await setup();
  const d = (await inv(c)).body;
  const me = (await call('GET', '/me', { token: c.token })).body;
  const edited = { ...d, items: d.items.map((l) => ({ ...l, qty: l.qty + 1 })) };
  assert.equal((await call('PUT', `/documents/${d.id}`, { token: c.token, body: edited })).status, 200);
  await call('POST', `/documents/${d.id}/payments`, { token: c.token, body: { amount: 10, mode: 'UPI' } });
  assert.equal((await call('DELETE', `/documents/${d.id}`, { token: c.token })).status, 200);
  await new Promise((r) => setTimeout(r, 100)); // the log is written just after the response is sent
  const log = await call('GET', '/activity?entity=invoice', { token: c.token });
  assert.equal(log.status, 200);
  const acts = log.body.map((r) => r.action);
  assert.deepEqual(acts, ['delete', 'payment', 'update', 'create']);
  assert.ok(log.body.every((r) => r.label === d.number && r.actor_name));
  assert.match(log.body[2].detail, /total .* → /);
  assert.ok(me.user.name);
  // a staff member's actions are attributed to them, and they cannot read the log
  const staff = await call('POST', '/users', { token: c.token, body: { name: 'Sam Staff', email: `s${Date.now()}@t.in`, password: 'secret123', role: 'staff' } });
  assert.equal(staff.status, 200);
  const st = (await call('POST', '/auth/login', { body: { email: staff.body.email, password: 'secret123' } })).body.token;
  assert.equal((await call('GET', '/activity', { token: st })).status, 403);
  await call('POST', '/parties', { token: st, body: { type: 'customer', name: 'Acme Co' } });
  await new Promise((r) => setTimeout(r, 100));
  const top = (await call('GET', '/activity?entity=customer', { token: c.token })).body[0];
  assert.equal(top.actor_name, 'Sam Staff'); assert.equal(top.actor_role, 'staff'); assert.equal(top.label, 'Acme Co');
});

test('customer detail page: totals, documents, payments; sales person cannot open vendors', async () => {
  const c = await setup();
  const d = (await inv(c, 2)).body; // 2 x 100 + 18% = 236
  await call('POST', `/documents/${d.id}/payments`, { token: c.token, body: { amount: 100, mode: 'Cash' } });
  const r = await call('GET', `/parties/${c.cust.id}/overview`, { token: c.token });
  assert.equal(r.status, 200);
  assert.equal(r.body.stats.billed, 236); assert.equal(r.body.stats.paid, 100); assert.equal(r.body.stats.balance, 136);
  assert.equal(r.body.documents.length, 1); assert.equal(r.body.payments.length, 1);
  assert.equal((await call('GET', '/parties/999999/overview', { token: c.token })).status, 404);
  const ven = (await call('POST', '/parties', { token: c.token, body: { type: 'vendor', name: 'Vend Co' } })).body;
  const sp = await call('POST', '/users', { token: c.token, body: { name: 'Sally', email: `sal${Date.now()}@t.in`, password: 'secret123', role: 'sales' } });
  const st = (await call('POST', '/auth/login', { body: { email: sp.body.email, password: 'secret123' } })).body.token;
  assert.equal((await call('GET', `/parties/${c.cust.id}/overview`, { token: st })).status, 200);
  assert.equal((await call('GET', `/parties/${ven.id}/overview`, { token: st })).status, 404);
  assert.equal((await call('GET', `/parties/${ven.id}/statement`, { token: st })).status, 404);
});

test('GSTR-1 / 3B endpoints: month required, GST scheme and GSTIN required, real invoice shows up', async () => {
  const c = await setup();
  const d = (await inv(c)).body;
  const month = d.date.slice(0, 7);
  assert.equal((await call('GET', '/reports/gstr1', { token: c.token })).status, 400);
  const g1 = await call('GET', `/reports/gstr1?month=${month}`, { token: c.token });
  assert.equal(g1.status, 200);
  assert.equal(g1.body.json.gstin, '29ABCDE1234F1Z5');
  assert.equal(g1.body.json.b2b.length + g1.body.json.b2cs.length, 1);
  assert.equal(g1.body.json.doc_issue.doc_det[0].docs[0].from, d.number);
  const g3 = await call('GET', `/reports/gstr3b?month=${month}`, { token: c.token });
  assert.equal(g3.status, 200); assert.equal(g3.body.json.sup_details.osup_det.txval, 200);
  const me = (await call('GET', '/me', { token: c.token })).body;
  await call('PUT', '/company', { token: c.token, body: { ...me.company, gst_scheme: 'composition' } });
  assert.equal((await call('GET', `/reports/gstr1?month=${month}`, { token: c.token })).status, 400);
  const staff = await call('POST', '/users', { token: c.token, body: { name: 'S', email: `g${Date.now()}@t.in`, password: 'secret123', role: 'staff' } });
  const st = (await call('POST', '/auth/login', { body: { email: staff.body.email, password: 'secret123' } })).body.token;
  assert.equal((await call('GET', `/reports/gstr1?month=${month}`, { token: st })).status, 403);
});

test('recurring invoices: catch-up creates each missed invoice once, logs it, pause/resume never back-fills', async () => {
  const c = await setup();
  const d = (await inv(c, 2, { due_date: null })).body;
  const day = (n) => new Date(Date.now() + 5.5 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
  assert.equal((await call('POST', '/recurring', { token: c.token, body: { source_id: d.id, frequency: 'daily' } })).status, 400);
  const r = await call('POST', '/recurring', { token: c.token, body: { source_id: d.id, frequency: 'weekly', next_date: day(-15), due_days: 10 } });
  assert.equal(r.status, 200);
  const run = await call('POST', '/recurring/run', { token: c.token });
  assert.equal(run.body.created, 3); // -15, -8, -1
  assert.equal((await call('POST', '/recurring/run', { token: c.token })).body.created, 0); // nothing twice
  const list = (await call('GET', '/documents?type=invoice', { token: c.token })).body;
  assert.equal(list.length, 4);
  const made = list.filter((x) => x.id !== d.id).sort((a, b) => a.date.localeCompare(b.date));
  assert.deepEqual(made.map((x) => x.date), [day(-15), day(-8), day(-1)]);
  assert.equal(made[0].due_date, day(-5)); assert.equal(made[0].total, d.total);
  const sched = (await call('GET', '/recurring', { token: c.token })).body[0];
  assert.equal(sched.next_date, day(6)); assert.equal(sched.run_count, 3);
  const log = (await call('GET', '/activity?entity=invoice&actor=0', { token: c.token })).body;
  assert.ok(log.length === 0); // actor filter is for real people; automatic rows are shown unfiltered:
  assert.equal((await call('GET', '/activity?entity=invoice', { token: c.token })).body.filter((x) => x.actor_role === 'system').length, 3);
  // pause, let it fall behind, resume: restarts from today, no back-fill
  await call('PATCH', `/recurring/${sched.id}`, { token: c.token, body: { active: false } });
  await call('PATCH', `/recurring/${sched.id}`, { token: c.token, body: { next_date: day(-30) } });
  const back = (await call('PATCH', `/recurring/${sched.id}`, { token: c.token, body: { active: true } })).body;
  assert.equal(back.next_date, day(0));
  assert.equal((await call('POST', '/recurring/run', { token: c.token })).body.created, 1);
  // an end date stops the schedule
  const r2 = (await call('POST', '/recurring', { token: c.token, body: { source_id: d.id, frequency: 'weekly', next_date: day(-8), end_date: day(-7) } })).body;
  assert.equal((await call('POST', '/recurring/run', { token: c.token })).body.created, 1);
  assert.equal((await call('GET', '/recurring', { token: c.token })).body.find((x) => x.id === r2.id).active, 0);
  // staff cannot manage schedules
  const staff = await call('POST', '/users', { token: c.token, body: { name: 'S', email: `r${Date.now()}@t.in`, password: 'secret123', role: 'staff' } });
  const st = (await call('POST', '/auth/login', { body: { email: staff.body.email, password: 'secret123' } })).body.token;
  assert.equal((await call('GET', '/recurring', { token: st })).status, 403);
  assert.equal((await call('DELETE', `/recurring/${sched.id}`, { token: c.token })).status, 200);
});

test('backup: owner gets everything without secrets; staff cannot; extra CSV exports work', async () => {
  const c = await setup();
  const d = (await inv(c)).body;
  await call('POST', `/documents/${d.id}/payments`, { token: c.token, body: { amount: 50 } });
  const r = await call('GET', '/export/backup', { token: c.token });
  assert.equal(r.status, 200);
  const b = JSON.parse(typeof r.body === 'string' ? r.body : JSON.stringify(r.body));
  assert.equal(b.documents.length, 1); assert.equal(b.documents[0].items.length, 1); assert.equal(b.payments.length, 1);
  assert.equal(b.parties.length, 2); assert.equal(b.items.length, 1); assert.equal(b.company.gstin, '29ABCDE1234F1Z5');
  assert.ok(!JSON.stringify(b).includes('password_hash') && !JSON.stringify(b).includes('$2'));
  const csv = await call('GET', '/export/all_documents', { token: c.token });
  assert.match(csv.body, /Widget/); assert.match((await call('GET', '/export/payments', { token: c.token })).body, /50/);
  const staff = await call('POST', '/users', { token: c.token, body: { name: 'S', email: `b${Date.now()}@t.in`, password: 'secret123', role: 'staff' } });
  const st = (await call('POST', '/auth/login', { body: { email: staff.body.email, password: 'secret123' } })).body.token;
  assert.equal((await call('GET', '/export/backup', { token: st })).status, 403);
});

test('stock: invoice reduces, edit adjusts, delete restores; purchase bill adds; credit note adds back', async () => {
  const c = await setup();
  const d = (await inv(c, 3)).body;
  assert.equal(await stock(c), 7);
  await call('PUT', `/documents/${d.id}`, { token: c.token, body: { type: 'invoice', party_id: c.cust.id, items: [{ item_id: c.item.id, name: 'Widget', qty: 5, rate: 100, gst_rate: 18 }] } });
  assert.equal(await stock(c), 5);
  await call('DELETE', `/documents/${d.id}`, { token: c.token });
  assert.equal(await stock(c), 10);
  const vendor = (await call('POST', '/parties', { token: c.token, body: { type: 'vendor', name: 'V' } })).body;
  await call('POST', '/documents', { token: c.token, body: { type: 'purchase_bill', party_id: vendor.id, items: [{ item_id: c.item.id, name: 'Widget', qty: 20, rate: 60, gst_rate: 18 }] } });
  assert.equal(await stock(c), 30);
  await call('POST', '/documents', { token: c.token, body: { type: 'credit_note', party_id: c.cust.id, items: [{ item_id: c.item.id, name: 'Widget', qty: 2, rate: 100, gst_rate: 18 }] } });
  assert.equal(await stock(c), 32);
});

test('duplicate: copies lines, gets a new number and today\'s date, and starts unpaid with no IRN', async () => {
  const c = await setup();
  const d = (await inv(c, 3, { date: '2020-01-10', due_date: '2020-01-25' })).body;
  await call('POST', `/documents/${d.id}/payments`, { token: c.token, body: { amount: 100 } });
  await call('POST', `/documents/${d.id}/einvoice`, { token: c.token });
  const copy = (await call('POST', `/documents/${d.id}/duplicate`, { token: c.token })).body;
  assert.notEqual(copy.id, d.id); assert.notEqual(copy.number, d.number);
  assert.equal(copy.type, 'invoice'); assert.equal(copy.total, d.total); assert.equal(copy.items.length, 1);
  assert.equal(copy.items[0].qty, 3); assert.equal(copy.paid, 0); assert.equal(copy.status, 'unpaid'); assert.equal(copy.irn, '');
  assert.equal(copy.date, new Date().toISOString().slice(0, 10)); assert.ok(copy.due_date > copy.date, 'due date keeps the same 15-day gap');
  assert.equal(await stock(c), 4, 'a duplicated invoice is a real invoice, so stock drops again (10 - 3 - 3)');
  const other = await setup();
  assert.equal((await call('POST', `/documents/${d.id}/duplicate`, { token: other.token })).status, 404, 'cannot copy another business\'s document');
});

test('quotation, challan and PO do not move stock', async () => {
  const c = await setup();
  for (const type of ['quotation', 'proforma', 'challan', 'purchase_order']) {
    await call('POST', '/documents', { token: c.token, body: { type, party_id: c.cust.id, items: [{ item_id: c.item.id, name: 'Widget', qty: 4, rate: 100, gst_rate: 18 }] } });
  }
  assert.equal(await stock(c), 10);
});

test('validation: empty items, zero quantity and unknown type are rejected', async () => {
  const c = await setup();
  assert.equal((await call('POST', '/documents', { token: c.token, body: { type: 'invoice', items: [] } })).status, 400);
  assert.equal((await call('POST', '/documents', { token: c.token, body: { type: 'invoice', items: [{ name: 'x', qty: 0, rate: 1 }] } })).status, 400);
  assert.equal((await call('POST', '/documents', { token: c.token, body: { type: 'nope', items: [{ name: 'x', qty: 1, rate: 1 }] } })).status, 400);
});

test('payments: partial then full, overpayment rejected, removal reverts status', async () => {
  const c = await setup();
  const d = (await inv(c)).body; // 236
  assert.equal(d.status, 'unpaid');
  let r = (await call('POST', `/documents/${d.id}/payments`, { token: c.token, body: { amount: 100 } })).body;
  assert.equal(r.status, 'partial'); assert.equal(r.paid, 100);
  assert.equal((await call('POST', `/documents/${d.id}/payments`, { token: c.token, body: { amount: 500 } })).status, 400);
  assert.equal((await call('POST', `/documents/${d.id}/payments`, { token: c.token, body: { amount: -5 } })).status, 400);
  r = (await call('POST', `/documents/${d.id}/payments`, { token: c.token, body: { amount: 136 } })).body;
  assert.equal(r.status, 'paid');
  r = (await call('DELETE', `/payments/${r.payments[1].id}`, { token: c.token })).body;
  assert.equal(r.status, 'partial'); assert.equal(r.paid, 100);
  assert.equal((await call('PUT', `/documents/${d.id}`, { token: c.token, body: { type: 'invoice', party_id: c.cust.id, items: [{ name: 'x', qty: 1, rate: 10, gst_rate: 0 }] } })).status, 400, 'cannot lower total below amount paid');
});

test('conversion: quotation becomes invoice once; PO becomes purchase bill', async () => {
  const c = await setup();
  const q = (await call('POST', '/documents', { token: c.token, body: { type: 'quotation', party_id: c.cust.id, items: [{ item_id: c.item.id, name: 'Widget', qty: 2, rate: 100, gst_rate: 18 }] } })).body;
  const i = (await call('POST', `/documents/${q.id}/convert`, { token: c.token })).body;
  assert.equal(i.type, 'invoice'); assert.equal(i.total, q.total); assert.equal(i.ref_id, q.id);
  assert.equal((await call('GET', `/documents/${q.id}`, { token: c.token })).body.status, 'converted');
  assert.equal((await call('POST', `/documents/${q.id}/convert`, { token: c.token })).status, 400);
  assert.equal((await call('POST', `/documents/${i.id}/convert`, { token: c.token })).status, 400);
});

test('statement: running balance includes bills, payments and credit notes', async () => {
  const c = await setup();
  const d = (await inv(c)).body; // 236
  await call('POST', `/documents/${d.id}/payments`, { token: c.token, body: { amount: 100 } });
  await call('POST', '/documents', { token: c.token, body: { type: 'credit_note', party_id: c.cust.id, items: [{ name: 'Return', qty: 1, rate: 50, gst_rate: 0 }] } });
  const s = (await call('GET', `/parties/${c.cust.id}/statement`, { token: c.token })).body;
  assert.equal(s.totalDebit, 236); assert.equal(s.totalCredit, 150); assert.equal(s.closing, 86);
  const list = (await call('GET', '/parties?type=customer', { token: c.token })).body;
  assert.equal(list.find((p) => p.id === c.cust.id).balance, 86);
});

test('GST report nets credit notes and splits input vs output tax', async () => {
  const c = await setup();
  await inv(c, 10); // taxable 1000, tax 180
  await call('POST', '/documents', { token: c.token, body: { type: 'credit_note', party_id: c.cust.id, items: [{ name: 'r', qty: 1, rate: 100, gst_rate: 18 }] } });
  const vendor = (await call('POST', '/parties', { token: c.token, body: { type: 'vendor', name: 'V', state: 'Karnataka' } })).body;
  await call('POST', '/documents', { token: c.token, body: { type: 'purchase_bill', party_id: vendor.id, items: [{ name: 'p', qty: 1, rate: 500, gst_rate: 18 }] } });
  const g = (await call('GET', '/reports/gst', { token: c.token })).body;
  assert.equal(g.outputTax, 162); assert.equal(g.inputTax, 90); assert.equal(g.netPayable, 72);
});

test('tenant isolation: one business cannot see or change another\'s data', async () => {
  const a = await setup(), b = await setup();
  const d = (await inv(a)).body;
  assert.equal((await call('GET', `/documents/${d.id}`, { token: b.token })).status, 404);
  assert.equal((await call('DELETE', `/documents/${d.id}`, { token: b.token })).status, 404);
  assert.equal((await call('POST', `/documents/${d.id}/payments`, { token: b.token, body: { amount: 1 } })).status, 404);
  assert.equal((await call('GET', `/parties/${a.cust.id}/statement`, { token: b.token })).status, 404);
  assert.equal((await call('GET', '/documents?type=invoice', { token: b.token })).body.length, 0);
  await call('PUT', `/items/${a.item.id}`, { token: b.token, body: { name: 'HACKED' } });
  assert.equal((await call('GET', '/items', { token: a.token })).body[0].name, 'Widget');
});

test('roles: sales person only reaches customers, items and sales documents', async () => {
  const o = await setup();
  const email = `sales${++n}@t.in`;
  assert.equal((await call('POST', '/users', { token: o.token, body: { name: 's', email, password: 'secret1', role: 'sales' } })).status, 200);
  const sales = (await call('POST', '/auth/login', { body: { email, password: 'secret1' } })).body.token;
  const d = (await inv(o)).body;
  assert.equal((await call('GET', '/parties?type=customer', { token: sales })).status, 200);
  assert.equal((await call('GET', '/parties?type=vendor', { token: sales })).status, 403);
  assert.equal((await call('GET', '/documents?type=invoice', { token: sales })).status, 200);
  assert.equal((await call('GET', '/documents?type=purchase_bill', { token: sales })).status, 403);
  assert.equal((await call('GET', `/documents/${d.id}`, { token: sales })).status, 200);
  assert.equal((await call('DELETE', `/documents/${d.id}`, { token: sales })).status, 403);
  for (const p of ['/reports/dashboard', '/payments', '/expenses', '/reports/gst', '/users']) assert.equal((await call('GET', p, { token: sales })).status, 403, p);
  assert.equal((await call('POST', `/documents/${d.id}/payments`, { token: sales, body: { amount: 1 } })).status, 403);
  assert.equal((await call('GET', '/me', { token: sales })).body.user.role, 'sales');
});

test('roles: staff, accountant and admin permissions are enforced on the server', async () => {
  const o = await setup();
  const mk = async (role) => { const email = `${role}${++n}@t.in`; assert.equal((await call('POST', '/users', { token: o.token, body: { name: role, email, password: 'secret1', role } })).status, 200); return (await call('POST', '/auth/login', { body: { email, password: 'secret1' } })).body.token; };
  const [staff, acct, admin] = [await mk('staff'), await mk('accountant'), await mk('admin')];
  const d = (await inv(o)).body;
  assert.equal((await call('GET', `/documents/${d.id}`, { token: staff })).status, 200, 'staff shares the business data');
  assert.equal((await inv({ ...o, token: staff })).status, 200, 'staff can create');
  assert.equal((await call('DELETE', `/documents/${d.id}`, { token: staff })).status, 403);
  assert.equal((await call('GET', '/reports/gst', { token: staff })).status, 403);
  assert.equal((await call('GET', '/reports/dashboard', { token: staff })).status, 200);
  assert.equal((await call('GET', '/export/invoices', { token: staff })).status, 403);
  assert.equal((await call('PUT', '/company', { token: staff, body: {} })).status, 403);
  assert.equal((await call('GET', '/reports/gst', { token: acct })).status, 200);
  assert.equal((await call('POST', `/documents/${d.id}/payments`, { token: acct, body: { amount: 10 } })).status, 200);
  assert.equal((await call('POST', '/expenses', { token: acct, body: { amount: 10 } })).status, 200);
  assert.equal((await call('POST', '/parties', { token: acct, body: { type: 'customer', name: 'n' } })).status, 403);
  assert.equal((await call('DELETE', `/documents/${d.id}`, { token: acct })).status, 403);
  assert.equal((await call('GET', '/users', { token: admin })).status, 200);
  assert.equal((await call('POST', '/users', { token: admin, body: { name: 'x', email: 'adm@t.in', password: 'secret1', role: 'admin' } })).status, 403, 'only owner adds admins');
  assert.equal((await call('GET', '/users', { token: staff })).status, 403);
  assert.equal((await call('GET', '/me', { token: staff })).body.user.role, 'staff');
});

test('public share link works without login and can be turned off; leaks no user id', async () => {
  const c = await setup();
  const d = (await inv(c)).body;
  const { token } = (await call('POST', `/documents/${d.id}/share`, { token: c.token })).body;
  const pub = await call('GET', `/public/${token}`);
  assert.equal(pub.status, 200); assert.equal(pub.body.number, d.number); assert.equal(pub.body.user_id, undefined);
  assert.equal(pub.body.company.password_hash, undefined);
  await call('DELETE', `/documents/${d.id}/share`, { token: c.token });
  assert.equal((await call('GET', `/public/${token}`)).status, 404);
  assert.equal((await call('GET', '/public/nonexistent')).status, 404);
});

test('health: reports the database kind; ?probe=1 adds three query timings', async () => {
  const plain = await call('GET', '/health');
  assert.equal(plain.status, 200); assert.equal(plain.body.ok, true); assert.equal(plain.body.db, 'memory'); assert.equal(plain.body.dbProbeMs, undefined);
  const probe = (await call('GET', '/health?probe=1')).body;
  assert.equal(probe.dbProbeMs.length, 3); assert.ok(probe.dbProbeMs.every((m) => Number.isFinite(m) && m >= 0));
});

test('expenses, account and password change', async () => {
  const c = await setup();
  assert.equal((await call('POST', '/expenses', { token: c.token, body: { amount: 0 } })).status, 400);
  assert.equal((await call('POST', '/expenses', { token: c.token, body: { amount: 100, gst_amount: 500 } })).status, 400);
  assert.equal((await call('POST', '/expenses', { token: c.token, body: { amount: 118, gst_amount: 18, category: 'Rent' } })).status, 200);
  assert.equal((await call('POST', '/account/password', { token: c.token, body: { current: 'wrong', next: 'abcdef' } })).status, 400);
  assert.equal((await call('POST', '/account/password', { token: c.token, body: { current: 'secret1', next: 'abcdef' } })).status, 200);
  assert.equal((await call('POST', '/auth/login', { body: { email: c.email, password: 'abcdef' } })).status, 200);
});

test('CSV export neutralises spreadsheet formulas', async () => {
  const c = await setup();
  await call('POST', '/parties', { token: c.token, body: { type: 'customer', name: '=HYPERLINK("http://evil")' } });
  const r = await call('GET', '/export/customers', { token: c.token });
  assert.equal(r.status, 200);
  assert.ok(r.body.includes('"\'=HYPERLINK'), 'formula cell is prefixed with an apostrophe');
  assert.equal((await call('GET', '/export/users', { token: c.token })).status, 404);
});

test('e-invoice needs a valid GSTIN; e-way bill needs value above 50,000', async () => {
  const c = await setup();
  const small = (await inv(c)).body;
  assert.equal((await call('POST', `/documents/${small.id}/einvoice`, { token: c.token })).body.irn.length, 64);
  assert.equal((await call('POST', `/documents/${small.id}/eway`, { token: c.token })).status, 400);
  const big = (await call('POST', '/documents', { token: c.token, body: { type: 'invoice', party_id: c.cust.id, items: [{ name: 'Big', qty: 1, rate: 60000, gst_rate: 18 }] } })).body;
  assert.match((await call('POST', `/documents/${big.id}/eway`, { token: c.token })).body.eway_no, /^\d{12}$/);
});

test('super admin: created from env, hidden from signup, sees all businesses, others are blocked', async () => {
  const login = await call('POST', '/auth/login', { body: { email: 'boss@platform.in', password: 'bossPass123' } });
  assert.equal(login.status, 200, 'email from env is normalised to lower case');
  const boss = login.body.token;
  assert.equal((await call('GET', '/me', { token: boss })).body.user.superadmin, true);
  const biz = await setup();
  await inv(biz);
  const stats = (await call('GET', '/admin/stats', { token: boss })).body;
  assert.ok(stats.businesses >= 1 && stats.invoices >= 1 && stats.documents >= 1);
  const list = (await call('GET', '/admin/businesses', { token: boss })).body;
  const mine = list.find((b) => b.email === biz.email);
  assert.ok(mine, 'new business is listed'); assert.equal(mine.documents, 1);
  assert.ok(!list.some((b) => b.email === 'boss@platform.in'), 'super admin is not listed as a business');
  // ordinary owners, even with the same endpoints, are refused
  assert.equal((await call('GET', '/admin/stats', { token: biz.token })).status, 403);
  assert.equal((await call('GET', '/admin/businesses', { token: biz.token })).status, 403);
  assert.equal((await call('POST', `/admin/businesses/${mine.id}/suspend`, { token: biz.token, body: { suspended: true } })).status, 403);
  assert.equal((await call('GET', '/admin/stats')).status, 401);
  // public signup cannot grant it
  const r = await call('POST', '/auth/register', { body: { name: 'x', email: 'sneaky@t.in', password: 'secret1', company: 'c', is_superadmin: 1 } });
  assert.equal((await call('GET', '/me', { token: r.body.token })).body.user.superadmin, false);
});

test('super admin: suspend blocks login and API for the whole team, and can be reversed', async () => {
  const boss = (await call('POST', '/auth/login', { body: { email: 'boss@platform.in', password: 'bossPass123' } })).body.token;
  const biz = await setup();
  const staffEmail = `s${++n}@t.in`;
  await call('POST', '/users', { token: biz.token, body: { name: 's', email: staffEmail, password: 'secret1', role: 'staff' } });
  const staff = (await call('POST', '/auth/login', { body: { email: staffEmail, password: 'secret1' } })).body.token;
  const id = (await call('GET', '/admin/businesses?q=' + encodeURIComponent(biz.email), { token: boss })).body[0].id;
  assert.equal((await call('POST', `/admin/businesses/${id}/suspend`, { token: boss, body: { suspended: true } })).status, 200);
  assert.equal((await call('GET', '/items', { token: biz.token })).status, 403, 'existing session is cut off');
  assert.equal((await call('GET', '/items', { token: staff })).status, 403, 'team members too');
  assert.equal((await call('POST', '/auth/login', { body: { email: biz.email, password: 'secret1' } })).status, 403);
  assert.equal((await call('POST', `/admin/businesses/${id}/suspend`, { token: boss, body: { suspended: false } })).status, 200);
  assert.equal((await call('GET', '/items', { token: biz.token })).status, 200);
  assert.equal((await call('GET', '/items', { token: staff })).status, 200);
});

test('super admin: reset password works, enforces length, and cannot target the super admin', async () => {
  const boss = (await call('POST', '/auth/login', { body: { email: 'boss@platform.in', password: 'bossPass123' } })).body.token;
  const biz = await setup();
  const id = (await call('GET', '/admin/businesses?q=' + encodeURIComponent(biz.email), { token: boss })).body[0].id;
  assert.equal((await call('POST', `/admin/users/${id}/reset-password`, { token: boss, body: { password: 'short' } })).status, 400);
  assert.equal((await call('POST', `/admin/users/${id}/reset-password`, { token: boss, body: { password: 'newTempPass1' } })).status, 200);
  assert.equal((await call('POST', '/auth/login', { body: { email: biz.email, password: 'secret1' } })).status, 401);
  assert.equal((await call('POST', '/auth/login', { body: { email: biz.email, password: 'newTempPass1' } })).status, 200);
  const bossId = (await call('GET', '/me', { token: boss })).body.user.id;
  assert.equal((await call('POST', `/admin/users/${bossId}/reset-password`, { token: boss, body: { password: 'hackedPass1' } })).status, 404);
});

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

test('paging: limit/offset with X-Total-Count and X-Total-Sum; no limit returns everything', async () => {
  const c = await setup();
  for (let i = 0; i < 7; i++) await inv(c, 1); // each 118
  const page = async (qs) => { const r = await fetch(`${base}/documents?type=invoice${qs}`, { headers: { authorization: `Bearer ${c.token}` } }); return { rows: await r.json(), count: r.headers.get('x-total-count'), sum: r.headers.get('x-total-sum') }; };
  const p1 = await page('&limit=3&offset=0'), p3 = await page('&limit=3&offset=6'), all = await page('');
  assert.equal(p1.rows.length, 3); assert.equal(p1.count, '7'); assert.equal(p1.sum, '826');
  assert.equal(p3.rows.length, 1);
  assert.equal(new Set([...p1.rows, ...(await page('&limit=3&offset=3')).rows, ...p3.rows].map((r) => r.id)).size, 7, 'pages do not overlap or skip');
  assert.equal(all.rows.length, 7); assert.equal(all.count, null, 'no header without paging');
  assert.equal((await page('&limit=999999')).rows.length, 7, 'huge limit is capped, not an error');
  assert.equal((await page('&limit=3&offset=100')).rows.length, 0);
  // filters apply to the count too
  assert.equal((await page('&limit=3&status=paid')).count, '0');
  // parties and items
  for (let i = 0; i < 4; i++) await call('POST', '/parties', { token: c.token, body: { type: 'customer', name: 'P' + i } });
  const pr = await fetch(`${base}/parties?type=customer&limit=2`, { headers: { authorization: `Bearer ${c.token}` } });
  assert.equal((await pr.json()).length, 2); assert.equal(pr.headers.get('x-total-count'), '6');
  const ir = await fetch(`${base}/items?limit=1`, { headers: { authorization: `Bearer ${c.token}` } });
  assert.equal(ir.headers.get('x-total-count'), '1');
});

test('dashboard: totals, receivable, overdue, counts and the 6-month chart are correct', async () => {
  const c = await setup();
  const now = new Date();
  const twoMonthsAgo = ymd(new Date(now.getFullYear(), now.getMonth() - 2, 15));
  const thisMonth = ymd(new Date(now.getFullYear(), now.getMonth(), 1));
  const a = (await inv(c, 10, { date: thisMonth, due_date: '2020-01-01' })).body; // 1180, overdue
  await inv(c, 5, { date: twoMonthsAgo });                                      // 590, older month
  await call('POST', `/documents/${a.id}/payments`, { token: c.token, body: { amount: 180 } });
  const vendor = (await call('POST', '/parties', { token: c.token, body: { type: 'vendor', name: 'V' } })).body;
  await call('POST', '/documents', { token: c.token, body: { type: 'purchase_bill', date: thisMonth, party_id: vendor.id, items: [{ name: 'p', qty: 1, rate: 1000, gst_rate: 0 }] } });
  await call('POST', '/documents', { token: c.token, body: { type: 'credit_note', party_id: c.cust.id, items: [{ name: 'r', qty: 1, rate: 100, gst_rate: 0 }] } });
  await call('POST', '/expenses', { token: c.token, body: { amount: 250, date: thisMonth } });
  const d = (await call('GET', '/reports/dashboard', { token: c.token })).body;
  assert.equal(d.salesThisMonth, 1180);
  assert.equal(d.purchasesThisMonth, 1000);
  assert.equal(d.expensesThisMonth, 250);
  assert.equal(d.receivable, 1180 - 180 + 590 - 100, 'unpaid invoices minus credit notes');
  assert.equal(d.payable, 1000);
  assert.equal(d.overdueCount, 1); assert.equal(d.overdueAmount, 1000);
  assert.equal(d.paid90, 180); assert.equal(d.invoiced90, 1770);
  assert.deepEqual(d.counts, { customers: 2, vendors: 1, items: 1, invoices: 2 });
  assert.equal(d.monthly.length, 6);
  assert.equal(d.monthly[5].sales, 1180); assert.equal(d.monthly[5].purchases, 1000);
  assert.equal(d.monthly[3].sales, 590, 'invoice from two months ago lands in its own month');
  assert.equal(d.monthly[4].sales, 0);
  assert.ok(Array.isArray(d.recent) && d.recent.length === 3);
  assert.equal(d.hasLogo, false);
});

test('dashboard: a brand-new business gets zeros, not errors', async () => {
  const { token } = await signup();
  const d = (await call('GET', '/reports/dashboard', { token })).body;
  assert.equal(d.salesThisMonth, 0); assert.equal(d.receivable, 0); assert.equal(d.monthly.length, 6);
  assert.deepEqual(d.counts, { customers: 0, vendors: 0, items: 0, invoices: 0 });
});

test('access changes apply immediately even though users are cached', async () => {
  const o = await setup();
  const email = `cache${++n}@t.in`;
  const created = (await call('POST', '/users', { token: o.token, body: { name: 'c', email, password: 'secret1', role: 'staff' } })).body;
  const tok = (await call('POST', '/auth/login', { body: { email, password: 'secret1' } })).body.token;
  assert.equal((await call('GET', '/items', { token: tok })).status, 200);   // warms the cache
  assert.equal((await call('POST', '/parties', { token: tok, body: { type: 'customer', name: 'x' } })).status, 200);
  await call('PATCH', `/users/${created.id}`, { token: o.token, body: { role: 'accountant' } });
  assert.equal((await call('POST', '/parties', { token: tok, body: { type: 'customer', name: 'y' } })).status, 403, 'role downgrade is instant');
  assert.equal((await call('GET', '/reports/gst', { token: tok })).status, 200);
  await call('DELETE', `/users/${created.id}`, { token: o.token });
  assert.equal((await call('GET', '/items', { token: tok })).status, 401, 'removed user is locked out instantly');
});

test('import customers: creates valid rows, skips duplicates, reports bad rows with their row number', async () => {
  const c = await setup(); // already has a customer named "Cust" and "Far"
  const rows = [
    { name: 'Alpha Traders', gstin: '29abcde1234f1z5', state: 'kerala', phone: '98 1', email: 'a@x.in' }, // row 2: gstin upper-cased, state normalised
    { name: 'cust' },                                   // row 3: duplicate of existing (case-insensitive)
    { name: 'Beta', gstin: 'NOTAGSTIN' },               // row 4: invalid gstin
    { name: '' },                                       // row 5: missing name
    { name: 'Gamma', state: 'Atlantis' },               // row 6: unknown state
    { name: 'Alpha Traders' },                          // row 7: duplicate within the file
    { name: 'Delta', email: 'nope' },                   // row 8: bad email
    { name: 'Epsilon', city: 'Pune', state: 'Maharashtra' },
  ];
  const r = (await call('POST', '/import/customers', { token: c.token, body: { rows } })).body;
  assert.equal(r.created, 2); assert.equal(r.skipped, 2); assert.equal(r.errorCount, 4);
  assert.deepEqual(r.errors.map((e) => e.row), [4, 5, 6, 8]);
  assert.match(r.errors[0].message, /GSTIN/); assert.match(r.errors[2].message, /Atlantis/);
  const list = (await call('GET', '/parties?type=customer', { token: c.token })).body;
  const alpha = list.find((p) => p.name === 'Alpha Traders');
  assert.equal(alpha.gstin, '29ABCDE1234F1Z5'); assert.equal(alpha.state, 'Kerala');
  assert.equal(list.length, 4, 'Cust, Far, Alpha, Epsilon');
  // running the same file again creates nothing new
  const again = (await call('POST', '/import/customers', { token: c.token, body: { rows } })).body;
  assert.equal(again.created, 0); assert.equal(again.skipped, 4);
});

test('import documents: groups rows by number, creates parties, leaves stock alone, records paid amount, skips repeats', async () => {
  const c = await setup();
  const stock0 = (await call('GET', '/items', { token: c.token })).body.map((i) => [i.name, i.stock]);
  const rows = [
    { number: 'OLD-1', date: '15/04/2026', party: 'Brand New Buyer', state: 'Kerala', item: 'Widget', qty: '2', rate: '100', gst_rate: '18', amount_paid: '100' },
    { number: 'OLD-1', item: 'Service', qty: '1', rate: '50', gst_rate: '0' },
    { number: 'OLD-2', date: 'not a date', party: 'X', item: 'W', qty: '1', rate: '1' },
    { number: 'OLD-3', date: '2026-04-16', party: 'Y', item: 'W', qty: '0', rate: '1' },
    { number: '', party: 'Z', item: 'W', qty: '1', rate: '1' },
  ];
  const r = (await call('POST', '/import/documents/invoice', { token: c.token, body: { rows } })).body;
  assert.equal(r.created, 1); assert.equal(r.partiesCreated, 1); assert.equal(r.errorCount, 3);
  const list = (await call('GET', '/documents?type=invoice', { token: c.token })).body;
  const d = list.find((x) => x.number === 'OLD-1');
  assert.equal(d.date, '2026-04-15'); assert.equal(d.party_name, 'Brand New Buyer');
  assert.equal(d.paid, 100); assert.equal(d.status, 'partial');
  assert.equal((await call('GET', `/documents/${d.id}`, { token: c.token })).body.items.length, 2);
  assert.deepEqual((await call('GET', '/items', { token: c.token })).body.map((i) => [i.name, i.stock]), stock0, 'stock untouched');
  const again = (await call('POST', '/import/documents/invoice', { token: c.token, body: { rows: rows.slice(0, 2) } })).body;
  assert.equal(again.created, 0); assert.equal(again.skipped, 1);
  assert.equal((await call('POST', '/import/documents/nonsense', { token: c.token, body: { rows } })).status, 404);
  // quotations are not payable, so the paid column is ignored; vendors are used for purchase documents
  const q = (await call('POST', '/import/documents/purchase_order', { token: c.token, body: { rows: [{ number: 'PO-9', party: 'Supplier Q', item: 'W', qty: '3', rate: '10', amount_paid: '5' }] } })).body;
  assert.equal(q.created, 1);
  assert.equal((await call('GET', '/parties?type=vendor', { token: c.token })).body.some((p) => p.name === 'Supplier Q'), true);
});

test('scan: returns a validated draft, matches existing parties, enforces limits and roles', async () => {
  const { scanner } = await import('../src/scan.js');
  const c = await setup(); // has a customer named "Cust"
  const png = 'iVBORw0KGgo=';
  assert.equal((await call('POST', '/scan', { token: c.token, body: { kind: 'document', type: 'invoice', media_type: 'image/png', data: png } })).status, 503, 'no key configured');
  scanner.override = async (kind) => kind === 'expense'
    ? { readable: true, date: '12/05/2026', payee: 'Shell', amount: 500, gst_amount: 600, category: 'transport', mode: 'upi', notes: '' }
    : { readable: true, number: 'X-1', date: '2026-04-01', due_date: '', party_name: 'cust', party_gstin: 'BAD', party_state: 'kerala', notes: '',
        items: [{ name: 'Good', hsn: '', unit: 'kg', qty: 2, rate: 10, discount_pct: 0, gst_rate: 18 }, { name: 'Bad qty', hsn: '', unit: 'NOS', qty: 0, rate: 1, discount_pct: 0, gst_rate: 18 }, { name: 'Odd gst', hsn: '', unit: 'NOS', qty: 1, rate: 1, discount_pct: 200, gst_rate: 17 }] };
  try {
    const ok = (await call('POST', '/scan', { token: c.token, body: { kind: 'document', type: 'invoice', media_type: 'image/png', data: png } })).body;
    assert.equal(ok.party_id > 0, true, 'matched existing customer, case-insensitive');
    assert.equal(ok.party_gstin, ''); assert.equal(ok.party_state, 'Kerala');
    assert.equal(ok.items.length, 2); assert.equal(ok.items[0].unit, 'KG'); assert.equal(ok.items[1].gst_rate, 18); assert.equal(ok.items[1].discount_pct, 0);
    assert.equal(ok.warnings.length >= 2, true);
    const ex = (await call('POST', '/scan', { token: c.token, body: { kind: 'expense', media_type: 'image/png', data: png } })).body;
    assert.equal(ex.date, '2026-05-12'); assert.equal(ex.category, 'Transport'); assert.equal(ex.mode, 'UPI'); assert.equal(ex.gst_amount, '', 'gst above total is dropped');
    assert.equal((await call('POST', '/scan', { token: c.token, body: { kind: 'document', type: 'invoice', media_type: 'text/html', data: png } })).status, 400);
    assert.equal((await call('POST', '/scan', { token: c.token, body: { kind: 'nope', media_type: 'image/png', data: png } })).status, 400);
    const email = `scan${++n}@t.in`;
    await call('POST', '/users', { token: c.token, body: { name: 's', email, password: 'secret1', role: 'sales' } });
    const sales = (await call('POST', '/auth/login', { body: { email, password: 'secret1' } })).body.token;
    assert.equal((await call('POST', '/scan', { token: sales, body: { kind: 'document', type: 'invoice', media_type: 'image/png', data: png } })).status, 200);
    assert.equal((await call('POST', '/scan', { token: sales, body: { kind: 'document', type: 'purchase_bill', media_type: 'image/png', data: png } })).status, 403);
    assert.equal((await call('POST', '/scan', { token: sales, body: { kind: 'expense', media_type: 'image/png', data: png } })).status, 403);
    const acct = `acc${++n}@t.in`;
    await call('POST', '/users', { token: c.token, body: { name: 'a', email: acct, password: 'secret1', role: 'accountant' } });
    const at = (await call('POST', '/auth/login', { body: { email: acct, password: 'secret1' } })).body.token;
    assert.equal((await call('POST', '/scan', { token: at, body: { kind: 'document', type: 'invoice', media_type: 'image/png', data: png } })).status, 403);
    scanner.override = async () => ({ readable: false });
    assert.equal((await call('POST', '/scan', { token: c.token, body: { kind: 'document', type: 'invoice', media_type: 'image/png', data: png } })).status, 422);
  } finally { scanner.override = null; }
});

test('import vendors: same name may exist as a customer; vendors are kept separate', async () => {
  const c = await setup();
  const r = (await call('POST', '/import/vendors', { token: c.token, body: { rows: [{ name: 'Cust' }, { name: 'Supplier One' }] } })).body;
  assert.equal(r.created, 2);
  assert.equal((await call('GET', '/parties?type=vendor', { token: c.token })).body.length, 2);
  assert.equal((await call('GET', '/parties?type=customer', { token: c.token })).body.length, 2, 'customers untouched');
});

test('import items: parses prices like "1,250" and "18%", handles services, rejects bad GST rates and numbers', async () => {
  const c = await setup(); // has "Widget"
  const rows = [
    { name: 'Laptop', sale_price: '₹ 1,25,000', purchase_price: '1,00,000.50', gst_rate: '18%', stock: '5', min_stock: '2', hsn: '8471', unit: 'pcs' },
    { name: 'Installation', type: 'Service', sale_price: '500', stock: '99' },
    { name: 'Widget', sale_price: '1' },                     // duplicate
    { name: 'Odd', gst_rate: '17' },                          // invalid rate
    { name: 'Bad', sale_price: 'abc' },                       // not a number
    { name: 'Neg', sale_price: '-5' },                        // negative
    { name: 'Defaults' },                                     // blank rate -> 18
  ];
  const r = (await call('POST', '/import/items', { token: c.token, body: { rows } })).body;
  assert.equal(r.created, 3); assert.equal(r.skipped, 1); assert.deepEqual(r.errors.map((e) => e.row), [5, 6, 7]);
  const items = (await call('GET', '/items', { token: c.token })).body;
  const laptop = items.find((i) => i.name === 'Laptop'), svc = items.find((i) => i.name === 'Installation'), def = items.find((i) => i.name === 'Defaults');
  assert.equal(laptop.sale_price, 125000); assert.equal(laptop.purchase_price, 100000.5); assert.equal(laptop.gst_rate, 18); assert.equal(laptop.stock, 5); assert.equal(laptop.unit, 'PCS');
  assert.equal(svc.track_stock, 0); assert.equal(svc.stock, 0, 'services carry no stock');
  assert.equal(def.gst_rate, 18); assert.equal(def.unit, 'NOS');
});

test('import: limits, bad input, permissions and tenant separation', async () => {
  const c = await setup(), other = await setup();
  assert.equal((await call('POST', '/import/customers', { token: c.token, body: { rows: [] } })).status, 400);
  assert.equal((await call('POST', '/import/customers', { token: c.token, body: {} })).status, 400);
  assert.equal((await call('POST', '/import/customers', { token: c.token, body: { rows: Array.from({ length: 2001 }, (_, i) => ({ name: 'n' + i })) } })).status, 400);
  assert.equal((await call('POST', '/import/nonsense', { token: c.token, body: { rows: [{ name: 'x' }] } })).status, 404);
  const weird = (await call('POST', '/import/customers', { token: c.token, body: { rows: [null, 5, 'text', { name: 'Ok' }] } })).body;
  assert.equal(weird.created, 1); assert.equal(weird.errorCount, 3);
  // 2000 rows is allowed and fast enough
  const big = (await call('POST', '/import/items', { token: c.token, body: { rows: Array.from({ length: 2000 }, (_, i) => ({ name: 'Bulk ' + i, sale_price: i })) } })).body;
  assert.equal(big.created, 2000);
  // another business can import the same names, and never sees these
  assert.equal((await call('POST', '/import/items', { token: other.token, body: { rows: [{ name: 'Bulk 1' }] } })).body.created, 1);
  assert.equal((await call('GET', '/items?limit=1', { token: other.token })).status, 200);
  // roles: staff can import, accountant cannot
  const mk = async (role) => { const email = `${role}${++n}@t.in`; await call('POST', '/users', { token: c.token, body: { name: role, email, password: 'secret1', role } }); return (await call('POST', '/auth/login', { body: { email, password: 'secret1' } })).body.token; };
  assert.equal((await call('POST', '/import/customers', { token: await mk('staff'), body: { rows: [{ name: 'By staff' }] } })).status, 200);
  assert.equal((await call('POST', '/import/customers', { token: await mk('accountant'), body: { rows: [{ name: 'By acct' }] } })).status, 403);
  assert.equal((await call('POST', '/import/customers', { body: { rows: [{ name: 'anon' }] } })).status, 401);
});

test('activity log: only the owner can delete it, and a note of the clearing stays', async () => {
  const c = await setup();
  await inv(c);
  const admin = await call('POST', '/users', { token: c.token, body: { name: 'Ann Admin', email: `a${Date.now()}@t.in`, password: 'secret123', role: 'admin' } });
  const at = (await call('POST', '/auth/login', { body: { email: admin.body.email, password: 'secret123' } })).body.token;
  assert.equal((await call('DELETE', '/activity', { token: at })).status, 403);
  await new Promise((r) => setTimeout(r, 100));
  const before = (await call('GET', '/activity', { token: c.token })).body.length;
  assert.ok(before > 0);
  const r = await call('DELETE', '/activity', { token: c.token });
  assert.equal(r.status, 200);
  assert.equal(r.body.deleted, before);
  await new Promise((r2) => setTimeout(r2, 100));
  const after = (await call('GET', '/activity', { token: c.token })).body;
  assert.equal(after.length, 1);
  assert.match(after[0].detail, new RegExp(`Cleared ${before} entries`));
  // other businesses' logs are untouched
  const other = await setup();
  await inv(other);
  await call('DELETE', '/activity', { token: c.token });
  await new Promise((r2) => setTimeout(r2, 100));
  assert.ok((await call('GET', '/activity', { token: other.token })).body.length > 0);
});

test('item overview: stock, sold/bought totals and the documents it appears on', async () => {
  const c = await setup();
  await inv(c, 3);
  const res = await call('GET', `/items/${c.item.id}/overview`, { token: c.token });
  assert.equal(res.status, 200);
  assert.equal(res.body.item.id, c.item.id);
  assert.equal(res.body.stats.sold_qty, 3);
  assert.equal(res.body.stats.sold_value, 300);
  assert.equal(res.body.lines.length, 1);
  assert.equal(res.body.lines[0].type, 'invoice');
  assert.equal((await call('GET', '/items/999999/overview', { token: c.token })).status, 404);
  const o = await setup();
  assert.equal((await call('GET', `/items/${c.item.id}/overview`, { token: o.token })).status, 404);
});

test('payment date cannot be in the past', async () => {
  const c = await setup();
  const d = (await inv(c)).body;
  const ist = (days) => new Date(Date.now() + 5.5 * 3600e3 + days * 864e5).toISOString().slice(0, 10);
  const pay = (date) => call('POST', `/documents/${d.id}/payments`, { token: c.token, body: { amount: 10, mode: 'Cash', date } });
  const old = await pay(ist(-1));
  assert.equal(old.status, 400);
  assert.match(old.body.error, /past/i);
  assert.equal((await pay(ist(0))).status, 200);
  assert.equal((await pay(ist(2))).status, 200);
});

test('notifications: overdue and soon-due invoices, low stock; sales users are refused', async () => {
  const c = await setup();
  const ist = (days) => new Date(Date.now() + 5.5 * 3600e3 + days * 864e5).toISOString().slice(0, 10);
  assert.equal((await call('GET', '/notifications', { token: c.token })).body.filter((n) => n.type !== 'low_stock').length, 0);
  const late = (await inv(c, 1, { due_date: ist(-2) })).body;
  const soon = (await inv(c, 1, { due_date: ist(2) })).body;
  await inv(c, 1, { due_date: ist(20) });
  const paid = (await inv(c, 1, { due_date: ist(-5) })).body;
  await call('POST', `/documents/${paid.id}/payments`, { token: c.token, body: { amount: paid.total, mode: 'Cash' } });
  const n = (await call('GET', '/notifications', { token: c.token })).body.filter((x) => x.type === 'invoice_due');
  assert.equal(n.length, 2);
  assert.equal(n[0].link, `/app/d/invoice/${late.id}`);
  assert.equal(n[0].severity, 'bad');
  assert.match(n[0].title, /overdue by 2 days/);
  assert.equal(n[1].link, `/app/d/invoice/${soon.id}`);
  assert.match(n[1].title, /due in 2 days/);
  // a wider window picks up the one 20 days out as well
  assert.equal((await call('GET', '/notifications?days=30', { token: c.token })).body.filter((x) => x.type === 'invoice_due').length, 3);
  const sales = await call('POST', '/users', { token: c.token, body: { name: 'Sal Sales', email: `n${Date.now()}@t.in`, password: 'secret123', role: 'sales' } });
  const st = (await call('POST', '/auth/login', { body: { email: sales.body.email, password: 'secret123' } })).body.token;
  assert.equal((await call('GET', '/notifications', { token: st })).status, 403);
});

test('live stream: teammates changes arrive as events; sales users are refused', async () => {
  const c = await setup();
  const ac = new AbortController();
  const r = await fetch(base + '/notifications/stream', { headers: { authorization: `Bearer ${c.token}` }, signal: ac.signal });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/event-stream/);
  const reader = r.body.getReader(), dec = new TextDecoder();
  let seen = '';
  const pump = (async () => { try { for (;;) { const { value, done } = await reader.read(); if (done) break; seen += dec.decode(value); } } catch { /* aborted */ } })();
  await new Promise((r2) => setTimeout(r2, 100));
  const d = (await inv(c)).body;
  for (let i = 0; i < 30 && !seen.includes('"type":"activity"'); i++) await new Promise((r2) => setTimeout(r2, 50));
  ac.abort(); await pump;
  assert.match(seen, /"type":"activity"/);
  assert.match(seen, new RegExp(d.number.replace(/[/]/g, '\\/')));
  const other = await setup();
  const sales = await call('POST', '/users', { token: other.token, body: { name: 'Sal', email: `st${Date.now()}@t.in`, password: 'secret123', role: 'sales' } });
  const st = (await call('POST', '/auth/login', { body: { email: sales.body.email, password: 'secret123' } })).body.token;
  assert.equal((await fetch(base + '/notifications/stream', { headers: { authorization: `Bearer ${st}` } })).status, 403);
});

test('push: key, subscribe validation, per-device unsubscribe, and the daily digest runs once', async () => {
  const c = await setup();
  const key = await call('GET', '/push/key', { token: c.token });
  assert.equal(key.status, 200);
  assert.ok(key.body.key.length > 60);
  assert.equal((await call('POST', '/push/subscribe', { token: c.token, body: { endpoint: 'http://insecure', keys: {} } })).status, 400);
  const sub = { endpoint: 'https://127.0.0.1:9/push/abc', keys: { p256dh: 'BPk', auth: 'au' } };
  assert.equal((await call('POST', '/push/subscribe', { token: c.token, body: sub })).status, 200);
  assert.equal((await call('POST', '/push/test', { token: (await setup()).token })).status, 400); // another business has no device
  const { db } = await import('../src/db.js');
  const { runDigest } = await import('../src/push.js');
  await inv(c, 1, { due_date: new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10) });
  await runDigest({ now: '2030-01-01', hour: 8 });
  assert.equal((await db.prepare('SELECT last_digest FROM push_subscriptions WHERE endpoint=?').get(sub.endpoint)).last_digest, ''); // too early in the day
  await runDigest({ now: '2030-01-01', hour: 10 });
  assert.equal((await db.prepare('SELECT last_digest FROM push_subscriptions WHERE endpoint=?').get(sub.endpoint)).last_digest, '2030-01-01');
  assert.equal((await call('POST', '/push/unsubscribe', { token: c.token, body: { endpoint: sub.endpoint } })).status, 200);
  assert.equal((await db.prepare('SELECT COUNT(*) c FROM push_subscriptions WHERE endpoint=?').get(sub.endpoint)).c, 0);
  // an accountant may turn alerts on for their own device
  const acc = await call('POST', '/users', { token: c.token, body: { name: 'Acc', email: `ac${Date.now()}@t.in`, password: 'secret123', role: 'accountant' } });
  const at = (await call('POST', '/auth/login', { body: { email: acc.body.email, password: 'secret123' } })).body.token;
  assert.equal((await call('POST', '/push/subscribe', { token: at, body: sub })).status, 200);
});

test('company stamp: saved, validated, kept by older saves, and included on shared documents', async () => {
  const c = await setup();
  const co = (await call('GET', '/me', { token: c.token })).body.company;
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal((await call('PUT', '/company', { token: c.token, body: { ...co, stamp: 'javascript:alert(1)' } })).status, 400);
  assert.equal((await call('PUT', '/company', { token: c.token, body: { ...co, stamp: 'data:image/png;base64,' + 'A'.repeat(700000) } })).status, 400);
  assert.equal((await call('PUT', '/company', { token: c.token, body: { ...co, stamp: png } })).body.stamp, png);
  // saving other details without sending a stamp leaves it alone
  const { stamp: _s, ...noStamp } = co;
  await call('PUT', '/company', { token: c.token, body: { ...noStamp, name: 'Renamed Co' } });
  assert.equal((await call('GET', '/me', { token: c.token })).body.company.stamp, png);
  const d = (await inv(c)).body;
  const share = (await call('POST', `/documents/${d.id}/share`, { token: c.token })).body;
  const pub = await call('GET', `/public/${share.token || String(share.url || '').split('/').pop()}`);
  assert.equal(pub.body.company.stamp, png);
  assert.equal((await call('PUT', '/company', { token: c.token, body: { ...co, stamp: '' } })).body.stamp, '');
});

test('accounting books: stock ledger, inventory, P&L, cash book, journals, outstanding, low stock and permissions', async () => {
  const c = await setup(); // Widget: stock 10, cost 60
  const vendor = (await call('POST', '/parties', { token: c.token, body: { type: 'vendor', name: 'Supplier', state: 'Karnataka' } })).body;
  await call('POST', '/documents', { token: c.token, body: { type: 'purchase_bill', party_id: vendor.id, items: [{ item_id: c.item.id, name: 'Widget', qty: 5, rate: 60, gst_rate: 18 }] } }); // stock 15
  const d = (await inv(c, 4)).body; // taxable 400, total 472, stock 11
  await call('POST', `/documents/${d.id}/payments`, { token: c.token, body: { amount: 100, mode: 'Cash' } });
  await call('POST', '/expenses', { token: c.token, body: { amount: 50, mode: 'Cash', category: 'Tea' } });
  await call('POST', '/items', { token: c.token, body: { name: 'Scarce', purchase_price: 10, stock: 1, min_stock: 5 } });
  const q = '?from=2000-01-01&to=2099-12-31';
  const led = (await call('GET', `/accounting/stock-ledger${q}&item_id=${c.item.id}`, { token: c.token })).body;
  assert.equal(led.item.opening, 10); assert.equal(led.item.closing, 11);
  assert.deepEqual(led.rows.map((r) => [r.in_qty, r.out_qty, r.balance]), [[5, 0, 15], [0, 4, 11]]);
  const inventory = (await call('GET', `/accounting/inventory${q}`, { token: c.token })).body;
  const w = inventory.rows.find((r) => r.id === c.item.id);
  assert.equal(w.closing_value, 660); assert.equal(w.opening_value, 600);
  const pl = (await call('GET', `/accounting/profit-loss${q}`, { token: c.token })).body;
  assert.equal(pl.netSales, 400); assert.equal(pl.netPurchases, 300);
  assert.equal(pl.cogs, 240); assert.equal(pl.grossProfit, 160); // opening 600 + purchases 300 − closing 660 (the other item's 10 nets out)
  assert.equal(pl.totalExpenses, 50);
  assert.equal(pl.netProfit, Math.round((pl.grossProfit - 50) * 100) / 100);
  const cash = (await call('GET', `/accounting/cash-book${q}`, { token: c.token })).body;
  assert.equal(cash.receipts, 100); assert.equal(cash.payments, 50); assert.equal(cash.closing, 50);
  assert.equal(cash.petty[0].category, 'Tea');
  const sj = (await call('GET', `/accounting/journal${q}&side=sales`, { token: c.token })).body;
  assert.equal(sj.totals.total, 472);
  const pj = (await call('GET', `/accounting/journal${q}&side=purchase`, { token: c.token })).body;
  assert.equal(pj.rows.length, 1);
  const out = (await call('GET', '/accounting/party-outstanding', { token: c.token })).body;
  assert.equal(out.rows[0].party_name, 'Cust'); assert.equal(out.rows[0].balance, 372); assert.equal(out.total, 372);
  const open = (await call('GET', '/accounting/open-documents?side=purchase', { token: c.token })).body;
  assert.equal(open.rows.length, 1);
  const amt = (await call('GET', `/accounting/amount-ledger${q}`, { token: c.token })).body.summary.find((s) => s.name === 'Widget');
  assert.equal(amt.sold_amount, 400); assert.equal(amt.bought_amount, 300);
  const low = (await call('GET', '/accounting/low-stock', { token: c.token })).body;
  assert.deepEqual(low.map((x) => x.name), ['Scarce']); assert.equal(low[0].shortfall, 4);
  assert.equal((await call('GET', '/accounting/profit-loss?from=bad&to=2099-01-01', { token: c.token })).status, 400);
  const staff = await call('POST', '/users', { token: c.token, body: { name: 'S', email: `acc${Date.now()}@t.in`, password: 'secret123', role: 'staff' } });
  const st = (await call('POST', '/auth/login', { body: { email: staff.body.email, password: 'secret123' } })).body.token;
  assert.equal((await call('GET', '/accounting/profit-loss', { token: st })).status, 403);
  const acc = await call('POST', '/users', { token: c.token, body: { name: 'A', email: `acct${Date.now()}@t.in`, password: 'secret123', role: 'accountant' } });
  const at = (await call('POST', '/auth/login', { body: { email: acc.body.email, password: 'secret123' } })).body.token;
  assert.equal((await call('GET', `/accounting/profit-loss${q}`, { token: at })).status, 200);
});

test('plans: Free is limited, Business and Pro unlock features, super admin can change a plan', async () => {
  const f = await signup('Free Co', 'free');
  const me = (await call('GET', '/me', { token: f.token })).body;
  assert.equal(me.plan.key, 'free');
  assert.equal(me.plan.limits.docsPerMonth, 20);
  assert.equal(me.plan.features.accounting.ok, false);
  assert.equal(me.plan.features.accounting.need, 'business');
  // locked features answer 402
  for (const [m, path] of [['GET', '/accounting/low-stock'], ['GET', '/reports/gst?from=2026-01-01&to=2026-12-31'], ['GET', '/reports/stock'], ['GET', '/recurring'], ['GET', '/export/backup'], ['GET', '/activity'], ['GET', '/documents?type=purchase_bill']]) {
    const r = await call(m, path, { token: f.token });
    assert.equal(r.status, 402, path);
    assert.equal(r.body.upgrade, true);
  }
  // basic things still work
  assert.equal((await call('GET', '/reports/dashboard', { token: f.token })).status, 200);
  assert.equal((await call('GET', '/documents?type=invoice', { token: f.token })).status, 200);
  const party = (await call('POST', '/parties', { token: f.token, body: { type: 'customer', name: 'C', state: 'Karnataka' } })).body;
  const mk = (type = 'invoice') => call('POST', '/documents', { token: f.token, body: { type, party_id: party.id, items: [{ name: 'X', qty: 1, rate: 10, gst_rate: 0 }] } });
  assert.equal((await mk('purchase_bill')).status, 402);
  // 20 documents a month, then blocked
  for (let i = 0; i < 20; i++) assert.equal((await mk()).status, 200);
  const over = await mk();
  assert.equal(over.status, 402);
  assert.match(over.body.error, /20 documents/);
  assert.equal((await call('GET', '/me', { token: f.token })).body.plan.usage.docs, 20);
  // one user only
  assert.equal((await call('POST', '/users', { token: f.token, body: { name: 'T', email: 'team1@t.in', password: 'secret1', role: 'staff' } })).status, 402);

  // the platform admin moves the business to Business
  const boss = (await call('POST', '/auth/login', { body: { email: 'boss@platform.in', password: 'bossPass123' } })).body.token;
  const id = (await call('GET', '/admin/businesses', { token: boss })).body.find((b) => b.email === f.email).id;
  assert.equal((await call('POST', `/admin/businesses/${id}/plan`, { token: boss, body: { plan: 'gold' } })).status, 400);
  assert.equal((await call('POST', `/admin/businesses/${id}/plan`, { token: f.token, body: { plan: 'pro' } })).status, 403);
  assert.equal((await call('POST', `/admin/businesses/${id}/plan`, { token: boss, body: { plan: 'business' } })).status, 200);
  assert.equal((await call('GET', '/accounting/low-stock', { token: f.token })).status, 200);
  assert.equal((await mk()).status, 200); // unlimited now
  assert.equal((await mk('purchase_bill')).status, 200);
  assert.equal((await call('GET', '/export/backup', { token: f.token })).status, 402); // Pro only
  assert.equal((await call('POST', '/users', { token: f.token, body: { name: 'T', email: 'team2@t.in', password: 'secret1', role: 'staff' } })).status, 200);
  assert.equal((await call('POST', '/users', { token: f.token, body: { name: 'T', email: 'team3@t.in', password: 'secret1', role: 'staff' } })).status, 402); // Business: 2 users

  // a plan with an end date in the past falls back to Free
  assert.equal((await call('POST', `/admin/businesses/${id}/plan`, { token: boss, body: { plan: 'pro', until: '2020-01-01' } })).status, 200);
  const lapsed = (await call('GET', '/me', { token: f.token })).body.plan;
  assert.equal(lapsed.key, 'free');
  assert.equal(lapsed.expired, true);
});

test('billing: paying for a plan (Razorpay) activates it for a year, once', async () => {
  const f = await signup('Pay Co', 'free');
  const b = (await call('GET', '/billing', { token: f.token })).body;
  assert.equal(b.enabled, true);
  assert.equal(b.prices.business, 2999);
  assert.equal((await call('POST', '/billing/order', { token: f.token, body: { plan: 'free' } })).status, 400);
  const o = (await call('POST', '/billing/order', { token: f.token, body: { plan: 'business' } })).body;
  assert.equal(o.amount, 299900);
  assert.equal(o.key_id, 'rzp_test_key');
  // a forged signature is refused and nothing changes
  const bad = await call('POST', '/billing/verify', { token: f.token, body: { razorpay_order_id: o.order_id, razorpay_payment_id: 'pay_1', razorpay_signature: 'x'.repeat(64) } });
  assert.equal(bad.status, 400);
  assert.equal((await call('GET', '/me', { token: f.token })).body.plan.key, 'free');
  // someone else cannot complete this order
  const other = await signup('Other', 'free');
  const sig = sign(`${o.order_id}|pay_1`, 'rzp_secret');
  assert.equal((await call('POST', '/billing/verify', { token: other.token, body: { razorpay_order_id: o.order_id, razorpay_payment_id: 'pay_1', razorpay_signature: sig } })).status, 404);
  // the real payment
  const ok = await call('POST', '/billing/verify', { token: f.token, body: { razorpay_order_id: o.order_id, razorpay_payment_id: 'pay_1', razorpay_signature: sig } });
  assert.equal(ok.status, 200);
  const plan = (await call('GET', '/me', { token: f.token })).body.plan;
  assert.equal(plan.key, 'business');
  assert.match(plan.until, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal((await call('GET', '/accounting/low-stock', { token: f.token })).status, 200);
  // repeating it (or the webhook for the same payment) does not add a second year
  await call('POST', '/billing/verify', { token: f.token, body: { razorpay_order_id: o.order_id, razorpay_payment_id: 'pay_1', razorpay_signature: sig } });
  const hook = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', order_id: o.order_id } } } });
  assert.equal((await call('POST', '/billing/webhook', { raw: hook })).status, 400); // unsigned
  const wh = await realFetch(base + '/billing/webhook', { method: 'POST', headers: { 'x-razorpay-signature': sign(hook, 'whsec') }, body: hook });
  assert.equal(wh.status, 200);
  assert.equal((await call('GET', '/me', { token: f.token })).body.plan.until, plan.until);
  assert.equal((await call('GET', '/billing', { token: f.token })).body.orders.length, 1);
  // Pro can be bought on top; Business can then no longer be bought
  const o2 = (await call('POST', '/billing/order', { token: f.token, body: { plan: 'pro' } })).body;
  // the webhook alone can complete a payment when the browser never returned
  const hook2 = JSON.stringify({ event: 'order.paid', payload: { payment: { entity: { id: 'pay_2', order_id: o2.order_id } } } });
  await realFetch(base + '/billing/webhook', { method: 'POST', headers: { 'x-razorpay-signature': sign(hook2, 'whsec') }, body: hook2 });
  assert.equal((await call('GET', '/me', { token: f.token })).body.plan.key, 'pro');
  assert.equal((await call('POST', '/billing/order', { token: f.token, body: { plan: 'business' } })).status, 400);
  // team members cannot pay
  const t = await call('POST', '/users', { token: f.token, body: { name: 'T', email: 'billteam@t.in', password: 'secret1', role: 'admin' } });
  assert.equal(t.status, 200);
  const tt = (await call('POST', '/auth/login', { body: { email: 'billteam@t.in', password: 'secret1' } })).body.token;
  assert.equal((await call('GET', '/billing', { token: tt })).status, 403);
});

test('password reset by email: link works once, expires with a new password, never reveals accounts', async () => {
  const { outbox } = await import('../src/mail.js');
  const { email } = await signup('Reset Co');
  // unknown email gets the same answer and no mail
  const before = outbox.length;
  assert.equal((await call('POST', '/auth/forgot', { body: { email: 'nobody@nowhere.in' } })).status, 200);
  assert.equal(outbox.length, before);
  assert.equal((await call('POST', '/auth/forgot', { body: { email } })).status, 200);
  const mail = outbox.at(-1); assert.equal(mail.to, email);
  const token = decodeURIComponent(mail.text.match(/token=([^\s]+)/)[1]);
  assert.equal((await call('POST', '/auth/reset', { body: { token, password: '123' } })).status, 400); // too short
  assert.equal((await call('POST', '/auth/reset', { body: { token: 'junk', password: 'newpass99' } })).status, 400);
  assert.equal((await call('POST', '/auth/reset', { body: { token, password: 'newpass99' } })).status, 200);
  assert.equal((await call('POST', '/auth/login', { body: { email, password: 'newpass99' } })).status, 200);
  assert.equal((await call('POST', '/auth/reset', { body: { token, password: 'again12345' } })).status, 400); // single use
  // rate limit: 3 requests per 15 minutes
  for (let i = 0; i < 2; i++) await call('POST', '/auth/forgot', { body: { email } });
  assert.equal((await call('POST', '/auth/forgot', { body: { email } })).status, 429);
});

test('plan expiry emails: sent once when 7 days remain, once after it ends, fresh after renewal', async () => {
  const { outbox } = await import('../src/mail.js');
  const { runPlanReminders } = await import('../src/app.js');
  const { email } = await signup('Expiry Co', 'business');
  const today = '2030-01-10';
  const mine = () => outbox.filter((m) => m.to === email);
  await db.prepare('UPDATE users SET plan_until=? WHERE email=?').run('2030-02-01', email);
  await runPlanReminders(today); assert.equal(mine().length, 0); // far away
  await db.prepare('UPDATE users SET plan_until=? WHERE email=?').run('2030-01-15', email);
  await runPlanReminders(today); await runPlanReminders(today);
  assert.equal(mine().length, 1); assert.match(mine()[0].subject, /ends in 5 days/);
  await runPlanReminders('2030-01-16'); await runPlanReminders('2030-01-17');
  assert.equal(mine().length, 2); assert.match(mine()[1].subject, /has ended/);
  await db.prepare('UPDATE users SET plan_until=? WHERE email=?').run('2031-01-15', email); // renewed
  await runPlanReminders('2031-01-12'); assert.equal(mine().length, 3);
});

test('error reporting: sends only error details, never request data, and is off without a DSN', async () => {
  const { sent } = await import('../src/monitor.js');
  const n0 = sent.length;
  assert.equal((await call('POST', '/client-error', { body: { message: 'boom' } })).status, 200);
  assert.equal(sent.length, n0); // no DSN: nothing is sent
  process.env.SENTRY_DSN = 'https://abc123@o1.ingest.sentry.io/42';
  try {
    assert.equal((await call('POST', '/client-error', { body: { message: 'x is not a function', stack: 'at a (app.js:1:1)', page: '/app/items', where: 'render' } })).status, 200);
    assert.equal(sent.length, n0 + 1);
    const ev = sent.at(-1);
    assert.equal(ev.exception.values[0].value, 'x is not a function'); assert.equal(ev.tags.source, 'browser'); assert.equal(ev.request.url, '/app/items');
  } finally { delete process.env.SENTRY_DSN; }
});

test('email a document: sends the share link to the customer, validates the address, limits per day, sales people can use it', async () => {
  const { outbox } = await import('../src/mail.js');
  const ctx = await setup(); const token = ctx.token;
  const me = (await call('GET', '/me', { token })).body;
  await call('PUT', '/company', { token, body: { ...me.company, name: 'Mail Co', email: 'books@mailco.in', state: 'Karnataka', gstin: '29ABCDE1234F1Z5', gst_scheme: 'gst' } });
  const doc = (await inv(ctx)).body;
  assert.equal((await call('POST', `/documents/${doc.id}/email`, { token, body: { to: 'not-an-email' } })).status, 400);
  assert.equal((await call('POST', `/documents/${doc.id}/email`, { token, body: { to: 'kiran@cust.in', note: 'Thanks for your order' } })).status, 200);
  const m = outbox.at(-1);
  assert.equal(m.to, 'kiran@cust.in'); assert.equal(m.replyTo, 'books@mailco.in'); assert.match(m.fromName, /Mail Co via TrackBill/);
  assert.match(m.text, /\/share\/[0-9a-f]{32}/); assert.match(m.text, /Thanks for your order/); assert.match(m.subject, /Mail Co/);
  assert.equal((await call('POST', `/documents/999999/email`, { token, body: { to: 'a@b.in' } })).status, 404);
  const other = await signup('Other Co'); // cannot email someone else's document
  assert.equal((await call('POST', `/documents/${doc.id}/email`, { token: other.token, body: { to: 'a@b.in' } })).status, 404);
  for (let i = 0; i < 29; i++) await call('POST', `/documents/${doc.id}/email`, { token, body: { to: 'kiran@cust.in' } });
  assert.equal((await call('POST', `/documents/${doc.id}/email`, { token, body: { to: 'kiran@cust.in' } })).status, 429);
});

test('AI assistant: turns a typed request into a quotation draft, matches saved customers and items, validates the model output', async () => {
  const { assistant } = await import('../src/assistant.js');
  const ctx = await setup(); const token = ctx.token;
  assert.equal((await call('POST', '/ai/document', { token, body: { type: 'quotation', prompt: 'quote for Cust' } })).status, 503); // not set up
  let seen;
  assistant.override = async (prompt, draft) => { seen = { prompt, draft }; return { reply: 'Added.', party_name: 'cust', notes: '', items: [
    { name: 'Chair', qty: 10, rate: 500, gst_rate: 18, unit: 'weird' }, { name: 'Widget', qty: 3, rate: null, gst_rate: null }, { name: '', qty: 1 }, { name: 'Bad', qty: -4, rate: 'abc', gst_rate: 17 }] }; };
  try {
    assert.equal((await call('GET', '/ai/status', { token })).body.enabled, true);
    const r = await call('POST', '/ai/document', { token, body: { type: 'quotation', prompt: 'generate quotation for cust', draft: { party_name: '', items: [] } } });
    assert.equal(r.status, 200);
    assert.equal(r.body.party_id, ctx.cust.id); // matched case-insensitively
    assert.equal(r.body.items.length, 3); // the nameless line is dropped
    const [chair, widget, bad] = r.body.items;
    assert.deepEqual([chair.qty, chair.rate, chair.gst_rate, chair.unit], [10, 500, 18, 'NOS']); // unknown unit -> NOS
    assert.equal(widget.item_id, ctx.item.id); // saved item matched: its price and GST are used
    assert.equal(widget.rate, ctx.item.sale_price); assert.equal(widget.gst_rate, ctx.item.gst_rate);
    assert.deepEqual([bad.qty, bad.rate, bad.gst_rate], [1, 0, 18]); // junk values replaced with safe defaults
    assert.ok(r.body.warnings.some((w) => /No price given for "Bad"/.test(w)));
    assert.equal(seen.prompt, 'generate quotation for cust');
    assert.equal((await call('POST', '/ai/document', { token, body: { type: 'invoice', prompt: 'something long enough' } })).status, 400); // quotations only
    assert.equal((await call('POST', '/ai/document', { token, body: { type: 'quotation', prompt: 'x' } })).status, 400);
    assert.equal((await call('POST', '/ai/document', { token: 'bad', body: { type: 'quotation', prompt: 'quote for cust' } })).status, 401);
  } finally { assistant.override = null; }
});

test('AI assistant: calls Gemini with the key, a JSON schema and only the prompt and draft', async () => {
  const { draftFromPrompt } = await import('../src/assistant.js');
  process.env.GEMINI_API_KEY = 'test-key';
  const prev = globalThis.fetch; let req;
  globalThis.fetch = async (url, opts) => { req = { url: String(url), opts }; return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: 'ok', party_name: 'Rahul', items: [{ name: 'Chair', qty: 10, rate: 500, gst_rate: 18 }] }) }] } }] }), { status: 200, headers: { 'content-type': 'application/json' } }); };
  try {
    const d = await draftFromPrompt('10 chairs at 500', { party_name: '', items: [] }, { label: 'Quotation', company: 'Acme' });
    assert.equal(d.party_name, 'Rahul'); assert.equal(d.items[0].rate, 500);
    assert.match(req.url, /generativelanguage\.googleapis\.com\/v1beta\/models\/.+:generateContent$/);
    assert.equal(req.opts.headers['x-goog-api-key'], 'test-key');
    const body = JSON.parse(req.opts.body);
    assert.equal(body.generationConfig.responseMimeType, 'application/json');
    assert.match(body.contents[0].parts[0].text, /10 chairs at 500/);
  } finally { globalThis.fetch = prev; delete process.env.GEMINI_API_KEY; }
});

test('AI assistant: falls back to another model when one is retired, and reports what Google said on other errors', async () => {
  const { draftFromPrompt } = await import('../src/assistant.js');
  process.env.GEMINI_API_KEY = 'test-key';
  const prev = globalThis.fetch; const tried = [];
  const ok = JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: 'ok', party_name: '', items: [] }) }] } }] });
  globalThis.fetch = async (url) => { tried.push(String(url).match(/models\/([^:]+):/)[1]); return tried.length < 2 ? new Response('{}', { status: 404 }) : new Response(ok, { status: 200, headers: { 'content-type': 'application/json' } }); };
  try {
    assert.equal((await draftFromPrompt('quote something', {}, {})).reply, 'ok');
    assert.deepEqual(tried, ['gemini-2.5-flash', 'gemini-flash-latest']);
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'API key not valid. Please pass a valid API key.' } }), { status: 400 });
    await assert.rejects(() => draftFromPrompt('quote something', {}, {}), (e) => e.status === 502 && /Google said 400: API key not valid/.test(e.message));
  } finally { globalThis.fetch = prev; delete process.env.GEMINI_API_KEY; }
});

test('AI assistant: uses Groq when Gemini refuses (or is not set up)', async () => {
  const { draftFromPrompt } = await import('../src/assistant.js');
  process.env.GEMINI_API_KEY = 'g'; process.env.GROQ_API_KEY = 'q';
  const prev = globalThis.fetch; const hosts = [];
  const answer = { reply: 'from groq', party_name: 'Rahul', items: [{ name: 'Chair', qty: 10, rate: 500, gst_rate: 18 }] };
  globalThis.fetch = async (url, opts) => {
    const u = new URL(String(url)); hosts.push(u.host);
    if (u.host === 'generativelanguage.googleapis.com') return new Response(JSON.stringify({ error: { message: 'free tier not available' } }), { status: 403 });
    assert.equal(opts.headers.authorization, 'Bearer q'); assert.equal(JSON.parse(opts.body).response_format.type, 'json_object');
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const d = await draftFromPrompt('10 chairs at 500', {}, {});
    assert.equal(d.reply, 'from groq'); assert.equal(d.items[0].rate, 500);
    assert.deepEqual(hosts, ['generativelanguage.googleapis.com', 'api.groq.com']);
    delete process.env.GEMINI_API_KEY; hosts.length = 0;
    assert.equal((await draftFromPrompt('10 chairs at 500', {}, {})).party_name, 'Rahul'); assert.deepEqual(hosts, ['api.groq.com']);
  } finally { globalThis.fetch = prev; delete process.env.GEMINI_API_KEY; delete process.env.GROQ_API_KEY; }
});

test('AI assistant: moves on to the next free service when one fails (Groq, then Mistral, then OpenRouter)', async () => {
  const { draftFromPrompt } = await import('../src/assistant.js');
  process.env.GROQ_API_KEY = 'q'; process.env.MISTRAL_API_KEY = 'm'; process.env.OPENROUTER_API_KEY = 'o';
  const prev = globalThis.fetch; const hosts = [];
  globalThis.fetch = async (url, opts) => {
    const h = new URL(String(url)).host; hosts.push(h);
    if (h !== 'openrouter.ai') return new Response(JSON.stringify({ error: { message: 'nope' } }), { status: 401 });
    assert.equal(opts.headers.authorization, 'Bearer o');
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ reply: 'via openrouter', party_name: '', items: [] }) } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    assert.equal((await draftFromPrompt('quote something', {}, {})).reply, 'via openrouter');
    assert.deepEqual(hosts, ['api.groq.com', 'api.mistral.ai', 'openrouter.ai']);
    delete process.env.OPENROUTER_API_KEY; delete process.env.MISTRAL_API_KEY;
    await assert.rejects(() => draftFromPrompt('quote something', {}, {}), (e) => /Groq said 401: nope/.test(e.message));
    process.env.MISTRAL_API_KEY = 'm';
    await assert.rejects(() => draftFromPrompt('quote something', {}, {}), (e) => /Groq said 401: nope · Mistral said 401: nope/.test(e.message)); // every reason is shown
  } finally { globalThis.fetch = prev; for (const k of ['GROQ_API_KEY', 'MISTRAL_API_KEY', 'OPENROUTER_API_KEY']) delete process.env[k]; }
});

test('AI assistant: OpenRouter default is the free router, and a retired free model is replaced by one that is free today', async () => {
  const { draftFromPrompt } = await import('../src/assistant.js');
  process.env.OPENROUTER_API_KEY = 'o'; process.env.OPENROUTER_MODEL = 'gone/model:free';
  const prev = globalThis.fetch; const models = [];
  const ok = JSON.stringify({ choices: [{ message: { content: JSON.stringify({ reply: 'ok', party_name: '', items: [] }) } }] });
  globalThis.fetch = async (url, opts) => {
    if (String(url).endsWith('/models')) return new Response(JSON.stringify({ data: [
      { id: 'paid/model', pricing: { prompt: '0.1', completion: '0.1' }, supported_parameters: ['response_format'] },
      { id: 'vendor/plain:free', pricing: { prompt: '0', completion: '0' }, supported_parameters: [] },
      { id: 'vendor/good:free', pricing: { prompt: '0', completion: '0' }, supported_parameters: ['response_format', 'structured_outputs'] }] }), { status: 200 });
    const m = JSON.parse(opts.body).model; models.push(m);
    return m === 'vendor/good:free' ? new Response(ok, { status: 200, headers: { 'content-type': 'application/json' } }) : new Response('{}', { status: 404 });
  };
  try {
    assert.equal((await draftFromPrompt('quote something', {}, {})).reply, 'ok');
    assert.deepEqual(models, ['gone/model:free', 'vendor/good:free']);
    delete process.env.OPENROUTER_MODEL; models.length = 0;
    await draftFromPrompt('quote something', {}, {}).catch(() => {});
    assert.equal(models[0], 'openrouter/free');
  } finally { globalThis.fetch = prev; delete process.env.OPENROUTER_API_KEY; delete process.env.OPENROUTER_MODEL; }
});

test('AI assistant: accepts JSON wrapped in a code fence from chat models', async () => {
  const { draftFromPrompt } = await import('../src/assistant.js');
  process.env.GROQ_API_KEY = 'q'; const prev = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: 'Sure!\n```json\n{"reply":"fenced","party_name":"A","items":[]}\n```' } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  try { assert.equal((await draftFromPrompt('quote something', {}, {})).reply, 'fenced'); } finally { globalThis.fetch = prev; delete process.env.GROQ_API_KEY; }
});

test('AI assistant: warns when the business does not charge GST and flags a customer who is not saved yet', async () => {
  const { assistant } = await import('../src/assistant.js');
  const ctx = await setup('Karnataka', 'nongst'); const token = ctx.token;
  assistant.override = async () => ({ reply: 'ok', party_name: 'Rahul', notes: '', items: [{ name: 'Bottle', qty: 100, rate: 100, gst_rate: 18 }] });
  try {
    const r = (await call('POST', '/ai/document', { token, body: { type: 'quotation', prompt: 'for rahul 100 bottles at 100 and 18% gst' } })).body;
    assert.equal(r.taxed, false); assert.equal(r.party_id, null); assert.equal(r.party_name, 'Rahul');
    assert.ok(r.warnings.some((w) => /Non-GST/.test(w) && /GST is not added/.test(w)));
    assert.equal(r.items[0].gst_rate, 18); assert.match(r.reply, /no GST is added/); // the chat must not claim GST was charged
    const g = await setup('Karnataka', 'gst');
    const r2 = (await call('POST', '/ai/document', { token: g.token, body: { type: 'quotation', prompt: 'for rahul 100 bottles at 100 and 18% gst' } })).body;
    assert.equal(r2.taxed, true); assert.ok(!r2.warnings.some((w) => /Non-GST/.test(w)));
  } finally { assistant.override = null; }
});

test('subscription history: sign-up, admin change, payment, expiry and suspension are recorded for the super admin', async () => {
  const { runPlanReminders } = await import('../src/app.js');
  const boss = (await call('POST', '/auth/login', { body: { email: 'boss@platform.in', password: 'bossPass123' } })).body.token;
  const { token, email } = await signup('History Co', 'free');
  const uid = (await db.prepare('SELECT id FROM users WHERE email=?').get(email)).id;
  assert.equal((await call('GET', '/admin/plan-events', { token })).status, 403); // owners cannot read it
  await call('POST', `/admin/businesses/${uid}/plan`, { token: boss, body: { plan: 'business', until: '2031-03-01' } });
  await call('POST', `/admin/businesses/${uid}/suspend`, { token: boss, body: { suspended: true } });
  await call('POST', `/admin/businesses/${uid}/suspend`, { token: boss, body: { suspended: false } });
  await db.prepare('UPDATE users SET plan_until=? WHERE id=?').run('2020-01-01', uid);
  await runPlanReminders('2030-01-01'); await runPlanReminders('2030-01-02'); // expiry is logged once
  const ev = (await call('GET', `/admin/plan-events?user=${uid}`, { token: boss })).body;
  assert.deepEqual(ev.map((e) => e.kind).reverse(), ['joined', 'admin_change', 'suspended', 'reactivated', 'expired']);
  const ch = ev.find((e) => e.kind === 'admin_change'); assert.deepEqual([ch.from_plan, ch.to_plan, ch.until, ch.actor], ['free', 'business', '2031-03-01', 'admin']);
  assert.equal((await call('GET', `/admin/plan-events?kind=expired&user=${uid}`, { token: boss })).body.length, 1);
  // a payment shows up as paid with its amount
  await db.prepare("INSERT INTO plan_orders(user_id,plan,amount,order_id) VALUES(?,?,?,?)").run(uid, 'pro', 5999, 'order_HIST');
  const raw = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_H1', order_id: 'order_HIST' } } } });
  assert.equal((await fetch(base + '/billing/webhook', { method: 'POST', headers: { 'x-razorpay-signature': sign(raw, 'whsec') }, body: raw })).status, 200);
  const paid = (await call('GET', `/admin/plan-events?kind=paid&user=${uid}`, { token: boss })).body;
  assert.equal(paid.length, 1); assert.deepEqual([paid[0].to_plan, paid[0].amount, paid[0].actor, paid[0].note], ['pro', 5999, 'owner', 'pay_H1']);
});
