#!/usr/bin/env node
/**
 * `node scripts/testar-lote-0211.mjs` — as funções puras do lote da avaliação de 02/11 (REIN, B1 e dados fictícios;
 * docs/AVALIACAO-CLIENTE-API-V1-REIN.md). Seco: nenhum modelo, nenhum git.
 *
 *  1. Rastro da plataforma (`rastros.ts`): a mensagem real do commit 4e2a17c é recusada; uma mensagem de sistema passa; no diff, só a
 *     linha ACRESCENTADA conta.
 *  2. Massa da QA: os termos saem dos relatos reais da rodada 1 (TEMAKI, ALVARO JOSÉ, os códigos); o diff que os acrescenta é pego; o
 *     termo que já existia no repositório não conta; o código casa por número inteiro (823 não casa 4823); rótulo de tela não é massa.
 *  3. Fase só de teste não pede republicação (`soMexeuEmTeste`/`ehFaseDeCodigoOk`), e fase com código continua pedindo.
 *  4. Ciclo de dependências (`cicloDeDependencias`): o caso da B1 (7 → 4 → 7) é achado; fase ok não prende ninguém.
 *  5. O comentário de um ok que pede mudança (`comentarioPedeMudanca`): o texto real do cartão de merge da B1 pede; "Aprovado pela tela."
 *     e uma observação não pedem.
 *  6. O nome padrão da branch não cita a plataforma (`branchPadraoDaAtividade`).
 *  7. A mensagem do commit do documentador de fundo (`mensagemDoCommit`) não tem trailer nem slug.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync } from 'node:fs'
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
const dirBundle = mkdtempSync(join(DIST_TESTE, 'lote-0211-'))
function bundlar(entrada, nome) {
  const outfile = join(dirBundle, `${nome}.mjs`)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
  return pathToFileURL(outfile).href
}
const R = await import(bundlar('src/main/rastros.ts', 'rastros'))
const P = await import(bundlar('src/main/publicacaoNoAr.ts', 'publicacao'))
const A = await import(bundlar('src/main/atividades.ts', 'atividades'))
const Q = await import(bundlar('src/main/arquiteta.ts', 'arquiteta'))
process.env.MIKOSHI_DOCUMENTADOR_SEM_MAIN = '1'
const D = await import(pathToFileURL(join(process.cwd(), 'ponte', 'documentador.mjs')).href)

console.log('\n(1) Rastro da plataforma')
{
  const real = 'Testes de regressão com dados reais que travaram a QA na rodada 1 (C1/C2)'
  const r = R.rastrosDaPlataforma(real)
  ok('o commit 4e2a17c tem rastro (QA, rodada 1, (C1/C2))', r.includes('QA') && r.some((x) => /rodada 1/i.test(x)) && r.some((x) => x.includes('C1')), JSON.stringify(r))
  ok('a recusa da mensagem diz o que trocar', /não fala da Mikoshi/.test(R.recusaDeMensagemComRastro(real) ?? ''))
  ok('mensagem de sistema passa', R.recusaDeMensagemComRastro('test(cliente): cliente com dois endereços sai com o principal primeiro') === null)
  ok('"Merge branch … into homolog" + título passa', R.recusaDeMensagemComRastro("Merge branch 'feat/rein-2026-11-02-x' into homolog\n\nCliente do C7 todo pela api/v1 do Ctrl-e") === null)
  ok('"Feito pela Mikoshi" é rastro', R.rastrosDaPlataforma('Feito pela Mikoshi com o ok do Jean').length === 1)
  ok('"arquiteto de software" e "agente de vendas" não são rastro', R.rastrosDaPlataforma('o arquiteto de software e o agente de vendas').length === 0)
  const diff = ['--- a/app/X.php', '+++ b/app/X.php', '@@', '-// fase 3 do plano antigo', '+// o principal vem primeiro (fase 9 da QA)', '+$x = 1;'].join('\n')
  const noDiff = R.rastrosNoDiff(diff)
  ok('no diff, só a linha acrescentada conta, com o arquivo', noDiff.length === 2 && noDiff.every((x) => x.arquivo === 'app/X.php'), JSON.stringify(noDiff))
  // 09/11: o registro dos hooks (e o temporário dele, pego no meio do `mv`) não é código — a linha real da fase 3 das armadilhas.
  const linhaDoLog = '+2026-11-07 14:49:12 | Stop | - | passa | sessão da Mikoshi: o revisor da ponte revisa'
  const comLog = ['+++ b/.claude/hooks/ultimas-execucoes.log.3719962.tmp', linhaDoLog, '+++ b/.claude/hooks/ultimas-execucoes.log', linhaDoLog,
    '+++ b/Ctrle7Api/.claude/hooks/ultimas-execucoes.log.42.tmp', linhaDoLog, '+++ b/app/Y.php', '+// sessão da Mikoshi'].join('\n')
  const doLog = R.rastrosNoCodigo(comLog)
  ok('o log dos hooks e os temporários dele não contam; o código ao lado continua contando', doLog.length === 1 && doLog[0].arquivo === 'app/Y.php', JSON.stringify(doLog))
  ok('arquivo de código com nome parecido continua contando', R.rastrosNoCodigo(['+++ b/app/ultimas-execucoes.logger.php', '+// sessão da Mikoshi'].join('\n')).length === 1)
}

console.log('\n(2) Massa da QA')
{
  const textos = [
    "Não completei a prova: testei ACIR SILVA e A. P. DA SILVA - SISTEMAS CURITIBA … achei o cliente certo: TEMAKI CURITIBA COMERCIO DE ALIMENTOS E BEBIDAS LTDA (codcadgeral 14022, tipocadgeral C, ativo), com 2 endereços: 'Rua Gutemberg, 17 — Batel' (boolPrincipal=1, intId 32404)",
    'o cliente ALVARO JOSÉ PINTO JUNIOR (codcadgeral 8518) tem nome com acento',
    'Buscar em BUSCAR CLIENTE na NOVA OS'
  ]
  const termos = R.termosDaMassa(textos)
  ok('nomes em maiúsculas viram termos', termos.some((t) => t.startsWith('TEMAKI CURITIBA')) && termos.includes('ALVARO JOSÉ PINTO JUNIOR'), JSON.stringify(termos))
  ok('códigos depois de codcadgeral/intId viram termos', termos.includes('14022') && termos.includes('8518') && termos.includes('32404'), JSON.stringify(termos))
  ok('rótulo de tela (BUSCAR CLIENTE, NOVA OS) não é massa', !termos.includes('BUSCAR CLIENTE') && !termos.includes('NOVA OS'))
  const diff = ['+++ b/tests/Feature/ClienteDetalhePelaApiV1Test.php', "+    'nome' => 'ALVARO JOSÉ PINTO JUNIOR',", "+    'codcadgeral' => 8518,", "+    'numero' => '4823',"].join('\n')
  const achados = R.massaNoDiff(diff, termos, () => false)
  ok('o diff das fases 9/10 é pego (nome e código)', achados.some((a) => a.termo === 'ALVARO JOSÉ PINTO JUNIOR') && achados.some((a) => a.termo === '8518'), JSON.stringify(achados))
  ok('a recusa cita o termo e o arquivo', /ALVARO JOSÉ PINTO JUNIOR.*ClienteDetalhePelaApiV1Test/.test(R.recusaDeMassaNoDiff(achados) ?? ''))
  ok('termo que já existia no repositório não conta', R.massaNoDiff(diff, ['ALVARO JOSÉ PINTO JUNIOR'], () => true).length === 0)
  ok('código por número inteiro: 823 não casa 4823', R.massaNoDiff(diff, ['823'], () => false).length === 0)
  ok('sem massa, nada', R.recusaDeMassaNoDiff([]) === null)
}

console.log('\n(3) Fase só de teste não pede republicação')
{
  const base = { numero: 9, nome: 'x', estado: 'ok' }
  ok('só tests/ → soMexeuEmTeste', P.soMexeuEmTeste({ arquivosTocados: ['Ctrle7Api/tests/Feature/ClienteLegadoCtrleDetalheTest.php', 'Ctrle7Api/tests/Feature/ClienteDetalhePelaApiV1Test.php'] }))
  ok('*.test.ts e __tests__/ também', P.soMexeuEmTeste({ arquivosTocados: ['web/src/x.test.ts', 'web/src/__tests__/y.tsx'] }))
  ok('com app/ junto, não', !P.soMexeuEmTeste({ arquivosTocados: ['Ctrle7Api/tests/A.php', 'Ctrle7Api/app/B.php'] }))
  ok('sem arquivos tocados, não (fase antiga continua contando)', !P.soMexeuEmTeste({}))
  ok('ehFaseDeCodigoOk: só teste → false', !P.ehFaseDeCodigoOk({ ...base, arquivosTocados: ['Ctrle7Api/tests/A.php'] }))
  ok('ehFaseDeCodigoOk: código → true', P.ehFaseDeCodigoOk({ ...base, arquivosTocados: ['Ctrle7Api/app/A.php'] }))
}

console.log('\n(4) Ciclo de dependências')
{
  const b1 = [
    { numero: 4, estado: 'pendente', depende: [3, 5, 6, 7] },
    { numero: 5, estado: 'ok', depende: [] },
    { numero: 6, estado: 'ok', depende: [] },
    { numero: 7, estado: 'pendente', depende: [4, 5] }
  ]
  const c = A.cicloDeDependencias(b1)
  ok('o caso da B1 (7 → 4 → 7) é achado', Array.isArray(c) && c.includes(4) && c.includes(7), JSON.stringify(c))
  ok('sem ciclo, null', A.cicloDeDependencias([{ numero: 1, estado: 'pendente', depende: [] }, { numero: 2, estado: 'pendente', depende: [1] }]) === null)
  ok('fase ok não prende (depender de uma ok não é ciclo)', A.cicloDeDependencias([{ numero: 1, estado: 'ok', depende: [2] }, { numero: 2, estado: 'pendente', depende: [1] }]) === null)
}

console.log('\n(5) Comentário de um ok que pede mudança')
{
  const real = 'Ajuste antes do merge:\n1. O commit 4e2a17c põe nome, código e endereço de clientes reais … Troque por dados fictícios …'
  ok('o texto real do cartão de merge da B1 pede mudança', Q.comentarioPedeMudanca(real))
  ok('"Aprovado pela tela." não pede', !Q.comentarioPedeMudanca('Aprovado pela tela.'))
  ok('vazio não pede', !Q.comentarioPedeMudanca('  '))
  ok('observação não pede', !Q.comentarioPedeMudanca('Ótimo trabalho, a prova da tela ficou clara.'))
  ok('"não faça o merge ainda" pede', Q.comentarioPedeMudanca('Não faça o merge ainda, quero ver a tela antes'))
}

console.log('\n(6) Nome padrão da branch')
{
  const b = A.branchPadraoDaAtividade('rein-2026-11-02-faca-o-cliente')
  ok('feat/<slug>, sem "mikoshi"', b === 'feat/rein-2026-11-02-faca-o-cliente' && !/mikoshi/i.test(b), b)
}

console.log('\n(7) Mensagem do commit do documentador de fundo')
{
  const m = D.mensagemDoCommit('Cliente do C7 todo pela api/v1 do Ctrl-e')
  ok('com título, sem slug nem trailer', m === 'docs(.IA): armadilhas e decisões — Cliente do C7 todo pela api/v1 do Ctrl-e', m)
  ok('sem título, a frase padrão', D.mensagemDoCommit('') === 'docs(.IA): armadilhas e decisões de desenvolvimento')
  ok('nenhuma das duas tem rastro da plataforma', R.rastrosDaPlataforma(m).length === 0)
}

console.log('\n(8) Testes por etapa: a SPEC (modo teste, 02/11)')
{
  const M = await import(pathToFileURL(join(process.cwd(), 'scripts', 'medir-atividade.mjs')).href)
  const t = M.textoDaSpec({ objetivo: 'Cliente', criterios: [{ id: 'C1', texto: 'quando o cliente tem MAIS DE UM ENDEREÇO, o principal vem primeiro' }], fora: ['O Web não muda'] })
  ok('textoDaSpec: minúsculas e sem acento, por parte e em "tudo"', t.criterios.includes('mais de um endereco') && t.fora.includes('o web nao muda') && t.tudo.includes('principal'), JSON.stringify(t))
  process.env.MIKOSHI_PONTE_SEM_MAIN = '1'
  process.env.MIKOSHI_ARQUITETA_SEM_MAIN = '1'
  const PA = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs')).href)
  const cwd = process.cwd()
  const comAte = PA.localizarGabarito('rein-cliente-pela-api-v1', { cwd, env: {}, ate: 'spec' })
  ok('localizarGabarito com ate: spec prefere gabarito-spec.json', !!comAte && comAte.endsWith('gabarito-spec.json'), String(comAte))
  const semEtapa = PA.localizarGabarito('rein-pendencia-na-os', { cwd, env: {}, ate: 'merge' })
  ok('...e na rodada inteira, o gabarito.json', !!semEtapa && semEtapa.endsWith('gabarito.json'), String(semEtapa))
  const m = PA.completarTesteDoPedido({ referencia: 'rein-cliente-pela-api-v1', ate: 'spec', rodada: 0, inicio: { Ctrle7Api: '0fb16e901b190b9b80186660bc9ee473ef545f52' } }, '/tmp/home')
  ok('completarTesteDoPedido leva o inicio adiante', m.ok && m.teste.inicio?.Ctrle7Api === '0fb16e901b190b9b80186660bc9ee473ef545f52', JSON.stringify(m))
  ok('...e recusa inicio que não é sha', !PA.completarTesteDoPedido({ referencia: 'x', inicio: { Ctrle7Api: 'homolog' } }, '/tmp/home').ok)
  const E = await import(bundlar('src/main/agentes/estado.ts', 'estado'))
  const v = E.validarTeste({ referencia: 'x', rodada: 0, regua: '/r', inicio: { Ctrle: '238cb7314e0b4c03019bb0ba8aaeb2811a07020f' } })
  ok('validarTeste guarda o inicio', v.ok && v.valor.inicio?.Ctrle === '238cb7314e0b4c03019bb0ba8aaeb2811a07020f', JSON.stringify(v))
  for (const ref of ['rein-pendencia-na-os', 'rein-get-clientes-ctrle', 'rein-cliente-pela-api-v1']) {
    const { readFileSync, existsSync } = await import('node:fs')
    const pasta = join(cwd, 'docs', 'referencias', ref)
    const g = JSON.parse(readFileSync(join(pasta, 'gabarito-spec.json'), 'utf8'))
    const i = JSON.parse(readFileSync(join(pasta, 'inicio.json'), 'utf8'))
    ok(`${ref}: pedido.md, gabarito-spec.json (${g.conferencias.length} conferências, de conteúdo também) e inicio.json com shas`, existsSync(join(pasta, 'pedido.md')) && g.conferencias.some((c) => String(c.caminho ?? '').startsWith('spec.texto.')) && Object.values(i.repositorios).every((s) => /^[0-9a-f]{40}$/.test(s)))
  }
}

console.log('\n(9) O mundo da rodada termina na data da referência (corte)')
{
  const fs = await import('node:fs')
  const C = await import(bundlar('src/main/contextoDoProjeto.ts', 'contexto'))
  const home = fs.mkdtempSync(join(DIST_TESTE, 'corte-'))
  const arquivar = (slug, titulo, criadaEm) => {
    fs.mkdirSync(join(home, 'backlog', slug), { recursive: true })
    fs.writeFileSync(join(home, 'backlog', slug, 'atividade.json'), JSON.stringify({ apelido: 'rein', titulo, estado: 'concluida', criadaEm, concluidaEm: criadaEm }))
    fs.writeFileSync(join(home, 'backlog', slug, 'historico.md'), '# Pedido recebido\n')
  }
  arquivar('rein-2026-10-30-antes', 'A de antes', '2026-10-30T10:00:00Z')
  arquivar('rein-2026-11-01-depois', 'GET /clientes pelos métodos da Jeni', '2026-11-01T05:00:00Z')
  const projeto = { apelido: 'rein', pasta: join(home, 'projetos', 'rein') }
  fs.mkdirSync(projeto.pasta, { recursive: true })
  const comCorte = C.blocoContextoDoProjeto(projeto, home, fs, { corte: '2026-11-01T03:02:41Z', agora: Date.parse('2026-11-02T00:00:00Z') })
  const semCorte = C.blocoContextoDoProjeto(projeto, home, fs, { agora: Date.parse('2026-11-02T00:00:00Z') })
  ok('com corte, a atividade arquivada depois da referência não aparece', comCorte.includes('A de antes') && !comCorte.includes('GET /clientes pelos métodos'), comCorte.slice(0, 600))
  ok('sem corte, aparece como sempre', semCorte.includes('GET /clientes pelos métodos'))
}

console.log(`\n${falhas ? `${falhas} de ${total} FALHARAM` : `tudo certo (${total} conferências)`}`)
process.exit(falhas ? 1 : 0)
