/**
 * Assinatura de agente no commit do cliente (20/11), em três camadas:
 *   1. as sessões da ponte desligam a atribuição do Claude Code (`settings.attribution`) sem perder a compactação;
 *   2. o `PreToolUse` recusa `git commit`/`merge`/`tag` com assinatura (regra pura em `rastros.ts`, chamada por `hookDoCommit`);
 *   3. antes do cartão de merge, o `git log <base>..<branch>` passa pela MESMA regra.
 * Roda sem VPS e sem modelo: git de verdade num repositório temporário.
 */
import { buildSync } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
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
const dirBundle = mkdtempSync(join(DIST_TESTE, 'assinatura-'))
function bundlar(entrada, nome) {
  const outfile = join(dirBundle, `${nome}.mjs`)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
  return pathToFileURL(outfile).href
}
const R = await import(bundlar('src/main/rastros.ts', 'rastros'))
const Q = await import(bundlar('src/main/arquiteta.ts', 'arquiteta'))
const S = await import(pathToFileURL(join(process.cwd(), 'ponte', 'sem-atribuicao.mjs')).href)

const ASSINADO = 'git commit -m "feat(cliente): ordena por nome\n\nCo-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"'
const HEREDOC = `git commit -m "$(cat <<'EOF'\nfeat(cliente): ordena por nome\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)\n\nCo-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>\nEOF\n)"`

