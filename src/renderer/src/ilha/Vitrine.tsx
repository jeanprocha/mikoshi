import { classeDaEtapa, rotuloEtapa } from './etapas'
import { useEffect, useState } from 'react'
import ToolCard from '../components/ToolCard'
import MiniaturaCabine from '../components/MiniaturaCabine'
import { useCabineMiniatura } from '../components/useCabineMiniatura'
import { useTransporte } from '../transporte/useTransporte'
import { decisaoPendente, secoesVisiveis, semNovidades } from './vitrineRegras'
import type { CorLinha } from './useStatusLinha'
import type { EstadoVitrine } from './useVitrine'
import type { RelogioFase } from './useRelogioDeFase'
import { usePerguntasAbertas } from './perguntas/usePerguntasAbertas'
import { useGatesDoPlano } from './plano/useGatesDoPlano'
import CartaoDecisao, { type ItemDecisao } from '../components/CartaoDecisao'

type Props = {
  vitrine: EstadoVitrine
  /** O rótulo do useStatusLinha — a mesma frase que o title do fio mostra. */
  rotuloStatus: string
  corStatus: CorLinha
  /**
   * G.24 §3.B item 3 (docs/G24-ANALISE-DE-USO-E-UX.md): o MESMO relógio de
   * `Ilha.tsx` (`useRelogioDeFase`, chamado uma vez lá e descido por prop,
   * como a `FaixaAoVivo` do cabeçalho já faz) — nunca uma segunda instância
   * do hook aqui, que criaria uma contagem própria fora de sincronia.
   */
  relogio: RelogioFase
  onAbrir: () => void
}

const SEM_TEMPO = '--:--'

/** `Ilha.tsx` já usa esta régua (mm:ss) em `useRelogioDeFase`/`FaixaAoVivo.tsx` — mesmo formato, duplicado aqui de propósito (arquivo próprio, sem puxar o componente do cabeçalho). */
function formatarTempo(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const mm = String(Math.floor(total / 60)).padStart(2, '0')
  const ss = String(total % 60).padStart(2, '0')
  return `${mm}:${ss}`
}

/**
 * "há mm:ss" da fase em curso, com o PRÓPRIO tick de 1s — mesmo desenho de
 * `components/FaixaAoVivo.tsx` (G.14 §7): isolado pela fronteira de
 * re-render do React, para o resto da vitrine não re-renderizar a cada
 * segundo por causa do relógio.
 */
function TempoDeFase({ relogio }: { relogio: RelogioFase }): React.JSX.Element {
  const [agora, setAgora] = useState(() => Date.now())
  useEffect(() => {
    if (!relogio.correndo) return
    const id = setInterval(() => setAgora(Date.now()), 1000)
    return () => clearInterval(id)
  }, [relogio.correndo])
  const tempo = relogio.correndo && relogio.inicio != null ? formatarTempo(agora - relogio.inicio) : SEM_TEMPO
  return <span className="mk-pin">{tempo}</span>
}

/** `custoTotalUsd` (US$) → "US$ 12,34" — vírgula decimal, mesma régua de `formatDuracao` em `App.tsx`. */
function formatarCusto(usd: number): string {
  return `US$ ${usd.toFixed(2).replace('.', ',')}`
}

