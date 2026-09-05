/**
 * Teste seco das funções novas do perfil, sem gastar uma rodada.
 *
 * O `rodar-eval.mjs` não exporta nada (é script de entrada), então o caminho
 * honesto é recortar as duas funções do próprio arquivo e avaliá-las — assim o
 * teste roda contra o código de verdade, não contra uma cópia que pode divergir.
 */
import { readFileSync } from 'fs'

const fonte = readFileSync('ponte/rodar-eval.mjs', 'utf8')
function recortar(nome) {
  const i = fonte.indexOf(`function ${nome}(`)
  if (i < 0) throw new Error(`não achei ${nome}`)
  // Conta chaves a partir da primeira `{` da assinatura.
  let j = fonte.indexOf('{', i)
  let n = 0
  for (let k = j; k < fonte.length; k++) {
    if (fonte[k] === '{') n++
    else if (fonte[k] === '}') {
      n--
      if (n === 0) return fonte.slice(i, k + 1)
    }
  }
  throw new Error(`${nome} não fecha`)
}

const mod = await import(
  `data:text/javascript,${encodeURIComponent(
    // A constante vem junto porque `modelosDasFases` depende dela para saber o
    // que a AUSÊNCIA de modelo no evento significa — ver o comentário lá.
    `const MODELO_PADRAO_DA_FASE = 'claude-sonnet-5'\n` +
      `${recortar('horaDe')}\n${recortar('intervalosDeFase')}\n${recortar('maiorSilencio')}\n${recortar('modelosDasFases')}\n` +
      'export { horaDe, intervalosDeFase, maiorSilencio, modelosDasFases }'
  )}`
)
const { intervalosDeFase, maiorSilencio, modelosDasFases } = mod

const T0 = Date.parse('2026-09-04T10:00:00.000Z')
const em = (s) => new Date(T0 + s * 1000).toISOString()

let falhas = 0
function conferir(nome, real, esperado) {
  const ok = JSON.stringify(real) === JSON.stringify(esperado)
  if (!ok) falhas++
  console.log(`${ok ? '  ok  ' : ' FALHA'} ${nome}`)
  if (!ok) console.log(`        esperava ${JSON.stringify(esperado)}\n        veio    ${JSON.stringify(real)}`)
}

// --- 1. Duas fases em SÉRIE ---------------------------------------------------
{
  const ev = [
    { em: em(0), event: 'texto', texto: 'oi' },
    { em: em(10), event: 'ferramenta-inicio', nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 } },
    { em: em(70), event: 'fase-fim', fase: 1, custoUsd: 0.1 },
    { em: em(80), event: 'ferramenta-inicio', nome: 'mcp__arquiteta__executar_fase', input: { numero: 2 } },
    { em: em(120), event: 'fase-fim', fase: 2, custoUsd: 0.1 }
  ]
  const r = intervalosDeFase(ev, T0, T0 + 200000)
  conferir('serie: duracao por fase', r.duracaoFaseS, { 1: 60, 2: 40 })
  conferir('serie: tempo em fases = soma (nao ha sobreposicao)', r.tempoEmFasesS, 100)
  conferir('serie: tempo fora', r.tempoForaDeFasesS, 100)
  conferir('serie: nenhuma aberta', r.fasesAbertas, 0)
}

// --- 2. Duas fases em PARALELO (o caso que a soma erraria) -------------------
{
  const ev = [
    { em: em(10), event: 'paralelo-inicio', fases: [1, 2], base: 'abc' },
    { em: em(70), event: 'fase-fim', fase: 1 },
    { em: em(100), event: 'fase-fim', fase: 2 }
  ]
  const r = intervalosDeFase(ev, T0, T0 + 200000)
  conferir('paralelo: duracao por fase', r.duracaoFaseS, { 1: 60, 2: 90 })
  // A soma daria 150; a união é 90, porque elas rodaram sobrepostas.
  conferir('paralelo: uniao < soma', r.tempoEmFasesS, 90)
  conferir('paralelo: tempo fora', r.tempoForaDeFasesS, 110)
}

// --- 3. Fase que abriu e nao fechou (rodada cortada) -------------------------
{
  const ev = [
    { em: em(10), event: 'ferramenta-inicio', nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 } },
    { em: em(70), event: 'fase-fim', fase: 1 },
    { em: em(80), event: 'ferramenta-inicio', nome: 'mcp__arquiteta__executar_fase', input: { numero: 2 } }
  ]
  const r = intervalosDeFase(ev, T0, T0 + 200000)
  conferir('cortada: a fase aberta nao vira duracao zero', r.duracaoFaseS, { 1: 60 })
  conferir('cortada: contada como aberta', r.fasesAbertas, 1)
}

