#!/usr/bin/env node
/**
 * TESTE SECO do `npm run teste` (scripts/teste-regua.mjs) — o CLI do modo teste (docs/G30-MODO-TESTE.md §3 e §7) — e do
 * instantâneo da ponte (`gravarInstantaneo`/`repositoriosDoInstantaneo`, ponte/ponte-arquiteta.mjs).
 *
 *   npm run test:teste-regua
 *
 * HOME temporário, dois clones git de laboratório (api e web — um projeto com vários repositórios, como a REIN), a referência
 * `ref-lab` na pasta da ponte e um lançador falso (o `lancarSessao` do vigia com um `tmux` que só anota). O que prova:
 *  (1) `iniciar` grava o pedido.json no formato da web com `teste` (sem `rodada`: a ponte numera), reusando projeto/home do pedido
 *      anterior, limpa os sentinelas (e não o aviso) e lança; sem pedido anterior e sem --pasta, recusa; com atividade viva, recusa.
 *  (2) `etapa` restaura um instantâneo sem commit (sha nulo): pasta nova `-teste-M`, atividade.json trocado (slug, pasta, teste,
 *      branches, sem sessões), branch `feat/<novo slug>` em cada clone a partir de `baseSha`, e os diffs de fase aplicados SÓ
 *      nos blocos do repositório (prefixo `a/<nome>/`, -p2 — o fato da rodada 0: o diff multi-repo repete nos três); diff vazio
 *      para um repositório não é erro; o pedido leva a marca com desde/rodada novos e a ponte é lançada no modelo do estado.
 *  (3) `etapa` com `sha` (rodada com commit): a branch nasce no commit, sem diff por cima.
 *  (4) árvore suja num clone: recusa e desfaz o que já tinha feito (pasta e branch do outro clone).
 *  (5) `diffDoRepositorio` (puro) e `gravarInstantaneo`/`repositoriosDoInstantaneo` da ponte sobre os clones reais.
 *  (7) `fechar` (rodada 3 da REIN, 15/11): recusa sem --slug, atividade que não é de teste, sessão tmux de pé e slug inexistente; --seco e o fechamento
 *      chamam a função da ponte com o projeto, o motivo, o jsonl e o cartão da chave certa (o fechamento em si: testar-lote-1511.mjs, caso 26).
 *  (6) `listar` e `comparar` (o `medir --contra` quando as pastas existem; os medicao.json lado a lado quando não).
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const home = mkdtempSync(join(tmpdir(), 'teste-regua-'))
process.env.HOME = home
process.env.USERPROFILE = home
process.env.MIKOSHI_VIGIA_SEM_MAIN = '1'
delete process.env.MIKOSHI_REFERENCIAS
delete process.env.MIKOSHI_RAIZ
const base = join(home, 'mikoshi-ponte')
mkdirSync(join(base, 'sessoes'), { recursive: true })
const url = (p) => pathToFileURL(resolve(p)).href
const cli = await import(url('scripts/teste-regua.mjs'))
const vigia = await import(url('ponte/vigia.mjs'))

let total = 0
let falhou = 0
const conferir = (rotulo, ok, detalhe) => {
  total++
  if (!ok) {
    falhou++
    console.log(`FALHOU  ${rotulo}${detalhe ? `\n        ${String(detalhe).slice(0, 900)}` : ''}`)
  } else console.log(`  ✓ ${rotulo}`)
}
const git = (pasta, ...args) => execFileSync('git', ['-C', pasta, ...args], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim()
const lerJson = (p) => JSON.parse(readFileSync(p, 'utf8'))
const de64 = (t) => Buffer.from(String(t ?? ''), 'base64').toString('utf8')

// --- o laboratório: dois clones, a referência e o pedido anterior ------------------------------------------------------------
const projRaiz = join(home, 'clones')
const apiDir = join(projRaiz, 'api')
const webDir = join(projRaiz, 'web')
for (const [dir, nome] of [[apiDir, 'api'], [webDir, 'web']]) {
  mkdirSync(dir, { recursive: true })
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.email', 'lab@teste.local')
  git(dir, 'config', 'user.name', 'Lab')
  git(dir, 'config', 'core.autocrlf', 'false')
  writeFileSync(join(dir, 'README.md'), `# ${nome}\n`, 'utf8')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'inicio')
}
const shaApi = git(apiDir, 'rev-parse', 'HEAD')
const shaWeb = git(webDir, 'rev-parse', 'HEAD')
const REPOS = [{ nome: 'api', pasta: apiDir }, { nome: 'web', pasta: webDir }]
const PROJETO = { apelido: 'lab', pasta: projRaiz, repositorios: REPOS }
mkdirSync(join(base, 'referencias', 'ref-lab'), { recursive: true })
writeFileSync(join(base, 'referencias', 'ref-lab', 'pedido.md'), 'Na tela da OS, mostre a pendência do Ctrl-e.\n', 'utf8')
writeFileSync(join(base, 'referencias', 'ref-lab', 'gabarito.json'), JSON.stringify({ referencia: 'ref-lab', versao: 1, conferencias: [{ id: 'L1', caminho: 'cabecalho.pernas', op: '>=', valor: 0, texto: 'pernas' }] }), 'utf8')

const lancamentos = []
const lancar = async (chave, opcoes) => vigia.lancarSessao(chave, { ...opcoes, tmux: (args) => lancamentos.push({ chave, args, modelo: opcoes.modelo, sessao: opcoes.sessao }) })
let saida = ''
const ctx = { home, base, cwd: process.cwd(), env: process.env, lancar, escrever: (t) => (saida += t) }
const rodarCli = async (argv) => {
  saida = ''
  try {
    const codigo = await cli.executar(argv, ctx)
    return { codigo, saida, erro: null }
  } catch (err) {
    return { codigo: 2, saida, erro: String(err?.message || err) }
  }
}
const limparClones = () => {
  for (const { pasta } of REPOS) {
    git(pasta, 'checkout', '-q', '--', '.')
    git(pasta, 'clean', '-fdq')
    git(pasta, 'checkout', '-q', 'main')
  }
}
const apagarVivas = () => rmSync(join(home, 'atividades'), { recursive: true, force: true })

try {
  // =========================================================================
  console.log('\n(1) iniciar: o pedido.json da sessão, como a web grava, mais a marca')
  // =========================================================================
  {
    const semPedido = await rodarCli(['iniciar', '--projeto', 'lab', '--referencia', 'ref-lab'])
    conferir('sem pedido anterior e sem --pasta: recusa dizendo que não sabe onde o projeto mora', semPedido.erro?.includes('não sei onde o projeto "lab" mora'), semPedido.erro)
    const pedidoArq = join(base, 'sessoes', 'arq-lab.pedido.json')
    writeFileSync(pedidoArq, `${JSON.stringify({ cmd: 'iniciar', pedidoBase64: 'eA==', projeto: PROJETO, home, respostaPrevia: { tipo: 'gate-plano', texto: 'ok', aprovado: true }, modo: 'exec-spec' })}\n`, 'utf8')
    for (const f of ['resposta.json', 'interromper', 'recado.json', 'jsonl.visto', 'aviso.json']) writeFileSync(join(base, 'sessoes', `arq-lab.${f}`), '{}', 'utf8')
    const r = await rodarCli(['iniciar', '--projeto', 'lab', '--referencia', 'ref-lab', '--ate', 'qa', '--ritmo', '5'])
    const pedido = lerJson(pedidoArq)
    conferir('iniciar grava o pedido: cmd iniciar, o pedido.md da referência em pedidoBase64 e mensagemJeanBase64, projeto e home do pedido anterior', r.codigo === 0 && pedido.cmd === 'iniciar' && de64(pedido.pedidoBase64).startsWith('Na tela da OS') && de64(pedido.mensagemJeanBase64) === de64(pedido.pedidoBase64) && pedido.projeto.pasta === projRaiz && pedido.projeto.repositorios.length === 2 && pedido.home === home, `${r.erro ?? ''}\n${JSON.stringify(pedido).slice(0, 400)}`)
    conferir('a marca: teste { referencia, desde inicio, ate qa, ritmoDoDubleMs 5 } SEM rodada (a ponte numera) e sem respostaPrevia/modo', JSON.stringify(pedido.teste) === JSON.stringify({ referencia: 'ref-lab', desde: 'inicio', ate: 'qa', ritmoDoDubleMs: 5 }) && pedido.respostaPrevia === undefined && pedido.modo === undefined, JSON.stringify(pedido))
    conferir('lançou pelo lançador do vigia: tmux new-session mikoshi-arq-lab com rodar-arquiteta.sh, Opus, sessão vazia; os sentinelas sumiram e o aviso ficou', lancamentos.length === 1 && lancamentos[0].args.includes('mikoshi-arq-lab') && lancamentos[0].args.at(-1).includes("rodar-arquiteta.sh arq-lab 'claude-opus-5-5' ''") && ['resposta.json', 'interromper', 'recado.json', 'jsonl.visto'].every((f) => !existsSync(join(base, 'sessoes', `arq-lab.${f}`))) && existsSync(join(base, 'sessoes', 'arq-lab.aviso.json')), JSON.stringify(lancamentos))
    // 08/12 (Reforma): o pedido de cancelamento sobrevive ao relançamento; o recado comum, não.
    {
      const recado = join(base, 'sessoes', 'arq-lab.recado.json')
      const antes = lancamentos.length
      writeFileSync(recado, JSON.stringify({ texto: 'O Jean pediu para cancelar esta atividade: chega. Chame cancelar_atividade.', em: 'x' }), 'utf8')
      const ficou = vigia.lancarSessao('arq-lab', { modelo: 'm', tmux: () => {} }).ok && existsSync(recado)
      writeFileSync(recado, JSON.stringify({ texto: 'use a empresa 3', em: 'x' }), 'utf8')
      const saiu = vigia.lancarSessao('arq-lab', { modelo: 'm', tmux: () => {} }).ok && !existsSync(recado)
      conferir('08/12: o lançador do vigia guarda o pedido de cancelamento para a sessão nova e apaga o recado comum', ficou && saiu && lancamentos.length === antes, JSON.stringify({ ficou, saiu }))
    }
    conferir('a saída diz a rodada que a ponte vai numerar (0) e o comando do tmux', r.saida.includes('vai numerá-la 0') && r.saida.includes('ponte lançada: tmux new-session'), r.saida)
    conferir('--ate fora da lista e --ritmo negativo recusam antes de gravar', (await rodarCli(['iniciar', '--projeto', 'lab', '--referencia', 'ref-lab', '--ate', 'review'])).erro?.includes('--ate') && (await rodarCli(['iniciar', '--projeto', 'lab', '--referencia', 'ref-lab', '--ritmo', '-1'])).erro?.includes('--ritmo'))
    mkdirSync(join(home, 'atividades', 'lab-viva'), { recursive: true })
    writeFileSync(join(home, 'atividades', 'lab-viva', 'atividade.json'), JSON.stringify({ apelido: 'lab', slug: 'lab-viva', estado: 'executando' }), 'utf8')
    const comViva = await rodarCli(['iniciar', '--projeto', 'lab', '--referencia', 'ref-lab'])
    conferir('com atividade viva no projeto: recusa (uma de cada vez)', comViva.erro?.includes('já existe uma atividade viva'), comViva.erro)
    apagarVivas()
  }
  // 19/12 (duas pistas): projeto com executor — a atividade de instância espelhada na VPS não ocupa a pista da VPS, a da pista `vps` ocupa.
  {
    const projetosJson = join(home, 'mikoshi-web', 'projetos.json')
    mkdirSync(join(home, 'mikoshi-web'), { recursive: true })
    writeFileSync(projetosJson, JSON.stringify([{ apelido: 'lab', executor: 'notebook' }]), 'utf8')
    const viva = (slug, extra) => {
      mkdirSync(join(home, 'atividades', slug), { recursive: true })
      writeFileSync(join(home, 'atividades', slug, 'atividade.json'), JSON.stringify({ apelido: 'lab', slug, estado: 'executando', ...extra }), 'utf8')
    }
    try {
      viva('lab-espelho', { pista: 'instancia' })
      viva('lab-espelho-sem-pista', {})
      const comEspelho = await rodarCli(['iniciar', '--projeto', 'lab', '--referencia', 'ref-lab'])
      conferir('com executor e só atividades de instância vivas (espelhos): a rodada abre', comEspelho.codigo === 0 && !comEspelho.erro, comEspelho.erro)
      viva('lab-na-vps', { pista: 'vps' })
      const comVps = await rodarCli(['iniciar', '--projeto', 'lab', '--referencia', 'ref-lab'])
      conferir('com executor e uma viva da pista vps ao lado: continua recusando, citando a da VPS', !!comVps.erro?.includes('já existe uma atividade viva') && comVps.erro.includes('lab-na-vps'), comVps.erro)
    } finally {
      rmSync(join(home, 'mikoshi-web'), { recursive: true, force: true })
      apagarVivas()
    }
  }

  // =========================================================================
  console.log('\n(2) etapa: restaurar um instantâneo sem commit (diffs sobre a base, filtrados por repositório)')
  // =========================================================================
  const SLUG0 = 'lab-2026-10-28-pendencia-teste-1'
  const BRANCH0 = `feat/${SLUG0}`
  // O diff multi-repo como a ponte grava: um arquivo novo na api, o README mudado no web — os dois no MESMO fase-1.diff.
  const DIFF_MULTI =
    'diff --git a/api/novo.txt b/api/novo.txt\nnew file mode 100644\nindex 0000000..d95f3ad\n--- /dev/null\n+++ b/api/novo.txt\n@@ -0,0 +1 @@\n+novo\n' +
    'diff --git a/web/README.md b/web/README.md\nindex 1111111..2222222 100644\n--- a/web/README.md\n+++ b/web/README.md\n@@ -1 +1,2 @@\n # web\n+mudado\n'
  const montarInstantaneo = (rodada, etapa, { estado, repositorios, diff = DIFF_MULTI, extra = {} }) => {
    const dir = join(home, 'regua', 'ref-lab', `rodada-${rodada}`, 'instantaneos', etapa)
    mkdirSync(join(dir, 'atividade', 'fases'), { recursive: true })
    const atividade = {
      apelido: 'lab', slug: SLUG0, titulo: 'Pendência na OS', objetivo: 'mostrar a pendência', estado, criadaEm: '2026-10-28T10:00:00.000Z', custoFasesUsd: 1.5,
      fases: [{ numero: 1, nome: 'API', estado: 'ok', tentativa: 1, instrucao: 'x', teste: 'y', repositorio: 'api' }],
      branch: BRANCH0, branches: { api: BRANCH0, web: BRANCH0 }, sessoes: { arquiteta: 'sess-a', techlead: 'sess-t' }, comPo: true, agente: 'qa',
      teste: { referencia: 'ref-lab', rodada, desde: 'inicio', ate: 'merge', ritmoDoDubleMs: 20000, regua: join(home, 'regua', 'ref-lab', `rodada-${rodada}`) },
      ...extra
    }
    writeFileSync(join(dir, 'atividade', 'atividade.json'), JSON.stringify(atividade, null, 2), 'utf8')
    writeFileSync(join(dir, 'atividade', 'fases', 'fase-1.diff'), diff, 'utf8')
    writeFileSync(join(dir, 'atividade', 'sessao.jsonl'), '{"event":"x"}\n', 'utf8')
    writeFileSync(join(dir, 'atividade', 'MEDICAO.md'), '# velha\n', 'utf8')
    writeFileSync(join(dir, 'instantaneo.json'), JSON.stringify({ etapa, em: '2026-10-28T12:00:00.000Z', slug: SLUG0, estado, referencia: 'ref-lab', rodada, repositorios }, null, 2), 'utf8')
    return dir
  }
  {
    montarInstantaneo(1, 'execucao-fechada', {
      estado: 'qa',
      repositorios: [
        { nome: 'api', pasta: apiDir, branch: BRANCH0, base: 'main', baseSha: shaApi, sha: null, diffs: ['fases/fase-1.diff'] },
        { nome: 'web', pasta: webDir, branch: BRANCH0, base: 'main', baseSha: shaWeb, sha: null, diffs: ['fases/fase-1.diff'] }
      ]
    })
    lancamentos.length = 0
    const r = await rodarCli(['etapa', '--referencia', 'ref-lab', '--rodada', '1', '--desde', 'execucao-fechada', '--ate', 'qa', '--ritmo', '5'])
    const slug2 = 'lab-2026-10-28-pendencia-teste-2'
    const pasta2 = join(home, 'atividades', slug2)
    conferir('etapa: a pasta nova ~/atividades/<slug>-teste-2 existe (rodada 2 = a próxima livre depois da rodada-1)', r.codigo === 0 && existsSync(join(pasta2, 'atividade.json')), `${r.erro ?? ''}\n${r.saida}`)
    const a = existsSync(join(pasta2, 'atividade.json')) ? lerJson(join(pasta2, 'atividade.json')) : {}
    conferir('atividade.json: slug e pasta novos, teste { rodada 2, desde execucao-fechada, ate qa, ritmo 5, regua rodada-2 }, estado do instantâneo (qa), restauradoDe', a.slug === slug2 && a.pasta === pasta2 && a.teste?.rodada === 2 && a.teste.desde === 'execucao-fechada' && a.teste.ate === 'qa' && a.teste.ritmoDoDubleMs === 5 && a.teste.regua === join(home, 'regua', 'ref-lab', 'rodada-2') && a.estado === 'qa' && a.restauradoDe?.rodada === 1 && a.restauradoDe.etapa === 'execucao-fechada' && a.restauradoDe.slug === SLUG0, JSON.stringify({ slug: a.slug, teste: a.teste, estado: a.estado, restauradoDe: a.restauradoDe }))
    conferir('as branches apontam para feat/<novo slug>; as sessões dos papéis saíram (nascem frescas); os restos da rodada de origem (sessao.jsonl, MEDICAO.md) não vieram; as fases vieram', a.branch === `feat/${slug2}` && a.branches?.api === `feat/${slug2}` && a.branches?.web === `feat/${slug2}` && a.sessoes === undefined && !existsSync(join(pasta2, 'sessao.jsonl')) && !existsSync(join(pasta2, 'MEDICAO.md')) && existsSync(join(pasta2, 'fases', 'fase-1.diff')) && a.fases?.length === 1, JSON.stringify({ branch: a.branch, branches: a.branches, sessoes: a.sessoes }))
    conferir('api: branch feat/<novo slug> em uso, no baseSha, com novo.txt do diff (árvore sem commit, como na origem) e SEM o README do web', git(apiDir, 'rev-parse', '--abbrev-ref', 'HEAD') === `feat/${slug2}` && git(apiDir, 'rev-parse', 'HEAD') === shaApi && readFileSync(join(apiDir, 'novo.txt'), 'utf8') === 'novo\n' && readFileSync(join(apiDir, 'README.md'), 'utf8') === '# api\n' && git(apiDir, 'status', '--porcelain') === '?? novo.txt', git(apiDir, 'status', '--porcelain'))
    conferir('web: a mesma branch, no baseSha, com o README mudado pelo bloco dele e SEM o novo.txt da api', git(webDir, 'rev-parse', '--abbrev-ref', 'HEAD') === `feat/${slug2}` && git(webDir, 'rev-parse', 'HEAD') === shaWeb && readFileSync(join(webDir, 'README.md'), 'utf8') === '# web\nmudado\n' && !existsSync(join(webDir, 'novo.txt')) && git(webDir, 'status', '--porcelain') === 'M README.md', git(webDir, 'status', '--porcelain'))
    const pedido = lerJson(join(base, 'sessoes', 'arq-lab.pedido.json'))
    conferir('o pedido: teste com rodada 2 e regua, o texto da retomada cita o instantâneo e a pasta, mensagemJean = o pedido.md; a ponte lançada em Sonnet (estado qa)', pedido.teste?.rodada === 2 && pedido.teste.desde === 'execucao-fechada' && pedido.teste.regua === a.teste.regua && de64(pedido.pedidoBase64).includes('restaurada do instantâneo "execucao-fechada" da rodada 1') && de64(pedido.pedidoBase64).includes(pasta2) && de64(pedido.mensagemJeanBase64).startsWith('Na tela da OS') && lancamentos.length === 1 && lancamentos[0].modelo === 'claude-sonnet-5-5', `${JSON.stringify(pedido.teste)} ${JSON.stringify(lancamentos)}`)
    conferir('a saída relata cada clone (branch criada na base, 1 diff aplicado)', r.saida.includes('- api: branch `feat/' + slug2 + '` criada em') && r.saida.includes('- api: 1 diff(s) de fase aplicado(s)') && r.saida.includes('- web: 1 diff(s) de fase aplicado(s)'), r.saida)
    const deNovo = await rodarCli(['etapa', '--referencia', 'ref-lab', '--rodada', '1', '--desde', 'execucao-fechada'])
    conferir('com a atividade restaurada viva: uma segunda etapa recusa (uma de cada vez)', deNovo.erro?.includes('já existe uma atividade viva'), deNovo.erro)
    const semInst = await rodarCli(['etapa', '--referencia', 'ref-lab', '--rodada', '1', '--desde', 'qa-aprovada'])
    conferir('etapa de um instantâneo que não existe: recusa citando a pasta', semInst.erro?.includes('não há instantâneo "qa-aprovada" da rodada 1'), semInst.erro)
    apagarVivas()
    limparClones()
    for (const { pasta } of REPOS) git(pasta, 'branch', '-D', `feat/${slug2}`)
  }

  // =========================================================================
  console.log('\n(3) etapa com sha: a branch nasce no commit da rodada, sem diff por cima')
  // =========================================================================
  {
    git(apiDir, 'checkout', '-q', '-b', 'ref-commitada')
    writeFileSync(join(apiDir, 'commitado.txt'), 'c\n', 'utf8')
    git(apiDir, 'add', '-A')
    git(apiDir, 'commit', '-q', '-m', 'o commit da rodada')
    const sha2 = git(apiDir, 'rev-parse', 'HEAD')
    git(apiDir, 'checkout', '-q', 'main')
    montarInstantaneo(1, 'revisao-fechada', {
      estado: 'aguardando-merge',
      repositorios: [
        { nome: 'api', pasta: apiDir, branch: BRANCH0, base: 'main', baseSha: shaApi, sha: sha2, diffs: ['fases/fase-1.diff'] },
        { nome: 'web', pasta: webDir, branch: BRANCH0, base: 'main', baseSha: shaWeb, sha: null, diffs: [] }
      ]
    })
    lancamentos.length = 0
    const r = await rodarCli(['etapa', '--referencia', 'ref-lab', '--rodada', '1', '--desde', 'qa-aprovada'])
    conferir('--desde revisao-fechada não é etapa de partida (a lista é spec-aprovada | plano-aprovado | execucao-fechada | qa-aprovada)', (await rodarCli(['etapa', '--referencia', 'ref-lab', '--rodada', '1', '--desde', 'revisao-fechada'])).erro?.includes('--desde') && r.erro?.includes('não há instantâneo "qa-aprovada"'), r.erro)
    // A mesma cópia, agora como qa-aprovada (o que a lista aceita), para a restauração com sha.
    montarInstantaneo(1, 'qa-aprovada', {
      estado: 'revisao',
      repositorios: [
        { nome: 'api', pasta: apiDir, branch: BRANCH0, base: 'main', baseSha: shaApi, sha: sha2, diffs: ['fases/fase-1.diff'] },
        { nome: 'web', pasta: webDir, branch: BRANCH0, base: 'main', baseSha: shaWeb, sha: null, diffs: [] }
      ]
    })
    const r2 = await rodarCli(['etapa', '--referencia', 'ref-lab', '--rodada', '1', '--desde', 'qa-aprovada'])
    const slug3 = 'lab-2026-10-28-pendencia-teste-3'
    conferir('api com sha: a branch nasce NO commit da rodada (commitado.txt presente), árvore limpa, sem diff aplicado', r2.codigo === 0 && git(apiDir, 'rev-parse', 'HEAD') === sha2 && git(apiDir, 'rev-parse', '--abbrev-ref', 'HEAD') === `feat/${slug3}` && existsSync(join(apiDir, 'commitado.txt')) && !existsSync(join(apiDir, 'novo.txt')) && git(apiDir, 'status', '--porcelain') === '', `${r2.erro ?? ''}\n${r2.saida}`)
    conferir('web sem sha e sem diffs: a branch nasce na base, árvore limpa (diff vazio não é erro)', git(webDir, 'rev-parse', 'HEAD') === shaWeb && git(webDir, 'rev-parse', '--abbrev-ref', 'HEAD') === `feat/${slug3}` && git(webDir, 'status', '--porcelain') === '' && r2.saida.includes('- web: 0 diff(s) de fase aplicado(s)'), r2.saida)
    conferir('estado revisao → a ponte é lançada em Opus (fechamento)', lancamentos.at(-1)?.modelo === 'claude-opus-5-5', JSON.stringify(lancamentos))
    apagarVivas()
    limparClones()
    for (const { pasta } of REPOS) git(pasta, 'branch', '-D', `feat/${slug3}`)
  }

  // =========================================================================
  console.log('\n(4) árvore suja: recusa e desfaz')
  // =========================================================================
  {
    writeFileSync(join(webDir, 'sujo.txt'), 's\n', 'utf8')
    const r = await rodarCli(['etapa', '--referencia', 'ref-lab', '--rodada', '1', '--desde', 'execucao-fechada'])
    const slug4 = 'lab-2026-10-28-pendencia-teste-4'
    conferir('web sujo: recusa dizendo o repositório e o arquivo; nada fica — nem a pasta -teste-4, nem a régua rodada-4, nem a branch/o diff que a api já tinha ganhado (o clone volta à main)', r.erro?.includes('web: a árvore de') && r.erro.includes('sujo.txt') && !existsSync(join(home, 'atividades', slug4)) && !existsSync(join(home, 'regua', 'ref-lab', 'rodada-4')) && git(apiDir, 'branch', '--list', `feat/${slug4}`) === '' && git(apiDir, 'rev-parse', '--abbrev-ref', 'HEAD') === 'main' && !existsSync(join(apiDir, 'novo.txt')) && git(apiDir, 'status', '--porcelain') === '', `${r.erro}\n${git(apiDir, 'branch', '-a')}\n${git(apiDir, 'status', '--porcelain')}`)
    rmSync(join(webDir, 'sujo.txt'), { force: true })
    limparClones()
  }

  // =========================================================================
  console.log('\n(5) os puros: diffDoRepositorio, e o instantâneo da ponte sobre os clones reais')
  // =========================================================================
  {
    const api = cli.diffDoRepositorio(DIFF_MULTI, 'api', ['api', 'web'])
    const web = cli.diffDoRepositorio(DIFF_MULTI, 'web', ['api', 'web'])
    const nenhum = cli.diffDoRepositorio(DIFF_MULTI, 'mobile', ['api', 'web', 'mobile'])
    const umSo = cli.diffDoRepositorio('diff --git a/src/x.js b/src/x.js\n--- a/src/x.js\n+++ b/src/x.js\n@@ -1 +1 @@\n-a\n+b\n', 'projeto', ['projeto'])
    conferir('diffDoRepositorio: só os blocos do repositório, com -p2; repositório sem bloco → vazio; projeto de uma pasta sem prefixo → o diff inteiro com -p1; vazio → vazio', api.texto.startsWith('diff --git a/api/novo.txt') && !api.texto.includes('web/README') && api.strip === 2 && web.texto.startsWith('diff --git a/web/README.md') && !web.texto.includes('api/novo') && nenhum.texto === '' && umSo.strip === 1 && umSo.texto.includes('src/x.js') && cli.diffDoRepositorio('', 'api').texto === '', JSON.stringify({ api: api.texto.slice(0, 60), web: web.texto.slice(0, 60), nenhum, umSo }))
    conferir('diffDoRepositorio: diff multi-repo com um projeto de vários repositórios cujo nome não casa com nenhum bloco → vazio (nunca o diff inteiro)', cli.diffDoRepositorio('diff --git a/outro/x b/outro/x\n', 'api', ['api', 'web']).texto === '')

    // A ponte lê HOME, o modelo, a sessão e a chave na carga do módulo (como `testar-agentes-pernas.mjs` faz).
    process.argv[2] = 'claude-opus-5'
    process.argv[3] = ''
    process.argv[4] = 'arq-lab'
    const ponte = await import(url('ponte/ponte-arquiteta.mjs'))
    const pastaOrigem = join(home, 'regua', 'ref-lab', 'rodada-1', 'instantaneos', 'execucao-fechada', 'atividade')
    const atividade = { ...lerJson(join(pastaOrigem, 'atividade.json')), branches: { api: 'ref-commitada', web: 'main' } }
    const repos = ponte.repositoriosDoInstantaneo({ projeto: PROJETO, atividade, pasta: pastaOrigem, baseDe: () => 'main' })
    const sha2 = git(apiDir, 'rev-parse', 'ref-commitada')
    conferir('repositoriosDoInstantaneo: api (branch à frente da base) leva sha = o commit e baseSha = main; web (branch = base) leva sha nulo; os dois com diffs = os fases/fase-N.diff da pasta', repos.length === 2 && repos[0].nome === 'api' && repos[0].sha === sha2 && repos[0].baseSha === shaApi && repos[0].base === 'main' && repos[1].nome === 'web' && repos[1].sha === null && repos[1].baseSha === shaWeb && repos.every((r) => JSON.stringify(r.diffs) === '["fases/fase-1.diff"]'), JSON.stringify(repos))
    const semBase = ponte.repositoriosDoInstantaneo({ projeto: PROJETO, atividade, pasta: pastaOrigem })
    conferir('sem baseDe (bundle antigo): base e baseSha nulos; sha é o commit da branch, se ela existe no clone — o instantâneo sai mesmo assim', semBase.every((r) => r.base === null && r.baseSha === null) && semBase[0].sha === sha2 && semBase[1].sha === shaWeb, JSON.stringify(semBase))
    const teste9 = { referencia: 'ref-lab', rodada: 9, desde: 'inicio', ate: 'merge', ritmoDoDubleMs: 20000, regua: join(home, 'regua', 'ref-lab', 'rodada-9') }
    const g = ponte.gravarInstantaneo({ etapa: 'qa-aprovada', teste: teste9, atividade, pasta: pastaOrigem, projeto: PROJETO, baseDe: () => 'main', agora: new Date('2026-10-28T15:00:00Z') })
    const destino = join(teste9.regua, 'instantaneos', 'qa-aprovada')
    const inst = lerJson(join(destino, 'instantaneo.json'))
    conferir('gravarInstantaneo: instantaneos/<etapa>/atividade/ (a cópia inteira, com fases/) e instantaneo.json { etapa, em, slug, estado, referencia, rodada, repositorios }', g?.pasta === destino && existsSync(join(destino, 'atividade', 'fases', 'fase-1.diff')) && inst.etapa === 'qa-aprovada' && inst.em === '2026-10-28T15:00:00.000Z' && inst.slug === SLUG0 && inst.estado === 'qa' && inst.referencia === 'ref-lab' && inst.rodada === 9 && inst.repositorios[0].sha === sha2, JSON.stringify(inst))
    conferir('gravarInstantaneo é idempotente (a 2ª chamada da mesma etapa devolve null e não regrava) e não deixa pasta temporária', ponte.gravarInstantaneo({ etapa: 'qa-aprovada', teste: teste9, atividade, pasta: pastaOrigem, projeto: PROJETO }) === null && !readdirSync(join(teste9.regua, 'instantaneos')).some((n) => n.includes('.tmp-')), readdirSync(join(teste9.regua, 'instantaneos')).join())
    conferir('a lista de etapas e os mapas ate ↔ cartão/ferramenta da ponte são os do G30', JSON.stringify(ponte.ETAPAS_DE_INSTANTANEO) === JSON.stringify(['spec-aprovada', 'plano-aprovado', 'execucao-fechada', 'qa-aprovada', 'revisao-fechada']) && ponte.CARTAO_DA_ETAPA.spec === 'gate-spec' && ponte.CARTAO_DA_ETAPA.plano === 'gate-plano' && ponte.CARTAO_DA_ETAPA.fechamento === 'gate-conclusao' && ponte.FERRAMENTA_DA_ETAPA.execucao === 'entregar_para_qa' && ponte.FERRAMENTA_DA_ETAPA.qa === 'entregar_veredito_qa')
    rmSync(teste9.regua, { recursive: true, force: true })
  }

  // =========================================================================
  console.log('\n(6) listar e comparar')
  // =========================================================================
  {
    // Duas atividades arquivadas de verdade, medidas pelo medir (é o medicao.json que a ponte grava no fim da rodada).
    const medir = cli.localizarMedir({ base, cwd: process.cwd() })
    conferir('localizarMedir acha o scripts/medir-atividade.mjs do repositório (na VPS, o da pasta da ponte)', !!medir && medir.endsWith('medir-atividade.mjs'), medir)
    const criarArquivada = (slug, custo) => {
      const pasta = join(home, 'backlog', slug)
      mkdirSync(pasta, { recursive: true })
      writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ apelido: 'lab', slug, titulo: slug, objetivo: 'x', estado: 'concluida', criadaEm: '2026-10-28T10:00:00.000Z', concluidaEm: '2026-10-28T11:00:00.000Z', custoFasesUsd: custo, custoConducaoUsd: 1, custoTotalUsd: custo + 1, fases: [], pasta, merge: 'nao-feito-teste', teste: { referencia: 'ref-lab', rodada: 0 } }), 'utf8')
      return pasta
    }
    const pA = criarArquivada('lab-rodada-a-teste-1', 2)
    const pB = criarArquivada('lab-rodada-b-teste-2', 5)
    const medirJson = (pasta) => JSON.parse(execFileSync(process.execPath, [medir, '--json', '--gabarito', join(base, 'referencias', 'ref-lab', 'gabarito.json'), pasta], { encoding: 'utf8', env: { ...process.env, HOME: home, MIKOSHI_RAIZ: home } }))
    const m1 = { ...medirJson(pA), rodadaDeTeste: { referencia: 'ref-lab', rodada: 1, desde: 'inicio', ate: 'merge', paradoEm: 'merge', slug: 'lab-rodada-a-teste-1' } }
    const m2 = { ...medirJson(pB), rodadaDeTeste: { referencia: 'ref-lab', rodada: 2, desde: 'execucao-fechada', ate: 'qa', paradoEm: 'qa', slug: 'lab-rodada-b-teste-2' } }
    writeFileSync(join(home, 'regua', 'ref-lab', 'rodada-1', 'medicao.json'), JSON.stringify(m1), 'utf8')
    mkdirSync(join(home, 'regua', 'ref-lab', 'rodada-2'), { recursive: true })
    writeFileSync(join(home, 'regua', 'ref-lab', 'rodada-2', 'medicao.json'), JSON.stringify(m2), 'utf8')
    mkdirSync(join(home, 'regua', 'ref-lab', 'rodada-3'), { recursive: true })
    writeFileSync(join(home, 'regua', 'ref-lab', 'REGUA.md'), '# Régua — ref-lab\n\n| data | rodada |\n|---|---|\n| 2026-10-28 | 1 |\n', 'utf8')
    const l = await rodarCli(['listar', '--referencia', 'ref-lab'])
    conferir('listar: uma linha por rodada (1 e 2 com placar e custo, 3 sem medição), as etapas com instantâneo e o REGUA.md no fim', l.codigo === 0 && /^1\s+merge\s+1 de 1\s+US\$ 3\.00/m.test(l.saida) && /^2\s+qa\s+1 de 1\s+US\$ 6\.00/m.test(l.saida) && /^3\s+—\s+sem medição/m.test(l.saida) && l.saida.includes('execucao-fechada, qa-aprovada') && l.saida.includes('| 2026-10-28 | 1 |'), `${l.erro ?? ''}\n${l.saida}`)
    const c = await rodarCli(['comparar', '--referencia', 'ref-lab', '--a', '1', '--b', '2'])
    conferir('comparar com as duas pastas no backlog: roda o medir --contra (a régua lado a lado)', c.codigo === 0 && c.saida.startsWith('medir 1 --contra 2') && c.saida.includes('custo total') && /US\$ 3[.,]00/.test(c.saida) && /US\$ 6[.,]00/.test(c.saida), `${c.erro ?? ''}\n${c.saida.slice(0, 800)}`)
    rmSync(pB, { recursive: true, force: true })
    const c2 = await rodarCli(['comparar', '--referencia', 'ref-lab', '--a', '1', '--b', '2'])
    conferir('comparar sem a pasta de uma das rodadas (a 0 reconstruída, uma atividade apagada): os medicao.json lado a lado, com o placar', c2.codigo === 0 && c2.saida.startsWith('rodada 1 × rodada 2') && c2.saida.includes('custo total') && /US\$ 3[.,]00/.test(c2.saida) && /US\$ 6[.,]00/.test(c2.saida) && c2.saida.includes('placar do gabarito') && c2.saida.includes('1 de 1'), `${c2.erro ?? ''}\n${c2.saida.slice(0, 800)}`)
    conferir('comparar com rodada inexistente recusa; listar sem --referencia recusa', (await rodarCli(['comparar', '--referencia', 'ref-lab', '--a', '1', '--b', '7'])).erro?.includes('rodada 7 não existe') && (await rodarCli(['listar'])).erro?.includes('--referencia'))
    conferir('ajuda: sem comando sai 2 com a ajuda; "ajuda" sai 0', (await rodarCli([])).codigo === 2 && (await rodarCli(['ajuda'])).codigo === 0 && saida.includes('npm run teste --'))
  }

  // =========================================================================
  console.log('\n(7) fechar: a rodada travada fecha na VPS (ambiente e dependências falsos; o fechamento de verdade está em testar-lote-1511.mjs, caso 26)')
  // =========================================================================
  {
    const chamadas = []
    // 20/11: a VPN da atividade que o `fechar` derruba vem das dependências carregadas (ambiente.mjs na VPS); aqui, um dublê que só prova a passagem.
    const VPN_DUBLE = { tipo: () => 'openvpn3', derrubar: async () => ({ ok: true, saida: 'dublê' }) }
    const fecharFalso = async (params) => {
      chamadas.push(params)
      return { ok: true, linhas: [params.seco ? '[seco] faria tudo' : '- fechou'], pasta: join(home, 'backlog', params.slug) }
    }
    const rodar = async (argv, { tmux = false } = {}) => {
      saida = ''
      try {
        const codigo = await cli.executar(argv, { ...ctx, tmuxVivo: (nome) => (tmux ? nome === 'mikoshi-arq-lab' : false), carregarParaFechar: async () => ({ fecharRodada: fecharFalso, svc: {}, ferramentas: {}, derrubarAmbiente: null, vpn: VPN_DUBLE }) })
        return { codigo, saida, erro: null }
      } catch (err) {
        return { codigo: 2, saida, erro: String(err?.message || err) }
      }
    }
    const criar = (slug, extra = {}) => {
      const pasta = join(home, 'atividades', slug)
      mkdirSync(pasta, { recursive: true })
      writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ apelido: 'lab', slug, estado: 'revisao', ...extra }), 'utf8')
    }
    writeFileSync(join(base, 'sessoes', 'arq-lab.pedido.json'), `${JSON.stringify({ cmd: 'iniciar', pedidoBase64: 'eA==', projeto: PROJETO, home })}\n`, 'utf8')
    criar('lab-travada-teste-3', { teste: { referencia: 'ref-lab', rodada: 3, regua: join(home, 'regua', 'ref-lab', 'rodada-3') } })
    criar('lab-de-verdade')

    conferir('sem --slug: recusa', (await rodar(['fechar'])).erro?.includes('--slug'))
    const naoTeste = await rodar(['fechar', '--slug', 'lab-de-verdade'])
    conferir('atividade que não é de teste: recusa, sem tocar em nada', naoTeste.erro?.includes('não é uma atividade de teste') && chamadas.length === 0, naoTeste.erro)
    const comTmux = await rodar(['fechar', '--slug', 'lab-travada-teste-3'], { tmux: true })
    conferir('sessão tmux da ponte (mikoshi-arq-lab) de pé: recusa e diz como parar, sem tocar em nada', comTmux.erro?.includes('mikoshi-arq-lab') && comTmux.erro.includes('está de pé') && chamadas.length === 0, comTmux.erro)
    const inexistente = await rodar(['fechar', '--slug', 'lab-nao-existe'])
    conferir('slug que não existe em atividades/ nem em backlog/: recusa', inexistente.erro?.includes('não achei'), inexistente.erro)
    const seco = await rodar(['fechar', '--slug', 'lab-travada-teste-3', '--motivo', 'travou no push', '--seco'])
    conferir('--seco passa seco: true e o motivo à função de fechar; a saída diz "(seco)"', seco.codigo === 0 && chamadas.length === 1 && chamadas[0].seco === true && chamadas[0].motivo === 'travou no push' && seco.saida.includes('Fechar (seco)') && !seco.saida.includes('Rodada fechada'), `${seco.erro ?? ''}\n${seco.saida}`)
    const real = await rodar(['fechar', '--slug', 'lab-travada-teste-3'])
    conferir('sem --seco: fecha com o projeto do pedido da sessão, o jsonl e o cartão da chave arq-lab, motivo padrão, e avisa que as branches ficam locais', real.codigo === 0 && chamadas.length === 2 && chamadas[1].seco === false && chamadas[1].projeto.pasta === projRaiz && chamadas[1].motivo === 'rodada travada' && chamadas[1].jsonlDaSessao.endsWith('arq-lab.jsonl') && chamadas[1].arquivoDaPergunta.endsWith('arq-lab.pergunta.json') && real.saida.includes('sem push'), `${real.erro ?? ''}\n${real.saida}`)
    conferir('o fechar entrega à função de fechar a VPN das dependências (para derrubar a da atividade), no seco e no real', chamadas.length === 2 && chamadas[0].vpn === VPN_DUBLE && chamadas[1].vpn === VPN_DUBLE)
    conferir('a ajuda lista o fechar', (await rodarCli(['ajuda'])).codigo === 0 && saida.includes('fechar   --slug'))
    apagarVivas()
  }
} finally {
  try {
    rmSync(home, { recursive: true, force: true })
  } catch (err) {
    console.log(`(não consegui apagar o HOME temporário ${home}: ${String(err?.message || err).slice(0, 120)})`)
  }
}

console.log(`\n${total - falhou}/${total} casos passaram`)
process.exit(falhou ? 1 : 0)
