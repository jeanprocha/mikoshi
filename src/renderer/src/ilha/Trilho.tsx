import ToolCard from '../components/ToolCard'
import { useTransporte } from '../transporte/useTransporte'
import type { EstadoVitrine } from './useVitrine'

type Props = {
  vitrine: EstadoVitrine
}

/**
 * O trilho — a coluna direita do palco, agora só com PENDÊNCIAS. O AGORA e
 * AVISOS viraram abas da dock lateral do próprio card do chat (App.tsx,
 * `PainelAgora.tsx`/`PainelAvisos.tsx`) — mais perto de onde o Jean já está
 * olhando, e sem ocupar uma coluna inteira quando não há nada represado.
 * Por isso a Ilha só monta este componente quando há pendência: sem ele, a
 * grade do palco perde a terceira coluna inteira (`ilha-zona-palco-sem-trilho`
 * em ilha.css) e o chat ocupa a largura.
 */
function Trilho({ vitrine }: Props): React.JSX.Element {
  const transporte = useTransporte()

  return (
    <div className="ilha-trilho">
      <section className="mk-painel ilha-trilho-painel ilha-trilho-pendencias">
        <div className="ilha-trilho-cabecalho">
          <span className="mk-serigrafia ilha-trilho-titulo-laranja">pendências</span>
          <span className="ilha-trilho-selo">
            <span className="mk-led mk-led-laranja" />
            <span className="mk-pin">{vitrine.pendencias.length} esperando você</span>
          </span>
        </div>
        <div className="ilha-trilho-cartoes">
          {vitrine.pendencias.map((p) => (
            <ToolCard
              key={p.request.id}
              request={p.request}
              state={p.estado}
              onRespond={(id, approved) => transporte.respondTool(id, approved)}
            />
          ))}
        </div>
      </section>
    </div>
  )
}

export default Trilho
