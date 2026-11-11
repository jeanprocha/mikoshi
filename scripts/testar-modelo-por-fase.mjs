#!/usr/bin/env node
/**
 * TESTE SECO da régua do modelo do dev de fase — `modeloSugeridoParaFase`/`resolverModeloDaFase` em `src/main/arquiteta.ts`.
 * Puras: instrução e tentativa entrando, `{ modelo, motivo }` saindo — sem sessão, sem SDK, sem rede.
 *
 * 08/11 (6.4 da REIN; decisão do Jean: o que importa é tempo, com a mesma qualidade): TODA fase começa no Haiku 5.5 — o dev que executa
 * e pergunta. A régua antiga ("curta e de um arquivo" no Haiku 4.5, o resto no Sonnet) saiu: medido repetindo os pedidos reais da 6.4,
 * o Haiku 5.5 fechou a DEV 9 em 46-61 s (Sonnet 85-118 s, Haiku 4.5 155 s) e parou com a DÚVIDA certa nas DEV 7 e 3 em 22 e 28 s.
 *
 * O que prova:
 *  1. qualquer instrução (curta, longa, com um, dois ou nenhum arquivo) → Haiku 5.5 na 1ª tentativa;
 *  2. a 2ª tentativa (teste vermelho) sobe um degrau: Sonnet; a 3ª não passa do degrau seguinte;
 *  3. `resolverModeloDaFase`: sem pedido usa a sugestão; pedido acima (Sonnet, Opus) vale; pedido igual vale; o Haiku 4.5 não é mais
 *     degrau da escada (o schema de `executar_fase` o recusa).
 *
 * Rode com `npm run test:modelo-por-fase`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'modelo-por-fase-'))

function bundlar(entrada, nome) {
  const outfile = join(dir, `${nome}.mjs`)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
  return outfile
}

const { modeloSugeridoParaFase, resolverModeloDaFase } = await import(pathToFileURL(bundlar('src/main/arquiteta.ts', 'arquiteta')).href)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

const CURTA_UM_ARQUIVO = 'Em `src/formatar.js`, exporte `listaPadrao(exibidas, todas)` que delega a `lista()`.'
const LONGA = `Em \`src/formatar.js\` e \`bin/tarefa.js\`, ligue a função nova ao comando. ${'x'.repeat(600)}`
const SEM_ARQUIVO = 'Investigue por que o teste está instável e relate a causa.'

console.log('\n1. toda fase começa no Haiku 5.5')
for (const [nome, instrucao] of [
  ['curta, um arquivo', CURTA_UM_ARQUIVO],
  ['longa, dois arquivos', LONGA],
  ['sem arquivo citado', SEM_ARQUIVO],
  ['documentação curta', 'Em `docs/README.md`, acrescente um parágrafo curto explicando o comando novo.']
]) {
  const r = modeloSugeridoParaFase({ instrucao }, 1)
  ok(r.modelo === 'claude-haiku-5-5' && r.motivo.includes('Haiku 5.5'), `${nome}: Haiku 5.5, veio "${r.modelo}" (${r.motivo})`)
}

console.log('\n2. a 2ª tentativa sobe um degrau; a 3ª não passa dele')
{
  const r2 = modeloSugeridoParaFase({ instrucao: LONGA }, 2)
  ok(r2.modelo === 'claude-sonnet-5-5' && r2.motivo.includes('2ª tentativa'), `2ª tentativa: Sonnet, veio "${r2.modelo}"`)
  ok(modeloSugeridoParaFase({ instrucao: CURTA_UM_ARQUIVO }, 3).modelo === 'claude-sonnet-5-5', 'a 3ª, a partir da mesma base, fica no degrau seguinte')
}

console.log('\n3. resolverModeloDaFase')
{
  const r = resolverModeloDaFase(SEM_ARQUIVO, 1, undefined)
  ok(r.modelo === 'claude-haiku-5-5' && r.aviso === '', `sem pedido: a sugestão, sem aviso (veio "${r.modelo}")`)
  const s = resolverModeloDaFase(SEM_ARQUIVO, 1, 'claude-sonnet-5-5')
  ok(s.modelo === 'claude-sonnet-5-5' && s.motivo.includes('acima do sugerido') && s.aviso === '', 'pedido de Sonnet (acima): vale, sem aviso')
  ok(resolverModeloDaFase(SEM_ARQUIVO, 1, 'claude-opus-5-5').modelo === 'claude-opus-5-5', 'pedido de Opus (acima): vale')
  const h = resolverModeloDaFase(SEM_ARQUIVO, 1, 'claude-haiku-5-5')
  ok(h.modelo === 'claude-haiku-5-5' && h.aviso === '', 'pedido igual ao sugerido: vale, sem aviso')
  const d = resolverModeloDaFase(SEM_ARQUIVO, 2, 'claude-haiku-5-5')
  ok(d.modelo === 'claude-sonnet-5-5' && d.aviso.includes('não é permitido'), 'na 2ª tentativa, pedir Haiku (abaixo do Sonnet sugerido): ignorado, com aviso')
}

rmSync(DIST_TESTE, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
