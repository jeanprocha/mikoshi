/**
 * `escrever_spec` (15/11, avaliação de 14/11, foco 1.1) — a PO grava a SPEC INTEIRA numa chamada, estruturada, e a plataforma gera o
 * `SPEC.md` a partir do `spec.json`.
 *
 * Por que existe: a SPEC era texto livre em várias chamadas de `registrar_atividade` (6 na atividade 2 de 14/11), e a plataforma tirava
 * os dados dela por regex (critérios do cabeçalho, Experiência/"Decidi sozinha"/perguntas relidas no `aprovar_spec`). Na semana, o
 * `aprovar_spec` voltou com erro em 61 de 108 chamadas, quase sempre por forma, e o `spec.json` ficou atrás do `SPEC.md` (a QA usou
 * critério velho duas vezes). Aqui o JSON é a FONTE: valida tudo de uma vez, grava o `spec.json` (com `origem: 'escrever_spec'`) e GERA o
 * `SPEC.md` no formato que os leitores de hoje já entendem (critérios por `extrairCriterios`, a web, a QA) — sem mudar nenhum deles.
 *
 * O caminho de `registrar_atividade` continua valendo (notas, atividade sem PO, SPEC de /exec-spec): isto é aditivo.
 *
 * Funções puras onde dá (`gerarSpecMd`, `validarEntradaDaSpec`); a gravação passa pelo serviço de atividades. `arquiteta.ts` só liga a
 * ferramenta e, no `aprovar_spec`, usa `specEscritaPelaFerramenta` para conferir pelo JSON.
 */
import { createHash } from 'crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { z } from 'zod'
import { ARQUIVO_SPEC, ehNada } from '../atividades'
import { arquivosVersionadosComONome, avisoDoEscopoForaDaEscrita, escopoForaDaEscrita } from '../repositorios'
import type { Criterio } from '../criterios'
import type { SpecDoGate } from '../arquiteta'
import { juntarProblemas } from '../consumidores'
import { DESCRICAO_ESCREVER_SPEC, TETOS_DOS_AGENTES } from './descricoes'
import type { BlocoDeResposta, CamposDosGates, GanchosDosGates } from './contexto-dos-gates'
import { linhasDoPedidoRecebido, PROVAS_POR, validarSpec, type SpecJson } from './estado'
import { avisosDeCriteriosTecnicos, avaliarExperiencia, criteriosDeRegressaoNaTela, decisoesDaSecaoDecidiSozinha, experienciaDaSpec, motivosDeEstrutura, perguntasParaArquitetaDaSpec, problemaDeEstruturaNasDecisoes, TETO_DA_EXPERIENCIA_NO_SPEC_JSON, textoDaRecusaDeRegressao, TETO_DAS_PERGUNTAS_PARA_ARQUITETA, TETO_DE_UMA_PERGUNTA_PARA_ARQUITETA, textoDoAvisoDeCriterios } from './ferramentas-po'
import { criteriosDeDocumentacao } from './ferramentas-triagem'
import { problemasDeCriterioDaBaseDaVerdadeNaSpec, problemasDeDocumentacaoSemDocumentoNaSpec } from './prova-executada'
import { mascararSegredosConhecidos, segredosDoProjeto } from './ferramentas-qa'
import type { ContextoDeAgentes, Resposta } from './ferramentas-techlead'
import { gravarSpecJson, montarSpecJson } from './ferramentas-triagem'

export { DESCRICAO_ESCREVER_SPEC }

/** O arquivo de pré-ok que o `aprovar_spec` já usa (02/11, testes por etapa): a SPEC como foi PROPOSTA, no formato do SpecJson. */
export const ARQUIVO_SPEC_PROPOSTA = 'spec-proposta.json'

/**
 * 20/11 (SPEC de passagem): a marca de que a SPEC desta atividade veio PRONTA do Jean (`/exec-spec`) e foi lida pela plataforma, sem a PO.
 * Mora num arquivo próprio porque o `spec.json` tem esquema fechado (`origem` só aceita `escrever_spec`) e porque quem a grava é a ponte,
 * ANTES de chamar `escrever_spec` por handler (o handler não recebe opções: a marca é como a passagem lhe diz "esta chamada é minha").
 *  - `aguardando: true` — a ponte abriu a passagem e o `escrever_spec` desta chamada ainda não rodou: ele relaxa o que só existe para a PO
 *    (`decisoesDoJean`) e, ao gravar, troca para `aguardando: false` com o hash do SPEC.md gerado.
 *  - `aguardando: false` + hash igual ao do `spec-proposta.json` — a SPEC é a da passagem, intacta: o `aprovar_spec` a trata como pronta
 *    (`specVeioPronta`). Se a PO regravar a SPEC (`escrever_spec` depois da devolução do Jean), o hash muda e as dispensas acabam: a SPEC
 *    passa a ser dela e vale a régua inteira.
 */
export const ARQUIVO_DA_PASSAGEM = 'passagem-da-spec.json'
export type MarcaDaPassagem = { aguardando: boolean; em: string; specMdSha256?: string; /** A passagem que abriu a atividade SEM PO (SPEC e plano da Arquiteta): o hash é o do `SPEC.md` gravado pela plataforma. */ semPo?: boolean }

export function lerMarcaDaPassagem(pasta: string): MarcaDaPassagem | null {
  try {
    const m = JSON.parse(readFileSync(join(pasta, ARQUIVO_DA_PASSAGEM), 'utf8')) as Partial<MarcaDaPassagem>
    if (typeof m !== 'object' || m === null || typeof m.aguardando !== 'boolean') return null
    return m as MarcaDaPassagem
  } catch {
    return null
  }
}

export function gravarMarcaDaPassagem(pasta: string, marca: MarcaDaPassagem): void {
  writeFileSync(join(pasta, ARQUIVO_DA_PASSAGEM), `${JSON.stringify(marca, null, 2)}\n`, 'utf8')
}

/** A SPEC gravada é a da passagem, intacta (ver `ARQUIVO_DA_PASSAGEM`). */
export function specVeioPronta(pasta: string): boolean {
  const marca = lerMarcaDaPassagem(pasta)
  if (!marca || marca.aguardando || !marca.specMdSha256) return false
  return lerPropostaDaSpec(pasta)?.specMd?.sha256 === marca.specMdSha256
}

/**
 * 22/12: a SPEC que a passagem gravou numa atividade SEM PO (documentação, verificação, investigação, desenvolvimento pequeno) e que ninguém mexeu
 * desde então. É o `specVeioPronta` da Arquiteta: sem `spec-proposta.json` (ela não passa por `escrever_spec`), a marca guarda o hash do próprio
 * `SPEC.md`, e a guarda das decisões do time deixa de valer assim que ela o muda (a SPEC passa a ser dela). A ponte grava a marca com `semPo: true`.
 */
export function specDaPassagemSemPoIntacta(pasta: string): boolean {
  const marca = lerMarcaDaPassagem(pasta)
  if (!marca || marca.aguardando || marca.semPo !== true || !marca.specMdSha256) return false
  try {
    return sha256(readFileSync(join(pasta, ARQUIVO_SPEC), 'utf8')) === marca.specMdSha256
  } catch {
    return false
  }
}

const recusa = (texto: string): Resposta => ({ ok: false, texto })

/**
 * Tetos POR CAMPO (a SPEC vai ao cartão do Jean: curta). O teto de 2.000 do `registrar_atividade` valia por seção; aqui cada parte tem o
 * seu, e a soma não é limitada porque a recusa em lote diz todas as partes acima do teto de uma vez.
 */
export const TETOS_DA_SPEC_ESTRUTURADA = {
  objetivo: 800,
  contexto: 1500,
  item: 400,
  criterio: 400,
  maximoDeCriterios: 15,
  experiencia: 2000
} as const

/**
 * 16/11 (rodada 8 da REIN, item E): o modelo não conta caracteres, e a SPEC saiu na quarta tentativa por 5% (2114 para um teto de 2000; cada volta reescreve a SPEC
 * inteira, ~30 s em Opus). Até 10% acima do teto passa, com aviso; acima disso a recusa aponta os dois trechos mais longos da seção e quanto falta cortar.
 */
export const TOLERANCIA_DO_TETO_DA_SPEC = 0.1

export function conferirTetoDaSecao(
  secao: string,
  tamanho: number,
  teto: number,
  trechos: ReadonlyArray<{ rotulo: string; tamanho: number }>,
  noSpecMd = false
): { problema?: string; aviso?: string } {
  if (tamanho <= teto) return {}
  if (tamanho <= Math.floor(teto * (1 + TOLERANCIA_DO_TETO_DA_SPEC))) {
    return { aviso: `a seção ${secao} tem ${tamanho} de ${teto}: passou na tolerância; não cresça.` }
  }
  const maiores = [...trechos].sort((x, y) => y.tamanho - x.tamanho).slice(0, 2)
  const onde = maiores.length ? ` Os mais longos: ${maiores.map((m) => `${m.rotulo} (${m.tamanho})`).join(' e ')}.` : ''
  return { problema: `${secao}: ${tamanho} caracteres${noSpecMd ? " no SPEC.md" : ""}; o teto é ${teto} (passa até ${Math.floor(teto * (1 + TOLERANCIA_DO_TETO_DA_SPEC))}). Faltam cortar ${tamanho - teto}.${onde}` }
}

