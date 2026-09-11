import type { GateDoPlano } from '../../../../shared/types'

/**
 * A raiz das pastas de atividade na VPS — a MESMA constante de
 * `documentos/useListaDocumentos.ts` (não importada de lá de propósito: um
 * módulo puro sem `fs`/React não ganha nada herdando de um hook; duplicar um
 * literal de 21 bytes é mais barato que um import cruzado entre pastas
 * irmãs que não têm outra relação).
 */
const RAIZ_ATIVIDADES = '/home/jean/atividades'

/** `/home/jean/atividades/<slug>/PLAN.md` → `<slug>`; `null` se o caminho não bater nesse formato. */
function slugDoPlano(caminho: string): string | null {
  const prefixo = `${RAIZ_ATIVIDADES}/`
  const sufixo = '/PLAN.md'
  if (!caminho.startsWith(prefixo) || !caminho.endsWith(sufixo)) return null
  const slug = caminho.slice(prefixo.length, caminho.length - sufixo.length)
  return slug.includes('/') ? null : slug
}

/**
 * G.13 §9 (docs/G13-PALCO-NO-USO-REAL.md §9) — acha, entre os gates
 * abertos, o que corresponde ao `PLAN.md` aberto em `caminho` (a barra de
 * decisão do visualizador só aparece quando existe um): compara pelo `slug`
 * do gate quando ele veio preenchido; sem `slug` (a Arquiteta pode não tê-lo
 * mandado), cai para o `apelido` no INÍCIO do slug do caminho — o mesmo
 * formato que `TrabalhoService` usa para nomear a pasta
 * (`<apelido>-AAAA-MM-DD-...`), com fronteira de hífen para `dkt` não casar
 * com `dktzao` por acidente.
 */
export function gatePorCaminho(gates: GateDoPlano[], caminho: string): GateDoPlano | undefined {
  const slug = slugDoPlano(caminho)
  if (!slug) return undefined
  return gates.find((g) =>
    g.slug ? g.slug === slug : slug === g.apelido || slug.startsWith(`${g.apelido}-`)
  )
}

/** O caminho do `PLAN.md` de uma pasta de atividade — usado tanto para abrir a aba (`LinhaDePassos.tsx`) quanto para casar o gate (acima). */
export function caminhoDoPlano(slug: string): string {
  return `${RAIZ_ATIVIDADES}/${slug}/PLAN.md`
}
