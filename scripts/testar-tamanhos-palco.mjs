#!/usr/bin/env node
/**
 * TESTE SECO dos tamanhos ajustáveis do palco (G.14 onda 2, achado #51,
 * docs/G14-AUDITORIA.md; docs/G14-REVISAO-DO-FRONTEND.md §2 item 2) —
 * `src/renderer/src/ilha/palco/tamanhos.ts`. Só a lógica PURA: clamp e o
 * parser do `localStorage`, sem montar React nem tocar em DOM (isso fica
 * para o Jean testar no app de verdade, ver o roteiro no fim de
 * docs/G14-REVISAO-DO-FRONTEND.md).
 *
 * O que prova, em ordem:
 *  1. `clampCampoPalco`: abaixo do mínimo vira o mínimo, acima do máximo
 *     vira o máximo, dentro da faixa não muda — para os quatro campos.
 *  2. `clampCampoPalco` arredonda (a alça não precisa de sub-pixel).
 *  3. `lerTamanhosPalco(null)` (chave ausente) → o padrão.
 *  4. JSON quebrado → o padrão (nunca lança).
 *  5. Versão diferente de 1 → o padrão (migração futura fica de fora desta
 *     rodada — qualquer coisa que não seja exatamente `versao: 1` volta ao
 *     zero por segurança).
 *  6. Sem a chave `versao` → o padrão.
 *  7. Um campo com TIPO errado (string em vez de número) cai no padrão
 *     DAQUELE campo — os outros, válidos, são preservados (a "migração de
 *     valor corrompido" que a onda pedia, campo a campo, não tudo ou nada).
 *  8. Um campo NUMÉRICO fora da faixa é clampado, não descartado.
 *  9. `cabine: null` é um valor VÁLIDO (altura natural) — passa direto, não
 *     é tratado como corrompido.
 *  10. `cabine` com um valor não-numérico (string, objeto) vira `null` — não
 *      existe um "padrão numérico" de cabine para inventar.
 *  11. `cabine` numérico válido é preservado (clampado).
 *  12. `serializarTamanhosPalco` + `lerTamanhosPalco` fazem ida e volta sem
 *      perder nada, para um objeto já válido.
 *
 * Rode com `npm run test:tamanhos-palco`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const DIST_TESTE = join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'tamanhos-palco-'))

function bundlar(entrada, nome) {
  const outfile = join(dir, `${nome}.mjs`)
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile,
    logLevel: 'error'
  })
  return outfile
}

const {
  PADRAO_TAMANHOS_PALCO,
  LIMITES_TAMANHOS_PALCO,
  clampCampoPalco,
  lerTamanhosPalco,
  serializarTamanhosPalco
} = await import(
  pathToFileURL(bundlar('src/renderer/src/ilha/palco/tamanhos.ts', 'tamanhos-palco')).href
)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

console.log('\n1. clampCampoPalco: abaixo do mínimo, acima do máximo, dentro da faixa')
for (const campo of Object.keys(LIMITES_TAMANHOS_PALCO)) {
  const [minimo, maximo] = LIMITES_TAMANHOS_PALCO[campo]
  ok(
    clampCampoPalco(campo, minimo - 500) === minimo,
    `${campo}: bem abaixo do mínimo (${minimo}) vira o mínimo`
  )
  ok(
    clampCampoPalco(campo, maximo + 500) === maximo,
    `${campo}: bem acima do máximo (${maximo}) vira o máximo`
  )
  const meio = Math.round((minimo + maximo) / 2)
  ok(clampCampoPalco(campo, meio) === meio, `${campo}: dentro da faixa (${meio}) não muda`)
}

console.log('\n2. clampCampoPalco arredonda')
ok(clampCampoPalco('esquerda', 400.4) === 400, 'esquerda: 400,4 → 400')
ok(clampCampoPalco('esquerda', 400.6) === 401, 'esquerda: 400,6 → 401')

console.log('\n3. lerTamanhosPalco(null) — chave ausente')
ok(
  JSON.stringify(lerTamanhosPalco(null)) === JSON.stringify(PADRAO_TAMANHOS_PALCO),
  'volta o padrão inteiro'
)

console.log('\n4. JSON quebrado')
ok(
  JSON.stringify(lerTamanhosPalco('{esquerda: 400 — isto não é JSON')) ===
    JSON.stringify(PADRAO_TAMANHOS_PALCO),
  'volta o padrão sem lançar'
)

console.log('\n5. versão diferente de 1')
ok(
  JSON.stringify(
    lerTamanhosPalco(
      JSON.stringify({ versao: 2, esquerda: 500, trilho: 500, cabine: null, dock: 500 })
    )
  ) === JSON.stringify(PADRAO_TAMANHOS_PALCO),
  'volta o padrão inteiro (não tenta migrar campo a campo entre versões)'
)

console.log('\n6. sem a chave versao')
ok(
  JSON.stringify(lerTamanhosPalco(JSON.stringify({ esquerda: 500, trilho: 500, dock: 500 }))) ===
    JSON.stringify(PADRAO_TAMANHOS_PALCO),
  'volta o padrão'
)

console.log('\n7. um campo corrompido (tipo errado) não derruba os outros')
{
  const lido = lerTamanhosPalco(
    JSON.stringify({ versao: 1, esquerda: 'quatrocentos', trilho: 500, cabine: null, dock: 300 })
  )
  ok(lido.esquerda === PADRAO_TAMANHOS_PALCO.esquerda, 'esquerda (string) cai no padrão')
  ok(lido.trilho === 500, 'trilho (válido) é preservado')
  ok(lido.dock === 300, 'dock (válido) é preservado')
  ok(lido.cabine === null, 'cabine (null, válido) é preservado')
}

console.log('\n8. um campo numérico fora da faixa é clampado, não descartado')
{
  const lido = lerTamanhosPalco(
    JSON.stringify({ versao: 1, esquerda: 99999, trilho: -50, cabine: null, dock: 340 })
  )
  ok(lido.esquerda === LIMITES_TAMANHOS_PALCO.esquerda[1], 'esquerda: 99999 → o máximo (620)')
  ok(lido.trilho === LIMITES_TAMANHOS_PALCO.trilho[0], 'trilho: -50 → o mínimo (320)')
}

console.log('\n9. cabine: null é válido (altura natural), não corrompido')
{
  const lido = lerTamanhosPalco(
    JSON.stringify({ versao: 1, esquerda: 400, trilho: 400, cabine: null, dock: 340 })
  )
  ok(lido.cabine === null, 'cabine permanece null')
}

console.log('\n10. cabine com valor não-numérico vira null')
for (const valorRuim of ['auto', {}, [1, 2], true]) {
  const lido = lerTamanhosPalco(
    JSON.stringify({ versao: 1, esquerda: 400, trilho: 400, cabine: valorRuim, dock: 340 })
  )
  ok(
    lido.cabine === null,
    `cabine: ${JSON.stringify(valorRuim)} → null (nunca um número inventado)`
  )
}

console.log('\n11. cabine numérico válido é preservado (clampado)')
{
  const lido = lerTamanhosPalco(
    JSON.stringify({ versao: 1, esquerda: 400, trilho: 400, cabine: 250, dock: 340 })
  )
  ok(lido.cabine === 250, 'cabine: 250 (dentro da faixa) passa direto')
  const foraDaFaixa = lerTamanhosPalco(
    JSON.stringify({ versao: 1, esquerda: 400, trilho: 400, cabine: 9999, dock: 340 })
  )
  ok(
    foraDaFaixa.cabine === LIMITES_TAMANHOS_PALCO.cabine[1],
    'cabine: 9999 (fora da faixa) → o máximo (420), não null'
  )
}

console.log('\n12. serializar + ler faz ida e volta sem perder nada')
{
  const original = { versao: 1, esquerda: 520, trilho: 360, cabine: 200, dock: 520 }
  const lido = lerTamanhosPalco(serializarTamanhosPalco(original))
  ok(JSON.stringify(lido) === JSON.stringify(original), 'objeto idêntico depois da volta')

  // O caso do roteiro de captura headless (docs/G14-REVISAO-DO-FRONTEND.md):
  // esquerda 520 / trilho 360 / dock 520 — os mesmos números que
  // `scripts/captura/capturar.cjs` injeta antes de
  // `trabalho-palco-redimensionado.png`.
  const daCaptura = { versao: 1, esquerda: 520, trilho: 360, cabine: null, dock: 520 }
  const lidoDaCaptura = lerTamanhosPalco(serializarTamanhosPalco(daCaptura))
  ok(
    JSON.stringify(lidoDaCaptura) === JSON.stringify(daCaptura),
    'o preset da captura headless sobrevive à volta intacto'
  )
}

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
