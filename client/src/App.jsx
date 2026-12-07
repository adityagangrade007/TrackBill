import { lazy, Suspense, useEffect, useState, useCallback } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { api, getToken, setToken } from './api'
import { AuthCtx } from './auth'
import ErrorBoundary from './components/ErrorBoundary'
import Landing from './pages/Landing'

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
const PublicDoc = lazy(() => import('./pages/PublicDoc'))
const Admin = lazy(() => import('./pages/Admin'))
const Settings = lazy(() => import('./pages/Settings'))

const Loading = () => <div className="empty">Loading…</div>

export default function App() {
  const { pathname } = useLocation()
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
  const guard = (el) => (getToken() ? el : <Navigate to="/login" replace />)

  return (
    <AuthCtx.Provider value={{ me, login, logout, refresh }}>
      <ErrorBoundary key={pathname}>
        <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/share/:token" element={<PublicDoc />} />
        <Route path="/login" element={getToken() ? <Navigate to="/app" replace /> : <Login />} />
        <Route path="/signup" element={getToken() ? <Navigate to="/app" replace /> : <Signup />} />
        <Route path="/app" element={guard(<Layout />)}>
          <Route index element={me?.user.superadmin ? <Navigate to="admin" replace /> : <Dashboard />} />
          <Route path="admin" element={me?.user.superadmin ? <Admin /> : <Navigate to="/app" replace />} />
          <Route path="customers" element={<Parties type="customer" />} />
          <Route path="vendors" element={<Parties type="vendor" />} />
          <Route path="parties/:id/statement" element={<Statement />} />
          <Route path="items" element={<Items />} />
          <Route path="d/:type" element={<DocList />} />
          <Route path="d/:type/new" element={<DocForm />} />
          <Route path="d/:type/:id" element={<DocView />} />
          <Route path="d/:type/:id/edit" element={<DocForm />} />
          <Route path="expenses" element={<Expenses />} />
          <Route path="payments" element={<Payments />} />
          <Route path="reports" element={<Reports />} />
          <Route path="settings" element={<Settings />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
        </Suspense>
      </ErrorBoundary>
    </AuthCtx.Provider>
  )
}
