// Validation for bulk import of customers, vendors and items. Never trusts the browser: every row is re-checked here.
import { STATES } from './states.js';

export const IMPORT_MAX = 2000;
const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const GST_RATES = [0, 0.25, 3, 5, 12, 18, 28];
const UNITS = ['NOS', 'PCS', 'KG', 'GM', 'LTR', 'MTR', 'BOX', 'SET', 'HRS', 'DAY', 'SQF'];
const stateByLower = new Map(STATES.map((s) => [s.toLowerCase(), s]));

const text = (v, max = 200) => String(v ?? '').trim().slice(0, max);
// "1,250.50", "₹ 99", "18%" -> number; "" -> fallback; junk -> NaN
const num = (v, fallback = 0) => {
  const t = String(v ?? '').replace(/[₹,%\s]/g, '');
  if (t === '') return fallback;
  return /^-?\d*\.?\d+$/.test(t) ? Number(t) : NaN;
};

export function checkParty(r) {
  const name = text(r.name);
  if (!name) return { error: 'Name is missing' };
  const gstin = text(r.gstin, 20).toUpperCase().replace(/\s/g, '');
  if (gstin && !GSTIN.test(gstin)) return { error: `GSTIN "${gstin}" is not valid` };
  const rawState = text(r.state);
  let state = '';
  if (rawState) {
    state = stateByLower.get(rawState.toLowerCase());
    if (!state) return { error: `State "${rawState}" is not recognised` };
  }
  const email = text(r.email);
  if (email && !/^\S+@\S+\.\S+$/.test(email)) return { error: `Email "${email}" is not valid` };
  return { value: { name, contact_person: text(r.contact_person), gstin, phone: text(r.phone, 30), email, address: text(r.address, 300), city: text(r.city), state } };
}

export function checkItem(r) {
  const name = text(r.name);
  if (!name) return { error: 'Name is missing' };
  const sale = num(r.sale_price), purchase = num(r.purchase_price), rate = num(r.gst_rate, 18), stock = num(r.stock), min = num(r.min_stock);
  if ([sale, purchase, rate, stock, min].some(Number.isNaN)) return { error: 'A price, GST rate or stock value is not a number' };
  if (sale < 0 || purchase < 0 || min < 0) return { error: 'Prices and minimum stock cannot be negative' };
  if (!GST_RATES.includes(rate)) return { error: `GST rate ${rate}% is not valid (use ${GST_RATES.join(', ')})` };
  const unit = text(r.unit, 10).toUpperCase() || 'NOS';
  const service = /^(service|services|s)$/i.test(text(r.type));
  return { value: { name, description: text(r.description, 300), hsn: text(r.hsn, 20), unit: UNITS.includes(unit) ? unit : 'NOS', sale_price: sale, purchase_price: purchase, gst_rate: rate, stock: service ? 0 : stock, min_stock: service ? 0 : min, track_stock: service ? 0 : 1 } };
}

// ---- documents (invoices, quotations, purchase orders ...) ----
// One CSV row per line item. Rows that share a document number form one document; the document-level columns
// (date, party, notes ...) are read from the first row of the group.
export const DOC_IMPORT_MAX_DOCS = 500;

// "2026-04-01", "01/04/2026", "1-4-26", "01.04.2026" (day first, as is usual in India) -> "YYYY-MM-DD", "" when blank, null when invalid
export function parseDate(v) {
  const t = text(v, 30);
  if (!t) return '';
  let y, m, d, x;
  if ((x = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(t))) [, y, m, d] = x;
  else if ((x = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(t))) { [, d, m, y] = x; if (y.length === 2) y = '20' + y; }
  else return null;
  y = Number(y); m = Number(m); d = Number(d);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

function checkLine(r) {
  const name = text(r.item);
  if (!name) return { error: 'Item name is missing' };
  const qty = num(r.qty), rate = num(r.rate), disc = num(r.discount_pct), gst = num(r.gst_rate, null);
  if ([qty, rate, disc].some(Number.isNaN) || Number.isNaN(gst)) return { error: 'Quantity, rate, discount or GST rate is not a number' };
  if (!(qty > 0)) return { error: 'Quantity must be greater than 0' };
  if (rate < 0) return { error: 'Rate cannot be negative' };
  if (disc < 0 || disc > 100) return { error: 'Discount must be between 0 and 100' };
  if (gst !== null && !GST_RATES.includes(gst)) return { error: `GST rate ${gst}% is not valid (use ${GST_RATES.join(', ')})` };
  const unit = text(r.unit, 10).toUpperCase();
  return { value: { name, hsn: text(r.hsn, 20), unit: UNITS.includes(unit) ? unit : 'NOS', qty, rate, discount_pct: disc, gst_rate: gst } };
}

// Returns { docs: [{ row, number, ... , items }], errors: [{ row, message }] }. A document with any bad row is rejected whole.
export function groupDocuments(rows) {
  const groups = new Map(), errors = [], bad = new Set();
  rows.forEach((raw, i) => {
    const r = raw && typeof raw === 'object' ? raw : {}, row = i + 2; // row 1 is the header
    const number = text(r.number, 40);
    if (!number) return errors.push({ row, message: 'Document number is missing' });
    let g = groups.get(number.toLowerCase());
    if (!g) groups.set(number.toLowerCase(), (g = { number, row, first: r, items: [] }));
    const l = checkLine(r);
    if (l.error) { bad.add(g); return errors.push({ row, message: `${number}: ${l.error}` }); }
    g.items.push(l.value);
  });
  const docs = [];
  for (const g of groups.values()) {
    const r = g.first, fail = (m) => { bad.add(g); errors.push({ row: g.row, message: `${g.number}: ${m}` }); };
    const party = text(r.party);
    if (!party) fail('Party name is missing');
    const date = parseDate(r.date), due = parseDate(r.due_date);
    if (date === null) fail(`Date "${text(r.date)}" is not valid (use DD/MM/YYYY or YYYY-MM-DD)`);
    if (due === null) fail(`Due date "${text(r.due_date)}" is not valid`);
    const gstin = text(r.party_gstin, 20).toUpperCase().replace(/\s/g, '');
    if (gstin && !GSTIN.test(gstin)) fail(`GSTIN "${gstin}" is not valid`);
    const rawState = text(r.state);
    const state = rawState ? stateByLower.get(rawState.toLowerCase()) : '';
    if (rawState && !state) fail(`State "${rawState}" is not recognised`);
    const paid = num(r.amount_paid);
    if (Number.isNaN(paid) || paid < 0) fail('Amount paid is not a valid number');
    if (!bad.has(g)) docs.push({ row: g.row, number: g.number, party, party_gstin: gstin, state: state || '', date: date || '', due_date: due || '', notes: text(r.notes, 500), paid, items: g.items });
  }
  return { docs, errors };
}

export { text, num, GST_RATES, UNITS, GSTIN, stateByLower };
