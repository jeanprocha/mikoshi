/**
 * A CONVERSA NA VPS (docs/G9-CABINE.md §3 "uma mente" e §4 9.5, Fase 7a —
 * "a mente que atende a mesa e o bolso quando o PC do Jean está desligado").
 *
 * Este arquivo NÃO importa `electron`, para bundlar e rodar em Node puro na
 * VPS (`ponte/conversa.mjs`, via `npm run build:ponte:conversa`) — mesmo
 * padrão de `mesa.ts`, `ambientes.ts`, `metodologia.ts`.
 *
 * ## Por que não é a `AgentService` de nova roupa
 *
 * `agent.ts` (`AgentService`) já resolve praticamente tudo que esta classe
 * precisaria: fila de mensagens, tradução de eventos do SDK, sessão
 * retomável. Mas ele foi desenhado para UM hospedeiro (o PC do Jean, com
 * Electron por perto) e para UMA permissividade (qualquer ferramenta
 * embutida do SDK — Bash incluído — passa pelo classificador de
 * reversibilidade de `risco.ts`, que decide se pede cartão ou passa direto).
 * A conversa da VPS precisa do oposto: **nenhuma** ferramenta embutida além
 * de `WebSearch`/`WebFetch`/`Read` (restrito ao workspace) — sem Bash, sem
 * Write em lugar nenhum, nem dentro do workspace. `risco.ts` não modela
 * "proibido para sempre", só "reversível vs. precisa de cartão"; forçar essa
 * regra ali teria significado ensinar `risco.ts` sobre um hospedeiro que ele
 * não deveria precisar conhecer.
 *
 * Por isso esta classe é NOVA, mas pequena, e REAPROVEITA o que é reaproveitável:
 * `systemPrompt()` de `agent.ts` (função pura, sem estado), `MemoriaService`,
 * `carregarPersona`, `criarFerramentasCabine`/`criarFerramentasMemoria`
 * (Fase 7a, item 1) e a central `confirmacoes.ts`. O que NÃO foi extraído de
 * `AgentService.handle()` foi a tradução de eventos do SDK: aquele método
 * mistura a tradução com efeito colateral de outras responsabilidades da
 * classe (o roteador de modelo, o acumulado de custo por sessão,
 * `this.log.write(...)` a cada branch) — extrair só a tradução exigiria
 * primeiro desacoplar essas três coisas dentro de `agent.ts`, o que é RISCO
 * (é a classe mais central do app, editada por outra frente enquanto esta
 * etapa acontece) por um ganho pequeno: os seis `kind` que a conversa emite
 * (`session-init`, `text-delta`, `tool-start`, `block-done`, `turn-done`,
 * `tool-request`) somam menos de 40 linhas. Reimplementado aqui, documentado
 * aqui — se um dia os dois lados divergirem no que um `stream_event` vira,
 * é aqui e em `agent.ts` que se corrige, os dois lugares.
 */
import { query } from '@anthropic-ai/claude-agent-sdk'
import type {
  CanUseTool,
  HookJSONOutput,
  Query,
  SDKCompactBoundaryMessage,
  SDKMessage,
  SDKUserMessage
} from '@anthropic-ai/claude-agent-sdk'
import { resolve, sep } from 'path'
import type { MikoshiEvent } from '../shared/types'
import { registrar } from './confirmacoes'
import { criarServidorEstrito } from './ferramentaEstrita'
import { criarFerramentasCabine, type ClienteCabine, type ConfirmarNaCabine } from './ferramentasCabine'
import { criarFerramentasMemoria } from './ferramentasMemoria'
import { systemPrompt } from './agent'
import { AuditLog } from './logger'
import { MemoriaService } from './memoria'
import { carregarPersona } from './persona'
import { ClienteCabineLocal } from './clienteCabineLocal'

