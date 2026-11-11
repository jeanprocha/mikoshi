#!/usr/bin/env node
/**
 * TESTE SECO do G.22 — "concluída com sucesso" num projeto de deploy autônomo
 * quer dizer "está em produção" ou "não havia nada para publicar".
 *
 * Seco no sentido de sem VPS nem API: usa REPOSITÓRIOS GIT DE VERDADE num
 * temporário (um `origin` bare e um clone) e um cliente da Vercel falso. Prova:
 *  1. `criarBranchDaAtividade` — em projeto autônomo, atividade sem `ambiente`
 *     herda o único ambiente e ganha branch a partir de origin/main; com dois
 *     ambientes, recusa; com `deploy: 'jean'`, segue sem branch (como sempre).
 *  2. `verificarProducaoAoConcluir`:
 *     a. `deploy: 'jean'` → não interfere;
 *     b. branch sem mudança → "nada a publicar";
 *     c. mudança sem `producao` → recusa dizendo os passos;
 *     d. `sem_producao_motivo` → passa com "NÃO foi para produção";
 *     e. `producao.merge` que não está na base → recusa;
 *     f. merge por SQUASH na main com o conteúdo da branch → passa;
 *     g. branch ganhou commit depois do merge → recusa listando o arquivo;
 *     h. Vercel sem deploy READY do commit → recusa; com READY → passa.
 *
 * Rode com `npm run test:producao-autonoma`.
 */
import { execFileSync } from 'child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, dirname } from 'path'
import { pathToFileURL, fileURLToPath } from 'url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
// Com a suíte inteira (`npm test`), os bundles já foram feitos uma vez no começo — refazer aqui disputaria o arquivo com as outras suítes.
if (!process.env.MIKOSHI_BUNDLES_PRONTOS) execFileSync('npm', ['run', 'build:ponte:arquiteta'], { cwd: RAIZ, stdio: 'pipe', shell: process.platform === 'win32' })
const { criarBranchDaAtividade, verificarProducaoAoConcluir } = await import(
  pathToFileURL(join(RAIZ, 'ponte', 'arquiteta.bundle.mjs')).href
)

