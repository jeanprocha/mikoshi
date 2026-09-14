import type { SVGProps } from 'react'
import { useEffect, useState } from 'react'
import type { ItemTrabalho } from '../../../../shared/types'
import Markdown from '../../components/Markdown'
import { nomeAcao, nomeCurto } from '../../components/nomesFerramentas'
import { useTransporte } from '../../transporte/useTransporte'
import type { EstadoTrabalho } from '../useTrabalho'

/**
 * G.13 §11 (docs/G13-PALCO-NO-USO-REAL.md §11) — o fluxo BRUTO da sessão:
 * texto dela, chamada de ferramenta, saída, na ordem em que a ponte mandou.
 * Era o corpo inteiro da aba EXECUÇÃO (`Espelho.tsx`) antes desta rodada;
 * saiu de lá sem mudar UM PIXEL do visual — só passou a viver recolhido
 * dentro do último nó `agora` da LINHA DO TEMPO, atrás da chave fantasma
 * "ver tudo" (`LinhaDoTempo.tsx`). Continua sendo a ÚNICA ponte com o que a
 * Mikoshi está fazendo neste segundo — a linha do tempo é fato, isto é fala.
 *
 * `IconeSeta` duplicado localmente, não importado — mesma régua que
 * `Espelho.tsx` já praticava (`components/Icones.tsx` é de outro agente
 * deste G.13, e um segundo agente editando o mesmo arquivo em paralelo é
 * risco de conflito à toa para um ícone de 6 linhas).
 */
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

