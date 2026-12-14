import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import Icon from '../components/Icon'
import ItemForm from '../components/ItemForm'
import { useApi } from '../useApi'
import { useAuth } from '../auth'
import { DOCS, can, fmtDate, inr } from '../util'

export default function ItemDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const role = useAuth().me?.user.role
  const { data: d, error, reload } = useApi(`/items/${id}/overview`)
  const [edit, setEdit] = useState(false), [actionErr, setErr] = useState(''), [tab, setTab] = useState('')
  if (error) return <div className="alert err">{error}</div>
  if (!d) return <div className="empty">Loading…</div>
  const { item: i, stats: s } = d
  const low = i.track_stock && i.stock <= i.min_stock
  const margin = i.sale_price > 0 ? Math.round(((i.sale_price - i.purchase_price) / i.sale_price) * 100) : null
  const types = [...new Set(d.lines.map((x) => x.type))]
  const lines = tab ? d.lines.filter((x) => x.type === tab) : d.lines
  const del = async () => {
    if (!confirm(`Delete ${i.name}? Past documents keep their lines.`)) return
    try { await api.del(`/items/${i.id}`); nav('/app/items') } catch (e) { setErr(e.message) }
  }
  return (
    <>
      <div className="pagehead">
        <div><Link to="/app/items" className="small"><Icon name="left" size={14} /> Items</Link><h1>{i.name}</h1></div>
        <div className="row wrap">
          {can(role, 'writeItem') && <button className="btn" onClick={() => setEdit(true)}>Edit</button>}
          {can(role, 'deleteItem') && <button className="btn danger" onClick={del}>Delete</button>}
        </div>
      </div>
      {actionErr && <div className="alert err">{actionErr}</div>}
      <div className="statgrid mb">
        <div className={'card stat ' + (low ? 'bad' : '')}><span className="l">In stock</span><span className="v">{i.track_stock ? `${i.stock} ${i.unit}` : 'Service'}</span>{low && <span className="small">Low: reorder level is {i.min_stock}</span>}</div>
        <div className="card stat"><span className="l">Sold</span><span className="v">{s.sold_qty} {i.unit}</span><span className="small muted">{inr(s.sold_value)} before tax</span></div>
        {s.bought_qty !== undefined && <div className="card stat"><span className="l">Bought</span><span className="v">{s.bought_qty} {i.unit}</span><span className="small muted">{inr(s.bought_value)} before tax</span></div>}
        <div className="card stat"><span className="l">Documents</span><span className="v">{s.documents}</span></div>
      </div>
      <div className="grid g2 mb">
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Details</h3>
          <dl className="kv">
            <dt>Description</dt><dd>{i.description || '—'}</dd>
            <dt>HSN / SAC</dt><dd>{i.hsn || '—'}</dd>
            <dt>Unit</dt><dd>{i.unit}</dd>
            <dt>GST rate</dt><dd>{i.gst_rate}%</dd>
          </dl>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Pricing</h3>
          <dl className="kv">
            <dt>Sale price</dt><dd>{inr(i.sale_price)}</dd>
            <dt>Purchase price</dt><dd>{inr(i.purchase_price)}</dd>
            <dt>Margin</dt><dd>{margin === null ? '—' : margin + '%'}</dd>
            <dt>Stock value</dt><dd>{i.track_stock ? inr(i.stock * i.purchase_price) : '—'}</dd>
          </dl>
        </div>
      </div>
      <div className="card tbl">
        <div className="row" style={{ padding: '14px 16px', gap: 8, flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0, marginRight: 8 }}>Where it was used</h3>
          <button className={'btn sm' + (!tab ? ' primary' : '')} onClick={() => setTab('')}>All ({d.lines.length})</button>
          {types.map((t) => <button key={t} className={'btn sm' + (tab === t ? ' primary' : '')} onClick={() => setTab(t)}>{DOCS[t].plural}</button>)}
        </div>
        {lines.length === 0 ? <div className="empty"><b>Not used yet</b>Documents that include this item will be listed here.</div> : (
          <table><thead><tr><th>Document</th><th>Type</th><th>Date</th><th>Party</th><th className="right">Qty</th><th className="right">Rate</th><th className="right">Amount</th></tr></thead>
            <tbody>{lines.map((x) => (
              <tr key={x.line_id}><td><Link to={`/app/d/${x.type}/${x.id}`}>{x.number}</Link></td><td>{DOCS[x.type].label}</td><td>{fmtDate(x.date)}</td><td>{x.party_name || '—'}</td>
                <td className="right">{x.qty} {x.unit}</td><td className="right">{inr(x.rate)}</td><td className="right">{inr(x.total)}</td></tr>))}</tbody></table>)}
      </div>
      {edit && <ItemForm item={i} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); reload() }} />}
    </>
  )
}
