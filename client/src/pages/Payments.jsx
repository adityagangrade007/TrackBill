import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { DOCS, fmtDate, inr } from '../util'

export default function Payments() {
  const [rows, setRows] = useState(null)
  useEffect(() => { api.get('/payments').then(setRows) }, [])
  const received = (rows || []).filter((p) => DOCS[p.type].side === 'sales').reduce((s, p) => s + p.amount, 0)
  const paid = (rows || []).filter((p) => DOCS[p.type].side === 'purchase').reduce((s, p) => s + p.amount, 0)
  return (
    <>
      <div className="pagehead"><h1>Payments</h1></div>
      <div className="grid g3 mb">
        <div className="card stat ok"><span className="l">Total received</span><span className="v">{inr(received)}</span></div>
        <div className="card stat bad"><span className="l">Total paid out</span><span className="v">{inr(paid)}</span></div>
        <div className="card stat"><span className="l">Net</span><span className="v">{inr(received - paid)}</span></div>
      </div>
      <div className="card tbl">
        {!rows ? <div className="empty">Loading…</div> : rows.length === 0 ? <div className="empty"><b>No payments yet</b>Open an invoice and choose “Record payment”.</div> : (
          <table><thead><tr><th>Date</th><th>Document</th><th>Party</th><th>Mode</th><th>Reference</th><th className="right">Amount</th></tr></thead>
            <tbody>{rows.map((p) => {
              const inn = DOCS[p.type].side === 'sales'
              return <tr key={p.id}><td>{fmtDate(p.date)}</td><td><Link to={`/app/d/${p.type}/${p.document_id}`}>{p.number}</Link></td><td>{p.party_name}</td><td>{p.mode}</td><td>{p.reference || '—'}</td>
                <td className="right" style={{ color: inn ? 'var(--ok)' : 'var(--bad)', fontWeight: 600 }}>{inn ? '+' : '−'} {inr(p.amount)}</td></tr>
            })}</tbody></table>)}
      </div>
    </>
  )
}
