/** Funções puras de formatação para a aba VPS — sem estado, fáceis de testar isoladas. */

/** `2048` → `"2 KB"`; `900` → `"900 B"`. Só até MB — nada na VPS que passa por aqui é maior que o teto de leitura (512 KB) ou uma listagem de pasta. */
export function tamanhoLegivel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** `"2026-09-11T14:03"` (o formato de `EntradaVps.modificadoEm`, ver `arquivosVps.ts`) → `"11/09 14:03"`. Entrada fora do formato volta como veio, sem lançar. */
export function dataCurta(modificadoEm: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(modificadoEm)
  if (!m) return modificadoEm
  const [, , mes, dia, hora, minuto] = m
  return `${dia}/${mes} ${hora}:${minuto}`
}

/** O último segmento de um caminho POSIX — `"/home/jean/projetos/dkt"` → `"dkt"`. */
export function nomeBase(caminho: string): string {
  const partes = caminho.split('/').filter(Boolean)
  return partes[partes.length - 1] ?? caminho
}
