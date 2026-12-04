import { useState } from 'react'
import { Link, NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '../auth'
import Logo from './Logo'
import GstSetup from './GstSetup'
import Icon from './Icon'
import { DOCS, DOC_ICON } from '../util'

const Item = ({ to, children, end }) => <NavLink to={to} end={end}>{children}</NavLink>

export default function Layout() {
  const { me, logout } = useAuth()
  const nav = useNavigate()
  const [open, setOpen] = useState(false)
  useLocation()
  const role = me?.user.role
  if (!me) return <div className="empty">Loading…</div>
  const docLinks = (side) => Object.entries(DOCS).filter(([, d]) => d.side === side).map(([k, d]) => <Item key={k} to={`/app/d/${k}`}><Icon name={DOC_ICON[k]} /> {d.plural}</Item>)
  return (
    <div className="shell" onClick={() => open && setOpen(false)}>
      <aside className={'side' + (open ? ' open' : '')}>
        <Link to="/app" className="logo" title="Go to dashboard"><Logo /> TrackBill</Link>
        {me.user.superadmin ? (
          <>
            <h6>Platform</h6>
            <Item to="/app/admin"><Icon name="shield" /> Platform admin</Item>
          </>
        ) : (
          <Item to="/app" end><Icon name="dashboard" /> Dashboard</Item>
        )}
        {!me.user.superadmin && (
          <>
        <h6>Sales</h6>
        <Item to="/app/customers"><Icon name="users" /> Customers</Item>
        {docLinks('sales')}
        <h6>Purchases</h6>
        <Item to="/app/vendors"><Icon name="warehouse" /> Vendors</Item>
        {docLinks('purchase')}
        <h6>Stock &amp; money</h6>
        <Item to="/app/items"><Icon name="package" /> Items &amp; inventory</Item>
        {role !== 'staff' && <Item to="/app/expenses"><Icon name="receipt" /> Expenses</Item>}
        <Item to="/app/payments"><Icon name="wallet" /> Payments</Item>
        {role !== 'staff' && <Item to="/app/reports"><Icon name="chart" /> Reports</Item>}
          </>
        )}
        <h6>Account</h6>
        <Item to="/app/settings"><Icon name="settings" /> Settings</Item>
      </aside>
      <div className="main">
        <header className="top noprint">
          <div className="row">
            <button className="btn sm burger" onClick={(e) => { e.stopPropagation(); setOpen(!open) }} aria-label="Menu"><Icon name="menu" /></button>
            <strong>{me.company.name || 'Your business'}</strong>
          </div>
          <div className="row">
            {role !== 'accountant' && !me.user.superadmin && <button className="btn primary sm hide-sm" onClick={() => nav('/app/d/invoice/new')}>+ New invoice</button>}
            <span className="muted small hide-sm">{me.user.name} · <b style={{ textTransform: 'capitalize' }}>{role}</b></span>
            <button className="btn sm" onClick={() => { logout(); nav('/') }}>Log out</button>
          </div>
        </header>
        <div className="content"><Outlet /></div>
        {!me.company.gst_scheme && !me.user.superadmin && (role === 'owner' || role === 'admin') && <GstSetup />}
      </div>
    </div>
  )
}
