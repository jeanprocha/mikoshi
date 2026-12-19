#!/usr/bin/env node
/**
 * `npm run test:multi-repo` — projeto com vários repositórios (docs/PLANO-MULTI-REPO.md).
 *
 * Fase 1: a ponte CONHECE os repositórios — valida a lista que vem no pedido,
 * põe no prompt e no `estado_da_atividade` — e um projeto de uma pasta só fica
 * exatamente como antes. Pela porta que a VPS usa: o `arquiteta.bundle.mjs`.
 */
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync as mkdtempSyncDoNode, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { comSpecAprovada } from './apoio-spec-aprovada.mjs'
import { execFileSync, execSync, spawn, spawnSync } from 'node:child_process'

/*
 * 10/11: esta bateria abre ~9.900 processos git (repositórios de verdade em cada caso). No Windows isso levava de 6 a 9 min e passava do
 * teto da suíte; na VPS (Linux) a mesma bateria leva ~2 min. Por padrão ela roda LÁ: o `npm test` daqui envia os bundles e os scripts
 * para uma pasta temporária, roda com `--na-vps` e apaga a pasta. `--aqui` (ou MULTI_REPO_AQUI=1) roda nesta máquina.
 */
const NA_VPS = process.argv.includes('--na-vps')
const AQUI = process.argv.includes('--aqui') || process.env.MULTI_REPO_AQUI === '1'
if (!NA_VPS && !AQUI) {
  if (!process.env.MIKOSHI_BUNDLES_PRONTOS) execSync('npm run --silent build:ponte', { stdio: 'inherit' })
  const dirRemoto = `/tmp/mikoshi-teste-multi-repo-${process.pid}-${Date.now().toString(36)}`
  const ssh = (cmd, input) => spawnSync('ssh', ['mikoshi', cmd], { input, encoding: input ? undefined : 'utf8', maxBuffer: 64 * 1024 * 1024 })
  let codigo = 1
  try {
    const tar = spawnSync('tar', ['cf', '-', '--exclude=ponte/node_modules', '--exclude=ponte/backup*', 'ponte', 'scripts/testar-multi-repo.mjs', 'scripts/apoio-spec-aprovada.mjs', 'package.json'], { maxBuffer: 256 * 1024 * 1024 })
    if (tar.status !== 0) throw new Error(`tar falhou: ${tar.stderr}`)
    const envio = ssh(`mkdir -p ${dirRemoto} && tar xf - -C ${dirRemoto} && ln -s /home/jean/projetos/mikoshi/node_modules ${dirRemoto}/node_modules`, tar.stdout)
    if (envio.status !== 0) throw new Error(`não consegui copiar para a VPS: ${envio.stderr}`)
    const r = spawnSync('ssh', ['mikoshi', `cd ${dirRemoto} && ARQUITETA_BUNDLE=${dirRemoto}/ponte/arquiteta.bundle.mjs ENVELOPE_BUNDLE=${dirRemoto}/ponte/envelope.bundle.mjs timeout 300 node scripts/testar-multi-repo.mjs --na-vps`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 330_000 })
    process.stdout.write(r.stdout ?? '')
    if (r.stderr) process.stderr.write(r.stderr)
    codigo = r.status ?? 1
    if (r.status === null) console.log(`✗ a execução na VPS não terminou (${r.error?.code ?? r.signal ?? 'sem código'})`)
  } catch (e) {
    console.log(`✗ execução na VPS: ${String(e.message ?? e)} — rode com --aqui para usar esta máquina`)
  } finally {
    // Só apaga o que é nosso: o nome tem de começar pelo prefixo do teste.
    if (dirRemoto.startsWith('/tmp/mikoshi-teste-multi-repo-')) ssh(`rm -rf ${dirRemoto}`)
  }
  process.exit(codigo)
}

// A manutenção automática do git (gc/maintenance depois de commit, fetch e push) abria ~960 processos por rodada, em repositórios que
// vivem segundos. Desligada para este processo e todos os git que ele (e a plataforma testada) abrir.
{
  const n = Number(process.env.GIT_CONFIG_COUNT ?? 0)
  for (const [i, [k, v]] of [['maintenance.auto', 'false'], ['gc.auto', '0']].entries()) {
    process.env[`GIT_CONFIG_KEY_${n + i}`] = k
    process.env[`GIT_CONFIG_VALUE_${n + i}`] = v
  }
  process.env.GIT_CONFIG_COUNT = String(n + 2)
}

// Toda pasta temporária desta bateria sai no fim, mesmo quando um caso lança ou o processo recebe SIGTERM/SIGINT. Morto à força (o teto
// do Windows mata sem aviso), sobra — e a próxima rodada varre as que têm o prefixo da bateria e mais de 30 min.
const PREFIXOS_DESTA_BATERIA = ['mikoshi-multi-', 'mikoshi-um-repo-', 'mikoshi-merge-azure-', 'mikoshi-descricao-', 'mikoshi-paralela-brief-', 'mikoshi-uma-pasta-']
const pastasCriadas = new Set()
// 16/11: `atividades/` ganhou o registro oculto `.medidas-da-verificacao.json` (como já tinha o `.vermelhos-aceitos.json`); a "primeira entrada" da pasta
// deixou de ser a atividade, e o `readdirSync(...)[0]` abria `atividade.json` dentro de um arquivo. Só pasta de atividade conta.
const semOculto = (nome) => !nome.startsWith('.')
const mkdtempSync = (prefixo) => {
  const p = mkdtempSyncDoNode(prefixo)
  pastasCriadas.add(p)
  return p
}
const apagarPastasCriadas = () => {
  for (const p of pastasCriadas) rmSync(p, { recursive: true, force: true, maxRetries: 2 })
  pastasCriadas.clear()
}
process.on('exit', apagarPastasCriadas)
for (const sinal of ['SIGINT', 'SIGTERM']) process.on(sinal, () => process.exit(130))
for (const nome of readdirSync(tmpdir())) {
  if (!PREFIXOS_DESTA_BATERIA.some((p) => nome.startsWith(p))) continue
  const p = join(tmpdir(), nome)
  try {
    if (Date.now() - statSync(p).mtimeMs > 30 * 60_000) rmSync(p, { recursive: true, force: true })
  } catch {
    /* outra rodada apagou antes */
  }
}

if (!process.env.ARQUITETA_BUNDLE) execSync('npm run --silent build:ponte:arquiteta', { stdio: 'inherit' })
const BUNDLE = process.env.ARQUITETA_BUNDLE ?? join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')
const { validarRepositorios, ehMultiRepo, blocoRepositorios, resumoRepositorios, repositorioDe, criarFerramentasArquiteta, REGRA_CONTRATO_MUDADO, pedidoDoObservador } = await import(pathToFileURL(BUNDLE).href)

