import { useState } from 'react'
import { t as tr, tl, useLang } from '../i18n'
import { api } from '../api'
import Modal from './Modal'
import { STATES, validGstin } from '../util'

export default function PartyForm({ type, party, onClose, onSaved }) {
  useLang()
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
    <Modal title={tr(party?.id ? 'Edit' : 'Add') + ' ' + tl(label[0].toUpperCase() + label.slice(1))} onClose={onClose}>
      <form onSubmit={save} className="grid g2">
        {err && <div className="alert err" style={{ gridColumn: '1/-1' }}>{err}</div>}
        <div style={{ gridColumn: '1/-1' }}><label className="f">{tr('Business / person name *')}</label><input required autoFocus value={f.name} onChange={set('name')} /></div>
        <div><label className="f">{tr('Contact person')}</label><input value={f.contact_person} onChange={set('contact_person')} /></div>
        <div><label className="f">{tr('GSTIN')}</label><input value={f.gstin} onChange={set('gstin')} maxLength={15} placeholder={tr('Optional for B2C')} /></div>
        <div><label className="f">{tr('Phone')}</label><input value={f.phone} onChange={set('phone')} /></div>
        <div><label className="f">{tr('Email')}</label><input type="email" value={f.email} onChange={set('email')} /></div>
        <div style={{ gridColumn: '1/-1' }}><label className="f">{tr('Address')}</label><input value={f.address} onChange={set('address')} /></div>
        <div><label className="f">{tr('City')}</label><input value={f.city} onChange={set('city')} /></div>
        <div><label className="f">{tr('State (place of supply)')}</label>
          <select value={f.state} onChange={set('state')}><option value="">{tr('Select state')}</option>{STATES.map((s) => <option key={s}>{s}</option>)}</select></div>
        <div className="row" style={{ gridColumn: '1/-1', justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>{tr('Cancel')}</button><button className="btn primary" disabled={busy}>{tr('Save')} {tl(label[0].toUpperCase() + label.slice(1))}</button></div>
      </form>
    </Modal>
  )
}
