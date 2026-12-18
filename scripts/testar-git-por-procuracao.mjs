/**
 * O git que fala com o remoto, pedido ao executor (`src/main/gitPorProcuracao.ts`, 17/12).
 *
 * Na instância do executor a ponte não tem credencial nem rede até o remoto do cliente: `fetch`, `push` e `ls-remote` viram um pedido em
 * arquivo (`<base>.acao.json`) e a ponte espera o resultado (`<base>.acao-resultado.json`). Aqui se prova o lado da ponte do contrato.
 *
 * A espera é SÍNCRONA (bloqueia o processo), então o "executor de mentira" é OUTRO processo `node`, que vigia o pedido e grava o resultado.
 * Seco: nenhum git de verdade, nenhum SSH. O módulo é bundlado com esbuild na hora (molde de `testar-ambiente-do-projeto.mjs`).
 */
import { buildSync } from 'esbuild'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
const dir = mkdtempSync(join(DIST_TESTE, 'git-por-procuracao-'))
const saida = join(dir, 'gitPorProcuracao.mjs')
buildSync({ entryPoints: ['src/main/gitPorProcuracao.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: saida, logLevel: 'error' })
const G = await import(pathToFileURL(saida).href)

// A casa de mentira e a pasta de sessões do contrato.
const casa = mkdtempSync(join(tmpdir(), 'mikoshi-procuracao-casa-'))
const sessoes = join(casa, 'mikoshi-ponte', 'sessoes')
mkdirSync(sessoes, { recursive: true })
const repo = join(casa, 'projetos', 'rein', 'Api')
mkdirSync(repo, { recursive: true })
const BASE = join(sessoes, 'chave-local')
const PEDIDO = `${BASE}.acao.json`
const RESULTADO = `${BASE}.acao-resultado.json`
const AMB = { MIKOSHI_ACAO_BASE: BASE }
const PADRAO_ID = /^[A-Za-z0-9-]{8,64}$/

// O executor de mentira: vigia o pedido, guarda cada um em `pedidos/` e responde conforme o `comportamento.json` (lido a cada pedido).
//   ok / erro: grava o resultado; idErrado: grava antes um resultado de OUTRO id e, 700 ms depois, o certo; mudo: não responde.
// Como o executor de verdade, grava o resultado de forma atômica e só depois apaga o pedido.
const pastaFalsa = join(dir, 'executor-falso')
mkdirSync(join(pastaFalsa, 'pedidos'), { recursive: true })
const comportamento = join(pastaFalsa, 'comportamento.json')
const codigoFalso = `
const fs = require('fs'), path = require('path')
const [pedido, resultado, pasta] = process.argv.slice(2)
const comp = path.join(pasta, 'comportamento.json')
const vistos = new Set()
function gravar(obj) { const t = resultado + '.tmp'; fs.writeFileSync(t, JSON.stringify(obj)); fs.renameSync(t, resultado) }
setInterval(() => {
  if (!fs.existsSync(pedido)) return
  let p; try { p = JSON.parse(fs.readFileSync(pedido, 'utf8')) } catch { return }
  if (vistos.has(p.id)) return
  vistos.add(p.id)
  fs.writeFileSync(path.join(pasta, 'pedidos', vistos.size + '.json'), JSON.stringify(p))
  const c = JSON.parse(fs.readFileSync(comp, 'utf8'))
  const agora = () => new Date().toISOString()
  if (c.modo === 'mudo') return
  const resposta = { id: p.id, ok: c.modo !== 'erro', saida: c.saida ?? '', em: agora() }
  if (c.modo === 'idErrado') {
    gravar({ id: 'de-outro-pedido', ok: true, saida: 'LIXO', em: agora() })
    setTimeout(() => { gravar(resposta); try { fs.rmSync(pedido) } catch {} }, 700)
    return
  }
  gravar(resposta)
  try { fs.rmSync(pedido) } catch {}
}, 30)
`
const arquivoFalso = join(pastaFalsa, 'executor-falso.cjs')
writeFileSync(arquivoFalso, codigoFalso)
const filho = spawn(process.execPath, [arquivoFalso, PEDIDO, RESULTADO, pastaFalsa], { stdio: 'ignore' })
const saiu = new Promise((resolve) => filho.once('exit', resolve))
function modo(m, saidaDoGit = '') {
  writeFileSync(comportamento, JSON.stringify({ modo: m, saida: saidaDoGit }))
}
const pedidosVistos = () => readdirSync(join(pastaFalsa, 'pedidos')).sort((a, b) => parseInt(a) - parseInt(b)).map((f) => JSON.parse(readFileSync(join(pastaFalsa, 'pedidos', f), 'utf8')))
const sobrasNasSessoes = () => readdirSync(sessoes)

console.log('(1) a decisão: sem a variável tudo é local; com ela, só o que fala com o remoto vai por procuração')
{
  for (const args of [['fetch', 'origin'], ['push', '-u', 'origin', 'b'], ['ls-remote', '--heads', 'origin']]) {
    ok(`sem a variável, ${args[0]} é local`, G.decidirProcuracao(args, {}) === 'local')
    ok(`com a variável vazia, ${args[0]} é local`, G.decidirProcuracao(args, { MIKOSHI_ACAO_BASE: '' }) === 'local')
    ok(`com a variável, ${args[0]} vai por procuração`, G.decidirProcuracao(args, AMB) === 'procuracao')
  }
  for (const args of [['status', '--porcelain'], ['commit', '-m', 'fetch'], ['merge', '--no-ff', 'x'], ['rev-parse', 'HEAD'], ['remote', 'get-url', 'origin'], ['diff', 'origin/x'], []]) {
    ok(`com a variável, ${args[0] ?? '(vazio)'} segue local`, G.decidirProcuracao(args, AMB) === 'local')
  }
  ok('a decisão olha o ambiente do processo por padrão', G.decidirProcuracao(['fetch', 'origin']) === (process.env.MIKOSHI_ACAO_BASE ? 'procuracao' : 'local'))
}

console.log('(2) o caminho relativo à casa')
{
  ok('dentro da casa: relativo, com barra', G.repositorioRelativoACasa(repo, casa) === 'projetos/rein/Api')
  ok('fora da casa: null', G.repositorioRelativoACasa('/tmp/outro-lugar/repo', casa) === null)
  ok('a própria casa: null', G.repositorioRelativoACasa(casa, casa) === null)
  ok('irmã da casa com o mesmo prefixo: null', G.repositorioRelativoACasa(`${casa}-irma/repo`, casa) === null)
}

console.log('(3) o pedido gravado tem a forma do contrato e o resultado volta como { ok, saida }')
{
  modo('ok', '  From origin\n   abc..def  6.6.1 -> origin/6.6.1  \n')
  const r = G.gitPorProcuracao(repo, ['fetch', 'origin', '6.6.1'], { env: { GIT_TERMINAL_PROMPT: '0' }, timeoutMs: 45_000 }, { ambiente: AMB, casa })
  ok('resultado ok:true volta com a saída aparada', r.ok === true && r.saida === 'From origin\n   abc..def  6.6.1 -> origin/6.6.1', JSON.stringify(r))
  const p = pedidosVistos()[0]
  ok('o pedido tem id no padrão', PADRAO_ID.test(p?.id ?? ''), JSON.stringify(p))
  ok('o pedido é tipo git, com `em` em ISO', p?.tipo === 'git' && !Number.isNaN(Date.parse(p?.em)) && new Date(p.em).toISOString() === p.em)
  ok('o repositório é relativo à casa', p?.repositorio === 'projetos/rein/Api')
  ok('os args chegam intactos', JSON.stringify(p?.args) === JSON.stringify(['fetch', 'origin', '6.6.1']))
  ok('o timeoutMs é o de quem chamou', p?.timeoutMs === 45_000)
  ok('o env não atravessa', !('env' in p) && !('entrada' in p))
  ok('o resultado é apagado depois de lido', !existsSync(RESULTADO))
  ok('o pedido foi apagado (pelo executor)', !existsSync(PEDIDO))

  modo('erro', 'fatal: não deu\n')
  const e = G.gitPorProcuracao(repo, ['push', '--no-verify', 'origin', 'abc123:refs/heads/homolog'], {}, { ambiente: AMB, casa })
  ok('resultado ok:false volta como { ok:false, saida }', e.ok === false && e.saida === 'fatal: não deu', JSON.stringify(e))
  const p2 = pedidosVistos()[1]
  ok('sem timeoutMs de quem chamou, o pedido leva 120000', p2?.timeoutMs === 120_000)
  ok('cada pedido tem um id novo', p2?.id && p2.id !== p.id)
  ok('o push vai com os args como vieram', JSON.stringify(p2?.args) === JSON.stringify(['push', '--no-verify', 'origin', 'abc123:refs/heads/homolog']))

  modo('ok', '')
  const l = G.gitPorProcuracao(repo, ['ls-remote', '--heads', 'origin'], { timeoutMs: 20_000 }, { ambiente: AMB, casa })
  ok('saída vazia volta como texto vazio', l.ok === true && l.saida === '', JSON.stringify(l))
}

console.log('(4) resultado de outro pedido é lixo: apaga e continua esperando o certo')
{
  const antes = pedidosVistos().length
  modo('idErrado', 'o certo')
  const r = G.gitPorProcuracao(repo, ['fetch', '-q', 'origin'], { timeoutMs: 20_000 }, { ambiente: AMB, casa, esperaMs: 8_000 })
  ok('o resultado do id errado não vale', r.saida === 'o certo' && r.ok === true, JSON.stringify(r))
  ok('foi um pedido só', pedidosVistos().length === antes + 1)
  ok('não sobra resultado', !existsSync(RESULTADO))
}

console.log('(5) resultado velho de antes é apagado no começo; estouro de tempo devolve a mensagem e não deixa o pedido')
{
  modo('mudo')
  // Um resultado "velho" com o id errado e ok:true: se fosse lido, o chamador acharia que deu certo.
  writeFileSync(RESULTADO, JSON.stringify({ id: 'sobrou-de-antes', ok: true, saida: 'velho', em: new Date().toISOString() }))
  const t0 = Date.now()
  const r = G.gitPorProcuracao(repo, ['push', '-u', 'origin', 'mikoshi/x'], { timeoutMs: 1_000 }, { ambiente: AMB, casa, esperaMs: 1_500, passoMs: 100 })
  const dt = Date.now() - t0
  ok('estouro: ok:false com a mensagem do verbo e do tempo', r.ok === false && r.saida === 'o executor não respondeu ao pedido de git em 2 s (push)', JSON.stringify(r))
  ok('a espera durou o combinado (e não mais que isso por muito)', dt >= 1_400 && dt < 3_500, `${dt} ms`)
  ok('o pedido não fica', !existsSync(PEDIDO))
  ok('o resultado velho foi apagado', !existsSync(RESULTADO))
}

console.log('(6) pasta fora da casa: nada é gravado')
{
  const antes = sobrasNasSessoes().join(',')
  const r = G.gitPorProcuracao('/tmp/repositorio-de-fora', ['fetch', 'origin'], {}, { ambiente: AMB, casa, esperaMs: 500 })
  ok('devolve ok:false dizendo que está fora da casa', r.ok === false && /fora da casa/.test(r.saida), JSON.stringify(r))
  ok('não grava pedido', !existsSync(PEDIDO) && sobrasNasSessoes().join(',') === antes)
  const semVar = G.gitPorProcuracao(repo, ['fetch', 'origin'], {}, { ambiente: {}, casa, esperaMs: 500 })
  ok('chamar sem a variável não grava nada e recusa', semVar.ok === false && !existsSync(PEDIDO))
}

console.log('(7) nenhum arquivo temporário sobra no diretório')
{
  ok('só resta o que o contrato permite (nada)', sobrasNasSessoes().length === 0, sobrasNasSessoes().join(', '))
}

console.log('(8) o executor de mentira é encerrado (sem órfão)')
{
  filho.kill()
  const codigo = await Promise.race([saiu, new Promise((r) => setTimeout(() => r('preso'), 3_000))])
  ok('o processo filho saiu', codigo !== 'preso', String(codigo))
  ok('e não está vivo', filho.exitCode !== null || filho.signalCode !== null)
}

rmSync(dir, { recursive: true, force: true })
rmSync(casa, { recursive: true, force: true })
console.log(`\n${total - falhas}/${total} verificações passaram`)
process.exit(falhas ? 1 : 0)
