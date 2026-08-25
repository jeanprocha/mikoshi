import { useCallback, useEffect, useRef, useState } from 'react'
import type { ResumoAtividade, ResumoContexto, ResumoOrcamento, SinalAudio, ToolRequest, VozEstado } from '../../shared/types'
import ToolCard from './components/ToolCard'
import Markdown from './components/Markdown'
import BarraVoz from './components/BarraVoz'
import SeletorMicrofone from './components/SeletorMicrofone'
import { Gravador } from './audio/gravador'
import { Reprodutor } from './audio/reprodutor'
import { OuvinteDoPc } from './audio/ouvinteDoPc'

const CHAVE_MIC = 'mikoshi.microfone'
const CHAVE_PROC = 'mikoshi.processamento'
const CHAVE_ESCUTA = 'mikoshi.escuta'
/** Cap defensivo: sessões de voz longas nunca disparam 'nova-conversa'. */
const ITENS_MAX = 400

function base64ParaBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes.buffer
}

type ChatItem =
  | { id: number; kind: 'user'; text: string; porVoz?: boolean }
  | { id: number; kind: 'assistant'; text: string; done: boolean }
  | { id: number; kind: 'tool'; request: ToolRequest; state: 'pending' | 'approved' | 'denied' }
  | { id: number; kind: 'note'; text: string; error?: boolean }

let nextId = 1

