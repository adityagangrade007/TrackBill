import { Children, Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth'
import Logo from './Logo'
import ErrorBoundary from './ErrorBoundary'
import GstSetup from './GstSetup'
import { prefetchScreens } from '../prefetch'
import QuickCreate from './QuickCreate'
import UserMenu from './UserMenu'
import Notifications from './Notifications'
import Icon from './Icon'
import { DOCS, DOC_ICON, can } from '../util'
import { applyTheme, clearTheme } from '../theme'
import { watchTables } from '../stackTables'
import { usePlan } from '../plan.js'
import UpgradeModal from './UpgradeModal'

// Text is wrapped so the collapsed (icons-only) sidebar can hide it; the label stays available as a tooltip.
const Item = ({ to, children, end, lock }) => {
  const label = Children.toArray(children).filter((c) => typeof c === 'string').join('').trim()
  return <NavLink to={to} end={end} title={label}>{Children.map(children, (c) => (typeof c === 'string' ? (c.trim() ? <span className="lbl">{c.trim()}</span> : null) : c))}{lock && <Icon name="lock" size={13} className="navlock" />}</NavLink>
}
const KEY = 'tb_side_collapsed'

export default function Layout() {
  const { me, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem(KEY) === '1' } catch { return false } })
  const toggleSide = () => setCollapsed((c) => { try { localStorage.setItem(KEY, c ? '0' : '1') } catch { /* ignore */ } return !c })
  const loc = useLocation()
  useEffect(() => { prefetchScreens() }, [])
  useEffect(() => watchTables(), []) // label table cells so phones can show them as cards
  useEffect(() => { applyTheme(); return clearTheme }, []) // the chosen theme only applies inside the app, not on the landing and login pages
  useEffect(() => { // Esc closes the drawer
    if (!open) return
    const h = (e) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [open])
  const role = me?.user.role
  const { has } = usePlan()
  if (!me) return <div className="empty">Loading…</div>
  const docLinks = (side) => Object.entries(DOCS).filter(([, d]) => d.side === side).map(([k, d]) => <Item key={k} to={`/app/d/${k}`} lock={d.side === 'purchase' && !has('purchases')}><Icon name={DOC_ICON[k]} /> {d.plural}</Item>)
  // Bottom tab bar for phones (the sidebar becomes the "More" drawer there).
  const tabs = me.user.superadmin ? [{ to: '/app', end: true, icon: 'dashboard', label: 'Home' }]
    : role === 'sales' ? [{ to: '/app/customers', icon: 'users', label: 'Customers' }, { to: '/app/d/invoice', icon: 'invoice', label: 'Invoices' }, { to: '/app/items', icon: 'package', label: 'Items' }]
    : [{ to: '/app', end: true, icon: 'dashboard', label: 'Home' }, { to: '/app/d/invoice', icon: 'invoice', label: 'Sales' }, { to: '/app/items', icon: 'package', label: 'Items' },
       ...(role === 'staff' ? [{ to: '/app/payments', icon: 'wallet', label: 'Payments' }] : [{ to: '/app/accounting', icon: 'book', label: 'Accounting' }])]
  return (
    <div className={'shell' + (collapsed ? ' collapsed' : '')} onClick={() => open && setOpen(false)}>
      {open && <div className="sidebg noprint" aria-hidden="true" />}
      <aside className={'side' + (open ? ' open' : '')}>
        <button type="button" className="side-x" aria-label="Close menu" onClick={(e) => { e.stopPropagation(); setOpen(false) }}><Icon name="x" size={18} /></button>
        <div className="side-head">
          <button type="button" className="side-toggle" onClick={toggleSide} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}><Icon name="menu" size={19} /></button>
          <Link to={role === 'sales' ? '/app/customers' : '/app'} className="logo" title="Go to dashboard">{me.company.logo ? <><img className="biz" src={me.company.logo} alt="" /><span className="nm">{me.company.name || 'TrackBill'}</span></> : <><Logo /><span className="nm">TrackBill</span></>}</Link>
        </div>
        {me.user.superadmin ? (
          <>
            <h6>Platform</h6>
            <Item to="/app/admin" end><Icon name="shield" /> Platform admin</Item>
            <Item to="/app/admin/plans"><Icon name="wallet" /> Plans</Item>
          </>
        ) : role === 'sales' ? null : (
          <Item to="/app" end><Icon name="dashboard" /> Dashboard</Item>
        )}
        {!me.user.superadmin && (
          <>
        <h6>Sales</h6>
        <Item to="/app/customers"><Icon name="users" /> Customers</Item>
        {docLinks('sales')}
        {can(role, 'manageRecurring') && <Item to="/app/recurring" lock={!has('recurring')}><Icon name="repeat" /> Recurring invoices</Item>}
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
        {role !== 'staff' && role !== 'sales' && (
          <>
        <h6>Accounting</h6>
        <Item to="/app/accounting" lock={!has('accounting')}><Icon name="book" /> Books of accounts</Item>
          </>
        )}
          </>
        )}
        <h6>Account</h6>
        {(role === 'owner' || role === 'admin') && !me.user.superadmin && <Item to="/app/activity" lock={!has('activity')}><Icon name="history" /> Activity log</Item>}
        <Item to="/app/settings"><Icon name="settings" /> Settings</Item>
      </aside>
      <div className="main">
        <header className="top noprint">
          <div className="row topl">
            <button className="btn sm burger" onClick={(e) => { e.stopPropagation(); setOpen(!open) }} aria-label="Menu"><Icon name="menu" /></button>
            <strong className="coname">{me.company.name || 'Your business'}</strong>
            {me.plan && !me.user.superadmin && <Link to="/app/settings?tab=plan" className={'planpill ' + me.plan.key} title="Your plan. Click to see plans">{me.plan.name}<span className="hide-sm"> plan</span></Link>}
          </div>
          <div className="row">
            {!me.user.superadmin && role !== 'sales' && <Notifications userId={me.user.id} />}
            {!me.user.superadmin && <QuickCreate role={role} />}
            <UserMenu name={me.user.name} roleLabel={me.user.superadmin ? 'Super admin' : role} onLogout={logout} />
          </div>
        </header>
        <div className="content">
          {/* Only this area changes between pages. key resets a crashed page when you navigate away from it. */}
          <ErrorBoundary key={loc.key}><Suspense fallback={<div className="empty">Loading…</div>}><Outlet /></Suspense></ErrorBoundary>
        </div>
        <UpgradeModal />
        <nav className="tabbar noprint" aria-label="Main" onClick={(e) => e.stopPropagation()}>
          {tabs.map((t) => <NavLink key={t.to} to={t.to} end={t.end}><Icon name={t.icon} size={22} /><span>{t.label}</span></NavLink>)}
          <button type="button" className={open ? 'on' : ''} onClick={() => setOpen(!open)} aria-label="More menu"><Icon name="menu" size={22} /><span>More</span></button>
        </nav>
        {!me.company.gst_scheme && !me.user.superadmin && (role === 'owner' || role === 'admin') && <GstSetup />}
      </div>
    </div>
  )
}
