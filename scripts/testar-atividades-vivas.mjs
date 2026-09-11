#!/usr/bin/env node
/**
 * TESTE SECO do mapa de atividades vivas (G.13, docs/G13-PALCO-NO-USO-REAL.md
 * §6) — `src/main/atividadesVivas.ts`.
 *
 * O que prova, em ordem:
 *  1. Os três estados vivos (spec, aguardando-ok, executando) entram no mapa.
 *  2. `null`, `registrada`, `concluida` e `cancelada` tiram o projeto do mapa
 *     (inclusive quando ele nunca esteve lá — remover é idempotente).
 *  3. Dois projetos convivem no mesmo mapa sem um apagar o outro.
 *  4. Atualizar o MESMO projeto substitui a entrada dele, não acumula.
 *  5. A lista sai ordenada por projeto, não pela ordem de chegada.
 *  6. `aplicarResumoAtividade` é pura: nunca muta o mapa recebido.
 *
 * Rode com `npm run test:atividades-vivas`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const DIST_TESTE = join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'atividades-vivas-'))

function bundlar(entrada, nome) {
  const outfile = join(dir, `${nome}.mjs`)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error' })
  return outfile
}

const { aplicarResumoAtividade, listaDeAtividadesVivas, MAPA_VAZIO } = await import(
  pathToFileURL(bundlar('src/main/atividadesVivas.ts', 'atividades-vivas')).href
)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

/** Um resumo mínimo, só com o que a régua de vivo/morto e a ordenação usam. */
function resumo(projeto, estado) {
  return { projeto, titulo: `atividade de ${projeto}`, estado, fases: [] }
}

console.log('\n1. Os três estados vivos entram no mapa')
for (const estado of ['spec', 'aguardando-ok', 'executando']) {
  const mapa = aplicarResumoAtividade(MAPA_VAZIO, 'dkt', resumo('dkt', estado))
  const lista = listaDeAtividadesVivas(mapa)
  ok(lista.length === 1 && lista[0].projeto === 'dkt' && lista[0].estado === estado, `estado "${estado}" fica no mapa`)
}

console.log('\n2. null/registrada/concluida/cancelada tiram do mapa')
for (const [rotulo, entrada] of [
  ['null', null],
  ['registrada', resumo('dkt', 'registrada')],
  ['concluida', resumo('dkt', 'concluida')],
  ['cancelada', resumo('dkt', 'cancelada')]
]) {
  const comAtividade = aplicarResumoAtividade(MAPA_VAZIO, 'dkt', resumo('dkt', 'executando'))
  const depois = aplicarResumoAtividade(comAtividade, 'dkt', entrada)
  ok(listaDeAtividadesVivas(depois).length === 0, `"${rotulo}" remove um projeto que estava vivo`)

  const semNunca = aplicarResumoAtividade(MAPA_VAZIO, 'dkt', entrada)
  ok(listaDeAtividadesVivas(semNunca).length === 0, `"${rotulo}" não adiciona quem nunca esteve lá (idempotente)`)
}

console.log('\n3. Dois projetos convivem')
{
  let mapa = aplicarResumoAtividade(MAPA_VAZIO, 'dkt', resumo('dkt', 'executando'))
  mapa = aplicarResumoAtividade(mapa, 'mikoshi', resumo('mikoshi', 'spec'))
  const lista = listaDeAtividadesVivas(mapa)
  ok(lista.length === 2, 'os dois aparecem na lista')
  ok(
    lista.some((r) => r.projeto === 'dkt' && r.estado === 'executando') &&
      lista.some((r) => r.projeto === 'mikoshi' && r.estado === 'spec'),
    'cada um com o próprio estado, nenhum apagou o outro'
  )
}

console.log('\n4. Atualizar o mesmo projeto substitui, não acumula')
{
  let mapa = aplicarResumoAtividade(MAPA_VAZIO, 'dkt', resumo('dkt', 'spec'))
  mapa = aplicarResumoAtividade(mapa, 'dkt', resumo('dkt', 'aguardando-ok'))
  mapa = aplicarResumoAtividade(mapa, 'dkt', resumo('dkt', 'executando'))
  const lista = listaDeAtividadesVivas(mapa)
  ok(lista.length === 1 && lista[0].estado === 'executando', 'só a última entrada de "dkt" sobrevive')
}

console.log('\n5. A lista sai ordenada por projeto')
{
  let mapa = aplicarResumoAtividade(MAPA_VAZIO, 'zeta', resumo('zeta', 'executando'))
  mapa = aplicarResumoAtividade(mapa, 'alfa', resumo('alfa', 'spec'))
  mapa = aplicarResumoAtividade(mapa, 'meio', resumo('meio', 'aguardando-ok'))
  const lista = listaDeAtividadesVivas(mapa)
  ok(
    lista.map((r) => r.projeto).join(',') === 'alfa,meio,zeta',
    `ordem alfabética por projeto, não a de chegada: ${lista.map((r) => r.projeto).join(',')}`
  )
}

console.log('\n6. aplicarResumoAtividade é pura — nunca muta o mapa recebido')
{
  const original = aplicarResumoAtividade(MAPA_VAZIO, 'dkt', resumo('dkt', 'spec'))
  const tamanhoAntes = original.size
  const depois = aplicarResumoAtividade(original, 'dkt', resumo('dkt', 'concluida'))
  ok(original.size === tamanhoAntes && listaDeAtividadesVivas(original).length === 1, 'o mapa original continua com "dkt" vivo')
  ok(listaDeAtividadesVivas(depois).length === 0, 'o mapa novo, devolvido, é quem mudou')
  ok(depois !== original, 'são duas instâncias diferentes')

  const semNadaMuda = aplicarResumoAtividade(MAPA_VAZIO, 'dkt', resumo('dkt', 'spec'))
  ok(MAPA_VAZIO.size === 0, 'MAPA_VAZIO nunca é escrito por quem o usa como ponto de partida')
  ok(semNadaMuda.size === 1, 'o mapa vazio original não ganhou a entrada')
}

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
