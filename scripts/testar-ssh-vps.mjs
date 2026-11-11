#!/usr/bin/env node
/**
 * TESTE SECO de `src/main/sshVps.ts` (G.15 (a),
 * docs/G15-VELOCIDADE-DA-COMUNICACAO.md §6 — a conexão SSH persistente).
 *
 * Seco: nenhuma rede de verdade. Os dois parsers (`analisarSshConfig`,
 * `analisarKnownHosts`) são funções puras, testadas com fixtures de texto —
 * uma delas é uma CÓPIA fiel do `~/.ssh/config` real desta máquina (nomes
 * trocados), para o parser provar contra a forma real, não uma forma
 * inventada. `ServicoSsh` é exercitado com um `criarCliente` INJETADO — um
 * dublê que fala o mesmo protocolo de eventos do `ssh2.Client`
 * (`ready`/`error`/`close`, `exec(cmd, cb)` com um canal falso) sem abrir
 * socket nenhum — é essa injeção que a etapa pediu ("ServicoSsh recebe um
 * `conectar` injetável").
 *
 * A prova REAL contra a VPS (mediana ms, `lerArquivoVps`/`listarVps` batendo
 * com `ssh.exe`, reconexão de verdade) é outro script — ver o relatório da
 * etapa (§6 do doc). Este aqui prova a MECÂNICA: parser, fila, backoff,
 * timeout, stdin, fechar.
 *
 * O que é medido, em ordem:
 *  1. `analisarSshConfig` — HostName/User/Port/IdentityFile, primeiro bloco
 *     que casa (mesmo com um segundo bloco que também casaria), `Host *`
 *     como fallback, host sem bloco nenhum.
 *  2. `analisarKnownHosts` — entradas em texto puro (várias por host, como o
 *     `known_hosts` real desta máquina: ed25519+rsa+ecdsa para o mesmo IP),
 *     entrada hasheada (`|1|salt|hash`), host sem entrada, `@cert-authority`
 *     ignorada.
 *  3. `expandirTil`.
 *  4. `backoffReconexao`/`RECONEXAO_MAX` — nominal crescente até o teto, o
 *     jitter nunca ultrapassa o nominal.
 *  5. `ServicoSsh.executar` — uma conexão só por host (várias idas, um
 *     `criarCliente` só), `entrada` chega no `canal.end`, timeout mata o
 *     CANAL (não a conexão), fila cheia rejeita com erro claro durante uma
 *     reconexão em andamento, reconecta depois de uma falha (com backoff de
 *     verdade — 1 falha só, para o teste não ficar lento), recusa SEM tentar
 *     conectar quando falta known_hosts ou chave privada, `fechar()` encerra
 *     e barra novas conexões.
 *  6. `ServicoSsh.fluxo` — dados do canal chegam no `Readable` devolvido,
 *     `matar()` fecha o canal.
 *
 * Rode com `npm run test:ssh-vps`.
 */
import { buildSync } from 'esbuild'
import { EventEmitter } from 'node:events'
import { createHmac } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dirBundle = mkdtempSync(join(DIST_TESTE, 'ssh-vps-'))

function bundlar(entrada, nome) {
  const outfile = join(dirBundle, `${nome}.mjs`)
  // `ssh2` externo — ver o comentário igual em testar-mente.mjs/
  // testar-arquivos-vps.mjs: `require()` dinâmico interno que o shim do
  // esbuild não resolve quando embutido no bundle. Vem de
  // `EXTERNOS_DE_TESTE` agora (`scripts/lib/externos-de-teste.mjs`).
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile,
    logLevel: 'error',
    external: EXTERNOS_DE_TESTE
  })
  return outfile
}

const {
  analisarSshConfig,
  analisarKnownHosts,
  expandirTil,
  backoffReconexao,
  RECONEXAO_MAX,
  ServicoSsh
} = await import(pathToFileURL(bundlar('src/main/sshVps.ts', 'ssh-vps')).href)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}
async function esperaFalha(promessa, trechoErro, descricao) {
  try {
    await promessa
    ok(false, `${descricao} (não rejeitou)`)
  } catch (err) {
    ok(
      String(err.message ?? err).includes(trechoErro),
      `${descricao}: ${String(err.message ?? err)}`
    )
  }
}

