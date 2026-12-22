/**
 * G.29 (docs/PLANO-G29.md §3 e §4.2) — `responder_triagem` e os ARQUIVOS DO PLANO que a Arquiteta escreve: `spec.json`
 * (quando o Jean aprova a SPEC) e `plano.json` (quando ela define ou acrescenta fases), mais as conferências de plano que
 * as descrições das ferramentas prometem (`problemasDoPlano`) e o cálculo de "a QA existe nesta atividade?" (`decidirQa`).
 *
 * Por que o plano junto da triagem: é a mesma Arquiteta, e `responder_triagem` com decisão "fase" É um `acrescentar_fase`
 * (origem triagem) que também grava `plano.json` — duas ferramentas, um caminho só para acrescentar, sem copiar a regra.
 */
import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { z } from 'zod'
import { RE_ARQUIVO_DA_ATIVIDADE, type Atividade } from '../atividades'
import {
  acrescentarFaseNoPlano,
  acrescentarPendencias,
  completarProvaPor,
  escreverPlano,
  escreverSpec,
  gravarParalelizavelNoPlano,
  lerPendencias,
  lerPlano,
  lerSpec,
  listarAchados,
  marcarDestinoDoAchado,
  MODELO_PADRAO_DA_QA,
  MODELOS_DA_QA_NO_PLANO,
  qaPedeMotivo,
  NIVEIS_DE_ACHADO,
  responderTriagem as gravarRespostaDaTriagem,
  triagemAberta,
  type ModeloDaQa,
  type PlanoJson,
  type ProvaPor,
  type Resultado,
  type SpecJson
} from './estado'
import { TETOS_DOS_AGENTES } from './descricoes'
import { recusaDeFasesSoDeDocumentacao } from './documentacao'
import { avisoDaFasePresaNoVermelho, problemaDosPadroes, type ContextoDeAgentes, type Resposta } from './ferramentas-techlead'
import { criteriosCitadosNoTexto, hostsDeProvaDoProjeto } from './ferramentas-qa'

const recusa = (texto: string): Resposta => ({ ok: false, texto })
const sucesso = (texto: string): Resposta => ({ ok: true, texto })

/** Os tetos de uma fase acrescentada — os mesmos de `acrescentar_fase` (G.25 §12 item 3): motivo 300, instrução 800, teste 300. */
export const TETO_INSTRUCAO: number = TETOS_DOS_AGENTES.instrucaoDaFase
export const TETO_TESTE: number = TETOS_DOS_AGENTES.testeDaFase
export const TETO_MOTIVO: number = TETOS_DOS_AGENTES.motivoDaFase

// ---------------------------------------------------------------------------------------------------------------------
// responder_triagem
// ---------------------------------------------------------------------------------------------------------------------

const FASE_DA_TRIAGEM = z.object({
  nome: z.string().min(2).describe('Nome curto da fase.'),
  instrucao: z
    .string()
    .describe(
      `Instrução completa e atômica para o dev — o QUE fazer e COMO entregar, até ${TETO_INSTRUCAO} caracteres. O techlead não vê o seu raciocínio: o que ele precisa saber está aqui.`
    ),
  teste: z
    .string()
    .describe(`COMO saber que passou, até ${TETO_TESTE} caracteres; o comando entre crases.`),
  atende: z
    .union([z.array(z.string()), z.string()])
    .optional()
    .describe(
      'Os critérios (Cn) que a fase deixa observáveis; [] ou "nada" só para infraestrutura. Obrigatório quando a SPEC tem critérios (salvo documentação).'
    ),
  depende: z
    .array(z.number().int().min(1))
    .optional()
    .describe(
      'Números de fases que precisam estar ok antes; [] (padrão) pode rodar em paralelo. Pode citar uma fase nova desta mesma chamada que vem ANTES na lista.'
    ),
  comoProvar: z
    .string()
    .optional()
    .describe(
      'Como a QA prova o que a fase entrega, quando ela deixa um critério de tela ou API observável.'
    ),
  repositorio: z.string().optional().describe('O repositório, em projeto com vários.'),
  tipo: z
    .enum(['ambiente'])
    .optional()
    .describe('"ambiente": fase SEM executor — publicar, republicar, conferir ou provar no servidor; o techlead a cumpre com as ferramentas de ambiente. Obrigatório quando a instrução manda publicar/enviar ao servidor: o dev não tem ferramenta de ambiente.'),
  padroes: z
    .array(z.string())
    .optional()
    .describe(
      `G.29 melhorias por agente, bloco 1 — as convenções do projeto que a fase segue, cada uma com a fonte ("CLAUDE.md: todo comando novo entra na linha de uso", "como bin/tarefa.js faz com o comando prazo: caso de CLI em testar.mjs"), até ${TETOS_DOS_AGENTES.padroesPorFase} itens de ${TETOS_DOS_AGENTES.padrao} caracteres; ou ["nenhum: <porquê>"]. Obrigatório em fase de código quando o repositório tem CLAUDE.md ou .IA com conteúdo: é o que o dev lê e o techlead cobra.`
    )
})

export const ESQUEMA_RESPONDER_TRIAGEM = {
  decisao: z
    .enum(['fase', 'pendencia', 'jean', 'encerrar'])
    .describe(
      'fase (correção no escopo, agora; republicar é fase tipo "ambiente") | pendencia (fica para o fechamento; publicação adiada precisa dizer "publicação" no título ou no motivo, e só libera a entrega quando ela não vai à QA) | jean (muda escopo ou risco de produção: só depois de perguntar_ao_jean nesta perna) | encerrar (a prova mostrou que o plano não se cumpre e NENHUM código foi escrito: a plataforma dispensa as fases pendentes e leva a atividade ao fechamento, sem QA e sem merge; só depois de perguntar_ao_jean nesta perna; exige "evidencia" e "fases_que_nao_rodam").'
    ),
  fases: z
    .array(FASE_DA_TRIAGEM)
    .optional()
    .describe(
      'Com decisao "fase" — ou "jean", quando a resposta dele pede fase: as fases a acrescentar (origem triagem), na ordem em que o techlead as roda.'
    ),
  pendencias: z
    .array(
      z.object({
        titulo: z
          .string()
          .describe(`O que ficou, até ${TETOS_DOS_AGENTES.tituloDaPendencia} caracteres.`),
        motivo: z
          .string()
          .describe(
            `Por que fica para depois, até ${TETOS_DOS_AGENTES.motivoDaPendencia} caracteres — vai no boletim.`
          ),
        achados: z.array(z.string()).optional().describe('Ids a-N da fila que ela leva.'),
        nivel: z.enum(NIVEIS_DE_ACHADO).describe('bloqueia | corrige | endurece | nit.')
      })
    )
    .optional()
    .describe(
      'Com decisao "pendencia" — ou "jean", quando a resposta dele adia algo: o que fica para o fechamento. Sem atividade nova ainda — o fechamento decide o que vira atividade (registrar_pendencias).'
    ),
  texto: z
    .string()
    .describe(
      `A decisão em palavras e o porquê (até ${TETOS_DOS_AGENTES.textoDaTriagem} caracteres): é o que o techlead lê no lugar do seu raciocínio. Com decisao "jean", a resposta dele entra aqui.`
    ),
  // 16/11 (rodada 7 da REIN): o desfecho "parar sem código" não tinha como ser cumprido (fase pendente trava toda entrega e ninguém dispensa fase).
  evidencia: z
    .string()
    .optional()
    .describe('Só com decisao "encerrar": a prova que sustenta parar (o arquivo em provas/, a saída medida), até 1500 caracteres. O motivo é o "texto".'),
  fases_que_nao_rodam: z
    .array(z.number().int().min(1))
    .optional()
    .describe('Só com decisao "encerrar": TODAS as fases ainda pendentes (nenhuma pode ter rodado nem tocado arquivo de código). Elas ficam dispensadas, não "já existia".'),
  // 16/11 (rodada 8 da REIN): a triagem acrescentou as fases 5 e 6 no lugar das 3 e 4, e nada fechou as velhas: o dev da 5 parou em `naoTocar` (a 3 pendente era dona
  // dos mesmos arquivos) e o techlead fechou a 3 com `ja_existia`, que é falso.
  substitui: z
    .array(z.number().int().min(1))
    .optional()
    .describe(
      'Com decisao "fase" ou "jean" que acrescenta fases: as fases PENDENTES do plano que as novas substituem (sem código tocado). A plataforma as fecha na hora como dispensadas (não rodam, não são "já existia") e elas deixam de ser donas de arquivo. Em curso, já ok ou com código: recusa.'
    ),
  // 09/11 (prova do preview ctrle): a QA abriu a fase 2 "Corrigir C1"; a triagem resolveu o C1 com as fases 3 a 5 e a fase 2 ficou
  // pendente, rodou no fim com a instrução velha e o dev perguntou o que fazer. A triagem dá destino a ela.
  fases_da_qa: z
    .array(z.object({ numero: z.number().int().min(1), destino: z.enum(['substituida', 'mantida']) }))
    .optional()
    .describe(
      'Com decisao "fase", quando há fase de correção da QA (origem qa) PENDENTE para um critério que as fases novas também atendem: o destino de cada uma — "substituida" (as fases novas cobrem o critério; ela não roda e o techlead a fecha com julgar_fase ja_existia: true) ou "mantida" (ela ainda roda depois das novas). A resposta recusa sem isto e lista as fases.'
    ),
  // Rodada 0 dos vendedores (08/11): o Jean decidiu "C2 e C3 provados pela suíte", mas o spec.json seguiu com tela/api e a QA da
  // rodada 2 testou os dois de novo no preview que não os alcança.
  criterios_por_codigo: z
    .array(z.string())
    .optional()
    .describe(
      'Só com decisao "jean": os critérios (Cn) que a resposta dele manda provar pelo CÓDIGO (suíte, teste) em vez de tela/API. A plataforma troca o provaPor no spec.json: a QA não os testa mais, e o review final responde por eles.'
    ),
  // 14/11 (ponto 1 da avaliação da semana): o critério que o Jean mudou no meio da atividade não chegava ao spec.json, e a QA provava o texto
  // velho — duas rodadas na 7.5, e num caso o dev mudou o código para caber num roteiro que contradizia a SPEC.
  criterios_reescritos: z
    .array(z.object({ id: z.string().describe('O critério (Cn).'), texto: z.string().describe('O texto novo, como o Jean decidiu (até 600 caracteres).') }))
    .optional()
    .describe(
      'Só com decisao "jean": os critérios cujo TEXTO a resposta dele muda. A plataforma reescreve o texto no spec.json e na atividade — a QA da rodada seguinte prova o texto novo. O provaPor não muda (para isso, criterios_por_codigo).'
    )
}

/** 14/11: reescreve o texto de critérios do spec.json (decisão do Jean na triagem). Recusa id que a SPEC não tem; nada é gravado. */
export function reescreverCriteriosDaSpec(pasta: string, itens: ReadonlyArray<{ id: string; texto: string }>): Resultado<Array<{ id: string; texto: string }>> {
  const s = lerSpec(pasta)
  if (!s.ok) return s
  if (!s.valor) return { ok: false, erro: 'sem spec.json: não há critério a reescrever.' }
  const pedidos = itens.map((x) => ({ id: x.id.trim().toUpperCase(), texto: x.texto.trim() }))
  const existem = new Set(s.valor.criterios.map((c) => c.id.toUpperCase()))
  const faltam = pedidos.filter((x) => !existem.has(x.id)).map((x) => x.id)
  if (faltam.length) return { ok: false, erro: `"criterios_reescritos" cita ${faltam.join(', ')}, que a SPEC não tem (ela tem ${[...existem].join(', ')}).` }
  const vazio = pedidos.find((x) => x.texto.length < 10 || x.texto.length > 720)
  if (vazio) return { ok: false, erro: `"criterios_reescritos": o texto de ${vazio.id} precisa ter de 10 a 600 caracteres — o critério inteiro, como o Jean decidiu.` }
  const porId = new Map(pedidos.map((x) => [x.id, x.texto]))
  const criterios = s.valor.criterios.map((c) => (porId.has(c.id.toUpperCase()) ? { ...c, texto: porId.get(c.id.toUpperCase()) as string } : c))
  const g = escreverSpec(pasta, { ...s.valor, criterios })
  if (!g.ok) return g
  return { ok: true, valor: criterios.filter((c) => porId.has(c.id.toUpperCase())).map((c) => ({ id: c.id, texto: c.texto })) }
}

/** Por onde se prova um critério que nasceu numa revisão sem `provaPor`, pelo texto dele. O cartão do plano diz que foi inferido. */
export function provaPorInferida(texto: string): ProvaPor {
  if (/\b(tela|bot[aã]o|campo|cliq\w*|clic\w*|formul[aá]rio|aparece|mostra|exibe|card|modal|lista|m[aá]scara|mensagem)\b/i.test(texto)) return 'tela'
  if (/\b(rota|endpoint|api|GET|POST|PUT|PATCH|DELETE|status\s*\d{3}|json|http)\b/.test(texto)) return 'api'
  return 'codigo'
}

/**
 * 14/11 (ponto 3, mudança 4): no ok do plano, os critérios revistos depois do ok da SPEC entram no `spec.json` — é ele que a QA lê. Na
 * 7.5 (13/11) a rodada 2 reprovou C1 pelo texto velho. Mesmo id herda o `provaPor`; id novo ganha o inferido pelo texto. Sem spec.json
 * (atividade sem tipo e porte), `null`: não há o que regravar.
 */
export function criteriosRevistosNoSpecJson(
  pasta: string,
  criterios: ReadonlyArray<{ id: string; texto: string }>
): Resultado<{ novos: Array<{ id: string; provaPor: ProvaPor }>; sairam: string[] } | null> {
  const s = lerSpec(pasta)
  if (!s.ok) return s
  if (!s.valor) return { ok: true, valor: null }
  const antes = new Set(s.valor.criterios.map((c) => c.id.toUpperCase()))
  const lista = criteriosVigentes(s.valor.criterios, criterios)
  const novos = lista.filter((c) => !antes.has(c.id.toUpperCase())).map((c) => ({ id: c.id, provaPor: c.provaPor }))
  const ids = new Set(criterios.map((c) => c.id.toUpperCase()))
  const sairam = s.valor.criterios.filter((c) => !ids.has(c.id.toUpperCase())).map((c) => c.id)
  const g = escreverSpec(pasta, { ...s.valor, criterios: lista })
  if (!g.ok) return g
  return { ok: true, valor: { novos, sairam } }
}

/**
 * 24/11: os critérios do `spec.json` como ficam com a lista vigente da atividade (`a.criterios`): mesmo id herda os campos (o `provaPor`) com o
 * texto novo, id novo ganha o `provaPor` inferido pelo texto, id que a lista não tem sai. Pura: o `definir_fases` a usa para checar o plano
 * contra a lista revista SEM regravar o `spec.json` (que só é regravado no ok do plano, e o ok não vem sem um plano registrado).
 */
export function criteriosVigentes<C extends { id: string; texto: string; provaPor: ProvaPor }>(
  specCriterios: readonly C[],
  criterios: ReadonlyArray<{ id: string; texto: string }>
): C[] {
  const antes = new Map(specCriterios.map((c) => [c.id.toUpperCase(), c]))
  return criterios.map((c) => {
    const velho = antes.get(c.id.toUpperCase())
    if (velho) return { ...velho, id: c.id, texto: c.texto }
    return { id: c.id, texto: c.texto, provaPor: provaPorInferida(c.texto) } as C
  })
}

/** 24/11: o `spec.json` lido, com os critérios vigentes da atividade quando ela os revisou depois do ok (ver `criteriosVigentes`); sem revisão, ele mesmo. */
export function specComCriteriosVigentes<S extends { criterios: Array<{ id: string; texto: string; provaPor: ProvaPor }> }>(
  spec: S | null | undefined,
  a: { criteriosRevistosEm?: string; criterios?: ReadonlyArray<{ id: string; texto: string }> } | null | undefined
): S | null {
  if (!spec) return null
  return a?.criteriosRevistosEm ? { ...spec, criterios: criteriosVigentes(spec.criterios, a.criterios ?? []) } : spec
}

type FaseDaTriagem = z.infer<typeof FASE_DA_TRIAGEM>

/** As fases de correção da QA ainda pendentes (e não substituídas) cujos critérios as fases novas também atendem. */
export function fasesDaQaCobertas(
  fases: ReadonlyArray<{ numero: number; nome: string; origem?: string; estado: string; atende?: string[]; substituidaPor?: number[] }>,
  novas: ReadonlyArray<{ atende?: string | string[] }>
): Array<{ numero: number; nome: string; atende?: string[] }> {
  const criterios = new Set(novas.flatMap((f) => (typeof f.atende === 'string' ? f.atende.split(/[,\s]+/) : f.atende ?? []).filter(Boolean)))
  if (!criterios.size) return []
  return fases.filter((f) => f.origem === 'qa' && f.estado === 'pendente' && !f.substituidaPor?.length && (f.atende ?? []).some((c) => criterios.has(c)))
}

/**
 * `criterios_por_codigo` da triagem decidida pelo Jean: troca o `provaPor` desses critérios para `codigo` no spec.json. Devolve os ids
 * trocados; recusa id que a SPEC não tem (nada é gravado).
 */
export function provarPeloCodigo(pasta: string, ids: readonly string[]): Resultado<string[]> {
  const s = lerSpec(pasta)
  if (!s.ok) return s
  if (!s.valor) return { ok: false, erro: 'sem spec.json: não há critério a mudar de prova.' }
  const pedidos = [...new Set(ids.map((x) => x.trim().toUpperCase()).filter(Boolean))]
  const existem = new Set(s.valor.criterios.map((c) => c.id.toUpperCase()))
  const faltam = pedidos.filter((id) => !existem.has(id))
  if (faltam.length) return { ok: false, erro: `"criterios_por_codigo" cita ${faltam.join(', ')}, que a SPEC não tem (ela tem ${[...existem].join(', ')}).` }
  const criterios = s.valor.criterios.map((c) => (pedidos.includes(c.id.toUpperCase()) ? { ...c, provaPor: 'codigo' as const } : c))
  const g = escreverSpec(pasta, { ...s.valor, criterios })
  if (!g.ok) return g
  return { ok: true, valor: pedidos }
}

