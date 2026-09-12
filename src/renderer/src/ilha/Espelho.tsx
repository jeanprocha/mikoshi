import { useEffect, useRef, useState } from 'react'
import type { SVGProps } from 'react'
import Markdown from '../components/Markdown'
import { IconeAssumir } from '../components/Icones'
import type { EstadoTrabalho } from './useTrabalho'
import ExploradorVps from './vps/ExploradorVps'
import ListaDocumentos from './documentos/ListaDocumentos'
// G.13 §11 (docs/G13-PALCO-NO-USO-REAL.md §11): a aba EXECUÇÃO virou LINHA
// DO TEMPO — o fluxo bruto que morava aqui (tipos/funções/`ListaExecucao`)
// mudou de casa para `linhaDoTempo/FluxoBruto.tsx`, sem mudar o visual.
import LinhaDoTempo from './linhaDoTempo/LinhaDoTempo'
import type { ContextoDaDock } from './dock/useContextoDaDock'
import './espelho.css'

/**
 * G.13 §6 (docs/G13-PALCO-NO-USO-REAL.md §6): DISCOVERY saiu de vista — "por
 * hora" (o código continua aqui, só a aba não aparece). Uma constante, não
 * um `if` espalhado: religar é trocar este valor.
 */
const MOSTRAR_DISCOVERY = false

type Props = {
  /** `null`: nenhuma sessão de trabalho ainda (a mesa) ou nenhuma atividade selecionada (a ilha, G.13 §6) — o painel fica só com a aba VPS quando ela existe. */
  apelido: string | null
  trabalho: EstadoTrabalho
  /** Fecha o palco inteiro e abre o terminal — decisão de fora (Ilha.tsx), o espelho só avisa que foi clicado. Só chamado quando `mostrarAssumir` é true. */
  onAssumir?: () => void
  /** A aba VPS só existe no app do PC (`listarVps`/`lerArquivoVps` são canais só-locais) — a mesa passa `false`. G.13 §6: a ilha também passa `false` agora — a VPS virou aba da dock do chat (item 3). */
  mostrarVps?: boolean
  /**
   * G.13 §6: "assumir" mudou de casa — na ilha agora mora no card de
   * atividades (`CardAtividades.tsx`), não mais aqui. A mesa não tinha outro
   * lugar para ele: continua com o botão de sempre (default `true`).
   */
  mostrarAssumir?: boolean
  /**
   * G.13 §8 (docs/G13-PALCO-NO-USO-REAL.md §8): "DOCUMENTO vira lista; o
   * documento abre numa aba do chat" — só na ilha (`true`), que tem os
   * canais da VPS e o contexto de abrir aba (`ContextoAbrirDocumento`,
   * `Ilha.tsx`). A mesa não passa nada (`undefined`/`false`): DOCUMENTO
   * continua mostrando SPEC/plano/histórico inline, como sempre foi — ela
   * não tem `listarVps`/`lerDocumentoVps` (canais só-locais) nem onde abrir
   * uma aba de documento.
   */
  mostrarListaDocumentos?: boolean
  /**
   * G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.3) — o contexto da dock
   * lateral de atividade: presente (mesmo `null`, "sem atividade") só na
   * ilha, que agora monta o Espelho SEMPRE (a coluna esquerda não some
   * mais). `undefined` (o padrão) preserva o comportamento antigo — a mesa,
   * que continua passando `apelido`/`trabalho` direto e nunca vê as duas
   * abas com "sem atividade" (ela nem monta o Espelho sem uma sessão, ver
   * `Mesa.tsx`). Quando presente, `apelido` (a prop de cima) é ignorado —
   * `contexto?.apelido ?? null` manda.
   */
  contexto?: ContextoDaDock
  /** G.18: a chave `backlog` do estado "sem atividade" — só existe junto de `contexto`. */
  onAbrirBacklog?: () => void
  /**
   * G.18: controla a aba de fora — a dock lateral, para "clicar num ícone
   * do trilho recolhido expande já naquela aba" (`DockLateral.tsx`). Os
   * dois vêm juntos ou nenhum: sem eles, a aba continua estado interno de
   * sempre (a mesa, e a ilha quando a dock não precisa forçar uma).
   */
  abaControlada?: Aba
  onAbaControlada?: (aba: Aba) => void
}

