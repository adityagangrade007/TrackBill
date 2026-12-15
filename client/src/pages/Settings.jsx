import { useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth'
import PasswordInput from '../components/PasswordInput'
import Team from './Team'
import Icon from '../components/Icon'
import { THEMES, getAccent, getTheme, saveTheme } from '../theme'
import { DEFAULT_PREFIX, DOCS, STATES, fiscalYear, validGstin } from '../util'

const SCHEMES = { gst: 'GST registered', composition: 'Composition scheme', nongst: 'Non-GST' }

// Shrinks an uploaded picture so the logo stays small in the database and sharp enough on paper.
function fitLogo(file, max = 400) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpe?g|svg\+xml|webp)$/.test(file.type)) return reject(new Error('Use a PNG, JPG, WebP or SVG image'))
    if (file.size > 3_000_000) return reject(new Error('Image is too large (max 3 MB)'))
    const r = new FileReader()
    r.onerror = () => reject(new Error('Could not read that file'))
    r.onload = () => {
      if (file.type === 'image/svg+xml') return file.size > 400000 ? reject(new Error('SVG must be under 400 KB')) : resolve(r.result)
      const img = new Image()
      img.onerror = () => reject(new Error('That file is not a valid image'))
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas')
        c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k))
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
        resolve(c.toDataURL('image/png'))
      }
      img.src = r.result
    }
    r.readAsDataURL(file)
  })
}

