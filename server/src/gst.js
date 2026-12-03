export const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export const DOC_TYPES = {
  invoice:        { label: 'Tax Invoice',     prefix: 'INV', side: 'sales',    stock: -1, payable: true },
  quotation:      { label: 'Quotation',       prefix: 'QTN', side: 'sales',    stock: 0 },
  proforma:       { label: 'Proforma Invoice',prefix: 'PI',  side: 'sales',    stock: 0 },
  challan:        { label: 'Delivery Challan',prefix: 'DC',  side: 'sales',    stock: 0 },
  credit_note:    { label: 'Credit Note',     prefix: 'CN',  side: 'sales',    stock: 1 },
  purchase_order: { label: 'Purchase Order',  prefix: 'PO',  side: 'purchase', stock: 0 },
  purchase_bill:  { label: 'Purchase Bill',   prefix: 'PB',  side: 'purchase', stock: 1, payable: true },
  debit_note:     { label: 'Debit Note',      prefix: 'DN',  side: 'purchase', stock: -1 },
};

const norm = (s) => String(s || '').trim().toLowerCase();

export function computeTotals(lines, companyState, placeOfSupply) {
  const intra = !norm(companyState) || !norm(placeOfSupply) || norm(companyState) === norm(placeOfSupply);
  let subtotal = 0, discount = 0, taxable = 0, tax = 0;
  const out = lines.map((l) => {
    const qty = Number(l.qty) || 0, rate = Number(l.rate) || 0, dp = Math.min(100, Math.max(0, Number(l.discount_pct) || 0));
    const gst = Number(l.gst_rate) || 0;
    const gross = qty * rate, disc = gross * dp / 100, tv = gross - disc, t = tv * gst / 100;
    subtotal += gross; discount += disc; taxable += tv; tax += t;
    return { ...l, qty, rate, discount_pct: dp, gst_rate: gst, taxable: r2(tv), tax: r2(t), total: r2(tv + t) };
  });
  const cgst = intra ? r2(tax / 2) : 0, sgst = intra ? r2(tax / 2) : 0, igst = intra ? 0 : r2(tax);
  const raw = taxable + cgst + sgst + igst;
  const total = Math.round(raw);
  return {
    lines: out, intra, subtotal: r2(subtotal), discount_total: r2(discount), taxable: r2(taxable),
    cgst, sgst, igst, round_off: r2(total - raw), total,
  };
}

export function fiscalYear(dateStr) {
  const d = new Date(dateStr || Date.now());
  const y = d.getFullYear(), start = d.getMonth() >= 3 ? y : y - 1;
  return `${String(start).slice(2)}-${String(start + 1).slice(2)}`;
}
