#!/usr/bin/env node
/**
 * TESTE SECO da autenticação da mesa na VPS (docs/G9-CABINE.md §4 9.5
 * "Servir e proteger", Fase 7b — `src/main/autenticacao.ts`).
 *
 * Sem modelo, sem rede de verdade (só loopback para os testes de WS), sem
 * hardware nenhum: as quatro funções de `@simplewebauthn/server`
 * (`generate*Options`/`verify*Response`) fazem verificação criptográfica
 * real de um par de chaves que só um autenticador físico (ou o navegador
 * simulando um) sabe produzir — não dá para fabricar uma resposta válida à
 * mão sem reimplementar WebAuthn inteiro. A lib não publica utilitários de
 * teste (checado em 2026-09-09: não existe `@simplewebauthn/testing` nem
 * equivalente na v14 instalada aqui — `Object.keys(require(...))` só devolve
 * as quatro funções de produção mais serviços de metadata). Por isso este
 * teste MOCKA as quatro funções via `ConfigAutenticacao.webauthn` (o mesmo
 * padrão de injeção que `ponte-arquiteta.mjs` já usa para trocar `query()`
 * do SDK por um dublê) — o que ele prova é a COLA em volta da cerimônia
 * (código de cadastro de uso único, sessão assinada por cookie, o gancho do
 * WS), não a criptografia da biblioteca, que tem a própria suíte upstream.
 *
 * `src/main/mesa.ts` entra bundlado também (como em
 * `scripts/testar-transporte.mjs`) para provar que o gancho `autenticar`
 * plugado nela aceita o cookie e não desliga o token.
 *
 * Rode com `npm run test:autenticacao`.
 */
import { EventEmitter } from 'node:events'
import { buildSync } from 'esbuild'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { WebSocket } from 'ws'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

/** Mesmo padrão de `testar-transporte.mjs`/`testar-persona.mjs`: o bundle
 * precisa morar DENTRO do repositório para o Node achar `node_modules`
 * subindo diretórios a partir dele. */
function bundlar(entrada, externos = []) {
  const dir = mkdtempSync(join(DIST_TESTE, 'autenticacao-'))
  const outfile = join(dir, 'bundle.mjs')
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: [...externos, ...EXTERNOS_DE_TESTE],
    outfile
  })
  return outfile
}

const { Autenticacao } = await import(
  pathToFileURL(bundlar('src/main/autenticacao.ts', ['@simplewebauthn/server'])).href
)
const { ServidorMesa } = await import(pathToFileURL(bundlar('src/main/mesa.ts', ['ws'])).href)

let falhou = 0
async function verificar(nome, fn) {
  try {
    await fn()
    console.log(`OK   - ${nome}`)
  } catch (err) {
    falhou++
    console.log(`ERRO - ${nome}`)
    console.log(`       ${err.stack ?? err.message}`)
  }
}
function assert(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem)
}
function esperar(ms) {
  return new Promise((r) => setTimeout(r, ms))
}
async function esperarAte(fn, { timeoutMs = 4000, passoMs = 20 } = {}) {
  const fim = Date.now() + timeoutMs
  while (Date.now() < fim) {
    const v = fn()
    if (v) return v
    await esperar(passoMs)
  }
  throw new Error('timeout esperando condição')
}

// ---------------------------------------------------------------- fixtures

const RP_ID = 'teste.invalido'
const CREDENCIAL_ID = 'credencial-fake-id'

/**
 * O dublê das quatro funções de `@simplewebauthn/server` (ver comentário do
 * topo). `registroVerified`/`entradaVerified` deixam simular uma cerimônia
 * que o navegador recusou (usuário cancelou, autenticador não bateu) sem
 * precisar de um segundo conjunto de testes.
 */
