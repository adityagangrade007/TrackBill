import express from 'express';
import compression from 'compression';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, dbKind, tx } from './db.js';
import { PLANS, PLAN_ORDER, FEATURES, effectivePlan, hasFeature, featureFor } from './plans.js';
import { DOC_IMPORT_MAX_DOCS, IMPORT_MAX, checkItem, checkParty, groupDocuments } from './importer.js';
import { assistantEnabled, draftFromPrompt } from './assistant.js';
import { SCAN_MAX_BYTES, SCAN_TYPES, scanEnabled, scanFile } from './scan.js';
import { FREQUENCIES, nextDate, runRecurring } from './recurring.js';
import { buildGstr1, buildGstr3b, GSTIN_RE } from './gstr.js';
import { auditMiddleware, listActivity } from './audit.js';
import { buildNotifications, publicNotifications } from './notifications.js';
import { subscribe } from './realtime.js';
import { pushReady, removeSubscription, runDigest, saveSubscription, sendTest } from './push.js';
import { DOC_TYPES, computeTotals, fiscalYear, r2 } from './gst.js';
import * as books from './accounting.js';
import { report } from './monitor.js';
import { mailEnabled, sendMail, resetEmail, planEmail, documentEmail } from './mail.js';
import { PRICES, addYear, billingEnabled, createOrder, verifyPayment, verifyWebhook } from './billing.js';

if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) throw new Error('JWT_SECRET must be set in production');
const SECRET = process.env.JWT_SECRET || 'trackbill-dev-secret-change-me';
const app = express();
app.disable('x-powered-by');
app.use(compression({ filter: (req, res) => (req.path === '/api/notifications/stream' ? false : compression.filter(req, res)) })); // never buffer the live stream
app.use(cors({ origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : true, exposedHeaders: ['X-Total-Count'] }));
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'same-origin' });
  next();
});
const smallJson = express.json({ limit: '2mb' });
app.use((req, res, next) => (req.path === '/api/scan' || req.path === '/api/billing/webhook' ? next() : smallJson(req, res, next)));

// Simple in-memory login throttle: 10 failed attempts per 15 minutes per IP + email.
const failures = new Map();
const WINDOW = 15 * 60 * 1000, MAX_FAILS = 10;
const throttleKey = (req) => `${req.ip}|${String(req.body?.email || '').toLowerCase()}`;
const throttled = (key) => {
  const f = failures.get(key);
  if (!f) return false;
  if (Date.now() - f.first > WINDOW) { failures.delete(key); return false; }
  return f.count >= MAX_FAILS;
};
const recordFailure = (key) => {
  const f = failures.get(key);
  if (!f || Date.now() - f.first > WINDOW) failures.set(key, { count: 1, first: Date.now() });
  else f.count++;
};

const wrap = (fn) => async (req, res) => {
  try { const r = await fn(req, res); if (r !== undefined && !res.headersSent) res.json(r); }
  catch (e) { if (!e.status || e.status >= 500) { console.error(e); report(e, { method: req.method, route: req.path }); } res.status(e.status || 500).json({ error: e.message || 'Server error', ...(e.upgrade ? { upgrade: true, feature: e.feature, need: e.need } : {}) }); }
};
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
const today = () => new Date().toISOString().slice(0, 10);

// Health check. Add ?probe=1 to time three back-to-back trivial database queries (shows connection cost vs steady-state latency).
app.get('/api/health', wrap(async (req) => {
  const out = { ok: true, db: dbKind };
  if (req.query.probe) {
    out.dbProbeMs = [];
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      await db.prepare('SELECT 1 v').get();
      out.dbProbeMs.push(Math.round(performance.now() - t0));
    }
  }
  return out;
}));

// ---------- auth ----------
const sign = (u) => jwt.sign({ id: u.id }, SECRET, { expiresIn: '7d' });
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email });

app.post('/api/auth/register', wrap(async (req) => {
  const { name, email, password, company } = req.body;
  if (!name || !email || !password) throw bad('Name, email and password are required');
  if (password.length < 6) throw bad('Password must be at least 6 characters');
  if (await db.prepare('SELECT 1 FROM users WHERE email=?').get(email.toLowerCase())) throw bad('Email already registered', 409);
  const id = await tx(async () => {
    const r = await db.prepare("INSERT INTO users(name,email,password_hash,plan) VALUES(?,?,?,'free')").run(name, email.toLowerCase(), bcrypt.hashSync(password, 10));
    await db.prepare('INSERT INTO companies(user_id,name) VALUES(?,?)').run(r.lastInsertRowid, company || name);
    await logPlan(Number(r.lastInsertRowid), 'joined', { to: 'free', actor: 'owner' });
    return Number(r.lastInsertRowid);
  });
  const u = await db.prepare('SELECT * FROM users WHERE id=?').get(id);
  return { token: sign(u), user: publicUser(u) };
}));

app.post('/api/auth/login', wrap(async (req) => {
  const { email, password } = req.body;
  const key = throttleKey(req);
  if (throttled(key)) throw bad('Too many failed attempts. Try again in 15 minutes.', 429);
  const u = await db.prepare('SELECT * FROM users WHERE email=?').get(String(email || '').toLowerCase());
  if (!u || !bcrypt.compareSync(String(password || ''), u.password_hash)) { recordFailure(key); throw bad('Invalid email or password', 401); }
  failures.delete(key);
  if (u.disabled) throw bad('This account is suspended. Please contact support.', 403);
  return { token: sign(u), user: publicUser(u) };
}));

// Password reset by email. The link holds a signed token tied to the current password hash, so it works once
// (changing the password invalidates it) and expires after 1 hour.
const resets = new Map();
app.post('/api/auth/forgot', wrap(async (req) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!email) throw bad('Enter your email address');
  if (!mailEnabled() && process.env.NODE_ENV !== 'test') throw bad('Email is not set up on this server yet. Ask your platform admin to reset your password.', 503);
  const key = `${req.ip}|${email}`, r = resets.get(key);
  if (r && Date.now() - r.first < 15 * 60e3 && r.count >= 3) throw bad('Too many requests. Try again in 15 minutes.', 429);
  resets.set(key, !r || Date.now() - r.first >= 15 * 60e3 ? { count: 1, first: Date.now() } : { ...r, count: r.count + 1 });
  const u = await db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (u && !u.disabled) {
    const token = jwt.sign({ id: u.id, ph: u.password_hash.slice(-12), purpose: 'reset' }, SECRET, { expiresIn: '1h' });
    const base = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || `${req.protocol}://${req.get('host')}`;
    const m = resetEmail(u.name, `${base.replace(/\/$/, '')}/reset-password?token=${encodeURIComponent(token)}`);
    try { await sendMail({ to: u.email, ...m }); } catch (e) { console.error('reset email failed:', e.message); throw bad('Could not send the email right now. Please try again later.', 502); }
  }
  return { ok: true }; // same answer whether or not the account exists
}));
app.post('/api/auth/reset', wrap(async (req) => {
  const password = String(req.body.password || '');
  if (password.length < 6) throw bad('Password must be at least 6 characters');
  let t; try { t = jwt.verify(String(req.body.token || ''), SECRET); } catch { throw bad('This reset link is invalid or has expired. Request a new one.', 400); }
  const u = t.purpose === 'reset' && await db.prepare('SELECT * FROM users WHERE id=?').get(t.id);
  if (!u || u.password_hash.slice(-12) !== t.ph) throw bad('This reset link is invalid or has expired. Request a new one.', 400);
  await db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(password, 10), u.id);
  userCache.delete(u.id);
  return { ok: true };
}));

// Browser errors (no login needed, so errors on the login page are caught too). Limited to 20 per minute per address.
const clientErrs = new Map();
app.post('/api/client-error', wrap(async (req) => {
  const c = clientErrs.get(req.ip), now = Date.now();
  if (!c || now - c.t > 60e3) clientErrs.set(req.ip, { t: now, n: 1 }); else if (++c.n > 20) return { ok: true };
  const b = req.body || {}, e = new Error(String(b.message || 'Unknown browser error').slice(0, 500));
  e.name = 'BrowserError'; e.stack = String(b.stack || '').slice(0, 4000);
  await report(e, { source: 'browser', method: 'GET', route: String(b.page || ''), tags: { where: String(b.where || 'browser').slice(0, 20) } });
  return { ok: true };
}));

app.get('/api/public/:token', wrap(async (req) => {
  const d = await db.prepare('SELECT * FROM documents WHERE share_token=?').get(String(req.params.token));
  if (!d) throw bad('This link is invalid or has been turned off', 404);
  d.items = await db.prepare('SELECT * FROM document_items WHERE document_id=? ORDER BY id').all(d.id);
  d.payments = [];
  const { user_id, ...rest } = d;
  const co = await company(user_id);
  return { ...rest, user_id: undefined, company: { name: co.name, gstin: co.gstin, address: co.address, city: co.city, state: co.state, pincode: co.pincode, phone: co.phone, email: co.email, bank_details: co.bank_details, logo: co.logo, gst_scheme: co.gst_scheme, upi_id: co.upi_id, stamp: co.stamp } };
}));

// ---------- plan payments (Razorpay) ----------
// Marks a paid order as done and gives the business its plan for a year. Safe to call twice (browser and webhook both do).
// Subscription history shown to the super admin (Activity page): who joined, paid, was changed by an admin, expired, suspended.
const logPlan = (userId, kind, o = {}) => db.prepare('INSERT INTO plan_events(user_id,kind,from_plan,to_plan,until,amount,actor,note) VALUES(?,?,?,?,?,?,?,?)')
  .run(userId, kind, o.from ?? null, o.to ?? null, o.until ?? null, o.amount ?? null, o.actor || 'system', o.note ?? null);
async function activatePlan(order, paymentId) {
  return await tx(async () => {
    const claim = await db.prepare("UPDATE plan_orders SET status='paid', payment_id=?, paid_at=? WHERE id=? AND status='created'").run(paymentId, new Date().toISOString().slice(0, 19).replace('T', ' '), order.id);
    if (!claim.changes) return false;
    const owner = await db.prepare('SELECT plan, plan_until FROM users WHERE id=?').get(order.user_id);
    const t = localToday();
    const base = owner.plan === order.plan && owner.plan_until && owner.plan_until >= t ? owner.plan_until : t; // renewing early adds a year on top
    const until = addYear(base);
    await db.prepare('UPDATE users SET plan=?, plan_until=? WHERE id=?').run(order.plan, until, order.user_id);
    await db.prepare('UPDATE plan_orders SET valid_until=? WHERE id=?').run(until, order.id);
    await logPlan(order.user_id, owner.plan === order.plan && owner.plan_until && owner.plan_until >= t ? 'renewed' : 'paid', { from: owner.plan || 'free', to: order.plan, until, amount: order.amount, actor: 'owner', note: paymentId });
    userCache.delete(order.user_id);
    return true;
  });
}
app.post('/api/billing/webhook', express.raw({ type: '*/*', limit: '1mb' }), wrap(async (req) => {
  const raw = req.body instanceof Buffer ? req.body.toString('utf8') : '';
  if (!verifyWebhook(raw, req.headers['x-razorpay-signature'])) throw bad('Invalid signature', 400);
  const ev = JSON.parse(raw || '{}');
  const pay = ev.payload?.payment?.entity;
  if ((ev.event === 'payment.captured' || ev.event === 'order.paid') && pay?.order_id) {
    const order = await db.prepare('SELECT * FROM plan_orders WHERE order_id=?').get(pay.order_id);
    if (order) await activatePlan(order, pay.id);
  }
  return { ok: true };
}));

// Short-lived cache of the logged-in user's row, so most requests need no user lookup.
// Cleared immediately whenever a role, suspension or membership changes.
const userCache = new Map();
const USER_TTL = 60 * 1000;
const getUser = async (id) => {
  const hit = userCache.get(id);
  if (hit && Date.now() - hit.at < USER_TTL) return hit.u;
  const u = await db.prepare('SELECT * FROM users WHERE id=?').get(id);
  if (u) userCache.set(id, { u, at: Date.now() });
  return u;
};

