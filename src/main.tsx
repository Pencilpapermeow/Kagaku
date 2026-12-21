import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/plus-jakarta-sans'
import '@fontsource-variable/jetbrains-mono'
import 'katex/dist/katex.min.css'
import './styles/tokens.css'
import './styles/app.css'
import { App } from './App'
import { getSetting, setSetting } from './db/settings'
import { peek } from './db/live'

async function boot() {
  // Apply the theme before first paint of the app to avoid a flash. The last known one is
  // there at once; only the very first start waits for the database.
  const last = peek<{ theme?: 'light' | 'dark' }>('settings')?.theme
  document.documentElement.dataset.theme = last ?? (await getSetting('theme').catch(() => 'light' as const))
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

void boot()
void getSetting('installedAt')
  .then((at) => (at ? undefined : setSetting('installedAt', Date.now())))
  .catch(() => {})
