/**
 * G.13 §7 (docs/G13-PALCO-NO-USO-REAL.md) — o terminal de verdade embutido na
 * dock lateral do chat: duas sessões, chaveadas por `tipo` ('local', o shell
 * do PC; 'vps', `ssh` para a VPS). Este arquivo é só o GERENCIADOR — nasce,
 * mantém, mata os pseudo-terminais; quem desenha é `ilha/terminal/
 * PainelTerminal.tsx` (xterm.js) e quem fala IPC é `index.ts`.
 *
 * Provado no runtime do próprio Electron (`ELECTRON_RUN_AS_NODE=1`, ABI 140,
 * ver o relatório da rodada): não há Visual Studio Build Tools nesta máquina
 * — `node-pty` compilado não serve. `@lydell/node-pty` é o pré-compilado
 * (traz o binário nativo como `optionalDependency` por plataforma).
 *
 * `spawnPty` é INJETÁVEL de propósito (o gerenciador nunca importa
 * `@lydell/node-pty` diretamente) — mesmo padrão de `TrabalhoService`/
 * `arquivosVps.ts`: a parte que decide (validação de payload, o shell local
 * certo, o buffer em anel, a coalescência de saída) é função pura ou método
 * testável sem um pseudo-terminal de verdade (`scripts/testar-terminais.mjs`,
 * com um dublê de `spawnPty`).
 *
 * Só DUAS sessões existem — a própria assinatura de `TipoTerminal` ('local'
 * | 'vps') já impede um terceiro chaveamento; não há lista, só um mapa de no
 * máximo duas entradas.
 */
import { existsSync } from 'fs'
import { delimiter, join } from 'path'
import type { IPty } from '@lydell/node-pty'
import type { TipoTerminal } from '../shared/types'

/** Teto do buffer de rolagem por sessão — o bastante para reapresentar a
 * tela ao reabrir a aba ou recarregar o renderer, sem crescer sem fim numa
 * sessão de horas (`tail -f` de um log, por exemplo). */
export const TETO_BUFFER = 256 * 1024

/** Teto por mensagem de `escrever` — o Jean cola um trecho grande sem que
 * isso vire uma escrita sem fim no pty; o que passar do teto é cortado, não
 * recusado (colar demais não é um ataque, é um acidente). */
export const TETO_ESCRITA = 64 * 1024

/** Junta pedaços de saída chegando em rajada (ex.: um `ls` colorido, um
 * `cat` grande) antes de mandar pelo IPC — sem isto, cada pedacinho de
 * poucos bytes vira uma mensagem `mikoshi:event` própria e inunda o canal. */
export const JANELA_COALESCENCIA_MS = 8

/** Assinatura de `pty.spawn` (`@lydell/node-pty`) — o gerenciador só conhece
 * este contrato, nunca o pacote real (injeção, ver o comentário do arquivo). */
export type FuncaoSpawnPty = (
  arquivo: string,
  args: string[],
  opcoes: {
    name: string
    cols: number
    rows: number
    cwd: string
    env: NodeJS.ProcessEnv
  }
) => IPty

/** O que `terminal-estado` carrega, sem o `tipo` (o chamador em `index.ts`
 * já sabe de qual sessão veio — é ele quem monta o `MikoshiEvent` completo). */
export type EstadoTerminalEmitido = {
  vivo: boolean
  codigoSaida?: number
  /** Só preenchido na resposta a `abrir` — é a rehidratação da tela. */
  buffer?: string
  /** Preenchido quando o próprio `spawnPty` falhou (ex.: `ssh.exe` ausente do PATH). */
  erro?: string
}

export type OpcoesGerenciadorTerminais = {
  spawnPty: FuncaoSpawnPty
  /** cwd do terminal local — a pasta do usuário (`app.getPath('home')`). */
  pastaUsuario: string
  /** O host da VPS para `ssh -tt <host>` — função, não valor fixo, para reler
   * o registro de projetos a cada `abrir` (mesmo padrão dinâmico de
   * `vps:listar`/`vps:ler` em `index.ts`: `() => hostVps(projetos.listar())`). */
  hostVps: () => string
  /** `process.env` do próprio Electron — filtrado por `filtrarEnvLocal` antes de repassar ao shell. */
  envBase: NodeJS.ProcessEnv
  onSaida: (tipo: TipoTerminal, dados: string) => void
  onEstado: (tipo: TipoTerminal, estado: EstadoTerminalEmitido) => void
}

