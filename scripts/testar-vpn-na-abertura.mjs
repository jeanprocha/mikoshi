#!/usr/bin/env node
/**
 * TESTE SECO da VPN que liga quando a atividade abre (13/12/2026, decisão do Jean, por projeto).
 *
 *   node scripts/testar-vpn-na-abertura.mjs
 *
 * O que o Jean decidiu: na tela Rede, cada projeto diz se a atividade nova liga a VPN sozinha (`ligarNaAtividade` no
 * `~/acessos/<apelido>/vpn/config.json`). Ligada, a VPN sobe quando a atividade abre, fica de pé até ela acabar, e o vigia a
 * religa se cair. Desligada, fica como antes (a atividade liga só quando uma ferramenta precisa). Desligar à mão com atividade
 * viva pede confirmação na web; confirmado, a web grava a marca "desligada à mão", e nada da plataforma religa até ele religar
 * ou a atividade acabar.
 *
 *  (1) ponte/ambiente.mjs: a opção na ficha, `vpnNaAberturaDaAtividade`, a marca de desligada à mão (que barra a abertura, o
 *      `garantirVpnDaAtividade`, as ferramentas de ambiente e o `garantirVpnParaUrl`), e o `religarVpnsDeAtividade` do vigia;
 *  (2) a snx-rs da DKT pelo mesmo caminho;
 *  (3) o vigia chama o religar depois do fechar; a ponte-arquiteta chama a abertura no começo da sessão (`ligarVpnNaAbertura`);
 *  (4) src/main/estadoDaVpn.ts: a linha que a Arquiteta lê diz a opção e a marca.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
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
const dir = mkdtempSync(join(DIST_TESTE, 'vpn-na-abertura-'))

// O mundo: três projetos, dois no mesmo perfil openvpn3 (REIN e Reforma dividem um, como na VPS) e a DKT na snx-rs.
const raiz = mkdtempSync(join(dir, 'casa-'))
const acessos = join(raiz, 'acessos')
const atividades = join(raiz, 'atividades')
const pasta = (apelido) => join(raiz, 'projetos', apelido)
for (const p of ['rein', 'reforma', 'dkt', 'outro']) {
  mkdirSync(join(acessos, p, 'vpn'), { recursive: true })
  mkdirSync(join(pasta(p), '.IA', 'environment'), { recursive: true })
  writeFileSync(join(pasta(p), '.IA', 'environment', 'ambientes.json'), JSON.stringify({ homologacao: { host: 'h-hml', pasta: '/var/www/hml', branchBase: 'homolog' } }))
}
mkdirSync(atividades, { recursive: true })
mkdirSync(join(raiz, '.cache'), { recursive: true })
const ficha = (apelido, cfg) => writeFileSync(join(acessos, apelido, 'vpn', 'config.json'), JSON.stringify(cfg))
ficha('rein', { tipo: 'openvpn3', perfil: 'ReinVPN', alvos: ['api.rein:443'], ligarNaAtividade: true })
ficha('reforma', { tipo: 'openvpn3', perfil: 'ReinVPN', alvos: [], ligarNaAtividade: true })
ficha('dkt', { tipo: 'snx-rs', perfil: null, alvos: [], ligarNaAtividade: true })
ficha('outro', { tipo: 'openvpn3', perfil: 'OutraVPN', alvos: [] })
writeFileSync(join(acessos, 'projetos.json'), JSON.stringify(['rein', 'reforma', 'dkt', 'outro'].map((apelido) => ({ apelido, pasta: pasta(apelido) }))))

/** Grava a atividade `<apelido>-x` no estado dado (`null` apaga). */
function atividade(apelido, estado) {
  const p = join(atividades, `${apelido}-2026-12-13-x`)
  if (estado === null) return rmSync(p, { recursive: true, force: true })
  mkdirSync(p, { recursive: true })
  writeFileSync(join(p, 'atividade.json'), JSON.stringify({ apelido, slug: `${apelido}-2026-12-13-x`, titulo: `Atividade de ${apelido}`, estado }))
}
const slug = (apelido) => `${apelido}-2026-12-13-x`

