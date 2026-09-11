/**
 * G.13 §10 (docs/G13-PALCO-NO-USO-REAL.md §10 — "Anexos na conversa"): grava
 * a cópia em disco e monta os blocos que vão para o modelo. Mesmo desenho de
 * `downloads.ts`/`arquivosVps.ts`: a parte que DECIDE (o caminho, o bloco
 * certo por categoria) é função pura, sem `fs` — só `guardarAnexos` toca
 * disco, testável separado em `scripts/testar-anexos.mjs`.
 */
import { mkdirSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import type { ContentBlockParam } from '@anthropic-ai/sdk/resources'
import type { Anexo } from '../shared/types'
import { categoriaDoAnexo, formatarTamanho } from '../shared/anexos'
import { nomeSeguroNoWindows } from './downloads'

/** Um anexo já gravado em disco — o mesmo `Anexo` mais o `caminho` final. */
export type AnexoGuardado = Anexo & { caminho: string }

const pad2 = (n: number): string => String(n).padStart(2, '0')

/**
 * `~/Mikoshi/anexos/AAAA-MM-DD/hhmmss-<nome seguro>` (G.13 §10) — mesma
 * régua de nome de `downloads.ts#nomeSeguroNoWindows` ("mesma régua do
 * nomeSeguroNoWindows se já existir no repo", o pedido da tarefa). Função
 * pura: recebe `agora` em vez de ler o relógio, para o teste seco não
 * depender do instante em que roda.
 */
export function caminhoDoAnexo(dirAnexos: string, nomeOriginal: string, agora: Date): string {
  const dia = `${agora.getFullYear()}-${pad2(agora.getMonth() + 1)}-${pad2(agora.getDate())}`
  const hora = `${pad2(agora.getHours())}${pad2(agora.getMinutes())}${pad2(agora.getSeconds())}`
  return join(dirAnexos, dia, `${hora}-${nomeSeguroNoWindows(nomeOriginal)}`)
}

/**
 * Grava cada anexo em `caminhoDoAnexo` (cria a pasta do dia se preciso) e
 * devolve a lista com o `caminho` de cada um — é isto que `montarBlocos` usa
 * para a mensagem apontar de volta para o arquivo em disco. Nunca lança por
 * um anexo só: se um `writeFileSync` falhar, a exceção sobe (quem chama,
 * `enviarAoAgente` em `index.ts`, decide o que fazer — não há "anexo
 * meio-gravado" silencioso).
 */
export function guardarAnexos(dirAnexos: string, anexos: Anexo[], agora: Date): AnexoGuardado[] {
  return anexos.map((anexo) => {
    const caminho = caminhoDoAnexo(dirAnexos, anexo.nome, agora)
    mkdirSync(dirname(caminho), { recursive: true })
    writeFileSync(caminho, Buffer.from(anexo.base64, 'base64'))
    return { ...anexo, caminho }
  })
}

/** `'image/jpg'`/sem mime útil → o `media_type` de verdade que a Messages API aceita, tentando a extensão quando o mime não ajuda. `png` é o padrão final — mais comum entre prints (App.tsx sempre nomeia print-*.png). */
function mediaTypeDeImagem(
  mime: string,
  nome: string
): 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp' {
  if (
    mime === 'image/jpeg' ||
    mime === 'image/png' ||
    mime === 'image/gif' ||
    mime === 'image/webp'
  ) {
    return mime
  }
  const ext = nome.split('.').pop()?.toLowerCase()
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg'
  if (ext === 'gif') return 'image/gif'
  if (ext === 'webp') return 'image/webp'
  return 'image/png'
}

/**
 * `texto` (a fala do Jean, pode vir vazia — "texto vazio com anexo também
 * envia") + os anexos já gravados → os blocos da mensagem ao modelo (G.13
 * §10): texto do Jean primeiro (se houver), depois um bloco por anexo, na
 * ordem em que chegaram —
 *  - imagem (png/jpg/gif/webp): bloco `image` base64, `media_type` real;
 *  - pdf: bloco `document` base64, `application/pdf`;
 *  - texto/markdown/código/json/csv: bloco `text` com o conteúdo embutido,
 *    decodificado de base64 para utf-8, e o caminho onde ficou salvo;
 *  - o resto (docx, xlsx, zip, svg, html…): bloco `text` só com a linha
 *    "guardado em <caminho>" — ela abre com as ferramentas se precisar.
 * Função pura: nunca toca disco (o conteúdo de texto já veio em `base64`,
 * decodificado aqui na memória) — testável sem `fs`.
 */
export function montarBlocos(texto: string, anexos: AnexoGuardado[]): ContentBlockParam[] {
  const blocos: ContentBlockParam[] = []
  if (texto.trim()) blocos.push({ type: 'text', text: texto })

  for (const anexo of anexos) {
    const categoria = categoriaDoAnexo(anexo.mime, anexo.nome)
    switch (categoria) {
      case 'imagem':
        blocos.push({
          type: 'image',
          source: {
            type: 'base64',
            media_type: mediaTypeDeImagem(anexo.mime, anexo.nome),
            data: anexo.base64
          }
        })
        break
      case 'pdf':
        blocos.push({
          type: 'document',
          source: { type: 'base64', media_type: 'application/pdf', data: anexo.base64 }
        })
        break
      case 'texto': {
        const conteudo = Buffer.from(anexo.base64, 'base64').toString('utf8')
        blocos.push({
          type: 'text',
          text: `Anexo «${anexo.nome}» (guardado em ${anexo.caminho}):\n\`\`\`\n${conteudo}\n\`\`\``
        })
        break
      }
      default:
        blocos.push({
          type: 'text',
          text: `Anexo «${anexo.nome}» guardado em ${anexo.caminho} (${anexo.mime}, ${formatarTamanho(anexo.tamanho)}) — abra com as ferramentas se precisar`
        })
    }
  }

  return blocos
}
