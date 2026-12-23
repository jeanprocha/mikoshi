// O AUXILIAR QUE RODA DENTRO DA INSTÂNCIA. O executor o manda inteiro na linha de comando (`node --input-type=module -e <este
// arquivo> -- <operação> <argumentos em base64>`), então ele NÃO importa vizinhos: só `node:` embutido. É por isso que a
// operação `retrato` junta tudo o que o ciclo precisa saber da instância numa chamada só (um `incus exec` por ciclo parado).
//
// Saída: JSON no stdout (ou bytes crus nas operações `trecho` e `bundle`). Nunca imprime conteúdo de arquivo de `sessoes/` além do
// que a operação pede (`ler`, `trecho`), e nunca o token.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  closeSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const [operacao, argsB64] = process.argv.slice(1)
const a = argsB64 ? JSON.parse(Buffer.from(argsB64, 'base64').toString('utf8')) : {}
// `base` é a raiz configurada (vps.raiz ou o home da instância); sem ela vale o HOME de quem roda. `~/x` é relativo ao HOME.
const BASE =
  typeof a.base === 'string' && a.base
    ? a.base.startsWith('~/')
      ? join(homedir(), a.base.slice(2))
      : a.base
    : homedir()
const HOME = BASE
const SESSOES = join(HOME, 'mikoshi-ponte', 'sessoes')
const SUFIXOS = [
  'pedido.json',
  'resposta.json',
  'recado.json',
  'interromper',
  'repositorios.json',
  'pergunta.json',
  'aviso.json'
]
const PONTOS = [
  '.vermelhos-aceitos.json',
  '.medidas-da-verificacao.json',
  '.ambientes-fora-da-base.json',
  '.ambiente-do-projeto.json'
]
const LIMITE_HASH = 4 * 1024 * 1024
const NOME_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

const seguro = (nome, o = 'nome') => {
  if (typeof nome !== 'string' || !NOME_SEGURO.test(nome) || nome.includes('..'))
    throw new Error(`${o} inválido`)
  return nome
}

/** `c:<sufixo>` (controle da sessão) ou `p:<nome>` (arquivo-ponto de atividades/) para o caminho de verdade. */
function caminhoDoId(id, chave) {
  if (id.startsWith('c:')) {
    const s = id.slice(2)
    if (!SUFIXOS.includes(s)) throw new Error('sufixo fora da lista')
    return join(SESSOES, `${seguro(chave, 'chave')}.${s}`)
  }
  if (id.startsWith('p:')) {
    const n = id.slice(2)
    if (!PONTOS.includes(n)) throw new Error('arquivo-ponto fora da lista')
    return join(HOME, 'atividades', n)
  }
  throw new Error('id desconhecido')
}

function retratoDe(arq) {
  try {
    const st = statSync(arq)
    if (!st.isFile()) return { existe: false }
    let hash = `t:${st.size}:${Math.floor(st.mtimeMs)}`
    if (st.size <= LIMITE_HASH) hash = createHash('sha1').update(readFileSync(arq)).digest('hex')
    return { existe: true, tam: st.size, mtimeMs: Math.floor(st.mtimeMs), hash }
  } catch {
    return { existe: false }
  }
}

const tamanhoDe = (arq) => {
  try {
    return statSync(arq).size
  } catch {
    return 0
  }
}

function listarParaEnvio() {
  // A lista do que um ENVIO leva: os arquivos comuns da pasta `origem` (relativa à casa), sem seguir link nenhum e SEM filtrar por nome
  // (a impressão digital que o dono aprovou é da pasta inteira; quem recusa nome de segredo é a guarda da VPS). A instância não é
  // confiável, mas este é o lado dela: a regra do que PODE sair é conferida de novo no executor; aqui o que importa é não seguir
  // link para fora e parar nos tetos (200 MB e 5000 arquivos) sem listar o resto do disco.
  const apelido = a.apelido
  const segs = typeof a.origem === 'string' && a.origem.length <= 300 ? a.origem.split('/') : []
  const simples = segs.length >= 3 && segs.every((x) => /^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(x))
  const noProjeto = simples && segs[0] === 'projetos' && segs[1] === apelido
  const naProva = simples && segs[0] === 'atividades' && segs[1] === a.slug && segs[2] === 'provas'
  if (typeof apelido !== 'string' || !(noProjeto || naProva)) {
    saida({ ok: false, motivo: 'a origem não é uma pasta desta atividade' })
    return
  }
  const raizReal = (rel) => {
    try {
      return realpathSync(join(HOME, rel))
    } catch {
      return null
    }
  }
  const dir = raizReal(a.origem)
  const casa = raizReal(noProjeto ? `projetos/${apelido}` : `atividades/${a.slug}/provas`)
  if (!dir || !casa || (dir !== casa && !dir.startsWith(`${casa}/`))) {
    saida({
      ok: false,
      motivo: 'a origem não existe, ou é um link que sai da pasta da atividade'
    })
    return
  }
  const TOTAL = 200 * 1024 * 1024
  const ARQUIVOS = 5000
  const arquivos = []
  let bytes = 0
  let estourou = null
  const andar = (d, prefixo) => {
    let entradas = []
    try {
      entradas = readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entradas) {
      if (estourou) return
      const rel = prefixo ? `${prefixo}/${e.name}` : e.name
      if (e.isDirectory()) andar(join(d, e.name), rel)
      else if (e.isFile()) {
        let tam = 0
        try {
          tam = lstatSync(join(d, e.name)).size
        } catch {
          continue // sumiu no meio da listagem
        }
        arquivos.push(rel)
        bytes += tam
        if (arquivos.length > ARQUIVOS) estourou = `mais de ${ARQUIVOS} arquivos`
        else if (bytes > TOTAL) estourou = `mais de ${TOTAL / (1024 * 1024)} MB`
      }
    }
  }
  andar(dir, '')
  if (estourou) saida({ ok: false, motivo: `a pasta tem ${estourou}: nada foi copiado` })
  else saida({ ok: true, arquivos, bytes })
}

