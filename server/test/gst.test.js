import test from 'node:test';
import assert from 'node:assert/strict';
import { computeTotals, fiscalYear, r2 } from '../src/gst.js';

const line = (o = {}) => ({ name: 'x', qty: 1, rate: 100, gst_rate: 18, discount_pct: 0, ...o });

test('intra-state splits tax into CGST and SGST', () => {
  const t = computeTotals([line({ rate: 1000 })], 'Karnataka', 'karnataka');
  assert.equal(t.intra, true);
  assert.equal(t.cgst, 90); assert.equal(t.sgst, 90); assert.equal(t.igst, 0);
  assert.equal(t.total, 1180);
});

test('inter-state uses IGST only', () => {
  const t = computeTotals([line({ rate: 1000 })], 'Karnataka', 'Kerala');
  assert.equal(t.intra, false);
  assert.equal(t.igst, 180); assert.equal(t.cgst + t.sgst, 0);
});

test('missing state is treated as intra-state', () => {
  assert.equal(computeTotals([line()], '', 'Kerala').intra, true);
  assert.equal(computeTotals([line()], 'Kerala', '').intra, true);
});

test('discount applies before tax and total is rounded with round-off', () => {
  const t = computeTotals([line({ qty: 3, rate: 99.99, discount_pct: 10 })], 'A', 'A');
  assert.equal(t.subtotal, 299.97);
  assert.equal(t.discount_total, 30);
  assert.equal(t.taxable, 269.97);
  assert.equal(t.total, Math.round(t.taxable + t.cgst + t.sgst + t.igst));
  assert.ok(Math.abs(t.round_off) < 0.5);
  assert.equal(r2(t.taxable + t.cgst + t.sgst + t.igst + t.round_off), t.total);
});

test('mixed GST rates are taxed per line', () => {
  const t = computeTotals([line({ rate: 100, gst_rate: 5 }), line({ rate: 100, gst_rate: 28 })], 'A', 'B');
  assert.equal(t.igst, 33);
  assert.equal(t.lines[0].tax, 5); assert.equal(t.lines[1].tax, 28);
});

test('zero-rated and bad numeric input do not produce NaN', () => {
  const t = computeTotals([line({ gst_rate: 0 }), line({ qty: 'abc', rate: undefined })], 'A', 'A');
  assert.equal(t.total, 100);
  assert.ok(Number.isFinite(t.total));
});

test('discount is clamped between 0 and 100', () => {
  assert.equal(computeTotals([line({ discount_pct: 250 })], 'A', 'A').taxable, 0);
  assert.equal(computeTotals([line({ discount_pct: -5 })], 'A', 'A').taxable, 100);
});

test('fiscal year runs April to March', () => {
  assert.equal(fiscalYear('2026-04-01'), '26-27');
  assert.equal(fiscalYear('2027-03-31'), '26-27');
  assert.equal(fiscalYear('2026-03-31'), '25-26');
});
