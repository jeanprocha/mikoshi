import { useSyncExternalStore } from 'react'

/**
 * G.17 §C (docs/G17-DECISOES-NA-CONVERSA.md §C) — "a lista já tem a
 * listagem; para saber N precisa do conteúdo — se ler o arquivo só para
 * contar for caro demais, mostre o contador só depois de o documento ter
 * sido aberto uma vez". Um cache mínimo, de memória, sem `fs` nem VPS: quem
 * escreve é `VisualizadorDocumento.tsx`, depois de decodificar um `PLAN.md`/
 * `SPEC.md` e rodar `versoesDoDocumento` (`shared/documentos.ts`); quem lê é
 * `ListaDocumentos.tsx`, para acrescentar "· N versões" na linha do arquivo
 * já visto. Nunca lê a VPS sozinho — só guarda o que outro componente já
 * pediu por outro motivo.
 *
 * `useSyncExternalStore`, não Context: a lista e o visualizador são dois
 * componentes irmãos (mesmo caso de `contextoDocumentos.ts`), mas aqui o
 * valor muda por fora do fluxo de props/children — mais perto de "estado
 * externo observável" do que de "algo que desce a árvore".
 */
const cache = new Map<string, number>()
const ouvintes = new Set<() => void>()

/** Chamado por `VisualizadorDocumento` depois de contar as versões de um `PLAN.md`/`SPEC.md` recém-aberto. Silencioso quando o valor não mudou — não acorda quem está ouvindo à toa. */
export function registrarQuantidadeDeVersoes(caminho: string, quantidade: number): void {
  if (cache.get(caminho) === quantidade) return
  cache.set(caminho, quantidade)
  ouvintes.forEach((cb) => cb())
}

function assinar(cb: () => void): () => void {
  ouvintes.add(cb)
  return () => ouvintes.delete(cb)
}

function ler(caminho: string): number | null {
  return cache.get(caminho) ?? null
}

/** `null` até o documento em `caminho` ter sido aberto ao menos uma vez nesta sessão da ilha. */
export function useQuantidadeDeVersoesConhecida(caminho: string): number | null {
  return useSyncExternalStore(assinar, () => ler(caminho))
}
