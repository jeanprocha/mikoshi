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
import { dispensaDaFichaDoPlano } from './escritasNaVps'
import { ehFaseDeCodigoOk } from './publicacaoNoAr'
import { ehDocumentacao } from './agentes/documentacao'
import { citaOAmbiente, ehFaseDePublicacao } from './receitaDePublicacao'
import { previewDePe, raizDoPreview, type PreviewVivo } from './preview'
import { classificarFalhaDeSubida, registrarFalhaDoAmbienteDoProjeto, registrarSubidaDoAmbienteDoProjeto, saidaDaFalhaDoAmbiente, type AmbienteDoProjetoFora, type FalhaDeSubida } from './ambienteDoProjeto'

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
  /**
   * 15/11 (Onda 0): a atividade já teve um ambiente de pé (com o banco montado). Sem isto a subida é a PRIMEIRA — teto de 12 min em vez de 6, e o
   * ensaio da fase adia na hora em vez de esperar 180 s por um banco que leva 5 min. Some quando o ambiente é derrubado de vez (a cópia do banco vai junto).
   */
  jaFicouDePe?: boolean
  /**
   * 20/11: a hora da ÚLTIMA vez que o ambiente ficou de pé nesta atividade (gravada onde a subida dá certo). É a medida que separa "o código desta fase derrubou o
   * ambiente" (ele já esteve de pé e agora não sobe) de "o ambiente nunca serviu" (pré-aquecimento que falhou): `subidoEm` é reescrito a cada tentativa, não serve.
   */
  ultimaVezDePe?: string
  /**
   * 28/11: o que a classificação da falha disse (só no estado `caiu`; some quando o ambiente volta a subir). Sem isto, `entregar_para_qa` e o cartão do merge só
   * tinham o texto cortado e mandavam repetir `subir_preview` num ambiente que NUNCA tinha subido (a imagem do contêiner sem `composer`, 4 atividades da semana de
   * 22 a 27/11). Registro antigo sem o campo segue valendo: quem lê classifica o `motivo`.
   */
  falha?: FalhaDeSubida
  /**
   * 29/11 (rodada de teste 18): a hora da última subida que REFEZ a cópia do banco (`copia_nova`). A recusa do veredito da QA diz com ela o fato da rodada: a cópia
   * ainda não foi refeita, ou foi refeita a tal hora. Nasceu de cinco cópias de ~6 min numa atividade só, quatro delas sem servir à prova.
   */
  copiaRefeitaEm?: string
}

/** A cópia do banco foi refeita depois de `desde` (a abertura da rodada da QA)? Sem um dos dois lados a resposta é não. */
export function copiaRefeitaDesde(r: RegistroDoAmbiente | null | undefined, desde: string | undefined): boolean {
  return !!r?.copiaRefeitaEm && !!desde && r.copiaRefeitaEm >= desde
}

