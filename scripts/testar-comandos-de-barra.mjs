#!/usr/bin/env node
/**
 * TESTE SECO dos comandos de barra do campo de digitar (G.20 §4,
 * docs/G20-AJUSTES-DE-INTERFACE.md §4) — `src/main/comandosDeBarra.ts`,
 * `interpretarComando`. Pura, sem Electron nem SSH: só a interpretação do
 * texto contra o `ctx` que `index.ts` monta (`ctxComandos()`).
 *
 * O que prova, em ordem:
 *  1. Texto que não começa com `/` devolve `null` (não é comando).
 *  2. `/xyz` (comando desconhecido) devolve `{ tipo: 'desconhecido', nome: 'xyz' }`.
 *  3. `/` sozinho (sem nome nenhum) também é `desconhecido`, com `nome: ''`.
 *  4. `/arquiteta` é reconhecido case-insensitive (`/Arquiteta`, `/ARQUITETA`).
 *  5. Apelido explícito (primeira palavra bate com um projeto registrado):
 *     vira `apelido`, o resto vira `pergunta`.
 *  6. Apelido explícito em outra caixa (`DKT`) ainda casa (case-insensitive
 *     contra `ctx.apelidos`, que são sempre slugs minúsculos).
 *  7. Primeira palavra que NÃO é um projeto registrado: fica na pergunta
 *     inteira, e a inferência decide o apelido.
 *  8. Inferência, na ordem do §4: apelido do foco (quando ele é um projeto)
 *     vence atividade viva única, que vence projeto remoto único.
 *  9. Foco presente mas não é um projeto registrado (categoria qualquer):
 *     pula para o próximo critério.
 *  10. Duas atividades vivas (ambíguo): pula para projeto remoto único.
 *  11. Sem nenhum jeito de inferir (G.20 §7): `apelido: null` — modo geral —,
 *      pergunta preservada, sem `motivoSemProjeto` (o campo não existe mais).
 *  12. Pergunta vazia com apelido resolvido: `perguntaVazia: true`.
 *  13. `/arquiteta` sozinho, sem projeto pra inferir: `apelido: null` E
 *      `perguntaVazia` juntos (G.20 §7 — modo geral com pergunta vazia).
 *  14. Pergunta com espaço/quebra de linha extra nas pontas: só as pontas são
 *      cortadas, o meio (inclusive quebras de linha) fica intacto.
 *
 * Rode com `npm run test:comandos-de-barra`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'comandos-de-barra-'))

function bundlar(entrada, nome) {
  const outfile = join(dir, `${nome}.mjs`)
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: EXTERNOS_DE_TESTE,
    outfile,
    logLevel: 'error'
  })
  return outfile
}

const { interpretarComando } = await import(
  pathToFileURL(bundlar('src/main/comandosDeBarra.ts', 'comandos-de-barra')).href
)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

/** Um `ctx` vazio por padrão — cada caso sobrescreve só o que importa. */
function ctx(extra = {}) {
  return {
    apelidos: [],
    apelidoDoFoco: null,
    apelidosComAtividadeViva: [],
    apelidosRemotos: [],
    ...extra
  }
}

console.log('\n1. não começa com "/" → null')
{
  ok(interpretarComando('oi, tudo bem?', ctx()) === null, 'texto comum devolve null')
  ok(interpretarComando('', ctx()) === null, 'string vazia devolve null')
}

console.log('\n2. comando desconhecido')
{
  const r = interpretarComando('/xyz alguma coisa', ctx())
  ok(r?.tipo === 'desconhecido', 'tipo é "desconhecido"')
  ok(r?.nome === 'xyz', `nome é "xyz", veio "${r?.nome}"`)
}

console.log('\n3. "/" sozinho → desconhecido, nome vazio')
{
  const r = interpretarComando('/', ctx())
  ok(r?.tipo === 'desconhecido', 'tipo é "desconhecido"')
  ok(r?.nome === '', `nome é "" , veio "${r?.nome}"`)
}

console.log('\n4. /arquiteta case-insensitive')
{
  for (const texto of ['/arquiteta dkt oi', '/Arquiteta dkt oi', '/ARQUITETA dkt oi']) {
    const r = interpretarComando(texto, ctx({ apelidos: ['dkt'] }))
    ok(r?.tipo === 'arquiteta' && r.apelido === 'dkt', `"${texto}" reconhece o comando (apelido dkt)`)
  }
}

console.log('\n5. apelido explícito — primeira palavra bate com um projeto registrado')
{
  const r = interpretarComando('/arquiteta dkt revise o commit de ontem', ctx({ apelidos: ['dkt', 'outro'] }))
  ok(r?.tipo === 'arquiteta', 'tipo arquiteta')
  ok(r?.apelido === 'dkt', `apelido "dkt", veio "${r?.apelido}"`)
  ok(r?.pergunta === 'revise o commit de ontem', `pergunta sem o apelido, veio "${r?.pergunta}"`)
}

console.log('\n6. apelido explícito em outra caixa ainda casa (ctx.apelidos é sempre minúsculo)')
{
  const r = interpretarComando('/arquiteta DKT como está a fila?', ctx({ apelidos: ['dkt'] }))
  ok(r?.apelido === 'dkt', `"DKT" digitado resolve para o slug "dkt", veio "${r?.apelido}"`)
  ok(r?.pergunta === 'como está a fila?', `pergunta preservada, veio "${r?.pergunta}"`)
}

