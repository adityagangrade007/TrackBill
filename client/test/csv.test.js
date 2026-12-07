import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, mapRows, templateCsv, FIELDS } from '../src/csv.js';
import { STATES as clientStates } from '../src/util.js';
import { STATES as serverStates } from '../../server/src/states.js';

test('parseCsv: quotes, escaped quotes, commas and newlines inside cells', () => {
  const t = parseCsv('name,address\r\n"Shah, Mehta & Co","12 ""Main"" Rd\nBlock B"\r\nPlain,Here\r\n');
  assert.deepEqual(t, [['name', 'address'], ['Shah, Mehta & Co', '12 "Main" Rd\nBlock B'], ['Plain', 'Here']]);
});

test('parseCsv: BOM, semicolon and tab separators, blank lines, missing final newline', () => {
  assert.deepEqual(parseCsv('﻿a;b\n1;2\n\n3;4'), [['a', 'b'], ['1', '2'], ['3', '4']]);
  assert.deepEqual(parseCsv('a\tb\n1\t2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv('a,b\n1,\n,'), [['a', 'b'], ['1', '']], 'trailing empty cells are kept, fully empty rows dropped');
  assert.deepEqual(parseCsv(''), []);
});

test('mapRows: recognises common header spellings and ignores unknown columns', () => {
  const t = parseCsv('Customer Name,Mobile No.,GST Number,E-mail,State,Remarks\nAcme,98,29ABCDE1234F1Z5,a@b.in,Kerala,vip');
  const m = mapRows(t, 'customers');
  assert.deepEqual(m.rows, [{ name: 'Acme', phone: '98', gstin: '29ABCDE1234F1Z5', email: 'a@b.in', state: 'Kerala' }]);
  assert.deepEqual(m.ignored, ['Remarks']);
  const items = mapRows(parseCsv('Product,HSN Code,Selling Price,Cost Price,GST %,Opening Stock,Reorder Level,UOM\nMouse,8471,650,420,18,10,2,pcs'), 'items');
  assert.deepEqual(items.rows[0], { name: 'Mouse', hsn: '8471', sale_price: '650', purchase_price: '420', gst_rate: '18', stock: '10', min_stock: '2', unit: 'pcs' });
});

test('mapRows: a "GST" column means GSTIN for parties but tax rate for items; duplicates keep the first column', () => {
  assert.deepEqual(mapRows(parseCsv('Name,GST\nA,29ABCDE1234F1Z5'), 'customers').rows[0], { name: 'A', gstin: '29ABCDE1234F1Z5' });
  assert.deepEqual(mapRows(parseCsv('Name,GST\nA,12'), 'items').rows[0], { name: 'A', gst_rate: '12' });
  assert.deepEqual(mapRows(parseCsv('Name,Phone,Mobile\nA,111,222'), 'customers').rows[0], { name: 'A', phone: '111' });
});

test('mapRows: short rows do not crash; missing name column is detectable', () => {
  assert.deepEqual(mapRows(parseCsv('Name,City\nA'), 'customers').rows, [{ name: 'A', city: '' }]);
  assert.equal(mapRows(parseCsv('Foo,Bar\n1,2'), 'customers').recognised.includes('name'), false);
});

test('the downloadable templates parse back into every supported column', () => {
  for (const kind of ['customers', 'vendors', 'items']) {
    const m = mapRows(parseCsv(templateCsv(kind)), kind);
    assert.deepEqual([...m.recognised].sort(), [...FIELDS[kind]].sort(), `${kind} template covers all fields`);
    assert.equal(m.ignored.length, 0); assert.ok(m.rows.length >= 1);
  }
});

test('state lists in the browser and on the server are identical', () => {
  assert.deepEqual(clientStates, serverStates);
});
