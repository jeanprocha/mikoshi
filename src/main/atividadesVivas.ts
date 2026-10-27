/**
 * Atividades vivas, UMA por projeto (G.13, docs/G13-PALCO-NO-USO-REAL.md §6):
 * o `TrabalhoService` guardava só o ÚLTIMO resumo anunciado por QUALQUER
 * projeto (`atividadeAtiva`) — com dois projetos em andamento ao mesmo tempo,
 * o segundo apagava o primeiro na tela, mesmo que os dois seguissem vivos na
 * VPS. Aqui mora só a REGRA de quem entra e quem sai do mapa; sem import de
 * Electron, de propósito, para dar para testar sem subir o app inteiro
 * (`npm run test:atividades-vivas`) — mesmo padrão de `costura.ts`.
 *
 * PURA: recebe o mapa de antes e devolve um mapa novo, nunca muta o que
 * chegou. Quem chama (`trabalho.ts`) é quem decide o que fazer com o
 * resultado — guardar como o próximo estado e emitir.
 */
import { apelidoValido } from './historicoProjeto'
import type { ResumoAtividade } from '../shared/types'

/** O `ResumoAtividade` sem o `| null` — o que de fato mora no mapa e na lista. */
type Resumo = NonNullable<ResumoAtividade>

/** Apelido do projeto → o resumo vivo dele. */
export type MapaAtividadesVivas = ReadonlyMap<string, Resumo>

/** O mapa vazio — ponto de partida de `TrabalhoService` e dos testes. */
export const MAPA_VAZIO: MapaAtividadesVivas = new Map()

/**
 * "Em andamento" pela mesma régua do §6: a atividade está escrevendo a SPEC,
 * esperando o ok do plano, ou rodando fases. `registrada` (achado esperando a
 * vez, ninguém trabalhando nela ainda), `concluida` e `cancelada` não entram
 * — e são justamente os três estados que, junto com `resumo === null`, tiram
 * o projeto do mapa (ver `aplicarResumoAtividade` abaixo).
 *
 * G.29 (PLANO-G29 §2): os quatro estados novos também são trabalho vivo — `plano` (a Arquiteta escreve o plano depois do ok da
 * SPEC), `qa` (a QA prova pela interface), `revisao` (o fechamento: review final, consolidação, conclusão) e
 * `aguardando-merge` (o gate do merge, a vez é do Jean). Sem eles a atividade sumia da vitrine a cada passagem de bola.
 */
const ESTADOS_VIVOS = new Set(['spec', 'plano', 'aguardando-ok', 'executando', 'qa', 'revisao', 'aguardando-merge'])

/**
 * Aplica o resumo que acabou de chegar de UM projeto ao mapa de antes.
 *
 * `apelido` é a CHAVE, não `resumo?.projeto` — o chamador já sabe de qual
 * projeto é esta linha do JSONL (é o `projeto.apelido` do `tratarLinha` que
 * está lendo aquele arquivo específico), e um resumo `null` não carrega
 * projeto nenhum para descobrir sozinho. Ver o comentário de `case
 * 'atividade'` em `trabalho.ts`.
 *
 * Guarda quando o estado é um dos três vivos; remove nos outros quatro casos
 * (`null`, `registrada`, `concluida`, `cancelada`) — atualizar o mesmo
 * projeto duas vezes só substitui a entrada dele, nunca acumula.
 */
export function aplicarResumoAtividade(
  mapa: MapaAtividadesVivas,
  apelido: string,
  resumo: ResumoAtividade
): MapaAtividadesVivas {
  const proximo = new Map(mapa)
  if (resumo && ESTADOS_VIVOS.has(resumo.estado)) {
    proximo.set(apelido, resumo)
  } else {
    proximo.delete(apelido)
  }
  return proximo
}

