#!/usr/bin/env node
// "/por-conta" no notebook. O notebook não tem (nem pode ter) a credencial do git do cliente: tudo que vem ou vai
// passa pela VPS. Regra que manda em todo o arquivo: a verdade do cliente é o refs/remotes/origin/* da VPS (as
// branches locais dos clones de lá podem estar atrasadas), e arquivo protegido nunca pode existir numa árvore daqui.

import { spawn, spawnSync } from 'node:child_process'
import {
  appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync,
  writeFileSync
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

const RAIZ_REAL = '/home/jean/projetos'
const PUSH_PROIBIDO = 'nao-use-git-push--use-o-comando-enviar'
const PECAS = '/home/jean/mikoshi-ponte'

class Erro extends Error {
  constructor (mensagem, codigo = 1) { super(mensagem); this.codigo = codigo }
}
const avisos = []
const avisar = (t) => { avisos.push(t); console.log(`aviso: ${t}`) }
const dizer = (t) => console.log(t)

// ---------------------------------------------------------------- ambiente

const VPS = process.env.POR_CONTA_VPS || 'mikoshi'
const LOCAL = VPS === 'local'
// O modo de teste exige as duas variáveis juntas, e fora dele elas são recusadas: assim nenhuma sobra de ambiente
// troca, sem ninguém ver, a configuração ou a raiz do caminho real.
const CONFIG_TESTE = process.env.POR_CONTA_CONFIG_TESTE
const RAIZ_VPS_TESTE = process.env.POR_CONTA_RAIZ_VPS_TESTE
const RAIZ_VPS = LOCAL ? resolve(RAIZ_VPS_TESTE || '/nao-definida') : RAIZ_REAL
const RAIZ = resolve(process.env.POR_CONTA_RAIZ || RAIZ_REAL)
// A ponte da VPS, irmã da raiz dos projetos, como as tasks. No teste não há padrão: sem a variável, fica vazia e a
// declaração do envio vira aviso, em vez de procurar uma ponte que o teste não montou.
const PONTE_TESTE = process.env.POR_CONTA_PONTE_TESTE
const PONTE_VPS = LOCAL ? (PONTE_TESTE ? resolve(PONTE_TESTE) : '') : join(dirname(RAIZ_VPS), 'mikoshi-ponte')
// Irmãs das raízes de projetos, sem variável própria: no caminho real os caminhos ficam iguais nas duas máquinas, e
// os que as ferramentas da Mikoshi citam valem também aqui.
const TASKS_VPS = join(dirname(RAIZ_VPS), 'tasks')
const TASKS = join(dirname(RAIZ), 'tasks')
const TASKS_REAL = join(dirname(RAIZ_REAL), 'tasks')

function conferirAmbiente () {
  if (!/^[A-Za-z0-9][A-Za-z0-9._@-]*$/.test(VPS)) throw new Erro('POR_CONTA_VPS inválido; use o alias ssh (padrão "mikoshi")')
  if (LOCAL) {
    if (!CONFIG_TESTE || !RAIZ_VPS_TESTE) throw new Erro('POR_CONTA_VPS=local é só para teste e exige POR_CONTA_CONFIG_TESTE e POR_CONTA_RAIZ_VPS_TESTE')
    const perto = (a, b) => a === b || a.startsWith(`${b}/`)
    if (perto(RAIZ_VPS, RAIZ_REAL) || perto(RAIZ, RAIZ_REAL) || perto(RAIZ, RAIZ_VPS) || perto(RAIZ_VPS, RAIZ)) {
      throw new Erro('no modo de teste, a raiz local e a "da VPS" têm de ser pastas separadas e fora de /home/jean/projetos')
    }
    // O devolver apaga a cópia local dos anexos: com as duas raízes de tasks no mesmo lugar, apagaria o "original".
    if (perto(TASKS, TASKS_VPS) || perto(TASKS_VPS, TASKS) || perto(TASKS, TASKS_REAL) || perto(TASKS_VPS, TASKS_REAL)) {
      throw new Erro('no modo de teste, as raízes local e "da VPS" têm de ficar em pastas-mãe diferentes, para as tasks não se misturarem')
    }
  } else if (CONFIG_TESTE || RAIZ_VPS_TESTE || PONTE_TESTE) {
    throw new Erro('POR_CONTA_CONFIG_TESTE, POR_CONTA_RAIZ_VPS_TESTE e POR_CONTA_PONTE_TESTE só valem com POR_CONTA_VPS=local; tire-as do ambiente')
  }
}

// ---------------------------------------------------------------- validação

const validar = (valor, regex, nome) => {
  if (typeof valor !== 'string' || !regex.test(valor)) throw new Erro(`${nome} inválido ou ausente; veja --ajuda`)
  return valor
}
const vApelido = (v) => validar(v, /^[a-z0-9][a-z0-9-]*$/, 'apelido')
// O número do card, ou o id de uma task (T1, P12, 22143.1: o formato de `ponte/tasks.mjs`): projeto sem Azure só tem a task. Vira nome de
// pasta (apoio-<card>), e o formato não deixa passar barra nem "..".
const CARD = String.raw`(?:\d{1,9}|(?:[TP][1-9]\d{0,4}|[1-9]\d{2,8})(?:\.[1-9]\d{0,2})?)`
const vCard = (v) => validar(v, new RegExp(`^${CARD}$`), 'card')
const ehNumero = (card) => /^\d+$/.test(card)
// Nos comandos da ponte o número vai como número; o id de task, como texto.
const noJson = (card) => ehNumero(card) ? Number(card) : card
// O card como palavra inteira no nome do arquivo: T1 não pode levar o arquivo do T10, nem o card 3 o de 2023.
const citaOCard = (nome, card) => new RegExp(`(?<![\\p{L}\\p{N}])${card.replace(/\./g, '\\.')}(?![\\p{L}\\p{N}])`, 'u').test(nome)
const vRepo = (v) => validar(v, /^[A-Za-z0-9][A-Za-z0-9._-]*$/, 'repositório')
const vBranch = (v, nome = 'branch') => {
  validar(v, /^[A-Za-z0-9][A-Za-z0-9._/-]*$/, nome)
  if (v.includes('..') || v.includes('//') || v.endsWith('/') || v.endsWith('.lock')) throw new Erro(`${nome} inválido; veja --ajuda`)
  return v
}

// A configuração vem de fora: um caminho dela é usado em rsync --delete e em apagar arquivo, então passa pelo mesmo crivo.
function vPasta (p) {
  if (typeof p !== 'string' || !p.startsWith(`${RAIZ_VPS}/`) || resolve(p) !== p || /[\n\r\0]/.test(p)) {
    throw new Erro('a configuração traz uma pasta de repositório fora da raiz de projetos; confira o cadastro na Mikoshi')
  }
  return p
}
function vProtegido (p) {
  const q = String(p).replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/\/+$/, '')
  if (!q || q.startsWith('/') || /[\n\r\0]/.test(q) || q.split('/').some((s) => s === '..' || s === '.' || s === '')) {
    throw new Erro('a configuração traz um caminho protegido inválido; confira o cadastro na Mikoshi')
  }
  return q
}

const paraLocal = (caminhoVps) => RAIZ + caminhoVps.slice(RAIZ_VPS.length)

// ---------------------------------------------------------------- processos

// Tudo que vai para o shell remoto passa por aqui: o ssh junta os argumentos numa linha só, interpretada lá.
const aspas = (v) => `'${String(v).replace(/'/g, "'\\''")}'`
const linhaRemota = (args) => args.map(aspas).join(' ')

// GIT_DIR e companhia herdados (ex.: chamada de dentro de um hook) venceriam o -C e mexeriam no repositório errado.
const ENV = { ...process.env, GIT_TERMINAL_PROMPT: '0' }
for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY']) delete ENV[k]

const segredos = []
// Mensagem de erro de git pode carregar e-mail, identidade ou usuário numa URL.
function limpar (texto) {
  let t = String(texto || '')
  for (const s of segredos) if (s) t = t.split(s).join('***')
  return t.replace(/https?:\/\/[^\s/@]+@/g, 'https://').replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '***')
}
const resumoDoErro = (r) => limpar(r.stderr || r.stdout || r.error?.message).split('\n').map((l) => l.trim()).filter(Boolean).slice(-4).join(' | ')

function rodar (cmd, args, { entrada, aceitaFalha = false, oQue, prazo = 15 * 60_000 } = {}) {
  const r = spawnSync(cmd, args, { env: ENV, input: entrada, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: prazo })
  if (r.error) r.status = r.status ?? 127
  if (r.status !== 0 && !aceitaFalha) throw new Erro(`${oQue || `${cmd} falhou`}: ${resumoDoErro(r)}`)
  return r
}
const git = (pasta, args, opcoes) => rodar('git', ['-C', pasta, ...args], opcoes)
const gitTexto = (pasta, args, opcoes) => git(pasta, args, opcoes).stdout.trim()

function remoto (args, opcoes) {
  const linha = linhaRemota(args)
  const r = LOCAL
    ? rodar('sh', ['-c', linha], { ...opcoes, aceitaFalha: true })
    : rodar('ssh', ['-o', 'BatchMode=yes', VPS, linha], { ...opcoes, aceitaFalha: true })
  // 255 é o ssh que não chegou lá; sem separar, "não existe na VPS" e "VPS fora" dariam no mesmo.
  if (!LOCAL && r.status === 255) throw new Erro(`não consegui falar com a VPS (ssh ${VPS}); confira a rede e tente de novo`)
  if (r.status !== 0 && !opcoes?.aceitaFalha) throw new Erro(`${opcoes?.oQue || 'comando na VPS falhou'}: ${resumoDoErro(r)}`)
  return r
}
const gitVps = (pasta, args, opcoes) => remoto(['git', '-C', pasta, ...args], opcoes)
const existeNaVps = (teste, caminho) => remoto(['test', teste, caminho], { aceitaFalha: true }).status === 0
const temOriginNaVps = (pasta) => gitVps(pasta, ['remote'], { oQue: `não li o clone ${pasta} na VPS` }).stdout.split('\n').includes('origin')

