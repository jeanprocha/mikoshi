/**
 * G.15 (a) — docs/G15-VELOCIDADE-DA-COMUNICACAO.md §3(a)/§6: uma conexão SSH
 * PERSISTENTE por host, no lugar de um `ssh.exe` novo (handshake ~375 ms
 * medidos) por ida avulsa. `ControlMaster`/`ControlPersist` não serve no
 * Windows (Win32-OpenSSH não implementa o socket de controle — testado e
 * documentado no §3(a) do doc) — o caminho é uma biblioteca SSH em Node puro
 * (`ssh2`, sem binário nativo: `cpu-features`/`nan` são dependências
 * OPCIONAIS do pacote, e este serviço não depende delas).
 *
 * O que este arquivo entrega:
 *  - `ServicoSsh.executar()` — um comando, uma ida, sobre a conexão viva do
 *    host (abre na primeira chamada, fica de pé depois). Substitui
 *    `execFileAsync('ssh', …)`/`spawn('ssh', …)`/`sshComEntrada(...)` nos
 *    pontos migrados (ver o §6 do doc para a lista exata).
 *  - `ServicoSsh.fluxo()` — um canal de saída CONTÍNUA (`tail -F`) sobre a
 *    mesma conexão — existe e é testado aqui, mas o `tail -F` de
 *    `trabalho.ts` continua em `spawn('ssh', …)` por ora (§6 do doc explica
 *    por quê: é o ponto mais sensível a migrar, e ficou de fora desta
 *    rodada por tempo, não por dificuldade técnica).
 *  - `analisarSshConfig`/`analisarKnownHosts` — os dois parsers mínimos que
 *    substituem "perguntar ao `ssh.exe`" por ler os mesmos arquivos que ele
 *    lê (`~/.ssh/config`, `~/.ssh/known_hosts`), funções PURAS (só texto
 *    entra, só dado estruturado sai) para `scripts/testar-ssh-vps.mjs`
 *    provar sem precisar de um `~/.ssh` de verdade no disco.
 *  - `backoffReconexao`/`RECONEXAO_MAX` — a alavanca (h) do mesmo doc:
 *    backoff exponencial com jitter e teto para a reconexão do `tail -F`
 *    (hoje um `RECONEXAO_ESPERA_MS` fixo em `trabalho.ts`) — exportado daqui
 *    porque é a MESMA ideia de espera crescente que a reconexão da conexão
 *    persistente usa internamente, só que aplicada de fora, por quem ainda
 *    reconecta via `ssh.exe`.
 *
 * ## A regra de segurança que este arquivo nunca abre mão de cumprir
 *
 * Autenticação só por chave (nunca senha, nunca `ssh-agent`) — o mesmo
 * `BatchMode=yes` de sempre, só que declarado por CONSTRUÇÃO (não passamos
 * `password` nem `agent` para o `connect()`) em vez de por flag. E a
 * identidade do HOST nunca é aceita às cegas: sem uma entrada em
 * `~/.ssh/known_hosts` para aquele host, a conexão nem tenta — ver
 * `resolverIdentidadeHost`. Isto espelha o motivo de o `ssh.exe` de hoje
 * nunca ter `StrictHostKeyChecking=no`: aceitar a chave que aparecer é abrir
 * mão exatamente do que o SSH existe para garantir.
 *
 * ## O que nunca vai para o log
 *
 * `ssh-conectado`/`ssh-caiu`/`ssh-reconectando`/`ssh-fila-cheia` carregam
 * host, tentativa, tempo de espera — nunca o script executado, nunca
 * `entrada` (stdin) nem `stdout`/`stderr` de um comando. O script pode
 * carregar caminho de atividade ou trecho de conversa; o log de auditoria
 * não é o lugar para isso (mesma régua que já vale para o resto do app).
 */
