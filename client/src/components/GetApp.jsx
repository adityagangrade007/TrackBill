import { useEffect, useState } from 'react'
import Icon from './Icon'
import { inApp } from '../native'

export const APK_URL = '/downloads/trackbill.apk'

// "Get the app" buttons for the landing page.
// - Android APK: shown only once an APK file has actually been uploaded to /downloads.
// - Install: shown when the browser offers to install the site as an app (Chrome/Edge on Android and desktop).
export default function GetApp({ center = false }) {
  const [apk, setApk] = useState(false)
  const [prompt, setPrompt] = useState(null)
  useEffect(() => {
    let live = true
    fetch(APK_URL, { method: 'HEAD' }).then((r) => { if (live && r.ok && !/text\/html/.test(r.headers.get('content-type') || '')) setApk(true) }).catch(() => {})
    const on = (e) => { e.preventDefault(); setPrompt(e) }
    window.addEventListener('beforeinstallprompt', on)
    return () => { live = false; window.removeEventListener('beforeinstallprompt', on) }
  }, [])
  if (inApp() || (!apk && !prompt)) return null // nothing to offer, or already inside the app
  const install = async () => { prompt.prompt(); await prompt.userChoice; setPrompt(null) }
  return (
    <div className="getapp" style={center ? { justifyContent: "center", flexDirection: "column", textAlign: "center" } : undefined}>
      {apk && <a className="btn lg" href={APK_URL} download><Icon name="download" size={16} /> Download Android app</a>}
      {prompt && <button type="button" className="btn lg" onClick={install}><Icon name="download" size={16} /> Install app</button>}
      {apk && <div className="small muted">Android 6+ · tap the file, then allow “Install unknown apps” if asked.</div>}
    </div>
  )
}
