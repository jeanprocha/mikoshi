/**
 * A sessão da Api do ambiente da atividade (ambiente por atividade, etapa 2, 15/11). As rotas da Api da REIN pedem `Bearer`, e no preview a
 * sessão nasce de um handoff — o que a tela de entrada (`entrar?cliente=demo&codigo=demo:<login>`) faz ao abrir. Na rodada de teste de 15/11 a
 * QA não achou como abrir sessão de Api no preview com `chamar_api` (`/sessao` e `/login` deram 404) e o C5 ficou "não testável".
 *
 * Aqui a PLATAFORMA faz o handoff, pelo mesmo caminho da tela: lê `codigo` (e `cliente`, se vier) da entrada que o `preview-ativo.json`
 * guarda e manda ao handoff da Api do próprio preview. Desde 17/11 a base (o cliente) vem no CAMINHO do endereço e o `Location` do handoff
 * traz só `codigo`; sem `cliente` no corpo a Api resolve a base pelo próprio ambiente (`$request->cliente($baseAtual)`). Por isso `codigo` é
 * obrigatório e `cliente` é opcional — exigir os dois deixava a sessão nunca abrir. A demonstração (`cliente=demo&codigo=…`) segue mandando os
 * dois. Dois desvios do pedido, de propósito: (1) não há login da ficha nem senha — o
 * preview só abre pela demonstração, e a senha real nunca vai para um código que a atividade escreveu (a guarda de `chamar_api` já diz isso);
 * logo nenhum segredo passa por aqui. (2) o código da demonstração também não é impresso.
 *
 * O token fica em `<atividade>/.sessao-api-preview.json` (0600; ponto na frente, fora de `provas/`, que é o que vai à web), atrelado ao
 * ambiente que o emitiu: o preview reiniciado recria o banco de demonstração, então a sessão antiga não vale mais. Tem validade. Nunca
 * sai em texto: o motivo de falha leva o status e os NOMES dos campos da resposta, nunca os valores.
 *
 * Quem usa: o ensaio depois da fase (`ensaioDaFase.ts`) e o `chamar_api` da QA quando o alvo é o preview (`arquiteta.ts` liga os dois).
 */
import { chmodSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { lerRegistroDoAmbiente } from './ambienteDaAtividade'
import { extrairTokenDaResposta } from './agentes/ferramentas-qa'

const ARQUIVO = '.sessao-api-preview.json'
/** Sem `expira_em` na resposta, a sessão vale isto — curto, para uma sessão que o servidor já esqueceu não ser reusada por horas. */
export const VALIDADE_PADRAO_MS = 20 * 60_000
/** A folga antes do vencimento em que a sessão já conta como vencida (a chamada que vai sair não pode vencer no meio). */
const FOLGA_MS = 60_000
export const TETO_DO_HANDOFF_MS = 15_000

export type ApiDoAmbiente = { base?: string; handoff?: string }

type Guardada = { token: string; obtidoEm: string; expiraEm: string; doAmbienteDe: string; raiz: string }

export type ResultadoDaSessao = { ok: true; token: string; origem: 'reusada' | 'nova' | 'renovada' } | { ok: false; motivo: string }

export type OpcoesDaSessao = {
  config?: ApiDoAmbiente
  fetchFn?: typeof fetch
  agora?: () => Date
  /** Ignora a sessão guardada e faz o handoff de novo (a renovação). */
  renovar?: boolean
}

const limpar = (t: string) => t.replace(/^\/+|\/+$/g, '')

/** `<raiz>api/v1/<rota>`: a rota de uma chamada à Api do preview. A rota que já traz a base (`/api/v1/clientes`) não a ganha duas vezes. */
export function urlDaApiDoAmbiente(raiz: string, config: ApiDoAmbiente | undefined, rota: string): string {
  const base = limpar(config?.base ?? 'api/v1')
  const semHost = rota.trim().replace(/^[a-z]+:\/\/[^/]+/i, '')
  const caminho = limpar(semHost.split('?')[0]!)
  const query = semHost.includes('?') ? `?${semHost.split('?').slice(1).join('?')}` : ''
  const jaTem = base !== '' && (caminho === base || caminho.startsWith(`${base}/`))
  return `${raiz.endsWith('/') ? raiz : `${raiz}/`}${jaTem || base === '' ? caminho : `${base}/${caminho}`}${query}`
}

export type EntradaDoHandoff = { codigo: string; cliente?: string }

/** `codigo` (obrigatório) e `cliente` (opcional) da entrada (`…/entrar?cliente=demo&codigo=demo:marcela` ou `…/entrar?codigo=<uso único>`). Sem `codigo`, não há como abrir a sessão. */
export function entradaDoHandoff(entrada: string): EntradaDoHandoff | null {
  try {
    const q = new URL(entrada).searchParams
    const cliente = q.get('cliente')
    const codigo = q.get('codigo')
    return codigo ? (cliente ? { cliente, codigo } : { codigo }) : null
  } catch {
    return null
  }
}

/**
 * 15/11 (avaliação de 14/11, modo ctrle): GET na entrada do preview SEM seguir o redirecionamento; o `Location` traz `codigo` (uso único, 60 s)
 * e, no formato antigo, também `cliente`. Nada do que voltou é impresso: o motivo leva só o status e a etapa. Captcha não se contorna: o login é o do preview.
 */
export async function entradaPelaEntradaDoPreview(entrada: string, fetchFn: typeof fetch): Promise<{ ok: true; entrada: EntradaDoHandoff } | { ok: false; motivo: string }> {
  let url: URL
  try {
    url = new URL(entrada)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('protocolo')
  } catch {
    return { ok: false, motivo: 'a entrada do ambiente não é uma URL http(s) e não traz codigo: não há handoff a fazer' }
  }
  const controle = new AbortController()
  const timer = setTimeout(() => controle.abort(), TETO_DO_HANDOFF_MS)
  try {
    const r = await fetchFn(url.toString(), { method: 'GET', redirect: 'manual', headers: { Accept: 'text/html' }, signal: controle.signal })
    await r.arrayBuffer().catch(() => undefined)
    const destino = r.headers.get('location')
    if (r.status < 300 || r.status >= 400 || !destino) return { ok: false, motivo: `a entrada do preview (login do suporte no modo ctrle) respondeu ${r.status} em vez de redirecionar com o handoff — veja o preview.log da atividade` }
    try {
      const achada = entradaDoHandoff(new URL(destino, url).toString())
      if (achada) return { ok: true, entrada: achada }
    } catch {
      // Location torto: cai no motivo abaixo
    }
    return { ok: false, motivo: 'a entrada do preview redirecionou, mas o destino não traz codigo (o login do suporte não abriu sessão?)' }
  } catch (err) {
    return { ok: false, motivo: `a entrada do preview não respondeu (${(err as Error)?.name === 'AbortError' ? `sem resposta em ${TETO_DO_HANDOFF_MS / 1000} s` : 'a conexão falhou'})` }
  } finally {
    clearTimeout(timer)
  }
}

function lerGuardada(pasta: string): Guardada | null {
  try {
    const g = JSON.parse(readFileSync(join(pasta, ARQUIVO), 'utf8')) as Guardada
    return g && typeof g.token === 'string' && typeof g.expiraEm === 'string' && typeof g.doAmbienteDe === 'string' ? g : null
  } catch {
    return null
  }
}

function gravar(pasta: string, g: Guardada): void {
  const alvo = join(pasta, ARQUIVO)
  const tmp = `${alvo}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(g) + '\n', { encoding: 'utf8', mode: 0o600 })
  try {
    chmodSync(tmp, 0o600)
  } catch {
    // Windows (só nos testes): sem modo de arquivo
  }
  renameSync(tmp, alvo)
}

/** Apaga a sessão guardada (ambiente derrubado, ou o teste). */
export function esquecerSessaoDoPreview(pasta: string): void {
  try {
    rmSync(join(pasta, ARQUIVO), { force: true })
  } catch {
    // sem o arquivo, a próxima chamada faz o handoff
  }
}

/** Quando a sessão vence, pelo que a resposta do handoff disse (`expira_em`, `expires_at`, `expires_in`…); sem nada, a validade padrão. */
export function vencimentoDaSessao(corpo: string, agora: Date): Date {
  try {
    const j = JSON.parse(corpo) as Record<string, unknown>
    const procurar = (o: unknown, n = 0): Date | null => {
      if (!o || typeof o !== 'object' || n > 4) return null
      for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
        if (/^(expira_?em|expiraEm|expires_?at|expiresAt|expiration)$/i.test(k) && (typeof v === 'string' || typeof v === 'number')) {
          const d = typeof v === 'number' ? new Date(v < 1e12 ? v * 1000 : v) : new Date(v)
          if (!Number.isNaN(d.getTime())) return d
        }
        if (/^(expires_?in|expiresIn)$/i.test(k) && typeof v === 'number' && v > 0) return new Date(agora.getTime() + v * 1000)
      }
      for (const v of Object.values(o as Record<string, unknown>)) {
        const d = procurar(v, n + 1)
        if (d) return d
      }
      return null
    }
    const d = procurar(j)
    if (d && d.getTime() > agora.getTime()) return d
  } catch {
    // corpo que não é JSON: validade padrão
  }
  return new Date(agora.getTime() + VALIDADE_PADRAO_MS)
}

/**
 * A sessão da Api do ambiente de pé desta atividade: a guardada, se vale; senão o handoff. Nunca lança e nunca devolve nem imprime o token
 * fora do campo `token` do resultado (quem o recebe o usa só no cabeçalho e o mascara em qualquer saída).
 */
export async function obterSessaoDoPreview(pasta: string, opcoes: OpcoesDaSessao = {}): Promise<ResultadoDaSessao> {
  const agora = (opcoes.agora?.() ?? new Date())
  const registro = lerRegistroDoAmbiente(pasta)
  if (!registro || registro.estado !== 'de-pe') return { ok: false, motivo: `o ambiente da atividade não está de pé (estado: ${registro?.estado ?? 'sem registro'})` }
  const doAmbienteDe = registro.subidoEm
  const guardada = opcoes.renovar ? null : lerGuardada(pasta)
  if (guardada && guardada.doAmbienteDe === doAmbienteDe && guardada.raiz === registro.url && Date.parse(guardada.expiraEm) - FOLGA_MS > agora.getTime()) {
    return { ok: true, token: guardada.token, origem: 'reusada' }
  }
  // Fonte demo: a entrada já traz codigo (e cliente). Fonte ctrle (REIN): a entrada é um servidor do preview que faz o login do suporte e responde 302
  // com o handoff; pedimos a ele pelo MESMO caminho da tela. A credencial é dele (fica no preview), não passa por aqui.
  let entrada = entradaDoHandoff(registro.entrada)
  if (!entrada) {
    const pedida = await entradaPelaEntradaDoPreview(registro.entrada, opcoes.fetchFn ?? fetch)
    if (!pedida.ok) return { ok: false, motivo: pedida.motivo }
    entrada = pedida.entrada
  }
  const rota = limpar(opcoes.config?.handoff ?? 'sessao/handoff')
  const url = urlDaApiDoAmbiente(registro.url, opcoes.config, rota)
  const controle = new AbortController()
  const timer = setTimeout(() => controle.abort(), TETO_DO_HANDOFF_MS)
  let status = 0
  let texto = ''
  let cabecalhos: Record<string, string> = {}
  try {
    const r = await (opcoes.fetchFn ?? fetch)(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(entrada),
      redirect: 'manual',
      signal: controle.signal
    })
    status = r.status
    texto = await r.text()
    const h: Record<string, string> = {}
    r.headers.forEach((v, k) => (h[k] = v))
    cabecalhos = h
  } catch (err) {
    return { ok: false, motivo: `o handoff de ${new URL(url).pathname} não respondeu (${(err as Error)?.name === 'AbortError' ? `sem resposta em ${TETO_DO_HANDOFF_MS / 1000} s` : 'a conexão falhou'})` }
  } finally {
    clearTimeout(timer)
  }
  if (status < 200 || status >= 300) return { ok: false, motivo: `o handoff de ${new URL(url).pathname} devolveu ${status}${status === 404 ? ' (a rota não existe: declare `apiDoAmbiente.handoff` no preview.json)' : ''}` }
  const achado = extrairTokenDaResposta(texto, cabecalhos)
  if (!achado || achado.tipo !== 'bearer') {
    let campos = ''
    try {
      campos = Object.keys(JSON.parse(texto) as Record<string, unknown>).slice(0, 12).join(', ')
    } catch {
      campos = '(corpo que não é JSON)'
    }
    return { ok: false, motivo: `o handoff respondeu ${status} mas sem token que eu reconheça — a forma mudou? campos da resposta: ${campos || '(nenhum)'}` }
  }
  try {
    gravar(pasta, { token: achado.valor, obtidoEm: agora.toISOString(), expiraEm: vencimentoDaSessao(texto, agora).toISOString(), doAmbienteDe, raiz: registro.url })
  } catch {
    // sem gravar, a sessão vale só para esta chamada: a próxima faz o handoff de novo
  }
  return { ok: true, token: achado.valor, origem: opcoes.renovar ? 'renovada' : 'nova' }
}

/**
 * Usa a sessão numa chamada. Se a Api recusa com 401, renova UMA vez e repete; se recusa de novo, devolve o motivo (nunca o token). `usar`
 * recebe o token e devolve o status HTTP (e o que mais o chamador quiser levar).
 */
export async function comSessaoDoPreview<R extends { status?: number }>(
  pasta: string,
  opcoes: OpcoesDaSessao,
  usar: (token: string) => Promise<R>
): Promise<{ ok: true; resultado: R; origem: 'reusada' | 'nova' | 'renovada' } | { ok: false; motivo: string; resultado?: R }> {
  const primeira = await obterSessaoDoPreview(pasta, { ...opcoes, renovar: opcoes.renovar })
  if (!primeira.ok) return { ok: false, motivo: primeira.motivo }
  let resultado = await usar(primeira.token)
  let origem = primeira.origem
  if (resultado.status === 401) {
    const nova = await obterSessaoDoPreview(pasta, { ...opcoes, renovar: true })
    if (!nova.ok) return { ok: false, motivo: `a Api recusou a sessão (401) e não consegui renová-la: ${nova.motivo}`, resultado }
    resultado = await usar(nova.token)
    origem = 'renovada'
    if (resultado.status === 401) return { ok: false, motivo: 'a Api recusou a sessão (401) mesmo depois de renová-la uma vez: o handoff do ambiente não está dando uma sessão que a Api aceite', resultado }
  }
  return { ok: true, resultado, origem }
}

/** Só para o teste. */
export const arquivoDaSessao = (pasta: string): string => join(pasta, ARQUIVO)
export const existeSessaoGuardada = (pasta: string): boolean => existsSync(join(pasta, ARQUIVO))
