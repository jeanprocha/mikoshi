// Lógica PURA do vigia de memória do palco e da saída de emergência da
// janela (G.14 §7, docs/G14-REVISAO-DO-FRONTEND.md §7 — o incidente de
// 2026-09-11: o renderer estourou 12,8 GB e, como a janela é transparente,
// tela inteira e alwaysOnTop, um renderer morto virou um vidro invisível
// travando o mouse do PC inteiro). Sem `electron` importado de propósito —
// é o que permite bundlar este arquivo sozinho (esbuild, platform 'node') e
// testar as duas decisões secas em `scripts/testar-zelador-memoria.mjs`,
// sem montar um `BrowserWindow`. `index.ts` importa as constantes e as duas
// funções abaixo; a PARTE IMPURA (mexer na janela de verdade, escrever no
// log) mora só lá.

/** Acima disto, `index.ts#medirPalco` pede ao renderer para limpar o User
 * Timing na hora (o zelador do item 1a, `zeladorUserTiming.ts`) e avisa pelo
 * log — o palco continua de pé, é só um alerta. */
export const MEMORIA_AVISO_MB = 2_500

/** Acima disto, melhor perder o palco que travar o mouse do PC inteiro de
 * novo — `soltarJanela('memoria')` + recarrega. O incidente de 2026-09-11
 * chegou a 12 834 MB antes do Chromium matar o processo por OOM; este teto
 * fica bem abaixo disso, com folga para o main ainda conseguir agir. */
export const MEMORIA_SOLTAR_MB = 6_000

export type DecisaoMemoria = 'nada' | 'avisar' | 'soltar'

/**
 * Pura: o que fazer com UMA amostra de memória do renderer (MB). `null`
 * (a métrica do processo não veio — `app.getAppMetrics()` sem entrada para o
 * pid) nunca decide nada; é melhor esperar a próxima amostra do que agir
 * sobre um dado que não existe.
 */
export function decidirPorMemoria(memoriaMB: number | null): DecisaoMemoria {
  if (memoriaMB == null) return 'nada'
  if (memoriaMB >= MEMORIA_SOLTAR_MB) return 'soltar'
  if (memoriaMB >= MEMORIA_AVISO_MB) return 'avisar'
  return 'nada'
}

/**
 * Os quatro jeitos de a janela precisar ser solta (`soltarJanela`,
 * `index.ts`): um renderer que morreu de vez, um que parou de responder
 * (mas pode se recuperar sozinho), o botão de pânico (Ctrl+Alt+P — o
 * renderer costuma estar vivo, só quer a saída de emergência mesmo assim), e
 * o atalho "me solta" (Ctrl+Alt+Shift+M) dedicado a isto.
 */
export type MotivoSoltarJanela = 'render-process-gone' | 'unresponsive' | 'panico' | 'atalho' | 'memoria'

export type AcaoSoltarJanela = {
  /** Recarrega o renderer 500ms depois — só quando o processo já morreu
   * (`render-process-gone`) ou quando SOLTAR foi decisão nossa por cima de
   * um renderer que pode estar com o estado comprometido (`memoria`, o
   * atalho `atalho`). `panico`/`unresponsive` NÃO recarregam: o renderer
   * pode estar são (pânico é usado o tempo todo sem nada ter caído) ou pode
   * se recuperar sozinho (unresponsive não é um crash). */
  recarregar: boolean
}

/**
 * Pura: o que `soltarJanela(motivo)` faz, além do que é IGUAL para os
 * cinco motivos (ignorar mouse, tirar o foco, `blur()`, zerar o hover
 * lembrado, parar a amostragem, escrever `janela-solta` no log).
 */
export function acaoDeSoltar(motivo: MotivoSoltarJanela): AcaoSoltarJanela {
  return {
    recarregar: motivo === 'render-process-gone' || motivo === 'atalho' || motivo === 'memoria'
  }
}
