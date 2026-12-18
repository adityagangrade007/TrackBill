import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { t, useLang } from '../i18n'
import { api } from '../api'
import Icon from '../components/Icon'
import { useAuth } from '../auth'
import { inr, inr0, fmtDate, DOCS, can } from '../util'

export default function Dashboard() {
  useLang()
  const { me } = useAuth()
  const role = me?.user.role
  const [d, setD] = useState(null), [err, setErr] = useState('')
  useEffect(() => { api.get('/reports/dashboard').then(setD).catch((e) => setErr(e.message)) }, [])
  if (err) return <div className="alert err">{err}</div>
  if (!d) return <div className="empty">{t('Loading…')}</div>
  const max = Math.max(1, ...d.monthly.flatMap((m) => [m.sales, m.purchases]))
  const steps = [
    ['Configure GST', !!me.company.gst_scheme, '/app/settings'], ['Finish company details', !!(me.company.address && me.company.state), '/app/settings'],
    ['Add the company logo', d.hasLogo, '/app/settings'], ['Add a customer', d.counts.customers > 0, '/app/customers'],
    ['Add an item', d.counts.items > 0, '/app/items'], ['Create an invoice', d.counts.invoices > 0, '/app/d/invoice/new'],
  ]
  const done = steps.filter((x) => x[1]).length
  return (
    <>
      <div className="pagehead"><h1>{t('Dashboard')}</h1>
        {can(role, 'writeDoc') && <div className="row"><Link className="btn" to="/app/d/quotation/new">{t('+ Quotation')}</Link><Link className="btn primary" to="/app/d/invoice/new">{t('+ New invoice')}</Link></div>}</div>
      {done < steps.length && (
        <div className="card mb">
          <div className="row between"><h3 style={{ margin: 0 }}>{t('Get started')}</h3><span className="badge plain">{done} of {steps.length} done</span></div>
          <div className="row wrap mt" style={{ gap: 8 }}>{steps.map(([l, ok, to]) => <Link key={l} to={to} className="btn sm" style={ok ? { textDecoration: 'line-through', color: 'var(--muted)' } : undefined}><Icon name={ok ? 'check' : 'circle'} size={14} /> {l}</Link>)}</div>
        </div>)}
      <div className="statgrid mb">
        <div className="card stat"><span className="l">{t('Sales this month')}</span><span className="v">{inr0(d.salesThisMonth)}</span></div>
        <div className="card stat ok"><span className="l">{t('To receive')}</span><span className="v">{inr0(d.receivable)}</span></div>
        <div className="card stat bad"><span className="l">{t('To pay')}</span><span className="v">{inr0(d.payable)}</span></div>
        <div className="card stat"><span className="l">{t('Expenses this month')}</span><span className="v">{inr0(d.expensesThisMonth)}</span><span className="small muted">Invoiced (90d) {inr0(d.invoiced90)} · Paid {inr0(d.paid90)}</span></div>
        <div className="card stat"><span className="l">{t('Overdue invoices')}</span><span className="v">{d.overdueCount}</span><span className="small muted">{inr0(d.overdueAmount)} pending</span></div>
      </div>
      <div className="grid mb dashrow" style={{ gridTemplateColumns: '2fr 1fr' }}>
        <div className="card">
          <div className="row between"><h3>{t('Sales vs purchases · last 6 months')}</h3>
            <div className="legend"><span><i style={{ background: 'var(--brand)' }} />{t('Sales')}</span><span><i style={{ background: '#a5b4fc' }} />{t('Purchases')}</span></div></div>
          <div className="bars">
            {d.monthly.map((m) => (
              <div className="col" key={m.month} title={`${m.month}: sales ${inr0(m.sales)}, purchases ${inr0(m.purchases)}`}>
                <div className="pair"><div className="b s" style={{ height: (m.sales / max) * 100 + '%' }} /><div className="b p" style={{ height: (m.purchases / max) * 100 + '%' }} /></div>
                <span className="small muted">{m.month}</span>
              </div>))}
          </div>
        </div>
        <div className="card">
          <h3>{t('Low stock')}</h3>
          {d.lowStock.length === 0 ? <p className="muted">{t('All items are above their minimum level.')}</p> :
            d.lowStock.map((i) => <div className="row between" key={i.id} style={{ padding: '6px 0' }}><span>{i.name}</span><span className="badge unpaid">{i.stock} {i.unit}</span></div>)}
          <Link to="/app/items" className="small">{t('Manage items')} <Icon name="right" size={13} /></Link>
        </div>
      </div>
      <div className="card tbl">
        <div className="row between" style={{ padding: '16px 20px 6px' }}><h3 style={{ margin: 0 }}>{t('Recent invoices &amp; bills')}</h3></div>
        {d.recent.length === 0 ? <div className="empty"><b>{t('No documents yet')}</b>{t('Create your first invoice to see it here.')}</div> : (
          <table><thead><tr><th>{t('Number')}</th><th>{t('Party')}</th><th>{t('Date')}</th><th className="right">{t('Amount')}</th><th>{t('Status')}</th></tr></thead>
            <tbody>{d.recent.map((r) => (
              <tr key={r.id}><td><Link to={`/app/d/${r.type}/${r.id}`}>{r.number}</Link><div className="small muted">{t(DOCS[r.type].label)}</div></td><td>{r.party_name}</td><td>{fmtDate(r.date)}</td><td className="right">{inr(r.total)}</td><td><span className={'badge ' + r.status}>{t(r.status)}</span></td></tr>))}</tbody></table>)}
      </div>
    </>
  )
}