import { Client } from 'ssh2'
import type { ConnectConfig } from 'ssh2'
import { createHmac } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { join } from 'node:path'
import { PassThrough, type Readable } from 'node:stream'

/** O bastante de `AuditLog` para este arquivo — evita acoplar a um import concreto de `logger.ts`. */
export interface LogSsh {
  write(evento: string, dados?: Record<string, unknown>): void
}

const LOG_NULO: LogSsh = { write: () => {} }

// --- ~/.ssh/config: o parser mínimo (Host, HostName, User, Port, IdentityFile) ---

export type ConfigHost = {
  /** O host DE VERDADE (IP ou domínio) — o que vai para `Client#connect` e para o lookup no `known_hosts`. */
  hostName: string
  user?: string
  port: number
  /** Caminho cru do `IdentityFile`, ainda com `~` por expandir — ver `expandirTil`. */
  identityFile?: string
}

/** `*`/`?` do jeito do OpenSSH (glob simples) — o resto do "mínimo" é matching literal. */
function casaPadraoHost(padrao: string, alias: string): boolean {
  if (padrao === '*') return true
  if (padrao.startsWith('!')) return false // negação: fora do "parser mínimo" — nunca casa, nunca exclui por engano
  if (!padrao.includes('*') && !padrao.includes('?')) return padrao === alias
  const escapado = padrao.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  const regex = new RegExp(`^${escapado.replace(/\*/g, '.*').replace(/\?/g, '.')}$`)
  return regex.test(alias)
}

/**
 * Lê `~/.ssh/config` (texto já carregado — quem chama decide o disco) e
 * devolve o PRIMEIRO bloco `Host` cujo padrão casa com `alias`, com
 * `HostName`/`User`/`Port`/`IdentityFile` — exatamente o que
 * `ssh -o BatchMode=yes <alias>` também resolveria para essas cinco
 * diretivas (as únicas que este serviço precisa). `null` se nenhum bloco
 * casar — quem chama decide o que fazer (hoje: falhar com erro claro, nunca
 * inventar host).
 */
export function analisarSshConfig(texto: string, alias: string): ConfigHost | null {
  let coletando = false
  let jaColetouAlgumBloco = false
  const parcial: { hostName?: string; user?: string; port?: number; identityFile?: string } = {}

  for (const linhaBruta of texto.split(/\r?\n/)) {
    const linha = linhaBruta.trim()
    if (!linha || linha.startsWith('#')) continue
    const espaco = linha.search(/\s/)
    if (espaco === -1) continue
    const chave = linha.slice(0, espaco).toLowerCase()
    const valorBruto = linha.slice(espaco + 1).trim()
    const valor = valorBruto.replace(/^"(.*)"$/, '$1')

    if (chave === 'host') {
      // Já tínhamos um bloco casando e coletado dele — um novo `Host` fecha
      // a coleta aqui: "primeiro bloco que casa", não o último.
      if (jaColetouAlgumBloco) break
      const padroes = valor.split(/\s+/).filter(Boolean)
      coletando = padroes.some((p) => casaPadraoHost(p, alias))
      if (coletando) jaColetouAlgumBloco = true
      continue
    }
    if (!coletando) continue
    if (chave === 'hostname') parcial.hostName = valor
    else if (chave === 'user') parcial.user = valor
    else if (chave === 'port') {
      const n = Number(valor)
      if (Number.isFinite(n) && n > 0) parcial.port = n
    } else if (chave === 'identityfile') parcial.identityFile = valor
    // Outras diretivas (ServerAliveInterval, etc.) são ignoradas de
    // propósito — o "mínimo" do §3(a) é só o que este serviço usa.
  }

  if (!jaColetouAlgumBloco) return null
  return {
    hostName: parcial.hostName ?? alias,
    user: parcial.user,
    port: parcial.port ?? 22,
    identityFile: parcial.identityFile
  }
}