/** `UltimaFala.em`/epoch ms → "hh:mm" — mesma régua de `hora()` em `App.tsx`. */
function horaDe(em: number): string {
  const d = new Date(em)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 'mcp__mikoshi__ver_a_tela' → 'ver_a_tela' — o prefixo é encanamento. */
function nomeCurto(ferramenta: string): string {
  return ferramenta.replace(/^mcp__.*?__/, '')
}

/** `CorLinha` → o modificador `.mk-led-*`. 'cinza' fica sem modificador (apagado). */
function ledDoStatus(cor: CorLinha): string {
  return cor === 'cinza' ? 'mk-led' : `mk-led mk-led-${cor}`
}

/**
 * A vitrine (docs/G11-LINHA-DE-PASSOS.md §3): o hover no fio responde "o que
 * está acontecendo e o que você precisa decidir" — leitura e decisão, zero
 * configuração. G.24 §3.B (docs/G24-ANALISE-DE-USO-E-UX.md) — o "modo
 * relance": 76% das aberturas do palco em 4 dias eram só leitura, mediana
 * 29s; a vitrine passa a responder essa visita sem precisar do palco. Ordem
 * fixa, urgência primeiro: pendências → decisão → o agora → última fala →
 * atividade → cabine → botão (`vitrineRegras.ts#secoesVisiveis`, a única
 * fonte da ordem/presença — este componente só lê o resultado). Matéria de
 * painel de máquina, não mais o vidro/pílula do G7.8. O ToolCard e o
 * CartaoDecisao são os MESMOS componentes do chat: aprovar/responder aqui e
 * lá são o mesmo gesto pela mesma via (respondTool/responderPergunta/
 * decidirPlano).
 */
function Vitrine({ vitrine, rotuloStatus, corStatus, relogio, onAbrir }: Props): React.JSX.Element {
  const transporte = useTransporte()
  const cabine = useCabineMiniatura()
  // G.24 §3.B item 2 — instâncias PRÓPRIAS de `usePerguntasAbertas`/
  // `useGatesDoPlano` (o mesmo padrão de `App.tsx`, ver o comentário de
  // `usePerguntasAbertas.ts`): a vitrine monta/desmonta com o hover, então
  // isto é um `pedirPerguntasAbertas`/`pedirGatesDoPlano` a mais por
  // abertura — o custo aceitável de não empilhar mais wiring de Context só
  // para esta leitura.
  const perguntasAbertas = usePerguntasAbertas()
  const gatesDoPlano = useGatesDoPlano()
  const decisao = decisaoPendente(perguntasAbertas.perguntas, gatesDoPlano.gates)
  const itemDecisao: ItemDecisao | null =
    decisao.atual == null
      ? null
      : decisao.atual.tipo === 'pergunta'
        ? { tipo: 'pergunta', apelido: decisao.atual.apelido, dados: decisao.atual.pergunta, aberta: true }
        : { tipo: 'gate-plano', apelido: decisao.atual.apelido, dados: decisao.atual.gate, aberta: true }

  const temPendencia = vitrine.pendencias.length > 0 || vitrine.lembrete != null
  const temDecisao = itemDecisao != null
  const semNovidadesAgora = semNovidades({
    rotulo: rotuloStatus,
    ferramenta: vitrine.ferramenta,
    temPendencia,
    atividade: vitrine.atividade,
    cabine,
    temDecisao
  })
  const secoes = new Set(
    secoesVisiveis({
      temPendencia,
      temDecisao,
      temUltimaFala: vitrine.ultimaFala != null,
      temAtividade: vitrine.atividade != null,
      temCabine: cabine != null
    })
  )

  // G.24 §3.B item 1 — "ouvir" a última fala: qual leitura este cartão pediu
  // por último (`null` = nenhuma, ou já terminou/foi cortada por outro
  // caminho). Não tenta refletir uma leitura pedida de fora (o balão do chat,
  // por exemplo) — a vitrine só sabe da PRÓPRIA chave "ouvir".
  const [lendoId, setLendoId] = useState<string | null>(null)
  useEffect(() => {
    return transporte.onEvent((evt) => {
      if (evt.kind !== 'leitura' || evt.estado !== 'fim') return
      setLendoId((atual) => (atual === evt.id ? null : atual))
    })
  }, [transporte])

  // A vitrine só existe montada enquanto o Jean está com o mouse em cima
  // (`Ilha.tsx` desmonta ao sair do hover) — então mount/unmount JÁ É o par
  // certo de "abriu"/"fechou" que docs/G9-CABINE.md §4 9.3 pede para o canal
  // `cabine:observar`. Sem consumidor, `MiniaturaCabineService` não gasta
  // um SSH sequer.
  useEffect(() => {
    transporte.observarCabine(true)
    return () => transporte.observarCabine(false)
  }, [transporte])

  const faseEmCurso = vitrine.atividade?.fases.find((f) => f.estado === 'em-curso')
  // Variável local (não `vitrine.ultimaFala` repetido): um `const` retém o
  // estreitamento de tipo dentro do closure do `onClick` abaixo — acessar a
  // prop de novo ali dentro voltaria a ser `UltimaFala | null` para o TS.
  const ultimaFala = vitrine.ultimaFala

  return (
    <div
      className={`mikoshi-materializar mk-painel ilha-vitrine ${temPendencia || temDecisao ? 'ilha-vitrine-larga' : ''}`}
    >
      {semNovidadesAgora ? (
        // G.20 §1 (docs/G20-AJUSTES-DE-INTERFACE.md §1): sem ferramenta,
        // pendência, decisão, lembrete, atividade viva ou quadro da cabine,
        // e o rótulo é um dos dois estados-padrão (`ouvindo`/`ociosa`) — a
        // vitrine inteira encolhe para esta linha (LED apagado) + a chave.
        <section className="ilha-vitrine-zona">
          <p className="ilha-vitrine-agora">
            <span className="mk-led" />
            sem novidades
          </p>
        </section>
      ) : (
        <>
          {secoes.has('pendencias') && (
            <section className="ilha-vitrine-zona ilha-vitrine-zona-pendencias">
              <h2 className="mk-serigrafia ilha-vitrine-titulo-laranja">PENDÊNCIAS</h2>
              {vitrine.pendencias.map((p) => (
                <ToolCard
                  key={p.request.id}
                  request={p.request}
                  state={p.estado}
                  onRespond={(id, approved) => transporte.respondTool(id, approved)}
                />
              ))}
              {vitrine.lembrete && <p className="ilha-vitrine-lembrete">{vitrine.lembrete}</p>}
            </section>
          )}

          {/* G.24 §3.B item 2: uma decisão por vez — a mais antiga; "+N
              esperando" avisa que há mais sem empilhar N cartões (o Jean
              tem 30s, não o palco inteiro). O MESMO CartaoDecisao do chat —
              responder aqui passa pelo mesmo transporte.responderPergunta/
              decidirPlano de sempre. */}
          {secoes.has('decisao') && itemDecisao && (
            <section className="ilha-vitrine-zona ilha-vitrine-zona-pendencias">
              <h2 className="mk-serigrafia ilha-vitrine-titulo-laranja">DECISÃO</h2>
              <CartaoDecisao item={itemDecisao} />
              {decisao.restantes > 0 && (
                <p className="mk-pin">+{decisao.restantes} esperando</p>
              )}
            </section>
          )}

          {/* G.20 §1: "o agora" perde o cabeçalho e o pin de modelo/esforço
              (o modelo já aparece no rodapé de cada fala do chat) — vira
              UMA linha, LED + rótulo (+ ferramenta em ciano, + `· sem voz`
              quando `discreto`, porque discreto NÃO é o padrão). */}
          <section className="ilha-vitrine-zona">
            <p className="ilha-vitrine-agora">
              <span className={ledDoStatus(corStatus)} />
              {rotuloStatus}
              {vitrine.ferramenta && (
                <span className="mikoshi-mono ilha-vitrine-ferramenta">{nomeCurto(vitrine.ferramenta)}</span>
              )}
              {vitrine.discreto && <span className="ilha-vitrine-discreto"> · sem voz</span>}
            </p>
          </section>

          {/* G.24 §3.B item 1: duas linhas (clamp CSS) da última mensagem
              DELA na conversa atual — o motivo da maioria das aberturas do
              palco, agora sem precisar abrir nada. `transporte.lerEmVozAlta`
              é opcional (ausente na mesa — ver o comentário de `App.tsx`),
              mas `Vitrine.tsx` só existe na Ilha, então na prática está
              sempre presente; a checagem é defensiva, não um caminho real. */}
          {secoes.has('ultima-fala') && ultimaFala && (
            <section className="ilha-vitrine-zona">
              <h2 className="mk-serigrafia">ELA DISSE</h2>
              <p className="ilha-vitrine-fala mk-clamp-2">{ultimaFala.texto}</p>
              <div className="ilha-vitrine-fala-rodape">
                <span className="mk-pin">{horaDe(ultimaFala.em)}</span>
                {transporte.lerEmVozAlta && (
                  <button
                    className="mk-chave mk-chave-fantasma"
                    onClick={() => {
                      if (lendoId === ultimaFala.id) {
                        transporte.pararLeitura?.()
                        setLendoId(null)
                      } else {
                        transporte.lerEmVozAlta?.(ultimaFala.id, ultimaFala.texto)
                        setLendoId(ultimaFala.id)
                      }
                    }}
                  >
                    {lendoId === ultimaFala.id ? 'parar' : 'ouvir'}
                  </button>
                )}
              </div>
            </section>
          )}

          {secoes.has('atividade') && vitrine.atividade && (
            <section className="ilha-vitrine-zona">
              <p className="mk-pin">
                [{vitrine.atividade.projeto}] {vitrine.atividade.titulo} · {rotuloEtapa(vitrine.atividade)}
                {faseEmCurso && ` · ${faseEmCurso.nome}`}
              </p>
              {/* G.24 §3.B item 3: o tempo decorrido da fase em curso (o
                  MESMO relógio do card FASES, `useRelogioDeFase`, descido
                  por prop de `Ilha.tsx`) e o custo acumulado da atividade
                  (fases + condução, `ResumoAtividade.custoTotalUsd`) — o
                  G.11 tirou custo do palco; aqui é o painel de relance, e o
                  Jean decidiu (2026-09-13) que custo aparece nele. Ausente
                  numa atividade sem os dois campos no disco (antiga) — a
                  linha some o "US$" em vez de mostrar "US$ 0,00" errado. */}
              <p className="ilha-vitrine-atividade-medidas">
                <TempoDeFase relogio={relogio} />
                {typeof vitrine.atividade.custoTotalUsd === 'number' && (
                  <span className="mk-pin"> · {formatarCusto(vitrine.atividade.custoTotalUsd)}</span>
                )}
              </p>
              <div className="ilha-vitrine-fases">
                {(['spec', 'plano'] as const).map((etapa) => (
                  <span
                    key={etapa}
                    title={etapa === 'spec' ? 'SPEC' : 'plano'}
                    className={`mk-tecla ilha-vitrine-fase ${classeDaEtapa(vitrine.atividade?.estado ?? '', etapa)}`}
                  >
                    {etapa === 'spec' ? 'S' : 'P'}
                  </span>
                ))}
                {vitrine.atividade.fases.map((f) => (
                  <span
                    key={f.numero}
                    title={`${f.numero}. ${f.nome}${f.tentativa > 1 ? ` (tentativa ${f.tentativa})` : ''}`}
                    className={`mk-tecla ilha-vitrine-fase ${
                      f.estado === 'ok'
                        ? 'mk-tecla-ok'
                        : f.estado === 'em-curso'
                          ? 'mk-tecla-curso ilha-passo-pulsar'
                          : ''
                    }`}
                  >
                    {f.numero}
                    {f.tentativa > 1 ? `·v${f.tentativa}` : ''}
                  </span>
                ))}
              </div>
            </section>
          )}

          {secoes.has('cabine') && cabine && (
            <section className="ilha-vitrine-zona">
              <h2 className="mk-serigrafia">A CABINE</h2>
              <MiniaturaCabine quadro={cabine} aoAssumir={() => transporte.assumirCabine()} />
            </section>
          )}
        </>
      )}

      {/* G.13 §1 achado #1 / §2 item 5: `onPointerDown`, não `onClick` — o
          clique exige pressionar E soltar no MESMO elemento enquanto a
          janela troca de `focusable`/clique-através (a causa provável, do
          lado do main, é do Agente A); migalha no log para separar "o
          clique não chegou" de "o mouse saiu da zona" (achado de
          2026-09-10, entre 23:39 e 23:41: seis aberturas sem chegar ao
          palco). */}
      <button
        className="mk-chave ilha-vitrine-abrir"
        onPointerDown={() => {
          console.info('[obs] vitrine:abrir-pressionado')
          onAbrir()
        }}
      >
        abrir a Mikoshi
      </button>
    </div>
  )
}

export default Vitrine