// Dublês: o vpn-openvpn3.sh anota "<subcomando> <perfil> LIMITE=<VPN_LIMITE>" e, com LIMITE=0, grava a marca "sem limite" como o
// script de verdade; o vpn.sh da snx-rs anota "snx <subcomando>". O estado de cada um vem de um arquivo que o teste liga e desliga.
const log = join(raiz, 'vpn.log')
const dePe = join(raiz, 'de-pe')
mkdirSync(dePe, { recursive: true })
writeFileSync(log, '')
const duble = join(raiz, 'openvpn3-duble.mjs')
writeFileSync(
  duble,
  `// SEM_LIMITE (o script novo conhece VPN_LIMITE=0)
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const [perfil, sub] = process.argv.slice(2)
appendFileSync(process.env.FAKE_VPN_LOG, sub + ' ' + perfil + ' LIMITE=' + (process.env.VPN_LIMITE ?? '') + '\\n')
const ligada = join(process.env.FAKE_DE_PE, perfil)
const marca = join(process.env.HOME, '.cache', 'vpn-' + perfil.toLowerCase().replace(/[^a-z0-9-]/g, '-') + '-limite.sem-limite')
if (sub === 'estado') process.stdout.write('VPN ' + perfil + (existsSync(ligada) ? ': de pé.' : ': fora.') + '\\n')
else if (sub === 'subir') { writeFileSync(ligada, ''); if (process.env.VPN_LIMITE === '0') { mkdirSync(join(process.env.HOME, '.cache'), { recursive: true }); writeFileSync(marca, 'x') } process.stdout.write('VPN ' + perfil + ': de pé.\\n') }
else if (sub === 'descer') { rmSync(ligada, { force: true }); rmSync(marca, { force: true }); process.stdout.write('VPN ' + perfil + ': derrubada.\\n') }
`
)
const marcaSnx = join(raiz, 'snx.atividade')
const snx = join(raiz, 'vpn-sh-duble.mjs')
writeFileSync(
  snx,
  `import { appendFileSync, existsSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
// Pelo sudo dublê o subcomando vem depois de "-n <vpn.sh>"; direto (o estado), é o primeiro.
const args = process.argv.slice(2)
const sub = args[0] === '-n' ? args[2] : args[0]
appendFileSync(process.env.FAKE_VPN_LOG, 'snx ' + sub + '\\n')
const ligada = join(process.env.FAKE_DE_PE, 'snx')
if (sub === 'estado') process.stdout.write(existsSync(ligada) ? 'conectada\\n' : 'desconectada\\n')
else if (sub === 'subir-atividade') { writeFileSync(ligada, ''); writeFileSync(process.env.AMBIENTE_MARCA_SNX, '') }
else if (sub === 'descer') { rmSync(ligada, { force: true }); rmSync(process.env.AMBIENTE_MARCA_SNX, { force: true }) }
`
)
const ssh = join(raiz, 'ssh-duble.mjs')
writeFileSync(ssh, "import { appendFileSync } from 'node:fs'\nappendFileSync(process.env.FAKE_VPN_LOG, 'ssh\\n')\nprocess.stdout.write('servidor\\n')\n")
Object.assign(process.env, {
  AMBIENTE_ACESSOS_DIR: acessos,
  AMBIENTE_PROJETOS_JSON: join(acessos, 'projetos.json'),
  AMBIENTE_ATIVIDADES_DIR: atividades,
  AMBIENTE_OPENVPN3_SH: duble,
  AMBIENTE_VPN_SH: snx,
  AMBIENTE_SUDO_CMD: snx,
  AMBIENTE_MARCA_SNX: marcaSnx,
  AMBIENTE_SSH_CMD: ssh,
  FAKE_VPN_LOG: log,
  FAKE_DE_PE: dePe,
  HOME: raiz,
  USERPROFILE: raiz
})
const A = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ambiente.mjs')).href + `?t=${Date.now()}`)
const chamadas = () => readFileSync(log, 'utf8').split('\n').filter(Boolean)
const limpar = () => writeFileSync(log, '')
const ligar = (nome) => writeFileSync(join(dePe, nome), '')
const derrubar = (nome) => rmSync(join(dePe, nome), { force: true })
const marcaRein = join(raiz, '.cache', 'vpn-reinvpn-limite.sem-limite')
const aMao = join(raiz, '.cache', 'mikoshi-vpn-openvpn3-reinvpn.desligada-a-mao.json')
const desligarAMao = (atividadesDaMarca, quando = '2026-12-13T18:30:00.000Z') => writeFileSync(aMao, JSON.stringify({ quando, atividades: atividadesDaMarca }))

