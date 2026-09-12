import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import type { CategoriaDocumento } from '../../../../shared/documentos'
import { categoriaDoDocumento } from '../../../../shared/documentos'
import { IconeBaixar } from '../../components/Icones'
import { useTransporte } from '../../transporte/useTransporte'
import { tamanhoLegivel } from '../vps/formato'
import { base64ParaBytes, base64ParaTexto } from './decodificar'
import { usePlano } from '../plano/usePlano'
import { gatePorCaminho } from '../plano/gatePorCaminho'
import BarraDecisaoPlano from '../plano/BarraDecisaoPlano'
import DocMarkdown from './visualizadores/DocMarkdown'
import DocTexto from './visualizadores/DocTexto'
import DocJson from './visualizadores/DocJson'
import DocCsv from './visualizadores/DocCsv'
import DocImagem from './visualizadores/DocImagem'
import DocSvg from './visualizadores/DocSvg'
import DocOutro from './visualizadores/DocOutro'
import './documentos.css'

// `React.lazy`: pdf.js e mammoth+DOMPurify só entram no bundle quando o
// Jean abre de verdade um `.pdf`/`.docx` — o resto do palco (chat, DOCUMENTO
// como lista, os outros visualizadores) não paga o custo de carregar as
// duas bibliotecas mais pesadas do projeto à toa.
const DocPdf = lazy(() => import('./visualizadores/DocPdf'))
const DocDocx = lazy(() => import('./visualizadores/DocDocx'))

type Props = {
  caminho: string
  nome: string
}

type EstadoLeitura = { tamanho: number; base64: string | null; erro?: string }

/**
 * G.13 §8 fase 2 — o estado do download, todo dirigido por evento
 * (`vps-download`), nunca setado otimista no clique: o dublê da captura
 * headless (`scripts/captura/duble-preload.js`) responde `'baixando'` e só
 * depois `'concluido'`, e a UI precisa reagir a ESSA sequência, não a uma
 * suposição local — é o mesmo motivo do `estado`/`carregando` de leitura,
 * acima, que também só mudam quando o evento chega.
 */
type EstadoDownload =
  | { fase: 'ocioso' }
  | { fase: 'baixando' }
  | { fase: 'concluido'; destino: string }
  | { fase: 'erro'; mensagem: string }

function ConteudoPorCategoria({
  categoria,
  nome,
  caminho,
  tamanho,
  base64
}: {
  categoria: CategoriaDocumento
  nome: string
  /** G.17 §C — só o `markdown` usa: é a chave do cache de versões (`cacheVersoes.ts`) e o reset do seletor ao trocar de aba. */
  caminho: string
  tamanho: number
  base64: string
}): React.JSX.Element {
  switch (categoria) {
    case 'markdown':
      return <DocMarkdown texto={base64ParaTexto(base64)} nome={nome} caminho={caminho} />
    case 'texto':
    case 'codigo':
    case 'html':
      return <DocTexto texto={base64ParaTexto(base64)} />
    case 'json':
      return <DocJson texto={base64ParaTexto(base64)} />
    case 'csv':
      return <DocCsv texto={base64ParaTexto(base64)} />
    case 'imagem':
      return <DocImagem base64={base64} nome={nome} />
    case 'svg':
      return <DocSvg base64={base64} />
    case 'pdf':
      return (
        <Suspense fallback={<p className="mk-espelho-vazio">abrindo PDF…</p>}>
          <DocPdf bytes={base64ParaBytes(base64)} />
        </Suspense>
      )
    case 'docx':
      return (
        <Suspense fallback={<p className="mk-espelho-vazio">convertendo docx…</p>}>
          <DocDocx bytes={base64ParaBytes(base64)} />
        </Suspense>
      )
    case 'outro':
      return <DocOutro nome={nome} tamanho={tamanho} />
  }
}

/**
 * O visualizador de uma aba de documento (G.13 §8,
 * docs/G13-PALCO-NO-USO-REAL.md §8) — cabeçalho fino com o caminho em pin,
 * tamanho, a chave "baixar" e a chave "atualizar"; corpo rolável com um
 * visualizador por categoria (`ConteudoPorCategoria`, acima). Só isto: sem
 * editor, sem cursor — mesmo princípio do Espelho (`Espelho.tsx`), ela
 * media, ele não opera. Pede o conteúdo sob demanda a cada `caminho` novo
 * (troca de aba, ou reabrir a mesma depois de fechada) e casa a resposta
 * pelo caminho pedido — o mesmo padrão de `vps/useVps.ts`.
 *
 * O cabeçalho (e a chave `baixar` dentro dele) é o MESMO para qualquer
 * estado do corpo — carregando, erro, "grande demais", "sem visualizador
 * para este tipo ainda" ou conteúdo normal — porque só ele fica fora do
 * `switch` de `ConteudoPorCategoria`. É assim que baixar funciona também
 * para um documento sem visualizador ou maior que o teto de leitura para a
 * tela (G.13 §8 fase 2): o download nunca passa pelo teto do visualizador,
 * só pelo teto de TRANSFERÊNCIA (500 MB, `arquivosVps.ts`).
 */
