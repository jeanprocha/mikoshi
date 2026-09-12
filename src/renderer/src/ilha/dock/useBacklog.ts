import { useEffect, useState } from 'react'
import type { ItemDoBacklog } from '../../../../shared/types'
import { useTransporte } from '../../transporte/useTransporte'

export type EstadoBacklog = {
  itens: ItemDoBacklog[]
  erro: string | null
  carregando: boolean
  /** Chamado quando o seletor abre — `pedirBacklog()` (o main tem um cache de 60s, G.18 §1.4). */
  pedir: () => void
}

/**
 * G.18 §1.4 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.4) — assina o evento
 * `backlog` (resposta a `pedirBacklog()`, uma ida SSH só, cache de 60s no
 * main) para o seletor da dock lateral.
 *
 * O assinante entra ANTES de qualquer `pedir()` ser chamado — mesmo cuidado
 * de `useLinhaDoTempo.ts`/`useAtividades.ts`: o dublê da captura headless
 * pode responder SÍNCRONO, e um `pedir()` disparado antes de existir
 * ouvinte perderia o primeiro evento. Como este hook nunca chama
 * `transporte.pedirBacklog()` sozinho (só quando `pedir()` é invocado por
 * quem monta o seletor, depois do mount), a ordem dos efeitos garante isso
 * sem esforço extra: o efeito de assinatura, abaixo, já rodou antes de
 * qualquer clique chegar.
 */
export function useBacklog(): EstadoBacklog {
  const transporte = useTransporte()
  const [itens, setItens] = useState<ItemDoBacklog[]>([])
  const [erro, setErro] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(false)

  useEffect(() => {
    return transporte.onEvent((evt) => {
      if (evt.kind !== 'backlog') return
      setItens(evt.itens)
      setErro(evt.erro ?? null)
      setCarregando(false)
    })
  }, [transporte])

  function pedir(): void {
    setCarregando(true)
    setErro(null)
    transporte.pedirBacklog()
  }

  return { itens, erro, carregando, pedir }
}
