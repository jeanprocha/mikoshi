import { spawn, type ChildProcess } from 'child_process'
import { join } from 'path'
import { powerMonitor } from 'electron'
import { createInterface } from 'readline'
import type { AuditLog } from './logger'

const INTERVALO_OCIOSO_MS = 15_000
/**
 * App nativo de chamada — nome de PROCESSO exato (não substring): "discord"
 * e "meet" soltos aparecem à toa em título de vídeo, hashtag, nome de canal
 * (achado testando de verdade: um vídeo do YouTube com "!discord" na legenda
 * e o Discord aberto só de fundo já marcavam "em reunião").
 *
 * G.24 §3.A6 (docs/G24-ANALISE-DE-USO-E-UX.md): `whatsapp\.root` entrou
 * depois de conferir AO VIVO neste PC (`Get-Process`) — o WhatsApp Desktop
 * empacotado roda como processo "WhatsApp.Root", nunca "WhatsApp" nem
 * "WhatsApp.exe" (o achado que a análise já apontava, nome exato incluído).
 */
const APPS_REUNIAO = /^(teams|ms-teams|zoom|discord|skype|whatsapp\.root)(\.exe)?$/i
/**
 * Mesmos apps quando web (aba do navegador) — frase específica, não a
 * palavra solta: "meet" e "teams" sozinhos combinam com qualquer coisa.
 */
const TITULO_REUNIAO = /\bgoogle meet\b|meet\.google\.com|\bzoom meeting\b|\bteams meeting\b/i
/**
 * G.24 §3.A6: o MESMO app, mas como aparece no Consentimento de Microfone
 * (registro, `Get-MicEmUso` em sentinela-windows.ps1) — apps EMPACOTADOS
 * (MSIX/Store, o Teams novo e o WhatsApp Desktop) não guardam ali o nome de
 * processo, guardam o Package Family Name (nome + hash do PUBLICADOR).
 * Confirmado ao vivo neste PC (registro real, chave
 * `HKCU:\...\ConsentStore\microphone`): "MSTeams_8wekyb3d8bbwe" e
 * "5319275A.WhatsAppDesktop_cv1g1gvanyjgm" — nenhum dos dois bate com
 * `APPS_REUNIAO` (que é o nome de PROCESSO, outro namespace), por isso
 * `emReuniao` nunca disparava mesmo com o app certo em primeiro plano E o
 * microfone em uso: a metade "mic em uso" da conta ficava sempre falsa para
 * quem usa o Teams novo ou o WhatsApp empacotado — os dois casos mais
 * prováveis no dia a dia. O hash do publicador é o MESMO em qualquer
 * instalação (Microsoft e WhatsApp Inc. não trocam de certificado por
 * usuário) — prefixo, não a chave inteira, para não quebrar se o sufixo
 * mudar de versão em versão.
 */
const PACOTES_REUNIAO = /^msteams_|\.whatsappdesktop_/i

export type Midia = { app: string; titulo: string | null; artista: string | null; tocando: boolean } | null

export type Contexto = {
  programa: string | null
  titulo: string | null
  telaCheia: boolean
  ociosoHaMs: number
  midia: Midia
  micEmUso: string[]
  /** (programa ou título parecem chamada) E (algo com nome de chamada está com o microfone agora). */
  emReuniao: boolean
  atualizadoEm: number
}

type Opcoes = {
  raizProjeto: string
  log: AuditLog
  /** Só tela cheia — comanda a opacidade do HUD (substitui telaCheia.ts). */
  onMudancaTelaCheia: (telaCheia: boolean) => void
  /** emReuniao || telaCheia — comanda o silêncio da voz e o tick discreto do HUD. */
  onMudancaDiscreto: (discreto: boolean) => void
  /** Programa ou emReuniao mudou — para o chip do console e o log. */
  onMudanca: (ctx: Contexto) => void
}

const VAZIO: Contexto = {
  programa: null,
  titulo: null,
  telaCheia: false,
  ociosoHaMs: 0,
  midia: null,
  micEmUso: [],
  emReuniao: false,
  atualizadoEm: 0
}

/**
 * Um snapshot vivo do que está acontecendo no PC — janela em foco, mídia
 * tocando, quem está com o microfone, ociosidade — mantido por uma
 * sentinela de vida longa (mesmo padrão stdio-JSONL do sidecar de voz,
 * `scripts/sentinela-windows.ps1`) e por `powerMonitor` do próprio Electron.
 * Substitui `telaCheia.ts`/`detector-tela-cheia.ps1`: um processo só, um
 * snapshot só (docs/G5-CONTEXTO-WAKEWORD.md).
 *
 * Não é ferramenta: vai junto de cada turno via `linhaParaTurno()` (hook
 * `UserPromptSubmit` do SDK, ver agent.ts) — ela sabe o que o Jean está
 * fazendo sem precisar perguntar. `pausar()` corta isso a qualquer momento
 * — é o toggle de privacidade que a UI expõe.
 */
export class ContextoService {
  private proc: ChildProcess | null = null
  private timerOcioso: NodeJS.Timeout | null = null
  private ctx: Contexto = { ...VAZIO }
  private pausado = false
  private telaCheiaAnterior = false
  private discretoAnterior = false
  private programaAnterior: string | null = null
  private emReuniaoAnterior = false

  constructor(private opts: Opcoes) {}

