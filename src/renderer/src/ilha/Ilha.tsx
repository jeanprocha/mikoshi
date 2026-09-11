import { useEffect, useRef, useState } from 'react'
import App from '../App'
import Vitrine from './Vitrine'
import Ajustes from './Ajustes'
import Espelho from './Espelho'
import LinhaDePassos from './LinhaDePassos'
import Trilho from './Trilho'
import PainelAgora from './PainelAgora'
import PainelAvisos from './PainelAvisos'
import MiniaturaCabine from '../components/MiniaturaCabine'
import { useCabineMiniatura } from '../components/useCabineMiniatura'
import { useMikoshiRuntime } from './useMikoshiRuntime'
import { useStatusLinha } from './useStatusLinha'
import { useVitrine } from './useVitrine'
import { useTrabalho } from './useTrabalho'
import { useRelogioDeFase } from './useRelogioDeFase'
import { useTransporte } from '../transporte/useTransporte'
import { transporteIpc } from '../transporte/transporteIpc'
import './ilha.css'

type Modo = 'repouso' | 'vitrine' | 'palco'

/**
 * A ilha (docs/G7.7-OVERLAY.md): a janela principal agora cobre a tela
 * inteira e fica clique-através por padrão — isto é o que decide, a cada
 * instante, se ela está fingindo não existir, mostrando a vitrine (status,
 * pendências, atividade — docs/G7.8-PALCO.md §6), ou com o palco aberto
 * (o véu + a coluna de chat, §7.8.3).
 *
 * `App` fica sempre montado (só o `visivel` muda) — é ele quem segura o
 * histórico da conversa; desmontar ao fechar o palco o perderia. O áudio
 * (microfone, escuta contínua) mora num hook à parte (`useMikoshiRuntime`)
 * justamente para funcionar com o palco fechado — Ctrl+Espaço e "Mikoshi"
 * não podem depender do painel estar aberto.
 */
