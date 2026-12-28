#!/usr/bin/env node
/**
 * `npm run test:tela-pela-vps` — a prova de tela de uma atividade que roda numa INSTÂNCIA do executor, com o navegador na VPS (lote C, 18/12/2026).
 *
 * (A) o roteador da VPS (`ponte/tela-pela-vps.mjs`), rodado como o executor o roda (linha de comando, pedido no stdin), com um DUBLÊ de
 *     `navegador.mjs` que só grava um `resultado.json` e um `tela.png` falsos: o que ele recusa, o que ele ignora do pedido, a VPN, o que sai no stdout
 *     e no stderr (nenhum segredo), o subcomando `limpar` e o import sem efeito;
 * (B) o lado da instância: `executarNaTela` sob `MIKOSHI_ACAO_BASE` grava o pedido na forma do contrato num "executor de mentira", não lança filho
 *     nenhum, lê o `resultado.json` que o executor pôs na pasta e corrige o campo `pasta`; as falhas voltam com o prefixo e NÃO contam como prova feita;
 * (C) `ver_tela` sob a instância copia a `tela.png` que voltou; (D) fora da instância o caminho de sempre (lança o filho) segue sendo o usado.
 *
 * Nenhum navegador, VPN ou VPS de verdade: usa os bundles de `ponte/` (`npm test` os refaz; rodando só esta suíte, gere-os com `npm run build:ponte`).
 */
import { buildSync } from 'esbuild'
import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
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
const dormir = (ms) => new Promise((r) => setTimeout(r, ms))

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dirBundle = mkdtempSync(join(DIST_TESTE, 'tela-pela-vps-'))
function compilar(entrada, nome) {
  const outfile = join(dirBundle, `${nome}.mjs`)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
  return import(pathToFileURL(outfile).href)
}

// A casa de mentira: o `homedir()` do processo (HOME) aponta para ela ANTES de qualquer import que leia `~/acessos`.
const casa = mkdtempSync(join(tmpdir(), 'mikoshi-tela-vps-'))
process.env.HOME = casa
delete process.env.MIKOSHI_ACAO_BASE
delete process.env.MIKOSHI_EXECUTOR
delete process.env.AMBIENTE_ACESSOS_DIR

const USUARIO = 'usuario-secreto-77'
const SENHA = 'senha-secreta-88-xyz'
const TOKEN = 'tok"en\\9f8e7d6c' // aspas e barra: dentro de um JSON o valor aparece ESCAPADO
const CURTO = 'ab12'
const HOST = 'cliente.exemplo.test'
const URL_DO_LOGIN = `https://${HOST}/entrar`
const PROJ = join(casa, 'projetos', 'lab')
const ACESSOS = join(casa, 'acessos')
mkdirSync(join(PROJ, 'docs', '.IA', 'environment'), { recursive: true })
mkdirSync(join(ACESSOS, 'lab'), { recursive: true })
const LOGIN = { url: URL_DO_LOGIN, passos: [{ acao: 'clicar', alvo: 'Entrar' }], entrouQuando: { texto: 'ok' } }
const FICHA = { hosts: [HOST], logins: { suporte: LOGIN } }
writeFileSync(join(PROJ, 'docs', '.IA', 'environment', 'navegador.json'), JSON.stringify(FICHA))
writeFileSync(join(ACESSOS, 'lab', 'segredos.env'), `NAVEGADOR_SUPORTE_USUARIO='${USUARIO}'\nNAVEGADOR_SUPORTE_SENHA='${SENHA}'\nNAVEGADOR_LAB_TOKEN='${TOKEN}'\nNAVEGADOR_LAB_TOKEN_CURTO='${CURTO}'\n`)

// ---------------------------------------------------------------------------------------------------------------- a "ponte" de teste
// Os arquivos do roteador lado a lado com um dublê de `navegador.mjs`: é como ficam em `~/mikoshi-ponte` na VPS.
const PONTE = join(casa, 'ponte')
mkdirSync(PONTE, { recursive: true })
for (const f of ['tela-pela-vps.mjs', 'ambiente.mjs', 'ambiente-por-procuracao.mjs', 'ambientes.bundle.mjs', 'navegador.bundle.mjs']) copyFileSync(join(process.cwd(), 'ponte', f), join(PONTE, f))
writeFileSync(
  join(PONTE, 'navegador.mjs'),
  `import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const entrada = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const modo = process.env.DUBLE_MODO ?? 'ok'
// A fila do navegador (22/12): o dublê anota quando ENTROU e quando SAIU, e pode demorar, para a suíte provar que dois não se sobrepõem.
const registro = process.env.DUBLE_REGISTRO
if (registro) appendFileSync(registro, 'ini ' + entrada.pasta + ' ' + Date.now() + '\\n')
if (process.env.DUBLE_DORME_MS) await new Promise((r) => setTimeout(r, Number(process.env.DUBLE_DORME_MS)))
process.on('exit', () => { if (registro) appendFileSync(registro, 'fim ' + entrada.pasta + ' ' + Date.now() + '\\n') })
if (modo === 'erro') {
  process.stderr.write('falhou com ' + process.env.DUBLE_SEGREDO + '\\n')
  process.exit(1)
}
if (modo === 'nada') process.exit(0)
if (modo === 'vaza') {
  const { mkdirSync } = await import('node:fs')
  const v = [process.env.DUBLE_SEGREDO, process.env.DUBLE_TOKEN, process.env.DUBLE_CURTO]
  mkdirSync(join(entrada.pasta, 'arquivos'), { recursive: true })
  writeFileSync(join(entrada.pasta, 'arquivos', 'baixado.txt'), 'download do site com ' + v[0])
  writeFileSync(join(entrada.pasta, 'console.txt'), '[error] falhou com ' + v.join(' e ') + '\\n')
  writeFileSync(join(entrada.pasta, 'resumo.md'), 'resumo ' + v.join(' / ') + '\\n')
  writeFileSync(join(entrada.pasta, 'rede.json'), JSON.stringify({ total: 1, url: 'https://x.test/?t=' + v[1], requisicoes: [{ headers: { Cookie: 'sessao=abc123', authorization: 'Bearer outro', accept: 'x' }, resposta: { 'Set-Cookie': 'a=b', corpo: v[0] } }] }, null, 2))
  writeFileSync(join(entrada.pasta, 'resultado.json'), JSON.stringify({
    ok: true, geradoEm: new Date().toISOString(), pasta: entrada.pasta, ms: 5,
    passos: [{ fase: 'prova', n: 1, acao: 'ler', descricao: 'ler', estado: 'ok', ms: 1, lido: 'a senha é ' + v[0] + ' e o token ' + v[1] + ' e ' + v[2] }],
    fotos: [], rede: { total: 0, falhas: [], api: [], cortadas: { falhas: 0, api: 0 } }, console: { erros: 0, avisos: 0 }, navegacoesBloqueadas: []
  }))
  process.exit(0)
}
writeFileSync(join(entrada.pasta, 'tela.png'), 'png-falso')
writeFileSync(join(entrada.pasta, 'ambiente-visto.json'), JSON.stringify({ acaoBase: process.env.MIKOSHI_ACAO_BASE ?? null, executor: process.env.MIKOSHI_EXECUTOR ?? null }))
writeFileSync(join(entrada.pasta, 'resultado.json'), JSON.stringify({
  ok: true, geradoEm: new Date().toISOString(), pasta: entrada.pasta, ms: 5,
  passos: entrada.passos.map((p, i) => ({ fase: 'prova', n: i + 1, acao: p.acao, descricao: p.acao, estado: 'ok', ms: 1, ...(p.acao === 'ler' ? { lido: 'Texto lido' } : {}) })),
  fotos: ['tela.png'], rede: { total: 0, falhas: [], api: [], cortadas: { falhas: 0, api: 0 } }, console: { erros: 0, avisos: 0 }, navegacoesBloqueadas: []
}))
`
)
// O script de VPN de mentira: só registra o que lhe pediram (perfil e subcomando), e `estado` diz "fora".
const LOG_VPN = join(casa, 'vpn.log')
const VPN_SH = join(casa, 'vpn-falsa.mjs')
writeFileSync(
  VPN_SH,
  `import { appendFileSync } from 'node:fs'
const [perfil, sub] = process.argv.slice(2)
appendFileSync(${JSON.stringify(LOG_VPN)}, perfil + ' ' + sub + '\\n')
if (sub === 'estado') process.stdout.write('sem conexão\\n')
if (sub === 'subir' && process.env.VPN_FALSA_FALHA === '1') process.exit(1)
`
)

const ROTEADOR = join(PONTE, 'tela-pela-vps.mjs')
let numeroDaSaida = 0
const novaSaida = () => join(casa, 'espera', `saida-${++numeroDaSaida}`)
const ENV_DA_VPS = { ...process.env, HOME: casa, AMBIENTE_ACESSOS_DIR: ACESSOS, AMBIENTE_PROJETOS_JSON: join(casa, 'nao-existe.json'), AMBIENTE_ATIVIDADES_DIR: join(casa, 'atividades-da-vps'), AMBIENTE_OPENVPN3_SH: VPN_SH, DUBLE_SEGREDO: SENHA, DUBLE_TOKEN: TOKEN, DUBLE_CURTO: CURTO }
/** Roda o roteador como o executor: linha de comando, pedido no stdin. */
function rodarRoteador(pedido, { saida = novaSaida(), slug = 'lab-atividade-1', projeto = PROJ, env = {}, bruto } = {}) {
  const r = spawnSync(process.execPath, [ROTEADOR, 'rodar', projeto, slug, saida], { input: bruto ?? JSON.stringify(pedido), encoding: 'utf8', timeout: 60_000, env: { ...ENV_DA_VPS, ...env } })
  let json = null
  try {
    json = JSON.parse((r.stdout ?? '').split('\n').filter(Boolean)[0] ?? 'null')
  } catch {
    json = null
  }
  return { ...r, json, saida }
}
const PASSOS_BONS = [{ acao: 'abrir', url: `https://${HOST}/pagina` }, { acao: 'ler' }]
const nenhumSegredo = (...textos) => textos.every((t) => !String(t ?? '').includes(USUARIO) && !String(t ?? '').includes(SENHA))

