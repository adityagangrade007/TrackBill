import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth'
import Modal from '../components/Modal'
import PasswordInput from '../components/PasswordInput'
import { ROLE_INFO } from '../util'


export default function Team() {
  const { me } = useAuth()
  const [rows, setRows] = useState(null), [f, setF] = useState(null), [err, setErr] = useState('')
  const load = useCallback(() => api.get('/users').then(setRows).catch((e) => setErr(e.message)), [])
  useEffect(() => { load() }, [load])
  const add = async (e) => {
    e.preventDefault(); setErr('')
    try { await api.post('/users', f); setF(null); load() } catch (x) { setErr(x.message) }
  }
  const roles = me.user.role === 'owner' ? ['admin', 'accountant', 'staff', 'sales'] : ['accountant', 'staff', 'sales']
  return (
    <div style={{ maxWidth: 820 }}>
      <div className="row between mb"><p className="muted" style={{ margin: 0 }}>Give your team their own logins. Everyone sees the same business data.</p>
        <button className="btn primary" onClick={() => { setErr(''); setF({ name: '', email: '', password: '', role: 'staff' }) }}>+ Add user</button></div>
      {err && !f && <div className="alert err">{err}</div>}
      <div className="card tbl">
        {!rows ? <div className="empty">Loading…</div> : (
          <table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th /></tr></thead>
            <tbody>{rows.map((u) => (
              <tr key={u.id}><td><b>{u.name}</b></td><td>{u.email}</td>
                <td>{u.role === 'owner' ? <span className="badge converted">owner</span> :
                  <select style={{ width: 140 }} value={u.role} disabled={u.role === 'admin' && me.user.role !== 'owner'} onChange={async (e) => { try { await api.patch(`/users/${u.id}`, { role: e.target.value }); load() } catch (x) { setErr(x.message) } }}>
                    {['admin', 'accountant', 'staff', 'sales'].filter((r) => roles.includes(r) || r === u.role).map((r) => <option key={r}>{r}</option>)}</select>}</td>
                <td className="right">{u.role !== 'owner' && !(u.role === 'admin' && me.user.role !== 'owner') && <button className="btn sm danger" onClick={async () => { if (confirm(`Remove ${u.name}?`)) { await api.del(`/users/${u.id}`); load() } }}>Remove</button>}</td></tr>))}</tbody></table>)}
      </div>
      <div className="card mt small muted"><b style={{ color: 'var(--ink)' }}>Roles</b>{Object.entries(ROLE_INFO).map(([r, t]) => <div key={r} style={{ marginTop: 4 }}><b style={{ textTransform: 'capitalize' }}>{r}:</b> {t}</div>)}</div>
      {f && (
        <Modal title="Add team member" onClose={() => setF(null)}>
          <form className="grid g2" onSubmit={add}>
            {err && <div className="alert err" style={{ gridColumn: '1/-1' }}>{err}</div>}
            <div><label className="f">Name</label><input required autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
            <div><label className="f">Email</label><input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
            <div><label className="f">Temporary password (min 6)</label><PasswordInput autoComplete="new-password" required minLength={6} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></div>
            <div><label className="f">Role</label><select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{roles.map((r) => <option key={r}>{r}</option>)}</select></div>
            <p className="small muted" style={{ gridColumn: '1/-1', margin: 0 }}>{ROLE_INFO[f.role]}. Share the password with them; they can change it under Settings → Account.</p>
            <div className="row" style={{ gridColumn: '1/-1', justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={() => setF(null)}>Cancel</button><button className="btn primary">Add user</button></div>
          </form>
        </Modal>)}
    </div>
  )
}