function webauthnFalso({ registroVerified = true, entradaVerified = true } = {}) {
  return {
    generateRegistrationOptions: async (opts) => ({
      challenge: 'desafio-registro-fake',
      rp: { name: opts.rpName, id: opts.rpID },
      user: { id: 'user-fake', name: opts.userName, displayName: opts.userDisplayName },
      pubKeyCredParams: [{ alg: -7, type: 'public-key' }],
      excludeCredentials: opts.excludeCredentials ?? []
    }),
    verifyRegistrationResponse: async ({ expectedChallenge }) => {
      assert(expectedChallenge === 'desafio-registro-fake', 'challenge de registro não bateu')
      if (!registroVerified) return { verified: false }
      return {
        verified: true,
        registrationInfo: {
          fmt: 'none',
          aaguid: '00000000-0000-0000-0000-000000000000',
          credential: {
            id: CREDENCIAL_ID,
            publicKey: new Uint8Array([1, 2, 3, 4]),
            counter: 0,
            transports: ['internal']
          },
          credentialType: 'public-key',
          attestationObject: new Uint8Array(),
          userVerified: true,
          credentialDeviceType: 'singleDevice',
          credentialBackedUp: false,
          origin: `https://${RP_ID}`
        }
      }
    },
    generateAuthenticationOptions: async (opts) => ({
      challenge: 'desafio-entrada-fake',
      rpId: opts.rpID,
      allowCredentials: opts.allowCredentials
    }),
    verifyAuthenticationResponse: async ({ expectedChallenge }) => {
      assert(expectedChallenge === 'desafio-entrada-fake', 'challenge de entrada não bateu')
      if (!entradaVerified) return { verified: false, authenticationInfo: { newCounter: 0 } }
      return {
        verified: true,
        authenticationInfo: {
          credentialID: CREDENCIAL_ID,
          newCounter: 1,
          userVerified: true,
          credentialDeviceType: 'singleDevice',
          credentialBackedUp: false,
          origin: `https://${RP_ID}`,
          rpID: RP_ID
        }
      }
    }
  }
}

function novaAutenticacao({ comDominio = true, webauthn = webauthnFalso() } = {}) {
  const baseDir = mkdtempSync(join(tmpdir(), 'mikoshi-auth-teste-'))
  if (comDominio) writeFileSync(join(baseDir, 'dominio.txt'), `${RP_ID}\n`)
  const linhas = []
  const log = { write: (evento, dados) => linhas.push({ evento, dados }) }
  const auth = new Autenticacao({ baseDir, log, webauthn })
  return { auth, baseDir, linhas }
}

/** Faz o cadastro completo (código → opções → verificação) e devolve o código já consumido, para os testes de entrada. */
async function registrarPasskeyDeTeste(auth) {
  const { codigo } = auth.gerarCodigoCadastro()
  const opcoes = await auth.opcoesRegistro(codigo)
  assert(
    opcoes.status === 200,
    `setup: opções de registro deveriam vir 200, vieram ${opcoes.status}`
  )
  const verificado = await auth.verificarRegistro({ id: CREDENCIAL_ID })
  assert(
    verificado.status === 200,
    `setup: registro deveria ter sido aceito, veio ${verificado.status}`
  )
}

/** Faz um login completo e devolve o par `id.assinatura` do cookie (sem o resto dos atributos). */
async function entrarDeTeste(auth) {
  const opcoes = await auth.opcoesEntrada()
  assert(
    opcoes.status === 200,
    `setup: opções de entrada deveriam vir 200, vieram ${opcoes.status}`
  )
  const resultado = await auth.verificarEntrada({ id: CREDENCIAL_ID }, '203.0.113.9')
  assert(
    resultado.status === 200,
    `setup: entrada deveria ter sido aceita, veio ${resultado.status}`
  )
  assert(
    typeof resultado.cookie === 'string' && resultado.cookie.includes('mikoshi_sessao='),
    'setup: deveria vir Set-Cookie'
  )
  return resultado.cookie.split(';')[0] // "mikoshi_sessao=id.assinatura"
}

/** Um `ServerResponse` falso o bastante para `Autenticacao.manipular`. */
function resFalso() {
  const registro = { status: null, headers: {}, corpo: null }
  return {
    _registro: registro,
    headersSent: false,
    writeHead(status, headers) {
      registro.status = status
      if (headers) Object.assign(registro.headers, headers)
      return this
    },
    setHeader(nome, valor) {
      registro.headers[nome] = valor
    },
    end(corpo) {
      registro.corpo = corpo
    }
  }
}

/** Um `IncomingMessage` falso o bastante: `EventEmitter` com `method`/`url`/`headers`, emitindo o corpo JSON em `data`/`end` no próximo tick. */
function reqFalso({ method = 'GET', url, headers = {}, corpo } = {}) {
  const req = new EventEmitter()
  req.method = method
  req.url = url
  req.headers = headers
  req.socket = { remoteAddress: '198.51.100.1' }
  req.destroy = () => {}
  if (corpo !== undefined) {
    setImmediate(() => {
      req.emit('data', Buffer.from(JSON.stringify(corpo)))
      req.emit('end')
    })
  } else {
    setImmediate(() => req.emit('end'))
  }
  return req
}

// =================================================== 1. sem domínio: desligada

