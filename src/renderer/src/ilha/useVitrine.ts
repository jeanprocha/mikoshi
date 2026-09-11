import { useEffect, useRef, useState } from 'react'
import type { ResumoAtividade, ToolRequest } from '../../../shared/types'
import { useTransporte } from '../transporte/useTransporte'

/** Cartão resolvido mostra ✓/✗ este tempo antes de sair da vitrine. */
const REMOCAO_RESOLVIDO_MS = 1200
/** Lembrete disparado não fica para sempre na vitrine. */
const LEMBRETE_VISIVEL_MS = 60_000
/** AVISOS (docs/G11-LINHA-DE-PASSOS.md §3, Trilho) mostra só os últimos 8. */
const AVISOS_MAX = 8

export type Pendencia = {
  request: ToolRequest
  estado: 'pending' | 'approved' | 'denied'
}

/** Um item represado no Trilho (G.11 §3): lembrete, nota, ou nota de erro. */
export type Aviso = {
  em: number
  texto: string
  tipo: 'lembrete' | 'nota' | 'erro'
}

export type EstadoVitrine = {
  /** Confirmações esperando o Jean — o motivo de a linha estar laranja. */
  pendencias: Pendencia[]
  /** Ferramenta em uso agora, se um turno está rodando. */
  ferramenta: string | null
  modelo: string | null
  /** Por que o roteador escolheu este modelo — vira o title do chip. */
  motivoModelo?: string
  /**
   * G.11 §3: esforço do modelo atual ('low'/'medium'/'high' ou null), para
   * o pin de O AGORA (Trilho). Vem de `modelo-trocado.esforco`.
   */
  esforco: 'low' | 'medium' | 'high' | null
  /** Último lembrete disparado, por até 60s. */
  lembrete: string | null
  /** Os últimos 8 avisos (lembrete/nota/erro) represados — o Trilho lê daqui. */
  avisos: Aviso[]
  atividade: ResumoAtividade
  /** Modo discreto (reunião/tela cheia) — a voz dela está calada. */
  discreto: boolean
  /** G.11 §3: uso de contexto da sessão, para a régua do Trilho — vem do evento `uso-contexto`. */
  usoContexto: { tokens: number; janela: number } | null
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
  const [esforco, setEsforco] = useState<'low' | 'medium' | 'high' | null>(null)
  const [lembrete, setLembrete] = useState<string | null>(null)
  const [avisos, setAvisos] = useState<Aviso[]>([])
  const [atividade, setAtividade] = useState<ResumoAtividade>(null)
  const [discreto, setDiscreto] = useState(false)
  const [usoContexto, setUsoContexto] = useState<{ tokens: number; janela: number } | null>(null)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])

  useEffect(() => {
    function agendar(fn: () => void, ms: number): void {
      timers.current.push(setTimeout(fn, ms))
    }

    /** Empilha um aviso novo na frente, cortado nos últimos AVISOS_MAX. */
    function empilharAviso(texto: string, tipo: Aviso['tipo']): void {
      setAvisos((prev) => [{ em: Date.now(), texto, tipo }, ...prev].slice(0, AVISOS_MAX))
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
          setEsforco(evt.esforco)
          break

        case 'lembrete-disparado':
          setLembrete(evt.texto)
          empilharAviso(evt.texto, 'lembrete')
          agendar(
            () => setLembrete((atual) => (atual === evt.texto ? null : atual)),
            LEMBRETE_VISIVEL_MS
          )
          break

        case 'nota':
          empilharAviso(evt.texto, 'nota')
          break

        case 'error':
          // Também zera a ferramenta em uso — um turno que termina em erro
          // não deixa "usando X…" pendurado no pin de O AGORA.
          setFerramenta(null)
          empilharAviso(evt.message, 'erro')
          break

        case 'atividade':
          setAtividade(evt.resumo)
          break

        case 'contexto':
          setDiscreto(evt.resumo.discreto)
          break

        case 'uso-contexto':
          setUsoContexto({ tokens: evt.tokens, janela: evt.janela })
          break
      }
    })

    return () => {
      unsubscribe()
      timers.current.forEach(clearTimeout)
      timers.current = []
    }
  }, [transporte])

  return {
    pendencias,
    ferramenta,
    modelo,
    motivoModelo,
    esforco,
    lembrete,
    avisos,
    atividade,
    discreto,
    usoContexto
  }
}