/** Os tetos de instrução, teste e motivo de fases acrescentadas; a mesma recusa reparadora do `acrescentar_fase`. */
export function validarTetosDasFases(
  ctx: Pick<ContextoDeAgentes, 'validarTetos'>,
  fases: Array<{ instrucao: string; teste: string; padroes?: string[] }>,
  motivo: string
): string | null {
  for (const [i, fase] of fases.entries()) {
    const dosPadroes = problemaDosPadroes(ctx.validarTetos, fase.padroes, `fases[${i}]`)
    if (dosPadroes) return dosPadroes
    const p = ctx.validarTetos(
      { instrucao: fase.instrucao, teste: fase.teste },
      {
        instrucao: [
          10,
          TETO_INSTRUCAO,
          'curta demais — o QUE fazer e COMO entregar.',
          'a instrução é o QUE fazer e COMO entregar, não uma explicação — corte para o essencial, e o porquê vai em "motivo".'
        ],
        teste: [
          10,
          TETO_TESTE,
          'curto demais — como saber que a fase passou?',
          'o teste é o comando (entre crases) e o critério de passou/falhou, não prosa — resuma.'
        ]
      }
    )
    if (p) return `fases[${i}].${p}`
  }
  return ctx.validarTetos(
    { motivo },
    {
      motivo: [
        10,
        TETO_MOTIVO,
        'diga por que isto é o mesmo objetivo — não é "nada" ou uma palavra só.',
        'diga em uma ou duas frases por que é o mesmo objetivo — não é uma redação sobre o achado.'
      ]
    }
  )
}

/** Soma ao `plano.json` as fases que `acrescentarFases` acabou de criar (os números saem do `atividade.json`, que é a verdade). */
export function acrescentarAoPlanoJson(
  a: Pick<Atividade, 'pasta' | 'fases'> & Partial<Pick<Atividade, 'paralelizavel'>>,
  numeros: number[]
): string {
  const atual = lerPlano(a.pasta)
  if (!atual.ok) return `(plano.json ilegível: ${atual.erro})`
  if (atual.valor === null) return '' // atividade sem plano.json (de antes do G.29): não há o que acrescentar
  const avisos: string[] = []
  for (const n of numeros) {
    const f = a.fases.find((x) => x.numero === n)
    if (!f) continue
    const r = acrescentarFaseNoPlano(a.pasta, {
      numero: f.numero,
      nome: f.nome,
      atende: f.atende ?? [],
      depende: f.depende ?? [],
      teste: f.teste,
      origem:
        f.origem === 'qa' || f.origem === 'review' || f.origem === 'triagem' || f.origem === 'techlead' ? f.origem : 'plano',
      ...(f.comoProvar ? { comoProvar: f.comoProvar } : {}),
      ...(f.padroes?.length ? { padroes: f.padroes } : {})
    })
    if (!r.ok) avisos.push(r.erro)
  }
  // Item 12: os grupos paralelizáveis que `acrescentar_fase` acabou de recalcular (no `atividade.json`) acompanham o plano.json.
  if (a.paralelizavel !== undefined || atual.valor.paralelizavel) {
    const g = gravarParalelizavelNoPlano(a.pasta, a.paralelizavel ?? [])
    if (!g.ok) avisos.push(g.erro)
  }
  return avisos.length ? `(plano.json: ${avisos.join('; ')})` : ''
}

/**
 * 16/11 (rodada 7 da REIN): confere o desfecho "encerrar sem código". Devolve os números das fases a dispensar (as pendentes, todas) ou a recusa pronta.
 * Recusa: sem pergunta ao Jean nesta perna (é decisão de escopo, como "jean"); sem evidência ou fase listada; fase em curso; fase pendente que ficou fora da
 * lista (ela travaria o fechamento); fase que já tocou arquivo de código; commit à frente da base (a medida do git, quando a ponte a dá).
 */
function conferirEncerrarSemCodigo(
  ctx: ContextoDeAgentes,
  a: Atividade,
  triagemEm: string,
  args: { evidencia?: string; fases_que_nao_rodam?: number[] },
  deps: DependenciasDaTriagem
): string | number[] {
  const caminhoDeHoje = 'Com código escrito, o caminho é o de hoje: cancelar a atividade com o registro (cancelar_atividade, pelo Jean na plataforma), ou seguir com "fase"/"pendencia".'
  if (!deps.perguntouDepoisDe(triagemEm)) {
    return 'decisao "encerrar" muda o escopo (a atividade termina sem entregar): só vale depois de perguntar_ao_jean NESTA perna, depois que a triagem abriu — a resposta dele é o motivo em "texto". Faça UMA perguntar_ao_jean (encerrar sem código, com a prova e a recomendação) e chame responder_triagem de novo.'
  }
  const evidencia = (args.evidencia ?? '').trim()
  if (evidencia.length < 20) return '"evidencia" é obrigatória com decisao "encerrar": a prova que sustenta parar (o arquivo em provas/ e o que ele mostra), em pelo menos uma frase.'
  if (evidencia.length > 1800) return `"evidencia" tem ${evidencia.length} caracteres; o limite é 1500 — diga o essencial e aponte o arquivo da prova.`
  const lista = [...new Set(args.fases_que_nao_rodam ?? [])].sort((x, y) => x - y)
  if (!lista.length) return '"fases_que_nao_rodam" é obrigatório com decisao "encerrar": TODAS as fases ainda pendentes (elas ficam dispensadas).'
  const emCurso = a.fases.filter((f) => f.estado === 'em-curso')
  if (emCurso.length) return `a fase ${emCurso[0].numero} ("${emCurso[0].nome}") ainda está em curso — feche-a antes (julgar_fase), ou espere o techlead. ${caminhoDeHoje}`
  const pendentes = a.fases.filter((f) => f.estado === 'pendente').map((f) => f.numero)
  const inexistentes = lista.filter((n) => !a.fases.some((f) => f.numero === n))
  if (inexistentes.length) return `"fases_que_nao_rodam" cita ${inexistentes.join(', ')}, que o plano não tem (ele tem ${a.fases.map((f) => f.numero).join(', ')}).`
  const jaOk = lista.filter((n) => !pendentes.includes(n))
  if (jaOk.length) return `"fases_que_nao_rodam" cita ${jaOk.join(', ')}, que já passou(aram): só se dispensa fase pendente.`
  const faltam = pendentes.filter((n) => !lista.includes(n))
  if (faltam.length) return `a(s) fase(s) ${faltam.join(', ')} está(ão) pendente(s) e fora de "fases_que_nao_rodam": ela(s) travaria(m) o fechamento. Liste TODAS as pendentes (${pendentes.join(', ')}), ou rode as que faltam.`
  const comCodigo = a.fases.filter((f) => (f.arquivosTocados ?? []).some((x) => !RE_ARQUIVO_DA_ATIVIDADE.test(x)))
  if (comCodigo.length) {
    return `${comCodigo.length === 1 ? 'a fase' : 'as fases'} ${comCodigo.map((f) => f.numero).join(', ')} já tocou(aram) arquivo de código (${(comCodigo[0].arquivosTocados ?? []).filter((x) => !RE_ARQUIVO_DA_ATIVIDADE.test(x)).slice(0, 3).join(', ')}): "encerrar" só vale com NENHUM código escrito. ${caminhoDeHoje}`
  }
  const commits = ctx.commitsAlemDaBase?.(a)
  if (commits === null) return 'não consegui medir se a branch tem commit além da base: "encerrar" só vale com zero commit. Tente de novo; se persistir, o caminho é o de hoje (cancelar com o registro).'
  const comCommit = (commits ?? []).filter((c) => c.commits > 0)
  if (comCommit.length) return `a branch tem commit além da base (${comCommit.map((c) => `${c.nome}: ${c.commits}`).join('; ')}): "encerrar" só vale com zero commit. ${caminhoDeHoje}`
  return lista
}

/** A primeira fase que ainda roda (pendente com as dependências ok), para o techlead não procurar entre as dispensadas. */
function proximaFaseReal(ctx: ContextoDeAgentes): string {
  const { prontas } = ctx.atividades.fasesProntas()
  return prontas.length ? `${prontas[0].numero} ("${prontas[0].nome}")` : '(nenhuma pronta agora: veja as dependências)'
}

/**
 * 16/11 (rodada 8, item A): sem `substitui`, uma fase nova que declara arquivo que uma fase AINDA PENDENTE do plano também declara vai esbarrar em `naoTocar` (o dev da
 * nova não pode tocar o que a pendente é dona). Só olha os arquivos que as instruções citam (o mesmo `arquivosCitados` do `naoTocar`), nunca palavra solta.
 */
export function sobreposicaoComFaseDoPlano(
  fases: ReadonlyArray<{ numero: number; estado: string; instrucao: string }>,
  novas: readonly number[],
  arquivosCitados: (instrucao: string) => string[]
): Array<{ nova: number; pendente: number; arquivos: string[] }> {
  const saida: Array<{ nova: number; pendente: number; arquivos: string[] }> = []
  for (const n of novas) {
    const nova = fases.find((f) => f.numero === n)
    if (!nova) continue
    const meus = new Set(arquivosCitados(nova.instrucao))
    if (!meus.size) continue
    for (const p of fases) {
      if (p.estado !== 'pendente' || novas.includes(p.numero)) continue
      const comuns = arquivosCitados(p.instrucao).filter((c) => meus.has(c))
      if (comuns.length) saida.push({ nova: n, pendente: p.numero, arquivos: [...new Set(comuns)].slice(0, 4) })
    }
  }
  return saida
}

export type DependenciasDaTriagem = {
  /** `perguntar_ao_jean` respondeu DEPOIS deste instante (ISO)? É a memória do servidor desta sessão. */
  perguntouDepoisDe: (iso: string) => boolean
}

