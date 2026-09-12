import { useEffect, useMemo, useRef, useState } from 'react'
import { startAuthentication, startRegistration } from '@simplewebauthn/browser'
import App from '../App'
import DockAtividade from '../ilha/DockAtividade'
import Espelho from '../ilha/Espelho'
import ToolCard from '../components/ToolCard'
import MiniaturaCabine from '../components/MiniaturaCabine'
import { useCabineMiniatura } from '../components/useCabineMiniatura'
import { useVitrine } from '../ilha/useVitrine'
import { useStatusLinha } from '../ilha/useStatusLinha'
import { useRelogioDeFase } from '../ilha/useRelogioDeFase'
import { montarFaixaAoVivo } from '../ilha/faixaAoVivo'
import { useZeladorMemoriaAlta } from '../observabilidade/zeladorUserTiming'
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
// O servidor (Fase 7b, docs/G9-CABINE.md §4 9.5, "o bolso") — o bolso não
// tem `location.host` útil (a página é embrulhada pelo Capacitor, servida
// de um esquema local), então quem diz onde fica a Mikoshi é este campo:
// `?servidor=` na URL (um link que o Jean recebeu) ou o que já foi salvo de
// uma visita anterior, com `location.host` como último recurso (o caso de
// sempre: a mesa aberta a partir do PRÓPRIO servidor que a serviu).
const CHAVE_SERVIDOR = 'mikoshi.mesa.servidor'
// Lembra qual das duas telas de entrada mostrar de novo depois de sair —
// 'passkey' pula direto para tentar a sessão pelo cookie (sem token na
// URL), do mesmo jeito que um token salvo pula a tela de login.
const CHAVE_MODO = 'mikoshi.mesa.modo'

function servidorInicial(): string {
  return (
    new URLSearchParams(location.search).get('servidor') ||
    localStorage.getItem(CHAVE_SERVIDOR) ||
    location.host
  )
}

/** `http://`/`https://` do servidor (não da página) — o bolso serve a página de um lugar e fala com a VPS de outro. */
function origemHttp(servidor: string): string {
  return `${location.protocol}//${servidor}`
}

