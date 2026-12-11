import test from 'node:test'
import assert from 'node:assert/strict'
import { balanceReminder, invoiceReminder, waLink } from '../src/remind.js'

test('waLink: adds 91 to 10-digit numbers, strips symbols and leading zeros, keeps full international numbers', () => {
  assert.match(waLink('98765 43210', 'hi'), /^https:\/\/api\.whatsapp\.com\/send\?phone=919876543210&text=hi$/)
  assert.match(waLink('09876543210', 'x'), /phone=919876543210/)
  assert.match(waLink('+91 98765-43210', 'x'), /phone=919876543210/)
  assert.match(waLink('+1 415 555 0100', 'x'), /phone=14155550100/)
})

test('waLink: no number still gives a working link (contact picker)', () => {
  assert.equal(waLink('', 'hi'), 'https://api.whatsapp.com/send?text=hi')
})

test('reminders: wording reflects overdue vs upcoming and lists what is owed', () => {
  const d = { number: 'INV/1', date: '2020-01-01', due_date: '2020-01-15', total: 1000, paid: 400, party_name: 'Asha' }
  const t = invoiceReminder(d, 'Shop', 'https://x/share/abc')
  assert.match(t, /Asha/); assert.match(t, /INV\/1/); assert.match(t, /was due on/); assert.match(t, /https:\/\/x\/share\/abc/)
  assert.doesNotMatch(invoiceReminder({ ...d, due_date: '2999-01-01' }, 'Shop'), /was due on/)
  const b = balanceReminder({ name: 'Asha' }, [d, { ...d, number: 'INV/2', due_date: '2999-01-01' }], 1200, 'Shop')
  assert.match(b, /INV\/1: .*600.*\(overdue\)/); assert.doesNotMatch(b.split('\n')[2], /overdue/)
})