export function responderTriagem(
  ctx: ContextoDeAgentes,
  args: {
    decisao: 'fase' | 'pendencia' | 'jean' | 'encerrar'
    fases?: FaseDaTriagem[]
    evidencia?: string
    fases_que_nao_rodam?: number[]
    pendencias?: Array<{
      titulo: string
      motivo: string
      achados?: string[]
      nivel: (typeof NIVEIS_DE_ACHADO)[number]
    }>
    texto: string
    criterios_por_codigo?: string[]
    criterios_reescritos?: Array<{ id: string; texto: string }>
    fases_da_qa?: Array<{ numero: number; destino: 'substituida' | 'mantida' }>
    substitui?: number[]
  },
  deps: DependenciasDaTriagem
): Resposta {
  const a = ctx.atividades.obterAtiva()
  if (!a) return recusa('sem atividade ativa')
  const t = triagemAberta(a.pasta)
  if (!t)
    return recusa(
      'não há triagem aberta (triagem.json não existe ou já foi respondida) — o techlead pede com pedir_triagem.'
    )
  const problemaTexto = ctx.validarTetos(
    { texto: args.texto },
    {
      texto: [
        3,
        TETOS_DOS_AGENTES.textoDaTriagem,
        'diga a decisão em palavras e o porquê — o techlead lê só isto.',
        'resuma a decisão: o que o techlead faz agora e por quê.'
      ]
    }
  )
  if (problemaTexto) return recusa(problemaTexto)

  let numeros: number[] = []
  let idsDePendencias: string[] = []
  let avisoDoPlano = ''
  let porCodigo: string[] = []
  let qaDispensada = false
  let dispensadasPorSubstituicao: number[] = []

  if (args.criterios_por_codigo?.length && args.decisao !== 'jean')
    return recusa('"criterios_por_codigo" muda a prova que o Jean aprovou na SPEC: só com decisao "jean", depois de perguntar a ele.')
  if (args.criterios_reescritos?.length && args.decisao !== 'jean')
    return recusa('"criterios_reescritos" muda o critério que o Jean aprovou na SPEC: só com decisao "jean", depois de perguntar a ele.')
  let reescritos: Array<{ id: string; texto: string }> = []

  // 16/11 (rodada 7): o desfecho "encerrar sem código". Só vale com NENHUM código escrito (nenhum commit, nenhum arquivo de código tocado); com código,
  // a saída é a de hoje. Tudo é conferido ANTES de gravar qualquer coisa: a recusa deixa a triagem aberta.
  let dispensar: number[] = []
  if (args.decisao === 'encerrar') {
    const recusaDoDesfecho = conferirEncerrarSemCodigo(ctx, a, t.em, args, deps)
    if (typeof recusaDoDesfecho === 'string') return recusa(recusaDoDesfecho)
    dispensar = recusaDoDesfecho
  }
  // 16/11 (rodada 8, item A): `substitui` só vale junto de fases novas, e cada fase citada tem de estar pendente e sem código. Tudo ANTES de gravar.
  const substitui = [...new Set(args.substitui ?? [])].sort((x, y) => x - y)
  if (substitui.length) {
    if (!(args.decisao === 'fase' || (args.decisao === 'jean' && (args.fases?.length ?? 0) > 0)))
      return recusa('"substitui" dispensa fases pendentes porque fases NOVAS tomam o lugar delas: só com decisao "fase" (ou "jean" que acrescenta fases) e "fases" preenchido. Sem fase nova, o caminho para parar sem código é decisao "encerrar".')
    const recusaDaSubstituicao = ctx.atividades.conferirFasesSubstituidas(substitui)
    if (recusaDaSubstituicao) return recusa(recusaDaSubstituicao)
  }
  if (args.decisao === 'jean') {
    if (!deps.perguntouDepoisDe(t.em)) {
      return recusa(
        `decisao "jean" só vale depois de perguntar_ao_jean NESTA perna, depois que a triagem ${t.id} foi aberta (${t.em}) — a resposta dele é o que vai em "texto". Faça UMA perguntar_ao_jean (uma decisão, com opções e recomendação) e chame responder_triagem de novo. ` +
          'Se a correção cabe no escopo da SPEC, a saída é "fase"; se pode esperar, "pendencia".'
      )
    }
    if (args.criterios_reescritos?.length) {
      const r = reescreverCriteriosDaSpec(a.pasta, args.criterios_reescritos)
      if (!r.ok) return recusa(`${r.erro} Nada foi gravado; a triagem ${t.id} continua aberta.`)
      reescritos = r.valor
      ctx.atividades.reescreverCriterios(reescritos, `decisão do Jean na triagem ${t.id}`)
    }
    if (args.criterios_por_codigo?.length) {
      const r = provarPeloCodigo(a.pasta, args.criterios_por_codigo)
      if (!r.ok) return recusa(`${r.erro} Nada foi gravado; a triagem ${t.id} continua aberta.`)
      porCodigo = r.valor
      ctx.atividades.retirarFalhasConhecidas(porCodigo, `o Jean passou o critério para prova pelo código na triagem ${t.id}`)
      // 7.2 da REIN (11/11): sem critério de tela ou API a QA não tem o que testar — sem isto a entrega voltava à QA.
      const spec = lerSpec(a.pasta)
      if (spec.ok && spec.valor && spec.valor.criterios.every((c) => c.provaPor === 'codigo')) {
        const d = ctx.atividades.dispensarQaSemCriterioDeInterface(
          `o Jean passou todos os critérios para prova pelo código na triagem ${t.id}: não sobrou critério de tela ou API para a QA`
        )
        if (d.dispensou) qaDispensada = true
      }
    }
  }
  // 14/11 (ponto 2 da avaliação da semana): a decisão "jean" descartava as `fases` e as `pendencias` que vinham junto, sem avisar — a
  // resposta do Jean que pedia uma fase custava outra triagem (7.6a t-4, 7.5 t-4). Com "jean", elas são gravadas como numa "fase"/"pendencia".
  const comFases = args.decisao === 'fase' || (args.decisao === 'jean' && (args.fases?.length ?? 0) > 0)
  const comPendencias = args.decisao === 'pendencia' || ((args.decisao === 'jean' || args.decisao === 'encerrar') && (args.pendencias?.length ?? 0) > 0)
  if (comFases) {
    const fases = args.fases ?? []
    if (!fases.length)
      return recusa(
        'decisao "fase" precisa de "fases": as fases a acrescentar, com a instrução completa (o techlead não vê o seu raciocínio).'
      )
    const motivo = `Triagem ${t.id}: ${args.texto.replace(/\s+/g, ' ').trim()}`.slice(
      0,
      TETO_MOTIVO
    )
    const tetos = validarTetosDasFases(ctx, fases, motivo)
    if (tetos) return recusa(tetos)
    // 16/11 (rodada 8, item 4): a fase de código de API que a triagem acrescenta leva a linha do ensaio, como a do plano (a criada na triagem da rodada 8 não levou).
    {
      const spec = lerSpec(a.pasta)
      const semEnsaio = fasesNovasDeApiSemEnsaio(fases, spec.ok ? spec.valor : null, ctx.coberturaDoAmbiente?.() ?? null, Math.max(0, ...a.fases.map((f) => f.numero)) + 1)
      if (semEnsaio.length) return recusa(`${semEnsaio.join('\n')}\nNada foi gravado; a triagem ${t.id} continua aberta.`)
    }
    // A fase de correção da QA pendente para um critério que as fases novas também atendem: a triagem diz o destino dela.
    // A fase de QA que a própria resposta dispensa por `substitui` não pede destino em `fases_da_qa`: já tem o dela.
    const daQa = fasesDaQaCobertas(a.fases, fases).filter((f) => !substitui.includes(f.numero))
    const destinos = new Map((args.fases_da_qa ?? []).map((d) => [d.numero, d.destino]))
    const semDestino = daQa.filter((f) => !destinos.has(f.numero))
    if (semDestino.length) {
      return recusa(
        `as fases novas atendem ${[...new Set(semDestino.flatMap((f) => f.atende ?? []))].join(', ')}, e há fase de correção da QA pendente para isso: ${semDestino.map((f) => `${f.numero} ("${f.nome}", atende ${(f.atende ?? []).join(', ')})`).join('; ')}. ` +
          'Diga o destino de cada uma em "fases_da_qa": "substituida" (as novas cobrem; ela não roda e o techlead a fecha com julgar_fase ja_existia: true) ou "mantida" (ainda roda depois). Nada foi gravado; a triagem continua aberta.'
      )
    }
    // Decisão 9 do Jean (G29): documentação não é fase. A triagem decide "fase" para correção de CÓDIGO; o documento que faltou vai para
    // `pendencia` (o fechamento o escreve com `documentar`). Atividade de tipo `documentacao` (cujo objetivo É a doc) segue como sempre.
    if (a.tipo !== 'documentacao' && ctx.arquivosCitados) {
      const soDoc = recusaDeFasesSoDeDocumentacao(fases, ctx.arquivosCitados)
      if (soDoc) return recusa(`fase recusada, nada foi acrescentado (a triagem ${t.id} continua aberta):\n${soDoc}\n\nO documento que faltou fica como pendência (decisao "pendencia"): o fechamento o escreve com documentar.`)
    }
    const antes = new Set(a.fases.map((f) => f.numero))
    // PENDENCIAS-V3 1.17 (AR, P2b da REIN, 29/10): a Arquiteta chamava `acrescentar_fase` e depois `responder_triagem` com as
    // MESMAS fases, e cada triagem gravava a fase em dobro (9/10, 11/12, 13/14, 16/17, 20/21). Fase de mesmo nome acrescentada
    // depois de a triagem abrir É esta fase: reaproveitada, não gravada de novo.
    const chave = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, ' ')
    const jaAcrescentadas = a.fases.filter((f) => !!f.acrescentadaEm && f.acrescentadaEm >= t.em)
    const reaproveitadas: number[] = []
    const novas = fases.filter((f) => {
      const igual = jaAcrescentadas.find((j) => chave(j.nome) === chave(f.nome))
      if (igual) reaproveitadas.push(igual.numero)
      return !igual
    })
    if (novas.length) {
      const r = ctx.atividades.acrescentarFases(
        novas.map((f) => ({
          nome: f.nome,
          instrucao: f.instrucao,
          teste: f.teste,
          depende: f.depende ?? [],
          atende: f.atende,
          origem: 'triagem' as const,
          ...(f.comoProvar ? { comoProvar: f.comoProvar } : {}),
          ...(f.padroes ? { padroes: f.padroes } : {}),
          ...(f.repositorio ? { repositorio: f.repositorio } : {}),
          ...(f.tipo ? { tipo: f.tipo } : {})
        })),
        motivo
      )
      // Recusa do serviço (inclusive o checkpoint de replanejamento: nada foi acrescentado): a triagem continua aberta.
      if (!r.ok)
        return recusa(
          `${r.mensagem}\n\nA triagem ${t.id} continua aberta: resolva isto (se for o checkpoint, é a pergunta ao Jean que a mensagem pede) e chame responder_triagem de novo.`
        )
    }
    const depois = ctx.atividades.obterAtiva()
    const numerosNovos = (depois?.fases ?? []).filter((f) => !antes.has(f.numero)).map((f) => f.numero)
    numeros = [...reaproveitadas, ...numerosNovos].sort((x, y) => x - y)
    // As reaproveitadas já estão no plano.json (quem as gravou foi o acrescentar_fase): só as novas entram.
    if (depois && numerosNovos.length) avisoDoPlano = acrescentarAoPlanoJson(depois, numerosNovos)
    if (reaproveitadas.length) avisoDoPlano = `${avisoDoPlano} fase(s) ${reaproveitadas.join(', ')} já estava(m) no plano (acrescentada(s) nesta triagem): reaproveitada(s), nada em dobro.`.trim()
    const substituidas = daQa.filter((f) => destinos.get(f.numero) === 'substituida').map((f) => f.numero)
    for (const n of substituidas) ctx.atividades.marcarFaseSubstituida(n, numeros)
    // 16/11 (rodada 8, item A): fecha as citadas em `substitui` agora que os números das novas existem; o aviso estrutural só vale sem `substitui`.
    if (substitui.length) {
      // Acréscimo da rodada 8: a fase nova (Web só leitura) supôs o campo que a substituída criaria, e o dev perguntou aos 21 s. O resultado diz o que cada substituída
      // entregava e ninguém mais entrega, e avisa (sem recusar) o critério que ficou sem fase.
      const antesDasSubstituidas = (ctx.atividades.obterAtiva()?.fases ?? []).filter((f) => substitui.includes(f.numero))
      const d = ctx.atividades.dispensarFasesSubstituidas({ triagem: t.id, fases: substitui, por: numeros })
      if (!d.ok) return recusa(`as fases novas foram gravadas, mas ${d.mensagem}. Chame responder_triagem de novo ou avise o Jean.`)
      dispensadasPorSubstituicao = substitui
      const atendeDe = (f: { atende?: string | string[] }): string[] => (typeof f.atende === 'string' ? f.atende.split(/[,\s]+/) : f.atende ?? []).map((x) => x.trim().toUpperCase()).filter((x) => /^C\d+$/.test(x))
      const vivas = (ctx.atividades.obterAtiva()?.fases ?? []).filter((f) => !substitui.includes(f.numero) && !f.dispensada)
      const cobertos = new Set([...vivas.flatMap((f) => atendeDe(f)), ...fases.flatMap((f) => atendeDe(f)), ...(args.criterios_reescritos ?? []).map((c) => c.id.trim().toUpperCase())])
      const textoDasPendencias = (args.pendencias ?? []).map((x) => `${x.titulo} ${x.motivo}`).join(' ').toUpperCase()
      const semFase = [...new Set(antesDasSubstituidas.flatMap((f) => atendeDe(f)))].filter((c) => !cobertos.has(c) && !new RegExp(`\\b${c}\\b`).test(textoDasPendencias))
      const entregavam = antesDasSubstituidas.map((f) => {
        const arqs = ctx.arquivosCitados ? ctx.arquivosCitados(f.instrucao).slice(0, 6) : []
        return `- fase ${f.numero} ("${f.nome}")${atendeDe(f).length ? `, atendia ${atendeDe(f).join(', ')}` : ''}${arqs.length ? `, declarava ${arqs.join(', ')}` : ''}`
      })
      const bloco = `O que as substituídas entregavam e ninguém mais entrega, se as novas não cobrirem:` + String.fromCharCode(10) + entregavam.join(String.fromCharCode(10)) + String.fromCharCode(10) + `Confira se as fases novas cobrem isso; o que não cobrirem, diga na instrução delas ou em pendência.${semFase.length ? ` AVISO: ${semFase.join(', ')} ficou(aram) sem fase (nenhuma fase nova nem viva atende, e não foi reescrito nem virou pendência nesta resposta).` : ''}`
      avisoDoPlano = `${avisoDoPlano} Fase(s) ${substitui.join(', ')} DISPENSADA(S) (substituída(s) pela(s) fase(s) ${numeros.join(', ')}): estão fechadas, não rodam e não são "já existia"; não chame julgar_fase nem executar_fase nelas.`.trim()
      avisoDoPlano = `${avisoDoPlano}` + String.fromCharCode(10) + bloco
    } else {
      const sobrepostas = ctx.arquivosCitados ? sobreposicaoComFaseDoPlano(ctx.atividades.obterAtiva()?.fases ?? [], numeros, ctx.arquivosCitados) : []
      for (const s of sobrepostas)
        avisoDoPlano = `${avisoDoPlano} Aviso: a fase ${s.pendente} pendente é dona de ${s.arquivos.join(', ')}, que a fase ${s.nova} nova também edita: se a ${s.nova} substitui a ${s.pendente}, responda de novo com "substitui": [${s.pendente}]; senão o dev da ${s.nova} encontra ${s.arquivos.length > 1 ? 'esses arquivos' : s.arquivos[0]} em naoTocar.`.trim()
    }
    if (substituidas.length) avisoDoPlano = `${avisoDoPlano} Fase(s) da QA ${substituidas.join(', ')} substituída(s) pelas fases ${numeros.join(', ')}: não roda(m); feche-a(s) com julgar_fase ja_existia: true depois delas.`.trim()
  }
  if (comPendencias) {
    const pendencias = args.pendencias ?? []
    if (!pendencias.length)
      return recusa(
        'decisao "pendencia" precisa de "pendencias": o que fica para o fechamento (título, motivo e nível de cada uma).'
      )
    const gravadas = acrescentarPendencias(
      a.pasta,
      pendencias.map((p) => ({
        titulo: p.titulo.trim().slice(0, TETOS_DOS_AGENTES.tituloDaPendencia + 20),
        motivo: p.motivo.trim().slice(0, TETOS_DOS_AGENTES.motivoDaPendencia + 40),
        achados: p.achados ?? [],
        nivel: p.nivel
      }))
    )
    if (!gravadas.ok) return recusa(gravadas.erro)
    idsDePendencias = gravadas.valor.map((p) => p.id)
    const todas = lerPendencias(a.pasta)
    if (todas.ok) ctx.atividades.gravarPendencias(todas.valor)
  }

  if (args.decisao === 'encerrar') numeros = dispensar
  const gravada = gravarRespostaDaTriagem(a.pasta, {
    decisao: args.decisao,
    ...(numeros.length ? { fases: numeros } : {}),
    ...(idsDePendencias.length ? { pendencias: idsDePendencias } : {}),
    texto: args.texto
  })
  if (!gravada.ok) return recusa(gravada.erro)

  // Destino dos achados que a triagem citou (e dos que as pendências citam): é o que tira a fila do "sem destino".
  const marcados: string[] = []
  const comPendencia: Array<{ achado: string; pendencia: string }> = []
  const marcar = (id: string, destino: string): void => {
    const m = marcarDestinoDoAchado(a.pasta, id, destino)
    if (m.ok) {
      marcados.push(`${id}→${destino}`)
      if (destino.startsWith('pendencia:')) comPendencia.push({ achado: id, pendencia: destino.slice('pendencia:'.length) })
    }
  }
  if (args.decisao === 'fase') for (const id of t.achados) marcar(id, `fase:${numeros[0]}`)
  // Achado citado pela triagem que encerra: não vira fase (não há código) — fica dito que a atividade encerrou, e o que for pendência tem a dela.
  if (args.decisao === 'encerrar') {
    const dasPendencias = new Set<string>()
    for (const [i, p] of (args.pendencias ?? []).entries()) {
      for (const id of p.achados ?? []) {
        dasPendencias.add(id)
        marcar(id, `pendencia:${idsDePendencias[i]}`)
      }
    }
    for (const id of t.achados) if (!dasPendencias.has(id)) marcar(id, `encerrada:${t.id}`)
  }
  if (args.decisao === 'pendencia') {
    const dasPendencias = new Set<string>()
    for (const [i, p] of (args.pendencias ?? []).entries()) {
      for (const id of p.achados ?? []) {
        dasPendencias.add(id)
        marcar(id, `pendencia:${idsDePendencias[i]}`)
      }
    }
    for (const id of t.achados)
      if (!dasPendencias.has(id)) marcar(id, `pendencia:${idsDePendencias[0]}`)
  }

  // 21/12 (falha conhecida): pendência registrada para o defeito de um critério que o último veredito deu como "falhou" tira esse critério das
  // próximas rodadas da QA (na atividade só de teste, a pendência É o destino do defeito: refazer a prova repete o resultado). Quem decide é a
  // pendência, não a decisão: vale em "pendencia" e em "jean" que a registrou. Fica de fora o critério que esta mesma resposta manda corrigir
  // (fase que o atende), reescreve ou passa para prova por código: esses voltam à QA.
  const falhasConhecidasNovas =
    args.decisao === 'encerrar' || !idsDePendencias.length
      ? { registradas: [] as Array<{ criterio: string; pendencia: string }>, ignoradas: [] as string[] }
      : (() => {
          const volta = new Set([
            ...(args.criterios_reescritos ?? []).map((c) => c.id.trim().toUpperCase()),
            ...porCodigo.map((c) => c.trim().toUpperCase()),
            ...(args.fases ?? []).flatMap((f) => (typeof f.atende === 'string' ? f.atende.split(/[,\s]+/) : f.atende ?? []).map((x) => x.trim().toUpperCase()))
          ])
          const candidatos = new Map<string, string>()
          // Dado estruturado primeiro: os critérios que abriram a triagem (classificar_reprovacao). A pendência de cada um é a que o cita; sem citação, a primeira.
          const pendenciasGravadas = (args.pendencias ?? []).map((p, i) => ({ id: idsDePendencias[i], texto: `${p.titulo} ${p.motivo}` }))
          for (const c of t.criterios ?? []) {
            const dona = pendenciasGravadas.find((p) => criteriosCitadosNoTexto(p.texto).some((x) => x.toUpperCase() === c.toUpperCase()))
            candidatos.set(c.toUpperCase(), (dona ?? pendenciasGravadas[0]).id)
          }
          // Sem triagem estruturada (pedir_triagem do techlead ou da própria Arquiteta), vale o "Cn" que o achado cita — e o registro só aceita o que falhou no último veredito.
          const textoDoAchado = new Map(listarAchados(a.pasta).map((x) => [x.id, `${x.oQue} ${x.onde}`]))
          for (const d of comPendencia) for (const c of criteriosCitadosNoTexto(textoDoAchado.get(d.achado) ?? '')) if (!candidatos.has(c.toUpperCase())) candidatos.set(c.toUpperCase(), d.pendencia)
          return ctx.atividades.registrarFalhasConhecidas([...candidatos].filter(([c]) => !volta.has(c)).map(([criterio, pendencia]) => ({ criterio, pendencia })))
        })()
  const textoDasFalhasConhecidas = falhasConhecidasNovas.registradas.length
    ? ` Falha(s) conhecida(s): ${falhasConhecidasNovas.registradas.map((r) => `${r.criterio} (${r.pendencia})`).join(', ')} — o defeito já está registrado como pendência: a QA não os refaz nas próximas rodadas e eles não voltam à classificação. Se só restarem eles (e o que depende deles), a entrega vai ao fechamento como reprovada. Para a QA voltar a prová-los: reescrever o critério, abrir fase de correção ou a rodada extra do Jean com o critério em "refazer" (a extra sem isso não os refaz).`
    : ''

  if (args.decisao === 'encerrar') {
    const e = ctx.atividades.encerrarSemCodigo({ triagem: t.id, motivo: args.texto.replace(/\s+/g, ' ').trim(), evidencia: (args.evidencia ?? '').trim(), fases: dispensar })
    if (!e.ok) return recusa(`a resposta foi gravada em triagem.json, mas a atividade não encerrou: ${e.mensagem}`)
    ctx.emitir({ event: 'triagem-respondida', id: t.id, decisao: 'encerrar', fases: dispensar, ...(idsDePendencias.length ? { pendencias: idsDePendencias } : {}) })
    return sucesso(
      `Triagem ${t.id} respondida (encerrar): fase(s) ${dispensar.join(', ')} dispensada(s) (não rodam), QA dispensada, a atividade foi ao FECHAMENTO da Arquiteta — sem review, sem QA e sem merge.` +
        `${idsDePendencias.length ? ` Pendência(s) ${idsDePendencias.join(', ')} em pendencias.json.` : ''}${marcados.length ? ` Destino dos achados: ${marcados.join(', ')}.` : ''}\n\n` +
        'A atividade encerra sem código: o techlead NÃO chama executar_fase nem entregar_*, e o fechamento é da Arquiteta (a ponte troca a perna sozinha). Encerre o seu trabalho nesta sessão: o fechamento conclui com o resultado honesto ("parou na prova: …") e as pendências.'
    )
  }
  // 28/11: fase acrescentada com outra presa na verificação vermelha não roda; o aviso sai na própria resposta (ver `avisoDaFasePresaNoVermelho`).
  const avisoDoVermelho = avisoDaFasePresaNoVermelho(ctx.atividades.obterAtiva()?.fases ?? [], numeros)
  const fechou = ctx.atividades.fecharTriagem()
  if (!fechou.ok)
    return recusa(
      `a resposta foi gravada em triagem.json, mas a bola não voltou ao techlead: ${fechou.mensagem}`
    )

  ctx.emitir({
    event: 'triagem-respondida',
    id: t.id,
    decisao: args.decisao,
    ...(numeros.length ? { fases: numeros } : {}),
    ...(idsDePendencias.length ? { pendencias: idsDePendencias } : {})
  })
  return sucesso(
    `Triagem ${t.id} respondida (${args.decisao})${numeros.length ? `: fase(s) ${numeros.join(', ')} acrescentada(s) ao plano, origem triagem` : ''}${dispensadasPorSubstituicao.length ? `; fase(s) ${dispensadasPorSubstituicao.join(', ')} dispensada(s) (substituída(s)), a próxima fase real é a ${proximaFaseReal(ctx)}` : ''}${idsDePendencias.length ? `: pendência(s) ${idsDePendencias.join(', ')} em pendencias.json` : ''}.` +
      `${porCodigo.length ? ` ${porCodigo.join(', ')} passa(m) a se provar pelo código (spec.json): a QA não os testa mais. Fase pendente que só servia a eles fecha SEM executor (julgar_fase com ja_existia: true).` : ''}` +
      `${reescritos.length ? ` Critério(s) reescrito(s) no spec.json, como o Jean decidiu: ${reescritos.map((c) => c.id).join(', ')} — a QA prova o texto novo.` : ''}` +
      `${qaDispensada ? ' Nenhum critério ficou com tela ou API: a QA foi DISPENSADA (qa.exigida: false), e o entregar_para_qa vai direto ao fechamento.' : ''}` +
      `${marcados.length ? ` Destino dos achados: ${marcados.join(', ')}.` : ''}${textoDasFalhasConhecidas}${avisoDoPlano ? ` ${avisoDoPlano}` : ''}${avisoDoVermelho ? ` ${avisoDoVermelho}` : ''}\n\nA bola voltou ao techlead (resume com a decisão em triagem.json; se a decisão fechou a fase que estava travada, ele a fecha com julgar_fase e ja_existia: true — marcar_fase não é dele): encerre o seu trabalho nesta sessão.`
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// spec.json — escrito por aprovar_spec
// ---------------------------------------------------------------------------------------------------------------------

/** "escolhi X em vez de Y, porque Z" → { tema, decisao, porque }: o texto do cartão vira o formato do arquivo, sem inventar nada. */
function decisaoEstruturada(texto: string): { tema: string; decisao: string; porque: string } {
  const limpa = texto.replace(/\s+/g, ' ').trim()
  const m = /^(.*?)[,;.]?\s+porque\s+(.+)$/i.exec(limpa)
  const decisao = (m ? m[1] : limpa) || limpa
  return {
    // 05/12: o corte seco aos 80 deixava o tema no meio de uma palavra ("…tira os espa"); corta na última palavra inteira.
    tema: decisao.length <= 80 ? decisao : `${decisao.slice(0, 80).replace(/\s+\S*$/, '')}…`,
    decisao,
    porque: m ? m[2] : 'dito no cartão do gate da SPEC'
  }
}

export type DadosDoSpecJson = {
  objetivo: string
  dentro: string[]
  fora: string[]
  decisoes: string[]
  /** `muda` e o que muda, da declaração de contrato do gate (`ContratoDaSpec`); sem ela, `muda: false`. */
  contrato?: SpecJson['contrato'] | null
  criteriosProva?: Array<{ id: string; provaPor: string }>
  /** Bloco 4 (itens 14 e 15), só na perna da PO: o texto da seção "Experiência" e as "Perguntas para a Arquiteta" do SPEC.md. */
  experiencia?: string
  perguntasParaArquiteta?: string[]
  /** 21/12: as decisões do time que a PO citou na SPEC (`escrever_spec`); só ela as tem. */
  decisoesDoTime?: Array<{ origem: string; texto: string }>
  aprovadaEm: string
}

/**
 * Antes de acordar o Jean: monta o `spec.json` e diz se `provaPor` está completo. É chamada ANTES do gate para a recusa
 * por `provaPor` faltando nunca custar a atenção dele, e de novo (já com `aprovadaEm`) para gravar depois do ok.
 */
export function montarSpecJson(
  a: Pick<Atividade, 'tipo' | 'porte' | 'criterios' | 'comPo'>,
  d: DadosDoSpecJson
): Resultado<{ spec: SpecJson; avisos: string[] }> {
  if (!a.tipo || !a.porte)
    return {
      ok: false,
      erro: 'a atividade não tem tipo e porte (de antes do G.29): sem eles não há spec.json — siga pelo fluxo antigo.'
    }
  const criterios = a.criterios ?? []
  const ids = new Set(criterios.map((c) => c.id))
  const porId = new Map<string, string>()
  for (const p of d.criteriosProva ?? []) {
    const id = p.id.trim().toUpperCase()
    if (!ids.has(id))
      return {
        ok: false,
        erro: `criterios_prova cita ${p.id}, que não é critério desta SPEC (critérios: ${[...ids].join(', ') || 'nenhum'}).`
      }
    porId.set(id, p.provaPor)
  }
  const completo = completarProvaPor(
    criterios.map((c) => ({ id: c.id, texto: c.texto, provaPor: porId.get(c.id) })),
    a.comPo === true
  )
  if (!completo.ok) return completo
  return {
    ok: true,
    valor: {
      avisos: completo.valor.avisos,
      spec: {
        tipo: a.tipo,
        porte: a.porte,
        objetivo: d.objetivo,
        dentro: d.dentro,
        fora: d.fora,
        criterios: completo.valor.criterios,
        contrato: {
          muda: d.contrato?.muda ?? false,
          ...(d.contrato?.oQue ? { oQue: d.contrato.oQue } : {}),
          // REIN 27/10: o contrato que a PO deixou a confirmar (e o que a Arquiteta completou) leva as marcas e os consumidores adiante.
          ...(d.contrato?.confirmarPelaArquiteta ? { confirmarPelaArquiteta: true } : {}),
          ...(d.contrato?.pendenteDeConsumidores ? { pendenteDeConsumidores: true } : {}),
          ...(d.contrato?.nasceEm ? { nasceEm: d.contrato.nasceEm } : {}),
          ...(d.contrato?.consumidores?.length ? { consumidores: d.contrato.consumidores } : {})
        },
        decidiSozinha: d.decisoes.map(decisaoEstruturada),
        ...(d.experiencia?.trim() ? { experiencia: d.experiencia } : {}),
        ...(d.perguntasParaArquiteta?.length ? { perguntasParaArquiteta: d.perguntasParaArquiteta } : {}),
        ...(d.decisoesDoTime?.length ? { decisoesDoTime: d.decisoesDoTime } : {}),
        aprovadaEm: d.aprovadaEm
      }
    }
  }
}

/** Grava `spec.json` (depois do ok). Devolve o aviso a somar à resposta, ou '' — nunca derruba o ok já dado. */
export function gravarSpecJson(
  a: Pick<Atividade, 'pasta'>,
  spec: SpecJson,
  avisos: string[]
): string {
  const r = escreverSpec(a.pasta, spec)
  if (!r.ok) return `\n\n⚠ spec.json NÃO foi gravado: ${r.erro}`
  return `\n\nspec.json gravado (${spec.criterios.map((c) => `${c.id}: ${c.provaPor}`).join(', ')}).${avisos.length ? ` ⚠ ${avisos.join(' ')}` : ''}`
}

// ---------------------------------------------------------------------------------------------------------------------
// plano.json — escrito por definir_fases
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Decide `qa`. Sem pedido da Arquiteta: exigida se algum critério tem `provaPor` tela ou api E a ficha declara um host onde a
 * QA possa provar; do contrário `exigida: false` com o motivo escrito (o validador de `plano.json` exige o motivo). Com
 * pedido: `exigida: false` vale com o motivo dela; `exigida: true` só vale quando há o que provar e onde.
 */
export function decidirQa(
  spec: SpecJson | null,
  temHost: boolean,
  pedido?: { exigida?: boolean; motivo?: string; modelo?: string; motivo_do_modelo?: string },
  opcoes: { jeanDispensouAQa?: boolean } = {}
): { ok: true; qa: DecisaoDeQa } | { ok: false; erro: string } {
  const base = decidirSeHaQa(spec, temHost, pedido?.exigida === undefined ? undefined : { exigida: pedido.exigida, motivo: pedido.motivo }, opcoes)
  if (!base.ok) return base
  const modelo = decidirModeloDaQa(pedido, spec)
  if (!modelo.ok) return modelo
  return { ok: true, qa: { ...base.qa, ...modelo.qa } }
}

export type DecisaoDeQa = { exigida: boolean; motivo?: string; modelo?: ModeloDaQa; motivoDoModelo?: string }

/**
 * O modelo da QA vai no plano (`plano.json.qa.modelo`, que a ponte lê). Desde 08/11 o padrão é o Haiku 5.5, que executa o roteiro e relata;
 * o Sonnet 5.5 pede `qa.motivo_do_modelo`. Modelo fora da lista é recusado antes de gravar.
 *
 * Rodada 4 da REIN (08/11): o motivo foi "a QA compara o número e a loja da tela com os valores que a fase 1 registrou". Isso é o roteiro
 * de toda QA, e era quase o exemplo que esta recusa dava. O motivo agora precisa citar o que o Haiku não faz bem: material longo
 * (relatório, PDF, planilha, log), cálculo, muitos itens a cruzar, ou julgamento visual.
 *
 * 11/11 (7.3 da REIN, decisão do Jean: "importa o tempo, não o custo"): a Arquiteta pediu o Sonnet com um motivo de roteiro longo
 * (duas telas, massa criada e apagada, recarga, 390 px, três regressões) e esta função recusou; o Haiku gastou 4 rodadas e 31 min, com
 * 16 provas falhadas de 41 e dois cartões de rodada extra ao Jean. Agora: (1) pedido do Sonnet com QUALQUER motivo escrito vale — o
 * motivo fica registrado; (2) sem pedido, com `CRITERIOS_DE_TELA_PARA_SONNET` ou mais critérios de tela na SPEC, o padrão é o Sonnet.
 */
export const CRITERIOS_DE_TELA_PARA_SONNET = 6
export function decidirModeloDaQa(
  pedido?: { modelo?: string; motivo_do_modelo?: string },
  spec?: Pick<SpecJson, 'criterios'> | null
): { ok: true; qa: { modelo: ModeloDaQa; motivoDoModelo?: string } } | { ok: false; erro: string } {
  const modelo = pedido?.modelo?.trim()
  if (!modelo) {
    const deTela = (spec?.criterios ?? []).filter((c) => c.provaPor === 'tela').length
    if (deTela >= CRITERIOS_DE_TELA_PARA_SONNET) return { ok: true, qa: { modelo: 'claude-sonnet-5-5', motivoDoModelo: `${deTela} critérios de tela: roteiro longo (padrão desde 11/11 a partir de ${CRITERIOS_DE_TELA_PARA_SONNET})` } }
    return { ok: true, qa: { modelo: MODELO_PADRAO_DA_QA } }
  }
  if (!(MODELOS_DA_QA_NO_PLANO as readonly string[]).includes(modelo)) return { ok: false, erro: `qa.modelo "${modelo}" não existe: a QA roda em ${MODELOS_DA_QA_NO_PLANO.join(' ou ')} (Haiku 5.5 é o padrão de roteiro curto; Sonnet 5.5 com qa.motivo_do_modelo, ou sozinho a partir de ${CRITERIOS_DE_TELA_PARA_SONNET} critérios de tela).` }
  const motivo = pedido?.motivo_do_modelo?.trim()
  if (qaPedeMotivo(modelo) && !motivo) return { ok: false, erro: `qa.modelo ${modelo} pede qa.motivo_do_modelo — uma frase com o que torna a prova difícil (roteiro longo, várias telas, massa a criar, relatório a ler); fica registrada.` }
  return { ok: true, qa: { modelo: modelo as ModeloDaQa, ...(motivo ? { motivoDoModelo: motivo } : {}) } }
}

function decidirSeHaQa(
  spec: SpecJson | null,
  temHost: boolean,
  pedido?: { exigida: boolean; motivo?: string },
  opcoes: { jeanDispensouAQa?: boolean } = {}
): { ok: true; qa: { exigida: boolean; motivo?: string } } | { ok: false; erro: string } {
  const provaveis = (spec?.criterios ?? []).filter(
    (c) => c.provaPor === 'tela' || c.provaPor === 'api'
  )
  const ids = provaveis.map((c) => c.id).join(', ')
  if (pedido && !pedido.exigida) {
    if (!pedido.motivo?.trim())
      return {
        ok: false,
        erro: 'sem QA (qa.exigida: false) o plano diz o motivo em qa.motivo — o review final passa a ser o único veredito, e isso fica escrito.'
      }
    // 07/11 (REIN, 6.3): a SPEC aprovada tinha 8 critérios de tela/API e "prova na tela" no escopo; o plano dispensou a QA citando um
    // precedente que não existia ("a 6.2 deixou o aceite para depois" — a 6.2 publicou e a QA provou antes do merge). Tirar a prova do
    // que o Jean aprovou é decisão dele: com critério de tela/API e host para provar, dispensar a QA só depois de perguntar.
    if (provaveis.length && temHost && !opcoes.jeanDispensouAQa)
      return {
        ok: false,
        erro:
          `sem QA, ${ids} (critérios de tela/API da SPEC que o Jean aprovou) ficam sem prova nesta atividade — isso tira do escopo o que ele aprovou, e não é decisão do plano. ` +
          'Se a mudança ainda não está no ambiente, o caminho é uma fase de ambiente que publica a branch antes da QA (a receita da ficha). ' +
          'Se mesmo assim a QA não cabe, pergunte ao Jean com perguntar_ao_jean (cite "QA" na pergunta e os critérios); com a resposta dele, chame definir_fases de novo.'
      }
    return { ok: true, qa: { exigida: false, motivo: pedido.motivo.trim() } }
  }
  if (pedido?.exigida) {
    if (!provaveis.length)
      return {
        ok: false,
        erro: 'qa.exigida: true, mas nenhum critério da SPEC se prova por tela ou API (provaPor) — não há o que a QA testar. Se a SPEC tem critério de interface, o ok da SPEC (aprovar_spec, criterios_prova) é onde se declara.'
      }
    if (!temHost)
      return {
        ok: false,
        erro: `qa.exigida: true, mas a ficha não declara nenhum host onde a QA possa provar ${ids} (navegador.json: hosts ou logins; ambientes.json: url). Sem isso a QA para no primeiro passo: peça ao Jean para declarar os hosts, ou use qa.exigida: false com o motivo.`
      }
    return {
      ok: true,
      qa: { exigida: true, motivo: pedido.motivo?.trim() || `${ids} se provam por tela ou API` }
    }
  }
  if (provaveis.length && temHost)
    return { ok: true, qa: { exigida: true, motivo: `${ids} se provam por tela ou API` } }
  if (!spec)
    return {
      ok: true,
      qa: {
        exigida: false,
        motivo:
          'sem spec.json (SPEC do Jean ou fluxo sem PO): nenhum critério declara provaPor tela ou api'
      }
    }
  if (!provaveis.length)
    return {
      ok: true,
      qa: {
        exigida: false,
        motivo:
          'nenhum critério se prova por tela ou API (provaPor codigo): o review final é o único veredito'
      }
    }
  return {
    ok: true,
    qa: {
      exigida: false,
      motivo: `${ids} se provam por tela ou API, mas a ficha não declara host para a QA provar (navegador.json): o Jean declara os hosts para ligar a QA`
    }
  }
}

/** Há onde a QA provar? Hosts do `navegador.json` (hosts e logins), dos ambientes e o que o chamador somar. */
export function temOndeProvar(pastaDoProjeto: string, extras: readonly string[] = []): boolean {
  return hostsDeProvaDoProjeto(pastaDoProjeto, extras).length > 0
}

// ---------------------------------------------------------------------------------------------------------------------
// G.29 melhorias por agente, itens 11, 12 e 19 — o corte do plano: fase por entrega, paralelismo e comoProvar
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Item 11 (docs/G29-MELHORIAS-POR-AGENTE.md §2 item 1 e §7): quantas fases o plano de cada porte comporta antes de a ferramenta avisar.
 * Na atividade de 27/10 ("Arquivar tarefas", porte médio) o plano saiu com 9 fases por CAMADA (domínio, apresentação, porta, README) e
 * custou 9 sessões de dev em série: uma fase é o que um teste prova.
 */
export const LIMITE_DE_FASES_POR_PORTE = { pequeno: 3, medio: 6, grande: 10 } as const

/**
 * FLUXO-V3 §3 (30/10): o teto de FASES DE CÓDIGO por porte — e agora é RECUSA, não aviso. Na quinta atividade da REIN (porte grande)
 * o plano saiu com 8 fases de código por camada (3 na Api + 4 no Web) para UMA entrega (busca de peça): cabia em 3 (Api; tela da OS;
 * Nova OS com os pontos de prova). O aviso de 27/10 (acima) não mudou o comportamento; a recusa manda cortar por entrega.
 * Fase de ambiente, de documentação e só-comentário não contam.
 */
export const TETO_DE_FASES_DE_CODIGO_POR_PORTE = { pequeno: 2, medio: 3, grande: 5 } as const

export type FaseParaOCorte = { nome: string; instrucao?: string; tipo?: 'ambiente'; documentacao?: boolean; so_comentario?: boolean; medicao?: boolean; repositorio?: string }

// Avaliação de 30/10 (C2): a fase de medição não é fase de código — não conta no teto do porte.
export const ehFaseDeCodigoDoPlano = (f: FaseParaOCorte): boolean => f.tipo !== 'ambiente' && f.documentacao !== true && f.so_comentario !== true && f.medicao !== true

// ---------------------------------------------------------------------------------------------------------------------
// Avaliação de 30/10 (C8, Arquiteta do plano): a MASSA DE TESTE citada no `comoProvar` precisa ter sido conferida — a "OS 17" da sexta
// atividade da REIN veio literal do pedido, não tinha `temp_osn`, e custou 4 provas de tela e um cartão. Um registro concreto ("OS 17",
// "id 123", "cliente 15493", "pedido 9", "/os?id=17") só passa com um `consultar_ambiente` rodado na atividade; senão, descreva pelo tipo.
// ---------------------------------------------------------------------------------------------------------------------
const REGISTRO_CONCRETO = /\b(?:OS|ordem de servi[çc]o|id|c[óo]digo|cliente|pedido|produto|pe[çc]a|nota|pend[êe]ncia|contrato|usu[áa]rio|loja|temp_osn|cabmov_osn)\s*(?:n[ºo°]\.?|#|=|:)?\s*#?(\d{1,9})\b|[?&](?:id|os|idos|cliente|pedido|produto)=(\d{1,9})\b/i

/** O trecho de `comoProvar` que cita um registro concreto, ou `null`. */
export function registroConcretoNoComoProvar(comoProvar: string | undefined): string | null {
  if (!comoProvar) return null
  const m = REGISTRO_CONCRETO.exec(comoProvar)
  return m ? m[0].trim() : null
}

/** Uma linha por fase cujo `comoProvar` cita registro concreto — vazio quando nenhuma cita. */
export function fasesComMassaConcreta(fases: ReadonlyArray<{ nome?: string; comoProvar?: string }>, numeroInicial = 1): string[] {
  const linhas: string[] = []
  for (const [i, f] of fases.entries()) {
    const trecho = registroConcretoNoComoProvar(f.comoProvar)
    if (trecho) linhas.push(`fase ${numeroInicial + i}${f.nome ? ` ("${f.nome}")` : ''}: o comoProvar cita "${trecho}"`)
  }
  return linhas
}

export function recusaDeMassaSemConsulta(linhas: readonly string[], ambiente: string): string {
  return (
    `plano recusado, nada foi gravado — massa de teste citada sem conferir (avaliação de 30/10, C8):\n${linhas.map((l) => `- ${l}`).join('\n')}\n` +
    `Nenhum consultar_ambiente rodou nesta atividade. Confirme a massa com consultar_ambiente (tipo sql ou comando, ambiente "${ambiente}": o registro existe e tem o que a prova precisa — a "OS 17" da sexta atividade da REIN não tinha temp_osn e custou 4 provas e um cartão) e cite a medida, ` +
    `ou descreva a massa pelo TIPO ("uma OS do C7 com pendência no Ctrl-e; a QA escolhe pela lista") e grave o plano de novo.`
  )
}

export function recusaDoCorteDoPlano(fases: readonly FaseParaOCorte[], porte: string | undefined): string | null {
  const limite = porte && porte in TETO_DE_FASES_DE_CODIGO_POR_PORTE ? TETO_DE_FASES_DE_CODIGO_POR_PORTE[porte as keyof typeof TETO_DE_FASES_DE_CODIGO_POR_PORTE] : undefined
  const deCodigo = fases.filter(ehFaseDeCodigoDoPlano).length
  if (limite === undefined || deCodigo <= limite) return null
  return (
    `plano recusado, nada foi gravado: ${deCodigo} fases de código para porte ${porte}, e o teto é ${limite} (fase de ambiente, documentação e só-comentário não contam). ` +
    `Uma fase é uma ENTREGA TESTÁVEL por repositório, não uma camada: gateway + rota + repositório da mesma busca é UMA fase da Api (o teste de feature cobre as três); campo de busca com sugestões e "Ver mais" é UMA fase do Web; os pontos de prova da QA entram na fase da tela. ` +
    `Junte as fases que um único teste cobre e defina de novo (na quinta atividade da REIN, 30/10, 8 fases de código cabiam em 3 — cada uma custa decidir_teste, dev, julgar e um pacote de 40 KB).`
  )
}

/**
 * 15/11 (rodada 4 da REIN, item 3): o review aprovou e acrescentou a fase 12, "Medir a suíte inteira da Api e do Web" — 10 min de dev rodando
 * suíte, e a plataforma já mede as suítes inteiras sozinha (`suite-medida`, `suiteDaArvore.ts`) e o veredito usa essa medida. Fase cuja
 * instrução é SÓ rodar/medir a suíte (sem mudança de código, de teste ou de documento) é recusada. A fase `medicao: true` continua valendo
 * quando a plataforma ainda NÃO cobre os repositórios (a trava "Suíte: não rodada" do review a exige); com a medida da plataforma feita, também cai.
 */
const RE_RODAR_OU_MEDIR_SUITE = /\b(?:medir|medi[çc][ãa]o|rodar|rode|roda|executar|execute|conferir|confira)\b[^.\n]{0,70}\bsu[íi]tes?\b|\bsu[íi]tes? (?:inteira|completa|toda)\b/i
const RE_MUDA_CODIGO = /\b(?:corrij\w*|corrigir|ajust\w+|implement\w+|acrescent\w+|adicion\w+|cri[ea]r?|escrev\w+|troque|trocar|atualiz\w+|remov\w+|renome\w+|refator\w+|mude|mudar|altere|alterar|edite|editar|fa[çc]a)\b/i

/**
 * 16/11 (rodada 10 da REIN): o comando de teste do campo `teste` é o da suíte INTEIRA (sem filtro, arquivo nem área): `php artisan test`,
 * `npm test`, `npx vitest run`… A fase de medição da rodada 10 trazia "sem mudar código" e a limpeza de negação só tirava "não …".
 */
const RE_COMANDO_DE_SUITE_INTEIRA = /^(?:php artisan test|npm (?:run )?test|composer (?:run )?test|npx vitest(?: run)?|vendor\/bin\/(?:pest|phpunit)|pytest|go test \.\/\.\.\.|cargo test)$/i
const testeEhSuiteInteira = (teste: string | undefined): boolean => {
  const comando = /`([^`]+)`/.exec(teste ?? '')?.[1] ?? (teste ?? '').split(/:\s/)[0] ?? ''
  // O embrulho docker (`docker run … <imagem> php artisan test`) não muda qual é o comando.
  return RE_COMANDO_DE_SUITE_INTEIRA.test(comando.trim().replace(/^docker run\b.*?\s(?=(?:php artisan|npm|vendor\/|npx|composer|pytest))/i, ''))
}

export function faseSoDeRodarSuite(f: FaseParaOCorte & { teste?: string }): boolean {
  if (f.tipo === 'ambiente' || f.documentacao === true || f.so_comentario === true) return false
  // A marca `medicao: true` com a suíte inteira no nome, na instrução ou no teste basta: não depende de verbo na instrução.
  if (f.medicao === true && (RE_RODAR_OU_MEDIR_SUITE.test(`${f.nome}\n${f.instrucao ?? ''}`) || testeEhSuiteInteira(f.teste))) return true
  const instrucao = (f.instrucao ?? '').replace(/(?:n[ãa]o|sem) (?:altere|alterar|mude|mudar|toque|tocar|modifique|modificar|edite|editar|escreva|escrever|crie|criar)[^.\n]*/gi, '')
  if (!RE_RODAR_OU_MEDIR_SUITE.test(`${f.nome}\n${instrucao}`)) return false
  return !RE_MUDA_CODIGO.test(instrucao)
}

/**
 * A recusa de `acrescentar_fase` para a fase que só roda a suíte; `null` quando não é o caso. `plataformaCobre`: `suiteDaPlataformaCobre` já é
 * verdade. `plataformaMedira`: o repositório da fase tem comando de suíte declarado — a plataforma o mede de novo, sozinha, depois das
 * fases de correção (16/11, rodada 10: as duas fases de medição foram 17 min sem informação nova e a medida certa nunca veio).
 */
export function recusaDeFaseSoDeSuite(
  fases: ReadonlyArray<FaseParaOCorte & { teste?: string }>,
  plataformaCobre: boolean,
  plataformaMedira: (repositorio: string | undefined) => boolean = () => false
): string | null {
  const so = fases.filter((f) => faseSoDeRodarSuite(f) && (f.medicao !== true || plataformaCobre || plataformaMedira(f.repositorio)))
  if (!so.length) return null
  return (
    `fase recusada, nada foi acrescentado: ${so.map((f) => `"${f.nome}"`).join(', ')} só roda ou mede a suíte, sem mudar código — a plataforma mede a suíte inteira; o veredito usa essa medida. Ela mediu em paralelo ao review e mede de novo, sozinha, depois das fases de correção e antes do cartão do merge ("Suíte: não rodada" do revisor é o esperado). ` +
    'Uma fase é uma mudança com o teste dela. ' +
    (plataformaCobre ? '' : 'A fase de medição (medicao: true) só vale onde a plataforma não tem como medir (repositório sem comando de suíte) ou para medida que não é a suíte.')
  )
}

/** FLUXO-V3 §3: a fase "só de pontos de prova" (data-testid, seletores para a QA) não existe à parte — entra na fase da tela. */
const SO_PONTOS_DE_PROVA = /\b(?:pontos? de prova|data-testid|testids?|seletores (?:de|para) (?:a )?(?:qa|prova|teste))\b/i
export function faseSoDePontosDeProva(fases: readonly FaseParaOCorte[]): { numero: number; nome: string } | null {
  for (const [i, f] of fases.entries()) {
    if (!ehFaseDeCodigoDoPlano(f)) continue
    if (SO_PONTOS_DE_PROVA.test(f.nome)) return { numero: i + 1, nome: f.nome }
  }
  return null
}

export function recusaDeFaseSoDePontosDeProva(f: { numero: number; nome: string }): string {
  return `plano recusado, nada foi gravado: a fase ${f.numero} ("${f.nome}") é só de pontos de prova (data-testid/seletores para a QA) — isso entra na fase da tela que ela prova, não numa fase à parte (FLUXO-V3 §3; na quinta atividade da REIN a fase 7 foi só isso, com um ciclo inteiro de dev).`
}

/** O aviso (não recusa) do corte por camada, ou `null` quando o plano cabe no porte. Porte desconhecido (atividade antiga) não avisa. Desde o FLUXO-V3 (30/10) a régua que vale é `recusaDoCorteDoPlano`; esta fica para a atividade antiga e os testes. */
export function avisoDoCorteDoPlano(totalDeFases: number, porte: string | undefined): string | null {
  const limite = porte && porte in LIMITE_DE_FASES_POR_PORTE ? LIMITE_DE_FASES_POR_PORTE[porte as keyof typeof LIMITE_DE_FASES_POR_PORTE] : undefined
  if (limite === undefined || totalDeFases <= limite) return null
  return (
    `${totalDeFases} fases para porte ${porte}: uma fase é o que um teste prova; camadas do mesmo comando ficam juntas quando o teste é um só ` +
    `(na atividade de 27/10, 9 fases por camada custaram 9 sessões de dev). O porte ${porte} comporta até ${limite}: junte as fases que um único teste cobre.`
  )
}

/** Diretórios que uma instrução costuma citar sem arquivo ("em `src/`"): contam como "mexe em tudo que está dentro". */
const RE_DIRETORIO_CITADO = /(?:^|[\s`"'(,])((?:bin|src|docs|lib|scripts|tests?)\/[\w./-]*)/g

const normalizarCaminhoCitado = (c: string): string => c.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/[.,;:)]+$/, '').toLowerCase()