await verificar(
  'sem domínio: estado() é passkey:false e opcoesRegistro recusa com 403',
  async () => {
    const { auth } = novaAutenticacao({ comDominio: false })
    assert(auth.estado().passkey === false, 'deveria estar desligada sem dominio.txt')
    const r = await auth.opcoesRegistro('qualquer-coisa')
    assert(r.status === 403, `esperava 403 sem domínio, veio ${r.status}`)
  }
)

await verificar('GET /auth/estado via manipular() reflete dominio.txt', async () => {
  const semDominio = novaAutenticacao({ comDominio: false })
  const res1 = resFalso()
  const tratado1 = await semDominio.auth.manipular(reqFalso({ url: '/auth/estado' }), res1)
  assert(tratado1 === true, 'deveria ter tratado a rota /auth/estado')
  assert(
    JSON.parse(res1._registro.corpo).passkey === false,
    'sem domínio deveria devolver passkey:false'
  )

  const comDominio = novaAutenticacao()
  const res2 = resFalso()
  await comDominio.auth.manipular(reqFalso({ url: '/auth/estado' }), res2)
  assert(
    JSON.parse(res2._registro.corpo).passkey === true,
    'com domínio deveria devolver passkey:true'
  )
})

await verificar(
  'manipular(): rota fora de /auth/ devolve false (cai para o estático)',
  async () => {
    const { auth } = novaAutenticacao()
    const tratado = await auth.manipular(reqFalso({ url: '/mesa.html' }), resFalso())
    assert(tratado === false, 'não deveria tratar uma rota que não é /auth/*')
  }
)

await verificar('manipular(): rota /auth/ desconhecida devolve 404, tratada', async () => {
  const { auth } = novaAutenticacao()
  const res = resFalso()
  const tratado = await auth.manipular(
    reqFalso({ method: 'POST', url: '/auth/rota-que-nao-existe', corpo: {} }),
    res
  )
  assert(
    tratado === true && res._registro.status === 404,
    `esperava 404 tratado, veio ${res._registro.status}`
  )
})

// ============================================ 2. código de cadastro (uso único)

await verificar(
  'código de cadastro: sem código 403, código errado 403, código certo 200 com desafio',
  async () => {
    const { auth } = novaAutenticacao()
    const semCodigo = await auth.opcoesRegistro(undefined)
    assert(semCodigo.status === 403, 'sem código deveria ser 403')

    const { codigo } = auth.gerarCodigoCadastro()
    const codigoErrado = await auth.opcoesRegistro('CODIGO-ERRADO')
    assert(codigoErrado.status === 403, 'código errado deveria ser 403')

    const codigoCerto = await auth.opcoesRegistro(codigo)
    assert(codigoCerto.status === 200, `código certo deveria ser 200, veio ${codigoCerto.status}`)
    assert(
      codigoCerto.corpo.challenge === 'desafio-registro-fake',
      'deveria devolver o desafio do dublê'
    )
  }
)

await verificar('código de cadastro expirado é recusado', async () => {
  const { auth, baseDir } = novaAutenticacao()
  writeFileSync(
    join(baseDir, 'cadastro.json'),
    JSON.stringify({
      codigo: 'ABCDE-12345',
      expiraEmISO: new Date(Date.now() - 1000).toISOString()
    })
  )
  const r = await auth.opcoesRegistro('ABCDE-12345')
  assert(r.status === 403, 'código expirado deveria ser recusado')
})

await verificar(
  'registro completo consome o código (uso único) e grava a passkey em disco',
  async () => {
    const { auth, baseDir } = novaAutenticacao()
    const { codigo } = auth.gerarCodigoCadastro()
    await auth.opcoesRegistro(codigo)
    const verificado = await auth.verificarRegistro({ id: CREDENCIAL_ID })
    assert(
      verificado.status === 200 && verificado.corpo.ok === true,
      'registro deveria ter sido aceito'
    )
    assert(
      !existsSync(join(baseDir, 'cadastro.json')),
      'o código deveria ter sido consumido (arquivo apagado)'
    )
    assert(existsSync(join(baseDir, 'passkeys.json')), 'a passkey deveria ter sido gravada')

    const segundaTentativa = await auth.opcoesRegistro(codigo)
    assert(segundaTentativa.status === 403, 'o mesmo código não deveria funcionar uma segunda vez')
  }
)

