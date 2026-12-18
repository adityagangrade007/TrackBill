import { useState } from 'react'
import { Link } from 'react-router-dom'
import PlanModal from '../components/PlanModal'
import { useApi, useDebounced } from '../useApi'
import { fmtDate, inr0 } from '../util'

const NAMES = { free: 'Free', business: 'Business', pro: 'Pro' }

export default function AdminPlans() {
  const [q, setQ] = useState(''), [tab, setTab] = useState('all'), [box, setBox] = useState(null), [msg, setMsg] = useState('')
  const list = useApi(`/admin/businesses?q=${encodeURIComponent(useDebounced(q))}`)
  const pays = useApi('/admin/payments')
  const rows = list.data || []
  const count = (k) => rows.filter((b) => b.plan === k).length
  const shown = tab === 'all' ? rows : rows.filter((b) => b.plan === tab)
  const paid = (pays.data || []).filter((p) => p.status === 'paid')
  return (
    <>
      <div className="pagehead"><h1>Plans</h1></div>
      {(list.error || pays.error) && <div className="alert err">{list.error || pays.error}</div>}
      {msg && <div className="alert ok">{msg}</div>}
      <div className="statgrid mb">
        {['free', 'business', 'pro'].map((k) => <div key={k} className="card stat"><span className="l">{NAMES[k]}</span><span className="v">{count(k)}</span><span className="small muted">{count(k) === 1 ? 'business' : 'businesses'}</span></div>)}
        <div className="card stat"><span className="l">Paid so far</span><span className="v">{inr0(paid.reduce((t, p) => t + p.amount, 0))}</span><span className="small muted">{paid.length} payment{paid.length === 1 ? '' : 's'}</span></div>
      </div>
      <div className="toolbar">
        <div className="row wrap">{['all', 'free', 'business', 'pro'].map((k) => <button key={k} className={'btn sm ' + (tab === k ? 'primary' : '')} onClick={() => setTab(k)}>{k === 'all' ? 'All' : NAMES[k]}</button>)}</div>
        <input placeholder="Search business, owner or email…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="card tbl">
        {!list.data ? <div className="empty">Loading…</div> : shown.length === 0 ? <div className="empty"><b>No businesses on this plan</b></div> : (
          <table><thead><tr><th>Business</th><th>Owner</th><th>Current plan</th><th>Valid until</th><th className="right">Team</th><th className="right">Docs</th><th /></tr></thead>
            <tbody>{shown.map((b) => (
              <tr key={b.id}><td><b>{b.company || '—'}</b>{b.disabled ? <span className="badge unpaid" style={{ marginLeft: 6 }}>suspended</span> : null}</td><td>{b.owner_name}<div className="small muted">{b.email}</div></td>
                <td><span className={'planpill ' + b.plan}>{NAMES[b.plan]}</span></td>
                <td>{b.plan === 'free' ? <span className="muted">—</span> : b.plan_until ? fmtDate(b.plan_until) : <span className="muted">No end date</span>}</td>
                <td className="right">{b.team}</td><td className="right">{b.documents}</td>
                <td className="right nowrap"><Link className="btn sm" to={`/app/admin/activity?user=${b.id}`}>History</Link> <button className="btn sm" onClick={() => setBox(b)}>Change plan</button></td></tr>))}</tbody></table>)}
      </div>
      <h3 className="mt">Recent payments</h3>
      <div className="card tbl">
        {!pays.data ? <div className="empty">Loading…</div> : pays.data.length === 0 ? <div className="empty"><b>No payments yet</b></div> : (
          <table><thead><tr><th>Date</th><th>Business</th><th>Plan</th><th className="right">Amount</th><th>Status</th><th>Payment ID</th></tr></thead>
            <tbody>{pays.data.map((p) => (
              <tr key={p.id}><td>{fmtDate((p.paid_at || p.created_at || '').slice(0, 10))}</td><td><b>{p.company || '—'}</b><div className="small muted">{p.email}</div></td><td>{NAMES[p.plan]}</td><td className="right">{inr0(p.amount)}</td>
                <td><span className={'badge ' + (p.status === 'paid' ? 'paid' : 'unpaid')}>{p.status}</span></td><td className="small muted">{p.payment_id || '—'}</td></tr>))}</tbody></table>)}
      </div>
      {box && <PlanModal target={box} onClose={() => setBox(null)} onSaved={(m) => { setBox(null); setMsg(m); list.reload(); pays.reload() }} />}
    </>
  )
}
