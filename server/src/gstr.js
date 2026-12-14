// GSTR-1 (outward supplies) and GSTR-3B (summary return) builders. Pure functions: documents in, portal-style JSON out.
// The JSON follows the GST offline-tool layout; always upload it to the offline tool / portal and let it validate before filing.
import { r2 } from './gst.js';

const CODES = {
  'jammu and kashmir': '01', 'himachal pradesh': '02', punjab: '03', chandigarh: '04', uttarakhand: '05', haryana: '06', delhi: '07', rajasthan: '08',
  'uttar pradesh': '09', bihar: '10', sikkim: '11', 'arunachal pradesh': '12', nagaland: '13', manipur: '14', mizoram: '15', tripura: '16',
  meghalaya: '17', assam: '18', 'west bengal': '19', jharkhand: '20', odisha: '21', chhattisgarh: '22', 'madhya pradesh': '23', gujarat: '24',
  'dadra and nagar haveli and daman and diu': '26', maharashtra: '27', karnataka: '29', goa: '30', lakshadweep: '31', kerala: '32', 'tamil nadu': '33',
  puducherry: '34', 'andaman and nicobar islands': '35', telangana: '36', 'andhra pradesh': '37', ladakh: '38',
};
export const stateCode = (name) => CODES[String(name || '').trim().toLowerCase()] || '';
export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const B2CL_LIMIT = 100000; // inter-state B2C invoices above this value are reported invoice-wise (from 1 Aug 2024)
const UQC = { NOS: 'NOS', PCS: 'PCS', KG: 'KGS', GM: 'GMS', LTR: 'LTR', MTR: 'MTR', BOX: 'BOX', SET: 'SET', SQF: 'SQF', HRS: 'OTH', DAY: 'OTH' };
const dmy = (d) => `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}`;
const ret = (month) => month.slice(5, 7) + month.slice(0, 4); // "2026-12" -> "122026"
const zero = () => ({ txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 });
const add = (t, x, sign = 1) => { for (const k of ['txval', 'iamt', 'camt', 'samt']) t[k] = r2(t[k] + sign * (x[k] || 0)); return t; };

// Rate-wise tax of one document. rate 0 lines are returned separately because they go to the "nil" table.
function split(doc, inter) {
  const byRate = new Map(), nil = { txval: 0 };
  for (const l of doc.items) {
    const rt = Number(l.gst_rate) || 0;
    if (rt === 0) { nil.txval = r2(nil.txval + l.taxable); continue; }
    const g = byRate.get(rt) || { rt, txval: 0, tax: 0 };
    g.txval += l.taxable; g.tax += l.tax; byRate.set(rt, g);
  }
  const rows = [...byRate.values()].sort((a, b) => a.rt - b.rt).map((g) => ({
    rt: g.rt, txval: r2(g.txval), iamt: inter ? r2(g.tax) : 0, camt: inter ? 0 : r2(g.tax / 2), samt: inter ? 0 : r2(g.tax / 2), csamt: 0,
  }));
  return { rows, nil };
}
const itms = (rows) => rows.map((r, i) => ({ num: i + 1, itm_det: { rt: r.rt, txval: r.txval, iamt: r.iamt, camt: r.camt, samt: r.samt, csamt: 0 } }));

