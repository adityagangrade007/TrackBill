import { useEffect, useMemo, useState } from 'react'
import DateInput from '../components/DateInput'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { t as tr, tl, useLang } from '../i18n'
import { api } from '../api'
import { useAuth } from '../auth'
import Icon from '../components/Icon'
import AiAssistant from '../components/AiAssistant'
import PartyForm from '../components/PartyForm'
import ItemForm from '../components/ItemForm'
import { DOCS, GST_RATES, STATES, UNITS, can, computeTotals, inr, today } from '../util'

const parseDs = (c) => { try { return JSON.parse(c.doc_settings || '{}') } catch { return {} } }
const blank = () => ({ item_id: '', name: '', hsn: '', unit: 'NOS', qty: 1, rate: '', discount_pct: 0, gst_rate: 18 })
const plus = (days) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10)

export default function DocForm() {
  useLang()
  const { type, id } = useParams()
  const cfg = DOCS[type]
  const nav = useNavigate()
  const scan = useLocation().state?.scan
  const { me } = useAuth()
  const [parties, setParties] = useState([]), [items, setItems] = useState([]), [addParty, setAddParty] = useState(false), [newItemFor, setNewItemFor] = useState(null), [scanned, setScanned] = useState(scan || null), [newParty, setNewParty] = useState(''), [ai, setAi] = useState(() => type === 'quotation' && !id && new URLSearchParams(window.location.search).get('ai') === '1')
  const [f, setF] = useState(() => {
    const base = { party_id: '', date: today(), due_date: cfg?.payable ? plus(Number(parseDs(me.company)[type]?.due_days) || (parseDs(me.company)[type]?.due_days === 0 ? 0 : 15)) : '', number: '', place_of_supply: '', notes: '', terms: parseDs(me.company)[type]?.terms || me.company.terms || '' }
    const pre = new URLSearchParams(window.location.search).get('party') // "New invoice" from a customer page
    if (!scan || id) return pre && !id ? { ...base, party_id: Number(pre) } : base
    return { ...base, number: scan.number || '', date: scan.date || base.date, due_date: cfg?.payable ? (scan.due_date || base.due_date) : '', party_id: scan.party_id || '', place_of_supply: scan.party_id ? '' : scan.party_state || '', notes: scan.notes || '' }
  })
  // arriving from "Scan": the draft pre-fills the form (the user still reviews and saves)
  const [lines, setLines] = useState(() => (scan?.items?.length && !id ? scan.items.map((l) => ({ item_id: l.item_id || '', name: l.name, hsn: l.hsn, unit: l.unit, qty: l.qty, rate: l.rate, discount_pct: l.discount_pct, gst_rate: l.gst_rate })) : [blank()]))
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [ready, setReady] = useState(!id)

  useEffect(() => {
    if (!cfg) return
    api.get(`/parties?type=${cfg.party}`).then(setParties)
    api.get('/items').then(setItems)
  }, [cfg])
  useEffect(() => {
    if (!id) return
    api.get(`/documents/${id}`).then((d) => {
      setF({ party_id: d.party_id || '', date: d.date, due_date: d.due_date || '', number: d.number, place_of_supply: d.place_of_supply, notes: d.notes, terms: d.terms })
      setLines(d.items.map((l) => ({ ...l, item_id: l.item_id || '' }))); setReady(true)
    }).catch((e) => setErr(e.message))
  }, [id])

  const canAddItem = can(me.user.role, 'writeItem')
  const party = parties.find((p) => p.id === Number(f.party_id))
  const pos = f.place_of_supply || party?.state || me.company.state
  const taxed = !me.company.gst_scheme || me.company.gst_scheme === 'gst'
  const t = useMemo(() => computeTotals(taxed ? lines : lines.map((l) => ({ ...l, gst_rate: 0 })), me.company.state, pos), [lines, me.company.state, pos, taxed])

  if (!cfg) return <Navigate to="/app" replace />
  // The AI assistant fills the form from a typed request; the user reviews it and presses Save.
  const aiApply = (d) => {
    if (d.party_name || d.party_id) setF((p) => ({ ...p, party_id: d.party_id || '', place_of_supply: d.party_id ? '' : d.party_state || p.place_of_supply }))
    if (d.notes) setF((p) => ({ ...p, notes: d.notes }))
    if (d.items.length) setLines(d.items.map((l) => ({ item_id: l.item_id || '', name: l.name, hsn: l.hsn, unit: l.unit, qty: l.qty, rate: l.rate, discount_pct: l.discount_pct, gst_rate: l.gst_rate })))
    setNewParty(!d.party_id && d.party_name ? d.party_name : '') // created when the quotation is saved
    setScanned(!d.party_id && d.party_name ? { ai: true, party_name: d.party_name, warnings: d.warnings } : d.warnings?.length ? { ai: true, warnings: d.warnings, party_id: d.party_id } : null)
  }
  const aiDraft = () => ({ party_name: party?.name || newParty || scanned?.party_name || '', notes: f.notes, items: lines.filter((l) => l.name.trim()) })
  const setLine = (i, patch) => setLines(lines.map((l, k) => (k === i ? { ...l, ...patch } : l)))
  const fill = (it) => ({ item_id: it.id, name: it.name, hsn: it.hsn, unit: it.unit, gst_rate: it.gst_rate, rate: cfg.side === 'purchase' ? it.purchase_price : it.sale_price })
  // a freshly created item goes into the line it was requested from (or the first empty line, or a new one)
  const itemAdded = (it) => {
    setItems((prev) => [...prev, it].sort((a, b) => a.name.localeCompare(b.name)))
    const at = newItemFor >= 0 ? newItemFor : lines.findIndex((l) => !l.item_id && !l.name.trim())
    setLines(at >= 0 ? lines.map((l, k) => (k === at ? { ...l, ...fill(it) } : l)) : [...lines, { ...blank(), ...fill(it) }])
    setNewItemFor(null)
  }
  const pick = (i, itemId) => {
    if (itemId === '__new') return setNewItemFor(i)
    const it = items.find((x) => x.id === Number(itemId))
    if (!it) return setLine(i, { item_id: '' })
    setLine(i, { item_id: it.id, name: it.name, hsn: it.hsn, unit: it.unit, gst_rate: it.gst_rate, rate: cfg.side === 'purchase' ? it.purchase_price : it.sale_price })
  }
  const stockWarn = (l) => {
    const it = items.find((x) => x.id === Number(l.item_id))
    return cfg.side === 'sales' && ['invoice', 'challan'].includes(type) && it?.track_stock && Number(l.qty) > it.stock && !id
  }
  const save = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try {
      let party_id = f.party_id || null
      if (!party_id && newParty.trim()) { // the customer named in the AI chat does not exist yet: create it now
        const np = await api.post('/parties', { type: cfg.party, name: newParty.trim(), state: pos || '' })
        party_id = np.id
      }
      const body = { ...f, type, party_id, due_date: f.due_date || null, place_of_supply: pos, items: lines.map((l) => ({ ...l, item_id: l.item_id || null })) }
      const d = id ? await api.put(`/documents/${id}`, body) : await api.post('/documents', body)
      nav(`/app/d/${type}/${d.id}`)
    } catch (x) { setErr(x.message); setBusy(false); window.scrollTo(0, 0) }
  }
  if (!ready) return <div className="empty">{tr('Loading…')}</div>
  const partyLabel = tr(cfg.party === 'vendor' ? 'Vendor' : 'Customer')
  return (
    <form onSubmit={save}>
      <div className="pagehead"><h1>{id ? tr('Editing') : tr('New')} {tl(cfg.label)}</h1>
        <div className="row">{type === 'quotation' && !id && <button type="button" className={'btn aibtn' + (ai ? ' on' : '')} onClick={() => setAi(!ai)}><Icon name="sparkle" size={15} /> AI</button>}<button type="button" className="btn" onClick={() => nav(-1)}>{tr('Cancel')}</button><button className="btn primary" disabled={busy}>{busy ? tr('Saving…') : tr('Save') + ' ' + tl(cfg.label)}</button></div></div>
      {err && <div className="alert err">{err}</div>}
      {scanned && (
        <div className="alert info">
          <b>{scanned.ai ? 'Filled by the AI assistant.' : 'Filled from your scan.'}</b> Please check every value before saving.
          {scanned.warnings?.map((w, i) => <div key={i}>• {w}</div>)}
          {!scanned.party_id && scanned.party_name && <div>• {partyLabel} “{scanned.party_name}” is not in your list yet{ai || scanned.ai ? ' and will be added when you save' : ''}. <button type="button" className="btn sm" onClick={() => setAddParty(true)}>Add {partyLabel.toLowerCase()}</button></div>}
          <button type="button" className="btn sm" style={{ marginTop: 6 }} onClick={() => setScanned(null)}>{tr('Dismiss')}</button>
        </div>)}
      {!me.company.state && <div className="alert info">Tip: set your business state in Settings so CGST/SGST vs IGST is chosen correctly.</div>}
      <div className="card mb">
        <div className="grid g4">
          <div style={{ gridColumn: 'span 2' }}><label className="f">{partyLabel}</label>
            <div className="row"><select value={f.party_id} onChange={(e) => { setNewParty(''); setF({ ...f, party_id: e.target.value, place_of_supply: '' }) }}>
              <option value="">— Walk-in / cash —</option>{parties.map((p) => <option key={p.id} value={p.id}>{p.name}{p.gstin ? ` (${p.gstin})` : ''}</option>)}</select>
              <button type="button" className="btn" onClick={() => setAddParty(true)}>+ New</button></div></div>
          <div><label className="f">{tr('Date')}</label><DateInput required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
          {cfg.payable ? <div><label className="f">{tr('Due date')}</label><DateInput min={f.date || undefined} value={f.due_date || ''} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></div> : <div />}
          <div><label className="f">{cfg.label} number</label><input placeholder="Auto-generated" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} /></div>
          <div style={{ gridColumn: 'span 2' }}><label className="f">{tr('Place of supply')}</label>
            <select value={pos || ''} onChange={(e) => setF({ ...f, place_of_supply: e.target.value })}><option value="">{tr('Select state')}</option>{STATES.map((s) => <option key={s}>{s}</option>)}</select></div>
          <div style={{ gridColumn: 'span 2', alignSelf: 'end' }}>{taxed ? <span className={'badge ' + (t.intra ? 'paid' : 'sent')}>{t.intra ? 'Intra-state: CGST + SGST' : 'Inter-state: IGST'}</span> : <span className="badge">No GST charged ({me.company.gst_scheme === 'composition' ? 'composition' : 'non-GST'})</span>}</div>
        </div>
      </div>

      <div className="card tbl keep mb" style={{ padding: 14 }}>
        <table className="lines"><thead><tr><th style={{ minWidth: 150 }}>{tr('Item')}</th><th style={{ minWidth: 160 }}>{tr('Name / description')}</th><th>{tr('HSN/SAC')}</th><th className="num">{tr('Qty')}</th><th>{tr('Unit')}</th><th className="num">{tr('Rate ₹')}</th><th className="num">{tr('Disc %')}</th><th className="gst">{tr('GST %')}</th><th className="right">{tr('Amount')}</th><th /></tr></thead>
          <tbody>{lines.map((l, i) => (
            <tr key={i}>
              <td><select value={l.item_id} onChange={(e) => pick(i, e.target.value)}><option value="">{tr('Custom')}</option>{canAddItem && <option value="__new">+ Add new item…</option>}{items.map((it) => <option key={it.id} value={it.id}>{it.name}</option>)}</select></td>
              <td><input required value={l.name} onChange={(e) => setLine(i, { name: e.target.value })} placeholder="Item name" />{stockWarn(l) && <div className="small" style={{ color: 'var(--warn)' }}>Only {items.find((x) => x.id === Number(l.item_id)).stock} in stock</div>}</td>
              <td><input style={{ width: 86 }} value={l.hsn} onChange={(e) => setLine(i, { hsn: e.target.value })} /></td>
              <td><input className="num" type="number" min="0" step="any" required value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></td>
              <td><select className="unit" value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value })}>{[...new Set([...UNITS, l.unit])].map((u) => <option key={u}>{u}</option>)}</select></td>
              <td><input className="num" type="number" min="0" step="any" required value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} /></td>
              <td><input className="num" style={{ width: 70 }} type="number" min="0" max="100" step="any" value={l.discount_pct} onChange={(e) => setLine(i, { discount_pct: e.target.value })} /></td>
              <td><select className="gst" disabled={!taxed} value={taxed ? l.gst_rate : 0} onChange={(e) => setLine(i, { gst_rate: e.target.value })}>{[...new Set([...GST_RATES, Number(l.gst_rate)])].map((r) => <option key={r} value={r}>{r}%</option>)}</select></td>
              <td className="right nowrap"><b>{inr(t.lines[i].total)}</b></td>
              <td><button type="button" className="btn sm ghost danger" aria-label="Remove line" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, k) => k !== i))}><Icon name="x" size={15} /></button></td>
            </tr>))}</tbody></table>
        <div className="row wrap" style={{ margin: '8px 4px', gap: 8 }}>
          <button type="button" className="btn sm" onClick={() => setLines([...lines, blank()])}>{tr('+ Add line')}</button>
          {canAddItem && <button type="button" className="btn sm" onClick={() => setNewItemFor(-1)}><Icon name="plus" size={14} /> {tr('New item')}</button>}
        </div>
      </div>

      <div className="grid g2">
        <div className="card">
          <label className="f">{tr('Notes')}</label><textarea rows="2" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
          <label className="f" style={{ marginTop: 10 }}>{tr('Terms & conditions')}</label><textarea rows="3" value={f.terms} onChange={(e) => setF({ ...f, terms: e.target.value })} />
        </div>
        <div className="card totals" style={{ width: 'auto' }}>
          <div><span>{tr('Subtotal')}</span><span>{inr(t.subtotal)}</span></div>
          {t.discount_total > 0 && <div><span>{tr('Discount')}</span><span>− {inr(t.discount_total)}</span></div>}
          <div><span>{tr('Taxable value')}</span><span>{inr(t.taxable)}</span></div>
          {!taxed ? null : t.intra ? <><div><span>CGST</span><span>{inr(t.cgst)}</span></div><div><span>SGST</span><span>{inr(t.sgst)}</span></div></> : <div><span>IGST</span><span>{inr(t.igst)}</span></div>}
          {t.round_off !== 0 && <div><span>{tr('Round off')}</span><span>{inr(t.round_off)}</span></div>}
          <div className="grand"><span>{tr('Total')}</span><span>{inr(t.total)}</span></div>
        </div>
      </div>
      {newItemFor !== null && <ItemForm onClose={() => setNewItemFor(null)} onSaved={itemAdded} />}
      {ai && <AiAssistant type={type} getDraft={aiDraft} onApply={aiApply} onClose={() => setAi(false)} />}
      {addParty && <PartyForm type={cfg.party} party={!f.party_id && scanned?.party_name ? { name: scanned.party_name, gstin: scanned.party_gstin, state: scanned.party_state } : undefined} onClose={() => setAddParty(false)} onSaved={(p) => { setParties([...parties, p]); setF({ ...f, party_id: p.id, place_of_supply: '' }); setAddParty(false) }} />}
    </form>
  )
}