console.log('\n7. primeira palavra NÃO é projeto registrado → fica na pergunta, inferência decide o apelido')
{
  const r = interpretarComando('/arquiteta explique o commit de ontem', ctx({ apelidos: ['dkt'], apelidosRemotos: ['dkt'] }))
  ok(r?.apelido === 'dkt', `apelido inferido "dkt" (único remoto), veio "${r?.apelido}"`)
  ok(
    r?.pergunta === 'explique o commit de ontem',
    `pergunta inteira preservada (nada foi "comido" como apelido), veio "${r?.pergunta}"`
  )
}

console.log('\n8. inferência — foco (quando é projeto) vence atividade viva única, que vence remoto único')
{
  const base = { apelidos: ['dkt', 'outro', 'terceiro'] }

  const porFoco = interpretarComando('/arquiteta o que falta?', {
    ...ctx(base),
    apelidoDoFoco: 'outro',
    apelidosComAtividadeViva: ['terceiro'],
    apelidosRemotos: ['dkt']
  })
  ok(porFoco?.apelido === 'outro', `foco vence quando ele é um projeto registrado, veio "${porFoco?.apelido}"`)

  const porAtividadeViva = interpretarComando('/arquiteta o que falta?', {
    ...ctx(base),
    apelidoDoFoco: null,
    apelidosComAtividadeViva: ['terceiro'],
    apelidosRemotos: ['dkt']
  })
  ok(
    porAtividadeViva?.apelido === 'terceiro',
    `sem foco, a única atividade viva vence o remoto único, veio "${porAtividadeViva?.apelido}"`
  )

  const porRemotoUnico = interpretarComando('/arquiteta o que falta?', {
    ...ctx(base),
    apelidoDoFoco: null,
    apelidosComAtividadeViva: [],
    apelidosRemotos: ['dkt']
  })
  ok(
    porRemotoUnico?.apelido === 'dkt',
    `sem foco nem atividade viva, o único projeto remoto resolve, veio "${porRemotoUnico?.apelido}"`
  )
}

console.log('\n9. foco presente mas NÃO é um projeto registrado — pula para o próximo critério')
{
  const r = interpretarComando('/arquiteta o que falta?', {
    ...ctx({ apelidos: ['dkt'] }),
    apelidoDoFoco: 'uma-categoria-qualquer-de-assunto',
    apelidosComAtividadeViva: [],
    apelidosRemotos: ['dkt']
  })
  ok(r?.apelido === 'dkt', `foco que não é projeto é ignorado, cai no remoto único, veio "${r?.apelido}"`)
}

console.log('\n10. duas atividades vivas (ambíguo) — pula para projeto remoto único')
{
  const r = interpretarComando('/arquiteta o que falta?', {
    ...ctx({ apelidos: ['dkt', 'outro'] }),
    apelidosComAtividadeViva: ['dkt', 'outro'],
    apelidosRemotos: ['dkt']
  })
  ok(r?.apelido === 'dkt', `duas atividades vivas não resolve sozinho, cai no remoto único, veio "${r?.apelido}"`)
}

console.log('\n11. sem nenhum jeito de inferir → apelido null (G.20 §7: modo geral), pergunta preservada')
{
  const r = interpretarComando('/arquiteta o que falta?', ctx({ apelidos: ['dkt', 'outro'] }))
  ok(r?.tipo === 'arquiteta', 'tipo arquiteta mesmo sem projeto')
  ok(r?.apelido === null, `apelido null, veio "${r?.apelido}"`)
  ok(!('motivoSemProjeto' in (r ?? {})), 'motivoSemProjeto não existe mais no resultado')
  ok(r?.pergunta === 'o que falta?', `pergunta preservada, veio "${r?.pergunta}"`)
  ok(!r?.perguntaVazia, 'perguntaVazia ausente (a pergunta em si não está vazia)')
}

console.log('\n12. pergunta vazia com apelido resolvido → perguntaVazia: true')
{
  const r = interpretarComando('/arquiteta dkt', ctx({ apelidos: ['dkt'] }))
  ok(r?.apelido === 'dkt', 'apelido explícito resolvido mesmo sem pergunta')
  ok(r?.perguntaVazia === true, 'perguntaVazia é true')
  ok(r?.pergunta === '', `pergunta é string vazia, veio "${r?.pergunta}"`)
}

console.log('\n13. "/arquiteta" sozinho, sem projeto pra inferir → apelido null (modo geral) E perguntaVazia juntos')
{
  const r = interpretarComando('/arquiteta', ctx({ apelidos: ['dkt', 'outro'] }))
  ok(r?.apelido === null, 'apelido null')
  ok(!('motivoSemProjeto' in (r ?? {})), 'motivoSemProjeto não existe mais no resultado')
  ok(r?.perguntaVazia === true, 'perguntaVazia também true')
}

console.log('\n14. espaço/quebra de linha nas pontas: só as pontas cortam, o meio fica intacto')
{
  const r = interpretarComando('/arquiteta dkt   linha um\nlinha dois   ', ctx({ apelidos: ['dkt'] }))
  ok(r?.apelido === 'dkt', 'apelido resolvido')
  ok(
    r?.pergunta === 'linha um\nlinha dois',
    `pergunta com a quebra de linha do meio preservada, veio "${JSON.stringify(r?.pergunta)}"`
  )
}

rmSync(DIST_TESTE, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