/** Todos os arquivos de uma pasta: `{ 'rel/caminho': 'tam:mtimeSeg' }`. Só arquivos comuns (links e pastas vazias não contam). */
function listarPasta(raiz) {
  const lista = {}
  const andar = (dir, prefixo) => {
    let entradas = []
    try {
      entradas = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entradas) {
      const rel = prefixo ? `${prefixo}/${e.name}` : e.name
      const cam = join(dir, e.name)
      if (e.isDirectory()) andar(cam, rel)
      else if (e.isFile()) {
        try {
          const st = lstatSync(cam)
          lista[rel] = `${st.size}:${Math.floor(st.mtimeMs / 1000)}`
        } catch {
          // sumiu no meio da listagem
        }
      }
    }
  }
  andar(raiz, '')
  return lista
}

/** Assinatura barata de uma pasta: mtime mais novo, contagem e bytes (pega criação, alteração e remoção). */
function assinaturaDaPasta(raiz) {
  let novo = 0
  let n = 0
  let bytes = 0
  const andar = (dir) => {
    let entradas = []
    try {
      entradas = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entradas) {
      const cam = join(dir, e.name)
      if (e.isDirectory()) andar(cam)
      else if (e.isFile()) {
        try {
          const st = lstatSync(cam)
          n++
          bytes += st.size
          if (st.mtimeMs > novo) novo = st.mtimeMs
        } catch {
          // idem
        }
      }
    }
  }
  andar(raiz)
  return `${Math.floor(novo)}:${n}:${bytes}`
}

function pastasDe(raiz) {
  const r = {}
  let nomes = []
  try {
    nomes = readdirSync(raiz, { withFileTypes: true })
  } catch {
    return r
  }
  for (const e of nomes)
    if (e.isDirectory() && !e.name.startsWith('.'))
      r[e.name] = assinaturaDaPasta(join(raiz, e.name))
  return r
}

function git(repo, args) {
  const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : null
}

