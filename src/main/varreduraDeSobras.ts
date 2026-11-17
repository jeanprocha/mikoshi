/**
 * A varredura de sobras: contêineres e processos que ficaram na máquina depois do trabalho de uma atividade (17/11).
 *
 * A evidência: no corte por tempo o `docker run` do teste seguia vivo (o SIGTERM só mata o cliente), e numa atividade real de 16/11 isso deixou contêineres
 * de teste escondidos e tudo 4 a 5 vezes mais lento nos 2 processadores da VPS. O `--cidfile` + `docker kill` de `conteinerDoComando.ts` mata no momento do
 * corte, mas só o comando que passa por `executarBruto`. Ficam de fora o teste que o próprio dev roda pelo Bash da sessão dele, o build do plano
 * (`rodarBuildLocal`), o contêiner órfão por qualquer outro motivo e o processo que nem é docker (um laço de espera esquecido: a outra sessão achou um, vivo havia
 * 13 horas). O ambiente da atividade (o preview) já tem a sua derrubada (`derrubarPreview`); para o resto não havia nada.
 *
 * Roda só quando NÃO há comando da plataforma em andamento: ao concluir, ao cancelar (depois da derrubada do ambiente) e ao abrir uma atividade nova. Por isso
 * o rótulo `mikoshi.plataforma=1` (posto pelo `conteinerDoComando`) já basta para matar. A regra é a do "na dúvida, avise": o que não é claramente nosso só vira aviso.
 *
 * Tudo o que toca o sistema é injetável (`docker`, `processos`, `sinalizar`, ...) e a função nunca lança: erro vira campo `erros` e evento. `simular: true` decide tudo e
 * não mata nada (é como se prova na VPS antes de confiar).
 */
import { execFile } from 'child_process'
import { readdirSync, readFileSync, readlinkSync, statSync } from 'fs'
import { join } from 'path'
import { lerAmbientes } from './ambientes'
import { ROTULO_DA_PLATAFORMA, VALOR_DO_ROTULO } from './conteinerDoComando'
import { lerConfigPreview } from './preview'

export type MomentoDaVarredura = 'conclusao' | 'cancelamento' | 'abertura'

export type ResultadoDeDockerDaVarredura = { ok: boolean; saida: string; ausente?: boolean }
export type ExecutorDeDockerDaVarredura = (args: string[]) => Promise<ResultadoDeDockerDaVarredura>

export type ConteinerInspecionado = {
  id: string
  nome: string
  imagem: string
  rotulos: Record<string, string>
  /** Os `Source` das montagens (bind e volume). */
  montagens: string[]
  /** Epoch ms de `Created`; `null` quando o docker não disse. */
  criadoEm: number | null
  /** `HostConfig.RestartPolicy.Name`: vazio e `no` = não reinicia. */
  reinicio: string
}

export type ProcessoListado = {
  pid: number
  ppid: number
  comando: string
  idadeSeg: number
  /** `/proc/<pid>/cwd`; `null` quando não se pôde ler. */
  cwd: string | null
}

export type ItemDaVarredura = {
  tipo: 'conteiner' | 'processo'
  /** Nome do contêiner, ou o comando cortado do processo. */
  nome: string
  imagem?: string
  pid?: number
  /** "13 h 02 min". */
  idade: string
  motivo: string
}

export type ResultadoDaVarredura = {
  momento: MomentoDaVarredura
  simulado: boolean
  /** O que foi morto (vazio no modo simulado). */
  mortos: ItemDaVarredura[]
  /** O que seria morto: só no modo simulado. */
  mataria: ItemDaVarredura[]
  /** O que ficou e foi só dito. */
  avisados: ItemDaVarredura[]
  erros: string[]
  esgotouTempo: boolean
  ms: number
}