/** `~` → home do usuário; `~/x` → `<home>/x`. Igual à expansão que `citarRemoto` (projetos.ts) faz do lado REMOTO — aqui é o lado LOCAL (Windows). */
export function expandirTil(caminho: string, home: string): string {
  if (caminho === '~') return home
  if (caminho.startsWith('~/') || caminho.startsWith('~\\')) return join(home, caminho.slice(2))
  return caminho
}

// --- ~/.ssh/known_hosts: o parser mínimo, e a régua "nunca aceitar às cegas" ---

/**
 * Uma entrada hasheada (`HashKnownHosts yes`, formato `|1|salt|hash`) — o
 * Win32-OpenSSH usado pelo Jean não hasheia por padrão (conferido lendo
 * `~/.ssh/known_hosts` nesta máquina: entradas em texto puro), mas o parser
 * cobre o caso mesmo assim — recusar aceitar cegamente por causa de um
 * formato que o parser "mínimo" não cobriria seria pior que cobrir.
 */
function casaHostHasheado(campoHosts: string, host: string): boolean {
  const partes = campoHosts.split('|')
  if (partes.length < 4 || partes[1] !== '1') return false
  try {
    const salt = Buffer.from(partes[2], 'base64')
    const hashEsperado = Buffer.from(partes[3], 'base64')
    const hmac = createHmac('sha1', salt).update(host).digest()
    return hmac.length === hashEsperado.length && hmac.equals(hashEsperado)
  } catch {
    return false
  }
}

/**
 * Lê `~/.ssh/known_hosts` (texto já carregado) e devolve as chaves públicas
 * (bytes crus, decodificados de base64) registradas para `host` — pode haver
 * mais de uma (ed25519 E rsa E ecdsa, como no `known_hosts` real desta
 * máquina: `mikoshi`/`187.127.26.246` tem as três). Linhas `@cert-authority`/
 * `@revoked` e marcadores não suportados pelo "parser mínimo" são
 * ignorados — nunca tratados como um "sim" por acidente.
 */
export function analisarKnownHosts(texto: string, host: string): Buffer[] {
  const chaves: Buffer[] = []
  for (const linhaBruta of texto.split(/\r?\n/)) {
    const linha = linhaBruta.trim()
    if (!linha || linha.startsWith('#')) continue
    const partes = linha.split(/\s+/)
    if (partes.length < 3) continue
    const [campoHosts, , base64] = partes
    if (campoHosts.startsWith('@')) continue // @cert-authority / @revoked: fora do parser mínimo

    const casa = campoHosts.startsWith('|1|')
      ? casaHostHasheado(campoHosts, host)
      : campoHosts.split(',').some((h) => h === host || h === `[${host}]`)
    if (!casa) continue
    try {
      chaves.push(Buffer.from(base64, 'base64'))
    } catch {
      // linha malformada — ignora, não derruba as outras
    }
  }
  return chaves
}

// --- A alavanca (h): backoff exponencial com jitter e teto na reconexão do tail ---

/**
 * G.15 (h): troca o `RECONEXAO_ESPERA_MS` fixo (3000 ms, `trabalho.ts`) por
 * um que cresce 1s → 2s → 4s → 8s → 15s (teto) com jitter de 50%-100% do
 * valor nominal — evita que várias reconexões batam no mesmo instante e
 * PARA de bater na VPS a cada 3s fixos quando a rede caiu de vez.
 *
 * `RECONEXAO_MAX` caiu de 40 para 12: com o backoff FIXO de 3s, 40
 * tentativas eram até 120s no pior caso (o episódio real de 2026-09-11,
 * 03:44-03:46, foi 26 tentativas em ~2min15s). Com o backoff NOVO, 12
 * tentativas somam até 1+2+4+8+15×8=135s NOMINAIS — e o jitter só REDUZ esse
 * valor (nunca aumenta, ver a fórmula abaixo) — então o tempo até desistir
 * fica na mesma ordem de grandeza (minutos, não dezenas de minutos), com
 * MENOS handshakes tentados à toa contra uma VPS que não está respondendo
 * (exatamente o ganho que o §3(h) do doc descreve).
 */
