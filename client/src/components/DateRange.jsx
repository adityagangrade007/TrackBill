import { PRESETS, presetRange } from '../dateRange'

// value: { preset, from, to }. Picking a preset fills from/to; "Custom range" shows two date boxes.
export default function DateRange({ value, onChange, noAll = false }) {
  const pick = (preset) => onChange(preset === 'custom' ? { preset, from: value.from, to: value.to } : { preset, ...presetRange(preset) })
  return (
    <div className="row wrap" style={{ gap: 8 }}>
      <select value={value.preset} onChange={(e) => pick(e.target.value)} aria-label="Date range" style={{ width: 190 }}>
        {PRESETS.filter(([k]) => !(noAll && k === 'all')).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      {value.preset === 'custom' && (
        <>
          <input type="date" aria-label="From" value={value.from} max={value.to || undefined} onChange={(e) => onChange({ ...value, from: e.target.value })} style={{ width: 160 }} />
          <span className="muted">to</span>
          <input type="date" aria-label="To" value={value.to} min={value.from || undefined} onChange={(e) => onChange({ ...value, to: e.target.value })} style={{ width: 160 }} />
        </>
      )}
      {value.preset !== 'all' && value.preset !== 'custom' && <span className="muted small">{value.from} → {value.to}</span>}
    </div>
  )
}