// Reexportado para `ponte/conversa.mjs`: o despacho do canal
// `chat:tool-response` chama `responder(id, aprovado)` para resolver a MESMA
// central de confirmações que `confirmarNaCabine` usa por dentro (via
// `registrar`, acima) — precisam vir do mesmo módulo bundlado, senão cada
// import criaria seu próprio `Map` de pendentes e a resposta nunca
// encontraria o pedido (mesmo cuidado de `scripts/testar-cabine.mjs` antes
// da Fase 7a).
export { responder } from './confirmacoes'

/** `MIKOSHI_MODEL` continua sendo a válvula de escape do Jean, igual em `agent.ts`. */
const MODELO_PADRAO = process.env.MIKOSHI_MODEL || 'claude-sonnet-5'

/**
 * G.10.5 estendida à conversa da VPS (item 19 de docs/PONTOS-FRACOS-ARQUITETA.md
 * é sobre a arquiteta, mas o buraco — "estoura em vez de degradar" — é o
 * MESMO aqui: nenhuma das duas ligava `autoCompactEnabled`; confirmado por
 * `grep` antes de mexer.
 *
 * A JANELA REUSA o número de `agent.ts` (`JANELA_AUTOCOMPACT`, 80 mil), e não
 * é preguiça — é a mesma conta, porque é a MESMA forma de sessão: esta classe
 * chama `systemPrompt()` do `agent.ts` (a MESMA função, mesmo bloco de
 * persona/memória) e conversa por turnos curtos como o PC, ao contrário da
 * arquiteta (`ponte-arquiteta.mjs`), que lê evidência crua — git diff, log de
 * comando — em blocos que só ela recebe. O conjunto de ferramentas aqui é
 * MENOR que o do PC (onze do `mikoshi` + três embutidas, sem Bash/Write/Edit,
 * sem sentidos, sem projetos — ver `PERMITIDAS` acima), então o custo fixo por
 * turno (o que sobra depois que a poda remove HISTÓRICO, não a base) tende a
 * ficar ABAIXO dos 27k medidos no PC, nunca acima — 80k continua acima do
 * custo fixo por essa mesma razão.
 *
 * NÃO MEDIDO AO VIVO nesta classe especificamente (a medição de 27k-193k do
 * G.10 §6a foi feita no PC, com `agent.ts`) — reusar o número é a aposta
 * estrutural de cima, não uma telemetria própria. Se uma sessão real da VPS
 * um dia mostrar turnos caros antes dos 80k, o ajuste é aqui, com a medição
 * ao lado (mesmo padrão do comentário de `JANELA_AUTOCOMPACT` em agent.ts).
 */
const JANELA_AUTOCOMPACT_CONVERSA_VPS = 80_000

/** Mesmo timeout de `agent.ts`/`ferramentas.ts` para qualquer confirmação: 10 minutos. */
const CONFIRMATION_TIMEOUT_MS_PADRAO = 10 * 60_000

/**
 * As oito ferramentas da cabine + as três de memória, com o prefixo que o
 * SDK usa para ferramentas de um `mcpServers` chamado `mikoshi` — os MESMOS
 * nomes que `ferramentas.ts` libera no PC (risco.ts), porque são as MESMAS
 * ferramentas (ferramentasCabine.ts/ferramentasMemoria.ts), só que com outro
 * `ClienteCabine`/`MemoriaService` por trás.
 */
const NOMES_FERRAMENTAS_LIBERADAS = [
  'ver_cabine',
  'navegar_na_cabine',
  'clicar_na_cabine',
  'digitar_na_cabine',
  'teclar_na_cabine',
  'rolar_cabine',
  'ler_pagina_da_cabine',
  'abas_da_cabine',
  'lembrar',
  'esquecer',
  'anotar_procedimento'
].map((n) => `mcp__mikoshi__${n}`)

/** Embutidas do SDK que a conversa pode usar — deliberadamente sem Bash e sem Write (docs/G9-CABINE.md, Fase 7a, item 2). */
const FERRAMENTAS_EMBUTIDAS_PERMITIDAS = ['WebSearch', 'WebFetch', 'Read']