export const RECONEXAO_MAX = 12
const RECONEXAO_BASE_MS = 1000
const RECONEXAO_TETO_MS = 15_000

export function backoffReconexao(tentativa: number): number {
  const nominal = Math.min(RECONEXAO_BASE_MS * 2 ** Math.max(0, tentativa - 1), RECONEXAO_TETO_MS)
  const jitter = 0.5 + Math.random() * 0.5 // entre 50% e 100% do nominal
  return Math.round(nominal * jitter)
}

// --- O serviço em si ---

/** O bastante de `ssh2.Client` que este serviço usa — permite um dublê nos testes (`scripts/testar-ssh-vps.mjs`) sem `Client` de verdade. */
export interface ClienteSshLike {
  on(evento: 'ready', ouvinte: () => void): this
  on(evento: 'error', ouvinte: (erro: Error) => void): this
  on(evento: 'close', ouvinte: () => void): this
  on(evento: string, ouvinte: (...args: unknown[]) => void): this
  connect(config: ConnectConfig): this
  exec(
    comando: string,
    callback: (erro: Error | undefined, canal: import('ssh2').ClientChannel) => void
  ): this
  end(): this
  destroy(): this
}

export type ResultadoComando = { stdout: string; stderr: string; codigo: number | null }

type OpcoesExecutar = {
  /** Vai para o stdin do canal — o que hoje é `sshComEntrada`/`cat > arquivo`. */
  entrada?: string
  /** Teto de tempo do comando — mata o CANAL (não a conexão) quando estoura. Padrão: `timeoutPadraoMs` do serviço. */
  timeoutMs?: number
  /** Teto de bytes por fluxo (stdout separado de stderr) — estourar fecha o canal e rejeita. Padrão: `maxBufferPadrao` do serviço. */
  maxBuffer?: number
}

type EstadoHost = {
  cliente: ClienteSshLike | null
  /** A promessa de "conectado" em curso — existe enquanto conectando OU reconectando; `null` quando há `cliente` pronto. */
  conectando: Promise<ClienteSshLike> | null
  tentativas: number
  /** Quantos chamadores de `executar`/`fluxo` estão parados esperando `conectando` resolver — é o que `filaMax` limita. */
  emFila: number
  timer: ReturnType<typeof setTimeout> | null
  fechado: boolean
  /** Erro de CONFIGURAÇÃO (sem entrada em known_hosts, sem chave, etc.) — não é de rede, então não adianta tentar de novo sozinho. */
  erroFatal: Error | null
}

const CONEXAO_TIMEOUT_MS = 15_000
const KEEPALIVE_INTERVALO_MS = 15_000
const KEEPALIVE_MAX = 3
const PADRAO_TIMEOUT_MS = 15_000
const PADRAO_MAX_BUFFER = 20 * 1024 * 1024
const PADRAO_FILA_MAX = 50

export interface OpcoesServicoSsh {
  log?: LogSsh
  /** Fábrica do cliente SSH — padrão `() => new Client()` (do pacote `ssh2`). Trocável nos testes por um dublê. */
  criarCliente?: () => ClienteSshLike
  /** Onde ficam `.ssh/config`/`.ssh/known_hosts`/as chaves padrão — padrão `os.homedir()`. Trocável nos testes. */
  homeDir?: string
  filaMax?: number
  timeoutPadraoMs?: number
  maxBufferPadrao?: number
}

/**
 * A conexão SSH persistente (G.15 (a)) — uma por host, aberta na primeira
 * chamada de `executar`/`fluxo`, reconectando sozinha com backoff quando cai.
 * Ver o comentário do topo do arquivo para o desenho completo.
 */
