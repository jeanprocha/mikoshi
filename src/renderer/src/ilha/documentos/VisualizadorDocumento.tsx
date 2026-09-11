import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import type { CategoriaDocumento } from '../../../../shared/documentos'
import { categoriaDoDocumento } from '../../../../shared/documentos'
import { useTransporte } from '../../transporte/useTransporte'
import { tamanhoLegivel } from '../vps/formato'
import { base64ParaBytes, base64ParaTexto } from './decodificar'
import DocMarkdown from './visualizadores/DocMarkdown'
import DocTexto from './visualizadores/DocTexto'
import DocJson from './visualizadores/DocJson'
import DocCsv from './visualizadores/DocCsv'
import DocImagem from './visualizadores/DocImagem'
import DocSvg from './visualizadores/DocSvg'
import DocOutro from './visualizadores/DocOutro'
import './documentos.css'

// `React.lazy`: pdf.js e mammoth+DOMPurify só entram no bundle quando o
// Jean abre de verdade um `.pdf`/`.docx` — o resto do palco (chat, DOCUMENTO
// como lista, os outros visualizadores) não paga o custo de carregar as
// duas bibliotecas mais pesadas do projeto à toa.
const DocPdf = lazy(() => import('./visualizadores/DocPdf'))
const DocDocx = lazy(() => import('./visualizadores/DocDocx'))

type Props = {
  caminho: string
  nome: string
}

type EstadoLeitura = { tamanho: number; base64: string | null; erro?: string }

function ConteudoPorCategoria({
  categoria,
  nome,
  tamanho,
  base64
}: {
  categoria: CategoriaDocumento
  nome: string
  tamanho: number
  base64: string
}): React.JSX.Element {
  switch (categoria) {
    case 'markdown':
      return <DocMarkdown texto={base64ParaTexto(base64)} />
    case 'texto':
    case 'codigo':
    case 'html':
      return <DocTexto texto={base64ParaTexto(base64)} />
    case 'json':
      return <DocJson texto={base64ParaTexto(base64)} />
    case 'csv':
      return <DocCsv texto={base64ParaTexto(base64)} />
    case 'imagem':
      return <DocImagem base64={base64} nome={nome} />
    case 'svg':
      return <DocSvg base64={base64} />
    case 'pdf':
      return (
        <Suspense fallback={<p className="mk-espelho-vazio">abrindo PDF…</p>}>
          <DocPdf bytes={base64ParaBytes(base64)} />
        </Suspense>
      )
    case 'docx':
      return (
        <Suspense fallback={<p className="mk-espelho-vazio">convertendo docx…</p>}>
          <DocDocx bytes={base64ParaBytes(base64)} />
        </Suspense>
      )
    case 'outro':
      return <DocOutro nome={nome} tamanho={tamanho} />
  }
}

/**
 * O visualizador de uma aba de documento (G.13 §8,
 * docs/G13-PALCO-NO-USO-REAL.md §8) — cabeçalho fino com o caminho em pin,
 * tamanho e a chave "atualizar"; corpo rolável com um visualizador por
 * categoria (`ConteudoPorCategoria`, acima). Só isto: sem editor, sem
 * cursor — mesmo princípio do Espelho (`Espelho.tsx`), ela media, ele não
 * opera. Pede o conteúdo sob demanda a cada `caminho` novo (troca de aba,
 * ou reabrir a mesma depois de fechada) e casa a resposta pelo caminho
 * pedido — o mesmo padrão de `vps/useVps.ts`.
 */
function VisualizadorDocumento({ caminho, nome }: Props): React.JSX.Element {
  const transporte = useTransporte()
  const categoria = categoriaDoDocumento(nome)
  const [estado, setEstado] = useState<EstadoLeitura | null>(null)
  const [carregando, setCarregando] = useState(true)
  const caminhoRef = useRef(caminho)

  function pedir(): void {
    caminhoRef.current = caminho
    setEstado(null)
    setCarregando(true)
    transporte.lerDocumentoVps(caminho)
  }

  // O assinante entra ANTES do efeito que chama `pedir()`, logo abaixo —
  // `transporte.lerDocumentoVps` pode responder SÍNCRONO (a captura
  // headless, `duble-preload.js`, responde assim), e um evento emitido
  // antes de existir alguém ouvindo se perde (mesmo achado de
  // `documentos/useListaDocumentos.ts`: os dois efeitos moram no MESMO
  // componente, então a ORDEM de declaração decide quem roda primeiro).
  useEffect(() => {
    return transporte.onEvent((evt) => {
      if (evt.kind !== 'vps-documento') return
      if (evt.caminho !== caminhoRef.current) return
      setEstado(evt)
      setCarregando(false)
    })
  }, [transporte])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- "reseta e pede": `pedir` chama `transporte.lerDocumentoVps`, uma chamada externa de verdade — mesmo formato de `vps/useVps.ts#irPara`/`documentos/useListaDocumentos.ts`.
    pedir()
    // Só quando o CAMINHO muda — `pedir` é recriada a cada render, mas só
    // precisa disparar de novo com um caminho novo ou com o clique em
    // "atualizar" (que já chama `pedir` direto).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caminho])

  return (
    <div className="mk-documento">
      <header className="mk-documento-cabecalho">
        <span className="mk-pin mk-documento-caminho" title={caminho}>
          {caminho}
        </span>
        {estado && estado.tamanho > 0 && (
          <span className="mk-pin mk-documento-tamanho">{tamanhoLegivel(estado.tamanho)}</span>
        )}
        <button className="mk-chave" onClick={pedir} title="lê o arquivo de novo">
          atualizar
        </button>
      </header>

      <div className="mk-documento-corpo">
        {carregando && !estado && <p className="mk-espelho-vazio">abrindo…</p>}

        {estado?.erro && (
          <div className="mk-documento-erro-cartao">
            <p className="mk-espelho-erro">{estado.erro}</p>
          </div>
        )}

        {estado && !estado.erro && estado.base64 != null && (
          <ConteudoPorCategoria
            categoria={categoria}
            nome={nome}
            tamanho={estado.tamanho}
            base64={estado.base64}
          />
        )}
      </div>
    </div>
  )
}

export default VisualizadorDocumento
