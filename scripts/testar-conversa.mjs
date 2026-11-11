#!/usr/bin/env node
/**
 * TESTE SECO da conversa na VPS (docs/G9-CABINE.md §4 9.5, Fase 7a —
 * `src/main/conversa.ts`).
 *
 * Sem modelo, sem rede: `query()` do SDK é injetável
 * (`ConversaServiceOptions.queryFn`) e o teste substitui por um dublê que
 * devolve uma sequência de mensagens escritas à mão — o mesmo truque que
 * `ponte-arquiteta.mjs` já usa na cara (`query()` real só entra em produção).
 * `src/main/conversa.ts` não tem dependência de Electron, então bundlamos
 * com esbuild (`--external` do SDK/zod, igual a `build:ponte:conversa`) e
 * importamos o bundle — a REAL `@anthropic-ai/claude-agent-sdk` continua no
 * ar para `criarServidorEstrito`/`tool()` registrarem as ferramentas de
 * verdade (só `query()` em si é trocado).
 *
 * O que ele prova, em ordem (um item por entrega do pedido):
 *
 *  1. A lista de ferramentas permitidas (`PERMITIDAS`) não contém `Bash` nem
 *     `Write` — sem precisar montar sessão nenhuma.
 *  2. `canUseTool` real: nega Bash/Write/Agent, permite WebSearch/WebFetch/
 *     ferramentas do `mikoshi`, e restringe `Read` ao workspace.
 *  3. O mapeamento de eventos do SDK para `MikoshiEvent` — os seis `kind`
 *     que a conversa produz (`session-init`, `text-delta`, `tool-start`,
 *     `block-done`, `turn-done`), a partir de uma sequência de mensagens
 *     fabricadas.
 *  4. O timeout de confirmação (`criarConfirmarNaCabine`), com um intervalo
 *     de milissegundos (não os 10 minutos de produção): sem resposta, nega
 *     e emite `tool-resolved` com `approved:false`; com `responder(id,true)`
 *     chamado antes, resolve aprovado sem esperar o timeout.
 *
 * Rode com `npm run test:conversa`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

function bundlar(entrada, externos = []) {
  const dir = mkdtempSync(join(DIST_TESTE, 'conversa-'))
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

const bundlePath = bundlar('src/main/conversa.ts', ['@anthropic-ai/claude-agent-sdk', 'zod'])
const { ConversaService, PERMITIDAS, criarConfirmarNaCabine, responder } = await import(
  pathToFileURL(bundlePath).href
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

/** Dublê de `MemoriaService` — só os métodos que `ConversaService`/`criarFerramentasMemoria` chamam. */
function memoriaFalsa() {
  return {
    carregarBloco: () => '### memória de teste\n(vazia)',
    lembrar: (fato) => ({ arquivo: `/mem/${fato}` }),
    esquecer: () => ({ ok: true, removidas: 1, arquivos: ['/mem/perfil.md'] }),
    anotarProcedimento: (nome) => ({ arquivo: `/mem/proc/${nome}.md`, slug: nome })
  }
}

/** Dublê de `ClienteCabine` — todas as chamadas dizem "ok" sem tocar em rede nenhuma. */
function cabineFalsa() {
  return {
    ver: async () => ({ ok: true, base64: 'ZmFrZQ==', mimeType: 'image/jpeg', largura: 10, altura: 10 }),
    navegar: async () => ({ ok: true, mensagem: 'naveguei' }),
    clicar: async () => ({ ok: true, mensagem: 'cliquei' }),
    digitar: async () => ({ ok: true, mensagem: 'digitei' }),
    teclar: async () => ({ ok: true, mensagem: 'tecleei' }),
    rolar: async () => ({ ok: true, mensagem: 'rolei' }),
    lerPagina: async () => ({ ok: true, titulo: 't', url: 'u', texto: 'x', arvore: [] }),
    abas: async () => ({ ok: true, abas: [] })
  }
}

