import { useContext } from 'react'
import { ContextoAbrirDocumento, type AbrirDocumento } from './contextoDocumentos'

/** Lança se chamado fora de um provedor — falha no primeiro render, não em produção (mesmo padrão de `useTransporte`). Só a Ilha provê (`Ilha.tsx`); a mesa nunca monta os componentes que chamam este hook. */
export function useAbrirDocumento(): AbrirDocumento {
  const abrir = useContext(ContextoAbrirDocumento)
  if (!abrir) {
    throw new Error('useAbrirDocumento: nenhum ContextoAbrirDocumento acima na árvore de componentes')
  }
  return abrir
}
