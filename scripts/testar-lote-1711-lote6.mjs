#!/usr/bin/env node
/**
 * TESTE SECO do lote 6 de 17/11, que saiu do acompanhamento ao vivo da atividade "Ctrl-e acha o C7 pelo Auth e liga o C7 por chave em
 * configuracao" (REIN, duas rodadas: `rein-2026-11-17-exec-spec-rein-ctrl-e-acha-o-c7-pelo-auth-e-liga-o-c7-por-ch` e `…-por-ch-2`).
 * Os textos são os REAIS da atividade; o que depende de git roda em repositórios de verdade, numa pasta temporária.
 *
 *   node scripts/testar-lote-1711-lote6.mjs
 *
 *  (1) a nota do Jean no cartão de conclusão não desfaz o "sem merge" do pedido (antes: seis recusas e dois cartões de merge);
 *  (2) a regra de escrita salva na ficha no meio da atividade chega à sessão que está rodando;
 *  (3) o escopo da SPEC que cita arquivo fora do "escrita só em" é dito à PO e ao Jean;
 *  (4) as guardas do `perguntar_ao_jean` não recusam a pergunta sobre a ficha;
 *  (5) o acerto do custo real que chega depois de fechar entra no `atividade.json` arquivado;
 *  (6) o cartão de conclusão sem merge diz onde cada branch ficou; a branch citada no pedido sem `partir_de` é avisada na abertura;
 *  (7) `bash -n` passa na sessão que só lê, e a recusa de uma cadeia diz o trecho.
 */
