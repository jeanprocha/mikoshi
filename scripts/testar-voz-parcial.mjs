#!/usr/bin/env node
/**
 * TESTE SECO da máquina de estados da transcrição parcial (fase 8a,
 * docs/G9-CABINE.md §4 9.8 item 2) — `src/main/voice.ts`, método
 * `transcreverParcial`.
 *
 * Sem GPU, sem modelo, sem Python: `voice.ts` não importa `electron`, então
 * bundlamos com esbuild (mesmo padrão de `testar-transporte.mjs`/
 * `testar-cabine.mjs`) e o `comandoSidecar` (só existe para teste, ver o
 * comentário do tipo `Opcoes` em `voice.ts`) aponta para um sidecar FALSO —
 * um script Node puro, escrito num arquivo temporário aqui embaixo — que
 * fala o mesmo protocolo JSONL por stdio, sem nenhuma GPU por trás. O alvo
 * é a MÁQUINA DE ESTADOS do lado do Node (fila por audioId, fallback em
 * erro), não a qualidade da transcrição em si — isso é
 * `voice/teste_parcial.py`, com o sidecar de verdade.
 *
 * O que prova, em ordem (um item por cenário pedido na etapa):
 *  1. Caminho feliz: pedaços (`final:false`) voltam como `parcial`, o bloco
 *     final (`final:true`) volta como `texto`.
 *  2. Duas sessões (audioId) com pedaços entrelaçados, sem uma esperar a
 *     outra: cada uma só recebe o que é dela — "ids não se misturam".
 *  3. Um pedaço que falha marca a sessão e devolve `{}` (sem prejuízo: o
 *     bloco final ainda chega); o bloco final da MESMA sessão, depois do
 *     erro, cai para `transcrever()` — a passada única de sempre — em vez
 *     de tentar `transcribe_partial` de novo. Provado pelo prefixo da
 *     resposta do sidecar falso: 'completo:' é o comando antigo (`transcribe`),
 *     'final:' seria o novo (`transcribe_partial`, que não deveria mais ser
 *     chamado depois do erro).
 *  4. Pedaços da MESMA sessão disparados sem aguardar um pelo outro saem
 *     ORDENADOS (a fila por audioId em `voice.ts`), mesmo com o sidecar
 *     falso respondendo em ordem embaralhada de propósito (atraso
 *     aleatório em cada pedaço).
 *
 * Rode com `npm run test:voz-parcial`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

/** Mesma técnica de `testar-transporte.mjs`: bundle dentro do repo, para o Node achar `node_modules`. */
function bundlar(entrada) {
  const dir = mkdtempSync(join(DIST_TESTE, 'voz-parcial-'))
  const outfile = join(dir, 'bundle.mjs')
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: EXTERNOS_DE_TESTE,
    outfile
  })
  return outfile
}

const { VoiceService } = await import(pathToFileURL(bundlar('src/main/voice.ts')).href)
const { AuditLog } = await import(pathToFileURL(bundlar('src/main/logger.ts')).href)

// O sidecar FALSO: fala o protocolo real (ready/ping/transcribe/
// transcribe_partial) sem GPU nem modelo. `PROVOCAR_ERRO` como conteúdo do
// áudio (decodificado) é o gatilho de teste para simular uma falha do
// sidecar de verdade a meio da fala.
const SIDECAR_FALSO = `
import readline from 'node:readline'
const rl = readline.createInterface({ input: process.stdin })
const contadores = new Map()
function responder(obj) { process.stdout.write(JSON.stringify(obj) + '\\n') }
function decodificar(b64) { return Buffer.from(b64 || '', 'base64').toString('utf8') }
responder({ event: 'ready', stt: 'falso', device: 'cpu', tts_engine: 'falso' })
rl.on('line', (linha) => {
  let req
  try { req = JSON.parse(linha) } catch { return }
  const { id, cmd } = req
  if (cmd === 'ping') return responder({ id, ok: true, pong: true })
  if (cmd === 'transcribe') return responder({ id, ok: true, text: 'completo:' + decodificar(req.audio) })
  if (cmd === 'transcribe_partial') {
    const audioId = req.audioId
    const conteudo = decodificar(req.audio)
    // Atraso aleatório: sem a fila por audioId em voice.ts, dois pedaços da
    // MESMA sessão disparados sem esperar um pelo outro poderiam responder
    // fora de ordem — é exatamente essa corrida que o teste 4 verifica.
    setTimeout(() => {
      if (conteudo === 'PROVOCAR_ERRO') return responder({ id, ok: false, erro: 'falha simulada' })
      if (req.final) return responder({ id, ok: true, audioId, final: true, text: 'final:' + conteudo })
      const n = (contadores.get(audioId) || 0) + 1
      contadores.set(audioId, n)
      return responder({ id, ok: true, audioId, final: false, parcial: 'parcial:' + conteudo + ':' + n })
    }, Math.floor(Math.random() * 15))
    return
  }
  responder({ id, ok: false, erro: 'comando desconhecido: ' + cmd })
})
`

