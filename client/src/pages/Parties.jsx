import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useApi, useDebounced } from '../useApi'
import PartyForm from '../components/PartyForm'
import { inr } from '../util'

export default function Parties({ type }) {
  const [q, setQ] = useState(''), [edit, setEdit] = useState(null), [actionErr, setErr] = useState('')
  const label = type === 'vendor' ? 'Vendor' : 'Customer'
  const { data: rows, error, reload: load } = useApi(`/parties?type=${type}&q=${encodeURIComponent(useDebounced(q))}`)
  const err = actionErr || error
  const del = async (p) => {
    if (!confirm(`Delete ${p.name}?`)) return
    try { await api.del(`/parties/${p.id}`); load() } catch (e) { setErr(e.message) }
  }
  return (
    <>
      <div className="pagehead"><h1>{label}s</h1><button className="btn primary" onClick={() => setEdit({})}>+ Add {label.toLowerCase()}</button></div>
      {err && <div className="alert err">{err}</div>}
      <div className="toolbar"><input placeholder="Search name, GSTIN or phone…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="card tbl">
        {!rows ? <div className="empty">Loading…</div> : rows.length === 0 ? <div className="empty"><b>No {label.toLowerCase()}s found</b>Add your first {label.toLowerCase()} to start billing.</div> : (
          <table><thead><tr><th>Name</th><th>GSTIN</th><th>Contact</th><th>State</th><th className="right">{type === 'vendor' ? 'You owe' : 'Owes you'}</th><th /></tr></thead>
            <tbody>{rows.map((p) => (
              <tr key={p.id}><td><b>{p.name}</b><div className="small muted">{p.contact_person}</div></td><td>{p.gstin || '—'}</td>
                <td>{p.phone || '—'}<div className="small muted">{p.email}</div></td><td>{p.state || '—'}</td><td className="right">{inr(p.balance)}</td>
                <td className="right nowrap"><Link className="btn sm" to={`/app/parties/${p.id}/statement`}>Statement</Link> <button className="btn sm" onClick={() => setEdit(p)}>Edit</button> <button className="btn sm danger" onClick={() => del(p)}>Delete</button></td></tr>))}</tbody></table>)}
      </div>
      {edit && <PartyForm type={type} party={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load() }} />}
    </>
  )
}
