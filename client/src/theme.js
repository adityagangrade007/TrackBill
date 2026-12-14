// Look & feel: stored per device. A theme sets CSS variables through <html data-theme>, and an optional accent colour overrides the theme's brand colour.
export const THEMES = [
  { id: 'indigo', name: 'Indigo', note: 'Default', brand: '#4f46e5', side: '#0f172a', bg: '#f6f7fb' },
  { id: 'emerald', name: 'Emerald', note: 'Fresh green', brand: '#059669', side: '#0b1f1a', bg: '#f4f8f6' },
  { id: 'ocean', name: 'Ocean', note: 'Calm blue', brand: '#0284c7', side: '#0a1b2e', bg: '#f3f7fb' },
  { id: 'sunset', name: 'Sunset', note: 'Warm orange', brand: '#ea580c', side: '#1f1511', bg: '#faf6f3' },
  { id: 'rose', name: 'Rose', note: 'Bold pink-red', brand: '#e11d48', side: '#1f1119', bg: '#faf5f7' },
  { id: 'graphite', name: 'Graphite', note: 'Serious and neutral', brand: '#334155', side: '#111827', bg: '#f4f5f7' },
  { id: 'dark', name: 'Dark', note: 'Easy on the eyes', brand: '#6d74f0', side: '#080d19', bg: '#0b1220' },
]
const KEY = 'tb_theme', ACCENT = 'tb_accent'
const HEX = /^#[0-9a-f]{6}$/i

export const getTheme = () => { try { const t = localStorage.getItem(KEY); return THEMES.some((x) => x.id === t) ? t : 'indigo' } catch { return 'indigo' } }
export const getAccent = () => { try { const a = localStorage.getItem(ACCENT) || ''; return HEX.test(a) ? a : '' } catch { return '' } }

const mix = (hex, to, amt) => {
  const c = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const [a, b] = [c(hex), c(to)]
  return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * amt).toString(16).padStart(2, '0')).join('')
}
const ACCENT_VARS = ['--brand', '--brand-d', '--brand-l', '--brand-2', '--ring']

export function applyTheme(theme = getTheme(), accent = getAccent()) {
  const el = document.documentElement
  if (theme === 'indigo') el.removeAttribute('data-theme')
  else el.setAttribute('data-theme', theme)
  if (accent) {
    const dark = theme === 'dark'
    el.style.setProperty('--brand', accent)
    el.style.setProperty('--brand-d', mix(accent, '#000000', 0.18))
    el.style.setProperty('--brand-l', dark ? mix(accent, '#111a2c', 0.8) : mix(accent, '#ffffff', 0.88))
    el.style.setProperty('--brand-2', dark ? mix(accent, '#000000', 0.35) : mix(accent, '#ffffff', 0.55))
    el.style.setProperty('--ring', accent + '2e')
  } else ACCENT_VARS.forEach((v) => el.style.removeProperty(v))
}
export const clearTheme = () => { const el = document.documentElement; el.removeAttribute('data-theme'); ACCENT_VARS.forEach((v) => el.style.removeProperty(v)) }
export function saveTheme(theme, accent) {
  try { localStorage.setItem(KEY, theme); if (accent) localStorage.setItem(ACCENT, accent); else localStorage.removeItem(ACCENT) } catch { /* private mode: still applies for this visit */ }
  applyTheme(theme, accent)
}
