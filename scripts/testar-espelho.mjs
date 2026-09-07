/**
 * O QUE O JEAN VÊ NO ESPELHO — as duas regras que só existiam em prosa.
 *
 * Este arnês cobre dois consertos de 2026-09-04 que, até aqui, tinham sido
 * verificados por leitura de código e por nada mais:
 *
 *  - **A hora do fato** (`quando`). Antes, todo item do espelho nascia com
 *    `Date.now()` do instante em que a linha era LIDA. Parece igual e não é:
 *    quando o `tail -F` reconecta e relê o backlog, eventos separados por horas
 *    chegam juntos e ganham o mesmo carimbo — o espelho passa a mentir sobre
 *    quando as coisas aconteceram.
 *  - **A deriva no pulso** (`linhaDoPulso`). O plano aprovado versus o
 *    executado é o número que faltava; mas pulso que cresce vira ruído, então
 *    ele só aparece quando não é zero.
 *
 * A primeira é testada contra um JSONL REAL da VPS, não contra eventos
 * inventados: o defeito que ela conserta só existe em arquivo com histórico, e
 * um fixture caprichado esconderia justamente o caso que importa.
 *
 * O que este arnês NÃO cobre, e é honesto dizer: a renderização na tela. Ele
 * prova que o item do espelho recebe a hora certa e o texto certo; que o painel
 * desenha isso, quem confere é o Jean com o app aberto.
 */
