import type { SVGProps } from 'react'
import { useContext, useState } from 'react'
import type { EventoDaLinhaDoTempo } from '../../../../shared/types'
import Markdown from '../../components/Markdown'
import { nomeAcao, nomeCurto } from '../../components/nomesFerramentas'
import { ContextoAbrirDocumento } from '../documentos/contextoDocumentos'
import type { EstadoTrabalho } from '../useTrabalho'
import FluxoBruto from './FluxoBruto'
import { useLinhaDoTempo } from './useLinhaDoTempo'
import './linhaDoTempo.css'

/**
 * G.24 §3.C — a raiz de uma atividade FECHADA na VPS. Duplicada localmente
 * (não importada de `documentos/useListaDocumentos.ts`), mesmo raciocínio de
 * `plano/gatePorCaminho.ts` sobre `RAIZ_ATIVIDADES`: um literal de 20 bytes é
 * mais barato que um import cruzado entre pastas irmãs sem outra relação. O
 * boletim só existe depois que `concluir_atividade` já moveu a pasta para
 * cá — nunca há `historico.md` de um boletim em `atividades/`.
 */
const RAIZ_BACKLOG_BOLETIM = '/home/jean/backlog'

/** Duplicado localmente — mesmo motivo do `IconeSeta` de `FluxoBruto.tsx`. */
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

/**
 * A cor do LED por tipo de evento (G.13 §11) — verde para o que terminou
 * bem, dourado para o que está em curso agora, laranja para o que espera o
 * Jean, vermelho para o que não passou, apagado (a classe base `.mk-led`
 * sozinha) para o resto — registro e anotação não são nem bons nem ruins,
 * só aconteceram.
 */
function classeDoLed(tipo: EventoDaLinhaDoTempo['tipo']): string {
  switch (tipo) {
    case 'concluida':
    case 'fase-concluida':
    case 'plano-aprovado':
      return 'mk-led mk-led-verde'
    case 'fase-iniciada':
    case 'agora':
      return 'mk-led mk-led-dourado'
    case 'pergunta':
    case 'plano-proposto':
      return 'mk-led mk-led-laranja'
    case 'cancelada':
    case 'fase-reaberta':
      return 'mk-led mk-led-vermelho'
    default:
      return 'mk-led'
  }
}

/** O nó `agora` não vem com frase pronta do main quando é uma ferramenta — o nome humano nasce aqui (`components/nomesFerramentas.ts`, o mesmo mapa do resto da ilha). */
function textoDeAgora(evento: Extract<EventoDaLinhaDoTempo, { tipo: 'agora' }>): string {
  if (evento.ferramenta) {
    const chave = nomeCurto(evento.ferramenta.nome)
    return nomeAcao(chave, 1) ?? chave.replace(/_/g, ' ')
  }
  return evento.texto ?? 'trabalhando…'
}

