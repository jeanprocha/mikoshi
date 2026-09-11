/** Funções puras de formatação para a aba VPS — sem estado, fáceis de testar isoladas. */

/** `2048` → `"2 KB"`; `900` → `"900 B"`; qualquer coisa maior vira MB com uma casa decimal — cobre a listagem (sem teto) e a leitura de documento (G.13 §8, até 20 MB de binário). Reaproveitada por `ilha/documentos/` — não é exclusiva da aba VPS apesar do comentário do arquivo. */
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