/**
 * Exportada (não é só um detalhe interno): `scripts/testar-conversa.mjs`
 * prova por aqui que Bash/Write nunca entram na lista, sem precisar montar
 * uma sessão inteira do SDK para descobrir isso.
 */
export const PERMITIDAS = [...FERRAMENTAS_EMBUTIDAS_PERMITIDAS, ...NOMES_FERRAMENTAS_LIBERADAS]

/** As embutidas que abrem subagente — negadas pelo nome, mesmo raciocínio de `ponte-arquiteta.mjs` (§6.7). */
const SUBAGENTES = ['Agent', 'Task']

export type DepsConfirmarNaCabine = {
  emit: (evt: MikoshiEvent) => void
  log: { write: (evento: string, dados?: Record<string, unknown>) => void }
  /** Configurável de propósito (docs/G9-CABINE.md, Fase 7a, item 6): o teste seco usa um valor de milissegundos, produção usa 10 minutos. */
  timeoutMs: number
}

/**
 * O MESMO cartão de confirmação que `ferramentas.ts` monta para o clique
 * perigoso na cabine — só que a pergunta chega aos clientes conectados na
 * mesa da VPS (`ServidorMesa.notificar`, chamado por `emit`, exatamente como
 * qualquer outro evento) e a resposta chega de volta pelo despacho
 * `chat:tool-response` de `ponte/conversa.mjs`, que chama `responder(id,
 * aprovado)` desta MESMA `confirmacoes.ts` — é por isso que esta função não
 * precisa expor nada além do evento: quem resolve a promessa é o despacho,
 * em outro arquivo, pelo `id`.
 *
 * "Nada expira por silêncio no modo trabalho, mas aqui é conversa, então
 * vale o timeout do local" (docs/G9-CABINE.md, Fase 7a, item 3): sem
 * resposta dentro de `timeoutMs`, a ação é negada e registrada no log.
 *
 * Função de fábrica (não um método de `ConversaService`) para
 * `scripts/testar-conversa.mjs` poder provar o timeout isoladamente, com um
 * `timeoutMs` de milissegundos em vez dos 10 minutos de produção.
 */
export function criarConfirmarNaCabine(deps: DepsConfirmarNaCabine): ConfirmarNaCabine {
  let proximoId = 1
  return async (pedido) => {
    const id = `conversa-${proximoId++}`
    deps.log.write('cabine-confirmacao-pedido', { id, toolName: pedido.toolName, input: pedido.input })
    deps.emit({
      kind: 'tool-request',
      request: {
        id,
        toolName: pedido.toolName,
        input: pedido.input,
        displayName: pedido.displayName,
        description: pedido.motivo,
        motivo: pedido.motivo
      }
    })

    const aprovado = await new Promise<boolean>((resolveConfirmacao) => {
      const settle = (v: boolean): void => {
        cancelar()
        clearTimeout(temporizador)
        resolveConfirmacao(v)
      }
      // `settle` fecha sobre `cancelar` antes desta linha existir, mas só é
      // CHAMADO depois que `registrar()` já devolveu — sem TDZ na prática
      // (mesmo raciocínio de `ferramentas.ts`, `criarConfirmarNaCabine` local).
      const cancelar = registrar(id, settle)
      const temporizador = setTimeout(() => settle(false), deps.timeoutMs)
    })

    deps.log.write('cabine-confirmacao-decisao', { id, toolName: pedido.toolName, aprovado })
    deps.emit({ kind: 'tool-resolved', id, approved: aprovado })
    return aprovado
  }
}

export type ConversaServiceOptions = {
  /** `~/mikoshi-conversa/workspace` — o único lugar onde `Read` é permitido. */
  workspaceDir: string
  logDir: string
  emit: (evt: MikoshiEvent) => void
  memoria: MemoriaService
  /** Lido a cada sessão nova, igual a `agent.ts` — o Jean edita a persona sincronizada e ela muda no próximo turno. */
  persona: () => string
  cabine: ClienteCabine
  /** Retoma esta sessão do SDK (mesmo dia — ver `ponte/conversa.mjs`). */
  resumeSessionId?: string | null
  onSessionId?: (id: string) => void
  /** Injetável para teste seco (`scripts/testar-conversa.mjs`): substitui `query()` do SDK por um dublê. */
  queryFn?: typeof query
  /** Padrão 10 minutos (produção); o teste seco usa milissegundos para não esperar de verdade. */
  confirmacaoTimeoutMs?: number
}