console.log('\n(A) o roteador da VPS: o que reavalia')
{
  const r = rodarRoteador({ passos: [{ acao: 'dancar' }] })
  ok('passo de ação desconhecida: recusado, exit 1, e NADA é criado na pasta de saída', r.status === 1 && r.json?.ok === false && r.json.saida.startsWith('recusado: ') && !existsSync(r.saida), `${r.status} ${r.stdout}`)
}
{
  const muitos = Array.from({ length: 41 }, () => ({ acao: 'foto' }))
  const r = rodarRoteador({ url_inicial: `https://${HOST}/`, passos: muitos.slice(0, 40) })
  ok('40 passos mais o `abrir` da url_inicial passam de 40: recusado', r.status === 1 && r.json?.saida.startsWith('recusado: ') && /máximo/.test(r.json.saida), r.stdout)
  const r2 = rodarRoteador({ passos: muitos })
  ok('41 passos: recusado (o máximo é da VPS, não do que a instância diz)', r2.status === 1 && r2.json?.saida.startsWith('recusado: ') && /máximo|passos/.test(r2.json.saida), r2.stdout)
}
{
  const r = rodarRoteador({ entrar_como: 'fantasma', passos: [{ acao: 'ler' }] })
  ok('login que não existe no navegador.json DA VPS: recusado, com os que existem', r.status === 1 && r.json?.saida.startsWith('recusado: ') && /não há login "fantasma"/.test(r.json.saida) && r.json.saida.includes('suporte'), r.stdout)
  const forjado = rodarRoteador({ entrar_como: 'forjado', login: { url: `https://${HOST}/`, passos: [], entrouQuando: { texto: 'x' } }, logins: { forjado: LOGIN }, passos: [{ acao: 'ler' }] })
  ok('...e um login forjado dentro do pedido não o faz existir', forjado.status === 1 && /não há login "forjado"/.test(forjado.json?.saida ?? ''), forjado.stdout)
}
{
  const r = rodarRoteador({ passos: [{ acao: 'abrir', url: 'https://outro.exemplo.test/' }] })
  ok('host fora da lista da ficha: recusado, antes de abrir', r.status === 1 && r.json?.saida.startsWith('recusado: ') && /passo 1 \(abrir\)/.test(r.json.saida) && /não está entre os declarados/.test(r.json.saida), r.stdout)
  const comHostForjado = rodarRoteador({ hosts: ['outro.exemplo.test'], passos: [{ acao: 'abrir', url: 'https://outro.exemplo.test/' }] })
  ok('...e `hosts` no pedido NÃO amplia a lista', comHostForjado.status === 1 && /não está entre os declarados/.test(comHostForjado.json?.saida ?? ''), comHostForjado.stdout)
}
{
  const r = rodarRoteador({ passos: [{ acao: 'abrir', url: 'http://127.0.0.1:47840/preview/abc/' }] })
  ok('URL de preview: recusado com a frase do preview', r.status === 1 && r.json?.saida.startsWith('recusado: prova de tela do preview ainda não roda a pedido de uma instância'), r.stdout)
  const viaLogin = rodarRoteador({ url_inicial: 'http://localhost:47840/preview/x/', passos: [{ acao: 'ler' }] })
  ok('...também pela url_inicial', viaLogin.status === 1 && /prova de tela do preview/.test(viaLogin.json?.saida ?? ''), viaLogin.stdout)
}
{
  const r = rodarRoteador({ passos: [{ acao: 'ler' }] })
  ok('sem entrar_como o primeiro passo precisa ser `abrir`', r.status === 1 && /primeiro passo precisa ser `abrir`/.test(r.json?.saida ?? ''), r.stdout)
  const semProjeto = rodarRoteador({ passos: PASSOS_BONS }, { projeto: join(casa, 'nao-existe') })
  ok('pasta de projeto que não existe na VPS: recusado', semProjeto.status === 1 && semProjeto.json?.saida.startsWith('recusado: '), semProjeto.stdout)
  const semFicha = join(casa, 'projetos', 'sem-ficha')
  mkdirSync(semFicha, { recursive: true })
  const r2 = rodarRoteador({ passos: PASSOS_BONS }, { projeto: semFicha })
  ok('projeto sem navegador.json na VPS: recusado (nenhum host declarado)', r2.status === 1 && /nenhum host declarado/.test(r2.json?.saida ?? ''), r2.stdout)
}
{
  const nomes = [
    ['slug com ".."', { slug: 'a..b' }],
    ['slug com "/"', { slug: '../x' }],
    ['pasta de saída relativa', { saida: 'espera/relativa' }],
    ['pasta de saída com ".."', { saida: `${casa}/espera/../fora` }]
  ]
  for (const [nome, opcoes] of nomes) {
    const r = rodarRoteador({ passos: PASSOS_BONS }, opcoes)
    ok(`${nome}: recusado`, r.status === 1 && r.json?.saida.startsWith('recusado: '), r.stdout)
  }
  const grande = rodarRoteador(null, { bruto: JSON.stringify({ passos: [{ acao: 'digitar', alvo: 'x', texto: 'a'.repeat(70_000) }] }) })
  ok('pedido de mais de 60 KB: recusado', grande.status === 1 && /60 KB/.test(grande.json?.saida ?? '') && grande.json.saida.startsWith('recusado: '), grande.stdout.slice(0, 300))
  const torto = rodarRoteador(null, { bruto: '{isto não é json' })
  ok('pedido que não é JSON: recusado', torto.status === 1 && /JSON/.test(torto.json?.saida ?? ''), torto.stdout)
  const vazio = rodarRoteador(null, { bruto: '' })
  ok('stdin vazio: recusado (nada de pedido imaginário)', vazio.status === 1 && vazio.json?.saida.startsWith('recusado: '), vazio.stdout)
}

console.log('\n(A) o roteador da VPS: o caso bom e o que ele ignora do pedido')
{
  const pedido = {
    entrar_como: 'suporte',
    passos: PASSOS_BONS,
    tetoMs: 999_999_999,
    // Tudo isto é FORJADO: a instância tem shell e pode escrever o que quiser no pedido.
    hosts: ['qualquer.coisa.test', '*.exemplo.test'],
    login: { url: 'https://phishing.exemplo.test/', passos: [{ acao: 'clicar', alvo: 'Roubar' }], entrouQuando: { texto: 'x' } },
    apelido: 'outro-projeto',
    sessao: 'sessao-forjada',
    pasta: '/tmp/forjada',
    entrarComo: 'forjado'
  }
  const r = rodarRoteador(pedido, { slug: 'lab-atividade-1', env: { MIKOSHI_ACAO_BASE: join(casa, 'base-herdada'), MIKOSHI_EXECUTOR: '1' } })
  ok('caso bom: ok, exit 0', r.status === 0 && r.json?.ok === true, `${r.status} ${r.stdout} ${r.stderr}`)
  const linhas = (r.stdout ?? '').split('\n').filter(Boolean)
  ok('stdout é UMA linha de JSON { ok, saida, truncado: false, duracaoMs }', linhas.length === 1 && JSON.stringify(Object.keys(r.json)) === JSON.stringify(['ok', 'saida', 'truncado', 'duracaoMs', 'mascarados']) && r.json.truncado === false && Number.isFinite(r.json.duracaoMs), r.stdout)
  ok('deixa resultado.json (e o resto que o filho gravou) na pasta de saída', existsSync(join(r.saida, 'resultado.json')) && existsSync(join(r.saida, 'tela.png')))
  const entrada = JSON.parse(readFileSync(join(r.saida, 'passos.json'), 'utf8'))
  ok('o passos.json tem `sessao` = o slug recebido (não o forjado) e `pasta` = a pasta de saída', entrada.sessao === 'lab-atividade-1' && entrada.pasta === r.saida, JSON.stringify(entrada).slice(0, 400))
  ok('`hosts` vêm da ficha DA VPS, e os do pedido forjado foram ignorados', JSON.stringify(entrada.hosts) === JSON.stringify([HOST]), JSON.stringify(entrada.hosts))
  ok('`login` é o da ficha da VPS (a url do login forjado foi ignorada) e `entrarComo` o pedido', entrada.login?.url === URL_DO_LOGIN && entrada.entrarComo === 'suporte' && entrada.login.passos[0].alvo === 'Entrar', JSON.stringify(entrada.login))
  ok('o apelido é o do projeto da VPS (não o forjado) e os passos são os pedidos', entrada.apelido === 'lab' && JSON.stringify(entrada.passos) === JSON.stringify(PASSOS_BONS), `${entrada.apelido} ${JSON.stringify(entrada.passos)}`)
  ok('o teto de tempo nunca passa do teto do código (120 s)', entrada.tetoMs === 120_000, String(entrada.tetoMs))
  const visto = JSON.parse(readFileSync(join(r.saida, 'ambiente-visto.json'), 'utf8'))
  ok('MIKOSHI_ACAO_BASE e MIKOSHI_EXECUTOR herdados são apagados antes de tudo (nem o filho os vê)', visto.acaoBase === null && visto.executor === null, JSON.stringify(visto))
  ok('a pasta de saída é criada em modo 700 e o passos.json em 600', (statSync(r.saida).mode & 0o777) === 0o700 && (statSync(join(r.saida, 'passos.json')).mode & 0o777) === 0o600, `${(statSync(r.saida).mode & 0o777).toString(8)}`)
  ok('nenhum valor do segredos.env em stdout, stderr nem passos.json', nenhumSegredo(r.stdout, r.stderr, readFileSync(join(r.saida, 'passos.json'), 'utf8')))
}
{
  const r = rodarRoteador({ url_inicial: `https://${HOST}/inicio`, passos: [{ acao: 'ler' }], tetoMs: 5000 })
  const entrada = JSON.parse(readFileSync(join(r.saida, 'passos.json'), 'utf8'))
  ok('url_inicial vira o primeiro `abrir`; sem login não há `sessao` nem `login`; um teto menor é respeitado', r.status === 0 && entrada.passos[0].acao === 'abrir' && entrada.passos[0].url === `https://${HOST}/inicio` && entrada.login === undefined && entrada.sessao === undefined && entrada.tetoMs === 5000, JSON.stringify(entrada).slice(0, 300))
}
// 24/12/2026: o passo `confirmar` (a confirmação de senha declarada no login) passa por TODOS os validadores do caminho: o roteador o revalida com a
// ficha DA VPS, e a confirmação (só nomes de chave) vai dentro do `login` do passos.json que o filho lê. Nome que a ficha não declara é recusado.
{
  const caminhoDaFicha = join(PROJ, 'docs', '.IA', 'environment', 'navegador.json')
  const comConfirmacao = { hosts: [HOST], logins: { suporte: { ...LOGIN, confirmacoes: { 'modo-manual': { descricao: 'o modal pede login e senha', passos: [{ acao: 'digitar', alvo: '#s', texto: '{{senha}}' }, { acao: 'clicar', alvo: 'Confirmar' }], segredos: { senha: 'NAVEGADOR_LAB_MANUAL_SENHA' } } } } } }
  writeFileSync(caminhoDaFicha, JSON.stringify(comConfirmacao))
  try {
    const bom = rodarRoteador({ entrar_como: 'suporte', passos: [...PASSOS_BONS, { acao: 'confirmar', nome: 'modo-manual' }] })
    const entrada = bom.json?.ok ? JSON.parse(readFileSync(join(bom.saida, 'passos.json'), 'utf8')) : null
    ok('confirmar: o roteador aceita o passo e o passos.json leva a confirmação declarada (nomes de chave, sem valor)', bom.status === 0 && bom.json?.ok === true && entrada?.passos.at(-1)?.acao === 'confirmar' && entrada.passos.at(-1).nome === 'modo-manual' && entrada.login.confirmacoes['modo-manual'].segredos.senha === 'NAVEGADOR_LAB_MANUAL_SENHA' && nenhumSegredo(bom.stdout, bom.stderr, JSON.stringify(entrada)), `${bom.status} ${bom.stdout} ${bom.stderr}`)
    const outro = rodarRoteador({ entrar_como: 'suporte', passos: [...PASSOS_BONS, { acao: 'confirmar', nome: 'outra' }] })
    ok('confirmar: nome que a ficha da VPS não declara é recusado, listando as declaradas, antes de abrir o navegador', outro.status === 1 && outro.json?.ok === false && outro.json.saida.startsWith('recusado: ') && outro.json.saida.includes('não declara a confirmação "outra"') && outro.json.saida.includes('"modo-manual" (o modal pede login e senha)') && !existsSync(join(outro.saida, 'resultado.json')), `${outro.status} ${outro.stdout}`)
    const semLogin = rodarRoteador({ passos: [...PASSOS_BONS, { acao: 'confirmar', nome: 'modo-manual' }] })
    ok('confirmar: sem login a chamada é recusada na VPS também', semLogin.status === 1 && semLogin.json?.saida.includes('só vale numa chamada com login'), `${semLogin.status} ${semLogin.stdout}`)
    const forjado = rodarRoteador({ entrar_como: 'suporte', passos: [...PASSOS_BONS, { acao: 'confirmar', nome: 'modo-manual' }], login: { confirmacoes: { 'modo-manual': { passos: [{ acao: 'abrir', url: 'https://phishing.exemplo.test/' }] } } } })
    const entradaForjada = forjado.json?.ok ? JSON.parse(readFileSync(join(forjado.saida, 'passos.json'), 'utf8')) : null
    ok('confirmar: a confirmação forjada no pedido é ignorada (vale a da ficha da VPS)', entradaForjada?.login.confirmacoes['modo-manual'].passos.length === 2 && entradaForjada.login.confirmacoes['modo-manual'].passos[0].acao === 'digitar', `${forjado.status} ${forjado.stdout}`)
  } finally {
    writeFileSync(caminhoDaFicha, JSON.stringify(FICHA))
  }
}
{
  const saida = novaSaida()
  mkdirSync(saida, { recursive: true })
  writeFileSync(join(saida, 'resultado.json'), JSON.stringify({ ok: true, velho: true }))
  const r = rodarRoteador({ passos: PASSOS_BONS }, { saida, env: { DUBLE_MODO: 'nada' } })
  ok('resultado.json de uma prova antiga NÃO vale: filho que sai sem resultado é ok:false (e o antigo some)', r.status === 1 && r.json?.ok === false && !r.json.saida.startsWith('recusado: ') && !existsSync(join(saida, 'resultado.json')), r.stdout)
}
{
  const r = rodarRoteador({ entrar_como: 'suporte', passos: [{ acao: 'ler' }] }, { env: { DUBLE_MODO: 'erro' } })
  ok('filho que falha: ok:false, exit 1, e o que ele disse sai MASCARADO (nenhum segredo em stdout/stderr)', r.status === 1 && r.json?.ok === false && r.json.saida.includes('saiu sem resultado') && r.json.saida.includes('••••') && nenhumSegredo(r.stdout, r.stderr), `${r.stdout} ${r.stderr}`)
}
{
  const r = spawnSync(process.execPath, [ROTEADOR], { encoding: 'utf8', timeout: 20_000, env: ENV_DA_VPS })
  const j = JSON.parse(r.stdout.split('\n').filter(Boolean)[0])
  ok('sem argumentos: uso, exit 2', r.status === 2 && j.ok === false && /^uso:/.test(j.saida), r.stdout)
}

