import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Icon from './Icon'
import { LANGS, getLang, setLang, t, useLang } from '../i18n'

// Top-bar account menu: name and role open a dropdown with Settings and Log out.
export default function UserMenu({ name, roleLabel, onLogout }) {
  const [open, setOpen] = useState(false)
  useLang()
  const box = useRef(null)
  const nav = useNavigate()
  useEffect(() => {
    if (!open) return
    const away = (e) => box.current && !box.current.contains(e.target) && setOpen(false)
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc) }
  }, [open])
  const initial = (name || '?').trim().charAt(0).toUpperCase()
  return (
    <div className="qc um" ref={box}>
      <button className="um-btn" aria-haspopup="menu" aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpen(!open) }}>
        <span className="um-av">{initial}</span>
        <span className="um-name hide-sm">{name}</span>
        <Icon name="down" size={14} />
      </button>
      {open && (
        <div className="qc-menu um-menu" role="menu">
          <button type="button" className="xbtn qc-x" aria-label="Close menu" onClick={() => setOpen(false)}><Icon name="x" size={16} /></button>
          <div className="um-head"><b>{name}</b><span className="muted small" style={{ textTransform: 'capitalize' }}>{roleLabel}</span></div>
          <div className="qc-item" style={{ cursor: 'default', gap: 6 }}>{t('Language')}:
            {LANGS.map(([k, l]) => <button key={k} type="button" className={'btn sm ' + (getLang() === k ? 'primary' : '')} onClick={() => setLang(k)}>{l}</button>)}</div>
          <Link to="/app/settings" role="menuitem" className="qc-item" onClick={() => setOpen(false)}><Icon name="settings" size={16} /> {t('Settings')}</Link>
          <button role="menuitem" className="qc-item um-out" onClick={() => { setOpen(false); onLogout(); nav('/') }}><Icon name="logout" size={16} /> {t('Log out')}</button>
        </div>
      )}
    </div>
  )
}