console.log('(1) a opção na ficha e a abertura da atividade — ponte/ambiente.mjs')
{
  ok('a ficha com ligarNaAtividade: true liga a opção', A.vpnDoProjeto(pasta('rein')).ligarNaAtividade === true)
  ok('sem o campo (ficha de antes), a opção é false', A.vpnDoProjeto(pasta('outro')).ligarNaAtividade === false)
  ficha('outro', { tipo: 'openvpn3', perfil: 'OutraVPN', alvos: [], ligarNaAtividade: 'sim' })
  ok('só o true liga (texto não vale)', A.vpnDoProjeto(pasta('outro')).ligarNaAtividade === false)
  ficha('outro', { tipo: 'openvpn3', perfil: 'OutraVPN', alvos: [] })

  limpar()
  let r = await A.vpnNaAberturaDaAtividade(pasta('rein'))
  ok('com a opção, mas sem atividade viva: nada roda', r.ok && !r.ligou && chamadas().length === 0, JSON.stringify([r, chamadas()]))

  atividade('outro', 'recebida')
  limpar()
  r = await A.vpnNaAberturaDaAtividade(pasta('outro'))
  ok('atividade viva num projeto SEM a opção: nada roda (a VPN sobe só quando precisar, como antes)', r.ok && !r.ligou && chamadas().length === 0, JSON.stringify([r, chamadas()]))
  atividade('outro', null)

  atividade('rein', 'recebida')
  limpar()
  r = await A.vpnNaAberturaDaAtividade(pasta('rein'))
  ok(
    'atividade recém-aberta (recebida) com a opção e a VPN fora: confere e sobe SEM limite (a VPN da atividade)',
    r.ok && r.ligou && chamadas().join(' | ') === 'estado ReinVPN LIMITE= | subir ReinVPN LIMITE=0' && existsSync(marcaRein),
    JSON.stringify([r, chamadas()])
  )
  limpar()
  r = await A.vpnNaAberturaDaAtividade(pasta('rein'))
  ok('a próxima sessão da mesma atividade, com a VPN da atividade de pé: só confere, não sobe de novo', r.ok && !r.ligou && chamadas().join(' | ') === 'estado ReinVPN LIMITE=', JSON.stringify([r, chamadas()]))

  rmSync(marcaRein)
  limpar()
  r = await A.vpnNaAberturaDaAtividade(pasta('rein'))
  ok(
    'de pé, mas ligada pelo botão (com timer, sem a marca): a atividade a toma, sem limite, e ela passa a cair só no fim',
    r.ok && !r.ligou && chamadas().join(' | ') === 'estado ReinVPN LIMITE= | subir ReinVPN LIMITE=0' && existsSync(marcaRein),
    JSON.stringify([r, chamadas()])
  )

  atividade('rein', 'registrada')
  derrubar('ReinVPN')
  limpar()
  r = await A.vpnNaAberturaDaAtividade(pasta('rein'))
  ok('atividade só registrada (nada roda) não liga a VPN', r.ok && !r.ligou && chamadas().length === 0)
}