/** 21/12: quantas decisões do time uma SPEC cita (cada uma vira uma linha do cartão do ok e do pedido do revisor). */
export const MAXIMO_DE_DECISOES_DO_TIME = 12
export const TETO_DA_ORIGEM_DA_DECISAO = 160
export const TETO_DO_TEXTO_DA_DECISAO = 400
/** A saída da guarda de `aprovar_spec`: nenhuma decisão do card se aplica a esta atividade (o `texto` diz por quê). */
export const ORIGEM_NENHUMA_DECISAO = 'nenhuma'
export const ehNenhumaDecisao = (origem: string): boolean => origem.trim().toLowerCase() === ORIGEM_NENHUMA_DECISAO

export const ESQUEMA_ESCREVER_SPEC = {
  objetivo: z.string().describe('O resultado que se busca e por quê, não o como: duas a cinco frases.'),
  contexto: z.string().optional().describe('O que existe hoje e importa para entender o pedido (curto). Detalhe de discovery não entra.'),
  dentro: z.array(z.string()).optional().describe('O que a atividade muda, um item por linha.'),
  fora: z.array(z.string()).optional().describe('O que fica de fora de propósito, um item por linha.'),
  experiencia: z
    .object({
      fluxo: z.array(z.string()).optional().describe('O que a pessoa faz e vê, um passo por item, sem numerar (a ferramenta numera).'),
      textos: z.array(z.string()).optional().describe('Os textos que ela lê (rótulos, mensagens, estados vazios), um por item, sem as aspas.'),
      muda: z.array(z.string()).optional().describe('O que muda em cada tela, um item por tela: "Lista de tarefas — ganha o botão Arquivar".')
    })
    .optional()
    .describe('Obrigatória quando algum critério é tela ou api.'),
  criterios: z
    .array(
      z.object({
        id: z.string().describe('C1, C2… em ordem, sem pular.'),
        texto: z.string().describe('"quando X, Y", na língua do usuário.'),
        provaPor: z.string().describe('tela, api ou codigo.'),
        cenario: z.string().optional().describe('"quando <quem faz o quê>, então <o que ela vê>". Obrigatório em critério de tela ou api.')
      })
    )
    .describe('Os critérios, todos, de uma vez.'),
  decidiSozinha: z.array(z.string()).optional().describe('Cada decisão de PRODUTO sua, "escolhi X em vez de Y, porque Z". Estrutura (arquivo, função, campo) não é sua: vai em perguntasParaArquiteta.'),
  perguntasParaArquiteta: z.array(z.string()).optional().describe('O como que você deixa para a Arquiteta decidir, uma pergunta por item.'),
  contrato: z
    .object({ muda: z.boolean(), oQue: z.string().optional() })
    .optional()
    .describe('Se a atividade muda contrato entre repositórios (rota, campo, retorno): muda e o que muda. O aprovar_spec ainda pede a declaração própria dele.'),
  // A orientação mora aqui (e no bloco de abertura), não em DESCRICAO_ESCREVER_SPEC: ela já está no teto que o teste mede.
  decisoesDoTime: z
    .array(z.object({ origem: z.string().describe('Como está no bloco de abertura: "(decisão de <nome>, card <número>, DD/MM/AAAA)". Até 160 caracteres.'), texto: z.string().describe('O que a decisão manda para esta atividade, em uma frase. Até 400 caracteres.') }))
    .optional()
    .describe(
      'As decisões do time, registradas no card e listadas na abertura, que VALEM para esta atividade (até 12). Obrigatório quando o card tem decisão de regra ou escopo: o aprovar_spec recusa a SPEC que não cita nenhuma. Nenhuma vale: UM item com origem "nenhuma" e, em texto, por que nenhuma decisão do card se aplica. A fase do plano que existe por causa de uma delas cita a origem.'
    )
}

/**
 * 22/12: a Arquiteta sem PO não tem `escrever_spec`: ela cita as decisões do time no gate em que a SPEC dela vai ao Jean (`aprovar_spec`, ou
 * `aprovar_plano` quando a SPEC vai junto). Mesma forma e mesmos tetos de `escrever_spec`; a orientação mora na propriedade (a descrição da
 * ferramenta já está no teto que o teste mede). A PO não o usa: ignorado na perna dela.
 */
export const ESQUEMA_DECISOES_DO_TIME_NO_GATE = z
  .array(z.object({ origem: z.string().describe('Como está no bloco de abertura: "(decisão de <nome>, card <número>, DD/MM/AAAA)". Até 160 caracteres.'), texto: z.string().describe('O que a decisão manda para esta atividade, em uma frase. Até 400 caracteres.') }))
  .optional()
  .describe(
    'Só quando a SPEC é sua (atividade sem PO): as decisões do time, registradas no card e listadas na abertura, que VALEM para esta atividade (até 12). Obrigatório quando o card tem decisão de regra ou escopo: a ferramenta recusa a SPEC que não cita nenhuma. Nenhuma vale: UM item com origem "nenhuma" e, em texto, por que nenhuma decisão do card se aplica. A fase do plano que existe por causa de uma delas cita a origem.'
  )

export type EntradaEscreverSpec = {
  objetivo: string
  contexto?: string
  dentro?: string[]
  fora?: string[]
  experiencia?: { fluxo?: string[]; textos?: string[]; muda?: string[] }
  criterios: Array<{ id: string; texto: string; provaPor: string; cenario?: string }>
  decidiSozinha?: string[]
  perguntasParaArquiteta?: string[]
  contrato?: { muda: boolean; oQue?: string }
  decisoesDoTime?: Array<{ origem: string; texto: string }>
}

const limpar = (lista: readonly string[] | undefined): string[] => (lista ?? []).map((s) => String(s).replace(/\s+/g, ' ').trim()).filter(Boolean)
const decisoesLimpas = (lista: EntradaEscreverSpec['decisoesDoTime']): Array<{ origem: string; texto: string }> =>
  (Array.isArray(lista) ? lista : []).map((d) => ({ origem: String(d?.origem ?? '').replace(/\s+/g, ' ').trim(), texto: String(d?.texto ?? '').replace(/\s+/g, ' ').trim() })).filter((d) => d.origem || d.texto)
/**
 * Os tetos e a regra do item "nenhuma" das decisões do time, a MESMA para quem as cita em `escrever_spec` (a PO) e em `aprovar_spec`/`aprovar_plano`
 * (a Arquiteta sem PO, que não tem `escrever_spec`): duas réguas dariam duas SPECs com regras diferentes. Pura.
 */
export function conferirDecisoesDoTime(lista: EntradaEscreverSpec['decisoesDoTime']): { itens: Array<{ origem: string; texto: string }>; problemas: string[] } {
  const itens = decisoesLimpas(lista)
  const problemas: string[] = []
  if (itens.length > MAXIMO_DE_DECISOES_DO_TIME) problemas.push(`decisoesDoTime: ${itens.length} itens; o teto é ${MAXIMO_DE_DECISOES_DO_TIME} — cite só as que valem para esta atividade.`)
  itens.forEach((d, i) => {
    if (!d.origem || !d.texto) problemas.push(`decisoesDoTime[${i}]: origem e texto são obrigatórios.`)
    if (d.origem.length > TETO_DA_ORIGEM_DA_DECISAO) problemas.push(`decisoesDoTime[${i}].origem: ${d.origem.length} caracteres; o teto é ${TETO_DA_ORIGEM_DA_DECISAO}.`)
    if (d.texto.length > TETO_DO_TEXTO_DA_DECISAO) problemas.push(`decisoesDoTime[${i}].texto: ${d.texto.length} caracteres; o teto é ${TETO_DO_TEXTO_DA_DECISAO}.`)
  })
  if (itens.some((d) => ehNenhumaDecisao(d.origem)) && itens.length > 1) problemas.push('decisoesDoTime: o item com origem "nenhuma" vai sozinho (nenhuma decisão vale); se alguma vale, tire-o e cite só as que valem.')
  return { itens, problemas }
}
const semNumero = (s: string): string => s.replace(/^\s*(?:\d+[.)]|[-*•])\s+/, '')
const comAspas = (s: string): string => (/^["“«].*["”»]$/.test(s) ? s : `"${s}"`)

/** O `SPEC.md` gerado: os mesmos títulos e formatos que os leitores de hoje (critérios, Experiência, "Decidi sozinha", perguntas) já leem. */
export function gerarSpecMd(titulo: string, e: EntradaEscreverSpec): string {
  const partes: string[] = [`# ${titulo.trim()}`, '', '## Objetivo', e.objetivo.trim()]
  if (e.contexto?.trim()) partes.push('', '## Contexto', e.contexto.trim())
  const dentro = limpar(e.dentro)
  const fora = limpar(e.fora)
  if (dentro.length || fora.length) {
    partes.push('', '## Escopo')
    if (dentro.length) partes.push('### Dentro', ...dentro.map((i) => `- ${i}`))
    if (fora.length) partes.push('### Fora', ...fora.map((i) => `- ${i}`))
  }
  const decisoes = limpar(e.decidiSozinha).filter((d) => !ehNada(d))
  if (decisoes.length) partes.push('', '## Decidi sozinha', ...decisoes.map((d) => `- ${d}`))
  const doTime = decisoesLimpas(e.decisoesDoTime)
  if (doTime.length) {
    partes.push('', '## Decisões do time que valem aqui', ...doTime.map((d) => `- ${d.origem} ${d.texto}`))
    // "nenhuma" não tem fase de plano que dependa dela: a frase só faz sentido quando alguma decisão vale.
    if (!doTime.every((d) => ehNenhumaDecisao(d.origem))) partes.push('A fase do plano que existe por causa de uma delas cita a origem.')
  }
  partes.push('', '## Como saber que ficou certo', ...e.criterios.map((c) => `- ${c.id}: ${c.texto.trim()}`))
  const fluxo = limpar(e.experiencia?.fluxo).map(semNumero)
  const textos = limpar(e.experiencia?.textos)
  const muda = limpar(e.experiencia?.muda)
  const cenarios = e.criterios.filter((c) => c.cenario?.trim())
  if (fluxo.length || textos.length || muda.length || cenarios.length) {
    partes.push('', '## Experiência')
    if (fluxo.length) partes.push('Fluxo:', ...fluxo.map((p, i) => `${i + 1}. ${p}`))
    if (textos.length) partes.push(`O que ela lê: ${textos.map(comAspas).join('; ')}`)
    if (muda.length) partes.push('O que muda em cada tela:', ...muda.map((m) => `- ${m}`))
    if (cenarios.length) partes.push('Cenários:', ...cenarios.map((c) => `- ${c.id}: ${c.cenario!.trim()}`))
  }
  const perguntas = limpar(e.perguntasParaArquiteta)
  if (perguntas.length) partes.push('', '## Perguntas para a Arquiteta', ...perguntas.map((p) => `- ${p}`))
  return `${partes.join('\n')}\n`
}