const urlDa = (caminho) => LOCAL ? caminho : `${VPS}:${caminho}`
// Os caminhos remotos só têm o que os crivos acima deixam passar; o rsync 3.2.4+ ainda protege os argumentos.
const rsync = (args, opcoes) => rodar('rsync', args, { oQue: 'rsync falhou', ...opcoes })
// O padrão de exclude do rsync só trata barra invertida como escape quando há curinga no padrão.
const literalRsync = (p) => /[*?[]/.test(p) ? p.replace(/[\\*?[\]]/g, '\\$&') : p
const listaNula = (texto) => texto.split('\0').filter(Boolean)

// ---------------------------------------------------------------- configuração

function configPeloMcp (apelido) {
  return new Promise((ok, falha) => {
    const filho = spawn('ssh', ['-o', 'BatchMode=yes', VPS, `MIKOSHI_VIA_SSH=mikoshi node --no-warnings mikoshi-ponte/mcp-da-mikoshi.mjs`], { stdio: ['pipe', 'pipe', 'ignore'] })
    const mandar = (o) => filho.stdin.write(`${JSON.stringify(o)}\n`)
    let resto = ''
    let pronto = false
    const relogio = setTimeout(() => fim(new Erro('a Mikoshi não respondeu em 120 s; tente de novo')), 120_000)
    function fim (erro, valor) {
      if (pronto) return
      pronto = true
      clearTimeout(relogio)
      filho.kill()
      erro ? falha(erro) : ok(valor)
    }
    filho.on('error', () => fim(new Erro('não consegui iniciar o ssh')))
    filho.on('close', () => fim(new Erro(`a conversa com a Mikoshi caiu; confira "ssh ${VPS}"`)))
    filho.stdin.on('error', () => {})
    filho.stdout.setEncoding('utf8')
    filho.stdout.on('data', (d) => {
      resto += d
      let i
      while ((i = resto.indexOf('\n')) >= 0) {
        const linha = resto.slice(0, i).trim()
        resto = resto.slice(i + 1)
        let m
        try { m = JSON.parse(linha) } catch { continue }
        if (m.id === 1) {
          mandar({ jsonrpc: '2.0', method: 'notifications/initialized' })
          mandar({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'configuracao_do_projeto', arguments: { projeto: apelido } } })
        } else if (m.id === 2) {
          const texto = m.result?.content?.[0]?.text
          if (m.error || m.result?.isError || !texto) return fim(new Erro(`a Mikoshi recusou o projeto "${apelido}": ${limpar(texto || m.error?.message).slice(0, 200)}`))
          try { fim(null, JSON.parse(texto)) } catch { fim(new Erro('a configuração veio ilegível')) }
        }
      }
    })
    mandar({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'por-conta', version: '1' } } })
  })
}

// Devolve { identidade, repositorios, pastaDoProjeto, projetoERepo } já validado.
async function configuracao (apelido) {
  let bruta
  if (LOCAL) {
    bruta = JSON.parse(readFileSync(CONFIG_TESTE, 'utf8'))
    if (bruta.projeto !== apelido) throw new Erro(`a configuração de teste não é do projeto "${apelido}"`)
  } else bruta = await configPeloMcp(apelido)

  const identidade = bruta.git?.identidadeDosCommits
  if (identidade) segredos.push(identidade.nome, identidade.email)
  const pastaDoProjeto = `${RAIZ_VPS}/${apelido}`

  // Projeto de pasta única: a Mikoshi devolve o repositório deduzido (`deduzido`). Sem a base declarada ele não serve, e vale a reserva abaixo.
  let repositorios = (bruta.repositorios || []).filter((r) => !(r.deduzido && !r.branchBase)).map((r) => ({
    nome: vRepo(r.nome),
    pasta: vPasta(r.pasta),
    base: vBranch(r.branchBase, `branch base de ${r.nome}`),
    somenteLeitura: r.somenteLeitura === true,
    protegidos: (r.naoLerNemCitar || []).map(vProtegido),
    estado: r.estado
  }))

  if (!repositorios.length) {
    if (!existeNaVps('-e', `${pastaDoProjeto}/.git`)) throw new Erro(`"${apelido}" não tem repositório na configuração nem na raiz do projeto na VPS; cadastre na Mikoshi`)
    // A base deduzida fica gravada no clone: se o clone da VPS trocar de branch depois, a cópia e o envio não mudam de alvo.
    const local = paraLocal(pastaDoProjeto)
    let base = existsSync(join(local, '.git')) ? gitTexto(local, ['config', '--local', '--get', 'porconta.base'], { aceitaFalha: true }) : ''
    if (!base) {
      base = gitVps(pastaDoProjeto, ['branch', '--show-current']).stdout.trim()
      if (!base) throw new Erro('o clone da VPS está sem branch atual (HEAD solto); não dá para deduzir a base')
    }
    avisar(`base de "${apelido}" deduzida do clone da VPS: ${vBranch(base, 'base deduzida')}`)
    repositorios = [{ nome: apelido, pasta: pastaDoProjeto, base, somenteLeitura: false, protegidos: [], deduzida: true }]
  }
  const projetoERepo = repositorios.some((r) => r.pasta === pastaDoProjeto) || existeNaVps('-e', `${pastaDoProjeto}/.git`)
  return { identidade, repositorios, pastaDoProjeto, projetoERepo }
}

const acharRepo = (cfg, nome) => {
  const r = cfg.repositorios.find((x) => x.nome === nome)
  if (!r) throw new Erro(`repositório "${nome}" não é deste projeto; há: ${cfg.repositorios.map((x) => x.nome).join(', ')}`)
  return r
}
const cloneExigido = (repo) => {
  const local = paraLocal(repo.pasta)
  if (!existsSync(join(local, '.git'))) throw new Erro(`não há clone em ${local}; rode "trazer" antes`)
  return local
}

// Onde a pasta do projeto É o repositório, apoio-<card> cai dentro do clone DA VPS e sujaria o status dele: a linha entra no exclude antes.
function excluirApoioNaVps (cfg) {
  if (!cfg.projetoERepo) return
  const pasta = cfg.pastaDoProjeto
  const arquivo = resolve(pasta, gitVps(pasta, ['rev-parse', '--git-path', 'info/exclude']).stdout.trim())
  const atual = remoto(['cat', arquivo], { aceitaFalha: true })
  const texto = atual.status === 0 ? atual.stdout : ''
  if (texto.split('\n').some((l) => l.replace(/\r$/, '') === '/apoio-*/')) return
  const linha = `${texto && !texto.endsWith('\n') ? '\n' : ''}/apoio-*/\n`
  // Só acrescenta: as outras linhas são de quem cuida do clone.
  remoto(['sh', '-c', 'mkdir -p "$(dirname "$1")" && cat >> "$1"', 'sh', arquivo], { entrada: linha, oQue: 'não ajustei o info/exclude do clone da VPS' })
}

// ---------------------------------------------------------------- git local

function ajustar (pasta, chave, valor) {
  if (git(pasta, ['config', '--local', '--get-all', chave], { aceitaFalha: true }).stdout.replace(/\n$/, '') === valor) return
  git(pasta, ['config', '--local', '--replace-all', chave, valor], { oQue: `não gravei ${chave} no clone` })
}

// lstat: um link quebrado com o nome do protegido também conta como presente.
const existe = (caminho) => { try { lstatSync(caminho); return true } catch { return false } }
const presentes = (arvore, protegidos) => protegidos.filter((p) => existe(join(arvore, p)))

function expulsarProtegidos (arvore, protegidos) {
  const achados = presentes(arvore, protegidos)
  if (!achados.length) return
  for (const p of achados) rmSync(join(arvore, p), { recursive: true, force: true })
  throw new Erro(`protegido apareceu na árvore ${arvore} e foi apagado (${achados.join(', ')}); confira o sparse-checkout antes de continuar`)
}

const padroesDoSparse = (protegidos) => ['/*', ...protegidos.map((p) => `!/${p.replace(/[\\*?[\]]/g, '\\$&')}`)]

// Modo não-cone porque o que se quer é "tudo menos estes arquivos"; o cone só sabe escolher pastas.
function garantirSparse (arvore, protegidos) {
  if (!protegidos.length) return false
  const quero = padroesDoSparse(protegidos)
  const ligado = gitTexto(arvore, ['config', '--get', 'core.sparseCheckout'], { aceitaFalha: true }) === 'true'
  if (ligado && git(arvore, ['sparse-checkout', 'list'], { aceitaFalha: true }).stdout === `${quero.join('\n')}\n`) return false
  git(arvore, ['sparse-checkout', 'set', '--no-cone', '--stdin'], { entrada: `${quero.join('\n')}\n`, oQue: 'não liguei o sparse-checkout' })
  return true
}

function arquivoDoGit (pasta, nome) {
  return resolve(pasta, gitTexto(pasta, ['rev-parse', '--git-path', nome]))
}

// ---------------------------------------------------------------- memoria

function memoria (alvo) {
  if (alvo !== 'geral') vApelido(alvo)
  const sufixo = alvo === 'geral' ? '' : `-${alvo}`
  const caminho = join(homedir(), '.claude', 'projects', `-home-jean-projetos${sufixo}`, 'memory')
  const montado = rodar('mountpoint', ['-q', caminho], { aceitaFalha: true }).status === 0
  const indice = existsSync(join(caminho, 'MEMORY.md'))
  dizer(`memória ${alvo}: ${caminho} | ${montado ? 'montada' : 'NÃO montada'} | MEMORY.md ${indice ? 'presente' : 'ausente'}`)
  return montado
}

// ---------------------------------------------------------------- anexos do card

// Ficam fora da pasta do projeto: o retrato do card em texto e os arquivos que o cliente anexou a ele.
function doAzure (apelido, card) {
  const relRetrato = [apelido, 'referencia-do-azure', `${card}.md`]
  const relAnexos = [apelido, 'referencia-do-azure', 'anexos', card]
  return {
    relRetrato,
    relAnexos,
    retratoVps: join(TASKS_VPS, ...relRetrato),
    anexosVps: join(TASKS_VPS, ...relAnexos),
    retrato: join(TASKS, ...relRetrato),
    anexos: join(TASKS, ...relAnexos)
  }
}

// Antes de apagar (aqui ou pelo --delete): um link no meio do caminho levaria a remoção para fora da cópia, até para
// uma montagem ou pasta com os originais. Por isso o caminho real tem de ser exatamente o montado.
function conferirCopiaLocal (caminho, rel) {
  const final = resolve(caminho)
  let ok = final.startsWith(`${TASKS}/`) && final.endsWith(`/${rel.slice(1).join('/')}`)
  if (ok) {
    try { ok = realpathSync(final) === join(realpathSync(TASKS), ...rel) } catch { ok = false }
  }
  if (!ok) throw new Erro(`${final} não é a cópia local esperada dos anexos (há um link no caminho?); não apaguei nada`)
}

