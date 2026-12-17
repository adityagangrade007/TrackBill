import { Link } from 'react-router-dom'
import Icon from './Icon'
import { usePlan, FEATURE_LABEL } from '../plan.js'

// Shown in place of a page (or a section of one) that the current plan does not include.
export function Upgrade({ feature, compact }) {
  const { need } = usePlan()
  const label = FEATURE_LABEL[feature] || 'This feature'
  return (
    <div className={'card upgrade' + (compact ? ' compact' : '')}>
      <span className="lockring"><Icon name="lock" size={22} /></span>
      <h2>{label} {/s$/.test(label) && !/^(Stock|Activity)/.test(label) ? 'are' : 'is'} on the {need(feature)} plan</h2>
      <p className="muted">Your current plan does not include this. Upgrade to {need(feature)} to unlock it.</p>
      <Link to="/app/settings?tab=plan" className="btn primary">See plans</Link>
    </div>
  )
}

export function Gate({ feature, children }) {
  const { has } = usePlan()
  return has(feature) ? children : <Upgrade feature={feature} />
}
