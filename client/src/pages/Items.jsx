import { useState } from 'react'
import { t as tr, useLang } from '../i18n'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import Pager from '../components/Pager'
import { usePage, usePaged, useDebounced } from '../useApi'
import ImportModal from '../components/ImportModal'
import ItemForm from '../components/ItemForm'
import Icon from '../components/Icon'
import { useAuth } from '../auth'
import { can, inr } from '../util'

const PAGE = 25

export default function Items() {
  useLang()
  const role = useAuth().me?.user.role, nav = useNavigate()
  const [q, setQ] = useState(''), [edit, setEdit] = useState(() => (new URLSearchParams(window.location.search).get('new') ? {} : null)), [importing, setImporting] = useState(false)
  const url = `/items?q=${encodeURIComponent(useDebounced(q))}`
  const [page, setPage] = usePage(url)
  const { data: rows, total, error: err, loading, reload: load } = usePaged(url, page, PAGE)
  const del = async (i) => { if (confirm(`Delete ${i.name}? Past documents keep their lines.`)) { await api.del(`/items/${i.id}`); load() } }
  return (
    <>
      <div className="pagehead"><h1>Items &amp; inventory</h1>{can(role, 'writeItem') && <div className="row"><button className="btn" onClick={() => setImporting(true)}><Icon name="upload" /> {tr('Import')}</button><button className="btn primary" onClick={() => setEdit({})}>{tr('+ Add item')}</button></div>}</div>
      {err && <div className="alert err">{err}</div>}
      <div className="toolbar"><input placeholder={tr('Search name or HSN…')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className={'card tbl' + (loading ? ' dim' : '')}>
        {!rows ? <div className="empty">{tr('Loading…')}</div> : rows.length === 0 ? <div className="empty"><b>{tr('No items yet')}</b>{tr('Add products or services you sell.')}</div> : (
          <table><thead><tr><th>{tr('Item')}</th><th>{tr('HSN/SAC')}</th><th className="right">{tr('Sale price')}</th><th className="right">{tr('Purchase')}</th><th>{tr('GST')}</th><th className="right">{tr('Stock')}</th><th /></tr></thead>
            <tbody>{rows.map((i) => {
              const low = i.track_stock && i.stock <= i.min_stock
              return (<tr key={i.id} className="clickrow" onClick={() => nav(`/app/items/${i.id}`)}><td><Link to={`/app/items/${i.id}`} className="plainlink" onClick={(e) => e.stopPropagation()}><b>{i.name}</b></Link><div className="small muted">{i.description}</div></td><td>{i.hsn || '—'}</td><td className="right">{inr(i.sale_price)}</td><td className="right">{inr(i.purchase_price)}</td><td>{i.gst_rate}%</td>
                <td className="right">{i.track_stock ? <span className={'badge ' + (low ? 'unpaid' : 'paid')}>{i.stock} {i.unit}</span> : <span className="muted small">{tr('Service')}</span>}</td>
                <td className="right nowrap" onClick={(e) => e.stopPropagation()}>{can(role, 'writeItem') && <button className="btn sm" onClick={() => setEdit(i)}>{tr('Edit')}</button>} {can(role, 'deleteItem') && <button className="btn sm danger" onClick={() => del(i)}>{tr('Delete')}</button>}</td></tr>)
            })}</tbody></table>)}
        <Pager page={page} size={PAGE} total={total} onPage={setPage} loading={loading} />
      </div>
      {importing && <ImportModal kind="items" onClose={() => setImporting(false)} onDone={() => { setImporting(false); load() }} />}
      {edit && <ItemForm item={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load() }} />}
    </>
  )
}
