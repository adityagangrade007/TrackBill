// Live connections for the notification bell (Server-Sent Events). One business can have several open tabs and team members.
// In memory only: fine for a single server process; the browser reconnects by itself after a restart.
const rooms = new Map(); // business id -> Set of responses

export function subscribe(uid, res) {
  if (!rooms.has(uid)) rooms.set(uid, new Set());
  rooms.get(uid).add(res);
  res.on('close', () => { const s = rooms.get(uid); s?.delete(res); if (s && !s.size) rooms.delete(uid); });
}
export function publish(uid, event) {
  const s = rooms.get(uid);
  if (!s) return;
  const line = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of s) { try { res.write(line); } catch { /* closed; removed by its close handler */ } }
}
// A comment line every 25 s keeps proxies from closing an idle connection.
setInterval(() => { for (const s of rooms.values()) for (const res of s) { try { res.write(': ping\n\n'); } catch { /* ignore */ } } }, 25000).unref();
export const liveCount = () => [...rooms.values()].reduce((n, s) => n + s.size, 0);