export class ServicoSsh {
  private readonly log: LogSsh
  private readonly criarCliente: () => ClienteSshLike
  private readonly homeDir: string
  private readonly filaMax: number
  private readonly timeoutPadraoMs: number
  private readonly maxBufferPadrao: number
  private readonly estados = new Map<string, EstadoHost>()

  constructor(opts: OpcoesServicoSsh = {}) {
    this.log = opts.log ?? LOG_NULO
    this.criarCliente = opts.criarCliente ?? (() => new Client() as unknown as ClienteSshLike)
    this.homeDir = opts.homeDir ?? homedir()
    this.filaMax = opts.filaMax ?? PADRAO_FILA_MAX
    this.timeoutPadraoMs = opts.timeoutPadraoMs ?? PADRAO_TIMEOUT_MS
    this.maxBufferPadrao = opts.maxBufferPadrao ?? PADRAO_MAX_BUFFER
  }

  /**
   * Resolve `ConfigHost` + a chave privada + as chaves conhecidas do host —
   * tudo o que `conectar` precisa antes de abrir o socket. Separado só para
   * poder ser testado (`scripts/testar-ssh-vps.mjs`) sem um `Client` de
   * verdade por trás.
   */
  private resolverIdentidadeHost(alias: string): {
    configHost: ConfigHost
    chavePrivada: Buffer
    chavesConhecidas: Buffer[]
  } {
    const caminhoConfig = join(this.homeDir, '.ssh', 'config')
    const textoConfig = existsSync(caminhoConfig) ? readFileSync(caminhoConfig, 'utf8') : ''
    const configHost = analisarSshConfig(textoConfig, alias) ?? {
      hostName: alias,
      port: 22
    }

    const caminhoIdentity = configHost.identityFile
      ? expandirTil(configHost.identityFile, this.homeDir)
      : [join(this.homeDir, '.ssh', 'id_ed25519'), join(this.homeDir, '.ssh', 'id_rsa')].find((c) =>
          existsSync(c)
        )
    if (!caminhoIdentity || !existsSync(caminhoIdentity)) {
      throw new Error(
        `sem chave privada para "${alias}" — nem IdentityFile no ~/.ssh/config nem ~/.ssh/id_ed25519 ou id_rsa existem`
      )
    }
    const chavePrivada = readFileSync(caminhoIdentity)

    const caminhoKnownHosts = join(this.homeDir, '.ssh', 'known_hosts')
    const textoKnownHosts = existsSync(caminhoKnownHosts)
      ? readFileSync(caminhoKnownHosts, 'utf8')
      : ''
    const chavesConhecidas = analisarKnownHosts(textoKnownHosts, configHost.hostName)
    if (chavesConhecidas.length === 0) {
      throw new Error(
        `sem entrada em ~/.ssh/known_hosts para "${configHost.hostName}" — recuso conectar sem verificar a ` +
          `identidade do host (rode "ssh ${alias}" manualmente uma vez para registrar, depois tente de novo)`
      )
    }

    return { configHost, chavePrivada, chavesConhecidas }
  }

  private obterEstado(host: string): EstadoHost {
    let estado = this.estados.get(host)
    if (!estado) {
      estado = {
        cliente: null,
        conectando: null,
        tentativas: 0,
        emFila: 0,
        timer: null,
        fechado: false,
        erroFatal: null
      }
      this.estados.set(host, estado)
    }
    return estado
  }

  /**
   * Devolve o cliente PRONTO do host — conecta na primeira vez, espera a
   * reconexão em curso nas seguintes (sob o teto de `filaMax`: estourar
   * rejeita na hora, nunca acumula fila sem fim).
   */
  private async obterConexao(host: string): Promise<ClienteSshLike> {
    const estado = this.obterEstado(host)
    if (estado.fechado) {
      throw new Error(`conexão com "${host}" foi fechada (fechar() já rodou) — não reabro por aqui`)
    }
    if (estado.cliente) return estado.cliente
    if (estado.erroFatal) throw estado.erroFatal

    if (!estado.conectando) {
      estado.conectando = this.conectar(host, estado)
    } else if (estado.emFila >= this.filaMax) {
      this.log.write('ssh-fila-cheia', { host, filaMax: this.filaMax })
      throw new Error(
        `fila de comandos para "${host}" está cheia (${this.filaMax}) — a reconexão está demorando, tente de novo em instantes`
      )
    }
    estado.emFila++
    try {
      return await estado.conectando
    } finally {
      estado.emFila--
    }
  }