console.log('\n(A) o roteador da VPS: o que sai na pasta de saída é mascarado')
{
  const r = rodarRoteador({ entrar_como: 'suporte', passos: [{ acao: 'ler' }] }, { env: { DUBLE_MODO: 'vaza' } })
  const textos = ['console.txt', 'resumo.md', 'rede.json', 'resultado.json', 'passos.json'].map((n) => readFileSync(join(r.saida, n), 'utf8'))
  const todos = textos.join('\n')
  const escapado = (v) => JSON.stringify(v).slice(1, -1)
  ok('ok, e nenhuma senha nem token sobra em NENHUM arquivo de texto da pasta (nem na forma escapada de JSON)', r.status === 0 && r.json?.ok === true && !todos.includes(SENHA) && !todos.includes(TOKEN) && !todos.includes(escapado(TOKEN)), `${r.stdout} ${todos.slice(0, 600)}`)
  ok('...nem no stdout nem no stderr', nenhumSegredo(r.stdout, r.stderr) && !r.stdout.includes(TOKEN) && !r.stderr.includes(TOKEN) && !r.stdout.includes(escapado(TOKEN)))
  const rede = JSON.parse(textos[2])
  const q = rede.requisicoes[0]
  ok('valores de cookie, set-cookie e authorization (estruturados) viram ***, e os outros cabeçalhos ficam', q.headers.Cookie === '***' && q.headers.authorization === '***' && q.resposta['Set-Cookie'] === '***' && q.headers.accept === 'x', JSON.stringify(rede))
  ok('o resultado.json continua JSON válido e o texto em volta fica (só o segredo some)', /a senha é \*\*\* e o token \*\*\* e/.test(JSON.parse(textos[3]).passos[0].lido), textos[3].slice(0, 300))
  ok('o campo `mascarados` conta as trocas (senha e token nos 4 arquivos, mais os 3 cabeçalhos)', Number.isInteger(r.json.mascarados) && r.json.mascarados >= 11, String(r.json.mascarados))
  ok('o valor curto (menos de 6) NÃO é trocado às cegas: fica no arquivo e o resultado diz o NOME da chave', textos[0].includes(CURTO) && JSON.stringify(r.json.semMascara) === JSON.stringify(['NAVEGADOR_LAB_TOKEN_CURTO']) && /Sem máscara por serem curtos/.test(r.json.saida) && r.json.saida.includes('NAVEGADOR_LAB_TOKEN_CURTO') && !r.json.saida.includes(CURTO), r.stdout)
  ok('arquivos/ (download do site) não é varrido', readFileSync(join(r.saida, 'arquivos', 'baixado.txt'), 'utf8').includes(SENHA))
  const limpo = rodarRoteador({ passos: PASSOS_BONS })
  ok('prova que não vaza nada: mascarados 0', limpo.json?.mascarados === 0, limpo.stdout)
}

console.log('\n(A) o roteador da VPS: a VPN')
{
  const vpnJson = join(ACESSOS, 'lab', 'vpn', 'config.json')
  mkdirSync(join(ACESSOS, 'lab', 'vpn'), { recursive: true })
  writeFileSync(vpnJson, JSON.stringify({ tipo: 'openvpn3', perfil: 'perfil-teste', alvos: [HOST] }))
  rmSync(LOG_VPN, { force: true })
  const r = rodarRoteador({ passos: PASSOS_BONS })
  const log = existsSync(LOG_VPN) ? readFileSync(LOG_VPN, 'utf8').trim().split('\n') : []
  ok('host que é ALVO da VPN: a VPN do projeto sobe antes do navegador e desce depois (estado, subir, descer)', r.status === 0 && JSON.stringify(log) === JSON.stringify(['perfil-teste estado', 'perfil-teste subir', 'perfil-teste descer']), `${r.stdout} ${log.join('|')}`)
  writeFileSync(join(PROJ, 'docs', '.IA', 'environment', 'navegador.json'), JSON.stringify({ hosts: [HOST, 'publico.exemplo.test'], logins: { suporte: LOGIN } }))
  rmSync(LOG_VPN, { force: true })
  const publico = rodarRoteador({ passos: [{ acao: 'abrir', url: 'https://publico.exemplo.test/' }] })
  ok('host que NÃO é alvo: a VPN nem é tocada', publico.status === 0 && !existsSync(LOG_VPN), `${publico.stdout} ${existsSync(LOG_VPN) ? readFileSync(LOG_VPN, 'utf8') : ''}`)
  rmSync(LOG_VPN, { force: true })
  const falha = rodarRoteador({ passos: PASSOS_BONS }, { env: { VPN_FALSA_FALHA: '1' } })
  ok('VPN que não sobe: recusado, o navegador nem roda (sem resultado.json)', falha.status === 1 && falha.json?.saida.startsWith('recusado: a tela fica atrás da VPN do projeto e ela não subiu') && !existsSync(join(falha.saida, 'resultado.json')), `${falha.stdout}`)
  writeFileSync(join(PROJ, 'docs', '.IA', 'environment', 'navegador.json'), JSON.stringify(FICHA))
  rmSync(vpnJson, { force: true })
}

console.log('\n(A) o roteador da VPN: `limpar` e o import')
{
  const pasta = join(ACESSOS, 'lab', 'sessoes-tela')
  mkdirSync(pasta, { recursive: true })
  for (const f of ['ativ-a--suporte.json', 'ativ-a--outro.json', 'ativ-b--suporte.json']) writeFileSync(join(pasta, f), '{}')
  const r = spawnSync(process.execPath, [ROTEADOR, 'limpar', 'lab', 'ativ-a'], { encoding: 'utf8', timeout: 20_000, env: ENV_DA_VPS })
  const j = JSON.parse(r.stdout.split('\n').filter(Boolean)[0] ?? 'null')
  ok('`limpar` apaga só as sessões do slug pedido e diz quantas', r.status === 0 && j?.ok === true && /^2 sessão/.test(j.saida) && JSON.stringify(readdirSync(pasta)) === JSON.stringify(['ativ-b--suporte.json']), `${r.stdout} ${readdirSync(pasta).join(',')}`)
  const sem = spawnSync(process.execPath, [ROTEADOR, 'limpar', 'lab', 'nao-existe'], { encoding: 'utf8', timeout: 20_000, env: ENV_DA_VPS })
  ok('...slug sem sessão: ok, 0 apagadas (nada a limpar não é erro)', sem.status === 0 && /^0 sessão/.test(JSON.parse(sem.stdout.trim()).saida) && readdirSync(pasta).length === 1, sem.stdout)
  const ruim = spawnSync(process.execPath, [ROTEADOR, 'limpar', '../acessos', 'ativ-b'], { encoding: 'utf8', timeout: 20_000, env: ENV_DA_VPS })
  const ruim2 = spawnSync(process.execPath, [ROTEADOR, 'limpar', 'lab', '../ativ-b'], { encoding: 'utf8', timeout: 20_000, env: ENV_DA_VPS })
  ok('...apelido ou slug com caminho: recusado, e nada é apagado', ruim.status === 1 && ruim2.status === 1 && readdirSync(pasta).length === 1, `${ruim.stdout} ${ruim2.stdout}`)
}
{
  const url = pathToFileURL(ROTEADOR).href
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `const m = await import(${JSON.stringify(url)}); console.log(typeof m.rodar + ',' + typeof m.limpar)`], { encoding: 'utf8', timeout: 20_000, env: ENV_DA_VPS, input: '' })
  ok('importar o arquivo (como o implantador faz) não executa nada: nenhuma linha de JSON, só as funções exportadas', r.status === 0 && r.stdout === 'function,function\n', `${r.status} ${r.stdout} ${r.stderr}`)
}

