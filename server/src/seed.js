// Creates a demo account (set SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD to the API's values to put it on the Pro plan): demo@trackbill.in / demo123, plus a sales login: sales@trackbill.in / sales123 (API must be running: npm run server)
const BASE = process.env.API || 'http://localhost:4000/api';
const call = async (m, p, b, t) => {
  const r = await fetch(BASE + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined });
  const j = await r.json(); if (!r.ok) throw new Error(`${p}: ${j.error}`); return j;
};
const reg = await call('POST', '/auth/register', { name: 'Demo Owner', email: 'demo@trackbill.in', password: 'demo123', company: 'Demo Traders' }).catch(() => call('POST', '/auth/login', { email: 'demo@trackbill.in', password: 'demo123' }));
const t = reg.token;
// New accounts are on the Free plan, which has no purchases. If super admin details are given, put the demo business on Pro first.
if (process.env.SUPERADMIN_EMAIL && process.env.SUPERADMIN_PASSWORD) {
  const boss = (await call('POST', '/auth/login', { email: process.env.SUPERADMIN_EMAIL, password: process.env.SUPERADMIN_PASSWORD })).token;
  const biz = (await call('GET', '/admin/businesses?q=demo@trackbill.in', null, boss)).find((b) => b.email === 'demo@trackbill.in');
  await call('POST', `/admin/businesses/${biz.id}/plan`, { plan: 'pro' }, boss);
}
await call('POST', '/users', { name: 'Demo Sales', email: 'sales@trackbill.in', password: 'sales123', role: 'sales' }, t).catch(() => {});
await call('PUT', '/company', { name: 'Demo Traders', gstin: '29ABCDE1234F1Z5', address: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001', phone: '9876543210', email: 'hello@demotraders.in', bank_details: 'HDFC Bank\nA/C 50100012345678\nIFSC HDFC0001234', terms: 'Payment due within 15 days.' }, t);
const cust = [];
for (const c of [{ name: 'Ajay Sales', state: 'Kerala', gstin: '32AAAAA0000A1Z5' }, { name: 'Metro Stores', state: 'Karnataka', gstin: '29BBBBB1111B1Z6' }, { name: 'Walk-in Cash', state: 'Karnataka' }]) cust.push(await call('POST', '/parties', { ...c, type: 'customer' }, t));
const vend = await call('POST', '/parties', { type: 'vendor', name: 'Prime Distributors', state: 'Karnataka', gstin: '29CCCCC2222C1Z7' }, t);
const items = [];
for (const i of [{ name: 'Wireless Mouse', hsn: '8471', sale_price: 650, purchase_price: 420, gst_rate: 18, stock: 5, min_stock: 10 }, { name: 'USB Keyboard', hsn: '8471', sale_price: 899, purchase_price: 600, gst_rate: 18, stock: 40, min_stock: 8 }, { name: 'Notebook A4', hsn: '4820', sale_price: 60, purchase_price: 38, gst_rate: 12, stock: 200, min_stock: 50 }, { name: 'Installation service', hsn: '9987', sale_price: 1500, gst_rate: 18, track_stock: false }]) items.push(await call('POST', '/items', i, t));
const line = (it, qty) => ({ item_id: it.id, name: it.name, hsn: it.hsn, unit: it.unit, qty, rate: it.sale_price, gst_rate: it.gst_rate });
const pb = await call('POST', '/documents', { type: 'purchase_bill', party_id: vend.id, due_date: '2026-12-31', items: [{ ...line(items[0], 30), rate: 420 }] }, t);
await call('POST', `/documents/${pb.id}/payments`, { amount: 5000, mode: 'UPI' }, t);
const inv1 = await call('POST', '/documents', { type: 'invoice', party_id: cust[0].id, due_date: '2026-12-20', items: [line(items[1], 12), line(items[3], 1)] }, t);
await call('POST', `/documents/${inv1.id}/payments`, { amount: 5000, mode: 'Bank Transfer' }, t);
await call('POST', '/documents', { type: 'invoice', party_id: cust[1].id, due_date: '2026-11-01', items: [line(items[0], 20), line(items[2], 100)] }, t);
await call('POST', '/documents', { type: 'quotation', party_id: cust[1].id, items: [line(items[1], 50)] }, t);
console.log('Seeded. Login: demo@trackbill.in / demo123');