export function buildGstr1(company, docs, month) {
  const warnings = [], cc = stateCode(company.state) || company.gstin.slice(0, 2);
  const sections = { b2b: new Map(), b2cl: new Map(), b2cs: new Map(), cdnr: new Map(), cdnur: [], nil: {}, hsn: new Map() };
  const sum = { b2b: zero(), b2cl: zero(), b2cs: zero(), cdn: zero(), nil: 0 };
  const counts = { b2b: 0, b2cl: 0, b2cs: 0, cdnr: 0, cdnur: 0 };
  let turnover = 0, noHsn = 0, noPos = 0, badGstin = 0, unregCredit = 0;

  for (const d of docs) {
    const credit = d.type === 'credit_note', sign = credit ? -1 : 1;
    const regd = GSTIN_RE.test(String(d.party_gstin || '').toUpperCase());
    if (d.party_gstin && !regd) badGstin++;
    let pos = stateCode(d.place_of_supply) || (regd ? d.party_gstin.slice(0, 2) : '');
    if (!pos) { pos = cc; noPos++; }
    const inter = d.igst > 0 || pos !== cc;
    const { rows, nil } = split(d, inter);
    const val = r2(d.total);
    turnover = r2(turnover + sign * d.taxable);
    const rowTotal = rows.reduce((t, r) => add(t, r), zero());

    // nil-rated / exempt supplies
    if (nil.txval) {
      const key = inter ? (regd ? 'INTRB2B' : 'INTRB2C') : (regd ? 'INTRAB2B' : 'INTRAB2C');
      sections.nil[key] = r2((sections.nil[key] || 0) + sign * nil.txval); sum.nil = r2(sum.nil + sign * nil.txval);
    }
    // HSN summary: invoices minus credit notes
    for (const l of d.items) {
      const rt = Number(l.gst_rate) || 0, hsc = String(l.hsn || '').trim(), uqc = UQC[String(l.unit || 'NOS').toUpperCase()] || 'OTH';
      if (!hsc) noHsn++;
      const key = `${hsc}|${rt}|${uqc}`, h = sections.hsn.get(key) || { hsc, rt, uqc, desc: String(l.name || '').slice(0, 30), qty: 0, val: 0, txval: 0, iamt: 0, camt: 0, samt: 0 };
      h.qty = r2(h.qty + sign * l.qty); h.val = r2(h.val + sign * l.total); h.txval = r2(h.txval + sign * l.taxable);
      if (inter) h.iamt = r2(h.iamt + sign * l.tax); else { h.camt = r2(h.camt + sign * l.tax / 2); h.samt = r2(h.samt + sign * l.tax / 2); }
      sections.hsn.set(key, h);
    }
    if (!rows.length) continue; // only nil-rated lines: nothing more to report for this document

    if (credit) {
      const note = { ntty: 'C', nt_num: d.number, nt_dt: dmy(d.date), val, pos, rchrg: 'N', inv_typ: 'R', itms: itms(rows) };
      if (regd) {
        const g = sections.cdnr.get(d.party_gstin) || []; g.push(note); sections.cdnr.set(d.party_gstin, g); counts.cdnr++; add(sum.cdn, rowTotal, -1);
        continue;
      }
      if (inter && val > B2CL_LIMIT) {
        sections.cdnur.push({ typ: 'B2CL', ntty: 'C', nt_num: d.number, nt_dt: dmy(d.date), val, pos, itms: itms(rows).map((i) => ({ ...i, itm_det: { ...i.itm_det, camt: undefined, samt: undefined } })) });
        counts.cdnur++; add(sum.cdn, rowTotal, -1);
        continue;
      }
      unregCredit++; // netted against B2C small below
    } else if (regd) {
      const inv = { inum: d.number, idt: dmy(d.date), val, pos, rchrg: 'N', inv_typ: 'R', itms: itms(rows) };
      const g = sections.b2b.get(d.party_gstin) || []; g.push(inv); sections.b2b.set(d.party_gstin, g); counts.b2b++; add(sum.b2b, rowTotal);
      continue;
    } else if (inter && val > B2CL_LIMIT) {
      const g = sections.b2cl.get(pos) || []; g.push({ inum: d.number, idt: dmy(d.date), val, itms: itms(rows).map((i) => ({ ...i, itm_det: { rt: i.itm_det.rt, txval: i.itm_det.txval, iamt: i.itm_det.iamt, csamt: 0 } })) });
      sections.b2cl.set(pos, g); counts.b2cl++; add(sum.b2cl, rowTotal);
      continue;
    }
    // everything else unregistered: rate-wise, state-wise totals
    for (const r of rows) {
      const key = `${inter ? 'INTER' : 'INTRA'}|${r.rt}|${pos}`;
      const g = sections.b2cs.get(key) || { sply_ty: inter ? 'INTER' : 'INTRA', rt: r.rt, typ: 'OE', pos, txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 };
      add(g, r, sign); sections.b2cs.set(key, g);
    }
    add(sum.b2cs, rowTotal, sign); counts.b2cs++;
  }

  const issue = (type, num) => {
    const list = docs.filter((d) => d.type === type);
    return list.length ? [{ doc_num: num, docs: [{ num: 1, from: list[0].number, to: list[list.length - 1].number, totnum: list.length, cancel: 0, net_issue: list.length }] }] : [];
  };
  const nilKeys = Object.keys(sections.nil);
  const json = {
    gstin: company.gstin, fp: ret(month), gt: 0, cur_gt: r2(turnover), version: 'GST3.1.6', hash: 'hash',
    b2b: [...sections.b2b].map(([ctin, inv]) => ({ ctin, inv })),
    b2cl: [...sections.b2cl].map(([pos, inv]) => ({ pos, inv })),
    b2cs: [...sections.b2cs.values()].filter((g) => g.txval || g.iamt || g.camt || g.samt),
    cdnr: [...sections.cdnr].map(([ctin, nt]) => ({ ctin, nt })),
    cdnur: sections.cdnur,
    ...(nilKeys.length ? { nil: { inv: nilKeys.map((k) => ({ sply_ty: k, expt_amt: 0, nil_amt: sections.nil[k], ngsup_amt: 0 })) } } : {}),
    hsn: { data: [...sections.hsn.values()].map((h, i) => ({ num: i + 1, hsn_sc: h.hsc, desc: h.desc, uqc: h.uqc, qty: h.qty, rt: h.rt, val: h.val, txval: h.txval, iamt: h.iamt, camt: h.camt, samt: h.samt, csamt: 0 })) },
    doc_issue: { doc_det: [...issue('invoice', 1), ...issue('credit_note', 5)] },
  };
  const strip = JSON.parse(JSON.stringify(json)); // drops the undefined helper fields
  if (badGstin) warnings.push(`${badGstin} document(s) have a customer GSTIN that is not valid, so they were reported as B2C. Fix the GSTIN on the customer.`);
  if (noPos) warnings.push(`${noPos} document(s) had no place of supply; your own state was assumed.`);
  if (noHsn) warnings.push(`${noHsn} line(s) have no HSN/SAC code. Add it on the item, or the portal may reject the HSN table.`);
  if (unregCredit) warnings.push(`${unregCredit} credit note(s) to unregistered customers were netted against B2C small supplies (Table 7).`);
  if (nilKeys.length) warnings.push('Lines with 0% GST are reported as nil-rated. If any are exempt or non-GST, move the amounts to the right column in the portal.');
  if (!docs.some((d) => d.type === 'invoice')) warnings.push('There are no invoices in this month. File a nil return if that is correct.');
  warnings.push('“Gross turnover” (gt) is left at 0; enter your previous-year turnover in the offline tool. Check everything there before you file.');
  const tax = (t) => r2(t.iamt + t.camt + t.samt);
  return {
    json: strip, warnings,
    summary: [
      ['4A/4B – B2B invoices', counts.b2b, sum.b2b.txval, tax(sum.b2b)], ['5 – B2C large invoices', counts.b2cl, sum.b2cl.txval, tax(sum.b2cl)],
      ['7 – B2C small (net)', counts.b2cs, sum.b2cs.txval, tax(sum.b2cs)], ['9B – Credit notes (registered / large)', counts.cdnr + counts.cdnur, -sum.cdn.txval, -tax(sum.cdn)],
      ['8 – Nil-rated / exempt', null, sum.nil, 0],
    ].map(([section, count, txval, taxAmt]) => ({ section, count, txval: r2(txval), tax: r2(taxAmt) })),
  };
}

