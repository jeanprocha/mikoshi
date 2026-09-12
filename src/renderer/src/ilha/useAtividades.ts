import { useEffect, useState } from 'react'
import type { ResumoAtividade } from '../../../shared/types'
import { useTransporte } from '../transporte/useTransporte'

/** G.17 §I (docs/G17-DECISOES-NA-CONVERSA.md §I): a lista, mais quantas `registrada` cada projeto tem — inclusive um projeto que não está nem na lista (sem atividade em andamento nenhuma, só achados esperando a vez). */
export type AtividadesEMapeadas = {
  lista: NonNullable<ResumoAtividade>[]
  mapeadas: Record<string, number>
}

const VAZIO: AtividadesEMapeadas = { lista: [], mapeadas: {} }

/**
 * A lista de atividades vivas, uma por projeto (G.13 §6,
 * docs/G13-PALCO-NO-USO-REAL.md §6) — ao contrário de `useVitrine.atividade`
 * (só a última anunciada, de qualquer projeto), esta é a lista INTEIRA de
 * quem está em andamento agora: SPEC sendo escrita, esperando o ok do plano,
 * ou rodando fases. É o que alimenta o card das atividades (`CardAtividades`
 * em `Ilha.tsx`).
 *
 * Assinante próprio de `onEvent`, no mesmo padrão de `useVitrine`/
 * `useTrabalho`; pede a lista ao montar — sem isso o card ficaria vazio até
 * a próxima transição de estado (o evento `atividades` só chega sozinho
 * depois de mudar, nunca no boot do painel — mesmo motivo de
 * `pedirAtividadeAtiva` em `Ilha.tsx`).
 */
export function useAtividades(): AtividadesEMapeadas {
  const transporte = useTransporte()
  const [estado, setEstado] = useState<AtividadesEMapeadas>(VAZIO)

  // Assina ANTES de pedir — os dois são `useEffect`s separados, e React os
  // roda na ordem em que foram declarados. Invertido, `pedirAtividades()`
  // dispara e o dublê (síncrono) responde antes de existir um ouvinte para
  // ouvir: o evento se perde e a lista nunca chega (achado na captura
  // headless, G.13 §6).
  useEffect(() => {
    return transporte.onEvent((evt) => {
      if (evt.kind === 'atividades') setEstado({ lista: evt.lista, mapeadas: evt.mapeadas ?? {} })
    })
  }, [transporte])

  useEffect(() => {
    transporte.pedirAtividades()
  }, [transporte])

  return estado
}