// ---------------------------------------------------------------------- 1
await verificar('PERMITIDAS não contém Bash nem Write', () => {
  assert(!PERMITIDAS.includes('Bash'), 'Bash não deveria estar na lista')
  assert(!PERMITIDAS.includes('Write'), 'Write não deveria estar na lista')
  assert(PERMITIDAS.includes('WebSearch'), 'WebSearch deveria estar liberado')
  assert(PERMITIDAS.includes('mcp__mikoshi__ver_cabine'), 'as ferramentas da cabine deveriam estar liberadas')
  assert(PERMITIDAS.includes('mcp__mikoshi__lembrar'), 'as ferramentas de memória deveriam estar liberadas')
})

// ---------------------------------------------------------------------- 2 e 3
let optionsCapturadas
let eventosEmitidos = []
const workspaceDir = novaPastaTemp('mikoshi-conversa-teste-workspace-')
const logDir = novaPastaTemp('mikoshi-conversa-teste-logs-')

function fakeQueryFn(mensagens) {
  return (config) => {
    optionsCapturadas = config.options
    return {
      [Symbol.asyncIterator]: async function* () {
        for (const m of mensagens) yield m
      },
      interrupt: async () => {},
      return: async () => {}
    }
  }
}

const conversa = new ConversaService({
  workspaceDir,
  logDir,
  emit: (evt) => eventosEmitidos.push(evt),
  memoria: memoriaFalsa(),
  persona: () => 'seja direta',
  cabine: cabineFalsa(),
  queryFn: fakeQueryFn([
    { type: 'system', subtype: 'init', session_id: 'sessao-teste-1', model: 'claude-sonnet-5', cwd: workspaceDir },
    {
      type: 'stream_event',
      parent_tool_use_id: null,
      event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Oi, Jean.' } }
    },
    {
      type: 'stream_event',
      parent_tool_use_id: null,
      event: { type: 'content_block_start', content_block: { type: 'tool_use', name: 'mcp__mikoshi__ver_cabine' } }
    },
    { type: 'stream_event', parent_tool_use_id: null, event: { type: 'message_stop' } },
    {
      type: 'result',
      subtype: 'success',
      session_id: 'sessao-teste-1',
      total_cost_usd: 0.0123,
      duration_ms: 456,
      is_error: false
    }
  ])
})

conversa.send('oi mikoshi')

await verificar('canUseTool real: nega Bash, Write e Agent', async () => {
  await esperarAte(() => optionsCapturadas !== undefined)
  const bash = await optionsCapturadas.canUseTool('Bash', { command: 'ls' }, {})
  assert(bash.behavior === 'deny', `Bash deveria ser negado, veio ${JSON.stringify(bash)}`)
  const write = await optionsCapturadas.canUseTool('Write', { file_path: join(workspaceDir, 'x.md') }, {})
  assert(write.behavior === 'deny', `Write deveria ser negado mesmo dentro do workspace, veio ${JSON.stringify(write)}`)
  const agente = await optionsCapturadas.canUseTool('Agent', {}, {})
  assert(agente.behavior === 'deny', 'Agent (subagente) deveria ser negado')
})

await verificar('canUseTool real: permite WebSearch e as ferramentas do mikoshi', async () => {
  const busca = await optionsCapturadas.canUseTool('WebSearch', { query: 'clima hoje' }, {})
  assert(busca.behavior === 'allow', `WebSearch deveria ser permitido, veio ${JSON.stringify(busca)}`)
  const cabine = await optionsCapturadas.canUseTool('mcp__mikoshi__ver_cabine', {}, {})
  assert(cabine.behavior === 'allow', 'ver_cabine deveria ser permitido')
  const memoria = await optionsCapturadas.canUseTool('mcp__mikoshi__lembrar', { fato: 'x', categoria: 'perfil' }, {})
  assert(memoria.behavior === 'allow', 'lembrar deveria ser permitido')
})

await verificar('canUseTool real: Read só dentro do workspace', async () => {
  const dentro = await optionsCapturadas.canUseTool('Read', { file_path: join(workspaceDir, 'notas.md') }, {})
  assert(dentro.behavior === 'allow', `Read dentro do workspace deveria ser permitido, veio ${JSON.stringify(dentro)}`)
  const fora = await optionsCapturadas.canUseTool('Read', { file_path: '/etc/passwd' }, {})
  assert(fora.behavior === 'deny', `Read fora do workspace deveria ser negado, veio ${JSON.stringify(fora)}`)
})