const ROLES = ['admin', 'accountant', 'staff', 'sales'];
// Sales person: customers, items (read-only) and sales documents only. No purchases, payments, expenses, reports or exports.
const SALES_DOCS = ['invoice', 'quotation', 'proforma', 'challan', 'credit_note'];
const SALES_PATHS = [
  /^\/(me|account|account\/password)$/,
  /^\/parties(\/\d+(\/(statement|overview))?)?$/, /^\/items$/, /^\/items\/\d+(\/overview)?$/, /^\/documents$/,
  /^\/documents\/\d+(\/(duplicate|convert|share|status|email))?$/,
  /^\/scan(\/status)?$/, /^\/ai\/(status|document)$/,
];
async function salesAllowed(req) {
  const { method, path } = req;
  if (!SALES_PATHS.some((r) => r.test(path))) return false;
  if (method === 'DELETE') return false;
  if (path.startsWith('/items') && method !== 'GET') return false;
  if (path.startsWith('/parties')) {
    if (method === 'GET') return req.query.type !== 'vendor';
    const id = path.match(/^\/parties\/(\d+)/)?.[1];
    if (id) { const p = await db.prepare('SELECT type FROM parties WHERE id=? AND user_id=?').get(id, req.uid); return !p || p.type === 'customer'; }
    return req.body?.type === 'customer';
  }
  if (path === '/documents') return SALES_DOCS.includes(method === 'GET' ? req.query.type : req.body?.type);
  const id = path.match(/^\/documents\/(\d+)/)?.[1];
  if (id) {
    const d = await db.prepare('SELECT type FROM documents WHERE id=? AND user_id=?').get(id, req.uid);
    if (d && !SALES_DOCS.includes(d.type)) return false;
    if (method === 'PUT' && !SALES_DOCS.includes(req.body?.type)) return false;
  }
  return true;
}
// Permission rules per role. Returns true when the request is allowed.
function allowed(role, method, path) {
  if (role === 'owner' || role === 'admin') return true;
  if (path.startsWith('/activity') || path.startsWith('/recurring') || path === '/export/backup') return false;
  if (path.startsWith('/push/')) return true; // every non-sales role can turn alerts on for their own device
  const write = method !== 'GET';
  if (path.startsWith('/users') || path.startsWith('/company') && write) return false;
  if (role === 'accountant') return !write || /^\/documents\/\d+\/payments$/.test(path) || path.startsWith('/payments/') || path.startsWith('/expenses');
  // staff
  if ((path.startsWith('/reports') && path !== '/reports/dashboard') || path.startsWith('/accounting') || path.startsWith('/expenses') || path.startsWith('/export')) return false;
  if (method === 'DELETE') return false;
  return true;
}
// Recurring invoices are created by a timer and, because free hosting sleeps when idle, also lazily here (at most every 5 minutes).
let lastKick = 0;
function kickRecurring() {
  if (Date.now() - lastKick < 5 * 60 * 1000) return;
  lastKick = Date.now();
  runDueRecurring().catch((e) => console.error('recurring run failed:', e.message));
}
export const runDueRecurring = (uid = null) => runRecurring({ saveDoc, today: () => localToday(), uid });
const localToday = () => { const d = new Date(Date.now() + 5.5 * 3600e3); return d.toISOString().slice(0, 10); }; // India time, so "today" matches the user's calendar
const auth = async (req, res, next) => {
  try {
    const t = (req.headers.authorization || '').replace('Bearer ', '');
    const u = await getUser(jwt.verify(t, SECRET).id);
    if (!u) throw new Error();
    kickRecurring();
    req.userId = u.id; req.role = u.owner_id ? u.role : 'owner'; req.uid = u.owner_id || u.id; req.superadmin = !!u.is_superadmin; req.suspended = !!u.disabled;
    req.plan = req.superadmin ? 'pro' : effectivePlan(u.owner_id ? await getUser(u.owner_id) : u, localToday());
  } catch { return res.status(401).json({ error: 'Please log in' }); }
  if (req.suspended) return res.status(403).json({ error: 'This account is suspended. Please contact support.' });
  try {
    const ok = req.role === 'sales' && !req.superadmin ? await salesAllowed(req) : allowed(req.role, req.method, req.path);
    if (!ok) return res.status(403).json({ error: 'Your role does not allow this action' });
    const feature = await featureFor(req, async (id) => (await db.prepare('SELECT type FROM documents WHERE id=? AND user_id=?').get(id, req.uid))?.type);
    if (feature && !hasFeature(req.plan, feature)) {
      const need = FEATURES[feature].need;
      return res.status(402).json({ error: `${FEATURES[feature].label} ${FEATURES[feature].plural ? 'are' : 'is'} included in the ${PLANS[need].name} plan. Upgrade your plan to use it.`, upgrade: true, feature, need });
    }
  } catch (e) { return next(e); }
  next();
};
app.use('/api', auth);
app.use('/api', auditMiddleware(getUser));

