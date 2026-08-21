import { useEffect, useRef, useState } from 'react'
import type { ToolRequest } from '../../shared/types'
import ToolCard from './components/ToolCard'
import Markdown from './components/Markdown'

type ChatItem =
  | { id: number; kind: 'user'; text: string }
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
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    return window.mikoshi.onEvent((evt) => {
      switch (evt.kind) {
        case 'session-init':
          setModel(evt.model)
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
  }, [])

  useEffect(() => {
    bottomRef.current?.scrollIntoView()
  }, [items, activity])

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

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between border-b border-zinc-800 px-5 py-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-lg font-semibold tracking-wide text-cyan-400">MIKOSHI</h1>
          <span className="text-xs text-zinc-500">Fase 0 · chat por texto</span>
        </div>
        {model && <span className="rounded bg-zinc-900 px-2 py-1 text-xs text-zinc-400">{model}</span>}
      </header>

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
                  <div key={item.id} className="flex justify-end">
                    <div className="max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-cyan-950/60 px-4 py-2 text-sm text-cyan-50 ring-1 ring-cyan-800/40">
                      {item.text}
                    </div>
                  </div>
                )
              case 'assistant':
                return (
                  <div key={item.id} className="max-w-[92%]">
                    <Markdown text={item.text} />
                    {!item.done && <span className="animate-pulse text-cyan-400">▍</span>}
                  </div>
                )
              case 'tool':
                return (
                  <ToolCard
                    key={item.id}
                    request={item.request}
                    state={item.state}
                    onRespond={respondTool}
                  />
                )
              case 'note':
                return (
                  <p
                    key={item.id}
                    className={`text-center text-xs ${item.error ? 'text-red-400' : 'text-zinc-500'}`}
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
        <p className="mx-auto mt-1.5 max-w-3xl text-right text-[11px] text-zinc-600">
          custo da sessão: US$ {cost.toFixed(4)}
        </p>
      </footer>
    </div>
  )
}

export default App
