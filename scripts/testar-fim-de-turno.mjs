#!/usr/bin/env node
/**
 * TESTE SECO do fim de turno HÍBRIDO (G.10.7, docs/G10-CONVERSA.md §10.7) —
 * `src/renderer/src/audio/gravador.ts`, o desenho híbrido energia + Smart
 * Turn v2.
 *
 * `Gravador` é código de RENDERER (usa `AudioContext`, `AudioWorkletNode`,
 * `navigator.mediaDevices`) — sem browser de verdade, `preparar()` quebraria.
 * Em vez de reimplementar a lógica (o padrão de `testar-barge-in.mjs`/
 * `testar-fila-fala.mjs`, usado quando o arquivo real importa `electron`),
 * este teste faz algo mais forte: um shim MÍNIMO de `AudioContext`/
 * `AudioWorkletNode`/`navigator`/`performance` — o suficiente para
 * `preparar()`/`iniciar()` rodarem de verdade — e captura o handler que o
 * `Gravador` real registra em `port.onmessage`. Dali em diante é o CÓDIGO DE
 * PRODUÇÃO de verdade recebendo quadros de áudio sintéticos, com um relógio
 * falso (`globalThis.performance.now`) controlado à mão — sem esperar tempo
 * real nenhum, e sem GPU/sidecar: o detector é uma função injetada
 * (`detectorFimDeTurno`, o 5º parâmetro do construtor) que este teste
 * controla por completo (promessas que só resolvem quando o teste manda).
 *
 * O que prova, em ordem (os quatro cenários pedidos na entrega):
 *  1. "não terminou" (detector resolve `false`): a gravação CONTINUA — e uma
 *     nova fala seguida de novo silêncio pergunta DE NOVO (só pergunta uma
 *     vez por silêncio).
 *  2. "terminou" (detector resolve `true`): a gravação PARA e entrega o
 *     áudio.
 *  3. Teto absoluto: mesmo com o detector nunca respondendo (promessa presa
 *     para sempre), o silêncio ultrapassando `TETO_ESPERA_SEMANTICA_MS` corta
 *     de qualquer jeito.
 *  4. Falha do detector (promessa REJEITA): a partir daí, esta gravação cai
 *     para o comportamento por energia de sempre — silêncio de 450ms corta,
 *     sem perguntar de novo ao detector.
 *
 * Rode com `npm run test:fim-de-turno`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const DIST_TESTE = join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

function bundlar(entrada) {
  const dir = mkdtempSync(join(DIST_TESTE, 'fim-de-turno-'))
  const outfile = join(dir, 'bundle.mjs')
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', outfile })
  return outfile
}

// --- Shim mínimo de browser: só o que `preparar()`/`comecarCaptura()` tocam ---

let ultimoNoFalso = null

class AudioContextFalso {
  constructor() {
    this.state = 'running'
    this.audioWorklet = { addModule: async () => {} }
  }
  createMediaStreamSource() {
    return { connect() {} }
  }
  async resume() {}
  async close() {}
}

class AudioWorkletNodeFalso {
  constructor() {
    this.port = { onmessage: null }
    ultimoNoFalso = this
  }
  disconnect() {}
}

let relogio = 0
globalThis.performance = { now: () => relogio }
if (!globalThis.crypto) globalThis.crypto = {}
if (!globalThis.crypto.randomUUID) {
  let n = 0
  globalThis.crypto.randomUUID = () => `id-falso-${++n}`
}
globalThis.AudioContext = AudioContextFalso
globalThis.AudioWorkletNode = AudioWorkletNodeFalso
// Node 21+ já tem um `navigator` global (getter só-leitura, `navigator.userAgent`
// do próprio runtime) — `=` direto dá TypeError; precisa redefinir a propriedade.
Object.defineProperty(globalThis, 'navigator', {
  value: {
    mediaDevices: {
      getUserMedia: async () => ({
        getAudioTracks: () => [{ label: 'mic-falso' }],
        getTracks: () => []
      })
    }
  },
  writable: true,
  configurable: true
})
globalThis.window = { location: { href: 'http://localhost/' } }

const { Gravador } = await import(pathToFileURL(bundlar('src/renderer/src/audio/gravador.ts')).href)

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

// Um quadro real do worklet tem 128 amostras a 16kHz = 8ms. Mandar UM quadro
// por chamada mas avançar o relógio falso em saltos maiores (como um teste
// mais simples faria) desalinharia `pedacos` (quantos ms de ÁUDIO foram
// empilhados) do relógio (quantos ms de TEMPO passaram) — e `parar()` usa
// `pedacos` para decidir "curta demais" (MIN_FALA_MS). Por isso
// `enviarQuadro(deltaMs, ...)` empilha vários quadros de 8ms cada, um por
// um, até cobrir `deltaMs` — exatamente como o worklet de verdade faria.
const MS_POR_QUADRO = (128 / 16000) * 1000 // 8ms

/** Um quadro constante — `ALTO` cruza o limiar de fala, `BAIXO` não. */
function quadro(amplitude) {
  const q = new Float32Array(128)
  for (let i = 0; i < q.length; i++) q[i] = amplitude * (i % 2 === 0 ? 1 : -1) // gera RMS != 0 sem zerar o ZCR
  return q
}
const QUADRO_ALTO = quadro(0.3) // bem acima do piso/ruído — fala de verdade
const QUADRO_BAIXO = quadro(0.0001) // abaixo do piso — silêncio