type Sessao = {
  pty: IPty | null
  vivo: boolean
  codigoSaida?: number
  buffer: string
  /** Pedaços de saída ainda não esvaziados pela coalescência. */
  pendente: string
  timerCoalescencia: ReturnType<typeof setTimeout> | null
}

// --- Validação de payload vindo do renderer (funções puras) ---

export function tipoTerminalValido(v: unknown): v is TipoTerminal {
  return v === 'local' || v === 'vps'
}

/** Inteiro entre 2 e 500 — cols/rows fracionário, negativo ou absurdo (um
 * `NaN` de uma medição de célula que deu zero, por exemplo) é recusado. */
export function dimensaoValida(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 2 && v <= 500
}

export function payloadAbrirValido(
  p: unknown
): p is { tipo: TipoTerminal; cols: number; rows: number } {
  if (!p || typeof p !== 'object') return false
  const o = p as Record<string, unknown>
  return tipoTerminalValido(o.tipo) && dimensaoValida(o.cols) && dimensaoValida(o.rows)
}

/** Mesma forma de `payloadAbrirValido` — `redimensionar` pede exatamente o mesmo trio. */
export const payloadRedimensionarValido = payloadAbrirValido

export function payloadEscreverValido(p: unknown): p is { tipo: TipoTerminal; dados: string } {
  if (!p || typeof p !== 'object') return false
  const o = p as Record<string, unknown>
  return tipoTerminalValido(o.tipo) && typeof o.dados === 'string'
}

export function payloadFecharValido(p: unknown): p is { tipo: TipoTerminal } {
  if (!p || typeof p !== 'object') return false
  const o = p as Record<string, unknown>
  return tipoTerminalValido(o.tipo)
}

// --- Peças puras: env filtrado, shell local, buffer em anel ---

/** Sem isto, uma ferramenta aberta dentro do terminal embutido (`node`,
 * `npm`, um script) herdaria `ELECTRON_RUN_AS_NODE`/`NODE_OPTIONS` do próprio
 * Electron e se comportaria como se fosse ele — achado na prova real desta
 * rodada, mesmo princípio do `ELECTRON_RUN_AS_NODE=1` usado para TESTAR o
 * gerenciador (ver `scripts/provar-terminais.mjs`). */
export function filtrarEnvLocal(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const saida: NodeJS.ProcessEnv = {}
  for (const [chave, valor] of Object.entries(env)) {
    if (chave.startsWith('ELECTRON_')) continue
    if (chave === 'NODE_OPTIONS') continue
    saida[chave] = valor
  }
  return saida
}

/** Testável sem tocar o PATH real: `existeNoPath` é injetável, e o padrão
 * (`existsSync` em cada pasta do PATH) é só o "de verdade" — o teste seco
 * fabrica um `pwsh.exe` num diretório temporário e monta um PATH com ele. */
export function acharShellLocal(
  env: NodeJS.ProcessEnv,
  existeNoPath: (nome: string, dirsDoPath: string[]) => boolean = existeExecutavelNoPath
): { comando: string; args: string[] } {
  const bruto = env.PATH ?? env.Path ?? env.path ?? ''
  const dirs = bruto.split(delimiter).filter(Boolean)
  if (existeNoPath('pwsh.exe', dirs)) return { comando: 'pwsh.exe', args: ['-NoLogo'] }
  return { comando: 'powershell.exe', args: ['-NoLogo'] }
}

function existeExecutavelNoPath(nome: string, dirsDoPath: string[]): boolean {
  return dirsDoPath.some((dir) => existsSync(join(dir, nome)))
}

/** Anel com teto: junta e, se passar do teto, descarta do INÍCIO (o mais
 * antigo) — nunca do fim, que é sempre o que acabou de sair na tela. */
export function acrescentarAoBuffer(atual: string, novo: string, teto = TETO_BUFFER): string {
  const junto = atual + novo
  return junto.length > teto ? junto.slice(junto.length - teto) : junto
}

