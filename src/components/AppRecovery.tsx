import { Component, type ReactNode } from 'react'
import { readLanguage, t } from '../lib/i18n.ts'

// A failed lazy chunk or rendering error must not leave a blank application.
// Reload the current URL; persistent saved places are untouched.
export default class AppRecovery extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    const language = (() => {
      try { return readLanguage(window.localStorage, new URL(window.location.href).searchParams.get('lang')) } catch { return 'zh' as const }
    })()
    return <main className="app-recovery" role="alert">
      <h1>{t(language, 'loadingFailedTitle')}</h1>
      <p>{t(language, 'loadingFailedBody')}</p>
      <button className="primary-button" onClick={() => window.location.reload()}>{t(language, 'reloadPage')}</button>
    </main>
  }
}