/** `ws://` em HTTP, `wss://` em HTTPS. Sem `token`, a conexão depende do cookie de sessão da passkey (enviado pelo navegador sozinho, por já ser a mesma origem/domínio). */
function urlDoTransporte(servidor: string, token: string | null): string {
  const protocolo = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const base = `${protocolo}//${servidor}/ws`
  return token ? `${base}?token=${encodeURIComponent(token)}` : base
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

/** `GET /auth/estado` (src/main/autenticacao.ts) — decide qual tela de entrada mostrar (docs/G9-CABINE.md §4 9.5, entrega 2). */
async function buscarPasskeyDisponivel(servidor: string): Promise<boolean> {
  const resp = await fetch(`${origemHttp(servidor)}/auth/estado`, { credentials: 'include' })
  if (!resp.ok) throw new Error(`estado veio ${resp.status}`)
  const dados = (await resp.json()) as { passkey?: unknown }
  return dados.passkey === true
}

/** `credentials: 'include'` em toda chamada: o bolso fala com uma origem diferente da que serviu a página, e é o cookie de sessão que precisa ir e voltar. */
async function postJson(url: string, corpo?: unknown): Promise<unknown> {
  const resp = await fetch(url, {
    method: 'POST',
    credentials: 'include',
    headers: corpo === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: corpo === undefined ? undefined : JSON.stringify(corpo)
  })
  const dados = await resp.json().catch(() => ({}))
  if (!resp.ok) {
    const erro =
      dados && typeof dados === 'object' && 'erro' in dados
        ? String((dados as { erro: unknown }).erro)
        : `falhou (${resp.status})`
    throw new Error(erro)
  }
  return dados
}

/** A cerimônia de entrada inteira: opções do servidor → biometria do aparelho → verificação. */
async function entrarComPasskeyDeVerdade(servidor: string): Promise<void> {
  const origem = origemHttp(servidor)
  const opcoes = await postJson(`${origem}/auth/entrar/opcoes`)
  const resposta = await startAuthentication({
    optionsJSON: opcoes as Parameters<typeof startAuthentication>[0]['optionsJSON']
  })
  await postJson(`${origem}/auth/entrar/verificar`, resposta)
}

/** A cerimônia de cadastro inteira: código de uso único → opções → biometria → verificação. */
async function cadastrarPasskeyDeVerdade(servidor: string, codigo: string): Promise<void> {
  const origem = origemHttp(servidor)
  const opcoes = await postJson(`${origem}/auth/registrar/opcoes`, { codigo })
  const resposta = await startRegistration({
    optionsJSON: opcoes as Parameters<typeof startRegistration>[0]['optionsJSON']
  })
  await postJson(`${origem}/auth/registrar/verificar`, resposta)
}

/**
 * A mesa (docs/G9-CABINE.md §4 9.5): não é o overlay que mora sobre o
 * desktop do Jean — é uma página de navegador comum, com login e três
 * colunas. Ela nasce em três camadas por causa do próprio transporte: a
 * autenticação vem antes de existir qualquer WebSocket (`Mesa`), o
 * WebSocket precisa existir antes de qualquer componente poder chamar
 * `useTransporte` (`MesaConectada`, que monta o `TransporteProvider`), e só
 * então a UI de verdade pode assinar eventos (`MesaAutenticada`).
 *
 * Duas formas de entrar (Fase 7b): token (o de sempre, PC ou VPS sem
 * domínio) e passkey (só a VPS com domínio configurado — `TelaEntrada`
 * decide qual mostrar perguntando `GET /auth/estado`).
 */
function Mesa(): React.JSX.Element {
  const [servidor, setServidor] = useState<string>(servidorInicial)
  const [token, setToken] = useState<string | null>(tokenInicial)
  const [modoPasskey, setModoPasskey] = useState<boolean>(
    () => !tokenInicial() && localStorage.getItem(CHAVE_MODO) === 'passkey'
  )

  // Persistir `?servidor=`/`?token=` da URL e limpar a barra de endereço é
  // um EFEITO colateral — por isso não chama `setToken`/`setServidor` aqui
  // (o `useState` acima já leu o valor certo de primeira).
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const daUrlServidor = params.get('servidor')
    const daUrlToken = params.get('token')
    if (daUrlServidor) localStorage.setItem(CHAVE_SERVIDOR, daUrlServidor)
    if (daUrlToken) {
      localStorage.setItem(CHAVE_TOKEN, daUrlToken)
      localStorage.setItem(CHAVE_MODO, 'token')
    }
    if (daUrlServidor || daUrlToken) history.replaceState(null, '', location.pathname)
  }, [])

  function aoTrocarServidor(novo: string): void {
    localStorage.setItem(CHAVE_SERVIDOR, novo)
    setServidor(novo)
  }

  function aoEntrarComToken(t: string): void {
    localStorage.setItem(CHAVE_TOKEN, t)
    localStorage.setItem(CHAVE_MODO, 'token')
    setToken(t)
  }

  function aoEntrarComPasskey(): void {
    localStorage.setItem(CHAVE_MODO, 'passkey')
    setModoPasskey(true)
  }

  function aoSair(): void {
    localStorage.removeItem(CHAVE_TOKEN)
    localStorage.removeItem(CHAVE_MODO)
    setToken(null)
    setModoPasskey(false)
  }

  if (!token && !modoPasskey) {
    return (
      // `key={servidor}`: trocar de servidor precisa esquecer o resultado
      // de `GET /auth/estado` do servidor ANTERIOR (e o token/código que a
      // pessoa vinha digitando) — um remonte completo faz isso de graça,
      // sem `TelaEntrada` precisar resetar o próprio estado num `setState`
      // síncrono dentro do efeito (o que o `react-hooks/set-state-in-effect`
      // do eslint marca como uma cascata evitável).
      <TelaEntrada
        key={servidor}
        servidor={servidor}
        onTrocarServidor={aoTrocarServidor}
        onEntrarComToken={aoEntrarComToken}
        onEntrarComPasskey={aoEntrarComPasskey}
      />
    )
  }
  return <MesaConectada servidor={servidor} token={token} onSaida={aoSair} />
}

