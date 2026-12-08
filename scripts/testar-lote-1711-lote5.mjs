#!/usr/bin/env node
/**
 * TESTE SECO do lote 5 de 17/11, que saiu do acompanhamento ao vivo da atividade "Api guarda a resposta do Auth por 1 minuto, e um
 * comando a apaga" (REIN, pasta `rein-2026-11-17-exec-spec-rein-api-guarda-a-resposta-do-auth-por-1-minuto-e`). Os textos são os REAIS
 * da atividade; a branch é provada com repositórios git de verdade, criados numa pasta temporária.
 *
 *   node scripts/testar-lote-1711-lote5.mjs
 *
 *  (1) a branch pedida que já existe no remoto com trabalho fora da base: a atividade continua a partir dela, sem recriar;
 *  (2) a lista de casos em marcadores: cada marcador é um caso, e o ";" de dentro fica no texto dele;
 *  (3) o caso que o dev nomeou no padrão do repositório é pareado (palavras com o camelCase aberto; depois, por sobra);
 *  (4) "o cartão de merge é recusado", no presente, é "sem merge" dito no pedido;
 *  (5) o documento citado sem o `docs/` na frente é da base da verdade; a saída da recusa não manda a `.IA` para uma fase de código;
 *  (6) o contrato do dev: teste de um arquivo com `timeout 120` do shell; os 10 min são do comando demorado;
 *  (7) o delta da fase compara o arquivo de antes da fase com o de agora, não com o último commit.
 */
