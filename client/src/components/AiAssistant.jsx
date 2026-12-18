import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api } from '../api'
import Icon from './Icon'

const EXAMPLES = ['Quotation for Rahul, 10 chairs at 500 rupees, 18% GST', 'Quote Sharma Traders 5 laptops at 45000 with 5% discount', 'Make the GST 12% on all items']

// Chat panel in the bottom-right corner. The user types what the document should contain; the answer fills the form (nothing is saved until they press Save).
export default function AiAssistant({ type, getDraft, onApply, onClose }) {
  const [msgs, setMsgs] = useState([{ who: 'ai', text: 'Hi! Tell me what to quote and I will fill the form for you. You can then ask for changes, like "make GST 12%".' }])
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [enabled, setEnabled] = useState(null), [min, setMin] = useState(false)
  const end = useRef(null)
  useEffect(() => { api.get('/ai/status').then((r) => setEnabled(r.enabled)).catch(() => setEnabled(false)) }, [])
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [msgs, busy])
  useEffect(() => {
    const h = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h)
  }, [onClose])
  const send = async (prompt) => {
    const p = (prompt ?? text).trim()
    if (!p || busy) return
    setText(''); setBusy(true); setMsgs((m) => [...m, { who: 'me', text: p }])
    try {
      const r = await api.post('/ai/document', { type, prompt: p, draft: getDraft() })
      onApply(r)
      setMsgs((m) => [...m, { who: 'ai', text: r.reply, items: r.items, party: r.party_name, matched: !!r.party_id, taxed: r.taxed, warnings: r.warnings }])
    } catch (e) { setMsgs((m) => [...m, { who: 'ai', text: e.message, bad: true }]) } finally { setBusy(false) }
  }
  return createPortal(
    <div className={'aichat' + (min ? ' min' : '')} role="dialog" aria-label="AI assistant" onSubmit={(e) => e.stopPropagation()}>
      <div className="aichat-head" onClick={() => min && setMin(false)} style={min ? { cursor: 'pointer' } : undefined}><span className="aichat-ic"><Icon name="sparkle" size={16} /></span><div><b>AI assistant</b><div className="small">{min ? 'Click to reopen' : 'Describe it, I fill the form'}</div></div>
        <button type="button" className="xbtn" aria-label={min ? 'Open assistant' : 'Minimise assistant'} title={min ? 'Open' : 'Minimise'} onClick={(e) => { e.stopPropagation(); setMin(!min) }}><Icon name={min ? 'up' : 'down'} size={16} /></button>
        <button type="button" className="xbtn" aria-label="Close assistant" title="Close" onClick={(e) => { e.stopPropagation(); onClose() }}><Icon name="x" size={16} /></button></div>
      <div className="aichat-body">
        {enabled === false && <div className="alert err">The AI assistant is not set up on this server yet. Ask your administrator to add a free GEMINI_API_KEY.</div>}
        {msgs.map((m, i) => (
          <div key={i} className={'aimsg ' + m.who + (m.bad ? ' bad' : '')}>
            <div>{m.text}</div>
            {m.items?.length > 0 && (
              <div className="aisum">{m.party && <div><b>{m.party}</b>{!m.matched && <span className="muted"> (new customer, added when you save)</span>}</div>}
                {m.items.map((l, k) => <div key={k}>{l.qty} × {l.name} @ ₹{l.rate} · {m.taxed === false ? 'no GST' : `GST ${l.gst_rate}%`}</div>)}</div>)}
            {m.warnings?.map((w, k) => <div key={k} className="small aiwarn">• {w}</div>)}
            {m.taxed === false && <a className="btn sm" style={{ marginTop: 8 }} href="/app/settings" target="_blank" rel="noreferrer">Open Settings in a new tab</a>}
          </div>))}
        {busy && <div className="aimsg ai"><span className="aidots"><i /><i /><i /></span></div>}
        {msgs.length === 1 && enabled && <div className="aiex">{EXAMPLES.map((x) => <button key={x} type="button" className="btn sm" onClick={() => send(x)}>{x}</button>)}</div>}
        <div ref={end} />
      </div>
      <form className="aichat-in" onSubmit={(e) => { e.preventDefault(); send() }}>
        <input autoFocus value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder="e.g. Quotation for Rahul, 10 items at 500, 18% GST" aria-label="Message the assistant" disabled={enabled === false} />
        <button className="btn primary" disabled={busy || !text.trim() || enabled === false} aria-label="Send">Send</button>
      </form>
    </div>, document.body)
}
