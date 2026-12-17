import { useState } from 'react'
import Modal from './Modal'
import DateInput from './DateInput'
import { api } from '../api'

// Super admin: set a business's plan and optional end date.
export default function PlanModal({ target, onClose, onSaved }) {
  const [plan, setPlan] = useState(target.plan), [until, setUntil] = useState(target.plan_until || ''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const name = target.company || target.email
  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try { await api.post(`/admin/businesses/${target.id}/plan`, { plan, until: plan === 'free' ? null : until || null }); onSaved(`${name} is now on the ${plan[0].toUpperCase() + plan.slice(1)} plan.`) } catch (x) { setErr(x.message); setBusy(false) }
  }
  return (
    <Modal title="Change plan" onClose={onClose}>
      <form onSubmit={submit}>
        <p className="muted" style={{ marginTop: -8 }}>Set the plan for <b>{name}</b>.</p>
        {err && <div className="alert err">{err}</div>}
        <label>Plan</label>
        <select value={plan} onChange={(e) => setPlan(e.target.value)}><option value="free">Free</option><option value="business">Business</option><option value="pro">Pro</option></select>
        {plan !== 'free' && (<><label className="mt">Active until (optional)</label><DateInput value={until} onChange={(e) => setUntil(e.target.value)} /><div className="small muted" style={{ marginTop: 4 }}>Leave empty for no end date. After this date the business goes back to Free.</div></>)}
        <div className="row mt" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>Save plan</button></div>
      </form>
    </Modal>
  )
}
