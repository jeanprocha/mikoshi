/**
 * O servidor da mesa (docs/G9-CABINE.md §4 9.5, Fase 2) — o transporte por
 * WebSocket que deixa a UI existir fora do Electron, e o servidor HTTP que
 * serve a página estática da mesa.
 *
 * DELIBERADAMENTE sem `import ... from 'electron'`: é o que permite o teste
 * seco (`scripts/testar-transporte.mjs`) bundlar e carregar este arquivo em
 * Node puro, sem subir o app inteiro — o mesmo motivo por trás de
 * `envelope.ts`, `ambientes.ts` e `metodologia.ts` não importarem Electron
 * (ver `docs/G9-CABINE.md` §5 e o padrão já usado por `arnesTestes.ts`).
 *
 * Sempre ligada (sem flag de ambiente): custo zero enquanto ninguém conecta
 * (só um `http.Server` parado em loopback) e é o Jean quem decide abrir a
 * porta 47822 — a mesma decisão que já vale para `arnesTestes.ts` na 47821.
 */
import { randomBytes } from 'crypto'
import { chmodSync, mkdirSync, readFile, writeFileSync } from 'fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'http'
import { extname, join } from 'path'
import { WebSocketServer, type RawData, type WebSocket } from 'ws'
import type { MikoshiEvent, ResumoAtividade, ToolRequest } from '../shared/types'

/** Porta fixa em produção — só em loopback, igual ao arnês (47821) e ao noVNC do G.9.2. */
const PORTA_PADRAO = 47822

/**
 * Um manipulador de canal (docs/G9-CABINE.md §4 9.5, entrega 2): a MESMA
 * assinatura que o mapa `despacho` de `index.ts` usa — é o que deixa o IPC e
 * o WS chamarem exatamente a mesma função, sem um segundo lugar que decide o
 * que cada canal faz (§0.3.2).
 */
export type ManipuladorCanal = (payload?: unknown) => void | Promise<void>

export type ConfigMesa = {
  /** `~/Mikoshi` — onde o token vive, fora do repositório (igual a `arnesTestes.ts`). */
  baseDir: string
  /** Pasta com `mesa.html` e os assets do build (`out/renderer` em produção). */
  diretorioEstatico: string
  /** O mesmo mapa que os `ipcMain.on` de `index.ts` registram. */
  despacho: Record<string, ManipuladorCanal>
  /** Canais que só fazem sentido dentro do Electron — a mesa recusa e loga. */
  canaisSoLocais: ReadonlySet<string>
  log: { write: (evento: string, dados?: Record<string, unknown>) => void }
  /** Só o teste seco passa isto (0 = porta efêmera escolhida pelo SO). */
  porta?: number
  /**
   * Prefixo de URL sob o qual os arquivos estáticos respondem (Fase 7b,
   * docs/G9-CABINE.md §4 9.5). Ausente = `'/'`, o comportamento de sempre.
   * Existe para `ponte/conversa.mjs` poder plugar `/auth/*` (via
   * `tratarRota`, abaixo) sem depender de nenhuma coincidência de nomes de
   * arquivo dentro de `diretorioEstatico` — hoje nenhum dos dois lados
   * (PC, VPS sem domínio) precisa mudar o padrão.
   */
  caminhoEstatico?: string
  /**
   * Gancho de autenticação por sessão (Fase 7b) — chamado no upgrade do
   * WebSocket quando o `?token=` da URL não bateu. Ausente = comportamento
   * de sempre (só o token decide). Presente = mais uma porta de entrada
   * ALÉM do token, nunca no lugar dele (o PC nunca configura isto; só
   * `ponte/conversa.mjs`, com `Autenticacao.autenticar` de
   * `src/main/autenticacao.ts`, valida o cookie de sessão da passkey).
   */
  autenticar?: (req: IncomingMessage) => boolean | Promise<boolean>
  /**
   * Rotas extra tratadas ANTES do arquivo estático (Fase 7b): devolve
   * `true` quando tratou a requisição (a mesa não tenta servir arquivo
   * nenhum) — é como `ponte/conversa.mjs` planta `/auth/*` no MESMO
   * servidor HTTP da mesa, sem abrir uma segunda porta (mesma decisão de
   * "Caddy único" da 9.5, agora um nível abaixo).
   */
  tratarRota?: (req: IncomingMessage, res: ServerResponse) => boolean | Promise<boolean>
}

