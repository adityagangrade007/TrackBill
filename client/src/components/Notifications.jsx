import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import Icon from './Icon'
import { openLive } from '../live'
import { disablePush, enablePush, pushStatus } from '../push'

// Bell in the top bar. The server works out what needs attention (payments due or overdue, low stock, paused schedules);
// which ones you have read or dismissed is remembered in this browser, per person.
const ICON = { invoice_due: 'invoice', bill_due: 'inbox', low_stock: 'package', recurring_failed: 'repeat' }
const LEADS = [1, 3, 7, 15]
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } }
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* private mode: lasts for this visit only */ } }

export default function Notifications({ userId }) {
  const sk = `tb_notif_${userId}`, lk = `tb_notif_days_${userId}`
  const [items, setItems] = useState([]), [open, setOpen] = useState(false), [state, setState] = useState(() => load(sk, { read: [], gone: [] })), [days, setDays] = useState(() => load(lk, 3))
  const [failed, setFailed] = useState(false), [toasts, setToasts] = useState([]), [ps, setPs] = useState('off'), [pmsg, setPmsg] = useState('')
  const box = useRef(null), nav = useNavigate()
  const fetchNow = useCallback(() => api.get(`/notifications?days=${days}`).then((r) => { setItems(r); setFailed(false) }).catch(() => setFailed(true)), [days])
  useEffect(() => {
    fetchNow()
    const t = setInterval(fetchNow, 5 * 60 * 1000), f = () => document.visibilityState === 'visible' && fetchNow()
    document.addEventListener('visibilitychange', f)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', f) }
  }, [fetchNow])
  // instant updates: when a teammate changes something, refresh the list and show a small pop-up
  const timer = useRef(null)
  useEffect(() => openLive((ev) => {
    if (ev.type !== 'activity') return
    clearTimeout(timer.current); timer.current = setTimeout(fetchNow, 800)
    if (ev.actor_id !== userId) {
      const id = Date.now() + Math.random()
      setToasts((t) => [...t.slice(-2), { id, text: ev.text }])
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 7000)
    }
  }), [fetchNow, userId])
  useEffect(() => { pushStatus().then(setPs).catch(() => setPs('unsupported')) }, [])
  const togglePush = async () => {
    setPmsg('')
    try {
      if (ps === 'on') { await disablePush(); setPs('off'); setPmsg('Alerts turned off on this device.') }
      else { await enablePush(); setPs('on'); await api.post('/push/test'); setPmsg('Alerts are on. A test notification was sent.') }
    } catch (e) { setPmsg(e.message); setPs(await pushStatus().catch(() => 'off')) }
  }
  useEffect(() => {
    if (!open) return
    const away = (e) => box.current && !box.current.contains(e.target) && setOpen(false)
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc) }
  }, [open])
  const update = (next) => { setState(next); save(sk, next) }
  const shown = items.filter((n) => !state.gone.includes(n.key))
  const unread = shown.filter((n) => !state.read.includes(n.key))
  const go = (n) => { update({ ...state, read: [...new Set([...state.read, n.key])] }); setOpen(false); nav(n.link) }
  const dismiss = (n) => update({ read: state.read, gone: [...new Set([...state.gone, n.key])] })
  const readAll = () => update({ ...state, read: [...new Set([...state.read, ...shown.map((n) => n.key)])] })
  const clearAll = () => update({ read: state.read, gone: [...new Set([...state.gone, ...shown.map((n) => n.key)])] })
  const setLead = (d) => { setDays(d); save(lk, d) }
  return (
    <div className="qc nf" ref={box}>
      {toasts.length > 0 && (
        <div className="toasts noprint" role="status" aria-live="polite">{toasts.map((t) => (
          <div key={t.id} className="toast"><Icon name="bell" size={16} /><span>{t.text}</span><button type="button" className="xbtn" aria-label="Dismiss" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}><Icon name="x" size={14} /></button></div>))}</div>)}
      <button className="btn sm nf-btn" aria-haspopup="menu" aria-expanded={open} aria-label={unread.length ? `Notifications, ${unread.length} new` : 'Notifications'} title="Notifications" onClick={(e) => { e.stopPropagation(); setOpen(!open); if (!open) fetchNow() }}>
        <Icon name="bell" size={17} />{unread.length > 0 && <span className="nf-dot">{unread.length > 9 ? '9+' : unread.length}</span>}
      </button>
      {open && (
        <div className="qc-menu nf-menu" role="menu">
          <button type="button" className="xbtn qc-x" aria-label="Close notifications" onClick={() => setOpen(false)}><Icon name="x" size={16} /></button>
          <div className="nf-head"><b>Notifications</b>
            {shown.length > 0 && <span className="row" style={{ gap: 4 }}>{unread.length > 0 && <button type="button" className="btn sm ghost" onClick={readAll}>Mark all read</button>}<button type="button" className="btn sm ghost" onClick={clearAll}>Clear all</button></span>}
          </div>
          {failed && <div className="alert err" style={{ margin: '6px 8px' }}>Could not load notifications.</div>}
          {shown.length === 0 && !failed ? <div className="nf-empty"><Icon name="check" size={22} /><b>You are all caught up</b><span className="small muted">Overdue and soon-due payments and low stock will appear here.</span></div> : (
            <div className="nf-list">{shown.map((n) => {
              const isRead = state.read.includes(n.key)
              return (
                <div key={n.key} className={'nf-item ' + n.severity + (isRead ? ' read' : '')}>
                  <button type="button" className="nf-main" onClick={() => go(n)}>
                    <span className="nf-ic"><Icon name={ICON[n.type] || 'bell'} size={16} /></span>
                    <span className="nf-tx"><b>{n.title}</b><span className="small muted">{n.body}</span></span>
                  </button>
                  <button type="button" className="xbtn nf-x" aria-label="Dismiss" title="Dismiss" onClick={() => dismiss(n)}><Icon name="x" size={14} /></button>
                </div>)
            })}</div>)}
          {ps !== 'unsupported' && (
            <div className="nf-push small">
              {ps === 'denied' ? <span className="muted">Notifications are blocked for this site. Allow them in your browser settings to get alerts when TrackBill is closed.</span> : (
                <><span className="muted">Alerts on this device, even when TrackBill is closed</span>
                  <button type="button" className={'btn sm' + (ps === 'on' ? '' : ' primary')} onClick={togglePush}>{ps === 'on' ? 'Turn off' : 'Turn on'}</button></>)}
              {pmsg && <div className="muted" style={{ flexBasis: '100%' }}>{pmsg}</div>}
            </div>)}
          <div className="nf-foot small muted">Remind me about payments due within
            <select aria-label="Days ahead" value={days} onChange={(e) => setLead(Number(e.target.value))}>{LEADS.map((d) => <option key={d} value={d}>{d} day{d > 1 ? 's' : ''}</option>)}</select></div>
        </div>)}
    </div>
  )
}
