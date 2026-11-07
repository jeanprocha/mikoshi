/**
 * Decisão do Jean (06/11, terceira atividade teste do Laboratório): toda atividade abre na branch padrão do clone, em dia.
 * O Laboratório não declara base nem tem remoto, e a `duplicar` nasceu em cima da branch da `repetir`. Prova de
 * `atualizarClonesDoProjeto` pelo bundle (a porta da VPS): sem base declarada vale a branch padrão; sem remoto, só checkout.
 *
 *   npm run build:ponte && node scripts/testar-abertura-na-branch-padrao.mjs
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const { atualizarClonesDoProjeto, branchPadraoDoClone } = await import(pathToFileURL(join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')).href)

let falhas = 0
const ok = (nome, cond, extra = '') => {
  console.log(`  ${cond ? '✓' : '✗'} ${nome}`)
  if (!cond) {
    falhas++
    if (extra) console.log(`      ${String(extra).slice(0, 600)}`)
  }
}
const g = (pasta, args) => execFileSync('git', args, { cwd: pasta, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const novoRepo = (raiz, nome, inicial) => {
  const p = join(raiz, nome)
  execFileSync('git', ['init', '-q', '-b', inicial, p])
  g(p, ['config', 'user.email', 't@t'])
  g(p, ['config', 'user.name', 't'])
  writeFileSync(join(p, 'a.txt'), '1\n')
  g(p, ['add', '.'])
  g(p, ['commit', '-q', '-m', 'zero'])
  return p
}
const abrir = (pasta) => atualizarClonesDoProjeto({ projeto: { pasta }, emitir: () => {} }, { slug: 'x', titulo: 'x' })

const raiz = mkdtempSync(join(tmpdir(), 'abertura-'))
try {
  console.log('\n1) Sem remoto, limpo, na branch de outra atividade: volta à master')
  {
    const p = novoRepo(raiz, 'lab', 'master')
    g(p, ['checkout', '-q', '-b', 'feat/repetir'])
    writeFileSync(join(p, 'b.txt'), 'repetir\n')
    g(p, ['add', '.'])
    g(p, ['commit', '-q', '-m', 'repetir'])
    ok('a branch padrão do clone sem remoto é a master', branchPadraoDoClone(p) === 'master')
    const linhas = abrir(p)
    ok('o clone foi para a master', g(p, ['rev-parse', '--abbrev-ref', 'HEAD']) === 'master', linhas.join('\n'))
    ok('a linha diz de onde voltou', linhas.some((l) => l.includes('estava na branch `feat/repetir`, voltou à `master`')), linhas.join('\n'))
    ok('a branch da atividade anterior continua lá', g(p, ['branch', '--list', 'feat/repetir']).includes('feat/repetir'))
    ok('na master já em dia, a segunda abertura não diz nada', abrir(p).length === 0)
  }

  console.log('\n2) Sem remoto, sujo: fica onde está, com aviso')
  {
    const p = novoRepo(raiz, 'sujo', 'master')
    g(p, ['checkout', '-q', '-b', 'feat/outra'])
    writeFileSync(join(p, 'a.txt'), 'mexido\n')
    const linhas = abrir(p)
    ok('não trocou de branch', g(p, ['rev-parse', '--abbrev-ref', 'HEAD']) === 'feat/outra', linhas.join('\n'))
    ok('avisa que a leitura pode estar velha', linhas.some((l) => l.startsWith('⚠') && l.includes('feat/outra')), linhas.join('\n'))
  }

  console.log('\n3) Com remoto (origin/HEAD na main): volta à main e traz o que o remoto tem')
  {
    const origem = novoRepo(raiz, 'origem', 'main')
    const p = join(raiz, 'clone')
    execFileSync('git', ['clone', '-q', origem, p])
    g(p, ['config', 'user.email', 't@t'])
    g(p, ['config', 'user.name', 't'])
    g(p, ['checkout', '-q', '-b', 'feat/velha'])
    writeFileSync(join(origem, 'c.txt'), 'novo\n')
    g(origem, ['add', '.'])
    g(origem, ['commit', '-q', '-m', 'novo no remoto'])
    ok('a branch padrão vem do origin/HEAD', branchPadraoDoClone(p) === 'main')
    const linhas = abrir(p)
    ok('o clone foi para a main', g(p, ['rev-parse', '--abbrev-ref', 'HEAD']) === 'main', linhas.join('\n'))
    ok('a main local está na ponta do remoto', g(p, ['rev-parse', 'HEAD']) === g(origem, ['rev-parse', 'HEAD']), linhas.join('\n'))
    ok('a linha diz quantos commits trouxe', linhas.some((l) => l.includes('1 commit trazido')), linhas.join('\n'))
  }
} finally {
  rmSync(raiz, { recursive: true, force: true })
}

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo')
process.exit(falhas ? 1 : 0)
