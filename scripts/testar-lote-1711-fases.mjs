#!/usr/bin/env node
/**
 * TESTE SECO do lote de 17/11 sobre a execução das fases (atividade real da REIN: o techlead decide o teste, o dev executa, o techlead julga).
 *
 *   node scripts/testar-lote-1711-fases.mjs      (ou `npm run test:lote-1711-fases`)
 *
 *  (2) `migra-testes`: a fase cuja entrega são testes (decidir_teste e julgar_fase);
 *  (3) `outros_casos` com um segundo arquivo de teste NOVO, quando o plano o cita;
 *  (4) o pedido do dev com a suíte inteira: não rodar duas vezes;
 *  (5) a ordem decidir_teste → executar_fase na abertura do techlead;
 *  (6) sem `git stash` para o dev (texto do contrato).
 * (A sessão do dev que entrega e não fecha, item 1, está em testar-sessao-parada.mjs.)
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
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 1200).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
// Mesmo teto de git das outras suítes: a pasta de teste fica dentro do repositório e o git não pode subir até ele.
process.env.GIT_CEILING_DIRECTORIES = join(process.cwd(), 'dist-teste').replace(/\\/g, '/')
const dir = mkdtempSync(join(DIST_TESTE, 'lote-1711-fases-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const S = await empacotar('src/main/atividades.ts', 'atividades.mjs')
const T = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'ferramentas-techlead.mjs')

/** Uma atividade numa casa temporária (o serviço real por cima) e um repositório PHP com testes, para decidir_teste. */
function atividadeComRepo(nome, fases) {
  const home = mkdtempSync(join(dir, 'home-'))
  const slug = `rein-2026-11-17-${nome}`
  const raiz = join(home, 'atividades', slug)
  mkdirSync(raiz, { recursive: true })
  const repo = join(home, 'projetos', 'api')
  mkdirSync(join(repo, 'tests', 'Unit'), { recursive: true })
  mkdirSync(join(repo, 'tests', 'Feature'), { recursive: true })
  writeFileSync(join(repo, 'tests', 'Pest.php'), '<?php\n')
  writeFileSync(join(repo, 'tests', 'Unit', 'AtualizarOsDataTest.php'), "<?php\nit('tipa a abertura e deixa ausente como null ou lista vazia', function () {});\n")
  const caminho = join(raiz, 'atividade.json')
  writeFileSync(caminho, JSON.stringify({ slug, apelido: 'rein', titulo: nome, objetivo: nome, estado: 'executando', pasta: raiz, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases }))
  const svc = new S.AtividadeService({ home, projeto: { apelido: 'rein', pasta: repo }, aoMudar: () => {} })
  const eventos = []
  const ctx = { atividades: svc, emitir: (e) => eventos.push(e), papelAtual: () => ({ papel: 'techlead' }), validarTetos: () => null, pastaDoProjeto: repo, home, apelido: 'rein' }
  const ganchos = { pastaDaFase: () => repo, extras: () => [], mapa: () => null }
  return { svc, ctx, ganchos, eventos, repo, raiz, ler: () => JSON.parse(readFileSync(caminho, 'utf8')) }
}
const fasePendente = (numero, teste, extra = {}) => ({ numero, nome: `fase ${numero}`, instrucao: 'faça', teste, depende: [], tentativa: 1, estado: 'pendente', ...extra })
const decidir = (at, args) => T.decidirTeste(at.ctx, args, at.ganchos)

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(2) migra-testes: a fase cuja entrega são testes')
// O campo `teste` da fase 1 da atividade real (plano.json de 17/11): cita três arquivos de teste só como resultado esperado de um `grep`.
const TESTE_DA_FASE_1 =
  'Comando de teste do ambientes.json da Ctrle7Api, suíte inteira (`php artisan test`). Passou: tudo verde, fora o vermelho antigo OsFiltroPorAtividadeTest (conferir que falha pelo mesmo motivo da data, não por cliente/endereço). Casos: (a) `grep -rln "cliente_novo\\|endereco_novo" tests` devolve só OsClienteNovoDocumentoTest.php, OsReferenciaDoClienteTest.php e tests/Unit/AtualizarOsDataTest.php; (b) `--testsuite=Contrato` verde com o mesmo número de passos; (c) `git diff --stat` sem nada em app/ nem database/; (d) `git diff` dos testes sem linha de expect/assert removida ou trocada.'
{
  // A primeira chamada do techlead na atividade real (05:14:04): era a decisão certa, só não tinha forma.
  const real = {
    numero: 1,
    arquivo: 'tests/Apoio/os.php',
    caso: 'suíte inteira verde com cliente_id/endereco_id nos testes que abrem OS',
    redundancia: 'A fase só troca a entrada de testes existentes (cliente_novo/endereco_novo por cliente_id/endereco_id) e cria um apoio; a prova é a suíte inteira continuar verde, sem caso novo a escrever.',
    comando: 'php artisan test'
  }
  const antes = decidir(atividadeComRepo('sem-teste', [fasePendente(1, TESTE_DA_FASE_1)]), { ...real, situacao: 'sem-teste' })
  ok('a decisão real como "sem-teste" segue recusada (arquivo de teste não cabe em sem-teste)', !antes.ok && antes.texto.includes('"sem-teste" é para fase SEM teste'), antes.texto)

  const at = atividadeComRepo('migra', [fasePendente(1, TESTE_DA_FASE_1)])
  const r = decidir(at, { ...real, situacao: 'migra-testes' })
  const g = at.ler().fases[0].testeDecidido
  ok('a decisão real da fase 1 passa de primeira com migra-testes', r.ok, r.texto)
  ok('...gravada com a situação, o apoio e o comando que prova', g?.situacao === 'migra-testes' && g.arquivo === 'tests/Apoio/os.php' && g.comando === 'php artisan test' && !g.outros, JSON.stringify(g))
  ok('...sem herdar casos do plano, sem aviso de comando largo e sem cobrar o arquivo do plano', !r.texto.includes('Herdei') && !r.texto.includes('cita o arquivo de teste') && !r.texto.includes('não aponta o arquivo'), r.texto)
  ok('...e a resposta diz o que o dev recebe', r.texto.includes('migra testes'), r.texto)
  const bloco = T.blocoDoTesteDecididoParaODev(g, 'php artisan test', '/x/provas')
  ok('o dev recebe o bloco de migração (nenhum caso novo; vários arquivos de teste são o esperado)', bloco.includes('MIGRA testes') && bloco.includes('não há caso novo') && bloco.includes('tests/Apoio/os.php'), bloco)

  // O que continua recusado em migra-testes.
  const semComando = decidir(atividadeComRepo('migra-sem-comando', [fasePendente(1, TESTE_DA_FASE_1)]), { ...real, comando: undefined, situacao: 'migra-testes' })
  ok('migra-testes sem comando: recusa (é o comando que prova a fase)', !semComando.ok && semComando.texto.includes('"comando" é obrigatório'), semComando.texto)
  const comandoRuim = decidir(atividadeComRepo('migra-comando-ruim', [fasePendente(1, TESTE_DA_FASE_1)]), { ...real, comando: 'rm -rf tests && php artisan test', situacao: 'migra-testes' })
  ok('migra-testes com comando que não é de teste: recusa como nas outras situações', !comandoRuim.ok && comandoRuim.texto.includes('"comando" precisa ser um comando de teste'), comandoRuim.texto)
  const comOutros = decidir(atividadeComRepo('migra-outros', [fasePendente(1, TESTE_DA_FASE_1)]), { ...real, situacao: 'migra-testes', outros_casos: [{ caso: 'x' }] })
  ok('migra-testes com outros_casos: recusa (não há caso a listar)', !comOutros.ok && comOutros.texto.includes('não existe em "migra-testes"'), comOutros.texto)
  const relativo = decidir(atividadeComRepo('migra-abs', [fasePendente(1, TESTE_DA_FASE_1)]), { ...real, arquivo: '/etc/os.php', situacao: 'migra-testes' })
  ok('o arquivo continua tendo de ser relativo ao repositório', !relativo.ok && relativo.texto.includes('RELATIVO'), relativo.texto)
  const so = decidir(at, { ...real, situacao: 'migra-testes', so_nomes: true })
  ok('so_nomes não vale em migra-testes', !so.ok && so.texto.includes('so_nomes'), so.texto)
  const filtro = decidir(atividadeComRepo('migra-filtro', [fasePendente(1, TESTE_DA_FASE_1)]), { ...real, comando: 'php artisan test --testsuite=Contrato', situacao: 'migra-testes' })
  ok('o comando pode ser um filtro da suíte', filtro.ok, filtro.texto)

  // As outras situações seguem como estavam: as recusas da atividade real continuam valendo para quem escreve ou cobre caso.
  const doPlano = decidir(atividadeComRepo('ja-coberto-fora', [fasePendente(1, TESTE_DA_FASE_1)]), { numero: 1, arquivo: 'tests/Contrato/SondaContratoTest.php', caso: 'x', situacao: 'ja-coberto', redundancia: 'a fase só troca a entrada de testes existentes' })
  ok('"ja-coberto" com arquivo fora do plano: recusa como antes (fora_do_plano)', !doPlano.ok && doPlano.texto.includes('fora_do_plano'), doPlano.texto)
  const casoInexistente = decidir(atividadeComRepo('ja-coberto-caso', [fasePendente(1, TESTE_DA_FASE_1)]), { numero: 1, arquivo: 'tests/Unit/AtualizarOsDataTest.php', caso: 'suíte inteira verde', situacao: 'ja-coberto', redundancia: 'a fase só troca a entrada de testes existentes' })
  ok('"ja-coberto" com caso que não existe: recusa como antes', !casoInexistente.ok && casoInexistente.texto.includes('exige um caso que JÁ existe'), casoInexistente.texto)
  const arquivoDeApoio = decidir(atividadeComRepo('novo-apoio', [fasePendente(1, TESTE_DA_FASE_1)]), { numero: 1, arquivo: 'tests/Apoio/os.php', caso: 'x', situacao: 'novo', redundancia: 'a fase só troca a entrada de testes existentes' })
  ok('"novo" com o apoio, fora do plano: recusa como antes (o arquivo do plano manda)', !arquivoDeApoio.ok && arquivoDeApoio.texto.includes('fora_do_plano'), arquivoDeApoio.texto)
  const semTesteComTeste = decidir(atividadeComRepo('sem-teste-teste', [fasePendente(1, 'medição')]), { numero: 1, arquivo: 'tests/Unit/AtualizarOsDataTest.php', caso: 'x', situacao: 'sem-teste', redundancia: 'nenhum teste a escrever' })
  ok('"sem-teste" com arquivo de teste: recusa como antes', !semTesteComTeste.ok && semTesteComTeste.texto.includes('não um arquivo de teste'), semTesteComTeste.texto)

  // julgar_fase: a régua do "teste além do decidido".
  const tocados = [
    'tests/Apoio/os.php',
    'tests/Contrato/SondaContratoTest.php',
    ...Array.from({ length: 34 }, (_, i) => `tests/Feature/Os${i + 1}Test.php`)
  ]
  const diff = tocados.map((a) => `diff --git a/${a} b/${a}\n--- a/${a}\n+++ b/${a}\n@@ -1,1 +1,1 @@\n-'cliente_novo' => []\n+'cliente_id' => 1`).join('\n')
  const decididoMigra = { arquivo: 'tests/Apoio/os.php', situacao: 'migra-testes' }
  ok('julgar_fase: a fase que tocou 36 arquivos de teste, decidida como migra-testes, não tem teste "além do decidido"', T.arquivosDeTesteForaDoDecidido(tocados, decididoMigra, diff).length === 0 && tocados.length === 36)
  const decididoJaCoberto = { arquivo: 'tests/Unit/AtualizarOsDataTest.php', situacao: 'ja-coberto' }
  ok('...em outra situação a régua é a de sempre (a recusa da atividade real: Apoio/os.php e SondaContratoTest.php além do decidido)', (() => {
    // Sem o diff (que perdoa a fixture ajustada sem caso novo) a régua é a bruta, como na recusa real das 05:34:59.
    const extras = T.arquivosDeTesteForaDoDecidido(tocados, decididoJaCoberto)
    return extras.includes('tests/Apoio/os.php') && extras.includes('tests/Contrato/SondaContratoTest.php') && extras.length === 36
  })(), JSON.stringify(T.arquivosDeTesteForaDoDecidido(tocados, decididoJaCoberto)))
  ok('...sem decisão nenhuma, nada muda', T.arquivosDeTesteForaDoDecidido(['src/a.test.ts'], undefined).length === 1)
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(3) outros_casos com um segundo arquivo de teste NOVO, citado no plano')
{
  // A fase 3 da atividade real: o `teste` cita os dois pela classe e a instrução pede os dois arquivos pelo caminho.
  const teste3 = 'Comando de teste do ambientes.json da Ctrle7Api: `--filter=ApresentacaoRespostaSaiDasBasesTest` verde e `--filter=CtrlePopular` verde (CtrlePopularLimpezaTest e o CtrlePopularGuardaTest de antes); `--testsuite=Arquitetura` verde.'
  const instrucao3 =
    '3) Testes: tests/Feature/ApresentacaoRespostaSaiDasBasesTest.php — depois do RefreshDatabase, Schema::hasTable é false. tests/Feature/CtrlePopularLimpezaTest.php — chame os dois métodos privados por Closure::bind.'
  const real = {
    numero: 3,
    arquivo: 'tests/Feature/ApresentacaoRespostaSaiDasBasesTest.php',
    caso: 'a migration apaga a tabela, passa sem ela, o down recria vazia',
    situacao: 'novo',
    redundancia: 'Nenhum teste existente cobre a migration de drop nem a lista de tabelas do ctrle:popular.',
    outros_casos: [
      { caso: 'ctrle:popular limpa todas as os3_* sem lista de preservadas', arquivo: 'tests/Feature/CtrlePopularLimpezaTest.php' },
      { caso: 'a mensagem final da limpeza não cita a os3_apresentacao_resposta', arquivo: 'tests/Feature/CtrlePopularLimpezaTest.php' }
    ]
  }
  const at = atividadeComRepo('dois-novos', [fasePendente(3, teste3, { instrucao: instrucao3 })])
  const r = decidir(at, real)
  const g = at.ler().fases[0].testeDecidido
  ok('a chamada real das 05:44:00 (segundo arquivo novo, citado na instrução e no campo teste): aceita', r.ok, r.texto)
  ok('...grava os dois arquivos e o dev roda os dois', g?.outros?.length === 2 && g.outros.every((o) => o.arquivo === 'tests/Feature/CtrlePopularLimpezaTest.php') && T.arquivosDoTesteDecidido(g).length === 2, JSON.stringify(g))

  // Citado só no campo `teste`, e só pela instrução: os dois lados valem.
  const soNoTeste = decidir(atividadeComRepo('novo-no-teste', [fasePendente(3, 'Rode `php artisan test tests/Feature/ApresentacaoRespostaSaiDasBasesTest.php tests/Feature/CtrlePopularLimpezaTest.php`. Casos: x. Passou: verde', { instrucao: 'faça' })]), { ...real, outros_casos: [real.outros_casos[0]] })
  ok('segundo arquivo novo citado só no campo "teste": aceita', soNoTeste.ok, soNoTeste.texto)
  const soNaInstrucao = decidir(atividadeComRepo('novo-na-instrucao', [fasePendente(3, 'Rode `php artisan test`. Casos: x. Passou: verde', { instrucao: instrucao3 })]), { ...real, outros_casos: [real.outros_casos[0]] })
  ok('segundo arquivo novo citado só na instrução: aceita', soNaInstrucao.ok, soNaInstrucao.texto)

  // O que continua recusado.
  const semCitar = decidir(atividadeComRepo('nao-citado', [fasePendente(3, teste3, { instrucao: 'Crie a migration e os testes.' })]), { ...real, outros_casos: [{ caso: 'outro', arquivo: 'tests/Feature/InventadoPeloTechleadTest.php' }] })
  ok('arquivo novo que o plano não cita: recusa como hoje', !semCitar.ok && semCitar.texto.includes('não existe no repositório') && semCitar.texto.includes('InventadoPeloTechleadTest.php'), semCitar.texto)
  ok('...a recusa diz a nova saída (arquivo novo que o plano cita)', semCitar.texto.includes('arquivo novo que o campo "teste" ou a instrução da fase cita'), semCitar.texto)
  const naoEhTeste = decidir(atividadeComRepo('nao-teste', [fasePendente(3, teste3, { instrucao: instrucao3 + ' Também app/Console/Commands/CtrlePopular.php.' })]), { ...real, outros_casos: [{ caso: 'x', arquivo: 'app/Console/Commands/CtrlePopular.php' }] })
  ok('arquivo citado que não é de teste: segue recusado', !naoEhTeste.ok && naoEhTeste.texto.includes('não parece um arquivo de teste'), naoEhTeste.texto)
  const abs = decidir(atividadeComRepo('abs', [fasePendente(3, teste3, { instrucao: instrucao3 })]), { ...real, outros_casos: [{ caso: 'x', arquivo: '/tmp/CtrlePopularLimpezaTest.php' }] })
  ok('caminho absoluto: segue recusado', !abs.ok && abs.texto.includes('RELATIVO'), abs.texto)
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(4) o pedido do dev: a suíte inteira não roda duas vezes')
{
  const SUITE = ['php artisan test', 'php artisan test --parallel', 'npm test', 'npx vitest run', 'pytest', 'docker run --rm -v "$PWD":/app imagem-php php artisan test']
  const RECORTE = ['php artisan test --filter=OsTest', 'php artisan test --testsuite=Contrato', 'php artisan test --testsuite Contrato', 'php artisan test tests/Feature/OsTest.php', 'npm test -- src/a.test.ts', 'pytest -k caso', 'node testar.mjs', 'php artisan test && rm x']
  ok('ehComandoDaSuiteInteira: a cabeça do corredor, com no máximo flags sem valor', SUITE.every((c) => T.ehComandoDaSuiteInteira(c)), SUITE.filter((c) => !T.ehComandoDaSuiteInteira(c)).join(' | '))
  ok('...filtro, suíte nomeada, arquivo, outro corredor e cauda de shell não são a suíte inteira', RECORTE.every((c) => !T.ehComandoDaSuiteInteira(c)), RECORTE.filter((c) => T.ehComandoDaSuiteInteira(c)).join(' | '))
  ok('...sem comando: não é', !T.ehComandoDaSuiteInteira(null) && !T.ehComandoDaSuiteInteira(undefined) && !T.ehComandoDaSuiteInteira('  '))

  // O caso real da fase 1: o comando decidido era `php artisan test`, o dev rodou a suíte (5m10) e a plataforma a rodou de novo (4m43).
  const base = { arquivo: 'tests/Unit/AtualizarOsDataTest.php', caso: 'tipa a abertura', situacao: 'ja-coberto', redundancia: 'a fase só troca a entrada de testes existentes', em: 'x', tentativa: 1 }
  const suite = T.blocoDoTesteDecididoParaODev({ ...base, comando: 'php artisan test' }, 'php artisan test', '/x/provas')
  ok('comando = suíte inteira: o pedido manda NÃO rodá-la, diz que a plataforma roda e devolve, e que o dev roda só os arquivos que tocou', suite.includes('NÃO rode a suíte inteira (`php artisan test`)') && suite.includes('a plataforma a roda ao fim da fase e devolve o resultado') && suite.includes('rode só os arquivos de teste que você tocou'), suite)
  ok('...e não sobra a ordem de rodar a suíte ("rode SÓ este arquivo, uma vez: `php artisan test`")', !suite.includes('rode SÓ este arquivo, uma vez: `php artisan test`'), suite)
  const filtro = T.blocoDoTesteDecididoParaODev({ ...base, comando: 'php artisan test tests/Unit/AtualizarOsDataTest.php --filter=tipa' }, 'php artisan test tests/Unit/AtualizarOsDataTest.php --filter=tipa', '/x/provas')
  ok('comando = filtro: o pedido segue como era (rode SÓ este arquivo, uma vez: <comando>)', filtro.includes('rode SÓ este arquivo, uma vez: `php artisan test tests/Unit/AtualizarOsDataTest.php --filter=tipa`') && !filtro.includes('NÃO rode a suíte inteira'), filtro)
  const semComando = T.blocoDoTesteDecididoParaODev(base, null, '/x/provas')
  ok('sem comando reconhecido: como era (o arquivo decidido)', semComando.includes('rode SÓ o arquivo `tests/Unit/AtualizarOsDataTest.php`, uma vez') && !semComando.includes('NÃO rode'), semComando)
  const novoComSuite = T.blocoDoTesteDecididoParaODev({ ...base, situacao: 'novo', comando: 'php artisan test' }, 'php artisan test', '/x/provas')
  ok('situação "novo" com a suíte como comando: escreve o caso e NÃO roda a suíte', novoComSuite.includes('Escreva SÓ este caso') && novoComSuite.includes('NÃO rode a suíte inteira'), novoComSuite)
  const varios = T.blocoDoTesteDecididoParaODev({ ...base, situacao: 'novo', comando: 'php artisan test', outros: [{ arquivo: 'tests/Unit/B.php', caso: 'b' }] }, 'php artisan test', '/x/provas')
  ok('vários casos com a suíte como comando: a lista dos casos e NÃO roda a suíte', varios.includes('Escreva ESTES 2 casos') && varios.includes('NÃO rode a suíte inteira') && !varios.includes('rode SÓ isto, uma vez: `php artisan test`'), varios)
  const migra = T.blocoDoTesteDecididoParaODev({ ...base, arquivo: 'tests/Apoio/os.php', situacao: 'migra-testes', comando: 'php artisan test' }, 'php artisan test', '/x/provas')
  ok('migra-testes com a suíte: o dev não a roda (a plataforma roda)', migra.includes('MIGRA testes') && migra.includes('NÃO rode a suíte inteira'), migra)
  const migraFiltro = T.blocoDoTesteDecididoParaODev({ ...base, arquivo: 'tests/Apoio/os.php', situacao: 'migra-testes', comando: 'php artisan test --testsuite=Contrato' }, 'php artisan test --testsuite=Contrato', '/x/provas')
  ok('migra-testes com filtro: o dev o roda uma vez', migraFiltro.includes('rode `php artisan test --testsuite=Contrato`, uma vez') && !migraFiltro.includes('NÃO rode'), migraFiltro)
  ok('o que a plataforma roda não muda: o comando montado segue sendo o decidido', T.comandoDoTesteDecidido('', { ...base, comando: 'php artisan test' }, [], undefined, (c) => c).comando === 'php artisan test')
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(5) a abertura da perna do techlead diz a ordem: decidir_teste, depois executar_fase')
{
  const P = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs')).href)
  const FRASE = 'primeiro `decidir_teste` e depois `executar_fase`'
  const ordem = (t) => t.includes(FRASE) && t.indexOf(FRASE) < t.indexOf('Siga o laço de fase')
  const pastaVazia = mkdtempSync(join(dir, 'atividade-'))
  const nova = P.promptDeAbertura('techlead', undefined, { sessao: 'nova', pasta: pastaVazia })
  ok('sessão nova, com a pasta da atividade (o caminho de sempre): a frase está na primeira linha, antes do laço de fase', ordem(nova), nova.slice(0, 600))
  const fork = P.promptDeAbertura('techlead', undefined, { sessao: 'fork', pasta: pastaVazia })
  ok('sessão por cópia da Arquiteta: idem', ordem(fork), fork.slice(0, 600))
  const retomada = P.promptDeAbertura('techlead', undefined, { sessao: 'retomada', origem: 'qa', pasta: pastaVazia })
  ok('retomada depois da QA ou do review: idem', retomada.includes(FRASE), retomada.slice(0, 600))
  const reserva = P.promptDeAbertura('techlead', undefined, { sessao: 'nova' })
  ok('sem a pasta (a reserva): idem', ordem(reserva), reserva.slice(0, 600))
  const outroPapel = P.promptDeAbertura('qa', undefined, { sessao: 'nova' })
  ok('a frase é só do techlead: a QA não a recebe', !outroPapel.includes('decidir_teste'), outroPapel.slice(0, 300))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(6) o dev não usa git stash: o contrato vivo (a semente de ponte/metodologia.md)')
{
  const metodologia = readFileSync(join(process.cwd(), 'ponte', 'metodologia.md'), 'utf8').replace(/\r\n/g, '\n')
  const executor = metodologia.slice(metodologia.indexOf('## Contrato do executor'), metodologia.indexOf('## Contrato da QA'))
  ok('o contrato do executor manda conferir vermelho antigo por git show <base>:<arquivo> ou git worktree add, nunca git stash', /git show <base>:<arquivo>/.test(executor) && /git worktree add/.test(executor) && /nunca `git stash`/.test(executor), executor.slice(0, 300))
  ok('...e manda rodar comando demorado em primeiro plano, sem laço de espera com pgrep/sleep', /PRIMEIRO plano/.test(executor) && /until/.test(executor) && /pgrep -f/.test(executor) && /provas\//.test(executor))
  ok('a regra mora só no contrato VIVO do executor, não no contrato v1 morto do fim do arquivo', metodologia.split('git stash').length === 2 && metodologia.indexOf('git stash') < metodologia.indexOf('## Contrato da arquiteta (v1'))
}

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? `\ntudo certo (${total} casos)\n` : `\n${falhas} falha(s) de ${total}.\n`)
process.exit(falhas === 0 ? 0 : 1)