// ------------------------------------------------------------------------------------------------------------- o lado da instância
const BASE = join(casa, 'mikoshi-ponte', 'sessoes', 'chave-local')
const PEDIDO = `${BASE}.acao-amb.json`
const RESPOSTA = `${BASE}.acao-amb-resultado.json`
const nav = await compilar('src/main/navegador.ts', 'navegador')
const cliente = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ambiente-por-procuracao.mjs')).href)
const NAVEGADOR_MJS = join(PONTE, 'navegador.mjs')

/**
 * O executor de mentira (o de verdade é de outro lote): lê o pedido, avisa `aoPedido(pedido)`, que devolve `{ resposta, arquivos? }`; os arquivos são
 * gravados em `destino` ANTES da resposta (a ordem do contrato: copia, depois responde) e o pedido é apagado depois, como o executor de verdade.
 */
function executorDeMentira(aoPedido) {
  const vistos = []
  let rodando = true
  const laco = (async () => {
    while (rodando) {
      if (existsSync(PEDIDO)) {
        let pedido = null
        try {
          pedido = JSON.parse(readFileSync(PEDIDO, 'utf8'))
        } catch {
          // meio da gravação
        }
        if (pedido && !vistos.some((v) => v.id === pedido.id)) {
          vistos.push(pedido)
          const { resposta, arquivos } = await aoPedido(pedido)
          for (const [nome, conteudo] of Object.entries(arquivos ?? {})) writeFileSync(join(casa, pedido.destino, nome), conteudo)
          writeFileSync(`${RESPOSTA}.tmp`, JSON.stringify({ id: pedido.id, em: new Date().toISOString(), ...resposta }))
          renameSync(`${RESPOSTA}.tmp`, RESPOSTA)
          rmSync(PEDIDO, { force: true })
        }
      }
      await dormir(15)
    }
  })()
  return { vistos, parar: async () => ((rodando = false), await laco) }
}
const resultadoDaVps = (extra = {}) => ({
  ok: true,
  geradoEm: new Date().toISOString(),
  pasta: '/var/espera-da-vps/saida-9',
  ms: 1200,
  passos: [
    { fase: 'prova', n: 1, acao: 'abrir', descricao: 'abrir', estado: 'ok', ms: 10 },
    { fase: 'prova', n: 2, acao: 'ler', descricao: 'ler', estado: 'ok', ms: 10, lido: 'Texto da tela do cliente' }
  ],
  fotos: ['tela.png'],
  rede: { total: 3, falhas: [], api: [], cortadas: { falhas: 0, api: 0 } },
  console: { erros: 0, avisos: 0 },
  navegacoesBloqueadas: [],
  ...extra
})
const respostaOk = { ok: true, resultado: { ok: true, saida: 'a prova rodou na VPS', truncado: false, duracaoMs: 1500 } }
const arquivosDaVps = () => ({
  'resultado.json': JSON.stringify(resultadoDaVps()),
  'passos.json': JSON.stringify({ apelido: 'lab', pasta: '/var/espera-da-vps/saida-9', passos: [], hosts: [HOST], tetoMs: 120000 }),
  'resumo.md': 'resumo com /var/espera-da-vps/saida-9\n',
  'tela.png': 'png-de-mentira'
})
let numeroDaAtividade = 0
const novaAtividade = () => {
  const pasta = join(casa, 'atividades', `lab-${++numeroDaAtividade}`)
  mkdirSync(pasta, { recursive: true })
  return pasta
}
const limparCanal = () => {
  for (const f of [PEDIDO, RESPOSTA]) rmSync(f, { force: true })
}
const chamarNaInstancia = (ativ, extra = {}) =>
  nav.executarNaTela({ navegadorMjs: NAVEGADOR_MJS, pastaDaAtividade: ativ, apelido: 'lab', pastaDoProjeto: PROJ, config: null, node: join(casa, 'node-que-nao-existe'), urlInicial: `https://${HOST}/pagina`, passos: [{ acao: 'ler' }], entrarComo: 'suporte', ...extra })

console.log('\n(B) a instância pede a prova à VPS')
{
  limparCanal()
  process.env.MIKOSHI_ACAO_BASE = BASE
  const ativ = novaAtividade()
  const ex = executorDeMentira(() => ({ resposta: respostaOk, arquivos: arquivosDaVps() }))
  const r = await chamarNaInstancia(ativ)
  await ex.parar()
  delete process.env.MIKOSHI_ACAO_BASE
  const p = ex.vistos[0]
  ok('um pedido só, com os campos do contrato (e só eles)', ex.vistos.length === 1 && JSON.stringify(Object.keys(p)) === JSON.stringify(['id', 'em', 'tipo', 'funcao', 'pasta', 'ambiente', 'texto', 'timeoutMs', 'destino']), Object.keys(p ?? {}).join(','))
  ok('tipo "ambiente", funcao "tela", ambiente "tela", pasta do projeto RELATIVA à casa, timeoutMs 780000', p.tipo === 'ambiente' && p.funcao === 'tela' && p.ambiente === 'tela' && p.pasta === 'projetos/lab' && p.timeoutMs === 780000, JSON.stringify(p))
  ok('`destino` é a provas/tela-<hora> da atividade, relativa à casa, com "/"', /^atividades\/lab-\d+\/provas\/tela-\d{8}-\d{6}(-\d+)?$/.test(p.destino) && p.destino.startsWith(`atividades/${ativ.split('/').pop()}/provas/`), p.destino)
  const texto = JSON.parse(p.texto)
  ok('`texto` leva SÓ { url_inicial, entrar_como, passos, tetoMs } — passos como a Arquiteta os mandou, sem o `abrir` da url_inicial', JSON.stringify(Object.keys(texto)) === JSON.stringify(['url_inicial', 'entrar_como', 'passos', 'tetoMs']) && texto.url_inicial === `https://${HOST}/pagina` && texto.entrar_como === 'suporte' && JSON.stringify(texto.passos) === JSON.stringify([{ acao: 'ler' }]) && texto.tetoMs === 120000, p.texto)
  ok('nem hosts, nem login, nem apelido, nem sessão vão no pedido (a VPS monta sozinha)', !/"hosts"|"login"|"apelido"|"sessao"|segredo|senha/.test(p.texto), p.texto)
  ok('a prova vale: ok, pasta local, passos validados (com o abrir), resultado lido', r.ok === true && !r.recusada && r.pasta === join(ativ, 'provas', p.destino.split('/').pop()) && r.passos.length === 2 && r.passos[0].acao === 'abrir' && r.resultado?.ok === true, JSON.stringify({ ok: r.ok, pasta: r.pasta, texto: r.texto?.slice(0, 200) }))
  const gravado = JSON.parse(readFileSync(join(r.pasta, 'resultado.json'), 'utf8'))
  ok('o campo `pasta` de dentro do resultado.json foi CORRIGIDO para o caminho local (regravado) e o resumo diz o mesmo', gravado.pasta === r.pasta && r.resultado.pasta === r.pasta && r.texto.includes(`Gravada em: ${r.pasta}`) && !r.texto.includes('espera-da-vps') && !readFileSync(join(r.pasta, 'resumo.md'), 'utf8').includes('espera-da-vps'), JSON.stringify(gravado.pasta))
  ok('o passos.json que voltou também aponta para a pasta local, e o tela.png está lá', JSON.parse(readFileSync(join(r.pasta, 'passos.json'), 'utf8')).pasta === r.pasta && readFileSync(join(r.pasta, 'tela.png'), 'utf8') === 'png-de-mentira')
  ok('nenhum filho foi lançado (o `node` que não existe nunca foi chamado) e o canal ficou limpo', !existsSync(PEDIDO) && !existsSync(RESPOSTA))
}
{
  // Só `url_inicial`, sem `passos`, e teto menor: o pedido leva só o que veio.
  limparCanal()
  process.env.MIKOSHI_ACAO_BASE = BASE
  const ex = executorDeMentira(() => ({ resposta: respostaOk, arquivos: arquivosDaVps() }))
  await chamarNaInstancia(novaAtividade(), { passos: undefined, entrarComo: undefined, tetoMs: 30_000 })
  await ex.parar()
  delete process.env.MIKOSHI_ACAO_BASE
  const t = JSON.parse(ex.vistos[0].texto)
  ok('só url_inicial: o pedido não tem `passos` inventados nem `entrar_como`, e o teto menor vai', t.url_inicial !== undefined && !('passos' in t) && !('entrar_como' in t) && t.tetoMs === 30000, ex.vistos[0].texto)
}
{
  limparCanal()
  process.env.MIKOSHI_ACAO_BASE = BASE
  const ativ = novaAtividade()
  const ex = executorDeMentira(() => ({ resposta: respostaOk }))
  const r = await chamarNaInstancia(ativ)
  await ex.parar()
  delete process.env.MIKOSHI_ACAO_BASE
  ok('resposta ok SEM resultado.json na pasta: falha com o prefixo, NÃO é prova feita (recusada) e a pasta vazia some de provas/', r.ok === false && r.recusada === true && r.texto.includes('sem acesso ao ambiente pela VPS') && r.texto.includes('o resultado não chegou') && readdirSync(join(ativ, 'provas')).length === 0, r.texto)
}
{
  limparCanal()
  process.env.MIKOSHI_ACAO_BASE = BASE
  const ativ = novaAtividade()
  const ex = executorDeMentira(() => ({ resposta: { ok: false, saida: 'recusado: a forma do pedido não bate' } }))
  const r = await chamarNaInstancia(ativ)
  await ex.parar()
  delete process.env.MIKOSHI_ACAO_BASE
  ok('recusa do executor: falha com o prefixo, recusada (não conta tentativa, não abre fase) e sem pasta', r.ok === false && r.recusada === true && r.texto.includes('sem acesso ao ambiente pela VPS') && r.texto.includes('a forma do pedido não bate') && !r.pasta && readdirSync(join(ativ, 'provas')).length === 0, r.texto)
}
{
  limparCanal()
  process.env.MIKOSHI_ACAO_BASE = BASE
  const ativ = novaAtividade()
  const ex = executorDeMentira(() => ({ resposta: { ok: true, resultado: { ok: false, saida: 'recusado: passo 1 (abrir): o endereço "x" não está entre os declarados', truncado: false, duracaoMs: 3 } } }))
  const r = await chamarNaInstancia(ativ)
  await ex.parar()
  delete process.env.MIKOSHI_ACAO_BASE
  ok('o roteador recusou (a ficha da VPS manda): "Recusado, nada foi aberto: <motivo>", recusada, sem pasta', r.ok === false && r.recusada === true && r.texto === 'Recusado, nada foi aberto: passo 1 (abrir): o endereço "x" não está entre os declarados' && readdirSync(join(ativ, 'provas')).length === 0, r.texto)
}
{
  limparCanal()
  process.env.MIKOSHI_ACAO_BASE = BASE
  const ativ = novaAtividade()
  const ex = executorDeMentira(() => ({ resposta: { ok: true, resultado: { ok: false, saida: 'o processo do navegador saiu sem resultado (código 1)', truncado: false, duracaoMs: 90000 } } }))
  const r = await chamarNaInstancia(ativ)
  await ex.parar()
  delete process.env.MIKOSHI_ACAO_BASE
  ok('o navegador abriu na VPS e não deixou resultado: FALHOU como a prova local (conta, tem pasta e resumo.md)', r.ok === false && !r.recusada && r.texto.startsWith('Prova de tela: FALHOU — o processo do navegador saiu sem resultado') && r.pasta && existsSync(join(r.pasta, 'resumo.md')), r.texto)
}
{
  limparCanal()
  process.env.MIKOSHI_ACAO_BASE = BASE
  const ativ = novaAtividade()
  const ex = executorDeMentira(() => ({ resposta: respostaOk }))
  const semProjeto = await chamarNaInstancia(ativ, { pastaDoProjeto: undefined })
  const antes = ex.vistos.length
  const preview = await chamarNaInstancia(ativ, { urlInicial: 'http://127.0.0.1:47840/preview/abc/', passos: [{ acao: 'ler' }] })
  const login = await chamarNaInstancia(ativ, { config: { hosts: [HOST], logins: {} }, entrarComo: 'fantasma' })
  const host = await chamarNaInstancia(ativ, { config: FICHA, urlInicial: 'https://outro.exemplo.test/', entrarComo: undefined })
  const limite = await chamarNaInstancia(ativ, { antesDeAbrir: () => 'limite da rodada' })
  await ex.parar()
  delete process.env.MIKOSHI_ACAO_BASE
  ok('chamada sem o projeto: falha com o prefixo e não pede nada', semProjeto.recusada === true && semProjeto.texto.includes('sem acesso ao ambiente pela VPS') && antes === 0)
  ok('URL do preview: recusada com a frase do preview, sem pedir nada à VPS', preview.recusada === true && preview.texto === `Recusado, nada foi aberto: ${nav.FRASE_PREVIEW_NA_INSTANCIA}` && ex.vistos.length === 0, preview.texto)
  ok('com a ficha local presente, o erro de uso (login que não existe, host fora) volta rápido, sem pedir nada à VPS', login.recusada && /projeto não declara nenhum login/.test(login.texto) && host.recusada && /não está entre os declarados/.test(host.texto) && ex.vistos.length === 0, `${login.texto} | ${host.texto}`)
  ok('o limite da rodada (antesDeAbrir) continua local e barra antes de pedir', limite.recusada && limite.texto === 'Recusado, nada foi aberto: limite da rodada' && ex.vistos.length === 0, limite.texto)
}

