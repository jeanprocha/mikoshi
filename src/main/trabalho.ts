import { execFile, spawn, type ChildProcess } from 'child_process'
import { createInterface } from 'readline'
import { join } from 'path'
import { promisify } from 'util'
import type { MikoshiEvent } from '../shared/types'
import { registrar } from './confirmacoes'
import type { AuditLog } from './logger'
import type { Lixeira } from './lixeira'
import type { Projeto, ProjetosService } from './projetos'
import { classificar } from './risco'

const execFileAsync = promisify(execFile)
const SSH_TIMEOUT_MS = 15_000
const SCP_TIMEOUT_MS = 30_000
const NPM_INSTALL_TIMEOUT_MS = 3 * 60_000
/** Mesmo prazo do cartão de confirmação da conversa principal e do subagenteProjeto.ts. */
const CONFIRMATION_TIMEOUT_MS = 10 * 60_000
/** Modelo padrão de uma sessão de trabalho — mesmo ponto de partida do roteador de conversa (ROTEADOR.md). */
const MODELO_PADRAO = 'claude-sonnet-5'

type Opcoes = {
  /** Raiz do repositório da Mikoshi — onde mora ponte/ponte-trabalho.mjs (mesmo padrão de raizProjeto em index.ts). */
  raizProjeto: string
  log: AuditLog
  projetos: ProjetosService
  emit: (evt: MikoshiEvent) => void
  /** Backup para projeto LOCAL (mesma lixeira da conversa principal — o caminho já é do Windows). */
  lixeira: Lixeira
}

type LinhaPonte =
  | { event: 'sessao'; sessionId: string; modelo?: string }
  | { event: 'texto'; texto: string }
  | { event: 'ferramenta-inicio'; nome: string; input: Record<string, unknown> }
  | { event: 'permissao-pedido'; id: string; toolName: string; input: Record<string, unknown>; title?: string; description?: string }
  | { event: 'turno-fim'; sessionId: string | null; custoUsd: number; resultado: string; subtype: string }
  | { event: 'erro'; mensagem: string }

