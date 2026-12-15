import * as webpush from 'web-push';
import { db } from './db.js';
import { buildNotifications, istToday } from './notifications.js';

// Browser push (shows a notification even when the app is closed). The VAPID key pair identifies this server to the browser's push service.
// Set VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY to choose your own; otherwise a pair is created once and kept in the database, so it survives restarts and redeploys.
let ready = null;
export function pushReady() {
  ready ||= (async () => {
    let pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
    if (!pub || !priv) {
      const row = await db.prepare("SELECT value FROM app_settings WHERE key='vapid'").get();
      if (row) ({ pub, priv } = JSON.parse(row.value));
      else {
        const k = webpush.generateVAPIDKeys();
        await db.prepare("INSERT OR IGNORE INTO app_settings(key,value) VALUES('vapid',?)").run(JSON.stringify({ pub: k.publicKey, priv: k.privateKey }));
        const again = JSON.parse((await db.prepare("SELECT value FROM app_settings WHERE key='vapid'").get()).value); // another instance may have won the race
        pub = again.pub; priv = again.priv;
      }
    }
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@trackbill.local', pub, priv);
    return pub;
  })();
  return ready;
}

export async function saveSubscription(uid, loginId, sub) {
  const { endpoint, keys } = sub || {};
  if (!String(endpoint || '').startsWith('https://') || !keys?.p256dh || !keys?.auth) throw Object.assign(new Error('Invalid push subscription'), { status: 400 });
  await db.prepare(`INSERT INTO push_subscriptions(user_id,login_id,endpoint,p256dh,auth) VALUES(?,?,?,?,?)
    ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, login_id=excluded.login_id, p256dh=excluded.p256dh, auth=excluded.auth`).run(uid, loginId, endpoint, keys.p256dh, keys.auth);
}
export const removeSubscription = (loginId, endpoint) => db.prepare('DELETE FROM push_subscriptions WHERE endpoint=? AND login_id=?').run(String(endpoint || ''), loginId);

async function sendTo(rows, payload) {
  await pushReady();
  let sent = 0;
  await Promise.all(rows.map(async (r) => {
    try {
      await webpush.sendNotification({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, JSON.stringify(payload), { TTL: 12 * 3600 });
      sent++;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) await db.prepare('DELETE FROM push_subscriptions WHERE id=?').run(r.id); // the browser says it is gone
      else console.error('push failed:', e.statusCode || e.message);
    }
  }));
  return sent;
}
export const sendTest = async (loginId) => sendTo(await db.prepare('SELECT * FROM push_subscriptions WHERE login_id=?').all(loginId),
  { title: 'TrackBill notifications are on', body: 'You will be alerted here about overdue and soon-due payments.', url: '/app', tag: 'test' });

// Once a day (from 9:00 India time) every business with subscribed devices gets one summary of what is overdue or due soon.
export async function runDigest({ now = istToday(), hour = new Date(Date.now() + 5.5 * 3600e3).getUTCHours() } = {}) {
  if (hour < 9) return 0;
  const subs = await db.prepare("SELECT * FROM push_subscriptions WHERE last_digest<>?").all(now);
  const byBiz = new Map();
  for (const s of subs) byBiz.set(s.user_id, [...(byBiz.get(s.user_id) || []), s]);
  let total = 0;
  for (const [uid, rows] of byBiz) {
    const list = await buildNotifications(uid, { role: 'staff', days: 3, now });
    const dues = list.filter((n) => n.type === 'invoice_due' || n.type === 'bill_due');
    const late = dues.filter((n) => n.late), soon = dues.filter((n) => !n.late), recv = dues.filter((n) => n.type === 'invoice_due').reduce((s, n) => s + n.amount, 0);
    if (dues.length) {
      const parts = [late.length && `${late.length} overdue`, soon.length && `${soon.length} due in the next 3 days`].filter(Boolean).join(', ');
      total += await sendTo(rows, { title: 'Payments need attention', body: parts + (recv ? ` · ₹${Math.round(recv).toLocaleString('en-IN')} to collect` : ''), url: late.length ? late[0].link : dues[0].link, tag: 'digest' });
    }
    await db.prepare(`UPDATE push_subscriptions SET last_digest=? WHERE user_id=?`).run(now, uid); // also when nothing was due: do not re-check all day
  }
  return total;
}