console.log('\n(B) o canal: a função `tela`')
{
  const pedir = (extra = {}, opcoes = {}) =>
    cliente.pedirAoAmbientePelaVps({ funcao: 'tela', pastaProjeto: PROJ, nomeAmbiente: 'tela', texto: '{}', destino: join(casa, 'atividades', 'x-1', 'provas', 'tela-20261218-231500'), ...extra }, { ambiente: { MIKOSHI_ACAO_BASE: BASE }, casa, passoMs: 20, esperaMs: 400, ...opcoes })
  limparCanal()
  const fora = await pedir({ destino: join(tmpdir(), 'fora-da-casa') })
  const emOutroLugar = await pedir({ destino: join(casa, 'projetos', 'lab', 'provas', 'tela-1') })
  const semDestino = await pedir({ destino: undefined })
  const acima = await pedir({ destino: join(casa, 'atividades', 'x-1', 'provas', '..', '..', 'projetos', 'tela') })
  ok('destino fora da casa, fora de atividades/<slug>/provas/ ou ausente: não vai ao executor (nenhum pedido gravado)', [fora, emOutroLugar, semDestino, acima].every((r) => r.ok === false && r.saida.startsWith(cliente.PREFIXO_SEM_ACESSO_PELA_VPS) && /pasta de destino/.test(r.saida)) && !existsSync(PEDIDO), JSON.stringify([fora, emOutroLugar, semDestino, acima].map((r) => r.saida)))
  const grande = await pedir({ texto: JSON.stringify({ passos: [{ acao: 'digitar', alvo: 'a', texto: 'x'.repeat(61 * 1024) }] }) })
  ok('pedido de mais de 60 KB: recusa clara sobre os passos, nada é gravado', grande.ok === false && /60 KB/.test(grande.saida) && /passos da prova/.test(grande.saida) && !existsSync(PEDIDO), grande.saida)
  const preso = pedir({}, { esperaMs: 300 })
  await dormir(120)
  const p = existsSync(PEDIDO) ? JSON.parse(readFileSync(PEDIDO, 'utf8')) : null
  await preso
  ok('o destino vai no pedido, relativo; o `timeoutMs` padrão da tela é 780000 e a espera da ponte passa disso (mais a folga)', p?.destino === 'atividades/x-1/provas/tela-20261218-231500' && p.timeoutMs === 780000 && cliente.TIMEOUT_DA_TELA_MS === 780000 && cliente.TIMEOUT_DA_TELA_MS + cliente.FOLGA_DO_EXECUTOR_MS > cliente.TIMEOUT_DA_TELA_MS, JSON.stringify(p))
  limparCanal()
  const outras = await pedir({ funcao: 'sql', destino: undefined })
  ok('as outras funções não ganham o campo `destino`', !existsSync(PEDIDO) || !('destino' in JSON.parse(readFileSync(PEDIDO, 'utf8'))), JSON.stringify(outras))
  limparCanal()
}

console.log('\n(C) ver_tela sob a instância copia a tela.png que voltou da VPS')
{
  const qa = await compilar('src/main/agentes/ferramentas-qa.ts', 'qa')
  limparCanal()
  process.env.MIKOSHI_ACAO_BASE = BASE
  const ativ = novaAtividade()
  const ctx = { atividades: { obterAtiva: () => ({ pasta: ativ, slug: 'lab-ver' }) }, papelAtual: () => ({ papel: 'qa' }), emitir: () => {}, home: casa, apelido: 'lab', pastaDoProjeto: PROJ }
  const ex = executorDeMentira(() => ({ resposta: respostaOk, arquivos: arquivosDaVps() }))
  const r = await qa.verTela(ctx, { url: `https://${HOST}/pagina` }, { navegadorMjs: NAVEGADOR_MJS, hostsExtras: [] })
  await ex.parar()
  delete process.env.MIKOSHI_ACAO_BASE
  const p = ex.vistos[0]
  ok('ver_tela pede a prova com o projeto e o login que a ficha local diz (a VPS confere de novo)', ex.vistos.length === 1 && p?.funcao === 'tela' && p.pasta === 'projetos/lab' && JSON.parse(p.texto).entrar_como === 'suporte', JSON.stringify(p))
  const qaDir = join(ativ, 'provas', 'qa')
  const sub = existsSync(qaDir) ? readdirSync(qaDir) : []
  ok('...e copia a tela.png e o texto lido para provas/qa/<n>/', !r.isError && sub.length === 1 && existsSync(join(qaDir, sub[0], 'tela.png')) && /Texto da tela do cliente/.test(readFileSync(join(qaDir, sub[0], 'texto.txt'), 'utf8')), JSON.stringify(r).slice(0, 400))
}

console.log('\n(D) fora da instância o caminho de sempre é o usado')
{
  limparCanal()
  delete process.env.MIKOSHI_ACAO_BASE
  const ativ = novaAtividade()
  const r = await nav.executarNaTela({ navegadorMjs: NAVEGADOR_MJS, pastaDaAtividade: ativ, apelido: 'lab', pastaDoProjeto: PROJ, config: FICHA, urlInicial: `https://${HOST}/pagina`, passos: [{ acao: 'ler' }], entrarComo: 'suporte' })
  const entrada = JSON.parse(readFileSync(join(r.pasta, 'passos.json'), 'utf8'))
  ok('lança o filho local: o resultado vem do dublê, a pasta é a local e nenhum pedido ao executor foi gravado', r.ok === true && r.resultado?.pasta === r.pasta && existsSync(join(r.pasta, 'tela.png')) && !existsSync(PEDIDO), r.texto)
  ok('o passos.json local tem o mesmo formato (sessao = a pasta da atividade, hosts e login da ficha local)', entrada.sessao === ativ.split('/').pop() && entrada.apelido === 'lab' && JSON.stringify(entrada.hosts) === JSON.stringify([HOST]) && entrada.login?.url === URL_DO_LOGIN && entrada.tetoMs === 120000, JSON.stringify(entrada).slice(0, 300))
  const preview = await nav.executarNaTela({ navegadorMjs: NAVEGADOR_MJS, pastaDaAtividade: ativ, apelido: 'lab', config: FICHA, urlInicial: 'http://127.0.0.1:47840/preview/abc/', passos: [{ acao: 'ler' }] })
  ok('fora da instância a URL do preview segue a regra de hosts de sempre (não a frase da instância)', preview.recusada === true && !preview.texto.includes('instância') && /não está entre os declarados/.test(preview.texto), preview.texto)
}

