import test from 'node:test'
import assert from 'node:assert/strict'
import { findDate, parseDocument, parseExpense } from '../src/ocr.js'

const INVOICE = `Prime Distributors Pvt Ltd
GSTIN: 27ABCDE1234F1Z5
TAX INVOICE
Invoice No: INV/2026/0042 Date: 15/04/2026
Bill To:
Sharma Traders
GSTIN: 29BBBBB1111B1Z6
S.No Description HSN Qty Unit Rate GST Amount
1 Wireless Mouse 8471 10 NOS 650.00 18% 6500.00
2 Keyboard Combo 8471 4 NOS 1200.00 18% 4800.00
3 Installation service 9987 1 NOS 1500.00 18% 1500.00
Taxable value 12800.00
Grand Total 15104.00`

test('parseDocument: reads number, date, bill-to party, GSTIN/state and clean table rows', () => {
  const d = parseDocument(INVOICE, { ownName: 'Prime Distributors', ownGstin: '27ABCDE1234F1Z5' })
  assert.equal(d.number, 'INV/2026/0042'); assert.equal(d.date, '2026-04-15')
  assert.equal(d.party_name, 'Sharma Traders'); assert.equal(d.party_gstin, '29BBBBB1111B1Z6'); assert.equal(d.party_state, 'Karnataka')
  assert.deepEqual(d.items.map((l) => [l.name, l.qty, l.rate, l.gst_rate]), [['Wireless Mouse', 10, 650, 18], ['Keyboard Combo', 4, 1200, 18], ['Installation service', 1, 1500, 18]])
})

test('parseDocument: for a supplier bill the party is the issuer; rows whose arithmetic does not add up are dropped', () => {
  const d = parseDocument(INVOICE + '\n4 Mystery thing 3 NOS 100.00 999.00', { isVendor: true })
  assert.equal(d.party_name, 'Prime Distributors Pvt Ltd'); assert.equal(d.party_state, 'Maharashtra'); assert.equal(d.items.length, 3)
})

test('parseDocument: unreadable text gives an empty draft with warnings, not a crash', () => {
  const d = parseDocument('???'); assert.equal(d.items.length, 0); assert.ok(d.warnings.length >= 2)
})

test('findDate: day-first numeric, ISO and month-name formats; rejects impossible dates', () => {
  assert.equal(findDate('Date: 05/04/2026'), '2026-04-05'); assert.equal(findDate('2026-12-08'), '2026-12-08')
  assert.equal(findDate('Dated 3 Mar 2026'), '2026-03-03'); assert.equal(findDate('31/02/2026'), '')
})

test('parseExpense: payee, total, category and payment mode from a receipt', () => {
  const e = parseExpense('INDIAN OIL PETROL PUMP\nPlot 4, NH48\nDate: 08-12-2026\nFuel: Petrol 32.5 L\nTotal Rs 3250.00\nPaid by UPI')
  assert.equal(e.payee, 'INDIAN OIL PETROL PUMP'); assert.equal(e.amount, 3250); assert.equal(e.date, '2026-12-08')
  assert.equal(e.category, 'Transport'); assert.equal(e.mode, 'UPI')
})

test('parseDocument: table without a quantity column (MRP, rate, taxable, discount, GST %, CGST, SGST, total)', () => {
  const d = parseDocument('GreenMart Traders\nBill To:\nMs Sunrise Grocery\n06-02-2026\n1 Toor Dal 1kg 0715 190.00 180.00 350.00 10.00 5 8.75 8.75 367.50\n2 Hair Oil 500ml 3305 340.00 320.00 300.00 20.00 18 27.00 27.00 354.00')
  assert.deepEqual(d.items.map((l) => [l.name, l.hsn, l.qty, l.rate, l.gst_rate]), [['Toor Dal 1kg', '0715', 2, 180, 5], ['Hair Oil 500ml', '3305', 1, 320, 18]])
})
