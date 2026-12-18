// Error reporting to Sentry (free developer plan) with no extra dependency: events are posted to Sentry's envelope endpoint.
// Set SENTRY_DSN to turn it on. Only the error, the route and the HTTP method are sent: never request bodies, tokens, emails or customer data.
const parse = () => {
  try { const u = new URL(process.env.SENTRY_DSN); return { key: u.username, project: u.pathname.replace(/\//g, ''), host: u.origin }; } catch { return null; }
};
export const monitorEnabled = () => !!(process.env.SENTRY_DSN && parse());
export const sent = []; // last events, for tests only

export async function report(err, ctx = {}) {
  if (!monitorEnabled()) return;
  const e = err instanceof Error ? err : new Error(String(err));
  const event = {
    event_id: crypto.randomUUID().replace(/-/g, ''), timestamp: Date.now() / 1000, platform: 'node', level: ctx.level || 'error',
    environment: process.env.NODE_ENV || 'development', release: process.env.RENDER_GIT_COMMIT?.slice(0, 7),
    server_name: ctx.source || 'server',
    exception: { values: [{ type: e.name || 'Error', value: String(e.message).slice(0, 500), stacktrace: { frames: String(e.stack || '').split('\n').slice(1, 25).reverse().map((l) => ({ filename: l.trim().slice(0, 200) })) } }] },
    tags: { source: ctx.source || 'server', ...(ctx.tags || {}) },
    request: ctx.method ? { method: ctx.method, url: String(ctx.route || '').slice(0, 200) } : undefined,
  };
  if (process.env.NODE_ENV === 'test') { sent.push(event); return; }
  const { key, project, host } = parse();
  try {
    await fetch(`${host}/api/${project}/envelope/?sentry_key=${key}&sentry_version=7`, {
      method: 'POST', headers: { 'content-type': 'application/x-sentry-envelope' },
      body: `${JSON.stringify({ event_id: event.event_id, sent_at: new Date().toISOString() })}\n${JSON.stringify({ type: 'event' })}\n${JSON.stringify(event)}`,
    });
  } catch { /* never let reporting break the app */ }
}