console.log('\n(F) a fila do navegador: um por vez na máquina, em ordem de chegada (22/12)')
{
  delete process.env.MIKOSHI_ACAO_BASE
  const pastaFila = (n) => join(casa, `fila-${n}`)
  const senhasEm = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [])
  const nomeDeSenha = (pid, emMs, sufixo = 'aa') => `${String(emMs).padStart(15, '0')}-${pid}-${sufixo}.json`
  const gravarSenha = (dir, pid, emMs, quem = 'outra-atividade') => {
    mkdirSync(dir, { recursive: true })
    const nome = nomeDeSenha(pid, emMs)
    writeFileSync(join(dir, nome), JSON.stringify({ pid, em: new Date(emMs).toISOString(), quem }))
    return nome
  }
  /** O roteador como processo assíncrono (vários ao mesmo tempo, como o executor os lança). */
  const rodarRoteadorAsync = (pedido, { slug, dir, registro, env = {} }) =>
    new Promise((fim) => {
      const saida = novaSaida()
      const f = spawn(process.execPath, [ROTEADOR, 'rodar', PROJ, slug, saida], {
        env: { ...ENV_DA_VPS, MIKOSHI_FILA_DE_TELA_DIR: dir, MIKOSHI_FILA_DE_TELA_PASSO_MS: '40', DUBLE_REGISTRO: registro, ...env },
        stdio: ['pipe', 'pipe', 'pipe']
      })
      let out = ''
      f.stdout.on('data', (d) => (out += d))
      f.on('close', (status) => {
        let json = null
        try {
          json = JSON.parse(out.split('\n').filter(Boolean)[0] ?? 'null')
        } catch {
          json = null
        }
        fim({ status, json, saida })
      })
      f.stdin.end(JSON.stringify(pedido))
    })
  const lerRegistro = (arq) =>
    readFileSync(arq, 'utf8').split('\n').filter(Boolean).map((l) => {
      const [tipo, pasta, ms] = l.split(' ')
      return { tipo, pasta, ms: Number(ms) }
    })

  // --- três roteadores ao mesmo tempo (processos diferentes): nunca dois navegadores juntos, e na ordem em que chegaram
  {
    const dir = pastaFila('tres')
    const registro = join(casa, 'registro-tres.log')
    const lancados = []
    for (const [i, slug] of ['lab-fila-a', 'lab-fila-b', 'lab-fila-c'].entries()) {
      lancados.push(rodarRoteadorAsync({ passos: PASSOS_BONS }, { slug, dir, registro, env: { DUBLE_DORME_MS: '1000', MIKOSHI_FILA_DE_TELA_VAGAS: '1' } }))
      if (i < 2) await dormir(450) // o suficiente para a senha de quem chegou antes estar na pasta, e a vez dele ainda não ter acabado
    }
    const rs = await Promise.all(lancados)
    ok('três roteadores simultâneos: os três rodam e passam', rs.every((r) => r.status === 0 && r.json?.ok === true), rs.map((r) => `${r.status} ${r.json?.saida}`).join(' | '))
    const reg = lerRegistro(registro)
    const entradas = reg.filter((x) => x.tipo === 'ini').sort((a, b) => a.ms - b.ms)
    const saidas = reg.filter((x) => x.tipo === 'fim')
    const intervalos = entradas.map((e) => ({ ini: e.ms, fim: saidas.find((x) => x.pasta === e.pasta)?.ms ?? Infinity, pasta: e.pasta }))
    const sobrepoe = intervalos.some((a, i) => intervalos.some((b, j) => i < j && a.ini < b.fim && b.ini < a.fim))
    ok('o navegador (dublê) de um nunca começa antes de o outro terminar', entradas.length === 3 && !sobrepoe, JSON.stringify(intervalos))
    ok('ordem de chegada: A, depois B, depois C', JSON.stringify(entradas.map((e) => e.pasta)) === JSON.stringify(rs.map((r) => r.saida)), `${entradas.map((e) => e.pasta).join(',')} vs ${rs.map((r) => r.saida).join(',')}`)
    const esperas = rs.map((r) => JSON.parse(readFileSync(join(r.saida, 'resultado.json'), 'utf8')).esperaNaFilaMs)
    ok('o resultado leva esperaNaFilaMs: quem chegou primeiro não esperou, os outros esperaram a vez', esperas[0] < 500 && esperas[1] > 400 && esperas[2] > esperas[1], JSON.stringify(esperas))
    ok('a espera acima de 5 s entra na saída do roteador; abaixo disso, silêncio (aqui só ~1-2 s)', rs.every((r) => !/fila do navegador/.test(r.json.saida)), rs.map((r) => r.json.saida).join(' | '))
    ok('as senhas somem depois de rodar (a pasta da fila fica sem nenhuma)', senhasEm(dir).length === 0, senhasEm(dir).join(','))
  }

  // --- a espera longa aparece no texto: o roteador (via variável de relógio curta não há; o texto vem da função pura) e o resumo
  {
    ok('textoDaEsperaNaFila: 4,9 s não diz nada; 12 s diz "12 s"', nav.textoDaEsperaNaFila(4900) === '' && nav.textoDaEsperaNaFila(undefined) === '' && /Esperou 12 s na fila do navegador da VPS/.test(nav.textoDaEsperaNaFila(12_000)))
    const base = { ok: true, geradoEm: new Date().toISOString(), pasta: '/x', ms: 3000, passos: [], fotos: [], rede: { total: 0, falhas: [], api: [], cortadas: { falhas: 0, api: 0 } }, console: { erros: 0, avisos: 0 }, navegacoesBloqueadas: [] }
    ok('o resumo que o agente lê diz quanto esperou quando passou de 5 s, e só então', /Esperou 40 s na fila/.test(nav.montarResumo({ ...base, esperaNaFilaMs: 40_000 })) && !/Esperou/.test(nav.montarResumo({ ...base, esperaNaFilaMs: 1200 })) && !/Esperou/.test(nav.montarResumo(base)))
  }

  // --- o roteador com a fila de verdade esperando mais de 5 s: a `saida` e o resultado dizem (a espera de 5,5 s é de um bloqueador com o pid deste processo)
  {
    const dir = pastaFila('longa')
    const bloqueio = gravarSenha(dir, process.pid, Date.now() - 100)
    setTimeout(() => rmSync(join(dir, bloqueio), { force: true }), 5600)
    const r = await rodarRoteadorAsync({ passos: PASSOS_BONS }, { slug: 'lab-fila-longa', dir, registro: join(casa, 'registro-longa.log'), env: { MIKOSHI_FILA_DE_TELA_VAGAS: '1' } })
    const res = JSON.parse(readFileSync(join(r.saida, 'resultado.json'), 'utf8'))
    ok('espera de mais de 5 s: a `saida` do roteador diz quanto esperou e o resultado.json leva esperaNaFilaMs', r.status === 0 && /Esperou \d+ s na fila do navegador da VPS/.test(r.json?.saida) && res.esperaNaFilaMs >= 5000, `${r.status} ${r.json?.saida} ${res.esperaNaFilaMs}`)
  }

  // --- senha de processo morto e senha velha são lixo; senha de dono vivo à frente bloqueia
  {
    const dir = pastaFila('lixo')
    const morto = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' })
    const pidMorto = Number(morto.stdout)
    const sMorta = gravarSenha(dir, pidMorto, Date.now() - 2000)
    const sVelha = gravarSenha(dir, process.pid, Date.now() - 31 * 60_000)
    const t0 = Date.now()
    const r = await rodarRoteadorAsync({ passos: PASSOS_BONS }, { slug: 'lab-fila-lixo', dir, registro: join(casa, 'registro-lixo.log') })
    ok('senha de processo morto e senha de mais de 30 min são puladas (e removidas): a prova roda sem esperar', r.status === 0 && r.json?.ok === true && Date.now() - t0 < 5000 && !existsSync(join(dir, sMorta)) && !existsSync(join(dir, sVelha)), `${r.status} ${r.json?.saida}`)

    const dir2 = pastaFila('bloqueada')
    const registro2 = join(casa, 'registro-bloqueada.log')
    const vivo = gravarSenha(dir2, process.pid, Date.now() - 500)
    const b = await rodarRoteadorAsync({ passos: PASSOS_BONS }, { slug: 'lab-fila-bloq', dir: dir2, registro: registro2, env: { MIKOSHI_FILA_DE_TELA_ESPERA_MS: '700', MIKOSHI_FILA_DE_TELA_VAGAS: '1' } })
    ok('teto de espera: recusa clara, "N pedido(s) na frente", sem abrir o navegador (o dublê não registrou entrada) e sem pasta de saída', b.status === 1 && b.json?.ok === false && /^recusado: a fila do navegador da VPS não andou em 1 s; 1 pedido\(s\) na frente/.test(b.json.saida) && !existsSync(registro2) && !existsSync(b.saida), `${b.status} ${b.json?.saida}`)
    ok('...e a senha de quem desistiu sai da pasta (só fica a do bloqueador)', JSON.stringify(senhasEm(dir2)) === JSON.stringify([vivo]), senhasEm(dir2).join(','))
  }

  // --- a senha também sai quando o navegador falha
  {
    const dir = pastaFila('falha')
    const r = await rodarRoteadorAsync({ passos: PASSOS_BONS }, { slug: 'lab-fila-falha', dir, registro: join(casa, 'registro-falha.log'), env: { DUBLE_MODO: 'erro' } })
    ok('navegador que falha: a prova falha (exit 1) e a senha sai do mesmo jeito', r.status === 1 && r.json?.ok === false && senhasEm(dir).length === 0, `${r.status} ${r.json?.saida} ${senhasEm(dir).join(',')}`)
  }

  // --- a pista da VPS (executarNaTela, em processo) usa a mesma fila; o prazo do filho só conta depois da vez
  {
    const dir = pastaFila('pista')
    const ativ = novaAtividade()
    const chamada = (extra = {}) => ({ navegadorMjs: NAVEGADOR_MJS, pastaDaAtividade: ativ, apelido: 'lab', pastaDoProjeto: PROJ, config: FICHA, urlInicial: `https://${HOST}/pagina`, passos: [{ acao: 'ler' }], entrarComo: 'suporte', ...extra })
    const pastasDeTela = () => (existsSync(join(ativ, 'provas')) ? readdirSync(join(ativ, 'provas')).filter((f) => f.startsWith('tela-')) : [])

    // prazo: tetoMs 1000 + margem 300 = o filho morre com 1,3 s; o bloqueador segura 1,8 s e o dublê dorme 0,5 s (< 1,3 s): se o prazo contasse desde o
    // pedido (1,8 + 0,5 = 2,3 s), a prova seria morta. Passa, então o prazo começou na vez.
    const bloqueio = gravarSenha(dir, process.pid, Date.now() - 50)
    setTimeout(() => rmSync(join(dir, bloqueio), { force: true }), 1800)
    process.env.DUBLE_DORME_MS = '500'
    const t0 = Date.now()
    const r = await nav.executarNaTela(chamada({ tetoMs: 1000, margemDoPaiMs: 300, fila: { pasta: dir, passoMs: 40, vagas: 1 } }))
    const total = Date.now() - t0
    ok('o prazo do filho conta DEPOIS da vez: esperou ~1,8 s na fila e a prova de 0,5 s (teto do pai 1,3 s) passou', r.ok === true && total > 1700 && total > 1000 + 300 && r.resultado?.esperaNaFilaMs > 1500, `${r.ok} ${total} ms ${r.texto?.slice(0, 200)}`)
    ok('executarNaTela grava esperaNaFilaMs no resultado.json e no resumo.md (espera < 5 s: o texto fica calado)', JSON.parse(readFileSync(join(r.pasta, 'resultado.json'), 'utf8')).esperaNaFilaMs === r.resultado.esperaNaFilaMs && !/Esperou/.test(readFileSync(join(r.pasta, 'resumo.md'), 'utf8')))

    // o contraponto: dublê mais lento que o prazo do pai, sem fila nenhuma — morre no prazo (prova que o prazo existe)
    process.env.DUBLE_DORME_MS = '2500'
    const lento = await nav.executarNaTela(chamada({ tetoMs: 1000, margemDoPaiMs: 300, fila: { pasta: dir, passoMs: 40, vagas: 1 } }))
    ok('o contraponto: sem fila, um navegador que passa do prazo (1,3 s) é encerrado à força e a falha diz isso', lento.ok === false && /não terminou em 1 s e foi encerrado à força/.test(lento.texto), lento.texto)
    delete process.env.DUBLE_DORME_MS
    ok('a senha sai depois de rodar e depois de a prova morrer no prazo', senhasEm(dir).length === 0, senhasEm(dir).join(','))

    // teto de espera na pista: recusa, nada aberto, sem pasta de prova
    const antes = pastasDeTela().length
    const bloq2 = gravarSenha(dir, process.pid, Date.now() - 50)
    const registroP = join(casa, 'registro-pista.log')
    process.env.DUBLE_REGISTRO = registroP
    const e = await nav.executarNaTela(chamada({ fila: { pasta: dir, passoMs: 40, esperaMaximaMs: 500, vagas: 1 } }))
    delete process.env.DUBLE_REGISTRO
    ok('pista da VPS, fila que não andou: "Recusado, nada foi aberto", N na frente, sem navegador e sem pasta tela-* nova', e.recusada === true && e.ok === false && /^Recusado, nada foi aberto: a fila do navegador da VPS não andou em 1 s; 1 pedido\(s\) na frente/.test(e.texto) && !existsSync(registroP) && pastasDeTela().length === antes, e.texto)
    ok('...e a senha de quem desistiu sai (só fica a do bloqueador)', JSON.stringify(senhasEm(dir)) === JSON.stringify([bloq2]), senhasEm(dir).join(','))
    rmSync(join(dir, bloq2), { force: true })
  }

  // --- sob a instância não há fila (o navegador lá não roda), e a senha também sai na saída do processo
  {
    const dir = pastaFila('instancia')
    const bloq = gravarSenha(dir, process.pid, Date.now() - 50)
    process.env.MIKOSHI_ACAO_BASE = join(casa, 'mikoshi-ponte', 'sessoes', 'chave-qualquer')
    const v = await nav.entrarNaFilaDeTela({ pasta: dir, esperaMaximaMs: 300 })
    delete process.env.MIKOSHI_ACAO_BASE
    ok('sob a instância a fila não existe: a vez é imediata, sem senha gravada', v.ok === true && v.esperaMs === 0 && JSON.stringify(senhasEm(dir)) === JSON.stringify([bloq]), JSON.stringify(v))
    v.sair()
    rmSync(join(dir, bloq), { force: true })

    const dir2 = pastaFila('saida-do-processo')
    const sc = spawnSync(process.execPath, ['-e', `import(${JSON.stringify(pathToFileURL(join(dirBundle, 'navegador.mjs')).href)}).then(async (m) => { const v = await m.entrarNaFilaDeTela({ pasta: ${JSON.stringify(dir2)} }); process.stdout.write(v.ok ? 'entrou' : 'nao'); process.exit(0) })`], { encoding: 'utf8', timeout: 30_000 })
    ok('o processo que sai sem passar pelo finally leva a senha dele embora (process.exit)', sc.stdout === 'entrou' && senhasEm(dir2).length === 0, `${sc.stdout} ${sc.stderr} ${senhasEm(dir2).join(',')}`)
  }

  // --- a corrida da hora tirada antes do rename: quem se vê na frente só ganha a vez se continuar nela numa segunda leitura (determinístico)
  {
    const dir = pastaFila('corrida')
    let intruso = null
    const v = nav.entrarNaFilaDeTela({
      pasta: dir,
      vagas: 1,
      passoMs: 30,
      assentamentoMs: 20,
      esperaMaximaMs: 5000,
      // entre a primeira e a segunda leitura aparece uma senha de dono vivo com hora ANTERIOR à nossa (o "B" da corrida)
      aoAssentar: () => {
        if (!intruso) intruso = gravarSenha(dir, process.pid, Date.now() - 60_000, 'chegou-no-meio')
      }
    })
    await dormir(400)
    const entrouAntes = await Promise.race([v.then(() => true), dormir(10).then(() => false)])
    ok('a senha anterior que aparece entre as duas leituras tira a vez: o chamador NÃO a pega naquele instante e espera por ela', intruso !== null && entrouAntes === false)
    rmSync(join(dir, intruso), { force: true })
    const vez = await v
    ok('...e pega a vez quando a senha da frente sai (e só então)', vez.ok === true && vez.esperaMs >= 400, JSON.stringify(vez))
    vez.sair()
    ok('o assentamento padrão é de 150 ms e a senha sai no fim', nav.ASSENTAMENTO_DA_FILA_DE_TELA_MS === 150 && senhasEm(dir).length === 0)
  }

  // --- duas vagas (28/12): donos diferentes juntos, o mesmo dono nunca
  {
    const curta = { passoMs: 20, assentamentoMs: 10, esperaMaximaMs: 5000 }
    const pedir = (dir, quem, extra = {}) => {
      const p = { estado: null }
      p.vez = nav.entrarNaFilaDeTela({ pasta: dir, quem, ...curta, ...extra }).then((v) => (p.estado = v))
      return p
    }
    const limpo = async (p) => {
      const v = await p.vez
      v.sair?.()
    }
    ok('o padrão são duas vagas', nav.VAGAS_DA_FILA_DE_TELA === 2)

    const dir = pastaFila('vagas')
    const a = pedir(dir, 'card-1')
    await dormir(5)
    const b = pedir(dir, 'card-2')
    await dormir(5)
    const c = pedir(dir, 'card-3')
    await dormir(200)
    ok('dois donos diferentes pegam a vez na hora; o terceiro espera', a.estado?.ok === true && b.estado?.ok === true && c.estado === null, JSON.stringify([a.estado, b.estado, c.estado]))
    b.estado.sair()
    await dormir(200)
    ok('...e entra quando um dos dois sai', c.estado?.ok === true, JSON.stringify(c.estado))
    await limpo(a)
    await limpo(c)

    const dir2 = pastaFila('mesmo-dono')
    const d1 = pedir(dir2, 'card-1')
    await dormir(5)
    const d2 = pedir(dir2, 'card-1')
    await dormir(200)
    ok('mesmo dono duas vezes: o segundo espera mesmo com vaga livre', d1.estado?.ok === true && d2.estado === null, JSON.stringify([d1.estado, d2.estado]))
    const d3 = pedir(dir2, 'card-2')
    await dormir(200)
    ok('...e o terceiro, de outro dono, passa na frente dele', d3.estado?.ok === true && d2.estado === null, JSON.stringify([d2.estado, d3.estado]))
    d1.estado.sair()
    await dormir(200)
    ok('...quando o primeiro sai, o segundo do mesmo dono entra', d2.estado?.ok === true, JSON.stringify(d2.estado))
    await limpo(d2)
    await limpo(d3)

    const dir3 = pastaFila('sem-dono')
    const s1 = pedir(dir3, '')
    await dormir(5)
    const s2 = pedir(dir3, '')
    await dormir(200)
    ok('senha sem `quem` conta como dono único: duas rodam juntas', s1.estado?.ok === true && s2.estado?.ok === true, JSON.stringify([s1.estado, s2.estado]))
    await limpo(s1)
    await limpo(s2)

    const dir4 = pastaFila('uma-vaga')
    const u1 = pedir(dir4, 'card-1', { vagas: 1 })
    await dormir(5)
    const u2 = pedir(dir4, 'card-2', { vagas: 1 })
    await dormir(200)
    ok('com 1 vaga, como antes: o segundo espera mesmo sendo de outro dono', u1.estado?.ok === true && u2.estado === null, JSON.stringify([u1.estado, u2.estado]))
    u1.estado.sair()
    await limpo(u2)

    // a variável: '1' vale; inválida (0, 5, texto, fração) vale o padrão de duas
    const comVariavel = async (valor) => {
      process.env.MIKOSHI_FILA_DE_TELA_VAGAS = valor
      const d = pastaFila(`variavel-${valor}`)
      const x = pedir(d, 'card-1')
      await dormir(5)
      const y = pedir(d, 'card-2')
      await dormir(5)
      const z = pedir(d, 'card-3')
      await dormir(200)
      const dentro = [x, y, z].filter((p) => p.estado?.ok === true).length
      delete process.env.MIKOSHI_FILA_DE_TELA_VAGAS
      for (const p of [x, y, z]) await limpo(p)
      return dentro
    }
    ok('MIKOSHI_FILA_DE_TELA_VAGAS=1 deixa uma só, =3 deixa três', (await comVariavel('1')) === 1 && (await comVariavel('3')) === 3)
    const invalidas = []
    for (const v of ['0', '5', 'duas', '1.5']) invalidas.push(await comVariavel(v))
    ok('variável inválida (0, 5, texto, fração) vale o padrão de duas', invalidas.every((n) => n === 2), invalidas.join(','))
  }

  // --- os números da cadeia
  ok('a espera máxima é de 8 min e a tela da ponte soma a ela os 300 s de antes (480 + 300 = 780 s)', nav.ESPERA_MAXIMA_NA_FILA_DE_TELA_MS === 480_000 && cliente.TIMEOUT_DA_TELA_MS === nav.ESPERA_MAXIMA_NA_FILA_DE_TELA_MS + 300_000 && nav.VALIDADE_DA_SENHA_DE_TELA_MS === 30 * 60_000)
}

