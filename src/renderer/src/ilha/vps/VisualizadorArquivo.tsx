import Markdown from '../../components/Markdown'
import type { EstadoLeituraArquivo } from './useVps'
import { nomeBase, tamanhoLegivel } from './formato'

type Props = {
  caminho: string
  arquivo: EstadoLeituraArquivo | null
  carregando: boolean
  onVoltar: () => void
}

/** `.md` (qualquer caixa) renderiza como prosa; o resto é código, sempre mono. */
function ehMarkdown(caminho: string): boolean {
  return /\.mdx?$/i.test(caminho)
}

/**
 * O visualizador da aba VPS (G.13, docs/G13-PALCO-NO-USO-REAL.md item 9) —
 * dentro do próprio painel, sem editor: `.md` vira prosa (`Markdown`, o mesmo
 * componente do resto do palco); qualquer outro texto vira código em mono com
 * número de linha, rolando na horizontal por dentro da própria caixa — a
 * coluna de 380px do espelho nunca precisa rolar de lado por causa disto.
 */
function VisualizadorArquivo({ caminho, arquivo, carregando, onVoltar }: Props): React.JSX.Element {
  const linhas = arquivo?.conteudo != null ? arquivo.conteudo.split('\n') : null

  return (
    <div className="mk-espelho-vps-arquivo">
      <div className="mk-espelho-vps-arquivo-cabecalho">
        <button className="mk-chave" onClick={onVoltar}>
          ← voltar à pasta
        </button>
        <span className="mk-pin mk-espelho-vps-arquivo-nome" title={caminho}>
          {nomeBase(caminho)}
        </span>
      </div>

      <div className="mk-espelho-vps-arquivo-corpo">
        {carregando && !arquivo && <p className="mk-espelho-vazio">abrindo…</p>}

        {arquivo?.erro && <p className="mk-espelho-erro">{arquivo.erro}</p>}

        {arquivo && !arquivo.erro && arquivo.binario && (
          <p className="mk-espelho-vazio">arquivo binário, não dá para mostrar aqui</p>
        )}

        {arquivo && !arquivo.erro && !arquivo.binario && linhas && (
          <>
            {arquivo.truncado && (
              <p className="mk-espelho-vps-aviso">
                arquivo maior que {tamanhoLegivel(512 * 1024)} — só os primeiros{' '}
                {tamanhoLegivel(512 * 1024)} estão aqui.
              </p>
            )}
            {ehMarkdown(caminho) ? (
              <Markdown text={arquivo.conteudo ?? ''} />
            ) : (
              <div className="mk-espelho-vps-codigo-rolagem">
                <div className="mk-espelho-vps-codigo">
                  {linhas.map((linha, i) => (
                    <div className="mk-espelho-vps-codigo-linha" key={i}>
                      <span className="mk-espelho-vps-codigo-num">{i + 1}</span>
                      <span className="mk-espelho-vps-codigo-texto">
                        {linha.length ? linha : ' '}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

export default VisualizadorArquivo
