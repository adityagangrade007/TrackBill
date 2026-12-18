import { t, tl, useLang } from '../i18n'
import { useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import ImportModal from '../components/ImportModal'
import DateRange from '../components/DateRange'
import { makeRange } from '../dateRange'
import ScanModal from '../components/ScanModal'
import { usePlan } from '../plan.js'
import Icon from '../components/Icon'
import Pager from '../components/Pager'
import { usePage, usePaged, useDebounced } from '../useApi'
import { useAuth } from '../auth'
import { DOCS, can, inr, fmtDate, today } from '../util'

const PAGE = 25

export default function DocList() {
  useLang()
  const { has } = usePlan()
  const { type } = useParams()
  const cfg = DOCS[type]
  const role = useAuth().me?.user.role
  const [q, setQ] = useState(''), [status, setStatus] = useState(''), [importing, setImporting] = useState(false), [scanning, setScanning] = useState(false), [rng, setRng] = useState(() => makeRange('all'))
  const nav = useNavigate()
  const dq = useDebounced(q)
  const url = `/documents?type=${type}&q=${encodeURIComponent(dq)}${status ? `&status=${status}` : ''}${rng.from ? `&from=${rng.from}` : ''}${rng.to ? `&to=${rng.to}` : ''}`
  const [page, setPage] = usePage(url)
  const { data: rows, total: count, sum: grand, error: err, loading, reload } = usePaged(cfg ? url : '/me', page, PAGE)
  if (!cfg) return <Navigate to="/app" replace />
  const statuses = cfg.payable ? ['unpaid', 'partial', 'paid'] : cfg.statuses || []
  return (
    <>
      <div className="pagehead"><h1>{t(cfg.plural)}</h1><div className="row">{can(role, 'scanDoc') && has('scan') && <button className="btn" onClick={() => setScanning(true)}><Icon name="camera" /> {t('Scan')}</button>}{can(role, 'importCsv') && <button className="btn" onClick={() => setImporting(true)}><Icon name="upload" /> {t('Import')}</button>}{type === 'quotation' && can(role, 'writeDoc') && <Link className="btn aibtn" to="/app/d/quotation/new?ai=1" title="Describe the quotation and let AI fill it in"><Icon name="sparkle" size={15} /> AI</Link>}{can(role, 'writeDoc') && <Link className="btn primary" to={`/app/d/${type}/new`}>+ {t('New')} {tl(cfg.label)}</Link>}</div></div>
      {err && <div className="alert err">{err}</div>}
      <div className="toolbar">
        <input placeholder={t('Search number or party…')} value={q} onChange={(e) => setQ(e.target.value)} />
        <DateRange value={rng} onChange={setRng} />
        {statuses.length > 0 && <select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">{t('All statuses')}</option>{statuses.map((s) => <option key={s}>{s}</option>)}</select>}
      </div>
      <div className={'card tbl' + (loading ? ' dim' : '')}>
        {!rows ? <div className="empty">{t('Loading…')}</div> : rows.length === 0 ? <div className="empty"><b>{t('No')} {tl(cfg.plural)} {t('yet')}</b><Link to={`/app/d/${type}/new`}>{t('Create your first')} {tl(cfg.label)}</Link></div> : (
          <table><thead><tr><th>{t('Number')}</th><th>{cfg.party === 'vendor' ? 'Vendor' : 'Customer'}</th><th>{t('Date')}</th>{cfg.payable && <th>{t('Due')}</th>}<th className="right">{t('Total')}</th>{cfg.payable && <th className="right">{t('Balance')}</th>}<th>{t('Status')}</th></tr></thead>
            <tbody>{rows.map((r) => {
              const overdue = cfg.payable && r.status !== 'paid' && r.due_date && r.due_date < today()
              return (<tr key={r.id}><td><Link to={`/app/d/${type}/${r.id}`}><b>{r.number}</b></Link></td><td>{r.party_name || '—'}</td><td>{fmtDate(r.date)}</td>
                {cfg.payable && <td style={overdue ? { color: 'var(--bad)', fontWeight: 600 } : undefined}>{fmtDate(r.due_date)}</td>}
                <td className="right">{inr(r.total)}</td>{cfg.payable && <td className="right">{inr(r.total - r.paid)}</td>}<td><span className={'badge ' + r.status}>{t(r.status)}</span></td></tr>)
            })}</tbody>
            <tfoot><tr><td colSpan={cfg.payable ? 4 : 3} className="right"><b>Total ({count})</b></td><td className="right"><b>{inr(grand)}</b></td><td colSpan={cfg.payable ? 2 : 1} /></tr></tfoot></table>)}
        <Pager page={page} size={PAGE} total={count} onPage={setPage} loading={loading} />
      </div>
      {scanning && <ScanModal kind="document" docType={type} label={cfg.label} party={cfg.party} onClose={() => setScanning(false)} onResult={(draft) => nav(`/app/d/${type}/new`, { state: { scan: draft } })} />}
      {importing && <ImportModal kind="documents" docType={type} label={cfg.plural} onClose={() => setImporting(false)} onDone={() => { setImporting(false); reload() }} />}
    </>
  )
}
