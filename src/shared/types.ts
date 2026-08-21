// Contrato compartilhado entre main, preload e renderer.

export type ToolRequest = {
  id: string
  toolName: string
  input: Record<string, unknown>
  /** Frase pronta do SDK, ex.: "Claude quer executar Get-Date" */
  title?: string
  /** Rótulo curto, ex.: "Executar comando" */
  displayName?: string
  description?: string
}

export type MikoshiEvent =
  | { kind: 'session-init'; model: string }
  | { kind: 'text-delta'; text: string }
  | { kind: 'block-done' }
  | { kind: 'tool-start'; toolName: string }
  | { kind: 'tool-request'; request: ToolRequest }
  | { kind: 'tool-resolved'; id: string; approved: boolean }
  | {
      kind: 'turn-done'
      costUsd: number
      durationMs: number
      isError: boolean
      errorText?: string
    }
  | { kind: 'error'; message: string }

export type MikoshiApi = {
  send: (text: string) => void
  respondTool: (id: string, approved: boolean) => void
  interrupt: () => void
  /** Registra o listener e devolve a função de cleanup. */
  onEvent: (cb: (evt: MikoshiEvent) => void) => () => void
}
