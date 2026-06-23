import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// The autoUpdate service worker calls skipWaiting + clientsClaim, so a new
// build takes control of open tabs immediately. Reload once when that happens
// so the page swaps to the fresh shell without a manual refresh. The guard
// prevents the controllerchange event from triggering a reload loop.
if ('serviceWorker' in navigator) {
  let reloading = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return
    reloading = true
    window.location.reload()
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
