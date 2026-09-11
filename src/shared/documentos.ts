/**
 * G.13 §8 (docs/G13-PALCO-NO-USO-REAL.md §8) — "DOCUMENTO vira lista; o
 * documento abre numa aba do chat". Tudo aqui é FUNÇÃO PURA, sem `fs` nem
 * `child_process` nem DOM: o mesmo módulo é importado pelo main (decide o
 * teto antes de pedir o arquivo pela VPS, `arquivosVps.ts`) e pelo renderer
 * (decide qual visualizador desenhar e como ordenar a lista da aba DOCUMENTO,
 * `ilha/documentos/`) — uma verdade só sobre "que tipo de documento é este e
 * quanto ele pode pesar", testável sem SSH nem React
 * (`scripts/testar-documentos.mjs`).
 */
import type { EntradaVps } from './types'

/**
 * As categorias que a Mikoshi sabe desenhar (item 6 do plano). `outro` é o
 * padrão de quem não bate com nenhuma extensão conhecida — nunca um erro,
 * vira o cartão "sem visualizador para este tipo ainda".
 */
export type CategoriaDocumento =
  | 'markdown'
  | 'texto'
  | 'codigo'
  | 'json'
  | 'csv'
  | 'html'
  | 'imagem'
  | 'svg'
  | 'pdf'
  | 'docx'
  | 'outro'

const EXT_MARKDOWN = new Set(['md', 'mdx'])
const EXT_JSON = new Set(['json'])
const EXT_CSV = new Set(['csv'])
const EXT_HTML = new Set(['html', 'htm'])
const EXT_SVG = new Set(['svg'])
/** `svg` sai desta lista de propósito — tem categoria própria (sempre `<img>`, nunca inline). */
const EXT_IMAGEM = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico'])
const EXT_PDF = new Set(['pdf'])
const EXT_DOCX = new Set(['docx'])
const EXT_TEXTO = new Set(['txt', 'env'])
/**
 * Código-fonte comum num projeto do Jean — mono com rolagem, igual a
 * `texto`, mas contado à parte (o plano cita "ts, php, py, sql, sh…" como
 * família própria, mesmo que hoje os dois virem o mesmo `<pre>`).
 */
const EXT_CODIGO = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'py',
  'php',
  'sql',
  'sh',
  'bash',
  'zsh',
  'ps1',
  'yaml',
  'yml',
  'xml',
  'go',
  'rs',
  'java',
  'c',
  'h',
  'cpp',
  'hpp',
  'css',
  'scss',
  'toml',
  'ini',
  'conf',
  'log',
  'rb',
  'lua'
])

/** `"SPEC.md"` → `"md"`; sem extensão devolve `""` — nunca lança. */
export function extensaoDoDocumento(nome: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(nome)
  return m ? m[1].toLowerCase() : ''
}

/** O último segmento de um caminho POSIX — `"/home/jean/atividades/x/SPEC.md"` → `"SPEC.md"`. Igual a `ilha/vps/formato.ts#nomeBase`, duplicado aqui porque este módulo não pode importar do renderer. */
export function nomeDoCaminho(caminho: string): string {
  const partes = caminho.split('/').filter(Boolean)
  return partes[partes.length - 1] ?? caminho
}

/** Pela extensão, sem diferenciar maiúsculas de minúsculas (item 3 do plano). */
export function categoriaDoDocumento(nome: string): CategoriaDocumento {
  const ext = extensaoDoDocumento(nome)
  if (EXT_MARKDOWN.has(ext)) return 'markdown'
  if (EXT_JSON.has(ext)) return 'json'
  if (EXT_CSV.has(ext)) return 'csv'
  if (EXT_HTML.has(ext)) return 'html'
  if (EXT_SVG.has(ext)) return 'svg'
  if (EXT_IMAGEM.has(ext)) return 'imagem'
  if (EXT_PDF.has(ext)) return 'pdf'
  if (EXT_DOCX.has(ext)) return 'docx'
  if (EXT_CODIGO.has(ext)) return 'codigo'
  if (EXT_TEXTO.has(ext)) return 'texto'
  return 'outro'
}

