import { useState } from 'react'
import { BASE, getToken } from '../api'
import Icon from '../components/Icon'
import { useApi } from '../useApi'
import { fmtDate, inr } from '../util'

const TABS = [['gst', 'GST summary'], ['sales', 'Sales'], ['purchase', 'Purchases'], ['recv', 'Receivables'], ['pay', 'Payables'], ['stock', 'Stock'], ['export', 'Export data']]
const todayStr = () => new Date().toISOString().slice(0, 10)
const fyStart = () => { const d = new Date(); return `${d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1}-04-01` }

function csv(name, rows) {
  if (!rows.length) return
  const cols = Object.keys(rows[0])
  const body = [cols, ...rows.map((r) => cols.map((c) => r[c]))].map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([body], { type: 'text/csv' })); a.download = name + '.csv'; a.click()
}

const Table = ({ cols, rows, empty = 'No data for this period.', foot }) => rows.length === 0 ? <div className="empty">{empty}</div> : (
  <table><thead><tr>{cols.map((c) => <th key={c[0]} className={c[2] ? 'right' : ''}>{c[0]}</th>)}</tr></thead>
    <tbody>{rows.map((r, i) => <tr key={i}>{cols.map((c) => <td key={c[0]} className={c[2] ? 'right' : ''}>{c[1](r)}</td>)}</tr>)}</tbody>{foot}</table>)

