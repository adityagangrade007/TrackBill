// Recurring invoices: a schedule holds a copy of the invoice lines and creates a fresh invoice each time it comes due.
import { db, tx } from './db.js';

export const FREQUENCIES = { weekly: 'Every week', monthly: 'Every month', quarterly: 'Every 3 months', yearly: 'Every year' };
const MAX_CATCH_UP = 12; // after a long outage, never create more than this many invoices for one schedule in one run

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const addDays = (date, n) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };

// Next date after `date`. Monthly-style schedules keep the original day of month (anchor), clamped for short months:
// 31 Jan -> 28 Feb -> 31 Mar, instead of drifting to the 28th forever.
export function nextDate(date, frequency, anchor) {
  if (frequency === 'weekly') return addDays(date, 7);
  const months = { monthly: 1, quarterly: 3, yearly: 12 }[frequency];
  if (!months) throw new Error('Unknown frequency');
  const d = new Date(`${date}T00:00:00Z`);
  const day = anchor || d.getUTCDate();
  const total = d.getUTCFullYear() * 12 + d.getUTCMonth() + months;
  const y = Math.floor(total / 12), m = total % 12;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(y, m, Math.min(day, last))));
}

// Creates every invoice that is due today or earlier (for one business when uid is given, else all). Returns how many were created.
// `saveDoc` and `today` are passed in so this file does not depend on the app.
export async function runRecurring({ saveDoc, today, uid = null }) {
  const now = today();
  const due = await db.prepare(`SELECT * FROM recurring WHERE active=1 AND next_date<=? ${uid ? 'AND user_id=?' : ''} ORDER BY id`).all(...(uid ? [now, uid] : [now]));
  let created = 0;
  for (const r of due) {
    let next = r.next_date;
    for (let i = 0; i < MAX_CATCH_UP && next <= now; i++) {
      if (r.end_date && next > r.end_date) break;
      const date = next, following = nextDate(date, r.frequency, r.anchor_day);
      try {
        await tx(async () => {
          // claim this occurrence; if another run already took it, changes is 0 and nothing is created
          const claim = await db.prepare('UPDATE recurring SET next_date=?, last_run=?, run_count=run_count+1 WHERE id=? AND next_date=? AND active=1').run(following, date, r.id, date);
          if (!claim.changes) return;
          const t = JSON.parse(r.template);
          const id = await saveDoc(r.user_id, { ...t, type: r.type, date, due_date: r.due_days == null ? null : addDays(date, r.due_days), party_id: r.party_id });
          const doc = await db.prepare('SELECT number,total,party_name FROM documents WHERE id=?').get(id);
          await db.prepare('UPDATE recurring SET last_doc_id=?, last_error=NULL WHERE id=?').run(id, r.id);
          await db.prepare('INSERT INTO activity_log(user_id,actor_id,actor_name,actor_role,action,entity,entity_id,label,detail,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
            .run(r.user_id, null, 'Automatic', 'system', 'create', r.type, id, doc.number, `recurring: ${r.name} · ${doc.party_name || 'Walk-in'}`, new Date().toISOString());
          created++;
        });
      } catch (e) {
        // do not keep failing every run: pause the schedule and show the reason on the Recurring page
        await db.prepare('UPDATE recurring SET active=0, last_error=? WHERE id=?').run(String(e.message || e).slice(0, 300), r.id);
        break;
      }
      next = following;
    }
    if (r.end_date && next > r.end_date) await db.prepare('UPDATE recurring SET active=0 WHERE id=? AND next_date>?').run(r.id, r.end_date);
  }
  return created;
}
