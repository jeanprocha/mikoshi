#!/usr/bin/env node
/**
 * TESTE SECO de `sugestoes`/`completar` (G.20 §4,
 * docs/G20-AJUSTES-DE-INTERFACE.md §4) —
 * `src/renderer/src/components/comandos.ts`. Só a lógica PURA: sem React,
 * sem DOM (o molde é `testar-vitrine.mjs` — esbuild bundla o módulo `.ts`
 * puro para node/esm).
 *
 * NÃO registrado em `package.json` nesta rodada (território de outro
 * agente, em uso ao mesmo tempo) — falta a linha:
 *   "test:comandos": "node scripts/testar-comandos.mjs",
 *
 * Rode direto com `node scripts/testar-comandos.mjs`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const DIST_TESTE = join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'comandos-'))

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

const { COMANDOS, sugestoes, completar } = await import(
  pathToFileURL(bundlar('src/renderer/src/components/comandos.ts', 'comandos')).href
)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

const APELIDOS = ['dkt', 'laboratorio']

console.log('\n1. rascunho sem "/" — nunca abre')
ok(sugestoes('', APELIDOS) === null, 'rascunho vazio → null')
ok(sugestoes('oi Mikoshi', APELIDOS) === null, 'texto normal → null')
ok(sugestoes('  /arquiteta', APELIDOS) === null, 'espaço antes da barra → null (só o começo)')

console.log('\n2. nível comando — só a barra, ou a barra + nome parcial')
{
  const r = sugestoes('/', APELIDOS)
  ok(r?.nivel === 'comando', "'/' → nível comando")
  ok(r?.itens.length === COMANDOS.length, "'/' → todos os comandos (só 1 por hora)")
}
{
  const r = sugestoes('/a', APELIDOS)
  ok(r?.nivel === 'comando' && r.itens[0]?.nome === 'arquiteta', "'/a' → filtra para arquiteta")
}
{
  const r = sugestoes('/ARQ', APELIDOS)
  ok(r?.nivel === 'comando' && r.itens.length === 1, "'/ARQ' (maiúsculo) → filtra sem diferenciar caixa")
}
ok(sugestoes('/xyz', APELIDOS) === null, "'/xyz' (nenhum comando bate) → null")
{
  const r = sugestoes('/arquiteta', APELIDOS)
  ok(r?.nivel === 'comando', "'/arquiteta' sem espaço ainda → nível comando (ainda pode estar digitando o nome)")
}

console.log('\n3. nível apelido — depois de "/arquiteta "')
{
  const r = sugestoes('/arquiteta ', APELIDOS)
  ok(r?.nivel === 'apelido' && r.itens.length === APELIDOS.length, "'/arquiteta ' → todos os apelidos")
}
{
  const r = sugestoes('/arquiteta dk', APELIDOS)
  ok(r?.nivel === 'apelido' && r.itens.length === 1 && r.itens[0] === 'dkt', "'/arquiteta dk' → filtra para dkt")
}
{
  const r = sugestoes('/arquiteta LAB', APELIDOS)
  ok(r?.nivel === 'apelido' && r.itens[0] === 'laboratorio', "'/arquiteta LAB' → filtra sem diferenciar caixa")
}
ok(sugestoes('/arquiteta xyz', APELIDOS) === null, "'/arquiteta xyz' (nenhum apelido bate) → null")
ok(sugestoes('/arquiteta ', []) === null, "sem projeto nenhum registrado → null (nada para listar)")

console.log('\n4. o cursor "passou" o apelido — fecha')
ok(sugestoes('/arquiteta dkt ', APELIDOS) === null, "'/arquiteta dkt ' (espaço depois do apelido) → null")
ok(
  sugestoes('/arquiteta dkt como funciona o cache?', APELIDOS) === null,
  "'/arquiteta dkt <pergunta>' → null"
)
ok(sugestoes('/xyz dkt algo', APELIDOS) === null, "comando desconhecido + resto → null")

console.log('\n5. completar')
ok(completar('/', COMANDOS[0]) === '/arquiteta ', "completar nível comando → '/arquiteta '")
ok(completar('/arq', COMANDOS[0]) === '/arquiteta ', "completar com rascunho parcial → mesmo resultado")
ok(completar('/arquiteta dk', 'dkt') === '/arquiteta dkt ', "completar nível apelido → '/arquiteta dkt '")
ok(
  completar('/arquiteta ', 'laboratorio') === '/arquiteta laboratorio ',
  'completar apelido diferente → preserva o nome do comando já digitado'
)

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
