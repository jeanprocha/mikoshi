import { useContext } from 'react'
import { TransporteContext } from './contexto'
import type { Transporte } from './tipo'

/** Lança se chamado fora de um `TransporteProvider` — falha no primeiro render, não em produção. */
export function useTransporte(): Transporte {
  const transporte = useContext(TransporteContext)
  if (!transporte) {
    throw new Error('useTransporte: nenhum TransporteProvider acima na árvore de componentes')
  }
  return transporte
}
