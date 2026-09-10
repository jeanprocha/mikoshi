/**
 * Busca de verdade no Google, via serper.dev (docs do incidente de
 * 2026-09-09: o Jean perguntou o próximo jogo do Athletico Paranaense e a
 * Mikoshi respondeu "contra o Bahia, 28ª rodada" — era Coritiba, dia 12. A
 * investigação (commit `56d95d1`) achou duas causas: ela não conferia se a
 * fonte era do mesmo time/campeonato (já corrigido no system prompt), e o
 * buscador padrão (`WebSearch`) devolveu fonte genérica. O Jean pediu Google
 * de verdade — a API oficial (Custom Search) está fechada para clientes
 * novos, e a serper.dev é o caminho validado: devolve o resultado real do
 * Google por uma API simples.
 *
 * DELIBERADAMENTE sem `import ... from 'electron'` (mesmo motivo de
 * `mesa.ts`/`ambientes.ts`/`envelope.ts`): é o que permite bundlar este
 * arquivo com esbuild e testá-lo em Node puro, sem subir o app inteiro
 * (`scripts/testar-busca-google.mjs`).
 *
 * A chave do Jean fica em `~/Mikoshi/serper-token.txt`, fora do repositório —
 * mesmo padrão de `assinatura-token.txt` (env.ts) e `mesa-token.txt`
 * (mesa.ts). Regra que não se negocia: a chave NUNCA aparece em log, em
 * mensagem de erro devolvida, nem em texto que o modelo recebe. Se aparecer
 * numa dessas três coisas, é bug — `sanitizar()` é a última linha de defesa,
 * caso um erro de rede algum dia ecoe a URL completa.
 */
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'

/** Serviço já ligado a um `baseDir` — o que `ferramentas.ts` chama a cada pergunta. */
export type ServicoBuscaGoogle = {
  /** Faz a busca e devolve texto já formatado para o modelo ler. Nunca lança. */
  buscar(consulta: string, numero?: number): Promise<string>
}

export type ConfigBuscaGoogle = {
  /** `~/Mikoshi` — onde `serper-token.txt` vive. */
  baseDir: string
  log: { write: (evento: string, dados?: Record<string, unknown>) => void }
  /**
   * Endereço do endpoint de busca. Só o teste seco troca isto por um
   * servidor local que imita a serper — em produção é sempre o padrão.
   */
  urlBase?: string
  /** Timeout da chamada HTTP. Só o teste seco encurta isto. */
  timeoutMs?: number
}

const URL_PADRAO = 'https://google.serper.dev/search'
const TIMEOUT_PADRAO_MS = 10_000
/** Sóbrio: o suficiente para cruzar duas ou três fontes sem inundar o contexto. */
const NUM_PADRAO = 8

const COMO_DEGRADAR = 'Use a ferramenta WebSearch no lugar para esta busca.'

type OrganicoSerper = {
  title?: string
  link?: string
  snippet?: string
  date?: string
}

type RespostaSerper = {
  answerBox?: { answer?: string; snippet?: string; title?: string }
  knowledgeGraph?: { title?: string; type?: string; description?: string; website?: string }
  organic?: OrganicoSerper[]
}

/** Troca qualquer ocorrência da chave por um marcador — defesa extra, não a única trava. */
function sanitizar(texto: string, chave: string | null): string {
  if (!chave) return texto
  return texto.split(chave).join('[chave oculta]')
}

/**
 * Lê `serper-token.txt` uma vez por serviço criado (não por chamada): o
 * arquivo não muda enquanto o app está aberto, e reler a cada pergunta seria
 * uma leitura de disco sem motivo. `undefined` = ainda não lida; `null` =
 * lida e ausente/vazia.
 */
function criarLeitorDeChave(baseDir: string): () => string | null {
  let cache: string | null | undefined
  return () => {
    if (cache !== undefined) return cache
    const caminho = join(baseDir, 'serper-token.txt')
    try {
      if (!existsSync(caminho)) {
        cache = null
        return cache
      }
      const chave = readFileSync(caminho, 'utf8').trim()
      cache = chave || null
    } catch {
      cache = null
    }
    return cache
  }
}

