import { useCallback, useEffect, useState } from 'react'
import { t as tr, useLang } from '../i18n'
import DateInput from '../components/DateInput'
import { api } from '../api'
import Modal from '../components/Modal'
import DateRange from '../components/DateRange'
import { makeRange } from '../dateRange'
import ScanModal from '../components/ScanModal'
import { usePlan } from '../plan.js'
import Icon from '../components/Icon'
import { useAuth } from '../auth'
import { PAY_MODES, can, fmtDate, inr, today } from '../util'

const CATS = ['Rent', 'Salary', 'Electricity', 'Transport', 'Office supplies', 'Marketing', 'Repairs', 'Travel', 'Professional fees', 'General']

const blank = () => ({ date: today(), category: 'General', payee: '', amount: '', gst_amount: '', mode: 'Cash', notes: '' })

export default function Expenses() {
  useLang()
  const { has } = usePlan()
  const role = useAuth().me?.user.role
  const [scanning, setScanning] = useState(false), [scanWarn, setScanWarn] = useState([])
  const [rows, setRows] = useState(null), [f, setF] = useState(() => (new URLSearchParams(window.location.search).get('new') ? blank() : null)), [err, setErr] = useState('')
  const [rng, setRng] = useState(() => makeRange('all'))
  const load = useCallback(() => api.get(`/expenses?from=${rng.from}&to=${rng.to}`).then(setRows).catch((e) => setErr(e.message)), [rng.from, rng.to])
  useEffect(() => { load() }, [load])
  const save = async (e) => {
    e.preventDefault(); setErr('')
    try { await api.post('/expenses', f); setF(null); load() } catch (x) { setErr(x.message) }
  }
  const total = (rows || []).reduce((s, r) => s + r.amount, 0)
  const byCat = Object.entries((rows || []).reduce((m, r) => ({ ...m, [r.category]: (m[r.category] || 0) + r.amount }), {})).sort((a, b) => b[1] - a[1])
  return (
    <>
      <div className="pagehead"><h1>{tr('Expenses')}</h1><div className="row">{can(role, 'scanExpense') && has('scan') && <button className="btn" onClick={() => setScanning(true)}><Icon name="camera" /> {tr('Scan bill')}</button>}<button className="btn primary" onClick={() => { setScanWarn([]); setF(blank()) }}>{tr('+ Add expense')}</button></div></div>
      {err && !f && <div className="alert err">{err}</div>}
      <div className="mb"><DateRange value={rng} onChange={setRng} /></div>
      <div className="grid g4 mb">
        <div className="card stat"><span className="l">{tr('Total expenses')}</span><span className="v">{inr(total)}</span></div>
        {byCat.slice(0, 3).map(([c, v]) => <div className="card stat" key={c}><span className="l">{c}</span><span className="v">{inr(v)}</span></div>)}
      </div>
      <div className="card tbl">
        {!rows ? <div className="empty">{tr('Loading…')}</div> : rows.length === 0 ? <div className="empty"><b>{tr('No expenses recorded')}</b>{tr('Track rent, salaries, travel and other business costs.')}</div> : (
          <table><thead><tr><th>{tr('Date')}</th><th>{tr('Category')}</th><th>{tr('Payee')}</th><th>{tr('Mode')}</th><th className="right">{tr('GST incl.')}</th><th className="right">{tr('Amount')}</th><th /></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.id}><td>{fmtDate(r.date)}</td><td>{r.category}<div className="small muted">{r.notes}</div></td><td>{r.payee || '—'}</td><td>{r.mode}</td><td className="right">{r.gst_amount ? inr(r.gst_amount) : '—'}</td><td className="right"><b>{inr(r.amount)}</b></td>
              <td className="right"><button className="btn sm danger" onClick={async () => { if (confirm('Delete this expense?')) { await api.del(`/expenses/${r.id}`); load() } }}>{tr('Delete')}</button></td></tr>)}</tbody></table>)}
      </div>
      {scanning && <ScanModal kind="expense" onClose={() => setScanning(false)} onResult={({ warnings, ...d }) => { setScanning(false); setScanWarn(warnings || []); setF({ ...blank(), ...Object.fromEntries(Object.entries(d).filter(([, v]) => v !== '')) }) }} />}
      {f && (
        <Modal title="Add expense" onClose={() => setF(null)}>
          <form className="grid g2" onSubmit={save}>
            {err && <div className="alert err" style={{ gridColumn: '1/-1' }}>{err}</div>}
            {scanWarn.length > 0 && <div className="alert info" style={{ gridColumn: '1/-1' }}><b>{tr('Filled from your scan.')}</b> Please check the values.{scanWarn.map((w, i) => <div key={i}>• {w}</div>)}</div>}
            <div><label className="f">{tr('Date')}</label><DateInput required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
            <div><label className="f">{tr('Category')}</label><select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></div>
            <div><label className="f">{tr('Total amount (₹)')}</label><input type="number" min="0.01" step="0.01" required autoFocus value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></div>
            <div><label className="f">{tr('of which GST (₹)')}</label><input type="number" min="0" step="0.01" value={f.gst_amount} onChange={(e) => setF({ ...f, gst_amount: e.target.value })} /></div>
            <div><label className="f">{tr('Paid to')}</label><input value={f.payee} onChange={(e) => setF({ ...f, payee: e.target.value })} /></div>
            <div><label className="f">{tr('Mode')}</label><select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>{PAY_MODES.map((m) => <option key={m}>{m}</option>)}</select></div>
            <div style={{ gridColumn: '1/-1' }}><label className="f">{tr('Notes')}</label><input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
            <div className="row" style={{ gridColumn: '1/-1', justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={() => setF(null)}>{tr('Cancel')}</button><button className="btn primary">{tr('Save expense')}</button></div>
          </form>
        </Modal>)}
    </>
  )
}
