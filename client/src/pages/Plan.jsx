import { useAuth } from '../auth'
import Icon from '../components/Icon'
import { fmtDate } from '../util'

// One row per capability; the three values are Free, Business, Pro (true = included).
const COMPARE = [
  ['Documents per month', '20', 'Unlimited', 'Unlimited'],
  ['Users (you plus team)', '1', '2', '5'],
  ['Customers, vendors and items', true, true, true],
  ['Invoices, quotations, challans, credit notes', true, true, true],
  ['Basic reports (sales, receivables) and Print / PDF', true, true, true],
  ['Purchase orders, bills and debit notes', false, true, true],
  ['Stock report and Accounting books', false, true, true],
  ['GST reports and GSTR-1 / GSTR-3B', false, true, true],
  ['Recurring invoices and bill scan', false, true, true],
  ['Priority support', false, true, true],
  ['E-invoice and e-way bill', false, false, true],
  ['Data export and backup', false, false, true],
  ['Activity log', false, false, true],
]
const PRICE = [['Free', '₹0', 'forever'], ['Business', '₹2,999', 'per year'], ['Pro', '₹5,999', 'per year']]
const KEYS = ['free', 'business', 'pro']

function Meter({ label, used, max }) {
  const pct = max ? Math.min(100, Math.round((used / max) * 100)) : 0
  return (
    <div className="meter">
      <div className="row between"><span>{label}</span><b>{used}{max ? ` / ${max}` : ' · unlimited'}</b></div>
      {max ? <div className="bar"><i className={pct >= 100 ? 'full' : pct >= 80 ? 'warn' : ''} style={{ width: pct + '%' }} /></div> : null}
    </div>
  )
}

export default function PlanTab() {
  const { me } = useAuth()
  const p = me.plan
  if (!p) return <div className="empty">Loading…</div>
  const idx = KEYS.indexOf(p.key)
  return (
    <>
      <div className="card mb">
        <div className="row between wrap">
          <div>
            <div className="muted small">Your current plan</div>
            <h2 style={{ margin: '2px 0 4px' }}><span className={'planpill big ' + p.key}>{p.name}</span></h2>
            {p.expired && <div className="alert err" style={{ margin: '8px 0 0' }}>Your paid plan has ended, so you are back on Free. Upgrade to get your features back.</div>}
            {!p.expired && p.until && <div className="muted small">Active until {fmtDate(p.until)}</div>}
          </div>
          <div className="meters">
            <Meter label="Documents this month" used={p.usage.docs} max={p.limits.docsPerMonth} />
            <Meter label="Users" used={p.usage.users} max={p.limits.users} />
          </div>
        </div>
      </div>
      <div className="card tbl">
        <table className="keep plans">
          <thead>
            <tr><th />{PRICE.map(([n, price, per], i) => (
              <th key={n} className={'center' + (i === idx ? ' cur' : '')}>
                {n}{i === idx && <span className="badge paid" style={{ marginLeft: 6 }}>Current</span>}
                <div className="planprice">{price}<span className="muted small"> {per}</span></div>
              </th>))}</tr>
          </thead>
          <tbody>
            {COMPARE.map(([label, ...v]) => (
              <tr key={label}><td>{label}</td>{v.map((x, i) => (
                <td key={i} className={'center' + (i === idx ? ' cur' : '')}>
                  {x === true ? <span className="yes"><Icon name="check" size={16} /></span> : x === false ? <span className="muted">—</span> : <b>{x}</b>}
                </td>))}</tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td />{KEYS.map((k, i) => (
              <td key={k} className="center">
                {i > idx ? <button className="btn primary sm" disabled title="Online payment is coming soon">Upgrade</button> : null}
              </td>))}</tr>
          </tfoot>
        </table>
      </div>
      <p className="muted small" style={{ marginTop: 10 }}>Online payment is coming soon. To change your plan now, contact support and we will switch it for you.</p>
    </>
  )
}
