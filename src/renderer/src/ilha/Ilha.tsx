import { useEffect, useRef, useState } from 'react'
import App from '../App'
import { useMikoshiRuntime } from './useMikoshiRuntime'
import { useStatusLinha } from './useStatusLinha'
import './ilha.css'

type Modo = 'repouso' | 'dropdown' | 'chat'

/**
 * A ilha (docs/G7.7-OVERLAY.md): a janela principal agora cobre a tela
 * inteira e fica clique-através por padrão — isto é o que decide, a cada
 * instante, se ela está fingindo não existir, mostrando o dropdown mínimo,
 * ou com o chat aberto.
 *
 * `App` fica sempre montado (só o `visivel` muda) — é ele quem segura o
 * histórico da conversa; desmontar ao fechar o chat o perderia. O áudio
 * (microfone, escuta contínua) mora num hook à parte (`useMikoshiRuntime`)
 * justamente para funcionar com o chat fechado — Ctrl+Espaço e "Mikoshi"
 * não podem depender do painel estar aberto.
 */
export default function Ilha(): React.JSX.Element {
  const [modo, setModo] = useState<Modo>('repouso')
  const [abrirConfigSinal, setAbrirConfigSinal] = useState(0)
  const runtime = useMikoshiRuntime()
  const status = useStatusLinha(runtime)
  const zonaRef = useRef<HTMLDivElement>(null)

  // Chat aberto: janela interativa e focável o tempo todo (não só sobre o
  // hover) — precisa funcionar mesmo quando o pedido vem de fora (bandeja,
  // clique no orb, lembrete). Fechado: volta a ser clique-através.
  useEffect(() => {
    if (modo === 'chat') {
      window.mikoshi.definirHoverJanela(true)
      window.mikoshi.focarChat()
    } else if (modo === 'repouso') {
      window.mikoshi.definirHoverJanela(false)
      window.mikoshi.desfocarChat()
    }
    // 'dropdown' é controlado pelo hover do próprio gatilho, não por aqui.
  }, [modo])

  // Pedido de fora (bandeja, orb, lembrete) para abrir o chat.
  useEffect(() => {
    return window.mikoshi.onEvent((evt) => {
      if (evt.kind === 'abrir-chat') setModo('chat')
    })
  }, [])

  useEffect(() => {
    function aoTeclado(e: KeyboardEvent): void {
      if (e.key === 'Escape' && modo === 'chat') setModo('repouso')
    }
    window.addEventListener('keydown', aoTeclado)
    return () => window.removeEventListener('keydown', aoTeclado)
  }, [modo])

  function aoEntrarNaZona(): void {
    if (modo !== 'chat') window.mikoshi.definirHoverJanela(true)
  }

  function aoSairDaZona(): void {
    if (modo === 'dropdown') setModo('repouso')
    // Em 'chat', sair só volta o clique-através fora da ilha (o painel
    // continua aberto — só Esc/botão fecha, decisão do Jean).
    if (modo !== 'chat') window.mikoshi.definirHoverJanela(false)
  }

  function abrirDropdown(): void {
    if (modo === 'repouso') setModo('dropdown')
  }

  function abrirChat(): void {
    setModo('chat')
  }

  function abrirSeletorDireto(): void {
    setModo('chat')
    setAbrirConfigSinal((n) => n + 1)
  }

  function fecharChat(): void {
    setModo('repouso')
  }

  return (
    <div className="ilha-raiz">
      <div
        ref={zonaRef}
        className={`ilha-zona ilha-zona-${modo}`}
        onMouseEnter={aoEntrarNaZona}
        onMouseLeave={aoSairDaZona}
      >
        {modo !== 'chat' && (
          <div className="ilha-gatilho" onMouseEnter={abrirDropdown} title={status.rotulo}>
            <span
              className={[
                'ilha-gatilho-barra',
                `ilha-cor-${status.cor}`,
                modo === 'dropdown' ? 'ilha-gatilho-barra-ativa' : '',
                status.pulsante ? 'ilha-linha-pulsante' : '',
                status.intenso ? 'ilha-linha-intensa' : ''
              ]
                .filter(Boolean)
                .join(' ')}
            />
          </div>
        )}

        {modo === 'dropdown' && (
          <div className="mikoshi-materializar ilha-dropdown">
            <button className="ilha-dropdown-botao" onClick={abrirChat}>
              💬 Abrir o chat
            </button>
            <button className="ilha-dropdown-botao" onClick={abrirSeletorDireto}>
              🎚️ Selecionar dispositivo
            </button>
            <button
              className={`ilha-dropdown-botao ${runtime.escuta ? 'ilha-dropdown-botao-ativo' : ''}`}
              onClick={() => void runtime.alternarEscuta()}
              disabled={runtime.vozEstado !== 'pronto'}
            >
              {runtime.escuta ? '👂 ouvindo — clique para desligar' : '👂 ativar "ouvindo"'}
            </button>
          </div>
        )}

        {/* `key` fixo: sem ele, o div do gatilho/dropdown aparecendo e
            sumindo antes deste na árvore desloca o índice dele a cada troca
            de modo, e o React (sem key) reconcilia por posição — remontaria
            o <App> e apagaria o histórico da conversa toda vez que o chat
            fechasse. Com a key, o React sabe que é sempre o MESMO nó. */}
        <div key="chat" className="ilha-chat">
          {modo === 'chat' && (
            <button className="ilha-chat-fechar" onClick={fecharChat} title="Fechar (Esc)">
              ✕
            </button>
          )}
          <App runtime={runtime} visivel={modo === 'chat'} abrirConfigSinal={abrirConfigSinal} />
        </div>
      </div>
    </div>
  )
}
