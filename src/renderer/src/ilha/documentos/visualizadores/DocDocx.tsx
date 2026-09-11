/**
 * `docx`: convertido em HTML (mammoth, build de navegador — o "browser" do
 * `package.json` dele já remapeia o zip/unzip para uma versão sem `fs`, e o
 * Vite resolve isso sozinho) e limpo (DOMPurify) antes de aparecer (item 6
 * do plano, §8). `React.lazy` (ver `VisualizadorDocumento.tsx`): mammoth +
 * DOMPurify não entram no bundle principal do chat por conta de um `.docx`
 * que o Jean pode nunca abrir.
 */
import { useEffect, useState } from 'react'
import * as mammoth from 'mammoth'
import DOMPurify from 'dompurify'

type Props = { bytes: Uint8Array }

/**
 * `FORBID_TAGS` tira script/style/iframe/object/embed/form de propósito —
 * mammoth não costuma gerar nada disso, mas um `.docx` é um zip que qualquer
 * um pode ter editado à mão. O hook troca `href`/`src` que não sejam
 * `data:`/`http(s):` (um `javascript:` disfarçado de link, por exemplo) e
 * força `target="_blank"`+`rel="noopener"` em todo link — abre pelo mesmo
 * `setWindowOpenHandler`/`will-navigate` que já existe no main
 * (`src/main/index.ts`), nunca dentro da própria janela da ilha.
 */
function sanitizarHtmlDocx(html: string): string {
  const aoSanitizarAtributos = (node: Element): void => {
    for (const atributo of ['href', 'src']) {
      if (node.hasAttribute(atributo)) {
        const valor = node.getAttribute(atributo) ?? ''
        if (!/^(data:|https?:)/i.test(valor)) node.removeAttribute(atributo)
      }
    }
    if (node.tagName === 'A') {
      node.setAttribute('target', '_blank')
      node.setAttribute('rel', 'noopener noreferrer')
    }
  }
  DOMPurify.addHook('afterSanitizeAttributes', aoSanitizarAtributos)
  try {
    return DOMPurify.sanitize(html, {
      FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form'],
      FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover']
    })
  } finally {
    DOMPurify.removeHook('afterSanitizeAttributes')
  }
}

function DocDocx({ bytes }: Props): React.JSX.Element {
  const [html, setHtml] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    let cancelado = false
    // `bytes` já é um `Uint8Array` independente (decodificado por
    // `decodificar.ts`, alocação própria — `byteOffset` sempre 0), então o
    // `.buffer` cru É o arquivo inteiro; o cast é só porque o `lib.dom` do
    // TypeScript tipa `.buffer` como `ArrayBufferLike`, mais largo do que o
    // `ArrayBuffer` que a definição de tipos do mammoth pede.
    mammoth
      .convertToHtml({ arrayBuffer: bytes.buffer as ArrayBuffer })
      .then((resultado) => {
        if (!cancelado) setHtml(sanitizarHtmlDocx(resultado.value))
      })
      .catch((e: unknown) => {
        if (!cancelado) setErro(String(e))
      })
    return () => {
      cancelado = true
    }
  }, [bytes])

  if (erro) return <p className="mk-espelho-erro">não foi possível abrir este docx: {erro}</p>
  if (html == null) return <p className="mk-espelho-vazio">convertendo…</p>

  // `dangerouslySetInnerHTML` de propósito: `html` já passou pelo DOMPurify
  // acima (`sanitizarHtmlDocx`) — é o único jeito de desenhar o resultado de
  // `mammoth.convertToHtml` sem reimplementar um parser de HTML em React.
  return <div className="mk-documento-docx" dangerouslySetInnerHTML={{ __html: html }} />
}

export default DocDocx