await verificar(
  'registro recusado pela cerimônia (dublê verified:false) não grava passkey nem consome o código',
  async () => {
    const { auth, baseDir } = novaAutenticacao({
      webauthn: webauthnFalso({ registroVerified: false })
    })
    const { codigo } = auth.gerarCodigoCadastro()
    await auth.opcoesRegistro(codigo)
    const verificado = await auth.verificarRegistro({ id: CREDENCIAL_ID })
    assert(verificado.status === 400, `esperava 400, veio ${verificado.status}`)
    assert(!existsSync(join(baseDir, 'passkeys.json')), 'não deveria ter gravado passkey nenhuma')
  }
)

// ========================================== 3. sessão assinada (válida/expirada/adulterada)

await verificar('entrada sem passkey cadastrada é recusada com 403', async () => {
  const { auth } = novaAutenticacao()
  const r = await auth.opcoesEntrada()
  assert(r.status === 403, 'sem passkey cadastrada, entrada deveria ser 403')
})

await verificar(
  'entrada completa emite cookie de sessão, e autenticar() aceita o cookie recém-emitido',
  async () => {
    const { auth } = novaAutenticacao()
    await registrarPasskeyDeTeste(auth)
    const cookie = await entrarDeTeste(auth)
    assert(
      auth.autenticar({ headers: { cookie } }) === true,
      'o cookie recém-emitido deveria autenticar'
    )
  }
)

await verificar('autenticar() recusa sem cookie e com cookie de outro nome', async () => {
  const { auth } = novaAutenticacao()
  assert(auth.autenticar({ headers: {} }) === false, 'sem cookie nenhum deveria recusar')
  assert(
    auth.autenticar({ headers: { cookie: 'outro=valor' } }) === false,
    'cookie de outro nome deveria recusar'
  )
})

await verificar('sessão com assinatura adulterada é recusada', async () => {
  const { auth } = novaAutenticacao()
  await registrarPasskeyDeTeste(auth)
  const cookie = await entrarDeTeste(auth)
  const [, valor] = cookie.split('=')
  const [id, assinatura] = valor.split('.')
  const assinaturaAdulterada =
    assinatura.slice(0, -2) + (assinatura.slice(-2) === 'ff' ? '00' : 'ff')
  const adulterado = { headers: { cookie: `mikoshi_sessao=${id}.${assinaturaAdulterada}` } }
  assert(auth.autenticar(adulterado) === false, 'assinatura adulterada não deveria autenticar')
})

await verificar('sessão expirada é recusada mesmo com assinatura intacta', async () => {
  const { auth, baseDir } = novaAutenticacao()
  await registrarPasskeyDeTeste(auth)
  const cookie = await entrarDeTeste(auth)
  const id = cookie.split('=')[1].split('.')[0]

  const sessoes = JSON.parse(readFileSync(join(baseDir, 'sessoes.json'), 'utf8'))
  sessoes[id].expiraEmISO = new Date(Date.now() - 1000).toISOString()
  writeFileSync(join(baseDir, 'sessoes.json'), JSON.stringify(sessoes))

  assert(
    auth.autenticar({ headers: { cookie } }) === false,
    'sessão expirada não deveria autenticar'
  )
})

await verificar(
  'apagar sessoes.json revoga TODAS as sessões, mesmo com assinatura intacta',
  async () => {
    const { auth, baseDir } = novaAutenticacao()
    await registrarPasskeyDeTeste(auth)
    const cookie = await entrarDeTeste(auth)
    assert(
      auth.autenticar({ headers: { cookie } }) === true,
      'deveria autenticar antes da revogação'
    )

    unlinkSync(join(baseDir, 'sessoes.json'))
    assert(
      auth.autenticar({ headers: { cookie } }) === false,
      'deveria recusar depois de sessoes.json apagado'
    )
  }
)

await verificar(
  'entrada recusada pela cerimônia (dublê verified:false) não emite cookie',
  async () => {
    // Registra com um dublê que APROVA (senão nem haveria passkey para tentar
    // entrar), depois troca a instância por uma que RECUSA só a entrada — as
    // duas leem o mesmo `baseDir`, então a passkey gravada pela primeira
    // continua valendo para a segunda.
    const { auth, baseDir } = novaAutenticacao()
    await registrarPasskeyDeTeste(auth)

    const authEntradaRecusa = new Autenticacao({
      baseDir,
      log: { write: () => {} },
      webauthn: webauthnFalso({ entradaVerified: false })
    })
    await authEntradaRecusa.opcoesEntrada()
    const resultado = await authEntradaRecusa.verificarEntrada({ id: CREDENCIAL_ID }, '203.0.113.9')
    assert(resultado.status === 401, `esperava 401, veio ${resultado.status}`)
    assert(resultado.cookie === undefined, 'entrada recusada não deveria emitir cookie')
  }
)

// ==================================================== 4. o WebSocket da mesa

