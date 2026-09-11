import { useEffect, useRef, useState } from 'react'
import type { ResumoContexto, ToolRequest } from '../../shared/types'
import type { MikoshiRuntime } from './ilha/useMikoshiRuntime'
import { useTransporte } from './transporte/useTransporte'
import ToolCard from './components/ToolCard'
import Markdown from './components/Markdown'
import BarraVoz from './components/BarraVoz'
import { IconeFechar, IconeMicrofone, IconeParar, IconeVassoura } from './components/Icones'

/** Cap defensivo: sessões de voz longas nunca disparam 'nova-conversa'. */
const ITENS_MAX = 400

/** Mesma união de `modelo-trocado` (shared/types.ts) — local para o renderer não importar `roteador.ts` (arquivo do main). */
type Esforco = 'low' | 'medium' | 'high' | null

type ChatItem =
  | { id: number; kind: 'user'; text: string; porVoz?: boolean }
  | {
      id: number
      kind: 'assistant'
      text: string
      done: boolean
      /** O pin ao lado da resposta (G.11 §3): leitura de máquina do turno que a gerou. */
      turno: number
      modelo: string | null
      esforco: Esforco
      ferramentas: string[]
      duracaoMs?: number
    }
  | { id: number; kind: 'tool'; request: ToolRequest; state: 'pending' | 'approved' | 'denied' }
  | { id: number; kind: 'note'; text: string; error?: boolean }

let nextId = 1

/** 'mcp__mikoshi__executar_fase' → 'executar_fase' — o prefixo é encanamento (mesmo corte de Espelho.tsx). */
function nomeCurto(ferramenta: string): string {
  return ferramenta.replace(/^mcp__.*?__/, '')
}

/** 2100 → "2,1s" — vírgula decimal, não ponto (G.11 §3, o pin da resposta). */
function formatDuracao(ms: number): string {
  return `${(ms / 1000).toFixed(1).replace('.', ',')}s`
}

type Props = {
  /**
   * Ausente na mesa (docs/G9-CABINE.md §4 9.5): microfone, escuta contínua e
   * captura do PC são exclusivos do Electron (useMikoshiRuntime.ts fala com
   * `navigator.mediaDevices`, que não existe do lado de fora). Sem `runtime`,
   * a barra de voz do cabeçalho simplesmente não é desenhada — o resto do
   * chat (histórico, envio, ferramentas) é o MESMO código para os dois
   * hospedeiros, e é essa reutilização que faz a 9.5 não duplicar `App.tsx`.
   */
  runtime?: MikoshiRuntime
  /** false: o componente segue montado (o áudio não pode parar), só não desenha nada. */
  visivel: boolean
  /** O botão de ajustes no cabeçalho — os ajustes moram no palco, ao lado do chat (docs/G7.8-PALCO.md §7.8.4). Não existe na mesa (sem runtime, sem ajustes de microfone). */
  onAbrirAjustes?: () => void
  /**
   * G.11 (docs/G11-LINHA-DE-PASSOS.md §3): a Ilha passa `true` — o cartão de
   * confirmação mora no painel PENDÊNCIAS do trilho, não no fluxo do chat.
   * A mesa não passa nada: sem trilho lá, o `ToolCard` continua inline, como
   * sempre foi (docs/G9-CABINE.md §4 9.5).
   */
  pendenciasForaDoChat?: boolean
  /** A chave "fechar" do cabeçalho — só existe quando alguém de fora sabe fechar o palco (a Ilha). A mesa não passa nada: lá o chat não fecha. */
  onFechar?: () => void
}

/**
 * O painel de chat — reaproveitado tanto pela ilha (docs/G7.7-OVERLAY.md,
 * `runtime` presente, transporte IPC) quanto pela mesa (docs/G9-CABINE.md §4
 * 9.5, sem `runtime`, transporte WebSocket via `useTransporte()`). Quando
 * `visivel` é false continua montado (retorna null), porque só o áudio
 * (runtime, num hook à parte) precisa sobreviver ao chat fechado — o
 * histórico da conversa pode perfeitamente ser recriado ao reabrir, mas o
 * INSTANTE de reabrir com a tela em branco pareceria um bug.
 */