import { buildSync } from 'esbuild'
import { execFileSync } from 'node:child_process'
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
const dir = mkdtempSync(join(DIST_TESTE, 'lote-1711-lote6-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const A = await empacotar('src/main/arquiteta.ts', 'arquiteta.mjs')
const E = await empacotar('src/main/envelope.ts', 'envelope.mjs')
const R = await empacotar('src/main/repositorios.ts', 'repositorios.mjs')
const Q = await empacotar('src/main/agentes/ferramentas-qa.ts', 'qa.mjs')
const RP = await empacotar('src/main/receitaDePublicacao.ts', 'receita.mjs')
const S = await empacotar('src/main/atividades.ts', 'atividades.mjs')
const P = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs')).href)
const fonte = (arquivo) => readFileSync(join(process.cwd(), arquivo), 'utf8')

const ENV_GIT = { ...process.env, GIT_AUTHOR_NAME: 'lab', GIT_AUTHOR_EMAIL: 'lab@exemplo.test', GIT_COMMITTER_NAME: 'lab', GIT_COMMITTER_EMAIL: 'lab@exemplo.test', GIT_TERMINAL_PROMPT: '0' }
const g = (pasta, ...args) => execFileSync('git', args, { cwd: pasta, env: ENV_GIT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
const commit = (pasta, arquivo, conteudo, mensagem) => {
  mkdirSync(join(pasta, arquivo, '..'), { recursive: true })
  writeFileSync(join(pasta, arquivo), conteudo, 'utf8')
  g(pasta, 'add', arquivo)
  g(pasta, 'commit', '-q', '-m', mensagem)
}
function repositorio(raiz, nome, base = 'homolog') {
  const origem = join(raiz, `${nome}.git`)
  g(raiz, 'init', '-q', '--bare', '-b', base, origem)
  const clone = join(raiz, nome)
  g(raiz, 'clone', '-q', origem, clone)
  g(clone, 'checkout', '-q', '-B', base)
  commit(clone, 'README.md', 'base\n', 'base')
  g(clone, 'push', '-q', '-u', 'origin', base)
  return { nome, pasta: clone, branchBase: base }
}

// O pedido real, como fica no historico.md da atividade.
const FRASE_DO_PEDIDO = 'No fim, o cartão de merge é recusado. A branch fica no remoto, e o pull request para a `6.6.0.1` é aberto na fase 6, para a equipe do Ctrl-e revisar. Um push na `6.6.0.1` atualiza o teste05 sozinho.'
const historicoDoPedido = (...linhas) => ['# Pedido recebido', '', ...linhas.map((l) => `> ${l}`), '', '## Outra seção'].join('\n')
const HISTORICO = historicoDoPedido(
  '/exec-spec REIN',
  '# Ctrl-e acha o C7 pelo Auth e liga o C7 por chave em configuracao',
  '## Escopo',
  '- Ctrle, branch nova `feat/c7-por-base` a partir da `6.6.0.1`: `includes/classes/utilitarios/EmbutidoC7.php`, `api/v1/handoff.php`',
  '- Ctrle7Api, na branch `feat/web-por-base`, só a documentação que ainda manda definir `C7_URL`/`C7_ORIGEM`',
  '## Decisões já tomadas',
  `- ${FRASE_DO_PEDIDO}`
)
// A nota real que o Jean pôs no cartão de conclusão às 19:42:24.
const NOTA_DO_JEAN = 'Nota para a fase 6: os três docs foram para a branch feat/c7-por-base da Ctrle7Api, que sai da homolog, e não para a feat/web-por-base. Juntá-la na feat/web-por-base dá conflito no infra/publicacao.md. Na fase 6, junte essa branch na feat/web-por-base, resolva o conflito e releia os três docs contra o texto por base.'
const comentario = (texto, gate, em = '2026-11-17T22:42:24.822Z', id = 'cj-1') => ({ id, em, cartao: 'Aprovação', texto, ...(gate ? { gate } : {}) })

console.log('\n(1) a nota no cartão de conclusão não desfaz o "sem merge" do pedido')
{
  const frase = A.semMergeDitoNoPedido(HISTORICO)
  ok('1.1: a frase real do pedido é lida como sem merge', typeof frase === 'string' && frase.startsWith('No fim, o cartão de merge é recusado'), String(frase))
  const antesDaNota = A.pedidoDoJeanDeConcluirSemMerge({ comentariosDoJean: [], perguntasRespondidas: [] }, frase)
  ok('1.2: sem comentário: o pedido obriga (concluir sem o motivo é recusado antes do cartão de merge)', antesDaNota?.origem === 'pedido' && typeof A.recusaDoCartaoDeMergeContraOPedido(2, undefined, false, antesDaNota) === 'string')
  const comANota = A.pedidoDoJeanDeConcluirSemMerge({ comentariosDoJean: [comentario(NOTA_DO_JEAN, 'gate-conclusao')] }, frase)
  ok('1.3: com a NOTA real no cartão de conclusão, o pedido continua valendo (antes: null)', comANota?.origem === 'pedido' && comANota.depoisDeComentarAConclusao === true, JSON.stringify(comANota))
  ok('1.3: ...o `sem_producao_motivo` é aceito de novo (antes: "sem_producao_motivo recusado … abra o cartão de merge", seis vezes)', A.recusaDoSemMergeSemRecusaDoJean(2, undefined, false, comANota) === null)
  ok('1.3: ...e concluir SEM o motivo não é mais recusado: é a saída para quando ele quer o merge (sem laço no mesmo cartão)', A.recusaDoCartaoDeMergeContraOPedido(2, undefined, false, comANota) === null)
  const mudouDeIdeia = A.pedidoDoJeanDeConcluirSemMerge({ comentariosDoJean: [comentario(NOTA_DO_JEAN, 'gate-conclusao'), comentario('Mudei de ideia: pode fazer o merge agora.', 'gate-conclusao', '2026-11-17T22:50:00.000Z', 'cj-2')] }, frase)
  ok('1.4: se depois ele escreve que quer o merge, o pedido deixa de valer e o motivo volta a ser recusado', mudouDeIdeia === null && typeof A.recusaDoSemMergeSemRecusaDoJean(2, undefined, false, mudouDeIdeia) === 'string')
  const recusouOMerge = A.pedidoDoJeanDeConcluirSemMerge({ comentariosDoJean: [comentario(NOTA_DO_JEAN, 'gate-conclusao'), comentario('Merge recusado, pela decisão 9 da SPEC. Feche a atividade sem merge.', 'gate-merge', '2026-11-17T22:45:48.000Z', 'cj-2')] }, frase)
  ok('1.5: a recusa escrita no cartão de merge ("Feche a atividade sem merge") vale, com a origem dela', recusouOMerge?.origem === 'cj-2')
  ok('1.6: a resposta à conclusão não aprovada diz o que fazer com uma nota', /é uma NOTA/.test(fonte('src/main/arquiteta.ts')) && /a nota não desfaz o sem merge/.test(fonte('src/main/arquiteta.ts')))
}

console.log('\n(2) a regra de escrita salva na ficha chega à sessão que está rodando')
{
  const atuais = [
    { nome: 'Ctrle', pasta: '/p/Ctrle', branchBase: '6.6.0.1', escritaSoEm: ['api/v1'], mergeDoJean: true },
    { nome: 'Core', pasta: '/p/Core', branchBase: '6.6.0', somenteLeitura: true },
    { nome: 'Ctrle7Api', pasta: '/p/Ctrle7Api', branchBase: 'homolog' }
  ]
  const oCtrle = atuais[0]
  const novos = [
    { nome: 'Ctrle', pasta: '/p/Ctrle', branchBase: '6.6.0.1', escritaSoEm: ['api/v1', 'includes/classes'], mergeDoJean: true },
    { nome: 'Core', pasta: '/p/Core', branchBase: '6.6.0' },
    { nome: 'Ctrle7Api', pasta: '/p/Ctrle7Api', branchBase: 'main' },
    { nome: 'Novo', pasta: '/p/Novo', branchBase: 'main' }
  ]
  const r = P.aplicarRegrasRelidas(atuais, novos)
  ok('2.1: o "escrita só em" do Ctrle muda NO LUGAR (o mesmo objeto que as ferramentas guardam), e a frase diz o antes e o depois', atuais[0] === oCtrle && JSON.stringify(oCtrle.escritaSoEm) === '["api/v1","includes/classes"]' && r.mudancas.length === 1 && r.mudancas[0].includes('`includes/classes`') && r.mudancas[0].includes('antes: `api/v1`'), JSON.stringify(r))
  ok('2.2: o que mudaria o chão da atividade NÃO vale nesta sessão e é dito: só leitura retirado, base trocada, repositório novo', atuais[1].somenteLeitura === true && atuais[2].branchBase === 'homolog' && atuais.length === 3 && r.ignoradas.length === 3 && r.ignoradas.some((x) => x.includes('Core')) && r.ignoradas.some((x) => x.includes('de homolog para main')) && r.ignoradas.some((x) => x.includes('Novo')), JSON.stringify(r.ignoradas))
  const semMudanca = P.aplicarRegrasRelidas([{ nome: 'Ctrle', pasta: '/p/Ctrle', escritaSoEm: ['api/v1'] }], [{ nome: 'Ctrle', pasta: '/p/Ctrle', escritaSoEm: ['api/v1'] }])
  ok('2.3: lista igual: nada muda, nada a dizer', semMudanca.mudancas.length === 0 && semMudanca.ignoradas.length === 0)
  const apertou = [{ nome: 'Ctrle7Web', pasta: '/p/Web' }]
  const rApertou = P.aplicarRegrasRelidas(apertou, [{ nome: 'Ctrle7Web', pasta: '/p/Web', somenteLeitura: true, protegidos: ['.env'] }])
  ok('2.4: o que APERTA vale na hora: só leitura que entra e arquivo protegido novo', apertou[0].somenteLeitura === true && JSON.stringify(apertou[0].protegidos) === '[".env"]' && rApertou.mudancas.length === 2, JSON.stringify(rApertou))
  // 19/12 (task 22577): sem copiar `baseAndaSozinha`, o "vale já" do conector (mudar_regras_do_repositorio) seria mentira para a atividade em curso.
  const marcaCore = [{ nome: 'Core', pasta: '/p/Core', branchBase: '6.6.1' }]
  const rLiga = P.aplicarRegrasRelidas(marcaCore, [{ nome: 'Core', pasta: '/p/Core', branchBase: '6.6.1', baseAndaSozinha: true }])
  ok('2.5: a marca "base anda sozinha" que entra vale na hora, no mesmo objeto, e a frase diz o que muda', marcaCore[0].baseAndaSozinha === true && rLiga.mudancas.length === 1 && /merge commit/.test(rLiga.mudancas[0]), JSON.stringify(rLiga))
  const rDesliga = P.aplicarRegrasRelidas(marcaCore, [{ nome: 'Core', pasta: '/p/Core', branchBase: '6.6.1' }])
  ok('2.6: a marca que sai também vale na hora (volta a exigir avanço rápido) e o campo some do objeto', marcaCore[0].baseAndaSozinha === undefined && !('baseAndaSozinha' in marcaCore[0]) && rDesliga.mudancas.length === 1 && /avanço rápido/.test(rDesliga.mudancas[0]), JSON.stringify(rDesliga))
  const rIgual = P.aplicarRegrasRelidas([{ nome: 'Core', pasta: '/p/Core', baseAndaSozinha: true }], [{ nome: 'Core', pasta: '/p/Core', baseAndaSozinha: true }])
  ok('2.7: a marca igual dos dois lados não gera frase', rIgual.mudancas.length === 0)

  const arq = join(dir, 'arq-rein.repositorios.json')
  ok('2.5: sem o arquivo da web, nada a reler', P.listaDeRepositoriosMaisNova(arq, '2026-11-17T22:10:52.000Z') === null)
  writeFileSync(arq, JSON.stringify({ em: '2026-11-17T22:05:00.000Z', repositorios: novos }))
  ok('2.5: arquivo MAIS VELHO que a sessão (a lista dela já veio com a regra) é ignorado', P.listaDeRepositoriosMaisNova(arq, '2026-11-17T22:10:52.000Z') === null)
  writeFileSync(arq, JSON.stringify({ em: '2026-11-17T22:22:18.000Z', repositorios: novos }))
  const nova = P.listaDeRepositoriosMaisNova(arq, '2026-11-17T22:10:52.000Z')
  ok('2.5: arquivo mais novo que a sessão é lido (a hora do salvar de hoje, 19:22:18)', nova?.em === '2026-11-17T22:22:18.000Z' && nova.repositorios.length === 4)
  ok('2.5: e não volta a ser lido depois de aplicado (a hora dele passa a ser a da sessão)', P.listaDeRepositoriosMaisNova(arq, nova.em) === null)
  writeFileSync(arq, '{"em": "2026-11-17T23:00:00.000Z", "repositorios": [')
  ok('2.5: JSON pela metade (a web no meio da escrita) dá null, sem lançar', P.listaDeRepositoriosMaisNova(arq, '2026-11-17T22:10:52.000Z') === null)

  // A guarda do dev, com a regra de antes e com a de depois (a entrada pode ser a pasta ou o arquivo).
  const raiz = mkdtempSync(join(dir, 'home-'))
  const ctrle = join(raiz, 'projetos', 'rein', 'Ctrle')
  mkdirSync(join(ctrle, 'includes', 'classes', 'utilitarios'), { recursive: true })
  mkdirSync(join(ctrle, 'api', 'v1'), { recursive: true })
  const alvo = join(ctrle, 'includes', 'classes', 'utilitarios', 'EmbutidoC7.php')
  writeFileSync(alvo, '<?php\n')
  const ctx = (pastas) => ({ raiz, cwd: ctrle, multiRepo: true, escritaRestrita: [{ raiz: ctrle, nome: 'Ctrle', pastas: pastas.map((p) => join(ctrle, p)) }] })
  const antes = E.decidir('Write', { file_path: alvo, content: '<?php // novo\n' }, ctx(['api/v1']))
  ok('2.6: com a regra de antes, a guarda nega o EmbutidoC7 ("só se escreve em api/v1/")', antes.acao === 'estacionar' && /só se escreve em api\/v1\//.test(String(antes.motivo)), JSON.stringify(antes))
  ok('2.6: com a pasta incluída, passa', E.decidir('Write', { file_path: alvo, content: '<?php // novo\n' }, ctx(['api/v1', 'includes/classes'])).acao !== 'estacionar')
  ok('2.6: com o ARQUIVO incluído, passa também', E.decidir('Write', { file_path: alvo, content: '<?php // novo\n' }, ctx(['api/v1', 'includes/classes/utilitarios/EmbutidoC7.php'])).acao !== 'estacionar')

  const ponte = fonte('ponte/ponte-arquiteta.mjs')
  const arquiteta = fonte('src/main/arquiteta.ts')
  ok('2.7: a fiação: a ponte relê o arquivo da web e entrega `fichaMudou` às ferramentas; o retorno de toda ferramenta consulta', /const ARQUIVO_REPOSITORIOS = join\(SESSOES, `\$\{chaveArg\}\.repositorios\.json`\)/.test(ponte) && /\n {4}fichaMudou,\n/.test(ponte) && /opts\.fichaMudou\?\.\(\)/.test(arquiteta) && /A ficha do projeto mudou agora/.test(ponte))
  ok('2.8: a simulação da guarda negada pela ficha diz o caminho (perguntar ao Jean, a regra chega sozinha, não cancelar)', /Esta regra é da ficha do projeto/.test(arquiteta) && /Não cancele a atividade por isso/.test(arquiteta))
}

console.log('\n(3) o escopo da SPEC que cita arquivo fora do "escrita só em"')
{
  const pasta = '/p/rein/Ctrle'
  const existentes = new Set(['includes/classes/utilitarios/EmbutidoC7.php', 'includes/classes/utilitarios', 'includes/classes/login.php', 'includes/classes', 'includes', 'index_ssl.php', 'logout.php', 'api/v1/handoff.php', 'api/v1', 'api'].map((c) => `${pasta}/${c}`))
  const existe = (abs) => existentes.has(abs)
  // Os itens reais do "Dentro" do pedido.
  const dentro = [
    'Ctrle, branch nova `feat/c7-por-base` a partir da `6.6.0.1`: `includes/classes/utilitarios/EmbutidoC7.php`, `api/v1/handoff.php`, o que mais ler o `EmbutidoC7` e precisar mudar (`login.php`, `menu.php`, `index_ssl.php`, `logout.php`), `api/v1/README.md`, `api/v1/exemplos/handoff.sh`',
    'um SQL novo em `api/v1/sql/` que cria a chave, no molde do `002_configuracao_e_tipomov.sql`'
  ]
  const repos = (escritaSoEm) => [{ nome: 'Ctrle', pasta, escritaSoEm }, { nome: 'Ctrle7Api', pasta: '/p/rein/Ctrle7Api' }]
  const achados = R.escopoForaDaEscrita(dentro, repos(['api/v1']), existe)
  const caminhos = achados.map((a) => a.caminho).sort()
  ok('3.1: com a ficha só em api/v1, o EmbutidoC7 e os dois arquivos da raiz são acusados; o que é de api/v1, a branch e a versão, não', JSON.stringify(caminhos) === JSON.stringify(['includes/classes/utilitarios/EmbutidoC7.php', 'index_ssl.php', 'logout.php']), JSON.stringify(caminhos))
  const depois = R.escopoForaDaEscrita(dentro, repos(['api/v1', 'includes/classes']), existe).map((a) => a.caminho).sort()
  ok('3.2: com includes/classes na ficha, o EmbutidoC7 sai da lista', JSON.stringify(depois) === JSON.stringify(['index_ssl.php', 'logout.php']), JSON.stringify(depois))
  ok('3.3: projeto sem repositório com "escrita só em": nada', R.escopoForaDaEscrita(dentro, [{ nome: 'Ctrle', pasta }], existe).length === 0)
  ok('3.4: arquivo NOVO numa pasta que existe fora da regra é acusado; caminho que não existe em lugar nenhum, não', R.escopoForaDaEscrita(['criar `includes/classes/Novo.php` e `outra/coisa/x.php`'], repos(['api/v1']), existe).map((a) => a.caminho).join() === 'includes/classes/Novo.php')
  // A SPEC da segunda rodada (a que foi ao ar) cita os arquivos SÓ PELO NOME; os três moram em includes/classes.
  const dentroReal = ['Ctrle, branch feat/c7-por-base da 6.6.0.1: EmbutidoC7.php, api/v1/handoff.php, quem lê o EmbutidoC7 e precisar mudar (login.php, menu.php, index_ssl.php, logout.php), api/v1/README.md, api/v1/exemplos/handoff.sh', 'SQL novo em api/v1/sql/ que cria a chave C7_ATIVO, no molde do 002']
  const versionados = { 'EmbutidoC7.php': ['includes/classes/utilitarios/EmbutidoC7.php'], 'login.php': ['includes/classes/login.php'], 'menu.php': ['includes/classes/menu.php'], 'README.md': ['README.md', 'api/v1/README.md'] }
  const localizar = (_pasta, nome) => versionados[nome] ?? []
  const peloNome = R.escopoForaDaEscrita(dentroReal, repos(['api/v1']), existe, localizar).map((a) => a.caminho).sort()
  ok('3.4b: arquivo citado só pelo nome é achado onde mora: os três de includes/classes e os dois da raiz (o escopo real da segunda rodada)', JSON.stringify(peloNome) === JSON.stringify(['includes/classes/login.php', 'includes/classes/menu.php', 'includes/classes/utilitarios/EmbutidoC7.php', 'index_ssl.php', 'logout.php']), JSON.stringify(peloNome))
  ok('3.4b: com includes/classes na ficha sobram só os dois da raiz; nome que também existe dentro da regra (README.md) é ambíguo e fica de fora', JSON.stringify(R.escopoForaDaEscrita(dentroReal, repos(['api/v1', 'includes/classes']), existe, localizar).map((a) => a.caminho).sort()) === JSON.stringify(['index_ssl.php', 'logout.php']) && R.escopoForaDaEscrita(['mexer no README.md'], repos(['api/v1']), existe, localizar).length === 0)
  const paraOJean = R.avisoDoEscopoForaDaEscrita(achados, 'jean')
  ok('3.5: o aviso do cartão diz o repositório, a regra, os arquivos e onde mudar', paraOJean.includes('Ctrle') && paraOJean.includes('`api/v1`') && paraOJean.includes('`includes/classes/utilitarios/EmbutidoC7.php`') && paraOJean.includes('Configuração → Integrações → Repositórios') && paraOJean.includes('vale na atividade em curso'), paraOJean)
  ok('3.5: sem achado, sem aviso', R.avisoDoEscopoForaDaEscrita([], 'jean') === '' && R.avisoDoEscopoForaDaEscrita([], 'agente') === '')
  ok('3.6: a fiação: o retorno do `escrever_spec` e o cartão da SPEC levam o aviso', /avisoDoEscopoForaDaEscrita\(escopoForaDaEscrita\(\(args as/.test(fonte('src/main/arquiteta.ts')) && /avisoDoEscopoForaDaEscrita\(escopoForaDaEscrita\(\[\.\.\.spec\.dentro/.test(fonte('src/main/agentes/ferramentas-spec.ts')) && (fonte('src/main/arquiteta.ts') + fonte('src/main/agentes/ferramentas-spec.ts')).split('existsSync, arquivosVersionadosComONome').length === 3)
}

console.log('\n(4) as guardas do perguntar_ao_jean e a pergunta sobre a ficha')
{
  // As três perguntas reais recusadas às 19:16:15, 19:16:21 e 19:18:51.
  const p1 = 'A ficha do REIN diz que no Ctrle só se escreve em api/v1/, e a guarda do dev obedece a ela: simulei e a edição de includes/classes/utilitarios/EmbutidoC7.php é negada. Você amplia o "escrita só em" do Ctrle na Configuração → Repositórios para incluir includes/classes/utilitarios/EmbutidoC7.php e includes/classes/login.php (pode tirar no fim)?'
  const o1 = [{ rotulo: 'Já ampliei a ficha', porque: 'Você incluiu os dois arquivos no escritaSoEm do Ctrle; eu confiro com a guarda e sigo para o plano.' }, { rotulo: 'Cancelar a atividade', porque: 'A parte do Ctrl-e fica com a equipe dele, e a ficha continua só com api/v1.' }]
  const o2 = [{ rotulo: 'Incluí os dois arquivos', porque: 'Você mudou o escritaSoEm do Ctrle na ficha. Eu confiro na guarda e sigo para o plano.' }, o1[1]]
  ok('4.1: "eu confiro com a guarda" no PORQUÊ da opção é fala da Arquiteta: as duas perguntas reais passam', Q.problemaDeProvaPeloJean(p1, o1) === null && Q.problemaDeProvaPeloJean(p1, o2) === null, String(Q.problemaDeProvaPeloJean(p1, o1)))
  ok('4.2: no RÓTULO, que é a fala do Jean, "Eu provo C11 e C12 a olho" e "Eu confiro na tela" seguem recusados', typeof Q.problemaDeProvaPeloJean('Como fechamos?', [{ rotulo: 'Eu provo C11 e C12 a olho', porque: 'Você olha a tela.' }, { rotulo: 'Voltar à QA', porque: 'x' }]) === 'string' && typeof Q.problemaDeProvaPeloJean('Como fechamos?', [{ rotulo: 'Eu confiro na tela', porque: 'x' }, { rotulo: 'Voltar à QA', porque: 'x' }]) === 'string')
  ok('4.2: "você confere" no porquê e "a olho" na pergunta seguem recusados; com "Já tentei:", passa', typeof Q.problemaDeProvaPeloJean('Como fechamos?', [{ rotulo: 'Seguir', porque: 'Você confere o C3 na homologação.' }]) === 'string' && typeof Q.problemaDeProvaPeloJean('Pode provar a olho o C11?', []) === 'string' && Q.problemaDeProvaPeloJean('Já tentei: medir a tabela. Pode provar a olho o C11?', []) === null)
  const p3 = 'Já tentei: rodei de novo a simulação da guarda do dev depois da sua resposta. O Edit em includes/classes/utilitarios/EmbutidoC7.php continua negado. Não consigo ler a ficha, porque o cofre de acessos é fechado para mim. Hipóteses: a mudança não foi salva, ou a guarda casa só por pasta. O que você prefere?'
  const o3 = [{ rotulo: 'Salvei agora, confira de novo', porque: 'A ficha não estava salva, ou foi corrigida agora.' }, { rotulo: 'Gravar o plano mesmo assim', porque: 'A fase pode parar na guarda.' }]
  const f3 = 'A guarda do Ctrl-e ainda não deixa o dev mexer no EmbutidoC7, mesmo depois da sua mudança. Pode conferir se a ficha foi salva?'
  ok('4.3: a pergunta real sobre a ficha, com a opção "Salvei agora", não é "ação na tela"', RP.perguntaPedeAcaoNaTela(p3, f3, o3) === null, String(RP.perguntaPedeAcaoNaTela(p3, f3, o3)))
  ok('4.4: "preciso que você crie uma OS de teste no site" e a opção "Criei" seguem recusadas', typeof RP.perguntaPedeAcaoNaTela('Preciso que você crie uma OS de teste no site do C7 de homologação e diga o número.', undefined, [{ rotulo: 'Criei' }]) === 'string' && typeof RP.perguntaPedeAcaoNaTela('Qual o número?', undefined, [{ rotulo: 'Salvei a OS' }]) === 'string')
}

console.log('\n(5) o acerto do custo que chega depois de fechar')
{
  const home = mkdtempSync(join(dir, 'custo-'))
  const slug = 'rein-2026-11-17-exec-spec-rein-ctrl-e-acha-o-c7-pelo-auth-e-liga-o-c7-por-ch-2'
  const pasta = join(home, 'backlog', slug)
  mkdirSync(pasta, { recursive: true })
  // Os números reais gravados às 19:47:45 e o acerto que chegou às 19:47:56.
  writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ slug, titulo: 'x', estado: 'concluida', pasta, fases: [], custoFasesUsd: 1.363745, custoConducaoUsd: 3.3544907, custoTotalUsd: 4.7182357, custoPorPapelUsd: { po: 0.5689664, arquiteta: 2.3150218, techlead: 0.4705025 } }, null, 2))
  const svc = new S.AtividadeService({ home, projeto: { apelido: 'rein', pasta: join(home, 'projetos', 'rein') }, aoMudar: () => {} })
  const r = svc.somarCustoNaArquivada(slug, 'arquiteta', 0.683915)
  const lido = JSON.parse(readFileSync(join(pasta, 'atividade.json'), 'utf8'))
  ok('5.1: o acerto de US$ 0,68 entra no papel e nos totais do arquivo arquivado (4,72 vira 5,40)', r?.slug === slug && Math.abs(r.totalUsd - 5.4021507) < 1e-6 && Math.abs(lido.custoPorPapelUsd.arquiteta - 2.9989368) < 1e-6 && Math.abs(lido.custoTotalUsd - 5.4021507) < 1e-6 && Math.abs(lido.custoConducaoUsd - 4.0384057) < 1e-6 && lido.custoFasesUsd === 1.363745, JSON.stringify({ r, custo: lido.custoPorPapelUsd, total: lido.custoTotalUsd, conducao: lido.custoConducaoUsd }))
  ok('5.2: sem a pasta no backlog, slug estranho ou valor que não soma: null, sem lançar', svc.somarCustoNaArquivada('nao-existe', 'arquiteta', 0.1) === null && svc.somarCustoNaArquivada('../fora', 'arquiteta', 0.1) === null && svc.somarCustoNaArquivada(slug, 'arquiteta', 0) === null)
  const ponte = fonte('ponte/ponte-arquiteta.mjs')
  const arquiteta = fonte('src/main/arquiteta.ts')
  ok('5.3: a fiação: concluir e cancelar passam o slug ao fechar a conta, e a ponte soma o acerto de depois nele', (arquiteta.match(/opts\.fecharContaDaConducao\?\.\(a\?\.slug\)/g) ?? []).length === 2 && /svc\?\.somarCustoNaArquivada\?\.\(slugFechado, papelDaChamada, (?:ajusteUsd|doFimUsd)\)/.test(ponte) && /event: 'custo-final-corrigido'/.test(ponte))
}

console.log('\n(6) onde ficou, no cartão de conclusão sem merge; e a branch citada no pedido')
{
  const alvos = [
    { nome: 'Ctrle', branch: 'feat/c7-por-base', base: '6.6.0.1', commits: [{ sha: 'bc1de63e12b8', assunto: 'feat(c7): Ctrl-e acha o C7 pelo Auth e liga o C7 pela chave C7_ATIVO' }] },
    { nome: 'Ctrle7Api', branch: 'feat/c7-por-base', base: 'homolog', commits: [{ sha: '66b268fdb8e5', assunto: 'docs: base da verdade — Ctrl-e acha o C7 pelo Auth e liga o C7 por chave em configuracao' }] }
  ]
  const bloco = A.blocoOndeFicouSemMerge(alvos)
  ok('6.1: o cartão diz repositório, branch, de onde nasceu e os commits (o caso real: a documentação numa branch nascida da homolog)', bloco.includes('**Onde ficou (sem merge):**') && bloco.includes('- Ctrle7Api: branch `feat/c7-por-base`, nascida da base `homolog`, com 1 commit(s) à frente da `homolog`; os mais novos: "docs: base da verdade') && bloco.includes('- Ctrle: branch `feat/c7-por-base`, nascida da base `6.6.0.1`'), bloco)
  ok('6.1: com partir_de, a origem dita é a dele', A.blocoOndeFicouSemMerge(alvos, { Ctrle7Api: 'feat/web-por-base' }).includes('- Ctrle7Api: branch `feat/c7-por-base`, nascida de `feat/web-por-base`, com 1 commit(s) à frente da `homolog`'))
  ok('6.1: sem branch com commit, sem bloco', A.blocoOndeFicouSemMerge([]) === '')

  // git de verdade: a Ctrle7Api tem a feat/web-por-base no remoto, com 2 commits fora da homolog; o Ctrle não tem.
  const raiz = mkdtempSync(join(dir, 'git-'))
  const api = repositorio(raiz, 'Ctrle7Api', 'homolog')
  const ctrle = repositorio(raiz, 'Ctrle', '6.6.0.1')
  g(api.pasta, 'checkout', '-q', '-b', 'feat/web-por-base')
  commit(api.pasta, 'docs/infra/publicacao.md', 'por base\n', 'docs por base 1')
  commit(api.pasta, 'docs/integracoes/sessao-handoff.md', 'por base\n', 'docs por base 2')
  g(api.pasta, 'push', '-q', 'origin', 'feat/web-por-base')
  g(api.pasta, 'checkout', '-q', 'homolog')
  const opts = { projeto: { apelido: 'rein', pasta: raiz, repositorios: [api, ctrle] } }
  const nota = A.branchesDoPedidoSemPartirDe(opts, HISTORICO, 'feat/c7-por-base', undefined, {})
  ok('6.2: o pedido real cita `feat/web-por-base`, que existe no remoto da Ctrle7Api e ficou sem partir_de: a abertura avisa', nota.includes('- Ctrle7Api: `feat/web-por-base` existe no remoto com 2 commit(s) fora da `homolog`') && !nota.includes('- Ctrle:') && nota.includes('assumir_atividade') && nota.includes('partir_de'), nota)
  ok('6.2: com o partir_de dado para ela, sem aviso (a primeira rodada de hoje)', A.branchesDoPedidoSemPartirDe(opts, HISTORICO, 'feat/c7-por-base', undefined, { Ctrle7Api: 'feat/web-por-base' }) === '')
  // No vivo, o pedido real cita `6.6.0` (a versão do C7) e ela existe como branch no remoto do Ctrle: não é branch de trabalho.
  g(ctrle.pasta, 'checkout', '-q', '-b', '6.6.0')
  commit(ctrle.pasta, 'versao.txt', '6.6.0\n', 'versão 6.6.0')
  g(ctrle.pasta, 'push', '-q', 'origin', '6.6.0')
  g(ctrle.pasta, 'checkout', '-q', '6.6.0.1')
  ok('6.2: nome sem barra entre crases (`6.6.0`, uma versão) não é aviso, mesmo existindo como branch no remoto', A.branchesDoPedidoSemPartirDe(opts, historicoDoPedido('- o teste05 serve o C7 `6.6.0` pela `C7_URL`'), 'feat/c7-por-base', undefined, {}) === '')
  ok('6.2: a base e a branch da própria atividade, citadas no pedido, não são aviso; nem projeto de uma pasta só', A.branchesDoPedidoSemPartirDe(opts, historicoDoPedido('- na `homolog` e na `6.6.0.1`, branch `feat/c7-por-base`'), 'feat/c7-por-base', undefined, {}) === '' && A.branchesDoPedidoSemPartirDe({ projeto: { apelido: 'lab', pasta: raiz } }, HISTORICO, undefined, undefined, {}) === '')
}

console.log('\n(7) `bash -n` na sessão que só lê, e o trecho na recusa')
{
  // A linha real do revisor às 19:37:43 (o trecho da Api trocado por um `git log`, para não depender de outro clone).
  const real = 'git log -1 --oneline; php -l includes/classes/utilitarios/EmbutidoC7.php; php -l api/v1/handoff.php; php -l includes/classes/login.php; bash -n api/v1/exemplos/handoff.sh && echo sh-ok; git ls-remote origin 6.6.0.1'
  ok('7.1: a linha real do revisor (php -l, bash -n, git ls-remote) é só leitura', E.soLeComConferenciaDeSintaxe(real) === true)
  ok('7.1: `bash -n arquivo` e `sh -n arquivo` sozinhos também', E.soLeComConferenciaDeSintaxe('bash -n api/v1/exemplos/handoff.sh') && E.soLeComConferenciaDeSintaxe('sh -n deploy/entrada.sh'))
  const naoPassam = ['bash api/v1/exemplos/handoff.sh', 'bash -n x.sh > saida.txt', 'bash -n x.sh && rm y.txt', 'bash -n -c "rm x"', 'BASH_ENV=/tmp/x bash -n x.sh', 'bash -n $(echo x.sh)', 'bash -nx x.sh', 'bash -n x.sh y.sh', 'bash +n x.sh', 'cat a | bash']
  const passaram = naoPassam.filter((c) => E.soLeComConferenciaDeSintaxe(c))
  ok('7.2: só a forma exata vale: sem execução, redirecionamento, escrita ao lado, -c, variável na frente, $(…), outra opção ou dois arquivos', passaram.length === 0, passaram.join(' | '))
  const raiz = mkdtempSync(join(dir, 'rev-'))
  const cwd = join(raiz, 'projetos', 'rein', 'Ctrle')
  mkdirSync(cwd, { recursive: true })
  const revisor = { raiz, cwd, somenteLeitura: true, multiRepo: true }
  ok('7.3: na sessão de revisão a linha real passa; `bash arquivo` (execução) segue negado', E.decidir('Bash', { command: real }, revisor).acao !== 'estacionar' && E.decidir('Bash', { command: 'bash api/v1/exemplos/handoff.sh' }, revisor).acao === 'estacionar')
  ok('7.3: na consulta a ambiente compartilhado, `bash -n` segue negado', E.decidir('Bash', { command: 'bash -n api/v1/exemplos/handoff.sh' }, { ...revisor, papel: 'ambiente' }).acao === 'estacionar')
  const cadeia = E.decidir('Bash', { command: 'git log -1 --oneline; php -l a.php; rm -f b.txt; git status' }, revisor)
  ok('7.4: a recusa de uma cadeia diz QUAL trecho não é leitura', cadeia.acao === 'estacionar' && /O primeiro trecho da linha que não passa como leitura: `rm -f b\.txt`/.test(String(cadeia.motivo)), String(cadeia.motivo))
  const sozinho = E.decidir('Bash', { command: 'rm -f b.txt' }, revisor)
  ok('7.4: comando de um trecho só: a recusa fica como era', sozinho.acao === 'estacionar' && !/O primeiro trecho/.test(String(sozinho.motivo)), String(sozinho.motivo))
}

rmSync(dir, { recursive: true, force: true })
if (falhas) {
  console.log(`\n${falhas} falha(s) de ${total}`)
  process.exit(1)
}
console.log(`\ntudo certo (${total})`)
process.exit(0)
