import { useEffect, useState } from 'react'
import type { ResumoAtividade } from '../../../shared/types'
import { useTransporte } from '../transporte/useTransporte'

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
export function useAtividades(): NonNullable<ResumoAtividade>[] {
  const transporte = useTransporte()
  const [lista, setLista] = useState<NonNullable<ResumoAtividade>[]>([])

  // Assina ANTES de pedir — os dois são `useEffect`s separados, e React os
  // roda na ordem em que foram declarados. Invertido, `pedirAtividades()`
  // dispara e o dublê (síncrono) responde antes de existir um ouvinte para
  // ouvir: o evento se perde e a lista nunca chega (achado na captura
  // headless, G.13 §6).
  useEffect(() => {
    return transporte.onEvent((evt) => {
      if (evt.kind === 'atividades') setLista(evt.lista)
    })
  }, [transporte])

  useEffect(() => {
    transporte.pedirAtividades()
  }, [transporte])

  return lista
}