const TABELA_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff'
}

function mimeDe(caminho: string): string {
  return TABELA_MIME[extname(caminho).toLowerCase()] ?? 'application/octet-stream'
}

/**
 * O servidor da mesa: HTTP (serve a página estática) + WebSocket (o
 * transporte de verdade) no mesmo `http.Server` e na mesma porta — um
 * fornecedor a menos, mesma decisão do Caddy único da 9.5.
 */
export class ServidorMesa {
  private servidorHttp: Server | null = null
  private wss: WebSocketServer | null = null
  private token = ''
  private clientes = new Set<WebSocket>()
  /**
   * Cache do que já passou por `notificar()` — não é uma segunda fonte de
   * verdade (§0.3.2), é o que permite hidratar quem conecta DEPOIS de um
   * evento sem reproduzir a sessão inteira. Substitui
   * `confirmacoes.observarPendentes` para as pendências: aquele módulo só
   * guarda `id → resolver`, sem o `ToolRequest` inteiro que o `ToolCard` da
   * mesa precisa para desenhar o cartão — os eventos `tool-request`/
   * `tool-resolved` que já atravessam `emitToRenderer` têm o dado completo.
   */
  private modelo: string | null = null
  /** G.11 (docs/G11-LINHA-DE-PASSOS.md §3): a régua da mesa acompanha o mesmo par modelo·esforço do pin do chat. */
  private esforco: 'low' | 'medium' | 'high' | null = null
  private usoContexto: { tokens: number; janela: number } | null = null
  private atividade: ResumoAtividade = null
  /** G.13 §6: a lista de atividades vivas, uma por projeto — ao lado do `atividade` de cima, mesmo motivo dele (`trabalho.ts`). */
  private atividades: NonNullable<ResumoAtividade>[] = []
  /** G.17 §I (docs/G17-DECISOES-NA-CONVERSA.md §I) — espelha o `mapeadas` do evento `atividades`, para a mesa hidratar o pin sem esperar o próximo evento. */
  private mapeadas: Record<string, number> = {}
  private pendentes = new Map<string, ToolRequest>()
  private porta_ = 0

  constructor(private cfg: ConfigMesa) {}

  /** A porta efetivamente aberta — só difere de `cfg.porta` quando ele é 0 (teste seco). */
  get porta(): number {
    return this.porta_
  }

  get arquivoToken(): string {
    return join(this.cfg.baseDir, 'mesa-token.txt')
  }

