import { useState } from 'react'
import DateInput from './DateInput'
import { api } from '../api'
import Modal from './Modal'
import { FREQ, today } from '../util'

const plus = (date, freq) => {
  const d = new Date(date + 'T00:00:00Z')
  if (freq === 'weekly') d.setUTCDate(d.getUTCDate() + 7)
  else { const day = d.getUTCDate(), m = { monthly: 1, quarterly: 3, yearly: 12 }[freq]; d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + m); d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())) }
  return d.toISOString().slice(0, 10)
}

// "Repeat this invoice": creates a schedule from an existing invoice.
export default function RecurringModal({ d, onClose, onDone }) {
  const gap = d.due_date ? Math.max(0, Math.round((Date.parse(d.due_date) - Date.parse(d.date)) / 864e5)) : ''
  const [f, setF] = useState({ frequency: 'monthly', next_date: plus(d.date, 'monthly'), end_date: '', due_days: gap, name: d.party_name || '' })
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setErr('')
    try { await api.post('/recurring', { ...f, source_id: d.id, end_date: f.end_date || null }); onDone() } catch (x) { setErr(x.message); setBusy(false) }
  }
  return (
    <Modal title={`Repeat ${d.number}`} onClose={onClose}>
      <form onSubmit={save} className="grid g2">
        {err && <div className="alert err" style={{ gridColumn: '1/-1' }}>{err}</div>}
        <p className="muted small" style={{ gridColumn: '1/-1', margin: '-6px 0 0' }}>A new invoice with the same customer and items is created automatically on each date. It is saved as unpaid, and you can find it in your invoices and the Activity log.</p>
        <div style={{ gridColumn: '1/-1' }}><label className="f">Name</label><input value={f.name} onChange={set('name')} placeholder="e.g. Office rent – Metro Stores" /></div>
        <div><label className="f">Repeat</label><select value={f.frequency} onChange={(e) => setF({ ...f, frequency: e.target.value, next_date: plus(d.date, e.target.value) })}>{Object.entries(FREQ).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label className="f">Next invoice on</label><DateInput required min={today()} value={f.next_date} onChange={set('next_date')} /></div>
        <div><label className="f">Stop after (optional)</label><DateInput value={f.end_date} min={f.next_date} onChange={set('end_date')} /></div>
        <div><label className="f">Payment due after (days)</label><input type="number" min="0" max="365" value={f.due_days} onChange={set('due_days')} placeholder="none" /></div>
        <div className="row" style={{ gridColumn: '1/-1', justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>Start repeating</button></div>
      </form>
    </Modal>
  )
}
