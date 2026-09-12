/**
 * G.11 (docs/G11-LINHA-DE-PASSOS.md §0 FINISH): "Ícones: SVG inline de traço
 * único (1.5px), nunca emoji — o 🎙👂🔊⚙🧹🤝⏹ do cabeçalho vira um conjunto
 * de ícones desenhados." Um só molde para todos: 16×16, traço `currentColor`
 * de 1.5px, ponta arredondada, sem preenchimento — a cor vem sempre de quem
 * usa o ícone (o texto do botão/serigrafia ao redor), nunca fixa aqui.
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

/** Falar — o balão do Jean quando veio por voz, e a chave "falar" do cabeçalho do chat (App.tsx). */
export function IconeMicrofone(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <rect x="6" y="1.5" width="4" height="7.5" rx="2" />
      <path d="M3.5 7.5a4.5 4.5 0 0 0 9 0" />
      <path d="M8 12v2.5" />
      <path d="M5.5 14.5h5" />
    </Svg>
  )
}

/** Escuta contínua — orelha ouvindo, com uma onda a caminho dela. */
export function IconeEscuta(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M9.5 2A4.5 4.5 0 0 0 5 6.5c0 1.6.8 2.3.8 3.6A1.7 1.7 0 0 1 4 11.8" />
      <path d="M9.5 4.5A2.5 2.5 0 0 1 12 7c0 1.1-.6 1.5-.6 2.5" />
      <path d="M2 6c.9 0 1.6.7 1.6 1.6" />
    </Svg>
  )
}

/** A fala dela ligada — alto-falante com duas ondas. */
export function IconeSom(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M2 6.2h2.4L8 3.2v9.6L4.4 9.8H2z" />
      <path d="M10.3 5.5a3.3 3.3 0 0 1 0 5" />
      <path d="M12.2 3.6a6 6 0 0 1 0 8.8" />
    </Svg>
  )
}

/** A fala dela calada — o mesmo alto-falante, cortado. */
export function IconeMudo(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M2 6.2h2.4L8 3.2v9.6L4.4 9.8H2z" />
      <path d="M10.5 6.2l3.4 3.6" />
      <path d="M13.9 6.2l-3.4 3.6" />
    </Svg>
  )
}

/** Ajustes — a engrenagem. */
/* G.20 §2 (docs/G20-AJUSTES-DE-INTERFACE.md §2): o "sol" de raios saiu —
   engrenagem de verdade, corpo (anel) + furo central + 8 dentes retangulares
   (4 retos, 4 na diagonal via `rotate` em torno do centro 8,8). */
export function IconeAjustes(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <circle cx="8" cy="8" r="3.5" />
      <circle cx="8" cy="8" r="1.4" />
      <rect x="6.9" y="1.8" width="2.2" height="2" />
      <rect x="6.9" y="12.2" width="2.2" height="2" />
      <rect x="1.8" y="6.9" width="2" height="2.2" />
      <rect x="12.2" y="6.9" width="2" height="2.2" />
      <rect x="6.9" y="1.8" width="2.2" height="2" transform="rotate(45 8 8)" />
      <rect x="6.9" y="1.8" width="2.2" height="2" transform="rotate(135 8 8)" />
      <rect x="6.9" y="1.8" width="2.2" height="2" transform="rotate(225 8 8)" />
      <rect x="6.9" y="1.8" width="2.2" height="2" transform="rotate(315 8 8)" />
    </Svg>
  )
}

/** Um sentido dela ligado — vendo a tela. */
export function IconeOlho(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z" />
      <circle cx="8" cy="8" r="2" />
    </Svg>
  )
}

/** Um sentido dela ligado — ouvindo o PC. */
export function IconeMonitor(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <rect x="1.5" y="2.5" width="13" height="8.5" rx="1" />
      <path d="M5.5 14h5M8 11v3" />
    </Svg>
  )
}

/** Fechar o painel de chat. */
export function IconeFechar(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
    </Svg>
  )
}

/** Nova conversa — a vassoura varrendo a tela para começar de novo. */
export function IconeVassoura(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M9.5 1.5 5 9" />
      <path d="M3 14.5 5 9l4.5 1.7-2.2 3.6z" />
      <path d="M5 9 3 14.5" />
    </Svg>
  )
}

/**
 * Assumir — sai da Mikoshi e opera direto, no terminal que ela já abriu. Um
 * cursor entrando na moldura, não uma mão: é a metáfora de "operar", não de
 * cumprimentar (o antigo 🤝 media a decisão errada — o Jean não cumprimenta
 * a sessão, ele a assume).
 */
export function IconeAssumir(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M1.8 8h7.4" />
      <path d="M6.2 4.8 9.2 8l-3 3.2" />
      <path d="M11 2.5h2.7a.8.8 0 0 1 .8.8v9.4a.8.8 0 0 1-.8.8H11" />
    </Svg>
  )
}

