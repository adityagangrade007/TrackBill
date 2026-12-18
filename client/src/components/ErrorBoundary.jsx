import { Component } from 'react'
import { reportError } from '../report'

// Catches a crash in one screen so the rest of the app (sidebar, navigation) keeps working.
export default class ErrorBoundary extends Component {
  state = { error: null }
  static getDerivedStateFromError(error) { return { error } }
  componentDidCatch(error) { console.error(error); reportError(error, 'render') }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="empty" role="alert">
        <b>Something went wrong on this page</b>
        <p style={{ margin: '6px 0 16px' }}>The rest of the app is still working. Try again, or go back to the dashboard.</p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <button className="btn" onClick={() => this.setState({ error: null })}>Try again</button>
          <a className="btn primary" href="/app">Go to dashboard</a>
        </div>
      </div>
    )
  }
}