console.log('(1b) desligada à mão pelo Jean, com a atividade viva')
{
  atividade('rein', 'executando')
  derrubar('ReinVPN')
  rmSync(marcaRein, { force: true })
  desligarAMao([{ apelido: 'rein', slug: slug('rein') }])
  ok('a marca vale enquanto a atividade dela está viva', A.desligadaAMao(A.vpnDoProjeto(pasta('rein')))?.atividades?.[0]?.slug === slug('rein'))
  ok('o caminho é o da web e o do estadoDaVpn.ts', A.marcaDesligadaAMao({ tipo: 'openvpn3', perfil: 'ReinVPN' }) === aMao)

  limpar()
  let r = await A.vpnNaAberturaDaAtividade(pasta('rein'))
  ok('a abertura não religa: só confere o estado e diz por quê, sem ser erro', r.ok && !r.ligou && r.desligadaAMao && /desligou a VPN à mão/.test(r.saida) && chamadas().join(' | ') === 'estado ReinVPN LIMITE=', JSON.stringify([r, chamadas()]))
  ok('...e a resposta diz a hora (de Brasília) e o que fazer', /às 15:30/.test(r.saida) && /religar \(botão VPN da web ou ligar_vpn\)/.test(r.saida), r.saida)

  limpar()
  const g = await A.garantirVpnDaAtividade(pasta('rein'))
  ok('garantirVpnDaAtividade recusa (ok: false) e não sobe', !g.ok && g.desligadaAMao && !chamadas().some((c) => c.startsWith('subir')), JSON.stringify([g, chamadas()]))

  limpar()
  const op = await A.estado(pasta('rein'))
  ok(
    'uma ferramenta de ambiente que precisa da VPN não a religa: devolve "VPN não subiu" com o motivo e nem chama o servidor',
    !op.ok && /^VPN não subiu: o Jean desligou a VPN à mão/.test(op.saida) && !chamadas().includes('ssh') && !chamadas().some((c) => c.startsWith('subir')),
    JSON.stringify([op, chamadas()])
  )

  limpar()
  const url = await A.garantirVpnParaUrl(pasta('rein'), 'https://api.rein/v1/clientes')
  ok('a chamada de API a um alvo da VPN também não a religa', !url.ok && !url.ligou && !chamadas().some((c) => c.startsWith('subir')), JSON.stringify([url, chamadas()]))

  // Religada por fora da web (a web apaga a marca no `ligar`; aqui ela ficou): a VPN de pé desmente a marca.
  ligar('ReinVPN')
  limpar()
  const g2 = await A.garantirVpnDaAtividade(pasta('rein'))
  ok('VPN de pé apesar da marca (alguém religou por fora): a marca sai e a VPN volta a ser da atividade', g2.ok && !existsSync(aMao) && chamadas().includes('subir ReinVPN LIMITE=0'), JSON.stringify([g2, chamadas()]))

  // A atividade da marca acabou: a marca não vale mais.
  derrubar('ReinVPN')
  rmSync(marcaRein, { force: true })
  desligarAMao([{ apelido: 'rein', slug: 'rein-2026-12-01-antiga' }])
  limpar()
  r = await A.vpnNaAberturaDaAtividade(pasta('rein'))
  ok('marca de uma atividade que já não está viva: não vale, a abertura sobe a VPN', r.ok && r.ligou && chamadas().includes('subir ReinVPN LIMITE=0'), JSON.stringify([r, chamadas()]))
  desligarAMao([{ apelido: 'rein', slug: '../../etc' }])
  ok('slug que tenta sair da pasta das atividades é ignorado', A.desligadaAMao(A.vpnDoProjeto(pasta('rein'))) === null)
  writeFileSync(aMao, '{ estragado')
  ok('marca ilegível não vale (e não derruba nada)', A.desligadaAMao(A.vpnDoProjeto(pasta('rein'))) === null)
  rmSync(aMao, { force: true })
}

console.log('(1c) o vigia: religarVpnsDeAtividade')
{
  // REIN e Reforma, mesmo perfil, as duas com a opção e atividade viva: UMA VPN, um estado e uma subida.
  atividade('rein', 'executando')
  atividade('reforma', 'spec')
  derrubar('ReinVPN')
  rmSync(marcaRein, { force: true })
  limpar()
  let feitos = await A.religarVpnsDeAtividade()
  ok(
    'a VPN caiu no meio: o vigia a religa uma vez só para o perfil compartilhado',
    feitos.length === 1 && feitos[0].ligou && feitos[0].apelido === 'rein' && chamadas().filter((c) => c.startsWith('subir ReinVPN')).length === 1 && chamadas().filter((c) => c.startsWith('estado ReinVPN')).length === 1,
    JSON.stringify([feitos, chamadas()])
  )
  limpar()
  feitos = await A.religarVpnsDeAtividade()
  ok('com ela de pé e com a marca, o tique seguinte só confere e não vira linha no log do vigia', feitos.length === 0 && !chamadas().some((c) => c.startsWith('subir ReinVPN')), JSON.stringify([feitos, chamadas()]))

  derrubar('ReinVPN')
  rmSync(marcaRein, { force: true })
  desligarAMao([{ apelido: 'reforma', slug: slug('reforma') }])
  limpar()
  feitos = await A.religarVpnsDeAtividade()
  ok('desligada à mão (com a atividade da Reforma viva): o vigia não religa, nem pela REIN, e não enche o log', feitos.length === 0 && !chamadas().some((c) => c.startsWith('subir ReinVPN')), JSON.stringify([feitos, chamadas()]))
  rmSync(aMao, { force: true })

  // Sem a opção, o vigia não liga: a VPN fica para quando uma ferramenta precisar.
  ficha('rein', { tipo: 'openvpn3', perfil: 'ReinVPN', alvos: ['api.rein:443'] })
  ficha('reforma', { tipo: 'openvpn3', perfil: 'ReinVPN', alvos: [] })
  limpar()
  feitos = await A.religarVpnsDeAtividade()
  ok('projetos sem a opção: o vigia não liga a VPN deles, mesmo com atividade viva', feitos.length === 0 && !chamadas().some((c) => c.includes('ReinVPN')), JSON.stringify([feitos, chamadas()]))
  // Uma só das duas com a opção: basta ela ter atividade viva.
  ficha('reforma', { tipo: 'openvpn3', perfil: 'ReinVPN', alvos: [], ligarNaAtividade: true })
  atividade('rein', null)
  limpar()
  feitos = await A.religarVpnsDeAtividade()
  ok('a Reforma com a opção e atividade viva religa a VPN do perfil (a REIN sem a opção não decide nada)', feitos.length === 1 && feitos[0].apelido === 'reforma' && feitos[0].slug === slug('reforma'), JSON.stringify([feitos, chamadas()]))

  // O fim: com a atividade fechada, o fechar do vigia derruba, e o religar não volta a subir.
  atividade('reforma', 'concluida')
  limpar()
  const fechou = await A.fecharVpnsSemAtividade()
  feitos = await A.religarVpnsDeAtividade()
  ok('atividade concluída: o fechar derruba no mesmo tique e o religar não a sobe de novo', fechou.length === 1 && chamadas().includes('descer ReinVPN LIMITE=') && feitos.length === 0 && !chamadas().some((c) => c.startsWith('subir')), JSON.stringify([fechou, feitos, chamadas()]))
  atividade('reforma', null)
  ficha('rein', { tipo: 'openvpn3', perfil: 'ReinVPN', alvos: ['api.rein:443'], ligarNaAtividade: true })
}