const homeFalso = mkdtempSync(join(tmpdir(), 'mikoshi-voz-parcial-'))
const sidecarPath = join(homeFalso, 'sidecar-falso.mjs')
writeFileSync(sidecarPath, SIDECAR_FALSO, 'utf8')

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
function b64(s) {
  return Buffer.from(s, 'utf8').toString('base64')
}

function novoServico(nome) {
  const log = new AuditLog(join(homeFalso, `log-${nome}`))
  return new VoiceService({
    raizProjeto: homeFalso, // não usado de verdade: comandoSidecar sobrepõe
    log,
    onStatus: () => {},
    comandoSidecar: { comando: process.execPath, script: sidecarPath }
  })
}

await verificar('caminho feliz: pedaços viram parcial, bloco final vira texto', async () => {
  const voz = novoServico('feliz')
  await voz.iniciar()
  try {
    const p1 = await voz.transcreverParcial('sessao-1', b64('oi'), false)
    assert(p1.parcial === 'parcial:oi:1', `esperava parcial:oi:1, veio ${JSON.stringify(p1)}`)
    const p2 = await voz.transcreverParcial('sessao-1', b64('tudo bem'), false)
    assert(p2.parcial === 'parcial:tudo bem:2', `esperava parcial:tudo bem:2, veio ${JSON.stringify(p2)}`)
    const fim = await voz.transcreverParcial('sessao-1', b64('oi tudo bem'), true)
    assert(fim.texto === 'final:oi tudo bem', `esperava final:oi tudo bem, veio ${JSON.stringify(fim)}`)
  } finally {
    voz.parar()
  }
})

await verificar('ids não se misturam: duas sessões entrelaçadas', async () => {
  const voz = novoServico('entrelacado')
  await voz.iniciar()
  try {
    const [a1, b1, a2, b2] = await Promise.all([
      voz.transcreverParcial('a', b64('A1'), false),
      voz.transcreverParcial('b', b64('B1'), false),
      voz.transcreverParcial('a', b64('A2'), false),
      voz.transcreverParcial('b', b64('B2'), false)
    ])
    assert(a1.parcial === 'parcial:A1:1', `a1: ${JSON.stringify(a1)}`)
    assert(a2.parcial === 'parcial:A2:2', `a2: ${JSON.stringify(a2)}`)
    assert(b1.parcial === 'parcial:B1:1', `b1: ${JSON.stringify(b1)}`)
    assert(b2.parcial === 'parcial:B2:2', `b2: ${JSON.stringify(b2)}`)
  } finally {
    voz.parar()
  }
})

await verificar('pedaço com erro no meio cai para o caminho antigo no bloco final', async () => {
  const voz = novoServico('erro')
  await voz.iniciar()
  try {
    const ok = await voz.transcreverParcial('c', b64('primeiro pedaço'), false)
    assert(ok.parcial === 'parcial:primeiro pedaço:1', JSON.stringify(ok))
    const comErro = await voz.transcreverParcial('c', b64('PROVOCAR_ERRO'), false)
    assert(Object.keys(comErro).length === 0, `pedaço com erro devia devolver {}, veio ${JSON.stringify(comErro)}`)
    const fim = await voz.transcreverParcial('c', b64('fala inteira'), true)
    assert(
      fim.texto === 'completo:fala inteira',
      `depois do erro, o bloco final devia cair para 'transcribe' (prefixo completo:), veio ${JSON.stringify(fim)}`
    )
  } finally {
    voz.parar()
  }
})

await verificar('pedaços da mesma sessão saem ordenados mesmo sem aguardar um pelo outro', async () => {
  const voz = novoServico('ordem')
  await voz.iniciar()
  try {
    const p1 = voz.transcreverParcial('ordem', b64('um'), false)
    const p2 = voz.transcreverParcial('ordem', b64('dois'), false)
    const p3 = voz.transcreverParcial('ordem', b64('tres'), false)
    const [r1, r2, r3] = await Promise.all([p1, p2, p3])
    assert(r1.parcial === 'parcial:um:1', JSON.stringify(r1))
    assert(r2.parcial === 'parcial:dois:2', JSON.stringify(r2))
    assert(r3.parcial === 'parcial:tres:3', JSON.stringify(r3))
  } finally {
    voz.parar()
  }
})

rmSync(homeFalso, { recursive: true, force: true })
rmSync(DIST_TESTE, { recursive: true, force: true })

if (falhou > 0) {
  console.log(`\nFALHOU: ${falhou} caso(s)`)
  process.exit(1)
}
console.log('\nOK: transcrição parcial íntegra')
