/**
 * Decisão do Jean (06/11, terceira atividade teste do Laboratório): toda atividade abre na branch padrão do clone, em dia.
 * O Laboratório não declara base nem tem remoto, e a `duplicar` nasceu em cima da branch da `repetir`. Prova de
 * `atualizarClonesDoProjeto` pelo bundle (a porta da VPS): sem base declarada vale a branch padrão; sem remoto, só checkout.
 *
 * 06/12 (DKT): "base declarada" inclui a do ambiente que a atividade ainda vai herdar. A branch padrão do remoto da DKT é a
 * `master`, produção, e a primeira atividade abriu com o clone nela (casos 4 a 8).
 *
 *   npm run test:abertura-na-branch-padrao   (o `npm test` gera o bundle antes; sozinho: npm run build:ponte:arquiteta)
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const {
  atualizarClonesDoProjeto,
  branchBaseDaAbertura,
  branchPadraoDoClone,
  criarBranchDaAtividade
} = await import(pathToFileURL(join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')).href)

let falhas = 0
const ok = (nome, cond, extra = '') => {
  console.log(`  ${cond ? '✓' : '✗'} ${nome}`)
  if (!cond) {
    falhas++
    if (extra) console.log(`      ${String(extra).slice(0, 600)}`)
  }
}
const g = (pasta, args) =>
  execFileSync('git', args, {
    cwd: pasta,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim()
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
const abrir = (pasta) =>
  atualizarClonesDoProjeto({ projeto: { pasta }, emitir: () => {} }, { slug: 'x', titulo: 'x' })

/**
 * O retrato da DKT: remoto com a `master` (produção) como branch padrão e a `develop` como base do trabalho, à frente dela. O clone
 * fica na `develop`, limpo, como a plataforma o encontra. `ambientes` é o `ambientes.json` (fora do git, como na DKT).
 */
