#!/usr/bin/env node
/**
 * TESTE SECO da continuação (G.17 §B, docs/G17-DECISOES-NA-CONVERSA.md §B) —
 * o par real do log `~/Mikoshi/logs/2026-09-11.jsonl`, 21:35:39 a 21:35:43:
 * o Jean disse "As prioridades devem ser baixa, média e alta." (ponto final,
 * frase completa — `pareceInacabada` deixa passar direto), e 4s depois "E
 * precisa de um comando prioridade para que eu consiga alterar depois."
 *
 * O que o log mostrou, e este teste reproduz com o relógio falso:
 *  - as DUAS foram tratadas certo pela `costura`: `deveEmendarNoTurnoAnterior`
 *    disparou (evento real `{"acao":"continuacao", "geradas":0,
 *    "turnoEmCurso":true}`), cortou o turno em voo e reenviou com o texto
 *    emendado — o G.10 §6b (docs/G10-CONVERSA.md §6b, "segunda rodada") já
 *    tinha desenhado exatamente isto, e funcionou.
 *  - o que doeu (a queixa do Jean, "a resposta saiu em dois turnos"): o
 *    reenvio mintava um `turnoId` NOVO (`novoTurnoDeVoz()` de novo dentro de
 *    `enviarAoAgente`) em vez de reaproveitar o do turno cortado, e o evento
 *    `voz-transcrito` da Ilha mostrava só o PEDAÇO deste envio (`texto`), não
 *    o texto emendado (`final`) — a pergunta completa nunca aparecia como
 *    UMA fala só. A `pergunta` do `turno` cortado no log real já saía com o
 *    texto emendado inteiro (116 caracteres) porque `RegistradorDeTurno`
 *    (turno.ts, fora do território deste agente — sinalizado em
 *    PENDENTE-JEAN) reaproveita uma única `this.atual`: o `iniciar()` do
 *    reenvio pisou no `iniciar()` do turno cortado ANTES do `finalizar()`
 *    dele rodar. Reaproveitar o turnoId (este teste) não conserta essa
 *    reentrância (fora do território), mas faz o log e a Ilha pelo menos
 *    concordarem sobre QUAL turno é aquele — nunca dois ids para uma
 *    pergunta só.
 *
 * O que este teste prova, em ordem:
 *  1. O par real: um corte, um reenvio com o texto completo (sem duplicar o
 *     pedaço já dito), e o MESMO turnoId nos dois — nunca "um turno novo".
 *  2. A duplicação que o `sidecar.py` avisa ser possível (`transcrever_parcial`,
 *     `final=True`: manda o áudio inteiro de novo) — se o bloco novo já vem
 *     com a frase anterior inteira como prefixo, `mesclarContinuacao` usa
 *     ele como está, sem grudar a frase duas vezes.
 *  3. Um bloco DIFERENTE (não prefixo) 4s depois ainda emenda — o desenho do
 *     G.10 não muda pra frases que não repetem nada.
 *  4. Uma frase nova depois de `JANELA_CONTINUACAO_MS` é turno independente,
 *     nunca emendado.
 *
 * Rode com `npm run test:continuacao`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'continuacao-'))

function bundlar(entrada, nome) {
  const outfile = join(dir, `${nome}.mjs`)
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: EXTERNOS_DE_TESTE,
    outfile,
    logLevel: 'error'
  })
  return outfile
}

const { CosturaDeFala, deveEmendarNoTurnoAnterior, mesclarContinuacao, JANELA_CONTINUACAO_MS } =
  await import(pathToFileURL(bundlar('src/main/costura.ts', 'costura')).href)
const { FalaOuvida } = await import(
  pathToFileURL(bundlar('src/main/falaOuvida.ts', 'falaOuvida')).href
)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

// --- Relógio falso, igual a testar-costura.mjs, com leitura do instante atual. ---
function relogio() {
  let agora = 0
  let seq = 0
  const timers = new Map()
  return {
    agendar: (fn, ms) => {
      const h = ++seq
      timers.set(h, { fn, em: agora + ms })
      return h
    },
    cancelar: (h) => timers.delete(h),
    agora: () => agora,
    avancar(ms) {
      const alvo = agora + ms
      for (;;) {
        const prox = [...timers.entries()]
          .filter(([, t]) => t.em <= alvo)
          .sort((a, b) => a[1].em - b[1].em)[0]
        if (!prox) break
        timers.delete(prox[0])
        agora = prox[1].em
        prox[1].fn()
      }
      agora = alvo
    }
  }
}

/**
 * A MESMA fiação de `src/main/index.ts` (bloco "Costura", `entregarFrase`,
 * `enviarAoAgente`, `cortar`) reduzida ao que é puro — sem Electron, sem
 * agente de verdade — para provar a decisão sem depender do app rodando
 * (§0.3.2: a lógica mora numa função testável, index.ts só liga os fios).
 */
