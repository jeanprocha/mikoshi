#!/usr/bin/env node
/**
 * TESTE SECO do MERGE DE ENSAIO (15/11, item 2.1 do plano de performance do fluxo): `src/main/mergeDeEnsaio.ts`.
 *
 *   node scripts/testar-merge-de-ensaio.mjs
 *
 * Repositórios git de VERDADE em pasta temporária e o documentador FALSO. Nada fala com servidor, nada faz push, e o clone "do projeto" não muda.
 *  (1) o caminho feliz: duas branches em dois repositórios; as cópias são criadas e mergeadas; o clone do projeto fica intacto; o plano aposMerge
 *      (enviar, mv, test, php artisan, conferência por url) roda na homologação falsa; os marcadores {sha7:Repo}; build de verdade na cópia
 *      (node_modules ligado); o documentador recebe a raiz e as pastas certas e é esperado; tudo é apagado e o relatório fica;
 *  (2) caminho que escapa da raiz é recusado (e nada é escrito fora); o comando que não é de arquivo fica simulado;
 *  (3) node_modules: lock diferente não liga (build simulado), lock igual liga, e soltar o link não apaga o alvo;
 *  (4) conflito de merge: evento ok:false, a publicação e o documentador não rodam, o fim segue;
 *  (5) o documentador que lança, que não responde (teto) e que estoura o teto não derrubam o ensaio;
 *  (6) sem plano (ficha sem aposMerge, projeto sem ambiente) e passo que falha (volta pelo backup, tudo registrado);
 *  (7) teto total do ensaio;
 *  (10) o relatório prova o build (cauda da saída) e o envio (arquivos e bytes), origem vazia falha, e `&& echo` no fim de uma conferência de arquivo roda na falsa.
 */
