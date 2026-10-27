/**
 * O LABORATÓRIO da simulação do G.29 (`scripts/simular-agentes.mjs`): a raiz que imita o HOME da VPS que a plataforma
 * web lê, o repositório git do projeto `laboratorio`, a ficha de acessos, o registro de projetos da web e o servidor HTTP
 * local que faz o papel do "ambiente de teste" que a QA chama.
 *
 * Nada aqui fala com a rede, com a VPS ou com um modelo. O servidor lê o repositório do laboratório a cada requisição:
 * o que ele responde depende dos arquivos que o dev falso escreveu (a rota só existe depois da fase 2 e da camada de
 * dados, a página só agrupa as vencidas depois da correção da QA). É assim que a QA reprova na rodada 1 e aprova na 2
 * por causa do que viu, e não porque o roteiro mandou.
 */
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import http from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const AQUI = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(AQUI, '..', '..')
export const APELIDO = 'laboratorio'
export const CHAVE = `arq-${APELIDO}`
/** O dia fixo do laboratório: as tarefas vencidas não mudam conforme o relógio de quem roda a simulação. */
export const HOJE = '2026-10-27'
const MARCA = '.simulacao-g29'

export const TAREFAS = [
  { id: 1, titulo: 'Pagar o aluguel', vence: '2026-10-20' },
  { id: 2, titulo: 'Enviar a proposta', vence: '2026-11-05' },
  { id: 3, titulo: 'Renovar o certificado', vence: '2026-10-15' },
  { id: 4, titulo: 'Marcar o dentista', vence: '2026-12-01' }
]

