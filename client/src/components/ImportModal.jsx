import { useState } from 'react'
import { api } from '../api'
import { FIELDS, REQUIRED, mapRows, parseCsv, templateCsv } from '../csv'
import Icon from './Icon'
import Modal from './Modal'

const LABEL = { customers: 'customers', vendors: 'vendors', items: 'items', documents: 'documents' }
const MAX = 2000

// kind 'documents' needs docType (invoice, quotation, purchase_order ...) and the plural label to show
export default function ImportModal({ kind, docType, label, onClose, onDone }) {
  const noun = kind === 'documents' ? label.toLowerCase() : LABEL[kind]
  const [parsed, setParsed] = useState(null), [fileName, setFileName] = useState(''), [err, setErr] = useState('')
  const [busy, setBusy] = useState(false), [result, setResult] = useState(null)

  const download = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([templateCsv(kind)], { type: 'text/csv' })); a.download = `trackbill-${kind === 'documents' ? docType : kind}-template.csv`; a.click()
  }
  const pick = async (e) => {
    const file = e.target.files[0]
    setErr(''); setParsed(null); setResult(null)
    if (!file) return
    if (/\.(xlsx|xls|xlsm)$/i.test(file.name)) return setErr('That is an Excel file. In Excel choose File → Save As → "CSV (Comma delimited)", then pick the CSV file here.')
    if (file.size > 2_000_000) return setErr('This file is too large. Split it into smaller files (up to 2,000 rows each).')
    setFileName(file.name)
    const table = parseCsv(await file.text())
    if (table.length < 2) return setErr('The file has no data rows. The first row must be the column headings.')
    const m = mapRows(table, kind)
    const missing = REQUIRED[kind].filter((f) => !m.recognised.includes(f))
    if (missing.length) return setErr(`Column${missing.length > 1 ? 's' : ''} not found: ${missing.join(', ')}. Download the template to see the expected headings.`)
    if (m.rows.length > MAX) return setErr(`The file has ${m.rows.length} rows. Please import at most ${MAX} at a time.`)
    setParsed(m)
  }
  const run = async () => {
    setBusy(true); setErr('')
    try { setResult(await api.post(kind === 'documents' ? `/import/documents/${docType}` : `/import/${kind}`, { rows: parsed.rows })) } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  const cols = parsed ? parsed.recognised : []
  return (
    <Modal title={`Import ${noun} from CSV`} onClose={() => (result ? onDone() : onClose())} wide>
      {err && <div className="alert err">{err}</div>}
      {!result && (
        <>
          <ol className="small" style={{ margin: '0 0 14px', paddingLeft: 18, lineHeight: 1.7 }}>
            <li>Download the template and fill it in (or use your own file with a heading row). Columns we understand: <b>{FIELDS[kind].join(', ')}</b>.</li>
            <li>From Excel use <b>File → Save As → CSV (Comma delimited)</b>.</li>
            {kind === 'documents'
              ? <li>Use one row per line item; rows with the same <b>Number</b> become one document. Fill the date, party and other details on the first row. Numbers that already exist are skipped, parties not found are created, and stock levels are not changed.</li>
              : <li>Choose the file below. Names that already exist are skipped, so it is safe to import twice.</li>}
            {kind === 'documents' && <li>Choose the file below. It is safe to import twice.</li>}
          </ol>
          <div className="row mb wrap">
            <button type="button" className="btn" onClick={download}><Icon name="download" /> Download template</button>
            <label className="btn primary" style={{ cursor: 'pointer' }}><Icon name="upload" /> Choose CSV file<input type="file" accept=".csv,.txt,text/csv" hidden onChange={pick} /></label>
            {fileName && <span className="muted small">{fileName}</span>}
          </div>
        </>
      )}
      {parsed && !result && (
        <>
          <div className="alert info"><b>{parsed.rows.length}</b> row{parsed.rows.length === 1 ? '' : 's'} found{kind === 'documents' && <> in <b>{new Set(parsed.rows.map((r) => r.number)).size}</b> {noun}</>}. Using columns: {cols.join(', ')}.{parsed.ignored.length > 0 && <> Ignored: {parsed.ignored.join(', ')}.</>}</div>
          <div className="card tbl" style={{ boxShadow: 'none' }}>
            <table><thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
              <tbody>{parsed.rows.slice(0, 5).map((r, i) => <tr key={i}>{cols.map((c) => <td key={c} className="small">{r[c]}</td>)}</tr>)}</tbody></table>
          </div>
          {parsed.rows.length > 5 && <p className="muted small">Showing the first 5 rows.</p>}
          <div className="row mt" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button type="button" className="btn primary" disabled={busy} onClick={run}>{busy ? 'Importing…' : kind === 'documents' ? `Import ${new Set(parsed.rows.map((r) => r.number)).size} ${noun}` : `Import ${parsed.rows.length} ${noun}`}</button>
          </div>
        </>
      )}
      {result && (
        <>
          <div className={'alert ' + (result.created ? 'ok' : 'info')}>
            <b>{result.created}</b> added{result.skipped > 0 && <>, <b>{result.skipped}</b> skipped (already exist)</>}{result.errorCount > 0 && <>, <b>{result.errorCount}</b> had problems</>}.{result.partiesCreated > 0 && <> {result.partiesCreated} new {result.partiesCreated === 1 ? 'party was' : 'parties were'} added.</>}
          </div>
          {result.errors.length > 0 && (
            <div className="card tbl" style={{ boxShadow: 'none', maxHeight: 220 }}>
              <table><thead><tr><th>Row in file</th><th>Problem</th></tr></thead>
                <tbody>{result.errors.map((e, i) => <tr key={i}><td>{e.row}</td><td className="small">{e.message}</td></tr>)}</tbody></table>
            </div>
          )}
          {result.errorCount > result.errors.length && <p className="muted small">Showing the first {result.errors.length} problems.</p>}
          <p className="muted small">Fix the rows above in your file and import again. Rows already added will be skipped.</p>
          <div className="row mt" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn primary" onClick={onDone}>Done</button></div>
        </>
      )}
    </Modal>
  )
}
