/**
 * Autenticação da mesa na VPS (docs/G9-CABINE.md §4 9.5 "Servir e proteger",
 * Fase 7b). Só entra em jogo quando existe `~/mikoshi-conversa/dominio.txt`
 * — sem domínio não há origem HTTPS estável para o WebAuthn assinar contra,
 * e a mesa continua só por token (o comportamento de antes da Fase 7b, o
 * mesmo que `ServidorMesa` mantém quando ninguém passa os ganchos novos).
 *
 * Por que NÃO no PC do Jean: lá o token já é um arquivo 0600 do próprio
 * usuário do Windows (só ele consegue ler `~/Mikoshi/mesa-token.txt`, e só
 * quem já está logado na máquina dele chega perto do arquivo) — um segundo
 * fator não protege nada que a permissão do arquivo já não proteja, e o PC
 * nunca expõe a porta 47822 fora de 127.0.0.1. Na VPS o token viaja pela
 * internet inteira depois do Caddy; é aí que uma senha física (passkey,
 * biometria do próprio aparelho) vale o custo de implementar.
 *
 * SEM `import ... from 'electron'` (mesmo motivo de `mesa.ts` e
 * `conversa.ts`, ver o comentário no topo de cada um): bundlado com esbuild
 * (`build:ponte:autenticacao`) e testável em Node puro
 * (`scripts/testar-autenticacao.mjs`), sem subir o app inteiro.
 *
 * Um usuário só, um processo só: todo estado EFÊMERO (o desafio em voo de
 * uma cerimônia WebAuthn) vive em memória na instância de `Autenticacao` —
 * não precisa sobreviver a um restart do processo porque a cerimônia
 * inteira (opções → resposta do navegador) acontece em segundos. O que
 * precisa sobreviver (a passkey cadastrada, as sessões, o segredo de
 * assinatura) vai para disco, em `~/mikoshi-conversa/`, nunca no repositório
 * (regra da casa).
 */
import { createHmac, randomBytes, timingSafeEqual } from 'crypto'
import { chmodSync, existsSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import type { IncomingMessage, ServerResponse } from 'http'
import { join } from 'path'
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse
} from '@simplewebauthn/server'
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server'

/** 10 minutos — o código de cadastro é para o Jean digitar no celular na hora, não para guardar. */
const CODIGO_VALIDADE_MS = 10 * 60 * 1000
/** 30 dias — depois disso a mesa pede passkey de novo, mesmo sem o Jean revogar nada. */
const SESSAO_VALIDADE_MS = 30 * 24 * 60 * 60 * 1000
const NOME_COOKIE = 'mikoshi_sessao'

/**
 * As quatro funções de `@simplewebauthn/server` por trás de um tipo próprio
 * — não para trocar de biblioteca um dia (não é o caso), mas porque a lib
 * não publica utilitários de teste (checado em 2026-09-09: não existe mais
 * um pacote `@simplewebauthn/testing` na v14, e as quatro funções fazem
 * verificação criptográfica real de um par de chaves que só um autenticador
 * de verdade sabe produzir). `scripts/testar-autenticacao.mjs` injeta
 * dublês aqui — testa a COLA (código de cadastro, sessão assinada, cookie no
 * WS), não a criptografia da lib, que já tem a própria suíte upstream.
 */
export type FuncoesWebAuthn = {
  generateRegistrationOptions: typeof generateRegistrationOptions
  verifyRegistrationResponse: typeof verifyRegistrationResponse
  generateAuthenticationOptions: typeof generateAuthenticationOptions
  verifyAuthenticationResponse: typeof verifyAuthenticationResponse
}

export type ConfigAutenticacao = {
  /** `~/mikoshi-conversa` na VPS — onde tudo desta etapa mora. */
  baseDir: string
  log: { write: (evento: string, dados?: Record<string, unknown>) => void }
  /** Só o teste seco passa isto (ver `FuncoesWebAuthn`). */
  webauthn?: FuncoesWebAuthn
}

type PasskeyArmazenada = {
  id: string
  publicKeyBase64: string
  counter: number
  transports?: string[]
  criadoEmISO: string
}

type Sessoes = Record<string, { criadoEmISO: string; expiraEmISO: string }>

function respostaJson(res: ServerResponse, status: number, corpo: unknown): void {
  const linha = JSON.stringify(corpo)
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(linha)
}

