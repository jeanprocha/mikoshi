import { useEffect, useRef, useState } from 'react'
import type { ToolRequest } from '../../shared/types'
import type { MikoshiRuntime } from './ilha/useMikoshiRuntime'
import { useTransporte } from './transporte/useTransporte'
import ToolCard from './components/ToolCard'
import Markdown from './components/Markdown'
import { IconeMicrofone, IconeParar } from './components/Icones'
import { nomeAcao, nomeCurto } from './components/nomesFerramentas'

/** Cap defensivo: sessões de voz longas nunca disparam 'nova-conversa'. */
const ITENS_MAX = 400

/** Mesma união de `modelo-trocado` (shared/types.ts) — local para o renderer não importar `roteador.ts` (arquivo do main). */
type Esforco = 'low' | 'medium' | 'high' | null

type ChatItem =
  | { id: number; kind: 'user'; text: string; porVoz?: boolean; em: number }
  | {
      id: number
      kind: 'assistant'
      text: string
      done: boolean
      modelo: string | null
      esforco: Esforco
      /** Nome curto de cada ferramenta usada no turno, na ordem das chamadas — o rodapé (item 4) agrupa em etiquetas via `nomesFerramentas.ts`. */
      ferramentas: string[]
      duracaoMs?: number
      /** G.13 item 5: quando o item nasceu — dá o "hoje 23:41"/"ontem 21:10" do rodapé. */
      em: number
    }
  | {
      id: number
      kind: 'tool'
      request: ToolRequest
      state: 'pending' | 'approved' | 'denied'
      em: number
    }
  | { id: number; kind: 'note'; text: string; error?: boolean; em: number }

let nextId = 1

/** 2100 → "2,1s" — vírgula decimal, não ponto (G.11 §3, o pin da resposta). */
function formatDuracao(ms: number): string {
  return `${(ms / 1000).toFixed(1).replace('.', ',')}s`
}

