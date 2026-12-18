/**
 * O git que fala com o remoto, pedido ao executor (17/12, projetos com executor).
 *
 * Numa atividade com executor a ponte roda DENTRO da instância, e lá não há credencial do git remoto do cliente nem rede até ele (e não
 * haverá). O `fetch`, o `push` e o `ls-remote` precisam ser feitos pelo executor, no clone da VPS onde a credencial está, e as refs
 * sincronizadas de volta na instância. Esta é a ponta da ponte: grava um pedido em arquivo e espera o resultado, para que `git()`, que é
 * síncrona e tem dezenas de chamadores, não perceba a diferença.
 *
 * O contrato (o mesmo texto vale no lado do executor; não mude nomes nem formas aqui sem mudar lá):
 *  - o lançador exporta `MIKOSHI_ACAO_BASE="$HOME/mikoshi-ponte/sessoes/<chave local>"`; SEM a variável nada muda (VPS, projeto de hoje);
 *  - pedido, atômico (temporário no mesmo diretório + rename), em `${BASE}.acao.json`:
 *    `{ id, em, tipo: 'git', repositorio: 'projetos/<apelido>/…' (relativo à casa, com '/'), args, timeoutMs }`;
 *  - resultado, gravado pelo executor, em `${BASE}.acao-resultado.json`: `{ id, ok, saida, em }`. O executor apaga o pedido depois de gravar
 *    o resultado; a ponte apaga o resultado depois de ler. Resultado com outro `id` é lixo de antes: apaga e segue esperando.
 *
 * Só o que fala com o remoto vai por procuração. A ponte NÃO filtra as formas de `fetch`/`push`/`ls-remote`: o executor recusa o que não
 * aceita e o erro volta em `saida`, para as duas listas não divergirem.
 */
import { randomUUID } from 'crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { dirname, isAbsolute, relative, resolve, sep } from 'path'

export const VARIAVEL_DA_ACAO = 'MIKOSHI_ACAO_BASE'
const VERBOS_REMOTOS = new Set(['fetch', 'push', 'ls-remote'])
/** O ciclo do executor e o transporte (rsync/ssh) levam tempo além do teto do próprio git; a folga evita desistir com o git ainda rodando. */
const FOLGA_DO_EXECUTOR_MS = 60_000
const TIMEOUT_PADRAO_MS = 120_000
/** Passo da espera: curto o bastante para a resposta não esperar à toa, longo o bastante para não girar a CPU. */
const PASSO_MS = 200

export interface OpcoesDaProcuracao {
  /** Substitui `process.env`. */
  ambiente?: Record<string, string | undefined>
  /** Substitui `os.homedir()` (o `repositorio` do pedido é relativo à casa). */
  casa?: string
  /** O tempo total de espera, no lugar de `(timeoutMs ?? 120000) + 60000` (só para teste: o real passa de 3 minutos). */
  esperaMs?: number
  passoMs?: number
}

export interface ExtraDoGit {
  env?: Record<string, string>
  entrada?: string
  timeoutMs?: number
}

/** O verbo do git que vem primeiro nos argumentos. */
function verboDe(args: string[]): string {
  return args[0] ?? ''
}

/**
 * `'procuracao'` quando o ambiente tem a variável e o verbo fala com o remoto; `'local'` em todo o resto. Só `args[0]` conta, como o
 * contrato diz: `git()` nunca recebe `-C` ou `-c` na frente, e `commit -m "fetch"` não pode ser confundido com um fetch.
 */
export function decidirProcuracao(args: string[], ambiente: Record<string, string | undefined> = process.env): 'procuracao' | 'local' {
  if (!ambiente[VARIAVEL_DA_ACAO]) return 'local'
  return VERBOS_REMOTOS.has(verboDe(args)) ? 'procuracao' : 'local'
}

/** O caminho da pasta relativo à casa, com `/`; `null` quando ela está fora da casa (ou é a própria casa). */
export function repositorioRelativoACasa(pasta: string, casa: string): string | null {
  const rel = relative(resolve(casa), resolve(pasta))
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null
  return rel.split(sep).join('/')
}

