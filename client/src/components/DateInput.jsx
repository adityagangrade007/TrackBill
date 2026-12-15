import { useEffect, useRef, useState } from 'react'
import { fmtDate, parseDmy } from '../util'
import Icon from './Icon'

// A date box that always reads dd/mm/yyyy, whatever the browser's language is (the native date input follows the browser, which often shows mm/dd/yyyy).
// Same contract as <input type="date">: value is 'YYYY-MM-DD', onChange gets { target: { value } }. The calendar button opens the normal picker.
export default function DateInput({ value, onChange, min, max, required, style, className, disabled, ...rest }) {
  const [text, setText] = useState(value ? fmtDate(value) : '')
  const native = useRef(null), box = useRef(null)
  const [seen, setSeen] = useState(value)
  if (value !== seen) { // the page changed the date: follow it, but never overwrite what is being typed
    setSeen(value)
    if (parseDmy(text) !== (value || '')) setText(value ? fmtDate(value) : '')
  }
  const iso = parseDmy(text)
  const problem = !text.trim() ? (required ? 'Enter a date' : '') : !iso ? 'Use dd/mm/yyyy' : min && iso < min ? `Date cannot be before ${fmtDate(min)}` : max && iso > max ? `Date cannot be after ${fmtDate(max)}` : ''
  useEffect(() => { box.current?.setCustomValidity(problem) }, [problem])
  const type = (e) => {
    let t = e.target.value.replace(/[^\d/.-]/g, '').replace(/([/.-])[/.-]+/g, '$1')
    if (/^\d{2}$/.test(t) || /^\d{2}\/\d{2}$/.test(t)) { if (e.nativeEvent.inputType !== 'deleteContentBackward') t += '/' } // auto-add the slashes while typing
    setText(t.slice(0, 10))
    const v = parseDmy(t)
    if (v && !(min && v < min) && !(max && v > max)) onChange({ target: { value: v } })
    else if (!t.trim() && value) onChange({ target: { value: '' } })
  }
  const open = () => { const n = native.current; if (!n) return; try { n.showPicker() } catch { n.focus(); n.click() } }
  return (
    <span className={'dateinput ' + (className || '')} style={style}>
      <input ref={box} type="text" inputMode="numeric" placeholder="dd/mm/yyyy" autoComplete="off" maxLength={10} value={text} onChange={type} required={required} disabled={disabled}
        onBlur={() => { if (iso) setText(fmtDate(iso)); else if (!text.trim()) setText('') }} {...rest} />
      <button type="button" className="di-btn" tabIndex={-1} onClick={open} disabled={disabled} aria-label="Open calendar"><Icon name="calendar" size={16} /></button>
      <input ref={native} className="di-native" type="date" tabIndex={-1} aria-hidden="true" value={value || ''} min={min} max={max} onChange={(e) => e.target.value && onChange({ target: { value: e.target.value } })} />
    </span>
  )
}
