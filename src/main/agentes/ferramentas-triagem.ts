/**
 * G.29 (docs/PLANO-G29.md §3 e §4.2) — `responder_triagem` e os ARQUIVOS DO PLANO que a Arquiteta escreve: `spec.json`
 * (quando o Jean aprova a SPEC) e `plano.json` (quando ela define ou acrescenta fases), mais as conferências de plano que
 * as descrições das ferramentas prometem (`problemasDoPlano`) e o cálculo de "a QA existe nesta atividade?" (`decidirQa`).
 *
 * Por que o plano junto da triagem: é a mesma Arquiteta, e `responder_triagem` com decisão "fase" É um `acrescentar_fase`
 * (origem triagem) que também grava `plano.json` — duas ferramentas, um caminho só para acrescentar, sem copiar a regra.
 */
import { z } from 'zod'
import type { Atividade } from '../atividades'
import {
  acrescentarFaseNoPlano,
  acrescentarPendencias,
  completarProvaPor,
  escreverPlano,
  escreverSpec,
  lerPendencias,
  lerPlano,
  marcarDestinoDoAchado,
  NIVEIS_DE_ACHADO,
  responderTriagem as gravarRespostaDaTriagem,
  triagemAberta,
  type PlanoJson,
  type Resultado,
  type SpecJson
} from './estado'
import { TETOS_DOS_AGENTES } from './descricoes'
import { recusaDeFasesSoDeDocumentacao } from './documentacao'
import { problemaDosPadroes, type ContextoDeAgentes, type Resposta } from './ferramentas-techlead'
import { hostsDeProvaDoProjeto } from './ferramentas-qa'

const recusa = (texto: string): Resposta => ({ ok: false, texto })
const sucesso = (texto: string): Resposta => ({ ok: true, texto })

/** Os tetos de uma fase acrescentada — os mesmos de `acrescentar_fase` (G.25 §12 item 3): motivo 300, instrução 800, teste 300. */
export const TETO_INSTRUCAO = 800
export const TETO_TESTE = 300
export const TETO_MOTIVO = 300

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
  padroes: z
    .array(z.string())
    .optional()
    .describe(
      `G.29 melhorias por agente, bloco 1 — as convenções do projeto que a fase segue, cada uma com a fonte ("CLAUDE.md: todo comando novo entra na linha de uso", "como bin/tarefa.js faz com o comando prazo: caso de CLI em testar.mjs"), até ${TETOS_DOS_AGENTES.padroesPorFase} itens de ${TETOS_DOS_AGENTES.padrao} caracteres; ou ["nenhum: <porquê>"]. Obrigatório em fase de código quando o repositório tem CLAUDE.md ou .IA com conteúdo: é o que o dev lê e o techlead cobra.`
    )
})

export const ESQUEMA_RESPONDER_TRIAGEM = {
  decisao: z
    .enum(['fase', 'pendencia', 'jean'])
    .describe(
      'fase (correção no escopo, agora) | pendencia (fica para o fechamento) | jean (muda escopo ou risco de produção: só depois de perguntar_ao_jean nesta perna).'
    ),
  fases: z
    .array(FASE_DA_TRIAGEM)
    .optional()
    .describe(
      'Com decisao "fase": as fases a acrescentar (origem triagem), na ordem em que o techlead as roda.'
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
      'Com decisao "pendencia": o que fica para o fechamento. Sem atividade nova ainda — o fechamento decide o que vira atividade (registrar_pendencias).'
    ),
  texto: z
    .string()
    .describe(
      `A decisão em palavras e o porquê (até ${TETOS_DOS_AGENTES.textoDaTriagem} caracteres): é o que o techlead lê no lugar do seu raciocínio. Com decisao "jean", a resposta dele entra aqui.`
    )
}

type FaseDaTriagem = z.infer<typeof FASE_DA_TRIAGEM>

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
  a: Pick<Atividade, 'pasta' | 'fases'>,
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
  return avisos.length ? `(plano.json: ${avisos.join('; ')})` : ''
}

export type DependenciasDaTriagem = {
  /** `perguntar_ao_jean` respondeu DEPOIS deste instante (ISO)? É a memória do servidor desta sessão. */
  perguntouDepoisDe: (iso: string) => boolean
}

