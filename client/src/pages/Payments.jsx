import { useEffect, useState } from 'react'
import { t as tr, useLang } from '../i18n'
import { Link } from 'react-router-dom'
import { api } from '../api'
import DateRange from '../components/DateRange'
import { makeRange } from '../dateRange'
import { DOCS, fmtDate, inr } from '../util'

export default function Payments() {
  useLang()
  const [rows, setRows] = useState(null), [rng, setRng] = useState(() => makeRange('all'))
  useEffect(() => { api.get(`/payments?from=${rng.from}&to=${rng.to}`).then(setRows) }, [rng.from, rng.to])
  const received = (rows || []).filter((p) => DOCS[p.type].side === 'sales').reduce((s, p) => s + p.amount, 0)
  const paid = (rows || []).filter((p) => DOCS[p.type].side === 'purchase').reduce((s, p) => s + p.amount, 0)
  return (
    <>
      <div className="pagehead"><h1>{tr('Payments')}</h1><DateRange value={rng} onChange={setRng} /></div>
      <div className="grid g3 mb">
        <div className="card stat ok"><span className="l">{tr('Total received')}</span><span className="v">{inr(received)}</span></div>
        <div className="card stat bad"><span className="l">{tr('Total paid out')}</span><span className="v">{inr(paid)}</span></div>
        <div className="card stat"><span className="l">{tr('Net')}</span><span className="v">{inr(received - paid)}</span></div>
      </div>
      <div className="card tbl">
        {!rows ? <div className="empty">{tr('Loading…')}</div> : rows.length === 0 ? <div className="empty"><b>No payments {rng.preset === 'all' ? 'yet' : 'in this period'}</b>{rng.preset === 'all' ? 'Open an invoice and choose “Record payment”.' : 'Try a different date range.'}</div> : (
          <table><thead><tr><th>{tr('Date')}</th><th>{tr('Document')}</th><th>{tr('Party')}</th><th>{tr('Mode')}</th><th>{tr('Reference')}</th><th className="right">{tr('Amount')}</th></tr></thead>
            <tbody>{rows.map((p) => {
              const inn = DOCS[p.type].side === 'sales'
              return <tr key={p.id}><td>{fmtDate(p.date)}</td><td><Link to={`/app/d/${p.type}/${p.document_id}`}>{p.number}</Link></td><td>{p.party_name}</td><td>{p.mode}</td><td>{p.reference || '—'}</td>
                <td className="right" style={{ color: inn ? 'var(--ok)' : 'var(--bad)', fontWeight: 600 }}>{inn ? '+' : '−'} {inr(p.amount)}</td></tr>
            })}</tbody></table>)}
      </div>
    </>
  )
}
