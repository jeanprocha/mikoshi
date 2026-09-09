/**
 * Preço por modelo, e a estimativa ao vivo do custo de um turno (docs/G8.8 —
 * item 9 do contrato da arquiteta manda vigiar o custo e PARAR em US$ 5).
 *
 * POR QUE ESTE ARQUIVO EXISTE. O custo REAL de um turno só existe no fim
 * dele: `total_cost_usd`, no `result` do SDK — é o que `ponte-arquiteta.mjs`
 * grava em `turno-fim`. Mas `estado_da_atividade`, a ferramenta que a
 * arquiteta lê a CADA turno para saber "quanto já gastei", roda DENTRO do
 * turno — antes desse número existir. Até esta etapa, `custoTotalUsd` só
 * somava o custo das sessões-filhas (`executar_fase`/`executar_fases`); o
 * custo da CONDUÇÃO — o turno da própria arquiteta, em Opus, lendo evidência
 * e julgando — não entrava em lugar nenhum que ela pudesse ler.
 *
 * Medido numa atividade real concluída em 2026-09-08: as filhas custaram
 * US$ 31,70 e a condução custou US$ 16,88 — a arquiteta reportou "US$ 31,70"
 * quando o gasto real foi US$ 48,58. A regra "pare em US$ 5" estava olhando
 * ~2/3 do dinheiro.
 *
 * A SAÍDA é estimar. `usage` chega em CADA mensagem `assistant` do turno —
 * `ponte-arquiteta.mjs` acumula os tokens e usa `estimarCustoUsd` daqui para
 * dar à arquiteta um número vivo, atualizado a cada chamada de ferramenta.
 * Não é o número exato (cache, desconto por lote e o preço real do dia podem
 * divergir da tabela abaixo) — é uma ESTIMATIVA, e dizemos isso a ela no
 * texto. Mas uma estimativa aproximada bate de longe a alternativa medida
 * acima: ficar cega para 1/3 do gasto até o turno acabar, que é exatamente o
 * defeito que esta tabela existe para consertar.
 *
 * Os dois números coexistem de propósito (ver `ponte-arquiteta.mjs`): esta
 * estimativa é o que a arquiteta lê DURANTE o turno; `total_cost_usd` do
 * `result` é o real, gravado no fim. Divergência entre os dois é informação
 * — não indício de bug nesta tabela.
 */

/** Preço por milhão de tokens, em dólares — tabela vigente em 2026-09. */
export type PrecoModelo = {
  /** US$ por milhão de tokens de ENTRADA (sem cache). */
  entrada: number
  /** US$ por milhão de tokens de SAÍDA. */
  saida: number
}

/**
 * Modelo desconhecido cai aqui, e de propósito: a arquiteta roda em Opus na
 * condução (ver o cabeçalho), então um modelo que a tabela ainda não conhece
 * tem mais chance de ser um Opus novo do que um Haiku novo. Não é o preço
 * mais alto da tabela — o Fable custa o dobro —, é o mais PROVÁVEL para o
 * turno que esta estimativa mede. Errar para cima é o erro mais seguro dos
 * dois: falso positivo custa uma pergunta a mais ao Jean; falso negativo é o
 * defeito original.
 */
const PADRAO = 'claude-opus-5'

export const PRECOS_USD_POR_MILHAO: Record<string, PrecoModelo> = {
  'claude-opus-5': { entrada: 5, saida: 25 },
  'claude-sonnet-5': { entrada: 2, saida: 10 },
  'claude-haiku-4-5': { entrada: 1, saida: 5 },
  'claude-fable-5': { entrada: 10, saida: 50 },
  'claude-fable-5-1': { entrada: 10, saida: 50 }
}

/** Razões padrão da API para tokens de cache — sobre o preço de ENTRADA do modelo. */
const RAZAO_ESCRITA_CACHE = 1.25
const RAZAO_LEITURA_CACHE = 0.1

export type UsoTokens = {
  input_tokens?: number
  output_tokens?: number
  cache_creation_input_tokens?: number
  cache_read_input_tokens?: number
}

/**
 * Estima o custo em USD de um bloco de uso — soma das quatro parcelas
 * (entrada crua, saída, escrita de cache, leitura de cache).
 *
 * Nunca lança: modelo desconhecido cai no preço de `claude-opus-5` (ver
 * `PADRAO` acima) em vez de interromper a leitura do custo — ficar sem
 * número nenhum é o defeito que esta função existe para consertar, e uma
 * estimativa aproximada vale mais que uma exceção no meio do turno.
 */
export function estimarCustoUsd(modelo: string, uso: UsoTokens): number {
  const preco = PRECOS_USD_POR_MILHAO[modelo] ?? PRECOS_USD_POR_MILHAO[PADRAO]
  const porMilhao = (tokens: number | undefined, precoPorMilhao: number): number =>
    ((tokens ?? 0) / 1_000_000) * precoPorMilhao

  const entrada = porMilhao(uso.input_tokens, preco.entrada)
  const saida = porMilhao(uso.output_tokens, preco.saida)
  const escritaCache = porMilhao(uso.cache_creation_input_tokens, preco.entrada * RAZAO_ESCRITA_CACHE)
  const leituraCache = porMilhao(uso.cache_read_input_tokens, preco.entrada * RAZAO_LEITURA_CACHE)

  return entrada + saida + escritaCache + leituraCache
}
