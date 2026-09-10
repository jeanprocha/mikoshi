#!/usr/bin/env node
/**
 * TESTE SECO da especulação de turno (G.10.9, docs/G10-CONVERSA.md §10.9) —
 * `src/main/especulacao.ts`, a classe `EspeculacaoDeTurno` que decide QUANDO
 * disparar um turno adiantado a partir do texto parcial de uma fala
 * explícita, e QUANDO cancelar.
 *
 * `EspeculacaoDeTurno` não tem dependência de Electron (mesma separação de
 * `falaOuvida.ts`/`escuta.ts`), então dá para bundlar com esbuild e testar o
 * código de verdade sem subir o app. Para provar "cancelado nunca vira
 * fala" de ponta a ponta, este teste reusa a MESMA técnica de
 * `testar-barge-in.mjs`: o `Reprodutor` REAL (com um `AudioContext` falso,
 * Node não tem Web Audio) e uma reimplementação da sequência exata de
 * `cortar()` em `src/main/index.ts` — aquele arquivo importa `electron` e só
 * roda dentro de um processo Electron de verdade, então não é importável
 * aqui. Se `cortar()` um dia parar de seguir esta sequência (interromper →
 * silenciar o reprodutor por turno), é o comentário dela E este teste que
 * precisam mudar juntos.
 *
 * O que prova, em ordem:
 *  1. Texto estável (dois pedaços parciais seguidos, mesmo texto, tamanho
 *     suficiente) dispara — e um TERCEIRO pedaço igual não dispara de novo.
 *  2. Texto que muda depois de disparar cancela — com o tempo até cancelar
 *     calculado certo.
 *  3. Frase curta demais (abaixo do mínimo de caracteres) nunca dispara,
 *     mesmo estabilizando.
 *  4. Uma especulação cancelada nunca termina de falar — o `Reprodutor`
 *     recusa áudio do turno cortado que chegue depois, ponta a ponta.
 *  5. O texto final IGUAL ao especulado é "aproveitado" (não dispara de
 *     novo, não cancela); o texto final DIFERENTE cancela.
 *  6. Fala nova (id diferente) nunca herda uma especulação/estabilização de
 *     uma fala anterior que não tenha sido resolvida (pânico no meio).
 *  7. O formato do log de desperdício (tamanho especulado, tamanho ao
 *     cancelar, tempo até cancelar, custo real do turno interrompido) sai
 *     com os campos certos — mesma forma de `medirDesperdicioEspeculacao`
 *     em index.ts.
 *
 * Rode com `npm run test:especulacao`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const DIST_TESTE = join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

/** Mesma técnica de testar-escuta.mjs/testar-barge-in.mjs: bundle dentro do repo, para o Node achar `node_modules`. */
function bundlar(entrada) {
  const dir = mkdtempSync(join(DIST_TESTE, 'especulacao-'))
  const outfile = join(dir, 'bundle.mjs')
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', outfile })
  return outfile
}

// --- Web Audio falso (idêntico a testar-barge-in.mjs): Node não tem AudioContext. ---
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
  start() {}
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

const { EspeculacaoDeTurno } = await import(pathToFileURL(bundlar('src/main/especulacao.ts')).href)
const { normalizar } = await import(pathToFileURL(bundlar('src/main/chamado.ts')).href)
const { Reprodutor } = await import(pathToFileURL(bundlar('src/renderer/src/audio/reprodutor.ts')).href)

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

/** Relógio falso controlável — o mesmo padrão de testar-fim-de-turno.mjs, só que em ms "de verdade" (Date.now-like), não performance.now. */
function relogioControlavel(inicio = 0) {
  let agora = inicio
  return { agora: () => agora, avancar: (ms) => (agora += ms) }
}

function novaEspeculacao(opts = {}) {
  const relogio = opts.relogio ?? relogioControlavel()
  const especulacao = new EspeculacaoDeTurno({ normalizar, agora: relogio.agora, ...opts })
  return { especulacao, relogio }
}

/**
 * A MESMA sequência de `cortar()` em `src/main/index.ts` (ver o comentário
 * dela): interrompe o modelo e só então silencia o reprodutor por turno —
 * o suficiente para provar "cancelado nunca vira fala" (o resto da sequência
 * de cortar(), divisor/falaOuvida, já é coberto por testar-barge-in.mjs).
 */
