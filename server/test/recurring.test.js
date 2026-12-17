import test from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_FILE = ':memory:'; // pure date maths, but recurring.js loads the database module
const { addDays, nextDate } = await import('../src/recurring.js');

test('nextDate: weekly, monthly keeps the original day, quarterly, yearly incl. leap day', () => {
  assert.equal(nextDate('2026-12-30', 'weekly'), '2027-01-06');
  assert.equal(nextDate('2026-01-31', 'monthly', 31), '2026-02-28');
  assert.equal(nextDate('2026-02-28', 'monthly', 31), '2026-03-31'); // back to the 31st, no drift
  assert.equal(nextDate('2026-11-15', 'monthly'), '2026-12-15');
  assert.equal(nextDate('2026-12-15', 'monthly'), '2027-01-15');
  assert.equal(nextDate('2026-11-30', 'quarterly', 30), '2027-02-28');
  assert.equal(nextDate('2028-02-29', 'yearly', 29), '2029-02-28');
  assert.equal(nextDate('2029-02-28', 'yearly', 29), '2030-02-28');
  assert.throws(() => nextDate('2026-01-01', 'daily'));
  assert.equal(addDays('2026-12-25', 10), '2027-01-04');
});