/** A lista do mapa, ordenada por projeto — a forma que atravessa o evento `atividades`. */
export function listaDeAtividadesVivas(mapa: MapaAtividadesVivas): Resumo[] {
  return [...mapa.values()].sort((a, b) => a.projeto.localeCompare(b.projeto))
}

// --- O bug do card sumido no gate do plano (2026-09-11) ---
//
// O mapa acima só é ALIMENTADO por `case 'atividade'` em trabalho.ts, quando
// uma linha `atividade` do JSONL da sessão EXECUTORA é lida pelo `tail`. No
// gate do plano ("aguardando o ok") a sessão executora não está rodando —
// só a arquiteta, esperando o Jean — então reabrir o app depois disso não
// traz linha `atividade` nenhuma, o mapa fica vazio, e o card FASES some
// mesmo com a nota "a arquiteta está esperando seu ok" no chat (a pergunta
// chega por outro caminho, `aoPerguntar`, que não passa por aqui).
//
// A correção é ir buscar o estado real na VPS em vez de esperar o JSONL
// contar: as três peças abaixo (script + interpretação + escolha) são o
// espelho, em leitura direta de `atividade.json`, do que `case 'atividade'`
// faria se a linha tivesse chegado. Puras como o resto do arquivo — quem
// faz a ida por SSH e decide quando chamar é `TrabalhoService.
// sincronizarAtividadesVivas` (trabalho.ts).

const MARCA_PASTA_VIVA = '#--MIKOSHI-VIVA-PASTA--#'
const MARCA_JSON_VIVA = '#--MIKOSHI-VIVA-JSON--#'
const MARCA_FIM_VIVA = '#--MIKOSHI-VIVA-FIM--#'

/**
 * O script de UMA ida SSH: lê o `atividade.json` de TODA pasta
 * `~/atividades/<apelido>-*` — pode haver mais de uma (sub-atividades
 * "registrada" convivendo com a viva de verdade, o mesmo achado de
 * `construirScriptHistorico` em historicoProjeto.ts, cujo molde este segue).
 *
 * Só `~/atividades`, nunca `~/backlog`: uma atividade viva, por definição,
 * ainda não fechou — `historicoProjeto.ts` é quem cuida do que já fechou.
 *
 * `apelido` entra cru no shell remoto — `apelidoValido` é a defesa em
 * profundidade de sempre (boot e avisos da arquiteta chegam aqui com o
 * apelido do registro, não digitado por ninguém, mas o montador não confia
 * em quem chama mesmo assim).
 */
export function construirScriptAtividadesVivas(apelido: string): string {
  if (!apelidoValido(apelido)) throw new Error(`apelido inválido para script remoto: "${apelido}"`)
  return (
    `for d in "$HOME"/atividades/${apelido}-*; do [ -d "$d" ] || continue; ` +
    `echo '${MARCA_PASTA_VIVA}'"$d"; ` +
    `echo '${MARCA_JSON_VIVA}'; cat "$d/atividade.json" 2>/dev/null; ` +
    `echo '${MARCA_FIM_VIVA}'; done`
  )
}

/** Uma pasta interpretada, com o instante em que nasceu — a régua de "mais recente" de `escolherAtividadeViva`. */
type ItemAtividadeViva = { resumo: Resumo; criadaEm: string | null }

/**
 * Desfaz `construirScriptAtividadesVivas` e já interpreta cada `atividade.json`
 * — o resumo que sai daqui espelha EXATAMENTE `AtividadeService.resumo`
 * (atividades.ts): mesmos campos, mesma regra de `instrucao` só na fase
 * `em-curso`. Duplicado de propósito, não importado de lá — `atividades.ts`
 * usa `fs`/`child_process` (roda DENTRO da VPS) e este arquivo continua puro.
 *
 * Nunca lança: pasta sem `atividade.json`, JSON truncado/corrompido, ou JSON
 * sem os campos mínimos (`titulo`/`estado` string, `fases` array) — tudo
 * isso é descartado em silêncio, a mesma régua de `interpretarRegistro` em
 * historicoProjeto.ts. Uma pasta ruim no meio não pode esconder as boas.
 */
