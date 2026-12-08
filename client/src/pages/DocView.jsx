import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import Modal from '../components/Modal'
import Icon from '../components/Icon'
import Paper from '../components/Paper'
import ShareModal from '../components/ShareModal'
import { useAuth } from '../auth'
import { DOCS, PAY_MODES, can, fmtDate, inr, today } from '../util'

export default function DocView() {
  const { type, id } = useParams()
  const cfg = DOCS[type]
  const nav = useNavigate()
  const role = useAuth().me?.user.role
  const [d, setD] = useState(null), [err, setErr] = useState(''), [msg, setMsg] = useState(''), [pay, setPay] = useState(null), [share, setShare] = useState(false)
  const load = useCallback(() => api.get(`/documents/${id}`).then(setD).catch((e) => setErr(e.message)), [id])
  useEffect(() => { load() }, [load])
  if (err && !d) return <div className="alert err">{err}</div>
  if (!d || !cfg || String(d.id) !== String(id)) return <div className="empty">Loading…</div>
  const co = d.company, balance = d.total - d.paid
  const run = async (fn, ok) => { setErr(''); setMsg(''); try { const r = await fn(); if (r?.id && r.type) setD((p) => ({ ...p, ...r })); if (ok) setMsg(ok); return r } catch (e) { setErr(e.message) } }
  const duplicate = async () => { const r = await run(() => api.post(`/documents/${id}/duplicate`)); if (r?.id) nav(`/app/d/${type}/${r.id}`) }
  const convert = async () => { const r = await run(() => api.post(`/documents/${id}/convert`)); if (r?.id) nav(`/app/d/${r.type}/${r.id}`) }
  const del = async () => {
    if (!confirm(`Delete ${d.number}? Stock changes will be reversed.`)) return
    if (await run(() => api.del(`/documents/${id}`))) nav(`/app/d/${type}`)
  }
  const einv = d.type === 'invoice'
  return (
    <>
      <div className="pagehead noprint">
        <div><Link to={`/app/d/${type}`} className="small"><Icon name="left" size={14} /> {cfg.plural}</Link><h1>{d.number}</h1></div>
        <div className="row wrap">
          <button className="btn" onClick={() => window.print()}><Icon name="printer" /> Print / PDF</button>
          {can(role, 'writeDoc') && <button className="btn" onClick={() => setShare(true)}><Icon name="share" /> Share</button>}
          {cfg.payable && balance > 0.005 && can(role, 'recordPayment') && <button className="btn primary" onClick={() => setPay({ amount: balance, date: today(), mode: 'Cash', reference: '' })}>Record payment</button>}
          {cfg.convert && d.status !== 'converted' && can(role, 'writeDoc') && <button className="btn primary" onClick={convert}>{cfg.convert}</button>}
          {einv && can(role, 'eInvoice') && <button className="btn" onClick={() => run(() => api.post(`/documents/${id}/einvoice`), 'E-invoice IRN generated (demo mode).')}>{d.irn ? <><Icon name="check" /> IRN generated</> : <><Icon name="filecheck" /> Generate e-invoice</>}</button>}
          {einv && can(role, 'eInvoice') && <button className="btn" onClick={() => run(() => api.post(`/documents/${id}/eway`), 'E-way bill generated (demo mode).')}>{d.eway_no ? <><Icon name="check" /> E-way generated</> : <><Icon name="truck" /> E-way bill</>}</button>}
          {can(role, 'writeDoc') && <button className="btn" onClick={duplicate}><Icon name="copy" /> Duplicate</button>}
          {d.status !== 'converted' && can(role, 'writeDoc') && <Link className="btn" to={`/app/d/${type}/${id}/edit`}>Edit</Link>}
          {can(role, 'deleteDoc') && <button className="btn danger" onClick={del}>Delete</button>}
        </div>
      </div>
      {err && <div className="alert err noprint">{err}</div>}
      {msg && <div className="alert ok noprint">{msg}</div>}
      {cfg.statuses && d.status !== 'converted' && can(role, 'writeDoc') && (
        <div className="row mb noprint"><span className="muted small">Status:</span>
          {cfg.statuses.map((s) => <button key={s} className={'btn sm ' + (d.status === s ? 'primary' : '')} onClick={() => run(() => api.patch(`/documents/${id}/status`, { status: s }))}>{s}</button>)}</div>)}

      <Paper d={d} cfg={cfg} co={co} balance={balance} />

      {cfg.payable && (
        <div className="card mt noprint" style={{ maxWidth: 900, margin: '16px auto 0' }}>
          <h3>Payments</h3>
          {d.payments.length === 0 ? <p className="muted" style={{ margin: 0 }}>No payments recorded.</p> : (
            <table><thead><tr><th>Date</th><th>Mode</th><th>Reference</th><th className="right">Amount</th><th /></tr></thead>
              <tbody>{d.payments.map((p) => (
                <tr key={p.id}><td>{fmtDate(p.date)}</td><td>{p.mode}</td><td>{p.reference || '—'}</td><td className="right">{inr(p.amount)}</td>
                  <td className="right">{can(role, 'removePayment') && <button className="btn sm danger" onClick={() => confirm('Remove this payment?') && run(() => api.del(`/payments/${p.id}`))}>Remove</button>}</td></tr>))}</tbody></table>)}
        </div>)}

      {share && <ShareModal d={d} cfg={cfg} onClose={() => setShare(false)} />}

      {pay && (
        <Modal title="Record payment" onClose={() => setPay(null)}>
          <form className="grid g2" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api.post(`/documents/${id}/payments`, pay), 'Payment recorded.')) setPay(null) }}>
            <div><label className="f">Amount (₹) — balance {inr(balance)}</label><input type="number" step="0.01" min="0.01" max={balance} required autoFocus value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></div>
            <div><label className="f">Date</label><input type="date" required value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></div>
            <div><label className="f">Mode</label><select value={pay.mode} onChange={(e) => setPay({ ...pay, mode: e.target.value })}>{PAY_MODES.map((m) => <option key={m}>{m}</option>)}</select></div>
            <div><label className="f">Reference / UTR</label><input value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></div>
            <div className="row" style={{ gridColumn: '1/-1', justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={() => setPay(null)}>Cancel</button><button className="btn primary">Save payment</button></div>
          </form>
        </Modal>)}
    </>
  )
}