/** `decisoesDoJean`: as decisões vêm da SPEC que o Jean escreveu (passagem), não da PO — ver o comentário dentro de `validarEntradaDaSpec`. */
export type OpcoesDaValidacaoDaSpec = { decisoesDoJean?: boolean; /** O tipo da atividade (`problemasDeCriterioDaBaseDaVerdadeNaSpec`); sem ele a regra não roda. */ tipo?: string }

/**
 * Valida a entrada INTEIRA e devolve todos os problemas juntos (a recusa em lote do `aprovar_spec`: cada volta custa uma regeração da
 * SPEC). Sem problema, devolve a entrada normalizada (ids em maiúsculas, textos aparados).
 */
/**
 * O texto em que a régua de estrutura procura as palavras que o PRÓPRIO Jean usou ("campo", "coluna"): o título e o objetivo da atividade e, desde
 * 29/11/2026, o pedido como ele escreveu (o `# Pedido recebido` do `historico.md`). Só o título e o objetivo não bastavam: quem os escreve é a PO, e a
 * exceção de 16/11 ("a palavra que o pedido usa não é estrutura vazada") não disparou em duas atividades cujo pedido falava em campo e em coluna de tela.
 */
export function vocabularioDoPedidoDaAtividade(a: { titulo?: string; objetivo?: string; pasta?: string }): string {
  let pedido = ''
  try {
    if (a.pasta) pedido = linhasDoPedidoRecebido(readFileSync(join(a.pasta, 'historico.md'), 'utf8')).join('\n')
  } catch {
    // sem histórico (ou ilegível): fica o título e o objetivo, como antes
  }
  return `${a.titulo ?? ''}\n${a.objetivo ?? ''}${pedido ? `\n${pedido}` : ''}`
}

export function validarEntradaDaSpec(
  e: EntradaEscreverSpec,
  vocabularioDoPedido = '',
  opcoes: OpcoesDaValidacaoDaSpec = {}
): { ok: true; entrada: EntradaEscreverSpec; avisos: string[] } | { ok: false; problemas: string[] } {
  const T = TETOS_DA_SPEC_ESTRUTURADA
  const problemas: string[] = []
  const avisos: string[] = []
  const objetivo = (e.objetivo ?? '').trim()
  if (objetivo.length < 20) problemas.push('objetivo: escreva o resultado que se busca e por quê, em duas a cinco frases.')
  else {
    const t = conferirTetoDaSecao('objetivo', objetivo.length, T.objetivo, objetivo.split(/(?<=[.!?])\s+/).map((x, i) => ({ rotulo: `a frase ${i + 1}`, tamanho: x.length })))
    if (t.problema) problemas.push(t.problema)
    if (t.aviso) avisos.push(t.aviso)
  }
  const contexto = (e.contexto ?? '').trim()
  {
    const t = conferirTetoDaSecao('contexto', contexto.length, T.contexto, contexto.split(/\n+|(?<=[.!?])\s+/).map((x, i) => ({ rotulo: `o trecho ${i + 1}`, tamanho: x.length })))
    if (t.problema) problemas.push(`${t.problema} Detalhe de discovery não entra na SPEC.`)
    if (t.aviso) avisos.push(t.aviso)
  }

  const lista = (campo: string, itens: string[] | undefined, teto: number = T.item): string[] => {
    const l = limpar(itens)
    l.forEach((s, i) => {
      if (s.length > teto) problemas.push(`${campo}[${i}]: ${s.length} caracteres; o teto de um item é ${teto}.`)
    })
    return l
  }
  const dentro = lista('dentro', e.dentro)
  const fora = lista('fora', e.fora)
  if (!dentro.length) problemas.push('dentro: diga o que a atividade muda (ao menos um item).')
  const decidi = lista('decidiSozinha', e.decidiSozinha).filter((d) => !ehNada(d))
  decidi.forEach((d, i) => {
    // SPEC de passagem: a decisão é do JEAN, que escreveu a SPEC. A régua de estrutura existe para a PO não decidir o "como" que é da
    // Arquiteta; o Jean decide o que quiser ("o aviso mora na camada de formatação"), e recusar isso mandaria a SPEC dele para a PO.
    if (opcoes.decisoesDoJean) return
    const motivos = motivosDeEstrutura(d, vocabularioDoPedido)
    if (motivos.length) problemas.push(`decidiSozinha[${i}] fala de estrutura (${motivos.join('; ')}): a PO decide o que o usuário vê e faz; mova o como para perguntasParaArquiteta e deixe aqui o comportamento.`)
  })
  const perguntas = lista('perguntasParaArquiteta', e.perguntasParaArquiteta, TETO_DE_UMA_PERGUNTA_PARA_ARQUITETA)
  if (perguntas.length > TETO_DAS_PERGUNTAS_PARA_ARQUITETA) problemas.push(`perguntasParaArquiteta: ${perguntas.length} itens; o teto é ${TETO_DAS_PERGUNTAS_PARA_ARQUITETA}.`)

  // Critérios: ids em ordem, "quando X, Y", provaPor válido, cenário nos de tela/API.
  const criterios = (e.criterios ?? []).map((c) => ({
    id: String(c.id ?? '').trim().toUpperCase(),
    texto: String(c.texto ?? '').replace(/\s+/g, ' ').trim(),
    provaPor: String(c.provaPor ?? '').trim().toLowerCase(),
    ...(c.cenario?.trim() ? { cenario: c.cenario.replace(/\s+/g, ' ').trim() } : {})
  }))
  if (!criterios.length) problemas.push('criterios: a SPEC precisa de ao menos um critério ("quando X, Y").')
  if (criterios.length > T.maximoDeCriterios) problemas.push(`criterios: ${criterios.length} itens; o teto é ${T.maximoDeCriterios} — critério demais é atividade demais.`)
  criterios.forEach((c, i) => {
    const esperado = `C${i + 1}`
    if (c.id !== esperado) problemas.push(`criterios[${i}]: o id é "${c.id}" e devia ser "${esperado}" (C1, C2… em ordem, sem pular nem repetir).`)
    if (!/^quando\s.+,\s*\S/i.test(c.texto)) problemas.push(`${c.id || esperado}: escreva "quando X, Y" (o texto veio "${c.texto.slice(0, 60)}").`)
    else if (c.texto.length > T.criterio) problemas.push(`${c.id}: ${c.texto.length} caracteres; o teto de um critério é ${T.criterio}.`)
    if (!(PROVAS_POR as readonly string[]).includes(c.provaPor)) problemas.push(`${c.id || esperado}: provaPor "${c.provaPor}" — as opções são tela, api ou codigo.`)
    if (c.provaPor === 'tela' || c.provaPor === 'api') {
      if (!c.cenario || !/\bquando\b/i.test(c.cenario) || !/\bent[aã]o\b/i.test(c.cenario)) problemas.push(`${c.id || esperado}: critério de ${c.provaPor} precisa do cenario "quando <quem faz o quê>, então <o que ela vê>".`)
      else if (c.cenario.length > T.criterio) problemas.push(`${c.id}: o cenario tem ${c.cenario.length} caracteres; o teto é ${T.criterio}.`)
    }
  })
  const regressao = criteriosDeRegressaoNaTela(criterios.filter((c) => (PROVAS_POR as readonly string[]).includes(c.provaPor)) as Array<{ id: string; texto: string; provaPor: string }>)
  if (regressao.length) problemas.push(`${regressao.join(', ')} ${regressao.length > 1 ? 'são critérios' : 'é critério'} de regressão ("continua funcionando") com prova pela tela ou API: regressão é da suíte, marque provaPor "codigo" e deixe tela e API para o que a atividade MUDA.`)

  // Experiência: obrigatória com critério de tela/API; a régua de presença é a do `avaliarExperiencia` (a mesma que o gate usava no SPEC.md).
  const idsDeTelaOuApi = criterios.filter((c) => c.provaPor === 'tela' || c.provaPor === 'api').map((c) => c.id)
  const experiencia = { fluxo: lista('experiencia.fluxo', e.experiencia?.fluxo).map(semNumero), textos: lista('experiencia.textos', e.experiencia?.textos), muda: lista('experiencia.muda', e.experiencia?.muda) }
  if (idsDeTelaOuApi.length) {
    const falta: string[] = []
    if (experiencia.fluxo.length < 2) falta.push('experiencia.fluxo (ao menos dois passos: o que a pessoa faz e vê)')
    if (!experiencia.textos.length) falta.push('experiencia.textos (o que ela lê: rótulos, mensagens, estados vazios)')
    if (!experiencia.muda.length) falta.push('experiencia.muda (o que muda em cada tela)')
    if (falta.length) problemas.push(`${idsDeTelaOuApi.join(', ')} se prova por tela ou API, então a experiência é obrigatória. Falta: ${falta.join('; ')}.`)
  }
  if (e.contrato && typeof e.contrato.muda !== 'boolean') problemas.push('contrato.muda: true ou false.')
  const conferidas = conferirDecisoesDoTime(e.decisoesDoTime)
  const doTime = conferidas.itens
  problemas.push(...conferidas.problemas)

  const entrada: EntradaEscreverSpec = {
    objetivo,
    ...(contexto ? { contexto } : {}),
    dentro,
    fora,
    experiencia,
    criterios: criterios as EntradaEscreverSpec['criterios'],
    decidiSozinha: decidi,
    perguntasParaArquiteta: perguntas,
    ...(doTime.length ? { decisoesDoTime: doTime } : {}),
    ...(e.contrato ? { contrato: { muda: e.contrato.muda, ...(e.contrato.oQue?.trim() ? { oQue: e.contrato.oQue.trim() } : {}) } } : {})
  }
  // Segunda régua, sobre o texto gerado: a mesma `avaliarExperiencia` do gate (cenário por critério numa linha com o id), só para não
  // divergir do que o `aprovar_spec` já exigia. O que ela acha a mais entra na lista.
  // 16/11 (rodada 7 da REIN, achado 3): o TAMANHO da seção entra na mesma passada dos outros problemas. Antes só era medido com a lista
  // vazia, e a PO levou uma recusa de 5 problemas e, na volta, outra por um sexto (2567 caracteres para 2000) que já existia.
  if (idsDeTelaOuApi.length) {
    const md = gerarSpecMd('x', entrada)
    const semOutrosProblemas = !problemas.length
    const tamanho = experienciaDaSpec(md)?.length ?? 0
    const trechos = [
      ...experiencia.fluxo.map((x, i) => ({ rotulo: `fluxo, passo ${i + 1}`, tamanho: x.length })),
      ...experiencia.textos.map((x, i) => ({ rotulo: `textos, item ${i + 1}`, tamanho: x.length })),
      ...experiencia.muda.map((x, i) => ({ rotulo: `muda, item ${i + 1}`, tamanho: x.length })),
      ...criterios.filter((c) => c.cenario).map((c) => ({ rotulo: `o cenário de ${c.id}`, tamanho: c.cenario!.length }))
    ]
    const t = conferirTetoDaSecao('experiencia', tamanho, T.experiencia, trechos, true)
    if (t.problema) problemas.push(t.problema)
    if (t.aviso) avisos.push(t.aviso)
    // A régua de presença só roda sobre uma SPEC sem os outros problemas (ela lê o texto gerado e repetiria o que já foi dito).
    if (semOutrosProblemas) {
      const exp = avaliarExperiencia(md, idsDeTelaOuApi)
      if (!exp.ok) problemas.push(exp.mensagem.split('\n\n')[0]!)
    }
  }
  // 28/11/2026: critério de documentação sem o documento é recusado AQUI, antes do cartão da SPEC (ver `problemasDeDocumentacaoSemDocumentoNaSpec`).
  // SPEC de passagem (`decisoesDoJean`): é a SPEC do Jean, que a PO não reescreve; a recusa viraria beco, então vira aviso e o plano segue recusando como antes.
  const idsDeDocumentacao = criteriosDeDocumentacao({ criterios: criterios as Array<{ id: string; texto: string; provaPor: string }> })
  // 08/12/2026: a base da verdade (ou a `.IA`) numa SPEC que não é de documentação é recusada aqui, e não no plano depois do ok (ver a função).
  const semDocumento = [...problemasDeDocumentacaoSemDocumentoNaSpec(criterios, idsDeDocumentacao), ...problemasDeCriterioDaBaseDaVerdadeNaSpec(criterios, idsDeDocumentacao, opcoes.tipo)]
  if (opcoes.decisoesDoJean) avisos.push(...semDocumento.map((p) => `⚠ ${p}`))
  else problemas.push(...semDocumento)
  const tecnicos = avisosDeCriteriosTecnicos(criterios)
  if (tecnicos.length) avisos.push(textoDoAvisoDeCriterios(tecnicos).trim())
  return problemas.length ? { ok: false, problemas } : { ok: true, entrada, avisos }
}

