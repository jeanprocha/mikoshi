#!/usr/bin/env node
/**
 * `npm run test:api-pela-vps` — o `chamar_api` de uma atividade que roda numa INSTÂNCIA do executor, rodado na VPS (22/12/2026).
 *
 * O roteador `ponte/api-pela-vps.mjs`, rodado como o executor o roda (linha de comando, pedido no stdin) e, onde é preciso rede, por um "corredor" de
 * teste (`chamar-de-teste.mjs`: o mesmo módulo, a função `chamar` exportada, com um `fetchFn` de mentira que registra o que foi enviado de verdade).
 * Cobre: o que ele recusa antes de qualquer conexão (forma, papel, host fora da ficha, a própria VPS, preview), o que ignora do pedido, a numeração das
 * pastas de prova, a troca de `{{usuario}}`/`{{senha}}`, o porta-tokens em ARQUIVO entre processos, a VPN antes e depois da falha, PO e Arquiteta só
 * GET/HEAD, `limpar`, e que nenhum valor secreto sai no stdout, no stderr nem nos arquivos.
 *
 * Nenhuma rede, VPN ou VPS de verdade. O bundle é o `ponte/api.bundle.mjs` (`npm test` o refaz; sem ele, esta suíte compila um para si).
 */
import { buildSync } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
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
const dirBundle = mkdtempSync(join(DIST_TESTE, 'api-pela-vps-'))

// A casa de mentira: o `homedir()` do processo (HOME) aponta para ela ANTES de qualquer import que leia `~/acessos`.
const casa = mkdtempSync(join(tmpdir(), 'mikoshi-api-vps-'))
process.env.HOME = casa
delete process.env.MIKOSHI_ACAO_BASE
delete process.env.MIKOSHI_EXECUTOR
delete process.env.AMBIENTE_ACESSOS_DIR

const USUARIO = 'usuario-secreto-77'
const SENHA = 'senha-secreta-88-xyz'
const CHAVE_DA_API = 'chave-da-api-secreta-9999'
const TOKEN = 'TOK-secreto-abcdef123456' // o que o servidor de mentira devolve em /sessao
const HOST = 'cliente.exemplo.test'
const HOST_PUBLICO = 'publico.exemplo.test'
const SLUG = 'lab-atividade-1'
const PROJ = join(casa, 'projetos', 'lab')
const ACESSOS = join(casa, 'acessos')
mkdirSync(join(PROJ, 'docs', '.IA', 'environment'), { recursive: true })
mkdirSync(join(ACESSOS, 'lab'), { recursive: true })
const LOGIN = { url: `https://${HOST}/entrar`, passos: [{ acao: 'clicar', alvo: 'Entrar' }], entrouQuando: { texto: 'ok' } }
const navegadorJson = join(PROJ, 'docs', '.IA', 'environment', 'navegador.json')
const escreverFicha = (hosts) => writeFileSync(navegadorJson, JSON.stringify({ hosts, logins: { suporte: LOGIN } }))
escreverFicha([HOST, HOST_PUBLICO])
writeFileSync(join(ACESSOS, 'lab', 'segredos.env'), `NAVEGADOR_SUPORTE_USUARIO='${USUARIO}'\nNAVEGADOR_SUPORTE_SENHA='${SENHA}'\nLAB_API_TOKEN='${CHAVE_DA_API}'\n`)

// ---------------------------------------------------------------------------------------------------------------- a "ponte" de teste
const PONTE = join(casa, 'ponte')
mkdirSync(PONTE, { recursive: true })
for (const f of ['api-pela-vps.mjs', 'ambiente.mjs', 'ambiente-por-procuracao.mjs', 'ambientes.bundle.mjs']) copyFileSync(join(process.cwd(), 'ponte', f), join(PONTE, f))
const bundleProntoDaSuite = process.env.API_BUNDLE ? join(process.cwd(), process.env.API_BUNDLE) : join(process.cwd(), 'ponte', 'api.bundle.mjs')
if (existsSync(bundleProntoDaSuite)) copyFileSync(bundleProntoDaSuite, join(PONTE, 'api.bundle.mjs'))
else buildSync({ entryPoints: [join(process.cwd(), 'src', 'main', 'agentes', 'para-api-pela-vps.ts')], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: join(PONTE, 'api.bundle.mjs'), logLevel: 'error' })

