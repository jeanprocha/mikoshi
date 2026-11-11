#!/usr/bin/env node
/**
 * TESTE SECO do corte de verdade (G.10.1 + G.10.3, docs/G10-CONVERSA.md
 * §10.1/§10.3) — `src/main/index.ts`, função `cortar()`, mais as duas
 * peças que ela orquestra: `Reprodutor` (renderer, `src/renderer/src/audio/
 * reprodutor.ts`) e `FalaOuvida` (main, `src/main/falaOuvida.ts`).
 *
 * O DEFEITO REAL (achado do G.10 §3a): o barge-in por nome mandava
 * 'voz-silenciar' e NÃO chamava `agent.interrupt()` — o turno do modelo
 * seguia rodando por trás, o divisor seguia fechando sentenças, e a
 * Mikoshi voltava a falar sozinha alguns segundos depois de ter sido
 * cortada, porque `silenciar()` esvaziava a fila mas não deixava marca
 * nenhuma contra áudio que ainda estivesse a caminho.
 *
 * `cortar()` (index.ts) não é importável direto aqui: o arquivo inteiro
 * importa `electron` no topo e executa código de módulo (`app.getPath`) só
 * dentro de um processo Electron de verdade — o MESMO motivo pelo qual
 * `testar-fila-fala.mjs` reimplementa o `catch` de `falar()` em vez de
 * importar `index.ts`. Este teste faz o mesmo: reproduz a MESMA sequência
 * de `cortar()` (interromper → descartar o fragmento pendente → ler o que
 * foi ouvido → silenciar o reprodutor por turno) com um agente FALSO, o
 * `DivisorDeSentencas` e o `FalaOuvida` REAIS, e o `Reprodutor` REAL com um
 * `AudioContext` falso (Node não tem Web Audio) — provando que a RECEITA
 * funciona, não que uma cópia dela existe. Se `cortar()` um dia parar de
 * seguir esta mesma ordem, é o comentário dela (e este arquivo) que precisa
 * mudar junto.
 *
 * O que prova, em ordem:
 *  (a) o corte chama `agent.interrupt()`.
 *  (b) o fragmento pendente do divisor É DESCARTADO — nunca falado — e o
 *      buffer sai limpo para a frase seguinte.
 *  (c) `FalaOuvida` relata certo quantas sentenças foram geradas, quantas
 *      foram OUVIDAS até o fim (nunca a que foi cortada no meio — a Web
 *      Audio API dispara `onended` tanto no fim natural quanto no `.stop()`
 *      forçado, e só o primeiro conta) e qual foi a última.
 *  (d) áudio do turno CORTADO chega depois e é recusado pelo Reprodutor.
 *  (e) áudio de um turno NOVO (id diferente) continua sendo aceito — o
 *      caso legítimo (ela falando de novo no turno seguinte) não quebra.
 *
 * Rode com `npm run test:barge-in`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

/** Mesma técnica de `testar-fila-fala.mjs`/`testar-voz-parcial.mjs`: bundle dentro do repo, para o Node achar `node_modules`. */
function bundlar(entrada) {
  const dir = mkdtempSync(join(DIST_TESTE, 'barge-in-'))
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

// --- Web Audio falso: Node não tem AudioContext. Cada `AudioBufferSourceNode`
// falso vira controlável pelo teste (fica em `fontesCriadas`) — `start()` não
// faz nada sozinho (sem GPU/áudio de verdade, ninguém "termina" por conta
// própria); o teste decide QUANDO uma sentença "termina": chamando
// `onended()` direto simula o fim NATURAL (o que deve contar como ouvida);
// chamando `silenciar()` do Reprodutor (que chama `.stop()`) simula o CORTE
// (o que não deve contar) — é exatamente a distinção que `paradaForcada` faz
// dentro de reprodutor.ts.
const fontesCriadas = []
class FakeAnalyser {
  fftSize = 256
  frequencyBinCount = 32
  connect() {}
  getByteFrequencyData() {}
}
class FakeBufferSource {
  constructor() {
    this.onended = null
  }
  connect() {}
  start() {
    /* nada: o teste decide quando termina */
  }
  stop() {
    if (this.onended) {
      const cb = this.onended
      this.onended = null
      cb()
    }
  }
}
class FakeAudioContext {
  constructor() {
    this.state = 'running'
    this.destination = {}
  }
  async resume() {}
  createAnalyser() {
    return new FakeAnalyser()
  }
  createBufferSource() {
    const fonte = new FakeBufferSource()
    fontesCriadas.push(fonte)
    return fonte
  }
  async decodeAudioData(buf) {
    return { _fake: true, bytes: buf.byteLength }
  }
}
globalThis.AudioContext = FakeAudioContext

const { Reprodutor } = await import(pathToFileURL(bundlar('src/renderer/src/audio/reprodutor.ts')).href)
const { DivisorDeSentencas } = await import(pathToFileURL(bundlar('src/main/sentencas.ts')).href)
const { FalaOuvida } = await import(pathToFileURL(bundlar('src/main/falaOuvida.ts')).href)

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
function tick(ms = 0) {
  return new Promise((r) => setTimeout(r, ms))
}
function audioFalso() {
  return new ArrayBuffer(4)
}

/**
 * A MESMA sequência de `cortar()` em `src/main/index.ts` (ver o comentário
 * dela): interrompe o modelo, descarta o fragmento pendente do divisor SEM
 * falar, lê o que foi efetivamente ouvido, e só então silencia o reprodutor
 * — passando o `turnoId` para ligar a recusa por turno (10.1).
 */
function cortar({ agent, divisor, falaOuvida, reprodutor, turnoId }) {
  void agent.interrupt()
  const descartado = divisor.finalizar() // o retorno NUNCA é passado para falar()
  const resultado = falaOuvida.cortar(turnoId)
  reprodutor.silenciar(turnoId)
  return { descartado, resultado }
}

await verificar('(a) o corte chama agent.interrupt()', async () => {
  const agent = { interrompeu: false, async interrupt() { this.interrompeu = true } }
  const divisor = new DivisorDeSentencas()
  const falaOuvida = new FalaOuvida()
  const reprodutor = new Reprodutor(() => {})
  cortar({ agent, divisor, falaOuvida, reprodutor, turnoId: 'X' })
  assert(agent.interrompeu, 'agent.interrupt() não foi chamado pelo corte')
})

await verificar('(b) o fragmento pendente é descartado, nunca falado', async () => {
  const agent = { async interrupt() {} }
  const divisor = new DivisorDeSentencas()
  const falaOuvida = new FalaOuvida()
  const ouvidas = []
  const reprodutor = new Reprodutor(
    () => {},
    (turnoId, sentenca) => ouvidas.push({ turnoId, sentenca })
  )
  // Fragmento SEM pontuação final: `adicionar` não fecha sentença nenhuma —
  // fica pendente no buffer, exatamente como o começo de uma resposta ainda
  // sendo gerada quando o Jean corta no meio.
  const fechadas = divisor.adicionar('isso ainda nao fech')
  assert(fechadas.length === 0, 'o fragmento sem pontuação não deveria fechar sentença nenhuma ainda')

  const { descartado } = cortar({ agent, divisor, falaOuvida, reprodutor, turnoId: 'X' })
  assert(descartado !== null, 'esperava que finalizar() devolvesse o fragmento pendente (para PROVAR que existia)')
  // A prova de que ele foi DESCARTADO, não falado: nada foi enfileirado, e o
  // buffer do divisor saiu limpo — uma frase nova depois do corte não vem
  // colada no fragmento antigo.
  assert(ouvidas.length === 0, 'nenhuma sentença deveria ter sido reportada como ouvida — nada foi falado ainda')
  const proxima = divisor.adicionar('Frase nova depois do corte.')
  assert(
    JSON.stringify(proxima) === JSON.stringify(['Frase nova depois do corte.']),
    `o buffer do divisor não saiu limpo depois do corte: ${JSON.stringify(proxima)}`
  )
})

await verificar('(c)(d)(e) FalaOuvida relata certo, turno cortado é recusado, turno novo é aceito', async () => {
  const agent = { interrompeu: false, async interrupt() { this.interrompeu = true } }
  const divisor = new DivisorDeSentencas()
  const falaOuvida = new FalaOuvida()
  const ouvidas = []
  const reprodutor = new Reprodutor(
    () => {},
    // O MESMO par de passos que o canal 'voz:sentenca-tocada' faz em
    // index.ts: registra localmente (para o teste conferir) e alimenta o
    // FalaOuvida (para `cortar()` ler depois).
    (turnoId, sentenca) => {
      ouvidas.push({ turnoId, sentenca })
      falaOuvida.ouviu(turnoId, sentenca)
    }
  )

  // Turno 'A': três sentenças GERADAS (mandadas para falar()) — a mesma
  // contabilidade que `falarSentenca` faz em index.ts.
  falaOuvida.gerou('A')
  falaOuvida.gerou('A')
  falaOuvida.gerou('A')

  reprodutor.enfileirar(audioFalso(), 'A', 'frase 1')
  await tick() // deixa o pipeline assíncrono (decodeAudioData) chegar a fonte.start()
  assert(fontesCriadas.length === 1, 'a primeira sentença devia ter começado a "tocar"')
  fontesCriadas[0].onended() // termina POR CONTA PRÓPRIA — conta como ouvida

  reprodutor.enfileirar(audioFalso(), 'A', 'frase 2')
  await tick()
  assert(fontesCriadas.length === 2, 'a segunda sentença devia ter começado a "tocar" depois da primeira')

  // O corte chega NO MEIO da segunda sentença — ela nunca termina por conta
  // própria (é `.stop()`, dentro de `silenciar()`, que dispara o onended dela).
  const { resultado } = cortar({ agent, divisor, falaOuvida, reprodutor, turnoId: 'A' })

  assert(agent.interrompeu, 'agent.interrupt() não foi chamado')
  assert(resultado.geradas === 3, `esperava 3 geradas, veio ${resultado.geradas}`)
  assert(resultado.ouvidas === 1, `esperava 1 ouvida (só a primeira terminou sozinha), veio ${resultado.ouvidas}`)
  assert(
    resultado.ultimaOuvida === 'frase 1',
    `a última ouvida deveria ser "frase 1" (a única que tocou até o fim), veio "${resultado.ultimaOuvida}"`
  )
  assert(
    ouvidas.length === 1 && ouvidas[0].sentenca === 'frase 1',
    `só "frase 1" deveria ter sido reportada como ouvida pelo Reprodutor: ${JSON.stringify(ouvidas)}`
  )

  // (d) turno CORTADO: áudio que chega DEPOIS do corte, com o MESMO turnoId,
  // é recusado — mesmo que a viagem main→sidecar→renderer tenha feito ele
  // chegar atrasado.
  reprodutor.enfileirar(audioFalso(), 'A', 'frase pos-corte')
  await tick()
  assert(!reprodutor.falando, 'áudio do turno cortado não deveria ter começado a tocar')
  assert(
    ouvidas.length === 1,
    'áudio do turno cortado não deveria nunca terminar de tocar (não devia nem ter entrado na fila)'
  )

  // (e) turno NOVO (id diferente, como `novoTurnoDeVoz()` sempre gera):
  // continua sendo aceito — o caso legítimo (ela falando de novo, o "Oi?"
  // do wake word) não pode quebrar por causa do corte anterior.
  reprodutor.enfileirar(audioFalso(), 'B', 'frase turno novo')
  await tick()
  assert(fontesCriadas.length === 3, 'o áudio do turno novo deveria ter começado a "tocar"')
  fontesCriadas[2].onended()
  assert(
    ouvidas.some((o) => o.turnoId === 'B' && o.sentenca === 'frase turno novo'),
    'o áudio do turno novo deveria ter sido reportado como ouvido'
  )
})

await verificar('FalaOuvida: corte sem nada gerado ainda devolve zeros e null (sem quebrar)', async () => {
  const falaOuvida = new FalaOuvida()
  const resultado = falaOuvida.cortar('turno-nunca-visto')
  assert(resultado.geradas === 0 && resultado.ouvidas === 0 && resultado.ultimaOuvida === null, 'estado inicial errado')
})

await verificar('FalaOuvida: esquecer() limpa a contabilidade de um turno que terminou sem corte', async () => {
  const falaOuvida = new FalaOuvida()
  falaOuvida.gerou('T')
  falaOuvida.ouviu('T', 'oi')
  falaOuvida.esquecer('T')
  const resultado = falaOuvida.cortar('T') // se não tivesse esquecido, viria geradas:1
  assert(resultado.geradas === 0 && resultado.ouvidas === 0, 'esquecer() não limpou a contabilidade do turno')
})

rmSync(DIST_TESTE, { recursive: true, force: true })

if (falhou > 0) {
  console.log(`\nFALHOU: ${falhou} caso(s)`)
  process.exit(1)
}
console.log('\nOK: corte interrompe de verdade, fragmento pendente não fala, turno cortado recusa áudio, turno novo aceita')