let falhas = 0
let total = 0
function ok(nome, condicao, detalhe = '') {
  total++
  if (condicao) console.log(`  ✓ ${nome}`)
  else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const raiz = mkdtempSync(join(tmpdir(), 'mikoshi-multi-repo-'))
const projeto = join(raiz, 'rein')
const repo = (nome) => join(projeto, nome)
for (const n of ['api', 'web', 'core']) mkdirSync(repo(n), { recursive: true })
mkdirSync(join(projeto, 'docs', '.IA'), { recursive: true })
const LISTA = [
  { nome: 'api', pasta: repo('api'), branchBase: 'homolog' },
  { nome: 'web', pasta: repo('web'), branchBase: 'homolog' },
  { nome: 'core', pasta: repo('core'), branchBase: '6.6.0', somenteLeitura: true, protegidos: ['app/config/config.php'] }
]

try {
  console.log('(1) validarRepositorios')
  ok('sem lista: válida e vazia', JSON.stringify(validarRepositorios(projeto, undefined)) === JSON.stringify({ ok: true, repositorios: [] }))
  const v = validarRepositorios(projeto, LISTA)
  ok('lista boa: válida, com os três', v.ok && v.repositorios.length === 3 && v.repositorios[2].somenteLeitura === true)
  ok('campos falsos não viram campos (somenteLeitura false some)', validarRepositorios(projeto, [{ ...LISTA[0], somenteLeitura: false }]).repositorios[0].somenteLeitura === undefined)
  const ruim = (rotulo, lista, trecho) => {
    const r = validarRepositorios(projeto, lista)
    ok(`recusa: ${rotulo}`, !r.ok && r.motivo.includes(trecho), r.ok ? 'aceitou' : r.motivo)
  }
  ruim('não é lista', { a: 1 }, 'não é uma lista')
  ruim('nome com barra', [{ ...LISTA[0], nome: 'a/b' }], 'nome inválido')
  ruim('pasta relativa', [{ ...LISTA[0], pasta: 'api' }], 'caminho absoluto')
  ruim('pasta fora do projeto', [{ ...LISTA[0], pasta: join(raiz, 'outro') }], 'não fica dentro')
  ruim('a própria pasta do projeto', [{ ...LISTA[0], pasta: projeto }], 'não fica dentro')
  ruim('nome repetido', [LISTA[0], { ...LISTA[1], nome: 'api' }], 'nome repetido')
  ruim('pasta repetida', [LISTA[0], { ...LISTA[1], pasta: repo('api') }], 'pasta repetida')
  ruim('branch base com ..', [{ ...LISTA[0], branchBase: 'a..b' }], 'branchBase')
  ruim('protegido saindo do repositório', [{ ...LISTA[2], protegidos: ['../segredo'] }], 'protegidos')
  ruim('protegido absoluto', [{ ...LISTA[2], protegidos: ['/etc/passwd'] }], 'protegidos')

  console.log('(2) ehMultiRepo, bloco do prompt e resumo')
  ok('sem lista: não é multi', !ehMultiRepo({ apelido: 'x', pasta: projeto }))
  ok('um repositório só: não é multi', !ehMultiRepo({ repositorios: [LISTA[0]] }))
  ok('dois ou mais: é multi', ehMultiRepo({ repositorios: LISTA }))
  ok('projeto de uma pasta só: bloco vazio (prompt idêntico ao de antes)', blocoRepositorios({ pasta: projeto }) === '' && blocoRepositorios({ pasta: projeto, repositorios: [LISTA[0]] }) === '')
  const bloco = blocoRepositorios({ pasta: projeto, repositorios: LISTA })
  ok('bloco: diz que a pasta do projeto não é repositório', bloco.includes('NÃO é um repositório'))
  ok('bloco: cada repositório com a base', bloco.includes('`api`') && bloco.includes('base `homolog`'))
  ok('bloco: só leitura e protegidos do core', bloco.includes('**só leitura**') && bloco.includes('`app/config/config.php`'))
  ok('bloco: a .IA do projeto em docs/.IA', bloco.includes(join(projeto, 'docs', '.IA')))
  ok('resumo: vazio sem lista', resumoRepositorios({ pasta: projeto }) === '')
  ok('resumo: lista curta', resumoRepositorios({ repositorios: LISTA }).includes('core (só leitura)'))
  ok('repositorioDe: acha o dono de um caminho', repositorioDe({ repositorios: LISTA }, join(repo('web'), 'src', 'a.ts'))?.nome === 'web')
  ok('repositorioDe: pasta do projeto não é de ninguém', repositorioDe({ repositorios: LISTA }, join(projeto, 'docs')) === null)

  console.log('(3) estado_da_atividade')
  const estado = async (proj) => {
    const home = mkdtempSync(join(tmpdir(), 'mikoshi-multi-repo-home-'))
    try {
      const s = criarFerramentasArquiteta({ home, base: home, projeto: proj, contratoExecutor: '', contratoRevisor: '', emitir: () => {}, perguntar: async () => ({ texto: '', aprovado: true }), avisar: () => {} })
      return (await s.instance._registeredTools.estado_da_atividade.handler({}, {})).content[0].text
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  }
  const sem = await estado({ apelido: 'rein', pasta: projeto })
  ok('sem lista: o texto de sempre', sem === `Nenhuma atividade em curso no "rein". O projeto fica em ${projeto}.`, sem)
  const com = await estado({ apelido: 'rein', pasta: projeto, repositorios: LISTA })
  ok('com lista: os repositórios de relance', com.includes('Repositórios: api (base homolog), web (base homolog), core (só leitura)'), com)

  console.log('(4) main() da ponte: o prompt e o projeto que chega à Arquiteta')
  const { main } = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs')).href)
  const rodarMain = async (proj) => {
    let opcoes
    let projetoRecebido
    const queryFn = (config) => {
      opcoes = config.options
      return {
        [Symbol.asyncIterator]: async function* () {
          yield { type: 'system', subtype: 'init', session_id: 's-multi', model: 'claude-sonnet-5', cwd: '/x' }
          yield { type: 'result', subtype: 'success', session_id: 's-multi', total_cost_usd: 0, duration_ms: 1, is_error: false }
        },
        interrupt: async () => {},
        return: async () => {}
      }
    }
    const linhas = []
    const original = process.stdout.write.bind(process.stdout)
    process.stdout.write = (chunk) => (linhas.push(String(chunk)), true)
    try {
      await main({
        pedido: 'x',
        mensagemJean: 'x',
        projeto: proj,
        home: raiz,
        queryFn,
        ferramentas: { criar: (o) => ((projetoRecebido = o.projeto), {}), estimarCustoUsd: null, validarRepositorios, blocoRepositorios },
        contratos: { arquiteta: 'CONTRATO', executor: '', revisor: '', situacionais: {} },
        lerFicha: null,
        sair: () => {}
      })
    } finally {
      process.stdout.write = original
    }
    const eventos = linhas.join('').split('\n').filter((l) => l.trim().startsWith('{')).map((l) => JSON.parse(l))
    return { prompt: opcoes?.systemPrompt ?? '', projetoRecebido, eventos }
  }
  const p1 = await rodarMain({ apelido: 'rein', pasta: projeto })
  ok('sem lista: o prompt é só o contrato', p1.prompt === 'CONTRATO', p1.prompt.slice(0, 200))
  const p2 = await rodarMain({ apelido: 'rein', pasta: projeto, repositorios: LISTA })
  ok('com lista: o prompt ganha o bloco dos repositórios', p2.prompt.startsWith('CONTRATO') && p2.prompt.includes('## Repositórios deste projeto'))
  ok('com lista: a Arquiteta recebe o projeto com os repositórios', p2.projetoRecebido?.repositorios?.length === 3)
  const p3 = await rodarMain({ apelido: 'rein', pasta: projeto, repositorios: [{ ...LISTA[0], pasta: '/fora' }, LISTA[1]] })
  // 20/11: lista inválida NÃO abre mais a atividade como "pasta só" (abria sem regra nenhuma): erro com o motivo e nada de sessão.
  const erroAbertura = p3.eventos.find((e) => e.event === 'erro' && e.tipo === 'repositorios-invalidos')
  ok('lista inválida: erro de abertura com o motivo e o que corrigir', !!erroAbertura && erroAbertura.mensagem.includes('não fica dentro da pasta do projeto') && erroAbertura.mensagem.includes('Corrija'), JSON.stringify(p3.eventos.slice(0, 3)))
  ok('lista inválida: a sessão nem sobe (sem prompt, sem projeto para a Arquiteta)', p3.prompt === '' && p3.projetoRecebido === undefined)
  ok('lista inválida: não vira aviso nem "pasta só"', !p3.eventos.some((e) => e.event === 'aviso' && e.tipo === 'repositorios-invalidos'))
  const p4 = await rodarMain({ apelido: 'rein', pasta: projeto, repositorios: [] })
  ok('lista vazia (pasta única): continua abrindo', p4.prompt === 'CONTRATO' && !p4.eventos.some((e) => e.event === 'erro'))
  const p5 = await rodarMain({ apelido: 'rein', pasta: projeto, repositorios: Array.from({ length: 21 }, (_, i) => ({ nome: `r${i}`, pasta: join(projeto, `r${i}`) })) })
  ok('lista passando do teto: não abre e diz a contagem', p5.eventos.some((e) => e.event === 'erro' && e.mensagem.includes('mais de 20 repositórios')) && p5.prompt === '')

  console.log('(5) fase 2 — cada fase no seu repositório')
  {
    const lab = mkdtempSync(join(tmpdir(), 'mikoshi-multi-fase-'))
    const proj = join(lab, 'rein')
    const base = join(lab, 'base')
    mkdirSync(join(proj, 'docs', '.IA'), { recursive: true })
    mkdirSync(base, { recursive: true })
    // O executor falso: anota onde rodou e qual base recebeu, e sai.
    writeFileSync(join(base, 'ponte-trabalho.mjs'), "import { writeFileSync } from 'node:fs'\nwriteFileSync('fase-cwd.txt', process.cwd() + '|' + (process.argv[6] ?? ''))\nconsole.log(JSON.stringify({ event: 'turno-fim', sessionId: 's-falsa', resultado: 'fase seca feita' }))\n", 'utf8')
    const lista = []
    for (const nome of ['api', 'web']) {
      const p = join(proj, nome)
      mkdirSync(join(p, 'docs', '.IA', 'environment'), { recursive: true })
      execFileSync('git', ['init', '-q', '-b', 'homolog'], { cwd: p })
      writeFileSync(join(p, 'conferir.mjs'), "console.log('teste rodou em ' + process.cwd())\n", 'utf8')
      writeFileSync(join(p, '.gitignore'), 'docs/.IA/environment/\nfase-cwd.txt\n', 'utf8')
      writeFileSync(join(p, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify({ desenvolvimento: { host: 'x', pasta: p, branchBase: 'homolog', comandosDeTeste: nome === 'api' ? ['node conferir.mjs --so-da-api'] : [] } }), 'utf8')
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '.'], { cwd: p })
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'um'], { cwd: p })
      // Fase 3: num projeto multi a branch da atividade nasce no ok — precisa de origin.
      const bare = join(lab, 'remotos', `${nome}.git`)
      execFileSync('git', ['init', '-q', '--bare', '-b', 'homolog', bare])
      execFileSync('git', ['remote', 'add', 'origin', bare], { cwd: p })
      execFileSync('git', ['push', '-q', 'origin', 'homolog'], { cwd: p })
      lista.push({ nome, pasta: p, branchBase: 'homolog' })
    }
    const projMulti = { apelido: 'rein', pasta: proj, repositorios: lista }
    const servidor = criarFerramentasArquiteta({ home: lab, base, projeto: projMulti, contratoExecutor: '', contratoRevisor: '', emitir: () => {}, perguntar: async () => ({ texto: 'pode ir', aprovado: true }), avisar: () => {} })
    const chamar = comSpecAprovada(lab, async (nome, args = {}) => (await servidor.instance._registeredTools[nome].handler(args, {})).content[0].text)
    const atividadeEm = (estado) => JSON.parse(readFileSync(join(lab, 'atividades', readdirSync(join(lab, 'atividades')).filter(semOculto)[0], 'atividade.json'), 'utf8')).estado === estado
    // Os comandos de teste rodam por /bin/sh (como na VPS): no Windows, só o que não depende disso.
    const temSh = process.platform !== 'win32'
    const PRONTO = { escopo_de_teste: 'os testes da área que muda, mais a arquitetura', teste_final: 'as duas fases rodaram cada uma no seu repositório', criterios_aceite: 'nada de comando git na pasta do projeto' }
    const fase = (nome, repositorio, teste = 'nada a testar, é teste seco') => ({ nome, instrucao: `teste seco: ${nome}`, teste, depende: [], ...(repositorio !== undefined ? { repositorio } : {}) })
    try {
      await chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Duas pontas', objetivo: 'provar a fase 2 sem modelo' })
      const semRepo = await chamar('definir_fases', { fases: [fase('sem repo')], ...PRONTO })
      ok('definir_fases: fase sem repositório é recusada', semRepo.includes('diga em qual'), semRepo)
      const repoErrado = await chamar('definir_fases', { fases: [fase('errado', 'mobile')], ...PRONTO })
      ok('definir_fases: repositório inexistente é recusado, com a lista', repoErrado.includes('"mobile" não existe') && repoErrado.includes('api, web'), repoErrado)
      // Item 14 do PENDENCIAS-V2: a terceira fase, também na api, é a que prova a recusa de executar_fases no MESMO repositório.
      await chamar('definir_fases', { fases: [fase('na api', 'api', 'roda `node conferir.mjs --so-da-api`'), fase('no web', 'web'), fase('na api de novo', 'api')], ...PRONTO })
      const plano = readFileSync(join(lab, 'atividades', readdirSync(join(lab, 'atividades')).filter(semOculto)[0], 'PLAN.md'), 'utf8')
      ok('PLAN.md mostra o repositório de cada fase', plano.includes('repositório `api`') && plano.includes('repositório `web`'), plano.slice(0, 400))
      const aprov = await chamar('aprovar_plano', { resumo: 'duas fases de teste seco, uma em cada repositório', decisoes: 'nenhuma decisão: é teste seco' })
      ok('aprovar_plano: aprova sem rodar git na pasta do projeto (a branch nasce em cada repositório)', !atividadeEm('aguardando-ok') && aprov.includes('api (de origin/homolog)'), aprov.slice(0, 300))

      // Item 14 do PENDENCIAS-V2 (REIN 27/10: as fases da Api e do Web rodaram em série, 10 min): fases de repositórios DISTINTOS passaram
      // a rodar juntas (testar-agentes-ferramentas.mjs, seção 19); duas do MESMO repositório continuam recusadas, e é isso que se prova aqui
      // (a fase 1 precisa continuar pendente para o executar_fase logo abaixo).
      const paralelo = await chamar('executar_fases', { numeros: [1, 3] })
      ok('executar_fases: duas fases do MESMO repositório num projeto com vários são recusadas ("só repositórios distintos")', paralelo.includes('no mesmo repositório, worktree; em multi-repositório só repositórios distintos') && paralelo.includes('1 e 3 (api)'), paralelo)

      const r1 = await chamar('executar_fase', { numero: 1, modelo: 'claude-haiku-5' })
      const marca = join(lista[0].pasta, 'fase-cwd.txt')
      ok('executar_fase: o executor roda dentro do repositório da fase', existsSync(marca) && readFileSync(marca, 'utf8').startsWith(lista[0].pasta), existsSync(marca) ? readFileSync(marca, 'utf8') : 'não rodou')
      ok('executar_fase: e não na pasta do projeto', !existsSync(join(proj, 'fase-cwd.txt')))
      ok('executar_fase: recebe a base do repositório', existsSync(marca) && readFileSync(marca, 'utf8').endsWith('|homolog'))
      if (temSh) ok('executar_fase: o teste da fase roda no repositório, com o comando do ambientes.json dele', r1.includes(`teste rodou em ${lista[0].pasta}`), r1.slice(0, 600))

      const obsWeb = await chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git status --short'], repositorio: 'web' })
      ok('observar_projeto: roda git dentro do repositório pedido', !obsWeb.toLowerCase().includes('not a git repository'), obsWeb)
      // Desde f9a3f59 (19/10) o observar_projeto vai por um observador (aqui, o executor falso, que responde "fase seca feita") e a
      // Arquiteta recebe o destilado dele, não a saída crua do comando. Aceitar é não recusar e entregar ao observador; que o envelope
      // dele deixa o comando rodar, prova o `comandosDeTeste` recebido, mais abaixo, com o observador dublê. A asserção antiga esperava
      // a saída crua e, presa ao `temSh`, nunca rodou no Windows: ficou velha sem ninguém ver.
      const obsTeste = await chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['node conferir.mjs --so-da-api'], repositorio: 'api' })
      ok('observar_projeto: aceita o comando de teste do ambientes.json do repositório (não recusa e entrega ao observador)', !obsTeste.startsWith('Recusado') && obsTeste.includes('fase seca feita'), obsTeste)
      const obsNaoAceito = await chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['node conferir.mjs --so-da-api'], repositorio: 'web' })
      ok('observar_projeto: o comando de teste de um repositório não vale no outro', obsNaoAceito.startsWith('Recusado'), obsNaoAceito)
      if (!temSh) console.log('  · (Windows: as verificações que rodam comando de teste por /bin/sh valem só no Linux/VPS)')
      const obsErrado = await chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['ls'], repositorio: 'mobile' })
      ok('observar_projeto: repositório inexistente é recusado', obsErrado.includes('"mobile" não existe'), obsErrado)

      // 25/10 (1.1 da REIN): o observador COMEÇA (cwd) na pasta do repositório pedido, e o pedido dele lista os repositórios do projeto
      // com o caminho absoluto de cada um — antes ele gastava a metade das chamadas em `pwd; ls` relendo os mesmos arquivos.
      let recebido = null
      const comObservador = criarFerramentasArquiteta({ home: lab, base, projeto: projMulti, contratoExecutor: '', contratoRevisor: '', emitir: () => {}, perguntar: async () => ({ texto: 'pode ir', aprovado: true }), avisar: () => {}, observador: async (args) => ((recebido = args), { resultado: 'lido', custoUsd: 0, leituras: [] }) })
      await comObservador.instance._registeredTools.observar_projeto.handler({ objetivo: 'ver o web', comandos: ['git status --short'], repositorio: 'web' }, {})
      ok('observar_projeto: o observador começa na pasta do repositório pedido (cwd), não na raiz do projeto', recebido?.cwd === lista[1].pasta && recebido.cwd !== proj, JSON.stringify(recebido?.cwd))
      await comObservador.instance._registeredTools.observar_projeto.handler({ objetivo: 'rodar o teste da api', comandos: ['node conferir.mjs --so-da-api'], repositorio: 'api' }, {})
      ok('observar_projeto: o observador recebe o comando de teste do ambientes.json do repositório entre os que o envelope dele deixa rodar', recebido?.cwd === lista[0].pasta && !!recebido?.comandosDeTeste?.includes('node conferir.mjs --so-da-api'), JSON.stringify(recebido?.comandosDeTeste))
      const pedido = pedidoDoObservador('ver o web', ['git status --short'], lista[1].pasta, proj, lista.map((r) => ({ nome: r.nome, pasta: r.pasta })))
      ok('pedido do observador: lista cada repositório com o caminho absoluto e marca a Pasta de partida', lista.every((r) => pedido.includes(`- ${r.nome}: \`${r.pasta}\``)) && pedido.includes(`- web: \`${lista[1].pasta}\` ← a Pasta`) && !pedido.includes(`- api: \`${lista[0].pasta}\` ← a Pasta`), pedido)
      ok('pedido do observador: projeto de uma pasta só não ganha a lista', !pedidoDoObservador('x', ['ls'], proj, proj).includes('Repositórios do projeto'))
    } finally {
      rmSync(lab, { recursive: true, force: true })
    }

    // Projeto de uma pasta só: o campo não existe para ele.
    const um = mkdtempSync(join(tmpdir(), 'mikoshi-um-repo-'))
    mkdirSync(join(um, 'docs', '.IA'), { recursive: true })
    try {
      const s = criarFerramentasArquiteta({ home: um, base: um, projeto: { apelido: 'um', pasta: um }, contratoExecutor: '', contratoRevisor: '', emitir: () => {}, perguntar: async () => ({ texto: '', aprovado: true }), avisar: () => {} })
      const c = comSpecAprovada(um, async (nome, args = {}) => (await s.instance._registeredTools[nome].handler(args, {})).content[0].text)
      await c('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Uma pasta', objetivo: 'o caminho de sempre' })
      const r = await c('definir_fases', { fases: [fase('com repo', 'api')], ...PRONTO })
      ok('projeto de uma pasta só: "repositorio" é recusado', r.includes('tem uma pasta só'), r)
      const r2 = await c('definir_fases', { fases: [fase('sem repo')], ...PRONTO })
      ok('projeto de uma pasta só: sem o campo, como sempre', !r2.toLowerCase().includes('repositório'), r2.slice(0, 200))
      const o = await c('observar_projeto', { objetivo: 'evidência do teste', comandos: ['ls'], repositorio: 'api' })
      ok('projeto de uma pasta só: observar com repositório é recusado', o.includes('tem uma pasta só'), o)
    } finally {
      rmSync(um, { recursive: true, force: true })
    }
  }

  console.log('(6) fase 3 — a branch da atividade em cada repositório tocado')
  {
    /**
     * Um projeto com remotos de verdade: para cada repositório, um origin
     * bare com `homolog` (e a tag `v1`, que existe no remoto mas não é branch
     * — serve para fazer o checkout falhar DEPOIS do fetch), e o clone dentro
     * da pasta do projeto, com o environment/ fora do git.
     */
    /**
     * O molde do laboratório, montado com git uma vez por rodada: para api, web e ref, o origin bare com `homolog` e a tag `v1`, o
     * repositório de trabalho que os criou (`tmp/`) e o clone em `rein/<nome>`, com o usuário configurado e o environment/ fora do git.
     */
    const MOLDE = { atual: '' }
    const moldeDoLab = (g) => {
      if (MOLDE.atual) return MOLDE.atual
      const m = mkdtempSync(join(tmpdir(), 'mikoshi-multi-molde-'))
      for (const nome of ['api', 'web', 'ref']) {
        const bare = join(m, 'remotos', `${nome}.git`)
        const t = join(m, 'tmp', nome)
        mkdirSync(t, { recursive: true })
        g(['init', '-q', '--bare', '-b', 'homolog', bare])
        g(['init', '-q', '-b', 'homolog'], t)
        writeFileSync(join(t, 'README.md'), `# ${nome}\n`)
        g(['add', '.'], t)
        g(['commit', '-q', '-m', 'um'], t)
        g(['tag', 'v1'], t)
        g(['push', '-q', bare, 'homolog', 'v1'], t)
        const p = join(m, 'rein', nome)
        g(['clone', '-q', bare, p])
        g(['config', 'user.name', 'Teste'], p)
        g(['config', 'user.email', 'teste@mikoshi.local'], p)
        writeFileSync(join(p, '.git', 'info', 'exclude'), 'docs/.IA/environment/\n')
        mkdirSync(join(p, 'docs', '.IA', 'environment'), { recursive: true })
      }
      MOLDE.atual = m
      return m
    }
    const montar = (bases = {}, extra = {}, ajustar = (l) => l) => {
      const lab = mkdtempSync(join(tmpdir(), 'mikoshi-multi-branch-'))
      const proj = join(lab, 'rein')
      const base = join(lab, 'base')
      mkdirSync(join(proj, 'docs', '.IA'), { recursive: true })
      mkdirSync(base, { recursive: true })
      // O executor (e o revisor) falso: registra onde rodou e o pedido que recebeu, e responde "sem achados".
      const log = join(lab, 'execucoes.log')
      writeFileSync(
        join(base, 'ponte-trabalho.mjs'),
        `import { appendFileSync } from 'node:fs'\nlet d = ''\nprocess.stdin.on('data', (c) => (d += c)).on('end', () => {\n  appendFileSync(${JSON.stringify(log)}, '@@CWD ' + process.cwd() + '\\n' + d + '\\n@@FIM\\n')\n  console.log(JSON.stringify({ event: 'turno-fim', sessionId: 's', resultado: 'sem achados' }))\n})\n`,
        'utf8'
      )
      const g = (args, cwd) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe' }).toString().trim()
      // 10/11: os remotos e os clones saem de uma cópia do molde (git uma vez por rodada, não 30 processos por caso); só o `origin` de
      // cada clone, que aponta para o molde, é reescrito para o remoto desta pasta.
      cpSync(moldeDoLab(g), lab, { recursive: true })
      const lista = []
      for (const nome of ['api', 'web', 'ref']) {
        const p = join(proj, nome)
        const cfg = join(p, '.git', 'config')
        let texto = readFileSync(cfg, 'utf8')
        for (const [de, para] of [[MOLDE.atual, lab], [MOLDE.atual.replace(/\\/g, '/'), lab.replace(/\\/g, '/')], [MOLDE.atual.replace(/\\/g, '\\\\'), lab.replace(/\\/g, '\\\\')]]) texto = texto.split(de).join(para)
        writeFileSync(cfg, texto)
        writeFileSync(join(p, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify({ desenvolvimento: { host: 'x', pasta: p, branchBase: bases[nome] ?? 'homolog', ...(nome === 'api' ? { comandosDeTeste: ['node conferir.mjs'], comandosDeVerificacao: ['npm run excecoes:contar'] } : {}), ...(nome === 'web' ? { comandosDeVerificacao: ['npm run types:check', 'npm run lint'] } : {}) } }))
        lista.push({ nome, pasta: p, branchBase: 'homolog', ...(nome === 'ref' ? { somenteLeitura: true, protegidos: ['config/segredo.php'] } : {}), ...(nome === 'api' ? { protegidos: ['segredo.env'] } : {}) })
      }
      // Cada pergunta ao Jean fica registrada; `responder` decide a resposta (o merge pode ser devolvido no teste).
      const perguntas = []
      const R = { responder: () => ({ texto: 'pode ir', aprovado: true }) }
      const s = criarFerramentasArquiteta({ home: lab, base, projeto: { apelido: 'rein', pasta: proj, repositorios: ajustar(lista) }, contratoExecutor: '', contratoRevisor: '', emitir: () => {}, perguntar: async (p) => (perguntas.push(p), R.responder(p)), avisar: () => {}, ...extra })
      const chamar = comSpecAprovada(lab, async (nome, args = {}) => (await s.instance._registeredTools[nome].handler(args, {})).content[0].text)
      const branch = (nome) => g(['rev-parse', '--abbrev-ref', 'HEAD'], join(proj, nome))
      const temBranch = (nome, b) => { try { g(['rev-parse', '--verify', '--quiet', `refs/heads/${b}`], join(proj, nome)); return true } catch { return false } }
      const atividade = () => JSON.parse(readFileSync(join(lab, 'atividades', readdirSync(join(lab, 'atividades')).filter(semOculto)[0], 'atividade.json'), 'utf8'))
      /** Cada execução do executor/revisor falso: a pasta onde rodou e o pedido (stdin) que recebeu. */
      const execucoes = () =>
        existsSync(log)
          ? readFileSync(log, 'utf8')
              .split('@@FIM\n')
              .filter((b) => b.startsWith('@@CWD '))
              .map((b) => {
                // O executor recebe um JSON no stdin, com o pedido em base64.
                const bruto = b.slice(b.indexOf('\n') + 1).trim()
                let pedido = bruto
                let json = null
                try {
                  json = JSON.parse(bruto)
                  pedido = Buffer.from(json.pedidoBase64 ?? '', 'base64').toString('utf8')
                } catch {
                  /* não era JSON: fica o texto cru */
                }
                return { cwd: b.slice(6, b.indexOf('\n')).trim(), pedido, json }
              })
          : []
      return { lab, proj, g, perguntas, R, chamar, branch, temBranch, atividade, execucoes, limpar: () => rmSync(lab, { recursive: true, force: true }) }
    }
    const PRONTO = { escopo_de_teste: 'os testes da área que muda, mais a arquitetura', teste_final: 'cada fase rodou no seu repositório e na branch da atividade', criterios_aceite: 'nenhum repositório ficou pela metade' }
    const fase = (nome, repositorio) => ({ nome, instrucao: `teste seco: ${nome}`, teste: 'nada a testar, é teste seco', depende: [], repositorio })
    const APROVAR = { resumo: 'duas fases de teste seco, uma em cada repositório', decisoes: 'nenhuma decisão: é teste seco' }

    // (a) o caminho feliz
    {
      const L = montar()
      try {
        await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Duas pontas', objetivo: 'branch em cada repositório', ambiente: 'desenvolvimento', branch: 'feat/duas-pontas' })
        await L.chamar('definir_fases', { fases: [fase('na api', 'api'), fase('no web', 'web'), fase('lendo o ref', 'ref')], ...PRONTO })
        const r = await L.chamar('aprovar_plano', APROVAR)
        ok('aprovar: api e web na branch da atividade', L.branch('api') === 'feat/duas-pontas' && L.branch('web') === 'feat/duas-pontas', r)
        ok('aprovar: o repositório só leitura fica como estava', L.branch('ref') === 'homolog' && !L.temBranch('ref', 'feat/duas-pontas'))
        ok('aprovar: a atividade guarda a branch de cada um', JSON.stringify(L.atividade().branches) === JSON.stringify({ api: 'feat/duas-pontas', web: 'feat/duas-pontas' }) && L.atividade().estado === 'executando')
        ok('aprovar: a mensagem diz de onde cada uma nasceu', r.includes('api (de origin/homolog)') && r.includes('web (de origin/homolog)'), r)
      } finally {
        L.limpar()
      }
    }
    // (b) árvore suja num deles: nenhum troca
    {
      const L = montar()
      try {
        await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Suja', objetivo: 'árvore suja no web', branch: 'feat/suja' })
        writeFileSync(join(L.proj, 'web', 'README.md'), '# mexido\n')
        await L.chamar('definir_fases', { fases: [fase('na api', 'api'), fase('no web', 'web')], ...PRONTO })
        const r = await L.chamar('aprovar_plano', APROVAR)
        // 02/11: a árvore suja é vista ANTES do cartão — nada é perguntado ao Jean (antes ele aprovava e só então via o erro).
        ok('árvore suja: recusa citando o repositório, antes do cartão', r.includes('web') && r.includes('Nada foi perguntado ao Jean'), r)
        ok('árvore suja: nenhum repositório trocou', L.branch('api') === 'homolog' && L.branch('web') === 'homolog' && L.atividade().estado === 'aguardando-ok')
      } finally {
        L.limpar()
      }
    }
    // (c) o segundo falha no checkout: o primeiro volta
    {
      const L = montar({ web: 'v1' })
      try {
        await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Volta', objetivo: 'o web falha no checkout', ambiente: 'desenvolvimento', branch: 'feat/volta' })
        await L.chamar('definir_fases', { fases: [fase('na api', 'api'), fase('no web', 'web')], ...PRONTO })
        const r = await L.chamar('aprovar_plano', APROVAR)
        ok('falha no segundo: recusa citando o web', r.startsWith('web:') || r.includes('web: não consegui criar') || r.includes('web: a base "v1" não existe'), r) // beco 4: a base que não existe é recusada ANTES do cartão (conferirBranchAntesDoPlano), com a mesma citação do web
        ok('falha no segundo: a api voltou para homolog e a branch nova sumiu', L.branch('api') === 'homolog' && !L.temBranch('api', 'feat/volta'))
        ok('falha no segundo: a atividade continua esperando o ok', L.atividade().estado === 'aguardando-ok' && !L.atividade().branches)
      } finally {
        L.limpar()
      }
    }
    // (d) repositório que entra depois do ok ganha a branch na primeira fase dele
    {
      const L = montar()
      try {
        await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Depois', objetivo: 'o web entra depois', branch: 'feat/depois' })
        await L.chamar('definir_fases', { fases: [fase('na api', 'api')], ...PRONTO })
        await L.chamar('aprovar_plano', APROVAR)
        ok('só a api tocada no ok: o web segue em homolog', L.branch('api') === 'feat/depois' && L.branch('web') === 'homolog')
        await L.chamar('acrescentar_fase', { fases: [fase('no web', 'web')], motivo: 'apareceu trabalho no web para o mesmo objetivo' })
        const num = L.atividade().fases.find((f) => f.repositorio === 'web').numero
        await L.chamar('executar_fase', { numero: num, modelo: 'claude-haiku-5' })
        ok('a primeira fase do web cria a branch nele', L.branch('web') === 'feat/depois' && L.atividade().branches?.web === 'feat/depois')
      } finally {
        L.limpar()
      }
    }

    console.log('(7) fase 4 — diff e revisão por repositório')
    {
      // O servidor do ambiente é dublado (nada de SSH/VPN no teste): registra o que o review final pediu para ler.
      const lidasNoServidor = []
      const L = montar({}, { medidorDeAmbiente: async (amb, tipo, texto) => (lidasNoServidor.push({ amb, tipo, texto }), { ok: true, saida: 'não devia ser lido' }) })
      const espera = async (cond, ms = 15000) => {
        const ate = Date.now() + ms
        while (!cond() && Date.now() < ate) await new Promise((r) => setTimeout(r, 100))
        return cond()
      }
      try {
        await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Revisão', objetivo: 'diff e revisão em cada repositório', branch: 'feat/revisao' })
        await L.chamar('definir_fases', { fases: [fase('na api', 'api'), fase('no web', 'web')], ...PRONTO })
        await L.chamar('aprovar_plano', APROVAR)
        // O mesmo arquivo nos dois repositórios: o diff não pode colidir.
        writeFileSync(join(L.proj, 'api', 'README.md'), '# api mudou\n')
        writeFileSync(join(L.proj, 'web', 'README.md'), '# web mudou\n')
        // Arquivo novo, ainda fora do git, entra; o protegido novo, não.
        writeFileSync(join(L.proj, 'api', 'novo.ts'), 'export const novo = 1\n')
        writeFileSync(join(L.proj, 'api', 'segredo.env'), 'SENHA=nao-pode-aparecer\n')
        await L.chamar('executar_fase', { numero: 1, modelo: 'claude-haiku-5' })
        await L.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git status --short'], repositorio: 'api' })
        await L.chamar('marcar_fase', { numero: 1, resultado: 'ok', evidencia: 'o README da api mudou, visto no git status da api', achados: 'nada' })
        const pastaFases = join(L.lab, 'atividades', readdirSync(join(L.lab, 'atividades')).filter(semOculto)[0], 'fases')
        const snap = existsSync(join(pastaFases, 'fase-1.diff')) ? readFileSync(join(pastaFases, 'fase-1.diff'), 'utf8') : ''
        // 2026-10-22 (decisão do Jean): não há review de fase — marcar_fase ok não grava snapshot nem abre o revisor de fundo.
        ok('sem review de fase: marcar_fase ok não grava snapshot', snap === '', snap.slice(0, 200))
        await new Promise((r) => setTimeout(r, 1500))
        ok('sem review de fase: o revisor de fundo não roda', L.execucoes().filter((e) => e.pedido.includes('EM SEGUNDO PLANO')).length === 0)
        const rFase = await L.chamar('revisar_mudanca', { foco: 'confere a mudança do README do web', caminhos: ['web/README.md'], tipo: 'fase', fase: 2 })
        ok('revisar_mudanca de fase: recusado, o review é só o final', rFase.includes('review de fase não existe mais'), rFase.slice(0, 200))
        void espera
        // Item 4 da reavaliação (2026-10-25): a SPEC declarou `muda: true` — o pedido do final traz os consumidores e manda conferir cada
        // um. Gravado antes do PRIMEIRO final: o segundo final desta atividade seria a síntese dos parciais, sem sessão nova de revisor.
        const arqContrato = join(L.lab, 'atividades', readdirSync(join(L.lab, 'atividades')).filter(semOculto)[0], 'atividade.json')
        writeFileSync(arqContrato, JSON.stringify({ ...JSON.parse(readFileSync(arqContrato, 'utf8')), contrato: { muda: true, oQue: 'a lista de clientes deixa de devolver id e devolve codcadgeral', nasceEm: 'api', consumidores: [{ repositorio: 'web', onde: 'src/Cliente.vue:12', comoProcurei: 'procurar_consumidores com "codcadgeral": uma ocorrência' }, { repositorio: 'ref', onde: 'nenhum', comoProcurei: 'procurar_consumidores: nenhuma ocorrência' }] } }, null, 2))
        await L.chamar('revisar_mudanca', { foco: 'a atividade inteira: os dois READMEs', caminhos: ['api/README.md', 'web/README.md', 'mobile/x.ts'], tipo: 'final', leituras_do_ambiente: [{ tipo: 'comando', texto: 'cat versao.txt' }] })
        const revFinal = L.execucoes().filter((e) => e.pedido.includes('Revise a mudança que uma fase')).at(-1)
        ok('revisar_mudanca final: o revisor fica na pasta do projeto', revFinal?.cwd === L.proj, revFinal?.cwd)
        ok('revisar_mudanca final: manda olhar cada repositório com git -C', !!revFinal?.pedido.includes(`git -C ${join(L.proj, 'api')} status --short`) && !!revFinal?.pedido.includes(`git -C ${join(L.proj, 'web')} diff`))
        ok('revisar_mudanca final: os testes de cada repositório, de dentro dele', !!revFinal?.pedido.includes(`cd ${join(L.proj, 'api')}`) && !!revFinal?.pedido.includes('`node conferir.mjs`'))
        ok('revisar_mudanca final: caminho fora de qualquer repositório é "git cego"', !!revFinal?.pedido.includes('`mobile/x.ts`') && !!revFinal?.pedido.includes('O git NÃO mostra'))
        ok('revisar_mudanca final: com código na atividade (api/novo.ts), roda o escopo de teste aprovado no plano', !!revFinal?.pedido.includes('ESCOPO DE TESTE aprovado') && !!revFinal?.pedido.includes('os testes da área que muda') && !revFinal?.pedido.includes('NÃO rode a suíte'))
        // Decisão do Jean (2026-10-24): o revisor do final recebe os caminhos da SPEC e do PLAN (ficam na pasta da atividade, fora do repositório) e lê a pasta.
        const pastaDaAtividade = join(L.lab, 'atividades', readdirSync(join(L.lab, 'atividades')).filter(semOculto)[0])
        ok('revisar_mudanca final: o pedido traz o caminho absoluto da SPEC e do PLAN', !!revFinal?.pedido.includes(join(pastaDaAtividade, 'SPEC.md')) && !!revFinal?.pedido.includes(join(pastaDaAtividade, 'PLAN.md')), revFinal?.pedido.slice(0, 300))
        ok('revisar_mudanca final: a pasta da atividade entra como raiz extra de leitura', Array.isArray(revFinal?.json?.raizesExtras) && revFinal.json.raizesExtras.includes(pastaDaAtividade) && revFinal.json.somenteLeitura === true, JSON.stringify(revFinal?.json?.raizesExtras))
        // 26/10 (REIN): `caminhos` vazio só vale em atividade SEM diff; com código tocado (api/novo.ts), a lista segue obrigatória.
        const vazioComDiff = await L.chamar('revisar_mudanca', { foco: 'a atividade inteira, sem dizer o que tocou', caminhos: [], tipo: 'final' })
        ok('revisar_mudanca final: caminhos vazio numa atividade COM diff é recusado, dizendo como sair', vazioComDiff.includes('caminhos vazio só vale') && vazioComDiff.includes('informe os caminhos'), vazioComDiff.slice(0, 300))
        const semCaminhosComDiff = await L.chamar('revisar_mudanca', { foco: 'a atividade inteira, sem o campo', tipo: 'final' })
        ok('revisar_mudanca final: sem o campo caminhos, numa atividade COM diff, é o mesmo caso', semCaminhosComDiff.includes('caminhos vazio só vale'), semCaminhosComDiff.slice(0, 300))
        // Decisão do Jean (2026-10-25): as verificações que o projeto declara entram no brief do final e na lista que o revisor pode rodar.
        ok('revisar_mudanca final: o brief lista as verificações declaradas, de dentro de cada repositório', !!revFinal?.pedido.includes('**Verificações declaradas**') && !!revFinal.pedido.includes(`web (\`cd ${join(L.proj, 'web')}\`): \`npm run types:check\` · \`npm run lint\``) && !!revFinal.pedido.includes(`api (\`cd ${join(L.proj, 'api')}\`): \`npm run excecoes:contar\``), revFinal?.pedido.slice(-2500))
        ok('revisar_mudanca final: quem não declarou verificação (ref) fica fora do parágrafo', !/Verificações declaradas[^\n]*ref \(/.test(revFinal?.pedido ?? ''))
        ok('revisar_mudanca final: o brief diz para rodar as que o diff pede e não escrever "fora do escopo"', !!revFinal?.pedido.includes('diff em `.ts` → typecheck') && !!revFinal.pedido.includes('Não escreva "fora do escopo" para uma verificação declarada'))
        ok('revisar_mudanca final: as verificações vão para a lista de comandos que o envelope do revisor aceita', ['npm run types:check', 'npm run excecoes:contar', 'node conferir.mjs'].every((c) => revFinal?.json?.comandosDeTeste?.includes(c)), JSON.stringify(revFinal?.json?.comandosDeTeste))
        ok('revisar_mudanca final: o brief manda procurar os consumidores nos outros repositórios', !!revFinal?.pedido.includes('procure os consumidores nos outros repositórios') && ['api', 'web', 'ref'].every((n) => revFinal.pedido.includes(`\`${join(L.proj, n)}\``)), revFinal?.pedido.slice(-2500))
        ok('revisar_mudanca final: a raiz do projeto e TODOS os repositórios entram como raiz extra de leitura (ao lado da pasta da atividade)', [L.proj, join(L.proj, 'api'), join(L.proj, 'web'), join(L.proj, 'ref'), pastaDaAtividade].every((p) => revFinal?.json?.raizesExtras?.includes(p)), JSON.stringify(revFinal?.json?.raizesExtras))
        ok('revisar_mudanca final: a sessão continua só de leitura', revFinal?.json?.somenteLeitura === true)
        ok('revisar_mudanca final com contrato.muda: o pedido traz o que muda e o consumidor declarado com arquivo:linha', !!revFinal?.pedido.includes('MUDA contrato que outros repositórios usam') && !!revFinal.pedido.includes('a lista de clientes deixa de devolver id') && !!revFinal.pedido.includes('- web: src/Cliente.vue:12'), revFinal?.pedido.slice(-2500))
        ok('revisar_mudanca final com contrato.muda: manda conferir cada consumidor, consumidor quebrado é [bloqueia] e os "nenhum" vão à parte', !!revFinal?.pedido.includes('Confira CADA consumidor') && !!revFinal.pedido.includes('Consumidor quebrado é `[bloqueia]`') && !!revFinal.pedido.includes('Declarados SEM consumidor: ref'), revFinal?.pedido.slice(-2500))
        // Atividade sem `ambiente`: as leituras do servidor pedidas na chamada são ignoradas (não há servidor da atividade a medir).
        ok('revisar_mudanca final sem ambiente na atividade: as leituras do servidor pedidas não são feitas', lidasNoServidor.length === 0 && !revFinal?.pedido.includes('Evidência do servidor'), JSON.stringify(lidasNoServidor))
        const errado = await L.chamar('revisar_mudanca', { foco: 'repositório que não existe', caminhos: ['x/y'], tipo: 'final', repositorio: 'mobile' })
        ok('revisar_mudanca: repositório inexistente é recusado', errado.includes('"mobile" não existe'), errado.slice(0, 200))

        // 2026-10-22 (decisão do Jean): depois do review final, achado não vira fase; vai para uma atividade nova.
        const depois = await L.chamar('acrescentar_fase', { fases: [fase('achado do review', 'api')], motivo: 'corrigir um achado do review final' })
        ok('depois do final: acrescentar_fase é recusado', depois.includes('achado não vira fase'), depois.slice(0, 200))
        // 2026-10-24: a etapa Documentar vem depois do final por desenho — fase só de documentação passa; qualquer fase de código junto, não.
        const mistura = await L.chamar('acrescentar_fase', { fases: [{ ...fase('documentar', 'projeto'), documentacao: true }, fase('código de novo', 'api')], motivo: 'documentar e de quebra mexer em código' })
        ok('depois do final: documentação misturada com fase de código continua recusada', mistura.includes('achado não vira fase'), mistura.slice(0, 200))
        const antesDoc = JSON.parse(readFileSync(join(pastaDaAtividade, 'atividade.json'), 'utf8')).fases.length
        const doc = await L.chamar('acrescentar_fase', { fases: [{ ...fase('documentar a decisão', 'projeto'), documentacao: true }], motivo: 'etapa Documentar: registrar a decisão da atividade' })
        const depoisDoc = JSON.parse(readFileSync(join(pastaDaAtividade, 'atividade.json'), 'utf8')).fases
        ok('depois do final: fase só de documentação é aceita', !doc.includes('achado não vira fase') && depoisDoc.length === antesDoc + 1 && depoisDoc.at(-1).documentacao === true, doc.slice(0, 300))
        // 2026-10-24: achado só de comentário no código da própria atividade — fase so_comentario, conferida por máquina ao fechar.
        const comentarioMisturado = await L.chamar('acrescentar_fase', { fases: [{ ...fase('ajustar o comentário', 'api'), so_comentario: true }, fase('código de novo', 'api')], motivo: 'comentário errado e de quebra mexer em código' })
        ok('depois do final: so_comentario misturada com fase de código continua recusada', comentarioMisturado.includes('achado não vira fase'), comentarioMisturado.slice(0, 200))
        const antesCom = JSON.parse(readFileSync(join(pastaDaAtividade, 'atividade.json'), 'utf8')).fases.length
        const com = await L.chamar('acrescentar_fase', { fases: [{ ...fase('corrigir o comentário "fase 1 desta atividade"', 'api'), so_comentario: true }], motivo: 'o review final apontou comentário com a atribuição errada em código que a atividade mudou' })
        const depoisCom = JSON.parse(readFileSync(join(pastaDaAtividade, 'atividade.json'), 'utf8')).fases
        ok('depois do final: fase só de so_comentario é aceita', !com.includes('achado não vira fase') && depoisCom.length === antesCom + 1 && depoisCom.at(-1).so_comentario === true, com.slice(0, 300))
        const docEComentario = await L.chamar('acrescentar_fase', { fases: [{ ...fase('documentar', 'projeto'), documentacao: true }, { ...fase('comentário', 'api'), so_comentario: true }], motivo: 'documentar e ajustar o comentário do achado' })
        ok('depois do final: documentação e so_comentario juntas são aceitas', !docEComentario.includes('achado não vira fase'), docEComentario.slice(0, 300))
        const faseAmbigua = await L.chamar('acrescentar_fase', { fases: [{ ...fase('as duas coisas', 'api'), so_comentario: true, documentacao: true }], motivo: 'fase marcada como documentação e como comentário' })
        ok('so_comentario junto com documentacao na MESMA fase é recusada', faseAmbigua.includes('escolha "documentacao" ou "so_comentario"'), faseAmbigua.slice(0, 300))
        // A conferência por máquina, com git de verdade: o diff de antes é guardado ao abrir a fase e comparado ao fechar.
        const numCom = depoisCom.at(-1).numero
        const arquivoNovo = join(L.proj, 'api', 'novo.ts')
        await L.chamar('executar_fase', { numero: numCom, modelo: 'claude-haiku-5' })
        ok('so_comentario: executar_fase guarda o diff de antes da fase', existsSync(join(pastaDaAtividade, 'fases', 'inicio-fase-' + numCom + '.diff')))
        writeFileSync(arquivoNovo, 'export const novo = 2\n// fase 1 desta atividade, corrigido\n')
        await L.chamar('observar_projeto', { objetivo: 'ver o que a fase mudou', comandos: ['git status --short'], repositorio: 'api' })
        const recusadaCodigo = await L.chamar('marcar_fase', { numero: numCom, resultado: 'ok', evidencia: 'git status da api: novo.ts mudou', achados: 'nada' })
        ok('so_comentario: mudar código na fase impede o ok e nomeia as linhas', recusadaCodigo.includes('só-comentário') && recusadaCodigo.includes('+export const novo = 2') && recusadaCodigo.includes('+export const novo = 1') && recusadaCodigo.includes('atividade nova'), recusadaCodigo.slice(0, 500))
        ok('so_comentario: a fase segue em curso depois da recusa', JSON.parse(readFileSync(join(pastaDaAtividade, 'atividade.json'), 'utf8')).fases.find((f) => f.numero === numCom).estado === 'em-curso')
        writeFileSync(arquivoNovo, 'export const novo = 1\n// fase 1 desta atividade, corrigido\n')
        const aceitaComentario = await L.chamar('marcar_fase', { numero: numCom, resultado: 'ok', evidencia: 'git status da api: só o comentário de novo.ts mudou', achados: 'nada' })
        ok('so_comentario: desfeito o código, só o comentário mudou e a fase fecha ok', !aceitaComentario.includes('só-comentário') && JSON.parse(readFileSync(join(pastaDaAtividade, 'atividade.json'), 'utf8')).fases.find((f) => f.numero === numCom).estado === 'ok', aceitaComentario.slice(0, 300))
        const pastaAtiv = join(L.lab, 'atividades', readdirSync(join(L.lab, 'atividades')).filter(semOculto)[0])
        const arqAtiv = join(pastaAtiv, 'atividade.json')
        const comAchados = JSON.parse(readFileSync(arqAtiv, 'utf8'))
        writeFileSync(arqAtiv, JSON.stringify({ ...comAchados, achadosDoFinalAbertos: 2 }, null, 2))
        const CONCLUIR_SECO = { resultado: 'teste seco', consolidacao: 'nada a commitar: teste seco', nao_confirmado: 'nada', documentacao: 'nada — teste seco', roteiro_teste: '1. Nada a ver.', fraseParaOJean: 'Terminei o teste seco.' }
        // 26/10 (REIN, aviso de sessão expirada): o achado de comentário corrigido por fase so_comentario NÃO pede sub-atividade vazia.
        const com26 = JSON.parse(readFileSync(arqAtiv, 'utf8'))
        const faseCom26 = com26.fases.find((f) => f.numero === numCom)
        ok('so_comentario: a fase guarda os arquivos que a plataforma mediu ao fechar', (faseCom26.arquivosDeComentario ?? []).some((x) => x.endsWith('novo.ts')), JSON.stringify(faseCom26.arquivosDeComentario))
        writeFileSync(
          arqAtiv,
          JSON.stringify(
            {
              ...com26,
              ultimoReviewFinalEm: com26.primeiroReviewFinalEm,
              achadosDoFinalAbertos: 2,
              achadosDoFinal: [
                { arquivo: 'novo.ts', linha: 2, texto: '[corrige] comentário com a atribuição "fase 1 desta atividade" errada' },
                { arquivo: 'README.md', linha: 1, texto: '[corrige] o título mudou sem motivo' }
              ]
            },
            null,
            2
          )
        )
        const auto26 = await L.chamar('concluir_atividade', CONCLUIR_SECO)
        const depoisAuto26 = JSON.parse(readFileSync(arqAtiv, 'utf8'))
        ok(
          'achado de comentário corrigido por fase so_comentario: baixa sozinho, e a recusa lista só o que sobrou (o de código)',
          depoisAuto26.achadosDoFinal[0].resolvido?.automatico === true &&
            depoisAuto26.achadosDoFinalAbertos === 1 &&
            auto26.includes('1 achado(s) [bloqueia]/[corrige]') &&
            auto26.includes('1. README.md:1') &&
            !auto26.includes('1. novo.ts') &&
            auto26.includes('achados_resolvidos'),
          auto26.slice(0, 600)
        )
        const comoOutroArquivo26 = await L.chamar('concluir_atividade', { ...CONCLUIR_SECO, achados_resolvidos: [{ achado: '1', tipo: 'comentario', como: 'fase ' + numCom }] })
        ok('achado de código declarado "comentário" com a fase que mudou OUTRO arquivo: recusa', comoOutroArquivo26.includes('só mudou') && comoOutroArquivo26.includes('README.md'), comoOutroArquivo26.slice(0, 400))
        const semProva26 = await L.chamar('concluir_atividade', { ...CONCLUIR_SECO, achados_resolvidos: [{ achado: '1', tipo: 'evidencia', como: 'provas/nao-existe.txt' }] })
        ok('achado "resolvido" por evidência que não existe na pasta da atividade: recusa', semProva26.includes('precisa citar um arquivo que existe'), semProva26.slice(0, 400))
        ok('as recusas não baixaram nada', JSON.parse(readFileSync(arqAtiv, 'utf8')).achadosDoFinalAbertos === 1)
        // volta ao formato de antes (só o contador), que os casos abaixo usam
        writeFileSync(arqAtiv, JSON.stringify({ ...comAchados, achadosDoFinalAbertos: 2 }, null, 2))
        const barrado = await L.chamar('concluir_atividade', CONCLUIR_SECO)
        ok('achado do final sem destino: concluir é recusado', barrado.includes('2 achado(s) [bloqueia]/[corrige]'), barrado.slice(0, 200))
        await L.chamar('registrar_sub_atividade', { titulo: 'Achados do review final', objetivo: 'api/README.md:1 — o título mudou sem motivo', motivo: 'achados do review final da atividade de revisão', entrega_o_pedido: false })
        ok('registrar_sub_atividade zera os achados em aberto', JSON.parse(readFileSync(arqAtiv, 'utf8')).achadosDoFinalAbertos === 0)
        writeFileSync(arqAtiv, JSON.stringify({ ...JSON.parse(readFileSync(arqAtiv, 'utf8')), achadosDoFinalAbertos: 1 }, null, 2))
        const descartado = await L.chamar('concluir_atividade', { ...CONCLUIR_SECO, achados_descartados: 'descarta, não vale a pena' })
        ok('achados_descartados com a palavra do Jean passa a trava', !descartado.includes('achado(s) [bloqueia]/[corrige]'), descartado.slice(0, 200))
      } finally {
        L.limpar()
      }
    }

    console.log('(8) fase 5 — consolidar, publicar e concluir por repositório')
    {
      const L = montar()
      const g = (args, nome) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: join(L.proj, nome), stdio: 'pipe' }).toString().trim()
      const noRemoto = (nome, branch) => {
        try {
          execFileSync('git', ['--git-dir', join(L.lab, 'remotos', `${nome}.git`), 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { stdio: 'pipe' })
          return true
        } catch {
          return false
        }
      }
      try {
        await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Fim', objetivo: 'consolidar e concluir em cada repositório', branch: 'feat/fim' })
        await L.chamar('definir_fases', { fases: [fase('na api', 'api'), fase('no web', 'web')], ...PRONTO })
        await L.chamar('aprovar_plano', APROVAR)
        writeFileSync(join(L.proj, 'api', 'README.md'), '# api mudou\n')
        writeFileSync(join(L.proj, 'web', 'README.md'), '# web mudou\n')

        const ro = await L.chamar('consolidar', { mensagem: 'nada', repositorio: 'ref', arquivos: ['README.md'] })
        ok('consolidar: repositório só leitura é recusado', ro.includes('só leitura'), ro)
        const semPrefixo = await L.chamar('consolidar', { mensagem: 'nada', arquivos: ['README.md'] })
        ok('consolidar: caminho sem o nome do repositório é recusado', semPrefixo.includes('sem o nome do repositório'), semPrefixo)
        const semLista = await L.chamar('consolidar', { mensagem: 'docs: sem lista' })
        ok('consolidar: sem a lista de arquivos recusa', semLista.includes('"arquivos"') && semLista.includes('obrigatória'), semLista)
        const c = await L.chamar('consolidar', { mensagem: 'docs: os dois READMEs', arquivos: ['api/README.md', 'web/README.md'] })
        ok('consolidar: commita nos dois, cada um na branch da atividade', c.includes('api ') && c.includes('web ') && g(['log', '-1', '--format=%s'], 'api') === 'docs: os dois READMEs' && g(['log', '-1', '--format=%s'], 'web') === 'docs: os dois READMEs', c)
        ok('consolidar: o só leitura fica intocado', g(['log', '-1', '--format=%s'], 'ref') === 'um')

        // Branch protegida num repositório: nenhum commita.
        g(['checkout', '-q', 'homolog'], 'api')
        writeFileSync(join(L.proj, 'api', 'novo.txt'), 'novo\n')
        writeFileSync(join(L.proj, 'web', 'README.md'), '# web mudou de novo\n')
        const prot = await L.chamar('consolidar', { mensagem: 'não deveria entrar', arquivos: ['api/novo.txt', 'web/README.md'] })
        ok('consolidar: base protegida em um repositório recusa todos', prot.includes('api: a branch atual é "homolog"') && prot.includes('nenhum repositório foi commitado'), prot)
        ok('consolidar: e o outro não recebeu commit', g(['log', '-1', '--format=%s'], 'web') === 'docs: os dois READMEs')
        g(['checkout', '-q', 'feat/fim'], 'api')
        await L.chamar('consolidar', { mensagem: 'docs: o segundo passo', arquivos: ['api/novo.txt', 'web/README.md'] })

        // O caso da terceira rodada (2026-10-19): o "fix" já tinha entrado num
        // commit anterior, e o consolidar sem lista levou a nota de outra coisa.
        writeFileSync(join(L.proj, 'api', 'nota-adr.md'), 'nota\n')
        const fix = await L.chamar('consolidar', { mensagem: 'fix(test): o fix que já entrou', repositorio: 'api', arquivos: ['novo.txt'] })
        ok('consolidar: arquivo sem mudança pendente recusa, sem commitar nada', fix.includes('sem mudança pendente em novo.txt') && fix.includes('Nenhum repositório foi commitado') && g(['log', '-1', '--format=%s'], 'api') === 'docs: o segundo passo', fix)
        ok('consolidar: a nota de outra coisa segue pendente', g(['status', '--porcelain'], 'api').includes('nota-adr.md'))
        // Arquivo novo em pasta nova: o porcelain mostra só a pasta; a conferência vê o arquivo.
        mkdirSync(join(L.proj, 'api', 'pasta-nova'), { recursive: true })
        writeFileSync(join(L.proj, 'api', 'pasta-nova', 'x.txt'), 'x\n')
        const novaPasta = await L.chamar('consolidar', { mensagem: 'feat: arquivo em pasta nova', repositorio: 'api', arquivos: ['pasta-nova/x.txt'] })
        ok('consolidar: arquivo novo em pasta nova entra, e a sobra é dita', g(['log', '-1', '--format=%s'], 'api') === 'feat: arquivo em pasta nova' && novaPasta.includes('ficou sem commit: nota-adr.md'), novaPasta)
        await L.chamar('consolidar', { mensagem: 'docs: a nota', repositorio: 'api', arquivos: ['nota-adr.md'] })

        // 20/11 (lacuna 4): a atividade APAGOU um arquivo (`git rm`: removido no índice e fora da árvore). `git add -- <arquivo apagado>` falhava com
        // "pathspec did not match" e derrubava o consolidar inteiro; o caminho já removido sai do add e o commit leva a remoção.
        writeFileSync(join(L.proj, 'api', 'a-apagar.txt'), 'vai sumir\n')
        await L.chamar('consolidar', { mensagem: 'feat: arquivo que sera apagado', repositorio: 'api', arquivos: ['a-apagar.txt'] })
        g(['rm', '-q', 'a-apagar.txt'], 'api')
        writeFileSync(join(L.proj, 'api', 'junto.txt'), 'muda junto\n')
        const comRemocao = await L.chamar('consolidar', { mensagem: 'refactor: apaga o arquivo e muda outro', repositorio: 'api', arquivos: ['a-apagar.txt', 'junto.txt'] })
        ok('consolidar: caminho já removido no índice não derruba o add; o commit leva a remoção e o arquivo novo', !comRemocao.includes('pathspec') && !comRemocao.includes('"git add" falhou') && g(['log', '-1', '--format=%s'], 'api') === 'refactor: apaga o arquivo e muda outro' && g(['show', '--name-status', '--format=', 'HEAD'], 'api').split('\n').sort().join('|') === 'A\tjunto.txt|D\ta-apagar.txt', comRemocao)
        // Só remoção: a lista inteira já está removida, não há o que adicionar, e o commit sai com a remoção.
        writeFileSync(join(L.proj, 'api', 'so-sai.txt'), 'x\n')
        await L.chamar('consolidar', { mensagem: 'feat: outro que sera apagado', repositorio: 'api', arquivos: ['so-sai.txt'] })
        g(['rm', '-q', 'so-sai.txt'], 'api')
        const soRemocao = await L.chamar('consolidar', { mensagem: 'chore: so remove', repositorio: 'api', arquivos: ['so-sai.txt'] })
        ok('consolidar: lista só de arquivos já removidos também commita', g(['log', '-1', '--format=%s'], 'api') === 'chore: so remove' && g(['show', '--name-status', '--format=', 'HEAD'], 'api') === 'D\tso-sai.txt', soRemocao)
        // O vizinho que não muda: caminho que não existe e não foi removido segue recusado como "sem mudança pendente".
        const fantasma = await L.chamar('consolidar', { mensagem: 'nada', repositorio: 'api', arquivos: ['nao-existe.txt'] })
        ok('consolidar: caminho que nunca existiu segue recusado', fantasma.includes('sem mudança pendente em nao-existe.txt'), fantasma)

        const estado = await L.chamar('estado_da_atividade')
        ok('estado_da_atividade: as branches de cada repositório, com os commits à frente', estado.includes('- api: branch `feat/fim` · base origin/homolog · 8 commit(s) à frente') && estado.includes('- web: branch `feat/fim`'), estado)

        // Concluir: o push de um falha → bloqueia; com os dois, publica.
        g(['remote', 'set-url', 'origin', join(L.lab, 'remotos', 'nao-existe.git')], 'web')
        const CONCLUIR = { resultado: 'os dois READMEs mudaram e foram consolidados', consolidacao: 'feat/fim na api e no web', nao_confirmado: 'nada', fraseParaOJean: 'Terminei a atividade de teste nos dois repositórios.' }
        const bloqueado = await L.chamar('concluir_atividade', CONCLUIR)
        ok('concluir: push falhando em um repositório bloqueia a conclusão', bloqueado.includes('A publicação falhou') && bloqueado.includes('web: ⚠ FALHOU'), bloqueado.slice(0, 400))
        ok('concluir: a atividade continua aberta', ['executando'].includes(L.atividade().estado))
        g(['remote', 'set-url', 'origin', join(L.lab, 'remotos', 'web.git')], 'web')
        await L.chamar('concluir_atividade', CONCLUIR)
        ok('concluir: as duas branches foram publicadas nos remotos', noRemoto('api', 'feat/fim') && noRemoto('web', 'feat/fim'))
        ok('concluir: o só leitura não publica nada', !noRemoto('ref', 'feat/fim'))
        ok('concluir sem merge autônomo: nenhum pedido de ok do merge', !L.perguntas.some((p) => p.tipo === 'gate-merge'))
      } finally {
        L.limpar()
      }
    }

    console.log('(9) fase 6 — só leitura e protegidos dentro da ponte')
    {
      if (!process.env.ENVELOPE_BUNDLE) execSync('npm run --silent build:ponte:envelope', { stdio: 'inherit' })
      const { decidir } = await import(pathToFileURL(process.env.ENVELOPE_BUNDLE ?? join(process.cwd(), 'ponte', 'envelope.bundle.mjs')).href)
      const R = '/home/jean'
      const P = '/home/jean/projetos/rein'
      const CORE = `${P}/Core`
      const API = `${P}/api`
      const regras = { multiRepo: true, raizesSomenteLeitura: [CORE], protegidos: [{ absoluto: `${CORE}/app/config/config.php`, relativo: 'app/config/config.php' }] }
      const d = (ferramenta, entrada, extra = {}) => decidir(ferramenta, entrada, { raiz: R, ...regras, ...extra })
      const estaciona = (dec, trecho) => dec.acao === 'estacionar' && (!trecho || dec.motivo.includes(trecho))
      ok('protegido: Read pelo caminho absoluto estaciona', estaciona(d('Read', { file_path: `${CORE}/app/config/config.php` }, { cwd: API }), 'PROTEGIDO'))
      ok('protegido: cat relativo, de dentro do Core, estaciona', estaciona(d('Bash', { command: 'cat app/config/config.php' }, { cwd: CORE, somenteLeitura: true }), 'PROTEGIDO'))
      ok('protegido: citado depois de um cd que o envelope não viu, estaciona', estaciona(d('Bash', { command: 'grep -n DB_ app/config/config.php' }, { cwd: API, somenteLeitura: true }), 'PROTEGIDO'))
      ok('protegido: outro arquivo do Core se lê', d('Bash', { command: `cat ${CORE}/app/Models/X.php` }, { cwd: API }).acao !== 'estacionar')
      ok('só leitura: Write no Core estaciona', estaciona(d('Write', { file_path: `${CORE}/app/x.php`, content: 'x' }, { cwd: API }), 'SÓ LEITURA'))
      ok('só leitura: git -C Core commit estaciona', estaciona(d('Bash', { command: `git -C ${CORE} commit -m x` }, { cwd: API }), 'SÓ LEITURA'))
      ok('só leitura: touch com a sessão dentro do Core estaciona', estaciona(d('Bash', { command: 'touch novo.txt' }, { cwd: CORE }), 'SÓ LEITURA'))
      ok('só leitura: ler dentro do Core passa', d('Bash', { command: 'grep -rn Pedido app/Models' }, { cwd: CORE, somenteLeitura: true }).acao !== 'estacionar')
      ok('só leitura: cd para o Core numa sessão que escreve estaciona', estaciona(d('Bash', { command: `cd ${CORE}` }, { cwd: API }), 'cd'))
      ok('só leitura: cd para o Core numa sessão só leitura passa', d('Bash', { command: `cd ${CORE}` }, { cwd: API, somenteLeitura: true }).acao !== 'estacionar')
      ok('push com -C para outro repositório estaciona', estaciona(d('Bash', { command: `git -C ${P}/web push origin feat/x` }, { cwd: API }), '-C'))
      ok('escrever no próprio repositório passa', d('Write', { file_path: `${API}/app/x.php`, content: 'x' }, { cwd: API }).acao !== 'estacionar')
      const semRegras = decidir('Write', { file_path: `${CORE}/app/x.php`, content: 'x' }, { raiz: R })
      ok('projeto de uma pasta só: nada disto existe', semRegras.acao !== 'estacionar')

      // O executor recebe as regras; a fase no repositório só leitura roda só lendo.
      const L = montar()
      try {
        await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Regras', objetivo: 'o envelope recebe as regras', branch: 'feat/regras' })
        await L.chamar('definir_fases', { fases: [fase('na api', 'api'), fase('lendo o ref', 'ref')], ...PRONTO })
        await L.chamar('aprovar_plano', APROVAR)
        await L.chamar('executar_fase', { numero: 1, modelo: 'claude-haiku-5' })
        const naApi = L.execucoes().at(-1)?.json
        const r = naApi?.regrasDosRepositorios
        ok('o executor recebe as raízes só leitura e os protegidos', r?.multiRepo === true && r.raizesSomenteLeitura?.[0] === join(L.proj, 'ref') && r.protegidos?.some((p) => p.absoluto === join(L.proj, 'ref', 'config', 'segredo.php') && p.relativo === 'config/segredo.php'), JSON.stringify(r))
        ok('a fase num repositório que escreve não é só leitura', naApi?.somenteLeitura !== true)
        await L.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git status --short'], repositorio: 'api' })
        await L.chamar('marcar_fase', { numero: 1, resultado: 'ok', evidencia: 'teste seco, nada a mudar na api', achados: 'nada' })
        await L.chamar('executar_fase', { numero: 2, modelo: 'claude-haiku-5' })
        const noRef = L.execucoes().filter((e) => e.json?.somenteLeitura === true && e.cwd === join(L.proj, 'ref'))
        ok('a fase no repositório só leitura roda só lendo', noRef.length === 1, JSON.stringify(L.execucoes().map((e) => [e.cwd, e.json?.somenteLeitura])))
        ok('e o ref não ganhou branch', L.branch('ref') === 'homolog')
      } finally {
        L.limpar()
      }
    }

    console.log('(12) a .IA é base de conhecimento (docs/PLANO-IA-ENXUTA.md)')
    {
      if (!process.env.ENVELOPE_BUNDLE) execSync('npm run --silent build:ponte:envelope', { stdio: 'inherit' })
      const { decidir } = await import(pathToFileURL(process.env.ENVELOPE_BUNDLE ?? join(process.cwd(), 'ponte', 'envelope.bundle.mjs')).href)
      const API = '/home/jean/projetos/rein/api'
      const ia = { protegerIA: [`${API}/docs/.IA`, `${API}/.IA`, `${API}/CLAUDE.md`, `${API}/AGENTS.md`], cwd: API }
      const d = (ferramenta, entrada, extra = ia) => decidir(ferramenta, entrada, { raiz: '/home/jean', ...extra })
      const recusa = (dec) => dec.acao === 'estacionar' && dec.motivo.includes('base de conhecimento')
      ok('.IA: Write em docs/.IA numa fase comum estaciona', recusa(d('Write', { file_path: `${API}/docs/.IA/ANDAMENTO.md`, content: 'x' })))
      ok('.IA: Edit no CLAUDE.md estaciona', recusa(d('Edit', { file_path: `${API}/CLAUDE.md`, old_string: 'a', new_string: 'b' })))
      ok('.IA: redirecionar para docs/.IA pelo Bash, caminho relativo, estaciona', recusa(d('Bash', { command: 'echo nota >> docs/.IA/ARMADILHAS.md' })))
      ok('.IA: ler a .IA continua livre', d('Bash', { command: 'cat docs/.IA/README.md' }).acao !== 'estacionar' && d('Read', { file_path: `${API}/docs/.IA/README.md` }).acao !== 'estacionar')
      // 19/12 (3a5920e): a FICHA (`environment/{ambientes,preview,navegador}.json`) é piso permanente — só o dono muda, pela web. O resto da pasta segue gravável.
      ok('.IA: a parte local (environment/) segue gravável', d('Write', { file_path: `${API}/docs/.IA/environment/ambiente.md`, content: 'x' }).acao !== 'estacionar')
      const fichaBloqueada = d('Write', { file_path: `${API}/docs/.IA/environment/ambientes.json`, content: '{}' })
      ok('.IA: Write em environment/ambientes.json numa fase comum estaciona com o motivo da ficha de ambientes', fichaBloqueada.acao === 'estacionar' && fichaBloqueada.motivo.includes('ficha de ambientes do projeto'), fichaBloqueada.motivo)
      ok('.IA: código do repositório segue gravável', d('Write', { file_path: `${API}/app/Foo.php`, content: 'x' }).acao !== 'estacionar')
      ok('.IA: sem protegerIA (fase de documentação), escreve', d('Write', { file_path: `${API}/docs/.IA/ARMADILHAS.md`, content: 'x' }, {}).acao !== 'estacionar')
      // ADR aceita não se edita, só se supera (2026-10-19).
      const ADR = `${API}/docs/.IA/decisoes/2026-01-01-versao.md`
      const doc = { adrsExistentes: [ADR], cwd: API }
      const recusaADR = (dec) => dec.acao === 'estacionar' && dec.motivo.includes('não se edita')
      ok('ADR: reescrever uma decisão existente estaciona', recusaADR(d('Write', { file_path: ADR, content: 'outra decisão' }, doc)))
      ok('ADR: Edit que troca o texto da decisão estaciona', recusaADR(d('Edit', { file_path: ADR, old_string: 'Decisão: A', new_string: 'Decisão: B' }, doc)))
      ok('ADR: sed -i na decisão pelo Bash estaciona', recusaADR(d('Bash', { command: "sed -i 's/A/B/' docs/.IA/decisoes/2026-01-01-versao.md" }, doc)))
      ok('ADR: acrescentar só a linha Status: superada passa', !recusaADR(d('Edit', { file_path: ADR, old_string: '# 0001 — versão\n', new_string: '# 0001 — versão\nStatus: superada por 0002-versao.md\n' }, doc)))
      ok('ADR: MultiEdit que só acrescenta Status passa', !recusaADR(d('MultiEdit', { file_path: ADR, edits: [{ old_string: '# 0001 — versão', new_string: '# 0001 — versão\n\nStatus: superada por 0002-versao.md' }] }, doc)))
      // O caso real (fase 5 da atividade de documentação, 2026-10-19): a linha entra ENTRE o título e o cabeçalho.
      ok('ADR: Status inserido entre o título e o cabeçalho passa', !recusaADR(d('Edit', { file_path: ADR, old_string: '# 0001 — versão\n\n> Última revisão: 2026-10-14', new_string: '# 0001 — versão\n\nStatus: superada em parte por 0002-versao.md — o trecho X caiu.\n\n> Última revisão: 2026-10-14' }, doc)))
      ok('ADR: mudar uma linha do cabeçalho junto com o Status estaciona', recusaADR(d('Edit', { file_path: ADR, old_string: '# 0001 — versão\n\n> Última revisão: 2026-10-14', new_string: '# 0001 — versão\n\nStatus: superada por 0002.md\n\n> Última revisão: 2026-10-19' }, doc)))
      ok('ADR: trocar a linha Status por outra passa (a forma curta pela "em parte")', !recusaADR(d('Edit', { file_path: ADR, old_string: '# 0001 — versão\n\nStatus: superada por 0002-versao.md\n\n> Última revisão: 2026-10-14', new_string: '# 0001 — versão\n\nStatus: superada em parte por 0002-versao.md — o trecho X caiu.\n\n> Última revisão: 2026-10-14' }, doc)))
      // 17/11 (REIN): o escritor ACRESCENTOU uma linha solta sob `Status: aceita`; era corpo e o envelope recusou, e a mensagem só ensinava a forma curta.
      const ADR_PUB = `${API}/docs/decisoes/2026-09-26-apresentacao-e-demo-saem-da-api.md`
      const docPub = { adrsExistentes: [ADR_PUB], cwd: API }
      const nova = '2026-11-17-apresentacao-resposta-sai-das-bases.md'
      const solta = d('Edit', { file_path: ADR_PUB, old_string: 'Status: aceita\n', new_string: `Status: aceita\nSuperada em parte por ${nova} (a tabela)\n` }, docPub)
      ok('ADR (17/11): acrescentar uma linha solta "Superada em parte por…" sem trocar o Status estaciona', recusaADR(solta))
      ok('ADR (17/11): a recusa ensina a TROCAR a linha Status, nas duas formas (superada por / superada em parte por)', /TROQUE `Status: aceita`/.test(solta.motivo) && solta.motivo.includes('Status: superada em parte por <nova>.md'), solta.motivo)
      ok('ADR (17/11): TROCAR `Status: aceita` por `Status: superada em parte por … — trecho` passa', !recusaADR(d('Edit', { file_path: ADR_PUB, old_string: 'Status: aceita\n', new_string: `Status: superada em parte por ${nova} — a tabela os3_apresentacao_resposta caiu\n` }, docPub)))
      ok('ADR: tirar o Status e não pôr "superada" estaciona', recusaADR(d('Edit', { file_path: ADR, old_string: '# 0001 — versão\n\nStatus: superada por 0002.md', new_string: '# 0001 — versão\n\nStatus: aceita' }, doc)))
      ok('ADR: Status junto com outra mudança estaciona', recusaADR(d('Edit', { file_path: ADR, old_string: '# 0001 — versão', new_string: '# 0001 — versão\nStatus: superada por 0002.md\nE mais um parágrafo' }, doc)))
      ok('ADR: criar uma decisão nova passa', d('Write', { file_path: `${API}/docs/.IA/decisoes/0002-versao.md`, content: 'nova' }, doc).acao !== 'estacionar')
      ok('ADR: ler a decisão continua livre', d('Read', { file_path: ADR }, doc).acao !== 'estacionar')
      // A migração para as duas bases (docs/MAPA-DOCS-C7.md §8): mover, copiar, apagar e mexer só no cabeçalho.
      const WEB = '/home/jean/projetos/rein/web'
      const ADR_WEB = `${WEB}/docs/.IA/decisoes/2026-01-03-sessao.md`
      const mig = { adrsExistentes: [ADR, ADR_WEB], cwd: API }
      ok('ADR: git mv da .IA para docs/decisoes passa', !recusaADR(d('Bash', { command: 'git mv docs/.IA/decisoes/2026-01-01-versao.md docs/decisoes/2026-01-01-versao.md' }, mig)))
      ok('ADR: mv para a pasta da base da verdade passa', !recusaADR(d('Bash', { command: `mkdir -p docs/decisoes && mv ${ADR} docs/decisoes/` }, mig)))
      ok('ADR: cp de outro repositório para a base da verdade passa', !recusaADR(d('Bash', { command: `cp ${ADR_WEB} ${API}/docs/decisoes/2026-01-03-sessao.md` }, mig)))
      ok('ADR: git rm da origem passa', !recusaADR(d('Bash', { command: `git -C ${WEB} rm ${ADR_WEB}` }, mig)))
      ok('ADR: rm de uma ADR que sai passa', !recusaADR(d('Bash', { command: 'rm docs/.IA/decisoes/2026-01-01-versao.md' }, mig)))
      ok('ADR: mv POR CIMA de outra ADR existente estaciona', recusaADR(d('Bash', { command: `mv ${ADR_WEB} ${ADR}` }, mig)))
      ok('ADR: cp POR CIMA de outra ADR existente estaciona', recusaADR(d('Bash', { command: `cp docs/decisoes/rascunho.md ${ADR}` }, mig)))
      ok('ADR: mover e reescrever no mesmo comando estaciona', recusaADR(d('Bash', { command: `git mv ${ADR} docs/decisoes/ && sed -i 's/A/B/' ${ADR_WEB}` }, mig)))
      ok('ADR: redirecionar para a ADR estaciona', recusaADR(d('Bash', { command: `cat docs/x.md > ${ADR}` }, mig)))
      ok('ADR: ADR sem Status ganha "Status: aceita" passa', !recusaADR(d('Edit', { file_path: ADR, old_string: '# 0001 — versão\n\n## Contexto', new_string: '# 0001 — versão\n\nStatus: aceita\n\n## Contexto' }, doc)))
      ok('ADR: tirar o cabeçalho "Última revisão" passa', !recusaADR(d('Edit', { file_path: ADR, old_string: '# 0001 — versão\n\n> Última revisão: 2026-10-14 · contra o commit abc123\n\n## Contexto', new_string: '# 0001 — versão\n\n## Contexto' }, doc)))
      ok('ADR: pôr "Status: aceita" e tirar "Última revisão" juntos passa', !recusaADR(d('Edit', { file_path: ADR, old_string: '# 0001 — versão\n> Última revisão: 2026-10-14 · contra o commit abc123\n', new_string: '# 0001 — versão\n\nStatus: aceita\n' }, doc)))
      ok('ADR: acrescentar "Última revisão" estaciona', recusaADR(d('Edit', { file_path: ADR, old_string: '# 0001 — versão\n', new_string: '# 0001 — versão\n> Última revisão: 2026-10-20\n' }, doc)))
      ok('ADR: "Status: aceita" junto com mudança no corpo estaciona', recusaADR(d('Edit', { file_path: ADR, old_string: '# 0001 — versão\n\nUsamos A.', new_string: '# 0001 — versão\n\nStatus: aceita\n\nUsamos B.' }, doc)))
      // Cabeçalho "Última revisão" em duas linhas de citação (9 ADRs do C7, 2026-10-20).
      ok('ADR: tirar o cabeçalho de revisão em duas linhas passa', !recusaADR(d('Edit', { file_path: ADR, old_string: '# 0001 — versão\n\n> Última revisão: 2026-09-26 · por: Claude (adendo das\n> correções) · contra o commit: abc\n\n## Contexto', new_string: '# 0001 — versão\n\nStatus: aceita\n\n## Contexto' }, doc)))
      ok('ADR: tirar a continuação órfã do cabeçalho, antes da seção, passa', !recusaADR(d('Edit', { file_path: ADR, old_string: 'Status: superada por x.md\n\n> correções) · contra o commit: abc\n\n## Contexto', new_string: 'Status: superada por x.md\n\n## Contexto' }, doc)))
      ok('ADR: tirar uma citação do corpo (trecho sem seção) estaciona', recusaADR(d('Edit', { file_path: ADR, old_string: 'Texto.\n\n> uma citação do corpo\n\nMais texto.', new_string: 'Texto.\n\nMais texto.' }, doc)))
      ok('ADR: tirar uma citação depois da seção estaciona', recusaADR(d('Edit', { file_path: ADR, old_string: '## Contexto\n\n> uma citação do corpo\n\nTexto.', new_string: '## Contexto\n\nTexto.' }, doc)))
      ok('ADR: acrescentar citação no preâmbulo estaciona', recusaADR(d('Edit', { file_path: ADR, old_string: '# 0001 — versão\n\n## Contexto', new_string: '# 0001 — versão\n\n> nota nova\n\n## Contexto' }, doc)))
      const LONGO = `${API}/docs/decisoes/produto.md`
      ok('ADR: documento longo em docs/decisoes (sem nome de ADR) se edita, mesmo na lista', !recusaADR(d('Edit', { file_path: LONGO, old_string: '../integracao/api-legado.md', new_string: '../integracoes/api-legado.md' }, { adrsExistentes: [ADR, LONGO], cwd: API })))
      ok('ADR: "Status: proposta" numa ADR sem Status estaciona', recusaADR(d('Edit', { file_path: ADR, old_string: '# 0001 — versão\n', new_string: '# 0001 — versão\nStatus: proposta\n' }, doc)))

      const L = montar()
      try {
        await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Documentar', objetivo: 'a .IA só muda na fase de documentação', branch: 'feat/doc' })
        await L.chamar('definir_fases', { fases: [fase('código na api', 'api'), { ...fase('registrar a armadilha', 'web'), documentacao: true }], ...PRONTO })
        const plano = readFileSync(join(L.lab, 'atividades', readdirSync(join(L.lab, 'atividades')).filter(semOculto)[0], 'PLAN.md'), 'utf8')
        ok('PLAN.md: a fase de documentação aparece marcada', /registrar a armadilha\*\* · repositório `web` · documentação/.test(plano), plano.slice(0, 600))
        await L.chamar('aprovar_plano', APROVAR)
        const adrWeb = join(L.proj, 'web', 'docs', '.IA', 'decisoes', '2026-01-01-algo.md')
        mkdirSync(join(L.proj, 'web', 'docs', '.IA', 'decisoes'), { recursive: true })
        writeFileSync(adrWeb, '# 0001 — algo\n\nDecisão: x\n', 'utf8')
        // Documento longo de decisão (o produto.md do Ctrle7Api) não é ADR: se edita.
        const docLongo = join(L.proj, 'web', 'docs', 'decisoes', 'produto.md')
        mkdirSync(join(L.proj, 'web', 'docs', 'decisoes'), { recursive: true })
        writeFileSync(docLongo, '# Produto\n', 'utf8')
        for (const [n, repo] of [[1, 'api'], [2, 'web']]) {
          await L.chamar('executar_fase', { numero: n, modelo: 'claude-haiku-5' })
          await L.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git status --short'], repositorio: repo })
          await L.chamar('marcar_fase', { numero: n, resultado: 'ok', evidencia: `teste seco no ${repo}, nada a mudar`, achados: 'nada' })
        }
        // Só os executores das fases: o revisor de fundo (só leitura) também passa por aqui.
        const [e1, e2] = L.execucoes().filter((e) => e.json?.pedidoBase64 && !e.json.somenteLeitura)
        ok('fase de documentação: o executor recebe as ADRs que já existem', (e2?.json?.adrsExistentes ?? []).includes(adrWeb), JSON.stringify(e2?.json?.adrsExistentes))
        ok('fase de documentação: documento sem nome de ADR em decisoes/ fica fora da lista', !(e2?.json?.adrsExistentes ?? []).includes(docLongo), JSON.stringify(e2?.json?.adrsExistentes))
        ok('fase comum: o executor não recebe a lista de ADRs (a .IA toda já está travada)', e1?.json && e1.json.adrsExistentes === undefined)
        // 26/10: a ponte decide que ADR "já existe" pela base de CADA repositório (origin/<base>), então o mapa pasta -> base vai junto.
        const bases = e2?.json?.basesDasAdrs ?? {}
        ok('fase de documentação: o executor recebe a base de cada repositório (pasta -> base) para separar a ADR da base da da branch', bases[join(L.proj, 'api')] === 'homolog' && bases[join(L.proj, 'web')] === 'homolog', JSON.stringify(bases))
        ok('fase comum: o executor não recebe o mapa de bases das ADRs', e1?.json && e1.json.basesDasAdrs === undefined)
        const p1 = e1?.json?.protegerIA ?? []
        ok('fase comum: o executor recebe a .IA protegida, do projeto e de cada repositório', p1.includes(join(L.proj, 'docs', '.IA')) && p1.includes(join(L.proj, 'api', 'docs', '.IA')) && p1.includes(join(L.proj, 'web', 'CLAUDE.md')), JSON.stringify(p1))
        ok('fase de documentação: o executor chega sem a trava da .IA', e2?.json && e2.json.protegerIA === undefined, JSON.stringify(e2?.json && Object.keys(e2.json)))
        await L.chamar('concluir_atividade', { resultado: 'teste seco das duas fases', consolidacao: 'nada a commitar: teste seco', nao_confirmado: 'nada', documentacao: 'nada — teste seco, nenhum conhecimento novo', roteiro_teste: '1. Abra a tela X.\n2. Veja Y.', fraseParaOJean: 'Terminei o teste seco da etapa de documentar.' })
        const pasta = readdirSync(join(L.lab, 'backlog'))[0]
        const historico = readFileSync(join(L.lab, 'backlog', pasta, 'historico.md'), 'utf8')
        ok('concluir: o roteiro de teste do Jean fica no histórico', historico.includes('**Roteiro de teste para o Jean:**') && historico.includes('1. Abra a tela X.'), historico.slice(-500))
        ok('concluir: a decisão de documentar fica no histórico', historico.includes('**Documentar:** nada — teste seco, nenhum conhecimento novo'), historico.slice(-500))
      } finally {
        L.limpar()
      }
    }

    console.log('(13) evidência longa vai para arquivo; o PLAN.md não repete as instruções a cada fase acrescentada')
    {
      const L = montar()
      try {
        await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Evidência', objetivo: 'evidência longa e plano curto', branch: 'feat/evid' })
        const INSTR = 'teste seco: INSTRUCAO-UNICA-DA-FASE-1 que não pode se repetir no plano'
        await L.chamar('definir_fases', { fases: [{ ...fase('na api', 'api'), instrucao: INSTR }], ...PRONTO })
        await L.chamar('aprovar_plano', APROVAR)
        await L.chamar('executar_fase', { numero: 1, modelo: 'claude-haiku-5' })
        await L.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git status --short'], repositorio: 'api' })
        const longa = 'saída longa do teste: ' + 'linha de saída com detalhe; '.repeat(20) + 'FIM-DA-EVIDENCIA'
        const r = await L.chamar('marcar_fase', { numero: 1, resultado: 'ok', evidencia: longa, achados: 'nada' })
        const pasta = join(L.lab, 'atividades', readdirSync(join(L.lab, 'atividades')).filter(semOculto)[0])
        const f1 = L.atividade().fases[0]
        ok('evidência longa: a fase passa, sem recusa', f1.estado === 'ok', r.slice(0, 300))
        ok('evidência longa: o veredito fica curto e cita o arquivo', f1.evidencia.length <= 200 && f1.evidencia.endsWith('— ver evidencia-fase1.txt'), f1.evidencia)
        ok('evidência longa: o texto inteiro está no arquivo', readFileSync(join(pasta, 'evidencia-fase1.txt'), 'utf8').includes('FIM-DA-EVIDENCIA'))
        // O plano aprovado tinha 1 fase: a 3ª acrescentada passaria do limite e pararia para perguntar ao Jean (testar-travas.mjs
        // cobre isso). Aqui o que se mede é o PLAN.md, então o limite já vem liberado.
        const arqEvid = join(pasta, 'atividade.json')
        writeFileSync(arqEvid, JSON.stringify({ ...JSON.parse(readFileSync(arqEvid, 'utf8')), checkpointFases: { limite: 3 } }, null, 2))
        for (const n of [2, 3]) {
          await L.chamar('acrescentar_fase', { fases: [{ ...fase(`extra ${n}`, 'web'), instrucao: `teste seco: extra ${n}` }], motivo: 'teste seco: o mesmo objetivo, acrescentado para medir o PLAN.md', })
        }
        const plano = readFileSync(join(pasta, 'PLAN.md'), 'utf8')
        ok('PLAN.md: a instrução da fase 1 aparece uma vez só', plano.split('INSTRUCAO-UNICA-DA-FASE-1').length === 2, String(plano.split('INSTRUCAO-UNICA-DA-FASE-1').length - 1))
        ok('PLAN.md: cada acréscimo traz o plano em uma linha por fase', /\*\*O plano agora\*\*[\s\S]*1\. \[x\] na api · `api`/.test(plano) && plano.includes('3. [ ] extra 3 · `web`'), plano.slice(-400))
      } finally {
        L.limpar()
      }
    }

    console.log('(14) custo ao vivo: a estimativa entra no atividade.json enquanto a fase roda')
    {
      const L = montar()
      try {
        // Um executor que manda uso no meio da fase e só depois fecha o turno.
        writeFileSync(
          join(L.lab, 'base', 'ponte-trabalho.mjs'),
          "process.stdin.on('data', () => {}).on('end', () => {\n  console.log(JSON.stringify({ event: 'uso', uso: { input_tokens: 2000000, output_tokens: 100000, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } }))\n  setTimeout(() => console.log(JSON.stringify({ event: 'turno-fim', sessionId: 's', custoUsd: 1.5, resultado: 'feito' })), 400)\n})\n",
          'utf8'
        )
        await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Custo', objetivo: 'o custo aparece enquanto a fase roda', branch: 'feat/custo' })
        await L.chamar('definir_fases', { fases: [fase('na api', 'api')], ...PRONTO })
        await L.chamar('aprovar_plano', APROVAR)
        await L.chamar('executar_fase', { numero: 1, modelo: 'claude-haiku-5' })
        const a = L.atividade()
        ok('custo ao vivo: a estimativa da fase em curso foi gravada', typeof a.custoAoVivoUsd === 'number' && a.custoAoVivoUsd > 0 && !!a.custoAoVivoEm, JSON.stringify({ vivo: a.custoAoVivoUsd, fases: a.custoFasesUsd }))
        ok('custo ao vivo: o custo real da fase entra ao fim dela', a.custoFasesUsd === 1.5, String(a.custoFasesUsd))
      } finally {
        L.limpar()
      }
    }

    console.log('(15) o observar_projeto é um observador Sonnet; sem atividade aberta, a 4ª chamada recusa')
    {
      const L = montar()
      try {
        const ler = () => L.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git status --short'], repositorio: 'api' })
        const antes = []
        for (let i = 0; i < 3; i++) antes.push(await ler())
        ok('sem atividade: as 3 primeiras chamadas rodam', antes.every((r) => !r.startsWith('Recusado')), antes.find((r) => r.startsWith('Recusado'))?.slice(0, 200))
        const recusa = await ler()
        ok('sem atividade: a 4ª recusa e manda abrir a atividade', recusa.startsWith('Recusado') && recusa.includes('iniciar_atividade'), recusa.slice(0, 300))
        ok('sem atividade: o cru vai para a pasta das sessões', existsSync(join(L.lab, 'base', 'sessoes', 'observacoes-rein', '001.md')))

        await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Discovery', objetivo: 'ler com a atividade aberta', branch: 'feat/discovery' })
        const dentro = []
        for (let i = 0; i < 6; i++) dentro.push(await ler())
        ok('com a atividade aberta: chamada livre, sem limite', dentro.every((r) => !r.startsWith('Recusado')), dentro.find((r) => r.startsWith('Recusado'))?.slice(0, 200))

        // O observador de verdade (o executor falso do laboratório faz as vezes da sessão).
        const antesDaLista = L.execucoes().length
        const r = await L.chamar('observar_projeto', { objetivo: 'onde está o README e o que ele diz', comandos: ['git status --short', 'cat README.md', 'git log --oneline -3'], repositorio: 'web' })
        const sessao = L.execucoes().slice(antesDaLista)
        const s = sessao[0]
        const sistema = Buffer.from(s?.json?.systemPromptBase64 ?? '', 'base64').toString('utf8')
        ok('observador: uma sessão só leitura, no repositório pedido, com o contrato do observador', sessao.length === 1 && s.json.somenteLeitura === true && s.cwd === join(L.proj, 'web') && sistema.includes('Você é o observador da Arquiteta'), JSON.stringify({ n: sessao.length, cwd: s?.cwd, so: s?.json?.somenteLeitura }))
        ok('observador: teto de ferramentas = a lista + 10 de pista', s?.json?.limiteDeFerramentas === 13, String(s?.json?.limiteDeFerramentas))
        ok('observador: declara o papel, para a recusa falar de observação', s?.json?.papel === 'observador', String(s?.json?.papel))
        ok('observador: o pedido traz o objetivo e a lista, na ordem', s?.pedido.includes('onde está o README e o que ele diz') && /1\. `git status --short`\n2\. `cat README\.md`\n3\. `git log --oneline -3`/.test(s?.pedido ?? ''), s?.pedido)
        const pastaObs = join(L.lab, 'atividades', readdirSync(join(L.lab, 'atividades')).filter(semOculto)[0], 'observacoes')
        const rastros = existsSync(pastaObs) ? readdirSync(pastaObs) : []
        ok('observador: a Arquiteta recebe o destilado e o caminho do cru', r.includes('sem achados') && r.includes('observador claude-haiku-5-5') && r.includes(join(pastaObs, rastros[rastros.length - 1] ?? '?')), r.slice(0, 400))
        ok('observador: o rastro da atividade tem uma observação por chamada', rastros.length === 7 && readFileSync(join(pastaObs, '007.md'), 'utf8').includes('**Objetivo:** onde está o README'), rastros.join(','))

        const ruim = await L.chamar('observar_projeto', { objetivo: 'x', comandos: ['git status --short', 'rm -rf src'], repositorio: 'api' })
        ok('observador: um comando que altera recusa a lista inteira, sem abrir sessão', ruim.startsWith('Recusado') && ruim.includes('rm -rf src') && ruim.includes('Nada da lista rodou') && L.execucoes().length === antesDaLista + 1, ruim.slice(0, 200))
        const onze = await L.chamar('observar_projeto', { objetivo: 'x', comandos: Array.from({ length: 11 }, () => 'git status --short'), repositorio: 'api' })
        ok('observador: mais de 10 comandos não passam', /10|too_big|máximo|maximum/i.test(onze) && L.execucoes().length === antesDaLista + 1, onze.slice(0, 200))
      } finally {
        L.limpar()
      }
    }

    console.log('(16) review final: a suíte só roda quando a atividade mexeu em código')
    {
      const L = montar()
      try {
        await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Só docs', objetivo: 'mudar só documentação', branch: 'feat/docs' })
        await L.chamar('definir_fases', { fases: [fase('readme da api', 'api'), fase('docs do web', 'web')], ...PRONTO })
        await L.chamar('aprovar_plano', APROVAR)
        writeFileSync(join(L.proj, 'api', 'README.md'), '# api, só o texto\n')
        mkdirSync(join(L.proj, 'web', 'docs'), { recursive: true })
        writeFileSync(join(L.proj, 'web', 'docs', 'guia.json'), '{}\n')
        await L.chamar('consolidar', { mensagem: 'docs: readme', repositorio: 'api', arquivos: ['README.md'] })
        const final = () => L.execucoes().filter((e) => e.pedido.includes('Este é o review FINAL')).at(-1)
        await L.chamar('revisar_mudanca', { foco: 'a atividade: só documentação', caminhos: ['api/README.md', 'web/docs/guia.json'], tipo: 'final' })
        ok('só documentação (commitada ou não): o final NÃO roda a suíte nem a conferência visual', !!final()?.pedido.includes('NÃO rode a suíte nem a conferência visual') && !!final()?.pedido.includes('`api/README.md`') && !!final()?.pedido.includes('`web/docs/guia.json`'), final()?.pedido.slice(0, 600))
      } finally {
        L.limpar()
      }
    }

    console.log('(17) fase na pasta-raiz do projeto (repositorio "projeto"), só de documentação')
    {
      const L = montar()
      try {
        await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Raiz', objetivo: 'editar a .IA da raiz do projeto', branch: 'feat/raiz' })
        const semDoc = await L.chamar('definir_fases', { fases: [fase('adr na raiz', 'projeto')], ...PRONTO })
        // 2026-10-23: a raiz também serve a prova e a consulta que não mudam repositório, sem branch.
        ok('raiz: fase sem documentacao (prova ou consulta) é aceita', semDoc.includes('plano com 1 fase'), semDoc.slice(0, 200))
        const semRepo = await L.chamar('definir_fases', { fases: [fase('sem repo', undefined)], ...PRONTO })
        ok('raiz: a recusa de fase sem repositório ensina o "projeto"', semRepo.includes('"projeto" para a pasta-raiz'), semRepo.slice(0, 260))
        await L.chamar('definir_fases', { fases: [{ ...fase('adr na raiz', 'projeto'), documentacao: true }, fase('readme da api', 'api')], ...PRONTO })
        const plano = readFileSync(join(L.lab, 'atividades', readdirSync(join(L.lab, 'atividades')).filter(semOculto)[0], 'PLAN.md'), 'utf8')
        ok('raiz: o PLAN.md diz "pasta-raiz do projeto"', /adr na raiz\*\* · pasta-raiz do projeto · documentação/.test(plano), plano.slice(0, 500))
        await L.chamar('aprovar_plano', APROVAR)
        ok('raiz: a branch nasce só no repositório de verdade', !!L.atividade().branches?.api && !L.atividade().branches?.projeto, JSON.stringify(L.atividade().branches))
        const antes = L.execucoes().length
        const r = await L.chamar('executar_fase', { numero: 1, modelo: 'claude-haiku-5' })
        const e = L.execucoes().slice(antes).find((x) => x.json?.pedidoBase64 && !x.json.somenteLeitura)
        ok('raiz: o executor roda na pasta-raiz, com a .IA liberada', e?.cwd === L.proj && e?.json?.protegerIA === undefined, `${e?.cwd} ${r.slice(0, 200)}`)
      } finally {
        L.limpar()
      }
    }

    console.log('(11) hook post-checkout que sai com erro (o CaptainHook do Ctrle7Api, 2026-10-18)')
    {
      const hook = (pasta, corpo) => {
        const arq = join(pasta, '.git', 'hooks', 'post-checkout')
        writeFileSync(arq, `#!/bin/sh\n${corpo}\n`, 'utf8')
        chmodSync(arq, 0o755)
      }
      // (a) a troca acontece e o hook falha depois: a branch nasceu, segue com aviso
      {
        const L = montar()
        try {
          hook(join(L.proj, 'api'), 'echo "Composer detected issues in your platform" >&2\nexit 1')
          await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Hook', objetivo: 'hook que falha depois da troca', branch: 'feat/hook' })
          await L.chamar('definir_fases', { fases: [fase('na api', 'api'), fase('no web', 'web')], ...PRONTO })
          const r = await L.chamar('aprovar_plano', APROVAR)
          ok('hook que falha depois da troca: a branch nasce nos dois', L.branch('api') === 'feat/hook' && L.branch('web') === 'feat/hook', r.slice(0, 400))
          ok('hook que falha depois da troca: a atividade segue para executar', L.atividade().estado === 'executando')
          ok('hook que falha depois da troca: o aviso do hook chega à Arquiteta', r.includes('api: a troca de branch aconteceu, mas um hook do repositório saiu com erro') && r.includes('Composer detected issues'), r.slice(-500))
        } finally {
          L.limpar()
        }
      }
      // (b) o hook desfaz a troca e falha: é falha de verdade, e os dois voltam
      {
        const L = montar()
        try {
          // A guarda MIKOSHI_HOOK_DENTRO impede o hook de se chamar de novo: o `git checkout` de dentro dispara o
          // próprio post-checkout, e sem ela a cadeia não termina (em 25/10 abriu mais de 1.400 processos).
          hook(join(L.proj, 'web'), '[ -n "$MIKOSHI_HOOK_DENTRO" ] && exit 0\nMIKOSHI_HOOK_DENTRO=1 git checkout -q homolog\nexit 1')
          await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Hook ruim', objetivo: 'hook que desfaz a troca', branch: 'feat/hook-ruim' })
          await L.chamar('definir_fases', { fases: [fase('na api', 'api'), fase('no web', 'web')], ...PRONTO })
          const r = await L.chamar('aprovar_plano', APROVAR)
          ok('hook que desfaz a troca: o ok é recusado com o erro do web', r.includes('web: não consegui criar a branch feat/hook-ruim'), r.slice(0, 400))
          ok('hook que desfaz a troca: os dois voltam para a homolog, sem a branch', L.branch('api') === 'homolog' && L.branch('web') === 'homolog' && !L.temBranch('api', 'feat/hook-ruim') && !L.temBranch('web', 'feat/hook-ruim'))
          ok('hook que desfaz a troca: a atividade segue esperando o ok', L.atividade().estado === 'aguardando-ok')
        } finally {
          L.limpar()
        }
      }
    }

    console.log('(10) merge na base com o ok do Jean (docs/PLANO-MERGE-MULTI-REPO.md)')
    {
      const AUTONOMO = { integracoes: { politica: { deploy: 'autonomo', integracoes: { vercel: { nivel: 'nenhum' } } }, ferramentasVercel: [], publicarBranch: true, caminhoContaEnv: join(tmpdir(), 'mikoshi-inexistente.env') } }
      const CONCLUIR = { resultado: 'os dois READMEs mudaram e foram consolidados', consolidacao: 'feat/merge na api e no web', nao_confirmado: 'nada', fraseParaOJean: 'Terminei a atividade de teste nos dois repositórios.' }
      const naBase = (lab, nome) => execFileSync('git', ['--git-dir', join(lab, 'remotos', `${nome}.git`), 'rev-parse', 'refs/heads/homolog'], { stdio: 'pipe' }).toString().trim()
      const preparar = async (L) => {
        await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Merge', objetivo: 'merge na base com o ok do Jean', branch: 'feat/merge' })
        await L.chamar('definir_fases', { fases: [fase('na api', 'api'), fase('no web', 'web')], ...PRONTO })
        await L.chamar('aprovar_plano', APROVAR)
        writeFileSync(join(L.proj, 'api', 'README.md'), '# api mudou\n')
        writeFileSync(join(L.proj, 'web', 'README.md'), '# web mudou\n')
        await L.chamar('consolidar', { mensagem: 'docs: os dois READMEs', arquivos: ['api/README.md', 'web/README.md'] })
      }
      const fasesOk = async (L) => {
        for (const [n, repo] of [[1, 'api'], [2, 'web']]) {
          await L.chamar('executar_fase', { numero: n, modelo: 'claude-haiku-5' })
          await L.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git log --oneline -1'], repositorio: repo })
          const m = await L.chamar('marcar_fase', { numero: n, resultado: 'ok', evidencia: `o README do ${repo} mudou, visto no git log do ${repo}`, achados: 'nada' })
          if (!/conclu|passou/i.test(m)) console.log('      (marcar_fase disse: ' + m.slice(0, 200) + ')')
        }
      }

      // (0) fase pendente: recusa antes de publicar e de mergear
      {
        const L = montar({}, AUTONOMO)
        try {
          await preparar(L)
          const antes = naBase(L.lab, 'api')
          const r = await L.chamar('concluir_atividade', CONCLUIR)
          ok('fase pendente: o concluir recusa antes do merge', r.includes('ainda não passou'), r.slice(0, 300))
          ok('fase pendente: nem pergunta ao Jean, nem mexe na base', !L.perguntas.some((p) => p.tipo === 'gate-merge') && naBase(L.lab, 'api') === antes)
        } finally {
          L.limpar()
        }
      }

      // (a) devolvido, depois aprovado
      {
        const L = montar({}, AUTONOMO)
        try {
          await preparar(L)
          await fasesOk(L)
          const antes = { api: naBase(L.lab, 'api'), web: naBase(L.lab, 'web'), ref: naBase(L.lab, 'ref') }
          L.R.responder = (p) => (p.tipo === 'gate-merge' ? { texto: 'espere, quero ver antes', aprovado: false } : { texto: 'pode ir', aprovado: true })
          const devolvido = await L.chamar('concluir_atividade', CONCLUIR)
          const gate = L.perguntas.find((p) => p.tipo === 'gate-merge')
          ok('gate-merge: o Jean é perguntado', !!gate, devolvido.slice(0, 300))
          ok('gate-merge: lista api e web, nesta ordem, e não o só leitura', JSON.stringify(gate?.repositorios?.map((r) => r.nome)) === '["api","web"]', JSON.stringify(gate?.repositorios))
          ok('gate-merge: cada um com branch → base e o commit que entra', gate?.repositorios?.every((r) => r.branch === 'feat/merge' && r.base === 'homolog' && r.commits.length === 1 && r.commits[0].assunto === 'docs: os dois READMEs'))
          ok('gate-merge: o texto mostra a lista para quem lê', !!gate?.texto.includes('**api**: `feat/merge` → `homolog`') && !!gate?.texto.includes('**web**'))
          ok('devolvido: a Arquiteta recebe o comentário e a atividade segue aberta', devolvido.includes('NÃO autorizou o merge') && devolvido.includes('espere, quero ver antes') && L.atividade().estado === 'executando', devolvido.slice(0, 300))
          ok('devolvido: nenhuma base mudou', naBase(L.lab, 'api') === antes.api && naBase(L.lab, 'web') === antes.web)

          L.R.responder = () => ({ texto: 'pode mergear', aprovado: true })
          // Lidos ANTES do concluir: depois do merge a branch da atividade sai do clone (19/11).
          const shaApi = L.g(['rev-parse', 'feat/merge'], join(L.proj, 'api'))
          const shaWeb = L.g(['rev-parse', 'feat/merge'], join(L.proj, 'web'))
          const feito = await L.chamar('concluir_atividade', CONCLUIR)
          // 19/11 (task 22517 da REIN): o clone da VPS não guarda a branch que o merge levou à base, nem a referência origin/ dela.
          const refsDaBranch = (r) => L.g(['for-each-ref', '--format=%(refname)', 'refs/heads/feat/merge', 'refs/remotes/origin/feat/merge'], join(L.proj, r))
          ok('(19/11) aprovado: a branch feat/merge saiu dos clones da api e do web, e a resposta diz', refsDaBranch('api') === '' && refsDaBranch('web') === '' && feito.includes('api: branch `feat/merge` apagada do clone') && feito.includes('web: branch `feat/merge` apagada do clone'), `${refsDaBranch('api')} | ${refsDaBranch('web')} | ${feito.slice(-600)}`)
          ok('aprovado: a homolog da api no remoto é a ponta da branch', naBase(L.lab, 'api') === shaApi, feito.slice(0, 400))
          ok('aprovado: a homolog do web também', naBase(L.lab, 'web') === shaWeb)
          ok('aprovado: o só leitura não mudou', naBase(L.lab, 'ref') === antes.ref)
          // 2026-10-23: depois de concluir, o clone volta para a base atualizada.
          ok('aprovado: o clone voltou para a homolog', L.branch('api') === 'homolog' && L.branch('web') === 'homolog', `${L.branch('api')} / ${L.branch('web')}`)
          ok('aprovado: a atividade foi concluída', existsSync(join(L.lab, 'backlog')), feito.slice(0, 900))
          const pasta = readdirSync(join(L.lab, 'backlog'))[0]
          const arquivada = JSON.parse(readFileSync(join(L.lab, 'backlog', pasta, 'atividade.json'), 'utf8'))
          ok('aprovado: o atividade.json guarda o merge de cada um', arquivada.merges?.api?.sha === shaApi && arquivada.merges?.web?.sha === shaWeb && arquivada.merges?.api?.base === 'homolog', JSON.stringify(arquivada.merges))
          const historico = readFileSync(join(L.lab, 'backlog', pasta, 'historico.md'), 'utf8')
          ok('aprovado: o histórico registra o bloco do merge', historico.includes('**Merge** (ok do Jean') && historico.includes(`- api: \`homolog\` ← \`${shaApi.slice(0, 7)}\``), historico.slice(-600))
        } finally {
          L.limpar()
        }
      }

      // (a1) rodada de teste com gate: o cartão sai, a guarda dura recusa (nunca mergeia) — e o `para-documentar.md` já foi gravado, com as
      // notas do `para_documentar`. Antes (rodada 10 da REIN, 16/11) a recusa vinha antes da gravação e o agente de documentação do merge de
      // ensaio rodava sem a lista de arquivos e sem as notas da Arquiteta.
      console.log('(10a1) rodada de teste com gate: o para-documentar.md é gravado antes da recusa')
      {
        const marca = { referencia: 'ref-lab', rodada: 3, desde: 'inicio', ate: 'merge', ritmoDoDubleMs: 10, regua: join(tmpdir(), 'regua-lab-multi', 'ref-lab', 'rodada-3') }
        const L = montar({}, { ...AUTONOMO, teste: marca })
        try {
          await preparar(L)
          await fasesOk(L)
          L.R.responder = () => ({ texto: 'pode ir', aprovado: true })
          const antesDosRepos = { api: naBase(L.lab, 'api'), web: naBase(L.lab, 'web') }
          const r = await L.chamar('concluir_atividade', { ...CONCLUIR, para_documentar: 'Para a .IA da api: a regra da observação do cliente (nota da rodada 10).', documentacao: 'Regra de negócio da api: a observação do cliente vale por pedido (nota da verdade de 15/12).' })
          const a = L.atividade()
          const arquivo = join(L.lab, 'atividades', readdirSync(join(L.lab, 'atividades')).filter(semOculto)[0], 'observacoes', 'para-documentar.md')
          const texto = existsSync(arquivo) ? readFileSync(arquivo, 'utf8') : ''
          ok('rodada de teste: o cartão do merge saiu e a guarda dura recusou (texto fixo), sem mergear', L.perguntas.some((p) => p.tipo === 'gate-merge') && r.includes('rodada de teste: sem merge') && naBase(L.lab, 'api') === antesDosRepos.api && naBase(L.lab, 'web') === antesDosRepos.web && !!a.teste, r.slice(0, 300))
          ok('rodada de teste: observacoes/para-documentar.md existe depois do concluir_atividade, com as notas do argumento e os repositórios', texto.includes('a regra da observação do cliente (nota da rodada 10)') && texto.includes('"nome": "api"') && texto.includes('"nome": "web"'), texto.slice(0, 600))
          // 15/12 (Reforma, 22619): o campo `documentacao` também vai no arquivo, em seção própria, DEPOIS das notas e antes do bloco json.
          const iNotas = texto.indexOf('## Notas da Arquiteta')
          const iVerdade = texto.indexOf('## Nota da Arquiteta para a base da verdade')
          ok('15/12: o campo documentacao vai no para-documentar.md, em seção própria entre as notas e o bloco json', iNotas !== -1 && iVerdade > iNotas && texto.indexOf('```json') > iVerdade && texto.includes('a observação do cliente vale por pedido (nota da verdade de 15/12)'), texto.slice(0, 900))
        } finally {
          L.limpar()
        }
      }

      // (a2) duas bases (padrao-ia, 2026-10-19): o cartão destaca a base da verdade,
      // e o envelope de uma fase comum protege docs/ inteiro só no repositório que tem o hook.
      console.log('(10a2) duas bases: base da verdade no cartão do merge e docs/ protegido onde há o hook')
      {
        const L = montar({}, AUTONOMO)
        try {
          mkdirSync(join(L.proj, 'api', '.claude', 'hooks'), { recursive: true })
          writeFileSync(join(L.proj, 'api', '.claude', 'hooks', 'docs-protegidos.sh'), '#!/bin/sh\nexit 0\n')
          L.g(['add', '.claude'], join(L.proj, 'api'))
          L.g(['commit', '-q', '-m', 'o hook das duas bases'], join(L.proj, 'api'))
          L.g(['push', '-q', 'origin', 'homolog'], join(L.proj, 'api'))
          await preparar(L)
          mkdirSync(join(L.proj, 'api', 'docs', 'produto'), { recursive: true })
          mkdirSync(join(L.proj, 'api', 'docs', '.IA'), { recursive: true })
          writeFileSync(join(L.proj, 'api', 'docs', 'produto', 'regra.md'), 'Status: aceita\n\nQuando X, Y.\n')
          writeFileSync(join(L.proj, 'api', 'docs', '.IA', 'ARMADILHAS.md'), '## x\n')
          await L.chamar('consolidar', { mensagem: 'docs: a regra e a armadilha', repositorio: 'api', arquivos: ['docs/produto/regra.md', 'docs/.IA/ARMADILHAS.md'] })
          await fasesOk(L)
          const execs = L.execucoes().filter((e) => e.json?.pedidoBase64 && !e.json.somenteLeitura)
          const p = execs[0]?.json?.protegerIA ?? []
          ok('duas bases: no repositório com o hook, a fase comum não escreve em docs/ inteiro', p.includes(join(L.proj, 'api', 'docs')) && !p.includes(join(L.proj, 'api', 'docs', '.IA')), JSON.stringify(p))
          ok('duas bases: no repositório sem o hook, só a .IA', p.includes(join(L.proj, 'web', 'docs', '.IA')) && !p.includes(join(L.proj, 'web', 'docs')), JSON.stringify(p))
          await L.chamar('concluir_atividade', CONCLUIR)
          const gate = L.perguntas.find((q) => q.tipo === 'gate-merge')
          ok('cartão do merge: a base da verdade aparece à parte, sem a .IA', !!gate?.texto.includes('**Base da verdade:** este merge muda um documento') && gate.texto.includes('`api/docs/produto/regra.md`') && !gate.texto.includes('docs/.IA/ARMADILHAS.md`'), gate?.texto.slice(0, 900))
        } finally {
          L.limpar()
        }
      }

      // (a3) 15/11: o AGENTE DE DOCUMENTAÇÃO da base da verdade roda dentro de concluir_atividade, antes do cartão do merge
      // (src/main/agentes/documentacaoDaVerdade.ts). As funções puras e a orquestração estão em testar-documentacao-da-verdade.mjs;
      // aqui se prova o fio: atividade conduzida por agentes, cartão com a lista, commit na branch, aviso e pendência quando falha.
      console.log('(10a3) agente de documentação da base da verdade: roda antes do cartão do merge e commita na branch da atividade')
      {
        const FAKE = [
          "import { mkdirSync, appendFileSync } from 'node:fs'",
          "import { dirname, join } from 'node:path'",
          "let d = ''",
          "process.stdin.on('data', (c) => (d += c)).on('end', () => {",
          "  const m = JSON.parse(d.split('\\n')[0])",
          "  const p = Buffer.from(m.pedidoBase64 ?? '', 'base64').toString('utf8')",
          "  let resultado = 'sem achados'",
          "  if (m.papel === 'observador' && p.startsWith('# Decisão de documentação da base da verdade')) resultado = process.env.DOC_DECISAO ?? 'sem json nenhum'",
          "  else if (m.papel === 'documentacao') {",
          "    const linha = p.split('\\n').find((l) => l.startsWith('**Arquivos')) ?? ''",
          "    for (const [, a] of linha.matchAll(/`([^`]+)`/g)) { mkdirSync(dirname(join(process.cwd(), a)), { recursive: true }); appendFileSync(join(process.cwd(), a), '# Vencidas\\n\\nA tarefa vence quando a data é anterior a hoje.\\n') }",
          "    if (process.env.DOC_CODIGO) { mkdirSync(dirname(join(process.cwd(), process.env.DOC_CODIGO)), { recursive: true }); appendFileSync(join(process.cwd(), process.env.DOC_CODIGO), 'export const x = 1\\n') }",
          "    resultado = 'documentei'",
          "  }",
          "  console.log(JSON.stringify({ event: 'turno-fim', sessionId: 's', resultado, custoUsd: 0.01 }))",
          "})"
        ].join('\n')
        const bloco = (o) => `Li o diff.\n\`\`\`json\n${JSON.stringify(o)}\n\`\`\``
        // `ajustar` muda a lista de repositórios como a ponte a recebe; `antesDeConcluir(L)` arruma o cenário (ex.: o Jean devolver o merge).
        const cenario = async (decisao, ajustar = undefined, antesDeConcluir = undefined, extra = {}) => {
          const eventos = []
          const L = montar({}, { ...AUTONOMO, emitir: (e) => eventos.push(e) }, ajustar)
          process.env.DOC_DECISAO = decisao
          writeFileSync(join(L.lab, 'base', 'ponte-trabalho.mjs'), FAKE, 'utf8')
          mkdirSync(join(L.proj, 'api', 'docs'), { recursive: true })
          writeFileSync(join(L.proj, 'api', 'docs', 'README.md'), '# Índice da base da verdade\n')
          L.g(['add', 'docs/README.md'], join(L.proj, 'api'))
          L.g(['commit', '-q', '-m', 'o índice da base da verdade'], join(L.proj, 'api'))
          L.g(['push', '-q', 'origin', 'homolog'], join(L.proj, 'api'))
          await preparar(L)
          await fasesOk(L)
          // `agente` é o que a plataforma grava quando a atividade passa pelas pernas dos agentes; o passo só roda nelas.
          const arquivo = join(L.lab, 'atividades', readdirSync(join(L.lab, 'atividades')).filter(semOculto)[0], 'atividade.json')
          const ativ = JSON.parse(readFileSync(arquivo, 'utf8'))
          writeFileSync(arquivo, JSON.stringify({ ...ativ, agente: 'arquiteta', estado: 'revisao' }, null, 2))
          antesDeConcluir?.(L)
          const r = await L.chamar('concluir_atividade', { ...CONCLUIR, ...extra })
          const gate = L.perguntas.find((p) => p.tipo === 'gate-merge')
          return { L, eventos, r, gate }
        }
        try {
          {
            const { L, eventos, r, gate } = await cenario(bloco({ itens: [], nada: 'a atividade não muda contrato' }))
            try {
              const ev = eventos.find((e) => e.event === 'documentacao-da-verdade')
              ok('agente de documentação, "nada": evento com o porquê e sem escrita', ev?.nada === 'a atividade não muda contrato' && ev.escritos.length === 0 && ev.commit === null && ev.falha === null, JSON.stringify(ev))
              ok('agente de documentação, "nada": o cartão do merge sai como antes (sem aviso)', !!gate && !gate.texto.includes('Documentação da base da verdade pendente') && !gate.texto.includes('**Base da verdade:**'), gate?.texto.slice(0, 600))
              ok('agente de documentação, "nada": a resposta diz que não há o que mudar, e nenhum commit de docs na branch', r.includes('nada a mudar') && !L.g(['log', '--format=%s', 'homolog'], join(L.proj, 'api')).includes('docs: base da verdade'), r.slice(0, 500))
            } finally {
              L.limpar()
            }
          }
          {
            const { L, eventos, r, gate } = await cenario(bloco({ itens: [{ arquivo: 'docs/produto/vencidas.md', instrucao: 'Documente a regra de vencimento (README.md:1).', motivo: 'a regra nova precisa estar escrita' }], nada: '' }))
            try {
              const ev = eventos.find((e) => e.event === 'documentacao-da-verdade')
              ok('agente de documentação, com item: evento com o escrito e o commit', ev?.escritos?.join() === 'docs/produto/vencidas.md' && !!ev.commit && ev.falha === null, JSON.stringify(ev))
              const msgs = L.g(['log', '--format=%s', 'homolog'], join(L.proj, 'api'))
              ok('agente de documentação, com item: commit "docs: base da verdade — <título>" na branch da atividade, só do documento', msgs.includes('docs: base da verdade — Merge') && L.g(['show', '--name-only', '--format=', ev?.commit ?? 'HEAD'], join(L.proj, 'api')) === 'docs/produto/vencidas.md', msgs)
              ok('agente de documentação, com item: o documento aparece no bloco "Base da verdade" do cartão', !!gate?.texto.includes('**Base da verdade:** este merge muda um documento') && gate.texto.includes('`api/docs/produto/vencidas.md`'), gate?.texto.slice(0, 900))
              ok('agente de documentação, com item: o commit entrou no merge (a homolog do remoto é a ponta da branch)', naBase(L.lab, 'api') === L.g(['rev-parse', 'homolog'], join(L.proj, 'api')) && r.includes('o agente de documentação escreveu'), r.slice(0, 600))
            } finally {
              L.limpar()
            }
          }
          {
            const { L, eventos, r, gate } = await cenario('Pensei bastante e não devolvi o json.')
            try {
              const ev = eventos.find((e) => e.event === 'documentacao-da-verdade')
              ok('agente de documentação, decisão inválida: não bloqueia, evento com a falha', !!ev?.falha && /inválida/.test(ev.falha) && !!gate, JSON.stringify(ev))
              ok('agente de documentação, decisão inválida: o cartão leva o bloco destacado', !!gate?.texto.includes('**⚠ Documentação da base da verdade pendente:**'), gate?.texto.slice(0, 900))
              const backlog = readdirSync(join(L.lab, 'backlog'))[0]
              const pend = JSON.parse(readFileSync(join(L.lab, 'backlog', backlog, 'pendencias.json'), 'utf8')).pendencias
              ok('agente de documentação, decisão inválida: a atividade ganha a pendência "Documentação …" e o merge segue', pend.some((p) => /Documentação da base da verdade pendente/.test(p.titulo)) && r.includes('Não bloqueei o fechamento'), JSON.stringify(pend).slice(0, 400))
            } finally {
              L.limpar()
            }
          }
          {
            // O subagente escreve o documento E código: o documento é commitado, o código é desfeito e guardado, e o cartão avisa.
            process.env.DOC_CODIGO = 'src/extra.ts'
            const { L, eventos, gate } = await cenario(bloco({ itens: [{ arquivo: 'docs/produto/vencidas.md', instrucao: 'Documente a regra de vencimento (README.md:1).', motivo: 'a regra nova precisa estar escrita' }], nada: '' }))
            try {
              const api = join(L.proj, 'api')
              const ev = eventos.find((e) => e.event === 'documentacao-da-verdade')
              ok('agente de documentação, subagente mexeu em código: só o documento é commitado', ev?.escritos?.join() === 'docs/produto/vencidas.md' && L.g(['show', '--name-only', '--format=', ev?.commit ?? 'HEAD'], api) === 'docs/produto/vencidas.md', JSON.stringify(ev))
              ok('agente de documentação, subagente mexeu em código: o código foi desfeito e a árvore do clone está limpa', !existsSync(join(api, 'src', 'extra.ts')) && L.g(['status', '--porcelain', '--untracked-files=all'], api) === '', L.g(['status', '--porcelain', '--untracked-files=all'], api))
              // Depois do concluir a pasta da atividade pode estar em `atividades/` ou já no `backlog/` (a cena da decisão inválida lê de lá).
              const pastasPossiveis = ['atividades', 'backlog'].flatMap((d) => (existsSync(join(L.lab, d)) ? readdirSync(join(L.lab, d)).map((n) => join(L.lab, d, n, 'fases')) : []))
              const pastaAtiv = pastasPossiveis.find((p) => existsSync(p) && readdirSync(p).some((n) => n.startsWith('doc-verdade-descartado'))) ?? pastasPossiveis[0] ?? ''
              const guardados = existsSync(pastaAtiv) ? readdirSync(pastaAtiv).filter((n) => /^doc-verdade-descartado-\d+\.diff$/.test(n)) : []
              ok('agente de documentação, subagente mexeu em código: o descartado ficou guardado em fases/ e o cartão avisa', guardados.length === 1 && !!gate?.texto.includes('Desfeito pela plataforma') && gate.texto.includes('src/extra.ts'), `${guardados.join()} ${gate?.texto.slice(0, 900)}`)
            } finally {
              L.limpar()
            }
          }
          {
            // 15/11: a pendência da falha nasce só na conclusão. O Jean devolve o merge na 1ª chamada (a decisão falhou), a repetição dá certo:
            // nenhuma pendência no meio, nenhuma no fim, e o cartão da 2ª chamada não leva o aviso da 1ª.
            delete process.env.DOC_CODIGO
            const devolve = (L) => { L.R.responder = (p) => (p.tipo === 'gate-merge' ? { texto: 'espere, quero ver antes', aprovado: false } : { texto: 'pode ir', aprovado: true }) }
            const { L, eventos, gate } = await cenario('Pensei bastante e não devolvi o json.', undefined, devolve)
            try {
              const ativa = join(L.lab, 'atividades', readdirSync(join(L.lab, 'atividades')).filter(semOculto)[0], 'pendencias.json')
              const dasPendencias = (arq) => (existsSync(arq) ? JSON.parse(readFileSync(arq, 'utf8')).pendencias : []).filter((p) => /Documentação da base da verdade pendente/.test(p.titulo))
              ok('falha + merge devolvido: o cartão da 1ª chamada leva o aviso, e ainda não há pendência', !!gate?.texto.includes('**⚠ Documentação da base da verdade pendente:**') && dasPendencias(ativa).length === 0 && L.atividade().estado !== 'concluida', gate?.texto.slice(0, 500))
              process.env.DOC_DECISAO = bloco({ itens: [], nada: 'agora saiu' })
              L.R.responder = () => ({ texto: 'pode ir', aprovado: true })
              const r2 = await L.chamar('concluir_atividade', CONCLUIR)
              const gates = L.perguntas.filter((p) => p.tipo === 'gate-merge')
              ok('falha, repetição com sucesso: o cartão da 2ª chamada sai sem o aviso', gates.length === 2 && !gates[1].texto.includes('Documentação da base da verdade pendente'), gates[1]?.texto.slice(0, 500))
              const backlog = join(L.lab, 'backlog', readdirSync(join(L.lab, 'backlog'))[0], 'pendencias.json')
              ok('falha, repetição com sucesso, conclusão: nenhuma pendência de documentação', dasPendencias(backlog).length === 0 && !r2.includes('Não bloqueei o fechamento'), r2.slice(0, 400))
              ok('...e o evento da repetição não traz falha', eventos.filter((e) => e.event === 'documentacao-da-verdade').at(-1)?.falha === null)
            } finally {
              L.limpar()
            }
          }
          {
            // A falha que persiste até a conclusão: exatamente UMA pendência (a 1ª chamada devolvida e a 2ª concluída falham as duas).
            const devolve = (L) => { L.R.responder = (p) => (p.tipo === 'gate-merge' ? { texto: 'espere', aprovado: false } : { texto: 'pode ir', aprovado: true }) }
            const { L } = await cenario('Pensei bastante e não devolvi o json.', undefined, devolve)
            try {
              L.R.responder = () => ({ texto: 'pode ir', aprovado: true })
              await L.chamar('concluir_atividade', CONCLUIR)
              const backlog = join(L.lab, 'backlog', readdirSync(join(L.lab, 'backlog'))[0], 'pendencias.json')
              const pend = JSON.parse(readFileSync(backlog, 'utf8')).pendencias.filter((p) => /Documentação/.test(p.titulo))
              ok('falha que persiste até a conclusão: exatamente uma pendência, com "Documentação" no título', pend.length === 1, JSON.stringify(pend).slice(0, 400))
            } finally {
              L.limpar()
            }
          }
          {
            // Item 3 (15/11): o `baseDaVerdade` declarado na ficha chega até a escolha do repositório. A lista passa por `validarRepositorios`
            // como na ponte (ponte-arquiteta.mjs); a api tem docs/README.md (a heurística a escolheria), o web não, mas é o declarado.
            const declarar = (l) => validarRepositorios(join(l[0].pasta, '..'), l.map((r) => (r.nome === 'web' ? { ...r, baseDaVerdade: true } : r))).repositorios
            process.env.DOC_DECISAO = bloco({ itens: [{ arquivo: 'docs/produto/vencidas.md', instrucao: 'Documente a regra de vencimento (README.md:1).', motivo: 'a regra nova precisa estar escrita' }], nada: '' })
            const { L, eventos } = await cenario(process.env.DOC_DECISAO, declarar)
            try {
              const ev = eventos.find((e) => e.event === 'documentacao-da-verdade')
              const web = join(L.proj, 'web')
              ok('baseDaVerdade na declaração: o repositório sem docs/README.md é o escolhido, e o commit do documento fica nele', !!ev?.commit && L.g(['show', '--name-only', '--format=', ev.commit], web) === 'docs/produto/vencidas.md' && !L.g(['log', '--format=%s', 'homolog'], join(L.proj, 'api')).includes('docs: base da verdade'), JSON.stringify(ev))
            } finally {
              L.limpar()
            }
          }
          {
            // 16/11 (B6): o sem_producao_motivo que a regra de 09/11 recusa é recusado ANTES da documentação (na atividade da Api vieram 88 s e US$ 0,44 antes da recusa).
            delete process.env.DOC_CODIGO
            const { L, eventos, r } = await cenario(bloco({ itens: [], nada: 'x' }), undefined, undefined, { sem_producao_motivo: 'segurar até o Web ficar pronto' })
            try {
              ok('B6: motivo recusado — a resposta é a recusa da regra de 09/11', r.includes('sem_producao_motivo recusado'), r.slice(0, 300))
              ok('B6: motivo recusado — o agente de documentação NÃO foi chamado', !eventos.some((e) => e.event === 'documentacao-da-verdade'), JSON.stringify(eventos.map((e) => e.event)))
              ok('B6: motivo recusado — nem o cartão de merge, nem o de conclusão', !L.perguntas.some((p) => p.tipo === 'gate-merge' || p.tipo === 'gate-conclusao'))
              ok('B6: motivo recusado — a atividade segue em revisão (nada mudou de estado)', L.atividade().estado === 'revisao', L.atividade().estado)
            } finally {
              L.limpar()
            }
          }
          {
            // 16/11 (B4): o Jean escreveu "conclua sem merge" num comentário desta atividade: o motivo vale, a origem fica gravada e o cartão de conclusão cita o texto dele.
            const escreveu = (L) => {
              const arq = join(L.lab, 'atividades', readdirSync(join(L.lab, 'atividades')).filter(semOculto)[0], 'atividade.json')
              const ativ = JSON.parse(readFileSync(arq, 'utf8'))
              writeFileSync(arq, JSON.stringify({ ...ativ, comentariosDoJean: [{ id: 'cj-1', em: new Date().toISOString(), cartao: 'Pergunta · com opções', texto: 'Não faça o merge agora: conclua sem merge, a Api entra na homolog junto com o Web', atendido: { em: new Date().toISOString(), como: 'concluo sem merge' } }] }, null, 2))
            }
            const { L, eventos, r } = await cenario(bloco({ itens: [], nada: 'x' }), undefined, escreveu, { sem_producao_motivo: 'o Jean pediu para não mergear agora' })
            try {
              const conclusao = L.perguntas.find((p) => p.tipo === 'gate-conclusao')
              ok('B4: com o pedido escrito do Jean, o motivo vale e o cartão de conclusão abre', !!conclusao && !r.includes('sem_producao_motivo recusado'), r.slice(0, 300))
              ok('B4: o cartão de conclusão cita o id e o texto do Jean', !!conclusao?.texto.includes('cj-1') && conclusao.texto.includes('Não faça o merge agora'), conclusao?.texto.slice(0, 500))
              ok('B4: não houve cartão de merge', !L.perguntas.some((p) => p.tipo === 'gate-merge'))
              ok('B4: a origem fica gravada na atividade (concluída, no backlog)', existsSync(join(L.lab, 'backlog')) && readdirSync(join(L.lab, 'backlog')).some((n) => JSON.parse(readFileSync(join(L.lab, 'backlog', n, 'atividade.json'), 'utf8')).semMergePedidoPeloJean?.origem === 'cj-1'), '')
              // 20/11: sem merge a documentação RODA no repositório que tem a branch da atividade (o documento viaja com o código); só não cria branch onde não há.
              ok('B4: a documentação rodou (a regra só adianta a recusa, não pula a documentação do que vale)', eventos.some((e) => e.event === 'documentacao-da-verdade'))
            } finally {
              L.limpar()
            }
          }
          {
            // B4: comentário que não fala de merge não vale; a proteção de 09/11 continua.
            const outro = (L) => {
              const arq = join(L.lab, 'atividades', readdirSync(join(L.lab, 'atividades')).filter(semOculto)[0], 'atividade.json')
              const ativ = JSON.parse(readFileSync(arq, 'utf8'))
              writeFileSync(arq, JSON.stringify({ ...ativ, comentariosDoJean: [{ id: 'cj-1', em: new Date().toISOString(), cartao: 'Pergunta', texto: 'Prefiro que a tela fale em "cliente", não em "contato"', atendido: { em: new Date().toISOString(), como: 'era só observação' } }] }, null, 2))
            }
            const { L, eventos, r } = await cenario(bloco({ itens: [], nada: 'x' }), undefined, outro, { sem_producao_motivo: 'segurar' })
            try {
              ok('B4: comentário que não fala de merge: recusa como hoje, sem documentação', r.includes('sem_producao_motivo recusado') && !eventos.some((e) => e.event === 'documentacao-da-verdade'), r.slice(0, 300))
            } finally {
              L.limpar()
            }
          }
          {
            // 16/11 (B5): pendência "bloqueia" abre o cartão de merge com o aviso, e a recomendação de recusar e concluir sem merge guardando a branch.
            const bloqueia = (L) => {
              const pasta = join(L.lab, 'atividades', readdirSync(join(L.lab, 'atividades')).filter(semOculto)[0])
              writeFileSync(join(pasta, 'pendencias.json'), JSON.stringify({ pendencias: [{ id: 'p-2', titulo: 'Web e nginx precisam ir antes do merge', motivo: 'o merge na homolog publica sozinho e derruba o endereço que está no ar', achados: [], nivel: 'bloqueia', subAtividade: null }, { id: 'p-3', titulo: 'ajuste de texto', motivo: 'fica para depois', achados: [], nivel: 'nit', subAtividade: null }] }, null, 2))
            }
            const { L, gate } = await cenario(bloco({ itens: [], nada: 'x' }), undefined, bloqueia)
            try {
              ok('B5: com pendência "bloqueia", o texto do cartão de merge COMEÇA com o aviso', !!gate?.texto.startsWith('**⚠ Há uma pendência que bloqueia este merge**'), gate?.texto.slice(0, 300))
              ok('B5: o aviso traz o título e o motivo da que bloqueia, e não a de nível nit', !!gate?.texto.includes('p-2 Web e nginx precisam ir antes do merge — o merge na homolog publica sozinho') && !gate.texto.includes('ajuste de texto'), gate?.texto.slice(0, 500))
              ok('B5: o aviso vem antes da lista de commits e recomenda recusar e concluir sem merge guardando a branch', !!gate && gate.texto.indexOf('Recomendação') < gate.texto.indexOf('**Merge na base**') && gate.texto.includes('concluir sem merge, guardando a branch'), gate?.texto.slice(0, 900))
            } finally {
              L.limpar()
            }
          }
          {
            // B5: sem pendência que bloqueia, o cartão é o de sempre (começa em "**Merge na base**").
            const { L, gate } = await cenario(bloco({ itens: [], nada: 'x' }))
            try {
              ok('B5: sem pendência que bloqueia, o cartão de merge é igual ao de hoje', !!gate?.texto.startsWith('**Merge na base**') && !gate.texto.includes('pendência que bloqueia'), gate?.texto.slice(0, 200))
            } finally {
              L.limpar()
            }
          }
        } finally {
          delete process.env.DOC_DECISAO
          delete process.env.DOC_CODIGO
        }
      }

      // (b) a base andou num repositório: recusa antes de perguntar
      {
        const L = montar({}, AUTONOMO)
        try {
          await preparar(L)
          await fasesOk(L)
          // Outro alguém mergeou na homolog da api.
          const outro = join(L.lab, 'outro')
          execFileSync('git', ['clone', '-q', '-b', 'homolog', join(L.lab, 'remotos', 'api.git'), outro], { stdio: 'pipe' })
          writeFileSync(join(outro, 'outro.txt'), 'de outra atividade\n')
          L.g(['add', '.'], outro)
          L.g(['commit', '-q', '-m', 'outra atividade'], outro)
          L.g(['push', '-q', 'origin', 'homolog'], outro)
          const antesWeb = naBase(L.lab, 'web')
          const r = await L.chamar('concluir_atividade', CONCLUIR)
          ok('base andou: o concluir recusa e explica como atualizar', r.includes('a base andou') && r.includes('api (`homolog`)') && r.includes('git merge origin/<base>'), r.slice(0, 400))
          ok('base andou: o Jean não chegou a ser perguntado', !L.perguntas.some((p) => p.tipo === 'gate-merge'))
          ok('base andou: nenhuma base mudou', naBase(L.lab, 'web') === antesWeb)
          ok('base andou: a atividade segue aberta', L.atividade().estado === 'executando')
        } finally {
          L.limpar()
        }
      }

      // (10e) 19/12 (task 22577 da Reforma): a 6.6.1 do Core andou com um commit de outra equipe no meio da atividade; o commit juntava
      // sem conflito e o concluir recusou ("o merge só é feito por fast-forward"). `baseAndaSozinha` liga a junção por merge commit SEM o resto do
      // `mergeDoJean`+`escritaSoEm` (que mexe em escrita e gancho): o repositório marcado é NOSSO, então contrato e base da verdade seguem os da casa.
      console.log('(10e) baseAndaSozinha: junta com merge commit quando a base andou')
      {
        const MARCA_WEB = (l) => l.map((r) => (r.nome === 'web' ? { ...r, baseAndaSozinha: true } : r))
        const gitDe = (L, nome, ...args) => execFileSync('git', ['--git-dir', join(L.lab, 'remotos', `${nome}.git`), ...args], { stdio: 'pipe' }).toString().trim()
        const paisNaBase = (L, nome) => gitDe(L, nome, 'rev-list', '--parents', '-n', '1', 'refs/heads/homolog').split(' ').slice(1)
        /** Outro alguém empurra um arquivo na homolog do repositório, por um clone à parte (como a equipe do Core). */
        const outroEmpurra = (L, nome, arquivo, conteudo) => {
          const t = join(L.lab, `outro-${nome}`)
          execFileSync('git', ['clone', '-q', '-b', 'homolog', join(L.lab, 'remotos', `${nome}.git`), t], { stdio: 'pipe' })
          writeFileSync(join(t, arquivo), conteudo)
          L.g(['add', '.'], t)
          L.g(['commit', '-q', '-m', `de fora: ${arquivo}`], t)
          L.g(['push', '-q', 'origin', 'homolog'], t)
          return L.g(['rev-parse', 'HEAD'], t)
        }
        const prep = async (L) => {
          await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Merge', objetivo: 'merge na base com o ok do Jean', branch: 'feat/merge' })
          await L.chamar('definir_fases', { fases: [fase('na api', 'api'), fase('no web', 'web')], ...PRONTO })
          await L.chamar('aprovar_plano', APROVAR)
          writeFileSync(join(L.proj, 'api', 'README.md'), '# api mudou\n')
          writeFileSync(join(L.proj, 'web', 'README.md'), '# web mudou\n')
          // Um documento da base da verdade no web: o cartão do repositório marcado continua listando (ele não é "outra equipe").
          mkdirSync(join(L.proj, 'web', 'docs'), { recursive: true })
          writeFileSync(join(L.proj, 'web', 'docs', 'guia.md'), '# guia\n')
          await L.chamar('consolidar', { mensagem: 'docs: os dois READMEs', arquivos: ['api/README.md', 'web/README.md', 'web/docs/guia.md'] })
          await fasesOk(L)
        }
        const limpoWeb = (L) => L.g(['status', '--porcelain'], join(L.proj, 'web')) === '' && !existsSync(join(L.proj, 'web', '.git', 'MERGE_HEAD'))

        // (a) a base do web andou com arquivo disjunto: merge commit de dois pais, e o cartão diz
        {
          const L = montar({}, AUTONOMO, MARCA_WEB)
          try {
            await prep(L)
            const doutros = outroEmpurra(L, 'web', 'da-equipe.txt', 'commit de fora\n')
            const sha = L.g(['rev-parse', 'feat/merge'], join(L.proj, 'web'))
            const fim = await L.chamar('concluir_atividade', CONCLUIR)
            const gate = L.perguntas.find((p) => p.tipo === 'gate-merge')
            const pais = paisNaBase(L, 'web')
            ok('baseAndaSozinha (base andou): o cartão diz merge commit e quantos commits a base tem a mais', !!gate?.texto.includes('merge commit: a base tem 1 commit(s) que a branch não tem') && !!gate?.texto.includes('merge feito pela plataforma'), gate?.texto.slice(0, 700))
            ok('baseAndaSozinha (base andou): o web da base é um merge de dois pais, a base de fora e a branch', pais.length === 2 && pais[0] === doutros && pais[1] === sha, JSON.stringify({ pais, doutros, sha }))
            ok('baseAndaSozinha (base andou): a api, que não é marcada, entrou por avanço rápido', paisNaBase(L, 'api').length === 1)
            ok('baseAndaSozinha (base andou): o repositório marcado é nosso: o cartão LISTA a base da verdade dele', !!gate?.texto.includes('**Base da verdade:**') && !!gate?.texto.includes('`web/docs/guia.md`'), gate?.texto.slice(0, 900))
            ok('baseAndaSozinha (base andou): sem aviso falso de ambiente de teste nem o "Executar" que volta o teste05 (isso é do repositório de outra equipe)', !fim.includes('não declara ambiente de teste') && !gate?.texto.includes('peço o seu "Executar"'), fim.slice(-600))
            ok('baseAndaSozinha (base andou): o resultado diz merge commit e o clone voltou à base, limpo', fim.includes('merge commit de `feat/merge`, feito pela plataforma') && limpoWeb(L) && L.branch('web') === 'homolog', fim.slice(0, 700))
            ok('baseAndaSozinha (base andou): a atividade foi concluída', existsSync(join(L.lab, 'backlog')), fim.slice(0, 400))
          } finally {
            L.limpar()
          }
        }

        // (b) a base não andou: avanço rápido, igual a hoje (o commit da branch é a ponta, um pai só)
        {
          const L = montar({}, AUTONOMO, MARCA_WEB)
          try {
            await prep(L)
            const sha = L.g(['rev-parse', 'feat/merge'], join(L.proj, 'web'))
            const fim = await L.chamar('concluir_atividade', CONCLUIR)
            const gate = L.perguntas.find((p) => p.tipo === 'gate-merge')
            ok('baseAndaSozinha (base parada): fast-forward, sem commit de merge', naBase(L.lab, 'web') === sha && paisNaBase(L, 'web').length === 1, fim.slice(0, 500))
            ok('baseAndaSozinha (base parada): o cartão diz fast-forward e não fala em merge commit', !!gate?.texto.includes('fast-forward; sem squash') && !gate?.texto.includes('merge commit: a base tem'), gate?.texto.slice(0, 600))
          } finally {
            L.limpar()
          }
        }

        // (c) conflito: recusa com o arquivo, nada empurrado, e o texto manda abrir fase no repositório (sem mandar `git fetch`)
        {
          const L = montar({}, AUTONOMO, MARCA_WEB)
          try {
            await prep(L)
            const doutros = outroEmpurra(L, 'web', 'README.md', '# a equipe mudou o mesmo README\n')
            const antes = naBase(L.lab, 'api')
            const fim = await L.chamar('concluir_atividade', CONCLUIR)
            ok('baseAndaSozinha (conflito): recusa com o arquivo em conflito, antes do cartão', fim.includes('CONFLITO em README.md') && !L.perguntas.some((p) => p.tipo === 'gate-merge'), fim.slice(0, 600))
            ok('baseAndaSozinha (conflito): manda abrir uma fase no web e juntar a origin/<base> que já está atualizada, sem pedir fetch', fim.includes('Abra uma fase em web') && fim.includes('`git merge origin/homolog`') && fim.includes('já está atualizada') && fim.includes('não rode `git fetch`'), fim.slice(0, 900))
            ok('baseAndaSozinha (conflito): não diz que o conflito é do Jean, à mão (isso é do repositório de outra equipe)', !fim.includes('resolver o conflito é do Jean, à mão'))
            ok('baseAndaSozinha (conflito): nada empurrado, clone limpo e atividade aberta', naBase(L.lab, 'web') === doutros && naBase(L.lab, 'api') === antes && limpoWeb(L) && L.atividade().estado === 'executando')
          } finally {
            L.limpar()
          }
        }

        // (d) um marcado e o outro atrasado: a recusa é só do atrasado (o marcado, com a base andada, não entra na lista)
        {
          const L = montar({}, AUTONOMO, MARCA_WEB)
          try {
            await prep(L)
            outroEmpurra(L, 'web', 'da-equipe.txt', 'commit de fora\n')
            outroEmpurra(L, 'api', 'da-equipe.txt', 'commit de fora na api\n')
            const antesWeb = naBase(L.lab, 'web')
            const fim = await L.chamar('concluir_atividade', CONCLUIR)
            ok('um marcado e outro atrasado: recusa só a api e não o web', fim.includes('a base andou depois que a branch nasceu em: api (`homolog`)') && !fim.includes('web (`homolog`)'), fim.slice(0, 500))
            ok('um marcado e outro atrasado: o texto não manda mais fazer fetch (a plataforma já atualizou a origin/<base>)', fim.includes('não rode `git fetch`') && fim.includes('git merge origin/<base>'), fim.slice(0, 700))
            ok('um marcado e outro atrasado: o Jean não é perguntado e nenhuma base muda', !L.perguntas.some((p) => p.tipo === 'gate-merge') && naBase(L.lab, 'web') === antesWeb)
          } finally {
            L.limpar()
          }
        }

        // (e) sem o gancho da mikoshi-web: o push da plataforma é comum, então o gancho do time roda (nada de --no-verify)
        {
          const L = montar({}, AUTONOMO, MARCA_WEB)
          try {
            const log = join(L.lab, 'gancho-do-time.log').replace(/\\/g, '/')
            writeFileSync(join(L.proj, 'web', '.git', 'hooks', 'pre-push'), `#!/bin/sh\nwhile read local_ref local_sha remote_ref remote_sha; do\n  echo "$remote_ref" >> '${log}'\ndone\nexit 0\n`, { mode: 0o755 })
            await prep(L)
            outroEmpurra(L, 'web', 'da-equipe.txt', 'commit de fora\n')
            const fim = await L.chamar('concluir_atividade', CONCLUIR)
            const vistos = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : []
            ok('baseAndaSozinha sem o gancho da web: o gancho do time viu o push na base (sem --no-verify) e o merge entrou', vistos.includes('refs/heads/homolog') && paisNaBase(L, 'web').length === 2, JSON.stringify({ vistos, fim: fim.slice(0, 300) }))
          } finally {
            L.limpar()
          }
        }

        // (f) mergeDoJean sem pasta de escrita junto: o PR do Jean vence, a marca não tem efeito e a atividade abre
        {
          const L = montar({}, AUTONOMO, (l) => l.map((r) => (r.nome === 'web' ? { ...r, baseAndaSozinha: true, mergeDoJean: true } : r)))
          try {
            await prep(L)
            outroEmpurra(L, 'web', 'da-equipe.txt', 'commit de fora\n')
            const antesWeb = naBase(L.lab, 'web')
            const fim = await L.chamar('concluir_atividade', CONCLUIR)
            const gate = L.perguntas.find((p) => p.tipo === 'gate-merge')
            ok('mergeDoJean + baseAndaSozinha (sem escritaSoEm): o web fica para o PR do Jean, sem merge da plataforma', !!gate?.texto.includes('o merge é seu, por PR') && JSON.stringify(gate?.repositorios?.map((r) => r.nome)) === '["api"]', gate?.texto.slice(0, 700))
            ok('mergeDoJean + baseAndaSozinha (sem escritaSoEm): a base do web não foi tocada pela plataforma', gitDe(L, 'web', 'rev-parse', 'refs/heads/homolog') === antesWeb, fim.slice(0, 400))
          } finally {
            L.limpar()
          }
        }

        // (g) a ficha: validação (só leitura recusa, mergeDoJean sem pasta é aceito) e o texto do prompt
        {
          const pasta = join(tmpdir(), 'mikoshi-multi-ficha')
          const base = [{ nome: 'a', pasta: join(pasta, 'a') }, { nome: 'b', pasta: join(pasta, 'b') }]
          const com = (extra) => validarRepositorios(pasta, [{ ...base[0], ...extra }, base[1]])
          ok('ficha: baseAndaSozinha verdadeiro entra na lista, falso some', com({ baseAndaSozinha: true }).repositorios?.[0]?.baseAndaSozinha === true && com({ baseAndaSozinha: false }).repositorios?.[0]?.baseAndaSozinha === undefined)
          ok('ficha: baseAndaSozinha que não é booleano invalida a lista, dizendo o campo', (() => { const r = com({ baseAndaSozinha: 'sim' }); return r.ok === false && r.motivo.includes('baseAndaSozinha') })())
          ok('ficha: só leitura e baseAndaSozinha ao mesmo tempo é recusado (como escritaSoEm)', (() => { const r = com({ somenteLeitura: true, baseAndaSozinha: true }); return r.ok === false && r.motivo.includes('só leitura') })())
          ok('ficha: mergeDoJean sem escritaSoEm junto é ACEITO (a atividade abre; o PR vence)', com({ mergeDoJean: true, baseAndaSozinha: true }).ok === true)
          const lista = (extra) => [{ ...base[0], branchBase: '6.6.1', ...extra }, base[1]]
          const marcado = blocoRepositorios({ pasta, repositorios: lista({ baseAndaSozinha: true }) })
          ok('prompt: o repositório marcado diz que a base recebe commits de fora e que o merge é um merge commit com o ok do Jean', marcado.includes('recebe commits de fora') && marcado.includes('merge commit'), marcado)
          const pr = blocoRepositorios({ pasta, repositorios: lista({ baseAndaSozinha: true, mergeDoJean: true }) })
          ok('prompt: com mergeDoJean sem pasta de escrita o texto segue "o merge é do Jean, por PR", sem a linha da marca', pr.includes('o merge é do Jean, por PR') && !pr.includes('recebe commits de fora'), pr)
          const semMarca = blocoRepositorios({ pasta, repositorios: lista({}) })
          ok('prompt: sem a marca o texto é o de antes', !semMarca.includes('recebe commits de fora'))
        }
      }

      // (d) preview da atividade (docs/PLANO-PREVIEW-DA-ATIVIDADE.md): sobe antes
      // do gate, o link vai no cartão, cai quando o Jean responde; o que sobrou
      // de outra atividade do projeto cai antes; se não sobe, o merge segue.
      console.log('(10d) preview da atividade no pedido de ok do merge')
      {
        const L = montar({}, AUTONOMO)
        const vivo = (pid) => {
          try {
            process.kill(pid, 0)
            return true
          } catch {
            return false
          }
        }
        let orfao
        try {
          await preparar(L)
          await fasesOk(L)
          // O comando falso: grava o ambiente que recebeu, anuncia as rotas e fica de pé.
          const falso = join(L.lab, 'preview-falso.mjs')
          const ambiente = join(L.lab, 'preview-ambiente.json')
          writeFileSync(
            falso,
            `import { writeFileSync } from 'node:fs'\nconst e = process.env\nwriteFileSync(${JSON.stringify(ambiente)}, JSON.stringify({ base: e.PREVIEW_BASE, origem: e.PREVIEW_ORIGEM, ttl: e.PREVIEW_TTL_MIN, api: e.PREVIEW_BRANCH_API, web: e.PREVIEW_BRANCH_WEB, ref: e.PREVIEW_BRANCH_REF, cwd: process.cwd() }))\nconsole.log('[falso] subindo')\nconsole.log('MIKOSHI-PREVIEW ' + JSON.stringify({ rotas: [{ prefixo: 'api/', porta: 1 }, { prefixo: '', pasta: '/tmp/x' }], entrada: 'entrar?cliente=demo' }))\nsetInterval(() => {}, 1000)\n`,
            'utf8'
          )
          mkdirSync(join(L.proj, 'docs', '.IA', 'environment'), { recursive: true })
          writeFileSync(join(L.proj, 'docs', '.IA', 'environment', 'preview.json'), JSON.stringify({ repositorio: 'web', comando: `node "${falso}"` }))
          // Um preview que sobrou de outra atividade do mesmo projeto.
          orfao = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: process.platform !== 'win32' })
          const velha = join(L.lab, 'atividades', 'rein-atividade-velha')
          mkdirSync(velha, { recursive: true })
          writeFileSync(join(velha, 'preview.json'), JSON.stringify({ pid: orfao.pid, base: '/preview/rein-atividade-velha/', rotas: [] }))

          const slug = L.atividade().slug
          const pastaAtividade = join(L.lab, 'atividades', readdirSync(join(L.lab, 'atividades')).filter(semOculto).find((n) => n !== 'rein-atividade-velha'))
          let noGate = null
          L.R.responder = (p) => {
            if (p.tipo === 'gate-merge') {
              const reg = existsSync(join(pastaAtividade, 'preview.json')) ? JSON.parse(readFileSync(join(pastaAtividade, 'preview.json'), 'utf8')) : null
              noGate = { reg, vivo: reg ? vivo(reg.pid) : false, orfaoVivo: vivo(orfao.pid) }
              return { texto: 'testei pelo preview, pode', aprovado: true }
            }
            return { texto: 'pode ir', aprovado: true }
          }
          const r = await L.chamar('concluir_atividade', { ...CONCLUIR, roteiro_teste: '1. Abra o link.' })
          const gate = L.perguntas.find((p) => p.tipo === 'gate-merge')
          // 15/11 (rodada 2 da REIN): sem MIKOSHI_PREVIEW_ORIGEM o link do CARTÃO sai relativo (o Jean abre pela web, no domínio público);
          // com a origem definida (a bateria em paralelo a define), absoluto. As duas formas valem.
          const caminho = `/preview/${slug}/entrar?cliente=demo`
          const linkOk = (t) => [`http://127.0.0.1:47840${caminho}`, caminho, ...(process.env.MIKOSHI_PREVIEW_ORIGEM ? [`${process.env.MIKOSHI_PREVIEW_ORIGEM.replace(/\/$/, '')}${caminho}`] : [])].some((u) => t.includes(`**Preview:** [abrir o sistema desta branch](${u})`))
          ok('preview: o cartão do merge traz o link, antes do roteiro', !!gate && linkOk(gate.texto) && gate.texto.indexOf('**Preview:**') < gate.texto.indexOf('**Roteiro para você testar:**'), gate?.texto.slice(0, 900))
          ok('preview: enquanto o Jean decide, está de pé e registrado', !!noGate?.vivo && noGate.reg.base === `/preview/${slug}/` && noGate.reg.rotas.length === 2, JSON.stringify(noGate))
          const env = JSON.parse(readFileSync(ambiente, 'utf8'))
          ok('preview: o comando roda no repositório do preview.json, com base, origem e prazo', env.cwd === join(L.proj, 'web') && env.base === `/preview/${slug}/` && env.origem === 'http://127.0.0.1:47840' && env.ttl === '1440', JSON.stringify(env))
          ok('preview: cada repositório na branch da atividade, e o que ela não tocou na base', env.api === 'feat/merge' && env.web === 'feat/merge' && env.ref === 'homolog', JSON.stringify(env))
          ok('preview: o que sobrou de outra atividade caiu antes de subir', noGate && !noGate.orfaoVivo && !existsSync(join(velha, 'preview.json')))
          ok('preview: respondido o gate, caiu e o registro sumiu', !!noGate?.reg && !vivo(noGate.reg.pid) && !existsSync(join(pastaAtividade, 'preview.json')))
          ok('preview: o merge seguiu normalmente', existsSync(join(L.lab, 'backlog')), r.slice(0, 400))
        } finally {
          if (orfao && vivo(orfao.pid)) orfao.kill()
          L.limpar()
        }
      }
      {
        const L = montar({}, AUTONOMO)
        try {
          await preparar(L)
          await fasesOk(L)
          mkdirSync(join(L.proj, 'docs', '.IA', 'environment'), { recursive: true })
          writeFileSync(join(L.proj, 'docs', '.IA', 'environment', 'preview.json'), JSON.stringify({ repositorio: 'web', comando: `node -e "console.log('[falso] sem a imagem do docker'); process.exit(3)"` }))
          await L.chamar('concluir_atividade', CONCLUIR)
          const gate = L.perguntas.find((p) => p.tipo === 'gate-merge')
          ok('preview que não sobe: o cartão diz o motivo, com o fim do log', !!gate?.texto.includes('**Preview:** não subiu — o comando saiu (código 3)') && gate.texto.includes('sem a imagem do docker'), gate?.texto.slice(0, 900))
          ok('preview que não sobe: o merge não trava', existsSync(join(L.lab, 'backlog')))
        } finally {
          L.limpar()
        }
      }

      // (e) preview por fase (item 2 da reavaliação, 2026-10-25): `subir_preview` sobe o sistema SOBRE A ÁRVORE DE TRABALHO
      // (inclusive o que a fase não commitou), reinicia sobre o código atual, cai no cancelamento e na conclusão, e a fase de
      // tela lembra de subir e provar. O processo do preview é um comando falso que grava o ambiente que recebeu.
      console.log('(10f) preview por fase: sobe sobre a árvore de trabalho, reinicia, lembra no fim da fase')
      {
        const vivo = (pid) => {
          try {
            process.kill(pid, 0)
            return true
          } catch {
            return false
          }
        }
        const lerJson = (arq) => (existsSync(arq) ? JSON.parse(readFileSync(arq, 'utf8')) : null)
        const pastaDaAtividade = (L) => join(L.lab, 'atividades', readdirSync(join(L.lab, 'atividades')).filter(semOculto)[0])
        /** Liga o preview do projeto com um comando falso: grava as refs e as pastas que recebeu e fica de pé. */
        const ligarPreview = (L, comando) => {
          const falso = join(L.lab, 'preview-falso.mjs')
          const ambiente = join(L.lab, 'preview-ambiente.json')
          writeFileSync(
            falso,
            `import { writeFileSync } from 'node:fs'\nconst e = process.env\nwriteFileSync(${JSON.stringify(ambiente)}, JSON.stringify({ base: e.PREVIEW_BASE, modo: e.PREVIEW_MODO, web: e.PREVIEW_BRANCH_WEB, api: e.PREVIEW_BRANCH_API, ref: e.PREVIEW_BRANCH_REF, arvoreWeb: e.PREVIEW_ARVORE_WEB, arvoreApi: e.PREVIEW_ARVORE_API, arvoreRef: e.PREVIEW_ARVORE_REF }))\nconsole.log('[falso] subindo')\nconsole.log('MIKOSHI-PREVIEW ' + JSON.stringify({ rotas: [{ prefixo: '', pasta: '/tmp/x' }], entrada: 'entrar?cliente=demo' }))\nsetInterval(() => {}, 1000)\n`,
            'utf8'
          )
          mkdirSync(join(L.proj, 'docs', '.IA', 'environment'), { recursive: true })
          writeFileSync(join(L.proj, 'docs', '.IA', 'environment', 'preview.json'), JSON.stringify({ repositorio: 'web', comando: comando ?? `node "${falso}"` }))
          return ambiente
        }
        const rodarFase = async (L, n, repo) => {
          const exec = await L.chamar('executar_fase', { numero: n, modelo: 'claude-haiku-5' })
          await L.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git log --oneline -1'], repositorio: repo })
          return exec
        }
        const fecharFase = (L, n, repo) => L.chamar('marcar_fase', { numero: n, resultado: 'ok', evidencia: `o README do ${repo} mudou, visto no git log do ${repo}`, achados: 'nada' })

        // Sobe sobre a árvore de trabalho, reinicia, lembra, mostra a URL ao revisor e cai no cancelamento.
        {
          const L = montar({}, AUTONOMO)
          let reg1
          let reg2
          try {
            await preparar(L)
            const web = join(L.proj, 'web')
            const pasta = pastaDaAtividade(L)
            const semConfig = await L.chamar('subir_preview')
            ok('subir_preview: projeto sem preview.json diz que não há', semConfig.includes('não declarou') && !existsSync(join(pasta, 'preview.json')), semConfig)
            const exec1 = await rodarFase(L, 1, 'api')
            ok('lembrete: sem preview.json, a fase não lembra de nada', !exec1.includes('subir_preview'))
            const ambiente = ligarPreview(L)
            const fecha1 = await fecharFase(L, 1, 'api')
            ok('lembrete: fase da api sem arquivo de tela não lembra', !fecha1.includes('subir_preview') && !exec1.includes('Preview (tela)'), fecha1.slice(-300))

            // A fase do Web: um arquivo de tela NOVO e uma mudança num arquivo versionado, sem commitar.
            mkdirSync(join(web, 'src'), { recursive: true })
            writeFileSync(join(web, 'src', 'tela.vue'), '<template>tela v1</template>\n')
            writeFileSync(join(web, 'README.md'), '# web mexido sem commitar\n')
            const exec2 = await rodarFase(L, 2, 'web')
            ok('lembrete: a fase do Web diz que pode subir o preview e provar a tela', exec2.includes('**Preview (tela):**') && exec2.includes('`subir_preview`') && exec2.includes('`testar_na_tela`'), exec2.slice(-500))
            ok('lembrete: sem preview de pé, não fala em preview antigo', !exec2.includes('ANTES desta fase'))

            const antes = { head: L.g(['rev-parse', 'HEAD'], web), status: L.g(['status', '--short'], web), refs: L.g(['for-each-ref'], web), indice: L.g(['diff', '--cached', '--name-only'], web) }
            const sobe = await L.chamar('subir_preview')
            reg1 = lerJson(join(pasta, 'preview.json'))
            const env1 = lerJson(ambiente)
            const slug = L.atividade().slug
            ok('subir_preview: devolve "de pé" e a URL', sobe.includes('Preview: de pé') && sobe.includes(`URL: http://127.0.0.1:47840/preview/${slug}/entrar?cliente=demo`), sobe)
            ok('subir_preview: registrado em preview.json, com o processo de pé', !!reg1 && vivo(reg1.pid) && reg1.base === `/preview/${slug}/`)
            ok('subir_preview: o comando recebeu o modo árvore e a pasta de cada repositório da atividade', env1?.modo === 'arvore' && env1.arvoreWeb === web && env1.arvoreApi === join(L.proj, 'api') && env1.arvoreRef === undefined, JSON.stringify(env1))
            ok('subir_preview: o Web sai de um commit com o que NÃO foi commitado (arquivo novo e arquivo mudado)', L.g(['show', `${env1.web}:src/tela.vue`], web).includes('tela v1') && L.g(['show', `${env1.web}:README.md`], web).includes('web mexido sem commitar'), JSON.stringify(env1))
            ok('subir_preview: esse commit é filho do HEAD, não é o HEAD', env1.web !== antes.head && L.g(['rev-parse', `${env1.web}^`], web) === antes.head)
            ok('subir_preview: a Api, sem mudança fora do commit, sai do HEAD dela; o que a atividade não tocou, da base', env1.api === L.g(['rev-parse', 'HEAD'], join(L.proj, 'api')) && env1.ref === 'homolog', JSON.stringify(env1))
            ok('subir_preview: o repositório não mudou (HEAD, status, índice e refs iguais)', L.g(['rev-parse', 'HEAD'], web) === antes.head && L.g(['status', '--short'], web) === antes.status && L.g(['diff', '--cached', '--name-only'], web) === antes.indice && L.g(['for-each-ref'], web) === antes.refs)
            ok('subir_preview: o preview.log diz de onde saiu cada repositório', readFileSync(join(pasta, 'preview.log'), 'utf8').includes('árvore de trabalho'), readFileSync(join(pasta, 'preview.log'), 'utf8').slice(0, 400))

            // Mudou o código: subir de novo reinicia sobre o código atual.
            writeFileSync(join(web, 'src', 'tela.vue'), '<template>tela v2</template>\n')
            const reinicia = await L.chamar('subir_preview')
            reg2 = lerJson(join(pasta, 'preview.json'))
            const env2 = lerJson(ambiente)
            ok('reiniciar: o texto diz que reiniciou', reinicia.includes('Preview: de pé (reiniciado'), reinicia)
            ok('reiniciar: o processo antigo caiu e há um novo de pé', !!reg2 && reg2.pid !== reg1.pid && !vivo(reg1.pid) && vivo(reg2.pid), JSON.stringify([reg1?.pid, reg2?.pid]))
            ok('reiniciar: o preview novo sai do código de agora', L.g(['show', `${env2.web}:src/tela.vue`], web).includes('tela v2') && env2.web !== env1.web)

            // Com preview de pé: o fim da fase não repete o lembrete, e uma fase nova avisa que o preview é antigo.
            const fecha2 = await fecharFase(L, 2, 'web')
            ok('lembrete: fase fechada com preview de pé não repete o lembrete', !fecha2.includes('**Preview (tela):**'), fecha2.slice(-300))
            ok('lembrete: fase fechada com preview de pé não diz "não há preview de pé"', !fecha2.includes('não há preview de pé'), fecha2.slice(-400))

            // O revisor final recebe a URL do preview de pé.
            await L.chamar('revisar_mudanca', { foco: 'a atividade inteira: os dois READMEs e a tela', caminhos: ['api/README.md', 'web/README.md', 'web/src/tela.vue'], tipo: 'final' })
            const revFinal = L.execucoes().filter((e) => e.json?.somenteLeitura === true).at(-1)
            ok('revisar_mudanca final: o pedido traz a URL do preview de pé', !!revFinal?.pedido.includes(`**Preview da atividade de pé:** http://127.0.0.1:47840/preview/${slug}/entrar?cliente=demo`), revFinal?.pedido.slice(-900))

            // Cancelar derruba o preview.
            await L.chamar('cancelar_atividade', { motivo: 'teste seco do preview', fraseParaOJean: 'Cancelei o teste seco do preview.' })
            ok('cancelar: o preview cai junto', !vivo(reg2.pid), String(reg2.pid))
          } finally {
            for (const r of [reg1, reg2]) if (r && vivo(r.pid)) try { process.kill(r.pid) } catch { /* já saiu */ }
            L.limpar()
          }
        }

        // O fim de uma fase de tela sem preview de pé lembra de subir; fase que não toca tela, não.
        {
          const L = montar({}, AUTONOMO)
          try {
            await preparar(L)
            ligarPreview(L)
            mkdirSync(join(L.proj, 'web', 'src'), { recursive: true })
            writeFileSync(join(L.proj, 'web', 'src', 'tela.vue'), '<template>x</template>\n')
            await rodarFase(L, 1, 'api')
            const f1 = await fecharFase(L, 1, 'api')
            ok('lembrete ao fechar: fase da Api, com arquivo de tela na atividade, lembra do preview', f1.includes('**Preview (tela):**') && f1.includes('não há preview de pé'), f1.slice(-400))
            await rodarFase(L, 2, 'web')
            const f2 = await fecharFase(L, 2, 'web')
            ok('lembrete ao fechar: fase do Web sem preview de pé lembra de subir e provar a tela', f2.includes('`subir_preview`') && f2.includes('`testar_na_tela`'), f2.slice(-400))
          } finally {
            L.limpar()
          }
        }

        // Preview limpo (nada fora do commit): o commit é o próprio HEAD; a conclusão derruba o preview da Arquiteta.
        {
          const L = montar({}, AUTONOMO)
          let reg
          try {
            await preparar(L)
            await fasesOk(L)
            const ambiente = ligarPreview(L)
            const sobe = await L.chamar('subir_preview')
            reg = lerJson(join(pastaDaAtividade(L), 'preview.json'))
            const env = lerJson(ambiente)
            ok('árvore limpa: o Web sai do próprio HEAD, sem commit novo', env?.web === L.g(['rev-parse', 'HEAD'], join(L.proj, 'web')) && sobe.includes('igual ao HEAD'), JSON.stringify(env))
            const pidAntes = reg.pid
            await L.chamar('concluir_atividade', CONCLUIR)
            ok('concluir: nenhum preview da Arquiteta sobra', !vivo(pidAntes) && existsSync(join(L.lab, 'backlog')), String(pidAntes))
          } finally {
            if (reg && vivo(reg.pid)) try { process.kill(reg.pid) } catch { /* já saiu */ }
            L.limpar()
          }
        }

        // Falhas: comando que sai, e atividade que ainda não tem plano aprovado.
        {
          const L = montar({}, AUTONOMO)
          try {
            await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Falha', objetivo: 'o preview que não sobe', branch: 'feat/falha' })
            const cedo = await L.chamar('subir_preview')
            ok('subir_preview: antes do ok do plano é recusado', cedo.includes('plano aprovado'), cedo)
            await L.chamar('definir_fases', { fases: [fase('na api', 'api'), fase('no web', 'web')], ...PRONTO })
            await L.chamar('aprovar_plano', APROVAR)
            ligarPreview(L, `node -e "console.log('[falso] sem a imagem do docker'); process.exit(3)"`)
            const falhou = await L.chamar('subir_preview')
            ok('subir_preview que falha: "falhou" com o motivo curto e o log', falhou.includes('Preview: falhou: o comando saiu (código 3)') && falhou.includes('sem a imagem do docker') && falhou.includes('preview.log'), falhou)
            ok('subir_preview que falha: nada registrado nem de pé', !existsSync(join(pastaDaAtividade(L), 'preview.json')))
          } finally {
            L.limpar()
          }
        }
      }

      // (c) projeto de uma pasta só, com o remoto no Azure DevOps
      {
        const lab = mkdtempSync(join(tmpdir(), 'mikoshi-merge-azure-'))
        try {
          const g = (args, cwd) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe' }).toString().trim()
          // O remoto mora numa pasta "dev.azure.com": é o que `remotoAzure` reconhece na URL.
          const bare = join(lab, 'dev.azure.com', 'app.git')
          const proj = join(lab, 'app')
          const t = join(lab, 'tmp')
          mkdirSync(t, { recursive: true })
          g(['init', '-q', '--bare', '-b', 'homolog', bare])
          g(['init', '-q', '-b', 'homolog'], t)
          writeFileSync(join(t, 'README.md'), '# app\n')
          g(['add', '.'], t)
          g(['commit', '-q', '-m', 'um'], t)
          g(['push', '-q', bare, 'homolog'], t)
          g(['clone', '-q', bare, proj])
          g(['config', 'user.name', 'Teste'], proj)
          g(['config', 'user.email', 'teste@mikoshi.local'], proj)
          // A .IA do projeto (session.md, environment/) fica fora do git aqui.
          writeFileSync(join(proj, '.git', 'info', 'exclude'), 'docs/\n')
          mkdirSync(join(proj, 'docs', '.IA', 'environment'), { recursive: true })
          writeFileSync(join(proj, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify({ desenvolvimento: { host: 'x', pasta: proj, branchBase: 'homolog' } }))
          const base = join(lab, 'base')
          mkdirSync(base, { recursive: true })
          writeFileSync(join(base, 'ponte-trabalho.mjs'), "process.stdin.on('data', () => {}).on('end', () => console.log(JSON.stringify({ event: 'turno-fim', sessionId: 's', resultado: 'feito' })))\n", 'utf8')
          const perguntas = []
          const s = criarFerramentasArquiteta({ home: lab, base, projeto: { apelido: 'app', pasta: proj }, contratoExecutor: '', contratoRevisor: '', emitir: () => {}, perguntar: async (p) => (perguntas.push(p), { texto: 'pode', aprovado: true }), avisar: () => {}, ...AUTONOMO })
          const chamar = comSpecAprovada(lab, async (nome, args = {}) => (await s.instance._registeredTools[nome].handler(args, {})).content[0].text)
          await chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Pasta única', objetivo: 'merge no Azure com uma pasta só', branch: 'feat/unica' })
          await chamar('definir_fases', { fases: [{ nome: 'readme', instrucao: 'teste seco: readme', teste: 'nada a testar, é teste seco', depende: [] }], ...PRONTO })
          await chamar('aprovar_plano', APROVAR)
          writeFileSync(join(proj, 'README.md'), '# app mudou\n')
          await chamar('consolidar', { mensagem: 'docs: readme', arquivos: ['README.md'] })
          await chamar('executar_fase', { numero: 1, modelo: 'claude-haiku-5' })
          await chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git log --oneline -1'] })
          await chamar('marcar_fase', { numero: 1, resultado: 'ok', evidencia: 'o README mudou, visto no git log do projeto', achados: 'nada' })
          // Lido ANTES do concluir: depois do merge a branch da atividade sai do clone (19/11).
          const sha = g(['rev-parse', 'feat/unica'], proj)
          const r = await chamar('concluir_atividade', { ...CONCLUIR, consolidacao: 'feat/unica' })
          const gate = perguntas.find((p) => p.tipo === 'gate-merge')
          ok('pasta única no Azure: o Jean é perguntado sobre o merge', gate?.repositorios?.length === 1 && gate.repositorios[0].nome === 'app' && gate.repositorios[0].base === 'homolog', r.slice(0, 400))
          ok('pasta única no Azure: a homolog do remoto é a ponta da branch', execFileSync('git', ['--git-dir', bare, 'rev-parse', 'refs/heads/homolog'], { stdio: 'pipe' }).toString().trim() === sha)
        } finally {
          rmSync(lab, { recursive: true, force: true })
        }
      }

      // (c2) 02/12 (DKT): projeto de uma pasta só, com o remoto FORA do Azure (o GitHub da DKT), base `develop` e a `.IA` na raiz.
      // Marcado como de trabalho na ficha, o merge autônomo passa pelo cartão, como na REIN; pessoal continua sem cartão (merge por PR).
      {
        const umaPastaForaDoAzure = async (tipo) => {
          const lab = mkdtempSync(join(tmpdir(), 'mikoshi-merge-trabalho-'))
          try {
            const g = (args, cwd) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe' }).toString().trim()
            const bare = join(lab, 'remotos', 'portal.git')
            const proj = join(lab, 'portal')
            const t = join(lab, 'tmp')
            mkdirSync(t, { recursive: true })
            mkdirSync(join(lab, 'remotos'), { recursive: true })
            g(['init', '-q', '--bare', '-b', 'develop', bare])
            g(['init', '-q', '-b', 'develop'], t)
            writeFileSync(join(t, 'README.md'), '# portal\n')
            g(['add', '.'], t)
            g(['commit', '-q', '-m', 'um'], t)
            g(['push', '-q', bare, 'develop'], t)
            g(['clone', '-q', bare, proj])
            g(['config', 'user.name', 'Teste'], proj)
            g(['config', 'user.email', 'teste@mikoshi.local'], proj)
            writeFileSync(join(proj, '.git', 'info', 'exclude'), '/.IA/\n')
            mkdirSync(join(proj, '.IA', 'environment'), { recursive: true })
            writeFileSync(join(proj, '.IA', 'environment', 'ambientes.json'), JSON.stringify({ homologacao: { host: 'x', pasta: proj, branchBase: 'develop' } }))
            const base = join(lab, 'base')
            mkdirSync(base, { recursive: true })
            writeFileSync(join(base, 'ponte-trabalho.mjs'), "process.stdin.on('data', () => {}).on('end', () => console.log(JSON.stringify({ event: 'turno-fim', sessionId: 's', resultado: 'feito' })))\n", 'utf8')
            const perguntas = []
            const ficha = { integracoes: { ...AUTONOMO.integracoes, politica: { ...AUTONOMO.integracoes.politica, tipo }, publicarBranch: false } }
            const s = criarFerramentasArquiteta({ home: lab, base, projeto: { apelido: 'portal', pasta: proj }, contratoExecutor: '', contratoRevisor: '', emitir: () => {}, perguntar: async (p) => (perguntas.push(p), { texto: 'pode', aprovado: true }), avisar: () => {}, ...ficha })
            const chamar = comSpecAprovada(lab, async (nome, args = {}) => (await s.instance._registeredTools[nome].handler(args, {})).content[0].text)
            await chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Pasta única', objetivo: 'merge na develop com uma pasta só', branch: 'feat/unica' })
            await chamar('definir_fases', { fases: [{ nome: 'readme', instrucao: 'teste seco: readme', teste: 'nada a testar, é teste seco', depende: [] }], ...PRONTO })
            await chamar('aprovar_plano', APROVAR)
            writeFileSync(join(proj, 'README.md'), '# portal mudou\n')
            await chamar('consolidar', { mensagem: 'docs: readme', arquivos: ['README.md'] })
            await chamar('executar_fase', { numero: 1, modelo: 'claude-haiku-5' })
            await chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git log --oneline -1'] })
            await chamar('marcar_fase', { numero: 1, resultado: 'ok', evidencia: 'o README mudou, visto no git log do projeto', achados: 'nada' })
            const antes = execFileSync('git', ['--git-dir', bare, 'rev-parse', 'refs/heads/develop'], { stdio: 'pipe' }).toString().trim()
            const sha = g(['rev-parse', 'feat/unica'], proj)
            const r = await chamar('concluir_atividade', { ...CONCLUIR, consolidacao: 'feat/unica' })
            const naBase = execFileSync('git', ['--git-dir', bare, 'rev-parse', 'refs/heads/develop'], { stdio: 'pipe' }).toString().trim()
            const publicada = execFileSync('git', ['--git-dir', bare, 'for-each-ref', '--format=%(objectname)', 'refs/heads/feat/unica'], { stdio: 'pipe' }).toString().trim()
            return { gate: perguntas.find((p) => p.tipo === 'gate-merge'), r, sha, antes, naBase, publicada }
          } finally {
            rmSync(lab, { recursive: true, force: true })
          }
        }
        const trabalho = await umaPastaForaDoAzure('trabalho')
        ok('pasta única de trabalho, fora do Azure: o Jean é perguntado sobre o merge na develop', trabalho.gate?.repositorios?.length === 1 && trabalho.gate.repositorios[0].nome === 'portal' && trabalho.gate.repositorios[0].base === 'develop', trabalho.r.slice(0, 400))
        ok('pasta única de trabalho: com o ok, a develop do remoto é a ponta da branch', trabalho.naBase === trabalho.sha && trabalho.antes !== trabalho.sha, trabalho.r.slice(0, 400))
        const pessoal = await umaPastaForaDoAzure('pessoal')
        ok('pasta única pessoal, fora do Azure: continua sem cartão de merge', !pessoal.gate, pessoal.r.slice(0, 400))
        ok('pasta única pessoal: a plataforma não mexe na develop do remoto', pessoal.naBase === pessoal.antes, pessoal.r.slice(0, 400))
      }

      // (z) 2026-10-22, achados da fase 0 da REIN: a fase de ambiente (sem executor) e o ok de concluir
      // quando não há nada a mergear (antes a atividade fechava sozinha).
      {
        const L = montar({}, AUTONOMO)
        try {
          await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Prova', objetivo: 'provar em homologação, sem código', branch: 'feat/prova' })
          const comRepo = await L.chamar('definir_fases', { fases: [{ ...fase('prova', 'api'), tipo: 'ambiente' }], ...PRONTO })
          ok('fase de ambiente com repositório: recusa', comRepo.includes('não tem repositório'), comRepo.slice(0, 200))
          await L.chamar('definir_fases', {
            fases: [{ nome: 'prova no navegador', instrucao: 'mande o roteiro ao Jean e leia o log da Api', teste: 'o Jean relata a entrada e o log não tem aviso', depende: [], tipo: 'ambiente' }],
            ...PRONTO
          })
          ok('fase de ambiente: o plano aceita sem repositório, num projeto com vários', L.atividade().fases[0]?.tipo === 'ambiente', JSON.stringify(L.atividade().fases))
          await L.chamar('aprovar_plano', APROVAR)
          const antesExec = L.execucoes().length
          const ex = await L.chamar('executar_fase', { numero: 1 })
          ok('executar_fase na fase de ambiente: não abre executor e devolve a instrução', ex.includes('é de AMBIENTE') && L.execucoes().length === antesExec, ex.slice(0, 300))
          ok('executar_fase na fase de ambiente: a fase fica em curso', L.atividade().fases[0].estado === 'em-curso')
          await L.chamar('marcar_fase', { numero: 1, resultado: 'ok', evidencia: 'nada observado ainda', achados: 'nada' })
          ok('marcar_fase sem observação nenhuma: continua recusando', L.atividade().fases[0].estado === 'em-curso')
          const pj = await L.chamar('perguntar_ao_jean', { pergunta: 'O que você viu em cada passo do roteiro?', fraseParaOJean: 'Você seguiu o roteiro?' })
          const m = await L.chamar('marcar_fase', { numero: 1, resultado: 'ok', evidencia: 'o Jean relatou a entrada ok', achados: 'nada' })
          ok('a resposta do Jean conta como observação da fase de ambiente', L.atividade().fases[0].estado === 'ok', pj.slice(0, 300) + ' || ' + m.slice(0, 200))

          const fim = { ...CONCLUIR, resultado: 'a entrada foi provada pelo relato do Jean', consolidacao: 'nada a commitar: a prova não muda código' }
          L.R.responder = (p) => (p.tipo === 'gate-conclusao' ? { texto: 'confira o nível de log antes', aprovado: false } : { texto: 'pode ir', aprovado: true })
          const devolvida = await L.chamar('concluir_atividade', fim)
          const gate = L.perguntas.find((p) => p.tipo === 'gate-conclusao')
          ok('nada a mergear: o Jean é perguntado antes de fechar (gate-conclusao)', !!gate && gate.texto.includes('nada a mergear') && gate.texto.includes('a entrada foi provada'), devolvida.slice(0, 300))
          ok('nada a mergear: nenhum gate-merge', !L.perguntas.some((p) => p.tipo === 'gate-merge'))
          ok('conclusão devolvida: a atividade continua aberta, com o que ele disse', devolvida.includes('NÃO aprovou a conclusão') && devolvida.includes('nível de log') && L.atividade().estado !== 'concluida', devolvida.slice(0, 300))
          L.R.responder = () => ({ texto: 'pode ir', aprovado: true })
          const aprovada = await L.chamar('concluir_atividade', fim)
          const arquivada = existsSync(join(L.lab, 'backlog')) && readdirSync(join(L.lab, 'backlog')).length === 1
          ok('conclusão aprovada: fecha e arquiva', arquivada, aprovada.slice(0, 300))
        } finally {
          L.limpar()
        }
      }

      // (z3) 2026-10-22 (fase 1 da REIN): um repositório em que só se escreve numa pasta (o Ctrl-e, em api/v1). O consolidar
      // recusa fora da pasta. O merge dele era do Jean (publicava a branch e parava); desde 2026-10-25 é da PLATAFORMA, com o
      // ok do Jean no cartão de merge — ver (z3p) logo abaixo. Aqui fica a parte de escrita, e o mergeDoJean SEM pasta de
      // escrita (o merge por PR) segue coberto em (b2).
      {
        const L = montar({}, AUTONOMO, (l) => l.map((r) => (r.nome === 'web' ? { ...r, escritaSoEm: ['api/v1'], mergeDoJean: true } : r)))
        try {
          await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Rota de clientes', objetivo: 'a rota de clientes chama o método', branch: 'feat/clientes' })
          await L.chamar('definir_fases', { fases: [fase('no web', 'web')], ...PRONTO })
          await L.chamar('aprovar_plano', APROVAR)
          writeFileSync(join(L.proj, 'web', 'README.md'), '# fora da api/v1\n')
          const fora = await L.chamar('consolidar', { mensagem: 'docs: readme', arquivos: ['web/README.md'] })
          ok('consolidar fora da pasta de escrita: recusa', fora.includes('só se escreve em api/v1/'), fora.slice(0, 300))
          execFileSync('git', ['checkout', '--', 'README.md'], { cwd: join(L.proj, 'web'), stdio: 'pipe' })
          mkdirSync(join(L.proj, 'web', 'api', 'v1'), { recursive: true })
          writeFileSync(join(L.proj, 'web', 'api', 'v1', 'clientes.php'), '<?php // rota\n')
          const dentro = await L.chamar('consolidar', { mensagem: 'feat: rota de clientes', arquivos: ['web/api/v1/clientes.php'] })
          ok('consolidar dentro da pasta de escrita: commita', !dentro.includes('só se escreve'), dentro.slice(0, 300))
          // O merge deste repositório (gate-merge, base que anda, branch publicada) é provado no (z3p-a), com a mesma configuração.
        } finally {
          L.limpar()
        }
      }

      // (z3p) 2026-10-25, decisão do Jean: o merge na base do Ctrle é feito pela PLATAFORMA, com o ok do Jean no cartão
      // de merge, no mesmo caminho dos outros repositórios. O gancho da mikoshi-web segue barrando todo push na base — a
      // plataforma o pula SÓ nesse push (`--no-verify`), depois do ok, e só se o gancho do clone é o da mikoshi-web.
      // Cada gancho de teste tem GUARDA DE RECURSÃO (um teste antigo de gancho recursivo abriu 1.400 processos): ele
      // nunca chama git e para sozinho depois de 20 execuções.
      // (z3q) 01/11 (REIN, GET /clientes/{cod}): `publicar_codigo` — commit e push da branch da atividade NO MEIO dela, pelo techlead,
      // para a fase de ambiente buscar a branch no origin. Antes só o consolidar do fechamento commitava: o Jean deu push à mão 4 vezes.
      console.log('(z3q) publicar_codigo: commit e push do código das fases ok, no meio da atividade')
      {
        const L = montar({}, AUTONOMO, (l) => l.map((r) => (r.nome === 'web' ? { ...r, escritaSoEm: ['api/v1'], mergeDoJean: true } : r)))
        try {
          await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Rota de clientes', objetivo: 'a rota de clientes chama o método', branch: 'feat/pub' })
          await L.chamar('definir_fases', { fases: [fase('no web', 'web')], ...PRONTO })
          await L.chamar('aprovar_plano', APROVAR)
          const web = join(L.proj, 'web')
          mkdirSync(join(web, 'api', 'v1'), { recursive: true })
          writeFileSync(join(web, 'api', 'v1', 'clientes.php'), '<?php // rota pelos métodos\n')
          writeFileSync(join(web, 'README.md'), '# doc que o documentar escreveria\n')
          const arq = join(L.lab, 'atividades', readdirSync(join(L.lab, 'atividades')).filter(semOculto)[0], 'atividade.json')
          const gravar = (fn) => { const a = JSON.parse(readFileSync(arq, 'utf8')); fn(a); writeFileSync(arq, JSON.stringify(a, null, 2)) }
          gravar((a) => { a.fases[0].estado = 'em-curso' })
          const emCurso = await L.chamar('publicar_codigo', { mensagem: 'api/v1: rota de clientes', repositorio: 'web' })
          ok('publicar_codigo com fase de código em curso: recusa (o commit pegaria trabalho pela metade)', emCurso.includes('está em curso'), emCurso)
          gravar((a) => { a.fases[0].estado = 'ok'; a.fases[0].concluidaEm = new Date().toISOString(); a.fases[0].arquivosTocados = ['web/api/v1/clientes.php'] })
          const semRepo = await L.chamar('publicar_codigo', { mensagem: 'api/v1: rota de clientes' })
          ok('publicar_codigo sem "repositorio" num projeto com vários: recusa listando os repositórios', semRepo.includes('diga em "repositorio"') && semRepo.includes('web'), semRepo)
          const doc = await L.chamar('publicar_codigo', { mensagem: 'docs', repositorio: 'web', arquivos: ['README.md'] })
          ok('publicar_codigo com arquivo que não é de fase (documentação): recusa, nada commitado', doc.includes('não é arquivo de fase de código ok') && L.g(['status', '--porcelain'], web).includes('README.md') && L.g(['status', '--porcelain'], web).includes('api/'), doc)
          const feito = await L.chamar('publicar_codigo', { mensagem: 'api/v1: rota de clientes pelos métodos', repositorio: 'web' })
          const noRemoto = execFileSync('git', ['--git-dir', join(L.lab, 'remotos', 'web.git'), 'log', '--format=%s', '-1', 'refs/heads/feat/pub'], { stdio: 'pipe' }).toString().trim()
          ok('publicar_codigo: commita só o arquivo da fase, na branch da atividade, e publica a branch no origin', feito.includes('publicado') && noRemoto === 'api/v1: rota de clientes pelos métodos' && L.branch('web') === 'feat/pub', `${feito}\nremoto: ${noRemoto}`)
          ok('publicar_codigo: a documentação ficou fora do commit (é do consolidar)', L.g(['status', '--porcelain'], web).includes('README.md') && !L.g(['status', '--porcelain'], web).includes('clientes.php'))
          ok('publicar_codigo: a base do remoto não andou', execFileSync('git', ['--git-dir', join(L.lab, 'remotos', 'web.git'), 'log', '--format=%s', '-1', 'refs/heads/homolog'], { stdio: 'pipe' }).toString().trim() === 'um')
          const deNovo = await L.chamar('publicar_codigo', { mensagem: 'de novo', repositorio: 'web' })
          ok('publicar_codigo sem nada pendente das fases: diz que o código já está commitado', deNovo.includes('já está commitado'), deNovo)
        } finally {
          L.limpar()
        }
      }

      console.log('(z3p) merge pela plataforma no repositório de outra equipe (escritaSoEm + gancho da mikoshi-web)')
      {
        const AJUSTE = (l) => l.map((r) => (r.nome === 'web' ? { ...r, escritaSoEm: ['api/v1'], mergeDoJean: true } : r))
        const remotoWeb = join('remotos', 'web.git')
        const gitRemoto = (L, ...args) => execFileSync('git', ['--git-dir', join(L.lab, remotoWeb), ...args], { stdio: 'pipe' }).toString().trim()
        const baseDoWeb = (L) => gitRemoto(L, 'rev-parse', 'refs/heads/homolog')
        const logDoGancho = (L) => join(L.lab, 'gancho.log').replace(/\\/g, '/')
        // Cada linha do log é a ref de um push que o gancho viu. `naBase` = os que miravam a homolog (o que a plataforma pula).
        const refsDoGancho = (L) => (existsSync(logDoGancho(L)) ? readFileSync(logDoGancho(L), 'utf8').split('\n').filter(Boolean) : [])
        const rodouOGancho = (L) => refsDoGancho(L).length
        const naBaseNoGancho = (L) => refsDoGancho(L).filter((r) => r === 'refs/heads/homolog').length
        /** O gancho que a mikoshi-web instala (servidor/protecao.ts), com o log e a guarda de recursão do teste. */
        const GANCHO_DA_MIKOSHI_WEB = (L) =>
          `#!/bin/sh\n# mikoshi-web: escrita só em algumas pastas\nLOG='${logDoGancho(L)}'\nif [ -f "$LOG" ] && [ "$(wc -l < "$LOG")" -gt 20 ]; then exit 1; fi\nwhile read local_ref local_sha remote_ref remote_sha; do\n  echo "$remote_ref" >> "$LOG"\n  case "$remote_ref" in\n    refs/heads/master|refs/heads/main|refs/heads/homolog) echo "O merge na base deste repositório é feito pela plataforma (Mikoshi) com o ok do Jean no cartão de merge ao concluir a atividade; agente nenhum empurra para cá." >&2; exit 1 ;;\n  esac\ndone\nexit 0\n`
        const instalarGancho = (L, texto) => writeFileSync(join(L.proj, 'web', '.git', 'hooks', 'pre-push'), texto, { mode: 0o755 })
        const ctrle = async (opcoes = {}) => {
          const L = montar({}, AUTONOMO, AJUSTE)
          instalarGancho(L, opcoes.gancho ? opcoes.gancho(L) : GANCHO_DA_MIKOSHI_WEB(L))
          if (opcoes.teste05) {
            const amb = join(L.proj, 'docs', '.IA', 'environment')
            mkdirSync(amb, { recursive: true })
            writeFileSync(join(amb, 'ambientes.json'), JSON.stringify({ teste05: { host: 'rein-c5', pasta: '/var/www/html/teste05', branchBase: 'homolog', escrita: true } }))
          }
          await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Rota de clientes', objetivo: 'a rota de clientes chama o método', branch: 'feat/clientes' })
          await L.chamar('definir_fases', { fases: [fase('no web', 'web')], ...PRONTO })
          await L.chamar('aprovar_plano', APROVAR)
          mkdirSync(join(L.proj, 'web', 'api', 'v1'), { recursive: true })
          writeFileSync(join(L.proj, 'web', 'api', 'v1', 'clientes.php'), '<?php // rota da atividade\n')
          await L.chamar('consolidar', { mensagem: 'feat: rota de clientes', arquivos: ['web/api/v1/clientes.php'] })
          await L.chamar('executar_fase', { numero: 1, modelo: 'claude-haiku-5' })
          await L.chamar('observar_projeto', { objetivo: 'evidência', comandos: ['git log --oneline -1'], repositorio: 'web' })
          await L.chamar('marcar_fase', { numero: 1, resultado: 'ok', evidencia: 'a rota entrou, visto no git log do web', achados: 'nada' })
          return L
        }
        /** A "equipe do Ctrle" empurra um commit direto na base, por um clone à parte (o gancho é do clone da Mikoshi, não deste). */
        const equipeEmpurra = (L, arquivo, conteudo) => {
          const t = join(L.lab, 'equipe')
          if (!existsSync(t)) L.g(['clone', '-q', join(L.lab, remotoWeb), t], L.lab)
          else L.g(['pull', '-q', '--ff-only', 'origin', 'homolog'], t)
          mkdirSync(join(t, ...arquivo.split('/').slice(0, -1)), { recursive: true })
          writeFileSync(join(t, ...arquivo.split('/')), conteudo)
          L.g(['add', '.'], t)
          L.g(['commit', '-q', '-m', `equipe: ${arquivo}`], t)
          L.g(['push', '-q', 'origin', 'HEAD:refs/heads/homolog'], t)
          return L.g(['rev-parse', 'HEAD'], t)
        }
        const limpo = (L) => L.g(['status', '--porcelain'], join(L.proj, 'web')) === '' && !existsSync(join(L.proj, 'web', '.git', 'MERGE_HEAD'))
        const noPaiDoRemoto = (L) => gitRemoto(L, 'rev-list', '--parents', '-n', '1', 'refs/heads/homolog').split(' ').slice(1)

        // (a) a base não andou: fast-forward, sem squash; o gancho NÃO rodou (o push da plataforma o pulou) e o cartão mostra os arquivos
        {
          const L = await ctrle({ teste05: true })
          try {
            const antes = baseDoWeb(L)
            // Lido ANTES do concluir: depois do merge a branch da atividade sai do clone (19/11).
            const sha = L.g(['rev-parse', 'feat/clientes'], join(L.proj, 'web'))
            const fim = await L.chamar('concluir_atividade', { ...CONCLUIR, consolidacao: 'feat/clientes no web' })
            const gate = L.perguntas.find((p) => p.tipo === 'gate-merge')
            ok('merge pela plataforma (ff): o gate-merge lista o web com o commit', JSON.stringify(gate?.repositorios?.map((r) => r.nome)) === '["web"]' && gate?.repositorios?.[0]?.commits?.length === 1, JSON.stringify(gate?.repositorios))
            ok('merge pela plataforma (ff): o cartão diz que o merge é da plataforma e lista os arquivos', !!gate?.texto.includes('merge feito pela plataforma') && !!gate?.texto.includes('Arquivos que a branch muda (1): `api/v1/clientes.php`'), gate?.texto.slice(0, 700))
            ok('merge pela plataforma (ff): o cartão não fala em base da verdade (o Ctrle não tem as nossas duas bases)', !gate?.texto.includes('Base da verdade'))
            ok('merge pela plataforma (ff): o cartão anuncia o "Executar" que volta o teste05 para a base', !!gate?.texto.includes('peço o seu "Executar" para voltar o `teste05` para a `homolog`') && !!gate?.texto.includes('git checkout -B homolog origin/homolog'), gate?.texto.slice(0, 900))
            ok('(01/11) o cartão mostra "No ar agora" do registro (sem publicação registrada no lab: diz isso)', !!gate?.texto.includes('**No ar agora**') && !!gate?.texto.includes('`teste05`: nenhuma publicação desta atividade registrada'), gate?.texto.slice(0, 1400))
            ok('merge pela plataforma (ff): a homolog do remoto é a ponta da branch (fast-forward, sem commit de merge)', baseDoWeb(L) === sha && baseDoWeb(L) !== antes && noPaiDoRemoto(L).length === 1, fim.slice(0, 500))
            ok('merge pela plataforma (ff): o gancho viu só a publicação da branch; o push na base da plataforma o pulou', naBaseNoGancho(L) === 0 && refsDoGancho(L).includes('refs/heads/feat/clientes'), JSON.stringify(refsDoGancho(L)))
            // 01/11 (REIN): antes era só o texto "falta publicar", que ninguém cumpria (a atividade arquiva e a sessão termina).
            const cartaoDaVolta = L.perguntas.find((p) => p.rotulo === 'Permissão · plano de publicação')
            ok('(01/11) depois do merge, o próprio concluir pede o "Executar" que volta o teste05 para a homolog e confere o commit do merge', !!cartaoDaVolta?.texto.includes('git fetch origin homolog') && !!cartaoDaVolta?.texto.includes('git checkout -f -B homolog origin/homolog') && !!cartaoDaVolta?.texto.includes('git log -1 --oneline'), (cartaoDaVolta?.texto ?? fim).slice(0, 1200))
            ok('(01/11) ...e o resultado entra na resposta, sem o "falta publicar"', fim.includes('**teste05 de volta para a `homolog`:**') && !fim.includes('falta publicar'), fim.slice(-900))
            // 19/11 (task 22517 da REIN): a branch da atividade não fica no origin nem no clone do ambiente depois do merge.
            ok('(19/11) merge pela plataforma (ff): a branch da atividade saiu do origin, e a resposta diz', gitRemoto(L, 'for-each-ref', 'refs/heads/feat/clientes') === '' && fim.includes('branch `feat/clientes` apagada do origin'), fim.slice(0, 700))
            ok('(19/11) a volta do teste05 apaga a branch local da atividade e a referência origin/ dela, depois do checkout da base', !!cartaoDaVolta?.texto.includes('git update-ref -d refs/heads/feat/clientes') && !!cartaoDaVolta?.texto.includes('git update-ref -d refs/remotes/origin/feat/clientes') && cartaoDaVolta.texto.indexOf('git update-ref -d') > cartaoDaVolta.texto.indexOf('git checkout -f -B homolog'), (cartaoDaVolta?.texto ?? '').slice(0, 1200))
            ok('merge pela plataforma (ff): o clone voltou à homolog, limpo, já na ponta do merge', L.branch('web') === 'homolog' && limpo(L) && L.g(['rev-parse', 'HEAD'], join(L.proj, 'web')) === sha)
            ok('merge pela plataforma (ff): a atividade foi concluída', existsSync(join(L.lab, 'backlog')), fim.slice(0, 400))
            const arquivada = JSON.parse(readFileSync(join(L.lab, 'backlog', readdirSync(join(L.lab, 'backlog'))[0], 'atividade.json'), 'utf8'))
            ok('merge pela plataforma (ff): o atividade.json guarda o commit do merge', arquivada.merges?.web?.sha === sha && arquivada.merges?.web?.base === 'homolog', JSON.stringify(arquivada.merges))
          } finally {
            L.limpar()
          }
        }

        // (b) a base andou (a equipe empurrou outro arquivo): merge commit de verdade, com a branch como segundo pai, sem squash
        {
          const L = await ctrle()
          try {
            const doutros = equipeEmpurra(L, 'outra-equipe.txt', 'mudança da equipe do Ctrle\n')
            // Lido ANTES do concluir: depois do merge a branch da atividade sai do clone (19/11).
            const sha = L.g(['rev-parse', 'feat/clientes'], join(L.proj, 'web'))
            const fim = await L.chamar('concluir_atividade', { ...CONCLUIR, consolidacao: 'feat/clientes no web' })
            const gate = L.perguntas.find((p) => p.tipo === 'gate-merge')
            const pais = noPaiDoRemoto(L)
            ok('merge pela plataforma (base andou): o cartão diz merge commit e quantos commits a base tem a mais', !!gate?.texto.includes('merge commit: a base tem 1 commit(s) que a branch não tem'), gate?.texto.slice(0, 600))
            ok('merge pela plataforma (base andou): a homolog é um merge de dois pais — a base da equipe e a branch', pais.length === 2 && pais[0] === doutros && pais[1] === sha, JSON.stringify({ pais, doutros, sha }))
            ok('merge pela plataforma (base andou): tem o trabalho dos dois lados e o commit da atividade segue no histórico (sem squash)', gitRemoto(L, 'cat-file', '-e', 'refs/heads/homolog:outra-equipe.txt') === '' && gitRemoto(L, 'cat-file', '-e', 'refs/heads/homolog:api/v1/clientes.php') === '' && gitRemoto(L, 'log', '--format=%s', '-n', '5', 'refs/heads/homolog').includes('feat: rota de clientes'))
            ok('merge pela plataforma (base andou): a mensagem do merge diz de onde veio', gitRemoto(L, 'log', '-1', '--format=%B', 'refs/heads/homolog').includes("Merge branch 'feat/clientes' into homolog"))
            ok('merge pela plataforma (base andou): a resposta diz merge commit e o push na base pulou o gancho', fim.includes('merge commit de `feat/clientes`, feito pela plataforma') && naBaseNoGancho(L) === 0, fim.slice(0, 700))
            ok('(19/11) merge pela plataforma (base andou): a branch da atividade saiu do origin', gitRemoto(L, 'for-each-ref', 'refs/heads/feat/clientes') === '' && fim.includes('branch `feat/clientes` apagada do origin'), fim.slice(0, 700))
            ok('merge pela plataforma (base andou): o clone voltou à homolog, limpo, na ponta do merge', L.branch('web') === 'homolog' && limpo(L) && L.g(['rev-parse', 'HEAD'], join(L.proj, 'web')) === baseDoWeb(L))
            ok('merge pela plataforma (sem ambiente de teste na ficha): a resposta manda falar com o Jean, sem outro caminho', fim.includes('não declara ambiente de teste') && fim.includes('não tente outro caminho'), fim.slice(-700))
          } finally {
            L.limpar()
          }
        }

        // (c) conflito achado ANTES do cartão: recusa com os arquivos, nada empurrado, clone intocado
        {
          const L = await ctrle()
          try {
            const doutros = equipeEmpurra(L, 'api/v1/clientes.php', '<?php // a equipe fez a mesma rota, diferente\n')
            const ramoAntes = L.branch('web')
            const fim = await L.chamar('concluir_atividade', { ...CONCLUIR, consolidacao: 'feat/clientes no web' })
            ok('conflito (antes do cartão): recusa dizendo o arquivo em conflito', fim.includes('CONFLITO em api/v1/clientes.php'), fim.slice(0, 500))
            ok('conflito (antes do cartão): o Jean nem é perguntado e a base do remoto é a da equipe', !L.perguntas.some((p) => p.tipo === 'gate-merge') && baseDoWeb(L) === doutros)
            ok('conflito (antes do cartão): o clone está limpo, na mesma branch, sem merge pela metade', limpo(L) && L.branch('web') === ramoAntes && ramoAntes === 'feat/clientes')
            ok('conflito (antes do cartão): nenhum push na base foi tentado e a atividade segue aberta', naBaseNoGancho(L) === 0 && L.atividade().estado === 'executando' && !existsSync(join(L.lab, 'backlog')))
          } finally {
            L.limpar()
          }
        }

        // (d) conflito que aparece DEPOIS do ok (a equipe empurra enquanto o Jean lê o cartão): merge recusado, clone limpo
        {
          const L = await ctrle()
          try {
            let doutros = ''
            L.R.responder = (p) => {
              if (p.tipo === 'gate-merge') doutros = equipeEmpurra(L, 'api/v1/clientes.php', '<?php // a equipe chegou antes\n')
              return { texto: 'pode mergear', aprovado: true }
            }
            const fim = await L.chamar('concluir_atividade', { ...CONCLUIR, consolidacao: 'feat/clientes no web' })
            ok('conflito (depois do ok): o merge é recusado com o arquivo em conflito', fim.includes('CONFLITO em api/v1/clientes.php') && fim.includes('Nada foi empurrado'), fim.slice(0, 600))
            ok('conflito (depois do ok): a base do remoto é só a da equipe (nada nosso entrou) e nenhum push na base foi tentado', baseDoWeb(L) === doutros && naBaseNoGancho(L) === 0)
            ok('conflito (depois do ok): o clone está limpo, na branch da atividade, e a atividade segue aberta', limpo(L) && L.branch('web') === 'feat/clientes' && L.atividade().estado === 'executando')
          } finally {
            L.limpar()
          }
        }

        // (e) sem ok: nada empurrado. E o gancho continua recusando um push comum para a base (com e sem variável de ambiente)
        {
          const L = await ctrle()
          try {
            const antes = baseDoWeb(L)
            L.R.responder = (p) => (p.tipo === 'gate-merge' ? { texto: 'não, espere', aprovado: false } : { texto: 'pode ir', aprovado: true })
            const fim = await L.chamar('concluir_atividade', { ...CONCLUIR, consolidacao: 'feat/clientes no web' })
            ok('sem ok: o Jean recusou, nada foi empurrado e a atividade segue aberta', fim.includes('NÃO autorizou o merge') && baseDoWeb(L) === antes && L.atividade().estado === 'executando', fim.slice(0, 300))
            ok('sem ok: a plataforma nem tentou o push na base', naBaseNoGancho(L) === 0)
            const web = join(L.proj, 'web')
            const comum = spawnSync('git', ['push', '-q', 'origin', 'HEAD:refs/heads/homolog'], { cwd: web, encoding: 'utf8' })
            ok('gancho: um push comum para a base é recusado, com a mensagem nova', comum.status !== 0 && comum.stderr.includes('feito pela plataforma (Mikoshi)') && comum.stderr.includes('agente nenhum empurra'), comum.stderr)
            const comVariavel = spawnSync('git', ['push', '-q', 'origin', 'HEAD:refs/heads/homolog'], { cwd: web, encoding: 'utf8', env: { ...process.env, MIKOSHI_MERGE: '1', MIKOSHI_PLATAFORMA: '1', SKIP_HOOKS: '1' } })
            ok('gancho: variável de ambiente nenhuma abre o gancho', comVariavel.status !== 0 && baseDoWeb(L) === antes, comVariavel.stderr)
            const branch = spawnSync('git', ['push', '-q', 'origin', 'feat/clientes'], { cwd: web, encoding: 'utf8' })
            ok('gancho: a branch da atividade continua passando', branch.status === 0, branch.stderr)
            ok('gancho: viu as duas tentativas na base e não passou de 20 execuções (a guarda de recursão do teste)', naBaseNoGancho(L) === 2 && rodouOGancho(L) <= 20, JSON.stringify(refsDoGancho(L)))
          } finally {
            L.limpar()
          }
        }

        // (f) gancho que NÃO é o da mikoshi-web (do time): a plataforma não usa --no-verify, o gancho roda e barra — nada empurrado
        {
          const L = await ctrle({ gancho: (X) => `#!/bin/sh\nLOG='${logDoGancho(X)}'\nif [ -f "$LOG" ] && [ "$(wc -l < "$LOG")" -gt 20 ]; then exit 1; fi\nwhile read local_ref local_sha remote_ref remote_sha; do\n  echo "$remote_ref" >> "$LOG"\n  case "$remote_ref" in refs/heads/homolog) echo "gancho do time barrou" >&2; exit 1 ;; esac\ndone\nexit 0\n` })
          try {
            const antes = baseDoWeb(L)
            const fim = await L.chamar('concluir_atividade', { ...CONCLUIR, consolidacao: 'feat/clientes no web' })
            ok('gancho de outra origem: o push rodou o gancho (sem --no-verify), que barrou, e nada foi empurrado', naBaseNoGancho(L) === 1 && baseDoWeb(L) === antes && fim.includes('o merge de web em `homolog` falhou') && fim.includes('gancho do time barrou'), `${fim.slice(0, 500)} / ${JSON.stringify(refsDoGancho(L))}`)
            ok('gancho de outra origem: a atividade segue aberta e o clone limpo', L.atividade().estado === 'executando' && limpo(L))
          } finally {
            L.limpar()
          }
        }

        // (g) o bloco do prompt e o simular_guarda: o texto novo e a base do Ctrle recusada a uma sessão de OUTRO repositório
        {
          const L = montar({}, AUTONOMO, (l) => l.map((r) => (r.nome === 'web' ? { ...r, branchBase: '6.6.0.1', escritaSoEm: ['api/v1'], mergeDoJean: true } : r)))
          try {
            const bloco = blocoRepositorios({ pasta: L.proj, repositorios: [{ nome: 'web', pasta: join(L.proj, 'web'), branchBase: '6.6.0.1', escritaSoEm: ['api/v1'], mergeDoJean: true }, { nome: 'api', pasta: join(L.proj, 'api'), branchBase: 'homolog' }] })
            ok('prompt: o repositório de outra equipe diz que o merge é da plataforma, com o ok do Jean', bloco.includes('o merge na base é feito pela plataforma, com o ok do Jean no cartão de merge') && !bloco.includes('o merge é do Jean, por PR'), bloco)
            const blocoPr = blocoRepositorios({ pasta: L.proj, repositorios: [{ nome: 'web', pasta: join(L.proj, 'web'), branchBase: 'homolog', mergeDoJean: true }, { nome: 'api', pasta: join(L.proj, 'api'), branchBase: 'homolog' }] })
            ok('prompt: mergeDoJean sem pasta de escrita segue "o merge é do Jean, por PR"', blocoPr.includes('o merge é do Jean, por PR') && !blocoPr.includes('feito pela plataforma'), blocoPr)
            const web = join(L.proj, 'web').replace(/\\/g, '/')
            const sim = async (comando, repositorio) => L.chamar('simular_guarda', { papel: 'executor', comando, repositorio })
            const daApi = await sim(`cd ${web}/api/v1 && git push origin 6.6.0.1`, 'api')
            ok('envelope: uma sessão da api não empurra para a 6.6.0.1 do outro repositório (cd + push)', daApi.includes('**estacionar**') && daApi.includes('publica em "6.6.0.1"'), daApi.slice(0, 500))
            const refspec = await sim(`cd ${web}/api/v1 && git push origin HEAD:refs/heads/6.6.0.1`, 'api')
            ok('envelope: nem pelo refspec por extenso (refs/heads/)', refspec.includes('**estacionar**') && refspec.includes('publica em "6.6.0.1"'), refspec.slice(0, 500))
            const forcado = await sim('git push origin +feat/guarda', 'api')
            ok('envelope: refspec com + é push forçado e estaciona', forcado.includes('**estacionar**') && forcado.includes('refspec forçado'), forcado.slice(0, 500))
            const branchOk = await sim('git push origin feat/guarda', 'api')
            ok('envelope: a branch da atividade segue passando', branchOk.includes('**liberar**'), branchOk.slice(0, 400))
          } finally {
            L.limpar()
          }
        }
      }

      // (z2) 2026-10-22: o ambiente que só existe no ambientes.json da RAIZ (a homologação da REIN é um servidor, não
      // um repositório), e o review final de uma atividade sem diff: evidência contra os critérios, uma vez só.
      {
        // O servidor da homologação é dublado (nada de SSH/VPN no teste): lê o que a Arquiteta pediu e responde como a guarda real.
        const lidasNoServidor = []
        const medidorDeAmbiente = async (amb, tipo, texto) => {
          lidasNoServidor.push({ amb, tipo, texto })
          if (/rm -rf/.test(texto)) return { ok: false, saida: 'recusado: escreve no servidor' }
          return tipo === 'sql' ? { ok: true, saida: 'COUNT(*)\n42' } : { ok: true, saida: 'versao 6.6.0.1 publicada' }
        }
        const L = montar({}, { ...AUTONOMO, medidorDeAmbiente })
        try {
          mkdirSync(join(L.proj, 'docs', '.IA', 'environment'), { recursive: true })
          writeFileSync(join(L.proj, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify({ homologacao: { host: 'h', pasta: '/var/www/api', branchBase: 'homolog' } }))
          const inexistente = await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'X', objetivo: 'ambiente que não existe', ambiente: 'producao' })
          ok('ambiente que não existe em lugar nenhum: recusa e lista os da raiz e os dos repositórios', inexistente.includes('homologacao') && inexistente.includes('desenvolvimento'), inexistente.slice(0, 300))
          const aberta = await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Conferência', objetivo: 'conferir a homologação, sem código', ambiente: 'homologacao' })
          ok('ambiente só na raiz do projeto: o iniciar_atividade aceita', L.atividade().ambiente === 'homologacao', aberta.slice(0, 300))
          await L.chamar('definir_fases', {
            fases: [{ nome: 'conferir', instrucao: 'conte os tipos de OS pelo consultar_ambiente', teste: 'a contagem sai do banco', depende: [], tipo: 'ambiente' }],
            ...PRONTO
          })
          await L.chamar('aprovar_plano', APROVAR)
          await L.chamar('executar_fase', { numero: 1 })
          await L.chamar('perguntar_ao_jean', { pergunta: 'Qual é a contagem que você viu na tela?', fraseParaOJean: 'Qual foi a contagem?' })
          await L.chamar('marcar_fase', { numero: 1, resultado: 'ok', evidencia: 'a contagem bateu com a tela', achados: 'nada' })
          const antes = L.execucoes().length
          // 26/10 (REIN, atividade de publicação): sem commit nem arquivo tocado, `caminhos` vai VAZIO (antes o schema recusava com "too_small").
          await L.chamar('revisar_mudanca', { foco: 'a conferência inteira', caminhos: [], tipo: 'final', leituras_do_ambiente: [{ tipo: 'comando', texto: 'cat versao.txt' }, { tipo: 'sql', texto: 'SELECT COUNT(*) FROM os LIMIT 1' }, { tipo: 'comando', texto: 'rm -rf x' }] })
          const final = L.execucoes().slice(antes).at(-1)
          // Item 7 da reavaliação (2026-10-25): com `ambiente`, as leituras de servidor que a Arquiteta pede rodam ANTES do revisor
          // (pela mesma guarda do consultar_ambiente) e entram no pedido como evidência medida; o revisor não alcança o servidor.
          ok('final com ambiente: as leituras pedidas rodaram no ambiente da atividade, na ordem', JSON.stringify(lidasNoServidor.map((x) => [x.amb, x.tipo, x.texto])) === JSON.stringify([['homologacao', 'comando', 'cat versao.txt'], ['homologacao', 'sql', 'SELECT COUNT(*) FROM os LIMIT 1'], ['homologacao', 'comando', 'rm -rf x']]), JSON.stringify(lidasNoServidor))
          ok('final com ambiente: o pedido traz a evidência marcada como medida pela Arquiteta, com a hora e o ambiente', /Evidência do servidor, medida pela Arquiteta às \d{2}:\d{2} no ambiente `homologacao` \(só leitura\)/.test(final?.pedido ?? ''), final?.pedido.slice(-3500))
          ok('final com ambiente: a saída de cada leitura está no pedido, numerada', !!final?.pedido.includes('1. comando `cat versao.txt` — rodou:') && !!final.pedido.includes('versao 6.6.0.1 publicada') && !!final.pedido.includes('2. SQL `SELECT COUNT(*) FROM os LIMIT 1` — rodou:') && !!final.pedido.includes('42'))
          ok('final com ambiente: a leitura recusada pela guarda entra como tal, e não como evidência do critério', !!final?.pedido.includes('3. comando `rm -rf x` — RECUSADA ou com erro') && !!final.pedido.includes('recusado: escreve no servidor'))
          ok('final com ambiente: o pedido diz que o servidor não é alcançável pelo revisor e o que fazer com o que faltou', !!final?.pedido.includes('Você não alcança o servidor') && !!final.pedido.includes('não consegui verificar'))
          const arquivoDasConsultas = join(L.lab, 'atividades', readdirSync(join(L.lab, 'atividades')).filter(semOculto)[0], 'observacoes', 'consultas-ao-ambiente.md')
          ok('final com ambiente: as leituras ficam em observacoes/consultas-ao-ambiente.md e o pedido aponta o arquivo', existsSync(arquivoDasConsultas) && readFileSync(arquivoDasConsultas, 'utf8').includes('versao 6.6.0.1 publicada') && !!final?.pedido.includes(arquivoDasConsultas), final?.pedido.slice(-1200))
          ok('final com ambiente: nenhum comando de verificação do repositório vai no brief de uma atividade sem diff', !final?.pedido.includes('Verificações declaradas'))
          ok('final sem diff: o revisor recebe o pedido de conferir a evidência contra os critérios', !!final?.pedido.includes('SEM diff versionado') && final.pedido.includes('critério por critério'), final?.pedido.slice(0, 400))
          ok('final sem diff e caminhos vazio: o pedido diz que não há caminho e manda revisar as evidências (provas/, observações, publicação)', !!final?.pedido.includes('nenhum — a atividade não tem commits nem arquivos tocados') && final.pedido.includes('`provas/`') && final.pedido.includes('consultas-ao-ambiente.md'), final?.pedido.slice(0, 700))
          const reviewMd = readFileSync(join(L.lab, 'atividades', readdirSync(join(L.lab, 'atividades')).filter(semOculto)[0], 'REVIEW.md'), 'utf8')
          ok('final sem diff e caminhos vazio: o REVIEW.md registra que não houve caminho, e não uma lista vazia', reviewMd.includes('## Caminhos declarados como tocados') && reviewMd.includes('nenhum — a atividade não tem commits'), reviewMd.slice(0, 500))
          ok('final sem diff: nada de suíte, e nada da regra do git cego', !final?.pedido.includes('rode a suíte completa') && !final?.pedido.includes('O git NÃO mostra'), final?.pedido.slice(0, 400))
          const antes2 = L.execucoes().length
          const segundo = await L.chamar('revisar_mudanca', { foco: 'de novo, depois de corrigir o registro', tipo: 'final' })
          ok('final sem diff: não há segundo final (nenhuma sessão nova)', segundo.includes('não há segundo final') && L.execucoes().length === antes2, segundo.slice(0, 300))
        } finally {
          L.limpar()
        }
      }

      // (z2c) 2026-10-25, item 1 da reavaliação: `testar_na_tela` recusa sem abrir navegador (sem ficha/host declarado), e o review
      // final leva as provas de tela que a Arquiteta apontou — só pastas `provas/tela-*` DESTA atividade, com a hora medida.
      {
        const L = montar({}, AUTONOMO)
        try {
          mkdirSync(join(L.proj, 'docs', '.IA', 'environment'), { recursive: true })
          writeFileSync(join(L.proj, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify({ homologacao: { host: 'h', pasta: '/var/www/api', branchBase: 'homolog' } }))
          const semAtividade = await L.chamar('testar_na_tela', { url_inicial: 'https://c5.rein.net.br/' })
          ok('testar_na_tela sem atividade ativa: recusa', semAtividade.includes('sem atividade ativa'), semAtividade.slice(0, 200))
          await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Tela', objetivo: 'provar uma tela no navegador', ambiente: 'homologacao' })
          const semHost = await L.chamar('testar_na_tela', { url_inicial: 'https://c5.rein.net.br/' })
          ok('testar_na_tela sem ficha nem preview: recusa por não haver host declarado, sem abrir navegador', semHost.includes('Recusado, nada foi aberto') && semHost.includes('nenhum host declarado'), semHost.slice(0, 300))
          writeFileSync(join(L.proj, 'docs', '.IA', 'environment', 'navegador.json'), JSON.stringify({ hosts: ['c5.rein.net.br'], logins: {} }))
          const foraDaLista = await L.chamar('testar_na_tela', { url_inicial: 'https://exemplo.com/' })
          ok('testar_na_tela com ficha: host fora da lista é recusado', foraDaLista.includes('exemplo.com') && foraDaLista.includes('não está entre os declarados'), foraDaLista.slice(0, 300))
          const loginInexistente = await L.chamar('testar_na_tela', { entrar_como: 'suporte', passos: [{ acao: 'ler' }] })
          ok('testar_na_tela: login que a ficha não tem é recusado', loginInexistente.includes('não declara nenhum login'), loginInexistente.slice(0, 300))
          const passoRuim = await L.chamar('testar_na_tela', { url_inicial: 'https://c5.rein.net.br/', passos: [{ acao: 'voar' }] })
          ok('testar_na_tela: ação que não existe é recusada com a lista das que existem', passoRuim.includes('voar') && passoRuim.includes('abrir, clicar'), passoRuim.slice(0, 300))
          await L.chamar('definir_fases', { fases: [{ nome: 'conferir', instrucao: 'prove a tela', teste: 'a tela mostra o endereço', depende: [], tipo: 'ambiente' }], ...PRONTO })
          await L.chamar('aprovar_plano', APROVAR)
          await L.chamar('executar_fase', { numero: 1 })
          await L.chamar('perguntar_ao_jean', { pergunta: 'Você viu o endereço na tela?', fraseParaOJean: 'Viu o endereço?' })
          await L.chamar('marcar_fase', { numero: 1, resultado: 'ok', evidencia: 'o Jean viu o endereço na tela', achados: 'nada' })
          const pastaAtiv = join(L.lab, 'atividades', readdirSync(join(L.lab, 'atividades')).filter(semOculto)[0])
          const prova = join(pastaAtiv, 'provas', 'tela-20261025-143012')
          mkdirSync(prova, { recursive: true })
          writeFileSync(join(prova, 'resultado.json'), JSON.stringify({ ok: true, geradoEm: '2026-10-25T17:30:12.000Z' }))
          writeFileSync(join(prova, 'resumo.md'), 'Prova de tela: OK — 3 passo(s) rodaram, 1.2 s.\nconferir "Rua das Flores" → ok\n')
          await L.chamar('revisar_mudanca', { foco: 'a prova de tela inteira', caminhos: ['docs/.IA/state/session.md'], tipo: 'final', provas_de_tela: ['provas/tela-20261025-143012', '../../../etc', 'provas/outra-coisa'] })
          const final = L.execucoes().at(-1)
          ok('review final: as provas de tela vão no pedido, medidas pela Arquiteta, com a hora (14:30 de São Paulo) e o resumo', /medido pela Arquiteta às 14:30 — PASSOU/.test(final?.pedido ?? '') && !!final.pedido.includes('conferir "Rua das Flores" → ok'), final?.pedido.slice(-1500))
          ok('review final: pasta fora de provas/tela-* é listada como recusada, nunca lida', !!final?.pedido.includes('`../../../etc` — recusada') && !!final.pedido.includes('`provas/outra-coisa` — recusada'), final?.pedido.slice(-1500))
        } finally {
          L.limpar()
        }
      }

      // (z2b) 2026-10-25: projeto de UMA pasta só, com verificação declarada no ambientes.json da raiz: o brief do final
      // lista a verificação (sem `cd`) e ela vai à lista do envelope; sem declarar, o parágrafo nem existe.
      for (const declara of [true, false]) {
        const L = montar({}, AUTONOMO, (l) => [l[0]])
        try {
          mkdirSync(join(L.proj, 'docs', '.IA', 'environment'), { recursive: true })
          writeFileSync(join(L.proj, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify({ desenvolvimento: { host: 'x', pasta: L.proj, branchBase: 'homolog', ...(declara ? { comandosDeVerificacao: ['npm run types:check', 'npm run excecoes:contar'] } : {}) } }))
          await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Uma pasta', objetivo: 'verificação num projeto de uma pasta só' })
          await L.chamar('definir_fases', { fases: [fase('na api')], ...PRONTO })
          await L.chamar('aprovar_plano', APROVAR)
          await L.chamar('revisar_mudanca', { foco: 'a atividade inteira, projeto de uma pasta só', caminhos: ['api/novo.ts'], tipo: 'final' })
          const final = L.execucoes().filter((e) => e.pedido.includes('Revise a mudança que uma fase')).at(-1)
          if (declara) {
            ok('uma pasta só: o brief do final lista a verificação declarada, da raiz e sem cd', !!final?.pedido.includes('**Verificações declaradas** (além dos testes), só com estes comandos, da raiz onde você está, sem `cd`: `npm run types:check` · `npm run excecoes:contar`') && !!final.pedido.includes('Não escreva "fora do escopo"'), final?.pedido.slice(-2500))
            ok('uma pasta só: a verificação vai para a lista de comandos do envelope do revisor', ['npm run types:check', 'npm run excecoes:contar'].every((c) => final?.json?.comandosDeTeste?.includes(c)), JSON.stringify(final?.json?.comandosDeTeste))
            ok('uma pasta só: nada dos repositórios vizinhos (não há vizinhos), só a pasta da atividade e a do projeto como leitura', !final?.pedido.includes('vizinhos') && final?.json?.raizesExtras?.includes(L.proj), JSON.stringify(final?.json?.raizesExtras))
          } else {
            ok('uma pasta só, sem verificação declarada: o brief não ganha parágrafo nenhum de verificação', !!final && !final.pedido.includes('Verificações declaradas') && !final.pedido.includes('fora do escopo'), final?.pedido.slice(-1500))
            ok('uma pasta só, sem verificação declarada: a lista do envelope é a de sempre (vazia aqui)', !final?.json?.comandosDeTeste?.length, JSON.stringify(final?.json?.comandosDeTeste))
          }
        } finally {
          L.limpar()
        }
      }

      // (z3) 2026-10-24: o merge falhou no hook de pre-push porque a limpeza do docker apagou a imagem dele. Antes do merge,
      // a plataforma confere as imagens do comando de teste e dos hooks — e diz o que reconstruir.
      console.log('(10e) imagem docker que falta é achada antes do merge, não no hook')
      {
        const existentes = new Set(['ctrle7-php85-test:latest'])
        const L = montar({}, { ...AUTONOMO, imagemDockerExiste: (i) => existentes.has(i) })
        try {
          const api = join(L.proj, 'api')
          // O comando de teste do ambientes.json e o hook do repositório, cada um com a sua imagem.
          writeFileSync(join(api, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify({ desenvolvimento: { host: 'x', pasta: api, branchBase: 'homolog', comandosDeTeste: ['docker run --rm -u 1000:1000 -v /p:/p -w /p ctrle7-php85-test:latest php artisan test'] } }))
          writeFileSync(join(L.lab, 'base', 'Dockerfile.php85-test-git'), 'FROM php:8.5-cli\n')
          writeFileSync(join(L.lab, 'base', 'Dockerfile.php85-test'), 'FROM php:8.5-cli\n')
          await preparar(L)
          writeFileSync(join(api, 'captainhook.json'), JSON.stringify({ 'pre-push': { enabled: true, actions: [{ action: 'docker run --rm -e HOME=/tmp -v "$PWD":/app -w /app ctrle7-php85-test-git:latest vendor/bin/phpunit' }] } }, null, 2))
          await fasesOk(L)
          const antes = { api: naBase(L.lab, 'api'), web: naBase(L.lab, 'web') }
          const r = await L.chamar('concluir_atividade', CONCLUIR)
          ok('imagem do hook ausente: o cartão do merge nem abre (o Jean não aprova duas vezes) e o merge não foi tentado', !L.perguntas.some((p) => p.tipo === 'gate-merge') && naBase(L.lab, 'api') === antes.api && naBase(L.lab, 'web') === antes.web, r.slice(0, 300))
          ok('imagem do hook ausente: erro claro com a imagem, o repositório e o Dockerfile', r.includes('A imagem `ctrle7-php85-test-git:latest` não existe nesta máquina (o hook de api precisa dela)') && r.includes('~/mikoshi-ponte/Dockerfile.php85-test-git') && r.includes('repita o merge'), r.slice(0, 500))
          ok('imagem do hook ausente: a imagem do comando de teste, que existe, não é citada', !r.includes('ctrle7-php85-test:latest'), r.slice(0, 500))
          ok('imagem do hook ausente: a atividade segue aberta', !existsSync(join(L.lab, 'backlog')) && L.atividade().estado === 'executando', r.slice(0, 300))
          existentes.add('ctrle7-php85-test-git:latest')
          existentes.delete('ctrle7-php85-test:latest')
          const r2 = await L.chamar('concluir_atividade', CONCLUIR)
          ok('imagem do teste ausente: o erro diz que é o teste do repositório que precisa dela', r2.includes('A imagem `ctrle7-php85-test:latest` não existe nesta máquina (o teste de api precisa dela)') && r2.includes('~/mikoshi-ponte/Dockerfile.php85-test e repita o merge'), r2.slice(0, 500))
          ok('imagem do teste ausente: a do hook, que agora existe, não é citada', !r2.includes('ctrle7-php85-test-git:latest'), r2.slice(0, 500))
          existentes.add('ctrle7-php85-test:latest')
          // Lido ANTES do concluir: depois do merge a branch da atividade pode sair do clone (19/11).
          const pontaApi = L.g(['rev-parse', 'feat/merge'], api)
          const r3 = await L.chamar('concluir_atividade', CONCLUIR)
          ok('todas as imagens existem: o merge acontece', naBase(L.lab, 'api') === pontaApi && existsSync(join(L.lab, 'backlog')), r3.slice(0, 500))
        } finally {
          L.limpar()
        }
      }

      // (z3b) segunda barreira: a imagem some enquanto o Jean lê o cartão — o merge ainda não é tentado.
      {
        const existentes = new Set(['ctrle7-php85-test-git:latest'])
        const L = montar({}, { ...AUTONOMO, imagemDockerExiste: (i) => existentes.has(i) })
        try {
          await preparar(L)
          writeFileSync(join(L.proj, 'api', 'captainhook.json'), JSON.stringify({ 'pre-push': { actions: [{ action: 'docker run --rm ctrle7-php85-test-git:latest vendor/bin/phpunit' }] } }))
          await fasesOk(L)
          const antes = naBase(L.lab, 'api')
          L.R.responder = () => (existentes.delete('ctrle7-php85-test-git:latest'), { texto: 'pode mergear', aprovado: true })
          const r = await L.chamar('concluir_atividade', CONCLUIR)
          ok('imagem some depois do cartão: o cartão abriu, o merge não foi tentado e o erro diz o que reconstruir', L.perguntas.some((p) => p.tipo === 'gate-merge') && naBase(L.lab, 'api') === antes && r.includes('A imagem `ctrle7-php85-test-git:latest` não existe nesta máquina (o hook de api precisa dela)'), r.slice(0, 400))
        } finally {
          L.limpar()
        }
      }

      // (z4) sem comando de imagem em lugar nenhum, o merge é o de sempre (nenhum docker consultado).
      {
        let consultas = 0
        const L = montar({}, { ...AUTONOMO, imagemDockerExiste: () => (consultas++, false) })
        try {
          await preparar(L)
          await fasesOk(L)
          await L.chamar('concluir_atividade', CONCLUIR)
          ok('sem imagem no teste nem nos hooks: o docker nem é consultado e o merge acontece', consultas === 0 && naBase(L.lab, 'api') === L.g(['rev-parse', 'homolog'], join(L.proj, 'api')))
        } finally {
          L.limpar()
        }
      }
    }

    console.log('(18) o comando de teste da máquina chega ao executor como o que manda (2026-10-24)')
    {
      const MARCA = 'Comando de teste desta máquina (use exatamente este; ignore receitas de docker do CLAUDE.md do repositório): '
      const L = montar()
      try {
        await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Brief', objetivo: 'o executor recebe o comando da máquina', branch: 'feat/brief' })
        await L.chamar('definir_fases', { fases: [fase('na api', 'api'), fase('no web', 'web')], ...PRONTO })
        await L.chamar('aprovar_plano', APROVAR)
        await L.chamar('executar_fase', { numero: 1, modelo: 'claude-haiku-5' })
        const daApi = L.execucoes().at(-1)
        ok('com comando no ambientes.json do repositório: o brief termina com a linha do comando', !!daApi?.pedido.includes(`teste seco: na api\n\n${MARCA}\`node conferir.mjs\``), daApi?.pedido)
        await L.chamar('executar_fase', { numero: 2, modelo: 'claude-haiku-5' })
        const doWeb = L.execucoes().at(-1)
        // G.29 bloco 1: o repositório web declara comandosDeVerificacao, então o brief ganha a linha da verificação do projeto; o que não pode é o comando de teste.
        ok('sem comando de teste no ambientes.json do repositório: o brief é a instrução (mais a linha da verificação do projeto)', !!doWeb?.pedido?.startsWith('teste seco: no web') && !doWeb.pedido.includes('Comando de teste desta máquina'), doWeb?.pedido)
        ok('a instrução gravada na fase não leva a linha (ela é do brief, não do plano)', !JSON.stringify(L.atividade().fases).includes('Comando de teste desta máquina'))
      } finally {
        L.limpar()
      }
    }

    console.log('(18b) a fase PARALELA também recebe o comando de teste da máquina (25/10, sobras)')
    {
      // Projeto de UMA pasta (executar_fases recusa multi-repo) com git de verdade, e um executor falso que anota o pedido.
      const lab = mkdtempSync(join(tmpdir(), 'mikoshi-paralela-brief-'))
      const proj = join(lab, 'projeto')
      const base = join(lab, 'base')
      const log = join(lab, 'execucoes.log')
      const g = (args, cwd = proj) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe' }).toString().trim()
      mkdirSync(join(proj, 'docs', '.IA', 'environment'), { recursive: true })
      mkdirSync(base, { recursive: true })
      writeFileSync(join(base, 'ponte-trabalho.mjs'), `import { appendFileSync } from 'node:fs'\nlet d = ''\nprocess.stdin.on('data', (c) => (d += c)).on('end', () => {\n  appendFileSync(${JSON.stringify(log)}, '@@CWD ' + process.cwd() + '\\n' + d + '\\n@@FIM\\n')\n  console.log(JSON.stringify({ event: 'turno-fim', sessionId: 's', resultado: 'sem achados' }))\n})\n`, 'utf8')
      g(['init', '-q', '-b', 'homolog'])
      g(['config', 'user.name', 'Teste'])
      g(['config', 'user.email', 'teste@mikoshi.local'])
      writeFileSync(join(proj, 'README.md'), '# projeto\n')
      writeFileSync(join(proj, '.gitignore'), 'docs/.IA/\n')
      writeFileSync(join(proj, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify({ desenvolvimento: { host: 'x', pasta: proj, branchBase: 'homolog', comandosDeTeste: ['node conferir.mjs'] } }))
      g(['add', '.'])
      g(['commit', '-q', '-m', 'um'])
      // O plano só é aprovado com a base no remoto (a branch da atividade nasce a partir dela).
      g(['init', '-q', '--bare', '-b', 'homolog', join(lab, 'origin.git')], lab)
      g(['remote', 'add', 'origin', join(lab, 'origin.git')])
      g(['push', '-q', 'origin', 'homolog'])
      const s = criarFerramentasArquiteta({ home: lab, base, projeto: { apelido: 'um', pasta: proj }, contratoExecutor: '', contratoRevisor: '', emitir: () => {}, perguntar: async () => ({ texto: 'pode ir', aprovado: true }), avisar: () => {} })
      const chamar = comSpecAprovada(lab, async (nome, args = {}) => (await s.instance._registeredTools[nome].handler(args, {})).content[0].text)
      const pedidos = () => (existsSync(log) ? readFileSync(log, 'utf8').split('@@FIM\n').filter((b) => b.startsWith('@@CWD ')).map((b) => { const j = JSON.parse(b.slice(b.indexOf('\n') + 1).trim()); return Buffer.from(j.pedidoBase64 ?? '', 'base64').toString('utf8') }) : [])
      try {
        await chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Paralela', objetivo: 'o brief da fase paralela leva o comando da máquina' })
        const f = (nome) => ({ nome, instrucao: `teste seco: ${nome}`, teste: 'roda `node conferir.mjs`', depende: [] })
        await chamar('definir_fases', { fases: [f('A'), f('B')], escopo_de_teste: 'só os testes da área', teste_final: 'as duas rodaram', criterios_aceite: 'o pedido de cada fase paralela leva o comando da máquina' })
        await chamar('aprovar_plano', { resumo: 'duas fases independentes', decisoes: 'nenhuma' })
        const r = await chamar('executar_fases', { numeros: [1, 2] })
        const enviados = pedidos()
        ok('executar_fases rodou as duas fases', enviados.length === 2, r.slice(0, 300) + ' | ' + JSON.stringify(enviados))
        ok('cada fase paralela termina o brief com a linha do comando da máquina', enviados.length === 2 && enviados.every((p) => p.includes('teste seco: ') && p.includes('Comando de teste desta máquina (use exatamente este; ignore receitas de docker do CLAUDE.md do repositório): `node conferir.mjs`')), JSON.stringify(enviados))
      } finally {
        rmSync(lab, { recursive: true, force: true })
      }
    }

    console.log('(19) clones atualizados ao iniciar ou assumir a atividade (2026-10-24)')
    {
      /** Empurra `n` commits novos para o remoto do repositório, por um clone à parte (o clone do projeto não é tocado). */
      const avancarRemoto = (L, nome, n) => {
        const t = join(L.lab, 'avanco', nome)
        mkdirSync(join(L.lab, 'avanco'), { recursive: true })
        L.g(['clone', '-q', join(L.lab, 'remotos', `${nome}.git`), t], L.lab)
        for (let i = 1; i <= n; i++) {
          writeFileSync(join(t, `novo-${i}.txt`), `${i}\n`)
          L.g(['add', '.'], t)
          L.g(['commit', '-q', '-m', `remoto ${i}`], t)
        }
        L.g(['push', '-q', 'origin', 'homolog'], t)
        return L.g(['rev-parse', 'HEAD'], t)
      }
      const cabeca = (L, nome) => L.g(['rev-parse', 'HEAD'], join(L.proj, nome))
      const ABRIR = { tipo: 'investigacao', porte: 'pequeno', titulo: 'Clones em dia', objetivo: 'ler o código certo, não o de 54 commits atrás' }

      // (a) limpo e na base: atualizado, com contagem; sujo, em outra branch: intocados, com aviso
      {
        const L = montar()
        try {
          const shaApi = avancarRemoto(L, 'api', 3)
          avancarRemoto(L, 'web', 2)
          avancarRemoto(L, 'ref', 1)
          const webAntes = cabeca(L, 'web')
          writeFileSync(join(L.proj, 'web', 'README.md'), '# mexido, sem commit\n')
          // 25/10: o clone LIMPO fora da base (o Ctrle7Mobile em `docs/migracao-final`) volta para ela; o SUJO fora da base fica como está.
          L.g(['checkout', '-q', '-b', 'outra'], join(L.proj, 'ref'))
          const r = await L.chamar('iniciar_atividade', ABRIR)
          ok('clone limpo na base: trouxe os commits e diz quantos, com o sha curto', r.includes(`api: 3 commits trazidos, agora em ${shaApi.slice(0, 7)}`), r)
          ok('clone limpo na base: o HEAD é o do remoto', cabeca(L, 'api') === shaApi)
          ok('clone sujo: não tocado, com aviso e o número de arquivos', cabeca(L, 'web') === webAntes && r.includes('web: 1 arquivo modificado, não atualizei; a leitura pode estar velha'), r)
          ok('clone sujo: a mudança do Jean continua lá', readFileSync(join(L.proj, 'web', 'README.md'), 'utf8') === '# mexido, sem commit\n')
          ok('clone limpo em outra branch: volta à base, atualizado, e o resultado diz de onde voltou', L.branch('ref') === 'homolog' && cabeca(L, 'ref') === L.g(['rev-parse', 'origin/homolog'], join(L.proj, 'ref')) && r.includes('ref: estava na branch `outra`, voltou à `homolog`') && r.includes('ref: 1 commit trazido'), r)
          ok('a branch que o clone deixou continua lá (nada se perde)', L.temBranch('ref', 'outra'))
          ok('o resultado diz que foi antes do discovery e a atividade abriu normalmente', r.includes('Clones do projeto, atualizados antes do discovery') && L.atividade().estado === 'spec', r.slice(0, 300))
        } finally {
          L.limpar()
        }
      }

      // (b) não dá fast-forward e sem rede: viram aviso, nunca bloqueiam a atividade, nunca mexem no clone
      {
        const L = montar()
        try {
          avancarRemoto(L, 'api', 1)
          // A homolog local da api ganha um commit que o remoto não tem: divergiu.
          writeFileSync(join(L.proj, 'api', 'local.txt'), 'só aqui\n')
          L.g(['add', 'local.txt'], join(L.proj, 'api'))
          L.g(['commit', '-q', '-m', 'só no clone'], join(L.proj, 'api'))
          const apiAntes = cabeca(L, 'api')
          // O web perde o remoto: sem rede.
          L.g(['remote', 'set-url', 'origin', join(L.lab, 'remotos', 'nao-existe.git')], join(L.proj, 'web'))
          const webAntes = cabeca(L, 'web')
          const r = await L.chamar('iniciar_atividade', ABRIR)
          ok('divergiu: não dá fast-forward, avisa e não mexe', cabeca(L, 'api') === apiAntes && r.includes('api: a `homolog` local não dá fast-forward com `origin/homolog`'), r)
          ok('divergiu: nenhum merge commit foi feito', L.g(['rev-list', '--merges', '--count', 'HEAD'], join(L.proj, 'api')) === '0')
          ok('sem rede: vira aviso, o clone fica como estava', cabeca(L, 'web') === webAntes && r.includes('web: não consegui buscar o remoto') && r.includes('não atualizei; a leitura pode estar velha'), r)
          ok('sem rede e divergência: a atividade abre do mesmo jeito', L.atividade().estado === 'spec')
        } finally {
          L.limpar()
        }
      }

      // (c) tudo em dia: o resultado é o de sempre, sem bloco nenhum
      {
        const L = montar()
        try {
          const r = await L.chamar('iniciar_atividade', ABRIR)
          ok('todos em dia: nenhum bloco de clones no resultado', !r.includes('Clones do projeto'), r.slice(0, 300))
        } finally {
          L.limpar()
        }
      }

      // (d) assumir_atividade faz o mesmo antes do discovery
      {
        const L = montar()
        try {
          const registro = await L.chamar('registrar_sub_atividade', { titulo: 'Para depois', objetivo: 'uma atividade registrada que espera a vez', motivo: 'apareceu no caminho', entrega_o_pedido: false })
          const slug = registro.match(/assumir_atividade\("([^"]+)"\)/)?.[1]
          ok('registrar sem atividade ativa devolve o slug', !!slug, registro)
          const shaApi = avancarRemoto(L, 'api', 1)
          const r = await L.chamar('assumir_atividade', { slug, tipo: 'investigacao', porte: 'pequeno' })
          ok('assumir: atualiza os clones e diz o que trouxe (singular)', r.includes(`api: 1 commit trazido, agora em ${shaApi.slice(0, 7)}`) && cabeca(L, 'api') === shaApi, r)
        } finally {
          L.limpar()
        }
      }

      // (d2) ao iniciar, clone SUJO fora da base não é tocado (só avisa); HEAD solto limpo com commit guardado por um ref volta
      {
        const L = montar()
        try {
          L.g(['checkout', '-q', '-b', 'trabalho-do-jean'], join(L.proj, 'web'))
          writeFileSync(join(L.proj, 'web', 'README.md'), '# mexido, sem commit\n')
          L.g(['checkout', '-q', '--detach', 'HEAD'], join(L.proj, 'ref'))
          const r = await L.chamar('iniciar_atividade', ABRIR)
          ok('clone sujo fora da base: fica onde está e o resultado avisa', L.branch('web') === 'trabalho-do-jean' && readFileSync(join(L.proj, 'web', 'README.md'), 'utf8') === '# mexido, sem commit\n' && r.includes('web: está na branch `trabalho-do-jean` (a base é `homolog`), não atualizei'), r)
          ok('HEAD solto limpo (commit guardado pela homolog): volta à base', L.branch('ref') === 'homolog' && r.includes('ref: estava com o HEAD solto, sem branch, voltou à `homolog`'), r)
        } finally {
          L.limpar()
        }
      }

      // (f) 25/10, item 16: ao CANCELAR, todo clone volta à base — o da atividade, o só leitura que ficou numa branch — e o sujo não é tocado
      {
        const L = montar()
        try {
          await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Cancelar e devolver', objetivo: 'o clone volta à base ao cancelar', ambiente: 'desenvolvimento', branch: 'feat/cancela' })
          await L.chamar('definir_fases', { fases: [fase('na api', 'api'), fase('no web', 'web')], ...PRONTO })
          await L.chamar('aprovar_plano', APROVAR)
          ok('antes de cancelar: api e web estão na branch da atividade', L.branch('api') === 'feat/cancela' && L.branch('web') === 'feat/cancela')
          L.g(['checkout', '-q', '-b', 'docs/migracao-final'], join(L.proj, 'ref'))
          writeFileSync(join(L.proj, 'web', 'README.md'), '# trabalho inacabado\n')
          const shaApi = avancarRemoto(L, 'api', 1)
          const r = await L.chamar('cancelar_atividade', { motivo: 'o Jean desistiu', fraseParaOJean: 'Cancelei a atividade de teste.' })
          ok('cancelar: a api (limpa) volta à homolog, já com o commit novo do remoto', L.branch('api') === 'homolog' && cabeca(L, 'api') === shaApi && r.includes('api: de volta à `homolog` (estava em `feat/cancela`), 1 commit trazido'), r)
          ok('cancelar: o clone só leitura que estava numa branch qualquer também volta', L.branch('ref') === 'homolog' && r.includes('ref: de volta à `homolog` (estava em `docs/migracao-final`)'), r)
          ok('cancelar: o web sujo NÃO é tocado, e a resposta diz', L.branch('web') === 'feat/cancela' && readFileSync(join(L.proj, 'web', 'README.md'), 'utf8') === '# trabalho inacabado\n' && r.includes('web: 1 arquivo modificado, não toquei (está em `feat/cancela`, a base é `homolog`)'), r)
          ok('cancelar: a resposta traz o bloco dos clones', r.includes('**Clones depois de cancelar:**'), r)
        } finally {
          L.limpar()
        }
      }

      // (e) projeto de uma pasta só: o próprio clone, com a base do ambiente da atividade
      {
        const lab = mkdtempSync(join(tmpdir(), 'mikoshi-uma-pasta-'))
        const proj = join(lab, 'solo')
        const bare = join(lab, 'remotos', 'solo.git')
        try {
          const g = (args, cwd) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe' }).toString().trim()
          mkdirSync(join(lab, 'remotos'), { recursive: true })
          g(['init', '-q', '--bare', '-b', 'homolog', bare], lab)
          g(['clone', '-q', bare, proj], lab)
          mkdirSync(join(proj, 'docs', '.IA', 'environment'), { recursive: true })
          // O state/ é local (a Mikoshi escreve o session.md ali ao abrir a atividade, antes de atualizar os clones).
          writeFileSync(join(proj, '.git', 'info', 'exclude'), 'docs/.IA/environment/\ndocs/.IA/state/\n')
          writeFileSync(join(proj, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify({ desenvolvimento: { host: 'x', pasta: proj, branchBase: 'homolog' } }))
          writeFileSync(join(proj, 'README.md'), '# solo\n')
          g(['checkout', '-q', '-b', 'homolog'], proj)
          g(['add', '.'], proj)
          g(['commit', '-q', '-m', 'um'], proj)
          g(['push', '-q', 'origin', 'homolog'], proj)
          const t = join(lab, 'avanco')
          g(['clone', '-q', bare, t], lab)
          writeFileSync(join(t, 'novo.txt'), 'x\n')
          g(['add', '.'], t)
          g(['commit', '-q', '-m', 'remoto'], t)
          g(['push', '-q', 'origin', 'homolog'], t)
          const s = criarFerramentasArquiteta({ home: lab, base: lab, projeto: { apelido: 'solo', pasta: proj }, contratoExecutor: '', contratoRevisor: '', emitir: () => {}, perguntar: async () => ({ texto: '', aprovado: true }), avisar: () => {} })
          const c = comSpecAprovada(lab, async (nome, args = {}) => (await s.instance._registeredTools[nome].handler(args, {})).content[0].text)
          const r = await c('iniciar_atividade', { ...ABRIR, ambiente: 'desenvolvimento' })
          ok('uma pasta só: o clone do projeto também é atualizado', r.includes('projeto: 1 commit trazido') && g(['rev-parse', 'HEAD'], proj) === g(['rev-parse', 'origin/homolog'], proj), r)
        } finally {
          rmSync(lab, { recursive: true, force: true })
        }
      }
    }

    console.log('(20) bloco 6 — partir_de, renomear a branch antes do ok e a regra do executor (2026-10-24)')
    {
      const AUTONOMO = { integracoes: { politica: { deploy: 'autonomo', integracoes: { vercel: { nivel: 'nenhum' } } }, ferramentasVercel: [], publicarBranch: true, caminhoContaEnv: join(tmpdir(), 'mikoshi-inexistente.env') } }
      const MERGE_DO_JEAN = (lista) => lista.map((r) => (r.nome === 'web' ? { ...r, mergeDoJean: true } : r))
      const CONCLUIR = { resultado: 'os dois READMEs mudaram e foram consolidados', consolidacao: 'a branch da atividade na api e no web', nao_confirmado: 'nada', fraseParaOJean: 'Terminei a atividade de teste nos dois repositórios.' }
      const web = (L) => join(L.proj, 'web')
      const naBase = (L, nome) => execFileSync('git', ['--git-dir', join(L.lab, 'remotos', `${nome}.git`), 'rev-parse', 'refs/heads/homolog'], { stdio: 'pipe' }).toString().trim()
      const noRemoto = (L, nome, branch) => {
        try {
          execFileSync('git', ['--git-dir', join(L.lab, 'remotos', `${nome}.git`), 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { stdio: 'pipe' })
          return true
        } catch {
          return false
        }
      }
      const ancestral = (L, repo, a, b) => {
        try {
          L.g(['merge-base', '--is-ancestor', a, b], join(L.proj, repo))
          return true
        } catch {
          return false
        }
      }
      /** Publica no remoto de `nome` uma branch com um arquivo a mais, por um clone à parte — como a atividade anterior publicou no Ctrle. */
      const publicarBranch = (L, nome, ref) => {
        const t = join(L.lab, 'anterior', nome)
        mkdirSync(join(L.lab, 'anterior'), { recursive: true })
        L.g(['clone', '-q', join(L.lab, 'remotos', `${nome}.git`), t], L.lab)
        L.g(['checkout', '-q', '-b', ref], t)
        writeFileSync(join(t, 'da-anterior.txt'), 'veio da atividade anterior\n')
        L.g(['add', '.'], t)
        L.g(['commit', '-q', '-m', 'da anterior'], t)
        L.g(['push', '-q', 'origin', ref], t)
        return L.g(['rev-parse', 'HEAD'], t)
      }
      const fasesOk = async (L) => {
        for (const [n, repo] of [[1, 'api'], [2, 'web']]) {
          await L.chamar('executar_fase', { numero: n, modelo: 'claude-haiku-5' })
          await L.chamar('observar_projeto', { objetivo: 'evidência do teste', comandos: ['git log --oneline -1'], repositorio: repo })
          await L.chamar('marcar_fase', { numero: n, resultado: 'ok', evidencia: `o README do ${repo} mudou, visto no git log do ${repo}`, achados: 'nada' })
        }
      }
      const abrirEPlanejar = async (L, branch, extra = {}) => {
        const r = await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Bloco seis', objetivo: 'provar o partir_de e o renomear', branch, ...extra })
        await L.chamar('definir_fases', { fases: [fase('na api', 'api'), fase('no web', 'web')], ...PRONTO })
        return r
      }
      const mudarEConsolidar = async (L) => {
        writeFileSync(join(L.proj, 'api', 'README.md'), '# api mudou\n')
        writeFileSync(join(web(L), 'README.md'), '# web mudou\n')
        await L.chamar('consolidar', { mensagem: 'docs: os dois READMEs', arquivos: ['api/README.md', 'web/README.md'] })
      }

      // (a) o caminho feliz: o clone fica na ref no discovery e a branch nasce dela no ok do plano
      {
        const L = montar()
        try {
          const sha = publicarBranch(L, 'web', 'mikoshi/anterior')
          const aberta = await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Continuar', objetivo: 'continuar o trabalho da branch anterior', branch: 'feat/continuar', partir_de: { web: 'origin/mikoshi/anterior' } })
          ok('partir_de: o clone do web fica na ref durante o discovery (commit e arquivo da anterior)', L.atividade().estado === 'spec' && L.g(['rev-parse', 'HEAD'], web(L)) === sha && existsSync(join(web(L), 'da-anterior.txt')), aberta)
          ok('partir_de: o resultado diz que o web está na ref', aberta.includes('web: no `origin/mikoshi/anterior` (partir_de)'), aberta)
          ok('partir_de: quem não aparece segue na base', L.branch('api') === 'homolog' && !aberta.includes('api: no `origin'))
          ok('partir_de: registrado no atividade.json, sem o origin/', JSON.stringify(L.atividade().partirDe) === '{"web":"mikoshi/anterior"}', JSON.stringify(L.atividade().partirDe))
          const antes = await L.chamar('estado_da_atividade')
          ok('estado: mostra o partir_de e o nome previsto da branch antes do ok', antes.includes('Partir de (partir_de): web: de origin/mikoshi/anterior') && antes.includes('Branch prevista: `feat/continuar`'), antes)
          await L.chamar('definir_fases', { fases: [fase('na api', 'api'), fase('no web', 'web')], ...PRONTO })
          const aprov = await L.chamar('aprovar_plano', APROVAR)
          ok('aprovar: a branch do web nasce da ref (tem o commit e o arquivo dela)', L.branch('web') === 'feat/continuar' && ancestral(L, 'web', sha, 'HEAD') && existsSync(join(web(L), 'da-anterior.txt')), aprov)
          ok('aprovar: a da api nasce da base, como sempre', L.branch('api') === 'feat/continuar' && !existsSync(join(L.proj, 'api', 'da-anterior.txt')) && ancestral(L, 'api', 'origin/homolog', 'HEAD'))
          ok('aprovar: a mensagem diz de onde cada uma nasceu', aprov.includes('web (de origin/mikoshi/anterior, por partir_de') && aprov.includes('api (de origin/homolog)'), aprov)
          const depois = await L.chamar('estado_da_atividade')
          ok('estado: o web diz de onde nasceu e qual é a base do merge, e conta commits só da atividade', depois.includes('- web: branch `feat/continuar` · nasceu de origin/mikoshi/anterior (partir_de) · base de merge origin/homolog · 0 commit(s) à frente') && depois.includes('- api: branch `feat/continuar` · base origin/homolog'), depois)
        } finally {
          L.limpar()
        }
      }

      // (b) o merge no fim continua indo para a base — levando o commit da branch de origem —, e a ref de origem fica como estava
      {
        const L = montar({}, AUTONOMO)
        try {
          const sha = publicarBranch(L, 'web', 'mikoshi/anterior')
          await abrirEPlanejar(L, 'feat/merge-partir', { partir_de: { web: 'mikoshi/anterior' } })
          await L.chamar('aprovar_plano', APROVAR)
          await mudarEConsolidar(L)
          await fasesOk(L)
          L.R.responder = () => ({ texto: 'pode mergear', aprovado: true })
          // 25/10, item 16: o clone só leitura que ficou numa branch (o Ctrle7Mobile em `docs/migracao-final`) também volta ao concluir.
          L.g(['checkout', '-q', '-b', 'docs/migracao-final'], join(L.proj, 'ref'))
          // Lido ANTES do concluir: depois do merge a branch da atividade sai do clone (19/11).
          const pontaWeb = L.g(['rev-parse', 'feat/merge-partir'], web(L))
          const feito = await L.chamar('concluir_atividade', CONCLUIR)
          ok('concluir: o clone só leitura fora da base volta à homolog, e a resposta traz o bloco dos clones', L.branch('ref') === 'homolog' && feito.includes('**Clones depois de concluir:**') && feito.includes('ref: de volta à `homolog` (estava em `docs/migracao-final`)'), feito.slice(-900))
          const gate = L.perguntas.find((p) => p.tipo === 'gate-merge')
          const doWeb = gate?.repositorios?.find((r) => r.nome === 'web')
          ok('merge: o cartão do web é branch → homolog (a base de sempre), com o commit da anterior e o da atividade', doWeb?.base === 'homolog' && doWeb?.commits.length === 2 && doWeb.commits.some((c) => c.assunto === 'da anterior'), JSON.stringify(doWeb))
          ok('merge: a homolog do web no remoto é a ponta da branch, que descende da ref de origem', naBase(L, 'web') === pontaWeb && ancestral(L, 'web', sha, pontaWeb), feito.slice(0, 400))
          ok('merge: a branch de origem continua no remoto, intocada', noRemoto(L, 'web', 'mikoshi/anterior') && L.g(['--git-dir', join(L.lab, 'remotos', 'web.git'), 'rev-parse', 'mikoshi/anterior'], L.lab) === sha)
          ok('merge: o clone volta para a homolog', L.branch('web') === 'homolog' && L.branch('api') === 'homolog')
          const pasta = readdirSync(join(L.lab, 'backlog'))[0]
          const arquivada = JSON.parse(readFileSync(join(L.lab, 'backlog', pasta, 'atividade.json'), 'utf8'))
          ok('atividade.json arquivada guarda o partir_de e o merge na base', JSON.stringify(arquivada.partirDe) === '{"web":"mikoshi/anterior"}' && arquivada.merges?.web?.base === 'homolog' && arquivada.merges?.web?.sha === pontaWeb, JSON.stringify({ p: arquivada.partirDe, m: arquivada.merges }))
        } finally {
          L.limpar()
        }
      }

      // (b2) merge do Jean (como o Ctrle): a branch é publicada com o nome da atividade, e a base não muda
      {
        const L = montar({}, AUTONOMO, MERGE_DO_JEAN)
        try {
          publicarBranch(L, 'web', 'mikoshi/anterior')
          await abrirEPlanejar(L, 'feat/do-jean', { partir_de: { web: 'mikoshi/anterior' } })
          await L.chamar('aprovar_plano', APROVAR)
          await mudarEConsolidar(L)
          await fasesOk(L)
          const baseAntes = naBase(L, 'web')
          await L.chamar('concluir_atividade', CONCLUIR)
          ok('merge do Jean: a branch da atividade foi publicada e a base do web não mudou', noRemoto(L, 'web', 'feat/do-jean') && naBase(L, 'web') === baseAntes)
          const gate = L.perguntas.find((p) => p.tipo === 'gate-merge')
          ok('merge do Jean: o cartão diz que o PR é dele, na base de sempre', !!gate?.texto.includes('o merge é seu') && !!gate?.texto.includes('`homolog`'), gate?.texto)
        } finally {
          L.limpar()
        }
      }

      // (c) o que não vale recusa limpo: nada é aberto, nenhum clone mexe
      {
        const L = montar()
        try {
          const ABRIR = { tipo: 'investigacao', porte: 'pequeno', titulo: 'Recusa', objetivo: 'partir_de que não vale nada' }
          const semRef = await L.chamar('iniciar_atividade', { ...ABRIR, partir_de: { web: 'mikoshi/nao-existe' } })
          ok('ref que não existe no remoto: recusa com mensagem clara', semRef.includes('"mikoshi/nao-existe" não existe no remoto') && semRef.includes('web') && semRef.includes('não foi aberta'), semRef)
          const repoRuim = await L.chamar('iniciar_atividade', { ...ABRIR, partir_de: { mobile: 'homolog' } })
          ok('repositório que não existe: recusa citando os que podem commitar', repoRuim.includes('"mobile" não existe') && repoRuim.includes('api, web'), repoRuim)
          const soLeitura = await L.chamar('iniciar_atividade', { ...ABRIR, partir_de: { ref: 'homolog' } })
          ok('repositório só leitura: recusa', soLeitura.includes('ref é só leitura'), soLeitura)
          const opcao = await L.chamar('iniciar_atividade', { ...ABRIR, partir_de: { web: '--upload-pack=touch-x' } })
          ok('nome que parece opção do git: recusa antes de buscar', opcao.includes('não é um nome de branch aceitável'), opcao)
          const listaAtividades = existsSync(join(L.lab, 'atividades')) ? readdirSync(join(L.lab, 'atividades')).filter(semOculto) : []
          ok('nenhuma recusa deixou atividade aberta nem clone fora da base', listaAtividades.length === 0 && L.branch('web') === 'homolog' && L.branch('api') === 'homolog')
          const normal = await L.chamar('iniciar_atividade', ABRIR)
          ok('depois das recusas a atividade abre normalmente, sem partir_de', L.atividade().estado === 'spec' && L.atividade().partirDe === undefined, normal)
        } finally {
          L.limpar()
        }
      }

      // (c2) projeto de uma pasta só: o campo não existe
      {
        const um = mkdtempSync(join(tmpdir(), 'mikoshi-um-repo-'))
        mkdirSync(join(um, 'docs', '.IA'), { recursive: true })
        try {
          const s = criarFerramentasArquiteta({ home: um, base: um, projeto: { apelido: 'um', pasta: um }, contratoExecutor: '', contratoRevisor: '', emitir: () => {}, perguntar: async () => ({ texto: '', aprovado: true }), avisar: () => {} })
          const c = async (nome, args = {}) => (await s.instance._registeredTools[nome].handler(args, {})).content[0].text
          const r = await c('iniciar_atividade', { tipo: 'investigacao', porte: 'pequeno', titulo: 'Uma pasta', objetivo: 'partir_de não vale aqui', partir_de: { api: 'x' } })
          ok('uma pasta só: partir_de é recusado', r.includes('partir_de é para projeto com vários repositórios'), r)
        } finally {
          rmSync(um, { recursive: true, force: true })
        }
      }

      // (d) assumir_atividade aceita o mesmo partir_de
      {
        const L = montar()
        try {
          const sha = publicarBranch(L, 'api', 'mikoshi/outra')
          const registro = await L.chamar('registrar_sub_atividade', { titulo: 'Para depois', objetivo: 'uma atividade registrada que espera a vez', motivo: 'apareceu no caminho', entrega_o_pedido: false })
          const slug = registro.match(/assumir_atividade\("([^"]+)"\)/)?.[1]
          const recusa = await L.chamar('assumir_atividade', { slug, tipo: 'investigacao', porte: 'pequeno', partir_de: { api: 'mikoshi/nao-existe' } })
          ok('assumir: ref inexistente recusa e a atividade segue registrada', recusa.includes('não existe no remoto') && L.atividade().estado === 'registrada', recusa)
          const r = await L.chamar('assumir_atividade', { slug, tipo: 'investigacao', porte: 'pequeno', partir_de: { api: 'mikoshi/outra' } })
          ok('assumir: o clone da api vai para a ref e o atividade.json registra', L.atividade().estado === 'spec' && L.g(['rev-parse', 'HEAD'], join(L.proj, 'api')) === sha && JSON.stringify(L.atividade().partirDe) === '{"api":"mikoshi/outra"}', r)
          ok('assumir: o resultado diz que a api está na ref', r.includes('api: no `origin/mikoshi/outra` (partir_de)'), r)
        } finally {
          L.limpar()
        }
      }

      // (d2) clone sujo no repositório do partir_de: aviso, nada mexido, a atividade abre
      {
        const L = montar()
        try {
          publicarBranch(L, 'web', 'mikoshi/anterior')
          writeFileSync(join(web(L), 'README.md'), '# mexido à mão\n')
          const r = await L.chamar('iniciar_atividade', { tipo: 'investigacao', porte: 'pequeno', titulo: 'Sujo', objetivo: 'clone sujo no partir_de', partir_de: { web: 'mikoshi/anterior' } })
          ok('clone sujo: avisa, não troca de ref e não perde a mudança', r.includes('web: 1 arquivo modificado, não coloquei na `origin/mikoshi/anterior`') && L.branch('web') === 'homolog' && readFileSync(join(web(L), 'README.md'), 'utf8') === '# mexido à mão\n' && L.atividade().estado === 'spec', r)
        } finally {
          L.limpar()
        }
      }

      // (e) sub-atividade registrada de uma atividade cuja branch o Jean mergeia: a sugestão de partir_de
      {
        const origemComSub = async (L) => {
          await abrirEPlanejar(L, 'feat/origem')
          await L.chamar('aprovar_plano', APROVAR)
          await mudarEConsolidar(L)
          const registro = await L.chamar('registrar_sub_atividade', { titulo: 'Corrigir comentário', objetivo: 'corrigir um comentário no mesmo arquivo que a origem mexeu', motivo: 'achado do review final', entrega_o_pedido: false })
          const slug = registro.match(/assumir_atividade\("([^"]+)"\)/)?.[1]
          await fasesOk(L)
          L.R.responder = () => ({ texto: 'pode', aprovado: true })
          await L.chamar('concluir_atividade', CONCLUIR)
          return { registro, slug }
        }
        const L = montar({}, AUTONOMO, MERGE_DO_JEAN)
        try {
          const { registro, slug } = await origemComSub(L)
          ok('registrar_sub_atividade: sugere partir_de só para o web (o merge dele é do Jean), com a branch da origem', registro.includes('partir_de: {"web":"feat/origem"}') && !registro.includes('"api"') && registro.includes('Pergunte ao Jean se já mergeou'), registro)
          const spec = readFileSync(join(L.lab, 'atividades', slug, 'SPEC.md'), 'utf8')
          ok('a SPEC da sub-atividade carrega a sugestão', spec.includes('Branch de origem sem merge na base') && spec.includes('`web`: `feat/origem`'), spec)
          ok('o atividade.json da sub-atividade guarda partirDeSugerido', JSON.stringify(JSON.parse(readFileSync(join(L.lab, 'atividades', slug, 'atividade.json'), 'utf8')).partirDeSugerido) === '{"web":"feat/origem"}')
          const assumida = await L.chamar('assumir_atividade', { slug, tipo: 'investigacao', porte: 'pequeno' })
          ok('assumir sem partir_de: avisa que a branch ainda não está na base e diz o remédio', assumida.includes('`feat/origem` AINDA NÃO está em `origin/homolog`') && assumida.includes('assumir_atividade de novo com este mesmo slug'), assumida)
          const shaRemoto = L.g(['--git-dir', join(L.lab, 'remotos', 'web.git'), 'rev-parse', 'feat/origem'], L.lab)
          const de_novo = await L.chamar('assumir_atividade', { slug, tipo: 'investigacao', porte: 'pequeno', partir_de: { web: 'feat/origem' } })
          ok('assumir de novo com partir_de: registra e põe o clone na branch, sem recusar por "já há uma ativa"', de_novo.includes('já estava assumida') && L.g(['rev-parse', 'HEAD'], web(L)) === shaRemoto && JSON.stringify(L.atividade().partirDe) === '{"web":"feat/origem"}', de_novo)
        } finally {
          L.limpar()
        }
      }
      // (e2) o Jean já mergeou: o aviso diz que está na base e não pede partir_de
      {
        const L = montar({}, AUTONOMO, MERGE_DO_JEAN)
        try {
          await abrirEPlanejar(L, 'feat/origem')
          await L.chamar('aprovar_plano', APROVAR)
          await mudarEConsolidar(L)
          const registro = await L.chamar('registrar_sub_atividade', { titulo: 'Corrigir comentário', objetivo: 'corrigir um comentário no mesmo arquivo que a origem mexeu', motivo: 'achado do review final', entrega_o_pedido: false })
          const slug = registro.match(/assumir_atividade\("([^"]+)"\)/)?.[1]
          await fasesOk(L)
          L.R.responder = () => ({ texto: 'pode', aprovado: true })
          await L.chamar('concluir_atividade', CONCLUIR)
          // O Jean mergeia o PR (aqui, fast-forward da base até a branch publicada).
          L.g(['push', 'origin', 'origin/feat/origem:refs/heads/homolog'], web(L))
          const assumida = await L.chamar('assumir_atividade', { slug, tipo: 'investigacao', porte: 'pequeno' })
          ok('Jean já mergeou: o aviso diz que a branch já está na base e não pede partir_de', assumida.includes('`feat/origem` já está dentro de `origin/homolog`') && !assumida.includes('AINDA NÃO'), assumida)
        } finally {
          L.limpar()
        }
      }
      // (e3) nenhuma branch sem merge (nada mexido no web): a sub-atividade nasce sem sugestão
      {
        const L = montar({}, AUTONOMO, MERGE_DO_JEAN)
        try {
          await abrirEPlanejar(L, 'feat/sem-commit')
          await L.chamar('aprovar_plano', APROVAR)
          const registro = await L.chamar('registrar_sub_atividade', { titulo: 'Outra', objetivo: 'achado que não depende da branch desta atividade', motivo: 'apareceu no caminho', entrega_o_pedido: false })
          ok('sem commit na branch: nenhuma sugestão de partir_de', !registro.includes('partir_de'), registro)
        } finally {
          L.limpar()
        }
      }

      // (f) trocar o nome da branch antes do ok do plano, sem cancelar
      {
        const L = montar()
        try {
          await abrirEPlanejar(L, 'feat/nome-antigo')
          const invalido = await L.chamar('definir_fases', { fases: [fase('na api', 'api')], ...PRONTO, branch: 'Nome Errado' })
          ok('renomear: nome inválido recusa antes de gravar o plano', invalido.includes('inválida') && L.atividade().branchPedida === 'feat/nome-antigo', invalido)
          const r = await L.chamar('definir_fases', { fases: [fase('na api', 'api'), fase('no web', 'web')], ...PRONTO, branch: 'feat/nome-novo' })
          ok('renomear em definir_fases: o atividade.json e o resultado têm o nome novo', L.atividade().branchPedida === 'feat/nome-novo' && r.includes('`feat/nome-antigo` → `feat/nome-novo`') && L.atividade().estado === 'aguardando-ok', r)
          const estado = await L.chamar('estado_da_atividade')
          ok('renomear: o estado mostra o nome novo e a atividade não foi cancelada', estado.includes('Branch prevista: `feat/nome-novo`') && !estado.includes('cancelada'), estado)
          const hist = readFileSync(join(L.lab, 'atividades', readdirSync(join(L.lab, 'atividades')).filter(semOculto)[0], 'historico.md'), 'utf8')
          ok('renomear: o histórico registra a troca', hist.includes('`feat/nome-antigo` → `feat/nome-novo`'), hist.slice(-300))
          // O Jean recusa o plano pedindo outro nome: a troca vem junto da nova pergunta.
          let rodada = 0
          L.R.responder = (p) => (p.tipo === 'gate-plano' && ++rodada === 1 ? { texto: 'troque o nome da branch', aprovado: false } : { texto: 'pode ir', aprovado: true })
          const recusado = await L.chamar('aprovar_plano', APROVAR)
          ok('o Jean recusa: a Arquiteta segue com a atividade viva', recusado.includes('NÃO aprovou') && L.atividade().estado === 'aguardando-ok', recusado)
          const gate2 = await L.chamar('aprovar_plano', { ...APROVAR, branch: 'feat/nome-do-jean' })
          const cartao = L.perguntas.filter((p) => p.tipo === 'gate-plano').at(-1)
          ok('renomear em aprovar_plano: o cartão mostra a branch nova', !!cartao?.texto.includes('**Branch da atividade:** `feat/nome-do-jean`'), cartao?.texto)
          ok('aprovar: as branches nascem com o nome novo, e o nome antigo nunca existiu nos clones', L.branch('api') === 'feat/nome-do-jean' && L.branch('web') === 'feat/nome-do-jean' && !L.temBranch('api', 'feat/nome-antigo') && !L.temBranch('api', 'feat/nome-novo') && JSON.stringify(L.atividade().branches) === '{"api":"feat/nome-do-jean","web":"feat/nome-do-jean"}', gate2)
          // Depois do ok: recusa, e nada muda.
          const tarde = await L.chamar('aprovar_plano', { ...APROVAR, branch: 'feat/tarde-demais' })
          const tarde2 = await L.chamar('definir_fases', { fases: [fase('na api', 'api')], ...PRONTO, branch: 'feat/tarde-demais' })
          ok('depois do ok do plano: renomear recusa pelas duas portas', tarde.includes('executando') && tarde2.toLowerCase().includes('plano') && L.atividade().branchPedida === 'feat/nome-do-jean' && L.branch('api') === 'feat/nome-do-jean', `${tarde}\n---\n${tarde2}`)
          ok('depois do ok do plano: a atividade segue executando', L.atividade().estado === 'executando')
        } finally {
          L.limpar()
        }
      }

      // (f2) 20/11 (rodada 13, defeito 2): a conferência da branch antes do cartão do plano lia a atividade de ANTES da troca de nome do próprio `aprovar_plano`
      {
        const L = montar()
        try {
          await abrirEPlanejar(L, 'feat/observacao-do-cliente')
          // a rodada anterior deixou a branch local com um commit que não está na base nem no remoto
          L.g(['checkout', '-q', '-b', 'feat/observacao-do-cliente'], join(L.proj, 'api'))
          writeFileSync(join(L.proj, 'api', 'sobra.txt'), 'sobra\n')
          L.g(['add', '.'], join(L.proj, 'api'))
          L.g(['commit', '-q', '-m', 'sobra da rodada anterior'], join(L.proj, 'api'))
          L.g(['checkout', '-q', 'homolog'], join(L.proj, 'api'))
          const sem = await L.chamar('aprovar_plano', APROVAR)
          ok('f2: sem trocar o nome, a conferência recusa antes do cartão e manda o campo `branch` de aprovar_plano (não iniciar_atividade)', sem.includes('feat/observacao-do-cliente') && sem.includes('campo `branch` de aprovar_plano') && !sem.includes('(iniciar_atividade)') && !L.perguntas.some((p) => p.tipo === 'gate-plano'), sem)
          const comNovo = await L.chamar('aprovar_plano', { ...APROVAR, branch: 'feat/observacao-do-cliente-no-c7' })
          ok('f2: aprovar_plano com `branch` novo confere o nome NOVO (a recusa não cita o antigo) e o cartão sai', !comNovo.includes('já existe neste clone') && L.perguntas.some((p) => p.tipo === 'gate-plano') && L.atividade().branchPedida === 'feat/observacao-do-cliente-no-c7', comNovo)
        } finally {
          L.limpar()
        }
      }

      // (g) a regra do item 4 chega ao executor e está na metodologia, com a mesma frase
      {
        const L = montar()
        try {
          await abrirEPlanejar(L, 'feat/regra')
          await L.chamar('aprovar_plano', APROVAR)
          await L.chamar('executar_fase', { numero: 1, modelo: 'claude-haiku-5' })
          const exec = L.execucoes().at(-1)
          const sistema = Buffer.from(exec?.json?.systemPromptBase64 ?? '', 'base64').toString('utf8')
          ok('executar_fase: o brief do executor traz a regra de rodar os testes de quem usa o contrato', typeof REGRA_CONTRATO_MUDADO === 'string' && sistema.includes('procure quem a usa (grep) e rode também os testes desses usuários; relate'), sistema)
          ok('executar_fase: a instrução da fase não ganhou a regra (ela é do contrato, não do plano)', !!exec?.pedido.startsWith('teste seco: na api') && !exec.pedido.includes('procure quem a usa'), exec?.pedido)
          const metodologia = readFileSync(join(process.cwd(), 'ponte', 'metodologia.md'), 'utf8')
          const contratoDoExecutor = metodologia.slice(metodologia.indexOf('## Contrato do executor'), metodologia.indexOf('## Contrato do revisor'))
          ok('metodologia: a mesma frase está nas regras do executor', contratoDoExecutor.includes(REGRA_CONTRATO_MUDADO), contratoDoExecutor.slice(0, 200))
        } finally {
          L.limpar()
        }
      }

      // (i) assumir_atividade com a "casca" do pedido ("Assuma a atividade registrada X") ativa: a casca fecha como respondida
      {
        const lerJson = (L, pasta, slug) => JSON.parse(readFileSync(join(L.lab, pasta, slug, 'atividade.json'), 'utf8'))
        const L = montar()
        try {
          const registro = await L.chamar('registrar_sub_atividade', { titulo: 'Esperando a vez', objetivo: 'uma atividade registrada que o Jean mandou assumir', motivo: 'apareceu no caminho', entrega_o_pedido: false })
          const slug = registro.match(/assumir_atividade\("([^"]+)"\)/)?.[1]
          const casca = 'rein-2026-10-24-assuma-a-atividade'
          const dir = join(L.lab, 'atividades', casca)
          mkdirSync(dir, { recursive: true })
          writeFileSync(join(dir, 'atividade.json'), JSON.stringify({ apelido: 'rein', slug: casca, titulo: 'Assuma a atividade registrada', objetivo: 'Assuma a atividade registrada X', estado: 'recebida', fases: [], criadaEm: new Date().toISOString(), custoFasesUsd: 0, pasta: dir }))
          writeFileSync(join(dir, 'historico.md'), '# casca\n')
          const errado = await L.chamar('assumir_atividade', { slug: 'rein-nao-existe', tipo: 'investigacao', porte: 'pequeno' })
          ok('assumir um slug que não existe não fecha a casca', errado.includes('já existe uma atividade ativa') && lerJson(L, 'atividades', casca).estado === 'recebida', errado)
          const r = await L.chamar('assumir_atividade', { slug, tipo: 'investigacao', porte: 'pequeno' })
          const fechada = existsSync(join(L.lab, 'backlog', casca)) ? lerJson(L, 'backlog', casca) : null
          ok('assumir com a casca ativa: ela fecha como concluída e respondida, no backlog', !!fechada && fechada.estado === 'concluida' && fechada.respondida === true && !!fechada.concluidaEm && !existsSync(dir), r)
          ok('assumir com a casca ativa: o histórico da casca diz por que fechou', !!fechada && readFileSync(join(L.lab, 'backlog', casca, 'historico.md'), 'utf8').includes(`assumiu a atividade registrada \`${slug}\``))
          ok('assumir com a casca ativa: a registrada fica ativa, em spec', r.includes('assumida (estado: spec)') && lerJson(L, 'atividades', slug).estado === 'spec', r)
        } finally {
          L.limpar()
        }
        // outra ativa que NÃO é casca: continua recusando, e nada é fechado
        const M = montar()
        try {
          await M.chamar('iniciar_atividade', { tipo: 'investigacao', porte: 'pequeno', titulo: 'Trabalho de verdade', objetivo: 'uma atividade em curso que não é casca' })
          const ativa = readdirSync(join(M.lab, 'atividades')).filter(semOculto)[0]
          const registro = await M.chamar('registrar_sub_atividade', { titulo: 'Fila', objetivo: 'uma sub-atividade esperando a vez', motivo: 'apareceu no caminho', entrega_o_pedido: false })
          const slug = registro.match(/assumir_atividade\("([^"]+)"\)/)?.[1]
          const r = await M.chamar('assumir_atividade', { slug, tipo: 'investigacao', porte: 'pequeno' })
          ok('assumir com outra ativa que não é casca: recusa', r.includes('já existe uma atividade ativa') && lerJson(M, 'atividades', ativa).estado === 'spec' && lerJson(M, 'atividades', slug).estado === 'registrada', r)
        } finally {
          M.limpar()
        }
      }

      // (h) a descrição da ferramenta não promete "a base é a branch atual do clone" para projeto com vários repositórios
      {
        const home = mkdtempSync(join(tmpdir(), 'mikoshi-descricao-'))
        try {
          const s = criarFerramentasArquiteta({ home, base: home, projeto: { apelido: 'rein', pasta: home }, contratoExecutor: '', contratoRevisor: '', emitir: () => {}, perguntar: async () => ({ texto: '', aprovado: true }), avisar: () => {} })
          const t = s.instance._registeredTools.iniciar_atividade
          const amb = t.inputSchema.shape.ambiente.description
          ok('iniciar_atividade: a descrição geral diz que, com vários repositórios, a branch nasce de origin/<base>', t.description.includes('VÁRIOS repositórios') && t.description.includes('origin/<base>') && !t.description.includes('em vez de partir de onde o clone estiver'), t.description.slice(-500))
          ok('iniciar_atividade: "ambiente" limita a branch atual do clone ao projeto de uma pasta só', amb.includes('em projeto de uma pasta só') && amb.includes('nunca da branch atual do clone'), amb)
          ok('iniciar_atividade e assumir_atividade expõem partir_de', !!t.inputSchema.shape.partir_de && !!s.instance._registeredTools.assumir_atividade.inputSchema.shape.partir_de)
        } finally {
          rmSync(home, { recursive: true, force: true })
        }
      }
    }
  }
} finally {
  rmSync(raiz, { recursive: true, force: true })
}

console.log(`\n${total - falhas}/${total} ok`)
process.exit(falhas ? 1 : 0)
