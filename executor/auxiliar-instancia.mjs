// O AUXILIAR QUE RODA DENTRO DA INSTÂNCIA. O executor o manda inteiro na linha de comando (`node --input-type=module -e <este
// arquivo> -- <operação> <argumentos em base64>`), então ele NÃO importa vizinhos: só `node:` embutido. É por isso que a
// operação `retrato` junta tudo o que o ciclo precisa saber da instância numa chamada só (um `incus exec` por ciclo parado).
//
// Saída: JSON no stdout (ou bytes crus nas operações `trecho` e `bundle`). Nunca imprime conteúdo de arquivo de `sessoes/` além do
// que a operação pede (`ler`, `trecho`), e nunca o token.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  closeSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { homedir } from 'node:os'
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
  return { head: git(repo, ['symbolic-ref', '--short', '-q', 'HEAD']), heads }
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

/**
 * Os arquivos da base de conhecimento que NÃO estão no git, por repositório: `{ rel: { 'caminho': sha1 } }`. Num repositório são os
 * "outros" do git (inclusive os ignorados) debaixo de `.IA` e `docs/.IA`; fora de repositório (a pasta do projeto), tudo que está
 * debaixo de `.IA`. Arquivo comum só (nada de link) e até 4 MB: o maior não é devolvido e vem em `grandes`.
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
      const g = spawnSync('git', ['-C', raiz, 'ls-files', '--others', '-z', '--', ...PASTAS_IA], {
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
          if (e.isDirectory()) andar(join(dir, e.name), `${prefixo}/${e.name}`)
          else nomes.push(`${prefixo}/${e.name}`)
        }
      }
      andar(join(raiz, '.IA'), '.IA')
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
    const repos = {}
    for (const rel of a.repos ?? []) repos[rel] = refsDe(rel)
    saida({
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
    for (const { id, b64 } of a.itens) {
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
      if (!/^(\.IA|docs\/\.IA)\//.test(caminho)) throw new Error('caminho fora da .IA')
      const dados = readFileSync(join(raiz, caminho))
      r[caminho] = { b64: dados.toString('base64'), hash: sha1(dados) }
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
