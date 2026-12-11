import { fmtDate, inr } from './util.js'

// 10-digit Indian mobiles get the 91 prefix; anything longer is assumed to already include a country code.
export const waLink = (phone, text) => {
  const digits = String(phone || '').replace(/\D/g, '').replace(/^0+/, '')
  // With no number, WhatsApp lets the user pick the contact; wa.me/?text= alone errors out on desktop.
  const param = digits ? `phone=${digits.length === 10 ? '91' + digits : digits}&` : ''
  return `https://api.whatsapp.com/send?${param}text=${encodeURIComponent(text)}`
}

const overdue = (d, today = new Date().toISOString().slice(0, 10)) => !!d.due_date && d.due_date < today

// A polite payment reminder for one invoice (link optional).
export function invoiceReminder(d, company, link) {
  const bal = d.total - d.paid
  return `Hello${d.party_name ? ' ' + d.party_name : ''}, a gentle reminder that ${d.number} dated ${fmtDate(d.date)} has ${inr(bal)} pending${d.due_date ? `, ${overdue(d) ? 'which was due on' : 'due on'} ${fmtDate(d.due_date)}` : ''}.`
    + `${link ? ` View and pay: ${link}` : ''} Please ignore this if you have already paid. Thank you, ${company}.`
}

// One message covering everything a customer still owes.
export function balanceReminder(party, unpaid, balance, company) {
  const list = unpaid.slice(0, 5).map((x) => `• ${x.number}: ${inr(x.total - x.paid)}${overdue(x) ? ' (overdue)' : ''}`).join('\n')
  const more = unpaid.length > 5 ? `\n…and ${unpaid.length - 5} more` : ''
  return `Hello ${party.name}, a gentle reminder that ${inr(balance)} is pending with ${company}:\n${list}${more}\nPlease ignore this if you have already paid. Thank you, ${company}.`
}