// Activity log: owner and admin only (see allowed()).
app.get('/api/activity', wrap(async (req, res) => {
  const { where, args } = await listActivity(req.uid, req.query);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200), offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  const rows = await db.prepare(`SELECT * FROM activity_log WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset);
  res.set('X-Total-Count', String((await db.prepare(`SELECT COUNT(*) c FROM activity_log WHERE ${where}`).get(...args)).c));
  return rows;
}));
// Only the owner can wipe the log (admins can read it). A single row stays behind recording who cleared it and how many entries went.
app.delete('/api/activity', wrap(async (req) => {
  if (req.role !== 'owner') throw bad('Only the business owner can delete the activity log', 403);
  const n = (await db.prepare('SELECT COUNT(*) c FROM activity_log WHERE user_id=?').get(req.uid)).c;
  if (!n) return { deleted: 0 };
  return await tx(async () => {
    await db.prepare('DELETE FROM activity_log WHERE user_id=?').run(req.uid);
    const u = await getUser(req.userId);
    await db.prepare('INSERT INTO activity_log(user_id,actor_id,actor_name,actor_role,action,entity,entity_id,label,detail,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(req.uid, req.userId, u?.name || '', req.role, 'delete', 'activity', null, 'Activity log', `Cleared ${n} entries`, new Date().toISOString());
    return { deleted: n };
  });
}));
// In-app notifications, worked out from live data each time (nothing is stored). ?days=N is how many days ahead "due soon" looks (default 3).
// Read/dismissed state lives in the browser.
app.get('/api/notifications', wrap(async (req) => {
  const days = Math.min(Math.max(parseInt(req.query.days, 10) || 3, 1), 30);
  return publicNotifications(await buildNotifications(req.uid, { role: req.role, days, now: localToday() }));
}));
// Live channel: the server writes a line whenever someone in the business changes something, so the bell can update at once.
app.get('/api/notifications/stream', (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 5000\n\n: connected\n\n');
  subscribe(req.uid, res);
});
// Browser push: the page asks for the public key, then registers the device's subscription.
app.get('/api/push/key', wrap(async () => ({ key: await pushReady() })));
app.post('/api/push/subscribe', wrap(async (req) => { await saveSubscription(req.uid, req.userId, req.body); return { ok: true }; }));
app.post('/api/push/unsubscribe', wrap(async (req) => { await removeSubscription(req.userId, req.body?.endpoint); return { ok: true }; }));
app.post('/api/push/test', wrap(async (req) => { const sent = await sendTest(req.userId); if (!sent) throw bad('No subscribed device found. Turn alerts on first.'); return { sent }; }));
export const runPushDigest = () => runDigest();
// Writes one "expired" entry per ended plan so the admin history shows when a business fell back to Free.
async function recordExpiries(today) {
  const rows = await db.prepare("SELECT id,plan,plan_until FROM users WHERE owner_id IS NULL AND is_superadmin=0 AND plan IN ('business','pro') AND plan_until IS NOT NULL AND plan_until<?").all(today);
  for (const u of rows) {
    if (await db.prepare("SELECT 1 FROM plan_events WHERE user_id=? AND kind='expired' AND until=?").get(u.id, u.plan_until)) continue;
    await logPlan(u.id, 'expired', { from: u.plan, to: 'free', until: u.plan_until });
  }
}
// Plan expiry emails to business owners: once when 7 days or fewer remain, once after it has ended (within 30 days).
// plan_remind remembers what was sent for the current end date, so a renewal (new end date) starts fresh.
export async function runPlanReminders(today = localToday()) {
  await recordExpiries(today).catch((e) => console.error('plan expiry log failed:', e.message));
  if (!mailEnabled() && process.env.NODE_ENV !== 'test') return 0;
  const day = (d) => Date.parse(d + 'T00:00:00Z') / 864e5;
  const rows = await db.prepare("SELECT id,name,email,plan,plan_until,plan_remind FROM users WHERE owner_id IS NULL AND is_superadmin=0 AND disabled=0 AND plan IN ('business','pro') AND plan_until IS NOT NULL").all();
  let sent = 0;
  for (const u of rows) {
    const left = Math.round(day(u.plan_until) - day(today));
    if (left > 7 || left < -30) continue;
    const key = `${u.plan_until}|${left < 0 ? 'ended' : 'soon'}`;
    if (u.plan_remind === key) continue;
    try {
      await sendMail({ to: u.email, ...planEmail(u.name, PLANS[u.plan].name, u.plan_until, left) });
      await db.prepare('UPDATE users SET plan_remind=? WHERE id=?').run(key, u.id); sent++;
    } catch (e) { console.error('plan reminder failed:', e.message); }
  }
  return sent;
}
app.get('/api/activity/people', wrap(async (req) => await db.prepare('SELECT DISTINCT actor_id id, actor_name name FROM activity_log WHERE user_id=? ORDER BY actor_name').all(req.uid)));

const monthStart = () => localToday().slice(0, 8) + '01';
const docsThisMonth = async (uid) => (await db.prepare('SELECT COUNT(*) c FROM documents WHERE user_id=? AND created_at>=?').get(uid, monthStart())).c;
async function planSummary(req) {
  const owner = await db.prepare('SELECT plan, plan_until FROM users WHERE id=?').get(req.uid);
  const key = req.plan, def = PLANS[key];
  return {
    key, name: def.name, until: owner?.plan_until || null, expired: !!owner?.plan && owner.plan !== 'free' && key === 'free',
    limits: { docsPerMonth: def.docsPerMonth, users: def.users },
    usage: { docs: await docsThisMonth(req.uid), users: (await db.prepare('SELECT COUNT(*) c FROM users WHERE id=? OR owner_id=?').get(req.uid, req.uid)).c },
    features: Object.fromEntries(Object.entries(FEATURES).map(([k, f]) => [k, { ok: hasFeature(key, k), need: f.need }])),
  };
}
const billingOwner = (req) => { if (req.role !== 'owner' || req.superadmin) throw bad('Only the business owner can manage the plan', 403); };
app.get('/api/billing', wrap(async (req) => {
  billingOwner(req);
  return {
    enabled: billingEnabled(), keyId: billingEnabled() ? process.env.RAZORPAY_KEY_ID : null, prices: PRICES,
    orders: await db.prepare("SELECT plan, amount, payment_id, paid_at, valid_until FROM plan_orders WHERE user_id=? AND status='paid' ORDER BY id DESC LIMIT 20").all(req.uid),
  };
}));
app.post('/api/billing/order', wrap(async (req) => {
  billingOwner(req);
  if (!billingEnabled()) throw bad('Online payment is not set up yet', 503);
  const plan = String(req.body.plan || '');
  if (!PRICES[plan]) throw bad('Choose the Business or Pro plan');
  const owner = await db.prepare('SELECT plan, plan_until, name, email FROM users WHERE id=?').get(req.uid);
  const cur = PLAN_ORDER.indexOf(req.plan), want = PLAN_ORDER.indexOf(plan);
  if (cur > want) throw bad(`You are already on the ${PLANS[req.plan].name} plan, which includes everything in ${PLANS[plan].name}.`);
  if (cur === want && !owner.plan_until) throw bad(`Your ${PLANS[plan].name} plan has no end date, so there is nothing to renew.`);
  const o = await createOrder({ plan, receipt: `tb_${req.uid}_${Date.now()}`, notes: { user_id: String(req.uid), plan } });
  await db.prepare('INSERT INTO plan_orders(user_id,plan,amount,order_id) VALUES(?,?,?,?)').run(req.uid, plan, PRICES[plan], o.id);
  return { order_id: o.id, amount: o.amount, currency: o.currency, key_id: process.env.RAZORPAY_KEY_ID, name: `TrackBill ${PLANS[plan].name}`, prefill: { name: owner.name, email: owner.email } };
}));
app.post('/api/billing/verify', wrap(async (req) => {
  billingOwner(req);
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: sig } = req.body;
  const order = await db.prepare('SELECT * FROM plan_orders WHERE order_id=? AND user_id=?').get(String(orderId || ''), req.uid);
  if (!order) throw bad('Order not found', 404);
  if (!verifyPayment(orderId, paymentId, sig)) throw bad('Payment could not be verified. If money was deducted, it will be matched automatically or refunded.', 400);
  await activatePlan(order, String(paymentId));
  return { ok: true, plan: order.plan };
}));
app.get('/api/me', wrap(async (req) => ({
  user: { ...publicUser(await db.prepare('SELECT * FROM users WHERE id=?').get(req.userId)), role: req.role, superadmin: req.superadmin },
  company: await db.prepare('SELECT * FROM companies WHERE user_id=?').get(req.uid),
  plan: await planSummary(req),
})));

app.put('/api/company', wrap(async (req) => {
  const f = ['name', 'gstin', 'address', 'city', 'state', 'pincode', 'phone', 'email', 'bank_details', 'terms', 'gst_scheme', 'logo', 'upi_id'];
  const b = req.body;
  if (b.gst_scheme && !['gst', 'composition', 'nongst'].includes(b.gst_scheme)) throw bad('Invalid GST scheme');
  if (b.upi_id && !/^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9.-]{1,63}$/.test(String(b.upi_id).trim())) throw bad('UPI ID looks invalid (example: name@okhdfcbank)');
  b.upi_id = String(b.upi_id || '').trim();
  if (String(b.logo || '').length > 600000) throw bad('Logo is too large (max ~400 KB)');
  if (b.stamp !== undefined && !/^(data:image\/(png|jpeg|webp|svg\+xml);base64,|$)/.test(String(b.stamp))) throw bad('Stamp must be a PNG, JPG, WebP or SVG image');
  if (String(b.stamp || '').length > 600000) throw bad('Stamp image is too large (max ~400 KB)');
  if (b.gst_scheme && b.gst_scheme !== 'nongst' && b.gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(String(b.gstin).toUpperCase())) throw bad('GSTIN is invalid');
  const clean = {};
  for (const [type, v] of Object.entries(b.doc_settings || {})) {
    if (!DOC_TYPES[type]) continue;
    const prefix = String(v.prefix || '').trim().toUpperCase();
    if (prefix && !/^[A-Z0-9-]{1,10}$/.test(prefix)) throw bad(`Prefix for ${DOC_TYPES[type].label} must be letters, numbers or dashes (max 10)`);
    const next = v.next === '' || v.next == null ? 0 : Number(v.next);
    if (!Number.isInteger(next) || next < 0) throw bad('Next number must be a whole number');
    const due = v.due_days === '' || v.due_days == null ? '' : Number(v.due_days);
    if (due !== '' && (!Number.isInteger(due) || due < 0 || due > 365)) throw bad('Due days must be between 0 and 365');
    clean[type] = { prefix, next, due_days: due, terms: String(v.terms || '') };
  }
  await db.prepare(`UPDATE companies SET ${f.map((k) => k + '=?').join(',')}, doc_settings=? WHERE user_id=?`).run(...f.map((k) => String(b[k] ?? '')), JSON.stringify(clean), req.uid);
  if (b.stamp !== undefined) await db.prepare('UPDATE companies SET stamp=? WHERE user_id=?').run(String(b.stamp), req.uid); // only when sent, so an older page cannot wipe it
  return await db.prepare('SELECT * FROM companies WHERE user_id=?').get(req.uid);
}));

app.put('/api/account', wrap(async (req) => {
  if (!String(req.body.name || '').trim()) throw bad('Name required');
  await db.prepare('UPDATE users SET name=? WHERE id=?').run(String(req.body.name).trim(), req.userId);
  return { ok: true };
}));
app.post('/api/account/password', wrap(async (req) => {
  const u = await db.prepare('SELECT * FROM users WHERE id=?').get(req.userId);
  if (!bcrypt.compareSync(req.body.current || '', u.password_hash)) throw bad('Current password is incorrect');
  if (String(req.body.next || '').length < 6) throw bad('New password must be at least 6 characters');
  await db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(req.body.next, 10), req.userId);
  return { ok: true };
}));

// ---------- platform super admin ----------
// Created at startup from SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD (never from the public signup).
export async function ensureSuperAdmin() {
  const email = String(process.env.SUPERADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.SUPERADMIN_PASSWORD || '';
  if (!email || !password) return;
  if (password.length < 8) { console.warn('SUPERADMIN_PASSWORD must be at least 8 characters; super admin not created.'); return; }
  const existing = await db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (existing) {
    if (!existing.is_superadmin) await db.prepare('UPDATE users SET is_superadmin=1 WHERE id=?').run(existing.id);
    return;
  }
  await tx(async () => {
    const r = await db.prepare('INSERT INTO users(name,email,password_hash,is_superadmin) VALUES(?,?,?,1)').run('Platform Admin', email, bcrypt.hashSync(password, 10));
    await db.prepare("INSERT INTO companies(user_id,name,gst_scheme) VALUES(?,?,'nongst')").run(r.lastInsertRowid, 'Platform admin');
  });
  console.log(`Super admin created: ${email}`);
}
await ensureSuperAdmin();

// Optional fixed sales login, created at startup from SALES_EMAIL / SALES_PASSWORD under the business owned by SALES_OWNER_EMAIL.
export async function ensureSalesUser() {
  const email = String(process.env.SALES_EMAIL || '').trim().toLowerCase();
  const password = process.env.SALES_PASSWORD || '';
  const ownerEmail = String(process.env.SALES_OWNER_EMAIL || '').trim().toLowerCase();
  if (!email || !password || !ownerEmail) return;
  if (password.length < 6) { console.warn('SALES_PASSWORD must be at least 6 characters; sales user not created.'); return; }
  const owner = await db.prepare('SELECT id FROM users WHERE email=? AND owner_id IS NULL AND is_superadmin=0').get(ownerEmail);
  if (!owner) { console.warn(`SALES_OWNER_EMAIL ${ownerEmail} is not a business owner yet; sales user not created.`); return; }
  if (await db.prepare('SELECT id FROM users WHERE email=?').get(email)) return;
  await db.prepare('INSERT INTO users(name,email,password_hash,owner_id,role) VALUES(?,?,?,?,?)').run('Sales Person', email, bcrypt.hashSync(password, 10), owner.id, 'sales');
  console.log(`Sales user created: ${email}`);
}
await ensureSalesUser();

const needSuper = (req) => { if (!req.superadmin) throw bad('Super admin access required', 403); };
app.get('/api/admin/stats', wrap(async (req) => {
  needSuper(req);
  const c = async (sql, ...a) => (await db.prepare(sql).get(...a)).v;
  const d30 = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10), d7 = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  return {
    businesses: await c('SELECT COUNT(*) v FROM users WHERE owner_id IS NULL AND is_superadmin=0'),
    teamMembers: await c('SELECT COUNT(*) v FROM users WHERE owner_id IS NOT NULL'),
    suspended: await c('SELECT COUNT(*) v FROM users WHERE owner_id IS NULL AND is_superadmin=0 AND disabled=1'),
    invoices: await c("SELECT COUNT(*) v FROM documents WHERE type='invoice'"),
    documents: await c('SELECT COUNT(*) v FROM documents'),
    invoiceValue: r2(await c("SELECT COALESCE(SUM(total),0) v FROM documents WHERE type='invoice'")),
    activeLast30: await c('SELECT COUNT(DISTINCT user_id) v FROM documents WHERE date>=?', d30),
    signupsLast7: await c('SELECT COUNT(*) v FROM users WHERE owner_id IS NULL AND is_superadmin=0 AND substr(created_at,1,10)>=?', d7),
  };
}));
app.get('/api/admin/businesses', wrap(async (req) => {
  needSuper(req);
  const q = `%${req.query.q || ''}%`;
  return await db.prepare(`SELECT u.id, u.name owner_name, u.email, u.disabled, u.created_at, COALESCE(u.plan,'free') plan, u.plan_until, c.name company, c.gstin, c.state, c.gst_scheme,
      (SELECT COUNT(*) FROM users t WHERE t.owner_id=u.id) team,
      (SELECT COUNT(*) FROM documents d WHERE d.user_id=u.id) documents,
      (SELECT MAX(d.date) FROM documents d WHERE d.user_id=u.id) last_activity
    FROM users u LEFT JOIN companies c ON c.user_id=u.id
    WHERE u.owner_id IS NULL AND u.is_superadmin=0 AND (u.email LIKE ? OR u.name LIKE ? OR c.name LIKE ? OR c.gstin LIKE ?)
    ORDER BY u.id DESC`).all(q, q, q, q);
}));
app.get('/api/admin/plan-events', wrap(async (req) => {
  needSuper(req);
  const kind = String(req.query.kind || ''), uid = Number(req.query.user) || 0, q = `%${req.query.q || ''}%`;
  return await db.prepare(`SELECT e.id, e.user_id, e.kind, e.from_plan, e.to_plan, e.until, e.amount, e.actor, e.note, e.created_at, u.email, u.name owner_name, COALESCE(u.plan,'free') current_plan, u.plan_until current_until, c.name company
    FROM plan_events e JOIN users u ON u.id=e.user_id LEFT JOIN companies c ON c.user_id=u.id
    WHERE (?='' OR e.kind=?) AND (?=0 OR e.user_id=?) AND (u.email LIKE ? OR u.name LIKE ? OR c.name LIKE ?)
    ORDER BY e.id DESC LIMIT 300`).all(kind, kind, uid, uid, q, q, q);
}));
app.get('/api/admin/payments', wrap(async (req) => {
  needSuper(req);
  return await db.prepare(`SELECT o.id, o.plan, o.amount, o.status, o.payment_id, o.paid_at, o.created_at, o.valid_until, u.email, c.name company
    FROM plan_orders o JOIN users u ON u.id=o.user_id LEFT JOIN companies c ON c.user_id=u.id
    ORDER BY o.id DESC LIMIT 100`).all();
}));
const adminTarget = async (req) => {
  needSuper(req);
  const u = await db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u || u.is_superadmin) throw bad('User not found', 404);
  return u;
};
app.post('/api/admin/businesses/:id/plan', wrap(async (req) => {
  const u = await adminTarget(req);
  const plan = String(req.body.plan || '');
  if (!PLAN_ORDER.includes(plan)) throw bad('Choose free, business or pro');
  const until = req.body.until ? String(req.body.until) : null;
  if (until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) throw bad('End date must be a valid date');
  await db.prepare('UPDATE users SET plan=?, plan_until=? WHERE id=?').run(plan, plan === 'free' ? null : until, u.id);
  await logPlan(u.id, 'admin_change', { from: effectivePlan(u, localToday()), to: plan, until: plan === 'free' ? null : until, actor: 'admin' });
  userCache.delete(u.id);
  return { ok: true };
}));
app.post('/api/admin/businesses/:id/suspend', wrap(async (req) => {
  const u = await adminTarget(req);
  if (u.owner_id) throw bad('Pick the business owner account', 400);
  const flag = req.body.suspended ? 1 : 0;
  await db.prepare('UPDATE users SET disabled=? WHERE id=? OR owner_id=?').run(flag, u.id, u.id);
  await logPlan(u.id, flag ? 'suspended' : 'reactivated', { to: effectivePlan(u, localToday()), actor: 'admin' });
  userCache.clear();
  return { ok: true, suspended: !!flag };
}));
app.post('/api/admin/users/:id/reset-password', wrap(async (req) => {
  const u = await adminTarget(req);
  const pw = String(req.body.password || '');
  if (pw.length < 8) throw bad('Temporary password must be at least 8 characters');
  await db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(pw, 10), u.id);
  return { ok: true };
}));

// ---------- team ----------
app.get('/api/users', wrap(async (req) => await db.prepare("SELECT id,name,email,CASE WHEN owner_id IS NULL THEN 'owner' ELSE role END role,created_at FROM users WHERE id=? OR owner_id=? ORDER BY owner_id IS NOT NULL, id").all(req.uid, req.uid)));
app.post('/api/users', wrap(async (req) => {
  const { name, email, password, role } = req.body;
  if (!name || !email || !password) throw bad('Name, email and password are required');
  if (!ROLES.includes(role)) throw bad('Invalid role');
  if (role === 'admin' && req.role !== 'owner') throw bad('Only the owner can add admins', 403);
  if (password.length < 6) throw bad('Password must be at least 6 characters');
  if (await db.prepare('SELECT 1 FROM users WHERE email=?').get(email.toLowerCase())) throw bad('Email already registered', 409);
  const max = PLANS[req.plan].users;
  if ((await db.prepare('SELECT COUNT(*) c FROM users WHERE id=? OR owner_id=?').get(req.uid, req.uid)).c >= max) throw Object.assign(bad(`The ${PLANS[req.plan].name} plan includes ${max} user${max > 1 ? 's' : ''}. Upgrade your plan to add more team members.`, 402), { upgrade: true, feature: 'users', need: req.plan === 'free' ? 'business' : 'pro' });
  const r = await db.prepare('INSERT INTO users(name,email,password_hash,owner_id,role) VALUES(?,?,?,?,?)').run(name, email.toLowerCase(), bcrypt.hashSync(password, 10), req.uid, role);
  return { id: Number(r.lastInsertRowid), name, email: email.toLowerCase(), role };
}));
const teamMember = async (req) => {
  const m = await db.prepare('SELECT * FROM users WHERE id=? AND owner_id=?').get(req.params.id, req.uid);
  if (!m) throw bad('Team member not found', 404);
  if ((m.role === 'admin' || req.body.role === 'admin') && req.role !== 'owner') throw bad('Only the owner can manage admins', 403);
  return m;
};
app.patch('/api/users/:id', wrap(async (req) => {
  const m = await teamMember(req);
  if (!ROLES.includes(req.body.role)) throw bad('Invalid role');
  await db.prepare('UPDATE users SET role=? WHERE id=?').run(req.body.role, m.id);
  userCache.clear();
  return { ok: true };
}));
app.delete('/api/users/:id', wrap(async (req) => { const m = await teamMember(req); await db.prepare('DELETE FROM users WHERE id=?').run(m.id); userCache.clear(); return { ok: true }; }));

// Optional paging for list endpoints: ?limit=50&offset=0 adds LIMIT/OFFSET and an X-Total-Count header.
// Without ?limit the full list is returned, so dropdowns and older clients keep working.
const listParams = (req) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 0, 0), 500);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  return { paging: limit ? { sql: ' LIMIT ? OFFSET ?', args: [limit, offset], on: true } : { sql: '', args: [], on: false } };
};
const setTotal = async (res, paging, countFn) => { if (paging.on) res.set('X-Total-Count', String((await countFn()).c)); };

// ---------- parties ----------
const partyFields = ['name', 'contact_person', 'gstin', 'phone', 'email', 'address', 'city', 'state'];
app.get('/api/parties', wrap(async (req, res) => {
  const { type, q } = req.query;
  const like = `%${q || ''}%`, vendor = type === 'vendor';
  const [main, note] = vendor ? ['purchase_bill', 'debit_note'] : ['invoice', 'credit_note'];
  const { paging } = listParams(req);
  const rows = await db.prepare(`SELECT p.*,
      COALESCE((SELECT SUM(d.total-d.paid) FROM documents d WHERE d.user_id=p.user_id AND d.party_id=p.id AND d.type=?),0)
      - COALESCE((SELECT SUM(d.total) FROM documents d WHERE d.user_id=p.user_id AND d.party_id=p.id AND d.type=?),0) balance
    FROM parties p WHERE p.user_id=? AND p.type=? AND (p.name LIKE ? OR p.gstin LIKE ? OR p.phone LIKE ?) ORDER BY p.name${paging.sql}`)
    .all(main, note, req.uid, vendor ? 'vendor' : 'customer', like, like, like, ...paging.args);
  await setTotal(res, paging, () => db.prepare('SELECT COUNT(*) c FROM parties WHERE user_id=? AND type=? AND (name LIKE ? OR gstin LIKE ? OR phone LIKE ?)').get(req.uid, vendor ? 'vendor' : 'customer', like, like, like));
  return rows.map((r) => ({ ...r, balance: r2(r.balance) }));
}));
app.post('/api/parties', wrap(async (req) => {
  const b = req.body;
  if (!b.name || !['customer', 'vendor'].includes(b.type)) throw bad('Name and valid type required');
  const r = await db.prepare(`INSERT INTO parties(user_id,type,${partyFields.join(',')}) VALUES(?,?,${partyFields.map(() => '?').join(',')})`)
    .run(req.uid, b.type, ...partyFields.map((k) => String(b[k] ?? '')));
  return await db.prepare('SELECT * FROM parties WHERE id=?').get(r.lastInsertRowid);
}));
app.put('/api/parties/:id', wrap(async (req) => {
  const b = req.body;
  if (!b.name) throw bad('Name required');
  await db.prepare(`UPDATE parties SET ${partyFields.map((k) => k + '=?').join(',')} WHERE id=? AND user_id=?`)
    .run(...partyFields.map((k) => String(b[k] ?? '')), req.params.id, req.uid);
  return await db.prepare('SELECT * FROM parties WHERE id=?').get(req.params.id);
}));
app.delete('/api/parties/:id', wrap(async (req) => {
  if (await db.prepare('SELECT 1 FROM documents WHERE party_id=? AND user_id=?').get(req.params.id, req.uid)) throw bad('Party has documents and cannot be deleted', 409);
  await db.prepare('DELETE FROM parties WHERE id=? AND user_id=?').run(req.params.id, req.uid);
  return { ok: true };
}));

// Everything about one customer / vendor on a single screen: totals, every document and every payment.
app.get('/api/parties/:id/overview', wrap(async (req) => {
  const p = await db.prepare('SELECT * FROM parties WHERE id=? AND user_id=?').get(req.params.id, req.uid);
  if (!p || (req.role === 'sales' && p.type !== 'customer')) throw bad('Party not found', 404);
  const sales = p.type === 'customer';
  const [main, note] = sales ? ['invoice', 'credit_note'] : ['purchase_bill', 'debit_note'];
  // a sales person only ever sees sales documents
  const types = Object.keys(DOC_TYPES).filter((t) => DOC_TYPES[t].side === (sales ? 'sales' : 'purchase') && (req.role !== 'sales' || SALES_DOCS.includes(t)));
  const marks = types.map(() => '?').join(',');
  const documents = await db.prepare(`SELECT id,type,number,date,due_date,total,paid,status FROM documents WHERE user_id=? AND party_id=? AND type IN (${marks}) ORDER BY date DESC, id DESC LIMIT 200`).all(req.uid, p.id, ...types);
  const payments = await db.prepare(`SELECT p.id,p.date,p.amount,p.mode,p.reference,d.number,d.type,d.id document_id FROM payments p JOIN documents d ON d.id=p.document_id WHERE p.user_id=? AND d.party_id=? AND d.type IN (${marks}) ORDER BY p.date DESC, p.id DESC LIMIT 100`).all(req.uid, p.id, ...types);
  const agg = await db.prepare(`SELECT
      COALESCE(SUM(CASE WHEN type=? THEN total END),0) billed, COALESCE(SUM(CASE WHEN type=? THEN paid END),0) paid,
      COALESCE(SUM(CASE WHEN type=? THEN total-paid END),0) due, COALESCE(SUM(CASE WHEN type=? THEN total END),0) credits,
      COALESCE(SUM(CASE WHEN type=? AND due_date IS NOT NULL AND due_date<? AND total-paid>0.005 THEN total-paid END),0) overdue,
      COUNT(*) docs, MAX(date) last_date
    FROM documents WHERE user_id=? AND party_id=? AND type IN (${marks})`).get(main, main, main, note, main, today(), req.uid, p.id, ...types);
  return { party: p, stats: { billed: r2(agg.billed), paid: r2(agg.paid), balance: r2(agg.due - agg.credits), overdue: r2(agg.overdue), documents: agg.docs, last_date: agg.last_date }, documents, payments };
}));
app.get('/api/parties/:id/statement', wrap(async (req) => {
  const p = await db.prepare('SELECT * FROM parties WHERE id=? AND user_id=?').get(req.params.id, req.uid);
  if (!p || (req.role === 'sales' && p.type !== 'customer')) throw bad('Party not found', 404);
  const { from, to } = range(req);
  const sales = p.type === 'customer';
  const [main, note] = sales ? ['invoice', 'credit_note'] : ['purchase_bill', 'debit_note'];
  const docs = await db.prepare(`SELECT id,type,number,date,total FROM documents WHERE user_id=? AND party_id=? AND type IN (?,?)`).all(req.uid, p.id, main, note);
  const pays = await db.prepare(`SELECT p.id,p.date,p.amount,p.mode,p.reference,d.number,d.id doc_id FROM payments p JOIN documents d ON d.id=p.document_id WHERE p.user_id=? AND d.party_id=?`).all(req.uid, p.id);
  // positive = increases what the party owes (customer) / what you owe (vendor)
  const all = [
    ...docs.map((d) => ({ date: d.date, ord: 0, id: d.id, kind: d.type === main ? (sales ? 'Invoice' : 'Purchase bill') : (sales ? 'Credit note' : 'Debit note'), ref: d.number, doc_id: d.id, doc_type: d.type, debit: d.type === main ? d.total : 0, credit: d.type === main ? 0 : d.total })),
    ...pays.map((x) => ({ date: x.date, ord: 1, id: x.id, kind: 'Payment', ref: `${x.number}${x.reference ? ' · ' + x.reference : ''} (${x.mode})`, doc_id: x.doc_id, doc_type: main, debit: 0, credit: x.amount })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.ord - b.ord || a.id - b.id);
  let bal = r2(all.filter((e) => e.date < from).reduce((s, e) => s + e.debit - e.credit, 0));
  const opening = bal;
  const rows = all.filter((e) => e.date >= from && e.date <= to).map((e) => { bal = r2(bal + e.debit - e.credit); return { ...e, balance: bal }; });
  return { party: p, opening, closing: bal, rows, totalDebit: r2(rows.reduce((s, e) => s + e.debit, 0)), totalCredit: r2(rows.reduce((s, e) => s + e.credit, 0)), company: await company(req.uid) };
}));

// ---------- bulk import (CSV rows parsed in the browser, validated here) ----------
const lc = (s) => String(s || '').toLowerCase();
app.post('/api/import/:kind', wrap(async (req) => {
  const kind = req.params.kind;
  if (!['customers', 'vendors', 'items'].includes(kind)) throw bad('Unknown import type', 404);
  const rows = req.body.rows;
  if (!Array.isArray(rows) || !rows.length) throw bad('There are no rows to import');
  if (rows.length > IMPORT_MAX) throw bad(`Import at most ${IMPORT_MAX} rows at a time`);
  const isItems = kind === 'items', partyType = kind === 'vendors' ? 'vendor' : 'customer';
  const existing = new Set((await (isItems
    ? db.prepare('SELECT name FROM items WHERE user_id=?').all(req.uid)
    : db.prepare('SELECT name FROM parties WHERE user_id=? AND type=?').all(req.uid, partyType))).map((r) => lc(r.name)));
  const errors = [], good = []; let skipped = 0;
  rows.forEach((raw, i) => {
    const r = (isItems ? checkItem : checkParty)(raw && typeof raw === 'object' ? raw : {});
    if (r.error) return errors.push({ row: i + 2, message: r.error }); // +2: row 1 is the header
    if (existing.has(lc(r.value.name))) { skipped++; return; }
    existing.add(lc(r.value.name)); good.push(r.value);
  });
  const sql = isItems
    ? 'INSERT INTO items(user_id,name,description,hsn,unit,sale_price,purchase_price,gst_rate,stock,min_stock,track_stock) VALUES(?,?,?,?,?,?,?,?,?,?,?)'
    : 'INSERT INTO parties(user_id,type,name,contact_person,gstin,phone,email,address,city,state) VALUES(?,?,?,?,?,?,?,?,?,?)';
  const stmts = good.map((v) => ({ sql, args: isItems
    ? [req.uid, v.name, v.description, v.hsn, v.unit, v.sale_price, v.purchase_price, v.gst_rate, v.stock, v.min_stock, v.track_stock]
    : [req.uid, partyType, v.name, v.contact_person, v.gstin, v.phone, v.email, v.address, v.city, v.state] }));
  for (let i = 0; i < stmts.length; i += 200) await db.batch(stmts.slice(i, i + 200));
  return { created: good.length, skipped, errors: errors.slice(0, 100), errorCount: errors.length };
}));

// Import invoices, quotations, purchase orders ... from CSV (one row per line item, grouped by document number).
// Historic paperwork: stock levels are NOT touched (item stock is assumed to be already current). Unknown parties are created.
app.post('/api/import/documents/:type', wrap(async (req) => {
  const type = req.params.type, cfg = DOC_TYPES[type];
  if (!cfg) throw bad('Unknown document type', 404);
  const rows = req.body.rows;
  if (!Array.isArray(rows) || !rows.length) throw bad('There are no rows to import');
  if (rows.length > IMPORT_MAX) throw bad(`Import at most ${IMPORT_MAX} rows at a time`);
  const { docs, errors } = groupDocuments(rows);
  if (docs.length > DOC_IMPORT_MAX_DOCS) throw bad(`Import at most ${DOC_IMPORT_MAX_DOCS} documents at a time`);
  const partyType = ['purchase_order', 'purchase_bill', 'debit_note'].includes(type) ? 'vendor' : 'customer';
  const have = new Set((await db.prepare('SELECT number FROM documents WHERE user_id=? AND type=?').all(req.uid, type)).map((r) => lc(r.number)));
  const parties = new Map((await db.prepare('SELECT id,name FROM parties WHERE user_id=? AND type=?').all(req.uid, partyType)).map((p) => [lc(p.name), p.id]));
  const items = new Map((await db.prepare('SELECT id,name,gst_rate FROM items WHERE user_id=?').all(req.uid)).map((i) => [lc(i.name), i]));
  let created = 0, skipped = 0, partiesCreated = 0;
  for (const d of docs) {
    if (have.has(lc(d.number))) { skipped++; continue; }
    try {
      let partyId = parties.get(lc(d.party));
      if (!partyId) {
        partyId = Number((await db.prepare('INSERT INTO parties(user_id,type,name,gstin,state) VALUES(?,?,?,?,?)').run(req.uid, partyType, d.party, d.party_gstin, d.state)).lastInsertRowid);
        parties.set(lc(d.party), partyId); partiesCreated++;
      }
      const id = await saveDoc(req.uid, {
        type, number: d.number, date: d.date || undefined, due_date: d.due_date || null, party_id: partyId, place_of_supply: d.state || undefined, notes: d.notes,
        items: d.items.map((l) => { const it = items.get(lc(l.name)); return { ...l, item_id: it?.id || null, gst_rate: l.gst_rate ?? it?.gst_rate ?? 18 }; }),
      }, undefined, { stock: false });
      have.add(lc(d.number)); created++;
      if (cfg.payable && d.paid > 0) {
        const doc = await loadDoc(req.uid, id), amount = Math.min(r2(d.paid), r2(doc.total));
        if (amount > 0) {
          await db.prepare('INSERT INTO payments(user_id,document_id,date,amount,mode,reference,notes) VALUES(?,?,?,?,?,?,?)').run(req.uid, id, doc.date, amount, 'Imported', '', 'Imported with the document');
          await db.prepare('UPDATE documents SET paid=?, status=? WHERE id=?').run(amount, statusFor(type, doc.total, amount), id);
        }
      }
    } catch (e) { errors.push({ row: d.row, message: `${d.number}: ${e.message}` }); }
  }
  errors.sort((a, b) => a.row - b.row);
  return { created, skipped, partiesCreated, errors: errors.slice(0, 100), errorCount: errors.length };
}));

// ---------- scan a bill / quotation / receipt (OCR via Claude); returns a draft for review, saves nothing ----------
const scanUse = new Map();
const SCAN_PER_HOUR = Number(process.env.SCAN_PER_HOUR) || 40;
app.get('/api/scan/status', wrap(async () => ({ enabled: scanEnabled() })));
app.post('/api/scan', express.json({ limit: '14mb' }), wrap(async (req) => {
  if (!scanEnabled()) throw bad('Scanning is not set up on this server yet. Ask your administrator to add ANTHROPIC_API_KEY.', 503);
  const { kind, type, media_type: mt, data } = req.body || {};
  if (!['document', 'expense'].includes(kind)) throw bad('Unknown scan type');
  if (kind === 'document' && !DOC_TYPES[type]) throw bad('Unknown document type');
  if (req.role === 'sales' && !(kind === 'document' && SALES_DOCS.includes(type))) throw bad('Your role does not allow this action', 403);
  if (!SCAN_TYPES.includes(mt)) throw bad('Upload a JPG, PNG, WebP or PDF file');
  if (typeof data !== 'string' || !data || !/^[A-Za-z0-9+/=]+$/.test(data)) throw bad('The file could not be read');
  if (data.length * 0.75 > SCAN_MAX_BYTES) throw bad('This file is too large (limit 8 MB). Try a smaller photo or fewer PDF pages.', 413);
  const hit = (scanUse.get(req.uid) || []).filter((t) => Date.now() - t < 3600e3);
  if (hit.length >= SCAN_PER_HOUR) throw bad('Scan limit reached for this hour. Please try again later.', 429);
  scanUse.set(req.uid, [...hit, Date.now()]);
  const co = await company(req.uid);
  const cfg = DOC_TYPES[type];
  const draft = await scanFile(kind, { media_type: mt, data }, { label: cfg?.label || '', party: cfg && ['purchase_order', 'purchase_bill', 'debit_note'].includes(type) ? 'vendor' : 'customer', company: co.name, gstin: co.gstin });
  if (kind === 'expense') return draft;
  // match the party and items already in the books so the form can pre-select them
  const partyType = ['purchase_order', 'purchase_bill', 'debit_note'].includes(type) ? 'vendor' : 'customer';
  const parties = await db.prepare('SELECT id,name,gstin FROM parties WHERE user_id=? AND type=?').all(req.uid, partyType);
  const p = (draft.party_gstin && parties.find((x) => x.gstin && x.gstin.toUpperCase() === draft.party_gstin)) || parties.find((x) => lc(x.name) === lc(draft.party_name));
  const items = new Map((await db.prepare('SELECT id,name FROM items WHERE user_id=?').all(req.uid)).map((i) => [lc(i.name), i.id]));
  return { ...draft, party_id: p?.id || null, items: draft.items.map((l) => ({ ...l, item_id: items.get(lc(l.name)) || null })) };
}));

// ---------- AI assistant: typed request -> quotation draft (nothing is saved; the form is filled for review) ----------
const aiUse = new Map();
app.get('/api/ai/status', wrap(async () => ({ enabled: assistantEnabled() })));
app.post('/api/ai/document', wrap(async (req) => {
  if (!assistantEnabled()) throw bad('The AI assistant is not set up on this server yet. Ask your administrator to add GEMINI_API_KEY (free).', 503);
  const type = String(req.body.type || '');
  if (type !== 'quotation') throw bad('The assistant is only available for quotations for now');
  const prompt = String(req.body.prompt || '').trim().slice(0, 1000);
  if (prompt.length < 3) throw bad('Type what you want, for example: quotation for Rahul, 10 chairs at 500, 18% GST');
  const hit = (aiUse.get(req.uid) || []).filter((t) => Date.now() - t < 24 * 3600e3);
  if (hit.filter((t) => Date.now() - t < 3600e3).length >= 20) throw bad('You have used the assistant a lot this hour (limit 20). Please try again later.', 429);
  if (hit.length >= 100) throw bad('Daily assistant limit reached (100). Please try again tomorrow.', 429);
  aiUse.set(req.uid, [...hit, Date.now()]);
  // the draft being edited, so "change GST to 12%" works; clamped because it comes from the browser
  const cur = req.body.draft || {};
  const draftIn = { party_name: String(cur.party_name || '').slice(0, 120), notes: String(cur.notes || '').slice(0, 500),
    items: (Array.isArray(cur.items) ? cur.items : []).slice(0, 50).map((l) => ({ name: String(l.name || '').slice(0, 200), unit: String(l.unit || '').slice(0, 10), qty: Number(l.qty) || 0, rate: Number(l.rate) || 0, discount_pct: Number(l.discount_pct) || 0, gst_rate: Number(l.gst_rate) || 0 })) };
  const co = await company(req.uid);
  const out = await draftFromPrompt(prompt, draftIn, { label: DOC_TYPES[type].label, company: co.name });
  const parties = await db.prepare("SELECT id,name,state FROM parties WHERE user_id=? AND type='customer'").all(req.uid);
  const pn = lc(out.party_name);
  const p = pn && (parties.find((x) => lc(x.name) === pn) || (parties.filter((x) => lc(x.name).includes(pn) || pn.includes(lc(x.name))).length === 1 ? parties.find((x) => lc(x.name).includes(pn) || pn.includes(lc(x.name))) : null));
  const stock = await db.prepare('SELECT id,name,hsn,unit,sale_price,gst_rate FROM items WHERE user_id=?').all(req.uid);
  const warnings = [];
  const items = out.items.map((l) => {
    const it = stock.find((x) => lc(x.name) === lc(l.name));
    const rate = l.rate ?? it?.sale_price ?? 0, gst = l.gst_rate ?? it?.gst_rate ?? 18;
    if (l.rate == null && !it) warnings.push(`No price given for "${l.name}". Please enter it.`);
    if (l.gst_rate == null && !it) warnings.push(`GST for "${l.name}" was not given, so 18% is used. Change it if needed.`);
    return { item_id: it?.id || null, name: it?.name || l.name, hsn: l.hsn || it?.hsn || '', unit: it?.unit || l.unit, qty: l.qty, rate, discount_pct: l.discount_pct, gst_rate: gst };
  });
  const taxed = !co.gst_scheme || co.gst_scheme === 'gst';
  if (!taxed && items.some((l) => l.gst_rate > 0)) warnings.push(`Your business is set to "${co.gst_scheme === 'composition' ? 'Composition scheme' : 'Non-GST'}" in Settings, so GST is not added to the total. To charge GST, change the GST scheme in Settings.`);
  if (!items.length) warnings.push('No items yet. Tell me what to quote, for example "10 chairs at 500".');
  const nonGst = !taxed && items.some((l) => l.gst_rate > 0);
  return { reply: nonGst ? 'I filled in the items, but no GST is added to the total because your business is set to Non-GST. Change the GST scheme in Settings to charge GST.' : out.reply, taxed, party_id: p?.id || null, party_name: p?.name || out.party_name, party_state: p?.state || '', notes: out.notes, items, warnings: [...new Set(warnings)] };
}));

// ---------- items ----------
const itemFields = ['name', 'description', 'hsn', 'unit'];
const unitOr = (b) => (String(b.unit || '').trim() || 'NOS');
const itemNums = ['sale_price', 'purchase_price', 'gst_rate', 'stock', 'min_stock'];
app.get('/api/items', wrap(async (req, res) => {
  const q = `%${req.query.q || ''}%`;
  const { paging } = listParams(req);
  const rows = await db.prepare('SELECT * FROM items WHERE user_id=? AND (name LIKE ? OR hsn LIKE ?) ORDER BY name' + paging.sql).all(req.uid, q, q, ...paging.args);
  await setTotal(res, paging, () => db.prepare('SELECT COUNT(*) c FROM items WHERE user_id=? AND (name LIKE ? OR hsn LIKE ?)').get(req.uid, q, q));
  return rows;
}));
// Everything about one item: price/stock, how much was sold and bought, and the documents it appears on.
app.get('/api/items/:id/overview', wrap(async (req) => {
  const item = await db.prepare('SELECT * FROM items WHERE id=? AND user_id=?').get(req.params.id, req.uid);
  if (!item) throw bad('Item not found', 404);
  const types = Object.keys(DOC_TYPES).filter((t) => req.role !== 'sales' || SALES_DOCS.includes(t));
  const marks = types.map(() => '?').join(',');
  const lines = await db.prepare(`SELECT di.id line_id, d.id, d.type, d.number, d.date, d.party_name, di.qty, di.unit, di.rate, di.total
    FROM document_items di JOIN documents d ON d.id=di.document_id WHERE d.user_id=? AND di.item_id=? AND d.type IN (${marks}) ORDER BY d.date DESC, d.id DESC LIMIT 200`).all(req.uid, item.id, ...types);
  const agg = await db.prepare(`SELECT d.type, COUNT(DISTINCT d.id) docs, COALESCE(SUM(di.qty),0) qty, COALESCE(SUM(di.taxable),0) taxable
    FROM document_items di JOIN documents d ON d.id=di.document_id WHERE d.user_id=? AND di.item_id=? AND d.type IN (${marks}) GROUP BY d.type`).all(req.uid, item.id, ...types);
  const by = Object.fromEntries(agg.map((a) => [a.type, a]));
  const g = (t, k) => by[t]?.[k] || 0;
  const stats = { sold_qty: r2(g('invoice', 'qty') - g('credit_note', 'qty')), sold_value: r2(g('invoice', 'taxable') - g('credit_note', 'taxable')) };
  if (req.role !== 'sales') Object.assign(stats, { bought_qty: r2(g('purchase_bill', 'qty') - g('debit_note', 'qty')), bought_value: r2(g('purchase_bill', 'taxable') - g('debit_note', 'taxable')) });
  stats.documents = agg.reduce((s, a) => s + a.docs, 0);
  return { item, stats, lines };
}));
app.post('/api/items', wrap(async (req) => {
  const b = req.body;
  if (!b.name) throw bad('Item name required');
  const cols = [...itemFields, ...itemNums, 'track_stock'];
  const vals = [...itemFields.map((k) => (k === 'unit' ? unitOr(b) : String(b[k] ?? ''))), ...itemNums.map((k) => Number(b[k]) || 0), b.track_stock === false ? 0 : 1];
  const r = await db.prepare(`INSERT INTO items(user_id,${cols.join(',')}) VALUES(?,${cols.map(() => '?').join(',')})`).run(req.uid, ...vals);
  return await db.prepare('SELECT * FROM items WHERE id=?').get(r.lastInsertRowid);
}));
app.put('/api/items/:id', wrap(async (req) => {
  const b = req.body;
  if (!b.name) throw bad('Item name required');
  const cols = [...itemFields, ...itemNums, 'track_stock'];
  const vals = [...itemFields.map((k) => (k === 'unit' ? unitOr(b) : String(b[k] ?? ''))), ...itemNums.map((k) => Number(b[k]) || 0), b.track_stock === false || b.track_stock === 0 ? 0 : 1];
  await db.prepare(`UPDATE items SET ${cols.map((k) => k + '=?').join(',')} WHERE id=? AND user_id=?`).run(...vals, req.params.id, req.uid);
  return await db.prepare('SELECT * FROM items WHERE id=?').get(req.params.id);
}));
app.delete('/api/items/:id', wrap(async (req) => {
  await db.prepare('DELETE FROM items WHERE id=? AND user_id=?').run(req.params.id, req.uid);
  return { ok: true };
}));

// ---------- documents ----------
const company = async (uid) => await db.prepare('SELECT * FROM companies WHERE user_id=?').get(uid);

const docSettings = (co) => { try { return JSON.parse(co.doc_settings || '{}'); } catch { return {}; } };

async function nextNumber(uid, type, date) {
  let ds = {};
  try { ds = JSON.parse((await company(uid)).doc_settings || '{}')[type] || {}; } catch { /* default */ }
  const prefix = ds.prefix || DOC_TYPES[type].prefix, fy = fiscalYear(date);
  const stem = `${prefix}/${fy}/`;
  const last = await db.prepare(`SELECT number FROM documents WHERE user_id=? AND type=? AND number LIKE ? ORDER BY id DESC LIMIT 1`).get(uid, type, stem + '%');
  let n = last ? (parseInt(last.number.slice(stem.length), 10) || 0) + 1 : 1;
  n = Math.max(n, ds.next || 1);
  while (await db.prepare('SELECT 1 FROM documents WHERE user_id=? AND type=? AND number=?').get(uid, type, stem + String(n).padStart(4, '0'))) n++;
  return stem + String(n).padStart(4, '0');
}

async function applyStock(lines, sign) {
  for (const l of lines) {
    if (!l.item_id) continue;
    await db.prepare('UPDATE items SET stock = stock + ? WHERE id=? AND track_stock=1').run(sign * Number(l.qty), l.item_id);
  }
}

function statusFor(type, total, paid, prev) {
  if (DOC_TYPES[type].payable) return paid <= 0 ? 'unpaid' : paid + 0.005 >= total ? 'paid' : 'partial';
  return prev || 'open';
}

async function loadDoc(uid, id) {
  const d = await db.prepare('SELECT * FROM documents WHERE id=? AND user_id=?').get(id, uid);
  if (!d) throw bad('Document not found', 404);
  const [items, payments, pc] = await Promise.all([
    db.prepare('SELECT * FROM document_items WHERE document_id=? ORDER BY id').all(id),
    db.prepare('SELECT * FROM payments WHERE document_id=? ORDER BY date,id').all(id),
    d.party_id ? db.prepare('SELECT phone,email FROM parties WHERE id=?').get(d.party_id) : null,
  ]);
  d.items = items; d.payments = payments;
  d.party_phone = pc?.phone || ''; d.party_email = pc?.email || '';
  d.intra = d.igst === 0;
  return d;
}

async function checkDocQuota(uid) {
  const owner = await getUser(uid);
  const plan = owner?.is_superadmin ? 'pro' : effectivePlan(owner, localToday());
  const max = PLANS[plan].docsPerMonth;
  if (max != null && await docsThisMonth(uid) >= max) throw Object.assign(bad(`The Free plan allows ${max} documents a month and you have used them all. Upgrade your plan to create more.`, 402), { upgrade: true, feature: 'docs', need: 'business' });
}

async function saveDoc(uid, b, existingId, { stock = true } = {}) {
  const cfg = DOC_TYPES[b.type];
  if (!cfg) throw bad('Invalid document type');
  if (!Array.isArray(b.items) || !b.items.length) throw bad('Add at least one line item');
  if (b.items.some((l) => !String(l.name || '').trim() || !(Number(l.qty) > 0))) throw bad('Every line needs a name and quantity greater than 0');
  const co = await company(uid);
  const party = b.party_id ? await db.prepare('SELECT * FROM parties WHERE id=? AND user_id=?').get(b.party_id, uid) : null;
  const date = b.date || today();
  const pos = b.place_of_supply || party?.state || co.state;
  const taxed = !co.gst_scheme || co.gst_scheme === 'gst';
  const t = computeTotals(taxed ? b.items : b.items.map((l) => ({ ...l, gst_rate: 0 })), co.state, pos);
  return await tx(async () => {
    let prev = null;
    if (existingId) {
      prev = await loadDoc(uid, existingId);
      if (prev.type !== b.type) throw bad('Cannot change document type');
      await applyStock(prev.items, -DOC_TYPES[prev.type].stock);
      await db.prepare('DELETE FROM document_items WHERE document_id=?').run(existingId);
    }
    const number = (b.number && String(b.number).trim()) || prev?.number || await nextNumber(uid, b.type, date);
    const paid = prev?.paid || 0;
    if (cfg.payable && t.total < paid) throw bad(`Total cannot be less than amount already paid (${paid})`);
    const vals = [number, date, b.due_date || null, party?.id ?? null, party?.name || b.party_name || '', party?.gstin || b.party_gstin || '',
      [party?.address, party?.city].filter(Boolean).join(', ') || b.party_address || '', pos,
      statusFor(b.type, t.total, paid, b.status || prev?.status), t.subtotal, t.discount_total, t.taxable, t.cgst, t.sgst, t.igst, t.round_off, t.total,
      b.notes || '', b.terms ?? (docSettings(co)[b.type]?.terms || co.terms) ?? ''];
    let id = existingId;
    if (existingId) {
      await db.prepare(`UPDATE documents SET number=?,date=?,due_date=?,party_id=?,party_name=?,party_gstin=?,party_address=?,place_of_supply=?,status=?,subtotal=?,discount_total=?,taxable=?,cgst=?,sgst=?,igst=?,round_off=?,total=?,notes=?,terms=? WHERE id=? AND user_id=?`)
        .run(...vals, existingId, uid);
    } else {
      await checkDocQuota(uid);
      id = Number((await db.prepare(`INSERT INTO documents(user_id,type,number,date,due_date,party_id,party_name,party_gstin,party_address,place_of_supply,status,subtotal,discount_total,taxable,cgst,sgst,igst,round_off,total,notes,terms,ref_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(uid, b.type, ...vals, b.ref_id || null)).lastInsertRowid);
    }
    const ins = db.prepare('INSERT INTO document_items(document_id,item_id,name,hsn,unit,qty,rate,discount_pct,gst_rate,taxable,tax,total) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
    for (const l of t.lines) await ins.run(id, l.item_id || null, l.name, l.hsn || '', l.unit || 'NOS', l.qty, l.rate, l.discount_pct, l.gst_rate, l.taxable, l.tax, l.total);
    if (stock) await applyStock(t.lines, cfg.stock);
    return id;
  });
}

