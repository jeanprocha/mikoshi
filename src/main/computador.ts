import type { MikoshiEvent } from '../shared/types'
import { registrar } from './confirmacoes'
import type { AuditLog } from './logger'

const CONFIRMACAO_TIMEOUT_MS = 5 * 60_000

/** Uma sessão de controle expira sozinha — nunca fica aberta "para sempre". */
const SESSAO_DURACAO_MS = 5 * 60_000
const SESSAO_MAX_ACOES = 60

/**
 * Texto que a Mikoshi NÃO deve digitar em lugar nenhum.
 *
 * Não é para adivinhar em que campo ela está (isso seria frágil e daria falsa
 * segurança) — é para que credenciais nunca saiam dela para o teclado, mesmo
 * que apareçam no contexto por engano. Se o Jean precisa digitar uma senha,
 * ele digita.
 */
const PARECE_SEGREDO: Array<{ re: RegExp; motivo: string }> = [
  { re: /\b(?:sk-ant-|sk-|ghp_|gho_|github_pat_|xox[baprs]-|AKIA|ASIA)[A-Za-z0-9_-]{8,}/, motivo: 'parece uma chave de API ou token' },
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, motivo: 'é uma chave privada' },
  { re: /\b(?:\d[ -]?){13,19}\b/, motivo: 'parece um número de cartão' },
  { re: /\b(?:senha|password|passwd|pwd)\s*[:=]\s*\S+/i, motivo: 'parece conter uma senha' }
]

export type DepsComputador = {
  log: AuditLog
  emit: (evt: MikoshiEvent) => void
  /** Para o indicador "controlando o PC" na UI (mesmo canal dos sentidos). */
  onAtividade: (o: { sentido: string; ativo: boolean }) => void
}

type Sessao = { tarefa: string; expiraEm: number; acoes: number }

/**
 * Controle de mouse e teclado (o "computer use" da Fase 2).
 *
 * Modelo de consentimento: por TAREFA, não por pixel. A primeira ação de
 * controle abre um cartão de confirmação descrevendo o que ela pretende
 * fazer; aprovado, isso libera uma sessão curta (5 min / 60 ações) em que
 * ela pode clicar e digitar. Um cartão por clique deixaria o recurso
 * inutilizável, e o Jean acabaria aprovando no automático — o que corrói
 * justamente o valor de perguntar.
 *
 * Contrapartidas que mantêm isso honesto: a sessão expira sozinha, cada ação
 * vai para o log de auditoria, o indicador fica visível enquanto ela controla,
 * o Ctrl+Alt+P encerra tudo na hora, e texto que pareça credencial é recusado
 * mesmo com sessão aberta.
 */
export class ComputadorService {
  private sessao: Sessao | null = null
  private proximoId = 1

  constructor(private deps: DepsComputador) {}

  /** Encerra a sessão (pânico, fim de turno, expiração). */
  encerrarSessao(motivo: string): void {
    if (!this.sessao) return
    this.deps.log.write('controle-sessao-fim', { motivo, acoes: this.sessao.acoes })
    this.sessao = null
    this.deps.onAtividade({ sentido: 'controlando o PC', ativo: false })
  }

  private sessaoValida(): boolean {
    if (!this.sessao) return false
    if (Date.now() > this.sessao.expiraEm) {
      this.encerrarSessao('expirou')
      return false
    }
    if (this.sessao.acoes >= SESSAO_MAX_ACOES) {
      this.encerrarSessao('limite de ações')
      return false
    }
    return true
  }

