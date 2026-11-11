#!/usr/bin/env node
/**
 * TESTE SECO do backchannel (G.10.10, docs/G10-CONVERSA.md §10.10) — um
 * "mm-hmm" curto enquanto o Jean ainda fala uma frase longa.
 *
 * A feature tem DUAS camadas, testadas separadamente aqui porque vivem em
 * arquivos diferentes:
 *
 *  (A) O GATILHO — `src/renderer/src/audio/gravador.ts`,
 *      `considerarBackchannel()` — decide QUANDO pedir: tempo de fala,
 *      "ainda não terminou" do Smart Turn v2, teto por fala, intervalo entre
 *      falas. Código de RENDERER (`AudioContext`/`AudioWorkletNode`) — mesmo
 *      shim mínimo de `testar-fim-de-turno.mjs` (o gravador REAL recebendo
 *      quadros de áudio sintéticos, com um relógio falso controlado à mão).
 *
 *  (B) A DECISÃO — `src/main/backchannel.ts`, `decidirBackchannel()` — pura,
 *      sem Electron, decide SE de verdade fala: mudo, discreto, sidecar
 *      pronto, e qual frase (via `sortearFrase`/`secaoDaPersona`,
 *      REUSADAS de `persona.ts`, nunca reimplementadas).
 *
 * "Nunca enquanto ela já fala" é a TERCEIRA trava, em `useMikoshiRuntime.ts`
 * (`reprodutorRef.current?.falando`) — não testada aqui porque é só uma
 * linha (`if (falando) return`) num hook React sem lógica própria para
 * quebrar; as duas camadas com lógica de verdade são (A) e (B), acima.
 *
 * Rode com `npm run test:backchannel`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

function bundlar(entrada) {
  const dir = mkdtempSync(join(DIST_TESTE, 'backchannel-'))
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

// --- Shim mínimo de browser (idêntico a testar-fim-de-turno.mjs) ---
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
const { decidirBackchannel, frasesDeBackchannel } = await import(
  pathToFileURL(bundlar('src/main/backchannel.ts')).href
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

const MS_POR_QUADRO = (128 / 16000) * 1000 // 8ms — ver o comentário em testar-fim-de-turno.mjs
function quadro(amplitude) {
  const q = new Float32Array(128)
  for (let i = 0; i < q.length; i++) q[i] = amplitude * (i % 2 === 0 ? 1 : -1)
  return q
}
const QUADRO_ALTO = quadro(0.3)
const QUADRO_BAIXO = quadro(0.0001)

/** Detector controlável: cada chamada empilha uma promessa que o teste resolve/rejeita à mão (mesmo padrão de testar-fim-de-turno.mjs). */
function detectorControlavel() {
  const pendentes = []
  const fn = () => new Promise((resolve, reject) => pendentes.push({ resolve, reject }))
  return { fn, pendentes }
}

async function montarGravador(detectorFn, onBackchannel) {
  relogio = 0
  ultimoNoFalso = null
  const g = new Gravador(
    () => {}, // onNivel
    () => {}, // onFim
    () => {}, // onFala
    undefined, // onParcial
    detectorFn,
    onBackchannel
  )
  await g.iniciar()
  const no = ultimoNoFalso
  assert(no?.port?.onmessage, 'AudioWorkletNode falso não capturou o onmessage')
  const enviarQuadro = (deltaMs, q) => {
    const n = Math.max(1, Math.round(deltaMs / MS_POR_QUADRO))
    for (let i = 0; i < n; i++) {
      relogio += MS_POR_QUADRO
      no.port.onmessage({ data: q })
    }
  }
  return { g, enviarQuadro }
}

function calibrar(enviarQuadro) {
  enviarQuadro(320, QUADRO_BAIXO) // CALIBRAGEM_MS=250, com folga
}

/**
 * Leva a gravação a um estado de "falando bastante, silêncio curto,
 * pergunta o detector, detector diz NÃO TERMINOU" — o gatilho exato do
 * backchannel. `msDeFalaAntes` é quanto FALAR antes do silêncio que
 * pergunta (para cruzar ou não BACKCHANNEL_MIN_FALA_MS, a critério do
 * teste).
 */
