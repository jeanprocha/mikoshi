#!/usr/bin/env node
/**
 * Teste da CHAVE da sessão na VPS (`ponte/chave-da-sessao.mjs`, marco 2): `arq-<apelido>` para sessão sem atividade e para projeto
 * sem executor, `at-<slug>` para atividade de projeto com executor.
 *
 * A TABELA abaixo é o contrato: a web escreve a mesma regra no outro repositório e o teste dela usa esta mesma tabela. Mudou um
 * caso aqui? Mude lá também (e o contrato com o executor, que lê `fila/<chave>.json`).
 *
 * Rode com `npm run test:chave-da-sessao`.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const SLUG_160 = `a${'b'.repeat(159)}`
const SLUG_161 = `a${'b'.repeat(160)}`

// [descrição, apelido, executor do projeto (null = sem), slug (undefined = sem atividade), chave esperada]
const TABELA = [
  ['sem executor, sem atividade', 'rein', null, undefined, 'arq-rein'],
  ['sem executor, com slug: a chave segue por projeto', 'rein', null, 'rein-2026-12-10-lista', 'arq-rein'],
  ['com executor, sem atividade (onboarding)', 'rein', 'notebook', undefined, 'arq-rein'],
  ['com executor, com slug: a chave é da atividade', 'rein', 'notebook', 'rein-2026-12-10-lista', 'at-rein-2026-12-10-lista'],
  ['apelido com espaço e barra, sem executor', 'a b/c', null, undefined, 'arq-a_b_c'],
  ['apelido com espaço e barra, com executor, sem atividade', 'a b/c', 'notebook', undefined, 'arq-a_b_c'],
  ['apelido com acento (cada caractere fora do padrão vira _)', 'ação', 'notebook', undefined, 'arq-a__o'],
  ['apelido com ponto, hífen e sublinhado fica como está', 'a.b-c_d', null, undefined, 'arq-a.b-c_d'],
  ['apelido com executor e slug: o apelido não entra na chave da atividade', 'a b/c', 'notebook', 'x1', 'at-x1'],
  ['slug de 160 caracteres vale', 'rein', 'notebook', SLUG_160, `at-${SLUG_160}`],
  ['slug de 161 caracteres não vale: cai no canal do projeto', 'rein', 'notebook', SLUG_161, 'arq-rein'],
  ['slug de 1 caractere vale', 'rein', 'notebook', 'a', 'at-a'],
  ['slug que começa por hífen não vale', 'rein', 'notebook', '-abc', 'arq-rein'],
  ['slug com maiúscula não vale', 'rein', 'notebook', 'Rein-1', 'arq-rein'],
  ['slug com barra não vale (nunca vira caminho)', 'rein', 'notebook', '../fora', 'arq-rein'],
  ['slug com ponto não vale', 'rein', 'notebook', 'a.b', 'arq-rein'],
  ['slug vazio não vale', 'rein', 'notebook', '', 'arq-rein'],
  ['slug que não é texto não vale', 'rein', 'notebook', 42, 'arq-rein'],
  ['executor com nome inválido conta como sem executor', 'rein', '../x', 'rein-1', 'arq-rein']
]

const { chaveDaSessao, chaveDe, chaveDoProjeto, executorDe } = await import(pathToFileURL(resolve('ponte/chave-da-sessao.mjs')).href)

let falhas = 0
let total = 0
function ok(nome, cond, detalhe) {
  total++
  if (cond) console.log(`OK   - ${nome}`)
  else {
    falhas++
    console.log(`FALHOU - ${nome}${detalhe !== undefined ? `\n         ${detalhe}` : ''}`)
  }
}

const raiz = mkdtempSync(join(tmpdir(), 'chave-da-sessao-'))
const projetosDe = (apelido, executor) => {
  const home = mkdtempSync(join(raiz, 'h-'))
  mkdirSync(join(home, 'mikoshi-web'), { recursive: true })
  writeFileSync(
    join(home, 'mikoshi-web', 'projetos.json'),
    JSON.stringify([{ apelido: 'outro', pasta: '/o', executor: 'outro-nb' }, { apelido, pasta: '/p', ...(executor ? { executor } : {}) }])
  )
  return home
}

for (const [descricao, apelido, executor, slug, esperado] of TABELA) {
  const home = projetosDe(apelido, executor)
  const lida = chaveDaSessao(home, apelido, slug)
  const pura = chaveDe(apelido, slug, executorDe(home, apelido))
  ok(`${descricao}: ${esperado.length > 40 ? `${esperado.slice(0, 37)}...` : esperado}`, lida === esperado && pura === esperado, `leu ${lida}, regra pura ${pura}`)
}

// AS DUAS PISTAS (contrato da pista): com `atividade.json` de mentira no disco, a chave segue a pista efetiva da atividade.
// [descrição, executor do projeto, onde mora o atividade.json (null = nenhum), conteúdo ('<texto>' cru ou objeto), slug, chave esperada]
{
  const { pistaDaAtividade, executorEfetivoDe, pistaEfetiva, executorEfetivo, pistaGravadaDe } = await import(pathToFileURL(resolve('ponte/chave-da-sessao.mjs')).href)
  const S = 'rein-2026-12-18-x'
  const PISTAS = [
    ['sem executor, sem pista', null, 'atividades', { slug: S }, S, 'arq-rein', null],
    ['sem executor, com pista "vps": o campo é ignorado', null, 'atividades', { pista: 'vps' }, S, 'arq-rein', null],
    ['sem executor, com pista "instancia": ignorada', null, 'atividades', { pista: 'instancia' }, S, 'arq-rein', null],
    ['com executor, sem pista', 'nb', 'atividades', { slug: S }, S, `at-${S}`, 'instancia'],
    ['com executor, pista "instancia"', 'nb', 'atividades', { pista: 'instancia' }, S, `at-${S}`, 'instancia'],
    ['com executor, pista "vps" em atividades/', 'nb', 'atividades', { pista: 'vps' }, S, 'arq-rein', 'vps'],
    ['com executor, pista "vps" só em backlog/', 'nb', 'backlog', { pista: 'vps' }, S, 'arq-rein', 'vps'],
    ['com executor, pista "VPS" (maiúscula) vale instancia', 'nb', 'atividades', { pista: 'VPS' }, S, `at-${S}`, 'instancia'],
    ['com executor, pista 1 vale instancia', 'nb', 'atividades', { pista: 1 }, S, `at-${S}`, 'instancia'],
    ['com executor, pista null vale instancia', 'nb', 'atividades', { pista: null }, S, `at-${S}`, 'instancia'],
    ['com executor, atividade.json ilegível', 'nb', 'atividades', '{ quebrado', S, `at-${S}`, 'instancia'],
    ['com executor, atividade.json é um array', 'nb', 'atividades', '[1,2]', S, `at-${S}`, 'instancia'],
    ['com executor, sem atividade.json em lugar nenhum', 'nb', null, null, S, `at-${S}`, 'instancia'],
    ['atividades/ ilegível NÃO cai para o backlog (dois lugares, duas chaves)', 'nb', 'duplo', '{ quebrado', S, `at-${S}`, 'instancia'],
    ['atividades/ sem pista manda sobre o backlog com "vps"', 'nb', 'duplo2', { slug: S }, S, `at-${S}`, 'instancia'],
    ['com executor, sem slug (sessão do projeto)', 'nb', 'atividades', { pista: 'vps' }, undefined, 'arq-rein', 'instancia'],
    ['com executor, slug fora do padrão, mesmo com pista "vps"', 'nb', 'atividades', { pista: 'vps' }, '../x', 'arq-rein', 'instancia'],
    ['executor de nome inválido, pista "vps"', '../x', 'atividades', { pista: 'vps' }, S, 'arq-rein', null],
    ['executor de nome inválido, sem pista', '../x', 'atividades', { slug: S }, S, 'arq-rein', null]
  ]
  for (const [descricao, executor, onde, conteudo, slug, esperado, pistaEsperada] of PISTAS) {
    const home = projetosDe('rein', executor)
    const grava = (pasta, c) => {
      mkdirSync(join(home, pasta, S), { recursive: true })
      writeFileSync(join(home, pasta, S, 'atividade.json'), typeof c === 'string' ? c : JSON.stringify(c))
    }
    if (onde === 'duplo') { grava('atividades', conteudo); grava('backlog', { pista: 'vps' }) }
    else if (onde === 'duplo2') { grava('atividades', conteudo); grava('backlog', { pista: 'vps' }) }
    else if (onde) grava(onde, conteudo)
    const lida = chaveDaSessao(home, 'rein', slug)
    const efetivo = executorEfetivoDe(home, 'rein', slug)
    ok(`pista: ${descricao}: ${esperado.length > 40 ? `${esperado.slice(0, 37)}...` : esperado}`, lida === esperado, `leu ${lida}`)
    ok(`pista (pura, ${pistaEsperada ?? 'sem pista'}): ${descricao}`, pistaDaAtividade(home, 'rein', slug) === pistaEsperada && (pistaEsperada === 'vps' ? efetivo === null : true), `pista ${pistaDaAtividade(home, 'rein', slug)}, executor efetivo ${efetivo}`)
  }
  ok('pistaEfetiva: sem executor = null, com executor só "vps" exato é vps', pistaEfetiva(null, 'vps') === null && pistaEfetiva('nb', 'vps') === 'vps' && pistaEfetiva('nb', undefined) === 'instancia' && pistaEfetiva('nb', 'x') === 'instancia')
  ok('executorEfetivo: o do projeto na instancia, nenhum na vps', executorEfetivo('nb', 'instancia') === 'nb' && executorEfetivo('nb', 'vps') === null && executorEfetivo(null, undefined) === null)
  ok('pistaGravadaDe: slug fora do padrão nunca vira caminho', pistaGravadaDe(projetosDe('rein', 'nb'), '../../etc') === undefined)
}

// O executor vem do projeto certo: o de outro projeto da mesma lista não vale.
{
  const home = projetosDe('rein', null)
  ok('o executor de OUTRO projeto da lista não vale para este', chaveDaSessao(home, 'rein', 'rein-1') === 'arq-rein')
  ok('o outro projeto, que tem executor, ganha a chave da atividade', chaveDaSessao(home, 'outro', 'outro-1') === 'at-outro-1')
}
// projetos.json que não dá para ler nunca lança e vale como sem executor
{
  const home = mkdtempSync(join(raiz, 'h-'))
  ok('sem projetos.json: sem executor, sem lançar', chaveDaSessao(home, 'rein', 'rein-1') === 'arq-rein')
  mkdirSync(join(home, 'mikoshi-web'), { recursive: true })
  for (const lixo of ['{ quebrado', '{"apelido":"rein"}', 'null', '[null, 3, {"apelido":"rein","executor":7}]']) {
    writeFileSync(join(home, 'mikoshi-web', 'projetos.json'), lixo)
    ok(`projetos.json ${lixo.slice(0, 20)}: sem executor, sem lançar`, chaveDaSessao(home, 'rein', 'rein-1') === 'arq-rein')
  }
  // o override do caminho (o mesmo do ambiente.mjs e do vigia)
  writeFileSync(join(home, 'alt.json'), JSON.stringify([{ apelido: 'rein', executor: 'nb' }]))
  ok('projetosJson explícito vale no lugar do arquivo padrão', chaveDaSessao(home, 'rein', 'rein-1', { projetosJson: join(home, 'alt.json') }) === 'at-rein-1')
}
ok('chaveDoProjeto é a chave sem atividade', chaveDoProjeto('rein') === 'arq-rein' && chaveDoProjeto('a b') === 'arq-a_b')

rmSync(raiz, { recursive: true, force: true })
console.log(`\n${total - falhas}/${total} conferências ok${falhas ? `, ${falhas} FALHARAM` : ''}`)
process.exit(falhas ? 1 : 0)
