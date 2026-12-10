// Small CSV toolkit for the bulk-import dialog: parse, map messy headers to our fields, and build templates.

// Parses CSV text into rows of cells. Handles a BOM, quoted cells ("a,b" and "" escapes), newlines inside quotes,
// and comma / semicolon / tab separators (picked from the header line).
export function parseCsv(input) {
  const text = String(input).replace(/^﻿/, '')
  const head = text.split(/\r?\n/, 1)[0] || ''
  const count = (ch) => head.split(ch).length - 1
  const delim = [['\t', count('\t')], [';', count(';')], [',', count(',')]].sort((a, b) => b[1] - a[1])[0][0]
  const rows = []
  let row = [], cell = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++ } else quoted = false } else cell += c
    } else if (c === '"' && cell === '') quoted = true
    else if (c === delim) { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell); cell = ''
      rows.push(row); row = []
    } else cell += c
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows.filter((r) => r.some((x) => x.trim() !== ''))
}

const PARTY_FIELDS = ['name', 'contact_person', 'gstin', 'phone', 'email', 'address', 'city', 'state']
const ITEM_FIELDS = ['name', 'description', 'hsn', 'unit', 'sale_price', 'purchase_price', 'gst_rate', 'stock', 'min_stock', 'type']
// documents: one row per line item; rows with the same number form one document
const DOC_FIELDS = ['number', 'date', 'due_date', 'party', 'party_gstin', 'state', 'notes', 'amount_paid', 'item', 'hsn', 'unit', 'qty', 'rate', 'discount_pct', 'gst_rate']
export const FIELDS = { customers: PARTY_FIELDS, vendors: PARTY_FIELDS, items: ITEM_FIELDS, documents: DOC_FIELDS }
// the columns a documents file cannot work without
export const REQUIRED = { customers: ['name'], vendors: ['name'], items: ['name'], documents: ['number', 'party', 'item', 'qty', 'rate'] }

// Header spellings people commonly use, after lower-casing and replacing spaces/symbols with "_"
const ALIASES = {
  name: ['name', 'customer', 'customer_name', 'vendor', 'vendor_name', 'supplier', 'supplier_name', 'party', 'party_name', 'company', 'company_name', 'business_name', 'item', 'item_name', 'product', 'product_name', 'service', 'description_of_goods'],
  contact_person: ['contact_person', 'contact_name', 'contact', 'person', 'owner'],
  gstin: ['gstin', 'gst', 'gst_no', 'gst_number', 'gstin_number', 'gstin_no', 'gst_in'],
  phone: ['phone', 'mobile', 'mobile_no', 'mobile_number', 'phone_number', 'phone_no', 'telephone', 'whatsapp'],
  email: ['email', 'email_id', 'e_mail', 'email_address', 'mail'],
  address: ['address', 'street', 'address_line', 'address_line_1', 'billing_address'],
  city: ['city', 'town', 'district'],
  state: ['state', 'place_of_supply', 'state_name'],
  description: ['description', 'details', 'item_description', 'notes'],
  hsn: ['hsn', 'hsn_code', 'hsn_sac', 'sac', 'sac_code', 'hsn_sac_code'],
  unit: ['unit', 'uom', 'unit_of_measure', 'units'],
  sale_price: ['sale_price', 'selling_price', 'price', 'sale_rate', 'selling_rate', 'mrp', 'rate', 'unit_price'],
  purchase_price: ['purchase_price', 'cost', 'cost_price', 'purchase_rate', 'buying_price'],
  gst_rate: ['gst_rate', 'gst_percent', 'gst', 'tax', 'tax_rate', 'tax_percent', 'gst_%', 'tax_%', 'igst'],
  stock: ['stock', 'qty', 'quantity', 'opening_stock', 'current_stock', 'stock_qty', 'available_stock'],
  min_stock: ['min_stock', 'minimum_stock', 'min_qty', 'reorder_level', 'low_stock_alert', 'low_stock', 'min'],
  number: ['number', 'no', 'doc_no', 'document_no', 'document_number', 'invoice_no', 'invoice_number', 'invoice', 'bill_no', 'bill_number', 'quotation_no', 'quote_no', 'po_no', 'po_number', 'order_no', 'challan_no', 'voucher_no', 'ref_no'],
  date: ['date', 'doc_date', 'document_date', 'invoice_date', 'bill_date', 'order_date', 'quotation_date'],
  due_date: ['due_date', 'due_on', 'payment_due', 'valid_till', 'valid_until', 'expiry_date'],
  party: ['party', 'party_name', 'customer', 'customer_name', 'vendor', 'vendor_name', 'supplier', 'supplier_name', 'bill_to', 'client', 'client_name'],
  party_gstin: ['party_gstin', 'customer_gstin', 'vendor_gstin', 'supplier_gstin', 'gstin', 'gst_no', 'gst_number', 'gstin_no'],
  notes: ['notes', 'remarks', 'narration', 'comments'],
  amount_paid: ['amount_paid', 'paid', 'paid_amount', 'received', 'amount_received'],
  item: ['item', 'item_name', 'product', 'product_name', 'particulars', 'description', 'description_of_goods', 'service'],
  qty: ['qty', 'quantity', 'units_sold', 'nos'],
  rate: ['rate', 'price', 'unit_price', 'selling_price', 'sale_price', 'item_rate', 'rate_per_unit'],
  discount_pct: ['discount_pct', 'discount', 'discount_%', 'disc', 'disc_%', 'discount_percent'],
  type: ['type', 'item_type', 'kind', 'goods_or_service'],
}