/** As categorias cujo conteúdo é sempre texto — o teto delas é o menor (item 6/§8: "texto até 2 MB"). O resto (imagem/svg/pdf/docx/outro) segue base64 até o teto binário. */
const CATEGORIAS_TEXTO = new Set<CategoriaDocumento>([
  'markdown',
  'texto',
  'codigo',
  'json',
  'csv',
  'html'
])

export function ehCategoriaTexto(categoria: CategoriaDocumento): boolean {
  return CATEGORIAS_TEXTO.has(categoria)
}

export const TETO_TEXTO_DOCUMENTO = 2 * 1024 * 1024
export const TETO_BINARIO_DOCUMENTO = 20 * 1024 * 1024

/** O teto de leitura por categoria (§8: "texto até 2 MB e binário até 20 MB"). */
export function tetoDoDocumento(categoria: CategoriaDocumento): number {
  return ehCategoriaTexto(categoria) ? TETO_TEXTO_DOCUMENTO : TETO_BINARIO_DOCUMENTO
}

/**
 * O ícone que a linha/aba usa para uma categoria (item 7 do plano: "um por
 * categoria — documento, código, imagem, pdf, planilha/csv, pasta"). Menos
 * chaves que `CategoriaDocumento` de propósito: markdown/texto/json/html/docx/
 * outro compartilham o desenho genérico de "documento" — só quem tem leitura
 * visualmente diferente (código, imagem+svg, pdf, csv) ganha traço próprio.
 */
export type IconeDocumento = 'documento' | 'codigo' | 'imagem' | 'pdf' | 'planilha' | 'pasta'

export function iconeDaCategoria(categoria: CategoriaDocumento): IconeDocumento {
  switch (categoria) {
    case 'codigo':
      return 'codigo'
    case 'imagem':
    case 'svg':
      return 'imagem'
    case 'pdf':
      return 'pdf'
    case 'csv':
      return 'planilha'
    default:
      return 'documento'
  }
}

/**
 * As quatro primeiras entradas da pasta de uma atividade, sempre nesta ordem
 * quando existirem — o resto é alfabético, pastas antes de arquivos (item 3 e
 * §8: "SPEC.md, PLAN.md e historico.md primeiro, depois o resto"; REVIEW.md
 * entrou em G.13 §13, docs/G13-PALCO-NO-USO-REAL.md §13, logo depois do
 * PLAN.md — é o veredito do review, e quem abre a pasta lê o plano aprovado e
 * o que o revisor achou dele antes de rolar até a história solta). Nomes
 * exatos de `src/main/atividades.ts` (`ARQUIVO_SPEC`/`ARQUIVO_PLANO`/
 * `ARQUIVO_REVIEW`) e `historicoProjeto.ts` — comparados sem diferenciar
 * caixa por segurança (a VPS é case-sensitive, mas a UI não deveria depender
 * disso para acertar a ordem).
 */
const PRIORITARIOS = ['spec.md', 'plan.md', 'review.md', 'historico.md']

function prioridadeDoNome(nome: string): number {
  const idx = PRIORITARIOS.indexOf(nome.toLowerCase())
  return idx === -1 ? PRIORITARIOS.length : idx
}

/**
 * Ordena a listagem de uma pasta de atividade: SPEC/PLAN/histórico primeiro
 * (nesta ordem), depois pastas, depois arquivos — os dois últimos grupos por
 * nome (`localeCompare`). Não muta a entrada recebida (`interpretarListagem`,
 * em `arquivosVps.ts`, já devolve pastas antes de arquivos por padrão — esta
 * função é a régua específica da aba DOCUMENTO, reordenando por cima).
 */