app.get('/api/documents', wrap(async (req, res) => {
  const { type, status, party_id, from, to, q } = req.query;
  if (!DOC_TYPES[type]) throw bad('type required');
  const { paging } = listParams(req);
  let sql = 'SELECT * FROM documents WHERE user_id=? AND type=?';
  const args = [req.uid, type];
  if (status) { sql += ' AND status=?'; args.push(status); }
  if (party_id) { sql += ' AND party_id=?'; args.push(party_id); }
  if (from) { sql += ' AND date>=?'; args.push(from); }
  if (to) { sql += ' AND date<=?'; args.push(to); }
  if (q) { sql += ' AND (number LIKE ? OR party_name LIKE ?)'; args.push(`%${q}%`, `%${q}%`); }
  const rows = await db.prepare(sql + ' ORDER BY date DESC, id DESC' + paging.sql).all(...args, ...paging.args);
  if (paging.on) {
    const agg = await db.prepare(sql.replace('SELECT *', 'SELECT COUNT(*) c, COALESCE(SUM(total),0) s')).get(...args);
    res.set({ 'X-Total-Count': String(agg.c), 'X-Total-Sum': String(r2(agg.s)) });
  }
  return rows;
}));
app.get('/api/documents/:id', wrap(async (req) => {
  const [doc, co] = await Promise.all([loadDoc(req.uid, req.params.id), company(req.uid)]);
  return { ...doc, company: co };
}));
app.post('/api/documents', wrap(async (req) => await loadDoc(req.uid, await saveDoc(req.uid, req.body))));
app.put('/api/documents/:id', wrap(async (req) => await loadDoc(req.uid, await saveDoc(req.uid, req.body, Number(req.params.id)))));
app.delete('/api/documents/:id', wrap(async (req) => {
  const d = await loadDoc(req.uid, req.params.id);
  await tx(async () => {
    await applyStock(d.items, -DOC_TYPES[d.type].stock);
    await db.prepare('DELETE FROM payments WHERE document_id=?').run(d.id);
    await db.prepare('DELETE FROM document_items WHERE document_id=?').run(d.id);
    await db.prepare('DELETE FROM documents WHERE id=? AND user_id=?').run(d.id, req.uid);
  });
  return { ok: true };
}));
app.patch('/api/documents/:id/status', wrap(async (req) => {
  const d = await loadDoc(req.uid, req.params.id);
  if (DOC_TYPES[d.type].payable) throw bad('Status follows payments for this document');
  await db.prepare('UPDATE documents SET status=? WHERE id=? AND user_id=?').run(String(req.body.status), d.id, req.uid);
  return await loadDoc(req.uid, d.id);
}));

