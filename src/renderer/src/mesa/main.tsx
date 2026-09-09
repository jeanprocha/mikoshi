import '../assets/main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import Mesa from './Mesa'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Mesa />
  </StrictMode>
)
