import { useState } from 'react'
import { api } from '../api'
import { FIELDS, mapRows, parseCsv, templateCsv } from '../csv'
import Icon from './Icon'
import Modal from './Modal'

const LABEL = { customers: 'customers', vendors: 'vendors', items: 'items' }
const MAX = 2000

export default function ImportModal({ kind, onClose, onDone }) {
  const [parsed, setParsed] = useState(null), [fileName, setFileName] = useState(''), [err, setErr] = useState('')
  const [busy, setBusy] = useState(false), [result, setResult] = useState(null)

  const download = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([templateCsv(kind)], { type: 'text/csv' })); a.download = `trackbill-${kind}-template.csv`; a.click()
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
    if (!m.recognised.includes('name')) return setErr('No "Name" column found. Download the template to see the expected headings.')
    if (m.rows.length > MAX) return setErr(`The file has ${m.rows.length} rows. Please import at most ${MAX} at a time.`)
    setParsed(m)
  }
  const run = async () => {
    setBusy(true); setErr('')
    try { setResult(await api.post(`/import/${kind}`, { rows: parsed.rows })) } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  const cols = parsed ? parsed.recognised : []
  return (
    <Modal title={`Import ${LABEL[kind]} from CSV`} onClose={() => (result ? onDone() : onClose())} wide>
      {err && <div className="alert err">{err}</div>}
      {!result && (
        <>
          <ol className="small" style={{ margin: '0 0 14px', paddingLeft: 18, lineHeight: 1.7 }}>
            <li>Download the template and fill it in (or use your own file with a heading row). Columns we understand: <b>{FIELDS[kind].join(', ')}</b>.</li>
            <li>From Excel use <b>File → Save As → CSV (Comma delimited)</b>.</li>
            <li>Choose the file below. Names that already exist are skipped, so it is safe to import twice.</li>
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
          <div className="alert info"><b>{parsed.rows.length}</b> row{parsed.rows.length === 1 ? '' : 's'} found. Using columns: {cols.join(', ')}.{parsed.ignored.length > 0 && <> Ignored: {parsed.ignored.join(', ')}.</>}</div>
          <div className="card tbl" style={{ boxShadow: 'none' }}>
            <table><thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
              <tbody>{parsed.rows.slice(0, 5).map((r, i) => <tr key={i}>{cols.map((c) => <td key={c} className="small">{r[c]}</td>)}</tr>)}</tbody></table>
          </div>
          {parsed.rows.length > 5 && <p className="muted small">Showing the first 5 rows.</p>}
          <div className="row mt" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button type="button" className="btn primary" disabled={busy} onClick={run}>{busy ? 'Importing…' : `Import ${parsed.rows.length} ${LABEL[kind]}`}</button>
          </div>
        </>
      )}
      {result && (
        <>
          <div className={'alert ' + (result.created ? 'ok' : 'info')}>
            <b>{result.created}</b> added{result.skipped > 0 && <>, <b>{result.skipped}</b> skipped (already exist)</>}{result.errorCount > 0 && <>, <b>{result.errorCount}</b> had problems</>}.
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
