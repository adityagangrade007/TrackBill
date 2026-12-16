import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import Icon from '../components/Icon'
import { BASE } from '../api'
import Paper from '../components/Paper'
import { DOCS } from '../util'
import { printPage } from '../native'

export default function PublicDoc() {
  const { token } = useParams()
  const [d, setD] = useState(null), [err, setErr] = useState('')
  useEffect(() => {
    fetch(`${BASE}/public/${token}`).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); setD(j) }).catch((e) => setErr(e.message))
  }, [token])
  if (err) return <div className="empty"><b>Unavailable</b>{err}</div>
  if (!d) return <div className="empty">Loading…</div>
  return (
    <div style={{ padding: '24px 12px', background: 'var(--bg)', minHeight: '100vh' }}>
      <div className="row noprint" style={{ justifyContent: 'center', marginBottom: 16 }}><button className="btn primary" onClick={() => printPage()}><Icon name="printer" /> Print / Save as PDF</button></div>
      <Paper d={d} cfg={DOCS[d.type]} co={d.company} balance={d.total - d.paid} />
    </div>
  )
}
