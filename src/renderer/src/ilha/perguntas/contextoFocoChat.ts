import { createContext } from 'react'

/**
 * G.17 §A (docs/G17-DECISOES-NA-CONVERSA.md §A) — o alvo que a chave
 * `abrir` de um aviso (`PainelAvisos.tsx`) quer focar dentro do chat:
 * `pergunta`/`gate-plano` rolam até o cartão de decisão daquele apelido e o
 * destacam por 1s; `concluida` não tem para onde rolar por aqui (a LINHA DO
 * TEMPO mora na coluna esquerda, fora do alcance deste agente neste
 * arquivo — território combinado: `Ilha.tsx`/`Mesa.tsx` só na faixa "ao
 * vivo", §D) — o fallback é sempre fechar a dock.
 */
export type AlvoFocoChat =
  { tipo: 'pergunta' | 'gate-plano'; apelido: string } | { tipo: 'concluida' }

export type FocarNoChat = (alvo: AlvoFocoChat) => void

/**
 * `PainelAvisos.tsx` nasce em `Ilha.tsx` (`dock.avisos.conteudo`, uma
 * `ReactNode` pronta) mas só vira filho de verdade da árvore de `App.tsx`
 * quando a dock está aberta — o mesmo truque de "children como prop" que
 * `ContextoAbrirDocumento`/`ContextoPlano` já usam: o elemento nasce em um
 * arquivo e é `App.tsx` quem decide ONDE ele entra na árvore renderizada,
 * então um Context.Provider aberto DENTRO de `App.tsx` alcança
 * `PainelAvisos` mesmo sem `Ilha.tsx` saber que ele existe. Só rolar/
 * destacar o próprio chat é privilégio de `App.tsx` (é ele quem guarda
 * `items`); por isso o Provider mora lá, não em `Ilha.tsx`.
 */
export const ContextoFocoChat = createContext<FocarNoChat | null>(null)
