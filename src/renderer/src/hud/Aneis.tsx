import { memo } from 'react'
import type { Estado } from './estados'

type Props = {
  estado: Estado
  economico: boolean
  fracaoOrcamento: number
  vendo: boolean
  ouvindo: boolean
  pensando: boolean
  modelo: string
  escutaContinua: boolean
}

const C = 180
const R_EXTERNO = 150
const R_MEDIO = 134
const R_INTERNO = 118

/** "claude-sonnet-5" → "S" — o mesmo glifo do chip do console (App.tsx). */
function glifoModelo(modelo: string): string {
  if (modelo.includes('haiku')) return 'H'
  if (modelo.includes('opus')) return 'O'
  if (modelo.includes('sonnet')) return 'S'
  return '?'
}

function arco(r: number, a0: number, a1: number): string {
  const p0 = [C + r * Math.cos(a0), C + r * Math.sin(a0)]
  const p1 = [C + r * Math.cos(a1), C + r * Math.sin(a1)]
  const grandeArco = a1 - a0 > Math.PI ? 1 : 0
  return `M${p0[0].toFixed(2)} ${p0[1].toFixed(2)} A${r} ${r} 0 ${grandeArco} 1 ${p1[0].toFixed(2)} ${p1[1].toFixed(2)}`
}

/** Coordenadas fixas: calculadas uma vez no módulo, não a cada render. */
const TICKS = Array.from({ length: 48 }, (_, i) => {
  const a = (i / 48) * 2 * Math.PI
  const longo = i % 4 === 0
  const comprimento = longo ? 7 : 3
  return {
    x1: C + (R_EXTERNO + 7) * Math.cos(a),
    y1: C + (R_EXTERNO + 7) * Math.sin(a),
    x2: C + (R_EXTERNO + 7 + comprimento) * Math.cos(a),
    y2: C + (R_EXTERNO + 7 + comprimento) * Math.sin(a),
    opacidade: longo ? 0.7 : 0.35
  }
})

const SEGMENTOS = Array.from({ length: 6 }, (_, i) => {
  const a0 = (i / 6) * 2 * Math.PI + 0.08
  return arco(R_MEDIO, a0, a0 + 0.62)
})

/** Posições dos três ticks de sentido (vendo / ouvindo / pensando). */
const POS_SENTIDOS = [-0.28, 0, 0.28].map((desvio) => ({
  cx: C + 126 * Math.cos(Math.PI / 2 + desvio),
  cy: C + 126 * Math.sin(Math.PI / 2 + desvio)
}))

/**
 * Dado em posição fixa (docs/G1-HUD.md §2.2): o arco externo é o orçamento
 * do mês, os ticks internos são os sentidos, o glifo é o modelo, o ponto é a
 * escuta contínua. A rotação (externo horário, médio anti-horário) não é
 * decoração à toa — a velocidade reflete o quão ocupada ela está agora
 * (ver --hud-fluxo, definido por Hud.tsx a partir do estado).
 */
function Aneis({
  estado,
  economico,
  fracaoOrcamento,
  vendo,
  ouvindo,
  pensando,
  modelo,
  escutaContinua
}: Props): React.JSX.Element {
  const tema =
    estado === 'panico' || estado === 'erro'
      ? 'perigo'
      : estado === 'esperando' || estado === 'lembrete'
        ? 'quente'
        : economico
          ? 'economico'
          : 'normal'

  const fracaoVisivel = Math.min(1, Math.max(0, fracaoOrcamento))
  const corFracao =
    fracaoOrcamento >= 1 ? 'var(--hud-perigo)' : fracaoOrcamento >= 0.8 ? 'var(--hud-quente)' : 'var(--hud-forte)'

  return (
    <svg className={`hud-aneis hud-tema-${tema}`} viewBox="0 0 360 360">
      <g className="hud-anel-externo">
        <circle cx={C} cy={C} r={R_EXTERNO} className="hud-trilho" />
        <path d={arco(R_EXTERNO, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * fracaoVisivel)} className="hud-arco" style={{ stroke: corFracao }} />
        {TICKS.map((t, i) => (
          <line key={i} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} className="hud-tick" opacity={t.opacidade} />
        ))}
      </g>

      <g className="hud-anel-medio">
        {SEGMENTOS.map((d, i) => (
          <path key={i} d={d} className="hud-segmento" />
        ))}
      </g>

      <g className="hud-anel-interno">
        <circle cx={C} cy={C} r={R_INTERNO} className="hud-trilho hud-trilho-pontilhado" />
        <text x={C} y={C - R_INTERNO - 4} textAnchor="middle" className="hud-glifo">
          {glifoModelo(modelo)}
        </text>
        <circle {...POS_SENTIDOS[0]} r={vendo ? 3.2 : 2.2} className="hud-sentido" opacity={vendo ? 1 : 0.22} />
        <circle {...POS_SENTIDOS[1]} r={ouvindo ? 3.2 : 2.2} className="hud-sentido" opacity={ouvindo ? 1 : 0.22} />
        <circle {...POS_SENTIDOS[2]} r={pensando ? 3.2 : 2.2} className="hud-sentido" opacity={pensando ? 1 : 0.22} />
        <circle
          cx={C + 126}
          cy={C}
          r={2.6}
          className={escutaContinua ? 'hud-escuta hud-escuta-ligada' : 'hud-escuta'}
        />
      </g>
    </svg>
  )
}

/** Memo: o overlay só re-renderiza quando um dos dados dos anéis muda de fato. */
export default memo(Aneis)
