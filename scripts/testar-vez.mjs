#!/usr/bin/env node
/**
 * TESTE SECO da "vez" do reprodutor (2026-09-10) — `esperarVez` em
 * `src/renderer/src/audio/reprodutor.ts`.
 *
 * O caso que motivou: log de 2026-09-10, 22:41:12 a 22:41:17. O Jean disse
 * uma frase, respirou e emendou outra; a resposta à primeira ("Fica
 * anotado.") começou a tocar com ele no meio da segunda.
 *
 * O que prova, em ordem:
 *  1. Com o Jean falando, a resposta NÃO começa: nada toca e `falando` fica
 *     falso (o main não pode achar que ela está falando e tratar a frase dele
 *     como interrupção).
 *  2. Ele termina: a resposta começa na hora.
 *  3. Cortada durante a espera, a resposta nunca toca; a seguinte toca
 *     normalmente e com um consumidor só (nada de duas vozes).
 *  4. Entre sentenças da mesma resposta não há espera — ali o que o
 *     microfone ouve é o eco dela.
 *  5. Sem `esperarVez`, o comportamento é o de sempre.
 *  6. O teto: fala que nunca termina (vídeo, outra pessoa) não a cala para
 *     sempre.
 *
 * Rode com `npm run test:vez`. O caso 6 espera o teto de verdade (~6 s).
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'vez-'))

// --- Web Audio falso (o mesmo de testar-barge-in.mjs): Node não tem AudioContext. ---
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
    this.iniciada = false
  }
  connect() {}
  start() {
    this.iniciada = true
  }
  stop() {
    this.terminar()
  }
  /** Fim natural da sentença. */
  terminar() {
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

const outfile = join(dir, 'reprodutor.mjs')
buildSync({ entryPoints: ['src/renderer/src/audio/reprodutor.ts'], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error' })
const { Reprodutor } = await import(pathToFileURL(outfile).href)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}
const esperar = (ms) => new Promise((r) => setTimeout(r, ms))
const audio = () => new ArrayBuffer(4)

function montar(comVez = true) {
  fontesCriadas.length = 0
  const estado = { jeanFalando: false, avisos: [] }
  const reprodutor = new Reprodutor(
    (f) => estado.avisos.push(f),
    undefined,
    comVez ? () => estado.jeanFalando : undefined
  )
  return { reprodutor, estado }
}

console.log('\n1 e 2. Espera o Jean terminar a frase, e começa na hora quando ele termina')
{
  const { reprodutor, estado } = montar()
  estado.jeanFalando = true
  reprodutor.enfileirar(audio(), 't1', 'Fica anotado.')
  await esperar(300)
  ok(fontesCriadas.length === 0, 'nada tocou com ele falando')
  ok(reprodutor.falando === false, '`falando` continua falso durante a espera')
  ok(!estado.avisos.includes(true), 'nenhum aviso de "começou a falar"')
  estado.jeanFalando = false
  await esperar(150)
  ok(fontesCriadas.length === 1 && fontesCriadas[0].iniciada, 'ele terminou: a sentença começou')
  ok(reprodutor.falando === true && estado.avisos.at(-1) === true, 'agora sim, falando')
  fontesCriadas[0].terminar()
  await esperar(20)
}

console.log('\n3. Cortada durante a espera, nunca toca; a seguinte toca com um consumidor só')
{
  const { reprodutor, estado } = montar()
  estado.jeanFalando = true
  reprodutor.enfileirar(audio(), 't1', 'resposta para meia frase')
  await esperar(150)
  reprodutor.silenciar('t1')
  estado.jeanFalando = false
  await esperar(150)
  ok(fontesCriadas.length === 0, 'a resposta cortada não tocou')
  ok(reprodutor.falando === false, 'nada falando')
  reprodutor.enfileirar(audio(), 't2', 'resposta à frase inteira')
  await esperar(150)
  ok(fontesCriadas.length === 1, 'a resposta nova tocou, uma fonte só')
  fontesCriadas[0]?.terminar()
  await esperar(150)
  ok(fontesCriadas.length === 1, 'nenhum consumidor velho acordou e tocou de novo')
}

console.log('\n4. Entre sentenças da mesma resposta, não espera')
{
  const { reprodutor, estado } = montar()
  reprodutor.enfileirar(audio(), 't1', 'Primeira.')
  reprodutor.enfileirar(audio(), 't1', 'Segunda.')
  await esperar(100)
  ok(fontesCriadas.length === 1, 'a primeira começou')
  estado.jeanFalando = true // o eco dela abriu uma captura
  fontesCriadas[0].terminar()
  await esperar(100)
  ok(fontesCriadas.length === 2 && fontesCriadas[1].iniciada, 'a segunda seguiu sem esperar')
  fontesCriadas[1].terminar()
  await esperar(20)
}

console.log('\n5. Sem `esperarVez`, o de sempre')
{
  const { reprodutor } = montar(false)
  reprodutor.enfileirar(audio(), 't1', 'Oi.')
  await esperar(50)
  ok(fontesCriadas.length === 1 && reprodutor.falando, 'tocou na hora')
  fontesCriadas[0].terminar()
  await esperar(20)
}

console.log('\n6. O teto: fala que nunca termina não a cala para sempre (~6 s)')
{
  const { reprodutor, estado } = montar()
  estado.jeanFalando = true
  reprodutor.enfileirar(audio(), 't1', 'Fica anotado.')
  await esperar(5500)
  ok(fontesCriadas.length === 0, 'aos 5,5 s ainda esperando')
  await esperar(1000)
  ok(fontesCriadas.length === 1, 'passado o teto, falou')
  fontesCriadas[0]?.terminar()
  await esperar(20)
}

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