export default function Reports() {
  const [tab, setTab] = useState('gst'), [from, setFrom] = useState(fyStart()), [to, setTo] = useState(todayStr)
  const [dlErr, setErr] = useState('')
  const r = `from=${from}&to=${to}`
  const url = { gst: `/reports/gst?${r}`, sales: `/reports/sales?${r}`, purchase: `/reports/sales?side=purchase&${r}`, recv: '/reports/outstanding', pay: '/reports/outstanding?side=purchase', stock: '/reports/stock', export: '/me' }[tab]
  const { data: fetched, error } = useApi(url)
  const data = tab === 'export' ? [] : fetched
  const err = dlErr || error
  const download = async (kind) => {
    setErr('')
    try {
      const r = await fetch(`${BASE}/export/${kind}`, { headers: { Authorization: `Bearer ${getToken()}` } })
      if (!r.ok) throw new Error((await r.json()).error || 'Export failed')
      const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = `trackbill-${kind}.csv`; a.click()
    } catch (x) { setErr(x.message) }
  }
  const dated = ['gst', 'sales', 'purchase'].includes(tab)
  return (
    <>
      <div className="pagehead"><h1>Reports</h1>
        {dated && <div className="row"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 160 }} /><span className="muted">to</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 160 }} /></div>}</div>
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
          <div className="card tbl mb"><h3 style={{ padding: '16px 20px 0' }}>Tax summary</h3>
            <Table rows={[['Sales invoices', data.sales], ['Credit notes', data.creditNotes], ['Purchase bills', data.purchases], ['Debit notes', data.debitNotes]]}
              cols={[['Type', (r) => r[0]], ['Docs', (r) => r[1].count, 1], ['Taxable', (r) => inr(r[1].taxable), 1], ['CGST', (r) => inr(r[1].cgst), 1], ['SGST', (r) => inr(r[1].sgst), 1], ['IGST', (r) => inr(r[1].igst), 1], ['Total', (r) => inr(r[1].total), 1]]} /></div>
          <div className="grid g2 mb">
            <div className="card tbl"><h3 style={{ padding: '16px 20px 0' }}>Sales by GST rate</h3><Table rows={data.byRate} cols={[['Rate', (r) => r.rate + '%'], ['Taxable', (r) => inr(r.taxable), 1], ['Tax', (r) => inr(r.tax), 1]]} /></div>
            <div className="card tbl"><h3 style={{ padding: '16px 20px 0' }}>HSN summary</h3><Table rows={data.hsn} cols={[['HSN/SAC', (r) => r.hsn || '—'], ['Qty', (r) => r.qty, 1], ['Taxable', (r) => inr(r.taxable), 1], ['Tax', (r) => inr(r.tax), 1]]} /></div>
          </div>
          <div className="card tbl"><div className="row between" style={{ padding: '16px 20px 0' }}><h3 style={{ margin: 0 }}>B2B invoices (GSTR-1)</h3><button className="btn sm" onClick={() => csv('b2b-invoices', data.b2b)}>Export CSV</button></div>
            <Table rows={data.b2b} empty="No B2B invoices (customers with GSTIN) in this period."
              cols={[['Invoice', (r) => r.number], ['Date', (r) => fmtDate(r.date)], ['Customer', (r) => r.party_name], ['GSTIN', (r) => r.party_gstin], ['Taxable', (r) => inr(r.taxable), 1], ['Tax', (r) => inr(r.cgst + r.sgst + r.igst), 1], ['Total', (r) => inr(r.total), 1]]} />
            <p className="small muted" style={{ padding: '0 20px 14px', margin: 0 }}>B2C (no GSTIN): {data.b2c.count} invoices, taxable {inr(data.b2c.taxable)}, total {inr(data.b2c.total)}.</p></div>
        </>)}
      {data && (tab === 'sales' || tab === 'purchase') && (
        <div className="grid g2">
          <div className="card tbl"><h3 style={{ padding: '16px 20px 0' }}>By {tab === 'sales' ? 'customer' : 'vendor'}</h3>
            <Table rows={data.byParty} cols={[['Name', (r) => r.party_name || 'Walk-in'], ['Docs', (r) => r.count, 1], ['Taxable', (r) => inr(r.taxable), 1], ['Total', (r) => inr(r.total), 1], ['Paid', (r) => inr(r.paid), 1]]} /></div>
          <div className="card tbl"><h3 style={{ padding: '16px 20px 0' }}>Top items</h3>
            <Table rows={data.byItem} cols={[['Item', (r) => r.name], ['Qty', (r) => r.qty, 1], ['Taxable', (r) => inr(r.taxable), 1]]} /></div>
        </div>)}
      {data && (tab === 'recv' || tab === 'pay') && (
        <div className="card tbl">
          <Table rows={data} empty="Nothing outstanding." cols={[['Number', (r) => r.number], [tab === 'recv' ? 'Customer' : 'Vendor', (r) => r.party_name], ['Due', (r) => fmtDate(r.due_date)],
            ['Age', (r) => <span className={'badge ' + (r.overdueDays ? 'unpaid' : 'paid')}>{r.bucket}{r.overdueDays ? ` (${r.overdueDays}d)` : ''}</span>], ['Total', (r) => inr(r.total), 1], ['Balance', (r) => <b>{inr(r.balance)}</b>, 1]]}
            foot={<tfoot><tr><td colSpan={5} className="right"><b>Total outstanding</b></td><td className="right"><b>{inr(data.reduce((s, r) => s + r.balance, 0))}</b></td></tr></tfoot>} /></div>)}
      {tab === 'export' && (
        <div className="card"><h3>Download your data (CSV)</h3><p className="muted" style={{ marginTop: -6 }}>Opens in Excel or Google Sheets. Useful for backups and for your accountant.</p>
          <div className="row wrap">{[['customers', 'Customers'], ['vendors', 'Vendors'], ['items', 'Items'], ['invoices', 'Invoices'], ['purchase_bills', 'Purchase bills'], ['expenses', 'Expenses']].map(([k, l]) => <button key={k} className="btn" onClick={() => download(k)}><Icon name="download" /> {l}</button>)}</div></div>)}
      {data && tab === 'stock' && (
        <div className="card tbl">
          <Table rows={data} empty="No items yet." cols={[['Item', (r) => r.name], ['HSN', (r) => r.hsn || '—'], ['Stock', (r) => r.track_stock ? <span className={'badge ' + (r.stock <= r.min_stock ? 'unpaid' : 'paid')}>{r.stock} {r.unit}</span> : 'Service', 1], ['Purchase price', (r) => inr(r.purchase_price), 1], ['Stock value', (r) => r.track_stock ? inr(r.value) : '—', 1]]}
            foot={<tfoot><tr><td colSpan={4} className="right"><b>Total stock value</b></td><td className="right"><b>{inr(data.reduce((s, r) => s + (r.track_stock ? r.value : 0), 0))}</b></td></tr></tfoot>} /></div>)}
    </>
  )
}
