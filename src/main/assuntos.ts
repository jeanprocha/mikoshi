/**
 * G.19 — ASSUNTOS (docs/G19-ASSUNTOS.md): uma conversa só, com contexto por
 * assunto. Um assunto é um arquivo em `<raiz>/<categoria>/<id>.md`; uma
 * categoria tem memória própria em `<raiz>/<categoria>/_categoria.md`
 * (§1.1/§1.2 do doc). Este módulo tem duas metades:
 *
 *  - Funções PURAS (parser/serializador dos dois formatos, o pacote que a
 *    ferramenta devolve, a linha de contexto, o filtro de recentes) — sem
 *    `fs`, testadas a seco em `scripts/testar-assuntos.mjs`.
 *  - `AssuntosService`, com `fs` síncrono (mesmo molde de `MemoriaService`,
 *    `memoria.ts`) e o estado em memória de quem está aberto/em foco.
 *
 * `chamarHaikuDeVerdade` duplica o padrão de `briefingManha.ts` (mesma
 * chamada mínima ao SDK) em vez de importar de lá: `briefingManha.ts` está
 * fora do território deste agente nesta rodada (docs/G19-ASSUNTOS.md §4,
 * "Agente M" não lista aquele arquivo) — duas cópias pequenas e idênticas
 * custam menos agora do que uma dependência cruzada entre territórios de
 * agentes rodando ao mesmo tempo.
 */
import { query } from '@anthropic-ai/claude-agent-sdk'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { CategoriaDeAssuntos, ItemDoAssunto, Preferencias } from '../shared/types'

// ---------------------------------------------------------------------------
// Slugs
// ---------------------------------------------------------------------------

function slugificar(texto: string, fallback: string): string {
  return (
    texto
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || fallback
  )
}

function dataISOCurta(data: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${data.getFullYear()}-${pad(data.getMonth() + 1)}-${pad(data.getDate())}`
}

/** `id` de um assunto: slug do título + data de criação (§1.1) — único dentro da categoria. */
export function slugDoAssunto(titulo: string, data: Date): string {
  return `${slugificar(titulo, 'assunto')}-${dataISOCurta(data)}`
}

/** Nome da pasta de uma categoria — o `# título` do `_categoria.md` preserva o nome como o Jean/ela escreveram. */
export function slugDaCategoria(nome: string): string {
  return slugificar(nome, 'categoria')
}

function tituloNormalizado(t: string): string {
  return t.trim().toLowerCase().replace(/\s+/g, ' ')
}

// ---------------------------------------------------------------------------
// O arquivo de um assunto (§1.1)
// ---------------------------------------------------------------------------

export type AssuntoArquivo = {
  titulo: string
  categoria: string
  criadoEm: string
  tocadoEm: string
  /** Até ~300 palavras — vazio num assunto recém-criado. */
  resumo: string
  /** Cada linha já formatada (`- [dd/mm hh:mm] Jean: ...`), a mais antiga primeiro. */
  trocas: string[]
}

/**
 * Linha a linha, de propósito: uma regex com `$`/`m` para "até a próxima
 * seção OU o fim do texto" combina mal com quantificador preguiçoso — `$`
 * multilinha casa no fim de QUALQUER linha, não só do texto inteiro, e a
 * seção parava na primeira linha (achado testando `scripts/testar-assuntos.mjs`,
 * "trocas round-trip" perdendo a segunda linha). Isto é direto e óbvio.
 */
function extrairSecao(texto: string, cabecalho: string): string | null {
  const linhas = texto.split('\n')
  const inicio = linhas.findIndex((l) => l === `## ${cabecalho}`)
  if (inicio < 0) return null
  const resto = linhas.slice(inicio + 1)
  const fim = resto.findIndex((l) => l.startsWith('## '))
  const conteudo = fim < 0 ? resto : resto.slice(0, fim)
  return conteudo.join('\n').trim()
}

function extrairLinhasDeLista(secao: string | null): string[] {
  if (!secao) return []
  return secao
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('- '))
}