/** Controlador de um detector falso: cada chamada empilha uma promessa que o teste resolve/rejeita à mão. */
function detectorControlavel() {
  const pendentes = []
  const chamadas = []
  const fn = (pcm) => {
    chamadas.push(pcm)
    return new Promise((resolve, reject) => pendentes.push({ resolve, reject }))
  }
  return { fn, pendentes, chamadas }
}

/** Monta um Gravador novo (preparado) e devolve junto o `enviarQuadro` que alimenta `port.onmessage` com o relógio falso já avançando. */
async function montarGravador(detectorFn) {
  relogio = 0
  ultimoNoFalso = null
  let ultimoFim = undefined
  const g = new Gravador(
    () => {}, // onNivel
    (pcm, info) => {
      ultimoFim = { pcm, info }
    }, // onFim
    () => {}, // onFala (modo ambiente, não usado neste teste)
    undefined, // onParcial
    detectorFn
  )
  await g.iniciar()
  const no = ultimoNoFalso
  assert(no?.port?.onmessage, 'AudioWorkletNode falso não capturou o onmessage — preparar() não rodou como esperado')

  /** Avança o relógio falso em `deltaMs`, entregando um quadro de 8ms por vez (ver o comentário de `MS_POR_QUADRO`). */
  const enviarQuadro = (deltaMs, q) => {
    const n = Math.max(1, Math.round(deltaMs / MS_POR_QUADRO))
    for (let i = 0; i < n; i++) {
      relogio += MS_POR_QUADRO
      no.port.onmessage({ data: q })
    }
  }
  return { g, enviarQuadro, ultimoFim: () => ultimoFim }
}

// Calibragem (CALIBRAGEM_MS=250) precisa terminar com SILÊNCIO — se um
// quadro ALTO chegasse ainda dentro da janela de calibragem, ele inflaria
// `ruidoBase` e o limiar de fala nunca mais seria cruzado. 320ms de silêncio
// (com folga sobre os 250ms) garante isso antes de qualquer fala no teste.
function calibrar(enviarQuadro) {
  enviarQuadro(320, QUADRO_BAIXO)
}

// ============================================================ 1) "não terminou" continua, e pergunta de novo no próximo silêncio
await verificar('"não terminou": continua gravando, e pergunta de novo só no PRÓXIMO silêncio', async () => {
  const { pendentes, chamadas, fn } = detectorControlavel()
  const { enviarQuadro, ultimoFim } = await montarGravador(fn)

  calibrar(enviarQuadro)
  enviarQuadro(120, QUADRO_ALTO) // fala — bem mais que MIN_FALA_MS (300ms) de sobra até aqui

  // Silêncio começa: passa de SILENCIO_CURTO_MS (200ms) depois do último som — pergunta.
  enviarQuadro(250, QUADRO_BAIXO)
  assert(chamadas.length === 1, `esperava 1 pergunta ao detector, veio ${chamadas.length}`)

  // Continua em silêncio, sem resposta ainda: a gravação segue de pé.
  enviarQuadro(50, QUADRO_BAIXO)
  enviarQuadro(50, QUADRO_BAIXO)
  assert(ultimoFim() === undefined, 'não deveria ter parado antes da resposta')

  // Responde "não terminou".
  pendentes[0].resolve(false)
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()

  // Mais silêncio (mesmo silêncio, sem fala nova): NÃO pergunta de novo.
  enviarQuadro(50, QUADRO_BAIXO)
  enviarQuadro(50, QUADRO_BAIXO)
  assert(chamadas.length === 1, `não deveria perguntar de novo no MESMO silêncio, veio ${chamadas.length} chamadas`)
  assert(ultimoFim() === undefined, 'continua gravando depois de "não terminou"')

  // Fala nova (reseta o silêncio) e um silêncio NOVO: pergunta de novo.
  enviarQuadro(20, QUADRO_ALTO)
  enviarQuadro(250, QUADRO_BAIXO)
  assert(chamadas.length === 2, `esperava perguntar de novo no PRÓXIMO silêncio, veio ${chamadas.length} chamadas`)
})

