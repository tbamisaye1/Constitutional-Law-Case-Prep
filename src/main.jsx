import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import './styles/global.css'
import './styles/facts-library.css'
import './styles/layout.css'
import './styles/authorities.css'

// iPad / flight: after one online visit, the service worker keeps the app shell
// available with no network. autoUpdate picks up new deploys on the next Wi-Fi load.
registerSW({ immediate: true })

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
)
