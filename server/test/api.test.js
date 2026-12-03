import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_FILE = ':memory:';
process.env.SUPERADMIN_EMAIL = 'Boss@Platform.IN';
process.env.SUPERADMIN_PASSWORD = 'bossPass123';
const { default: app } = await import('../src/app.js');

let server, base;
before(() => new Promise((res) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}/api`; res(); }); }));
after(() => new Promise((res) => server.close(res)));

const call = async (method, path, { token, body, raw } = {}) => {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
};
let n = 0;
async function signup(company = 'Acme') {
  const email = `u${++n}@test.in`;
  const r = await call('POST', '/auth/register', { body: { name: 'U' + n, email, password: 'secret1', company } });
  assert.equal(r.status, 200);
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