const contarAnexos = (pasta) => listaNula(remoto(['find', pasta, '-type', 'f', '-printf', '%f\\0'], { oQue: 'não li os anexos do card na VPS' }).stdout).length

function trazerAnexos (apelido, card) {
  const c = doAzure(apelido, card)
  const temRetrato = existeNaVps('-f', c.retratoVps)
  if (temRetrato) {
    mkdirSync(dirname(c.retrato), { recursive: true })
    rsync(['-a', urlDa(c.retratoVps), c.retrato])
  }
  let quantos = null
  if (existeNaVps('-d', c.anexosVps)) {
    mkdirSync(c.anexos, { recursive: true })
    conferirCopiaLocal(c.anexos, c.relAnexos)
    // Espelho com --delete: é cópia de leitura, e o que vale é o que está na VPS.
    rsync(['-a', '--delete', `${urlDa(c.anexosVps)}/`, `${c.anexos}/`])
    quantos = contarAnexos(c.anexosVps)
  }
  return { temRetrato, quantos, retrato: c.retrato, anexos: c.anexos }
}

// Os anexos podem ter dado real de cliente: não ficam no notebook depois que o trabalho fecha. Só o lado daqui.
function copiaLocalDosAnexos (apelido, card) {
  const c = doAzure(apelido, card)
  return [[c.anexos, c.relAnexos], [c.retrato, c.relRetrato]].filter(([caminho]) => existe(caminho))
}

function apagarCopiaDosAnexos (copias) {
  // Confere todos antes de apagar o primeiro: um caminho estranho não pode deixar a limpeza pela metade.
  for (const [caminho, rel] of copias) conferirCopiaLocal(caminho, rel)
  for (const [caminho] of copias) rmSync(caminho, { recursive: true, force: true })
}

// ---------------------------------------------------------------- trazer

// `skills`: o DKT guarda fora do git o padrão técnico e o checklist de review dele (`skills/dev-dkt`, `skills/code-review-dkt`), e o
// `CLAUDE.md` do projeto manda lê-los antes de escrever código. Só o que NÃO é rastreado vem por aqui; skill versionada vem pelo git.
function caminhosDeConhecimento (pasta) {
  return listaNula(gitVps(pasta, ['ls-files', '-z', '--others', '--directory', '--', 'docs', '.IA', 'skills', 'CLAUDE.md', 'AGENTS.md'], { oQue: `não listei o conhecimento de ${pasta}` }).stdout)
    .filter((c) => !c.startsWith('/') && !c.split('/').includes('..'))
}

function trazerConhecimento (repo, local) {
  let trazidos = 0
  for (const caminho of caminhosDeConhecimento(repo.pasta)) {
    const ehPasta = caminho.endsWith('/')
    const limpo = caminho.replace(/\/$/, '')
    if (repo.protegidos.some((p) => limpo === p || limpo.startsWith(`${p}/`))) continue
    // A árvore da VPS pode estar num commit velho: o que AQUI é rastreado vem do git, nunca do rsync (nem é apagado por ele).
    const rastreados = listaNula(git(local, ['ls-files', '-z', '--', `:(literal)${limpo}`]).stdout)
    if (!ehPasta && rastreados.length) continue
    mkdirSync(dirname(join(local, limpo)), { recursive: true })
    if (ehPasta) {
      const fora = [...repo.protegidos, ...rastreados]
        .filter((p) => p.startsWith(caminho))
        .map((p) => `--exclude=/${literalRsync(p.slice(caminho.length))}`)
      rsync(['-a', '--delete', '--exclude=.git', ...fora, `${urlDa(`${repo.pasta}/${limpo}`)}/`, `${join(local, limpo)}/`])
    } else rsync(['-a', urlDa(`${repo.pasta}/${limpo}`), join(local, limpo)])
    trazidos++
  }
  return trazidos
}

function prepararClone (repo, identidade) {
  const local = paraLocal(repo.pasta)
  const temOrigin = temOriginNaVps(repo.pasta)
  if (temOrigin) {
    const r = gitVps(repo.pasta, ['fetch', 'origin'], { aceitaFalha: true })
    if (r.status !== 0) avisar(`${repo.nome}: o fetch na VPS falhou (${resumoDoErro(r)}); segui com o que ela já tem`)
  }

  if (!existsSync(join(local, '.git'))) {
    mkdirSync(local, { recursive: true })
    rodar('git', ['init', '-q', local], { oQue: `não criei o clone de ${repo.nome}` })
  }
  const url = urlDa(repo.pasta)
  const atual = gitTexto(local, ['config', '--local', '--get', 'remote.origin.url'], { aceitaFalha: true })
  // Um clone que já aponta para outro lugar não é nosso: reescrever o remoto seria tomar o repositório de alguém.
  if (atual && atual !== url) throw new Erro(`o clone ${local} já tem um origin diferente do esperado; mova-o ou apague-o e rode de novo`)
  if (!atual) git(local, ['remote', 'add', 'origin', url])
  ajustar(local, 'remote.origin.fetch', temOrigin ? '+refs/remotes/origin/*:refs/remotes/origin/*' : '+refs/heads/*:refs/remotes/origin/*')
  ajustar(local, 'remote.origin.pushurl', PUSH_PROIBIDO)
  ajustar(local, 'remote.origin.tagOpt', '--no-tags')
  ajustar(local, 'porconta.semorigin', String(!temOrigin))
  if (repo.deduzida) ajustar(local, 'porconta.base', repo.base)
  if (identidade?.nome && identidade?.email) {
    ajustar(local, 'user.name', identidade.nome)
    ajustar(local, 'user.email', identidade.email)
  }
  // Regra do projeto: commit sem assinatura, e o git global desta máquina pode assinar.
  ajustar(local, 'commit.gpgsign', 'false')
  ajustar(local, 'tag.gpgsign', 'false')
  git(local, ['fetch', '-q', 'origin', '--prune'], { oQue: `não busquei ${repo.nome} da VPS` })

  const excludeVps = gitVps(repo.pasta, ['rev-parse', '--git-path', 'info/exclude']).stdout.trim()
  const noVps = remoto(['cat', resolve(repo.pasta, excludeVps)], { aceitaFalha: true })
  const excludeLocal = arquivoDoGit(local, 'info/exclude')
  const tenho = existsSync(excludeLocal) ? readFileSync(excludeLocal, 'utf8') : ''
  const linhas = new Set(tenho.split('\n'))
  const faltam = [...new Set([...(noVps.status === 0 ? noVps.stdout.split('\n') : []), 'apoio-*/'])]
    .map((l) => l.replace(/\r$/, ''))
    .filter((l) => l.trim() && !l.startsWith('#') && !linhas.has(l))
  if (faltam.length) {
    mkdirSync(dirname(excludeLocal), { recursive: true })
    appendFileSync(excludeLocal, `${tenho && !tenho.endsWith('\n') ? '\n' : ''}${faltam.join('\n')}\n`)
  }

  const alvo = gitTexto(local, ['rev-parse', '--verify', '-q', `refs/remotes/origin/${repo.base}^{commit}`], { aceitaFalha: true })
  if (!alvo) throw new Erro(`${repo.nome}: a base "${repo.base}" não veio da VPS; confira a branch base na Mikoshi`)

  // O sparse vem ANTES de qualquer checkout: assim o protegido nunca chega a ser escrito no disco.
  garantirSparse(local, repo.protegidos)

  const sujo = gitTexto(local, ['status', '--porcelain', '--untracked-files=no'])
  if (sujo) avisar(`${repo.nome}: o clone tem mudança não commitada; a árvore não foi tocada`)
  else {
    const daqui = gitTexto(local, ['rev-parse', '--verify', '-q', `refs/heads/${repo.base}`], { aceitaFalha: true })
    // -B move a branch: se houver commit feito direto na base local, movê-la o perderia.
    const proprios = daqui ? gitTexto(local, ['rev-list', '--count', `${alvo}..${daqui}`]) : '0'
    const naBase = gitTexto(local, ['branch', '--show-current']) === repo.base
    if (proprios !== '0') avisar(`${repo.nome}: a branch local ${repo.base} tem ${proprios} commit(s) que não estão no cliente; a árvore não foi tocada`)
    else if (!naBase || daqui !== alvo) git(local, ['checkout', '-q', '-B', repo.base, `origin/${repo.base}`], { oQue: `${repo.nome}: não deu para ir para a base` })
  }
  expulsarProtegidos(local, repo.protegidos)
  const conhecimento = trazerConhecimento(repo, local)
  expulsarProtegidos(local, repo.protegidos)
  return { nome: repo.nome, base: repo.base, commit: alvo.slice(0, 9), conhecimento }
}

const copiasNaVps = (pasta) => listaNula(remoto(['find', pasta, '-name', '.git', '-printf', '%P\\0'], { oQue: `não vasculhei ${pasta}` }).stdout)
  .map((p) => dirname(p))

function copiasLocais (pasta, rel = '') {
  const achadas = []
  for (const e of readdirSync(join(pasta, rel), { withFileTypes: true })) {
    if (e.name === '.git') achadas.push(rel || '.')
    else if (e.isDirectory() && !['node_modules', 'vendor'].includes(e.name)) achadas.push(...copiasLocais(pasta, rel ? `${rel}/${e.name}` : e.name))
  }
  return achadas
}

// Sem âncora: o protegido é barrado em qualquer profundidade da pasta do card (ali pode haver retrato de repositório).
const excludesDoCard = (cfg, copias) => [
  ...copias.map((c) => `--exclude=/${literalRsync(c)}/`),
  ...new Set(cfg.repositorios.flatMap((r) => r.protegidos).map((p) => `--exclude=${literalRsync(p)}`))
]

// Na raiz que é o próprio repositório, um arquivo com o número no nome pode ser rastreado: esse só anda pelo git.
function soltosNaoRastreados (cfg, nomes) {
  if (!cfg.projetoERepo || !nomes.length) return nomes
  const specs = nomes.map((n) => `:(literal)${n}`)
  const fora = new Set(listaNula(gitVps(cfg.pastaDoProjeto, ['ls-files', '-z', '--', ...specs]).stdout))
  const local = paraLocal(cfg.pastaDoProjeto)
  if (existsSync(join(local, '.git'))) for (const n of listaNula(git(local, ['ls-files', '-z', '--', ...specs]).stdout)) fora.add(n)
  return nomes.filter((n) => !fora.has(n))
}

