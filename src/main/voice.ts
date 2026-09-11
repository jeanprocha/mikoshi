import { ChildProcess, spawn } from 'child_process'
import { existsSync } from 'fs'
import { join } from 'path'
import { createInterface, Interface } from 'readline'
import type { AuditLog } from './logger'

const BOOT_TIMEOUT_MS = 120_000
const PEDIDO_TIMEOUT_MS = 60_000

type Resposta = {
  id?: string
  ok?: boolean
  erro?: string
  text?: string
  audio?: string
  format?: string
  ms?: number
  event?: string
  device?: string
  /** G.10.7 (fim de turno semântico) — só em respostas de `end_of_turn`. */
  completo?: boolean
  probabilidade?: number
  [k: string]: unknown
}

type Pendente = {
  resolve: (r: Resposta) => void
  reject: (e: Error) => void
  timer: NodeJS.Timeout
}

/**
 * Uma fala em transcrição parcial (fase 8a, docs/G9-CABINE.md §4 9.8 item
 * 2). `falhou` é a trava de segurança: um pedaço que dá erro (sidecar
 * antigo sem `transcribe_partial`, sessão perdida, o que for) marca a
 * sessão e, dali em diante, todo pedaço — inclusive o final — ignora o
 * protocolo incremental e usa `transcrever()` (a passada única de sempre).
 * Sem isso, um erro no meio da fala derrubaria a fala inteira em vez de só
 * desistir do ganho de latência.
 */
type SessaoParcial = { falhou: boolean }

/** Resultado de um pedaço: `parcial` nos pedaços em andamento, `texto` só no bloco final. */
export type TranscricaoParcial = { parcial?: string; texto?: string }

export type VoiceStatus =
  | { estado: 'parado' }
  | { estado: 'carregando' }
  | { estado: 'pronto'; device: string; engine: string }
  | { estado: 'erro'; mensagem: string }

type Opcoes = {
  raizProjeto: string
  log: AuditLog
  onStatus: (s: VoiceStatus) => void
  /**
   * Só para o teste seco (`scripts/testar-voz-parcial.mjs`): substitui o
   * comando/script derivados de `raizProjeto` por um sidecar falso (fala o
   * mesmo protocolo JSONL, sem GPU nem modelo). Ausente em produção — a
   * Mikoshi sempre sobe o `voice/sidecar.py` de verdade.
   */
  comandoSidecar?: { comando: string; script: string }
}

/**
 * Gerencia o sidecar Python de voz (STT + TTS) por stdio JSONL.
 *
 * O sidecar é opcional por design: se ele não subir, o chat por texto da
 * Fase 0 continua funcionando — a voz apenas fica indisponível.
 */
export class VoiceService {
  private proc: ChildProcess | null = null
  private leitor: Interface | null = null
  private pendentes = new Map<string, Pendente>()
  private proximoId = 1
  private booting: Promise<void> | null = null
  private status: VoiceStatus = { estado: 'parado' }
  private sessoesParciais = new Map<string, SessaoParcial>()
  // Serializa as chamadas de uma MESMA sessão (audioId): o despacho do main
  // não espera um pedaço terminar antes de aceitar o próximo (`void
  // despacho[canal](payload)`), e dois pedaços da mesma fala fora de ordem
  // corromperiam o buffer que o sidecar mantém por sessão. Sessões
  // DIFERENTES continuam paralelas — cada uma tem sua própria fila.
  private filasParciais = new Map<string, Promise<TranscricaoParcial>>()
  // Mesmo padrão, para `falar()` (G.9.9, docs/G9-CABINE.md §4 9.9): o
  // `index.ts` manda cada sentença com `void falar(sentenca)`, sem esperar a
  // anterior terminar. O sidecar agora serializa a SÍNTESE (sidecar.py,
  // `_sintetizar_serializado`) — isso evita a corrupção do pipeline do
  // Kokoro, mas não garante ORDEM: o `ThreadPoolExecutor` do lado Python não
  // promete servir as requisições na ordem de chegada, então a resposta da
  // sentença 2 podia voltar (e ser emitida ao renderer) antes da 1. Por
  // `turnoId` (uma sequência de fala — resposta do agente, fala por conta
  // própria, ou uma frase solta, ver index.ts): cada chamada só manda a
  // PRÓXIMA requisição ao sidecar depois que a anterior da MESMA sequência
  // respondeu, garantindo que o evento `voz-audio` chegue ao renderer na
  // ordem de geração. Sequências (turnoId) DIFERENTES continuam paralelas.
  private filasFala = new Map<string, Promise<unknown>>()

