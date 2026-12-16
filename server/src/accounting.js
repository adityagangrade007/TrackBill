// Books of accounts, built from the documents, payments and expenses already in the system.
// Everything here is read-only: nothing is stored, so the books can never drift from the invoices.
import { DOC_TYPES, r2 } from './gst.js';

const STOCK_TYPES = Object.keys(DOC_TYPES).filter((t) => DOC_TYPES[t].stock !== 0); // invoice, credit note, purchase bill, debit note
const sum = (rows, k) => r2(rows.reduce((s, r) => s + (Number(r[k]) || 0), 0));

// Every stock movement of every tracked item, oldest first. sign: +1 stock in, -1 stock out.
async function movements(db, uid, itemId) {
  const marks = STOCK_TYPES.map(() => '?').join(',');
  const rows = await db.prepare(`SELECT di.item_id, di.qty, di.rate, di.taxable, di.tax, di.total, d.id doc_id, d.type, d.number, d.date, d.party_name
    FROM document_items di JOIN documents d ON d.id=di.document_id JOIN items i ON i.id=di.item_id
    WHERE d.user_id=? AND i.track_stock=1 AND d.type IN (${marks}) ${itemId ? 'AND di.item_id=?' : ''} ORDER BY d.date, d.id, di.id`).all(uid, ...STOCK_TYPES, ...(itemId ? [itemId] : []));
  return rows.map((r) => ({ ...r, sign: DOC_TYPES[r.type].stock }));
}

// Opening / in / out / closing quantity per item for [from, to].
// The system keeps only today's stock, so earlier levels are found by undoing the movements after them.
async function stockPositions(db, uid, from, to, itemId) {
  const items = await db.prepare(`SELECT id,name,hsn,unit,stock,min_stock,purchase_price,sale_price FROM items WHERE user_id=? AND track_stock=1 ${itemId ? 'AND id=?' : ''} ORDER BY name`).all(uid, ...(itemId ? [itemId] : []));
  const moves = await movements(db, uid, itemId);
  const by = new Map(items.map((i) => [i.id, { ...i, since: 0, in_qty: 0, out_qty: 0 }]));
  for (const m of moves) {
    const p = by.get(m.item_id); if (!p) continue;
    if (m.date >= from) p.since += m.sign * m.qty;
    if (m.date >= from && m.date <= to) { if (m.sign > 0) p.in_qty += m.qty; else p.out_qty += m.qty; }
  }
  return [...by.values()].map((p) => {
    const opening = r2(p.stock - p.since), closing = r2(opening + p.in_qty - p.out_qty);
    return { id: p.id, name: p.name, hsn: p.hsn, unit: p.unit, min_stock: p.min_stock, rate: p.purchase_price, opening, in_qty: r2(p.in_qty), out_qty: r2(p.out_qty), closing, opening_value: r2(opening * p.purchase_price), closing_value: r2(closing * p.purchase_price) };
  });
}

export async function stockLedger(db, uid, { from, to, item_id }) {
  const pos = await stockPositions(db, uid, from, to, item_id || null);
  if (!item_id) return { summary: pos };
  const p = pos[0]; if (!p) return { item: null, rows: [] };
  let bal = p.opening;
  const rows = (await movements(db, uid, item_id)).filter((m) => m.date >= from && m.date <= to).map((m) => {
    bal = r2(bal + m.sign * m.qty);
    return { date: m.date, type: m.type, number: m.number, doc_id: m.doc_id, party_name: m.party_name, in_qty: m.sign > 0 ? m.qty : 0, out_qty: m.sign < 0 ? m.qty : 0, balance: bal };
  });
  return { item: p, rows };
}

export async function inventoryBook(db, uid, { from, to }) {
  const rows = await stockPositions(db, uid, from, to, null);
  return { rows, opening_value: sum(rows, 'opening_value'), closing_value: sum(rows, 'closing_value') };
}

