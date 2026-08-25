import type { MikoshiEvent, ResumoAtividade, ResumoOrcamento, ToolRequest } from '../../../shared/types'
import type { AlvoVisual } from './sinais'

export type Estado =
  | 'repouso'
  | 'acordou'
  | 'escutando'
  | 'pensando'
  | 'falando'
  | 'vendo'
  | 'ouvindo'
  | 'trabalhando'
  | 'esperando'
  | 'lembrete'
  | 'erro'
  | 'panico'

/**
 * Alvos por estado — portados de docs/hud/direcoes.html (ciclo automático já
 * validado visualmente com o Jean). `economico` (ver `alvoAtual`) não é um
 * estado à parte: é um MODIFICADOR aplicado por cima do estado base
 * (dessatura, reduz energia) — ela pode estar "escutando" e "em modo
 * econômico" ao mesmo tempo, os dois são verdade independentes.
 */
export const ALVOS: Readonly<Record<Estado, AlvoVisual>> = {
  repouso: { energia: 0.16, escala: 1.0, quente: 0, sat: 1, fluxo: 0.35, dispersao: 0.55, x: [0, 0, 0, 0] },
  acordou: { energia: 0.7, escala: 0.96, quente: 0, sat: 1, fluxo: 0.9, dispersao: 0.25, x: [0, 0.6, 0, 0], impulso: 1 },
  escutando: { energia: 0.6, escala: 0.88, quente: 0, sat: 1, fluxo: 0.7, dispersao: 0.12, x: [0, 1, 0, 0] },
  pensando: { energia: 0.5, escala: 0.98, quente: 0, sat: 1, fluxo: 2.4, dispersao: 0.3, x: [0, 0.4, 0, 1] },
  falando: { energia: 1.0, escala: 1.04, quente: 0, sat: 1, fluxo: 1.1, dispersao: 0.2, x: [0, 0.3, 0, 0] },
  vendo: { energia: 0.55, escala: 1.0, quente: 0, sat: 1, fluxo: 0.8, dispersao: 0.3, x: [0, 0.5, 0, 0.5] },
  ouvindo: { energia: 0.55, escala: 1.0, quente: 0, sat: 1, fluxo: 0.8, dispersao: 0.3, x: [1, 0, 0, 0] },
  trabalhando: { energia: 0.5, escala: 1.0, quente: 0, sat: 1, fluxo: 1.6, dispersao: 0.3, x: [0, 0.3, 0, 0.6] },
  esperando: {
    energia: 0.75,
    escala: 1.0,
    quente: 1,
    sat: 1,
    fluxo: 0.6,
    dispersao: 0.22,
    x: [0, 0.6, 0, 0],
    pulsoHz: 1.2
  },
  lembrete: { energia: 0.85, escala: 1.18, quente: 0.55, sat: 1, fluxo: 0.9, dispersao: 0.2, x: [0.5, 0, 0, 0.3], impulso: 0.8 },
  erro: { energia: 0.7, escala: 0.9, quente: 1.5, sat: 1, fluxo: 1.5, dispersao: 0.4, x: [0, 0, 0.6, 0], impulso: 0.6 },
  panico: { energia: 0.9, escala: 0.62, quente: 2, sat: 1, fluxo: 3, dispersao: 0.9, x: [0, 0, 1, 0], impulso: 1 }
}

const DURACAO_ACORDOU_MS = 1600
const DURACAO_PANICO_MS = 1300
const DURACAO_LEMBRETE_MS = 2400
const DURACAO_ERRO_MS = 1200
const DURACAO_MICROTEXTO_MS = 2600
const DURACAO_TRANSCRITO_MS = 3200

export type MicroTexto = { rotulo: string; texto: string }

/** Nome de ferramenta -> texto curto para o micro-texto ("ver_a_tela", não "mcp__mikoshi__ver_a_tela"). */
function nomeFerramenta(toolName: string): string {
  return toolName.replace(/^mcp__mikoshi__/, '')
}

/**
 * Evento → estado, com prioridade fixa e reversão por tempo — o núcleo do
 * HUD (docs/G1-HUD.md §2.1). Sem DOM nem WebGL: só flags e timestamps, para
 * poder testar sozinho (ver scripts de teste do desenvolvimento).
 *
 * Prioridade (mais urgente primeiro): pânico > esperando você > erro >
 * lembrete > falando > escutando > vendo a tela > ouvindo o PC > pensando >
 * trabalhando > acordou > repouso. "Esperando você" logo depois de pânico
 * por design: é o estado que hoje é invisível (janela escondida no tray) e
 * o motivo de o HUD existir.
 */
export class MaquinaDeEstados {
  private pendentes = new Map<string, ToolRequest>()
  private ocupado = false
  private ouvindoVoce = false
  private falandoMikoshi = false
  private sentidoAtivo: 'vendo' | 'ouvindo' | null = null
  private trabalhando = false
  private escutaContinua = false
  private modelo = '?'
  private motivoModelo = ''
  private resumoOrcamento: ResumoOrcamento | null = null
  /** Persiste entre turnos (ao contrário de `trabalhando`) — microtexto do checklist da atividade (G.7.6). */
  private atividadeAtiva: ResumoAtividade = null

  private ateAcordou = 0
  private atePanico = 0
  private ateLembrete = 0
  private ateErro = 0
  private ateMicroTexto = 0
  private microTextoAtual: MicroTexto | null = null
  private lembreteTexto = ''