// ============================================================ 2) "terminou" corta
await verificar('"terminou": corta a gravação e entrega o áudio', async () => {
  const { pendentes, chamadas, fn } = detectorControlavel()
  const { enviarQuadro, ultimoFim } = await montarGravador(fn)

  calibrar(enviarQuadro)
  enviarQuadro(120, QUADRO_ALTO)
  enviarQuadro(250, QUADRO_BAIXO)
  assert(chamadas.length === 1, `esperava 1 pergunta, veio ${chamadas.length}`)
  assert(ultimoFim() === undefined, 'não deveria ter parado antes da resposta')

  pendentes[0].resolve(true)
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
  enviarQuadro(10, QUADRO_BAIXO) // mais um quadro para o efeito da resposta assentar antes de checar

  const fim = ultimoFim()
  assert(fim !== undefined, 'deveria ter parado e entregue o áudio depois de "terminou"')
  assert(fim.pcm !== null, 'o áudio entregue não deveria ser null')
})

// ============================================================ 3) teto absoluto corta mesmo sem resposta
await verificar('teto absoluto: corta mesmo com o detector nunca respondendo', async () => {
  const { chamadas, fn } = detectorControlavel() // promessas ficam presas de propósito — nunca resolve/rejeita
  const { enviarQuadro, ultimoFim } = await montarGravador(fn)

  calibrar(enviarQuadro)
  enviarQuadro(120, QUADRO_ALTO)
  enviarQuadro(250, QUADRO_BAIXO) // silêncio cruza SILENCIO_CURTO_MS (200ms) — pergunta
  assert(chamadas.length === 1, `esperava 1 pergunta, veio ${chamadas.length}`)
  assert(ultimoFim() === undefined, 'ainda não deveria ter parado')

  // Silêncio continua, SEM nenhuma resposta chegar — avança até passar do
  // teto (TETO_ESPERA_SEMANTICA_MS = 2000ms) medido do último som.
  enviarQuadro(900, QUADRO_BAIXO) // ainda dentro do teto (silêncio total ~1150ms)
  assert(ultimoFim() === undefined, 'ainda dentro do teto, não deveria ter parado')
  enviarQuadro(900, QUADRO_BAIXO) // agora além do teto (silêncio total ~2050ms > 2000ms)

  const fim = ultimoFim()
  assert(fim !== undefined, 'o teto absoluto deveria ter cortado mesmo sem resposta do detector')
  assert(fim.pcm !== null, 'o áudio entregue não deveria ser null')
})

// ============================================================ 4) falha do detector cai para energia
await verificar('falha do detector: cai para o comportamento por energia (SILENCIO_MS=450), sem perguntar de novo', async () => {
  const { pendentes, chamadas, fn } = detectorControlavel()
  const { enviarQuadro, ultimoFim } = await montarGravador(fn)

  calibrar(enviarQuadro)
  enviarQuadro(120, QUADRO_ALTO)
  enviarQuadro(250, QUADRO_BAIXO) // silêncio cruza SILENCIO_CURTO_MS (200ms) — pergunta
  assert(chamadas.length === 1, `esperava 1 pergunta, veio ${chamadas.length}`)

  pendentes[0].reject(new Error('modelo indisponível (simulado)'))
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()

  // Silêncio total até aqui (~250ms) ainda abaixo de SILENCIO_MS (450ms):
  // não deveria ter cortado, mesmo já tendo caído para energia.
  enviarQuadro(10, QUADRO_BAIXO)
  assert(ultimoFim() === undefined, 'não deveria cortar antes de SILENCIO_MS (450ms) depois do erro')

  // Mais silêncio: passa de SILENCIO_MS (450ms) com folga (~260ms → total ~520ms).
  enviarQuadro(260, QUADRO_BAIXO)

  const fim = ultimoFim()
  assert(fim !== undefined, 'deveria ter cortado por energia (SILENCIO_MS) depois da falha do detector')
  assert(fim.pcm !== null, 'o áudio entregue não deveria ser null')
  assert(chamadas.length === 1, `não deveria ter perguntado de novo ao detector depois de falhar, veio ${chamadas.length} chamadas`)
})

// ============================================================ 5) sem detector injetado: comportamento de sempre, sem tentar perguntar nada
await verificar('sem detector injetado: comportamento de sempre (só energia), nenhuma pergunta', async () => {
  const { enviarQuadro, ultimoFim } = await montarGravador(undefined)

  calibrar(enviarQuadro)
  enviarQuadro(120, QUADRO_ALTO)
  enviarQuadro(200, QUADRO_BAIXO) // silêncio ainda abaixo de SILENCIO_MS (450ms)
  assert(ultimoFim() === undefined, 'não deveria cortar antes de SILENCIO_MS sem detector')
  enviarQuadro(300, QUADRO_BAIXO) // agora além de SILENCIO_MS (silêncio total ~500ms > 450ms)

  const fim = ultimoFim()
  assert(fim !== undefined, 'deveria cortar por energia quando nenhum detector foi injetado')
})

rmSync(DIST_TESTE, { recursive: true, force: true })

if (falhou > 0) {
  console.log(`\nFALHOU: ${falhou} caso(s)`)
  process.exit(1)
}
console.log(
  '\nOK: fim de turno híbrido — "não terminou" continua e pergunta de novo no próximo silêncio, "terminou" corta, teto absoluto corta mesmo sem resposta, falha do detector cai para energia, e sem detector é o comportamento de sempre'
)
