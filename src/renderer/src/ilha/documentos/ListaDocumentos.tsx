import type { EntradaVps } from '../../../../shared/types'
import {
  categoriaDoDocumento,
  iconeDaCategoria,
  ordenarDocumentosDaAtividade,
  tipoDeVersaoDoDocumento
} from '../../../../shared/documentos'
import { dataCurta, tamanhoLegivel } from '../vps/formato'
import { useQuantidadeDeVersoesConhecida } from './cacheVersoes'
import { IconePorTipo } from './IconesDocumento'
import { useAbrirDocumento } from './useAbrirDocumento'
import { useListaDocumentos } from './useListaDocumentos'

type Props = {
  /** O projeto da atividade selecionada — usado só para casar o evento `atividade` que recarrega a lista (`useListaDocumentos`). */
  apelido: string
  /** O slug da pasta — viva (`useTrabalho.ts#slug`, `null` até `atividade-doc` responder) ou do backlog (sempre conhecido de cara, `ItemDoBacklog.slug`). */
  slug: string | null
  /** G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.3): a raiz muda de pasta pela origem — `/home/jean/atividades/<slug>` (viva, o padrão) ou `/home/jean/backlog/<slug>`. */
  origem?: 'viva' | 'backlog'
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
function ListaDocumentos({ apelido, slug, origem = 'viva' }: Props): React.JSX.Element {
  const lista = useListaDocumentos(apelido, slug, origem)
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
        entradas.map((entrada) => (
          <LinhaDocumento
            key={entrada.nome}
            caminhoPasta={lista.caminho ?? ''}
            entrada={entrada}
            onAbrirPasta={lista.abrirPasta}
            onAbrirArquivo={abrir}
          />
        ))}
    </div>
  )
}

type PropsLinha = {
  caminhoPasta: string
  entrada: EntradaVps
  onAbrirPasta: (nome: string) => void
  onAbrirArquivo: (caminho: string, nome: string) => void
}

/**
 * Uma linha da lista — extraída à parte só porque precisa de um Hook
 * (`useQuantidadeDeVersoesConhecida`) por entrada; chamar Hooks dentro do
 * `.map` de `ListaDocumentos` violaria a regra dos Hooks (a lista de
 * entradas pode mudar de tamanho a qualquer recarregamento).
 *
 * G.17 §C (docs/G17-DECISOES-NA-CONVERSA.md §C): "a linha de PLAN.md/SPEC.md
 * mostra `· N versões` em pin quando N > 1" — mas só depois de o documento
 * já ter sido aberto uma vez nesta sessão (`cacheVersoes.ts`; ler o arquivo
 * aqui só para contar seria uma leitura de VPS a mais por linha da lista,
 * sempre, mesmo sem o Jean nunca abrir nada — caro demais para o que a lista
 * quer ser: uma listagem rápida, não uma segunda leitura de cada arquivo).
 */
function LinhaDocumento({
  caminhoPasta,
  entrada,
  onAbrirPasta,
  onAbrirArquivo
}: PropsLinha): React.JSX.Element {
  const caminhoEntrada = `${caminhoPasta}/${entrada.nome}`
  const tipoIcone =
    entrada.tipo === 'pasta' ? 'pasta' : iconeDaCategoria(categoriaDoDocumento(entrada.nome))
  const tipoVersao = entrada.tipo === 'pasta' ? null : tipoDeVersaoDoDocumento(entrada.nome)
  const quantidadeDeVersoes = useQuantidadeDeVersoesConhecida(tipoVersao ? caminhoEntrada : '')

  return (
    <button
      className="mk-espelho-vps-item"
      onClick={() =>
        entrada.tipo === 'pasta' ? onAbrirPasta(entrada.nome) : onAbrirArquivo(caminhoEntrada, entrada.nome)
      }
      title={caminhoEntrada}
    >
      <IconePorTipo tipo={tipoIcone} className="mk-espelho-vps-item-icone" />
      <span className="mk-espelho-vps-item-nome">{entrada.nome}</span>
      {tipoVersao && quantidadeDeVersoes != null && quantidadeDeVersoes > 1 && (
        <span className="mk-pin mk-documentos-lista-versoes">· {quantidadeDeVersoes} versões</span>
      )}
      {entrada.tipo !== 'pasta' && (
        <span className="mk-pin mk-espelho-vps-item-tamanho">{tamanhoLegivel(entrada.tamanho)}</span>
      )}
      <span className="mk-pin mk-espelho-vps-item-data">{dataCurta(entrada.modificadoEm)}</span>
    </button>
  )
}

export default ListaDocumentos
