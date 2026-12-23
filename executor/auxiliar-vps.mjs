// O AUXILIAR QUE RODA NA VPS, chamado por `ssh` (`node --input-type=module -e <este arquivo> -- <operação> <argumentos base64>`).
// Self-contained pelo mesmo motivo do auxiliar da instância: viaja na linha de comando, sem nada a implantar na VPS.
// A chave do ssh é só de comando e sem pty: tudo o que o executor faz na VPS passa por aqui, com nomes validados e caminhos
// sempre debaixo do HOME (nada de caminho vindo de fora).
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  linkSync,
  lstatSync,
  readSync,
  realpathSync
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, sep } from 'node:path'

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
const PONTE = join(HOME, 'mikoshi-ponte')
const SESSOES = join(PONTE, 'sessoes')
const EXEC = join(PONTE, 'executores')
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
const raizDe = (raiz) => join(HOME, raiz === 'backlog' ? 'backlog' : 'atividades')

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
const lerJson = (arq) => {
  try {
    return JSON.parse(readFileSync(arq, 'utf8'))
  } catch {
    return null
  }
}
// ---------------------------------------------------------------------------------------------------------------------
// O caminhador filtrado: UMA função para as pastas inteiras do `historico` e para os `extras`, de modo que a regra do que nunca
// desce não possa divergir entre os dois.
// ---------------------------------------------------------------------------------------------------------------------
const ARQUIVO_MAXIMO = 64 * 1024 * 1024
// Nomes que nunca descem, comparados em minúsculas pelo BASENAME (credencial, chave, captura de rede, estado de login do navegador).
const NOMES_PROIBIDOS = [
  /^\.env(\..*)?$/,
  /\.pem$/,
  /\.key$/,
  /^id_rsa/,
  /^id_ed25519/,
  /\.har$/,
  /^storagestate.*\.json$/,
  /^segredos\.env$/
]
// Podados ANTES de descer: um `node_modules` tem dezenas de milhares de arquivos e listar para depois filtrar custaria minutos na VPS.
const PODADOS = new Set(['node_modules', '.git'])
/**
 * Lista os arquivos comuns sob `raiz` (caminhos relativos a ela). `protegidos` são BASENAMES de arquivos protegidos do cliente: a
 * comparação é pelo nome, e não pelo caminho exato, DE PROPÓSITO. Cópias de arquivo protegido aparecem em `provas/` com caminhos
 * variados (`provas/core-depois/app/config/...`), e aqui errar para o lado de NÃO levar um arquivo inofensivo é o certo.
 * `foraNaRaiz` são nomes do primeiro nível que nunca entram (sessão, prompts, observações). Só arquivo comum (lstat): link, socket e
 * afins ficam fora. `maxBytes` interrompe o passeio assim que a soma passa dele (`estourou`): a pasta não cabe e não vai pela metade.
 */
function caminharFiltrado(raiz, { protegidos, maxBytes, foraNaRaiz = [] }) {
  const prot = new Set(protegidos.map((p) => p.toLowerCase()))
  const fora = { protegido: 0, proibido: 0, tamanho: 0, link: 0 }
  const arquivos = []
  let bytes = 0
  const pilha = ['']
  while (pilha.length) {
    const rel = pilha.pop()
    let itens = []
    try {
      itens = readdirSync(join(raiz, rel), { withFileTypes: true })
    } catch {
      continue // sumiu ou sem permissão: o resto da pasta segue
    }
    for (const e of itens) {
      if (PODADOS.has(e.name) || (rel === '' && foraNaRaiz.includes(e.name))) continue
      const caminho = rel ? `${rel}/${e.name}` : e.name
      if (e.isSymbolicLink()) fora.link++
      else if (e.isDirectory()) pilha.push(caminho)
      else if (!e.isFile()) fora.link++
      else {
        const nome = e.name.toLowerCase()
        let tam = 0
        try {
          tam = lstatSync(join(raiz, caminho)).size
        } catch {
          continue
        }
        if (prot.has(nome)) fora.protegido++
        else if (NOMES_PROIBIDOS.some((re) => re.test(nome))) fora.proibido++
        else if (tam > ARQUIVO_MAXIMO) fora.tamanho++
        else {
          bytes += tam
          arquivos.push(caminho)
          if (bytes > maxBytes) return { arquivos: [], bytes, fora, estourou: true }
        }
      }
    }
  }
  return { arquivos, bytes, fora, estourou: false }
}
const somarFora = (total, f) => {
  for (const k of Object.keys(total)) total[k] += f[k] ?? 0
}
const basenamesProtegidos = (lista) =>
  (Array.isArray(lista) ? lista : [])
    .filter((p) => typeof p === 'string' && p)
    .map((p) => p.split('/').pop())
const megaBytes = (v, padrao) => {
  const n = Number(v)
  return (Number.isFinite(n) && n >= 0 ? n : padrao) * 1024 * 1024
}
function escreverAtomico(destino, dados) {
  mkdirSync(dirname(destino), { recursive: true })
  const tmp = `${destino}.exec-${process.pid}-${Date.now()}`
  writeFileSync(tmp, dados)
  renameSync(tmp, destino)
}
// Marcadores longos para que uma linha do próprio texto (um `=======` de título em markdown) nunca passe por marcador.
const MARCA_MESCLA = 40
/**
 * Mescla de três vias com `git merge-file` (o git existe nas duas máquinas). Devolve o texto mesclado ou null (binário, erro do git
 * ou conflito de verdade). Um conflito em que os DOIS lados só ACRESCENTARAM no mesmo ponto (a base do trecho está vazia) não é
 * disputa por uma linha: é o caso de duas atividades acrescentando cada uma o seu trecho ao fim do mesmo arquivo, que o git
 * trata como conflito. Esse fica com os dois trechos, o da VPS primeiro. Trecho em que alguém mexeu numa linha da base continua conflito.
 * O texto passa como latin1 para os bytes não serem mexidos (UTF-8 inválido incluído).
 */
function mesclarTresVias(baseD, nossaD, delesD) {
  if ([baseD, nossaD, delesD].some((d) => d.includes(0))) return null
  const dir = mkdtempSync(join(tmpdir(), 'mk-mescla-'))
  try {
    const [pn, pb, pd] = ['nossa', 'base', 'deles'].map((n) => join(dir, n))
    writeFileSync(pn, nossaD)
    writeFileSync(pb, baseD)
    writeFileSync(pd, delesD)
    const g = spawnSync(
      'git',
      [
        'merge-file',
        '-p',
        '--diff3',
        `--marker-size=${MARCA_MESCLA}`,
        '-L',
        'vps',
        '-L',
        'base',
        '-L',
        'instancia',
        pn,
        pb,
        pd
      ],
      { maxBuffer: 1 << 28 }
    )
    if (g.error || g.status === null || g.status > 127) return null
    if (g.status === 0) return g.stdout
    const m = (c) => c.repeat(MARCA_MESCLA)
    const saida = []
    let modo = 'fora'
    let nossa = []
    let base = []
    let deles = []
    for (const linha of g.stdout.toString('latin1').split(/(?<=\n)/)) {
      const t = linha.replace(/\r?\n$/, '')
      if (modo === 'fora') {
        if (t === `${m('<')} vps`) {
          modo = 'nossa'
          nossa = []
          base = []
        } else saida.push(linha)
      } else if (modo === 'nossa') {
        if (t === `${m('|')} base`) modo = 'base'
        else nossa.push(linha)
      } else if (modo === 'base') {
        if (t === m('=')) {
          if (base.length) return null
          modo = 'deles'
          deles = []
        } else base.push(linha)
      } else if (t === `${m('>')} instancia`) {
        modo = 'fora'
        if (nossa.length && !nossa.at(-1).endsWith('\n')) nossa[nossa.length - 1] += '\n'
        saida.push(...nossa, ...deles)
      } else deles.push(linha)
    }
    return modo === 'fora' ? Buffer.from(saida.join(''), 'latin1') : null
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
/**
 * Gancho SÓ de teste: com `MIKOSHI_TESTE_PAUSA_MESCLA=<prefixo>` o auxiliar avisa que leu (`<prefixo>.lido-<n>`) e espera o teste
 * liberar (`<prefixo>.liberar-<n>`) entre a leitura do arquivo da VPS e a gravação, para provar a mudança nessa janela.
 */
function pausaDeTeste(n) {
  const p = process.env.MIKOSHI_TESTE_PAUSA_MESCLA
  if (!p) return
  writeFileSync(`${p}.lido-${n}`, '')
  const fim = Date.now() + 20_000
  while (!existsSync(`${p}.liberar-${n}`) && Date.now() < fim)
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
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
          // sumiu no meio
        }
      }
    }
  }
  andar(raiz, '')
  return lista
}
const existePasta = (cam) => {
  try {
    return statSync(cam).isDirectory()
  } catch {
    return false
  }
}
function git(repo, args) {
  const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' })
  return { ok: r.status === 0, saida: (r.stdout ?? '').trim(), erro: (r.stderr ?? '').trim() }
}

/** O `.elo`: o que a VPS já recebeu DESTE lançamento, em bytes do arquivo da instância. Confere o acréscimo (I2). */
const eloDe = (chave, arquivo) =>
  join(SESSOES, `${seguro(chave, 'chave')}.${arquivo === 'err' ? 'err' : 'jsonl'}.elo`)
const arqDe = (chave, arquivo) =>
  join(SESSOES, `${seguro(chave, 'chave')}.${arquivo === 'err' ? 'err' : 'jsonl'}`)

const saida = (obj) => process.stdout.write(JSON.stringify(obj))

/**
 * Roda o `ambiente.mjs` da ponte da VPS para uma instância (leitura, escrita, envio, dados de teste e legado), sem shell e com tudo
 * validado de novo: apelido, pasta (realpath dentro de `projetos/<apelido>`), nome do ambiente e texto. `subcomando` é o que vai de
 * segundo argumento; o que vem depois é `[ambiente, texto]` ou, quando a função tem outra forma, `args` (e então o texto não existe:
 * quem chama validou o que leva). `entrada` vai no stdin. `antiga` é a frase de falha de transporte quando a ponte da VPS ainda não
 * conhece o subcomando. O filho não herda as variáveis que dizem "estou numa instância", uma `MIKOSHI_BRANCHES_DA_ATIVIDADE` solta
 * nem um `MIKOSHI_DIGEST_ESPERADO` solto: só as que `envExtra` põe. `extra` entra no resultado de sucesso do transporte.
 * Escreve na saída o JSON `{ ok, resultado }` ou `{ ok: false, saida: motivo }` (falha de transporte).
 */
function rodarAmbiente(
  a,
  {
    subcomando,
    texto,
    antiga = null,
    envExtra = {},
    args = null,
    entrada = null,
    extra = {},
    // O plano de publicação é o único que passa dos 10 min (até 30) e o único que devolve, além de `ok` e `saida`, o resultado de cada passo.
    tetoMaximo = 600_000,
    repassar = []
  }
) {
  const apelido = a.apelido
  if (typeof apelido !== 'string' || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(apelido))
    throw new Error('apelido inválido')
  const falha = (motivo) => saida({ ok: false, saida: motivo })
  const seg = typeof a.pasta === 'string' && a.pasta.length <= 300 ? a.pasta.split('/') : []
  if (
    seg.length < 2 ||
    seg[0] !== 'projetos' ||
    seg[1] !== apelido ||
    seg.slice(2).some((x) => !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(x) || x === '.git') ||
    typeof a.ambiente !== 'string' ||
    !/^[\p{L}\p{N}_.-]{1,60}$/u.test(a.ambiente) ||
    (args === null &&
      (!texto ||
        texto.length > 60_000 ||
        texto.includes('\0') ||
        Buffer.byteLength(texto, 'utf8') > 120_000))
  ) {
    falha('a forma do pedido de ambiente não é aceita')
    return
  }
  const script = join(PONTE, 'ambiente.mjs')
  if (!existsSync(script)) {
    falha('o ambiente.mjs não está na ponte da VPS')
    return
  }
  let dir
  try {
    const pasta = realpathSync(join(HOME, a.pasta))
    const raiz = realpathSync(join(HOME, 'projetos', apelido))
    if (!statSync(pasta).isDirectory() || (pasta !== raiz && !pasta.startsWith(raiz + sep)))
      throw new Error('fora')
    dir = join(HOME, a.pasta)
  } catch {
    falha('a pasta não é uma pasta de projetos/<apelido> desta VPS')
    return
  }
  const teto = Math.min(tetoMaximo, Math.max(5_000, Number(a.timeoutMs) || 60_000))
  const env = { ...process.env }
  delete env.MIKOSHI_ACAO_BASE
  delete env.MIKOSHI_EXECUTOR
  delete env.MIKOSHI_BRANCHES_DA_ATIVIDADE
  delete env.MIKOSHI_DIGEST_ESPERADO
  Object.assign(env, envExtra)
  const r = spawnSync(
    process.execPath,
    [script, dir, subcomando, ...(args ?? [a.ambiente, texto])],
    {
      encoding: 'utf8',
      timeout: teto,
      killSignal: 'SIGKILL',
      maxBuffer: 4 << 20,
      ...(entrada === null ? {} : { input: entrada }),
      stdio: [entrada === null ? 'ignore' : 'pipe', 'pipe', 'ignore'],
      env
    }
  )
  if (r.error?.code === 'ETIMEDOUT') {
    falha(`tempo esgotado (${teto / 1000} s)`)
    return
  }
  // Saída 1 com JSON válido É resultado (a guarda recusou, o SQL deu erro). Outro código, ou lixo no stdout, é falha de transporte.
  let o = null
  try {
    const linhas = String(r.stdout ?? '')
      .split('\n')
      .filter((l) => l.trim())
    o = JSON.parse(linhas[linhas.length - 1])
  } catch {
    // ilegível
  }
  // Ponte da VPS antiga: não conhece o subcomando e o diz. É falha de transporte (nada rodou), não resposta da guarda.
  if (
    antiga &&
    /subcomando desconhecido/i.test(typeof o?.saida === 'string' ? o.saida : String(r.stdout ?? ''))
  ) {
    falha(antiga)
    return
  }
  if (
    (r.status !== 0 && r.status !== 1) ||
    r.error ||
    !o ||
    typeof o !== 'object' ||
    Array.isArray(o) ||
    typeof o.ok !== 'boolean' ||
    typeof o.saida !== 'string'
  ) {
    falha(
      r.error
        ? 'o ambiente.mjs não pôde rodar'
        : `o ambiente.mjs não devolveu um resultado legível (código ${r.status})`
    )
    return
  }
  saida({
    ok: true,
    resultado: {
      ok: o.ok,
      saida: semCredencial(o.saida).slice(0, 256 * 1024),
      ...(typeof o.truncado === 'boolean' ? { truncado: o.truncado } : {}),
      ...(Number.isFinite(o.duracaoMs) ? { duracaoMs: o.duracaoMs } : {}),
      // Os campos do plano passam como vieram (o executor os reduz e limita); nenhuma outra chave do filho segue.
      ...Object.fromEntries(repassar.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]))
    },
    ...extra
  })
}
// ---------------------------------------------------------------------------------------------------------------------
// A PROVA DE TELA a pedido de uma instância (que não tem o navegador do cliente nem os logins): roda o `tela-pela-vps.mjs` da ponte da
// VPS, que tem a lista de endereços da ficha e os logins, e devolve a pasta de prova que ele gravou numa ÁREA DE ESPERA só desta
// chamada. A área mora fora do projeto, de `~/atividades` e de `sessoes/` (nada que outra parte da plataforma varra ou publique) e o
// executor a apaga depois da cópia, ou da falha.
// ---------------------------------------------------------------------------------------------------------------------
const TELA_ESPERA = ['.cache', 'mikoshi-executor', 'tela']
const idDeTela = (id) => {
  if (typeof id !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(id)) throw new Error('id inválido')
  return id
}
const esperaDaTela = (chave, id) =>
  join(HOME, ...TELA_ESPERA, seguro(chave, 'chave'), ...(id == null ? [] : [idDeTela(id)]))