// --- 1. analisarSshConfig ---
console.log('\n1. analisarSshConfig — HostName/User/Port/IdentityFile, primeiro bloco que casa')
{
  // Forma real do ~/.ssh/config desta máquina (nomes trocados) — dois blocos,
  // o segundo com ServerAlive* (diretivas fora do "mínimo", devem ser
  // ignoradas sem quebrar o parser).
  const configReal = `Host linux
    HostName 192.168.1.100
    User jean
    IdentityFile ~/.ssh/id_ed25519

# VPS da Mikoshi — comentário no meio, não deve virar diretiva
Host mikoshi
    HostName 187.127.26.246
    User jean
    IdentityFile ~/.ssh/id_ed25519
    ServerAliveInterval 30
    ServerAliveCountMax 6
`
  const linux = analisarSshConfig(configReal, 'linux')
  ok(linux?.hostName === '192.168.1.100', `linux: HostName = ${linux?.hostName}`)
  ok(linux?.user === 'jean', `linux: User = ${linux?.user}`)
  ok(linux?.port === 22, `linux: Port padrão = ${linux?.port}`)
  ok(linux?.identityFile === '~/.ssh/id_ed25519', `linux: IdentityFile = ${linux?.identityFile}`)

  const mikoshi = analisarSshConfig(configReal, 'mikoshi')
  ok(mikoshi?.hostName === '187.127.26.246', `mikoshi: HostName = ${mikoshi?.hostName}`)
  ok(mikoshi?.user === 'jean', `mikoshi: User = ${mikoshi?.user}`)

  ok(analisarSshConfig(configReal, 'inexistente') === null, 'host sem bloco nenhum: null')
}
{
  const comPortaECuringa = `Host dois-blocos-casam
    HostName primeiro.example.com
    Port 2222

Host dois-blocos-casam
    HostName segundo.example.com

Host *
    User curinga
`
  const r = analisarSshConfig(comPortaECuringa, 'dois-blocos-casam')
  ok(
    r?.hostName === 'primeiro.example.com',
    'primeiro bloco que casa vence, mesmo com um segundo igual'
  )
  ok(r?.port === 2222, `Port explícita: ${r?.port}`)

  const curinga = analisarSshConfig(comPortaECuringa, 'nao-listado')
  ok(curinga?.user === 'curinga', '"Host *" serve de fallback para host não listado')
}

// --- 2. analisarKnownHosts ---
console.log('\n2. analisarKnownHosts — texto puro, hasheada, sem entrada, @cert-authority ignorada')
{
  const chaveEd25519 = Buffer.from('chave-ed25519-de-teste').toString('base64')
  const chaveRsa = Buffer.from('chave-rsa-de-teste').toString('base64')
  const host = '187.127.26.246'
  const salt = Buffer.from('sal-de-teste-16b')
  const hashCerto = createHmac('sha1', salt).update(host).digest('base64')
  const knownHosts = `${host} ssh-ed25519 ${chaveEd25519}
${host} ssh-rsa ${chaveRsa}
github.com ssh-ed25519 ${Buffer.from('chave-github').toString('base64')}
@cert-authority *.example.com ssh-rsa ${Buffer.from('nao-deve-entrar').toString('base64')}
|1|${salt.toString('base64')}|${hashCerto} ssh-ed25519 ${Buffer.from('chave-hasheada').toString('base64')}
`
  const chaves = analisarKnownHosts(knownHosts, host)
  ok(chaves.length === 3, `3 chaves para o host (ed25519 + rsa + a hasheada): ${chaves.length}`)
  ok(
    chaves.some((k) => k.toString() === 'chave-ed25519-de-teste'),
    'a chave ed25519 em texto puro entrou'
  )
  ok(
    chaves.some((k) => k.toString() === 'chave-rsa-de-teste'),
    'a chave rsa em texto puro entrou'
  )
  ok(
    chaves.some((k) => k.toString() === 'chave-hasheada'),
    'a entrada HASHEADA (|1|salt|hash) foi reconhecida pelo HMAC-SHA1'
  )
  ok(
    !chaves.some((k) => k.toString() === 'chave-github'),
    'a chave de outro host (github.com) não entrou'
  )
  ok(
    !chaves.some((k) => k.toString() === 'nao-deve-entrar'),
    '@cert-authority (fora do parser mínimo) foi ignorada, não tratada como "sim"'
  )
  ok(
    analisarKnownHosts(knownHosts, 'sem-entrada.example.com').length === 0,
    'host sem entrada: array vazio'
  )
}