/**
 * A mente da conversa: fila de mensagens → uma sessão do SDK persistente →
 * eventos traduzidos para `MikoshiEvent`, os mesmos que a mesa já sabe
 * desenhar (é o mesmo protocolo WS de `mesa.ts`, só que hospedado na VPS).
 */
export class ConversaService {
  private q: Query | null = null
  private queue: string[] = []
  private wake: (() => void) | null = null
  private interrupted = false
  private log: AuditLog
  private sessionIdAtual: string | null
  private queryFn: typeof query
  /** Construído uma vez no construtor com `criarConfirmarNaCabine` — ver o comentário daquela função. */
  private confirmarNaCabine: ConfirmarNaCabine

  constructor(private opts: ConversaServiceOptions) {
    this.log = new AuditLog(opts.logDir)
    this.sessionIdAtual = opts.resumeSessionId ?? null
    this.queryFn = opts.queryFn ?? query
    this.confirmarNaCabine = criarConfirmarNaCabine({
      emit: opts.emit,
      log: this.log,
      timeoutMs: opts.confirmacaoTimeoutMs ?? CONFIRMATION_TIMEOUT_MS_PADRAO
    })
  }

  send(text: string): void {
    this.log.write('user-message', { text })
    this.queue.push(text)
    this.wake?.()
    if (!this.q) this.start()
  }

  async interrupt(): Promise<void> {
    this.log.write('interrupt')
    this.interrupted = true
    await this.q?.interrupt().catch(() => {})
  }

  /** "Nova conversa" na mesa (canal `chat:nova-conversa`): encerra a sessão do SDK; a próxima `send()` começa do zero. */
  async destruir(): Promise<void> {
    this.interrupted = true
    this.sessionIdAtual = null
    try {
      await this.q?.return(undefined)
    } catch {
      // o processo já pode ter morrido sozinho
    }
    this.q = null
    this.opts.emit({ kind: 'nova-conversa' })
  }

  private async *userMessages(): AsyncGenerator<SDKUserMessage> {
    while (true) {
      while (this.queue.length === 0) {
        await new Promise<void>((resolve) => {
          this.wake = resolve
        })
        this.wake = null
      }
      const text = this.queue.shift()!
      yield { type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null }
    }
  }

  /**
   * Só permite o que está na allow-list — sem exceção, e sem a dança de
   * "reversível passa direto" de `agent.ts`: aqui não existe reversível,
   * existe permitido ou não. `Read` ganha uma checagem a mais (só dentro do
   * workspace) porque o SDK não sabe restringir um caminho por dentro da
   * própria ferramenta embutida.
   */
  private canUseTool: CanUseTool = async (toolName, input) => {
    if (toolName === 'Read') {
      const alvo = typeof input.file_path === 'string' ? resolve(String(input.file_path)) : ''
      const raiz = resolve(this.opts.workspaceDir)
      const dentroDoWorkspace = alvo === raiz || alvo.startsWith(raiz + sep)
      if (!alvo || !dentroDoWorkspace) {
        this.log.write('tool-negada', { toolName, motivo: 'fora do workspace' })
        return {
          behavior: 'deny',
          message: `Read só é permitido dentro de ${this.opts.workspaceDir} — a conversa não lê nada fora dali.`
        }
      }
      return { behavior: 'allow', updatedInput: input }
    }

    if (PERMITIDAS.includes(toolName)) {
      this.log.write('tool-auto', { toolName })
      return { behavior: 'allow', updatedInput: input }
    }

    const motivoSubagente = SUBAGENTES.includes(toolName)
      ? ' (subagente nasce sem estas restrições — negado pelo nome, não só pela lista)'
      : ''
    this.log.write('tool-negada', { toolName, motivo: 'fora da allow-list da conversa' })
    return {
      behavior: 'deny',
      message: `${toolName} não está liberada na conversa da VPS — sem Bash, sem Write, só cabine/memória/busca na web${motivoSubagente}.`
    }
  }

