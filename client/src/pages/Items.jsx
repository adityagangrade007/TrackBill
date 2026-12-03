import { useState } from 'react'
import { api } from '../api'
import { useApi, useDebounced } from '../useApi'
import ItemForm from '../components/ItemForm'
import { inr } from '../util'

export default function Items() {
  const [q, setQ] = useState(''), [edit, setEdit] = useState(null)
  const { data: rows, error: err, reload: load } = useApi(`/items?q=${encodeURIComponent(useDebounced(q))}`)
  const del = async (i) => { if (confirm(`Delete ${i.name}? Past documents keep their lines.`)) { await api.del(`/items/${i.id}`); load() } }
  return (
    <>
      <div className="pagehead"><h1>Items &amp; inventory</h1><button className="btn primary" onClick={() => setEdit({})}>+ Add item</button></div>
      {err && <div className="alert err">{err}</div>}
      <div className="toolbar"><input placeholder="Search name or HSN…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="card tbl">
        {!rows ? <div className="empty">Loading…</div> : rows.length === 0 ? <div className="empty"><b>No items yet</b>Add products or services you sell.</div> : (
          <table><thead><tr><th>Item</th><th>HSN/SAC</th><th className="right">Sale price</th><th className="right">Purchase</th><th>GST</th><th className="right">Stock</th><th /></tr></thead>
            <tbody>{rows.map((i) => {
              const low = i.track_stock && i.stock <= i.min_stock
              return (<tr key={i.id}><td><b>{i.name}</b><div className="small muted">{i.description}</div></td><td>{i.hsn || '—'}</td><td className="right">{inr(i.sale_price)}</td><td className="right">{inr(i.purchase_price)}</td><td>{i.gst_rate}%</td>
                <td className="right">{i.track_stock ? <span className={'badge ' + (low ? 'unpaid' : 'paid')}>{i.stock} {i.unit}</span> : <span className="muted small">Service</span>}</td>
                <td className="right nowrap"><button className="btn sm" onClick={() => setEdit(i)}>Edit</button> <button className="btn sm danger" onClick={() => del(i)}>Delete</button></td></tr>)
            })}</tbody></table>)}
      </div>
      {edit && <ItemForm item={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load() }} />}
    </>
  )
}
