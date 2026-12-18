// Sends email through Brevo's HTTP API (free plan: 300 emails a day). No extra dependency.
// BREVO_API_KEY = API key (Brevo > SMTP & API > API keys); MAIL_FROM = a sender address verified in Brevo.
export const mailEnabled = () => !!(process.env.BREVO_API_KEY && process.env.MAIL_FROM);
export const outbox = []; // last few messages, for tests only

export async function sendMail({ to, subject, html, text, fromName = 'TrackBill', replyTo }) {
  if (process.env.NODE_ENV === 'test') { outbox.push({ to, subject, text, fromName, replyTo }); if (outbox.length > 20) outbox.shift(); return; }
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: { name: String(fromName).slice(0, 70), email: process.env.MAIL_FROM }, ...(replyTo ? { replyTo: { email: replyTo } } : {}), to: [{ email: to }], subject, htmlContent: html, textContent: text }),
  });
  if (!r.ok) throw new Error(`Email service said ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

export const resetEmail = (name, link) => ({
  subject: 'Reset your TrackBill password',
  text: `Hi ${name},\n\nUse this link to choose a new password (valid for 1 hour):\n${link}\n\nIf you did not ask for this, you can ignore this email; your password stays the same.\n\nTrackBill`,
  html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#111827"><h2 style="margin:0 0 12px">Reset your password</h2><p>Hi ${String(name).replace(/[<>&]/g, '')},</p><p>Click the button to choose a new password. The link works for 1 hour.</p><p><a href="${link}" style="display:inline-block;background:#4f46e5;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">Choose a new password</a></p><p style="color:#6b7280;font-size:13px">If you did not ask for this, ignore this email; your password stays the same.</p></div>`,
});

export const appUrl = () => (process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');

export const planEmail = (name, planName, until, daysLeft) => {
  const link = `${appUrl()}/app/settings?tab=plan`;
  const when = daysLeft < 0 ? `ended on ${until}` : daysLeft === 0 ? 'ends today' : `ends on ${until} (${daysLeft} day${daysLeft === 1 ? '' : 's'} left)`;
  const effect = daysLeft < 0 ? 'Your account is now on the Free plan, so paid features and higher limits are locked. Your data is safe.' : 'After that your account moves to the Free plan: paid features and higher limits get locked. Your data stays safe.';
  const clean = String(name).replace(/[<>&]/g, '');
  return {
    subject: daysLeft < 0 ? `Your TrackBill ${planName} plan has ended` : `Your TrackBill ${planName} plan ${daysLeft === 0 ? 'ends today' : `ends in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`}`,
    text: `Hi ${name},\n\nYour ${planName} plan ${when}.\n${effect}\n\nRenew here: ${link}\n\nTrackBill`,
    html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#111827"><h2 style="margin:0 0 12px">Your ${planName} plan ${daysLeft < 0 ? 'has ended' : 'is ending soon'}</h2><p>Hi ${clean},</p><p>Your ${planName} plan ${when}.</p><p>${effect}</p><p><a href="${link}" style="display:inline-block;background:#4f46e5;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">Renew plan</a></p></div>`,
  };
};

const esc = (x) => String(x ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
export const documentEmail = ({ company, title, number, party, total, balance, date, note, link }) => ({
  subject: `${title} ${number} from ${company}`,
  text: `Hello${party ? ' ' + party : ''},\n\n${note ? note + '\n\n' : ''}Here is your ${title.toLowerCase()} ${number} from ${company} dated ${date} for ${total}.${balance ? ` Balance due: ${balance}.` : ''}\n\nView or print it: ${link}\n\n${company}`,
  html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#111827"><h2 style="margin:0 0 4px">${esc(title)} ${esc(number)}</h2><p style="margin:0 0 16px;color:#6b7280">from ${esc(company)} · ${esc(date)}</p><p>Hello${party ? ' ' + esc(party) : ''},</p>${note ? `<p style="white-space:pre-line">${esc(note)}</p>` : ''}<table style="margin:16px 0;border-collapse:collapse"><tr><td style="padding:4px 16px 4px 0;color:#6b7280">Total</td><td><b>${esc(total)}</b></td></tr>${balance ? `<tr><td style="padding:4px 16px 4px 0;color:#6b7280">Balance due</td><td><b>${esc(balance)}</b></td></tr>` : ''}</table><p><a href="${esc(link)}" style="display:inline-block;background:#4f46e5;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">View ${esc(title.toLowerCase())}</a></p><p style="color:#6b7280;font-size:12px">Sent with TrackBill on behalf of ${esc(company)}. Reply to this email to reach them.</p></div>`,
});
