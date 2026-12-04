import { useEffect, useState, useCallback } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { api, getToken, setToken } from './api'
import { AuthCtx } from './auth'
import Landing from './pages/Landing'
import { Login, Signup } from './pages/Auth'
import Layout from './components/Layout'
import Dashboard from './pages/Dashboard'
import Parties from './pages/Parties'
import Items from './pages/Items'
import DocList from './pages/DocList'
import DocForm from './pages/DocForm'
import DocView from './pages/DocView'
import Expenses from './pages/Expenses'
import Statement from './pages/Statement'
import Payments from './pages/Payments'
import Reports from './pages/Reports'
import PublicDoc from './pages/PublicDoc'
import Admin from './pages/Admin'
import Settings from './pages/Settings'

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
  const guard = (el) => (getToken() ? el : <Navigate to="/login" replace />)

  return (
    <AuthCtx.Provider value={{ me, login, logout, refresh }}>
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
    </AuthCtx.Provider>
  )
}