function TelaEntrada({
  servidor,
  onTrocarServidor,
  onEntrarComToken,
  onEntrarComPasskey
}: {
  servidor: string
  onTrocarServidor: (servidor: string) => void
  onEntrarComToken: (token: string) => void
  onEntrarComPasskey: () => void
}): React.JSX.Element {
  const [servidorCampo, setServidorCampo] = useState(servidor)
  // null = ainda perguntando ao servidor; depois disso, true/false decide
  // qual dos dois caminhos aparece (docs/G9-CABINE.md §4 9.5, entrega 2b).
  // Um servidor fora do ar ou sem CORS liberado cai em `false` — o caminho
  // que sempre funcionou (token) nunca fica bloqueado por uma falha de rede
  // na checagem.
  const [passkeyDisponivel, setPasskeyDisponivel] = useState<boolean | null>(null)
  const [tokenCampo, setTokenCampo] = useState('')
  const [mostrarCadastro, setMostrarCadastro] = useState(false)
  const [codigoCampo, setCodigoCampo] = useState('')
  const [mensagem, setMensagem] = useState<{ texto: string; tipo: 'erro' | 'aviso' } | null>(null)
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    // Sem reset síncrono de `passkeyDisponivel` aqui: o `key={servidor}` em
    // `Mesa` já remonta `TelaEntrada` inteira quando o servidor muda, então
    // o `useState(null)` do topo já começa "carregando" de novo sozinho —
    // este efeito só chama `setState` dentro do callback assíncrono, o
    // padrão que o eslint (`react-hooks/set-state-in-effect`) recomenda.
    let vivo = true
    buscarPasskeyDisponivel(servidor)
      .then((disponivel) => {
        if (vivo) setPasskeyDisponivel(disponivel)
      })
      .catch(() => {
        if (vivo) setPasskeyDisponivel(false)
      })
    return () => {
      vivo = false
    }
  }, [servidor])

  function usarServidor(): void {
    const s = servidorCampo.trim()
    if (s && s !== servidor) onTrocarServidor(s)
  }

  function entrarComToken(): void {
    const t = tokenCampo.trim()
    if (t) onEntrarComToken(t)
  }

  async function entrarComPasskey(): Promise<void> {
    setMensagem(null)
    setOcupado(true)
    try {
      await entrarComPasskeyDeVerdade(servidor)
      onEntrarComPasskey()
    } catch (err) {
      setMensagem({ texto: `não deu para entrar: ${(err as Error).message}`, tipo: 'erro' })
    } finally {
      setOcupado(false)
    }
  }

  async function cadastrarPasskey(): Promise<void> {
    const codigo = codigoCampo.trim()
    if (!codigo) return
    setMensagem(null)
    setOcupado(true)
    try {
      await cadastrarPasskeyDeVerdade(servidor, codigo)
      setMostrarCadastro(false)
      setCodigoCampo('')
      setMensagem({ texto: 'passkey cadastrada — toque em "entrar com passkey".', tipo: 'aviso' })
    } catch (err) {
      setMensagem({ texto: `cadastro recusado: ${(err as Error).message}`, tipo: 'erro' })
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="mesa-fundo mesa-login">
      <div className="mesa-login-cartao">
        <h1 className="mesa-login-titulo">MIKOSHI · MESA</h1>

        <div className="mesa-login-servidor">
          <input
            value={servidorCampo}
            onChange={(e) => setServidorCampo(e.target.value)}
            onBlur={usarServidor}
            onKeyDown={(e) => {
              if (e.key === 'Enter') usarServidor()
            }}
            placeholder="servidor (host)"
            className="mesa-login-input mesa-login-input-servidor"
            spellCheck={false}
            autoCapitalize="off"
          />
        </div>

        {passkeyDisponivel === null && <p className="mesa-login-texto">checando o servidor…</p>}

        {passkeyDisponivel === true && (
          <>
            <p className="mesa-login-texto">Entre com a biometria do aparelho.</p>
            <button onClick={entrarComPasskey} disabled={ocupado} className="mesa-login-botao">
              entrar com passkey
            </button>
            {!mostrarCadastro ? (
              <button
                onClick={() => setMostrarCadastro(true)}
                disabled={ocupado}
                className="mesa-login-botao mesa-login-botao-secundario"
              >
                cadastrar passkey
              </button>
            ) : (
              <div className="mesa-login-cadastro">
                <p className="mesa-login-texto">
                  Código gerado na VPS por <code>conversa.sh cadastrar-passkey</code>.
                </p>
                <input
                  value={codigoCampo}
                  onChange={(e) => setCodigoCampo(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void cadastrarPasskey()
                  }}
                  placeholder="código de cadastro"
                  className="mesa-login-input"
                  autoFocus
                  spellCheck={false}
                  autoCapitalize="off"
                />
                <button
                  onClick={() => void cadastrarPasskey()}
                  disabled={ocupado || !codigoCampo.trim()}
                  className="mesa-login-botao"
                >
                  confirmar código
                </button>
              </div>
            )}
          </>
        )}

        {passkeyDisponivel === false && (
          <>
            <p className="mesa-login-texto">
              O token vive em <code>~/Mikoshi/mesa-token.txt</code> (ou
              <code> ~/mikoshi-conversa/mesa-token.txt</code> na VPS), sorteado a cada boot.
            </p>
            <input
              type="password"
              autoFocus
              value={tokenCampo}
              onChange={(e) => setTokenCampo(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') entrarComToken()
              }}
              placeholder="token"
              className="mesa-login-input"
            />
            <button
              onClick={entrarComToken}
              disabled={!tokenCampo.trim()}
              className="mesa-login-botao"
            >
              entrar
            </button>
          </>
        )}

        {mensagem && (
          <p className={`mesa-login-mensagem mesa-login-mensagem-${mensagem.tipo}`}>
            {mensagem.texto}
          </p>
        )}
      </div>
    </div>
  )
}

