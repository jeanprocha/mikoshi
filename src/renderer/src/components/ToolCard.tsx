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
 * G.11 (docs/G11-LINHA-DE-PASSOS.md §3): matéria de cartão-em-painel — o
 * cartão agora vive DENTRO do painel PENDÊNCIAS do trilho (Agente A), que já
 * carrega a serigrafia e o LED laranja. A borda superior de 2px colorida do
 * G1 sai por isso: não precisa mais se apresentar sozinho. As MESMAS cores
 * de sempre continuam valendo (DESIGN.md → "A Regra Uma Cor, Um
 * Significado"): laranja é "esperando você", verde é "deu certo".
 */
function ToolCard({ request, state, onRespond }: Props): React.JSX.Element {
  const preview = inputPreview(request.input)

  return (
    <div className="mk-cartao flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <span className="mk-serigrafia" style={{ color: 'var(--mk-laranja)', opacity: 1 }}>
          {request.displayName ?? request.toolName}
        </span>
        {state === 'approved' && (
          <span className="mk-serigrafia" style={{ color: 'var(--mk-verde)', opacity: 1 }}>
            ✓ permitido
          </span>
        )}
        {state === 'denied' && <span className="mk-serigrafia">✗ negado</span>}
      </div>

      {/* A explicação do que o comando faz vem primeiro e legível: o Jean
          nega o que não entende, e decifrar PowerShell não é tarefa dele. */}
      {request.description && (
        <p className="text-sm text-[var(--mk-prata)]">{request.description}</p>
      )}
      {request.title && !request.description && <p className="mk-pin">{request.title}</p>}

      {/* Só chega aqui o que não dá para desfazer — dizer por quê ajuda o
          Jean a decidir sem precisar ler o comando inteiro. */}
      {request.motivo && state === 'pending' && (
        <p className="text-xs" style={{ color: 'var(--mk-laranja)' }}>
          Não dá para desfazer: {request.motivo}.
        </p>
      )}

      <pre
        className="max-h-48 overflow-auto whitespace-pre-wrap text-xs"
        style={{
          margin: 0,
          padding: '8px 10px',
          background: 'var(--mk-mostrador)',
          border: '1px solid var(--mk-painel-borda)',
          borderRadius: 'var(--mk-raio-mostrador)',
          color: 'var(--mk-rotulo)',
          fontFamily: 'var(--mk-dado)'
        }}
      >
        {preview}
      </pre>

      {/* G.14 onda 1, achados #43/#44: os dois botões que decidem o pedido
          não diziam a consequência — o Jean tinha que ler o cartão inteiro
          para saber o que cada um faz. */}
      {state === 'pending' && (
        <div className="flex gap-2">
          <button
            onClick={() => onRespond(request.id, true)}
            className="mk-chave mk-chave-primaria"
            title="Permitir — ela executa isto agora"
          >
            PERMITIR
          </button>
          <button
            onClick={() => onRespond(request.id, false)}
            className="mk-chave"
            title="Negar — ela não executa e segue sem isto"
          >
            NEGAR
          </button>
        </div>
      )}
    </div>
  )
}

export default ToolCard
