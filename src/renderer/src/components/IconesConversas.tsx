/**
 * G.13 item 7 (docs/G13-PALCO-NO-USO-REAL.md §Onda 3, Agente E — lista de
 * conversas com abas e grupos). Mesmo molde de `components/Icones.tsx`
 * (SVG 16×16, traço único de 1.5px, `currentColor`, sem preenchimento) —
 * duplicado aqui, não importado de lá, porque `Icones.tsx` é do Agente B
 * (regra dura desta rodada: não tocar nos arquivos do outro agente).
 */
import type { SVGProps } from 'react'

type Props = SVGProps<SVGSVGElement>

function Svg({ children, ...props }: Props & { children: React.ReactNode }): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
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

/** Nova conversa — a chave "+" ao lado das abas. */
export function IconeMais(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M8 2.5v11M2.5 8h11" />
    </Svg>
  )
}

/** Abre a lista de conversas — três linhas, a de cima mais curta (grupo recolhido). */
export function IconeConversas(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M2.5 4.5h7M2.5 8h11M2.5 11.5h7" />
    </Svg>
  )
}

/** Chevron de seção recolhível — aponta para baixo aberto, gira -90° fechado (CSS de quem usa). */
export function IconeSeta(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M4 6l4 4 4-4" />
    </Svg>
  )
}

/**
 * Menu de uma conversa (renomear, mover de grupo) — três pontos verticais.
 * Sem preenchimento (DESIGN.md, ícones): cada ponto é um traço de
 * comprimento zero com ponta arredondada, não um `<circle>` cheio.
 */
export function IconeMenu(props: Props): React.JSX.Element {
  return (
    <Svg strokeWidth="2.4" {...props}>
      <path d="M8 3.2h.01M8 8h.01M8 12.8h.01" />
    </Svg>
  )
}

/** Abre a dock de avisos — o sino, com o selo de não lidos desenhado por quem usa. */
export function IconeSino(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M8 2.2a3.6 3.6 0 0 0-3.6 3.6c0 3-1.2 3.9-1.2 4.6h9.6c0-.7-1.2-1.6-1.2-4.6A3.6 3.6 0 0 0 8 2.2Z" />
      <path d="M6.6 12.9a1.4 1.4 0 0 0 2.8 0" />
    </Svg>
  )
}

/**
 * Abre a dock de VPS (G.13, docs/G13-PALCO-NO-USO-REAL.md §7) — um servidor
 * remoto: uma torre com duas ranhuras e a antena de conexão, não um HD local.
 */
export function IconeVps(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <rect x="2.5" y="2.2" width="11" height="4.6" rx="1" />
      <rect x="2.5" y="9.2" width="11" height="4.6" rx="1" />
      <path d="M5 4.5h.01M5 11.5h.01" />
      <path d="M8 2.2V.8" />
    </Svg>
  )
}

/**
 * Abre a dock de TERMINAL (G.13 §7 fase B, docs/G13-PALCO-NO-USO-REAL.md) —
 * o prompt `>_`, sem moldura de tela: o mesmo traço econômico dos vizinhos
 * (menu, seta) — não uma janela de terminal em miniatura.
 */
export function IconeTerminal(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M3 4.5l4 3.5-4 3.5" />
      <path d="M9 12.5h4" />
    </Svg>
  )
}

/**
 * G.19 (docs/G19-ASSUNTOS.md §3.1) — o ícone da barra ASSUNTOS, no trilho de
 * 36px recolhido e no cabeçalho dela quando expandida. Três linhas, cada uma
 * um traço curto (o marcador) seguido de um traço longo (o título) — a
 * mesma estrutura visual de uma linha da barra em miniatura, não as três
 * linhas cheias de `IconeConversas`. 16×16 por padrão (maior que os vizinhos
 * de 14×14): é o único ícone que carrega uma coluna inteira sozinho quando
 * recolhida, sem serigrafia ao lado para dar presença.
 */
export function IconeAssuntos(props: Props): React.JSX.Element {
  return (
    <Svg width={16} height={16} {...props}>
      <path d="M3 4.2h1.8M7 4.2h6M3 8h1.8M7 8h6M3 11.8h1.8M7 11.8h6" />
    </Svg>
  )
}