  /**
   * O laço de conectar-e-reconectar de UM host. Resolve (nunca rejeita) só
   * quando fica pronto — erro de REDE reagenda com `backoffReconexao`; erro
   * de CONFIGURAÇÃO (sem chave, sem known_hosts) é permanente e rejeita
   * direto, sem laço (novo `executar` no mesmo host recebe o mesmo erro
   * na hora, sem martelar rede à toa por uma causa que rede não resolve).
   */
  private conectar(host: string, estado: EstadoHost): Promise<ClienteSshLike> {
    return new Promise((resolve, reject) => {
      let identidade: ReturnType<typeof this.resolverIdentidadeHost>
      try {
        identidade = this.resolverIdentidadeHost(host)
      } catch (err) {
        const erro = err instanceof Error ? err : new Error(String(err))
        estado.erroFatal = erro
        estado.conectando = null
        reject(erro)
        return
      }
      const { configHost, chavePrivada, chavesConhecidas } = identidade

      const tentar = (): void => {
        if (estado.fechado) return
        const cliente = this.criarCliente()
        let liquidado = false
        const timeoutConexao = setTimeout(() => {
          if (liquidado) return
          liquidado = true
          cliente.destroy()
          agendarNovaTentativa(`handshake passou de ${CONEXAO_TIMEOUT_MS}ms`)
        }, CONEXAO_TIMEOUT_MS)

        cliente.on('ready', () => {
          if (liquidado) return
          liquidado = true
          clearTimeout(timeoutConexao)
          estado.cliente = cliente
          estado.tentativas = 0
          this.log.write('ssh-conectado', { host })
          this.instalarQuedaDetector(host, estado, cliente)
          resolve(cliente)
        })
        cliente.on('error', (erro: Error) => {
          if (liquidado) return
          liquidado = true
          clearTimeout(timeoutConexao)
          agendarNovaTentativa(erro.message || String(erro))
        })

        cliente.connect({
          host: configHost.hostName,
          port: configHost.port,
          username: configHost.user ?? userInfo().username,
          privateKey: chavePrivada,
          readyTimeout: CONEXAO_TIMEOUT_MS,
          keepaliveInterval: KEEPALIVE_INTERVALO_MS,
          keepaliveCountMax: KEEPALIVE_MAX,
          // Só chave — nunca senha, nunca agente (mesmo espírito do
          // `BatchMode=yes` de hoje): não passar `password`/`agent` já
          // impede as duas por construção.
          hostVerifier: (chaveApresentada: Buffer) =>
            chavesConhecidas.some((k) => k.equals(chaveApresentada))
        })
      }

      const agendarNovaTentativa = (motivo: string): void => {
        if (estado.fechado) {
          reject(new Error(`conexão com "${host}" cancelada (app fechando)`))
          return
        }
        estado.tentativas++
        const esperaMs = backoffReconexao(estado.tentativas)
        this.log.write('ssh-reconectando', { host, tentativa: estado.tentativas, esperaMs, motivo })
        estado.timer = setTimeout(tentar, esperaMs)
      }

      tentar()
    })
  }

