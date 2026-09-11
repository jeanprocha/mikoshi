/**
 * G.14 onda 2, achado #51 (docs/G14-AUDITORIA.md; docs/G14-REVISAO-DO-FRONTEND.md
 * §2 item 2): os quatro tamanhos do palco que o Jean pode arrastar — coluna
 * esquerda, trilho, altura da cabine, largura da dock do chat. Lógica PURA
 * aqui (sem DOM, sem React, sem `localStorage` direto) para poder testar
 * clamp/padrão/migração sem montar nada — `scripts/testar-tamanhos-palco.mjs`
 * (`npm run test:tamanhos-palco`) importa só este arquivo. O hook que usa
 * isto de verdade (`usePalcoRedimensionavel.ts`) e os dois componentes que o
 * chamam (`Ilha.tsx` para esquerda/trilho/cabine, `App.tsx` para dock) fazem
 * a leitura/escrita real do `localStorage` — aqui dentro só clamp e parse.
 */

/** A chave única — um objeto só, versionado, não uma chave por campo. */
export const CHAVE_TAMANHOS_PALCO = 'mikoshi.palco.tamanhos'

/** Cada campo redimensionável — a mesma string nomeia o campo no objeto
 * persistido, o parâmetro do hook e o `campo` que cada `AlcaRedimensionar`
 * recebe. */
export type CampoPalco = 'esquerda' | 'trilho' | 'cabine' | 'dock'

export interface TamanhosPalco {
  versao: 1
  esquerda: number
  trilho: number
  /** `null` = altura natural (proporção da imagem da cabine) — o padrão;
   * só vira número depois que o Jean arrasta a alça entre a cabine e o
   * espelho. Um valor VÁLIDO, não um "ainda não migrado". */
  cabine: number | null
  dock: number
}

/** Duplo clique na alça volta a isto (docs/G14-REVISAO-DO-FRONTEND.md §2
 * item 2: "380/416/proporção da imagem/340"). */
export const PADRAO_TAMANHOS_PALCO: TamanhosPalco = {
  versao: 1,
  esquerda: 380,
  trilho: 416,
  cabine: null,
  dock: 340
}

/** `[mínimo, máximo]` em px — docs/G14-AUDITORIA.md #51/#52. O teto de 70%
 * do card para a dock (pedido do Jean) depende da largura do card, que este
 * módulo não conhece — fica por conta de quem chama (`App.tsx`), como um
 * clamp extra por cima deste. */
export const LIMITES_TAMANHOS_PALCO: Record<CampoPalco, [number, number]> = {
  esquerda: [300, 620],
  trilho: [320, 640],
  cabine: [120, 420],
  dock: [280, 900]
}

function clamp(valor: number, minimo: number, maximo: number): number {
  return Math.min(maximo, Math.max(minimo, valor))
}

/** Um valor bruto (arrasto em andamento, ou o que veio do `localStorage`) →
 * um px válido para o campo. Arredondado — a alça não precisa de sub-pixel,
 * e um valor fracionário no `localStorage` some na primeira leitura. */
export function clampCampoPalco(campo: CampoPalco, valorBruto: number): number {
  const [minimo, maximo] = LIMITES_TAMANHOS_PALCO[campo]
  return Math.round(clamp(valorBruto, minimo, maximo))
}

/** `esquerda`/`trilho`/`dock`: sempre um número — qualquer coisa que não
 * seja um número finito cai no padrão do campo. */
function saneiaObrigatorio(campo: 'esquerda' | 'trilho' | 'dock', valor: unknown): number {
  if (typeof valor !== 'number' || !Number.isFinite(valor)) return PADRAO_TAMANHOS_PALCO[campo]
  return clampCampoPalco(campo, valor)
}

/** `cabine`: `null` é válido (altura natural) e passa direto; um número
 * finito é clampado; qualquer outra coisa (string, objeto, `NaN`) volta para
 * `null` — não existe um "padrão numérico" de cabine para inventar aqui. */
function saneiaCabine(valor: unknown): number | null {
  if (valor == null) return null
  if (typeof valor !== 'number' || !Number.isFinite(valor)) return null
  return clampCampoPalco('cabine', valor)
}

/**
 * `localStorage['mikoshi.palco.tamanhos']` (a string bruta, ou `null` se a
 * chave não existe) → um `TamanhosPalco` sempre válido. Qualquer coisa que
 * não seja o objeto esperado — chave ausente, JSON quebrado, versão
 * diferente, campo fora do tipo ou fora dos limites — cai no padrão DAQUELE
 * campo (nunca lança, nunca trava o primeiro render; achado #51 pedia
 * "migração de valor corrompido no localStorage → padrão").
 */
export function lerTamanhosPalco(bruto: string | null): TamanhosPalco {
  if (!bruto) return { ...PADRAO_TAMANHOS_PALCO }
  let obj: unknown
  try {
    obj = JSON.parse(bruto)
  } catch {
    return { ...PADRAO_TAMANHOS_PALCO }
  }
  if (!obj || typeof obj !== 'object' || (obj as { versao?: unknown }).versao !== 1) {
    return { ...PADRAO_TAMANHOS_PALCO }
  }
  const o = obj as Record<string, unknown>
  return {
    versao: 1,
    esquerda: saneiaObrigatorio('esquerda', o.esquerda),
    trilho: saneiaObrigatorio('trilho', o.trilho),
    cabine: saneiaCabine(o.cabine),
    dock: saneiaObrigatorio('dock', o.dock)
  }
}

export function serializarTamanhosPalco(tamanhos: TamanhosPalco): string {
  return JSON.stringify(tamanhos)
}
