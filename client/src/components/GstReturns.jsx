import { useState } from 'react'
import Icon from './Icon'
import { useApi } from '../useApi'
import { inr } from '../util'

const thisMonth = new Date().toISOString().slice(0, 7)
const prevMonth = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }

function saveJson(name, obj) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' }))
  a.download = name; a.click(); URL.revokeObjectURL(a.href)
}
const Warnings = ({ list }) => list.length > 0 && <div className="alert err" style={{ margin: '12px 20px' }}><b>Check before filing</b><ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{list.map((w) => <li key={w}>{w}</li>)}</ul></div>

export default function GstReturns() {
  const [month, setMonth] = useState(prevMonth)
  const g1 = useApi(`/reports/gstr1?month=${month}`), g3 = useApi(`/reports/gstr3b?month=${month}`)
  const err = g1.error || g3.error
  const fp = month.slice(5, 7) + month.slice(0, 4)
  const a = g3.data?.summary
  return (
    <>
      <div className="row wrap mb" style={{ gap: 10 }}>
        <label className="f" style={{ margin: 0 }}>Return month</label>
        <input type="month" value={month} max={thisMonth} onChange={(e) => e.target.value && setMonth(e.target.value)} style={{ width: 180 }} />
        <span className="muted small">Download the file, then upload it in the GST offline tool or the GST portal.</span>
      </div>
      {err && <div className="alert err">{err}</div>}
      {g1.data && (
        <div className="card tbl mb">
          <div className="row between" style={{ padding: '16px 20px 0' }}>
            <h3 style={{ margin: 0 }}>GSTR-1 · outward supplies</h3>
            <button className="btn sm primary" onClick={() => saveJson(`GSTR1_${g1.data.json.gstin}_${fp}.json`, g1.data.json)}><Icon name="download" size={15} /> Download JSON</button>
          </div>
          <table><thead><tr><th>Table</th><th className="right">Documents</th><th className="right">Taxable value</th><th className="right">Tax</th></tr></thead>
            <tbody>{g1.data.summary.map((r) => <tr key={r.section}><td>{r.section}</td><td className="right">{r.count ?? '—'}</td><td className="right">{inr(r.txval)}</td><td className="right">{inr(r.tax)}</td></tr>)}</tbody></table>
          <Warnings list={g1.data.warnings} />
        </div>
      )}
      {a && (
        <div className="card tbl">
          <div className="row between" style={{ padding: '16px 20px 0' }}>
            <h3 style={{ margin: 0 }}>GSTR-3B · monthly summary</h3>
            <button className="btn sm primary" onClick={() => saveJson(`GSTR3B_${g3.data.json.gstin}_${fp}.json`, g3.data.json)}><Icon name="download" size={15} /> Download JSON</button>
          </div>
          <table><thead><tr><th>Row</th><th className="right">Taxable value</th><th className="right">IGST</th><th className="right">CGST</th><th className="right">SGST</th></tr></thead>
            <tbody>
              <tr><td>3.1(a) Outward taxable supplies (net of credit notes)</td><td className="right">{inr(a.outward.txval)}</td><td className="right">{inr(a.outward.iamt)}</td><td className="right">{inr(a.outward.camt)}</td><td className="right">{inr(a.outward.samt)}</td></tr>
              <tr><td>3.1(c) Nil-rated / exempt</td><td className="right">{inr(a.nil)}</td><td className="right">—</td><td className="right">—</td><td className="right">—</td></tr>
              <tr><td>4(A)(5) Input tax credit (net of debit notes)</td><td className="right">—</td><td className="right">{inr(a.itc.iamt)}</td><td className="right">{inr(a.itc.camt)}</td><td className="right">{inr(a.itc.samt)}</td></tr>
              <tr><td><b>Tax payable (output − credit)</b></td><td className="right">—</td><td className="right"><b>{inr(a.payable.iamt)}</b></td><td className="right"><b>{inr(a.payable.camt)}</b></td><td className="right"><b>{inr(a.payable.samt)}</b></td></tr>
            </tbody></table>
          {a.interstateUnregistered.length > 0 && <p className="small muted" style={{ margin: '0 20px 12px' }}>3.2 Inter-state supplies to unregistered persons are included in the JSON, state by state.</p>}
          <Warnings list={g3.data.warnings} />
        </div>
      )}
    </>
  )
}
