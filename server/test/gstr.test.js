import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGstr1, buildGstr3b, stateCode } from '../src/gstr.js';

const co = { gstin: '29ABCDE1234F1Z5', state: 'Karnataka' };
const line = (o = {}) => ({ name: 'Widget', hsn: '8471', unit: 'NOS', qty: 1, gst_rate: 18, taxable: 1000, tax: 180, total: 1180, ...o });
const doc = (o = {}) => ({ type: 'invoice', number: 'INV/1', date: '2026-12-05', party_gstin: '', place_of_supply: 'Karnataka', igst: 0, cgst: 90, sgst: 90, taxable: 1000, total: 1180, items: [line()], ...o });

test('state codes', () => { assert.equal(stateCode('Karnataka'), '29'); assert.equal(stateCode(' kerala '), '32'); assert.equal(stateCode('Narnia'), ''); });

test('GSTR-1: B2B, B2C small, B2C large, credit notes, nil, HSN and document series', () => {
  const docs = [
    doc({ number: 'INV/1', party_gstin: '32AAAAA0000A1Z5', place_of_supply: 'Kerala', igst: 180, cgst: 0, sgst: 0 }),            // B2B inter-state
    doc({ number: 'INV/2' }),                                                                                                      // B2C intra
    doc({ number: 'INV/3', place_of_supply: 'Kerala', igst: 360, cgst: 0, sgst: 0, taxable: 2000, total: 2360, items: [line({ qty: 2, taxable: 2000, tax: 360, total: 2360 })] }), // B2C inter small
    doc({ number: 'INV/4', place_of_supply: 'Kerala', igst: 36000, cgst: 0, sgst: 0, taxable: 200000, total: 236000, items: [line({ taxable: 200000, tax: 36000, total: 236000 })] }), // B2CL
    doc({ number: 'INV/5', items: [line({ gst_rate: 0, tax: 0, taxable: 500, total: 500 })], cgst: 0, sgst: 0, taxable: 500, total: 500 }),     // nil
    doc({ type: 'credit_note', number: 'CN/1', party_gstin: '32AAAAA0000A1Z5', place_of_supply: 'Kerala', igst: 18, cgst: 0, sgst: 0, taxable: 100, total: 118, items: [line({ taxable: 100, tax: 18, total: 118 })] }),
    doc({ type: 'credit_note', number: 'CN/2', taxable: 100, total: 118, cgst: 9, sgst: 9, items: [line({ taxable: 100, tax: 18, total: 118 })] }), // unregistered, nets in b2cs
  ];
  const { json, warnings, summary } = buildGstr1(co, docs, '2026-12');
  assert.equal(json.fp, '122026');
  assert.equal(json.b2b[0].ctin, '32AAAAA0000A1Z5');
  assert.deepEqual(json.b2b[0].inv[0], { inum: 'INV/1', idt: '05-12-2026', val: 1180, pos: '32', rchrg: 'N', inv_typ: 'R', itms: [{ num: 1, itm_det: { rt: 18, txval: 1000, iamt: 180, camt: 0, samt: 0, csamt: 0 } }] });
  assert.equal(json.b2cl[0].pos, '32'); assert.equal(json.b2cl[0].inv[0].inum, 'INV/4');
  assert.ok(!('camt' in json.b2cl[0].inv[0].itms[0].itm_det));
  const intra = json.b2cs.find((g) => g.sply_ty === 'INTRA'), inter = json.b2cs.find((g) => g.sply_ty === 'INTER');
  assert.equal(intra.txval, 900); assert.equal(intra.camt, 81);          // 1000 - 100 credit note
  assert.equal(inter.txval, 2000); assert.equal(inter.iamt, 360);
  assert.equal(json.cdnr[0].ctin, '32AAAAA0000A1Z5'); assert.equal(json.cdnr[0].nt[0].ntty, 'C');
  assert.deepEqual(json.nil.inv, [{ sply_ty: 'INTRAB2C', expt_amt: 0, nil_amt: 500, ngsup_amt: 0 }]);
  const h = json.hsn.data.find((x) => x.rt === 18);
  assert.equal(h.txval, 1000 + 2000 + 1000 + 200000 - 100 - 100);        // invoices minus credit notes
  assert.deepEqual(json.doc_issue.doc_det.map((x) => [x.doc_num, x.docs[0].from, x.docs[0].to, x.docs[0].totnum]), [[1, 'INV/1', 'INV/5', 5], [5, 'CN/1', 'CN/2', 2]]);
  assert.ok(warnings.some((w) => /credit note/.test(w))); assert.equal(summary[0].count, 1);
});

test('GSTR-1: bad customer GSTIN becomes B2C with a warning; missing HSN is flagged', () => {
  const { json, warnings } = buildGstr1(co, [doc({ party_gstin: 'NOTAGSTIN', items: [line({ hsn: '' })] })], '2026-12');
  assert.equal(json.b2b.length, 0); assert.equal(json.b2cs.length, 1);
  assert.ok(warnings.some((w) => /not valid/.test(w))); assert.ok(warnings.some((w) => /HSN/.test(w)));
});

test('GSTR-3B: output tax, ITC and payable', () => {
  const sales = [doc(), doc({ type: 'credit_note', number: 'CN/1', taxable: 200, total: 236, cgst: 18, sgst: 18, items: [line({ taxable: 200, tax: 36, total: 236 })] })];
  const purchases = [doc({ type: 'purchase_bill', number: 'PB/1', taxable: 500, cgst: 45, sgst: 45, items: [line({ taxable: 500, tax: 90, total: 590 })] })];
  const { json, summary } = buildGstr3b(co, sales, purchases, '2026-12');
  assert.equal(json.ret_period, '122026');
  assert.deepEqual(json.sup_details.osup_det, { txval: 800, iamt: 0, camt: 72, samt: 72, csamt: 0 });
  assert.equal(json.itc_elg.itc_avl.find((x) => x.ty === 'OTH').camt, 45);
  assert.deepEqual(summary.payable, { iamt: 0, camt: 27, samt: 27 });
});
