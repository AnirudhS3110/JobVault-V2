import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import { AppProviders } from '@/app/providers'
import { router } from '@/app/router'
import { captureInstallPrompt } from '@/features/install/install-prompt'
import { applyTheme, readStoredTheme } from '@/lib/theme'
import '@/index.css'

// Applied before the first render so a saved dark theme does not flash light (ThemeProvider keeps it in step afterwards).
applyTheme(readStoredTheme())
// Chrome can offer installing before Profile's code loads, so the event is caught at startup.
captureInstallPrompt()

const container = document.getElementById('root')
if (!container) throw new Error('Missing #root element in index.html')

createRoot(container).render(
  <StrictMode>
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>
  </StrictMode>,
)
