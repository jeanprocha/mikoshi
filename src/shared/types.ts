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
  /** Por que esta ação não pôde ser desfeita automaticamente. */
  motivo?: string
}

export type VozEstado = 'parado' | 'carregando' | 'pronto' | 'erro'

export type ResumoOrcamento = {
  mes: string
  limiteUsd: number
  totalUsd: number
  realUsd: number
  testeUsd: number
  porModelo: Record<string, number>
  /** totalUsd / limiteUsd — pode passar de 1. */
  fracao: number
}

export type MikoshiEvent =
  | { kind: 'session-init'; model: string }
  | { kind: 'voz-status'; estado: VozEstado; detalhe?: string }
  | { kind: 'voz-alternar-gravacao' }
  | { kind: 'voz-transcrito'; texto: string }
  | { kind: 'voz-audio'; audioBase64: string; formato: string }
  | { kind: 'voz-silenciar' }
  /** A Mikoshi pediu para escutar o PC (ferramenta `ouvir_o_pc`). */
  | { kind: 'voz-capturar-pc'; id: string; segundos: number }
  /** Um sentido dela ligou/desligou — para o indicador na UI. */
  | { kind: 'percepcao'; sentido: string; ativo: boolean }
  /** Guardou cópia antes de alterar — a ação foi liberada por ser reversível. */
  | { kind: 'backup-feito'; arquivos: string[] }
  /** Aviso discreto no chat (ex.: "⏹" quando ela é interrompida). */
  | { kind: 'nota'; texto: string }
  /** O roteador trocou de modelo no meio da conversa (ver roteador.ts). */
  | { kind: 'modelo-trocado'; modelo: string; motivo: string }
  /** Ctrl+Alt+P: mata qualquer execução em andamento (turno, fala, gravação). */
  | { kind: 'panico' }
  /** Estado atual de "iniciar com o Windows" — reportado no boot e após mudança. */
  | { kind: 'autostart'; ligado: boolean }
  | { kind: 'text-delta'; text: string }
  | { kind: 'block-done' }
  | { kind: 'tool-start'; toolName: string }
  | { kind: 'tool-request'; request: ToolRequest }
  | { kind: 'tool-resolved'; id: string; approved: boolean }
  | {
      kind: 'turn-done'
      /** Acumulado da sessão inteira — o que o rodapé já mostrava. */
      costUsd: number
      /** O que ESTE turno custou — é isto que o orçamento mensal soma. */
      custoDoTurno: number
      durationMs: number
      isError: boolean
      errorText?: string
    }
  | { kind: 'error'; message: string }
  /** Estado do orçamento do mês — emitido no boot e após cada turno. */
  | { kind: 'orcamento'; resumo: ResumoOrcamento }

export type MikoshiApi = {
  send: (text: string) => void
  respondTool: (id: string, approved: boolean) => void
  interrupt: () => void
  /** Registra o listener e devolve a função de cleanup. */
  onEvent: (cb: (evt: MikoshiEvent) => void) => () => void

  /** Áudio gravado (PCM16 16 kHz mono) → transcreve e envia ao agente. */
  enviarAudio: (pcm: ArrayBuffer) => void
  /**
   * Frase captada pela escuta contínua. O main transcreve e só age se ela
   * começava com "Mikoshi"; `duranteFala` endurece o critério enquanto a
   * própria Mikoshi está falando.
   */
  enviarAmbiente: (pcm: ArrayBuffer, duranteFala: boolean) => void
  /** Devolve ao main o áudio do PC que a Mikoshi pediu para escutar. */
  responderCapturaPc: (id: string, pcm: ArrayBuffer | null) => void
  /** Liga/desliga a fala da Mikoshi. */
  definirMudo: (mudo: boolean) => void
  /** Encerra a sessão atual do agente; a memória em arquivo continua intacta. */
  novaConversa: () => void
  /** Pede o estado atual de "iniciar com o Windows" (vem via evento 'autostart'). */
  pedirAutostart: () => void
  /** Só muda quando o Jean decide explicitamente pela UI. */
  definirAutostart: (ligado: boolean) => void
  /** Pede o resumo atual do orçamento (vem via evento 'orcamento'). */
  pedirOrcamento: () => void
  /** Muda o limite mensal — só quando o Jean decide, pela UI ou por voz. */
  definirLimiteOrcamento: (usd: number) => void
}