function montarMikoshi() {
  const r = relogio()
  const falaOuvida = new FalaOuvida()
  const enviosAoModelo = [] // { texto, turnoId } — cada chamada real a enviarAoAgente/agent.send
  const cortes = [] // { motivo, turnoId }
  const transcritosNaIlha = [] // o que 'voz-transcrito' mostraria, na ordem

  let turnoDeVozAtual = '0'
  let proximoTurnoDeVoz = 1
  function novoTurnoDeVoz() {
    turnoDeVozAtual = String(proximoTurnoDeVoz++)
    return turnoDeVozAtual
  }

  let turnoEmCurso = false
  let ferramentaNesteTurno = false
  let ultimaEntregaAmbiente = null

  // Corte (G.10.1, cortar() em index.ts): interrompe o modelo e esquece a
  // contabilidade do turno cortado — mesma ordem, sem o lado renderer/TTS
  // que não importa para esta decisão.
  function cortar(motivo) {
    const turnoId = turnoDeVozAtual
    cortes.push({ motivo, turnoId })
    falaOuvida.cortar(turnoId)
    turnoEmCurso = false
  }

  // enviarAoAgente(): o único ponto que manda de verdade "ao modelo" — o
  // `turnoIdReaproveitado` é o parâmetro novo do G.17 §B.
  function enviarAoAgente(texto, turnoIdReaproveitado) {
    turnoEmCurso = true
    ferramentaNesteTurno = false
    const turnoId = turnoIdReaproveitado ?? novoTurnoDeVoz()
    if (turnoIdReaproveitado) turnoDeVozAtual = turnoIdReaproveitado
    enviosAoModelo.push({ texto, turnoId })
    return turnoId
  }

  const costura = new CosturaDeFala({
    agendar: r.agendar,
    cancelar: r.cancelar,
    onEnviar: ({ texto }) => {
      let final = texto
      let turnoIdParaEnvio
      const anterior = ultimaEntregaAmbiente
      if (anterior) {
        const { geradas, ouvidas } = falaOuvida.consultar(anterior.turnoId)
        const emendar = deveEmendarNoTurnoAnterior({
          msDesdeAEntrega: r.agora() - anterior.em,
          mesmoTurno: anterior.turnoId === turnoDeVozAtual,
          turnoEmCurso,
          usouFerramenta: ferramentaNesteTurno,
          geradas,
          ouvidas
        })
        if (emendar) {
          cortar('fala')
          final = mesclarContinuacao(anterior.texto, texto)
          turnoIdParaEnvio = anterior.turnoId
        }
      }
      transcritosNaIlha.push(final)
      const turnoId = enviarAoAgente(final, turnoIdParaEnvio)
      ultimaEntregaAmbiente = { texto: final, em: r.agora(), turnoId }
    }
  })

  return {
    r,
    costura,
    enviosAoModelo,
    cortes,
    transcritosNaIlha,
    falaOuvida,
    finalizarTurno: () => {
      turnoEmCurso = false
    },
    marcarFerramenta: () => {
      ferramentaNesteTurno = true
    }
  }
}