/** `X-Forwarded-For` primeiro (é assim que chega depois do `reverse_proxy` do Caddy), o socket como fallback (chamada direta, como no teste seco). */
function ipDe(req: IncomingMessage): string {
  const encaminhado = req.headers['x-forwarded-for']
  if (typeof encaminhado === 'string' && encaminhado.trim()) return encaminhado.split(',')[0].trim()
  return req.socket.remoteAddress ?? 'desconhecido'
}

/** Corpo JSON do POST, com teto de 1 MB — nenhuma chamada desta rota precisa de mais que isso. */
function lerCorpoJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let dados = ''
    req.on('data', (pedaço: Buffer) => {
      dados += pedaço.toString('utf8')
      if (dados.length > 1_000_000) {
        req.destroy()
        reject(new Error('corpo grande demais'))
      }
    })
    req.on('end', () => {
      if (!dados.trim()) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(dados))
      } catch (err) {
        reject(err)
      }
    })
    req.on('error', reject)
  })
}

function cookieDoCabecalho(cabecalho: string, nome: string): string | null {
  for (const parte of cabecalho.split(';')) {
    const igual = parte.indexOf('=')
    if (igual === -1) continue
    if (parte.slice(0, igual).trim() === nome) return parte.slice(igual + 1).trim()
  }
  return null
}

