import type { ResumoAtividade } from '../../../shared/types'
import LinhaDePassos from './LinhaDePassos'
import { rotuloEtapa } from './etapas'

type Atividade = NonNullable<ResumoAtividade>

type Props = {
  atividades: Atividade[]
  /** O `projeto` da linha selecionada — `null` é o padrão: "nenhuma vem selecionada sozinha" (G.13 §6). */
  selecionada: string | null
  onSelecionar: (projeto: string) => void
  /** "assumir" (docs/G7.8-PALCO.md §7.8.6): fecha o palco e abre o terminal — decisão de fora (`Ilha.tsx`), este card só avisa qual projeto. G.13 §9: a chave em si mora agora no cabeçalho de `LinhaDePassos`, no lugar do mostrador de tempo. */
  onAssumir: (projeto: string) => void
}

/**
 * O card FASES virou o card das atividades (G.13 §6,
 * docs/G13-PALCO-NO-USO-REAL.md §6): recolhido (o padrão) é só a contagem e
 * uma linha por atividade em andamento — projeto, título, etapa em
 * linguagem humana (`rotuloEtapa`), com o LED dizendo se espera o Jean
 * (laranja, `aguardando-ok`) ou está em trabalho (dourado, `spec`/
 * `executando`). Selecionar uma linha expande a fileira de etapas+fases
 * DELA (`LinhaDePassos`, reaproveitada do card antigo) com a lista ainda no
 * topo, a linha selecionada destacada; clicar de novo recolhe — isso é
 * decidido por quem chama (`Ilha.tsx`, onde vive o estado da seleção).
 */
function CardAtividades({ atividades, selecionada, onSelecionar, onAssumir }: Props): React.JSX.Element {
  const atividadeSelecionada = atividades.find((a) => a.projeto === selecionada) ?? null

  const contagem =
    atividades.length === 1
      ? '1 atividade em andamento'
      : `${atividades.length} atividades em andamento`

  return (
    <div
      className={`mk-painel ilha-atividades ${atividadeSelecionada ? 'ilha-atividades-expandida' : ''}`}
    >
      <div className="ilha-atividades-lista">
        <span className="mk-serigrafia ilha-atividades-contagem">FASES · {contagem}</span>
        {atividades.map((a) => {
          const ativa = a.projeto === selecionada
          return (
            <button
              key={a.projeto}
              className={`ilha-atividades-linha ${ativa ? 'ilha-atividades-linha-ativa' : ''}`}
              onClick={() => onSelecionar(a.projeto)}
              title={`${a.projeto} · ${a.titulo} · ${rotuloEtapa(a)}`}
            >
              <span
                className={`mk-led ${a.estado === 'aguardando-ok' ? 'mk-led-laranja' : 'mk-led-dourado'}`}
              />
              <span className="mk-pin ilha-atividades-projeto">{a.projeto}</span>
              <span className="ilha-atividades-titulo">{a.titulo}</span>
              <span className="mk-pin ilha-atividades-etapa">{rotuloEtapa(a)}</span>
            </button>
          )
        })}
      </div>

      {atividadeSelecionada && (
        <LinhaDePassos
          atividade={atividadeSelecionada}
          onAssumir={() => onAssumir(atividadeSelecionada.projeto)}
        />
      )}
    </div>
  )
}

export default CardAtividades
