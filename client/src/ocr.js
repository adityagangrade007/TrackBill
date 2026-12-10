// Free, in-browser reading of bills: OCR text (see ocrRead.js) -> a draft for the form. Nothing leaves the browser.
// This is rule-based, so it is far less accurate than an AI reader: it finds the obvious fields and the clean table
// rows, and everything it is unsure about is left blank. The user always reviews the form before saving.

const GSTIN = /\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/g
const STATE_BY_CODE = { 1: 'Jammu and Kashmir', 2: 'Himachal Pradesh', 3: 'Punjab', 4: 'Chandigarh', 5: 'Uttarakhand', 6: 'Haryana', 7: 'Delhi', 8: 'Rajasthan', 9: 'Uttar Pradesh', 10: 'Bihar', 11: 'Sikkim', 12: 'Arunachal Pradesh', 13: 'Nagaland', 14: 'Manipur', 15: 'Mizoram', 16: 'Tripura', 17: 'Meghalaya', 18: 'Assam', 19: 'West Bengal', 20: 'Jharkhand', 21: 'Odisha', 22: 'Chhattisgarh', 23: 'Madhya Pradesh', 24: 'Gujarat', 26: 'Dadra and Nagar Haveli and Daman and Diu', 27: 'Maharashtra', 29: 'Karnataka', 30: 'Goa', 31: 'Lakshadweep', 32: 'Kerala', 33: 'Tamil Nadu', 34: 'Puducherry', 35: 'Andaman and Nicobar Islands', 36: 'Telangana', 37: 'Andhra Pradesh', 38: 'Ladakh' }
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const UNITS = ['NOS', 'PCS', 'KG', 'GM', 'LTR', 'MTR', 'BOX', 'SET', 'HRS', 'DAY', 'SQF']
const GST_RATES = [0, 0.25, 3, 5, 12, 18, 28]

