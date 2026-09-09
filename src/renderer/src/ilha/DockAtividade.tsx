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
    <div className="mikoshi-materializar ilha-dock">
      <h2 className="mikoshi-mono ilha-dock-titulo">ATIVIDADE</h2>

      <div className="ilha-dock-secao">
        <p className="ilha-dock-nome">{atividade.titulo}</p>
        <p className="mikoshi-mono ilha-dock-estado">
          [{atividade.projeto}] · {atividade.estado}
        </p>
        {atividade.ambiente && (
          <p className="mikoshi-mono ilha-dock-estado">
            ambiente: {atividade.ambiente}
            {atividade.branch ? ` · branch: ${atividade.branch}` : ' · branch ainda não criada'}
          </p>
        )}
      </div>

      <div className="ilha-dock-secao">
        <h3 className="mikoshi-mono ilha-dock-secao-titulo">FASES</h3>
        <div className="ilha-dock-fases">
          {atividade.fases.map((f) => (
            <div key={f.numero} className="ilha-dock-fase-linha">
              <span
                className={`mikoshi-mono ilha-fase ${
                  f.estado === 'ok'
                    ? 'ilha-fase-ok'
                    : f.estado === 'em-curso'
                      ? 'ilha-fase-curso'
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
          <h3 className="mikoshi-mono ilha-dock-secao-titulo">FASE {emCurso.numero} · INSTRUÇÃO</h3>
          <p className="ilha-dock-instrucao">{emCurso.instrucao}</p>
        </div>
      )}

      {rodando && (
        <button className="ilha-dock-interromper" onClick={onInterromper}>
          ⏹ interromper trabalho
        </button>
      )}
    </div>
  )
}

export default DockAtividade
