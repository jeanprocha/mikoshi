import { useEffect, useRef, useState } from 'react'
import { useTransporte } from '../transporte/useTransporte'

export type RelogioFase = {
  /** 'mm:ss', ou '--:--' quando não há nada correndo. */
  tempo: string
  /** true enquanto o relógio está de fato contando. */
  correndo: boolean
}

const SEM_TEMPO = '--:--'

function formatar(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const mm = String(Math.floor(total / 60)).padStart(2, '0')
  const ss = String(total % 60).padStart(2, '0')
  return `${mm}:${ss}`
}

/**
 * O relógio da fileira de passos (docs/G11-LINHA-DE-PASSOS.md §3, Agente A)
 * — UM relógio só, consumido pela `LinhaDePassos` (o mostrador) e pelo
 * `Trilho` (o "há mm:ss" de O AGORA): a mesma contagem, dois lugares, uma
 * única fonte — é por isso que este hook é chamado UMA vez em `Ilha.tsx` e o
 * resultado desce por prop, não duas instâncias do hook em paralelo.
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
 * quando um turno abre (`turno-iniciado`). Ticker de 1s só enquanto algo
 * está de fato correndo — mesma disciplina do `useStatusLinha` (zero
 * `setInterval` em repouso).
 */
export function useRelogioDeFase(): RelogioFase {
  const transporte = useTransporte()
  const [inicio, setInicio] = useState<number | null>(null)
  const [faseEmCurso, setFaseEmCurso] = useState(false)
  const [turnoAberto, setTurnoAberto] = useState(false)
  const [agora, setAgora] = useState(() => Date.now())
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

  const correndo = faseEmCurso || turnoAberto

  useEffect(() => {
    if (!correndo) return
    const id = setInterval(() => setAgora(Date.now()), 1000)
    return () => clearInterval(id)
  }, [correndo])

  if (!correndo || inicio == null) return { tempo: SEM_TEMPO, correndo: false }
  return { tempo: formatar(agora - inicio), correndo: true }
}
