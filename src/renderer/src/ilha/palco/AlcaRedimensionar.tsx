import { useRef } from 'react'
import type { CampoPalco } from './tamanhos'

type Props = {
  /** `'x'` para larguras (esquerda/trilho/dock), `'y'` para a altura da
   * cabine — decide `aria-orientation`, o cursor e que coordenada do
   * ponteiro entra na conta. */
  eixo: 'x' | 'y'
  /** Só para `title`/leitor de tela — "esquerda", "trilho", etc. */
  rotulo: string
  campo: CampoPalco
  /** Arrastar no sentido POSITIVO do eixo (direita/baixo) aumenta o valor
   * quando `1`; diminui quando `-1` (a alça do trilho e a da dock ficam do
   * lado de fora da coluna que elas alargam — arrastar para a ESQUERDA é
   * que aumenta). */
  sinal: 1 | -1
  /** Medido no instante do `pointerdown`, não guardado em estado — evita
   * basear o arrasto inteiro num valor de um render já atrasado, e é o
   * único jeito de saber a altura "natural" da cabine quando `cabine` ainda
   * é `null` (proporção da imagem, sem número persistido). */
  obterBase: () => number
  aoArrastar: (campo: CampoPalco, valorBrutoPx: number) => void
  aoSoltar: (campo: CampoPalco) => void
  aoRedefinir: (campo: CampoPalco) => void
  arrastando: boolean
  className: string
}

/**
 * G.14 onda 2, achados #51/#52 (docs/G14-AUDITORIA.md;
 * docs/G14-REVISAO-DO-FRONTEND.md §2 item 2): a alça de redimensionar — um
 * componente só, usado três vezes por `Ilha.tsx` (esquerda↔chat,
 * chat↔trilho, cabine↔espelho) e uma vez por `App.tsx` (borda da dock).
 * `role="separator"` + `aria-orientation` pela régua de acessibilidade;
 * `setPointerCapture` no PRÓPRIO elemento — os `pointermove`/`pointerup`
 * continuam chegando aqui mesmo com o ponteiro fora da faixa de 6px durante
 * um arrasto rápido, sem precisar de um listener em `window` (que vazaria se
 * o componente desmontasse no meio do arrasto). `touch-action: none` (CSS,
 * `ilha.css`/`main.css`) evita o gesto de rolar a página no toque enquanto
 * arrasta. Duplo clique volta ao padrão do campo (`aoRedefinir`).
 */
function AlcaRedimensionar({
  eixo,
  rotulo,
  campo,
  sinal,
  obterBase,
  aoArrastar,
  aoSoltar,
  aoRedefinir,
  arrastando,
  className
}: Props): React.JSX.Element {
  // Só para não recriar a função a cada `pointermove` — os listeners
  // presos ao elemento (abaixo) fecham sobre `baseRef`/`origemRef`, não
  // sobre um estado React (que exigiria remontar o listener a cada frame).
  const baseRef = useRef(0)
  const origemRef = useRef(0)

  function aoPressionar(e: React.PointerEvent<HTMLDivElement>): void {
    if (e.button !== 0) return
    e.preventDefault()
    const alvo = e.currentTarget
    alvo.setPointerCapture(e.pointerId)
    baseRef.current = obterBase()
    origemRef.current = eixo === 'x' ? e.clientX : e.clientY
    document.body.classList.add('mikoshi-arrastando-palco')

    function mover(ev: PointerEvent): void {
      const atual = eixo === 'x' ? ev.clientX : ev.clientY
      aoArrastar(campo, baseRef.current + (atual - origemRef.current) * sinal)
    }
    function soltar(ev: PointerEvent): void {
      alvo.releasePointerCapture(ev.pointerId)
      alvo.removeEventListener('pointermove', mover)
      alvo.removeEventListener('pointerup', soltar)
      alvo.removeEventListener('pointercancel', soltar)
      document.body.classList.remove('mikoshi-arrastando-palco')
      aoSoltar(campo)
    }
    alvo.addEventListener('pointermove', mover)
    alvo.addEventListener('pointerup', soltar)
    alvo.addEventListener('pointercancel', soltar)
  }

  return (
    <div
      role="separator"
      aria-orientation={eixo === 'x' ? 'vertical' : 'horizontal'}
      title={`arrastar para redimensionar — ${rotulo} (duplo clique volta ao padrão)`}
      className={[
        'ilha-alca',
        eixo === 'x' ? 'ilha-alca-x' : 'ilha-alca-y',
        arrastando ? 'ilha-alca-arrastando' : '',
        className
      ]
        .filter(Boolean)
        .join(' ')}
      onPointerDown={aoPressionar}
      onDoubleClick={() => aoRedefinir(campo)}
    />
  )
}

export default AlcaRedimensionar