/** G.18: exportado para `DockLateral.tsx` controlar a aba de fora (`abaControlada`/`onAbaControlada`, acima). */
export type Aba = 'execucao' | 'documento' | 'discovery' | 'vps'

/** Seta de acordeão — local porque `components/Icones.tsx` é de outro agente (G.13). Mesmo molde: 16×16, traço 1.5, `currentColor`. */
function IconeSeta({
  aberto,
  ...props
}: SVGProps<SVGSVGElement> & { aberto: boolean }): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 16 16"
      width="10"
      height="10"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ transform: aberto ? 'rotate(90deg)' : 'none', transition: 'transform 120ms ease' }}
      {...props}
    >
      <path d="M5 2.5 10.5 8 5 13.5" />
    </svg>
  )
}

// ==========================================================================
// DOCUMENTO — item 2 do plano: SPEC, plano e histórico em seções
// recolhíveis, só as que existirem; o plano aberto por padrão.
// ==========================================================================

function SecaoDocumento({
  titulo,
  markdown,
  abertaPorPadrao
}: {
  titulo: string
  markdown: string
  abertaPorPadrao: boolean
}): React.JSX.Element {
  const [aberta, setAberta] = useState(abertaPorPadrao)
  return (
    <div className="mk-espelho-secao">
      <button className="mk-espelho-secao-cabecalho" onClick={() => setAberta((v) => !v)}>
        <IconeSeta aberto={aberta} />
        <span className="mk-serigrafia">{titulo}</span>
      </button>
      {aberta && (
        <div className="mk-espelho-secao-corpo">
          <Markdown text={markdown} />
        </div>
      )}
    </div>
  )
}

function AbaDocumento({ trabalho }: { trabalho: EstadoTrabalho }): React.JSX.Element {
  const partes = trabalho.partes
  const temSecoes = !!(partes && (partes.spec || partes.plano || partes.historico))

  if (!temSecoes && !trabalho.doc) {
    return <p className="mk-espelho-vazio">nenhuma atividade em andamento neste projeto</p>
  }

  return (
    <div className="mk-espelho-documento">
      <div className="mk-espelho-documento-cabecalho">
        {/* G.14 onda 3, achado #68: o slug pode passar da largura truncada por
            `text-overflow: ellipsis` (`.mk-espelho-slug`, espelho.css) — sem
            `title` não havia como o Jean ler o nome inteiro da pasta. */}
        {trabalho.slug && (
          <span className="mk-pin mk-espelho-slug" title={trabalho.slug}>
            {trabalho.slug}
          </span>
        )}
        <button className="mk-chave mk-espelho-documento-atualizar" onClick={trabalho.atualizarDoc}>
          atualizar
        </button>
      </div>

      {temSecoes && partes ? (
        <>
          {partes.spec && (
            <SecaoDocumento titulo="SPEC" markdown={partes.spec} abertaPorPadrao={false} />
          )}
          {partes.plano && (
            <SecaoDocumento titulo="PLANO" markdown={partes.plano} abertaPorPadrao />
          )}
          {partes.historico && (
            <SecaoDocumento
              titulo="HISTÓRICO"
              markdown={partes.historico}
              abertaPorPadrao={false}
            />
          )}
        </>
      ) : (
        // `partes` ainda não chegou (compatibilidade) mas há `markdown` — mostra ele inteiro em vez de nada.
        <Markdown text={trabalho.doc ?? ''} />
      )}
    </div>
  )
}

/**
 * O espelho de trabalho (docs/G7.8-PALCO.md §7.8.5): só leitura, por
 * construção — nenhum input, nenhum cursor. É vidro, não terminal: acompanha
 * o que a Mikoshi está fazendo com as ferramentas reais, sem oferecer edição
 * direta (princípio 1 do produto — ela media, ele não opera).
 */
