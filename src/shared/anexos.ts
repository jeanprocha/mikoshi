/**
 * G.13 §10 (docs/G13-PALCO-NO-USO-REAL.md §10 — "Anexos na conversa"): as
 * regras de teto e categoria, em função PURA, compartilhadas entre o
 * renderer (a fila de fichas pendentes, App.tsx) e o main (`chat:send`
 * valida de novo — nunca confia no que o renderer já validou). Mesmo
 * desenho de `shared/documentos.ts`: uma verdade só, testável sem `fs` nem
 * DOM em `scripts/testar-anexos.mjs`.
 */
import type { Anexo } from './types'
import { categoriaDoDocumento } from './documentos'

/** Tetos por categoria (G.13 §10): "imagem até 5 MB, PDF até 30 MB, texto até 200 KB". O resto (docx, xlsx, zip…) segue o teto binário genérico. */
export const TETO_IMAGEM = 5 * 1024 * 1024
export const TETO_PDF = 30 * 1024 * 1024
export const TETO_TEXTO = 200 * 1024
export const TETO_OUTRO = 20 * 1024 * 1024

/** "dez anexos por mensagem" (G.13 §10). */
export const MAX_ANEXOS = 10

/**
 * A categoria que decide teto E o bloco que o anexo vira (ver `montarBlocos`
 * em `main/anexos.ts`) — mais estreita que `CategoriaDocumento`
 * (`shared/documentos.ts`) de propósito: a Messages API só aceita quatro
 * `media_type` de imagem (nunca svg, que por isso cai em `outro`, igual a
 * html — G.13 §10 lista só "texto, markdown, código, json e csv" para o
 * embutido em texto).
 */
export type CategoriaAnexo = 'imagem' | 'pdf' | 'texto' | 'outro'

const MIME_IMAGEM = /^image\/(png|jpe?g|gif|webp)$/i

/** As categorias de `shared/documentos.ts` que viram bloco de TEXTO embutido — html fica de fora (G.13 §10 não lista html entre os embutidos). */
const CATEGORIAS_TEXTO_EMBUTIDO = new Set(['markdown', 'texto', 'codigo', 'json', 'csv'])

/**
 * Decide pela extensão do nome primeiro (`categoriaDoDocumento`, a mesma
 * régua da aba DOCUMENTO) e cai para o `mime` quando a extensão não ajuda —
 * útil para um anexo colado sem nome "de verdade" ainda ter uma categoria
 * certa antes de `App.tsx` batizar o print.
 */
export function categoriaDoAnexo(mime: string, nome: string): CategoriaAnexo {
  const categoriaDoc = categoriaDoDocumento(nome)
  if (categoriaDoc === 'imagem' && MIME_IMAGEM.test(mime)) return 'imagem'
  if (categoriaDoc === 'pdf' || mime === 'application/pdf') return 'pdf'
  if (CATEGORIAS_TEXTO_EMBUTIDO.has(categoriaDoc)) return 'texto'
  if (MIME_IMAGEM.test(mime)) return 'imagem' // sem extensão reconhecida, mas o mime não mente
  return 'outro'
}

/** O teto (em bytes) do anexo, pela categoria de `categoriaDoAnexo`. */
export function limiteDoAnexo(mime: string, nome: string): number {
  switch (categoriaDoAnexo(mime, nome)) {
    case 'imagem':
      return TETO_IMAGEM
    case 'pdf':
      return TETO_PDF
    case 'texto':
      return TETO_TEXTO
    default:
      return TETO_OUTRO
  }
}

/** "5 MB" / "200 KB" — vírgula decimal (mesma régua de `formatDuracao` em App.tsx), sem casa decimal quando é um número redondo. */
export function formatarTamanho(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    const mb = bytes / (1024 * 1024)
    return `${(Math.round(mb * 10) / 10).toString().replace('.', ',')} MB`
  }
  const kb = bytes / 1024
  return `${(Math.round(kb * 10) / 10).toString().replace('.', ',')} KB`
}

/**
 * O tamanho REAL de um base64 (bytes decodificados), sem depender de
 * `Buffer` (roda no renderer também) — o `chat:send` do main usa isto para
 * nunca confiar no `tamanho` que o renderer declarou: recalcula antes de
 * chamar `validarAnexos`.
 */
export function tamanhoBase64(base64: string): number {
  const limpo = base64.replace(/\s/g, '')
  if (!limpo) return 0
  const padding = limpo.endsWith('==') ? 2 : limpo.endsWith('=') ? 1 : 0
  return Math.floor((limpo.length * 3) / 4) - padding
}

/**
 * Um erro por ficha, em PT-BR, na MESMA ordem/posição de `lista` (`null`
 * quando aquela ficha está ok) — `App.tsx` zipa com as fichas pendentes para
 * decidir o que mostrar embaixo de cada uma e se `Enviar` trava; `chat:send`
 * (main/index.ts) roda a MESMA função de novo do lado dele antes de aceitar
 * qualquer anexo, porque nunca confia no que o renderer já validou.
 *
 * O teto de dez fichas (G.13 §10) é por MENSAGEM, não por ficha — por isso
 * só as que passam do décimo lugar ganham esse erro especificamente (as dez
 * primeiras continuam avaliadas pelo próprio teto de tamanho).
 */
export function validarAnexos(lista: Anexo[]): Array<string | null> {
  return lista.map((anexo, indice) => {
    if (indice >= MAX_ANEXOS) return `no máximo ${MAX_ANEXOS} anexos por mensagem`
    if (!anexo.nome || !anexo.nome.trim()) return 'sem nome'
    if (!anexo.tamanho || anexo.tamanho <= 0) return 'arquivo vazio'
    const teto = limiteDoAnexo(anexo.mime, anexo.nome)
    if (anexo.tamanho > teto) return `maior que o teto (${formatarTamanho(teto)})`
    return null
  })
}