// convert quotation/proforma/challan -> invoice, purchase order -> purchase bill
const CONVERT = { quotation: 'invoice', proforma: 'invoice', challan: 'invoice', purchase_order: 'purchase_bill' };
app.post('/api/documents/:id/convert', wrap(async (req) => {
  const d = await loadDoc(req.uid, req.params.id);
  const to = CONVERT[d.type];
  if (!to) throw bad('This document cannot be converted');
  if (d.status === 'converted') throw bad('Already converted');
  const id = await saveDoc(req.uid, {
    type: to, date: today(), party_id: d.party_id, party_name: d.party_name, party_gstin: d.party_gstin, party_address: d.party_address,
    place_of_supply: d.place_of_supply, items: d.items, notes: d.notes, ref_id: d.id,
    due_date: new Date(Date.now() + 15 * 864e5).toISOString().slice(0, 10),
    number: to === 'purchase_bill' ? undefined : undefined,
  });
  await db.prepare("UPDATE documents SET status='converted' WHERE id=?").run(d.id);
  return await loadDoc(req.uid, id);
}));

app.post('/api/documents/:id/share', wrap(async (req) => {
  const d = await loadDoc(req.uid, req.params.id);
  const token = d.share_token || crypto.randomBytes(16).toString('hex');
  await db.prepare('UPDATE documents SET share_token=? WHERE id=?').run(token, d.id);
  return { token };
}));
// Email a document to the customer through TrackBill (free Brevo plan: 300 emails a day for the whole platform, so each business gets 30 a day).
const mailsToday = new Map();
app.post('/api/documents/:id/email', wrap(async (req) => {
  if (!mailEnabled() && process.env.NODE_ENV !== 'test') throw bad('Sending email is not set up on this server yet. Use "Email with Gmail" instead.', 503);
  const to = String(req.body.to || '').trim();
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(to)) throw bad('Enter a valid email address');
  const key = `${req.uid}|${today()}`, n = mailsToday.get(key) || 0;
  if (n >= 30) throw bad('Daily email limit reached (30). Try again tomorrow, or use "Email with Gmail".', 429);
  const d = await loadDoc(req.uid, req.params.id), co = await company(req.uid), cfg = DOC_TYPES[d.type];
  const token = d.share_token || crypto.randomBytes(16).toString('hex');
  if (!d.share_token) await db.prepare('UPDATE documents SET share_token=? WHERE id=?').run(token, d.id);
  const base = (process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
  const inrf = (v) => '₹' + Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const due = r2(d.total - d.paid), name = co.name || 'Your supplier';
  const m = documentEmail({ company: name, title: cfg?.label || 'Document', number: d.number, party: d.party_name, date: d.date, total: inrf(d.total),
    balance: ['invoice', 'purchase_bill'].includes(d.type) && due > 0.005 ? inrf(due) : '', note: String(req.body.note || '').slice(0, 1000), link: `${base}/share/${token}` });
  try { await sendMail({ to, ...m, fromName: `${name} via TrackBill`, replyTo: co.email || (await getUser(req.userId))?.email }); }
  catch (e) { console.error('document email failed:', e.message); throw bad('Could not send the email right now. Please try again later.', 502); }
  mailsToday.set(key, n + 1);
  return { ok: true };
}));
app.delete('/api/documents/:id/share', wrap(async (req) => {
  const d = await loadDoc(req.uid, req.params.id);
  await db.prepare('UPDATE documents SET share_token=NULL WHERE id=?').run(d.id);
  return { ok: true };
}));

