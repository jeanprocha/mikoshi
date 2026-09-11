import type { ResumoAtividade } from '../../../shared/types'
import LinhaDePassos from './LinhaDePassos'
import { rotuloEtapa } from './etapas'
import { IconeAssumir } from '../components/Icones'

type Atividade = NonNullable<ResumoAtividade>

type Props = {
  atividades: Atividade[]
  /** O `projeto` da linha selecionada — `null` é o padrão: "nenhuma vem selecionada sozinha" (G.13 §6). */
  selecionada: string | null
  onSelecionar: (projeto: string) => void
  /**
   * A atividade que o relógio (`useRelogioDeFase`, chamado uma vez em
   * `Ilha.tsx`) está cronometrando agora — o mesmo evento `atividade` único,
   * a última anunciada. Só quando é a MESMA da selecionada o mostrador de
   * tempo aparece; senão `LinhaDePassos` esconde o bloco inteiro.
   */
  atividadeDoRelogio: ResumoAtividade
  tempo: string
  /** "assumir" (docs/G7.8-PALCO.md §7.8.6): fecha o palco e abre o terminal — decisão de fora (`Ilha.tsx`), este card só avisa qual projeto. */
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
function CardAtividades({
  atividades,
  selecionada,
  onSelecionar,
  atividadeDoRelogio,
  tempo,
  onAssumir
}: Props): React.JSX.Element {
  const atividadeSelecionada = atividades.find((a) => a.projeto === selecionada) ?? null
  // Chave por projeto+título (`ResumoAtividade` não tem id melhor) — é a
  // mesma atividade que `useRelogioDeFase` está contando só quando os dois
  // batem.
  const mostrarTempo =
    atividadeSelecionada != null &&
    atividadeDoRelogio != null &&
    atividadeDoRelogio.projeto === atividadeSelecionada.projeto &&
    atividadeDoRelogio.titulo === atividadeSelecionada.titulo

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
        <>
          <LinhaDePassos atividade={atividadeSelecionada} tempo={tempo} mostrarTempo={mostrarTempo} />
          <button
            className="mk-chave ilha-atividades-assumir"
            onClick={() => onAssumir(atividadeSelecionada.projeto)}
            title="Fecha o palco e abre o terminal retomando a mesma sessão — a partir daqui, você opera."
          >
            <IconeAssumir /> assumir
          </button>
        </>
      )}
    </div>
  )
}

export default CardAtividades