/**
 * Item 12: os caminhos que a instrução de uma fase cita — os arquivos (o `arquivosCitados` de `arquiteta.ts`, que já tira os exemplos de
 * comando, menos "1.2" e "e.g") e os diretórios (`src/`, `bin/`, `docs/`…, com barra no fim). Normalizados e sem repetição.
 */
export function caminhosDaInstrucao(instrucao: string, arquivosCitados: (instrucao: string) => string[]): string[] {
  const vistos = new Set<string>()
  for (const c of arquivosCitados(instrucao)) {
    const n = normalizarCaminhoCitado(c)
    // Versão ("1.2.3") e abreviatura ("e.g") não são arquivo: a extensão precisa ter letra, e o nome não pode ser só número.
    if (!n || !/\.[a-z0-9]*[a-z][a-z0-9]*$/.test(n) || /^(?:e\.g|i\.e)$/.test(n)) continue
    vistos.add(n)
  }
  RE_DIRETORIO_CITADO.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = RE_DIRETORIO_CITADO.exec(instrucao))) {
    const n = normalizarCaminhoCitado(m[1])
    if (/\.[a-z0-9]+$/.test(n)) continue // tem extensão: é arquivo, já entrou acima
    vistos.add(n.endsWith('/') ? n : `${n}/`)
  }
  return [...vistos]
}