// Copy a document: same party and lines, today's date, a fresh number; no payments, IRN or share link.
app.post('/api/documents/:id/duplicate', wrap(async (req) => {
  const d = await loadDoc(req.uid, req.params.id);
  const gap = d.due_date ? Math.max(0, Math.round((Date.parse(d.due_date) - Date.parse(d.date)) / 864e5)) : null;
  const id = await saveDoc(req.uid, {
    type: d.type, date: today(), due_date: gap === null ? null : new Date(Date.now() + gap * 864e5).toISOString().slice(0, 10),
    party_id: d.party_id, party_name: d.party_name, party_gstin: d.party_gstin, party_address: d.party_address,
    place_of_supply: d.place_of_supply, items: d.items, notes: d.notes, terms: d.terms,
  });
  return await loadDoc(req.uid, id);
}));

// Simulated e-invoice / e-way bill (real GST portal integration needs credentials)
const rand = (n, set = '0123456789abcdef') => Array.from({ length: n }, () => set[Math.floor(Math.random() * set.length)]).join('');
app.post('/api/documents/:id/einvoice', wrap(async (req) => {
  const d = await loadDoc(req.uid, req.params.id);
  if (d.type !== 'invoice') throw bad('Only tax invoices support e-invoice');
  if (!/^[0-9A-Z]{15}$/.test((await company(req.uid)).gstin)) throw bad('Add a valid 15-character business GSTIN in Settings first');
  if (!d.irn) await db.prepare('UPDATE documents SET irn=? WHERE id=?').run(rand(64), d.id);
  return await loadDoc(req.uid, d.id);
}));
app.post('/api/documents/:id/eway', wrap(async (req) => {
  const d = await loadDoc(req.uid, req.params.id);
  if (d.type !== 'invoice') throw bad('Only tax invoices support e-way bill');
  if (d.total < 50000) throw bad('E-way bill is required only for consignment value above ₹50,000');
  if (!d.eway_no) await db.prepare('UPDATE documents SET eway_no=? WHERE id=?').run(rand(12, '0123456789'), d.id);
  return await loadDoc(req.uid, d.id);
}));

