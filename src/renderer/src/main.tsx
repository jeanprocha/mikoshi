import './assets/main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import Ilha from './ilha/Ilha'
import { TransporteProvider } from './transporte/TransporteProvider'
import { transporteIpc } from './transporte/transporteIpc'

// A ilha é sempre Electron (docs/G9-CABINE.md §4 9.5) — o transporte é
// sempre o IPC. É a mesa (mesa.tsx) que injeta o WebSocket no lugar.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TransporteProvider transporte={transporteIpc}>
      <Ilha />
    </TransporteProvider>
  </StrictMode>
)