  constructor(private opts: Opcoes) {}

  get pronto(): boolean {
    return this.status.estado === 'pronto'
  }

  /**
   * G.14 §7 — escuta depois do reload (docs/G14-REVISAO-DO-FRONTEND.md §7):
   * `onStatus` (opts) só dispara nas TRANSIÇÕES de `definirStatus` — uma
   * janela nascida depois desse ponto (reload do renderer) nunca recebeu
   * nenhuma. `index.ts` usa este getter em `did-finish-load` para reemitir o
   * estado ATUAL, sem esperar a PRÓXIMA transição (que pode nunca vir, se o
   * sidecar já estiver parado no estado que vai ficar).
   */
  get estadoAtual(): VoiceStatus {
    return this.status
  }

  private caminhoPython(): string {
    const venv = join(this.opts.raizProjeto, 'voice', '.venv', 'Scripts', 'python.exe')
    return existsSync(venv) ? venv : 'python'
  }

  /** Sobe o sidecar e resolve quando ele emitir `ready`. Idempotente. */
  async iniciar(): Promise<void> {
    if (this.pronto) return
    if (this.booting) return this.booting

    this.booting = new Promise<void>((resolve, reject) => {
      const script = this.opts.comandoSidecar?.script ?? join(this.opts.raizProjeto, 'voice', 'sidecar.py')
      if (!existsSync(script)) {
        const msg = `sidecar não encontrado em ${script}`
        this.definirStatus({ estado: 'erro', mensagem: msg })
        reject(new Error(msg))
        return
      }

      this.definirStatus({ estado: 'carregando' })
      this.opts.log.write('voz-iniciando', { script })

      const comando = this.opts.comandoSidecar?.comando ?? this.caminhoPython()
      const proc = spawn(comando, [script], {
        cwd: this.opts.comandoSidecar ? process.cwd() : join(this.opts.raizProjeto, 'voice'),
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' }
      })
      this.proc = proc

      const timer = setTimeout(() => {
        const msg = 'sidecar não respondeu a tempo'
        this.definirStatus({ estado: 'erro', mensagem: msg })
        reject(new Error(msg))
      }, BOOT_TIMEOUT_MS)

      proc.stderr?.on('data', (d: Buffer) => {
        const texto = d.toString().trim()
        if (texto) this.opts.log.write('voz-stderr', { texto: texto.slice(0, 500) })
      })

      proc.on('error', (err) => {
        clearTimeout(timer)
        this.definirStatus({ estado: 'erro', mensagem: err.message })
        this.opts.log.write('voz-erro', { erro: err.message })
        reject(err)
      })

      proc.on('exit', (code) => {
        clearTimeout(timer)
        this.opts.log.write('voz-encerrado', { code })
        this.limpar(new Error(`sidecar encerrou (código ${code})`))
        if (this.status.estado !== 'erro') {
          this.definirStatus({ estado: 'parado' })
        }
        this.booting = null
      })

      this.leitor = createInterface({ input: proc.stdout! })
      this.leitor.on('line', (linha) => {
        let msg: Resposta
        try {
          msg = JSON.parse(linha)
        } catch {
          return // linha de ruído: ignora
        }

        if (msg.event === 'ready') {
          clearTimeout(timer)
          this.definirStatus({
            estado: 'pronto',
            device: String(msg.device ?? '?'),
            engine: String(msg.tts_engine ?? '?')
          })
          this.opts.log.write('voz-pronta', msg as Record<string, unknown>)
          resolve()
          return
        }

        const pendente = msg.id ? this.pendentes.get(msg.id) : undefined
        if (pendente) {
          clearTimeout(pendente.timer)
          this.pendentes.delete(msg.id!)
          pendente.resolve(msg)
        }
      })
    })

    return this.booting
  }

