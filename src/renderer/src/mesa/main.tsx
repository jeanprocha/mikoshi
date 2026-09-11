import '../assets/main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import Mesa from './Mesa'
import { iniciarZeladorUserTiming } from '../observabilidade/zeladorUserTiming'

// G.14 §7 (docs/G14-REVISAO-DO-FRONTEND.md §7) — mesmo zelador da ilha
// (`main.tsx`), a mesa é o segundo hospedeiro que sofre do mesmo vazamento
// de User Timing do react-dom de dev.
iniciarZeladorUserTiming()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Mesa />
  </StrictMode>
)
