import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Panel } from './panel'
import './panel.css'

const container = document.getElementById('root')
if (!container) throw new Error('Missing #root element in panel.html')

createRoot(container).render(
  <StrictMode>
    <Panel />
  </StrictMode>,
)