function cortar({ agent, reprodutor, turnoId }) {
  void agent.interrupt()
  reprodutor.silenciar(turnoId)
}

// ============================================================ 1) texto estável dispara, e não dispara de novo
await verificar('(1) texto estável (dois pedaços seguidos) dispara; um terceiro pedaço igual não dispara de novo', () => {
  const { especulacao } = novaEspeculacao()
  const texto = 'abre o navegador e pesquisa gatos' // 34 caracteres, acima do mínimo

  const r1 = especulacao.avaliarParcial('fala-1', texto)
  assert(r1.tipo === 'nada', `primeiro pedaço não deveria disparar sozinho: ${JSON.stringify(r1)}`)

  const r2 = especulacao.avaliarParcial('fala-1', texto)
  assert(r2.tipo === 'disparar' && r2.texto === texto, `segundo pedaço IGUAL deveria disparar: ${JSON.stringify(r2)}`)

  const r3 = especulacao.avaliarParcial('fala-1', texto)
  assert(r3.tipo === 'nada', `já especulou — um terceiro pedaço igual não deveria disparar de novo: ${JSON.stringify(r3)}`)
})

// ============================================================ 2) texto que muda cancela
await verificar('(2) texto que muda DEPOIS de disparar cancela, com o tempo até cancelar calculado certo', () => {
  const relogio = relogioControlavel(1000)
  const { especulacao } = novaEspeculacao({ relogio })
  const textoEspeculado = 'abre o navegador e pesquisa gatos'

  especulacao.avaliarParcial('fala-2', textoEspeculado)
  const disparo = especulacao.avaliarParcial('fala-2', textoEspeculado)
  assert(disparo.tipo === 'disparar', `esperava disparar, veio ${JSON.stringify(disparo)}`)

  relogio.avancar(350) // ele continuou falando — mais um pedaço chegou 350ms depois
  const cancelamento = especulacao.avaliarParcial('fala-2', 'abre o navegador e pesquisa gatos pretos')
  assert(
    cancelamento.tipo === 'cancelar' && cancelamento.textoAnterior === textoEspeculado,
    `esperava cancelar contra o texto anterior: ${JSON.stringify(cancelamento)}`
  )
  assert(
    cancelamento.tempoAteCancelarMs === 350,
    `tempoAteCancelarMs deveria ser 350, veio ${cancelamento.tempoAteCancelarMs}`
  )
})

// ============================================================ 3) frase curta não especula
await verificar('(3) frase curta (abaixo do mínimo de caracteres) nunca dispara, mesmo estabilizando', () => {
  const { especulacao } = novaEspeculacao()
  const curto = 'e ai' // 4 caracteres, bem abaixo do mínimo (12)

  especulacao.avaliarParcial('fala-3', curto)
  const r2 = especulacao.avaliarParcial('fala-3', curto)
  assert(r2.tipo === 'nada', `texto curto estabilizado não deveria disparar: ${JSON.stringify(r2)}`)
  const r3 = especulacao.avaliarParcial('fala-3', curto)
  assert(r3.tipo === 'nada', `continua não disparando: ${JSON.stringify(r3)}`)

  // O final confirma: nunca houve especulação nenhuma para resolver.
  const final = especulacao.resolverFinal('fala-3', curto)
  assert(final.tipo === 'sem-especulacao', `esperava sem-especulacao, veio ${JSON.stringify(final)}`)
})