const novoProjetoComProducaoNaPadrao = (raiz, nome, ambientes) => {
  const origem = novoRepo(raiz, `${nome}-origem`, 'master')
  g(origem, ['checkout', '-q', '-b', 'develop'])
  writeFileSync(join(origem, 'a.txt'), 'da develop\n')
  g(origem, ['commit', '-q', '-am', 'trabalho que ainda não foi para a produção'])
  g(origem, ['checkout', '-q', 'master'])
  const p = join(raiz, nome)
  execFileSync('git', ['clone', '-q', origem, p])
  g(p, ['config', 'user.email', 't@t'])
  g(p, ['config', 'user.name', 't'])
  g(p, ['checkout', '-q', 'develop'])
  writeFileSync(join(p, '.git', 'info', 'exclude'), '/.IA/\n')
  mkdirSync(join(p, '.IA', 'environment'), { recursive: true })
  if (ambientes)
    writeFileSync(join(p, '.IA', 'environment', 'ambientes.json'), JSON.stringify(ambientes))
  return p
}
const HOMOLOGACAO = { host: 'sem-ssh', pasta: '/var/www', branchBase: 'develop' }
const opcoes = (pasta, deploy) => ({
  projeto: { apelido: 'dkt', pasta },
  emitir: () => {},
  ...(deploy ? { integracoes: { politica: { deploy } } } : {})
})
const naBranch = (p) => g(p, ['rev-parse', '--abbrev-ref', 'HEAD'])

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
    ok(
      'o clone foi para a master',
      g(p, ['rev-parse', '--abbrev-ref', 'HEAD']) === 'master',
      linhas.join('\n')
    )
    ok(
      'a linha diz de onde voltou',
      linhas.some((l) => l.includes('estava na branch `feat/repetir`, voltou à `master`')),
      linhas.join('\n')
    )
    ok(
      'a branch da atividade anterior continua lá',
      g(p, ['branch', '--list', 'feat/repetir']).includes('feat/repetir')
    )
    ok('na master já em dia, a segunda abertura não diz nada', abrir(p).length === 0)
  }

  console.log('\n2) Sem remoto, sujo: fica onde está, com aviso')
  {
    const p = novoRepo(raiz, 'sujo', 'master')
    g(p, ['checkout', '-q', '-b', 'feat/outra'])
    writeFileSync(join(p, 'a.txt'), 'mexido\n')
    const linhas = abrir(p)
    ok(
      'não trocou de branch',
      g(p, ['rev-parse', '--abbrev-ref', 'HEAD']) === 'feat/outra',
      linhas.join('\n')
    )
    ok(
      'avisa que a leitura pode estar velha',
      linhas.some((l) => l.startsWith('⚠') && l.includes('feat/outra')),
      linhas.join('\n')
    )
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
    ok(
      'o clone foi para a main',
      g(p, ['rev-parse', '--abbrev-ref', 'HEAD']) === 'main',
      linhas.join('\n')
    )
    ok(
      'a main local está na ponta do remoto',
      g(p, ['rev-parse', 'HEAD']) === g(origem, ['rev-parse', 'HEAD']),
      linhas.join('\n')
    )
    ok(
      'a linha diz quantos commits trouxe',
      linhas.some((l) => l.includes('1 commit trazido')),
      linhas.join('\n')
    )
  }

  // 06/12 (DKT, primeira atividade pela plataforma): a atividade nasce sem `ambiente`, e a abertura levou o clone da `develop` para
  // a `master`, que lá é produção. A branch só nasceu da `develop` no `aprovar_plano`, que herda o único ambiente do projeto.
  console.log(
    '\n4) Deploy autônomo com UM ambiente (a DKT): abre na base do ambiente, não na branch padrão do remoto'
  )
  {
    const p = novoProjetoComProducaoNaPadrao(raiz, 'dkt', { homologacao: HOMOLOGACAO })
    const a = { slug: 'dkt-x', titulo: 'x' }
    ok('a branch padrão do remoto é a de produção', branchPadraoDoClone(p) === 'master')
    ok(
      'a base da abertura é a do ambiente que a atividade vai herdar',
      branchBaseDaAbertura(opcoes(p, 'autonomo'), a) === 'develop'
    )
    const linhas = atualizarClonesDoProjeto(opcoes(p, 'autonomo'), a)
    ok('o clone continua na develop', naBranch(p) === 'develop', linhas.join('\n'))
    ok('já na base e em dia, a abertura não diz nada', linhas.length === 0, linhas.join('\n'))
    ok(
      'a abertura não grava o ambiente: quem grava é a criação da branch',
      a.ambiente === undefined
    )
    // O estado em que a DKT ficou: clone limpo na master, onde a abertura anterior o deixou.
    g(p, ['checkout', '-q', 'master'])
    const volta = atualizarClonesDoProjeto(opcoes(p, 'autonomo'), a)
    ok(
      'clone que tinha ficado na master volta à develop',
      naBranch(p) === 'develop' &&
        volta.some((l) => l.includes('estava na branch `master`, voltou à `develop`')),
      volta.join('\n')
    )
    // As duas pontas concordam: a branch nasce do mesmo commit que a abertura deixou para a leitura.
    const servico = {
      gravarAmbiente: (amb) => (a.ambiente = amb),
      gravarBranch: (b) => (a.branch = b)
    }
    const lido = g(p, ['rev-parse', 'HEAD'])
    const r = criarBranchDaAtividade(opcoes(p, 'autonomo'), servico, a)
    ok(
      'aprovar_plano herda o mesmo ambiente, e a branch nasce do commit que a abertura leu',
      r.ok &&
        a.ambiente === 'homologacao' &&
        !!a.branch &&
        naBranch(p) === a.branch &&
        g(p, ['rev-parse', 'HEAD']) === lido &&
        lido === g(p, ['rev-parse', 'origin/develop']),
      JSON.stringify({ r, a })
    )
  }

  console.log(
    '\n5) Deploy autônomo com DOIS ambientes: ninguém adivinha, vale a branch padrão do remoto (como antes)'
  )
  {
    const p = novoProjetoComProducaoNaPadrao(raiz, 'dois', {
      homologacao: HOMOLOGACAO,
      producao: { host: 'sem-ssh', pasta: '/var/www', branchBase: 'master' }
    })
    const a = { slug: 'dois-x', titulo: 'x' }
    ok('sem base para a abertura', branchBaseDaAbertura(opcoes(p, 'autonomo'), a) === undefined)
    const linhas = atualizarClonesDoProjeto(opcoes(p, 'autonomo'), a)
    ok('o clone vai para a branch padrão do remoto', naBranch(p) === 'master', linhas.join('\n'))
    const b = { slug: 'dois-y', titulo: 'y', ambiente: 'homologacao' }
    ok(
      'com o ambiente já escolhido, a base é a dele',
      branchBaseDaAbertura(opcoes(p, 'autonomo'), b) === 'develop'
    )
    const linhasB = atualizarClonesDoProjeto(opcoes(p, 'autonomo'), b)
    ok('…e o clone abre nela', naBranch(p) === 'develop', linhasB.join('\n'))
  }

  console.log(
    '\n6) Projeto SEM ficha de acessos (Laboratório, evals, simulação): a atividade não herda ambiente, e nada muda'
  )
  {
    const p = novoProjetoComProducaoNaPadrao(raiz, 'do-jean', { homologacao: HOMOLOGACAO })
    const a = { slug: 'jean-x', titulo: 'x' }
    ok(
      'sem ficha de acessos: sem base para a abertura',
      branchBaseDaAbertura(opcoes(p), a) === undefined
    )
    const linhas = atualizarClonesDoProjeto(opcoes(p), a)
    ok('o clone vai para a branch padrão do remoto', naBranch(p) === 'master', linhas.join('\n'))
  }

  // Nível "branch da atividade" (`deploy: jean`): a plataforma publica a branch, o PR e o merge são do dono. Sem ambiente a branch
  // nascia local e o concluir_atividade não publicava; com UM ambiente que não é produção, ela herda como no deploy autônomo.
  const servicoDe = (a) => ({ gravarAmbiente: (amb) => (a.ambiente = amb), gravarBranch: (b) => (a.branch = b) })
  console.log('\n6b) deploy do Jean com UM ambiente que não é produção: herda (base da abertura e branch concordam)')
  {
    const p = novoProjetoComProducaoNaPadrao(raiz, 'jean-um', { homologacao: HOMOLOGACAO })
    const a = { slug: 'jean-um-x', titulo: 'x' }
    ok('a base da abertura é a do ambiente', branchBaseDaAbertura(opcoes(p, 'jean'), a) === 'develop')
    const linhas = atualizarClonesDoProjeto(opcoes(p, 'jean'), a)
    ok('o clone fica na develop', naBranch(p) === 'develop', linhas.join('\n'))
    const lido = g(p, ['rev-parse', 'HEAD'])
    const r = criarBranchDaAtividade(opcoes(p, 'jean'), servicoDe(a), a)
    ok(
      'a branch nasce do ambiente herdado (a.ambiente gravado), do commit que a abertura leu',
      r.ok && a.ambiente === 'homologacao' && !!a.branch && naBranch(p) === a.branch && g(p, ['rev-parse', 'HEAD']) === lido,
      JSON.stringify({ r, a })
    )
    ok('a mensagem não diz que o projeto publica em produção sozinho', !String(r.mensagem).includes('produção sozinho'), r.mensagem)
  }

  console.log('\n6c) deploy do Jean com um ambiente que parece produção: não herda (como antes)')
  {
    const p = novoProjetoComProducaoNaPadrao(raiz, 'jean-prod', {
      producao: { host: 'sem-ssh', pasta: '/var/www', branchBase: 'master' }
    })
    const a = { slug: 'jean-prod-x', titulo: 'x' }
    ok('sem base para a abertura', branchBaseDaAbertura(opcoes(p, 'jean'), a) === undefined)
    const r = criarBranchDaAtividade(opcoes(p, 'jean'), servicoDe(a), a)
    ok('a branch nasce local, sem ambiente gravado', r.ok && a.ambiente === undefined && !!a.branch, JSON.stringify({ r, a }))
  }

  console.log('\n6d) deploy do Jean com DOIS ambientes: não herda e não recusa (cai na branch local, como antes)')
  {
    const p = novoProjetoComProducaoNaPadrao(raiz, 'jean-dois', {
      homologacao: HOMOLOGACAO,
      staging: { host: 'sem-ssh', pasta: '/var/www', branchBase: 'develop' }
    })
    const a = { slug: 'jean-dois-x', titulo: 'x' }
    ok('sem base para a abertura', branchBaseDaAbertura(opcoes(p, 'jean'), a) === undefined)
    const r = criarBranchDaAtividade(opcoes(p, 'jean'), servicoDe(a), a)
    ok('não recusa, e a branch nasce local sem ambiente', r.ok && a.ambiente === undefined && !!a.branch, JSON.stringify({ r, a }))
  }

  console.log('\n6e) deploy autônomo com UM ambiente de nome "producao": continua herdando (sem filtro de produção)')
  {
    const p = novoProjetoComProducaoNaPadrao(raiz, 'auto-prod', {
      producao: { host: 'sem-ssh', pasta: '/var/www', branchBase: 'develop' }
    })
    const a = { slug: 'auto-prod-x', titulo: 'x' }
    ok('a base da abertura é a do único ambiente', branchBaseDaAbertura(opcoes(p, 'autonomo'), a) === 'develop')
    const r = criarBranchDaAtividade(opcoes(p, 'autonomo'), servicoDe(a), a)
    ok('herda e grava o ambiente', r.ok && a.ambiente === 'producao' && !!a.branch, JSON.stringify({ r, a }))
  }

  console.log(
    '\n7) Deploy autônomo sem ambientes.json, ou com ele quebrado: não lança, e vale a branch padrão'
  )
  {
    const p = novoProjetoComProducaoNaPadrao(raiz, 'sem-ficha', null)
    const a = { slug: 'sem-x', titulo: 'x' }
    ok('sem ambientes.json: sem base', branchBaseDaAbertura(opcoes(p, 'autonomo'), a) === undefined)
    writeFileSync(join(p, '.IA', 'environment', 'ambientes.json'), '{ quebrado')
    ok(
      'ambientes.json que não é JSON: sem base, sem lançar',
      branchBaseDaAbertura(opcoes(p, 'autonomo'), a) === undefined
    )
    const linhas = atualizarClonesDoProjeto(opcoes(p, 'autonomo'), a)
    ok('o clone vai para a branch padrão do remoto', naBranch(p) === 'master', linhas.join('\n'))
  }

  console.log(
    '\n8) Deploy autônomo, um ambiente, clone SUJO fora da base: fica onde está, e o aviso diz qual é a base'
  )
  {
    const p = novoProjetoComProducaoNaPadrao(raiz, 'sujo-dkt', { homologacao: HOMOLOGACAO })
    g(p, ['checkout', '-q', 'master'])
    writeFileSync(join(p, 'a.txt'), 'mexido\n')
    const linhas = atualizarClonesDoProjeto(opcoes(p, 'autonomo'), { slug: 'sujo-x', titulo: 'x' })
    ok('não trocou de branch', naBranch(p) === 'master', linhas.join('\n'))
    ok(
      'o aviso diz que a base é a develop',
      linhas.some((l) => l.startsWith('⚠') && l.includes('a base é `develop`')),
      linhas.join('\n')
    )
  }
} finally {
  rmSync(raiz, { recursive: true, force: true })
}

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo')
process.exit(falhas ? 1 : 0)
