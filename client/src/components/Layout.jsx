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
import { t, useLang } from '../i18n'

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
  useLang()
  if (!me) return <div className="empty">{t('Loading…')}</div>
  const docLinks = (side) => Object.entries(DOCS).filter(([, d]) => d.side === side).map(([k, d]) => <Item key={k} to={`/app/d/${k}`} lock={d.side === 'purchase' && !has('purchases')}><Icon name={DOC_ICON[k]} /> {t(d.plural)}</Item>)
  // Bottom tab bar for phones (the sidebar becomes the "More" drawer there).
  const tabs = me.user.superadmin ? [{ to: '/app', end: true, icon: 'dashboard', label: t('Home') }]
    : role === 'sales' ? [{ to: '/app/customers', icon: 'users', label: t('Customers') }, { to: '/app/d/invoice', icon: 'invoice', label: t('Invoices') }, { to: '/app/items', icon: 'package', label: t('Items') }]
    : [{ to: '/app', end: true, icon: 'dashboard', label: t('Home') }, { to: '/app/d/invoice', icon: 'invoice', label: t('Sales') }, { to: '/app/items', icon: 'package', label: t('Items') },
       ...(role === 'staff' ? [{ to: '/app/payments', icon: 'wallet', label: t('Payments') }] : [{ to: '/app/accounting', icon: 'book', label: t('Accounting') }])]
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
            <h6>{t('Platform')}</h6>
            <Item to="/app/admin" end><Icon name="shield" /> {t('Platform admin')}</Item>
            <Item to="/app/admin/plans"><Icon name="wallet" /> {t('Plans')}</Item>
            <Item to="/app/admin/activity"><Icon name="history" /> Subscription activity</Item>
          </>
        ) : role === 'sales' ? null : (
          <Item to="/app" end><Icon name="dashboard" /> {t('Dashboard')}</Item>
        )}
        {!me.user.superadmin && (
          <>
        <h6>{t('Sales')}</h6>
        <Item to="/app/customers"><Icon name="users" /> {t('Customers')}</Item>
        {docLinks('sales')}
        {can(role, 'manageRecurring') && <Item to="/app/recurring" lock={!has('recurring')}><Icon name="repeat" /> {t('Recurring invoices')}</Item>}
        {role !== 'sales' && (
          <>
        <h6>{t('Purchases')}</h6>
        <Item to="/app/vendors"><Icon name="warehouse" /> {t('Vendors')}</Item>
        {docLinks('purchase')}
          </>
        )}
        <h6>{t(role === 'sales' ? 'Catalogue' : 'Stock & money')}</h6>
        <Item to="/app/items"><Icon name="package" /> {t(role === 'sales' ? 'Items' : 'Items & inventory')}</Item>
        {role !== 'staff' && role !== 'sales' && <Item to="/app/expenses"><Icon name="receipt" /> {t('Expenses')}</Item>}
        {role !== 'sales' && <Item to="/app/payments"><Icon name="wallet" /> {t('Payments')}</Item>}
        {role !== 'staff' && role !== 'sales' && <Item to="/app/reports"><Icon name="chart" /> {t('Reports')}</Item>}
        {role !== 'staff' && role !== 'sales' && (
          <>
        <h6>{t('Accounting')}</h6>
        <Item to="/app/accounting" lock={!has('accounting')}><Icon name="book" /> {t('Books of accounts')}</Item>
          </>
        )}
          </>
        )}
        <h6>{t('Account')}</h6>
        {(role === 'owner' || role === 'admin') && !me.user.superadmin && <Item to="/app/activity" lock={!has('activity')}><Icon name="history" /> {t('Activity log')}</Item>}
        <Item to="/app/settings"><Icon name="settings" /> {t('Settings')}</Item>
      </aside>
      <div className="main">
        <header className="top noprint">
          <div className="row topl">
            <button className="btn sm burger" onClick={(e) => { e.stopPropagation(); setOpen(!open) }} aria-label="Menu"><Icon name="menu" /></button>
            <strong className="coname">{me.company.name || t('Your business')}</strong>
            {me.plan && !me.user.superadmin && <Link to="/app/settings?tab=plan" className={'planpill ' + me.plan.key} title="Your plan. Click to see plans">{t(me.plan.name)}<span className="hide-sm"> {t('plan')}</span></Link>}
          </div>
          <div className="row">
            {!me.user.superadmin && role !== 'sales' && <Notifications userId={me.user.id} />}
            {!me.user.superadmin && <QuickCreate role={role} />}
            <UserMenu name={me.user.name} roleLabel={me.user.superadmin ? t('Super admin') : role} onLogout={logout} />
          </div>
        </header>
        <div className="content">
          {/* Only this area changes between pages. key resets a crashed page when you navigate away from it. */}
          <ErrorBoundary key={loc.key}><Suspense fallback={<div className="empty">{t('Loading…')}</div>}><Outlet /></Suspense></ErrorBoundary>
        </div>
        <UpgradeModal />
        <nav className="tabbar noprint" aria-label="Main" onClick={(e) => e.stopPropagation()}>
          {tabs.map((t) => <NavLink key={t.to} to={t.to} end={t.end}><Icon name={t.icon} size={22} /><span>{t.label}</span></NavLink>)}
          <button type="button" className={open ? 'on' : ''} onClick={() => setOpen(!open)} aria-label="More menu"><Icon name="menu" size={22} /><span>{t('More')}</span></button>
        </nav>
        {!me.company.gst_scheme && !me.user.superadmin && (role === 'owner' || role === 'admin') && <GstSetup />}
      </div>
    </div>
  )
}
