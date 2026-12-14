import { useEffect } from 'react'
import Icon from './Icon'

// closable=false hides the cross and ignores Esc / backdrop clicks (used while a save is running or for the mandatory GST setup).
export default function Modal({ title, onClose, children, wide, closable = true }) {
  useEffect(() => {
    const h = (e) => e.key === 'Escape' && closable && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose, closable])
  useEffect(() => { // stop the page behind from scrolling while a dialog is open
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])
  return (
    <div className="modal-bg" onMouseDown={(e) => closable && e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          {closable && <button type="button" className="xbtn" onClick={onClose} aria-label="Close"><Icon name="x" size={18} /></button>}
        </div>
        {children}
      </div>
    </div>
  )
}