// ============================================================ 4) cancelado nunca vira fala (ponta a ponta com o Reprodutor real)
await verificar('(4) uma especulação cancelada NUNCA termina de falar — o Reprodutor recusa o áudio do turno cortado', async () => {
  const { especulacao } = novaEspeculacao()
  const textoEspeculado = 'liga o carro e verifica o oleo'
  especulacao.avaliarParcial('fala-4', textoEspeculado)
  especulacao.avaliarParcial('fala-4', textoEspeculado) // dispara — o turno 'especulado-4' está "rodando"

  const turnoId = 'especulado-4'
  const agent = { interrompeu: false, async interrupt() { this.interrompeu = true } }
  const ouvidas = []
  const reprodutor = new Reprodutor(
    () => {},
    (turno, sentenca) => ouvidas.push({ turno, sentenca })
  )

  // A primeira sentença da resposta especulada já chegou e está tocando —
  // exatamente o caso que o plano teme ("ela já começou a falar").
  reprodutor.enfileirar(audioFalso(), turnoId, 'sentenca especulada 1')
  await tick()
  assert(fontesCriadas.length === 1, 'a sentença especulada deveria ter começado a "tocar"')

  // Ele continuou falando — o texto mudou, a especulação erra e é cancelada.
  const cancelamento = especulacao.avaliarParcial('fala-4', 'liga o carro e verifica o oleo e a agua')
  assert(cancelamento.tipo === 'cancelar', `esperava cancelar, veio ${JSON.stringify(cancelamento)}`)

  cortar({ agent, reprodutor, turnoId }) // reusa a MESMA sequência de cortar() (ver o comentário da função)
  assert(agent.interrompeu, 'o corte deveria ter chamado agent.interrupt()')
  assert(!reprodutor.falando, 'o reprodutor deveria ter parado de falar imediatamente')
  assert(
    !ouvidas.some((o) => o.sentenca === 'sentenca especulada 1'),
    'a sentença cortada NO MEIO nunca deveria ter sido reportada como ouvida — é o que prova que ela não "terminou de falar"'
  )

  // Áudio de MAIS sentenças do turno especulado chegando DEPOIS do corte
  // (a viagem main->sidecar->renderer é assíncrona) — tem que ser recusado.
  reprodutor.enfileirar(audioFalso(), turnoId, 'sentenca especulada 2 (nunca deveria tocar)')
  await tick()
  assert(!reprodutor.falando, 'áudio do turno especulado cortado não deveria ter voltado a tocar')
  assert(
    !ouvidas.some((o) => o.sentenca === 'sentenca especulada 2 (nunca deveria tocar)'),
    'a sentença pós-corte nunca deveria ter sido reportada como ouvida'
  )
})

// ============================================================ 5) final igual é aproveitado; final diferente cancela
await verificar('(5) texto final IGUAL ao especulado é aproveitado; DIFERENTE cancela', () => {
  const relogio = relogioControlavel(5000)
  const textoEspeculado = 'manda um lembrete pra ligar pro contador'

  // (5a) aproveitada
  {
    const { especulacao } = novaEspeculacao({ relogio })
    especulacao.avaliarParcial('fala-5a', textoEspeculado)
    especulacao.avaliarParcial('fala-5a', textoEspeculado)
    relogio.avancar(180)
    const final = especulacao.resolverFinal('fala-5a', textoEspeculado)
    assert(
      final.tipo === 'aproveitada' && final.ganhoMs === 180,
      `esperava aproveitada com ganhoMs=180, veio ${JSON.stringify(final)}`
    )
    // Uma segunda chamada para a MESMA fala não encontra mais nada em voo —
    // resolverFinal já consumiu.
    const segunda = especulacao.resolverFinal('fala-5a', textoEspeculado)
    assert(segunda.tipo === 'sem-especulacao', `resolverFinal deveria ser consumido uma vez só: ${JSON.stringify(segunda)}`)
  }

  // (5b) cancelada — o final saiu diferente (o Whisper corrigiu, ou ele
  // completou a frase depois do último pedaço parcial)
  {
    const { especulacao } = novaEspeculacao({ relogio })
    especulacao.avaliarParcial('fala-5b', textoEspeculado)
    especulacao.avaliarParcial('fala-5b', textoEspeculado)
    relogio.avancar(90)
    const final = especulacao.resolverFinal('fala-5b', 'manda um lembrete pra ligar pro contador amanha')
    assert(
      final.tipo === 'cancelada' && final.textoEspeculado === textoEspeculado && final.tempoAteCancelarMs === 90,
      `esperava cancelada: ${JSON.stringify(final)}`
    )
  }

  // (5c) final vazio (silêncio puro depois do parcial) também cancela — nunca fica pendurado
  {
    const { especulacao } = novaEspeculacao({ relogio })
    especulacao.avaliarParcial('fala-5c', textoEspeculado)
    especulacao.avaliarParcial('fala-5c', textoEspeculado)
    const final = especulacao.resolverFinal('fala-5c', '')
    assert(final.tipo === 'cancelada', `final vazio deveria cancelar, veio ${JSON.stringify(final)}`)
  }
})

