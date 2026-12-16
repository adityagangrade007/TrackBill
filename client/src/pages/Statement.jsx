import { useEffect, useState } from 'react'
import DateInput from '../components/DateInput'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api'
import Icon from '../components/Icon'
import { fmtDate, inr } from '../util'
import { printPage } from '../native'

const fyStart = () => { const d = new Date(); return `${d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1}-04-01` }

export default function Statement() {
  const { id } = useParams()
  const [from, setFrom] = useState(fyStart()), [to, setTo] = useState(() => new Date().toISOString().slice(0, 10))
  const [d, setD] = useState(null), [err, setErr] = useState('')
  useEffect(() => { api.get(`/parties/${id}/statement?from=${from}&to=${to}`).then(setD).catch((e) => setErr(e.message)) }, [id, from, to])
  if (err) return <div className="alert err">{err}</div>
  if (!d) return <div className="empty">Loading…</div>
  const sales = d.party.type === 'customer', co = d.company
  return (
    <>
      <div className="pagehead noprint">
        <div><Link to={sales ? '/app/customers' : '/app/vendors'} className="small"><Icon name="left" size={14} /> {sales ? 'Customers' : 'Vendors'}</Link><h1>Statement</h1></div>
        <div className="row wrap"><DateInput value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 160 }} /><span className="muted">to</span><DateInput value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 160 }} />
          <button className="btn" onClick={() => printPage()}><Icon name="printer" /> Print / PDF</button></div>
      </div>
      <div className="paper">
        <div className="row between" style={{ alignItems: 'flex-start' }}>
          <div>{co.logo && <img src={co.logo} alt="" style={{ height: 48, display: 'block', marginBottom: 8 }} />}<b style={{ fontSize: 17 }}>{co.name}</b>
            <div className="small muted">{[co.address, co.city, co.state].filter(Boolean).join(', ')}</div>{co.gstin && <div className="small">GSTIN: {co.gstin}</div>}</div>
          <div className="right"><h2 style={{ fontSize: 22 }}>ACCOUNT STATEMENT</h2><div className="small muted">{fmtDate(from)} – {fmtDate(to)}</div></div>
        </div>
        <hr style={{ border: 0, borderTop: '1px solid var(--line)', margin: '18px 0' }} />
        <div className="mb"><div className="muted small">{sales ? 'CUSTOMER' : 'VENDOR'}</div><b style={{ fontSize: 16 }}>{d.party.name}</b>
          <div className="small muted">{[d.party.address, d.party.city, d.party.state].filter(Boolean).join(', ')}</div>{d.party.gstin && <div className="small">GSTIN: {d.party.gstin}</div>}</div>
        <div style={{ overflow: 'auto' }}>
          <table><thead><tr><th>Date</th><th>Type</th><th>Reference</th><th className="right">{sales ? 'Billed' : 'Billed'}</th><th className="right">Paid / credit</th><th className="right">Balance</th></tr></thead>
            <tbody>
              <tr><td colSpan={5}><i>Opening balance</i></td><td className="right">{inr(d.opening)}</td></tr>
              {d.rows.map((r) => (
                <tr key={r.kind + r.id}><td>{fmtDate(r.date)}</td><td>{r.kind}</td><td>{r.kind === 'Payment' ? r.ref : <Link to={`/app/d/${r.doc_type}/${r.doc_id}`}>{r.ref}</Link>}</td>
                  <td className="right">{r.debit ? inr(r.debit) : ''}</td><td className="right">{r.credit ? inr(r.credit) : ''}</td><td className="right">{inr(r.balance)}</td></tr>))}
              {d.rows.length === 0 && <tr><td colSpan={6} className="center muted">No transactions in this period.</td></tr>}
            </tbody>
            <tfoot><tr><td colSpan={3} className="right"><b>Totals</b></td><td className="right"><b>{inr(d.totalDebit)}</b></td><td className="right"><b>{inr(d.totalCredit)}</b></td><td className="right"><b>{inr(d.closing)}</b></td></tr></tfoot></table>
        </div>
        <div className="totals mt" style={{ width: 320 }}><div className="grand"><span>{sales ? 'Amount due from you' : 'Amount we owe you'}</span><span>{inr(d.closing)}</span></div></div>
      </div>
    </>
  )
}
