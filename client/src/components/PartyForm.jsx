import { useState } from 'react'
import { api } from '../api'
import Modal from './Modal'
import { STATES, validGstin } from '../util'

export default function PartyForm({ type, party, onClose, onSaved }) {
  const [f, setF] = useState({ name: '', contact_person: '', gstin: '', phone: '', email: '', address: '', city: '', state: '', ...party })
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async (e) => {
    e.preventDefault(); setErr('')
    if (!validGstin(f.gstin)) return setErr('GSTIN looks invalid (15 characters, e.g. 29ABCDE1234F1Z5)')
    setBusy(true)
    try {
      const body = { ...f, gstin: f.gstin.trim().toUpperCase(), type }
      onSaved(party?.id ? await api.put(`/parties/${party.id}`, body) : await api.post('/parties', body))
    } catch (x) { setErr(x.message); setBusy(false) }
  }
  const label = type === 'vendor' ? 'vendor' : 'customer'
  return (
    <Modal title={(party?.id ? 'Edit ' : 'Add ') + label} onClose={onClose}>
      <form onSubmit={save} className="grid g2">
        {err && <div className="alert err" style={{ gridColumn: '1/-1' }}>{err}</div>}
        <div style={{ gridColumn: '1/-1' }}><label className="f">Business / person name *</label><input required autoFocus value={f.name} onChange={set('name')} /></div>
        <div><label className="f">Contact person</label><input value={f.contact_person} onChange={set('contact_person')} /></div>
        <div><label className="f">GSTIN</label><input value={f.gstin} onChange={set('gstin')} maxLength={15} placeholder="Optional for B2C" /></div>
        <div><label className="f">Phone</label><input value={f.phone} onChange={set('phone')} /></div>
        <div><label className="f">Email</label><input type="email" value={f.email} onChange={set('email')} /></div>
        <div style={{ gridColumn: '1/-1' }}><label className="f">Address</label><input value={f.address} onChange={set('address')} /></div>
        <div><label className="f">City</label><input value={f.city} onChange={set('city')} /></div>
        <div><label className="f">State (place of supply)</label>
          <select value={f.state} onChange={set('state')}><option value="">Select state</option>{STATES.map((s) => <option key={s}>{s}</option>)}</select></div>
        <div className="row" style={{ gridColumn: '1/-1', justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>Save {label}</button></div>
      </form>
    </Modal>
  )
}