// GSTR-3B: totals only. `sales` = invoices and credit notes, `purchases` = purchase bills and debit notes (with items).
export function buildGstr3b(company, sales, purchases, month) {
  const cc = stateCode(company.state) || company.gstin.slice(0, 2);
  const out = zero(), nil = { txval: 0 }, unreg = new Map(), itc = zero();
  for (const d of sales) {
    const sign = d.type === 'credit_note' ? -1 : 1, regd = GSTIN_RE.test(String(d.party_gstin || '').toUpperCase());
    const pos = stateCode(d.place_of_supply) || (regd ? d.party_gstin.slice(0, 2) : cc), inter = d.igst > 0 || pos !== cc;
    const { rows, nil: n } = split(d, inter);
    nil.txval = r2(nil.txval + sign * n.txval);
    for (const r of rows) {
      add(out, r, sign);
      if (inter && !regd) { const u = unreg.get(pos) || { pos, txval: 0, iamt: 0 }; u.txval = r2(u.txval + sign * r.txval); u.iamt = r2(u.iamt + sign * r.iamt); unreg.set(pos, u); }
    }
  }
  for (const d of purchases) {
    const sign = d.type === 'debit_note' ? -1 : 1, inter = d.igst > 0;
    const { rows } = split(d, inter);
    for (const r of rows) add(itc, r, sign);
  }
  const head = (t) => ({ iamt: t.iamt, camt: t.camt, samt: t.samt, csamt: 0 });
  const json = {
    gstin: company.gstin, ret_period: ret(month),
    sup_details: {
      osup_det: { txval: out.txval, ...head(out) }, osup_zero: { txval: 0, iamt: 0, csamt: 0 }, osup_nil_exmp: { txval: nil.txval },
      isup_rev: { txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 }, osup_nongst: { txval: 0 },
    },
    inter_sup: { unreg_details: [...unreg.values()].filter((u) => u.txval || u.iamt), comp_details: [], uin_details: [] },
    itc_elg: {
      itc_avl: [['IMPG', zero()], ['IMPS', zero()], ['ISRC', zero()], ['ISD', zero()], ['OTH', itc]].map(([ty, t]) => ({ ty, ...head(t) })),
      itc_rev: [{ ty: 'RUL', iamt: 0, camt: 0, samt: 0, csamt: 0 }, { ty: 'OTH', iamt: 0, camt: 0, samt: 0, csamt: 0 }],
      itc_net: head(itc), itc_inwd: [{ ty: 'GST', iamt: 0, camt: 0, samt: 0, csamt: 0 }],
    },
    inward_sup: { isup_details: [{ ty: 'GST', inter: 0, intra: 0 }, { ty: 'NONGST', inter: 0, intra: 0 }] },
    intr_ltfee: { intr_details: { iamt: 0, camt: 0, samt: 0, csamt: 0 } },
  };
  const liab = head(out);
  const payable = { iamt: r2(liab.iamt - itc.iamt), camt: r2(liab.camt - itc.camt), samt: r2(liab.samt - itc.samt) };
  return {
    json,
    summary: { outward: { ...out }, nil: nil.txval, itc: head(itc), payable, interstateUnregistered: json.inter_sup.unreg_details },
    warnings: [
      'All purchase GST is treated as eligible ITC under “All other ITC”. Reverse anything that is blocked or ineligible, and match with GSTR-2B before filing.',
      'Imports, reverse charge and ITC reversals are not tracked in TrackBill, so those rows are zero. Add them in the portal if you have any.',
      'The tax payable shown is a simple output minus ITC. The portal applies the official set-off order (IGST credit first, and so on).',
    ],
  };
}
