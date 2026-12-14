import { Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth'
import Logo from './Logo'
import ErrorBoundary from './ErrorBoundary'
import GstSetup from './GstSetup'
import { prefetchScreens } from '../prefetch'
import QuickCreate from './QuickCreate'
import UserMenu from './UserMenu'
import Icon from './Icon'
import { DOCS, DOC_ICON, can } from '../util'
import { applyTheme, clearTheme } from '../theme'

const Item = ({ to, children, end }) => <NavLink to={to} end={end}>{children}</NavLink>

export default function Layout() {
  const { me, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const loc = useLocation()
  useEffect(() => { prefetchScreens() }, [])
  useEffect(() => { applyTheme(); return clearTheme }, []) // the chosen theme only applies inside the app, not on the landing and login pages
  useEffect(() => { // Esc closes the drawer
    if (!open) return
    const h = (e) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [open])
  const role = me?.user.role
  if (!me) return <div className="empty">Loading…</div>
  const docLinks = (side) => Object.entries(DOCS).filter(([, d]) => d.side === side).map(([k, d]) => <Item key={k} to={`/app/d/${k}`}><Icon name={DOC_ICON[k]} /> {d.plural}</Item>)
  return (
    <div className="shell" onClick={() => open && setOpen(false)}>
      {open && <div className="sidebg noprint" aria-hidden="true" />}
      <aside className={'side' + (open ? ' open' : '')}>
        <button type="button" className="side-x" aria-label="Close menu" onClick={(e) => { e.stopPropagation(); setOpen(false) }}><Icon name="x" size={18} /></button>
        <Link to={role === 'sales' ? '/app/customers' : '/app'} className="logo" title="Go to dashboard">{me.company.logo ? <><img className="biz" src={me.company.logo} alt="" /><span className="nm">{me.company.name || 'TrackBill'}</span></> : <><Logo /> TrackBill</>}</Link>
        {me.user.superadmin ? (
          <>
            <h6>Platform</h6>
            <Item to="/app/admin"><Icon name="shield" /> Platform admin</Item>
          </>
        ) : role === 'sales' ? null : (
          <Item to="/app" end><Icon name="dashboard" /> Dashboard</Item>
        )}
        {!me.user.superadmin && (
          <>
        <h6>Sales</h6>
        <Item to="/app/customers"><Icon name="users" /> Customers</Item>
        {docLinks('sales')}
        {can(role, 'manageRecurring') && <Item to="/app/recurring"><Icon name="repeat" /> Recurring invoices</Item>}
        {role !== 'sales' && (
          <>
        <h6>Purchases</h6>
        <Item to="/app/vendors"><Icon name="warehouse" /> Vendors</Item>
        {docLinks('purchase')}
          </>
        )}
        <h6>{role === 'sales' ? 'Catalogue' : 'Stock & money'}</h6>
        <Item to="/app/items"><Icon name="package" /> {role === 'sales' ? 'Items' : 'Items & inventory'}</Item>
        {role !== 'staff' && role !== 'sales' && <Item to="/app/expenses"><Icon name="receipt" /> Expenses</Item>}
        {role !== 'sales' && <Item to="/app/payments"><Icon name="wallet" /> Payments</Item>}
        {role !== 'staff' && role !== 'sales' && <Item to="/app/reports"><Icon name="chart" /> Reports</Item>}
          </>
        )}
        <h6>Account</h6>
        {(role === 'owner' || role === 'admin') && !me.user.superadmin && <Item to="/app/activity"><Icon name="history" /> Activity log</Item>}
        <Item to="/app/settings"><Icon name="settings" /> Settings</Item>
      </aside>
      <div className="main">
        <header className="top noprint">
          <div className="row">
            <button className="btn sm burger" onClick={(e) => { e.stopPropagation(); setOpen(!open) }} aria-label="Menu"><Icon name="menu" /></button>
            <strong>{me.company.name || 'Your business'}</strong>
          </div>
          <div className="row">
            {!me.user.superadmin && <QuickCreate role={role} />}
            <UserMenu name={me.user.name} roleLabel={me.user.superadmin ? 'Super admin' : role} onLogout={logout} />
          </div>
        </header>
        <div className="content">
          {/* Only this area changes between pages. key resets a crashed page when you navigate away from it. */}
          <ErrorBoundary key={loc.key}><Suspense fallback={<div className="empty">Loading…</div>}><Outlet /></Suspense></ErrorBoundary>
        </div>
        {!me.company.gst_scheme && !me.user.superadmin && (role === 'owner' || role === 'admin') && <GstSetup />}
      </div>
    </div>
  )
}