  /** Depois de pronta, uma conexão que caiu (rede, VPS reiniciada) reabre o laço — quem já tinha o `cliente` em mãos só descobre no próximo `exec` que falhar. */
  private instalarQuedaDetector(host: string, estado: EstadoHost, cliente: ClienteSshLike): void {
    const quedaTratada = { v: false }
    const queda = (): void => {
      if (quedaTratada.v) return
      quedaTratada.v = true
      if (estado.cliente !== cliente) return // já trocou de cliente por outro caminho — nada a fazer
      estado.cliente = null
      this.log.write('ssh-caiu', { host })
      if (estado.fechado) return
      estado.conectando = this.conectar(host, estado)
    }
    cliente.on('close', queda)
    cliente.on('error', queda)
  }

  /**
   * G.15 (a) — `executar(host, script, opts)`: um comando, um canal `exec`
   * sobre a conexão viva do host. Espelha a assinatura de
   * `execFileAsync('ssh', …)`/`sshComEntrada` que substitui: `entrada` vai
   * para o stdin do canal (o `cat > arquivo` de hoje), `timeoutMs` mata o
   * CANAL (a conexão continua de pé para o próximo comando), `maxBuffer`
   * estoura fechando o canal em vez de acumular memória sem fim.
   */
  async executar(
    host: string,
    script: string,
    opts: OpcoesExecutar = {}
  ): Promise<ResultadoComando> {
    const timeoutMs = opts.timeoutMs ?? this.timeoutPadraoMs
    const maxBuffer = opts.maxBuffer ?? this.maxBufferPadrao

    return new Promise<ResultadoComando>((resolve, reject) => {
      let encerrado = false
      let canalAtual: import('ssh2').ClientChannel | null = null
      const finalizar = (fn: () => void): void => {
        if (encerrado) return
        encerrado = true
        clearTimeout(timer)
        fn()
      }

      const timer = setTimeout(() => {
        // A ORDEM importa: `finalizar` primeiro (marca `encerrado` e rejeita
        // ANTES de qualquer efeito colateral síncrono) — `canal.close()` pode
        // disparar o handler de `close` NA HORA (síncrono, dependendo da
        // implementação), e se isso acontecesse antes de `encerrado` virar
        // `true` a promessa resolveria com o que sobrou em vez de rejeitar
        // com o erro de timeout.
        finalizar(() =>
          reject(new Error(`comando em "${host}" passou de ${timeoutMs}ms — encerrado`))
        )
        canalAtual?.close()
      }, timeoutMs)

      void (async (): Promise<void> => {
        let cliente: ClienteSshLike
        try {
          cliente = await this.obterConexao(host)
        } catch (err) {
          finalizar(() => reject(err instanceof Error ? err : new Error(String(err))))
          return
        }
        if (encerrado) return // já estourou o timeout enquanto esperava a conexão

        cliente.exec(script, (erro, canal) => {
          if (erro) {
            finalizar(() => reject(erro))
            return
          }
          if (encerrado) {
            canal.close()
            return
          }
          canalAtual = canal
          let stdout = ''
          let stderr = ''
          let codigo: number | null = null
          let estourou = false
          const estourar = (): void => {
            if (estourou) return
            estourou = true
            canal.close()
          }

          canal.on('data', (d: Buffer) => {
            if (estourou) return
            stdout += d.toString('utf8')
            if (Buffer.byteLength(stdout, 'utf8') > maxBuffer) estourar()
          })
          canal.stderr.on('data', (d: Buffer) => {
            if (estourou) return
            stderr += d.toString('utf8')
            if (Buffer.byteLength(stderr, 'utf8') > maxBuffer) estourar()
          })
          canal.on('exit', (c: number | null) => {
            codigo = c
          })
          canal.on('close', () => {
            finalizar(() => {
              if (estourou)
                reject(new Error(`saída de "${host}" passou do teto de ${maxBuffer} bytes`))
              else resolve({ stdout, stderr, codigo })
            })
          })
          canal.on('error', (e: Error) => finalizar(() => reject(e)))

          if (opts.entrada !== undefined) canal.end(opts.entrada, 'utf8')
          else canal.end()
        })
      })()
    })
  }