// Value of what was sold and bought, per item, or line by line for one item.
export async function amountLedger(db, uid, { from, to, item_id }) {
  const types = ['invoice', 'credit_note', 'purchase_bill', 'debit_note'], marks = types.map(() => '?').join(',');
  const lines = await db.prepare(`SELECT di.item_id, COALESCE(i.name, di.name) name, di.qty, di.unit, di.rate, di.taxable, di.tax, di.total, d.id doc_id, d.type, d.number, d.date, d.party_name
    FROM document_items di JOIN documents d ON d.id=di.document_id LEFT JOIN items i ON i.id=di.item_id
    WHERE d.user_id=? AND d.type IN (${marks}) AND d.date BETWEEN ? AND ? ${item_id ? 'AND di.item_id=?' : ''} ORDER BY d.date, d.id, di.id`).all(uid, ...types, from, to, ...(item_id ? [item_id] : []));
  if (item_id) return { rows: lines };
  const by = new Map();
  for (const l of lines) {
    const key = l.item_id ? `i${l.item_id}` : `n${l.name}`;
    const e = by.get(key) || { item_id: l.item_id, name: l.name, sold_qty: 0, sold_amount: 0, sales_return_amount: 0, bought_qty: 0, bought_amount: 0, purchase_return_amount: 0 };
    if (l.type === 'invoice') { e.sold_qty += l.qty; e.sold_amount += l.taxable; }
    else if (l.type === 'credit_note') { e.sold_qty -= l.qty; e.sales_return_amount += l.taxable; }
    else if (l.type === 'purchase_bill') { e.bought_qty += l.qty; e.bought_amount += l.taxable; }
    else { e.bought_qty -= l.qty; e.purchase_return_amount += l.taxable; }
    by.set(key, e);
  }
  const summary = [...by.values()].map((e) => ({ ...e, sold_qty: r2(e.sold_qty), bought_qty: r2(e.bought_qty), sold_amount: r2(e.sold_amount), sales_return_amount: r2(e.sales_return_amount), bought_amount: r2(e.bought_amount), purchase_return_amount: r2(e.purchase_return_amount),
    net_sales: r2(e.sold_amount - e.sales_return_amount), net_purchases: r2(e.bought_amount - e.purchase_return_amount) })).sort((a, b) => a.name.localeCompare(b.name));
  return { summary };
}

export async function lowStock(db, uid) {
  const rows = await db.prepare('SELECT id,name,hsn,unit,stock,min_stock,purchase_price FROM items WHERE user_id=? AND track_stock=1 AND stock<=min_stock ORDER BY (stock-min_stock), name').all(uid);
  return rows.map((r) => ({ ...r, shortfall: r2(Math.max(0, r.min_stock - r.stock)), status: r.stock <= 0 ? 'Out of stock' : 'Low', reorder_cost: r2(Math.max(0, r.min_stock - r.stock) * r.purchase_price) }));
}

export async function profitLoss(db, uid, { from, to }) {
  const docs = await db.prepare(`SELECT type, COALESCE(SUM(taxable),0) taxable, COUNT(*) n FROM documents WHERE user_id=? AND type IN ('invoice','credit_note','purchase_bill','debit_note') AND date BETWEEN ? AND ? GROUP BY type`).all(uid, from, to);
  const g = (t) => docs.find((d) => d.type === t)?.taxable || 0;
  const inv = await inventoryBook(db, uid, { from, to });
  const exp = await db.prepare('SELECT category, COUNT(*) n, COALESCE(SUM(amount - COALESCE(gst_amount,0)),0) amount FROM expenses WHERE user_id=? AND date BETWEEN ? AND ? GROUP BY category ORDER BY amount DESC').all(uid, from, to);
  const sales = r2(g('invoice')), salesReturns = r2(g('credit_note')), purchases = r2(g('purchase_bill')), purchaseReturns = r2(g('debit_note'));
  const netSales = r2(sales - salesReturns), netPurchases = r2(purchases - purchaseReturns);
  const cogs = r2(inv.opening_value + netPurchases - inv.closing_value);
  const gross = r2(netSales - cogs), expenses = sum(exp, 'amount');
  return { sales, salesReturns, netSales, purchases, purchaseReturns, netPurchases, openingStock: inv.opening_value, closingStock: inv.closing_value, cogs, grossProfit: gross, expenses: exp.map((e) => ({ ...e, amount: r2(e.amount) })), totalExpenses: expenses, netProfit: r2(gross - expenses) };
}

