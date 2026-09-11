import './assets/main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import Ilha from './ilha/Ilha'
import { TransporteProvider } from './transporte/TransporteProvider'
import { transporteIpc } from './transporte/transporteIpc'
import { iniciarZeladorUserTiming } from './observabilidade/zeladorUserTiming'

// G.14 §7 (docs/G14-REVISAO-DO-FRONTEND.md §7) — o incidente de 2026-09-11
// (renderer a 12,8 GB por User Timing sem teto do react-dom de dev): chamado
// aqui, fora da árvore React, antes de existir qualquer componente montado.
iniciarZeladorUserTiming()

// A ilha é sempre Electron (docs/G9-CABINE.md §4 9.5) — o transporte é
// sempre o IPC. É a mesa (mesa.tsx) que injeta o WebSocket no lugar.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TransporteProvider transporte={transporteIpc}>
      <Ilha />
    </TransporteProvider>
  </StrictMode>
)
