#!/usr/bin/env node
/**
 * TESTE SECO da VPN da DKT (snx-rs) como VPN DA ATIVIDADE (06/12, decisão do Jean).
 *
 *   node scripts/testar-vpn-da-dkt.mjs
 *
 * Até aqui a snx-rs seguia o "sobe, opera, derruba" da Fase 4 também dentro de atividade, e a prova de tela na homologação da DKT não
 * se sustentava: a VPN caía entre uma chamada e outra. Agora ela fica de pé enquanto a atividade vive, como a openvpn3 da REIN.
 *
 *  (1) o `ponte/vpn.sh` DE VERDADE, com `ip`, `systemctl`, `systemd-run` e `pkill` de mentira no PATH: `subir-atividade` grava a marca
 *      e arma 12 h; o `subir` comum não rearma os 5 min por cima da VPN de uma atividade; `descer` tira a marca; marca velha não vale;
 *  (2) o `ponte/ambiente.mjs`: com atividade viva sobe por `subir-atividade` e NÃO derruba depois da operação; sem atividade, o ciclo de
 *      sempre; o fim da atividade e o vigia derrubam; a snx-rs é uma só na máquina; a chamada de API e de tela a liga;
 *  (3) o `src/main/estadoDaVpn.ts`: o que a Arquiteta lê quando a snx-rs de pé é a da atividade;
 *  (4) os dois pontos de fechamento que só conheciam a openvpn3.
 */
import { buildSync } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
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

const RAIZ = process.cwd()
const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(RAIZ, 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'vpn-da-dkt-'))

