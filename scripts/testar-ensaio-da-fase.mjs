#!/usr/bin/env node
/**
 * TESTE SECO do ensaio de API depois da fase (ambiente por atividade, etapa 2, desenho de 15/11, decisão do Jean: o "meio-termo").
 *
 *   node scripts/testar-ensaio-da-fase.mjs
 *
 *  (1) a linha opcional `depois: MÉTODO rota → status` do comoProvar: leitura, forma, rotas do ensaio (ensaio: + depois:)
 *  (2) preview.json: `apiDoAmbiente` (onde a Api mora no preview e a rota do handoff), opcional
 *  (3) a sessão da Api do preview: obtida, reusada, renovada UMA vez, invalidada pelo reinício, e nunca impressa
 *  (4) o ensaio com ambiente e servidor falsos: não sobe, estoura o teto, 5xx, 4xx/2xx sem `depois:`, `depois:` bate ou não, rota nova só
 *      no `depois:`, sem ambiente declarado, conexão que cai, DELETE do `ensaio:` nunca chamado
 *  (5) o vermelho do ensaio entra na verificação como falha NOVA (julgar_fase recusa passou: true), e o verde não
 *  (6) o `chamar_api` da QA com o alvo no preview usa a sessão (e renova uma vez no 401); fora do preview nada muda
 *  (7) a fiação em arquiteta.ts, o plano (definir_fases/aprovar_plano) e a descrição
 * Nada aqui sobe preview de verdade: o ambiente é um registro em disco e o servidor da Api é um `http.createServer` local.
 */
import { buildSync } from 'esbuild'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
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
const dir = mkdtempSync(join(DIST_TESTE, 'ensaio-da-fase-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const T = await empacotar('src/main/agentes/ferramentas-triagem.ts', 'triagem.mjs')
const P = await empacotar('src/main/preview.ts', 'preview.mjs')
const S = await empacotar('src/main/sessaoDaApiDoPreview.ts', 'sessao.mjs')
const E = await empacotar('src/main/ensaioDaFase.ts', 'ensaio.mjs')
const TL = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'techlead.mjs')
const QA = await empacotar('src/main/agentes/ferramentas-qa.ts', 'qa.mjs')

const pastaNova = (nome) => {
  const p = join(dir, nome)
  mkdirSync(p, { recursive: true })
  return p
}
const lerTudo = (pasta) => {
  // todo texto gravado sob a pasta (para provar que o token nunca foi parar em arquivo nenhum além do cofre dele)
  const saida = {}
  const andar = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const c = join(d, e.name)
      if (e.isDirectory()) andar(c)
      else saida[c.slice(pasta.length + 1).replace(/\\/g, '/')] = readFileSync(c, 'utf8')
    }
  }
  andar(pasta)
  return saida
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(1) a linha opcional "depois:" do comoProvar')
{
  const cp = (...linhas) => linhas.join('\n')
  ok('lê "depois: PUT /clientes/623 → 422" (e a seta ASCII)', JSON.stringify(T.depoisDoComoProvar(cp('abra X', 'depois: PUT /clientes/623 → 422', '- depois: GET /a -> 200'))) === JSON.stringify([{ metodo: 'PUT', rota: '/clientes/623', status: 422 }, { metodo: 'GET', rota: '/a', status: 200 }]))
  ok('a linha NÃO é obrigatória: comoProvar sem ela não dá problema nenhum', T.problemasDeLinhaDepois([{ nome: 'f', comoProvar: 'ensaio: GET /clientes/623 → 200' }, { comoProvar: undefined }, {}]).length === 0)
  ok('linha bem formada: nenhum problema', T.problemasDeLinhaDepois([{ comoProvar: 'depois: PUT /clientes/623 → 422' }]).length === 0)
  const mal = T.problemasDeLinhaDepois([{ nome: 'cliente', comoProvar: 'depois: PUT /clientes/623 deve dar 422' }, { comoProvar: 'depois: FOO /x → 200' }], 3)
  ok('linha mal formada é recusada com a forma certa e o número da fase', mal.length === 2 && mal[0].includes('fase 3 ("cliente")') && mal[0].includes('depois: <MÉTODO> <rota> → <status>') && mal[1].includes('fase 4'), mal.join('\n'))
  ok('"depois:" com 5xx é recusado (5xx o ensaio já recusa sozinho)', T.problemasDeLinhaDepois([{ comoProvar: 'depois: GET /x → 500' }]).some((p) => p.includes('5xx')))
  ok('a mesma rota com dois status diferentes é recusada; com o mesmo status, não', T.problemasDeLinhaDepois([{ comoProvar: 'depois: GET /x → 200\ndepois: GET /x → 404' }]).length === 1 && T.problemasDeLinhaDepois([{ comoProvar: 'depois: GET /x → 200\ndepois: GET /x → 200' }]).length === 0)
  ok('"depois:" no meio de uma frase não é linha (só vale no começo da linha)', T.problemasDeLinhaDepois([{ comoProvar: 'o que vem depois: a tela abre' }]).length === 0 && T.depoisDoComoProvar('o que vem depois: GET /x → 200').length === 0)

  const rotas = T.rotasDoEnsaioDaFase(cp('ensaio: GET /clientes/623 → 200', 'ensaio: DELETE /clientes/9 → 204', 'ensaio: PUT /clientes/623 → 200', 'depois: PUT /clientes/623 → 422', 'depois: POST /clientes/novo → 201', 'ensaio: indisponível — VPN caída'))
  ok('as rotas do ensaio = as do ensaio: (só não quebrou) + as do depois: (status exato); a mesma rota vale uma vez, com o status do depois:', JSON.stringify(rotas) === JSON.stringify([{ metodo: 'GET', rota: '/clientes/623' }, { metodo: 'PUT', rota: '/clientes/623', esperado: 422 }, { metodo: 'POST', rota: '/clientes/novo', esperado: 201 }]), JSON.stringify(rotas))
  ok('DELETE do ensaio: fica fora (era o status de ANTES; chamar apagaria o registro que a QA ainda usa), mas DELETE do depois: entra', !rotas.some((r) => r.metodo === 'DELETE') && T.rotasDoEnsaioDaFase('depois: DELETE /clientes/9 → 204').length === 1)
  ok('rota só no depois: (rota nova, sem ensaio:) é testada', JSON.stringify(T.rotasDoEnsaioDaFase('depois: GET /clientes/busca → 200')) === JSON.stringify([{ metodo: 'GET', rota: '/clientes/busca', esperado: 200 }]))
  ok('sem linha nenhuma: nenhuma rota', T.rotasDoEnsaioDaFase('abra a tela e confira') .length === 0 && T.rotasDoEnsaioDaFase(undefined).length === 0)
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(2) preview.json: apiDoAmbiente é opcional')
{
  const projeto = pastaNova('proj-config')
  mkdirSync(join(projeto, 'docs', '.IA', 'environment'), { recursive: true })
  const grava = (obj) => writeFileSync(join(projeto, 'docs', '.IA', 'environment', 'preview.json'), JSON.stringify(obj), 'utf8')
  grava({ comando: 'x' })
  ok('sem o campo, nenhuma chave nova', P.lerConfigPreview(projeto).apiDoAmbiente === undefined)
  grava({ comando: 'x', apiDoAmbiente: { base: '/api/v2/', handoff: 'auth/handoff' } })
  ok('com o campo: base e handoff, sem barras nas pontas', JSON.stringify(P.lerConfigPreview(projeto).apiDoAmbiente) === '{"base":"api/v2","handoff":"auth/handoff"}', JSON.stringify(P.lerConfigPreview(projeto)))
  grava({ comando: 'x', apiDoAmbiente: { base: 'api v1; rm -rf', handoff: 3 } })
  ok('valor torto (espaço, ponto-e-vírgula, número) é descartado', P.lerConfigPreview(projeto).apiDoAmbiente === undefined)
}

// ---------------------------------------------------------------------------------------------------------------------------------
// O servidor falso da Api do preview: handoff + rotas atrás de Bearer.
const estadoDoServidor = {
  handoffs: 0,
  modoDoHandoff: 'ok', // ok | 404 | semtoken | 500
  validos: new Set(),
  chamadas: [],
  corpos: [], // o corpo (JSON) de cada POST ao handoff, para provar que `cliente` só vai quando veio
  respostas: new Map(), // "GET /clientes/623" -> status
  semAutenticacao: new Set(), // rotas que respondem sem exigir Bearer
  entradas: 0,
  modoDaEntrada: 'ok', // ok | 502 | semcodigo | socodigo (contrato de 17/11: a base vem no caminho e o Location traz só codigo) (a entrada do modo ctrle: faz o login do suporte e redireciona com o handoff)
  codigosCtrle: new Set()
}
const SEGREDO_DO_CODIGO = 'demo:marcela'
const servidor = createServer((req, res) => {
  let corpo = ''
  req.on('data', (c) => (corpo += c))
  req.on('end', () => {
    const caminho = new URL(req.url, 'http://x').pathname.replace('/preview/ativ/api/v1', '')
    const json = (status, obj) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(obj))
    }
    if (req.method === 'GET' && new URL(req.url, 'http://x').pathname === '/preview/ativ/entrada/') {
      estadoDoServidor.entradas++
      if (estadoDoServidor.modoDaEntrada === '502') {
        res.writeHead(502, { 'content-type': 'text/plain' })
        return res.end('entrada do preview ctrle: login falhou')
      }
      const codigo = `cod-${estadoDoServidor.entradas}-uso-unico`
      estadoDoServidor.codigosCtrle.add(codigo)
      const destino = { semcodigo: '/preview/ativ/entrar', socodigo: `/preview/ativ/entrar?codigo=${codigo}` }[estadoDoServidor.modoDaEntrada]
      res.writeHead(302, { Location: destino ?? `/preview/ativ/entrar?cliente=rein&codigo=${codigo}` })
      return res.end()
    }
    if (req.method === 'POST' && caminho === '/sessao/handoff') {
      estadoDoServidor.handoffs++
      if (estadoDoServidor.modoDoHandoff === '404') return json(404, { message: 'nao existe' })
      if (estadoDoServidor.modoDoHandoff === '500') return json(500, { message: 'quebrou' })
      let b = {}
      try {
        b = JSON.parse(corpo)
      } catch {
        // corpo ruim
      }
      estadoDoServidor.corpos.push(b)
      // Sem `cliente` no corpo a Api da REIN tira a base do próprio ambiente: o falso aceita o código de uso único assim também
      const doCtrle = (b.cliente === 'rein' || b.cliente === undefined) && estadoDoServidor.codigosCtrle.delete(b.codigo) // uso único, como o código real
      if (!doCtrle && (b.cliente !== 'demo' || b.codigo !== SEGREDO_DO_CODIGO)) return json(422, { message: 'cliente/codigo' })
      if (estadoDoServidor.modoDoHandoff === 'semtoken') return json(201, { sessao: 'abc', usuario: { id: 1 } })
      const token = `tok-${estadoDoServidor.handoffs}-abcdefghij`
      estadoDoServidor.validos.add(token)
      return json(201, { token, expira_em: new Date(Date.now() + 30 * 60_000).toISOString() })
    }
    const rotulo = `${req.method} ${caminho}`
    estadoDoServidor.chamadas.push({ rotulo, auth: req.headers.authorization ?? null })
    const auth = req.headers.authorization ?? ''
    if (!estadoDoServidor.semAutenticacao.has(rotulo) && !(auth.startsWith('Bearer ') && estadoDoServidor.validos.has(auth.slice(7)))) return json(401, { message: 'Unauthenticated.' })
    json(estadoDoServidor.respostas.get(rotulo) ?? 404, { ok: true })
  })
})
await new Promise((ok2) => servidor.listen(0, '127.0.0.1', ok2))
const PORTA = servidor.address().port
const RAIZ = `http://127.0.0.1:${PORTA}/preview/ativ/`
const registrar = (pasta, estado = 'de-pe', extra = {}) =>
  writeFileSync(join(pasta, 'preview-ativo.json'), JSON.stringify({ url: RAIZ, entrada: `${RAIZ}entrar?cliente=demo&codigo=${SEGREDO_DO_CODIGO}`, login: 'preview', subidoEm: '2026-11-15T11:00:00.000Z', estado, em: 'x', ...extra }), 'utf8')