// --- O gerenciador ---

/**
 * Duas sessões, uma por `TipoTerminal`. `abrir` nunca duplica um processo
 * vivo; `escrever`/`redimensionar` são no-op silencioso contra uma sessão
 * morta ou desconhecida (o mesmo espírito de `interpretarLeitura` em
 * `arquivosVps.ts`: entrada ruim vira "nada acontece", nunca exceção que
 * derruba o processo principal).
 */
export class GerenciadorTerminais {
  private readonly sessoes = new Map<TipoTerminal, Sessao>()

  constructor(private readonly opts: OpcoesGerenciadorTerminais) {}

  private sessao(tipo: TipoTerminal): Sessao {
    let s = this.sessoes.get(tipo)
    if (!s) {
      s = { pty: null, vivo: false, buffer: '', pendente: '', timerCoalescencia: null }
      this.sessoes.set(tipo, s)
    }
    return s
  }

  /** Estado atual, sem efeito colateral — usado pelos testes e por quem
   * quiser checar "está vivo?" sem disparar `abrir`. */
  estado(tipo: TipoTerminal): { vivo: boolean; codigoSaida?: number } {
    const s = this.sessoes.get(tipo)
    return { vivo: s?.vivo ?? false, codigoSaida: s?.codigoSaida }
  }

  /**
   * Uma entrada por sessão que JÁ EXISTIU (`abrir` foi chamado ao menos uma
   * vez) — nunca inventa uma entrada para um `tipo` nunca aberto, ao
   * contrário de `estado()` acima, que devolve `{vivo:false}` tanto para
   * "nunca aberto" quanto para "encerrado" (a distinção não importava para
   * quem só queria saber "está vivo agora?"). Usado por `terminal:consultar`
   * (G.13 §7 fase B, docs/G13-PALCO-NO-USO-REAL.md): a dock lateral do chat
   * remonta o painel toda vez que a aba fecha e reabre (ou troca para outra
   * aba e volta) — sem isto o LED de uma sessão que continua viva no main
   * voltava para "nunca aberta" na hora de reabrir a aba, mesmo sem o
   * processo ter morrido. Sem buffer: só estado, nunca conteúdo — `abrir`
   * continua sendo o único caminho para reidratar o que a sessão escreveu.
   */
  estadoConhecido(): Array<{ tipo: TipoTerminal; vivo: boolean; codigoSaida?: number }> {
    return [...this.sessoes.entries()].map(([tipo, s]) => ({
      tipo,
      vivo: s.vivo,
      codigoSaida: s.codigoSaida
    }))
  }

