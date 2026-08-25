import './assets/main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import Ilha from './ilha/Ilha'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Ilha />
  </StrictMode>
)