// ============================================================ 6) fala nova não herda estado de fala anterior não resolvida
await verificar('(6) fala nova (id diferente) nunca herda especulação/estabilização de uma fala anterior não resolvida', () => {
  const { especulacao } = novaEspeculacao()
  const textoA = 'roda o teste de novo por favor'
  especulacao.avaliarParcial('fala-A', textoA)
  const disparoA = especulacao.avaliarParcial('fala-A', textoA)
  assert(disparoA.tipo === 'disparar', 'fala A deveria ter especulado')
  // Fala A nunca chega ao 'final' (simula pânico cancelando a gravação no
  // meio) — uma fala NOVA (id diferente) começa.

  const textoB = 'abre a pasta de downloads' // texto totalmente diferente
  const r1 = especulacao.avaliarParcial('fala-B', textoB)
  assert(r1.tipo === 'nada', `primeiro pedaço da fala B não deveria nem CANCELAR nem disparar: ${JSON.stringify(r1)}`)
  const r2 = especulacao.avaliarParcial('fala-B', textoB)
  assert(r2.tipo === 'disparar' && r2.texto === textoB, `fala B deveria conseguir especular normalmente: ${JSON.stringify(r2)}`)

  // E o 'final' da fala A (se chegasse atrasado) não encontra mais nada dela.
  const finalA = especulacao.resolverFinal('fala-A', textoA)
  assert(finalA.tipo === 'sem-especulacao', `a especulação da fala A deveria ter sido descartada pela fala B: ${JSON.stringify(finalA)}`)
})

// ============================================================ 7) formato do log de desperdício
await verificar('(7) o log de desperdício sai com os campos certos (tamanho especulado, tamanho ao cancelar, tempo, custo real)', () => {
  // Reimplementação FIEL de `medirDesperdicioEspeculacao` em index.ts — ver o
  // comentário dela: consome `especulacaoCancelamentoPendente` no próximo
  // 'turn-done' e junta com `custoDoTurno` (o custo REAL do turno
  // interrompido, não estimado).
  function medirDesperdicioEspeculacao(pendente, evtTurnoDone) {
    return {
      resultado: 'cancelada',
      tamanhoEspeculado: pendente.tamanhoEspeculado,
      tamanhoAoCancelar: pendente.tamanhoAoCancelar,
      tempoAteCancelarMs: pendente.tempoAteCancelarMs,
      custoDoTurnoUsd: evtTurnoDone.custoDoTurno
    }
  }

  const relogio = relogioControlavel(0)
  const { especulacao } = novaEspeculacao({ relogio })
  const textoEspeculado = 'agenda uma reuniao com o time as tres da tarde'
  especulacao.avaliarParcial('fala-7', textoEspeculado)
  especulacao.avaliarParcial('fala-7', textoEspeculado)
  relogio.avancar(420)
  const cancelamento = especulacao.resolverFinal('fala-7', 'agenda uma reuniao com o time as quatro da tarde')
  assert(cancelamento.tipo === 'cancelada', `esperava cancelada: ${JSON.stringify(cancelamento)}`)

  const pendente = {
    tamanhoEspeculado: cancelamento.textoEspeculado.length,
    tamanhoAoCancelar: 'agenda uma reuniao com o time as quatro da tarde'.length,
    tempoAteCancelarMs: cancelamento.tempoAteCancelarMs
  }
  const log = medirDesperdicioEspeculacao(pendente, { custoDoTurno: 0.0031 })

  assert(log.resultado === 'cancelada', JSON.stringify(log))
  assert(log.tamanhoEspeculado === textoEspeculado.length, JSON.stringify(log))
  assert(log.tamanhoAoCancelar === 'agenda uma reuniao com o time as quatro da tarde'.length, JSON.stringify(log))
  assert(log.tempoAteCancelarMs === 420, JSON.stringify(log))
  assert(log.custoDoTurnoUsd === 0.0031, JSON.stringify(log))
})

rmSync(DIST_TESTE, { recursive: true, force: true })

if (falhou > 0) {
  console.log(`\nFALHOU: ${falhou} caso(s)`)
  process.exit(1)
}
console.log(
  '\nOK: especulação — texto estável dispara, texto que muda cancela, frase curta não especula, cancelado nunca vira fala, aproveitada/cancelada resolvidas certo, falas não se misturam, log de desperdício correto'
)
