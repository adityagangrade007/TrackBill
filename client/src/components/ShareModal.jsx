import { useEffect, useState } from 'react'
import { api } from '../api'
import Icon from './Icon'
import Modal from './Modal'
import { inr, fmtDate } from '../util'

export default function ShareModal({ d, cfg, onClose }) {
  const [link, setLink] = useState(''), [err, setErr] = useState(''), [copied, setCopied] = useState(false)
  const [phone, setPhone] = useState(d.party_phone || ''), [email, setEmail] = useState(d.party_email || '')
  useEffect(() => { api.post(`/documents/${d.id}/share`).then((r) => setLink(`${window.location.origin}/share/${r.token}`)).catch((e) => setErr(e.message)) }, [d.id])
  const co = d.company.name
  const text = `Hello${d.party_name ? ' ' + d.party_name : ''}, here is your ${cfg.label.toLowerCase()} ${d.number} from ${co} dated ${fmtDate(d.date)} for ${inr(d.total)}.${cfg.payable && d.total - d.paid > 0.005 ? ` Balance due: ${inr(d.total - d.paid)}.` : ''}\nView: ${link}`
  const digits = phone.replace(/\D/g, '')
  const wa = `https://wa.me/${digits.length === 10 ? '91' + digits : digits}?text=${encodeURIComponent(text)}`
  const mail = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`${cfg.title} ${d.number} from ${co}`)}&body=${encodeURIComponent(text)}`
  const copy = async () => { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500) }
  const off = async () => { await api.del(`/documents/${d.id}/share`); onClose() }
  return (
    <Modal title={`Share ${d.number}`} onClose={onClose}>
      {err && <div className="alert err">{err}</div>}
      <p className="muted small" style={{ marginTop: -8 }}>Anyone with this link can view this document (no login). Turn the link off at any time.</p>
      <div className="row mb"><input readOnly value={link} onFocus={(e) => e.target.select()} /><button className="btn" disabled={!link} onClick={copy}>{copied ? <><Icon name="check" /> Copied</> : 'Copy'}</button></div>
      <div className="grid g2">
        <div><label className="f">WhatsApp number</label><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit mobile" /></div>
        <div><label className="f">Email</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="customer@example.com" /></div>
        <a className={'btn primary' + (!link ? ' disabled' : '')} style={{ background: '#16a34a', borderColor: '#16a34a' }} href={link ? wa : undefined} target="_blank" rel="noreferrer">Send on WhatsApp</a>
        <a className="btn primary" href={link ? mail : undefined}>Open in email app</a>
      </div>
      <div className="row mt between"><button className="btn sm danger" onClick={off}>Turn link off</button><button className="btn" onClick={onClose}>Done</button></div>
    </Modal>
  )
}
