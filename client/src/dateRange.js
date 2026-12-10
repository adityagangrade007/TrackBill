// Quick date ranges for list filters. Everything is the user's LOCAL calendar date (the financial year runs April to March).
const p2 = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
const day = (y, m, d) => new Date(y, m, d)

export const PRESETS = [
  ['all', 'All time'], ['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['last7', 'Last 7 days'], ['last30', 'Last 30 days'],
  ['month', 'This month'], ['lastmonth', 'Last month'], ['quarter', 'This quarter'], ['lastquarter', 'Last quarter'],
  ['fy', 'This financial year'], ['lastfy', 'Last financial year'], ['custom', 'Custom range…'],
]

// Returns { from, to } as YYYY-MM-DD ('' / '' for all time). `now` is injectable for tests.
export function presetRange(preset, now = new Date()) {
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate()
  const fyY = m >= 3 ? y : y - 1          // year in which the current financial year started
  const qStartMonth = Math.floor(((m + 9) % 12) / 3) * 3 + 3 // first month of the current FY quarter (Apr, Jul, Oct, Jan)
  const qStart = (qm) => (qm > 11 ? day(y + 1, qm - 12, 1) : day(qm > m ? y - 1 : y, qm, 1))
  const r = (a, b) => ({ from: ymd(a), to: ymd(b) })
  switch (preset) {
    case 'today': return r(day(y, m, d), day(y, m, d))
    case 'yesterday': return r(day(y, m, d - 1), day(y, m, d - 1))
    case 'week': { const back = (now.getDay() + 6) % 7; return r(day(y, m, d - back), day(y, m, d - back + 6)) } // Monday to Sunday
    case 'last7': return r(day(y, m, d - 6), day(y, m, d))
    case 'last30': return r(day(y, m, d - 29), day(y, m, d))
    case 'month': return r(day(y, m, 1), day(y, m + 1, 0))
    case 'lastmonth': return r(day(y, m - 1, 1), day(y, m, 0))
    case 'quarter': { const s = qStart(qStartMonth % 12); return r(s, day(s.getFullYear(), s.getMonth() + 3, 0)) }
    case 'lastquarter': { const s = qStart(qStartMonth % 12); const ls = day(s.getFullYear(), s.getMonth() - 3, 1); return r(ls, day(ls.getFullYear(), ls.getMonth() + 3, 0)) }
    case 'fy': return r(day(fyY, 3, 1), day(fyY + 1, 2, 31))
    case 'lastfy': return r(day(fyY - 1, 3, 1), day(fyY, 2, 31))
    default: return { from: '', to: '' }
  }
}
export const makeRange = (preset) => ({ preset, ...presetRange(preset) })