  /**
   * Pede ao Jean uma sessão de controle. Uma confirmação, uma tarefa.
   */
  async abrirSessao(tarefa: string): Promise<{ ok: boolean; mensagem: string }> {
    if (this.sessaoValida()) {
      return { ok: true, mensagem: `Sessão de controle já está aberta para: ${this.sessao!.tarefa}` }
    }

    const id = `controle-${this.proximoId++}`
    this.deps.log.write('controle-pedido', { id, tarefa })
    this.deps.emit({
      kind: 'tool-request',
      request: {
        id,
        toolName: 'controlar_o_pc',
        input: { tarefa },
        displayName: '🖱 Controlar o mouse e o teclado',
        description: tarefa,
        motivo: `ela vai mexer no mouse e no teclado por até ${Math.round(SESSAO_DURACAO_MS / 60_000)} minutos — enquanto isso, evite usar o computador; Ctrl+Alt+P interrompe`
      }
    })

    const aprovado = await new Promise<boolean>((resolve) => {
      let cancelar: () => void
      const settle = (v: boolean): void => {
        cancelar()
        clearTimeout(timer)
        resolve(v)
      }
      cancelar = registrar(id, settle)
      const timer = setTimeout(() => settle(false), CONFIRMACAO_TIMEOUT_MS)
    })

    this.deps.log.write('controle-decisao', { id, tarefa, aprovado })
    this.deps.emit({ kind: 'tool-resolved', id, approved: aprovado })

    if (!aprovado) return { ok: false, mensagem: 'O Jean não autorizou o controle do computador.' }

    this.sessao = { tarefa, expiraEm: Date.now() + SESSAO_DURACAO_MS, acoes: 0 }
    this.deps.onAtividade({ sentido: 'controlando o PC', ativo: true })
    this.deps.log.write('controle-sessao-inicio', { tarefa })
    return {
      ok: true,
      mensagem: `Autorizado. Você tem ${Math.round(SESSAO_DURACAO_MS / 60_000)} minutos ou ${SESSAO_MAX_ACOES} ações para: ${tarefa}`
    }
  }

  /** Toda ação de controle passa por aqui: sem sessão válida, nada acontece. */
  private async comSessao<T>(acao: string, detalhe: unknown, fn: () => Promise<T>): Promise<T> {
    if (!this.sessaoValida()) {
      throw new Error(
        'não há sessão de controle aberta — chame controlar_o_pc primeiro, explicando o que pretende fazer'
      )
    }
    this.sessao!.acoes++
    this.deps.log.write('controle-acao', { acao, detalhe, n: this.sessao!.acoes })
    return fn()
  }

  private async nut(): Promise<typeof import('@nut-tree-fork/nut-js')> {
    // Import tardio: o binário nativo só é carregado se o controle for usado
    // de fato — o app abre normalmente numa máquina onde ele não funcione.
    return import('@nut-tree-fork/nut-js')
  }

  async moverMouse(x: number, y: number): Promise<string> {
    return this.comSessao('mover_mouse', { x, y }, async () => {
      const { mouse, Point } = await this.nut()
      await mouse.setPosition(new Point(x, y))
      return `Mouse em (${x}, ${y}).`
    })
  }

  async clicar(x: number, y: number, botao: 'esquerdo' | 'direito' | 'duplo'): Promise<string> {
    return this.comSessao('clicar', { x, y, botao }, async () => {
      const { mouse, Point, Button } = await this.nut()
      await mouse.setPosition(new Point(x, y))
      if (botao === 'duplo') await mouse.doubleClick(Button.LEFT)
      else await mouse.click(botao === 'direito' ? Button.RIGHT : Button.LEFT)
      return `Cliquei (${botao}) em (${x}, ${y}).`
    })
  }

  async rolar(direcao: 'cima' | 'baixo', cliques: number): Promise<string> {
    return this.comSessao('rolar', { direcao, cliques }, async () => {
      const { mouse } = await this.nut()
      if (direcao === 'cima') await mouse.scrollUp(cliques)
      else await mouse.scrollDown(cliques)
      return `Rolei ${cliques} para ${direcao}.`
    })
  }

  async digitar(texto: string): Promise<string> {
    const suspeita = PARECE_SEGREDO.find((s) => s.re.test(texto))
    if (suspeita) {
      this.deps.log.write('controle-digitacao-recusada', { motivo: suspeita.motivo })
      throw new Error(
        `recusei digitar isso porque ${suspeita.motivo}. Peça ao Jean para digitar ele mesmo — você nunca deve digitar credenciais.`
      )
    }
    return this.comSessao('digitar', { tamanho: texto.length }, async () => {
      const { keyboard } = await this.nut()
      await keyboard.type(texto)
      return `Digitei ${texto.length} caracteres.`
    })
  }

  async teclar(teclas: string[]): Promise<string> {
    return this.comSessao('teclar', { teclas }, async () => {
      const nut = await this.nut()
      const { keyboard, Key } = nut
      const mapeadas = teclas.map((t) => {
        const k = (Key as unknown as Record<string, unknown>)[t]
        if (k === undefined) throw new Error(`tecla desconhecida: ${t}`)
        return k
      })
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await keyboard.pressKey(...(mapeadas as any))
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await keyboard.releaseKey(...(mapeadas as any))
      return `Teclei ${teclas.join('+')}.`
    })
  }
}
