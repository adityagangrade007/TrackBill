import { db } from './db.js';
import { r2 } from './gst.js';

const dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const istToday = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

// What needs attention right now, worked out from live data (nothing is stored). `days` = how far ahead "due soon" looks.
export async function buildNotifications(uid, { role = 'staff', days = 3, now = istToday() } = {}) {
  const horizon = new Date(Date.parse(now) + days * 864e5).toISOString().slice(0, 10);
  const out = [];
  const docs = await db.prepare(`SELECT id,type,number,party_name,due_date,total,paid FROM documents WHERE user_id=? AND type IN ('invoice','purchase_bill')
    AND due_date IS NOT NULL AND due_date<=? AND total-paid>0.005 ORDER BY due_date LIMIT 60`).all(uid, horizon);
  for (const d of docs) {
    const left = dayDiff(d.due_date, now), due = r2(d.total - d.paid), sales = d.type === 'invoice', who = d.party_name || (sales ? 'Walk-in customer' : 'vendor');
    const when = left < 0 ? `overdue by ${plural(-left, 'day')}` : left === 0 ? 'due today' : `due in ${plural(left, 'day')}`;
    out.push({
      key: `due:${d.id}:${d.due_date}:${left < 0 ? 'late' : 'soon'}`, type: sales ? 'invoice_due' : 'bill_due', severity: left < 0 ? 'bad' : 'warn',
      title: `${d.number} ${when}`, body: sales ? `${who} still owes ₹${due.toLocaleString('en-IN')}` : `You owe ${who} ₹${due.toLocaleString('en-IN')}`,
      link: `/app/d/${d.type}/${d.id}`, date: d.due_date, rank: left, amount: due, late: left < 0, today: left === 0,
    });
  }
  const low = await db.prepare('SELECT id,name,stock,min_stock,unit FROM items WHERE user_id=? AND track_stock=1 AND stock<=min_stock ORDER BY stock LIMIT 20').all(uid);
  for (const i of low) out.push({ key: `stock:${i.id}:${i.stock}`, type: 'low_stock', severity: i.stock <= 0 ? 'bad' : 'warn', title: `${i.name} is ${i.stock <= 0 ? 'out of stock' : 'running low'}`,
    body: `${i.stock} ${i.unit} left (alert level ${i.min_stock})`, link: `/app/items/${i.id}`, date: now, rank: 100 });
  if (role === 'owner' || role === 'admin') {
    const paused = await db.prepare("SELECT id,name,last_error FROM recurring WHERE user_id=? AND active=0 AND last_error<>'' LIMIT 10").all(uid);
    for (const r of paused) out.push({ key: `rec:${r.id}:${r.last_error}`, type: 'recurring_failed', severity: 'bad', title: `Recurring invoice “${r.name}” was paused`, body: r.last_error, link: '/app/recurring', date: now, rank: -1000 });
  }
  out.sort((a, b) => (a.severity === b.severity ? a.rank - b.rank : a.severity === 'bad' ? -1 : 1));
  return out;
}
export const publicNotifications = (list) => list.map((n) => { const { rank: _r, amount: _a, late: _l, today: _t, ...rest } = n; return rest; });
