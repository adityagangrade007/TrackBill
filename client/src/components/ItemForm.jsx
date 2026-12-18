import { useState } from 'react'
import { t as tr, useLang } from '../i18n'
import { api } from '../api'
import Modal from './Modal'
import { GST_RATES, UNITS } from '../util'

export default function ItemForm({ item, onClose, onSaved }) {
  useLang()
  const [f, setF] = useState({ name: '', description: '', hsn: '', unit: 'NOS', sale_price: '', purchase_price: '', gst_rate: 18, stock: '', min_stock: '', track_stock: 1, ...item })
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setErr('')
    try { onSaved(item?.id ? await api.put(`/items/${item.id}`, f) : await api.post('/items', f)) } catch (x) { setErr(x.message); setBusy(false) }
  }
  return (
    <Modal title={tr(item?.id ? 'Edit item' : 'Add item')} onClose={onClose}>
      <form onSubmit={save} className="grid g2">
        {err && <div className="alert err" style={{ gridColumn: '1/-1' }}>{err}</div>}
        <div style={{ gridColumn: '1/-1' }}><label className="f">{tr('Item / service name *')}</label><input required autoFocus value={f.name} onChange={set('name')} /></div>
        <div style={{ gridColumn: '1/-1' }}><label className="f">{tr('Description')}</label><input value={f.description} onChange={set('description')} /></div>
        <div><label className="f">{tr('HSN / SAC')}</label><input value={f.hsn} onChange={set('hsn')} /></div>
        <div><label className="f">{tr('Unit')}</label><select value={f.unit} onChange={set('unit')}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></div>
        <div><label className="f">{tr('Sale price (₹, excl. tax)')}</label><input type="number" min="0" step="0.01" value={f.sale_price} onChange={set('sale_price')} /></div>
        <div><label className="f">{tr('Purchase price (₹)')}</label><input type="number" min="0" step="0.01" value={f.purchase_price} onChange={set('purchase_price')} /></div>
        <div><label className="f">{tr('GST rate')}</label><select value={f.gst_rate} onChange={set('gst_rate')}>{GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}</select></div>
        <div><label className="f">{tr('Track stock?')}</label><select value={f.track_stock ? 1 : 0} onChange={(e) => setF({ ...f, track_stock: Number(e.target.value) })}><option value={1}>{tr('Yes — goods')}</option><option value={0}>{tr('No — service')}</option></select></div>
        {!!f.track_stock && <><div><label className="f">{tr('Opening / current stock')}</label><input type="number" step="any" value={f.stock} onChange={set('stock')} /></div>
          <div><label className="f">{tr('Low-stock alert at')}</label><input type="number" step="any" min="0" value={f.min_stock} onChange={set('min_stock')} /></div></>}
        <div className="row" style={{ gridColumn: '1/-1', justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={onClose}>{tr('Cancel')}</button><button className="btn primary" disabled={busy}>{tr('Save item')}</button></div>
      </form>
    </Modal>
  )
}
