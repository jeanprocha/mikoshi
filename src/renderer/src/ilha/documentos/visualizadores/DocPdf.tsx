/**
 * `pdf`: páginas desenhadas com pdf.js, sem scripts do documento (item 6 do
 * plano, §8). Este arquivo só é carregado com `React.lazy` (ver
 * `VisualizadorDocumento.tsx`) — pdf.js é pesado o bastante para não entrar
 * no bundle principal do chat por causa de um Jean que nunca abriu um PDF.
 *
 * O worker sai do bundle do Vite (`?url` — `pdf.worker.min.mjs` vira um
 * arquivo servido pela própria origem `'self'`, nunca um CDN) e roda
 * `isEvalSupported`/nada de `eval`: versões recentes do pdf.js já não usam
 * `eval`/`new Function` internamente, então a opção nem existe mais na API —
 * o CSP (`script-src 'self'`, sem `unsafe-eval`) não precisou de exceção
 * nenhuma por causa disto.
 */
import { useEffect, useRef, useState } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

type Props = { bytes: Uint8Array }

/**
 * Uma página: só desenha o `<canvas>` quando entra (perto de entrar) na
 * área visível — `IntersectionObserver`, `rootMargin` generoso para não
 * deixar o Jean ver a folha em branco enquanto rola rápido. A largura segue
 * o container (a coluna do visualizador), nunca um tamanho fixo.
 */
function PaginaPdf({ doc, numero }: { doc: PDFDocumentProxy; numero: number }): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [visivel, setVisivel] = useState(false)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const observer = new IntersectionObserver(
      (entradas) => {
        if (entradas[0]?.isIntersecting) setVisivel(true)
      },
      { rootMargin: '400px 0px' }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!visivel) return
    let cancelado = false
    let tarefaDeRender: RenderTask | null = null
    ;(async () => {
      const pagina = await doc.getPage(numero)
      if (cancelado) return
      const larguraContainer = containerRef.current?.clientWidth ?? 700
      const viewportBase = pagina.getViewport({ scale: 1 })
      const escala = larguraContainer / viewportBase.width
      const viewport = pagina.getViewport({ scale: escala })
      const canvas = canvasRef.current
      if (!canvas || cancelado) return
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      tarefaDeRender = pagina.render({ canvas, viewport })
      try {
        await tarefaDeRender.promise
      } catch {
        // Cancelado (Jean rolou para longe/fechou a aba) — nada a fazer.
      }
    })()
    return () => {
      cancelado = true
      tarefaDeRender?.cancel()
    }
  }, [visivel, doc, numero])

  return (
    <div ref={containerRef} className="mk-documento-pdf-pagina">
      <canvas ref={canvasRef} />
      <span className="mk-pin mk-documento-pdf-numero">{numero}</span>
    </div>
  )
}

function DocPdf({ bytes }: Props): React.JSX.Element {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    let cancelado = false
    const tarefa = pdfjsLib.getDocument({ data: bytes })
    tarefa.promise
      .then((pdf) => {
        if (!cancelado) setDoc(pdf)
      })
      .catch((e: unknown) => {
        if (!cancelado) setErro(String(e))
      })
    return () => {
      cancelado = true
      void tarefa.destroy()
    }
  }, [bytes])

  if (erro) return <p className="mk-espelho-erro">não foi possível abrir este PDF: {erro}</p>
  if (!doc) return <p className="mk-espelho-vazio">abrindo PDF…</p>

  return (
    <div className="mk-documento-pdf">
      {Array.from({ length: doc.numPages }, (_, i) => (
        <PaginaPdf key={i} doc={doc} numero={i + 1} />
      ))}
    </div>
  )
}

export default DocPdf