await verificar('mapeamento de eventos: session-init, text-delta, tool-start, block-done, turn-done', async () => {
  await esperarAte(() => eventosEmitidos.some((e) => e.kind === 'turn-done'))
  const kinds = eventosEmitidos.map((e) => e.kind)
  assert(kinds.includes('session-init'), `faltou session-init em ${JSON.stringify(kinds)}`)
  assert(kinds.includes('text-delta'), `faltou text-delta em ${JSON.stringify(kinds)}`)
  assert(kinds.includes('tool-start'), `faltou tool-start em ${JSON.stringify(kinds)}`)
  assert(kinds.includes('block-done'), `faltou block-done em ${JSON.stringify(kinds)}`)
  assert(kinds.includes('turn-done'), `faltou turn-done em ${JSON.stringify(kinds)}`)

  const init = eventosEmitidos.find((e) => e.kind === 'session-init')
  assert(init.model === 'claude-sonnet-5', `session-init.model inesperado: ${init.model}`)

  const delta = eventosEmitidos.find((e) => e.kind === 'text-delta')
  assert(delta.text === 'Oi, Jean.', `text-delta inesperado: ${delta.text}`)

  const toolStart = eventosEmitidos.find((e) => e.kind === 'tool-start')
  assert(toolStart.toolName === 'mcp__mikoshi__ver_cabine', `tool-start inesperado: ${toolStart.toolName}`)

  const fim = eventosEmitidos.find((e) => e.kind === 'turn-done')
  assert(fim.costUsd === 0.0123, `turn-done.costUsd inesperado: ${fim.costUsd}`)
  assert(fim.isError === false, 'turn-done não deveria ser erro')
})

// ---------------------------------------------------------------------- 4
await verificar('timeout de confirmação: sem resposta, nega dentro do intervalo configurado', async () => {
  const eventos = []
  const confirmar = criarConfirmarNaCabine({
    emit: (evt) => eventos.push(evt),
    log: { write: () => {} },
    timeoutMs: 60
  })
  const inicio = Date.now()
  const aprovado = await confirmar({
    toolName: 'clicar_na_cabine',
    input: { texto: 'Enviar' },
    displayName: 'Clicar em "Enviar" na cabine',
    motivo: 'teste'
  })
  const duracao = Date.now() - inicio
  assert(aprovado === false, 'sem resposta deveria negar')
  assert(duracao >= 50, `deveria ter esperado perto de 60ms, levou ${duracao}ms`)
  assert(duracao < 2000, `não deveria esperar muito mais que o timeout configurado, levou ${duracao}ms`)
  assert(eventos.some((e) => e.kind === 'tool-request'), 'deveria ter emitido tool-request')
  const resolvido = eventos.find((e) => e.kind === 'tool-resolved')
  assert(resolvido && resolvido.approved === false, 'tool-resolved deveria vir com approved:false')
})

await verificar('timeout de confirmação: respondido antes, aprova sem esperar o timeout', async () => {
  const eventos = []
  const confirmar = criarConfirmarNaCabine({
    emit: (evt) => eventos.push(evt),
    log: { write: () => {} },
    // Timeout bem maior que o teste — se a resposta não chegar antes, o
    // teste falha por assert de tempo abaixo, não por travar 5 segundos.
    timeoutMs: 5000
  })
  const promessa = confirmar({
    toolName: 'clicar_na_cabine',
    input: { texto: 'Enviar' },
    displayName: 'Clicar em "Enviar" na cabine',
    motivo: 'teste'
  })
  const pedido = await esperarAte(() => eventos.find((e) => e.kind === 'tool-request'))
  const inicio = Date.now()
  responder(pedido.request.id, true)
  const aprovado = await promessa
  const duracao = Date.now() - inicio
  assert(aprovado === true, 'respondido com true deveria aprovar')
  assert(duracao < 500, `deveria resolver quase na hora, levou ${duracao}ms`)
})

rmSync(DIST_TESTE, { recursive: true, force: true })
rmSync(workspaceDir, { recursive: true, force: true })
rmSync(logDir, { recursive: true, force: true })

console.log(falhou ? `\n${falhou} verificação(ões) falharam` : '\nOK: conversa da VPS íntegra')
process.exit(falhou ? 1 : 0)
