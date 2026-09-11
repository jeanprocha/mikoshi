import { useEffect } from 'react'
import type { ResumoAtividade } from '../../../shared/types'

type Props = {
  atividade: NonNullable<ResumoAtividade>
  rodando: boolean
  onInterromper: () => void
}

/**
 * A dock de atividade (docs/G7.8-PALCO.md §7.8.5): título, estado, o
 * checklist de fases e a instrução da que está em curso — a mesma
 * linguagem de pastilhas já usada na vitrine, só que com espaço para o
 * detalhe. A única ação é interromper: leitura em tudo o mais.
 */
function DockAtividade({ atividade, rodando, onInterromper }: Props): React.JSX.Element {
  const emCurso = atividade.fases.find((f) => f.estado === 'em-curso')

  // Migalha para o log — ver Ilha.tsx.
  useEffect(() => {
    console.info(
      `[obs] dock:projeto=${atividade.projeto} estado=${atividade.estado} fases=${atividade.fases.length} emCurso=${emCurso?.numero ?? '-'}`
    )
  }, [atividade.projeto, atividade.estado, atividade.fases.length, emCurso?.numero])

  return (
    <div className="mikoshi-materializar mk-painel ilha-dock">
      <h2 className="mk-serigrafia ilha-dock-titulo">ATIVIDADE</h2>

      <div className="ilha-dock-secao">
        <p className="ilha-dock-nome">{atividade.titulo}</p>
        <p className="mk-pin">
          [{atividade.projeto}] · {atividade.estado}
        </p>
        {atividade.ambiente && (
          <p className="mk-pin">
            ambiente: {atividade.ambiente}
            {atividade.branch ? ` · branch: ${atividade.branch}` : ' · branch ainda não criada'}
          </p>
        )}
      </div>

      <div className="ilha-dock-secao">
        <h3 className="mk-serigrafia ilha-dock-secao-titulo">FASES</h3>
        <div className="ilha-dock-fases">
          {atividade.fases.map((f) => (
            <div key={f.numero} className="ilha-dock-fase-linha">
              <span
                className={`mk-tecla ilha-dock-fase-tecla ${
                  f.estado === 'ok'
                    ? 'mk-tecla-ok'
                    : f.estado === 'em-curso'
                      ? 'mk-tecla-curso ilha-passo-pulsar'
                      : ''
                }`}
              >
                {f.numero}
                {f.tentativa > 1 ? `·v${f.tentativa}` : ''}
              </span>
              <span className="ilha-dock-fase-nome">{f.nome}</span>
            </div>
          ))}
        </div>
      </div>

      {emCurso?.instrucao && (
        <div className="ilha-dock-secao">
          <h3 className="mk-serigrafia ilha-dock-secao-titulo">FASE {emCurso.numero} · INSTRUÇÃO</h3>
          <p className="ilha-dock-instrucao">{emCurso.instrucao}</p>
        </div>
      )}

      {/* G.14 onda 1, achado #48: sem title — mesma consequência do
          "interromper" de O AGORA (PainelAgora.tsx), aqui na mesa. */}
      {rodando && (
        <button
          className="mk-chave mk-chave-perigo ilha-dock-interromper"
          onClick={onInterromper}
          title="Interrompe o trabalho em andamento — o que ela já fez fica, o resto para agora"
        >
          interromper trabalho
        </button>
      )}
    </div>
  )
}

export default DockAtividade