function App(): React.JSX.Element {
  const [items, setItems] = useState<ChatItem[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [activity, setActivity] = useState<string | null>(null)
  const [cost, setCost] = useState(0)
  const [model, setModel] = useState<string | null>(null)
  /** Por que o roteador escolheu este modelo — vira o tooltip do chip. */
  const [motivoModelo, setMotivoModelo] = useState<string>()
  const bottomRef = useRef<HTMLDivElement>(null)

  const [vozEstado, setVozEstado] = useState<VozEstado>('parado')
  const [vozDetalhe, setVozDetalhe] = useState<string>()
  // Falha de microfone é independente do sidecar: uma não pode mascarar a outra.
  const [micErro, setMicErro] = useState<string>()
  const [configAberta, setConfigAberta] = useState(false)
  const [micAtivo, setMicAtivo] = useState<string | null>(null)
  const [processamento, setProcessamento] = useState(
    () => localStorage.getItem(CHAVE_PROC) === 'true'
  )
  const [escuta, setEscuta] = useState(() => localStorage.getItem(CHAVE_ESCUTA) === 'true')
  const [gravando, setGravando] = useState(false)
  const [falando, setFalando] = useState(false)
  const [nivel, setNivel] = useState(0)
  const [mudo, setMudo] = useState(false)
  const [autostart, setAutostart] = useState(false)
  const [orcamento, setOrcamento] = useState<ResumoOrcamento | null>(null)
  const [contexto, setContexto] = useState<ResumoContexto | null>(null)
  const [percebendoContexto, setPercebendoContexto] = useState(true)
  const [atividade, setAtividade] = useState<ResumoAtividade>(null)
  const [editandoLimite, setEditandoLimite] = useState(false)
  const [limiteDraft, setLimiteDraft] = useState('')
  const gravadorRef = useRef<Gravador | null>(null)
  const reprodutorRef = useRef<Reprodutor | null>(null)
  const ouvinteRef = useRef<OuvinteDoPc | null>(null)
  const [nivelPc, setNivelPc] = useState(0)
  /** Sentido em uso agora ("ouvindo o PC", "vendo a tela") — visível na UI. */
  const [sentido, setSentido] = useState<string | null>(null)
  // Espelhados para o HUD (docs/G1-HUD.md) via refs — não precisam de re-render
  // do console a cada quadro de áudio, só de serem lidos pelo intervalo abaixo.
  const nivelHudRef = useRef({ nivel: 0, grave: 0, agudo: 0 })

  // Instanciados uma vez: o gravador segura permissão de microfone e o
  // reprodutor, o contexto de áudio.
  if (!gravadorRef.current) {
    const g = new Gravador(
      (rms, bandas) => {
        setNivel(rms)
        nivelHudRef.current = { nivel: rms, ...bandas }
      },
      (pcm) => {
        setGravando(false)
        setNivel(0)
        if (pcm) window.mikoshi.enviarAudio(pcm)
      },
      // Escuta contínua: cada frase vai ao main, que só age se começava com
      // "Mikoshi". Enquanto ela fala, o critério fica mais rígido.
      (pcm) => window.mikoshi.enviarAmbiente(pcm, reprodutorRef.current?.falando ?? false)
    )
    // Retoma o microfone escolhido antes de qualquer gravação.
    const salvo = localStorage.getItem(CHAVE_MIC)
    if (salvo) void g.definirDispositivo(salvo).catch(() => {})
    gravadorRef.current = g
  }
  if (!reprodutorRef.current) {
    reprodutorRef.current = new Reprodutor(setFalando)
  }
  if (!ouvinteRef.current) {
    ouvinteRef.current = new OuvinteDoPc(setNivelPc)
  }

  const alternarGravacao = useCallback(async () => {
    const gravador = gravadorRef.current!
    if (gravador.ativo) {
      gravador.parar()
      return
    }
    // Barge-in: começar a falar corta a fala dela na hora.
    reprodutorRef.current?.silenciar()
    try {
      await gravador.iniciar()
      setMicErro(undefined)
      setMicAtivo(gravador.dispositivoAtivo())
      setGravando(true)
    } catch (err) {
      setGravando(false)
      setMicErro(String(err))
    }
  }, [])

  const alternarProcessamento = useCallback(async (ligado: boolean) => {
    const gravador = gravadorRef.current!
    try {
      localStorage.setItem(CHAVE_PROC, String(ligado))
      setProcessamento(ligado)
      await gravador.definirProcessamento(ligado)
      setMicAtivo(gravador.dispositivoAtivo())
    } catch (err) {
      setMicErro(String(err))
    }
  }, [])

  const alternarEscuta = useCallback(async () => {
    const gravador = gravadorRef.current!
    const ligar = !gravador.escutando
    try {
      if (ligar) await gravador.ligarEscuta()
      else gravador.desligarEscuta()
      setEscuta(ligar)
      localStorage.setItem(CHAVE_ESCUTA, String(ligar))
      setMicErro(undefined)
      setMicAtivo(gravador.dispositivoAtivo())
    } catch (err) {
      setMicErro(String(err))
    }
  }, [])

  // Retoma a escuta contínua quando a voz fica pronta (preferência salva) e a
  // suspende se o sidecar cair — sem ele, ouvir não leva a nada.
  useEffect(() => {
    const gravador = gravadorRef.current!
    if (vozEstado === 'pronto' && escuta) {
      gravador.ligarEscuta().catch((err) => setMicErro(String(err)))
    } else if (vozEstado !== 'pronto') {
      gravador.desligarEscuta()
    }
  }, [vozEstado, escuta])

  /** Troca de microfone e já deixa o medidor rodando para conferência. */
  const escolherMicrofone = useCallback(async (deviceId: string) => {
    const gravador = gravadorRef.current!
    try {
      localStorage.setItem(CHAVE_MIC, deviceId)
      await gravador.definirDispositivo(deviceId)
      setMicErro(undefined)
      setMicAtivo(gravador.dispositivoAtivo())
      setGravando(false)
    } catch (err) {
      setMicErro(String(err))
    }
  }, [])

  // Restaura o microfone escolhido e liga o medidor ao abrir a configuração.
  useEffect(() => {
    if (!configAberta) return
    const gravador = gravadorRef.current!
    const salvo = localStorage.getItem(CHAVE_MIC)
    const preparar = salvo
      ? gravador.definirDispositivo(salvo)
      : gravador.preparar()
    preparar
      .then(() => setMicAtivo(gravador.dispositivoAtivo()))
      .catch((err) => setMicErro(String(err)))
  }, [configAberta])

  // Espelha para o HUD: ele não tem acesso direto ao microfone/reprodutor,
  // só sabe o que o console conta a ele (docs/G1-HUD.md §3.2).
  useEffect(() => {
    window.mikoshi.avisarOuvindo(gravando)
  }, [gravando])

  useEffect(() => {
    window.mikoshi.avisarFalando(falando)
  }, [falando])

  useEffect(() => {
    window.mikoshi.avisarEscutaContinua(escuta)
  }, [escuta])

  // Sinal de áudio ao vivo para o orb reagir — 30x/s, o suficiente para
  // parecer contínuo sem virar gargalo de IPC (33 floats por pacote).
  useEffect(() => {
    const id = setInterval(() => {
      let sinal: SinalAudio
      if (gravando) {
        sinal = nivelHudRef.current
      } else if (falando) {
        sinal = reprodutorRef.current?.amostrar() ?? { nivel: 0, grave: 0, agudo: 0 }
      } else {
        sinal = { nivel: 0, grave: 0, agudo: 0 }
      }
      window.mikoshi.enviarSinalHud(sinal)
    }, 1000 / 30)
    return () => clearInterval(id)
  }, [gravando, falando])

  useEffect(() => {
    const unsubscribe = window.mikoshi.onEvent((evt) => {
      switch (evt.kind) {
        case 'session-init':
          setModel(evt.model)
          break

        case 'modelo-trocado':
          // O chip do cabeçalho precisa refletir quem respondeu de fato: sem
          // isso, uma resposta ruim viraria mistério — o Jean não saberia se
          // ela errou ou se o roteador escolheu um modelo fraco demais.
          setModel(evt.modelo)
          setMotivoModelo(evt.motivo)
          break

        case 'voz-status':
          setVozEstado(evt.estado)
          setVozDetalhe(evt.detalhe)
          break

        case 'voz-alternar-gravacao':
          void alternarGravacao()
          break

        case 'voz-transcrito':
          if (evt.texto) {
            setItems((prev) => [
              ...prev,
              { id: nextId++, kind: 'user', text: evt.texto, porVoz: true }
            ])
            setBusy(true)
          } else {
            // Sem repetir o aviso: várias tentativas seguidas viravam uma
            // parede de "não entendi" no meio da conversa.
            setItems((prev) => {
              const ultimo = prev[prev.length - 1]
              if (ultimo?.kind === 'note' && ultimo.text.startsWith('não entendi')) return prev
              return [...prev, { id: nextId++, kind: 'note', text: 'não entendi — tente de novo' }]
            })
          }
          break

        case 'voz-audio':
          reprodutorRef.current?.enfileirar(base64ParaBuffer(evt.audioBase64))
          break

        case 'voz-silenciar':
          reprodutorRef.current?.silenciar()
          break

        case 'voz-capturar-pc': {
          // A Mikoshi pediu para escutar o computador; grava e devolve.
          const { id, segundos } = evt
          void ouvinteRef.current
            ?.capturar(segundos)
            .then((pcm) => window.mikoshi.responderCapturaPc(id, pcm))
            .catch(() => window.mikoshi.responderCapturaPc(id, null))
          break
        }

        case 'percepcao':
          setSentido(evt.ativo ? evt.sentido : null)
          break

        case 'nota':
          setItems((prev) => [...prev, { id: nextId++, kind: 'note', text: evt.texto }])
          break

        case 'panico':
          // Ctrl+Alt+P: cala a fala (voz-silenciar chega junto), cancela
          // qualquer gravacao em andamento, e destrava a UI na hora.
          gravadorRef.current?.cancelar()
          setBusy(false)
          setActivity(null)
          setItems((prev) => [
            ...prev,
            { id: nextId++, kind: 'note', text: '🛑 pânico — tudo interrompido' }
          ])
          break

        case 'nova-conversa':
          setItems([])
          setBusy(false)
          setActivity(null)
          setCost(0)
          break

        case 'autostart':
          setAutostart(evt.ligado)
          break

        case 'orcamento':
          setOrcamento(evt.resumo)
          break

        case 'contexto':
          setContexto(evt.resumo)
          break

        case 'contexto-percebendo':
          setPercebendoContexto(evt.ligado)
          break

        case 'atividade':
          setAtividade(evt.resumo)
          break

        case 'backup-feito':
          setItems((prev) => [
            ...prev,
            {
              id: nextId++,
              kind: 'note',
              text: `💾 cópia guardada de ${evt.arquivos.map((a) => a.split(/[\\/]/).pop()).join(', ')}`
            }
          ])
          break

        case 'text-delta':
          setActivity(null)
          setItems((prev) => {
            const last = prev[prev.length - 1]
            if (last && last.kind === 'assistant' && !last.done) {
              return [...prev.slice(0, -1), { ...last, text: last.text + evt.text }]
            }
            return [...prev, { id: nextId++, kind: 'assistant', text: evt.text, done: false }]
          })
          break

        case 'block-done':
          setItems((prev) => {
            const last = prev[prev.length - 1]
            if (last && last.kind === 'assistant' && !last.done) {
              return [...prev.slice(0, -1), { ...last, done: true }]
            }
            return prev
          })
          break

        case 'tool-start':
          setActivity(evt.toolName)
          setItems((prev) => {
            const last = prev[prev.length - 1]
            if (last && last.kind === 'assistant' && !last.done) {
              return [...prev.slice(0, -1), { ...last, done: true }]
            }
            return prev
          })
          break

        case 'tool-request':
          setItems((prev) => [
            ...prev,
            { id: nextId++, kind: 'tool', request: evt.request, state: 'pending' }
          ])
          break

        case 'tool-resolved':
          setItems((prev) =>
            prev.map((item) =>
              item.kind === 'tool' && item.request.id === evt.id && item.state === 'pending'
                ? { ...item, state: evt.approved ? 'approved' : 'denied' }
                : item
            )
          )
          break

        case 'turn-done':
          setBusy(false)
          setActivity(null)
          setCost(evt.costUsd)
          setItems((prev) => {
            let next = prev
            const last = prev[prev.length - 1]
            if (last && last.kind === 'assistant' && !last.done) {
              next = [...prev.slice(0, -1), { ...last, done: true }]
            }
            if (evt.errorText) {
              next = [
                ...next,
                {
                  id: nextId++,
                  kind: 'note',
                  text: evt.isError ? `Turno encerrado: ${evt.errorText}` : '⏹ interrompido',
                  error: evt.isError
                }
              ]
            }
            // Sem "nova conversa" (voz solta, sessão longa), items cresce sem
            // limite. Corta aqui, no limite natural de um turno concluído.
            if (next.length > ITENS_MAX) next = next.slice(next.length - ITENS_MAX)
            return next
          })
          break

        case 'error':
          setBusy(false)
          setActivity(null)
          setItems((prev) => [...prev, { id: nextId++, kind: 'note', text: evt.message, error: true }])
          break
      }
    })
    window.mikoshi.pedirAutostart()
    window.mikoshi.pedirOrcamento()
    window.mikoshi.pedirContexto()
    return unsubscribe
  }, [alternarGravacao])

  function salvarLimiteOrcamento(): void {
    const usd = Number(limiteDraft.replace(',', '.'))
    if (Number.isFinite(usd) && usd > 0) window.mikoshi.definirLimiteOrcamento(usd)
    setEditandoLimite(false)
  }

  useEffect(() => {
    bottomRef.current?.scrollIntoView()
  }, [items, activity])

  function alternarMudo(): void {
    const novo = !mudo
    setMudo(novo)
    reprodutorRef.current?.definirMudo(novo)
    window.mikoshi.definirMudo(novo)
  }

  function send(): void {
    const text = draft.trim()
    if (!text || busy) return
    setItems((prev) => [...prev, { id: nextId++, kind: 'user', text }])
    setDraft('')
    setBusy(true)

    window.mikoshi.send(text)
  }

  function respondTool(id: string, approved: boolean): void {
    window.mikoshi.respondTool(id, approved)
  }

  function novaConversa(): void {
    // A memória em arquivo (perfil, diário, procedimentos) não é afetada —
    // isto só encerra a sessão de conversa atual. A limpeza da tela em si
    // vem do evento 'nova-conversa' (main → onEvent acima), que é a mesma
    // via usada pelo arnês de testes — uma fonte só de verdade.
    window.mikoshi.novaConversa()
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between gap-4 border-b border-zinc-800 px-5 py-3">
        <div className="flex items-baseline gap-3">
          <h1 className="mikoshi-mono text-lg font-semibold tracking-wide text-cyan-400">MIKOSHI</h1>
          <span className="hidden text-xs text-zinc-500 sm:inline">Fase 1 · voz</span>
        </div>
        <div className="relative flex items-center">
          <BarraVoz
            estado={vozEstado}
            detalhe={micErro ?? vozDetalhe}
            micErro={micErro}
            gravando={gravando}
            falando={falando}
            nivel={nivel}
            mudo={mudo}
            sentido={sentido}
            nivelPc={nivelPc}
            escuta={escuta}
            onAlternarGravacao={() => void alternarGravacao()}
            onAlternarMudo={alternarMudo}
            onAlternarEscuta={() => void alternarEscuta()}
            onAbrirConfig={() => setConfigAberta((v) => !v)}
          />
          {configAberta && (
            <SeletorMicrofone
              atual={micAtivo}
              nivel={nivel}
              processamento={processamento}
              onEscolher={(id) => void escolherMicrofone(id)}
              onAlternarProcessamento={(v) => void alternarProcessamento(v)}
              onFechar={() => setConfigAberta(false)}
            />
          )}
        </div>
        <div className="mikoshi-anel-achatado flex items-center gap-0.5 px-1 py-0.5">
          <button
            onClick={novaConversa}
            title="Começa uma conversa nova. A memória (perfil, diário, procedimentos) continua intacta."
            className="rounded-full px-2.5 py-1 text-xs text-zinc-500 hover:bg-zinc-800/70 hover:text-zinc-300"
          >
            🧹 nova conversa
          </button>
          {percebendoContexto && contexto?.programa && (
            <>
              <span className="mikoshi-anel-divisor hidden md:block" />
              <span
                title={
                  (contexto.titulo ? `"${contexto.titulo}"\n\n` : '') +
                  (contexto.discreto
                    ? 'Modo discreto: em reunião ou tela cheia — a voz dela fica calada até passar.'
                    : 'O que ela está percebendo agora (docs/G5-CONTEXTO-WAKEWORD.md).')
                }
                className={`mikoshi-mono hidden max-w-40 truncate rounded-full px-2.5 py-1 text-xs md:inline ${
                  contexto.discreto ? 'text-amber-400' : 'text-zinc-500'
                }`}
              >
                {contexto.programa}
                {contexto.discreto && ' · discreto'}
              </span>
            </>
          )}
          <span className="mikoshi-anel-divisor" />
          <label
            title="Abrir a Mikoshi sozinha quando o Windows ligar. Desligado por padrão — só muda se você marcar."
            className="hidden cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-zinc-500 hover:bg-zinc-800/70 hover:text-zinc-300 sm:flex"
          >
            <input
              type="checkbox"
              checked={autostart}
              onChange={(e) => window.mikoshi.definirAutostart(e.target.checked)}
              className="h-3 w-3"
            />
            iniciar com o Windows
          </label>
          <span className="mikoshi-anel-divisor hidden sm:block" />
          <label
            title="Ela percebe janela em foco, o que está tocando e se você está em reunião — entra no turno sem virar ferramenta. Desligar não apaga nada, só congela o que ela já sabia."
            className="hidden cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-zinc-500 hover:bg-zinc-800/70 hover:text-zinc-300 sm:flex"
          >
            <input
              type="checkbox"
              checked={percebendoContexto}
              onChange={(e) => window.mikoshi.definirContexto(e.target.checked)}
              className="h-3 w-3"
            />
            ela percebe o PC
          </label>
          {orcamento && (
            <>
              <span className="mikoshi-anel-divisor hidden sm:block" />
              {editandoLimite ? (
                <input
                  autoFocus
                  type="number"
                  min={1}
                  step="1"
                  defaultValue={orcamento.limiteUsd}
                  onChange={(e) => setLimiteDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') salvarLimiteOrcamento()
                    if (e.key === 'Escape') setEditandoLimite(false)
                  }}
                  onBlur={salvarLimiteOrcamento}
                  className="hidden w-16 rounded-full bg-zinc-900 px-2 py-1 text-xs text-zinc-200 outline-none ring-1 ring-cyan-700 sm:inline"
                />
              ) : (
                <button
                  onClick={() => {
                    setLimiteDraft(String(orcamento.limiteUsd))
                    setEditandoLimite(true)
                  }}
                  title={
                    `Mês ${orcamento.mes} · uso real US$ ${orcamento.realUsd.toFixed(2)} · testes US$ ${orcamento.testeUsd.toFixed(2)}\n` +
                    (Object.entries(orcamento.porModelo)
                      .sort(([, a], [, b]) => b - a)
                      .map(([m, v]) => `${m.replace(/^claude-/, '')}: US$ ${v.toFixed(2)}`)
                      .join('\n') || 'sem uso ainda') +
                    '\n\nClique para mudar o limite mensal.'
                  }
                  className={`mikoshi-mono hidden rounded-full px-2.5 py-1 text-xs hover:bg-zinc-800/70 sm:inline ${
                    orcamento.fracao >= 1
                      ? 'text-red-400'
                      : orcamento.fracao >= 0.8
                        ? 'text-amber-400'
                        : 'text-zinc-500'
                  }`}
                >
                  mês US$ {orcamento.totalUsd.toFixed(2)} / {orcamento.limiteUsd.toFixed(0)}
                </button>
              )}
            </>
          )}
          {model && (
            <>
              <span className="mikoshi-anel-divisor hidden lg:block" />
              <span
                title={motivoModelo ? `escolhido porque: ${motivoModelo}` : undefined}
                className="mikoshi-mono hidden rounded-full px-2.5 py-1 text-xs text-zinc-400 lg:inline"
              >
                {model.replace(/^claude-/, '')}
              </span>
            </>
          )}
        </div>
      </header>

      {atividade && (
        <div className="mikoshi-materializar border-b border-zinc-800 bg-zinc-900/40 px-5 py-2">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-3 text-xs">
            <span className="mikoshi-mono text-zinc-400">
              [{atividade.projeto}] {atividade.titulo} · {atividade.estado}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {atividade.fases.map((f) => (
                <span
                  key={f.numero}
                  title={`${f.numero}. ${f.nome}${f.tentativa > 1 ? ` (tentativa ${f.tentativa})` : ''}`}
                  className={`mikoshi-mono rounded-full px-2 py-0.5 ${
                    f.estado === 'ok'
                      ? 'bg-emerald-900/50 text-emerald-300'
                      : f.estado === 'em-curso'
                        ? 'animate-pulse bg-amber-900/50 text-amber-300'
                        : 'bg-zinc-800 text-zinc-500'
                  }`}
                >
                  {f.numero}
                  {f.tentativa > 1 ? `·v${f.tentativa}` : ''}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      <main className="flex-1 overflow-y-auto px-5 py-4">
        <div className="mx-auto flex max-w-3xl flex-col gap-3">
          {items.length === 0 && (
            <p className="mt-16 text-center text-sm text-zinc-600">
              Diga algo para a Mikoshi. Ela pode conversar, executar comandos e mexer em arquivos —
              sempre pedindo sua confirmação antes de agir.
            </p>
          )}

          {items.map((item) => {
            switch (item.kind) {
              case 'user':
                return (
                  <div key={item.id} className="mikoshi-materializar flex justify-end">
                    <div className="max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-cyan-950/60 px-4 py-2 text-sm text-cyan-50 ring-1 ring-cyan-800/40">
                      {item.porVoz && <span className="mr-1.5 opacity-60">🎙</span>}
                      {item.text}
                    </div>
                  </div>
                )
              case 'assistant':
                return (
                  <div key={item.id} className="mikoshi-materializar max-w-[92%]">
                    <Markdown text={item.text} />
                    {!item.done && <span className="animate-pulse text-cyan-400">▍</span>}
                  </div>
                )
              case 'tool':
                return (
                  <div key={item.id} className="mikoshi-materializar">
                    <ToolCard request={item.request} state={item.state} onRespond={respondTool} />
                  </div>
                )
              case 'note':
                return (
                  <p
                    key={item.id}
                    className={`mikoshi-materializar text-center text-xs ${item.error ? 'text-red-400' : 'text-zinc-500'}`}
                  >
                    {item.text}
                  </p>
                )
            }
          })}

          {busy && activity && (
            <p className="text-xs text-zinc-500">
              <span className="animate-pulse">⚙</span> usando {activity}…
            </p>
          )}
          {busy && !activity && items[items.length - 1]?.kind === 'user' && (
            <p className="animate-pulse text-xs text-zinc-500">pensando…</p>
          )}
          <div ref={bottomRef} />
        </div>
      </main>

      <footer className="border-t border-zinc-800 px-5 py-3">
        {/* O ⏹ fica ACIMA do campo, nunca no lugar do Enviar: com os dois no
            mesmo ponto, um duplo clique no envio interrompia o próprio turno. */}
        {busy && (
          <div className="mx-auto mb-2 flex max-w-3xl justify-center">
            <button
              onClick={() => window.mikoshi.interrupt()}
              className="rounded-full border border-red-900 bg-red-950/60 px-3.5 py-1 text-xs text-red-300 hover:bg-red-900/60"
            >
              ⏹ interromper
            </button>
          </div>
        )}
        <div className="mx-auto flex max-w-3xl items-end gap-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                send()
              }
            }}
            rows={Math.min(4, draft.split('\n').length)}
            placeholder="Fale com a Mikoshi… (Enter envia, Shift+Enter quebra linha)"
            className="flex-1 resize-none rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2.5 text-sm text-zinc-100 placeholder-zinc-600 outline-none focus:border-cyan-700"
          />
          <button
            onClick={send}
            disabled={!draft.trim() || busy}
            className="rounded-xl bg-cyan-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-cyan-600 disabled:opacity-40"
          >
            Enviar
          </button>
        </div>
        <p className="mikoshi-mono mx-auto mt-1.5 max-w-3xl text-right text-[11px] text-zinc-600">
          sessão US$ {cost.toFixed(4)}
          {orcamento && (
            <>
              {' '}
              · mês{' '}
              <span
                className={
                  orcamento.fracao >= 1
                    ? 'text-red-400'
                    : orcamento.fracao >= 0.8
                      ? 'text-amber-400'
                      : undefined
                }
              >
                US$ {orcamento.totalUsd.toFixed(2)} / {orcamento.limiteUsd.toFixed(0)}
              </span>
            </>
          )}
        </p>
      </footer>
    </div>
  )
}

export default App