/**
 * Devolver (G.13 §12, docs/G13-PALCO-NO-USO-REAL.md §12) — o inverso de
 * Assumir: mesmo vocabulário (a moldura + a seta), espelhado — a seta SAI
 * da moldura, devolvendo o volante para a arquiteta, em vez de entrar nela.
 */
export function IconeDevolver(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M14.2 8H6.8" />
      <path d="M9.8 4.8 6.8 8l3 3.2" />
      <path d="M5 2.5H2.3a.8.8 0 0 0-.8.8v9.4a.8.8 0 0 0 .8.8H5" />
    </Svg>
  )
}

/** Interromper — o quadrado de parada, sem preenchimento (traço único, como todo ícone daqui). */
export function IconeParar(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <rect x="3.5" y="3.5" width="9" height="9" rx="1" />
    </Svg>
  )
}

/**
 * Baixar — a seta descendo até a bandeja, o ícone universal de download
 * (G.13 §8 fase 2, `VisualizadorDocumento.tsx`). A chave `baixar` do
 * cabeçalho do visualizador de documento é a única que usa este ícone.
 */
export function IconeBaixar(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M8 2v7.6" />
      <path d="M4.8 7 8 10.2 11.2 7" />
      <path d="M2.5 12.5h11" />
    </Svg>
  )
}

/**
 * Anexar — o clipe clássico, um só traço (G.13 §10, `docs/G13-PALCO-NO-USO-REAL.md`
 * §10). A chave fantasma à esquerda do campo, no rodapé do chat: abre a
 * janela de escolher arquivo.
 */
export function IconeAnexar(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M14.29 7.37 8.16 13.5a4 4 0 0 1-5.66-5.66l6.13-6.13a2.67 2.67 0 0 1 3.77 3.77l-6.13 6.13a1.33 1.33 0 0 1-1.89-1.89l5.66-5.65" />
    </Svg>
  )
}

/**
 * G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.1) — a aba LINHA DO TEMPO
 * no trilho recolhido de 44px da dock lateral de atividade: um relógio
 * simples, o mesmo vocabulário do resto do sistema (nunca um ícone de
 * "histórico" com seta circular — é tempo, não desfazer).
 */
export function IconeLinhaDoTempoAba(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4.8V8l2.6 1.6" />
    </Svg>
  )
}

/**
 * G.18 — a aba DOCUMENTOS no trilho recolhido: uma folha com o canto
 * dobrado e duas linhas de texto, o mesmo molde do ícone de documento que
 * `ilha/documentos/IconesDocumento.tsx` já usa para arquivo genérico.
 */
export function IconeDocumentosAba(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M4.5 1.8h4.7l2.3 2.3v10.1h-7z" />
      <path d="M9.2 1.8v2.3h2.3" />
      <path d="M6 8.6h4M6 10.9h4" />
    </Svg>
  )
}

/**
 * G.18 — expandir a dock lateral de atividade (o trilho recolhido vira a
 * coluna de sempre): seta simples apontando para a direita, no rodapé do
 * trilho.
 */
export function IconeExpandirDock(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M6 3.5 10.5 8 6 12.5" />
    </Svg>
  )
}

/**
 * G.18 — recolher a dock lateral de atividade (a coluna expandida volta ao
 * trilho de 44px): o espelho da seta de expandir, no cabeçalho da dock.
 */
export function IconeRecolherDock(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M10 3.5 5.5 8 10 12.5" />
    </Svg>
  )
}

/**
 * G.20 §3 (docs/G20-AJUSTES-DE-INTERFACE.md §3) — copiar: duas fichas
 * sobrepostas, o vocabulário universal de "copiar" — a barra de ações da
 * fala dela (`App.tsx`, `.mk-fala-acoes`).
 */
export function IconeCopiar(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <rect x="5.5" y="5.5" width="8" height="8.5" rx="1.2" />
      <path d="M3.5 10V4.2a1.2 1.2 0 0 1 1.2-1.2h6.3" />
    </Svg>
  )
}

/**
 * G.20 §3 — o feedback de "copiado": o mesmo check de sempre, sozinho (sem
 * círculo em volta — a chave fantasma já dá o contorno).
 */
export function IconeCheck(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M3 8.6 6.2 12 13 4.5" />
    </Svg>
  )
}

/**
 * G.20 §3 — responder: a seta de resposta clássica (curva à esquerda,
 * linha voltando para a direita) — a mesma leitura do `↩` que a ficha e a
 * citação no balão do Jean usam como prefixo textual.
 */
export function IconeResponder(props: Props): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M6.6 4.2 2.5 8l4.1 3.8" />
      <path d="M2.5 8h7a4 4 0 0 1 4 4v1" />
    </Svg>
  )
}
