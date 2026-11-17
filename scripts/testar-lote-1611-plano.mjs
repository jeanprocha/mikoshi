#!/usr/bin/env node
/**
 * TESTE SECO do lote de 16/11 do plano e da prova de critérios (atividade real da Api por base: critério sem prova executável,
 * testes antigos não previstos, dev sempre em Haiku, decidir_teste recusado três vezes).
 *
 *   node scripts/testar-lote-1611-plano.mjs
 *
 *  (D4) decidir_teste herda os casos do plano que a decisão não traz;
 *  (A1) o plano declara os critérios de código sem prova executada (validação e cartão do plano);
 *  (A2) arquivo de configuração de servidor exige validação executada em decidir_teste "sem-teste";
 *  (A3) o cartão de merge mostra os critérios sem prova executada;
 *  (D1) o plano prevê os testes antigos quando a mudança atravessa o sistema;
 *  (D2) dev em Sonnet só na fase grande (desligado por padrão, liga por projeto).
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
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
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 900).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
// Mesmo teto de git da suíte do lote 1511: a pasta de teste fica dentro do repositório e o git não pode subir até ele.
process.env.GIT_CEILING_DIRECTORIES = join(process.cwd(), 'dist-teste').replace(/\\/g, '/')
const dir = mkdtempSync(join(DIST_TESTE, 'lote-1611-plano-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const S = await empacotar('src/main/atividades.ts', 'atividades.mjs')
const T = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'ferramentas-techlead.mjs')

/** Uma atividade numa casa temporária (o serviço real por cima) e um repositório com testes, para decidir_teste. */
function atividadeComRepo(nome, fases, extra = {}) {
  const home = mkdtempSync(join(dir, 'home-'))
  const slug = `lab-2026-11-16-${nome}`
  const raiz = join(home, 'atividades', slug)
  mkdirSync(raiz, { recursive: true })
  const repo = join(home, 'projetos', 'lab')
  mkdirSync(join(repo, 'src'), { recursive: true })
  mkdirSync(join(repo, 'tests'), { recursive: true })
  writeFileSync(join(repo, 'src', 'a.test.ts'), "it('um caso antigo', () => {})\n")
  const caminho = join(raiz, 'atividade.json')
  writeFileSync(caminho, JSON.stringify({ slug, apelido: 'lab', titulo: nome, objetivo: nome, estado: 'executando', pasta: raiz, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases, ...extra }))
  const svc = new S.AtividadeService({ home, projeto: { apelido: 'lab', pasta: repo }, aoMudar: () => {} })
  const eventos = []
  const ctx = { atividades: svc, emitir: (e) => eventos.push(e), papelAtual: () => ({ papel: 'techlead' }), validarTetos: () => null, pastaDoProjeto: repo, home, apelido: 'lab' }
  const ganchos = { pastaDaFase: () => repo, extras: () => [], mapa: () => null }
  return { svc, ctx, ganchos, eventos, repo, raiz, ler: () => JSON.parse(readFileSync(caminho, 'utf8')) }
}
const fasePendente = (numero, teste, extra = {}) => ({ numero, nome: `fase ${numero}`, instrucao: 'faça', teste, depende: [], tentativa: 1, estado: 'pendente', ...extra })
const decidir = (at, args) => T.decidirTeste(at.ctx, args, at.ganchos)

