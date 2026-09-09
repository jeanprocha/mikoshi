import { useEffect, useRef, useState } from 'react'
import App from '../App'
import DockAtividade from '../ilha/DockAtividade'
import Espelho from '../ilha/Espelho'
import ToolCard from '../components/ToolCard'
import MiniaturaCabine from '../components/MiniaturaCabine'
import { useCabineMiniatura } from '../components/useCabineMiniatura'
import { useVitrine } from '../ilha/useVitrine'
import { useTrabalho } from '../ilha/useTrabalho'
import { TransporteProvider } from '../transporte/TransporteProvider'
import { useTransporte } from '../transporte/useTransporte'
import { criarTransporteWs } from '../transporte/transporteWs'
import type { Transporte } from '../transporte/tipo'
// Ordem importa: mesa.css sobrescreve a GEOMETRIA de `.ilha-espelho`/
// `.ilha-dock` (ver comentário no topo de mesa.css) — precisa carregar
// depois de ilha.css para vencer o empate de especificidade.
import '../ilha/ilha.css'
import './mesa.css'

const CHAVE_TOKEN = 'mikoshi.mesa.token'

/** `ws://` em HTTP, `wss://` em HTTPS — a mesa nunca hardcoda a porta: o WS mora no MESMO host que serviu a página (docs/G9-CABINE.md §4 9.5). */
function urlDoTransporte(token: string): string {
  const protocolo = location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocolo}//${location.host}/ws?token=${encodeURIComponent(token)}`
}

/**
 * Lido UMA vez, de forma síncrona, no `useState(tokenInicial)` de `Mesa` —
 * não num `useEffect` que chamaria `setState` depois do primeiro render (a
 * regra `react-hooks/set-state-in-effect` do eslint marca isso como uma
 * cascata evitável). Prioridade: `?token=` na URL (link que o Jean recebeu)
 * > o que já estava guardado de uma visita anterior.
 */
function tokenInicial(): string | null {
  return new URLSearchParams(location.search).get('token') ?? localStorage.getItem(CHAVE_TOKEN)
}

/**
 * A mesa (docs/G9-CABINE.md §4 9.5): não é o overlay que mora sobre o
 * desktop do Jean — é uma página de navegador comum, com login por token e
 * três colunas. Ela nasce em três camadas por causa do próprio transporte:
 * o token vem antes de existir qualquer WebSocket (`Mesa`), o WebSocket
 * precisa existir antes de qualquer componente poder chamar `useTransporte`
 * (`MesaConectada`, que monta o `TransporteProvider`), e só então a UI de
 * verdade pode assinar eventos (`MesaAutenticada`).
 */
function Mesa(): React.JSX.Element {
  const [token, setToken] = useState<string | null>(tokenInicial)

  // Persistir o token da URL e limpar a barra de endereço é um EFEITO
  // colateral (não recalcula o `token` que o `useState` acima já acertou de
  // primeira) — por isso não chama `setToken` aqui. Um token na URL não
  // deveria sobreviver no histórico do navegador nem num link reenviado sem
  // querer.
  useEffect(() => {
    const daUrl = new URLSearchParams(location.search).get('token')
    if (daUrl) {
      localStorage.setItem(CHAVE_TOKEN, daUrl)
      history.replaceState(null, '', location.pathname)
    }
  }, [])

  function aoTrocarToken(): void {
    localStorage.removeItem(CHAVE_TOKEN)
    setToken(null)
  }

  if (!token) return <TelaLogin onEntrar={(t) => setToken(t)} />
  return <MesaConectada token={token} onTokenRecusado={aoTrocarToken} />
}

function TelaLogin({ onEntrar }: { onEntrar: (token: string) => void }): React.JSX.Element {
  const [valor, setValor] = useState('')

  function entrar(): void {
    const token = valor.trim()
    if (!token) return
    localStorage.setItem(CHAVE_TOKEN, token)
    onEntrar(token)
  }

  return (
    <div className="mesa-fundo mesa-login">
      <div className="mesa-login-cartao">
        <h1 className="mesa-login-titulo">MIKOSHI · MESA</h1>
        <p className="mesa-login-texto">
          O token vive em <code>~/Mikoshi/mesa-token.txt</code>, sorteado a cada boot do app no PC
          do Jean.
        </p>
        <input
          type="password"
          autoFocus
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') entrar()
          }}
          placeholder="token"
          className="mesa-login-input"
        />
        <button onClick={entrar} disabled={!valor.trim()} className="mesa-login-botao">
          Entrar
        </button>
      </div>
    </div>
  )
}