console.log('\n(2) O gancho do commit (regra pura de rastros.ts)')
{
  ok('(a) Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com> é recusado', !!R.recusaDeComandoDeGitComAssinatura(ASSINADO))
  ok('(a) a recusa dá a saída', /refaça o commit sem o rodapé/i.test(R.recusaDeComandoDeGitComAssinatura(ASSINADO) ?? ''))
  ok('(a) em heredoc também', !!R.recusaDeComandoDeGitComAssinatura(HEREDOC))
  ok('(b) "Generated with [Claude Code]" é recusado', !!R.recusaDeComandoDeGitComAssinatura('git commit -m "x" -m "Generated with [Claude Code](https://claude.com/claude-code)"'))
  ok('(b) o robô + Generated é recusado', !!R.recusaDeComandoDeGitComAssinatura('git commit -m "x\n\n🤖 Generated with something"'))
  ok('(c) citar "a API do Claude" no corpo passa', R.recusaDeComandoDeGitComAssinatura('git commit -m "feat(chat): chama a API do Claude com timeout\n\nO Claude responde em JSON."') === null)
  ok('(d) Co-Authored-By de pessoa passa', R.recusaDeComandoDeGitComAssinatura('git commit -m "feat: x\n\nCo-Authored-By: Maria Silva <maria@exemplo.com>"') === null)
  ok('--amend, merge -m e tag -m com assinatura também são recusados',
    ['git commit --amend -m "x\n\nCo-Authored-By: Claude <noreply@anthropic.com>"', 'git merge -m "m\n\nCo-Authored-By: Claude <noreply@anthropic.com>" outra', 'git tag -a v1 -m "v1\n\nGenerated with [Claude Code]"', 'git -c user.name="a b" commit -m "x\n\nCo-Authored-By: Claude <noreply@anthropic.com>"'].every((c) => !!R.recusaDeComandoDeGitComAssinatura(c)))
  ok('quem procura a assinatura no histórico não é commit (git log --grep)', R.recusaDeComandoDeGitComAssinatura('git log --grep "Co-Authored-By: Claude" --oneline') === null)
  ok('echo com a assinatura não é commit', R.recusaDeComandoDeGitComAssinatura('echo "Co-Authored-By: Claude <noreply@anthropic.com>"') === null)
  ok('git commit -F arquivo: sem o texto do arquivo passa (a camada 3 cobre)', R.recusaDeComandoDeGitComAssinatura('git commit -F msg.txt') === null)
  ok('git commit -F arquivo: com o texto do arquivo lido, recusa', !!R.recusaDeComandoDeGitComAssinatura('git commit -F msg.txt', 'x\n\nCo-Authored-By: Claude <noreply@anthropic.com>'))
  ok('arquivoDeMensagemDoComando acha -F e --file, e ignora -F -', R.arquivoDeMensagemDoComando('git commit -F msg.txt') === 'msg.txt' && R.arquivoDeMensagemDoComando('git commit --file=/tmp/m') === '/tmp/m' && R.arquivoDeMensagemDoComando('git commit -F - <<EOF') === null)
  ok('o regex da assinatura é separado do RE_RASTRO: "Claude" solta não é rastro da plataforma', R.rastrosDaPlataforma('a API do Claude').length === 0)
  ok('o gancho está registrado em ponte-trabalho.mjs para toda sessão', /hooks: \{ PreToolUse: \[\{ hooks: \[hookDoCommit\(\)/.test(readFileSync('ponte/ponte-trabalho.mjs', 'utf8')))
}

console.log('\n(2b) As mensagens que a própria plataforma escreve')
{
  ok('recusaDeMensagemComRastro recusa a assinatura', /assinatura de agente/.test(R.recusaDeMensagemComRastro('fix(x): y\n\nCo-Authored-By: Claude <noreply@anthropic.com>') ?? ''))
  ok('e continua deixando passar mensagem limpa', R.recusaDeMensagemComRastro('fix(cliente): ordena por nome') === null)
}

console.log('\n(3) A conferência antes do cartão de merge (git de verdade)')
{
  const raiz = mkdtempSync(join(tmpdir(), 'assinatura-git-'))
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Dev', '-c', 'user.email=dev@exemplo.com', '-c', 'commit.gpgsign=false', ...args], { cwd: raiz, encoding: 'utf8' })
  git('init', '-q', '-b', 'homolog')
  writeFileSync(join(raiz, 'a.txt'), '1\n')
  git('add', '.')
  git('commit', '-q', '-m', 'inicio')
  git('checkout', '-q', '-b', 'feat/x')
  writeFileSync(join(raiz, 'a.txt'), '2\n')
  git('commit', '-q', '-am', 'feat(cliente): ordena por nome\n\nCo-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>')
  writeFileSync(join(raiz, 'a.txt'), '3\n')
  git('commit', '-q', '-am', 'fix(cliente): limpa\n\nCorrige a chamada da API do Claude.')
  const projeto = { apelido: 'p', pasta: raiz, repositorios: [{ nome: 'Api', pasta: raiz, branchBase: 'homolog' }, { nome: 'Web', pasta: raiz, somenteLeitura: true }] }
  const atividade = { slug: 'p-1', branches: { Api: 'feat/x' } }
  const recusa = Q.recusaDeAssinaturaNosCommitsDaAtividade({ projeto }, atividade)
  const sha = git('log', '--format=%h', '--grep=ordena por nome', '-n', '1').trim()
  ok('(e) o git log com um commit assinado barra, e a recusa cita o commit', !!recusa && recusa.includes(sha.slice(0, 7)), recusa ?? '(sem recusa)')
  ok('(e) a recusa cita o rodapé e o repositório', !!recusa && /noreply@anthropic\.com|Co-Authored-By/i.test(recusa) && recusa.startsWith('Api:'))
  ok('(e) o commit assinado NÃO é o último: a recusa manda ao Jean em vez de corrigir_commit', !!recusa && /ÚLTIMO commit/.test(recusa) && /perguntar_ao_jean/.test(recusa))
  // Só o último assinado: a saída é corrigir_commit.
  git('checkout', '-q', '-b', 'feat/y', 'homolog')
  writeFileSync(join(raiz, 'a.txt'), '9\n')
  git('commit', '-q', '-am', 'feat: z\n\nGenerated with [Claude Code](https://claude.com/claude-code)')
  const r2 = Q.recusaDeAssinaturaNosCommitsDaAtividade({ projeto }, { slug: 'p-2', branches: { Api: 'feat/y' } })
  ok('(e) só o último assinado: a saída é corrigir_commit', !!r2 && /corrigir_commit/.test(r2) && !/perguntar_ao_jean/.test(r2), r2 ?? '')
  // Branch limpa não barra.
  git('checkout', '-q', '-b', 'feat/z', 'homolog')
  writeFileSync(join(raiz, 'a.txt'), '7\n')
  git('commit', '-q', '-am', 'feat: limpo\n\nCo-Authored-By: Maria Silva <maria@exemplo.com>')
  ok('(e) branch limpa (coautora humana) não barra', Q.recusaDeAssinaturaNosCommitsDaAtividade({ projeto }, { slug: 'p-3', branches: { Api: 'feat/z' } }) === null)
  ok('(e) a conferência está no começo de mergeComOkDoJean', /recusaDeAssinaturaNosCommitsDaAtividade\(opts, a\)/.test(readFileSync('src/main/arquiteta.ts', 'utf8')))
}

console.log('\n(1) As opções de cada sessão da ponte')
{
  const compact = await (async () => {
    // `configCompactacao` mora em ponte-arquiteta.mjs, que roda `main` ao importar: confere pelo texto + pelo helper.
    const fonte = readFileSync('ponte/ponte-arquiteta.mjs', 'utf8')
    return { fonte }
  })()
  const s = S.comSemAtribuicao({ autoCompactEnabled: true, autoCompactWindow: 60000, precomputeCompactionEnabled: true })
  ok('(f) comSemAtribuicao desliga commit, pr e o trailer de sessão', s.attribution.commit === '' && s.attribution.pr === '' && s.attribution.sessionUrl === false && s.includeCoAuthoredBy === false)
  ok('(f) e mantém a compactação', s.autoCompactEnabled === true && s.autoCompactWindow === 60000 && s.precomputeCompactionEnabled === true)
  ok('(f) sem base, só a atribuição', JSON.stringify(Object.keys(S.comSemAtribuicao()).sort()) === JSON.stringify(['attribution', 'includeCoAuthoredBy']))
  ok('(f) não muta o base nem congela a saída', (() => { const b = { x: 1 }; const r = S.comSemAtribuicao(b); r.attribution.commit = 'z'; return !('attribution' in b) && S.ATRIBUICAO_DESLIGADA.commit === '' })())
  ok('(f) a Arquiteta: configCompactacao passa por comSemAtribuicao', /return comSemAtribuicao\(\{\s+autoCompactEnabled: true,/.test(compact.fonte))
  const dev = readFileSync('ponte/ponte-trabalho.mjs', 'utf8')
  ok('(f) o dev/revisor/observador/documentação (ponte-trabalho): settings: comSemAtribuicao()', /settings: comSemAtribuicao\(\)/.test(dev))
  const conv = readFileSync('ponte/conversa-projeto.mjs', 'utf8')
  ok('(f) o chat do projeto: settings com comSemAtribuicao e a compactação', /settings: comSemAtribuicao\(\{ autoCompactEnabled: true, precomputeCompactionEnabled: true \}\)/.test(conv))
  const sdk = readFileSync('node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts', 'utf8')
  ok('o SDK instalado declara attribution.commit/pr/sessionUrl', /attribution\?: \{[\s\S]*?commit\?: string;[\s\S]*?pr\?: string;[\s\S]*?sessionUrl\?: boolean;/.test(sdk))
}

console.log(`\n${falhas ? `${falhas} de ${total} FALHARAM` : `tudo certo (${total} conferências)`}`)
process.exit(falhas ? 1 : 0)