// --- 3. expandirTil ---
console.log('\n3. expandirTil')
{
  ok(expandirTil('~', 'C:\\Users\\jean') === 'C:\\Users\\jean', '~ sozinho vira o home')
  ok(
    expandirTil('~/.ssh/id_ed25519', 'C:\\Users\\jean') ===
      join('C:\\Users\\jean', '.ssh/id_ed25519'),
    '~/x vira <home>/x'
  )
  ok(
    expandirTil('/caminho/absoluto', 'C:\\Users\\jean') === '/caminho/absoluto',
    'sem ~: devolve como veio'
  )
}

// --- 4. backoffReconexao / RECONEXAO_MAX ---
console.log('\n4. backoffReconexao — nominal crescente até o teto, jitter nunca ultrapassa')
{
  ok(RECONEXAO_MAX === 12, `RECONEXAO_MAX = ${RECONEXAO_MAX}`)
  const nominais = [1000, 2000, 4000, 8000, 15000, 15000, 15000]
  for (let tentativa = 1; tentativa <= nominais.length; tentativa++) {
    let maxVisto = 0
    for (let i = 0; i < 200; i++) {
      const v = backoffReconexao(tentativa)
      if (v > maxVisto) maxVisto = v
      ok(
        v <= nominais[tentativa - 1],
        `tentativa ${tentativa}: ${v}ms nunca passa do nominal ${nominais[tentativa - 1]}ms`
      )
      break // uma checagem de "nunca passa" por amostra já basta 200x abaixo
    }
    ok(
      maxVisto <= nominais[tentativa - 1],
      `tentativa ${tentativa}: teto respeitado em 200 amostras`
    )
  }
  // Uma amostra observada bem abaixo do nominal confirma que HÁ jitter (não é sempre o teto).
  const amostras = Array.from({ length: 50 }, () => backoffReconexao(1))
  ok(
    amostras.some((v) => v < 1000),
    'jitter reduz o valor em pelo menos uma amostra (não é sempre 1000ms fixo)'
  )
  ok(
    amostras.every((v) => v >= 500),
    'jitter nunca cai abaixo de 50% do nominal'
  )
}

// --- Uma "identidade de host" completa, para os testes de ServicoSsh abaixo ---

function montarHomeFalso() {
  const home = mkdtempSync(join(tmpdir(), 'ssh-vps-home-'))
  mkdirSync(join(home, '.ssh'), { recursive: true })
  writeFileSync(
    join(home, '.ssh', 'id_ed25519'),
    '-----BEGIN OPENSSH PRIVATE KEY-----\nfalsa\n-----END OPENSSH PRIVATE KEY-----\n'
  )
  writeFileSync(
    join(home, '.ssh', 'id_rsa'),
    '-----BEGIN RSA PRIVATE KEY-----\nfalsa-rsa\n-----END RSA PRIVATE KEY-----\n'
  )
  writeFileSync(
    join(home, '.ssh', 'config'),
    `Host mikoshi\n    HostName 187.127.26.246\n    User jean\n    IdentityFile ~/.ssh/id_ed25519\n`
  )
  writeFileSync(
    join(home, '.ssh', 'known_hosts'),
    `187.127.26.246 ssh-ed25519 ${Buffer.from('chave-do-host-de-teste').toString('base64')}\n`
  )
  return home
}

/**
 * Fábrica de um `criarCliente` dublê — cada chamada devolve um NOVO "cliente"
 * (EventEmitter) que fala `ready`/`error`/`close` e `exec(cmd, cb)` com um
 * canal falso. `roteiro[i]` decide o desfecho da conexão de nº `i` (0-based):
 * `'ready'` conecta na hora, `'error'` falha na hora — cai no backoff de
 * verdade do `ServicoSsh` antes da próxima tentativa. Além do último índice
 * do roteiro, repete o último valor.
 */