/** Dois caminhos citados se sobrepõem: o mesmo arquivo (mesmo com `api/x.ts` × `x.ts`) ou um diretório que contém o outro. */
export function caminhosSeSobrepoem(a: string, b: string): boolean {
  if (a === b) return true
  const dirA = a.endsWith('/')
  const dirB = b.endsWith('/')
  if (dirA && b.startsWith(a)) return true
  if (dirB && a.startsWith(b)) return true
  if (dirA || dirB) return false
  return a.endsWith(`/${b}`) || b.endsWith(`/${a}`)
}

export type FaseParaOsGrupos = {
  numero: number
  instrucao: string
  depende?: number[]
  /** `ok` = já rodou: conta como dependência satisfeita e fica fora dos grupos. */
  estado?: string
  tipo?: string
  documentacao?: boolean
  so_comentario?: boolean
  repositorio?: string
}

/**
 * Item 12 (docs/G29-MELHORIAS-POR-AGENTE.md §2 item 5): o paralelismo que o PLANO permite, calculado dos arquivos que cada instrução cita.
 * `grupos` são conjuntos de fases que podem rodar JUNTAS em `executar_fases`: mesma "onda" de dependência (nenhuma depende de outra do
 * grupo, e todas as de que dependem já são de ondas anteriores) e nenhum caminho citado em comum. Fase sem caminho citado, de ambiente, de
 * documentação ou só-comentário nunca entra (não dá para provar que é independente / não roda em worktree). `avisos` aponta as
 * dependências declaradas entre fases SEM arquivo em comum — é a serialização que mais custou na atividade de 27/10 (9 fases em cadeia).
 */
export function paralelizavelDoPlano(
  fases: readonly FaseParaOsGrupos[],
  arquivosCitados: (instrucao: string) => string[],
  /** Só os avisos de dependência que tocam estas fases (as que `acrescentar_fase` acabou de criar); ausente = todas. */
  foco?: readonly number[]
): { grupos: number[][]; avisos: string[] } {
  const caminhos = new Map(fases.map((f) => [f.numero, caminhosDaInstrucao(f.instrucao, arquivosCitados)]))
  const porNumero = new Map(fases.map((f) => [f.numero, f]))
  const onda = new Map<number, number>()
  const ondaDe = (n: number, pilha: number[] = []): number => {
    const f = porNumero.get(n)
    if (!f || f.estado === 'ok' || pilha.includes(n)) return 0
    if (onda.has(n)) return onda.get(n)!
    const o = 1 + Math.max(0, ...(f.depende ?? []).map((d) => ondaDe(d, [...pilha, n])))
    onda.set(n, o)
    return o
  }
  const elegiveis = fases.filter((f) => f.estado !== 'ok' && f.tipo !== 'ambiente' && !f.documentacao && !f.so_comentario && (caminhos.get(f.numero) ?? []).length > 0)
  const porOnda = new Map<number, number[][]>()
  for (const f of [...elegiveis].sort((x, y) => x.numero - y.numero)) {
    const o = ondaDe(f.numero)
    const grupos = porOnda.get(o) ?? []
    const meus = caminhos.get(f.numero) ?? []
    const casa = grupos.find((g) =>
      g.every((n) => (porNumero.get(n)?.repositorio ?? '') === (f.repositorio ?? '') && !(caminhos.get(n) ?? []).some((c) => meus.some((m) => caminhosSeSobrepoem(c, m))))
    )
    if (casa) casa.push(f.numero)
    else grupos.push([f.numero])
    porOnda.set(o, grupos)
  }
  const grupos = [...porOnda.entries()].sort(([x], [y]) => x - y).flatMap(([, g]) => g).filter((g) => g.length >= 2).sort((x, y) => x[0]! - y[0]!)

  const pares: string[] = []
  for (const f of fases) {
    if (f.estado === 'ok' || f.tipo === 'ambiente' || f.documentacao || f.so_comentario) continue
    const meus = caminhos.get(f.numero) ?? []
    if (!meus.length) continue
    for (const d of f.depende ?? []) {
      const pai = porNumero.get(d)
      const dele = caminhos.get(d) ?? []
      if (!pai || pai.estado === 'ok' || pai.tipo === 'ambiente' || pai.documentacao || !dele.length) continue
      if (foco && !foco.includes(f.numero) && !foco.includes(d)) continue
      if (!dele.some((c) => meus.some((m) => caminhosSeSobrepoem(c, m)))) {
        pares.push(`fases ${d} e ${f.numero} não compartilham arquivo citado: se a dependência é só de ordem, tire-a para rodarem juntas`)
      }
    }
  }
  const mostrados = pares.slice(0, 4)
  if (pares.length > mostrados.length) mostrados.push(`(e mais ${pares.length - mostrados.length} dependência(s) entre fases sem arquivo em comum)`)
  return { grupos, avisos: mostrados }
}

/** "[2,3], [5,6]" — como os grupos aparecem na resposta, no PLAN.md e em `estado_da_atividade`. */
export const textoDosGrupos = (grupos: readonly (readonly number[])[]): string => grupos.map((g) => `[${g.join(',')}]`).join(', ')

/**
 * Item 19 (docs/G29-MELHORIAS-POR-AGENTE.md §5 item 2): a fase que deixa observável critério de tela ou API precisa dizer COMO a QA o
 * prova — a chamada ou os passos de tela, o dado de entrada e o que deve aparecer. Sem isso a QA improvisa o roteiro (na atividade de
 * 27/10 o campo ficou vazio). Sem PO todo critério é `codigo` e nada muda. Devolve uma recusa por fase.
 */
export function problemasDeComoProvar(
  fases: ReadonlyArray<{ nome?: string; atende?: readonly string[] | string; comoProvar?: string }>,
  spec: Pick<SpecJson, 'criterios'> | null,
  /**
   * PENDENCIAS-V2 item 5: os nomes dos logins da ficha (`navegador.json`). Com mais de um, o `comoProvar` de fase que atende critério
   * de TELA precisa dizer qual (`entrar_como`). Ausente/vazio = a ficha não tem login a escolher.
   */
  opcoes: { logins?: readonly string[]; numeroInicial?: number; /** 20/11: o projeto tem preview — o marcador `<endereço do preview>` vale (a plataforma o troca pela URL ao entregar à QA). */ temPreview?: boolean } = {}
): string[] {
  if (!spec) return []
  const provaPor = new Map(spec.criterios.map((c) => [c.id.toUpperCase(), c.provaPor]))
  const logins = (opcoes.logins ?? []).map((l) => l.trim()).filter(Boolean)
  const problemas: string[] = []
  for (const [i, f] of fases.entries()) {
    const numero = (opcoes.numeroInicial ?? 1) + i
    const rotulo = `fase ${numero}${f.nome ? ` ("${f.nome}")` : ''}`
    const ids = (Array.isArray(f.atende) ? f.atende : typeof f.atende === 'string' ? f.atende.split(/[,;]/) : [])
      .map((x) => x.trim().toUpperCase())
      .filter((x) => x && provaPor.has(x))
    const exigem = ids.filter((id) => provaPor.get(id) === 'tela' || provaPor.get(id) === 'api')
    if (!f.comoProvar?.trim()) {
      if (exigem.length)
        problemas.push(
          `${rotulo} atende ${exigem.map((id) => `${id} (${provaPor.get(id)})`).join(', ')} sem comoProvar: diga a chamada ou os passos de tela, o dado de entrada e o que deve aparecer`
        )
      continue
    }
    // D2 (rodada 0 da REIN): "<id de uma OS>" no comoProvar deixou a QA adivinhar — a lista mostra o NÚMERO (1016) e a API busca por id
    // (1016 = id 17): ela abriu /os?os=1016 (404) e /os?os=1 e julgou que "a doca não aparece". Marcador é recusado: valor concreto
    // (a Arquiteta consulta o ambiente) ou a instrução de como obter.
    const marcador = marcadorNoComoProvar(f.comoProvar, { temPreview: opcoes.temPreview === true })
    if (marcador && exigem.length) {
      // 20/11: o marcador de ENDEREÇO não é o de valor de dado: o que escrever no lugar é outro (o endereço literal ou a palavra que a plataforma resolve).
      const ehEndereco = /endere[cç]o|\burl\b|\bhost\b|homologa[cç][aã]o/i.test(marcador)
      problemas.push(
        ehEndereco
          ? `${rotulo}: o comoProvar tem o marcador "${marcador}", que a plataforma não sabe trocar${opcoes.temPreview === true ? '' : ' (este projeto não declara preview)'}. ` +
              `${opcoes.temPreview === true ? 'Só `<endereço do preview>` ela resolve (pela URL do preview de pé quando a QA abre). ' : ''}Escreva o endereço literal (um dos hosts da ficha de QA, de consultar_ambiente) ou a rota relativa ("abra /os …"): a QA já entra pelo host da ficha.`
          : `${rotulo}: o comoProvar tem o marcador "${marcador}" — a QA não adivinha o valor (rodada 0: 1016 é o número da OS, o id é 17). Escreva um valor concreto (consulte o ambiente com consultar_ambiente) ou a instrução de como obter ("abra /os e use o id do primeiro item da lista: o id está em …")`
      )
    }
    // Item 5 (REIN 27/10: a QA gastou 7 min e 9 provas de tela para achar a rota de Configurações): critério de TELA pede a rota
    // exata (ou a URL) e, quando a ficha tem mais de um login, o nome do login a usar.
    const deTela = exigem.filter((id) => provaPor.get(id) === 'tela')
    if (!deTela.length) continue
    const falta = faltaNoComoProvarDeTela(f.comoProvar, logins)
    if (falta.length)
      problemas.push(
        `${rotulo} atende ${deTela.join(', ')} (tela) e o comoProvar não diz ${falta.join(' nem ')}: a QA não procura a tela — escreva a rota exata (começando por /, ex.: "/configuracoes/sobre") ou a URL${logins.length > 1 ? `, e o login da ficha a usar (entrar_como: ${logins.join(' | ')})` : ''}`
      )
  }
  return problemas
}

