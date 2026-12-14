// A pergunta do Jean que segue a recomendação depois do prazo (decisão do Jean, 14/12).
//
// Sete cartões somaram 35 das 60 horas de espera da semana de 07 a 13/12 na Reforma Tributária, e um deles (a task 22619) ficou 357 min
// aberto de madrugada com a recomendação já escrita. Agora `perguntar_ao_jean` com `recomendacao` espera `PRAZO_PADRAO_MIN` minutos; sem
// resposta, a chamada volta à Arquiteta dizendo para SEGUIR a recomendação, deixando claro que isso NÃO é resposta do Jean.
//
// Tudo aqui é puro (sem disco nem relógio escondido): a ponte só liga o temporizador, a ferramenta decide se a pergunta ganha prazo e
// grava a decisão em `decisoesPorPrazo`, que NÃO é `perguntasRespondidas`. Esta separação é o que protege as guardas que exigem as palavras
// do Jean (triagem, concluir sem merge, evidência de fase de ambiente, comentário sem destino): elas leem `perguntasRespondidas`,
// `comentariosDoJean` e `ultimaRespostaDoJeanEm`, e o prazo nunca escreve em nenhum dos três. Só duas guardas leem as duas listas, por
// decisão do Jean: `suite_vermelha_aceita` e a dispensa da QA (`respostasParaAsGuardas`).

import { horaLocal } from '../publicacaoNoAr'

/** Quanto o cartão espera antes de a recomendação ser seguida. */
export const PRAZO_PADRAO_MIN = 15
/** A variável de ambiente que muda o prazo (em minutos, `0` desliga), lida a CADA pergunta: dá para mudar sem reiniciar a ponte. */
export const VARIAVEL_DO_PRAZO = 'MIKOSHI_PRAZO_DA_PERGUNTA_MIN'
/** Quantas decisões por prazo uma atividade aceita. Passou disto, a pergunta espera o Jean como sempre. */
export const TETO_DE_DECISOES_POR_PRAZO = 3

/** Uma decisão tomada porque o prazo venceu. `resumo` é o mesmo de `perguntasRespondidas` (`normalizar(pergunta).slice(0, 120)`). */
export type DecisaoPorPrazo = {
  /** A hora (ISO) em que o prazo venceu e a recomendação foi seguida. */
  em: string
  prazoMin: number
  resumo: string
  /** A pergunta como a Arquiteta a escreveu, para o cartão do merge (cortada). */
  pergunta: string
  /** O rótulo da opção recomendada, que é a que a Arquiteta seguiu. */
  opcao: string
  porque?: string
}

/** O prazo em milissegundos, ou `null` (desligado). Valor ausente, vazio ou inválido volta ao padrão; `0` desliga. Pura. */
export function prazoDaPerguntaMs(env: Record<string, string | undefined> = process.env): number | null {
  const bruto = (env[VARIAVEL_DO_PRAZO] ?? '').trim()
  let min = PRAZO_PADRAO_MIN
  if (bruto) {
    const n = Number(bruto.replace(',', '.'))
    if (Number.isFinite(n) && n >= 0) min = n
  }
  return min > 0 ? Math.round(min * 60_000) : null
}

export type MotivoSemPrazo = 'sem-recomendacao' | 'checkpoint' | 'triagem' | 'ambiente' | 'sem-merge' | 'teto' | 'teste' | 'desligado'

/**
 * A pergunta ganha prazo? `null` = sim. O motivo é o primeiro que vale. Em todos os casos o cartão espera o Jean como sempre.
 * `teto` é o único que o texto devolvido depois explica (`notaDoTeto`): nos outros a Arquiteta nem esperava o prazo.
 */
export function motivoDeNaoTerPrazo(c: {
  prazoMs: number | null
  recomendacao: string | undefined
  checkpoint: boolean
  triagemAberta: boolean
  faseDeAmbienteEmCurso: boolean
  pedeConcluirSemMerge: boolean
  decisoesPorPrazo: number
  rodadaDeTeste: boolean
}): MotivoSemPrazo | null {
  if (c.prazoMs === null) return 'desligado'
  if (c.rodadaDeTeste) return 'teste'
  if (!c.recomendacao) return 'sem-recomendacao'
  if (c.checkpoint) return 'checkpoint'
  if (c.triagemAberta) return 'triagem'
  if (c.faseDeAmbienteEmCurso) return 'ambiente'
  if (c.pedeConcluirSemMerge) return 'sem-merge'
  if (c.decisoesPorPrazo >= TETO_DE_DECISOES_POR_PRAZO) return 'teto'
  return null
}