const norm = (h) => String(h).toLowerCase().replace(/[^a-z0-9%]+/g, '_').replace(/^_+|_+$/g, '')

// table: output of parseCsv (first row = headers). Returns { rows: [{field: value}], recognised: [field], ignored: [header] }
export function mapRows(table, kind) {
  const allowed = FIELDS[kind] || []
  const [headers = [], ...body] = table
  const colField = headers.map((h) => allowed.find((f) => ALIASES[f]?.includes(norm(h))) || null)
  // when two columns map to one field (e.g. "GST" for gstin and tax rate), the first one wins
  const used = new Set()
  const cols = colField.map((f) => (f && !used.has(f) ? (used.add(f), f) : null))
  const rows = body.map((cells) => Object.fromEntries(cols.map((f, i) => [f, cells[i] ?? '']).filter(([f]) => f)))
  return { rows, recognised: [...used], ignored: headers.filter((_, i) => !cols[i]).map((h) => h.trim()).filter(Boolean) }
}

const SAMPLE = {
  customers: [['Sharma Traders', 'Rakesh Sharma', '29ABCDE1234F1Z5', '9876543210', 'rakesh@example.com', '12 MG Road', 'Bengaluru', 'Karnataka']],
  vendors: [['Prime Distributors', 'Anita Rao', '27ABCDE1234F1Z5', '9123456780', 'anita@example.com', '5 Station Road', 'Pune', 'Maharashtra']],
  items: [['Wireless Mouse', 'Optical, 2.4 GHz', '8471', 'NOS', '650', '420', '18', '25', '5', 'Goods'], ['Installation service', '', '9987', 'NOS', '1500', '0', '18', '', '', 'Service']],
}
const DOC_SAMPLE = [
  ['INV-1001', '15/04/2026', '30/04/2026', 'Sharma Traders', '29ABCDE1234F1Z5', 'Karnataka', 'Thank you', '5000', 'Wireless Mouse', '8471', 'NOS', '10', '650', '0', '18'],
  ['INV-1001', '', '', '', '', '', '', '', 'Installation service', '9987', 'NOS', '1', '1500', '0', '18'],
  ['INV-1002', '16/04/2026', '', 'Metro Stores', '', 'Karnataka', '', '', 'Wireless Mouse', '8471', 'NOS', '4', '650', '5', '18'],
]
SAMPLE.documents = DOC_SAMPLE
const HEADERS = {
  documents: ['Number', 'Date', 'Due date', 'Party', 'Party GSTIN', 'State', 'Notes', 'Amount paid', 'Item', 'HSN', 'Unit', 'Qty', 'Rate', 'Discount %', 'GST rate'],
  customers: ['Name', 'Contact person', 'GSTIN', 'Phone', 'Email', 'Address', 'City', 'State'],
  vendors: ['Name', 'Contact person', 'GSTIN', 'Phone', 'Email', 'Address', 'City', 'State'],
  items: ['Name', 'Description', 'HSN', 'Unit', 'Sale price', 'Purchase price', 'GST rate', 'Stock', 'Min stock', 'Type'],
}
const cell = (v) => (/[",\n;]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v)
export const templateCsv = (kind) => '﻿' + [HEADERS[kind], ...SAMPLE[kind]].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'

// ---- exporting ----
// Builds CSV text: BOM (so Excel reads UTF-8), CRLF line ends, cells quoted when needed. Numbers stay raw (no ₹ or
// thousands separators) so spreadsheets can add them up. Text that starts with = + - @ is prefixed with ' so it can
// never run as a spreadsheet formula.
export function toCsv(headers, rows) {
  const cell = (v) => {
    if (v === null || v === undefined) return ''
    if (typeof v === 'number') return Number.isFinite(v) ? String(v) : ''
    let t = String(v)
    if (/^[=+\-@\t\r]/.test(t)) t = "'" + t
    return /[",\n\r]/.test(t) || t !== t.trim() ? `"${t.replace(/"/g, '""')}"` : t
  }
  return '\uFEFF' + [headers, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}

export function downloadCsv(filename, headers, rows) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([toCsv(headers, rows)], { type: 'text/csv;charset=utf-8' }))
  a.download = filename.endsWith('.csv') ? filename : filename + '.csv'
  a.click()
  URL.revokeObjectURL(a.href)
}
