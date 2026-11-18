#!/usr/bin/env node
/**
 * TESTE SECO do lote 7 de 17/11, que saiu do acompanhamento ao vivo da atividade "Docs da Api por base com o Ctrl-e da fase 5 juntos na
 * feat/web-por-base" (REIN, `rein-2026-11-17-exec-spec-rein-docs-da-api-por-base-com-o-ctrl-e-da-fase-5-j`), a primeira com o lote 6 no ar.
 *
 *   node scripts/testar-lote-1711-lote7.mjs
 *
 *  (1) o bloco "Onde ficou" do cartão de conclusão sem merge: a contagem de verdade e a branch continuada;
 *  (2) a leitura da fase sem teste aceita o `&& echo PALAVRA` do fim;
 *  (3) o `julgar_fase` diz quando a próxima fase não tem teste a decidir;
 *  (4) o que a chamada gasta depois de fechar a conta entra no custo arquivado.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 1400).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'lote-1711-lote7-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const A = await empacotar('src/main/arquiteta.ts', 'arquiteta.mjs')
const T = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'techlead.mjs')
const S = await empacotar('src/main/atividades.ts', 'atividades.mjs')
const fonte = (arquivo) => readFileSync(join(process.cwd(), arquivo), 'utf8')

console.log('\n(1) o bloco "Onde ficou" do cartão de conclusão sem merge')
{
  // O caso real: a feat/web-por-base tinha 18 commits à frente da homolog, e a lista do plano de merge vem cortada em 10.
  const dez = Array.from({ length: 10 }, (_, i) => ({ sha: `abc${i}`, assunto: i === 0 ? 'docs: base da verdade por base, sem C7_URL, bridge nem cliente no handoff' : `commit ${i}` }))
  const real = A.blocoOndeFicouSemMerge([{ nome: 'Ctrle7Api', branch: 'feat/web-por-base', base: 'homolog', commits: dez, totalDeCommits: 18 }], { Ctrle7Api: 'feat/web-por-base', Ctrle7Web: 'feat/web-por-base' })
  ok('1.1: a contagem é a de verdade (18), não o tamanho da lista cortada em 10', real.includes('com 18 commit(s) à frente da `homolog`') && !real.includes('10 commit(s)'), real)
  ok('1.2: a branch continuada (o partir_de é ela mesma) é dita assim, e não "nascida de" si mesma', real.includes('branch `feat/web-por-base`, que já existia no remoto e foi continuada') && !real.includes('nascida de `feat/web-por-base`'), real)
  ok('1.3: os assuntos citados são os mais novos, e as reticências dizem que há mais', real.includes('os mais novos: "docs: base da verdade por base') && real.trimEnd().endsWith('…'), real)
  const semTotal = A.blocoOndeFicouSemMerge([{ nome: 'Ctrle', branch: 'feat/c7-por-base', base: '6.6.0.1', commits: [{ sha: 'bc1de63', assunto: 'feat(c7): Ctrl-e acha o C7 pelo Auth' }] }])
  ok('1.4: sem o total (quem chama do jeito antigo) vale o tamanho da lista; branch nova segue "nascida da base"', semTotal.includes('nascida da base `6.6.0.1`, com 1 commit(s)') && !semTotal.trimEnd().endsWith('…'), semTotal)
  ok('1.5: a fiação: o plano de merge guarda o total antes de cortar a lista, nos dois ramos', (fonte('src/main/arquiteta.ts').match(/totalDeCommits: commits\.length/g) ?? []).length === 2)
}

console.log('\n(2) a leitura da fase sem teste')
{
  const sim = ['git merge-base --is-ancestor 66b268f HEAD && echo DENTRO', 'git merge-base --is-ancestor 66b268f HEAD', 'git log -1 --format=%P', 'cat api/v1/sql/004_c7_ativo.sql && echo ok', 'php -l includes/classes/utilitarios/EmbutidoC7.php']
  const nao = ['cat a.txt && rm b.txt', 'cat a.txt && echo ok > saida.txt', 'cat a.txt && echo $(rm b.txt)', 'cat a.txt && echo um dois', 'bash provas/prova.sh && echo ok', 'cat a.txt; echo ok']
  ok('2.1: o comando real recusado às 20:48:58 passa: uma leitura com `&& echo PALAVRA` no fim', sim.every((c) => T.ehComandoDeLeituraDaFase(c)), sim.filter((c) => !T.ehComandoDeLeituraDaFase(c)).join(' | '))
  ok('2.2: escrita ao lado, redirecionamento, $(…), duas palavras no echo, script e `;` seguem recusados', nao.every((c) => !T.ehComandoDeLeituraDaFase(c)), nao.filter((c) => T.ehComandoDeLeituraDaFase(c)).join(' | '))
}

console.log('\n(3) o julgar_fase e a fase sem teste a decidir')
{
  const t = fonte('src/main/agentes/ferramentas-techlead.ts')
  ok('3.1: a próxima fase que não exige teste decidido é dita com todas as letras ("NÃO chame decidir_teste")', /— executar_fase\.\$\{faseExigeTesteDecidido\(prontas\[0\]\) \? '' : ' Esta fase não tem teste a decidir \(documentação, só comentário ou ambiente\): NÃO chame decidir_teste, vá direto ao executar_fase\.'\}/.test(t))
}

console.log('\n(4) o que a chamada gasta depois de fechar a conta')
{
  const home = mkdtempSync(join(dir, 'custo-'))
  const slug = 'rein-2026-11-17-exec-spec-rein-docs-da-api-por-base-com-o-ctrl-e-da-fase-5-j'
  const pasta = join(home, 'backlog', slug)
  mkdirSync(pasta, { recursive: true })
  // Os números reais das 20:57:25: a Arquiteta com 1,80 (primeira perna, real) + 0,5443 (estimado até o fechamento).
  writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ slug, titulo: 'x', estado: 'concluida', pasta, fases: [], custoFasesUsd: 0.754688, custoConducaoUsd: 3.1751321, custoTotalUsd: 3.9298201, custoPorPapelUsd: { po: 0.397815, arquiteta: 2.344275, techlead: 0.4330421 } }, null, 2))
  const svc = new S.AtividadeService({ home, projeto: { apelido: 'rein', pasta: join(home, 'projetos', 'rein') }, aoMudar: () => {} })
  // A perna estimou 0,621264 no total (0,076989 depois de fechar) e custou 0,954622: o acerto é 0,333358, e o do fim, 0,410347.
  const doFim = 0.333358 + (0.621264 - 0.544275)
  const r = svc.somarCustoNaArquivada(slug, 'arquiteta', doFim)
  ok('4.1: com o acerto E o estimado de depois do fechamento, o gravado chega ao real: 3,93 vira 4,34 (com só o acerto parava em 4,26)', Math.abs(r.totalUsd - 4.3401671) < 1e-5 && Math.abs(JSON.parse(readFileSync(join(pasta, 'atividade.json'), 'utf8')).custoPorPapelUsd.arquiteta - 2.754622) < 1e-5, JSON.stringify(r))
  const ponte = fonte('ponte/ponte-arquiteta.mjs')
  ok('4.2: a fiação: o do fim é o que sobrou sem dono na chamada (com o ajuste), só sem atividade nova viva; senão, só o ajuste', /const doFimUsd = slugFechado && semAtividadeViva \? Math\.max\(ajusteUsd, conducaoEstimadaUsd - conducaoJaAtribuidaUsd\) : ajusteUsd/.test(ponte) && /semAtividadeViva = !!svc && !svc\.obterAtiva\(\)/.test(ponte) && /somarCustoNaArquivada\?\.\(slugFechado, papelDaChamada, doFimUsd\)/.test(ponte))
  ok('4.3: fora do fechamento, o ajuste segue indo para o papel da atividade viva', /\} else if \(ajusteUsd > 0 && !pernaCorrente\.legado\) registrar\(\(svc\) => svc\?\.somarCustoDoPapel\(papelDaChamada, ajusteUsd\)\)/.test(ponte))
}

rmSync(dir, { recursive: true, force: true })
if (falhas) {
  console.log(`\n${falhas} falha(s) de ${total}`)
  process.exit(1)
}
console.log(`\ntudo certo (${total})`)
process.exit(0)
