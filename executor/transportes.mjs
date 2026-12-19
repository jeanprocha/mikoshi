// Os TRANSPORTES finos: o único lugar que sabe falar com a VPS (ssh) e com o Incus. Ambos devolvem um `ChildProcess` com stdio em
// pipe a partir de uma linha de comando de shell, e nada mais: os testes trocam estes dois objetos por execução local
// (scripts/testar-executor.mjs). Tudo o que passa por aqui é nome, tamanho e decisão; o conteúdo vai só pelos pipes.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const AQUI = dirname(fileURLToPath(import.meta.url))

export const aspas = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`

/** Roda um processo já criado até o fim e junta saída e erro. `entrada` (Buffer) vai para o stdin; sem ela o stdin fecha logo. */
export function executar(criar, { entrada = null, timeoutMs = 120_000 } = {}) {
  return new Promise((resolve) => {
    let filho
    try {
      filho = criar()
    } catch (err) {
      resolve({ codigo: -1, saida: Buffer.alloc(0), erro: String(err?.message ?? err) })
      return
    }
    const saida = []
    const erro = []
    const relogio = setTimeout(() => filho.kill('SIGKILL'), timeoutMs)
    filho.stdout.on('data', (d) => saida.push(d))
    filho.stderr.on('data', (d) => erro.push(d))
    filho.stdin.on('error', () => {
      // o outro lado fechou antes de ler tudo: o código de saída diz o que houve
    })
    filho.on('error', (err) => {
      clearTimeout(relogio)
      resolve({ codigo: -1, saida: Buffer.alloc(0), erro: String(err?.message ?? err) })
    })
    filho.on('close', (codigo) => {
      clearTimeout(relogio)
      resolve({
        codigo: codigo ?? -1,
        saida: Buffer.concat(saida),
        erro: Buffer.concat(erro).toString('utf8').slice(0, 2000)
      })
    })
    if (entrada) filho.stdin.end(entrada)
    else filho.stdin.end()
  })
}

/** Liga a saída de um processo à entrada de outro (a cópia de uma árvore entre os dois lados) e espera os dois. */
export async function canalizar(
  criarOrigem,
  criarDestino,
  { timeoutMs = 600_000, entradaOrigem = null } = {}
) {
  const origem = criarOrigem()
  const destino = criarDestino()
  origem.stdout.pipe(destino.stdin)
  origem.stdin.on('error', () => {})
  if (entradaOrigem) origem.stdin.end(entradaOrigem)
  else origem.stdin.end()
  destino.stdin.on('error', () => {})
  const fim = (p) =>
    new Promise((resolve) => {
      const erro = []
      p.stderr.on('data', (d) => erro.push(d))
      p.stdout.resume()
      p.on('error', (e) => resolve({ codigo: -1, erro: String(e?.message ?? e) }))
      p.on('close', (codigo) =>
        resolve({ codigo: codigo ?? -1, erro: Buffer.concat(erro).toString('utf8').slice(0, 2000) })
      )
    })
  const relogio = setTimeout(() => {
    origem.kill('SIGKILL')
    destino.kill('SIGKILL')
  }, timeoutMs)
  const [o, d] = await Promise.all([fim(origem), fim(destino)])
  clearTimeout(relogio)
  return { origem: o, destino: d, ok: o.codigo === 0 && d.codigo === 0 }
}

const codigoDoAuxiliar = (nome) => readFileSync(join(AQUI, nome), 'utf8')

/**
 * A linha de shell que roda um auxiliar (que viaja inteiro, em base64) com uma operação e seus argumentos. O stdin da chamada
 * fica livre para a carga (um tar, um trecho do .jsonl): por isso o código vai em `-e`, e não no stdin.
 * O código viaja COMPRIMIDO (gzip, depois base64) e o shell remoto o descomprime na própria substituição: um argumento do Linux tem
 * teto de 131 072 bytes e o auxiliar da VPS, em base64 puro, já passava de 90 mil; comprimido, ocupa uns 25 mil e cada op nova do
 * auxiliar cabe sem encostar no teto. Sem arquivo temporário e sem cache a invalidar: a chamada continua sem estado no outro lado.
 * `gzipSync` com o nível 9 e sem nome/data no cabeçalho dá sempre os mesmos bytes para o mesmo código.
 */
export function comandoDoAuxiliar(nomeDoArquivo, operacao, args = {}) {
  const codigo = gzipSync(Buffer.from(codigoDoAuxiliar(nomeDoArquivo), 'utf8'), {
    level: 9
  }).toString('base64')
  const a = Buffer.from(JSON.stringify(args), 'utf8').toString('base64')
  return `node --input-type=module -e "$(printf %s ${aspas(codigo)} | base64 -d | gunzip)" -- ${operacao} ${a}`
}

/**
 * ssh para a VPS: `-F none` (nada do ~/.ssh/config), chave dedicada com `IdentitiesOnly`, ControlMaster em /run/user/<uid>/ (a
 * conexão fica aberta e cada operação custa 50 a 80 ms), sem pty (a chave só aceita comando sem pty) e com keepalive.
 */
export function criarTransporteVps(cfg, { spawnFn = spawn } = {}) {
  const uid = typeof process.getuid === 'function' ? process.getuid() : 0
  const controle = cfg.controlPath ?? `/run/user/${uid}/mikoshi-executor-%C`
  const base = [
    '-F',
    'none',
    '-i',
    cfg.chave,
    '-o',
    'IdentitiesOnly=yes',
    '-o',
    'BatchMode=yes',
    '-o',
    'ControlMaster=auto',
    '-o',
    `ControlPath=${controle}`,
    '-o',
    'ControlPersist=10m',
    '-o',
    'ServerAliveInterval=10',
    '-o',
    'ServerAliveCountMax=3',
    '-o',
    'ConnectTimeout=10',
    '-o',
    'StrictHostKeyChecking=yes',
    ...(cfg.knownHosts ? ['-o', `UserKnownHostsFile=${cfg.knownHosts}`] : []),
    '-T',
    '-p',
    String(cfg.porta ?? 22)
  ]
  return {
    /** Roda uma linha de shell na VPS. */
    spawnar(cmd) {
      return spawnFn('ssh', [...base, `${cfg.usuario}@${cfg.host}`, '--', cmd], {
        stdio: ['pipe', 'pipe', 'pipe']
      })
    }
  }
}

/**
 * Incus no host do notebook. `prefixo` é um comando que antecede o `incus` (ex.: ["sudo", "-n"]); `usarSg` roda por
 * `sg incus-admin -c` (para quem acabou de entrar no grupo e ainda não tem o shell novo). O serviço normal já roda com o grupo.
 */
export function criarTransporteInstancia(cfg = {}, { spawnFn = spawn } = {}) {
  const prefixo = cfg.prefixo ?? []
  const usuario = cfg.usuario ?? 'jean'
  const argvDo = (args) => {
    if (cfg.usarSg)
      return ['sg', ['incus-admin', '-c', ['incus', ...args].map(aspas).join(' ')]].flat()
    return [...prefixo, 'incus', ...args]
  }
  const criar = (args) => {
    const [cmd, ...resto] = argvDo(args)
    return spawnFn(cmd, resto, { stdio: ['pipe', 'pipe', 'pipe'] })
  }
  return {
    /** Roda uma linha de shell DENTRO da instância, como o usuário da ponte, com o ambiente de login (HOME, PATH e grupos certos). */
    spawnarNa(nome, cmd) {
      return criar(['exec', nome, '--', 'su', '-', usuario, '-c', cmd])
    },
    /** Um comando do `incus` no host (copy, config, start, stop, delete, list). */
    incus(args, { entrada = null, timeoutMs = 300_000 } = {}) {
      return executar(() => criar(args), { entrada, timeoutMs })
    }
  }
}