function refsDe(rel) {
  const repo = join(HOME, rel)
  if (!existsSync(join(repo, '.git'))) return null
  const heads = {}
  for (const linha of (
    git(repo, ['for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads']) ?? ''
  ).split('\n')) {
    const [ref, sha] = linha.split(' ')
    if (ref && sha) heads[ref.replace(/^refs\/heads\//, '')] = sha
  }
  // As remotas (`refs/remotes/origin/*`): o retrato inicial delas é o que diz se uma branch já existia no remoto do cliente quando
  // a atividade nasceu, e o git a pedido as mantém iguais às do clone da VPS.
  const remotas = {}
  for (const linha of (
    git(repo, ['for-each-ref', '--format=%(refname) %(objectname)', 'refs/remotes/origin']) ?? ''
  ).split('\n')) {
    const [ref, sha] = linha.split(' ')
    if (ref && sha) remotas[ref.replace(/^refs\/remotes\/origin\//, '')] = sha
  }
  return { head: git(repo, ['symbolic-ref', '--short', '-q', 'HEAD']), heads, remotas }
}

function escreverAtomico(destino, dados) {
  mkdirSync(dirname(destino), { recursive: true })
  const tmp = `${destino}.exec-${process.pid}-${Date.now()}`
  writeFileSync(tmp, dados)
  renameSync(tmp, destino)
}

function lerTudoDoStdin() {
  const partes = []
  const buf = Buffer.alloc(1 << 16)
  for (;;) {
    let n = 0
    try {
      n = readSync(0, buf, 0, buf.length, null)
    } catch (e) {
      if (e.code === 'EAGAIN') continue
      if (e.code === 'EOF') break
      throw e
    }
    if (n === 0) break
    partes.push(Buffer.from(buf.subarray(0, n)))
  }
  return Buffer.concat(partes)
}

const saida = (obj) => process.stdout.write(JSON.stringify(obj))
const sha1 = (dados) => createHash('sha1').update(dados).digest('hex')

/** Caminho relativo seguro dentro do HOME da instância (repositório ou arquivo da `.IA`). */
function relSeguro(rel, o = 'caminho') {
  if (
    typeof rel !== 'string' ||
    !rel ||
    rel.startsWith('/') ||
    rel.includes('\\') ||
    rel.includes('\0') ||
    rel.split('/').some((p) => !p || p === '.' || p === '..')
  )
    throw new Error(`${o} inválido`)
  return rel
}

const LIMITE_IA = 4 * 1024 * 1024
const PASTAS_IA = ['.IA', 'docs/.IA']
// Fora das pastas, só estes dois nomes e só na raiz de cada raiz (o git os devolve pela branch quando os rastreia).
const ARQUIVOS_DA_RAIZ_IA = ['CLAUDE.md', 'AGENTS.md']

/**
 * Os arquivos da base de conhecimento que NÃO estão no git, por repositório: `{ rel: { 'caminho': sha1 } }`. Num repositório são os
 * "outros" do git (inclusive os ignorados) debaixo de `.IA` e `docs/.IA`; fora de repositório (a pasta do projeto), tudo que está
 * debaixo de `.IA` e de `docs/.IA`, por caminhada (o `ls-files` do git só vale dentro de um repositório). Arquivo comum só (nada de link) e até 4 MB: o maior não é devolvido e vem em `grandes`.
 */
function retratoDaIA(rels) {
  const r = {}
  const grandes = []
  const tamanhos = {} // o executor decide por aqui quais cabem na cópia de base (mescla), sem ler arquivo à toa
  for (const rel of rels) {
    const raiz = join(HOME, relSeguro(rel, 'repositório'))
    if (!existsSync(raiz)) continue
    let nomes
    if (existsSync(join(raiz, '.git'))) {
      const pathspec = [...PASTAS_IA, ...ARQUIVOS_DA_RAIZ_IA]
      const g = spawnSync('git', ['-C', raiz, 'ls-files', '--others', '-z', '--', ...pathspec], {
        maxBuffer: 1 << 26
      })
      if (g.status !== 0) continue
      nomes = g.stdout.toString('utf8').split('\0').filter(Boolean)
    } else {
      nomes = []
      const andar = (dir, prefixo) => {
        let entradas = []
        try {
          entradas = readdirSync(dir, { withFileTypes: true })
        } catch {
          return
        }
        for (const e of entradas) {
          // `node_modules` e a pasta do git nunca são base de conhecimento. Link (de arquivo ou de pasta) não é seguido: `isDirectory()` é falso para ele e o
          // `lstat` abaixo o descarta, então nenhum caminho sai da `.IA`.
          if (e.isDirectory()) {
            if (e.name !== 'node_modules' && e.name !== '.git')
              andar(join(dir, e.name), `${prefixo}/${e.name}`)
          } else nomes.push(`${prefixo}/${e.name}`)
        }
      }
      // As DUAS pastas, como no git (`PASTAS_IA`): a pasta de um projeto de vários repositórios não é um repositório e tem a `.IA` e a `docs/.IA` dela.
      for (const pasta of PASTAS_IA) andar(join(raiz, pasta), pasta)
      // O `lstat` abaixo descarta o que não é arquivo comum (link, pasta) e o que não existe.
      nomes.push(...ARQUIVOS_DA_RAIZ_IA)
    }
    const arquivos = {}
    tamanhos[rel] = {}
    for (const caminho of nomes) {
      try {
        const st = lstatSync(join(raiz, caminho))
        if (!st.isFile()) continue
        if (st.size > LIMITE_IA) grandes.push(`${rel}/${caminho}`)
        else {
          arquivos[caminho] = sha1(readFileSync(join(raiz, caminho)))
          tamanhos[rel][caminho] = st.size
        }
      } catch {
        // sumiu no meio
      }
    }
    r[rel] = arquivos
  }
  return { repos: r, grandes, tamanhos }
}

/** `esquema://usuario[:senha]@` -> `esquema://` (a URL de remoto que carrega credencial). */
const COM_CREDENCIAL = /^([A-Za-z][A-Za-z0-9+.-]*:\/\/)[^/@?#\s]*@/
const URL_COM_CREDENCIAL = /[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/@?#\s]*@/

/**
 * Tira do `.git/config` do clone o que daria à instância acesso ao remoto do cliente: toda seção `credential.*`, os cabeçalhos
 * `http.*.extraheader` (token em `Authorization`) e o `usuario[:senha]@` das URLs dos remotos. A instância não tem rede até o
 * cliente: quem fala com ele é o executor, pelo clone da VPS. Nunca devolve nem imprime URL: só contagens.
 * `insteadOf` com credencial não tem como ser reescrito (a credencial está no NOME da chave): vira aviso e o executor recusa.
 */
function sanearGit(repo) {
  const cfg = (...args) =>
    spawnSync('git', ['-C', repo, 'config', '--local', ...args], { encoding: 'utf8' })
  const lista = cfg('-z', '--list')
  if (lista.status !== 0) return { erro: 'não consegui ler o .git/config' }
  const entradas = lista.stdout
    .split('\0')
    .filter(Boolean)
    .map((e) => {
      const i = e.indexOf('\n')
      return i < 0 ? [e, ''] : [e.slice(0, i), e.slice(i + 1)]
    })
  const r = { credenciais: 0, cabecalhos: 0, urls: 0, insteadOfComCredencial: false }
  const secoes = new Set()
  for (const [k] of entradas)
    if (k.startsWith('credential.')) secoes.add(k.slice(0, k.lastIndexOf('.')))
  for (const sec of secoes) {
    cfg('--remove-section', sec)
    r.credenciais++
  }
  for (const k of new Set(entradas.map(([k]) => k))) {
    if (/^http\..*extraheader$/i.test(k)) {
      cfg('--unset-all', k)
      r.cabecalhos++
    }
  }
  const porChave = new Map()
  for (const [k, v] of entradas) porChave.set(k, [...(porChave.get(k) ?? []), v])
  for (const [k, valores] of porChave) {
    if (
      /^url\..*\.(pushinsteadof|insteadof)$/i.test(k) &&
      (URL_COM_CREDENCIAL.test(k) || valores.some((v) => URL_COM_CREDENCIAL.test(v)))
    )
      r.insteadOfComCredencial = true
    if (!/^remote\..+\.(url|pushurl)$/i.test(k)) continue
    const limpos = valores.map((v) => v.replace(COM_CREDENCIAL, '$1'))
    if (limpos.every((v, i) => v === valores[i])) continue
    cfg('--unset-all', k)
    for (const v of limpos) cfg('--add', k, v)
    r.urls++
  }
  return r
}

const REF_PARTE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,200}$/
const refOk = (r) =>
  typeof r === 'string' &&
  REF_PARTE.test(r) &&
  !r.includes('..') &&
  !r.includes('//') &&
  !r.endsWith('/') &&
  !r.endsWith('.lock')
const SHA40 = /^[0-9a-f]{40}$/
/** As únicas refs que o git a pedido mexe na instância: as remotas de `origin` e as temporárias de uma ação. */
const refDeAcaoOk = (r) => refOk(r) && /^refs\/(remotes\/origin|mikoshi\/acao)\/./.test(r)
const repoDaAcao = (rel) => {
  const repo = join(HOME, relSeguro(rel, 'repositório'))
  if (!existsSync(join(repo, '.git'))) throw new Error('não é um repositório git')
  return repo
}
/** Dos shas dados, os que são commits que este repositório TEM (uma única chamada ao git). */
function commitsQueExistem(repo, shas) {
  const lista = [...new Set(shas.filter((x) => SHA40.test(x)))]
  if (!lista.length) return []
  const r = spawnSync('git', ['-C', repo, 'cat-file', '--batch-check'], {
    input: lista.map((x) => `${x}^{commit}`).join('\n') + '\n',
    encoding: 'utf8',
    maxBuffer: 1 << 26
  })
  const linhas = String(r.stdout ?? '').split('\n')
  return lista.filter(
    (_, i) => linhas[i] && !/ missing$/.test(linhas[i]) && / commit /.test(linhas[i])
  )
}

/** `de` é ancestral de `para` (ou igual)? */
function ehAncestral(repo, de, para) {
  return spawnSync('git', ['-C', repo, 'merge-base', '--is-ancestor', de, para]).status === 0
}
/** Os commits de `ate` que `de` não tem: até 10 linhas "sha curto autor: assunto" (uma linha, sem controle) e o total. */
function commitsEntre(repo, de, ate) {
  const linhas = (
    git(repo, ['log', '--max-count=10', '--format=%h %an: %s', `${de}..${ate}`]) ?? ''
  )
    .split('\n')
    .filter(Boolean)
    // eslint-disable-next-line no-control-regex
    .map((l) => l.replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 160))
  const total = Number(git(repo, ['rev-list', '--count', `${de}..${ate}`])) || linhas.length
  return { commits: linhas, total }
}

/** O avanço rápido da branch da instância (ver a operação `avancar-branch`). Nunca lança por causa do git: devolve `{ ok, erro, commits, total }`. */
function avancarBranch(repo, branch, para) {
  const ref = `refs/heads/${branch}`
  const falha = (erro) => ({ ok: false, erro, commits: [] })
  const atual = git(repo, ['rev-parse', '-q', '--verify', ref])
  if (!atual) return falha(`a branch ${branch} não existe na instância`)
  if (!commitsQueExistem(repo, [para]).length)
    return falha(`a instância não tem o commit ${para.slice(0, 8)}`)
  if (atual === para) return { ok: true, commits: [], total: 0 }
  if (!ehAncestral(repo, atual, para))
    return falha(
      `a ponta atual da branch (${atual.slice(0, 8)}) não é ancestral de ${para.slice(0, 8)}: não é avanço rápido`
    )
  const { commits, total } = commitsEntre(repo, atual, para)
  const emUso = git(repo, ['symbolic-ref', '--short', '-q', 'HEAD']) === branch
  if (emUso) {
    // Sem o `git()` do arquivo: ele apara a saída, e o espaço do começo da primeira linha (" M arquivo") faz parte do formato.
    const sujos = String(
      spawnSync('git', ['-C', repo, 'status', '--porcelain', '--untracked-files=no'], {
        encoding: 'utf8'
      }).stdout ?? ''
    )
      .split('\n')
      .filter(Boolean)
    if (sujos.length)
      return falha(
        `a branch ${branch} está em uso e a árvore de trabalho tem mudança em arquivo rastreado (${sujos
          .slice(0, 5)
          .map((l) => l.slice(3))
          .join(
            ', '
          )}${sujos.length > 5 ? ', ...' : ''}): commite ou descarte antes de levar o commit de fora`
      )
    const m = spawnSync('git', ['-C', repo, 'merge', '--ff-only', '-q', para], {
      encoding: 'utf8'
    })
    if (m.status !== 0)
      return falha(
        `o merge --ff-only não passou: ${
          String(m.stderr || m.stdout)
            .trim()
            .split('\n')
            .slice(-1)[0]
        }`
      )
  } else {
    // Outra árvore de trabalho (`git worktree`) com a branch em uso: mexer na ref deixaria os arquivos dela fora de lugar.
    const outra = (git(repo, ['worktree', 'list', '--porcelain']) ?? '')
      .split('\n\n')
      .find((bloco) => bloco.split('\n').includes(`branch ${ref}`))
    if (outra)
      return falha(
        `a branch ${branch} está em uso em outra árvore de trabalho (${outra.split('\n')[0].replace(/^worktree /, '')})`
      )
    const u = spawnSync('git', ['-C', repo, 'update-ref', ref, para, atual], {
      encoding: 'utf8'
    })
    if (u.status !== 0)
      return falha(
        `a branch mudou durante a troca: ${String(u.stderr).trim().split('\n').slice(-1)[0]}`
      )
  }
  return { ok: true, commits, total }
}

try {
  if (operacao === 'retrato') {
    const chave = seguro(a.chave, 'chave')
    const arquivos = {}
    for (const s of SUFIXOS) arquivos[`c:${s}`] = retratoDe(join(SESSOES, `${chave}.${s}`))
    for (const p of PONTOS) arquivos[`p:${p}`] = retratoDe(join(HOME, 'atividades', p))
    // "De pé" é o que o comando de vida do executor diz (padrão: `tmux has-session -t mikoshi-<chave>`).
    const viva = a.vivaCmd
      ? spawnSync('sh', ['-c', a.vivaCmd], { stdio: 'ignore' }).status === 0
      : false
    // O pedido de git a pedido da ponte (`<chave>.acao.json`) vem no MESMO retrato (sem um `incus exec` a mais por ciclo). É lido
    // ANTES das refs: a ponte commita e só depois pede, então as refs lidas a seguir já têm o que ela quer publicar.
    let acao = null
    try {
      const arqAcao = join(SESSOES, `${chave}.acao.json`)
      const st = statSync(arqAcao)
      if (st.isFile())
        acao = st.size <= 64 * 1024 ? { texto: readFileSync(arqAcao, 'utf8') } : { grande: true }
    } catch {
      // sem pedido
    }
    // O pedido de leitura do ambiente do cliente (`<chave>.acao-amb.json`) é OUTRO canal, com o seu próprio arquivo de resultado. Pedido
    // grande demais não se lê inteiro, mas o `id` (nos primeiros bytes) deixa o executor responder a recusa em vez de a ponte esperar.
    let acaoAmb = null
    try {
      const arq = join(SESSOES, `${chave}.acao-amb.json`)
      const st = statSync(arq)
      if (st.isFile()) {
        if (st.size <= 64 * 1024) acaoAmb = { texto: readFileSync(arq, 'utf8') }
        else {
          // O `id` costuma abrir o arquivo, mas a ordem das chaves não é contrato: olha o começo e o fim.
          const fd = openSync(arq, 'r')
          const ponta = (de) => {
            const b = Buffer.alloc(2048)
            return b.toString('utf8', 0, readSync(fd, b, 0, b.length, de))
          }
          const trechos = [ponta(0), ponta(Math.max(0, st.size - 2048))]
          closeSync(fd)
          const id = trechos
            .map((x) => /"id"\s*:\s*"([A-Za-z0-9-]{8,64})"/.exec(x)?.[1])
            .find(Boolean)
          acaoAmb = { grande: true, id: id ?? null }
        }
      }
    } catch {
      // sem pedido
    }
    const repos = {}
    for (const rel of a.repos ?? []) repos[rel] = refsDe(rel)
    saida({
      acao,
      acaoAmb,
      arquivos,
      jsonl: { tam: tamanhoDe(join(SESSOES, `${chave}.jsonl`)) },
      err: { tam: tamanhoDe(join(SESSOES, `${chave}.err`)) },
      viva,
      // `atividades` ANTES de `backlog`: o fechamento é um rename, e lendo nesta ordem nunca se vê "nenhuma das duas" por uma volta.
      pastas: {
        atividades: pastasDe(join(HOME, 'atividades')),
        backlog: pastasDe(join(HOME, 'backlog'))
      },
      repos
    })
  } else if (operacao === 'ler') {
    const r = {}
    for (const id of a.ids) {
      const ret = retratoDe(caminhoDoId(id, a.chave))
      if (!ret.existe) r[id] = { existe: false }
      else {
        const dados = readFileSync(caminhoDoId(id, a.chave))
        r[id] = {
          existe: true,
          b64: dados.toString('base64'),
          hash: createHash('sha1').update(dados).digest('hex')
        }
      }
    }
    saida(r)
  } else if (operacao === 'aplicar') {
    // Cada item: gravar (temporário + rename: o fs.watch da ponte vê o arquivo inteiro) ou apagar.
    const r = {}
    // Os itens vêm no stdin (`{ itens }`): pela linha de comando um arquivo de uns 20 KB já passava do teto de um argumento. `a.itens` fica para quem ainda manda assim.
    const itens = a.itens ?? JSON.parse(lerTudoDoStdin().toString('utf8')).itens
    for (const { id, b64 } of itens) {
      const cam = caminhoDoId(id, a.chave)
      if (b64 == null) {
        rmSync(cam, { force: true })
        r[id] = { existe: false }
      } else {
        const dados = Buffer.from(b64, 'base64')
        escreverAtomico(cam, dados)
        r[id] = { existe: true, hash: createHash('sha1').update(dados).digest('hex') }
      }
    }
    saida(r)
  } else if (operacao === 'trecho') {
    // Bytes crus de `[de, de+max)` do .jsonl ou do .err.
    const arq = join(
      SESSOES,
      `${seguro(a.chave, 'chave')}.${a.arquivo === 'err' ? 'err' : 'jsonl'}`
    )
    const fd = openSync(arq, 'r')
    try {
      const buf = Buffer.alloc(a.max)
      const n = readSync(fd, buf, 0, a.max, a.de)
      process.stdout.write(buf.subarray(0, n))
    } finally {
      closeSync(fd)
    }
  } else if (operacao === 'escrever-bruto') {
    // A semeadura do .jsonl/.err no lançamento: o conteúdo vem no stdin e SUBSTITUI o arquivo local (a instância é nova ou o
    // arquivo é cópia de um estado anterior da VPS).
    const arq = join(
      SESSOES,
      `${seguro(a.chave, 'chave')}.${a.arquivo === 'err' ? 'err' : 'jsonl'}`
    )
    escreverAtomico(arq, lerTudoDoStdin())
    saida({ ok: true, tam: tamanhoDe(arq) })
  } else if (operacao === 'listar') {
    const raiz = a.raiz === 'backlog' ? 'backlog' : 'atividades'
    saida({ lista: listarPasta(join(HOME, raiz, seguro(a.slug, 'slug'))) })
  } else if (operacao === 'listar-envio') {
    listarParaEnvio()
  } else if (operacao === 'estado-da-atividade') {
    // O `estado` que a ponte deixou em `atividades/<slug>/atividade.json` (null: sem arquivo ou ilegível). O executor só o lê para
    // saber se uma atividade `registrada` chegou a ser assumida; quem muda o estado é sempre a ponte.
    let estado = null
    try {
      estado =
        JSON.parse(
          readFileSync(join(HOME, 'atividades', seguro(a.slug, 'slug'), 'atividade.json'), 'utf8')
        ).estado ?? null
    } catch {
      // sem arquivo ou JSON quebrado
    }
    saida({ estado })
  } else if (operacao === 'ia-retrato') {
    saida(retratoDaIA(a.repos ?? []))
  } else if (operacao === 'ia-ler') {
    // O conteúdo dos arquivos da `.IA` pedidos (só os que `ia-retrato` listaria: debaixo de `.IA` ou `docs/.IA`).
    const raiz = join(HOME, relSeguro(a.repo, 'repositório'))
    const r = {}
    for (const caminho of a.caminhos ?? []) {
      relSeguro(caminho)
      if (!/^((\.IA|docs\/\.IA)\/|(CLAUDE|AGENTS)\.md$)/.test(caminho))
        throw new Error('caminho fora da .IA')
      // Nunca por um link: o arquivo lido tem de ser comum (o retrato já os descarta; aqui vale para pedido feito à mão).
      if (!lstatSync(join(raiz, caminho)).isFile()) throw new Error('caminho não é arquivo comum')
      const dados = readFileSync(join(raiz, caminho))
      r[caminho] = { b64: dados.toString('base64'), hash: sha1(dados) }
    }
    saida(r)
  } else if (operacao === 'git-refs') {
    const info = refsDe(relSeguro(a.repo, 'repositório'))
    saida(
      info ? { heads: info.heads, remotas: info.remotas } : { erro: 'não é um repositório git' }
    )
  } else if (operacao === 'bundle-refs') {
    // Bundle de refs completas (para o `push` de um sha que não está em branch nenhuma e para o `fetch` que chega do clone da VPS).
    // `criar` põe antes uma ref temporária `refs/mikoshi/acao/<id>` no sha pedido. Os shas que a outra ponta já tem vêm no STDIN
    // (um por linha; lista grande não cabe na linha de comando do ssh) e entram como `^sha`, só os que este repositório conhece.
    const repo = repoDaAcao(a.repo)
    const refs = a.refs ?? []
    if (!refs.length || !refs.every(refDeAcaoOk)) throw new Error('refs inválidas')
    if (a.criar) {
      const { ref, sha } = a.criar
      if (!refDeAcaoOk(ref) || !ref.startsWith('refs/mikoshi/acao/') || !SHA40.test(sha))
        throw new Error('ref temporária inválida')
      if (!commitsQueExistem(repo, [sha]).length) {
        process.stderr.write('a instância não tem esse commit')
        process.exit(4)
      }
      spawnSync('git', ['-C', repo, 'update-ref', ref, sha])
    }
    const excluir = commitsQueExistem(repo, lerTudoDoStdin().toString('utf8').split('\n'))
    const r = spawnSync(
      'git',
      ['-C', repo, 'bundle', 'create', '-', ...refs, ...excluir.map((x) => `^${x}`)],
      // LC_ALL=C: o código 3 (pacote vazio) sai de um regex na mensagem do git, que fala a língua do host ("Recusando criar pacote vazio").
      { maxBuffer: 1 << 30, env: { ...process.env, LC_ALL: 'C' } }
    )
    if (r.status !== 0) {
      const erro = String(r.stderr ?? '')
      process.stderr.write(erro)
      process.exit(/empty bundle/i.test(erro) ? 3 : 1)
    }
    process.stdout.write(r.stdout)
  } else if (operacao === 'aplicar-bundle') {
    // Aplica o bundle do stdin: cada `{ de, para }` vira `+de:para` (só refs remotas de `origin` ou temporárias de ação).
    const repo = repoDaAcao(a.repo)
    const mapa = a.mapa ?? []
    if (!mapa.length || !mapa.every((m) => refOk(m.de) && refDeAcaoOk(m.para)))
      throw new Error('mapa de refs inválido')
    const arq = join(tmpdir(), `mk-bundle-${process.pid}-${Date.now()}`)
    writeFileSync(arq, lerTudoDoStdin())
    try {
      const r = spawnSync(
        'git',
        [
          '-C',
          repo,
          'fetch',
          '--no-tags',
          '--no-write-fetch-head',
          arq,
          ...mapa.map((m) => `+${m.de}:${m.para}`)
        ],
        { encoding: 'utf8' }
      )
      saida({
        ok: r.status === 0,
        erro:
          String(r.stderr ?? '')
            .trim()
            .split('\n')
            .slice(-1)[0] ?? ''
      })
    } finally {
      rmSync(arq, { force: true })
    }
  } else if (operacao === 'definir-refs') {
    // Põe (sha) ou apaga (null) refs remotas/temporárias e marca o upstream das branches publicadas (`branch.<b>.remote/merge`).
    const repo = repoDaAcao(a.repo)
    const erros = []
    for (const [nome, sha] of Object.entries(a.refs ?? {})) {
      if (!refDeAcaoOk(nome) || (sha !== null && !SHA40.test(sha))) throw new Error('ref inválida')
      const r = spawnSync(
        'git',
        ['-C', repo, 'update-ref', ...(sha === null ? ['-d', nome] : [nome, sha])],
        { encoding: 'utf8' }
      )
      if (r.status !== 0)
        erros.push(
          `${nome}: ${
            String(r.stderr ?? '')
              .trim()
              .split('\n')
              .slice(-1)[0]
          }`
        )
    }
    for (const b of a.upstream ?? []) {
      if (!refOk(b)) throw new Error('branch inválida')
      spawnSync('git', ['-C', repo, 'config', `branch.${b}.remote`, 'origin'])
      spawnSync('git', ['-C', repo, 'config', `branch.${b}.merge`, `refs/heads/${b}`])
    }
    saida({ ok: erros.length === 0, erros })
  } else if (operacao === 'comparar-commits') {
    // Só leitura: como cada ponta de FORA da instância (a do remoto e a do clone da VPS, que o executor já trouxe para cá) se põe diante
    // do `sha` da branch da instância. `a-frente` = a de fora descende dele (avanço rápido), `atras` = ele já a contém, `divergiu` = cada
    // lado tem commit que o outro não tem. `commits` são os de fora que a instância não tem (`sha..ponta`, até 10, mais o total).
    const repo = repoDaAcao(a.repo)
    if (!SHA40.test(a.sha)) throw new Error('sha inválido')
    const nomes = Object.keys(a.pontas ?? {})
    if (nomes.some((n) => n !== 'remoto' && n !== 'vps')) throw new Error('ponta inválida')
    const pontas = {}
    for (const n of nomes) {
      const ponta = a.pontas[n]
      if (ponta == null) continue
      if (!SHA40.test(ponta)) throw new Error('sha inválido')
      pontas[n] = ponta
    }
    const existem = commitsQueExistem(repo, [...Object.values(pontas)])
    const relacaoDe = (de, para) =>
      de === para
        ? 'igual'
        : ehAncestral(repo, de, para)
          ? 'a-frente'
          : ehAncestral(repo, para, de)
            ? 'atras'
            : 'divergiu'
    const r = {}
    for (const [n, ponta] of Object.entries(pontas)) {
      if (!existem.includes(ponta)) {
        r[n] = { existe: false }
        continue
      }
      r[n] = { existe: true, relacao: relacaoDe(a.sha, ponta), ...commitsEntre(repo, a.sha, ponta) }
    }
    r.entre =
      pontas.remoto && pontas.vps && existem.includes(pontas.remoto) && existem.includes(pontas.vps)
        ? relacaoDe(pontas.vps, pontas.remoto)
        : null
    saida(r)
  } else if (operacao === 'avancar-branch') {
    // Leva a branch da instância para `para` SÓ por avanço rápido (o commit feito fora da instância, já trazido por bundle). Nada de
    // `reset`/`--force`: a ponta atual tem de ser ancestral de `para`, senão não mexe. A branch em uso (HEAD) exige a árvore de trabalho
    // sem mudança em arquivo rastreado (o `merge --ff-only` reescreve os arquivos); a que não está em uso vira um `update-ref` com o
    // valor antigo (se a Arquiteta commitar nela no meio, a troca não acontece). Branch em uso por OUTRA árvore de trabalho não se mexe.
    const repo = repoDaAcao(a.repo)
    if (!refOk(a.branch) || !SHA40.test(a.para)) throw new Error('branch ou sha inválido')
    saida(avancarBranch(repo, a.branch, a.para))
  } else if (operacao === 'acao-gravar') {
    // O resultado do pedido (atômico), e só DEPOIS o `.acao.json` some: a ponte espera o resultado, não o sumiço do pedido. O pedido
    // só é apagado se ainda for o MESMO id (um novo pedido que a ponte já tenha escrito não pode ser perdido).
    // `canal: 'amb'` é o pedido de ambiente (`.acao-amb.json` / `.acao-amb-resultado.json`); o outro é o do git. Nos DOIS o resultado vem no
    // STDIN: a linha de comando já leva o código deste arquivo (uns 40 KB em base64) e um argumento do Linux (incus exec / ssh) passa de
    // 131 072 bytes com facilidade (a saída de git de 64 KB, com escapes de JSON e base64, quase o enchia sozinha: E2BIG e a ponte esperava até o tempo).
    const base = join(SESSOES, seguro(a.chave, 'chave'))
    const canal = a.canal === 'amb' ? '.acao-amb' : '.acao'
    const resultado = JSON.parse(lerTudoDoStdin().toString('utf8'))
    escreverAtomico(`${base}${canal}-resultado.json`, JSON.stringify(resultado))
    try {
      if (JSON.parse(readFileSync(`${base}${canal}.json`, 'utf8')).id === resultado.id)
        rmSync(`${base}${canal}.json`, { force: true })
    } catch {
      // sem pedido, ou JSON ilegível (a ponte o reescreve)
    }
    saida({ ok: true })
  } else if (operacao === 'ficha-gravar') {
    // Em `acessos/` da instância só pode existir o que o executor pôs: `acessos/<apelido>/ACESSOS.md` (a ficha sintética) e
    // `acessos/<apelido>/decisoes.json` (as decisões do dono, no stdin quando `comDecisoes`), cada um independente do outro. TUDO o
    // mais some (`_contas`, `vpn`, `bin`, uma ficha de verdade que a imagem trouxesse). Atômico, arquivo 600 e pasta 700.
    const apelido = seguro(a.apelido, 'apelido')
    const raiz = join(HOME, 'acessos')
    rmSync(raiz, { recursive: true, force: true })
    // Revalida aqui também: o que chega no stdin passou pelo executor, mas a regra da forma é desta pasta. Inválido não grava.
    let decisoes = null
    let total = 0
    if (a.comDecisoes === true) {
      try {
        const o = JSON.parse(lerTudoDoStdin().toString('utf8'))
        if (o && typeof o === 'object' && !Array.isArray(o) && Array.isArray(o.decisoes)) {
          decisoes = JSON.stringify(o)
          total = o.decisoes.length
        }
      } catch {
        // ilegível: sem decisões
      }
    }
    // Os nomes do ambiente (sem segredo) vêm nos argumentos (são pequenos) e a forma é conferida aqui também: nada a mais passa.
    let nomes = null
    const n = a.nomes
    if (n && typeof n === 'object' && !Array.isArray(n)) {
      const v = n.vpn
      const prefixosOk =
        Array.isArray(n.prefixosDoBanco) &&
        n.prefixosDoBanco.length <= 20 &&
        n.prefixosDoBanco.every((x) => typeof x === 'string' && /^[A-Z0-9_]{1,40}$/.test(x))
      const vpnOk =
        v === undefined ||
        (v &&
          typeof v === 'object' &&
          !Array.isArray(v) &&
          Object.keys(v).every((k) => k === 'tipo' || k === 'ligarNaAtividade') &&
          typeof v.tipo === 'string' &&
          /^[a-z0-9-]{1,20}$/.test(v.tipo) &&
          typeof v.ligarNaAtividade === 'boolean')
      if (
        prefixosOk &&
        vpnOk &&
        Object.keys(n).every((k) => k === 'prefixosDoBanco' || k === 'vpn')
      )
        nomes = JSON.stringify({
          prefixosDoBanco: n.prefixosDoBanco,
          ...(v !== undefined
            ? { vpn: { tipo: v.tipo, ligarNaAtividade: v.ligarNaAtividade } }
            : {})
        })
    }
    const grava = (dir, nome, dados) => {
      const tmp = join(dir, `.${nome}.tmp-${process.pid}`)
      writeFileSync(tmp, dados, { mode: 0o600 })
      chmodSync(tmp, 0o600)
      renameSync(tmp, join(dir, nome))
    }
    if (typeof a.markdown === 'string' || decisoes !== null || nomes !== null) {
      const dir = join(raiz, apelido)
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      chmodSync(raiz, 0o700)
      chmodSync(dir, 0o700)
      if (typeof a.markdown === 'string') grava(dir, 'ACESSOS.md', a.markdown)
      if (decisoes !== null) grava(dir, 'decisoes.json', decisoes)
      if (nomes !== null) grava(dir, 'nomes-do-ambiente.json', nomes)
    }
    saida({
      ok: true,
      gravada: typeof a.markdown === 'string',
      decisoes: decisoes !== null ? total : null,
      nomes: nomes !== null
    })
  } else if (operacao === 'fatos-gravar') {
    // Os fatos de ambiente do projeto (stdin, texto) viram um ARQUIVO COMUM `claude/<apelido>/fatos-de-ambiente.md`, 600. Na VPS ele
    // é um link para a memória do Claude Code; aqui nunca: a instância não tem essa memória, e um link da imagem no mesmo
    // caminho é TROCADO pelo `rename` (que não segue o link), e a escrita nunca vai parar em outro lugar. Revalida o texto aqui também.
    const apelido = seguro(a.apelido, 'apelido')
    const dados = lerTudoDoStdin()
    if (dados.length === 0 || dados.length > 256 * 1024 || dados.includes(0)) {
      saida({ ok: false, motivo: 'vazio, acima de 256 KB ou com NUL' })
    } else {
      const dir = join(HOME, 'claude', apelido)
      mkdirSync(dir, { recursive: true })
      const tmp = join(dir, `.fatos-de-ambiente.md.tmp-${process.pid}`)
      writeFileSync(tmp, dados, { mode: 0o600 })
      chmodSync(tmp, 0o600)
      renameSync(tmp, join(dir, 'fatos-de-ambiente.md'))
      saida({ ok: true, tamanho: dados.length })
    }
  } else if (operacao === 'acertar-base') {
    // A cópia do clone nasce na base: HEAD fora dela ou mudança em arquivo RASTREADO vira `checkout -f <base>` (descarta a mudança
    // rastreada; arquivo não rastreado fica, sem `git clean`). Só mexe nesta cópia, dentro da instância.
    // (`branchBase` e não `base`: o executor põe a raiz da instância em `base`)
    const rel = relSeguro(a.repo, 'repositório')
    const repo = join(HOME, rel)
    if (!existsSync(join(repo, '.git')) || !refOk(a.branchBase)) {
      saida({ ok: true, ausente: true })
    } else if (git(repo, ['rev-parse', '-q', '--verify', `refs/heads/${a.branchBase}`]) === null) {
      saida({ ok: false, motivo: `a base ${a.branchBase} não existe como branch no clone copiado` })
    } else {
      const head = git(repo, ['symbolic-ref', '--short', '-q', 'HEAD'])
      const sujos = (git(repo, ['status', '--porcelain', '--untracked-files=no']) ?? '')
        .split('\n')
        .filter(Boolean).length
      if (head === a.branchBase && sujos === 0) saida({ ok: true, mudou: false })
      else {
        const c = spawnSync('git', ['-C', repo, 'checkout', '-q', '-f', a.branchBase, '--'], {
          encoding: 'utf8'
        })
        saida(
          c.status === 0
            ? { ok: true, mudou: true, de: head ?? '(HEAD solto)', arquivos: sujos }
            : {
                ok: false,
                motivo: `git checkout -f ${a.branchBase} falhou: ${
                  String(c.stderr ?? '')
                    .trim()
                    .split('\n')
                    .slice(-1)[0]
                }`
              }
        )
      }
    }
  } else if (operacao === 'sanear-git') {
    const r = {}
    for (const rel of a.repos ?? []) {
      const repo = join(HOME, relSeguro(rel, 'repositório'))
      r[rel] = existsSync(join(repo, '.git')) ? sanearGit(repo) : null
    }
    saida(r)
  } else if (operacao === 'bundle') {
    // O que o repositório da instância ganhou em branches que não são a base, como bundle no stdout. `excluir` são os shas que a
    // VPS já tem (os de quando a instância nasceu): o bundle leva só o que é novo.
    const repo = join(HOME, a.repo)
    const args = [
      '-C',
      repo,
      'bundle',
      'create',
      '-',
      ...a.refs.map((r) => `refs/heads/${r}`),
      ...a.excluir.map((s) => `^${s}`)
    ]
    const r = spawnSync('git', args, { maxBuffer: 1 << 30 })
    if (r.status !== 0) {
      const erro = String(r.stderr ?? '')
      process.stderr.write(erro)
      process.exit(/empty bundle/i.test(erro) ? 3 : 1)
    }
    process.stdout.write(r.stdout)
  } else {
    throw new Error(`operação desconhecida: ${operacao}`)
  }
} catch (err) {
  process.stderr.write(`auxiliar-instancia: ${String(err?.message ?? err)}\n`)
  process.exit(2)
}