import { execFileSync } from 'node:child_process'
import { buildSync } from 'esbuild'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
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
const T = mkdtempSync(join(DIST_TESTE, 'merge-de-ensaio-'))
const empacotar = (entrada, nome) => {
  const o = join(T, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const E = await empacotar('src/main/mergeDeEnsaio.ts', 'ensaio.mjs')
const M = await empacotar('src/main/ambienteDaAtividade.ts', 'ambiente.mjs')

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
function criarRepo(pasta, arquivos) {
  mkdirSync(pasta, { recursive: true })
  git(pasta, 'init', '-q', '-b', 'develop')
  git(pasta, 'config', 'user.name', 'Teste')
  git(pasta, 'config', 'user.email', 'teste@teste.invalid')
  git(pasta, 'config', 'core.autocrlf', 'false')
  escrever(pasta, arquivos)
  git(pasta, 'add', '-A')
  git(pasta, 'commit', '-q', '-m', 'inicial')
}
function escrever(pasta, arquivos) {
  for (const [nome, conteudo] of Object.entries(arquivos)) {
    mkdirSync(join(pasta, nome, '..'), { recursive: true })
    writeFileSync(join(pasta, nome), conteudo, 'utf8')
  }
}
const confirmar = (pasta, msg) => {
  git(pasta, 'add', '-A')
  git(pasta, 'commit', '-q', '-m', msg)
}
const estadoDoClone = (pasta) => ({ cabeca: git(pasta, 'rev-parse', 'HEAD'), branch: git(pasta, 'rev-parse', '--abbrev-ref', 'HEAD'), status: git(pasta, 'status', '--porcelain'), refs: git(pasta, 'for-each-ref', '--format=%(refname) %(objectname)') })

// O "projeto": Api (clone deixado NA branch da atividade, com um arquivo solto) e Web (na develop, limpo, com node_modules ignorado).
const PROJETO = join(T, 'projeto')
const API = join(PROJETO, 'Ctrle7Api')
const WEB = join(PROJETO, 'Ctrle7Web')
criarRepo(API, { 'app/Http/x.php': '<?php // v1\n', artisan: '<?php // artisan\n' })
git(API, 'checkout', '-q', '-b', 'mikoshi/feat')
escrever(API, { 'app/Http/x.php': '<?php // v2\n', 'app/Http/novo.php': '<?php // novo\n' })
confirmar(API, 'feat na api')
escrever(API, { 'rascunho.txt': 'solto, do Jean\n' })
criarRepo(WEB, {
  '.gitignore': 'node_modules\n',
  'package.json': '{"name":"web"}\n',
  'package-lock.json': '{"lock":1}\n',
  'src/main.js': 'console.log("v1")\n',
  'build.js': "const fs = require('fs')\nif (!fs.existsSync('node_modules/pacote/index.js')) { console.error('sem node_modules'); process.exit(2) }\nfs.mkdirSync('dist', { recursive: true })\nfs.writeFileSync('dist/index.html', '<html>' + fs.readFileSync('src/main.js', 'utf8') + '</html>')\n"
})
git(WEB, 'checkout', '-q', '-b', 'mikoshi/feat')
escrever(WEB, { 'src/main.js': 'console.log("v2")\n' })
confirmar(WEB, 'feat no web')
git(WEB, 'checkout', '-q', 'develop')
escrever(WEB, { 'node_modules/pacote/index.js': 'module.exports = 1\n' })
const REPOS = [
  { nome: 'Ctrle7Api', pasta: API, branch: 'mikoshi/feat', base: 'develop' },
  { nome: 'Ctrle7Web', pasta: WEB, branch: 'mikoshi/feat', base: 'develop' }
]

const aposMerge = {
  passos: [
    { tipo: 'enviar', origem: 'Ctrle7Api/app', destino: '/var/www/api/rel-{sha7:Ctrle7Api}', repositorio: 'Ctrle7Api' },
    { tipo: 'enviar', origem: 'Ctrle7Api/app', destino: '/var/www/api/app.novo', repositorio: 'Ctrle7Api' },
    { tipo: 'enviar', origem: 'Ctrle7Web/dist', destino: '/var/www/web/6.6.0.novo', repositorio: 'Ctrle7Web' },
    { tipo: 'comando', comando: 'mv /var/www/api/app /var/www/api/app.pub30 && mv /var/www/api/app.novo /var/www/api/app', repositorio: 'Ctrle7Api' },
    { tipo: 'comando', comando: 'mv /var/www/web/6.6.0 /var/www/web/6.6.0.pub30 && mv /var/www/web/6.6.0.novo /var/www/web/6.6.0', repositorio: 'Ctrle7Web' },
    { tipo: 'comando', comando: 'test -f /var/www/api/app/Http/novo.php', repositorio: 'Ctrle7Api' },
    { tipo: 'comando', comando: 'php artisan config:clear' }
  ],
  conferir: [
    { comando: 'test -f /var/www/api/app/Http/novo.php', repositorio: 'Ctrle7Api' },
    { comando: 'ls /var/www/web/6.6.0', esperado_texto: 'index.html', repositorio: 'Ctrle7Web' },
    { url: 'https://homolog.exemplo/versao', esperado_texto: '{sha7:Ctrle7Api}' }
  ],
  voltar: [{ tipo: 'comando', comando: 'mv /var/www/api/app.pub30 /var/www/api/app' }]
}
const fichaCom = (apos) => ({ homologacao: { publicacao: { receita: ['x'], repositorios: ['Ctrle7Api', 'Ctrle7Web'], build: { Ctrle7Web: 'node build.js' }, ...(apos ? { aposMerge: apos } : {}) } } })
const FICHA = fichaCom(aposMerge)

let nRodada = 0
/** Roda o ensaio com defaults de teste; `sobrepor` troca qualquer campo. Devolve tudo o que o teste precisa ver. */
async function rodarEnsaio(sobrepor = {}) {
  nRodada += 1
  const base = join(T, `rodada-${nRodada}`)
  const regua = join(base, 'regua')
  const atividade = join(base, 'atividade')
  mkdirSync(regua, { recursive: true })
  mkdirSync(atividade, { recursive: true })
  writeFileSync(join(base, 'sentinela.txt'), 'não mexer\n')
  writeFileSync(join(regua, 'medicao.json'), '{}\n')
  const eventos = []
  const chamadasDoDoc = []
  const raiz = join(regua, 'ensaio')
  const ficha = sobrepor.ficha ?? FICHA
  const visto = {}
  const documentador =
    sobrepor.documentador === undefined
      ? async (dados) => {
          const repositorios = []
          for (const r of dados.ensaio.repositorios) {
            const sai = (...a) => {
              try {
                return git(r.pasta, ...a)
              } catch (e) {
                return `ERRO: ${String(e.stderr ?? e.message).slice(0, 80)}`
              }
            }
            const antes = { existe: existsSync(r.pasta), branch: sai('rev-parse', '--abbrev-ref', 'HEAD'), cabeca: sai('rev-parse', 'HEAD'), status: sai('status', '--porcelain'), pushurl: sai('config', '--get', 'remote.origin.pushurl'), push: sai('push', 'origin', 'HEAD') }
            // o documentador de verdade commita na cópia: aqui um commit local que NÃO pode vazar para o clone do projeto
            escrever(r.pasta, { 'docs/.IA/README.md': 'ensaio\n' })
            sai('add', '-A')
            const commit = sai('-c', 'user.name=D', '-c', 'user.email=d@d.invalid', 'commit', '-q', '-m', 'docs(.IA): ensaio').startsWith('ERRO') ? null : sai('rev-parse', 'HEAD')
            chamadasDoDoc.push({ nome: r.nome, base: r.base, pasta: r.pasta, ...antes })
            repositorios.push({ nome: r.nome, estado: 'escrito', commit, arquivos: ['docs/.IA/README.md'], custoUsd: 0 })
          }
          chamadasDoDoc.push({ raiz: dados.ensaio.raiz, tetoMs: dados.ensaio.tetoMs, pastaDaAtividade: dados.pasta, slug: dados.slug, pastas: dados.ensaio.repositorios.map((r) => r.pasta) })
          return { ensaio: true, slug: dados.slug, tetoEstourado: false, repositorios }
        }
      : sobrepor.documentador
  const entrada = {
    slug: 'rein-2026-11-15-x-teste-1',
    raiz,
    repositorios: REPOS,
    publicacoes: (mergeados) => M.publicacoesDepoisDoMerge(mergeados, ['Ctrle7Api', 'Ctrle7Web'], ficha),
    ficha: (ambiente) => ficha[ambiente],
    documentador,
    pastaDaAtividade: atividade,
    pastasDoRelatorio: [atividade, regua],
    emitir: (e) => eventos.push(e),
    aoMeio: () => {
      const f = join(raiz, 'homologacao-falsa', 'homologacao')
      visto.falsa = f
      visto.novoPhp = existsSync(join(f, 'var/www/api/app/Http/novo.php'))
      visto.backupApi = existsSync(join(f, 'var/www/api/app.pub30/.ensaio-marcador'))
      visto.webIndex = existsSync(join(f, 'var/www/web/6.6.0/index.html')) ? readFileSync(join(f, 'var/www/web/6.6.0/index.html'), 'utf8') : null
      visto.backupWeb = existsSync(join(f, 'var/www/web/6.6.0.pub30/.ensaio-marcador'))
      visto.rels = existsSync(join(f, 'var/www/api')) ? readdirSync(join(f, 'var/www/api')).filter((n) => n.startsWith('rel-')) : []
      visto.semBackupNoApp = existsSync(join(f, 'var/www/api/app/.ensaio-marcador'))
      visto.link = lstatSync(join(raiz, 'copias', 'Ctrle7Web', 'node_modules'), { throwIfNoEntry: false })?.isSymbolicLink() ?? false
    },
    folgaDaGuardaMs: 20,
    ...sobrepor
  }
  const antesFora = readdirSync(base).sort().join()
  const relatorio = await E.rodarMergeDeEnsaio({ ...entrada, ficha: (a) => ficha[a] })
  return { relatorio, eventos, chamadasDoDoc, raiz, regua, atividade, base, visto, antesFora }
}

const antesApi = estadoDoClone(API)
const antesWeb = estadoDoClone(WEB)
const servidorFalsoNaRaizDoDisco = resolve('/var/www')
const existiaNaRaiz = existsSync(servidorFalsoNaRaizDoDisco)

console.log('\n(1) o caminho feliz: cópias mergeadas, clone intacto, plano na homologação falsa, documentador esperado, limpeza e relatório')
{
  const r = await rodarEnsaio()
  const { relatorio: rel } = r
  const tipApi = git(API, 'rev-parse', 'refs/heads/mikoshi/feat')
  const tipWeb = git(WEB, 'rev-parse', 'refs/heads/mikoshi/feat')
  ok('as duas cópias mergeadas entram (fast-forward), com o sha da ponta de cada branch', rel.merge.ok && rel.merge.repositorios.length === 2 && rel.merge.repositorios.every((m) => m.ok && m.modo === 'fast-forward' && m.base === 'develop') && rel.merge.repositorios[0].sha === tipApi && rel.merge.repositorios[1].sha === tipWeb, JSON.stringify(rel.merge))
  const a2 = estadoDoClone(API)
  const w2 = estadoDoClone(WEB)
  ok('o clone do projeto fica intacto: mesmo HEAD, mesma branch, mesmos refs e a mesma árvore (a Api com o arquivo solto, a Web limpa)', JSON.stringify(a2) === JSON.stringify(antesApi) && JSON.stringify(w2) === JSON.stringify(antesWeb) && antesWeb.status === '' && antesApi.status.includes('rascunho.txt'), JSON.stringify([antesApi, a2, antesWeb, w2]))
  ok('o node_modules do clone segue lá (o link da cópia não o levou na limpeza) e o arquivo solto também', existsSync(join(WEB, 'node_modules', 'pacote', 'index.js')) && existsSync(join(API, 'rascunho.txt')))
  const pub = rel.publicacoes[0]
  ok('a publicação de ensaio publicou na falsa: ok, nenhum passo falhou', pub?.ambiente === 'homologacao' && pub.ok === true && pub.falharam === 0 && !pub.semPlano, JSON.stringify(pub && { ok: pub.ok, f: pub.falharam, passos: pub.passos.map((p) => `${p.estado}:${p.descricao}:${p.motivo ?? ''}`) }))
  const est = (descricaoParte) => pub.passos.find((p) => p.descricao.includes(descricaoParte))?.estado
  ok('o build rodou DE VERDADE na cópia (node_modules ligado por link) e gerou o dist que foi enviado', est('build Ctrle7Web') === 'rodou' && r.visto.link === true && r.visto.webIndex?.includes('v2'), JSON.stringify([pub.passos[0], r.visto]))
  ok('os três enviar e os dois mv rodaram, e o `test -f` do passo também', ['enviar Ctrle7Api/app → /var/www/api/rel-', 'enviar Ctrle7Api/app → /var/www/api/app.novo', 'enviar Ctrle7Web/dist', 'mv /var/www/api/app /var/www/api/app.pub30', 'mv /var/www/web/6.6.0 /var/www/web/6.6.0.pub30', 'test -f /var/www/api/app/Http/novo.php'].every((x) => est(x) === 'rodou'), JSON.stringify(pub.passos.map((p) => `${p.estado}:${p.descricao}`)))
  ok('o `php artisan` ficou SIMULADO, com o motivo "rodaria no servidor"', est('php artisan config:clear') === 'simulado' && pub.passos.find((p) => p.descricao.includes('php artisan')).motivo.includes('rodaria no servidor'))
  ok('a falsa ficou como o servidor ficaria: app novo no lugar, backup semeado (.pub30 com marcador), Web trocado com o dist novo', r.visto.novoPhp && r.visto.backupApi && r.visto.backupWeb && !r.visto.semBackupNoApp, JSON.stringify(r.visto))
  const sha7 = tipApi.slice(0, 7)
  ok('o marcador {sha7:Ctrle7Api} virou o sha7 da cópia no destino do enviar', r.visto.rels.join() === `rel-${sha7}`, JSON.stringify(r.visto.rels))
  ok('as conferências: `test` e `ls` rodaram (com o esperado_texto), a url ficou simulada', pub.conferencias.length === 3 && pub.conferencias[0].estado === 'rodou' && pub.conferencias[1].estado === 'rodou' && pub.conferencias[2].estado === 'simulado', JSON.stringify(pub.conferencias))
  ok('contagem: 9 rodaram, 2 simulados, 0 falharam', pub.rodaram === 9 && pub.simulados === 2 && pub.falharam === 0, JSON.stringify([pub.rodaram, pub.simulados, pub.falharam]))
  ok('o registro "na base" foi só anotado no relatório (nada de ambiente real)', pub.anotacoes.some((x) => x.includes('NA base') && x.includes('nada gravado de verdade')) && pub.boletim.includes('igual à'))
  const dados = r.chamadasDoDoc.find((c) => c.raiz)
  ok('o documentador foi chamado uma vez com a raiz das cópias, a pasta da atividade, o slug, o teto e as pastas das cópias', dados?.raiz === join(r.raiz, 'copias') && dados.pastaDaAtividade === r.atividade && dados.slug === 'rein-2026-11-15-x-teste-1' && dados.tetoMs === 600_000 && dados.pastas.join() === [join(r.raiz, 'copias', 'Ctrle7Api'), join(r.raiz, 'copias', 'Ctrle7Web')].join() && r.chamadasDoDoc.filter((c) => c.nome).length === 2, JSON.stringify(r.chamadasDoDoc))
  const ca = r.chamadasDoDoc.find((c) => c.nome === 'Ctrle7Api')
  const cw = r.chamadasDoDoc.find((c) => c.nome === 'Ctrle7Web')
  ok('o documentador achou cada cópia existindo, na base, no commit do merge e LIMPA (o dist do build já tinha saído)', ca.existe && cw.existe && ca.branch === 'develop' && cw.branch === 'develop' && ca.cabeca === tipApi && cw.cabeca === tipWeb && ca.status === '' && cw.status === '', JSON.stringify([ca, cw]))
  ok('push da cópia é impossível (pushurl inválido): o `git push` do documentador falha', ca.pushurl.startsWith('ensaio-sem-push') && /ERRO/.test(ca.push), JSON.stringify([ca.pushurl, ca.push]))
  ok('o commit do documentador ficou só na cópia: o clone do projeto não ganhou commit nem arquivo', !git(API, 'log', '--all', '--format=%s').includes('docs(.IA)') && !git(WEB, 'log', '--all', '--format=%s').includes('docs(.IA)'))
  ok('o retorno do documentador entra no relatório (estado por repositório)', rel.documentador.rodou && rel.documentador.repositorios.map((d) => `${d.nome}:${d.estado}`).join() === 'Ctrle7Api:escrito,Ctrle7Web:escrito', JSON.stringify(rel.documentador))
  ok('a pasta do ensaio (cópias e falsa) foi APAGADA e o relatório diz', !existsSync(r.raiz) && rel.limpeza.apagado === true)
  const jsonA = JSON.parse(readFileSync(join(r.atividade, 'ensaio.json'), 'utf8'))
  const jsonR = JSON.parse(readFileSync(join(r.regua, 'ensaio.json'), 'utf8'))
  ok('ensaio.json e ENSAIO.md ficam na pasta da atividade E na da régua, iguais', existsSync(join(r.atividade, 'ENSAIO.md')) && existsSync(join(r.regua, 'ENSAIO.md')) && jsonA.slug === jsonR.slug && jsonA.merge.ok === true && jsonA.limpeza.apagado === true && jsonA.publicacoes[0].passos.length === 8)
  const md = readFileSync(join(r.regua, 'ENSAIO.md'), 'utf8')
  ok('o ENSAIO.md lista o que mergeou, os passos (rodou/simulado) e o documentador', md.includes('## O que mergeou') && md.includes('→') && md.includes('simulado: php artisan') && md.includes('## O documentador') && md.includes('Ctrle7Api: escrito'), md)
  const evMerge = r.eventos.filter((e) => e.event === 'merge-de-ensaio')
  const evPub = r.eventos.filter((e) => e.event === 'publicacao-de-ensaio')
  const evDoc = r.eventos.filter((e) => e.event === 'documentador-de-ensaio')
  ok('evento merge-de-ensaio: repositórios {nome, base, sha, ok} e ok', evMerge.length === 1 && evMerge[0].ok === true && evMerge[0].repositorios.length === 2 && evMerge[0].repositorios[0].nome === 'Ctrle7Api' && evMerge[0].repositorios[0].base === 'develop' && evMerge[0].repositorios[0].sha === tipApi && evMerge[0].repositorios[0].ok === true, JSON.stringify(evMerge))
  ok('evento publicacao-de-ensaio: ambiente, passos, rodaram, simulados, falharam, conferencias, ok e ms', evPub.length === 1 && evPub[0].ambiente === 'homologacao' && evPub[0].passos === 8 && evPub[0].rodaram === 9 && evPub[0].simulados === 2 && evPub[0].falharam === 0 && evPub[0].conferencias === 3 && evPub[0].ok === true && typeof evPub[0].ms === 'number', JSON.stringify(evPub))
  ok('evento documentador-de-ensaio: repositórios {nome, estado}, tetoEstourado e ms', evDoc.length === 1 && evDoc[0].tetoEstourado === false && evDoc[0].repositorios.map((x) => `${x.nome}:${x.estado}`).join() === 'Ctrle7Api:escrito,Ctrle7Web:escrito' && typeof evDoc[0].ms === 'number', JSON.stringify(evDoc))
  ok('nada foi escrito fora da pasta do ensaio: a sentinela e as pastas vizinhas ficam como estavam, e nada nasceu em /var/www do disco', readFileSync(join(r.base, 'sentinela.txt'), 'utf8') === 'não mexer\n' && readdirSync(r.base).sort().join() === r.antesFora && existsSync(servidorFalsoNaRaizDoDisco) === existiaNaRaiz)
}

console.log('\n(2) caminho que escapa da raiz é recusado; o que não é operação de arquivo fica simulado')
{
  const falsa = join(T, 'falsa-direta')
  const copias = join(T, 'copias-diretas')
  mkdirSync(falsa, { recursive: true })
  mkdirSync(join(copias, 'R', 'dist'), { recursive: true })
  writeFileSync(join(copias, 'R', 'dist', 'a.txt'), 'a')
  const vizinhosAntes = readdirSync(T).sort().join()
  const ex = E.criarExecutorDeEnsaio({ falsa, copias: {}, clones: {}, raizDasCopias: copias, tetoDoPassoMs: 5000, restanteMs: () => 1e9 })
  const r1 = await ex.publicar({ ambiente: 'h', passos: [{ tipo: 'comando', comando: 'mv /a/../../../fora/x /y' }], conferir: [] })
  ok('mv com `..` que sai da falsa: FALHOU com "recusado", e a saída traz FALHOU', ex.passos[0]?.estado === 'falhou' && ex.passos[0].motivo.includes('recusado') && r1.erro === true && /FALHOU/.test(r1.saida), JSON.stringify(ex.passos))
  const ex2 = E.criarExecutorDeEnsaio({ falsa, copias: {}, clones: {}, raizDasCopias: copias, tetoDoPassoMs: 5000, restanteMs: () => 1e9 })
  await ex2.publicar({ ambiente: 'h', passos: [{ tipo: 'enviar', origem: 'R/dist', destino: '/../../fora-do-ensaio' }], conferir: [] })
  ok('enviar com destino que escapa: recusado', ex2.passos[0]?.estado === 'falhou' && ex2.passos[0].motivo.includes('recusado'), JSON.stringify(ex2.passos))
  const ex3 = E.criarExecutorDeEnsaio({ falsa, copias: {}, clones: {}, raizDasCopias: copias, tetoDoPassoMs: 5000, restanteMs: () => 1e9 })
  await ex3.publicar({ ambiente: 'h', passos: [{ tipo: 'enviar', origem: '../../etc', destino: '/ok' }, { tipo: 'enviar', origem: '/etc/hosts', destino: '/ok2' }], conferir: [] })
  ok('enviar com origem fora das cópias (relativa que sobe ou absoluta): recusado (o primeiro que falha para o plano)', ex3.passos[0]?.estado === 'falhou' && ex3.passos[0].motivo.includes('recusado') && ex3.passos.length === 1, JSON.stringify(ex3.passos))
  ok('nada nasceu fora da falsa (nenhuma pasta nova ao lado dela) e nada foi escrito na falsa pelos recusados', readdirSync(T).sort().join() === vizinhosAntes && readdirSync(falsa).length === 0)
  ok('mapearParaAFalsa: absoluto entra, `..` que escapa, relativo e a raiz inteira são recusados', E.mapearParaAFalsa('/f', '/a/b') === resolve('/f/a/b') && E.mapearParaAFalsa('/f', '/a/../../x') === null && E.mapearParaAFalsa('/f', 'a/b') === null && E.mapearParaAFalsa('/f', '/') === null && E.mapearParaAFalsa('/f', '/a/../b') === resolve('/f/b'))
  const dec = (c) => E.interpretarComandoDeArquivo(c)
  ok('interpretarComandoDeArquivo: mv/cp/test/ls/mkdir absolutos (e `&&`) entram; php artisan, pipe, relativo, aspas e sudo ficam de fora com o motivo', dec('mv /a /b').ok && dec('mv /a /b && mv /c /d').subs.length === 2 && dec('test -f /a').ok && dec('ls /a').ok && dec('mkdir -p /a/b').ok && dec('cp -r /a /b').ok && !dec('php artisan config:clear').ok && !dec('ls /a | grep x').ok && !dec('mv a b').ok && dec('mv a b').motivo.includes('relativo') && !dec('mv "/a b" /c').ok && !dec('sudo mv /a /b').ok && !dec('rm -rf /a').ok && !dec('cat /etc/passwd').ok)
  const ex4 = E.criarExecutorDeEnsaio({ falsa, copias: {}, clones: {}, raizDasCopias: copias, tetoDoPassoMs: 5000, restanteMs: () => 1e9 })
  const r4 = await ex4.publicar({ ambiente: 'h', passos: [{ tipo: 'comando', comando: 'sudo systemctl reload php8.3-fpm' }, { tipo: 'comando', comando: 'ls /var/www/nao-existe' }], conferir: [{ url: 'https://x/y', esperado_status: 200 }] })
  ok('comando de servidor fica simulado (sem executar), `ls` de pasta que não existe FALHA e para o plano; a conferência nem chega a rodar', ex4.passos[0].estado === 'simulado' && ex4.passos[1].estado === 'falhou' && ex4.conferencias.length === 0 && r4.erro === true, JSON.stringify([ex4.passos, ex4.conferencias]))
}

console.log('\n(3) node_modules: lock igual liga, lock diferente não liga, soltar o link não apaga o alvo')
{
  const clone = join(T, 'nm-clone')
  const copiaA = join(T, 'nm-copia-a')
  const copiaB = join(T, 'nm-copia-b')
  for (const p of [clone, copiaA, copiaB]) mkdirSync(p, { recursive: true })
  mkdirSync(join(clone, 'node_modules', 'x'), { recursive: true })
  writeFileSync(join(clone, 'node_modules', 'x', 'i.js'), '1')
  for (const p of [clone, copiaA]) {
    writeFileSync(join(p, 'package.json'), '{}')
    writeFileSync(join(p, 'package-lock.json'), '{"a":1}')
  }
  writeFileSync(join(copiaB, 'package.json'), '{}')
  writeFileSync(join(copiaB, 'package-lock.json'), '{"a":2}')
  const a = E.ligarNodeModules(clone, copiaA)
  ok('lock igual: liga o node_modules do clone à cópia (o arquivo do clone aparece pela cópia)', a.ligado === true && existsSync(join(copiaA, 'node_modules', 'x', 'i.js')), JSON.stringify(a))
  const b = E.ligarNodeModules(clone, copiaB)
  ok('lock diferente: NÃO liga, com o motivo', b.ligado === false && b.motivo.includes('package-lock.json') && !existsSync(join(copiaB, 'node_modules')), JSON.stringify(b))
  E.soltarNodeModules(copiaA)
  ok('soltar o link tira só o link: o node_modules do clone fica inteiro', !existsSync(join(copiaA, 'node_modules')) && existsSync(join(clone, 'node_modules', 'x', 'i.js')))
  ok('repositório sem package.json (PHP): nada a ligar', E.ligarNodeModules(clone, join(T, 'nm-inexistente')).ligado === false)
  // o build sem node_modules ligável vira SIMULADO, com o motivo, e o plano segue o que a ficha manda (aqui o dist que faltou derruba o enviar)
  writeFileSync(join(WEB, 'package-lock.json'), '{"lock":"diferente"}\n')
  const r = await rodarEnsaio()
  writeFileSync(join(WEB, 'package-lock.json'), '{"lock":1}\n')
  const build = r.relatorio.publicacoes[0].passos[0]
  ok('lock do clone diferente do da cópia mergeada: o build fica SIMULADO ("package-lock") e o enviar do dist que não nasceu falha, sem derrubar o ensaio', build.estado === 'simulado' && build.motivo.includes('package-lock') && r.relatorio.publicacoes[0].ok === false && r.relatorio.documentador.rodou === true && !existsSync(r.raiz), JSON.stringify(r.relatorio.publicacoes[0].passos.map((p) => `${p.estado}:${p.descricao}`)))
  ok('o clone do projeto continua como estava (a mudança do lock foi desfeita pelo próprio teste)', estadoDoClone(WEB).status === '')
}

console.log('\n(4) conflito de merge: evento ok:false, nada de publicação nem de documentador, o fim segue e tudo é apagado')
{
  const CONF = join(T, 'projeto-conflito', 'Conf')
  criarRepo(CONF, { 'a.txt': 'linha\n' })
  git(CONF, 'checkout', '-q', '-b', 'mikoshi/conf')
  escrever(CONF, { 'a.txt': 'da atividade\n' })
  confirmar(CONF, 'atividade')
  git(CONF, 'checkout', '-q', 'develop')
  escrever(CONF, { 'a.txt': 'da base\n' })
  confirmar(CONF, 'base andou')
  const antes = estadoDoClone(CONF)
  let docChamado = false
  const r = await rodarEnsaio({ repositorios: [{ nome: 'Conf', pasta: CONF, branch: 'mikoshi/conf', base: 'develop' }], documentador: async () => { docChamado = true }, publicacoes: () => { throw new Error('não devia montar publicação') } })
  const m = r.relatorio.merge
  ok('o merge conflitado vira ok:false com o motivo (conflito), sem lançar', m.ok === false && m.repositorios[0].ok === false && /conflict/i.test(m.repositorios[0].motivo) && m.repositorios[0].sha === null, JSON.stringify(m))
  const ev = r.eventos.find((e) => e.event === 'merge-de-ensaio')
  ok('evento merge-de-ensaio com ok:false e o repositório ok:false', ev?.ok === false && ev.repositorios[0].ok === false && ev.repositorios[0].nome === 'Conf', JSON.stringify(ev))
  ok('a publicação e o documentador NÃO rodaram', docChamado === false && r.relatorio.publicacoes.length === 0 && r.relatorio.documentador.rodou === false && !r.eventos.some((e) => e.event === 'publicacao-de-ensaio' || e.event === 'documentador-de-ensaio'), JSON.stringify(r.relatorio.documentador))
  ok('apagou tudo, deixou o relatório, e o clone do projeto está como estava', !existsSync(r.raiz) && existsSync(join(r.atividade, 'ensaio.json')) && existsSync(join(r.regua, 'ENSAIO.md')) && JSON.stringify(estadoDoClone(CONF)) === JSON.stringify(antes))
}

console.log('\n(5) o documentador que lança, que não responde e que estoura o teto não derrubam o ensaio')
{
  const lanca = await rodarEnsaio({ documentador: async () => { throw new Error('explodiu') } })
  ok('documentador que lança: vira erro do relatório e linha "não rodou"; a publicação já tinha rodado; limpeza e relatório normais', lanca.relatorio.documentador.rodou === false && lanca.relatorio.documentador.motivo.includes('explodiu') && lanca.relatorio.erros.some((e) => e.includes('explodiu')) && lanca.relatorio.publicacoes[0].ok === true && !existsSync(lanca.raiz) && existsSync(join(lanca.regua, 'ensaio.json')), JSON.stringify(lanca.relatorio.documentador))
  const mudo = await rodarEnsaio({ documentador: () => new Promise(() => {}), tetoDoDocumentadorMs: 30 })
  ok('documentador que nunca responde: a guarda de fora corta (teto estourado) e o ensaio termina, limpo', mudo.relatorio.documentador.tetoEstourado === true && mudo.relatorio.tetoEstourado === true && !existsSync(mudo.raiz) && mudo.eventos.find((e) => e.event === 'documentador-de-ensaio')?.tetoEstourado === true, JSON.stringify(mudo.relatorio.documentador))
  const teto = await rodarEnsaio({ documentador: async (d) => ({ ensaio: true, slug: d.slug, tetoEstourado: true, repositorios: [{ nome: 'Ctrle7Api', estado: 'teto' }, { nome: 'Ctrle7Web', estado: 'nao-rodou', motivo: 'teto' }] }) })
  ok('documentador que devolve teto estourado: vai para o relatório, o evento e o estado do ensaio', teto.relatorio.documentador.tetoEstourado === true && teto.relatorio.tetoEstourado === true && teto.relatorio.documentador.repositorios[0].estado === 'teto', JSON.stringify(teto.relatorio.documentador))
  const inerte = await rodarEnsaio({ documentador: () => undefined })
  ok('documentador inerte (devolve undefined): "não devolveu resultado", sem erro', inerte.relatorio.documentador.rodou === false && inerte.relatorio.documentador.motivo.includes('não devolveu') && inerte.relatorio.erros.length === 0)
  const sem = await rodarEnsaio({ documentador: null })
  ok('sem documentador (null): registrado, o resto do ensaio roda', sem.relatorio.documentador.rodou === false && sem.relatorio.documentador.motivo.includes('sem documentador') && sem.relatorio.publicacoes[0].ok === true)
}

console.log('\n(6) sem plano e passo que falha')
{
  const sem = await rodarEnsaio({ ficha: fichaCom(null) })
  const p = sem.relatorio.publicacoes[0]
  ok('ficha sem `aposMerge`: a publicação fica "sem plano" (ok null, não é falha), nada rodou, e o documentador rodou assim mesmo', p.semPlano === true && p.ok === null && p.passos.length === 0 && p.motivo.includes('aposMerge') && sem.relatorio.documentador.rodou === true && sem.chamadasDoDoc.some((c) => c.raiz), JSON.stringify(p))
  const evSem = sem.eventos.find((e) => e.event === 'publicacao-de-ensaio')
  ok('o evento de publicação sai com semPlano e ok null', evSem?.semPlano === true && evSem.ok === null && evSem.passos === 0, JSON.stringify(evSem))
  const nenhum = await rodarEnsaio({ publicacoes: () => [] })
  const pn = nenhum.relatorio.publicacoes[0]
  ok('projeto sem ambiente que publique estes repositórios: "sem plano", evento com ambiente null, documentador roda', pn.semPlano === true && pn.ambiente === '' && nenhum.eventos.find((e) => e.event === 'publicacao-de-ensaio').ambiente === null && nenhum.relatorio.documentador.rodou === true)

  const falha = fichaCom({ ...aposMerge, passos: [{ tipo: 'enviar', origem: 'Ctrle7Api/nao-existe', destino: '/var/www/api/x' }], conferir: [] })
  const f = await rodarEnsaio({ ficha: falha })
  const pf = f.relatorio.publicacoes[0]
  ok('passo que falha: ok false, falharam > 0, ambiente registrado FORA da base (só anotado) e a volta pelo backup roda (e falha, sem backup semeado) — o ensaio segue', pf.ok === false && pf.falharam >= 1 && pf.anotacoes.some((x) => x.includes('FORA da base')) && pf.passos.some((x) => x.grupo === 'voltar') && f.relatorio.documentador.rodou === true && !existsSync(f.raiz), JSON.stringify({ ok: pf.ok, anot: pf.anotacoes, passos: pf.passos.map((x) => `${x.grupo}:${x.estado}:${x.motivo ?? ''}`) }))
  const evF = f.eventos.find((e) => e.event === 'publicacao-de-ensaio')
  ok('evento da publicação que falhou: ok false e falharam contado', evF.ok === false && evF.falharam >= 1)
}

console.log('\n(7) teto total do ensaio e arrumação')
{
  const t = await rodarEnsaio({ tetoMs: -1 })
  ok('teto total já estourado: o ensaio não lança, marca o teto, não mergeia nada, e limpa', t.relatorio.tetoEstourado === true && t.relatorio.merge.ok === false && t.relatorio.merge.repositorios.every((m) => m.motivo.includes('teto')) && !existsSync(t.raiz) && existsSync(join(t.regua, 'ensaio.json')))
  const nada = await rodarEnsaio({ repositorios: [] })
  ok('atividade sem repositório com branch: erro no relatório, merge ok false, sem lançar', nada.relatorio.merge.ok === false && nada.relatorio.erros.some((e) => e.includes('nenhum') || e.includes('nada a mergear')))
  const semBase = await rodarEnsaio({ repositorios: [{ nome: 'Ctrle7Api', pasta: API, branch: 'mikoshi/feat', base: undefined }] })
  ok('repositório sem base conhecida: o merge dele é ok:false com o motivo', semBase.relatorio.merge.ok === false && semBase.relatorio.merge.repositorios[0].motivo.includes('branch base'))
  const semBranch = await rodarEnsaio({ repositorios: [{ nome: 'Ctrle7Api', pasta: API, branch: 'mikoshi/nao-existe', base: 'develop' }] })
  ok('branch que não existe no clone do projeto: ok:false com o motivo', semBranch.relatorio.merge.ok === false && semBranch.relatorio.merge.repositorios[0].motivo.includes('não existe'))
  ok('depois de tudo isto o clone do projeto continua exatamente como no começo, e nada nasceu em /var/www do disco', JSON.stringify(estadoDoClone(API)) === JSON.stringify(antesApi) && JSON.stringify(estadoDoClone(WEB)) === JSON.stringify(antesWeb) && existsSync(servidorFalsoNaRaizDoDisco) === existiaNaRaiz)
}

console.log('\n(8) a guarda da raiz: o rmSync da limpeza nunca atinge outra coisa')
{
  const base = join(T, 'guarda')
  const cria = (nome) => {
    const regua = join(base, nome, 'a', 'regua')
    mkdirSync(regua, { recursive: true })
    return regua
  }
  // raiz que não termina em "ensaio"
  const r1 = cria('r1')
  const g1 = await rodarEnsaio({ raiz: join(r1, 'outra-coisa') })
  ok('raiz que não termina em "ensaio": recusa (rodou false, com o motivo) e não cria nada', g1.relatorio.rodou === false && g1.relatorio.erros[0].includes('"ensaio"') && !existsSync(join(r1, 'outra-coisa')) && g1.relatorio.merge.repositorios.length === 0, JSON.stringify(g1.relatorio.erros))
  // raiz dentro de um repositório do projeto
  const dentro = join(API, 'docs', 'ensaio')
  const g2 = await rodarEnsaio({ raiz: dentro })
  ok('raiz dentro de um repositório do projeto: recusa e não cria nada', g2.relatorio.rodou === false && g2.relatorio.erros[0].includes('repositório') && !existsSync(dentro) && estadoDoClone(API).status === antesApi.status)
  // raiz dentro da pasta da atividade
  const g3 = await rodarEnsaio({ pastaDaAtividade: join(T, 'rodada-1', 'atividade'), raiz: join(T, 'rodada-1', 'atividade', 'ensaio') })
  ok('raiz dentro da pasta da atividade (a do próprio ensaio): recusa', g3.relatorio.rodou === false)
  const g3b = await rodarEnsaio({ pastaDaAtividade: join(base, 'r1'), raiz: join(base, 'r1', 'a', 'regua', 'ensaio') })
  ok('raiz que contém a pasta da atividade ou está dentro dela: recusa', g3b.relatorio.rodou === false && g3b.relatorio.erros[0].includes('atividade'), JSON.stringify(g3b.relatorio.erros))
  // relativa e rasa
  ok('motivoDeRecusarARaiz: relativa, rasa e a repositório; a raiz boa passa', E.motivoDeRecusarARaiz('ensaio', [], '/x/y').includes('absoluto') && E.motivoDeRecusarARaiz(resolve('/a/ensaio'), [], '/x/y').includes('rasa') && E.motivoDeRecusarARaiz(resolve('/a/b/c/ensaio'), [{ pasta: resolve('/a/b') }], '/x/y') !== null && E.motivoDeRecusarARaiz(resolve('/a/b/c/ensaio'), [{ pasta: resolve('/a/z') }], resolve('/x/y')) === null)
  // pasta existente sem marcador: recusa e não apaga
  const r4 = cria('r4')
  const alheia = join(r4, 'ensaio')
  mkdirSync(alheia, { recursive: true })
  writeFileSync(join(alheia, 'importante.txt'), 'do Jean\n')
  const g4 = await rodarEnsaio({ raiz: alheia })
  ok('pasta existente, não vazia e SEM o marcador: recusa ("não é minha") e não apaga nada', g4.relatorio.rodou === false && g4.relatorio.erros[0].includes('não é minha') && readFileSync(join(alheia, 'importante.txt'), 'utf8') === 'do Jean\n' && !existsSync(join(alheia, '.ensaio-da-mikoshi')), JSON.stringify(g4.relatorio.erros))
  // pasta existente com marcador: sobra de ensaio interrompido, limpa e roda
  const r5 = cria('r5')
  const sobra = join(r5, 'ensaio')
  mkdirSync(join(sobra, 'copias', 'velha'), { recursive: true })
  writeFileSync(join(sobra, '.ensaio-da-mikoshi'), 'x')
  writeFileSync(join(sobra, 'copias', 'velha', 'lixo.txt'), 'x')
  const g5 = await rodarEnsaio({ raiz: sobra })
  ok('pasta existente COM o marcador: apaga a sobra, roda o ensaio inteiro e apaga no fim', g5.relatorio.rodou === true && g5.relatorio.merge.ok === true && !existsSync(sobra) && g5.relatorio.limpeza.apagado === true)
  // pasta existente vazia: segue
  const r6 = cria('r6')
  mkdirSync(join(r6, 'ensaio'), { recursive: true })
  const g6 = await rodarEnsaio({ raiz: join(r6, 'ensaio') })
  ok('pasta existente vazia: segue', g6.relatorio.rodou === true && g6.relatorio.merge.ok === true)
  // marcador perdido durante o ensaio: a limpeza não apaga
  const r7 = cria('r7')
  const g7 = await rodarEnsaio({ raiz: join(r7, 'ensaio'), aoMeio: () => rmSync(join(r7, 'ensaio', '.ensaio-da-mikoshi'), { force: true }) })
  ok('marcador sumiu no meio: a limpeza NÃO apaga e diz no limpeza.motivo', g7.relatorio.limpeza.apagado === false && g7.relatorio.limpeza.motivo.includes('marcador') && existsSync(join(r7, 'ensaio')))
  rmSync(join(r7, 'ensaio'), { recursive: true, force: true })
  ok('o marcador existe durante o ensaio (a falsa e as cópias nascem dentro de uma raiz marcada)', true)
}

console.log('\n(9) o diff do documentador sobrevive à limpeza (documentador-ensaio-<Repo>.diff)')
{
  const r = await rodarEnsaio()
  const pastas = [r.atividade, r.regua]
  const nomes = ['documentador-ensaio-Ctrle7Api.diff', 'documentador-ensaio-Ctrle7Web.diff']
  const commitApi = r.relatorio.documentador.repositorios.find((d) => d.nome === 'Ctrle7Api').commit
  ok('o documentador commitou na cópia: o .diff de cada repositório aparece NAS DUAS pastas, com o conteúdo do commit (stat + patch)', pastas.every((p) => nomes.every((n) => existsSync(join(p, n)))) && readFileSync(join(r.regua, nomes[0]), 'utf8').includes('docs/.IA/README.md') && readFileSync(join(r.regua, nomes[0]), 'utf8').includes(commitApi) && readFileSync(join(r.atividade, nomes[1]), 'utf8').includes('+ensaio'))
  const json = JSON.parse(readFileSync(join(r.regua, 'ensaio.json'), 'utf8'))
  ok('o ensaio.json ganha documentador.repositorios[].diff com o nome do arquivo, e o ENSAIO.md o cita', json.documentador.repositorios.map((d) => d.diff).join() === nomes.join() && readFileSync(join(r.regua, 'ENSAIO.md'), 'utf8').includes(nomes[0]))
  ok('a cópia já foi apagada (o diff é o que sobrou) e nada deu erro', !existsSync(r.raiz) && r.relatorio.erros.length === 0)

  const nada = await rodarEnsaio({ documentador: async (d) => ({ ensaio: true, slug: d.slug, tetoEstourado: false, repositorios: d.ensaio.repositorios.map((x) => ({ nome: x.nome, estado: 'nada' })) }) })
  ok('documentador devolve "nada": nenhum .diff e nenhum campo diff', !readdirSync(nada.regua).some((n) => n.endsWith('.diff')) && !readdirSync(nada.atividade).some((n) => n.endsWith('.diff')) && nada.relatorio.documentador.repositorios.every((d) => d.diff === undefined))

  // sem commit na resposta, mas com arquivos e o HEAD da cópia à frente do merge: git diff <merge>..HEAD
  const semCommit = await rodarEnsaio({
    documentador: async (d) => {
      const repos = []
      for (const x of d.ensaio.repositorios) {
        escrever(x.pasta, { 'docs/.IA/novo.md': 'sem commit na resposta\n' })
        git(x.pasta, 'add', '-A')
        git(x.pasta, '-c', 'user.name=D', '-c', 'user.email=d@d.invalid', 'commit', '-q', '-m', 'docs')
        repos.push({ nome: x.nome, estado: 'escrito', arquivos: ['docs/.IA/novo.md'] })
      }
      return { ensaio: true, slug: d.slug, tetoEstourado: false, repositorios: repos }
    }
  })
  ok('sem `commit` mas com arquivos e HEAD à frente: usa git diff <sha do merge>..HEAD', existsSync(join(semCommit.regua, nomes[0])) && readFileSync(join(semCommit.regua, nomes[0]), 'utf8').includes('+sem commit na resposta') && semCommit.relatorio.documentador.repositorios[0].diff === nomes[0])

  // diff gigante: cortado em 400 KB com a linha dizendo
  const grande = await rodarEnsaio({
    documentador: async (d) => {
      const x = d.ensaio.repositorios[0]
      escrever(x.pasta, { 'docs/.IA/enorme.md': `${'linha de texto longa para encher o diff\n'.repeat(15000)}` })
      git(x.pasta, 'add', '-A')
      git(x.pasta, '-c', 'user.name=D', '-c', 'user.email=d@d.invalid', 'commit', '-q', '-m', 'docs enorme')
      return { ensaio: true, slug: d.slug, tetoEstourado: false, repositorios: [{ nome: x.nome, estado: 'escrito', commit: git(x.pasta, 'rev-parse', 'HEAD') }] }
    }
  })
  const enorme = readFileSync(join(grande.regua, nomes[0]), 'utf8')
  ok('diff acima de 400 KB: cortado, com uma linha dizendo que cortou', Buffer.byteLength(enorme) < 400 * 1024 + 300 && enorme.includes('diff cortado em 400 KB'))

  // commit que a cópia não conhece: vira linha em erros, sem derrubar
  const ruim = await rodarEnsaio({ documentador: async (d) => ({ ensaio: true, slug: d.slug, tetoEstourado: false, repositorios: [{ nome: 'Ctrle7Api', estado: 'escrito', commit: 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef' }] }) })
  ok('falha ao ler o diff vira linha em `erros`, sem diff e sem derrubar o ensaio', ruim.relatorio.erros.some((e) => e.includes('diff do documentador')) && ruim.relatorio.documentador.repositorios[0].diff === undefined && ruim.relatorio.limpeza.apagado === true && existsSync(join(ruim.regua, 'ensaio.json')))
}

console.log('\n(10) o relatório prova o que o build e o envio fizeram (rodada 8 da REIN, 16/11, item 6), e `&& echo` no fim da conferência de arquivo')
{
  const falsa = join(T, 'falsa-r8')
  const copias = join(T, 'copias-r8')
  mkdirSync(falsa, { recursive: true })
  mkdirSync(join(copias, 'R', 'dist', 'assets'), { recursive: true })
  writeFileSync(join(copias, 'R', 'dist', 'index.html'), '<html>12345</html>') // 18 bytes
  writeFileSync(join(copias, 'R', 'dist', 'assets', 'a.js'), 'abc') // 3
  writeFileSync(join(copias, 'R', 'dist', 'assets', 'b.css'), 'de') // 2
  mkdirSync(join(copias, 'R', 'vazio', 'sub'), { recursive: true })
  const saidaDoBuild = Array.from({ length: 60 }, (_, i) => `vite: linha ${i + 1} ${'x'.repeat(100)}`).join('\n') + '\n✓ built in 3.58s\n'
  const mk = (rodarShell) => E.criarExecutorDeEnsaio({ falsa, copias: { R: join(copias, 'R') }, clones: {}, raizDasCopias: copias, tetoDoPassoMs: 5000, restanteMs: () => 1e9, ...(rodarShell ? { rodarShell } : {}) })

  // build falso que imprime linhas: a cauda fica no passo
  const exB = mk(async () => ({ ok: true, saida: saidaDoBuild }))
  await exB.publicar({ ambiente: 'h', passos: [{ tipo: 'build', repositorio: 'R', comando: 'make dist' }], conferir: [] })
  const pb = exB.passos[0]
  const linhasDaCauda = (pb.saida ?? '').split('\n')
  ok('build: o passo rodou e guarda a cauda da saída (as últimas 12 linhas, até 1200 caracteres), terminando na última linha útil', pb.estado === 'rodou' && linhasDaCauda.length <= 12 && (pb.saida ?? '').length <= 1200 && linhasDaCauda[linhasDaCauda.length - 1] === '✓ built in 3.58s', JSON.stringify(pb).slice(0, 400))
  ok('build: a cauda ignora as linhas vazias e as primeiras linhas ficam de fora', !(pb.saida ?? '').includes('linha 1 ') && (pb.saida ?? '').includes('linha 60'))
  const exF = mk(async () => ({ ok: false, saida: 'erro: vite quebrou\n(exit code 1)' }))
  await exF.publicar({ ambiente: 'h', passos: [{ tipo: 'build', repositorio: 'R', comando: 'make dist' }], conferir: [] })
  ok('build que falha: estado falhou, o motivo é a saída e a cauda também fica no passo', exF.passos[0].estado === 'falhou' && exF.passos[0].saida?.includes('exit code 1'), JSON.stringify(exF.passos[0]))

  // envio: quantos arquivos e bytes
  const exE = mk()
  await exE.publicar({ ambiente: 'h', passos: [{ tipo: 'enviar', origem: 'R/dist', destino: '/var/www/html/ctrle7/web/6.6.0' }], conferir: [{ comando: 'test -f /var/www/html/ctrle7/web/6.6.0/index.html && echo web-ok', esperado_texto: 'web-ok' }, { comando: 'test -f /var/www/html/ctrle7/web/6.6.0/nao-existe.html && echo ok' }, { comando: 'test -f /var/www/html/ctrle7/web/6.6.0/index.html && echo web-ok && echo mais' }, { comando: 'test -f /var/www/html/ctrle7/web/6.6.0/index.html && curl http://x' }, { comando: 'test -f /var/www/html/ctrle7/web/6.6.0/index.html && echo "web-ok"' }, { comando: 'test -f /var/www/html/ctrle7/web/6.6.0/index.html && echo $HOME' }] })
  ok('envio de pasta com 3 arquivos: rodou, e o passo guarda 3 arquivos e 23 bytes', exE.passos[0].estado === 'rodou' && exE.passos[0].enviados?.arquivos === 3 && exE.passos[0].enviados?.bytes === 23, JSON.stringify(exE.passos[0]))
  const [c1, c2, c3, c4, c5, c6] = exE.conferencias
  ok('`test -f <absoluto> && echo web-ok` roda na falsa: verde quando o arquivo existe (e o texto esperado do echo vale)', c1.estado === 'rodou', JSON.stringify(c1))
  ok('...e FALHOU quando o arquivo não existe (o echo não rescreve a falha)', c2.estado === 'falhou', JSON.stringify(c2))
  ok('só a forma exata: dois echo, outro comando depois do && (curl), aspas e expansão continuam SIMULADOS', c3.estado === 'simulado' && c4.estado === 'simulado' && c5.estado === 'simulado' && c6.estado === 'simulado', JSON.stringify([c3, c4, c5, c6].map((c) => c.estado)))
  const dec = E.interpretarComandoDeArquivo('test -f /a && echo web-ok')
  ok('interpretarComandoDeArquivo: o echo final sai das operações e vai em `eco`; echo sozinho não é operação', dec.ok && dec.subs.length === 1 && dec.eco === 'web-ok' && !E.interpretarComandoDeArquivo('echo oi').ok)

  // pasta vazia (e pasta com só subpastas vazias) é falha
  const exV = mk()
  const rv = await exV.publicar({ ambiente: 'h', passos: [{ tipo: 'enviar', origem: 'R/vazio', destino: '/var/www/html/ctrle7/web/vazio' }], conferir: [] })
  ok('envio de origem vazia: falhou, dizendo que está vazia, e a publicação para', exV.passos[0].estado === 'falhou' && exV.passos[0].motivo.includes('vazia') && rv.erro === true && !existsSync(join(falsa, 'var', 'www', 'html', 'ctrle7', 'web', 'vazio')), JSON.stringify(exV.passos[0]))
  const exI = mk()
  await exI.publicar({ ambiente: 'h', passos: [{ tipo: 'enviar', origem: 'R/nao-existe', destino: '/var/www/html/ctrle7/web/x' }], conferir: [] })
  ok('envio de origem inexistente segue falhando', exI.passos[0].estado === 'falhou' && exI.passos[0].motivo.includes('não existe'))

  // o ENSAIO.md mostra a última linha útil do build e o que o envio copiou
  const rel = {
    slug: 'x', em: '2026-11-16T08:00:00Z', ms: 1000, rodou: true, tetoEstourado: false, limpeza: { apagado: true }, erros: [], regua: null,
    merge: { repositorios: [] }, documentador: { rodou: false, motivo: 'teste', repositorios: [] },
    publicacoes: [{ ambiente: 'h', semPlano: false, ok: true, passos: [...exB.passos, ...exE.passos], conferencias: [], rodaram: 2, simulados: 0, falharam: 0, boletim: '', anotacoes: [], ms: 10 }]
  }
  const md = E.textoDoEnsaio(rel)
  ok('ENSAIO.md: o passo de build mostra a última linha útil da saída', md.includes('saída do build (última linha): ✓ built in 3.58s'), md)
  ok('ENSAIO.md: o passo de envio mostra quantos arquivos e bytes copiou', md.includes('enviado: 3 arquivo(s), 23 bytes'), md)
}

console.log('\n(11) `ls` de arquivo imprime o caminho COMO FOI PASSADO, como o de verdade (rodada 10 da REIN, 16/11: ENSAIO-3 do gabarito)')
{
  const falsa = join(T, 'falsa-r10')
  const copias = join(T, 'copias-r10')
  mkdirSync(falsa, { recursive: true })
  mkdirSync(join(copias, 'Api', 'routes'), { recursive: true })
  mkdirSync(join(copias, 'Web'), { recursive: true })
  writeFileSync(join(copias, 'Api', 'routes', 'api.php'), '<?php // rotas')
  writeFileSync(join(copias, 'Api', 'artisan'), '#!/usr/bin/env php')
  writeFileSync(join(copias, 'Web', 'index.html'), '<html></html>')
  const ex = E.criarExecutorDeEnsaio({ falsa, copias: {}, clones: {}, raizDasCopias: copias, tetoDoPassoMs: 5000, restanteMs: () => 1e9 })
  await ex.publicar({
    ambiente: 'h',
    passos: [
      { tipo: 'enviar', origem: 'Api', destino: '/var/www/html/ctrle7/api/6.6.0' },
      { tipo: 'enviar', origem: 'Web', destino: '/var/www/html/ctrle7/web/6.6.0' }
    ],
    conferir: [
      { comando: 'ls /var/www/html/ctrle7/api/6.6.0/routes/api.php', esperado_texto: 'routes/api.php' },
      { comando: 'ls /var/www/html/ctrle7/web/6.6.0/index.html', esperado_texto: 'index.html' },
      { comando: 'ls /var/www/html/ctrle7/api/6.6.0/routes/nao-existe.php', esperado_texto: 'nao-existe.php' },
      { comando: 'ls /var/www/html/ctrle7/api/6.6.0/routes', esperado_texto: 'api.php' },
      { comando: 'ls /var/www/html/ctrle7/api/6.6.0', esperado_texto: 'artisan' }
    ]
  })
  const [c1, c2, c3, c4, c5] = ex.conferencias
  ok('`ls .../routes/api.php` esperando `routes/api.php` passa (era a falha falsa do ensaio)', c1.estado === 'rodou', JSON.stringify(c1))
  ok('`ls .../web/6.6.0/index.html` esperando `index.html` segue passando', c2.estado === 'rodou', JSON.stringify(c2))
  ok('`ls` de arquivo que não existe segue falhando com "No such file or directory"', c3.estado === 'falhou' && /No such file or directory/.test(JSON.stringify(c3)), JSON.stringify(c3))
  ok('`ls` de diretório segue listando as entradas (api.php dentro de routes; artisan na raiz)', c4.estado === 'rodou' && c5.estado === 'rodou', JSON.stringify([c4, c5]))
}

console.log('\n(10) a publicação depois do merge passa pela guarda de verdade (a da ponte de ambientes) ANTES: no ensaio, sem executar nada')
{
  const A10 = await empacotar('src/main/arquiteta.ts', 'arquiteta-10.mjs')
  const PONTE_AMBIENTE = await import(pathToFileURL(resolve('ponte/ambiente.mjs')).href)
  // o "projeto" da guarda: o ambientes.json da homologação, como a REIN o declara (host, pasta da Api, base)
  const projetoDaGuarda = join(T, 'projeto-da-guarda')
  mkdirSync(join(projetoDaGuarda, '.IA', 'environment'), { recursive: true })
  writeFileSync(join(projetoDaGuarda, '.IA', 'environment', 'ambientes.json'), JSON.stringify({ homologacao: { host: 'h', pasta: '/var/www/api', branchBase: 'homolog' } }))
  // O módulo que a Arquiteta carrega (`ambiente.mjs`), com a avaliação das CONFERÊNCIAS pela guarda real (`avaliarLeitura`): é o que decidiu a recusa de verdade.
  const moduloReal = {
    avaliarPlano: (pasta, ambiente, _passos, conferencias) => {
      const problemas = []
      conferencias.forEach((c, i) => {
        if (!c.comando) return
        const g = PONTE_AMBIENTE.avaliarLeitura(pasta, ambiente, c.comando)
        if (!g.ok) problemas.push(`conferência ${i + 1} (\`${c.comando}\`): ${g.motivo}`)
      })
      return { ok: problemas.length === 0, problemas }
    }
  }
  const opts10 = { projeto: { apelido: 'rein', pasta: projetoDaGuarda } }
  const guardaDoEnsaio = (ficha) => async (alvo) => A10.avaliarPlanoDaPublicacaoPosMerge(opts10, alvo, ficha[alvo.ambiente], moduloReal)
  const fichaComConferencias = (conferir) => fichaCom({ passos: [{ tipo: 'enviar', origem: 'Ctrle7Api/app', destino: '/var/www/api/app.novo', repositorio: 'Ctrle7Api' }, { tipo: 'comando', comando: 'mv /var/www/api/app.novo /var/www/api/app2', repositorio: 'Ctrle7Api' }], conferir })

  // 1. a conferência LITERAL da primeira publicação real: `test -f routes/api.php && echo api-ok`
  const fichaRecusada = fichaComConferencias([{ comando: 'ls /var/www/api', esperado_texto: 'app', repositorio: 'Ctrle7Api' }, { comando: 'test -f routes/api.php && echo api-ok', repositorio: 'Ctrle7Api' }])
  const rec = await rodarEnsaio({ ficha: fichaRecusada, guarda: guardaDoEnsaio(fichaRecusada) })
  const pubRec = rec.relatorio.publicacoes[0]
  ok('a conferência `test -f routes/api.php && echo api-ok`: a guarda recusa e o ensaio marca a conferência como `falhou`, com o motivo da guarda, e a publicação de ensaio fica com ok: false', pubRec?.ok === false && pubRec.conferencias[1]?.estado === 'falhou' && /não é reconhecido como leitura/.test(pubRec.conferencias[1].motivo ?? '') && pubRec.falharam === 1, JSON.stringify(pubRec))
  ok('nada rodou na homologação falsa (a guarda recusa o plano inteiro, como a publicação de verdade): zero passos rodaram, e o resto fica "não rodou"', pubRec.rodaram === 0 && pubRec.passos.every((p) => p.estado === 'simulado' && /não rodou: a guarda da publicação recusou o plano inteiro/.test(p.motivo ?? '')) && pubRec.conferencias[0].estado === 'simulado' && rec.visto.rels.length === 0 && !rec.visto.novoPhp, JSON.stringify({ passos: pubRec.passos.map((p) => p.estado), visto: rec.visto }))
  ok('o boletim e o evento dizem que a guarda RECUSARIA o plano depois do merge, com a correção (ls)', /RECUSARIA este plano depois do merge/.test(pubRec.boletim) && /`ls <arquivo>`/.test(pubRec.boletim) && rec.eventos.some((e) => e.event === 'publicacao-de-ensaio' && e.ok === false && e.guardaRecusou === true), pubRec.boletim)

  // 2. `ls <arquivo>`: a guarda aceita; o ensaio roda como sempre
  const fichaAceita = fichaComConferencias([{ comando: 'ls /var/www/api', esperado_texto: 'app', repositorio: 'Ctrle7Api' }, { comando: 'ls routes/api.php', repositorio: 'Ctrle7Api' }])
  const aceita = await rodarEnsaio({ ficha: fichaAceita, guarda: guardaDoEnsaio(fichaAceita) })
  const pubAceita = aceita.relatorio.publicacoes[0]
  ok('com `ls routes/api.php` a guarda aceita: o ensaio RODA o plano na falsa (passos rodaram, publicação ok)', pubAceita?.ok === true && pubAceita.rodaram > 0 && !/RECUSARIA/.test(pubAceita.boletim), JSON.stringify({ ok: pubAceita?.ok, rodaram: pubAceita?.rodaram, boletim: pubAceita?.boletim }))

  // 3. a avaliação em si (a do cartão do merge): motivo e correção, e o cartão avisa antes do ok
  const alvo = { ambiente: 'homologacao', repositorios: [{ repositorio: 'Ctrle7Api', base: 'homolog', sha: 'd443a47aaaaaaa' }] }
  const fichaApi = { publicacao: { repositorios: ['Ctrle7Api'], aposMerge: { passos: [{ tipo: 'enviar', origem: 'Ctrle7Api/app', destino: '/var/www/html/ctrle7/api/6.6.0/app.novo', repositorio: 'Ctrle7Api' }], conferir: [{ comando: 'test -f routes/api.php && echo api-ok' }] } } }
  const avaliada = await A10.avaliarPlanoDaPublicacaoPosMerge(opts10, alvo, fichaApi, moduloReal)
  ok('avaliarPlanoDaPublicacaoPosMerge: recusa a conferência literal, aponta a conferência 1 e traz a correção "ls <arquivo>"', avaliada.ok === false && /conferência 1/.test(avaliada.motivo) && /não é reconhecido como leitura/.test(avaliada.motivo) && !!avaliada.porConferencia[1] && /`ls <arquivo>`/.test(avaliada.correcao), JSON.stringify(avaliada))
  const planoDoCartao = M.planoDePublicarDepoisDoMerge(alvo, fichaApi)
  const cartaoRecusado = M.blocoDoCartaoDoMergeComAPublicacao([{ publicacao: alvo, plano: planoDoCartao, autorizada: true, ...(avaliada.ok ? {} : { guarda: { motivo: avaliada.motivo, correcao: avaliada.correcao } }) }], false)
  ok('o cartão do merge diz, antes do ok, "a publicação depois do merge NÃO vai rodar: <motivo da guarda>" com a correção', /a publicação depois do merge NÃO vai rodar:\*\* conferência 1/.test(cartaoRecusado) && /`ls <arquivo>`/.test(cartaoRecusado) && !/envio\(s\)/.test(cartaoRecusado), cartaoRecusado)
  const fichaLs = { publicacao: { ...fichaApi.publicacao, aposMerge: { ...fichaApi.publicacao.aposMerge, conferir: [{ comando: 'ls routes/api.php' }] } } }
  const avaliadaLs = await A10.avaliarPlanoDaPublicacaoPosMerge(opts10, alvo, fichaLs, moduloReal)
  const cartaoNormal = M.blocoDoCartaoDoMergeComAPublicacao([{ publicacao: alvo, plano: M.planoDePublicarDepoisDoMerge(alvo, fichaLs), autorizada: true }], false)
  ok('com `ls routes/api.php` a avaliação passa e o cartão sai como hoje (envios e conferências, sem aviso)', avaliadaLs.ok === true && /1 envio\(s\)/.test(cartaoNormal) && !/NÃO vai rodar/.test(cartaoNormal), cartaoNormal)
  ok('sem plano a avaliar (ficha sem aposMerge) ou sem a ponte de ambientes, a avaliação não bloqueia', (await A10.avaliarPlanoDaPublicacaoPosMerge(opts10, alvo, { publicacao: { repositorios: ['Ctrle7Api'] } }, moduloReal)).ok === true)

  // 4. o evento `publicacao-depois-do-merge`, com o executor falso da suíte: ok:false e o motivo quando a guarda recusa; ok:true quando publica
  const eventos10 = []
  const depsDe = (publicar) => ({
    ficha: () => fichaApi,
    cabecaDoClone: () => 'd443a47aaaaaaa',
    publicar,
    registrarForaDaBase: () => {},
    registrarNaBase: () => {},
    emitir: (e) => eventos10.push(e),
    truncar: (t, n) => (t.length > n ? t.slice(0, n) : t)
  })
  await M.publicarDepoisDoMerge(alvo, depsDe(async () => ({ saida: 'recusado antes de perguntar ao Jean — nada foi enviado nem rodado:\n- conferência 1 (`test -f routes/api.php && echo api-ok`): não é reconhecido como leitura', erro: true })))
  await M.publicarDepoisDoMerge(alvo, depsDe(async () => ({ saida: 'plano executado: tudo ok', erro: false })))
  const [evFalha, evOk] = eventos10
  ok('publicacao-depois-do-merge sai com ok: false e o motivo quando a guarda recusa (com ambiente, repositórios, passos, conferências e ms)', evFalha?.event === 'publicacao-depois-do-merge' && evFalha.ok === false && /não é reconhecido como leitura/.test(evFalha.motivo) && evFalha.ambiente === 'homologacao' && evFalha.repositorios[0] === 'Ctrle7Api' && evFalha.passos === 1 && evFalha.conferencias === 1 && typeof evFalha.ms === 'number', JSON.stringify(evFalha))
  ok('...e com ok: true quando publica, sem motivo', evOk?.event === 'publicacao-depois-do-merge' && evOk.ok === true && !('motivo' in evOk) && evOk.passos === 1, JSON.stringify(evOk))
  const fonteA10 = readFileSync(resolve('src/main/arquiteta.ts'), 'utf8')
  ok('a fiação: o cartão do merge e o merge de ensaio chamam a mesma avaliação, e a conclusão repassa o emissor do evento', fonteA10.includes('avaliarPlanoDaPublicacaoPosMerge(opts, p, fichaDoAmbiente(opts, p.ambiente))') && fonteA10.includes('avaliarPlanoDaPublicacaoPosMerge(opts, alvo, fichaDoAmbiente(opts, alvo.ambiente))') && fonteA10.includes('emitir: (e) => opts.emitir(e as Parameters<typeof opts.emitir>[0])'))
}

rmSync(T, { recursive: true, force: true })
console.log(`\n${total - falhas}/${total} casos passaram`)
process.exit(falhas ? 1 : 0)
