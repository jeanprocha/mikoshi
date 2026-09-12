import { useEffect, useState } from 'react'
import type { PerguntaAberta } from '../../../../shared/types'
import { useTransporte } from '../../transporte/useTransporte'

export type EstadoPerguntasAbertas = {
  /** A lista inteira das perguntas (tipo 'pergunta') da Arquiteta abertas agora, uma por projeto. */
  perguntas: PerguntaAberta[]
  /** A pergunta aberta do projeto `apelido`, ou `undefined` quando não há uma. */
  perguntaDe: (apelido: string) => PerguntaAberta | undefined
}

/**
 * G.17 §A (docs/G17-DECISOES-NA-CONVERSA.md §A) — hidrata a lista de
 * perguntas abertas da Arquiteta (`pedirPerguntasAbertas`/`perguntas-abertas`)
 * e a mantém viva. Mesmo desenho de `plano/useGatesDoPlano.ts` (G.13 §9) —
 * uma pergunta por projeto, a lista inteira reemitida a cada mudança.
 *
 * Ao contrário dos gates do plano (um hook só, chamado em `Ilha.tsx` e
 * descido por Context para três portas que não são pai/filho uma da outra),
 * este NÃO desce por Context: o território deste agente em `Ilha.tsx`/
 * `Mesa.tsx` é só a faixa "ao vivo" (§D) — qualquer wiring novo nesses dois
 * arquivos fica para quem já mexe neles. Por isso cada consumidor (o cartão
 * de decisão em `App.tsx`) chama esta função na própria instância — o
 * "custo" é um `pedirPerguntasAbertas()` a mais por hospedeiro (Ilha e mesa
 * já chamam `App` uma vez cada), não um problema de estado divergente: os
 * dois lados escutam o MESMO evento do main.
 *
 * Assina `perguntas-abertas` ANTES de chamar `pedirPerguntasAbertas()` —
 * dois `useEffect`s separados, na ORDEM em que React os roda. Invertido, o
 * dublê da captura headless (síncrono) responde antes de existir um
 * ouvinte e o evento se perde (mesmo achado de `useGatesDoPlano.ts`/
 * `useAtividades.ts`).
 */
export function usePerguntasAbertas(): EstadoPerguntasAbertas {
  const transporte = useTransporte()
  const [perguntas, setPerguntas] = useState<PerguntaAberta[]>([])

  useEffect(() => {
    return transporte.onEvent((evt) => {
      if (evt.kind === 'perguntas-abertas') setPerguntas(evt.perguntas)
    })
  }, [transporte])

  useEffect(() => {
    transporte.pedirPerguntasAbertas()
  }, [transporte])

  function perguntaDe(apelido: string): PerguntaAberta | undefined {
    return perguntas.find((p) => p.apelido === apelido)
  }

  return { perguntas, perguntaDe }
}
