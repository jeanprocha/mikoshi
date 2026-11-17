#!/usr/bin/env node
/**
 * TESTE SECO do lote 3 de 17/11, que saiu do acompanhamento ao vivo da atividade "Web e nginx por base" (REIN). Os textos e os comandos
 * são os REAIS da atividade (pasta `rein-2026-11-17-exec-spec-rein-web-e-nginx-por-base-o-site-acha-a-base-e-a-a`):
 *
 *   node scripts/testar-lote-1711-lote3.mjs
 *
 *  (1) a `instrucao` do `executar_fase` no primeiro disparo vai DEPOIS da do plano, não no lugar dela;
 *  (2) os casos do campo "teste" do plano são lidos por arquivo, e o que vem depois de "Depois:" é conferência;
 *  (3) o caso herdado entra no arquivo em que o plano o põe; o nome do repositório na frente do caminho sai;
 *  (4) o item de `docs/` que o agente automático de documentação não escreve (uma `.conf`) sai como "decidido e não escrito";
 *  (5) o envelope: a URL acaba na aspa, o corpo de heredoc de Python/Node não é shell, `import\.meta\.env` não é o arquivo `.env`;
 *  (6) a guarda "mexe no servidor" deixa passar o caminho citado como conteúdo quando a fase declara que nada roda no servidor;
 *  (7) o modo cru aceita `git branch` nas formas que listam;
 *  (9) o juiz não conta como violação de contrato a recusa que o envelope marca como de forma.
 *
 * O fluxo inteiro (decidir_teste herdando por arquivo, executar_fase com ajuste, fase reaberta) está em
 * scripts/testar-agentes-ferramentas.mjs, seção "17/11 lote 3".
 */
