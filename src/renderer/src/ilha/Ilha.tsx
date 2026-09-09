import { useEffect, useRef, useState } from 'react'
import App from '../App'
import Vitrine from './Vitrine'
import Ajustes from './Ajustes'
import Espelho from './Espelho'
import DockAtividade from './DockAtividade'
import { useMikoshiRuntime } from './useMikoshiRuntime'
import { useStatusLinha } from './useStatusLinha'
import { useVitrine } from './useVitrine'
import { useTrabalho } from './useTrabalho'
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
  // abrir atividade nenhuma). A dock (direita) é mais estrita: só existe
  // com atividade ativa de verdade (fases, checklist).
  const trabalho = useTrabalho()
  const zonaRef = useRef<HTMLDivElement>(null)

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

  return (
    <div className="ilha-raiz">
      <div
        ref={zonaRef}
        className={`ilha-zona ilha-zona-${modo}`}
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
          <Vitrine vitrine={vitrine} rotuloStatus={status.rotulo} onAbrir={abrirPalco} />
        )}

        {/* O véu (docs/G7.8-PALCO.md §7.8.3): escurece o desktop sem tocá-lo
            (só opacity — não usa mikoshi-materializar, que borra e escala).
            Irmão da coluna de chat (abaixo), não ancestral: clicar na coluna
            nunca borbulha até aqui, então fechar só acontece fora dela. */}
        {modo === 'palco' && <div className="ilha-veu" onClick={fecharPalco} />}

        {/* O modo trabalho (docs/G7.8-PALCO.md §7.8.5): espelho à esquerda —
            mesmo canto dos ajustes; quando os dois disputam o lugar, ajustes
            pinta por cima (a ordem no DOM decide, sem precisar de z-index).
            O espelho aparece com QUALQUER sessão de trabalho (discovery
            avulso inclusive); a dock, à direita, só com atividade de
            verdade (fases/checklist). */}
        {modo === 'palco' && trabalho.apelido && (
          <Espelho
            apelido={trabalho.apelido}
            trabalho={trabalho}
            onAssumir={() => {
              trabalho.assumirTerminal()
              fecharPalco()
            }}
          />
        )}

        {modo === 'palco' && ajustesAberto && (
          <Ajustes runtime={runtime} onFechar={() => setAjustesAberto(false)} />
        )}

        {modo === 'palco' && vitrine.atividade && (
          <DockAtividade
            atividade={vitrine.atividade}
            rodando={trabalho.rodando}
            onInterromper={trabalho.interromper}
          />
        )}

        {/* `key` fixo: sem ele, o div do gatilho/dropdown/véu aparecendo e
            sumindo antes deste na árvore desloca o índice dele a cada troca
            de modo, e o React (sem key) reconcilia por posição — remontaria
            o <App> e apagaria o histórico da conversa toda vez que o palco
            fechasse. Com a key, o React sabe que é sempre o MESMO nó. */}
        <div key="chat" className={`ilha-chat ${modo === 'palco' ? 'ilha-chat-palco' : ''}`}>
          {modo === 'palco' && (
            <button className="ilha-chat-fechar" onClick={fecharPalco} title="Fechar (Esc)">
              ✕
            </button>
          )}
          <App
            runtime={runtime}
            visivel={modo === 'palco'}
            onAbrirAjustes={() => setAjustesAberto((v) => !v)}
          />
        </div>
      </div>
    </div>
  )
}
