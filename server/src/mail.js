// Sends email through Brevo's HTTP API (free plan: 300 emails a day). No extra dependency.
// BREVO_API_KEY = API key (Brevo > SMTP & API > API keys); MAIL_FROM = a sender address verified in Brevo.
export const mailEnabled = () => !!(process.env.BREVO_API_KEY && process.env.MAIL_FROM);
export const outbox = []; // last few messages, for tests only

export async function sendMail({ to, subject, html, text }) {
  if (process.env.NODE_ENV === 'test') { outbox.push({ to, subject, text }); if (outbox.length > 20) outbox.shift(); return; }
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: { name: 'TrackBill', email: process.env.MAIL_FROM }, to: [{ email: to }], subject, htmlContent: html, textContent: text }),
  });
  if (!r.ok) throw new Error(`Email service said ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

export const resetEmail = (name, link) => ({
  subject: 'Reset your TrackBill password',
  text: `Hi ${name},\n\nUse this link to choose a new password (valid for 1 hour):\n${link}\n\nIf you did not ask for this, you can ignore this email; your password stays the same.\n\nTrackBill`,
  html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#111827"><h2 style="margin:0 0 12px">Reset your password</h2><p>Hi ${String(name).replace(/[<>&]/g, '')},</p><p>Click the button to choose a new password. The link works for 1 hour.</p><p><a href="${link}" style="display:inline-block;background:#4f46e5;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">Choose a new password</a></p><p style="color:#6b7280;font-size:13px">If you did not ask for this, ignore this email; your password stays the same.</p></div>`,
});
