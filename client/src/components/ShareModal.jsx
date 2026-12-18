import { useEffect, useState } from 'react'
import { api } from '../api'
import Icon from './Icon'
import Modal from './Modal'
import { inr, fmtDate } from '../util'
import { invoiceReminder, waLink } from '../remind'

export default function ShareModal({ d, cfg, onClose, reminder = false }) {
  const [link, setLink] = useState(''), [err, setErr] = useState(''), [copied, setCopied] = useState(false)
  const [phone, setPhone] = useState(d.party_phone || ''), [email, setEmail] = useState(d.party_email || '')
  useEffect(() => { api.post(`/documents/${d.id}/share`).then((r) => setLink(`${window.location.origin}/share/${r.token}`)).catch((e) => setErr(e.message)) }, [d.id])
  const co = d.company.name
  const text = reminder ? invoiceReminder(d, co, link) : `Hello${d.party_name ? ' ' + d.party_name : ''}, here is your ${cfg.label.toLowerCase()} ${d.number} from ${co} dated ${fmtDate(d.date)} for ${inr(d.total)}.${cfg.payable && d.total - d.paid > 0.005 ? ` Balance due: ${inr(d.total - d.paid)}.` : ''}\nView: ${link}`
  const wa = waLink(phone, text)
  const mail = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`${cfg.title} ${d.number} from ${co}`)}&body=${encodeURIComponent(text)}`
  const gmail = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email)}&su=${encodeURIComponent(`${cfg.title} ${d.number} from ${co}`)}&body=${encodeURIComponent(text)}`
  const local = /^(localhost|127\.|192\.168\.|10\.)/.test(window.location.hostname)
  const [copiedMsg, setCopiedMsg] = useState(false), [sending, setSending] = useState(false), [sentTo, setSentTo] = useState('')
  const sendNow = async () => {
    setErr(''); setSentTo(''); setSending(true)
    try { await api.post(`/documents/${d.id}/email`, { to: email }); setSentTo(email) } catch (e) { setErr(e.message) } finally { setSending(false) }
  }
  const copyMsg = async () => { await navigator.clipboard.writeText(text); setCopiedMsg(true); setTimeout(() => setCopiedMsg(false), 1500) }
  const copy = async () => { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500) }
  const off = async () => { await api.del(`/documents/${d.id}/share`); onClose() }
  return (
    <Modal title={reminder ? `Remind about ${d.number}` : `Share ${d.number}`} onClose={onClose}>
      {err && <div className="alert err">{err}</div>}
      <p className="muted small" style={{ marginTop: -8 }}>Anyone with this link can view this document (no login). Turn the link off at any time.</p>
      {local && <div className="alert err">This link starts with “{window.location.host}”, so it only opens on this computer. Share from your live site (trackbill.onrender.com) to send it to customers.</div>}
      <div className="row mb"><input readOnly value={link} onFocus={(e) => e.target.select()} /><button className="btn" disabled={!link} onClick={copy}>{copied ? <><Icon name="check" /> Copied</> : 'Copy'}</button></div>
      <div className="grid g2">
        <div><label className="f">WhatsApp number</label><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit mobile" /></div>
        <div><label className="f">Email</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="customer@example.com" /></div>
        <a className={'btn primary' + (!link ? ' disabled' : '')} style={{ background: '#16a34a', borderColor: '#16a34a' }} href={link ? wa : undefined} target="_blank" rel="noreferrer">{reminder ? 'Send reminder on WhatsApp' : 'Send on WhatsApp'}</a>
        <a className="btn primary" href={link ? gmail : undefined} target="_blank" rel="noreferrer">Email with Gmail</a>
      </div>
      {!reminder && (
        <div className="row mt" style={{ alignItems: 'center' }}>
          <button type="button" className="btn" disabled={sending || !email} onClick={sendNow}><Icon name="share" /> {sending ? 'Sending…' : 'Send email from TrackBill'}</button>
          {sentTo ? <span className="small" style={{ color: 'var(--ok)' }}>Sent to {sentTo}. Replies go to your business email.</span> : <span className="small muted">Sends the link straight to the customer, no mail app needed.</span>}
        </div>)}
      <p className="small muted" style={{ marginBottom: 6 }}>WhatsApp not opening? <button type="button" className="btn sm" disabled={!link} onClick={copyMsg}>{copiedMsg ? 'Copied' : 'Copy message'}</button> and paste it into WhatsApp yourself.</p>
      <p className="small muted" style={{ marginBottom: 0 }}>No Gmail? <a href={link ? mail : undefined}>Open in your default mail app</a> instead.</p>
      <div className="row mt between"><button className="btn sm danger" onClick={off}>Turn link off</button><button className="btn" onClick={onClose}>Done</button></div>
    </Modal>
  )
}