console.log('(1) o vpn.sh de verdade, com a rede de mentira')
// O script roda como root na VPS e não dá para rodá-lo aqui; o que se prova é a lógica dele. Só os caminhos fixos são trocados (o
// script não lê variável de ambiente de propósito: ele roda por sudo). No Windows não há bash confiável: fica para o Linux.
if (process.platform === 'win32') {
  console.log('  (pulado no Windows: precisa de bash)')
} else {
  const raiz = mkdtempSync(join(dir, 'script-'))
  const bin = join(raiz, 'bin')
  mkdirSync(bin)
  const interfaceDePe = join(raiz, 'interface-de-pe')
  const log = join(raiz, 'chamadas.log')
  const marca = join(raiz, 'marca-da-atividade')
  const snx = join(raiz, 'snx-de-mentira')
  const conf = join(raiz, 'dkt.conf')
  writeFileSync(conf, '# sem segredo: só precisa existir\n')
  const executavel = (caminho, corpo) => {
    writeFileSync(caminho, `#!/bin/bash\n${corpo}\n`)
    chmodSync(caminho, 0o755)
  }
  // O cliente de verdade fica em primeiro plano; para o script só importa a interface aparecer.
  executavel(snx, 'touch "$FAKE_INTERFACE"')
  executavel(join(bin, 'ip'), 'if [ "$1" = "-o" ]; then [ -e "$FAKE_INTERFACE" ] && echo "7: snx-tun: <POINTOPOINT,UP>"; exit 0; fi\necho "default via 192.0.2.1 dev eth0"')
  executavel(join(bin, 'systemctl'), 'echo "systemctl $*" >>"$FAKE_LOG"')
  executavel(join(bin, 'systemd-run'), 'echo "systemd-run $*" >>"$FAKE_LOG"')
  // O pkill de mentira derruba a interface, que é o efeito que o script espera ver.
  executavel(join(bin, 'pkill'), 'echo "pkill $*" >>"$FAKE_LOG"\nrm -f "$FAKE_INTERFACE"')

  let texto = readFileSync(join(RAIZ, 'ponte/vpn.sh'), 'utf8')
  const trocas = [
    ['SNX_RS="/home/jean/snx-rs"', `SNX_RS="${snx}"`],
    ['SNX_CONF="/etc/snx-rs/dkt.conf"', `SNX_CONF="${conf}"`],
    ['SNX_LOG="/tmp/mikoshi-vpn-snx.log"', `SNX_LOG="${join(raiz, 'snx.log')}"`],
    ['MARCA_ATIVIDADE="/run/mikoshi-vpn-snx.atividade"', `MARCA_ATIVIDADE="${marca}"`]
  ]
  const faltou = trocas.filter(([de]) => !texto.includes(de)).map(([de]) => de)
  for (const [de, para] of trocas) texto = texto.replace(de, para)
  ok('os quatro caminhos fixos do script estão onde o teste (e a ponte) esperam', faltou.length === 0, faltou.join(' | '))
  const copia = join(raiz, 'vpn.sh')
  writeFileSync(copia, texto)

  const rodar = (sub) => {
    writeFileSync(log, '')
    const r = spawnSync('bash', [copia, sub], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, FAKE_INTERFACE: interfaceDePe, FAKE_LOG: log } })
    const chamadas = readFileSync(log, 'utf8').split('\n').filter(Boolean)
    return { codigo: r.status, saida: r.stdout.trim(), erro: r.stderr.trim(), chamadas, armou: chamadas.filter((c) => c.startsWith('systemd-run')).map((c) => /--on-active=(\S+)/.exec(c)?.[1]) }
  }
  const resumo = (r) => `${r.codigo} "${r.saida}" armou=[${r.armou.join(',')}] marca=${existsSync(marca)} | ${r.chamadas.join(' ; ')} | ${r.erro}`

  ok('estado com a interface fora: desconectada, sem mexer em nada', (() => { const r = rodar('estado'); return r.saida === 'desconectada' && r.chamadas.length === 0 })())
  const sobe = rodar('subir')
  ok('subir (o ciclo de cada operação): conecta, arma os 5 min e NÃO grava a marca', sobe.codigo === 0 && sobe.saida === 'conectada' && sobe.armou.join() === '5min' && !existsSync(marca), resumo(sobe))
  const deNovo = rodar('subir')
  ok('subir de novo, sem marca: só rearma os 5 min, como sempre', deNovo.saida === 'já conectada' && deNovo.armou.join() === '5min', resumo(deNovo))
  const vira = rodar('subir-atividade')
  ok('subir-atividade com a VPN de pé pelo botão (5 min): vira a da atividade — marca gravada e 12 h no lugar dos 5 min', vira.codigo === 0 && vira.saida === 'já conectada' && vira.armou.join() === '12h' && existsSync(marca), resumo(vira))
  const botao = rodar('subir')
  ok('subir comum por cima da VPN de uma atividade: NÃO rearma os 5 min nem toca no timer (cairia no meio da atividade)', botao.codigo === 0 && botao.saida === 'já conectada' && botao.chamadas.length === 0 && existsSync(marca), resumo(botao))
  const idem = rodar('subir-atividade')
  ok('subir-atividade de novo: idempotente, rearma as 12 h', idem.saida === 'já conectada' && idem.armou.join() === '12h' && existsSync(marca), resumo(idem))
  ok('estado com a interface de pé: conectada', rodar('estado').saida === 'conectada')
  const desce = rodar('descer')
  ok('descer: derruba, desarma o timer e TIRA a marca', desce.codigo === 0 && desce.saida === 'desconectada' && desce.chamadas.some((c) => c.startsWith('pkill')) && desce.chamadas.some((c) => c.startsWith('systemctl stop')) && !existsSync(marca) && !existsSync(interfaceDePe), resumo(desce))
  const daAtividade = rodar('subir-atividade')
  ok('subir-atividade com a VPN fora: conecta já como VPN da atividade (marca e 12 h, nunca os 5 min)', daAtividade.codigo === 0 && daAtividade.saida === 'conectada' && daAtividade.armou.join() === '12h' && existsSync(marca), resumo(daAtividade))
  // A VPN cai sozinha (as 12 h, o gateway): a interface some e a marca fica para trás.
  rmSync(interfaceDePe, { force: true })
  const depoisDeCair = rodar('subir')
  ok('marca que sobrou de uma VPN que caiu não vale: o subir comum conecta com os 5 min e a marca sai', depoisDeCair.saida === 'conectada' && depoisDeCair.armou.join() === '5min' && !existsSync(marca), resumo(depoisDeCair))
  rodar('descer')
  ok('descer com a VPN já fora: idempotente', (() => { const r = rodar('descer'); return r.codigo === 0 && r.saida === 'desconectada' })())
  const estranho = rodar('subir-para-sempre')
  ok('subcomando desconhecido: recusa (código 2) e não mexe em nada', estranho.codigo === 2 && estranho.chamadas.length === 0 && /subir-atividade/.test(estranho.erro), resumo(estranho))
  ok('o homem-morto continua sendo só `pkill -f snx-rs` (um `sh -c` com snx-rs no texto se mataria antes de terminar)', /--on-active="\$\{prazo\}" \\\n\s+--description="[^"]*" \\\n\s+pkill -f snx-rs >/.test(readFileSync(join(RAIZ, 'ponte/vpn.sh'), 'utf8')))
}