// A área de espera do ENVIO (a cópia da pasta da instância que a VPS manda ao servidor do cliente): mesma ideia da prova de tela, outra
// pasta, para uma limpeza nunca levar a da outra.
const ENVIO_ESPERA = ['.cache', 'mikoshi-executor', 'envio']
const esperaDoEnvio = (chave, id) =>
  join(HOME, ...ENVIO_ESPERA, seguro(chave, 'chave'), ...(id == null ? [] : [idDeTela(id)]))
const ENVIO_TOTAL_MAXIMO = 200 * 1024 * 1024
const ENVIO_ARQUIVOS_MAXIMO = 5000
const PLANO_TOTAL_MAXIMO = 400 * 1024 * 1024 // o plano inteiro (todas as pastas de espera dele)
/**
 * Conta o que há numa área de espera de envio: arquivos comuns (link e o que não é arquivo nem pasta contam como `estranho` e travam)
 * e bytes, parando nos tetos. SEM filtro por nome: o envio leva a pasta inteira que o dono aprovou; nome de segredo é a guarda da ponte.
 */
function contarEspera(raiz) {
  let arquivos = 0
  let bytes = 0
  let estourou = false
  let estranho = false
  const andar = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (estourou || estranho) return
      const c = join(dir, e.name)
      if (e.isDirectory()) andar(c)
      else if (e.isFile()) {
        arquivos++
        bytes += lstatSync(c).size
        if (arquivos > ENVIO_ARQUIVOS_MAXIMO || bytes > ENVIO_TOTAL_MAXIMO) estourou = true
      } else estranho = true // link ou outra coisa na espera: o executor nunca copia isso, então algo mexeu na área
    }
  }
  andar(raiz)
  return { arquivos, bytes, estourou, estranho }
}
const apelidoDe = (apelido) => {
  if (typeof apelido !== 'string' || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(apelido))
    throw new Error('apelido inválido')
  return apelido
}
/** O filho da prova de tela não herda o que diz "estou numa instância" (o mesmo cuidado do `rodarAmbiente`). */
function ambienteLimpoDaTela() {
  const env = { ...process.env }
  delete env.MIKOSHI_ACAO_BASE
  delete env.MIKOSHI_EXECUTOR
  delete env.MIKOSHI_BRANCHES_DA_ATIVIDADE
  return env
}
// Os tetos da volta da pasta (a conta é feita AQUI, antes de qualquer byte sair da VPS): estourou, nada volta.
const TELA_TOTAL_MAXIMO = 200 * 1024 * 1024
const TELA_ARQUIVOS_MAXIMO = 5000
const listaCurta = (v) =>
  Array.isArray(v) && v.length <= 100 && v.every((m) => typeof m === 'string' && m.length <= 200)
function rodarTela(a, texto) {
  const apelido = apelidoDe(a.apelido)
  const slug = seguro(a.slug, 'slug')
  const chave = seguro(a.chave, 'chave')
  const id = idDeTela(a.id)
  const falha = (motivo) => saida({ ok: false, saida: motivo })
  const seg = typeof a.pasta === 'string' && a.pasta.length <= 300 ? a.pasta.split('/') : []
  // `passos` pode faltar quando só há `url_inicial`; presente, é lista de 1 a 40.
  let formaOk = false
  try {
    const o = JSON.parse(texto)
    formaOk =
      ehObjeto(o) &&
      (o.passos === undefined
        ? typeof o.url_inicial === 'string' && o.url_inicial !== ''
        : Array.isArray(o.passos) && o.passos.length >= 1 && o.passos.length <= 40)
  } catch {
    // não é JSON
  }
  if (
    seg.length < 2 ||
    seg[0] !== 'projetos' ||
    seg[1] !== apelido ||
    seg.slice(2).some((x) => !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(x) || x === '.git') ||
    !texto ||
    texto.length > 60_000 ||
    texto.includes('\0') ||
    Buffer.byteLength(texto, 'utf8') > 120_000 ||
    !formaOk
  ) {
    falha('a forma do pedido de prova de tela não é aceita')
    return
  }
  const script = join(PONTE, 'tela-pela-vps.mjs')
  if (!existsSync(script)) {
    falha('a ponte da VPS ainda não sabe rodar a prova de tela a pedido')
    return
  }
  let dir
  try {
    const pasta = realpathSync(join(HOME, a.pasta))
    const raiz = realpathSync(join(HOME, 'projetos', apelido))
    if (!statSync(pasta).isDirectory() || (pasta !== raiz && !pasta.startsWith(raiz + sep)))
      throw new Error('fora')
    dir = join(HOME, a.pasta)
  } catch {
    falha('a pasta não é uma pasta de projetos/<apelido> desta VPS')
    return
  }
  const espera = esperaDaTela(chave, id)
  rmSync(espera, { recursive: true, force: true }) // resto de uma chamada com o mesmo id que caiu no meio
  mkdirSync(espera, { recursive: true, mode: 0o700 })
  // `mode` do mkdir recursivo passa pela umask: o modo 700 vale de `mikoshi-executor` para baixo, de propósito explícito.
  for (let d = espera; d !== join(HOME, '.cache'); d = dirname(d)) chmodSync(d, 0o700)
  // 15 min (ACAO.TIMEOUT_TELA_MAX_MS, nucleo.mjs): o pedido da tela inclui até 8 min de fila do navegador, e o teto de 10 min das outras funções o cortaria.
  const teto = Math.min(900_000, Math.max(5_000, Number(a.timeoutMs) || 780_000))
  const r = spawnSync(process.execPath, [script, 'rodar', dir, slug, espera], {
    input: texto,
    encoding: 'utf8',
    timeout: teto,
    killSignal: 'SIGKILL',
    maxBuffer: 4 << 20,
    stdio: ['pipe', 'pipe', 'ignore'],
    env: ambienteLimpoDaTela()
  })
  if (r.error?.code === 'ETIMEDOUT') {
    falha(`tempo esgotado (${teto / 1000} s)`)
    return
  }
  // Saída 0 ou 1 com a linha de JSON é RESULTADO (a prova passou ou não); outro código, ou lixo, é falha de transporte.
  let o = null
  try {
    const linhas = String(r.stdout ?? '')
      .split('\n')
      .filter((l) => l.trim())
    o = JSON.parse(linhas[linhas.length - 1])
  } catch {
    // ilegível
  }
  if (
    (r.status !== 0 && r.status !== 1) ||
    r.error ||
    !ehObjeto(o) ||
    typeof o.ok !== 'boolean' ||
    typeof o.saida !== 'string'
  ) {
    falha(
      r.error
        ? 'o tela-pela-vps.mjs não pôde rodar'
        : `o tela-pela-vps.mjs não devolveu um resultado legível (código ${r.status})`
    )
    return
  }
  const resultado = {
    ok: o.ok,
    saida: semCredencial(o.saida).slice(0, 256 * 1024),
    ...(typeof o.truncado === 'boolean' ? { truncado: o.truncado } : {}),
    ...(Number.isFinite(o.duracaoMs) ? { duracaoMs: o.duracaoMs } : {}),
    // `semMascara` do roteador é a lista dos NOMES das chaves curtas demais para mascarar (booleano é o formato antigo); `mascarados`, o número de trocas.
    // O auxiliar não importa o núcleo, então a conferência de forma se repete aqui; o núcleo confere de novo ao receber.
    ...(typeof o.semMascara === 'boolean' || listaCurta(o.semMascara)
      ? { semMascara: o.semMascara }
      : {}),
    ...(Number.isFinite(o.mascarados) || listaCurta(o.mascarados)
      ? { mascarados: o.mascarados }
      : {})
  }
  // Prova que não passou: o resultado volta, a pasta não (quem a quer é a que passou).
  if (!o.ok) {
    saida({ ok: true, resultado, arquivos: [], bytes: 0 })
    return
  }
  // A lista do que volta é feita pelo MESMO caminhador do histórico (só arquivo comum, sem link, sem nome de credencial ou de
  // login do navegador). `passos.json` VOLTA de propósito: a senha nele é placeholder e a Arquiteta o usa para conferir os roteiros.
  const lista = caminharFiltrado(espera, { protegidos: [], maxBytes: TELA_TOTAL_MAXIMO })
  if (lista.estourou) {
    falha(`os arquivos da prova passam de ${TELA_TOTAL_MAXIMO / (1024 * 1024)} MB: nada voltou`)
    return
  }
  if (lista.fora.tamanho > 0) {
    falha(`a prova tem arquivo acima de ${ARQUIVO_MAXIMO / (1024 * 1024)} MB: nada voltou`)
    return
  }
  if (lista.arquivos.length > TELA_ARQUIVOS_MAXIMO) {
    falha(`a prova tem mais de ${TELA_ARQUIVOS_MAXIMO} arquivos: nada voltou`)
    return
  }
  saida({ ok: true, resultado, arquivos: lista.arquivos, bytes: lista.bytes })
}

// ---------------------------------------------------------------------------------------------------------------------
// A LEITURA DO CARD DO AZURE a pedido de uma instância (21/12/2026): a web e o retrato moram na VPS. Roda o `card-pela-vps.mjs`, que
// chama a web local e grava o retrato e os anexos numa ÁREA DE ESPERA só desta chamada (a mesma ideia da prova de tela, outra pasta,
// para uma limpeza nunca levar a da outra); o executor a copia para a instância e a apaga.
// ---------------------------------------------------------------------------------------------------------------------
const CARD_ESPERA = ['.cache', 'mikoshi-executor', 'card']
const esperaDoCard = (chave, id) =>
  join(HOME, ...CARD_ESPERA, seguro(chave, 'chave'), ...(id == null ? [] : [idDeTela(id)]))
const CARD_TOTAL_MAXIMO = 200 * 1024 * 1024
const CARD_ARQUIVOS_MAXIMO = 2000
function rodarCard(a, texto) {
  const apelido = apelidoDe(a.apelido)
  seguro(a.slug, 'slug')
  const chave = seguro(a.chave, 'chave')
  const id = idDeTela(a.id)
  const falha = (motivo) => saida({ ok: false, saida: motivo })
  // O número do card vem do TEXTO que a instância escreveu: nada além de `{ "card": N }` com 3 a 9 dígitos passa.
  let card = null
  try {
    const o = JSON.parse(texto)
    if (ehObjeto(o) && Object.keys(o).length === 1 && Number.isInteger(o.card) && /^[0-9]{3,9}$/.test(String(o.card)))
      card = String(o.card)
  } catch {
    // não é JSON
  }
  if (card === null) {
    falha('a forma do pedido de leitura do card não é aceita')
    return
  }
  const script = join(PONTE, 'card-pela-vps.mjs')
  if (!existsSync(script)) {
    falha('a ponte da VPS ainda não sabe ler o card a pedido')
    return
  }
  const espera = esperaDoCard(chave, id)
  rmSync(espera, { recursive: true, force: true }) // resto de uma chamada com o mesmo id que caiu no meio
  mkdirSync(espera, { recursive: true, mode: 0o700 })
  for (let d = espera; d !== join(HOME, '.cache'); d = dirname(d)) chmodSync(d, 0o700)
  const teto = Math.min(600_000, Math.max(5_000, Number(a.timeoutMs) || 300_000))
  const r = spawnSync(process.execPath, [script, 'ler', '--projeto', apelido, '--card', card, '--saida', espera], {
    encoding: 'utf8',
    timeout: teto,
    killSignal: 'SIGKILL',
    maxBuffer: 4 << 20,
    stdio: ['ignore', 'pipe', 'ignore'],
    env: ambienteLimpoDaTela()
  })
  if (r.error?.code === 'ETIMEDOUT') {
    falha(`tempo esgotado (${teto / 1000} s)`)
    return
  }
  // Saída 0 (leu ou a web recusou) ou 1 (nem rodou) com a linha de JSON é RESULTADO; outro código, ou lixo, é falha de transporte.
  let linha = ''
  let o = null
  try {
    const linhas = String(r.stdout ?? '')
      .split('\n')
      .filter((l) => l.trim())
    linha = linhas[linhas.length - 1]
    o = JSON.parse(linha)
  } catch {
    // ilegível
  }
  if ((r.status !== 0 && r.status !== 1) || r.error || !ehObjeto(o) || typeof o.ok !== 'boolean') {
    falha(
      r.error
        ? 'o card-pela-vps.mjs não pôde rodar'
        : `o card-pela-vps.mjs não devolveu um resultado legível (código ${r.status})`
    )
    return
  }
  // A linha inteira vai como `saida` (a instância a interpreta); só as máscaras do núcleo e do auxiliar passam por ela.
  const resultado = { ok: o.ok, saida: semCredencial(linha).slice(0, 256 * 1024) }
  // Só quem leu volta com arquivos; recusa da web e falha não têm o que copiar.
  if (!o.ok || !ehObjeto(o.leitura)) {
    saida({ ok: true, resultado, arquivos: [], bytes: 0 })
    return
  }
  const lista = caminharFiltrado(espera, { protegidos: [], maxBytes: CARD_TOTAL_MAXIMO })
  if (lista.estourou) {
    falha(`os arquivos do card passam de ${CARD_TOTAL_MAXIMO / (1024 * 1024)} MB: nada voltou`)
    return
  }
  if (lista.fora.tamanho > 0) {
    falha(`o card tem arquivo acima de ${ARQUIVO_MAXIMO / (1024 * 1024)} MB: nada voltou`)
    return
  }
  if (lista.arquivos.length > CARD_ARQUIVOS_MAXIMO) {
    falha(`o card tem mais de ${CARD_ARQUIVOS_MAXIMO} arquivos: nada voltou`)
    return
  }
  // O retrato é o que importa: sem ele a cópia não serve de nada.
  if (!lista.arquivos.includes(`${card}.md`)) {
    falha('o card-pela-vps.mjs não deixou o retrato na área de espera')
    return
  }
  saida({ ok: true, resultado, arquivos: lista.arquivos, bytes: lista.bytes })
}