// ---------- recurring invoices (owner / admin) ----------
const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s));
app.get('/api/recurring', wrap(async (req) => await db.prepare(`SELECT r.*, d.number last_number FROM recurring r LEFT JOIN documents d ON d.id=r.last_doc_id WHERE r.user_id=? ORDER BY r.active DESC, r.next_date`).all(req.uid)));
app.post('/api/recurring', wrap(async (req) => {
  const b = req.body, d = await loadDoc(req.uid, b.source_id);
  if (d.type !== 'invoice') throw bad('Only tax invoices can repeat');
  if (!FREQUENCIES[b.frequency]) throw bad('Choose how often it repeats');
  const first = b.next_date || nextDate(d.date, b.frequency);
  if (!validDate(first)) throw bad('Enter a valid start date');
  if (b.end_date && (!validDate(b.end_date) || b.end_date < first)) throw bad('End date must be on or after the first invoice date');
  if ((await db.prepare('SELECT COUNT(*) c FROM recurring WHERE user_id=?').get(req.uid)).c >= 100) throw bad('You have reached the limit of 100 recurring schedules');
  const gap = d.due_date ? Math.max(0, Math.round((Date.parse(d.due_date) - Date.parse(d.date)) / 864e5)) : null;
  const due = b.due_days === '' || b.due_days == null ? gap : Number(b.due_days);
  if (due != null && (!Number.isInteger(due) || due < 0 || due > 365)) throw bad('Due days must be between 0 and 365');
  const template = { place_of_supply: d.place_of_supply, notes: d.notes, terms: d.terms, items: d.items.map((l) => ({ item_id: l.item_id, name: l.name, hsn: l.hsn, unit: l.unit, qty: l.qty, rate: l.rate, discount_pct: l.discount_pct, gst_rate: l.gst_rate })) };
  const r = await db.prepare('INSERT INTO recurring(user_id,name,type,party_id,template,amount,frequency,anchor_day,next_date,end_date,due_days,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(req.uid, String(b.name || '').trim().slice(0, 80) || d.party_name || 'Walk-in', 'invoice', d.party_id, JSON.stringify(template), d.total, b.frequency, Number(first.slice(8, 10)), first, b.end_date || null, due, req.userId);
  return await db.prepare('SELECT * FROM recurring WHERE id=?').get(r.lastInsertRowid);
}));
app.post('/api/recurring/run', wrap(async (req) => ({ created: await runDueRecurring(req.uid) })));
app.patch('/api/recurring/:id', wrap(async (req) => {
  const r = await db.prepare('SELECT * FROM recurring WHERE id=? AND user_id=?').get(req.params.id, req.uid);
  if (!r) throw bad('Not found', 404);
  const b = req.body, v = { ...r };
  if ('name' in b) v.name = String(b.name).trim().slice(0, 80) || r.name;
  if ('frequency' in b) { if (!FREQUENCIES[b.frequency]) throw bad('Choose how often it repeats'); v.frequency = b.frequency; }
  if ('next_date' in b) { if (!validDate(b.next_date)) throw bad('Enter a valid date'); v.next_date = b.next_date; v.anchor_day = Number(b.next_date.slice(8, 10)); }
  if ('end_date' in b) { if (b.end_date && !validDate(b.end_date)) throw bad('Enter a valid end date'); v.end_date = b.end_date || null; }
  if ('active' in b) v.active = b.active ? 1 : 0;
  // resuming never back-fills: a schedule that fell behind restarts from today
  if (v.active && !r.active && v.next_date < localToday()) { v.next_date = localToday(); v.anchor_day = Number(v.next_date.slice(8, 10)); }
  if (v.end_date && v.end_date < v.next_date && v.active) throw bad('End date must be on or after the next invoice date');
  await db.prepare('UPDATE recurring SET name=?,frequency=?,next_date=?,anchor_day=?,end_date=?,active=?,last_error=? WHERE id=?')
    .run(v.name, v.frequency, v.next_date, v.anchor_day, v.end_date, v.active, v.active ? null : r.last_error, r.id);
  return await db.prepare('SELECT * FROM recurring WHERE id=?').get(r.id);
}));
app.delete('/api/recurring/:id', wrap(async (req) => {
  const r = await db.prepare('DELETE FROM recurring WHERE id=? AND user_id=?').run(req.params.id, req.uid);
  if (!r.changes) throw bad('Not found', 404);
  return { ok: true };
}));

// ---------- payments ----------
app.post('/api/documents/:id/payments', wrap(async (req) => {
  const d = await loadDoc(req.uid, req.params.id);
  if (!DOC_TYPES[d.type].payable) throw bad('Payments apply to invoices and purchase bills only');
  const amount = r2(req.body.amount);
  if (!(amount > 0)) throw bad('Enter a valid amount');
  if (req.body.date && !/^\d{4}-\d{2}-\d{2}$/.test(req.body.date)) throw bad('Enter a valid payment date');
  if (req.body.date && req.body.date < localToday()) throw bad('Payment date cannot be in the past');
  if (amount > r2(d.total - d.paid) + 0.005) throw bad(`Amount exceeds balance of ${r2(d.total - d.paid)}`);
  await tx(async () => {
    await db.prepare('INSERT INTO payments(user_id,document_id,date,amount,mode,reference,notes) VALUES(?,?,?,?,?,?,?)')
      .run(req.uid, d.id, req.body.date || today(), amount, req.body.mode || 'Cash', req.body.reference || '', req.body.notes || '');
    const paid = r2(d.paid + amount);
    await db.prepare('UPDATE documents SET paid=?, status=? WHERE id=?').run(paid, statusFor(d.type, d.total, paid), d.id);
  });
  return await loadDoc(req.uid, d.id);
}));
app.delete('/api/payments/:id', wrap(async (req) => {
  const p = await db.prepare('SELECT * FROM payments WHERE id=? AND user_id=?').get(req.params.id, req.uid);
  if (!p) throw bad('Not found', 404);
  const d = await loadDoc(req.uid, p.document_id);
  await tx(async () => {
    await db.prepare('DELETE FROM payments WHERE id=?').run(p.id);
    const paid = r2(Math.max(0, d.paid - p.amount));
    await db.prepare('UPDATE documents SET paid=?, status=? WHERE id=?').run(paid, statusFor(d.type, d.total, paid), d.id);
  });
  return await loadDoc(req.uid, d.id);
}));
app.get('/api/payments', wrap(async (req) => {
  const { from, to } = range(req);
  return await db.prepare(`
  SELECT p.*, d.number, d.type, d.party_name FROM payments p JOIN documents d ON d.id=p.document_id
  WHERE p.user_id=? AND p.date>=? AND p.date<=? ORDER BY p.date DESC, p.id DESC`).all(req.uid, from, to);
}));

// ---------- expenses ----------
app.get('/api/expenses', wrap(async (req) => {
  const { from, to } = range(req);
  return await db.prepare('SELECT * FROM expenses WHERE user_id=? AND date>=? AND date<=? ORDER BY date DESC, id DESC').all(req.uid, from, to);
}));
app.post('/api/expenses', wrap(async (req) => {
  const b = req.body, amount = r2(b.amount);
  if (!(amount > 0)) throw bad('Enter a valid amount');
  const gst = r2(b.gst_amount || 0);
  if (gst < 0 || gst > amount) throw bad('GST amount cannot exceed the total');
  const r = await db.prepare('INSERT INTO expenses(user_id,date,category,payee,amount,gst_amount,mode,notes) VALUES(?,?,?,?,?,?,?,?)')
    .run(req.uid, b.date || today(), b.category || 'General', b.payee || '', amount, gst, b.mode || 'Cash', b.notes || '');
  return await db.prepare('SELECT * FROM expenses WHERE id=?').get(r.lastInsertRowid);
}));
app.delete('/api/expenses/:id', wrap(async (req) => { await db.prepare('DELETE FROM expenses WHERE id=? AND user_id=?').run(req.params.id, req.uid); return { ok: true }; }));

// ---------- reports ----------
const range = (req) => ({ from: req.query.from || '0000-01-01', to: req.query.to || '9999-12-31' });

const pad2 = (n) => String(n).padStart(2, '0');
const ymd = (y, m, d) => `${y}-${pad2(m + 1)}-${pad2(d)}`; // local calendar date, no UTC shift
app.get('/api/reports/dashboard', wrap(async (req) => {
  const uid = req.uid, now = new Date();
  const y = now.getFullYear(), m = now.getMonth();
  const monthStart = ymd(y, m, 1), todayStr = today();
  const d90 = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
  const first = new Date(y, m - 5, 1), chartFrom = ymd(first.getFullYear(), first.getMonth(), 1);
  const [byType, monthRows, expenses, paid90, company_, partyCounts, itemCount, lowStock, recent] = await Promise.all([
    db.prepare(`SELECT type, COUNT(*) n, COALESCE(SUM(total),0) total, COALESCE(SUM(total-paid),0) due,
        COALESCE(SUM(CASE WHEN date>=? THEN total ELSE 0 END),0) month_total,
        COALESCE(SUM(CASE WHEN date>=? THEN total ELSE 0 END),0) d90_total,
        COALESCE(SUM(CASE WHEN status!='paid' AND due_date IS NOT NULL AND due_date<? THEN 1 ELSE 0 END),0) overdue_n,
        COALESCE(SUM(CASE WHEN status!='paid' AND due_date IS NOT NULL AND due_date<? THEN total-paid ELSE 0 END),0) overdue_v
      FROM documents WHERE user_id=? GROUP BY type`).all(monthStart, d90, todayStr, todayStr, uid),
    db.prepare(`SELECT substr(date,1,7) ym, type, COALESCE(SUM(total),0) v FROM documents WHERE user_id=? AND type IN ('invoice','purchase_bill') AND date>=? GROUP BY ym, type`).all(uid, chartFrom),
    db.prepare('SELECT COALESCE(SUM(amount),0) v FROM expenses WHERE user_id=? AND date>=?').get(uid, monthStart),
    db.prepare("SELECT COALESCE(SUM(p.amount),0) v FROM payments p JOIN documents d ON d.id=p.document_id WHERE p.user_id=? AND d.type='invoice' AND p.date>=?").get(uid, d90),
    db.prepare('SELECT logo FROM companies WHERE user_id=?').get(uid),
    db.prepare('SELECT type, COUNT(*) c FROM parties WHERE user_id=? GROUP BY type').all(uid),
    db.prepare('SELECT COUNT(*) c FROM items WHERE user_id=?').get(uid),
    db.prepare('SELECT id,name,stock,min_stock,unit FROM items WHERE user_id=? AND track_stock=1 AND stock<=min_stock ORDER BY stock LIMIT 6').all(uid),
    db.prepare("SELECT id,type,number,party_name,date,total,status FROM documents WHERE user_id=? AND type IN ('invoice','purchase_bill') ORDER BY id DESC LIMIT 6").all(uid),
  ]);
  const t = Object.fromEntries(byType.map((r) => [r.type, r]));
  const g = (type, k) => t[type]?.[k] || 0;
  const cnt = Object.fromEntries(partyCounts.map((r) => [r.type, r.c]));
  const monthly = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(y, m - i, 1), key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
    const v = (type) => monthRows.find((r) => r.ym === key && r.type === type)?.v || 0;
    monthly.push({ month: d.toLocaleString('en-IN', { month: 'short' }), sales: v('invoice'), purchases: v('purchase_bill') });
  }
  return {
    salesThisMonth: g('invoice', 'month_total'),
    purchasesThisMonth: g('purchase_bill', 'month_total'),
    expensesThisMonth: expenses.v, paid90: paid90.v, invoiced90: g('invoice', 'd90_total'),
    hasLogo: !!company_?.logo,
    receivable: r2(g('invoice', 'due') - g('credit_note', 'total')),
    payable: r2(g('purchase_bill', 'due') - g('debit_note', 'total')),
    overdueCount: g('invoice', 'overdue_n'), overdueAmount: r2(g('invoice', 'overdue_v')), monthly,
    counts: { customers: cnt.customer || 0, vendors: cnt.vendor || 0, items: itemCount.c, invoices: g('invoice', 'n') },
    lowStock, recent,
  };
}));

