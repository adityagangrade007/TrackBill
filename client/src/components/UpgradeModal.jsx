import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Modal from './Modal'
import Icon from './Icon'
import { PLAN_NAME } from '../plan.js'

const PERKS = {
  business: ['Unlimited documents', 'Purchases, inventory and accounting books', 'GST reports and GSTR-1 / 3B', 'Recurring invoices and bill scan', 'Up to 2 users'],
  pro: ['Everything in Business', 'E-invoice and e-way bill', 'Up to 5 users', 'Data export and backup', 'Activity log'],
}
const PRICE = { business: '₹2,999', pro: '₹5,999' }
const TITLE = { docs: 'You have reached this month’s limit', users: 'Your team is at its limit' }

// Opens whenever the server says "your plan does not include this" (see api.js), so every locked action gets the same professional prompt.
export default function UpgradeModal() {
  const [info, setInfo] = useState(null)
  const nav = useNavigate()
  useEffect(() => {
    const h = (e) => setInfo(e.detail)
    window.addEventListener('tb:upgrade', h)
    return () => window.removeEventListener('tb:upgrade', h)
  }, [])
  if (!info) return null
  const need = PERKS[info.need] ? info.need : 'business'
  const go = () => { setInfo(null); nav('/app/settings?tab=plan') }
  return (
    <Modal title="" onClose={() => setInfo(null)}>
      <div className="upmodal">
        <span className="lockring"><Icon name="lock" size={22} /></span>
        <h2>{TITLE[info.feature] || `Upgrade to ${PLAN_NAME[need]} to continue`}</h2>
        <p className="muted">{info.error}</p>
        <div className="upperks">
          <div className="small muted">{PLAN_NAME[need]} plan · {PRICE[need]} / year</div>
          <ul>{PERKS[need].map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
        <div className="row" style={{ justifyContent: 'center' }}>
          <button className="btn" onClick={() => setInfo(null)}>Not now</button>
          <button className="btn primary" onClick={go}>See plans</button>
        </div>
      </div>
    </Modal>
  )
}