// ---------------------------------------------------------------------------------------------------------------------
// O `chamar_api` A PEDIDO DE UMA INSTÂNCIA (22/12/2026): a VPN do cliente, o `segredos.env` e a ficha moram na VPS. Roda o `api-pela-vps.mjs`, que faz a
// chamada com o MESMO `chamarApi` da pista da VPS e grava as provas (`provas/qa/<n>`) numa ÁREA DE ESPERA só desta chamada (outra pasta que a da tela,
// do envio e do card, para uma limpeza nunca levar a da outra); o executor copia o conteúdo de `<espera>/provas/qa` para a instância e a apaga.
// ---------------------------------------------------------------------------------------------------------------------
const API_ESPERA = ['.cache', 'mikoshi-executor', 'api']
const esperaDaApi = (chave, id) =>
  join(HOME, ...API_ESPERA, seguro(chave, 'chave'), ...(id == null ? [] : [idDeTela(id)]))
const API_TOTAL_MAXIMO = 64 * 1024 * 1024
const API_ARQUIVOS_MAXIMO = 200
function rodarApi(a, texto) {
  const apelido = apelidoDe(a.apelido)
  const slug = seguro(a.slug, 'slug')
  const chave = seguro(a.chave, 'chave')
  const id = idDeTela(a.id)
  const falha = (motivo) => saida({ ok: false, saida: motivo })
  const seg = typeof a.pasta === 'string' && a.pasta.length <= 300 ? a.pasta.split('/') : []
  // A forma do texto é a do núcleo (`{ papel, numero, args }`); o roteador da VPS confere o resto (papel, campos de `args`, host).
  let formaOk = false
  try {
    const o = JSON.parse(texto)
    formaOk =
      ehObjeto(o) &&
      typeof o.papel === 'string' &&
      o.papel !== '' &&
      Number.isInteger(o.numero) &&
      o.numero >= 1 &&
      ehObjeto(o.args)
  } catch {
    // não é JSON
  }
  if (
    seg.length < 2 ||
    seg[0] !== 'projetos' ||
    seg[1] !== apelido ||
    seg.slice(2).some((x) => !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(x) || x === '.git') ||
    !texto ||
    texto.length > 60_000 ||
    texto.includes('\0') ||
    Buffer.byteLength(texto, 'utf8') > 120_000 ||
    !formaOk
  ) {
    falha('a forma do pedido de chamada de API não é aceita')
    return
  }
  const script = join(PONTE, 'api-pela-vps.mjs')
  if (!existsSync(script)) {
    falha('a ponte da VPS ainda não sabe rodar a chamada de API a pedido')
    return
  }
  let dir
  try {
    const pasta = realpathSync(join(HOME, a.pasta))
    const raiz = realpathSync(join(HOME, 'projetos', apelido))
    if (!statSync(pasta).isDirectory() || (pasta !== raiz && !pasta.startsWith(raiz + sep)))
      throw new Error('fora')
    dir = join(HOME, a.pasta)
  } catch {
    falha('a pasta não é uma pasta de projetos/<apelido> desta VPS')
    return
  }
  const espera = esperaDaApi(chave, id)
  rmSync(espera, { recursive: true, force: true }) // resto de uma chamada com o mesmo id que caiu no meio
  mkdirSync(espera, { recursive: true, mode: 0o700 })
  for (let d = espera; d !== join(HOME, '.cache'); d = dirname(d)) chmodSync(d, 0o700)
  // O teto do pedido é o do canal (480 s): VPN que sobe, a chamada, a repetição depois de ligar a VPN e a cópia.
  const teto = Math.min(600_000, Math.max(5_000, Number(a.timeoutMs) || 480_000))
  const r = spawnSync(process.execPath, [script, 'chamar', dir, slug, espera], {
    input: texto,
    encoding: 'utf8',
    timeout: teto,
    killSignal: 'SIGKILL',
    maxBuffer: 4 << 20,
    stdio: ['pipe', 'pipe', 'ignore'],
    env: ambienteLimpoDaTela()
  })
  if (r.error?.code === 'ETIMEDOUT') {
    falha(`tempo esgotado (${teto / 1000} s)`)
    return
  }
  // Saída 0 (a chamada rodou) ou 1 (nem rodou: `recusado: ...`) com a linha de JSON é RESULTADO; outro código, ou lixo, é falha de transporte.
  let o = null
  try {
    const linhas = String(r.stdout ?? '')
      .split('\n')
      .filter((l) => l.trim())
    o = JSON.parse(linhas[linhas.length - 1])
  } catch {
    // ilegível
  }
  if ((r.status !== 0 && r.status !== 1) || r.error || !ehObjeto(o) || typeof o.ok !== 'boolean' || typeof o.saida !== 'string') {
    falha(
      r.error
        ? 'o api-pela-vps.mjs não pôde rodar'
        : `o api-pela-vps.mjs não devolveu um resultado legível (código ${r.status})`
    )
    return
  }
  // `saida` é a linha de JSON do roteador (a instância a interpreta): o `semCredencial` só tira `usuario:senha@` de URL e nunca muda a forma do JSON
  // (a remoção vai de `://` até um `@` dentro do mesmo texto), e o teto de 256 KB está acima do pior caso do roteador (`TEXTO_MAXIMO` x 6 do escape).
  const resultado = {
    ok: o.ok,
    saida: semCredencial(o.saida).slice(0, 256 * 1024),
    ...(typeof o.truncado === 'boolean' ? { truncado: o.truncado } : {}),
    ...(Number.isFinite(o.duracaoMs) ? { duracaoMs: o.duracaoMs } : {})
  }
  // Chamada que nem rodou: o resultado volta, provas não há.
  if (!o.ok) {
    saida({ ok: true, resultado, arquivos: [], bytes: 0 })
    return
  }
  // A lista do que volta é relativa a `<espera>/provas/qa`, pelo MESMO caminhador do histórico (só arquivo comum, sem link).
  const lista = caminharFiltrado(join(espera, 'provas', 'qa'), { protegidos: [], maxBytes: API_TOTAL_MAXIMO })
  if (lista.estourou) {
    falha(`as provas da chamada passam de ${API_TOTAL_MAXIMO / (1024 * 1024)} MB: nada voltou`)
    return
  }
  if (lista.arquivos.length > API_ARQUIVOS_MAXIMO) {
    falha(`as provas da chamada passam de ${API_ARQUIVOS_MAXIMO} arquivos: nada voltou`)
    return
  }
  saida({ ok: true, resultado, arquivos: lista.arquivos, bytes: lista.bytes })
}

const sha1 = (dados) => createHash('sha1').update(dados).digest('hex')
/**
 * A forma mínima do `ambientes.json` que o onboarding cria: JSON objeto não vazio em que cada valor é um objeto com `host`, `pasta` e
 * `branchBase` textos não vazios. Devolve o motivo da recusa (sem eco do conteúdo, que pode ter segredo) ou null.
 */
function motivoDaFichaDeAmbientesInvalida(dados) {
  let j
  try {
    j = JSON.parse(dados.toString('utf8'))
  } catch {
    return 'não é JSON legível'
  }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return 'não é um objeto JSON'
  const chaves = Object.keys(j)
  if (!chaves.length) return 'objeto vazio'
  for (const k of chaves) {
    const v = j[k]
    if (!v || typeof v !== 'object' || Array.isArray(v))
      return `a entrada "${k.slice(0, 40)}" não é um objeto`
    for (const campo of ['host', 'pasta', 'branchBase'])
      if (typeof v[campo] !== 'string' || !v[campo].trim())
        return `a entrada "${k.slice(0, 40)}" sem ${campo} em texto`
  }
  return null
}
const esperar = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Trava de arquivo por diretório (`mkdir` é atômico): duas instâncias do mesmo projeto mesclam o mesmo arquivo-ponto ao mesmo tempo,
 * e leitura+troca+gravação sem trava perderia a chave de uma delas. Trava velha (um processo que morreu) é retomada após 30 s.
 */
async function comTrava(caminho, fn) {
  const trava = `${caminho}.trava`
  for (let i = 0; ; i++) {
    try {
      mkdirSync(trava)
      break
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
      try {
        if (Date.now() - statSync(trava).mtimeMs > 30_000)
          rmSync(trava, { recursive: true, force: true })
      } catch {
        // sumiu: tenta de novo
      }
      if (i > 200) throw new Error('trava do arquivo ocupada')
      await esperar(50)
    }
  }
  try {
    return await fn()
  } finally {
    rmSync(trava, { recursive: true, force: true })
  }
}

const ehObjeto = (v) => v != null && typeof v === 'object' && !Array.isArray(v)
/** O dono de uma chave de topo de arquivo-ponto: `<apelido>` ou `<apelido>/...` (a regra é do contrato do marco 2). */
const doApelido = (chave, apelido) => chave === apelido || chave.startsWith(`${apelido}/`)
const hashDoValor = (v) => sha1(JSON.stringify(v))

/** Caminho relativo seguro (`rel/de/um/repo`): segmentos comuns, nada de `..`, raiz ou barra invertida. */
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

/** Extrai o tar do stdin num diretório temporário dentro do HOME (mesmo sistema de arquivos: o rename é atômico). */
function extrairTar(entrada) {
  mkdirSync(join(EXEC, 'tmp'), { recursive: true })
  const tmp = mkdtempSync(join(EXEC, 'tmp', 'recebendo-'))
  if (entrada.length === 0) return tmp // nada a extrair (só remoções)
  const r = spawnSync('tar', ['-x', '--no-same-owner', '-C', tmp], {
    input: entrada,
    maxBuffer: 1 << 20
  })
  if (r.status !== 0) {
    rmSync(tmp, { recursive: true, force: true })
    throw new Error(`tar -x falhou: ${String(r.stderr ?? '').slice(0, 200)}`)
  }
  return tmp
}

function moverArquivos(origem, destino) {
  // Cada arquivo entra por rename (o mtime vindo do tar fica, e quem lê a pasta nunca vê arquivo pela metade).
  const andar = (dir, rel) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const o = join(dir, e.name)
      const d = join(destino, rel, e.name)
      if (e.isDirectory()) andar(o, join(rel, e.name))
      else {
        mkdirSync(dirname(d), { recursive: true })
        renameSync(o, d)
      }
    }
  }
  andar(origem, '')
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
/** As únicas refs que o git a pedido mexe no clone: as remotas de `origin` e as temporárias de uma ação (nunca `refs/heads`). */
const refDeAcaoOk = (r) => refOk(r) && /^refs\/(remotes\/origin|mikoshi\/acao)\/./.test(r)
const SAIDA_MAXIMA = 64 * 1024

/** O repositório de uma ação: `projetos/<apelido>[/...]` de verdade (o realpath também), com `.git`. Nada fora disso. */
function repoDaAcao(a) {
  const apelido = a.apelido
  if (typeof apelido !== 'string' || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(apelido))
    throw new Error('apelido inválido')
  const rel = relSeguro(a.repo, 'repositório')
  const p = rel.split('/')
  if (
    p[0] !== 'projetos' ||
    p[1] !== apelido ||
    p.slice(2).some((x) => !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(x) || x === '.git')
  )
    throw new Error('repositório fora de projetos/<apelido>')
  const repo = join(HOME, rel)
  if (!existsSync(join(repo, '.git'))) throw new Error('não é um repositório git')
  const raiz = realpathSync(join(HOME, 'projetos', apelido))
  const real = realpathSync(repo)
  if (real !== raiz && !real.startsWith(raiz + sep))
    throw new Error('repositório fora de projetos/<apelido>')
  return repo
}

/**
 * As ÚNICAS formas de git remoto (o executor as valida e este auxiliar valida DE NOVO: o pedido nasce numa instância que não é
 * confiável). O remoto é sempre literalmente `origin`. Devolve a forma ou null.
 */
function formaGit(args) {
  if (
    !Array.isArray(args) ||
    args.length < 2 ||
    args.length > 5 ||
    args.some((x) => typeof x !== 'string')
  )
    return null
  const [verbo, ...r] = args
  if (verbo === 'fetch') {
    const resto = r[0] === '-q' ? r.slice(1) : r
    if (resto[0] !== 'origin' || resto.length > 2) return null
    if (resto.length === 1) return { verbo }
    const m = /^\+refs\/heads\/(.+):refs\/remotes\/origin\/(.+)$/.exec(resto[1])
    if (m) return m[1] === m[2] && refOk(m[1]) ? { verbo } : null
    return refOk(resto[1]) ? { verbo } : null
  }
  if (verbo === 'ls-remote') {
    if (r[0] !== '--heads' || r[1] !== 'origin' || r.length > 3) return null
    return r.length === 3 && !refOk(r[2]) ? null : { verbo }
  }
  if (verbo === 'push') {
    if (r[0] === '-u')
      return r.length === 3 && r[1] === 'origin' && refOk(r[2]) && !SHA40.test(r[2])
        ? { verbo: 'push-u' }
        : null
    const resto = r[0] === '--no-verify' ? r.slice(1) : r
    if (resto[0] !== 'origin') return null
    if (resto.length === 3 && resto[1] === '--delete')
      return refOk(resto[2]) && !SHA40.test(resto[2]) ? { verbo: 'push-delete' } : null
    if (resto.length === 2) {
      const m = /^([0-9a-f]{40}):refs\/heads\/(.+)$/.exec(resto[1])
      if (m && refOk(m[2])) return { verbo: 'push-base' }
    }
  }
  return null
}