async function chegarNoNaoTerminou({ enviarQuadro, pendentes }, msDeFalaAntes) {
  enviarQuadro(msDeFalaAntes, QUADRO_ALTO)
  enviarQuadro(250, QUADRO_BAIXO) // cruza SILENCIO_CURTO_MS (200ms) — pergunta ao detector
  const indice = pendentes.length - 1
  pendentes[indice].resolve(false) // "não terminou"
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

// ============================================================ (A1) gatilho de tempo: fala curta não pede, fala longa pede
await verificar('(A1) gatilho de tempo: fala mais curta que BACKCHANNEL_MIN_FALA_MS não pede; mais longa pede', async () => {
  const { pendentes, fn } = detectorControlavel()
  const pedidos = []
  const { enviarQuadro } = await montarGravador(fn, () => pedidos.push(relogio))

  calibrar(enviarQuadro)
  // 1500ms de fala — bem abaixo de BACKCHANNEL_MIN_FALA_MS (4000ms, ver gravador.ts).
  await chegarNoNaoTerminou({ enviarQuadro, pendentes }, 1500)
  assert(pedidos.length === 0, `fala curta não deveria ter pedido backchannel, pediu ${pedidos.length}`)

  // Mais fala, cruzando o mínimo (total de fala > 4000ms desde o início da gravação).
  enviarQuadro(20, QUADRO_ALTO) // reacende houveFala/reseta o silêncio já perguntado
  await chegarNoNaoTerminou({ enviarQuadro, pendentes }, 3200) // total de fala desde o início passa de 4000ms
  assert(pedidos.length === 1, `fala longa deveria ter pedido backchannel uma vez, pediu ${pedidos.length}`)
})

// ============================================================ (A2) teto por fala: no máximo um, mesmo com vários "não terminou"
await verificar('(A2) teto por fala: no máximo UM backchannel, mesmo com vários "não terminou" seguidos na MESMA fala', async () => {
  const { pendentes, fn } = detectorControlavel()
  const pedidos = []
  const { enviarQuadro } = await montarGravador(fn, () => pedidos.push(relogio))

  calibrar(enviarQuadro)
  await chegarNoNaoTerminou({ enviarQuadro, pendentes }, 4200) // já cruza o mínimo — primeiro backchannel
  assert(pedidos.length === 1, `esperava 1 pedido, veio ${pedidos.length}`)

  // Ele continua falando, mais silêncios "não terminou" na MESMA fala — não
  // deveria pedir de novo, mesmo bem depois do intervalo mínimo entre falas
  // (aqui é a MESMA fala, o teto é OUTRO: um por fala).
  enviarQuadro(20, QUADRO_ALTO)
  await chegarNoNaoTerminou({ enviarQuadro, pendentes }, 5000)
  enviarQuadro(20, QUADRO_ALTO)
  await chegarNoNaoTerminou({ enviarQuadro, pendentes }, 5000)
  assert(pedidos.length === 1, `teto por fala violado: esperava continuar em 1, veio ${pedidos.length}`)
})

// ============================================================ (A3) intervalo mínimo entre falas seguidas
await verificar('(A3) intervalo mínimo entre backchannels de FALAS DIFERENTES: cedo demais não pede; depois do intervalo pede', async () => {
  const { pendentes, fn } = detectorControlavel()
  const pedidos = []
  const { g, enviarQuadro } = await montarGravador(fn, () => pedidos.push(relogio))

  calibrar(enviarQuadro)
  await chegarNoNaoTerminou({ enviarQuadro, pendentes }, 4200)
  assert(pedidos.length === 1, `primeira fala deveria ter pedido, veio ${pedidos.length}`)

  // Encerra esta fala e começa uma fala NOVA logo em seguida (bem antes de
  // BACKCHANNEL_INTERVALO_MIN_MS=20000 desde o primeiro pedido).
  g.parar()
  await g.iniciar()
  calibrar(enviarQuadro)
  await chegarNoNaoTerminou({ enviarQuadro, pendentes }, 4200)
  assert(pedidos.length === 1, `fala nova cedo demais não deveria ter pedido de novo, veio ${pedidos.length} pedidos`)

  // Uma TERCEIRA fala, agora depois do intervalo mínimo (relógio já avançou
  // o bastante desde o ÚLTIMO pedido, não desde o início do teste). Avança o
  // relógio ENQUANTO NÃO está gravando — se fosse dentro de uma gravação em
  // andamento, 20,5s de silêncio puro antes de qualquer fala cruzaria
  // DESISTIR_SEM_FALA_MS (2500ms) e a gravação se cancelaria sozinha antes
  // de qualquer áudio "alto" chegar.
  g.parar()
  relogio += 20_500
  await g.iniciar()
  calibrar(enviarQuadro)
  await chegarNoNaoTerminou({ enviarQuadro, pendentes }, 4200)
  assert(pedidos.length === 2, `fala depois do intervalo mínimo deveria ter pedido de novo, veio ${pedidos.length} pedidos`)
})

// ============================================================ (A4) sem onBackchannel injetado: nunca quebra, nunca pede
await verificar('(A4) sem onBackchannel injetado: nunca pede nada, e o resto do gravador continua funcionando', async () => {
  const { pendentes, fn } = detectorControlavel()
  const { enviarQuadro } = await montarGravador(fn, undefined)
  calibrar(enviarQuadro)
  await chegarNoNaoTerminou({ enviarQuadro, pendentes }, 5000)
  // Não quebrou (chegou até aqui) — é a prova. Sem callback, não há o que checar além disso.
})

// ============================================================ (B1) decidirBackchannel: mudo, discreto e sidecar indisponível calam
await verificar('(B1) decidirBackchannel: mudo, discreto ou voz não pronta calam — não escolhe frase nenhuma', () => {
  const persona = '## Backchannel\n\n- Hum.\n- Certo.\n- Aham.\n'
  const base = { ligado: true, mudo: false, vozPronta: true, discreto: false, persona, ultimaFrase: null }

  const comMudo = decidirBackchannel({ ...base, mudo: true })
  assert(comMudo.falar === false, `mudo deveria calar: ${JSON.stringify(comMudo)}`)

  const comDiscreto = decidirBackchannel({ ...base, discreto: true })
  assert(comDiscreto.falar === false, `discreto deveria calar: ${JSON.stringify(comDiscreto)}`)

  const semVoz = decidirBackchannel({ ...base, vozPronta: false })
  assert(semVoz.falar === false, `sem sidecar pronto deveria calar: ${JSON.stringify(semVoz)}`)

  const desligado = decidirBackchannel({ ...base, ligado: false })
  assert(desligado.falar === false, `MIKOSHI_BACKCHANNEL=0 (ligado:false) deveria calar: ${JSON.stringify(desligado)}`)

  const normal = decidirBackchannel(base)
  assert(normal.falar === true && typeof normal.frase === 'string' && normal.frase.length > 0, `sem nenhuma trava deveria escolher uma frase: ${JSON.stringify(normal)}`)
})

// ============================================================ (B2) sem a seção na persona (arquivo vivo do Jean ainda não tem): sai calada, sem quebrar
await verificar('(B2) persona sem a seção "## Backchannel" (arquivo vivo ainda não atualizado): sai calada, sem quebrar', () => {
  const personaAntiga = '## Reconhecimento imediato\n\n- Deixa eu ver.\n\n## Iniciativa\n\nPode.\n'
  assert(frasesDeBackchannel(personaAntiga).length === 0, 'sem a seção, frasesDeBackchannel deveria devolver []')

  const decisao = decidirBackchannel({
    ligado: true,
    mudo: false,
    vozPronta: true,
    discreto: false,
    persona: personaAntiga,
    ultimaFrase: null
  })
  assert(decisao.falar === false, `sem frase nenhuma disponível, decidirBackchannel deveria calar: ${JSON.stringify(decisao)}`)
})

// ============================================================ (B3) nunca repete a mesma frase duas vezes seguidas
await verificar('(B3) nunca sorteia a mesma frase duas vezes seguidas (mesma regra de frasesDeReconhecimento)', () => {
  const persona = '## Backchannel\n\n- Hum.\n- Certo.\n'
  let ultima = null
  for (let i = 0; i < 20; i++) {
    const decisao = decidirBackchannel({
      ligado: true,
      mudo: false,
      vozPronta: true,
      discreto: false,
      persona,
      ultimaFrase: ultima
    })
    assert(decisao.falar === true, 'deveria ter escolhido uma frase')
    assert(decisao.frase !== ultima, `sorteou a mesma frase duas vezes seguidas: "${decisao.frase}"`)
    ultima = decisao.frase
  }
})

rmSync(DIST_TESTE, { recursive: true, force: true })

if (falhou > 0) {
  console.log(`\nFALHOU: ${falhou} caso(s)`)
  process.exit(1)
}
console.log(
  '\nOK: backchannel — gatilho de tempo, teto por fala, intervalo entre falas, sem callback não quebra, mudo/discreto/sem-sidecar calam, sem a seção nova sai calada, nunca repete frase'
)
