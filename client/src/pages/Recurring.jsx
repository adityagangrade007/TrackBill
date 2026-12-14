import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useApi } from '../useApi'
import { FREQ, fmtDate, inr } from '../util'

export default function Recurring() {
  const { data: rows, error, reload } = useApi('/recurring')
  const [msg, setMsg] = useState(''), [err, setErr] = useState('')
  const act = async (fn, ok) => { setErr(''); setMsg(''); try { const r = await fn(); if (ok) setMsg(ok(r)); reload() } catch (e) { setErr(e.message) } }
  return (
    <>
      <div className="pagehead"><h1>Recurring invoices</h1>
        <button className="btn" onClick={() => act(() => api.post('/recurring/run'), (r) => (r.created ? `${r.created} invoice(s) created.` : 'Nothing is due right now.'))}>Create due invoices now</button></div>
      <p className="muted small" style={{ marginTop: -6 }}>To add one, open any invoice and choose <b>Repeat</b>. New invoices are created automatically on their dates (this also runs when someone opens the app).</p>
      {(err || error) && <div className="alert err">{err || error}</div>}{msg && <div className="alert ok">{msg}</div>}
      <div className="card tbl">
        {!rows ? <div className="empty">Loading…</div> : rows.length === 0 ? <div className="empty"><b>No recurring invoices yet</b>Open an invoice and choose “Repeat” to set one up.</div> : (
          <table><thead><tr><th>Name</th><th>Repeats</th><th className="right">Amount</th><th>Next invoice</th><th>Last created</th><th>Status</th><th /></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}>
                <td><b>{r.name}</b>{r.last_error && <div className="small" style={{ color: 'var(--bad)' }}>Paused: {r.last_error}</div>}</td>
                <td>{FREQ[r.frequency]}{r.end_date ? <div className="small muted">until {fmtDate(r.end_date)}</div> : null}</td>
                <td className="right">{inr(r.amount)}</td>
                <td>{r.active ? fmtDate(r.next_date) : '—'}</td>
                <td>{r.last_doc_id ? <Link to={`/app/d/${r.type}/${r.last_doc_id}`}>{r.last_number || 'View'}</Link> : '—'}<div className="small muted">{r.run_count} created</div></td>
                <td><span className={'badge plain ' + (r.active ? 'paid' : '')}>{r.active ? 'Active' : r.end_date && r.next_date > r.end_date ? 'Finished' : 'Paused'}</span></td>
                <td className="right nowrap">
                  <button className="btn sm" onClick={() => act(() => api.patch(`/recurring/${r.id}`, { active: !r.active }), () => (r.active ? 'Paused.' : 'Resumed from today. Missed dates are not back-filled.'))}>{r.active ? 'Pause' : 'Resume'}</button>{' '}
                  <button className="btn sm danger" onClick={() => confirm(`Stop and delete “${r.name}”? Invoices already created stay.`) && act(() => api.del(`/recurring/${r.id}`))}>Delete</button></td>
              </tr>))}</tbody></table>)}
      </div>
    </>
  )
}