/** `esquema://usuario[:senha]@` -> `esquema://`: nada que o git imprima leva credencial do remoto para a instância. */
const semCredencial = (t) => {
  const s = String(t ?? '')
  // Sem "://" não há URL: e o esquema limitado a 41 caracteres mantém a busca linear. Com `*` solto, uma corrida longa de letras
  // (um blob base64 numa linha de 256 KB de resultado) fazia o regex testar cada início até o fim da corrida: minutos de CPU.
  return s.includes('://') ? s.replace(/([A-Za-z][A-Za-z0-9+.-]{0,40}:\/\/)[^/@\s]*@/g, '$1') : s
}

/** Dos shas dados, os que são commits que este clone TEM (uma única chamada ao git). */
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

/** `{ nome: sha }` das refs de um prefixo, sem o prefixo no nome. */
function refsDoPrefixo(repo, prefixo) {
  const r = {}
  const g = git(repo, ['for-each-ref', '--format=%(refname) %(objectname)', prefixo])
  for (const linha of g.saida.split('\n')) {
    const [ref, sha] = linha.split(' ')
    if (ref && sha) r[ref.slice(prefixo.length + 1)] = sha
  }
  return r
}

async function main() {
  if (operacao === 'ciclo') {
    const sessoes = {}
    for (const { chave, slugs = [] } of a.chaves ?? []) {
      seguro(chave, 'chave')
      const arquivos = {}
      for (const s of SUFIXOS) arquivos[`c:${s}`] = retratoDe(join(SESSOES, `${chave}.${s}`))
      for (const p of PONTOS) arquivos[`p:${p}`] = retratoDe(join(HOME, 'atividades', p))
      const atividades = {}
      const backlog = {}
      for (const slug of slugs) {
        seguro(slug, 'slug')
        atividades[slug] = existePasta(join(HOME, 'atividades', slug))
        backlog[slug] = existePasta(join(HOME, 'backlog', slug))
      }
      sessoes[chave] = {
        arquivos,
        jsonl: { tam: tamanhoDe(arqDe(chave, 'jsonl')), elo: lerJson(eloDe(chave, 'jsonl')) },
        err: { tam: tamanhoDe(arqDe(chave, 'err')), elo: lerJson(eloDe(chave, 'err')) },
        atividades,
        backlog
      }
    }
    // A fila: o pedido de lançamento mais novo de cada chave. O texto vai cru (o executor o interpreta).
    const fila = []
    const dirFila = join(EXEC, 'fila')
    if (existsSync(dirFila)) {
      for (const nome of readdirSync(dirFila)) {
        if (!nome.endsWith('.json')) continue
        const arq = join(dirFila, nome)
        try {
          fila.push({
            chave: nome.slice(0, -5),
            texto: readFileSync(arq, 'utf8'),
            mtimeMs: Math.floor(statSync(arq).mtimeMs)
          })
        } catch {
          // sumiu entre a lista e a leitura
        }
      }
    }
    saida({ fila, sessoes })
  } else if (operacao === 'escrever') {
    // O batimento do executor e os sinais de vida das sessões (e a retirada deles). Chamada própria, fora do ciclo do espelho,
    // para o batimento sair a cada 10 s mesmo com uma transferência longa em andamento.
    // O `em` é carimbado AQUI, com o relógio da VPS: a web e o vigia o comparam numa janela de 45 s, e o relógio do notebook
    // pode estar adiantado ou atrasado.
    const agoraVps = new Date().toISOString()
    if (a.batimento)
      escreverAtomico(
        join(EXEC, `${seguro(a.batimento.nome, 'nome')}.json`),
        JSON.stringify({ ...a.batimento.json, em: agoraVps })
      )
    for (const v of a.vivas ?? [])
      escreverAtomico(
        join(EXEC, 'vivas', `${seguro(v.chave, 'chave')}.json`),
        JSON.stringify({ ...v.json, em: agoraVps })
      )
    for (const c of a.removerVivas ?? [])
      rmSync(join(EXEC, 'vivas', `${seguro(c, 'chave')}.json`), { force: true })
    // A varredura da subida: tira os sinais de vida DESTE executor (campo `executor` igual) cuja chave ele não conhece mais. Sinal sem
    // o campo, ou de outro executor, nunca é tocado: pode ser de um executor mais velho ou de outra máquina.
    const removidas = []
    if (a.varrerVivas) {
      const dono = seguro(a.varrerVivas.executor, 'nome')
      const manter = new Set(a.varrerVivas.manter ?? [])
      const dirVivas = join(EXEC, 'vivas')
      for (const nome of existsSync(dirVivas) ? readdirSync(dirVivas) : []) {
        if (!nome.endsWith('.json')) continue
        const chave = nome.slice(0, -5)
        if (manter.has(chave)) continue
        if (lerJson(join(dirVivas, nome))?.executor !== dono) continue
        rmSync(join(dirVivas, nome), { force: true })
        removidas.push(chave)
      }
    }
    if (a.removerBatimento)
      rmSync(join(EXEC, `${seguro(a.removerBatimento, 'nome')}.json`), { force: true })
    saida({ ok: true, removidas })
  } else if (operacao === 'ler') {
    const r = {}
    for (const id of a.ids) {
      const cam = caminhoDoId(id, a.chave)
      if (!retratoDe(cam).existe) r[id] = { existe: false }
      else {
        const dados = readFileSync(cam)
        r[id] = {
          existe: true,
          b64: dados.toString('base64'),
          hash: createHash('sha1').update(dados).digest('hex')
        }
      }
    }
    saida(r)
  } else if (operacao === 'aplicar') {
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
  } else if (operacao === 'jsonl-completo') {
    // A semeadura: o .jsonl (ou .err) da VPS agora, em bytes crus, e o `.elo` nasce dizendo que a VPS já "recebeu" esse tanto
    // (o deslocamento da instância começa nele). Lê UMA vez: o tamanho do elo é o dos bytes entregues, não o de um stat posterior.
    const arq = arqDe(a.chave, a.arquivo)
    const dados = existsSync(arq) ? readFileSync(arq) : Buffer.alloc(0)
    escreverAtomico(
      eloDe(a.chave, a.arquivo),
      JSON.stringify({ pedidoId: a.pedidoId, recebido: dados.length, em: new Date().toISOString() })
    )
    process.stdout.write(dados)
  } else if (operacao === 'acrescentar') {
    // I2: só acrescenta se o `.elo` bater com o deslocamento que o executor acha ter enviado. NUNCA trunca o arquivo.
    // A VPS pode ter linhas de outros escritores no meio (o vigia acrescenta `pulso`), por isso a conferência é pelo elo e não
    // pelo tamanho do arquivo.
    const chunk = lerTudoDoStdin()
    const arq = arqDe(a.chave, a.arquivo)
    const eloArq = eloDe(a.chave, a.arquivo)
    const elo = lerJson(eloArq)
    if (!elo || elo.pedidoId !== a.pedidoId || typeof elo.recebido !== 'number') {
      saida({
        ok: false,
        recebido:
          elo && elo.pedidoId === a.pedidoId && typeof elo.recebido === 'number'
            ? elo.recebido
            : null
      })
      return
    }
    let esperado = a.esperado
    let aEscrever = chunk
    if (elo.pendente) {
      // Uma tentativa anterior gravou o `pendente` e caiu antes de fechar o elo: o trecho pode já estar no arquivo. Se estiver
      // (procurado a partir do tamanho de então), não repete: fecha o elo e acrescenta só o que passa dele.
      const p = elo.pendente
      const dentro =
        elo.recebido === a.esperado &&
        chunk.length >= p.len &&
        createHash('sha1').update(chunk.subarray(0, p.len)).digest('hex') === p.hash
      if (dentro) {
        const atual = existsSync(arq) ? readFileSync(arq) : Buffer.alloc(0)
        const cauda = atual.subarray(Math.min(p.tamAntes, atual.length))
        if (cauda.indexOf(chunk.subarray(0, p.len)) >= 0) {
          esperado = elo.recebido + p.len
          elo.recebido = esperado
          aEscrever = chunk.subarray(p.len)
        }
      }
      delete elo.pendente
    }
    if (elo.recebido !== esperado) {
      saida({ ok: false, recebido: elo.recebido })
      return
    }
    const novo = esperado + aEscrever.length
    if (aEscrever.length) {
      const tamAntes = tamanhoDe(arq)
      escreverAtomico(
        eloArq,
        JSON.stringify({
          ...elo,
          pendente: {
            tamAntes,
            len: aEscrever.length,
            hash: createHash('sha1').update(aEscrever).digest('hex')
          }
        })
      )
      appendFileSync(arq, aEscrever) // mtime de agora: a web o compara com o mtime do arquivo de falhas
    }
    escreverAtomico(
      eloArq,
      JSON.stringify({ pedidoId: elo.pedidoId, recebido: novo, em: new Date().toISOString() })
    )
    saida({ ok: true, recebido: novo })
  } else if (operacao === 'atividades') {
    // As pastas de `~/atividades/` deste apelido que ainda não fecharam (o que a instância precisa receber na criação).
    // Com `slug` (atividade de projeto com executor) só a pasta dela: a de OUTRA atividade do mesmo apelido nunca desce.
    // `registrada` (pasta com SPEC esperando alguém começá-la) só vale na consulta por slug, que é o lançamento dela: sem slug
    // (marco 1, onboarding) a registrada continua fora, senão toda instância sem slug levaria o estoque de registradas do projeto.
    const raiz = join(HOME, 'atividades')
    const slugs = []
    const estados = {}
    const fora =
      a.slug != null ? ['concluida', 'cancelada'] : ['concluida', 'cancelada', 'registrada']
    for (const e of existsSync(raiz) ? readdirSync(raiz, { withFileTypes: true }) : []) {
      if (!e.isDirectory() || e.name.startsWith('.')) continue
      if (a.slug != null && e.name !== seguro(a.slug, 'slug')) continue
      const at = lerJson(join(raiz, e.name, 'atividade.json'))
      if (at?.apelido === a.apelido && !fora.includes(at.estado)) {
        slugs.push(e.name)
        estados[e.name] = at.estado ?? null
      }
    }
    saida({ slugs, estados })
  } else if (operacao === 'historico') {
    // O recorte do `~/backlog` que desce para a instância na criação: as `n` atividades mais recentes do apelido mais a cadeia de
    // origem da própria. O backlog da VPS tem GBs (sessao.jsonl, provas/, prompts/), por isso a lista é de ARQUIVOS e só dos cinco
    // que os agentes leem. `observacoes/` fica de fora de propósito: o documentador "paga" as observações que encontra, e pagá-las
    // só dentro da instância as perderia (a pasta do backlog da VPS não é reenviada para backlog que já estava ao nascer).
    const apelido = seguro(a.apelido, 'apelido')
    const proprio = seguro(a.slug, 'slug')
    const n = Math.max(0, Math.floor(Number(a.n)) || 0)
    const raiz = join(HOME, 'backlog')
    const ARQUIVOS = ['atividade.json', 'historico.md', 'SPEC.md', 'QA.md', 'pendencias.json']
    const escolhidas = []
    const cadeia = []
    const candidatas = []
    if (n > 0 && existsSync(raiz)) {
      for (const e of readdirSync(raiz, { withFileTypes: true })) {
        if (!e.isDirectory() || !e.name.startsWith(`${apelido}-`) || !NOME_SEGURO.test(e.name))
          continue
        if (e.name === proprio || /-teste-\d+$/.test(e.name)) continue
        const at = lerJson(join(raiz, e.name, 'atividade.json'))
        // O prefixo do nome sozinho engana quando um apelido é prefixo de outro (`a-` casa `a-b-...`, do projeto `a-b`): o JSON decide.
        if (at?.apelido !== apelido) continue
        const t = Date.parse(at.concluidaEm ?? at.criadaEm ?? '')
        candidatas.push({ nome: e.name, t: Number.isFinite(t) ? t : 0 })
      }
      candidatas.sort((x, y) => y.t - x.t || (x.nome < y.nome ? 1 : -1))
      for (const c of candidatas.slice(0, n)) escolhidas.push(c.nome)
      // A cadeia de origem: a partir da atividade desta sessão (que ainda mora em `atividades/`), até 5 níveis, sem ciclo.
      const vistos = new Set([proprio, ...escolhidas])
      let atual = lerJson(join(HOME, 'atividades', proprio, 'atividade.json'))
      for (let nivel = 0; nivel < 5; nivel++) {
        const o = atual?.origem?.slug
        if (typeof o !== 'string' || !NOME_SEGURO.test(o) || o.includes('..') || vistos.has(o))
          break
        vistos.add(o)
        const aj = lerJson(join(raiz, o, 'atividade.json'))
        if (!aj) break
        escolhidas.push(o)
        cadeia.push(o)
        atual = aj
      }
    }
    // PASTAS INTEIRAS (filtradas) para quem a atividade realmente precisa: o kit de prova de uma atividade vive em `provas/` da
    // anterior da mesma task, e os cinco arquivos não o levam. Fila: a cadeia de origem (a mais próxima primeiro) e depois as `k` mais
    // recentes DA MESMA TASK. `atividade.json` não tem campo de task; o vínculo é o `task.json` (`atividades[]`, gravado por
    // `ligarAtividade`), com o número do slug (`-task-<n>-`) como reserva.
    const k = Math.max(0, Math.floor(Number(a.inteiras)) || 0)
    const resumo = {
      inteiras: [],
      resumidas: [],
      fora: { protegido: 0, proibido: 0, tamanho: 0, link: 0 }
    }
    const inteirasDe = new Map() // pasta -> arquivos
    if (k > 0 && candidatas.length + cadeia.length > 0) {
      const mesmaTask = new Set()
      const dirTasks = join(HOME, 'tasks', apelido)
      if (existsSync(dirTasks))
        for (const e of readdirSync(dirTasks, { withFileTypes: true })) {
          if (!e.isDirectory() || e.name.startsWith('.')) continue
          const lista = lerJson(join(dirTasks, e.name, 'task.json'))?.atividades
          if (Array.isArray(lista) && lista.includes(proprio))
            for (const x of lista) if (typeof x === 'string') mesmaTask.add(x)
        }
      const numero = /-task-(\d+)-/.exec(proprio)?.[1]
      const doTask = candidatas.filter(
        (c) => mesmaTask.has(c.nome) || (numero && c.nome.includes(`-task-${numero}-`))
      )
      const fila = [...new Set([...cadeia, ...doTask.slice(0, k).map((c) => c.nome)])]
      const protegidos = basenamesProtegidos(a.protegidos)
      let restante = megaBytes(a.tetoMb, 800)
      for (const pasta of fila) {
        const raizPasta = join(raiz, pasta)
        try {
          if (!lstatSync(raizPasta).isDirectory()) continue // só pasta de verdade, nunca um link para fora do backlog
        } catch {
          continue
        }
        const r = caminharFiltrado(raizPasta, {
          protegidos,
          maxBytes: restante,
          foraNaRaiz: ['sessao.jsonl', 'prompts', 'observacoes']
        })
        // Não cabe INTEIRA no que resta: não vai pela metade. Cai para os cinco arquivos e as seguintes ainda são tentadas.
        if (r.estourou) {
          resumo.resumidas.push(pasta)
          continue
        }
        restante -= r.bytes
        somarFora(resumo.fora, r.fora)
        resumo.inteiras.push({ pasta, bytes: r.bytes, arquivos: r.arquivos.length })
        inteirasDe.set(pasta, r.arquivos)
        if (!escolhidas.includes(pasta)) escolhidas.push(pasta)
      }
      // A pasta que caiu por teto também vale como pasta do histórico (os cinco arquivos), mesmo fora do recorte das `n`.
      for (const pasta of resumo.resumidas) if (!escolhidas.includes(pasta)) escolhidas.push(pasta)
    }
    const arquivos = new Set()
    for (const pasta of escolhidas) {
      for (const f of ARQUIVOS) {
        try {
          if (lstatSync(join(raiz, pasta, f)).isFile()) arquivos.add(`${pasta}/${f}`)
        } catch {
          // o arquivo não existe nesta pasta
        }
      }
      for (const f of inteirasDe.get(pasta) ?? []) arquivos.add(`${pasta}/${f}`)
    }
    saida({ pastas: escolhidas, arquivos: [...arquivos], resumo })
  } else if (operacao === 'extras') {
    // PASTAS DE REFERÊNCIA fora da pasta do projeto (`cfgP.extras`), copiadas para o MESMO caminho relativo na casa da instância.
    // O executor já validou; aqui vale de novo, porque o auxiliar é a última barreira antes do `tar`: relativo, sem `..`, sem
    // segmento oculto, começando por `projetos/`, e o realpath tem de continuar DENTRO de `<casa>/projetos/` (link não leva para fora).
    // Devolve a lista de arquivos para o `tar -T` (relativos à casa) e um estado por extra; nunca lança por causa de um extra.
    const casaReal = realpathSync(HOME)
    const dentro = join(casaReal, 'projetos') + sep
    const protegidos = basenamesProtegidos(a.protegidos)
    let restante = megaBytes(a.tetoMb, 200)
    const itens = []
    const arquivos = []
    const fora = { protegido: 0, proibido: 0, tamanho: 0, link: 0 }
    for (const c of Array.isArray(a.caminhos) ? a.caminhos : []) {
      const partes = typeof c === 'string' ? c.split('/') : []
      if (
        typeof c !== 'string' ||
        c.length > 300 ||
        c.startsWith('/') ||
        partes[0] !== 'projetos' ||
        partes.length < 2 ||
        partes.some((p) => !p || p.startsWith('.') || !/^[\p{L}\p{N}._ -]+$/u.test(p))
      ) {
        itens.push({ caminho: String(c).slice(0, 120), estado: 'invalido' })
        continue
      }
      let real
      try {
        real = realpathSync(join(HOME, c))
        if (!real.startsWith(dentro) || !statSync(real).isDirectory()) {
          itens.push({ caminho: c, estado: real.startsWith(dentro) ? 'ausente' : 'invalido' })
          continue
        }
      } catch {
        itens.push({ caminho: c, estado: 'ausente' })
        continue
      }
      const r = caminharFiltrado(real, { protegidos, maxBytes: restante })
      if (r.estourou) {
        itens.push({ caminho: c, estado: 'teto' })
        continue
      }
      restante -= r.bytes
      somarFora(fora, r.fora)
      for (const f of r.arquivos) arquivos.push(`${c}/${f}`)
      itens.push({ caminho: c, estado: 'ok', bytes: r.bytes, arquivos: r.arquivos.length })
    }
    saida({ itens, arquivos, fora })
  } else if (operacao === 'fatos-de-ambiente') {
    // Os fatos de ambiente que o chat anota (`<casa>/claude/<apelido>/fatos-de-ambiente.md`). Na VPS esse caminho costuma ser um LINK
    // para a memória do Claude Code (`.claude/projects/-home-jean-projetos-<apelido>/memory/`); aqui o link é resolvido e o conteúdo
    // só sai se o ALVO REAL for arquivo comum de até 256 KB dentro de `claude/<apelido>/` ou de `.claude/projects/` (o realpath,
    // dos dois lados): um link que aponte para outro lugar (uma chave, um `.env`) nunca é lido. Sem o texto fora do estado `ok`.
    const apelido = a.apelido
    if (typeof apelido !== 'string' || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(apelido))
      throw new Error('apelido inválido')
    const arq = join(HOME, 'claude', apelido, 'fatos-de-ambiente.md')
    let real = null
    try {
      real = realpathSync(arq)
    } catch {
      // sem arquivo (ou link quebrado)
    }
    if (real === null) saida({ estado: 'ausente' })
    else {
      const casaReal = realpathSync(HOME)
      const raizes = [join(casaReal, 'claude', apelido), join(casaReal, '.claude', 'projects')]
      const st = statSync(real)
      if (!raizes.some((r) => real.startsWith(r + sep)) || !st.isFile())
        saida({ estado: 'invalido' })
      else if (st.size > 256 * 1024) saida({ estado: 'grande-demais' })
      else {
        const texto = readFileSync(real, 'utf8')
        if (texto.includes('\0')) saida({ estado: 'invalido' })
        else saida({ estado: 'ok', texto, tamanho: Buffer.byteLength(texto, 'utf8') })
      }
    }
  } else if (operacao === 'mesclar-ponto') {
    // O arquivo-ponto que a instância mudou entra no da VPS SÓ nas chaves de topo do apelido da sessão (`<apelido>` e `<apelido>/...`);
    // as de outros projetos ficam como estão. Com `baseDoPonto` ({ chave: hash do valor } do último sincronismo da instância) é por chave:
    // o que a instância não mexeu não pisa no que outra instância do mesmo apelido gravou. Sem `base`, as do apelido são trocadas.
    // O stdin traz o arquivo da instância (vazio com `ausente`). Lado que não é objeto JSON: não mescla, diz por quê.
    const nome = String(a.nome)
    if (!PONTOS.includes(nome)) throw new Error('arquivo-ponto fora da lista')
    const apelido = seguro(a.apelido, 'apelido')
    const bruto = lerTudoDoStdin()
    const arq = join(HOME, 'atividades', nome)
    await comTrava(arq, () => {
      const existe = retratoDe(arq).existe
      const estadoVps = () => {
        const r = retratoDe(arq)
        return r.existe ? { existe: true, hash: r.hash } : { existe: false, hash: '' }
      }
      let inst = {}
      if (!a.ausente) {
        try {
          inst = JSON.parse(bruto.toString('utf8'))
        } catch {
          inst = null
        }
        if (!ehObjeto(inst)) {
          saida({
            ok: false,
            motivo: 'o arquivo da instância não é um objeto JSON',
            ...estadoVps()
          })
          return
        }
      }
      let vps = {}
      if (existe) {
        try {
          vps = JSON.parse(readFileSync(arq, 'utf8'))
        } catch {
          vps = null
        }
        if (!ehObjeto(vps)) {
          saida({ ok: false, motivo: 'o arquivo da VPS não é um objeto JSON', ...estadoVps() })
          return
        }
      }
      const base = ehObjeto(a.baseDoPonto) ? a.baseDoPonto : null
      const out = {}
      for (const [k, v] of Object.entries(vps)) {
        if (!doApelido(k, apelido)) out[k] = v
        else if (!base) {
          if (k in inst) out[k] = inst[k]
        } else if (k in inst) {
          out[k] = base[k] === hashDoValor(inst[k]) ? v : inst[k]
        } else if (!(k in base)) out[k] = v // a instância nunca a teve: é de outra instância do mesmo apelido
      }
      for (const [k, v] of Object.entries(inst)) {
        if (!doApelido(k, apelido) || k in out) continue
        if (base && base[k] === hashDoValor(v)) continue // a instância não mexeu e a VPS a tirou: não ressuscita
        out[k] = v
      }
      if (!(existe === false && Object.keys(out).length === 0)) {
        const texto = JSON.stringify(out, null, 2)
        if (!existe || JSON.stringify(vps) !== JSON.stringify(out)) escreverAtomico(arq, texto)
      }
      saida({ ok: true, ...estadoVps() })
    })
  } else if (operacao === 'aplicar-ia') {
    // A `.IA` que o documentador mudou na instância e não está no git. O stdin traz `{ itens: [{ caminho, b64, base, baseB64? }] }`;
    // `base` é o hash que o arquivo tinha quando a instância nasceu (null = não existia) e `baseB64`, quando o executor guardou, o
    // conteúdo dele. Resultado por arquivo: `igual`, `gravado` (o da VPS ainda era o do nascimento), `mesclado` (a VPS mudou no
    // meio-tempo e a mescla de três vias, base x VPS x instância, saiu limpa) ou `conflito`: NÃO sobrescreve, grava
    // `<arquivo>.conflito-<slug>` ao lado, anota em `backlog/<slug>/observacoes/ia-em-conflito.md` e deixa o do clone intacto.
    // A mescla roda AQUI (o `git merge-file` da VPS) e não no notebook: é onde o "nossa" mora, então ler, mesclar e gravar só se ele
    // não mudou acontece num processo só, sem trazer o arquivo e levá-lo de volta por ssh (outra janela para a corrida).
    const slug = seguro(a.slug, 'slug')
    const repo = relSeguro(a.repo, 'repositório')
    const raizRepo = join(HOME, repo)
    if (!existePasta(raizRepo)) throw new Error('repositório inexistente na VPS')
    const real = realpathSync(raizRepo)
    const { itens } = JSON.parse(lerTudoDoStdin().toString('utf8') || '{"itens":[]}')
    const r = {}
    for (const { caminho, b64, base, baseB64, criarSeAusente } of itens) {
      relSeguro(caminho)
      // Além da `.IA`, só `CLAUDE.md` e `AGENTS.md` NA RAIZ (nome exato, um nível): `sub/CLAUDE.md`, `CLAUDE.md.bak` e afins não passam.
      if (!/^((\.IA|docs\/\.IA)\/|(CLAUDE|AGENTS)\.md$)/.test(caminho))
        throw new Error('caminho fora da .IA')
      const alvo = join(raizRepo, caminho)
      // Nada de escrever por um link: o caminho tem de sair debaixo do repositório de verdade.
      let pai = dirname(alvo)
      while (!existsSync(pai)) pai = dirname(pai)
      if (!(realpathSync(pai) + sep).startsWith(real + sep))
        throw new Error('caminho sai do repositório')
      // Defesa em profundidade: a ficha das guardas do cliente (o que pode ser lido e escrito lá) é do dono, na VPS; o executor já não a
      // devolve, e se um pedido a trouxer mesmo assim a VPS a ignora. ÚNICA exceção: o `ambientes.json` que o ONBOARDING criou na instância
      // (`criarSeAusente`, que só o executor manda e só para a sessão sem slug) vale se NÃO existe nada nesse caminho na VPS e a forma é a
      // mínima. Nunca altera nem apaga um existente; o `preview.json` nunca volta.
      if (/^(docs\/)?\.IA\/environment\/(ambientes|preview)\.json$/.test(caminho)) {
        if (criarSeAusente !== true || !/\/ambientes\.json$/.test(caminho)) {
          r[caminho] = 'ignorado'
          continue
        }
        let existe = true
        try {
          lstatSync(alvo)
        } catch {
          existe = false // `lstat`: um link solto também conta como "existe" (não se escreve por ele)
        }
        if (existe) {
          r[caminho] = 'ignorado'
          continue
        }
        const motivo = motivoDaFichaDeAmbientesInvalida(Buffer.from(b64, 'base64'))
        if (motivo) {
          r[caminho] = `recusado: ${motivo}`
          continue
        }
        // Criação EXCLUSIVA: o arquivo vai inteiro para um temporário e `link` só cria o nome final se ele não existir (EEXIST = surgiu
        // no meio, fica o que está lá). O `rename` do `escreverAtomico` sobrescreveria.
        mkdirSync(dirname(alvo), { recursive: true })
        if (!(realpathSync(dirname(alvo)) + sep).startsWith(real + sep))
          throw new Error('caminho sai do repositório')
        const tmp = `${alvo}.novo-${process.pid}-${Date.now()}`
        writeFileSync(tmp, Buffer.from(b64, 'base64'), { flag: 'wx' })
        try {
          linkSync(tmp, alvo)
          r[caminho] = 'criado'
        } catch (e) {
          if (e.code !== 'EEXIST') throw e
          r[caminho] = 'ignorado'
        } finally {
          rmSync(tmp, { force: true })
        }
        continue
      }
      const dados = Buffer.from(b64, 'base64')
      // Base sem o hash que o executor registrou na criação não é base: sem mescla.
      let baseDados = baseB64 != null ? Buffer.from(baseB64, 'base64') : null
      if (baseDados && sha1(baseDados) !== base) baseDados = null
      const lerAtual = () => {
        try {
          const st = lstatSync(alvo)
          if (st.isSymbolicLink() || !st.isFile()) return { ehLink: true, dados: null, hash: null }
          const d = readFileSync(alvo)
          return { ehLink: false, dados: d, hash: sha1(d) }
        } catch {
          return { ehLink: false, dados: null, hash: null } // não existe
        }
      }
      let at = lerAtual()
      let resultado = null
      if (at.hash === sha1(dados)) resultado = 'igual'
      else if (!at.ehLink && at.hash === (base ?? null)) {
        escreverAtomico(alvo, dados)
        resultado = 'gravado'
      } else if (!at.ehLink && at.dados && baseDados) {
        // Duas tentativas: se a VPS mudou entre ler e gravar, mescla de novo sobre o novo "nossa"; mudando outra vez, é conflito.
        for (let tentativa = 0; tentativa < 2 && !at.ehLink && at.dados; tentativa++) {
          if (at.hash === sha1(dados)) {
            resultado = 'igual'
            break
          }
          const mesclado = mesclarTresVias(baseDados, at.dados, dados)
          if (!mesclado) break
          pausaDeTeste(tentativa)
          const agora = lerAtual()
          if (agora.hash === at.hash) {
            if (!mesclado.equals(at.dados)) escreverAtomico(alvo, mesclado)
            resultado = 'mesclado'
            break
          }
          at = agora
        }
      }
      if (!resultado) {
        escreverAtomico(`${alvo}.conflito-${slug}`, dados)
        const nota = join(HOME, 'backlog', slug, 'observacoes', 'ia-em-conflito.md')
        const ja = existsSync(nota) ? readFileSync(nota, 'utf8') : ''
        const marca = `- \`${repo}/${caminho}\``
        if (!ja.includes(marca))
          escreverAtomico(
            nota,
            `${ja}${ja && !ja.endsWith('\n') ? '\n' : ''}${marca} (${new Date().toISOString()}): o arquivo mudou na VPS durante a atividade; a versão da atividade ficou em \`${caminho}.conflito-${slug}\`\n`
          )
        resultado = 'conflito'
      }
      r[caminho] = resultado
    }
    saida(r)
  } else if (operacao === 'limpar-controle') {
    // Depois de a instância ser destruída: tira da VPS os arquivos de controle de uma chave `at-<slug>` (cada atividade tem os seus e
    // eles se acumulariam). O `.jsonl` FICA: é o histórico. Só vale para `at-`: a `arq-<apelido>` é reaproveitada pela próxima.
    const chave = seguro(a.chave, 'chave')
    if (!chave.startsWith('at-')) throw new Error('só se limpa chave at-<slug>')
    const sufixos = [...SUFIXOS, 'jsonl.visto', 'err', 'jsonl.elo', 'err.elo']
    for (const s of sufixos) rmSync(join(SESSOES, `${chave}.${s}`), { force: true })
    saida({ ok: true })
  } else if (operacao === 'listar') {
    saida({ lista: listarPasta(join(raizDe(a.raiz), seguro(a.slug, 'slug'))) })
  } else if (operacao === 'receber') {
    // O tar do stdin vira arquivos em `<raiz>/<slug>`: 'incremental' põe cada arquivo por rename e remove os de `remover`;
    // 'substituir' (o backlog no fechamento) troca a pasta inteira por temporário + rename.
    const slug = seguro(a.slug, 'slug')
    const destino = join(raizDe(a.raiz), slug)
    const tmp = extrairTar(lerTudoDoStdin())
    try {
      const origem = join(tmp, slug)
      // O que descreve processos da máquina da instância (os registros de preview) nunca entra na VPS, mesmo que o tar traga: segunda trava
      // depois do `--exclude` do executor, porque o tar vem de uma máquina em que não se confia.
      for (const nome of a.ignorar ?? []) {
        if (typeof nome !== 'string' || !nome || nome.includes('/') || nome.includes('..') || nome.includes('\0'))
          throw new Error('nome a ignorar inválido')
        rmSync(join(origem, nome), { force: true })
      }
      if (a.modo === 'substituir') {
        mkdirSync(raizDe(a.raiz), { recursive: true })
        const velho = `${destino}.velho-${process.pid}-${Date.now()}`
        if (!existsSync(origem)) mkdirSync(origem, { recursive: true })
        // Arquivos que nascem na VPS (o diário e o resumo do plano, gravados pela web) não existem na instância: sem isto a troca
        // da pasta os apagaria. Vão por cima do que tiver vindo no tar. Origem: a pasta de destino atual; senão, no backlog, a
        // `atividades/<slug>` (a web grava lá durante a atividade, e a primeira troca do fechamento ainda não tem backlog na VPS).
        // Valida e copia para dentro de `origem` (ainda no `tmp`, que o `finally` limpa) ANTES de criar a `.novo-*`: uma falha aqui
        // não pode deixar ao lado do destino uma pasta com `atividade.json` que a web e a ponte varreriam como atividade.
        const preservados = []
        for (const nome of a.preservar ?? []) {
          if (
            typeof nome !== 'string' ||
            !nome ||
            nome.includes('/') ||
            nome.includes('..') ||
            nome.includes('\0')
          )
            throw new Error('nome a preservar inválido')
          const candidatos = [join(destino, nome)]
          if (a.raiz === 'backlog') candidatos.push(join(HOME, 'atividades', slug, nome))
          const fonte = candidatos.find((c) => existsSync(c))
          if (!fonte) continue
          const tamanho = statSync(fonte).size
          copyFileSync(fonte, join(origem, nome))
          preservados.push({ nome, fonte, tamanho, daPastaAtual: fonte === join(destino, nome) })
        }
        const novo = `${destino}.novo-${process.pid}-${Date.now()}`
        renameSync(origem, novo)
        if (existsSync(destino)) renameSync(destino, velho)
        renameSync(novo, destino)
        // Corrida com a web: ela pode ter gravado na pasta velha entre a cópia e a troca. Cauda do .jsonl é acrescentada; os
        // outros, copiados de novo inteiros. Melhor esforço: a troca já foi feita, então uma falha aqui (arquivo que sumiu) não pode
        // impedir o `rmSync(velho)` nem fazer a operação falhar.
        try {
          for (const { nome, fonte: f0, tamanho, daPastaAtual } of preservados) {
            const fonte = daPastaAtual ? join(velho, nome) : f0 // a pasta de destino antiga agora é a `velho`
            if (!existsSync(fonte) || statSync(fonte).size === tamanho) continue
            if (!nome.endsWith('.jsonl')) copyFileSync(fonte, join(destino, nome))
            else if (statSync(fonte).size > tamanho)
              appendFileSync(join(destino, nome), readFileSync(fonte).subarray(tamanho))
            else copyFileSync(fonte, join(destino, nome))
          }
        } catch {
          // engolido de propósito (ver acima)
        }
        rmSync(velho, { recursive: true, force: true })
      } else {
        if (existsSync(origem)) moverArquivos(origem, destino)
        else mkdirSync(destino, { recursive: true })
        for (const rel of a.remover ?? []) {
          if (rel.includes('..') || rel.startsWith('/'))
            throw new Error('caminho a remover inválido')
          rmSync(join(destino, rel), { force: true })
        }
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
    saida({ ok: true })
  } else if (operacao === 'remover-pasta') {
    rmSync(join(raizDe(a.raiz), seguro(a.slug, 'slug')), { recursive: true, force: true })
    saida({ ok: true })
  } else if (operacao === 'fila-apagar') {
    // Só apaga o pedido que atendi: um mais novo (outro id) sobrescreveu o arquivo e ainda espera.
    const arq = join(EXEC, 'fila', `${seguro(a.chave, 'chave')}.json`)
    const atual = lerJson(arq)
    if (atual && atual.id === a.id) rmSync(arq, { force: true })
    saida({ ok: true, apagado: !existsSync(arq) })
  } else if (operacao === 'fila-falha') {
    // O pedido vai para `fila/falhas/<chave>.json` com o erro, GRAVADO AGORA (a web usa o mtime deste arquivo como a hora da falha).
    const arq = join(EXEC, 'fila', `${seguro(a.chave, 'chave')}.json`)
    const atual = lerJson(arq) ?? {}
    if (a.id && atual.id && atual.id !== a.id) {
      saida({ ok: false, motivo: 'há pedido mais novo' })
      return
    }
    escreverAtomico(
      join(EXEC, 'fila', 'falhas', `${a.chave}.json`),
      JSON.stringify({
        ...atual,
        ...(atual.em ? { emPedido: atual.em } : {}),
        em: new Date().toISOString(),
        erro: String(a.erro).slice(0, 500)
      })
    )
    rmSync(arq, { force: true })
    saida({ ok: true })
  } else if (operacao === 'fetch-bundle') {
    // I7: leva branches do bundle para refs/heads/<branch> do clone, sem tocar árvore de trabalho nem HEAD. Cada uma por si.
    const repo = join(HOME, a.repo)
    mkdirSync(join(EXEC, 'tmp'), { recursive: true })
    const arq = join(EXEC, 'tmp', `bundle-${process.pid}-${Date.now()}`)
    writeFileSync(arq, lerTudoDoStdin())
    const r = {}
    try {
      const head = git(repo, ['symbolic-ref', '--short', '-q', 'HEAD']).saida
      for (const ref of a.refs) {
        if (ref === head) {
          r[ref] = { ok: false, motivo: 'é a branch em uso no clone' }
          continue
        }
        // Sem `+`: só avanço. Branch que a VPS já tinha e não é ancestral do que veio fica como está e vira pendência.
        const f = git(repo, [
          'fetch',
          '--no-tags',
          '--no-write-fetch-head',
          arq,
          `refs/heads/${ref}:refs/heads/${ref}`
        ])
        if (f.ok) {
          r[ref] = { ok: true }
          continue
        }
        const motivo = f.erro.split('\n').slice(-1)[0].slice(0, 200)
        // Exceção única: a branch que ESTE executor mesmo entregou antes e que a VPS não tocou desde então (o sha atual é o que
        // ele informou em `esperado`). A Arquiteta reescreve o próprio commit (`commit --amend`) depois da primeira entrega; sem
        // isto a branch ficava presa em non-fast-forward e a instância nunca podia ser destruída. A troca é atômica
        // (`update-ref <novo> <antigo>`): se alguém mexer na branch entre a conferência e a troca, nada muda.
        const esperado = a.esperado?.[ref]
        if (typeof esperado !== 'string' || !/^[0-9a-f]{40}$/.test(esperado)) {
          r[ref] = { ok: false, motivo }
          continue
        }
        const atual = git(repo, ['rev-parse', '-q', '--verify', `refs/heads/${ref}`]).saida
        if (atual !== esperado) {
          r[ref] = {
            ok: false,
            motivo: `${motivo} (e a VPS mexeu na branch depois da entrega: não reescrevo)`
          }
          continue
        }
        const temp = `refs/mikoshi-elo/${ref}`
        const g = git(repo, [
          'fetch',
          '--no-tags',
          '--no-write-fetch-head',
          arq,
          `+refs/heads/${ref}:${temp}`
        ])
        const novo = g.ok ? git(repo, ['rev-parse', '-q', '--verify', temp]).saida : ''
        const u = novo ? git(repo, ['update-ref', `refs/heads/${ref}`, novo, atual]) : null
        git(repo, ['update-ref', '-d', temp])
        r[ref] = u?.ok ? { ok: true, reescrita: true } : { ok: false, motivo }
      }
    } finally {
      rmSync(arq, { force: true })
    }
    saida(r)
  } else if (operacao === 'git-remoto') {
    // O git que fala com o remoto do cliente, rodado no clone da VPS (que tem a credencial) a pedido de uma instância. Forma fixa,
    // `origin` literal, sem prompt de senha, com teto de tempo; a saída volta sem `usuario:senha@` e até 64 KB.
    const repo = repoDaAcao(a)
    if (!formaGit(a.args)) {
      saida({ ok: false, saida: 'a forma do git não é aceita' })
      return
    }
    const teto = Math.min(600_000, Math.max(5_000, Number(a.timeoutMs) || 60_000))
    const r = spawnSync('git', ['-C', repo, ...a.args], {
      encoding: 'utf8',
      timeout: teto,
      killSignal: 'SIGKILL',
      maxBuffer: 32 << 20,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
    })
    const estourou = r.error?.code === 'ETIMEDOUT'
    const texto = [r.stdout, r.stderr, estourou ? `[tempo esgotado: ${teto / 1000} s]` : '']
      .filter((x) => x && String(x).trim())
      .join('\n')
    saida({
      ok: r.status === 0 && !r.error,
      saida: semCredencial(texto).trim().slice(0, SAIDA_MAXIMA)
    })
  } else if (operacao === 'git-refs') {
    const repo = repoDaAcao(a)
    saida({
      head: git(repo, ['symbolic-ref', '--short', '-q', 'HEAD']).saida,
      heads: refsDoPrefixo(repo, 'refs/heads'),
      remotas: refsDoPrefixo(repo, 'refs/remotes/origin')
    })
  } else if (operacao === 'bundle-refs') {
    // As refs remotas que mudaram, como bundle no stdout, para a instância. Os shas que a instância já tem vêm no STDIN (um por
    // linha) e entram como `^sha`, só os que este clone conhece.
    const repo = repoDaAcao(a)
    const refs = a.refs ?? []
    if (!refs.length || !refs.every(refDeAcaoOk)) throw new Error('refs inválidas')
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
  } else if (operacao === 'receber-bundle') {
    // O bundle do stdin entra SÓ em refs temporárias de ação (`refs/mikoshi/acao/<id>`): é o sha que a instância quer publicar na base.
    const repo = repoDaAcao(a)
    const mapa = a.mapa ?? []
    if (
      !mapa.length ||
      !mapa.every((m) => refOk(m.de) && refOk(m.para) && m.para.startsWith('refs/mikoshi/acao/'))
    )
      throw new Error('mapa de refs inválido')
    mkdirSync(join(EXEC, 'tmp'), { recursive: true })
    const arq = join(EXEC, 'tmp', `acao-${process.pid}-${Date.now()}`)
    writeFileSync(arq, lerTudoDoStdin())
    try {
      const f = git(repo, [
        'fetch',
        '--no-tags',
        '--no-write-fetch-head',
        arq,
        ...mapa.map((m) => `+${m.de}:${m.para}`)
      ])
      saida({ ok: f.ok, erro: f.erro.split('\n').slice(-1)[0] })
    } finally {
      rmSync(arq, { force: true })
    }
  } else if (operacao === 'definir-refs') {
    // Põe (sha) ou apaga (null) refs remotas de `origin` e temporárias de ação. NUNCA `refs/heads`: a base do clone não é daqui.
    const repo = repoDaAcao(a)
    const erros = []
    for (const [nome, sha] of Object.entries(a.refs ?? {})) {
      if (!refDeAcaoOk(nome) || (sha !== null && !SHA40.test(sha))) throw new Error('ref inválida')
      const u = git(repo, ['update-ref', ...(sha === null ? ['-d', nome] : [nome, sha])])
      if (!u.ok) erros.push(`${nome}: ${u.erro.split('\n').slice(-1)[0]}`)
    }
    saida({ ok: erros.length === 0, erros })
  } else if (operacao === 'ficha-sintetica') {
    // A ficha de acessos SINTÉTICA (só a política) que o script da ponte gera para a instância: a de verdade nunca desce. O
    // apelido é validado e o script roda SEM shell, com teto de 30 s. Devolve o JSON da última linha do stdout já interpretado.
    const apelido = a.apelido
    if (typeof apelido !== 'string' || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(apelido))
      throw new Error('apelido inválido')
    const script = join(PONTE, 'ficha-para-instancia.mjs')
    if (!existsSync(script)) {
      saida({ estado: 'sem-script' })
      return
    }
    const r = spawnSync(process.execPath, [script, apelido, '--home', HOME], {
      encoding: 'utf8',
      timeout: 30_000,
      killSignal: 'SIGKILL',
      maxBuffer: 1 << 20,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    if (r.error || r.status !== 0) {
      saida({
        estado: 'falhou',
        motivo:
          r.error?.code === 'ETIMEDOUT' ? 'passou de 30 s' : `o script saiu com código ${r.status}`
      })
      return
    }
    let o = null
    try {
      const linhas = String(r.stdout ?? '')
        .split('\n')
        .filter((l) => l.trim())
      o = JSON.parse(linhas[linhas.length - 1])
    } catch {
      // ilegível
    }
    if (!o || typeof o !== 'object' || Array.isArray(o) || typeof o.estado !== 'string') {
      saida({ estado: 'ilegivel' })
      return
    }
    saida({
      estado: o.estado,
      ...(typeof o.motivo === 'string' ? { motivo: o.motivo.slice(0, 200) } : {}),
      ...(o.markdown !== undefined ? { markdown: o.markdown } : {}),
      // Os nomes do ambiente (sem segredo) seguem como vierem, só limitados em tamanho: quem confere a forma é o executor.
      ...(o.nomes !== undefined && JSON.stringify(o.nomes).length <= 8192 ? { nomes: o.nomes } : {})
    })
  } else if (operacao === 'decisoes-do-projeto') {
    // As DECISÕES REGISTRADAS do dono (`acessos/<apelido>/decisoes.json`, texto dele, sem credencial) que descem com a ficha: sem
    // elas os agentes da instância rodam sem as regras do projeto. Quem lê e valida é ESTE auxiliar (não o script da ponte) e o que
    // sai é o JSON reserializado, nunca o texto cru do arquivo. Sem conteúdo fora do estado `ok`: o motivo é só o estado.
    const apelido = a.apelido
    if (typeof apelido !== 'string' || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(apelido))
      throw new Error('apelido inválido')
    const arq = join(HOME, 'acessos', apelido, 'decisoes.json')
    let st = null
    try {
      st = lstatSync(arq)
    } catch {
      // sem arquivo
    }
    // lstat: um link (mesmo para um json bom) não vale, porque aponta para fora da ficha do projeto
    if (!st) saida({ estado: 'ausente' })
    else if (!st.isFile()) saida({ estado: 'invalido' })
    else if (st.size > 256 * 1024) saida({ estado: 'grande-demais' })
    else {
      let o = null
      try {
        o = JSON.parse(readFileSync(arq, 'utf8'))
      } catch {
        // JSON torto
      }
      if (!o || typeof o !== 'object' || Array.isArray(o) || !Array.isArray(o.decisoes))
        saida({ estado: 'invalido' })
      else saida({ estado: 'ok', decisoes: JSON.stringify(o), total: o.decisoes.length })
    }
  } else if (operacao === 'ambiente-ler') {
    // A LEITURA do ambiente do cliente a pedido de uma instância (que não tem VPN nem credencial): roda o `ambiente.mjs` da ponte
    // da VPS, que tem as guardas de leitura, a VPN e a máscara de segredo. Este auxiliar é a última barreira da FORMA (`rodarAmbiente`):
    // valida tudo de novo, sem shell, e o `texto` vem no STDIN (a linha de comando do ssh já leva o código inteiro deste arquivo e um
    // argumento do Linux passa de 128 KB com facilidade). Nunca lê ambientes.json nem segredos.
    if (!['sql', 'comando'].includes(a.funcao)) {
      saida({ ok: false, saida: 'a forma do pedido de ambiente não é aceita' })
      return
    }
    rodarAmbiente(a, { subcomando: a.funcao, texto: lerTudoDoStdin().toString('utf8') })
  } else if (operacao === 'ambiente-escrever') {
    // A ESCRITA no ambiente do cliente a pedido de uma instância. O executor já conferiu o ok do dono (modo `cartao`: roda `escrita`)
    // ou deixa a VPS decidir pela ficha dela (modo `prova`: roda `escrita-de-prova`, sem cartão, e o `ambiente.mjs` recusa o que a ficha
    // não reconhece como prova). Na prova, as branches que ESTA atividade publicou vão na variável MIKOSHI_BRANCHES_DA_ATIVIDADE: vêm
    // do estado do executor, nunca da instância. O stdin é `{ texto, branches? }` (as branches não pesam na linha de comando).
    let entrada = null
    try {
      entrada = JSON.parse(lerTudoDoStdin().toString('utf8'))
    } catch {
      // ilegível
    }
    const branches = entrada?.branches ?? []
    if (
      !['cartao', 'prova'].includes(a.modo) ||
      entrada == null ||
      typeof entrada.texto !== 'string' ||
      !Array.isArray(branches) ||
      branches.length > 200 ||
      branches.some(
        (b) => typeof b !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,200}$/.test(b)
      ) ||
      (a.modo === 'cartao' && entrada.branches !== undefined)
    ) {
      saida({ ok: false, saida: 'a forma do pedido de ambiente não é aceita' })
      return
    }
    rodarAmbiente(a, {
      subcomando: a.modo === 'cartao' ? 'escrita' : 'escrita-de-prova',
      texto: entrada.texto,
      antiga: 'a ponte da VPS ainda não sabe escrever a pedido',
      envExtra:
        a.modo === 'prova' ? { MIKOSHI_BRANCHES_DA_ATIVIDADE: JSON.stringify(branches) } : {}
    })
  } else if (operacao === 'envio-espera') {
    // Prepara a área de espera de UM envio: apaga o resto de uma chamada com o mesmo id que caiu no meio e cria a pasta em 700 (o
    // `mode` do mkdir recursivo passa pela umask, por isso o chmod explícito de `mikoshi-executor` para baixo).
    const espera = esperaDoEnvio(a.chave, a.id)
    rmSync(espera, { recursive: true, force: true })
    mkdirSync(espera, { recursive: true, mode: 0o700 })
    for (let d = espera; d !== join(HOME, '.cache'); d = dirname(d)) chmodSync(d, 0o700)
    saida({ ok: true })
  } else if (operacao === 'envio-apagar-espera') {
    // A área de UM envio (`id`) ou, sem `id`, de todas as da sessão. Só se apaga debaixo de `~/.cache/mikoshi-executor/envio/`.
    rmSync(esperaDoEnvio(a.chave, a.id ?? null), { recursive: true, force: true })
    saida({ ok: true })
  } else if (operacao === 'ambiente-envio') {
    // O ENVIO de uma pasta (já na área de espera, copiada pelo executor) ao servidor do cliente, pelo `ambiente.mjs`. Com cartão
    // (`modo: 'cartao'`), o executor já conferiu o ok do dono e manda a impressão digital do cartão: o `ambiente.mjs` recalcula a da
    // pasta de espera e recusa se diferir. Sem cartão (`modo: 'prova'`), roda `envio-de-prova` e a ficha da VPS decide.
    const falhaEnvio = (motivo) => saida({ ok: false, saida: motivo })
    const destino = a.destino
    const digest = a.digest
    if (
      !['cartao', 'prova'].includes(a.modo) ||
      typeof destino !== 'string' ||
      destino.length > 300 ||
      !/^\/[A-Za-z0-9_./-]+$/.test(destino) ||
      destino.split('/').includes('..') ||
      (a.modo === 'cartao'
        ? typeof digest !== 'string' || !/^[0-9a-fA-F]{16,128}$/.test(digest)
        : digest !== undefined)
    ) {
      falhaEnvio('a forma do pedido de ambiente não é aceita')
      return
    }
    const espera = esperaDoEnvio(a.chave, a.id)
    let st = null
    try {
      st = lstatSync(espera)
    } catch {
      // sem área
    }
    if (!st || !st.isDirectory() || st.isSymbolicLink()) {
      falhaEnvio('a área de espera do envio não existe')
      return
    }
    // A conta do que está na espera é feita AQUI (a da instância foi só uma amostra): só arquivo comum, nos tetos.
    const lista = contarEspera(espera)
    if (lista.estourou || lista.estranho || !lista.arquivos) {
      falhaEnvio(
        lista.estranho
          ? 'a pasta de espera tem algo que não é arquivo comum'
          : lista.estourou
            ? `a pasta de espera passa dos tetos (${ENVIO_TOTAL_MAXIMO / (1024 * 1024)} MB e ${ENVIO_ARQUIVOS_MAXIMO} arquivos)`
            : 'a pasta de espera está vazia'
      )
      return
    }
    rodarAmbiente(a, {
      subcomando: a.modo === 'cartao' ? 'envio' : 'envio-de-prova',
      args: [a.ambiente, espera, destino],
      antiga: 'a ponte da VPS ainda não sabe enviar arquivos a pedido',
      envExtra: a.modo === 'cartao' ? { MIKOSHI_DIGEST_ESPERADO: digest } : {},
      extra: { arquivos: lista.arquivos, bytes: lista.bytes }
    })
  } else if (operacao === 'plano-espera') {
    // Prepara as pastas de espera de UM plano: `<id>/1` ... `<id>/<quantas>`, cada uma em 700 (apaga antes o resto de uma chamada com o
    // mesmo id que caiu no meio). Moram debaixo de `envio/<chave>/`: o fim de atividade e o apagar-espera do envio as limpam também.
    const quantas = a.quantas
    if (!Number.isInteger(quantas) || quantas < 1 || quantas > 25) {
      saida({ ok: false, saida: 'a forma do pedido de ambiente não é aceita' })
      return
    }
    const espera = esperaDoEnvio(a.chave, a.id)
    rmSync(espera, { recursive: true, force: true })
    for (let n = 1; n <= quantas; n++)
      mkdirSync(join(espera, String(n)), { recursive: true, mode: 0o700 })
    // O `mode` do mkdir recursivo passa pela umask: o chmod explícito vai de `mikoshi-executor` para baixo.
    for (let d = espera; d !== join(HOME, '.cache'); d = dirname(d)) chmodSync(d, 0o700)
    for (let n = 1; n <= quantas; n++) chmodSync(join(espera, String(n)), 0o700)
    saida({ ok: true })
  } else if (operacao === 'ambiente-plano') {
    // A PUBLICAÇÃO POR PLANO no servidor do cliente (o `plano` do `ambiente.mjs`). O executor já conferiu a autorização; `modo` diz qual:
    // `cartao` roda `plano` e `plano` ou `merge` rodam `plano-sem-cartao <ambiente> <modo>` (a ficha da VPS ainda pode recusar). O plano
    // vem no STDIN `{ passos, conferir, opcoes, digests }` e o filho recebe o mesmo mais `esperas` (as pastas de espera, uma por passo
    // `enviar`, na ordem). Este auxiliar é a última barreira da forma: confere tudo de novo e a conta das esperas é feita aqui.
    const falhaPlano = (motivo) => saida({ ok: false, saida: motivo })
    let plano = null
    try {
      plano = JSON.parse(lerTudoDoStdin().toString('utf8'))
    } catch {
      // ilegível
    }
    const objeto = (v) => v != null && typeof v === 'object' && !Array.isArray(v)
    const passos = plano?.passos
    const digests = plano?.digests
    const conferir = plano?.conferir
    const opcoes = plano?.opcoes
    if (
      !['cartao', 'plano', 'merge'].includes(a.modo) ||
      !objeto(plano) ||
      !Array.isArray(passos) ||
      passos.length < 1 ||
      passos.length > 25 ||
      !passos.every(
        (p) =>
          objeto(p) &&
          ((p.tipo === 'comando' &&
            typeof p.comando === 'string' &&
            p.comando.length >= 1 &&
            p.comando.length <= 4000 &&
            !p.comando.includes('\0')) ||
            (p.tipo === 'enviar' &&
              typeof p.origem === 'string' &&
              p.origem.length <= 300 &&
              typeof p.destino === 'string' &&
              p.destino.length <= 300 &&
              /^\/[A-Za-z0-9_./-]+$/.test(p.destino) &&
              !p.destino.split('/').includes('..')))
      ) ||
      !Array.isArray(conferir) ||
      conferir.length > 5 ||
      !conferir.every(objeto) ||
      !objeto(opcoes) ||
      Object.keys(opcoes).length > 20 ||
      !Object.entries(opcoes).every(
        ([k, v]) =>
          /^[A-Za-z]{1,40}$/.test(k) &&
          (typeof v === 'boolean' ||
            Number.isFinite(v) ||
            (typeof v === 'string' && v.length <= 200 && !v.includes('\0')))
      ) ||
      !Array.isArray(digests) ||
      digests.length !== passos.filter((p) => p.tipo === 'enviar').length ||
      !digests.every((d) => typeof d === 'string' && /^[0-9a-fA-F]{16,128}$/.test(d))
    ) {
      falhaPlano('a forma do pedido de ambiente não é aceita')
      return
    }
    // As pastas de espera: uma por `enviar`, só arquivo comum, cada uma nos tetos do envio e todas juntas em 400 MB.
    const esperas = []
    let arquivos = 0
    let bytes = 0
    for (let n = 1; n <= digests.length; n++) {
      const dir = join(esperaDoEnvio(a.chave, a.id), String(n))
      let st = null
      try {
        st = lstatSync(dir)
      } catch {
        // sem pasta
      }
      if (!st || !st.isDirectory() || st.isSymbolicLink()) {
        falhaPlano('a área de espera do plano não existe')
        return
      }
      const lista = contarEspera(dir)
      if (lista.estourou || lista.estranho || !lista.arquivos) {
        falhaPlano(
          lista.estranho
            ? 'a pasta de espera tem algo que não é arquivo comum'
            : lista.estourou
              ? `a pasta de espera passa dos tetos (${ENVIO_TOTAL_MAXIMO / (1024 * 1024)} MB e ${ENVIO_ARQUIVOS_MAXIMO} arquivos)`
              : 'a pasta de espera está vazia'
        )
        return
      }
      arquivos += lista.arquivos
      bytes += lista.bytes
      esperas.push(dir)
    }
    if (bytes > PLANO_TOTAL_MAXIMO) {
      falhaPlano(`o plano passa de ${PLANO_TOTAL_MAXIMO / (1024 * 1024)} MB no total`)
      return
    }
    rodarAmbiente(a, {
      subcomando: a.modo === 'cartao' ? 'plano' : 'plano-sem-cartao',
      args: a.modo === 'cartao' ? [a.ambiente] : [a.ambiente, a.modo],
      entrada: JSON.stringify({ passos, conferir, opcoes, digests, esperas }),
      antiga: 'a ponte da VPS ainda não sabe publicar a pedido',
      tetoMaximo: 30 * 60_000,
      repassar: ['passos', 'conferencias', 'reload', 'limpeza', 'vpn', 'recusado'],
      extra: { arquivos, bytes }
    })
  } else if (operacao === 'ambiente-dados') {
    // Os DADOS DE TESTE (criar ou limpar) a pedido de uma instância: com cartão o executor já conferiu o ok do dono; sem cartão a VPS
    // decide pela ficha dela (`dados-de-teste-sem-cartao`). O `ambiente` do texto, se veio, é o do pedido (o executor confere).
    if (
      !['cartao', 'prova'].includes(a.modo) ||
      !['criar', 'limpar'].includes(a.operacao) ||
      (a.ambienteDoTexto !== undefined &&
        (typeof a.ambienteDoTexto !== 'string' ||
          !/^[\p{L}\p{N}_.-]{1,60}$/u.test(a.ambienteDoTexto)))
    ) {
      saida({ ok: false, saida: 'a forma do pedido de ambiente não é aceita' })
      return
    }
    rodarAmbiente(a, {
      subcomando: a.modo === 'cartao' ? 'dados-de-teste' : 'dados-de-teste-sem-cartao',
      // O ambiente do ENVELOPE (o que o cartão cobre) sempre vai à CLI: sem ele a CLI usaria o `ambienteDeTeste` da ficha, que pode não ser o que o dono viu.
      // `ambienteDoTexto`, se veio, é igual a ele (o executor confere); aqui só se valida a forma.
      args: [a.operacao, a.ambiente],
      antiga: 'a ponte da VPS ainda não sabe criar dados de teste a pedido'
    })
  } else if (operacao === 'ambiente-legado') {
    // A LEITURA do legado (1 a 5 rotas, só leitura, sem cartão): as rotas vêm no stdin como `{ rotas }` e seguem no stdin do filho.
    let entrada = null
    try {
      entrada = JSON.parse(lerTudoDoStdin().toString('utf8'))
    } catch {
      // ilegível
    }
    const rotas = entrada?.rotas
    if (
      !Array.isArray(rotas) ||
      rotas.length < 1 ||
      rotas.length > 5 ||
      rotas.some(
        (r) =>
          typeof r !== 'string' ||
          r.length < 1 ||
          r.length > 300 ||
          [...r].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
      )
    ) {
      saida({ ok: false, saida: 'a forma do pedido de ambiente não é aceita' })
      return
    }
    rodarAmbiente(a, {
      subcomando: 'ler-legado',
      args: [a.ambiente],
      entrada: JSON.stringify({ rotas }),
      antiga: 'a ponte da VPS ainda não sabe ler o legado a pedido'
    })
  } else if (operacao === 'tela-rodar') {
    rodarTela(a, lerTudoDoStdin().toString('utf8'))
  } else if (operacao === 'tela-apagar-espera') {
    // A área de espera de UMA chamada (`id`) ou, sem `id`, de todas as da sessão. Os nomes são validados: só se apaga debaixo de
    // `~/.cache/mikoshi-executor/tela/`.
    rmSync(esperaDaTela(a.chave, a.id ?? null), { recursive: true, force: true })
    saida({ ok: true })
  } else if (operacao === 'card-ler') {
    rodarCard(a, lerTudoDoStdin().toString('utf8'))
  } else if (operacao === 'card-apagar-espera') {
    // A área de espera de UMA chamada (`id`) ou, sem `id`, de todas as da sessão: só se apaga debaixo de `~/.cache/mikoshi-executor/card/`.
    rmSync(esperaDoCard(a.chave, a.id ?? null), { recursive: true, force: true })
    saida({ ok: true })
  } else if (operacao === 'api-chamar') {
    rodarApi(a, lerTudoDoStdin().toString('utf8'))
  } else if (operacao === 'api-apagar-espera') {
    // A área de espera de UMA chamada (`id`) ou, sem `id`, de todas as da sessão: só se apaga debaixo de `~/.cache/mikoshi-executor/api/`.
    rmSync(esperaDaApi(a.chave, a.id ?? null), { recursive: true, force: true })
    saida({ ok: true })
  } else if (operacao === 'tela-fechar') {
    // O fim de uma atividade: apaga as áreas de espera da sessão e, com `slug`, manda o `tela-pela-vps.mjs` apagar as sessões de login
    // dela (que moram na VPS). Script ausente = ponte da VPS ainda sem a prova de tela: nada a limpar, e não é falha.
    rmSync(esperaDaTela(a.chave, null), { recursive: true, force: true })
    rmSync(esperaDoEnvio(a.chave, null), { recursive: true, force: true }) // as do envio moram ao lado: o mesmo fim de atividade
    rmSync(esperaDoCard(a.chave, null), { recursive: true, force: true }) // e as da leitura do card
    rmSync(esperaDaApi(a.chave, null), { recursive: true, force: true }) // e as do chamar_api
    if (a.slug == null) {
      saida({ ok: true, script: 'sem-slug' })
      return
    }
    const apelido = apelidoDe(a.apelido)
    const slug = seguro(a.slug, 'slug')
    // O porta-tokens do `chamar_api` (o valor do token só existe na VPS) sai junto: o script de lá o apaga. Ponte sem o script (ainda antiga) = nada a limpar.
    // O desfecho vai no campo `api` e NUNCA muda o `ok` da limpeza da tela, que é a que o executor já conhecia.
    let api = 'ausente'
    const scriptApi = join(PONTE, 'api-pela-vps.mjs')
    if (existsSync(scriptApi)) {
      const ra = spawnSync(process.execPath, [scriptApi, 'limpar', apelido, slug], {
        timeout: 60_000,
        killSignal: 'SIGKILL',
        stdio: ['ignore', 'ignore', 'ignore'],
        env: ambienteLimpoDaTela()
      })
      api = ra.status === 0 ? 'rodou' : 'falhou'
    }
    const script = join(PONTE, 'tela-pela-vps.mjs')
    if (!existsSync(script)) {
      saida({ ok: true, script: 'ausente', api })
      return
    }
    const r = spawnSync(process.execPath, [script, 'limpar', apelido, slug], {
      timeout: 60_000,
      killSignal: 'SIGKILL',
      stdio: ['ignore', 'ignore', 'ignore'],
      env: ambienteLimpoDaTela()
    })
    if (r.status === 0) saida({ ok: true, script: 'rodou', api })
    else saida({ ok: false, motivo: r.error ? 'não pôde rodar' : `código ${r.status}`, api })
  } else if (operacao === 'aplicar-navegador') {
    // O `navegador.json` da `.IA` volta da instância SÓ NAS CHAVES QUE A QA GRAVA (`roteiros`): o resto é a guarda da prova de tela
    // (endereços, logins, ambiente de teste, comandos de dados de teste) e é do dono, na VPS. Em vez de mesclar texto, a mescla é por
    // chave sobre o arquivo de AGORA da VPS: o que o dono mudou lá durante a atividade fica como está, byte a byte, e a versão da
    // instância das outras chaves é ignorada. No `roteiros`, só entram os roteiros que a instância criou ou mudou em relação ao
    // nascimento (um que o dono apagou na VPS no meio-tempo continua apagado). O stdin traz `{ b64, base, baseB64? }`.
    const repo = relSeguro(a.repo, 'repositório')
    const caminho = relSeguro(a.caminho)
    if (!/^(docs\/)?\.IA\/environment\/navegador\.json$/.test(caminho))
      throw new Error('só o navegador.json passa por aqui')
    const raizRepo = join(HOME, repo)
    if (!existePasta(raizRepo)) throw new Error('repositório inexistente na VPS')
    const real = realpathSync(raizRepo)
    const alvo = join(raizRepo, caminho)
    const { b64, base, baseB64 } = JSON.parse(lerTudoDoStdin().toString('utf8') || '{}')
    const objetoDe = (dados) => {
      try {
        const o = JSON.parse(dados.toString('utf8'))
        return ehObjeto(o) ? o : null
      } catch {
        return null
      }
    }
    const dela = typeof b64 === 'string' ? objetoDe(Buffer.from(b64, 'base64')) : null
    if (!dela) {
      saida({ resultado: 'invalido' }) // a instância não tem JSON de objeto: nada volta
      return
    }
    let pai = dirname(alvo)
    while (!existsSync(pai)) pai = dirname(pai)
    if (!(realpathSync(pai) + sep).startsWith(real + sep))
      throw new Error('caminho sai do repositório')
    const lerAtual = () => {
      try {
        const st = lstatSync(alvo)
        if (st.isSymbolicLink() || !st.isFile()) return null
        const dados = readFileSync(alvo)
        return { dados, hash: sha1(dados), obj: objetoDe(dados) }
      } catch {
        return null
      }
    }
    let at = lerAtual()
    if (!at) {
      saida({ resultado: 'ausente' }) // sem ficha na VPS a QA não cria (e a instância também não): nada a gravar
      return
    }
    if (!at.obj) {
      saida({ resultado: 'ilegivel' }) // a ficha da VPS não é JSON de objeto: não se mexe no que o dono tem
      return
    }
    let baseObj = null
    if (typeof baseB64 === 'string') {
      const b = Buffer.from(baseB64, 'base64')
      if (sha1(b) === base) baseObj = objetoDe(b)
    }
    // Os tetos e a forma de um roteiro são os de `ferramentas-qa.ts` (30 passos de até 600 caracteres, nota de até 600) e de
    // `navegador.ts` (30 roteiros na ficha). A VPS não importa o TypeScript: os números moram aqui também, de propósito.
    const roteiroOk = (r) => {
      if (!ehObjeto(r)) return null
      const nome = typeof r.nome === 'string' ? r.nome.trim() : ''
      const para = typeof r.para === 'string' ? r.para.trim() : ''
      if (!nome || nome.length > 80 || !para || para.length > 300) return null
      if (
        !Array.isArray(r.passos) ||
        r.passos.length < 1 ||
        r.passos.length > 30 ||
        r.passos.some((x) => !ehObjeto(x) || JSON.stringify(x).length > 600)
      )
        return null
      const nota = typeof r.nota === 'string' && r.nota.trim() ? r.nota.trim().slice(0, 600) : null
      return { nome, para, passos: r.passos, ...(nota ? { nota } : {}) }
    }
    const nomeDe = (r) => (typeof r?.nome === 'string' ? r.nome.trim().toLowerCase() : '')
    const listaDe = (o) => (Array.isArray(o?.roteiros) ? o.roteiros : [])
    // As chaves de configuração em que a instância difere (do nascimento, ou da VPS quando não há base): só os NOMES vão ao registro.
    const ref = baseObj ?? at.obj
    const ignoradas = [...new Set([...Object.keys(dela), ...Object.keys(ref)])]
      .filter((k) => k !== 'roteiros' && JSON.stringify(dela[k]) !== JSON.stringify(ref[k]))
      .sort()
    const doNascimento = listaDe(baseObj ?? at.obj)
    let aplicados = 0
    let invalidos = 0
    let foraDoTeto = 0
    let resultado = null
    for (let tentativa = 0; tentativa < 2 && at?.obj; tentativa++) {
      const lista = [...listaDe(at.obj)]
      aplicados = 0
      invalidos = 0
      foraDoTeto = 0
      for (const bruto of listaDe(dela)) {
        const novo = roteiroOk(bruto)
        if (!novo) {
          invalidos++
          continue
        }
        const antigo = roteiroOk(doNascimento.find((x) => nomeDe(x) === nomeDe(novo)))
        if (antigo && JSON.stringify(antigo) === JSON.stringify(novo)) continue // a instância não mexeu nele
        const i = lista.findIndex((x) => nomeDe(x) === nomeDe(novo))
        if (i >= 0) lista[i] = { ...lista[i], ...novo, nome: lista[i].nome }
        else if (lista.length >= 30) {
          foraDoTeto++
          continue
        } else lista.push(novo)
        aplicados++
      }
      if (!aplicados) {
        resultado = 'igual'
        break
      }
      const texto = `${JSON.stringify({ ...at.obj, roteiros: lista }, null, 2)}\n`
      pausaDeTeste(tentativa)
      const agora = lerAtual()
      if (agora?.hash === at.hash) {
        escreverAtomico(alvo, texto)
        resultado = 'gravado'
        break
      }
      at = agora // a VPS mudou entre ler e gravar: refaz sobre o arquivo novo; mudando outra vez, não grava
    }
    saida({ resultado: resultado ?? 'corrida', aplicados, invalidos, foraDoTeto, ignoradas })
  } else if (operacao === 'apagar-branch') {
    // Tira `refs/heads/<branch>` do clone SÓ se ela está exatamente no sha dado (compare-and-swap do `update-ref -d`) e não é o HEAD
    // do clone. É a limpeza da branch que a atividade devolveu e já apagou do remoto; NUNCA mexe em outra ref (por isso não é o
    // `definir-refs`, que recusa `refs/heads` de propósito).
    const repo = repoDaAcao(a)
    if (!refOk(a.branch) || !SHA40.test(a.sha)) throw new Error('branch ou sha inválido')
    const ref = `refs/heads/${a.branch}`
    if (git(repo, ['symbolic-ref', '-q', 'HEAD']).saida === ref) {
      saida({ ok: false, motivo: 'é a branch em uso (HEAD) do clone' })
      return
    }
    const atual = git(repo, ['rev-parse', '-q', '--verify', ref]).saida
    if (!atual) {
      saida({ ok: true, motivo: 'já não existia' })
      return
    }
    if (atual !== a.sha) {
      saida({ ok: false, motivo: 'o clone mexeu na branch depois da devolução (outro sha)' })
      return
    }
    const u = git(repo, ['update-ref', '-d', ref, a.sha])
    saida({ ok: u.ok, ...(u.ok ? {} : { motivo: u.erro.split('\n').slice(-1)[0] }) })
  } else if (operacao === 'casa') {
    // O HOME (e o realpath dele): o executor converte as `pasta` absolutas do pedido em caminhos relativos à casa por aqui.
    saida({ casa: HOME, real: realpathSync(HOME) })
  } else if (operacao === 'git-ref') {
    saida({ head: git(join(HOME, a.repo), ['symbolic-ref', '--short', '-q', 'HEAD']).saida })
  } else {
    throw new Error(`operação desconhecida: ${operacao}`)
  }
}

main().catch((err) => {
  process.stderr.write(`auxiliar-vps: ${String(err?.message ?? err)}\n`)
  process.exit(2)
})