/**
 * 15/11 (avaliação de 14/11, foco 1.1): o roteiro da QA nunca foi rodado antes do ok. Na atividade 2 ele usava o código do legado (31623) onde a
 * rota recebe o id local (594) e citava `GET /clientes/busca`, que não existe: a QA gastou o tempo descobrindo isso. Agora cada critério de API
 * leva no `comoProvar` a linha `ensaio: <MÉTODO> <rota> → <status>` (a primeira chamada do roteiro, já feita), e o `aprovar_plano` confere que
 * ela foi feita nesta atividade (`chamar_api`, ou `ler_legado` para GET).
 */
export const RE_ENSAIO_DO_COMOPROVAR = /^[ \t>*-]*ensaio\s*:\s*(GET|HEAD|POST|PUT|PATCH|DELETE)\s+(\S+?)\s*(?:→|->|=>)\s*(\d{3})\b/gim

export type EnsaioDeApi = { metodo: string; rota: string; status: number }
/** `falhouPorRede`: a chamada não teve resposta (timeout, conexão que caiu) — é o que torna "ensaio: indisponível" admissível. */
export type ChamadaDeApiFeita = { metodo: string; url: string; status?: number; falhouPorRede?: boolean }

/**
 * 15/11 (coordenação): o ensaio não pode virar trava sem saída — com a VPN caída ou o serviço fora a Arquiteta nunca o conseguiria. A linha
 * "ensaio: indisponível — <motivo concreto>" vale SÓ se houver, nesta atividade, uma chamada (chamar_api ou ler_legado) que falhou por rede ou timeout.
 */
export const RE_ENSAIO_INDISPONIVEL = /^[ \t>*-]*ensaio\s*:\s*indispon[ií]vel\s*(?:—|–|-|:)\s*(\S[^\n]*)$/gim

export function motivosDeEnsaioIndisponivel(comoProvar: string | undefined): string[] {
  if (!comoProvar) return []
  return [...comoProvar.matchAll(RE_ENSAIO_INDISPONIVEL)].map((m) => m[1]!.trim())
}

/** Os motivos de "ensaio: indisponível" do plano (sem repetir), para o cartão do plano mostrar em destaque. */
export function ensaiosNaoFeitosDoPlano(fases: ReadonlyArray<{ comoProvar?: string }>): string[] {
  return [...new Set(fases.flatMap((f) => motivosDeEnsaioIndisponivel(f.comoProvar)))]
}

export function ensaiosDoComoProvar(comoProvar: string | undefined): EnsaioDeApi[] {
  if (!comoProvar) return []
  return [...comoProvar.matchAll(RE_ENSAIO_DO_COMOPROVAR)].map((m) => ({ metodo: m[1]!.toUpperCase(), rota: m[2]!, status: Number(m[3]) }))
}

/** `https://h/api/v1/clientes/594?x=1` e `/clientes/594` → o caminho (sem host, sem barra final; a query só se o ensaio a cita). */
function caminhoDaRota(rota: string, comQuery: boolean): string {
  let t = rota.trim().replace(/^[a-z]+:\/\/[^/]+/i, '')
  if (!comQuery) t = t.replace(/\?.*$/, '')
  t = t.replace(/\/+$/, '')
  return t.startsWith('/') ? t : `/${t}`
}

/** Uma chamada feita cobre o ensaio? Mesmo método, mesmo status, e o caminho da chamada termina no da rota do ensaio (a api pode ter prefixo: /api/v1). */
export function chamadaCobreOEnsaio(e: EnsaioDeApi, c: ChamadaDeApiFeita): boolean {
  if (c.metodo.toUpperCase() !== e.metodo || c.status !== e.status) return false
  const comQuery = e.rota.includes('?')
  const alvo = caminhoDaRota(e.rota, comQuery)
  const feito = caminhoDaRota(c.url, comQuery)
  return feito === alvo || feito.endsWith(alvo)
}

/**
 * As chamadas de API que a atividade fez: `provas/qa/<n>/requisicao.json` (método e URL) com o `resposta.json` (status). Sem resposta (conexão
 * que falhou) a chamada fica sem status e não cobre ensaio nenhum.
 */
export function chamadasDeApiDaAtividade(pastaDaAtividade: string): ChamadaDeApiFeita[] {
  const raiz = join(pastaDaAtividade, 'provas', 'qa')
  let pastas: string[] = []
  try {
    pastas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
  } catch {
    return []
  }
  const feitas: ChamadaDeApiFeita[] = []
  for (const nome of pastas) {
    try {
      const req = JSON.parse(readFileSync(join(raiz, nome, 'requisicao.json'), 'utf8')) as { metodo?: string; url?: string }
      if (!req.metodo || !req.url) continue
      let status: number | undefined
      let semResposta = false
      try {
        const resp = JSON.parse(readFileSync(join(raiz, nome, 'resposta.json'), 'utf8')) as { status?: number; erro?: string }
        if (typeof resp.status === 'number') status = resp.status
        else if (resp.erro) semResposta = true
      } catch {
        // sem resposta: a tentativa existe, o status não
      }
      feitas.push({ metodo: req.metodo, url: req.url, ...(status !== undefined ? { status } : {}), ...(semResposta ? { falhouPorRede: true } : {}) })
    } catch {
      // pasta de prova que não é de chamada (dados-*, tela): fora
    }
  }
  return feitas
}

/**
 * Confere o ensaio de cada critério de API. `leituras` são as do `ler_legado` (GET assinado: o status do legado não é gravado, então só
 * cobre ensaio GET com status 2xx e leitura que deu certo). Devolve as recusas; sem ficha de host o chamador não chama isto (passa com aviso).
 */
export function problemasDeEnsaioDeApi(
  fases: ReadonlyArray<{ numero?: number; atende?: readonly string[] | string; comoProvar?: string }>,
  spec: Pick<SpecJson, 'criterios'> | null,
  chamadas: ReadonlyArray<ChamadaDeApiFeita>,
  leituras: ReadonlyArray<{ rotas: readonly string[]; ok: boolean }> = []
): string[] {
  if (!spec) return []
  const problemas: string[] = []
  for (const c of spec.criterios.filter((x) => x.provaPor === 'api')) {
    const deste = fases
      .map((f, i) => ({ f, numero: f.numero ?? i + 1 }))
      .filter(({ f }) => (Array.isArray(f.atende) ? f.atende : typeof f.atende === 'string' ? f.atende.split(/[,;]/) : []).some((x) => x.trim().toUpperCase() === c.id.toUpperCase()))
    if (!deste.length) continue
    const ensaios = deste.flatMap(({ f, numero }) => ensaiosDoComoProvar(f.comoProvar).map((e) => ({ ...e, numero })))
    const indisponiveis = deste.flatMap(({ f }) => motivosDeEnsaioIndisponivel(f.comoProvar))
    if (!ensaios.length && indisponiveis.length) {
      const falhou = chamadas.some((x) => x.falhouPorRede) || leituras.some((l) => !l.ok)
      if (!falhou) {
        problemas.push(
          `${c.id} (api): "ensaio: indisponível — ${indisponiveis[0]}" não vale, porque nenhuma chamada desta atividade falhou por rede ou timeout. Tente a primeira chamada do roteiro agora (chamar_api, ou ler_legado para GET): se ela cair, a linha passa; se responder, cole o status no ensaio`
        )
      }
      continue
    }
    if (!ensaios.length) {
      problemas.push(
        `${c.id} (api) sem ensaio: o comoProvar da fase ${deste.map((d) => d.numero).join(' ou ')} precisa de uma linha "ensaio: <MÉTODO> <rota com o id que o roteiro usa> → <status>", a primeira chamada do roteiro JÁ FEITA agora (chamar_api, ou ler_legado para GET); com o ambiente fora do ar, "ensaio: indisponível — <motivo concreto>" depois de uma chamada que falhou. ` +
          'Na atividade de 14/11 o roteiro usava o código do legado onde a rota recebe o id local, e citava uma rota que não existe: a QA gastou o tempo descobrindo isso'
      )
      continue
    }
    for (const e of ensaios) {
      const feita = chamadas.some((x) => chamadaCobreOEnsaio(e, x))
      const lida =
        e.metodo === 'GET' &&
        e.status >= 200 &&
        e.status < 300 &&
        leituras.some((l) => l.ok && l.rotas.some((r) => caminhoDaRota(e.rota, false).endsWith(caminhoDaRota(r, false))))
      if (feita || lida) continue
      const mesmaRota = chamadas.filter((x) => x.metodo.toUpperCase() === e.metodo && caminhoDaRota(x.url, false).endsWith(caminhoDaRota(e.rota, false)))
      problemas.push(
        `${c.id} (api), fase ${e.numero}: o ensaio "${e.metodo} ${e.rota} → ${e.status}" não bate com nenhuma chamada desta atividade` +
          (mesmaRota.length ? ` (a rota foi chamada e deu ${mesmaRota.map((x) => x.status ?? 'sem resposta').join(' / ')}: corrija a rota, o id ou o status do roteiro)` : ': chame-a agora com chamar_api (ou ler_legado, se for GET do legado) e copie o status que voltou. Rota que dá 404 é rota que o roteiro não pode citar')
      )
    }
  }
  return problemas
}

/** Os critérios de API cujas fases ainda não trazem a linha "ensaio:" — o aviso do definir_fases (a recusa é do aprovar_plano, que também confere as chamadas). */
export function criteriosDeApiSemLinhaDeEnsaio(
  fases: ReadonlyArray<{ atende?: readonly string[] | string; comoProvar?: string }>,
  spec: Pick<SpecJson, 'criterios'> | null
): string[] {
  if (!spec) return []
  return spec.criterios
    .filter((c) => c.provaPor === 'api')
    .filter((c) => {
      const deste = fases.filter((f) => (Array.isArray(f.atende) ? f.atende : typeof f.atende === 'string' ? f.atende.split(/[,;]/) : []).some((x) => x.trim().toUpperCase() === c.id.toUpperCase()))
      return deste.length > 0 && !deste.some((f) => ensaiosDoComoProvar(f.comoProvar).length || motivosDeEnsaioIndisponivel(f.comoProvar).length)
    })
    .map((c) => c.id)
}

/**
 * 16/11 (rodada 8 da REIN, item 4; AMB-2 falhou com 0 ensaios): a fase de código que a triagem ou o review ACRESCENTA ao plano já aprovado segue a mesma
 * regra da fase do plano (o `aprovar_plano` recusa o critério de API sem linha `ensaio:`). A fase 5 nasceu na triagem com o comoProvar em prosa
 * ("GET /api/v1/clientes/{id}/cabecalho → 200 …"), a 7 nasceu no review herdando o da Web, e o ensaio de API (que só roda com linha `ensaio:` ou `depois:`) não rodou
 * nenhuma vez. O detector é o do plano: a fase atende critério `provaPor: api`; aqui só se acrescenta que ela seja de repositório COBERTO pelo ambiente da atividade
 * (é lá que o ensaio roda) e de código. `indisponível` vale como no plano (a conferência da chamada que falhou fica com o aprovar_plano). Devolve uma recusa por fase.
 */
export function fasesNovasDeApiSemEnsaio(
  fases: ReadonlyArray<{ nome?: string; repositorio?: string | null; atende?: readonly string[] | string; comoProvar?: string; tipo?: string; documentacao?: boolean; so_comentario?: boolean; medicao?: boolean }>,
  spec: Pick<SpecJson, 'criterios'> | null,
  cobertura: { cobertos: readonly string[]; multi: boolean; nomeDaPasta: string } | null,
  numeroInicial?: number
): string[] {
  if (!spec || !cobertura) return []
  const idsDeApi = new Set(spec.criterios.filter((c) => c.provaPor === 'api').map((c) => c.id.toUpperCase()))
  if (!idsDeApi.size) return []
  const problemas: string[] = []
  fases.forEach((f, i) => {
    if (f.tipo === 'ambiente' || f.documentacao || f.so_comentario || f.medicao) return
    const daFase = f.repositorio ?? (cobertura.multi ? undefined : cobertura.nomeDaPasta)
    if (!daFase || !cobertura.cobertos.includes(daFase)) return
    const atende = (Array.isArray(f.atende) ? f.atende : typeof f.atende === 'string' ? f.atende.split(/[,;\s]+/) : []).map((x) => x.trim().toUpperCase())
    const deApi = atende.filter((x) => idsDeApi.has(x))
    if (!deApi.length) return
    if (ensaiosDoComoProvar(f.comoProvar).length || depoisDoComoProvar(f.comoProvar).length || motivosDeEnsaioIndisponivel(f.comoProvar).length) return
    // O exemplo vem do próprio comoProvar: a primeira "MÉTODO /rota … → status" em prosa vira a linha no formato certo.
    // A rota em prosa traz o placeholder com explicação ("{id do cliente QA, codcadgeral 31639}"): vira o número que ele cita, ou "<id>".
    const prosa = (f.comoProvar ?? '').match(/\b(GET|HEAD|POST|PUT|PATCH|DELETE)\s+(\/(?:[^\s{,;)]|\{[^}]*\})+)[^\n→]{0,160}?(?:→|->|=>)\s*(\d{3})\b/)
    const rotaDoExemplo = prosa ? prosa[2]!.replace(/\{[^}]*\}/g, (m) => /\b(\d{2,})\b/.exec(m)?.[1] ?? '<id>') : ''
    const exemplo = prosa ? `ensaio: ${prosa[1]} ${rotaDoExemplo} → ${prosa[3]}` : 'ensaio: GET /api/v1/<rota que o critério prova> → 200'
    const numero = numeroInicial !== undefined ? numeroInicial + i : undefined
    problemas.push(
      `a fase ${numero !== undefined ? `${numero} ` : ''}("${f.nome ?? ''}") mexe em ${daFase} (coberto pelo ambiente da atividade) e atende ${deApi.join(', ')}, critério de API, mas o comoProvar dela não traz linha "ensaio:" nem "depois:": ` +
        `sem elas o ensaio de API depois da fase não roda (na rodada 8 da REIN foram 0 ensaios). Acrescente, em linha própria no começo do comoProvar, no formato \`MÉTODO rota → status\` (a rota com o id real que o roteiro usa, sem {id}): \`${exemplo}\` ` +
        '(o status de ANTES da fase; para a rota nova, `depois: MÉTODO rota → status` com o status esperado). Se o ambiente está fora, "ensaio: indisponível — <motivo concreto>".'
    )
  })
  return problemas
}

/**
 * 15/11 (ambiente por atividade, etapa 2; decisão do Jean: o "meio-termo"): a linha OPCIONAL `depois: <MÉTODO> <rota> → <status>` do comoProvar
 * fixa o status que a rota deve devolver DEPOIS da fase — é o que cobre rota nova (que o `ensaio:`, o status de ANTES, nunca pode citar).
 * Sem a linha, o ensaio depois da fase só confere "não quebrou" (nada de 5xx, nem conexão que falha, com o ambiente de pé).
 */
export const RE_DEPOIS_DO_COMOPROVAR = /^[ \t>*-]*depois\s*:\s*(GET|HEAD|POST|PUT|PATCH|DELETE)\s+(\S+?)\s*(?:→|->|=>)\s*(\d{3})\b/gim
/** Toda linha que COMEÇA por "depois:" — a forma é conferida contra a regex acima. */
const RE_LINHA_DEPOIS = /^[ \t>*-]*depois\s*:.*$/gim

export function depoisDoComoProvar(comoProvar: string | undefined): EnsaioDeApi[] {
  if (!comoProvar) return []
  return [...comoProvar.matchAll(RE_DEPOIS_DO_COMOPROVAR)].map((m) => ({ metodo: m[1]!.toUpperCase(), rota: m[2]!, status: Number(m[3]) }))
}

