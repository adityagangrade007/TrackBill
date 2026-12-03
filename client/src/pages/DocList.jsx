import { useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { useApi, useDebounced } from '../useApi'
import { DOCS, inr, fmtDate, today } from '../util'

export default function DocList() {
  const { type } = useParams()
  const cfg = DOCS[type]
  const [q, setQ] = useState(''), [status, setStatus] = useState('')
  const dq = useDebounced(q)
  const { data: rows, error: err } = useApi(cfg ? `/documents?type=${type}&q=${encodeURIComponent(dq)}${status ? `&status=${status}` : ''}` : '/me')
  if (!cfg) return <Navigate to="/app" replace />
  const statuses = cfg.payable ? ['unpaid', 'partial', 'paid'] : cfg.statuses || []
  const total = (rows || []).reduce((s, r) => s + r.total, 0)
  return (
    <>
      <div className="pagehead"><h1>{cfg.plural}</h1><Link className="btn primary" to={`/app/d/${type}/new`}>+ New {cfg.label.toLowerCase()}</Link></div>
      {err && <div className="alert err">{err}</div>}
      <div className="toolbar">
        <input placeholder="Search number or party…" value={q} onChange={(e) => setQ(e.target.value)} />
        {statuses.length > 0 && <select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{statuses.map((s) => <option key={s}>{s}</option>)}</select>}
      </div>
      <div className="card tbl">
        {!rows ? <div className="empty">Loading…</div> : rows.length === 0 ? <div className="empty"><b>No {cfg.plural.toLowerCase()} yet</b><Link to={`/app/d/${type}/new`}>Create your first {cfg.label.toLowerCase()}</Link></div> : (
          <table><thead><tr><th>Number</th><th>{cfg.party === 'vendor' ? 'Vendor' : 'Customer'}</th><th>Date</th>{cfg.payable && <th>Due</th>}<th className="right">Total</th>{cfg.payable && <th className="right">Balance</th>}<th>Status</th></tr></thead>
            <tbody>{rows.map((r) => {
              const overdue = cfg.payable && r.status !== 'paid' && r.due_date && r.due_date < today()
              return (<tr key={r.id}><td><Link to={`/app/d/${type}/${r.id}`}><b>{r.number}</b></Link></td><td>{r.party_name || '—'}</td><td>{fmtDate(r.date)}</td>
                {cfg.payable && <td style={overdue ? { color: 'var(--bad)', fontWeight: 600 } : undefined}>{fmtDate(r.due_date)}</td>}
                <td className="right">{inr(r.total)}</td>{cfg.payable && <td className="right">{inr(r.total - r.paid)}</td>}<td><span className={'badge ' + r.status}>{r.status}</span></td></tr>)
            })}</tbody>
            <tfoot><tr><td colSpan={cfg.payable ? 4 : 3} className="right"><b>Total</b></td><td className="right"><b>{inr(total)}</b></td><td colSpan={cfg.payable ? 2 : 1} /></tr></tfoot></table>)}
      </div>
    </>
  )
}
