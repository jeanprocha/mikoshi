import { useCallback, useEffect, useRef, useState } from 'react'
import type { EntradaVps } from '../../../../shared/types'
import { useTransporte } from '../../transporte/useTransporte'

/** Raiz permitida — mesma régua de `src/main/arquivosVps.ts`. */
export const RAIZ_VPS = '/home/jean'
export const CAMINHO_INICIAL = `${RAIZ_VPS}/projetos`

export type EstadoVps = {
  caminho: string
  entradas: EntradaVps[] | null
  erroListagem: string | null
  carregandoListagem: boolean
  irPara: (caminho: string) => void
}

/**
 * Estado e assinatura do evento `vps-listagem` (G.13,
 * docs/G13-PALCO-NO-USO-REAL.md item 9) — casa a resposta pelo `caminho`
 * pedido contra o que está pedido AGORA (guardado em ref, não em state, para
 * o `onEvent` sempre ler o valor atual mesmo dentro do closure do assinante):
 * uma resposta de um caminho que o Jean já deixou de olhar (clicou em outra
 * pasta enquanto a primeira ainda ia e voltava pelo SSH) é descartada.
 *
 * Só existe listagem pedida sob demanda — nada dispara sozinho aqui; quem
 * monta o hook decide quando chamar `irPara` pela primeira vez (o mesmo
 * padrão de `pedirOverview` em `useTrabalho.ts`).
 *
 * G.13 §8 (docs/G13-PALCO-NO-USO-REAL.md §8): a leitura de ARQUIVO saiu
 * daqui — abrir um arquivo agora é uma aba de documento do card MIKOSHI
 * (`useAbrirDocumento`, `ilha/documentos/`), não mais o visualizador estreito
 * que morava dentro desta mesma aba (`VisualizadorArquivo.tsx`, removido).
 * Este hook cuida só da LISTA.
 */
export function useVps(): EstadoVps {
  const transporte = useTransporte()
  const [caminho, setCaminho] = useState(CAMINHO_INICIAL)
  const [entradas, setEntradas] = useState<EntradaVps[] | null>(null)
  const [erroListagem, setErroListagem] = useState<string | null>(null)
  const [carregandoListagem, setCarregandoListagem] = useState(false)

  const caminhoRef = useRef(caminho)

  useEffect(() => {
    return transporte.onEvent((evt) => {
      if (evt.kind !== 'vps-listagem') return
      if (evt.caminho !== caminhoRef.current) return
      setEntradas(evt.entradas)
      setErroListagem(evt.erro ?? null)
      setCarregandoListagem(false)
    })
  }, [transporte])

  const irPara = useCallback(
    (novoCaminho: string) => {
      caminhoRef.current = novoCaminho
      setCaminho(novoCaminho)
      setEntradas(null)
      setErroListagem(null)
      setCarregandoListagem(true)
      transporte.listarVps(novoCaminho)
    },
    [transporte]
  )

  return { caminho, entradas, erroListagem, carregandoListagem, irPara }
}
