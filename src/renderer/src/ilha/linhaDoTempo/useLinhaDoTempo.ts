import { useEffect, useState } from 'react'
import type { EventoDaLinhaDoTempo } from '../../../../shared/types'
import { useTransporte } from '../../transporte/useTransporte'

export type EstadoLinhaDoTempo = {
  /** Já mesclada e ordenada por hora (`linhaDoTempo.ts#mesclar`, main) — a tela só desenha. */
  eventos: EventoDaLinhaDoTempo[]
}

/**
 * G.13 §11 (docs/G13-PALCO-NO-USO-REAL.md §11) — pede a linha do tempo do
 * projeto `apelido` ao montar (e de novo se `apelido`/`slug` trocar) e
 * assina `linha-do-tempo` para os reenvios espontâneos (o main reemite
 * sozinho a cada evento novo do JSONL, com debounce — não é preciso
 * perguntar de novo por polling).
 *
 * O assinante entra ANTES do efeito que dispara `pedirLinhaDoTempo` — mesmo
 * cuidado de `useGatesDoPlano.ts`/`documentos/useListaDocumentos.ts`: o
 * dublê da captura headless (`duble-preload.js`) pode responder SÍNCRONO, e
 * invertida a ordem o primeiro evento se perde antes de existir ouvinte.
 *
 * G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.3) — `slug` opcional: uma
 * atividade do backlog casa por apelido E slug (`evt.slug === slug`, para
 * nunca misturar com a linha do tempo da viva do mesmo projeto); a viva
 * continua pedindo sem slug — nesse caso o evento casa só por apelido,
 * aceitando tanto o reenvio sem slug quanto um que carregue o slug da
 * própria viva (o main manda os dois formatos nos reenvios espontâneos).
 */
export function useLinhaDoTempo(apelido: string, slug?: string): EstadoLinhaDoTempo {
  const transporte = useTransporte()
  const [eventos, setEventos] = useState<EventoDaLinhaDoTempo[]>([])

  useEffect(() => {
    return transporte.onEvent((evt) => {
      if (evt.kind !== 'linha-do-tempo' || evt.apelido !== apelido) return
      if (slug !== undefined && evt.slug !== slug) return
      setEventos(evt.eventos)
    })
  }, [transporte, apelido, slug])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- troca de apelido/slug: reseta antes de pedir de novo, mesmo padrão de useTrabalho.ts ao trocar de apelidoForcado.
    setEventos([])
    transporte.pedirLinhaDoTempo(apelido, slug)
  }, [apelido, slug, transporte])

  return { eventos }
}
