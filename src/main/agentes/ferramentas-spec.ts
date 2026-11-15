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
import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { z } from 'zod'
import { ARQUIVO_SPEC, ehNada } from '../atividades'
import type { Criterio } from '../criterios'
import { DESCRICAO_ESCREVER_SPEC } from './descricoes'
import { PROVAS_POR, validarSpec, type SpecJson } from './estado'
import { avisosDeCriteriosTecnicos, avaliarExperiencia, criteriosDeRegressaoNaTela, motivosDeEstrutura, TETO_DAS_PERGUNTAS_PARA_ARQUITETA, TETO_DE_UMA_PERGUNTA_PARA_ARQUITETA, textoDoAvisoDeCriterios } from './ferramentas-po'
import { mascararSegredosConhecidos, segredosDoProjeto } from './ferramentas-qa'
import type { ContextoDeAgentes, Resposta } from './ferramentas-techlead'
import { montarSpecJson } from './ferramentas-triagem'

export { DESCRICAO_ESCREVER_SPEC }

/** O arquivo de pré-ok que o `aprovar_spec` já usa (02/11, testes por etapa): a SPEC como foi PROPOSTA, no formato do SpecJson. */
export const ARQUIVO_SPEC_PROPOSTA = 'spec-proposta.json'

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
    .describe('Se a atividade muda contrato entre repositórios (rota, campo, retorno): muda e o que muda. O aprovar_spec ainda pede a declaração própria dele.')
}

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
}

const limpar = (lista: readonly string[] | undefined): string[] => (lista ?? []).map((s) => String(s).replace(/\s+/g, ' ').trim()).filter(Boolean)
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

/**
 * Valida a entrada INTEIRA e devolve todos os problemas juntos (a recusa em lote do `aprovar_spec`: cada volta custa uma regeração da
 * SPEC). Sem problema, devolve a entrada normalizada (ids em maiúsculas, textos aparados).
 */
export function validarEntradaDaSpec(e: EntradaEscreverSpec): { ok: true; entrada: EntradaEscreverSpec; avisos: string[] } | { ok: false; problemas: string[] } {
  const T = TETOS_DA_SPEC_ESTRUTURADA
  const problemas: string[] = []
  const avisos: string[] = []
  const objetivo = (e.objetivo ?? '').trim()
  if (objetivo.length < 20) problemas.push('objetivo: escreva o resultado que se busca e por quê, em duas a cinco frases.')
  else if (objetivo.length > T.objetivo) problemas.push(`objetivo: ${objetivo.length} caracteres; o teto é ${T.objetivo}.`)
  const contexto = (e.contexto ?? '').trim()
  if (contexto.length > T.contexto) problemas.push(`contexto: ${contexto.length} caracteres; o teto é ${T.contexto} — detalhe de discovery não entra na SPEC.`)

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
    const motivos = motivosDeEstrutura(d)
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

  const entrada: EntradaEscreverSpec = {
    objetivo,
    ...(contexto ? { contexto } : {}),
    dentro,
    fora,
    experiencia,
    criterios: criterios as EntradaEscreverSpec['criterios'],
    decidiSozinha: decidi,
    perguntasParaArquiteta: perguntas,
    ...(e.contrato ? { contrato: { muda: e.contrato.muda, ...(e.contrato.oQue?.trim() ? { oQue: e.contrato.oQue.trim() } : {}) } } : {})
  }
  // Segunda régua, sobre o texto gerado: a mesma `avaliarExperiencia` do gate (cenário por critério numa linha com o id), só para não
  // divergir do que o `aprovar_spec` já exigia. O que ela acha a mais entra na lista.
  if (!problemas.length && idsDeTelaOuApi.length) {
    const exp = avaliarExperiencia(gerarSpecMd('x', entrada), idsDeTelaOuApi)
    if (!exp.ok) problemas.push(exp.mensagem.split('\n\n')[0]!)
    else if (exp.texto.length > T.experiencia) problemas.push(`experiencia: ${exp.texto.length} caracteres no SPEC.md; o teto é ${T.experiencia}.`)
  }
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
  const v = validarEntradaDaSpec(entradaBruta)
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
  ctx.emitir({ event: 'spec-escrita', ator: 'po', criterios: criterios.length, chars: md.length })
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