  iniciar(): void {
    if (this.proc) return
    const script = join(this.opts.raizProjeto, 'scripts', 'sentinela-windows.ps1')

    const proc = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], {
      stdio: ['ignore', 'pipe', 'pipe']
    })
    this.proc = proc

    proc.stderr?.on('data', (d: Buffer) => {
      const texto = d.toString().trim()
      if (texto) this.opts.log.write('contexto-stderr', { texto: texto.slice(0, 500) })
    })
    proc.on('error', (err) => {
      this.opts.log.write('contexto-erro', { erro: err.message })
      this.proc = null
    })
    proc.on('exit', (code) => {
      this.opts.log.write('contexto-encerrado', { code })
      this.proc = null
    })

    createInterface({ input: proc.stdout! }).on('line', (linha) => this.tratarLinha(linha))

    this.timerOcioso = setInterval(() => this.atualizarOcioso(), INTERVALO_OCIOSO_MS)
    this.atualizarOcioso()
  }

  parar(): void {
    if (this.timerOcioso) clearInterval(this.timerOcioso)
    this.timerOcioso = null
    this.proc?.kill()
    this.proc = null
  }

  /** Toggle de privacidade: congela o último snapshot em vez de zerá-lo. */
  pausar(): void {
    this.pausado = true
  }

  retomar(): void {
    this.pausado = false
  }

  get percebendo(): boolean {
    return !this.pausado
  }

  get discreto(): boolean {
    return this.ctx.emReuniao || this.ctx.telaCheia
  }

  atual(): Contexto {
    return { ...this.ctx }
  }

  /** Linha curta para entrar no turno via `UserPromptSubmit` (ver agent.ts). */
  linhaParaTurno(): string {
    if (this.pausado) return ''
    const partes: string[] = []
    if (this.ctx.programa) {
      const titulo = this.ctx.titulo ? ` — "${this.ctx.titulo}"` : ''
      partes.push(`${this.ctx.programa}${titulo}`)
    }
    if (this.ctx.midia?.tocando) {
      const artista = this.ctx.midia.artista ? ` – ${this.ctx.midia.artista}` : ''
      partes.push(`${this.ctx.midia.app}: "${this.ctx.midia.titulo ?? ''}${artista}"`)
    }
    if (this.ctx.ociosoHaMs > 2 * 60_000) {
      // "Jean ausente há X min" (etapa 9.6, docs/G9-CABINE.md §4 9.6, item 5):
      // é o sinal que ela usa para saber se vale a pena mencionar algo que
      // aconteceu sem ele, ou represar para quando ele voltar.
      partes.push(`Jean ausente há ${Math.round(this.ctx.ociosoHaMs / 60_000)} min`)
    }
    return partes.length ? `[agora: ${partes.join(' · ')}]` : ''
  }

  private tratarLinha(linha: string): void {
    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(linha)
    } catch {
      return // linha de ruído: ignora
    }
    if ('janela' in msg) {
      const j = msg.janela as { programa: string | null; titulo: string | null; telaCheia: boolean }
      this.ctx.programa = j.programa
      this.ctx.titulo = j.titulo
      this.ctx.telaCheia = j.telaCheia
    } else if ('mic' in msg) {
      this.ctx.micEmUso = Array.isArray(msg.mic) ? (msg.mic as string[]) : []
    } else if ('midia' in msg) {
      this.ctx.midia = (msg.midia ?? null) as Midia
    } else {
      return
    }
    this.reavaliar()
  }

  private atualizarOcioso(): void {
    try {
      this.ctx.ociosoHaMs = powerMonitor.getSystemIdleTime() * 1000
    } catch {
      // ambiente sem powerMonitor disponível — mantém o último valor
    }
  }

  private reavaliar(): void {
    if (this.pausado) return

    const candidataAReuniao =
      APPS_REUNIAO.test(this.ctx.programa ?? '') || TITULO_REUNIAO.test(this.ctx.titulo ?? '')
    // G.24 §3.A6: `PACOTES_REUNIAO` cobre os apps EMPACOTADOS (ver o
    // comentário da constante) — sem isto, o Teams novo e o WhatsApp
    // Desktop nunca batiam aqui, mesmo com o app certo em primeiro plano.
    const micDeReuniao = this.ctx.micEmUso.some((m) => APPS_REUNIAO.test(m) || PACOTES_REUNIAO.test(m))
    this.ctx.emReuniao = candidataAReuniao && micDeReuniao
    this.ctx.atualizadoEm = Date.now()

    if (this.ctx.telaCheia !== this.telaCheiaAnterior) {
      this.telaCheiaAnterior = this.ctx.telaCheia
      this.opts.onMudancaTelaCheia(this.ctx.telaCheia)
    }

    const discreto = this.discreto
    if (discreto !== this.discretoAnterior) {
      this.discretoAnterior = discreto
      this.opts.onMudancaDiscreto(discreto)
    }

    if (this.ctx.programa !== this.programaAnterior || this.ctx.emReuniao !== this.emReuniaoAnterior) {
      this.programaAnterior = this.ctx.programa
      this.emReuniaoAnterior = this.ctx.emReuniao
      this.opts.log.write('contexto', {
        programa: this.ctx.programa,
        titulo: this.ctx.titulo,
        emReuniao: this.ctx.emReuniao,
        telaCheia: this.ctx.telaCheia
      })
      this.opts.onMudanca(this.ctx)
    }
  }
}