export function ordenarDocumentosDaAtividade(entradas: EntradaVps[]): EntradaVps[] {
  return [...entradas].sort((a, b) => {
    const pa = prioridadeDoNome(a.nome)
    const pb = prioridadeDoNome(b.nome)
    if (pa !== pb) return pa - pb
    if (pa < PRIORITARIOS.length) return 0 // os três nomes são únicos — nunca empatam de verdade aqui.
    if (a.tipo === 'pasta' && b.tipo !== 'pasta') return -1
    if (a.tipo !== 'pasta' && b.tipo === 'pasta') return 1
    return a.nome.localeCompare(b.nome)
  })
}

// --- CSV simples (item 3): aspas, vírgula e ponto e vírgula, teto de linhas ---

export const TETO_LINHAS_CSV = 500

export type TabelaCsv = {
  cabecalho: string[]
  linhas: string[][]
  delimitador: ',' | ';'
  /** Quantas linhas de DADO existem no arquivo (sem contar o cabeçalho) — pode ser maior que `linhas.length` quando truncado. */
  totalLinhas: number
  truncado: boolean
}

/** `,` a menos que a primeira linha tenha mais `;` que `,` — CSV "europeu" (Excel pt-BR) é comum o bastante para merecer o cheiro-teste. */
function detectarDelimitadorCsv(texto: string): ',' | ';' {
  const primeiraLinha = texto.split(/\r?\n/, 1)[0] ?? ''
  const virgulas = (primeiraLinha.match(/,/g) ?? []).length
  const pontosEVirgulas = (primeiraLinha.match(/;/g) ?? []).length
  return pontosEVirgulas > virgulas ? ';' : ','
}

/**
 * Parser de registros: aspas duplas (`""` escapa uma aspa dentro do campo),
 * o delimitador detectado, `\n`/`\r\n` como fim de linha. Simples de
 * propósito (item 3: "um parser de CSV simples") — não cobre RFC 4180 até o
 * fim (ex.: delimitador dentro de campo sem aspas), mas aguenta o que uma
 * planilha exportada de verdade produz.
 */
function analisarRegistrosCsv(texto: string, delimitador: string): string[][] {
  const registros: string[][] = []
  let campo = ''
  let registro: string[] = []
  let dentroDeAspas = false

  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]
    if (dentroDeAspas) {
      if (c === '"') {
        if (texto[i + 1] === '"') {
          campo += '"'
          i++
        } else {
          dentroDeAspas = false
        }
      } else {
        campo += c
      }
      continue
    }
    if (c === '"') {
      dentroDeAspas = true
    } else if (c === delimitador) {
      registro.push(campo)
      campo = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++
      registro.push(campo)
      registros.push(registro)
      registro = []
      campo = ''
    } else {
      campo += c
    }
  }
  // Última linha sem quebra no fim do arquivo.
  if (campo.length > 0 || registro.length > 0) {
    registro.push(campo)
    registros.push(registro)
  }
  // Uma linha em branco no fim do arquivo (comum: editor que salva com \n
  // final) não é um registro vazio de dado — é só o fim do arquivo.
  return registros.filter((r) => !(r.length === 1 && r[0] === ''))
}

/**
 * Texto de um `.csv` → tabela pronta para desenhar: cabeçalho (primeira
 * linha), até `tetoLinhas` linhas de dado, e `truncado`/`totalLinhas` para o
 * aviso "mostrando N de M" (§8: "csv: tabela ... teto de linhas e aviso").
 */
export function interpretarCsv(texto: string, tetoLinhas = TETO_LINHAS_CSV): TabelaCsv {
  const delimitador = detectarDelimitadorCsv(texto)
  const registros = analisarRegistrosCsv(texto, delimitador)
  const cabecalho = registros[0] ?? []
  const dados = registros.slice(1)
  return {
    cabecalho,
    linhas: dados.slice(0, tetoLinhas),
    delimitador,
    totalLinhas: dados.length,
    truncado: dados.length > tetoLinhas
  }
}
