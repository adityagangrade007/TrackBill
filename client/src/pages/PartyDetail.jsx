import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import Icon from '../components/Icon'
import PartyForm from '../components/PartyForm'
import Modal from '../components/Modal'
import { balanceReminder, waLink } from '../remind'
import { useApi } from '../useApi'
import { useAuth } from '../auth'
import { DOCS, can, fmtDate, inr } from '../util'

export default function PartyDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const me = useAuth().me, role = me?.user.role
  const { data: d, error, reload } = useApi(`/parties/${id}/overview`)
  const [edit, setEdit] = useState(false), [tab, setTab] = useState(''), [rem, setRem] = useState(null), [actionErr, setErr] = useState('')
  if (error) return <div className="alert err">{error}</div>
  if (!d) return <div className="empty">Loading…</div>
  const { party: p, stats: s } = d, co = me?.company.name || 'us'
  const sales = p.type === 'customer', back = sales ? '/app/customers' : '/app/vendors'
  const mainType = sales ? 'invoice' : 'purchase_bill'
  const types = [...new Set(d.documents.map((x) => x.type))]
  const docs = tab ? d.documents.filter((x) => x.type === tab) : d.documents
  const del = async () => {
    if (!confirm(`Delete ${p.name}?`)) return
    try { await api.del(`/parties/${p.id}`); nav(back) } catch (e) { setErr(e.message) }
  }
  const address = [p.address, p.city, p.state].filter(Boolean).join(', ')
  return (
    <>
      <div className="pagehead">
        <div><Link to={back} className="small"><Icon name="left" size={14} /> {sales ? 'Customers' : 'Vendors'}</Link><h1>{p.name}</h1></div>
        <div className="row wrap">
          {can(role, 'writeDoc') && <Link className="btn primary" to={`/app/d/${mainType}/new?party=${p.id}`}><Icon name="plus" /> New {DOCS[mainType].label.toLowerCase()}</Link>}
          {sales && s.balance > 0.005 && can(role, 'writeDoc') && <button className="btn" onClick={() => setRem({ phone: p.phone || '', text: balanceReminder(p, d.documents.filter((x) => x.type === 'invoice' && x.total - x.paid > 0.005), s.balance, co) })}><Icon name="bell" /> Send reminder</button>}
          <Link className="btn" to={`/app/parties/${p.id}/statement`}>Statement</Link>
          {can(role, 'writeParty') && <button className="btn" onClick={() => setEdit(true)}>Edit</button>}
          {can(role, 'deleteParty') && <button className="btn danger" onClick={del}>Delete</button>}
        </div>
      </div>
      {actionErr && <div className="alert err">{actionErr}</div>}
      <div className="statgrid mb">
        <div className={'card stat ' + (s.balance > 0 ? 'bad' : '')}><span className="l">{sales ? 'Owes you' : 'You owe'}</span><span className="v">{inr(s.balance)}</span></div>
        <div className="card stat"><span className="l">Total {sales ? 'billed' : 'bought'}</span><span className="v">{inr(s.billed)}</span></div>
        <div className="card stat ok"><span className="l">{sales ? 'Received' : 'Paid'}</span><span className="v">{inr(s.paid)}</span></div>
        <div className={'card stat ' + (s.overdue > 0 ? 'bad' : '')}><span className="l">Overdue</span><span className="v">{inr(s.overdue)}</span></div>
      </div>
      <div className="grid g2 mb">
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Details</h3>
          <dl className="kv">
            <dt>Contact person</dt><dd>{p.contact_person || '—'}</dd>
            <dt>Phone</dt><dd>{p.phone ? <a href={`tel:${p.phone}`}>{p.phone}</a> : '—'}</dd>
            <dt>Email</dt><dd>{p.email ? <a href={`mailto:${p.email}`}>{p.email}</a> : '—'}</dd>
            <dt>GSTIN</dt><dd>{p.gstin || '—'}</dd>
            <dt>Address</dt><dd>{address || '—'}</dd>
          </dl>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Summary</h3>
          <dl className="kv">
            <dt>Documents</dt><dd>{s.documents}</dd>
            <dt>Last activity</dt><dd>{s.last_date ? fmtDate(s.last_date) : '—'}</dd>
            <dt>{sales ? 'Customer' : 'Vendor'} since</dt><dd>{p.created_at ? fmtDate(p.created_at.slice(0, 10)) : '—'}</dd>
          </dl>
        </div>
      </div>
      <div className="card tbl mb">
        <div className="row" style={{ padding: '14px 16px', gap: 8, flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0, marginRight: 8 }}>Documents</h3>
          <button className={'btn sm' + (!tab ? ' primary' : '')} onClick={() => setTab('')}>All ({d.documents.length})</button>
          {types.map((t) => <button key={t} className={'btn sm' + (tab === t ? ' primary' : '')} onClick={() => setTab(t)}>{DOCS[t].plural}</button>)}
        </div>
        {docs.length === 0 ? <div className="empty"><b>No documents yet</b>Create the first one with the button above.</div> : (
          <table><thead><tr><th>Number</th><th>Type</th><th>Date</th><th>Due</th><th className="right">Total</th><th className="right">Balance</th><th>Status</th></tr></thead>
            <tbody>{docs.map((x) => (
              <tr key={x.id}><td><Link to={`/app/d/${x.type}/${x.id}`}>{x.number}</Link></td><td>{DOCS[x.type].label}</td><td>{fmtDate(x.date)}</td><td>{x.due_date ? fmtDate(x.due_date) : '—'}</td>
                <td className="right">{inr(x.total)}</td><td className="right">{DOCS[x.type].payable ? inr(x.total - x.paid) : '—'}</td><td><span className={'badge ' + x.status}>{x.status}</span></td></tr>))}</tbody></table>)}
      </div>
      {d.payments.length > 0 && (
        <div className="card tbl">
          <div style={{ padding: '14px 16px' }}><h3 style={{ margin: 0 }}>Payments</h3></div>
          <table><thead><tr><th>Date</th><th>Document</th><th>Mode</th><th>Reference</th><th className="right">Amount</th></tr></thead>
            <tbody>{d.payments.map((x) => <tr key={x.id}><td>{fmtDate(x.date)}</td><td><Link to={`/app/d/${x.type}/${x.document_id}`}>{x.number}</Link></td><td>{x.mode}</td><td>{x.reference || '—'}</td><td className="right">{inr(x.amount)}</td></tr>)}</tbody></table>
        </div>
      )}
      {rem && (
        <Modal title={`Remind ${p.name}`} onClose={() => setRem(null)}>
          <label className="f">WhatsApp number</label><input value={rem.phone} onChange={(e) => setRem({ ...rem, phone: e.target.value })} placeholder="10-digit mobile" />
          <label className="f mt">Message (you can edit it)</label><textarea rows="7" value={rem.text} onChange={(e) => setRem({ ...rem, text: e.target.value })} />
          <div className="row mt" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => setRem(null)}>Cancel</button>
            <a className={'btn primary' + (rem.phone.replace(/\D/g, '').length < 10 ? ' disabled' : '')} style={{ background: '#16a34a', borderColor: '#16a34a' }} href={rem.phone.replace(/\D/g, '').length < 10 ? undefined : waLink(rem.phone, rem.text)} target="_blank" rel="noreferrer">Send on WhatsApp</a>
          </div>
        </Modal>)}
      {edit && <PartyForm type={p.type} party={p} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); reload() }} />}
    </>
  )
}
