import { execFile } from 'child_process'

/**
 * 21/11: o revisor (sessão só de leitura, com os comandos de conferência recusados pelo envelope) escreveu num achado [corrige] que
 * `TravasEloquentTest` "não existe"; o arquivo existia no repositório havia dois meses (um teste sem `class`). A Arquiteta aceitou sem
 * conferir e a frase falsa foi para o REVIEW.md e para o cartão de merge. A afirmação de INEXISTÊNCIA é a que a plataforma confere por máquina
 * (`git ls-files`, sem modelo) antes de entregar o review: o texto do revisor e os níveis dos achados ficam como estão, só se acrescenta um bloco.
 */

export type RepositorioDoReview = { nome: string; pasta: string }
export type InexistenciaDesmentida = { nome: string; caminho: string; repositorio: string }

/** Teto curto: a conferência é um acréscimo, nunca pode segurar o review. */
const TETO_DO_GIT_MS = 5_000

const FRASE_DE_INEXISTENCIA = /\b(?:n[aã]o\s+existem?|inexistentes?|n[aã]o\s+(?:o\s+|a\s+)?(?:achei|encontrei|localizei)|n[aã]o\s+(?:foi|foram)\s+(?:achad|encontrad|localizad)\w+|n[aã]o\s+h[aá])\b/gi
const JANELA = 120

/** O nome entre crases que parece arquivo ou classe (não palavra solta, comando, método ou expressão). */
function ehNomeDeArquivoOuClasse(nome: string): boolean {
  if (nome.length < 3 || nome.length > 200) return false
  if (/[\s()$:;,=<>|&*{}[\]"']/.test(nome)) return false
  if (/^-/.test(nome)) return false
  // Palavra minúscula solta (`config`, `true`, `git`) casaria com qualquer arquivo; exige caminho, extensão, CamelCase, `_` ou `-`.
  return /[/.]/.test(nome) || /[A-Z]/.test(nome) || /[_-]/.test(nome)
}

/** Os nomes entre crases que o texto diz não existirem (perto de "não existe", "inexistente", "não achei", "não há"). */
export function nomesDadosComoInexistentes(texto: string): string[] {
  const achados = new Set<string>()
  for (const trecho of String(texto ?? '').split(/\r?\n/)) {
    for (const f of trecho.matchAll(FRASE_DE_INEXISTENCIA)) {
      const de = Math.max(0, (f.index ?? 0) - JANELA)
      const ate = (f.index ?? 0) + f[0].length + JANELA
      for (const m of trecho.slice(de, ate).matchAll(/`([^`\n]+)`/g)) {
        const nome = m[1].trim().replace(/^\.\//, '')
        if (ehNomeDeArquivoOuClasse(nome)) achados.add(nome)
      }
    }
  }
  return [...achados]
}

const semExtensao = (b: string): string => b.replace(/\.[A-Za-z0-9]+$/, '')

/** Primeiro arquivo da lista que é o nome citado: o caminho exato (ou terminando nele) ou, para nome sem pasta, o arquivo de mesmo nome base. */
export function arquivoDoNome(nome: string, arquivos: readonly string[]): string | null {
  const citado = nome.replace(/\\/g, '/')
  const base = citado.split('/').pop() ?? citado
  const temExtensao = /\.[A-Za-z0-9]+$/.test(base)
  if (citado.includes('/')) return arquivos.find((f) => f === citado || f.endsWith(`/${citado}`)) ?? null
  return (
    arquivos.find((f) => {
      const b = f.split('/').pop() ?? f
      return temExtensao ? b === base : semExtensao(b) === base
    }) ?? null
  )
}

function listarComGit(pasta: string): Promise<string[]> {
  return new Promise((resolve) => {
    execFile('git', ['ls-files'], { cwd: pasta, timeout: TETO_DO_GIT_MS, maxBuffer: 64 * 1024 * 1024 }, (erro, saida) => {
      resolve(erro ? [] : String(saida).split('\n').filter(Boolean))
    })
  })
}

/**
 * Confere cada afirmação de inexistência do texto. Uma chamada de `git ls-files` por repositório, só se houver o que conferir, guardada em
 * memória durante esta conferência. Nunca lança: erro do git vira "sem arquivos" e o review segue sem o bloco.
 */
export async function conferirInexistenciasDoReview(
  texto: string,
  repositorios: readonly RepositorioDoReview[],
  listar: (pasta: string) => Promise<string[]> = listarComGit
): Promise<InexistenciaDesmentida[]> {
  try {
    const nomes = nomesDadosComoInexistentes(texto)
    if (!nomes.length || !repositorios.length) return []
    const cache = new Map<string, string[]>()
    const arquivosDe = async (r: RepositorioDoReview): Promise<string[]> => {
      if (!cache.has(r.pasta)) cache.set(r.pasta, await listar(r.pasta).catch(() => []))
      return cache.get(r.pasta) ?? []
    }
    const saida: InexistenciaDesmentida[] = []
    for (const nome of nomes) {
      for (const r of repositorios) {
        const caminho = arquivoDoNome(nome, await arquivosDe(r))
        if (caminho) {
          saida.push({ nome, caminho, repositorio: r.nome })
          break
        }
      }
    }
    return saida
  } catch {
    return []
  }
}

/** O bloco que a Arquiteta lê depois do veredito (vazio sem ocorrência). */
export function blocoDaConferenciaDoReview(d: readonly InexistenciaDesmentida[]): string {
  if (!d.length) return ''
  return (
    '\n\n' +
    d.map((x) => `CONFERÊNCIA DA PLATAFORMA: o review diz que \`${x.nome}\` não existe; \`git ls-files\` acha \`${x.caminho}\` em \`${x.repositorio}\`. Confira antes de decidir este achado.`).join('\n')
  )
}
