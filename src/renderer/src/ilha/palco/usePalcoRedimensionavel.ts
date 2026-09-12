import { useCallback, useState } from 'react'
import {
  CHAVE_TAMANHOS_PALCO,
  CampoPalco,
  PADRAO_TAMANHOS_PALCO,
  TamanhosPalco,
  clampCampoPalco,
  lerTamanhosPalco,
  serializarTamanhosPalco
} from './tamanhos'

function lerDoLocalStorage(): TamanhosPalco {
  try {
    return lerTamanhosPalco(window.localStorage.getItem(CHAVE_TAMANHOS_PALCO))
  } catch {
    // Storage bloqueado (aba privada, política do SO) — o padrão sempre funciona.
    return { ...PADRAO_TAMANHOS_PALCO }
  }
}

/** Grava só O CAMPO que mudou, por cima da leitura mais recente do disco —
 * não do estado React deste hook. `Ilha.tsx` (esquerda/trilho/cabine) e
 * `App.tsx` (dock) chamam este hook em DUAS instâncias separadas, sobre o
 * MESMO objeto no `localStorage`; se cada instância gravasse o próprio
 * estado inteiro, a mais recente apagaria um campo que a outra tinha acabado
 * de mudar (a esquerda salvando por cima de um `dock` que o Jean tinha
 * acabado de arrastar, por exemplo). Reler antes de escrever evita a corrida.
 *
 * G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.1): genérico em
 * `keyof TamanhosPalco`, não mais só `CampoPalco` — `esquerdaRecolhida`
 * (um booleano, não um campo com alça/limites) grava pelo MESMO caminho de
 * releitura, `alternarRecolhida` abaixo.
 */
function salvarCampo<K extends keyof TamanhosPalco>(campo: K, valor: TamanhosPalco[K]): void {
  try {
    const atual = lerDoLocalStorage()
    const proximo = { ...atual, [campo]: valor }
    window.localStorage.setItem(CHAVE_TAMANHOS_PALCO, serializarTamanhosPalco(proximo))
  } catch {
    // Idem — perder a persistência não pode travar o arrasto.
  }
}

/**
 * G.14 onda 2, achados #51-53 (docs/G14-AUDITORIA.md;
 * docs/G14-REVISAO-DO-FRONTEND.md §2 item 2): o estado dos tamanhos
 * ajustáveis do palco — lido do `localStorage` no primeiro render
 * (`useState` preguiçoso), atualizado a cada pixel arrastado (`aoArrastar`,
 * só em memória) e gravado no disco só ao SOLTAR a alça (`aoSoltar`) — nunca
 * a cada pixel, que escreveria centenas de vezes por arrasto.
 *
 * `AlcaRedimensionar.tsx` é quem chama `aoArrastar`/`aoSoltar`/`aoRedefinir`
 * — este hook não sabe de ponteiro, `pointermove` nem DOM; só clamp
 * (delegado a `tamanhos.ts`) e o par leitura/escrita do `localStorage`.
 */
export function usePalcoRedimensionavel(): {
  tamanhos: TamanhosPalco
  /** O campo com a alça em arrasto agora — para o filete ciano acender
   * mesmo se o ponteiro escorregar para fora da faixa de 6px da alça (o
   * `pointer capture` garante que os eventos continuam chegando). */
  arrastando: CampoPalco | null
  aoArrastar: (campo: CampoPalco, valorBrutoPx: number) => void
  aoSoltar: (campo: CampoPalco) => void
  aoRedefinir: (campo: CampoPalco) => void
  /** G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.1) — atalho para
   * `tamanhos.esquerdaRecolhida`: a dock lateral de atividade está no
   * trilho de 44px (`true`) ou expandida (`false`, o padrão). */
  recolhida: boolean
  /** Alterna `esquerdaRecolhida` e grava na hora (não há "arrasto" para
   * segurar até soltar — é um clique só). */
  alternarRecolhida: () => void
} {
  const [tamanhos, setTamanhos] = useState<TamanhosPalco>(lerDoLocalStorage)
  const [arrastando, setArrastando] = useState<CampoPalco | null>(null)

  const aoArrastar = useCallback((campo: CampoPalco, valorBrutoPx: number): void => {
    setArrastando(campo)
    setTamanhos((prev) => ({ ...prev, [campo]: clampCampoPalco(campo, valorBrutoPx) }))
  }, [])

  const aoSoltar = useCallback((campo: CampoPalco): void => {
    setArrastando(null)
    setTamanhos((prev) => {
      salvarCampo(campo, prev[campo])
      return prev
    })
  }, [])

  const aoRedefinir = useCallback((campo: CampoPalco): void => {
    setTamanhos((prev) => {
      const proximo = { ...prev, [campo]: PADRAO_TAMANHOS_PALCO[campo] }
      salvarCampo(campo, proximo[campo])
      return proximo
    })
  }, [])

  const alternarRecolhida = useCallback((): void => {
    setTamanhos((prev) => {
      const proximo = !prev.esquerdaRecolhida
      salvarCampo('esquerdaRecolhida', proximo)
      return { ...prev, esquerdaRecolhida: proximo }
    })
  }, [])

  return {
    tamanhos,
    arrastando,
    aoArrastar,
    aoSoltar,
    aoRedefinir,
    recolhida: tamanhos.esquerdaRecolhida,
    alternarRecolhida
  }
}