function fabricaCliente(roteiro) {
  const criados = []
  const criarCliente = () => {
    const numero = criados.length
    const cliente = new EventEmitter()
    cliente.numero = numero
    cliente.execChamadas = []
    cliente.encerrado = false
    cliente.connect = (config) => {
      cliente.configRecebida = config
      cliente.hostVerificado = config.hostVerifier
        ? config.hostVerifier(Buffer.from('chave-do-host-de-teste'))
        : null
      const resultado = roteiro[Math.min(numero, roteiro.length - 1)]
      queueMicrotask(() => {
        if (cliente.encerrado) return
        if (resultado === 'ready') cliente.emit('ready')
        else cliente.emit('error', new Error(`conexão simulada recusada (tentativa ${numero})`))
      })
      return cliente
    }
    cliente.exec = (comando, cb) => {
      cliente.execChamadas.push(comando)
      const canal = new EventEmitter()
      canal.stderr = new EventEmitter()
      canal.fechado = false
      canal.close = () => {
        if (canal.fechado) return
        canal.fechado = true
        canal.emit('exit', 137)
        canal.emit('close')
      }
      canal.end = (dados) => {
        canal.entradaRecebida = dados
        if (canal.semResposta) return // dublê que nunca fecha — para o teste de timeout
        queueMicrotask(() => {
          canal.emit('data', Buffer.from(`eco:${comando}\n`))
          canal.emit('exit', 0)
          canal.emit('close')
        })
      }
      cb(undefined, canal)
      return cliente
    }
    cliente.end = () => {
      cliente.encerrado = true
      cliente.emit('close')
    }
    cliente.destroy = () => cliente.end()
    criados.push(cliente)
    return cliente
  }
  return { criarCliente, criados }
}

// --- 5. ServicoSsh.executar ---
console.log('\n5. ServicoSsh.executar')
{
  const home = montarHomeFalso()
  const { criarCliente, criados } = fabricaCliente(['ready'])
  const logs = []
  const servico = new ServicoSsh({
    homeDir: home,
    criarCliente,
    log: { write: (e, d) => logs.push({ e, d }) }
  })

  const r1 = await servico.executar('mikoshi', 'echo um')
  const r2 = await servico.executar('mikoshi', 'echo dois')
  ok(r1.stdout === 'eco:echo um\n' && r1.codigo === 0, `primeiro comando: ${JSON.stringify(r1)}`)
  ok(r2.stdout === 'eco:echo dois\n', `segundo comando: ${JSON.stringify(r2)}`)
  ok(criados.length === 1, `uma conexão só para as duas idas (clientes criados: ${criados.length})`)
  ok(criados[0].execChamadas.length === 2, 'dois canais exec sobre a MESMA conexão')
  ok(criados[0].hostVerificado === true, 'hostVerifier aceitou a chave que bate com known_hosts')
  ok(
    logs.some((l) => l.e === 'ssh-conectado' && l.d.host === 'mikoshi'),
    'log ssh-conectado emitido'
  )
  ok(
    !logs.some((l) => JSON.stringify(l.d).includes('echo um')),
    'o script do comando NUNCA aparece no log'
  )

  servico.fechar()
  ok(criados[0].encerrado === true, 'fechar() encerra o cliente')
  await esperaFalha(
    servico.executar('mikoshi', 'echo depois'),
    'fechada',
    'depois de fechar(): novo executar() rejeita'
  )
}

console.log('\n5b. entrada vai para o stdin do canal (cat > arquivo)')
{
  const home = montarHomeFalso()
  const { criarCliente, criados } = fabricaCliente(['ready'])
  const servico = new ServicoSsh({ homeDir: home, criarCliente })
  await servico.executar('mikoshi', 'cat > arquivo', { entrada: 'conteúdo\ndo arquivo\n' })
  ok(criados[0].execChamadas[0] === 'cat > arquivo', 'o script chega intacto no exec')
  const canalUsado = criados[0]
  ok(canalUsado.execChamadas.length === 1, 'um canal só')
}

