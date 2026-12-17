// Subscription plans: what each plan includes, and which API calls need which plan.
export const PLAN_ORDER = ['free', 'business', 'pro'];
export const PLANS = {
  free: { name: 'Free', docsPerMonth: 20, users: 1 },
  business: { name: 'Business', docsPerMonth: null, users: 2 },
  pro: { name: 'Pro', docsPerMonth: null, users: 5 },
};
// feature -> lowest plan that has it
export const FEATURES = {
  purchases: { need: 'business', label: 'Purchase orders, bills and debit notes', plural: true },
  inventory: { need: 'business', label: 'The stock report' },
  gst_reports: { need: 'business', label: 'GST reports and GSTR-1 / GSTR-3B', plural: true },
  accounting: { need: 'business', label: 'Accounting books', plural: true },
  recurring: { need: 'business', label: 'Recurring invoices', plural: true },
  scan: { need: 'business', label: 'Scan a bill' },
  einvoice: { need: 'pro', label: 'E-invoice and e-way bill' },
  export: { need: 'pro', label: 'Data export and backup' },
  activity: { need: 'pro', label: 'The activity log' },
};
export const PURCHASE_DOCS = ['purchase_order', 'purchase_bill', 'debit_note'];

// The plan that applies right now: a plan with an end date that has passed falls back to Free.
export function effectivePlan(owner, today) {
  const p = PLANS[owner?.plan] ? owner.plan : 'free';
  return p !== 'free' && owner.plan_until && owner.plan_until < today ? 'free' : p;
}
export const hasFeature = (plan, feature) => PLAN_ORDER.indexOf(plan) >= PLAN_ORDER.indexOf(FEATURES[feature].need);

// Which feature a request needs (if any). getDocType looks up a stored document's type for /documents/:id/... calls.
export async function featureFor({ method, path, query, body }, getDocType) {
  if (path.startsWith('/accounting')) return 'accounting';
  if (/^\/reports\/(gst|gstr1|gstr3b)$/.test(path)) return 'gst_reports';
  if (path === '/reports/stock') return 'inventory';
  if (/^\/reports\/(sales|outstanding)$/.test(path) && query?.side === 'purchase') return 'purchases';
  if (path.startsWith('/recurring')) return 'recurring';
  if (path.startsWith('/scan') && path !== '/scan/status') return 'scan';
  if (/^\/documents\/\d+\/(einvoice|eway)$/.test(path)) return 'einvoice';
  if (path.startsWith('/export')) return 'export';
  if (path === '/activity' || path.startsWith('/activity/')) return 'activity';
  let m;
  if (path === '/documents') return PURCHASE_DOCS.includes(method === 'GET' ? query?.type : body?.type) ? 'purchases' : null;
  if ((m = path.match(/^\/import\/documents\/(\w+)$/))) return PURCHASE_DOCS.includes(m[1]) ? 'purchases' : null;
  if ((m = path.match(/^\/documents\/(\d+)/))) return PURCHASE_DOCS.includes(await getDocType(m[1])) ? 'purchases' : null;
  return null;
}
