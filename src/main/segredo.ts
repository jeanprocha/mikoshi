/**
 * A heurística de "isto parece um segredo" — extraída de `computador.ts`
 * em 2026-09-09 (G.9, item 9.2 do plano da cabine) para não virar um segundo
 * lugar declarando a mesma verdade (regra §0.3.2 do projeto).
 *
 * Por que ela precisa sair daqui e virar bundle: a cabine roda na VPS, num
 * daemon Node puro (`ponte/cabine.mjs`, sem TypeScript, sem Electron) — ele
 * não pode importar `computador.ts` diretamente (é Electron-side, e nem
 * compila sozinho fora do bundle do app). `npm run build:ponte:segredo`
 * empacota só este arquivo (sem depender de nada do resto do `main/`) em
 * `ponte/segredo.bundle.mjs`, e tanto `computador.ts` (o teclado do PC do
 * Jean) quanto `ponte/cabine.mjs` (o teclado dela na VPS) chamam a MESMA
 * função — a recusa de digitar credencial é uma regra, não duas.
 *
 * Não é para adivinhar em que campo o cursor está (isso seria frágil e daria
 * falsa segurança) — é para que credenciais nunca saiam pelo teclado, local
 * ou da cabine, mesmo que apareçam no contexto por engano. Se o Jean precisa
 * digitar uma senha, ele digita.
 */
export const PARECE_SEGREDO: Array<{ re: RegExp; motivo: string }> = [
  {
    re: /\b(?:sk-ant-|sk-|ghp_|gho_|github_pat_|xox[baprs]-|AKIA|ASIA)[A-Za-z0-9_-]{8,}/,
    motivo: 'parece uma chave de API ou token'
  },
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, motivo: 'é uma chave privada' },
  { re: /\b(?:\d[ -]?){13,19}\b/, motivo: 'parece um número de cartão' },
  { re: /\b(?:senha|password|passwd|pwd)\s*[:=]\s*\S+/i, motivo: 'parece conter uma senha' }
]

/** Devolve o motivo da recusa quando o texto parece um segredo, ou `null` quando não. */
export function pareceSegredo(texto: string): { motivo: string } | null {
  const suspeita = PARECE_SEGREDO.find((s) => s.re.test(texto))
  return suspeita ? { motivo: suspeita.motivo } : null
}
