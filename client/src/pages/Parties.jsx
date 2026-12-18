import { useState } from 'react'
import { t as tr, tl, useLang } from '../i18n'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import Pager from '../components/Pager'
import { usePage, usePaged, useDebounced } from '../useApi'
import ImportModal from '../components/ImportModal'
import PartyForm from '../components/PartyForm'
import Icon from '../components/Icon'
import { useAuth } from '../auth'
import { can, inr } from '../util'

const PAGE = 25

export default function Parties({ type }) {
  useLang()
  const [q, setQ] = useState(''), [edit, setEdit] = useState(() => (new URLSearchParams(window.location.search).get('new') ? {} : null)), [importing, setImporting] = useState(false), [actionErr, setErr] = useState('')
  const role = useAuth().me?.user.role, nav = useNavigate()
  const label = type === 'vendor' ? 'Vendor' : 'Customer'
  const url = `/parties?type=${type}&q=${encodeURIComponent(useDebounced(q))}`
  const [page, setPage] = usePage(url)
  const { data: rows, total, error, loading, reload: load } = usePaged(url, page, PAGE)
  const err = actionErr || error
  const del = async (p) => {
    if (!confirm(`Delete ${p.name}?`)) return
    try { await api.del(`/parties/${p.id}`); load() } catch (e) { setErr(e.message) }
  }
  return (
    <>
      <div className="pagehead"><h1>{tr(label + 's')}</h1><div className="row">{can(role, 'importCsv') && <button className="btn" onClick={() => setImporting(true)}><Icon name="upload" /> {tr('Import')}</button>}{can(role, 'writeParty') && <button className="btn primary" onClick={() => setEdit({})}>+ {tr('Add')} {tl(label)}</button>}</div></div>
      {err && <div className="alert err">{err}</div>}
      <div className="toolbar"><input placeholder={tr('Search name, GSTIN or phone…')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className={'card tbl' + (loading ? ' dim' : '')}>
        {!rows ? <div className="empty">{tr('Loading…')}</div> : rows.length === 0 ? <div className="empty"><b>{tr('No')} {tl(label + 's')} {tr('found')}</b>{tr('Add your first')} {tl(label)} {tr('to start billing.')}</div> : (
          <table><thead><tr><th>{tr('Name')}</th><th>{tr('GSTIN')}</th><th>{tr('Contact')}</th><th>{tr('State')}</th><th className="right">{type === 'vendor' ? 'You owe' : 'Owes you'}</th><th /></tr></thead>
            <tbody>{rows.map((p) => (
              <tr key={p.id} className="clickrow" onClick={(e) => { if (!e.target.closest('a,button')) nav(`/app/parties/${p.id}`) }}><td><Link to={`/app/parties/${p.id}`} className="plainlink"><b>{p.name}</b></Link><div className="small muted">{p.contact_person}</div></td><td>{p.gstin || '—'}</td>
                <td>{p.phone || '—'}<div className="small muted">{p.email}</div></td><td>{p.state || '—'}</td><td className="right">{inr(p.balance)}</td>
                <td className="right nowrap"><Link className="btn sm" to={`/app/parties/${p.id}/statement`}>{tr('Statement')}</Link> {can(role, 'writeParty') && <button className="btn sm" onClick={() => setEdit(p)}>{tr('Edit')}</button>} {can(role, 'deleteParty') && <button className="btn sm danger" onClick={() => del(p)}>{tr('Delete')}</button>}</td></tr>))}</tbody></table>)}
        <Pager page={page} size={PAGE} total={total} onPage={setPage} loading={loading} />
      </div>
      {importing && <ImportModal kind={type === 'vendor' ? 'vendors' : 'customers'} onClose={() => setImporting(false)} onDone={() => { setImporting(false); load() }} />}
      {edit && <PartyForm type={type} party={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load() }} />}
    </>
  )
}
