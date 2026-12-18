import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useApi, useDebounced } from '../useApi'
import { fmtDate, inr0 } from '../util'

const NAMES = { free: 'Free', business: 'Business', pro: 'Pro' }
const KINDS = [['', 'All events'], ['joined', 'Sign-ups'], ['paid', 'Payments'], ['renewed', 'Renewals'], ['admin_change', 'Changed by admin'], ['expired', 'Expired'], ['suspended', 'Suspended'], ['reactivated', 'Reactivated']]
const BADGE = { joined: 'plain', paid: 'paid', renewed: 'paid', admin_change: 'partial', expired: 'unpaid', suspended: 'unpaid', reactivated: 'paid' }
const when = (s) => {
  const d = new Date(String(s).replace(' ', 'T') + 'Z')
  return Number.isNaN(d.getTime()) ? s : { day: fmtDate(d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })), time: d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) }
}
function describe(e) {
  const p = (k) => NAMES[k] || k || '—'
  switch (e.kind) {
    case 'joined': return `Signed up on the ${p(e.to_plan)} plan`
    case 'paid': return `Paid ${inr0(e.amount)} for the ${p(e.to_plan)} plan${e.until ? `, valid until ${fmtDate(e.until)}` : ''}`
    case 'renewed': return `Renewed the ${p(e.to_plan)} plan for ${inr0(e.amount)}${e.until ? `, now valid until ${fmtDate(e.until)}` : ''}`
    case 'admin_change': return `Plan changed from ${p(e.from_plan)} to ${p(e.to_plan)}${e.until ? `, until ${fmtDate(e.until)}` : e.to_plan !== 'free' ? ', no end date' : ''}`
    case 'expired': return `${p(e.from_plan)} plan ended${e.until ? ` on ${fmtDate(e.until)}` : ''}; back on Free`
    case 'suspended': return 'Account suspended'
    case 'reactivated': return 'Account reactivated'
    default: return e.kind
  }
}
const BY = { admin: 'Platform admin', owner: 'Business owner', system: 'Automatic' }

export default function AdminActivity() {
  const [sp, setSp] = useSearchParams()
  const user = sp.get('user') || ''
  const [kind, setKind] = useState(''), [q, setQ] = useState('')
  const list = useApi(`/admin/plan-events?kind=${kind}&user=${user}&q=${encodeURIComponent(useDebounced(q))}`)
  const rows = list.data || []
  const who = user && rows[0] ? rows[0].company || rows[0].email : ''
  return (
    <>
      <div className="pagehead"><h1>Subscription activity</h1></div>
      {list.error && <div className="alert err">{list.error}</div>}
      <p className="muted" style={{ marginTop: -8 }}>Every sign-up, payment, plan change, expiry and suspension, newest first. Times are in India time.</p>
      <div className="toolbar">
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Event type">{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <input placeholder="Search business, owner or email…" value={q} onChange={(e) => setQ(e.target.value)} />
        {user && <button className="btn sm" onClick={() => setSp({})}>Showing only {who || 'one business'} ✕</button>}
      </div>
      <div className="card tbl">
        {!list.data ? <div className="empty">Loading…</div> : rows.length === 0 ? <div className="empty"><b>No activity found</b></div> : (
          <table><thead><tr><th>When</th><th>Business</th><th>Event</th><th>Plan now</th><th>By</th></tr></thead>
            <tbody>{rows.map((e) => { const w = when(e.created_at); return (
              <tr key={e.id}><td className="nowrap">{w.day}<div className="small muted">{w.time}</div></td>
                <td><Link to={`/app/admin/activity?user=${e.user_id}`}><b>{e.company || '—'}</b></Link><div className="small muted">{e.email}</div></td>
                <td><span className={'badge ' + BADGE[e.kind]}>{(KINDS.find((k) => k[0] === e.kind) || [0, e.kind])[1]}</span><div>{describe(e)}</div>{e.kind === 'paid' || e.kind === 'renewed' ? <div className="small muted">Payment ID {e.note || '—'}</div> : null}</td>
                <td><span className={'planpill ' + e.current_plan}>{NAMES[e.current_plan]}</span>{e.current_plan !== 'free' && e.current_until ? <div className="small muted">until {fmtDate(e.current_until)}</div> : null}</td>
                <td>{BY[e.actor] || e.actor}</td></tr>) })}</tbody></table>)}
      </div>
    </>
  )
}
