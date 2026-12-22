import { Component } from 'react'
import { ErrorState } from '../ui/index.js'

/** Keeps a crash in one screen from blanking the whole window. */
export class ScreenBoundary extends Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <ErrorState
        message={this.state.error.message}
        onRetry={() => this.setState({ error: null })}
      />
    )
  }
}
