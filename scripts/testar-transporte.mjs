#!/usr/bin/env node
/**
 * TESTE SECO do transporte (etapa 9.5, docs/G9-CABINE.md §4 9.5).
 *
 * Sem modelo, sem rede de verdade: só loopback. Duas partes, como a própria
 * entrega:
 *
 *  1. O SERVIDOR (`src/main/mesa.ts`) — bundlado com esbuild, igual ao que
 *     `scripts/testar-persona.mjs` já faz com `persona.ts`/`agent.ts`, porque
 *     `mesa.ts` não importa `electron` e por isso carrega em Node puro. Sobe
 *     numa porta efêmera (`porta: 0`) com HOME falso, e um despacho/log
 *     FALSOS (não o `despacho` de verdade do `index.ts` — a garantia de que
 *     o mapa real bate com o que a mesa espera é o typecheck do `index.ts`
 *     mais o teste manual do Jean; aqui o alvo é o CONTRATO do servidor:
 *     token, recusa de canal soLocal, broadcast, cliente que cai).
 *  2. O CLIENTE (`src/renderer/src/transporte/transporteWs.ts`) — bundlado à
 *     parte, testado contra um servidor WS cru (não a `ServidorMesa`, que
 *     teria de coordenar o token rotativo no restart — o que este teste
 *     mede é só a reconexão com backoff, uma preocupação do PROTOCOLO, não
 *     do token).
 *
 * Rode com `npm run test:transporte`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { WebSocketServer } from 'ws'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

/** Mesmo padrão de `testar-persona.mjs`: o bundle precisa morar DENTRO do
 * repositório para o Node achar `node_modules` subindo diretórios a partir
 * dele — é o que faz um `external` resolver de verdade. */