function soltosNaVps (cfg, card) {
  const achados = listaNula(remoto(['find', cfg.pastaDoProjeto, '-maxdepth', '1', '-type', 'f', '-name', `*${card}*`, '-printf', '%f\\0']).stdout)
  return soltosNaoRastreados(cfg, achados.filter((n) => citaOCard(n, card)))
}

function trazerCard (cfg, card) {
  const pasta = `${cfg.pastaDoProjeto}/apoio-${card}`
  const local = paraLocal(cfg.pastaDoProjeto)
  mkdirSync(local, { recursive: true })
  let veio = false
  if (existeNaVps('-d', pasta)) {
    const copias = copiasNaVps(pasta)
    if (copias.length) avisar(`ATENÇÃO: há cópia de trabalho git em apoio-${card} na VPS (${copias.join(', ')}); pode haver OUTRA SESSÃO trabalhando neste card`)
    if (!copias.includes('.')) {
      const barrados = cfg.repositorios.flatMap((r) => r.protegidos)
      if (barrados.length) {
        const nomes = listaNula(remoto(['find', pasta, '-type', 'f', '-printf', '%P\\0']).stdout)
          .filter((f) => barrados.some((p) => f === p || f.endsWith(`/${p}`)) && !copias.some((c) => f.startsWith(`${c}/`)))
        if (nomes.length) avisar(`não vieram, por terem nome de arquivo protegido: ${nomes.join(', ')}`)
      }
      // --update: o que já foi mexido aqui e ainda não voltou não pode ser pisado pela versão velha da VPS.
      rsync(['-a', '--update', ...excludesDoCard(cfg, copias), `${urlDa(pasta)}/`, `${local}/apoio-${card}/`])
      veio = true
    }
  }
  const soltos = soltosNaVps(cfg, card)
  if (soltos.length) rsync(['-a', '--update', '--from0', '--files-from=-', `${urlDa(cfg.pastaDoProjeto)}/`, `${local}/`], { entrada: soltos.join('\0') })
  return { veio, soltos: soltos.length }
}

function planoDoTrazer (cfg, apelido, card) {
  dizer(`ensaio de trazer ${apelido}: nada é buscado na VPS nem gravado aqui`)
  dizer(`entrada comum: ${RAIZ_VPS}/CLAUDE.md -> ${RAIZ}/CLAUDE.md`)
  for (const r of cfg.repositorios) {
    const local = paraLocal(r.pasta)
    const temOrigin = temOriginNaVps(r.pasta)
    const commit = gitVps(r.pasta, ['rev-parse', '--short', `refs/${temOrigin ? 'remotes/origin' : 'heads'}/${r.base}`], { aceitaFalha: true }).stdout.trim()
    dizer(`repositório ${r.nome}${r.somenteLeitura ? ' (somente leitura)' : ''}: ${existsSync(join(local, '.git')) ? 'atualizaria' : 'criaria'} ${local}`)
    dizer(`  base ${r.base} em ${commit || '(não achada)'} | ${temOrigin ? 'fetch na VPS e origin do cliente' : 'sem origin na VPS: usa as branches locais dela'}`)
    dizer(`  protegidos fora da árvore: ${r.protegidos.length} | identidade: ${cfg.identidade ? 'sim' : 'não'}`)
    dizer(`  conhecimento por rsync: ${caminhosDeConhecimento(r.pasta).join(', ') || 'nenhum'}`)
  }
  if (!cfg.projetoERepo) dizer(`do projeto: ${['CLAUDE.md', 'docs'].filter((n) => existeNaVps('-e', `${cfg.pastaDoProjeto}/${n}`)).join(', ') || 'nada'}`)
  if (card) {
    const pasta = `${cfg.pastaDoProjeto}/apoio-${card}`
    const tem = existeNaVps('-d', pasta)
    dizer(`card ${card}: ${tem ? `traria apoio-${card}/` : 'sem pasta do card na VPS'} e ${soltosNaVps(cfg, card).length} arquivo(s) solto(s)`)
    if (tem && copiasNaVps(pasta).length) avisar('há cópia de trabalho git na pasta do card na VPS; pode haver outra sessão nele')
    const c = doAzure(apelido, card)
    const quantos = existeNaVps('-d', c.anexosVps) ? contarAnexos(c.anexosVps) : 0
    dizer(`card ${card}: ${existeNaVps('-f', c.retratoVps) ? `traria o retrato ${c.retrato}` : 'sem retrato na VPS'} e ${quantos} anexo(s)`)
  }
}

async function trazer (apelido, card, ensaio) {
  const cfg = await configuracao(apelido)
  if (ensaio) {
    planoDoTrazer(cfg, apelido, card)
    return 'ok: ensaio terminado, nada foi mudado'
  }
  mkdirSync(RAIZ, { recursive: true })
  if (existeNaVps('-f', `${RAIZ_VPS}/CLAUDE.md`)) rsync(['-a', urlDa(`${RAIZ_VPS}/CLAUDE.md`), `${RAIZ}/CLAUDE.md`])
  else avisar('a VPS não tem o CLAUDE.md comum dos projetos')

  const feitos = cfg.repositorios.map((r) => {
    if (r.estado) avisar(`${r.nome}: a Mikoshi marca o repositório como "${r.estado}"`)
    return prepararClone(r, cfg.identidade)
  })

  if (!cfg.projetoERepo) {
    const local = paraLocal(cfg.pastaDoProjeto)
    mkdirSync(local, { recursive: true })
    if (existeNaVps('-f', `${cfg.pastaDoProjeto}/CLAUDE.md`)) rsync(['-a', urlDa(`${cfg.pastaDoProjeto}/CLAUDE.md`), `${local}/CLAUDE.md`])
    if (existeNaVps('-d', `${cfg.pastaDoProjeto}/docs`)) rsync(['-a', '--delete', `${urlDa(`${cfg.pastaDoProjeto}/docs`)}/`, `${local}/docs/`])
  }
  const doCard = card ? trazerCard(cfg, card) : null
  const doAnexo = card ? trazerAnexos(apelido, card) : null

  for (const f of feitos) dizer(`${f.nome}: base ${f.base} em ${f.commit} | conhecimento: ${f.conhecimento} caminho(s)`)
  if (doCard) dizer(`card ${card}: pasta ${doCard.veio ? 'trazida' : 'não veio'} | ${doCard.soltos} arquivo(s) solto(s)`)
  if (doAnexo) {
    const anexos = doAnexo.quantos === null ? 'sem anexos na VPS' : `${doAnexo.quantos} anexo(s) em ${doAnexo.anexos}`
    dizer(`card ${card}: ${anexos}${doAnexo.temRetrato ? ` | retrato em ${doAnexo.retrato}` : ''}`)
  }
  for (const alvo of ['geral', apelido]) if (!memoria(alvo)) avisar(`a memória "${alvo}" não está montada`)
  return `ok: ${apelido} em ${paraLocal(cfg.pastaDoProjeto)} | avisos: ${avisos.length}`
}

// ---------------------------------------------------------------- copia

async function copia (apelido, card, nomeRepo, branchPedida) {
  const cfg = await configuracao(apelido)
  const repo = acharRepo(cfg, nomeRepo)
  if (repo.somenteLeitura) throw new Erro(`${repo.nome} é somente leitura; não tem cópia de trabalho`)
  const clone = cloneExigido(repo)
  const branch = vBranch(branchPedida || `task-${card}`)
  const destino = join(paraLocal(cfg.pastaDoProjeto), `apoio-${card}`, repo.nome)
  let nasceu = false

  if (existsSync(destino)) {
    const comum = (p) => resolve(p, gitTexto(p, ['rev-parse', '--git-common-dir'], { aceitaFalha: true }) || '/nenhum')
    if (!existsSync(join(destino, '.git')) || comum(destino) !== comum(clone)) throw new Erro(`${destino} existe e não é cópia de trabalho deste clone; mova-o`)
  } else {
    git(clone, ['worktree', 'prune'])
    const jaHa = git(clone, ['rev-parse', '--verify', '-q', `refs/heads/${branch}`], { aceitaFalha: true }).status === 0
    mkdirSync(dirname(destino), { recursive: true })
    // --no-checkout: os padrões são garantidos antes de o primeiro arquivo existir, herde o git ou não.
    git(clone, ['worktree', 'add', '-q', '--no-checkout', '--no-track', ...(jaHa ? [destino, branch] : ['-b', branch, destino, `origin/${repo.base}`])], { oQue: 'não criei a cópia de trabalho' })
    nasceu = true
    if (jaHa) avisar(`a branch ${branch} já existia neste clone; a cópia continua dela`)
  }
  garantirSparse(destino, repo.protegidos)
  if (nasceu) git(destino, ['read-tree', '-mu', 'HEAD'], { oQue: 'não preenchi a cópia de trabalho' })
  expulsarProtegidos(destino, repo.protegidos)
  const atual = gitTexto(destino, ['branch', '--show-current'])
  dizer(`cópia: ${destino}`)
  dizer(`branch ${atual || '(HEAD solto)'} | base origin/${repo.base} em ${gitTexto(clone, ['rev-parse', '--short', `origin/${repo.base}`])}`)
  return `ok: cópia ${nasceu ? 'criada' : 'já existia'} em ${destino}`
}

// ---------------------------------------------------------------- enviar

function copiasDaBranch (clone, branch) {
  return gitTexto(clone, ['worktree', 'list', '--porcelain']).split('\n\n')
    .filter((b) => b.split('\n').includes(`branch refs/heads/${branch}`))
    .map((b) => b.split('\n')[0].replace(/^worktree /, ''))
}

// O caminho da cópia (convenção do "copia") vale mais que o nome da branch, que é livre.
function cardDoEnvio (copias, branch) {
  for (const c of copias) {
    const m = c.match(new RegExp(`/apoio-(${CARD})/[^/]+$`))
    if (m) return m[1]
  }
  return branch.match(/(?<!\d)\d{4,7}(?!\d)/)?.[0]
}

const oQueVai = (shas, card) => `(${shas.length} commit(s)${card ? `, card ${card}` : ''})`

