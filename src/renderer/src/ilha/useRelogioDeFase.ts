import { useEffect, useRef, useState } from 'react'
import { useTransporte } from '../transporte/useTransporte'

export type RelogioFase = {
  /** `Date.now()` de quando a contagem atual começou — `null` quando não há nada correndo. */
  inicio: number | null
  /** true enquanto o relógio está de fato contando. */
  correndo: boolean
}

/**
 * O relógio da fileira de passos (docs/G11-LINHA-DE-PASSOS.md §3, Agente A)
 * — UM relógio só, consumido pela `TrilhaDeFases` (o mostrador) e pelo
 * `Trilho` (o "há mm:ss" de O AGORA): a mesma contagem, dois lugares, uma
 * única fonte — é por isso que este hook é chamado UMA vez em `Ilha.tsx` e o
 * resultado desce por prop, não duas instâncias do hook em paralelo.
 *
 * G.14 §7 (docs/G14-REVISAO-DO-FRONTEND.md §7) — até esta rodada, este hook
 * também tinha o `setInterval` de 1s que formatava "mm:ss" (`agora`,
 * `formatar`): como ele era chamado direto em `Ilha.tsx`/`Mesa.tsx`, aquele
 * tick fazia o APP INTEIRO re-renderizar a cada segundo (o chat, a lista de
 * atividades, tudo) — o vazamento de User Timing do react-dom de dev
 * (`zeladorUserTiming.ts`) sozinho não levaria a lugar nenhum sem isto
 * multiplicando os renders. O tick saiu: este hook só diz QUANDO a contagem
 * começou (`inicio`) e SE está correndo — quem soma o "mm:ss" ao vivo é
 * `components/FaixaAoVivo.tsx`, um componente próprio com o PRÓPRIO
 * `useState`+`setInterval`, isolado pela fronteira de re-render do React.
 *
 * Assinante próprio de `onEvent`, no mesmo padrão de `useVitrine`/
 * `useStatusLinha` — lê `atividade` direto do evento (não como prop) de
 * propósito: `Date.now()` é uma chamada impura (o eslint deste projeto,
 * `react-hooks/purity`, recusa chamá-la durante a renderização), então o
 * "reiniciou a contagem" só pode acontecer dentro de um CALLBACK de evento,
 * nunca no corpo síncrono de um efeito nem no corpo da função.
 *
 * Reinicia quando a fase em curso muda (número OU tentativa — uma nova
 * tentativa da MESMA fase também é um relógio novo) ou, sem fase em curso,
 * quando um turno abre (`turno-iniciado`).
 */
export function useRelogioDeFase(): RelogioFase {
  const transporte = useTransporte()
  const [inicio, setInicio] = useState<number | null>(null)
  const [faseEmCurso, setFaseEmCurso] = useState(false)
  const [turnoAberto, setTurnoAberto] = useState(false)
  const chaveFaseRef = useRef<string | null>(null)

  useEffect(() => {
    return transporte.onEvent((evt) => {
      if (evt.kind === 'atividade') {
        const emCurso = evt.resumo?.fases.find((f) => f.estado === 'em-curso')
        const chaveFase = emCurso ? `${emCurso.numero}·${emCurso.tentativa}` : null
        if (chaveFase !== chaveFaseRef.current) {
          chaveFaseRef.current = chaveFase
          setFaseEmCurso(chaveFase != null)
          if (chaveFase) setInicio(Date.now())
        }
      } else if (evt.kind === 'turno-iniciado') {
        setTurnoAberto(true)
        // Sem atividade em curso, o turno é quem manda no relógio.
        if (!chaveFaseRef.current) setInicio(Date.now())
      } else if (evt.kind === 'turn-done' || evt.kind === 'error' || evt.kind === 'panico') {
        setTurnoAberto(false)
      }
    })
  }, [transporte])

  const correndo = (faseEmCurso || turnoAberto) && inicio != null
  return { inicio: correndo ? inicio : null, correndo }
}