function Appearance() {
  const { me, refresh } = useAuth()
  const manages = me.user.role === 'owner' || me.user.role === 'admin'
  const [theme, setTheme] = useState(getTheme), [accent, setAccent] = useState(getAccent)
  const [msg, setMsg] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const pick = (t) => { setTheme(t); saveTheme(t, accent) }
  const pickAccent = (a) => { setAccent(a); saveTheme(theme, a) }
  const saveLogo = async (logo) => {
    setMsg(''); setErr(''); setBusy(true)
    try { await api.put('/company', { ...me.company, logo }); await refresh(); setMsg(logo ? 'Logo updated. It now shows in the menu and on your invoices.' : 'Logo removed.') } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  const upload = async (e) => {
    const file = e.target.files[0]; e.target.value = ''
    if (!file) return
    try { await saveLogo(await fitLogo(file)) } catch (x) { setErr(x.message); setMsg('') }
  }
  const saveStamp = async (stamp) => {
    setMsg(''); setErr(''); setBusy(true)
    try { await api.put('/company', { ...me.company, stamp }); await refresh(); setMsg(stamp ? 'Stamp saved. It now appears on every invoice and other document.' : 'Stamp removed.') } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  const uploadStamp = async (e) => {
    const file = e.target.files[0]; e.target.value = ''
    if (!file) return
    try { await saveStamp(await fitLogo(file, 320)) } catch (x) { setErr(x.message); setMsg('') }
  }
  return (
    <div className="grid" style={{ maxWidth: 900 }}>
      {msg && <div className="alert ok">{msg}</div>}{err && <div className="alert err">{err}</div>}
      <div className="card">
        <h3>Theme</h3>
        <p className="muted small" style={{ marginTop: -6 }}>Pick the look you like. It is saved on this device, so each person on your team can choose their own. Invoices and printouts always stay black on white.</p>
        <div className="themes">
          {THEMES.map((t) => (
            <button type="button" key={t.id} className={'theme-card' + (theme === t.id ? ' on' : '')} onClick={() => pick(t.id)} aria-pressed={theme === t.id}>
              <div className="prev" style={{ background: t.bg }}><i style={{ background: t.side }} /><b><span style={{ background: t.brand, width: '60%' }} /><span style={{ background: t.id === 'dark' ? '#26334a' : '#d9dee7' }} /><span style={{ background: t.id === 'dark' ? '#26334a' : '#d9dee7', width: '75%' }} /></b></div>
              <b>{t.name}</b><div className="small muted">{t.note}</div>
              {theme === t.id && <span className="tick"><Icon name="check" size={13} /></span>}
            </button>
          ))}
        </div>
        <div className="row wrap mt" style={{ gap: 12 }}>
          <div><label className="f">Custom accent colour</label><div className="row"><input type="color" aria-label="Accent colour" value={accent || THEMES.find((t) => t.id === theme).brand} onChange={(e) => pickAccent(e.target.value)} />
            {accent && <button type="button" className="btn sm" onClick={() => pickAccent('')}>Reset to theme colour</button>}</div></div>
          <div className="small muted" style={{ maxWidth: 420, alignSelf: 'end' }}>Optional. Changes the buttons, links and highlights while keeping the rest of the theme.</div>
        </div>
      </div>
      <div className="card">
        <h3>Your logo</h3>
        <div className="logo-box">
          <div className="lg">{me.company.logo ? <img src={me.company.logo} alt="Your logo" /> : <span className="muted small">No logo yet</span>}</div>
          {manages ? (
            <div>
              <div className="row wrap">
                <label className={'btn' + (busy ? ' disabled' : '')} style={{ cursor: 'pointer' }}><Icon name="upload" /> {me.company.logo ? 'Change logo' : 'Upload logo'}<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={upload} disabled={busy} /></label>
                {me.company.logo && <button type="button" className="btn danger" disabled={busy} onClick={() => saveLogo('')}>Remove</button>}
              </div>
              <div className="small muted mt" style={{ marginBottom: 0 }}>PNG, JPG, WebP or SVG. A square or wide logo on a plain background works best. It replaces the TrackBill mark in the menu and appears on your invoices.</div>
            </div>
          ) : <div className="small muted">Only the owner or an admin can change the logo.</div>}
        </div>
      </div>
      <div className="card">
        <h3>Company stamp</h3>
        <div className="logo-box">
          <div className="lg" style={{ background: '#fff' }}>{me.company.stamp ? <img src={me.company.stamp} alt="Company stamp" /> : <span className="muted small">No stamp yet</span>}</div>
          {manages ? (
            <div>
              <div className="row wrap">
                <label className={'btn' + (busy ? ' disabled' : '')} style={{ cursor: 'pointer' }}><Icon name="upload" /> {me.company.stamp ? 'Change stamp' : 'Upload stamp'}<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={uploadStamp} disabled={busy} /></label>
                {me.company.stamp && <button type="button" className="btn danger" disabled={busy} onClick={() => saveStamp('')}>Remove</button>}
              </div>
              <div className="small muted mt" style={{ marginBottom: 0 }}>Your seal or signature stamp. It is printed above “Authorised signatory” on every invoice, quotation and other document, including shared links and PDFs. A PNG with a transparent background looks best.</div>
            </div>
          ) : <div className="small muted">Only the owner or an admin can change the stamp.</div>}
        </div>
      </div>
    </div>
  )
}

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
        <div style={{ gridColumn: '1/-1' }}><label className="f">UPI ID (adds a "scan to pay" QR on invoices)</label><input placeholder="yourname@okhdfcbank" value={f.upi_id || ''} onChange={set('upi_id')} /></div>
        <div style={{ gridColumn: '1/-1' }}><label className="f">Bank details (shown on invoices)</label><textarea rows="3" placeholder={'Bank name, A/C no, IFSC, UPI ID'} value={f.bank_details} onChange={set('bank_details')} /></div>
        <div style={{ gridColumn: '1/-1' }}><label className="f">Default terms &amp; conditions</label><textarea rows="3" value={f.terms} onChange={set('terms')} /></div>
      </div>
      <div className="row mt" style={{ justifyContent: 'flex-end' }}><button className="btn primary">Save changes</button></div>
    </form>
  )
}

const COMMON_DOCS = ['invoice', 'quotation', 'purchase_order']
const MORE_DOCS = Object.keys(DOCS).filter((t) => !COMMON_DOCS.includes(t))