/** O ambiente já esteve de pé nesta atividade? O registro de antes do campo (`de-pe` sem ele) conta como sim. */
export function ambienteJaFicouDePe(r: RegistroDoAmbiente | null | undefined): boolean {
  return r?.jaFicouDePe === true || r?.estado === 'de-pe'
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
    dono: undefined,
    jaFicouDePe: true,
    ultimaVezDePe: agora,
    falha: undefined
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

/**
 * 15/11 (rodada 6, achado 9): a fase com a lista de arquivos que ELA mudou desde que começou (foto de antes × a de agora) somada à gravada nas
 * voltas anteriores. `mudados` `null` (sem foto): a fase como está. Lista vazia nos dois lados continua sendo "não mexeu".
 */
export function faseComOsArquivosDaFaseInteira<F extends { arquivosTocados?: string[] }>(fase: F, mudados: readonly string[] | null): F {
  if (!mudados) return fase
  return { ...fase, arquivosTocados: [...new Set([...(fase.arquivosTocados ?? []), ...mudados])] }
}

/**
 * 15/11 (rodada 3 da REIN, item 3): por que a fase NÃO dispara o ambiente, ou `null` se dispara. São dois motivos, e o texto único antigo
 * ("não é de código num repositório que o ambiente cobre") saiu para a fase 3 da Api, coberta, numa volta em que o dev só escreveu o teste:
 * o repositório era coberto, o que faltava era código.
 */
export function motivoDeNaoDispararAmbiente(
  cobertos: readonly string[] | undefined,
  fase: Parameters<typeof ehFaseDeCodigoOk>[0] & { repositorio?: string },
  contexto: { multi: boolean; nomeDaPasta: string; tocadosPelaAtividade: readonly string[] }
): string | null {
  if (faseDisparaAmbiente(cobertos, fase, contexto)) return null
  const daFase = fase.repositorio ?? (contexto.multi ? undefined : contexto.nomeDaPasta)
  if (cobertos?.length && faseTocaRepositorioCoberto(cobertos, daFase, contexto.tocadosPelaAtividade)) {
    return 'esta volta só mexeu em teste (ou não mudou código): sem ensaio'
  }
  return 'fase de repositório que o ambiente não cobre: sem ensaio'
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
 * 16/11 (rodada 9, item 7): o ambiente da atividade só vale a pena quando alguém o USA. Numa atividade de documentação da REIN (uma fase
 * `documentacao: true` na Ctrle7Api, sem QA) o pré-aquecimento do ok do plano montou a cópia do banco (6 min de dump numa VPS de 2 CPUs), a
 * montagem do cartão do merge o derrubou e o refez do zero (mais 7 min), e o cartão só saiu 10 min depois do merge pronto. Quem usa: uma fase de
 * repositório coberto que não seja documentação nem só comentário; uma fase de ambiente; ou QA exigida com critério provado por tela ou API.
 * Sem nenhuma fase também não há quem use.
 *
 * 16/11 (atividade real só da Api, `feat/api-por-base`): a Api é repositório COBERTO, então "fase de código na Api" bastava para o ambiente subir
 * (pré-aquecimento às 21:31Z), e o cartão do merge ainda esperou 10 min (00:39Z a 00:49Z) a subida do preview do Web, com o banco refeito do zero —
 * numa atividade com QA dispensada e todos os critérios `provaPor: codigo`, que ninguém abriria. Com `uso` (o dado extra, passado por quem sabe
 * ler a SPEC e o preview.json) a fase de repositório coberto só conta como uso se (a) algum critério é de tela ou API, ou (b) a fase é do repositório
 * que o preview mostra em tela (`repositorioDoPreview`, o do preview.json), ou (c) o comoProvar dela traz rotas de `ensaio:`/`depois:` (o ensaio
 * de API da verificação usa o ambiente). Dado faltando (SPEC ilegível, preview sem repositório) mantém o "usa" de sempre; fase sem comoProvar é fase sem rota de ensaio.
 */
export function ambienteTemQuemUse(args: {
  fases: ReadonlyArray<{ tipo?: string; documentacao?: boolean; so_comentario?: boolean; repositorio?: string | null; comRotasDeEnsaio?: boolean }>
  cobertura: CoberturaDoAmbiente | null
  qaExigida: boolean
  provaPorDosCriterios: readonly string[]
  uso?: { criteriosConhecidos: boolean; repositorioDoPreview?: string | null }
}): { usa: true } | { usa: false; motivo: string } {
  if (args.fases.some((f) => f.tipo === 'ambiente')) return { usa: true }
  if (args.qaExigida && args.provaPorDosCriterios.some((p) => p === 'tela' || p === 'api')) return { usa: true }
  const fasesDeCodigoCobertas = args.cobertura ? args.fases.filter((f) => !f.documentacao && !f.so_comentario && faseEhDeRepositorioCoberto(f, args.cobertura!)) : []
  if (fasesDeCodigoCobertas.length) {
    const uso = args.uso
    const dadoCompleto = !!uso && uso.criteriosConhecidos && !!uso.repositorioDoPreview
    if (!dadoCompleto) return { usa: true }
    const doPreview = uso!.repositorioDoPreview!
    const alguemUsa =
      args.qaExigida ||
      args.provaPorDosCriterios.some((p) => p === 'tela' || p === 'api') ||
      fasesDeCodigoCobertas.some((f) => f.comRotasDeEnsaio === true || f.repositorio === doPreview || (!f.repositorio && !args.cobertura!.multi && args.cobertura!.nomeDaPasta === doPreview))
    if (alguemUsa) return { usa: true }
    return { usa: false, motivo: `sem ambiente: a QA está dispensada, nenhum critério é provado por tela e nenhuma fase mexeu em ${doPreview} nem pede ensaio de API` }
  }
  const soTexto = args.fases.length === 0 || args.fases.every((f) => f.documentacao === true || f.so_comentario === true)
  return { usa: false, motivo: soTexto ? 'sem ambiente: a atividade só muda documentação' : 'sem ambiente: nenhuma fase, ensaio nem prova de tela da atividade o usa' }
}

/** A parada que a PRÓPRIA plataforma pediu (reinício, fechamento) não é falha do ambiente: o motivo diz isso, em vez de "o comando saiu (código -1)". */
export function motivoDaQueda(motivo: string): { motivo: string; paradaPelaPlataforma: boolean } {
  const parada = /pedido de parar/i.test(motivo)
  return parada ? { motivo: `parada pedida pela plataforma (não é falha do ambiente): ${motivo}`, paradaPelaPlataforma: true } : { motivo, paradaPelaPlataforma: false }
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
 * foto dele). Pura sobre o registro, o processo e o "ainda montando" (quem chama já esperou a montagem acabar).
 *
 * 28/11 (semana de 22 a 27/11 da REIN): a frase dizia "caiu" de um ambiente que nunca subiu e mandava "chamar subir_preview" mesmo quando a causa era a imagem do
 * contêiner sem `composer`: o techlead repetia a subida duas vezes, recebia a mesma falha e só então pedia a triagem. Agora (a) "não subiu" quando o ambiente nunca
 * ficou de pé nesta atividade e "caiu" só quando já esteve; (b) com causa do ambiente, a frase termina na saída da recusa do projeto (`saidaDaFalhaDoAmbiente`: de quem
 * é, se repetir adianta, pedir_triagem). `memoriaDoProjeto` é o registro do projeto (`ambienteDoProjetoFora`), para a saída dizer há quanto tempo; opcional.
 */
export function situacaoDoAmbienteNaEntrega(registro: RegistroDoAmbiente | null, processoVivo: boolean, coberta: boolean, memoriaDoProjeto: AmbienteDoProjetoFora | null = null): SituacaoDoAmbienteNaEntrega {
  if (!coberta) return { coberta: false }
  const jaEsteve = ambienteJaFicouDePe(registro)
  const como = jaEsteve
    ? 'a plataforma o sobe na primeira fase de código ok e o reinicia a cada fase; se ele caiu, chame subir_preview (reinicia sobre o código atual) e entregue de novo'
    : 'a plataforma o sobe na primeira fase de código ok e o reinicia a cada fase; se ele não subiu, chame subir_preview (sobe sobre o código atual) e entregue de novo'
  if (!registro || !registro.estado) return { coberta: true, dePe: false, motivo: `o ambiente da atividade nunca subiu (nenhuma fase de código ok subiu o ambiente): ${como}.` }
  if (registro.estado !== 'de-pe') {
    if (registro.estado === 'caiu') {
      const falha = registro.falha ?? (registro.motivo ? classificarFalhaDeSubida(registro.motivo) : null)
      const verbo = jaEsteve ? 'caiu' : 'não subiu'
      const quadro = `o ambiente da atividade ${verbo}${registro.motivo ? ` (${registro.motivo})` : ''}, e a QA prova nele`
      if (falha?.doAmbiente) return { coberta: true, dePe: false, motivo: `${quadro}: ${saidaDaFalhaDoAmbiente(falha, memoriaDoProjeto)}` }
      return { coberta: true, dePe: false, motivo: `${quadro}: ${como}.` }
    }
    const por = registro.estado === 'encerrado' ? 'foi encerrado' : `está "${registro.estado}"`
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
// Etapa 3b (15/11): a publicação na homologação DEPOIS do merge, a partir da base mergeada, num clique só. O ok do merge cobre a publicação
// (o cartão a lista); a volta do teste05 à base segue com a autorização de hoje; ambiente com "prod" no nome pede cartão sempre. Regras puras:
// quem executa é `concluir_atividade` (arquiteta.ts), pelo mesmo `publicarNoAmbienteComOk` de sempre.

/** O que autoriza uma publicação sem cartão: o ok do plano (04/11), o ok do merge (3b) ou nada (pergunta ao Jean). */
export type OrigemDaAutorizacao = 'plano' | 'merge'

const ESTADOS_ANTES_DO_OK_DO_PLANO = ['recebida', 'spec', 'plano', 'aguardando-ok']

/**
 * A publicação dispensa o cartão? Só em ambiente de teste marcado na ficha (`publicaNoOkDoPlano`), nunca com "prod" no nome (a ficha já o
 * ignora; aqui a régua é repetida de propósito). `aposOMerge` só o `concluir_atividade` passa, para a publicação da homologação: a volta do
 * teste05 NÃO passa e fica com a regra de hoje (ok do plano, ou cartão próprio quando a ficha não marca).
 */
export function origemDaAutorizacaoDaPublicacao(args: { publicaNoOkDoPlano: boolean; ambiente: string; temAtividade: boolean; estado?: string; aposOMerge?: boolean }): OrigemDaAutorizacao | null {
  // A parte da FICHA é a regra única de `dispensaDaFichaDoPlano` (a VPS a usa com a ficha dela, B4); o ESTADO da atividade é só daqui.
  const daFicha = args.temAtividade ? dispensaDaFichaDoPlano({ publicaNoOkDoPlano: args.publicaNoOkDoPlano, ambiente: args.ambiente, aposOMerge: args.aposOMerge }) : null
  if (!daFicha) return null
  if (daFicha === 'merge') return 'merge'
  return ESTADOS_ANTES_DO_OK_DO_PLANO.includes(args.estado ?? '') ? null : 'plano'
}

/**
 * 15/11 (avaliação de 14/11, etapa 3c): o que o cartão do merge diz sobre a VOLTA do ambiente de teste à base. Desde a 3b o cartão dizia
 * sempre "peço o seu Executar", mas com `publicaNoOkDoPlano` na ficha a volta roda sem cartão, pelo ok do plano (decisão do Jean: a volta
 * fica fora do clique do merge). A regra é a de `origemDaAutorizacaoDaPublicacao` sem `aposOMerge`. Pura.
 */
export function textoDaVoltaDoTeste(args: { nome: string; base: string; publicaNoOkDoPlano: boolean; ambiente: string }): string {
  const cmd = `(\`git fetch\` e \`git checkout -B ${args.base} origin/${args.base}\`)`
  const pelaFicha = origemDaAutorizacaoDaPublicacao({ publicaNoOkDoPlano: args.publicaNoOkDoPlano, ambiente: args.ambiente, temAtividade: true, estado: 'executando' }) === 'plano'
  return pelaFicha
    ? `Depois do merge de ${args.nome}, a volta do \`${args.ambiente}\` para a \`${args.base}\` ${cmd} roda pelo ok do plano, sem novo cartão, e confiro o commit lá.`
    : `Depois do merge de ${args.nome}, peço o seu "Executar" para voltar o \`${args.ambiente}\` para a \`${args.base}\` ${cmd} e confiro o commit lá.`
}

export type RepositorioMergeado = {
  repositorio: string
  base: string
  sha: string
  /** 16/11 (rodada 9, item 8): os arquivos que o merge muda neste repositório (o diff da branch contra a base). Ausente = não sei: o repositório é publicado como antes. */
  arquivos?: readonly string[]
}
export type PublicacaoDaHomologacao = { ambiente: string; repositorios: RepositorioMergeado[] }

type PassoDaFicha = ({ tipo: 'comando'; comando: string } | { tipo: 'enviar'; origem: string; destino: string }) & { repositorio?: string }
type ConferenciaDaFicha = { comando?: string; url?: string; esperado_texto?: string; esperado_status?: number; esperado_vazio?: boolean; repositorio?: string }
export type FichaDaPublicacaoPosMerge = {
  publicaNoOkDoPlano?: boolean
  publicacao?: { repositorios?: readonly string[]; build?: Readonly<Record<string, string>>; aposMerge?: { passos: PassoDaFicha[]; conferir: ConferenciaDaFicha[]; voltar?: PassoDaFicha[] } }
}

/**
 * 16/11 (rodada 9, item 8): o merge deste repositório precisa de publicação? O cartão de uma atividade só de documentação (3 arquivos em `docs/`) prometia
 * "4 envio(s), 11 comando(s) de troca" na homologação da Api: nenhum desses caminhos é origem de um passo `enviar` da receita (`app`, `routes`, `config`,
 * `database`). A regra é pelo CAMINHO, sem lista de extensões: com passo de build, qualquer arquivo fora de documentação (`ehDocumentacao`) publica, porque
 * o build depende do código todo; sem build, só o arquivo dentro de uma origem enviada publica. Devolve o porquê de NÃO publicar, ou `null` (publica).
 * Sem a lista de arquivos (não sei o que o merge muda) ou sem receita `aposMerge`, publica como antes: a plataforma não adivinha para menos.
 */
export function motivoDeNaoPublicarORepositorio(m: RepositorioMergeado, ficha: FichaDaPublicacaoPosMerge | undefined): { porque: string; soDocumentacao: boolean } | null {
  const arquivos = m.arquivos?.map((a) => a.replace(/\\/g, '/').replace(/^\.\//, ''))
  const decl = ficha?.publicacao?.aposMerge
  if (!arquivos?.length || !decl) return null
  const origens = decl.passos
    .filter((x): x is Extract<PassoDaFicha, { tipo: 'enviar' }> => x.tipo === 'enviar' && (!x.repositorio || x.repositorio === m.repositorio))
    .map((x) => x.origem.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '').replace(new RegExp(`^${m.repositorio}/`), ''))
  const temBuild = !!ficha?.publicacao?.build?.[m.repositorio]
  const publica = temBuild
    ? arquivos.some((f) => !ehDocumentacao(f))
    : arquivos.some((f) => origens.some((o) => f === o || f.startsWith(`${o}/`)))
  if (publica) return null
  const soDocumentacao = arquivos.every((f) => ehDocumentacao(f))
  const lista = arquivos.slice(0, 3).join(', ') + (arquivos.length > 3 ? ` e mais ${arquivos.length - 3}` : '')
  return {
    soDocumentacao,
    porque: soDocumentacao
      ? `o merge só muda documentação (${lista})`
      : temBuild
        ? `o merge só muda documentação (${lista}) e o build dele não dispararia`
        : `o merge não toca nada que a receita envia (${origens.join(', ') || 'sem passo de envio'}): ${lista}`
  }
}

/** Os repositórios que a receita NÃO publica neste merge, com o porquê (o cartão diz "nada a publicar" ou qual ficou de fora). */
export function publicacoesDispensadasDoMerge(
  mergeados: readonly RepositorioMergeado[],
  cobertos: readonly string[],
  ambientes: Readonly<Record<string, FichaDaPublicacaoPosMerge | undefined>>
): Array<{ repositorio: string; ambiente: string; porque: string; soDocumentacao: boolean }> {
  const saida: Array<{ repositorio: string; ambiente: string; porque: string; soDocumentacao: boolean }> = []
  for (const [ambiente, ficha] of Object.entries(ambientes)) {
    if (/prod/i.test(ambiente)) continue
    const servidos = ficha?.publicacao?.repositorios ?? []
    for (const m of mergeados.filter((x) => cobertos.includes(x.repositorio) && servidos.includes(x.repositorio))) {
      const d = motivoDeNaoPublicarORepositorio(m, ficha)
      if (d) saida.push({ repositorio: m.repositorio, ambiente, ...d })
    }
  }
  return saida
}

/**
 * Os ambientes (fora os de produção) que a publicação depois do merge atinge: os que a ficha liga a um repositório coberto que entrou no merge.
 * Cada ambiente leva só os repositórios mergeados que ele serve.
 */
export function publicacoesDepoisDoMerge(mergeados: readonly RepositorioMergeado[], cobertos: readonly string[], ambientes: Readonly<Record<string, FichaDaPublicacaoPosMerge | undefined>>): PublicacaoDaHomologacao[] {
  const dosCobertos = mergeados.filter((m) => cobertos.includes(m.repositorio))
  if (!dosCobertos.length) return []
  const saida: PublicacaoDaHomologacao[] = []
  for (const [ambiente, ficha] of Object.entries(ambientes)) {
    if (/prod/i.test(ambiente)) continue
    const servidos = ficha?.publicacao?.repositorios ?? []
    // 16/11 (rodada 9, item 8): o repositório cujo merge não toca nada que a receita envia (nem dispara build) não é publicado.
    const dele = dosCobertos.filter((m) => servidos.includes(m.repositorio) && !motivoDeNaoPublicarORepositorio(m, ficha))
    if (dele.length) saida.push({ ambiente, repositorios: dele })
  }
  return saida
}

/** Troca `{sha7:Repo}`, `{sha:Repo}`, `{sha7}`, `{sha}` e `{base}`; devolve o que ficou sem resolver (para recusar, não publicar um texto torto). */
export function preencherDoMerge(texto: string, repositorios: readonly RepositorioMergeado[]): { texto: string; faltou: string[] } {
  const faltou: string[] = []
  const unico = repositorios.length === 1 ? repositorios[0]! : null
  const saida = texto.replace(/\{(sha7|sha|base)(?::([^}]+))?\}/g, (inteiro, campo: string, repo?: string) => {
    const r = repo ? repositorios.find((x) => x.repositorio === repo) : unico
    if (!r) {
      faltou.push(inteiro)
      return inteiro
    }
    return campo === 'base' ? r.base : campo === 'sha' ? r.sha : r.sha.slice(0, 7)
  })
  return { texto: saida, faltou }
}

type PassoDaPublicacaoPosMerge = { tipo: 'comando'; comando: string } | { tipo: 'enviar'; origem: string; destino: string }
export type PlanoDaPublicacaoPosMerge = {
  ambiente: string
  porque: string
  passos: Array<PassoDaPublicacaoPosMerge | { tipo: 'build'; repositorio: string; comando: string }>
  conferir: ConferenciaDaFicha[]
  /** O plano que desfaz a troca (os `mv` do backup), quando a ficha o declara. */
  voltar?: PassoDaPublicacaoPosMerge[]
}

/**
 * O plano da publicação depois do merge: o build de cada repositório mergeado (o comando EXATO da ficha), depois os passos e a conferência
 * que a ficha declara em `publicacao.aposMerge`. Sem a declaração a plataforma não inventa passo: `ok: false` com o que falta.
 */
export function planoDePublicarDepoisDoMerge(p: PublicacaoDaHomologacao, ficha: FichaDaPublicacaoPosMerge | undefined): { ok: true; plano: PlanoDaPublicacaoPosMerge } | { ok: false; motivo: string } {
  const decl = ficha?.publicacao?.aposMerge
  if (!decl) return { ok: false, motivo: `a ficha de "${p.ambiente}" não declara \`publicacao.aposMerge\` (os passos de envio, troca por pasta e conferência para depois do merge); a plataforma não inventa passo de publicação` }
  const problemas: string[] = []
  const trocar = (t: string): string => {
    const r = preencherDoMerge(t, p.repositorios)
    problemas.push(...r.faltou)
    return r.texto
  }
  const builds = p.repositorios.flatMap((r) => {
    const comando = ficha?.publicacao?.build?.[r.repositorio]
    return comando ? [{ tipo: 'build' as const, repositorio: r.repositorio, comando }] : []
  })
  // 15/11 (ajuste final da 3b): item com `repositorio` só entra se esse repositório está no merge (o `repositorio` não segue para o plano); sem o campo vale sempre.
  const vale = (x: { repositorio?: string }): boolean => !x.repositorio || p.repositorios.some((r) => r.repositorio === x.repositorio)
  const passo = (x: PassoDaFicha): PassoDaPublicacaoPosMerge => (x.tipo === 'comando' ? { tipo: 'comando', comando: trocar(x.comando) } : { tipo: 'enviar', origem: trocar(x.origem), destino: trocar(x.destino) })
  const passos = [...builds, ...decl.passos.filter(vale).map(passo)]
  const conferir = decl.conferir.filter(vale).map(({ repositorio: _r, ...c }) => ({ ...c, ...(c.comando ? { comando: trocar(c.comando) } : {}), ...(c.url ? { url: trocar(c.url) } : {}), ...(c.esperado_texto ? { esperado_texto: trocar(c.esperado_texto) } : {}) }))
  const voltar = decl.voltar?.filter(vale).map(passo)
  if (problemas.length) return { ok: false, motivo: `a ficha de "${p.ambiente}" usa ${[...new Set(problemas)].join(', ')} em \`publicacao.aposMerge\`, e o merge não tem esse repositório (ou há mais de um e o texto não diz qual: use \`{sha7:Repo}\`)` }
  const lista = p.repositorios.map((r) => `${r.repositorio} \`${r.base}\` (${r.sha.slice(0, 7)})`).join(', ')
  const porque = `Ok do merge: publico em ${p.ambiente} a partir da base mergeada — ${lista}. Build, envio, troca por pasta e conferência da ficha; passo que falhe no meio da troca volta pela pasta da troca; conferência que falhe com a troca feita deixa o build novo no ar, com alerta. Em qualquer falha fica registrado fora da base, e nenhum backup fica no servidor.`
  return { ok: true, plano: { ambiente: p.ambiente, porque: porque.slice(0, 600), passos, conferir, ...(voltar?.length ? { voltar } : {}) } }
}

export type DepsDaPublicacaoPosMerge = {
  ficha: (ambiente: string) => FichaDaPublicacaoPosMerge | undefined
  /** O commit em que o clone do repositório está agora (`git rev-parse HEAD`); `null` se não dá para ler. */
  cabecaDoClone: (repositorio: string) => string | null
  /**
   * Roda o plano pelo `publicarNoAmbienteComOk` (com o ok do merge como autorização); `erro` = a ferramenta recusou ou o plano falhou/foi negado.
   * 24/11: `passosRodaram` = TODOS os passos rodaram (a troca foi feita); sem ele (ausente = false) a troca é tida como não terminada.
   */
  publicar: (plano: { ambiente: string; porque: string; passos: PlanoDaPublicacaoPosMerge['passos']; conferir: ConferenciaDaFicha[] }) => Promise<{ saida: string; erro: boolean; passosRodaram?: boolean }>
  registrarForaDaBase: (ambiente: string, base: string, saida: string) => void
  registrarNaBase: (ambiente: string) => void
  /** 16/11 (rodada 10, item 10): o evento `publicacao-depois-do-merge`, emitido nos dois desfechos (o resultado só existia dentro do texto do aviso de conclusão). Ausente = não emite. */
  emitir?: (evento: Record<string, unknown>) => void
  truncar: (texto: string, limite: number) => string
}

/** A saída que diz que o plano não terminou provado, mesmo quando a ferramenta não marcou erro (passo que falhou, conferência vermelha, Jean que negou). */
export const SAIDA_DE_PUBLICACAO_QUE_FALHOU = /\bFALHOU\b|NÃO RODOU|NÃO aprovou|NÃO está provada/

/**
 * A publicação da homologação depois do merge, do começo ao boletim. Qualquer coisa que não termine provada — ficha sem `aposMerge`, clone fora do
 * commit do merge, plano recusado, passo ou conferência que falha, Jean que não aprova — registra o ambiente fora da base (alerta no topo do boletim)
 * e, se a ficha declara `voltar`, devolve a homologação pelo backup da troca por pasta. O merge já foi feito: o defeito vira atividade nova.
 * 24/11: exceção — todos os passos rodaram e só a conferência falhou: a troca foi feita, o build novo está no ar, não se volta (as `.pub` já
 * foram apagadas) e o boletim diz isso, com o ambiente ainda registrado fora da base (a publicação não ficou provada).
 */
export async function publicarDepoisDoMerge(p: PublicacaoDaHomologacao, deps: DepsDaPublicacaoPosMerge): Promise<string> {
  const base = p.repositorios[0]?.base ?? ''
  const quem = p.repositorios.map((r) => `${r.repositorio} \`${r.sha.slice(0, 7)}\``).join(', ')
  const inicio = Date.now()
  let passos = 0
  let conferencias = 0
  const evento = (ok: boolean, motivo?: string): void => {
    try {
      deps.emitir?.({ event: 'publicacao-depois-do-merge', ambiente: p.ambiente, ok, repositorios: p.repositorios.map((r) => r.repositorio), passos, conferencias, ...(motivo ? { motivo: motivo.slice(0, 600) } : {}), ms: Date.now() - inicio })
    } catch {
      // o evento é rastro: nunca muda o desfecho da publicação
    }
  }
  const fora = (porque: string): string => {
    evento(false, porque)
    deps.registrarForaDaBase(p.ambiente, base, deps.truncar(porque, 400))
    return `\n\n**⚠ ${p.ambiente} NÃO foi publicado a partir da \`${base}\`** (${quem}) — o merge já entrou, e o ambiente continua com o build de antes. O defeito vira atividade nova.\n${deps.truncar(porque, 1500)}`
  }
  // 24/11 (task 22462): conferência vermelha com a troca feita (caso de 22/11: `/api/v1/versao` deu 409 por motivo externo). O build novo ESTÁ no ar
  // e as `.pub` já foram apagadas pela ponte: não há para onde voltar pela pasta, e dizer "continua com o build de antes" seria falso.
  const conferenciaFalhou = (porque: string): string => {
    evento(false, porque)
    deps.registrarForaDaBase(p.ambiente, base, deps.truncar(`a troca foi feita (o build novo está no ar), mas a conferência falhou: ${porque}`, 400))
    return `\n\n**⚠ ${p.ambiente} publicado a partir da \`${base}\`, mas a conferência falhou** (${quem}) — o build novo já está no ar; o que não passou foi a conferência abaixo. Confira à mão; voltar é publicar de novo o commit anterior.\n${deps.truncar(porque, 1500)}`
  }
  const montado = planoDePublicarDepoisDoMerge(p, deps.ficha(p.ambiente))
  if (!montado.ok) return fora(montado.motivo)
  // "A partir da base mergeada": o clone onde o build roda tem de estar no commit que entrou na base (no fast-forward é o tip da branch da atividade).
  for (const r of p.repositorios) {
    const cabeca = deps.cabecaDoClone(r.repositorio)
    if (cabeca !== r.sha) return fora(`o clone de ${r.repositorio} não está no commit do merge (${r.sha.slice(0, 7)}; está em ${cabeca ? cabeca.slice(0, 7) : 'lugar nenhum que eu consiga ler'}), então não construí o build dele. Nada foi enviado ao ${p.ambiente}.`)
  }
  const { plano } = montado
  passos = plano.passos.length
  conferencias = plano.conferir.length
  const r = await deps.publicar({ ambiente: plano.ambiente, porque: plano.porque, passos: plano.passos, conferir: plano.conferir })
  if (!(r.erro || SAIDA_DE_PUBLICACAO_QUE_FALHOU.test(r.saida))) {
    evento(true)
    deps.registrarNaBase(p.ambiente)
    return `\n\n**${p.ambiente} igual à \`${base}\`** (${quem}) — publicado a partir da base mergeada, pelo ok do merge: ${deps.truncar(r.saida, 1500)}`
  }
  if (r.passosRodaram === true) return conferenciaFalhou(deps.truncar(r.saida, 1200))
  let volta: string
  if (plano.voltar?.length) {
    const v = await deps.publicar({ ambiente: plano.ambiente, porque: `Volto o ${plano.ambiente} pelo backup da troca por pasta: a publicação depois do merge de ${quem} falhou.`, passos: plano.voltar, conferir: [] })
    volta = v.erro || SAIDA_DE_PUBLICACAO_QUE_FALHOU.test(v.saida) ? `\n\nA volta pelo backup da troca por pasta TAMBÉM falhou — o ${p.ambiente} pode estar parcial: ${deps.truncar(v.saida, 600)}` : `\n\nA volta pelo backup da troca por pasta rodou: o ${p.ambiente} ficou no build de antes do merge.`
  } else {
    volta = '\n\nA ficha não declara `publicacao.aposMerge.voltar`: nada foi desfeito sozinho. Se a troca parou no meio, as pastas `.pub` que ficaram estão nomeadas na saída acima (se não houver nome, a próxima publicação que rodar todos os passos as apaga); voltar é publicar de novo o commit anterior.'
  }
  return fora(`${deps.truncar(r.saida, 700)}${volta}`)
}

/** O cartão do merge lista o que será publicado com o ok dele: repositório, ambiente, build e conferência. Vazio sem publicação. */
export function blocoDoCartaoDoMergeComAPublicacao(
  publicacoes: ReadonlyArray<{
    publicacao: PublicacaoDaHomologacao
    plano: { ok: true; plano: PlanoDaPublicacaoPosMerge } | { ok: false; motivo: string }
    autorizada: boolean
    /** 16/11 (rodada 10, item 10): a guarda de verdade da ponte recusaria este plano DEPOIS do merge; o cartão diz antes do ok. */
    guarda?: { motivo: string; correcao: string }
    /** 20/11: os arquivos que a atividade mudou e nenhum passo de envio da receita leva (`arquivosQueAReceitaNaoLeva`). Aviso, não recusa. */
    naoLevados?: ReadonlyArray<{ repositorio: string; arquivos: readonly string[] }>
  }>,
  /** 15/11 (rodada 2 da REIN, item 4c): só remete à "regra da ficha, dita acima" quando o cartão de fato traz o bloco da volta do teste05. */
  comVoltaDoTesteNoCartao = false,
  /** 16/11 (rodada 9, item 8): o que a receita NÃO publica neste merge (`publicacoesDispensadasDoMerge`). */
  dispensadas: ReadonlyArray<{ repositorio: string; ambiente: string; porque: string; soDocumentacao: boolean }> = []
): string {
  if (!publicacoes.length) {
    if (!dispensadas.length) return ''
    const quais = [...new Set(dispensadas.map((d) => d.repositorio))].join(', ')
    return dispensadas.every((d) => d.soDocumentacao)
      ? `\n\n**Publicação na homologação:** nada a publicar: ${dispensadas[0]!.porque}. Com o seu ok só o merge acontece (${quais}).`
      : `\n\n**Publicação na homologação:** nada a publicar: ${dispensadas.map((d) => `${d.repositorio}: ${d.porque}`).join('; ')}.`
  }
  const deFora = dispensadas.length ? `\nFica de fora da publicação: ${dispensadas.map((d) => `${d.repositorio} (${d.porque})`).join('; ')}.` : ''
  const linhas = publicacoes.map(({ publicacao: p, plano, autorizada, guarda, naoLevados }) => {
    const quem = p.repositorios.map((r) => `${r.repositorio} \`${r.base}\` ← \`${r.sha.slice(0, 7)}\``).join(', ')
    if (!plano.ok) return `- ${quem} → \`${p.ambiente}\`: **não publico** — ${plano.motivo}.`
    if (guarda) return `- ${quem} → \`${p.ambiente}\`: **a publicação depois do merge NÃO vai rodar:** ${guarda.motivo} ${guarda.correcao}`
    const pl = plano.plano
    const builds = pl.passos.filter((x): x is { tipo: 'build'; repositorio: string; comando: string } => x.tipo === 'build')
    const envios = pl.passos.filter((x) => x.tipo === 'enviar').length
    const outros = pl.passos.filter((x) => x.tipo === 'comando').length
    const partes = [
      builds.length ? `build (${builds.map((b) => `${b.repositorio}: \`${b.comando}\``).join('; ')})` : 'sem build',
      `${envios} envio(s), ${outros} comando(s) de troca`,
      pl.conferir.length ? `${pl.conferir.length} conferência(s) (${pl.conferir.map((c) => `\`${(c.comando ?? c.url ?? '').slice(0, 70)}\``).join(', ')})` : 'sem conferência'
    ]
    // 20/11: a receita é o que vai ao servidor; o que a atividade mudou fora dela fica no servidor como estava (caso real: `bootstrap/app.php`). O Jean vê antes do ok.
    const aviso = (naoLevados ?? []).filter((n) => n.arquivos.length).map((n) => `\n  ⚠ ${n.repositorio}: mudou e a receita não leva: ${n.arquivos.slice(0, 8).map((f) => `\`${f}\``).join(', ')}${n.arquivos.length > 8 ? ` e mais ${n.arquivos.length - 8}` : ''}`).join('')
    return `- ${quem} → \`${p.ambiente}\`: ${partes.join('; ')}.${autorizada ? '' : ' (esta publicação pedirá um cartão à parte)'}${aviso}`
  })
  return `\n\n**Com o seu ok, a plataforma publica depois do merge, a partir da base mergeada** (um clique só${comVoltaDoTesteNoCartao ? '; a volta do teste05 à base segue a regra da ficha dele, dita acima: pelo ok do plano ou pelo seu "Executar"' : ''}):\n${linhas.join('\n')}${deFora}\nSe um passo falhar no meio da troca, o ambiente volta pela pasta da troca; se só a conferência falhar, o build novo fica no ar, com alerta e a conferência à vista. Nenhum backup fica no servidor (o backup é o git: voltar é publicar de novo o commit anterior). Em qualquer falha o ambiente fica registrado fora da base, e o defeito vira atividade nova, porque o merge já terá sido feito.`
}

// ---------------------------------------------------------------------------------------------------------------------------------
// O controlador do ciclo

export type ResultadoDaSubida = { ok: true; preview: PreviewVivo; origens: string[]; reiniciado: boolean; repositorio?: string } | { ok: false; motivo: string }

export type AlvoDoAmbiente = { pasta: string; slug: string }

export type DepsDoAmbiente<A extends AlvoDoAmbiente> = {
  /** Sobe (ou reinicia) sobre a árvore de trabalho — nunca lança (o controlador também aguenta se lançar). */
  subir: (alvo: A, opcoes?: { copiaNova?: boolean }) => Promise<ResultadoDaSubida>
  /**
   * Derruba o que está de pé ou subindo. `final` = derrubada de vez (a cópia guardada do banco também sai). Pode devolver o relato da
   * derrubada (`{ limpo, resumo }`): o fechamento só diz "derrubado" com a conferência feita.
   */
  derrubar: (pasta: string, opcoes?: { final?: boolean }) => Promise<unknown>
  /** 15/11 (3c): derrubado de vez (merge, conclusão, cancelamento) — apaga o cache da atividade (a cópia do banco do preview). Nunca lança. */
  limparCache?: (pasta: string) => unknown
  /**
   * 15/11 (rodada 4 da REIN, item 6b): o ambiente de pé já está sobre a árvore de trabalho de agora (as árvores git batem com a foto do registro)?
   * Na dúvida, `false`. A entrega à QA só reinicia quando isto é falso: o reinício da reentrega do techlead, sem código novo, derrubou uma prova
   * de tela da QA e custou uma rodada.
   */
  emDia?: (alvo: A) => boolean
  /**
   * 28/11: a memória do ambiente DO PROJETO (`ambienteDoProjeto.ts`, entre atividades). Toda subida passa por `volta()`, então é aqui, no ponto único, que a falha
   * do ambiente é gravada e a subida bem-sucedida a apaga. Sem isto (testes antigos, `derrubarAmbienteDaAtividade`) nada se grava e o ciclo é o de sempre.
   * `antesDoCodigo`: nenhuma fase de código da atividade começou (quem conhece as fases responde); sem a função, nunca é "antes do código" (o texto desconhecido
   * então não conta como do ambiente: o lado seguro é não culpar o ambiente).
   */
  memoriaDoProjeto?: { home: string; apelido: string; antesDoCodigo?: (alvo: A) => boolean }
  agora?: () => Date
}

/** O que o fechamento sabe dizer sobre a derrubada: `limpo` só com a conferência feita (nada de processo nem contêiner do preview ficou). */
export type RelatoDoFechamento = { limpo: boolean; resumo: string }

const ehRelatoDoFechamento = (r: unknown): r is RelatoDoFechamento => !!r && typeof r === 'object' && typeof (r as RelatoDoFechamento).limpo === 'boolean' && typeof (r as RelatoDoFechamento).resumo === 'string'

/** `copiaNova`: pedido de uma vez (28/11/2026) de refazer a cópia do banco; a próxima volta o consome, e as seguintes voltam ao normal. */
type Ciclo<A> = { alvo: A; andamento: Promise<ResultadoDaSubida>; denovo: boolean; entrega: boolean; daFase: boolean; fechado: boolean; copiaNova?: boolean }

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
    gravarRegistroDoAmbiente(alvo.pasta, base(alvo), { estado, em: agora(), motivo: undefined, dono: process.pid, falha: undefined })
  }

  async function volta(c: Ciclo<A>): Promise<ResultadoDaSubida> {
    let ultimo: ResultadoDaSubida = { ok: false, motivo: 'não rodou' }
    // A cópia refeita numa volta que outro pedido atropelou (`denovo`) continua refeita: a hora é gravada na volta que fecha o ciclo.
    let copiaRefeitaEm: string | undefined
    do {
      const daEntrega = c.entrega
      const daFase = c.daFase
      c.entrega = false
      c.daFase = false
      c.denovo = false
      const copiaNova = c.copiaNova === true
      c.copiaNova = false
      try {
        ultimo = await deps.subir(c.alvo, copiaNova ? { copiaNova: true } : undefined)
      } catch (err) {
        ultimo = { ok: false, motivo: `erro ao subir o ambiente: ${String(err)}` }
      }
      if (copiaNova && ultimo.ok) copiaRefeitaEm = agora()
      if (c.fechado) break
      if (c.denovo) {
        // Chegou mais um pedido durante a volta: a foto que acabou de subir já nasceu velha. Fica `reiniciando` e roda de novo.
        marcarMontagem(c.alvo)
        continue
      }
      try {
        const memoria = deps.memoriaDoProjeto
        // O registro da atividade lido ANTES de gravar `caiu`/`de-pe`: `jaFicouDePe` é o que separa a primeira subida (a árvore ainda é a da base) das seguintes.
        const antes = lerRegistroDoAmbiente(c.alvo.pasta)
        if (ultimo.ok) {
          if (memoria) {
            try {
              registrarSubidaDoAmbienteDoProjeto(memoria.home, memoria.apelido)
            } catch {
              // memória da plataforma: nunca derruba o ciclo
            }
          }
          const t = agora()
          gravarRegistroDoAmbiente(c.alvo.pasta, base(c.alvo), {
            ...registroDePe(ultimo.preview, ultimo.repositorio, t),
            // A foto da entrega é o código que a QA prova; uma fase que mexe no código depois dela a invalida.
            ...(daEntrega ? { entrega: { em: t, foto: ultimo.preview.refs } } : daFase ? { entrega: undefined } : {}),
            ...(copiaRefeitaEm ? { copiaRefeitaEm } : {})
          })
        } else {
          const queda = motivoDaQueda(ultimo.motivo)
          // `antesDoCodigo` só vale na subida que nenhuma fase pediu (nem a entrega), com o ambiente que nunca ficou de pé e com a atividade ainda sem fase de código
          // começada: o pré-aquecimento do ok do plano. Em qualquer outra subida a árvore pode ter o código do dev, e um texto desconhecido não é do ambiente.
          const antesDoCodigo = !daFase && !daEntrega && !ambienteJaFicouDePe(antes) && memoria?.antesDoCodigo?.(c.alvo) === true
          const falha = queda.paradaPelaPlataforma ? undefined : classificarFalhaDeSubida(ultimo.motivo, { antesDoCodigo })
          gravarRegistroDoAmbiente(c.alvo.pasta, base(c.alvo), { estado: 'caiu', motivo: curto(queda.motivo), em: agora(), dono: undefined, falha })
          if (memoria && falha) {
            try {
              registrarFalhaDoAmbienteDoProjeto(memoria.home, memoria.apelido, { em: agora(), atividade: c.alvo.slug, motivo: ultimo.motivo, antesDoCodigo })
            } catch {
              // idem
            }
          }
        }
      } catch {
        // o registro é rastro: não derruba o ciclo
      }
    } while (c.denovo)
    return ultimo
  }

  function disparar(alvo: A, daEntrega: boolean, daFase = false, copiaNova = false): Promise<ResultadoDaSubida> {
    const em = ciclos.get(alvo.pasta)
    if (em) {
      em.alvo = alvo
      // O pedido de cópia nova não se perde ao entrar num ciclo em andamento: vale para a volta que ele ainda vai rodar.
      if (copiaNova) em.copiaNova = true
      em.denovo = true
      if (daEntrega) em.entrega = true
      if (daFase) em.daFase = true
      return em.andamento
    }
    const c: Ciclo<A> = { alvo, andamento: Promise.resolve({ ok: false, motivo: '' }), denovo: false, entrega: daEntrega, daFase, fechado: false, ...(copiaNova ? { copiaNova: true } : {}) }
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
      // Já de pé, sem ciclo em andamento e sobre a árvore de agora: não reinicia — só grava a foto da entrega (o código que a QA prova).
      const r = lerRegistroDoAmbiente(alvo.pasta)
      if (!ciclos.has(alvo.pasta) && r?.estado === 'de-pe' && r.foto && deps.emDia?.(alvo)) {
        try {
          gravarRegistroDoAmbiente(alvo.pasta, base(alvo), { entrega: { em: agora(), foto: r.foto } })
          return
        } catch {
          // sem gravar a foto, reinicia como sempre
        }
      }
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
    subirAgora(alvo: A, opcoes?: { copiaNova?: boolean }): Promise<ResultadoDaSubida> {
      // Nunca passa pela dispensa "já está em dia" da entrega à QA: quem chama aqui quer subir (e, com `copiaNova`, refazer a cópia do banco).
      return disparar(alvo, false, false, opcoes?.copiaNova === true)
    },
    emAndamento(pasta: string): boolean {
      return ciclos.has(pasta)
    },
    /** Merge, conclusão, cancelamento: o que está subindo termina e cai junto (a pasta vai para o backlog em seguida). */
    async fechar(pasta: string): Promise<RelatoDoFechamento> {
      const c = ciclos.get(pasta)
      if (c) {
        c.fechado = true
        c.denovo = false
        // 15/11 (Onda 0): o que ainda está SUBINDO cai já — esperar a subida terminar (até 12 min) para só então derrubar era o fechamento mais lento
        // do fluxo, e o pid agora está no disco. A volta que estava rodando vê o processo sair, volta com falha e (por `fechado`) não grava nada.
        try {
          await deps.derrubar(pasta)
        } catch {
          // a derrubada de verdade vem logo abaixo
        }
        await c.andamento.catch(() => {})
      }
      // Só marca `encerrado` onde houve ambiente com estado (projeto sem o campo e sem `subir_preview` fica como sempre foi).
      const tinha = lerRegistroDoAmbiente(pasta)?.estado !== undefined
      let relato: RelatoDoFechamento = { limpo: true, resumo: 'sem derrubada que conferir' }
      try {
        const r = await deps.derrubar(pasta, { final: true })
        if (ehRelatoDoFechamento(r)) relato = { limpo: r.limpo, resumo: r.resumo }
      } catch (err) {
        // cai no vigia da ponte
        relato = { limpo: false, resumo: `ambiente NÃO foi derrubado: ${curto(String(err), 200)}` }
      }
      try {
        deps.limparCache?.(pasta)
      } catch {
        // sobra de cache vai junto com a pasta ao backlog; não segura o fechamento
      }
      if (tinha) {
        try {
          // `jaFicouDePe` sai junto com a cópia do banco: se a atividade voltar (merge devolvido), a próxima subida é de novo a primeira.
          gravarRegistroDoAmbiente(pasta, { url: '', entrada: '', login: LOGIN, subidoEm: agora() }, { estado: 'encerrado', em: agora(), motivo: undefined, dono: undefined, jaFicouDePe: undefined, ultimaVezDePe: undefined })
        } catch {
          // rastro
        }
      }
      return relato
    }
  }
}

export type AmbienteDaAtividade<A extends AlvoDoAmbiente = AlvoDoAmbiente> = ReturnType<typeof criarAmbienteDaAtividade<A>>
