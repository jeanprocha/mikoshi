import { interpretarCsv } from '../../../../../shared/documentos'

/**
 * `csv`: tabela com cabeçalho fixo, teto de linhas e aviso de "mostrando N
 * de M" (item 6 do plano, §8) — `interpretarCsv` (`shared/documentos.ts`) já
 * decide delimitador (`,`/`;`) e teto; este componente só desenha.
 */
function DocCsv({ texto }: { texto: string }): React.JSX.Element {
  const tabela = interpretarCsv(texto)

  return (
    <div className="mk-documento-csv-envolucro">
      {tabela.truncado && (
        <p className="mk-pin mk-documento-csv-aviso">
          mostrando {tabela.linhas.length} de {tabela.totalLinhas} linhas
        </p>
      )}
      <div className="mk-documento-csv-rolagem">
        <table className="mk-documento-csv">
          <thead>
            <tr>
              {tabela.cabecalho.map((celula, i) => (
                <th key={i}>{celula}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tabela.linhas.map((linha, i) => (
              <tr key={i}>
                {linha.map((celula, j) => (
                  <td key={j}>{celula}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export default DocCsv