console.log('(2) a snx-rs da DKT pelo mesmo caminho')
{
  atividade('dkt', 'recebida')
  limpar()
  let r = await A.vpnNaAberturaDaAtividade(pasta('dkt'))
  ok('a DKT com a opção: a abertura sobe a snx-rs como VPN da atividade (subir-atividade)', r.ok && r.ligou && chamadas().join(' | ') === 'snx estado | snx subir-atividade' && existsSync(marcaSnx), JSON.stringify([r, chamadas()]))
  derrubar('snx')
  limpar()
  const feitos = await A.religarVpnsDeAtividade()
  ok('caiu: o vigia religa a snx-rs', feitos.some((f) => f.apelido === 'dkt' && f.ligou) && chamadas().includes('snx subir-atividade'), JSON.stringify([feitos, chamadas()]))
  derrubar('snx')
  rmSync(marcaSnx, { force: true })
  writeFileSync(join(raiz, '.cache', 'mikoshi-vpn-snx-rs.desligada-a-mao.json'), JSON.stringify({ quando: '2026-12-13T18:00:00.000Z', atividades: [{ apelido: 'dkt', slug: slug('dkt') }] }))
  limpar()
  r = await A.vpnNaAberturaDaAtividade(pasta('dkt'))
  ok('desligada à mão vale também para a snx-rs', r.desligadaAMao && !chamadas().includes('snx subir-atividade'), JSON.stringify([r, chamadas()]))
  atividade('dkt', null)
}

