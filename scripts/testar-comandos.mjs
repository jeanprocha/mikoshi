#!/usr/bin/env node
/**
 * TESTE SECO de `sugestoes`/`completar` (G.20 §4,
 * docs/G20-AJUSTES-DE-INTERFACE.md §4; G.21,
 * docs/G21-EXEC-SPEC-E-PLAN.md §1.5) —
 * `src/renderer/src/components/comandos.ts`. Só a lógica PURA: sem React,
 * sem DOM (o molde é `testar-vitrine.mjs` — esbuild bundla o módulo `.ts`
 * puro para node/esm).
 *
 * Registrado em `package.json` como `test:comandos`.
 *
 * Rode direto com `node scripts/testar-comandos.mjs`, ou `npm run test:comandos`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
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
  ok(
    r?.itens.length === COMANDOS.length,
    "'/' → todos os comandos (arquiteta, exec-spec, exec-plan)"
  )
}
{
  const r = sugestoes('/a', APELIDOS)
  ok(r?.nivel === 'comando' && r.itens[0]?.nome === 'arquiteta', "'/a' → filtra para arquiteta")
}
{
  const r = sugestoes('/ARQ', APELIDOS)
  ok(
    r?.nivel === 'comando' && r.itens.length === 1,
    "'/ARQ' (maiúsculo) → filtra sem diferenciar caixa"
  )
}
ok(sugestoes('/xyz', APELIDOS) === null, "'/xyz' (nenhum comando bate) → null")
{
  const r = sugestoes('/arquiteta', APELIDOS)
  ok(
    r?.nivel === 'comando',
    "'/arquiteta' sem espaço ainda → nível comando (ainda pode estar digitando o nome)"
  )
}

console.log('\n2b. G.21 — /exec-spec e /exec-plan, e o filtro por prefixo entre os dois')
{
  const r = sugestoes('/e', APELIDOS)
  ok(
    r?.nivel === 'comando' &&
      r.itens.length === 2 &&
      r.itens.every((c) => c.nome.startsWith('exec')),
    "'/e' → mostra os dois exec (exec-spec, exec-plan)"
  )
}
{
  const r = sugestoes('/ex', APELIDOS)
  ok(
    r?.nivel === 'comando' &&
      r.itens.length === 2 &&
      r.itens.every((c) => c.nome.startsWith('exec')),
    "'/ex' → idem, mostra os dois exec"
  )
}
{
  const r = sugestoes('/exec-s', APELIDOS)
  ok(
    r?.nivel === 'comando' && r.itens.length === 1 && r.itens[0]?.nome === 'exec-spec',
    "'/exec-s' → filtra só exec-spec"
  )
}
{
  const r = sugestoes('/exec-p', APELIDOS)
  ok(
    r?.nivel === 'comando' && r.itens.length === 1 && r.itens[0]?.nome === 'exec-plan',
    "'/exec-p' → filtra só exec-plan"
  )
}
{
  const r = sugestoes('/a', APELIDOS)
  ok(
    r?.nivel === 'comando' && r.itens.length === 1 && r.itens[0]?.nome === 'arquiteta',
    "'/a' → só arquiteta (exec-spec/exec-plan não começam com 'a')"
  )
}
{
  // Nível apelido para os comandos novos — mesmo caminho genérico do /arquiteta.
  const r = sugestoes('/exec-spec dk', APELIDOS)
  ok(
    r?.nivel === 'apelido' && r.itens.length === 1 && r.itens[0] === 'dkt',
    "'/exec-spec dk' → nível apelido, filtra para dkt (mesmo comportamento do /arquiteta)"
  )
}
{
  const r = sugestoes('/exec-plan ', APELIDOS)
  ok(
    r?.nivel === 'apelido' && r.itens.length === APELIDOS.length,
    "'/exec-plan ' → nível apelido, todos os apelidos"
  )
}

console.log('\n3. nível apelido — depois de "/arquiteta "')
{
  const r = sugestoes('/arquiteta ', APELIDOS)
  ok(
    r?.nivel === 'apelido' && r.itens.length === APELIDOS.length,
    "'/arquiteta ' → todos os apelidos"
  )
}
{
  const r = sugestoes('/arquiteta dk', APELIDOS)
  ok(
    r?.nivel === 'apelido' && r.itens.length === 1 && r.itens[0] === 'dkt',
    "'/arquiteta dk' → filtra para dkt"
  )
}
{
  const r = sugestoes('/arquiteta LAB', APELIDOS)
  ok(
    r?.nivel === 'apelido' && r.itens[0] === 'laboratorio',
    "'/arquiteta LAB' → filtra sem diferenciar caixa"
  )
}
ok(sugestoes('/arquiteta xyz', APELIDOS) === null, "'/arquiteta xyz' (nenhum apelido bate) → null")
ok(sugestoes('/arquiteta ', []) === null, 'sem projeto nenhum registrado → null (nada para listar)')

console.log('\n4. o cursor "passou" o apelido — fecha')
ok(
  sugestoes('/arquiteta dkt ', APELIDOS) === null,
  "'/arquiteta dkt ' (espaço depois do apelido) → null"
)
ok(
  sugestoes('/arquiteta dkt como funciona o cache?', APELIDOS) === null,
  "'/arquiteta dkt <pergunta>' → null"
)
ok(sugestoes('/xyz dkt algo', APELIDOS) === null, 'comando desconhecido + resto → null')

console.log('\n5. completar')
ok(completar('/', COMANDOS[0]) === '/arquiteta ', "completar nível comando → '/arquiteta '")
ok(
  completar('/arq', COMANDOS[0]) === '/arquiteta ',
  'completar com rascunho parcial → mesmo resultado'
)
ok(
  completar('/arquiteta dk', 'dkt') === '/arquiteta dkt ',
  "completar nível apelido → '/arquiteta dkt '"
)
ok(
  completar('/arquiteta ', 'laboratorio') === '/arquiteta laboratorio ',
  'completar apelido diferente → preserva o nome do comando já digitado'
)

console.log('\n6. G.21 — rascunho com quebra de linha → sugestoes devolve null')
ok(
  sugestoes('/arquiteta dkt\nalgo', APELIDOS) === null,
  "'/arquiteta dkt\\nalgo' → null (quebra de linha depois do apelido)"
)
ok(
  sugestoes('/exec-spec dkt\n# Título\n\n## Objetivo\n…', APELIDOS) === null,
  'colar um SPEC.md inteiro abaixo de /exec-spec dkt → null (o menu não fica por cima do campo)'
)
ok(sugestoes('/exec-spec\ndkt', APELIDOS) === null, 'quebra de linha logo depois do comando → null')
ok(sugestoes('/e\n', APELIDOS) === null, "'/e\\n' (só a quebra, sem mais nada) → null")
ok(sugestoes('/\n', APELIDOS) === null, "'/\\n' → null")
ok(
  sugestoes('/arquiteta dkt', APELIDOS) !== null,
  'sanity: sem quebra de linha o mesmo rascunho continua abrindo o menu normalmente'
)

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
