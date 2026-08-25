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

/** Snapshot do que está acontecendo no PC agora — ver contexto.ts (G.5). */
export type ResumoContexto = {
  programa: string | null
  titulo: string | null
  /** Em reunião OU tela cheia — voz calada, HUD só com o tick discreto. */
  discreto: boolean
  emReuniao: boolean
}

/** Snapshot da atividade ativa num projeto — ver atividades.ts (G.7.6). */
export type ResumoAtividade = {
  projeto: string
  titulo: string
  estado: string
  fases: Array<{ numero: number; nome: string; estado: string; tentativa: number }>
} | null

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
  /** Mensagem enviada ao agente (texto, voz ou teste) — o HUD mostra "pensando" a partir daqui, antes do primeiro token. */
  | { kind: 'turno-iniciado' }
  /** Ouviu o próprio nome na escuta contínua — o pulso de "oi?" do HUD. */
  | { kind: 'acordou' }
  /** Captura de microfone em andamento (explícita ou pela escuta contínua). */
  | { kind: 'ouvindo-voce'; ativo: boolean }
  /** Reprodução da fala dela em andamento (Reprodutor.falando). */
  | { kind: 'falando-mikoshi'; ativo: boolean }
  /** Um lembrete disparou — antes da nota, para o HUD reagir na hora certa. */
  | { kind: 'lembrete-disparado'; texto: string }
  /** Escuta contínua (wake word) ligada/desligada — o ponto que respira no anel. */
  | { kind: 'escuta-continua'; ligado: boolean }
  /** A sessão do agente foi zerada — o console limpa o histórico exibido.
   * Único emissor real: `comecarNovaConversa()`. Achado testando: o botão da UI
   * já limpava a tela sozinho (otimista), mas o arnês de testes chama a MESMA
   * função sem passar pelo botão — sem este evento, cada rodada de teste
   * empilhava no `items` para sempre. Foi o que inflou o renderer do console
   * a 323 MB numa única noite de testes (ver G1-HUD.md §9.6, achado irmão). */
  | { kind: 'nova-conversa' }
  /** Programa em foco / modo discreto mudou (ver contexto.ts, G.5). */
  | { kind: 'contexto'; resumo: ResumoContexto }
  /** Estado atual de "ela percebe o que estou fazendo" — reportado no boot e após mudança. */
  | { kind: 'contexto-percebendo'; ligado: boolean }
  /** Atividade (G.7.6) mudou de estado ou de fase — null quando nenhuma está ativa. */
  | { kind: 'atividade'; resumo: ResumoAtividade }

/** Sinal de áudio ao vivo para o HUD — nível geral e um corte grave/agudo bem simples (não é FFT: ver gravador.ts). */
export type SinalAudio = { nivel: number; grave: number; agudo: number }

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
  /** Pede o estado atual de "ela percebe o que estou fazendo" (vem via 'contexto-percebendo'). */
  pedirContexto: () => void
  /** Toggle de privacidade do G.5 — só muda quando o Jean decide. */
  definirContexto: (ligado: boolean) => void

  // --- Espelhados para o HUD (janela de presença) ---
  /** Captura de microfone ligou/desligou — o HUD mostra "escutando". */
  avisarOuvindo: (ativo: boolean) => void
  /** Reprodução da fala dela ligou/desligou — o HUD mostra "falando". */
  avisarFalando: (ativo: boolean) => void
  /** Escuta contínua (wake word) ligou/desligou. */
  avisarEscutaContinua: (ligado: boolean) => void
  /** Sinal de áudio ao vivo (mic ou fala dela, o que estiver ativo agora) para o orb reagir. */
  enviarSinalHud: (sinal: SinalAudio) => void
}

/** API exposta só na janela do HUD (overlay) — deliberadamente menor que MikoshiApi. */
export type HudApi = {
  onEvent: (cb: (evt: MikoshiEvent) => void) => () => void
  onSinal: (cb: (sinal: SinalAudio) => void) => () => void
  /** true = mouse sobre o orb: a janela deixa de ser clique-através. */
  definirHover: (hover: boolean) => void
  /** Arrastou o orb — delta em pixels de tela. */
  arrastar: (dx: number, dy: number) => void
  /** Soltou o arraste — agora persiste a posição. */
  soltarArraste: () => void
  /** Clicou sem arrastar — traz o console para frente. */
  abrirConsole: () => void
}