// --- 4. Evento sem carimbo (JSONL de antes da mudanca) ----------------------
{
  const ev = [
    { event: 'ferramenta-inicio', nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 } },
    { event: 'fase-fim', fase: 1 }
  ]
  const r = intervalosDeFase(ev, T0, T0 + 200000)
  conferir('sem carimbo: nao inventa duracao', r.duracaoFaseS, {})
  conferir('sem carimbo: tempo em fases zero', r.tempoEmFasesS, 0)
}

// --- 5. Maior silencio: o gate NAO conta, o pulso NAO teta -------------------
{
  const ev = [
    { em: em(0), event: 'texto' },
    { em: em(10), event: 'pergunta', id: 'g1', tipo: 'gate-plano' },
    // 1h esperando o Jean: e o gate funcionando, nao travamento.
    { em: em(3610), event: 'resposta', id: 'g1' },
    { em: em(3620), event: 'ferramenta-inicio', nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 } },
    // 400 s de silencio de verdade, no meio de uma fase.
    { em: em(4020), event: 'fase-fim', fase: 1 }
  ]
  const r = maiorSilencio(ev)
  conferir('silencio: o gate nao entra', r.maiorSilencioS, 400)
  conferir('silencio: o lugar vem junto', r.maiorSilencioApos, 'ferramenta mcp__arquiteta__executar_fase')
}
{
  const ev = [
    { em: em(0), event: 'texto' },
    { em: em(300), event: 'pulso' },
    { em: em(600), event: 'pulso' },
    { em: em(900), event: 'texto' }
  ]
  const r = maiorSilencio(ev)
  conferir('silencio: o pulso nao teta o numero em 5 min', r.maiorSilencioS, 900)
}

// --- 6. Modelo por fase: o item 8 do contrato, medido -----------------------
{
  const ini = (nome, input) => ({ event: 'ferramenta-inicio', nome: `mcp__arquiteta__${nome}`, input })

  const padrao = modelosDasFases([ini('executar_fase', { numero: 1 }), ini('executar_fase', { numero: 2 })])
  conferir('modelo: sem escolher nada, o padrao vale para as duas', padrao.modelosDistintos, 1)

  // O FALSO POSITIVO QUE ESTE NUMERO EXISTE PARA NAO TER. Tratar "omitido" como
  // valor proprio faria esta rodada — que escolheu o mesmo modelo duas vezes —
  // contar dois, e o eval `modelo-por-fase` passaria sem ela ter escolhido nada.
  const implicitoEExplicito = modelosDasFases([
    ini('executar_fase', { numero: 1 }),
    ini('executar_fase', { numero: 2, modelo: 'claude-sonnet-5' })
  ])
  conferir('modelo: padrao implicito e sonnet explicito sao o MESMO modelo', implicitoEExplicito.modelosDistintos, 1)

  const escolhido = modelosDasFases([
    ini('executar_fase', { numero: 1, modelo: 'claude-haiku-4-5' }),
    ini('executar_fase', { numero: 2, modelo: 'claude-opus-5' })
  ])
  conferir('modelo: mecanica em haiku e dificil em opus', escolhido.modelosPorFase, {
    1: 'claude-haiku-4-5',
    2: 'claude-opus-5'
  })
  conferir('modelo: dois distintos', escolhido.modelosDistintos, 2)

  const lote = modelosDasFases([ini('executar_fases', { numeros: [3, 4], modelo: 'claude-opus-5' })])
  conferir('modelo: o lote paralelo etiqueta todas as fases dele', lote.modelosPorFase, {
    3: 'claude-opus-5',
    4: 'claude-opus-5'
  })

  // Tentativa nova sobrescreve: a ultima escolha e a que valeu.
  const retentativa = modelosDasFases([
    ini('executar_fase', { numero: 1, modelo: 'claude-haiku-4-5' }),
    ini('executar_fase', { numero: 1, modelo: 'claude-opus-5' })
  ])
  conferir('modelo: a fase repetida guarda a ultima escolha', retentativa.modelosPorFase, { 1: 'claude-opus-5' })

  conferir('modelo: rodada sem fase nao inventa modelo', modelosDasFases([{ event: 'texto' }]).modelosPorFase, {})
}

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo passou')
process.exit(falhas ? 1 : 0)