const sha256 = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex')

/**
 * A ferramenta. Antes de gravar qualquer coisa valida tudo (recusa em lote, nada gravado); passando, grava o SPEC.md gerado e o spec.json
 * (fonte, com `origem`). O `aprovar_spec` confere depois por ele.
 */
export function escreverSpecEstruturada(ctx: ContextoDeAgentes, args: EntradaEscreverSpec): Resposta {
  const a = ctx.atividades.obterAtiva()
  if (!a) return recusa('sem atividade ativa: abra a atividade (iniciar_atividade) antes de escrever a SPEC.')
  if (!a.tipo || !a.porte) return recusa('a atividade não tem tipo e porte (é de antes do G.29): sem eles não há spec.json — siga pelo registrar_atividade.')
  if (a.specAprovadaEm) return recusa('a SPEC já tem o ok do Jean: para revisar o texto ou os critérios depois dele, use registrar_atividade (secao "SPEC — <seção>"); o cartão do plano mostra a revisão.')
  // Segredo conhecido do projeto nunca entra em texto gravado (a mesma régua de `registrar_atividade`): troca por •••• antes de tudo.
  let entradaBruta = args
  let trocados = 0
  try {
    const m = mascararSegredosConhecidos(JSON.stringify(args), segredosDoProjeto(ctx.home, ctx.apelido))
    if (m.trocados) {
      entradaBruta = JSON.parse(m.texto) as EntradaEscreverSpec
      trocados = m.trocados
    }
  } catch {
    // sem a máscara, segue com a entrada como veio: o valor só é trocado quando a máscara cabe no JSON
  }
  // O vocabulário do pedido (título e objetivo da atividade, que nasce do pedido do Jean): "campo" dito por ele não é estrutura vazada.
  // SPEC de passagem: a ponte marcou (`ARQUIVO_DA_PASSAGEM`) que ESTA chamada grava a SPEC do Jean sem a PO.
  const marcaDaPassagem = lerMarcaDaPassagem(a.pasta)
  const daPassagem = marcaDaPassagem?.aguardando === true
  const v = validarEntradaDaSpec(entradaBruta, vocabularioDoPedidoDaAtividade(a), { decisoesDoJean: daPassagem, tipo: a.tipo })
  if (!v.ok) {
    return recusa(`SPEC NÃO gravada (nada mudou): ${v.problemas.length} problema(s) de uma vez, corrija todos e chame escrever_spec de novo.\n${v.problemas.map((p) => `- ${p}`).join('\n')}`)
  }
  const { entrada } = v
  const md = gerarSpecMd(a.titulo, entrada)
  const criterios: Criterio[] = entrada.criterios.map((c) => ({ id: c.id, texto: c.texto }))
  const montado = montarSpecJson(
    { tipo: a.tipo, porte: a.porte, criterios, comPo: true },
    {
      objetivo: entrada.objetivo,
      dentro: entrada.dentro ?? [],
      fora: entrada.fora ?? [],
      decisoes: entrada.decidiSozinha ?? [],
      contrato: entrada.contrato ? { muda: entrada.contrato.muda, ...(entrada.contrato.oQue ? { oQue: entrada.contrato.oQue } : {}) } : null,
      criteriosProva: entrada.criterios.map((c) => ({ id: c.id, provaPor: c.provaPor })),
      ...(entrada.experiencia?.fluxo?.length || entrada.experiencia?.textos?.length || entrada.experiencia?.muda?.length
        ? { experiencia: experienciaDoMd(md) }
        : {}),
      ...(entrada.perguntasParaArquiteta?.length ? { perguntasParaArquiteta: entrada.perguntasParaArquiteta } : {}),
      ...(entrada.decisoesDoTime?.length ? { decisoesDoTime: entrada.decisoesDoTime } : {}),
      aprovadaEm: new Date().toISOString()
    }
  )
  if (!montado.ok) return recusa(`SPEC NÃO gravada (nada mudou): ${montado.erro}`)
  const gravada = ctx.atividades.gravarSpecEstruturada(md, criterios)
  if (!gravada.ok) return recusa(gravada.mensagem)
  const spec: SpecJson = { ...montado.valor.spec, origem: 'escrever_spec', specMd: { sha256: sha256(md), chars: md.length } }
  // Antes do ok NÃO existe spec.json (ele afirmaria uma aprovação que não houve): a forma estruturada vai para `spec-proposta.json`, o arquivo
  // de pré-ok que o `aprovar_spec` já grava (mesmo formato do SpecJson). Só o `aprovar_spec` com o ok grava o `spec.json`, com a origem preservada.
  const v2 = validarSpec(spec)
  if (!v2.ok) return recusa(`o SPEC.md foi gerado, mas a proposta NÃO foi gravada: ${v2.erro}. Chame escrever_spec de novo.`)
  try {
    writeFileSync(join(a.pasta, ARQUIVO_SPEC_PROPOSTA), `${JSON.stringify(v2.valor, null, 2)}
`, 'utf8')
  } catch (err) {
    return recusa(`o SPEC.md foi gerado, mas o spec-proposta.json NÃO foi gravado: ${String(err)}. Chame escrever_spec de novo.`)
  }
  if (daPassagem && marcaDaPassagem) {
    try {
      gravarMarcaDaPassagem(a.pasta, { ...marcaDaPassagem, aguardando: false, specMdSha256: sha256(md) })
    } catch (err) {
      return recusa(`o SPEC.md foi gerado, mas a marca da passagem NÃO foi gravada: ${String(err)}. Chame escrever_spec de novo.`)
    }
  }
  ctx.emitir({ event: 'spec-escrita', ator: 'po', criterios: criterios.length, chars: md.length, ...(daPassagem ? { porPassagem: true } : {}) })
  const ids = entrada.criterios.map((c) => `${c.id}: ${c.provaPor}`).join(', ')
  return {
    ok: true,
    texto:
      `SPEC gravada: spec-proposta.json (a fonte até o ok; o spec.json nasce no ok do Jean) e SPEC.md gerado dele, ${md.length} caracteres, critérios ${ids}.` +
      `${trocados ? `\n\n⚠ ${trocados} valor(es) de segredo do projeto estavam no texto e foram trocados por •••• antes de gravar.` : ''}` +
      `${v.avisos.length ? `\n\n${v.avisos.join('\n')}` : ''}` +
      '\n\nPróximo passo: o ok do Jean, com aprovar_spec — que confere pelo spec.json, não pelo SPEC.md. Não edite o SPEC.md à mão; para mudar, chame escrever_spec de novo.'
  }
}

