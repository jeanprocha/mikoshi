/**
 * G.13 §8 (docs/G13-PALCO-NO-USO-REAL.md §8, item 7) — um ícone por
 * categoria de documento (`shared/documentos.ts#IconeDocumento`): a linha da
 * lista DOCUMENTO e a aba do card MIKOSHI usam o mesmo. Mesmo molde de
 * `components/Icones.tsx`/`components/IconesConversas.tsx` (16×16, traço
 * único de 1.5px, `currentColor`, sem preenchimento) — duplicado aqui, não
 * importado de lá, pela mesma regra das duas: cada frente do trabalho tem os
 * próprios ícones (DESIGN.md "Ícones").
 */
import type { SVGProps } from 'react'
import type { IconeDocumento } from '../../../../shared/documentos'

type Props = SVGProps<SVGSVGElement>

function Svg({ children, ...props }: Props & { children: React.ReactNode }): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 16 16"
      width="13"
      height="13"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {children}
    </svg>
  )
}

/** Documento genérico — markdown, texto, json, html, docx, "outro". A folha com o canto dobrado, igual à da aba VPS (`vps/ExploradorVps.tsx`). */
export function IconeDocGenerico(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M4 1.8h5.2L12.2 5v8.5a.7.7 0 0 1-.7.7H4a.7.7 0 0 1-.7-.7V2.5c0-.4.3-.7.7-.7Z" />
      <path d="M9.2 1.8V5h3" />
    </Svg>
  )
}

/** Código-fonte — a mesma folha, com `</>` no lugar das linhas de texto. */
export function IconeDocCodigo(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M4 1.8h5.2L12.2 5v8.5a.7.7 0 0 1-.7.7H4a.7.7 0 0 1-.7-.7V2.5c0-.4.3-.7.7-.7Z" />
      <path d="M9.2 1.8V5h3" />
      <path d="M6 8.2 4.6 9.6 6 11" />
      <path d="M8.6 8.2 10 9.6 8.6 11" />
    </Svg>
  )
}

/** Imagem/svg — a moldura com o horizonte e o sol, o desenho mais econômico de "foto". */
export function IconeDocImagem(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <rect x="1.8" y="2.8" width="12.4" height="10.4" rx="1" />
      <circle cx="5.4" cy="6" r="1.1" />
      <path d="M2.2 11.5 6 8l2.4 2.2L11 7.2l2.8 3.6" />
    </Svg>
  )
}

/** PDF — a folha com o "tri" simplificado da tarja vermelha de qualquer leitor. */
export function IconeDocPdf(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M4 1.8h5.2L12.2 5v8.5a.7.7 0 0 1-.7.7H4a.7.7 0 0 1-.7-.7V2.5c0-.4.3-.7.7-.7Z" />
      <path d="M9.2 1.8V5h3" />
      <path d="M3.6 8.2h1.3c.6 0 1 .4 1 1s-.4 1-1 1H3.6z" />
      <path d="M7.2 8.2v3.8" />
      <path d="M7.2 8.2h1.1c.7 0 1.2.6 1.2 1.9s-.5 1.9-1.2 1.9H7.2" />
    </Svg>
  )
}

/** Planilha/csv — a folha com uma grade de células. */
export function IconeDocPlanilha(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <rect x="2" y="2.5" width="12" height="11" rx="1" />
      <path d="M2 6.2h12M2 9.8h12M6.4 2.5v11M10.4 2.5v11" />
    </Svg>
  )
}

/** Pasta — igual à da aba VPS (`vps/ExploradorVps.tsx#IconePasta`), mesmo desenho em todo o palco. */
export function IconeDocPasta(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M1.8 4.2c0-.7.6-1.3 1.3-1.3h2.6l1.2 1.4h5.2c.7 0 1.3.6 1.3 1.3v6.1c0 .7-.6 1.3-1.3 1.3H3.1c-.7 0-1.3-.6-1.3-1.3z" />
    </Svg>
  )
}

const ICONES: Record<IconeDocumento, (props: Props) => React.JSX.Element> = {
  documento: IconeDocGenerico,
  codigo: IconeDocCodigo,
  imagem: IconeDocImagem,
  pdf: IconeDocPdf,
  planilha: IconeDocPlanilha,
  pasta: IconeDocPasta
}

/** Despacha para o ícone certo pela chave de `iconeDaCategoria` (`shared/documentos.ts`) — o que a lista DOCUMENTO e a aba do card usam para não repetir o `switch` em dois lugares. */
export function IconePorTipo({
  tipo,
  ...props
}: Props & { tipo: IconeDocumento }): React.JSX.Element {
  const Icone = ICONES[tipo]
  return <Icone {...props} />
}
