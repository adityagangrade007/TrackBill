// Plan payments through Razorpay (Orders API + Checkout). Keys come from RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET.
import crypto from 'node:crypto';

export const PRICES = { business: 2999, pro: 5999 }; // rupees for one year
export const billingEnabled = () => !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);

export async function createOrder({ plan, receipt, notes }) {
  const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64');
  const r = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Basic ${auth}` },
    body: JSON.stringify({ amount: PRICES[plan] * 100, currency: 'INR', receipt, notes }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error?.description || 'Could not start the payment'), { status: 502 });
  return j;
}

const hmac = (secret, text) => crypto.createHmac('sha256', secret).update(text).digest('hex');
const same = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || '')); return x.length === y.length && crypto.timingSafeEqual(x, y); };
// What the browser sends back after paying: signature = HMAC_SHA256(order_id + "|" + payment_id, key secret)
export const verifyPayment = (orderId, paymentId, signature) => same(hmac(process.env.RAZORPAY_KEY_SECRET || '', `${orderId}|${paymentId}`), signature);
// Webhook: signature = HMAC_SHA256(raw body, webhook secret)
export const verifyWebhook = (raw, signature) => !!process.env.RAZORPAY_WEBHOOK_SECRET && same(hmac(process.env.RAZORPAY_WEBHOOK_SECRET, raw), signature);

// One year after `from` (YYYY-MM-DD); 29 Feb rolls to 28 Feb.
export function addYear(from) {
  const [y, m, d] = from.split('-').map(Number);
  const dt = new Date(Date.UTC(y + 1, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) dt.setUTCDate(0);
  return dt.toISOString().slice(0, 10);
}