function Documents() {
  const { me, refresh } = useAuth()
  const [ds, setDs] = useState(() => { try { return JSON.parse(me.company.doc_settings || '{}') } catch { return {} } })
  const customised = (t) => { const v = ds[t] || {}; return !!(v.prefix || v.next || v.terms || (v.due_days !== '' && v.due_days != null)) }
  const [showMore, setShowMore] = useState(() => MORE_DOCS.some(customised)) // open by default if one of the rarer types was already customised
  const [msg, setMsg] = useState(''), [err, setErr] = useState('')
  const set = (t, k, v) => setDs({ ...ds, [t]: { ...(ds[t] || {}), [k]: v } })
  const save = async (e) => {
    e.preventDefault(); setMsg(''); setErr('')
    try { await api.put('/company', { ...me.company, doc_settings: ds }); await refresh(); setMsg('Saved.') } catch (x) { setErr(x.message) }
  }
  const card = (t) => {
    const c = DOCS[t], v = ds[t] || {}
    const prefix = (v.prefix || DEFAULT_PREFIX[t]).toUpperCase()
    const num = Number(v.next) > 0 ? String(Number(v.next)).padStart(4, '0') : null
    return (
      <div className="card" key={t}>
        <h3>{c.label}</h3>
        <div className="grid g4">
          <div><label className="f">Prefix</label><input maxLength={10} placeholder={DEFAULT_PREFIX[t]} value={v.prefix || ''} onChange={(e) => set(t, 'prefix', e.target.value)} /></div>
          <div><label className="f">Next number</label><input type="number" min="1" placeholder="Automatic" value={v.next || ''} onChange={(e) => set(t, 'next', e.target.value)} /></div>
          {c.payable ? <div><label className="f">Default due days</label><input type="number" min="0" max="365" placeholder="15" value={v.due_days ?? ''} onChange={(e) => set(t, 'due_days', e.target.value)} /></div> : <div />}
          <div className="small muted" style={{ alignSelf: 'end', paddingBottom: 10 }}>Looks like <b>{prefix}/{fiscalYear()}/{num || '0001'}</b>{!num && ', or continues from your last one'}</div>
          <div style={{ gridColumn: '1/-1' }}><label className="f">Default terms &amp; conditions</label><input placeholder="Uses your business default if empty" value={v.terms || ''} onChange={(e) => set(t, 'terms', e.target.value)} /></div>
        </div>
      </div>
    )
  }
  return (
    <form onSubmit={save} style={{ maxWidth: 900 }} className="grid">
      {msg && <div className="alert ok">{msg}</div>}{err && <div className="alert err">{err}</div>}
      <div className="alert info" style={{ marginBottom: 0 }}>
        <b>Moving from another system or paper books?</b> Set <b>Next number</b> on your invoices to carry on your existing series, so GST invoice numbers stay unbroken. Numbers can only move forward, so duplicates are never created. Leave a field empty to use the default.
      </div>
      {COMMON_DOCS.map(card)}
      <div>
        <button type="button" className="btn" aria-expanded={showMore} onClick={() => setShowMore(!showMore)}>
          <Icon name={showMore ? 'up' : 'down'} size={15} /> {showMore ? 'Hide' : 'Show'} other document types ({MORE_DOCS.length})
        </button>
        <span className="small muted" style={{ marginLeft: 10 }}>{MORE_DOCS.map((t) => DOCS[t].plural.toLowerCase()).join(', ')}</span>
      </div>
      {showMore && MORE_DOCS.map(card)}
      <div><button className="btn primary">Save</button></div>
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
  const manages = role === 'owner' || role === 'admin'
  // the platform super admin issues no invoices, so numbering & terms does not apply to them
  const tabs = [['company', 'Business profile', manages], ['documents', 'Numbering & terms', manages && !me.user.superadmin], ['team', 'Team & roles', manages], ['appearance', 'Appearance', true], ['account', 'Account', true]].filter((t) => t[2])
  const [tab, setTab] = useState(tabs[0][0])
  return (
    <>
      <div className="pagehead"><h1>Settings</h1></div>
      <div className="row mb">{tabs.map(([k, l]) => <button key={k} className={'btn sm ' + (tab === k ? 'primary' : '')} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'company' ? <Company /> : tab === 'team' ? <Team /> : tab === 'documents' ? <Documents /> : tab === 'appearance' ? <Appearance /> : <Account />}
    </>
  )
}