  iniciar(): void {
    this.token = randomBytes(24).toString('hex')
    try {
      mkdirSync(this.cfg.baseDir, { recursive: true })
      writeFileSync(this.arquivoToken, this.token, { encoding: 'utf8', mode: 0o600 })
      chmodSync(this.arquivoToken, 0o600)
    } catch (err) {
      this.cfg.log.write('mesa-erro', { erro: String(err) })
      return
    }

    this.servidorHttp = createServer((req, res) => this.atenderHttp(req, res))
    // G.13 §10 (docs/G13-PALCO-NO-USO-REAL.md §10): um anexo pela mesa viaja
    // em base64 dentro da mesma mensagem WS de `chat:send` — conferido contra
    // o teto de payload do pacote `ws`: o padrão dele já é 100 MiB
    // (`node_modules/ws/lib/websocket-server.js`), acima dos 64 MB que a
    // tarefa pedia como piso, então nenhuma mudança era necessária aqui.
    this.wss = new WebSocketServer({ noServer: true })

    this.servidorHttp.on('upgrade', (req, socket, head) => {
      const url = new URL(req.url ?? '', 'http://localhost')
      if (url.pathname !== '/ws') {
        socket.destroy()
        return
      }
      void this.autorizarUpgrade(req, url).then((autorizado) => {
        if (!autorizado) {
          // Completa o handshake só para poder fechar com um código PRÓPRIO
          // (4401) — destruir o socket cru não deixa o cliente distinguir
          // "token errado" de "servidor fora do ar".
          this.wss!.handleUpgrade(req, socket, head, (ws) => {
            this.cfg.log.write('mesa-token-invalido')
            ws.close(4401, 'token invalido')
          })
          return
        }
        this.wss!.handleUpgrade(req, socket, head, (ws) => this.aoConectar(ws))
      })
    })

    this.servidorHttp.on('error', (err) => this.cfg.log.write('mesa-erro', { erro: String(err) }))
    this.servidorHttp.listen(this.cfg.porta ?? PORTA_PADRAO, '127.0.0.1', () => {
      const endereco = this.servidorHttp!.address()
      this.porta_ =
        endereco && typeof endereco === 'object' ? endereco.port : (this.cfg.porta ?? PORTA_PADRAO)
      this.cfg.log.write('mesa-ligada', { porta: this.porta_, arquivoToken: this.arquivoToken })
    })
  }

  parar(): void {
    for (const cliente of this.clientes) cliente.close()
    this.clientes.clear()
    this.wss?.close()
    this.servidorHttp?.close()
    this.wss = null
    this.servidorHttp = null
  }

  /**
   * Chamado no MESMO ponto que `emitToRenderer` manda para a ilha
   * (docs/G9-CABINE.md §4 9.5, entrega 3) — todo evento que a Mikoshi já
   * emite chega aqui também, sem um segundo caminho de eventos.
   */
  notificar(evento: MikoshiEvent): void {
    this.atualizarCache(evento)
    if (this.clientes.size === 0) return
    const linha = JSON.stringify({ tipo: 'evento', evento })
    for (const cliente of this.clientes) {
      if (cliente.readyState === cliente.OPEN) cliente.send(linha)
    }
  }

  private atualizarCache(evento: MikoshiEvent): void {
    switch (evento.kind) {
      case 'session-init':
        this.modelo = evento.model
        break
      case 'modelo-trocado':
        this.modelo = evento.modelo
        this.esforco = evento.esforco
        break
      case 'uso-contexto':
        this.usoContexto = { tokens: evento.tokens, janela: evento.janela }
        break
      case 'atividade':
        this.atividade = evento.resumo
        break
      case 'atividades':
        this.atividades = evento.lista
        this.mapeadas = evento.mapeadas ?? {}
        break
      case 'tool-request':
        this.pendentes.set(evento.request.id, evento.request)
        break
      case 'tool-resolved':
        this.pendentes.delete(evento.id)
        break
      case 'panico':
        // Ctrl+Alt+P mata tudo — pendência de um turno morto não é decisão
        // (mesmo raciocínio de `useVitrine.ts` no renderer).
        this.pendentes.clear()
        break
    }
  }

  /**
   * Token válido OU (Fase 7b) o gancho `autenticar` aprovando — nunca o
   * segundo NO LUGAR do primeiro quando ele falta (`cfg.autenticar`
   * ausente = só token, o comportamento de sempre no PC do Jean).
   */
  private async autorizarUpgrade(req: IncomingMessage, url: URL): Promise<boolean> {
    if (url.searchParams.get('token') === this.token) return true
    if (!this.cfg.autenticar) return false
    try {
      return await this.cfg.autenticar(req)
    } catch (err) {
      this.cfg.log.write('mesa-erro', { erro: String(err) })
      return false
    }
  }

