import { useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth'
import Icon from './Icon'
import Modal from './Modal'
import { STATES, validGstin } from '../util'

const SCHEMES = [['gst', 'GST'], ['composition', 'Composition scheme'], ['nongst', 'Non-GST']]

export default function GstSetup() {
  const { me, refresh } = useAuth()
  const [scheme, setScheme] = useState('gst'), [gstin, setGstin] = useState(me.company.gstin || ''), [state, setState] = useState(me.company.state || '')
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const go = async () => {
    setErr('')
    const g = gstin.trim().toUpperCase()
    if (scheme !== 'nongst' && g.length !== 15) return setErr('GSTIN must have 15 characters. If you are not registered, choose Non-GST.')
    if (!validGstin(g)) return setErr('GSTIN format looks invalid (e.g. 29ABCDE1234F1Z5)')
    if (!state) return setErr('Select your business state')
    setBusy(true)
    try { await api.put('/company', { ...me.company, gst_scheme: scheme, gstin: scheme === 'nongst' ? '' : g, state }); await refresh() } catch (x) { setErr(x.message); setBusy(false) }
  }
  return (
    <Modal title="Configure GST to start" onClose={() => {}} closable={false}>
      <p className="muted" style={{ marginTop: -8 }}>Enter your GSTIN and pick your scheme. If you are not registered for GST yet, leave GSTIN empty and choose Non-GST.</p>
      {err && <div className="alert err">{err}</div>}
      <div className="row mb">{SCHEMES.map(([k, l]) => <button key={k} type="button" className={'btn ' + (scheme === k ? 'primary' : '')} style={{ flex: 1 }} onClick={() => setScheme(k)}>{l}</button>)}</div>
      <div className="grid g2">
        <div><label className="f">GSTIN {scheme === 'nongst' && '(not needed)'}</label><input disabled={scheme === 'nongst'} maxLength={15} value={gstin} onChange={(e) => setGstin(e.target.value)} placeholder="15 characters" /></div>
        <div><label className="f">Business state</label><select value={state} onChange={(e) => setState(e.target.value)}><option value="">Select state</option>{STATES.map((s) => <option key={s}>{s}</option>)}</select></div>
      </div>
      {scheme !== 'gst' && <div className="alert info mt" style={{ marginBottom: 0 }}>No GST will be charged on your documents{scheme === 'composition' ? ' (invoices are issued as Bill of Supply)' : ''}.</div>}
      <div className="row mt" style={{ justifyContent: 'flex-end' }}><button className="btn primary" disabled={busy} onClick={go}><Icon name="check" /> Start</button></div>
    </Modal>
  )
}
