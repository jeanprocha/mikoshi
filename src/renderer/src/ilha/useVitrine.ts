import { useEffect, useRef, useState } from 'react'
import type { ResumoAtividade, ToolRequest } from '../../../shared/types'
import { useTransporte } from '../transporte/useTransporte'

/** Cartão resolvido mostra ✓/✗ este tempo antes de sair da vitrine. */
const REMOCAO_RESOLVIDO_MS = 1200
/** Lembrete disparado não fica para sempre na vitrine. */
const LEMBRETE_VISIVEL_MS = 60_000
/** AVISOS (docs/G13-PALCO-NO-USO-REAL.md §2, Trilho) mostra só os últimos 8. */
const AVISOS_MAX = 8

export type Pendencia = {
  request: ToolRequest
  estado: 'pending' | 'approved' | 'denied'
}

/**
 * Um item represado no Trilho (G.13, docs/G13-PALCO-NO-USO-REAL.md §2): só o
 * que o evento `aviso` do Agente A manda — lembrete disparado, a Arquiteta
 * perguntando ou avisando, o vigia, e erro/falha que o Jean precisa ver.
 * `nota` (recado do chat) e `error` cru NÃO viram aviso mais — empilhavam
 * "🧹 nova conversa"/"Deixa eu confirmar." sem fazer sentido nenhum (a queixa
 * #2 do Jean em 2026-09-10).
 */
export type Aviso = {
  em: number
  texto: string
  // G.24 §2.5/A2 (docs/G24-ANALISE-DE-USO-E-UX.md, território do Agente R1a):
  // `'volta'` (o relato do que aconteceu enquanto o Jean estava ausente) é
  // novo em `shared/types.ts` — só o mínimo para o typecheck bater com o
  // emissor (`index.ts`) sem quebrar o contrato de `PainelAvisos.tsx`;
  // nenhuma outra mudança neste arquivo (território do Agente R2a).
  tipo: 'lembrete' | 'arquiteta' | 'vigia' | 'erro' | 'volta'
  /** O apelido do projeto, quando o aviso partiu de uma atividade. */
  apelido?: string
  /**
   * G.13 §9 + G.17 §A (docs/G17-DECISOES-NA-CONVERSA.md §A): quando o aviso
   * tem uma ação, `PainelAvisos.tsx` mostra a chave `abrir` — `pergunta`/
   * `gate-plano` rolam até o cartão de decisão correspondente no chat (e o
   * destacam por 1s); `concluida` abriria a LINHA DO TEMPO do projeto
   * selecionado (fora do alcance deste agente em `Ilha.tsx`/`Mesa.tsx` —
   * território combinado, só a faixa "ao vivo" — por isso só fecha a dock
   * por enquanto).
   *
   * Alargado localmente (não em `shared/types.ts`, que só declara
   * `'gate-plano'` no momento em que isto foi escrito — contrato do Agente
   * A): a atribuição de `evt.acao` abaixo (`useEffect`, case `'aviso'`) é
   * de um tipo mais estreito para um mais largo, e sempre típa — nenhum
   * `as`/cast precisa entrar aqui nem em `PainelAvisos.tsx`.
   */
  acao?: 'gate-plano' | 'pergunta' | 'concluida'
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
  /** Os últimos 8 avisos (lembrete/arquiteta/vigia/erro) represados — o Trilho lê daqui. */
  avisos: Aviso[]
  atividade: ResumoAtividade
  /** Modo discreto (reunião/tela cheia) — a voz dela está calada. */
  discreto: boolean
  /**
   * G.24 §3.B item 1 (docs/G24-ANALISE-DE-USO-E-UX.md): a última fala dela
   * na conversa ATUAL — `null` antes da primeira, ou depois de 'nova-conversa'
   * (a vitrine não mostra a fala de uma conversa que já fechou).
   */
  ultimaFala: UltimaFala | null
}

/** G.24 §3.B item 1 — o que `Vitrine.tsx` precisa do evento `ultima-fala` (main, `index.ts`). */
export type UltimaFala = { texto: string; em: number; id: string }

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
  const [ultimaFala, setUltimaFala] = useState<UltimaFala | null>(null)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])

  useEffect(() => {
    function agendar(fn: () => void, ms: number): void {
      timers.current.push(setTimeout(fn, ms))
    }

    /** Empilha um aviso novo na frente, cortado nos últimos AVISOS_MAX. */
    function empilharAviso(av: Aviso): void {
      setAvisos((prev) => [av, ...prev].slice(0, AVISOS_MAX))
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
          // A pilha AVISOS (G.13 §2) não empilha mais daqui — é o evento
          // `aviso` (tipo 'lembrete', emitido pelo main no mesmo instante)
          // que faz isso agora. Este estado continua só para o balão de 60s
          // da vitrine (`vitrine.lembrete`).
          setLembrete(evt.texto)
          agendar(
            () => setLembrete((atual) => (atual === evt.texto ? null : atual)),
            LEMBRETE_VISIVEL_MS
          )
          break

        case 'error':
          // Também zera a ferramenta em uso — um turno que termina em erro
          // não deixa "usando X…" pendurado no pin de O AGORA. O erro em si
          // não empilha mais aqui (G.13 §2) — quem decide se vira AVISO é o
          // main, via `aviso` (tipo 'erro').
          setFerramenta(null)
          break

        case 'atividade':
          setAtividade(evt.resumo)
          break

        case 'contexto':
          setDiscreto(evt.resumo.discreto)
          break

        // G.24 §3.B item 1: a última fala dela, pronta para a vitrine.
        case 'ultima-fala':
          setUltimaFala({ texto: evt.texto, em: evt.em, id: evt.id })
          break

        // G.13 item 7: a sessão zerou — a fala de uma conversa que já
        // fechou não deve continuar pendurada na vitrine.
        case 'nova-conversa':
          setUltimaFala(null)
          break

        // G.13 (docs/G13-PALCO-NO-USO-REAL.md §2): AVISOS curados — só o que
        // o evento `aviso` do Agente A manda (lembrete, Arquiteta, vigia,
        // erro que importa), nunca mais `nota`/`error` crus. `evt.kind ===
        // 'aviso'` ainda não existe em `shared/types.ts` no momento em que
        // isto foi escrito (contrato do Agente A, onda 1) — typecheck aponta
        // o erro até ele declarar a variante; o formato é o do plano.
        case 'aviso':
          empilharAviso({
            em: evt.em,
            texto: evt.texto,
            tipo: evt.tipo,
            apelido: evt.apelido,
            acao: evt.acao
          })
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
    ultimaFala
  }
}