  private definirStatus(s: VoiceStatus): void {
    this.status = s
    this.opts.onStatus(s)
  }

  private limpar(erro: Error): void {
    for (const [, p] of this.pendentes) {
      clearTimeout(p.timer)
      p.reject(erro)
    }
    this.pendentes.clear()
    // O sidecar que reiniciar não tem mais o buffer de nenhuma sessão parcial
    // em andamento: seguir mandando pedaços para um `id` velho só acumularia
    // erro atrás de erro. `sessao.falhou` cairia sozinho no primeiro pedaço
    // (o `enviar` já rejeita sem sidecar), mas limpar aqui evita o estado
    // órfão enquanto o novo sidecar sobe.
    this.sessoesParciais.clear()
    this.filasParciais.clear()
    this.filasFala.clear()
    this.proc = null
    this.leitor?.close()
    this.leitor = null
  }

  private enviar(payload: Record<string, unknown>): Promise<Resposta> {
    return new Promise((resolve, reject) => {
      if (!this.proc?.stdin?.writable) {
        reject(new Error('sidecar indisponível'))
        return
      }
      const id = String(this.proximoId++)
      const timer = setTimeout(() => {
        this.pendentes.delete(id)
        reject(new Error('sidecar demorou demais'))
      }, PEDIDO_TIMEOUT_MS)

      this.pendentes.set(id, { resolve, reject, timer })
      this.proc.stdin.write(JSON.stringify({ ...payload, id }) + '\n')
    })
  }

  /** PCM16 16 kHz mono (base64) → texto. */
  async transcrever(audioBase64: string): Promise<string> {
    const r = await this.enviar({ cmd: 'transcribe', audio: audioBase64 })
    if (!r.ok) throw new Error(r.erro ?? 'falha ao transcrever')
    return (r.text ?? '').trim()
  }

  /**
   * Fase 8a: um pedaço de uma fala em andamento. `id` agrupa os pedaços da
   * MESMA fala (o `Gravador` gera um por gravação); `final` diz se este é
   * o bloco de fechamento — nesse caso `base64` já é o ÁUDIO INTEIRO (o
   * gravador acumula do jeito de sempre), então mesmo sem nenhum pedaço
   * anterior a transcrição sai correta.
   *
   * Delega ao sidecar (`transcribe_partial`) enquanto a sessão não falhou;
   * a partir do primeiro erro, ignora o sidecar e usa `transcrever()` (a
   * passada única de sempre) — ver `SessaoParcial`.
   */
  async transcreverParcial(id: string, base64: string, final: boolean): Promise<TranscricaoParcial> {
    const anterior = this.filasParciais.get(id) ?? Promise.resolve<TranscricaoParcial>({})
    const tarefa = anterior.then(
      () => this.transcreverParcialOrdenado(id, base64, final),
      () => this.transcreverParcialOrdenado(id, base64, final) // pedaço anterior rejeitou: este não herda o erro
    )
    if (final) {
      // Nada mais deste `id` vem depois do bloco final: libera a fila para
      // não vazar memória numa sessão de voz que fica o dia todo aberta.
      void tarefa.finally(() => {
        if (this.filasParciais.get(id) === tarefa) this.filasParciais.delete(id)
      })
    } else {
      this.filasParciais.set(id, tarefa)
    }
    return tarefa
  }

  private async transcreverParcialOrdenado(
    id: string,
    base64: string,
    final: boolean
  ): Promise<TranscricaoParcial> {
    const sessao = this.sessoesParciais.get(id) ?? { falhou: false }
    this.sessoesParciais.set(id, sessao)
    if (final) this.sessoesParciais.delete(id)

    if (!sessao.falhou) {
      try {
        const r = await this.enviar({ cmd: 'transcribe_partial', audioId: id, audio: base64, final })
        if (!r.ok) throw new Error(r.erro ?? 'falha na transcrição parcial')
        return final ? { texto: String(r.text ?? '').trim() } : { parcial: String(r.parcial ?? '').trim() }
      } catch {
        sessao.falhou = true // dali pra frente (inclusive este pedaço, se não for o final): caminho antigo
      }
    }

    // Caminho antigo: só faz sentido no bloco final (é o único que carrega
    // o áudio inteiro) — um pedaço parcial perdido não tem com o que ajudar
    // e não é prejuízo: o bloco final ainda chega inteiro.
    if (!final) return {}
    return { texto: await this.transcrever(base64) }
  }