function dormir(ms: number): void {
  // `Atomics.wait` num buffer que ninguém acorda é um sleep síncrono que não gasta CPU (um laço de espera ocupada travaria a ponte inteira).
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

function apagar(caminho: string): void {
  try {
    rmSync(caminho, { force: true })
  } catch {
    /* some quando puder; o `id` distingue o lixo */
  }
}

/** O resultado do pedido `id`, ou `null` (ainda não veio, está pela metade ou é de outro pedido — este último é apagado). */
function lerResultado(caminho: string, id: string): { ok: boolean; saida: string } | null {
  if (!existsSync(caminho)) return null
  let bruto: unknown
  try {
    bruto = JSON.parse(readFileSync(caminho, 'utf8'))
  } catch {
    // Leitura no meio da gravação ou arquivo corrompido: espera o próximo passo (se for lixo de fato, o estouro de tempo encerra).
    return null
  }
  const r = bruto as { id?: unknown; ok?: unknown; saida?: unknown } | null
  if (!r || typeof r !== 'object' || r.id !== id) {
    apagar(caminho)
    return null
  }
  apagar(caminho)
  return { ok: r.ok === true, saida: String(r.saida ?? '').trim() }
}

/**
 * Pede o git ao executor e devolve `{ ok, saida }` como a `git()` devolveria. `extra.env` e `extra.entrada` não atravessam: o executor
 * define o ambiente dele (o `GIT_TERMINAL_PROMPT=0` é dele), e nenhuma chamada remota da plataforma manda entrada.
 */
export function gitPorProcuracao(pasta: string, args: string[], extra: ExtraDoGit = {}, opcoes: OpcoesDaProcuracao = {}): { ok: boolean; saida: string } {
  const base = (opcoes.ambiente ?? process.env)[VARIAVEL_DA_ACAO]
  const verbo = verboDe(args)
  if (!base) return { ok: false, saida: `o git por procuração precisa da variável ${VARIAVEL_DA_ACAO} (${verbo})` }
  const repositorio = repositorioRelativoACasa(pasta, opcoes.casa ?? homedir())
  if (repositorio === null) return { ok: false, saida: `o repositório (${pasta}) está fora da casa: o executor só faz git de pasta dentro dela (${verbo})` }

  const timeoutMs = extra.timeoutMs ?? TIMEOUT_PADRAO_MS
  const esperaMs = opcoes.esperaMs ?? timeoutMs + FOLGA_DO_EXECUTOR_MS
  const passoMs = opcoes.passoMs ?? PASSO_MS
  const caminhoPedido = `${base}.acao.json`
  const caminhoResultado = `${base}.acao-resultado.json`
  const id = randomUUID()
  const temporario = `${caminhoPedido}.tmp-${id}`

  // Um resultado que sobrou de antes (ponte reiniciada no meio, executor lento) não pode ser tomado por resposta deste pedido.
  apagar(caminhoResultado)
  try {
    mkdirSync(dirname(caminhoPedido), { recursive: true })
    // Temporário + rename no mesmo diretório: o executor nunca vê o pedido pela metade.
    writeFileSync(temporario, JSON.stringify({ id, em: new Date().toISOString(), tipo: 'git', repositorio, args, timeoutMs }))
    renameSync(temporario, caminhoPedido)
  } catch (err) {
    apagar(temporario)
    return { ok: false, saida: `não consegui gravar o pedido de git ao executor (${verbo}): ${err instanceof Error ? err.message : String(err)}` }
  }

  const inicio = Date.now()
  for (;;) {
    const resultado = lerResultado(caminhoResultado, id)
    if (resultado) return resultado
    const restante = esperaMs - (Date.now() - inicio)
    if (restante <= 0) break
    dormir(Math.min(passoMs, restante))
  }
  // O pedido que ninguém pegou não pode ficar: o executor, ao voltar, faria um push de que a ponte já desistiu.
  apagar(caminhoPedido)
  return { ok: false, saida: `o executor não respondeu ao pedido de git em ${Math.round(esperaMs / 1000)} s (${verbo})` }
}
