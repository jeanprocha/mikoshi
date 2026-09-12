import { useState } from 'react'
import type { ItemDoBacklog, ResumoAtividade } from '../../../../shared/types'

type Atividade = NonNullable<ResumoAtividade>

/**
 * G.18 §1.2 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.2) — o contrato do
 * doc, aqui de casa: a dock lateral mostra ou uma atividade VIVA (a fonte 1,
 * selecionada no card FASES) ou uma do BACKLOG (a fonte 2, escolhida no
 * seletor). `null` é "sem atividade" — o estado de nascença.
 */
export type ContextoDaDock =
  | { origem: 'viva'; apelido: string; slug: string; titulo: string }
  | {
      origem: 'backlog'
      apelido: string
      slug: string
      titulo: string
      estado: string
      concluidaEm: string | null
    }
  | null

export type EstadoContextoDaDock = {
  contexto: ContextoDaDock
  /** Fonte 1 — o card FASES: selecionar uma linha. */
  selecionarViva: (resumo: Atividade) => void
  /** Fonte 2 — o seletor de backlog: escolher uma linha. */
  selecionarDoBacklog: (item: ItemDoBacklog) => void
  /** A chave `×` do cabeçalho, ou desmarcar a linha viva no card. */
  limpar: () => void
}

/**
 * G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.2) — o contexto da dock
 * lateral de atividade: qual atividade (viva ou do backlog) a LINHA DO
 * TEMPO e DOCUMENTOS estão mostrando agora. Recebe `atividades` (a lista
 * viva de `useAtividades`, já mantida por `Ilha.tsx`) só para o último
 * parágrafo do §1.2: se o contexto é `viva` e a atividade selecionada saiu
 * da lista (concluiu, cancelou), a dock NÃO perde o contexto — ele vira
 * `backlog` sozinho, com o MESMO slug/título, até o backlog de verdade
 * (ainda não pedido nesse instante) dizer o estado/data certos.
 *
 * Derivado no próprio render, não num efeito com `setState` — mesmo
 * raciocínio de `selecionada` em `Ilha.tsx` antes desta rodada: o valor já
 * pode ser calculado a partir do que chegou neste render.
 */
export function useContextoDaDock(atividades: Atividade[]): EstadoContextoDaDock {
  const [contexto, setContexto] = useState<ContextoDaDock>(null)

  function selecionarViva(resumo: Atividade): void {
    // Sem `slug` não há pasta — nada para a LINHA DO TEMPO/DOCUMENTOS
    // mostrarem ainda (achado raríssimo: a pasta nasce junto com a atividade
    // entrando na lista de "vivas", G.13 §9). Melhor não trocar o contexto
    // do que trocar para um que não carrega o que a dock precisa.
    if (!resumo.slug) return
    setContexto({
      origem: 'viva',
      apelido: resumo.projeto,
      slug: resumo.slug,
      titulo: resumo.titulo
    })
  }

  function selecionarDoBacklog(item: ItemDoBacklog): void {
    setContexto({
      origem: 'backlog',
      apelido: item.apelido,
      slug: item.slug,
      titulo: item.titulo,
      estado: item.estado,
      concluidaEm: item.concluidaEm
    })
  }

  function limpar(): void {
    setContexto(null)
  }

  const contextoDerivado: ContextoDaDock =
    contexto?.origem === 'viva' &&
    !atividades.some((a) => a.projeto === contexto.apelido && a.slug === contexto.slug)
      ? {
          origem: 'backlog',
          apelido: contexto.apelido,
          slug: contexto.slug,
          titulo: contexto.titulo,
          estado: 'concluida',
          concluidaEm: null
        }
      : contexto

  return { contexto: contextoDerivado, selecionarViva, selecionarDoBacklog, limpar }
}