  /**
   * `comandoInicial` (G.13 §12, docs/G13-PALCO-NO-USO-REAL.md §12) — só faz
   * sentido para `tipo: 'vps'` ("assumir": abrir já dentro do `claude
   * --resume` da arquiteta). MONTADO por quem chama (`index.ts`, a partir
   * do registro — nunca cru do renderer, ver o comentário de
   * `abrirTerminal` em `shared/types.ts`); este arquivo só decide COMO
   * entregar: se a sessão já está viva, `escrever` a linha nela (é o nosso
   * próprio shell, ela reage como qualquer comando digitado); se não,
   * entra como um argumento a mais do `ssh.exe`, e o SHELL REMOTO (que
   * herda `-tt`) executa e depois cai para dentro de `exec bash -l` — o
   * comando em si já carrega esse `exec` (ver `construirComandoAssumir` em
   * `trabalho.ts`), então este arquivo não precisa saber disso.
   */
  abrir(tipo: TipoTerminal, cols: number, rows: number, comandoInicial?: string): void {
    if (!tipoTerminalValido(tipo) || !dimensaoValida(cols) || !dimensaoValida(rows)) return
    const s = this.sessao(tipo)

    if (s.vivo && s.pty) {
      // Já vivo: não abre um segundo processo — só devolve o estado e o
      // buffer acumulado, para a aba (recém-montada, ou o renderer inteiro
      // recarregado) reapresentar a tela sem perder nada. G.13 §12: com um
      // comando de "assumir" em mãos, digita ele na sessão que já existe —
      // mesmo padrão de qualquer entrada vinda do teclado do Jean.
      this.opts.onEstado(tipo, { vivo: true, buffer: s.buffer })
      if (comandoInicial && tipo === 'vps') this.escrever(tipo, `${comandoInicial}\n`)
      return
    }

    const env = filtrarEnvLocal(this.opts.envBase)
    const { comando, args } =
      tipo === 'local'
        ? acharShellLocal(this.opts.envBase)
        : {
            comando: 'ssh.exe',
            args: comandoInicial
              ? ['-tt', this.opts.hostVps(), comandoInicial]
              : ['-tt', this.opts.hostVps()]
          }

    let pty: IPty
    try {
      pty = this.opts.spawnPty(comando, args, {
        name: 'xterm-256color',
        cols,
        rows,
        cwd: this.opts.pastaUsuario,
        env
      })
    } catch (err) {
      // ssh.exe ausente do PATH, por exemplo — a UI mostra a mensagem no
      // lugar do terminal (ver PainelTerminal.tsx), não uma tela em branco.
      this.opts.onEstado(tipo, { vivo: false, erro: String(err) })
      return
    }

    s.pty = pty
    s.vivo = true
    s.buffer = ''
    s.pendente = ''
    s.codigoSaida = undefined

    // A guarda `s.pty !== pty`: um processo antigo (fechado e logo reaberto)
    // pode entregar os últimos bytes ou o `onExit` DEPOIS de o novo já ter
    // nascido — sem ela, a morte do antigo marcaria a sessão nova como morta.
    pty.onData((dados) => {
      if (s.pty === pty) this.receberDados(tipo, s, dados)
    })
    pty.onExit(({ exitCode }) => {
      if (s.pty !== pty) return
      s.vivo = false
      s.pty = null
      s.codigoSaida = exitCode
      this.esvaziarCoalescencia(tipo, s)
      this.opts.onEstado(tipo, { vivo: false, codigoSaida: exitCode })
    })

    this.opts.onEstado(tipo, { vivo: true, buffer: '' })
  }

  private receberDados(tipo: TipoTerminal, s: Sessao, dados: string): void {
    s.buffer = acrescentarAoBuffer(s.buffer, dados, TETO_BUFFER)
    s.pendente += dados
    if (s.timerCoalescencia) return
    s.timerCoalescencia = setTimeout(
      () => this.esvaziarCoalescencia(tipo, s),
      JANELA_COALESCENCIA_MS
    )
  }

  private esvaziarCoalescencia(tipo: TipoTerminal, s: Sessao): void {
    if (s.timerCoalescencia) {
      clearTimeout(s.timerCoalescencia)
      s.timerCoalescencia = null
    }
    if (!s.pendente) return
    const dados = s.pendente
    s.pendente = ''
    this.opts.onSaida(tipo, dados)
  }

  escrever(tipo: TipoTerminal, dados: string): void {
    if (!tipoTerminalValido(tipo) || typeof dados !== 'string') return
    const s = this.sessoes.get(tipo)
    if (!s?.vivo || !s.pty) return
    s.pty.write(dados.length > TETO_ESCRITA ? dados.slice(0, TETO_ESCRITA) : dados)
  }

  redimensionar(tipo: TipoTerminal, cols: number, rows: number): void {
    if (!tipoTerminalValido(tipo) || !dimensaoValida(cols) || !dimensaoValida(rows)) return
    const s = this.sessoes.get(tipo)
    if (!s?.vivo || !s.pty) return
    try {
      s.pty.resize(cols, rows)
    } catch {
      // O processo pode ter saído entre o `vivo` checado acima e esta
      // chamada (corrida real, não hipotética — `onExit` é assíncrono) —
      // `resize` num pty morto lança, e isto é só ruído, não erro.
    }
  }

  fechar(tipo: TipoTerminal): void {
    if (!tipoTerminalValido(tipo)) return
    const s = this.sessoes.get(tipo)
    if (!s?.pty) return
    s.pty.kill()
  }

  /** Mata as duas sessões — chamado no `before-quit`/`will-quit` do app e
   * quando a janela principal é destruída (mesmo lugar onde o resto do
   * processo principal já faz sua limpeza de saída). */
  encerrarTudo(): void {
    for (const tipo of this.sessoes.keys()) this.fechar(tipo)
  }
}
