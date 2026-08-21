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

function ToolCard({ request, state, onRespond }: Props): React.JSX.Element {
  const preview = inputPreview(request.input)
  const borderColor =
    state === 'pending'
      ? 'border-amber-700/60'
      : state === 'approved'
        ? 'border-emerald-800/60'
        : 'border-zinc-800'

  return (
    <div className={`rounded-xl border ${borderColor} bg-zinc-900/70 p-3`}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium text-zinc-200">
          {request.displayName ?? request.toolName}
        </span>
        {state === 'approved' && <span className="text-xs text-emerald-400">✓ permitido</span>}
        {state === 'denied' && <span className="text-xs text-zinc-500">✗ negado</span>}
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

      <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-zinc-950 p-2.5 font-mono text-xs text-zinc-300">
        {preview}
      </pre>


      {state === 'pending' && (
        <div className="mt-2.5 flex gap-2">
          <button
            onClick={() => onRespond(request.id, true)}
            className="rounded-lg bg-emerald-800 px-3.5 py-1.5 text-xs font-medium text-emerald-50 hover:bg-emerald-700"
          >
            Permitir
          </button>
          <button
            onClick={() => onRespond(request.id, false)}
            className="rounded-lg border border-zinc-700 px-3.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
          >
            Negar
          </button>
        </div>
      )}
    </div>
  )
}

export default ToolCard