/** O corpo da seção "Experiência" do SPEC.md gerado (é o texto que o `spec.json` guarda em `experiencia`). */
function experienciaDoMd(md: string): string {
  const i = md.indexOf('\n## Experiência\n')
  if (i < 0) return ''
  const resto = md.slice(i + '\n## Experiência\n'.length)
  const fim = resto.indexOf('\n## ')
  return (fim < 0 ? resto : resto.slice(0, fim)).trim()
}

/**
 * O que o `aprovar_spec` precisa saber de um `spec.json` que veio do `escrever_spec`: o JSON e, quando o `SPEC.md` ou os critérios do
 * estado deixaram de bater com ele, o aviso. `null` = o spec.json não é daqui (ausente, de outra origem ou ilegível): o gate segue como
 * sempre, relendo o SPEC.md. O prefixo do SPEC.md é conferido pelo hash, porque depois do `escrever_spec` o arquivo só cresce pelo
 * código (devolução do Jean, contrato, ok); mudar o que foi gerado é edição manual.
 */
/** O JSON estruturado da SPEC: a proposta de antes do ok, ou o `spec.json` (já aprovado) quando a proposta não existe. */
function lerPropostaDaSpec(pasta: string): SpecJson | null {
  for (const nome of [ARQUIVO_SPEC_PROPOSTA, 'spec.json']) {
    try {
      const v = validarSpec(JSON.parse(readFileSync(join(pasta, nome), 'utf8')))
      if (v.ok) return v.valor
    } catch {
      // ausente ou ilegível: tenta o próximo
    }
  }
  return null
}

export function specEscritaPelaFerramenta(pasta: string, criteriosDoEstado: ReadonlyArray<{ id: string; texto: string }>): { spec: SpecJson; aviso: string } | null {
  const l = lerPropostaDaSpec(pasta)
  if (!l || l.origem !== 'escrever_spec' || !l.specMd) return null
  let md = ''
  try {
    md = readFileSync(join(pasta, ARQUIVO_SPEC), 'utf8').replace(/\r\n/g, '\n')
  } catch {
    md = ''
  }
  const prefixo = md.slice(0, l.specMd.chars)
  const mdIntacto = prefixo.length === l.specMd.chars && sha256(prefixo) === l.specMd.sha256
  const assinatura = (cs: ReadonlyArray<{ id: string; texto: string }>): string => cs.map((c) => `${c.id}: ${c.texto.trim().replace(/\s+/g, ' ')}`).join('\n')
  const criteriosIguais = assinatura(l.criterios) === assinatura(criteriosDoEstado)
  const aviso =
    mdIntacto && criteriosIguais
      ? ''
      : `\n\n⚠ ${mdIntacto ? 'Os critérios da atividade mudaram' : 'O SPEC.md mudou'} depois do escrever_spec: o gate seguiu pelo spec.json (a fonte) e ${mdIntacto ? 'o que foi registrado à mão nos critérios' : 'a edição manual'} NÃO vale. Para mudar a SPEC, chame escrever_spec de novo com ela inteira.`
  return { spec: l, aviso }
}


/** Uma decisão do time como a abertura da PO a grava em `<pasta da atividade>/card/<N>.decisoes.json` (ponte/card-na-abertura.mjs). */
export type DecisaoDoCardNaAbertura = { chave: string; origem: string; tipo: string; peso: string; resumo: string; citacao?: string; respondeA?: string | null; estado: string }

/**
 * As decisões que a plataforma gravou do card na abertura (`card/<N>.decisoes.json`, objeto `{ decisoes }` ou a lista pura). Sem a pasta, sem
 * arquivo ou com arquivo ilegível: lista vazia — a guarda de `aprovar_spec` só existe quando o arquivo existe, e arquivo torto não pode travar a SPEC.
 */
export function decisoesDoCardGravadasNaAbertura(pastaDaAtividade: string): DecisaoDoCardNaAbertura[] {
  const saida: DecisaoDoCardNaAbertura[] = []
  try {
    const pasta = join(pastaDaAtividade, 'card')
    for (const nome of readdirSync(pasta).sort()) {
      if (!/^\d{3,9}\.decisoes\.json$/.test(nome)) continue
      try {
        const o = JSON.parse(readFileSync(join(pasta, nome), 'utf8')) as unknown
        const lista = Array.isArray(o) ? o : (o as { decisoes?: unknown })?.decisoes
        if (!Array.isArray(lista)) continue
        for (const d of lista) {
          if (d && typeof d === 'object' && typeof (d as DecisaoDoCardNaAbertura).origem === 'string' && typeof (d as DecisaoDoCardNaAbertura).resumo === 'string') saida.push(d as DecisaoDoCardNaAbertura)
        }
      } catch {
        // arquivo ilegível: este card fica sem guarda
      }
    }
  } catch {
    // sem a pasta card/: nada a conferir
  }
  return saida
}

/** As decisões de regra ou escopo, com peso de decisão e ainda em vigor: as que a SPEC tem de citar (ou dizer por que nenhuma vale). */
export function decisoesQueExigemCitacao(pastaDaAtividade: string): DecisaoDoCardNaAbertura[] {
  return decisoesDoCardGravadasNaAbertura(pastaDaAtividade).filter((d) => (d.tipo === 'regra' || d.tipo === 'escopo') && d.peso === 'decisao' && d.estado !== 'sem-efeito' && d.estado !== 'substituida' && d.estado !== 'contestada')
}

/** O `card/<N>.decisoes.md` (todas as decisões, com a citação) que a abertura gravou ao lado do `.json`, se existir. */
export function arquivoComTodasAsDecisoes(pastaDaAtividade: string): string | null {
  try {
    const nome = readdirSync(join(pastaDaAtividade, 'card')).sort().find((n) => /^\d{3,9}\.decisoes\.md$/.test(n))
    return nome ? join(pastaDaAtividade, 'card', nome) : null
  } catch {
    return null
  }
}

/** A recusa de `aprovar_spec` quando o card tem decisões em vigor e a SPEC não cita nenhuma (nem diz "nenhuma"). */
export function textoDaRecusaDeDecisoesNaoCitadas(decisoes: DecisaoDoCardNaAbertura[], arquivoComTodas?: string | null, ferramenta: 'escrever_spec' | 'aprovar_spec' | 'aprovar_plano' = 'escrever_spec'): string {
  const linhas = decisoes.slice(0, 8).map((d) => `- ${d.origem} ${d.resumo.replace(/\s+/g, ' ').trim().slice(0, 200)}`)
  const mais = decisoes.length > 8 ? `\n- … e mais ${decisoes.length - 8} (a lista inteira está em card/*.decisoes.json, na pasta da atividade)` : ''
  return (
    `a SPEC não cita nenhuma decisão do time, e o card desta atividade registra ${decisoes.length} de regra ou escopo ainda em vigor:\n${linhas.join('\n')}${mais}\n${arquivoComTodas ? `Todas, com a citação literal, em ${arquivoComTodas}\n` : ''}` +
    `Chame ${ferramenta} de novo com ${ferramenta === 'escrever_spec' ? '`decisoesDoTime`' : 'o campo `decisoesDoTime`'} citando as que valem para esta atividade (origem como está acima), ou com UM item de origem "nenhuma" e, em \`texto\`, por que nenhuma decisão do card se aplica a esta atividade.`
  )
}

/**
 * O trecho do pedido de `revisar_mudanca` (review final) com as decisões do time que a SPEC cita: o diff é conferido contra cada uma. Vazio sem
 * `decisoesDoTime` no spec.json, ou só com o item "nenhuma". Pura.
 */
export function blocoDasDecisoesDoTimeNoReview(decisoes: ReadonlyArray<{ origem: string; texto: string }> | undefined): string[] {
  const valem = (decisoes ?? []).filter((d) => !ehNenhumaDecisao(d.origem))
  if (!valem.length) return []
  return [
    '',
    `**Decisões do time que valem nesta atividade** (${valem.length}):`,
    ...valem.map((d) => `- ${d.origem} ${d.texto}`),
    '',
    'Confira o diff contra cada uma. Código que contraria uma decisão do time é achado que bloqueia.'
  ]
}

/** A linha do cartão da SPEC quando ela veio pronta do Jean (`/exec-spec`) e a plataforma a leu sem a PO: ele sabe que o texto é o dele. */
export const LINHA_DA_SPEC_PRONTA_NO_CARTAO = 'A SPEC veio pronta do Jean (/exec-spec) e foi lida pela plataforma, sem a PO reescrever: o texto abaixo é o dele, só reorganizado nos campos do cartão.'

