import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import './styles/base.css'
import './styles/components.css'
import './styles/forms.css'
import './styles/today.css'
import './styles/log.css'
import './styles/backup.css'
import App from './App'
import { DataProvider } from './lib/store'
import { ToastProvider } from './components/Toast'
import { Icon } from './components/Icon'
import { registerServiceWorker } from './lib/platform'
import { applyTheme } from './lib/theme'

applyTheme()
// Story 9: offline support (public/sw.js). Only in the built app, not the dev preview.
registerServiceWorker()

const Loading = (
  <main className="screen" aria-busy="true" aria-label="Loading">
    <div className="skeleton skeleton-title" />
    <div className="skeleton skeleton-card" />
    <div className="skeleton skeleton-card" />
  </main>
)

const Failed = (retry: () => void) => (
  <main className="screen">
    <section className="card empty" role="alert" style={{ marginTop: 'var(--space-5)' }}>
      <span className="empty-icon">
        <Icon name="alert" size={28} />
      </span>
      <h1 className="card-title">Couldn't open your food log</h1>
      <p className="muted">Your saved data couldn't be read. Close the app and try again.</p>
      <button type="button" className="btn btn-primary" onClick={retry}>
        Try again
      </button>
    </section>
  </main>
)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <DataProvider loading={Loading} failed={Failed}>
        <App />
      </DataProvider>
    </ToastProvider>
  </StrictMode>,
)