function bundlar(entrada, externos = []) {
  const dir = mkdtempSync(join(DIST_TESTE, 'transporte-'))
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

const { ServidorMesa } = await import(
  pathToFileURL(bundlar('src/main/mesa.ts', ['ws'])).href
)
const { criarTransporteWs } = await import(
  pathToFileURL(bundlar('src/renderer/src/transporte/transporteWs.ts')).href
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

/** Espera até `fn()` devolver algo truthy, ou estoura por timeout — evita `sleep` fixo demais para CI lento. */
async function esperarAte(fn, { timeoutMs = 4000, passoMs = 20 } = {}) {
  const fim = Date.now() + timeoutMs
  while (Date.now() < fim) {
    const v = fn()
    if (v) return v
    await esperar(passoMs)
  }
  throw new Error('timeout esperando condição')
}

// ---------------------------------------------------------------- fixtures

/** HOME falso — nunca escreve em `~/Mikoshi` de verdade. */
function novoBaseDirFalso() {
  return mkdtempSync(join(tmpdir(), 'mikoshi-mesa-teste-'))
}

function novoLogFalso() {
  const linhas = []
  return { linhas, log: { write: (evento, dados) => linhas.push({ evento, dados }) } }
}

/** Sobe uma ServidorMesa de teste com despacho/canaisSoLocais fictícios, porta efêmera. */
async function subirServidor({ despacho = {}, canaisSoLocais = new Set() } = {}) {
  const baseDir = novoBaseDirFalso()
  const diretorioEstatico = mkdtempSync(join(tmpdir(), 'mikoshi-mesa-estatico-'))
  const { linhas, log } = novoLogFalso()
  const servidor = new ServidorMesa({ baseDir, diretorioEstatico, despacho, canaisSoLocais, log, porta: 0 })
  servidor.iniciar()
  // `listen()` é assíncrono — espera a porta efêmera sair de 0 antes de
  // qualquer cliente tentar conectar (sem isto, a primeira tentativa corre
  // contra o próprio boot do servidor).
  await esperarAte(() => servidor.porta !== 0, { timeoutMs: 2000 })
  const token = readFileSync(servidor.arquivoToken, 'utf8')
  return { servidor, linhas, baseDir, diretorioEstatico, token }
}

function pararServidor({ servidor, baseDir, diretorioEstatico }) {
  servidor.parar()
  rmSync(baseDir, { recursive: true, force: true })
  rmSync(diretorioEstatico, { recursive: true, force: true })
}

/** Conecta um cliente WS cru (sem passar por transporteWs.ts) — para os testes do PROTOCOLO do servidor. */
function conectarCliente(porta, token) {
  return new WebSocket(`ws://127.0.0.1:${porta}/ws?token=${encodeURIComponent(token)}`)
}

function proximaMensagem(ws) {
  return new Promise((resolve, reject) => {
    ws.addEventListener('message', (ev) => resolve(JSON.parse(String(ev.data))), { once: true })
    ws.addEventListener('close', (ev) => reject(new Error(`fechou antes de mandar: ${ev.code}`)), {
      once: true
    })
  })
}

function proximoFechamento(ws) {
  return new Promise((resolve) => {
    ws.addEventListener('close', (ev) => resolve(ev), { once: true })
  })
}

// ---------------------------------------------------------------------- 1
await verificar('token errado: o servidor fecha com o código 4401', async () => {
  const ctx = await subirServidor()
  try {
    const cliente = conectarCliente(ctx.servidor.porta, 'token-errado-de-proposito')
    const ev = await proximoFechamento(cliente)
    assert(ev.code === 4401, `código veio ${ev.code}, esperava 4401`)
  } finally {
    pararServidor(ctx)
  }
})

// ---------------------------------------------------------------------- 2
await verificar('token certo: recebe estado-inicial e depois um evento emitido', async () => {
  const ctx = await subirServidor()
  try {
    const cliente = conectarCliente(ctx.servidor.porta, ctx.token)
    const inicial = await proximaMensagem(cliente)
    assert(inicial.tipo === 'estado-inicial', `veio tipo=${inicial.tipo}`)
    assert(inicial.modelo === null, 'modelo deveria começar null, sem nenhum session-init ainda')
    assert(Array.isArray(inicial.pendencias) && inicial.pendencias.length === 0, 'pendências deveriam começar vazias')

    const proxima = proximaMensagem(cliente)
    ctx.servidor.notificar({ kind: 'nota', texto: 'oi da mesa' })
    const msg = await proxima
    assert(msg.tipo === 'evento', `veio tipo=${msg.tipo}`)
    assert(msg.evento.kind === 'nota' && msg.evento.texto === 'oi da mesa', 'o evento não bateu')
  } finally {
    pararServidor(ctx)
  }
})

// ---------------------------------------------------------------------- 3
await verificar('comando chat:send chega no handler falso com o payload', async () => {
  let recebido
  const ctx = await subirServidor({ despacho: { 'chat:send': (payload) => (recebido = payload) } })
  try {
    const cliente = conectarCliente(ctx.servidor.porta, ctx.token)
    await proximaMensagem(cliente) // estado-inicial
    cliente.send(JSON.stringify({ tipo: 'comando', canal: 'chat:send', payload: 'oi mikoshi' }))
    await esperarAte(() => recebido !== undefined)
    assert(recebido === 'oi mikoshi', `payload chegou como ${JSON.stringify(recebido)}`)
  } finally {
    pararServidor(ctx)
  }
})

// ---------------------------------------------------------------------- 4
await verificar('comando janela:hover (soLocal) é recusado e logado, não chama o despacho', async () => {
  let chamou = false
  const ctx = await subirServidor({
    despacho: { 'janela:hover': () => (chamou = true) },
    canaisSoLocais: new Set(['janela:hover'])
  })
  try {
    const cliente = conectarCliente(ctx.servidor.porta, ctx.token)
    await proximaMensagem(cliente) // estado-inicial
    cliente.send(JSON.stringify({ tipo: 'comando', canal: 'janela:hover', payload: true }))
    // Não tem como esperar por um "não aconteceu" com certeza — dá um tempo
    // curto e confere o log, que É síncrono no momento da recusa.
    await esperarAte(() => ctx.linhas.some((l) => l.evento === 'mesa-canal-recusado'), {
      timeoutMs: 1000
    })
    assert(!chamou, 'o despacho foi chamado — o canal soLocal não deveria ter passado')
    const linha = ctx.linhas.find((l) => l.evento === 'mesa-canal-recusado')
    assert(linha.dados.canal === 'janela:hover', 'o log não registrou qual canal foi recusado')
  } finally {
    pararServidor(ctx)
  }
})

// ---------------------------------------------------------------------- 5
await verificar('dois clientes recebem o mesmo evento na mesma ordem', async () => {
  const ctx = await subirServidor()
  try {
    const token = ctx.token
    const c1 = conectarCliente(ctx.servidor.porta, token)
    const c2 = conectarCliente(ctx.servidor.porta, token)
    await Promise.all([proximaMensagem(c1), proximaMensagem(c2)]) // os dois estado-inicial

    const recebidos1 = []
    const recebidos2 = []
    c1.addEventListener('message', (ev) => recebidos1.push(JSON.parse(String(ev.data))))
    c2.addEventListener('message', (ev) => recebidos2.push(JSON.parse(String(ev.data))))

    ctx.servidor.notificar({ kind: 'nota', texto: 'um' })
    ctx.servidor.notificar({ kind: 'nota', texto: 'dois' })
    ctx.servidor.notificar({ kind: 'nota', texto: 'três' })

    await esperarAte(() => recebidos1.length >= 3 && recebidos2.length >= 3)

    const textos1 = recebidos1.map((m) => m.evento.texto)
    const textos2 = recebidos2.map((m) => m.evento.texto)
    assert(JSON.stringify(textos1) === JSON.stringify(['um', 'dois', 'três']), `c1 veio ${textos1}`)
    assert(JSON.stringify(textos1) === JSON.stringify(textos2), 'os dois clientes divergiram na ordem')
  } finally {
    pararServidor(ctx)
  }
})

// ---------------------------------------------------------------------- 6
await verificar('um cliente que cai não derruba o servidor nem os outros', async () => {
  const ctx = await subirServidor()
  try {
    const token = ctx.token
    const c1 = conectarCliente(ctx.servidor.porta, token)
    const c2 = conectarCliente(ctx.servidor.porta, token)
    await Promise.all([proximaMensagem(c1), proximaMensagem(c2)])

    c1.close() // cai "sujo" o bastante: só fecha, sem protocolo especial
    await esperarAte(() => c1.readyState === WebSocket.CLOSED)

    // O servidor segue vivo: c2 ainda recebe evento novo, e um cliente novo consegue entrar.
    const proxima = proximaMensagem(c2)
    ctx.servidor.notificar({ kind: 'nota', texto: 'ainda de pé' })
    const msg = await proxima
    assert(msg.evento.texto === 'ainda de pé', 'c2 parou de receber depois de c1 cair')

    const c3 = conectarCliente(ctx.servidor.porta, token)
    const inicial3 = await proximaMensagem(c3)
    assert(inicial3.tipo === 'estado-inicial', 'um cliente novo não conseguiu conectar depois da queda de c1')
  } finally {
    pararServidor(ctx)
  }
})

// ============================================================ lado cliente

/** Servidor WS cru (não a ServidorMesa — aqui o alvo é só o PROTOCOLO de reconexão do transporteWs.ts, não o token rotativo do mesa.ts). */
function abrirServidorFake(porta = 0) {
  const wss = new WebSocketServer({ port: porta })
  wss.on('connection', (ws) => {
    ws.send(JSON.stringify({ tipo: 'estado-inicial', modelo: null, atividade: null, pendencias: [] }))
  })
  return wss
}

function aoEscutar(wss) {
  return new Promise((resolve) => {
    if (wss.address()) return resolve(wss.address().port)
    wss.once('listening', () => resolve(wss.address().port))
  })
}

function fecharServidorFake(wss) {
  return new Promise((resolve) => {
    for (const cliente of wss.clients) cliente.terminate()
    wss.close(() => resolve())
  })
}

await verificar('transporteWs.ts: reconecta depois do servidor cair e subir de novo', async () => {
  let servidor = abrirServidorFake(0)
  const porta = await aoEscutar(servidor)

  const estados = []
  const transporte = criarTransporteWs({ url: `ws://127.0.0.1:${porta}/ws` })
  const cancelar = transporte.onEvent((evt) => {
    if (evt.kind === 'transporte') estados.push(evt.estado)
  })

  try {
    await esperarAte(() => estados.includes('conectado'), { timeoutMs: 3000 })

    await fecharServidorFake(servidor)
    await esperarAte(() => estados.includes('desconectado'), { timeoutMs: 3000 })

    // Sobe de novo NA MESMA porta — é o "cair e subir" do enunciado.
    servidor = abrirServidorFake(porta)
    await aoEscutar(servidor)

    await esperarAte(() => estados.filter((e) => e === 'conectado').length >= 2, {
      timeoutMs: 10_000
    })
  } finally {
    cancelar()
    transporte.fechar()
    await fecharServidorFake(servidor)
  }
})

rmSync(DIST_TESTE, { recursive: true, force: true })

console.log(falhou ? `\n${falhou} verificação(ões) falharam` : '\nOK: transporte íntegro')
process.exit(falhou ? 1 : 0)
