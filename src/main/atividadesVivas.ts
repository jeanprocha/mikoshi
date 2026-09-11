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
 */
const ESTADOS_VIVOS = new Set(['spec', 'aguardando-ok', 'executando'])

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
