/**
 * Prova de `src/main/valoresDoTeste.ts` (06/11, segunda atividade teste do Laboratório): os valores que o teste da fase cita
 * no plano e que o diff não tem. O caso real é o teste da fase 1 do "adiar", que listava as viradas de data e o `1e9`.
 *
 *   node scripts/testar-valores-do-teste.mjs
 */
import { buildSync } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const dir = mkdtempSync(join(tmpdir(), 'valores-'))
const bundlar = (entrada, nome) => {
  const outfile = join(dir, `${nome}.mjs`)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
  return pathToFileURL(outfile).href
}
const V = await import(bundlar('src/main/valoresDoTeste.ts', 'valores'))
const E = await import(bundlar('src/main/envelope.ts', 'envelope'))

let falhas = 0
const ok = (cond, msg) => {
  console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`)
  if (!cond) falhas++
}
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// O teste da fase 1 do "adiar", como o plano o escreveu (trecho).
const teste =
  'Em `testar.mjs`, um bloco novo de testes de domínio de `adiarPrazo`, com os helpers `ok`/`lanca` (testar.mjs:19-30) e `hoje` SEMPRE passado: ' +
  'prazo 2026-11-20 com hoje 2026-11-06 + 3 → 2026-11-23 (C1); viradas: 2026-11-30+1=2026-12-01, 2026-12-31+1=2027-01-01, 2028-02-28+1=2028-02-29; ' +
  'prazo `01/09/2026` (molde de testar.mjs:1113) → `prazo inválido`; `0`, `-3`, `2,5`, `muitos` e `1e9` → `dias inválido`; `vencida()` do resultado falso. `npm test` verde.'

const citados = V.valoresCitadosNoTeste(teste)
ok(citados.includes('2026-12-01') && citados.includes('2028-02-29'), 'as datas do teste entram')
ok(citados.includes('1e9') && citados.includes('2,5') && citados.includes('muitos') && citados.includes('-3'), 'as entradas curtas entre crases entram')
ok(!citados.some((v) => /testar\.mjs|vencida\(\)|npm test|01\/09\/2026|prazo inválido|^ok$|ok\/lanca/.test(v)), 'arquivo, chamada, comando, texto com espaço, caminho e "ok" ficam de fora')
ok(!citados.includes('0'), 'um caractere só não é valor (casaria com qualquer diff)')

const diff = [
  'diff --git a/testar.mjs b/testar.mjs',
  '+++ b/testar.mjs',
  "+ok(adiarPrazo({ prazo: '2026-11-20', estado: 'aberta' }, 3, '2026-11-06').prazo === '2026-11-23')",
  "+for (const d of [0, '-3', '2,5', 'muitos']) lanca(() => adiarPrazo(t, d, hoje), 'dias inválido')",
  '-// 2026-12-01 numa linha removida não conta',
  "+const hoje = '2026-11-06'"
].join('\n')
const ausentes = V.valoresAusentesDoDiff(citados, diff)
ok(igual(ausentes.filter((v) => /^\d{4}-/.test(v)), ['2026-11-30', '2026-12-01', '2026-12-31', '2027-01-01', '2028-02-28', '2028-02-29']), 'as viradas que o dev não escreveu aparecem como ausentes (linha removida não conta)')
ok(ausentes.includes('1e9') && !ausentes.includes('muitos') && !ausentes.includes('2,5'), '1e9 falta; o que o diff tem não falta')

ok(V.avisoDeValoresAusentes([]) === null, 'nada faltando: sem aviso')
ok(/`1e9`/.test(V.avisoDeValoresAusentes(['1e9']) ?? ''), 'o aviso cita o valor entre crases')
ok(igual(V.valoresAusentesDoDiff([], diff), []), 'teste sem valor citado: nada a conferir')

// 06/11 (quarta atividade teste, `duplicar`): o `teste` dizia só "npm test passa"; os casos estavam na instrução.
const instrucao =
  'Acrescente em testar.mjs, junto dos casos de CLI, casos cobrindo: `duplicar 2` imprime a linha certa; `duplicar abc` escreve `erro: uso: tarefa duplicar <N>`; ' +
  '`duplicar 99` escreve `erro: não existe a tarefa 99`, sai 1; e a linha de uso impressa pelo comando sem argumentos contém `duplicar`.\n\nDepois rode npm test.'
const casos = V.casosDaInstrucao(instrucao)
ok(casos.length === 4 && casos[3].startsWith('e a linha de uso'), 'os casos da instrução saem um por item, até o fim do parágrafo', JSON.stringify(casos))
ok(igual(V.casosDaInstrucao('Faça o comando, sem lista de casos.'), []), 'instrução sem "cobrindo" não vira lista')
const deTudo = V.valoresCitadosNoTeste(V.textoParaValores('`npm test` passa com 0 falhas', instrucao))
ok(deTudo.includes('duplicar 2') === false && deTudo.includes('duplicar'), 'os valores incluem os da instrução (só os sem espaço, como no teste)', JSON.stringify(deTudo))
ok(/confira cada um no diff/.test(V.blocoDosCasosDaInstrucao(casos)) && V.blocoDosCasosDaInstrucao([]) === '', 'o bloco do pacote lista os casos; sem casos, nada')

// O gancho do dev importa estas duas pelo envelope.bundle.mjs.
ok(typeof E.valoresAusentesDoDiff === 'function' && typeof E.avisoDeValoresAusentes === 'function', 'o envelope exporta a conferência para o gancho do dev')

if (falhas) {
  console.log(`✗ ${falhas} falha(s)`)
  process.exit(1)
}
console.log('OK — valores do teste')