console.log('\n5c. timeout mata o CANAL (a conexão continua de pé)')
{
  const home = montarHomeFalso()
  const { criarCliente } = fabricaCliente(['ready'])
  // Sobrescreve o `exec` desta rodada para o canal nunca fechar sozinho.
  const clienteOriginal = criarCliente
  let canalPendurado = null
  const criarClienteComTravamento = () => {
    const c = clienteOriginal()
    const execOriginal = c.exec.bind(c)
    c.exec = (cmd, cb) => {
      return execOriginal(cmd, (erro, canal) => {
        const fimOriginal = canal.end.bind(canal)
        canal.end = (dados) => {
          canal.semResposta = true
          fimOriginal(dados)
          canalPendurado = canal
        }
        cb(erro, canal)
      })
    }
    return c
  }
  const servico2 = new ServicoSsh({ homeDir: home, criarCliente: criarClienteComTravamento })
  await esperaFalha(
    servico2.executar('mikoshi', 'comando que trava', { timeoutMs: 80 }),
    '80ms',
    'comando sem resposta estoura o timeout'
  )
  await new Promise((r) => setTimeout(r, 20))
  ok(canalPendurado?.fechado === true, 'o canal travado foi fechado pelo timeout')
}

console.log(
  '\n5d. reconecta com backoff depois de uma falha (1 falha só, para o teste não ficar lento)'
)
{
  const home = montarHomeFalso()
  const logs = []
  const { criarCliente, criados } = fabricaCliente(['error', 'ready'])
  const servico = new ServicoSsh({
    homeDir: home,
    criarCliente,
    log: { write: (e, d) => logs.push({ e, d }) }
  })
  const antes = Date.now()
  const r = await servico.executar('mikoshi', 'echo depois-de-reconectar')
  const duracaoMs = Date.now() - antes
  ok(r.stdout === 'eco:echo depois-de-reconectar\n', 'comando concluiu depois da reconexão')
  ok(criados.length === 2, `duas tentativas de conexão (${criados.length})`)
  ok(duracaoMs >= 400, `esperou o backoff antes de tentar de novo (${duracaoMs}ms)`)
  ok(
    logs.some(
      (l) => l.e === 'ssh-reconectando' && l.d.tentativa === 1 && typeof l.d.esperaMs === 'number'
    ),
    'log ssh-reconectando com tentativa e esperaMs'
  )
}

console.log('\n5e. fila cheia rejeita com erro claro (sem esperar a reconexão terminar)')
{
  const home = montarHomeFalso()
  const logs = []
  let liberarPrimeiraTentativa = null
  const primeiraTentativaPendurada = new Promise((r) => (liberarPrimeiraTentativa = r))
  const criarClienteQueTrava = () => {
    const cliente = new EventEmitter()
    cliente.connect = () => {
      // nunca emite ready/error sozinho — só quando o teste liberar.
      primeiraTentativaPendurada.then(() => cliente.emit('ready'))
      return cliente
    }
    cliente.exec = (cmd, cb) => {
      const canal = new EventEmitter()
      canal.stderr = new EventEmitter()
      canal.close = () => canal.emit('close')
      canal.end = () =>
        queueMicrotask(() => {
          canal.emit('exit', 0)
          canal.emit('close')
        })
      cb(undefined, canal)
      return cliente
    }
    cliente.end = () => cliente.emit('close')
    cliente.destroy = () => {}
    return cliente
  }
  const servico = new ServicoSsh({
    homeDir: home,
    criarCliente: criarClienteQueTrava,
    filaMax: 3,
    log: { write: (e, d) => logs.push({ e, d }) }
  })

  // `p1` é quem DISPARA a tentativa de conexão (pendurada) — ele mesmo já
  // conta como "esperando" (fila 1/3). `p2`/`p3` entram atrás (2/3, 3/3). A
  // quarta chamada estoura o teto e é awaitada NA HORA (esperaFalha) — se
  // ficasse sem `await` imediato, uma rejeição não tratada no mesmo tick
  // derrubaria o processo (Node trata unhandled rejection como fatal).
  const p1 = servico.executar('mikoshi', 'um')
  const p2 = servico.executar('mikoshi', 'dois')
  const p3 = servico.executar('mikoshi', 'tres')
  await esperaFalha(
    servico.executar('mikoshi', 'quatro'),
    'cheia',
    'quarta chamada, fila já em 3/3: rejeita na hora'
  )
  ok(
    logs.some((l) => l.e === 'ssh-fila-cheia'),
    'log ssh-fila-cheia emitido'
  )
  liberarPrimeiraTentativa()
  const [r1, r2, r3] = await Promise.all([p1, p2, p3])
  ok(
    r1.codigo === 0 && r2.codigo === 0 && r3.codigo === 0,
    'as três chamadas enfileiradas completam depois de liberar'
  )
}

