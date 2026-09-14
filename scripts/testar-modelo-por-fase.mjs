#!/usr/bin/env node
/**
 * TESTE SECO do G.28 §3 E9 (docs/G28-EVOLUCAO-DO-FLUXO-DA-ARQUITETA.md §3,
 * "modelo por fase mecânico") — `modeloSugeridoParaFase`/`resolverModeloDaFase`
 * em `src/main/arquiteta.ts`. Puras: instrução e tentativa entrando, `{
 * modelo, motivo }` saindo — sem sessão, sem SDK, sem rede.
 *
 * O que prova, em ordem:
 *  1. Instrução que só cita arquivo `.md` → haiku, motivo menciona
 *     "só cita arquivo .md/.txt".
 *  2. Instrução que só cita arquivo `.txt` → haiku (mesma regra do `.md`).
 *  3. Instrução curta (< 400 caracteres) citando UM único arquivo de código
 *     → haiku, motivo menciona "menos de 400 caracteres e um único arquivo".
 *  4. Instrução LONGA (≥ 400 caracteres) citando um único arquivo de código
 *     → sonnet (o padrão — a regra do "curta" exige as DUAS condições).
 *  5. Instrução curta citando DOIS arquivos de código → sonnet (a regra do
 *     "um único arquivo" exige exatamente um).
 *  6. Instrução citando um arquivo `.md` E um `.js` juntos → sonnet (não é
 *     "só" documentação — a mistura não vira haiku).
 *  7. Instrução sem nenhum arquivo citado → sonnet (padrão; nenhuma das
 *     duas regras de haiku bate sem arquivo pra medir).
 *  8. 2ª tentativa de uma fase cuja base seria haiku (só `.md`) → sobe um
 *     degrau para sonnet, motivo menciona "2ª tentativa".
 *  9. 2ª tentativa de uma fase cuja base seria sonnet (padrão) → sobe para
 *     opus.
 *  10. 3ª tentativa continua subindo só até opus — não estoura o topo da
 *      escada (`MODELOS` tem só três degraus).
 *  11. `resolverModeloDaFase`: sem `modelo` pedido → usa a sugestão, sem
 *      aviso.
 *  12. `resolverModeloDaFase`: `modelo` pedido ACIMA do sugerido (opus onde
 *      a régua sugere sonnet) → usa o pedido, motivo diz "pedido pela
 *      Arquiteta, acima do sugerido", sem aviso.
 *  13. `resolverModeloDaFase`: `modelo` pedido ABAIXO do sugerido (haiku
 *      onde a régua sugere sonnet) → IGNORADO — mantém o sugerido, e o
 *      `aviso` diz que a descida não foi aceita.
 *  14. `resolverModeloDaFase`: `modelo` pedido IGUAL ao sugerido → usa o
 *      sugerido, motivo da sugestão original (nada a destacar), sem aviso.
 *
 * Rode com `npm run test:modelo-por-fase`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'modelo-por-fase-'))

function bundlar(entrada, nome) {
  const outfile = join(dir, `${nome}.mjs`)
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: ['@anthropic-ai/claude-agent-sdk', 'zod', ...EXTERNOS_DE_TESTE],
    outfile,
    logLevel: 'error'
  })
  return outfile
}

const { modeloSugeridoParaFase, resolverModeloDaFase } = await import(
  pathToFileURL(bundlar('src/main/arquiteta.ts', 'arquiteta')).href
)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

console.log('\n1. só cita `.md` → haiku')
{
  const r = modeloSugeridoParaFase(
    { instrucao: 'Em `docs/README.md`, acrescente um parágrafo curto explicando o comando novo.' },
    1
  )
  ok(r.modelo === 'claude-haiku-4-5', `modelo é haiku, veio "${r.modelo}"`)
  ok(r.motivo.includes('.md/.txt'), `motivo menciona .md/.txt, veio "${r.motivo}"`)
}

console.log('\n2. só cita `.txt` → haiku')
{
  const r = modeloSugeridoParaFase({ instrucao: 'Atualize `CHANGELOG.txt` com a linha da versão nova.' }, 1)
  ok(r.modelo === 'claude-haiku-4-5', `modelo é haiku, veio "${r.modelo}"`)
}

console.log('\n3. curta (< 400) e um único arquivo de código → haiku')
{
  const instrucao = 'Em `src/formatar.js`, exporte `listaPadrao(exibidas, todas)` que delega a `lista()`.'
  ok(instrucao.length < 400, 'fixture: instrução tem menos de 400 caracteres')
  const r = modeloSugeridoParaFase({ instrucao }, 1)
  ok(r.modelo === 'claude-haiku-4-5', `modelo é haiku, veio "${r.modelo}"`)
  ok(r.motivo.includes('400') && r.motivo.includes('único arquivo'), `motivo menciona o critério, veio "${r.motivo}"`)
}

console.log('\n4. LONGA (>= 400) e um único arquivo de código → sonnet (padrão)')
{
  const instrucao = `Em \`src/formatar.js\`, exporte \`listaPadrao(exibidas, todas)\`. ${'x'.repeat(400)}`
  ok(instrucao.length >= 400, 'fixture: instrução tem 400 caracteres ou mais')
  const r = modeloSugeridoParaFase({ instrucao }, 1)
  ok(r.modelo === 'claude-sonnet-5', `modelo é sonnet, veio "${r.modelo}"`)
}

console.log('\n5. curta e DOIS arquivos de código → sonnet (não é "um único")')
{
  const r = modeloSugeridoParaFase(
    { instrucao: 'Em `src/formatar.js` e `bin/tarefa.js`, ligue a função nova ao comando.' },
    1
  )
  ok(r.modelo === 'claude-sonnet-5', `modelo é sonnet, veio "${r.modelo}"`)
}

console.log('\n6. um `.md` E um `.js` juntos → sonnet (mistura não é "só documentação")')
{
  const r = modeloSugeridoParaFase(
    { instrucao: 'Em `docs/README.md` e `src/formatar.js`, documente e implemente a função nova.' },
    1
  )
  ok(r.modelo === 'claude-sonnet-5', `modelo é sonnet, veio "${r.modelo}"`)
}

console.log('\n7. nenhum arquivo citado → sonnet (padrão)')
{
  const r = modeloSugeridoParaFase({ instrucao: 'Investigue por que o teste está instável e relate a causa.' }, 1)
  ok(r.modelo === 'claude-sonnet-5', `modelo é sonnet, veio "${r.modelo}"`)
  ok(r.motivo.includes('padrão'), `motivo diz "padrão", veio "${r.motivo}"`)
}

console.log('\n8. 2ª tentativa de uma base haiku (só .md) → sobe para sonnet')
{
  const r = modeloSugeridoParaFase({ instrucao: 'Em `docs/README.md`, corrija o parágrafo do comando.' }, 2)
  ok(r.modelo === 'claude-sonnet-5', `modelo é sonnet, veio "${r.modelo}"`)
  ok(r.motivo.includes('2ª tentativa'), `motivo menciona a 2ª tentativa, veio "${r.motivo}"`)
}

console.log('\n9. 2ª tentativa de uma base sonnet (padrão) → sobe para opus')
{
  const r = modeloSugeridoParaFase({ instrucao: 'Investigue por que o teste está instável e relate a causa.' }, 2)
  ok(r.modelo === 'claude-opus-5', `modelo é opus, veio "${r.modelo}"`)
}

console.log('\n10. 3ª tentativa não estoura o topo da escada (fica em opus)')
{
  const r = modeloSugeridoParaFase({ instrucao: 'Investigue por que o teste está instável e relate a causa.' }, 3)
  ok(r.modelo === 'claude-opus-5', `modelo continua opus, veio "${r.modelo}"`)
}

console.log('\n11. resolverModeloDaFase sem `modelo` pedido → usa a sugestão, sem aviso')
{
  const r = resolverModeloDaFase('Investigue por que o teste está instável e relate a causa.', 1, undefined)
  ok(r.modelo === 'claude-sonnet-5', `modelo é o sugerido (sonnet), veio "${r.modelo}"`)
  ok(r.aviso === '', `sem aviso, veio "${r.aviso}"`)
}

console.log('\n12. resolverModeloDaFase com `modelo` ACIMA do sugerido → usa o pedido, sem aviso')
{
  const r = resolverModeloDaFase('Investigue por que o teste está instável e relate a causa.', 1, 'claude-opus-5')
  ok(r.modelo === 'claude-opus-5', `modelo é o pedido (opus), veio "${r.modelo}"`)
  ok(r.motivo.includes('acima do sugerido'), `motivo diz "acima do sugerido", veio "${r.motivo}"`)
  ok(r.aviso === '', `sem aviso — subir é permitido, veio "${r.aviso}"`)
}

console.log('\n13. resolverModeloDaFase com `modelo` ABAIXO do sugerido → ignorado, com aviso')
{
  const r = resolverModeloDaFase('Investigue por que o teste está instável e relate a causa.', 1, 'claude-haiku-4-5')
  ok(r.modelo === 'claude-sonnet-5', `mantém o sugerido (sonnet), veio "${r.modelo}"`)
  ok(r.aviso.includes('não é permitido'), `aviso diz que descer não é permitido, veio "${r.aviso}"`)
}

console.log('\n14. resolverModeloDaFase com `modelo` IGUAL ao sugerido → usa o sugerido, sem aviso')
{
  const r = resolverModeloDaFase('Investigue por que o teste está instável e relate a causa.', 1, 'claude-sonnet-5')
  ok(r.modelo === 'claude-sonnet-5', `modelo é sonnet, veio "${r.modelo}"`)
  ok(r.aviso === '', `sem aviso, veio "${r.aviso}"`)
}

console.log('\n15. G.25 §11 — instrução REAL da fase 3 de docs/exemplos/PLAN-laboratorio-renomear.md → haiku')
{
  // Copiada do PLAN: cita `README.md` fora de qualquer exemplo de comando
  // (deve contar) e `bin/tarefa.js` só DENTRO de um exemplo `node ...`
  // entre crases (não deve contar) — antes desta rodada, o `bin/tarefa.js`
  // do exemplo contava como segundo arquivo "tocado" e a fase caía para
  // sonnet mesmo sendo, de fato, só uma edição de documentação.
  const instrucao =
    'em `README.md`, acrescente `node bin/tarefa.js renomear 1 "comprar pão integral"` à lista de "Rodar", logo depois de `reabrir 1`, e um parágrafo curto no tom dos existentes: `renomear N <novo título>` troca o título mantendo número, estado, prazo, prioridade e dependência; funciona em tarefa fechada também; título vazio é recusado com `erro: tarefa precisa de título` e código 1. Nada mais muda no arquivo.'
  const r = modeloSugeridoParaFase({ instrucao }, 1)
  ok(r.modelo === 'claude-haiku-4-5', `modelo é haiku (só README.md conta fora do exemplo de comando), veio "${r.modelo}"`)
  ok(r.motivo.includes('.md/.txt'), `motivo menciona .md/.txt, veio "${r.motivo}"`)
}

console.log('\n16. exemplo de comando `git diff --stat` sozinho, sem arquivo real citado → sonnet (padrão, zero arquivo tocado)')
{
  const r = modeloSugeridoParaFase(
    { instrucao: 'Rode `git diff --stat` para conferir o que mudou e relate se bateu com o esperado.' },
    1
  )
  ok(r.modelo === 'claude-sonnet-5', `modelo é sonnet (nenhum arquivo tocado, só o comando de exemplo), veio "${r.modelo}"`)
  ok(r.motivo.includes('padrão'), `motivo diz "padrão", veio "${r.motivo}"`)
}

console.log('\n17. `npm test` OU `grep -n foo src/x.js` como exemplo não conta como arquivo, mas o MESMO arquivo citado fora do exemplo continua contando')
{
  const r = modeloSugeridoParaFase(
    {
      instrucao:
        'Em `src/formatar.js`, corrija o bug relatado. Depois rode `npm test` e confirme com `grep -n formatar src/formatar.js` que a função aparece.'
    },
    1
  )
  ok(r.modelo === 'claude-haiku-4-5', `modelo é haiku (um único arquivo de código, curto) — arquivo fora do exemplo ainda conta, veio "${r.modelo}"`)
}

rmSync(DIST_TESTE, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
