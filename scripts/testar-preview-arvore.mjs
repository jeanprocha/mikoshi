#!/usr/bin/env node
/**
 * TESTE SECO do preview por fase (item 2 de docs/REAVALIACAO-CAPACIDADES.md, 2026-10-25): o que
 * `src/main/preview.ts` faz sozinho, sem sessão de modelo e sem a Arquiteta por cima. O ponta a ponta com a
 * ferramenta `subir_preview` está em `scripts/testar-multi-repo.mjs` (seção 10f).
 *
 *  1. `fotografarArvore`: a árvore de trabalho vira um commit filho do HEAD (arquivo novo e mudado entram), sem mexer em
 *     HEAD, índice, status nem refs; árvore igual ao HEAD devolve o próprio HEAD.
 *  2. `subirPreviewDaArvore` com falsos: refs/pastas/modo chegam ao comando; repositório que a atividade não tocou vai
 *     na base; foto que falha vira "falhou" sem subir nada; preview de pé é derrubado antes e conta como reinício; subida
 *     que lança derruba o que houver.
 *  3. `varrerPreviews` com `exceto` poupa a atividade que está reiniciando o próprio preview.
 *  4. `faseTocaInterface`: a régua do lembrete.
 *
 * Rode com `node scripts/testar-preview-arvore.mjs`.
 */
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

let falhas = 0
function ok(nome, condicao, detalhe = '') {
  if (condicao) console.log(`  ✓ ${nome}`)
  else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 600).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const lab = mkdtempSync(join(tmpdir(), 'mikoshi-preview-arvore-'))
const bundle = join(lab, 'preview.bundle.mjs')
execFileSync('npx', ['esbuild', 'src/main/preview.ts', '--bundle', '--format=esm', '--platform=node', `--outfile=${bundle}`, '--log-level=error'], { stdio: 'inherit', shell: true })
const { fotografarArvore, subirPreviewDaArvore, varrerPreviews, faseTocaInterface, previewDePe, repositoriosDefasadosNoPreview } = await import(pathToFileURL(bundle).href)

const g = (args, cwd) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe' }).toString().trim()
const vivo = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const filhosVivos = []