const amount = (s) => { const n = Number(String(s).replace(/[₹,\s]/g, '')); return Number.isFinite(n) ? n : NaN }
const lines = (text) => String(text || '').split(/\r?\n/).map((l) => l.replace(/[|_]+/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean)
const iso = (y, m, d) => {
  y = Number(y); m = Number(m); d = Number(d)
  if (y < 100) y += 2000
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d && y > 1990 && y < 2100 ? dt.toISOString().slice(0, 10) : ''
}

// First plausible date in the text (day-first, as on Indian bills). Looks near the word "date" first.
export function findDate(text) {
  const re = [
    [/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/, (m) => iso(m[1], m[2], m[3])],
    [/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/, (m) => iso(m[3], m[2], m[1])],
    [/\b(\d{1,2})[\s-]+([A-Za-z]{3})[a-z]*\.?,?[\s-]+(\d{4}|\d{2})\b/, (m) => { const i = MONTHS.indexOf(m[2].toLowerCase()); return i < 0 ? '' : iso(m[3], i + 1, m[1]) }],
  ]
  const ls = lines(text)
  const tryLine = (l) => { for (const [r, f] of re) { const m = r.exec(l); if (m) { const d = f(m); if (d) return d } } return '' }
  for (const l of ls) if (/date|dated|dt\./i.test(l) && !/due|valid/i.test(l)) { const d = tryLine(l); if (d) return d }
  for (const l of ls) { const d = tryLine(l); if (d) return d }
  return ''
}
function findDueDate(text) {
  for (const l of lines(text)) if (/due\s*date|payment\s*due|valid\s*(till|until|upto)/i.test(l)) { const d = findDate(l); if (d) return d }
  return ''
}

const NUMBER_LABEL = /(?:invoice|inv|bill|quotation|quote|proforma|challan|order|po|receipt|voucher|ref)\.?\s*(?:no|number|#|num)?\.?\s*[:#-]?\s*([A-Z0-9][A-Z0-9/\-_.]{1,24})/i
export function findNumber(text) {
  for (const l of lines(text)) {
    if (/gstin|gst\s*no|date|hsn|phone|mobile|\bpan\b/i.test(l) && !/invoice\s*(no|number)|bill\s*no/i.test(l)) continue
    const m = NUMBER_LABEL.exec(l)
    if (m && /\d/.test(m[1]) && !/^(date|no|number|from|to)$/i.test(m[1])) return m[1].replace(/[.:]+$/, '')
  }
  return ''
}

function findPartyName(ls, isVendor, ownName) {
  const own = String(ownName || '').toLowerCase().trim()
  const skip = (l) => !l || /^(tax invoice|invoice|bill|quotation|proforma|purchase|receipt|original|duplicate|gstin|date|page)/i.test(l) || (own && l.toLowerCase().includes(own)) || l.length < 3 || !/[A-Za-z]{3}/.test(l)
  if (!isVendor) {
    const i = ls.findIndex((l) => /^(bill(ed)?\s*to|buyer|customer|consignee|ship\s*to|sold\s*to|m\/s|to)\b[:\s]*/i.test(l))
    if (i >= 0) {
      const same = ls[i].replace(/^(bill(ed)?\s*to|buyer|customer( name)?|consignee|ship\s*to|sold\s*to|m\/s|to)\b[:\s.-]*/i, '').trim()
      if (same.length >= 3 && /[A-Za-z]{3}/.test(same)) return same
      for (const l of ls.slice(i + 1, i + 4)) if (!skip(l)) return l
    }
    return ''
  }
  // a supplier's own bill starts with the supplier's name
  for (const l of ls.slice(0, 8)) if (!skip(l)) return l
  return ''
}

function findGst(text, ownGstin) {
  const found = [...new Set(String(text).toUpperCase().match(GSTIN) || [])].filter((g) => g !== String(ownGstin || '').toUpperCase())
  return found[0] || ''
}

// A table row ending in "qty rate amount" (optionally a unit and HSN). Only rows whose arithmetic adds up are kept,
// which filters out addresses, totals and other noise.
function parseRow(l, defaultGst) {
  const m = /^(?:\d{1,3}[.)]?\s+)?(.+?)\s+(?:(\d{4,8})\s+)?(\d+(?:\.\d+)?)\s*([A-Za-z]{2,4})?\s+[₹]?\s*(\d[\d,]*(?:\.\d{1,2})?)\s+(?:(\d{1,2}(?:\.\d+)?)\s*%?\s+)?[₹]?\s*(\d[\d,]*(?:\.\d{1,2})?)$/.exec(l)
  if (!m) return null
  const name = m[1].replace(/\s+\d{4,8}$/, '').trim(), qty = Number(m[3]), rate = amount(m[5]), total = amount(m[7])
  const unit = (m[4] || '').toUpperCase()
  if (!/[A-Za-z]{2}/.test(name) || /total|subtotal|gstin|phone|invoice|date|address/i.test(name) || !(qty > 0) || !(rate >= 0) || !(total > 0)) return null
  if (m[4] && !UNITS.includes(unit)) return null
  const gstRate = m[6] !== undefined && GST_RATES.includes(Number(m[6])) ? Number(m[6]) : null
  const base = qty * rate
  const tol = Math.max(1, base * 0.02)
  const matchesPlain = Math.abs(total - base) <= tol
  const matchesGst = [5, 12, 18, 28, defaultGst].some((g) => g && Math.abs(total - base * (1 + g / 100)) <= tol)
  if (!matchesPlain && !matchesGst) return null
  return { name, hsn: m[2] || '', unit: unit || 'NOS', qty, rate, discount_pct: 0, gst_rate: gstRate ?? (matchesPlain && !matchesGst ? defaultGst : defaultGst), _inclusive: !matchesPlain && matchesGst }
}

// Layout without a quantity column, e.g. "Toor Dal 1kg 0715 190.00 180.00 350.00 10.00 5 8.75 8.75 367.50"
// (MRP, rate, taxable, discount, GST %, CGST, SGST, total). The quantity is worked out as (taxable + discount) / rate.
function parseRowNoQty(l) {
  const m = /^(?:\d{1,3}[.)]?\s+)?([A-Za-z].*?)\s+(?:(\d{4,8})\s+)?((?:[₹]?\d[\d,]*(?:\.\d+)?%?\s*){5,})$/.exec(l)
  if (!m) return null
  const nums = m[3].trim().split(/\s+/).map((x) => amount(x.replace('%', '')))
  if (nums.length < 5 || nums.some(Number.isNaN)) return null
  const total = nums[nums.length - 1]
  const name = m[1].trim()
  if (!/[A-Za-z]{2}/.test(name) || /total|gstin|phone|invoice|date|address|summary/i.test(name)) return null
  for (let gi = 2; gi < nums.length - 1; gi++) {
    const g = nums[gi]
    if (!GST_RATES.includes(g) || g === 0) continue
    const before = nums.slice(0, gi)
    for (let ti = before.length - 1; ti >= 1; ti--) {
      const t = before[ti]
      if (!(t > 0) || Math.abs(t * (1 + g / 100) - total) > Math.max(1, total * 0.01)) continue
      const d = ti + 1 < before.length ? before[ti + 1] : 0
      for (let ri = ti - 1; ri >= 0; ri--) {
        const r = before[ri], q = (t + d) / r
        if (r > 0 && q > 0 && Math.abs(q - Math.round(q)) < 0.02) {
          return { name, hsn: m[2] || '', unit: 'NOS', qty: Math.round(q), rate: r, discount_pct: d > 0 ? Math.round((d / (r * Math.round(q))) * 10000) / 100 : 0, gst_rate: g }
        }
      }
    }
  }
  return null
}