function git(pasta, ...args) {
  return execFileSync('git', args, {
    cwd: pasta,
    encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim()
}

const escrever = (arquivo, texto) => {
  mkdirSync(dirname(arquivo), { recursive: true })
  writeFileSync(arquivo, texto, 'utf8')
}

/**
 * Cria (ou refaz) a raiz. `limpar` apaga tudo, inclusive o backlog; sem ele a rodada mantém o `backlog/` (as simulações
 * anteriores continuam na Visão geral) e refaz o resto — o projeto, as sessões e as atividades vivas. Só apaga pasta que
 * tenha a marca da simulação: um `--raiz` apontado para um lugar de verdade não é tocado.
 */
export function prepararRaiz({ raiz, limpar, portaApi }) {
  raiz = resolve(raiz)
  if (existsSync(raiz) && readdirSync(raiz).length && !existsSync(join(raiz, MARCA))) {
    throw new Error(
      `${raiz} existe, não está vazia e não é uma raiz de simulação (falta ${MARCA}) — não vou apagar nada aqui. Escolha outra --raiz.`
    )
  }
  if (limpar) rmSync(raiz, { recursive: true, force: true })
  mkdirSync(raiz, { recursive: true })
  writeFileSync(
    join(raiz, MARCA),
    'Raiz da simulação do G.29 (scripts/simular-agentes.mjs). Pode apagar.\n',
    'utf8'
  )

  const base = join(raiz, 'mikoshi-ponte')
  const sessoes = join(base, 'sessoes')
  const pasta = join(raiz, 'projetos', APELIDO)
  for (const sub of ['atividades']) rmSync(join(raiz, sub), { recursive: true, force: true })
  rmSync(pasta, { recursive: true, force: true })
  rmSync(join(base, 'worktrees'), { recursive: true, force: true })
  for (const f of ['.dev-falso.json', 'execucoes.jsonl', 'veredito.txt', 'indice.db'])
    rmSync(join(base, f), { force: true })
  mkdirSync(sessoes, { recursive: true })
  mkdirSync(join(raiz, 'backlog'), { recursive: true })
  mkdirSync(join(raiz, 'atividades'), { recursive: true })
  for (const f of readdirSync(sessoes))
    if (f.startsWith(`${CHAVE}.`)) rmSync(join(sessoes, f), { force: true })

  // mikoshi-ponte/: a semente da metodologia (de onde `carregarContratos` lê, sem o arquivo vivo), o dev e o revisor falsos.
  // Os bundles (.bundle.mjs) ficam em ponte/ do repositório, de onde a simulação importa a ponte: apontados, não copiados
  // (a ponte importa o SDK, e uma cópia fora do repositório não o acharia).
  for (const f of [
    'metodologia.md',
    'claude-especialista.md',
    'mudancas-da-plataforma.md',
    'provas-e-conteineres.mjs'
  ]) {
    if (existsSync(join(REPO, 'ponte', f))) copyFileSync(join(REPO, 'ponte', f), join(base, f))
  }
  copyFileSync(join(AQUI, 'simulacao-dev-falso.mjs'), join(base, 'ponte-trabalho.mjs'))
  escrever(
    join(base, 'LEIA-ME.txt'),
    'Simulação do G.29: ponte-trabalho.mjs aqui é o dev/revisor FALSO (scripts/lib/simulacao-dev-falso.mjs). Os bundles da ponte estão em <repo>/ponte/.\n'
  )

  // O projeto: um repositório git de verdade.
  escrever(
    join(pasta, 'README.md'),
    '# laboratorio\n\nCLI de tarefas em Node puro — o projeto de teste da Mikoshi. Simulação do G.29.\n'
  )
  escrever(
    join(pasta, 'CLAUDE.md'),
    '# laboratorio\n\n- Teste: `node testar.mjs` (fumaça) e `node testes/fase-N.mjs` (um por fase).\n- Node puro, sem dependências; `src/` é o código, `testes/` os testes.\n'
  )
  escrever(
    join(pasta, 'package.json'),
    `${JSON.stringify({ name: 'laboratorio', private: true, type: 'module', scripts: { test: 'node testar.mjs' } }, null, 2)}\n`
  )
  escrever(
    join(pasta, 'src', 'cli.js'),
    "import { readFileSync } from 'node:fs'\nconst tarefas = JSON.parse(readFileSync(new URL('./tarefas.json', import.meta.url), 'utf8'))\nfor (const t of tarefas) console.log(`${t.id}. ${t.titulo} (vence ${t.vence})`)\n"
  )
  escrever(join(pasta, 'src', 'tarefas.json'), `${JSON.stringify(TAREFAS, null, 2)}\n`)
  escrever(
    join(pasta, 'testar.mjs'),
    "import { existsSync } from 'node:fs'\nif (!existsSync(new URL('./src/cli.js', import.meta.url))) {\n  console.error('faltou src/cli.js')\n  process.exit(1)\n}\nconsole.log('ok: laboratório de pé')\n"
  )
  escrever(
    join(pasta, 'docs', '.IA', 'README.md'),
    '# docs/.IA — laboratorio\n\nBase de conhecimento do projeto de teste. Simulação do G.29: nada aqui é real.\n'
  )
  escrever(
    join(pasta, 'docs', '.IA', 'environment', 'ambientes.json'),
    `${JSON.stringify({ teste: { host: 'alias-ssh', pasta: '/srv/laboratorio', branchBase: 'main', urlBase: `http://127.0.0.1:${portaApi}/`, comandoDeFumaca: 'node testar.mjs', comandosDeTeste: [1, 2, 3, 4, 5, 6].map((n) => `node testes/fase-${n}.mjs`) } }, null, 2)}\n`
  )
  escrever(
    join(pasta, 'docs', '.IA', 'environment', 'navegador.json'),
    `${JSON.stringify({ hosts: [`127.0.0.1:${portaApi}`], logins: {} }, null, 2)}\n`
  )
  git(pasta, 'init', '-q', '-b', 'main')
  git(pasta, 'config', 'user.email', 'simulacao@mikoshi.local')
  git(pasta, 'config', 'user.name', 'Simulação G.29')
  git(pasta, 'config', 'core.autocrlf', 'false')
  // As partes locais da .IA (ambientes, estado, rascunho) ficam fora do git, como no projeto de verdade.
  appendFileLinhas(join(pasta, '.git', 'info', 'exclude'), [
    'docs/.IA/environment/',
    'docs/.IA/state/',
    'docs/.IA/rascunho/'
  ])
  git(pasta, 'add', '-A')
  git(pasta, 'commit', '-q', '-m', 'laboratório: estado inicial da simulação')
  // Um remoto local (bare): `concluir_atividade` publica a branch da atividade com `git push -u origin`, e sem remoto isso só faria ruído.
  const remoto = join(raiz, 'remoto', `${APELIDO}.git`)
  rmSync(join(raiz, 'remoto'), { recursive: true, force: true })
  mkdirSync(remoto, { recursive: true })
  git(remoto, 'init', '-q', '--bare', '-b', 'main')
  git(pasta, 'remote', 'add', 'origin', remoto)
  git(pasta, 'push', '-q', '-u', 'origin', 'main')

  // A ficha de acessos (a fixture da web, no formato do G.22) e a conta que ela cita.
  escrever(
    join(raiz, 'acessos', APELIDO, 'ACESSOS.md'),
    '# laboratorio — acessos (simulação)\n\nFicha mínima da simulação do G.29. Nada aqui existe de verdade.\n\n```json\n' +
      `${JSON.stringify({ tipo: 'pessoal', conta: 'pessoal', integracoes: { github: { nivel: 'nenhum' }, vercel: { nivel: 'nenhum' }, railway: { nivel: 'nenhum' } }, deploy: 'jean', criar: false }, null, 2)}\n` +
      '```\n\n## Banco de dados\n\nNenhum.\n'
  )
  if (!existsSync(join(raiz, 'acessos', '_contas', 'pessoal.env')))
    escrever(join(raiz, 'acessos', '_contas', 'pessoal.env'), '# conta de simulação, sem segredo\n')
  escrever(
    join(raiz, 'mikoshi-web', 'projetos.json'),
    `${JSON.stringify([{ apelido: APELIDO, pasta, notas: 'Laboratório da simulação do G.29: CLI de tarefas em Node puro, com um servidor local que faz de ambiente de teste.' }], null, 2)}\n`
  )

  return { raiz, base, sessoes, pasta }
}

function appendFileLinhas(arquivo, linhas) {
  const atual = existsSync(arquivo) ? readFileSync(arquivo, 'utf8') : ''
  writeFileSync(
    arquivo,
    `${atual}${atual && !atual.endsWith('\n') ? '\n' : ''}${linhas.join('\n')}\n`,
    'utf8'
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// O servidor que faz de ambiente de teste
// ---------------------------------------------------------------------------------------------------------------------

/** Lê o repositório do laboratório (os arquivos que o dev falso escreveu) e responde como o produto responderia. */
export function iniciarServidorDoLab({ pasta, porta = 4780 }) {
  const tem = (rel) => existsSync(join(pasta, rel))
  const json = (res, status, corpo) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify(corpo))
  }
  const posicao = () => {
    try {
      return JSON.parse(readFileSync(join(pasta, 'src', 'ordenacao.json'), 'utf8')).vencidas
    } catch {
      return null
    }
  }
  const servidor = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const vencidas = TAREFAS.filter((t) => t.vence < HOJE).sort((a, b) =>
      a.vence.localeCompare(b.vence)
    )
    if (url.pathname === '/saude')
      return json(res, 200, { ok: true, laboratorio: 'simulacao-g29', hoje: HOJE })
    if (url.pathname === '/api/tarefas') {
      // O filtro só existe com a função, a rota e a camada de dados no repositório; sem elas a rota ignora o parâmetro.
      const filtra =
        url.searchParams.get('vencidas') === '1' &&
        tem('src/vencidas.js') &&
        tem('src/rota-vencidas.js') &&
        tem('src/dados.js')
      return json(res, 200, { hoje: HOJE, filtradas: filtra, tarefas: filtra ? vencidas : TAREFAS })
    }
    if (url.pathname === '/') {
      if (!tem('src/tela.js'))
        return json(res, 404, { erro: 'a tela ainda não existe (src/tela.js)' })
      const topo = posicao()
      const ordem =
        topo === 'topo' ? 'vencidas-no-topo' : topo === 'fim' ? 'vencidas-no-fim' : 'cadastro'
      const emDia = TAREFAS.filter((t) => !vencidas.includes(t))
      const lista =
        ordem === 'vencidas-no-topo'
          ? [...vencidas, ...emDia]
          : ordem === 'vencidas-no-fim'
            ? [...emDia, ...vencidas]
            : TAREFAS
      const itens = lista
        .map(
          (t) =>
            `<li class="${vencidas.includes(t) ? 'vencida' : 'em-dia'}" data-id="${t.id}">${t.titulo} — vence ${t.vence}${vencidas.includes(t) ? ' [VENCIDA]' : ''}</li>`
        )
        .join('\n  ')
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      return res.end(
        `<!doctype html>\n<title>Tarefas — laboratório</title>\n<main data-ordem="${ordem}">\n<h1>Tarefas</h1>\n<ul>\n  ${itens}\n</ul>\n</main>\n`
      )
    }
    return json(res, 404, { erro: 'rota inexistente' })
  })
  return new Promise((resolvePromise, rejeitar) => {
    const tentar = (p) => {
      servidor.once('error', (err) => {
        if (err.code === 'EADDRINUSE' && p !== 0) return tentar(0)
        rejeitar(err)
      })
      servidor.listen(p, '127.0.0.1', () =>
        resolvePromise({ servidor, porta: servidor.address().port })
      )
    }
    tentar(porta)
  })
}

/** Reescreve o host do ambiente de teste e do navegador.json quando a porta pedida estava ocupada e o servidor subiu em outra. */
export function ajustarPorta({ pasta, porta }) {
  const env = join(pasta, 'docs', '.IA', 'environment')
  const ambientes = JSON.parse(readFileSync(join(env, 'ambientes.json'), 'utf8'))
  ambientes.teste.urlBase = `http://127.0.0.1:${porta}/`
  writeFileSync(join(env, 'ambientes.json'), `${JSON.stringify(ambientes, null, 2)}\n`, 'utf8')
  writeFileSync(
    join(env, 'navegador.json'),
    `${JSON.stringify({ hosts: [`127.0.0.1:${porta}`], logins: {} }, null, 2)}\n`,
    'utf8'
  )
}

export { git as gitDoLab }