  /**
   * O MESMO truque de `agent.ts` (`preToolUse`), e pela MESMA razão —
   * achada AO VIVO no primeiro boot desta etapa na VPS, não em teoria: o SDK
   * emite o aviso `CLAUDE_SDK_CAN_USE_TOOL_SHADOWED` dizendo que toda
   * ferramenta listada em `allowedTools` (as onze do `mikoshi` + as três
   * embutidas) é AUTO-APROVADA antes de `canUseTool` ser consultado. Para a
   * maioria delas isso é inofensivo (a decisão seria "permitir" de qualquer
   * jeito), mas para `Read` isso APAGA a checagem de workspace — a ferramenta
   * seria liberada para o disco inteiro da VPS, não só `~/mikoshi-conversa/
   * workspace`, contrariando o item 2 do plano. Forçar `permissionDecision:
   * 'ask'` aqui faz o SDK consultar `canUseTool` para TODA ferramenta, sem
   * exceção — é o que faz a restrição de `Read` valer de verdade.
   */
  private preToolUse = async (): Promise<HookJSONOutput> => ({
    continue: true,
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'ask',
      permissionDecisionReason: 'A conversa sempre passa pelo canUseTool para decidir e registrar.'
    }
  })

  private start(): void {
    const blocoMemoria = this.opts.memoria.carregarBloco()
    const persona = this.opts.persona()
    const onMemoria = (mensagem: string): void => this.opts.emit({ kind: 'nota', texto: `🧠 anotei: ${mensagem}` })
    const servidor = criarServidorEstrito({
      name: 'mikoshi',
      version: '0.1.0',
      tools: [
        ...criarFerramentasCabine({ cabine: this.opts.cabine, confirmar: this.confirmarNaCabine, log: this.log }),
        ...criarFerramentasMemoria(this.opts.memoria, onMemoria)
      ]
    })

    this.q = this.queryFn({
      prompt: this.userMessages(),
      options: {
        model: MODELO_PADRAO,
        cwd: this.opts.workspaceDir,
        systemPrompt: systemPrompt(this.opts.workspaceDir, blocoMemoria, persona),
        includePartialMessages: true,
        permissionMode: 'default',
        canUseTool: this.canUseTool,
        // SEM `tools: []`/`allowedTools` — achado AO VIVO no primeiro boot
        // desta etapa na VPS (não em teoria): o SDK emite
        // `CLAUDE_SDK_CAN_USE_TOOL_SHADOWED` dizendo que toda ferramenta
        // BARE em `allowedTools` é AUTO-APROVADA antes de `canUseTool` ser
        // consultado — e o hook `PreToolUse` (abaixo) não evita esse
        // caminho específico, só o outro auto-aprova (comandos que o SDK
        // julga inofensivos por conta própria, tipo `Get-Date`). Para
        // `WebSearch`/`WebFetch`/as onze do `mikoshi` o bypass seria
        // inofensivo (a decisão de `canUseTool` seria "permitir" de
        // qualquer jeito), mas para `Read` ele APAGA a checagem de
        // workspace por completo — testado e confirmado (`Read` fora do
        // workspace teria passado direto). A solução é a mesma de
        // `agent.ts`: NÃO usar `allowedTools`/`tools: []` para restringir —
        // deixar as embutidas todas no contexto e confiar 100% no
        // `canUseTool` (forçado a rodar para TUDO pelo hook `PreToolUse`) —
        // é ele quem nega Bash/Write/Edit/etc., não a ausência deles do
        // catálogo. `disallowedTools` continua entrando: ele REMOVE do
        // contexto (não auto-aprova), então não tem o mesmo problema — é
        // cinto além do suspensório contra subagente, igual a
        // `ponte-arquiteta.mjs` (§6.7).
        disallowedTools: SUBAGENTES,
        mcpServers: { mikoshi: servidor },
        // Item 19 (ver o comentário de `JANELA_AUTOCOMPACT_CONVERSA_VPS`
        // acima): liga a poda automática do SDK, igual a `agent.ts`.
        // `precomputeCompactionEnabled` calcula o resumo em segundo plano
        // ANTES de precisar dele, pelo mesmo motivo de lá.
        settings: {
          autoCompactEnabled: true,
          autoCompactWindow: JANELA_AUTOCOMPACT_CONVERSA_VPS,
          precomputeCompactionEnabled: true
        },
        hooks: { PreToolUse: [{ hooks: [this.preToolUse] }] },
        ...(this.sessionIdAtual ? { resume: this.sessionIdAtual } : {})
      }
    })
    void this.consume(this.q)
  }

  private async consume(q: Query): Promise<void> {
    try {
      for await (const msg of q) this.handle(msg)
    } catch (err) {
      this.log.write('agent-error', { error: String(err) })
      this.opts.emit({ kind: 'error', message: String(err) })
    } finally {
      if (this.q === q) this.q = null
    }
  }

  /**
   * G.10.5 aqui também (item 19): mesmo defeito que `agent.ts` tinha antes da
   * 10.5 — `handle()` ignorava qualquer `subtype` de `'system'` que não fosse
   * `'init'`, então uma compactação automática já rodando por padrão no SDK
   * não deixaria rastro nenhum no log desta sessão. `raboPreservado` é a
   * MESMA checagem de `agent.ts`: `preserved_segment`/`preserved_messages`
   * ausentes os dois quer dizer que a compactação resumiu a conversa
   * INTEIRA — sem isto, "o que o Jean falou há dois minutos" pode ter virado
   * resumo em vez de ficar palavra por palavra, e o app não pode engolir
   * isso calado. Reimplementado aqui em vez de extraído de `agent.ts` pelo
   * mesmo motivo do resto da tradução (ver o comentário de topo do arquivo):
   * `AgentService.handle()` mistura a tradução com efeito colateral de outras
   * responsabilidades da classe que esta não tem (roteador, custo por sessão).
   */
  private registrarContextoPodado(msg: SDKCompactBoundaryMessage): void {
    const meta = msg.compact_metadata
    const tokensAntes = meta.pre_tokens
    const tokensDepois = meta.post_tokens ?? null
    const tokensRemovidos = tokensDepois !== null ? tokensAntes - tokensDepois : null
    const raboPreservado = meta.preserved_segment !== undefined || meta.preserved_messages !== undefined
    this.log.write('contexto-podado', {
      gatilho: meta.trigger,
      tokensAntes,
      tokensDepois,
      tokensRemovidos,
      duracaoMs: meta.duration_ms,
      raboPreservado
    })
    if (!raboPreservado) {
      this.log.write('contexto-podado-resumiu-tudo', { gatilho: meta.trigger, tokensAntes })
    }
  }

  /**
   * A tradução mínima (ver o comentário de topo do arquivo): os mesmos seis
   * `kind` que `agent.ts` produz para os mesmos tipos de mensagem do SDK.
   */
  private handle(msg: SDKMessage): void {
    switch (msg.type) {
      case 'system':
        if (msg.subtype === 'init') {
          this.sessionIdAtual = msg.session_id
          this.opts.onSessionId?.(msg.session_id)
          this.log.write('session-init', { sessionId: msg.session_id, model: msg.model, cwd: msg.cwd })
          this.opts.emit({ kind: 'session-init', model: msg.model })
        } else if (msg.subtype === 'compact_boundary') {
          this.registrarContextoPodado(msg)
        }
        break

      case 'stream_event': {
        if (msg.parent_tool_use_id) break
        const ev = msg.event
        if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
          this.opts.emit({ kind: 'text-delta', text: ev.delta.text })
        } else if (ev.type === 'content_block_start' && ev.content_block.type === 'tool_use') {
          this.opts.emit({ kind: 'tool-start', toolName: ev.content_block.name })
        } else if (ev.type === 'message_stop') {
          this.opts.emit({ kind: 'block-done' })
        }
        break
      }

      case 'result': {
        const wasInterrupted = this.interrupted
        this.interrupted = false
        const errorText =
          msg.subtype === 'success' ? undefined : wasInterrupted ? 'interrompido' : msg.subtype
        const custoUsd = msg.total_cost_usd ?? 0
        this.log.write('turn-result', {
          sessionId: msg.session_id,
          subtype: msg.subtype,
          interrupted: wasInterrupted,
          costUsd: custoUsd,
          durationMs: msg.duration_ms
        })
        this.opts.emit({
          kind: 'turn-done',
          costUsd: custoUsd,
          // A conversa não acumula custo entre sessões (não tem roteador nem
          // orçamento mensal como o PC) — o delta do turno é o total mesmo,
          // documentado aqui para não parecer esquecimento.
          custoDoTurno: custoUsd,
          durationMs: msg.duration_ms,
          isError: msg.is_error && !wasInterrupted,
          errorText
        })
        break
      }

      default:
        break
    }
  }
}