export type OpcoesDaVarredura = {
  momento: MomentoDaVarredura
  /** Pasta do projeto e as dos repositórios dele: o que um contêiner ou processo precisa tocar para ser "da atividade". */
  pastasDoProjeto: string[]
  /** Onde moram as worktrees das fases (`<home>/worktrees`): só valem para processo. */
  pastasDeProcesso?: string[]
  /** Início da atividade (ISO). Sem ele (abertura), contêiner sem rótulo nunca é morto. */
  atividadeCriadaEm?: string
  /** Pastas da atividade onde morrem registros do preview (`preview.json`, `preview-processo.json`): os pids dele são protegidos. */
  pastaDaAtividade?: string
  /** Pasta do projeto para ler a ficha (`lerAmbientes`) e o `preview.json`; os repositórios entram em `pastasDoProjeto`. */
  projetoPasta?: string
  /** Só decide, não mata. */
  simular?: boolean
  /** Teto de tempo total da varredura. Padrão 20 s. */
  tetoMs?: number
  /** Quanto esperar o SIGTERM antes do SIGKILL. Padrão 3 s. */
  esperaTermMs?: number
  /** Tira o rótulo de lado: o que avisa em vez de matar para contêiner sem rótulo (só o teste usa para forçar a ficha). */
  imagensDaFicha?: string[]
  /** Substitui a leitura do preview.json para saber quais contêineres são do ambiente da atividade. */
  ehDoAmbiente?: (nome: string) => boolean
  emitir?: (evt: Record<string, unknown>) => void
  // ---- o que toca o sistema (injetável) ----
  docker?: ExecutorDeDockerDaVarredura
  processos?: () => Promise<ProcessoListado[]>
  sinalizar?: (pid: number, sinal: 'SIGTERM' | 'SIGKILL') => void
  vivo?: (pid: number) => boolean
  esperar?: (ms: number) => Promise<void>
  agora?: () => number
  plataforma?: string
  pidDaPonte?: number
  /** Pids do preview da atividade a proteger (sem isto, lidos de `preview.json`/`preview-processo.json` da `pastaDaAtividade`). */
  pidsDoPreview?: number[]
}

const MINIMO_DE_IDADE_DO_PROCESSO_SEG = 120
const TETO_PADRAO_MS = 20_000
const ESPERA_TERM_PADRAO_MS = 3_000
const MAXIMO_LISTADO_NO_AVISO = 6

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// Peças puras
// ---------------------------------------------------------------------------------------------------------------------------------------------------------

/** "13 h 02 min", "5 min", "40 s". */
export function textoDaIdade(seg: number): string {
  const s = Math.max(0, Math.round(seg))
  if (s < 60) return `${s} s`
  const min = Math.floor(s / 60)
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  return `${h} h ${String(min % 60).padStart(2, '0')} min`
}

/** O caminho está dentro de (ou é) a pasta? Compara sem diferenciar `\` de `/` e sem barra no fim; no Windows (só os testes) ignora maiúsculas. */
export function dentroDaPasta(caminho: string, pasta: string): boolean {
  const norm = (c: string): string => {
    const t = c.replace(/\\/g, '/').replace(/\/+$/, '')
    return /^[a-z]:\//i.test(t) ? t.toLowerCase() : t
  }
  const c = norm(caminho)
  const p = norm(pasta)
  if (!p || p === '.') return false
  return c === p || c.startsWith(`${p}/`)
}

const OPCOES_DO_DOCKER_RUN_COM_VALOR = new Set([
  '-u', '--user', '-v', '--volume', '-w', '--workdir', '-e', '--env', '--name', '--network', '--net', '--entrypoint', '-p', '--publish', '--cidfile',
  '-l', '--label', '-m', '--memory', '--cpus', '--mount', '--env-file', '--add-host', '--platform', '--pull', '-h', '--hostname', '--group-add', '--tmpfs',
  '--shm-size', '--ulimit', '--cap-add', '--cap-drop', '--device', '--restart', '--log-driver', '--log-opt', '--label-file', '--cpuset-cpus', '--memory-swap',
  '--pid', '--ipc', '--uts', '--security-opt', '--dns', '--expose', '--volumes-from', '--storage-opt', '--runtime', '--gpus', '--stop-signal', '--stop-timeout',
  '--user-ns', '--userns', '--cgroupns', '--sysctl', '--link', '--health-cmd', '--health-interval', '--health-retries', '--health-timeout', '-a', '--attach'
])

function partirEmPalavras(texto: string): string[] {
  const palavras: string[] = []
  let atual = ''
  let aspa: '"' | "'" | null = null
  let temAlgo = false
  for (const ch of texto.replace(/\\\r?\n/g, ' ')) {
    if (aspa) {
      if (ch === aspa) aspa = null
      else atual += ch
    } else if (ch === '"' || ch === "'") {
      aspa = ch
      temAlgo = true
    } else if (/\s/.test(ch)) {
      if (atual || temAlgo) palavras.push(atual)
      atual = ''
      temAlgo = false
    } else atual += ch
  }
  if (atual || temAlgo) palavras.push(atual)
  return palavras
}

