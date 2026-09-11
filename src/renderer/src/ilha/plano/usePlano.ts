import { useContext } from 'react'
import { ContextoPlano } from './contextoPlano'
import type { EstadoGatesDoPlano } from './useGatesDoPlano'

/**
 * Lê os gates do plano abertos (G.13 §9) — lança se chamado fora de um
 * provedor, falha no primeiro render, não em produção (mesmo padrão de
 * `useAbrirDocumento`/`useTransporte`). Só a Ilha provê (`Ilha.tsx`); a mesa
 * também — decidir o plano vale por ela (G.13 §9, "Decisões tomadas sem o
 * Jean").
 */
export function usePlano(): EstadoGatesDoPlano {
  const estado = useContext(ContextoPlano)
  if (!estado) {
    throw new Error('usePlano: nenhum ContextoPlano acima na árvore de componentes')
  }
  return estado
}
