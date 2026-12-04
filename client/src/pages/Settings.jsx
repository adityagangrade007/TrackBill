import { useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth'
import PasswordInput from '../components/PasswordInput'
import Team from './Team'
import { DOCS, STATES, validGstin } from '../util'

const SCHEMES = { gst: 'GST registered', composition: 'Composition scheme', nongst: 'Non-GST' }

function Company() {
  const { me, refresh } = useAuth()
  const [f, setF] = useState(me.company)
  const [msg, setMsg] = useState(''), [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const logo = (e) => {
    const file = e.target.files[0]
    if (!file) return
    if (file.size > 400000) return setErr('Logo must be under 400 KB')
    const r = new FileReader(); r.onload = () => setF((p) => ({ ...p, logo: r.result })); r.readAsDataURL(file)
  }
  const save = async (e) => {
    e.preventDefault(); setMsg(''); setErr('')
    if (!validGstin(f.gstin)) return setErr('GSTIN looks invalid (15 characters, e.g. 29ABCDE1234F1Z5)')
    try { await api.put('/company', { ...f, gstin: f.gstin.trim().toUpperCase() }); await refresh(); setMsg('Business details saved.') } catch (x) { setErr(x.message) }
  }
  return (
    <form onSubmit={save} className="card" style={{ maxWidth: 820 }}>
      {msg && <div className="alert ok">{msg}</div>}{err && <div className="alert err">{err}</div>}
      <div className="grid g2">
        <div style={{ gridColumn: '1/-1' }} className="row">
          {f.logo ? <img src={f.logo} alt="Logo" style={{ height: 56, maxWidth: 160, objectFit: 'contain', border: '1px solid var(--line)', borderRadius: 8, padding: 4 }} /> : <div className="muted small">No logo yet</div>}
          <label className="btn sm" style={{ cursor: 'pointer' }}>Upload logo<input type="file" accept="image/png,image/jpeg,image/svg+xml" hidden onChange={logo} /></label>
          {f.logo && <button type="button" className="btn sm danger" onClick={() => setF({ ...f, logo: '' })}>Remove</button>}
        </div>
        <div><label className="f">Business name *</label><input required value={f.name} onChange={set('name')} /></div>
        <div><label className="f">GST scheme</label><select value={f.gst_scheme || 'gst'} onChange={set('gst_scheme')}>{Object.entries(SCHEMES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label className="f">GSTIN</label><input value={f.gstin} maxLength={15} disabled={f.gst_scheme === 'nongst'} onChange={set('gstin')} /></div>
        <div><label className="f">State *</label><select required value={f.state} onChange={set('state')}><option value="">Select state</option>{STATES.map((s) => <option key={s}>{s}</option>)}</select></div>
        <div style={{ gridColumn: '1/-1' }}><label className="f">Address</label><input value={f.address} onChange={set('address')} /></div>
        <div><label className="f">City</label><input value={f.city} onChange={set('city')} /></div>
        <div><label className="f">Pincode</label><input value={f.pincode} onChange={set('pincode')} /></div>
        <div><label className="f">Phone</label><input value={f.phone} onChange={set('phone')} /></div>
        <div><label className="f">Email</label><input type="email" value={f.email} onChange={set('email')} /></div>
        <div style={{ gridColumn: '1/-1' }}><label className="f">Bank details (shown on invoices)</label><textarea rows="3" placeholder={'Bank name, A/C no, IFSC, UPI ID'} value={f.bank_details} onChange={set('bank_details')} /></div>
        <div style={{ gridColumn: '1/-1' }}><label className="f">Default terms &amp; conditions</label><textarea rows="3" value={f.terms} onChange={set('terms')} /></div>
      </div>
      <div className="row mt" style={{ justifyContent: 'flex-end' }}><button className="btn primary">Save changes</button></div>
    </form>
  )
}

function Documents() {
  const { me, refresh } = useAuth()
  const [ds, setDs] = useState(() => { try { return JSON.parse(me.company.doc_settings || '{}') } catch { return {} } })
  const [msg, setMsg] = useState(''), [err, setErr] = useState('')
  const set = (t, k, v) => setDs({ ...ds, [t]: { ...(ds[t] || {}), [k]: v } })
  const save = async (e) => {
    e.preventDefault(); setMsg(''); setErr('')
    try { await api.put('/company', { ...me.company, doc_settings: ds }); await refresh(); setMsg('Document settings saved.') } catch (x) { setErr(x.message) }
  }
  return (
    <form onSubmit={save} style={{ maxWidth: 900 }} className="grid">
      {msg && <div className="alert ok">{msg}</div>}{err && <div className="alert err">{err}</div>}
      <p className="muted" style={{ margin: 0 }}>Numbers look like <b>PREFIX/26-27/0001</b>. Leave a field empty to use the default. “Next number” can only move numbering forward, never create duplicates.</p>
      {Object.entries(DOCS).map(([t, c]) => (
        <div className="card" key={t}>
          <h3>{c.label}</h3>
          <div className="grid g4">
            <div><label className="f">Prefix</label><input maxLength={10} placeholder={t === 'invoice' ? 'INV' : ''} value={ds[t]?.prefix || ''} onChange={(e) => set(t, 'prefix', e.target.value)} /></div>
            <div><label className="f">Next number</label><input type="number" min="1" value={ds[t]?.next || ''} onChange={(e) => set(t, 'next', e.target.value)} /></div>
            {c.payable ? <div><label className="f">Default due days</label><input type="number" min="0" max="365" placeholder="15" value={ds[t]?.due_days ?? ''} onChange={(e) => set(t, 'due_days', e.target.value)} /></div> : <div />}
            <div style={{ gridColumn: '1/-1' }}><label className="f">Default terms &amp; conditions</label><input placeholder="Uses your business default if empty" value={ds[t]?.terms || ''} onChange={(e) => set(t, 'terms', e.target.value)} /></div>
          </div>
        </div>))}
      <div><button className="btn primary">Save document settings</button></div>
    </form>
  )
}

function Account() {
  const { me, refresh } = useAuth()
  const [name, setName] = useState(me.user.name), [pw, setPw] = useState({ current: '', next: '' })
  const [msg, setMsg] = useState(''), [err, setErr] = useState('')
  const run = async (fn, ok) => { setMsg(''); setErr(''); try { await fn(); setMsg(ok) } catch (x) { setErr(x.message) } }
  return (
    <div style={{ maxWidth: 560 }} className="grid">
      {msg && <div className="alert ok">{msg}</div>}{err && <div className="alert err">{err}</div>}
      <form className="card grid" onSubmit={(e) => { e.preventDefault(); run(async () => { await api.put('/account', { name }); await refresh() }, 'Profile updated.') }}>
        <h3>Your profile</h3>
        <div><label className="f">Email</label><input disabled value={me.user.email} /></div>
        <div><label className="f">Name</label><input required value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div><button className="btn primary">Save</button></div>
      </form>
      <form className="card grid" onSubmit={(e) => { e.preventDefault(); run(async () => { await api.post('/account/password', pw); setPw({ current: '', next: '' }) }, 'Password changed.') }}>
        <h3>Change password</h3>
        <div><label className="f">Current password</label><PasswordInput required value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></div>
        <div><label className="f">New password (min 6)</label><PasswordInput autoComplete="new-password" required minLength={6} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></div>
        <div><button className="btn primary">Change password</button></div>
      </form>
    </div>
  )
}

export default function Settings() {
  const { me } = useAuth()
  const role = me.user.role
  const tabs = [['company', 'Business profile', role === 'owner' || role === 'admin'], ['documents', 'Documents', role === 'owner' || role === 'admin'], ['team', 'Team & roles', role === 'owner' || role === 'admin'], ['account', 'Account', true]].filter((t) => t[2])
  const [tab, setTab] = useState(tabs[0][0])
  return (
    <>
      <div className="pagehead"><h1>Settings</h1></div>
      <div className="row mb">{tabs.map(([k, l]) => <button key={k} className={'btn sm ' + (tab === k ? 'primary' : '')} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'company' ? <Company /> : tab === 'team' ? <Team /> : tab === 'documents' ? <Documents /> : <Account />}
    </>
  )
}
