import { useEffect, useState } from 'react'
import type { EventoDaLinhaDoTempo } from '../../../../shared/types'
import { useTransporte } from '../../transporte/useTransporte'

export type EstadoLinhaDoTempo = {
  /** Já mesclada e ordenada por hora (`linhaDoTempo.ts#mesclar`, main) — a tela só desenha. */
  eventos: EventoDaLinhaDoTempo[]
}

/**
 * G.13 §11 (docs/G13-PALCO-NO-USO-REAL.md §11) — pede a linha do tempo do
 * projeto `apelido` ao montar (e de novo se `apelido` trocar) e assina
 * `linha-do-tempo` para os reenvios espontâneos (o main reemite sozinho a
 * cada evento novo do JSONL, com debounce — não é preciso perguntar de novo
 * por polling).
 *
 * O assinante entra ANTES do efeito que dispara `pedirLinhaDoTempo` — mesmo
 * cuidado de `useGatesDoPlano.ts`/`documentos/useListaDocumentos.ts`: o
 * dublê da captura headless (`duble-preload.js`) pode responder SÍNCRONO, e
 * invertida a ordem o primeiro evento se perde antes de existir ouvinte.
 */
export function useLinhaDoTempo(apelido: string): EstadoLinhaDoTempo {
  const transporte = useTransporte()
  const [eventos, setEventos] = useState<EventoDaLinhaDoTempo[]>([])

  useEffect(() => {
    return transporte.onEvent((evt) => {
      if (evt.kind === 'linha-do-tempo' && evt.apelido === apelido) setEventos(evt.eventos)
    })
  }, [transporte, apelido])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- troca de apelido: reseta antes de pedir de novo, mesmo padrão de useTrabalho.ts ao trocar de apelidoForcado.
    setEventos([])
    transporte.pedirLinhaDoTempo(apelido)
  }, [apelido, transporte])

  return { eventos }
}