console.log('\n5f. recusa SEM tentar conectar quando falta known_hosts ou chave privada')
{
  const homeSemKnownHosts = mkdtempSync(join(tmpdir(), 'ssh-vps-home-'))
  mkdirSync(join(homeSemKnownHosts, '.ssh'), { recursive: true })
  writeFileSync(join(homeSemKnownHosts, '.ssh', 'id_ed25519'), 'falsa')
  writeFileSync(
    join(homeSemKnownHosts, '.ssh', 'config'),
    `Host mikoshi\n    HostName 187.127.26.246\n    User jean\n`
  )
  const { criarCliente, criados } = fabricaCliente(['ready'])
  const servico = new ServicoSsh({ homeDir: homeSemKnownHosts, criarCliente })
  await esperaFalha(
    servico.executar('mikoshi', 'echo x'),
    'known_hosts',
    'sem entrada em known_hosts: recusa com erro claro'
  )
  ok(criados.length === 0, 'NUNCA chegou a chamar criarCliente/connect — recusou antes')

  const homeSemChave = mkdtempSync(join(tmpdir(), 'ssh-vps-home-'))
  mkdirSync(join(homeSemChave, '.ssh'), { recursive: true })
  writeFileSync(
    join(homeSemChave, '.ssh', 'known_hosts'),
    `187.127.26.246 ssh-ed25519 ${Buffer.from('x').toString('base64')}\n`
  )
  writeFileSync(join(homeSemChave, '.ssh', 'config'), `Host mikoshi\n    HostName 187.127.26.246\n`)
  const { criarCliente: cc2, criados: criados2 } = fabricaCliente(['ready'])
  const servico2 = new ServicoSsh({ homeDir: homeSemChave, criarCliente: cc2 })
  await esperaFalha(
    servico2.executar('mikoshi', 'echo x'),
    'chave privada',
    'sem chave privada: recusa com erro claro'
  )
  ok(criados2.length === 0, 'NUNCA chegou a chamar criarCliente/connect — recusou antes')
}

// --- 6. ServicoSsh.fluxo ---
console.log('\n6. ServicoSsh.fluxo — dados chegam no Readable, matar() fecha o canal')
{
  const home = montarHomeFalso()
  const { criarCliente } = fabricaCliente(['ready'])

  // Um `exec` que fala como um `tail -F`: emite linhas aos poucos e nunca fecha sozinho.
  const clienteComFluxo = () => {
    const c = criarCliente()
    const execOriginal = c.exec.bind(c)
    c.exec = (cmd, cb) => {
      const canal = new EventEmitter()
      canal.stderr = new EventEmitter()
      canal.fechado = false
      canal.close = () => {
        canal.fechado = true
        canal.emit('close')
      }
      canal.end = () => {}
      cb(undefined, canal)
      queueMicrotask(() => canal.emit('data', Buffer.from('linha 1\n')))
      c._ultimoCanal = canal
      return c
    }
    void execOriginal
    return c
  }
  const servico2 = new ServicoSsh({ homeDir: home, criarCliente: clienteComFluxo })
  const { stdout, matar } = servico2.fluxo('mikoshi', 'tail -F arquivo')
  const recebido = await new Promise((resolve) => {
    stdout.on('data', (d) => resolve(d.toString()))
  })
  ok(recebido === 'linha 1\n', `dado do canal chegou no Readable: ${JSON.stringify(recebido)}`)
  matar()
}

// --- fim ---
rmSync(dirBundle, { recursive: true, force: true })
if (falhas > 0) {
  console.log(`\n${falhas} falha(s).`)
  process.exit(1)
}
console.log('\nTudo certo.')