function VisualizadorDocumento({ caminho, nome }: Props): React.JSX.Element {
  const transporte = useTransporte()
  const categoria = categoriaDoDocumento(nome)
  const [estado, setEstado] = useState<EstadoLeitura | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [download, setDownload] = useState<EstadoDownload>({ fase: 'ocioso' })
  const caminhoRef = useRef(caminho)

  // G.13 §9 (docs/G13-PALCO-NO-USO-REAL.md §9): "qualquer aba de documento
  // que seja o PLAN.md de uma atividade com gate aberto mostra, no rodapé,
  // a barra de decisão" — vale para o PLAN.md aberto pela lista DOCUMENTO
  // ou pela aba VPS da dock (é o MESMO visualizador, este componente).
  // `gatePorCaminho` casa pelo `slug` do gate (ou pelo apelido no início do
  // slug do caminho, sem `slug`) — nunca pelo `nome` sozinho, que também
  // bateria com um `PLAN.md` fora de `/home/jean/atividades/<slug>/`.
  const plano = usePlano()
  const gate = gatePorCaminho(plano.gates, caminho)

  function pedir(): void {
    caminhoRef.current = caminho
    setEstado(null)
    setCarregando(true)
    transporte.lerDocumentoVps(caminho)
  }

  function baixar(): void {
    transporte.baixarDocumentoVps(caminho)
  }

  // O assinante entra ANTES do efeito que chama `pedir()`, logo abaixo —
  // `transporte.lerDocumentoVps`/`transporte.baixarDocumentoVps` podem
  // responder SÍNCRONO (a captura headless, `duble-preload.js`, responde
  // assim), e um evento emitido antes de existir alguém ouvindo se perde
  // (mesmo achado de `documentos/useListaDocumentos.ts`: os dois efeitos
  // moram no MESMO componente, então a ORDEM de declaração decide quem roda
  // primeiro).
  useEffect(() => {
    return transporte.onEvent((evt) => {
      if (evt.kind === 'vps-documento') {
        if (evt.caminho !== caminhoRef.current) return
        setEstado(evt)
        setCarregando(false)
      } else if (evt.kind === 'vps-download') {
        if (evt.caminho !== caminhoRef.current) return
        if (evt.estado === 'baixando') setDownload({ fase: 'baixando' })
        else if (evt.estado === 'concluido') setDownload({ fase: 'concluido', destino: evt.destino ?? '' })
        // Cancelar a janela "salvar como" não é erro — o Jean desistiu, a
        // aba só volta ao estado de antes de clicar em "baixar".
        else if (evt.estado === 'cancelado') setDownload({ fase: 'ocioso' })
        else setDownload({ fase: 'erro', mensagem: evt.erro ?? 'não deu para baixar' })
      }
    })
  }, [transporte])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- "reseta e pede": `pedir` chama `transporte.lerDocumentoVps`, uma chamada externa de verdade — mesmo formato de `vps/useVps.ts#irPara`/`documentos/useListaDocumentos.ts`.
    pedir()
    // Trocar de aba não deveria carregar o "salvo" do documento anterior —
    // só o clique em "atualizar" (que não passa por aqui, chama `pedir`
    // direto) preserva o estado do download em curso.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDownload({ fase: 'ocioso' })
    // Só quando o CAMINHO muda — `pedir` é recriada a cada render, mas só
    // precisa disparar de novo com um caminho novo ou com o clique em
    // "atualizar" (que já chama `pedir` direto).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caminho])

  return (
    <div className="mk-documento">
      <header className="mk-documento-cabecalho">
        <span className="mk-pin mk-documento-caminho" title={caminho}>
          {caminho}
        </span>
        {estado && estado.tamanho > 0 && (
          <span className="mk-pin mk-documento-tamanho">{tamanhoLegivel(estado.tamanho)}</span>
        )}
        {download.fase === 'baixando' && (
          <span className="mk-pin mk-documento-download-estado">baixando…</span>
        )}
        {download.fase === 'concluido' && (
          <>
            <span className="mk-pin mk-documento-download-estado">salvo</span>
            <button
              className="mk-chave mk-chave-fantasma"
              onClick={() => transporte.mostrarDownloadNaPasta(download.destino)}
              title={`mostra "${download.destino}" na pasta`}
            >
              mostrar na pasta
            </button>
          </>
        )}
        {download.fase === 'erro' && (
          <span className="mk-pin mk-documento-download-estado mk-espelho-erro">
            {download.mensagem}
          </span>
        )}
        <button
          className="mk-chave flex items-center gap-1.5"
          onClick={baixar}
          disabled={download.fase === 'baixando'}
          title="baixa este arquivo — abre a janela para escolher onde salvar"
        >
          <IconeBaixar />
          <span>baixar</span>
        </button>
        <button className="mk-chave" onClick={pedir} title="lê o arquivo de novo">
          atualizar
        </button>
      </header>

      <div className="mk-documento-corpo">
        {carregando && !estado && <p className="mk-espelho-vazio">abrindo…</p>}

        {estado?.erro && (
          <div className="mk-documento-erro-cartao">
            <p className="mk-espelho-erro">{estado.erro}</p>
          </div>
        )}

        {estado && !estado.erro && estado.base64 != null && (
          <ConteudoPorCategoria
            categoria={categoria}
            nome={nome}
            caminho={caminho}
            tamanho={estado.tamanho}
            base64={estado.base64}
          />
        )}
      </div>

      {/* `key`: trocar de gate (outro projeto) precisa REMONTAR a barra, não
          só receber uma prop nova — é o que zera `comentario`/`estado`
          internos sem precisar de um `useEffect` de reset (ver o comentário
          em `BarraDecisaoPlano.tsx`). */}
      {gate && <BarraDecisaoPlano key={gate.apelido} gate={gate} />}
    </div>
  )
}

export default VisualizadorDocumento
