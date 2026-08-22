import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname } from 'path'
import type { AuditLog } from './logger'

/** Nunca agenda além disso — protege contra "me lembra daqui a 10 anos". */
const MAX_ADIANTAMENTO_MS = 365 * 24 * 60 * 60_000
const INTERVALO_VERIFICACAO_MS = 20_000

export type Lembrete = {
  id: string
  quando: number
  texto: string
  criadoEm: number
}

type Opcoes = {
  arquivo: string
  log: AuditLog
  /** Dispara o lembrete: fala e mostra no chat. */
  aoDisparar: (lembrete: Lembrete) => void
}

/**
 * Lembretes com hora marcada ("me lembra às 15h de ligar pro dentista").
 *
 * Persistidos em disco: fechar o app não perde nada, e um lembrete cuja hora
 * passou enquanto o app estava desligado dispara assim que ele volta — melhor
 * atrasado do que silenciosamente perdido.
 *
 * É a primeira peça do modo proativo: a Mikoshi passa a procurar o Jean, não
 * só responder quando chamada.
 */
export class Lembretes {
  private lembretes: Lembrete[] = []
  private timer: NodeJS.Timeout | null = null
  private proximoId = 1

  constructor(private opts: Opcoes) {
    this.carregar()
  }

  iniciar(): void {
    if (this.timer) return
    this.timer = setInterval(() => this.verificar(), INTERVALO_VERIFICACAO_MS)
    // Verifica já no boot: pode haver lembrete vencido enquanto o app esteve
    // fechado.
    this.verificar()
  }

  parar(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  private carregar(): void {
    try {
      if (!existsSync(this.opts.arquivo)) return
      const dados = JSON.parse(readFileSync(this.opts.arquivo, 'utf8'))
      if (Array.isArray(dados)) {
        this.lembretes = dados.filter(
          (l) => l && typeof l.id === 'string' && typeof l.quando === 'number' && typeof l.texto === 'string'
        )
        const maiorId = this.lembretes
          .map((l) => Number(l.id.replace(/\D/g, '')) || 0)
          .reduce((a, b) => Math.max(a, b), 0)
        this.proximoId = maiorId + 1
      }
    } catch {
      // arquivo corrompido não pode impedir o app de abrir
    }
  }

  private salvar(): void {
    try {
      mkdirSync(dirname(this.opts.arquivo), { recursive: true })
      writeFileSync(this.opts.arquivo, JSON.stringify(this.lembretes, null, 2), 'utf8')
    } catch (err) {
      this.opts.log.write('lembrete-erro-salvar', { erro: String(err) })
    }
  }

  private verificar(): void {
    const agora = Date.now()
    const vencidos = this.lembretes.filter((l) => l.quando <= agora)
    if (vencidos.length === 0) return
    this.lembretes = this.lembretes.filter((l) => l.quando > agora)
    this.salvar()
    for (const l of vencidos) {
      const atrasoMs = agora - l.quando
      this.opts.log.write('lembrete-disparado', { id: l.id, texto: l.texto, atrasoMs })
      this.opts.aoDisparar(l)
    }
  }

  criar(quando: Date, texto: string): { ok: boolean; mensagem: string; lembrete?: Lembrete } {
    const ts = quando.getTime()
    if (!Number.isFinite(ts)) return { ok: false, mensagem: 'data/hora inválida' }
    if (ts - Date.now() > MAX_ADIANTAMENTO_MS) {
      return { ok: false, mensagem: 'isso é longe demais — no máximo um ano à frente' }
    }
    const lembrete: Lembrete = {
      id: `l${this.proximoId++}`,
      quando: ts,
      texto: texto.trim(),
      criadoEm: Date.now()
    }
    this.lembretes.push(lembrete)
    this.lembretes.sort((a, b) => a.quando - b.quando)
    this.salvar()
    this.opts.log.write('lembrete-criado', { id: lembrete.id, quando: quando.toISOString(), texto })
    return { ok: true, mensagem: `Lembrete criado para ${quando.toLocaleString('pt-BR')}.`, lembrete }
  }

  listar(): Lembrete[] {
    return [...this.lembretes].sort((a, b) => a.quando - b.quando)
  }

  cancelar(id: string): boolean {
    const antes = this.lembretes.length
    this.lembretes = this.lembretes.filter((l) => l.id !== id)
    const removeu = this.lembretes.length < antes
    if (removeu) {
      this.salvar()
      this.opts.log.write('lembrete-cancelado', { id })
    }
    return removeu
  }
}