// O commit do repositório do cliente não leva assinatura de agente (decisão do Jean, 20/11/2026), e o aviso de sistema
// do Claude Code manda pôr uma. É a mesma régua da plataforma (src/main/rastros.ts): citar a API do Claude passa.
const ASSINATURA = /\bco-authored-by:[^\n]*\b(?:claude|anthropic)\b[^\n]*|noreply@anthropic\.com|generated\s+with\s+\[?\s*claude(?:\s+code)?\b[^\n]*|\u{1F916}[ \t]*generated[^\n]*|\bclaude-session:[^\n]*/iu

// Roda antes de qualquer envio, também no ensaio, que é quando a sessão ainda pode refazer o commit sem pressa.
function recusarAssinatura (clone, base, sha) {
  // Os mesmos commits que são declarados: merge não tem mensagem escrita pela sessão.
  const registros = listaNula(git(clone, ['log', '-z', '--no-merges', '--no-show-signature', '--format=%h%n%B', `${base}..${sha}`]).stdout)
  const achados = registros.flatMap((registro) => {
    const corte = registro.indexOf('\n')
    const mensagem = registro.slice(corte + 1)
    const m = mensagem.match(ASSINATURA)
    if (!m) return []
    // A linha inteira, e não só o trecho que casou: é o que a pessoa vai procurar na mensagem.
    const linha = mensagem.slice(mensagem.lastIndexOf('\n', m.index) + 1).split('\n')[0].trim()
    return [`${registro.slice(0, corte)}: "${linha.slice(0, 120)}"`]
  })
  if (!achados.length) return
  throw new Erro(`commit com assinatura de agente, nada foi enviado (${achados.join('; ')}); refaça o commit sem o rodapé (git commit --amend, ou git rebase -i para os anteriores) e rode de novo`)
}

// Sem isto a documentação trata o commit como de outra equipe. Nunca lança: a declaração não pode segurar o merge,
// e por isso também tem prazo curto.
function declararEnvio (apelido, nomeRepo, shas, card) {
  let motivo
  try {
    const cli = `${PONTE_VPS}/envios-nossos.mjs`
    if (!PONTE_VPS) motivo = 'POR_CONTA_PONTE_TESTE não definida'
    else if (!existeNaVps('-f', cli)) motivo = 'a VPS não tem o envios-nossos.mjs'
    else {
      const r = remoto(['node', cli, 'declarar', '--projeto', apelido, '--repositorio', nomeRepo, ...shas.flatMap((s) => ['--commit', s]),
        ...(card ? ['--card', card] : []), '--home', dirname(RAIZ_VPS)], { aceitaFalha: true, prazo: 60_000 })
      let resposta
      try { resposta = JSON.parse(r.stdout) } catch {}
      if (r.status === 0 && resposta?.ok === true) {
        dizer(`documentação: envio declarado ${oQueVai(shas, card)}`)
        return
      }
      motivo = resposta?.erro || (r.status !== 0 ? `código ${r.status}: ${resumoDoErro(r)}` : 'resposta que não é a esperada')
    }
  } catch (e) {
    motivo = e?.message
  }
  avisar(`não declarei o envio à documentação (${limpar(motivo).replace(/\s+/g, ' ').trim().slice(0, 160)}); ela vai tratar este commit como de outra equipe`)
}

// O push vai do commit direto para o cliente: o clone da VPS fica com o origin/<base> novo e a árvore velha, e uma
// sessão aberta lá leria CLAUDE.md e docs antigos (visto em 29/12/2026, na primeira entrega do dkt). Só avança clone
// parado na base e limpo, porque o resto pode ser trabalho de outra sessão. Nunca lança: o envio já foi decidido.
function avancarCloneDaVps (repo, ensaio) {
  const alvo = `origin/${repo.base}`
  let motivo
  try {
    // Falha de leitura vem com a saída vazia: sem conferir o código, um status que falhou passaria por "limpo".
    const ler = (args) => gitVps(repo.pasta, args, { oQue: 'não li o clone' }).stdout.trim()
    const atual = ler(['branch', '--show-current'])
    if (atual !== repo.base) motivo = atual ? `está na branch ${atual}, e não em ${repo.base}` : `está com HEAD solto, e não em ${repo.base}`
    else if (ler(['status', '--porcelain'])) motivo = 'tem mudanças não commitadas ou arquivos fora do git'
    else if (ensaio) {
      dizer(`o clone da VPS seria avançado para a base nova (está em ${repo.base} e limpo)`)
      return
    } else {
      // --ff-only: se o clone tiver commit próprio na base, quem decide o que fazer com ele é uma pessoa.
      gitVps(repo.pasta, ['merge', '-q', '--ff-only', alvo], { oQue: 'o avanço falhou' })
      dizer(`clone da VPS avançado para ${ler(['rev-parse', '--short', 'HEAD'])}`)
      return
    }
  } catch (e) {
    motivo = e?.message
  }
  motivo = limpar(motivo).replace(/\s+/g, ' ').trim().slice(0, 200)
  if (ensaio) dizer(`o clone da VPS não seria avançado (${motivo})`)
  else avisar(`o clone da VPS não foi avançado (${motivo}); quando ele estiver livre, basta rodar lá: git merge --ff-only ${alvo}`)
}

async function enviar (apelido, nomeRepo, branch, ensaio) {
  const cfg = await configuracao(apelido)
  const repo = acharRepo(cfg, nomeRepo)
  if (repo.somenteLeitura) throw new Erro(`${repo.nome} é somente leitura; nada é enviado para ele`)
  const clone = cloneExigido(repo)
  if (gitTexto(clone, ['config', '--local', '--get', 'porconta.semorigin'], { aceitaFalha: true }) === 'true' || !temOriginNaVps(repo.pasta)) {
    throw new Erro(`o clone de ${repo.nome} na VPS não tem origin: não há para onde enviar`)
  }
  const sha = gitTexto(clone, ['rev-parse', '--verify', '-q', `refs/heads/${branch}^{commit}`], { aceitaFalha: true })
  if (!sha) throw new Erro(`a branch ${branch} não existe em ${clone}`)
  const copias = copiasDaBranch(clone, branch)
  for (const c of copias) {
    if (existsSync(c) && gitTexto(c, ['status', '--porcelain'])) throw new Erro(`há mudança não commitada em ${c}; commite (ou descarte) e chame de novo`)
  }

  gitVps(repo.pasta, ['fetch', 'origin'], { oQue: 'o fetch na VPS falhou; sem a verdade do cliente não envio' })
  git(clone, ['fetch', '-q', 'origin', '--prune'], { oQue: 'não busquei da VPS' })
  const base = `refs/remotes/origin/${repo.base}`
  if (git(clone, ['merge-base', '--is-ancestor', base, sha], { aceitaFalha: true }).status !== 0) {
    throw new Erro('a base andou: atualize a branch com a base, prove de novo e chame de novo')
  }
  if (gitTexto(clone, ['rev-list', '--count', `${base}..${sha}`]) === '0') throw new Erro('nada a enviar: a branch não tem commit além da base')

  // Commit a commit, além do diff final: um protegido alterado e desfeito depois ainda subiria dentro do histórico.
  const tocados = new Set([
    ...listaNula(git(clone, ['diff', '-z', '--name-only', '--no-renames', base, sha]).stdout),
    ...listaNula(git(clone, ['log', '-z', '--name-only', '--no-renames', '--diff-merges=c', '--format=', `${base}..${sha}`]).stdout).map((l) => l.replace(/^\n+/, ''))
  ].filter(Boolean))
  const proibidos = [...tocados].filter((f) => repo.protegidos.some((p) => f === p || f.startsWith(`${p}/`)))
  if (proibidos.length) throw new Erro(`os commits tocam arquivo protegido (${proibidos.join(', ')}); refaça a branch sem ele`)
  recusarAssinatura(clone, base, sha)

  dizer(`commits que sobem para ${repo.base}:`)
  dizer(limpar(gitTexto(clone, ['log', '--oneline', `${base}..${sha}`])))
  dizer(`arquivos:`)
  dizer(gitTexto(clone, ['diff', '--name-status', `${base}`, sha]))

  const provisoria = `por-conta/${branch}`
  let falha
  try {
    git(clone, ['push', '-q', urlDa(repo.pasta), `+${sha}:refs/heads/${provisoria}`], { oQue: 'não levei a branch até a VPS' })
    // Antes do push: não pode haver janela em que a documentação veja o commit sem a declaração. Declarado e não
    // subido é inofensivo.
    // Todos, não só a ponta: a VPS reconhece como nosso apenas o commit declarado. Merge fica fora por não ter arquivo
    // próprio; se não sobrar nenhum, chamar a CLI sem --commit só daria um aviso enganoso.
    const card = cardDoEnvio(copias, branch)
    const nossos = gitTexto(clone, ['rev-list', '--reverse', '--topo-order', '--no-merges', `${base}..${sha}`]).split('\n').filter(Boolean)
    if (nossos.length) {
      if (ensaio) dizer(`declararia o envio à documentação ${oQueVai(nossos, card)}`)
      else declararEnvio(apelido, repo.nome, nossos, card)
    }
    // Empurra o SHA conferido e mostrado acima, não o nome: outra sessão poderia mover a provisória no meio.
    const r = gitVps(repo.pasta, ['push', ...(ensaio ? ['--dry-run'] : []), 'origin', `${sha}:refs/heads/${repo.base}`], { aceitaFalha: true })
    if (r.status !== 0) falha = new Erro(`o cliente recusou o envio (${resumoDoErro(r)}); se a base andou, atualize a branch e chame de novo`)
  } catch (e) {
    falha = e
  } finally {
    const r = gitVps(repo.pasta, ['branch', '-D', provisoria], { aceitaFalha: true })
    if (r.status !== 0 && !falha) avisar(`não apaguei a branch provisória ${provisoria} na VPS`)
  }
  // Depois do push nada pode virar "erro" por causa da atualização: o envio já aconteceu (ou não) acima.
  const a = gitVps(repo.pasta, ['fetch', 'origin'], { aceitaFalha: true })
  const b = git(clone, ['fetch', '-q', 'origin', '--prune'], { aceitaFalha: true })
  if (a.status !== 0 || b.status !== 0) avisar('não consegui atualizar as referências depois do envio; rode "trazer"')
  if (falha) throw falha
  avancarCloneDaVps(repo, ensaio)
  const novo = gitTexto(clone, ['rev-parse', '--short', base])
  return ensaio
    ? `ok: ensaio, NADA foi enviado; origin/${repo.base} continua em ${novo}`
    : `ok: enviado; origin/${repo.base} agora está em ${novo}`
}

// ---------------------------------------------------------------- devolver

async function devolver (apelido, card, ensaio) {
  const cfg = await configuracao(apelido)
  const local = paraLocal(cfg.pastaDoProjeto)
  const pasta = join(local, `apoio-${card}`)
  const nomes = existsSync(local)
    ? readdirSync(local, { withFileTypes: true }).filter((e) => e.isFile() && citaOCard(e.name, card)).map((e) => e.name)
    : []
  const soltos = soltosNaoRastreados(cfg, nomes)
  const temPasta = existsSync(pasta)
  const copiasDeAnexos = copiaLocalDosAnexos(apelido, card)
  if (!temPasta && !soltos.length && !copiasDeAnexos.length) throw new Erro(`nada do card ${card} em ${local}`)
  const ver = ensaio ? ['-n', '--out-format=  %n'] : ['--out-format=  %n']
  const mostrar = (r) => { const t = r.stdout.trimEnd(); if (t) dizer(t) }

  let aindaHaCopia = []
  if (temPasta) {
    aindaHaCopia = copiasLocais(pasta)
    const vpsPasta = `${cfg.pastaDoProjeto}/apoio-${card}`
    // Também as cópias de trabalho que só existem na VPS: escrever dentro delas sujaria o trabalho de outra sessão.
    const copias = [...new Set([...aindaHaCopia, ...(existeNaVps('-d', vpsPasta) ? copiasNaVps(vpsPasta) : [])])]
    if (copias.includes('.')) throw new Erro(`apoio-${card} é ela mesma uma cópia de trabalho git; não devolvo por rsync`)
    if (!ensaio) excluirApoioNaVps(cfg)
    dizer(`${ensaio ? 'iria' : 'foi'} em apoio-${card}/:`)
    mostrar(rsync(['-a', '--update', ...ver, '--exclude=node_modules', '--exclude=vendor', ...excludesDoCard(cfg, copias), `${pasta}/`, `${urlDa(vpsPasta)}/`]))
  }
  if (soltos.length) {
    dizer(`${ensaio ? 'iriam' : 'foram'} os soltos (só os mais novos que os da VPS):`)
    mostrar(rsync(['-a', '--update', ...ver, '--from0', '--files-from=-', `${local}/`, `${urlDa(cfg.pastaDoProjeto)}/`], { entrada: soltos.join('\0') }))
  }
  if (aindaHaCopia.length) avisar(`ainda há cópia de trabalho em apoio-${card} (${aindaHaCopia.join(', ')}); remova com git worktree remove quando terminar`)
  // Só chega aqui se o envio deu certo: falha de rsync lança antes e a cópia continua aqui.
  if (copiasDeAnexos.length) {
    const quais = copiasDeAnexos.map(([caminho]) => caminho).join(', ')
    if (ensaio) dizer(`apagaria a cópia local dos anexos (${quais}); os originais ficam na VPS`)
    else {
      apagarCopiaDosAnexos(copiasDeAnexos)
      dizer(`apaguei a cópia local dos anexos (${quais}); os originais ficam na VPS`)
    }
  }
  if (ensaio) return 'ok: ensaio, nada foi gravado na VPS'
  return temPasta || soltos.length ? `ok: card ${card} devolvido à VPS` : `ok: card ${card} sem nada a devolver; só a cópia dos anexos foi limpa`
}

// ---------------------------------------------------------------- registrar

const CAMPOS_OBRIGATORIOS = ['assunto', 'conclusao']
const CAMPOS_DE_TEXTO = [...CAMPOS_OBRIGATORIOS, 'documentar', 'fonte', 'gravado']
const CAMPOS_DO_TRABALHO = [...CAMPOS_DE_TEXTO, 'decisoes', 'pendencias']

// Ao contrário da declaração do envio, aqui a falha é erro: a sessão precisa saber que o card ficou sem o registro.
const semRegistro = (motivo) => new Erro(`não registrei o trabalho (${limpar(motivo).replace(/\s+/g, ' ').trim().slice(0, 200)})`)

// Só a forma (quantidade, chaves, tipos): o conteúdo quem julga é a plataforma, e duas réguas divergiriam com o tempo.
function conferirItens (lista, nome, teto, chaves) {
  if (!Array.isArray(lista) || lista.length > teto) throw semRegistro(`"${nome}" precisa ser uma lista de até ${teto} itens`)
  lista.forEach((item, i) => {
    const n = `"${nome}", item ${i + 1}`
    if (!ehObjeto(item)) throw semRegistro(`${n}: precisa ser um objeto`)
    const sobra = Object.keys(item).filter((k) => !chaves.includes(k))
    if (sobra.length) throw semRegistro(`${n}: chave desconhecida: ${sobra.join(', ')}`)
    for (const k of chaves) if (!textoCheio(item[k])) throw semRegistro(`${n}: falta "${k}"`)
    if (!/^[^\s/]+\/\S+$/.test(item.fonte)) throw semRegistro(`${n}: "fonte" é "<Repositório>/<caminho>", sem espaço`)
  })
}

// Tudo conferido aqui, antes da VPS. Chave estranha é recusada para um "conclução" digitado errado não sumir calado, e
// projeto ou card divergentes, para não registrar no card errado.
function lerTrabalho (arquivo, apelido, card) {
  let texto
  try { texto = readFileSync(arquivo, 'utf8') } catch { throw semRegistro(`não li o arquivo ${arquivo}`) }
  let dados
  try { dados = JSON.parse(texto) } catch { throw semRegistro('o arquivo não é JSON') }
  if (!dados || typeof dados !== 'object' || Array.isArray(dados)) throw semRegistro('o arquivo precisa ser um objeto JSON')
  const estranhas = Object.keys(dados).filter((k) => ![...CAMPOS_DO_TRABALHO, 'projeto', 'card'].includes(k))
  if (estranhas.length) throw semRegistro(`chave desconhecida no arquivo: ${estranhas.join(', ')}`)
  if ('projeto' in dados && dados.projeto !== apelido) throw semRegistro(`o arquivo traz outro projeto; o argumento é ${apelido}`)
  if ('card' in dados && String(dados.card) !== card) throw semRegistro(`o arquivo traz outro card; o argumento é ${card}`)
  const emLista = Array.isArray(dados.documentar)
  for (const k of CAMPOS_DE_TEXTO) {
    if (k in dados && typeof dados[k] !== 'string' && !(k === 'documentar' && emLista)) throw semRegistro(`"${k}" precisa ser texto`)
    if (CAMPOS_OBRIGATORIOS.includes(k) && !dados[k]?.trim()) throw semRegistro(`falta "${k}" no arquivo`)
  }
  if (emLista) conferirItens(dados.documentar, 'documentar', 6, ['fato', 'fonte'])
  if ('decisoes' in dados) conferirItens(dados.decisoes, 'decisoes', 8, ['texto', 'quem', 'fonte'])
  if ('pendencias' in dados && !(Array.isArray(dados.pendencias) && dados.pendencias.every((p) => typeof p === 'string' && /^P[1-9]\d{0,4}$/.test(p)))) {
    throw semRegistro('"pendencias" precisa ser uma lista de ids como "P583"')
  }
  return { ...dados, projeto: apelido, card: noJson(card) }
}

// Registro pela linha de comando da ponte: a ferramenta da Mikoshi abre um cartão de permissão e a sessão fica parada.
function registrar (apelido, card, arquivo, ensaio) {
  const trabalho = lerTrabalho(arquivo, apelido, card)
  if (ensaio) {
    dizer(`registraria no card ${card}: ${limpar(trabalho.assunto).replace(/\s+/g, ' ').trim()}`)
    return 'ok: ensaio, nada foi registrado'
  }
  if (!PONTE_VPS) throw semRegistro('POR_CONTA_PONTE_TESTE não definida')
  const cli = `${PONTE_VPS}/registrar-trabalho.mjs`
  let r, resposta
  try {
    if (!existeNaVps('-f', cli)) throw new Erro('a VPS não tem o registrar-trabalho.mjs')
    // Pelo stdin, e não em argumentos: os textos são longos, com aspas e quebras de linha.
    r = remoto(['node', cli, '--home', dirname(RAIZ_VPS)], { entrada: JSON.stringify(trabalho), aceitaFalha: true, prazo: 2 * 60_000 })
  } catch (e) {
    throw semRegistro(e?.message)
  }
  // Estourado o prazo, não se sabe se gravou: repetir às cegas duplicaria o registro.
  if (r.error?.code === 'ETIMEDOUT') throw semRegistro('a VPS não respondeu no prazo; confira no card antes de repetir, pode ter gravado')
  try { resposta = JSON.parse(r.stdout) } catch {}
  if (r.status !== 0 || resposta?.ok !== true || resposta.gravado !== true) {
    throw semRegistro(resposta?.erro || (r.status !== 0 ? `código ${r.status}: ${resumoDoErro(r)}` : 'resposta que não é a esperada'))
  }
  const linhas = [`ok: trabalho registrado no card ${card} (${resposta.id})`]
  const doc = resposta.documentacao
  const emUmaLinha = (t) => limpar(t).replace(/\s+/g, ' ').trim()
  const itens = resposta.itensNaDocumentacao
  if (Number.isInteger(itens) && itens > 0) {
    // "pedidos" só vem quando há mais de um repositório; aí "pedido" é só o primeiro deles.
    const nomes = Array.isArray(doc?.pedidos) && doc.pedidos.length ? doc.pedidos.join(', ') : doc?.pedido
    linhas.push(`documentação: ${itens} item(ns) pedido(s)${nomes ? ` (${emUmaLinha(nomes)})` : ''}`)
  } else if (doc?.pedida === true) linhas.push('documentação: pedido feito')
  // Com mais de um repositório, o motivo vem junto do pedido feito quando só parte entrou na fila.
  if (doc?.motivo) linhas.push(`aviso: ${emUmaLinha(doc.motivo)}`)
  const guardadas = resposta.pendencias
  if (Array.isArray(guardadas) && guardadas.length) linhas.push(`pendências guardadas: ${emUmaLinha(guardadas.join(', '))}`)
  if (doc?.passada === 'disparada') linhas.push('documentação: passada disparada')
  else if (doc?.passada) linhas.push(`documentação: a passada ${emUmaLinha(doc.passada)}${doc.motivoDaPassada ? ` (${emUmaLinha(doc.motivoDaPassada)})` : ''}`)
  return linhas.join('\n')
}

// ---------------------------------------------------------------- pendencia

const semPendencia = (motivo) => new Erro(`não registrei a pendência (${limpar(motivo).replace(/\s+/g, ' ').trim().slice(0, 200)})`)
const PRAZO_DA_PENDENCIA = 60_000

// A forma é conferida aqui para o erro sair na hora, sem ida à VPS; chave estranha é recusada pelo mesmo motivo do
// registrar (um campo digitado errado não pode sumir calado).
function lerPendencia (arquivo, apelido, card) {
  let bruto
  try { bruto = readFileSync(arquivo, 'utf8') } catch { throw semPendencia(`não li o arquivo ${arquivo}`) }
  let dados
  try { dados = JSON.parse(bruto) } catch { throw semPendencia('o arquivo não é JSON') }
  if (!ehObjeto(dados)) throw semPendencia('o arquivo precisa ser um objeto JSON')
  const estranhas = Object.keys(dados).filter((k) => !['titulo', 'texto', 'nivel', 'projeto', 'card'].includes(k))
  if (estranhas.length) throw semPendencia(`chave desconhecida no arquivo: ${estranhas.join(', ')}`)
  if ('projeto' in dados && dados.projeto !== apelido) throw semPendencia(`o arquivo traz outro projeto; o argumento é ${apelido}`)
  if ('card' in dados && String(dados.card) !== card) throw semPendencia(`o arquivo traz outro card; o argumento é ${card}`)
  const { titulo, texto } = dados
  if (!textoCheio(titulo)) throw semPendencia('falta "titulo" no arquivo')
  if (/[\r\n\u2028\u2029]/.test(titulo)) throw semPendencia('"titulo" precisa ser uma linha só')
  if (titulo.length > 160) throw semPendencia(`"titulo" passa de 160 caracteres (tem ${titulo.length})`)
  if (typeof texto !== 'string' || texto.trim().length < 40) throw semPendencia('"texto" precisa ter pelo menos 40 caracteres: o que foi visto, onde, por que importa e o que fazer')
  if ('nivel' in dados && !['importante', 'normal'].includes(dados.nivel)) throw semPendencia('"nivel" é "importante" ou "normal"')
  return { projeto: apelido, card: noJson(card), titulo, texto, ...('nivel' in dados ? { nivel: dados.nivel } : {}) }
}

// Sem cartão, pelo mesmo motivo do registrar: a sessão não pode ficar parada por uma anotação.
function registrarPendencia (apelido, card, arquivo, ensaio) {
  const pendencia = lerPendencia(arquivo, apelido, card)
  if (ensaio) {
    dizer(`registraria a pendência no card ${card}${pendencia.nivel === 'importante' ? ' (importante)' : ''}: ${limpar(pendencia.titulo)}`)
    return 'ok: ensaio, nada foi registrado'
  }
  if (!PONTE_VPS) throw semPendencia('POR_CONTA_PONTE_TESTE não definida')
  const cli = `${PONTE_VPS}/registrar-pendencia.mjs`
  let r, resposta
  try {
    const ha = remoto(['test', '-f', cli], { aceitaFalha: true, prazo: PRAZO_DA_PENDENCIA })
    if (ha.error?.code === 'ETIMEDOUT') throw new Erro('a VPS não respondeu no prazo')
    if (ha.status !== 0) throw new Erro('a VPS não tem o registrar-pendencia.mjs')
    r = remoto(['node', cli, '--home', dirname(RAIZ_VPS)], { entrada: JSON.stringify(pendencia), aceitaFalha: true, prazo: PRAZO_DA_PENDENCIA })
  } catch (e) {
    throw semPendencia(e?.message)
  }
  if (r.error?.code === 'ETIMEDOUT') throw semPendencia('a VPS não respondeu no prazo')
  try { resposta = JSON.parse(r.stdout) } catch {}
  if (r.status !== 0 || resposta?.ok !== true || !textoCheio(resposta.id)) {
    throw semPendencia(resposta?.erro || (r.status !== 0 ? `código ${r.status}: ${resumoDoErro(r)}` : 'resposta que não é a esperada'))
  }
  const id = limpar(resposta.id)
  if (resposta.repetida === true) return `ok: essa pendência já estava registrada (${id})`
  return `ok: pendência registrada (${id})${resposta.nivel === 'importante' ? ' — importante' : ''}`
}

// ---------------------------------------------------------------- dados

const naoGravei = (motivo) => new Erro(`não gravei os dados de teste (${limpar(motivo).replace(/\s+/g, ' ').trim().slice(0, 300)})`)
// Separado do "não gravei": quem lê "não gravei" repete, e repetir um lote que entrou estraga a massa de teste.
const gravacaoIncerta = (motivo) => new Erro(`a gravação ficou INCERTA (${limpar(motivo).replace(/\s+/g, ' ').trim().slice(0, 300)}); confira no banco antes de repetir`)

const ehObjeto = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const textoCheio = (v) => typeof v === 'string' && v.trim() !== ''

// Conferido aqui, antes da VPS, só o formato: o SQL quem julga é a plataforma. O ambiente é a exceção, barrado também
// daqui porque este comando não abre cartão e nunca pode gravar fora de homologação e desenvolvimento.
function lerDados (arquivo, apelido, card) {
  if (!ehNumero(card)) throw naoGravei(`o comando de dados de teste exige o número do card; "${card}" é id de task`)
  let texto
  try { texto = readFileSync(arquivo, 'utf8') } catch { throw naoGravei(`não li o arquivo ${arquivo}`) }
  let dados
  try { dados = JSON.parse(texto) } catch { throw naoGravei('o arquivo não é JSON') }
  if (!ehObjeto(dados)) throw naoGravei('o arquivo precisa ser um objeto JSON')
  const estranhas = Object.keys(dados).filter((k) => !['ambiente', 'porque', 'comandos', 'projeto', 'card'].includes(k))
  if (estranhas.length) throw naoGravei(`chave desconhecida no arquivo: ${estranhas.join(', ')}`)
  if ('projeto' in dados && dados.projeto !== apelido) throw naoGravei(`o arquivo traz outro projeto; o argumento é ${apelido}`)
  if ('card' in dados && String(dados.card) !== card) throw naoGravei(`o arquivo traz outro card; o argumento é ${card}`)
  const { ambiente, porque, comandos } = dados
  if (typeof ambiente !== 'string' || !/^(HML|DEV)_/.test(ambiente)) throw naoGravei('"ambiente" precisa começar por HML_ ou DEV_')
  if (!textoCheio(porque)) throw naoGravei('falta "porque" no arquivo')
  if (!Array.isArray(comandos) || !comandos.length || comandos.length > 20) throw naoGravei('"comandos" precisa ser uma lista de 1 a 20')
  comandos.forEach((c, i) => {
    const n = `comando ${i + 1}`
    if (!ehObjeto(c)) throw naoGravei(`${n} precisa ser um objeto`)
    const sobra = Object.keys(c).filter((k) => !['sql', 'linhasEsperadas'].includes(k))
    if (sobra.length) throw naoGravei(`${n}: chave desconhecida: ${sobra.join(', ')}`)
    if (!textoCheio(c.sql)) throw naoGravei(`${n}: falta "sql"`)
    if (!Number.isInteger(c.linhasEsperadas) || c.linhasEsperadas < 1) throw naoGravei(`${n}: "linhasEsperadas" precisa ser inteiro a partir de 1`)
  })
  return { projeto: apelido, card: Number(card), ambiente, porque, comandos }
}

// Vários comandos que só fazem sentido juntos: a transação é da VPS, daqui vai o lote inteiro de uma vez.
function dadosDeTeste (apelido, card, arquivo, ensaio) {
  const lote = lerDados(arquivo, apelido, card)
  if (!PONTE_VPS) throw naoGravei('POR_CONTA_PONTE_TESTE não definida')
  const cli = `${PONTE_VPS}/dados-de-teste.mjs`
  try {
    if (!existeNaVps('-f', cli)) throw new Erro('a VPS não tem o dados-de-teste.mjs')
  } catch (e) {
    throw naoGravei(e?.message)
  }
  // O ensaio não grava, então nele nenhuma falha deixa dúvida sobre o banco.
  const semResposta = ensaio ? naoGravei : gravacaoIncerta
  let r, resposta
  try {
    // O ensaio também vai à VPS: só o banco sabe quantas linhas cada comando mudaria.
    r = remoto(['node', cli, '--home', dirname(RAIZ_VPS)], { entrada: JSON.stringify(ensaio ? { ...lote, ensaio: true } : lote), aceitaFalha: true, prazo: 3 * 60_000 })
  } catch (e) {
    // Aqui a VPS já tinha respondido ao teste do arquivo: a conexão pode ter caído com o comando rodando.
    throw semResposta(e?.message)
  }
  if (r.error?.code === 'ETIMEDOUT') throw semResposta('a VPS não respondeu no prazo')
  try { resposta = JSON.parse(r.stdout) } catch {}
  if (resposta?.codigo === 'gravacao-incerta') throw gravacaoIncerta(resposta.erro || resposta.codigo)
  // Ensaio que volta como gravado é a plataforma ignorando o pedido: dizer "não gravei" seria mentira.
  if (ensaio && resposta?.modo === 'gravado') throw gravacaoIncerta('pedi ensaio e a VPS respondeu que gravou')
  if (r.status !== 0 || resposta?.ok !== true || resposta.modo !== (ensaio ? 'previa' : 'gravado') || !Array.isArray(resposta.comandos)) {
    throw naoGravei(resposta?.erro || (r.status !== 0 ? `código ${r.status}: ${resumoDoErro(r)}` : 'resposta que não é a esperada'))
  }
  resposta.comandos.forEach((c, i) => {
    dizer(`  ${i + 1}. ${limpar(c?.tabela)}: ${c?.afetadas} linha(s) (esperado ${c?.linhasEsperadas})${c?.afetadas === c?.linhasEsperadas ? '' : '  <-- DIFERENTE'}`)
  })
  return ensaio
    ? `ok: ensaio, NADA foi gravado; os números ${resposta.confere ? 'conferem' : 'NÃO conferem'}`
    : `ok: lote gravado (${limpar(resposta.lote)}), ${resposta.comandos.length} comando(s)`
}

// ---------------------------------------------------------------- tela

// Nada é interpolado neste código: o que varia chega por ambiente e argumento.
const EXECUTOR_DA_TELA = `// Gerado por por-conta.mjs. O login é da peça da plataforma.
import { readFileSync } from "node:fs";
const m = await import("${PECAS}/navegador.bundle.mjs");
const { PC_APELIDO: apelido, PC_PROJETO: projeto, PC_PASTA_DO_CARD: pastaDaAtividade, PC_ENTRAR_COMO: entrarComo } = process.env;
const r = await m.executarNaTela({
  navegadorMjs: "${PECAS}/navegador.mjs",
  pastaDaAtividade, apelido, config: m.lerConfigNavegador(projeto), pastaDoProjeto: projeto,
  ...(entrarComo ? { entrarComo } : {}), passos: JSON.parse(readFileSync(process.argv[2], "utf8")),
});
console.log(typeof r.texto === "string" ? r.texto : JSON.stringify(r, null, 1));
process.exit(r.ok ? 0 : 1);
`

function tela (apelido, card, arquivoPassos, entrarComo, ensaio) {
  if (entrarComo !== undefined) validar(entrarComo, /^[\p{L}\p{N}][\p{L}\p{N} ._@-]{0,60}$/u, 'entrarComo')
  if (!arquivoPassos) throw new Erro('falta o passos.json; veja --ajuda')
  const nome = validar(basename(arquivoPassos), /^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/, 'nome do arquivo de passos')
  let passos
  try {
    passos = readFileSync(arquivoPassos, 'utf8')
    JSON.parse(passos)
  } catch { throw new Erro('não li o arquivo de passos como JSON') }

  const projeto = `${RAIZ_VPS}/${apelido}`
  const doCard = `${projeto}/apoio-${card}`
  const destino = `${doCard}/provas/tela`
  const comando = ['env', `PC_APELIDO=${apelido}`, `PC_PROJETO=${projeto}`, `PC_PASTA_DO_CARD=${doCard}`,
    `PC_ENTRAR_COMO=${entrarComo ?? ''}`, 'node', `${destino}/roda-tela-por-conta.mjs`, `${destino}/${nome}`]
  const listar = ['find', `${doCard}/provas`, '-maxdepth', '1', '-type', 'd', '-name', 'tela-*', '-printf', '%f\\0']

  if (ensaio) {
    dizer(`na VPS (${VPS}): ${linhaRemota(['mkdir', '-p', destino])}`)
    dizer(`enviaria por rsync: roda-tela-por-conta.mjs e ${nome} -> ${urlDa(destino)}/`)
    dizer(`rodaria: ${linhaRemota(comando)}`)
    dizer(`traria as pastas tela-* novas de ${doCard}/provas para ${paraLocal(doCard)}/provas`)
    return 'ok: ensaio, nada foi feito'
  }

  // Sem a configuração: a prova só precisa saber se a pasta do projeto é o próprio repositório.
  excluirApoioNaVps({ pastaDoProjeto: projeto, projetoERepo: existeNaVps('-e', `${projeto}/.git`) })
  remoto(['mkdir', '-p', destino], { oQue: 'não criei a pasta da prova na VPS' })
  const tmp = mkdtempSync(join(tmpdir(), 'por-conta-'))
  try {
    writeFileSync(join(tmp, 'roda-tela-por-conta.mjs'), EXECUTOR_DA_TELA)
    writeFileSync(join(tmp, nome), passos)
    rsync(['-rt', `${tmp}/`, `${urlDa(destino)}/`])
  } finally { rmSync(tmp, { recursive: true, force: true }) }

  const antes = new Set(listaNula(remoto(listar, { aceitaFalha: true }).stdout))
  const r = remoto(comando, { aceitaFalha: true })
  dizer(limpar(r.stdout).trimEnd())
  const novas = listaNula(remoto(listar, { aceitaFalha: true }).stdout)
    .filter((n) => !antes.has(n) && /^tela-[A-Za-z0-9._-]+$/.test(n))
  const provas = join(paraLocal(doCard), 'provas')
  mkdirSync(provas, { recursive: true })
  for (const n of novas) {
    rsync(['-a', `${urlDa(`${doCard}/provas/${n}`)}/`, `${provas}/${n}/`])
    dizer(`trazida: ${join(provas, n)}`)
  }
  if (r.status !== 0) throw new Erro(`a prova de tela falhou (${resumoDoErro({ stderr: r.stderr, stdout: r.stdout }).slice(0, 300)})`)
  return `ok: prova de tela feita; ${novas.length} pasta(s) trazida(s)`
}

// ---------------------------------------------------------------- entrada

const AJUDA = `uso: node por-conta.mjs <subcomando>
  <card> é o número do card do Azure ou o id de uma task (T1, P12), no projeto sem Azure; "dados" exige o número.
  Em "trazer" e "devolver", arquivo solto do card é o que o cita como palavra inteira no nome.
  trazer <apelido> [card] [--ensaio]   traz o projeto da VPS (--ensaio: só mostra o plano);
                                       com card, traz também o retrato e os anexos dele
  copia <apelido> <card> <repositorio> [branch]
                                       cria a cópia de trabalho do card (branch padrão task-<card>)
  enviar <apelido> <repositorio> <branch> [--ensaio]
                                       leva a branch para a base do cliente pela VPS.
                                       SÓ DEPOIS DO OK DO JEAN (quem chama é que garante).
                                       Antes do push, declara o commit como nosso à documentação.
                                       Recusa commit com assinatura de agente (Co-Authored-By: Claude e afins).
                                       Depois do push, avança o clone da VPS se ele está na base e limpo; senão, avisa.
  devolver <apelido> <card> [--ensaio] devolve à VPS a pasta do card e os arquivos soltos dele
                                       e apaga a cópia local do retrato e dos anexos.
                                       Projeto que é um repositório só: "devolver" e "tela" põem /apoio-*/ no info/exclude do clone da VPS.
  registrar <apelido> <card> <arquivo.json> [--ensaio]
                                       registra no card o trabalho feito; não abre cartão de permissão.
                                       arquivo: {"assunto","conclusao","documentar"?,"fonte"?,"gravado"?,"decisoes"?,"pendencias"?}
                                       também: "documentar" como lista de até 6 {"fato","fonte"}, "decisoes" (até 8 {"texto","quem","fonte"}) e "pendencias" (["P583"]).
                                       "documentar" (um fato, em frase) e "fonte" só valem juntos; "fonte" é um arquivo só,
                                       como "<Repositório>/<caminho do arquivo>" ou com ":linha" no fim; não é frase nem card.
  pendencia <apelido> <card> <arquivo.json> [--ensaio]
                                       registra na plataforma uma pendência achada no trabalho; não abre cartão de permissão.
                                       arquivo: {"titulo","texto","nivel"?: "importante"|"normal"}
  dados <apelido> <card> <arquivo.json> [--ensaio]
                                       grava dados de teste num lote só, tudo ou nada, só em HML_ e DEV_, sem cartão (só número de card);
                                       --ensaio mostra quantas linhas cada comando mudaria.
                                       arquivo: {"ambiente","porque","comandos":[{"sql","linhasEsperadas"}]}
  tela <apelido> <card> <passos.json> [entrarComo] [--ensaio]
                                       roda a prova de tela na VPS e traz o resultado
  memoria <apelido|geral>              confere a montagem da memória (sai 0 se montada, 3 se não)
ambiente: POR_CONTA_RAIZ (padrão ${RAIZ_REAL}), POR_CONTA_VPS (padrão mikoshi)`

async function principal () {
  const argumentos = process.argv.slice(2)
  if (!argumentos.length || argumentos.includes('--ajuda')) { dizer(AJUDA); return 'ok: ajuda' }
  const bandeiras = argumentos.filter((a) => a.startsWith('--'))
  const [sub, ...p] = argumentos.filter((a) => !a.startsWith('--'))
  const desconhecida = bandeiras.find((b) => b !== '--ensaio')
  const ensaio = bandeiras.includes('--ensaio')
  const formas = { trazer: [1, 2, true], copia: [3, 4, false], enviar: [3, 3, true], devolver: [2, 2, true], tela: [3, 4, true], registrar: [3, 3, true], dados: [3, 3, true], pendencia: [3, 3, true], memoria: [1, 1, false] }
  const forma = Object.hasOwn(formas, sub) ? formas[sub] : null
  if (!forma) throw new Erro('subcomando desconhecido; veja --ajuda')
  // Bandeira que o subcomando não entende é recusada: ignorar um "--ensaio" mal digitado faria a coisa de verdade.
  if (desconhecida || (ensaio && !forma[2])) throw new Erro('opção não aceita neste subcomando; veja --ajuda')
  if (p.length < forma[0] || p.length > forma[1]) throw new Erro(`número de argumentos errado para ${sub}; veja --ajuda`)
  conferirAmbiente()

  if (sub === 'memoria') {
    const alvo = p[0] === 'geral' ? 'geral' : vApelido(p[0])
    if (!memoria(alvo)) throw new Erro('memória não montada; ligue o serviço de montagem', 3)
    return 'ok: memória montada'
  }
  const apelido = vApelido(p[0])
  if (sub === 'trazer') return trazer(apelido, p[1] === undefined ? undefined : vCard(p[1]), ensaio)
  if (sub === 'copia') return copia(apelido, vCard(p[1]), vRepo(p[2]), p[3] === undefined ? undefined : vBranch(p[3]))
  if (sub === 'enviar') return enviar(apelido, vRepo(p[1]), vBranch(p[2]), ensaio)
  if (sub === 'devolver') return devolver(apelido, vCard(p[1]), ensaio)
  if (sub === 'registrar') return registrar(apelido, vCard(p[1]), p[2], ensaio)
  if (sub === 'pendencia') return registrarPendencia(apelido, vCard(p[1]), p[2], ensaio)
  if (sub === 'dados') return dadosDeTeste(apelido, vCard(p[1]), p[2], ensaio)
  return tela(apelido, vCard(p[1]), p[2], p[3], ensaio)
}

principal().then(
  (linha) => console.log(linha),
  (e) => {
    console.log(`erro: ${limpar(e instanceof Erro ? e.message : `inesperado: ${e?.message}`).replace(/\s*\n\s*/g, ' ')}`)
    process.exitCode = e?.codigo || 1
  }
)