  /**
   * G.10.7 (docs/G10-CONVERSA.md §10.7): pergunta ao Smart Turn v2 se a
   * CAUDA da fala acumulada até agora (gravador.ts decide a janela, ~8s)
   * parece terminada. Sem fila por sessão como `transcreverParcial` — cada
   * pergunta é independente, não pertence a uma sequência que precise sair
   * em ordem (o chamador em `index.ts` já correlaciona pelo `invoke`).
   * REJEITA (não resolve `false`) quando o sidecar não tem o modelo
   * carregado ou a chamada falha — `gravador.ts` trata a rejeição como
   * "detector indisponível" e cai para o comportamento por energia.
   */
  async perguntarFimDeTurno(
    audioBase64: string
  ): Promise<{ completo: boolean; probabilidade: number | null; ms: number | null }> {
    const r = await this.enviar({ cmd: 'end_of_turn', audio: audioBase64 })
    if (!r.ok) throw new Error(r.erro ?? 'falha ao avaliar fim de turno')
    // A probabilidade volta junto (2026-09-10): é o dado que faltava para
    // calibrar `LIMIAR` em sidecar.py — `index.ts` grava cada decisão.
    return {
      completo: r.completo === true,
      probabilidade: typeof r.probabilidade === 'number' ? r.probabilidade : null,
      ms: typeof r.ms === 'number' ? r.ms : null
    }
  }

  /**
   * Texto → áudio (base64) para o renderer tocar, em fila FIFO por
   * `turnoId` (G.9.9) — ver o comentário de `filasFala`. Sem `turnoId`,
   * cai numa fila só ('_solto'), para chamadas soltas de qualquer jeito
   * não corromperem a ordem umas das outras.
   *
   * Uma síntese que falhe não trava a fila: a próxima sentença da mesma
   * sequência é tentada mesmo assim (a fila guarda uma cópia que nunca
   * rejeita — `silenciosa`, abaixo); o ERRO desta chamada específica ainda
   * chega a QUEM CHAMOU (a `tarefa` retornada), que é quem decide o que
   * fazer com ele (index.ts grava 'voz-fala-erro' e segue em silêncio).
   */
  async falar(texto: string, turnoId = '_solto'): Promise<{ audio: string; format: string }> {
    const anterior = this.filasFala.get(turnoId) ?? Promise.resolve()
    const tarefa = anterior.then(
      () => this.falarOrdenado(texto),
      () => this.falarOrdenado(texto) // a fala anterior da fila rejeitou: esta não herda o erro
    )
    const silenciosa = tarefa.catch(() => undefined)
    this.filasFala.set(turnoId, silenciosa)
    // Sem um sinal explícito de "fim de sequência" (diferente de
    // `filasParciais`, que tem `final`): libera a entrada da Map quando
    // ESTA é a última pendente daquele turnoId, senão ela cresceria para
    // sempre (um turnoId novo por turno de conversa, pela vida do processo).
    void silenciosa.finally(() => {
      if (this.filasFala.get(turnoId) === silenciosa) this.filasFala.delete(turnoId)
    })
    return tarefa
  }

  private async falarOrdenado(texto: string): Promise<{ audio: string; format: string }> {
    const r = await this.enviar({ cmd: 'speak', text: texto })
    if (!r.ok || !r.audio) throw new Error(r.erro ?? 'falha ao sintetizar')
    return { audio: r.audio, format: r.format ?? 'wav' }
  }

  parar(): void {
    this.proc?.stdin?.end()
    this.proc?.kill()
    this.limpar(new Error('sidecar parado'))
    this.definirStatus({ estado: 'parado' })
  }
}