/** `aprovar_spec`: até quantos itens no "o que li" — é para agrupar, não listar cada leitura (D3(a)). */
export const MAXIMO_ITENS_DISCOVERY = 10
/** `aprovar_spec`: o teto de um item de qualquer lista do cartão. */
export const LIMITE_ITEM_SPEC_DO_GATE = TETOS_DOS_AGENTES.itemDaSpecNoGate

/** O esquema de `aprovar_spec` (movido de arquiteta.ts em 15/11, avaliação de 14/11, foco 7.1); os campos repartidos com outras ferramentas vêm de fora. */
export function esquemaAprovarSpec(c: CamposDosGates) {
  return {
          dentro: z
            .array(z.string())
            .describe('O escopo: o que a atividade vai mudar, um item por linha, curto.'),
          fora: z
            .array(z.string())
            .describe('O que fica de fora DE PROPÓSITO, um item por linha. Tirar algo do escopo por conta própria também é decisão: diga aqui e em "decisoes". ["nada"] se nada fica de fora.'),
          decisoes: z
            .array(z.string())
            .describe(
              'O campo mais importante deste gate: cada gap que você resolveu SEM perguntar, um por item, na forma "escolhi X em vez de Y, porque Z" — sobretudo os de escopo (rota pública ou autenticada, manter ou tirar algo que existe, uma fase de review a mais). É aqui que ele confirma ou troca antes de o plano nascer em cima disso. ["nada"] só quando a SPEC é literalmente o que ele pediu.'
            ),
          discovery_lido: z
            .array(z.string())
            .describe(`O que você leu para chegar à SPEC, AGRUPADO (pastas, arquivos-chave, a .IA) — até ${MAXIMO_ITENS_DISCOVERY} itens, não a lista de cada leitura.`),
          discovery_nao_verificado: z
            .array(z.string())
            .describe('O que você NÃO conseguiu confirmar e está tomando como premissa, um por item. ["nada"] se tudo foi verificado — mas o campo é sempre preenchido.'),
          contrato: c.contrato,
          criterios_prova: z
            .array(
              z.object({
                id: z.string().describe('O critério da SPEC: C1, C2…'),
                provaPor: z.enum(['tela', 'api', 'codigo']).describe('tela: a QA abre o sistema e confere; api: a QA chama o endpoint; codigo: só se prova lendo o código (fica para o review final).')
              })
            )
            .optional()
            .describe('G.29 — por onde se prova CADA critério (por alguém que não leu o código). Obrigatório quando a atividade tem PO (tipo e porte que não dispensam a PO): um item por critério. Sem PO é opcional (assume "codigo" e avisa). É o que decide se a QA existe.'),
          perguntas: z
            .array(
              z.object({
                id: z.string().min(1).max(20).describe('Um identificador curto e único ("p1", "filtro"): a resposta do Jean volta por ele.'),
                texto: z.string().min(10).max(TETOS_DOS_AGENTES.perguntaDaSpec).describe('A pergunta, em prosa curta, com o contexto mínimo para ele responder no cartão.'),
                opcoes: z
                  .array(
                    z.object({
                      rotulo: z.string().min(2).max(TETOS_DOS_AGENTES.rotuloDaOpcao).describe('O texto do botão.'),
                      porque: z.string().min(10).max(TETOS_DOS_AGENTES.porqueDaOpcao).describe('Por que esta é uma opção razoável — a legenda do botão.')
                    })
                  )
                  .min(2)
                  .max(5)
                  .describe('De 2 a 5 caminhos, como em perguntar_ao_jean.'),
                recomendacao: z.string().min(2).max(TETOS_DOS_AGENTES.rotuloDaOpcao).optional().describe('O "rotulo" (idêntico) da opção que você recomenda — a que você já tomou na SPEC.')
              })
            )
            .max(3)
            .optional()
            .describe('PENDENCIAS-V2 item 15 — até 3 perguntas que NÃO travam a SPEC (você já decidiu, com recomendação; o Jean confirma ou troca no mesmo clique do gate). Vão em spec.perguntas do cartão; as respostas voltam nesta ferramenta como respostas { id: texto }. O que trava a SPEC é perguntar_ao_jean, antes.'),
          conferencia: c.conferencia,
          fraseParaOJean: c.fraseParaOJean,
          decisoesDoTime: ESQUEMA_DECISOES_DO_TIME_NO_GATE
  }
}
export type ArgsAprovarSpec = z.infer<z.ZodObject<ReturnType<typeof esquemaAprovarSpec>>>

