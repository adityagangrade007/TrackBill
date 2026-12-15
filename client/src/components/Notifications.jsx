import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import Icon from './Icon'

// Bell in the top bar. The server works out what needs attention (payments due or overdue, low stock, paused schedules);
// which ones you have read or dismissed is remembered in this browser, per person.
const ICON = { invoice_due: 'invoice', bill_due: 'inbox', low_stock: 'package', recurring_failed: 'repeat' }
const LEADS = [1, 3, 7, 15]
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } }
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* private mode: lasts for this visit only */ } }

export default function Notifications({ userId }) {
  const sk = `tb_notif_${userId}`, lk = `tb_notif_days_${userId}`
  const [items, setItems] = useState([]), [open, setOpen] = useState(false), [state, setState] = useState(() => load(sk, { read: [], gone: [] })), [days, setDays] = useState(() => load(lk, 3))
  const [failed, setFailed] = useState(false)
  const box = useRef(null), nav = useNavigate()
  const fetchNow = useCallback(() => api.get(`/notifications?days=${days}`).then((r) => { setItems(r); setFailed(false) }).catch(() => setFailed(true)), [days])
  useEffect(() => {
    fetchNow()
    const t = setInterval(fetchNow, 5 * 60 * 1000), f = () => document.visibilityState === 'visible' && fetchNow()
    document.addEventListener('visibilitychange', f)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', f) }
  }, [fetchNow])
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
          <div className="nf-foot small muted">Remind me about payments due within
            <select aria-label="Days ahead" value={days} onChange={(e) => setLead(Number(e.target.value))}>{LEADS.map((d) => <option key={d} value={d}>{d} day{d > 1 ? 's' : ''}</option>)}</select></div>
        </div>)}
    </div>
  )
}
