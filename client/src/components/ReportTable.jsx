import Icon from './Icon'
import { downloadCsv } from '../csv'

export const Table = ({ cols, rows, empty = 'No data for this period.', foot }) => rows.length === 0 ? <div className="empty">{empty}</div> : (
  <table><thead><tr>{cols.map((c) => <th key={c[0]} className={c[2] ? 'right' : ''}>{c[0]}</th>)}</tr></thead>
    <tbody>{rows.map((r, i) => <tr key={i}>{cols.map((c) => <td key={c[0]} className={c[2] ? 'right' : ''}>{c[1](r)}</td>)}</tr>)}</tbody>{foot}</table>)

// A report table with a title bar and an "Export CSV" button.
//   cols: [header, render(row), alignRight]  - what is shown on screen
//   csv:  [header, rawValue(row)]            - what is exported (plain numbers and ISO dates, no ₹ or formatting)
//   totalRow: optional extra last row for the export
export function Section({ title, rows, cols, csv, file, empty, foot, totalRow, children }) {
  const exportIt = () => downloadCsv(file, csv.map((c) => c[0]), [...rows.map((r) => csv.map((c) => c[1](r))), ...(totalRow ? [totalRow] : [])])
  return (
    <div className="card tbl">
      <div className="row between" style={{ padding: '16px 20px 0' }}>
        <h3 style={{ margin: 0 }}>{title}</h3>
        {rows.length > 0 && <button className="btn sm" onClick={exportIt}><Icon name="download" size={15} /> Export CSV</button>}
      </div>
      <Table rows={rows} cols={cols} empty={empty} foot={foot} />
      {children}
    </div>
  )
}