/** `depois:` mal formada, com status que não é de resposta esperada (só 2xx a 4xx) ou dita duas vezes com status diferente. Uma recusa por problema. */
export function problemasDeLinhaDepois(fases: ReadonlyArray<{ nome?: string; comoProvar?: string }>, numeroInicial = 1): string[] {
  const problemas: string[] = []
  for (const [i, f] of fases.entries()) {
    const rotulo = `fase ${numeroInicial + i}${f.nome ? ` ("${f.nome}")` : ''}`
    const comoProvar = f.comoProvar ?? ''
    for (const linha of comoProvar.match(RE_LINHA_DEPOIS) ?? []) {
      const m = [...linha.matchAll(RE_DEPOIS_DO_COMOPROVAR)][0]
      if (!m) problemas.push(`${rotulo}: a linha "${linha.trim().slice(0, 120)}" não tem a forma "depois: <MÉTODO> <rota> → <status>" (ex.: "depois: PUT /clientes/623 → 422")`)
    }
    const vistos = new Map<string, number>()
    for (const d of depoisDoComoProvar(comoProvar)) {
      if (d.status < 200 || d.status > 499) problemas.push(`${rotulo}: "depois: ${d.metodo} ${d.rota} → ${d.status}" — o status esperado depois da fase é 2xx, 3xx ou 4xx; 5xx é o que o ensaio já recusa sozinho`)
      const chave = `${d.metodo} ${caminhoDaRota(d.rota, d.rota.includes('?'))}`
      const antes = vistos.get(chave)
      if (antes !== undefined && antes !== d.status) problemas.push(`${rotulo}: "depois:" diz ${antes} e ${d.status} para ${d.metodo} ${d.rota} — uma rota, um status`)
      vistos.set(chave, d.status)
    }
  }
  return problemas
}

export type RotaDoEnsaio = { metodo: string; rota: string; /** O status que a linha `depois:` fixa; ausente = só "não quebrou". */ esperado?: number }

/**
 * As rotas que o ensaio depois da fase chama: as do `ensaio:` (só "não quebrou") e as do `depois:` (status exato). A mesma rota nas duas
 * vale uma vez, com o status do `depois:`. `DELETE` só entra pelo `depois:`: o `ensaio:` de DELETE é o status de ANTES e chamá-lo apagaria
 * o registro do preview que a QA ainda vai usar.
 */
export function rotasDoEnsaioDaFase(comoProvar: string | undefined): RotaDoEnsaio[] {
  const porChave = new Map<string, RotaDoEnsaio>()
  for (const e of ensaiosDoComoProvar(comoProvar)) {
    if (e.metodo === 'DELETE') continue
    const chave = `${e.metodo} ${caminhoDaRota(e.rota, e.rota.includes('?'))}`
    if (!porChave.has(chave)) porChave.set(chave, { metodo: e.metodo, rota: e.rota })
  }
  for (const d of depoisDoComoProvar(comoProvar)) {
    porChave.set(`${d.metodo} ${caminhoDaRota(d.rota, d.rota.includes('?'))}`, { metodo: d.metodo, rota: d.rota, esperado: d.status })
  }
  return [...porChave.values()]
}

/**
 * 20/11: os marcadores que a PLATAFORMA sabe resolver, lista curta e fechada. Só `<endereço do preview>`: a URL do preview de pé está em
 * `preview-ativo.json` (`url`) e a QA a recebe no prompt de abertura. `<endereço da homologação>` NÃO entra: a ficha de QA pode declarar
 * vários hosts e nenhum é "o" da atividade — a plataforma teria de chutar um, que é o que o marcador-recusa existe para evitar.
 */
export const RE_ENDERECO_DO_PREVIEW = /<\s*endere[cç]o\s+do\s+preview\s*>/gi

/**
 * Troca `<endereço do preview>` pela URL do preview de pé (`preview-ativo.json`) no texto que vai à QA. Sem preview de pé deixa o texto como está
 * (a QA vê o marcador junto do aviso "sem preview de pé agora"). Gêmea de `trocarEnderecoDoPreview` em `ponte/ponte-arquiteta.mjs`.
 */
export function resolverMarcadoresDoComoProvar(texto: string, urlDoPreview: string | null | undefined): string {
  const url = urlDoPreview?.trim()
  return url ? texto.replace(RE_ENDERECO_DO_PREVIEW, url) : texto
}

/**
 * D2: o marcador `<…>` ("<id de uma OS>", "<número>") num comoProvar, ou `null`. Tag HTML curta (`<br>`, `<b>`) não conta: o marcador tem espaço ou acento, ou mais de 12 letras.
 * 20/11: com `temPreview`, `<endereço do preview>` não conta (a plataforma o resolve ao entregar à QA).
 */
export function marcadorNoComoProvar(comoProvar: string, opcoes: { temPreview?: boolean } = {}): string | null {
  for (const m of comoProvar.matchAll(/<([^<>\n]{2,80})>/g)) {
    const dentro = m[1].trim()
    if (/^\/?[a-z][a-z0-9-]{0,11}$/i.test(dentro)) continue
    if (opcoes.temPreview && /^endere[cç]o\s+do\s+preview$/i.test(dentro)) continue
    return `<${dentro}>`
  }
  return null
}

/**
 * D1 (rodada 0 da REIN): o comoProvar de tela mandou "entrar com o login da ficha (Suporte)", que é o login do Ctrl-e no teste05, e o
 * preview local só abre pela entrada de demonstração — a QA foi parar na tela "Entrar" duas vezes. Numa atividade com preview
 * (o projeto declara `preview.json`, ou já há `preview-ativo.json` na pasta), a fase de TELA cujo comoProvar cita o login da ficha
 * ganha AVISO (não recusa: a prova pode ser mesmo no hospedado). Devolve um aviso por fase.
 */
export function avisosDeLoginDaFichaNoPreview(
  fases: ReadonlyArray<{ nome?: string; atende?: readonly string[] | string; comoProvar?: string }>,
  spec: Pick<SpecJson, 'criterios'> | null,
  opcoes: { temPreview: boolean; logins?: readonly string[]; numeroInicial?: number }
): string[] {
  if (!opcoes.temPreview || !spec) return []
  const deTela = new Set(spec.criterios.filter((c) => c.provaPor === 'tela').map((c) => c.id.toUpperCase()))
  const logins = (opcoes.logins ?? []).map((l) => l.trim()).filter(Boolean)
  const avisos: string[] = []
  for (const [i, f] of fases.entries()) {
    const texto = f.comoProvar?.trim() ?? ''
    if (!texto) continue
    const ids = (Array.isArray(f.atende) ? f.atende : typeof f.atende === 'string' ? f.atende.split(/[,;]/) : []).map((x) => x.trim().toUpperCase())
    if (!ids.some((id) => deTela.has(id))) continue
    const citaFicha = /login\s+da\s+ficha|entrar[_ ]como|entrar\s+com\s+o\s+login/i.test(texto) || logins.some((l) => l !== 'preview' && new RegExp(`(^|[^\\w-])${l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\w-]|$)`, 'i').test(texto))
    if (!citaFicha || /\bpreview\b/i.test(texto)) continue
    const numero = (opcoes.numeroInicial ?? 1) + i
    avisos.push(
      `fase ${numero}${f.nome ? ` ("${f.nome}")` : ''}: o comoProvar manda entrar com o login da ficha, mas esta atividade tem preview — o preview local só abre pela entrada de demonstração (login "preview", que subir_preview registra); o login da ficha é do sistema hospedado e lá a QA cai na tela "Entrar" (rodada 0). Diga "no preview, entre pelo login preview" (ou que a prova é no hospedado, e por quê).`
    )
  }
  return avisos
}

/**
 * K (rodada 0 da REIN): `definir_fases` avisou "C6 sem fase" para o critério de documentação, que por desenho não é fase (decisão 9:
 * `documentar` no fechamento). Critério de documentação = `provaPor: codigo` e texto que fala de documentar/catálogo/base da verdade
 * (ou o campo `documentacao: true` no critério, se a SPEC o trouxer). Devolve os ids.
 */
export function criteriosDeDocumentacao(spec: { criterios: ReadonlyArray<{ id: string; texto: string; provaPor: string; documentacao?: boolean }> } | null): string[] {
  if (!spec) return []
  return spec.criterios
    .filter((c) => c.documentacao === true || (c.provaPor === 'codigo' && /\b(documenta\w*|cat[aá]logo|base da verdade|\.IA\b|README|docs\/|ADR)/i.test(c.texto)))
    .map((c) => c.id)
}

/**
 * K: reescreve a mensagem de `definirFases`/`acrescentarFases` — tira os critérios de documentação do aviso "sem nenhuma fase que os
 * atenda" e diz, por eles, "Cn é documentação: `documentar` no fechamento". Mensagem sem o aviso volta como está.
 */