/** Tolerante a CRLF e a seções faltando (arquivo criado por uma versão futura, ou corrompido). */
export function lerAssunto(md: string): AssuntoArquivo {
  const texto = md.replace(/\r\n/g, '\n')
  const linhas = texto.split('\n')
  const titulo = (linhas[0] ?? '').replace(/^#\s*/, '').trim() || '(sem título)'

  const campo = (nome: string): string => {
    const m = texto.match(new RegExp(`^${nome}:\\s*(.*)$`, 'm'))
    return m ? m[1].trim() : ''
  }

  return {
    titulo,
    categoria: campo('categoria'),
    criadoEm: campo('criadoEm'),
    tocadoEm: campo('tocadoEm'),
    resumo: extrairSecao(texto, 'Resumo') ?? '',
    trocas: extrairLinhasDeLista(extrairSecao(texto, 'Últimas trocas'))
  }
}

export function escreverAssunto(a: AssuntoArquivo): string {
  const partes = [
    `# ${a.titulo}`,
    `categoria: ${a.categoria}`,
    `criadoEm: ${a.criadoEm}`,
    `tocadoEm: ${a.tocadoEm}`,
    '',
    '## Resumo',
    a.resumo,
    '',
    '## Últimas trocas',
    a.trocas.join('\n')
  ]
  return `${partes.join('\n').trimEnd()}\n`
}

const TETO_TROCAS = 10
const CORTE_TROCA_CHARS = 400

function cortarTroca(texto: string): string {
  const t = texto.trim().replace(/\s+/g, ' ')
  return t.length > CORTE_TROCA_CHARS ? `${t.slice(0, CORTE_TROCA_CHARS - 1).trimEnd()}…` : t
}

function marcaDeHora(d: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `[${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}]`
}

/** Anexa a troca do turno (pergunta + resposta), cada lado cortado em ~400 chars, teto de 10 linhas — as mais antigas caem. */
export function anexarTroca(
  a: AssuntoArquivo,
  pergunta: string,
  resposta: string,
  agora: Date
): AssuntoArquivo {
  const marca = marcaDeHora(agora)
  const novas = [
    `- ${marca} Jean: ${cortarTroca(pergunta)}`,
    `- ${marca} Mikoshi: ${cortarTroca(resposta)}`
  ]
  return {
    ...a,
    trocas: [...a.trocas, ...novas].slice(-TETO_TROCAS),
    tocadoEm: agora.toISOString()
  }
}

// ---------------------------------------------------------------------------
// O arquivo de uma categoria (§1.2)
// ---------------------------------------------------------------------------

export type CategoriaArquivo = {
  nome: string
  automatica: boolean
  /** Uma linha por fechamento de assunto, a mais recente em cima. */
  memoria: string[]
  /** Parágrafo condensado das linhas mais antigas, quando `memoria` já passou do teto uma vez — '' antes disso. */
  antes: string
}

export function lerCategoria(md: string): CategoriaArquivo {
  const texto = md.replace(/\r\n/g, '\n')
  const linhas = texto.split('\n')
  const nome = (linhas[0] ?? '').replace(/^#\s*/, '').trim() || '(sem nome)'
  const automaticaMatch = texto.match(/^automatica:\s*(true|false)/m)

  return {
    nome,
    automatica: automaticaMatch ? automaticaMatch[1] === 'true' : false,
    antes: extrairSecao(texto, 'Antes') ?? '',
    memoria: extrairLinhasDeLista(extrairSecao(texto, 'Memória'))
  }
}

export function escreverCategoria(c: CategoriaArquivo): string {
  const partes = [`# ${c.nome}`, `automatica: ${c.automatica}`, '']
  if (c.antes) partes.push('## Antes', c.antes, '')
  partes.push('## Memória', c.memoria.join('\n'))
  return `${partes.join('\n').trimEnd()}\n`
}

const TETO_MEMORIA_CATEGORIA = 60

/** Sinaliza que a categoria passou do teto — quem condensa (chamando Haiku) é o `AssuntosService`, não esta função pura. */
export function precisaCondensar(c: CategoriaArquivo): boolean {
  return c.memoria.length > TETO_MEMORIA_CATEGORIA
}

// ---------------------------------------------------------------------------
// O pacote que a ferramenta devolve (§2.2 item 3)
// ---------------------------------------------------------------------------

const TETO_MEMORIA_NO_PACOTE = 20

/** Resumo + últimas trocas do assunto, mais o `## Memória` da categoria (cortado a 20 linhas) — é isto que "carrega o contexto". */
export function montarPacote(assunto: AssuntoArquivo, categoria: CategoriaArquivo): string {
  const partes = [
    `# ${assunto.titulo}`,
    '',
    '## Resumo',
    assunto.resumo || '(ainda sem resumo — assunto recém-aberto)'
  ]
  if (assunto.trocas.length > 0) {
    partes.push('', '## Últimas trocas', assunto.trocas.join('\n'))
  }
  const memoriaCortada = categoria.memoria.slice(0, TETO_MEMORIA_NO_PACOTE)
  if (memoriaCortada.length > 0) {
    partes.push('', `## Memória da categoria ${categoria.nome}`, memoriaCortada.join('\n'))
  }
  return partes.join('\n')
}

// ---------------------------------------------------------------------------
// A linha dinâmica do prompt (§2.6) e o filtro de recentes (§2.5/§2.6)
// ---------------------------------------------------------------------------

/** Abertos sempre entram, independente de `tocadoEm`; o resto só dentro de `dias`. Ordenado por `tocadoEm` desc. */
export function filtrarRecentes(
  itens: ItemDoAssunto[],
  dias: number,
  agora: Date
): ItemDoAssunto[] {
  const corteMs = agora.getTime() - dias * 24 * 60 * 60 * 1000
  return itens
    .filter((i) => i.aberto || Date.parse(i.tocadoEm) >= corteMs)
    .sort((a, b) => Date.parse(b.tocadoEm) - Date.parse(a.tocadoEm))
}

/** Uma linha compacta para `additionalContext` — corta os RECENTES primeiro quando passa do teto (§2.6). */
export function linhaDeContextoAssuntos(
  abertos: ItemDoAssunto[],
  foco: string | null,
  recentes: ItemDoAssunto[],
  categorias: CategoriaDeAssuntos[],
  teto = 600
): string {
  if (abertos.length === 0 && recentes.length === 0 && categorias.length === 0) return ''

  const partesAbertos = abertos.map(
    (a) => `${a.categoria}·${a.titulo}${a.id === foco ? ' (foco)' : ''}`
  )
  const partesCategorias = categorias.map((c) => `${c.nome}(${c.total})`)

  const montar = (recentesAtuais: ItemDoAssunto[]): string => {
    const blocos: string[] = []
    if (partesAbertos.length > 0) blocos.push(`abertos: ${partesAbertos.join(', ')}`)
    const soRecentes = recentesAtuais.filter((r) => !abertos.some((a) => a.id === r.id))
    if (soRecentes.length > 0) {
      blocos.push(`recentes: ${soRecentes.map((r) => `${r.categoria}·${r.titulo}`).join(', ')}`)
    }
    if (partesCategorias.length > 0) blocos.push(`categorias: ${partesCategorias.join(' ')}`)
    return `ASSUNTOS — ${blocos.join(' · ')}`
  }

  let restantes = [...recentes]
  let linha = montar(restantes)
  while (linha.length > teto && restantes.length > 0) {
    restantes = restantes.slice(0, -1)
    linha = montar(restantes)
  }
  return linha.length > teto ? linha.slice(0, teto) : linha
}

// ---------------------------------------------------------------------------
// Haiku (fechamento e condensação) — mesmo padrão de briefingManha.ts
// ---------------------------------------------------------------------------

const MODELO_HAIKU = 'claude-haiku-4-5'

/** Injetável para o teste seco — nenhum tostão gasto, nenhuma rede. */
export type ChamarHaiku = (prompt: string) => Promise<string>

const chamarHaikuDeVerdade: ChamarHaiku = async (prompt) => {
  const q = query({
    prompt,
    options: { model: MODELO_HAIKU, maxTurns: 1, permissionMode: 'default' }
  })
  let texto = ''
  for await (const msg of q) {
    if (msg.type === 'result') texto = msg.subtype === 'success' ? msg.result : ''
  }
  return texto
}

function promptFechamento(a: AssuntoArquivo): string {
  return [
    `Assunto: ${a.titulo}`,
    a.resumo
      ? `Resumo atual:\n${a.resumo}`
      : 'Sem resumo anterior — é a primeira vez que este assunto fecha.',
    a.trocas.length > 0 ? `Últimas trocas:\n${a.trocas.join('\n')}` : '',
    '',
    'Escreva um resumo atualizado deste assunto, em português, na TERCEIRA pessoa, até 300 palavras: o que já foi decidido, o estado atual, o que falta. Depois, uma linha curta (até 200 caracteres) para o histórico da categoria, resumindo o que este fechamento representa.',
    'Responda EXATAMENTE neste formato, sem mais nada:',
    'RESUMO:',
    '<resumo aqui>',
    'LINHA:',
    '<linha aqui>'
  ]
    .filter(Boolean)
    .join('\n')
}

function interpretarRespostaFechamento(texto: string): { resumo: string; linha: string } | null {
  const m = texto.match(/RESUMO:\s*([\s\S]*?)\s*LINHA:\s*([\s\S]*)$/i)
  if (!m) return null
  const resumo = m[1].trim()
  const linha = m[2].trim().split('\n')[0].trim()
  return resumo && linha ? { resumo, linha } : null
}

function promptCondensar(nome: string, antesAtual: string, linhas: string[]): string {
  return [
    `Categoria: ${nome}`,
    antesAtual ? `Resumo condensado anterior:\n${antesAtual}` : '',
    `Linhas antigas a condensar:\n${linhas.join('\n')}`,
    '',
    'Condense as linhas antigas acima (e o resumo condensado anterior, se houver) num único parágrafo curto em português, preservando o essencial. Responda só o parágrafo, sem mais nada.'
  ]
    .filter(Boolean)
    .join('\n')
}

// ---------------------------------------------------------------------------
// AssuntosService
// ---------------------------------------------------------------------------

type AssuntoAberto = { id: string; categoria: string; abertoEm: number; ultimaFalaEm: number }

export type MotivoFechamento = 'ocio' | 'teto' | 'ferramenta' | 'tela'
export type MotivoAbertura = 'ferramenta' | 'tela'

type Log = { write: (evento: string, dados?: Record<string, unknown>) => void }

export type ObterPreferenciasAssuntos = () => Pick<
  Preferencias,
  'assuntosAbertosMax' | 'assuntoOciosoMin' | 'assuntosRecentesDias'
>

export type ResultadoAbrir = {
  pacote: string | null
  jaAberto: boolean
  novo: boolean
  id: string
  categoria: string
  titulo: string
}

type OpcoesAssuntosService = {
  raiz: string
  /** Lida a cada uso, nunca guardada em cópia (§2.7) — a aba CONFIGURAÇÃO pode mudar os três números a qualquer momento. */
  obterPreferencias: ObterPreferenciasAssuntos
  log?: Log
  chamarHaiku?: ChamarHaiku
  agora?: () => Date
}

/**
 * Estado em memória (abertos/foco) + os arquivos em disco (§2.1). Nada do
 * estado em memória persiste entre reinícios do app — reabrir começa sem
 * assunto aberto; a lista de recentes continua porque é o disco.
 */
export class AssuntosService {
  private abertos: AssuntoAberto[] = []
  private foco: string | null = null
  private relogio: ReturnType<typeof setInterval> | null = null
  private pacotePendenteInterno: string | null = null
  private mudancaCbs: Array<
    (lista: { categorias: CategoriaDeAssuntos[]; recentes: ItemDoAssunto[] }) => void
  > = []
  private notaCbs: Array<(texto: string) => void> = []
  private chamarHaiku: ChamarHaiku
  private agora: () => Date

  constructor(private opts: OpcoesAssuntosService) {
    mkdirSync(opts.raiz, { recursive: true })
    this.chamarHaiku = opts.chamarHaiku ?? chamarHaikuDeVerdade
    this.agora = opts.agora ?? ((): Date => new Date())
  }

  onMudanca(
    cb: (lista: { categorias: CategoriaDeAssuntos[]; recentes: ItemDoAssunto[] }) => void
  ): () => void {
    this.mudancaCbs.push(cb)
    return () => {
      this.mudancaCbs = this.mudancaCbs.filter((c) => c !== cb)
    }
  }

  onNota(cb: (texto: string) => void): () => void {
    this.notaCbs.push(cb)
    return () => {
      this.notaCbs = this.notaCbs.filter((c) => c !== cb)
    }
  }

  private emitirMudanca(): void {
    const lista = this.listar()
    for (const cb of this.mudancaCbs) cb(lista)
  }

  private emitirNota(texto: string): void {
    for (const cb of this.notaCbs) cb(texto)
  }

  // --- caminhos e leitura/escrita em disco ---------------------------------

  private pastaCategoria(categoria: string): string {
    return join(this.opts.raiz, slugDaCategoria(categoria))
  }

  private caminhoCategoria(categoria: string): string {
    return join(this.pastaCategoria(categoria), '_categoria.md')
  }

  private caminhoAssunto(categoria: string, id: string): string {
    return join(this.pastaCategoria(categoria), `${id}.md`)
  }

  private lerAssuntoDoDisco(categoria: string, id: string): AssuntoArquivo | null {
    const caminho = this.caminhoAssunto(categoria, id)
    if (!existsSync(caminho)) return null
    try {
      return lerAssunto(readFileSync(caminho, 'utf8'))
    } catch {
      return null
    }
  }

  private escreverAssuntoNoDisco(categoria: string, id: string, a: AssuntoArquivo): void {
    mkdirSync(this.pastaCategoria(categoria), { recursive: true })
    writeFileSync(this.caminhoAssunto(categoria, id), escreverAssunto(a), 'utf8')
  }

  private lerCategoriaArquivoPorPasta(
    pastaCompleta: string,
    fallbackNome: string
  ): CategoriaArquivo {
    const caminho = join(pastaCompleta, '_categoria.md')
    if (!existsSync(caminho))
      return { nome: fallbackNome, automatica: false, memoria: [], antes: '' }
    try {
      return lerCategoria(readFileSync(caminho, 'utf8'))
    } catch {
      return { nome: fallbackNome, automatica: false, memoria: [], antes: '' }
    }
  }

  private lerCategoriaDoDisco(categoria: string): CategoriaArquivo {
    return this.lerCategoriaArquivoPorPasta(this.pastaCategoria(categoria), categoria)
  }

  private escreverCategoriaNoDisco(categoria: string, c: CategoriaArquivo): void {
    mkdirSync(this.pastaCategoria(categoria), { recursive: true })
    writeFileSync(this.caminhoCategoria(categoria), escreverCategoria(c), 'utf8')
  }

  private garantirCategoriaNoDisco(categoria: string): void {
    if (!existsSync(this.caminhoCategoria(categoria))) {
      this.escreverCategoriaNoDisco(categoria, {
        nome: categoria,
        automatica: false,
        memoria: [],
        antes: ''
      })
    }
  }

  /** Acha a categoria (o nome como está em `categoria:` no arquivo) de um id, aberto ou não — varre as pastas quando não está em memória. */
  private encontrarCategoriaDoId(id: string): string | null {
    const aberto = this.abertos.find((a) => a.id === id)
    if (aberto) return aberto.categoria
    let pastas: string[] = []
    try {
      pastas = readdirSync(this.opts.raiz, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
    } catch {
      return null
    }
    for (const pasta of pastas) {
      const caminho = join(this.opts.raiz, pasta, `${id}.md`)
      if (existsSync(caminho)) {
        try {
          const a = lerAssunto(readFileSync(caminho, 'utf8'))
          return a.categoria || pasta
        } catch {
          return pasta
        }
      }
    }
    return null
  }

  // --- leitura para a tela --------------------------------------------------

  /** Categorias (com o total de assuntos) e os assuntos recentes (§2.5/§2.6) — o que sai no evento `assuntos`. */
  listar(): { categorias: CategoriaDeAssuntos[]; recentes: ItemDoAssunto[] } {
    let pastas: string[] = []
    try {
      pastas = readdirSync(this.opts.raiz, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
    } catch {
      pastas = []
    }

    const categorias: CategoriaDeAssuntos[] = []
    const itens: ItemDoAssunto[] = []

    for (const pasta of pastas) {
      const pastaCompleta = join(this.opts.raiz, pasta)
      let arquivos: string[] = []
      try {
        arquivos = readdirSync(pastaCompleta).filter(
          (f) => f.endsWith('.md') && f !== '_categoria.md'
        )
      } catch {
        arquivos = []
      }
      const catArquivo = this.lerCategoriaArquivoPorPasta(pastaCompleta, pasta)
      categorias.push({
        nome: catArquivo.nome,
        automatica: catArquivo.automatica,
        total: arquivos.length
      })

      for (const arquivo of arquivos) {
        const id = arquivo.slice(0, -3)
        let a: AssuntoArquivo
        try {
          a = lerAssunto(readFileSync(join(pastaCompleta, arquivo), 'utf8'))
        } catch {
          continue
        }
        itens.push({
          id,
          categoria: a.categoria || catArquivo.nome,
          titulo: a.titulo,
          criadoEm: a.criadoEm,
          tocadoEm: a.tocadoEm,
          aberto: this.abertos.some((x) => x.id === id),
          foco: id === this.foco
        })
      }
    }

    const prefs = this.opts.obterPreferencias()
    const recentes = filtrarRecentes(itens, prefs.assuntosRecentesDias, this.agora())
    return { categorias, recentes }
  }

  /** Uma pasta+`_categoria.md` por projeto registrado, se ainda não existir — nunca sobrescreve uma categoria já criada (manual ou automática). */
  garantirCategoriasAutomaticas(apelidos: string[]): void {
    for (const apelido of apelidos) {
      const caminho = this.caminhoCategoria(apelido)
      if (existsSync(caminho)) continue
      mkdirSync(this.pastaCategoria(apelido), { recursive: true })
      writeFileSync(
        caminho,
        escreverCategoria({ nome: apelido, automatica: true, memoria: [], antes: '' }),
        'utf8'
      )
    }
  }

  /** O `_categoria.md` inteiro — para a ferramenta `memoria_da_categoria`. `null` se a categoria não existe. */
  lerCategoriaCompleta(categoria: string): string | null {
    const caminho = this.caminhoCategoria(categoria)
    if (!existsSync(caminho)) return null
    try {
      return readFileSync(caminho, 'utf8')
    } catch {
      return null
    }
  }

  // --- abrir (§2.2) ---------------------------------------------------------

  private acharOuCriar(opts: { categoria: string; titulo: string; id?: string }): {
    id: string
    categoria: string
    titulo: string
    novo: boolean
  } {
    const categoria = opts.categoria

    if (opts.id) {
      const existente = this.lerAssuntoDoDisco(categoria, opts.id)
      if (existente) return { id: opts.id, categoria, titulo: existente.titulo, novo: false }
    }

    const pasta = this.pastaCategoria(categoria)
    let arquivos: string[] = []
    try {
      arquivos = existsSync(pasta)
        ? readdirSync(pasta).filter((f) => f.endsWith('.md') && f !== '_categoria.md')
        : []
    } catch {
      arquivos = []
    }
    const alvo = tituloNormalizado(opts.titulo)
    for (const arquivo of arquivos) {
      const id = arquivo.slice(0, -3)
      const a = this.lerAssuntoDoDisco(categoria, id)
      if (a && tituloNormalizado(a.titulo) === alvo)
        return { id, categoria, titulo: a.titulo, novo: false }
    }

    const id = slugDoAssunto(opts.titulo, this.agora())
    const novoArquivo: AssuntoArquivo = {
      titulo: opts.titulo,
      categoria,
      criadoEm: this.agora().toISOString(),
      tocadoEm: this.agora().toISOString(),
      resumo: '',
      trocas: []
    }
    this.escreverAssuntoNoDisco(categoria, id, novoArquivo)
    this.garantirCategoriaNoDisco(categoria)
    return { id, categoria, titulo: opts.titulo, novo: true }
  }

  /**
   * Efeitos de abrir um assunto já resolvido (id+categoria conhecidos):
   * entra em `abertos` (fechando o mais antigo se passou do teto), vira
   * foco, grava `tocadoEm`, emite `assuntos` e a nota `↳ assunto: ...`.
   * Devolve o pacote (Resumo + últimas trocas + memória da categoria) só
   * quando o assunto NÃO já estava aberto (§2.2 item 2).
   */
  private async abrirResolvido(
    id: string,
    categoria: string,
    tituloConhecido: string,
    novo: boolean,
    motivo: MotivoAbertura
  ): Promise<ResultadoAbrir> {
    const jaAberto = this.abertos.some((a) => a.id === id)
    if (!jaAberto) {
      const prefs = this.opts.obterPreferencias()
      if (this.abertos.length >= prefs.assuntosAbertosMax) {
        const maisAntigo = [...this.abertos].sort((a, b) => a.ultimaFalaEm - b.ultimaFalaEm)[0]
        if (maisAntigo) await this.fechar(maisAntigo.id, 'teto')
      }
      const agoraMs = this.agora().getTime()
      this.abertos.push({ id, categoria, abertoEm: agoraMs, ultimaFalaEm: agoraMs })
    }
    this.foco = id

    const arquivo = this.lerAssuntoDoDisco(categoria, id)
    const atualizado: AssuntoArquivo = arquivo
      ? { ...arquivo, tocadoEm: this.agora().toISOString() }
      : {
          titulo: tituloConhecido,
          categoria,
          criadoEm: this.agora().toISOString(),
          tocadoEm: this.agora().toISOString(),
          resumo: '',
          trocas: []
        }
    this.escreverAssuntoNoDisco(categoria, id, atualizado)

    this.opts.log?.write('assunto-aberto', { id, categoria, novo, motivo })
    this.emitirNota(`↳ assunto: ${categoria} · ${atualizado.titulo}`)
    this.emitirMudanca()

    if (jaAberto) {
      return { pacote: null, jaAberto: true, novo: false, id, categoria, titulo: atualizado.titulo }
    }
    const pacote = montarPacote(atualizado, this.lerCategoriaDoDisco(categoria))
    return { pacote, jaAberto: false, novo, id, categoria, titulo: atualizado.titulo }
  }

  /** A ferramenta `abrir_assunto` (§2.2): acha por id, senão por título normalizado na categoria, senão cria. */
  async abrir(
    opts: { categoria: string; titulo: string; id?: string },
    motivo: MotivoAbertura
  ): Promise<ResultadoAbrir> {
    const achado = this.acharOuCriar(opts)
    return this.abrirResolvido(achado.id, achado.categoria, achado.titulo, achado.novo, motivo)
  }

  /**
   * O canal `assuntos:abrir` da tela (id só, sem categoria/título) — o
   * mesmo caminho de `abrir`, mas o pacote (quando houver) fica guardado
   * para `pacotePendente()` consumir no PRÓXIMO turno (§2.5), porque não há
   * turno nenhum correndo agora para devolvê-lo como resultado de ferramenta.
   */
  async abrirPelaTela(id: string): Promise<boolean> {
    const categoria = this.encontrarCategoriaDoId(id)
    if (!categoria) return false
    const arquivo = this.lerAssuntoDoDisco(categoria, id)
    if (!arquivo) return false
    const resultado = await this.abrirResolvido(id, categoria, arquivo.titulo, false, 'tela')
    if (resultado.pacote) this.pacotePendenteInterno = resultado.pacote
    return true
  }

  /** O canal `assuntos:criar` da tela (o `+` da barra) — sempre cria um assunto NOVO, mesmo que o título já exista. */
  async criar(categoria: string, titulo: string): Promise<void> {
    const id = slugDoAssunto(titulo, this.agora())
    const novoArquivo: AssuntoArquivo = {
      titulo,
      categoria,
      criadoEm: this.agora().toISOString(),
      tocadoEm: this.agora().toISOString(),
      resumo: '',
      trocas: []
    }
    this.escreverAssuntoNoDisco(categoria, id, novoArquivo)
    this.garantirCategoriaNoDisco(categoria)
    const resultado = await this.abrirResolvido(id, categoria, titulo, true, 'tela')
    if (resultado.pacote) this.pacotePendenteInterno = resultado.pacote
  }

  /** Consome (e limpa) o pacote deixado por `abrirPelaTela` — `linhaDeContexto` chama isto a cada turno (§2.5). */
  pacotePendente(): string | null {
    const p = this.pacotePendenteInterno
    this.pacotePendenteInterno = null
    return p
  }

  // --- fechar (§2.4) --------------------------------------------------------

  /**
   * Resume (por Haiku) e escreve a linha na memória da categoria, tira de
   * `abertos`/`foco`. Se o Haiku falhar (ou responder fora do formato
   * esperado), fecha do mesmo jeito, mantendo o Resumo antigo e escrevendo
   * "(sem resumo — Haiku indisponível)" na categoria — nunca trava, nunca
   * perde as trocas já gravadas no arquivo.
   */
  async fechar(id: string, motivo: MotivoFechamento): Promise<void> {
    const abertoIdx = this.abertos.findIndex((a) => a.id === id)
    const categoria =
      abertoIdx >= 0 ? this.abertos[abertoIdx].categoria : this.encontrarCategoriaDoId(id)
    if (!categoria) return
    const arquivo = this.lerAssuntoDoDisco(categoria, id)
    if (!arquivo) return

    const inicio = Date.now()
    let resumoNovo = arquivo.resumo
    let linhaCategoria = `${arquivo.titulo}: (sem resumo — Haiku indisponível)`
    try {
      const parsed = interpretarRespostaFechamento(
        await this.chamarHaiku(promptFechamento(arquivo))
      )
      if (parsed) {
        resumoNovo = parsed.resumo
        linhaCategoria = `${arquivo.titulo}: ${parsed.linha}`
      }
    } catch (err) {
      this.opts.log?.write('assunto-fechar-haiku-erro', { id, categoria, erro: String(err) })
    }

    this.escreverAssuntoNoDisco(categoria, id, {
      ...arquivo,
      resumo: resumoNovo,
      tocadoEm: this.agora().toISOString()
    })

    let cat = this.lerCategoriaDoDisco(categoria)
    cat = {
      ...cat,
      memoria: [`- ${dataISOCurta(this.agora())} — ${linhaCategoria}`, ...cat.memoria]
    }
    if (precisaCondensar(cat)) cat = await this.condensarCategoria(cat)
    this.escreverCategoriaNoDisco(categoria, cat)

    if (abertoIdx >= 0) this.abertos.splice(abertoIdx, 1)
    if (this.foco === id) this.foco = null

    this.opts.log?.write('assunto-fechado', { id, categoria, motivo, ms: Date.now() - inicio })
    this.emitirNota(`↳ assunto fechado: ${categoria} · ${arquivo.titulo}`)
    this.emitirMudanca()
  }

  /** Condensa as linhas além das 20 mais recentes em `## Antes` — best-effort: falha do Haiku mantém a lista como está (tenta de novo no próximo fechamento). */
  private async condensarCategoria(cat: CategoriaArquivo): Promise<CategoriaArquivo> {
    const recentes = cat.memoria.slice(0, 20)
    const antigas = cat.memoria.slice(20)
    try {
      const resumo = (await this.chamarHaiku(promptCondensar(cat.nome, cat.antes, antigas))).trim()
      return resumo ? { ...cat, memoria: recentes, antes: resumo } : cat
    } catch (err) {
      this.opts.log?.write('assunto-condensar-erro', { categoria: cat.nome, erro: String(err) })
      return cat
    }
  }

  // --- turno, renomear, mover ------------------------------------------------

  /** Chamado no mesmo ponto do log `turno` (índex.ts), só para `origem === 'jean'`. Sem foco, não faz nada. */
  atribuirTurno(pergunta: string, resposta: string): void {
    if (!this.foco) return
    const idx = this.abertos.findIndex((a) => a.id === this.foco)
    if (idx < 0) {
      this.foco = null
      return
    }
    const { categoria } = this.abertos[idx]
    const arquivo = this.lerAssuntoDoDisco(categoria, this.foco)
    if (!arquivo) return
    const atualizado = anexarTroca(arquivo, pergunta, resposta, this.agora())
    this.escreverAssuntoNoDisco(categoria, this.foco, atualizado)
    this.abertos[idx] = { ...this.abertos[idx], ultimaFalaEm: this.agora().getTime() }
    this.emitirMudanca()
  }

  renomear(id: string, titulo: string): boolean {
    const categoria = this.encontrarCategoriaDoId(id)
    if (!categoria) return false
    const arquivo = this.lerAssuntoDoDisco(categoria, id)
    if (!arquivo) return false
    this.escreverAssuntoNoDisco(categoria, id, { ...arquivo, titulo })
    this.opts.log?.write('assunto-renomeado', { id, categoria })
    this.emitirMudanca()
    return true
  }

  mover(id: string, novaCategoria: string): boolean {
    const categoriaAtual = this.encontrarCategoriaDoId(id)
    if (!categoriaAtual) return false
    const arquivo = this.lerAssuntoDoDisco(categoriaAtual, id)
    if (!arquivo) return false
    if (categoriaAtual === novaCategoria) return true

    mkdirSync(this.pastaCategoria(novaCategoria), { recursive: true })
    renameSync(this.caminhoAssunto(categoriaAtual, id), this.caminhoAssunto(novaCategoria, id))
    writeFileSync(
      this.caminhoAssunto(novaCategoria, id),
      escreverAssunto({ ...arquivo, categoria: novaCategoria }),
      'utf8'
    )
    this.garantirCategoriaNoDisco(novaCategoria)

    const abertoIdx = this.abertos.findIndex((a) => a.id === id)
    if (abertoIdx >= 0)
      this.abertos[abertoIdx] = { ...this.abertos[abertoIdx], categoria: novaCategoria }

    this.opts.log?.write('assunto-movido', { id, de: categoriaAtual, para: novaCategoria })
    this.emitirMudanca()
    return true
  }

  // --- o relógio de ócio (§2.4) ----------------------------------------------

  iniciarRelogio(intervaloMs = 30_000): void {
    if (this.relogio) return
    this.relogio = setInterval(() => {
      void this.verificarOciosos()
    }, intervaloMs)
  }

  parar(): void {
    if (this.relogio) {
      clearInterval(this.relogio)
      this.relogio = null
    }
  }

  /** Fecha (motivo `'ocio'`) todo aberto sem fala há mais que `assuntoOciosoMin` — pública para o teste seco chamar direto, sem esperar o `setInterval`. */
  async verificarOciosos(): Promise<void> {
    const prefs = this.opts.obterPreferencias()
    const limiteMs = prefs.assuntoOciosoMin * 60_000
    const agoraMs = this.agora().getTime()
    const ociosos = this.abertos.filter((a) => agoraMs - a.ultimaFalaEm > limiteMs).map((a) => a.id)
    for (const id of ociosos) await this.fechar(id, 'ocio')
  }
}
