#!/usr/bin/env node
/**
 * TESTE SECO da fila FIFO de fala (G.9.9, docs/G9-CABINE.md §4 9.9) —
 * `src/main/voice.ts`, método `VoiceService.falar`.
 *
 * O BUG REAL, provado na GPU (auditoria de 2026-09-09): `falarSentenca` em
 * `src/main/index.ts` manda cada sentença com `void falar(sentenca)`, sem
 * esperar a anterior terminar. O sidecar (`voice/sidecar.py`) tinha 3
 * threads chamando a MESMA instância de `KPipeline` (Kokoro) ao mesmo
 * tempo: a ORDEM de entrega saiu embaralhada (mandado 1..6, chegou
 * 2,3,1,4,5,6 numa rodada) e uma sentença MORREU com um `RuntimeError` da
 * concorrência — nunca virou áudio. A correção tem duas pernas: o sidecar
 * agora serializa a síntese (`_sintetizar_serializado`, sidecar.py) — isso
 * evita a corrupção, mas sozinho não garante ORDEM (o `ThreadPoolExecutor`
 * do lado Python não promete responder na ordem de chegada); e o Node
 * agora enfileira por `turnoId` (`filasFala`, voice.ts) — cada chamada só
 * manda a próxima requisição ao sidecar depois que a anterior da MESMA
 * sequência respondeu.
 *
 * Sem GPU, sem modelo, sem Python: mesmo esquema de `testar-voz-parcial.mjs`
 * (esbuild bundla `voice.ts`/`logger.ts`, que não importam `electron`, e um
 * sidecar FALSO — script Node puro — fala o protocolo JSONL por stdio). O
 * sidecar falso responde a `speak` com um ATRASO EMBARALHADO DE PROPÓSITO,
 * embutido no próprio texto (formato `"<delayMs>|<rótulo>"`): a sentença
 * "curta" (delay pequeno) responde ANTES da "longa" (delay grande) — é
 * exatamente essa corrida que provou o bug real. O rótulo `PROVOCAR_ERRO`
 * faz o sidecar falso devolver `ok:false`, simulando a síntese que morre.
 *
 * O que prova, em ordem (um item por cenário pedido na etapa):
 *  (a) Ordem de entrega ao chamador bate com a ordem de ENVIO, mesmo com o
 *      sidecar falso respondendo fora de ordem de propósito.
 *  (b) Uma falha no meio da fila não trava as seguintes (a próxima sentença
 *      da MESMA sequência ainda chega, na posição certa) e gera o evento de
 *      auditoria 'voz-fala-erro' — testado com um wrapper local que imita o
 *      `catch` de `falar()` em index.ts (grava no `AuditLog`, sem lançar).
 *  (c) `turnoId`s diferentes não se misturam: cada um só recebe o que é seu,
 *      E um turno "lento" não atrasa um turno "rápido" que roda ao lado —
 *      são filas independentes, não uma fila global.
 *
 * Rode com `npm run test:fila-fala`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

/** Mesma técnica de `testar-voz-parcial.mjs`: bundle dentro do repo, para o Node achar `node_modules`. */
function bundlar(entrada) {
  const dir = mkdtempSync(join(DIST_TESTE, 'fila-fala-'))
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

// O sidecar FALSO: fala o protocolo real (ready/ping/speak) sem GPU nem
// modelo. O texto de `speak` é sempre "<delayMs>|<rótulo>" — o falso usa o
// `delayMs` para responder fora de ordem DE PROPÓSITO (a resposta da
// sentença "curta" sai antes da "longa"), e o `rótulo` como o conteúdo do
// áudio (em base64), para o teste conferir QUAL sentença voltou em qual
// posição. `PROVOCAR_ERRO` como rótulo simula uma síntese que falha.
const SIDECAR_FALSO = `
import readline from 'node:readline'
const rl = readline.createInterface({ input: process.stdin })
function responder(obj) { process.stdout.write(JSON.stringify(obj) + '\\n') }
responder({ event: 'ready', stt: 'falso', device: 'cpu', tts_engine: 'falso' })
rl.on('line', (linha) => {
  let req
  try { req = JSON.parse(linha) } catch { return }
  const { id, cmd } = req
  if (cmd === 'ping') return responder({ id, ok: true, pong: true })
  if (cmd === 'speak') {
    const texto = req.text || ''
    const sep = texto.indexOf('|')
    const delay = sep < 0 ? 0 : Number(texto.slice(0, sep)) || 0
    const rotulo = sep < 0 ? texto : texto.slice(sep + 1)
    setTimeout(() => {
      if (rotulo === 'PROVOCAR_ERRO') return responder({ id, ok: false, erro: 'sintese falsa falhou' })
      responder({ id, ok: true, audio: Buffer.from(rotulo, 'utf8').toString('base64'), format: 'wav' })
    }, delay)
    return
  }
  responder({ id, ok: false, erro: 'comando desconhecido: ' + cmd })
})
`

const homeFalso = mkdtempSync(join(tmpdir(), 'mikoshi-fila-fala-'))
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
function decodificarAudio(base64) {
  return Buffer.from(base64, 'base64').toString('utf8')
}

function novoServico(nome) {
  const log = new AuditLog(join(homeFalso, `log-${nome}`))
  const voz = new VoiceService({
    raizProjeto: homeFalso, // não usado de verdade: comandoSidecar sobrepõe
    log,
    onStatus: () => {},
    comandoSidecar: { comando: process.execPath, script: sidecarPath }
  })
  return { voz, log, dirLog: join(homeFalso, `log-${nome}`) }
}

/**
 * Imita o `catch` de `falar()` em `src/main/index.ts` (2026-09-09, G.9.9):
 * uma síntese que falha não lança para quem chamou o turno inteiro — grava
 * 'voz-fala-erro' na auditoria (erro + até 80 chars da sentença) e segue em
 * silêncio. `resultados` acumula na ORDEM em que cada chamada resolve —
 * é isso que os cenários (a)/(b) conferem.
 */
async function falarComAuditoria(voz, log, delayMs, rotulo, turnoId, resultados) {
  try {
    const { audio } = await voz.falar(`${delayMs}|${rotulo}`, turnoId)
    resultados.push(decodificarAudio(audio))
  } catch (err) {
    log.write('voz-fala-erro', {
      erro: err instanceof Error ? err.message : String(err),
      trecho: rotulo.slice(0, 80)
    })
    resultados.push(`ERRO:${rotulo}`)
  }
}

/** Mesmo carimbo de arquivo que `AuditLog` usa (logger.ts) — hora LOCAL. */
function nomeArquivoDeHoje() {
  const now = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.jsonl`
}

await verificar('(a) ordem de entrega bate com a ordem de envio, mesmo com respostas embaralhadas', async () => {
  const { voz, log } = novoServico('ordem')
  await voz.iniciar()
  try {
    const turno = 't-ordem'
    const resultados = []
    // Delays de propósito fora de ordem: "dois" (3ms) e "quatro" (2ms) voltam
    // do sidecar falso muito antes de "um" (30ms) — é a mesma corrida que
    // embaralhou a rajada real na GPU. Sem a fila, `resultados` sairia na
    // ordem de RESPOSTA (dois, quatro, seis, tres, cinco, um ou parecido);
    // com a fila, tem de sair na ordem de ENVIO.
    const tarefas = [
      falarComAuditoria(voz, log, 30, 'um', turno, resultados),
      falarComAuditoria(voz, log, 3, 'dois', turno, resultados),
      falarComAuditoria(voz, log, 20, 'tres', turno, resultados),
      falarComAuditoria(voz, log, 2, 'quatro', turno, resultados),
      falarComAuditoria(voz, log, 25, 'cinco', turno, resultados),
      falarComAuditoria(voz, log, 4, 'seis', turno, resultados)
    ]
    await Promise.all(tarefas)
    const esperado = ['um', 'dois', 'tres', 'quatro', 'cinco', 'seis']
    assert(
      JSON.stringify(resultados) === JSON.stringify(esperado),
      `esperava ${JSON.stringify(esperado)}, veio ${JSON.stringify(resultados)}`
    )
  } finally {
    voz.parar()
  }
})

await verificar('(b) falha no meio não trava a fila e grava a auditoria', async () => {
  const { voz, log, dirLog } = novoServico('erro')
  await voz.iniciar()
  try {
    const turno = 't-erro'
    const resultados = []
    await Promise.all([
      falarComAuditoria(voz, log, 20, 'primeira', turno, resultados),
      falarComAuditoria(voz, log, 5, 'PROVOCAR_ERRO', turno, resultados),
      falarComAuditoria(voz, log, 1, 'terceira', turno, resultados)
    ])
    assert(
      JSON.stringify(resultados) === JSON.stringify(['primeira', 'ERRO:PROVOCAR_ERRO', 'terceira']),
      `a falha do meio travou ou desordenou a fila: ${JSON.stringify(resultados)}`
    )
    const conteudoLog = readFileSync(join(dirLog, nomeArquivoDeHoje()), 'utf8')
    assert(conteudoLog.includes('"event":"voz-fala-erro"'), 'evento voz-fala-erro não foi gravado na auditoria')
    assert(conteudoLog.includes('PROVOCAR_ERRO'), 'auditoria não guardou o trecho da sentença que falhou')
  } finally {
    voz.parar()
  }
})

await verificar('(c) ids de turnos diferentes não se misturam (conteúdo)', async () => {
  const { voz, log } = novoServico('turnos-conteudo')
  await voz.iniciar()
  try {
    const resA = []
    const resB = []
    await Promise.all([
      falarComAuditoria(voz, log, 30, 'A1', 'A', resA),
      falarComAuditoria(voz, log, 5, 'B1', 'B', resB),
      falarComAuditoria(voz, log, 10, 'A2', 'A', resA),
      falarComAuditoria(voz, log, 1, 'B2', 'B', resB)
    ])
    assert(JSON.stringify(resA) === JSON.stringify(['A1', 'A2']), `turno A: ${JSON.stringify(resA)}`)
    assert(JSON.stringify(resB) === JSON.stringify(['B1', 'B2']), `turno B: ${JSON.stringify(resB)}`)
  } finally {
    voz.parar()
  }
})

await verificar('(c) ids de turnos diferentes não se misturam (independência: um lento não trava o outro)', async () => {
  const { voz } = novoServico('turnos-independencia')
  await voz.iniciar()
  try {
    const inicio = Date.now()
    // Turno A pediu uma fala "lenta" (150ms no sidecar falso) e NÃO é
    // aguardado — exatamente como `falarSentenca` faz (`void falar(...)`).
    // Se a fila do turno B estivesse (por engano) compartilhando a mesma
    // fila do turno A em vez de ter a sua própria, a resposta de B teria de
    // esperar os 150ms de A. Com filas independentes por turnoId, B volta
    // quase imediatamente.
    const lentaDeA = voz.falar('150|lenta', 'A')
    const rapidaDeB = await voz.falar('5|rapida', 'B')
    const decorridoMs = Date.now() - inicio
    assert(decodificarAudio(rapidaDeB.audio) === 'rapida', 'conteúdo da resposta de B veio errado')
    assert(
      decorridoMs < 100,
      `turno B esperou o turno A: levou ${decorridoMs}ms (a fala lenta de A leva 150ms; B devia voltar em ~5-20ms se as filas são independentes)`
    )
    await lentaDeA // não deixa o processo do sidecar falso pendurado no parar()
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
console.log('\nOK: fila de fala em ordem, falha não trava, turnos independentes')
