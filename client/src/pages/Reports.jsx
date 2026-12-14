import { useState } from 'react'
import { BASE, getToken } from '../api'
import Icon from '../components/Icon'
import { downloadCsv } from '../csv'
import { useApi } from '../useApi'
import GstReturns from '../components/GstReturns'
import DateRange from '../components/DateRange'
import { makeRange } from '../dateRange'
import { useAuth } from '../auth'
import { can, fmtDate, inr } from '../util'

const TABS = [['gst', 'GST summary'], ['returns', 'GSTR-1 & 3B'], ['sales', 'Sales'], ['purchase', 'Purchases'], ['recv', 'Receivables'], ['pay', 'Payables'], ['stock', 'Stock'], ['export', 'Export data']]
const todayStr = () => new Date().toISOString().slice(0, 10)

const Table = ({ cols, rows, empty = 'No data for this period.', foot }) => rows.length === 0 ? <div className="empty">{empty}</div> : (
  <table><thead><tr>{cols.map((c) => <th key={c[0]} className={c[2] ? 'right' : ''}>{c[0]}</th>)}</tr></thead>
    <tbody>{rows.map((r, i) => <tr key={i}>{cols.map((c) => <td key={c[0]} className={c[2] ? 'right' : ''}>{c[1](r)}</td>)}</tr>)}</tbody>{foot}</table>)

// A report table with a title bar and an "Export CSV" button.
//   cols: [header, render(row), alignRight]  - what is shown on screen
//   csv:  [header, rawValue(row)]            - what is exported (plain numbers and ISO dates, no ₹ or formatting)
//   totalRow: optional extra last row for the export
function Section({ title, rows, cols, csv, file, empty, foot, totalRow, children }) {
  const exportIt = () => downloadCsv(file, csv.map((c) => c[0]), [...rows.map((r) => csv.map((c) => c[1](r))), ...(totalRow ? [totalRow] : [])])
  return (
    <div className="card tbl">
      <div className="row between" style={{ padding: '16px 20px 0' }}>
        <h3 style={{ margin: 0 }}>{title}</h3>
        {rows.length > 0 && <button className="btn sm" onClick={exportIt}><Icon name="download" size={15} /> Export CSV</button>}
      </div>
      <Table rows={rows} cols={cols} empty={empty} foot={foot} />
      {children}
    </div>
  )
}

