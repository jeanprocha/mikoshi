/**
 * A fumaça da entrega, gravada com a assinatura da árvore (rodada 6 da REIN, 16/11, item 1).
 *
 * Por quê: na rodada 6 o techlead fez a fumaça às 03:11, o `entregar_para_qa` recusou "o review vem ANTES da QA", e depois do review
 * (mesma árvore) a plataforma pediu a fumaça de novo — a sessão do techlead era nova e não sabia. A fumaça passa a ficar gravada com o
 * hash da árvore de trabalho e VALE enquanto a árvore não mudar; `entregar_para_qa` sem `fumaca` aceita a gravada.
 * Mora num módulo à parte porque `ferramentas-techlead.ts` e `ferramentas-fechamento.ts` precisam dela (e uma importa a outra).
 */
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import type { Atividade } from '../atividades'
import { escreverAtomico } from './estado'
import { horaLocal } from '../publicacaoNoAr'
import { lerRegistroDoAmbiente } from '../ambienteDaAtividade'

export const ARQUIVO_DA_FUMACA = 'fumaca-da-entrega.json'

export type FumacaGravada = { arvore: string; em: string; linhas: string[] }

/** O que a fumaça precisa do contexto: a assinatura da árvore de trabalho da atividade (nula quando não dá para medir). */
export type ContextoDaFumaca = {
  atividades: { reviewPendenteNaEntrega?: () => boolean }
  assinaturaDaArvore?: (a: Atividade) => string | null
}

export function gravarFumacaDaEntrega(pasta: string, f: FumacaGravada): void {
  try {
    escreverAtomico(join(pasta, ARQUIVO_DA_FUMACA), JSON.stringify(f, null, 2) + '\n')
  } catch {
    // sem gravar, a fumaça só não é herdada: a entrega pede de novo, como antes
  }
}

export function lerFumacaDaEntrega(pasta: string): FumacaGravada | null {
  try {
    const caminho = join(pasta, ARQUIVO_DA_FUMACA)
    if (!existsSync(caminho)) return null
    const j = JSON.parse(readFileSync(caminho, 'utf8')) as Partial<FumacaGravada>
    return typeof j.arvore === 'string' && typeof j.em === 'string' && Array.isArray(j.linhas) ? { arvore: j.arvore, em: j.em, linhas: j.linhas.map(String) } : null
  } catch {
    return null
  }
}

/** A fumaça gravada vale? Só com a MESMA árvore de agora; sem como medir a árvore (ou sem fumaça gravada) não vale. */
export function fumacaQueVale(ctx: ContextoDaFumaca, a: Atividade): { vale: boolean; gravada: FumacaGravada | null } {
  const gravada = lerFumacaDaEntrega(a.pasta)
  if (!gravada) return { vale: false, gravada: null }
  const agora = ctx.assinaturaDaArvore?.(a) ?? null
  return { vale: agora !== null && agora === gravada.arvore, gravada }
}

/**
 * O PRÓXIMO PASSO REAL da entrega, dito por `julgar_fase` (última fase ok) e por `liberar_publicacao`: o review vem antes da QA onde a
 * regra vale, e a fumaça gravada da mesma árvore dispensa a nova. Só fala de fumaça quando a QA é exigida.
 */
export function proximoPassoDaEntrega(ctx: ContextoDaFumaca, a: Atividade): string {
  const exigeFumaca = a.qa?.exigida === true
  const url = lerRegistroDoAmbiente(a.pasta)?.url
  if (ctx.atividades.reviewPendenteNaEntrega?.()) {
    return (
      'o review do código vem ANTES da QA: chame entregar_para_revisao.' +
      (exigeFumaca
        ? (url ? ` Faça antes a fumaça em ${url} (entregar_para_qa com "fumaca": ela roda e fica gravada, e a plataforma manda chamar entregar_para_revisao);` : '') +
          ' depois do review, entregar_para_qa sem "fumaca" vale se a árvore não mudar.'
        : '')
    )
  }
  if (!exigeFumaca) return 'chame entregar_para_qa (o estado e o plano dizem se a bola vai à QA ou ao fechamento).'
  const { vale, gravada } = fumacaQueVale(ctx, a)
  if (vale && gravada) return `a fumaça de ${horaLocal(gravada.em)} vale (a árvore não mudou): chame entregar_para_qa, sem "fumaca".`
  // 16/11 (rodada 8, item 1): a árvore mudou na última fase e o texto mandava "chame entregar_para_qa" sem dizer da fumaça; a recusa veio 25 s depois.
  // Com o ambiente da atividade no registro, a fumaça é certa: o texto já diz a URL.
  if (url) {
    return `chame entregar_para_qa com "fumaca" (1 a 4 chamadas com a URL COMPLETA do ambiente da atividade, ${url}): ${gravada ? `a fumaça de ${horaLocal(gravada.em)} é de uma árvore que mudou depois e não vale mais` : 'não há fumaça gravada para a árvore de agora'}. Sem ela a entrega recusa.`
  }
  return (
    'chame entregar_para_qa (o estado e o plano dizem se a bola vai à QA ou ao fechamento)' +
    (gravada ? `; a fumaça de ${horaLocal(gravada.em)} é de uma árvore que mudou depois, então ela precisa de "fumaca" nova` : '') +
    '.'
  )
}