console.log('(3) quem chama: o vigia e a ponte-arquiteta')
{
  const vigia = readFileSync(join(process.cwd(), 'ponte', 'vigia.mjs'), 'utf8')
  ok('o vigia religa depois de fechar, no mesmo tique', /await fecharVpnsOrfas\(\)\s*\n\s*await religarVpnsDasAtividades\(\)/.test(vigia) && vigia.includes('religarVpnsDeAtividade'))
  const fonte = readFileSync(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs'), 'utf8')
  ok('o main da ponte-arquiteta chama a abertura no começo da sessão, fora do modo consulta', fonte.includes("if (modo !== 'consulta') await ligarVpnNaAbertura(home, projeto, enviar)"))

  const P = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs')).href + `?t=${Date.now()}`)
  const eventos = []
  const emitir = (e) => eventos.push(e)
  let carregou = 0
  const comResposta = (resposta) => async () => {
    carregou++
    return { vpnNaAberturaDaAtividade: async (p) => ({ ...resposta, pasta: p }) }
  }
  const projeto = { apelido: 'rein', pasta: pasta('rein') }
  atividade('rein', null)
  ok('sem atividade viva: nem carrega o ambiente.mjs', (await P.ligarVpnNaAbertura(raiz, projeto, emitir, comResposta({ ok: true, ligou: true }))) === null && carregou === 0)
  atividade('rein', 'recebida')
  ok('projeto sem ficha de VPN: nem carrega o ambiente.mjs (ele lê as variáveis na carga)', (await P.ligarVpnNaAbertura(raiz, { apelido: 'semvpn', pasta: pasta('outro') }, emitir, comResposta({ ok: true }))) === null && carregou === 0)
  const r = await P.ligarVpnNaAbertura(raiz, projeto, emitir, comResposta({ ok: true, ligou: true, saida: 'VPN ReinVPN: de pé.' }))
  ok('atividade viva com ficha: chama a abertura com a pasta do projeto e avisa no registro que ligou', r?.pasta === pasta('rein') && carregou === 1 && eventos.at(-1)?.event === 'vpn-da-atividade' && eventos.at(-1).ligou === true, JSON.stringify(eventos))
  const antes = eventos.length
  await P.ligarVpnNaAbertura(raiz, projeto, emitir, comResposta({ ok: true, ligou: false, saida: 'a VPN da atividade já estava de pé' }))
  ok('já de pé: nenhum evento (não polui o registro a cada sessão)', eventos.length === antes)
  const r2 = await P.ligarVpnNaAbertura(raiz, projeto, emitir, async () => {
    throw new Error('ambiente.mjs quebrado')
  })
  ok('a falha nunca impede a sessão: devolve null e registra o motivo', r2 === null && eventos.at(-1)?.ok === false && /quebrado/.test(eventos.at(-1).saida), JSON.stringify(eventos.at(-1)))
  atividade('rein', null)
}

console.log('(4) o que a Arquiteta lê — src/main/estadoDaVpn.ts')
{
  const o = join(dir, 'estado-da-vpn.mjs')
  buildSync({ entryPoints: [join(process.cwd(), 'src', 'main', 'estadoDaVpn.ts')], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  const E = await import(pathToFileURL(o).href)
  const sessao = (ligada) => (cmd) => (cmd === 'openvpn3' ? (ligada ? '----------\n    Config name: ReinVPN\n         Status: Connection, Client connected\n' : '') : '')
  atividade('rein', 'executando')
  let e = E.lerEstadoDaVpn(raiz, 'rein', sessao(false))
  let t = E.textoDoEstadoDaVpn(e)
  ok('com a opção, o estado traz ligaNaAbertura e o texto diz que ela sobe na abertura e o vigia religa', e.ligaNaAbertura === true && /sobe quando a atividade abre/.test(t) && /vigia de 5 min a religa/.test(t), t)
  desligarAMao([{ apelido: 'rein', slug: slug('rein') }])
  e = E.lerEstadoDaVpn(raiz, 'rein', sessao(false))
  t = E.textoDoEstadoDaVpn(e)
  ok(
    'desligada à mão: o texto diz que foi o Jean, que nada religa e que ela deve pedir dizendo para quê (e não o "nunca peça")',
    e.desligadaAMao?.atividades?.[0] === slug('rein') && /DESLIGADA À MÃO pelo Jean/.test(t) && /diga a ele para que precisa/.test(t) && !/Nunca peça ao Jean/.test(t),
    t
  )
  ok('o caminho da marca é o mesmo do ambiente.mjs', E.marcaDesligadaAMao(raiz, 'openvpn3', 'ReinVPN') === aMao)
  e = E.lerEstadoDaVpn(raiz, 'rein', sessao(true))
  ok('ligada, a marca não aparece (ele religou)', !e.desligadaAMao && e.estado === 'ligada')
  atividade('rein', 'concluida')
  e = E.lerEstadoDaVpn(raiz, 'rein', sessao(false))
  ok('atividade da marca concluída: a marca some do estado', !e.desligadaAMao)
  ficha('outro', { tipo: 'openvpn3', perfil: 'OutraVPN', alvos: [] })
  e = E.lerEstadoDaVpn(raiz, 'outro', sessao(false))
  ok('sem a opção, o texto não promete a abertura', !e.ligaNaAbertura && !/sobe quando a atividade abre/.test(E.textoDoEstadoDaVpn(e)))
  rmSync(aMao, { force: true })
}

rmSync(dir, { recursive: true, force: true })
console.log(`\n${total - falhas}/${total} conferências ok`)
process.exit(falhas ? 1 : 0)
