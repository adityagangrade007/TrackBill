import { useCallback, useEffect, useState } from 'react'
import DateInput from '../components/DateInput'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { t, useLang } from '../i18n'
import { api } from '../api'
import Modal from '../components/Modal'
import Icon from '../components/Icon'
import Paper from '../components/Paper'
import RecurringModal from '../components/RecurringModal'
import ShareModal from '../components/ShareModal'
import { useAuth } from '../auth'
import { usePaged, useDebounced } from '../useApi'
import { DOCS, PAY_MODES, can, fmtDate, inr, today } from '../util'
import { printPage } from '../native'

// Left-hand list of the same kind of document, so you can jump between them without going back to the list.
function DocRail({ type, cfg, current, stamp }) {
  const [q, setQ] = useState('')
  const dq = useDebounced(q)
  const { data: rows, total } = usePaged(`/documents?type=${type}&q=${encodeURIComponent(dq)}&v=${stamp}`, 0, 40)
  return (
    <aside className="docrail noprint">
      <div className="docrail-head"><b>{t(cfg.plural)}</b><Link to={`/app/d/${type}`} className="small">{t('View all')}</Link></div>
      <input placeholder={t('Search…')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${cfg.plural}`} />
      <div className="docrail-list">
        {!rows ? <div className="muted small" style={{ padding: 12 }}>{t('Loading…')}</div> : rows.length === 0 ? <div className="muted small" style={{ padding: 12 }}>{t('Nothing found')}</div> : rows.map((r) => (
          <Link key={r.id} to={`/app/d/${type}/${r.id}`} className={'docrail-item' + (String(r.id) === String(current) ? ' on' : '')} ref={(el) => { if (el && String(r.id) === String(current)) el.scrollIntoView({ block: 'nearest' }) }}>
            <div className="row between"><b>{r.number}</b><span>{inr(r.total)}</span></div>
            <div className="row between small muted"><span className="ell">{r.party_name || '—'}</span><span className={'badge ' + r.status}>{t(r.status)}</span></div>
            <div className="small muted">{fmtDate(r.date)}</div>
          </Link>))}
        {rows && total > rows.length && <div className="muted small" style={{ padding: 10 }}>Showing latest {rows.length}. Search or <Link to={`/app/d/${type}`}>view all</Link>.</div>}
      </div>
    </aside>
  )
}

export default function DocView() {
  useLang()
  const { type, id } = useParams()
  const cfg = DOCS[type]
  const nav = useNavigate()
  const role = useAuth().me?.user.role
  const [d, setD] = useState(null), [err, setErr] = useState(''), [msg, setMsg] = useState(''), [pay, setPay] = useState(null), [share, setShare] = useState(false), [remind, setRemind] = useState(false), [repeat, setRepeat] = useState(false)
  const load = useCallback(() => api.get(`/documents/${id}`).then(setD).catch((e) => setErr(e.message)), [id])
  useEffect(() => { load() }, [load])
  if (err && !d) return <div className="alert err">{err}</div>
  if (!d || !cfg || String(d.id) !== String(id)) return <div className="empty">{t('Loading…')}</div>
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
    <div className="docsplit">
      <DocRail type={type} cfg={cfg} current={id} stamp={`${d.paid}-${d.status}-${d.total}`} />
      <div className="docmain">
      <div className="pagehead noprint">
        <div><Link to={`/app/d/${type}`} className="small"><Icon name="left" size={14} /> {t(cfg.plural)}</Link><h1>{d.number}</h1></div>
        <div className="row wrap">
          <button className="btn" onClick={() => printPage()}><Icon name="printer" /> {t('Print / PDF')}</button>
          {can(role, 'writeDoc') && <button className="btn" onClick={() => setShare(true)}><Icon name="share" /> {t('Share')}</button>}
          {cfg.payable && cfg.party === 'customer' && balance > 0.005 && can(role, 'writeDoc') && <button className="btn" onClick={() => setRemind(true)}><Icon name="bell" /> {t('Remind')}</button>}
          {cfg.payable && balance > 0.005 && can(role, 'recordPayment') && <button className="btn primary" onClick={() => setPay({ amount: balance, date: today(), mode: 'Cash', reference: '' })}>{t('Record payment')}</button>}
          {cfg.convert && d.status !== 'converted' && can(role, 'writeDoc') && <button className="btn primary" onClick={convert}>{cfg.convert}</button>}
          {einv && can(role, 'eInvoice') && <button className="btn" onClick={() => run(() => api.post(`/documents/${id}/einvoice`), 'E-invoice IRN generated (demo mode).')}>{d.irn ? <><Icon name="check" /> IRN generated</> : <><Icon name="filecheck" /> {t('Generate e-invoice')}</>}</button>}
          {einv && can(role, 'eInvoice') && <button className="btn" onClick={() => run(() => api.post(`/documents/${id}/eway`), 'E-way bill generated (demo mode).')}>{d.eway_no ? <><Icon name="check" /> E-way generated</> : <><Icon name="truck" /> {t('E-way bill')}</>}</button>}
          {einv && can(role, 'manageRecurring') && <button className="btn" onClick={() => setRepeat(true)}><Icon name="repeat" /> {t('Repeat')}</button>}
          {can(role, 'writeDoc') && <button className="btn" onClick={duplicate}><Icon name="copy" /> {t('Duplicate')}</button>}
          {d.status !== 'converted' && can(role, 'writeDoc') && <Link className="btn" to={`/app/d/${type}/${id}/edit`}>{t('Edit')}</Link>}
          {can(role, 'deleteDoc') && <button className="btn danger" onClick={del}>{t('Delete')}</button>}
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
          <h3>{t('Payments')}</h3>
          {d.payments.length === 0 ? <p className="muted" style={{ margin: 0 }}>{t('No payments recorded.')}</p> : (
            <div className="tbl"><table><thead><tr><th>{t('Date')}</th><th>{t('Mode')}</th><th>{t('Reference')}</th><th className="right">{t('Amount')}</th><th /></tr></thead>
              <tbody>{d.payments.map((p) => (
                <tr key={p.id}><td>{fmtDate(p.date)}</td><td>{p.mode}</td><td>{p.reference || '—'}</td><td className="right">{inr(p.amount)}</td>
                  <td className="right">{can(role, 'removePayment') && <button className="btn sm danger" onClick={() => confirm('Remove this payment?') && run(() => api.del(`/payments/${p.id}`))}>{t('Remove')}</button>}</td></tr>))}</tbody></table></div>)}
        </div>)}

      {share && <ShareModal d={d} cfg={cfg} onClose={() => setShare(false)} />}
      {repeat && <RecurringModal d={d} onClose={() => setRepeat(false)} onDone={() => { setRepeat(false); nav('/app/recurring') }} />}
      {remind && <ShareModal reminder d={d} cfg={cfg} onClose={() => setRemind(false)} />}

      {pay && (
        <Modal title="Record payment" onClose={() => setPay(null)}>
          <form className="grid g2" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api.post(`/documents/${id}/payments`, pay), 'Payment recorded.')) setPay(null) }}>
            <div><label className="f">Amount (₹) — balance {inr(balance)}</label><input type="number" step="0.01" min="0.01" max={balance} required autoFocus value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></div>
            <div><label className="f">{t('Date')}</label><DateInput required min={today()} value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></div>
            <div><label className="f">{t('Mode')}</label><select value={pay.mode} onChange={(e) => setPay({ ...pay, mode: e.target.value })}>{PAY_MODES.map((m) => <option key={m}>{m}</option>)}</select></div>
            <div><label className="f">{t('Reference / UTR')}</label><input value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></div>
            <div className="row" style={{ gridColumn: '1/-1', justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={() => setPay(null)}>{t('Cancel')}</button><button className="btn primary">{t('Save payment')}</button></div>
          </form>
        </Modal>)}
      </div>
    </div>
  )
}
