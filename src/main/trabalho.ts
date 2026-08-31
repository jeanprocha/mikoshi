import { execFile, spawn, type ChildProcess } from 'child_process'
import { existsSync } from 'fs'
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
  /** Só no modo destacado: quem decidiu foi o envelope NA VPS — isto é o aviso, não o pedido. */
  | {
      event: 'permissao-decidida'
      toolName: string
      acao: 'liberar' | 'liberar-com-copia' | 'estacionar'
      motivo?: string
      caminhos?: string[]
      guardados?: number
    }
  /** Só no modo destacado: o `interrupt()` do SDK foi disparado pelo arquivo sentinela. */
  | { event: 'interrompido' }
  /**
   * Só no modo destacado: escrito pelo `rodar-sessao.sh`, SEMPRE, como última
   * linha. É o que diferencia "a sessão acabou" de "o arquivo parou de crescer
   * porque a ponte morreu" — sem ele, o `tail` seguiria para sempre um arquivo
   * que nunca mais muda.
   */
  | { event: 'processo-fim'; code: number }

/** Itens do espelho por projeto — o suficiente para hidratar um painel recém-aberto sem sobreviver ao reinício do app. */
const ESPELHO_MAX_ITENS = 200

function escaparAspaSimples(texto: string): string {
  // 'texto' com aspa simples embutida -> 'antes'\''depois' (padrão POSIX).
  return texto.replace(/'/g, `'\\''`)
}

/** Chão da §5.3 quando a pasta do projeto não revela outro home. */
const CHAO_REMOTO = '/home/jean'

/** Onde a ponte mora na máquina do projeto. Sem aspas: o `~` precisa expandir no shell remoto. */
const PONTE_REMOTA = '~/mikoshi-ponte'
const SESSOES_REMOTA = `${PONTE_REMOTA}/sessoes`

/**
 * Nome previsível de sessão tmux e de arquivo a partir do apelido — previsível
 * é requisito, não conveniência: é por ele que a Mikoshi reencontra um
 * trabalho que ela não iniciou nesta execução do app (reconectar, §6 Fase A),
 * e é o que o Jean vê num `tmux ls`.
 */
function chaveSessao(apelido: string): string {
  return apelido.replace(/[^A-Za-z0-9._-]/g, '_')
}

function nomeTmux(apelido: string): string {
  return `mikoshi-${chaveSessao(apelido)}`
}

type CaminhosSessao = {
  jsonl: string
  pedido: string
  interromper: string
  visto: string
}

function caminhosSessao(apelido: string): CaminhosSessao {
  const k = chaveSessao(apelido)
  return {
    jsonl: `${SESSOES_REMOTA}/${k}.jsonl`,
    pedido: `${SESSOES_REMOTA}/${k}.pedido.json`,
    interromper: `${SESSOES_REMOTA}/${k}.interromper`,
    visto: `${SESSOES_REMOTA}/${k}.jsonl.visto`
  }
}

/** Espera antes de reabrir o `tail` que caiu com a sessão remota ainda viva. */
const RECONEXAO_ESPERA_MS = 3000
/** Teto de reaberturas seguidas — rede fora do ar não vira laço infinito de ssh. */
const RECONEXAO_MAX = 40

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
 *
 * Mudou de novo na 8.4 (a Fase A da §6), e só do lado REMOTO: a sessão passa a
 * rodar destacada, sob tmux na VPS, escrevendo o fluxo de eventos num arquivo
 * lá — e a Mikoshi vira leitora daquele arquivo por `tail -F`. O parágrafo
 * acima descreve o que ainda vale para o caminho local; no remoto **a decisão
 * de permissão migrou junto com a sessão**, para o envelope compilado que roda
 * dentro da VPS (`envelope.bundle.mjs`). Tinha de migrar: a ponte pergunta
 * antes de CADA chamada de ferramenta, então destacar sem mover a decisão
 * deixaria a sessão destacada e PARADA, esperando resposta de um app que
 * fechou. Ver `executarDestacado`, `seguirArquivo` e `reconectar`.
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
   *
   * Só o caminho LOCAL passa por aqui desde a 8.4: na sessão destacada quem
   * decide é o envelope compilado dentro da VPS, e é ele que copia para
   * `~/mikoshi-ponte/lixeira/` lá mesmo (ver `guardarCopias` em
   * ponte-trabalho.mjs). Um `ssh ... cp` disparado daqui a cada Write seria o
   * round-trip que a 8.4 veio tirar — e um round-trip que some quando o app
   * do Jean fecha, que é justamente o caso que esta etapa existe para cobrir.
   */
  private guardarReversivel(caminhos: string[], ferramenta: string): number {
    let guardados = 0
    for (const caminho of caminhos) {
      if (this.opts.lixeira.guardar(caminho, ferramenta)) guardados++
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

  /**
   * Copia a ponte para o host (uma vez por host, por execução do app) e garante
   * o SDK instalado lá.
   *
   * Desde a 8.4 vão junto o **envelope compilado** (a decisão de permissão
   * mora na VPS — §5/§6) e o **rodar-sessao.sh** (o que o tmux executa).
   */
  private async garantirPonte(host: string): Promise<void> {
    if (host === 'local' || this.pontesGarantidas.has(host)) return

    const local = join(this.opts.raizProjeto, 'ponte')
    const bundle = join(local, 'envelope.bundle.mjs')
    // Falha ALTA e explicada, nunca silenciosa: sem o bundle a sessão
    // destacada subiria sem juiz de permissão. `npm run build:ponte` roda
    // sozinho no `predev` e no `prebuild`, então chegar aqui significa que
    // alguém apagou o arquivo ou rodou o app por um caminho que os pula.
    if (!existsSync(bundle)) {
      throw new Error(
        `o envelope compilado não existe em ${bundle} — rode \`npm run build:ponte\` no repositório da Mikoshi (ele é gerado de src/main/envelope.ts e não é versionado)`
      )
    }

    await execFileAsync(
      'ssh',
      ['-o', 'BatchMode=yes', host, `mkdir -p ${PONTE_REMOTA} ${SESSOES_REMOTA}`],
      {
        timeout: SSH_TIMEOUT_MS,
        windowsHide: true
      }
    )
    await execFileAsync(
      'scp',
      [
        '-o',
        'BatchMode=yes',
        join(local, 'ponte-trabalho.mjs'),
        join(local, 'package.json'),
        bundle,
        join(local, 'rodar-sessao.sh'),
        `${host}:${PONTE_REMOTA}/`
      ],
      { timeout: SCP_TIMEOUT_MS, windowsHide: true }
    )
    await execFileAsync(
      'ssh',
      ['-o', 'BatchMode=yes', host, `chmod +x ${PONTE_REMOTA}/rodar-sessao.sh`],
      { timeout: SSH_TIMEOUT_MS, windowsHide: true }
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

    // Pedido e system prompt vão pelo STDIN (primeira linha), não por argv:
    // um contrato de executor + session.md + index.md passa fácil de dezenas
    // de KB, e isso estourava o limite de tamanho de linha de comando do
    // Windows ao montar `ssh host "... 'base64-gigante' ..."` — o comando
    // chegava truncado do outro lado (achado testando a 7.6, "zsh: unmatched
    // '"). Só `modelo`/`resume` (curtos, formato fixo) continuam por argv.
    const abertura = `${JSON.stringify({
      cmd: 'iniciar',
      pedidoBase64: Buffer.from(pedido, 'utf8').toString('base64'),
      systemPromptBase64: systemPrompt
        ? Buffer.from(systemPrompt, 'utf8').toString('base64')
        : undefined
    })}\n`

    return projeto.host === 'local'
      ? this.executarInline(projeto, abertura, modelo)
      : this.executarDestacado(projeto, abertura, modelo)
  }

  /**
   * O caminho LOCAL, inalterado pela 8.4 de propósito.
   *
   * A sessão nasce e morre com o app, conversando por stdio — que é o certo
   * quando o projeto está no Windows do Jean: não há tmux, não há SSH para
   * cair, e o cartão de confirmação (o `permissao-pedido` que volta por este
   * mesmo cano) continua sendo o comportamento desejado ali (§5.4).
   */
  private executarInline(
    projeto: Projeto,
    abertura: string,
    modelo: string
  ): Promise<{ resultado: string; custoUsd: number }> {
    const sessaoAnterior = projeto.sessaoId ?? ''
    const scriptLocal = join(this.opts.raizProjeto, 'ponte', 'ponte-trabalho.mjs')
    const proc = spawn('node', [scriptLocal, modelo, sessaoAnterior], {
      cwd: projeto.pasta,
      windowsHide: true
    })

    this.ativos.set(projeto.apelido, proc)
    this.anunciarInicio(projeto, modelo, Boolean(sessaoAnterior))
    proc.stdin?.write(abertura)

    return new Promise<{ resultado: string; custoUsd: number }>((resolvePromise, rejectPromise) => {
      let finalizado = false
      const finalizarUmaVez = (fn: () => void): void => {
        if (finalizado) return
        finalizado = true
        this.ativos.delete(projeto.apelido)
        fn()
      }

      proc.stderr?.on('data', (d: Buffer) => this.logarStderr(projeto.apelido, d))

      createInterface({ input: proc.stdout! }).on('line', (linha) => {
        void this.tratarLinha(projeto, linha, proc, {
          concluir: (resultado, custoUsd) =>
            finalizarUmaVez(() => resolvePromise({ resultado, custoUsd })),
          abortar: (motivo) => finalizarUmaVez(() => rejectPromise(new Error(motivo)))
        })
      })

      proc.on('error', (err) => finalizarUmaVez(() => rejectPromise(err)))
      proc.on('exit', (code) => {
        this.opts.log.write('trabalho-encerrado', { apelido: projeto.apelido, code })
        finalizarUmaVez(() =>
          rejectPromise(new Error(`a ponte encerrou sem responder (código ${code})`))
        )
      })
    })
  }

  /**
   * O caminho REMOTO da 8.4: a sessão se destaca do app.
   *
   * Antes, o comando era `ssh host "cd <pasta> && node ponte-trabalho.mjs"` e
   * o processo remoto era FILHO daquele SSH — o app do Jean fechar (ou o
   * notebook dormir) matava o trabalho no meio. Agora são três peças
   * independentes:
   *
   *  1. **tmux** segura o processo na VPS, com nome previsível (`mikoshi-<apelido>`).
   *     Escolhido em vez de `nohup` por ser inspecionável: `tmux ls` mostra o
   *     que está rodando, e dá para `attach` e olhar com os próprios olhos —
   *     `nohup` só deixa um PID solto.
   *  2. o fluxo de eventos vira **arquivo** (`sessoes/<apelido>.jsonl`), que é
   *     o que sobrevive à queda da conexão e o que permite reconstruir o
   *     espelho depois. De quebra conserta a limitação do espelho ser um
   *     buffer em memória que morria no reinício (§6).
   *  3. a Mikoshi vira leitora: `ssh host "tail -F"`. Matar esse SSH não
   *     encosta na sessão — é o teste da etapa.
   *
   * O pedido não cabe em linha de comando (o mesmo motivo do stdin, acima), e
   * um processo sob tmux não tem stdin nosso: então ele é gravado ANTES num
   * arquivo (`<apelido>.pedido.json`) por um `ssh ... cat > arquivo`, e o
   * rodar-sessao.sh redireciona esse arquivo para a ponte.
   */
  private async executarDestacado(
    projeto: Projeto,
    abertura: string,
    modelo: string
  ): Promise<{ resultado: string; custoUsd: number }> {
    const sessaoAnterior = projeto.sessaoId ?? ''
    const c = caminhosSessao(projeto.apelido)
    const tmux = nomeTmux(projeto.apelido)
    const raiz = raizDoEnvelope(projeto)

    // Uma ida ao servidor só: recusa se já houver sessão daquele projeto viva
    // (inclusive de outra execução do app — é o preço de a sessão sobreviver a
    // nós), grava o pedido, zera o arquivo de eventos e sobe o tmux.
    const prep = [
      `mkdir -p ${SESSOES_REMOTA}`,
      `if tmux has-session -t '${tmux}' 2>/dev/null; then echo OCUPADO; exit 0; fi`,
      `cat > ${c.pedido}`,
      `rm -f ${c.interromper} ${c.visto}`,
      `: > ${c.jsonl}`,
      `tmux new-session -d -s '${tmux}' "${PONTE_REMOTA}/rodar-sessao.sh '${escaparAspaSimples(projeto.apelido)}' '${escaparAspaSimples(projeto.pasta)}' '${escaparAspaSimples(modelo)}' '${escaparAspaSimples(sessaoAnterior)}' '${escaparAspaSimples(raiz)}'"`,
      `echo OK`
    ].join('\n')

    const saida = await this.sshComEntrada(projeto.host, prep, abertura)
    if (saida.includes('OCUPADO')) {
      throw new Error(
        `já existe uma sessão tmux "${tmux}" viva na VPS para o "${projeto.apelido}" — interrompa antes (ou peça para eu reconectar)`
      )
    }
    if (!saida.includes('OK')) {
      throw new Error(`não consegui subir a sessão destacada no "${projeto.apelido}": ${saida}`)
    }

    this.anunciarInicio(projeto, modelo, Boolean(sessaoAnterior))
    this.opts.log.write('trabalho-destacado', { apelido: projeto.apelido, tmux, arquivo: c.jsonl })

    return this.seguirArquivo(projeto, { desdeLinha: 0, acompanhar: true })
  }

  /** Log e item de espelho de abertura — comum aos dois caminhos. */
  private anunciarInicio(projeto: Projeto, modelo: string, retomando: boolean): void {
    this.opts.log.write('trabalho-iniciado', {
      apelido: projeto.apelido,
      host: projeto.host,
      modelo,
      retomando
    })
    this.registrarNoEspelho(projeto.apelido, {
      tipo: 'inicio',
      em: Date.now(),
      texto: `iniciando (${modelo}${retomando ? ', retomando' : ''})…`
    })
  }

  private logarStderr(apelido: string, d: Buffer): void {
    const texto = d.toString().trim()
    if (texto) this.opts.log.write('trabalho-stderr', { apelido, texto: texto.slice(0, 1000) })
  }

  /** `ssh host <script>` com o stdin alimentado por nós — o jeito de mandar KBs sem tocar na linha de comando. */
  private sshComEntrada(host: string, script: string, entrada: string): Promise<string> {
    return new Promise<string>((resolvePromise, rejectPromise) => {
      const proc = spawn('ssh', ['-o', 'BatchMode=yes', host, script], { windowsHide: true })
      let stdout = ''
      let stderr = ''
      proc.stdout?.on('data', (d: Buffer) => (stdout += d.toString()))
      proc.stderr?.on('data', (d: Buffer) => (stderr += d.toString()))
      proc.on('error', rejectPromise)
      proc.on('close', (code) => {
        if (code === 0) resolvePromise(stdout)
        else rejectPromise(new Error(`ssh saiu com ${code}: ${(stderr || stdout).slice(0, 500)}`))
      })
      // EPIPE quando o script já decidiu OCUPADO e nem chegou no `cat`: não é erro nosso.
      proc.stdin?.on('error', () => {})
      proc.stdin?.end(entrada)
    })
  }

  /**
   * Acompanha o arquivo de eventos de uma sessão destacada.
   *
   * `desdeLinha` é o que impede item duplicado: ao reabrir um `tail` que caiu,
   * a contagem de linhas já consumidas vira o `-n +N` do próximo — a Mikoshi
   * retoma exatamente onde parou em vez de reprocessar o começo. Reconectar
   * depois de reabrir o app começa em 0 de propósito: ali o espelho está
   * vazio, e o arquivo inteiro É a reconstrução.
   */
  private seguirArquivo(
    projeto: Projeto,
    opts: { desdeLinha: number; acompanhar: boolean }
  ): Promise<{ resultado: string; custoUsd: number }> {
    const apelido = projeto.apelido
    const c = caminhosSessao(apelido)

    return new Promise<{ resultado: string; custoUsd: number }>((resolvePromise, rejectPromise) => {
      let linhas = opts.desdeLinha
      let reaberturas = 0
      let finalizado = false
      let procAtual: ChildProcess | null = null

      const finalizarUmaVez = (fn: () => void): void => {
        if (finalizado) return
        finalizado = true
        this.ativos.delete(apelido)
        procAtual?.kill()
        fn()
      }

      const abrirTail = (): void => {
        // `-F` (e não `-f`): segue pelo NOME, então um arquivo recriado ou
        // ainda inexistente não derruba o acompanhamento.
        const seguidor = opts.acompanhar ? '-F' : ''
        const proc = spawn(
          'ssh',
          [
            '-o',
            'BatchMode=yes',
            '-o',
            'ServerAliveInterval=30',
            projeto.host,
            `tail -n +${linhas + 1} ${seguidor} ${c.jsonl}`
          ],
          { windowsHide: true }
        )
        procAtual = proc
        this.ativos.set(apelido, proc)

        let jaTratouQueda = false
        const queda = (motivo: string): void => {
          if (jaTratouQueda || finalizado) return
          jaTratouQueda = true
          void reabrirOuDesistir(motivo)
        }

        proc.stderr?.on('data', (d: Buffer) => this.logarStderr(apelido, d))
        createInterface({ input: proc.stdout! }).on('line', (linha) => {
          linhas++
          void this.tratarLinha(projeto, linha, proc, {
            concluir: (resultado, custoUsd) =>
              finalizarUmaVez(() => resolvePromise({ resultado, custoUsd })),
            abortar: (motivo) => finalizarUmaVez(() => rejectPromise(new Error(motivo)))
          })
        })
        proc.on('error', (err) => queda(String(err)))
        proc.on('exit', (code) => queda(`o tail encerrou (código ${code})`))
      }

      const reabrirOuDesistir = async (motivo: string): Promise<void> => {
        // A pergunta que importa: a SESSÃO morreu, ou só a nossa janela? Se o
        // tmux continua de pé, o trabalho continua — reabrimos o tail de onde
        // paramos e ninguém percebe. É este ramo que faz o app poder cair.
        const viva = await this.sessaoViva(projeto).catch(() => false)
        if (finalizado) return
        if (!viva) {
          this.opts.log.write('trabalho-encerrado', { apelido, motivo })
          finalizarUmaVez(() =>
            rejectPromise(
              new Error(`a sessão destacada no "${apelido}" terminou sem responder (${motivo})`)
            )
          )
          return
        }
        if (++reaberturas > RECONEXAO_MAX) {
          finalizarUmaVez(() =>
            rejectPromise(
              new Error(
                `perdi contato com a sessão do "${apelido}" ${RECONEXAO_MAX} vezes seguidas — ela CONTINUA rodando na VPS (tmux ${nomeTmux(apelido)}); reconecte quando a rede voltar`
              )
            )
          )
          return
        }
        this.opts.log.write('trabalho-reconectando', { apelido, tentativa: reaberturas, motivo })
        setTimeout(() => {
          if (!finalizado) abrirTail()
        }, RECONEXAO_ESPERA_MS)
      }

      abrirTail()
    })
  }

  /** A sessão tmux daquele projeto ainda existe na máquina do projeto? */
  private async sessaoViva(projeto: Projeto): Promise<boolean> {
    if (projeto.host === 'local') return false
    const { stdout } = await execFileAsync(
      'ssh',
      [
        '-o',
        'BatchMode=yes',
        projeto.host,
        `tmux has-session -t '${nomeTmux(projeto.apelido)}' 2>/dev/null && echo VIVA || echo MORTA`
      ],
      { timeout: SSH_TIMEOUT_MS, windowsHide: true, encoding: 'utf8' }
    )
    return stdout.trim() === 'VIVA'
  }

  /**
   * Reconecta a uma sessão que o app não iniciou nesta execução — o "fechei o
   * notebook e voltei" da §6.
   *
   * Dois desfechos possíveis, e os dois importam:
   * - **viva**: relê o arquivo desde o começo (o espelho está vazio, então
   *   reler é reconstruir, não duplicar) e volta a acompanhar até o fim;
   * - **terminada enquanto estávamos fora**: lê o arquivo até o fim sem
   *   `-F`, registra o desfecho e marca o arquivo como visto — senão todo
   *   reinício do app ressuscitaria o mesmo trabalho velho no painel.
   */
  async reconectar(projeto: Projeto): Promise<'viva' | 'terminada' | 'nada'> {
    if (projeto.host === 'local' || this.ativos.has(projeto.apelido)) return 'nada'
    const c = caminhosSessao(projeto.apelido)
    const script = `if tmux has-session -t '${nomeTmux(projeto.apelido)}' 2>/dev/null; then echo VIVA; elif [ -s ${c.jsonl} ] && [ ! -f ${c.visto} ]; then echo TERMINADA; else echo NADA; fi`

    const { stdout } = await execFileAsync('ssh', ['-o', 'BatchMode=yes', projeto.host, script], {
      timeout: SSH_TIMEOUT_MS,
      windowsHide: true,
      encoding: 'utf8'
    }).catch(() => ({ stdout: 'NADA' }))
    const estado = stdout.trim()
    if (estado !== 'VIVA' && estado !== 'TERMINADA') return 'nada'

    // O arquivo é a verdade; o que estiver no espelho é um pedaço dele.
    // Zerar antes de reler é o que garante "reconstrói sem duplicar item".
    this.espelhos.delete(projeto.apelido)
    this.opts.log.write('trabalho-reconectado', { apelido: projeto.apelido, estado })
    this.registrarNoEspelho(projeto.apelido, {
      tipo: 'inicio',
      em: Date.now(),
      texto:
        estado === 'VIVA'
          ? 'reconectando à sessão que continuou rodando na VPS…'
          : 'relendo o que aconteceu enquanto o app estava fechado…'
    })

    const acompanhar = estado === 'VIVA'
    this.seguirArquivo(projeto, { desdeLinha: 0, acompanhar })
      .then(({ custoUsd }) =>
        this.opts.log.write('trabalho-reconectado-fim', { apelido: projeto.apelido, custoUsd })
      )
      .catch((err) =>
        this.opts.log.write('trabalho-reconectado-fim', {
          apelido: projeto.apelido,
          erro: String(err).slice(0, 300)
        })
      )
      .finally(() => {
        void execFileAsync('ssh', ['-o', 'BatchMode=yes', projeto.host, `touch ${c.visto}`], {
          timeout: SSH_TIMEOUT_MS,
          windowsHide: true
        }).catch(() => {})
      })

    return estado === 'VIVA' ? 'viva' : 'terminada'
  }

  /** Varre os projetos remotos ao abrir o app e reata o que ficou rodando. */
  async reconectarTudo(): Promise<void> {
    for (const projeto of this.opts.projetos.listar()) {
      if (projeto.host === 'local') continue
      try {
        await this.reconectar(projeto)
      } catch (err) {
        this.opts.log.write('trabalho-reconectar-erro', {
          apelido: projeto.apelido,
          erro: String(err).slice(0, 300)
        })
      }
    }
  }

  private async tratarLinha(
    projeto: Projeto,
    linha: string,
    proc: ChildProcess,
    fim: {
      concluir: (texto: string, custoUsd: number) => void
      abortar: (motivo: string) => void
    }
  ): Promise<void> {
    const resolverComResultado = fim.concluir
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
        // SÓ o caminho local (host: 'local') chega aqui desde a 8.4 — na
        // sessão destacada o envelope roda na própria VPS e a decisão nunca
        // atravessa o túnel (chega como 'permissao-decidida', abaixo).
        //
        // O envelope (docs/G8-MIKOSHI-SERVIDOR.md §5) decide, não mais a
        // reversibilidade sozinha: nada aqui ESPERA por um clique. Fora do
        // chão ou no piso, a ferramenta é negada com o motivo e a sessão
        // encerra relatando — em vez de congelar até alguém responder
        // (§4.2, bug 5: `php -v` virou cartão no meio de uma fase).
        const decisao = decidir(msg.toolName, msg.input, { raiz: raizDoEnvelope(projeto) })
        const aprovado = decisao.acao !== 'estacionar'

        if (decisao.acao === 'liberar-com-copia') {
          const guardados = this.guardarReversivel(decisao.caminhos, msg.toolName)
          if (guardados > 0) {
            this.opts.emit({ kind: 'backup-feito', arquivos: decisao.caminhos })
          }
        } else if (decisao.acao === 'estacionar') {
          this.registrarEstacionamento(projeto.apelido, msg.toolName, decisao.motivo)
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

      case 'permissao-decidida':
        // A decisão JÁ aconteceu, na VPS. Aqui só resta ser a janela (§0.2):
        // o log e o espelho continuam vendo tudo o que a sessão tentou, que é
        // como o Jean descobre um estacionamento sem estar presente.
        this.opts.log.write('trabalho-permissao', {
          apelido: projeto.apelido,
          toolName: msg.toolName,
          acao: msg.acao,
          aprovado: msg.acao !== 'estacionar',
          onde: 'vps'
        })
        if (msg.acao === 'estacionar') {
          this.registrarEstacionamento(projeto.apelido, msg.toolName, msg.motivo ?? '(sem motivo)')
        } else if (msg.acao === 'liberar-com-copia' && (msg.guardados ?? 0) > 0) {
          this.opts.emit({ kind: 'backup-feito', arquivos: msg.caminhos ?? [] })
        }
        break

      case 'interrompido':
        this.opts.log.write('trabalho-interrompido', { apelido: projeto.apelido })
        this.registrarNoEspelho(projeto.apelido, {
          tipo: 'texto',
          em: Date.now(),
          texto: '⏹ interrupção entregue à sessão — ela está fechando o turno'
        })
        break

      case 'processo-fim':
        // A ponte terminou. Se o `turno-fim` já veio, isto é ruído (a promessa
        // já foi resolvida e o tail já morreu). Se NÃO veio, é a única
        // notícia que existe de que o trabalho acabou mal — sem ela o tail
        // seguiria um arquivo que nunca mais cresce.
        this.opts.log.write('trabalho-encerrado', { apelido: projeto.apelido, code: msg.code })
        fim.abortar(
          `a sessão destacada no "${projeto.apelido}" encerrou sem resultado (código ${msg.code}) — veja ~/mikoshi-ponte/sessoes/${chaveSessao(projeto.apelido)}.err na máquina do projeto`
        )
        break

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

  /** Estacionamento (§5.3): o log e o espelho são como o Jean fica sabendo sem estar presente. */
  private registrarEstacionamento(apelido: string, toolName: string, motivo: string): void {
    this.opts.log.write('trabalho-estacionado', { apelido, toolName, motivo })
    this.registrarNoEspelho(apelido, {
      tipo: 'erro',
      em: Date.now(),
      mensagem: `fora do envelope: ${motivo}`
    })
  }

  /**
   * Interrompe a sessão de trabalho de um projeto específico (docs/G7 §2).
   *
   * Destacada, ela não tem mais o nosso stdin — o sinal vira um arquivo
   * sentinela que a ponte observa (ver `observarSentinela` em
   * ponte-trabalho.mjs). `tmux kill-session` foi descartado: mataria o node no
   * meio de uma ferramenta e levaria junto o `turno-fim` (custo, resumo,
   * sessionId atualizado) — e o `assumir` depende de a sessão do SDK ter
   * fechado limpa para reabrir com `claude --resume`.
   *
   * Devolve true por ter ENVIADO o pedido, não por ele ter surtido efeito — a
   * confirmação chega depois, pelo evento `interrompido`.
   */
  interromper(apelido: string): boolean {
    const proc = this.ativos.get(apelido)
    if (!proc) return false
    const projeto = this.opts.projetos.obter(apelido)
    if (projeto && projeto.host !== 'local') {
      void this.pedirParadaRemota(projeto)
      return true
    }
    proc.stdin?.write(`${JSON.stringify({ cmd: 'interromper' })}\n`)
    return true
  }

  private async pedirParadaRemota(projeto: Projeto): Promise<void> {
    const c = caminhosSessao(projeto.apelido)
    try {
      await execFileAsync(
        'ssh',
        [
          '-o',
          'BatchMode=yes',
          projeto.host,
          `mkdir -p ${SESSOES_REMOTA} && touch ${c.interromper}`
        ],
        { timeout: SSH_TIMEOUT_MS, windowsHide: true }
      )
    } catch (err) {
      this.opts.log.write('trabalho-interromper-erro', {
        apelido: projeto.apelido,
        erro: String(err).slice(0, 300)
      })
    }
  }

  /** Chamado pelo pânico (Ctrl+Alt+P) — mata TODAS as sessões de trabalho em andamento. */
  interromperTudo(): void {
    for (const apelido of [...this.ativos.keys()]) {
      this.interromper(apelido)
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