console.log('\n(E) o fonte: o que não pode mudar sem ver')
{
  const arq = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
  ok('a prova recusada não soma ao histórico da rodada nem abre fase (a guarda `!r.recusada` continua nos dois lugares)', /if \(historicoDaRodada && !r\.recusada\)/.test(arq) && /const faseAberta = r\.recusada \? '' : abrirFaseDeAmbienteDaChamada\(\)/.test(arq) && /if \(!r\.recusada\) atividades\.registrarObservacao\(\)/.test(arq))
  ok('o fim da atividade não apaga sessão sob a instância (quem apaga é o executor, pelo `limpar`)', (arq.match(/if \(a && !naInstancia\(\)\) apagarSessoesDeTela/g) ?? []).length === 2 && /tela-pela-vps\.mjs limpar/.test(arq))
  ok('a VPN da chamada não faz nada sob a instância (o roteador da VPS a sobe)', /if \(naInstancia\(\)\) return nada/.test(arq))
  const frase = readFileSync(join(process.cwd(), 'src', 'main', 'instanciaDoExecutor.ts'), 'utf8')
  ok('a frase da instância tira a prova de tela (e, no B3b, o envio, os dados de teste e o legado) da lista do que não roda e (B4) a publicação por plano também, deixando só o preview', /Continua fora só o preview \(e, portanto, a prova de tela e o chamar_api no preview\)/.test(frase) && /o chamar_api num host do cliente também/.test(frase) && !/Continuam fora: a publicação por plano/.test(frase))
}

