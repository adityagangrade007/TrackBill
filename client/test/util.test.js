import test from 'node:test';
import assert from 'node:assert/strict';
import { amountInWords, computeTotals, validGstin, inr } from '../src/util.js';
import { computeTotals as serverTotals } from '../../server/src/gst.js';

test('amountInWords uses the Indian numbering system', () => {
  assert.equal(amountInWords(0), 'Zero Rupees Only');
  assert.equal(amountInWords(1), 'One Rupee Only');
  assert.equal(amountInWords(118), 'One Hundred Eighteen Rupees Only');
  assert.equal(amountInWords(1500), 'One Thousand Five Hundred Rupees Only');
  assert.equal(amountInWords(22060), 'Twenty Two Thousand Sixty Rupees Only');
  assert.equal(amountInWords(100000), 'One Lakh Rupees Only');
  assert.equal(amountInWords(12345678), 'One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Rupees Only');
  assert.equal(amountInWords(10.5), 'Ten Rupees and Fifty Paise Only');
});

test('validGstin accepts well-formed GSTINs and rejects bad ones', () => {
  assert.equal(validGstin(''), true, 'empty is allowed (B2C)');
  assert.equal(validGstin('29ABCDE1234F1Z5'), true);
  assert.equal(validGstin('29abcde1234f1z5'), true, 'case-insensitive');
  assert.equal(validGstin('29ABCDE1234F1Z'), false);
  assert.equal(validGstin('ZZABCDE1234F1Z5'), false);
  assert.equal(validGstin('29ABCDE1234F1X5'), false, '14th char must be Z');
});

test('inr formats with Indian digit grouping', () => {
  assert.equal(inr(1234567.5), '₹12,34,567.50');
  assert.equal(inr(null), '₹0.00');
});

test('browser tax maths always matches the server (random inputs)', () => {
  const states = ['Karnataka', 'Kerala', '', 'karnataka'];
  let seed = 12345;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < 500; i++) {
    const lines = Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => ({
      qty: Math.round(rnd() * 20 * 100) / 100, rate: Math.round(rnd() * 5000 * 100) / 100,
      discount_pct: Math.floor(rnd() * 40), gst_rate: [0, 5, 12, 18, 28][Math.floor(rnd() * 5)],
    }));
    const a = states[Math.floor(rnd() * 4)], b = states[Math.floor(rnd() * 4)];
    const c = computeTotals(lines, a, b), s = serverTotals(lines, a, b);
    for (const k of ['subtotal', 'discount_total', 'taxable', 'cgst', 'sgst', 'igst', 'round_off', 'total', 'intra']) assert.equal(c[k], s[k], `${k} differs for ${JSON.stringify({ lines, a, b })}`);
  }
});

import { DEFAULT_PREFIX, fiscalYear } from '../src/util.js';
import { DOC_TYPES, fiscalYear as serverFiscalYear } from '../../server/src/gst.js';

test('default number prefixes in the browser match the server', () => {
  assert.deepEqual(DEFAULT_PREFIX, Object.fromEntries(Object.entries(DOC_TYPES).map(([k, v]) => [k, v.prefix])));
});

test('financial-year label matches the server for every month of several years', () => {
  for (const y of [2024, 2025, 2026, 2027, 2030]) for (let m = 1; m <= 12; m++) {
    const d = `${y}-${String(m).padStart(2, '0')}-15`;
    assert.equal(fiscalYear(d), serverFiscalYear(d), d);
  }
  assert.equal(fiscalYear('2026-03-31'), '25-26'); assert.equal(fiscalYear('2026-04-01'), '26-27');
});