function escaparAspaSimples(texto: string): string {
  // 'texto' com aspa simples embutida -> 'antes'\''depois' (padrão POSIX).
  return texto.replace(/'/g, `'\\''`)
}

/**
 * Orquestra sessões de trabalho na máquina do projeto (docs/G7-MODO-TRABALHO.md
 * §2/§7.3) — a "ponte". Copia `ponte/ponte-trabalho.mjs` para lá (por SSH; em
 * projeto local, roda a mesma pasta direto, sem SSH — um caminho só de
 * código, aproveitando o node_modules da própria Mikoshi por resolução de
 * módulo do Node) e conversa com o processo por stdio JSONL.
 *
 * O `canUseTool` da ponte não decide nada: cada pedido de ferramenta chega
 * aqui como evento `permissao-pedido`, passa pelo MESMO `risco.ts` da
 * conversa principal, e a decisão volta pelo túnel. `livre` é liberado
 * direto; `reversível` guarda o original antes (lixeira local ou
 * `~/mikoshi-ponte/lixeira/` na máquina do projeto) e libera; `irreversível`
 * vira o MESMO cartão de confirmação da conversa principal
 * (confirmacoes.ts) — só que a ação, se aprovada, acontece na máquina do
 * projeto, não na do Jean (docs/G7-MODO-TRABALHO.md §7.4).
 */
export class TrabalhoService {
  private pontesGarantidas = new Set<string>()
  private ativos = new Map<string, ChildProcess>()

  constructor(private opts: Opcoes) {}

  private notificar(apelido: string, texto: string): void {
    this.opts.emit({ kind: 'nota', texto: `[${apelido}] ${texto}` })
  }

  /**
   * Guarda o estado atual de cada caminho antes de uma ação reversível —
   * o que permite liberar sem perguntar (docs/G7-MODO-TRABALHO.md §7.4).
   * Local usa a MESMA lixeira da conversa principal; remoto copia para
   * `~/mikoshi-ponte/lixeira/` na própria máquina do projeto (uma pasta por
   * host — não faz sentido puxar o arquivo para o Windows só para depois
   * ninguém saber de onde ele veio). Falha ao copiar não bloqueia a ação:
   * "reversível" já significa que dá para desfazer manualmente.
   */
  private async guardarReversivel(projeto: Projeto, caminhos: string[], ferramenta: string): Promise<number> {
    if (projeto.host === 'local') {
      let guardados = 0
      for (const caminho of caminhos) {
        if (this.opts.lixeira.guardar(caminho, ferramenta)) guardados++
      }
      return guardados
    }

    let guardados = 0
    for (const caminho of caminhos) {
      const c = escaparAspaSimples(caminho)
      const script = `if [ -f '${c}' ]; then mkdir -p ~/mikoshi-ponte/lixeira && cp -- '${c}' ~/mikoshi-ponte/lixeira/"$(basename '${c}').$(date +%s%N).bak" && echo OK; else echo NOVO; fi`
      try {
        const { stdout } = await execFileAsync('ssh', ['-o', 'BatchMode=yes', projeto.host, script], {
          timeout: SSH_TIMEOUT_MS,
          windowsHide: true,
          encoding: 'utf8'
        })
        if (stdout.trim() === 'OK') guardados++
      } catch (err) {
        this.opts.log.write('trabalho-backup-erro', { apelido: projeto.apelido, caminho, erro: String(err).slice(0, 300) })
      }
    }
    return guardados
  }

  /**
   * Roda um comando cru (não uma sessão de agente) na máquina do projeto —
   * a evidência que a arquiteta colhe entre fases (docs/G7.6-ATIVIDADES.md
   * §0.1/§1: "afirmação de IA não é evidência"). Quem decide se o comando é
   * seguro é sempre o chamador (risco.ts), antes de chegar aqui.
   */
  async observar(projeto: Projeto, comando: string): Promise<string> {
    if (projeto.host === 'local') {
      const { stdout, stderr } = await execFileAsync('cmd.exe', ['/d', '/s', '/c', comando], {
        cwd: projeto.pasta,
        timeout: SSH_TIMEOUT_MS,
        windowsHide: true,
        encoding: 'utf8'
      }).catch((err) => ({ stdout: '', stderr: String(err) }))
      return (stdout + stderr).trim() || '(sem saída)'
    }
    const script = `cd '${escaparAspaSimples(projeto.pasta)}' && ${comando}`
    const { stdout, stderr } = await execFileAsync('ssh', ['-o', 'BatchMode=yes', projeto.host, script], {
      timeout: SSH_TIMEOUT_MS,
      windowsHide: true,
      encoding: 'utf8'
    }).catch((err) => ({ stdout: '', stderr: String(err) }))
    return (stdout + stderr).trim() || '(sem saída)'
  }

  /** Copia a ponte para o host (uma vez por host, por execução do app) e garante o SDK instalado lá. */
  private async garantirPonte(host: string): Promise<void> {
    if (host === 'local' || this.pontesGarantidas.has(host)) return

    const local = join(this.opts.raizProjeto, 'ponte')
    await execFileAsync('ssh', ['-o', 'BatchMode=yes', host, 'mkdir -p ~/mikoshi-ponte'], {
      timeout: SSH_TIMEOUT_MS,
      windowsHide: true
    })
    await execFileAsync(
      'scp',
      ['-o', 'BatchMode=yes', join(local, 'ponte-trabalho.mjs'), join(local, 'package.json'), `${host}:~/mikoshi-ponte/`],
      { timeout: SCP_TIMEOUT_MS, windowsHide: true }
    )

    const { stdout } = await execFileAsync(
      'ssh',
      ['-o', 'BatchMode=yes', host, 'test -d ~/mikoshi-ponte/node_modules/@anthropic-ai/claude-agent-sdk && echo SIM || echo NAO'],
      { timeout: SSH_TIMEOUT_MS, windowsHide: true, encoding: 'utf8' }
    )
    if (stdout.trim() !== 'SIM') {
      this.opts.log.write('ponte-instalando', { host })
      await execFileAsync('ssh', ['-o', 'BatchMode=yes', host, 'cd ~/mikoshi-ponte && npm install --omit=dev --no-audit --no-fund'], {
        timeout: NPM_INSTALL_TIMEOUT_MS,
        windowsHide: true
      })
    }
    this.pontesGarantidas.add(host)
  }

  /**
   * Roda um pedido no projeto (retomando a sessão anterior, se houver) e
   * devolve o resultado final + o custo deste turno (para quem chama somar
   * numa atividade — docs/G7.6-ATIVIDADES.md). Progresso e permissões
   * acontecem por eventos enquanto o processo roda — ver `tratarLinha`.
   * `systemPrompt` é o "contrato do executor" da metodologia (G.7.6 §0.2),
   * quando a chamada vem de uma fase de atividade — opcional fora disso.
   */
  async executar(
    projeto: Projeto,
    pedido: string,
    modelo: string = MODELO_PADRAO,
    systemPrompt?: string
  ): Promise<{ resultado: string; custoUsd: number }> {
    if (this.ativos.has(projeto.apelido)) {
      throw new Error(`já tem uma sessão de trabalho rodando no "${projeto.apelido}" — espere terminar ou interrompa antes`)
    }

    await this.garantirPonte(projeto.host)

    const pedidoBase64 = Buffer.from(pedido, 'utf8').toString('base64')
    const sessaoAnterior = projeto.sessaoId ?? ''
    const systemPromptBase64 = systemPrompt ? Buffer.from(systemPrompt, 'utf8').toString('base64') : undefined
    const scriptLocal = join(this.opts.raizProjeto, 'ponte', 'ponte-trabalho.mjs')

    // Pedido e system prompt vão pelo STDIN (primeira linha), não por argv:
    // um contrato de executor + session.md + index.md passa fácil de dezenas
    // de KB, e isso estourava o limite de tamanho de linha de comando do
    // Windows ao montar `ssh host "... 'base64-gigante' ..."` — o comando
    // chegava truncado do outro lado (achado testando a 7.6, "zsh: unmatched
    // '"). Só `modelo`/`resume` (curtos, formato fixo) continuam por argv.
    const proc =
      projeto.host === 'local'
        ? spawn('node', [scriptLocal, modelo, sessaoAnterior], { cwd: projeto.pasta, windowsHide: true })
        : spawn(
            'ssh',
            [
              '-o',
              'BatchMode=yes',
              '-o',
              'ServerAliveInterval=30',
              projeto.host,
              `cd '${escaparAspaSimples(projeto.pasta)}' && node ~/mikoshi-ponte/ponte-trabalho.mjs '${modelo}' '${sessaoAnterior}'`
            ],
            { windowsHide: true }
          )

    this.ativos.set(projeto.apelido, proc)
    this.opts.log.write('trabalho-iniciado', { apelido: projeto.apelido, host: projeto.host, modelo, retomando: Boolean(sessaoAnterior) })
    this.notificar(projeto.apelido, `iniciando (${modelo}${sessaoAnterior ? ', retomando' : ''})…`)
    proc.stdin?.write(`${JSON.stringify({ cmd: 'iniciar', pedidoBase64, systemPromptBase64 })}\n`)

    return new Promise<{ resultado: string; custoUsd: number }>((resolvePromise, rejectPromise) => {
      let finalizado = false
      const finalizarUmaVez = (fn: () => void): void => {
        if (finalizado) return
        finalizado = true
        this.ativos.delete(projeto.apelido)
        fn()
      }

      proc.stderr?.on('data', (d: Buffer) => {
        const texto = d.toString().trim()
        if (texto) this.opts.log.write('trabalho-stderr', { apelido: projeto.apelido, texto: texto.slice(0, 1000) })
      })

      createInterface({ input: proc.stdout! }).on('line', (linha) => {
        void this.tratarLinha(projeto, linha, proc, (resultado, custoUsd) =>
          finalizarUmaVez(() => resolvePromise({ resultado, custoUsd }))
        )
      })

      proc.on('error', (err) => {
        finalizarUmaVez(() => rejectPromise(err))
      })
      proc.on('exit', (code) => {
        this.opts.log.write('trabalho-encerrado', { apelido: projeto.apelido, code })
        finalizarUmaVez(() => rejectPromise(new Error(`a ponte encerrou sem responder (código ${code})`)))
      })
    })
  }

  private async tratarLinha(
    projeto: Projeto,
    linha: string,
    proc: ChildProcess,
    resolverComResultado: (texto: string, custoUsd: number) => void
  ): Promise<void> {
    let msg: LinhaPonte
    try {
      msg = JSON.parse(linha)
    } catch {
      return // linha de ruído (ex.: log do node): ignora
    }

    switch (msg.event) {
      case 'sessao':
        this.opts.projetos.atualizarSessao(projeto.apelido, msg.sessionId)
        break

      case 'texto':
        this.notificar(projeto.apelido, msg.texto.trim().slice(0, 500))
        break

      case 'ferramenta-inicio':
        this.notificar(projeto.apelido, `usando ${msg.nome}…`)
        break

      case 'permissao-pedido': {
        const risco = classificar(msg.toolName, msg.input)
        const idGlobal = `trabalho:${projeto.apelido}:${msg.id}`
        let aprovado: boolean

        if (risco.classe === 'livre') {
          aprovado = true
        } else if (risco.classe === 'reversivel') {
          const guardados = await this.guardarReversivel(projeto, risco.caminhos, msg.toolName)
          aprovado = true
          if (guardados > 0) {
            this.opts.emit({ kind: 'backup-feito', arquivos: risco.caminhos })
          }
        } else {
          // Irreversível: o mesmo cartão de confirmação da conversa principal
          // (confirmacoes.ts + tool-request/tool-resolved) — só que a ação
          // vai acontecer na máquina do projeto, não aqui.
          this.opts.log.write('trabalho-tool-request', { apelido: projeto.apelido, toolName: msg.toolName, motivo: risco.motivo })
          this.opts.emit({
            kind: 'tool-request',
            request: {
              id: idGlobal,
              toolName: msg.toolName,
              input: msg.input,
              title: msg.title,
              displayName: `[${projeto.apelido}] ${msg.title ?? msg.toolName}`,
              description: msg.description,
              motivo: risco.motivo
            }
          })
          aprovado = await new Promise<boolean>((resolvePermissao) => {
            let cancelar: () => void
            const definir = (v: boolean): void => {
              cancelar()
              clearTimeout(timer)
              resolvePermissao(v)
            }
            cancelar = registrar(idGlobal, definir)
            const timer = setTimeout(() => definir(false), CONFIRMATION_TIMEOUT_MS)
          })
          this.opts.emit({ kind: 'tool-resolved', id: idGlobal, approved: aprovado })
        }

        this.opts.log.write('trabalho-permissao', { apelido: projeto.apelido, toolName: msg.toolName, classe: risco.classe, aprovado })
        proc.stdin?.write(`${JSON.stringify({ cmd: 'permissao-resposta', id: msg.id, aprovado })}\n`)
        break
      }

      case 'turno-fim':
        // O custo daqui NÃO entra no orçamento mensal (decisão do Jean,
        // 2026-08-25): a ponte roda no `claude` logado por OAuth na máquina
        // do projeto — consome a ASSINATURA dele, não a API paga. O
        // total_cost_usd que o SDK reporta é estimativa de referência; fica
        // neste log e no custo somado da atividade, para visibilidade, mas
        // não conta contra o limite de US$ 20 nem contra a trava dos 90%.
        this.opts.log.write('trabalho-turno-fim', { apelido: projeto.apelido, custoUsd: msg.custoUsd, subtype: msg.subtype, consumo: 'plano' })
        resolverComResultado(msg.resultado || '(sem resumo)', msg.custoUsd)
        break

      case 'erro':
        this.opts.log.write('trabalho-erro', { apelido: projeto.apelido, mensagem: msg.mensagem })
        resolverComResultado(`Deu erro na sessão remota: ${msg.mensagem.slice(0, 500)}`, 0)
        break
    }
  }

  /** Interrompe a sessão de trabalho de um projeto específico (docs/G7 §2). */
  interromper(apelido: string): boolean {
    const proc = this.ativos.get(apelido)
    if (!proc) return false
    proc.stdin?.write(`${JSON.stringify({ cmd: 'interromper' })}\n`)
    return true
  }

  /** Chamado pelo pânico (Ctrl+Alt+P) — mata TODAS as sessões de trabalho em andamento. */
  interromperTudo(): void {
    for (const [apelido, proc] of this.ativos) {
      proc.stdin?.write(`${JSON.stringify({ cmd: 'interromper' })}\n`)
      this.opts.log.write('trabalho-panico', { apelido })
    }
  }
}
