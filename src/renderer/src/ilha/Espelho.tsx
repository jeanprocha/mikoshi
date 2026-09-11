import { useEffect, useRef, useState } from 'react'
import type { SVGProps } from 'react'
import type { ItemTrabalho } from '../../../shared/types'
import Markdown from '../components/Markdown'
import { IconeAssumir } from '../components/Icones'
import { nomeAcao, nomeCurto } from '../components/nomesFerramentas'
import type { EstadoTrabalho } from './useTrabalho'
import ExploradorVps from './vps/ExploradorVps'
import ListaDocumentos from './documentos/ListaDocumentos'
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
}

type Aba = 'execucao' | 'documento' | 'discovery' | 'vps'

function hora(em: number): string {
  const d = new Date(em)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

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
// EXECUÇÃO — item 1 do plano (docs/G13-PALCO-NO-USO-REAL.md): o texto dela é
// o protagonista, ferramentas seguidas viram uma linha de resumo com nome
// humano, e a saída fica recolhida até o clique.
// ==========================================================================

/**
 * "leu 3 arquivos · rodou 2 comandos · consultou o ambiente" — uma frase por
 * tipo de ação, na ordem em que apareceu primeiro. Os nomes humanos vêm do
 * módulo compartilhado (`components/nomesFerramentas.ts`, G.13 item 5) — o
 * mesmo mapa que o rodapé de cada fala dela usa no chat. `ToolSearch`
 * (encanamento do SDK) nunca aparece aqui: `nomeAcao` devolve `null` e o
 * filtro descarta; se um grupo for só ferramentas ocultas, cai no fallback.
 */
function resumoGrupo(chamadas: ChamadaGrupo[]): string {
  const ordem: string[] = []
  const contagem = new Map<string, number>()
  for (const c of chamadas) {
    const chave = nomeCurto(c.chamada.nome)
    if (!contagem.has(chave)) ordem.push(chave)
    contagem.set(chave, (contagem.get(chave) ?? 0) + 1)
  }
  const textos = ordem
    .map((chave) => nomeAcao(chave, contagem.get(chave) ?? 1))
    .filter((s): s is string => s !== null)
  return textos.length > 0 ? textos.join(' · ') : 'preparação interna'
}

/** O comando, o caminho ou o padrão — tirados do `input`, na ordem de preferência da UI (o campo mais provável de identificar a chamada primeiro). */
function detalheChamada(input: Record<string, unknown>): string {
  const chaves = ['command', 'file_path', 'path', 'pattern', 'url', 'query', 'caminho', 'projeto']
  for (const chave of chaves) {
    const v = input[chave]
    if (typeof v === 'string' && v.length > 0) return v
  }
  const resto = Object.keys(input)
  if (resto.length === 0) return ''
  try {
    return JSON.stringify(input)
  } catch {
    return ''
  }
}

type ItemFerramenta = Extract<ItemTrabalho, { tipo: 'ferramenta' }>
type ItemSaida = Extract<ItemTrabalho, { tipo: 'saida' }>
type ChamadaGrupo = { chamada: ItemFerramenta; saidas: ItemSaida[] }
type ItemUnico = Extract<
  ItemTrabalho,
  { tipo: 'inicio' | 'texto' | 'fim' | 'estacionado' | 'erro' }
>
type Bloco =
  { tipo: 'item'; item: ItemUnico } | { tipo: 'grupo'; id: string; chamadas: ChamadaGrupo[] }

/** Ferramentas (e as saídas logo depois delas) consecutivas viram um só bloco de grupo; qualquer outra coisa fecha o grupo aberto. */
function agruparItens(itens: ItemTrabalho[]): Bloco[] {
  const blocos: Bloco[] = []
  let grupoAtual: ChamadaGrupo[] | null = null
  let chamadaAtual: ChamadaGrupo | null = null

  function fecharGrupo(): void {
    if (grupoAtual && grupoAtual.length > 0) {
      blocos.push({
        tipo: 'grupo',
        id: `g${blocos.length}-${grupoAtual[0].chamada.em}`,
        chamadas: grupoAtual
      })
    }
    grupoAtual = null
    chamadaAtual = null
  }

  for (const item of itens) {
    if (item.tipo === 'ferramenta') {
      if (!grupoAtual) grupoAtual = []
      chamadaAtual = { chamada: item, saidas: [] }
      grupoAtual.push(chamadaAtual)
    } else if (item.tipo === 'saida') {
      if (chamadaAtual) {
        chamadaAtual.saidas.push(item)
      } else {
        // Saída sem ferramenta antes na sequência (não deveria acontecer) —
        // não descarta a informação, só não entra em nenhum grupo.
        fecharGrupo()
        blocos.push({
          tipo: 'item',
          item: { tipo: 'erro', em: item.em, mensagem: item.texto } as ItemUnico
        })
      }
    } else {
      fecharGrupo()
      blocos.push({ tipo: 'item', item })
    }
  }
  fecharGrupo()
  return blocos
}

function ChamadaLinha({ chamada, saidas }: ChamadaGrupo): React.JSX.Element {
  const [aberto, setAberto] = useState(false)
  const temSaida = saidas.length > 0
  const detalhe = detalheChamada(chamada.input)

  return (
    <div className="mk-espelho-chamada">
      <button
        className="mk-espelho-chamada-linha"
        onClick={() => temSaida && setAberto((v) => !v)}
        disabled={!temSaida}
      >
        {temSaida && <IconeSeta aberto={aberto} />}
        <span className="mikoshi-mono mk-espelho-chamada-texto">
          $ {nomeCurto(chamada.nome)}
          {detalhe ? ` ${detalhe}` : ''}
        </span>
      </button>
      {aberto &&
        saidas.map((s, i) => (
          <pre key={i} className={`mk-espelho-saida ${s.erro ? 'mk-espelho-saida-erro' : ''}`}>
            {s.texto}
          </pre>
        ))}
    </div>
  )
}

function GrupoFerramentas({ chamadas }: { chamadas: ChamadaGrupo[] }): React.JSX.Element {
  const [aberto, setAberto] = useState(false)
  return (
    <div className="mk-espelho-grupo">
      <button className="mk-espelho-grupo-resumo" onClick={() => setAberto((v) => !v)}>
        <IconeSeta aberto={aberto} />
        <span>{resumoGrupo(chamadas)}</span>
      </button>
      {aberto && (
        <div className="mk-espelho-grupo-detalhe">
          {chamadas.map((c, i) => (
            <ChamadaLinha key={i} chamada={c.chamada} saidas={c.saidas} />
          ))}
        </div>
      )}
    </div>
  )
}

function ItemUnicoView({ item }: { item: ItemUnico }): React.JSX.Element {
  switch (item.tipo) {
    case 'inicio':
      return (
        <div className="mk-espelho-separador">
          <span className="mk-espelho-separador-linha" />
          <span className="mk-pin">{hora(item.em)}</span>
          <span className="mk-espelho-separador-linha" />
        </div>
      )
    case 'texto':
      return (
        <div className="mk-espelho-texto">
          <span className="mk-pin mk-espelho-hora">{hora(item.em)}</span>
          <Markdown text={item.texto} />
        </div>
      )
    case 'fim':
      return <p className="mk-pin mk-espelho-fim">terminou às {hora(item.em)}</p>

    case 'estacionado':
      // "Não é erro" (item 1 do plano): cinza discreto, sem selo vermelho nem
      // caixa-alta — o envelope funcionando não pode ler como algo quebrado
      // (o mesmo achado que tirou 'estacionado' do tipo 'erro' em G8.7b).
      return (
        <p className="mk-pin mk-espelho-estacionado" title={nomeCurto(item.ferramenta)}>
          <span className="mk-espelho-hora">{hora(item.em)}</span> bloqueado pela regra:{' '}
          {item.motivo}
        </p>
      )
    case 'erro':
      return (
        <p className="mk-pin mk-espelho-erro">
          <span className="mk-espelho-hora">{hora(item.em)}</span> {item.mensagem}
        </p>
      )
  }
}

/**
 * Só a lista de blocos — a rolagem (item 1 do plano: "acompanha o fim
 * enquanto ele não rolou para cima") é do CONTAINER que a envolve
 * (`.mk-espelho-corpo`, controlado pelo `Espelho` de fora), não desta lista:
 * um `overflow-y` aqui dentro criaria um segundo scroll encaixado no do
 * corpo do painel.
 */
function ListaExecucao({
  trabalho,
  apelido
}: {
  trabalho: EstadoTrabalho
  apelido: string
}): React.JSX.Element {
  if (trabalho.itens.length === 0) {
    return <p className="mk-espelho-vazio">nada rodou ainda em [{apelido}]</p>
  }

  const blocos = agruparItens(trabalho.itens)

  return (
    <div className="mk-espelho-execucao">
      {blocos.map((bloco) =>
        bloco.tipo === 'item' ? (
          <ItemUnicoView key={`${bloco.item.tipo}-${bloco.item.em}`} item={bloco.item} />
        ) : (
          <GrupoFerramentas key={bloco.id} chamadas={bloco.chamadas} />
        )
      )}
    </div>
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
        {trabalho.slug && <span className="mk-pin mk-espelho-slug">{trabalho.slug}</span>}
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
  mostrarListaDocumentos = false
}: Props): React.JSX.Element {
  const [aba, setAba] = useState<Aba>('execucao')
  // Sem sessão, as abas do trabalho não têm o que mostrar: derivado, não
  // estado — quando uma sessão começa, EXECUÇÃO volta sozinha.
  const abaEfetiva: Aba = !apelido && mostrarVps ? 'vps' : aba
  const corpoRef = useRef<HTMLDivElement>(null)
  // Em ref, não em state: só o clique num item novo em EXECUÇÃO lê isto —
  // não precisa re-renderizar o painel a cada scroll do Jean.
  const coladoRef = useRef(true)

  // Migalha para o log — ver Ilha.tsx.
  useEffect(() => {
    console.info(
      `[obs] espelho:apelido=${apelido} itens=${trabalho.itens.length} rodando=${trabalho.rodando}`
    )
  }, [apelido, trabalho.itens.length, trabalho.rodando])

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
    setAba('execucao')
  }

  function abrirDiscovery(): void {
    setAba('discovery')
    if (trabalho.overview == null) trabalho.pedirOverview()
  }

  return (
    <div className="mikoshi-materializar ilha-espelho">
      <div className="mk-espelho-abas">
        {apelido && (
          <>
        <button
          className={`mk-espelho-aba ${abaEfetiva === 'execucao' ? 'mk-espelho-aba-ativa' : ''}`}
          onClick={abrirExecucao}
        >
          EXECUÇÃO
        </button>
        <button
          className={`mk-espelho-aba ${abaEfetiva === 'documento' ? 'mk-espelho-aba-ativa' : ''}`}
          onClick={() => setAba('documento')}
        >
          DOCUMENTO
        </button>
        {MOSTRAR_DISCOVERY && (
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
            onClick={() => setAba('vps')}
          >
            VPS
          </button>
        )}
        {mostrarAssumir && apelido && (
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
        {abaEfetiva === 'execucao' && apelido && <ListaExecucao trabalho={trabalho} apelido={apelido} />}

        {abaEfetiva === 'documento' &&
          (mostrarListaDocumentos && apelido ? (
            <ListaDocumentos apelido={apelido} slug={trabalho.slug} />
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

export default Espelho