let falhas = 0
function ok(condicao, descricao, extra = '') {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}${extra ? `\n      ${extra}` : ''}`)
  }
}

const tmp = mkdtempSync(join(tmpdir(), 'mikoshi-producao-'))
const g = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const origem = join(tmp, 'origin.git')
const clone = join(tmp, 'clone')
const outro = join(tmp, 'outro') // simula o GitHub fazendo o merge
mkdirSync(origem)
g(origem, 'init', '--bare', '-b', 'main')
g(tmp, 'clone', origem, clone)
for (const d of [clone]) {
  g(d, 'config', 'user.email', 'teste@mikoshi')
  g(d, 'config', 'user.name', 'teste')
}
writeFileSync(join(clone, 'app.txt'), 'versao 1\n')
writeFileSync(join(clone, '.gitignore'), '.IA/\n')
g(clone, 'add', '.')
g(clone, 'commit', '-m', 'inicial')
g(clone, 'push', 'origin', 'main')
const escreverAmbientes = (obj) => {
  mkdirSync(join(clone, '.IA', 'environment'), { recursive: true })
  writeFileSync(join(clone, '.IA', 'environment', 'ambientes.json'), JSON.stringify(obj))
}
escreverAmbientes({ producao: { host: 'sem-ssh', pasta: clone, branchBase: 'main' } })

const politica = (deploy, vercelProjetos = []) => ({
  tipo: 'pessoal',
  conta: 'pessoal',
  integracoes: {
    github: { nivel: 'total' },
    vercel: { nivel: vercelProjetos.length ? 'total' : 'nenhum', ...(vercelProjetos.length ? { projetos: vercelProjetos } : {}) },
    railway: { nivel: 'nenhum' }
  },
  deploy,
  criar: false
})
const opcoes = (deploy, extra = {}) => ({
  projeto: { apelido: 'teste', pasta: clone },
  integracoes: {
    politica: politica(deploy, extra.vercelProjetos),
    permitidas: [],
    ferramentasVercel: [],
    publicarBranch: true,
    caminhoContaEnv: '/inexistente',
    ...(extra.clienteVercel ? { clienteVercel: extra.clienteVercel } : {})
  }
})

// Dublê de AtividadeService: só o que criarBranchDaAtividade usa.
function servico(a) {
  return {
    gravarAmbiente: (amb) => { if (!a.ambiente) a.ambiente = amb },
    gravarBranch: (b) => { a.branch = b }
  }
}

try {
  // ===========================================================================
  console.log('\n1. criarBranchDaAtividade — ambiente herdado em projeto autônomo')
  // ===========================================================================
  {
    const a = { slug: 'teste-herda', ambiente: undefined, branchPedida: undefined }
    const r = criarBranchDaAtividade(opcoes('autonomo'), servico(a), a)
    ok(r.ok, 'autônomo sem ambiente: aprova', r.mensagem)
    ok(a.ambiente === 'producao', 'herdou o único ambiente (producao)')
    ok(a.branch === 'feat/teste-herda' && g(clone, 'branch', '--show-current') === 'feat/teste-herda', 'branch feat/<slug> criada a partir de origin/main')
    ok(/herdado/.test(r.mensagem), 'a mensagem diz que o ambiente foi herdado')
    g(clone, 'checkout', '-q', 'main')

    const b = { slug: 'teste-jean', ambiente: undefined }
    const rj = criarBranchDaAtividade(opcoes('jean'), servico(b), b)
    // 06/11 (atividade teste, item 13): sem ambiente, a atividade abre a branch dela a partir de onde o clone está, local.
    ok(rj.ok && !b.ambiente && b.branch === 'feat/teste-jean' && /fica local/.test(rj.mensagem), 'deploy "jean" sem ambiente: abre a branch dela, local', rj.mensagem)

    escreverAmbientes({
      producao: { host: 'sem-ssh', pasta: clone, branchBase: 'main' },
      homologacao: { host: 'sem-ssh', pasta: clone, branchBase: 'develop' }
    })
    const c = { slug: 'teste-dois', ambiente: undefined }
    const r2 = criarBranchDaAtividade(opcoes('autonomo'), servico(c), c)
    ok(!r2.ok && /mais de um ambiente/.test(r2.mensagem), 'autônomo com dois ambientes: recusa e pede para declarar')
    escreverAmbientes({ producao: { host: 'sem-ssh', pasta: clone, branchBase: 'main' } })
  }

  // ===========================================================================
  console.log('\n2. verificarProducaoAoConcluir')
  // ===========================================================================
  const branch = 'feat/teste-herda'
  const a = { slug: 'teste-herda', ambiente: 'producao', branch }

  {
    const r = await verificarProducaoAoConcluir(opcoes('jean'), a, undefined, undefined)
    ok(r.ok && r.bloco === '', 'a. deploy "jean": não interfere')
  }
  {
    const r = await verificarProducaoAoConcluir(opcoes('autonomo'), a, undefined, undefined)
    ok(r.ok && /nada a publicar/.test(r.bloco), 'b. branch sem mudança: "nada a publicar"', r.mensagem || r.bloco)
  }

  g(clone, 'checkout', '-q', branch)
  writeFileSync(join(clone, 'app.txt'), 'versao 2\n')
  g(clone, 'commit', '-qam', 'muda o app')
  g(clone, 'push', '-q', 'origin', branch)

  {
    const r = await verificarProducaoAoConcluir(opcoes('autonomo'), a, undefined, undefined)
    ok(!r.ok && /merge_pull_request/.test(r.mensagem) && /sem_producao_motivo/.test(r.mensagem), 'c. mudança sem "producao": recusa com os passos', r.bloco)
  }
  {
    const r = await verificarProducaoAoConcluir(opcoes('autonomo'), a, undefined, 'o Jean pediu para segurar')
    ok(r.ok && /NÃO foi para produção/.test(r.bloco) && /segurar/.test(r.bloco), 'd. sem_producao_motivo: passa registrando que NÃO foi')
  }
  {
    const shaBranch = g(clone, 'rev-parse', 'HEAD')
    const r = await verificarProducaoAoConcluir(opcoes('autonomo'), a, { pr: '#9', merge: shaBranch, deploys: 'x ok' }, undefined)
    ok(!r.ok && /não está em origin\/main/.test(r.mensagem), 'e. merge que não está na base: recusa', r.bloco)
  }

  // Merge por SQUASH feito "no GitHub" (outro clone), como o PR #1 do ctrle2.
  g(tmp, 'clone', '-q', origem, outro)
  g(outro, 'config', 'user.email', 'gh@mikoshi')
  g(outro, 'config', 'user.name', 'github')
  g(outro, 'fetch', '-q', 'origin', branch)
  g(outro, 'merge', '--squash', `origin/${branch}`)
  g(outro, 'commit', '-qm', 'squash do PR')
  g(outro, 'push', '-q', 'origin', 'main')
  const shaMerge = g(outro, 'rev-parse', 'HEAD')

  {
    const r = await verificarProducaoAoConcluir(opcoes('autonomo'), a, { pr: '#9', merge: shaMerge, deploys: 'Railway api SUCCESS' }, undefined)
    ok(r.ok && /conferido/.test(r.bloco) && r.bloco.includes(shaMerge.slice(0, 7)), 'f. squash na main com o conteúdo da branch: passa e registra', r.mensagem)
  }

  {
    const vazio = { deploys: async () => [{ uid: 'dpl_1', url: 'x', state: 'BUILDING', created: 1, target: 'production', commit: shaMerge }] }
    const r = await verificarProducaoAoConcluir(opcoes('autonomo', { vercelProjetos: ['web'], clienteVercel: vazio }), a, { pr: '#9', merge: shaMerge, deploys: 'x' }, undefined)
    ok(!r.ok && /não tem deploy READY/.test(r.mensagem), 'h1. Vercel ainda BUILDING do commit: recusa')
    const pronto = { deploys: async () => [{ uid: 'dpl_2', url: 'x', state: 'READY', created: 1, target: 'production', commit: shaMerge }] }
    const r2 = await verificarProducaoAoConcluir(opcoes('autonomo', { vercelProjetos: ['web'], clienteVercel: pronto }), a, { pr: '#9', merge: shaMerge, deploys: 'x' }, undefined)
    ok(r2.ok && /web: READY \(dpl_2\) — verificado/.test(r2.bloco), 'h2. Vercel READY do commit: passa e registra como verificado', r2.mensagem)
  }

  writeFileSync(join(clone, 'app.txt'), 'versao 3\n')
  g(clone, 'commit', '-qam', 'mais uma depois do merge')
  {
    const r = await verificarProducaoAoConcluir(opcoes('autonomo'), a, { pr: '#9', merge: shaMerge, deploys: 'x' }, undefined)
    ok(!r.ok && /app\.txt/.test(r.mensagem), 'g. branch ganhou commit depois do merge: recusa citando o arquivo', r.bloco)
  }
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

console.log(falhas ? `\n✗ ${falhas} falha(s)` : '\n✓ tudo passou')
process.exit(falhas ? 1 : 0)