export function interpretarAtividadesVivas(saida: string, apelido: string): ItemAtividadeViva[] {
  const itens: ItemAtividadeViva[] = []
  for (const parte of saida.split(MARCA_PASTA_VIVA).slice(1)) {
    const semFim = parte.split(MARCA_FIM_VIVA)[0] ?? ''
    const [, jsonBruto = ''] = semFim.split(MARCA_JSON_VIVA)
    const texto = jsonBruto.trim()
    if (!texto) continue
    let j: Record<string, unknown>
    try {
      j = JSON.parse(texto) as Record<string, unknown>
    } catch {
      continue // atividade.json truncado/corrompido — descarta esta pasta, segue para a próxima
    }
    if (typeof j.titulo !== 'string' || typeof j.estado !== 'string' || !Array.isArray(j.fases))
      continue

    const fases = (j.fases as Array<Record<string, unknown>>).map((f) => ({
      numero: f.numero as number,
      nome: f.nome as string,
      estado: f.estado as string,
      tentativa: f.tentativa as number,
      // Mesma linha de `AtividadeService.resumo`: só na fase em curso.
      instrucao: f.estado === 'em-curso' ? (f.instrucao as string) : undefined
    }))

    const resumo: Resumo = {
      projeto: apelido,
      titulo: j.titulo,
      estado: j.estado,
      ...(typeof j.ambiente === 'string' ? { ambiente: j.ambiente } : {}),
      ...(typeof j.branch === 'string' ? { branch: j.branch } : {}),
      // G.13 §9 (docs/G13-PALCO-NO-USO-REAL.md §9): o slug vem do PRÓPRIO
      // atividade.json quando presente — o mesmo campo que `AtividadeService.
      // resumo` (atividades.ts) grava sempre, só que aqui a pasta em si já
      // carrega a informação (o nome dela É o slug) e o JSON pode não repetir
      // o campo em versões antigas escritas antes desta rodada.
      ...(typeof j.slug === 'string' ? { slug: j.slug } : {}),
      fases
    }
    itens.push({ resumo, criadaEm: typeof j.criadaEm === 'string' ? j.criadaEm : null })
  }
  return itens
}

/**
 * Entre as pastas interpretadas, qual é "a viva" deste projeto — mesma régua
 * de `ESTADOS_VIVOS` acima (o mapa continua sendo UM por projeto). Mais de
 * uma pasta viva ao mesmo tempo não deveria acontecer (a trava de
 * `AtividadeService.iniciar` recusa abrir uma segunda), mas se acontecer,
 * `criadaEm` mais recente ganha — a mesma ideia de "o que está de pé agora",
 * não "o que foi achado primeiro na varredura".
 */
export function escolherAtividadeViva(itens: ItemAtividadeViva[]): Resumo | null {
  const vivos = itens.filter((it) => ESTADOS_VIVOS.has(it.resumo.estado))
  if (vivos.length === 0) return null
  return vivos.reduce((maisRecente, atual) =>
    (atual.criadaEm ?? '') > (maisRecente.criadaEm ?? '') ? atual : maisRecente
  ).resumo
}

/**
 * G.17 §I (docs/G17-DECISOES-NA-CONVERSA.md §I) — o card FASES ganha um pin
 * de "quantas estão mapeadas": `interpretarAtividadesVivas` já lê TODA pasta
 * de `~/atividades/<apelido>-*`, viva ou não, nesta MESMA varredura periódica
 * (`TrabalhoService.sincronizarAtividadesVivas`) — não precisa de ida SSH
 * nova, só de não jogar fora as `registrada` depois de interpretar, como
 * `escolherAtividadeViva` já faz de propósito para a atividade viva.
 */
export function contarRegistradas(itens: ItemAtividadeViva[]): number {
  return itens.filter((it) => it.resumo.estado === 'registrada').length
}