// O corredor: o MESMO módulo, a função exportada, com a rede trocada por um servidor de mentira que registra o que foi enviado DE VERDADE.
writeFileSync(
  join(PONTE, 'chamar-de-teste.mjs'),
  `import { appendFileSync, readFileSync } from 'node:fs'
import { chamar } from './api-pela-vps.mjs'
const [, , projeto, slug, saida] = process.argv
const pedido = readFileSync(0, 'utf8')
let falhas = Number(process.env.STUB_FALHAS ?? 0)
const reg = (arquivo, o) => arquivo && appendFileSync(arquivo, JSON.stringify(o) + '\\n')
const TOKEN = ${JSON.stringify(TOKEN)}
const fetchFn = async (url, init) => {
  const u = new URL(url)
  const h = Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]))
  reg(process.env.STUB_LOG, { url, metodo: init.method, authorization: h.authorization ?? null, corpo: init.body ?? null, acaoBase: process.env.MIKOSHI_ACAO_BASE ?? null })
  const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } })
  if (u.pathname === '/cai' && falhas > 0) {
    falhas--
    throw new TypeError('fetch failed')
  }
  if (u.pathname === '/sessao') return json(200, { token: TOKEN, eco: init.body ?? null })
  if (u.pathname === '/perfil') return h.authorization === 'Bearer ' + TOKEN ? json(200, { eu: 'suporte' }) : json(401, { erro: 'sem sessão' })
  if (u.pathname === '/chave') return json(200, { v: process.env.STUB_CHAVE })
  return json(200, { ok: true, caminho: u.pathname })
}
let vpn
if (process.env.STUB_VPN) {
  vpn = async (url, depois) => {
    reg(process.env.STUB_LOG_VPN, { url, depois })
    if (process.env.STUB_VPN === 'nao-sobe') return { ok: false, ligou: false, saida: 'o script da vpn falhou' }
    return depois && process.env.STUB_VPN === 'liga' ? { ok: true, ligou: true, saida: 'subiu' } : { ok: true, ligou: false, saida: '' }
  }
}
const r = await chamar(projeto, slug, saida, pedido, { fetchFn, ...(vpn ? { vpn } : {}) })
process.stdout.write(JSON.stringify(r) + '\\n')
process.exit(r.ok ? 0 : 1)
`
)
// O script de VPN de mentira: só registra o que lhe pediram, e `estado` diz "fora".
const LOG_VPN_REAL = join(casa, 'vpn.log')
const VPN_SH = join(casa, 'vpn-falsa.mjs')
writeFileSync(
  VPN_SH,
  `import { appendFileSync } from 'node:fs'
const [perfil, sub] = process.argv.slice(2)
appendFileSync(${JSON.stringify(LOG_VPN_REAL)}, perfil + ' ' + sub + '\\n')
if (sub === 'estado') process.stdout.write('sem conexão\\n')
if (sub === 'subir' && process.env.VPN_FALSA_FALHA === '1') process.exit(1)
`
)

const MODULO = join(PONTE, 'api-pela-vps.mjs')
const CORREDOR = join(PONTE, 'chamar-de-teste.mjs')
const LOG_REDE = join(casa, 'rede.log')
const LOG_VPN = join(casa, 'vpn-stub.log')
let numeroDaSaida = 0
const novaSaida = () => join(casa, 'espera', `saida-${++numeroDaSaida}`)
const ENV_DA_VPS = { ...process.env, HOME: casa, AMBIENTE_ACESSOS_DIR: ACESSOS, AMBIENTE_PROJETOS_JSON: join(casa, 'nao-existe.json'), AMBIENTE_ATIVIDADES_DIR: join(casa, 'atividades-da-vps'), AMBIENTE_OPENVPN3_SH: VPN_SH, STUB_LOG: LOG_REDE, STUB_CHAVE: CHAVE_DA_API }
delete ENV_DA_VPS.MIKOSHI_ACAO_BASE
delete ENV_DA_VPS.MIKOSHI_EXECUTOR

