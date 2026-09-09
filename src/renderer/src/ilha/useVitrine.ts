import { useEffect, useRef, useState } from 'react'
import type { ResumoAtividade, ToolRequest } from '../../../shared/types'
import { useTransporte } from '../transporte/useTransporte'

/** Cartão resolvido mostra ✓/✗ este tempo antes de sair da vitrine. */
const REMOCAO_RESOLVIDO_MS = 1200
/** Lembrete disparado não fica para sempre na vitrine. */
const LEMBRETE_VISIVEL_MS = 60_000

export type Pendencia = {
  request: ToolRequest
  estado: 'pending' | 'approved' | 'denied'
}

export type EstadoVitrine = {
  /** Confirmações esperando o Jean — o motivo de a linha estar laranja. */
  pendencias: Pendencia[]
  /** Ferramenta em uso agora, se um turno está rodando. */
  ferramenta: string | null
  modelo: string | null
  /** Por que o roteador escolheu este modelo — vira o title do chip. */
  motivoModelo?: string
  /** Último lembrete disparado, por até 60s. */
  lembrete: string | null
  atividade: ResumoAtividade
  /** Modo discreto (reunião/tela cheia) — a voz dela está calada. */
  discreto: boolean
}

/**
 * O estado da vitrine (docs/G7.8-PALCO.md §6): o que ela está fazendo, o que
 * espera decisão e onde a atividade está. Assinante próprio de onEvent, como
 * o useStatusLinha — mesmo vocabulário de eventos, consumidores independentes
 * de propósito (o padrão estabelecido na 7.7.4). Nada aqui é fonte de
 * verdade: aprovar/negar passa pelo main (`respondTool` → 'tool-resolved'),
 * e vitrine e chat reagem ao MESMO evento.
 */
export function useVitrine(): EstadoVitrine {
  const transporte = useTransporte()
  const [pendencias, setPendencias] = useState<Pendencia[]>([])
  const [ferramenta, setFerramenta] = useState<string | null>(null)
  const [modelo, setModelo] = useState<string | null>(null)
  const [motivoModelo, setMotivoModelo] = useState<string>()
  const [lembrete, setLembrete] = useState<string | null>(null)
  const [atividade, setAtividade] = useState<ResumoAtividade>(null)
  const [discreto, setDiscreto] = useState(false)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])

  useEffect(() => {
    function agendar(fn: () => void, ms: number): void {
      timers.current.push(setTimeout(fn, ms))
    }

    const unsubscribe = transporte.onEvent((evt) => {
      switch (evt.kind) {
        case 'tool-request':
          setPendencias((prev) => [...prev, { request: evt.request, estado: 'pending' }])
          break

        case 'tool-resolved':
          setPendencias((prev) =>
            prev.map((p) =>
              p.request.id === evt.id && p.estado === 'pending'
                ? { ...p, estado: evt.approved ? 'approved' : 'denied' }
                : p
            )
          )
          // O ✓/✗ fica visível um instante — sumir no clique pareceria falha.
          agendar(
            () => setPendencias((prev) => prev.filter((p) => p.request.id !== evt.id)),
            REMOCAO_RESOLVIDO_MS
          )
          break

        case 'tool-start':
          setFerramenta(evt.toolName)
          break

        case 'turn-done':
        case 'error':
          setFerramenta(null)
          break

        case 'panico':
          // Ctrl+Alt+P mata tudo — pendência de um turno morto não é decisão.
          setFerramenta(null)
          setPendencias([])
          break

        case 'session-init':
          setModelo(evt.model)
          break

        case 'modelo-trocado':
          setModelo(evt.modelo)
          setMotivoModelo(evt.motivo)
          break

        case 'lembrete-disparado':
          setLembrete(evt.texto)
          agendar(
            () => setLembrete((atual) => (atual === evt.texto ? null : atual)),
            LEMBRETE_VISIVEL_MS
          )
          break

        case 'atividade':
          setAtividade(evt.resumo)
          break

        case 'contexto':
          setDiscreto(evt.resumo.discreto)
          break
      }
    })

    return () => {
      unsubscribe()
      timers.current.forEach(clearTimeout)
      timers.current = []
    }
  }, [transporte])

  return { pendencias, ferramenta, modelo, motivoModelo, lembrete, atividade, discreto }
}
