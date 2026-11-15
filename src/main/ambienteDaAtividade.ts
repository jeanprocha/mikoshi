/**
 * O ambiente da atividade (desenho "Ambiente por atividade", 15/11, etapa 1): o preview deixa de ser coisa que um agente chama e
 * passa a ser da PLATAFORMA. O projeto declara quais repositórios o ambiente cobre (`ambienteDaAtividade` no preview.json); a
 * plataforma sobe na primeira fase de código ok que toca um deles, reinicia sobre a árvore de trabalho a cada fase ok e na entrega
 * à QA, e derruba no fechamento. Techlead e Arquiteta não montam nada; `subir_preview` fica para o caso raro.
 *
 * Este módulo guarda só o que dá para testar sem subir nada: o estado em disco (`preview-ativo.json`, o arquivo que a web já lê), a
 * espera da prova de tela e o controlador do ciclo, que recebe `subir`/`derrubar` por injeção. `arquiteta.ts` liga o subidor de
 * verdade (`subirPreviewDaArvore`); o teste liga um falso. Depende só de `preview.ts` — `navegador.ts` importa daqui.
 */
import { readFileSync, renameSync, writeFileSync } from 'fs'
import { join } from 'path'
import { ehFaseDeCodigoOk } from './publicacaoNoAr'
import { citaOAmbiente, ehFaseDePublicacao } from './receitaDePublicacao'
import { previewDePe, raizDoPreview, type PreviewVivo } from './preview'

/** O mesmo nome que `navegador.ts` exporta como `ARQUIVO_PREVIEW_ATIVO` (a web e a ponte leem por ele). */
const ARQUIVO = 'preview-ativo.json'
const LOGIN = 'preview'

/** `encerrado`: derrubado de propósito (merge, conclusão, cancelamento). `caiu` é o que NÃO era para acontecer, com o motivo. */
export type EstadoDoAmbiente = 'subindo' | 'de-pe' | 'reiniciando' | 'caiu' | 'encerrado'

export type RegistroDoAmbiente = {
  url: string
  entrada: string
  login: string
  subidoEm: string
  repositorio?: string
  estado?: EstadoDoAmbiente
  /** Por que caiu (uma linha). */
  motivo?: string
  /** Quando o estado mudou (ISO). */
  em?: string
  /** A foto da árvore de cada repositório: repositório -> sha (ou ref da base, para o que a atividade não tocou). */
  foto?: Record<string, string>
  /** A foto do reinício feito na entrega à QA: é o código final que a QA prova (o veredito dela amarra a este sha). */
  entrega?: { em: string; foto: Record<string, string> }
  /** O pid da ponte que escreveu `subindo`/`reiniciando`: sem ele vivo, o estado é lixo de uma sessão que morreu no meio. */
  dono?: number
}

export function lerRegistroDoAmbiente(pasta: string): RegistroDoAmbiente | null {
  try {
    const r = JSON.parse(readFileSync(join(pasta, ARQUIVO), 'utf8')) as RegistroDoAmbiente
    return r && typeof r === 'object' ? r : null
  } catch {
    return null
  }
}

