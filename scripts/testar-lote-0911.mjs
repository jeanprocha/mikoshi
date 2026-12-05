#!/usr/bin/env node
/**
 * TESTE SECO do lote de 09/11 (avaliação da atividade do preview com a fonte ctrle da REIN: 3h40, 151 min de espera do Jean,
 * 14 cartões — 6 só de VPN —, 10 triagens e 4 rodadas da QA sem nenhum preview de pé).
 *
 *   node scripts/testar-lote-0911.mjs
 *
 *  (1) VPN da atividade (ponte/ambiente.mjs): com atividade viva a openvpn3 sobe com VPN_LIMITE=0 e NÃO cai depois da
 *      operação; sem atividade, o ciclo de sempre; `vpnFimDaAtividade` e `fecharVpnsSemAtividade` derrubam no fim;
 *  (2) o estado da VPN lê o timer DESTE perfil e a marca "sem limite" (a parte de `estadoDaVpn.ts` está no
 *      `testar-contexto-arquiteta.mjs`); aqui, o preview.json com "vpn": true;
 *  (3) a pergunta que manda o Jean ligar a VPN ou desligar o timer é reconhecida (e a que pergunta de outra máquina, não);
 *  (4) o techlead lê o diff da fase por `ler_diff_da_fase` (o delta, em pedaços), e o pacote grava `fase-N.delta.diff`;
 *  (5) `casosPedidosNoPlano`: os casos do campo "teste" do plano;
 *  (6) a QA cujo preview não subiu: `motivoDoPreviewQueNaoSubiu` e a rodada que não conta no teto.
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
const dir = mkdtempSync(join(DIST_TESTE, 'lote-0911-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}

console.log('(1) VPN da atividade — ponte/ambiente.mjs')
{
  const raiz = mkdtempSync(join(dir, 'vpn-'))
  const acessos = join(raiz, 'acessos')
  const atividades = join(raiz, 'atividades')
  const projeto = join(raiz, 'projetos', 'rein')
  mkdirSync(join(acessos, 'rein', 'vpn'), { recursive: true })
  mkdirSync(atividades, { recursive: true })
  mkdirSync(join(projeto, '.IA', 'environment'), { recursive: true })
  writeFileSync(join(acessos, 'rein', 'vpn', 'config.json'), JSON.stringify({ tipo: 'openvpn3', perfil: 'ReinVPN' }))
  writeFileSync(join(acessos, 'projetos.json'), JSON.stringify([{ apelido: 'rein', pasta: projeto }]))
  writeFileSync(join(projeto, '.IA', 'environment', 'ambientes.json'), JSON.stringify({ homologacao: { host: 'h-hml', pasta: '/var/www/hml', branchBase: 'homolog' } }))
  // Dublê do vpn-openvpn3.sh: anota "<subcomando> LIMITE=<VPN_LIMITE>"; o estado diz "fora" (ninguém subiu à mão).
  const log = join(raiz, 'vpn.log')
  writeFileSync(log, '')
  const duble = join(raiz, 'vpn-duble.mjs')
  writeFileSync(duble, "// SEM_LIMITE (o script novo conhece VPN_LIMITE=0)\nimport { appendFileSync } from 'node:fs'\nconst [perfil, sub] = process.argv.slice(2)\nappendFileSync(process.env.FAKE_VPN_LOG, `${sub} ${perfil} LIMITE=${process.env.VPN_LIMITE ?? ''}\\n`)\nif (sub === 'estado') process.stdout.write('VPN ' + perfil + (process.env.FAKE_VPN_DE_PE === '1' ? ': de pé.' : ': fora.') + '\\n')\nelse process.stdout.write('VPN ' + perfil + ': ok\\n')\n")
  const ssh = join(raiz, 'ssh-duble.mjs')
  writeFileSync(ssh, "process.stdout.write('servidor\\n')\n")
  Object.assign(process.env, {
    AMBIENTE_ACESSOS_DIR: acessos,
    AMBIENTE_PROJETOS_JSON: join(acessos, 'projetos.json'),
    AMBIENTE_ATIVIDADES_DIR: atividades,
    AMBIENTE_OPENVPN3_SH: duble,
    AMBIENTE_SSH_CMD: ssh,
    FAKE_VPN_LOG: log,
    HOME: raiz,
    USERPROFILE: raiz
  })
  const A = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ambiente.mjs')).href + `?t=${Date.now()}`)
  const chamadas = () => readFileSync(log, 'utf8').split('\n').filter(Boolean)
  const limpar = () => writeFileSync(log, '')

  ok('sem atividade viva: atividadeViva é null', A.atividadeViva('rein') === null)
  limpar()
  const r0 = await A.estado(projeto)
  ok('sem atividade: o ciclo de sempre — confere, sobe com o limite padrão e DERRUBA no fim', chamadas().join(' | ') === 'estado ReinVPN LIMITE= | subir ReinVPN LIMITE= | descer ReinVPN LIMITE=', chamadas().join(' | ') + ' // ' + JSON.stringify(r0))

  const pastaAtiv = join(atividades, 'rein-2026-11-09-x')
  mkdirSync(pastaAtiv)
  const gravarAtiv = (estado) => writeFileSync(join(pastaAtiv, 'atividade.json'), JSON.stringify({ slug: 'rein-2026-11-09-x', apelido: 'rein', estado }))
  gravarAtiv('registrada')
  ok('atividade "registrada" não é viva', A.atividadeViva('rein') === null)
  gravarAtiv('executando')
  ok('atividade "executando" é viva (o slug)', A.atividadeViva('rein') === 'rein-2026-11-09-x')
  ok('...e só do apelido dela', A.atividadeViva('dkt') === null)
  limpar()
  const r = await A.estado(projeto)
  ok('com atividade viva: sobe com VPN_LIMITE=0 e NÃO derruba depois da operação', r.ok && chamadas().join(' | ') === 'subir ReinVPN LIMITE=0', chamadas().join(' | '))
  limpar()
  await A.vpnFimDaAtividade(projeto)
  ok('vpnFimDaAtividade com a atividade ainda viva: não derruba', chamadas().length === 0, chamadas().join(' | '))
  gravarAtiv('concluida')
  await A.vpnFimDaAtividade(projeto)
  ok('...concluída: derruba', chamadas().join(' | ') === 'descer ReinVPN LIMITE=', chamadas().join(' | '))

  ok('marcaSemLimite: o mesmo nome de unidade do script (vpn-reinvpn-limite)', A.marcaSemLimite('ReinVPN', raiz) === join(raiz, '.cache', 'vpn-reinvpn-limite.sem-limite'))
  limpar()
  ok('fecharVpnsSemAtividade sem a marca: nada a fazer', (await A.fecharVpnsSemAtividade()).length === 0 && chamadas().length === 0)
  mkdirSync(join(raiz, '.cache'), { recursive: true })
  writeFileSync(A.marcaSemLimite('ReinVPN'), 'x')
  gravarAtiv('qa')
  ok('...com a marca e atividade viva: não derruba', (await A.fecharVpnsSemAtividade()).length === 0 && chamadas().length === 0)
  gravarAtiv('cancelada')
  const feitos = await A.fecharVpnsSemAtividade()
  ok('...com a marca e sem atividade viva: derruba (a garantia do vigia)', feitos.length === 1 && feitos[0].apelido === 'rein' && chamadas().join(' | ') === 'descer ReinVPN LIMITE=', JSON.stringify(feitos))

  // --- 05/12: a VPN é do PERFIL. REIN e Reforma Tributária usam o mesmo, e em 04/12 o vigia a derrubou 22 vezes "em nome" da
  // Reforma (sem atividade) enquanto atividades da REIN rodavam nela.
  const reforma = join(raiz, 'projetos', 'reforma')
  const outra = join(raiz, 'projetos', 'outra')
  for (const [apelido, perfil] of [['reforma', 'ReinVPN'], ['outra', 'OutraVPN']]) {
    mkdirSync(join(acessos, apelido, 'vpn'), { recursive: true })
    writeFileSync(join(acessos, apelido, 'vpn', 'config.json'), JSON.stringify({ tipo: 'openvpn3', perfil }))
  }
  // A Reforma vem ANTES na lista, de propósito: era olhando o projeto parado primeiro que o vigia derrubava a VPN do outro.
  writeFileSync(join(acessos, 'projetos.json'), JSON.stringify([{ apelido: 'reforma', pasta: reforma }, { apelido: 'rein', pasta: projeto }, { apelido: 'outra', pasta: outra }]))
  gravarAtiv('executando')
  ok('atividadeVivaNoPerfil: acha a atividade viva do OUTRO projeto que usa o mesmo perfil', JSON.stringify(A.atividadeVivaNoPerfil('ReinVPN', 'reforma')) === JSON.stringify({ apelido: 'rein', slug: 'rein-2026-11-09-x' }), JSON.stringify(A.atividadeVivaNoPerfil('ReinVPN', 'reforma')))
  ok('...e perfil diferente não segura ninguém', A.atividadeVivaNoPerfil('OutraVPN', 'outra') === null)
  writeFileSync(A.marcaSemLimite('ReinVPN'), 'x')
  limpar()
  const comOutroVivo = await A.fecharVpnsSemAtividade()
  ok('o vigia NÃO derruba a VPN compartilhada: a Reforma está parada, mas a REIN tem atividade viva no mesmo perfil', comOutroVivo.length === 0 && chamadas().length === 0, `${JSON.stringify(comOutroVivo)} | ${chamadas().join(' | ')}`)
  const fimDaReforma = await A.vpnFimDaAtividade(reforma)
  ok('o fim de uma atividade da Reforma também não derruba, e diz quem a segura', chamadas().length === 0 && fimDaReforma.saida.includes('em rein, que usa a mesma VPN'), `${fimDaReforma.saida} | ${chamadas().join(' | ')}`)
  gravarAtiv('concluida')
  limpar()
  const semNinguem = await A.fecharVpnsSemAtividade()
  ok('sem atividade viva em NENHUM projeto do perfil: o vigia derruba, e UMA vez só (não uma por projeto)', semNinguem.length === 1 && chamadas().join(' | ') === 'descer ReinVPN LIMITE=', `${JSON.stringify(semNinguem)} | ${chamadas().join(' | ')}`)
  writeFileSync(A.marcaSemLimite('OutraVPN'), 'x')
  gravarAtiv('executando')
  limpar()
  const doisPerfis = await A.fecharVpnsSemAtividade()
  ok('cada perfil é decidido à parte: o que tem atividade fica, o que não tem cai', doisPerfis.length === 1 && doisPerfis[0].apelido === 'outra' && chamadas().join(' | ') === 'descer OutraVPN LIMITE=', `${JSON.stringify(doisPerfis)} | ${chamadas().join(' | ')}`)
  rmSync(A.marcaSemLimite('OutraVPN'), { force: true })
  rmSync(A.marcaSemLimite('ReinVPN'), { force: true })

  // --- 05/12: a VPN da atividade para a chamada de API e de tela (`garantirVpnParaUrl`)
  writeFileSync(join(acessos, 'rein', 'vpn', 'config.json'), JSON.stringify({ tipo: 'openvpn3', perfil: 'ReinVPN', alvos: ['interno.exemplo.test:8080', 'Banco.Exemplo.Test:3306'] }))
  const U = (r) => `${r.ok}/${r.ligou}`
  gravarAtiv('executando')
  limpar()
  const naoAlvo = await A.garantirVpnParaUrl(projeto, 'https://publico.exemplo.test/v1')
  ok('host que não é alvo declarado: a VPN não sobe antes da chamada (subir na VPS derruba a do Jean)', U(naoAlvo) === 'true/false' && chamadas().length === 0, `${U(naoAlvo)} | ${chamadas().join(' | ')}`)
  const alvo = await A.garantirVpnParaUrl(projeto, 'http://interno.exemplo.test:8080/api/x')
  ok('host declarado como alvo (com qualquer porta e caminho): sobe ANTES, sem limite, e diz que ligou', U(alvo) === 'true/true' && chamadas().join(' | ') === 'estado ReinVPN LIMITE= | subir ReinVPN LIMITE=0', `${U(alvo)} | ${chamadas().join(' | ')}`)
  limpar()
  const alvoEmOutraCaixa = await A.garantirVpnParaUrl(projeto, 'http://BANCO.exemplo.test/')
  ok('o host do alvo casa sem diferença de caixa e sem olhar a porta', U(alvoEmOutraCaixa) === 'true/true', U(alvoEmOutraCaixa))
  limpar()
  const depois = await A.garantirVpnParaUrl(projeto, 'https://publico.exemplo.test/v1', { depoisDeFalha: true })
  ok('a conexão falhou e a VPN estava FORA: sobe mesmo sem ser alvo, e quem chamou repete', U(depois) === 'true/true' && chamadas().join(' | ') === 'estado ReinVPN LIMITE= | subir ReinVPN LIMITE=0', `${U(depois)} | ${chamadas().join(' | ')}`)
  process.env.FAKE_VPN_DE_PE = '1'
  limpar()
  const depoisDePe = await A.garantirVpnParaUrl(projeto, 'https://publico.exemplo.test/v1', { depoisDeFalha: true })
  ok('a conexão falhou com a VPN JÁ de pé: a falha não é dela, nada sobe e ninguém repete', U(depoisDePe) === 'true/false' && chamadas().join(' | ') === 'estado ReinVPN LIMITE=', `${U(depoisDePe)} | ${chamadas().join(' | ')}`)
  limpar()
  const dePeComTimer = await A.garantirVpnParaUrl(projeto, 'http://interno.exemplo.test:8080/api/x')
  ok('alvo com a VPN de pé pelo BOTÃO (com timer, sem a marca): vira VPN da atividade, para não cair no meio dela', U(dePeComTimer) === 'true/false' && chamadas().join(' | ') === 'estado ReinVPN LIMITE= | subir ReinVPN LIMITE=0', `${U(dePeComTimer)} | ${chamadas().join(' | ')}`)
  writeFileSync(A.marcaSemLimite('ReinVPN'), 'x')
  limpar()
  const jaDaAtividade = await A.garantirVpnParaUrl(projeto, 'http://interno.exemplo.test:8080/api/x')
  ok('alvo com a VPN da atividade já de pé: só confere, não chama o subir a cada chamada de API', U(jaDaAtividade) === 'true/false' && chamadas().join(' | ') === 'estado ReinVPN LIMITE=', `${U(jaDaAtividade)} | ${chamadas().join(' | ')}`)
  rmSync(A.marcaSemLimite('ReinVPN'), { force: true })
  delete process.env.FAKE_VPN_DE_PE
  gravarAtiv('concluida')
  limpar()
  const semAtividade = await A.garantirVpnParaUrl(projeto, 'http://interno.exemplo.test:8080/api/x', { depoisDeFalha: true })
  ok('sem atividade viva do projeto a VPN da atividade não se aplica', U(semAtividade) === 'true/false' && chamadas().length === 0, `${U(semAtividade)} | ${chamadas().join(' | ')}`)

  writeFileSync(join(acessos, 'rein', 'vpn', 'config.json'), JSON.stringify({ tipo: 'nenhuma' }))
  gravarAtiv('executando')
  limpar()
  ok('projeto sem VPN: garantirVpnParaUrl não chama o script nem depois de falha', U(await A.garantirVpnParaUrl(projeto, 'http://interno.exemplo.test:8080/', { depoisDeFalha: true })) === 'true/false' && chamadas().length === 0)
  ok('projeto sem VPN: garantirVpnDaAtividade não chama o script', (await A.garantirVpnDaAtividade(projeto)).ok && chamadas().length === 0)
  const antigo = join(raiz, 'vpn-antigo.sh')
  writeFileSync(antigo, '#!/usr/bin/env bash\nLIMITE="${VPN_LIMITE:-300}"\n')
  ok('09/11: o script novo (com SEM_LIMITE) é reconhecido; o antigo, que lê 0 como "derrubar já", não', A.scriptConheceSemLimite(duble) && !A.scriptConheceSemLimite(antigo) && !A.scriptConheceSemLimite(join(raiz, 'nao-existe.sh')))
  const vigia = readFileSync(join(process.cwd(), 'ponte', 'vigia.mjs'), 'utf8')
  ok('o vigia de 5 min chama fecharVpnsSemAtividade depois do main', /main\(\)\s*\n\s*await fecharVpnsOrfas\(\)/.test(vigia) && vigia.includes('fecharVpnsSemAtividade'))
}

console.log('\n(2) preview.json com "vpn": true')
{
  const P = await empacotar('src/main/preview.ts', 'preview.mjs')
  const projeto = mkdtempSync(join(dir, 'projeto-'))
  mkdirSync(join(projeto, '.IA', 'environment'), { recursive: true })
  const gravar = (c) => writeFileSync(join(projeto, '.IA', 'environment', 'preview.json'), JSON.stringify(c))
  gravar({ repositorio: 'Ctrle7Web', comando: 'npm run preview:atividade', env: { PREVIEW_FONTE: 'ctrle' }, vpn: true })
  ok('"vpn": true passa', P.lerConfigPreview(projeto).vpn === true)
  gravar({ comando: 'npm run preview:atividade', vpn: 'sim' })
  ok('...qualquer outro valor cai (a demonstração não liga VPN)', P.lerConfigPreview(projeto).vpn === undefined)
}

console.log('\n(3) a pergunta que manda o Jean ligar a VPN')
{
  const Q = await empacotar('src/main/arquiteta.ts', 'arquiteta.mjs')
  const pede = Q.pedeAoJeanParaLigarAVpn
  ok('"A VPN já está ligada de novo, sem o desligamento automático?" / "VPN religada e sem timer"', pede('A VPN já está ligada de novo, sem o desligamento automático vencer no meio?', [{ rotulo: 'VPN religada e sem timer' }, { rotulo: 'Ainda não' }]))
  ok('"Como você prefere que ela fique ligada?" / "Religuei sem timer"', pede('Pela regra da raiz, só você liga a VPN. Como você prefere?', [{ rotulo: 'Religuei sem timer' }]))
  ok('"Desliguei o timer" da ReinVPN', pede('O timer da ReinVPN continua ativo. Como seguimos?', [{ rotulo: 'Desliguei o timer' }, { rotulo: 'QA corre já com o timer' }]))
  ok('a pergunta que a recusa manda fazer (outra máquina com o mesmo login) passa', !pede('A ReinVPN cai a cada 4 min: você está ligado nela em outra máquina com o mesmo login?', [{ rotulo: 'Sim, desligo lá' }]))
  ok('pergunta sem VPN passa', !pede('Libera uma 3ª rodada de QA depois da correção?', [{ rotulo: 'Liberar 3ª rodada' }]))
}

console.log('\n(4) o techlead lê o diff da fase')
{
  const T = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'techlead.mjs')
  const pasta = mkdtempSync(join(dir, 'ativ-'))
  mkdirSync(join(pasta, 'fases'))
  const bloco = (arq, n) => `diff --git a/${arq} b/${arq}\n--- a/${arq}\n+++ b/${arq}\n@@ -0,0 +1,${n} @@\n${Array.from({ length: n }, (_, i) => `+linha ${i} de ${arq}`).join('\n')}\n`
  const antes = bloco('Web/a.js', 10)
  writeFileSync(join(pasta, 'fases', 'fase-1.diff'), antes)
  const depois = antes + bloco('Web/b.js', 2000)
  const pacote = T.gravarPacoteDaFase({ pasta }, { numero: 2, tentativa: 1 }, depois, 'feito')
  const delta = readFileSync(join(pasta, 'fases', 'fase-2.delta.diff'), 'utf8')
  ok('o pacote grava fase-2.delta.diff só com o arquivo desta fase; fase-2.diff segue o acumulado', pacote.gravou && delta.includes('Web/b.js') && !delta.includes('Web/a.js') && readFileSync(join(pasta, 'fases', 'fase-2.diff'), 'utf8').includes('Web/a.js'))
  ok('o pacote manda ler com ler_diff_da_fase, não com Read', pacote.texto.includes('ler_diff_da_fase') && !pacote.texto.includes('com Read'), pacote.texto.slice(0, 600))
  const p1 = T.lerDiffDaFase(pasta, { numero: 2 })
  ok('1º pedaço: até o teto, diz de onde continuar', p1.ok && p1.texto.includes(`caracteres 0–${T.TETO_DO_PEDACO_DO_DIFF} de ${delta.length}`) && p1.texto.includes(`de ${T.TETO_DO_PEDACO_DO_DIFF};`), p1.texto.slice(0, 200))
  const p2 = T.lerDiffDaFase(pasta, { numero: 2, de: T.TETO_DO_PEDACO_DO_DIFF })
  ok('...o pedaço seguinte chega ao fim', p2.ok && p2.texto.includes('(fim do diff)'))
  const velho = T.lerDiffDaFase(pasta, { numero: 1 })
  ok('pacote antigo (sem delta): o acumulado, avisado', velho.ok && velho.texto.includes('pacote antigo'))
  ok('fase sem diff gravado: recusa que explica', !T.lerDiffDaFase(pasta, { numero: 9 }).ok)
  const D = await empacotar('src/main/agentes/descricoes.ts', 'descricoes.mjs')
  const P = await empacotar('src/main/agentes/papeis.ts', 'papeis.mjs')
  ok('ler_diff_da_fase é do techlead e tem descrição', P.FERRAMENTAS_POR_PAPEL.techlead.includes('ler_diff_da_fase') && /não conta como observação/i.test(D.DESCRICAO_LER_DIFF_DA_FASE))
  const todas = Object.values(D).filter((v) => typeof v === 'string').join('\n')
  ok('nenhum texto do techlead manda ler o diff "com Read"', !/fase-N\.diff\\?`?,? com Read|leia com Read antes de julgar_fase/.test(todas))
}

console.log('\n(5) os casos que o plano pede')
{
  const T = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'techlead2.mjs')
  const teste =
    "Arquivo novo testes/visual/lib/config-ctrle.test.js (vitest). Casos: arquivo inexistente → erro com o caminho; permissão 644 → erro de permissão; falta HML_COPIA_SENHA e CTRLE_URL → erro lista os dois nomes; montarEnvApi('ctrle', …) → FONTE_DADOS=ctrle; montarEnvApi sem fonte → FONTE_DADOS=demo; guarda com DB_HOST igual ao host da homologação → lança. Passou: todos verdes."
  const casos = T.casosPedidosNoPlano(teste)
  ok('o teste da fase 1 do preview ctrle: 6 casos', casos.length === 6, JSON.stringify(casos))
  ok('sem "Casos:": nenhum', T.casosPedidosNoPlano('npm test -- testes/visual verde').length === 0)
  ok('em lista com hífens também', T.casosPedidosNoPlano('Casos:\n- vazio dá erro\n- cheio passa\nPassou: verde').length === 2)
}

console.log('\n(6) a QA cujo preview não subiu')
{
  const Q = await empacotar('src/main/agentes/ferramentas-qa.ts', 'qa.mjs')
  const pasta = mkdtempSync(join(dir, 'qa-'))
  ok('sem preview.log: null', Q.motivoDoPreviewQueNaoSubiu(pasta) === null)
  writeFileSync(join(pasta, 'preview.log'), '[ponte] npm run preview\n[copia] subindo MariaDB\n[preview] não subiu: o mariadb-dump da homologação falhou\n')
  ok('com a linha "[preview] não subiu" e nada de pé: a linha', Q.motivoDoPreviewQueNaoSubiu(pasta) === '[preview] não subiu: o mariadb-dump da homologação falhou')
  writeFileSync(join(pasta, 'preview.log'), '[preview] modo ctrle: não alcancei o banco da homologação — a ReinVPN está de pé?\n')
  ok('"não alcancei" também', Q.motivoDoPreviewQueNaoSubiu(pasta)?.includes('não alcancei'))

  const S = await empacotar('src/main/atividades.ts', 'atividades.mjs')
  const home = mkdtempSync(join(dir, 'home-'))
  const svc = new S.AtividadeService({ home, projeto: { apelido: 'lab', pasta: join(home, 'projetos', 'lab') }, aoMudar: () => {} })
  const caminho = (() => {
    const raiz = join(home, 'atividades', 'lab-2026-11-09-y')
    mkdirSync(raiz, { recursive: true })
    writeFileSync(join(raiz, 'atividade.json'), JSON.stringify({ slug: 'lab-2026-11-09-y', apelido: 'lab', titulo: 'y', objetivo: 'y', estado: 'qa', fases: [], pasta: raiz, criadaEm: new Date().toISOString(), custoFasesUsd: 0, qa: { exigida: true, rodada: 0 } }))
    return join(raiz, 'atividade.json')
  })()
  const naoProvado = { veredito: 'reprovado', criterios: [{ id: 'C1', resultado: 'nao-provado', porque: 'o preview não subiu' }] }
  const r1 = svc.registrarVereditoQa(naoProvado, { previewNaoSubiu: '[preview] não subiu: dump' })
  const a1 = JSON.parse(readFileSync(caminho, 'utf8'))
  ok('preview que não subiu + tudo nao-provado: a rodada NÃO conta, volta ao techlead', r1.ok && a1.qa.rodada === 0 && a1.qa.rodadasSemPreview === 1 && a1.estado === 'executando' && /NÃO conta/.test(r1.mensagem), JSON.stringify({ r1, qa: a1.qa, estado: a1.estado }))
  a1.estado = 'qa'
  writeFileSync(caminho, JSON.stringify(a1))
  svc.registrarVereditoQa(naoProvado, { previewNaoSubiu: '[preview] não subiu: dump' })
  const a2 = JSON.parse(readFileSync(caminho, 'utf8'))
  a2.estado = 'qa'
  writeFileSync(caminho, JSON.stringify(a2))
  const r3 = svc.registrarVereditoQa(naoProvado, { previewNaoSubiu: '[preview] não subiu: dump' })
  const a3 = JSON.parse(readFileSync(caminho, 'utf8'))
  ok(`depois de ${2} rodadas sem preview, a seguinte CONTA (não vira laço)`, a2.qa.rodadasSemPreview === 2 && a3.qa.rodada === 1 && r3.ok, JSON.stringify(a3.qa))
  a3.estado = 'qa'
  a3.qa = { exigida: true, rodada: 0 }
  writeFileSync(caminho, JSON.stringify(a3))
  svc.registrarVereditoQa(naoProvado)
  ok('sem o motivo do preview: conta como sempre', JSON.parse(readFileSync(caminho, 'utf8')).qa.rodada === 1)
  ok('existsSync de sanidade', existsSync(caminho))
}

console.log('\n(7) julgar_fase com diff vazio e arquivo mudado (fora do git, ou já commitado)')
{
  const T = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'techlead3.mjs')
  const projeto = mkdtempSync(join(dir, 'raiz-'))
  mkdirSync(join(projeto, 'docs', '.IA', 'environment'), { recursive: true })
  const antes = new Date(Date.now() - 60_000).toISOString()
  writeFileSync(join(projeto, 'docs', '.IA', 'environment', 'REDE-VPN.md'), 'regra nova\n')
  const r = T.conferirArquivosMudados(projeto, ['docs/.IA/environment/REDE-VPN.md'], antes)
  ok('arquivo modificado depois do início da tentativa: confere, com o caminho relativo', r.ok && r.arquivos[0] === 'docs/.IA/environment/REDE-VPN.md', JSON.stringify(r))
  ok('...também pelo caminho absoluto', T.conferirArquivosMudados(projeto, [join(projeto, 'docs', '.IA', 'environment', 'REDE-VPN.md')], antes).ok)
  const depois = new Date(Date.now() + 60_000).toISOString()
  const velho = T.conferirArquivosMudados(projeto, ['docs/.IA/environment/REDE-VPN.md'], depois)
  ok('arquivo NÃO modificado nesta tentativa: recusa, com as duas horas', !velho.ok && velho.mensagem.includes('não foi modificado nesta tentativa'), JSON.stringify(velho))
  ok('arquivo que não existe: recusa', !T.conferirArquivosMudados(projeto, ['docs/nada.md'], antes).ok)
  ok('fora da pasta do projeto: recusa', !T.conferirArquivosMudados(projeto, ['../fora.md'], antes).ok)
  ok('tentativa sem a hora de início (fase antiga): recusa, manda triagem', !T.conferirArquivosMudados(projeto, ['docs/.IA/environment/REDE-VPN.md'], undefined).ok)
  const d = T.ESQUEMA_JULGAR_FASE.arquivos_mudados
  ok('julgar_fase tem o campo arquivos_mudados', !!d)
}

console.log('\n(8) a triagem dá destino à fase de correção da QA pendente')
{
  const G = await empacotar('src/main/agentes/ferramentas-triagem.ts', 'triagem.mjs')
  const fases = [
    { numero: 1, nome: 'Ligar ctrle', estado: 'ok', atende: ['C1', 'C2', 'C3'] },
    { numero: 2, nome: 'Corrigir C1 (QA, rodada 1)', estado: 'pendente', origem: 'qa', atende: ['C1'] },
    { numero: 3, nome: 'Corrigir C3 (QA)', estado: 'pendente', origem: 'qa', atende: ['C3'] }
  ]
  const cobertas = G.fasesDaQaCobertas(fases, [{ atende: ['C1'] }, { atende: 'C1' }])
  ok('fase nova que atende C1: a fase 2 da QA (C1) é coberta; a 3 (C3) não', cobertas.length === 1 && cobertas[0].numero === 2, JSON.stringify(cobertas))
  ok('fase nova sem "atende": nada é coberto (sem chute)', G.fasesDaQaCobertas(fases, [{}]).length === 0)
  ok('fase da QA já substituída não volta a pedir destino', G.fasesDaQaCobertas([{ ...fases[1], substituidaPor: [4] }], [{ atende: ['C1'] }]).length === 0)
  ok('responder_triagem tem o campo fases_da_qa', !!G.ESQUEMA_RESPONDER_TRIAGEM.fases_da_qa)

  const S = await empacotar('src/main/atividades.ts', 'atividades2.mjs')
  const home = mkdtempSync(join(dir, 'home2-'))
  const raiz = join(home, 'atividades', 'lab-2026-11-09-z')
  mkdirSync(raiz, { recursive: true })
  writeFileSync(join(raiz, 'atividade.json'), JSON.stringify({ slug: 'lab-2026-11-09-z', apelido: 'lab', titulo: 'z', objetivo: 'z', estado: 'executando', pasta: raiz, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases: fases.map((f) => ({ ...f, instrucao: 'x', teste: 'x', depende: [], tentativa: 1 })) }))
  const svc = new S.AtividadeService({ home, projeto: { apelido: 'lab', pasta: join(home, 'projetos', 'lab') }, aoMudar: () => {} })
  svc.marcarFaseSubstituida(2, [4, 5])
  const p = svc.podeExecutarFase(2)
  ok('fase substituída: executar_fase recusa e manda fechar com julgar_fase ja_existia', !p.ok && p.mensagem.includes('substituída') && p.mensagem.includes('ja_existia: true') && p.mensagem.includes('4, 5'), p.mensagem)
  ok('...a outra fase da QA segue executável', svc.podeExecutarFase(3).ok)
}

console.log('\n(9) escrita no banco é do Jean desde o primeiro cartão')
{
  const fonte = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
  ok('SQL_DO_JEAN reconhece mysql/mariadb e entra no mesmo "faça você" do sudo', /const SQL_DO_JEAN = \/\^\(\?:mysql\|mariadb\)\\b\/i/.test(fonte) && fonte.includes('if (COMANDO_DO_JEAN.test(cmd.trim()) || ehSqlDoJean)'))
  ok('...com o texto que manda o Jean usar a credencial dele, nunca no chat', fonte.includes('a plataforma não tem credencial de escrita no banco (e não deve ter)'))
}

console.log('\n(10) atividade só de documentação não exige a fase de medição da suíte')
{
  const F = await empacotar('src/main/agentes/ferramentas-fechamento.ts', 'fechamento.mjs')
  const suite = { estado: 'nao-rodada', texto: 'não rodada (só documentação)', em: '2026-11-09T15:29:40.364Z' }
  const soDocs = { tipo: 'documentacao', suiteDoReview: suite, pendencias: [], fases: [{ numero: 1, estado: 'ok', documentacao: true, arquivosTocados: ['Ctrle7Api/docs/.IA/ARMADILHAS.md'] }] }
  ok('só ARMADILHAS.md tocado: a trava da suíte não pede medição', F.suiteDoReviewPendente(soDocs, 'ok') === null)
  ok('...nem para liberar a publicação', F.suiteDoReviewPendente(soDocs, 'pendente-ou-ok') === null)
  const comCodigo = { ...soDocs, fases: [...soDocs.fases, { numero: 2, estado: 'ok', arquivosTocados: ['Ctrle7Api/app/Http/Rota.php'] }] }
  ok('com um .php tocado, a trava continua pedindo a medição', typeof F.suiteDoReviewPendente(comCodigo, 'ok') === 'string')
  ok('sem arquivo tocado registrado, a trava não presume documentação', F.soDocumentacaoAlterada({ fases: [{ numero: 1, arquivosTocados: [] }] }) === false)
  ok('a fase de medição não conta como arquivo tocado', F.soDocumentacaoAlterada({ fases: [...soDocs.fases, { numero: 3, medicao: true, arquivosTocados: ['x.php'] }] }) === true)
}

console.log('\n(11) a fase do dev liga a VPN do projeto que declara "vpn": true')
{
  const fonte = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
  const inicio = fonte.indexOf('const rodarFaseNaPasta = async (')
  const trecho = fonte.slice(inicio, inicio + 4000)
  ok('rodarFaseNaPasta chama garantirVpnDoPreview antes do executor', inicio > 0 && trecho.includes('await garantirVpnDoPreview(opts, lerConfigPreview(opts.projeto.pasta))'))
  const T = readFileSync(join(process.cwd(), 'src', 'main', 'agentes', 'ferramentas-techlead.ts'), 'utf8')
  ok('o pedido do dev diz que log de comando (| tee) também não vai para /tmp', T.includes('log de comando (\\`| tee\\`'))
}

console.log('\n(12) sem_producao_motivo não pula o merge sem o Jean ter recusado o cartão')
{
  const A = await empacotar('src/main/arquiteta.ts', 'arquiteta.mjs')
  const r = A.recusaDoSemMergeSemRecusaDoJean
  ok('commit à frente e nenhuma recusa: recusa, e diz que homologação não é merge', typeof r(1, undefined, false) === 'string' && r(1, undefined, false).includes('NÃO substitui o merge'))
  ok('...com o Jean tendo recusado o cartão de merge: o motivo vale', r(1, '2026-11-09T23:00:00.000Z', false) === null)
  ok('...sem commit a mergear: o motivo vale', r(0, undefined, false) === null)
  ok('...rodada de teste: segue o caminho dela', r(2, undefined, true) === null)
  // 16/11 (B4): o "conclua sem merge" escrito pelo Jean nesta atividade vale como a recusa do cartão.
  const pede = A.pedidoDeConcluirSemMerge
  ok('B4: "Não faça o merge agora: conclua sem merge" é pedido', pede('Não faça o merge agora: conclua sem merge, a Api entra na homolog junto com o Web'))
  ok('B4: as variações do pedido', ['não mergeie', 'Não autorizo o merge', 'não quero o merge agora', 'conclua sem merge', 'Sem merge por enquanto', 'concluir sem o merge', 'segure o merge'].every((t) => pede(t)))
  ok('B4: comentário que não fala de merge não é pedido', !pede('Prefiro "cliente" a "contato" na tela') && !pede('Ajuste o texto do botão') && !pede('Aprovado pela tela.') && !pede(''))
  ok('B4: "não faça assim" (mudança, sem merge) não é pedido', !pede('não faça assim, troque o rótulo'))
  const pj = A.pedidoDoJeanDeConcluirSemMerge
  const pedido = pj({ comentariosDoJean: [{ id: 'cj-1', em: 'x', cartao: 'Pergunta', texto: 'Não faça o merge agora: conclua sem merge' }] })
  ok('B4: o pedido vem do comentário, com o id', pedido?.origem === 'cj-1' && pedido.texto.includes('conclua sem merge'))
  ok('B4: ...ou da resposta a pergunta', pj({ perguntasRespondidas: [{ resumo: 'x', resposta: 'Eu commito na branch. Sem merge por enquanto.' }] })?.origem === 'resposta-1')
  ok('B4: ...sem comentário nem resposta: nenhum pedido', pj({}) === null && pj(null) === null && pj({ comentariosDoJean: [{ id: 'cj-1', em: 'x', cartao: 'c', texto: 'Troque o título' }] }) === null)
  // O comentário mais novo SOBRE MERGE manda.
  const cm = (id, em, texto) => ({ id, em, cartao: 'Pergunta', texto })
  ok('B4: "não faça o merge" seguido de "pode fazer o merge agora": o pedido NÃO vale', pj({ comentariosDoJean: [cm('cj-1', '2026-11-16T10:00:00Z', 'Não faça o merge agora'), cm('cj-2', '2026-11-16T11:00:00Z', 'Ok, pode fazer o merge agora')] }) === null)
  ok('B4: a ordem inversa ("pode fazer o merge" e depois "não faça o merge"): vale, com o id do mais novo', pj({ comentariosDoJean: [cm('cj-1', '2026-11-16T10:00:00Z', 'Pode fazer o merge'), cm('cj-2', '2026-11-16T11:00:00Z', 'Não faça o merge agora')] })?.origem === 'cj-2')
  ok('B4: comentário POSTERIOR que não fala de merge não desfaz o pedido', pj({ comentariosDoJean: [cm('cj-1', '2026-11-16T10:00:00Z', 'Não faça o merge agora'), cm('cj-2', '2026-11-16T11:00:00Z', 'Troque o título da tela')] })?.origem === 'cj-1')
  ok('B4: o mesmo vale entre a resposta a pergunta e o comentário (o mais novo dos dois)', pj({ perguntasRespondidas: [{ resumo: 'x', resposta: 'Sem merge por enquanto', em: '2026-11-16T10:00:00Z' }], comentariosDoJean: [cm('cj-1', '2026-11-16T11:00:00Z', 'Pode mergear')] }) === null && pj({ perguntasRespondidas: [{ resumo: 'x', resposta: 'Sem merge por enquanto', em: '2026-11-16T12:00:00Z' }], comentariosDoJean: [cm('cj-1', '2026-11-16T11:00:00Z', 'Pode mergear')] })?.origem === 'resposta-1')
  ok('B4: commit à frente, sem recusa, COM o pedido do Jean: o motivo vale', r(1, undefined, false, pedido) === null)
  ok('B4: commit à frente, sem recusa, SEM pedido: recusa como hoje', typeof r(1, undefined, false, null) === 'string')
  ok('B4: rodada de teste segue inalterada com ou sem pedido', r(2, undefined, true, null) === null && r(2, undefined, true, pedido) === null)
  // 16/11 (B5): o aviso de pendência que bloqueia no topo do cartão de merge.
  const av = A.avisoDePendenciaQueBloqueia
  ok('B5: sem pendência que bloqueia (vazia, nit, corrige), nenhum aviso', av([]) === '' && av([{ id: 'p-1', titulo: 't', motivo: 'm', nivel: 'nit' }, { id: 'p-2', titulo: 't', motivo: 'm', nivel: 'corrige' }]) === '')
  const aviso = av([{ id: 'p-2', titulo: 'Web e nginx precisam ir antes', motivo: 'o merge publica sozinho', nivel: 'bloqueia' }, { id: 'p-4', titulo: 'outra', motivo: 'x', nivel: 'bloqueia' }])
  ok('B5: com pendências que bloqueiam: lista cada uma, recomenda recusar e concluir sem merge guardando a branch', aviso.startsWith('**⚠ Há 2 pendências que bloqueiam este merge**') && aviso.includes('p-2 Web e nginx precisam ir antes — o merge publica sozinho') && aviso.includes('p-4 outra') && aviso.includes('concluir sem merge, guardando a branch'))
  const fonte = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
  const i = fonte.indexOf('O Jean NÃO autorizou o merge.')
  ok('a recusa do cartão de merge fica gravada na atividade', i > 0 && fonte.slice(i - 150, i).includes('atividades.registrarMergeRecusado()'))
  const home = mkdtempSync(join(dir, 'home-merge-'))
  const raiz = join(home, 'atividades', 'lab-2026-11-09-m')
  mkdirSync(raiz, { recursive: true })
  writeFileSync(join(raiz, 'atividade.json'), JSON.stringify({ slug: 'lab-2026-11-09-m', apelido: 'lab', titulo: 'm', objetivo: 'm', estado: 'aguardando-merge', pasta: raiz, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases: [] }))
  const S = await empacotar('src/main/atividades.ts', 'atividades-merge.mjs')
  const svc = new S.AtividadeService({ home, projeto: { apelido: 'lab', pasta: join(home, 'projetos', 'lab') }, aoMudar: () => {} })
  svc.registrarMergeRecusado()
  ok('registrarMergeRecusado grava mergeRecusadoEm no atividade.json', !!JSON.parse(readFileSync(join(raiz, 'atividade.json'), 'utf8')).mergeRecusadoEm)
}

console.log('\n(13) o aviso "SUÍTE NÃO RODADA" do review segue a trava')
{
  const fonte = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
  ok('a nota da suíte só aparece quando suiteDoReviewPendente recusaria', fonte.includes("suiteDoFinal?.estado === 'nao-rodada' && travaDaSuite"))
  const F = await empacotar('src/main/agentes/ferramentas-fechamento.ts', 'fechamento-13.mjs')
  const suite = { estado: 'nao-rodada', texto: 'não rodada (sem diff versionado)', em: '2026-11-10T00:35:18.565Z' }
  ok('verificação cuja fase 1 é de ambiente, sem arquivo tocado: a trava libera', F.suiteDoReviewPendente({ tipo: 'verificacao', suiteDoReview: suite, pendencias: [], fases: [{ numero: 1, estado: 'ok' }] }, 'pendente-ou-ok') === null)
}

console.log('\n(14) fase de medição e fase sem-teste não conferem "valores do teste"')
{
  const V = await empacotar('src/main/valoresDoTeste.ts', 'valores.mjs')
  const teste = 'HEAD igual a `9d42579` e 0 vermelhos em 2026-11-10'
  ok('fase comum: os valores citados são conferidos', V.valoresParaConferir({ teste }).includes('9d42579') && V.valoresParaConferir({ teste }).includes('2026-11-10'))
  ok('...fase de medição: nada a conferir', V.valoresParaConferir({ teste, medicao: true }).length === 0)
  ok('...fase sem-teste: nada a conferir', V.valoresParaConferir({ teste, testeDecidido: { situacao: 'sem-teste' } }).length === 0)
  ok('...fase "novo": confere', V.valoresParaConferir({ teste, testeDecidido: { situacao: 'novo' } }).length === 2)
  const fonte = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
  ok('as três chamadas (dev, fase paralela, pacote do techlead) usam valoresParaConferir', (fonte.match(/valoresParaConferir\(/g) ?? []).length === 3 && !fonte.includes('valoresCitadosNoTeste(textoParaValores('))
}

console.log(`\n${total - falhas}/${total} ok`)
process.exit(falhas ? 1 : 0)