// Cash (or cash + bank) receipts and payments with a running balance.
export async function cashBook(db, uid, { from, to, scope }) {
  const cashOnly = scope !== 'all';
  const modeSql = cashOnly ? "AND LOWER(COALESCE(p.mode,'cash'))='cash'" : '';
  const pays = await db.prepare(`SELECT p.id, p.date, p.amount, p.mode, p.reference, d.type, d.number, d.party_name, d.id doc_id FROM payments p JOIN documents d ON d.id=p.document_id WHERE p.user_id=? ${modeSql}`).all(uid);
  const exps = await db.prepare(`SELECT e.id, e.date, e.amount, e.mode, e.category, e.payee, e.notes FROM expenses e WHERE e.user_id=? ${cashOnly ? "AND LOWER(COALESCE(e.mode,'cash'))='cash'" : ''}`).all(uid);
  const all = [
    ...pays.map((p) => ({ date: p.date, key: 1, id: p.id, mode: p.mode, ref: p.number, doc_id: p.doc_id, doc_type: p.type, kind: DOC_TYPES[p.type]?.side === 'purchase' ? 'Payment to vendor' : 'Received from customer', party: p.party_name || 'Walk-in', note: p.reference, receipt: DOC_TYPES[p.type]?.side === 'purchase' ? 0 : p.amount, payment: DOC_TYPES[p.type]?.side === 'purchase' ? p.amount : 0 })),
    ...exps.map((e) => ({ date: e.date, key: 2, id: e.id, mode: e.mode, ref: '', kind: `Expense · ${e.category}`, party: e.payee || '', note: e.notes, receipt: 0, payment: e.amount })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.key - b.key || a.id - b.id);
  let bal = r2(all.filter((r) => r.date < from).reduce((s, r) => s + r.receipt - r.payment, 0));
  const opening = bal;
  const rows = all.filter((r) => r.date >= from && r.date <= to).map((r) => { bal = r2(bal + r.receipt - r.payment); return { ...r, balance: bal }; });
  const petty = exps.filter((e) => e.date >= from && e.date <= to && String(e.mode || 'Cash').toLowerCase() === 'cash');
  const pm = new Map();
  for (const e of petty) { const x = pm.get(e.category) || { category: e.category, n: 0, amount: 0 }; x.n++; x.amount += e.amount; pm.set(e.category, x); }
  return { opening, rows, receipts: sum(rows, 'receipt'), payments: sum(rows, 'payment'), closing: bal, petty: [...pm.values()].map((x) => ({ ...x, amount: r2(x.amount) })).sort((a, b) => b.amount - a.amount) };
}

// Sales journal (invoices less credit notes) or purchase journal (bills less debit notes).
export async function journal(db, uid, { from, to, side }) {
  const types = side === 'purchase' ? ['purchase_bill', 'debit_note'] : ['invoice', 'credit_note'];
  const rows = (await db.prepare(`SELECT id,type,number,date,party_name,party_gstin,place_of_supply,taxable,cgst,sgst,igst,round_off,total FROM documents WHERE user_id=? AND type IN (?,?) AND date BETWEEN ? AND ? ORDER BY date, id`).all(uid, ...types, from, to))
    .map((r) => { const s = r.type === types[0] ? 1 : -1; return { ...r, sign: s, taxable: r2(s * r.taxable), cgst: r2(s * r.cgst), sgst: r2(s * r.sgst), igst: r2(s * r.igst), round_off: r2(s * r.round_off), total: r2(s * r.total) }; });
  return { rows, totals: Object.fromEntries(['taxable', 'cgst', 'sgst', 'igst', 'round_off', 'total'].map((k) => [k, sum(rows, k)])) };
}

const bucketOf = (days) => (days === 0 ? 'Current' : days <= 30 ? '1-30' : days <= 60 ? '31-60' : '60+');
async function openDocs(db, uid, side, today) {
  const type = side === 'purchase' ? 'purchase_bill' : 'invoice';
  const rows = await db.prepare(`SELECT id,number,date,due_date,party_id,party_name,total,paid,(total-paid) balance FROM documents WHERE user_id=? AND type=? AND status!='paid' AND (total-paid)>0.005 ORDER BY due_date IS NULL, due_date, date`).all(uid, type);
  return rows.map((r) => {
    const days = r.due_date && r.due_date < today ? Math.floor((Date.parse(today) - Date.parse(r.due_date)) / 864e5) : 0;
    return { ...r, balance: r2(r.balance), overdueDays: days, bucket: bucketOf(days) };
  });
}
const aging = (rows) => Object.fromEntries(['Current', '1-30', '31-60', '60+'].map((b) => [b, r2(rows.filter((r) => r.bucket === b).reduce((s, r) => s + r.balance, 0))]));

// Invoices receivable / bills payable: one line per unpaid document, with ageing.
export async function openDocuments(db, uid, { side }, today) {
  const rows = await openDocs(db, uid, side, today);
  return { rows, total: sum(rows, 'balance'), aging: aging(rows) };
}

// Client-wise / vendor-wise outstanding: one line per party.
export async function partyOutstanding(db, uid, { side }, today) {
  const rows = await openDocs(db, uid, side, today);
  const by = new Map();
  for (const r of rows) {
    const key = r.party_id ? `p${r.party_id}` : `n${r.party_name}`;
    const e = by.get(key) || { party_id: r.party_id, party_name: r.party_name || 'Walk-in', docs: 0, total: 0, balance: 0, oldest_due: null, Current: 0, '1-30': 0, '31-60': 0, '60+': 0 };
    e.docs++; e.total += r.total; e.balance += r.balance; e[r.bucket] += r.balance;
    if (r.due_date && (!e.oldest_due || r.due_date < e.oldest_due)) e.oldest_due = r.due_date;
    by.set(key, e);
  }
  const parties = [...by.values()].map((e) => ({ ...e, total: r2(e.total), balance: r2(e.balance), Current: r2(e.Current), '1-30': r2(e['1-30']), '31-60': r2(e['31-60']), '60+': r2(e['60+']) })).sort((a, b) => b.balance - a.balance);
  return { rows: parties, total: sum(parties, 'balance'), aging: aging(rows) };
}