/** hh:mm com zero à esquerda — usado pelas notas discretas (G.13 item 5). */
function hora(em: number): string {
  const d = new Date(em)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * "hoje 23:41" / "ontem 21:10" / "10/09 21:10" — o dia e hora embaixo do
 * balão do Jean (item 3) e no rodapé da fala dela (item 4). Compara pelo
 * calendário local, não por 24h corridas: 23h59 de ontem para 00h01 de hoje
 * já é "ontem"/"hoje", não "há 2 minutos".
 */
function formatarDiaHora(em: number): string {
  const d = new Date(em)
  const agora = new Date()
  const mesmoDia = (a: Date, b: Date): boolean =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  if (mesmoDia(d, agora)) return `hoje ${hora(em)}`
  const ontem = new Date(agora)
  ontem.setDate(ontem.getDate() - 1)
  if (mesmoDia(d, ontem)) return `ontem ${hora(em)}`
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${hora(em)}`
}

/**
 * "pesquisou no Google · leu a atividade (4×)" vira duas etiquetas
 * separadas, não uma frase só — uma por ferramenta distinta usada no turno,
 * na ordem em que apareceu primeiro, com contagem quando repetiu (item 4).
 * `ToolSearch` nunca aparece: `nomeAcao` devolve `null` para ela.
 */
function etiquetasFerramentas(ferramentas: string[]): string[] {
  const ordem: string[] = []
  const contagem = new Map<string, number>()
  for (const f of ferramentas) {
    if (!contagem.has(f)) ordem.push(f)
    contagem.set(f, (contagem.get(f) ?? 0) + 1)
  }
  const etiquetas: string[] = []
  for (const chave of ordem) {
    const nome = nomeAcao(chave, contagem.get(chave) ?? 1)
    if (nome) etiquetas.push(nome)
  }
  return etiquetas
}

type Props = {
  /**
   * Ausente na mesa (docs/G9-CABINE.md §4 9.5): microfone, escuta contínua e
   * captura do PC são exclusivos do Electron (useMikoshiRuntime.ts fala com
   * `navigator.mediaDevices`, que não existe do lado de fora). Desde o G.13
   * (docs/G13-PALCO-NO-USO-REAL.md, item 1) os controles de voz saíram do
   * cabeçalho para o card O AGORA do trilho (Agente B) — `runtime` continua
   * aceito aqui só porque o rodapé ainda precisa dele para o `Medidor` de
   * nível. O resto do chat (histórico, envio, ferramentas) é o MESMO código
   * para os dois hospedeiros, e é essa reutilização que faz a 9.5 não
   * duplicar `App.tsx`.
   */
  runtime?: MikoshiRuntime
  /** false: o componente segue montado (o áudio não pode parar), só não desenha nada. */
  visivel: boolean
  /**
   * O botão de ajustes — não mora mais no cabeçalho do chat (G.13 item 1: a
   * chave "dispositivo" foi para O AGORA, que chama Ajustes por conta
   * própria). Continua aceita aqui, opcional, porque a Ilha ainda passa —
   * simplesmente não é lida por este componente.
   */
  onAbrirAjustes?: () => void
  /**
   * G.11 (docs/G11-LINHA-DE-PASSOS.md §3): a Ilha passa `true` — o cartão de
   * confirmação mora no painel PENDÊNCIAS do trilho, não no fluxo do chat.
   * A mesa não passa nada: sem trilho lá, o `ToolCard` continua inline, como
   * sempre foi (docs/G9-CABINE.md §4 9.5).
   */
  pendenciasForaDoChat?: boolean
  /**
   * A chave "fechar" — não mora mais no cabeçalho do chat (G.13 item 1: foi
   * para O AGORA). Continua aceita aqui, opcional, porque a Ilha ainda
   * passa — simplesmente não é lida por este componente.
   */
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
function App({ runtime, visivel, pendenciasForaDoChat }: Props): React.JSX.Element | null {
  const transporte = useTransporte()
  const [items, setItems] = useState<ChatItem[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [activity, setActivity] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  // Refs (não state): lidos DENTRO do handler de eventos, registrado uma vez
  // só no mount (deps `[]`) — um `useState` lido direto ali leria sempre o
  // valor do primeiro render (stale closure). O pin de cada resposta (G.11
  // §3) precisa do modelo/esforço NO INSTANTE em que ela respondeu, não do
  // mais recente — por isso nem viram `useState`: nenhum chip global precisa
  // re-renderizar quando mudam, só o balão que nasce depois.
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
          ferramentasTurnoRef.current = []
          break

        case 'voz-transcrito':
          if (evt.texto) {
            setItems((prev) => [
              ...prev,
              { id: nextId++, kind: 'user', text: evt.texto, porVoz: true, em: Date.now() }
            ])
            setBusy(true)
          } else {
            // Sem repetir o aviso: várias tentativas seguidas viravam uma
            // parede de "não entendi" no meio da conversa.
            setItems((prev) => {
              const ultimo = prev[prev.length - 1]
              if (ultimo?.kind === 'note' && ultimo.text.startsWith('não entendi')) return prev
              return [
                ...prev,
                { id: nextId++, kind: 'note', text: 'não entendi — tente de novo', em: Date.now() }
              ]
            })
          }
          break

        case 'nota':
          setItems((prev) => [
            ...prev,
            { id: nextId++, kind: 'note', text: evt.texto, em: Date.now() }
          ])
          break

        case 'panico':
          // Ctrl+Alt+P: cala a fala (voz-silenciar chega junto, tratado no
          // runtime), cancela qualquer gravação e destrava a UI na hora.
          setBusy(false)
          setActivity(null)
          setItems((prev) => [
            ...prev,
            { id: nextId++, kind: 'note', text: 'pânico — tudo interrompido', em: Date.now() }
          ])
          break

        case 'nova-conversa':
          setItems([])
          setBusy(false)
          setActivity(null)
          break

        case 'backup-feito':
          setItems((prev) => [
            ...prev,
            {
              id: nextId++,
              kind: 'note',
              text: `cópia guardada de ${evt.arquivos.map((a) => a.split(/[\\/]/).pop()).join(', ')}`,
              em: Date.now()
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
                modelo: modeloRef.current,
                esforco: esforcoRef.current,
                ferramentas: [...ferramentasTurnoRef.current],
                em: Date.now()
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
            { id: nextId++, kind: 'tool', request: evt.request, state: 'pending', em: Date.now() }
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
                  error: evt.isError,
                  em: Date.now()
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
            { id: nextId++, kind: 'note', text: evt.message, error: true, em: Date.now() }
          ])
          break
      }
    })
    return unsubscribe
  }, [])

  useEffect(() => {
    if (visivel) bottomRef.current?.scrollIntoView()
  }, [items, activity, visivel])

  function send(): void {
    const text = draft.trim()
    if (!text || busy) return
    setItems((prev) => [...prev, { id: nextId++, kind: 'user', text, em: Date.now() }])
    setDraft('')
    setBusy(true)

    transporte.send(text)
  }

  function respondTool(id: string, approved: boolean): void {
    transporte.respondTool(id, approved)
  }

  if (!visivel) return null

  const haPendencia = items.some((i) => i.kind === 'tool' && i.state === 'pending')

  return (
    <div className="mk-painel mikoshi-materializar flex h-full w-full flex-col overflow-hidden">
      {/* G.13 item 1 (docs/G13-PALCO-NO-USO-REAL.md): ouvindo/voz/falar/
          dispositivo/nova conversa/fechar mudaram de casa para o card O
          AGORA, no trilho (Agente B) — aqui fica só a identidade (MIKOSHI) e
          o único estado que este painel ainda precisa avisar sozinho: há
          pendência esperando o Jean. O espaço à direita fica reservado —
          é onde a próxima rodada põe as abas de conversa (item 7 do plano). */}
      <header
        className="flex items-center gap-3 px-5 py-3"
        style={{ borderBottom: '1px solid var(--mk-painel-borda)' }}
      >
        <div className="flex items-center gap-2">
          <h1
            className="mk-serigrafia"
            style={{ fontSize: '12px', opacity: 1, color: 'var(--mk-ciano)' }}
          >
            MIKOSHI
          </h1>
          <span
            className={`mk-led ${haPendencia ? 'mk-led-laranja' : ''}`}
            title={haPendencia ? 'há um pedido esperando sua confirmação' : 'sem pendências'}
          />
        </div>
        <div className="flex-1" />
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
                // Item 3 (G.13): o balão dele, com dia e hora embaixo,
                // discreto e alinhado à direita como o próprio balão.
                return (
                  <div key={item.id} className="mikoshi-materializar flex flex-col items-end gap-1">
                    <div className="mk-balao flex items-start gap-1.5 whitespace-pre-wrap">
                      {item.porVoz && (
                        <span style={{ opacity: 0.6, marginTop: '2px' }}>
                          <IconeMicrofone />
                        </span>
                      )}
                      <span>{item.text}</span>
                    </div>
                    <span className="mk-pin" style={{ fontSize: '11px' }}>
                      {formatarDiaHora(item.em)}
                    </span>
                  </div>
                )
              case 'assistant': {
                // Item 4 (G.13): bloco próprio (fundo Cartão, raio de
                // Painel), não um balão com rabicho — a coluna de 132px do
                // G.11 (turno/modelo/ferramentas/duração à esquerda) saiu;
                // a mesma leitura de máquina agora é um rodapé de uma linha
                // só, embaixo da prosa.
                const etiquetas = etiquetasFerramentas(item.ferramentas)
                const rodape = [formatarDiaHora(item.em), item.modelo?.replace(/^claude-/, '')]
                  .filter((v): v is string => !!v)
                  .concat(etiquetas)
                return (
                  <div key={item.id} className="mikoshi-materializar mk-fala-bloco">
                    <div className="mk-fala">
                      <Markdown text={item.text} />
                      {!item.done && (
                        <span className="animate-pulse" style={{ color: 'var(--mk-ciano)' }}>
                          ▍
                        </span>
                      )}
                    </div>
                    <div
                      className="mk-pin mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1"
                      style={{ fontSize: '11px' }}
                    >
                      {rodape.map((parte, i) => (
                        <span key={i}>
                          {i > 0 && <span style={{ opacity: 0.5 }}>· </span>}
                          {parte}
                        </span>
                      ))}
                      {item.duracaoMs != null && (
                        <span style={{ opacity: 0.6 }}>
                          {rodape.length > 0 && <span style={{ opacity: 0.5 }}>· </span>}
                          {formatDuracao(item.duracaoMs)}
                        </span>
                      )}
                    </div>
                  </div>
                )
              }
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
                    <div key={item.id} className="mikoshi-materializar flex items-center gap-2.5">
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
                // Item 5 (G.13): linha discreta e centralizada, agora também com a hora.
                return (
                  <p
                    key={item.id}
                    className="mk-pin mikoshi-materializar text-center"
                    style={{ color: item.error ? 'var(--mk-vermelho)' : undefined }}
                  >
                    <span style={{ opacity: 0.6 }}>{hora(item.em)}</span> · {item.text}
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
 * mesma amostra que O AGORA, no trilho, também lê).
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
