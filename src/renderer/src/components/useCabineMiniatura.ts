import { useEffect, useState } from 'react'
import { useTransporte } from '../transporte/useTransporte'

/** Um quadro da miniatura ao vivo da cabine (docs/G9-CABINE.md §4 9.3). */
export type QuadroCabine = {
  jpegBase64: string
  largura: number
  altura: number
  url: string
  titulo: string
  em: number
}

/**
 * Assina o evento `cabine-miniatura` (ver `src/main/miniaturaCabine.ts`) —
 * usado tanto pela vitrine quanto pela mesa (docs/G9-CABINE.md §4 9.3), cada
 * uma decidindo por conta própria QUANDO mandar `observarCabine` (a vitrine
 * no hover, a mesa na visibilidade da aba). Este hook só traduz o evento em
 * estado local: `null` antes do primeiro quadro e sempre que `ausente: true`
 * chega — é o mesmo `null` que os dois lados usam para "não mostra nada".
 */
export function useCabineMiniatura(): QuadroCabine | null {
  const transporte = useTransporte()
  const [quadro, setQuadro] = useState<QuadroCabine | null>(null)

  useEffect(() => {
    return transporte.onEvent((evt) => {
      if (evt.kind !== 'cabine-miniatura') return
      if (evt.ausente) {
        setQuadro(null)
        return
      }
      setQuadro({
        jpegBase64: evt.jpegBase64,
        largura: evt.largura,
        altura: evt.altura,
        url: evt.url,
        titulo: evt.titulo,
        em: evt.em
      })
    })
  }, [transporte])

  return quadro
}