import { buildSync } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
const dir = mkdtempSync(join(DIST_TESTE, 'lote-1711-lote5-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const A = await empacotar('src/main/arquiteta.ts', 'arquiteta.mjs')
const T = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'techlead.mjs')
const PE = await empacotar('src/main/agentes/prova-executada.ts', 'prova.mjs')

// ---------------------------------------------------------------------------------------------------------------------
// git de verdade: um remoto (bare) e um clone por repositório
// ---------------------------------------------------------------------------------------------------------------------
const ENV_GIT = { ...process.env, GIT_AUTHOR_NAME: 'lab', GIT_AUTHOR_EMAIL: 'lab@exemplo.test', GIT_COMMITTER_NAME: 'lab', GIT_COMMITTER_EMAIL: 'lab@exemplo.test', GIT_TERMINAL_PROMPT: '0' }
const g = (pasta, ...args) => execFileSync('git', args, { cwd: pasta, env: ENV_GIT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
const gOk = (pasta, ...args) => {
  try {
    g(pasta, ...args)
    return true
  } catch {
    return false
  }
}
const commit = (pasta, arquivo, conteudo, mensagem) => {
  mkdirSync(join(pasta, arquivo, '..'), { recursive: true })
  writeFileSync(join(pasta, arquivo), conteudo, 'utf8')
  g(pasta, 'add', arquivo)
  g(pasta, 'commit', '-q', '-m', mensagem)
  return g(pasta, 'rev-parse', 'HEAD')
}
function repositorio(raiz, nome) {
  const origem = join(raiz, `${nome}.git`)
  g(raiz, 'init', '-q', '--bare', '-b', 'homolog', origem)
  const clone = join(raiz, nome)
  g(raiz, 'clone', '-q', origem, clone)
  g(clone, 'checkout', '-q', '-B', 'homolog')
  commit(clone, 'README.md', 'base\n', 'base')
  g(clone, 'push', '-q', '-u', 'origin', 'homolog')
  return { nome, pasta: clone, origem, branchBase: 'homolog' }
}

console.log('\n(1) a branch pedida que já existe')
{
  const raiz = mkdtempSync(join(dir, 'git-'))
  const api = repositorio(raiz, 'Api')
  const web = repositorio(raiz, 'Web')
  // A `feat/x` do remoto: dois commits de uma atividade anterior, concluída sem merge (o caso da feat/web-por-base).
  g(api.pasta, 'checkout', '-q', '-b', 'feat/x')
  commit(api.pasta, 'config/auth.php', '<?php // por base\n', 'api por base')
  const pontaDaX = commit(api.pasta, 'app/ResolverBase.php', '<?php // resolver\n', 'resolver')
  g(api.pasta, 'push', '-q', 'origin', 'feat/x')
  g(api.pasta, 'checkout', '-q', 'homolog')
  const pontaDaBase = g(api.pasta, 'rev-parse', 'origin/homolog')

  const e = A.branchPedidaQueJaExiste(api.pasta, 'feat/x', 'origin/homolog')
  ok('1.1: a branch do remoto com dois commits fora da base é vista: remota, 2 à frente, nada só no clone', e.remota === true && e.aFrenteDaBase === 2 && e.soNoClone === 0, JSON.stringify(e))
  const nova = A.branchPedidaQueJaExiste(api.pasta, 'feat/nova', 'origin/homolog')
  ok('1.1: nome que não existe em lugar nenhum: nada a continuar', nova.remota === false && nova.aFrenteDaBase === 0 && nova.soNoClone === 0, JSON.stringify(nova))

  // O plano multi-repo: a atividade pede `feat/x` e toca só a Api.
  const gravado = { branches: null, partirDe: null }
  const atividades = { gravarBranches: (m) => (gravado.branches = m), gravarPartirDe: (m) => (gravado.partirDe = m) }
  const opts = { projeto: { apelido: 'lab', pasta: raiz, repositorios: [api, web] } }
  const atividade = (extra = {}) => ({ slug: 'lab-2026-11-17-teste', branchPedida: 'feat/x', fases: [{ numero: 1, repositorio: 'Api' }], ...extra })
  const r = A.criarBranchesPorRepositorio(opts, atividades, atividade())
  ok(
    '1.2: o caso real: a branch da atividade nasce da `feat/x` do remoto, e NÃO da base (os arquivos da branch estão no clone)',
    r.ok === true && g(api.pasta, 'rev-parse', '--abbrev-ref', 'HEAD') === 'feat/x' && g(api.pasta, 'rev-parse', 'HEAD') === pontaDaX && existsSync(join(api.pasta, 'app', 'ResolverBase.php')),
    JSON.stringify(r)
  )
  ok('1.2: a resposta diz que ela já existia e que a atividade continua, e a origem fica registrada como partir_de', /JÁ EXISTIA no remoto com 2 commit\(s\) fora da base/.test(r.mensagem) && gravado.partirDe?.Api === 'feat/x' && gravado.branches?.Api === 'feat/x', `${r.mensagem} · ${JSON.stringify(gravado)}`)
  ok('1.2: o repositório que a atividade não toca fica onde estava', g(web.pasta, 'rev-parse', '--abbrev-ref', 'HEAD') === 'homolog')

  // A branch que ESTA atividade já criou não é recriada: o commit dela fica.
  const daAtividade = commit(api.pasta, 'app/Novo.php', '<?php // fase 1\n', 'fase 1')
  const denovo = A.criarBranchesPorRepositorio(opts, atividades, atividade({ branches: { Api: 'feat/x' }, partirDe: { Api: 'feat/x' } }))
  ok('1.3: plano aprovado de novo com a branch já criada por esta atividade: nada é recriado, o commit dela continua na ponta', denovo.ok === true && g(api.pasta, 'rev-parse', 'HEAD') === daAtividade, JSON.stringify(denovo))

  // Commit que só existe no clone: a plataforma recusa em vez de tirá-lo da branch.
  g(api.pasta, 'checkout', '-q', 'homolog')
  const so = A.branchPedidaQueJaExiste(api.pasta, 'feat/x', 'origin/homolog')
  const recusa = A.criarBranchesPorRepositorio(opts, atividades, atividade())
  ok('1.4: a `feat/x` local tem um commit que não está no remoto nem na base: recusa, e a branch segue com ele', so.soNoClone === 1 && recusa.ok === false && /1 commit\(s\) que não estão na base nem no remoto/.test(recusa.mensagem) && g(api.pasta, 'rev-parse', 'feat/x') === daAtividade && g(api.pasta, 'rev-parse', '--abbrev-ref', 'HEAD') === 'homolog', `${JSON.stringify(so)} · ${JSON.stringify(recusa)}`)

  // Nome novo: nasce da base, como sempre.
  const outra = A.criarBranchesPorRepositorio(opts, atividades, atividade({ branchPedida: 'feat/outra' }))
  ok('1.5: nome que não existe: a branch nasce da base, com a frase de sempre', outra.ok === true && g(api.pasta, 'rev-parse', 'HEAD') === pontaDaBase && /Api \(de origin\/homolog\)/.test(outra.mensagem), JSON.stringify(outra))

  // Branch que já entrou inteira na base: nada a continuar, nasce da base.
  g(api.pasta, 'checkout', '-q', 'homolog')
  g(api.pasta, 'checkout', '-q', '-b', 'feat/entrou')
  commit(api.pasta, 'docs/x.md', 'x\n', 'doc')
  g(api.pasta, 'push', '-q', 'origin', 'feat/entrou')
  g(api.pasta, 'checkout', '-q', 'homolog')
  g(api.pasta, 'merge', '-q', '--ff-only', 'feat/entrou')
  g(api.pasta, 'push', '-q', 'origin', 'homolog')
  const entrou = A.branchPedidaQueJaExiste(api.pasta, 'feat/entrou', 'origin/homolog')
  ok('1.6: a branch do remoto que já está inteira na base não tem o que continuar', entrou.remota === true && entrou.aFrenteDaBase === 0 && entrou.soNoClone === 0, JSON.stringify(entrou))

  // Branch apagada no remoto: o clone ainda a lembra, mas ela não conta.
  g(web.pasta, 'checkout', '-q', '-b', 'feat/sumiu')
  commit(web.pasta, 'src/a.ts', 'a\n', 'a')
  g(web.pasta, 'push', '-q', 'origin', 'feat/sumiu')
  g(web.pasta, 'checkout', '-q', 'homolog')
  g(web.pasta, 'branch', '-q', '-D', 'feat/sumiu')
  g(web.origem, 'branch', '-q', '-D', 'feat/sumiu')
  const sumiu = A.branchPedidaQueJaExiste(web.pasta, 'feat/sumiu', 'origin/homolog')
  ok('1.7: a branch que sumiu do remoto não conta, mesmo com a ref ainda no clone', gOk(web.pasta, 'rev-parse', '--verify', '--quiet', 'refs/remotes/origin/feat/sumiu') && sumiu.remota === false && sumiu.aFrenteDaBase === 0, JSON.stringify(sumiu))

  // Na abertura: a branch pedida vira o partir_de do repositório em que ela existe.
  g(api.pasta, 'branch', '-q', '-f', 'feat/x', 'origin/feat/x')
  const abertura = A.partirDeDaBranchPedida(opts, 'feat/x', undefined, {})
  ok('1.8: na abertura, `feat/x` vira o partir_de da Api (e só dela), e a nota diz que a atividade continua a branch', abertura.mapa.Api === 'feat/x' && abertura.mapa.Web === undefined && /já existe no remoto com 2 commit\(s\) fora da `homolog`/.test(abertura.nota) && /NÃO é recriada da base/.test(abertura.nota), JSON.stringify(abertura))
  ok('1.8: o partir_de dito no pedido vence, e nome novo não vira partir_de de ninguém', Object.keys(A.partirDeDaBranchPedida(opts, 'feat/x', undefined, { Api: 'outra' }).mapa).length === 0 && A.partirDeDaBranchPedida(opts, 'feat/nunca-existiu', undefined, {}).nota === '')
  // 07/12 (Reforma Tributária, task 22624): a PO pediu `branch: "6.6.1"`, a base dos dois repositórios, e a atividade codou na base sem commit.
  ok('1.9: o nome pedido que é a base dos repositórios é apontado, em cada um que pode commitar', JSON.stringify(A.ondeABranchPedidaEhABase(opts, 'homolog', undefined)) === '["Api","Web"]', JSON.stringify(A.ondeABranchPedidaEhABase(opts, 'homolog', undefined)))
  ok('1.9: nome que não é base de ninguém passa, e o repositório só de leitura não conta', A.ondeABranchPedidaEhABase(opts, 'feat/x', undefined).length === 0 && JSON.stringify(A.ondeABranchPedidaEhABase({ projeto: { ...opts.projeto, repositorios: [api, { ...web, somenteLeitura: true }] } }, 'homolog', undefined)) === '["Api"]')
  ok('1.9: projeto de uma pasta só e sem base declarada: nada é recusado (a atividade pode continuar na branch em que o clone está)', A.ondeABranchPedidaEhABase({ projeto: { apelido: 'lab', pasta: api.pasta } }, 'homolog', undefined).length === 0)
  {
    // Uma pasta só, com o ambiente declarando a base: o nome da base é recusado; outro nome passa.
    mkdirSync(join(api.pasta, 'docs', '.IA', 'environment'), { recursive: true })
    writeFileSync(join(api.pasta, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify({ homologacao: { host: 'localhost', pasta: api.pasta, branchBase: 'homolog' } }), 'utf8')
    const uma = { projeto: { apelido: 'lab', pasta: api.pasta } }
    ok('1.9: uma pasta só, com o ambiente que declara a base: `homolog` é a base, `feat/y` não', JSON.stringify(A.ondeABranchPedidaEhABase(uma, 'homolog', 'homologacao')) === '["o projeto"]' && A.ondeABranchPedidaEhABase(uma, 'feat/y', 'homologacao').length === 0, JSON.stringify(A.ondeABranchPedidaEhABase(uma, 'homolog', 'homologacao')))
    // A troca de nome antes do ok do plano (campo "branch" de definir_fases e aprovar_plano) recusa pelo mesmo motivo, e nada é gravado.
    let renomeou = false
    const viva = { obterAtiva: () => ({ slug: 'lab-2026-12-07-teste', estado: 'aguardando-ok', fases: [] }), renomearBranch: () => ((renomeou = true), { ok: true, mensagem: '' }) }
    const troca = A.renomearBranchDaAtividade(opts, viva, 'homolog')
    ok('1.9: trocar o nome da branch para a base é recusado, diz de quem ela é a base e não grava nada', troca.ok === false && /é a branch BASE de Api, Web/.test(troca.mensagem) && /merge do fim/.test(troca.mensagem) && renomeou === false, troca.mensagem)
    const outra = A.renomearBranchDaAtividade(opts, viva, 'feat/task-22624')
    ok('1.9: trocar para um nome que não é base segue valendo', outra.ok === true && renomeou === true, outra.mensagem)
  }
}

console.log('\n(2) a lista de casos em marcadores')
{
  // O campo "teste" da fase 1, como a Arquiteta o escreveu.
  const TESTE =
    "docker run --rm ctrle7-php85-test:latest php artisan test --filter='AuthGuardado|BasePorEndereco|PorBase|C7Migrar|CtrlePopular' — tudo verde. Casos de AuthGuardadoTest:\n" +
    '- C1: dois GET api/v1/versao da teste05 com 59 s entre eles → Http::assertSentCount(1), os dois 200.\n' +
    '- C2: depois de 61 s, o Auth devolve versaoCtrle 6.6.1: o pedido em …/teste05/6.6.0/ dá 409 e o em …/teste05/6.6.1/ dá 200; assertSentCount(2).\n' +
    '- C8: com config auth_c7.validade_segundos 10, o pedido 11 s depois consulta de novo; com 0, todo pedido consulta.\n' +
    '- C3a: cinco pedidos seguidos da teste05 sem resposta guardada → assertSentCount(1), cinco 200.\n' +
    '- C3b: trava `auth_c7.trava.teste05` ocupada por outro dono, cópia presente e validade vencida → 200 pela cópia, assertSentCount(0); sem cópia → 503, assertSentCount(0).\n' +
    '- C3c: store de teste (Cache::extend) cuja trava, ao ser obtida, grava cópia e validade (o processo que terminou enquanto este esperava) → 200 e assertSentCount(0).\n' +
    "- C7: depois do prazo, Auth com timeout e cópia → 200 pela cópia e nenhuma consulta nos 30 s seguintes; sem cópia → 503; 500 'Falha ao carregar dados do sistema' sem cópia → 404; versão diferente → 409.\n" +
    '- C9: resposta guardada no prazo, `c7:migrar teste05` → o Auth é consultado (assertSentCount sobe 1) mesmo assim; o Auth devolveu servidor/versão novos, e o GET seguinte em 30 s usa a versão nova sem consultar; o mesmo por `ResolverBase::aplicarAoComando` direto (o caminho do ctrle:popular).\n' +
    '- a cópia continua lá depois de vencer a validade.\n' +
    'Falhou: qualquer vermelho, ou assertSentCount diferente do listado.'
  const lido = T.lerCasosDoPlano(TESTE)
  ok('2.1: o campo real da fase 1 tem 9 casos (eram 17, cortando também no ";" de dentro de cada item)', lido.casos.length === 9, `${lido.casos.length}: ${lido.casos.map((c) => c.slice(0, 40)).join(' | ')}`)
  ok('2.1: o ";" de dentro fica no texto do caso, e a linha "Falhou: …" depois da lista não é caso', lido.casos.some((c) => c.startsWith('C2:') && c.includes('; assertSentCount(2)')) && lido.casos.some((c) => c.startsWith('C7:') && c.includes('sem cópia → 503; 500')) && lido.casos.at(-1) === 'a cópia continua lá depois de vencer a validade' && !lido.casos.some((c) => /Falhou/.test(c)), lido.casos.at(-1))
  const emLinha = T.lerCasosDoPlano('`npm test` passa. Casos: nome vazio → 422; nome com 256 letras → 422; nome repetido → 409.')
  ok('2.2: a lista numa linha só, separada por ";", continua saindo um caso por trecho', emLinha.casos.length === 3 && emLinha.casos[2] === 'nome repetido → 409', emLinha.casos.join(' | '))
  const umSo = T.lerCasosDoPlano('Casos:\n- nome vazio → 422; com espaço → 422')
  ok('2.2: um marcador só não muda nada (vale o corte no ";" de sempre)', umSo.casos.length === 2, umSo.casos.join(' | '))
  const comAntes = T.lerCasosDoPlano('Casos: vazio → 422\n- C1: cheio → 200; com cabeçalho → 200\n- C2: repetido → 409')
  ok('2.2: o que vem antes do primeiro marcador continua contando, e cada marcador com rótulo é um caso', comAntes.casos.length === 3 && comAntes.casos[1] === 'C1: cheio → 200; com cabeçalho → 200', comAntes.casos.join(' | '))
  // O plano do CLI de tarefas (Laboratório, 16/11): marcadores sem rótulo na frente, e cada trecho entre ";" era um caso.
  const semRotulo = T.lerCasosDoPlano('Casos novos em testar.mjs:\n- `listar --arquivo A` → stdout contém "x"; `nova "y" --arquivo A` → A com 2 tarefas (C1, C2).\n- `--arquivo A nova "z"` → a tarefa z em A (C3).')
  ok('2.3: marcador que não abre com rótulo de critério segue cortado no ";" (cada trecho é um caso)', semRotulo.casos.length === 3, semRotulo.casos.join(' | '))
}

console.log('\n(3) o caso que o dev nomeou no padrão do repositório')
{
  const ARQUIVO = 'tests/Feature/AuthGuardadoTest.php'
  // A decisão do techlead (17:47:41) e os dez `it()` que o dev escreveu.
  const decidido = {
    situacao: 'novo',
    arquivo: ARQUIVO,
    caso: 'C1: dois GET api/v1/versao da teste05 com 59 s entre eles → Http::assertSentCount(1), os dois 200',
    outros: [
      'C2: depois de 61 s, o Auth devolve versaoCtrle 6.6.1: o pedido em teste05/6.6.0 dá 409 e o em teste05/6.6.1 dá 200',
      'C8: com auth_c7.validade_segundos 10, o pedido 11 s depois consulta de novo; com 0, todo pedido consulta',
      'C3a: cinco pedidos seguidos da teste05 sem resposta guardada → assertSentCount(1), cinco 200',
      'C3b: trava auth_c7.trava.teste05 ocupada, cópia presente e validade vencida → 200 pela cópia sem consulta; sem cópia → 503 sem consulta',
      'C3c: store de teste cuja trava, ao ser obtida, grava cópia e validade → atende sem consultar o Auth',
      'C7: depois do prazo, Auth com timeout e cópia → 200 pela cópia e nenhuma consulta nos 30 s seguintes; sem cópia → 503',
      "C7: 500 'Falha ao carregar dados do sistema' sem cópia → 404; versão diferente → 409",
      'C9: resposta guardada no prazo, c7:migrar teste05 consulta o Auth assim mesmo e o GET seguinte em 30 s usa a versão nova sem consultar',
      'C9: o mesmo por ResolverBase::aplicarAoComando direto (caminho do ctrle:popular)'
    ].map((caso) => ({ caso }))
  }
  const TITULOS = [
    'dois_pedidos_com_menos_de_60_segundos_consultam_o_auth_uma_vez',
    'depois_do_prazo_o_auth_e_consultado_e_a_versao_nova_passa_a_valer',
    'validade_segundos_muda_o_prazo_e_zero_consulta_o_auth_em_todo_pedido',
    'cinco_pedidos_seguidos_sem_resposta_guardada_consultam_o_auth_uma_vez',
    'trava_ocupada_atende_pela_copia_sem_consultar_e_sem_copia_responde_503',
    'pedido_que_espera_a_trava_atende_com_o_que_o_dono_gravou',
    'auth_com_timeout_depois_do_prazo_atende_pela_copia_e_nao_consulta_nos_30_segundos_seguintes',
    'falha_ao_carregar_dados_sem_copia_responde_404_e_versao_diferente_responde_409',
    'c7_migrar_consulta_o_auth_mesmo_no_prazo_e_renova_a_resposta_guardada',
    'aplicar_ao_comando_consulta_o_auth_mesmo_no_prazo_e_renova_a_resposta_guardada'
  ]
  const diffCom = (titulos) => `diff --git a/Ctrle7Api/${ARQUIVO} b/Ctrle7Api/${ARQUIVO}\nnew file mode 100644\n--- /dev/null\n+++ b/Ctrle7Api/${ARQUIVO}\n@@ -0,0 +1,300 @@\n+<?php\n${titulos.map((t) => `+it('${t}', function () {\n+    expect(true)->toBeTrue();\n+});`).join('\n')}\n`
  const faltam = T.casosDecididosForaDoDiff(decidido, diffCom(TITULOS))
  ok('3.1: os dez casos decididos e os dez testes do dev: nenhum caso falta (eram 2, e o julgar_fase foi recusado duas vezes)', faltam.length === 0, faltam.join(' | '))
  const reconhecidos = T.casosReconhecidosPorParafrase(decidido, diffCom(TITULOS))
  const c9 = reconhecidos.find((r) => r.caso.startsWith('C9: o mesmo por ResolverBase::aplicarAoComando'))
  const c1 = reconhecidos.find((r) => r.caso.startsWith('C1:'))
  ok('3.2: o C9 de `ResolverBase::aplicarAoComando` casa por palavras com `aplicar_ao_comando_…` (camelCase aberto)', c9?.titulo === TITULOS[9] && !c9.porSobra, JSON.stringify(c9))
  ok('3.2: o C1, que não tem duas palavras em comum com o título, é pareado por sobra com o único título livre, e o aviso diz isso', c1?.titulo === TITULOS[0] && c1.porSobra === true, JSON.stringify(c1))
  const semUm = T.casosDecididosForaDoDiff(decidido, diffCom(TITULOS.slice(1)))
  ok('3.3: o caso que o dev NÃO escreveu continua faltando (nove testes para dez casos)', semUm.length === 1, semUm.join(' | '))
  const semPalavras = { situacao: 'novo', arquivo: ARQUIVO, caso: 'alfa beta gama', outros: ['delta épsilon', 'zeta eta', 'teta iota', 'capa lambda'].map((caso) => ({ caso })) }
  const cinco = T.casosDecididosForaDoDiff(semPalavras, diffCom(['um_teste', 'outro_teste', 'terceiro', 'quarto_caso', 'quinto_caso']))
  ok('3.3: cinco casos sem nenhuma palavra em comum com os títulos não passam por sobra (nenhum casou: não é "quase todos")', cinco.length === 5, cinco.join(' | '))
  const umSo = T.casosDecididosForaDoDiff({ situacao: 'novo', arquivo: ARQUIVO, caso: 'alfa beta gama' }, diffCom(['um_teste_qualquer']))
  ok('3.3: um caso decidido e um teste qualquer no diff não fazem par (a regra de sempre)', umSo.length === 1, umSo.join(' | '))
}

console.log('\n(4) "sem merge" dito no presente')
{
  const pedido = (...linhas) => ['# Pedido recebido', '', ...linhas.map((l) => `> ${l}`), '', '## Outra seção'].join('\n')
  const REAL = '- No fim, o cartão de merge é recusado: a branch entra na `homolog` junto com o Web e o Ctrl-e, na fase 6.'
  ok('4.1: a frase real do pedido vale como "sem merge"', A.semMergeDitoNoPedido(pedido('## Decisões já tomadas', REAL)) === REAL.slice(2), String(A.semMergeDitoNoPedido(pedido(REAL))))
  ok('4.1: "os cartões de merge são recusados" e "o merge está recusado" também', !!A.semMergeDitoNoPedido(pedido('Os cartões de merge são recusados nesta etapa.')) && !!A.semMergeDitoNoPedido(pedido('O merge está recusado até a fase 6.')))
  ok('4.2: a condição ("se o cartão de merge for recusado, …") não é pedido de sem merge', A.semMergeDitoNoPedido(pedido('Se o cartão de merge for recusado, guarde a branch no remoto.')) === null)
  ok('4.2: as formas de antes continuam valendo (será recusado, serão recusados)', !!A.semMergeDitoNoPedido(pedido('No fim, o cartão de merge será recusado.')) && !!A.semMergeDitoNoPedido(pedido('os cartões de merge serão recusados')))
}

console.log('\n(5) o critério de documentação: caminho sem o docs/ e a saída da recusa')
{
  // O C10 da SPEC, como a PO o escreveu, e o que existe no repositório-dono da base da verdade.
  const C10 = 'quando se procura nos `docs/` da branch, não há mais "a cada pedido" sobre o Auth em `infra/ambientes.md`, `arquitetura/contrato-da-api.md`, `infra/publicacao.md`, `docs/README.md` e `README.md`'
  const noRepositorio = new Set(['docs/infra/ambientes.md', 'docs/arquitetura/contrato-da-api.md', 'docs/infra/publicacao.md', 'docs/README.md', 'README.md'])
  const existe = (c) => noRepositorio.has(c)
  ok('5.1: (controle) sem saber o que existe, `infra/ambientes.md` é lido como fora da base da verdade, e o passo "não escreve"', PE.documentosDoCriterio(C10).escreve === false)
  ok('5.1: com o repositório à mão, o caminho que existe como `docs/<caminho>` é da base da verdade: o passo do fechamento escreve', PE.documentosDoCriterio(C10, existe).escreve === true)
  const criterios = [{ id: 'C10', texto: C10 }]
  const fases = [{ nome: 'Código', instrucao: 'x', teste: 'y', atende: ['C1'] }]
  ok('5.2: o plano real deixa de ser recusado: o C10 fica para o `documentar` do fechamento', PE.problemasDeDocumentacaoSemFase(fases, criterios, ['C10'], { roda: true, motivo: '', existe }).length === 0, PE.problemasDeDocumentacaoSemFase(fases, criterios, ['C10'], { roda: true, motivo: '', existe }).join(' | '))
  ok('5.2: o arquivo que existe nos dois lugares (ou só fora de `docs/`) não é tratado como de `docs/`', PE.documentosDoCriterio('atualiza `infra/rede.md`', (c) => c === 'infra/rede.md' || c === 'docs/infra/rede.md').escreve === false && PE.documentosDoCriterio('atualiza `infra/rede.md`', (c) => c === 'infra/rede.md').escreve === false)
  // 24/11: o critério cita só o nome do arquivo (`publicacao.md`); o `acha` diz onde ele mora em `docs/`.
  const C7 = 'quando se lê o `publicacao.md`, a seção 3 não cita o OS3_FUSO; e o `ctrle-legado-api.md` descreve a chave fuso'
  const mora = { 'publicacao.md': ['docs/infra/publicacao.md'], 'ctrle-legado-api.md': ['docs/integracoes/ctrle-legado-api.md'] }
  const achaFalso = (n) => mora[n] ?? []
  const semDocs = () => false
  ok('5.4: o nome do arquivo sem pasta que existe uma vez em `docs/` é da base da verdade: escreve', PE.documentosDoCriterio(C7, semDocs, achaFalso).escreve === true)
  ok('5.4: (controle) sem o `acha`, o mesmo critério segue lido como fora de `docs/`', PE.documentosDoCriterio(C7, semDocs).escreve === false)
  ok('5.4: nome ambíguo (dois arquivos em `docs/`) segue como estava: não escreve', PE.documentosDoCriterio('lê o `publicacao.md`', semDocs, () => ['docs/infra/publicacao.md', 'docs/outro/publicacao.md']).escreve === false)
  ok('5.4: nome da `.IA` (o `acha` não a devolve) segue não escrevendo', PE.documentosDoCriterio('lê o `ARMADILHAS.md`', semDocs, () => []).escreve === false)
  ok('5.4: o plano com o C7 real deixa de ser recusado', PE.problemasDeDocumentacaoSemFase(fases, [{ id: 'C7', texto: C7 }], ['C7'], { roda: true, motivo: '', existe: semDocs, acha: achaFalso }).length === 0)
  const daIA = PE.problemasDeDocumentacaoSemFase(fases, [{ id: 'C11', texto: 'a armadilha fica registrada em `docs/.IA/ARMADILHAS.md`' }], ['C11'], { roda: true, motivo: '', existe })
  ok('5.3: critério que pede a `.IA`: a recusa não manda mais pôr numa fase de código (o envelope barra) e aponta o `para_documentar`', daIA.length === 1 && /uma fase de código também não escreve nela/.test(daIA[0]) && /para_documentar/.test(daIA[0]) && !/ponha o documento numa fase/.test(daIA[0]), daIA.join(' | '))
  const deFora = PE.problemasDeDocumentacaoSemFase(fases, [{ id: 'C12', texto: 'o passo a passo fica em `infra/rede.md`' }], ['C12'], { roda: true, motivo: '', existe: (c) => c === 'infra/rede.md' })
  ok('5.3: documento de fora de `docs/` (que uma fase de código pode escrever) segue com a saída de sempre', deFora.length === 1 && /ponha o documento numa fase que também entregue código/.test(deFora[0]), deFora.join(' | '))
}

console.log('\n(6) o contrato do dev e o tempo limite do teste')
{
  const metodologia = readFileSync(join(process.cwd(), 'ponte', 'metodologia.md'), 'utf8')
  const inicio = metodologia.indexOf('## Contrato do executor')
  const fim = metodologia.indexOf('\n## ', inicio + 10)
  const executor = metodologia.slice(inicio, fim < 0 ? undefined : fim)
  ok('6.1: o teste da fase leva `timeout 120` do shell, em segundos, e o que não termina está travado', /Rode o teste da fase, uma vez,[^\n]*`timeout 120` \(o comando do shell, em SEGUNDOS\)[^\n]*travado/.test(executor), executor.slice(executor.indexOf('3. **Rode'), executor.indexOf('3. **Rode') + 400))
  ok('6.2: os 10 min são o parâmetro da ferramenta, só para o comando demorado; o teste de um arquivo não é comando demorado', /parâmetro `timeout` da ferramenta Bash que couber \(em milissegundos, até 10 min; não é o comando `timeout` do shell/.test(executor) && /O teste de UM arquivo não é comando demorado/.test(executor) && !/com o `timeout` do Bash que couber \(até 10 min\)/.test(executor))
  ok('6.2: a regra do primeiro plano e do laço de espera continua lá', /PRIMEIRO plano/.test(executor) && /pgrep -f/.test(executor))
}

console.log('\n(7) o delta da fase')
{
  const raiz = mkdtempSync(join(dir, 'delta-'))
  const api = repositorio(raiz, 'Api')
  const linhas = (mudar = {}) => `${Array.from({ length: 40 }, (_, i) => mudar[i + 1] ?? `linha ${i + 1}`).join('\n')}\n`
  commit(api.pasta, 'app/ResolverBase.php', linhas(), 'resolver')
  commit(api.pasta, 'config/segredo.php', 'chave = 1\n', 'config')
  // Fase 1 (sem commit): muda a linha 5 e o arquivo protegido.
  writeFileSync(join(api.pasta, 'app/ResolverBase.php'), linhas({ 5: 'linha 5 da FASE 1' }), 'utf8')
  writeFileSync(join(api.pasta, 'config/segredo.php'), 'chave = 2\n', 'utf8')
  const diffDoProjeto = () => g(api.pasta, 'diff', 'HEAD', '--src-prefix=a/Api/', '--dst-prefix=b/Api/')
  const depoisDaFase1 = diffDoProjeto()
  // Começa a fase 2: a foto de antes, com o conteúdo guardado (menos o protegido).
  const foto = A.fotoDaArvoreDeTrabalho(api.pasta, { protegidos: ['config/segredo.php'] })
  ok('7.1: a foto de antes guarda o conteúdo do arquivo já mexido, e não o do protegido', gOk(api.pasta, 'cat-file', '-e', foto['app/ResolverBase.php']) && !gOk(api.pasta, 'cat-file', '-e', foto['config/segredo.php']), JSON.stringify(foto))
  // Fase 2 (sem commit): muda a linha 30 do mesmo arquivo, o protegido de novo e cria um arquivo.
  writeFileSync(join(api.pasta, 'app/ResolverBase.php'), linhas({ 5: 'linha 5 da FASE 1', 30: 'linha 30 da FASE 2' }), 'utf8')
  writeFileSync(join(api.pasta, 'config/segredo.php'), 'chave = 3\n', 'utf8')
  writeFileSync(join(api.pasta, 'app/Novo.php'), 'novo\n', 'utf8')
  const delta = A.deltaRealDaFase(api.pasta, foto, 'Api/', ['config/segredo.php'])
  const bloco = delta('Api/app/ResolverBase.php')
  ok('7.2: o delta do arquivo traz só a mudança da fase 2 (a linha 30), sem a da fase 1 (a linha 5)', typeof bloco === 'string' && (bloco.match(/^@@/gm) ?? []).length === 1 && bloco.includes('+linha 30 da FASE 2') && !bloco.includes('FASE 1') && bloco.startsWith('diff --git a/Api/app/ResolverBase.php b/Api/app/ResolverBase.php\n--- a/Api/app/ResolverBase.php\n+++ b/Api/app/ResolverBase.php\n@@'), String(bloco).slice(0, 600))
  ok('7.2: arquivo que a fase começou a mexer, arquivo de outro repositório e o protegido: vale o bloco de sempre (null)', delta('Api/app/Novo.php') === null && delta('Web/app/ResolverBase.php') === null && delta('Api/config/segredo.php') === null)
  ok('7.2: sem foto, ou com foto sem o conteúdo guardado: null (vale o bloco de sempre)', A.deltaRealDaFase(api.pasta, null, 'Api/')('Api/app/ResolverBase.php') === null && A.deltaRealDaFase(api.pasta, { 'app/ResolverBase.php': 'a'.repeat(40) }, 'Api/')('Api/app/ResolverBase.php') === null)

  // O pacote da fase 2: o `fase-2.delta.diff` com o delta de verdade, e o acumulado como sempre.
  const pasta = mkdtempSync(join(dir, 'atividade-'))
  const pacote = (opcoes) => T.gravarPacoteDaFase({ pasta }, { numero: 2, tentativa: 1 }, diffDoProjeto(), 'feito', { anterior: depoisDaFase1, ...opcoes })
  pacote({})
  const semDelta = readFileSync(join(pasta, 'fases', 'fase-2.delta.diff'), 'utf8')
  pacote({ deltaReal: delta })
  const comDelta = readFileSync(join(pasta, 'fases', 'fase-2.delta.diff'), 'utf8')
  const doArquivo = (diff) => diff.split(/(?=^diff --git )/m).find((b) => b.includes('app/ResolverBase.php')) ?? ''
  ok('7.3: (controle) sem o delta de verdade, o bloco do arquivo traz as duas mudanças (a da fase 1 também)', doArquivo(semDelta).includes('FASE 1') && doArquivo(semDelta).includes('FASE 2'))
  ok('7.3: com ele, o `fase-2.delta.diff` traz só a da fase 2, e o `fase-2.diff` acumulado segue com as duas', !doArquivo(comDelta).includes('FASE 1') && doArquivo(comDelta).includes('+linha 30 da FASE 2') && readFileSync(join(pasta, 'fases', 'fase-2.diff'), 'utf8').includes('FASE 1'), doArquivo(comDelta).slice(0, 500))
  ok('7.3: o protegido continua no delta com o bloco de sempre (contra o último commit), sem o conteúdo de antes ter sido guardado', comDelta.includes('config/segredo.php') && comDelta.includes('+chave = 3') && comDelta.includes('-chave = 1'))
}

rmSync(dir, { recursive: true, force: true })
if (falhas) {
  console.log(`\n${falhas} falha(s) de ${total}`)
  process.exit(1)
}
console.log(`\ntudo certo (${total})`)
process.exit(0)