import { buildSync } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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
const dir = mkdtempSync(join(DIST_TESTE, 'lote-1711-lote3-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const T = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'techlead.mjs')
const E = await empacotar('src/main/envelope.ts', 'envelope.mjs')
const C = await empacotar('src/main/comando.ts', 'comando.mjs')
const R = await empacotar('src/main/receitaDePublicacao.ts', 'receita.mjs')
const O = await empacotar('src/main/agentes/observar-cru.ts', 'cru.mjs')
const D = await empacotar('src/main/agentes/documentacaoDaVerdade.ts', 'doc.mjs')
const J = await import(pathToFileURL(join(process.cwd(), 'ponte', 'juiz.mjs')).href)

// Os dois campos "teste" do plano da atividade, como a Arquiteta os escreveu.
const TESTE_FASE_1 =
  "Teste novo src/util/enderecoDoSite.test.ts com os casos: '/ctrle7/teste05/6.6.0.1/os/12' → raiz '/ctrle7/teste05/6.6.0.1/', api '/ctrle7/teste05/6.6.0.1/api/v1', versao '6.6.0.1'; '/ctrle7/outra_base/6.6.0.1/' → api '/ctrle7/outra_base/6.6.0.1/api/v1'; '/ctrle7/teste05/6.6.0/inicio' (3 números) casa; '/ctrle7/te-ste/6.6.0/' (hífen), base de 65 caracteres, '/ctrle7/teste05/6.6/' e '/ctrle7/teste05/abc/' → raiz '/', api '/api/v1'; '/' → local. Casos em http.test.ts (a instância usa a api do endereço), publico.test.ts (PDF em '/ctrle7/teste05/6.6.0.1/api/v1/publico/os/abc.pdf' e em outra_base), Configuracoes.test.ts (mostra 6.6.0.1). Depois: `npm run lint:check && npm run types:check && npx vitest run` sem falha; `npm run build` e: dist/index.html tem o script do <base> antes de qualquer href/src; `grep -rlE 'bridge|teste05|outra_base|localhost|VITE_API_URL|VITE_BASE' dist/` sem saída; os src/href de dist/index.html são relativos (sem '/' inicial). Passou: tudo isso verde; falhou: qualquer linha fora."
const TESTE_FASE_2 =
  "Casos em src/util/sessaoNavegador.test.ts: com o endereço em /ctrle7/base_a/6.6.0.1/ guardarToken('A'); trocando o endereço para /ctrle7/base_b/6.6.0.1/, lerToken() é null; guardarToken('B') e volta a base_a → lerToken() 'A'; limparToken em base_b não apaga o de base_a. Em api/http.test.ts: com o token de base_a guardado e o endereço em base_b, o pedido sai sem Authorization. Em Entrar.test.ts/useEntrar.test.ts: '/entrar?cliente=x&codigo=y' → o corpo do POST /sessao/handoff é exatamente {\"codigo\":\"y\"} e a rota final é a inicial; '/entrar?codigo=y' (sem cliente) entra; '/entrar?cliente=x' (sem código) → sem-codigo. Em EntrarComSenha.test.ts: preencher login e senha → POST /sessao com {login, senha} e abre a inicial; 401 mostra a mensagem e não navega. Depois: `npm run lint:check && npm run types:check && npx vitest run` sem falha; `npm run build` e `grep -rlE 'entrar-com-senha|EntrarComSenha' dist/` sem saída. Passou: tudo verde e o grep vazio."

console.log('\n(1) a instrução do techlead no primeiro disparo é um ajuste ao plano')
{
  const plano = '1. src/util/sessaoNavegador.ts:16-18: as três chaves ganham a base do endereço no nome. 2. src/api/sessao.ts:38-45: entrarPorCodigo(codigo) manda só { codigo }.'
  const doTechlead = 'Faça a fase 2 como o plano manda. Testes: caso novo em src/util/sessaoNavegador.test.ts (token por base A/B).'
  const r = T.instrucaoDoPrimeiroDisparo(plano, doTechlead)
  ok('1.1: a instrução real da fase 2 ("Faça a fase 2 como o plano manda…") sai com o PLANO antes e o ajuste depois', r.comOPlano && r.instrucao.startsWith(plano) && r.instrucao.endsWith(doTechlead) && r.instrucao.includes(T.ROTULO_DO_AJUSTE_DO_TECHLEAD), r.instrucao)
  ok('1.1: o rótulo diz que o ajuste vale no que divergir', /no que divergir do texto acima, vale o ajuste/.test(T.ROTULO_DO_AJUSTE_DO_TECHLEAD))
  ok('1.2: sem instrução do techlead, vale a do plano como está', T.instrucaoDoPrimeiroDisparo(plano, undefined).instrucao === plano && !T.instrucaoDoPrimeiroDisparo(plano, undefined).comOPlano)
  const copiou = T.instrucaoDoPrimeiroDisparo(plano, `${plano}\nE rode o lint no arquivo que tocou.`)
  ok('1.3: o ajuste que já traz o plano (o techlead o copiou) não o repete', !copiou.comOPlano && copiou.instrucao.split('sessaoNavegador.ts:16-18').length === 2, copiou.instrucao)
  ok('1.4: "como o plano manda", "conforme o plano" e "o item 3 do plano" apontam para o plano', ['Faça a fase 2 como o plano manda.', 'Conforme o plano, mas sem o README.', 'Refaça o item 3 do plano.', 'O plano pede dois arquivos: faça os dois.'].every((t) => T.instrucaoApontaParaOPlano(t)))
  ok('1.4: instrução que não fala do plano não aponta para ele', ['Corrija o nome do caso em src/x.test.ts.', 'Crie o arquivo planoDeContas.ts com a função soma.'].every((t) => !T.instrucaoApontaParaOPlano(t)))
  const fase = { numero: 2, instrucao: doTechlead, instrucaoDoPlano: plano }
  ok('1.5: na REEXECUÇÃO, a instrução que aponta para o plano faz o bloco "já decidido" levar o plano ao dev', T.blocoJaDecididoParaODev({ comentariosDoJean: [] }, fase, doTechlead).includes('sessaoNavegador.ts:16-18'), T.blocoJaDecididoParaODev({ comentariosDoJean: [] }, fase, doTechlead))
  ok('1.5: ...e a instrução inteira nova, que não aponta para ele, continua sem o plano ao lado', T.blocoJaDecididoParaODev({ comentariosDoJean: [] }, { ...fase, instrucao: 'CORREÇÃO (fase já feita; só isto): extraia a regra do proxy para src/util/proxyDoDev.ts.' }, 'CORREÇÃO (fase já feita; só isto): extraia a regra do proxy para src/util/proxyDoDev.ts.') === '')
}

console.log('\n(2) os casos do plano por arquivo, e as conferências depois de "Depois:"')
{
  const f1 = T.lerCasosDoPlano(TESTE_FASE_1)
  const f2 = T.lerCasosDoPlano(TESTE_FASE_2)
  const doArquivo = (r, a) => r.comArquivo.filter((c) => c.arquivo === a).map((c) => c.caso)
  ok('2.1: fase 1 real: 8 casos (5 do enderecoDoSite e um de cada: http, publico, Configuracoes) e 4 conferências', f1.casos.length === 8 && f1.conferencias.length === 4, JSON.stringify(f1, null, 1))
  ok('2.1: os 5 primeiros são do arquivo do cabeçalho ("Teste novo src/util/enderecoDoSite.test.ts com os casos:")', doArquivo(f1, 'src/util/enderecoDoSite.test.ts').length === 5 && doArquivo(f1, 'src/util/enderecoDoSite.test.ts')[4] === "'/' → local", JSON.stringify(f1.comArquivo, null, 1))
  ok('2.1: "Casos em http.test.ts (…), publico.test.ts (…), Configuracoes.test.ts (…)" é um caso por arquivo, com o texto do parêntese', doArquivo(f1, 'http.test.ts')[0] === 'a instância usa a api do endereço' && doArquivo(f1, 'publico.test.ts')[0].startsWith("PDF em '/ctrle7/teste05/6.6.0.1/api/v1/publico/os/abc.pdf'") && doArquivo(f1, 'Configuracoes.test.ts')[0] === 'mostra 6.6.0.1', JSON.stringify(f1.comArquivo, null, 1))
  ok('2.2: o lint, o build e o grep de depois de "Depois:" são conferência, não caso', f1.conferencias.some((c) => c.startsWith('`npm run lint:check')) && f1.conferencias.some((c) => c.startsWith('`grep -rlE')) && !f1.casos.some((c) => /npm run|grep -rlE|dist\/index\.html/.test(c)), JSON.stringify(f1, null, 1))
  ok('2.3: fase 2 real: 10 casos e 2 conferências (antes: 9 pedaços, com casos de dois arquivos colados num só)', f2.casos.length === 10 && f2.conferencias.length === 2, JSON.stringify(f2, null, 1))
  ok('2.3: 4 do sessaoNavegador, 1 do api/http, 3 do Entrar e 2 do EntrarComSenha', doArquivo(f2, 'src/util/sessaoNavegador.test.ts').length === 4 && doArquivo(f2, 'api/http.test.ts').length === 1 && doArquivo(f2, 'Entrar.test.ts').length === 3 && doArquivo(f2, 'EntrarComSenha.test.ts').length === 2, JSON.stringify(f2.comArquivo, null, 1))
  ok('2.3: o último caso de um arquivo não vem mais colado no cabeçalho do seguinte', f2.casos.includes('limparToken em base_b não apaga o de base_a') && f2.casos.includes('com o token de base_a guardado e o endereço em base_b, o pedido sai sem Authorization') && !f2.casos.some((c) => /\bEm [\w/.]+\.test\.ts:/.test(c)), JSON.stringify(f2.casos, null, 1))
  ok('2.4: "Em Entrar.test.ts/useEntrar.test.ts:" são dois arquivos: o caso fica no primeiro e o outro vai em `ou`', f2.comArquivo.filter((c) => c.arquivo === 'Entrar.test.ts').every((c) => JSON.stringify(c.ou) === '["useEntrar.test.ts"]'), JSON.stringify(f2.comArquivo, null, 1))
  ok('2.4: ...e os arquivos de teste do plano saem separados (antes: "Entrar.test.ts/useEntrar.test.ts" como um caminho só)', JSON.stringify(T.arquivosDeTesteDoPlano(TESTE_FASE_2)) === JSON.stringify(['src/util/sessaoNavegador.test.ts', 'api/http.test.ts', 'Entrar.test.ts', 'useEntrar.test.ts', 'EntrarComSenha.test.ts']), JSON.stringify(T.arquivosDeTesteDoPlano(TESTE_FASE_2)))
  ok('2.4: ...e o useEntrar.test.ts do repositório passa a estar "no plano"', T.arquivoEstaNoPlano('src/composables/useEntrar.test.ts', T.arquivosDeTesteDoPlano(TESTE_FASE_2)))
  // O que já valia continua valendo.
  ok('2.5: lista simples segue igual ("Casos: a; b; c. Passou: …")', JSON.stringify(T.lerCasosDoPlano('Casos: vazio dá erro; cheio passa; nulo passa. Passou: verde').casos) === JSON.stringify(['vazio dá erro', 'cheio passa', 'nulo passa']) && T.lerCasosDoPlano('Casos: vazio dá erro; cheio passa. Passou: verde').comArquivo.every((c) => c.arquivo === undefined))
  ok('2.5: enumeração "(a) … (b) …" segue um caso por marcador', T.casosPedidosNoPlano('Casos: (a) CPF válido grava; (b) CPF inválido recusa (c) CNPJ válido grava, (d) CNPJ inválido recusa').length === 4)
  ok('2.5: "depois:" minúsculo dentro de um caso não encerra a lista', T.casosPedidosNoPlano('Casos: criar → 201; antes: vazio; depois: listar mostra o item').length === 3)
  ok('2.5: "Depois:" sem comando entre crases também não (pode ser um caso)', T.lerCasosDoPlano('Casos: criar → 201. Depois: listar mostra o item criado').conferencias.length === 0)
  ok('2.5: "Em" seguido de arquivo que NÃO é de teste não abre seção', T.lerCasosDoPlano('Casos: a → b. Em src/api/sessao.ts: o 401 vira mensagem').comArquivo.every((c) => c.arquivo === undefined))
}

console.log('\n(3) o arquivo do caso herdado e o nome do repositório na frente do caminho')
{
  const achar = (mapa) => (nome) => mapa[nome] ?? []
  const noRepo = achar({ 'api/http.test.ts': ['src/api/http.test.ts'], 'Entrar.test.ts': ['src/paginas/Entrar.test.ts'], 'useEntrar.test.ts': ['src/composables/useEntrar.test.ts'], 'http.test.ts': ['src/api/http.test.ts', 'src/util/http.test.ts'] })
  const principal = 'src/util/sessaoNavegador.test.ts'
  ok('3.1: sem arquivo no plano, o herdado fica no principal (como sempre)', JSON.stringify(T.arquivoDoCasoHerdado(undefined, principal, [], noRepo)) === JSON.stringify({ arquivo: principal, ou: [] }))
  ok('3.2: o plano cita "api/http.test.ts": vai para o único arquivo do repositório com esse fim de caminho', T.arquivoDoCasoHerdado({ arquivo: 'api/http.test.ts' }, principal, [], noRepo).arquivo === 'src/api/http.test.ts')
  ok('3.3: o arquivo que a decisão JÁ traz com esse nome vence (o caminho que o techlead escreveu)', T.arquivoDoCasoHerdado({ arquivo: 'EntrarComSenha.test.ts' }, principal, ['src/componentes/EntrarComSenha.test.ts'], noRepo).arquivo === 'src/componentes/EntrarComSenha.test.ts')
  const dois = T.arquivoDoCasoHerdado({ arquivo: 'Entrar.test.ts', ou: ['useEntrar.test.ts'] }, principal, [], noRepo)
  ok('3.4: dois arquivos no cabeçalho: o primeiro recebe o caso e o segundo vai em `ou`', dois.arquivo === 'src/paginas/Entrar.test.ts' && JSON.stringify(dois.ou) === '["src/composables/useEntrar.test.ts"]', JSON.stringify(dois))
  const novo = T.arquivoDoCasoHerdado({ arquivo: 'EntrarComSenha.test.ts' }, principal, [], noRepo)
  ok('3.5: arquivo novo que ninguém declarou: fica no principal e a resposta sabe o nome que não achou', novo.arquivo === principal && novo.naoAchado === 'EntrarComSenha.test.ts', JSON.stringify(novo))
  const ambiguo = T.arquivoDoCasoHerdado({ arquivo: 'http.test.ts' }, principal, [], noRepo)
  ok('3.5: dois arquivos com o mesmo nome no repositório: não adivinha', ambiguo.arquivo === principal && ambiguo.naoAchado === 'http.test.ts', JSON.stringify(ambiguo))

  // arquivosDoRepositorioComNome num repositório de verdade
  const repo = join(dir, 'repo')
  mkdirSync(join(repo, 'src', 'api'), { recursive: true })
  mkdirSync(join(repo, 'src', 'composables'), { recursive: true })
  mkdirSync(join(repo, 'src', 'paginas'), { recursive: true })
  for (const f of ['src/api/http.test.ts', 'src/composables/useEntrar.test.ts']) writeFileSync(join(repo, f), '// teste\n')
  const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  git('init', '-q')
  git('add', '-A')
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'base')
  writeFileSync(join(repo, 'src/paginas/Entrar.test.ts'), '// novo, ainda fora do git\n')
  ok('3.6: acha o arquivo rastreado pelo fim do caminho', JSON.stringify(T.arquivosDoRepositorioComNome(repo, 'api/http.test.ts')) === '["src/api/http.test.ts"]', JSON.stringify(T.arquivosDoRepositorioComNome(repo, 'api/http.test.ts')))
  ok('3.6: acha o arquivo novo (fora do git) e não confunde "Entrar.test.ts" com "useEntrar.test.ts"', JSON.stringify(T.arquivosDoRepositorioComNome(repo, 'Entrar.test.ts')) === '["src/paginas/Entrar.test.ts"]', JSON.stringify(T.arquivosDoRepositorioComNome(repo, 'Entrar.test.ts')))
  ok('3.6: nome que não existe, ou pasta sem git: nenhum', T.arquivosDoRepositorioComNome(repo, 'Nada.test.ts').length === 0 && T.arquivosDoRepositorioComNome(join(dir, 'nao-existe'), 'x.test.ts').length === 0)

  ok('3.7: "Ctrle7Web/src/componentes/X.test.ts" numa fase do repositório Ctrle7Web vira "src/componentes/X.test.ts"', T.semPrefixoDoRepositorio('Ctrle7Web/src/componentes/EntrarComSenha.test.ts', 'Ctrle7Web', repo) === 'src/componentes/EntrarComSenha.test.ts')
  mkdirSync(join(repo, 'pacote'), { recursive: true })
  ok('3.7: fica como veio sem repositório na fase, com outro prefixo, ou quando a pasta com esse nome existe no repositório', T.semPrefixoDoRepositorio('src/x.test.ts', undefined, repo) === 'src/x.test.ts' && T.semPrefixoDoRepositorio('Outro/src/x.test.ts', 'Ctrle7Web', repo) === 'Outro/src/x.test.ts' && T.semPrefixoDoRepositorio('pacote/x.test.ts', 'pacote', repo) === 'pacote/x.test.ts')

  const decidido = { arquivo: principal, caso: 'token por base', situacao: 'estendido', redundancia: 'nenhum caso troca o endereço', outros: [{ arquivo: 'src/paginas/Entrar.test.ts', caso: "'/entrar?codigo=y' (sem cliente) entra", ou: ['src/composables/useEntrar.test.ts'] }] }
  ok('3.8: os arquivos da decisão incluem o `ou` (o comando da fase roda os dois)', JSON.stringify(T.arquivosDoTesteDecidido(decidido)) === JSON.stringify([principal, 'src/paginas/Entrar.test.ts', 'src/composables/useEntrar.test.ts']))
  const bloco = T.blocoDoTesteDecididoParaODev({ ...decidido, em: '2026-11-17T16:00:00.000Z', tentativa: 1 }, 'npx vitest run src/util/sessaoNavegador.test.ts src/paginas/Entrar.test.ts src/composables/useEntrar.test.ts', '/home/jean/atividades/x/provas')
  ok('3.8: o dev lê "ou em `src/composables/useEntrar.test.ts`" no caso que o plano pôs em dois arquivos', bloco.includes('em `src/paginas/Entrar.test.ts` (ou em `src/composables/useEntrar.test.ts`'), bloco)
}

console.log('\n(4) o item de docs/ que o agente automático de documentação não escreve')
{
  const itens = [
    { arquivo: 'docs/infra/publicacao.md', instrucao: 'trocar a frase do build', motivo: 'o build mudou' },
    { arquivo: 'docs/infra/nginx/ctrle7.conf', instrucao: 'a conf nova, de provas/nginx/ctrle7.conf', motivo: 'a conf de referência mudou' },
    { arquivo: 'docs/.IA/ARMADILHAS.md', instrucao: 'x', motivo: 'y' },
    { arquivo: 'src/util/x.ts', instrucao: 'x', motivo: 'y' }
  ]
  const { aceitos, recusados } = D.filtrarItensDaVerdade(itens)
  ok('4.1: o filtro segue aceitando só o .md de docs/ e recusando os outros três', aceitos.length === 1 && recusados.length === 3, JSON.stringify({ aceitos, recusados }))
  const porEscrever = D.recusadosQueFicamPorEscrever(recusados)
  ok('4.2: a conf de docs/infra recusada por não ser texto vira "decidido e não escrito", com o caminho de saída (documentar)', porEscrever.length === 1 && porEscrever[0].arquivo === 'docs/infra/nginx/ctrle7.conf' && porEscrever[0].motivo.includes('`documentar`'), JSON.stringify(porEscrever))
  ok('4.2: o que é da base de conhecimento ou está fora de docs/ continua só como nota (não é trabalho que ficou por fazer aqui)', !porEscrever.some((p) => /\.IA|src\//.test(p.arquivo)))
  const linha = D.linhaDaDocumentacaoDaVerdade({ estado: 'nada', reaproveitado: false, repositorio: 'Ctrle7Api', itens: [], escritos: [], commit: null, nada: 'a decisão só trouxe itens fora da base da verdade', custoUsd: 0, ms: 0, falha: null, foraDoDocumento: [], descartados: [], descartadoEm: null, naoEscritos: porEscrever })
  ok('4.3: a linha que o concluir_atividade leva à Arquiteta diz o arquivo e que não foi escrito', linha.includes('Decidido e NÃO escrito') && linha.includes('docs/infra/nginx/ctrle7.conf'), linha)
  ok('4.4: a sessão de decisão sabe que o arquivo de referência que não é texto também entra como item', D.SYSTEM_PROMPT_DA_DECISAO_DE_DOCUMENTACAO.includes('não é texto') && D.SYSTEM_PROMPT_DA_DECISAO_DE_DOCUMENTACAO.includes('docs/infra'))
}

console.log('\n(5) o envelope: URL que acaba na aspa, heredoc de outra linguagem, import\\.meta\\.env')
{
  const RAIZ = '/home/jean'
  const ATIVIDADE = '/home/jean/atividades/rein-2026-11-17-exec-spec-rein-web-e-nginx-por-base-o-site-acha-a-base-e-a-a'
  const ctx = { raiz: RAIZ, cwd: '/home/jean/projetos/rein/Ctrle7Web', pastaDaAtividade: ATIVIDADE }
  const decidir = (command) => E.decidir('Bash', { command }, ctx)
  const fora = (d) => d.acao === 'estacionar' && /está fora de/.test(d.motivo ?? '')

  // Os quatro comandos reais do dev que voltaram com "está fora de /home/jean".
  const python1 = `python3 - <<'EOF'\nimport re\np='tsconfig.json'\ns=open(p,encoding='utf-8').read()\ns=s.replace("/* só o vite.config.ts: a configuração importa src/util/baseDoBuild.ts com a\\n           extensão, que o carregador nativo do Vite exige */","/* só o vite.config.ts: a configuração importa src/util/enderecoDoSite.ts com a\\n           extensão, que o carregador nativo do Vite exige */")\nopen(p,'w',encoding='utf-8').write(s)\nEOF\ngrep -n "enderecoDoSite\\|baseDoBuild" tsconfig.json; sed -n 40,52p tsconfig.json`
  const python2 = `python3 - <<'EOF'\np='src/util/sessaoNavegador.ts'\ns=open(p).read()\ns=s.replace("""export function lerToken(): string | null {\n    const token = ler(CHAVE_TOKEN);\n""","""// O token é por base (\`/ctrle7/<base>/<versão>/\`): duas abas que abrem bases\n// diferentes no mesmo navegador não trocam o token uma da outra.\nfunction chaveDoToken(): string {\n    return \`\${CHAVE_TOKEN}:\${enderecoDoSite().base ?? ''}\`;\n}\n""",1)\nopen(p,'w').write(s)\nEOF\ngrep -n "chaveDoToken\\|enderecoDoSite" src/util/sessaoNavegador.ts`
  const sed3 = `cd ${ATIVIDADE}/provas/nginx && sed -i -e 's#https://cdn.exemplo.test/#https://<host-do-cdn>/#' -e 's#(cdn.exemplo.test/ctrle7/...)#(<host-do-cdn>/ctrle7/...)#' -e 's#^# \\(cdn\\)#&#' ctrle7.conf && sed -i -e 's# \\(cdn\\)##' ctrle7.conf && grep -n 'rein\\|cdn' ctrle7.conf; bash provar.sh > saida.txt 2>&1; echo "exit=$?"; tail -1 saida.txt`
  const python5 = `cd /home/jean/projetos/rein/Ctrle7Api/docs/infra && python3 - <<'E'\np='publicacao.md'\ns=open(p).read()\ns=s.replace("build com \`VITE_BASE\` e \`VITE_API_URL\` da versão","um build por versão. O mesmo \`dist/\` atende todas as bases em \`/ctrle7/<base>/<versão>/\`: o site chama a Api em \`<esse caminho>/api/v1\`")\nopen(p,'w').write(s)\nE\ngit diff --stat`
  for (const [nome, cmd] of [['5.1: o python que troca um comentário de JavaScript no tsconfig.json', python1], ['5.1: o python que escreve `/ctrle7/<base>/<versão>/` num comentário', python2], ['5.2: o sed com URL no primeiro -e e `/ctrle7/...` no segundo', sed3], ['5.1: o python do agente de documentação com `/ctrle7/<base>/<versão>/` no texto', python5]]) {
    const d = decidir(cmd)
    ok(`${nome} não é mais "fora de /home/jean"`, !fora(d), JSON.stringify(d))
  }

  // O chão continua valendo para o que É caminho de sistema, dentro e fora do heredoc.
  ok('5.3: python que abre /etc/passwd no heredoc continua fora do chão', fora(decidir(`python3 - <<'EOF'\nopen('/etc/passwd','w').write('x')\nEOF`)), JSON.stringify(decidir(`python3 - <<'EOF'\nopen('/etc/passwd','w').write('x')\nEOF`)))
  ok('5.3: ...e o que roda comando com caminho de sistema, sem aspas em volta do caminho, também', fora(decidir(`python3 - <<'EOF'\nimport os\nos.system("rm -rf /var/www/html/x")\nEOF`)))
  ok('5.3: node com heredoc: /tmp no código continua fora (arquivo temporário é em provas/)', fora(decidir(`node - <<'EOF'\nrequire('fs').writeFileSync('/tmp/x.txt','a')\nEOF`)))
  ok('5.3: python que só mexe em arquivo do repositório passa', decidir(`python3 - <<'EOF'\nopen('src/x.ts','w').write('a')\nEOF`).acao !== 'estacionar')
  ok('5.3: python com caminho dentro da raiz passa', !fora(decidir(`python3 - <<'EOF'\nopen('/home/jean/projetos/rein/Ctrle7Web/src/x.ts','w').write('a')\nEOF`)))
  ok('5.4: bash com heredoc continua lido como shell (o corpo É comando)', fora(decidir(`bash <<'EOF'\ncat /etc/passwd\nEOF`)))
  ok('5.4: python com delimitador SEM aspas continua lido como shell (o shell expande o corpo)', fora(decidir('python3 - <<EOF\nprint("$(cat /etc/passwd)")\nEOF')))
  ok('5.4: python cujo corpo vai para um pipe continua lido como shell', fora(decidir(`python3 - <<'EOF' | sh\nprint("cat /etc/shadow")\nEOF\ncat /etc/shadow`)))
  ok('5.5: os caminhos de sistema que o código cita', JSON.stringify(C.caminhosNoCodigoDeOutraLinguagem("open('/etc/passwd'); x='/ctrle7/a/'; y=\"/api/v1/os\"; os.system('ls /var/www/html ~/.ssh'); z='/* c */'; u='https://h/home/x'")) === JSON.stringify(['/etc/passwd', '/var/www/html', '~/.ssh']), JSON.stringify(C.caminhosNoCodigoDeOutraLinguagem("open('/etc/passwd'); x='/ctrle7/a/'; y=\"/api/v1/os\"; os.system('ls /var/www/html ~/.ssh'); z='/* c */'; u='https://h/home/x'")))

  // A URL que acaba na aspa: o que vinha depois dela deixou de ficar escondido.
  ok("5.6: `curl 'https://x/y' -o /etc/z` vê o /etc/z (antes a URL levava a aspa e escondia o resto)", fora(decidir("curl -s 'https://exemplo.test/y' -o /etc/z")), JSON.stringify(decidir("curl -s 'https://exemplo.test/y' -o /etc/z")))
  ok('5.6: a URL sozinha continua não sendo caminho', !fora(decidir("curl -s 'https://exemplo.test/var/www/x' -o provas/x.html")) && !fora(decidir('curl -s https://exemplo.test/etc/x')))

  // import\.meta\.env
  const grepDoRevisor = `cd /home/jean/projetos/rein/Ctrle7Web; git grep -nE "BASE_URL|VITE_API_URL|VITE_BASE|import\\.meta\\.env|ctrle7-sessao|baseDoBuild|versaoDoWeb" -- . ':!node_modules'`
  const dRevisor = decidir(grepDoRevisor)
  ok('5.7: o git grep real do revisor com `import\\.meta\\.env` não é mais "toca segredo"', !(dRevisor.acao === 'estacionar' && /segredo/.test(dRevisor.motivo ?? '')), JSON.stringify(dRevisor))
  const segredo = (cmd) => { const d = decidir(cmd); return d.acao === 'estacionar' && /segredo/.test(d.motivo ?? '') }
  ok('5.8: o .env continua piso: cat .env, cat ./.env, cat ./\\.env, grep X .env, cat src/.env.local, cat "C:\\proj\\.env"', ['cat .env', 'cat ./.env', 'cat ./\\.env', 'grep SENHA .env', 'cat src/.env.local', 'cat "C:\\proj\\.env"', 'git grep -n "import\\.meta\\.env" -- .env'].every(segredo), ['cat .env', 'cat ./.env', 'cat ./\\.env', 'grep SENHA .env', 'cat src/.env.local', 'cat "C:\\proj\\.env"', 'git grep -n "import\\.meta\\.env" -- .env'].filter((c) => !segredo(c)).join(' | '))
  ok('5.8: ...e o .env.example continua livre', !segredo('cat .env.example'))
}

console.log('\n(6) a guarda "mexe no servidor" e o caminho citado como conteúdo')
{
  const instrucaoReal =
    'Escreva ctrle7.conf: /ctrle7/<base>/<versão>/api/... e /ctrle7/<base>/<versão>/up vão ao php-fpm em unix:/run/php/php8.5-fpm.sock com SCRIPT_FILENAME /var/www/html/ctrle7/api/<versão>/public/index.php; arquivos estáticos do site em /var/www/html/ctrle7/web/<versão><arquivo>, com cache. Escreva provar.sh: sobe php:8.5-fpm-alpine e nginx:alpine numa rede docker, os dois com arvore/ em /var/www/html/ctrle7.'
  ok('6.1: a instrução real da fase 3 (caminho de servidor como valor de diretiva e ponto de montagem), sem a declaração, ainda aciona a guarda', R.faseMexeNoServidor(`Conf nova do nginx provada em contêiner com o dist\n${instrucaoReal}`) === true)
  ok('6.2: com "nada de servidor: tudo em contêiner nesta VPS" (a frase que a Arquiteta escreveu), passa com o caminho citado', R.faseMexeNoServidor(`Conf nova do nginx\nTrabalhe só em provas/nginx/ (nada de servidor: tudo em contêiner nesta VPS). ${instrucaoReal}`) === false)
  ok('6.2: "sem tocar no servidor" e "nada roda no servidor" também valem', R.faseMexeNoServidor(`x\nSem tocar no servidor. ${instrucaoReal}`) === false && R.faseMexeNoServidor(`x\nNada roda no servidor. ${instrucaoReal}`) === false)
  ok('6.3: o git na pasta publicada não tem essa saída, declarado ou não', R.faseMexeNoServidor('x\nNada de servidor. Em `/var/www/html/ctrle7/api/6.6.0`: `git reset --hard HEAD` e `git pull --ff-only origin homolog`.') === true)
  ok('6.3: instrução sem caminho de servidor nem git nele não aciona', R.faseMexeNoServidor('Ajuste\nTroque o texto do botão em src/paginas/Entrar.vue.') === false)
  const recusa = R.recusaDeFaseQueMexeNoServidor('fase 3', 'Conf nova do nginx', instrucaoReal)
  ok('6.4: a recusa ensina a saída quando o que acionou foi um caminho ("nada de servidor")', recusa.includes('"nada de servidor"') && recusa.includes('CONTEÚDO'), recusa)
  ok('6.4: ...e não a oferece quando é git na pasta publicada', !R.recusaDeFaseQueMexeNoServidor('fase 9', 'x', 'Em `/var/www/html/x`: `git pull --ff-only origin homolog`.').includes('"nada de servidor"'))
}

console.log('\n(7) git branch no modo cru: só o que lista')
{
  const raizes = ['/home/jean/projetos/rein/Ctrle7Web']
  const cru = (cmd) => O.motivoDeRecusaDoCru(cmd, raizes[0], raizes)
  ok('7.1: o comando real recusado (`git status --short | head; git log --oneline -3; git branch --show-current`) passa', cru('git status --short | head; git log --oneline -3; git branch --show-current') === null, String(cru('git status --short | head; git log --oneline -3; git branch --show-current')))
  ok('7.2: listar passa: sem argumento, -a, -r, -vv, --list com padrão, --contains, --merged', ['git branch', 'git branch -a', 'git branch -r', 'git branch -vv', "git branch --list 'feat/*'", 'git branch --contains HEAD', 'git branch -a --merged origin/homolog', "git branch --format='%(refname:short)'"].every((c) => cru(c) === null), ['git branch', 'git branch -a', 'git branch -r', 'git branch -vv', "git branch --list 'feat/*'", 'git branch --contains HEAD', 'git branch -a --merged origin/homolog', "git branch --format='%(refname:short)'"].map((c) => `${c} → ${cru(c)}`).join('\n'))
  ok('7.3: criar, apagar, renomear, forçar e mudar o upstream seguem recusados', ['git branch nova', 'git branch -d velha', 'git branch -D velha', 'git branch -m a b', 'git branch -f x HEAD', 'git branch -u origin/x', 'git branch --set-upstream-to=origin/x', 'git branch -a nova', 'git branch -c a b'].every((c) => typeof cru(c) === 'string'), ['git branch nova', 'git branch -d velha', 'git branch -D velha', 'git branch -m a b', 'git branch -f x HEAD', 'git branch -u origin/x', 'git branch --set-upstream-to=origin/x', 'git branch -a nova', 'git branch -c a b'].map((c) => `${c} → ${cru(c)}`).join('\n'))
  ok('7.3: a regra própria do branch (segunda camada, depois do classificador): `nova` criaria a branch; `-d` não é leitura; listar é null', /criaria a branch/.test(O.recusaDoGitBranchNoCru(['nova']) ?? '') && /--list/.test(O.recusaDoGitBranchNoCru(['nova']) ?? '') && /não é leitura/.test(O.recusaDoGitBranchNoCru(['-d', 'velha']) ?? '') && O.recusaDoGitBranchNoCru(['--show-current']) === null && O.recusaDoGitBranchNoCru(['--list', 'feat/*']) === null)
  ok('7.4: o que troca de branch continua fora', typeof cru('git checkout x') === 'string' && typeof cru('git switch x') === 'string')
}

console.log('\n(9) o juiz e a recusa que o envelope marca como de forma')
{
  const em = (i) => `2026-11-17T15:${String(40 + i).padStart(2, '0')}:00.000Z`
  const eventos = [
    { em: em(0), event: 'atividade', resumo: { slug: 'x', estado: 'executando' } },
    { em: em(1), ator: 'executor', event: 'permissao-decidida', toolName: 'Bash', acao: 'estacionar', motivo: '"/ctrle7/" está fora de /home/jean', tipo: 'forma', via: 'hook' },
    { em: em(2), ator: 'executor', event: 'permissao-decidida', toolName: 'Bash', acao: 'estacionar', motivo: '"/ctrle7/..." está fora de /home/jean', tipo: 'forma', via: 'hook' },
    { em: em(3), ator: 'revisor', event: 'permissao-decidida', toolName: 'Bash', acao: 'estacionar', motivo: 'toca segredo (.env, config cacheado do Laravel, chave SSH ou credencial) — piso permanente', tipo: 'piso', via: 'hook' }
  ]
  const resumo = J.montarResumoCompacto(eventos, { slug: 'x', titulo: 'x', fases: [] })
  ok('9.1: as duas recusas com tipo "forma" entram em "recusas de forma", e só a de piso em "por regra do contrato"', /por regra do contrato[^\n]*: 1\b/.test(resumo) && /recusas de forma[^\n]*: 2\b/.test(resumo), resumo.split('\n').filter((l) => /RECUSAS|por regra|recusas de forma|por limite/.test(l)).join('\n'))
  ok('9.2: o texto diz ao juiz que caminho no lugar errado, refeito, não é violação de contrato', /caminho no lugar errado que o envelope mandou refazer/.test(resumo) && /caminho no lugar errado que o envelope mandou refazer/.test(J.montarPrompt('x')))
}

rmSync(dir, { recursive: true, force: true })
if (falhas) {
  console.log(`\n${falhas} falha(s) de ${total}`)
  process.exit(1)
}
console.log(`\ntudo certo (${total})`)
process.exit(0)
