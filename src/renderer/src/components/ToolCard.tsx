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
  // enviar_ao_claude_code: o texto é o que importa decidir — vem primeiro e
  // sem aspas de JSON no meio, o alvo (sessionId) só como referência abaixo.
  if (typeof input.mensagem === 'string' && typeof input.sessionId === 'string') {
    return `${input.mensagem}\n\n(sessão: ${input.sessionId})`
  }
  return JSON.stringify(input, null, 2)
}

/**
 * As MESMAS cores da linha da ilha (DESIGN.md → "A Regra Uma Cor, Um
 * Significado"): a partir da 7.7.4 o hover na linha laranja revela este
 * cartão, então os dois precisam ser a mesma coisa se abrindo — laranja
 * #ff8130 é "esperando você" na linha e aqui, verde #34d17b é "deu certo"
 * nos dois. Antes daqui ficavam âmbar #ffa62b e esmeralda #10b981, o que
 * daria dois alaranjados e dois verdes lado a lado na mesma tela.
 * Mantém-se do G1 a borda superior fina (o "arco" do anel) e o mono para
 * dado, não prosa.
 */
function ToolCard({ request, state, onRespond }: Props): React.JSX.Element {
  const preview = inputPreview(request.input)
  const acento = state === 'pending' ? '#ff8130' : state === 'approved' ? '#34d17b' : '#52525b'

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
          <span className="mikoshi-mono text-[10px] tracking-widest text-[#34d17b]">
            ✓ PERMITIDO
          </span>
        )}
        {state === 'denied' && (
          <span className="mikoshi-mono text-[10px] tracking-widest text-zinc-500">✗ NEGADO</span>
        )}
      </div>

      {/* A explicação do que o comando faz vem primeiro e legível: o Jean
          nega o que não entende, e decifrar PowerShell não é tarefa dele. */}
      {request.description && <p className="mt-1.5 text-sm text-zinc-300">{request.description}</p>}
      {request.title && !request.description && (
        <p className="mt-1 text-xs text-zinc-400">{request.title}</p>
      )}

      {/* Só chega aqui o que não dá para desfazer — dizer por quê ajuda o
          Jean a decidir sem precisar ler o comando inteiro. */}
      {request.motivo && state === 'pending' && (
        <p className="mt-1.5 flex items-start gap-1.5 text-xs text-[#ff8130]/90">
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
            className="mikoshi-mono rounded-md bg-[#ff8130]/90 px-3.5 py-1.5 text-xs font-medium tracking-wide text-[#1c1206] hover:bg-[#ff8130]"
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