// The most common GST percentage printed on the bill (18 when none is found)
function guessGstRate(text) {
  const count = {}
  for (const m of String(text).matchAll(/(?:gst|igst|cgst|sgst|tax)[^\d\n]{0,12}(\d{1,2}(?:\.\d+)?)\s*%|(\d{1,2}(?:\.\d+)?)\s*%/gi)) {
    const r = Number(m[1] ?? m[2])
    if (GST_RATES.includes(r) && r > 0) count[r] = (count[r] || 0) + (/cgst|sgst/i.test(m[0]) ? 0 : 1)
  }
  const best = Object.entries(count).sort((a, b) => b[1] - a[1])[0]
  return best ? Number(best[0]) : 18
}

export function parseDocument(text, { isVendor = false, ownName = '', ownGstin = '' } = {}) {
  const ls = lines(text), warnings = ['Read with the free built-in reader. It can make mistakes, so please check every field.']
  const gstRate = guessGstRate(text)
  const items = ls.map((l) => parseRow(l, gstRate) || parseRowNoQty(l)).filter(Boolean).map(({ _inclusive, ...l }) => l)
  if (!items.length) warnings.push('Could not pick out the line items from this file; please add them by hand.')
  const gstin = findGst(text, ownGstin)
  const date = findDate(text)
  if (!date) warnings.push('Could not find the date.')
  return {
    number: findNumber(text), date, due_date: findDueDate(text), party_name: findPartyName(ls, isVendor, ownName),
    party_gstin: gstin, party_state: gstin ? STATE_BY_CODE[Number(gstin.slice(0, 2))] || '' : '', notes: '', items, warnings,
  }
}

const CATEGORY_WORDS = [
  ['Transport', /petrol|diesel|fuel|cab|taxi|uber|ola|toll|parking|courier|freight|transport/i], ['Travel', /hotel|flight|airline|train|irctc|bus|lodging|stay/i],
  ['Electricity', /electricity|power|bescom|discom|kwh/i], ['Rent', /\brent\b/i], ['Salary', /salary|wages/i],
  ['Marketing', /advert|marketing|promotion|print|banner/i], ['Repairs', /repair|maintenance|service charge/i],
  ['Office supplies', /stationery|office|paper|toner|cartridge/i], ['Professional fees', /consult|professional|audit|legal|fees/i],
]
export function parseExpense(text) {
  const ls = lines(text), warnings = ['Read with the free built-in reader. It can make mistakes, so please check every field.']
  const nums = (l) => [...l.matchAll(/(?<![\d.])\d[\d,]*\.\d{2}(?![\d])|(?<![\d.,])\d{2,}(?![\d.,/-])/g)].map((m) => amount(m[0])).filter((n) => n > 0)
  let total = 0
  for (const l of ls) if (/grand\s*total|total\s*(amount|payable|due)|net\s*(amount|payable)|amount\s*(paid|payable)|\btotal\b/i.test(l) && !/sub\s*total|tax|gst/i.test(l)) { const n = nums(l); if (n.length) total = n[n.length - 1] }
  if (!total) total = Math.max(0, ...ls.flatMap((l) => (/gstin|phone|mob|date|invoice|bill\s*no/i.test(l) ? [] : nums(l))))
  if (!total) warnings.push('Could not find the total amount.')
  let gst = 0
  for (const l of ls) if (/\b(cgst|sgst|igst|gst)\b/i.test(l) && !/gstin|gst\s*no/i.test(l)) { const n = nums(l.replace(/\d+(?:\.\d+)?\s*%/g, '')); if (n.length) gst += n[n.length - 1] }
  const date = findDate(text)
  if (!date) warnings.push('Could not find the date.')
  const payee = ls.slice(0, 6).find((l) => /[A-Za-z]{3}/.test(l) && !/^(tax invoice|invoice|bill|receipt|cash memo|gstin|date|tel|phone)/i.test(l)) || ''
  const category = (CATEGORY_WORDS.find(([, r]) => r.test(text)) || ['General'])[0]
  const mode = /upi|gpay|google pay|phonepe|paytm/i.test(text) ? 'UPI' : /card|visa|master|debit|credit/i.test(text) ? 'Card' : /cheque|check no/i.test(text) ? 'Cheque' : /neft|rtgs|imps|bank transfer/i.test(text) ? 'Bank transfer' : 'Cash'
  return { date, payee, amount: total || '', gst_amount: gst > 0 && gst < total ? Math.round(gst * 100) / 100 : '', category, mode, notes: '', warnings }
}