function Espelho({
  apelido,
  trabalho,
  onAssumir,
  mostrarVps = true,
  mostrarAssumir = true,
  mostrarListaDocumentos = false,
  contexto,
  onAbrirBacklog,
  abaControlada,
  onAbaControlada
}: Props): React.JSX.Element {
  const [abaInterna, setAbaInterna] = useState<Aba>('execucao')
  const aba = abaControlada ?? abaInterna
  function mudarAba(nova: Aba): void {
    if (onAbaControlada) onAbaControlada(nova)
    else setAbaInterna(nova)
  }

  // G.18: presente (mesmo `null`) só na ilha — `apelido`/`trabalho.slug`
  // (as props de sempre) saem de cena, o contexto manda. `undefined`
  // preserva a mesa ao pé da letra.
  const modoContexto = contexto !== undefined
  const apelidoEfetivo = modoContexto ? (contexto ? contexto.apelido : null) : apelido
  // LINHA DO TEMPO só carrega `slug` para a origem `backlog` (G.18 §1.3: "a
  // viva, como hoje" — `pedirLinhaDoTempo(apelido)`, sem slug).
  const slugParaLinhaDoTempo =
    modoContexto && contexto?.origem === 'backlog' ? contexto.slug : undefined
  const origemParaLinhaDoTempo = modoContexto && contexto ? contexto.origem : undefined
  // DOCUMENTOS precisa do slug nos dois casos (a raiz muda de pasta pela
  // origem, não pela presença do slug) — mesa: `trabalho.slug` de sempre.
  const slugParaDocumentos = modoContexto ? (contexto ? contexto.slug : null) : (trabalho.slug ?? null)
  const origemParaDocumentos: 'viva' | 'backlog' =
    modoContexto && contexto?.origem === 'backlog' ? 'backlog' : 'viva'
  // Sem sessão, as abas do trabalho não têm o que mostrar: derivado, não
  // estado — quando uma sessão começa, EXECUÇÃO volta sozinha.
  const abaEfetiva: Aba = !apelidoEfetivo && !modoContexto && mostrarVps ? 'vps' : aba
  const corpoRef = useRef<HTMLDivElement>(null)
  // Em ref, não em state: só o clique num item novo em EXECUÇÃO lê isto —
  // não precisa re-renderizar o painel a cada scroll do Jean.
  const coladoRef = useRef(true)

  // Migalha para o log — ver Ilha.tsx.
  useEffect(() => {
    console.info(
      `[obs] espelho:apelido=${apelidoEfetivo} itens=${trabalho.itens.length} rodando=${trabalho.rodando}`
    )
  }, [apelidoEfetivo, trabalho.itens.length, trabalho.rodando])

  // Item 1 do plano: a rolagem acompanha o fim enquanto o Jean não rolou
  // para cima; se ele rolou, a posição fica onde ele deixou.
  useEffect(() => {
    if (aba !== 'execucao') return
    const el = corpoRef.current
    if (el && coladoRef.current) el.scrollTop = el.scrollHeight
  }, [trabalho.itens, aba])

  function aoRolarCorpo(): void {
    if (aba !== 'execucao') return
    const el = corpoRef.current
    if (!el) return
    coladoRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
  }

  function abrirExecucao(): void {
    coladoRef.current = true
    mudarAba('execucao')
  }

  function abrirDiscovery(): void {
    mudarAba('discovery')
    if (trabalho.overview == null) trabalho.pedirOverview()
  }

  // G.18: na ilha (`modoContexto`), as duas abas SEMPRE aparecem — a coluna
  // esquerda não some mais sem seleção (§1.1), então mesmo "sem atividade"
  // o Jean precisa de onde clicar para abrir o backlog. Na mesa
  // (`!modoContexto`), o comportamento é o de sempre: só com `apelido`.
  const mostrarAbasDeAtividade = modoContexto || !!apelidoEfetivo

  return (
    <div className="mikoshi-materializar ilha-espelho">
      <div className="mk-espelho-abas">
        {mostrarAbasDeAtividade && (
          <>
        {/* G.13 §11: EXECUÇÃO virou LINHA DO TEMPO — o identificador interno
            da aba ('execucao') não mudou, só o rótulo e o que ela desenha. */}
        <button
          className={`mk-espelho-aba ${abaEfetiva === 'execucao' ? 'mk-espelho-aba-ativa' : ''}`}
          onClick={abrirExecucao}
        >
          LINHA DO TEMPO
        </button>
        {/* G.18: o rótulo virou DOCUMENTOS (plural) — o id interno 'documento' fica. */}
        <button
          className={`mk-espelho-aba ${abaEfetiva === 'documento' ? 'mk-espelho-aba-ativa' : ''}`}
          onClick={() => mudarAba('documento')}
        >
          DOCUMENTOS
        </button>
        {MOSTRAR_DISCOVERY && apelidoEfetivo && (
        <button
          className={`mk-espelho-aba ${abaEfetiva === 'discovery' ? 'mk-espelho-aba-ativa' : ''}`}
          onClick={abrirDiscovery}
        >
          DISCOVERY
        </button>
        )}
          </>
        )}
        {mostrarVps && (
          <button
            className={`mk-espelho-aba ${abaEfetiva === 'vps' ? 'mk-espelho-aba-ativa' : ''}`}
            onClick={() => mudarAba('vps')}
          >
            VPS
          </button>
        )}
        {mostrarAssumir && apelidoEfetivo && (
        <button
          className="mk-espelho-assumir"
          onClick={onAssumir}
          title="Fecha os painéis e abre o terminal retomando a mesma sessão — a partir daqui, você opera."
        >
          <IconeAssumir /> assumir
        </button>
        )}
      </div>

      <div className="mk-espelho-corpo" ref={corpoRef} onScroll={aoRolarCorpo}>
        {abaEfetiva === 'execucao' &&
          (apelidoEfetivo ? (
            <LinhaDoTempo
              apelido={apelidoEfetivo}
              slug={slugParaLinhaDoTempo}
              origem={origemParaLinhaDoTempo}
              trabalho={trabalho}
            />
          ) : (
            modoContexto && <CorpoSemAtividade onAbrirBacklog={onAbrirBacklog} />
          ))}

        {abaEfetiva === 'documento' &&
          (mostrarListaDocumentos && apelidoEfetivo ? (
            <ListaDocumentos apelido={apelidoEfetivo} slug={slugParaDocumentos} origem={origemParaDocumentos} />
          ) : mostrarListaDocumentos && modoContexto ? (
            <CorpoSemAtividade onAbrirBacklog={onAbrirBacklog} />
          ) : (
            <AbaDocumento trabalho={trabalho} />
          ))}

        {abaEfetiva === 'discovery' &&
          (trabalho.overview ? (
            <Markdown text={trabalho.overview} />
          ) : (
            <p className="mk-espelho-vazio">sem discovery rodado neste projeto</p>
          ))}

        {abaEfetiva === 'vps' && mostrarVps && <ExploradorVps />}
      </div>
    </div>
  )
}

/**
 * G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.3) — "vazia (null): as duas
 * abas mostram o texto de 'sem atividade' com a chave backlog." Só existe na
 * ilha (`modoContexto`); a chave só aparece quando quem montou o Espelho
 * sabe abrir o seletor (`onAbrirBacklog`, sempre presente nesse caso).
 */
function CorpoSemAtividade({ onAbrirBacklog }: { onAbrirBacklog?: () => void }): React.JSX.Element {
  return (
    <div className="mk-espelho-sem-atividade">
      <p className="mk-espelho-vazio">sem atividade</p>
      {onAbrirBacklog && (
        <button className="mk-chave" onClick={onAbrirBacklog}>
          backlog
        </button>
      )}
    </div>
  )
}

export default Espelho
