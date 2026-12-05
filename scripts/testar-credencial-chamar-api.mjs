/**
 * `chamar_api` com `credencial`: a QA entra na Api com o login da ficha sem ver a senha (05/11, prova da 6.2 da REIN).
 *
 * npm run test:credencial-chamar-api
 */
import { buildSync } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

let falhas = 0
let total = 0
function ok(nome, condicao, detalhe = '') {
  total++
  if (condicao) {
    console.log(`  ✓ ${nome}`)
  } else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 900)}` : ''}`)
  }
}

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dirBundle = mkdtempSync(join(DIST_TESTE, 'credencial-chamar-api-'))
const outfile = join(dirBundle, 'qa.mjs')
buildSync({ entryPoints: ['src/main/agentes/ferramentas-qa.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
const { chamarApi } = await import(pathToFileURL(outfile).href)

const SENHA = 'senha"com-aspas-123'
const USUARIO = 'usuario-de-teste'
const base = mkdtempSync(join(tmpdir(), 'mikoshi-credencial-'))
const home = join(base, 'home')
const proj = join(base, 'proj')
const atividade = join(base, 'atividade')
mkdirSync(join(home, 'acessos', 'lab'), { recursive: true })
mkdirSync(join(proj, '.IA', 'environment'), { recursive: true })
mkdirSync(atividade, { recursive: true })
writeFileSync(join(home, 'acessos', 'lab', 'segredos.env'), `NAVEGADOR_SUPORTE_USUARIO='${USUARIO}'\nNAVEGADOR_SUPORTE_SENHA='${SENHA}'\nNAVEGADOR_SEMSENHA_USUARIO='x'\n`, 'utf8')
const login = { url: 'https://api.exemplo.test/entrar', passos: [{ acao: 'clicar', alvo: 'Entrar' }], entrouQuando: { texto: 'ok' } }
writeFileSync(join(proj, '.IA', 'environment', 'navegador.json'), JSON.stringify({ hosts: ['api.exemplo.test', '127.0.0.1:9', 'sem-tls.exemplo.test'], logins: { suporte: login, semsenha: login } }), 'utf8')

let papel = 'qa'
const eventos = []
const ctx = { atividades: { obterAtiva: () => ({ pasta: atividade, slug: 'lab' }) }, papelAtual: () => ({ papel }), emitir: (e) => eventos.push(e), home, apelido: 'lab', pastaDoProjeto: proj }
const enviados = []
const fetchFn = async (url, init) => {
  enviados.push({ url, init })
  return new Response(JSON.stringify({ token: 'bearer-devolvido-123456', eco: init.body, login: USUARIO }), { status: 201, headers: { 'content-type': 'application/json' } })
}
const URL_OK = 'https://api.exemplo.test/v1/sessao'
const CORPO = { cliente: 'teste05', login: '{{usuario}}', senha: '{{senha}}' }
const chamar = (args, deps = {}) => chamarApi(ctx, { metodo: 'POST', url: URL_OK, corpo: CORPO, credencial: 'suporte', ...args }, { fetchFn, ...deps })
const lerProvas = () => {
  let t = ''
  for (let n = 1; existsSync(join(atividade, 'provas', 'qa', String(n))); n++) {
    for (const a of ['requisicao.json', 'resposta.json']) if (existsSync(join(atividade, 'provas', 'qa', String(n), a))) t += readFileSync(join(atividade, 'provas', 'qa', String(n), a), 'utf8')
  }
  return t
}

console.log('\n(1) O servidor troca, e ninguém vê')
{
  const r = await chamar({ guardar_como: 'sessao', esperar: { status: 201 } })
  ok('a chamada passa e guarda o token', r.ok && r.texto.includes('guardado como "sessao"'), r.texto)
  const corpo = JSON.parse(enviados[0].init.body)
  ok('o que vai pela rede leva os valores, com aspas bem escapadas', corpo.login === USUARIO && corpo.senha === SENHA && corpo.cliente === 'teste05', enviados[0].init.body)
  ok('a resposta à QA não traz senha, usuário nem token, mesmo com o servidor ecoando', !r.texto.includes('com-aspas-123') && !r.texto.includes(USUARIO) && !r.texto.includes('bearer-devolvido'), r.texto)
  const provas = lerProvas()
  ok('a prova em disco guarda os marcadores, sem os valores', provas.includes('{{usuario}}') && !provas.includes('com-aspas-123') && !provas.includes(USUARIO), provas)
  ok('o evento não leva corpo', !JSON.stringify(eventos).includes('com-aspas-123'))
  const seguinte = await chamarApi(ctx, { metodo: 'GET', url: 'https://api.exemplo.test/v1/clientes/1', usar: 'sessao' }, { fetchFn })
  ok('a chamada seguinte usa o token sem ver', seguinte.ok && enviados.at(-1).init.headers.Authorization === 'Bearer bearer-devolvido-123456', seguinte.texto)
}

console.log('\n(2) Recusas, todas antes de conectar')
{
  const n = enviados.length
  const casos = [
    ['outro papel', () => { papel = 'techlead'; return chamar({}) }, 'só da QA'],
    ['PUT', () => { papel = 'qa'; return chamar({ metodo: 'PUT' }) }, 'só para POST'],
    ['corpo em texto', () => chamar({ corpo: 'login={{usuario}}&senha={{senha}}' }), 'corpo JSON'],
    ['corpo sem marcador', () => chamar({ corpo: { cliente: 'x' } }), 'corpo JSON'],
    ['host fora da ficha', () => chamar({ url: 'https://outro.exemplo.test/v1/sessao' }), 'não está entre os declarados'],
    ['host do preview', () => chamar({ url: 'http://127.0.0.1:47840/v1/sessao' }, { hostsExtras: ['127.0.0.1:47840'] }), 'nunca no preview'],
    ['sem https', () => chamar({ url: 'http://sem-tls.exemplo.test/v1/sessao' }), 'só vai por https'],
    ['login que não existe', () => chamar({ credencial: 'ninguem' }), 'não há login "ninguem"'],
    ['chave faltando, sem mostrar valor', () => chamar({ credencial: 'semsenha' }), 'NAVEGADOR_SEMSENHA_SENHA']
  ]
  for (const [nome, fazer, esperado] of casos) {
    const r = await fazer()
    ok(`${nome}: recusa`, !r.ok && r.texto.includes(esperado) && !r.texto.includes('com-aspas-123'), r.texto)
  }
  ok('nenhuma recusa conectou', enviados.length === n, String(enviados.length - n))
}

console.log('\n(3) Sem credencial, nada muda')
{
  const r = await chamarApi(ctx, { metodo: 'POST', url: URL_OK, corpo: { texto: '{{senha}}' } }, { fetchFn })
  ok('o marcador vai literal', r.ok && JSON.parse(enviados.at(-1).init.body).texto === '{{senha}}', enviados.at(-1).init.body)
}

// 05/12 (decisão do Jean: a VPN fica ativa durante toda a atividade). `chamar_api` não ligava a VPN: na primeira atividade da Reforma
// Tributária a QA parou duas vezes em "fetch failed" esperando o botão. Quem decide se a VPN sobe é a ponte (`garantirVpnParaUrl`); aqui
// se confere só o que a chamada faz com a resposta dela.
console.log('\n(4) A VPN da atividade na chamada')
{
  const GET = { metodo: 'GET', url: 'https://api.exemplo.test/v1/clientes/1' }
  const contarProvas = () => {
    let n = 0
    while (existsSync(join(atividade, 'provas', 'qa', String(n + 1)))) n++
    return n
  }
  /** Uma rede que falha as `falhas` primeiras vezes e depois responde 200, anotando a ordem do que aconteceu. */
  const cenario = (falhas, respostaDaVpn) => {
    const ordem = []
    let n = 0
    const rede = async () => {
      ordem.push('rede')
      if (n++ < falhas) throw new TypeError('fetch failed')
      return new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } })
    }
    const vpn = async (url, depoisDeFalha) => {
      ordem.push(depoisDeFalha ? 'vpn-depois' : 'vpn-antes')
      return typeof respostaDaVpn === 'function' ? respostaDaVpn(depoisDeFalha) : respostaDaVpn
    }
    return { ordem, rede, vpn }
  }
  const semMexer = { ok: true, ligou: false, saida: '' }

  const a = cenario(0, semMexer)
  const ra = await chamarApi(ctx, GET, { fetchFn: a.rede, vpn: a.vpn })
  ok('a VPN é consultada ANTES de a chamada sair (o alvo declarado sobe antes), e a chamada que deu certo não a consulta de novo', ra.ok && a.ordem.join(' ') === 'vpn-antes rede' && !ra.texto.includes('plataforma:'), `${a.ordem.join(' ')} | ${ra.texto}`)

  const antes = contarProvas()
  const b = cenario(1, (depois) => (depois ? { ok: true, ligou: true, saida: 'VPN: de pé' } : semMexer))
  const rb = await chamarApi(ctx, GET, { fetchFn: b.rede, vpn: b.vpn })
  ok('sem conexão e a VPN estava fora: a plataforma liga, repete UMA vez e devolve o resultado da repetição', rb.ok && b.ordem.join(' ') === 'vpn-antes rede vpn-depois rede', `${b.ordem.join(' ')} | ${rb.texto}`)
  ok('...dizendo ao agente o que fez, para ele não pedir a VPN ao Jean', rb.texto.includes('plataforma:') && rb.texto.includes('Liguei a VPN') && rb.texto.includes('até o fim da atividade'), rb.texto)
  ok('...e as duas tentativas ficam em pastas de prova separadas', contarProvas() === antes + 2, String(contarProvas() - antes))

  const c = cenario(9, semMexer)
  const rc = await chamarApi(ctx, GET, { fetchFn: c.rede, vpn: c.vpn })
  ok('sem conexão com a VPN já de pé: a falha não é dela, não repete e não põe nota', !rc.ok && c.ordem.join(' ') === 'vpn-antes rede vpn-depois' && rc.texto.includes('a conexão falhou') && !rc.texto.includes('plataforma:'), `${c.ordem.join(' ')} | ${rc.texto}`)

  const d = cenario(9, (depois) => (depois ? { ok: false, ligou: false, saida: 'VPN ReinVPN: não conectou em 60 s.' } : semMexer))
  const rd = await chamarApi(ctx, GET, { fetchFn: d.rede, vpn: d.vpn })
  ok('sem conexão e a VPN não sobe: a recusa leva o motivo da VPN como o bloqueio a relatar', !rd.ok && d.ordem.join(' ') === 'vpn-antes rede vpn-depois' && rd.texto.includes('ela não subiu (VPN ReinVPN: não conectou em 60 s.)'), `${d.ordem.join(' ')} | ${rd.texto}`)

  const e = cenario(9, { ok: false, ligou: false, saida: 'perfil não importado' })
  const re = await chamarApi(ctx, GET, { fetchFn: e.rede, vpn: e.vpn })
  ok('a VPN do alvo já não tinha subido ANTES: a chamada é tentada mesmo assim, e a nota diz o motivo sem pedir a VPN duas vezes', !re.ok && e.ordem.join(' ') === 'vpn-antes rede' && re.texto.includes('ela não subiu (perfil não importado)'), `${e.ordem.join(' ')} | ${re.texto}`)

  const f = cenario(9, semMexer)
  const rf = await chamarApi(ctx, GET, { fetchFn: f.rede })
  ok('sem a dependência da VPN (PC, teste) nada muda: a falha de conexão volta como sempre', !rf.ok && f.ordem.join(' ') === 'rede' && !rf.texto.includes('plataforma:'), rf.texto)

  const g = cenario(1, () => { throw new Error('a ponte de ambientes caiu') })
  const rg = await chamarApi(ctx, GET, { fetchFn: g.rede, vpn: g.vpn })
  ok('a dependência da VPN que lança não derruba a chamada', !rg.ok && rg.texto.includes('a conexão falhou'), rg.texto)

  const h = { n: 0 }
  const lenta = () => new Promise((_, falha) => { h.n++; const err = new Error('aborted'); err.name = 'AbortError'; falha(err) })
  const vpnH = cenario(0, (depois) => (depois ? { ok: true, ligou: true, saida: '' } : semMexer))
  const rh = await chamarApi(ctx, GET, { fetchFn: lenta, vpn: vpnH.vpn })
  ok('tempo esgotado também é falta de conexão: com a VPN fora, liga e repete uma vez (e só uma)', !rh.ok && h.n === 2 && vpnH.ordem.join(' ') === 'vpn-antes vpn-depois' && rh.texto.includes('Liguei a VPN'), `${h.n} | ${vpnH.ordem.join(' ')} | ${rh.texto}`)
}

rmSync(base, { recursive: true, force: true })
rmSync(dirBundle, { recursive: true, force: true })
console.log(`\n${falhas === 0 ? `OK — ${total} verificações` : `${falhas} FALHA(S) em ${total} verificações`}`)
process.exit(falhas === 0 ? 0 : 1)
