// Sends browser errors to the server, which forwards them to Sentry (when SENTRY_DSN is set). Nothing is sent otherwise.
let sentCount = 0
export function reportError(err, where = 'browser') {
  if (sentCount >= 5) return // a broken page can fire in a loop
  sentCount++
  const e = err instanceof Error ? err : new Error(String(err))
  fetch('/api/client-error', { method: 'POST', headers: { 'content-type': 'application/json' }, keepalive: true,
    body: JSON.stringify({ message: e.message, stack: e.stack, page: location.pathname, where }) }).catch(() => {})
}
export function watchErrors() {
  window.addEventListener('error', (ev) => reportError(ev.error || ev.message))
  window.addEventListener('unhandledrejection', (ev) => reportError(ev.reason, 'promise'))
}