/** O que a Arquiteta lê quando o prazo vence. Diz o que NÃO é, o que seguir, onde o Jean vê e o que ela nunca escreve por causa disto. Pura. */
export function textoDoPrazoVencido(d: { prazoMin: number; opcao: string; porque?: string; restantes: number }): string {
  const min = Number.isInteger(d.prazoMin) ? String(d.prazoMin) : d.prazoMin.toFixed(1).replace('.', ',')
  return (
    `O prazo de ${min} min venceu e o Jean NÃO respondeu: isto NÃO é resposta dele, é só a regra do prazo. ` +
    `Siga a sua recomendação, "${d.opcao}"${d.porque ? ` (${d.porque.replace(/[.!?…]+$/, '')})` : ''}, como decisão provisória: ela vai em destaque no cartão do merge (e no da conclusão), onde ele tem a palavra final, e ele foi avisado agora. ` +
    'Nunca escreva "o Jean decidiu", "o Jean descartou" ou "o Jean aceitou" por causa de um prazo, em nenhum texto nem campo (achados_descartados, motivos, relatos): diga "decidi pela recomendação, por prazo". ' +
    `Esta atividade ainda aceita ${d.restantes} decisão(ões) assim; depois disso a pergunta espera por ele.`
  )
}

/** Quando a recomendação não ganhou prazo por causa do teto, o texto devolvido depois da resposta do Jean diz por quê. Pura. */
export function notaDoTeto(): string {
  return `\n\n(Esta pergunta esperou por ele, mesmo com recomendação: a atividade já tem ${TETO_DE_DECISOES_POR_PRAZO} decisões tomadas por prazo, que é o teto.)`
}

/** A pergunta de uma linha, para a lista do cartão. */
const umaLinha = (t: string, n: number): string => {
  const s = t.replace(/\s+/g, ' ').trim()
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}

/** O bloco do cartão do merge e do de conclusão sem merge. `''` sem decisão por prazo. Pura. */
export function blocoDasDecisoesPorPrazo(lista: readonly DecisaoPorPrazo[] | undefined): string {
  const todas = lista ?? []
  if (!todas.length) return ''
  const prazos = [...new Set(todas.map((d) => d.prazoMin))].map((m) => (Number.isInteger(m) ? String(m) : m.toFixed(1).replace('.', ',')))
  return (
    `\n\n**Decidi sem a sua resposta (prazo de ${prazos.join(' e ')} min):** ${todas.length === 1 ? 'uma pergunta' : `${todas.length} perguntas`} ficou sem resposta e segui a recomendação. ` +
    'Aqui você tem a palavra final: se discorda de alguma, devolva este cartão dizendo qual.\n' +
    todas.map((d) => `- ${horaLocal(d.em)} — "${umaLinha(d.pergunta, 200)}" → ${umaLinha(d.opcao, 120)}`).join('\n')
  )
}

/**
 * Para as DUAS guardas que aceitam o prazo como autorização (`suite_vermelha_aceita` e a dispensa da QA): as respostas do Jean mais as
 * decisões por prazo, no formato das primeiras. As outras guardas continuam lendo só `perguntasRespondidas`.
 */
export function respostasParaAsGuardas(a: {
  perguntasRespondidas?: ReadonlyArray<{ resumo: string; resposta: string; em?: string }>
  decisoesPorPrazo?: ReadonlyArray<DecisaoPorPrazo>
} | null | undefined): { resumo: string; resposta: string; em?: string }[] {
  return [
    ...(a?.perguntasRespondidas ?? []),
    ...(a?.decisoesPorPrazo ?? []).map((d) => ({ resumo: d.resumo, resposta: d.porque ? `${d.opcao} — ${d.porque}` : d.opcao, em: d.em }))
  ]
}