function NoLinhaDoTempo({
  evento,
  ultimo,
  trabalho,
  apelido,
  slug
}: {
  evento: EventoDaLinhaDoTempo
  ultimo: boolean
  trabalho: EstadoTrabalho
  apelido: string
  slug?: string
}): React.JSX.Element {
  const abrirDocumento = useContext(ContextoAbrirDocumento)
  const [aberto, setAberto] = useState(false)
  // "Fase concluída e anotação abrem (clique) o detalhe" (G.13 §11) — os
  // outros tipos não têm o que mostrar a mais do que a própria frase. G.24
  // §3.C: o nó `concluida` entra na lista quando carrega o boletim de
  // entrega — sem ele, "atividade concluída" já é a frase inteira, como
  // sempre foi.
  const temBoletim = evento.tipo === 'concluida' && !!evento.boletim
  const temDetalhe = evento.tipo === 'fase-concluida' || evento.tipo === 'anotacao' || temBoletim
  const ehAgora = evento.tipo === 'agora'
  // G.17 §D (docs/G17-DECISOES-NA-CONVERSA.md §D): pergunta, resposta,
  // anotação e o nó "agora" truncam a 2 linhas — a MESMA seta de acordeão
  // vira o "abrir"/"fechar" (`abrivel`, abaixo, agora mais largo que só
  // `temDetalhe`); os outros tipos já nascem curtos (uma frase pronta do
  // main) e não precisam de nada disto.
  const podeTruncar =
    evento.tipo === 'pergunta' ||
    evento.tipo === 'resposta' ||
    evento.tipo === 'anotacao' ||
    ehAgora
  const abrivel = temDetalhe || podeTruncar
  const fraseTexto = ehAgora ? textoDeAgora(evento) : evento.texto

  return (
    <div className="mk-linha-tempo-no">
      <div className="mk-linha-tempo-trilho" aria-hidden="true">
        <span className={classeDoLed(evento.tipo)} />
        {!ultimo && <span className="mk-linha-tempo-fio" />}
      </div>
      <div className="mk-linha-tempo-corpo">
        <button
          className="mk-linha-tempo-linha"
          onClick={() => abrivel && setAberto((v) => !v)}
          disabled={!abrivel}
        >
          {abrivel && <IconeSeta aberto={aberto} />}
          <span
            className={`mk-linha-tempo-frase ${podeTruncar && !aberto ? 'mk-clamp-2' : ''}`}
            title={fraseTexto}
          >
            {fraseTexto}
          </span>
          <span className="mk-pin mk-linha-tempo-hora">{hora(evento.em)}</span>
        </button>

        {aberto && evento.tipo === 'fase-concluida' && (
          <div className="mk-linha-tempo-detalhe">
            {evento.evidencia ? (
              <Markdown text={evento.evidencia} />
            ) : (
              <p className="mk-espelho-vazio">sem evidência disponível aqui</p>
            )}
          </div>
        )}

        {aberto && evento.tipo === 'anotacao' && (
          <div className="mk-linha-tempo-detalhe">
            <Markdown text={evento.corpo || evento.titulo} />
          </div>
        )}

        {aberto && evento.tipo === 'concluida' && evento.boletim && (
          <BoletimDeEntrega boletim={evento.boletim} slug={slug} abrirDocumento={abrirDocumento} />
        )}

        {/* O fluxo bruto não some (G.13 §11) — vira o corpo do último nó
            `agora`, recolhido, atrás desta chave fantasma. */}
        {ehAgora && <FluxoBrutoRecolhido trabalho={trabalho} apelido={apelido} />}
      </div>
    </div>
  )
}

/**
 * G.24 §3.C (docs/G24-ANALISE-DE-USO-E-UX.md §3.C, "o boletim de entrega") —
 * as quatro linhas fixas, rótulo em serigrafia + valor, dentro do detalhe do
 * nó `concluida`. "ver a história" abre o `historico.md` na aba de
 * documentos, mesma rota de "ver o plano" no cartão do gate
 * (`CartaoDecisao.tsx#CartaoGate`) — só que aqui a pasta já é do BACKLOG
 * (`concluir_atividade` já moveu a atividade para lá antes de este nó
 * existir).
 */