async function subirMesa({ autenticar } = {}) {
  const baseDir = mkdtempSync(join(tmpdir(), 'mikoshi-mesa-teste-'))
  const diretorioEstatico = mkdtempSync(join(tmpdir(), 'mikoshi-mesa-estatico-'))
  const servidor = new ServidorMesa({
    baseDir,
    diretorioEstatico,
    despacho: {},
    canaisSoLocais: new Set(),
    log: { write: () => {} },
    porta: 0,
    autenticar
  })
  servidor.iniciar()
  await esperarAte(() => servidor.porta !== 0, { timeoutMs: 2000 })
  const token = readFileSync(servidor.arquivoToken, 'utf8')
  return { servidor, baseDir, diretorioEstatico, token }
}

function pararMesa({ servidor, baseDir, diretorioEstatico }) {
  servidor.parar()
  rmSync(baseDir, { recursive: true, force: true })
  rmSync(diretorioEstatico, { recursive: true, force: true })
}

function conectarComCookie(porta, token, cookie) {
  return new WebSocket(`ws://127.0.0.1:${porta}/ws?token=${encodeURIComponent(token)}`, {
    headers: cookie ? { Cookie: cookie } : {}
  })
}

function proximaMensagemOuFechamento(ws) {
  return new Promise((resolve) => {
    ws.addEventListener(
      'message',
      (ev) => resolve({ tipo: 'mensagem', dados: JSON.parse(String(ev.data)) }),
      {
        once: true
      }
    )
    ws.addEventListener('close', (ev) => resolve({ tipo: 'fechou', codigo: ev.code }), {
      once: true
    })
  })
}

await verificar('WS: cookie de sessão válido autentica mesmo com token errado na URL', async () => {
  const { auth } = novaAutenticacao()
  await registrarPasskeyDeTeste(auth)
  const cookie = await entrarDeTeste(auth)

  const ctx = await subirMesa({ autenticar: (req) => auth.autenticar(req) })
  try {
    const ws = conectarComCookie(ctx.servidor.porta, 'token-errado-de-proposito', cookie)
    const resultado = await proximaMensagemOuFechamento(ws)
    assert(
      resultado.tipo === 'mensagem' && resultado.dados.tipo === 'estado-inicial',
      `esperava estado-inicial, veio ${JSON.stringify(resultado)}`
    )
    ws.close()
  } finally {
    pararMesa(ctx)
  }
})

await verificar(
  'WS: cookie inválido é recusado com o mesmo código 4401 do token errado',
  async () => {
    const { auth } = novaAutenticacao()
    const ctx = await subirMesa({ autenticar: (req) => auth.autenticar(req) })
    try {
      const ws = conectarComCookie(
        ctx.servidor.porta,
        'token-errado',
        'mikoshi_sessao=lixo.mais-lixo'
      )
      const resultado = await proximaMensagemOuFechamento(ws)
      assert(
        resultado.tipo === 'fechou' && resultado.codigo === 4401,
        `esperava fechar com 4401, veio ${JSON.stringify(resultado)}`
      )
    } finally {
      pararMesa(ctx)
    }
  }
)

await verificar('WS: sem domínio (autenticar sempre nega), o token continua valendo', async () => {
  const { auth } = novaAutenticacao({ comDominio: false })
  const ctx = await subirMesa({ autenticar: (req) => auth.autenticar(req) })
  try {
    const ws = conectarComCookie(ctx.servidor.porta, ctx.token, null)
    const resultado = await proximaMensagemOuFechamento(ws)
    assert(
      resultado.tipo === 'mensagem' && resultado.dados.tipo === 'estado-inicial',
      'o token deveria continuar funcionando sem domínio'
    )
    ws.close()
  } finally {
    pararMesa(ctx)
  }
})

await verificar(
  'WS: sem gancho autenticar nenhum (PC do Jean), só o token decide — comportamento intacto',
  async () => {
    const ctx = await subirMesa({}) // sem `autenticar` — o caso do app local
    try {
      const ws = conectarComCookie(ctx.servidor.porta, ctx.token, null)
      const resultado = await proximaMensagemOuFechamento(ws)
      assert(
        resultado.tipo === 'mensagem',
        'o token sozinho, sem gancho nenhum, deveria continuar bastando'
      )
      ws.close()
    } finally {
      pararMesa(ctx)
    }
  }
)

// ------------------------------------------------------------------ resultado

if (falhou > 0) {
  console.log(`\n${falhou} teste(s) falharam.`)
  process.exit(1)
} else {
  console.log('\ntudo certo.')
}