// Monthly returns. month=YYYY-MM. Only for regular GST-registered businesses with a valid GSTIN.
async function returnDocs(req, types) {
  const month = String(req.query.month || '');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw bad('Choose a month');
  const co = await company(req.uid);
  if (co.gst_scheme === 'composition' || co.gst_scheme === 'nongst') throw bad('GSTR returns apply to regular GST-registered businesses only. Change your GST scheme in Settings if that is wrong.');
  if (!GSTIN_RE.test(String(co.gstin || '').toUpperCase())) throw bad('Add your valid 15-character GSTIN in Settings first');
  co.gstin = co.gstin.toUpperCase();
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const marks = types.map(() => '?').join(',');
  const docs = await db.prepare(`SELECT * FROM documents WHERE user_id=? AND type IN (${marks}) AND date BETWEEN ? AND ? ORDER BY date, id`).all(req.uid, ...types, `${month}-01`, `${month}-${String(last).padStart(2, '0')}`);
  for (const d of docs) d.items = await db.prepare('SELECT name,hsn,unit,qty,gst_rate,taxable,tax,total FROM document_items WHERE document_id=? ORDER BY id').all(d.id);
  return { co, month, docs };
}
app.get('/api/reports/gstr1', wrap(async (req) => {
  const { co, month, docs } = await returnDocs(req, ['invoice', 'credit_note']);
  return buildGstr1(co, docs, month);
}));
app.get('/api/reports/gstr3b', wrap(async (req) => {
  const { co, month, docs } = await returnDocs(req, ['invoice', 'credit_note', 'purchase_bill', 'debit_note']);
  return buildGstr3b(co, docs.filter((d) => DOC_TYPES[d.type].side === 'sales'), docs.filter((d) => DOC_TYPES[d.type].side === 'purchase'), month);
}));

app.get('/api/reports/gst', wrap(async (req) => {
  const { from, to } = range(req), uid = req.uid;
  const agg = async (type) => await db.prepare(`SELECT COALESCE(SUM(taxable),0) taxable, COALESCE(SUM(cgst),0) cgst, COALESCE(SUM(sgst),0) sgst, COALESCE(SUM(igst),0) igst, COALESCE(SUM(total),0) total, COUNT(*) count FROM documents WHERE user_id=? AND type=? AND date BETWEEN ? AND ?`).get(uid, type, from, to);
  const byRateP = db.prepare(`SELECT di.gst_rate rate, SUM(di.taxable) taxable, SUM(di.tax) tax FROM document_items di JOIN documents d ON d.id=di.document_id WHERE d.user_id=? AND d.type='invoice' AND d.date BETWEEN ? AND ? GROUP BY di.gst_rate ORDER BY di.gst_rate`).all(uid, from, to);
  const hsnP = db.prepare(`SELECT di.hsn, SUM(di.qty) qty, SUM(di.taxable) taxable, SUM(di.tax) tax FROM document_items di JOIN documents d ON d.id=di.document_id WHERE d.user_id=? AND d.type='invoice' AND d.date BETWEEN ? AND ? GROUP BY di.hsn ORDER BY taxable DESC`).all(uid, from, to);
  const b2bP = db.prepare(`SELECT number,date,party_name,party_gstin,place_of_supply,taxable,cgst,sgst,igst,total FROM documents WHERE user_id=? AND type='invoice' AND party_gstin!='' AND date BETWEEN ? AND ? ORDER BY date`).all(uid, from, to);
  const b2cP = db.prepare(`SELECT COUNT(*) count, COALESCE(SUM(taxable),0) taxable, COALESCE(SUM(total),0) total FROM documents WHERE user_id=? AND type='invoice' AND party_gstin='' AND date BETWEEN ? AND ?`).get(uid, from, to);
    const [sales, creditNotes, purchases, debitNotes, byRate, hsn, b2b, b2c] = await Promise.all([agg('invoice'), agg('credit_note'), agg('purchase_bill'), agg('debit_note'), byRateP, hsnP, b2bP, b2cP]);
  const out = { sales, creditNotes, purchases, debitNotes };
  const tax = (a) => a.cgst + a.sgst + a.igst;
  const outputTax = tax(out.sales) - tax(out.creditNotes), inputTax = tax(out.purchases) - tax(out.debitNotes);
  return { ...out, outputTax: r2(outputTax), inputTax: r2(inputTax), netPayable: r2(outputTax - inputTax), byRate, hsn, b2b, b2c };
}));

app.get('/api/reports/sales', wrap(async (req) => {
  const { from, to } = range(req);
  const type = req.query.side === 'purchase' ? 'purchase_bill' : 'invoice';
  const byPartyP = db.prepare(`SELECT party_name, COUNT(*) count, SUM(taxable) taxable, SUM(total) total, SUM(paid) paid FROM documents WHERE user_id=? AND type=? AND date BETWEEN ? AND ? GROUP BY party_id, party_name ORDER BY total DESC`).all(req.uid, type, from, to);
  const byItemP = db.prepare(`SELECT di.name, SUM(di.qty) qty, SUM(di.taxable) taxable FROM document_items di JOIN documents d ON d.id=di.document_id WHERE d.user_id=? AND d.type=? AND d.date BETWEEN ? AND ? GROUP BY di.name ORDER BY taxable DESC LIMIT 20`).all(req.uid, type, from, to);
  const [byParty, byItem] = await Promise.all([byPartyP, byItemP]);
  return { byParty, byItem };
}));

app.get('/api/reports/outstanding', wrap(async (req) => {
  const type = req.query.side === 'purchase' ? 'purchase_bill' : 'invoice';
  const rows = await db.prepare(`SELECT id,number,date,due_date,party_name,total,paid,(total-paid) balance FROM documents WHERE user_id=? AND type=? AND status!='paid' ORDER BY due_date IS NULL, due_date`).all(req.uid, type);
  const t = today();
  return rows.map((r) => {
    const days = r.due_date && r.due_date < t ? Math.floor((Date.parse(t) - Date.parse(r.due_date)) / 864e5) : 0;
    return { ...r, balance: r2(r.balance), overdueDays: days, bucket: days === 0 ? 'Current' : days <= 30 ? '1-30' : days <= 60 ? '31-60' : '60+' };
  });
}));

app.get('/api/reports/stock', wrap(async (req) => await db.prepare('SELECT id,name,hsn,unit,stock,min_stock,purchase_price,sale_price,track_stock, stock*purchase_price value FROM items WHERE user_id=? ORDER BY name').all(req.uid)));

// Books of accounts (read-only). Same permissions as reports: owner, admin and accountant.
const bookRange = (req) => {
  const { from, to } = range(req);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw bad('Dates must look like 2026-04-01');
  if (from > to) throw bad('"From" date must not be after "to" date');
  return { from, to };
};
const bookItem = (req) => (req.query.item_id ? Number(req.query.item_id) || 0 : 0);
const bookSide = (req) => (req.query.side === 'purchase' ? 'purchase' : 'sales');
app.get('/api/accounting/cash-book', wrap(async (req) => books.cashBook(db, req.uid, { ...bookRange(req), scope: req.query.scope })));
app.get('/api/accounting/stock-ledger', wrap(async (req) => books.stockLedger(db, req.uid, { ...bookRange(req), item_id: bookItem(req) })));
app.get('/api/accounting/amount-ledger', wrap(async (req) => books.amountLedger(db, req.uid, { ...bookRange(req), item_id: bookItem(req) })));
app.get('/api/accounting/low-stock', wrap(async (req) => books.lowStock(db, req.uid)));
app.get('/api/accounting/profit-loss', wrap(async (req) => books.profitLoss(db, req.uid, bookRange(req))));
app.get('/api/accounting/inventory', wrap(async (req) => books.inventoryBook(db, req.uid, bookRange(req))));
app.get('/api/accounting/journal', wrap(async (req) => books.journal(db, req.uid, { ...bookRange(req), side: bookSide(req) })));
app.get('/api/accounting/party-outstanding', wrap(async (req) => books.partyOutstanding(db, req.uid, { side: bookSide(req) }, localToday())));
app.get('/api/accounting/open-documents', wrap(async (req) => books.openDocuments(db, req.uid, { side: bookSide(req) }, localToday())));

const csvCell = (v) => { let t = String(v ?? ''); if (/^[=+\-@]/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"`; };
const EXPORTS = {
  customers: ['SELECT name,gstin,phone,email,address,city,state FROM parties WHERE user_id=? AND type=\'customer\' ORDER BY name'],
  vendors: ['SELECT name,gstin,phone,email,address,city,state FROM parties WHERE user_id=? AND type=\'vendor\' ORDER BY name'],
  items: ['SELECT name,description,hsn,unit,sale_price,purchase_price,gst_rate,stock,min_stock FROM items WHERE user_id=? ORDER BY name'],
  invoices: ['SELECT number,date,due_date,party_name,party_gstin,place_of_supply,taxable,cgst,sgst,igst,round_off,total,paid,status FROM documents WHERE user_id=? AND type=\'invoice\' ORDER BY date,id'],
  purchase_bills: ['SELECT number,date,due_date,party_name,party_gstin,place_of_supply,taxable,cgst,sgst,igst,round_off,total,paid,status FROM documents WHERE user_id=? AND type=\'purchase_bill\' ORDER BY date,id'],
  expenses: ['SELECT date,category,payee,amount,gst_amount,mode,notes FROM expenses WHERE user_id=? ORDER BY date,id'],
  all_documents: ['SELECT d.type,d.number,d.date,d.due_date,d.party_name,d.party_gstin,d.place_of_supply,d.status,d.total document_total,d.paid,i.name item,i.hsn,i.unit,i.qty,i.rate,i.discount_pct,i.gst_rate,i.taxable line_taxable,i.tax line_tax,i.total line_total FROM documents d LEFT JOIN document_items i ON i.document_id=d.id WHERE d.user_id=? ORDER BY d.date,d.id,i.id'],
  payments: ['SELECT p.date,d.type,d.number,d.party_name,p.amount,p.mode,p.reference,p.notes FROM payments p JOIN documents d ON d.id=p.document_id WHERE p.user_id=? ORDER BY p.date,p.id'],
};

// One file with everything the business has entered, so nothing is lost if the account is ever damaged. Owner / admin only.
// Password hashes and login tokens are never included.
app.get('/api/export/backup', wrap(async (req, res) => {
  const uid = req.uid, all = (sql, ...a) => db.prepare(sql).all(uid, ...a);
  const [co, parties, items, documents, docItems, payments, expenses, recurring, team, activity] = await Promise.all([
    company(uid), all('SELECT * FROM parties WHERE user_id=? ORDER BY id'), all('SELECT * FROM items WHERE user_id=? ORDER BY id'),
    all('SELECT * FROM documents WHERE user_id=? ORDER BY id'),
    all('SELECT i.* FROM document_items i JOIN documents d ON d.id=i.document_id WHERE d.user_id=? ORDER BY i.id'),
    all('SELECT * FROM payments WHERE user_id=? ORDER BY id'), all('SELECT * FROM expenses WHERE user_id=? ORDER BY id'),
    all('SELECT * FROM recurring WHERE user_id=? ORDER BY id'),
    db.prepare('SELECT id,name,email,role,created_at FROM users WHERE id=? OR owner_id=?').all(uid, uid),
    all('SELECT * FROM activity_log WHERE user_id=? ORDER BY id DESC LIMIT 5000'),
  ]);
  const byDoc = new Map();
  for (const i of docItems) { const g = byDoc.get(i.document_id) || []; g.push(i); byDoc.set(i.document_id, g); }
  const body = { app: 'TrackBill', format: 1, exported_at: new Date().toISOString(), company: co, team, parties, items,
    documents: documents.map((d) => ({ ...d, items: byDoc.get(d.id) || [] })), payments, expenses, recurring, activity };
  await db.prepare('INSERT INTO activity_log(user_id,actor_id,actor_name,actor_role,action,entity,label,detail,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(uid, req.userId, (await getUser(req.userId))?.name || '', req.role, 'export', 'backup', 'Full backup', `${documents.length} documents, ${parties.length} parties, ${items.length} items`, new Date().toISOString());
  res.set({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="trackbill-backup-${today()}.json"` }).send(JSON.stringify(body, null, 1));
}));
app.get('/api/export/:kind', wrap(async (req, res) => {
  const q = EXPORTS[req.params.kind];
  if (!q) return res.status(404).json({ error: 'Unknown export' });
  const rows = await db.prepare(q[0]).all(req.uid);
  const cols = rows.length ? Object.keys(rows[0]) : [];
  const body = [cols.map(csvCell).join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n');
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="trackbill-${req.params.kind}.csv"` }).send('\ufeff' + body);
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
// Serve the built React app (client/dist) from the same server, with SPA fallback for deep links.
const dist = fileURLToPath(new URL('../../client/dist', import.meta.url));
if (fs.existsSync(path.join(dist, 'index.html'))) {
  // Hashed files under /assets never change, so browsers may cache them for a year; index.html must always be re-checked.
  app.use(express.static(dist, {
    index: false,
    dotfiles: 'allow', // needed for /.well-known/assetlinks.json (Android app verification)
    setHeaders: (res, file) => {
      res.setHeader('Cache-Control', file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  }));
  app.get(/^\/(?!api(\/|$)).*/, (req, res) => { res.set('Cache-Control', 'no-cache'); res.sendFile(path.join(dist, 'index.html')); });
}

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request too large' });
  console.error(err);
  report(err, { method: req.method, route: req.path });
  res.status(500).json({ error: 'Server error' });
});

export default app;
