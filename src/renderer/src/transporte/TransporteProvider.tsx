import type { ReactNode } from 'react'
import { TransporteContext } from './contexto'
import type { Transporte } from './tipo'

type Props = {
  transporte: Transporte
  children: ReactNode
}

/**
 * Injeta o transporte (IPC na Ilha, WebSocket na mesa) para toda a árvore
 * abaixo — é o que deixa `App.tsx`, `Vitrine.tsx`, `useVitrine`,
 * `useStatusLinha` e `useTrabalho` estado puro (docs/G9-CABINE.md §4 9.5):
 * eles chamam `useTransporte()` (ver `useTransporte.ts`) sem saber, nem
 * precisar saber, qual das duas implementações está por baixo.
 */
export function TransporteProvider({ transporte, children }: Props): React.JSX.Element {
  return <TransporteContext.Provider value={transporte}>{children}</TransporteContext.Provider>
}
