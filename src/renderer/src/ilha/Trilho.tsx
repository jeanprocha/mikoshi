import ToolCard from '../components/ToolCard'
import { useTransporte } from '../transporte/useTransporte'
import type { EstadoVitrine } from './useVitrine'

type Props = {
  vitrine: EstadoVitrine
  /** G.14 onda 2, achado #52 (docs/G14-AUDITORIA.md): a alça que redimensiona
   * o trilho — construída por `Ilha.tsx` (só ela tem o `usePalcoRedimensionavel`)
   * e só encaixada aqui, para o Trilho continuar sem saber nada de
   * `localStorage`/arrasto. `.ilha-trilho` já é `position: relative`
   * (ilha.css) — a alça (absoluta) encontra a borda esquerda sozinha. */
  alca?: React.ReactNode
}

/**
 * O trilho — a coluna direita do palco, agora só com PENDÊNCIAS. O AGORA e
 * AVISOS viraram abas da dock lateral do próprio card do chat (App.tsx,
 * `PainelAgora.tsx`/`PainelAvisos.tsx`) — mais perto de onde o Jean já está
 * olhando, e sem ocupar uma coluna inteira quando não há nada represado.
 * Por isso a Ilha só monta este componente quando há pendência: sem ele, a
 * área "trilho" nem entra em `gradePalco` (Ilha.tsx, G.13 §6) e o chat
 * ocupa a largura.
 */
function Trilho({ vitrine, alca }: Props): React.JSX.Element {
  const transporte = useTransporte()

  return (
    <div className="ilha-trilho">
      {alca}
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