export function responderTriagem(
  ctx: ContextoDeAgentes,
  args: {
    decisao: 'fase' | 'pendencia' | 'jean'
    fases?: FaseDaTriagem[]
    pendencias?: Array<{
      titulo: string
      motivo: string
      achados?: string[]
      nivel: (typeof NIVEIS_DE_ACHADO)[number]
    }>
    texto: string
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

  if (args.decisao === 'jean') {
    if (!deps.perguntouDepoisDe(t.em)) {
      return recusa(
        `decisao "jean" só vale depois de perguntar_ao_jean NESTA perna, depois que a triagem ${t.id} foi aberta (${t.em}) — a resposta dele é o que vai em "texto". Faça UMA perguntar_ao_jean (uma decisão, com opções e recomendação) e chame responder_triagem de novo. ` +
          'Se a correção cabe no escopo da SPEC, a saída é "fase"; se pode esperar, "pendencia".'
      )
    }
  } else if (args.decisao === 'fase') {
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
    // Decisão 9 do Jean (G29): documentação não é fase. A triagem decide "fase" para correção de CÓDIGO; o documento que faltou vai para
    // `pendencia` (o fechamento o escreve com `documentar`). Atividade de tipo `documentacao` (cujo objetivo É a doc) segue como sempre.
    if (a.tipo !== 'documentacao' && ctx.arquivosCitados) {
      const soDoc = recusaDeFasesSoDeDocumentacao(fases, ctx.arquivosCitados)
      if (soDoc) return recusa(`fase recusada, nada foi acrescentado (a triagem ${t.id} continua aberta):\n${soDoc}\n\nO documento que faltou fica como pendência (decisao "pendencia"): o fechamento o escreve com documentar.`)
    }
    const antes = new Set(a.fases.map((f) => f.numero))
    const r = ctx.atividades.acrescentarFases(
      fases.map((f) => ({
        nome: f.nome,
        instrucao: f.instrucao,
        teste: f.teste,
        depende: f.depende ?? [],
        atende: f.atende,
        origem: 'triagem' as const,
        ...(f.comoProvar ? { comoProvar: f.comoProvar } : {}),
        ...(f.padroes ? { padroes: f.padroes } : {}),
        ...(f.repositorio ? { repositorio: f.repositorio } : {})
      })),
      motivo
    )
    // Recusa do serviço (inclusive o checkpoint de replanejamento: nada foi acrescentado): a triagem continua aberta.
    if (!r.ok)
      return recusa(
        `${r.mensagem}\n\nA triagem ${t.id} continua aberta: resolva isto (se for o checkpoint, é a pergunta ao Jean que a mensagem pede) e chame responder_triagem de novo.`
      )
    const depois = ctx.atividades.obterAtiva()
    numeros = (depois?.fases ?? []).filter((f) => !antes.has(f.numero)).map((f) => f.numero)
    if (depois) avisoDoPlano = acrescentarAoPlanoJson(depois, numeros)
  } else {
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

  const gravada = gravarRespostaDaTriagem(a.pasta, {
    decisao: args.decisao,
    ...(numeros.length ? { fases: numeros } : {}),
    ...(idsDePendencias.length ? { pendencias: idsDePendencias } : {}),
    texto: args.texto
  })
  if (!gravada.ok) return recusa(gravada.erro)

  // Destino dos achados que a triagem citou (e dos que as pendências citam): é o que tira a fila do "sem destino".
  const marcados: string[] = []
  const marcar = (id: string, destino: string): void => {
    const m = marcarDestinoDoAchado(a.pasta, id, destino)
    if (m.ok) marcados.push(`${id}→${destino}`)
  }
  if (args.decisao === 'fase') for (const id of t.achados) marcar(id, `fase:${numeros[0]}`)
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
    `Triagem ${t.id} respondida (${args.decisao})${numeros.length ? `: fase(s) ${numeros.join(', ')} acrescentada(s) ao plano, origem triagem` : ''}${idsDePendencias.length ? `: pendência(s) ${idsDePendencias.join(', ')} em pendencias.json` : ''}.` +
      `${marcados.length ? ` Destino dos achados: ${marcados.join(', ')}.` : ''}${avisoDoPlano ? ` ${avisoDoPlano}` : ''}\n\nA bola voltou ao techlead (resume com a decisão em triagem.json): encerre o seu trabalho nesta sessão.`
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
    tema: decisao.slice(0, 80),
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
  contrato?: { muda: boolean; oQue?: string } | null
  criteriosProva?: Array<{ id: string; provaPor: string }>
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
          ...(d.contrato?.oQue ? { oQue: d.contrato.oQue } : {})
        },
        decidiSozinha: d.decisoes.map(decisaoEstruturada),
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
  pedido?: { exigida: boolean; motivo?: string }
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

/** Grava `plano.json` a partir do `atividade.json` que `definirFases` acabou de gravar. */
export function gravarPlanoJson(
  a: Pick<Atividade, 'pasta' | 'fases' | 'escopoDeTeste'>,
  qa: { exigida: boolean; motivo?: string }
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
    qa
  })
}

/**
 * O que o plano NÃO pode conter (docs/G29-REGRAS-PARA-FERRAMENTAS.md §3 e §5): fase de "atualizar documentação", de registrar
 * no ANDAMENTO, de relatório de review em arquivo, de "code review da casa" e de conferência visual — documentar é da Arquiteta, no
 * fechamento (`documentar`, sem fase) e o review é o final, em Opus. Devolve as recusas, uma por fase.
 */
export function problemasDoPlano(
  fases: Array<{ nome: string; instrucao?: string; documentacao?: boolean }>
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
    } else if (/code\s+review\s+da\s+casa|conferir:telas/i.test(tudo)) {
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
  }
  return problemas
}

/** Avisos (não recusas) sobre o que o envelope vai recusar no meio da fase: `git push` e escrita na `.IA` numa fase comum. */
export function avisosDoPlano(
  fases: Array<{ nome: string; instrucao?: string; documentacao?: boolean }>
): string[] {
  const avisos: string[] = []
  for (const [i, f] of fases.entries()) {
    const instrucao = f.instrucao ?? ''
    if (/\bgit\s+push\b/i.test(instrucao))
      avisos.push(
        `a fase ${i + 1} ("${f.nome}") manda \`git push\`: o envelope recusa push em fase de executor — a publicação é da Arquiteta (concluir_atividade). Rode simular_guarda antes de aprovar.`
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
