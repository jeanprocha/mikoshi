#!/usr/bin/env node
/**
 * TESTE SECO do GIT DA DOCUMENTAÇÃO — `ponte/documentacao-git.mjs`. Git de verdade em pastas temporárias, sem modelo.
 * Prova: o git nasce com `core.bare false`, `core.worktree` na `.IA` e o `info/exclude`; NUNCA há `.git` dentro da `.IA`; `commitar` devolve o
 * hash ou "nada a commitar"; `diffDesde` vê arquivo novo e mudado; `restaurar` devolve o que existia e apaga o que é novo; as partes locais
 * (`environment/`, `state/`), `*.bak*` e `*.tmp` não entram; `garantir` é idempotente e corrige o `core.worktree` quando a `.IA` muda de lugar.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const G = await import(pathToFileURL(join(process.cwd(), 'ponte/documentacao-git.mjs')).href)
let falhou = 0
async function verificar(nome, fn) {
  try {
    await fn()
    console.log(`OK   - ${nome}`)
  } catch (err) {
    falhou++
    console.log(`ERRO - ${nome}\n       ${err.stack ?? err.message}`)
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m)
}
const cfg = (gitDir, k) =>
  execFileSync('git', [`--git-dir=${gitDir}`, 'config', k], { encoding: 'utf8' }).trim()

function cenario() {
  const raiz = mkdtempSync(join(tmpdir(), 'docgit-'))
  const home = join(raiz, 'home')
  const ia = join(raiz, 'Repo', 'docs', '.IA')
  mkdirSync(ia, { recursive: true })
  writeFileSync(join(ia, 'README.md'), '# .IA\n', 'utf8')
  const args = { home, apelido: 'proj', repositorio: 'Repo', pastaIA: ia }
  return { raiz, home, ia, args, limpar: () => rmSync(raiz, { recursive: true, force: true }) }
}

await verificar(
  'garantir cria o git com core.bare false, core.worktree na .IA e o exclude; sem .git dentro da .IA',
  () => {
    const c = cenario()
    try {
      const r = G.garantir(c.args)
      assert(r.criou && existsSync(join(r.gitDir, 'HEAD')), 'não criou')
      assert(
        r.gitDir === join(c.home, 'documentacao-git', 'proj', 'Repo.git'),
        `lugar errado: ${r.gitDir}`
      )
      assert(cfg(r.gitDir, 'core.bare') === 'false', 'core.bare')
      assert(cfg(r.gitDir, 'core.worktree') === c.ia, 'core.worktree')
      const ex = readFileSync(join(r.gitDir, 'info', 'exclude'), 'utf8')
      for (const l of ['/environment/', '/state/', '*.bak*', '*.tmp'])
        assert(ex.includes(l), `exclude sem ${l}`)
      assert(!existsSync(join(c.ia, '.git')), 'nasceu .git dentro da .IA')
      const de = G.garantir(c.args)
      assert(!de.criou, 'a segunda chamada recriou')
      assert(
        readFileSync(join(r.gitDir, 'info', 'exclude'), 'utf8') === ex,
        'o exclude mudou na segunda chamada'
      )
    } finally {
      c.limpar()
    }
  }
)

await verificar(
  'commitar: devolve o hash, depois "nada a commitar"; identidade da documentação, sem assinatura',
  () => {
    const c = cenario()
    try {
      const { gitDir } = G.garantir(c.args)
      const a = G.commitar({ ...c.args, mensagem: 'documentação: primeira\n\n- README.md: criado' })
      assert(
        a.commit && /^[0-9a-f]{7,}$/.test(a.commit) && !a.nada,
        `sem hash: ${JSON.stringify(a)}`
      )
      const b = G.commitar({ ...c.args, mensagem: 'x' })
      assert(
        b.nada && b.commit === null && b.motivo === 'nada a commitar',
        `devia dizer nada: ${JSON.stringify(b)}`
      )
      const quem = execFileSync(
        'git',
        [`--git-dir=${gitDir}`, 'log', '-1', '--format=%an <%ae>|%G?|%B'],
        { encoding: 'utf8' }
      )
      assert(
        quem.startsWith('Mikoshi (documentação) <documentacao@mikoshi.local>|N|'),
        `identidade/assinatura: ${quem}`
      )
      assert(quem.includes('- README.md: criado'), 'sem o corpo')
      assert(G.historico(c.args)[0].assunto === 'documentação: primeira', 'histórico')
    } finally {
      c.limpar()
    }
  }
)

await verificar('as partes locais, os backups e os temporários não entram no commit', () => {
  const c = cenario()
  try {
    G.garantir(c.args)
    mkdirSync(join(c.ia, 'environment'), { recursive: true })
    mkdirSync(join(c.ia, 'state'), { recursive: true })
    writeFileSync(join(c.ia, 'environment', 'ambientes.json'), '{}', 'utf8')
    writeFileSync(join(c.ia, 'state', 'x.json'), '{}', 'utf8')
    writeFileSync(join(c.ia, 'ARMADILHAS.md.bak-1'), 'velho', 'utf8')
    // 22/12/2026: o escritor gravou `ARMADILHAS.md.tmp` e ele entrou no histórico.
    writeFileSync(join(c.ia, 'ARMADILHAS.md.tmp'), 'x', 'utf8')
    G.commitar({ ...c.args, mensagem: 'm' })
    const arvore = execFileSync(
      'git',
      [`--git-dir=${G.pastaDoGit(c.home, 'proj', 'Repo')}`, 'ls-tree', '-r', '--name-only', 'HEAD'],
      { encoding: 'utf8' }
    )
      .trim()
      .split('\n')
    assert(arvore.length === 1 && arvore[0] === 'README.md', `entrou o que não devia: ${arvore}`)
  } finally {
    c.limpar()
  }
})

await verificar(
  'diffDesde vê o arquivo mudado e o novo; restaurar devolve um e apaga o outro',
  () => {
    const c = cenario()
    try {
      G.garantir(c.args)
      G.commitar({ ...c.args, mensagem: 'base' })
      writeFileSync(join(c.ia, 'README.md'), '# .IA\n\nlinha nova\n', 'utf8')
      writeFileSync(join(c.ia, 'NOVA.md'), 'nova\n', 'utf8')
      const d = G.diffDesde(c.args)
      assert(d.includes('+linha nova') && d.includes('NOVA.md'), `diff incompleto:\n${d}`)
      assert(
        G.mudadosDesde(c.args)
          .map((m) => `${m.estado}:${m.caminho}`)
          .sort()
          .join() === 'A:NOVA.md,M:README.md',
        'mudados'
      )
      mkdirSync(join(c.ia, 'environment'), { recursive: true })
      writeFileSync(join(c.ia, 'environment', 'local.json'), '{}', 'utf8')
      const r = G.restaurar({
        ...c.args,
        arquivos: ['README.md', 'NOVA.md', '../fora.md', '/etc/passwd', 'environment/local.json']
      })
      assert(
        r.ignorados.join() === 'environment/local.json' &&
          existsSync(join(c.ia, 'environment', 'local.json')),
        'restaurar apagou arquivo local ignorado'
      )
      assert(
        r.restaurados.join() === 'README.md' && r.apagados.join() === 'NOVA.md',
        `restaurar: ${JSON.stringify(r)}`
      )
      assert(readFileSync(join(c.ia, 'README.md'), 'utf8') === '# .IA\n', 'não devolveu o conteúdo')
      assert(!existsSync(join(c.ia, 'NOVA.md')), 'não apagou o novo')
      assert(G.diffDesde(c.args) === '', 'ainda há diff depois de restaurar')
      assert(G.commitar({ ...c.args, mensagem: 'x' }).nada, 'sobrou o que commitar')
    } finally {
      c.limpar()
    }
  }
)

await verificar('arquivo apagado entra no diff e restaurar o traz de volta', () => {
  const c = cenario()
  try {
    G.garantir(c.args)
    writeFileSync(join(c.ia, 'B.md'), 'b\n', 'utf8')
    G.commitar({ ...c.args, mensagem: 'base' })
    rmSync(join(c.ia, 'B.md'))
    assert(G.diffDesde(c.args).includes('deleted file'), 'o diff não viu a remoção')
    G.restaurar({ ...c.args, arquivos: ['B.md'] })
    assert(readFileSync(join(c.ia, 'B.md'), 'utf8') === 'b\n', 'não voltou')
  } finally {
    c.limpar()
  }
})

await verificar('sem nenhum commit: diffDesde mostra tudo e restaurar apaga o listado', () => {
  const c = cenario()
  try {
    G.garantir(c.args)
    assert(G.diffDesde(c.args).includes('README.md'), 'diff sem commit')
    G.restaurar({ ...c.args, arquivos: ['README.md'] })
    assert(!existsSync(join(c.ia, 'README.md')), 'devia ter apagado')
  } finally {
    c.limpar()
  }
})

await verificar(
  'garantir corrige o core.worktree quando a .IA muda de lugar e recusa .git dentro dela; nome de repositório torto é recusado',
  () => {
    const c = cenario()
    try {
      const { gitDir } = G.garantir(c.args)
      const outra = join(c.raiz, 'Outro', 'docs', '.IA')
      mkdirSync(outra, { recursive: true })
      G.garantir({ ...c.args, pastaIA: outra })
      assert(cfg(gitDir, 'core.worktree') === outra, 'core.worktree não andou')
      mkdirSync(join(outra, '.git'))
      let msg = ''
      try {
        G.garantir({ ...c.args, pastaIA: outra })
      } catch (e) {
        msg = e.message
      }
      assert(/\.git dentro/.test(msg), `devia recusar: ${msg}`)
      let torto = false
      try {
        G.pastaDoGit(c.home, 'proj', '../x')
      } catch {
        torto = true
      }
      assert(torto, 'aceitou nome torto')
    } finally {
      c.limpar()
    }
  }
)

console.log(falhou ? `\n${falhou} falha(s)` : '\nTodos os cenários passaram.')
process.exit(falhou ? 1 : 0)