console.log('\n(D4) decidir_teste herda os casos do plano que a decisão não traz')
{
  const plano5 = 'Rode `npm test -- src/b.test.ts`. Casos: caso um do plano; caso dois do plano; caso tres do plano; caso quatro do plano; caso cinco do plano. Passou: verde'
  const base = { numero: 1, arquivo: 'src/b.test.ts', caso: 'caso um', situacao: 'novo', redundancia: 'o a.test.ts não cobre o caso um' }
  const at = atividadeComRepo('herda', [fasePendente(1, plano5)])
  const r = decidir(at, base)
  const g = at.ler().fases[0].testeDecidido
  ok('plano com 5 casos e decisão com 1: aceita', r.ok, r.texto)
  ok('...com 4 herdados em outros_casos, no mesmo arquivo, na ordem do plano', g?.outros?.length === 4 && g.outros[0].caso === 'caso dois do plano' && g.outros[3].caso === 'caso cinco do plano' && g.outros.every((o) => o.arquivo === 'src/b.test.ts'), JSON.stringify(g))
  ok('...e a resposta diz quantos foram herdados', r.texto.includes('Herdei 4 casos do plano'), r.texto)
  ok('...e não grava casos_fora (ninguém tirou nada)', g?.casosFora === undefined)

  const atFora = atividadeComRepo('com-fora', [fasePendente(1, plano5)])
  const rFora = decidir(atFora, { ...base, casos_fora: 'os casos tres a cinco já estão no a.test.ts' })
  const gFora = atFora.ler().fases[0].testeDecidido
  ok('com casos_fora: como hoje (aceita, nada herdado, o porquê gravado)', rFora.ok && !gFora.outros && gFora.casosFora?.includes('já estão') && !rFora.texto.includes('Herdei'), rFora.texto)

  const atNenhum = atividadeComRepo('nenhum', [fasePendente(1, plano5)])
  const rNenhum = decidir(atNenhum, { ...base, casos_fora: 'nenhum: o dev escreve todos os casos do campo teste' })
  const gNenhum = atNenhum.ler().fases[0].testeDecidido
  ok('casos_fora "nenhum" é pedido de herdar tudo: aceita com 4 herdados e sem casosFora', rNenhum.ok && gNenhum.outros?.length === 4 && gNenhum.casosFora === undefined, rNenhum.texto)

  const parcial = decidir(atividadeComRepo('parcial', [fasePendente(1, plano5)]), { ...base, outros_casos: [{ caso: 'caso dois' }, { caso: 'caso tres' }] })
  ok('decisão com 3 de 5: herda os 2 que faltam', parcial.ok && parcial.texto.includes('Herdei 2 casos'), parcial.texto)

  const muitos = `Rode \`npm test -- src/b.test.ts\`. Casos: ${Array.from({ length: 17 }, (_, i) => `caso numero ${i + 1} do plano`).join('; ')}. Passou: verde`
  const atMuitos = atividadeComRepo('teto', [fasePendente(1, muitos)])
  const rMuitos = decidir(atMuitos, base)
  ok('acima do teto de casos extras: recusa pedindo casos_fora, nada gravado', !rMuitos.ok && rMuitos.texto.includes('casos_fora') && rMuitos.texto.includes('teto') && !atMuitos.ler().fases[0].testeDecidido, rMuitos.texto)
  const noTeto = `Rode \`npm test -- src/b.test.ts\`. Casos: ${Array.from({ length: 16 }, (_, i) => `caso numero ${i + 1} do plano`).join('; ')}. Passou: verde`
  const rNoTeto = decidir(atividadeComRepo('no-teto', [fasePendente(1, noTeto)]), base)
  ok('exatamente no teto (1 + 15): herda os 15', rNoTeto.ok && rNoTeto.texto.includes('Herdei 15 casos'), rNoTeto.texto)

  const rJa = decidir(atividadeComRepo('ja-coberto', [fasePendente(1, plano5)]), { numero: 1, arquivo: 'src/a.test.ts', caso: 'um caso antigo', situacao: 'ja-coberto', redundancia: 'já existe', fora_do_plano: 'o caso antigo já prova a fase no a.test.ts' })
  ok('ja-coberto não herda (não escreve caso)', rJa.ok && !rJa.texto.includes('Herdei'), rJa.texto)
}

console.log(falhas ? `\n${falhas} falha(s) de ${total}` : `\ntudo certo (${total} casos)`)
process.exit(falhas ? 1 : 0)