/**
 * As imagens dos `docker run … <imagem> …` de uma lista de comandos (a ficha: `comandosDeTeste` e `comandosDeVerificacao`). Aceita comando composto
 * (`cd x && docker run …`) e mais de um `docker run`. Imagem com `$` (variável de shell) fica de fora: não dá para saber qual é.
 */
export function imagensDosComandos(comandos: readonly string[]): string[] {
  const achadas = new Set<string>()
  for (const comando of comandos) {
    const p = partirEmPalavras(comando)
    for (let i = 0; i < p.length - 1; i++) {
      if (p[i] !== 'docker' || p[i + 1] !== 'run') continue
      let j = i + 2
      while (j < p.length) {
        const w = p[j]!
        if (/^(&&|\|\||;|\|)$/.test(w)) break
        if (w.startsWith('-')) {
          j += !w.includes('=') && OPCOES_DO_DOCKER_RUN_COM_VALOR.has(w) ? 2 : 1
          continue
        }
        if (!w.includes('$') && !w.includes('`')) achadas.add(w)
        break
      }
    }
  }
  return [...achadas]
}

/** Mesma imagem? `docker.io/` e `:latest` não contam. */
export function mesmaImagem(a: string, b: string): boolean {
  const n = (x: string): string => x.trim().replace(/^docker\.io\//, '').replace(/^library\//, '').replace(/:latest$/, '')
  return n(a) === n(b)
}

export type AcaoDaVarredura = 'mata' | 'avisa' | 'ignora'

export type ContextoDoConteiner = {
  momento: MomentoDaVarredura
  pastasDoProjeto: string[]
  atividadeCriadaEm: number | null
  imagensDaFicha: string[]
  ehDoAmbiente: (nome: string) => boolean
}

/** A regra de contêiner, pura. Ver o quadro no comentário de `varrerSobras`. */
export function decidirConteiner(c: ConteinerInspecionado, ctx: ContextoDoConteiner): { acao: AcaoDaVarredura; motivo: string } {
  if ('com.docker.compose.project' in c.rotulos) return { acao: 'ignora', motivo: 'serviço de compose' }
  const reinicio = (c.reinicio ?? '').trim()
  if (reinicio && reinicio !== 'no') return { acao: 'ignora', motivo: `política de reinício "${reinicio}"` }
  if (ctx.ehDoAmbiente(c.nome)) return { acao: 'ignora', motivo: 'contêiner do ambiente da atividade' }
  const monta = c.montagens.some((m) => ctx.pastasDoProjeto.some((p) => dentroDaPasta(m, p)))
  if (!monta) return { acao: 'ignora', motivo: 'não monta pasta do projeto' }
  if (c.rotulos[ROTULO_DA_PLATAFORMA] === VALOR_DO_ROTULO) return { acao: 'mata', motivo: 'contêiner da plataforma (rótulo) montando o projeto' }
  // Sem rótulo: é o teste que o dev rodou pelo Bash? Só na conclusão/cancelamento, só com a imagem da ficha e só se nasceu depois da atividade começar.
  if (ctx.momento !== 'abertura' && ctx.atividadeCriadaEm !== null && c.criadoEm !== null && c.criadoEm > ctx.atividadeCriadaEm && ctx.imagensDaFicha.some((i) => mesmaImagem(i, c.imagem))) {
    return { acao: 'mata', motivo: 'sem rótulo, mas com a imagem de teste da ficha, criado depois do início da atividade' }
  }
  return { acao: 'avisa', motivo: 'monta pasta do projeto e não é claramente da plataforma' }
}

/** Processos agente: a sessão que está trabalhando (o dev, o observador, o documentador). Árvore inteira protegida. */
const SESSAO_DE_AGENTE = /ponte-trabalho\.mjs/
/** Outra ponte ou o Claude Code (o da Arquiteta é filho desta ponte): protegido ele mesmo, mas o que ele lançou não. */
const PROGRAMA_DE_AGENTE = /ponte-[\w-]+\.mjs|claude-agent-sdk|@anthropic-ai\/claude|(^|[\\/ ])claude(\.exe)?( |$)|claude-code[\\/]cli\.js/
/** Só para AVISO (não descendente): shell interativo e afins são o Jean na VPS, não sobra. */
const INOFENSIVO = /^-?(ba|z|da|fi|k)?sh( |$)|^(\S*\/)?(tmux|screen|sshd|sudo|su|login|systemd)( |:|$)/

type Arvore = { filhos: Map<number, number[]>; porPid: Map<number, ProcessoListado> }

function montarArvore(lista: ProcessoListado[]): Arvore {
  const filhos = new Map<number, number[]>()
  const porPid = new Map<number, ProcessoListado>()
  for (const p of lista) {
    porPid.set(p.pid, p)
    filhos.set(p.ppid, [...(filhos.get(p.ppid) ?? []), p.pid])
  }
  return { filhos, porPid }
}

function descendentes(arv: Arvore, raiz: number): Set<number> {
  const fora = new Set<number>()
  const pilha = [...(arv.filhos.get(raiz) ?? [])]
  while (pilha.length) {
    const p = pilha.pop()!
    if (fora.has(p)) continue
    fora.add(p)
    pilha.push(...(arv.filhos.get(p) ?? []))
  }
  return fora
}

function ancestrais(arv: Arvore, pid: number): Set<number> {
  const fora = new Set<number>()
  let atual = arv.porPid.get(pid)?.ppid
  while (atual && atual > 0 && !fora.has(atual)) {
    fora.add(atual)
    atual = arv.porPid.get(atual)?.ppid
  }
  return fora
}

export type ContextoDosProcessos = {
  pastas: string[]
  pidDaPonte: number
  pidProprio: number
  pidsDoPreview: number[]
}

/**
 * A regra de processo, pura: de quem a varredura mata e de quem só avisa. `mata` = descendente da ponte, na pasta, com mais de 2 min, fora dos protegidos;
 * `avisa` = na pasta, com mais de 2 min e fora da ponte (e não é shell do Jean nem outro agente).
 */
export function decidirProcessos(lista: ProcessoListado[], ctx: ContextoDosProcessos): { mata: ProcessoListado[]; avisa: ProcessoListado[] } {
  const arv = montarArvore(lista)
  const filhosDaPonte = descendentes(arv, ctx.pidDaPonte)
  const protegidos = new Set<number>([ctx.pidDaPonte, ctx.pidProprio, ...ancestrais(arv, ctx.pidDaPonte), ...ancestrais(arv, ctx.pidProprio)])
  const protegerArvore = (raiz: number): void => {
    protegidos.add(raiz)
    for (const d of descendentes(arv, raiz)) protegidos.add(d)
    // quem está acima dele (o `sh` que o lançou) também não é sobra
    for (const a of ancestrais(arv, raiz)) protegidos.add(a)
  }
  for (const p of lista) {
    if (SESSAO_DE_AGENTE.test(p.comando) || ctx.pidsDoPreview.includes(p.pid)) protegerArvore(p.pid)
    else if (PROGRAMA_DE_AGENTE.test(p.comando)) {
      protegidos.add(p.pid)
      for (const a of ancestrais(arv, p.pid)) protegidos.add(a)
    }
  }
  const mata: ProcessoListado[] = []
  const avisa: ProcessoListado[] = []
  for (const p of lista) {
    if (protegidos.has(p.pid)) continue
    if (p.idadeSeg <= MINIMO_DE_IDADE_DO_PROCESSO_SEG) continue
    if (!p.cwd || !ctx.pastas.some((d) => dentroDaPasta(p.cwd!, d))) continue
    if (filhosDaPonte.has(p.pid)) mata.push(p)
    else if (!INOFENSIVO.test(p.comando.trim())) avisa.push(p)
  }
  return { mata, avisa }
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// O que toca o sistema (padrões)
// ---------------------------------------------------------------------------------------------------------------------------------------------------------

const dockerPadrao: ExecutorDeDockerDaVarredura = (args) =>
  new Promise((resolver) => {
    execFile('docker', args, { timeout: 15_000, windowsHide: true, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (!err) return resolver({ ok: true, saida: String(stdout) })
      const e = err as NodeJS.ErrnoException
      resolver({ ok: false, saida: String(stderr || e.message).trim().slice(0, 300), ...(e.code === 'ENOENT' ? { ausente: true } : {}) })
    })
  })

/** Linux: `/proc` inteiro, só dos processos do mesmo usuário. Em outro sistema, vazio. */
async function processosDoLinux(): Promise<ProcessoListado[]> {
  if (process.platform !== 'linux') return []
  const dono = typeof process.getuid === 'function' ? process.getuid() : null
  let uptime = 0
  try {
    uptime = Number(readFileSync('/proc/uptime', 'utf8').split(' ')[0])
  } catch {
    return []
  }
  const saida: ProcessoListado[] = []
  for (const nome of readdirSync('/proc')) {
    if (!/^\d+$/.test(nome)) continue
    const pid = Number(nome)
    try {
      if (dono !== null && statSync(`/proc/${pid}`).uid !== dono) continue
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
      const resto = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
      const ppid = Number(resto[1])
      // CLK_TCK é 100 em todo Linux comum; a margem de 2 min não depende da exatidão.
      const idadeSeg = uptime - Number(resto[19]) / 100
      const comando = readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0/g, ' ').trim()
      let cwd: string | null = null
      try {
        cwd = readlinkSync(`/proc/${pid}/cwd`)
      } catch {
        cwd = null
      }
      if (comando) saida.push({ pid, ppid, comando, idadeSeg, cwd })
    } catch {
      // o processo acabou de morrer: some da lista
    }
  }
  return saida
}

function estaVivoPadrao(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

function lerJson(caminho: string): unknown {
  try {
    return JSON.parse(readFileSync(caminho, 'utf8'))
  } catch {
    return null
  }
}

/** Os pids que o preview da atividade deixou nos registros dele (`preview.json`: `pid`; `preview-processo.json`: `pid` e `pids`). */
function pidsDoPreviewNaPasta(pasta: string): number[] {
  const fora: number[] = []
  for (const arquivo of ['preview.json', 'preview-processo.json']) {
    const j = lerJson(join(pasta, arquivo)) as { pid?: unknown; pids?: unknown } | null
    if (!j) continue
    if (typeof j.pid === 'number') fora.push(j.pid)
    if (Array.isArray(j.pids)) fora.push(...j.pids.filter((x): x is number => typeof x === 'number'))
  }
  return fora
}

/** As imagens de teste e de verificação da ficha do projeto e dos repositórios (ficha ausente ou ilegível = nada). */
function imagensDaFichaDe(pastas: string[]): string[] {
  const comandos: string[] = []
  for (const pasta of pastas) {
    try {
      for (const amb of Object.values(lerAmbientes(pasta))) comandos.push(...(amb.comandosDeTeste ?? []), ...(amb.comandosDeVerificacao ?? []))
    } catch {
      // sem ficha nesta pasta
    }
  }
  return imagensDosComandos(comandos)
}

/**
 * Como o módulo do ambiente nomeia os contêineres do preview: `conteineres.prefixos` e `conteineres.fixos` do `preview.json` (`<prefixo>-<pid>-<ts>` e a cópia
 * guardada, nome fixo), mais o `copia.json` da atividade e o `mikoshi-preview-` que o script padrão usa. Sem o `preview.json`, só o `mikoshi-preview-`.
 */
function ehDoAmbientePadrao(projetoPasta: string | undefined, pastaDaAtividade: string | undefined): (nome: string) => boolean {
  let prefixos: string[] = []
  let fixos: string[] = []
  try {
    const c = projetoPasta ? lerConfigPreview(projetoPasta)?.conteineres : undefined
    prefixos = (c?.prefixos ?? []).map((p) => p.replace(/-+$/, ''))
    fixos = c?.fixos ?? []
  } catch {
    // preview.json ruim: só o padrão
  }
  const copia = pastaDaAtividade ? (lerJson(join(pastaDaAtividade, 'preview-cache', 'copia.json')) as { container?: unknown } | null)?.container : undefined
  if (typeof copia === 'string') fixos = [...fixos, copia]
  return (nome) => nome.startsWith('mikoshi-preview') || fixos.includes(nome) || prefixos.some((p) => nome === p || nome.startsWith(`${p}-`))
}

/** O pedaço do `docker inspect` que a varredura lê. */
type InspecaoDoDocker = {
  Id?: string
  Name?: string
  Created?: string
  Config?: { Image?: string; Labels?: Record<string, string> | null }
  Mounts?: Array<{ Source?: string }>
  HostConfig?: { RestartPolicy?: { Name?: string } }
}

function lerInspecao(saida: string): ConteinerInspecionado | null {
  try {
    const j = (JSON.parse(saida) as Array<InspecaoDoDocker>)[0]
    if (!j) return null
    const criado = typeof j.Created === 'string' ? Date.parse(j.Created.replace(/(\.\d{3})\d+/, '$1')) : NaN
    return {
      id: String(j.Id ?? ''),
      nome: String(j.Name ?? '').replace(/^\//, ''),
      imagem: String(j.Config?.Image ?? ''),
      rotulos: j.Config?.Labels && typeof j.Config.Labels === 'object' ? j.Config.Labels : {},
      montagens: Array.isArray(j.Mounts) ? j.Mounts.map((m) => String(m.Source ?? '')).filter(Boolean) : [],
      criadoEm: Number.isNaN(criado) ? null : criado,
      reinicio: String(j.HostConfig?.RestartPolicy?.Name ?? '')
    }
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// A varredura
// ---------------------------------------------------------------------------------------------------------------------------------------------------------

/**
 * Quadro das regras (decididas aqui, uma vez):
 *
 * Contêiner em execução que...                                                                      -> ação
 *   tem `com.docker.compose.project`, política de reinício diferente de `no`, é do ambiente da
 *   atividade (nome do `preview.json`) ou não monta pasta do projeto                                 -> ignora (nunca toca)
 *   tem o rótulo `mikoshi.plataforma=1` e monta o projeto                                            -> mata
 *   sem rótulo, monta o projeto, criado depois do início da atividade, imagem da ficha (conclusão/cancelamento) -> mata
 *   qualquer outro que monte o projeto (inclusive sem rótulo na abertura)                            -> avisa
 * Processo do usuário com cwd no projeto/repositórios/worktrees e mais de 2 min que...
 *   descende da ponte e não é ela, o processo corrente, sessão de agente (`ponte-trabalho.mjs`, árvore inteira), Claude Code, preview -> SIGTERM, espera, SIGKILL
 *   não descende da ponte (e não é shell nem agente)                                                -> avisa
 *   fora das pastas ou com menos de 2 min                                                            -> ignora
 */
export async function varrerSobras(opcoes: OpcoesDaVarredura): Promise<ResultadoDaVarredura> {
  const inicio = (opcoes.agora ?? Date.now)()
  const simular = opcoes.simular === true
  const resultado: ResultadoDaVarredura = { momento: opcoes.momento, simulado: simular, mortos: [], mataria: [], avisados: [], erros: [], esgotouTempo: false, ms: 0 }
  const teto = opcoes.tetoMs ?? TETO_PADRAO_MS
  let relogio: NodeJS.Timeout | undefined
  let estourou = false
  const corrida = new Promise<void>((resolver) => {
    relogio = setTimeout(() => {
      estourou = true
      resolver()
    }, teto)
  })
  try {
    await Promise.race([corpo(opcoes, resultado, () => estourou), corrida])
  } catch (err) {
    resultado.erros.push(`varredura: ${String((err as Error)?.message ?? err)}`)
  } finally {
    if (relogio) clearTimeout(relogio)
  }
  if (estourou) resultado.esgotouTempo = true
  resultado.ms = (opcoes.agora ?? Date.now)() - inicio
  try {
    emitirRelato(opcoes, resultado)
  } catch {
    // o relato nunca derruba a atividade
  }
  return resultado
}

async function corpo(o: OpcoesDaVarredura, r: ResultadoDaVarredura, estourou: () => boolean): Promise<void> {
  const simular = o.simular === true
  // Cada parte falha sozinha: o erro de docker não impede a limpeza de processos.
  try {
    await varrerConteineres(o, r, estourou)
  } catch (err) {
    r.erros.push(`contêineres: ${String((err as Error)?.message ?? err)}`)
  }
  if (estourou()) return
  try {
    await varrerProcessos(o, r, estourou, simular)
  } catch (err) {
    r.erros.push(`processos: ${String((err as Error)?.message ?? err)}`)
  }
}

async function varrerConteineres(o: OpcoesDaVarredura, r: ResultadoDaVarredura, estourou: () => boolean): Promise<void> {
  const docker = o.docker ?? dockerPadrao
  const agora = (o.agora ?? Date.now)()
  const lista = await docker(['ps', '--no-trunc', '--format', '{{.ID}}'])
  // Sem docker nesta máquina (projeto que não usa) não há o que varrer: não é erro.
  if (!lista.ok) {
    if (!lista.ausente) r.erros.push(`docker ps: ${lista.saida}`)
    return
  }
  const ids = lista.saida.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (!ids.length) return
  const criada = o.atividadeCriadaEm ? Date.parse(o.atividadeCriadaEm) : NaN
  const ctx: ContextoDoConteiner = {
    momento: o.momento,
    pastasDoProjeto: o.pastasDoProjeto,
    atividadeCriadaEm: Number.isNaN(criada) ? null : criada,
    // A ficha só é lida quando pode valer (na abertura a regra do "criado depois" não existe).
    imagensDaFicha: o.momento === 'abertura' ? [] : (o.imagensDaFicha ?? imagensDaFichaDe(o.pastasDoProjeto)),
    ehDoAmbiente: o.ehDoAmbiente ?? ehDoAmbientePadrao(o.projetoPasta ?? o.pastasDoProjeto[0], o.pastaDaAtividade)
  }
  for (const id of ids) {
    if (estourou()) return
    // Um por vez: `docker inspect a b` com um id que acabou de sair devolve erro e perde os outros.
    const ins = await docker(['inspect', id])
    if (!ins.ok) {
      if (!/no such/i.test(ins.saida)) r.erros.push(`docker inspect ${id.slice(0, 12)}: ${ins.saida}`)
      continue
    }
    const c = lerInspecao(ins.saida)
    if (!c) {
      r.erros.push(`docker inspect ${id.slice(0, 12)}: saída que não consegui ler`)
      continue
    }
    const { acao, motivo } = decidirConteiner(c, ctx)
    if (acao === 'ignora') continue
    const item: ItemDaVarredura = { tipo: 'conteiner', nome: c.nome || c.id.slice(0, 12), imagem: c.imagem, idade: c.criadoEm === null ? 'idade desconhecida' : textoDaIdade((agora - c.criadoEm) / 1000), motivo }
    if (acao === 'avisa') {
      r.avisados.push(item)
      continue
    }
    if (o.simular) {
      r.mataria.push(item)
      continue
    }
    const k = await docker(['kill', c.id || id])
    // O contêiner pode ter saído sozinho entre o inspect e o kill (`--rm`): não é erro.
    if (k.ok || /no such|is not running/i.test(k.saida)) r.mortos.push(item)
    else r.erros.push(`docker kill ${item.nome}: ${k.saida}`)
  }
}

async function varrerProcessos(o: OpcoesDaVarredura, r: ResultadoDaVarredura, estourou: () => boolean, simular: boolean): Promise<void> {
  if ((o.plataforma ?? process.platform) !== 'linux') return
  const lista = await (o.processos ?? processosDoLinux)()
  if (!lista.length) return
  const pastas = [...o.pastasDoProjeto, ...(o.pastasDeProcesso ?? [])]
  const pidsDoPreview = o.pidsDoPreview ?? [...(o.pastaDaAtividade ? pidsDoPreviewNaPasta(o.pastaDaAtividade) : [])]
  const { mata, avisa } = decidirProcessos(lista, { pastas, pidDaPonte: o.pidDaPonte ?? process.pid, pidProprio: process.pid, pidsDoPreview })
  const item = (p: ProcessoListado, motivo: string): ItemDaVarredura => ({ tipo: 'processo', nome: p.comando.slice(0, 80), pid: p.pid, idade: textoDaIdade(p.idadeSeg), motivo })
  for (const p of avisa) r.avisados.push(item(p, 'processo na pasta do projeto que não é filho da ponte'))
  if (!mata.length) return
  if (simular) {
    for (const p of mata) r.mataria.push(item(p, 'filho da ponte parado na pasta do projeto'))
    return
  }
  const sinalizar = o.sinalizar ?? ((pid, sinal) => void process.kill(pid, sinal))
  const vivo = o.vivo ?? estaVivoPadrao
  const esperar = o.esperar ?? ((ms) => new Promise<void>((res) => setTimeout(res, ms)))
  for (const p of mata) {
    try {
      sinalizar(p.pid, 'SIGTERM')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ESRCH') r.erros.push(`SIGTERM ${p.pid}: ${String((err as Error).message)}`)
    }
  }
  await esperar(o.esperaTermMs ?? ESPERA_TERM_PADRAO_MS)
  for (const p of mata) {
    if (estourou()) return
    if (vivo(p.pid)) {
      try {
        sinalizar(p.pid, 'SIGKILL')
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ESRCH') r.erros.push(`SIGKILL ${p.pid}: ${String((err as Error).message)}`)
      }
    }
    r.mortos.push(item(p, 'filho da ponte parado na pasta do projeto'))
  }
}

function textoDosAvisados(itens: ItemDaVarredura[]): string {
  const partes = itens.slice(0, MAXIMO_LISTADO_NO_AVISO).map((i) => (i.tipo === 'conteiner' ? `contêiner ${i.nome} (${i.imagem ?? '?'}, ${i.idade})` : `processo ${i.pid} "${i.nome.slice(0, 50)}" (${i.idade})`))
  const mais = itens.length - partes.length
  return `${partes.join('; ')}${mais > 0 ? `; e mais ${mais}` : ''}`
}

function emitirRelato(o: OpcoesDaVarredura, r: ResultadoDaVarredura): void {
  if (!o.emitir) return
  const resumir = (itens: ItemDaVarredura[]): Record<string, unknown>[] => itens.map((i) => ({ tipo: i.tipo, nome: i.nome, ...(i.imagem ? { imagem: i.imagem } : {}), ...(i.pid ? { pid: i.pid } : {}), idade: i.idade }))
  o.emitir({
    event: 'varredura-de-sobras',
    momento: r.momento,
    ...(r.simulado ? { simulado: true, mataria: resumir(r.mataria) } : {}),
    mortos: resumir(r.mortos),
    avisados: resumir(r.avisados),
    ...(r.erros.length ? { erros: r.erros.map((e) => e.slice(0, 300)) } : {}),
    ...(r.esgotouTempo ? { esgotouTempo: true } : {}),
    ms: r.ms
  })
  if (r.erros.length) o.emitir({ event: 'varredura-de-sobras-erro', momento: r.momento, erros: r.erros.map((e) => e.slice(0, 300)) })
  if (r.avisados.length && !r.simulado) o.emitir({ event: 'aviso', tipo: 'sobras-na-maquina', texto: `Sobrou na máquina, não mexi: ${textoDosAvisados(r.avisados)}.` })
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// As chamadas da Arquiteta (uma linha cada em `arquiteta.ts`)
// ---------------------------------------------------------------------------------------------------------------------------------------------------------

export type ContextoDaPonte = {
  home: string
  projeto: { apelido: string; pasta: string; repositorios?: { pasta: string; somenteLeitura?: boolean }[] }
  emitir: (evt: Record<string, unknown>) => void
}

function pastasDoProjeto(p: ContextoDaPonte['projeto']): string[] {
  return [...new Set([p.pasta, ...(p.repositorios ?? []).map((r) => r.pasta)].filter(Boolean))]
}

/**
 * A varredura de um projeto, a partir do que a ponte sabe. `simular: true` só decide: é o que se chama na VPS para ver o que seria morto
 * (`const { varrerSobrasDoProjeto } = await import('./arquiteta.bundle.mjs')`). Nunca lança.
 */
export async function varrerSobrasDoProjeto(args: ContextoDaPonte & { momento: MomentoDaVarredura; atividade?: { pasta: string; criadaEm?: string }; simular?: boolean } & Partial<OpcoesDaVarredura>): Promise<ResultadoDaVarredura> {
  const { home, projeto, emitir, momento, atividade, ...resto } = args
  try {
    return await varrerSobras({
      momento,
      pastasDoProjeto: pastasDoProjeto(projeto),
      pastasDeProcesso: [join(home, 'worktrees')],
      projetoPasta: projeto.pasta,
      ...(atividade ? { pastaDaAtividade: atividade.pasta, ...(atividade.criadaEm ? { atividadeCriadaEm: atividade.criadaEm } : {}) } : {}),
      emitir,
      ...resto
    })
  } catch (err) {
    return { momento, simulado: false, mortos: [], mataria: [], avisados: [], erros: [String((err as Error)?.message ?? err)], esgotouTempo: false, ms: 0 }
  }
}

/** Conclusão ou cancelamento: depois da derrubada do ambiente, com a atividade ainda no lugar (a pasta dela ainda não foi para o backlog). */
export async function varrerSobrasDaAtividade(ponte: ContextoDaPonte, a: { pasta: string; criadaEm?: string }, momento: 'conclusao' | 'cancelamento', extra: Partial<OpcoesDaVarredura> = {}): Promise<void> {
  await varrerSobrasDoProjeto({ ...ponte, momento, atividade: a, ...extra })
}

/**
 * Abertura de uma atividade nova, ANTES de qualquer comando dela. Só roda sem atividade ativa no projeto (a `recebida` que a abertura assume ainda não
 * rodou nada): com outra atividade viva, um contêiner rotulado montando o projeto seria dela, não sobra.
 */
export async function varrerSobrasNaAbertura(ponte: ContextoDaPonte, ativa: { estado?: string } | null | undefined, extra: Partial<OpcoesDaVarredura> = {}): Promise<void> {
  if (ativa && ativa.estado !== 'recebida') return
  await varrerSobrasDoProjeto({ ...ponte, momento: 'abertura', ...extra })
}

