import { BASE, getToken } from './api'

// Live updates over Server-Sent Events. EventSource cannot send the login header, so this reads the stream with fetch.
// Reconnects by itself (with a growing pause) and stops when closed or when the login has ended.
export function openLive(onEvent) {
  let stopped = false, ctl = null, wait = 2000
  const run = async () => {
    while (!stopped) {
      ctl = new AbortController()
      try {
        const res = await fetch(BASE + '/notifications/stream', { headers: { Authorization: `Bearer ${getToken()}` }, signal: ctl.signal })
        if (res.status === 401 || res.status === 403) return
        if (!res.ok || !res.body) throw new Error('stream failed')
        wait = 2000
        const reader = res.body.getReader(), dec = new TextDecoder()
        let buf = ''
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          buf += dec.decode(value, { stream: true })
          let i
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i); buf = buf.slice(i + 2)
            const line = block.split('\n').find((l) => l.startsWith('data: '))
            if (line) { try { onEvent(JSON.parse(line.slice(6))) } catch { /* ignore a malformed line */ } }
          }
        }
      } catch { /* dropped connection: retry below */ }
      if (stopped) return
      await new Promise((r) => setTimeout(r, wait)); wait = Math.min(wait * 2, 30000)
    }
  }
  run()
  return () => { stopped = true; ctl?.abort() }
}
