import { useState } from 'react'
import { api } from '../api'
import Modal from '../components/Modal'
import DateInput from '../components/DateInput'
import PasswordInput from '../components/PasswordInput'
import { useApi, useDebounced } from '../useApi'
import { fmtDate, inr0 } from '../util'

export default function Admin() {
  const [q, setQ] = useState(''), [reset, setReset] = useState(null), [planBox, setPlanBox] = useState(null), [msg, setMsg] = useState(''), [actionErr, setErr] = useState('')
  const stats = useApi('/admin/stats')
  const list = useApi(`/admin/businesses?q=${encodeURIComponent(useDebounced(q))}`)
  const err = actionErr || stats.error || list.error
  const s = stats.data
  const run = async (fn, ok) => {
    setErr(''); setMsg('')
    try { await fn(); setMsg(ok); list.reload(); stats.reload(); return true } catch (e) { setErr(e.message); return false }
  }
  const toggle = (b) => {
    const suspend = !b.disabled
    if (suspend && !confirm(`Suspend ${b.company || b.email}? They and their team will be logged out and blocked.`)) return
    run(() => api.post(`/admin/businesses/${b.id}/suspend`, { suspended: suspend }), suspend ? 'Business suspended.' : 'Business reactivated.')
  }
  return (
    <>
      <div className="pagehead"><h1>Platform admin</h1></div>
      {err && <div className="alert err">{err}</div>}
      {msg && <div className="alert ok">{msg}</div>}
      {s && (
        <div className="statgrid mb">
          <div className="card stat"><span className="l">Businesses</span><span className="v">{s.businesses}</span><span className="small muted">{s.signupsLast7} new in 7 days</span></div>
          <div className="card stat"><span className="l">Active (30 days)</span><span className="v">{s.activeLast30}</span><span className="small muted">created a document</span></div>
          <div className="card stat"><span className="l">Invoices</span><span className="v">{s.invoices}</span><span className="small muted">{inr0(s.invoiceValue)} billed</span></div>
          <div className="card stat"><span className="l">Team members</span><span className="v">{s.teamMembers}</span></div>
          <div className="card stat bad"><span className="l">Suspended</span><span className="v">{s.suspended}</span></div>
        </div>)}
      <div className="toolbar"><input placeholder="Search business, owner, email or GSTIN…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="card tbl">
        {!list.data ? <div className="empty">Loading…</div> : list.data.length === 0 ? <div className="empty"><b>No businesses found</b></div> : (
          <table><thead><tr><th>Business</th><th>Owner</th><th>GSTIN / State</th><th className="right">Team</th><th className="right">Docs</th><th>Last activity</th><th>Joined</th><th>Plan</th><th>Status</th><th /></tr></thead>
            <tbody>{list.data.map((b) => (
              <tr key={b.id}><td><b>{b.company || '—'}</b></td><td>{b.owner_name}<div className="small muted">{b.email}</div></td>
                <td>{b.gstin || '—'}<div className="small muted">{b.state}</div></td><td className="right">{b.team}</td><td className="right">{b.documents}</td>
                <td>{fmtDate(b.last_activity)}</td><td>{fmtDate(b.created_at)}</td>
                <td><select value={b.plan} onChange={(e) => setPlanBox({ id: b.id, name: b.company || b.email, plan: e.target.value, until: b.plan === e.target.value ? b.plan_until || '' : '' })} aria-label={`Plan for ${b.company || b.email}`}><option value="free">Free</option><option value="business">Business</option><option value="pro">Pro</option></select>{b.plan_until && <div className="small muted">until {fmtDate(b.plan_until)}</div>}</td>
                <td><span className={'badge ' + (b.disabled ? 'unpaid' : 'paid')}>{b.disabled ? 'suspended' : 'active'}</span></td>
                <td className="right nowrap"><button className="btn sm" onClick={() => setReset({ id: b.id, email: b.email, password: '' })}>Reset password</button> <button className={'btn sm ' + (b.disabled ? '' : 'danger')} onClick={() => toggle(b)}>{b.disabled ? 'Reactivate' : 'Suspend'}</button></td></tr>))}</tbody></table>)}
      </div>
      {planBox && (
        <Modal title="Change plan" onClose={() => setPlanBox(null)}>
          <form onSubmit={async (e) => { e.preventDefault(); const p = planBox; if (await run(() => api.post(`/admin/businesses/${p.id}/plan`, { plan: p.plan, until: p.plan === 'free' ? null : p.until || null }), `${p.name} is now on the ${p.plan} plan.`)) setPlanBox(null) }}>
            <p className="muted" style={{ marginTop: -8 }}>Set the plan for <b>{planBox.name}</b>.</p>
            <label>Plan</label>
            <select value={planBox.plan} onChange={(e) => setPlanBox({ ...planBox, plan: e.target.value })}><option value="free">Free</option><option value="business">Business</option><option value="pro">Pro</option></select>
            {planBox.plan !== 'free' && (<><label className="mt">Active until (optional)</label><DateInput value={planBox.until} onChange={(e) => setPlanBox({ ...planBox, until: e.target.value })}/><div className="small muted" style={{ marginTop: 4 }}>Leave empty for no end date. After this date the business goes back to Free.</div></>)}
            <div className="row mt" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={() => setPlanBox(null)}>Cancel</button><button className="btn primary">Save plan</button></div>
          </form>
        </Modal>
      )}
      {reset && (
        <Modal title="Reset password" onClose={() => setReset(null)}>
          <form onSubmit={async (e) => { e.preventDefault(); if (await run(() => api.post(`/admin/users/${reset.id}/reset-password`, { password: reset.password }), `Password reset for ${reset.email}. Share the temporary password with them securely.`)) setReset(null) }}>
            <p className="muted" style={{ marginTop: -8 }}>Set a temporary password for <b>{reset.email}</b> (min 8 characters). Ask them to change it under Settings → Account after logging in.</p>
            <label className="f">Temporary password</label>
            <PasswordInput autoComplete="new-password" required minLength={8} autoFocus value={reset.password} onChange={(e) => setReset({ ...reset, password: e.target.value })} />
            <div className="row mt" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={() => setReset(null)}>Cancel</button><button className="btn primary">Reset password</button></div>
          </form>
        </Modal>)}
    </>
  )
}
