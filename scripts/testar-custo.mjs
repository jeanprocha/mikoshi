/**
 * A suíte de `estimarCustoUsd` (src/main/custos.ts) — item 9 do contrato da
 * arquiteta, o custo da CONDUÇÃO que até esta etapa ficava invisível para
 * ela (ver o cabeçalho de `custos.ts` para a medição real).
 *
 * Mesmo princípio do `testar-ambientes.mjs`: o alvo é o BUNDLE
 * (`ponte/arquiteta.bundle.mjs`), não o `.ts` — é o bundle que a VPS carrega
 * de verdade, e `arquiteta.ts` reexporta `estimarCustoUsd` exatamente para
 * este teste (e para `ponte-arquiteta.mjs`) importarem do mesmo lugar.
 *
 *   npm run test:custo
 */
import { execSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const bundle = process.env.ARQUITETA_BUNDLE
if (!bundle) {
  execSync('npm run --silent build:ponte:arquiteta', { stdio: 'inherit' })
}

const { estimarCustoUsd, PRECOS_USD_POR_MILHAO } = await import(
  pathToFileURL(resolve(bundle ?? 'ponte/arquiteta.bundle.mjs')).href
)

let total = 0
let falhou = 0
const conferir = (rotulo, ok, detalhe) => {
  total++
  if (!ok) {
    falhou++
    console.log(`FALHOU  ${rotulo}${detalhe ? `\n        ${detalhe}` : ''}`)
  }
}

// --- Opus 5, 1M de entrada e 1M de saída -> US$ 30,00 exatos (5 + 25).
{
  const custo = estimarCustoUsd('claude-opus-5', {
    input_tokens: 1_000_000,
    output_tokens: 1_000_000
  })
  conferir(
    'estimarCustoUsd: opus-5 com 1M entrada + 1M saida = US$ 30,00 exatos',
    Math.abs(custo - 30) < 1e-9,
    `custo=${custo}`
  )
}

// --- Cache de leitura custa 10% do input; cache de escrita custa 125%.
{
  const precoEntrada = PRECOS_USD_POR_MILHAO['claude-sonnet-5'].entrada
  const custoLeitura = estimarCustoUsd('claude-sonnet-5', { cache_read_input_tokens: 1_000_000 })
  const custoEscrita = estimarCustoUsd('claude-sonnet-5', {
    cache_creation_input_tokens: 1_000_000
  })
  conferir(
    'estimarCustoUsd: 1M de leitura de cache custa 10% do preco de entrada',
    Math.abs(custoLeitura - precoEntrada * 0.1) < 1e-9,
    `esperado=${precoEntrada * 0.1} obtido=${custoLeitura}`
  )
  conferir(
    'estimarCustoUsd: 1M de escrita de cache custa 125% do preco de entrada',
    Math.abs(custoEscrita - precoEntrada * 1.25) < 1e-9,
    `esperado=${precoEntrada * 1.25} obtido=${custoEscrita}`
  )
}

// --- Modelo desconhecido não lança e devolve número > 0.
{
  let lancou = false
  let custo = 0
  try {
    custo = estimarCustoUsd('modelo-que-nao-existe-2099', {
      input_tokens: 1000,
      output_tokens: 1000
    })
  } catch {
    lancou = true
  }
  conferir('estimarCustoUsd: modelo desconhecido nao lanca excecao', !lancou)
  conferir('estimarCustoUsd: modelo desconhecido devolve numero > 0', custo > 0, `custo=${custo}`)
}

// --- Cada TIER de preço da tabela devolve um custo diferente dos outros.
//
// Não "cada MODELO" ao pé da letra: `claude-fable-5` e `claude-fable-5-1`
// compartilham o mesmo preço DE PROPÓSITO (a mesma tabela pedida pela
// instrução desta etapa: fable-5/5-1 -> 10/50 os dois). Testar "todo modelo
// difere de todo modelo" acusaria como defeito uma igualdade que é a
// especificação, não um acidente. O que a tabela precisa garantir é que ela
// tem mais de um PREÇO — senão a suíte inteira estaria testando uma
// constante disfarçada de tabela.
{
  const uso = { input_tokens: 1_000_000, output_tokens: 1_000_000 }
  const modelos = Object.keys(PRECOS_USD_POR_MILHAO)
  conferir('estimarCustoUsd: a tabela tem mais de um modelo para comparar', modelos.length > 1)
  const custos = modelos.map((m) => estimarCustoUsd(m, uso))
  const distintos = new Set(custos.map((c) => c.toFixed(6)))
  conferir(
    'estimarCustoUsd: a tabela tem mais de um TIER de preco (nao e uma constante disfarcada)',
    distintos.size > 1,
    JSON.stringify(modelos.map((m, i) => [m, custos[i]]))
  )
  conferir(
    'estimarCustoUsd: fable-5 e fable-5-1 tem o MESMO preco (por especificacao, nao acidente)',
    estimarCustoUsd('claude-fable-5', uso) === estimarCustoUsd('claude-fable-5-1', uso)
  )
}

console.log(`${total - falhou}/${total} casos passaram`)
if (falhou) process.exit(1)
