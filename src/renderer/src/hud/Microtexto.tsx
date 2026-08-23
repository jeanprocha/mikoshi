import type { MicroTexto } from './estados'

type Props = { valor: MicroTexto | null }

/**
 * Tipografia mono condensada, minúscula, só quando significa algo
 * (docs/G1-HUD.md §2.3) — nunca texto à toa.
 */
export default function Microtexto({ valor }: Props): React.JSX.Element {
  return (
    <div className={`hud-microtexto ${valor ? 'hud-microtexto-visivel' : ''}`}>
      {valor?.rotulo && <small>{valor.rotulo}</small>}
      {valor?.texto}
    </div>
  )
}
