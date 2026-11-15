#!/usr/bin/env node
/**
 * TESTE SECO do aviso de coerência do plano (15/11, rodada de teste de 15/11, observação do cliente): o arquivo de teste do campo `teste`
 * precisa ter o arquivo testado na instrução da fase.
 *
 *   node scripts/testar-coerencia-do-plano.mjs
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

let falhas = 0
let total = 0
function ok(nome, condicao, detalhe = '') {
  total++
  if (condicao) console.log(`  ✓ ${nome}`)
  else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 900)}` : ''}`)
  }
}

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'coerencia-'))
const saida = join(dir, 'plano.mjs')
buildSync({ entryPoints: ['src/main/agentes/ferramentas-plano.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: saida, logLevel: 'error' })
const { avisosDeTesteSemOComponente: avisar } = await import(pathToFileURL(saida).href)

console.log('(1) teste e componente casados: sem aviso')
ok('vue + test.ts do mesmo nome', avisar([{ instrucao: 'Mudar src/componentes/os/ComercialOs.vue para mostrar a observação', teste: 'npx vitest src/componentes/os/ComercialOs.test.ts: o caso "mostra a observação" passa' }]).length === 0)
ok('php: FooTest.php e a classe citada', avisar([{ instrucao: 'Acrescentar o método em app/Services/OsPendencia.php', teste: 'tests/Unit/OsPendenciaTest.php: test_conta passa' }]).length === 0)

console.log('(2) o caso real da fase 4: aviso')
const real = avisar([
  { instrucao: 'Em src/componentes/os/ComercialOs.vue, mostre o campo observação do cliente', teste: 'vitest src/componentes/os-nova/SecaoCliente.test.ts: o caso "observação aparece" passa' },
  { instrucao: 'x'.repeat(12), teste: 'sem arquivo de teste citado aqui, só observar' }
], 3)
ok('um aviso', real.length === 1, real.join('\n'))
ok('cita o teste, a fase e o componente', /SecaoCliente\.test\.ts/.test(real[0] ?? '') && /fase 3/.test(real[0] ?? '') && /exercita `SecaoCliente`/.test(real[0] ?? ''))
ok('o aviso sugere as duas saídas', /instrução inclui o componente/.test(real[0] ?? '') && /arquivo do componente que muda/.test(real[0] ?? ''))

console.log('(3) teste de feature, integração e tela: sem aviso')
ok('tests/Feature', avisar([{ instrucao: 'Mudar app/Http/X.php', teste: 'php artisan test tests/Feature/ClienteLegadoCtrleTest.php passa' }]).length === 0)
ok('spec de tela', avisar([{ instrucao: 'Mudar a tela de OS', teste: 'npx playwright test e2e/os-nova.spec.ts passa' }]).length === 0)

console.log('(4) fase de ambiente ou medição não avisa; nome parecido não engana')
ok('ambiente', avisar([{ tipo: 'ambiente', instrucao: 'publicar a branch', teste: 'src/a/Outro.test.ts' }]).length === 0)
ok('palavra inteira (DadosDoClienteX não vale por DadosDoCliente)', avisar([{ instrucao: 'Mudar DadosDoClienteX.vue', teste: 'DadosDoCliente.test.ts passa' }]).length === 1)

console.log(`\n${total - falhas}/${total} passaram`)
process.exit(falhas ? 1 : 0)