/** O handler de `aprovar_spec` (movido de arquiteta.ts sem mudar o comportamento; o fecho entra por `g`). */
export async function aprovarSpec(g: GanchosDosGates, args: ArgsAprovarSpec): Promise<BlocoDeResposta> {
  const { opts, atividades, texto, erro, papelDaPerna, ondeAPoOlhaAExperiencia, loginsDaFicha, primeiraVez, comSituacional } = g
  const { tetoComFolga, avisarTamanho, problemaFraseParaOJean, exigeContrato, declararContrato, objetivoParaOCartao, contratoParaOSpecJson, preparoDaConferencia, textoDaSpecNoGate, textoDaDevolucaoDoChat } = g
  const { dentro, fora, decisoes, discovery_lido, discovery_nao_verificado, contrato, fraseParaOJean, criterios_prova, perguntas: perguntasDoGate, conferencia, decisoesDoTime } = args
      // 14/11 (ponto 5 da avaliação da semana): os problemas do pedido voltam juntos, numa recusa só. Na semana de 09/11, 15 de 27
      // atividades tiveram duas ou mais recusas seguidas do aprovar_spec, cada uma dizendo um problema.
      const recusas: string[] = []
      const problemaFrase = problemaFraseParaOJean(fraseParaOJean)
      if (problemaFrase) recusas.push(problemaFrase)
      // Item 15: cada pergunta do gate tem id único e a recomendação aponta um rótulo de verdade (a mesma régua de `perguntar_ao_jean`).
      if (perguntasDoGate?.length) {
        const ids = new Set<string>()
        for (const p of perguntasDoGate) {
          const id = p.id.trim()
          if (ids.has(id)) recusas.push(`perguntas: o id "${id}" se repete — cada pergunta do gate tem um id único (é por ele que a resposta volta).`)
          ids.add(id)
          if (p.recomendacao && !p.opcoes.some((o) => o.rotulo === p.recomendacao)) {
            recusas.push(`perguntas["${id}"]: a recomendacao "${p.recomendacao}" não é o rótulo de nenhuma opção (${p.opcoes.map((o) => `"${o.rotulo}"`).join(', ')}) — copie o rótulo letra por letra.`)
          }
        }
      }
      const listas = { dentro, fora, decisoes, discovery_lido, discovery_nao_verificado }
      for (const [campo, lista] of Object.entries(listas)) {
        const itens = (Array.isArray(lista) ? lista : []).map((s) => String(s).trim()).filter(Boolean)
        if (itens.length === 0) {
          recusas.push(`"${campo}" veio vazio — escreva ao menos um item (["nada"] por extenso, quando for o caso).`)
        }
        for (const s of itens) if (s.length > LIMITE_ITEM_SPEC_DO_GATE && s.length <= tetoComFolga(LIMITE_ITEM_SPEC_DO_GATE)) avisarTamanho(`${campo}[]`, s.length, LIMITE_ITEM_SPEC_DO_GATE)
        const longo = itens.findIndex((s) => s.length > tetoComFolga(LIMITE_ITEM_SPEC_DO_GATE))
        if (longo >= 0) {
          recusas.push(`"${campo}[${longo}]" tem ${itens[longo].length} caracteres; o limite de um item é ${LIMITE_ITEM_SPEC_DO_GATE} — é um cartão, não a SPEC: o detalhe já está no SPEC.md.`)
        }
      }
      const semNada = (lista: string[]) => lista.map((s) => String(s).trim()).filter((s) => s && !ehNada(s))
      if (semNada(dentro).length === 0 && (Array.isArray(dentro) ? dentro : []).some((x) => String(x).trim())) recusas.push('"dentro" não pode ser "nada" — se a atividade não muda nada, ela não é uma atividade.')
      if (semNada(discovery_lido).length > MAXIMO_ITENS_DISCOVERY) {
        recusas.push(`"discovery_lido" com ${semNada(discovery_lido).length} itens; o limite é ${MAXIMO_ITENS_DISCOVERY} — agrupe por pasta ou assunto.`)
      }
      const impedimento = atividades.impedimentoParaOkSpec()
      if (impedimento) recusas.push(impedimento)
      const a = atividades.obterAtiva()
      if (!a) return erro('sem atividade ativa')
      // G.29 melhorias por agente, bloco 4 (itens 14, 15 e 17), SÓ na perna da PO — a Arquiteta sem PO escreve a própria SPEC e o plano
      // junto, e não passa por estas travas. Todas ANTES de acordar o Jean: a correção custa uma volta da PO, não um cartão dele.
      // Por quê (item da lista; a PO de 27/10 em "Arquivar tarefas" decidiu "arquivada vira um quarto estado da tarefa" depois de ler
      // `src/` por grep): decisão da PO é de comportamento; estrutura é da Arquiteta.
      const daPO = papelDaPerna().papel === 'po'
      // 20/11 (SPEC de passagem): a SPEC chegou PRONTA do Jean (`/exec-spec`) e a plataforma a leu sem a PO. Das travas da PO abaixo, duas só
      // existem para OBRIGAR a PO a fazer algo que aqui não houve e que não protege conteúdo, e ficam dispensadas enquanto a SPEC gravada for
      // a da passagem, intacta (`specVeioPronta`: se a PO a regravar depois de uma devolução, valem todas):
      //  - a estrutura nas "decisões": a PO não decide o "como" (é da Arquiteta); aqui as decisões são do Jean, que decide o que quiser;
      //  - ter olhado a experiência (`ver_tela`/`chamar_api`/`ler_legado`): existe para a PO não afirmar do produto o que não viu; aqui quem
      //    afirma é o Jean. Em troca o cartão diz, em "o que não consegui verificar", que a plataforma não olhou.
      // Continuam valendo, porque protegem conteúdo: tetos e forma (já conferidos em `validarEntradaDaSpec`), regressão na tela, a experiência
      // por escrito quando há critério de tela/API, a declaração de contrato (a procura de consumidores segue sendo da Arquiteta), os critérios
      // numerados e o `provaPor` de todos. As outras travas (`criterios_prova`, `experiencia`) são checadas como sempre.
      const veioPronta = daPO && specVeioPronta(a.pasta)
      // 15/11 (foco 1.1, M1b): spec.json vindo do `escrever_spec` é a FONTE — o gate confere por ele e não relê o SPEC.md por regex.
      // `aviso` não vazio = o SPEC.md (ou os critérios do estado) mudaram depois dele; o gate segue pelo JSON e avisa.
      const doEscrever = specEscritaPelaFerramenta(a.pasta, a.criterios ?? [])
      const criteriosDaSpec = doEscrever ? doEscrever.spec.criterios.map((c) => ({ id: c.id, texto: c.texto })) : (a.criterios ?? [])
      let specMd = ''
      if (daPO) {
        try {
          specMd = readFileSync(join(a.pasta, ARQUIVO_SPEC), 'utf8')
        } catch {
          specMd = ''
        }
        const vocabularioDoPedido = vocabularioDoPedidoDaAtividade(a)
        const estrutura = veioPronta
          ? null
          : problemaDeEstruturaNasDecisoes(semNada(decisoes), undefined, vocabularioDoPedido) ??
            (doEscrever ? null : problemaDeEstruturaNasDecisoes(decisoesDaSecaoDecidiSozinha(specMd), (n) => `item ${n} da seção "Decidi sozinha" do SPEC.md`, vocabularioDoPedido))
        if (estrutura) recusas.push(estrutura)
      }
      // Item 4 da reavaliação (2026-10-25): desenvolvimento num projeto com vários repositórios só leva a SPEC ao Jean
      // com a declaração de contrato. Conferida ANTES de acordá-lo, como as outras recusas; a seção entra no SPEC.md já
      // aqui, para o tamanho dele no ok (D5) incluí-la.
      // REIN 27/10 23:57: a PO não tem procurar_consumidores — na perna dela o gate pede só `muda`, `o_que` e `confirmar_pela_arquiteta`,
      // e grava o contrato PENDENTE para a Arquiteta completar em `aprovar_plano`. A Arquiteta sem PO segue com a regra de sempre.
      const declarado = exigeContrato(opts, a) ? declararContrato(opts, atividades, contrato, { daPO }) : null
      if (declarado && !declarado.ok) recusas.push(declarado.mensagem)
      // 22/12: a Arquiteta sem PO (que não tem `escrever_spec`) cita as decisões do time AQUI, com os mesmos tetos e a mesma regra do "nenhuma". Na perna da PO o
      // campo é ignorado: ela cita por `escrever_spec`, e o que a PO passava a aceitar aqui mudaria uma atividade com PO.
      const doTimeDaArquiteta = daPO ? null : conferirDecisoesDoTime(decisoesDoTime)
      if (doTimeDaArquiteta) recusas.push(...doTimeDaArquiteta.problemas)
      const spec: SpecDoGate = {
        objetivo: doEscrever?.spec.objetivo ?? objetivoParaOCartao(a),
        dentro: semNada(dentro),
        fora: semNada(fora),
        criterios: criteriosDaSpec,
        decisoes: semNada(decisoes),
        ...(doEscrever?.spec.decisoesDoTime?.length ? { decisoesDoTime: doEscrever.spec.decisoesDoTime } : doTimeDaArquiteta?.itens.length ? { decisoesDoTime: doTimeDaArquiteta.itens } : {}),
        // 14/11 (ponto 6): o que a plataforma VIU a PO ler no legado (ler_legado) entra na lista sozinho — o Jean aprova sabendo se o
        // comportamento de hoje foi olhado, sem a PO precisar declarar.
        lido: [
          ...(veioPronta ? [LINHA_DA_SPEC_PRONTA_NO_CARTAO] : []),
          ...semNada(discovery_lido),
          ...((a.leiturasDoLegado ?? []).filter((l) => l.ok).length
            ? [`legado lido pela plataforma (ler_legado): ${[...new Set((a.leiturasDoLegado ?? []).filter((l) => l.ok).flatMap((l) => l.rotas))].slice(0, 8).join(', ')}`]
            : [])
        ],
        naoVerificado: semNada(discovery_nao_verificado),
        ...(declarado?.ok ? { contrato: declarado.contrato } : {}),
        // Item 15 da PENDENCIAS-V2: a pergunta que não trava a SPEC vai junto no cartão — um clique em vez de dois cartões em série.
        ...(perguntasDoGate?.length ? { perguntas: perguntasDoGate.map((p) => ({ id: p.id.trim(), texto: p.texto.trim(), opcoes: p.opcoes.map((o) => ({ rotulo: o.rotulo, porque: o.porque })), ...(p.recomendacao ? { recomendacao: p.recomendacao } : {}) })) } : {})
      }
      // G.29: o `spec.json` é montado ANTES de acordar o Jean — `provaPor` faltando (com PO) ou critério inventado é recusa
      // barata; depois do ok só falta carimbar a data e gravar. Atividade de antes do G.29 (sem tipo/porte) não tem spec.json.
      const criteriosProvaDaSpec = doEscrever ? doEscrever.spec.criterios.map((c) => ({ id: c.id, provaPor: c.provaPor })) : criterios_prova
      const specJson = a.tipo && a.porte
        ? montarSpecJson({ ...a, criterios: criteriosDaSpec }, {
            objetivo: spec.objetivo,
            dentro: spec.dentro,
            fora: spec.fora,
            decisoes: spec.decisoes,
            contrato: declarado?.ok ? contratoParaOSpecJson(declarado.contrato) : a.contrato ? contratoParaOSpecJson(a.contrato) : (doEscrever?.spec.contrato ?? null),
            criteriosProva: criteriosProvaDaSpec,
            // O que a Arquiteta declarou fica no spec.json: o plano e o review conferem por ele (a PO grava o dela mais abaixo, pelo `escrever_spec`).
            ...(doTimeDaArquiteta?.itens.length ? { decisoesDoTime: doTimeDaArquiteta.itens } : {}),
            aprovadaEm: new Date().toISOString()
          })
        : null
      if (specJson && !specJson.ok) recusas.push(specJson.erro)
      // M1b: do que o `escrever_spec` gravou entram as decisões estruturadas, a origem e o hash do SPEC.md gerado (o ok regrava o spec.json com eles).
      if (doEscrever && specJson?.ok) {
        if (doEscrever.spec.decidiSozinha.length) specJson.valor.spec.decidiSozinha = doEscrever.spec.decidiSozinha
        if (doEscrever.spec.decisoesDoTime?.length) specJson.valor.spec.decisoesDoTime = doEscrever.spec.decisoesDoTime
        specJson.valor.spec.origem = 'escrever_spec'
        if (doEscrever.spec.specMd) specJson.valor.spec.specMd = doEscrever.spec.specMd
      }
      // Itens 15 e 17 (perna da PO): a seção "Experiência" quando algum critério é tela/api (a QA prova o que ela descreve e o Jean a
      // reconhece no gate); as "Perguntas para a Arquiteta" que a PO deixou em vez de decidir; e o AVISO (não recusa) de critério técnico.
      let avisoDosCriterios = doEscrever?.aviso ?? ''
      if (daPO && specJson?.ok) {
        const idsDeTelaOuApi = specJson.valor.spec.criterios.filter((c) => c.provaPor === 'tela' || c.provaPor === 'api').map((c) => c.id)
        // 11/11 (7.3): regressão é da suíte — recusa antes de acordar o Jean (criteriosDeRegressaoNaTela).
        const regressao = criteriosDeRegressaoNaTela(specJson.valor.spec.criterios)
        if (regressao.length) recusas.push(textoDaRecusaDeRegressao(regressao))
        let experiencia: string | null = doEscrever ? (doEscrever.spec.experiencia ?? null) : experienciaDaSpec(specMd)
        // Com spec.json do escrever_spec a experiência já foi conferida na escrita (a mesma régua): não se relê o SPEC.md.
        if (idsDeTelaOuApi.length && !doEscrever) {
          const exp = avaliarExperiencia(specMd, idsDeTelaOuApi)
          if (!exp.ok) recusas.push(exp.mensagem)
          else experiencia = exp.texto
        }
        // Avaliação de 30/10 (C4, PO): 0 `ver_tela`/`chamar_api` em 4 atividades, e a SPEC afirmou coisas do produto que não eram verdade
        // (a página 2 da GET /produtos "dá 422", desatualizado). Com critério de tela/API e nada olhado, recusa dizendo ONDE olhar; sem ficha
        // do navegador nem API conhecida, avisa.
        // 14/11 (ponto 6): o GET assinado no legado (`ler_legado`) também conta como olhar a experiência de hoje.
        if (idsDeTelaOuApi.length && !veioPronta && !((a.experienciaOlhada?.verTela ?? 0) + (a.experienciaOlhada?.chamarApi ?? 0) + (a.experienciaOlhada?.lerLegado ?? 0))) {
          const onde = ondeAPoOlhaAExperiencia()
          if (onde.urls.length || onde.apis.length) {
            recusas.push(
              `${idsDeTelaOuApi.join(', ')} se prova por tela ou API e você ainda não olhou a experiência nesta atividade (nenhum ver_tela nem chamar_api que deu certo). O discovery da PO é da experiência (avaliação de 30/10, C4): ` +
                `${onde.urls.length ? `abra a tela com ver_tela em ${onde.urls.map((u) => `\`${u}\``).join(' ou ')}${loginsDaFicha().length ? ` (entrar_como: ${loginsDaFicha().join(' | ')})` : ''}` : ''}` +
                `${onde.urls.length && onde.apis.length ? '; ' : ''}${onde.apis.length ? `serve um chamar_api GET em ${onde.apis.map((u) => `\`${u}\``).join(' ou ')}` : ''}. ` +
                'Confira o que a SPEC afirma sobre o produto de hoje e chame aprovar_spec de novo.'
            )
          } else
            avisoDosCriterios += `\n\n⚠ ${idsDeTelaOuApi.join(', ')} se prova por tela ou API e você não olhou a experiência (ver_tela/chamar_api): esta atividade não tem ficha do navegador nem API conhecida, então o gate seguiu — diga em discovery_nao_verificado o que a SPEC afirma do produto sem ter visto.`
        }
        if (experiencia?.trim()) specJson.valor.spec.experiencia = experiencia.slice(0, TETO_DA_EXPERIENCIA_NO_SPEC_JSON)
        const perguntas = doEscrever ? (doEscrever.spec.perguntasParaArquiteta ?? []) : perguntasParaArquitetaDaSpec(specMd)
        if (perguntas.length) specJson.valor.spec.perguntasParaArquiteta = perguntas
        // 15/11 (avaliação de 14/11, item H1): era `=` e apagava o aviso da experiência acima; os dois avisos seguem juntos.
        avisoDosCriterios += textoDoAvisoDeCriterios(avisosDeCriteriosTecnicos(criteriosDaSpec))
      }
      // 21/12: o card tem decisão do time em vigor (regra ou escopo) e a SPEC não a cita nem diz que nenhuma vale: recusa ANTES de acordar o Jean.
      // Sem `card/<N>.decisoes.json` (atividade sem card, card não lido, SPEC de passagem) não há guarda: a decisão só vale se a plataforma a registrou.
      if (daPO && !veioPronta) {
        const exigidas = decisoesQueExigemCitacao(a.pasta)
        if (exigidas.length && !(doEscrever?.spec.decisoesDoTime?.length)) recusas.push(textoDaRecusaDeDecisoesNaoCitadas(exigidas, arquivoComTodasAsDecisoes(a.pasta)))
      }
      // 22/12: a mesma guarda vale para a SPEC que a Arquiteta escreve (atividade sem PO), por `decisoesDoTime` DESTA ferramenta. A SPEC que a passagem gravou
      // sem PO, intacta, segue dispensada (é o texto do Jean).
      // Só em atividade SEM PO (`comPo !== true`), como em `aprovar_plano`: na que tem PO a citação é dela, por `escrever_spec`, e uma chamada da Arquiteta a esta
      // ferramenta não pode passar a ser recusada por uma regra que não é a dela.
      if (!daPO && a.comPo !== true && !specDaPassagemSemPoIntacta(a.pasta)) {
        const exigidas = decisoesQueExigemCitacao(a.pasta)
        if (exigidas.length && !doTimeDaArquiteta?.itens.length) recusas.push(textoDaRecusaDeDecisoesNaoCitadas(exigidas, arquivoComTodasAsDecisoes(a.pasta), 'aprovar_spec'))
      }
      if (recusas.length) {
        const mensagem = juntarProblemas('neste pedido', recusas)
        return erro(`${/NADA foi enviado ao Jean/i.test(mensagem) ? mensagem : `${mensagem} Nada foi enviado ao Jean.`}${doEscrever?.aviso ?? ''}`)
      }
      // G.29: o cartão leva o `provaPor` de cada critério (selo "tela | API | código" na plataforma) — o Jean aprova a SPEC
      // sabendo por onde cada critério será provado. Só o que a Arquiteta DECLAROU entra: o "codigo" que `montarSpecJson` assume
      // sem PO é premissa da ferramenta, não decisão, e um selo diria o contrário. (Já validado por `montarSpecJson` acima.)
      const provaDeclarada = new Map((criteriosProvaDaSpec ?? []).map((p) => [p.id.trim().toUpperCase(), p.provaPor]))
      spec.criterios = spec.criterios.map((c) => {
        const provaPor = provaDeclarada.get(c.id.toUpperCase())
        return provaPor ? { ...c, provaPor } : c
      })
      // 02/11 (testes por etapa): a SPEC como foi PROPOSTA ao Jean, gravada antes do cartão. O `spec.json` só nasce no ok — e uma
      // rodada de teste que para na SPEC (`ate: spec`) fecha com o cartão aberto, sem ok: o `medir` lê esta para conferir a SPEC.
      if (specJson?.ok) {
        try {
          writeFileSync(join(a.pasta, 'spec-proposta.json'), `${JSON.stringify(specJson.valor.spec, null, 2)}\n`, 'utf8')
        } catch {
          // só registro: sem ele o medir cai no spec.json, como antes
        }
      }
      // 14/11 (ponto 3, mudança 1): o chat confere antes do Jean (uma volta só).
      const conf = preparoDaConferencia(a, 'gate-spec', conferencia, daPO ? 'a PO' : 'a Arquiteta')
      if (!conf.ok) return erro(conf.mensagem)
      const resposta = await opts.perguntar({
        tipo: 'gate-spec',
        natureza: 'aprovacao',
        rotulo: 'Aprovação · SPEC',
        // 17/11 (noite): o escopo que cita arquivo fora do "escrita só em" de um repositório vai dito no cartão (ver `escopoForaDaEscrita`).
        texto: [veioPronta ? `_${LINHA_DA_SPEC_PRONTA_NO_CARTAO}_` : '', textoDaSpecNoGate(spec), avisoDoEscopoForaDaEscrita(escopoForaDaEscrita([...spec.dentro, ...(doEscrever?.spec.dentro ?? [])], opts.projeto.repositorios ?? [], existsSync, arquivosVersionadosComONome), 'jean')].filter(Boolean).join('\n\n'),
        frase: fraseParaOJean,
        spec,
        ...conf.campos
      })
      if (resposta.porChat) {
        atividades.registrarConferenciaDoChat('gate-spec', resposta.texto)
        return texto(textoDaDevolucaoDoChat('aprovar_spec', resposta.texto))
      }
      atividades.registrarConferenciaDoChat('gate-spec', null)
      // Item 15: as respostas às perguntas do gate voltam à PO junto com o ok (ou a devolução), por id. Sem `respostas` (ponte ou web
      // anteriores a isto, ou o Jean não as respondeu) a ferramenta diz quais ficaram sem resposta, em vez de fingir que foram respondidas.
      const respostasDoGate = perguntasDoGate?.length
        ? `\n\n**Respostas às perguntas do gate:**\n${perguntasDoGate.map((p) => `- ${p.id.trim()}: ${resposta.respostas?.[p.id.trim()]?.trim() || '(sem resposta — vale a sua recomendação; se era decisão dele, perguntar_ao_jean)'}`).join('\n')}`
        : ''
      if (resposta.aprovado !== true) {
        const r = atividades.devolverSpec(resposta.texto)
        if (!r.ok) return erro(r.mensagem)
        const resultado = texto(
          `O Jean NÃO aprovou a SPEC. O que ele respondeu (já gravado no SPEC.md, seção "Devolução do Jean"):\n\n${resposta.texto}${respostasDoGate}\n\n` +
            'Volte ao discovery de verdade — releia o que for preciso e confira a premissa que caiu —, revise a SPEC com registrar_atividade e peça o ok de novo com aprovar_spec. Não vá para definir_fases antes disso. ' +
            'Se a revisão muda critérios, registre a seção "Como saber que ficou certo" de novo, com a lista INTEIRA (C1 a Cn, "- Cn: texto"): é dela que sai o cartão do próximo gate. Uma seção de revisão com outro nome deixa o cartão com os critérios velhos.' + avisoDosCriterios
        )
        return primeiraVez('arquiteta:gate-recusa', a.slug)
          ? comSituacional(resultado, 'arquiteta:gate-recusa')
          : resultado
      }
      const r = atividades.aprovarSpec(
        resposta.texto,
        false,
        (perguntasDoGate ?? []).map((p) => ({ pergunta: p.texto.trim(), resposta: resposta.respostas?.[p.id.trim()]?.trim() ?? '' }))
      )
      if (!r.ok) return erro(r.mensagem)
      // G.29: a SPEC aprovada vira `spec.json` — a passagem para quem planeja (Arquiteta), prova (QA) e executa (techlead).
      const aprovadaAgora = atividades.obterAtiva()
      const notaDoSpecJson = specJson?.ok && aprovadaAgora ? gravarSpecJson(aprovadaAgora, { ...specJson.valor.spec, aprovadaEm: aprovadaAgora.specAprovadaEm ?? specJson.valor.spec.aprovadaEm }, specJson.valor.avisos) : ''
      return texto(
        `O Jean aprovou a SPEC. O que ele disse: ${resposta.texto}${respostasDoGate}\n\n${r.mensagem} ` +
          `As respostas e o comentário dele estão escritos no SPEC.md (seção "Decisões do Jean no ok") e valem como parte da SPEC aprovada: o plano os cumpre. Agora o plano: o discovery do COMO e definir_fases.${notaDoSpecJson}${avisoDosCriterios}`
      )
}
