import { execFile, spawn, type ChildProcess } from 'child_process'
import { createInterface } from 'readline'
import { join } from 'path'
import { promisify } from 'util'
import type { ItemTrabalho, MikoshiEvent } from '../shared/types'
import { decidir } from './envelope'
import type { AuditLog } from './logger'
import type { Lixeira } from './lixeira'
import type { Projeto, ProjetosService } from './projetos'

const execFileAsync = promisify(execFile)
const SSH_TIMEOUT_MS = 15_000
const SCP_TIMEOUT_MS = 30_000
const NPM_INSTALL_TIMEOUT_MS = 3 * 60_000
// O CONFIRMATION_TIMEOUT_MS de 10 min saiu daqui na 8.3: com o envelope
// (docs/G8-MIKOSHI-SERVIDOR.md §5) nada mais ESPERA por uma resposta, então
// não há mais o que expirar — e nada é negado por silêncio.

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
  | { event: 'ferramenta-inicio'; toolUseId?: string; nome: string; input: Record<string, unknown> }
  /** A saída real da ferramenta — sem isto o espelho só narrava "usando X…" (docs/G7.8-PALCO.md §7.8.5). */
  | { event: 'ferramenta-fim'; toolUseId?: string; saida: string; erro: boolean }
  | {
      event: 'permissao-pedido'
      id: string
      toolName: string
      input: Record<string, unknown>
      title?: string
      description?: string
    }
  | {
      event: 'turno-fim'
      sessionId: string | null
      custoUsd: number
      resultado: string
      subtype: string
    }
  | { event: 'erro'; mensagem: string }

/** Itens do espelho por projeto — o suficiente para hidratar um painel recém-aberto sem sobreviver ao reinício do app. */
const ESPELHO_MAX_ITENS = 200