console.log('\n1. O par real (log 2026-09-11, 21:35:39 a 21:35:43): um turno só, texto completo')
{
  const m = montarMikoshi()
  const frase1 = 'As prioridades devem ser baixa, média e alta.'
  const frase2 = 'E precisa de um comando prioridade para que eu consiga alterar depois.'
  const completa =
    'As prioridades devem ser baixa, média e alta. E precisa de um comando prioridade para que eu consiga alterar depois.'

  ok(
    m.costura.entregar(frase1, false, 245) === 'enviada',
    'frase 1 (ponto final) segue na hora — pareceInacabada não seguraria'
  )
  ok(
    m.enviosAoModelo.length === 1 && m.enviosAoModelo[0].texto === frase1,
    'primeiro envio: só a frase 1'
  )
  const turnoIdDoPrimeiro = m.enviosAoModelo[0].turnoId

  // 4s de respiro, como no log — o turno ainda está pensando (turnoEmCurso
  // true), nada foi ouvido ainda (geradas 0, ouvidas 0), igual ao evento
  // real `{"acao":"continuacao","geradas":0,"turnoEmCurso":true}`.
  m.r.avancar(4000)
  ok(
    m.costura.entregar(frase2, false, 173) === 'enviada',
    'frase 2 (também ponto final) segue na hora, não fica segurada'
  )

  ok(
    m.cortes.length === 1 && m.cortes[0].motivo === 'fala',
    'cortou o turno em voo (motivo "fala"), uma vez só'
  )
  ok(
    m.enviosAoModelo.length === 2,
    'dois envios de transporte (o cortado + o reenvio) — o corte é inerente ao desenho do G.10 §6b'
  )
  ok(
    m.enviosAoModelo[1].texto === completa,
    `o reenvio leva o texto COMPLETO, sem duplicar: «${m.enviosAoModelo[1].texto}»`
  )
  ok(
    m.enviosAoModelo[0].turnoId === m.enviosAoModelo[1].turnoId,
    'o reenvio reaproveita o MESMO turnoId do cortado — nunca "um turno novo" (a queixa do Jean)'
  )
  ok(
    m.transcritosNaIlha.length === 2 && m.transcritosNaIlha[1] === completa,
    'a Ilha mostra o texto COMPLETO no segundo evento, não só "E precisa..."'
  )
  ok(
    turnoIdDoPrimeiro === m.enviosAoModelo[1].turnoId,
    'o id de antes do corte é o id de depois — um turno só do início ao fim'
  )
}

console.log(
  '\n2. Defesa contra duplicação: o bloco novo já vem com a frase anterior inteira (sidecar.py, final=True)'
)
{
  const anterior = 'As prioridades devem ser baixa, média e alta.'
  const acumulado =
    'As prioridades devem ser baixa, média e alta. E precisa de um comando prioridade para que eu consiga alterar depois.'
  ok(
    mesclarContinuacao(anterior, acumulado) === acumulado,
    'usa o bloco acumulado como está — não gruda a frase 1 de novo na frente'
  )
  ok(
    mesclarContinuacao(anterior, acumulado) !== `${anterior} ${acumulado}`,
    'nunca duplica: o resultado não é "frase 1 + frase 1 + frase 2"'
  )
  // Ponto/maiúscula diferentes entre passadas do Whisper não escondem o prefixo.
  ok(
    mesclarContinuacao('as prioridades devem ser baixa, media e alta', acumulado) === acumulado,
    'compara normalizado (sem acento/pontuação) — prefixo com transcrição levemente diferente ainda é reconhecido'
  )
}

console.log(
  '\n3. Bloco DIFERENTE (não prefixo) 4s depois: continua emendando, como o G.10 desenhou'
)
{
  const m = montarMikoshi()
  const frase1 = 'Abre o navegador.'
  const frase2 = 'E pesquisa gatos.'
  m.costura.entregar(frase1, false)
  const turnoId1 = m.enviosAoModelo[0].turnoId
  m.r.avancar(4000)
  m.costura.entregar(frase2, false)
  ok(m.cortes.length === 1, 'cortou e emendou, igual ao caso real')
  ok(
    m.enviosAoModelo[1].texto === 'Abre o navegador. E pesquisa gatos.',
    `concatenação normal quando não há prefixo: «${m.enviosAoModelo[1].texto}»`
  )
  ok(m.enviosAoModelo[1].turnoId === turnoId1, 'mesmo turnoId de novo')
}

console.log(
  `\n4. Frase nova depois de JANELA_CONTINUACAO_MS (${JANELA_CONTINUACAO_MS}ms): turno independente`
)
{
  const m = montarMikoshi()
  m.costura.entregar('Que horas são?', false)
  const turnoId1 = m.enviosAoModelo[0].turnoId
  m.finalizarTurno() // o turno de "que horas são" já respondeu e terminou, de verdade, antes da próxima fala
  m.r.avancar(JANELA_CONTINUACAO_MS + 1000)
  m.costura.entregar('Deixa pra depois, vou sair.', false)
  ok(m.cortes.length === 0, 'não cortou nada — tempo demais para ser continuação')
  ok(
    m.enviosAoModelo.length === 2 && m.enviosAoModelo[1].turnoId !== turnoId1,
    'segundo envio com turnoId PRÓPRIO — turno novo de verdade'
  )
  ok(m.enviosAoModelo[1].texto === 'Deixa pra depois, vou sair.', 'sem emenda nenhuma no texto')
}

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
