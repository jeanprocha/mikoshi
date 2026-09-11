import { categoriaDoDocumento, iconeDaCategoria, ordenarDocumentosDaAtividade } from '../../../../shared/documentos'
import { dataCurta, tamanhoLegivel } from '../vps/formato'
import { IconePorTipo } from './IconesDocumento'
import { useAbrirDocumento } from './useAbrirDocumento'
import { useListaDocumentos } from './useListaDocumentos'

type Props = {
  /** O projeto da atividade selecionada — usado só para casar o evento `atividade` que recarrega a lista (`useListaDocumentos`). */
  apelido: string
  /** O slug da pasta de atividade viva (`useTrabalho.ts#slug`) — `null` até `atividade-doc` responder. */
  slug: string | null
}

/**
 * A aba DOCUMENTO vira lista (G.13 §8, docs/G13-PALCO-NO-USO-REAL.md §8):
 * `/home/jean/atividades/<slug>/`, SPEC/PLAN/histórico primeiro
 * (`ordenarDocumentosDaAtividade`), pastas abrindo "no lugar" com "voltar",
 * clique num arquivo abrindo a aba de documento do card MIKOSHI
 * (`useAbrirDocumento`, via `Ilha.tsx`). Reaproveita a MESMA aparência de
 * linha do explorador da dock (`.mk-espelho-vps-item`, `espelho.css`) — o
 * layout "ícone · nome · tamanho · data" já existia ali, não precisa de um
 * segundo desenho para a mesma ideia.
 */
function ListaDocumentos({ apelido, slug }: Props): React.JSX.Element {
  const lista = useListaDocumentos(apelido, slug)
  const abrir = useAbrirDocumento()

  if (!slug) {
    return <p className="mk-espelho-vazio">nenhuma atividade em andamento neste projeto</p>
  }

  const entradas = lista.entradas ? ordenarDocumentosDaAtividade(lista.entradas) : []

  return (
    <div className="mk-documentos-lista">
      {lista.subcaminho && (
        <button className="mk-chave mk-documentos-lista-voltar" onClick={lista.voltar}>
          ← voltar
        </button>
      )}

      {lista.carregando && <p className="mk-espelho-vazio">carregando…</p>}
      {!lista.carregando && lista.erro && <p className="mk-espelho-erro">{lista.erro}</p>}
      {!lista.carregando && !lista.erro && entradas.length === 0 && (
        <p className="mk-espelho-vazio">pasta vazia</p>
      )}

      {!lista.carregando &&
        !lista.erro &&
        entradas.map((entrada) => {
          const caminhoEntrada = `${lista.caminho}/${entrada.nome}`
          const tipoIcone =
            entrada.tipo === 'pasta' ? 'pasta' : iconeDaCategoria(categoriaDoDocumento(entrada.nome))
          return (
            <button
              key={entrada.nome}
              className="mk-espelho-vps-item"
              onClick={() =>
                entrada.tipo === 'pasta'
                  ? lista.abrirPasta(entrada.nome)
                  : abrir(caminhoEntrada, entrada.nome)
              }
              title={caminhoEntrada}
            >
              <IconePorTipo tipo={tipoIcone} className="mk-espelho-vps-item-icone" />
              <span className="mk-espelho-vps-item-nome">{entrada.nome}</span>
              {entrada.tipo !== 'pasta' && (
                <span className="mk-pin mk-espelho-vps-item-tamanho">
                  {tamanhoLegivel(entrada.tamanho)}
                </span>
              )}
              <span className="mk-pin mk-espelho-vps-item-data">{dataCurta(entrada.modificadoEm)}</span>
            </button>
          )
        })}
    </div>
  )
}

export default ListaDocumentos