  observar(evt: MikoshiEvent, agoraMs: number): void {
    switch (evt.kind) {
      case 'turno-iniciado':
        this.ocupado = true
        break
      case 'turn-done':
      case 'error':
        this.ocupado = false
        this.trabalhando = false
        if (('isError' in evt && evt.isError) || evt.kind === 'error') {
          this.ateErro = agoraMs + DURACAO_ERRO_MS
        }
        break
      case 'acordou':
        this.ateAcordou = agoraMs + DURACAO_ACORDOU_MS
        this.definirMicroTexto({ rotulo: '', texto: 'oi?' }, agoraMs, DURACAO_ACORDOU_MS)
        break
      case 'panico':
        this.atePanico = agoraMs + DURACAO_PANICO_MS
        this.pendentes.clear()
        this.ocupado = false
        this.trabalhando = false
        break
      case 'ouvindo-voce':
        this.ouvindoVoce = evt.ativo
        break
      case 'falando-mikoshi':
        this.falandoMikoshi = evt.ativo
        break
      case 'escuta-continua':
        this.escutaContinua = evt.ligado
        break
      case 'percepcao':
        this.sentidoAtivo = evt.ativo
          ? evt.sentido.includes('tela')
            ? 'vendo'
            : evt.sentido.includes('PC')
              ? 'ouvindo'
              : null
          : null
        break
      case 'tool-start':
        if (evt.toolName === 'mcp__mikoshi__trabalhar_no_projeto') this.trabalhando = true
        this.definirMicroTexto({ rotulo: 'usando', texto: nomeFerramenta(evt.toolName) }, agoraMs, DURACAO_MICROTEXTO_MS)
        break
      case 'tool-request':
        this.pendentes.set(evt.request.id, evt.request)
        break
      case 'tool-resolved':
        this.pendentes.delete(evt.id)
        break
      case 'voz-transcrito':
        if (evt.texto) this.definirMicroTexto({ rotulo: 'ouvindo', texto: evt.texto }, agoraMs, DURACAO_TRANSCRITO_MS)
        break
      case 'lembrete-disparado':
        this.ateLembrete = agoraMs + DURACAO_LEMBRETE_MS
        this.lembreteTexto = evt.texto
        break
      case 'session-init':
        this.modelo = evt.model
        break
      case 'modelo-trocado':
        this.modelo = evt.modelo
        this.motivoModelo = evt.motivo
        break
      case 'orcamento':
        this.resumoOrcamento = evt.resumo
        break
      case 'atividade':
        this.atividadeAtiva = evt.resumo
        break
      default:
        break
    }
  }

  private definirMicroTexto(m: MicroTexto, agoraMs: number, duracaoMs: number): void {
    this.microTextoAtual = m
    this.ateMicroTexto = agoraMs + duracaoMs
  }

  /** true a partir de 90% do orçamento — mesmo patamar que trava o roteador (agent.ts). */
  private economico(): boolean {
    return (this.resumoOrcamento?.fracao ?? 0) >= 0.9
  }

  estadoBase(agoraMs: number): Estado {
    if (agoraMs < this.atePanico) return 'panico'
    if (this.pendentes.size > 0) return 'esperando'
    if (agoraMs < this.ateErro) return 'erro'
    if (agoraMs < this.ateLembrete) return 'lembrete'
    if (this.falandoMikoshi) return 'falando'
    if (this.ouvindoVoce) return 'escutando'
    if (this.sentidoAtivo === 'vendo') return 'vendo'
    if (this.sentidoAtivo === 'ouvindo') return 'ouvindo'
    if (this.ocupado) return 'pensando'
    if (this.trabalhando || this.atividadeAtiva) return 'trabalhando'
    if (agoraMs < this.ateAcordou) return 'acordou'
    return 'repouso'
  }

  alvoAtual(agoraMs: number): AlvoVisual {
    const base = ALVOS[this.estadoBase(agoraMs)]
    if (!this.economico()) return base
    // Dessatura e reduz energia por cima do estado base — modo econômico não
    // é um humor próprio, é o mesmo humor com menos "cor".
    return { ...base, sat: Math.min(base.sat, 0.3), energia: base.energia * 0.7 }
  }

  microTexto(agoraMs: number): MicroTexto | null {
    if (this.pendentes.size > 0) {
      const ultimo = [...this.pendentes.values()].at(-1)!
      return { rotulo: 'esperando você', texto: ultimo.title ?? ultimo.displayName ?? ultimo.toolName }
    }
    if (agoraMs < this.ateLembrete) return { rotulo: 'lembrete', texto: this.lembreteTexto }
    if (agoraMs < this.ateMicroTexto) return this.microTextoAtual
    if (this.atividadeAtiva) {
      const a = this.atividadeAtiva
      const fase = a.fases.find((f) => f.estado === 'em-curso') ?? a.fases.find((f) => f.estado !== 'ok')
      const texto = fase ? `${a.projeto} · fase ${fase.numero}/${a.fases.length}` : `${a.projeto} · ${a.estado}`
      return { rotulo: 'trabalho', texto }
    }
    return null
  }

  /** Dados para os anéis (docs/G1-HUD.md §2.2) — sempre em posição fixa. */
  snapshot(): {
    fracaoOrcamento: number
    vendo: boolean
    ouvindo: boolean
    pensando: boolean
    modelo: string
    motivoModelo: string
    escutaContinua: boolean
    economico: boolean
  } {
    return {
      fracaoOrcamento: this.resumoOrcamento?.fracao ?? 0,
      vendo: this.sentidoAtivo === 'vendo',
      ouvindo: this.sentidoAtivo === 'ouvindo',
      pensando: this.ocupado,
      modelo: this.modelo,
      motivoModelo: this.motivoModelo,
      escutaContinua: this.escutaContinua,
      economico: this.economico()
    }
  }
}
