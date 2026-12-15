export const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const inr0 = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
// Indian date style everywhere: dd/mm/yyyy. Works on the plain YYYY-MM-DD strings (and ISO timestamps) without any timezone shifting.
export const fmtDate = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : '—' }
export const parseDmy = (s) => { // 'dd/mm/yyyy' (also - or .) -> 'YYYY-MM-DD', or '' when it is not a real calendar date
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(String(s).trim())
  if (!m) return ''
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])], dt = new Date(Date.UTC(y, mo - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : ''
}
// the user's own calendar day (toISOString would give yesterday's date for a few hours after midnight in India)
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` };
export const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export const STATES = ['Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand',
  'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha',
  'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal'];

// Default number prefixes and the April-March financial-year label; must match server/src/gst.js (checked in tests).
export const DEFAULT_PREFIX = { invoice: 'INV', quotation: 'QTN', proforma: 'PI', challan: 'DC', credit_note: 'CN', purchase_order: 'PO', purchase_bill: 'PB', debit_note: 'DN' }
export function fiscalYear(dateStr) {
  const d = new Date(dateStr || Date.now())
  const start = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1
  return `${String(start).slice(2)}-${String(start + 1).slice(2)}`
}

export const GST_RATES = [0, 0.25, 3, 5, 12, 18, 28];
export const UNITS = ['NOS', 'PCS', 'KG', 'GM', 'LTR', 'MTR', 'BOX', 'SET', 'HRS', 'DAY', 'SQF'];
export const PAY_MODES = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Card'];

// order matters: shown in sidebar
export const DOCS = {
  invoice:        { label: 'Invoice',          plural: 'Invoices',          title: 'Tax Invoice',      side: 'sales',    party: 'customer', payable: true },
  quotation:      { label: 'Quotation',        plural: 'Quotations',        title: 'Quotation',        side: 'sales',    party: 'customer', convert: 'Convert to invoice', statuses: ['open', 'sent', 'accepted', 'rejected'] },
  proforma:       { label: 'Proforma invoice', plural: 'Proforma invoices', title: 'Proforma Invoice', side: 'sales',    party: 'customer', convert: 'Convert to invoice', statuses: ['open', 'sent', 'accepted'] },
  challan:        { label: 'Delivery challan', plural: 'Delivery challans', title: 'Delivery Challan', side: 'sales',    party: 'customer', convert: 'Convert to invoice', statuses: ['open', 'delivered'] },
  credit_note:    { label: 'Credit note',      plural: 'Credit notes',      title: 'Credit Note',      side: 'sales',    party: 'customer' },
  purchase_order: { label: 'Purchase order',   plural: 'Purchase orders',   title: 'Purchase Order',   side: 'purchase', party: 'vendor',   convert: 'Convert to purchase bill', statuses: ['open', 'sent', 'received'] },
  purchase_bill:  { label: 'Purchase bill',    plural: 'Purchase bills',    title: 'Purchase Bill',    side: 'purchase', party: 'vendor',   payable: true },
  debit_note:     { label: 'Debit note',       plural: 'Debit notes',       title: 'Debit Note',       side: 'purchase', party: 'vendor' },
};

export function computeTotals(lines, companyState, pos) {
  const n = (s) => String(s || '').trim().toLowerCase();
  const intra = !n(companyState) || !n(pos) || n(companyState) === n(pos);
  let subtotal = 0, discount = 0, taxable = 0, tax = 0;
  const out = lines.map((l) => {
    const gross = (Number(l.qty) || 0) * (Number(l.rate) || 0), disc = gross * (Number(l.discount_pct) || 0) / 100;
    const tv = gross - disc, t = tv * (Number(l.gst_rate) || 0) / 100;
    subtotal += gross; discount += disc; taxable += tv; tax += t;
    return { ...l, taxable: r2(tv), tax: r2(t), total: r2(tv + t) };
  });
  const cgst = intra ? r2(tax / 2) : 0, sgst = intra ? r2(tax / 2) : 0, igst = intra ? 0 : r2(tax);
  const raw = taxable + cgst + sgst + igst, total = Math.round(raw);
  return { lines: out, intra, subtotal: r2(subtotal), discount_total: r2(discount), taxable: r2(taxable), cgst, sgst, igst, round_off: r2(total - raw), total };
}

const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const below100 = (n) => (n < 20 ? ones[n] : tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : ''));
const below1000 = (n) => (n >= 100 ? ones[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + below100(n % 100) : '') : below100(n));
export function amountInWords(amount) {
  let n = Math.floor(Math.abs(Number(amount) || 0));
  const whole = n;
  const paise = Math.round((Math.abs(Number(amount) || 0) - n) * 100);
  if (n === 0 && !paise) return 'Zero Rupees Only';
  const parts = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const th = Math.floor(n / 1e3); n %= 1e3;
  if (crore) parts.push(below1000(crore) + ' Crore');
  if (lakh) parts.push(below100(lakh) + ' Lakh');
  if (th) parts.push(below100(th) + ' Thousand');
  if (n) parts.push(below1000(n));
  return (parts.join(' ') || 'Zero') + (whole === 1 ? ' Rupee' : ' Rupees') + (paise ? ' and ' + below100(paise) + ' Paise' : '') + ' Only';
}

export const validGstin = (g) => !g || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g.trim().toUpperCase());

export const ROLE_INFO = {
  owner: 'Full access, including team management',
  admin: 'Full access except managing other admins',
  accountant: 'Read-only, plus recording payments and expenses; can view reports',
  sales: 'Sales person: customers, items (view only) and sales documents (quotations, proformas, challans, invoices, credit notes) only',
  staff: 'Creates and edits documents, customers and items; cannot delete or view reports',
}

// What each role may do in the UI. Mirrors the server rules in server/src/app.js, which remain the real enforcement.
const FULL = ['owner', 'admin']
const CAN = {
  writeDoc: [...FULL, 'staff', 'sales'],        // create, edit, duplicate, convert, change status, share
  deleteDoc: FULL,
  manageRecurring: FULL,                        // repeat invoices automatically
  recordPayment: [...FULL, 'staff', 'accountant'],
  removePayment: [...FULL, 'accountant'],
  eInvoice: [...FULL, 'staff'],
  writeParty: [...FULL, 'staff', 'sales'],
  deleteParty: FULL,
  writeItem: [...FULL, 'staff'],
  deleteItem: FULL,
  clearLog: ['owner'],
  importCsv: [...FULL, 'staff'],
  writeExpense: [...FULL, 'accountant'],
  scanDoc: [...FULL, 'staff', 'sales'],
  scanExpense: [...FULL, 'accountant'],
}
export const can = (role, action) => (CAN[action] || []).includes(role)

// sidebar icon name per document type (see components/Icon.jsx)
export const DOC_ICON = { invoice: 'invoice', quotation: 'quote', proforma: 'copy', challan: 'truck', credit_note: 'undo', purchase_order: 'cart', purchase_bill: 'inbox', debit_note: 'redo' }

export const FREQ = { weekly: 'Every week', monthly: 'Every month', quarterly: 'Every 3 months', yearly: 'Every year' }
