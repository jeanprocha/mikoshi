import type { ResumoAtividade } from '../../../shared/types'

type Props = {
  atividade: ResumoAtividade
  /** O mm:ss de `useRelogioDeFase`, chamado uma vez só em `Ilha.tsx` — ver o comentário lá. */
  tempo: string
}

/** Nunca menos de 16 teclas — o resto fica apagado e sem número, convite mudo. */
const TOTAL_TECLAS = 16

/**
 * A fileira de passos (docs/G11-LINHA-DE-PASSOS.md §3, Agente A): a única
 * linha ininterrupta do palco, atravessando o topo inteiro — dezesseis
 * teclas (mais, se a atividade tiver mais fases: `flex: 1 1 0` do `.mk-tecla`
 * deixa a fileira encolher em vez de quebrar linha), a luz-guia pulsando na
 * fase em curso, e o tempo dela num mostrador de sete segmentos. Sem
 * atividade nenhuma, a fileira inteira fica apagada e o mostrador conta o
 * turno aberto (ou fica parado em `--:--`) — nunca um vazio mudo.
 */
function LinhaDePassos({ atividade, tempo }: Props): React.JSX.Element {
  const fases = atividade?.fases ?? []
  const emCurso = fases.some((f) => f.estado === 'em-curso')
  const totalTeclas = Math.max(TOTAL_TECLAS, fases.length)

  return (
    <div className="mk-painel ilha-passos">
      <div className="ilha-passos-cabecalho">
        <div className="ilha-passos-info">
          <span className="mk-serigrafia">
            FASES
            {atividade ? ` · ${atividade.projeto} · ${atividade.titulo}` : ' · nenhuma atividade'}
          </span>
          {atividade?.estado && <span className="mk-pin">{atividade.estado}</span>}
        </div>
        <div className="ilha-passos-tempo">
          <span className="mk-serigrafia">{emCurso ? 'tempo da fase' : 'tempo do turno'}</span>
          <span className="mk-mostrador">{tempo}</span>
        </div>
      </div>

      <div className="ilha-passos-fileira">
        {Array.from({ length: totalTeclas }, (_, i) => {
          const f = fases[i]
          const classe =
            f?.estado === 'ok'
              ? 'mk-tecla-ok'
              : f?.estado === 'em-curso'
                ? 'mk-tecla-curso ilha-passo-pulsar'
                : ''
          const titulo = f
            ? `${f.numero}. ${f.nome}${f.tentativa > 1 ? ` (tentativa ${f.tentativa})` : ''}`
            : undefined
          return (
            <div key={f?.numero ?? `vazia-${i}`} className={`mk-tecla ${classe}`} title={titulo}>
              {f ? `${f.numero}${f.tentativa > 1 ? `·v${f.tentativa}` : ''}` : ''}
            </div>
          )
        })}
      </div>

      <div className="ilha-passos-nomes">
        {Array.from({ length: totalTeclas }, (_, i) => {
          const f = fases[i]
          return (
            <span
              key={f?.numero ?? `vazia-${i}`}
              className={`mk-pin ilha-passos-nome ${f?.estado === 'em-curso' ? 'ilha-passos-nome-curso' : ''}`}
            >
              {f?.nome ?? ''}
            </span>
          )
        })}
      </div>
    </div>
  )
}

export default LinhaDePassos