  private aoConectar(ws: WebSocket): void {
    // Pede a atividade FRESCA pelo mesmo despacho que a Ilha usa ao montar
    // (`atividade:pedir-ativa`) — sincroniza o cache antes de montar a
    // hidratação, em vez de confiar em o que só pode estar desatualizado.
    // Síncrono (`TrabalhoService.pedirAtividade` emite na hora), então
    // `this.atividade` já reflete a chamada quando a linha de baixo roda.
    void this.cfg.despacho['atividade:pedir-ativa']?.()
    // G.13 §6: o mesmo cuidado para a lista inteira — um cliente que conecta
    // depois de todas as transições já terem acontecido não pode ficar sem o
    // card FASES só porque chegou tarde.
    void this.cfg.despacho['atividades:pedir']?.()

    const estadoInicial = {
      tipo: 'estado-inicial' as const,
      modelo: this.modelo,
      esforco: this.esforco,
      usoContexto: this.usoContexto,
      atividade: this.atividade,
      atividades: this.atividades,
      mapeadas: this.mapeadas,
      pendencias: [...this.pendentes.values()]
    }
    ws.send(JSON.stringify(estadoInicial))

    this.clientes.add(ws)
    this.cfg.log.write('mesa-cliente-conectou', { clientes: this.clientes.size })

    ws.on('message', (dados) => this.aoReceberComando(dados))
    ws.on('close', () => {
      this.clientes.delete(ws)
      this.cfg.log.write('mesa-cliente-caiu', { clientes: this.clientes.size })
    })
    // Sem isto um erro de rede vira um 'uncaughtException' e derruba o
    // processo inteiro — um cliente problemático não pode custar os outros.
    ws.on('error', (err) => this.cfg.log.write('mesa-cliente-erro', { erro: String(err) }))
  }

  private aoReceberComando(dados: RawData): void {
    let msg: { tipo?: string; canal?: string; payload?: unknown }
    try {
      msg = JSON.parse(dados.toString())
    } catch {
      return // comando malformado — ignora, não derruba a conexão
    }
    if (msg.tipo !== 'comando' || typeof msg.canal !== 'string') return
    const canal = msg.canal

    if (this.cfg.canaisSoLocais.has(canal)) {
      this.cfg.log.write('mesa-canal-recusado', { canal })
      return
    }
    const manipulador = this.cfg.despacho[canal]
    if (!manipulador) {
      this.cfg.log.write('mesa-canal-desconhecido', { canal })
      return
    }
    void manipulador(msg.payload)
  }

  private async atenderHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // Rotas extra (Fase 7b: `/auth/*` plantado por `ponte/conversa.mjs`)
    // ANTES de qualquer outra coisa — inclusive antes do filtro de método,
    // porque `/auth/registrar/opcoes` e companhia são POST.
    if (this.cfg.tratarRota) {
      try {
        if (await this.cfg.tratarRota(req, res)) return
      } catch (err) {
        this.cfg.log.write('mesa-erro', { erro: String(err) })
        if (!res.headersSent) res.writeHead(500).end()
        return
      }
    }
    if (req.method !== 'GET') {
      res.writeHead(405).end()
      return
    }
    const url = new URL(req.url ?? '/', 'http://localhost')
    const prefixo = this.cfg.caminhoEstatico ?? '/'
    if (prefixo !== '/' && !url.pathname.startsWith(prefixo)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('não encontrado')
      return
    }
    const semPrefixo = prefixo === '/' ? url.pathname : url.pathname.slice(prefixo.length) || '/'
    const relativo = semPrefixo === '/' ? 'mesa.html' : semPrefixo.replace(/^\/+/, '')
    const caminho = join(this.cfg.diretorioEstatico, relativo)
    // Guarda contra `../../etc/passwt`-like: o caminho resolvido tem de
    // continuar dentro da pasta estática.
    if (!caminho.startsWith(this.cfg.diretorioEstatico)) {
      res.writeHead(403).end()
      return
    }
    readFile(caminho, (err, dados) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('não encontrado')
        return
      }
      res.writeHead(200, { 'Content-Type': mimeDe(caminho) })
      res.end(dados)
    })
  }
}