function hora(em: number): string {
  const d = new Date(em)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** A primeira linha, cortada — o resumo de uma corrida de narrações mostra só a ÚLTIMA frase, não o parágrafo inteiro. */
function linhaUnica(texto: string): string {
  const primeira = texto.trim().split('\n')[0] ?? ''
  return primeira.length > 140 ? `${primeira.slice(0, 140)}…` : primeira
}

/**
 * G.24 §3.E (docs/G24-ANALISE-DE-USO-E-UX.md §3.E, "o filtro de fala da
 * Arquiteta") — só o campo que este componente precisa, sem duplicar o
 * resto de `Preferencias` (modelo/especulação/backchannel/assuntos, que só
 * `Configuracao.tsx` usa). MESMO canal do main (`pedirPreferencias`/evento
 * `preferencias`) — os dois lados assinam independentes, o main reemite
 * para os dois sem custo extra (mesmo padrão de `useVitrine`/`useAtividades`
 * chamando `useTransporte()` cada um o seu). Padrão `'marcos'` até a
 * resposta chegar — o mesmo padrão de `PreferenciasService`/`migrar`
 * (main), nunca `'tudo'` por engano num primeiro render sem resposta ainda.
 */
function usePreferenciaArquitetaNoChat(): 'marcos' | 'tudo' {
  const transporte = useTransporte()
  const [valor, setValor] = useState<'marcos' | 'tudo'>('marcos')
  useEffect(() => {
    const unsubscribe = transporte.onEvent((evt) => {
      if (evt.kind === 'preferencias') setValor(evt.preferencias.arquitetaNoChat)
    })
    transporte.pedirPreferencias()
    return unsubscribe
  }, [transporte])
  return valor
}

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
type ItemTexto = Extract<ItemTrabalho, { tipo: 'texto' }>
type ChamadaGrupo = { chamada: ItemFerramenta; saidas: ItemSaida[] }
type ItemUnico = Extract<
  ItemTrabalho,
  { tipo: 'inicio' | 'texto' | 'fim' | 'estacionado' | 'erro' }
>
type Bloco =
  | { tipo: 'item'; item: ItemUnico }
  | { tipo: 'grupo'; id: string; chamadas: ChamadaGrupo[] }
  /** G.24 §3.E: uma CORRIDA de 2+ textos dela classificados como narração, seguidos — ver `agruparItens`. */
  | { tipo: 'narracoes'; id: string; itens: ItemTexto[] }

function ehNarracaoDela(item: ItemTrabalho): item is ItemTexto {
  return item.tipo === 'texto' && item.classe === 'narracao'
}

/**
 * Ferramentas (e as saídas logo depois delas) consecutivas viram um só
 * bloco de grupo; qualquer outra coisa fecha o grupo aberto.
 *
 * G.24 §3.E: duas mudanças, pela `preferencia` (`arquitetaNoChat`,
 * `Configuracao.tsx` → `usePreferenciaArquitetaNoChat`, acima):
 *  - `'marcos'`: narração (a maioria dos textos dela — o achado do doc) nem
 *    chega a virar bloco — some do CHAT. Não é apagada de lugar nenhum:
 *    `trabalho.ts` já gravou o item completo no espelho (`item.tipo ===
 *    'texto'` continua vindo daqui, com `classe`); só esta função, que
 *    monta o que a TELA desenha, deixa de colocá-la na lista.
 *  - `'tudo'`: nada some, mas uma CORRIDA de 2+ narrações seguidas dobra
 *    num bloco `'narracoes'` só (`GrupoNarracoes`, abaixo) — uma narração
 *    sozinha (sem outra colada antes/depois) continua uma linha normal,
 *    como sempre foi.
 */
function agruparItens(itens: ItemTrabalho[], preferencia: 'marcos' | 'tudo'): Bloco[] {
  const blocos: Bloco[] = []
  let grupoAtual: ChamadaGrupo[] | null = null
  let chamadaAtual: ChamadaGrupo | null = null
  let corridaNarracao: ItemTexto[] | null = null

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

  function fecharNarracao(): void {
    if (corridaNarracao && corridaNarracao.length > 0) {
      blocos.push(
        corridaNarracao.length === 1
          ? { tipo: 'item', item: corridaNarracao[0] }
          : { tipo: 'narracoes', id: `n${blocos.length}-${corridaNarracao[0].em}`, itens: corridaNarracao }
      )
    }
    corridaNarracao = null
  }

  for (const item of itens) {
    if (preferencia === 'marcos' && ehNarracaoDela(item)) continue

    if (item.tipo === 'ferramenta') {
      fecharNarracao()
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
        fecharNarracao()
        blocos.push({
          tipo: 'item',
          item: { tipo: 'erro', em: item.em, mensagem: item.texto } as ItemUnico
        })
      }
    } else if (ehNarracaoDela(item)) {
      // Só chega aqui com `preferencia === 'tudo'` — o `continue` lá em
      // cima já descartou o caso `'marcos'`.
      fecharGrupo()
      if (!corridaNarracao) corridaNarracao = []
      corridaNarracao.push(item)
    } else {
      fecharGrupo()
      fecharNarracao()
      blocos.push({ tipo: 'item', item })
    }
  }
  fecharGrupo()
  fecharNarracao()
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

/**
 * G.24 §3.E, ponto 4 do doc: uma corrida de narrações consecutivas dela —
 * fechada por padrão, só a ÚLTIMA frase mais o contador ("… +4"), mesmo
 * molde visual/interação de `GrupoFerramentas` (botão com `IconeSeta`,
 * detalhe some/aparece). Clicar mostra as narrações da corrida, cada uma
 * com sua hora — nada foi perdido, só recolhido.
 */
function GrupoNarracoes({ itens }: { itens: ItemTexto[] }): React.JSX.Element {
  const [aberto, setAberto] = useState(false)
  const ultima = itens[itens.length - 1]
  return (
    <div className="mk-espelho-grupo">
      <button className="mk-espelho-grupo-resumo" onClick={() => setAberto((v) => !v)}>
        <IconeSeta aberto={aberto} />
        <span className="mk-pin mk-espelho-hora">{hora(ultima.em)}</span>
        <span>
          {linhaUnica(ultima.texto)} … +{itens.length - 1}
        </span>
      </button>
      {aberto && (
        <div className="mk-espelho-grupo-detalhe">
          {itens.map((item, i) => (
            <div key={i} className="mk-espelho-texto">
              <span className="mk-pin mk-espelho-hora">{hora(item.em)}</span>
              <Markdown text={item.texto} />
            </div>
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
 * O fluxo bruto inteiro — mesmo componente que `Espelho.tsx` desenhava como
 * a aba EXECUÇÃO, só que agora chamado de dentro de `LinhaDoTempo.tsx`
 * (atrás da chave "ver tudo" do último nó `agora`). A rolagem continua
 * sendo do CONTAINER que envolve (o corpo do espelho) — nenhum
 * `overflow-y` nasce aqui dentro.
 */
function FluxoBruto({
  trabalho,
  apelido
}: {
  trabalho: EstadoTrabalho
  apelido: string
}): React.JSX.Element {
  // G.24 §3.E: lido aqui (não mais cedo) para não montar o hook em telas que
  // nunca chegam a mostrar este componente — mesmo raciocínio de qualquer
  // outro hook de dado só usado dentro do próprio render.
  const preferencia = usePreferenciaArquitetaNoChat()

  if (trabalho.itens.length === 0) {
    return <p className="mk-espelho-vazio">nada rodou ainda em [{apelido}]</p>
  }

  const blocos = agruparItens(trabalho.itens, preferencia)

  return (
    <div className="mk-espelho-execucao">
      {blocos.map((bloco) => {
        switch (bloco.tipo) {
          case 'item':
            return <ItemUnicoView key={`${bloco.item.tipo}-${bloco.item.em}`} item={bloco.item} />
          case 'grupo':
            return <GrupoFerramentas key={bloco.id} chamadas={bloco.chamadas} />
          case 'narracoes':
            return <GrupoNarracoes key={bloco.id} itens={bloco.itens} />
        }
      })}
    </div>
  )
}

export default FluxoBruto
