#!/usr/bin/env node
/**
 * `npm run test:multi-repo` — projeto com vários repositórios (docs/PLANO-MULTI-REPO.md).
 *
 * Fase 1: a ponte CONHECE os repositórios — valida a lista que vem no pedido,
 * põe no prompt e no `estado_da_atividade` — e um projeto de uma pasta só fica
 * exatamente como antes. Pela porta que a VPS usa: o `arquiteta.bundle.mjs`.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFileSync, execSync } from 'node:child_process'

if (!process.env.ARQUITETA_BUNDLE) execSync('npm run --silent build:ponte:arquiteta', { stdio: 'inherit' })
const BUNDLE = process.env.ARQUITETA_BUNDLE ?? join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')
const { validarRepositorios, ehMultiRepo, blocoRepositorios, resumoRepositorios, repositorioDe, criarFerramentasArquiteta } = await import(pathToFileURL(BUNDLE).href)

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
  ok('lista inválida: avisa', p3.eventos.some((e) => e.event === 'aviso' && e.tipo === 'repositorios-invalidos'), JSON.stringify(p3.eventos.slice(0, 3)))
  ok('lista inválida: segue como projeto de uma pasta só', p3.prompt === 'CONTRATO' && p3.projetoRecebido?.repositorios === undefined)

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
      lista.push({ nome, pasta: p, branchBase: 'homolog' })
    }
    const projMulti = { apelido: 'rein', pasta: proj, repositorios: lista }
    const servidor = criarFerramentasArquiteta({ home: lab, base, projeto: projMulti, contratoExecutor: '', contratoRevisor: '', emitir: () => {}, perguntar: async () => ({ texto: 'pode ir', aprovado: true }), avisar: () => {} })
    const chamar = async (nome, args = {}) => (await servidor.instance._registeredTools[nome].handler(args, {})).content[0].text
    const atividadeEm = (estado) => JSON.parse(readFileSync(join(lab, 'atividades', readdirSync(join(lab, 'atividades'))[0], 'atividade.json'), 'utf8')).estado === estado
    // Os comandos de teste rodam por /bin/sh (como na VPS): no Windows, só o que não depende disso.
    const temSh = process.platform !== 'win32'
    const PRONTO = { teste_final: 'as duas fases rodaram cada uma no seu repositório', criterios_aceite: 'nada de comando git na pasta do projeto' }
    const fase = (nome, repositorio, teste = 'nada a testar, é teste seco') => ({ nome, instrucao: `teste seco: ${nome}`, teste, depende: [], ...(repositorio !== undefined ? { repositorio } : {}) })
    try {
      await chamar('iniciar_atividade', { titulo: 'Duas pontas', objetivo: 'provar a fase 2 sem modelo' })
      const semRepo = await chamar('definir_fases', { fases: [fase('sem repo')], ...PRONTO })
      ok('definir_fases: fase sem repositório é recusada', semRepo.includes('diga em qual'), semRepo)
      const repoErrado = await chamar('definir_fases', { fases: [fase('errado', 'mobile')], ...PRONTO })
      ok('definir_fases: repositório inexistente é recusado, com a lista', repoErrado.includes('"mobile" não existe') && repoErrado.includes('api, web'), repoErrado)
      await chamar('definir_fases', { fases: [fase('na api', 'api', 'roda `node conferir.mjs --so-da-api`'), fase('no web', 'web')], ...PRONTO })
      const plano = readFileSync(join(lab, 'atividades', readdirSync(join(lab, 'atividades'))[0], 'PLAN.md'), 'utf8')
      ok('PLAN.md mostra o repositório de cada fase', plano.includes('repositório `api`') && plano.includes('repositório `web`'), plano.slice(0, 400))
      const aprov = await chamar('aprovar_plano', { resumo: 'duas fases de teste seco, uma em cada repositório', decisoes: 'nenhuma decisão: é teste seco' })
      ok('aprovar_plano: aprova sem git na pasta do projeto (sem ambiente, nenhuma branch nasce)', !atividadeEm('aguardando-ok'), aprov.slice(0, 300))

      const paralelo = await chamar('executar_fases', { numeros: [1, 2] })
      ok('executar_fases: recusado em projeto com vários repositórios', paralelo.includes('uma de cada vez'), paralelo)

      const r1 = await chamar('executar_fase', { numero: 1, modelo: 'claude-haiku-5' })
      const marca = join(lista[0].pasta, 'fase-cwd.txt')
      ok('executar_fase: o executor roda dentro do repositório da fase', existsSync(marca) && readFileSync(marca, 'utf8').startsWith(lista[0].pasta), existsSync(marca) ? readFileSync(marca, 'utf8') : 'não rodou')
      ok('executar_fase: e não na pasta do projeto', !existsSync(join(proj, 'fase-cwd.txt')))
      ok('executar_fase: recebe a base do repositório', existsSync(marca) && readFileSync(marca, 'utf8').endsWith('|homolog'))
      if (temSh) ok('executar_fase: o teste da fase roda no repositório, com o comando do ambientes.json dele', r1.includes(`teste rodou em ${lista[0].pasta}`), r1.slice(0, 600))

      const obsWeb = await chamar('observar_projeto', { comando: 'git status --short', repositorio: 'web' })
      ok('observar_projeto: roda git dentro do repositório pedido', !obsWeb.toLowerCase().includes('not a git repository'), obsWeb)
      const obsTeste = await chamar('observar_projeto', { comando: 'node conferir.mjs --so-da-api', repositorio: 'api' })
      if (temSh) ok('observar_projeto: aceita o comando de teste do ambientes.json do repositório', obsTeste.includes(`teste rodou em ${lista[0].pasta}`), obsTeste)
      const obsNaoAceito = await chamar('observar_projeto', { comando: 'node conferir.mjs --so-da-api', repositorio: 'web' })
      ok('observar_projeto: o comando de teste de um repositório não vale no outro', obsNaoAceito.startsWith('Recusado'), obsNaoAceito)
      if (!temSh) console.log('  · (Windows: as verificações que rodam comando de teste por /bin/sh valem só no Linux/VPS)')
      const obsErrado = await chamar('observar_projeto', { comando: 'ls', repositorio: 'mobile' })
      ok('observar_projeto: repositório inexistente é recusado', obsErrado.includes('"mobile" não existe'), obsErrado)
    } finally {
      rmSync(lab, { recursive: true, force: true })
    }

    // Projeto de uma pasta só: o campo não existe para ele.
    const um = mkdtempSync(join(tmpdir(), 'mikoshi-um-repo-'))
    mkdirSync(join(um, 'docs', '.IA'), { recursive: true })
    try {
      const s = criarFerramentasArquiteta({ home: um, base: um, projeto: { apelido: 'um', pasta: um }, contratoExecutor: '', contratoRevisor: '', emitir: () => {}, perguntar: async () => ({ texto: '', aprovado: true }), avisar: () => {} })
      const c = async (nome, args = {}) => (await s.instance._registeredTools[nome].handler(args, {})).content[0].text
      await c('iniciar_atividade', { titulo: 'Uma pasta', objetivo: 'o caminho de sempre' })
      const r = await c('definir_fases', { fases: [fase('com repo', 'api')], ...PRONTO })
      ok('projeto de uma pasta só: "repositorio" é recusado', r.includes('tem uma pasta só'), r)
      const r2 = await c('definir_fases', { fases: [fase('sem repo')], ...PRONTO })
      ok('projeto de uma pasta só: sem o campo, como sempre', !r2.toLowerCase().includes('repositório'), r2.slice(0, 200))
      const o = await c('observar_projeto', { comando: 'ls', repositorio: 'api' })
      ok('projeto de uma pasta só: observar com repositório é recusado', o.includes('tem uma pasta só'), o)
    } finally {
      rmSync(um, { recursive: true, force: true })
    }
  }
} finally {
  rmSync(raiz, { recursive: true, force: true })
}

console.log(`\n${total - falhas}/${total} ok`)
process.exit(falhas ? 1 : 0)