/** Compara em tempo constante SEM lançar quando os tamanhos diferem — `timingSafeEqual` cru lança nesse caso, e isso vazaria "tamanho bateu ou não" por uma exceção em vez de um `false` comum. */
function compararSeguro(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

/** Legível por telefone: 10 caracteres hexadecimais maiúsculos, agrupados. */
function gerarCodigoLegivel(): string {
  const hex = randomBytes(5).toString('hex').toUpperCase()
  return `${hex.slice(0, 5)}-${hex.slice(5, 10)}`
}

/**
 * Toda a autenticação da mesa da VPS: o código de cadastro de uso único, a
 * cerimônia WebAuthn (registro e entrada) e a sessão assinada por cookie.
 * `manipular` é o gancho de rota que `ponte/conversa.mjs` planta em
 * `ConfigMesa.tratarRota`; `autenticar` é o gancho que planta em
 * `ConfigMesa.autenticar` para o upgrade do WebSocket.
 */
export class Autenticacao {
  private webauthn: FuncoesWebAuthn
  private desafioRegistro: string | null = null
  private desafioEntrada: string | null = null

  constructor(private cfg: ConfigAutenticacao) {
    this.webauthn = cfg.webauthn ?? {
      generateRegistrationOptions,
      verifyRegistrationResponse,
      generateAuthenticationOptions,
      verifyAuthenticationResponse
    }
  }

  private caminho(nome: string): string {
    return join(this.cfg.baseDir, nome)
  }

  private escreverSegredo(caminho: string, conteudo: string): void {
    writeFileSync(caminho, conteudo, { encoding: 'utf8', mode: 0o600 })
    chmodSync(caminho, 0o600)
  }

  // ------------------------------------------------------------- domínio

  lerDominio(): string | null {
    try {
      const bruto = readFileSync(this.caminho('dominio.txt'), 'utf8').trim()
      return bruto || null
    } catch {
      return null
    }
  }

  private rpIdEOrigem(): { rpID: string; origin: string } | null {
    const dominio = this.lerDominio()
    return dominio ? { rpID: dominio, origin: `https://${dominio}` } : null
  }

  /** `GET /auth/estado` — o que a mesa usa para decidir entre a tela de passkey e o campo de token (docs/G9-CABINE.md §4 9.5, entrega 2b). */
  estado(): { passkey: boolean } {
    return { passkey: this.rpIdEOrigem() !== null }
  }

  // ---------------------------------------------------- código de cadastro

  /** Chamado por `ponte/cadastrar-passkey.mjs` (o Jean roda `conversa.sh cadastrar-passkey`). */
  gerarCodigoCadastro(): { codigo: string; expiraEmISO: string } {
    const codigo = gerarCodigoLegivel()
    const expiraEmISO = new Date(Date.now() + CODIGO_VALIDADE_MS).toISOString()
    this.escreverSegredo(this.caminho('cadastro.json'), JSON.stringify({ codigo, expiraEmISO }))
    this.cfg.log.write('cadastro-codigo-gerado', { expiraEmISO })
    return { codigo, expiraEmISO }
  }

  private lerCadastro(): { codigo: string; expiraEmISO: string } | null {
    try {
      const dados = JSON.parse(readFileSync(this.caminho('cadastro.json'), 'utf8')) as {
        codigo?: unknown
        expiraEmISO?: unknown
      }
      if (typeof dados.codigo === 'string' && typeof dados.expiraEmISO === 'string') {
        return { codigo: dados.codigo, expiraEmISO: dados.expiraEmISO }
      }
    } catch {
      // cadastro.json ausente ou corrompido — trata como "nenhum código pendente".
    }
    return null
  }

  private codigoCadastroValido(codigo: string): boolean {
    const atual = this.lerCadastro()
    if (!atual) return false
    if (Date.parse(atual.expiraEmISO) < Date.now()) return false
    return compararSeguro(atual.codigo, codigo)
  }

  private consumirCodigoCadastro(): void {
    try {
      unlinkSync(this.caminho('cadastro.json'))
    } catch {
      // já consumido ou nunca existiu — de qualquer forma, o estado desejado é "não há código".
    }
  }

  // ------------------------------------------------------------- passkey

  private lerPasskey(): PasskeyArmazenada | null {
    try {
      const dados = JSON.parse(readFileSync(this.caminho('passkeys.json'), 'utf8'))
      if (dados && typeof dados.id === 'string') return dados as PasskeyArmazenada
    } catch {
      // sem passkey cadastrada ainda.
    }
    return null
  }

  private salvarPasskey(p: PasskeyArmazenada): void {
    this.escreverSegredo(this.caminho('passkeys.json'), JSON.stringify(p))
  }

  /** `POST /auth/registrar/opcoes` — só aceito com um código de cadastro válido (docs/G9-CABINE.md §4 9.5, entrega 1). */
  async opcoesRegistro(codigo: unknown): Promise<{ status: number; corpo: unknown }> {
    const rp = this.rpIdEOrigem()
    if (!rp)
      return {
        status: 403,
        corpo: { erro: 'passkey desligada: crie ~/mikoshi-conversa/dominio.txt primeiro' }
      }
    if (typeof codigo !== 'string' || !this.codigoCadastroValido(codigo)) {
      this.cfg.log.write('passkey-registro-codigo-invalido')
      return { status: 403, corpo: { erro: 'código de cadastro inválido, expirado ou já usado' } }
    }
    const existente = this.lerPasskey()
    const opcoes = await this.webauthn.generateRegistrationOptions({
      rpName: 'Mikoshi',
      rpID: rp.rpID,
      userName: 'jean',
      userDisplayName: 'Jean',
      attestationType: 'none',
      excludeCredentials: existente ? [{ id: existente.id, transports: existente.transports }] : [],
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' }
    })
    this.desafioRegistro = opcoes.challenge
    return { status: 200, corpo: opcoes }
  }

  /** `POST /auth/registrar/verificar` — na aprovação, grava a passkey e consome o código (uso único de verdade). */
  async verificarRegistro(corpo: unknown): Promise<{ status: number; corpo: unknown }> {
    const rp = this.rpIdEOrigem()
    if (!rp || !this.desafioRegistro) {
      return { status: 403, corpo: { erro: 'nenhum cadastro de passkey em andamento' } }
    }
    const desafio = this.desafioRegistro
    this.desafioRegistro = null
    try {
      const resultado = await this.webauthn.verifyRegistrationResponse({
        response: corpo as RegistrationResponseJSON,
        expectedChallenge: desafio,
        expectedOrigin: rp.origin,
        expectedRPID: rp.rpID
      })
      if (!resultado.verified || !resultado.registrationInfo) {
        this.cfg.log.write('passkey-registro-falhou')
        return { status: 400, corpo: { erro: 'registro não verificado' } }
      }
      const { credential } = resultado.registrationInfo
      this.salvarPasskey({
        id: credential.id,
        publicKeyBase64: Buffer.from(credential.publicKey).toString('base64'),
        counter: credential.counter,
        transports: credential.transports,
        criadoEmISO: new Date().toISOString()
      })
      this.consumirCodigoCadastro()
      this.cfg.log.write('passkey-registrada')
      return { status: 200, corpo: { ok: true } }
    } catch (err) {
      this.cfg.log.write('passkey-registro-erro', { erro: String(err) })
      return { status: 400, corpo: { erro: 'falha ao verificar o registro' } }
    }
  }

  /** `POST /auth/entrar/opcoes`. */
  async opcoesEntrada(): Promise<{ status: number; corpo: unknown }> {
    const rp = this.rpIdEOrigem()
    const credencial = this.lerPasskey()
    if (!rp || !credencial) {
      return { status: 403, corpo: { erro: 'nenhuma passkey cadastrada ainda' } }
    }
    const opcoes = await this.webauthn.generateAuthenticationOptions({
      rpID: rp.rpID,
      allowCredentials: [{ id: credencial.id, transports: credencial.transports }],
      userVerification: 'preferred'
    })
    this.desafioEntrada = opcoes.challenge
    return { status: 200, corpo: opcoes }
  }

  /** `POST /auth/entrar/verificar` — na aprovação, emite o cookie de sessão. Toda tentativa falha vai para o log com IP (docs/G9-CABINE.md §4 9.5). */
  async verificarEntrada(
    corpo: unknown,
    ip: string
  ): Promise<{ status: number; corpo: unknown; cookie?: string }> {
    const rp = this.rpIdEOrigem()
    const credencial = this.lerPasskey()
    if (!rp || !credencial || !this.desafioEntrada) {
      this.cfg.log.write('passkey-entrada-recusada', { ip, motivo: 'sem cerimônia em andamento' })
      return { status: 403, corpo: { erro: 'nenhuma entrada em andamento' } }
    }
    const desafio = this.desafioEntrada
    this.desafioEntrada = null
    try {
      const resultado = await this.webauthn.verifyAuthenticationResponse({
        response: corpo as AuthenticationResponseJSON,
        expectedChallenge: desafio,
        expectedOrigin: rp.origin,
        expectedRPID: rp.rpID,
        credential: {
          id: credencial.id,
          publicKey: new Uint8Array(Buffer.from(credencial.publicKeyBase64, 'base64')),
          counter: credencial.counter,
          transports: credencial.transports
        }
      })
      if (!resultado.verified) {
        this.cfg.log.write('passkey-entrada-falhou', { ip })
        return { status: 401, corpo: { erro: 'entrada não verificada' } }
      }
      this.salvarPasskey({ ...credencial, counter: resultado.authenticationInfo.newCounter })
      const cookie = this.criarSessao()
      this.cfg.log.write('passkey-entrada-ok', { ip })
      return { status: 200, corpo: { ok: true }, cookie }
    } catch (err) {
      this.cfg.log.write('passkey-entrada-erro', { ip, erro: String(err) })
      return { status: 401, corpo: { erro: 'falha ao verificar a entrada' } }
    }
  }

  // -------------------------------------------------------------- sessão

  /** Lê `sessao-segredo`, gerando na primeira vez — o mesmo padrão semente/vivo, só que o "vivo" nasce sozinho em vez de vir de uma semente versionada (não há nada para versionar: é uma chave aleatória, não configuração). */
  private segredoSessao(): string {
    const caminho = this.caminho('sessao-segredo')
    if (!existsSync(caminho)) {
      const novo = randomBytes(32).toString('hex')
      this.escreverSegredo(caminho, novo)
      return novo
    }
    return readFileSync(caminho, 'utf8').trim()
  }

  private lerSessoes(): Sessoes {
    try {
      return JSON.parse(readFileSync(this.caminho('sessoes.json'), 'utf8')) as Sessoes
    } catch {
      return {}
    }
  }

  private salvarSessoes(mapa: Sessoes): void {
    this.escreverSegredo(this.caminho('sessoes.json'), JSON.stringify(mapa))
  }

  /** Cria a sessão e devolve o cabeçalho `Set-Cookie` pronto — revogável apagando `sessoes.json` (o Jean sozinho, por SSH), mesmo com o segredo intacto. */
  private criarSessao(): string {
    const id = randomBytes(32).toString('hex')
    const assinatura = createHmac('sha256', this.segredoSessao()).update(id).digest('hex')
    const agora = Date.now()
    const sessoes = this.lerSessoes()
    sessoes[id] = {
      criadoEmISO: new Date(agora).toISOString(),
      expiraEmISO: new Date(agora + SESSAO_VALIDADE_MS).toISOString()
    }
    this.salvarSessoes(sessoes)
    const maxIdadeSegundos = Math.floor(SESSAO_VALIDADE_MS / 1000)
    return `${NOME_COOKIE}=${id}.${assinatura}; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxIdadeSegundos}; Path=/`
  }

  /**
   * O gancho `ConfigMesa.autenticar` (src/main/mesa.ts) — chamado no upgrade
   * do WebSocket quando o token da URL não bateu. Confere assinatura E
   * presença em `sessoes.json`: a assinatura sozinha nunca expira por si só,
   * é o registro em disco que dá revogação de verdade.
   */
  autenticar(req: IncomingMessage): boolean {
    const cabecalho = req.headers.cookie
    if (!cabecalho) return false
    const valor = cookieDoCabecalho(cabecalho, NOME_COOKIE)
    if (!valor) return false
    const ponto = valor.indexOf('.')
    if (ponto === -1) return false
    const id = valor.slice(0, ponto)
    const assinatura = valor.slice(ponto + 1)
    const esperada = createHmac('sha256', this.segredoSessao()).update(id).digest('hex')
    if (!compararSeguro(assinatura, esperada)) return false
    const sessao = this.lerSessoes()[id]
    if (!sessao) return false
    return Date.parse(sessao.expiraEmISO) > Date.now()
  }

  /**
   * O gancho `ConfigMesa.tratarRota` — trata tudo debaixo de `/auth/*` e
   * devolve `false` para qualquer outra coisa (a mesa cai para o arquivo
   * estático de sempre). Uma exceção aqui dentro NUNCA deveria derrubar o
   * processo — por isso o try/catch cobre o corpo inteiro, e uma falha de
   * parsing de JSON vira 400, não um `uncaughtException`.
   */
  async manipular(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (!url.pathname.startsWith('/auth/')) return false

    // CORS: o bolso (Capacitor) serve a página estática de uma origem
    // própria (`capacitor://localhost` ou parecido) e fala com o `servidor`
    // (a VPS) por HTTP — origens diferentes, sem isto o navegador do
    // aparelho bloqueia a resposta antes de o código do bolso enxergar
    // nada. Refletir o `Origin` (em vez de fixar um) não abre brecha: o
    // WebAuthn confere a origem de verdade dentro do `clientDataJSON`
    // assinado pelo autenticador (`expectedOrigin`, ver `opcoesRegistro`/
    // `opcoesEntrada`), não o cabeçalho HTTP — um site hostil que só
    // consegue LER a resposta por CORS ainda não passa pela cerimônia. O
    // cookie de sessão nem chega a ser legível por JS (`HttpOnly`).
    const origem = req.headers.origin
    if (typeof origem === 'string') {
      res.setHeader('Access-Control-Allow-Origin', origem)
      res.setHeader('Access-Control-Allow-Credentials', 'true')
      res.setHeader('Vary', 'Origin')
    }
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
      res.writeHead(204)
      res.end()
      return true
    }

    if (url.pathname === '/auth/estado') {
      if (req.method !== 'GET') {
        respostaJson(res, 405, { erro: 'método não suportado' })
        return true
      }
      respostaJson(res, 200, this.estado())
      return true
    }

    if (req.method !== 'POST') {
      respostaJson(res, 405, { erro: 'método não suportado' })
      return true
    }

    const ip = ipDe(req)
    let corpo: unknown
    try {
      corpo = await lerCorpoJson(req)
    } catch {
      respostaJson(res, 400, { erro: 'corpo inválido' })
      return true
    }

    try {
      switch (url.pathname) {
        case '/auth/registrar/opcoes': {
          const r = await this.opcoesRegistro((corpo as { codigo?: unknown })?.codigo)
          respostaJson(res, r.status, r.corpo)
          return true
        }
        case '/auth/registrar/verificar': {
          const r = await this.verificarRegistro(corpo)
          respostaJson(res, r.status, r.corpo)
          return true
        }
        case '/auth/entrar/opcoes': {
          const r = await this.opcoesEntrada()
          respostaJson(res, r.status, r.corpo)
          return true
        }
        case '/auth/entrar/verificar': {
          const r = await this.verificarEntrada(corpo, ip)
          if (r.cookie) res.setHeader('Set-Cookie', r.cookie)
          respostaJson(res, r.status, r.corpo)
          return true
        }
        default:
          respostaJson(res, 404, { erro: 'rota desconhecida' })
          return true
      }
    } catch (err) {
      this.cfg.log.write('autenticacao-erro', { ip, rota: url.pathname, erro: String(err) })
      respostaJson(res, 500, { erro: 'falha interna' })
      return true
    }
  }
}
