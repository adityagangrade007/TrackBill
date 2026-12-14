import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from './Icon'
import { DOCS, DOC_ICON } from '../util'

// Top-bar "+ New" menu: jump straight to creating any document, customer, vendor, item or expense.
// What is offered depends on the user's role (accountants only record money; staff cannot see expenses).
function groups(role) {
  const doc = (k) => ({ to: `/app/d/${k}/new`, label: DOCS[k].label, icon: DOC_ICON[k] })
  const canCreate = role !== 'accountant'
  const out = []
  if (canCreate) {
    out.push({ title: 'Sales', items: ['invoice', 'quotation', 'proforma', 'challan', 'credit_note'].map(doc) })
    if (role !== 'sales') out.push({ title: 'Purchases', items: ['purchase_order', 'purchase_bill', 'debit_note'].map(doc) })
  }
  const more = []
  if (canCreate) more.push({ to: '/app/customers?new=1', label: 'Customer', icon: 'users' }, ...(role === 'sales' ? [] : [{ to: '/app/vendors?new=1', label: 'Vendor', icon: 'warehouse' }, { to: '/app/items?new=1', label: 'Item', icon: 'package' }]))
  if (role !== 'staff' && role !== 'sales') more.push({ to: '/app/expenses?new=1', label: 'Expense', icon: 'receipt' })
  if (more.length) out.push({ title: 'More', items: more })
  return out
}

export default function QuickCreate({ role }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  useEffect(() => {
    if (!open) return
    const away = (e) => box.current && !box.current.contains(e.target) && setOpen(false)
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc) }
  }, [open])
  const sections = groups(role)
  if (!sections.length) return null
  return (
    <div className="qc" ref={box}>
      <button className="btn primary sm" aria-haspopup="menu" aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpen(!open) }}>
        <Icon name="plus" size={15} /> New <Icon name="down" size={14} />
      </button>
      {open && (
        <div className="qc-menu" role="menu">
          <button type="button" className="xbtn qc-x" aria-label="Close menu" onClick={() => setOpen(false)}><Icon name="x" size={16} /></button>
          {sections.map((g) => (
            <div key={g.title}>
              <div className="qc-title">{g.title}</div>
              {g.items.map((i) => (
                <Link key={i.to} to={i.to} role="menuitem" className="qc-item" onClick={() => setOpen(false)}><Icon name={i.icon} size={16} /> {i.label}</Link>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
