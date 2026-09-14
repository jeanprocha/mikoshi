import type { GateDoPlano, PerguntaAberta, ResumoAtividade } from '../../../shared/types'

/**
 * G.20 §1 (docs/G20-AJUSTES-DE-INTERFACE.md §1): os dois rótulos-padrão de
 * `useStatusLinha` — o resto (`falando`, `ouvindo você`, `fazendo algo`,
 * `trabalhando`, `finalizou`, `esperando você`, `algo deu errado`) É
 * novidade e nunca cai em "sem novidades", mesmo sem ferramenta/pendência/
 * atividade/cabine (ex.: "finalizou" sozinho ainda é algo que aconteceu).
 */
const ROTULOS_PADRAO = new Set(['ouvindo', 'ociosa'])

export type ParametrosSemNovidades = {
  /** O mesmo rótulo de `useStatusLinha` (o `title` do fio). */
  rotulo: string
  /** `vitrine.ferramenta` — uma ferramenta em uso agora. */
  ferramenta: string | null
  /** `vitrine.pendencias.length > 0 || vitrine.lembrete != null`, já calculado por quem chama. */
  temPendencia: boolean
  /** `vitrine.atividade` — null quando não há atividade viva selecionada. */
  atividade: ResumoAtividade
  /** O quadro da cabine (`useCabineMiniatura`) — null quando não há quadro. */
  cabine: unknown
  /**
   * G.24 §3.B item 2 (docs/G24-ANALISE-DE-USO-E-UX.md): uma pergunta aberta
   * ou um gate do plano esperando o Jean — `decisaoPendente(...).atual != null`,
   * já calculado por quem chama. Opcional (default `false`) para não quebrar
   * quem ainda monta `ParametrosSemNovidades` sem este campo.
   */
  temDecisao?: boolean
}

/**
 * "Sem novidades" (docs/G20-AJUSTES-DE-INTERFACE.md §1, pedido do Jean:
 * "dá para reduzir em uma linha 'sem novidades' e o botão"): função pura,
 * pequena, testável sem montar a vitrine inteira — puro `boolean` a partir
 * dos mesmos campos que `Vitrine.tsx` já lê de `useVitrine`/`useStatusLinha`/
 * `useCabineMiniatura`, nenhum estado próprio.
 *
 * G.24 §3.B item 2: uma decisão pendente (pergunta ou gate do plano) força
 * novidade do mesmo jeito que uma pendência de ferramenta — sem isto, uma
 * pergunta da Arquiteta esperando o Jean podia nascer com o rótulo ainda em
 * `ouvindo`/`ociosa` e a vitrine colapsava para "sem novidades" escondendo a
 * própria decisão que o modo relance existe para mostrar.
 */
export function semNovidades(p: ParametrosSemNovidades): boolean {
  return (
    ROTULOS_PADRAO.has(p.rotulo) &&
    !p.ferramenta &&
    !p.temPendencia &&
    !(p.temDecisao ?? false) &&
    p.atividade == null &&
    p.cabine == null
  )
}

/**
 * G.24 §3.B item 2 — o cartão de decisão que a vitrine mostra: pergunta e
 * gate do plano são a MESMA fila de urgência (a mais antiga primeiro), nunca
 * duas filas separadas — só uma decisão de cada vez cabe no relance de 30s.
 * Devolve `dados`/`tipo`/`apelido` crus (não o `ItemDecisao` de
 * `components/CartaoDecisao.tsx`, que é do R2b): `Vitrine.tsx` monta o
 * `ItemDecisao` na borda, na hora de renderizar — este módulo fica livre
 * para ser testado sem puxar aquele componente (e o JSX/Electron que ele
 * arrasta) para dentro do bundle do teste seco.
 */
export type DecisaoPendenteVitrine =
  | { tipo: 'pergunta'; apelido: string; pergunta: PerguntaAberta }
  | { tipo: 'gate-plano'; apelido: string; gate: GateDoPlano }

export type DecisaoPendente = {
  /** A mais antiga das decisões abertas agora, ou `null` sem nenhuma. */
  atual: DecisaoPendenteVitrine | null
  /** Quantas outras ficaram de fora — o "+N esperando" ao lado do cartão. */
  restantes: number
}

/** `PerguntaAberta.em`/`GateDoPlano.em` (ISO, opcional) → epoch ms, para ordenar — sem data, mais antiga possível (nunca inventa "agora"). */
function emNumerico(em?: string): number {
  if (!em) return 0
  const t = Date.parse(em)
  return Number.isNaN(t) ? 0 : t
}

export function decisaoPendente(
  perguntas: PerguntaAberta[],
  gates: GateDoPlano[]
): DecisaoPendente {
  const itens: DecisaoPendenteVitrine[] = [
    ...perguntas.map((p): DecisaoPendenteVitrine => ({ tipo: 'pergunta', apelido: p.apelido, pergunta: p })),
    ...gates.map((g): DecisaoPendenteVitrine => ({ tipo: 'gate-plano', apelido: g.apelido, gate: g }))
  ]
  if (itens.length === 0) return { atual: null, restantes: 0 }
  const em = (item: DecisaoPendenteVitrine): number =>
    emNumerico(item.tipo === 'pergunta' ? item.pergunta.em : item.gate.em)
  const ordenados = [...itens].sort((a, b) => em(a) - em(b))
  return { atual: ordenados[0], restantes: ordenados.length - 1 }
}

/**
 * G.24 §3.B (docs/G24-ANALISE-DE-USO-E-UX.md) — a ordem-presença das seções
 * do modo relance: urgência primeiro, a mesma régua que a vitrine já seguia
 * (pendências → o agora → cabine → atividade), com decisão e última fala
 * encaixadas na ordem que o Jean pediu: pendências → decisão → o agora →
 * última fala → atividade → cabine → botão (o botão nunca entra aqui — não
 * é uma seção que aparece/some, é sempre o último elemento da vitrine).
 * Função pura: presença de cada seção, na ordem fixa — `Vitrine.tsx` usa
 * isto para decidir O QUE renderizar, não só para documentar a ordem.
 */
export type SecaoVitrine = 'pendencias' | 'decisao' | 'agora' | 'ultima-fala' | 'atividade' | 'cabine'

export type ParametrosSecoes = {
  /** `vitrine.pendencias.length > 0 || vitrine.lembrete != null`. */
  temPendencia: boolean
  /** `decisaoPendente(...).atual != null`. */
  temDecisao: boolean
  /** `vitrine.ultimaFala != null`. */
  temUltimaFala: boolean
  /** `vitrine.atividade != null`. */
  temAtividade: boolean
  /** O quadro da cabine (`useCabineMiniatura`) != null. */
  temCabine: boolean
}

const ORDEM_DAS_SECOES: SecaoVitrine[] = [
  'pendencias',
  'decisao',
  'agora',
  'ultima-fala',
  'atividade',
  'cabine'
]

export function secoesVisiveis(p: ParametrosSecoes): SecaoVitrine[] {
  const presente: Record<SecaoVitrine, boolean> = {
    pendencias: p.temPendencia,
    decisao: p.temDecisao,
    // "o agora" (LED + rótulo) é a única seção que nunca some no modo
    // aberto — quando não há mais nada de novo, a vitrine inteira colapsa
    // para "sem novidades" (ver `semNovidades`, acima) em vez de mostrar só
    // esta seção sozinha.
    agora: true,
    'ultima-fala': p.temUltimaFala,
    atividade: p.temAtividade,
    cabine: p.temCabine
  }
  return ORDEM_DAS_SECOES.filter((secao) => presente[secao])
}
