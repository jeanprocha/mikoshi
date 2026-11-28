/**
 * O ensaio de API depois de cada fase de código (ambiente por atividade, etapa 2, 15/11). O dev não roda a aplicação: a plataforma reinicia o
 * ambiente da atividade sobre o código da fase e chama as rotas do plano. É UM resultado a mais da verificação da fase — vermelho aqui é falha
 * NOVA (a linha de base nunca o tem) e `julgar_fase passou: true` é recusado como nas outras falhas.
 *
 * Decisão do Jean (15/11, o "meio-termo"):
 *  - SEMPRE, "só não quebrou": o ambiente sobe com o código da fase, e as rotas do ensaio não devolvem 5xx nem falham a conexão. As rotas são
 *    as das linhas `ensaio:` do comoProvar da fase (o status de ANTES; aqui só importa que não quebrou).
 *  - OPCIONAL, o status esperado: a linha `depois: MÉTODO rota → status` fixa o status EXATO. Só com a linha. Cobre rota nova, que o `ensaio:` não cita.
 *  - Só API; sem tela.
 *
 * Sem ambiente declarado no projeto (ou fase que não toca repositório coberto) não há ensaio, e a verificação diz isso numa linha. Este módulo
 * não sabe subir nada: recebe `reiniciar` por injeção (o ciclo de `ambienteDaAtividade.ts`), e o teste liga um ambiente e um servidor falsos.
 */
import { ambienteJaFicouDePe, lerRegistroDoAmbiente, type ResultadoDaSubida } from './ambienteDaAtividade'
import { rotasDoEnsaioDaFase, type RotaDoEnsaio } from './agentes/ferramentas-triagem'
import type { ResultadoDeVerificacao } from './agentes/ferramentas-techlead'
import { classificarFalhaDeSubida, fraseDaCausa } from './ambienteDoProjeto'
import { comSessaoDoPreview, obterSessaoDoPreview, urlDaApiDoAmbiente, type ApiDoAmbiente } from './sessaoDaApiDoPreview'

export const COMANDO_DO_ENSAIO = 'ensaio de API no ambiente da atividade'
/** Quanto a verificação espera o reinício do ambiente (a subida na VPS leva cerca de 32 s com cache). */
export const ESPERA_DO_REINICIO_MS = 180_000
const TETO_DA_ROTA_MS = 20_000

export type DepsDoEnsaio = {
  pasta: string
  comoProvar?: string
  /** O motivo de não haver ensaio (projeto sem ambiente declarado, fase que não toca repositório coberto). Presente = nenhum reinício, nenhuma chamada. */
  semEnsaio?: string
  /** O reinício do ambiente sobre o código desta fase (o ciclo da plataforma): termina quando ele acabou, de pé ou não. */
  reiniciar: () => Promise<ResultadoDaSubida>
  config?: ApiDoAmbiente
  esperaMs?: number
  fetchFn?: typeof fetch
}

export type ResultadoDoEnsaio = {
  /** `null` = nada rodou (sem ensaio); senão a linha que entra na verificação da fase. */
  resultado: ResultadoDeVerificacao | null
  /** Uma linha para o diário e para o pacote do techlead. */
  linha: string
  rotas: number
  verde: boolean | null
  /** 15/11 (rodada 2, item 1): o ambiente ainda estava montando no teto. Não é resultado, não é falha nova e não recusa `julgar_fase`. */
  adiado?: boolean
  /**
   * 20/11 (beco de 13 h 49): o vermelho é do AMBIENTE (não subiu, estado diferente de "de pé", sessão da Api indisponível), não do código do dev. A
   * plataforma decide isso medindo (o registro do ambiente e a sessão), não o agente declarando. O motivo vem aqui; `fecharVerificacao` tira o ensaio das
   * falhas novas e `julgar_fase` aceita `passou: true`. Sem este campo o vermelho é do código (5xx, status errado com o ambiente de pé e a sessão aberta).
   */
  ambiente?: string
}

const curto = (t: string, n = 300) => (t.length > n ? `${t.slice(0, n - 1)}…` : t)

type RespostaDaRota = { status?: number; erro?: string }