const primeiraLinha = (t) => {
  try {
    return JSON.parse((t ?? '').split('\n').filter(Boolean)[0] ?? 'null')
  } catch {
    return null
  }
}
/** Roda o `chamar` como o executor: linha de comando do módulo, pedido no stdin. */
function rodarCli(pedido, { saida = novaSaida(), slug = SLUG, projeto = PROJ, env = {}, bruto } = {}) {
  const r = spawnSync(process.execPath, [MODULO, 'chamar', projeto, slug, saida], { input: bruto ?? JSON.stringify(pedido), encoding: 'utf8', timeout: 60_000, env: { ...ENV_DA_VPS, ...env } })
  return { ...r, json: primeiraLinha(r.stdout), saida }
}
/** O mesmo, pelo corredor de teste (rede de mentira): é o que prova o que foi enviado. */
function rodar(pedido, { saida = novaSaida(), slug = SLUG, projeto = PROJ, env = {}, bruto } = {}) {
  const r = spawnSync(process.execPath, [CORREDOR, projeto, slug, saida], { input: bruto ?? JSON.stringify(pedido), encoding: 'utf8', timeout: 60_000, env: { ...ENV_DA_VPS, ...env } })
  const json = primeiraLinha(r.stdout)
  let dentro = null
  if (json?.ok) {
    try {
      dentro = JSON.parse(json.saida)
    } catch {
      dentro = null
    }
  }
  return { ...r, json, dentro, saida }
}
const ped = (args, extra = {}) => ({ papel: 'qa', numero: 1, args, ...extra })
const GET = (caminho, extra = {}) => ({ metodo: 'GET', url: `https://${HOST}${caminho}`, ...extra })
const lerRede = () => (existsSync(LOG_REDE) ? readFileSync(LOG_REDE, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
const limparRede = () => rmSync(LOG_REDE, { force: true })

/** Todos os arquivos (texto) de uma pasta, recursivamente: { caminho -> conteúdo }. */
function arquivosDe(pasta) {
  const saida = {}
  const visitar = (dir) => {
    let itens = []
    try {
      itens = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const d of itens) {
      const c = join(dir, d.name)
      if (d.isDirectory()) visitar(c)
      else saida[c] = readFileSync(c, 'utf8')
    }
  }
  visitar(pasta)
  return saida
}
const escapado = (v) => JSON.stringify(v).slice(1, -1)
const SEGREDOS = [USUARIO, SENHA, CHAVE_DA_API, TOKEN]
const semSegredo = (...textos) => textos.every((t) => SEGREDOS.every((s) => !String(t ?? '').includes(s) && !String(t ?? '').includes(escapado(s))))
const semSegredoNaPasta = (pasta) => Object.values(arquivosDe(pasta)).every((t) => semSegredo(t))

console.log('\n(A) o que ele recusa antes de qualquer conexão')
{
  const semArgs = spawnSync(process.execPath, [MODULO], { encoding: 'utf8', timeout: 20_000, env: ENV_DA_VPS })
  const j = primeiraLinha(semArgs.stdout)
  ok('sem argumentos: uso, exit 2', semArgs.status === 2 && j?.ok === false && /^uso:/.test(j.saida), semArgs.stdout)
  const nomes = [
    ['slug com ".."', { slug: 'a..b' }],
    ['slug com "/"', { slug: '../x' }],
    ['pasta de saída relativa', { saida: 'espera/relativa' }],
    ['pasta de saída com ".."', { saida: `${casa}/espera/../fora` }],
    ['pasta de projeto que não existe na VPS', { projeto: join(casa, 'nao-existe') }]
  ]
  for (const [nome, opcoes] of nomes) {
    const r = rodarCli(ped(GET('/ok')), opcoes)
    ok(`${nome}: recusado, exit 1`, r.status === 1 && r.json?.ok === false && r.json.saida.startsWith('recusado: '), r.stdout)
  }
  const grande = rodarCli(null, { bruto: JSON.stringify(ped(GET('/ok'), { enchimento: 'a'.repeat(130_000) })) })
  ok('stdin grande demais: recusado (e a CLI não o lê inteiro)', grande.status === 1 && grande.json?.saida.startsWith('recusado: ') && /60 KB/.test(grande.json.saida), grande.stdout.slice(0, 300))
  const medio = rodarCli(null, { bruto: JSON.stringify(ped(GET('/ok'), { enchimento: 'a'.repeat(70_000) })) })
  ok('pedido entre 60 e 120 KB: recusado pelo teto do pedido', medio.status === 1 && medio.json?.saida.startsWith('recusado: ') && /60 KB/.test(medio.json.saida), medio.stdout.slice(0, 300))
  const torto = rodarCli(null, { bruto: '{isto não é json' })
  ok('pedido que não é JSON: recusado', torto.status === 1 && /JSON/.test(torto.json?.saida ?? ''), torto.stdout)
  const vazio = rodarCli(null, { bruto: '' })
  ok('stdin vazio: recusado', vazio.status === 1 && vazio.json?.saida.startsWith('recusado: '), vazio.stdout)
  const lista = rodarCli(null, { bruto: '[1]' })
  ok('pedido que não é objeto: recusado', lista.status === 1 && lista.json?.saida.startsWith('recusado: '), lista.stdout)
  const todas = [nomes, grande, medio, torto, vazio, lista].length
  ok('nada foi criado na pasta de saída por pedido recusado', !existsSync(join(casa, 'espera', 'relativa')) && todas > 0)
}
{
  for (const papel of ['executor', 'jean', 'revisor', undefined]) {
    const r = rodarCli({ papel, numero: 1, args: GET('/ok') })
    ok(`papel ${JSON.stringify(papel)}: recusado, com os papéis que valem`, r.status === 1 && r.json?.saida.startsWith('recusado: ') && /po, arquiteta, techlead, qa/.test(r.json.saida), r.stdout)
  }
  for (const numero of [0, -1, 1.5, '3', null, 100_001]) {
    const r = rodarCli({ papel: 'qa', numero, args: GET('/ok') })
    ok(`numero ${JSON.stringify(numero)}: recusado`, r.status === 1 && r.json?.saida.startsWith('recusado: ') && /numero/.test(r.json.saida), r.stdout)
  }
  const forjado = rodarCli(ped({ ...GET('/ok'), hosts: ['qualquer.test'] }))
  ok('`args` com campo que a ferramenta não conhece: recusado (nada de canal lateral)', forjado.status === 1 && forjado.json?.saida.startsWith('recusado: ') && /args/.test(forjado.json.saida), forjado.stdout)
  const metodo = rodarCli(ped({ metodo: 'TRACE', url: `https://${HOST}/ok` }))
  ok('método fora da lista: recusado', metodo.status === 1 && metodo.json?.saida.startsWith('recusado: '), metodo.stdout)
  const semUrl = rodarCli(ped({ metodo: 'GET' }))
  ok('sem url: recusado', semUrl.status === 1 && semUrl.json?.saida.startsWith('recusado: '), semUrl.stdout)
}

console.log('\n(A) host: só a ficha DA VPS; a própria VPS e o preview nunca')
{
  limparRede()
  const r = rodar(ped({ metodo: 'GET', url: 'https://outro.exemplo.test/ok' }, { hosts: ['outro.exemplo.test'], login: { url: 'https://x.test' }, apelido: 'outro', pasta: '/tmp/forjada', home: '/tmp' }))
  ok('host fora da ficha: a chamada RODOU e a ferramenta recusou (ok:true, falhou:true), nada foi enviado', r.status === 0 && r.json?.ok === true && r.dentro?.falhou === true && /não está entre os declarados/.test(r.dentro.texto) && lerRede().length === 0, r.stdout)
  ok('...mesmo que o pedido traga `hosts`, `login`, `apelido`, `pasta` e `home` (todos ignorados)', !/outro\.exemplo\.test, outro/.test(r.dentro?.texto ?? '') && r.dentro?.texto.includes(HOST), r.dentro?.texto)
  ok('...e a prova da tentativa recusada não é criada (nada a copiar)', !existsSync(join(r.saida, 'provas', 'qa', '1')) && JSON.stringify(r.dentro.pastas) === '[]')
}
{
  // A ficha DA VPS lista o endereço local (é o caso do teste local): mesmo assim este canal não o alcança.
  escreverFicha([HOST, 'localhost', '127.0.0.1'])
  const casos = [
    ['localhost', 'http://localhost:8080/api'],
    ['localhost com ponto final', 'http://localhost./api'],
    ['subdomínio de localhost', 'http://app.localhost/api'],
    ['127.0.0.1', 'http://127.0.0.1/api'],
    ['127.1.2.3 (todo o 127/8)', 'http://127.1.2.3/api'],
    ['127.1 (forma curta que o URL normaliza)', 'http://127.1/api'],
    ['0.0.0.0', 'http://0.0.0.0:3000/'],
    ['::1', 'http://[::1]:8080/'],
    ['::ffff:127.0.0.1', 'http://[::ffff:127.0.0.1]/'],
    ['decimal 2130706433', 'http://2130706433/']
  ]
  for (const [nome, url] of casos) {
    limparRede()
    const r = rodar(ped({ metodo: 'GET', url }))
    ok(`${nome}: recusado antes de conectar (própria VPS), pasta de saída sem prova`, r.status === 1 && r.json?.ok === false && r.json.saida.startsWith('recusado: ') && /própria VPS/.test(r.json.saida) && lerRede().length === 0 && !existsSync(join(r.saida, 'provas')), `${r.stdout}`)
  }
  for (const url of ['http://127.0.0.1:47840/preview/abc/api', 'http://localhost:47840/qualquer', 'http://localhost/preview/x/']) {
    const r = rodar(ped({ metodo: 'GET', url }))
    ok(`preview ${url}: recusado com a frase do preview`, r.status === 1 && r.json?.saida.startsWith('recusado: ') && /preview/.test(r.json.saida) && lerRede().length === 0, r.stdout)
  }
  const ok1 = rodar(ped(GET('/ok')))
  ok('o endereço do cliente da mesma ficha segue passando', ok1.status === 0 && ok1.dentro?.falhou === false, ok1.stdout)
  escreverFicha([HOST, HOST_PUBLICO])
}

console.log('\n(B) o caso bom, a numeração e o que sai')
{
  limparRede()
  const r = rodar(ped(GET('/ok')))
  const linhas = (r.stdout ?? '').split('\n').filter(Boolean)
  ok('GET que passa: ok, exit 0, UMA linha de JSON { ok, saida, truncado, duracaoMs }', r.status === 0 && linhas.length === 1 && JSON.stringify(Object.keys(r.json)) === JSON.stringify(['ok', 'saida', 'truncado', 'duracaoMs']) && r.json.ok === true && r.json.truncado === false && Number.isFinite(r.json.duracaoMs), r.stdout)
  ok('`saida` é um JSON { falhou:false, texto, status:200, tokens:[], pastas:[1] }', r.dentro?.falhou === false && r.dentro.status === 200 && JSON.stringify(r.dentro.tokens) === '[]' && JSON.stringify(r.dentro.pastas) === '[1]' && r.dentro.semConexao === undefined, r.json.saida)
  ok('`texto` é o que a ferramenta devolve e cita provas/qa/1', /^GET https:\/\/cliente\.exemplo\.test\/ok → 200/.test(r.dentro.texto) && r.dentro.texto.includes('Gravado em: provas/qa/1/'), r.dentro.texto)
  const req = JSON.parse(readFileSync(join(r.saida, 'provas', 'qa', '1', 'requisicao.json'), 'utf8'))
  const resp = JSON.parse(readFileSync(join(r.saida, 'provas', 'qa', '1', 'resposta.json'), 'utf8'))
  ok('requisicao.json e resposta.json ficam em <saída>/provas/qa/1', req.metodo === 'GET' && resp.status === 200)
  ok('stderr vazio', r.stderr === '', r.stderr)
  ok('a rede viu a chamada uma vez, e sem MIKOSHI_ACAO_BASE', lerRede().length === 1 && lerRede()[0].acaoBase === null)
}
{
  const r = rodar(ped(GET('/ok'), { numero: 7 }))
  ok('numero 7: a primeira pasta é provas/qa/7 e o texto cita a MESMA', JSON.stringify(r.dentro?.pastas) === '[7]' && r.dentro.texto.includes('Gravado em: provas/qa/7/') && existsSync(join(r.saida, 'provas', 'qa', '7', 'resposta.json')) && !existsSync(join(r.saida, 'provas', 'qa', '1')), r.stdout)
}
{
  const saida = novaSaida()
  mkdirSync(join(saida, 'provas', 'qa', '9'), { recursive: true })
  writeFileSync(join(saida, 'provas', 'qa', '9', 'resposta.json'), '{"velha":true}')
  const r = rodar(ped(GET('/ok'), { numero: 2 }), { saida })
  ok('prova que sobrou de uma chamada antiga na mesma pasta some: o número é o do pedido', JSON.stringify(r.dentro?.pastas) === '[2]' && !existsSync(join(saida, 'provas', 'qa', '9')), r.stdout)
}
{
  const r = rodar(ped(GET('/ok', { esperar: { status: 201 } })))
  ok('conferência que falha: a ferramenta RODOU (ok:true, exit 0) e `falhou:true` com o status', r.status === 0 && r.json?.ok === true && r.dentro?.falhou === true && /CONFERÊNCIA FALHOU/.test(r.dentro.texto) && r.dentro.status === 200, r.stdout)
}
{
  const ambiente = rodar(ped({ metodo: 'POST', url: `https://${HOST}/sessao`, credencial: 'suporte', corpo: { usuario: '{{usuario}}', senha: '{{senha}}' } }), { env: { MIKOSHI_ACAO_BASE: join(casa, 'base-herdada'), MIKOSHI_EXECUTOR: '1' } })
  ok('MIKOSHI_ACAO_BASE e MIKOSHI_EXECUTOR herdados são apagados (senão a ferramenta se acharia numa instância e recusaria `credencial`)', ambiente.dentro?.falhou === false && lerRede().at(-1)?.acaoBase === null, ambiente.stdout)
}

console.log('\n(B) PO e Arquiteta só consultam; credencial só da QA')
{
  limparRede()
  for (const papel of ['po', 'arquiteta']) {
    const post = rodar({ papel, numero: 1, args: { metodo: 'POST', url: `https://${HOST}/ok`, corpo: { a: 1 } } })
    ok(`${papel}: POST recusado ("só consulta"), nada enviado`, post.dentro?.falhou === true && /só consulta/.test(post.dentro.texto), post.stdout)
    const get = rodar({ papel, numero: 1, args: GET('/ok') })
    const head = rodar({ papel, numero: 1, args: { metodo: 'HEAD', url: `https://${HOST}/ok` } })
    ok(`${papel}: GET e HEAD passam`, get.dentro?.falhou === false && head.dentro?.falhou === false, `${get.stdout} ${head.stdout}`)
    const cred = rodar({ papel, numero: 1, args: GET('/ok', { credencial: 'suporte' }) })
    ok(`${papel}: credencial é só da QA`, cred.dentro?.falhou === true && /credencial é só da QA/.test(cred.dentro.texto), cred.stdout)
  }
  ok('...e dos 4 pedidos recusados nada chegou à rede', lerRede().every((c) => c.metodo === 'GET' || c.metodo === 'HEAD'))
  const qaGet = rodar(ped(GET('/ok', { credencial: 'suporte' })))
  ok('QA: credencial num GET é recusada ("só para POST")', qaGet.dentro?.falhou === true && /credencial é só para POST/.test(qaGet.dentro.texto), qaGet.stdout)
}

console.log('\n(B) credencial, porta-tokens em arquivo e a VPS como único lugar dos valores')
const SLUG_TOKENS = 'lab-tokens-1'
{
  limparRede()
  const entrar = rodar(
    ped({ metodo: 'POST', url: `https://${HOST}/sessao`, credencial: 'suporte', guardar_como: 'sessao', corpo: { usuario: '{{usuario}}', senha: '{{senha}}' } }),
    { slug: SLUG_TOKENS }
  )
  const enviado = lerRede()[0]
  ok('`credencial` troca {{usuario}}/{{senha}} pelos valores do segredos.env DA VPS (a rede os viu)', entrar.dentro?.falhou === false && enviado?.corpo?.includes(USUARIO) && enviado.corpo.includes(SENHA), JSON.stringify(enviado) + entrar.stdout)
  ok('...e eles NÃO aparecem no stdout, no stderr nem em arquivo da pasta de saída', semSegredo(entrar.stdout, entrar.stderr) && semSegredoNaPasta(entrar.saida), entrar.stdout)
  const req = readFileSync(join(entrar.saida, 'provas', 'qa', '1', 'requisicao.json'), 'utf8')
  // A chave `senha` já sai mascarada pela ferramenta (campo sensível); o `usuario` fica como o marcador que a QA escreveu.
  ok('a prova guarda o marcador e nunca os valores', req.includes('{{usuario}}') && semSegredo(req), req)
  ok('os tokens voltam só como NOMES; a pasta de saída tem tokens.json sem o valor', JSON.stringify(entrar.dentro.tokens) === '["sessao"]' && /Token guardado como "sessao"/.test(entrar.dentro.texto) && JSON.parse(readFileSync(join(entrar.saida, 'provas', 'qa', 'tokens.json'), 'utf8')).tokens[0].nome === 'sessao', entrar.stdout)
  const arquivo = join(ACESSOS, 'lab', 'sessoes-tela', `${SLUG_TOKENS}--api-tokens.json`)
  ok('o valor do token está SÓ no arquivo da VPS (modo 600, pasta 700, junto das sessões de tela)', existsSync(arquivo) && readFileSync(arquivo, 'utf8').includes(TOKEN) && (statSync(arquivo).mode & 0o777) === 0o600 && (statSync(join(ACESSOS, 'lab', 'sessoes-tela')).mode & 0o777) === 0o700, existsSync(arquivo) ? (statSync(arquivo).mode & 0o777).toString(8) : 'sem arquivo')

  // OUTRO processo: o `usar` só acha o token se ele está no arquivo.
  limparRede()
  const usar = rodar(ped(GET('/perfil', { usar: 'sessao' }), { numero: 2 }), { slug: SLUG_TOKENS })
  ok('`usar` em OUTRO processo manda o Bearer guardado (a rede o viu) e a chamada passa', usar.dentro?.falhou === false && usar.dentro.status === 200 && lerRede()[0]?.authorization === `Bearer ${TOKEN}` && /autenticada com o token "sessao"/.test(usar.dentro.texto), `${usar.stdout} ${JSON.stringify(lerRede())}`)
  ok('...e o valor não aparece no stdout, no stderr nem na pasta', semSegredo(usar.stdout, usar.stderr) && semSegredoNaPasta(usar.saida))
  ok('...o `usar` não grava token novo: os nomes seguem', JSON.stringify(usar.dentro.tokens) === '["sessao"]' && JSON.stringify(usar.dentro.pastas) === '[2]', usar.stdout)

  limparRede()
  const outraAtividade = rodar(ped(GET('/perfil', { usar: 'sessao' })), { slug: 'lab-outra-1' })
  ok('o porta-tokens é POR ATIVIDADE: outro slug não enxerga o token', outraAtividade.dentro?.falhou === true && /não há token guardado/.test(outraAtividade.dentro.texto) && lerRede().length === 0, outraAtividade.stdout)
  const semNome = rodar(ped(GET('/perfil', { usar: 'fantasma' })), { slug: SLUG_TOKENS })
  ok('nome que não existe: recusa com a lista dos guardados', semNome.dentro?.falhou === true && /guardados: sessao/.test(semNome.dentro.texto), semNome.stdout)
  const nomeRuim = rodar(ped({ metodo: 'GET', url: `https://${HOST}/ok`, guardar_como: 'nome ruim!' }), { slug: SLUG_TOKENS })
  ok('nome de token inválido: recusado antes de conectar', nomeRuim.dentro?.falhou === true && /só aceita letras/.test(nomeRuim.dentro.texto))
}
{
  const guardado = rodar(ped({ metodo: 'POST', url: `https://${HOST}/sessao`, guardar_como: 'segundo', corpo: { a: 1 } }), { slug: SLUG_TOKENS })
  ok('um segundo `guardar_como` soma ao arquivo (os dois nomes)', JSON.stringify(guardado.dentro?.tokens) === '["sessao","segundo"]', guardado.stdout)
  const chave = rodar(ped(GET('/chave')))
  ok('um valor do segredos.env que o servidor ecoa sai mascarado do texto e dos arquivos', !chave.stdout.includes(CHAVE_DA_API) && semSegredoNaPasta(chave.saida) && /••••|\*\*\*/.test(chave.dentro?.texto ?? ''), chave.stdout)
}
{
  const antes = join(ACESSOS, 'lab', 'sessoes-tela', `${SLUG_TOKENS}--api-tokens.json`)
  const vizinho = join(ACESSOS, 'lab', 'sessoes-tela', 'lab-outra-1--api-tokens.json')
  writeFileSync(vizinho, '{"tokens":[]}')
  const r = spawnSync(process.execPath, [MODULO, 'limpar', 'lab', SLUG_TOKENS], { encoding: 'utf8', timeout: 20_000, env: ENV_DA_VPS })
  const j = primeiraLinha(r.stdout)
  ok('`limpar` apaga o porta-tokens DAQUELA atividade e diz que apagou', r.status === 0 && j?.ok === true && /^1 porta-tokens/.test(j.saida) && !existsSync(antes) && existsSync(vizinho), r.stdout)
  limparRede()
  const depois = rodar(ped(GET('/perfil', { usar: 'sessao' })), { slug: SLUG_TOKENS })
  ok('...e depois dele o `usar` já não acha o token', depois.dentro?.falhou === true && /não há token guardado/.test(depois.dentro.texto) && lerRede().length === 0, depois.stdout)
  const sem = spawnSync(process.execPath, [MODULO, 'limpar', 'lab', 'nao-existe'], { encoding: 'utf8', timeout: 20_000, env: ENV_DA_VPS })
  ok('`limpar` de atividade sem token: ok, 0 (nada a limpar não é erro)', sem.status === 0 && /^0 porta-tokens/.test(primeiraLinha(sem.stdout).saida), sem.stdout)
  const ruim = spawnSync(process.execPath, [MODULO, 'limpar', '../acessos', 'x'], { encoding: 'utf8', timeout: 20_000, env: ENV_DA_VPS })
  const ruim2 = spawnSync(process.execPath, [MODULO, 'limpar', 'lab', '../x'], { encoding: 'utf8', timeout: 20_000, env: ENV_DA_VPS })
  ok('`limpar` com apelido ou slug inválido: exit 1 e nada apagado', ruim.status === 1 && ruim2.status === 1 && existsSync(vizinho), `${ruim.stdout} ${ruim2.stdout}`)
  rmSync(vizinho, { force: true })
}

console.log('\n(B) a VPN: antes (alvo declarado), depois da falha de conexão e a guarda do projeto')
{
  limparRede()
  rmSync(LOG_VPN, { force: true })
  const r = rodar(ped(GET('/cai'), { numero: 3 }), { env: { STUB_VPN: 'liga', STUB_LOG_VPN: LOG_VPN, STUB_FALHAS: '1' } })
  const vpn = existsSync(LOG_VPN) ? readFileSync(LOG_VPN, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
  ok('a VPN é pedida ANTES da chamada (depois=false) e de novo DEPOIS da falha (depois=true)', vpn.length === 2 && vpn[0].depois === false && vpn[1].depois === true && vpn[0].url === `https://${HOST}/cai`, JSON.stringify(vpn))
  ok('a repetição depois de ligar a VPN cria a pasta n+1: pastas [3,4] e o texto cita a 4', JSON.stringify(r.dentro?.pastas) === '[3,4]' && r.dentro.falhou === false && r.dentro.texto.includes('Gravado em: provas/qa/4/') && /Liguei a VPN/.test(r.dentro.texto), r.stdout)
  ok('...a primeira tentativa ficou na 3, com o erro de conexão', JSON.parse(readFileSync(join(r.saida, 'provas', 'qa', '3', 'resposta.json'), 'utf8')).erro?.includes('fetch failed') && existsSync(join(r.saida, 'provas', 'qa', '4', 'resposta.json')), r.stdout)
  ok('...a rede viu as duas tentativas', lerRede().length === 2)
}
{
  const r = rodar(ped(GET('/cai')), { env: { STUB_VPN: 'nenhuma', STUB_LOG_VPN: LOG_VPN, STUB_FALHAS: '5' } })
  ok('sem conexão e a VPN já estava de pé: UMA tentativa só, `falhou` e `semConexao:true`, sem status', r.status === 0 && r.dentro?.falhou === true && r.dentro.semConexao === true && r.dentro.status === undefined && JSON.stringify(r.dentro.pastas) === '[1]' && /a conexão falhou/.test(r.dentro.texto), r.stdout)
  const naoSobe = rodar(ped(GET('/cai')), { env: { STUB_VPN: 'nao-sobe', STUB_LOG_VPN: LOG_VPN, STUB_FALHAS: '5' } })
  ok('VPN que não sobe: o texto diz o motivo (o bloqueio a relatar) e não repete', naoSobe.dentro?.falhou === true && /não subiu \(o script da vpn falhou\)/.test(naoSobe.dentro.texto) && JSON.stringify(naoSobe.dentro.pastas) === '[1]', naoSobe.stdout)
}
{
  // A VPN de verdade (`ambiente.mjs` da VPS), com o script e a atividade viva de mentira.
  mkdirSync(join(ACESSOS, 'lab', 'vpn'), { recursive: true })
  const vpnJson = join(ACESSOS, 'lab', 'vpn', 'config.json')
  writeFileSync(vpnJson, JSON.stringify({ tipo: 'openvpn3', perfil: 'perfil-teste', alvos: [HOST] }))
  mkdirSync(join(casa, 'atividades-da-vps', SLUG), { recursive: true })
  writeFileSync(join(casa, 'atividades-da-vps', SLUG, 'atividade.json'), JSON.stringify({ apelido: 'lab', slug: SLUG, estado: 'executando' }))
  rmSync(LOG_VPN_REAL, { force: true })
  const alvo = rodar(ped(GET('/ok')))
  const log = existsSync(LOG_VPN_REAL) ? readFileSync(LOG_VPN_REAL, 'utf8').trim().split('\n') : []
  ok('host que é ALVO da VPN do projeto (atividade viva): a chamada roda dentro de `comVpn` (sobe e segura), e a VPN não desce depois', alvo.dentro?.falhou === false && log[0] === 'perfil-teste subir' && !log.some((l) => l.endsWith('descer')), `${alvo.stdout} ${log.join('|')}`)
  rmSync(LOG_VPN_REAL, { force: true })
  const publico = rodar(ped({ metodo: 'GET', url: `https://${HOST_PUBLICO}/ok` }))
  ok('host que NÃO é alvo: a VPN nem é tocada', publico.dentro?.falhou === false && !existsSync(LOG_VPN_REAL), `${publico.stdout} ${existsSync(LOG_VPN_REAL) ? readFileSync(LOG_VPN_REAL, 'utf8') : ''}`)
  rmSync(LOG_VPN_REAL, { force: true })
  const cai = rodar(ped(GET('/cai')), { env: { STUB_FALHAS: '1' } })
  const log2 = existsSync(LOG_VPN_REAL) ? readFileSync(LOG_VPN_REAL, 'utf8').trim().split('\n') : []
  ok('falha de conexão num alvo: a VPS tenta de novo a VPN e repete (pastas [1,2])', cai.dentro?.falhou === false && JSON.stringify(cai.dentro.pastas) === '[1,2]' && log2.filter((l) => l.endsWith('subir')).length >= 2, `${cai.stdout} ${log2.join('|')}`)
  // Sem atividade viva do projeto na VPS (o espelho ainda não chegou): `comVpn` sobe, roda e derruba.
  const arqAtividade = join(casa, 'atividades-da-vps', SLUG, 'atividade.json')
  const guardada = readFileSync(arqAtividade, 'utf8')
  rmSync(arqAtividade, { force: true })
  rmSync(LOG_VPN_REAL, { force: true })
  const semAtiv = rodar(ped(GET('/ok')))
  const log3 = existsSync(LOG_VPN_REAL) ? readFileSync(LOG_VPN_REAL, 'utf8').trim().split('\n') : []
  ok('alvo sem atividade viva na VPS: a VPN sobe, a chamada roda e a VPN desce (estado, subir, descer)', semAtiv.dentro?.falhou === false && JSON.stringify(log3.filter((l) => !l.endsWith('estado') || log3.indexOf(l) === 0)).includes('perfil-teste subir') && log3.at(-1) === 'perfil-teste descer', `${semAtiv.stdout} ${log3.join('|')}`)
  writeFileSync(arqAtividade, guardada)
  // A VPN que não sobe: nada é enviado e não há pasta de prova.
  rmSync(LOG_VPN_REAL, { force: true })
  limparRede()
  const naoSobe = rodar(ped(GET('/ok')), { env: { VPN_FALSA_FALHA: '1' } })
  ok('alvo com a VPN que não sobe: recusado (a API fica atrás da VPN e ela não subiu), exit 1, nada enviado e sem pasta de prova', naoSobe.status === 1 && naoSobe.json?.ok === false && /^recusado: a API fica atrás da VPN do projeto e ela não subiu \(/.test(naoSobe.json.saida) && lerRede().length === 0 && !existsSync(join(naoSobe.saida, 'provas')), naoSobe.stdout)
  rmSync(LOG_VPN_REAL, { force: true })
  const opcaoDeTeste = rodar(ped(GET('/cai')), { env: { STUB_VPN: 'liga', STUB_LOG_VPN: LOG_VPN, STUB_FALHAS: '1' } })
  ok('a opção `vpn` de teste continua valendo no alvo (o outro gatilho)', opcaoDeTeste.dentro?.falhou === false && JSON.stringify(opcaoDeTeste.dentro.pastas) === '[1,2]', opcaoDeTeste.stdout)
  // Guarda do projeto: sem ficha de VPN, o ambiente.mjs nem é chamado.
  rmSync(vpnJson, { force: true })
  rmSync(LOG_VPN_REAL, { force: true })
  const sem = rodar(ped(GET('/ok')))
  ok('projeto sem ficha de VPN: a VPN não é tocada', sem.dentro?.falhou === false && !existsSync(LOG_VPN_REAL), sem.stdout)
}

console.log('\n(C) o módulo é solto')
{
  const url = pathToFileURL(MODULO).href
  const sinal = join(casa, 'sinal-do-import')
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `const m = await import(${JSON.stringify(url)}); console.log(typeof m.chamar + ',' + typeof m.limpar)`], { encoding: 'utf8', timeout: 20_000, env: ENV_DA_VPS, input: '' })
  ok('importar não roda nada: só exporta `chamar` e `limpar`, sem saída nem arquivo', r.status === 0 && r.stdout.trim() === 'function,function' && r.stderr === '' && !existsSync(sinal), `${r.stdout} ${r.stderr}`)
  const fonte = readFileSync(join(process.cwd(), 'ponte', 'api-pela-vps.mjs'), 'utf8')
  const importados = [...fonte.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1])
  ok('só importa vizinhos (./...) e Node (node:...)', importados.length > 0 && importados.every((i) => i.startsWith('./') || i.startsWith('node:')), importados.join(', '))
}

rmSync(casa, { recursive: true, force: true })
rmSync(dirBundle, { recursive: true, force: true })
console.log(`\n${falhas === 0 ? `OK — ${total} verificações` : `${falhas} FALHA(S) em ${total} verificações`}`)
process.exit(falhas === 0 ? 0 : 1)