export type CriarConversaOptions = {
  /** `~/mikoshi-conversa/workspace` na VPS. */
  workspaceDir: string
  logDir: string
  emit: (evt: MikoshiEvent) => void
  /** `~/mikoshi-conversa/memoria` — o lado sincronizado (sincronizarMente.ts), não uma memória própria da VPS. */
  memoriaDir: string
  /** `~/mikoshi-conversa` — onde `persona.md` sincronizado vive (o vivo é sempre o mesmo arquivo; não há semente própria da conversa). */
  personaVivoDir: string
  /**
   * Semente de fallback para quando o arquivo ainda não chegou pela
   * sincronização (primeiro boot da conversa antes da primeira rodada de
   * `sincronizarMente`) — normalmente a MESMA pasta de `personaVivoDir`
   * funciona (carregarPersona degrada para string vazia se nem semente
   * existir, o que é aceitável aqui: a conversa ainda fala, só sem jeito
   * próprio até a primeira sincronização).
   */
  personaSementeDir: string
  /** `~/cabine` — onde o token do daemon da cabine mora (mesma VPS, sem SSH). */
  diretorioCabine: string
  resumeSessionId?: string | null
  onSessionId?: (id: string) => void
  queryFn?: typeof query
}

/**
 * Monta a conversa de produção: `MemoriaService` e `carregarPersona`
 * apontando para o diretório SINCRONIZADO (não um espaço próprio da VPS —
 * é isso que faz "uma mente", docs/G9-CABINE.md §3), e `ClienteCabineLocal`
 * falando HTTP direto com o daemon da cabine na mesma máquina.
 *
 * Reúne `systemPrompt` (agent.ts) + `persona.ts` + `memoria.ts` +
 * `ferramentasCabine.ts` + `ClienteCabineLocal` num bundle só
 * (`ponte/conversa.bundle.mjs`), para `ponte/conversa.mjs` não precisar
 * conhecer a montagem interna — só chama `criarConversaService(opts)`.
 */
export function criarConversaService(opts: CriarConversaOptions): ConversaService {
  const memoria = new MemoriaService(opts.memoriaDir)
  const cabine = new ClienteCabineLocal(opts.diretorioCabine)
  return new ConversaService({
    workspaceDir: opts.workspaceDir,
    logDir: opts.logDir,
    emit: opts.emit,
    memoria,
    persona: () => carregarPersona(opts.personaVivoDir, opts.personaSementeDir),
    cabine,
    resumeSessionId: opts.resumeSessionId,
    onSessionId: opts.onSessionId,
    queryFn: opts.queryFn
  })
}