export default function Ilha(): React.JSX.Element {
  const [modo, setModo] = useState<Modo>('repouso')
  const [ajustesAberto, setAjustesAberto] = useState(false)
  const runtime = useMikoshiRuntime()
  const status = useStatusLinha(runtime)
  const vitrine = useVitrine()
  // O modo trabalho (docs/G7.8-PALCO.md §7.8.5): o espelho (esquerda)
  // descobre sozinho qual projeto acompanhar — inclusive fora de uma
  // atividade (discovery/trabalhar_no_projeto avulsos rodam pela ponte sem
  // abrir atividade nenhuma). O Trilho (direita) é mais estrito: PENDÊNCIAS/
  // O AGORA leem de useVitrine/useTrabalho direto, sem depender do espelho.
  const trabalho = useTrabalho()
  // Um relógio só (docs/G11-LINHA-DE-PASSOS.md §3): chamado aqui, uma vez,
  // e descido por prop tanto para a LinhaDePassos (o mostrador) quanto para
  // o Trilho ("há mm:ss" de O AGORA) — duas leituras da MESMA contagem, não
  // dois `setInterval` em paralelo.
  const relogio = useRelogioDeFase()
  const transporte = useTransporte()
  const cabine = useCabineMiniatura()
  const zonaRef = useRef<HTMLDivElement>(null)

  // A miniatura da cabine no palco (docs/G9-CABINE.md §4 9.3): a vitrine
  // já cuida do próprio ciclo (monta/desmonta com o hover); o palco precisa
  // do seu — sem isto, a cabine ficaria muda assim que o Jean abrisse o
  // painel de chat (a Vitrine desmonta ao trocar de modo).
  useEffect(() => {
    if (modo !== 'palco') return
    transporte.observarCabine(true)
    return () => transporte.observarCabine(false)
  }, [modo, transporte])

  // Sem isto, reabrir o app com uma atividade em andamento deixava a
  // vitrine/dock cegas até a próxima transição de fase (evento 'atividade'
  // só é emitido em mudança, nunca no boot).
  useEffect(() => {
    transporteIpc.pedirAtividadeAtiva()
  }, [])

  // Migalha para o log (docs/G7.8-PALCO.md §7.8.5): o Jean tem content
  // protection ligado, nunca consegue tirar print da ilha — isto é como eu
  // confirmo pelo log (auditoria 'ui-observado') o que a UI realmente
  // mostrou, sem depender de screenshot.
  useEffect(() => {
    console.info(`[obs] ilha:modo=${modo}`)
  }, [modo])

  // Palco aberto: janela interativa e focável o tempo todo (não só sobre o
  // hover) — precisa funcionar mesmo quando o pedido vem de fora (bandeja,
  // clique no orb, lembrete). Fechado: volta a ser clique-através.
  useEffect(() => {
    if (modo === 'palco') {
      transporteIpc.definirHoverJanela(true)
      transporteIpc.focarChat()
    } else if (modo === 'repouso') {
      transporteIpc.definirHoverJanela(false)
      transporteIpc.desfocarChat()
    }
    // 'vitrine' é controlada pelo hover do próprio gatilho, não por aqui.
  }, [modo])

  // Pedido de fora (bandeja, orb, lembrete) para abrir o palco.
  useEffect(() => {
    return transporteIpc.onEvent((evt) => {
      if (evt.kind === 'abrir-chat') setModo('palco')
    })
  }, [])

  // Esc em camadas: com os ajustes abertos, o primeiro Esc fecha só eles —
  // o palco (e o chat por trás) continuam. Só o Esc seguinte fecha o palco.
  useEffect(() => {
    function aoTeclado(e: KeyboardEvent): void {
      if (e.key !== 'Escape' || modo !== 'palco') return
      if (ajustesAberto) setAjustesAberto(false)
      else setModo('repouso')
    }
    window.addEventListener('keydown', aoTeclado)
    return () => window.removeEventListener('keydown', aoTeclado)
  }, [modo, ajustesAberto])

  function aoEntrarNaZona(): void {
    if (modo !== 'palco') transporteIpc.definirHoverJanela(true)
  }

  function aoSairDaZona(): void {
    // Migalha para o log (G.13 §2 item 5): separa "o clique não chegou" de
    // "o mouse saiu da zona" na auditoria do bug "abrir a Mikoshi não
    // funciona a partir da segunda vez" (docs/G13-PALCO-NO-USO-REAL.md §1).
    console.info(`[obs] ilha:zona-saiu modo=${modo}`)
    if (modo === 'vitrine') setModo('repouso')
    // Em 'palco', sair só volta o clique-através fora da ilha (o painel
    // continua aberto — só Esc/véu/botão fecha, decisão do Jean).
    if (modo !== 'palco') transporteIpc.definirHoverJanela(false)
  }

  function abrirVitrine(): void {
    if (modo === 'repouso') setModo('vitrine')
  }

  function abrirPalco(): void {
    setModo('palco')
  }

  function fecharPalco(): void {
    setModo('repouso')
    setAjustesAberto(false)
  }

  // G.13 §2 item 1: o card de fases só existe com atividade ACOMPANHADA —
  // nem concluída, nem cancelada, nem só registrada (essas três não têm
  // fase nenhuma para mostrar, e "registrada" nem é a atividade ativa do
  // projeto). Sem ele, a grade do palco precisa subir as três colunas para
  // ocupar a linha 1 também (ver `.ilha-zona-palco-sem-fases` em ilha.css) —
  // senão sobra um buraco de `gap` onde a fileira estaria.
  const atividadeAcompanhada =
    vitrine.atividade != null &&
    vitrine.atividade.estado !== 'concluida' &&
    vitrine.atividade.estado !== 'cancelada' &&
    vitrine.atividade.estado !== 'registrada'

  return (
    <div className="ilha-raiz">
      <div
        ref={zonaRef}
        className={[
          'ilha-zona',
          `ilha-zona-${modo}`,
          modo === 'palco' && !atividadeAcompanhada ? 'ilha-zona-palco-sem-fases' : '',
          // O trilho só monta com pendência de verdade (ver o comentário
          // perto do <Trilho> abaixo) — sem ele a terceira coluna da grade
          // precisa sumir também, senão sobra uma faixa vazia de 416px.
          modo === 'palco' && vitrine.pendencias.length === 0 ? 'ilha-zona-palco-sem-trilho' : ''
        ]
          .filter(Boolean)
          .join(' ')}
        onMouseEnter={aoEntrarNaZona}
        onMouseLeave={aoSairDaZona}
      >
        {modo !== 'palco' && (
          <div className="ilha-gatilho" onMouseEnter={abrirVitrine} title={status.rotulo}>
            <span
              className={[
                'ilha-gatilho-barra',
                `ilha-cor-${status.cor}`,
                modo === 'vitrine' ? 'ilha-gatilho-barra-ativa' : '',
                status.pulsante ? 'ilha-linha-pulsante' : '',
                status.intenso ? 'ilha-linha-intensa' : ''
              ]
                .filter(Boolean)
                .join(' ')}
            />
          </div>
        )}

        {modo === 'vitrine' && (
          <Vitrine
            vitrine={vitrine}
            rotuloStatus={status.rotulo}
            corStatus={status.cor}
            onAbrir={abrirPalco}
          />
        )}

        {/* O véu (docs/G7.8-PALCO.md §7.8.3): escurece o desktop sem tocá-lo
            (só opacity — não usa mikoshi-materializar, que borra e escala).
            Irmão da coluna de chat (abaixo), não ancestral: clicar na coluna
            nunca borbulha até aqui, então fechar só acontece fora dela. */}
        {modo === 'palco' && <div className="ilha-veu" onClick={fecharPalco} />}

        {/* A grade do palco (docs/G11-LINHA-DE-PASSOS.md §3): `ilha-zona-palco`
            vira o próprio container CSS Grid (380 / centro / 416, calha 14,
            margem 48 — ver ilha.css) — a fileira de passos, a coluna
            esquerda, o chat (abaixo) e o trilho são todos filhos diretos
            dela, cada um dizendo em que célula entra pela própria classe.
            G.13 §2 item 1: só monta com atividade ACOMPANHADA — sem isso a
            fileira de 16 teclas apagadas ocupava o topo o dia inteiro
            (queixa #6 do Jean); `ilha-zona-palco-sem-fases` (acima) cuida do
            resto da grade quando ela não está aqui. */}
        {modo === 'palco' && atividadeAcompanhada && (
          <LinhaDePassos atividade={vitrine.atividade} tempo={relogio.tempo} />
        )}

        {/* Esquerda: a cabine (só com quadro) e o espelho (só com sessão) —
            mesmo canto dos ajustes; quando os dois disputam o lugar, ajustes
            pinta por cima (a ordem no DOM decide, sem precisar de z-index).
            O espelho aparece com QUALQUER sessão de trabalho (discovery
            avulso inclusive). */}
        {modo === 'palco' && (
          <div className="ilha-esquerda">
            {cabine && (
              <div className="mk-painel ilha-cabine">
                <div className="ilha-cabine-cabecalho">
                  <span className="mk-serigrafia">cabine</span>
                  <span className="ilha-cabine-selo">
                    <span className="mk-led mk-led-ciano" />
                    <span className="mk-pin">ao vivo</span>
                  </span>
                </div>
                <MiniaturaCabine quadro={cabine} aoAssumir={() => transporte.assumirCabine()} />
              </div>
            )}
              <Espelho
                apelido={trabalho.apelido}
                trabalho={trabalho}
                onAssumir={() => {
                  trabalho.assumirTerminal()
                  fecharPalco()
                }}
              />
          </div>
        )}

        {modo === 'palco' && ajustesAberto && (
          <Ajustes runtime={runtime} onFechar={() => setAjustesAberto(false)} />
        )}

        {/* Direita: o trilho — só PENDÊNCIAS agora. O AGORA e AVISOS
            viraram abas da dock lateral do próprio card do chat (mais perto
            de onde o Jean já está olhando); por isso o trilho só monta com
            pendência de verdade — sem ela a coluna inteira some
            (`ilha-zona-palco-sem-trilho` em ilha.css cuida da grade). */}
        {modo === 'palco' && vitrine.pendencias.length > 0 && <Trilho vitrine={vitrine} />}

        {/* `key` fixo: sem ele, o div do gatilho/dropdown/véu aparecendo e
            sumindo antes deste na árvore desloca o índice dele a cada troca
            de modo, e o React (sem key) reconcilia por posição — remontaria
            o <App> e apagaria o histórico da conversa toda vez que o palco
            fechasse. Com a key, o React sabe que é sempre o MESMO nó. */}
        <div key="chat" className={`ilha-chat ${modo === 'palco' ? 'ilha-chat-palco' : ''}`}>
          {/* O botão flutuante saiu daqui (docs/G11 §3): a chave "fechar"
              agora mora no cabeçalho do próprio App, ao lado de MIKOSHI
              (App.tsx, Agente B). PENDÊNCIAS também saiu do fluxo do chat —
              `pendenciasForaDoChat` avisa o App para só deixar o marcador de
              uma linha, o cartão de verdade mora no Trilho. `dock` dá ao App
              o conteúdo das abas avisos/o agora — ele mesmo não sabe montar
              PainelAvisos/PainelAgora (a mesa não tem runtime nem esses
              hooks), só recebe prontos daqui. */}
          <App
            runtime={runtime}
            visivel={modo === 'palco'}
            pendenciasForaDoChat={true}
            dock={{
              agora: (
                <PainelAgora
                  vitrine={vitrine}
                  rotuloStatus={status.rotulo}
                  corStatus={status.cor}
                  tempo={relogio.tempo}
                  rodando={trabalho.rodando}
                  onInterromper={trabalho.interromper}
                  runtime={runtime}
                  onAbrirAjustes={() => setAjustesAberto((v) => !v)}
                  onFechar={fecharPalco}
                />
              ),
              avisos: {
                conteudo: <PainelAvisos avisos={vitrine.avisos} />,
                ems: vitrine.avisos.map((a) => a.em)
              }
            }}
          />
        </div>
      </div>
    </div>
  )
}