const zerar = () => {
  Object.assign(estadoDoServidor, { handoffs: 0, modoDoHandoff: 'ok', chamadas: [], corpos: [], entradas: 0, modoDaEntrada: 'ok' })
  estadoDoServidor.codigosCtrle.clear()
  estadoDoServidor.validos.clear()
  estadoDoServidor.respostas.clear()
  estadoDoServidor.semAutenticacao.clear()
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(3) a sessão da Api do preview: obtida, reusada, renovada uma vez, nunca impressa')
{
  zerar()
  const pasta = pastaNova('sessao')
  registrar(pasta)
  const r1 = await S.obterSessaoDoPreview(pasta)
  ok('obtida pelo handoff da entrada de demonstração (cliente e codigo da entrada)', r1.ok && r1.origem === 'nova' && r1.token === 'tok-1-abcdefghij' && estadoDoServidor.handoffs === 1, JSON.stringify(r1))
  const r2 = await S.obterSessaoDoPreview(pasta)
  ok('reusada: a segunda chamada não faz outro handoff', r2.ok && r2.origem === 'reusada' && r2.token === r1.token && estadoDoServidor.handoffs === 1, JSON.stringify(r2))
  ok('o token fica na pasta da atividade, num arquivo de ponto, fora de provas/', S.existeSessaoGuardada(pasta) && S.arquivoDaSessao(pasta).includes('.sessao-api-preview.json'))
  const guardada = JSON.parse(readFileSync(S.arquivoDaSessao(pasta), 'utf8'))
  ok('com validade (expiraEm, lida do expira_em da resposta) e atrelada ao ambiente que a emitiu', Date.parse(guardada.expiraEm) > Date.now() + 20 * 60_000 && guardada.doAmbienteDe === '2026-11-15T11:00:00.000Z' && guardada.raiz === RAIZ, JSON.stringify({ ...guardada, token: '…' }))

  const r3 = await S.obterSessaoDoPreview(pasta, { renovar: true })
  ok('renovar força o handoff de novo e devolve outro token', r3.ok && r3.origem === 'renovada' && r3.token !== r1.token && estadoDoServidor.handoffs === 2)

  registrar(pasta, 'de-pe', { subidoEm: '2026-11-15T12:00:00.000Z' })
  const r4 = await S.obterSessaoDoPreview(pasta)
  ok('o ambiente reiniciado (outro subidoEm) invalida a sessão guardada: o banco de demonstração foi recriado', r4.ok && r4.origem === 'nova' && estadoDoServidor.handoffs === 3)

  // vencida: a data de agora vai além da validade
  const r5 = await S.obterSessaoDoPreview(pasta, { agora: () => new Date(Date.now() + 40 * 60_000) })
  ok('vencida (validade passou): faz outro handoff', r5.ok && r5.origem === 'nova' && estadoDoServidor.handoffs === 4)

  // renovação no 401: o servidor esquece o token (como num reinício), a chamada recusa, renova uma vez e passa
  estadoDoServidor.respostas.set('GET /clientes/1', 200)
  estadoDoServidor.validos.clear()
  let usos = 0
  const c1 = await S.comSessaoDoPreview(pasta, {}, async (token) => {
    usos++
    const resp = await fetch(`${RAIZ}api/v1/clientes/1`, { headers: { Authorization: `Bearer ${token}` } })
    return { status: resp.status }
  })
  ok('401 → renova UMA vez e repete: passou', c1.ok && c1.resultado.status === 200 && c1.origem === 'renovada' && usos === 2, JSON.stringify(c1))
  // a Api recusa sempre: renova uma vez só e diz o motivo
  const antes = estadoDoServidor.handoffs
  usos = 0
  const c2 = await S.comSessaoDoPreview(pasta, {}, async () => {
    usos++
    return { status: 401 }
  })
  ok('se recusa de novo depois de renovar, para: UMA renovação só e o motivo dito', !c2.ok && usos === 2 && estadoDoServidor.handoffs === antes + 1 && /mesmo depois de renová-la uma vez/.test(c2.motivo), JSON.stringify(c2))

  // falhas do handoff, com o motivo e sem vazar
  const falha = async (modo, extra = {}) => {
    zerar()
    estadoDoServidor.modoDoHandoff = modo
    const p = pastaNova(`sessao-${modo}`)
    registrar(p, 'de-pe', extra)
    return S.obterSessaoDoPreview(p)
  }
  const f404 = await falha('404')
  ok('handoff 404: o motivo manda declarar apiDoAmbiente.handoff no preview.json', !f404.ok && f404.motivo.includes('404') && f404.motivo.includes('apiDoAmbiente.handoff'), JSON.stringify(f404))
  const f500 = await falha('500')
  ok('handoff 500: o motivo diz o status', !f500.ok && f500.motivo.includes('500'))
  const fsem = await falha('semtoken')
  ok('handoff que mudou de forma (sem token): o motivo diz que a forma mudou e lista só os NOMES dos campos', !fsem.ok && fsem.motivo.includes('forma mudou') && fsem.motivo.includes('sessao, usuario'), JSON.stringify(fsem))
  const pCaido = pastaNova('sessao-caiu')
  registrar(pCaido, 'reiniciando')
  const handoffsAntes = estadoDoServidor.handoffs
  const fcaido = await S.obterSessaoDoPreview(pCaido)
  ok('ambiente que não está de pé: sem handoff, com o estado no motivo', !fcaido.ok && fcaido.motivo.includes('reiniciando') && estadoDoServidor.handoffs === handoffsAntes)
  const pSemEntrada = pastaNova('sessao-sem-entrada')
  registrar(pSemEntrada, 'de-pe', { entrada: `${RAIZ}entrar` })
  ok('entrada sem cliente/codigo: não há handoff a fazer', !(await S.obterSessaoDoPreview(pSemEntrada)).ok)
  const pFora = pastaNova('sessao-sem-servidor')
  writeFileSync(join(pFora, 'preview-ativo.json'), JSON.stringify({ url: 'http://127.0.0.1:1/preview/x/', entrada: `http://127.0.0.1:1/preview/x/entrar?cliente=demo&codigo=${SEGREDO_DO_CODIGO}`, login: 'preview', subidoEm: 'x', estado: 'de-pe' }), 'utf8')
  const fconex = await S.obterSessaoDoPreview(pFora)
  ok('servidor que não responde: o motivo diz que a conexão falhou', !fconex.ok && /conexão falhou|não respondeu/.test(fconex.motivo))

  const motivos = [f404, f500, fsem, fcaido, fconex].map((f) => f.motivo).join('\n')
  ok('nenhum motivo traz o código do handoff nem token', !motivos.includes(SEGREDO_DO_CODIGO) && !/tok-\d/.test(motivos), motivos)
  ok('urlDaApiDoAmbiente: base padrão api/v1, sem repetir a base se a rota já a traz', S.urlDaApiDoAmbiente(RAIZ, undefined, '/clientes/1') === `${RAIZ}api/v1/clientes/1` && S.urlDaApiDoAmbiente(RAIZ, undefined, '/api/v1/clientes/1?a=1') === `${RAIZ}api/v1/clientes/1?a=1` && S.urlDaApiDoAmbiente(RAIZ, { base: 'api/v2' }, 'https://h/clientes/1') === `${RAIZ}api/v2/clientes/1`)
  ok('o código do handoff nem o token vão parar em arquivo nenhum além do cofre da sessão', Object.entries(lerTudo(pasta)).every(([nome, t]) => nome === '.sessao-api-preview.json' ? true : !t.includes(SEGREDO_DO_CODIGO.split(':')[1]) || nome === 'preview-ativo.json'))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(4) o ensaio com ambiente e servidor falsos')
const subidaOk = async () => ({ ok: true, preview: {}, origens: [], reiniciado: true })
const rodar = (pasta, comoProvar, extra = {}) => E.rodarEnsaioDaFase({ pasta, comoProvar, reiniciar: subidaOk, ...extra })
const texto = (r) => (r.resultado?.linhas ?? []).join('\n')
{
  zerar()
  const pasta = pastaNova('ensaio-1')
  registrar(pasta)
  estadoDoServidor.respostas.set('GET /clientes/623', 200)
  estadoDoServidor.respostas.set('GET /clientes/9', 500)
  estadoDoServidor.respostas.set('GET /clientes/4', 404)

  const nao = await rodar(pasta, 'ensaio: GET /clientes/623 → 200', { reiniciar: async () => ({ ok: false, motivo: 'composer install falhou: sem rede' }) })
  ok('ambiente que não sobe = vermelho "o ambiente não subiu: <motivo>"', nao.verde === false && nao.resultado.codigo === 1 && texto(nao).includes('o ambiente não subiu: composer install falhou: sem rede') && estadoDoServidor.chamadas.length === 0, texto(nao))
  const lanca = await rodar(pasta, 'ensaio: GET /clientes/623 → 200', { reiniciar: async () => { throw new Error('boom') } })
  ok('subidor que lança também vira vermelho, não exceção', lanca.verde === false && texto(lanca).includes('o ambiente não subiu') && texto(lanca).includes('boom'))
  const teto = await rodar(pasta, 'ensaio: GET /clientes/623 → 200', { reiniciar: () => new Promise(() => {}), esperaMs: 60 })
  ok('subida que não termina no teto, sem estado de montagem no registro = vermelho "o ambiente não subiu" (não trava a fase)', teto.verde === false && texto(teto).includes('o ambiente não subiu') && texto(teto).includes('ainda estava montando'))
  // 15/11 (rodada 2 da REIN, item 1): no teto com o ambiente AINDA montando o ensaio é ADIADO, não vermelho (a 1ª subida levou 308 s para um teto de 180 s).
  const comoProvarTeto = 'ensaio: GET /clientes/623 → 200'
  const chamadasAntesDoAdiado = estadoDoServidor.chamadas.length
  for (const estadoMontando of ['subindo', 'reiniciando']) {
    registrar(pasta, estadoMontando, { jaFicouDePe: true })
    const adiado = await rodar(pasta, comoProvarTeto, { reiniciar: () => new Promise(() => {}), esperaMs: 60 })
    ok(`teto com o ambiente "${estadoMontando}": ADIADO (sem resultado, verde null, adiado true, nenhuma rota chamada)`, adiado.adiado === true && adiado.resultado === null && adiado.verde === null && adiado.rotas === 0 && estadoDoServidor.chamadas.length === chamadasAntesDoAdiado, JSON.stringify(adiado))
    ok(`...e a linha diz "ensaio adiado: o ambiente ainda estava montando" e que a entrega à QA exige o ambiente de pé`, adiado.linha.includes('ensaio adiado: o ambiente ainda estava montando') && adiado.linha.includes('a entrega à QA exige o ambiente de pé'), adiado.linha)
  }
  registrar(pasta, 'reiniciando', { jaFicouDePe: true })
  const subidaAcabouMasOutraVoltaCome = await rodar(pasta, comoProvarTeto)
  ok('subida que terminou ok mas o registro já voltou a "reiniciando" (outra volta): também adiado, não vermelho', subidaAcabouMasOutraVoltaCome.adiado === true && subidaAcabouMasOutraVoltaCome.resultado === null)
  registrar(pasta, 'caiu', { motivo: 'o contêiner morreu', jaFicouDePe: true })
  const tetoCaiu = await rodar(pasta, comoProvarTeto, { reiniciar: () => new Promise(() => {}), esperaMs: 60 })
  ok('teto com o ambiente "caiu": segue VERMELHO', tetoCaiu.verde === false && !tetoCaiu.adiado && tetoCaiu.resultado?.codigo === 1)
  registrar(pasta)
  registrar(pasta, 'caiu', { motivo: 'o contêiner morreu', jaFicouDePe: true })
  const caiu = await rodar(pasta, 'ensaio: GET /clientes/623 → 200')
  ok('subida "ok" mas o registro diz que caiu: vermelho com o estado e o motivo', caiu.verde === false && texto(caiu).includes('"caiu"') && texto(caiu).includes('o contêiner morreu'))
  registrar(pasta)

  // 15/11 (Onda 0, item 0.3): na PRIMEIRA subida da atividade (nunca ficou de pé) o ensaio adia NA HORA, sem esperar os 180 s do reinício rápido.
  const comoProvarPrimeira = 'ensaio: GET /clientes/623 → 200'
  const antesDaPrimeira = estadoDoServidor.chamadas.length
  for (const [rotulo, estado, extra] of [['subindo', 'subindo', {}], ['reiniciando sem nunca ter ficado de pé', 'reiniciando', {}], ['caiu do zero', 'caiu', { motivo: 'não ficou pronto em 12 min' }]]) {
    registrar(pasta, estado, extra)
    let pedidos = 0
    const t0 = Date.now()
    const primeira = await rodar(pasta, comoProvarPrimeira, { reiniciar: () => { pedidos++; return new Promise(() => {}) }, esperaMs: 5_000 })
    ok(`primeira subida (${rotulo}): adiado NA HORA, sem esperar o teto (${Date.now() - t0} ms de ${5_000})`, primeira.adiado === true && primeira.resultado === null && primeira.verde === null && primeira.rotas === 0 && Date.now() - t0 < 1_000 && estadoDoServidor.chamadas.length === antesDaPrimeira, JSON.stringify(primeira))
    ok(`...a linha diz o porquê: "ensaio adiado: o ambiente ainda está na primeira subida (banco); roda na próxima verificação"`, primeira.linha === 'ensaio adiado: o ambiente ainda está na primeira subida (banco); roda na próxima verificação', primeira.linha)
    ok(`...${estado === 'subindo' || estado === 'reiniciando' ? 'a subida que já anda não é pedida de novo' : 'e o ensaio pede a subida do zero em segundo plano'}`, pedidos === (estado === 'caiu' ? 1 : 0), `pedidos: ${pedidos}`)
  }
  // sem registro nenhum (o ensaio é o primeiro a mexer no ambiente): adia e pede a subida, para o ambiente nascer sobre o código da fase
  const pastaSem = pastaNova('ensaio-sem-registro')
  let pediu = 0
  const semRegistro = await rodar(pastaSem, comoProvarPrimeira, { reiniciar: () => { pediu++; return new Promise(() => {}) }, esperaMs: 5_000 })
  ok('sem registro (a primeira de todas): adiado na hora e a subida é pedida uma vez', semRegistro.adiado === true && pediu === 1)
  // o registro de antes do campo (de-pe sem jaFicouDePe) conta como "já esteve de pé": segue o caminho normal, com a espera do reinício
  registrar(pasta, 'de-pe')
  const antigo = await rodar(pasta, comoProvarPrimeira)
  ok('ambiente que já esteve de pé (inclusive o registro de antes do campo): NÃO adia na hora — segue o reinício e o ensaio roda', antigo.adiado !== true && antigo.verde === true && estadoDoServidor.chamadas.length > antesDaPrimeira, JSON.stringify(antigo))
  registrar(pasta)

  const r500 = await rodar(pasta, 'ensaio: GET /clientes/9 → 200')
  ok('rota do ensaio com 500 = vermelho', r500.verde === false && texto(r500).includes('GET /clientes/9: devolveu 500'), texto(r500))
  const r4xx = await rodar(pasta, 'ensaio: GET /clientes/4 → 200\nensaio: GET /clientes/623 → 200')
  ok('4xx e 2xx sem linha depois: = verde ("só não quebrou"), mesmo o 404 diferente do status do ensaio:', r4xx.verde === true && r4xx.resultado.codigo === 0 && texto(r4xx).includes('só não quebrou'), texto(r4xx))

  estadoDoServidor.respostas.set('PUT /clientes/623', 422)
  const dOk = await rodar(pasta, 'ensaio: GET /clientes/623 → 200\ndepois: PUT /clientes/623 → 422')
  ok('depois: PUT … → 422 com 422 = verde (e a rota do ensaio: também foi chamada)', dOk.verde === true && estadoDoServidor.chamadas.some((c) => c.rotulo === 'GET /clientes/623') && estadoDoServidor.chamadas.some((c) => c.rotulo === 'PUT /clientes/623'), texto(dOk))
  estadoDoServidor.respostas.set('PUT /clientes/623', 200)
  const dRuim = await rodar(pasta, 'depois: PUT /clientes/623 → 422')
  ok('depois: PUT … → 422 com 200 = vermelho "esperava 422, veio 200"', dRuim.verde === false && texto(dRuim).includes('PUT /clientes/623: esperava 422, veio 200'), texto(dRuim))
  ok('o vermelho do depois: resume em UMA linha para o diário', dRuim.linha.startsWith('ensaio de API: VERMELHO') && dRuim.linha.includes('esperava 422, veio 200'), dRuim.linha)

  estadoDoServidor.respostas.set('GET /clientes/busca', 200)
  const nova = await rodar(pasta, 'depois: GET /clientes/busca → 200')
  ok('rota nova que só existe na linha depois: (sem ensaio:) é testada', nova.verde === true && estadoDoServidor.chamadas.at(-1).rotulo === 'GET /clientes/busca', texto(nova))
  estadoDoServidor.respostas.delete('GET /clientes/busca')
  const novaFalta = await rodar(pasta, 'depois: GET /clientes/busca → 200')
  ok('...e se a fase não a criou (404), o depois: acusa', novaFalta.verde === false && texto(novaFalta).includes('esperava 200, veio 404'))

  const n0 = estadoDoServidor.chamadas.length
  const del = await rodar(pasta, 'ensaio: DELETE /clientes/623 → 204')
  ok('DELETE do ensaio: nunca é chamado (apagaria dado do preview); sem outra rota, nada a chamar', del.resultado === null && estadoDoServidor.chamadas.length === n0 && del.linha.includes('nenhuma rota a chamar'), del.linha)

  const semAmb = await rodar(pasta, 'ensaio: GET /clientes/623 → 200', { semEnsaio: 'o projeto não declara ambiente da atividade (preview.json): sem ambiente, sem ensaio', reiniciar: async () => { throw new Error('não era para reiniciar') } })
  ok('projeto sem ambiente declarado = sem ensaio, com uma linha dizendo isso (e nenhum reinício, nenhuma chamada)', semAmb.resultado === null && semAmb.verde === null && semAmb.linha.includes('sem ambiente, sem ensaio'), semAmb.linha)
  const semRotas = await rodar(pasta, 'abra a tela e confira', { reiniciar: async () => { throw new Error('não era para reiniciar') } })
  ok('comoProvar sem ensaio:/depois: = sem ensaio, sem reiniciar à toa', semRotas.resultado === null && semRotas.linha.includes('nenhuma rota a chamar'))
}
{
  // conexão que cai: o ambiente "de pé" no registro mas o servidor não atende
  const pasta = pastaNova('ensaio-conexao')
  writeFileSync(join(pasta, 'preview-ativo.json'), JSON.stringify({ url: 'http://127.0.0.1:1/preview/ativ/', entrada: `http://127.0.0.1:1/preview/ativ/entrar?cliente=demo&codigo=${SEGREDO_DO_CODIGO}`, login: 'preview', subidoEm: 'x', estado: 'de-pe' }), 'utf8')
  const r = await rodar(pasta, 'ensaio: GET /clientes/623 → 200')
  ok('conexão que falha com o ambiente de pé = vermelho', r.verde === false && texto(r).includes('o ambiente de pé não respondeu') && texto(r).includes('SEM sessão de Api'), texto(r))
}
{
  // a sessão no ensaio
  zerar()
  const pasta = pastaNova('ensaio-sessao')
  registrar(pasta)
  estadoDoServidor.respostas.set('GET /clientes/623', 200)
  estadoDoServidor.respostas.set('GET /clientes/624', 200)
  const r = await rodar(pasta, 'ensaio: GET /clientes/623 → 200\nensaio: GET /clientes/624 → 200')
  ok('as rotas autenticadas respondem com a sessão do handoff (Bearer), um handoff só para as duas', r.verde === true && estadoDoServidor.handoffs === 1 && estadoDoServidor.chamadas.every((c) => c.auth?.startsWith('Bearer tok-1-')), JSON.stringify(estadoDoServidor.chamadas))
  ok('o token nunca aparece nas linhas do ensaio nem na linha do diário', !texto(r).includes('tok-1-') && !r.linha.includes('tok-1-'))
  ok('o único arquivo com o token é o cofre .sessao-api-preview.json', Object.entries(lerTudo(pasta)).filter(([, t]) => t.includes('tok-1-')).map(([n]) => n).join() === '.sessao-api-preview.json')

  // renovação: o servidor esquece a sessão (reinício do banco de demonstração) entre as chamadas
  estadoDoServidor.validos.clear()
  const r2 = await rodar(pasta, 'ensaio: GET /clientes/623 → 200')
  ok('sessão que a Api esqueceu: renova uma vez e a rota passa', r2.verde === true && estadoDoServidor.handoffs === 2 && texto(r2).includes('sessão renovada uma vez'), texto(r2))

  // sem sessão (handoff 404): chama sem autenticação, diz isso; 401 não é "quebrou"
  zerar()
  estadoDoServidor.modoDoHandoff = '404'
  const pSem = pastaNova('ensaio-sem-sessao')
  registrar(pSem)
  const semSessao = await rodar(pSem, 'ensaio: GET /clientes/623 → 200')
  ok('handoff que não existe: o ensaio chama sem autenticação e AVISA (401 não é 5xx, não fica vermelho)', semSessao.verde === true && texto(semSessao).includes('SEM sessão de Api') && texto(semSessao).includes('→ 401'), texto(semSessao))
  const semSessaoDepois = await rodar(pSem, 'depois: PUT /clientes/623 → 422')
  ok('...e com depois: o status exato não dá para provar sem sessão: AVISO "não verificável sem sessão: <motivo>", não vermelho (401 não é defeito do código)', semSessaoDepois.verde === true && semSessaoDepois.resultado.codigo === 0 && texto(semSessaoDepois).includes('não verificável sem sessão: o handoff') && texto(semSessaoDepois).includes('veio 401, esperava 422') && !texto(semSessaoDepois).includes('esperava 422, veio 401') && semSessaoDepois.linha.includes('1 aviso'), texto(semSessaoDepois))
  estadoDoServidor.semAutenticacao.add('PUT /clientes/623')
  estadoDoServidor.respostas.set('PUT /clientes/623', 503)
  const semSessao5xx = await rodar(pSem, 'depois: PUT /clientes/623 → 422')
  ok('...mas 5xx sem sessão continua vermelho', semSessao5xx.verde === false && texto(semSessao5xx).includes('devolveu 503'), texto(semSessao5xx))
  estadoDoServidor.semAutenticacao.add('PUT /clientes/623')
  estadoDoServidor.respostas.set('PUT /clientes/623', 200)
  const semSessaoErrado = await rodar(pSem, 'depois: PUT /clientes/623 → 422')
  ok('...e status diferente de 401/403 sem sessão (200 em vez de 422) continua vermelho', semSessaoErrado.verde === false && texto(semSessaoErrado).includes('esperava 422, veio 200'), texto(semSessaoErrado))
  estadoDoServidor.respostas.set('PUT /clientes/623', 403)
  const semSessao403 = await rodar(pSem, 'depois: PUT /clientes/623 → 422')
  ok('...403 sem sessão também é aviso', semSessao403.verde === true && texto(semSessao403).includes('veio 403'), texto(semSessao403))
  estadoDoServidor.semAutenticacao.clear()
  estadoDoServidor.respostas.clear()
}

// ---------------------------------------------------------------------------------------------------------------------------------

console.log('\n(4b) a sessão no modo ctrle: a entrada do preview faz o login e redireciona com o handoff')
{
  zerar()
  const pasta = pastaNova('sessao-ctrle')
  registrar(pasta, 'de-pe', { entrada: `${RAIZ}entrada/` })
  estadoDoServidor.respostas.set('PUT /clientes/623', 422)
  const r1 = await S.obterSessaoDoPreview(pasta)
  ok('entrada sem cliente/codigo: GET na entrada (sem seguir o 302) e handoff com o que o Location trouxe', r1.ok && r1.origem === 'nova' && estadoDoServidor.entradas === 1 && estadoDoServidor.handoffs === 1, JSON.stringify(r1))
  const r2 = await S.obterSessaoDoPreview(pasta)
  ok('...reusada: nem a entrada nem o handoff de novo', r2.ok && r2.origem === 'reusada' && estadoDoServidor.entradas === 1 && estadoDoServidor.handoffs === 1)
  const r3 = await S.obterSessaoDoPreview(pasta, { renovar: true })
  ok('...renovar pede um código novo (uso único) e funciona', r3.ok && r3.origem === 'renovada' && estadoDoServidor.entradas === 2 && r3.token !== r1.token)
  const ens = await rodar(pasta, 'depois: PUT /clientes/623 → 422')
  ok('o ensaio no modo ctrle autentica: 422 de verdade, verde, sem aviso de sessão', ens.verde === true && !texto(ens).includes('SEM sessão') && estadoDoServidor.chamadas.some((c) => c.rotulo === 'PUT /clientes/623' && c.auth?.startsWith('Bearer ')), texto(ens))
  ok('o código do handoff e o token nunca aparecem no texto do ensaio nem nos arquivos além do cofre', !texto(ens).includes('cod-') && !texto(ens).includes('tok-') && Object.entries(lerTudo(pasta)).filter(([, t]) => /cod-\d|tok-\d/.test(t)).map(([n]) => n).join() === '.sessao-api-preview.json')

  zerar()
  const pFalha = pastaNova('sessao-ctrle-502')
  registrar(pFalha, 'de-pe', { entrada: `${RAIZ}entrada/` })
  estadoDoServidor.modoDaEntrada = '502'
  const f1 = await S.obterSessaoDoPreview(pFalha)
  ok('login do suporte que falha na entrada (502): sem sessão, com o status no motivo e sem corpo nem segredo', !f1.ok && f1.motivo.includes('502') && !f1.motivo.includes('login falhou') && estadoDoServidor.handoffs === 0, JSON.stringify(f1))
  estadoDoServidor.modoDaEntrada = 'semcodigo'
  const f2 = await S.obterSessaoDoPreview(pFalha)
  ok('entrada que redireciona sem cliente/codigo (login recusado, captcha): sem sessão, e motivo claro', !f2.ok && /o destino não traz codigo/.test(f2.motivo) && !/cliente/.test(f2.motivo) && estadoDoServidor.handoffs === 0, JSON.stringify(f2))
  const f3 = await rodar(pFalha, 'depois: PUT /clientes/623 → 422')
  ok('...e o ensaio vira AVISO com esse motivo, não vermelho', f3.verde === true && texto(f3).includes('não verificável sem sessão: a entrada do preview redirecionou'), texto(f3))
  registrar(pFalha, 'de-pe', { entrada: 'ftp://x/entrada/' })
  const f4 = await S.obterSessaoDoPreview(pFalha)
  ok('entrada que não é http(s): recusada sem chamada', !f4.ok && /http\(s\)/.test(f4.motivo))

  // Contrato de 17/11: a base vem no caminho e o Location do handoff traz SÓ `codigo`; `cliente` é opcional, `codigo` é obrigatório.
  zerar()
  const pSo = pastaNova('sessao-so-codigo')
  registrar(pSo, 'de-pe', { entrada: `${RAIZ}entrada/` })
  estadoDoServidor.modoDaEntrada = 'socodigo'
  const so1 = await S.obterSessaoDoPreview(pSo)
  ok('(a) Location só com codigo: a sessão abre e o corpo do POST leva só codigo', so1.ok && estadoDoServidor.corpos.length === 1 && Object.keys(estadoDoServidor.corpos[0]).join() === 'codigo', JSON.stringify([so1.ok, estadoDoServidor.corpos.map((c) => Object.keys(c))]))
  zerar()
  const pDois = pastaNova('sessao-cliente-e-codigo')
  registrar(pDois, 'de-pe', { entrada: `${RAIZ}entrada/` })
  const so2 = await S.obterSessaoDoPreview(pDois)
  ok('(b) Location com cliente e codigo: os dois vão no corpo', so2.ok && estadoDoServidor.corpos.length === 1 && estadoDoServidor.corpos[0].cliente === 'rein' && typeof estadoDoServidor.corpos[0].codigo === 'string', JSON.stringify(estadoDoServidor.corpos.map((c) => Object.keys(c))))
  zerar()
  const pSem = pastaNova('sessao-location-sem-codigo')
  registrar(pSem, 'de-pe', { entrada: `${RAIZ}entrada/` })
  estadoDoServidor.modoDaEntrada = 'semcodigo'
  const so3 = await S.obterSessaoDoPreview(pSem)
  ok('(c) Location sem codigo: falha dizendo que o destino não traz codigo, sem valor no texto', !so3.ok && so3.motivo.includes('o destino não traz codigo') && estadoDoServidor.handoffs === 0 && !/cod-|abc123/.test(so3.motivo), JSON.stringify(so3))
  zerar()
  estadoDoServidor.codigosCtrle.add('abc123')
  const pDireta = pastaNova('sessao-entrada-so-codigo')
  registrar(pDireta, 'de-pe', { entrada: `${RAIZ}entrar?codigo=abc123` })
  const so4 = await S.obterSessaoDoPreview(pDireta)
  ok('(d) entrada que já traz só codigo, sem redirecionar: funciona, sem passar pela entrada', so4.ok && estadoDoServidor.entradas === 0 && Object.keys(estadoDoServidor.corpos[0] ?? {}).join() === 'codigo', JSON.stringify(estadoDoServidor.corpos))
  zerar()
  const pDemo = pastaNova('sessao-demo-dois')
  registrar(pDemo)
  const so5 = await S.obterSessaoDoPreview(pDemo)
  ok('(e) fonte de demonstração com cliente e codigo: igual a antes, os dois no corpo', so5.ok && estadoDoServidor.corpos.length === 1 && estadoDoServidor.corpos[0].cliente === 'demo' && estadoDoServidor.corpos[0].codigo === SEGREDO_DO_CODIGO, JSON.stringify(estadoDoServidor.corpos.map((c) => Object.keys(c))))
}

console.log('\n(5) o vermelho do ensaio entra na verificação como falha NOVA')
{
  const pastaFases = pastaNova('verificacao')
  const verm = { comando: E.COMANDO_DO_ENSAIO, codigo: 1, linhas: ['1 de 1 rota com problema:', '  PUT /clientes/623: esperava 422, veio 200'], ms: 5 }
  const ver = { comando: E.COMANDO_DO_ENSAIO, codigo: 0, linhas: ['✓ ...'], ms: 5 }
  const lint = { comando: 'npm run lint', codigo: 0, linhas: [], ms: 1 }
  const baseDaFase = [{ ...lint }]
  const a = TL.fecharVerificacao(pastaFases, 1, baseDaFase, [lint, verm])
  ok('ensaio vermelho: nova_falha true (a base nunca tem o ensaio), listada em `novas`', a.verificacao.nova_falha === true && a.verificacao.novas?.some((n) => n.comando === E.COMANDO_DO_ENSAIO), JSON.stringify(a.verificacao))
  ok('o bloco devolve ao dev as linhas do ensaio e diz que julgar_fase não aceita passou: true', a.bloco.includes('Falha NOVA:') && a.bloco.includes('esperava 422, veio 200') && a.bloco.includes('julgar_fase não aceita passou: true'), a.bloco)
  const b = TL.fecharVerificacao(pastaFases, 2, baseDaFase, [lint, ver])
  ok('ensaio verde: sem falha nova', b.verificacao.nova_falha === false)
  const c = TL.fecharVerificacao(pastaFases, 3, [], [verm])
  ok('sem nenhum comando de verificação no projeto, o ensaio vermelho sozinho ainda é falha nova', c.verificacao.nova_falha === true)
  const d = TL.fecharVerificacao(pastaFases, 4, [], [verm])
  ok('numa tentativa seguinte a base continua sem o ensaio: continua falha nova até ele passar', d.verificacao.nova_falha === true)
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(5b) vermelho de AMBIENTE não é falha nova do dev (20/11: beco do julgar_fase)')
{
  zerar()
  const pasta = pastaNova('ensaio-ambiente')
  registrar(pasta)
  estadoDoServidor.respostas.set('GET /clientes/623', 200)
  const cp = 'ensaio: GET /clientes/623 → 200'
  // 20/11 (ajuste): a plataforma MEDE se o ambiente já esteve de pé nesta atividade (`jaFicouDePe`/`ultimaVezDePe` no registro, gravados quando ele fica de pé).
  registrar(pasta, 'de-pe', { jaFicouDePe: true, ultimaVezDePe: '2026-11-15T11:30:00.000Z' })
  const nao = await rodar(pasta, cp, { reiniciar: async () => ({ ok: false, motivo: 'composer install falhou: sem rede' }) })
  ok('já esteve de pé e com o código desta fase não sobe: falha NOVA do dev (sem `ambiente`), com a medida na mensagem', nao.verde === false && nao.ambiente === undefined && nao.resultado?.ambiente === undefined && nao.resultado.codigo === 1 && texto(nao).includes('antes desta fase o ambiente estava de pé (subido às 2026-11-15T11:30:00.000Z)') && texto(nao).includes('com o código desta fase ele não sobe') && texto(nao).includes('composer install falhou') && texto(nao).includes('preview.log') && texto(nao).includes('pedir_triagem'), JSON.stringify(nao))
  ok('...e a linha continua VERMELHO', nao.linha.startsWith('ensaio de API: VERMELHO'), nao.linha)
  const teto = await rodar(pasta, cp, { reiniciar: () => new Promise(() => {}), esperaMs: 60 })
  ok('teto estourado sem estar montando: de ambiente (não se sabe do código)', typeof teto.ambiente === 'string' && teto.ambiente.includes('ainda estava montando'), JSON.stringify(teto))
  registrar(pasta, 'caiu', { motivo: 'o contêiner morreu', jaFicouDePe: true })
  const caiu = await rodar(pasta, cp)
  ok('estado diferente de "de pé" depois da subida, mas que JÁ esteve de pé: falha do dev, com o estado e a medida', caiu.verde === false && caiu.ambiente === undefined && texto(caiu).includes('"caiu"') && texto(caiu).includes('antes desta fase o ambiente estava de pé'), JSON.stringify(caiu))
  // 28/11: já esteve de pé e a subida falha por causa do AMBIENTE (o `composer` ausente na imagem do contêiner): não culpa o dev, vai pelo vermelho de ambiente.
  registrar(pasta, 'de-pe', { jaFicouDePe: true, ultimaVezDePe: '2026-11-15T11:30:00.000Z' })
  const semComposer = await rodar(pasta, cp, { reiniciar: async () => ({ ok: false, motivo: 'o comando saiu (código 127) antes de ficar pronto: OCI runtime exec failed: exec: "composer": executable file not found in $PATH' }) })
  ok('(28/11) subida que falha por causa do AMBIENTE (falta `composer` no contêiner) depois de ter estado de pé: vermelho de ambiente, não falha nova do dev', semComposer.verde === false && typeof semComposer.ambiente === 'string' && semComposer.ambiente.includes('composer') && semComposer.resultado?.ambiente === semComposer.ambiente && semComposer.linha.includes('não rodou por ambiente') && !texto(semComposer).includes('com o código desta fase ele não sobe'), JSON.stringify(semComposer))
  // nunca esteve de pé (o pré-aquecimento falhou, 1ª subida que não completou): é ambiente — o ensaio adia, sem falha nenhuma
  registrar(pasta, 'caiu', { motivo: 'o pré-aquecimento falhou' })
  const nunca = await rodar(pasta, cp, { reiniciar: async () => ({ ok: false, motivo: 'sem rede' }) })
  ok('NUNCA esteve de pé nesta atividade: nada de falha do dev (ensaio adiado, sem resultado)', nunca.adiado === true && nunca.resultado === null && nunca.verde === null, JSON.stringify(nunca))
  registrar(pasta)
  // ambiente de pé e sessão aberta: 5xx e status errado seguem sendo do código
  estadoDoServidor.respostas.set('GET /clientes/9', 500)
  const c5xx = await rodar(pasta, 'ensaio: GET /clientes/9 → 200')
  ok('5xx com o ambiente de pé e a sessão aberta: falha do dev, SEM `ambiente`', c5xx.verde === false && c5xx.ambiente === undefined && c5xx.resultado.ambiente === undefined, JSON.stringify(c5xx))
  const cStatus = await rodar(pasta, 'depois: GET /clientes/623 → 422')
  ok('status diferente do esperado com sessão aberta: falha do dev, SEM `ambiente`', cStatus.verde === false && cStatus.ambiente === undefined, JSON.stringify(cStatus))
  // a sessão que a Api recusa mesmo renovada: a sessão da API está indisponível, e isso é do ambiente
  const so401 = (url, init) => (String(url).includes('/api/v1/clientes') ? Promise.resolve(new Response('{}', { status: 401 })) : fetch(url, init))
  const sessaoRecusada = await rodar(pasta, 'depois: GET /clientes/623 → 200', { fetchFn: so401 })
  ok('sessão recusada (401) mesmo renovada: vermelho de ambiente com o motivo da sessão', sessaoRecusada.verde === false && sessaoRecusada.ambiente?.includes('mesmo depois de renová-la'), JSON.stringify(sessaoRecusada))

  // a verificação da fase: ambiente não entra nas falhas novas e fica registrado na fase
  const pastaFases = pastaNova('verificacao-ambiente')
  const lint = { comando: 'npm run lint', codigo: 0, linhas: [], ms: 1 }
  const amb = { comando: E.COMANDO_DO_ENSAIO, codigo: 1, linhas: ['o ambiente não subiu: sem rede'], ms: 5, ambiente: 'o ambiente não subiu: sem rede' }
  const v = TL.fecharVerificacao(pastaFases, 1, [lint], [lint, amb])
  ok('ensaio de ambiente: nova_falha false, sem `novas`', v.verificacao.nova_falha === false && !v.verificacao.novas?.length, JSON.stringify(v.verificacao))
  ok('...registrado na fase: "ensaio não rodou por ambiente: <motivo>"', v.verificacao.ensaio_ambiente === 'o ambiente não subiu: sem rede', JSON.stringify(v.verificacao))
  ok('...o bloco avisa (não "Falha NOVA") e diz o que fazer: seguir; o critério de API fica para a QA ou pendência', !v.bloco.includes('Falha NOVA') && v.bloco.includes('ensaio não rodou por ambiente: o ambiente não subiu: sem rede') && v.bloco.includes("Siga") && v.bloco.includes('QA'), v.bloco)
  const subiu = { comando: E.COMANDO_DO_ENSAIO, codigo: 1, linhas: ['o ambiente não subiu: x', 'antes desta fase o ambiente estava de pé (subido às t)'], ms: 5 }
  const doDev = TL.fecharVerificacao(pastaFases, 3, [lint], [lint, subiu])
  ok('ensaio vermelho SEM `ambiente` (o ambiente já estava de pé e o código desta fase o derrubou): falha NOVA, julgar_fase recusa', doDev.verificacao.nova_falha === true && doDev.verificacao.ensaio_ambiente === undefined && doDev.bloco.includes('Falha NOVA:'), JSON.stringify(doDev.verificacao))
  const novoDeCodigo = TL.fecharVerificacao(pastaFases, 2, [lint], [lint, amb, { comando: 'npm run typecheck', codigo: 1, linhas: ['x'] }].slice(0, 2).concat([{ ...lint, comando: 'tsc', codigo: 1 }]), null)
  ok('ambiente + falha de código no mesmo pacote: só a de código é nova', novoDeCodigo.verificacao.nova_falha === true && novoDeCodigo.verificacao.novas.length === 1 && novoDeCodigo.verificacao.novas[0].comando === 'tsc', JSON.stringify(novoDeCodigo.verificacao))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(6) o chamar_api da QA com o alvo no preview usa a sessão')
{
  zerar()
  const atividade = pastaNova('qa-atividade')
  const proj = pastaNova('qa-proj')
  mkdirSync(join(proj, '.IA', 'environment'), { recursive: true })
  writeFileSync(join(proj, '.IA', 'environment', 'navegador.json'), JSON.stringify({ hosts: ['api.exemplo.test'], logins: {} }), 'utf8')
  const home = pastaNova('qa-home')
  registrar(atividade)
  estadoDoServidor.respostas.set('GET /clientes/623', 200)
  let papel = 'qa'
  const ctx = { atividades: { obterAtiva: () => ({ pasta: atividade, slug: 'lab' }) }, papelAtual: () => ({ papel }), emitir: () => {}, home, apelido: 'lab', pastaDoProjeto: proj }
  const alvo = `${RAIZ.replace('http://', '')}`
  const deps = { hostsExtras: [alvo], sessaoDoPreview: (renovar) => S.obterSessaoDoPreview(atividade, { renovar }) }
  const url = `${RAIZ}api/v1/clientes/623`
  const r = await QA.chamarApi(ctx, { metodo: 'GET', url, esperar: { status: 200 } }, deps)
  ok('GET no preview, sem token escrito: vai com a sessão da plataforma e passa (era o C5 "não testável")', r.ok && r.texto.includes('→ 200') && r.texto.includes('sessão da Api do preview'), r.texto)
  ok('o valor da sessão nunca chega à resposta da QA', !r.texto.includes('tok-1-'))
  const provas = lerTudo(join(atividade, 'provas'))
  ok('...nem aos arquivos da prova (requisicao.json mostra o cabeçalho mascarado)', !Object.values(provas).some((t) => t.includes('tok-')) && Object.keys(provas).some((n) => n.endsWith('requisicao.json')), JSON.stringify(provas).slice(0, 400))

  // o servidor esquece a sessão: 401, renova uma vez, repete (duas pastas de prova)
  estadoDoServidor.validos.clear()
  const h0 = estadoDoServidor.handoffs
  const r2 = await QA.chamarApi(ctx, { metodo: 'GET', url, esperar: { status: 200 } }, deps)
  ok('401 com a sessão do preview: renova UMA vez e repete', r2.ok && estadoDoServidor.handoffs === h0 + 1 && r2.texto.includes('→ 200'), r2.texto)

  // o que a QA escreve vence; fora do preview nada muda
  const n = estadoDoServidor.chamadas.length
  await QA.chamarApi(ctx, { metodo: 'GET', url, cabecalhos: { Authorization: 'Bearer da-qa' } }, deps)
  ok('Authorization escrito pela QA não é trocado', estadoDoServidor.chamadas.at(-1).auth === 'Bearer da-qa' && estadoDoServidor.chamadas.length === n + 1)
  let pediu = 0
  const r3 = await QA.chamarApi(ctx, { metodo: 'GET', url: 'https://api.exemplo.test/v1/x' }, { hostsExtras: [alvo], sessaoDoPreview: async () => { pediu++; return { ok: false, motivo: 'x' } }, fetchFn: async () => new Response('{}', { status: 200 }) })
  ok('URL fora do preview: a sessão do preview não é pedida', pediu === 0 && r3.ok)
  const r4 = await QA.chamarApi(ctx, { metodo: 'GET', url }, { hostsExtras: [alvo], sessaoDoPreview: async () => ({ ok: false, motivo: 'o ambiente da atividade não está de pé (estado: caiu)' }) })
  ok('sem sessão possível: a chamada sai sem autenticação e a resposta diz o motivo', r4.texto.includes('sem sessão de Api no preview: o ambiente da atividade não está de pé') && r4.texto.includes('→ 401'), r4.texto)
  // 20/11: a dica "entre com credencial" é impossível no preview (a credencial é recusada lá): o 401 sem sessão diz a verdade e o motivo real.
  ok('(20/11) 401 no preview sem sessão: a nota diz que a sessão é da plataforma, traz o motivo e manda marcar nao-testavel-aqui — sem a dica da credencial', r4.texto.includes('A API pediu SESSÃO (401) no preview') && r4.texto.includes('aberta pela plataforma') && r4.texto.includes('o ambiente da atividade não está de pé (estado: caiu)') && r4.texto.includes('nao-testavel-aqui') && !r4.texto.includes('credencial: "<um login da ficha>"'), r4.texto)
  ok('(20/11) o motivo fica guardado para o veredito (a guarda cita o mesmo motivo)', QA.motivoDaSessaoDoPreview(atividade) === 'o ambiente da atividade não está de pé (estado: caiu)')
  const r4ok = await QA.chamarApi(ctx, { metodo: 'GET', url, esperar: { status: 200 } }, deps)
  ok('(20/11) quando a sessão do preview abre, o motivo guardado é esquecido', r4ok.ok && QA.motivoDaSessaoDoPreview(atividade) === undefined, r4ok.texto)
  const rFicha = await QA.chamarApi(ctx, { metodo: 'GET', url: 'https://api.exemplo.test/v1/x' }, { hostsExtras: [alvo], sessaoDoPreview: async () => ({ ok: false, motivo: 'x' }), fetchFn: async () => new Response('{}', { status: 401 }) })
  ok('(20/11) 401 em host da ficha (fora do preview) segue com a dica do login por credencial', rFicha.texto.includes('credencial: "<um login da ficha>"') && !rFicha.texto.includes('no preview'), rFicha.texto)
  const sem = await QA.chamarApi(ctx, { metodo: 'GET', url }, { hostsExtras: [alvo] })
  ok('sem a dependência (como era antes), o 401 continua dando a dica de entrar', sem.texto.includes('→ 401') && sem.texto.includes('A API pediu SESSÃO'), sem.texto)
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(7) a fiação: arquiteta.ts, o plano e a descrição')
{
  const arq = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
  ok('a verificação da fase começa o ensaio antes das áreas e o espera junto com os comandos (Promise.all)', arq.includes('const ensaioEmCurso = ensaioDaFaseDaVerificacao(opts, atividade, faseDoEnsaio)') && arq.includes('Promise.all([comandosEmCurso, ensaioEmCurso])'))
  ok('o resultado do ensaio entra na MESMA comparação (fecharVerificacao) que os comandos', arq.includes('...(ensaio.resultado ? [ensaio.resultado] : [])') && arq.includes("if (baseDaVerificacao || areasDaFase.length || ensaio.resultado)"))
  ok('o evento ensaio-da-fase e a linha no bloco do pacote (o diário e o techlead)', arq.includes("event: 'ensaio-da-fase'") && arq.includes('blocoVerificacao += `${blocoVerificacao'))
  ok('o reinício do ensaio é o do ciclo da etapa 1 (reiniciarDaFase) e o julgamento ok não reinicia de novo sobre a mesma árvore', arq.includes('ambienteDaSessao(opts).reiniciarDaFase(a)') && arq.includes('REINICIO_DA_VERIFICACAO.get(a.pasta) === fase.numero'))
  ok('o ensaio adiado vai ao evento com verde null e adiado true, e não entra como resultado (resultado null)', arq.includes('...(ensaio.adiado ? { adiado: true } : {})') && readFileSync(join(process.cwd(), 'src', 'main', 'ensaioDaFase.ts'), 'utf8').includes('verde: null, adiado: true'))
  ok('o chamar_api (a ferramenta e a fumaça) recebe a sessão do preview', (arq.match(/sessaoDoPreview: sessaoDaApiDoPreviewDe\(opts, ativa\)/g) ?? []).length === 2)
  ok('derrubar o ambiente apaga a sessão guardada', arq.includes('esquecerSessaoDoPreview(pasta)'))
  const plano = readFileSync(join(process.cwd(), 'src', 'main', 'agentes', 'ferramentas-plano.ts'), 'utf8')
  ok('definir_fases e aprovar_plano conferem a forma da linha depois: (recusa), sem exigi-la', plano.includes('problemasDeLinhaDepois(fases)') && plano.includes('recusas.push(...problemasDeLinhaDepois(a.fases))'))
  ok('acrescentar_fase também', arq.includes('problemasDeLinhaDepois(fases, proximo)'))
  const desc = readFileSync(join(process.cwd(), 'src', 'main', 'agentes', 'descricoes.ts'), 'utf8')
  ok('a descrição de definir_fases ganhou a frase da linha depois:', desc.includes('a linha opcional "depois: <MÉTODO> <rota> → <status>" fixa o status exato'))
}

await new Promise((r) => servidor.close(r))
console.log(`\n${total - falhas}/${total} verificações`)
process.exit(falhas ? 1 : 0)