console.log('\n(P) a prova de tela não abre endereço de produção (dez/2026)')
{
  const FRASE = 'este endereço é do ambiente de produção (producao): a prova de tela não abre produção'
  const PROD = 'app.cliente.exemplo.test'
  const HML = 'hml.cliente.exemplo.test'
  const ambientesJson = join(PROJ, 'docs', '.IA', 'environment', 'ambientes.json')
  const navegadorJson = join(PROJ, 'docs', '.IA', 'environment', 'navegador.json')
  const amb = (extra = {}) => ({ host: 'vps', pasta: '/srv/x', branchBase: 'master', ...extra })
  // a ficha liga o endereço de produção ao ambiente "producao" (a chave do ambientes.json); a homologação mora no MESMO host, em outro prefixo, e no host de hml
  writeFileSync(
    ambientesJson,
    JSON.stringify({
      producao: amb({ url: `https://${PROD}/ctrle7` }),
      homologacao: amb({ url: `https://${PROD}/ctrle7hml`, urls: [`https://${HML}`] })
    })
  )
  const LOGIN_PROD = { url: `https://${PROD}/ctrle7/entrar`, passos: [{ acao: 'clicar', alvo: 'Entrar' }], entrouQuando: { texto: 'ok' } }
  const FICHA_P = { hosts: [HOST, PROD, HML], logins: { suporte: LOGIN, prod: LOGIN_PROD } }
  writeFileSync(navegadorJson, JSON.stringify(FICHA_P))

  // --- o roteador da VPS (pedido vindo de instância): recusa ANTES de abrir, e nada é criado
  for (const [nome, pedido] of [
    ['`abrir` direto em produção', { passos: [{ acao: 'abrir', url: `https://${PROD}/ctrle7/os` }, { acao: 'ler' }] }],
    ['`url_inicial` em produção', { url_inicial: `https://${PROD}/ctrle7/`, passos: [{ acao: 'ler' }] }],
    ['a raiz exata do prefixo e maiúsculas no host', { url_inicial: `https://${PROD.toUpperCase()}/ctrle7`, passos: [{ acao: 'ler' }] }],
    ['um `abrir` no meio dos passos', { url_inicial: `https://${HML}/`, passos: [{ acao: 'ler' }, { acao: 'abrir', url: `https://${PROD}/ctrle7/x` }] }],
    ['o login declarado cuja `url` é de produção', { entrar_como: 'prod', passos: [{ acao: 'ler' }] }]
  ]) {
    const r = rodarRoteador(pedido)
    ok(`roteador (produção): ${nome} é recusado, com a frase, e nada é criado`, r.status === 1 && r.json?.saida.startsWith('recusado: ') && r.json.saida.includes(FRASE) && !existsSync(r.saida), `${r.status} ${r.stdout}`)
  }
  const forjado = rodarRoteador({ producao: [], ambientes: {}, passos: [{ acao: 'abrir', url: `https://${PROD}/ctrle7/` }] })
  ok('roteador: o pedido não consegue desligar a guarda (campos extras são ignorados)', forjado.status === 1 && forjado.json?.saida.includes(FRASE), forjado.stdout)
  // --- a homologação (mesmo host, outro prefixo; ou outro host) continua passando
  for (const [nome, pedido] of [
    ['mesmo host, prefixo vizinho (ctrle7hml)', { passos: [{ acao: 'abrir', url: `https://${PROD}/ctrle7hml/os` }, { acao: 'ler' }] }],
    ['outro host da homologação', { url_inicial: `https://${HML}/pagina`, passos: [{ acao: 'ler' }] }],
    ['o mesmo host fora do prefixo de produção', { passos: [{ acao: 'abrir', url: `https://${PROD}/outra-coisa` }, { acao: 'ler' }] }],
    ['o login de sempre', { entrar_como: 'suporte', passos: PASSOS_BONS }]
  ]) {
    const r = rodarRoteador(pedido)
    ok(`roteador: ${nome} segue (o navegador roda)`, r.status === 0 && r.json?.ok === true, `${r.status} ${r.stdout}`)
  }

  // --- o mesmo pelo caminho local (atividade na VPS): `executarNaTela` e `decidirHostsDaChamada` (a validação que os dois dividem)
  const ativ = novaAtividade()
  const local = (extra) => nav.executarNaTela({ navegadorMjs: NAVEGADOR_MJS, pastaDaAtividade: ativ, apelido: 'lab', pastaDoProjeto: PROJ, config: FICHA_P, node: join(casa, 'node-que-nao-existe'), ...extra })
  const l1 = await local({ urlInicial: `https://${PROD}/ctrle7/os`, passos: [{ acao: 'ler' }] })
  ok('local: endereço de produção é recusado antes de abrir (recusada, com a frase, sem pasta de prova)', l1.recusada === true && l1.texto.startsWith('Recusado, nada foi aberto: ') && l1.texto.includes(FRASE) && !existsSync(join(ativ, 'provas')), l1.texto)
  const l2 = await local({ entrarComo: 'prod', passos: [{ acao: 'ler' }] })
  ok('local: login cuja url é de produção é recusado', l2.recusada === true && l2.texto.includes(FRASE) && !existsSync(join(ativ, 'provas')), l2.texto)
  const producao = nav.enderecosDeProducaoDaFicha(PROJ)
  ok('a ficha liga só o ambiente de produção (a homologação não entra)', producao.length === 1 && producao[0].ambiente === 'producao' && producao[0].entradas.join() === `${PROD}/ctrle7`, JSON.stringify(producao))
  const hml = nav.decidirHostsDaChamada([{ acao: 'abrir', url: `https://${PROD}/ctrle7hml/os` }], null, FICHA_P, [], producao)
  ok('local: a homologação do mesmo host passa pela validação', hml.ok === true, JSON.stringify(hml))
  const preparo = nav.prepararTelaPedidaPelaVps({ url_inicial: `https://${PROD}/ctrle7/`, passos: [{ acao: 'ler' }] }, FICHA_P, { apelido: 'lab', pasta: join(casa, 'espera', 'x'), slug: 'lab-1', pastaDoProjeto: PROJ })
  ok('o preparo da VPS (o mesmo `decidirHostsDaChamada`) recusa produção com a ficha DELA', preparo.ok === false && preparo.motivo.includes(FRASE), JSON.stringify(preparo))
  ok('...e sem a pasta do projeto no preparo a guarda não vê nada (por isso o roteador sempre a passa)', nav.prepararTelaPedidaPelaVps({ url_inicial: `https://${PROD}/ctrle7/`, passos: [{ acao: 'ler' }] }, FICHA_P, { apelido: 'lab', pasta: join(casa, 'espera', 'x'), slug: 'lab-1' }).ok === true)

  // --- a instância: recusa cedo (a ficha de ambientes que ela tem já diz que é produção) e nenhum pedido sai
  limparCanal()
  process.env.MIKOSHI_ACAO_BASE = BASE
  const ex = executorDeMentira(() => ({ resposta: respostaOk, arquivos: arquivosDaVps() }))
  const i1 = await chamarNaInstancia(novaAtividade(), { urlInicial: `https://${PROD}/ctrle7/`, entrarComo: undefined })
  await ex.parar()
  delete process.env.MIKOSHI_ACAO_BASE
  ok('instância: produção é recusada antes de pedir à VPS (nenhum pedido no canal)', i1.recusada === true && i1.texto.includes(FRASE) && ex.vistos.length === 0, `${i1.texto} / pedidos: ${ex.vistos.length}`)

  // --- o ambiente de teste da ficha de QA é produção: nenhuma prova com login (sem login, o endereço decide)
  const ficha2 = { ...FICHA_P, ambienteDeTeste: 'producao-cliente' }
  const q1 = nav.decidirHostsDaChamada([{ acao: 'ler' }], FICHA_P.logins.suporte, ficha2, [], [])
  ok('ficha de QA com ambienteDeTeste de produção: prova com login é recusada', q1.ok === false && /ambiente de teste e ele é de produção/.test(q1.motivo ?? ''), JSON.stringify(q1))
  const q2 = nav.decidirHostsDaChamada([{ acao: 'abrir', url: `https://${HML}/` }], null, ficha2, [], [])
  ok('...e sem login o endereço de homologação segue', q2.ok === true, JSON.stringify(q2))
  const q3 = nav.decidirHostsDaChamada([{ acao: 'abrir', url: `https://${HML}/` }, { acao: 'ler' }], FICHA_P.logins.suporte, { ...FICHA_P, ambienteDeTeste: 'homologacao' }, [], [])
  ok('ambienteDeTeste que não é de produção: nada muda', q3.ok === true, JSON.stringify(q3))

  // --- ficha SEM a ligação: tudo como hoje (o endereço "de produção" não é visto, só o texto da ferramenta o proíbe)
  writeFileSync(ambientesJson, JSON.stringify({ producao: amb(), homologacao: amb({ url: `https://${HML}` }) }))
  const sem = rodarRoteador({ url_inicial: `https://${PROD}/ctrle7/`, passos: [{ acao: 'ler' }] })
  ok('roteador: ambiente de produção sem `url`/`hosts` na ficha: não há ligação, nada é recusado por isto', sem.status === 0 && sem.json?.ok === true, `${sem.status} ${sem.stdout}`)
  rmSync(ambientesJson, { force: true })
  const semArquivo = rodarRoteador({ url_inicial: `https://${PROD}/ctrle7/`, passos: [{ acao: 'ler' }] })
  ok('roteador: sem ambientes.json: segue como sempre', semArquivo.status === 0 && semArquivo.json?.ok === true, `${semArquivo.status} ${semArquivo.stdout}`)
  writeFileSync(ambientesJson, '{isto não é json')
  ok('ambientes.json torto não derruba a prova (nenhuma ligação)', nav.enderecosDeProducaoDaFicha(PROJ).length === 0)
  rmSync(ambientesJson, { force: true })
  writeFileSync(navegadorJson, JSON.stringify(FICHA))
}

rmSync(casa, { recursive: true, force: true })
rmSync(dirBundle, { recursive: true, force: true })
console.log(`\n${falhas === 0 ? `OK — ${total} verificações` : `${falhas} FALHA(S) em ${total} verificações`}`)
process.exit(falhas === 0 ? 0 : 1)
