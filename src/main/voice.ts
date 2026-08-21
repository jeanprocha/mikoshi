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
  [k: string]: unknown
}

type Pendente = {
  resolve: (r: Resposta) => void
  reject: (e: Error) => void
  timer: NodeJS.Timeout
}

export type VoiceStatus =
  | { estado: 'parado' }
  | { estado: 'carregando' }
  | { estado: 'pronto'; device: string; engine: string }
  | { estado: 'erro'; mensagem: string }

type Opcoes = {
  raizProjeto: string
  log: AuditLog
  onStatus: (s: VoiceStatus) => void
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

  constructor(private opts: Opcoes) {}

  get pronto(): boolean {
    return this.status.estado === 'pronto'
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
      const script = join(this.opts.raizProjeto, 'voice', 'sidecar.py')
      if (!existsSync(script)) {
        const msg = `sidecar não encontrado em ${script}`
        this.definirStatus({ estado: 'erro', mensagem: msg })
        reject(new Error(msg))
        return
      }

      this.definirStatus({ estado: 'carregando' })
      this.opts.log.write('voz-iniciando', { script })

      const proc = spawn(this.caminhoPython(), [script], {
        cwd: join(this.opts.raizProjeto, 'voice'),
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

  /** Texto → áudio (base64) para o renderer tocar. */
  async falar(texto: string): Promise<{ audio: string; format: string }> {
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