export default function Reports() {
  const role = useAuth().me?.user.role
  const [tab, setTab] = useState('gst'), [rng, setRng] = useState(() => makeRange('fy'))
  const { from, to } = rng
  const [dlErr, setErr] = useState(''), [backedUp, setBackedUp] = useState(() => localStorage.getItem('tb_last_backup') || '')
  const stale = !backedUp || (Date.parse(todayStr()) - Date.parse(backedUp)) / 864e5 > 30
  const r = `from=${from}&to=${to}`
  const url = { gst: `/reports/gst?${r}`, sales: `/reports/sales?${r}`, purchase: `/reports/sales?side=purchase&${r}`, recv: '/reports/outstanding', pay: '/reports/outstanding?side=purchase', stock: '/reports/stock', export: '/me', returns: '/me' }[tab]
  const { data: fetched, error } = useApi(url)
  const data = tab === 'export' || tab === 'returns' ? [] : fetched
  const err = dlErr || error
  const dated = ['gst', 'sales', 'purchase'].includes(tab)
  const file = (name) => `trackbill-${name}_${dated ? `${from}_to_${to}` : todayStr()}`
  const download = async (kind) => {
    setErr('')
    try {
      const res = await fetch(`${BASE}/export/${kind}`, { headers: { Authorization: `Bearer ${getToken()}` } })
      if (!res.ok) throw new Error((await res.json()).error || 'Export failed')
      const a = document.createElement('a'); a.href = URL.createObjectURL(await res.blob()); a.download = kind === 'backup' ? `trackbill-backup-${todayStr()}.json` : `trackbill-${kind}.csv`; a.click()
      if (kind === 'backup') { localStorage.setItem('tb_last_backup', todayStr()); setBackedUp(todayStr()) }
    } catch (x) { setErr(x.message) }
  }
  const party = tab === 'sales' ? 'Customer' : 'Vendor'
  const outstanding = tab === 'recv' ? 'Customer' : 'Vendor'
  return (
    <>
      <div className="pagehead"><h1>Reports</h1>
        {dated && <DateRange value={rng} onChange={setRng} noAll />}</div>
      <div className="row wrap mb">{TABS.map(([k, l]) => <button key={k} className={'btn sm ' + (tab === k ? 'primary' : '')} onClick={() => setTab(k)}>{l}</button>)}</div>
      {err && <div className="alert err">{err}</div>}
      {!data && !err && <div className="empty">Loading…</div>}

      {data && tab === 'gst' && (
        <>
          <div className="grid g4 mb">
            <div className="card stat"><span className="l">Output tax (sales − credit notes)</span><span className="v">{inr(data.outputTax)}</span></div>
            <div className="card stat"><span className="l">Input tax (purchases − debit notes)</span><span className="v">{inr(data.inputTax)}</span></div>
            <div className={'card stat ' + (data.netPayable > 0 ? 'bad' : 'ok')}><span className="l">{data.netPayable >= 0 ? 'Net GST payable' : 'Net input credit'}</span><span className="v">{inr(Math.abs(data.netPayable))}</span></div>
            <div className="card stat"><span className="l">Taxable sales</span><span className="v">{inr(data.sales.taxable)}</span><span className="small muted">{data.sales.count} invoices</span></div>
          </div>
          <div className="mb">
            <Section title="Tax summary" file={file('gst-tax-summary')}
              rows={[['Sales invoices', data.sales], ['Credit notes', data.creditNotes], ['Purchase bills', data.purchases], ['Debit notes', data.debitNotes]]}
              cols={[['Type', (x) => x[0]], ['Docs', (x) => x[1].count, 1], ['Taxable', (x) => inr(x[1].taxable), 1], ['CGST', (x) => inr(x[1].cgst), 1], ['SGST', (x) => inr(x[1].sgst), 1], ['IGST', (x) => inr(x[1].igst), 1], ['Total', (x) => inr(x[1].total), 1]]}
              csv={[['Type', (x) => x[0]], ['Documents', (x) => x[1].count], ['Taxable', (x) => x[1].taxable], ['CGST', (x) => x[1].cgst], ['SGST', (x) => x[1].sgst], ['IGST', (x) => x[1].igst], ['Total', (x) => x[1].total]]}
              totalRow={['Net GST payable (output − input)', '', '', '', '', '', data.netPayable]} />
          </div>
          <div className="grid g2 mb">
            <Section title="Sales by GST rate" file={file('gst-by-rate')} rows={data.byRate}
              cols={[['Rate', (x) => x.rate + '%'], ['Taxable', (x) => inr(x.taxable), 1], ['Tax', (x) => inr(x.tax), 1]]}
              csv={[['GST rate %', (x) => x.rate], ['Taxable', (x) => x.taxable], ['Tax', (x) => x.tax]]} />
            <Section title="HSN summary" file={file('gst-hsn-summary')} rows={data.hsn}
              cols={[['HSN/SAC', (x) => x.hsn || '—'], ['Qty', (x) => x.qty, 1], ['Taxable', (x) => inr(x.taxable), 1], ['Tax', (x) => inr(x.tax), 1]]}
              csv={[['HSN/SAC', (x) => x.hsn], ['Quantity', (x) => x.qty], ['Taxable', (x) => x.taxable], ['Tax', (x) => x.tax]]} />
          </div>
          <Section title="B2B invoices (GSTR-1)" file={file('gstr1-b2b-invoices')} rows={data.b2b} empty="No B2B invoices (customers with GSTIN) in this period."
            cols={[['Invoice', (x) => x.number], ['Date', (x) => fmtDate(x.date)], ['Customer', (x) => x.party_name], ['GSTIN', (x) => x.party_gstin], ['Taxable', (x) => inr(x.taxable), 1], ['Tax', (x) => inr(x.cgst + x.sgst + x.igst), 1], ['Total', (x) => inr(x.total), 1]]}
            csv={[['Invoice', (x) => x.number], ['Date', (x) => x.date], ['Customer', (x) => x.party_name], ['GSTIN', (x) => x.party_gstin], ['Place of supply', (x) => x.place_of_supply], ['Taxable', (x) => x.taxable], ['CGST', (x) => x.cgst], ['SGST', (x) => x.sgst], ['IGST', (x) => x.igst], ['Total', (x) => x.total]]}>
            <p className="small muted" style={{ padding: '0 20px 14px', margin: 0 }}>B2C (no GSTIN): {data.b2c.count} invoices, taxable {inr(data.b2c.taxable)}, total {inr(data.b2c.total)}.</p>
          </Section>
        </>)}

      {data && (tab === 'sales' || tab === 'purchase') && (
        <div className="grid g2">
          <Section title={`By ${party.toLowerCase()}`} file={file(tab === 'sales' ? 'sales-by-customer' : 'purchases-by-vendor')} rows={data.byParty}
            cols={[['Name', (x) => x.party_name || 'Walk-in'], ['Docs', (x) => x.count, 1], ['Taxable', (x) => inr(x.taxable), 1], ['Total', (x) => inr(x.total), 1], ['Paid', (x) => inr(x.paid), 1]]}
            csv={[[party, (x) => x.party_name || 'Walk-in'], ['Documents', (x) => x.count], ['Taxable', (x) => x.taxable], ['Total', (x) => x.total], ['Paid', (x) => x.paid], ['Balance', (x) => Math.round((x.total - x.paid) * 100) / 100]]} />
          <Section title="Top items" file={file(tab === 'sales' ? 'sales-top-items' : 'purchases-top-items')} rows={data.byItem}
            cols={[['Item', (x) => x.name], ['Qty', (x) => x.qty, 1], ['Taxable', (x) => inr(x.taxable), 1]]}
            csv={[['Item', (x) => x.name], ['Quantity', (x) => x.qty], ['Taxable', (x) => x.taxable]]} />
        </div>)}

      {data && (tab === 'recv' || tab === 'pay') && (
        <Section title={tab === 'recv' ? 'Receivables: money customers owe you' : 'Payables: money you owe vendors'} file={file(tab === 'recv' ? 'receivables' : 'payables')} rows={data} empty="Nothing outstanding."
          cols={[['Number', (x) => x.number], [outstanding, (x) => x.party_name], ['Due', (x) => fmtDate(x.due_date)],
            ['Age', (x) => <span className={'badge ' + (x.overdueDays ? 'unpaid' : 'paid')}>{x.bucket}{x.overdueDays ? ` (${x.overdueDays}d)` : ''}</span>], ['Total', (x) => inr(x.total), 1], ['Balance', (x) => <b>{inr(x.balance)}</b>, 1]]}
          csv={[['Number', (x) => x.number], ['Date', (x) => x.date], [outstanding, (x) => x.party_name], ['Due date', (x) => x.due_date], ['Total', (x) => x.total], ['Paid', (x) => x.paid], ['Balance', (x) => x.balance], ['Days overdue', (x) => x.overdueDays], ['Age', (x) => x.bucket]]}
          totalRow={['Total outstanding', '', '', '', '', '', Math.round(data.reduce((s, x) => s + x.balance, 0) * 100) / 100, '', '']}
          foot={<tfoot><tr><td colSpan={5} className="right"><b>Total outstanding</b></td><td className="right"><b>{inr(data.reduce((s, x) => s + x.balance, 0))}</b></td></tr></tfoot>} />)}

      {data && tab === 'stock' && (
        <Section title="Stock and value" file={file('stock')} rows={data} empty="No items yet."
          cols={[['Item', (x) => x.name], ['HSN', (x) => x.hsn || '—'], ['Stock', (x) => x.track_stock ? <span className={'badge ' + (x.stock <= x.min_stock ? 'unpaid' : 'paid')}>{x.stock} {x.unit}</span> : 'Service', 1], ['Purchase price', (x) => inr(x.purchase_price), 1], ['Stock value', (x) => x.track_stock ? inr(x.value) : '—', 1]]}
          csv={[['Item', (x) => x.name], ['HSN/SAC', (x) => x.hsn], ['Type', (x) => (x.track_stock ? 'Goods' : 'Service')], ['Unit', (x) => x.unit], ['Stock', (x) => (x.track_stock ? x.stock : null)], ['Minimum stock', (x) => (x.track_stock ? x.min_stock : null)], ['Purchase price', (x) => x.purchase_price], ['Sale price', (x) => x.sale_price], ['Stock value', (x) => (x.track_stock ? x.value : null)]]}
          totalRow={['Total stock value', '', '', '', '', '', '', '', Math.round(data.reduce((s, x) => s + (x.track_stock ? x.value : 0), 0) * 100) / 100]}
          foot={<tfoot><tr><td colSpan={4} className="right"><b>Total stock value</b></td><td className="right"><b>{inr(data.reduce((s, x) => s + (x.track_stock ? x.value : 0), 0))}</b></td></tr></tfoot>} />)}

      {tab === 'returns' && <GstReturns />}
      {tab === 'export' && can(role, 'manageRecurring') && (
        <div className="card mb"><h3>Full backup</h3>
          <p className="muted" style={{ marginTop: -6 }}>One file with all your customers, items, invoices, payments, expenses, schedules and settings. Keep it somewhere safe (Google Drive, email to yourself). Passwords are never included.</p>
          <div className="row wrap"><button className="btn primary" onClick={() => download('backup')}><Icon name="download" /> Download full backup</button>
            <span className={'small ' + (stale ? '' : 'muted')} style={stale ? { color: 'var(--warn)' } : undefined}>{backedUp ? `Last backup from this device: ${fmtDate(backedUp)}${stale ? ' — it is time for a new one' : ''}` : 'No backup downloaded from this device yet'}</span></div></div>)}
      {tab === 'export' && (
        <div className="card"><h3>Download your data (CSV)</h3><p className="muted" style={{ marginTop: -6 }}>Opens in Excel or Google Sheets. Useful for backups and for your accountant. Each report tab also has its own Export CSV button.</p>
          <div className="row wrap">{[['customers', 'Customers'], ['vendors', 'Vendors'], ['items', 'Items'], ['invoices', 'Invoices'], ['purchase_bills', 'Purchase bills'], ['expenses', 'Expenses'], ['all_documents', 'All documents with lines'], ['payments', 'Payments']].map(([k, l]) => <button key={k} className="btn" onClick={() => download(k)}><Icon name="download" /> {l}</button>)}</div></div>)}
    </>
  )
}