/** Monta o texto que o modelo lê, com a resposta direta (quando vier) no topo. */
function formatarResposta(consulta: string, dados: RespostaSerper): string {
  const blocos: string[] = []

  if (dados.answerBox) {
    const ab = dados.answerBox
    const linha = ab.answer ?? ab.snippet ?? ''
    if (linha) {
      blocos.push(`RESPOSTA DIRETA DO GOOGLE (answer box)${ab.title ? ` — ${ab.title}` : ''}:\n${linha}`)
    }
  }

  if (dados.knowledgeGraph) {
    const kg = dados.knowledgeGraph
    const partes = [kg.title, kg.type ? `(${kg.type})` : '', kg.description]
      .filter(Boolean)
      .join(' ')
    if (partes) blocos.push(`FICHA DO GOOGLE (knowledge graph):\n${partes}`)
  }

  const organicos = dados.organic ?? []
  if (organicos.length === 0 && blocos.length === 0) {
    return `Busquei "${consulta}" no Google e não veio nenhum resultado.`
  }

  if (organicos.length > 0) {
    const linhas = organicos.map((o, i) => {
      const data = o.date ? ` (data: ${o.date})` : ''
      const partes = [o.title ?? '(sem título)', o.snippet ?? ''].filter(Boolean).join(' — ')
      return `${i + 1}. ${partes}${data}\n   ${o.link ?? ''}`
    })
    blocos.push(`Resultados do Google para "${consulta}":\n${linhas.join('\n')}`)
  }

  return blocos.join('\n\n')
}

export function criarBuscaGoogle(cfg: ConfigBuscaGoogle): ServicoBuscaGoogle {
  const obterChave = criarLeitorDeChave(cfg.baseDir)
  const urlBase = cfg.urlBase ?? URL_PADRAO
  const timeoutMs = cfg.timeoutMs ?? TIMEOUT_PADRAO_MS

  return {
    async buscar(consulta, numero) {
      const inicio = Date.now()
      const num = Math.max(1, Math.min(20, numero ?? NUM_PADRAO))
      const chave = obterChave()

      if (!chave) {
        cfg.log.write('busca-google', {
          consulta,
          resultados: 0,
          ms: Date.now() - inicio,
          erro: 'sem-chave'
        })
        return `Não consegui buscar no Google: não encontrei a chave em ~/Mikoshi/serper-token.txt. ${COMO_DEGRADAR}`
      }

      const controlador = new AbortController()
      const temporizador = setTimeout(() => controlador.abort(), timeoutMs)
      try {
        const resp = await fetch(urlBase, {
          method: 'POST',
          headers: { 'X-API-KEY': chave, 'Content-Type': 'application/json' },
          body: JSON.stringify({ q: consulta, gl: 'br', hl: 'pt-br', num }),
          signal: controlador.signal
        })

        if (resp.status === 401 || resp.status === 403) {
          cfg.log.write('busca-google', {
            consulta,
            resultados: 0,
            ms: Date.now() - inicio,
            erro: 'chave-invalida'
          })
          return `Não consegui buscar no Google: a chave em serper-token.txt parece inválida (a serper recusou, código ${resp.status}). ${COMO_DEGRADAR}`
        }
        if (resp.status === 429) {
          cfg.log.write('busca-google', {
            consulta,
            resultados: 0,
            ms: Date.now() - inicio,
            erro: 'cota-estourada'
          })
          return `Não consegui buscar no Google: a cota da chave estourou por agora. ${COMO_DEGRADAR}`
        }
        if (!resp.ok) {
          cfg.log.write('busca-google', {
            consulta,
            resultados: 0,
            ms: Date.now() - inicio,
            erro: `http-${resp.status}`
          })
          return `Não consegui buscar no Google: a serper respondeu ${resp.status}. ${COMO_DEGRADAR}`
        }

        const dados = (await resp.json()) as RespostaSerper
        const texto = formatarResposta(consulta, dados)
        cfg.log.write('busca-google', {
          consulta,
          resultados: dados.organic?.length ?? 0,
          ms: Date.now() - inicio
        })
        return sanitizar(texto, chave)
      } catch (err) {
        cfg.log.write('busca-google', {
          consulta,
          resultados: 0,
          ms: Date.now() - inicio,
          erro: 'rede'
        })
        const motivo = sanitizar(String((err as Error)?.message ?? err), chave)
        return `Não consegui buscar no Google: falha de rede (${motivo}). ${COMO_DEGRADAR}`
      } finally {
        clearTimeout(temporizador)
      }
    }
  }
}
