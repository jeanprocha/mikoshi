#!/usr/bin/env node
/**
 * TESTE SECO da conta de commit do projeto (06/12, DKT: todo commit sai como a conta do cliente).
 *
 *   npm run test:conta-de-commit
 *
 * Até aqui a conta com que a atividade commitava era a do `.git/config` do clone, e nada conferia: na DKT ela foi posta à mão, e um
 * clone refeito commitaria como `jean@<máquina>`, sem erro. Agora o projeto DECLARA a conta na ficha (`git.identidade`, o campo que a
 * tela Git da web grava) e a plataforma (a) acerta a conta do clone ao criar a branch da atividade e (b) confere autor e committer de
 * cada commit antes do cartão de merge.
 *
 *  (1) a ficha: `interpretarFicha` lê `git.identidade`; valor torto não invalida a ficha;
 *  (2) as funções puras de `rastros.ts`: quem é "de outra conta" e o texto da recusa;
 *  (3) com git de verdade: a conferência antes do merge (pasta só e vários repositórios);
 *  (4) com git de verdade: o acerto da conta no clone, sozinho e por `criarBranchDaAtividade`.
 */
import { buildSync } from 'esbuild'
import { execFileSync } from 'node:child_process'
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
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 1200).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const RAIZ = process.cwd()
const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(RAIZ, 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'conta-de-commit-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}

const DKT = { nome: 'SFA-DKT', email: 'githubsfa@dkt.com.br' }
const OUTRA = { nome: 'jean', email: 'jean@srv1789218.exemplo.cloud' }
/** git sem depender de identidade nenhuma da máquina: cada chamada diz quem é o autor e o committer, e (opcional) quando. */
const comConta = (conta, quando) => ({
  ...process.env,
  GIT_AUTHOR_NAME: conta.nome,
  GIT_AUTHOR_EMAIL: conta.email,
  GIT_COMMITTER_NAME: conta.nome,
  GIT_COMMITTER_EMAIL: conta.email,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  ...(quando ? { GIT_AUTHOR_DATE: quando, GIT_COMMITTER_DATE: quando } : {})
})
const g = (cwd, args, env = comConta(DKT)) => execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
let contador = 0
/** Um commit novo na branch em que o clone está, com a conta e a data pedidas. Devolve o sha curto. */
function commitar(repo, assunto, conta = DKT, quando, extra = []) {
  writeFileSync(join(repo, 'a.txt'), `${++contador}\n`)
  g(repo, ['add', '.'], comConta(conta, quando))
  g(repo, ['commit', '-q', '-m', assunto, ...extra], comConta(conta, quando))
  return g(repo, ['rev-parse', '--short=9', 'HEAD'])
}

console.log('(1) a ficha declara a conta de commit')
{
  const A = await empacotar('src/main/acessos.ts', 'acessos.mjs')
  const ficha = (git) => `# Acessos\n\n\`\`\`json\n${JSON.stringify({ tipo: 'trabalho', conta: 'web-dkt', integracoes: {}, deploy: 'autonomo', criar: false, ...(git === undefined ? {} : { git }) }, null, 2)}\n\`\`\`\n`
  const r = A.interpretarFicha(ficha({ nivel: 'merge-autonomo', identidade: { nome: '  SFA-DKT ', email: ' githubsfa@dkt.com.br ' } }))
  ok('com `git.identidade`: a política traz a conta, sem espaço em volta', r.ok && r.politica.identidadeDosCommits?.nome === 'SFA-DKT' && r.politica.identidadeDosCommits?.email === 'githubsfa@dkt.com.br', JSON.stringify(r))
  const sem = A.interpretarFicha(ficha(undefined))
  ok('ficha sem o bloco git: válida, e sem conta declarada', sem.ok && !('identidadeDosCommits' in sem.politica), JSON.stringify(sem))
  const semIdentidade = A.interpretarFicha(ficha({ nivel: 'merge-autonomo' }))
  ok('bloco git sem identidade: válida, e sem conta declarada', semIdentidade.ok && semIdentidade.politica.identidadeDosCommits === undefined)
  const tortas = [{ nome: 'SFA-DKT', email: 'sem-arroba' }, { nome: '', email: 'a@b.co' }, { nome: 'x'.repeat(81), email: 'a@b.co' }, { nome: 'SFA-DKT' }, 'SFA-DKT <a@b.co>', ['a'], null, { nome: 1, email: 2 }]
  const resultados = tortas.map((i) => A.interpretarFicha(ficha({ identidade: i })))
  ok('identidade torta (sem arroba, sem nome, nome longo, texto solto, lista…): é ignorada e a ficha continua VÁLIDA', resultados.every((x) => x.ok && x.politica.identidadeDosCommits === undefined), JSON.stringify(resultados.map((x) => x.ok)))
  ok('…e o resto da política segue lido (deploy autônomo, projeto de trabalho)', resultados.every((x) => x.ok && x.politica.deploy === 'autonomo' && x.politica.tipo === 'trabalho'))
  ok('identidadeDeclarada aceita só objeto', A.identidadeDeclarada(undefined) === undefined && A.identidadeDeclarada('x') === undefined && A.identidadeDeclarada([]) === undefined)
}

console.log('\n(2) quem é de outra conta, e o texto da recusa')
{
  const R = await empacotar('src/main/rastros.ts', 'rastros.mjs')
  const linha = (sha, a, c, quando, assunto) => `${sha}\x1f${a.nome}\x1f${a.email}\x1f${c.nome}\x1f${c.email}\x1f${quando}\x1f${assunto}\x1e\n`
  const hoje = '2026-12-06T10:00:00-03:00'
  const log =
    linha('aaaaaaaaa1111', DKT, DKT, hoje, 'feat: da conta do projeto') +
    linha('bbbbbbbbb2222', OUTRA, OUTRA, hoje, 'fix: saiu como a máquina') +
    linha('ccccccccc3333', DKT, OUTRA, hoje, 'feat: autor certo, committer errado') +
    linha('ddddddddd4444', { nome: 'SFA-DKT', email: 'GitHubSFA@DKT.com.br' }, { nome: ' SFA-DKT ', email: 'githubsfa@dkt.com.br ' }, hoje, 'chore: e-mail em outra caixa') +
    linha('eeeeeeeee5555', { nome: 'Sfa Dkt', email: DKT.email }, DKT, hoje, 'docs: nome diferente, mesmo e-mail') +
    linha('fffffffff6666', OUTRA, OUTRA, '2026-11-01T10:00:00-03:00', 'feat: de antes da atividade')
  const todos = R.commitsDeOutraConta(log, DKT)
  ok('autor e committer da conta do projeto: passa', !todos.some((c) => c.sha.startsWith('aaaaaaaaa')))
  ok('autor E committer de outra conta: é achado', todos.some((c) => c.sha === 'bbbbbbbbb' && c.autor === 'jean <jean@srv1789218.exemplo.cloud>'))
  ok('autor certo com committer de outra conta: é achado, e o committer vem escrito', todos.some((c) => c.sha === 'ccccccccc' && c.committer.startsWith('jean <')))
  ok('e-mail em outra caixa e espaço em volta: é a mesma conta', !todos.some((c) => c.sha.startsWith('ddddddddd')))
  ok('nome diferente com o mesmo e-mail: é outra conta (o nome também é o do cliente)', todos.some((c) => c.sha === 'eeeeeeeee'))
  ok('sem data de corte, o commit antigo também é conferido', todos.some((c) => c.sha === 'fffffffff') && todos.length === 4, JSON.stringify(todos.map((c) => c.sha)))
  const daAtividade = R.commitsDeOutraConta(log, DKT, '2026-12-01T00:00:00.000Z')
  ok('com a criação da atividade como corte: o commit mais antigo que ela fica de fora (a branch que ela continuou)', !daAtividade.some((c) => c.sha === 'fffffffff') && daAtividade.length === 3, JSON.stringify(daAtividade.map((c) => c.sha)))
  ok('log vazio: nada', R.commitsDeOutraConta('', DKT).length === 0 && R.commitsDeOutraConta('\n', DKT).length === 0)
  ok('o formato do log pede autor, committer, data e assunto', R.FORMATO_DO_LOG_DE_AUTORES === '--format=%H%x1f%an%x1f%ae%x1f%cn%x1f%ce%x1f%cI%x1f%s%x1e')

  ok('sem achado: sem recusa', R.recusaDeAutorNosCommits('', 'feat/x', 'origin/develop', [], DKT) === null)
  const recusa = R.recusaDeAutorNosCommits('', 'feat/x', 'origin/develop', daAtividade, DKT)
  ok('a recusa diz a conta do projeto, a branch e cada commit com quem o assinou', recusa.includes('SFA-DKT <githubsfa@dkt.com.br>') && recusa.includes('`feat/x`') && recusa.includes('`bbbbbbbbb`') && recusa.includes('autor jean <jean@srv1789218.exemplo.cloud>') && recusa.includes('committer jean <'), recusa)
  ok('…manda ao Jean (não reescrever a história) e dá o comando, com a base', /não faça por conta própria/.test(recusa) && /perguntar_ao_jean/.test(recusa) && recusa.includes("git rebase -r --exec 'git commit --amend --no-edit --reset-author' origin/develop") && /concluir_atividade de novo/.test(recusa), recusa)
  ok('em projeto de vários repositórios a recusa começa pelo nome do repositório', R.recusaDeAutorNosCommits('Api', 'feat/x', 'origin/homolog', daAtividade, DKT).startsWith('Api: 3 commits de `feat/x`'))
  const muitos = Array.from({ length: 18 }, (_, i) => ({ sha: `${i}`.padStart(9, '0'), assunto: `c${i}`, autor: 'x <x@y.z>', committer: 'x <x@y.z>' }))
  ok('mais de 15 commits: lista os 15 primeiros e diz quantos faltam', /e mais 3/.test(R.recusaDeAutorNosCommits('', 'b', 'origin/main', muitos, DKT)))
}

const Q = await empacotar('src/main/arquiteta.ts', 'arquiteta.mjs')
const politicaCom = (conta) => ({ tipo: 'trabalho', conta: 'web-dkt', integracoes: { github: { nivel: 'nenhum' }, vercel: { nivel: 'nenhum' }, railway: { nivel: 'nenhum' } }, deploy: 'autonomo', criar: false, ...(conta ? { identidadeDosCommits: conta } : {}) })
const integracoes = (conta) => ({ politica: politicaCom(conta), permitidas: [], ferramentasVercel: [], publicarBranch: true, caminhoContaEnv: '/inexistente' })

console.log('\n(3) a conferência antes do cartão de merge, com git de verdade')
{
  const raiz = mkdtempSync(join(dir, 'merge-'))
  const origem = join(raiz, 'origin.git')
  const clone = join(raiz, 'dkt')
  mkdirSync(origem)
  g(origem, ['init', '-q', '--bare', '-b', 'develop'])
  g(raiz, ['clone', '-q', origem, clone])
  // A base tem commit de outra gente (o histórico do cliente): fora do intervalo, nunca é conferido.
  commitar(clone, 'inicio', { nome: 'Outra Pessoa', email: 'outra@cliente.exemplo' })
  g(clone, ['push', '-q', 'origin', 'HEAD:develop'])
  mkdirSync(join(clone, '.IA', 'environment'), { recursive: true })
  writeFileSync(join(clone, '.git', 'info', 'exclude'), '/.IA/\n')
  writeFileSync(join(clone, '.IA', 'environment', 'ambientes.json'), JSON.stringify({ homologacao: { host: 'sem-ssh', pasta: '/var/www', branchBase: 'develop' } }))
  const projeto = { apelido: 'dkt', pasta: clone }
  const opts = (conta) => ({ projeto, integracoes: integracoes(conta) })
  const criadaEm = new Date(Date.now() - 3_600_000).toISOString()
  const atividade = (branch, quando = criadaEm) => ({ slug: 'dkt-1', ambiente: 'homologacao', branch, criadaEm: quando })

  g(clone, ['checkout', '-q', '-b', 'feat/limpa'])
  commitar(clone, 'feat: tudo com a conta do projeto')
  commitar(clone, 'fix: outro, também')
  ok('branch em que todo commit saiu como a conta do projeto: sem recusa', Q.recusaDeAutorNosCommitsDaAtividade(opts(DKT), atividade('feat/limpa')) === null, Q.recusaDeAutorNosCommitsDaAtividade(opts(DKT), atividade('feat/limpa')) ?? '')

  g(clone, ['checkout', '-q', '-b', 'feat/maquina', 'origin/develop'])
  commitar(clone, 'feat: certo')
  const errado = commitar(clone, 'fix: saiu como a máquina', OUTRA)
  const r = Q.recusaDeAutorNosCommitsDaAtividade(opts(DKT), atividade('feat/maquina'))
  ok('um commit com a conta da máquina (o clone refeito sem identidade): recusa, citando só ele', !!r && r.includes(`\`${errado}\``) && r.includes('um commit de `feat/maquina`') && !r.includes('feat: certo'), r ?? '(sem recusa)')
  ok('…e o comando da saída usa a base que o clone tem (origin/develop)', !!r && r.includes('--reset-author\' origin/develop'), r ?? '')
  ok('o mesmo histórico em projeto que NÃO declara conta: nada é conferido', Q.recusaDeAutorNosCommitsDaAtividade(opts(undefined), atividade('feat/maquina')) === null)
  ok('…nem sem a ficha (sem `integracoes`)', Q.recusaDeAutorNosCommitsDaAtividade({ projeto }, atividade('feat/maquina')) === null)

  g(clone, ['checkout', '-q', '-b', 'feat/autor', 'origin/develop'])
  const comAutor = commitar(clone, 'feat: commit com --author', DKT, undefined, ['--author', 'Agente <agente@exemplo.com>'])
  const ra = Q.recusaDeAutorNosCommitsDaAtividade(opts(DKT), atividade('feat/autor'))
  ok('commit feito com `--author` (committer certo, autor de outra conta): recusa', !!ra && ra.includes(`\`${comAutor}\``) && ra.includes('autor Agente <agente@exemplo.com>') && ra.includes('committer SFA-DKT <'), ra ?? '(sem recusa)')

  // A atividade que continua uma branch que já existia (`partir_de`): os commits antigos de outra gente não são dela.
  g(clone, ['checkout', '-q', '-b', 'feat/herdada', 'origin/develop'])
  commitar(clone, 'feat: da colega, mês passado', { nome: 'Colega', email: 'colega@cliente.exemplo' }, '2026-11-01T10:00:00-03:00')
  commitar(clone, 'feat: da atividade')
  ok('commit de outra conta ANTERIOR à atividade (branch herdada por partir_de): não recusa', Q.recusaDeAutorNosCommitsDaAtividade(opts(DKT), atividade('feat/herdada')) === null, Q.recusaDeAutorNosCommitsDaAtividade(opts(DKT), atividade('feat/herdada')) ?? '')
  const antiga = Q.recusaDeAutorNosCommitsDaAtividade(opts(DKT), atividade('feat/herdada', '2026-10-01T00:00:00.000Z'))
  ok('…o mesmo commit DENTRO do período da atividade: recusa', !!antiga && antiga.includes('Colega <colega@cliente.exemplo>'), antiga ?? '(sem recusa)')
  ok('atividade sem branch: nada a conferir', Q.recusaDeAutorNosCommitsDaAtividade(opts(DKT), { slug: 'dkt-2', criadaEm }) === null)

  // Vários repositórios: cada um com a branch e a base dele; o de só leitura fica de fora.
  const multi = { apelido: 'rein', pasta: raiz, repositorios: [{ nome: 'Api', pasta: clone, branchBase: 'develop' }, { nome: 'Web', pasta: clone, branchBase: 'develop' }, { nome: 'Ctrle', pasta: clone, somenteLeitura: true }] }
  const rm = Q.recusaDeAutorNosCommitsDaAtividade({ projeto: multi, integracoes: integracoes(DKT) }, { slug: 'r-1', criadaEm, branches: { Api: 'feat/maquina', Web: 'feat/limpa' } })
  ok('vários repositórios: recusa só o que tem commit de outra conta, com o nome dele na frente', !!rm && rm.startsWith('Api: um commit de `feat/maquina`') && !rm.includes('Web:'), rm ?? '(sem recusa)')

  const fonte = readFileSync(join(RAIZ, 'src/main/arquiteta.ts'), 'utf8')
  const i = fonte.indexOf('async function mergeComOkDoJean(')
  const comeco = fonte.slice(i, i + 2600)
  ok('a conferência está no começo de mergeComOkDoJean, logo depois da de assinatura, antes de qualquer caminho de merge', i > 0 && comeco.indexOf('recusaDeAssinaturaNosCommitsDaAtividade(opts, a)') > 0 && comeco.indexOf('recusaDeAutorNosCommitsDaAtividade(opts, a)') > comeco.indexOf('recusaDeAssinaturaNosCommitsDaAtividade(opts, a)') && comeco.indexOf('recusaDeAutorNosCommitsDaAtividade(opts, a)') < comeco.indexOf('planoDeMerge(opts, a)'))
  ok('a conferência de assinatura e a de autor leem as mesmas branches (uma função só)', (fonte.match(/branchesDaAtividadeComBase\(opts, a\)/g) ?? []).length === 2)
}

console.log('\n(4) a conta do clone é acertada antes do primeiro commit')
{
  const raiz = mkdtempSync(join(dir, 'clone-'))
  const novo = (nome) => {
    const p = join(raiz, nome)
    mkdirSync(p)
    g(p, ['init', '-q', '-b', 'main'])
    return p
  }
  const local = (p, chave) => {
    try {
      return g(p, ['config', '--local', '--get', chave])
    } catch {
      return null
    }
  }
  const semNada = novo('sem-identidade')
  const nota = Q.acertarContaDeCommitDoClone(semNada, DKT)
  ok('clone sem identidade (o clone refeito): grava a conta do projeto no .git/config', local(semNada, 'user.name') === 'SFA-DKT' && local(semNada, 'user.email') === 'githubsfa@dkt.com.br')
  ok('…e devolve a nota para a Arquiteta relatar', /Conta de commit: o clone passou a usar a do projeto, SFA-DKT <githubsfa@dkt\.com\.br>; antes: nenhuma no clone/.test(nota), nota)
  ok('chamado de novo: já está certa, não mexe e não diz nada', Q.acertarContaDeCommitDoClone(semNada, DKT) === '')
  ok('e-mail igual em outra caixa conta como certo', Q.acertarContaDeCommitDoClone(semNada, { nome: 'SFA-DKT', email: 'GithubSFA@dkt.com.br' }) === '' && local(semNada, 'user.email') === 'githubsfa@dkt.com.br')

  const outra = novo('outra-identidade')
  g(outra, ['config', '--local', 'user.name', 'Jean Pierre Rocha'])
  g(outra, ['config', '--local', 'user.email', 'pessoal@exemplo.com'])
  const nota2 = Q.acertarContaDeCommitDoClone(outra, DKT, 'Api')
  ok('clone com OUTRA conta: troca pela do projeto e a nota diz qual era', local(outra, 'user.email') === 'githubsfa@dkt.com.br' && nota2.includes('Api passou a usar a do projeto') && nota2.includes('antes: Jean Pierre Rocha <pessoal@exemplo.com>'), nota2)

  const intocado = novo('sem-declarar')
  g(intocado, ['config', '--local', 'user.name', 'laboratorio'])
  g(intocado, ['config', '--local', 'user.email', 'lab@mikoshi'])
  ok('projeto que não declara conta: o clone fica como está', Q.acertarContaDeCommitDoClone(intocado, undefined) === '' && local(intocado, 'user.email') === 'lab@mikoshi')
  ok('pasta que não é repositório: não lança e não diz nada', Q.acertarContaDeCommitDoClone(join(raiz, 'nao-existe'), DKT) === '')

  // Pelo caminho de verdade: criarBranchDaAtividade num projeto de uma pasta só, com a base declarada no ambientes.json.
  const origem = join(raiz, 'origin.git')
  const clone = join(raiz, 'projeto')
  mkdirSync(origem)
  g(origem, ['init', '-q', '--bare', '-b', 'develop'])
  g(raiz, ['clone', '-q', origem, clone])
  commitar(clone, 'inicio', { nome: 'Outra Pessoa', email: 'outra@cliente.exemplo' })
  g(clone, ['push', '-q', 'origin', 'HEAD:develop'])
  writeFileSync(join(clone, '.git', 'info', 'exclude'), '/.IA/\n')
  mkdirSync(join(clone, '.IA', 'environment'), { recursive: true })
  writeFileSync(join(clone, '.IA', 'environment', 'ambientes.json'), JSON.stringify({ homologacao: { host: 'sem-ssh', pasta: '/var/www', branchBase: 'develop' } }))
  const servico = (a) => ({ gravarAmbiente: (amb) => { if (!a.ambiente) a.ambiente = amb }, gravarBranch: (b) => { a.branch = b } })
  const a = { slug: 'dkt-conta', ambiente: 'homologacao', criadaEm: new Date(Date.now() - 60_000).toISOString() }
  const antes = { ...process.env }
  // A sessão da ponte não tem identidade global: o que vale é o que ficar no clone.
  Object.assign(process.env, { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' })
  for (const k of ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL']) delete process.env[k]
  try {
    const r = Q.criarBranchDaAtividade({ projeto: { apelido: 'dkt', pasta: clone }, integracoes: integracoes(DKT) }, servico(a), a)
    ok('criarBranchDaAtividade cria a branch e, no mesmo passo, deixa o clone com a conta do projeto', r.ok && !!a.branch && local(clone, 'user.name') === 'SFA-DKT' && local(clone, 'user.email') === 'githubsfa@dkt.com.br', JSON.stringify({ r, branch: a.branch }))
    ok('…e a mensagem para a Arquiteta termina com a nota da conta', r.ok && /Branch da atividade/.test(r.mensagem) && /\(Conta de commit: o clone passou a usar a do projeto, SFA-DKT <githubsfa@dkt\.com\.br>; antes: nenhuma no clone\.\)$/.test(r.mensagem), r.mensagem)
    // O commit do dev, sem conta nenhuma no ambiente: sai com a do clone, e a conferência do merge passa.
    writeFileSync(join(clone, 'a.txt'), 'da atividade\n')
    execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-q', '-am', 'feat: commit do dev'], { cwd: clone, env: process.env, stdio: 'pipe' })
    const quem = execFileSync('git', ['log', '-1', '--format=%an <%ae> | %cn <%ce>'], { cwd: clone, encoding: 'utf8', env: process.env }).trim()
    ok('o commit feito depois, sem identidade no ambiente, sai como a conta do projeto', quem === 'SFA-DKT <githubsfa@dkt.com.br> | SFA-DKT <githubsfa@dkt.com.br>', quem)
    ok('…e passa na conferência antes do merge', Q.recusaDeAutorNosCommitsDaAtividade({ projeto: { apelido: 'dkt', pasta: clone }, integracoes: integracoes(DKT) }, a) === null)
    const b = { slug: 'dkt-conta-2', ambiente: 'homologacao', criadaEm: new Date().toISOString() }
    execFileSync('git', ['checkout', '-q', 'develop'], { cwd: clone, env: process.env, stdio: 'pipe' })
    const r2 = Q.criarBranchDaAtividade({ projeto: { apelido: 'dkt', pasta: clone }, integracoes: integracoes(DKT) }, servico(b), b)
    ok('na atividade seguinte a conta já está certa: a mensagem não repete a nota', r2.ok && !/Conta de commit/.test(r2.mensagem), r2.mensagem)
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in antes)) delete process.env[k]
    Object.assign(process.env, antes)
  }
  const fonte = readFileSync(join(RAIZ, 'src/main/arquiteta.ts'), 'utf8')
  ok('com vários repositórios, quem acerta é criarBranchesPorRepositorio (que também é chamado direto, quando um repositório entra depois)', /export function criarBranchesPorRepositorio\([^)]*\)[^{]*\{[\s\S]{0,700}acertarContaDeCommitDoClone\(r\.pasta, conta, r\.nome\)/.test(fonte))
}

console.log(`\n${total - falhas}/${total} ok`)
process.exit(falhas ? 1 : 0)
