import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Popup } from './popup'
import './popup.css'

const container = document.getElementById('root')
if (!container) throw new Error('Missing #root element in popup.html')

createRoot(container).render(
  <StrictMode>
    <Popup />
  </StrictMode>,
)