  /**
   * G.15 (a), o `fluxo -F` — um canal que fica ABERTO devolvendo dados
   * conforme chegam (o `tail -F` de hoje). Existe e é testado
   * (`scripts/testar-ssh-vps.mjs`), mas `trabalho.ts` ainda não o usa — ver
   * o comentário do topo do arquivo e o §6 do doc.
   */
  fluxo(host: string, comando: string): { stdout: Readable; matar: () => void } {
    const saida = new PassThrough()
    let canalAtual: import('ssh2').ClientChannel | null = null
    let matado = false

    void (async (): Promise<void> => {
      let cliente: ClienteSshLike
      try {
        cliente = await this.obterConexao(host)
      } catch (err) {
        saida.emit('error', err instanceof Error ? err : new Error(String(err)))
        return
      }
      if (matado) return
      cliente.exec(comando, (erro, canal) => {
        if (erro) {
          saida.emit('error', erro)
          return
        }
        if (matado) {
          canal.close()
          return
        }
        canalAtual = canal
        canal.on('data', (d: Buffer) => saida.push(d))
        canal.stderr.on('data', () => {
          // stderr do fluxo não vira dado do `stdout` devolvido — quem chama
          // decide se quer ouvir (mesmo padrão de `logarStderr` em
          // trabalho.ts hoje, que este método não reimplementa).
        })
        canal.on('close', () => saida.push(null))
        canal.on('error', (e: Error) => saida.emit('error', e))
      })
    })()

    return {
      stdout: saida,
      matar: (): void => {
        matado = true
        canalAtual?.close()
      }
    }
  }

  /** Fecha TODAS as conexões — chamado no `will-quit` (index.ts). Depois de `fechar()`, este serviço não reabre sozinho (é o fim da vida do processo mesmo). */
  fechar(): void {
    // NÃO limpa `this.estados` — um `executar()` depois de `fechar()`
    // precisa achar o estado marcado `fechado: true` e recusar (ver
    // `obterConexao`); limpar o mapa faria `obterEstado` criar um estado
    // NOVO (fechado: false) e reabrir escondido, o oposto do que `fechar()`
    // promete.
    for (const [, estado] of this.estados) {
      estado.fechado = true
      if (estado.timer) clearTimeout(estado.timer)
      estado.cliente?.end()
    }
  }
}

// --- O padrão compartilhado — para os módulos que não recebem `ServicoSsh` por injeção explícita ---
//
// `arquivosVps.ts` (funções livres, chamadas de `index.ts` em pontos que não
// são "instanciar o serviço") e `sincronizarMente.ts` (idem, chamado de
// dentro de `dispararSincronizacaoMente` em index.ts) usam este padrão
// compartilhado em vez de receber a instância por parâmetro — evita mudar a
// assinatura pública deles ou o ponto onde `index.ts` os chama, que não é
// território desta etapa (G.15 §"Território": só a INSTANCIAÇÃO em
// `index.ts` é). `TrabalhoService` e `ProjetosService`, que SÃO instanciados
// em `index.ts`, recebem o `ServicoSsh` por injeção explícita (`opts`/
// construtor) — o padrão de sempre para `log`/`projetos`.

let padrao: ServicoSsh | null = null

/** Cria (uma vez) ou devolve o `ServicoSsh` compartilhado. */
export function servicoSshPadrao(): ServicoSsh {
  if (!padrao) padrao = new ServicoSsh()
  return padrao
}

/** `index.ts` chama isto ao instanciar o serviço real (com o log de auditoria) — depois disso, `servicoSshPadrao()` devolve ESTA instância. */
export function definirServicoSshPadrao(servico: ServicoSsh): void {
  padrao = servico
}

/** `will-quit` chama isto — fecha o padrão (se existir) e esquece a instância. */
export function fecharServicoSshPadrao(): void {
  padrao?.fechar()
  padrao = null
}
