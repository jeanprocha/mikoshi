import { useEffect, useState } from 'react'
import type { GateDoPlano } from '../../../../shared/types'
import { useTransporte } from '../../transporte/useTransporte'

export type EstadoGatesDoPlano = {
  /** A lista inteira dos gates do plano abertos agora, um por projeto. */
  gates: GateDoPlano[]
  /** O gate aberto do projeto `apelido`, ou `undefined` quando não há um. */
  gateDe: (apelido: string) => GateDoPlano | undefined
}

/**
 * G.13 §9 (docs/G13-PALCO-NO-USO-REAL.md §9) — hidrata a lista de gates do
 * plano abertos (`pedirGatesDoPlano`/`gates-do-plano`) e a mantém viva:
 * chamado UMA vez em `Ilha.tsx`, provido por Context (`contextoPlano.ts`)
 * para as três portas que leem daqui (`LinhaDePassos.tsx`,
 * `PainelAvisos.tsx`, `plano/BarraDecisaoPlano.tsx`).
 *
 * Assina `gates-do-plano` ANTES de chamar `pedirGatesDoPlano()` — dois
 * `useEffect` separados, na ORDEM em que React os roda. Invertido, o dublê
 * da captura headless (`duble-preload.js`) responde de forma SÍNCRONA e o
 * evento se perde antes de existir um ouvinte — o mesmo achado, duas vezes
 * nesta mesma rodada, de `useAtividades.ts`/`documentos/useListaDocumentos.ts`.
 */
export function useGatesDoPlano(): EstadoGatesDoPlano {
  const transporte = useTransporte()
  const [gates, setGates] = useState<GateDoPlano[]>([])

  useEffect(() => {
    return transporte.onEvent((evt) => {
      if (evt.kind === 'gates-do-plano') setGates(evt.gates)
    })
  }, [transporte])

  useEffect(() => {
    transporte.pedirGatesDoPlano()
  }, [transporte])

  function gateDe(apelido: string): GateDoPlano | undefined {
    return gates.find((g) => g.apelido === apelido)
  }

  return { gates, gateDe }
}
