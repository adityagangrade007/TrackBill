import { useState } from 'react'
import { api } from '../api'
import { useApi } from '../useApi'
import { useAuth } from '../auth'
import Icon from '../components/Icon'
import { fmtDate, inr } from '../util'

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
const PLAN_TITLE = { business: 'Business', pro: 'Pro' }
const PRICE = [['Free', '₹0', 'forever'], ['Business', '₹2,999', 'per year'], ['Pro', '₹5,999', 'per year']]
const KEYS = ['free', 'business', 'pro']

let loading = null
const loadCheckout = () => loading || (loading = new Promise((res, rej) => {
  if (window.Razorpay) return res()
  const el = document.createElement('script')
  el.src = 'https://checkout.razorpay.com/v1/checkout.js'
  el.onload = () => res(); el.onerror = () => { loading = null; rej(new Error('Could not load the payment window. Check your internet connection.')) }
  document.head.appendChild(el)
}))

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
  const { me, refresh } = useAuth()
  const p = me.plan
  const bill = useApi('/billing')
  const [busy, setBusy] = useState(''), [msg, setMsg] = useState(''), [err, setErr] = useState('')
  if (!p) return <div className="empty">Loading…</div>
  const idx = KEYS.indexOf(p.key)
  const enabled = bill.data?.enabled
  const pay = async (plan) => {
    setErr(''); setMsg(''); setBusy(plan)
    try {
      await loadCheckout()
      const o = await api.post('/billing/order', { plan })
      await new Promise((resolve, reject) => {
        const rz = new window.Razorpay({
          key: o.key_id, order_id: o.order_id, amount: o.amount, currency: o.currency, name: 'TrackBill', description: o.name, prefill: o.prefill,
          theme: { color: '#4f46e5' },
          handler: async (r) => { try { await api.post('/billing/verify', r); resolve() } catch (e) { reject(e) } },
          modal: { ondismiss: () => reject(new Error('')) },
        })
        rz.on('payment.failed', (r) => reject(new Error(r.error?.description || 'Payment failed')))
        rz.open()
      })
      await refresh(); bill.reload()
      setMsg(`Thank you! Your ${PLAN_TITLE[plan]} plan is now active.`)
    } catch (e) { if (e.message) setErr(e.message) } finally { setBusy('') }
  }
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
                {(i > idx || (i === idx && i > 0 && p.until)) && (
                  <button className="btn primary sm" disabled={!enabled || !!busy} onClick={() => pay(k)} title={enabled ? '' : 'Online payment is coming soon'}>
                    {busy === k ? 'Opening…' : i === idx ? 'Renew' : 'Upgrade'}
                  </button>)}
              </td>))}</tr>
          </tfoot>
        </table>
      </div>
      {err && <div className="alert err" style={{ marginTop: 12 }}>{err}</div>}
      {msg && <div className="alert ok" style={{ marginTop: 12 }}>{msg}</div>}
      <p className="muted small" style={{ marginTop: 10 }}>{enabled ? 'Plans are billed for one year. Renewing early adds a year to your current end date. Pay by UPI, card or net banking.' : 'Online payment is coming soon. To change your plan now, contact support and we will switch it for you.'}</p>
      {bill.data?.orders?.length > 0 && (
        <div className="card tbl" style={{ marginTop: 16 }}>
          <h3 style={{ marginBottom: 8 }}>Payment history</h3>
          <table><thead><tr><th>Date</th><th>Plan</th><th className="right">Amount</th><th>Valid until</th><th>Payment ID</th></tr></thead>
            <tbody>{bill.data.orders.map((o) => <tr key={o.payment_id}><td>{fmtDate((o.paid_at || '').slice(0, 10))}</td><td>{PLAN_TITLE[o.plan]}</td><td className="right">{inr(o.amount)}</td><td>{fmtDate(o.valid_until)}</td><td className="small muted">{o.payment_id}</td></tr>)}</tbody></table>
        </div>
      )}
    </>
  )
}