function App({
  runtime,
  visivel,
  onAbrirAjustes,
  pendenciasForaDoChat,
  onFechar
}: Props): React.JSX.Element | null {
  const transporte = useTransporte()
  const [items, setItems] = useState<ChatItem[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [activity, setActivity] = useState<string | null>(null)
  const [turno, setTurno] = useState(0)
  const bottomRef = useRef<HTMLDivElement>(null)

  // O LED discreto (abaixo) continua aqui — o checkbox que liga/desliga "ela
  // percebe o PC" mudou de casa (docs/G7.8-PALCO.md §7.8.4), mas o cabeçalho
  // ainda precisa saber se ela está em modo discreto agora.
  const [contexto, setContexto] = useState<ResumoContexto | null>(null)
  const [percebendoContexto, setPercebendoContexto] = useState(true)

  // Refs (não state): lidos DENTRO do handler de eventos, registrado uma vez
  // só no mount (deps `[]`) — um `useState` lido direto ali leria sempre o
  // valor do primeiro render (stale closure). O pin de cada resposta (G.11
  // §3) precisa do modelo/esforço/turno NO INSTANTE em que ela respondeu,
  // não do mais recente — por isso nem viram `useState`: nenhum chip global
  // precisa re-renderizar quando mudam, só o balão que nasce depois.
  const turnoRef = useRef(0)
  const modeloRef = useRef<string | null>(null)
  const esforcoRef = useRef<Esforco>(null)
  const ferramentasTurnoRef = useRef<string[]>([])

  useEffect(() => {
    const unsubscribe = transporte.onEvent((evt) => {
      switch (evt.kind) {
        case 'session-init':
          modeloRef.current = evt.model
          break

        case 'modelo-trocado':
          // O pin de cada resposta precisa refletir quem respondeu de fato:
          // sem isso, uma resposta ruim viraria mistério — o Jean não
          // saberia se ela errou ou se o roteador escolheu um modelo fraco
          // demais. Só o `ref`: nenhum chip global precisa re-renderizar por
          // isso — cada balão lê o par modelo·esforço no instante em que
          // nasce (ver `text-delta` abaixo).
          modeloRef.current = evt.modelo
          esforcoRef.current = evt.esforco
          break

        case 'turno-iniciado':
          turnoRef.current += 1
          ferramentasTurnoRef.current = []
          setTurno(turnoRef.current)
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
            { id: nextId++, kind: 'note', text: 'pânico — tudo interrompido' }
          ])
          break

        case 'nova-conversa':
          setItems([])
          setBusy(false)
          setActivity(null)
          break

        case 'contexto':
          setContexto(evt.resumo)
          break

        case 'contexto-percebendo':
          setPercebendoContexto(evt.ligado)
          break

        case 'backup-feito':
          setItems((prev) => [
            ...prev,
            {
              id: nextId++,
              kind: 'note',
              text: `cópia guardada de ${evt.arquivos.map((a) => a.split(/[\\/]/).pop()).join(', ')}`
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
            return [
              ...prev,
              {
                id: nextId++,
                kind: 'assistant',
                text: evt.text,
                done: false,
                turno: turnoRef.current,
                modelo: modeloRef.current,
                esforco: esforcoRef.current,
                ferramentas: [...ferramentasTurnoRef.current]
              }
            ]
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
          ferramentasTurnoRef.current = [...ferramentasTurnoRef.current, nomeCurto(evt.toolName)]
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
            if (last && last.kind === 'assistant') {
              // O turno inteiro fechou: a lista de ferramentas usadas pode
              // ter crescido depois que este balão nasceu (mais de uma
              // ferramenta no mesmo turno) — grava a lista completa aqui,
              // junto da duração, em vez do instantâneo da criação.
              next = [
                ...prev.slice(0, -1),
                {
                  ...last,
                  done: true,
                  ferramentas: [...ferramentasTurnoRef.current],
                  duracaoMs: evt.durationMs
                }
              ]
            }
            if (evt.errorText) {
              next = [
                ...next,
                {
                  id: nextId++,
                  kind: 'note',
                  text: evt.isError ? `Turno encerrado: ${evt.errorText}` : 'interrompido',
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
          setItems((prev) => [
            ...prev,
            { id: nextId++, kind: 'note', text: evt.message, error: true }
          ])
          break
      }
    })
    transporte.pedirContexto()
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

    transporte.send(text)
  }

  function respondTool(id: string, approved: boolean): void {
    transporte.respondTool(id, approved)
  }

  function novaConversa(): void {
    // A memória em arquivo (perfil, diário, procedimentos) não é afetada —
    // isto só encerra a sessão de conversa atual. A limpeza da tela em si
    // vem do evento 'nova-conversa' (main → onEvent acima), que é a mesma
    // via usada pelo arnês de testes — uma fonte só de verdade.
    transporte.novaConversa()
  }

  if (!visivel) return null

  const haPendencia = items.some((i) => i.kind === 'tool' && i.state === 'pending')
  // Modo discreto só importa quando ela está de fato percebendo o PC — sem
  // isso um "discreto" desligado ainda mostraria o LED aceso de um estado
  // que ela já não está lendo (mesma guarda que o antigo chip do cabeçalho).
  const discreto = percebendoContexto && !!contexto?.discreto

  return (
    <div className="mk-painel mikoshi-materializar flex h-full w-full flex-col overflow-hidden">
      <header
        className="flex items-center justify-between gap-4 px-5 py-3"
        style={{ borderBottom: '1px solid var(--mk-painel-borda)' }}
      >
        <div className="flex items-baseline gap-3">
          <h1
            className="mk-serigrafia"
            style={{ fontSize: '12px', opacity: 1, color: 'var(--mk-ciano)' }}
          >
            MIKOSHI
          </h1>
          {turno > 0 && <span className="mk-pin">turno {turno}</span>}
        </div>

        {/* Ausente na mesa (sem `runtime` — ver comentário do tipo Props):
            microfone, escuta contínua e captura do PC são sentidos do PC do
            Jean, não da mesa (docs/G9-CABINE.md §4 9.5 — "nada de microfone,
            nada de hover de janela"). */}
        {runtime && onAbrirAjustes && (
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
            transcritoParcial={runtime.transcritoParcial}
            onAlternarGravacao={() => void runtime.alternarGravacao()}
            onAlternarMudo={runtime.alternarMudo}
            onAlternarEscuta={() => void runtime.alternarEscuta()}
            onAbrirConfig={onAbrirAjustes}
          />
        )}

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5">
            <span className={`mk-led ${runtime?.escuta ? 'mk-led-verde' : ''}`} />
            <span className="mk-serigrafia">escuta</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className={`mk-led ${discreto ? 'mk-led-dourado' : ''}`} />
            <span className="mk-serigrafia">discreto</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className={`mk-led ${haPendencia ? 'mk-led-laranja' : ''}`} />
            <span className="mk-serigrafia">pendência</span>
          </div>

          <button
            onClick={novaConversa}
            title="Começa uma conversa nova. A memória (perfil, diário, procedimentos) continua intacta."
            className="mk-chave mk-chave-fantasma flex items-center gap-1.5"
          >
            <IconeVassoura />
            nova conversa
          </button>
          {onFechar && (
            <button onClick={onFechar} title="Fechar" className="mk-chave mk-chave-fantasma">
              <IconeFechar />
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 overflow-y-auto px-5 py-4">
        <div className="mx-auto flex max-w-3xl flex-col gap-4">
          {items.length === 0 && (
            <p className="mk-pin mt-16 text-center" style={{ fontSize: '13px' }}>
              diga &quot;Mikoshi&quot; ou escreva aqui
            </p>
          )}

          {items.map((item) => {
            switch (item.kind) {
              case 'user':
                return (
                  <div key={item.id} className="mikoshi-materializar flex justify-end">
                    <div className="mk-balao flex items-start gap-1.5 whitespace-pre-wrap">
                      {item.porVoz && (
                        <span style={{ opacity: 0.6, marginTop: '2px' }}>
                          <IconeMicrofone />
                        </span>
                      )}
                      <span>{item.text}</span>
                    </div>
                  </div>
                )
              case 'assistant':
                return (
                  <div key={item.id} className="mikoshi-materializar flex gap-4">
                    <div
                      className="mk-pin flex flex-none flex-col gap-0.5"
                      style={{ width: '132px', paddingTop: '3px' }}
                    >
                      <span style={{ color: 'var(--mk-ciano)' }}>{item.turno}</span>
                      {item.modelo && (
                        <span>
                          {item.modelo.replace(/^claude-/, '')}
                          {item.esforco ? ` · ${item.esforco}` : ''}
                        </span>
                      )}
                      {item.ferramentas.slice(0, 3).map((f, i) => (
                        <span key={i}>{f}</span>
                      ))}
                      {item.duracaoMs != null && <span>{formatDuracao(item.duracaoMs)}</span>}
                    </div>
                    <div className="mk-fala min-w-0 flex-1">
                      <Markdown text={item.text} />
                      {!item.done && (
                        <span className="animate-pulse" style={{ color: 'var(--mk-ciano)' }}>
                          ▍
                        </span>
                      )}
                    </div>
                  </div>
                )
              case 'tool':
                if (pendenciasForaDoChat) {
                  const rotulo =
                    item.state === 'pending'
                      ? 'pediu a sua confirmação · em PENDÊNCIAS, à direita'
                      : item.state === 'approved'
                        ? '✓ permitido'
                        : '✗ negado'
                  const cor =
                    item.state === 'pending'
                      ? 'var(--mk-laranja)'
                      : item.state === 'approved'
                        ? 'var(--mk-verde)'
                        : 'var(--mk-ocioso)'
                  return (
                    <div
                      key={item.id}
                      className="mikoshi-materializar flex items-center gap-2.5"
                      style={{ marginLeft: '148px' }}
                    >
                      <span
                        className={`mk-led ${item.state === 'pending' ? 'mk-led-laranja' : item.state === 'approved' ? 'mk-led-verde' : ''}`}
                      />
                      <span className="mk-pin" style={{ color: cor, fontSize: '12px' }}>
                        {rotulo}
                      </span>
                    </div>
                  )
                }
                return (
                  <div key={item.id} className="mikoshi-materializar">
                    <ToolCard request={item.request} state={item.state} onRespond={respondTool} />
                  </div>
                )
              case 'note':
                return (
                  <p
                    key={item.id}
                    className="mk-pin mikoshi-materializar text-center"
                    style={{ color: item.error ? 'var(--mk-vermelho)' : undefined }}
                  >
                    {item.text}
                  </p>
                )
            }
          })}

          {busy && activity && (
            <p className="mk-pin animate-pulse">usando {nomeCurto(activity)}…</p>
          )}
          {busy && !activity && items[items.length - 1]?.kind === 'user' && (
            <p className="mk-pin animate-pulse">pensando…</p>
          )}
          <div ref={bottomRef} />
        </div>
      </main>

      <footer className="px-5 py-3" style={{ borderTop: '1px solid var(--mk-painel-borda)' }}>
        {/* A chave interromper fica ACIMA do campo, nunca no lugar do Enviar:
            com os dois no mesmo ponto, um duplo clique no envio interrompia o
            próprio turno. */}
        {busy && (
          <div className="mx-auto mb-2 flex max-w-3xl justify-center">
            <button
              onClick={() => transporte.interrupt()}
              className="mk-chave mk-chave-perigo flex items-center gap-1.5"
            >
              <IconeParar />
              interromper
            </button>
          </div>
        )}
        <div className="mx-auto flex max-w-3xl items-end gap-3">
          {runtime && <Medidor nivel={runtime.nivel} ativo={runtime.gravando} />}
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
            placeholder="fale, ou escreva aqui"
            className="mk-campo flex-1 resize-none"
          />
          <button
            onClick={send}
            disabled={!draft.trim() || busy}
            className="mk-chave mk-chave-acao"
          >
            Enviar
          </button>
        </div>
      </footer>
    </div>
  )
}

/**
 * O medidor de nível do rodapé (G.11 §3): seis barras de 4px, verdes
 * conforme `runtime.nivel` — apagadas em repouso, sem sidecar próprio (é a
 * mesma amostra que a BarraVoz do cabeçalho já lê).
 */
function Medidor({ nivel, ativo }: { nivel: number; ativo: boolean }): React.JSX.Element {
  const alturas = [6, 10, 14, 18, 13, 8]
  return (
    <div className="flex items-end gap-0.5" style={{ height: '18px', paddingBottom: '11px' }}>
      {alturas.map((altura, i) => {
        const limite = (i + 1) * 0.02
        const aceso = ativo && nivel > limite
        return (
          <span
            key={i}
            style={{
              width: '4px',
              height: `${altura}px`,
              background: aceso ? 'var(--mk-verde)' : 'var(--mk-painel-borda)'
            }}
          />
        )
      })}
    </div>
  )
}

export default App
