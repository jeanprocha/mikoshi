/**
 * Nomes humanos de ferramenta — módulo compartilhado (G.13,
 * docs/G13-PALCO-NO-USO-REAL.md, item 5): o mapa nasceu dentro de
 * `ilha/Espelho.tsx` (aba EXECUÇÃO, Agente D) e mudou de casa para cá porque
 * o chat (App.tsx, Agente C) precisa da MESMA tradução para as etiquetas do
 * rodapé de cada fala dela. Um lugar só decide "o que o Jean lê quando ela
 * usou Read três vezes" — os dois consumidores só mudam a MOLDURA (uma frase
 * juntada por " · " na aba EXECUÇÃO, uma etiqueta por ferramenta no chat).
 */

/** Formata a ação de uma ferramenta dado quantas vezes ela rodou no grupo/turno. */
type FormatoAcao = (n: number) => string

/** "leu 3 arquivos" — o substantivo muda no plural. */
function acaoContavel(verbo: string, singular: string, plural: string): FormatoAcao {
  return (n) => `${verbo} ${n} ${n === 1 ? singular : plural}`
}

/** "pesquisou no Google" — ação sem contagem natural; repetida, ganha "(N×)". */
function acaoFixa(texto: string): FormatoAcao {
  return (n) => (n > 1 ? `${texto} (${n}×)` : texto)
}

/** 'mcp__mikoshi__ver_a_tela' → 'ver_a_tela' — o prefixo é encanamento do MCP, nunca aparece pro Jean. */
export function nomeCurto(ferramenta: string): string {
  return ferramenta.replace(/^mcp__.*?__/, '')
}

/**
 * Ferramentas que nunca viram etiqueta nem entram num resumo: são
 * encanamento do SDK, não uma ação que a Mikoshi tomou. `ToolSearch` (busca
 * de ferramenta adiada) é a única hoje — se aparecer sozinha num turno/grupo,
 * quem chama `nomeAcao` recebe `null` e descarta.
 */
const FERRAMENTAS_OCULTAS = new Set(['ToolSearch'])

