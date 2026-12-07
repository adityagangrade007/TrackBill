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
