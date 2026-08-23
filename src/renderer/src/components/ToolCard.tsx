import type { ToolRequest } from '../../../shared/types'

type Props = {
  request: ToolRequest
  state: 'pending' | 'approved' | 'denied'
  onRespond: (id: string, approved: boolean) => void
}

function inputPreview(input: Record<string, unknown>): string {
  if (typeof input.command === 'string') return input.command
  if (typeof input.file_path === 'string') {
    const content = typeof input.content === 'string' ? `\n\n${input.content}` : ''
    return `${input.file_path}${content}`
  }
  return JSON.stringify(input, null, 2)
}

/**
 * Linguagem do HUD (docs/G1-HUD.md §2.1): pendente é o mesmo "quente" âmbar
 * do estado "esperando você" no orb — a mesma coisa muda de humor, não troca
 * de paleta à toa. Aprovado/negado usam o verde/cinza já conhecidos, mas
 * mantêm a borda superior fina (o "arco") e o mono para dado, não prosa.
 */
function ToolCard({ request, state, onRespond }: Props): React.JSX.Element {
  const preview = inputPreview(request.input)
  const acento =
    state === 'pending' ? '#ffa62b' : state === 'approved' ? '#10b981' : '#52525b'

  return (
    <div
      className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3"
      style={{ borderTop: `2px solid ${acento}` }}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="mikoshi-mono text-xs font-medium tracking-wide text-zinc-200">
          {(request.displayName ?? request.toolName).toUpperCase()}
        </span>
        {state === 'approved' && (
          <span className="mikoshi-mono text-[10px] tracking-widest text-emerald-400">✓ PERMITIDO</span>
        )}
        {state === 'denied' && (
          <span className="mikoshi-mono text-[10px] tracking-widest text-zinc-500">✗ NEGADO</span>
        )}
      </div>

      {/* A explicação do que o comando faz vem primeiro e legível: o Jean
          nega o que não entende, e decifrar PowerShell não é tarefa dele. */}
      {request.description && (
        <p className="mt-1.5 text-sm text-zinc-300">{request.description}</p>
      )}
      {request.title && !request.description && (
        <p className="mt-1 text-xs text-zinc-400">{request.title}</p>
      )}

      {/* Só chega aqui o que não dá para desfazer — dizer por quê ajuda o
          Jean a decidir sem precisar ler o comando inteiro. */}
      {request.motivo && state === 'pending' && (
        <p className="mt-1.5 flex items-start gap-1.5 text-xs text-amber-300/90">
          <span>⚠</span>
          <span>Não dá para desfazer: {request.motivo}.</span>
        </p>
      )}

      <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-zinc-950 p-2.5 font-mono text-xs text-zinc-300">
        {preview}
      </pre>

      {state === 'pending' && (
        <div className="mt-2.5 flex gap-2">
          <button
            onClick={() => onRespond(request.id, true)}
            className="mikoshi-mono rounded-md bg-amber-700/90 px-3.5 py-1.5 text-xs font-medium tracking-wide text-amber-50 hover:bg-amber-600"
          >
            PERMITIR
          </button>
          <button
            onClick={() => onRespond(request.id, false)}
            className="mikoshi-mono rounded-md border border-zinc-700 px-3.5 py-1.5 text-xs tracking-wide text-zinc-300 hover:bg-zinc-800"
          >
            NEGAR
          </button>
        </div>
      )}
    </div>
  )
}

export default ToolCard
