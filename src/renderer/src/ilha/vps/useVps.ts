import { useCallback, useEffect, useRef, useState } from 'react'
import type { EntradaVps } from '../../../../shared/types'
import { useTransporte } from '../../transporte/useTransporte'

/** Raiz permitida — mesma régua de `src/main/arquivosVps.ts`. */
export const RAIZ_VPS = '/home/jean'
export const CAMINHO_INICIAL = `${RAIZ_VPS}/projetos`

export type EstadoLeituraArquivo = {
  caminho: string
  conteudo: string | null
  tamanho: number
  truncado: boolean
  binario: boolean
  erro?: string
}

export type EstadoVps = {
  caminho: string
  entradas: EntradaVps[] | null
  erroListagem: string | null
  carregandoListagem: boolean
  /** null = a lista está aberta; preenchido = o visualizador está mostrando este arquivo. */
  arquivoAberto: string | null
  arquivo: EstadoLeituraArquivo | null
  carregandoArquivo: boolean
  irPara: (caminho: string) => void
  abrirArquivo: (caminho: string) => void
  voltarPasta: () => void
}

/**
 * Estado e assinatura dos eventos `vps-listagem`/`vps-arquivo` (G.13,
 * docs/G13-PALCO-NO-USO-REAL.md item 9) — casa a resposta pelo `caminho`
 * pedido contra o que está pedido AGORA (guardado em ref, não em state, para
 * o `onEvent` sempre ler o valor atual mesmo dentro do closure do assinante):
 * uma resposta de um caminho que o Jean já deixou de olhar (clicou em outra
 * pasta enquanto a primeira ainda ia e voltava pelo SSH) é descartada.
 *
 * Só existe listagem/arquivo pedidos sob demanda — nada dispara sozinho aqui;
 * quem monta o hook decide quando chamar `irPara` pela primeira vez (o mesmo
 * padrão de `pedirOverview` em `useTrabalho.ts`).
 */
export function useVps(): EstadoVps {
  const transporte = useTransporte()
  const [caminho, setCaminho] = useState(CAMINHO_INICIAL)
  const [entradas, setEntradas] = useState<EntradaVps[] | null>(null)
  const [erroListagem, setErroListagem] = useState<string | null>(null)
  const [carregandoListagem, setCarregandoListagem] = useState(false)
  const [arquivoAberto, setArquivoAberto] = useState<string | null>(null)
  const [arquivo, setArquivo] = useState<EstadoLeituraArquivo | null>(null)
  const [carregandoArquivo, setCarregandoArquivo] = useState(false)

  const caminhoRef = useRef(caminho)
  const arquivoRef = useRef(arquivoAberto)

  useEffect(() => {
    return transporte.onEvent((evt) => {
      if (evt.kind === 'vps-listagem') {
        if (evt.caminho !== caminhoRef.current) return
        setEntradas(evt.entradas)
        setErroListagem(evt.erro ?? null)
        setCarregandoListagem(false)
      } else if (evt.kind === 'vps-arquivo') {
        if (evt.caminho !== arquivoRef.current) return
        setArquivo(evt)
        setCarregandoArquivo(false)
      }
    })
  }, [transporte])

  const irPara = useCallback(
    (novoCaminho: string) => {
      caminhoRef.current = novoCaminho
      arquivoRef.current = null
      setCaminho(novoCaminho)
      setArquivoAberto(null)
      setArquivo(null)
      setEntradas(null)
      setErroListagem(null)
      setCarregandoListagem(true)
      transporte.listarVps(novoCaminho)
    },
    [transporte]
  )

  const abrirArquivo = useCallback(
    (caminhoArquivo: string) => {
      arquivoRef.current = caminhoArquivo
      setArquivoAberto(caminhoArquivo)
      setArquivo(null)
      setCarregandoArquivo(true)
      transporte.lerArquivoVps(caminhoArquivo)
    },
    [transporte]
  )

  const voltarPasta = useCallback(() => {
    arquivoRef.current = null
    setArquivoAberto(null)
    setArquivo(null)
  }, [])

  return {
    caminho,
    entradas,
    erroListagem,
    carregandoListagem,
    arquivoAberto,
    arquivo,
    carregandoArquivo,
    irPara,
    abrirArquivo,
    voltarPasta
  }
}