/** O mapa nome curto → formato. Ferramentas genéricas do SDK primeiro, depois as próprias da Mikoshi (src/main/ferramentas.ts), depois as da cabine (src/main/ferramentasCabine.ts) e as de memória (src/main/ferramentasMemoria.ts). */
const MAPA_ACOES: Record<string, FormatoAcao> = {
  // --- genéricas do Claude Code / subagentes de projeto ---
  Read: acaoContavel('leu', 'arquivo', 'arquivos'),
  Bash: acaoContavel('rodou', 'comando', 'comandos'),
  Grep: acaoFixa('procurou no código'),
  Glob: acaoFixa('listou arquivos'),
  Edit: acaoContavel('editou', 'arquivo', 'arquivos'),
  Write: acaoContavel('editou', 'arquivo', 'arquivos'),
  MultiEdit: acaoContavel('editou', 'arquivo', 'arquivos'),
  WebFetch: acaoFixa('pesquisou'),
  WebSearch: acaoFixa('pesquisou'),

  // --- modo trabalho (arquiteta/executor, rodando na VPS) ---
  consultar_ambiente: acaoFixa('consultou o ambiente'),
  executar_fase: (n) => (n === 1 ? 'executou uma fase' : `executou ${n} fases`),
  observar_projeto: acaoFixa('olhou o projeto'),

  // --- sentidos e ferramentas próprias da Mikoshi (ferramentas.ts) ---
  ouvir_o_pc: acaoFixa('ouviu o PC'),
  ver_a_tela: acaoFixa('viu a tela'),
  copias_de_seguranca: acaoFixa('consultou as cópias de segurança'),
  restaurar_arquivo: acaoContavel('restaurou', 'arquivo', 'arquivos'),
  registrar_projeto: acaoFixa('registrou o projeto'),
  listar_projetos: acaoFixa('listou os projetos'),
  historico_do_projeto: acaoFixa('consultou o histórico do projeto'),
  ler_atividade: acaoFixa('leu a atividade'),
  estado_do_trabalho: acaoFixa('conferiu o estado do trabalho'),
  onboarding_projeto: acaoFixa('fez o onboarding do projeto'),
  discovery_projeto: acaoFixa('fez o discovery do projeto'),
  trabalhar_no_projeto: acaoFixa('trabalhou no projeto'),
  interromper_trabalho: acaoFixa('interrompeu o trabalho'),
  entregar_a_arquiteta: acaoFixa('entregou à Arquiteta'),
  responder_a_arquiteta: acaoFixa('respondeu à Arquiteta'),
  abrir_no_navegador: acaoFixa('abriu no navegador'),
  abrir_arquivo: acaoContavel('abriu', 'arquivo', 'arquivos'),
  criar_lembrete: acaoContavel('criou', 'lembrete', 'lembretes'),
  listar_lembretes: acaoFixa('listou os lembretes'),
  cancelar_lembrete: acaoFixa('cancelou um lembrete'),
  controlar_o_pc: acaoFixa('pediu para controlar o PC'),
  clicar: acaoContavel('clicou', 'vez', 'vezes'),
  digitar: acaoFixa('digitou'),
  teclar: acaoFixa('apertou uma tecla'),
  mover_mouse: acaoFixa('moveu o mouse'),
  rolar_tela: acaoFixa('rolou a tela'),
  janela_ativa: acaoFixa('olhou a janela ativa'),
  listar_sessoes_claude_code: acaoFixa('listou sessões do Claude Code'),
  enviar_ao_claude_code: acaoFixa('mandou mensagem ao Claude Code'),
  anotar_iniciativa: acaoFixa('anotou uma iniciativa'),
  guardar_para_a_volta: acaoFixa('guardou algo para quando você voltar'),
  buscar_no_google: acaoFixa('pesquisou no Google'),

  // --- memória (ferramentasMemoria.ts) ---
  lembrar: acaoContavel('anotou', 'lembrança', 'lembranças'),
  esquecer: acaoFixa('apagou da memória'),
  anotar_procedimento: acaoFixa('anotou um procedimento'),

  // --- a cabine, o computador dela na VPS (ferramentasCabine.ts) ---
  ver_cabine: acaoFixa('viu a cabine'),
  navegar_na_cabine: acaoFixa('navegou na cabine'),
  clicar_na_cabine: acaoContavel('clicou', 'vez', 'vezes'),
  digitar_na_cabine: acaoFixa('digitou na cabine'),
  teclar_na_cabine: acaoFixa('apertou uma tecla na cabine'),
  rolar_cabine: acaoFixa('rolou a cabine'),
  ler_pagina_da_cabine: acaoFixa('leu a página da cabine'),
  abas_da_cabine: acaoFixa('olhou as abas da cabine')
}

/** Ferramenta sem entrada no mapa: o próprio nome curto, `_` virando espaço. */
function formatarAcaoDesconhecida(chave: string, n: number): string {
  const rotulo = chave.replace(/_/g, ' ')
  return n > 1 ? `${rotulo} (${n}×)` : rotulo
}

/**
 * O nome humano de uma ferramenta já em nome curto (ver `nomeCurto`), dado
 * quantas vezes ela rodou. Devolve `null` para ferramentas ocultas
 * (`ToolSearch`) — quem chama descarta em vez de mostrar uma etiqueta vazia.
 */
export function nomeAcao(nomeCurtoFerramenta: string, n = 1): string | null {
  if (FERRAMENTAS_OCULTAS.has(nomeCurtoFerramenta)) return null
  const formato = MAPA_ACOES[nomeCurtoFerramenta]
  return formato ? formato(n) : formatarAcaoDesconhecida(nomeCurtoFerramenta, n)
}
