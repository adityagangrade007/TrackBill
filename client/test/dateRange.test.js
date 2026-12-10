import test from 'node:test'
import assert from 'node:assert/strict'
import { presetRange } from '../src/dateRange.js'

const at = (y, m, d) => new Date(y, m - 1, d, 12)
test('presetRange: month, last month, today, yesterday, rolling windows', () => {
  const n = at(2026, 12, 10) // Thursday 10 Dec 2026
  assert.deepEqual(presetRange('month', n), { from: '2026-12-01', to: '2026-12-31' })
  assert.deepEqual(presetRange('lastmonth', n), { from: '2026-11-01', to: '2026-11-30' })
  assert.deepEqual(presetRange('today', n), { from: '2026-12-10', to: '2026-12-10' })
  assert.deepEqual(presetRange('yesterday', n), { from: '2026-12-09', to: '2026-12-09' })
  assert.deepEqual(presetRange('last7', n), { from: '2026-12-04', to: '2026-12-10' })
  assert.deepEqual(presetRange('last30', n), { from: '2026-11-11', to: '2026-12-10' })
  assert.deepEqual(presetRange('week', n), { from: '2026-12-07', to: '2026-12-13' }, 'Monday to Sunday')
  assert.deepEqual(presetRange('all', n), { from: '', to: '' })
})
test('presetRange: last month across a year boundary; week that spans months', () => {
  assert.deepEqual(presetRange('lastmonth', at(2027, 1, 15)), { from: '2026-12-01', to: '2026-12-31' })
  assert.deepEqual(presetRange('week', at(2026, 12, 31)), { from: '2026-12-28', to: '2027-01-03' })
  assert.deepEqual(presetRange('lastmonth', at(2028, 3, 5)), { from: '2028-02-01', to: '2028-02-29' }, 'leap year')
})
test('presetRange: financial year (April-March) and its quarters', () => {
  assert.deepEqual(presetRange('fy', at(2026, 12, 10)), { from: '2026-04-01', to: '2027-03-31' })
  assert.deepEqual(presetRange('fy', at(2027, 2, 10)), { from: '2026-04-01', to: '2027-03-31' })
  assert.deepEqual(presetRange('lastfy', at(2026, 12, 10)), { from: '2025-04-01', to: '2026-03-31' })
  assert.deepEqual(presetRange('quarter', at(2026, 12, 10)), { from: '2026-10-01', to: '2026-12-31' })
  assert.deepEqual(presetRange('lastquarter', at(2026, 12, 10)), { from: '2026-07-01', to: '2026-09-30' })
  assert.deepEqual(presetRange('quarter', at(2027, 2, 10)), { from: '2027-01-01', to: '2027-03-31' })
  assert.deepEqual(presetRange('lastquarter', at(2027, 2, 10)), { from: '2026-10-01', to: '2026-12-31' })
  assert.deepEqual(presetRange('quarter', at(2026, 5, 10)), { from: '2026-04-01', to: '2026-06-30' })
  assert.deepEqual(presetRange('lastquarter', at(2026, 5, 10)), { from: '2026-01-01', to: '2026-03-31' })
})