console.log('\n(2) a ponte: ambiente.mjs com a snx-rs')
{
  const raiz = mkdtempSync(join(dir, 'ponte-'))
  const acessos = join(raiz, 'acessos')
  const atividades = join(raiz, 'atividades')
  const dkt = join(raiz, 'projetos', 'dkt')
  const outro = join(raiz, 'projetos', 'outro')
  const rein = join(raiz, 'projetos', 'rein')
  mkdirSync(atividades, { recursive: true })
  for (const p of [dkt, outro, rein]) {
    mkdirSync(join(p, '.IA', 'environment'), { recursive: true })
    writeFileSync(join(p, '.IA', 'environment', 'ambientes.json'), JSON.stringify({ homologacao: { host: 'h-hml', pasta: '/var/www/hml', branchBase: 'develop' } }))
  }
  mkdirSync(join(acessos, 'rein', 'vpn'), { recursive: true })
  mkdirSync(join(acessos, 'outro', 'vpn'), { recursive: true })
  mkdirSync(join(acessos, 'dkt'), { recursive: true })
  writeFileSync(join(acessos, 'rein', 'vpn', 'config.json'), JSON.stringify({ tipo: 'openvpn3', perfil: 'ReinVPN' }))
  writeFileSync(join(acessos, 'outro', 'vpn', 'config.json'), JSON.stringify({ tipo: 'nenhuma' }))
  const projetosJson = join(acessos, 'projetos.json')
  writeFileSync(projetosJson, JSON.stringify([{ apelido: 'dkt', pasta: dkt }, { apelido: 'rein', pasta: rein }, { apelido: 'outro', pasta: outro }]))

  // O dublê do sudo e o do vpn.sh guardam o mesmo estado do script de verdade: a interface e a marca.
  const log = join(raiz, 'vpn.log')
  const dePe = join(raiz, 'snx-de-pe')
  const marca = join(raiz, 'marca-snx')
  writeFileSync(log, '')
  const sudo = join(raiz, 'sudo-duble.mjs')
  writeFileSync(
    sudo,
    [
      "import { appendFileSync, rmSync, writeFileSync } from 'node:fs'",
      'const sub = process.argv[process.argv.length - 1]',
      'appendFileSync(process.env.FAKE_VPN_LOG, `snx ${sub}\\n`)',
      "if (process.env.FAKE_SUDO_FALHA === '1') { process.stdout.write('cliente snx-rs não encontrado\\n'); process.exit(1) }",
      "if (sub === 'subir' || sub === 'subir-atividade') writeFileSync(process.env.FAKE_SNX_DE_PE, 'x')",
      "if (sub === 'subir-atividade') writeFileSync(process.env.FAKE_SNX_MARCA, '')",
      "if (sub === 'descer') { rmSync(process.env.FAKE_SNX_DE_PE, { force: true }); rmSync(process.env.FAKE_SNX_MARCA, { force: true }) }",
      "process.stdout.write(sub === 'descer' ? 'desconectada\\n' : 'conectada\\n')"
    ].join('\n') + '\n'
  )
  const vpnSh = join(raiz, 'vpn-sh-duble.mjs')
  writeFileSync(vpnSh, "import { appendFileSync, existsSync } from 'node:fs'\nappendFileSync(process.env.FAKE_VPN_LOG, `snx ${process.argv[2]}\\n`)\nprocess.stdout.write(existsSync(process.env.FAKE_SNX_DE_PE) ? 'conectada\\n' : 'desconectada\\n')\n")
  const openvpn3 = join(raiz, 'openvpn3-duble.mjs')
  writeFileSync(openvpn3, "// SEM_LIMITE\nimport { appendFileSync } from 'node:fs'\nconst [perfil, sub] = process.argv.slice(2)\nappendFileSync(process.env.FAKE_VPN_LOG, `openvpn3 ${sub} ${perfil}\\n`)\nprocess.stdout.write('VPN ' + perfil + (sub === 'estado' ? ': fora.' : ': ok') + '\\n')\n")
  const ssh = join(raiz, 'ssh-duble.mjs')
  writeFileSync(ssh, "process.stdout.write('servidor\\n')\n")
  Object.assign(process.env, {
    AMBIENTE_ACESSOS_DIR: acessos,
    AMBIENTE_PROJETOS_JSON: projetosJson,
    AMBIENTE_ATIVIDADES_DIR: atividades,
    AMBIENTE_VPN_SH: vpnSh,
    AMBIENTE_SUDO_CMD: sudo,
    AMBIENTE_OPENVPN3_SH: openvpn3,
    AMBIENTE_SSH_CMD: ssh,
    AMBIENTE_MARCA_SNX: marca,
    FAKE_VPN_LOG: log,
    FAKE_SNX_DE_PE: dePe,
    FAKE_SNX_MARCA: marca,
    HOME: raiz,
    USERPROFILE: raiz
  })
  const A = await import(pathToFileURL(join(RAIZ, 'ponte/ambiente.mjs')).href + `?t=${Date.now()}`)
  const chamadas = () => readFileSync(log, 'utf8').split('\n').filter(Boolean).join(' | ')
  const limpar = () => writeFileSync(log, '')
  const atividade = (apelido, estado) => {
    const pasta = join(atividades, `${apelido}-2026-12-06-x`)
    mkdirSync(pasta, { recursive: true })
    writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ slug: `${apelido}-2026-12-06-x`, apelido, estado }))
  }

  const semFicha = A.vpnDoProjeto(dkt)
  ok('a DKT sem ficha de rede continua na snx-rs (o projeto de antes das fichas), sem alvos', semFicha.tipo === 'snx-rs' && Array.isArray(semFicha.alvos) && semFicha.alvos.length === 0, JSON.stringify(semFicha))

  limpar()
  const fora = await A.estado(dkt)
  ok('SEM atividade viva: o ciclo de sempre — confere, sobe pelo `subir` comum e DERRUBA no fim', fora.ok && chamadas() === 'snx estado | snx subir | snx descer', `${chamadas()} // ${JSON.stringify(fora)}`)

  atividade('dkt', 'executando')
  limpar()
  const dentro = await A.estado(dkt)
  ok('COM atividade viva: sobe por `subir-atividade` e NÃO derruba depois da operação', dentro.ok && chamadas() === 'snx subir-atividade' && existsSync(marca) && existsSync(dePe), `${chamadas()} // ${JSON.stringify(dentro)}`)
  limpar()
  await A.estado(dkt)
  ok('...a operação seguinte encontra a VPN de pé e a deixa de pé', chamadas() === 'snx subir-atividade' && existsSync(dePe), chamadas())
  limpar()
  const g = await A.garantirVpnDaAtividade(dkt)
  ok('garantirVpnDaAtividade (o preview com "vpn": true): liga a snx-rs, e não devolve mais o "segue o ciclo de cada operação"', g.ok && chamadas() === 'snx subir-atividade' && !/ciclo de cada opera/.test(g.saida), `${g.saida} | ${chamadas()}`)

  limpar()
  const fimComViva = await A.vpnFimDaAtividade(dkt)
  ok('vpnFimDaAtividade com a atividade ainda viva: não derruba', chamadas() === '' && /ainda há atividade viva neste projeto/.test(fimComViva.saida), `${fimComViva.saida} | ${chamadas()}`)
  ok('o vigia com a marca e atividade viva: não derruba', (await A.fecharVpnsSemAtividade()).length === 0 && chamadas() === '', chamadas())
  atividade('dkt', 'concluida')
  limpar()
  const fim = await A.vpnFimDaAtividade(dkt)
  ok('...concluída: derruba, e a marca sai junto', fim.ok && chamadas() === 'snx descer' && !existsSync(marca) && !existsSync(dePe), `${fim.saida} | ${chamadas()}`)
  limpar()
  const semMarca = await A.vpnFimDaAtividade(dkt)
  ok('fim de atividade que não ligou a VPN (sem a marca): nem chama o sudo — quem subiu à mão, derruba', semMarca.ok && chamadas() === '' && /nada a derrubar/.test(semMarca.saida), `${semMarca.saida} | ${chamadas()}`)
  ok('o vigia sem a marca: nada a fazer', (await A.fecharVpnsSemAtividade()).length === 0 && chamadas() === '', chamadas())

  // A garantia do vigia: a atividade foi cancelada pela web e ninguém chamou o fim.
  atividade('dkt', 'executando')
  await A.estado(dkt)
  atividade('dkt', 'cancelada')
  limpar()
  const vigia = await A.fecharVpnsSemAtividade()
  ok('o vigia com a marca e SEM atividade viva: derruba (a garantia de "cai sempre no fim")', vigia.length === 1 && vigia[0].apelido === 'dkt' && vigia[0].ok && chamadas() === 'snx descer' && !existsSync(marca), `${JSON.stringify(vigia)} | ${chamadas()}`)

  // A snx-rs é UMA na máquina: outro projeto que a escolheu na tela Rede divide a mesma VPN.
  writeFileSync(join(acessos, 'outro', 'vpn', 'config.json'), JSON.stringify({ tipo: 'snx-rs', alvos: ['hml.exemplo.test:443'] }))
  atividade('outro', 'executando')
  await A.estado(outro)
  limpar()
  const fimDaDkt = await A.vpnFimDaAtividade(dkt)
  ok('o fim de uma atividade da DKT não derruba a snx-rs que a atividade de OUTRO projeto está usando, e diz quem a segura', chamadas() === '' && fimDaDkt.saida.includes('em outro, que usa a mesma VPN'), `${fimDaDkt.saida} | ${chamadas()}`)
  ok('...nem o vigia', (await A.fecharVpnsSemAtividade()).length === 0 && chamadas() === '', chamadas())
  atividade('outro', 'concluida')
  limpar()
  const umaVez = await A.fecharVpnsSemAtividade()
  ok('sem atividade viva em nenhum projeto da snx-rs: o vigia derruba UMA vez (não uma por projeto)', umaVez.length === 1 && chamadas() === 'snx descer', `${JSON.stringify(umaVez)} | ${chamadas()}`)

  // VPNs diferentes não se seguram: a atividade da REIN (openvpn3) não mantém a snx-rs de pé, nem o contrário.
  atividade('rein', 'executando')
  atividade('dkt', 'executando')
  await A.estado(dkt)
  atividade('dkt', 'concluida')
  limpar()
  const fimComReinViva = await A.vpnFimDaAtividade(dkt)
  ok('atividade viva na REIN (outra VPN) não segura a snx-rs da DKT', fimComReinViva.ok && chamadas() === 'snx descer', `${fimComReinViva.saida} | ${chamadas()}`)
  ok('...e atividadeVivaNoPerfil da ReinVPN segue olhando só o perfil', JSON.stringify(A.atividadeVivaNoPerfil('ReinVPN', 'rein')) === JSON.stringify({ apelido: 'rein', slug: 'rein-2026-12-06-x' }))
  atividade('rein', 'concluida')

  // A chamada de API e de tela (`garantirVpnParaUrl`): a ficha da tela Rede, com os endereços atrás da VPN.
  mkdirSync(join(acessos, 'dkt', 'vpn'), { recursive: true })
  writeFileSync(join(acessos, 'dkt', 'vpn', 'config.json'), JSON.stringify({ tipo: 'snx-rs', perfil: null, alvos: ['hml.dkt.exemplo.test:443'] }))
  const comFicha = A.vpnDoProjeto(dkt)
  ok('com a ficha da tela Rede: snx-rs com os alvos declarados', comFicha.tipo === 'snx-rs' && comFicha.alvos.join() === 'hml.dkt.exemplo.test:443', JSON.stringify(comFicha))
  const U = (r) => `${r.ok}/${r.ligou}`
  atividade('dkt', 'qa')
  limpar()
  const naoAlvo = await A.garantirVpnParaUrl(dkt, 'https://publico.exemplo.test/')
  ok('host que não é alvo declarado: a VPN não sobe antes da chamada', U(naoAlvo) === 'true/false' && chamadas() === '', `${U(naoAlvo)} | ${chamadas()}`)
  const alvo = await A.garantirVpnParaUrl(dkt, 'https://hml.dkt.exemplo.test/login')
  ok('host declarado como alvo: sobe ANTES da chamada, como VPN da atividade, e diz que ligou', U(alvo) === 'true/true' && chamadas() === 'snx estado | snx subir-atividade', `${U(alvo)} | ${chamadas()}`)
  limpar()
  const jaDePe = await A.garantirVpnParaUrl(dkt, 'https://hml.dkt.exemplo.test/pedidos')
  ok('com a VPN da atividade já de pé: só confere, não chama o sudo a cada tela', U(jaDePe) === 'true/false' && chamadas() === 'snx estado', `${U(jaDePe)} | ${chamadas()}`)
  await A.vpnDescer(dkt)
  limpar()
  const depoisDeFalha = await A.garantirVpnParaUrl(dkt, 'https://publico.exemplo.test/', { depoisDeFalha: true })
  ok('a conexão falhou com a VPN FORA: sobe mesmo sem ser alvo, e quem chamou repete', U(depoisDeFalha) === 'true/true' && chamadas() === 'snx estado | snx subir-atividade', `${U(depoisDeFalha)} | ${chamadas()}`)
  limpar()
  const falhaDePe = await A.garantirVpnParaUrl(dkt, 'https://publico.exemplo.test/', { depoisDeFalha: true })
  ok('a conexão falhou com a VPN JÁ de pé: a falha não é dela, nada sobe', U(falhaDePe) === 'true/false' && chamadas() === 'snx estado', `${U(falhaDePe)} | ${chamadas()}`)
  atividade('dkt', 'concluida')
  await A.vpnFimDaAtividade(dkt)
  limpar()
  const semAtividade = await A.garantirVpnParaUrl(dkt, 'https://hml.dkt.exemplo.test/login', { depoisDeFalha: true })
  ok('sem atividade viva a VPN da atividade não se aplica (a conversa e o botão seguem com os 5 min)', U(semAtividade) === 'true/false' && chamadas() === '', `${U(semAtividade)} | ${chamadas()}`)

  // A VPN que não sobe barra a operação com o motivo, sem tentar o servidor.
  atividade('dkt', 'executando')
  process.env.FAKE_SUDO_FALHA = '1'
  limpar()
  const naoSubiu = await A.estado(dkt)
  delete process.env.FAKE_SUDO_FALHA
  ok('VPN da atividade que não sobe: a operação para com o motivo', naoSubiu.ok === false && /VPN não subiu: cliente snx-rs não encontrado/.test(naoSubiu.saida) && chamadas() === 'snx subir-atividade', `${JSON.stringify(naoSubiu)} | ${chamadas()}`)
  atividade('dkt', 'concluida')
}