/** Monta o transporte WS uma vez por token e o desfaz ao desmontar/trocar de token. */
function MesaConectada({
  token,
  onTokenRecusado
}: {
  token: string
  onTokenRecusado: () => void
}): React.JSX.Element {
  const transporteRef = useRef<(Transporte & { fechar: () => void }) | null>(null)
  if (!transporteRef.current) {
    transporteRef.current = criarTransporteWs({ url: urlDoTransporte(token) })
  }

  useEffect(() => {
    return () => transporteRef.current?.fechar()
  }, [])

  return (
    <TransporteProvider transporte={transporteRef.current}>
      <MesaAutenticada onTokenRecusado={onTokenRecusado} />
    </TransporteProvider>
  )
}

type EstadoConexao = 'conectado' | 'desconectado' | 'recusado'

/**
 * A UI de verdade — só existe depois do `TransporteProvider` acima, porque
 * `useVitrine`/`useTrabalho`/`App` chamam `useTransporte()` (docs/G9-CABINE.md
 * §4 9.5, entrega 1: "todo `window.mikoshi.*` do renderer passa a vir de
 * `useTransporte()`").
 */
function MesaAutenticada({ onTokenRecusado }: { onTokenRecusado: () => void }): React.JSX.Element {
  const transporte = useTransporte()
  const [conexao, setConexao] = useState<EstadoConexao>('desconectado')
  const [modelo, setModelo] = useState<string | null>(null)
  const vitrine = useVitrine()
  const trabalho = useTrabalho()
  const cabine = useCabineMiniatura()

  useEffect(() => {
    return transporte.onEvent((evt) => {
      if (evt.kind === 'transporte') setConexao(evt.estado)
      else if (evt.kind === 'session-init') setModelo(evt.model)
      else if (evt.kind === 'modelo-trocado') setModelo(evt.modelo)
    })
  }, [transporte])

  // A mesa conta como consumidor da miniatura (docs/G9-CABINE.md §4 9.3)
  // enquanto a ABA está visível, não enquanto o componente está montado — a
  // mesa fica aberta o dia inteiro numa aba do navegador do Jean, então é a
  // visibilidade dela (minimizada, outra aba na frente) que decide se vale
  // pagar o SSH da cabine, não o React desmontar (o que só aconteceria ao
  // fechar a aba de vez, tarde demais para avisar o servidor educadamente).
  useEffect(() => {
    function avisar(): void {
      transporte.observarCabine(document.visibilityState === 'visible')
    }
    avisar()
    document.addEventListener('visibilitychange', avisar)
    return () => {
      document.removeEventListener('visibilitychange', avisar)
      transporte.observarCabine(false)
    }
  }, [transporte])

  // Token recusado (fechamento 4401, ver transporteWs.ts): não adianta
  // insistir com o mesmo token — volta para a tela de login.
  useEffect(() => {
    if (conexao === 'recusado') onTokenRecusado()
  }, [conexao, onTokenRecusado])

  const ROTULO_CONEXAO: Record<EstadoConexao, string> = {
    conectado: 'conectado',
    desconectado: 'reconectando…',
    recusado: 'token recusado'
  }

  return (
    <div className="mesa-fundo mesa-layout">
      <header className="mesa-faixa">
        <span className="mesa-mono mesa-faixa-nome">MIKOSHI · MESA</span>
        <span className={`mesa-mono mesa-faixa-conexao mesa-faixa-conexao-${conexao}`}>
          <span className="mesa-faixa-ponto" /> {ROTULO_CONEXAO[conexao]}
        </span>
        {modelo && <span className="mesa-mono mesa-faixa-modelo">{modelo.replace(/^claude-/, '')}</span>}
      </header>

      <div className="mesa-colunas">
        <aside className="mesa-coluna mesa-esquerda">
          <MiniaturaCabine quadro={cabine} />
          {trabalho.apelido ? (
            <Espelho
              apelido={trabalho.apelido}
              trabalho={trabalho}
              onAssumir={trabalho.assumirTerminal}
            />
          ) : (
            <div className="mesa-vazio">
              <p>nenhum trabalho em andamento agora</p>
            </div>
          )}
        </aside>

        <main className="mesa-coluna mesa-centro">
          <App visivel />
        </main>

        <aside className="mesa-coluna mesa-direita">
          {vitrine.pendencias.length > 0 && (
            <section className="mesa-pendencias">
              <h2 className="mesa-mono mesa-pendencias-titulo">PENDÊNCIAS</h2>
              {vitrine.pendencias.map((p) => (
                <ToolCard
                  key={p.request.id}
                  request={p.request}
                  state={p.estado}
                  onRespond={transporte.respondTool}
                />
              ))}
            </section>
          )}
          {vitrine.atividade ? (
            <DockAtividade
              atividade={vitrine.atividade}
              rodando={trabalho.rodando}
              onInterromper={trabalho.interromper}
            />
          ) : (
            vitrine.pendencias.length === 0 && (
              <div className="mesa-vazio">
                <p>nenhuma atividade ativa agora</p>
              </div>
            )
          )}
        </aside>
      </div>
    </div>
  )
}

export default Mesa