import { execFileSync } from 'child_process'
import { existsSync, readFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const HOST = process.env.MIKOSHI_EVAL_HOST || 'mikoshi'

/**
 * As funções são recortadas do FONTE, não reimplementadas — é a técnica do
 * `testar-perfil.mjs`. Reimplementar aqui daria um teste que concorda consigo
 * mesmo enquanto o código de verdade diverge.
 */
const fonte = readFileSync(join(RAIZ, 'src/main/trabalho.ts'), 'utf8')
function recortar(nome) {
  const i = fonte.indexOf(`export function ${nome}(`)
  if (i < 0) throw new Error(`não achei "export function ${nome}" em trabalho.ts`)
  let j = fonte.indexOf('{', fonte.indexOf(')', i))
  let n = 0
  for (let k = j; k < fonte.length; k++) {
    if (fonte[k] === '{') n++
    else if (fonte[k] === '}') {
      n--
      if (!n) return fonte.slice(i, k + 1)
    }
  }
  throw new Error(`${nome} não fecha`)
}

// TypeScript vira JavaScript tirando as anotações que este recorte usa.
const semTipos = (s) =>
  s
    .replace(/export function (\w+)\(msg: \{ em\?: string \}\): number/, 'export function $1(msg)')
    .replace(/export function (\w+)\(p: \{[\s\S]*?\}\): string/, 'export function $1(p)')
    .replace(/const t = msg\.em \? Date\.parse\(msg\.em\) : Number\.NaN/, 'const t = msg.em ? Date.parse(msg.em) : Number.NaN')

// O recorte já vem com o `export` do fonte — não acrescente outro aqui.
const mod = await import(
  `data:text/javascript,${encodeURIComponent(
    `${semTipos(recortar('quando'))}\n${semTipos(recortar('linhaDoPulso'))}`
  )}`
)
const { quando, linhaDoPulso } = mod

let falhas = 0
const conferir = (nome, real, esperado) => {
  const ok = JSON.stringify(real) === JSON.stringify(esperado)
  if (!ok) falhas++
  console.log(`${ok ? '  ok  ' : ' FALHA'} ${nome}`)
  if (!ok) console.log(`        esperava ${JSON.stringify(esperado)}\n        veio     ${JSON.stringify(real)}`)
}
const conferirQue = (nome, cond, detalhe = '') => {
  if (!cond) falhas++
  console.log(`${cond ? '  ok  ' : ' FALHA'} ${nome}${cond ? '' : ` — ${detalhe}`}`)
}

// =============================================================================
console.log('\na hora do FATO, contra um JSONL real da VPS')
// =============================================================================

const cache = join(RAIZ, 'evals', '.jsonl-do-espelho.json')
let linhas = []
try {
  // O JSONL de um eval serve porque é o mesmo formato do trabalho real e tem
  // carimbo em toda linha desde 2026-09-04.
  const bruto = execFileSync(
    'ssh',
    ['-o', 'BatchMode=yes', HOST, 'cat ~/mikoshi-ponte/sessoes/arq-eval-bench-complexo.jsonl 2>/dev/null | head -400'],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  )
  linhas = bruto.split('\n').filter((l) => l.trim().startsWith('{'))
} catch {
  if (existsSync(cache)) linhas = JSON.parse(readFileSync(cache, 'utf8'))
}

if (!linhas.length) {
  console.log('  (sem acesso à VPS e sem cache — esta parte não rodou)')
} else {
  const eventos = linhas
    .map((l) => {
      try {
        return JSON.parse(l)
      } catch {
        return null
      }
    })
    .filter(Boolean)

  const agora = Date.now()
  const horas = eventos.map((e) => quando(e))
  const comCarimbo = eventos.filter((e) => e.em).length

  conferirQue(
    `o arquivo real tem carimbo em ${comCarimbo}/${eventos.length} linhas`,
    comCarimbo === eventos.length,
    `${eventos.length - comCarimbo} sem`
  )

  // A prova do defeito: as horas TÊM de se espalhar. Se `quando` ignorasse o
  // `em`, todas colapsariam em ~agora, que é exatamente o que acontecia.
  const distintas = new Set(horas).size
  const espalhamentoS = Math.round((Math.max(...horas) - Math.min(...horas)) / 1000)
  conferirQue(
    `as horas se espalham pelo tempo real (${distintas} distintas em ${espalhamentoS}s)`,
    distintas > 50 && espalhamentoS > 60,
    'colapsaram — o espelho voltaria a mentir'
  )
  conferirQue(
    'nenhuma hora é "agora" (o arquivo é do passado)',
    horas.every((h) => agora - h > 60_000),
    'alguma linha caiu no Date.now(), o que só devia acontecer sem carimbo'
  )

  // O contrafactual, que é o que dá sentido ao teste: sem preferir o `em`,
  // tudo vira o mesmo instante.
  const semPreferir = eventos.map(() => Date.now())
  conferirQue(
    'contrafactual: ignorando o carimbo, tudo colapsa num instante só',
    new Set(semPreferir).size <= 2,
    'o contrafactual não reproduziu o defeito, então o teste não prova nada'
  )
}

// =============================================================================
console.log('\na hora do fato quando NÃO há carimbo (linha velha, processo-fim)')
// =============================================================================
{
  const antes = Date.now()
  const h = quando({ event: 'processo-fim', code: 0 })
  conferirQue('sem `em`, cai no relógio da leitura', h >= antes && h <= Date.now() + 5)
  conferirQue('`em` ilegível também cai no relógio', (() => {
    const x = quando({ em: 'nao-e-data' })
    return x >= antes
  })())
  conferir('`em` legível é preferido', quando({ em: '2020-01-02T03:04:05.000Z' }), Date.parse('2020-01-02T03:04:05.000Z'))
}

// =============================================================================
console.log('\na deriva no pulso: só aparece quando existe')
// =============================================================================
{
  const base = { fase: '3 — Migrar', fasesOk: 2, fasesTotal: 5, custoUsd: 1.4, idadeMin: 12 }

  // O caso que mais importa: plano seguido à risca produz a linha ANTIGA,
  // caractere por caractere. Deriva zero não pode custar um pixel.
  conferir(
    'sem deriva, a linha é exatamente a de antes',
    linhaDoPulso(base),
    '◍ viva há 12 min · fase 3 — Migrar · US$ 1.40'
  )
  conferir(
    'zero explícito também cala',
    linhaDoPulso({ ...base, acrescentadas: 0, retrabalho: 0 }),
    '◍ viva há 12 min · fase 3 — Migrar · US$ 1.40'
  )
  conferir(
    'uma fase acrescentada, no singular',
    linhaDoPulso({ ...base, acrescentadas: 1 }),
    '◍ viva há 12 min · fase 3 — Migrar · +1 fase · US$ 1.40'
  )
  conferir(
    'duas, no plural',
    linhaDoPulso({ ...base, acrescentadas: 2 }),
    '◍ viva há 12 min · fase 3 — Migrar · +2 fases · US$ 1.40'
  )
  conferir(
    'retrabalho sozinho',
    linhaDoPulso({ ...base, retrabalho: 3 }),
    '◍ viva há 12 min · fase 3 — Migrar · 3 retrabalho · US$ 1.40'
  )
  conferir(
    'os dois juntos, nesta ordem',
    linhaDoPulso({ ...base, acrescentadas: 2, retrabalho: 1 }),
    '◍ viva há 12 min · fase 3 — Migrar · +2 fases · 1 retrabalho · US$ 1.40'
  )
  conferir(
    'sem fase em curso, mostra o progresso',
    linhaDoPulso({ ...base, fase: null }),
    '◍ viva há 12 min · 2/5 fases · US$ 1.40'
  )
  conferir(
    'campos ausentes degradam sem quebrar',
    linhaDoPulso({}),
    '◍ viva há ? min · 0/0 fases · US$ 0.00'
  )
}

console.log(falhas ? `\n${falhas} falha(s)` : '\n✓ tudo passou')
process.exit(falhas ? 1 : 0)