/** Monta o transporte WS uma vez por credencial e o desfaz ao desmontar/trocar. */
function MesaConectada({
  servidor,
  token,
  onSaida
}: {
  servidor: string
  token: string | null
  onSaida: () => void
}): React.JSX.Element {
  const transporteRef = useRef<(Transporte & { fechar: () => void }) | null>(null)
  if (!transporteRef.current) {
    transporteRef.current = criarTransporteWs({ url: urlDoTransporte(servidor, token) })
  }

  useEffect(() => {
    return () => transporteRef.current?.fechar()
  }, [])

  return (
    <TransporteProvider transporte={transporteRef.current}>
      <MesaAutenticada onRecusado={onSaida} />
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
function MesaAutenticada({ onRecusado }: { onRecusado: () => void }): React.JSX.Element {
  const transporte = useTransporte()
  const [conexao, setConexao] = useState<EstadoConexao>('desconectado')
  const [modelo, setModelo] = useState<string | null>(null)
  const vitrine = useVitrine()
  const trabalho = useTrabalho()
  const cabine = useCabineMiniatura()
  // G.14 onda 3 (docs/G14-REVISAO-DO-FRONTEND.md §2 item 1): a faixa "ao
  // vivo" do cabeçalho do chat (App.tsx) vale "na mesa também" — os MESMOS
  // hooks que a Ilha usa (sem `runtime`: a mesa não tem microfone,
  // `useStatusLinha` aceita a ausência — ver o comentário lá) e a MESMA
  // fórmula (`faixaAoVivo.ts`), nunca uma segunda conta.
  const status = useStatusLinha()
  const relogio = useRelogioDeFase()
  // G.14 §7 (docs/G14-REVISAO-DO-FRONTEND.md §7): mesmo `useMemo` da Ilha —
  // deps nos campos de verdade lidos por `montarFaixaAoVivo`, não nos
  // objetos inteiros (`vitrine`/`status`, novos a cada render dos hooks).
  //
  // G.17 §D (docs/G17-DECISOES-NA-CONVERSA.md §D): a mesa não tem seleção
  // (sem card de várias atividades por aqui) — "a que ela mostra" é a MESMA
  // `vitrine.atividade` de sempre, só que `montarFaixaAoVivo` agora formata
  // como "arquiteta · apelido · fase N de M" em vez da `instrucao` crua.
  const faixaAoVivo = useMemo(
    () => montarFaixaAoVivo(vitrine, status.rotulo, status.cor, relogio, vitrine.atividade),
    [
      vitrine.atividade,
      vitrine.ferramenta,
      vitrine.modelo,
      vitrine.esforco,
      status.rotulo,
      status.cor,
      relogio.inicio,
      relogio.correndo
    ]
  )
  // Limpa o User Timing na hora quando o main avisa memória alta — mesma
  // função que a ilha chama (ver o comentário em `zeladorUserTiming.ts`).
  useZeladorMemoriaAlta()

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

  // Credencial recusada (fechamento 4401, ver transporteWs.ts): não adianta
  // insistir com a mesma credencial — volta para a tela de entrada.
  useEffect(() => {
    if (conexao === 'recusado') onRecusado()
  }, [conexao, onRecusado])

  const ROTULO_CONEXAO: Record<EstadoConexao, string> = {
    conectado: 'conectado',
    desconectado: 'reconectando…',
    recusado: 'credencial recusada'
  }

  return (
    <div className="mesa-fundo mesa-layout">
      <header className="mesa-faixa">
        <span className="mesa-mono mesa-faixa-nome">MIKOSHI · MESA</span>
        <span className={`mesa-mono mesa-faixa-conexao mesa-faixa-conexao-${conexao}`}>
          <span className="mesa-faixa-ponto" /> {ROTULO_CONEXAO[conexao]}
        </span>
        {modelo && (
          <span className="mesa-mono mesa-faixa-modelo">{modelo.replace(/^claude-/, '')}</span>
        )}
      </header>

      <div className="mesa-colunas">
        <aside className="mesa-coluna mesa-esquerda">
          <MiniaturaCabine quadro={cabine} />
          {trabalho.apelido ? (
            <Espelho
              apelido={trabalho.apelido}
              trabalho={trabalho}
              onAssumir={trabalho.assumirTerminal}
              // Arquivos da VPS são canal só-local (G.13, item 9) — a mesa
              // na web nunca lista/lê o disco do PC do Jean pela rede.
              mostrarVps={false}
            />
          ) : (
            <div className="mesa-vazio">
              <p>nenhum trabalho em andamento agora</p>
            </div>
          )}
        </aside>

        <main className="mesa-coluna mesa-centro">
          <App visivel agora={faixaAoVivo} />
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
