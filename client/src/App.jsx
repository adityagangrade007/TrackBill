import { lazy, Suspense, useEffect, useState, useCallback } from 'react'
import { Navigate, Route, Routes, useParams } from 'react-router-dom'
import { api, getToken, setToken } from './api'
import { AuthCtx } from './auth'
import ErrorBoundary from './components/ErrorBoundary'
import Landing from './pages/Landing'
import { Gate } from './components/Upgrade'

const ForgotPassword = lazy(() => import('./pages/Auth').then((m) => ({ default: m.ForgotPassword })))
const ResetPassword = lazy(() => import('./pages/Auth').then((m) => ({ default: m.ResetPassword })))
const Login = lazy(() => import('./pages/Auth').then((m) => ({ default: m.Login })))
const Signup = lazy(() => import('./pages/Auth').then((m) => ({ default: m.Signup })))
const Layout = lazy(() => import('./components/Layout'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Parties = lazy(() => import('./pages/Parties'))
const Items = lazy(() => import('./pages/Items'))
const DocList = lazy(() => import('./pages/DocList'))
const DocForm = lazy(() => import('./pages/DocForm'))
const DocView = lazy(() => import('./pages/DocView'))
const Expenses = lazy(() => import('./pages/Expenses'))
const Statement = lazy(() => import('./pages/Statement'))
const Payments = lazy(() => import('./pages/Payments'))
const Reports = lazy(() => import('./pages/Reports'))
const Accounting = lazy(() => import('./pages/Accounting'))
const PublicDoc = lazy(() => import('./pages/PublicDoc'))
const Admin = lazy(() => import('./pages/Admin'))
const AdminActivity = lazy(() => import('./pages/AdminActivity'))
const AdminPlans = lazy(() => import('./pages/AdminPlans'))
const PartyDetail = lazy(() => import('./pages/PartyDetail'))
const ItemDetail = lazy(() => import('./pages/ItemDetail'))
const Recurring = lazy(() => import('./pages/Recurring'))
const Activity = lazy(() => import('./pages/Activity'))
const Settings = lazy(() => import('./pages/Settings'))

const Loading = () => <div className="empty">Loading…</div>

const PURCHASE_TYPES = ['purchase_order', 'purchase_bill', 'debit_note']
function DocPlanGate({ children }) {
  const { type } = useParams()
  return PURCHASE_TYPES.includes(type) ? <Gate feature="purchases">{children}</Gate> : children
}
const SALES_TYPES = ['invoice', 'quotation', 'proforma', 'challan', 'credit_note']
function SalesDocGate({ children }) {
  const { type } = useParams()
  return SALES_TYPES.includes(type) ? children : <Navigate to="/app/customers" replace />
}

export default function App() {
  const [me, setMe] = useState(null)
  const [loading, setLoading] = useState(!!getToken())

  const refresh = useCallback(async () => {
    try { setMe(await api.get('/me')) } catch { setMe(null) } finally { setLoading(false) }
  }, [])
  useEffect(() => {
    if (!getToken()) return
    let live = true
    api.get('/me').then((m) => live && setMe(m)).catch(() => live && setMe(null)).finally(() => live && setLoading(false))
    return () => { live = false }
  }, [])

  const login = async (path, body) => {
    const r = await api.post(path, body)
    setToken(r.token)
    await refresh()
  }
  const logout = () => { setToken(null); setMe(null) }

  if (loading) return <div className="empty">Loading…</div>
  // the platform super admin only uses the admin page and their own account settings
  const biz = (el) => (me?.user.superadmin ? <Navigate to="/app/admin" replace /> : el)
  // a sales person only sees customers, items and sales documents; everything else bounces to Customers
  const isSales = me?.user.role === 'sales'
  const nonSales = (el) => (isSales ? <Navigate to="/app/customers" replace /> : biz(el))
  const salesDoc = (el) => (isSales ? <SalesDocGate>{el}</SalesDocGate> : biz(<DocPlanGate>{el}</DocPlanGate>))
  const guard = (el) => (getToken() ? el : <Navigate to="/login" replace />)

  return (
    <AuthCtx.Provider value={{ me, login, logout, refresh }}>
      {/* Outer fallback only covers the very first load of a top-level screen. Page changes inside the app are
          handled in <Layout>, so the sidebar and top bar are never torn down. */}
      <ErrorBoundary>
        <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/share/:token" element={<PublicDoc />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/login" element={getToken() ? <Navigate to="/app" replace /> : <Login />} />
        <Route path="/signup" element={getToken() ? <Navigate to="/app" replace /> : <Signup />} />
        <Route path="/app" element={guard(<Layout />)}>
          <Route index element={me?.user.superadmin ? <Navigate to="admin" replace /> : isSales ? <Navigate to="customers" replace /> : <Dashboard />} />
          <Route path="admin/activity" element={me?.user.superadmin ? <AdminActivity /> : <Navigate to="/app" replace />} />
          <Route path="admin/plans" element={me?.user.superadmin ? <AdminPlans /> : <Navigate to="/app" replace />} />
          <Route path="admin" element={me?.user.superadmin ? <Admin /> : <Navigate to="/app" replace />} />
          <Route path="customers" element={biz(<Parties type="customer" />)} />
          <Route path="vendors" element={nonSales(<Parties type="vendor" />)} />
          <Route path="parties/:id" element={biz(<PartyDetail />)} />
          <Route path="items/:id" element={biz(<ItemDetail />)} />
          <Route path="parties/:id/statement" element={biz(<Statement />)} />
          <Route path="items" element={biz(<Items />)} />
          <Route path="d/:type" element={salesDoc(<DocList />)} />
          <Route path="d/:type/new" element={salesDoc(<DocForm />)} />
          <Route path="d/:type/:id" element={salesDoc(<DocView />)} />
          <Route path="d/:type/:id/edit" element={salesDoc(<DocForm />)} />
          <Route path="expenses" element={nonSales(<Expenses />)} />
          <Route path="payments" element={nonSales(<Payments />)} />
          <Route path="reports" element={nonSales(<Reports />)} />
          <Route path="accounting" element={nonSales(<Gate feature="accounting"><Accounting /></Gate>)} />
          <Route path="recurring" element={me && !me.user.superadmin && ['owner', 'admin'].includes(me.user.role) ? <Gate feature="recurring"><Recurring /></Gate> : <Navigate to="/app" replace />} />
          <Route path="activity" element={me && !me.user.superadmin && ['owner', 'admin'].includes(me.user.role) ? <Gate feature="activity"><Activity /></Gate> : <Navigate to="/app" replace />} />
          <Route path="settings" element={<Settings />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
        </Suspense>
      </ErrorBoundary>
    </AuthCtx.Provider>
  )
}
