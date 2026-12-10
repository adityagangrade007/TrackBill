import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useApi, useDebounced, usePage, usePaged } from '../useApi'
import DateRange from '../components/DateRange'
import Pager from '../components/Pager'
import { makeRange } from '../dateRange'
import { DOCS } from '../util'

const PAGE = 25
const OTHER = { customer: 'Customer', vendor: 'Vendor', item: 'Item', expense: 'Expense', settings: 'Settings', team: 'Team member', account: 'Account' }
const ACTIONS = {
  create: ['Created', 'paid'], update: ['Edited', 'partial'], delete: ['Deleted', 'unpaid'], payment: ['Payment added', 'paid'], payment_removed: ['Payment removed', 'unpaid'],
  status: ['Status changed', ''], convert: ['Converted', 'converted'], share: ['Link shared', ''], unshare: ['Link turned off', ''],
  einvoice: ['E-invoice', ''], eway: ['E-way bill', ''], import: ['Imported', 'converted'], password: ['Password changed', ''],
}
const entityName = (e) => DOCS[e]?.label || OTHER[e] || (e ? e[0].toUpperCase() + e.slice(1) : '')
const when = (iso) => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export default function Activity() {
  const [q, setQ] = useState(''), [entity, setEntity] = useState(''), [actor, setActor] = useState(''), [action, setAction] = useState('')
  const [rng, setRng] = useState(() => makeRange('all'))
  const dq = useDebounced(q)
  const { data: people } = useApi('/activity/people')
  // the date boxes are local days; the log stores UTC times, so send exact instants
  const from = rng.from ? new Date(rng.from + 'T00:00:00').toISOString() : '', to = rng.to ? new Date(rng.to + 'T23:59:59.999').toISOString() : ''
  const url = `/activity?q=${encodeURIComponent(dq)}${entity ? `&entity=${entity}` : ''}${actor ? `&actor=${actor}` : ''}${action ? `&action=${action}` : ''}${from ? `&from=${encodeURIComponent(from)}` : ''}${to ? `&to=${encodeURIComponent(to)}` : ''}`
  const [page, setPage] = usePage(url)
  const { data: rows, total, error, loading } = usePaged(url, page, PAGE)
  return (
    <>
      <div className="pagehead"><h1>Activity log</h1><DateRange value={rng} onChange={setRng} /></div>
      <p className="muted small" style={{ marginTop: -6 }}>Every create, edit and delete made in your business, with who did it. Only owners and admins can see this page.</p>
      <div className="row wrap mb" style={{ gap: 8 }}>
        <input placeholder="Search number, name or details…" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 260 }} />
        <select value={entity} onChange={(e) => setEntity(e.target.value)} aria-label="Record type" style={{ width: 170 }}>
          <option value="">All record types</option>
          {Object.entries(DOCS).map(([k, d]) => <option key={k} value={k}>{d.label}</option>)}
          {Object.entries(OTHER).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select value={action} onChange={(e) => setAction(e.target.value)} aria-label="Action" style={{ width: 160 }}>
          <option value="">All actions</option>
          {Object.entries(ACTIONS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select value={actor} onChange={(e) => setActor(e.target.value)} aria-label="Person" style={{ width: 160 }}>
          <option value="">Everyone</option>
          {(people || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
      {error && <div className="alert err">{error}</div>}
      <div className="card tbl">
        {!rows ? <div className="empty">Loading…</div> : rows.length === 0 ? <div className="empty"><b>No activity found</b>Changes made from now on will show up here.</div> : (
          <table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>Details</th></tr></thead>
            <tbody>{rows.map((r) => {
              const [label, cls] = ACTIONS[r.action] || [r.action, '']
              const link = DOCS[r.entity] && r.entity_id && r.action !== 'delete' ? `/app/d/${r.entity}/${r.entity_id}` : null
              return <tr key={r.id}>
                <td style={{ whiteSpace: 'nowrap' }}>{when(r.created_at)}</td>
                <td>{r.actor_name || '—'} <span className="muted small">{r.actor_role}</span></td>
                <td><span className={`badge plain ${cls}`}>{label}</span></td>
                <td><span className="muted small">{entityName(r.entity)}</span><br />{link ? <Link to={link}>{r.label}</Link> : r.label}</td>
                <td className="small">{r.detail || '—'}</td></tr>
            })}</tbody></table>)}
        <Pager page={page} size={PAGE} total={total} onPage={setPage} loading={loading} />
      </div>
    </>
  )
}