function BoletimDeEntrega({
  boletim,
  slug,
  abrirDocumento
}: {
  boletim: NonNullable<Extract<EventoDaLinhaDoTempo, { tipo: 'concluida' }>['boletim']>
  slug?: string
  abrirDocumento: ((caminho: string, nome: string) => void) | null
}): React.JSX.Element {
  const linhas: Array<[string, string]> = [
    ['pronto', boletim.pronto],
    ['do plano', boletim.doPlano],
    ['não confirmei', boletim.naoConfirmado],
    ['custo e tempo', boletim.custoTempo],
    // G.25 §9 (R4d, item 6): a QUINTA linha, só quando existe (projeto de
    // deploy autônomo com produção verificada nesta conclusão) — achado do
    // ctrle2: antes disso a única prova sobrevivia no historico.md.
    ...(boletim.producao ? ([['produção', boletim.producao]] as Array<[string, string]>) : []),
    // G.27 §3: a SEXTA linha, só quando existe (algum achado `[nit]` foi
    // guardado na seção "Polimento" do REVIEW.md desta atividade) — nit
    // nunca vira fase nem pergunta, então esta é a única notícia dele.
    ...(boletim.nits ? ([['polimento', boletim.nits]] as Array<[string, string]>) : []),
    // G.28 §3 E5: a SÉTIMA linha, só quando a atividade tem critérios
    // numerados na SPEC — "N de M" atendidos por fase `ok`.
    ...(boletim.criterios ? ([['critérios', boletim.criterios]] as Array<[string, string]>) : [])
  ]
  return (
    <div className="mk-linha-tempo-detalhe mk-linha-tempo-boletim">
      {linhas.map(([rotulo, valor]) => (
        <div key={rotulo} className="mk-linha-tempo-boletim-linha">
          <span className="mk-serigrafia mk-linha-tempo-boletim-rotulo">{rotulo}</span>
          <span className="mk-linha-tempo-boletim-valor">{valor}</span>
        </div>
      ))}
      {abrirDocumento && slug && (
        <button
          className="mk-chave mk-chave-acao mk-linha-tempo-boletim-historia"
          onClick={() => abrirDocumento(`${RAIZ_BACKLOG_BOLETIM}/${slug}/historico.md`, 'historico.md')}
          title="Abre o historico.md desta atividade numa aba"
        >
          ver a história
        </button>
      )}
    </div>
  )
}

function FluxoBrutoRecolhido({
  trabalho,
  apelido
}: {
  trabalho: EstadoTrabalho
  apelido: string
}): React.JSX.Element {
  const [aberto, setAberto] = useState(false)
  return (
    <div className="mk-linha-tempo-fluxo-bruto">
      <button
        className="mk-chave mk-chave-fantasma mk-linha-tempo-ver-tudo"
        onClick={() => setAberto((v) => !v)}
      >
        {aberto ? 'esconder o fluxo de hoje' : 'ver tudo'}
      </button>
      {aberto && (
        <div className="mk-linha-tempo-fluxo-bruto-corpo">
          <FluxoBruto trabalho={trabalho} apelido={apelido} />
        </div>
      )}
    </div>
  )
}

/**
 * A LINHA DO TEMPO de uma atividade (G.13 §11, docs/G13-PALCO-NO-USO-REAL.md
 * §11) — o que substitui o fluxo bruto como conteúdo padrão da aba (que
 * mudou de nome, EXECUÇÃO → LINHA DO TEMPO, em `Espelho.tsx`). Fato, não
 * fala: cada nó é uma transição de verdade (spec escrita, plano aprovado,
 * fase concluída, pergunta, anotação da Arquiteta), derivada sem inventar
 * nada — ver `src/main/linhaDoTempo.ts`.
 *
 * G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.3) — `slug`/`origem`: uma
 * atividade do BACKLOG (`origem: 'backlog'`) não tem sessão rodando, então
 * não mostra o nó `agora` nem o fluxo bruto atrás dele — só a lista de
 * fatos. `origem` ausente (a mesa, ou a viva na ilha) é o comportamento de
 * sempre.
 */
function LinhaDoTempo({
  apelido,
  slug,
  origem,
  trabalho
}: {
  apelido: string
  slug?: string
  origem?: 'viva' | 'backlog'
  trabalho: EstadoTrabalho
}): React.JSX.Element {
  const { eventos: eventosBrutos } = useLinhaDoTempo(apelido, slug)
  const eventos =
    origem === 'backlog' ? eventosBrutos.filter((e) => e.tipo !== 'agora') : eventosBrutos

  if (eventos.length === 0) {
    return <p className="mk-espelho-vazio">nada ainda — a Arquiteta ainda não começou</p>
  }

  return (
    <div className="mk-linha-tempo">
      {eventos.map((evento, i) => (
        <NoLinhaDoTempo
          key={`${evento.tipo}-${evento.em}`}
          evento={evento}
          ultimo={i === eventos.length - 1}
          trabalho={trabalho}
          apelido={apelido}
          slug={slug}
        />
      ))}
    </div>
  )
}

export default LinhaDoTempo
