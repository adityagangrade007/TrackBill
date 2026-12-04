import { useState } from 'react'
import Icon from './Icon'

// Password field with a show/hide (eye) button. Accepts the usual input props.
export default function PasswordInput({ autoComplete = 'current-password', ...props }) {
  const [shown, setShown] = useState(false)
  return (
    <div className="pwd">
      <input {...props} type={shown ? 'text' : 'password'} autoComplete={autoComplete} />
      <button type="button" className="pwd-toggle" onClick={() => setShown(!shown)} aria-label={shown ? 'Hide password' : 'Show password'} aria-pressed={shown} title={shown ? 'Hide password' : 'Show password'}>
        <Icon name={shown ? 'eyeoff' : 'eye'} size={18} />
      </button>
    </div>
  )
}
