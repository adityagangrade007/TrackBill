import { useEffect, useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth'
import { parseDocument, parseExpense } from '../ocr'
import Icon from './Icon'
import Modal from './Modal'

const MAX_EDGE = 2200

// Photos from a phone are huge; shrink them in the browser so the upload is fast. PDFs go up as they are.
async function prepare(file) {
  if (file.type === 'application/pdf') return { media_type: file.type, data: await toBase64(file) }
  if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) throw new Error('Choose a photo (JPG, PNG, WebP) or a PDF file.')
  try {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale)
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(bmp, 0, 0, c.width, c.height)
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85))
    return { media_type: 'image/jpeg', data: await toBase64(blob) }
  } catch { return { media_type: file.type, data: await toBase64(file) } }
}
const toBase64 = (blob) => new Promise((res, rej) => {
  const r = new FileReader()
  r.onload = () => res(String(r.result).split(',')[1] || '')
  r.onerror = () => rej(new Error('Could not read the file'))
  r.readAsDataURL(blob)
})

// kind 'document' (needs docType + label) or 'expense'. Calls onResult(draft); the caller shows it for review, nothing is saved here.
export default function ScanModal({ kind, docType, label, party, onClose, onResult }) {
  const { me } = useAuth()
  const [enabled, setEnabled] = useState(null), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [progress, setProgress] = useState(null)
  useEffect(() => { api.get('/scan/status').then((r) => setEnabled(r.enabled)).catch(() => setEnabled(false)) }, [])
  const pick = async (e) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    setErr(''); setBusy(true)
    try {
      // AI reader when the server has a key, otherwise the free reader that runs in this browser
      if (enabled) return onResult(await api.post('/scan', { kind, type: docType, ...(await prepare(file)) }))
      if (!/^image\/|^application\/pdf$/.test(file.type)) throw new Error('Choose a photo (JPG, PNG, WebP) or a PDF file.')
      setProgress(0)
      const { readText } = await import('../ocrRead')
      const text = await readText(file, setProgress)
      if (text.trim().length < 15) throw new Error('No text could be read from this file. Try a clearer, straighter photo.')
      if (kind === 'expense') return onResult(parseExpense(text))
      const draft = parseDocument(text, { isVendor: party === 'vendor', ownName: me.company.name, ownGstin: me.company.gstin })
      const [parties, items] = await Promise.all([api.get(`/parties?type=${party || 'customer'}`), api.get('/items')])
      const lc = (v) => String(v || '').toLowerCase().trim()
      const p = (draft.party_gstin && parties.find((x) => x.gstin && x.gstin.toUpperCase() === draft.party_gstin)) || parties.find((x) => draft.party_name && lc(x.name) === lc(draft.party_name))
      onResult({ ...draft, party_id: p?.id || null, items: draft.items.map((l) => ({ ...l, item_id: items.find((i) => lc(i.name) === lc(l.name))?.id || null })) })
    } catch (x) { setErr(x.message); setBusy(false); setProgress(null) }
  }
  const noun = kind === 'expense' ? 'bill or receipt' : (label || 'document').toLowerCase()
  return (
    <Modal title={`Scan a ${noun}`} onClose={busy ? () => {} : onClose}>
      {err && <div className="alert err">{err}</div>}
      <p className="small muted" style={{ marginTop: 0 }}>Upload a photo or PDF of a {noun}. We read it and fill in the form for you to check — nothing is saved until you press Save.
        {enabled ? ' The file is sent to Claude (Anthropic) to be read and is not stored by TrackBill.' : ' Reading happens in your browser: the file is not uploaded anywhere.'}</p>
      <label className={'btn primary' + (busy || enabled === null ? ' disabled' : '')} style={{ cursor: busy ? 'wait' : 'pointer' }}>
        <Icon name="upload" /> {busy ? (progress === null ? 'Reading…' : `Reading… ${Math.round(progress * 100)}%`) : 'Choose photo or PDF'}
        <input type="file" accept="image/*,application/pdf" hidden disabled={busy || enabled === null} onChange={pick} />
      </label>
      {busy && !enabled && <p className="small muted">The first scan downloads the reading engine (about 10 MB), so it can take a minute. Later scans are quicker.</p>}
      <p className="small muted">Tips: a straight, well-lit, sharp photo works best. Printed bills read far better than handwritten ones. Always check the numbers.</p>
    </Modal>
  )
}