function escaparAspaSimples(texto: string): string {
  // 'texto' com aspa simples embutida -> 'antes'\''depois' (padrão POSIX).
  return texto.replace(/'/g, `'\\''`)
}

/** Chão da §5.3 quando a pasta do projeto não revela outro home. */
const CHAO_REMOTO = '/home/jean'

/**
 * O chão de uma sessão (docs/G8-MIKOSHI-SERVIDOR.md §5.3).
 *
 * Remoto: a HOME inteira, não a pasta do projeto — a fronteira foi ampliada
 * em 2026-08-30 porque a atividade escreve em `~/atividades/`, FORA do
 * projeto; do jeito anterior toda atividade estacionaria pedindo permissão
 * para escrever o próprio SPEC.md. Local: só a pasta do projeto, porque ali
 * não é clone descartável — são os arquivos de verdade do Jean, e o raio de
 * explosão que justifica o chão livre (§5.2) não vale.
 *
 * Só chega aqui projeto local por `executar_fase` — que é território da G.8 e
 * já pressupõe a VPS (§0.3). O caminho local mais usado, o
 * `trabalhar_no_projeto` avulso, não passa por este arquivo: vai para o
 * `subagenteProjeto.ts`, que segue com o cartão de confirmação de sempre.
 */
function raizDoEnvelope(projeto: Projeto): string {
  if (projeto.host === 'local') return projeto.pasta
  const home = projeto.pasta.match(/^(\/home\/[^/]+|\/root)(?:\/|$)/)
  return home ? home[1] : CHAO_REMOTO
}

/**
 * Orquestra sessões de trabalho na máquina do projeto (docs/G7-MODO-TRABALHO.md
 * §2/§7.3) — a "ponte". Copia `ponte/ponte-trabalho.mjs` para lá (por SSH; em
 * projeto local, roda a mesma pasta direto, sem SSH — um caminho só de
 * código, aproveitando o node_modules da própria Mikoshi por resolução de
 * módulo do Node) e conversa com o processo por stdio JSONL.
 *
 * O `canUseTool` da ponte não decide nada: cada pedido de ferramenta chega
 * aqui como evento `permissao-pedido` e a decisão volta pelo túnel. Quem
 * decide é o `envelope.ts` (§5), não mais o cartão de confirmação: dentro do
 * chão passa (guardando cópia na lixeira quando dá), e o que cai no piso ou
 * fora do chão **estaciona** — a ferramenta é negada com o motivo e a sessão
 * encerra relatando.
 *
 * Mudou na 8.3 (2026-08-31). Antes, "irreversível" virava o MESMO cartão da
 * conversa principal e a sessão ficava PARADA até alguém clicar, negando por
 * silêncio depois de 10 minutos. Isso inviabiliza trabalho autônomo: uma
 * pergunta parada travava a fila inteira, e bastava um `php -v` para pará-la
 * (§4.2). Agora nada espera — e por isso não há mais timeout.
 */
export class TrabalhoService {
  private pontesGarantidas = new Set<string>()
  private ativos = new Map<string, ChildProcess>()
  /** Ring buffer por projeto — hidrata o espelho (Espelho.tsx) ao abrir o painel sem ter visto o começo. */
  private espelhos = new Map<string, ItemTrabalho[]>()

  constructor(private opts: Opcoes) {}

  /**
   * Empurra um item para o espelho de um projeto e avisa o renderer — as
   * notas de progresso `[apelido] …` no chat SAÍRAM daqui (docs/G7.8-PALCO.md
   * §7.8.5, decisão do Jean): o progresso bruto agora vive só no painel;
   * o chat guarda conversa e confirmações.
   *
   * Público (não só uso interno): `trabalhar_no_projeto` em projeto LOCAL
   * não passa pela ponte, usa `subagenteProjeto.ts` — que empurra aqui pelo
   * mesmo cano, para o espelho cobrir os dois caminhos (achado testando a
   * 7.8.5, 2026-08-26: sem isto, o caso mais comum do Jean — projeto no
   * próprio Windows — ficava cego).
   */
  registrarNoEspelho(apelido: string, item: ItemTrabalho): void {
    const lista = this.espelhos.get(apelido) ?? []
    lista.push(item)
    if (lista.length > ESPELHO_MAX_ITENS) lista.splice(0, lista.length - ESPELHO_MAX_ITENS)
    this.espelhos.set(apelido, lista)
    // Compacto de propósito (só o tipo, não o conteúdo — isso já vai para
    // 'trabalho-tool-request' etc. quando importa) — confirma pelo log que
    // o item saiu do main, sem depender do Jean ver a tela (ele tem content
    // protection ligado; achado testando a 7.8.5, 2026-08-26).
    this.opts.log.write('trabalho-espelho-item', { apelido, tipo: item.tipo })
    this.opts.emit({ kind: 'trabalho', apelido, item })
  }

  /** Chamado pelo IPC quando o painel abre — devolve o que já aconteceu. */
  pedirEspelho(apelido: string): void {
    this.opts.emit({ kind: 'trabalho-espelho', apelido, itens: this.espelhos.get(apelido) ?? [] })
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
  private async guardarReversivel(
    projeto: Projeto,
    caminhos: string[],
    ferramenta: string
  ): Promise<number> {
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
        const { stdout } = await execFileAsync(
          'ssh',
          ['-o', 'BatchMode=yes', projeto.host, script],
          {
            timeout: SSH_TIMEOUT_MS,
            windowsHide: true,
            encoding: 'utf8'
          }
        )
        if (stdout.trim() === 'OK') guardados++
      } catch (err) {
        this.opts.log.write('trabalho-backup-erro', {
          apelido: projeto.apelido,
          caminho,
          erro: String(err).slice(0, 300)
        })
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
    const { stdout, stderr } = await execFileAsync(
      'ssh',
      ['-o', 'BatchMode=yes', projeto.host, script],
      {
        timeout: SSH_TIMEOUT_MS,
        windowsHide: true,
        encoding: 'utf8'
      }
    ).catch((err) => ({ stdout: '', stderr: String(err) }))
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
      [
        '-o',
        'BatchMode=yes',
        join(local, 'ponte-trabalho.mjs'),
        join(local, 'package.json'),
        `${host}:~/mikoshi-ponte/`
      ],
      { timeout: SCP_TIMEOUT_MS, windowsHide: true }
    )

    const { stdout } = await execFileAsync(
      'ssh',
      [
        '-o',
        'BatchMode=yes',
        host,
        'test -d ~/mikoshi-ponte/node_modules/@anthropic-ai/claude-agent-sdk && echo SIM || echo NAO'
      ],
      { timeout: SSH_TIMEOUT_MS, windowsHide: true, encoding: 'utf8' }
    )
    if (stdout.trim() !== 'SIM') {
      this.opts.log.write('ponte-instalando', { host })
      await execFileAsync(
        'ssh',
        [
          '-o',
          'BatchMode=yes',
          host,
          'cd ~/mikoshi-ponte && npm install --omit=dev --no-audit --no-fund'
        ],
        {
          timeout: NPM_INSTALL_TIMEOUT_MS,
          windowsHide: true
        }
      )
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
      throw new Error(
        `já tem uma sessão de trabalho rodando no "${projeto.apelido}" — espere terminar ou interrompa antes`
      )
    }

    await this.garantirPonte(projeto.host)

    const pedidoBase64 = Buffer.from(pedido, 'utf8').toString('base64')
    const sessaoAnterior = projeto.sessaoId ?? ''
    const systemPromptBase64 = systemPrompt
      ? Buffer.from(systemPrompt, 'utf8').toString('base64')
      : undefined
    const scriptLocal = join(this.opts.raizProjeto, 'ponte', 'ponte-trabalho.mjs')

    // Pedido e system prompt vão pelo STDIN (primeira linha), não por argv:
    // um contrato de executor + session.md + index.md passa fácil de dezenas
    // de KB, e isso estourava o limite de tamanho de linha de comando do
    // Windows ao montar `ssh host "... 'base64-gigante' ..."` — o comando
    // chegava truncado do outro lado (achado testando a 7.6, "zsh: unmatched
    // '"). Só `modelo`/`resume` (curtos, formato fixo) continuam por argv.
    const proc =
      projeto.host === 'local'
        ? spawn('node', [scriptLocal, modelo, sessaoAnterior], {
            cwd: projeto.pasta,
            windowsHide: true
          })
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
    this.opts.log.write('trabalho-iniciado', {
      apelido: projeto.apelido,
      host: projeto.host,
      modelo,
      retomando: Boolean(sessaoAnterior)
    })
    this.registrarNoEspelho(projeto.apelido, {
      tipo: 'inicio',
      em: Date.now(),
      texto: `iniciando (${modelo}${sessaoAnterior ? ', retomando' : ''})…`
    })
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
        if (texto)
          this.opts.log.write('trabalho-stderr', {
            apelido: projeto.apelido,
            texto: texto.slice(0, 1000)
          })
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
        finalizarUmaVez(() =>
          rejectPromise(new Error(`a ponte encerrou sem responder (código ${code})`))
        )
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
        // Cap generoso (não os 500 chars da antiga nota de chat) — aqui é
        // painel dedicado, não uma linha entre lembretes e mensagens do sistema.
        this.registrarNoEspelho(projeto.apelido, {
          tipo: 'texto',
          em: Date.now(),
          texto: msg.texto.trim().slice(0, 4000)
        })
        break

      case 'ferramenta-inicio':
        this.registrarNoEspelho(projeto.apelido, {
          tipo: 'ferramenta',
          em: Date.now(),
          nome: msg.nome,
          input: msg.input
        })
        break

      case 'ferramenta-fim':
        this.registrarNoEspelho(projeto.apelido, {
          tipo: 'saida',
          em: Date.now(),
          texto: msg.saida,
          erro: msg.erro
        })
        break

      case 'permissao-pedido': {
        // O envelope (docs/G8-MIKOSHI-SERVIDOR.md §5) decide, não mais a
        // reversibilidade sozinha: nada aqui ESPERA por um clique. Fora do
        // chão ou no piso, a ferramenta é negada com o motivo e a sessão
        // encerra relatando — em vez de congelar até alguém responder
        // (§4.2, bug 5: `php -v` virou cartão no meio de uma fase).
        const decisao = decidir(msg.toolName, msg.input, { raiz: raizDoEnvelope(projeto) })
        const aprovado = decisao.acao !== 'estacionar'

        if (decisao.acao === 'liberar-com-copia') {
          const guardados = await this.guardarReversivel(projeto, decisao.caminhos, msg.toolName)
          if (guardados > 0) {
            this.opts.emit({ kind: 'backup-feito', arquivos: decisao.caminhos })
          }
        } else if (decisao.acao === 'estacionar') {
          this.opts.log.write('trabalho-estacionado', {
            apelido: projeto.apelido,
            toolName: msg.toolName,
            motivo: decisao.motivo
          })
          this.registrarNoEspelho(projeto.apelido, {
            tipo: 'erro',
            em: Date.now(),
            mensagem: `fora do envelope: ${decisao.motivo}`
          })
        }

        this.opts.log.write('trabalho-permissao', {
          apelido: projeto.apelido,
          toolName: msg.toolName,
          acao: decisao.acao,
          aprovado
        })
        proc.stdin?.write(
          `${JSON.stringify({
            cmd: 'permissao-resposta',
            id: msg.id,
            aprovado,
            motivo: decisao.acao === 'estacionar' ? decisao.motivo : undefined
          })}\n`
        )
        break
      }

      case 'turno-fim':
        // O custo daqui NÃO entra no orçamento mensal (decisão do Jean,
        // 2026-08-25): a ponte roda no `claude` logado por OAuth na máquina
        // do projeto — consome a ASSINATURA dele, não a API paga. O
        // total_cost_usd que o SDK reporta é estimativa de referência; fica
        // neste log e no custo somado da atividade, para visibilidade, mas
        // não conta contra o limite de US$ 20 nem contra a trava dos 90%.
        this.opts.log.write('trabalho-turno-fim', {
          apelido: projeto.apelido,
          custoUsd: msg.custoUsd,
          subtype: msg.subtype,
          consumo: 'plano'
        })
        this.registrarNoEspelho(projeto.apelido, {
          tipo: 'fim',
          em: Date.now(),
          resultado: msg.resultado || '(sem resumo)',
          custoUsd: msg.custoUsd
        })
        resolverComResultado(msg.resultado || '(sem resumo)', msg.custoUsd)
        break

      case 'erro':
        this.opts.log.write('trabalho-erro', { apelido: projeto.apelido, mensagem: msg.mensagem })
        this.registrarNoEspelho(projeto.apelido, {
          tipo: 'erro',
          em: Date.now(),
          mensagem: msg.mensagem.slice(0, 500)
        })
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

  /**
   * "Assumir" (docs/G7.8-PALCO.md §7.8.6) — a saída consciente do princípio
   * 1 do produto: dentro da Mikoshi nunca se opera, só se acompanha; operar
   * é sair dela. Fecha uma sessão em andamento (se houver — sem duas mãos
   * na mesma sessão) e abre o Windows Terminal retomando a MESMA sessão do
   * SDK que ela estava conduzindo (`claude --resume`), na pasta do projeto
   * — local ou por SSH.
   */
  async assumir(apelido: string): Promise<void> {
    const projeto = this.opts.projetos.obter(apelido)
    if (!projeto) {
      // Espelho de pasta avulsa (chaveado pelo nome da pasta, sem registro
      // — ver ferramentas.ts): sem projeto registrado não há host/sessão
      // para reabrir. Limitação conhecida, dita no plano da 7.8.6.
      this.opts.emit({
        kind: 'nota',
        texto: `Não consigo assumir "${apelido}": não é um projeto registrado (registre com registrar_projeto para o assumir funcionar).`
      })
      return
    }

    const procAtivo = this.ativos.get(apelido)
    if (procAtivo) {
      this.interromper(apelido)
      await new Promise<void>((resolveEspera) => {
        const timer = setTimeout(resolveEspera, 8000)
        procAtivo.once('exit', () => {
          clearTimeout(timer)
          resolveEspera()
        })
      })
    }

    // Reler: o `sessaoId` pode ter sido atualizado pela sessão que acabou de encerrar.
    const projetoAtualizado = this.opts.projetos.obter(apelido) ?? projeto
    const sessaoId = projetoAtualizado.sessaoId
    const comandoClaude = sessaoId ? `claude --resume '${sessaoId}'` : 'claude'

    const args =
      projetoAtualizado.host === 'local'
        ? ['-d', projetoAtualizado.pasta, 'cmd', '/k', comandoClaude]
        : [
            'ssh',
            '-t',
            projetoAtualizado.host,
            `cd '${escaparAspaSimples(projetoAtualizado.pasta)}' && ${comandoClaude} ; exec $SHELL`
          ]

    const proc = spawn('wt.exe', args, { detached: true, stdio: 'ignore' })
    proc.on('error', (err) => {
      this.opts.log.write('trabalho-assumir-erro', { apelido, erro: String(err) })
      this.opts.emit({
        kind: 'nota',
        texto: `Não consegui abrir o terminal para "${apelido}": ${String(err)}`
      })
    })
    proc.unref()

    this.registrarNoEspelho(apelido, {
      tipo: 'texto',
      em: Date.now(),
      texto: '🤝 assumido pelo Jean — sessão aberta no terminal'
    })
    this.opts.log.write('trabalho-assumido', {
      apelido,
      host: projetoAtualizado.host,
      retomando: Boolean(sessaoId)
    })
  }
}
