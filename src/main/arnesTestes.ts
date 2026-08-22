import { randomBytes } from 'crypto'
import { chmodSync, mkdirSync, writeFileSync } from 'fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'http'
import { dirname } from 'path'
import { observarPendentes, responder as responderConfirmacao } from './confirmacoes'
import type { AuditLog } from './logger'
import type { RegistradorDeTurno, ResumoTurno } from './turno'

const PORTA = 47821
const TIMEOUT_TURNO_MS = 180_000

type Opcoes = {
  registrador: RegistradorDeTurno
  log: AuditLog
  /** Arquivo onde o token é gravado, para quem for testar ler. */
  arquivoToken: string
  /** Injeta a mensagem no MESMO caminho de uma mensagem digitada. */
  enviar: (texto: string) => void
  /** Zera a conversa (mesmo caminho do botão "nova conversa" do app). */
  novaConversa: () => Promise<void>
}

/**
 * Canal local para dirigir a Mikoshi por script — usado para medir qualidade
 * (comparar modelos, rodar um roteiro de testes) sem alguém digitar tudo à mão.
 *
 * Isto é uma superfície de ataque de verdade: quem consegue falar com esta
 * porta manda numa assistente que executa comandos no PC do Jean. Por isso:
 *
 * - desligado por padrão (só existe com MIKOSHI_TESTE=1);
 * - escuta apenas em 127.0.0.1, nunca na rede;
 * - exige um token sorteado a cada boot, gravado num arquivo da pasta do Jean;
 * - marca cada mensagem como origem "teste" no log, para o histórico nunca
 *   confundir um turno de script com um pedido real dele.
 *
 * Confirmações: rodando por script não há ninguém para clicar no cartão, e o
 * turno ficaria preso até o timeout (aconteceu na primeira execução do
 * roteiro). Por isso o arnês responde sozinho — NEGANDO por padrão, que é a
 * direção segura: o teste mede se ela PEDIU confirmação, não executa a ação
 * perigosa. Quem quiser testar o caminho da aprovação manda
 * `confirmacoes: "aprovar"` explicitamente.
 */
export class ArnesTestes {
  private servidor: Server | null = null
  private token = ''
  /** Como responder às confirmações do turno em andamento. */
  private politica: 'negar' | 'aprovar' = 'negar'

  constructor(private opts: Opcoes) {}

  iniciar(): void {
    if (process.env.MIKOSHI_TESTE !== '1') return

    this.token = randomBytes(24).toString('hex')
    try {
      mkdirSync(dirname(this.opts.arquivoToken), { recursive: true })
      writeFileSync(this.opts.arquivoToken, this.token, { encoding: 'utf8', mode: 0o600 })
      chmodSync(this.opts.arquivoToken, 0o600)
    } catch (err) {
      this.opts.log.write('arnes-erro', { erro: String(err) })
      return
    }

    this.servidor = createServer((req, res) => {
      void this.tratar(req, res)
    })
    this.servidor.on('error', (err) => this.opts.log.write('arnes-erro', { erro: String(err) }))
    this.servidor.listen(PORTA, '127.0.0.1', () => {
      this.opts.log.write('arnes-ligado', { porta: PORTA, arquivoToken: this.opts.arquivoToken })
    })

    observarPendentes((id) => {
      const aprovar = this.politica === 'aprovar'
      this.opts.log.write('arnes-confirmacao-automatica', { id, aprovar })
      // Assíncrono de propósito: deixa quem registrou terminar de montar o
      // estado antes de a resposta chegar.
      setImmediate(() => responderConfirmacao(id, aprovar))
    })
  }

  parar(): void {
    observarPendentes(null)
    this.servidor?.close()
    this.servidor = null
  }

  private async tratar(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const responder = (status: number, corpo: unknown): void => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(corpo))
    }

    if (req.method !== 'POST' || req.url !== '/mensagem') {
      responder(404, { erro: 'use POST /mensagem' })
      return
    }

    let bruto = ''
    for await (const pedaco of req) bruto += pedaco
    let corpo: {
      token?: string
      texto?: string
      confirmacoes?: 'negar' | 'aprovar'
      novaConversa?: boolean
    }
    try {
      corpo = JSON.parse(bruto)
    } catch {
      responder(400, { erro: 'JSON inválido' })
      return
    }

    if (corpo.token !== this.token) {
      this.opts.log.write('arnes-token-invalido')
      responder(403, { erro: 'token inválido' })
      return
    }
    const texto = (corpo.texto ?? '').trim()
    if (!texto) {
      responder(400, { erro: 'texto vazio' })
      return
    }

    this.politica = corpo.confirmacoes === 'aprovar' ? 'aprovar' : 'negar'

    // Sem isto, a segunda rodada do roteiro herdava a primeira e a Mikoshi
    // dizia (com razão) "já fiz isso antes" — medição contaminada.
    if (corpo.novaConversa) {
      this.opts.log.write('arnes-nova-conversa')
      await this.opts.novaConversa()
    }

    // A espera é registrada ANTES de enviar: um turno rápido poderia
    // terminar antes de começarmos a escutar.
    const espera: Promise<ResumoTurno> = this.opts.registrador.aguardar(TIMEOUT_TURNO_MS)
    this.opts.enviar(texto)
    responder(200, await espera)
  }
}
