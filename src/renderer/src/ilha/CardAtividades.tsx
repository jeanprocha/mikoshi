import type { ResumoAtividade } from '../../../shared/types'
import TrilhaDeFases from './TrilhaDeFases'
import { rotuloEtapa } from './etapas'
import { IconeAssumir } from '../components/Icones'

type Atividade = NonNullable<ResumoAtividade>

type Props = {
  atividades: Atividade[]
  /** O `projeto` da linha selecionada — `null` é o padrão: "nenhuma vem selecionada sozinha" (G.13 §6). */
  selecionada: string | null
  onSelecionar: (projeto: string) => void
  /** "assumir" (docs/G7.8-PALCO.md §7.8.6): fecha o palco e abre o terminal — decisão de fora (`Ilha.tsx`), este card só avisa qual projeto. */
  onAssumir: (projeto: string) => void
}

/**
 * O card FASES virou o card das atividades (G.13 §6,
 * docs/G13-PALCO-NO-USO-REAL.md §6), e ganhou a versão minimalista da G.14
 * §3 (docs/G14-REVISAO-DO-FRONTEND.md §3 "O card FASES, minimalista"): um
 * cabeçalho SÓ (`FASES · N em andamento` + `assumir`, quando há seleção — o
 * segundo cabeçalho serigrafado que a fileira desenhava sozinha,
 * `FASES · <projeto> · <título>`, G14-AUDITORIA #58, some), uma linha por
 * atividade mais leve (sem fundo/borda de tecla — só LED, pin do projeto,
 * título e etapa; a selecionada ganha o filete ciano à esquerda), e a
 * trilha de pontos da atividade selecionada (`TrilhaDeFases.tsx`, ex-
 * `LinhaDePassos.tsx`) em vez da fileira de dezesseis teclas antiga.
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
      <div className="ilha-atividades-cabecalho">
        <span className="mk-serigrafia">FASES · {contagem}</span>
        {atividadeSelecionada && (
          <button
            className="mk-chave ilha-atividades-assumir"
            onClick={() => onAssumir(atividadeSelecionada.projeto)}
            title="Fecha o palco e abre o terminal retomando a mesma sessão — a partir daqui, você opera."
          >
            <IconeAssumir /> assumir
          </button>
        )}
      </div>

      <div className="ilha-atividades-lista">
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

      {atividadeSelecionada && <TrilhaDeFases atividade={atividadeSelecionada} />}
    </div>
  )
}

export default CardAtividades
