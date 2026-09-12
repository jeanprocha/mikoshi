import { useEffect, useMemo, useState } from 'react'
import Markdown from '../../../components/Markdown'
import { tipoDeVersaoDoDocumento, versoesDoDocumento, type VersaoDoDocumento } from '../../../../../shared/documentos'
import { registrarQuantidadeDeVersoes } from '../cacheVersoes'

type Props = {
  texto: string
  /** O nome do arquivo (`"PLAN.md"`, `"SPEC.md"`, ...) — só para achar o tipo de versão (G.17 §C); qualquer outro nome não ganha seletor. */
  nome: string
  /** O caminho da aba, para registrar em `cacheVersoes.ts` quantas versões este documento tem — `ListaDocumentos` lê de lá para mostrar "· N versões" sem precisar ler o arquivo de novo. */
  caminho: string
}

/**
 * G.17 §C (docs/G17-DECISOES-NA-CONVERSA.md §C) — "PLAN.md ganha um
 * seletor de versões". `versoesDoDocumento` (`shared/documentos.ts`) já
 * separa o markdown em fatias; aqui só a UI: um seletor de chaves pequenas
 * no topo do documento (a ativa marcada como aba, `.mk-aba-ativa` — mesmo
 * vocabulário do resto do sistema) e o corpo mostrando só a fatia da versão
 * escolhida. Some por completo quando o arquivo não é PLAN/SPEC ou tem uma
 * versão só — não vale a pena mostrar um seletor de uma chave.
 *
 * `markdown` (`Markdown.tsx`) continua o mesmo desenho das respostas dela
 * (item 6 do plano §8), numa coluna legível (`max-w-3xl`, DESIGN.md
 * "Layout"). "Sem carregar imagens remotas" já é garantido pelo CSP do app
 * inteiro (`img-src 'self' data:`, `src/renderer/index.html`) — um
 * `![](https://...)` no markdown baixado da VPS simplesmente não carrega,
 * sem precisar de tratamento extra aqui.
 */
function DocMarkdown({ texto, nome, caminho }: Props): React.JSX.Element {
  const tipo = tipoDeVersaoDoDocumento(nome)
  const versoes = useMemo(() => (tipo ? versoesDoDocumento(texto, tipo) : null), [texto, tipo])

  // O padrão da tela é "atual" (item §C) — sempre o último da lista, porque
  // `versoesDoDocumento` sempre acrescenta "atual" por último. `chaveAtiva`
  // guarda `rotulo·hora` (`chaveDaVersao`, abaixo) — o `rotulo` sozinho não
  // é único (quatro "+fase" do mesmo PLAN.md real, G.17 §C).
  const [chaveAtiva, setChaveAtiva] = useState<string | null>(null)
  const ativa: VersaoDoDocumento | null =
    versoes == null
      ? null
      : (versoes.find((v) => chaveDaVersao(v) === chaveAtiva) ?? versoes[versoes.length - 1])

  // Documento novo (trocou de aba, ou o mesmo caminho recarregado por
  // "atualizar") — volta para "atual"; uma versão escolhida de outro
  // arquivo/outra leitura não faz sentido sobreviver.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset de UI amarrado a props novas (`caminho`/`texto`), mesmo padrão de `VisualizadorDocumento.tsx#pedir`.
    setChaveAtiva(null)
  }, [caminho])

  // G.17 §C: "a lista mostra `· N versões` só depois de o documento ter
  // sido aberto uma vez" — este é o único lugar que roda
  // `versoesDoDocumento` de verdade, então é aqui que o contador nasce.
  useEffect(() => {
    if (versoes) registrarQuantidadeDeVersoes(caminho, versoes.length)
  }, [caminho, versoes])

  const mostrarSeletor = versoes != null && versoes.length > 1
  const textoMostrado =
    ativa == null || ativa.rotulo === 'atual' ? texto : texto.slice(ativa.inicio, ativa.fim)

  return (
    <div className="mk-documento-prosa-envolucro">
      {mostrarSeletor && (
        <div className="mk-documento-versoes" role="tablist" aria-label="versões do documento">
          {versoes.map((v) => {
            const chave = chaveDaVersao(v)
            const ehAtiva = ativa != null && chaveDaVersao(ativa) === chave
            return (
              <button
                key={chave}
                type="button"
                role="tab"
                aria-selected={ehAtiva}
                className={`mk-chave mk-documento-versao ${ehAtiva ? 'mk-aba-ativa' : ''}`}
                title={v.hora ? `${v.rotulo} · ${v.hora}` : v.rotulo}
                onClick={() => setChaveAtiva(chave)}
              >
                {v.rotulo}
                {v.hora ? ` ${v.hora}` : ''}
              </button>
            )
          })}
        </div>
      )}
      <div className="mk-documento-prosa">
        <Markdown text={textoMostrado} />
      </div>
    </div>
  )
}

/** Uma versão sozinha não tem um id único no `rotulo` (quatro "+fase" do mesmo PLAN.md real, G.17 §C) — a combinação `rotulo·hora` é única o bastante para servir de `key`/estado ativo sem precisar de um índice separado. */
function chaveDaVersao(v: VersaoDoDocumento): string {
  return `${v.rotulo}·${v.hora ?? ''}`
}

export default DocMarkdown
