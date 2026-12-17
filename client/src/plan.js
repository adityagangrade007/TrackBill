import { useAuth } from './auth'

export const PLAN_NAME = { free: 'Free', business: 'Business', pro: 'Pro' }
export const FEATURE_LABEL = {
  purchases: 'Purchase orders, bills and debit notes', inventory: 'Stock report', gst_reports: 'GST reports and GSTR-1 / GSTR-3B',
  accounting: 'Accounting books', recurring: 'Recurring invoices', scan: 'Scan a bill', einvoice: 'E-invoice and e-way bill',
  export: 'Data export and backup', activity: 'Activity log',
}

// What the logged-in business's plan allows. While the plan is still loading everything counts as allowed (the server enforces it anyway).
export function usePlan() {
  const { me } = useAuth()
  const plan = me?.plan
  return {
    plan,
    has: (f) => !plan || plan.features?.[f]?.ok !== false,
    need: (f) => PLAN_NAME[plan?.features?.[f]?.need] || 'Business',
  }
}
