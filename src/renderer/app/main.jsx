import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/600.css'
import '@fontsource/ibm-plex-sans-arabic/400.css'
import '@fontsource/ibm-plex-sans-arabic/600.css'
import '@fontsource/ibm-plex-mono/400.css'
import './theme.css'
import '../ui/ui.css'
import { ToastProvider, TooltipLayer } from '../ui/index.js'
import { ConnectionProvider } from './connection.jsx'
import { NavigationProvider } from './navigation.jsx'
import { ServersProvider } from './servers.jsx'
import { Shell } from './Shell.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ToastProvider>
      <ServersProvider>
        <ConnectionProvider>
          <NavigationProvider>
            <Shell />
          </NavigationProvider>
        </ConnectionProvider>
      </ServersProvider>
      <TooltipLayer />
    </ToastProvider>
  </StrictMode>,
)
