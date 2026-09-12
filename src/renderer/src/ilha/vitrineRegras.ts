import type { ResumoAtividade } from '../../../shared/types'

/**
 * G.20 §1 (docs/G20-AJUSTES-DE-INTERFACE.md §1): os dois rótulos-padrão de
 * `useStatusLinha` — o resto (`falando`, `ouvindo você`, `fazendo algo`,
 * `trabalhando`, `finalizou`, `esperando você`, `algo deu errado`) É
 * novidade e nunca cai em "sem novidades", mesmo sem ferramenta/pendência/
 * atividade/cabine (ex.: "finalizou" sozinho ainda é algo que aconteceu).
 */
const ROTULOS_PADRAO = new Set(['ouvindo', 'ociosa'])

export type ParametrosSemNovidades = {
  /** O mesmo rótulo de `useStatusLinha` (o `title` do fio). */
  rotulo: string
  /** `vitrine.ferramenta` — uma ferramenta em uso agora. */
  ferramenta: string | null
  /** `vitrine.pendencias.length > 0 || vitrine.lembrete != null`, já calculado por quem chama. */
  temPendencia: boolean
  /** `vitrine.atividade` — null quando não há atividade viva selecionada. */
  atividade: ResumoAtividade
  /** O quadro da cabine (`useCabineMiniatura`) — null quando não há quadro. */
  cabine: unknown
}

/**
 * "Sem novidades" (docs/G20-AJUSTES-DE-INTERFACE.md §1, pedido do Jean:
 * "dá para reduzir em uma linha 'sem novidades' e o botão"): função pura,
 * pequena, testável sem montar a vitrine inteira — puro `boolean` a partir
 * dos mesmos campos que `Vitrine.tsx` já lê de `useVitrine`/`useStatusLinha`/
 * `useCabineMiniatura`, nenhum estado próprio.
 */
export function semNovidades(p: ParametrosSemNovidades): boolean {
  return (
    ROTULOS_PADRAO.has(p.rotulo) &&
    !p.ferramenta &&
    !p.temPendencia &&
    p.atividade == null &&
    p.cabine == null
  )
}