async function chamarRota(url: string, metodo: string, token: string | undefined, fetchFn: typeof fetch): Promise<RespostaDaRota> {
  const controle = new AbortController()
  const timer = setTimeout(() => controle.abort(), TETO_DA_ROTA_MS)
  try {
    const comCorpo = metodo === 'POST' || metodo === 'PUT' || metodo === 'PATCH'
    const r = await fetchFn(url, {
      method: metodo,
      headers: { Accept: 'application/json', ...(comCorpo ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      // Corpo vazio de propósito: o ensaio prova que a rota responde sem quebrar, não que ela grava (escrever dado do preview é da QA).
      ...(comCorpo ? { body: '{}' } : {}),
      redirect: 'manual',
      signal: controle.signal
    })
    await r.arrayBuffer().catch(() => undefined)
    return { status: r.status }
  } catch (err) {
    return { erro: (err as Error)?.name === 'AbortError' ? `sem resposta em ${TETO_DA_ROTA_MS / 1000} s` : 'a conexão falhou' }
  } finally {
    clearTimeout(timer)
  }
}

function vermelhoDe(linhas: string[], ms: number): ResultadoDoEnsaio {
  return { resultado: { comando: COMANDO_DO_ENSAIO, codigo: 1, linhas: linhas.slice(-40).map((l) => curto(l)), ms }, linha: `ensaio de API: VERMELHO — ${curto(linhas[0] ?? '', 200)}`, rotas: 0, verde: false }
}

/**
 * 20/11: o ambiente que não serve não é falha do código da fase — o dev não tem o que corrigir e a recusa mandava reexecutá-lo (o beco: 3 falhas de propósito
 * para chegar à triagem). Continua `codigo: 1` no resultado (o JSON da fase mostra o vermelho), mas com `ambiente` o `fecharVerificacao` não o conta como novo.
 */
function vermelhoDeAmbiente(linhas: string[], ms: number): ResultadoDoEnsaio {
  const motivo = curto(linhas[0] ?? '', 300)
  const base = vermelhoDe(linhas, ms)
  return {
    ...base,
    resultado: { ...base.resultado!, ambiente: motivo },
    linha: `ensaio de API: não rodou por ambiente — ${curto(motivo, 200)} (não é falha do código da fase; o critério de API fica para a QA)`,
    ambiente: motivo
  }
}

export async function rodarEnsaioDaFase(deps: DepsDoEnsaio): Promise<ResultadoDoEnsaio> {
  const inicio = Date.now()
  if (deps.semEnsaio) return { resultado: null, linha: `(ensaio de API: ${deps.semEnsaio})`, rotas: 0, verde: null }
  const rotas: RotaDoEnsaio[] = rotasDoEnsaioDaFase(deps.comoProvar)
  if (!rotas.length) return { resultado: null, linha: '(ensaio de API: o comoProvar desta fase não traz linha "ensaio:" nem "depois:"; nenhuma rota a chamar.)', rotas: 0, verde: null }

  // 15/11 (Onda 0, item 0.3): a espera de 180 s é para o REINÍCIO RÁPIDO de um ambiente que já esteve de pé (~35 s com a cópia do banco). Na primeira subida
  // da atividade (nunca ficou de pé) ou depois de cair do zero, o banco leva ~5 min: esperar 3 min só para adiar (rodada 5: dois ensaios, 6 min) é tempo perdido.
  // O ensaio adia NA HORA. Se nada está montando, ele ainda pede a subida (em segundo plano) para o ambiente nascer sobre o código desta fase.
  const registroAntes = lerRegistroDoAmbiente(deps.pasta)
  if (!ambienteJaFicouDePe(registroAntes)) {
    const montando = registroAntes?.estado === 'subindo' || registroAntes?.estado === 'reiniciando'
    if (!montando) void deps.reiniciar().catch(() => {})
    return { resultado: null, linha: 'ensaio adiado: o ambiente ainda está na primeira subida (banco); roda na próxima verificação', rotas: 0, verde: null, adiado: true }
  }

  // O reinício é da plataforma e roda em paralelo com os outros comandos da verificação; aqui só se espera ele acabar, com teto.
  let timer: ReturnType<typeof setTimeout> | undefined
  const teto = new Promise<'teto'>((ok) => {
    timer = setTimeout(() => ok('teto'), deps.esperaMs ?? ESPERA_DO_REINICIO_MS)
  })
  let subida: ResultadoDaSubida | 'teto'
  try {
    subida = await Promise.race([deps.reiniciar().catch((err): ResultadoDaSubida => ({ ok: false, motivo: String(err) })), teto])
  } finally {
    if (timer) clearTimeout(timer)
  }
  // 15/11 (rodada 2, item 1): a 1ª subida levou 308 s (dump do banco + build) e o teto de 180 s virava "vermelho" que o dev não consegue consertar.
  // Ainda `subindo`/`reiniciando` no teto = ADIADO (sem resultado na verificação); `caiu` ou subida que terminou com erro seguem vermelhos.
  const emMontagem = (e: string | undefined) => e === 'subindo' || e === 'reiniciando'
  if (subida === 'teto' && emMontagem(lerRegistroDoAmbiente(deps.pasta)?.estado)) {
    const s = Math.round((Date.now() - inicio) / 1000)
    return { resultado: null, linha: `ensaio adiado: o ambiente ainda estava montando (${s} s); roda na próxima verificação, e a entrega à QA exige o ambiente de pé`, rotas: 0, verde: null, adiado: true }
  }
  if (subida === 'teto') return vermelhoDeAmbiente([`o ambiente não subiu: passou de ${Math.round((deps.esperaMs ?? ESPERA_DO_REINICIO_MS) / 1000)} s e ainda estava montando (log: preview.log da atividade)`], Date.now() - inicio)
  // A plataforma não sabe dizer se foi o código da fase que derrubou a subida (rede, dump do banco, cota) ou o ambiente; quem confirma é a QA, com o ambiente de pé.
  // Chegar aqui significa que o registro de ANTES já dizia "esteve de pé" (a primeira subida adiou lá em cima: não é resultado). Então, até prova em contrário, foi o
  // código desta fase que o derrubou: falha NOVA do dev, com a medida dita. Se não for o código, o techlead pede a triagem já na 1ª falha, com o preview.log.
  const dePeAntes = registroAntes?.ultimaVezDePe ?? registroAntes?.subidoEm ?? 'hora desconhecida'
  const medida = `antes desta fase o ambiente estava de pé (subido às ${dePeAntes}); com o código desta fase ele não sobe. Veja o preview.log da atividade; se NÃO for o código (rede, banco, cota), pedir_triagem (bloqueia: true) com a evidência do preview.log, sem precisar falhar a fase três vezes.`
  // 28/11 (semana de 22 a 27/11): a subida que falha por causa do AMBIENTE (o `composer` ausente na imagem do contêiner, o dump do banco, a rede, o docker) não é do código
  // desta fase, mesmo com o ambiente já tendo estado de pé: culpar o dev gastava voltas e mandava corrigir o que ele não escreveu. Mesmo caminho do vermelho de ambiente.
  if (!subida.ok) {
    const falha = classificarFalhaDeSubida(subida.motivo)
    if (falha.doAmbiente) return vermelhoDeAmbiente([`o ambiente não subiu: ${fraseDaCausa(falha)} (${curto(subida.motivo, 150)})`], Date.now() - inicio)
  }
  if (!subida.ok) return vermelhoDe([`o ambiente não subiu: ${curto(subida.motivo, 400)}`, medida], Date.now() - inicio)
  const registro = lerRegistroDoAmbiente(deps.pasta)
  if (registro && emMontagem(registro.estado)) return { resultado: null, linha: `ensaio adiado: o ambiente ainda estava montando (${Math.round((Date.now() - inicio) / 1000)} s); roda na próxima verificação, e a entrega à QA exige o ambiente de pé`, rotas: 0, verde: null, adiado: true }
  if (!registro || registro.estado !== 'de-pe') return vermelhoDe([`o ambiente não subiu: o estado dele é "${registro?.estado ?? 'sem registro'}"${registro?.motivo ? ` (${curto(registro.motivo, 200)})` : ''}`, medida], Date.now() - inicio)

  const fetchFn = deps.fetchFn ?? fetch
  const opcoes = { config: deps.config, fetchFn }
  const sessao = await obterSessaoDoPreview(deps.pasta, opcoes)
  const semSessao = sessao.ok ? null : sessao.motivo
  const tokens: string[] = sessao.ok ? [sessao.token] : []
  const linhas: string[] = []
  const vermelhas: string[] = []
  const avisos: string[] = []
  // 20/11: motivo da sessão que a Api não deu (abriu no começo e a renovação falhou, ou recusou mesmo renovada) — problema de rota que vem disso é do ambiente.
  const daSessao: string[] = []
  for (const r of rotas) {
    const url = urlDaApiDoAmbiente(registro.url, deps.config, r.rota)
    const rotulo = `${r.metodo} ${r.rota.replace(/^[a-z]+:\/\/[^/]+/i, '')}`
    let resp: RespostaDaRota
    let nota = ''
    let aviso = ''
    let motivoDaSessao = ''
    if (semSessao) resp = await chamarRota(url, r.metodo, undefined, fetchFn)
    else {
      const c = await comSessaoDoPreview(deps.pasta, opcoes, async (token) => {
        tokens.push(token)
        return chamarRota(url, r.metodo, token, fetchFn)
      })
      resp = c.resultado ?? { erro: c.ok ? '' : c.motivo }
      if (!c.ok) {
        nota = ` (${c.motivo})`
        // Só 401/403 ou nenhuma resposta vêm da sessão; 5xx e outro status com a sessão que a Api recusou continuam sendo lidos como do código.
        if (resp.status === undefined ? !c.resultado : (resp.status === 401 || resp.status === 403) && r.esperado !== undefined && resp.status !== r.esperado) motivoDaSessao = c.motivo
      }
      else if (c.origem === 'renovada') nota = ' (sessão renovada uma vez)'
    }
    let problema = ''
    if (motivoDaSessao) {
      daSessao.push(`${rotulo}: ${motivoDaSessao}`)
      problema = ''
    } else if (resp.status === undefined) problema = `${rotulo}: ${resp.erro || 'sem resposta'} — o ambiente de pé não respondeu`
    else if (resp.status >= 500) problema = `${rotulo}: devolveu ${resp.status}`
    else if (r.esperado !== undefined && resp.status !== r.esperado) {
      // 15/11 (avaliação de 14/11, sessão no modo ctrle): sem sessão a Api responde 401/403 a tudo; "esperava 422, veio 401" não é defeito do código
      // da fase, é prova que não deu para fazer. Vira AVISO, não vermelho; 5xx e conexão que cai seguem vermelhos (já saíram acima).
      if (semSessao && (resp.status === 401 || resp.status === 403)) aviso = `${rotulo}: não verificável sem sessão: ${semSessao} (veio ${resp.status}, esperava ${r.esperado})`
      else problema = `${rotulo}: esperava ${r.esperado}, veio ${resp.status}${semSessao ? ` (sem sessão de Api: ${semSessao})` : ''}`
    }
    if (problema) vermelhas.push(problema)
    if (aviso) avisos.push(aviso)
    linhas.push(`${problema ? '✗' : aviso ? '⚠' : '✓'} ${rotulo} → ${resp.status ?? 'sem resposta'}${r.esperado !== undefined ? ` (esperado ${r.esperado})` : ' (só não quebrou)'}${nota}`)
  }
  // Rota que falhou por código (5xx, status errado com a sessão aberta) mantém o vermelho como do dev, mesmo que outra tenha caído por sessão.
  const soDeAmbiente = !vermelhas.length && daSessao.length > 0
  if (soDeAmbiente) vermelhas.push(...daSessao)
  const cabeca = `${rotas.length} rota${rotas.length === 1 ? '' : 's'} chamada${rotas.length === 1 ? '' : 's'} no ambiente de pé${semSessao ? `; SEM sessão de Api (${semSessao}): as rotas foram chamadas sem autenticação` : ''}`
  // Defesa em profundidade: nenhum texto sai com o valor de um token, mesmo que um motivo o carregue por engano.
  const mascarar = (t: string) => tokens.reduce((x, tk) => (tk.length >= 4 ? x.split(tk).join('••••') : x), t)
  const todas = [...(avisos.length ? [`${avisos.length} rota${avisos.length === 1 ? '' : 's'} NÃO verificável${avisos.length === 1 ? '' : 'is'} (AVISO, não vermelho):`, ...avisos.map((v) => `  ${v}`)] : []), ...(vermelhas.length ? [`${vermelhas.length} de ${rotas.length} rota${rotas.length === 1 ? '' : 's'} com problema:`, ...vermelhas.map((v) => `  ${v}`)] : []), cabeca, ...linhas].map(mascarar)
  const motivoDeAmbiente = soDeAmbiente ? mascarar(`a sessão da Api do ambiente não serviu — ${curto(daSessao[0]!, 250)}`) : undefined
  return {
    resultado: { comando: COMANDO_DO_ENSAIO, codigo: vermelhas.length ? 1 : 0, linhas: todas.slice(-40).map((l) => curto(l)), ms: Date.now() - inicio, ...(motivoDeAmbiente ? { ambiente: motivoDeAmbiente } : {}) },
    ...(motivoDeAmbiente ? { ambiente: motivoDeAmbiente } : {}),
    linha: motivoDeAmbiente ? `ensaio de API: não rodou por ambiente — ${curto(motivoDeAmbiente, 200)} (não é falha do código da fase; o critério de API fica para a QA)` : vermelhas.length ? `ensaio de API: VERMELHO — ${mascarar(curto(vermelhas[0]!, 200))}` : `ensaio de API: verde — ${rotas.length} rota${rotas.length === 1 ? '' : 's'}, nenhuma quebrou${rotas.some((x) => x.esperado !== undefined) ? ' e os status esperados bateram' : ''}${avisos.length ? `; ${avisos.length} aviso${avisos.length === 1 ? '' : 's'} (não verificável sem sessão)` : ''}`,
    rotas: rotas.length,
    verde: vermelhas.length === 0
  }
}
