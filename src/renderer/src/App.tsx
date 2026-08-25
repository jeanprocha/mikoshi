import { useEffect, useRef, useState } from 'react'
import type { ResumoAtividade, ResumoContexto, ToolRequest } from '../../shared/types'
import type { MikoshiRuntime } from './ilha/useMikoshiRuntime'
import ToolCard from './components/ToolCard'
import Markdown from './components/Markdown'
import BarraVoz from './components/BarraVoz'
import SeletorMicrofone from './components/SeletorMicrofone'

/** Cap defensivo: sessões de voz longas nunca disparam 'nova-conversa'. */
const ITENS_MAX = 400

type ChatItem =
  | { id: number; kind: 'user'; text: string; porVoz?: boolean }
  | { id: number; kind: 'assistant'; text: string; done: boolean }
  | { id: number; kind: 'tool'; request: ToolRequest; state: 'pending' | 'approved' | 'denied' }
  | { id: number; kind: 'note'; text: string; error?: boolean }

let nextId = 1

type Props = {
  runtime: MikoshiRuntime
  /** false: o componente segue montado (o áudio não pode parar), só não desenha nada. */
  visivel: boolean
  /** Muda de valor toda vez que a ilha pede para abrir o seletor de microfone direto. */
  abrirConfigSinal: number
}

/**
 * O painel de chat da ilha (docs/G7.7-OVERLAY.md) — antes era a janela
 * inteira do console; agora é só o conteúdo, posicionado pela Ilha. Quando
 * `visivel` é false continua montado (retorna null), porque só o áudio
 * (runtime, num hook à parte) precisa sobreviver ao chat fechado — o
 * histórico da conversa pode perfeitamente ser recriado ao reabrir, mas o
 * INSTANTE de reabrir com a tela em branco pareceria um bug.
 */
function App({ runtime, visivel, abrirConfigSinal }: Props): React.JSX.Element | null {
  const [items, setItems] = useState<ChatItem[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [activity, setActivity] = useState<string | null>(null)
  const [model, setModel] = useState<string | null>(null)
  /** Por que o roteador escolheu este modelo — vira o tooltip do chip. */
  const [motivoModelo, setMotivoModelo] = useState<string>()
  const bottomRef = useRef<HTMLDivElement>(null)

  const [configAberta, setConfigAberta] = useState(false)
  const [autostart, setAutostart] = useState(false)
  const [contexto, setContexto] = useState<ResumoContexto | null>(null)
  const [percebendoContexto, setPercebendoContexto] = useState(true)
  const [atividade, setAtividade] = useState<ResumoAtividade>(null)

  // Pedido vindo da ilha (dropdown → "selecionar dispositivo"): abre o
  // seletor direto, sem o Jean precisar achar o botão de novo aqui dentro.
  const primeiroSinal = useRef(abrirConfigSinal)
  useEffect(() => {
    if (abrirConfigSinal === primeiroSinal.current) return
    primeiroSinal.current = abrirConfigSinal
    setConfigAberta(true)
  }, [abrirConfigSinal])

  // Restaura o microfone escolhido e liga o medidor ao abrir a configuração.
  useEffect(() => {
    if (configAberta) void runtime.prepararSeletor()
  }, [configAberta, runtime])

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

        case 'nota':
          setItems((prev) => [...prev, { id: nextId++, kind: 'note', text: evt.texto }])
          break

        case 'panico':
          // Ctrl+Alt+P: cala a fala (voz-silenciar chega junto, tratado no
          // runtime), cancela qualquer gravação e destrava a UI na hora.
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
          break

        case 'autostart':
          setAutostart(evt.ligado)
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
    window.mikoshi.pedirContexto()
    return unsubscribe
  }, [])

  useEffect(() => {
    if (visivel) bottomRef.current?.scrollIntoView()
  }, [items, activity, visivel])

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

  if (!visivel) return null

  return (
    <div className="mikoshi-materializar flex max-h-[74vh] w-[640px] flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950/95 shadow-2xl backdrop-blur">
      <header className="flex items-center justify-between gap-4 border-b border-zinc-800 px-5 py-3">
        <div className="flex items-baseline gap-3">
          <h1 className="mikoshi-mono text-lg font-semibold tracking-wide text-cyan-400">MIKOSHI</h1>
        </div>
        <div className="relative flex items-center">
          <BarraVoz
            estado={runtime.vozEstado}
            detalhe={runtime.micErro ?? runtime.vozDetalhe}
            micErro={runtime.micErro}
            gravando={runtime.gravando}
            falando={runtime.falando}
            nivel={runtime.nivel}
            mudo={runtime.mudo}
            sentido={runtime.sentido}
            nivelPc={runtime.nivelPc}
            escuta={runtime.escuta}
            onAlternarGravacao={() => void runtime.alternarGravacao()}
            onAlternarMudo={runtime.alternarMudo}
            onAlternarEscuta={() => void runtime.alternarEscuta()}
            onAbrirConfig={() => setConfigAberta((v) => !v)}
          />
          {configAberta && (
            <SeletorMicrofone
              atual={runtime.micAtivo}
              nivel={runtime.nivel}
              processamento={runtime.processamento}
              onEscolher={(id) => void runtime.escolherMicrofone(id)}
              onAlternarProcessamento={(v) => void runtime.alternarProcessamento(v)}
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
      </footer>
    </div>
  )
}

export default App