console.log('\n(3) o que a Arquiteta lê: estadoDaVpn.ts')
{
  const saida = join(dir, 'estadoDaVpn.mjs')
  buildSync({ entryPoints: ['src/main/estadoDaVpn.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: saida, logLevel: 'error' })
  const E = await import(pathToFileURL(saida).href)
  const home = mkdtempSync(join(dir, 'home-'))
  const marca = join(home, 'marca-snx')
  process.env.AMBIENTE_MARCA_SNX = marca
  const timers = 'Sun 2026-12-06 20:32:18 UTC  11h left Sun 2026-12-06 08:32:18 UTC 1min ago mikoshi-vpn-morto.timer mikoshi-vpn-morto.service\n'
  const leitor = (saidas) => (cmd, args) => saidas[`${cmd} ${args.join(' ')}`] ?? null
  const dePe = { 'ip -o link show': '1: lo: <LOOPBACK>\n7: snx-tun: <POINTOPOINT>\n', 'systemctl list-timers --all --no-pager --no-legend': timers }
  const comTimer = E.lerEstadoDaVpn(home, 'dkt', leitor(dePe))
  ok('a DKT sem ficha: snx-rs, ligada, com o timer do homem-morto (a VPN de uma operação ou do botão)', comTimer.tipo === 'snx-rs' && comTimer.estado === 'ligada' && comTimer.ate === '2026-12-06T20:32:18.000Z' && !comTimer.semLimite, JSON.stringify(comTimer))
  writeFileSync(marca, '')
  const daAtividade = E.lerEstadoDaVpn(home, 'dkt', leitor(dePe))
  const texto = E.textoDoEstadoDaVpn(daAtividade)
  ok('com a marca: é a VPN da atividade, e o timer de 12 h (rede de segurança) NÃO aparece como prazo', daAtividade.semLimite === true && !daAtividade.ate, JSON.stringify(daAtividade))
  ok('o texto diz que ela fica de pé até o fim da atividade, sem prometer "sem desligamento automático", e não manda pedir ao Jean', /LIGADA, é a VPN da atividade: fica de pé até o fim dela\./.test(texto) && !/sem desligamento automático/.test(texto) && !/dispara às/.test(texto) && /Nunca peça ao Jean para ligar a VPN/.test(texto), texto)
  const desligada = E.lerEstadoDaVpn(home, 'dkt', leitor({ 'ip -o link show': '1: lo: <LOOPBACK>\n' }))
  ok('marca que sobrou com a interface fora: DESLIGADA (a marca sozinha não liga nada)', desligada.estado === 'desligada' && /DESLIGADA agora/.test(E.textoDoEstadoDaVpn(desligada)), JSON.stringify(desligada))
  rmSync(marca, { force: true })
  ok('marcaDaSnx: o caminho do script quando ninguém troca', (() => { const antes = process.env.AMBIENTE_MARCA_SNX; delete process.env.AMBIENTE_MARCA_SNX; const m = E.marcaDaSnx(); process.env.AMBIENTE_MARCA_SNX = antes; return m === '/run/mikoshi-vpn-snx.atividade' })())
  ok('...e é o mesmo do vpn.sh e do ambiente.mjs', readFileSync(join(RAIZ, 'ponte/vpn.sh'), 'utf8').includes('MARCA_ATIVIDADE="/run/mikoshi-vpn-snx.atividade"') && readFileSync(join(RAIZ, 'ponte/ambiente.mjs'), 'utf8').includes("process.env.AMBIENTE_MARCA_SNX || '/run/mikoshi-vpn-snx.atividade'"))

  const acessos = join(home, 'acessos')
  mkdirSync(join(acessos, 'rein', 'vpn'), { recursive: true })
  ok('projetoPodeTerVpn: a DKT sem ficha tem (a snx-rs de antes das fichas)', E.projetoPodeTerVpn(acessos, 'dkt') === true)
  ok('...projeto comum sem ficha não tem', E.projetoPodeTerVpn(acessos, 'rein') === false && E.projetoPodeTerVpn(acessos, 'laboratorio') === false)
  writeFileSync(join(acessos, 'rein', 'vpn', 'config.json'), JSON.stringify({ tipo: 'openvpn3', perfil: 'ReinVPN' }))
  ok('...e com a ficha, tem', E.projetoPodeTerVpn(acessos, 'rein') === true)
}

console.log('\n(4) os fechamentos que só conheciam a openvpn3')
{
  const arquiteta = readFileSync(join(RAIZ, 'src/main/arquiteta.ts'), 'utf8')
  const i = arquiteta.indexOf('async function derrubarVpnDaAtividade(')
  const j = arquiteta.indexOf('function vpnDaChamadaDe(')
  ok('o fim da atividade (derrubarVpnDaAtividade) pergunta por projetoPodeTerVpn, não só pela ficha', i > 0 && arquiteta.slice(i, i + 900).includes('projetoPodeTerVpn(') && !arquiteta.slice(i, i + 900).includes("'vpn', 'config.json'"))
  ok('a VPN da chamada de API e de tela (vpnDaChamadaDe) também', j > 0 && arquiteta.slice(j, j + 900).includes('projetoPodeTerVpn(') && !arquiteta.slice(j, j + 900).includes("'vpn', 'config.json'"))
  const ponte = readFileSync(join(RAIZ, 'ponte/ponte-arquiteta.mjs'), 'utf8')
  ok('o fechar da rodada de teste (tratarVpn) derruba a snx-rs também', ponte.includes("if (tipo !== 'openvpn3' && tipo !== 'snx-rs') return { acao: 'sem-vpn'"))
  const sudoers = readFileSync(join(RAIZ, 'ponte/mikoshi-vpn.sudoers'), 'utf8')
  ok('a regra de sudo documentada libera o subcomando novo', sudoers.includes('/home/jean/mikoshi-ponte/vpn.sh subir-atividade'))
}

console.log(`\n${total - falhas}/${total} ok`)
process.exit(falhas ? 1 : 0)
