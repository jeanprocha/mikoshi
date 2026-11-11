#!/usr/bin/env node
/**
 * TESTE SECO da poda de contexto (G.10.5, docs/G10-CONVERSA.md §10.5 e §6a)
 * — `src/main/agent.ts`.
 *
 * O achado do G.10 §6a: numa sessão real de sete minutos, `cacheLido` por
 * turno foi 27k, 59k, 59k, 96k, 96k, 62k, 63k, **193k**, 131k, 103k, 66k,
 * 68k, 68k, 69k — o turno de 193k levou 15,6s contra 3,7s do de 27k. A
 * sessão persiste o dia inteiro (`estadoSessao.ts`), então o contexto só
 * cresce dentro dela.
 *
 * Investigado no SDK instalado (`node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts`,
 * pacote 0.3.238) ANTES de escolher o caminho: não existe `clearToolUses`
 * nem `contextManagement`/`context_management` (zero ocorrências), nem um
 * `compact()` manual em `Query`. O que existe de verdade é compactação
 * automática por sessão (`Options.settings` aceitando `Settings` inline —
 * `autoCompactEnabled`, `autoCompactWindow`, `precomputeCompactionEnabled`)
 * e o evento que ela emite (`SDKCompactBoundaryMessage`, `subtype:
 * 'compact_boundary'`) com `compact_metadata.pre_tokens`/`post_tokens`/
 * `duration_ms`/`preserved_segment`/`preserved_messages`. Os nomes e linhas
 * exatas estão comentados em cima de `JANELA_AUTOCOMPACT` (agent.ts).
 *
 * `src/main/agent.ts` não tem dependência de Electron, então bundlamos com
 * esbuild (`--external` do SDK/zod, mesmo padrão de
 * `scripts/testar-conversa.mjs`) e usamos `AgentServiceOptions.queryFn`
 * (injetável, mesmo padrão de `ConversaServiceOptions.queryFn`) para
 * substituir `query()` por um dublê que devolve mensagens escritas à mão —
 * sem rede, sem modelo, sem subprocesso.
 *
 * O que prova, em ordem:
 *  (1) a sessão liga a compactação automática do SDK, com a janela dentro
 *      da faixa que o comentário de `JANELA_AUTOCOMPACT` promete: acima do
 *      custo fixo por turno (27k, medido) e abaixo da zona patológica
 *      (131k-193k, medida).
 *  (2) `compact_boundary` PARCIAL (preserva um rabo recente) vira
 *      `contexto-podado` com antes/depois/removido corretos, e NÃO dispara
 *      o alerta de "resumiu tudo".
 *  (3) `compact_boundary` que resume A CONVERSA INTEIRA (sem
 *      `preserved_segment`/`preserved_messages`) dispara o alerta
 *      `contexto-podado-resumiu-tudo` — é a rede de segurança que confere
 *      se o turno mais recente sobreviveu, em vez de confiar cego no SDK.
 *  (4) um `subtype` de sistema que `handle()` não conhece (ex.:
 *      `commands_changed`) não quebra nada — regressão do comportamento
 *      de antes desta mudança (só `case 'system'` tratava `'init'`).
 *  (5) as DUAS trocas de modelo por turno (achado menor do G.10 §6a) ficam
 *      registradas em `troca-modelo` com duração, e `setModel`/
 *      `applyFlagSettings` rodam em PARALELO (a duração medida fica perto
 *      do mais lento dos dois, não da soma dos dois).
 *  (6) a lista estática `modeloAceitaEsforco` (roteador.ts) é conferida
 *      contra o SDK em runtime depois que a sessão inicia — concordância
 *      não loga nada, divergência loga `roteador-deriva-esforco`.
 *
 * Rode com `npm run test:poda`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

function bundlar(entrada, externos = []) {
  const dir = mkdtempSync(join(DIST_TESTE, 'poda-'))
  const outfile = join(dir, 'bundle.mjs')
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: [...externos, ...EXTERNOS_DE_TESTE],
    outfile
  })
  return outfile
}

const { AgentService } = await import(
  pathToFileURL(bundlar('src/main/agent.ts', ['@anthropic-ai/claude-agent-sdk', 'zod'])).href
)

let falhou = 0
async function verificar(nome, fn) {
  try {
    await fn()
    console.log(`OK   - ${nome}`)
  } catch (err) {
    falhou++
    console.log(`ERRO - ${nome}`)
    console.log(`       ${err.stack ?? err.message}`)
  }
}
function assert(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem)
}
function esperar(ms) {
  return new Promise((r) => setTimeout(r, ms))
}
async function esperarAte(fn, { timeoutMs = 4000, passoMs = 10 } = {}) {
  const fim = Date.now() + timeoutMs
  while (Date.now() < fim) {
    const v = fn()
    if (v) return v
    await esperar(passoMs)
  }
  throw new Error('timeout esperando condição')
}

function novaPastaTemp(prefixo) {
  return mkdtempSync(join(tmpdir(), prefixo))
}

/** Mesmo carimbo de arquivo que `AuditLog` usa (logger.ts) — hora LOCAL. */
function nomeArquivoDeHoje() {
  const now = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.jsonl`
}

/** Lê e faz parse de todas as linhas do log de hoje (uma por evento). */
function lerLog(dirLog) {
  try {
    const conteudo = readFileSync(join(dirLog, nomeArquivoDeHoje()), 'utf8')
    return conteudo
      .split('\n')
      .filter((l) => l.trim().length > 0)
      .map((l) => JSON.parse(l))
  } catch {
    return []
  }
}

function eventosDoTipo(dirLog, nome) {
  return lerLog(dirLog).filter((e) => e.event === nome)
}

/**
 * Dublê de `Query`: captura as opções passadas a `query()`, entrega uma
 * sequência de mensagens escritas à mão pelo `[Symbol.asyncIterator]` (o
 * `for await` de `consume()` lê daqui), e registra quando `setModel`/
 * `applyFlagSettings`/`supportedModels` são chamados — com um atraso
 * artificial configurável para provar paralelismo (item 5).
 */
function criarQueryFalsa({ mensagens = [], atrasoSetModelMs = 0, atrasoEffortMs = 0, modelosSuportados = [] } = {}) {
  const chamadas = { setModel: [], applyFlagSettings: [] }
  let optionsCapturadas
  const queryFn = (config) => {
    optionsCapturadas = config.options
    return {
      [Symbol.asyncIterator]: async function* () {
        for (const m of mensagens) yield m
        // Depois das mensagens escritas à mão, fica pendurado — como a
        // `Query` real ficaria esperando o próximo turno. Sem isto o
        // generator termina e `consume()` derruba `this.q`, o que
        // atrapalharia os testes que mandam uma SEGUNDA mensagem na mesma
        // sessão (item 5).
        await new Promise(() => {})
      },
      interrupt: async () => {},
      return: async () => {},
      setModel: async (modelo) => {
        chamadas.setModel.push({ modelo, inicio: Date.now() })
        if (atrasoSetModelMs > 0) await esperar(atrasoSetModelMs)
      },
      applyFlagSettings: async (settings) => {
        chamadas.applyFlagSettings.push({ settings, inicio: Date.now() })
        if (atrasoEffortMs > 0) await esperar(atrasoEffortMs)
      },
      supportedModels: async () => modelosSuportados
    }
  }
  return {
    queryFn,
    chamadas,
    optionsCapturadas: () => optionsCapturadas
  }
}

const msgInit = (sessionId = 'sessao-teste') => ({
  type: 'system',
  subtype: 'init',
  session_id: sessionId,
  model: 'claude-sonnet-5',
  cwd: '/x'
})
const msgResult = (sessionId = 'sessao-teste') => ({
  type: 'result',
  subtype: 'success',
  session_id: sessionId,
  total_cost_usd: 0.01,
  duration_ms: 100,
  is_error: false
})

// ---------------------------------------------------------------------- 1
await verificar('(1) a sessão liga autoCompact com janela entre o custo fixo (27k) e a zona patológica (131k-193k)', async () => {
  const workspaceDir = novaPastaTemp('mikoshi-poda-ws-')
  const logDir = novaPastaTemp('mikoshi-poda-logs-')
  const { queryFn, optionsCapturadas } = criarQueryFalsa({ mensagens: [msgInit(), msgResult()] })
  const agente = new AgentService({ workspaceDir, logDir, emit: () => {}, queryFn })
  agente.send('oi mikoshi')
  await esperarAte(() => optionsCapturadas() !== undefined)
  const { settings } = optionsCapturadas()
  assert(settings, 'options.settings deveria existir (Options.settings, sdk.d.ts:1979)')
  assert(settings.autoCompactEnabled === true, 'autoCompactEnabled deveria ser true')
  assert(settings.precomputeCompactionEnabled === true, 'precomputeCompactionEnabled deveria ser true (esconde o custo da poda em si)')
  assert(typeof settings.autoCompactWindow === 'number', 'autoCompactWindow deveria ser um número')
  assert(
    settings.autoCompactWindow > 27_000 && settings.autoCompactWindow < 131_000,
    `autoCompactWindow (${settings.autoCompactWindow}) deveria ficar acima do custo fixo por turno (27k) e abaixo da zona patológica medida (131k-193k)`
  )
})

// ---------------------------------------------------------------------- 2
await verificar('(2) compact_boundary PARCIAL vira contexto-podado com antes/depois/removido corretos, sem alerta', async () => {
  const workspaceDir = novaPastaTemp('mikoshi-poda-ws-')
  const logDir = novaPastaTemp('mikoshi-poda-logs-')
  const { queryFn } = criarQueryFalsa({
    mensagens: [
      msgInit('s-parcial'),
      {
        type: 'system',
        subtype: 'compact_boundary',
        session_id: 's-parcial',
        uuid: 'u-cb-1',
        compact_metadata: {
          trigger: 'auto',
          pre_tokens: 150_000,
          post_tokens: 42_000,
          duration_ms: 900,
          preserved_messages: { anchor_uuid: 'a1', uuids: ['u1', 'u2'] }
        }
      },
      msgResult('s-parcial')
    ]
  })
  const agente = new AgentService({ workspaceDir, logDir, emit: () => {}, queryFn })
  agente.send('oi mikoshi')
  await esperarAte(() => eventosDoTipo(logDir, 'contexto-podado').length > 0)
  const podas = eventosDoTipo(logDir, 'contexto-podado')
  assert(podas.length === 1, `esperava 1 evento contexto-podado, veio ${podas.length}`)
  const p = podas[0]
  assert(p.gatilho === 'auto', `gatilho inesperado: ${p.gatilho}`)
  assert(p.tokensAntes === 150_000, `tokensAntes inesperado: ${p.tokensAntes}`)
  assert(p.tokensDepois === 42_000, `tokensDepois inesperado: ${p.tokensDepois}`)
  assert(p.tokensRemovidos === 108_000, `tokensRemovidos inesperado: ${p.tokensRemovidos}`)
  assert(p.duracaoMs === 900, `duracaoMs inesperado: ${p.duracaoMs}`)
  assert(p.raboPreservado === true, 'raboPreservado deveria ser true (preserved_messages veio preenchido)')
  const alertas = eventosDoTipo(logDir, 'contexto-podado-resumiu-tudo')
  assert(alertas.length === 0, 'não deveria ter disparado o alerta de "resumiu tudo" numa poda parcial')
})

// ---------------------------------------------------------------------- 3
await verificar('(3) compact_boundary que resume TUDO dispara o alerta contexto-podado-resumiu-tudo', async () => {
  const workspaceDir = novaPastaTemp('mikoshi-poda-ws-')
  const logDir = novaPastaTemp('mikoshi-poda-logs-')
  const { queryFn } = criarQueryFalsa({
    mensagens: [
      msgInit('s-tudo'),
      {
        type: 'system',
        subtype: 'compact_boundary',
        session_id: 's-tudo',
        uuid: 'u-cb-2',
        compact_metadata: {
          trigger: 'manual',
          pre_tokens: 90_000
          // sem post_tokens, sem preserved_segment, sem preserved_messages —
          // exatamente o caso que a doc do SDK descreve como "resume tudo".
        }
      },
      msgResult('s-tudo')
    ]
  })
  const agente = new AgentService({ workspaceDir, logDir, emit: () => {}, queryFn })
  agente.send('oi mikoshi')
  await esperarAte(() => eventosDoTipo(logDir, 'contexto-podado-resumiu-tudo').length > 0)
  const podas = eventosDoTipo(logDir, 'contexto-podado')
  assert(podas.length === 1, `esperava 1 evento contexto-podado, veio ${podas.length}`)
  assert(podas[0].raboPreservado === false, 'raboPreservado deveria ser false')
  assert(podas[0].tokensDepois === null, 'tokensDepois deveria ser null sem post_tokens')
  assert(podas[0].tokensRemovidos === null, 'tokensRemovidos deveria ser null sem post_tokens')
  const alertas = eventosDoTipo(logDir, 'contexto-podado-resumiu-tudo')
  assert(alertas.length === 1, `esperava 1 alerta, veio ${alertas.length}`)
  assert(alertas[0].gatilho === 'manual', `gatilho do alerta inesperado: ${alertas[0].gatilho}`)
  assert(alertas[0].tokensAntes === 90_000, `tokensAntes do alerta inesperado: ${alertas[0].tokensAntes}`)
})

// ---------------------------------------------------------------------- 4
await verificar('(4) um subtype de sistema desconhecido (ex.: commands_changed) não quebra o turno', async () => {
  const workspaceDir = novaPastaTemp('mikoshi-poda-ws-')
  const logDir = novaPastaTemp('mikoshi-poda-logs-')
  const eventos = []
  const { queryFn } = criarQueryFalsa({
    mensagens: [
      msgInit('s-desconhecido'),
      { type: 'system', subtype: 'commands_changed', commands: [], uuid: 'u-cc', session_id: 's-desconhecido' },
      msgResult('s-desconhecido')
    ]
  })
  const agente = new AgentService({ workspaceDir, logDir, emit: (e) => eventos.push(e), queryFn })
  agente.send('oi mikoshi')
  await esperarAte(() => eventos.some((e) => e.kind === 'turn-done'))
  assert(eventos.some((e) => e.kind === 'session-init'), 'session-init deveria continuar sendo emitido (regressão)')
  assert(eventos.some((e) => e.kind === 'turn-done'), 'turn-done deveria continuar sendo emitido depois de um subtype desconhecido')
  assert(eventosDoTipo(logDir, 'contexto-podado').length === 0, 'commands_changed não deveria gerar contexto-podado')
})

// ---------------------------------------------------------------------- 5
await verificar('(5) as duas trocas de modelo por turno ficam medidas em troca-modelo, e rodam em paralelo', async () => {
  const workspaceDir = novaPastaTemp('mikoshi-poda-ws-')
  const logDir = novaPastaTemp('mikoshi-poda-logs-')
  const { queryFn, chamadas, optionsCapturadas } = criarQueryFalsa({
    mensagens: [msgInit('s-troca'), msgResult('s-troca')],
    // Atrasos artificiais: se as duas chamadas rodassem em SÉRIE, a duração
    // medida ficaria perto de 60ms (30+30); em PARALELO, perto de 30ms (o
    // mais lento dos dois) — é a prova de que Promise.all está de fato
    // paralelizando, não só documentando a intenção.
    atrasoSetModelMs: 30,
    atrasoEffortMs: 30
  })
  const agente = new AgentService({ workspaceDir, logDir, emit: () => {}, queryFn })

  // Turno 1: início da sessão — `rotearPeloTexto` roda ANTES de `this.q`
  // existir, então não deveria gerar troca-modelo nenhuma ainda (só entra
  // nas opções do primeiro query(), ver o comentário de `aplicarRoteamento`).
  // O palpite de "oi mikoshi" cai no padrão leve (Haiku).
  agente.send('oi mikoshi')
  await esperarAte(() => eventosDoTipo(logDir, 'session-init').length > 0)
  assert(eventosDoTipo(logDir, 'troca-modelo').length === 0, 'turno 1 não deveria ter trocado modelo por SDK ainda (sessão começou já no modelo certo)')

  // Simula a escalada por ferramenta que o SDK real dispara chamando
  // canUseTool no meio do turno (mesmo truque de testar-conversa.mjs):
  // ver_a_tela é 'media' (roteador.ts, complexidadeDaFerramenta) — sobe de
  // 'baixa'/Haiku (o palpite do turno 1) para 'media'/Sonnet. Essa é a
  // troca "para cima", com `this.q` já existindo — paga a chamada de
  // verdade ao SDK falso.
  const options = optionsCapturadas()
  await options.canUseTool('mcp__mikoshi__ver_a_tela', {}, { toolUseID: 't1' })
  await esperarAte(() => eventosDoTipo(logDir, 'troca-modelo').length > 0)

  // Turno 2: nova mensagem na MESMA sessão — o palpite volta a 'baixa', que
  // agora DIFERE do modelo atual (Sonnet, pós-escalada) — é a troca "para
  // baixo" do início do próximo turno, achado do G.10 §6a.
  agente.send('outra coisa')
  await esperarAte(() => eventosDoTipo(logDir, 'troca-modelo').length >= 2)

  const trocas = eventosDoTipo(logDir, 'troca-modelo')
  assert(trocas.length === 2, `esperava exatamente 2 trocas (para cima, depois para baixo), veio ${trocas.length}: ${JSON.stringify(trocas)}`)
  for (const t of trocas) {
    assert(typeof t.duracaoMs === 'number', `duracaoMs deveria ser número, veio ${JSON.stringify(t)}`)
    assert(
      t.duracaoMs < 55,
      `troca-modelo levou ${t.duracaoMs}ms — esperava perto de 30ms (paralelo), não 60ms (série), o que indicaria que setModel/applyFlagSettings voltaram a rodar em sequência`
    )
    assert(t.de !== t.para, `de/para não deveriam ser iguais numa troca real: ${JSON.stringify(t)}`)
  }
  assert(chamadas.setModel.length >= 1, 'setModel deveria ter sido chamado no dublê')
  assert(chamadas.applyFlagSettings.length >= 1, 'applyFlagSettings deveria ter sido chamado no dublê')
})

// ---------------------------------------------------------------------- 6
await verificar('(6) roteador-deriva-esforco loga só quando o SDK discorda da lista estática', async () => {
  // Caso A: SDK concorda com a lista estática (haiku sem effort, sonnet/opus com) — nada deveria logar.
  {
    const workspaceDir = novaPastaTemp('mikoshi-poda-ws-')
    const logDir = novaPastaTemp('mikoshi-poda-logs-')
    const { queryFn } = criarQueryFalsa({
      mensagens: [msgInit('s-concorda'), msgResult('s-concorda')],
      modelosSuportados: [
        { value: 'claude-haiku-4-5', displayName: 'Haiku', description: '', supportsEffort: false },
        { value: 'claude-sonnet-5', displayName: 'Sonnet', description: '', supportsEffort: true },
        { value: 'claude-opus-5', displayName: 'Opus', description: '', supportsEffort: true }
      ]
    })
    const agente = new AgentService({ workspaceDir, logDir, emit: () => {}, queryFn })
    agente.send('oi mikoshi')
    await esperarAte(() => eventosDoTipo(logDir, 'session-init').length > 0)
    await esperar(50) // dá tempo do fire-and-forget verificarDerivaDeEsforco terminar
    assert(eventosDoTipo(logDir, 'roteador-deriva-esforco').length === 0, 'não deveria logar deriva quando o SDK concorda com a lista estática')
  }

  // Caso B: SDK discorda (diz que Haiku aceita effort, a lista estática diz que não) — deveria logar.
  {
    const workspaceDir = novaPastaTemp('mikoshi-poda-ws-')
    const logDir = novaPastaTemp('mikoshi-poda-logs-')
    const { queryFn } = criarQueryFalsa({
      mensagens: [msgInit('s-discorda'), msgResult('s-discorda')],
      modelosSuportados: [
        { value: 'claude-haiku-4-5', displayName: 'Haiku', description: '', supportsEffort: true, supportedEffortLevels: ['low'] },
        { value: 'claude-sonnet-5', displayName: 'Sonnet', description: '', supportsEffort: true },
        { value: 'claude-opus-5', displayName: 'Opus', description: '', supportsEffort: true }
      ]
    })
    const agente = new AgentService({ workspaceDir, logDir, emit: () => {}, queryFn })
    agente.send('oi mikoshi')
    await esperarAte(() => eventosDoTipo(logDir, 'roteador-deriva-esforco').length > 0)
    const derivas = eventosDoTipo(logDir, 'roteador-deriva-esforco')
    assert(derivas.length === 1, `esperava 1 deriva (só o Haiku diverge), veio ${derivas.length}: ${JSON.stringify(derivas)}`)
    assert(derivas[0].modelo === 'claude-haiku-4-5', `modelo inesperado: ${derivas[0].modelo}`)
    assert(derivas[0].listaEstatica === false, 'listaEstatica deveria refletir modeloAceitaEsforco atual (false para Haiku)')
    assert(derivas[0].sdkRuntime === true, 'sdkRuntime deveria refletir supportsEffort do dublê (true)')
  }
})

rmSync(DIST_TESTE, { recursive: true, force: true })

if (falhou > 0) {
  console.log(`\nFALHOU: ${falhou} caso(s)`)
  process.exit(1)
}
console.log('\nOK: autoCompact configurado na janela certa, contexto-podado com antes/depois corretos, alerta de "resumiu tudo", troca-modelo paralela e medida, e deriva de effort conferida contra o SDK')