export function ajustarAvisoDeCriteriosSemFase(mensagem: string, idsDeDocumentacao: readonly string[]): string {
  if (!idsDeDocumentacao.length) return mensagem
  const re = /\n\n⚠ critério\(s\) sem nenhuma fase que os atenda: ([^\n]*?)( — releia o plano antes do gate)?\.(?=\n|$)/
  const m = re.exec(mensagem)
  if (!m) return mensagem
  const doc = new Set(idsDeDocumentacao.map((x) => x.toUpperCase()))
  const ids = m[1].split(',').map((x) => x.trim()).filter(Boolean)
  const restantes = ids.filter((id) => !doc.has(id.toUpperCase()))
  const deDoc = ids.filter((id) => doc.has(id.toUpperCase()))
  const linhaDoc = deDoc.length ? `\n\n${deDoc.map((id) => `${id} é documentação: \`documentar\` no fechamento (não é fase, decisão 9 do Jean).`).join(' ')}` : ''
  const linhaResto = restantes.length ? `\n\n⚠ critério(s) sem nenhuma fase que os atenda: ${restantes.join(', ')}${m[2] ?? ''}.` : ''
  return mensagem.replace(m[0], `${linhaResto}${linhaDoc}`)
}

/** Uma rota (`/algo`, no começo ou depois de espaço/aspas/parêntese), a raiz `/` sozinha (a página inicial é rota) ou uma URL http(s). */
const RE_ROTA_OU_URL = /(^|[\s"'`(:])\/([\w.~-][\w./~:?=&%-]*)?(?=$|[\s"'`).,;:])|https?:\/\/\S+/i

/** O que falta num `comoProvar` de critério de tela: "a rota (ou URL)" e, com mais de um login na ficha, "o login (entrar_como)". */
export function faltaNoComoProvarDeTela(comoProvar: string, logins: readonly string[]): string[] {
  const falta: string[] = []
  if (!RE_ROTA_OU_URL.test(comoProvar)) falta.push('a rota (ou URL) da tela')
  if (logins.length > 1 && !logins.some((l) => new RegExp(`(^|[^\\w-])${l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\w-]|$)`, 'i').test(comoProvar))) {
    falta.push(`qual login da ficha usar (entrar_como: ${logins.join(' | ')})`)
  }
  return falta
}

// ---------------------------------------------------------------------------------------------------------------------
// PENDENCIAS-V2 item 6 — o padrão que o CLAUDE.md EXIGE para um tipo de mudança é padrão da fase e verificação do review
// ---------------------------------------------------------------------------------------------------------------------

/** Uma exigência do `CLAUDE.md`: a linha, o comando (entre crases) e os alvos (extensão `.vue`, glob `*.blade.php` ou pasta `src/telas/`). */
export type ExigenciaDoClaudeMd = { linha: string; comando: string; alvos: string[] }

const RE_PALAVRA_DE_EXIGENCIA = /\b(exig\w*|rod[ae]\w*|precis\w*|obrigat[oó]ri\w*|sempre)\b/i
const RE_COMANDO = /^(npm|npx|pnpm|yarn|node|php|composer|python|pytest|make|cargo|go|dotnet|bun|deno|\.\/|bin\/)/i

/**
 * Extrator SIMPLES por regex, como o item 6 pede: linhas do `CLAUDE.md` com crases E uma das palavras exige|roda|precisa|obrigatório|
 * sempre. O comando é o trecho entre crases que parece comando (`npm run conferir:telas`, `composer test`); os alvos são os outros
 * trechos entre crases (`.vue`, `*.blade.php`, `src/telas/`) mais as extensões soltas da linha ("arquivos .vue"). Linha sem comando ou
 * sem alvo não é exigência. Na REIN de 27/10 o `CLAUDE.md` do Web exigia `npm run conferir:telas` para `.vue`, o plano não o pôs nos
 * `padroes` e o revisor o cobrou em vez de rodar.
 */
export function exigenciasDoClaudeMd(texto: string): ExigenciaDoClaudeMd[] {
  const saida: ExigenciaDoClaudeMd[] = []
  for (const bruta of texto.replace(/\r\n/g, '\n').split('\n')) {
    const linha = bruta.trim()
    if (!linha.includes('`') || !RE_PALAVRA_DE_EXIGENCIA.test(linha)) continue
    const trechos = [...linha.matchAll(/`([^`]+)`/g)].map((m) => m[1]!.trim()).filter(Boolean)
    const comando = trechos.find((t) => RE_COMANDO.test(t) || /\s--?\w/.test(t))
    if (!comando) continue
    const alvos = new Set<string>()
    for (const t of trechos) {
      if (t === comando) continue
      if (/^\*?\.[\w.]+$/.test(t) || /[\\/]/.test(t) || /^\*\*?\//.test(t)) alvos.add(t.replace(/^\*(?=\.)/, ''))
    }
    for (const m of linha.replace(/`[^`]+`/g, ' ').matchAll(/(?:^|[\s(,])(\*?\.[a-z][\w.]{0,12})(?=[\s,.;:)]|$)/gi)) alvos.add(m[1]!.replace(/^\*(?=\.)/, ''))
    if (!alvos.size) continue
    saida.push({ linha, comando, alvos: [...alvos] })
  }
  return saida
}

/** O arquivo bate com um alvo da exigência? Extensão (`.vue` ↔ `Sobre.vue`), glob simples (`*.blade.php`) ou pasta/prefixo (`src/telas/`). */
export function arquivoCasaComAlvo(arquivo: string, alvo: string): boolean {
  const a = arquivo.trim().replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()
  const t = alvo.trim().replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()
  if (!a || !t) return false
  if (/^\.[\w.]+$/.test(t)) return a.endsWith(t)
  if (t.includes('*')) {
    const re = new RegExp(`(^|/)${t.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*\*\//g, '(.*/)?').replace(/\*/g, '[^/]*')}$`)
    return re.test(a)
  }
  const pasta = t.endsWith('/') ? t : `${t}/`
  return a === t || a.startsWith(pasta) || a.includes(`/${pasta}`) || a.endsWith(`/${t}`)
}

/** As exigências cujos alvos casam com algum dos `arquivos` (os tocados pela atividade, ou os citados por uma fase). */
export function exigenciasQueCasam(exigencias: readonly ExigenciaDoClaudeMd[], arquivos: readonly string[]): ExigenciaDoClaudeMd[] {
  return exigencias.filter((e) => e.alvos.some((alvo) => arquivos.some((arq) => arquivoCasaComAlvo(arq, alvo))))
}

/** O comando da exigência já está entre os `padroes` da fase (citado literalmente, ou pelo nome do script `conferir:telas`)? */
function padroesCitamOComando(padroes: readonly string[] | undefined, comando: string): boolean {
  const alvo = comando.trim().toLowerCase()
  const script = /^(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?([\w:.-]+)/i.exec(comando)?.[1]?.toLowerCase()
  return (padroes ?? []).some((p) => {
    const q = p.toLowerCase()
    return q.includes(alvo) || (!!script && script.includes(':') && q.includes(script))
  })
}

/**
 * Item 6: AVISO (não recusa) por fase cuja instrução toca arquivos do tipo que o `CLAUDE.md` do repositório dela condiciona a um
 * comando, quando esse comando não está nos `padroes`. `lerClaudeMd(repositorio)` devolve o texto do CLAUDE.md da fase (ou `''`);
 * `citados(instrucao)` os arquivos citados. Fase de ambiente, documentação e só-comentário ficam de fora. Devolve uma linha por caso,
 * com a linha do CLAUDE.md, para a Arquiteta corrigir os `padroes` antes do gate (ou o techlead, na correção).
 */
export function avisosDePadroesExigidosPeloClaudeMd(
  fases: ReadonlyArray<{ nome?: string; instrucao: string; padroes?: readonly string[]; repositorio?: string; tipo?: string; documentacao?: boolean; so_comentario?: boolean }>,
  lerClaudeMd: (repositorio: string | undefined) => string,
  citados: (instrucao: string) => string[],
  numeroInicial = 1
): string[] {
  const avisos: string[] = []
  const cache = new Map<string, ExigenciaDoClaudeMd[]>()
  for (const [i, f] of fases.entries()) {
    if (f.tipo === 'ambiente' || f.documentacao || f.so_comentario) continue
    const chave = f.repositorio ?? ''
    if (!cache.has(chave)) cache.set(chave, exigenciasDoClaudeMd(lerClaudeMd(f.repositorio)))
    const exigencias = cache.get(chave)!
    if (!exigencias.length) continue
    // O que a fase toca: os arquivos citados e, para "arquivos .vue" dito em prosa, as extensões que a própria instrução menciona.
    const arquivos = [...citados(f.instrucao), ...[...f.instrucao.matchAll(/(?:^|[\s(,`])(\*?\.[a-z][\w.]{0,12})(?=[\s,.;:)`]|$)/gi)].map((m) => `x${m[1]!.replace(/^\*/, '')}`)]
    for (const e of exigenciasQueCasam(exigencias, arquivos)) {
      if (padroesCitamOComando(f.padroes, e.comando)) continue
      avisos.push(
        `fase ${numeroInicial + i}${f.nome ? ` ("${f.nome}")` : ''} toca ${e.alvos.join('/')} e o CLAUDE.md${f.repositorio ? ` de ${f.repositorio}` : ''} exige \`${e.comando}\` para isso (linha: "${e.linha.slice(0, 160)}") — inclua-o nos padroes da fase (é o que o dev roda antes de dizer pronto e o techlead cobra), e o review final o roda como verificação da casa`
      )
    }
  }
  return avisos
}

/** Grava `plano.json` a partir do `atividade.json` que `definirFases` acabou de gravar. */
export function gravarPlanoJson(
  a: Pick<Atividade, 'pasta' | 'fases' | 'escopoDeTeste'> & Partial<Pick<Atividade, 'paralelizavel'>>,
  qa: DecisaoDeQa
): Resultado<PlanoJson> {
  return escreverPlano(a.pasta, {
    fases: a.fases.map((f) => ({
      numero: f.numero,
      nome: f.nome,
      atende: f.atende ?? [],
      depende: f.depende ?? [],
      teste: f.teste,
      origem: 'plano',
      ...(f.comoProvar ? { comoProvar: f.comoProvar } : {}),
      ...(f.padroes?.length ? { padroes: f.padroes } : {})
    })),
    escopoDeTeste: a.escopoDeTeste ?? '',
    qa,
    ...(a.paralelizavel?.length ? { paralelizavel: a.paralelizavel } : {})
  })
}

/**
 * 21/11: uma fase "Podar o ARMADILHAS.md" foi recusada como "review ou conferência visual" porque a INSTRUÇÃO citava, como exemplos de itens do
 * arquivo, a conferência visual. A fase é de review pelo que FAZ: o nome diz (checado fora daqui) ou a instrução MANDA (verbo no começo da frase ou da oração: "rode…", "depois execute…", não "como rodar…") rodar a conferência / o
 * code review da casa. Citar a palavra num exemplo, ou numa fase de documentação, não é fase de review.
 */
function mandaRodarReviewOuConferenciaVisual(instrucao: string): boolean {
  return /(?:^|[.;:\n]\s*|\b(?:e|depois|então)\s+)(?:rod(?:ar|e)|execut(?:ar|e)|fa(?:zer|ça)|realiz(?:ar|e)|pe(?:dir|ça))\s+[^.\n;]{0,30}?(?:conferir:telas|code\s+review\s+da\s+casa|confer[eê]ncia\s+visual)/i.test(instrucao)
}

const VERBO_DE_ESCRITA = /\b(?:grav(?:ar|e|ando|a)|escrev(?:er|a|endo)|cri(?:ar|e|ando)|salv(?:ar|e|ando)|produz(?:ir|a)|ger(?:ar|e|ando)|export(?:ar|e)|anex(?:ar|e)|acrescent(?:ar|e))\b/gi
const PALAVRA_DE_LEITURA = /\b(?:l(?:er|eia|endo|ê)|consult(?:ar|e)|confer(?:ir|a)|abr(?:ir|a)|compar(?:ar|e)|basead[ao]s?\s+(?:em|no|na)|conforme|segundo|de\s+acordo\s+com|a\s+partir\s+d[oae])\b/i

/**
 * 21/11: o plano mandava "Grave a lista em /home/<x>/atividades/<slug>/podas/<repo>.md". O envelope só deixa o executor escrever, na pasta da
 * atividade, dentro de `provas/`; deu três recusas, duas dúvidas ao techlead e uma volta, e o `simular_guarda` passou oito vezes. Só a ESCRITA
 * conta (ler SPEC.md, PLAN.md e o caderno é livre): é escrita quando um verbo de gravar vem antes do caminho na mesma frase, sem palavra de
 * leitura no meio ("grave X conforme /…/SPEC.md" lê), ou quando há `>`/`>>`/`tee` direto no caminho. Na dúvida, não recusa: falso positivo custa
 * uma volta de plano em Opus. Reconhece o caminho absoluto, o `~/atividades/<slug>/…` e "pasta da atividade, em `<subpasta>/`".
 */
export function escritaNaPastaDaAtividadeForaDeProvas(texto: string): { citado: string; certo: string } | null {
  const eEscrita = (indice: number): boolean => {
    let antes = texto.slice(Math.max(0, indice - 120), indice)
    antes = antes.slice(Math.max(antes.lastIndexOf('\n'), antes.lastIndexOf('; '), antes.search(/\.\s+(?=[^.]*$)/)) + 1)
    if (/(?:>>?|\btee(?:\s+-a)?)\s*[`"']?$/.test(antes)) return true
    let ultimo = -1
    for (const v of antes.matchAll(VERBO_DE_ESCRITA)) ultimo = v.index! + v[0].length
    return ultimo >= 0 && !PALAVRA_DE_LEITURA.test(antes.slice(ultimo))
  }
  for (const m of texto.matchAll(/(?:\/home\/[^/\s`'"]+|~)\/atividades\/[^/\s`'"]+\/([^\s`'")]+)/g)) {
    const resto = m[1]!.replace(/[.,;:]+$/, '')
    if (resto === 'provas' || resto.startsWith('provas/')) continue
    if (!eEscrita(m.index!)) continue
    return { citado: `\`${m[0].replace(/[.,;:]+$/, '')}\``, certo: `\`<pasta da atividade>/provas/${resto.split('/').pop()}\`` }
  }
  for (const m of texto.matchAll(/pasta\s+da\s+atividade[^\n]{0,40}?\b(?:em|dentro\s+de|na\s+subpasta|sob)\s+[`"']?([\w.-]+)\//gi)) {
    if (m[1]!.toLowerCase() === 'provas' || !eEscrita(m.index!)) continue
    return { citado: `\`${m[1]}/\` da pasta da atividade`, certo: `\`<pasta da atividade>/provas/<arquivo>\`` }
  }
  return null
}

/**
 * O que o plano NÃO pode conter (docs/G29-REGRAS-PARA-FERRAMENTAS.md §3 e §5): fase de "atualizar documentação", de registrar
 * no ANDAMENTO, de relatório de review em arquivo, de "code review da casa" e de conferência visual — documentar é da Arquiteta, no
 * fechamento (`documentar`, sem fase) e o review é o final, em Opus. Devolve as recusas, uma por fase.
 */
export function problemasDoPlano(
  fases: Array<{ nome: string; instrucao?: string; documentacao?: boolean; teste?: string }>
): string[] {
  const problemas: string[] = []
  for (const [i, f] of fases.entries()) {
    const nome = f.nome
    const tudo = `${f.nome}\n${f.instrucao ?? ''}`
    const rotulo = `a fase ${i + 1} ("${nome}")`
    if (
      /\bANDAMENTO(\.md)?\b|\bsession\.md\b/.test(tudo) &&
      /\b(registr|atualiz|escrev|anot)/i.test(tudo)
    ) {
      problemas.push(
        `${rotulo} manda registrar no ANDAMENTO/session.md — diário de atividade não entra no repositório (padrao-ia: nada de diário); quem decide o que vira conhecimento é a Arquiteta no fechamento, por \`documentar\` (sem fase).`
      )
    } else if (
      /relat[oó]rio\s+de\s+review\s+(em|num|no)\s+(arquivo|repositório|repositorio)/i.test(tudo)
    ) {
      problemas.push(
        `${rotulo} pede relatório de review em arquivo do repositório — o relatório é o veredito do review final (REVIEW.md, na pasta da atividade), nunca um arquivo do repositório.`
      )
    } else if (/code\s+review\s+da\s+casa|conferir:telas/i.test(nome) || (!f.documentacao && mandaRodarReviewOuConferenciaVisual(f.instrucao ?? ''))) {
      problemas.push(
        `${rotulo} é review ou conferência visual — o review é o FINAL (revisar_mudanca, Opus) e a conferência visual (conferir:telas) só vale dentro dele; não é fase de plano.`
      )
    } else if (
      !f.documentacao &&
      /^\s*(atualizar|registrar)\s+(a\s+)?documenta[cç][aã]o\b/i.test(nome)
    ) {
      problemas.push(
        `${rotulo} é "atualizar documentação" — documentar é da arquiteta, no fechamento (\`documentar\`, sem fase — decisão 9 do G29), não fase de implementação.`
      )
    }
    const escritaFora = escritaNaPastaDaAtividadeForaDeProvas(`${f.instrucao ?? ''}\n${f.teste ?? ''}`)
    if (escritaFora)
      problemas.push(
        `${rotulo} manda gravar em ${escritaFora.citado}, na pasta da atividade fora de \`provas/\`: o envelope só deixa o executor escrever ali dentro de \`provas/\` (o resto da pasta é da plataforma). Grave em ${escritaFora.certo}.`
      )
  }
  return problemas
}

/**
 * Os caminhos absolutos fora de /home/jean que um texto de fase manda o dev usar (`--raiz=/nao/existe`, `/tmp/x`). Ficam de fora o
 * `/dev/null` e as rotas de URL (depois de `:` ou de um host). Só o que parece argumento de comando: depois de espaço, `=` ou crase.
 */
export function caminhosForaDoChao(texto: string): string[] {
  const achados = new Set<string>()
  const re = /(?:^|[\s=`'"(])(\/(?:[\w.-]+\/?)+)/g
  for (const m of texto.matchAll(re)) {
    const c = m[1]!.replace(/[.,;:)]+$/, '')
    const antes = texto.slice(Math.max(0, (m.index ?? 0) - 12), m.index ?? 0)
    if (/https?:\/\/\S*$/.test(antes)) continue
    if (/^\/home\//.test(c) || /^\/dev\/(null|stdout|stderr)$/.test(c)) continue
    // rota de API ou de tela citada no texto ("GET /cep/{cep}", "/ctrle7/6.6.0/os"): não é caminho de disco
    if (/\b(GET|POST|PUT|PATCH|DELETE|rota|URL|url)\s*$/.test(antes.trim()) || /^\/(api|ctrle7|cep|clientes|os|v1)\b/.test(c)) continue
    if (!/^\/(tmp|var|etc|opt|usr|srv|root|mnt|nao|nonexistent|inexistente)\b/.test(c)) continue
    achados.add(c)
  }
  return [...achados]
}

/**
 * 15/11 (rodada 4 da REIN, item 1): a prova de ESCRITA no legado (fase de ambiente que chama PUT/POST/PATCH do Ctrl-e no teste05) com corpo
 * parcial: o legado recusou um campo por vez (obrigatórios, depois flfj/codpais/tipocadgeral, depois indicadorie/inscest, depois nomecadgeral)
 * — 4 triagens e 4 fases (5 a 8). A prova tem de dizer de onde vem o envelope completo: a linha inteira lida antes
 * (consultar_ambiente/ler_legado, SELECT) e/ou a lista de obrigatórios do legado (ficha ou kit). A origem pode estar na própria fase ou numa anterior.
 */
const RE_ESCRITA_NO_LEGADO = /\b(?:PUT|POST|PATCH)\b[^\n]{0,120}(?:\/[a-z{]|teste05|legado|ctrl-?e)|(?:teste05|legado|ctrl-?e)[^\n]{0,120}\b(?:PUT|POST|PATCH)\b/i
const RE_ORIGEM_DO_ENVELOPE = /consultar_ambiente|ler_legado|\bSELECT\b|linha inteira|envelope|obrigat[óo]rios?|campos? obrigat/i
// 15/11 (avaliação de 14/11, 1.6): a fonte que vale é o corpo de uma chamada que JÁ funciona ou a linha lida do banco. "Obrigatórios" sozinho é
// dedução do código do legado: a R5 deduziu `nomecadgeral` e o legado pediu mais 4 campos (4 tentativas); na R4 só funcionou repetir o envelope real.
const RE_ORIGEM_FORTE_DO_ENVELOPE = /consultar_ambiente|ler_legado|\bSELECT\b|linha inteira|envelope|(?:chamada|corpo)[^\n]{0,40}(?:j[áa] )?funciona|\bApi (?:j[áa] )?(?:manda|envia)|tela atual|dedu[çc][ãa]o|deduzid/i

export function avisosDeProvaDeEscritaSemEnvelope(fases: ReadonlyArray<{ nome: string; instrucao?: string; teste?: string; tipo?: string }>, numeroInicial = 1): string[] {
  const avisos: string[] = []
  const texto = (f: { nome: string; instrucao?: string; teste?: string }): string => `${f.nome}\n${f.instrucao ?? ''}\n${f.teste ?? ''}`
  for (const [i, f] of fases.entries()) {
    if (f.tipo !== 'ambiente' || !RE_ESCRITA_NO_LEGADO.test(texto(f))) continue
    const ate = fases.slice(0, i + 1)
    if (!ate.some((x) => RE_ORIGEM_DO_ENVELOPE.test(texto(x)))) {
      avisos.push(
        `a fase ${numeroInicial + i} ("${f.nome}") prova uma ESCRITA no legado sem dizer de onde vem o envelope completo: o legado recusa um campo obrigatório por vez, e na rodada 4 da REIN um corpo parcial virou 4 triagens e 4 fases. ` +
          'O envelope parte do corpo de uma chamada que JÁ funciona hoje, mudando só o campo novo: o que a Api ou a tela atual mandam nessa rota (lido no código que chama ou numa prova anterior) e/ou a linha inteira lida por consultar_ambiente/ler_legado (SELECT). ' +
          'Lista de obrigatórios deduzida do código do legado é o último recurso, e o plano diz que é dedução.'
      )
      continue
    }
    // Só "obrigatórios" (sem chamada que funciona, linha lida nem a palavra dedução): é dedução do código disfarçada de fonte.
    if (!ate.some((x) => RE_ORIGEM_FORTE_DO_ENVELOPE.test(texto(x)))) {
      avisos.push(
        `a fase ${numeroInicial + i} ("${f.nome}") prova uma ESCRITA no legado só com a lista de obrigatórios: se ela saiu do código do legado, é dedução (na rodada 5 o plano disse só nomecadgeral e o legado pediu mais 4 campos). ` +
          'Parta do corpo de uma chamada que já funciona (o que a Api ou a tela atual mandam nessa rota) ou da linha inteira lida do banco; se a lista é dedução, diga que é.'
      )
    }
  }
  return avisos
}

/**
 * 15/11 (avaliação de 14/11, 1.6): a fase de AMBIENTE cuja instrução ou teste cita arquivo de `provas/` (corpo JSON, script de série) precisa de uma
 * fase ANTERIOR que o crie — o techlead não escreve arquivo (R4: fases 5 a 8 abertas por triagem só para um dev gravar os JSON; R5: a fase 4; a R2 trouxe
 * a fase de kit no plano e não teve triagem). Os scripts do kit que a plataforma já monta (`provas/kit-*`) não contam. AVISO, não recusa.
 */
const RE_ARQUIVO_DE_PROVA = /provas\/(?!kit-)[\w./-]+\.(?:json|php|mjs|cjs|js|sh|py|sql|txt)\b|--corpo-arquivo|corpos? (?:vão |ficam |em )?(?:em )?arquivos?\b/i

export function avisosDeKitDeProvaSemFaseDeDev(
  fases: ReadonlyArray<{ nome: string; instrucao?: string; teste?: string; tipo?: string; documentacao?: boolean }>,
  numeroInicial = 1
): string[] {
  const avisos: string[] = []
  for (const [i, f] of fases.entries()) {
    if (f.tipo !== 'ambiente' || !RE_ARQUIVO_DE_PROVA.test(`${f.instrucao ?? ''}\n${f.teste ?? ''}`)) continue
    const criador = fases.slice(0, i).some((x) => x.tipo !== 'ambiente' && !x.documentacao && /\bprovas\//i.test(`${x.nome}\n${x.instrucao ?? ''}\n${x.teste ?? ''}`))
    if (criador) continue
    avisos.push(
      `a fase ${numeroInicial + i} ("${f.nome}") usa arquivos de provas/ (corpos JSON, scripts) que nenhuma fase ANTERIOR cria: o techlead não escreve arquivo, e sem a fase o plano volta por triagem só para um dev gravá-los (R4 e R5 da REIN). ` +
        'Ponha antes dela uma fase de dev, no repositório `projeto`, que cria esses arquivos em provas/ (como a "Corpos e série da prova da porta" da R2), e faça a fase de ambiente depender dela.'
    )
  }
  return avisos
}

/** Avisos (não recusas) sobre o que o envelope vai recusar no meio da fase: `git push` e escrita na `.IA` numa fase comum. */
export function avisosDoPlano(
  fases: Array<{ nome: string; instrucao?: string; documentacao?: boolean; teste?: string; tipo?: string }>
): string[] {
  const avisos: string[] = []
  for (const [i, f] of fases.entries()) {
    const instrucao = f.instrucao ?? ''
    // 12/11 (7.7a da REIN): o teste da fase mandava rodar o script com `--raiz=/nao/existe`; o envelope do dev recusa caminho fora
    // de /home/jean, e a fase ficou incompleta em 3 tentativas. Fase de ambiente roda no servidor, não no envelope do dev.
    if (f.tipo !== 'ambiente') {
      const fora = caminhosForaDoChao(`${instrucao}\n${f.teste ?? ''}`)
      if (fora.length)
        avisos.push(
          `a fase ${i + 1} ("${f.nome}") manda o dev usar caminho fora de /home/jean (${fora.map((c) => `\`${c}\``).join(', ')}): o envelope do dev recusa, mesmo para um caminho que não existe de propósito. Use um caminho dentro do chão (ex.: /home/jean/nao-existe) ou tire o caso.`
        )
    }
    if (/\bgit\s+push\b/i.test(instrucao))
      avisos.push(
        `a fase ${i + 1} ("${f.nome}") manda \`git push\`: o envelope recusa push em fase de executor — no meio da atividade o commit e o push são do techlead (publicar_codigo, antes da fase de ambiente que busca a branch); no fim, do concluir_atividade. Rode simular_guarda antes de aprovar.`
      )
    if (
      !f.documentacao &&
      /(^|[\s`'"(])(docs\/)?\.IA\//.test(instrucao) &&
      /\b(escrev|grav|cri|atualiz|edit|registr)/i.test(instrucao)
    ) {
      avisos.push(
        `a fase ${i + 1} ("${f.nome}") manda escrever na \`.IA\` sem ser fase de documentação: o envelope recusa. Rode simular_guarda, ou tire o passo da fase.`
      )
    }
  }
  return avisos
}

/**
 * 07/11 (REIN, 6.3): o Jean respondeu uma pergunta da Arquiteta sobre a QA nesta atividade — é a saída de `decidirQa` para
 * dispensar a QA quando a SPEC tem critério de tela/API. A resposta em si está no histórico; aqui basta saber que ele foi ouvido.
 */
export function jeanFoiPerguntadoSobreAQa(respondidas: ReadonlyArray<{ resumo: string; resposta: string }> | undefined): boolean {
  return (respondidas ?? []).some((p) => /\bQA\b|prova (?:na|em) tela|sem prova/i.test(p.resumo) && !!p.resposta?.trim())
}