/** Mescla `parcial` no registro e grava por temporário + rename (a web lê o arquivo enquanto ele muda). `undefined` apaga o campo. */
export function gravarRegistroDoAmbiente(pasta: string, base: RegistroDoAmbiente, parcial: Partial<RegistroDoAmbiente>): RegistroDoAmbiente {
  const novo: Record<string, unknown> = { ...(lerRegistroDoAmbiente(pasta) ?? base), ...parcial }
  for (const [k, v] of Object.entries(novo)) if (v === undefined) delete novo[k]
  const alvo = join(pasta, ARQUIVO)
  const tmp = `${alvo}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(novo, null, 2) + '\n', 'utf8')
  renameSync(tmp, alvo)
  return novo as RegistroDoAmbiente
}

/** O registro de um preview recém de pé: a raiz (origem + base), a entrada de demonstração e a foto das árvores. */
function registroDePe(preview: PreviewVivo, repositorio: string | undefined, agora: string): Partial<RegistroDoAmbiente> {
  const u = new URL(preview.url)
  const base = preview.base.startsWith('/') ? preview.base : `/${preview.base}`
  return {
    url: `${u.origin}${base}`,
    entrada: preview.url,
    login: LOGIN,
    subidoEm: agora,
    ...(repositorio ? { repositorio } : {}),
    estado: 'de-pe',
    motivo: undefined,
    em: agora,
    foto: preview.refs,
    dono: undefined
  }
}

/** Gravação do que `subir_preview` (manual) e o ciclo automático fazem ao ficar de pé — um só lugar. */
export function gravarAmbienteDePe(pasta: string, preview: PreviewVivo, repositorio?: string, agora = new Date().toISOString()): RegistroDoAmbiente {
  return gravarRegistroDoAmbiente(pasta, { url: '', entrada: '', login: LOGIN, subidoEm: agora }, registroDePe(preview, repositorio, agora))
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Quem é coberto, e a espera da prova de tela

/** O repositório (da fase, ou os que a atividade tocou) está entre os que o ambiente cobre? */
export function faseTocaRepositorioCoberto(cobertos: readonly string[], repositorioDaFase: string | undefined, tocadosPelaAtividade: readonly string[]): boolean {
  if (!cobertos.length) return false
  if (repositorioDaFase) return cobertos.includes(repositorioDaFase)
  return tocadosPelaAtividade.some((r) => cobertos.includes(r))
}

/**
 * A fase que acabou de fechar ok dispara o ambiente? Só com o campo no preview.json, só fase de CÓDIGO (`ehFaseDeCodigoOk`: nada de
 * ambiente, documentação, só comentário, medição ou só teste) e só se tocou um repositório coberto. Fase sem `repositorio` num projeto de
 * pasta só vale como o repositório da pasta; num projeto com vários, pelos repositórios que a atividade já tocou.
 */
export function faseDisparaAmbiente(
  cobertos: readonly string[] | undefined,
  fase: Parameters<typeof ehFaseDeCodigoOk>[0] & { repositorio?: string },
  contexto: { multi: boolean; nomeDaPasta: string; tocadosPelaAtividade: readonly string[] }
): boolean {
  if (!cobertos?.length || !ehFaseDeCodigoOk(fase)) return false
  const daFase = fase.repositorio ?? (contexto.multi ? undefined : contexto.nomeDaPasta)
  return faseTocaRepositorioCoberto(cobertos, daFase, contexto.tocadosPelaAtividade)
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Etapa 3a (15/11): nos repositórios COBERTOS o ambiente da atividade é o lugar da prova. O plano não tem publicação na homologação
// nem build, a entrega à QA exige o ambiente de pé, a QA prova sempre nele e o veredito fica amarrado à foto. A publicação na
// homologação é DEPOIS do merge (etapa 3b); o legado (repositório não coberto, como o Ctrle) segue no teste05 antes da QA.

/** O que decide se um repositório é coberto: a lista do preview.json e como a fase diz o repositório (projeto de pasta só não grava o campo). */
export type CoberturaDoAmbiente = { cobertos: readonly string[]; multi: boolean; nomeDaPasta: string }

/** A fase (de código ou não) é de um repositório coberto? Fase sem `repositorio` num projeto de vários não se adivinha: não é coberta. */
export function faseEhDeRepositorioCoberto(fase: { repositorio?: string | null }, c: CoberturaDoAmbiente): boolean {
  const daFase = fase.repositorio ?? (c.multi ? undefined : c.nomeDaPasta)
  return !!daFase && c.cobertos.includes(daFase)
}

/**
 * As fases que a regra "o que está no ar" ainda vigia: tira as de repositório coberto (o código delas é provado no ambiente da atividade,
 * não numa publicação — `publicacaoDefasada` só enxerga o legado). A fase de ambiente nunca é tirada.
 */
export function fasesForaDoAmbiente<F extends { repositorio?: string | null; tipo?: string }>(fases: readonly F[], c: CoberturaDoAmbiente | null | undefined): F[] {
  if (!c?.cobertos.length) return [...fases]
  return fases.filter((f) => f.tipo === 'ambiente' || !faseEhDeRepositorioCoberto(f, c))
}

type AmbienteDaFicha = { publicacao?: { repositorios?: readonly string[] } }

/**
 * A recusa do plano: fase de PUBLICAÇÃO que cita um ambiente da ficha que serve repositório coberto. Nos cobertos a publicação na
 * homologação é depois do merge, pela plataforma, e a QA prova no ambiente da atividade — a fase (e o build dela) não existe no plano.
 * A publicação no teste05 (o legado) continua valendo: o ambiente citado só conta se `publicacao.repositorios` o liga a um coberto.
 * Devolve '' quando nada a recusar.
 */
export function recusaDePublicacaoDeRepositorioCoberto(
  fases: ReadonlyArray<{ numero?: number; nome?: string; tipo?: string; instrucao?: string }>,
  ambientes: Readonly<Record<string, AmbienteDaFicha | undefined>>,
  cobertos: readonly string[],
  primeiroNumero = 1
): string {
  if (!cobertos.length) return ''
  const linhas: string[] = []
  fases.forEach((f, i) => {
    if (!ehFaseDePublicacao({ nome: f.nome ?? '', instrucao: f.instrucao ?? '', tipo: f.tipo === 'ambiente' ? 'ambiente' : undefined })) return
    const texto = `${f.nome ?? ''}\n${f.instrucao ?? ''}`
    for (const [nome, amb] of Object.entries(ambientes)) {
      const servidos = (amb?.publicacao?.repositorios ?? []).filter((r) => cobertos.includes(r))
      if (!servidos.length || !citaOAmbiente(texto, nome)) continue
      linhas.push(`- fase ${f.numero ?? primeiroNumero + i} ("${f.nome ?? ''}") publica em "${nome}", que serve ${servidos.join(', ')}`)
    }
  })
  if (!linhas.length) return ''
  return (
    `a publicação na homologação é depois do merge, pela plataforma; a QA prova no ambiente da atividade. ${linhas.length === 1 ? 'Esta fase de publicação' : 'Estas fases de publicação'} (e o build delas) não existem no plano de repositório coberto pelo ambiente da atividade (${cobertos.join(', ')}):\n${linhas.join('\n')}\n` +
    'Tire a fase de publicação e a de build. O legado (repositório fora do ambiente, como o Ctrle) segue com a fase de publicação no teste05 antes da QA.'
  )
}

export type SituacaoDoAmbienteNaEntrega = { coberta: false } | { coberta: true; dePe: true; url: string } | { coberta: true; dePe: false; motivo: string }

/**
 * A entrega à QA numa atividade que toca repositório coberto exige o ambiente de pé no código final (a etapa 1 reinicia na entrega e grava a
 * foto). Pura sobre o registro, o processo e o "ainda montando" (quem chama já esperou a montagem acabar).
 */
export function situacaoDoAmbienteNaEntrega(registro: RegistroDoAmbiente | null, processoVivo: boolean, coberta: boolean): SituacaoDoAmbienteNaEntrega {
  if (!coberta) return { coberta: false }
  const como = 'a plataforma o sobe na primeira fase de código ok e o reinicia a cada fase; se ele caiu, chame subir_preview (reinicia sobre o código atual) e entregue de novo'
  if (!registro || !registro.estado) return { coberta: true, dePe: false, motivo: `o ambiente da atividade nunca subiu (nenhuma fase de código ok subiu o ambiente): ${como}.` }
  if (registro.estado !== 'de-pe') {
    const por = registro.estado === 'caiu' ? `caiu${registro.motivo ? ` (${registro.motivo})` : ''}` : registro.estado === 'encerrado' ? 'foi encerrado' : `está "${registro.estado}"`
    return { coberta: true, dePe: false, motivo: `o ambiente da atividade ${por}, e a QA prova nele: ${como}.` }
  }
  if (!processoVivo) return { coberta: true, dePe: false, motivo: `o registro diz que o ambiente da atividade está de pé, mas o processo não responde: ${como}.` }
  return { coberta: true, dePe: true, url: registro.url }
}

/**
 * Quais critérios provam no ambiente. Critério atendido por fase de código de repositório coberto (e por nenhuma de repositório do legado)
 * prova no ambiente; o do legado prova no teste05, como sempre; o atendido pelos dois não é recusado (cada lado prova onde está).
 * Sem fase que o atenda, vale o que a atividade inteira é: só código coberto = ambiente.
 */
export function criteriosDoAmbiente(
  fases: ReadonlyArray<{ atende?: readonly string[]; repositorio?: string | null; tipo?: string; documentacao?: boolean; medicao?: boolean; so_comentario?: boolean }>,
  ids: readonly string[],
  c: CoberturaDoAmbiente
): Set<string> {
  const deCodigo = fases.filter((f) => f.tipo !== 'ambiente' && !f.documentacao && !f.medicao && !f.so_comentario && f.repositorio !== 'projeto')
  const cobertas = deCodigo.filter((f) => faseEhDeRepositorioCoberto(f, c))
  const doLegado = deCodigo.filter((f) => !faseEhDeRepositorioCoberto(f, c))
  const saida = new Set<string>()
  for (const id of ids) {
    const chave = id.trim().toUpperCase()
    const atendem = (lista: typeof deCodigo): boolean => lista.some((f) => (f.atende ?? []).some((x) => x.trim().toUpperCase() === chave))
    const porCoberta = atendem(cobertas)
    const porLegado = atendem(doLegado)
    if (porCoberta && !porLegado) saida.add(id)
    else if (!porCoberta && !porLegado && cobertas.length > 0 && doLegado.length === 0) saida.add(id)
  }
  return saida
}

/** A foto do ambiente em que a prova da QA foi feita: o reinício da entrega (o código final) ou, sem ele, a foto de agora. */
export function fotoDaProva(registro: RegistroDoAmbiente | null): { foto: Record<string, string>; em: string } | null {
  const foto = registro?.entrega?.foto ?? registro?.foto
  if (!registro || !foto || !Object.keys(foto).length) return null
  return { foto, em: registro.entrega?.em ?? registro.em ?? registro.subidoEm }
}

/** A foto de agora é a da prova, nos repositórios cobertos? (`null` quando falta um dos lados: não dá para dizer.) */
export function fotoIgualNosCobertos(daProva: Record<string, string>, deAgora: Record<string, string> | undefined, cobertos: readonly string[]): boolean | null {
  if (!deAgora) return null
  const chaves = cobertos.filter((r) => r in daProva || r in deAgora)
  if (!chaves.length) return null
  return chaves.every((r) => daProva[r] !== undefined && daProva[r] === deAgora[r])
}

/**
 * O veredito da QA aprovou, e depois dele uma fase de código de repositório coberto ficou ok: as provas dos critérios que ela atende deixam de
 * valer (a prova foi feita no código de antes). Fase com `atende` ausente vale para todos os critérios de tela/API do veredito. Devolve os ids a
 * provar de novo, na ordem do veredito; vazio = nada a cobrar. Se a foto do ambiente de agora é igual à da prova, o código não mudou de fato
 * (fase "ok" sem diff no repositório coberto) e nada é cobrado.
 */
export function provasInvalidadasPelaMudanca(args: {
  qa: { em: string; criterios: ReadonlyArray<{ id: string; resultado: string }>; ambiente?: { foto: Record<string, string> } } | null
  fases: ReadonlyArray<FaseDoCiclo>
  cobertura: CoberturaDoAmbiente
  /** Os critérios que se provam por código (o veredito não os tem como prova de tela/API). */
  idsDeCodigo?: readonly string[]
  registro: RegistroDoAmbiente | null
}): { ids: string[]; fases: number[] } {
  const { qa, fases, cobertura, registro } = args
  if (!qa) return { ids: [], fases: [] }
  const t = Date.parse(qa.em)
  if (Number.isNaN(t)) return { ids: [], fases: [] }
  const depois = fases.filter((f) => ehFaseDeCodigoOk(f) && faseEhDeRepositorioCoberto(f, cobertura) && !!f.concluidaEmIso && Date.parse(f.concluidaEmIso) > t)
  if (!depois.length) return { ids: [], fases: [] }
  if (qa.ambiente?.foto && registro?.estado === 'de-pe' && registro.foto && fotoIgualNosCobertos(qa.ambiente.foto, registro.foto, cobertura.cobertos) === true) return { ids: [], fases: [] }
  const deCodigo = new Set((args.idsDeCodigo ?? []).map((x) => x.toUpperCase()))
  const provados = qa.criterios.filter((c) => c.resultado === 'passou' && !deCodigo.has(c.id.toUpperCase())).map((c) => c.id)
  const atingidos = new Set<string>()
  for (const f of depois) {
    // `atende` ausente = a fase não disse o que atinge (a de correção do review, por exemplo): vale para todos; `[]` é "nada" (infraestrutura).
    if (f.atende === undefined) for (const id of provados) atingidos.add(id.toUpperCase())
    else for (const id of f.atende) atingidos.add(id.trim().toUpperCase())
  }
  return { ids: provados.filter((id) => atingidos.has(id.toUpperCase())), fases: depois.map((f) => f.numero) }
}

type FaseDoCiclo = Parameters<typeof ehFaseDeCodigoOk>[0] & { atende?: readonly string[] }

/** `host:porta/prefixo/` do ambiente de pé, no formato de `hostPermitido` — nunca a porta inteira da plataforma. Sem preview de pé, nada. */
export function hostsDoAmbienteDePe(pastaDaAtividade: string): string[] {
  try {
    const p = previewDePe(pastaDaAtividade)
    if (!p) return []
    const u = new URL(p.url)
    const porta = u.port || (u.protocol === 'https:' ? '443' : '80')
    return [`${u.hostname}:${porta}${p.base.startsWith('/') ? p.base : `/${p.base}`}`]
  } catch {
    return []
  }
}

function pidVivo(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** O ambiente está no meio de subir ou reiniciar (e quem o está montando ainda vive)? */
export function ambienteEmMontagem(pastaDaAtividade: string): RegistroDoAmbiente | null {
  const r = lerRegistroDoAmbiente(pastaDaAtividade)
  if (!r || (r.estado !== 'subindo' && r.estado !== 'reiniciando')) return null
  if (typeof r.dono === 'number' && !pidVivo(r.dono)) return null
  return r
}

export const ESPERA_DO_AMBIENTE_MS = 150_000

/**
 * 15/11: a prova de tela que chega no meio de um reinício espera ele ficar de pé, em vez de recusar como "preview velho" — o reinício
 * é da plataforma, a QA não tem como acertar o momento. Devolve `esperou` (havia montagem) e `esgotou` (passou do teto e ainda monta).
 * Só vale esperar quando o preview é o alvo da chamada; quem chama confere isso antes (`aguardarAmbienteDaUrl`, em navegador.ts).
 */
export async function esperarAmbiente(
  pastaDaAtividade: string,
  opcoes: { tetoMs?: number; passoMs?: number; dormir?: (ms: number) => Promise<void> } = {}
): Promise<{ esperou: boolean; esgotou: boolean; estado: EstadoDoAmbiente | null }> {
  const teto = opcoes.tetoMs ?? ESPERA_DO_AMBIENTE_MS
  const passo = opcoes.passoMs ?? 500
  const dormir = opcoes.dormir ?? ((ms: number) => new Promise<void>((ok) => setTimeout(ok, ms)))
  let esperou = false
  let gasto = 0
  while (ambienteEmMontagem(pastaDaAtividade)) {
    if (gasto >= teto) return { esperou, esgotou: true, estado: lerRegistroDoAmbiente(pastaDaAtividade)?.estado ?? null }
    esperou = true
    await dormir(passo)
    gasto += passo
  }
  return { esperou, esgotou: false, estado: lerRegistroDoAmbiente(pastaDaAtividade)?.estado ?? null }
}

// ---------------------------------------------------------------------------------------------------------------------------------
// O controlador do ciclo

export type ResultadoDaSubida = { ok: true; preview: PreviewVivo; origens: string[]; reiniciado: boolean; repositorio?: string } | { ok: false; motivo: string }

export type AlvoDoAmbiente = { pasta: string; slug: string }

export type DepsDoAmbiente<A extends AlvoDoAmbiente> = {
  /** Sobe (ou reinicia) sobre a árvore de trabalho — nunca lança (o controlador também aguenta se lançar). */
  subir: (alvo: A) => Promise<ResultadoDaSubida>
  derrubar: (pasta: string) => Promise<unknown>
  agora?: () => Date
}

type Ciclo<A> = { alvo: A; andamento: Promise<ResultadoDaSubida>; denovo: boolean; entrega: boolean; daFase: boolean; fechado: boolean }

const curto = (t: string, n = 300) => (t.length > n ? `${t.slice(0, n - 1)}…` : t)

/**
 * Um ciclo por atividade, em segundo plano. Pedido que chega com um ciclo em andamento NÃO empilha: marca "reiniciar de novo ao
 * terminar" (uma vez só, qualquer número de pedidos) e o ciclo roda mais uma volta sobre a árvore de então. O estado em disco fica
 * `reiniciando` entre as voltas, para a prova de tela não ver um "de pé" que já nasceu velho.
 */
export function criarAmbienteDaAtividade<A extends AlvoDoAmbiente>(deps: DepsDoAmbiente<A>) {
  const ciclos = new Map<string, Ciclo<A>>()
  const agora = () => (deps.agora?.() ?? new Date()).toISOString()
  const base = (alvo: A): RegistroDoAmbiente => {
    const raiz = raizDoPreview(alvo.slug)
    return { url: raiz, entrada: raiz, login: LOGIN, subidoEm: agora() }
  }

  /** `subindo` na primeira vez; `reiniciando` quando já houve ambiente nesta atividade (de pé, caído ou derrubado — a foto é nova de qualquer jeito). */
  function marcarMontagem(alvo: A): void {
    const antes = lerRegistroDoAmbiente(alvo.pasta)
    const estado: EstadoDoAmbiente = antes?.estado === 'de-pe' || antes?.estado === 'reiniciando' ? 'reiniciando' : 'subindo'
    gravarRegistroDoAmbiente(alvo.pasta, base(alvo), { estado, em: agora(), motivo: undefined, dono: process.pid })
  }

  async function volta(c: Ciclo<A>): Promise<ResultadoDaSubida> {
    let ultimo: ResultadoDaSubida = { ok: false, motivo: 'não rodou' }
    do {
      const daEntrega = c.entrega
      const daFase = c.daFase
      c.entrega = false
      c.daFase = false
      c.denovo = false
      try {
        ultimo = await deps.subir(c.alvo)
      } catch (err) {
        ultimo = { ok: false, motivo: `erro ao subir o ambiente: ${String(err)}` }
      }
      if (c.fechado) break
      if (c.denovo) {
        // Chegou mais um pedido durante a volta: a foto que acabou de subir já nasceu velha. Fica `reiniciando` e roda de novo.
        marcarMontagem(c.alvo)
        continue
      }
      try {
        if (ultimo.ok) {
          const t = agora()
          gravarRegistroDoAmbiente(c.alvo.pasta, base(c.alvo), {
            ...registroDePe(ultimo.preview, ultimo.repositorio, t),
            // A foto da entrega é o código que a QA prova; uma fase que mexe no código depois dela a invalida.
            ...(daEntrega ? { entrega: { em: t, foto: ultimo.preview.refs } } : daFase ? { entrega: undefined } : {})
          })
        } else {
          gravarRegistroDoAmbiente(c.alvo.pasta, base(c.alvo), { estado: 'caiu', motivo: curto(ultimo.motivo), em: agora(), dono: undefined })
        }
      } catch {
        // o registro é rastro: não derruba o ciclo
      }
    } while (c.denovo)
    return ultimo
  }

  function disparar(alvo: A, daEntrega: boolean, daFase = false): Promise<ResultadoDaSubida> {
    const em = ciclos.get(alvo.pasta)
    if (em) {
      em.alvo = alvo
      em.denovo = true
      if (daEntrega) em.entrega = true
      if (daFase) em.daFase = true
      return em.andamento
    }
    const c: Ciclo<A> = { alvo, andamento: Promise.resolve({ ok: false, motivo: '' }), denovo: false, entrega: daEntrega, daFase, fechado: false }
    ciclos.set(alvo.pasta, c)
    try {
      marcarMontagem(alvo)
    } catch {
      // sem pasta gravável o ciclo roda mesmo assim; quem falha é o registro
    }
    c.andamento = volta(c).finally(() => {
      if (ciclos.get(alvo.pasta) === c) ciclos.delete(alvo.pasta)
    })
    return c.andamento
  }

  return {
    /** Fase de código ok num repositório coberto: sobe (a primeira) ou reinicia, em segundo plano. */
    aoFaseDeCodigoOk(alvo: A): void {
      void disparar(alvo, false, true)
    },
    /** Entrega à QA: reinicia no código final e grava a foto dele em `entrega`. */
    aoEntregarParaQa(alvo: A): void {
      void disparar(alvo, true)
    },
    /**
     * 15/11 (etapa 2): a verificação da fase reinicia o ambiente sobre o código que o dev acabou de escrever, ANTES do julgamento, para o ensaio
     * de API ter o que chamar; espera terminar e devolve o resultado. Conta como "fase mexeu no código" (a foto da entrega deixa de valer).
     */
    reiniciarDaFase(alvo: A): Promise<ResultadoDaSubida> {
      return disparar(alvo, false, true)
    },
    /** `subir_preview` (o caso raro): pelo mesmo ciclo, para não haver dois subidores; espera terminar e devolve o resultado. */
    subirAgora(alvo: A): Promise<ResultadoDaSubida> {
      return disparar(alvo, false)
    },
    emAndamento(pasta: string): boolean {
      return ciclos.has(pasta)
    },
    /** Merge, conclusão, cancelamento: o que está subindo termina e cai junto (a pasta vai para o backlog em seguida). */
    async fechar(pasta: string): Promise<void> {
      const c = ciclos.get(pasta)
      if (c) {
        c.fechado = true
        c.denovo = false
        await c.andamento.catch(() => {})
      }
      // Só marca `encerrado` onde houve ambiente com estado (projeto sem o campo e sem `subir_preview` fica como sempre foi).
      const tinha = lerRegistroDoAmbiente(pasta)?.estado !== undefined
      try {
        await deps.derrubar(pasta)
      } catch {
        // cai no vigia da ponte
      }
      if (tinha) {
        try {
          gravarRegistroDoAmbiente(pasta, { url: '', entrada: '', login: LOGIN, subidoEm: agora() }, { estado: 'encerrado', em: agora(), motivo: undefined, dono: undefined })
        } catch {
          // rastro
        }
      }
    }
  }
}

export type AmbienteDaAtividade<A extends AlvoDoAmbiente = AlvoDoAmbiente> = ReturnType<typeof criarAmbienteDaAtividade<A>>