try {
  console.log('(1) fotografarArvore')
  const repo = join(lab, 'repo')
  mkdirSync(repo, { recursive: true })
  g(['init', '-q', '-b', 'main'], repo)
  writeFileSync(join(repo, 'a.txt'), 'a1\n')
  writeFileSync(join(repo, '.gitignore'), 'ignorado/\n')
  g(['add', '.'], repo)
  g(['commit', '-q', '-m', 'um'], repo)
  const head = g(['rev-parse', 'HEAD'], repo)
  const limpa = fotografarArvore(repo)
  ok('árvore igual ao HEAD: devolve o próprio HEAD, "limpa"', limpa.ok && limpa.sha === head && limpa.limpa === true, JSON.stringify(limpa))
  writeFileSync(join(repo, 'a.txt'), 'a2 mudado\n')
  mkdirSync(join(repo, 'src'), { recursive: true })
  writeFileSync(join(repo, 'src', 'nova.vue'), '<template>nova</template>\n')
  mkdirSync(join(repo, 'ignorado'), { recursive: true })
  writeFileSync(join(repo, 'ignorado', 'x.txt'), 'não entra\n')
  g(['add', 'a.txt'], repo) // uma mudança já no índice real: ela não pode ser desfeita nem duplicada
  writeFileSync(join(repo, 'a.txt'), 'a3 depois do add\n')
  const antes = { head, status: g(['status', '--short'], repo), refs: g(['for-each-ref'], repo), indice: g(['diff', '--cached', '--name-only'], repo), commits: g(['rev-list', '--all', '--count'], repo) }
  const foto = fotografarArvore(repo)
  ok('árvore suja: um commit novo, filho do HEAD, não limpa', foto.ok && foto.sha !== head && foto.limpa === false && g(['rev-parse', `${foto.sha}^`], repo) === head, JSON.stringify(foto))
  ok('o commit leva a mudança não commitada e o arquivo novo, não o ignorado', foto.ok && g(['show', `${foto.sha}:a.txt`], repo) === 'a3 depois do add' && g(['show', `${foto.sha}:src/nova.vue`], repo).includes('nova') && !g(['ls-tree', '-r', '--name-only', foto.sha], repo).includes('ignorado'))
  ok('conta os arquivos além do HEAD', foto.ok && foto.arquivos === 2, JSON.stringify(foto))
  ok('o repositório não mudou: HEAD, status, índice, refs e commits alcançáveis', g(['rev-parse', 'HEAD'], repo) === antes.head && g(['status', '--short'], repo) === antes.status && g(['for-each-ref'], repo) === antes.refs && g(['diff', '--cached', '--name-only'], repo) === antes.indice && g(['rev-list', '--all', '--count'], repo) === antes.commits)
  ok('fora de um repositório: falha com motivo, sem lançar', fotografarArvore(join(lab, 'nao-existe')).ok === false && fotografarArvore(lab).ok === false)

  console.log('(2) subirPreviewDaArvore com falsos')
  const pastaAtividade = join(lab, 'atividades', 'rein-2026-10-25-x')
  mkdirSync(pastaAtividade, { recursive: true })
  const config = { repositorio: 'web', comando: 'falso' }
  const chamadas = []
  const subirFalso = (resultado) => async (a) => {
    chamadas.push(a)
    return resultado ?? { ok: true, preview: { pid: 0, base: `/preview/${a.slug}/`, url: `http://127.0.0.1:47840/preview/${a.slug}/`, rotas: [], refs: a.refs, subiuEm: new Date().toISOString(), ttlMin: 1440, log: join(a.pastaAtividade, 'preview.log') } }
  }
  const fotos = []
  const fotografarFalso = (pasta) => (fotos.push(pasta), { ok: true, sha: pasta.endsWith('web') ? 'a'.repeat(40) : 'b'.repeat(40), limpa: pasta.endsWith('api'), arquivos: 3 })
  const r1 = await subirPreviewDaArvore({
    config,
    cwd: '/x/web',
    pastaAtividade,
    slug: 'rein-2026-10-25-x',
    repos: [{ nome: 'web', pasta: '/x/web' }, { nome: 'api', pasta: '/x/api' }, { nome: 'ref', ref: 'homolog' }],
    fotografar: fotografarFalso,
    subir: subirFalso()
  })
  const c = chamadas[0]
  ok('devolve "de pé" com a origem de cada repositório', r1.ok && r1.reiniciado === false && r1.origens.length === 3 && r1.origens[0].includes('árvore de trabalho, 3 arquivo(s)') && r1.origens[1].includes('igual ao HEAD') && r1.origens[2].includes('base'), JSON.stringify(r1))
  ok('as refs: os da atividade na foto, o outro na base', c.refs.web === 'a'.repeat(40) && c.refs.api === 'b'.repeat(40) && c.refs.ref === 'homolog', JSON.stringify(c.refs))
  ok('o repositório fora da atividade não é fotografado', JSON.stringify(fotos) === JSON.stringify(['/x/web', '/x/api']))
  ok('o comando recebe o modo árvore e a pasta de cada repositório da atividade', c.envExtra.PREVIEW_MODO === 'arvore' && c.envExtra.PREVIEW_ARVORE_WEB === '/x/web' && c.envExtra.PREVIEW_ARVORE_API === '/x/api' && c.envExtra.PREVIEW_ARVORE_REF === undefined, JSON.stringify(c.envExtra))
  ok('o preview registra a pasta fotografada de cada repositório da atividade (para saber se envelheceu)', c.arvores.web === '/x/web' && c.arvores.api === '/x/api' && c.arvores.ref === undefined, JSON.stringify(c.arvores))
  ok('o teto de tempo é o da ferramenta (6 min), a menos que se peça outro', c.prazoMs === 6 * 60_000)
  ok('o log recebe a nota de onde saiu cada ref', c.notaDoLog.includes('árvore de trabalho') && c.notaDoLog.includes('web @ aaaaaaaaa'), c.notaDoLog)

  const foraFoto = await subirPreviewDaArvore({ config, cwd: '/x/web', pastaAtividade, slug: 's', repos: [{ nome: 'web', pasta: '/x/web' }], fotografar: () => ({ ok: false, motivo: 'git add falhou' }), subir: subirFalso() })
  ok('foto que falha: "falhou" com o repositório e o motivo, e nada sobe', !foraFoto.ok && foraFoto.motivo === 'web: git add falhou' && chamadas.length === 1, JSON.stringify(foraFoto))
  const comandoFalhou = await subirPreviewDaArvore({ config, cwd: '/x/web', pastaAtividade, slug: 's', repos: [{ nome: 'web', pasta: '/x/web' }], fotografar: fotografarFalso, subir: subirFalso({ ok: false, motivo: 'o comando saiu (código 3)' }) })
  ok('comando que não sobe: o motivo vem como está', !comandoFalhou.ok && comandoFalhou.motivo === 'o comando saiu (código 3)')

  // Um preview de pé da atividade: cai antes de subir o novo, e o resultado diz que foi reinício.
  const antigo = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: process.platform !== 'win32' })
  filhosVivos.push(antigo)
  writeFileSync(join(pastaAtividade, 'preview.json'), JSON.stringify({ pid: antigo.pid, base: '/preview/s/', url: 'u', rotas: [], refs: {}, subiuEm: 'x', ttlMin: 1, log: 'l' }))
  ok('previewDePe enxerga o processo vivo', previewDePe(pastaAtividade)?.pid === antigo.pid)
  const reinicio = await subirPreviewDaArvore({ config, cwd: '/x/web', pastaAtividade, slug: 's', repos: [{ nome: 'web', pasta: '/x/web' }], fotografar: fotografarFalso, subir: subirFalso() })
  ok('reinício: conta como reiniciado', reinicio.ok && reinicio.reiniciado === true, JSON.stringify(reinicio))
  await new Promise((r) => setTimeout(r, 300))
  ok('reinício: o processo antigo caiu e o registro antigo saiu', !vivo(antigo.pid) && !existsSync(join(pastaAtividade, 'preview.json')))
  ok('previewDePe sem registro: nulo', previewDePe(pastaAtividade) === null)

  const lancou = await subirPreviewDaArvore({
    config,
    cwd: '/x/web',
    pastaAtividade,
    slug: 's',
    repos: [{ nome: 'web', pasta: '/x/web' }],
    fotografar: fotografarFalso,
    subir: async () => {
      throw new Error('estourou no meio')
    }
  })
  ok('subida que lança: vira "falhou", não propaga', !lancou.ok && lancou.motivo.includes('estourou no meio'), JSON.stringify(lancou))

  console.log('(3) varrerPreviews com exceto')
  const atividades = join(lab, 'varredura')
  const vizinha = join(atividades, 'rein-outra')
  const propria = join(atividades, 'rein-propria')
  const alheia = join(atividades, 'dkt-qualquer')
  for (const p of [vizinha, propria, alheia]) mkdirSync(p, { recursive: true })
  const filhos = {}
  for (const [nome, p] of [['vizinha', vizinha], ['propria', propria], ['alheia', alheia]]) {
    const f = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: process.platform !== 'win32' })
    filhosVivos.push(f)
    filhos[nome] = f
    writeFileSync(join(p, 'preview.json'), JSON.stringify({ pid: f.pid, base: '/preview/x/', url: 'u', rotas: [], refs: {}, subiuEm: 'x', ttlMin: 1, log: 'l' }))
  }
  const derrubados = await varrerPreviews(atividades, 'rein', 'rein-propria')
  await new Promise((r) => setTimeout(r, 300))
  ok('derruba a vizinha do projeto', derrubados.length === 1 && derrubados[0] === 'rein-outra' && !vivo(filhos.vizinha.pid))
  ok('poupa a que está reiniciando o próprio preview', vivo(filhos.propria.pid) && existsSync(join(propria, 'preview.json')))
  ok('poupa a de outro projeto', vivo(filhos.alheia.pid))
  const todas = await varrerPreviews(atividades, 'rein')
  ok('sem exceto, varre também a própria (o comportamento de antes)', todas.includes('rein-propria'))

  console.log('(4) faseTocaInterface')
  const web = { repositorio: 'web', comando: 'x' }
  ok('sem preview declarado: nunca', faseTocaInterface(null, { repositorio: 'web' }, ['web/src/a.vue']) === false)
  ok('fase no repositório do preview: sim', faseTocaInterface(web, { repositorio: 'web' }) === true)
  ok('fase de ambiente, de documentação ou só de comentário: não', !faseTocaInterface(web, { repositorio: 'web', tipo: 'ambiente' }) && !faseTocaInterface(web, { repositorio: 'web', documentacao: true }) && !faseTocaInterface(web, { repositorio: 'web', so_comentario: true }))
  ok('fase da api sem arquivo de tela: não', faseTocaInterface(web, { repositorio: 'api' }, ['api/app/Http/X.php', 'web/README.md']) === false)
  ok('fase da api, mas a atividade mexe em arquivo de tela: sim', faseTocaInterface(web, { repositorio: 'api' }, ['api/app/X.php', 'web/src/pages/Lista.tsx']) === true)
  ok('pasta de views e css contam', faseTocaInterface(web, { repositorio: 'api' }, ['api/resources/views/x.php']) === true && faseTocaInterface(web, { repositorio: 'api' }, ['a\\b\\estilo.scss']) === true)
  ok('projeto de uma pasta só (fase sem repositório): vale o arquivo', faseTocaInterface({ comando: 'x' }, {}, ['src/App.vue']) === true && faseTocaInterface({ comando: 'x' }, {}, ['src/servico.ts']) === false)
  console.log('(5) preview defasado: a árvore de agora contra a fotografia do preview (15/11, defeito 5)')
  const repoD = join(lab, 'repo-defasado')
  mkdirSync(repoD, { recursive: true })
  g(['init', '-q', '-b', 'main'], repoD)
  writeFileSync(join(repoD, 'tela.vue'), 'versao 1\n')
  g(['add', '.'], repoD)
  g(['commit', '-q', '-m', 'um'], repoD)
  const pastaD = join(lab, 'atividades', 'rein-defasado')
  mkdirSync(pastaD, { recursive: true })
  const fotoD = fotografarArvore(repoD)
  // pid do próprio teste: "de pé" sem subir nada.
  writeFileSync(join(pastaD, 'preview.json'), JSON.stringify({ pid: process.pid, base: '/preview/rein-defasado/', url: 'http://127.0.0.1:47840/preview/rein-defasado/', rotas: [], refs: { web: fotoD.sha }, arvores: { web: repoD }, subiuEm: 'x', ttlMin: 1, log: 'l' }))
  ok('árvore igual à fotografia: em dia', JSON.stringify(repositoriosDefasadosNoPreview(pastaD)) === '[]')
  writeFileSync(join(repoD, 'tela.vue'), 'versao 2 (correcao da fase)\n')
  ok('mudança não commitada depois do preview: defasado', JSON.stringify(repositoriosDefasadosNoPreview(pastaD)) === '["web"]')
  g(['commit', '-qam', 'dois'], repoD)
  ok('a mesma mudança já commitada continua defasada', JSON.stringify(repositoriosDefasadosNoPreview(pastaD)) === '["web"]')
  const fotoNova = fotografarArvore(repoD)
  writeFileSync(join(pastaD, 'preview.json'), JSON.stringify({ pid: process.pid, base: '/preview/rein-defasado/', url: 'u', rotas: [], refs: { web: fotoNova.sha }, arvores: { web: repoD }, subiuEm: 'x', ttlMin: 1, log: 'l' }))
  ok('depois de subir de novo (foto nova): em dia, mesmo com HEAD diferente', JSON.stringify(repositoriosDefasadosNoPreview(pastaD)) === '[]')
  writeFileSync(join(pastaD, 'preview.json'), JSON.stringify({ pid: process.pid, base: 'b', url: 'u', rotas: [], refs: { web: fotoD.sha }, subiuEm: 'x', ttlMin: 1, log: 'l' }))
  ok('preview sem as pastas registradas (do merge, ou antigo): não trava', JSON.stringify(repositoriosDefasadosNoPreview(pastaD)) === '[]')
  ok('sem preview: não trava', JSON.stringify(repositoriosDefasadosNoPreview(join(lab, 'nao-existe'))) === '[]')

  console.log('(6) a prova de tela no preview defasado é recusada, e fora dele não')
  const bundleNav = join(lab, 'navegador.bundle.mjs')
  execFileSync('npx', ['esbuild', 'src/main/navegador.ts', '--bundle', '--format=esm', '--platform=node', `--outfile=${bundleNav}`, '--log-level=error'], { stdio: 'inherit', shell: true })
  const { executarNaTela } = await import(pathToFileURL(bundleNav).href)
  writeFileSync(join(pastaD, 'preview.json'), JSON.stringify({ pid: process.pid, base: '/preview/rein-defasado/', url: 'http://127.0.0.1:47840/preview/rein-defasado/', rotas: [], refs: { web: fotoD.sha }, arvores: { web: repoD }, subiuEm: 'x', ttlMin: 1, log: 'l' }))
  let antesDeAbrirChamado = false
  const chamada = (url) => ({ navegadorMjs: join(lab, 'nao-existe.mjs'), pastaDaAtividade: pastaD, apelido: 'rein', passos: [{ acao: 'abrir', url }], hostsExtras: ['127.0.0.1:47840/preview/rein-defasado/'], config: null, antesDeAbrir: () => ((antesDeAbrirChamado = true), null) })
  const velha = await executarNaTela(chamada('http://127.0.0.1:47840/preview/rein-defasado/'))
  ok('preview velho: recusada, manda chamar subir_preview e não abre nada', velha.recusada === true && velha.texto.includes('subir_preview') && velha.texto.includes('web'), velha.texto)
  ok('a recusa vem antes do limite de provas (não gasta tentativa)', antesDeAbrirChamado === false)
  writeFileSync(join(pastaD, 'preview.json'), JSON.stringify({ pid: process.pid, base: '/preview/rein-defasado/', url: 'u', rotas: [], refs: { web: fotoNova.sha }, arvores: { web: repoD }, subiuEm: 'x', ttlMin: 1, log: 'l' }))
  const emDia = await executarNaTela(chamada('http://127.0.0.1:47840/preview/rein-defasado/'))
  ok('preview em dia: segue para o limite de provas (a recusa de defasado não aparece)', antesDeAbrirChamado === true && !String(emDia.texto).includes('ANTES da última mudança'), emDia.texto)
} finally {
  for (const f of filhosVivos) if (f.pid && vivo(f.pid)) try { process.kill(f.pid) } catch { /* já saiu */ }
  rmSync(lab, { recursive: true, force: true })
}

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo')
process.exit(falhas ? 1 : 0)
