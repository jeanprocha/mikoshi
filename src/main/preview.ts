/**
 * O preview da atividade (docs/PLANO-PREVIEW-DA-ATIVIDADE.md): antes do pedido
 * de ok do merge, a ponte sobe o sistema buildado nas branches da atividade e
 * põe o link no cartão, para o Jean seguir o roteiro de teste. Quem sobe é a
 * ponte, nunca a sessão: o envelope não precisa liberar servidor nenhum.
 *
 * O projeto declara o comando em `<.IA>/environment/preview.json`
 * (`{ "repositorio": "Ctrle7Web", "comando": "npm run preview:atividade" }`).
 * O contrato do comando: lê `PREVIEW_BASE`, `PREVIEW_ORIGEM`, `PREVIEW_TTL_MIN`
 * e `PREVIEW_BRANCH_<REPO>`; imprime uma linha `MIKOSHI-PREVIEW {json}` quando
 * fica pronto e segue de pé até SIGTERM (ou o próprio prazo). O registro vivo é
 * o `preview.json` da pasta da atividade — a plataforma lê dele as rotas.
 */
import { spawn, execFile, execFileSync } from 'child_process'
import { closeSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'fs'
import { homedir, tmpdir } from 'os'
import { dirname, join, resolve } from 'path'
import { pastaIA } from './pastaIA'
import { recusaNaInstancia } from './instanciaDoExecutor'

/**
 * `env`: variáveis fixas do projeto para o comando (rodada 1 da rein-vendedores, 08/11: `PREVIEW_FONTE=ctrle` para o preview rodar
 * os dados reais e não a demonstração). Só texto; as do contrato (`PREVIEW_BASE`…) e as da ponte vêm depois e nunca são trocadas.
 *
 * `vpn`: o preview precisa da VPN do projeto (o modo ctrle da REIN alcança o Ctrl-e e o banco da homologação por ela). Com
 * `true`, a plataforma liga a VPN da atividade antes do comando (decisão do Jean, 09/11: os agentes ligam a VPN sozinhos e
 * ela cai no fim da atividade). Sem o campo, nada de VPN: a demonstração não precisa dela.
 */
export type ConfigPreview = {
  repositorio?: string
  comando: string
  ttlMin?: number
  env?: Record<string, string>
  vpn?: boolean
  /**
   * 15/11 (desenho "Ambiente por atividade", etapa 1): os repositórios que o ambiente cobre. Com o campo, a PLATAFORMA sobe o preview
   * na primeira fase de código que toca um deles, reinicia a cada fase ok e na entrega à QA, e derruba no fechamento — o projeto declara,
   * a plataforma monta e derruba, os agentes só usam. Ex.: `"ambienteDaAtividade": { "repositorios": ["Ctrle7Api", "Ctrle7Web"] }`.
   * Sem o campo, nada muda: o preview segue sob `subir_preview`, como antes.
   */
  ambienteDaAtividade?: { repositorios: string[] }
  /**
   * 15/11 (etapa 2, ensaio de API): onde a Api mora DENTRO do preview (`base`, a partir da raiz dele; padrão `api/v1`) e a rota do handoff que
   * abre a sessão (`handoff`, relativa à base; padrão `sessao/handoff`). O projeto declara; a plataforma só chama.
   */
  apiDoAmbiente?: { base?: string; handoff?: string }
  /**
   * 15/11 (Onda 0, rodada 5 da REIN): os prefixos dos contêineres que o comando do preview cria (`ctrle7-copia-`, `mikoshi-preview-`). O
   * script do projeto só registra a limpeza depois de subir a Api; um SIGTERM durante o dump da cópia do banco não desfaz nada e o contêiner
   * ficou 48 min de pé. A plataforma, ao derrubar, remove o contêiner `<prefixo><pid>-<timestamp>` cujo pid é do preview que ela matou
   * (ou de um processo que não existe mais). Nome sem pid no formato (como o da cópia guardada) nunca é tocado por aqui.
   */
  conteineres?: { prefixos: string[]; fixos?: string[] }
  /**
   * 28/11/2026 (rodada de teste do lab e atividade de 25/11): o ambiente lê de uma CÓPIA local do banco feita quando sobe, e o que a QA grava pela tela vai ao
   * sistema de origem, não à cópia: "gravar e recarregar" nunca aparecia, e duas rodadas foram reprovadas por isso. O projeto declara aqui as variáveis que,
   * somadas às de `env` numa subida, fazem o comando dele refazer a cópia (o nome e o valor são do projeto; a plataforma não conhece nenhum). Quem pede é
   * `subir_preview` com `copia_nova`, e vale só para aquela subida. Ex.: `"copiaDoBanco": { "envParaRefazer": { "LAB_COPIA_PRAZO_MIN": "0" } }`.
   * Sem o campo (ou com `envParaRefazer` vazio ou torto), o projeto não declara cópia e nada muda.
   */
  copiaDoBanco?: { envParaRefazer: Record<string, string> }
}

export type RotaDoPreview = { prefixo: string; porta?: number; pasta?: string }

export type PreviewVivo = {
  pid: number
  base: string
  url: string
  rotas: RotaDoPreview[]
  entrada?: string
  refs: Record<string, string>
  /** 15/11: repositório -> pasta da árvore de trabalho de onde o preview foi fotografado (só o preview por fase). Sem isto não dá para saber se ele envelheceu. */
  arvores?: Record<string, string>
  subiuEm: string
  ttlMin: number
  log: string
}

const ARQUIVO = 'preview.json'
const LOG = 'preview.log'
const MARCA = 'MIKOSHI-PREVIEW '
/** A origem que o navegador do Jean vê: a plataforma, pelo túnel. */
const ORIGEM_PADRAO = 'http://127.0.0.1:47840'
const TTL_PADRAO_MIN = 24 * 60

/** Forma aceita para prefixo e nome fixo de contêiner (a mesma para os dois). */
const FORMA_DO_NOME_DE_CONTEINER = /^[A-Za-z0-9][\w.-]{2,}$/

export function lerConfigPreview(pastaProjeto: string): ConfigPreview | null {
  const arquivo = join(pastaIA(pastaProjeto), 'environment', ARQUIVO)
  if (!existsSync(arquivo)) return null
  const bruto = JSON.parse(readFileSync(arquivo, 'utf8')) as Partial<ConfigPreview>
  if (typeof bruto.comando !== 'string' || !bruto.comando.trim()) throw new Error(`${arquivo}: falta "comando"`)
  const cobertos = (bruto as { ambienteDaAtividade?: { repositorios?: unknown } }).ambienteDaAtividade?.repositorios
  const repositoriosDoAmbiente = Array.isArray(cobertos) ? cobertos.filter((r): r is string => typeof r === 'string' && r.trim() !== '').map((r) => r.trim()) : []
  const apiBruta = (bruto as { apiDoAmbiente?: { base?: unknown; handoff?: unknown } }).apiDoAmbiente
  const limpa = (v: unknown): string | undefined => (typeof v === 'string' && /^[\w./-]+$/.test(v.trim()) ? v.trim().replace(/^\/+|\/+$/g, '') : undefined)
  const apiDoAmbiente = apiBruta && typeof apiBruta === 'object' ? { ...(limpa(apiBruta.base) ? { base: limpa(apiBruta.base)! } : {}), ...(limpa(apiBruta.handoff) ? { handoff: limpa(apiBruta.handoff)! } : {}) } : null
  const prefixosBrutos = (bruto as { conteineres?: { prefixos?: unknown } }).conteineres?.prefixos
  const fixosBrutos = (bruto as { conteineres?: { fixos?: unknown } }).conteineres?.fixos
  const fixos = Array.isArray(fixosBrutos) ? fixosBrutos.filter((p): p is string => typeof p === 'string' && FORMA_DO_NOME_DE_CONTEINER.test(p.trim())).map((p) => p.trim()) : []
  const prefixos = Array.isArray(prefixosBrutos) ? prefixosBrutos.filter((p): p is string => typeof p === 'string' && FORMA_DO_NOME_DE_CONTEINER.test(p.trim())).map((p) => p.trim()) : []
  const env = bruto.env && typeof bruto.env === 'object' ? Object.fromEntries(Object.entries(bruto.env).filter((e): e is [string, string] => /^[A-Z][A-Z0-9_]*$/.test(e[0]) && typeof e[1] === 'string')) : {}
  // Mesmo cuidado do `env`: nome de variável e valor de texto, e valor curto e sem quebra de linha (vai direto ao ambiente do processo do comando).
  const refazerBruto = (bruto as { copiaDoBanco?: { envParaRefazer?: unknown } }).copiaDoBanco?.envParaRefazer
  const envParaRefazer =
    refazerBruto && typeof refazerBruto === 'object' && !Array.isArray(refazerBruto)
      ? Object.fromEntries(Object.entries(refazerBruto).filter((e): e is [string, string] => /^[A-Z][A-Z0-9_]*$/.test(e[0]) && typeof e[1] === 'string' && e[1].length <= 200 && !/[\r\n\0]/.test(e[1])))
      : {}
  return {
    comando: bruto.comando,
    ...(typeof bruto.repositorio === 'string' ? { repositorio: bruto.repositorio } : {}),
    ...(typeof bruto.ttlMin === 'number' ? { ttlMin: bruto.ttlMin } : {}),
    ...(Object.keys(env).length ? { env } : {}),
    ...(bruto.vpn === true ? { vpn: true } : {}),
    ...(repositoriosDoAmbiente.length ? { ambienteDaAtividade: { repositorios: repositoriosDoAmbiente } } : {}),
    ...(apiDoAmbiente && Object.keys(apiDoAmbiente).length ? { apiDoAmbiente } : {}),
    ...(prefixos.length || fixos.length ? { conteineres: { prefixos, ...(fixos.length ? { fixos } : {}) } } : {}),
    ...(Object.keys(envParaRefazer).length ? { copiaDoBanco: { envParaRefazer } } : {})
  }
}

/** A raiz do preview de uma atividade como o navegador do Jean a vê (origem da plataforma + `/preview/<slug>/`). */
export function raizDoPreview(slug: string, origem?: string): string {
  return `${(origem ?? process.env.MIKOSHI_PREVIEW_ORIGEM ?? ORIGEM_PADRAO).replace(/\/$/, '')}/preview/${slug}/`
}

/**
 * O link do preview para o CARTÃO que o Jean abre pela web (rodada 2 da REIN, 15/11, item 4a): sem `MIKOSHI_PREVIEW_ORIGEM` a URL sai com a origem
 * local (127.0.0.1:47840), que não abre no navegador dele. Com a origem padrão o link vai relativo (`/preview/<slug>/...`), e o domínio público
 * da web o completa. As URLs que os agentes usam (`chamar_api`, navegador) continuam absolutas: quem chama esta função é só o texto do cartão.
 */
export function urlDoPreviewParaOCartao(url: string): string {
  return url.startsWith(`${ORIGEM_PADRAO}/`) ? url.slice(ORIGEM_PADRAO.length) : url
}

/** `PREVIEW_BRANCH_CTRLE7WEB` para o repositório `Ctrle7Web`. */
export function variavelDaBranch(repo: string): string {
  return `PREVIEW_BRANCH_${repo.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`
}

export function lerPreviewVivo(pastaAtividade: string): PreviewVivo | null {
  try {
    return JSON.parse(readFileSync(join(pastaAtividade, ARQUIVO), 'utf8')) as PreviewVivo
  } catch {
    return null
  }
}

function vivo(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms))

/** O grupo de processos do preview ainda tem alguém? No Windows (só nos testes) não há grupo: vale o próprio pid. */
function grupoVivo(pid: number): boolean {
  if (process.platform === 'win32') return vivo(pid)
  try {
    process.kill(-pid, 0)
    return true
  } catch {
    return false
  }
}

/**
 * Derruba o processo do preview e a árvore dele. No Linux o comando roda num
 * grupo próprio (`detached`), e o SIGTERM vai ao grupo: o script derruba o
 * contêiner e o build sozinho. Passado o prazo, SIGKILL — o que sobrar fica
 * registrado no log. No Windows (só nos testes) não há grupo: `taskkill /T`.
 * Devolve `true` quando o grupo não tem mais ninguém (15/11, Onda 0: quem chama
 * não pode dizer "derrubado" sem a conferência).
 */
async function matarArvore(pid: number, prazoMs: number, log?: string): Promise<boolean> {
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' })
    } catch {
      /* já tinha saído */
    }
    return !vivo(pid)
  }
  try {
    process.kill(-pid, 'SIGTERM')
  } catch {
    return true
  }
  const fim = Date.now() + prazoMs
  while (Date.now() < fim) {
    if (!grupoVivo(pid)) return true
    await esperar(500)
  }
  try {
    process.kill(-pid, 'SIGKILL')
    if (log) writeFileSync(log, `\n[ponte] o preview não saiu em ${Math.round(prazoMs / 1000)} s depois do SIGTERM: SIGKILL no grupo\n`, { flag: 'a' })
  } catch {
    /* saiu no último instante */
  }
  // O SIGKILL é assíncrono para o kernel: dá um instante para o grupo sumir antes de dizer que sobrou.
  for (let i = 0; i < 10 && grupoVivo(pid); i++) await esperar(200)
  return !grupoVivo(pid)
}

// ---------------------------------------------------------------------------
// A derrubada (15/11, Onda 0 do plano de performance do fluxo; rodada 5 da REIN)
//
// Um caminho só para derrubar o preview: o teto estourado na subida, o reinício, o merge, a conclusão, o cancelamento e o `fechar` da régua.
// O que a rodada 5 mostrou: (1) o pid só existia na memória da ponte e no `preview.json` DEPOIS de o ambiente ficar pronto — um ambiente
// "subindo" cuja ponte morreu não tinha quem matar; (2) o script do projeto só registra a limpeza depois de subir a Api, então um SIGTERM
// durante o dump deixou o contêiner da cópia 48 min de pé, e (3) o "derrubado" era dito sem conferir. Por isso: o pid (e os pids do grupo)
// vão para `preview-processo.json` NA HORA do spawn, e depois de matar o grupo a plataforma confere e remove os contêineres daquele preview.
// ---------------------------------------------------------------------------

const ARQUIVO_PROCESSO = 'preview-processo.json'

/** O processo do preview como a plataforma o conhece desde o spawn (o `preview.json` só nasce quando o ambiente fica pronto). */
export type ProcessoDoPreview = {
  /** O pid do comando (`sh -c`), líder do grupo de processos no Linux. */
  pid: number
  comando: string
  iniciadoEm: string
  /** Os pids do grupo vistos por último: o `preview.js` do projeto está entre eles, e o nome do contêiner traz o pid dele. */
  pids: number[]
  /** `conteineres.prefixos` do preview.json do projeto, para quem derruba sem ler a config (o `fechar` da régua, uma ponte nova). */
  prefixos?: string[]
  /** `conteineres.fixos` do preview.json: nomes exatos (a cópia guardada, de nome fixo no script do projeto). */
  fixos?: string[]
}

export function lerProcessoDoPreview(pastaAtividade: string): ProcessoDoPreview | null {
  try {
    const p = JSON.parse(readFileSync(join(pastaAtividade, ARQUIVO_PROCESSO), 'utf8')) as Partial<ProcessoDoPreview>
    if (!p || typeof p.pid !== 'number' || !Number.isInteger(p.pid) || p.pid <= 1) return null
    return {
      pid: p.pid,
      comando: typeof p.comando === 'string' ? p.comando : '',
      iniciadoEm: typeof p.iniciadoEm === 'string' ? p.iniciadoEm : '',
      pids: Array.isArray(p.pids) ? p.pids.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n > 1) : [],
      ...(Array.isArray(p.prefixos) ? { prefixos: p.prefixos.filter((x): x is string => typeof x === 'string') } : {}),
      ...(Array.isArray(p.fixos) ? { fixos: p.fixos.filter((x): x is string => typeof x === 'string') } : {})
    }
  } catch {
    return null
  }
}

function gravarProcessoDoPreview(pastaAtividade: string, p: ProcessoDoPreview): void {
  try {
    const alvo = join(pastaAtividade, ARQUIVO_PROCESSO)
    const tmp = `${alvo}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify(p, null, 2) + '\n', 'utf8')
    renameSync(tmp, alvo)
  } catch {
    // rastro: sem ele o preview sobe do mesmo jeito, só não dá para derrubá-lo sem a memória da ponte
  }
}

/** Os pids do grupo `pgid` (o líder e os filhos que herdaram o grupo). Sem `ps` (ou no Windows): só o próprio pid, se vivo. */
export function pidsDoGrupo(pgid: number): number[] {
  if (process.platform === 'win32') return vivo(pgid) ? [pgid] : []
  try {
    const saida = execFileSync('ps', ['-eo', 'pid=,pgid='], { encoding: 'utf8', timeout: 5_000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    const pids: number[] = []
    for (const linha of saida.split('\n')) {
      const [pid, grupo] = linha.trim().split(/\s+/).map(Number)
      if (pid && grupo === pgid) pids.push(pid)
    }
    return pids.length ? pids : vivo(pgid) ? [pgid] : []
  } catch {
    return vivo(pgid) ? [pgid] : []
  }
}

/**
 * O pid gravado ainda é o preview? Num Linux o pid é reaproveitado; a linha de comando do `sh -c` traz o comando que a plataforma lançou. Sem
 * `/proc` (ou sem comando gravado) não há como negar: vale.
 */
function pidConfere(pid: number, comando: string): boolean {
  if (!comando) return true
  try {
    const linha = readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0/g, ' ')
    return linha.includes(comando.slice(0, 120))
  } catch {
    return true
  }
}

export type ResultadoDeDocker = { ok: boolean; saida: string; /** o executável `docker` não existe nesta máquina */ ausente?: boolean }
/** Executa `docker <args>`. Injetável: a suíte liga um executor falso; nada de docker de verdade nos testes. */
export type ExecutorDeDocker = (args: string[]) => Promise<ResultadoDeDocker>

const dockerDeVerdade: ExecutorDeDocker = (args) =>
  new Promise((ok) => {
    execFile('docker', args, { timeout: 60_000, windowsHide: true, encoding: 'utf8' }, (err, stdout, stderr) => {
      if (!err) return ok({ ok: true, saida: String(stdout) })
      const e = err as NodeJS.ErrnoException
      ok({ ok: false, saida: String(stderr || e.message).trim().slice(0, 200), ...(e.code === 'ENOENT' ? { ausente: true } : {}) })
    })
  })

export type RelatoDaDerrubada = {
  /** Havia um preview registrado (pronto ou ainda subindo). Sem isto a derrubada só confere contêiner. */
  achou: boolean
  processos: { grupos: number[]; mortos: number[]; sobraram: number[] }
  conteineres: { removidos: string[]; parados: string[]; sobraram: string[] }
  /** Avisos que não são sobra desta atividade (cópia do banco compartilhada com outra atividade viva: não tocada). */
  notas: string[]
  /** O que não deu para fazer ou conferir (docker que não respondeu, pid que virou outro processo). */
  avisos: string[]
  /** Conferido: nada do preview ficou de pé. Só com `limpo` se pode dizer "derrubado". */
  limpo: boolean
  /** A frase para o log, o diário e o `fechar`: o que foi feito, ou o que sobrou. */
  resumo: string
}

export type OpcoesDaDerrubada = {
  prazoMs?: number
  /**
   * Derrubada de vez (merge, conclusão, cancelamento, `fechar`): a cópia guardada do banco também sai. Sem isto (reinício) ela fica parada, se
   * estiver completa, para o próximo preview reaproveitar sem refazer o dump.
   */
  final?: boolean
  docker?: ExecutorDeDocker
  /** Prefixos de contêiner quando não há processo gravado (a config do projeto). */
  prefixos?: string[]
  /** Nomes exatos de contêiner do preview (ver `conteineres.fixos`). Só valem com preview desta atividade achado (processo ou registro). */
  fixos?: string[]
  listarGrupo?: (pgid: number) => number[]
  vivo?: (pid: number) => boolean
}

type ContainerListado = { nome: string; rodando: boolean }

/** `copia.json` da pasta de cache própria da atividade: o contêiner da cópia guardada e se ela foi concluída. */
function lerCopiaDaAtividade(pastaAtividade: string): { container: string; completa: boolean; criadaEm: number } | null {
  try {
    const c = JSON.parse(readFileSync(join(pastaAtividade, PASTA_CACHE_DA_ATIVIDADE, 'copia.json'), 'utf8')) as { container?: unknown; completa?: unknown; criadaEm?: unknown }
    const criada = typeof c.criadaEm === 'string' ? Date.parse(c.criadaEm) : NaN
    return typeof c.container === 'string' && /^[\w.-]+$/.test(c.container) ? { container: c.container, completa: c.completa === true, criadaEm: Number.isNaN(criada) ? -Infinity : criada } : null
  } catch {
    return null
  }
}

type IrmaDaAtividade = { slug: string; copia: { container: string; criadaEm: number } | null; estado?: string }

/**
 * As outras atividades vivas (as pastas irmãs da pasta desta, em produção `~/atividades/*`): a cópia do banco e o estado do ambiente de cada uma.
 * Irmã com arquivo ausente ou JSON ruim conta como "sem ambiente". `null` = a pasta-mãe não pôde ser lida: na dúvida, nome fixo não se toca.
 */
function lerIrmas(pastaAtividade: string): IrmaDaAtividade[] | null {
  try {
    const mae = dirname(resolve(pastaAtividade))
    const eu = resolve(pastaAtividade)
    const irmas: IrmaDaAtividade[] = []
    for (const nome of readdirSync(mae)) {
      const pasta = join(mae, nome)
      if (resolve(pasta) === eu) continue
      let estado: string | undefined
      try {
        const e = JSON.parse(readFileSync(join(pasta, 'preview-ativo.json'), 'utf8')) as { estado?: unknown }
        if (typeof e.estado === 'string') estado = e.estado
      } catch {
        // sem ambiente
      }
      const copia = lerCopiaDaAtividade(pasta)
      if (estado === undefined && !copia) continue
      irmas.push({ slug: nome, copia: copia ? { container: copia.container, criadaEm: copia.criadaEm } : null, ...(estado ? { estado } : {}) })
    }
    return irmas
  } catch {
    return null
  }
}

/** `<prefixo>-<pid>-<timestamp>`: o nome que o script do projeto dá ao contêiner de uma subida só. */
const NOME_COM_PID = /^(.+)-(\d{2,10})-(\d{10,14})$/

async function limparConteineres(a: {
  pastaAtividade: string
  pids: Set<number>
  prefixos: readonly string[]
  fixos: readonly string[]
  /** A derrubada é de um preview desta atividade (matou o grupo ou tem o registro): só então um nome fixo pode ser removido sem o `copia.json`. */
  escopo: boolean
  /** Este preview ainda estava SUBINDO (sem `preview.json`): só então um nome fixo sem `copia.json` pode ser dele. De pé, ele usava cópia avulsa (pid no nome). */
  subindo: boolean
  final: boolean
  docker: ExecutorDeDocker
  vivo: (pid: number) => boolean
}): Promise<{ removidos: string[]; parados: string[]; sobraram: string[]; avisos: string[]; notas: string[] }> {
  const vazio = { removidos: [] as string[], parados: [] as string[], sobraram: [] as string[], avisos: [] as string[], notas: [] as string[] }
  const copia = lerCopiaDaAtividade(a.pastaAtividade)
  if (!a.pids.size && !copia && !a.prefixos.length && !(a.escopo && a.fixos.length)) return vazio
  const listar = async (): Promise<{ ok: true; itens: ContainerListado[] } | { ok: false; ausente: boolean; motivo: string }> => {
    const r = await a.docker(['ps', '-a', '--format', '{{.Names}}\t{{.State}}'])
    if (!r.ok) return { ok: false, ausente: !!r.ausente, motivo: r.saida }
    return {
      ok: true,
      itens: r.saida
        .split(/\r?\n/)
        .map((l) => l.trim().split('\t'))
        .filter((p) => p[0])
        .map((p) => ({ nome: p[0]!, rodando: p[1] === 'running' }))
    }
  }
  const antes = await listar()
  // Sem docker nesta máquina não há contêiner do preview a conferir (projeto que não usa); com docker que não responde, a conferência falhou e o relato diz.
  if (!antes.ok) return antes.ausente ? vazio : { ...vazio, avisos: [`não consegui conferir os contêineres (docker não respondeu: ${antes.motivo})`] }

  const remover = new Set<string>()
  const parar = new Set<string>()
  const notas: string[] = []
  // 15/11: o nome `ctrle7-copia-preview` é fixo na MÁQUINA, e o `copia.json` (por atividade) sempre o grava. A atividade B que sobe com a cache vazia
  // refaz o contêiner com o mesmo nome; o `copia.json` de A continua dizendo "completa" para ele. Derrubar A não pode parar nem remover a cópia de B.
  const irmas = lerIrmas(a.pastaAtividade)
  const naoMexo = (nome: string, quem: string): void => void notas.push(`cópia ${nome} compartilhada com ${quem}: não removida`)
  /** Ramo (b): esta atividade é a dona do nome? A `copia.json` mais nova entre as vivas, e nenhuma outra montando (pode ter acabado de recriá-lo). */
  const souDonaDe = (nome: string, minha: number): string | null => {
    if (!irmas) return 'uma pasta de atividades que não consegui ler'
    const montando = irmas.find((i) => i.estado === 'subindo' || i.estado === 'reiniciando')
    if (montando) return montando.slug
    const maisNova = irmas.find((i) => i.copia?.container === nome && !(minha > i.copia.criadaEm))
    return maisNova ? maisNova.slug : null
  }
  /** Ramo dos fixos sem `copia.json` desta atividade: só com nenhuma outra de pé, montando ou com cópia para o nome. */
  const livreDeOutras = (nome: string): string | null => {
    if (!irmas) return 'uma pasta de atividades que não consegui ler'
    const o = irmas.find((i) => i.estado === 'subindo' || i.estado === 'reiniciando' || i.estado === 'de-pe' || i.copia?.container === nome)
    return o ? o.slug : null
  }
  for (const c of antes.itens) {
    // (d) nome fixo declarado pelo projeto e o `copia.json` não o descreve (não existe, aponta para outro): o preview morreu entre o contêiner subir e
    // a marca `incompleta` (rodada 5; `api.js` sobe o MariaDB antes de `marcarIncompleta`). Sobra de um preview desta atividade: sai.
    if (a.escopo && a.fixos.includes(c.nome) && copia?.container !== c.nome) {
      const outra = a.subindo ? livreDeOutras(c.nome) : 'um preview que já estava de pé (usava cópia avulsa)'
      if (outra) notas.push(`cópia de nome fixo ${c.nome} compartilhada (${outra}), não removida`)
      else remover.add(c.nome)
      continue
    }
    // (b) a cópia guardada da atividade: nome fixo no script, e quem a descreve é o `copia.json` da pasta de cache dela.
    if (copia && c.nome === copia.container) {
      const outra = souDonaDe(c.nome, copia.criadaEm)
      if (outra) {
        naoMexo(c.nome, outra)
        continue
      }
      if (a.final || !copia.completa) remover.add(c.nome)
      else if (c.rodando) parar.add(c.nome)
      continue
    }
    const m = NOME_COM_PID.exec(c.nome)
    if (!m) continue
    const pid = Number(m[2])
    // (a) contêiner de uma subida só cujo pid é de um processo que a plataforma acabou de matar (ou anotou antes de matar).
    if (a.pids.has(pid)) {
      remover.add(c.nome)
      continue
    }
    // (c) o projeto declarou o prefixo e o pid do nome já não existe: sobra de um preview que morreu sem limpar.
    if (a.prefixos.some((p) => m[1] === p.replace(/-+$/, '')) && !a.vivo(pid)) remover.add(c.nome)
  }

  const saida = { ...vazio, notas }
  for (const nome of remover) {
    const r = await a.docker(['rm', '-f', '-v', nome])
    if (r.ok) saida.removidos.push(nome)
    else saida.avisos.push(`não consegui remover o contêiner ${nome}: ${r.saida}`)
  }
  for (const nome of parar) {
    const r = await a.docker(['stop', nome])
    if (r.ok) saida.parados.push(nome)
    else saida.avisos.push(`não consegui parar o contêiner ${nome}: ${r.saida}`)
  }
  // A conferência: lista de novo. O que o `rm` disse que fez só vale se o docker concorda.
  if (remover.size || parar.size) {
    const depois = await listar()
    if (!depois.ok) saida.avisos.push(`não consegui conferir os contêineres depois de remover (docker não respondeu: ${depois.motivo})`)
    else {
      for (const c of depois.itens) if (remover.has(c.nome) || (parar.has(c.nome) && c.rodando)) saida.sobraram.push(c.nome)
      saida.removidos = saida.removidos.filter((n) => !saida.sobraram.includes(n))
      saida.parados = saida.parados.filter((n) => !saida.sobraram.includes(n))
    }
  }
  return saida
}

function resumoDaDerrubada(r: Omit<RelatoDaDerrubada, 'resumo' | 'limpo'>, limpo: boolean): string {
  const lista = (xs: readonly (string | number)[]) => xs.join(', ')
  const feito: string[] = []
  if (r.processos.mortos.length) feito.push(`${r.processos.mortos.length} grupo(s) de processos parado(s) (${lista(r.processos.mortos)})`)
  if (r.conteineres.removidos.length) feito.push(`${r.conteineres.removidos.length} contêiner(es) removido(s) (${lista(r.conteineres.removidos)})`)
  if (r.conteineres.parados.length) feito.push(`cópia do banco parada (${lista(r.conteineres.parados)})`)
  const notas = r.notas.length ? ` (${r.notas.join('; ')})` : ''
  if (limpo) return (feito.length ? `ambiente derrubado e conferido: ${feito.join('; ')}` : r.achou ? 'ambiente derrubado e conferido (nada de pé)' : 'nada de pé para derrubar (conferido)') + notas
  const sobrou: string[] = []
  if (r.processos.sobraram.length) sobrou.push(`processo(s) ainda de pé (grupo ${lista(r.processos.sobraram)})`)
  if (r.conteineres.sobraram.length) sobrou.push(`contêiner(es) que não saíram (${lista(r.conteineres.sobraram)})`)
  if (r.avisos.length) sobrou.push(...r.avisos)
  return `ambiente NÃO foi derrubado por inteiro: ${sobrou.join('; ')}${feito.length ? ` — o que deu: ${feito.join('; ')}` : ''}`
}

/**
 * Derruba o preview desta atividade — o que está de pé e o que ainda está subindo — e confere o que sobrou. Nunca lança.
 * TERM no grupo, prazo, KILL; depois os contêineres daquele preview (ver `limparConteineres`); depois o registro some, mas só se nada sobrou:
 * com sobra, `preview-processo.json` fica para a próxima tentativa (o fechamento seguinte, o `fechar` da régua) saber quem matar.
 */
export async function derrubarPreview(pastaAtividade: string, opcoes: OpcoesDaDerrubada = {}): Promise<RelatoDaDerrubada> {
  const prazoMs = opcoes.prazoMs ?? 90_000
  const estaVivo = opcoes.vivo ?? vivo
  const listarGrupo = opcoes.listarGrupo ?? pidsDoGrupo
  const pronto = lerPreviewVivo(pastaAtividade)
  const proc = lerProcessoDoPreview(pastaAtividade)
  const avisos: string[] = []
  const grupos = [...new Set([proc?.pid, pronto?.pid].filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n > 1))]
  // Os pids do grupo são anotados ANTES de matar: o nome do contêiner traz o pid do `preview.js`, que some com o grupo.
  const pids = new Set<number>(proc?.pids ?? [])
  const mortos: number[] = []
  const sobraramGrupos: number[] = []
  for (const g of grupos) {
    pids.add(g)
    if (!grupoVivo(g)) continue
    for (const p of listarGrupo(g)) pids.add(p)
    // `preview.json` não guarda o comando: só se nega um pid de uma gravação nossa (`preview-processo.json`) que já virou outro processo.
    if (proc && g === proc.pid && !pidConfere(g, proc.comando)) {
      avisos.push(`o pid ${g} gravado já não é o preview (o sistema o reaproveitou): não o matei`)
      continue
    }
    const saiu = await matarArvore(g, prazoMs, pronto?.log ?? join(pastaAtividade, LOG))
    ;(saiu ? mortos : sobraramGrupos).push(g)
  }
  const prefixos = proc?.prefixos?.length ? proc.prefixos : (opcoes.prefixos ?? [])
  const fixos = proc?.fixos?.length ? proc.fixos : (opcoes.fixos ?? [])
  let conteineres: Awaited<ReturnType<typeof limparConteineres>>
  try {
    conteineres = await limparConteineres({ pastaAtividade, pids, prefixos, fixos, escopo: !!(pronto || proc), subindo: !!proc && !pronto, final: !!opcoes.final, docker: opcoes.docker ?? dockerDeVerdade, vivo: estaVivo })
  } catch (err) {
    conteineres = { removidos: [], parados: [], sobraram: [], notas: [], avisos: [`não consegui conferir os contêineres: ${String(err).slice(0, 160)}`] }
  }
  avisos.push(...conteineres.avisos)
  rmSync(join(pastaAtividade, ARQUIVO), { force: true })
  const limpo = !sobraramGrupos.length && !conteineres.sobraram.length && !avisos.length
  if (!sobraramGrupos.length) rmSync(join(pastaAtividade, ARQUIVO_PROCESSO), { force: true })
  const base = { achou: !!(pronto || proc), processos: { grupos, mortos, sobraram: sobraramGrupos }, conteineres: { removidos: conteineres.removidos, parados: conteineres.parados, sobraram: conteineres.sobraram }, notas: conteineres.notas, avisos }
  return { ...base, limpo, resumo: resumoDaDerrubada(base, limpo) }
}

/**
 * Derruba os previews que sobraram de outra sessão da ponte (um gate que ninguém
 * mais espera) — só os das atividades deste projeto, cuja pasta começa pelo
 * apelido. Um por projeto: subir outro também passa por aqui.
 */
export async function varrerPreviews(pastaAtividades: string, apelido: string, exceto?: string, daMinhaPista?: (nome: string) => boolean): Promise<string[]> {
  if (!existsSync(pastaAtividades)) return []
  const derrubados: string[] = []
  for (const nome of readdirSync(pastaAtividades)) {
    if (!nome.startsWith(`${apelido}-`)) continue
    // `daMinhaPista`: na VPS de projeto com executor, a pasta de uma atividade de instância é só o espelho dela — o `preview.json` ali
    // aponta pids de OUTRA máquina, e derrubá-los aqui mataria um processo qualquer da VPS. Ausente = todas, como sempre.
    if (daMinhaPista && !daMinhaPista(nome)) continue
    // `exceto`: a pasta da atividade que vai subir o próprio preview — ela reinicia por conta dela (`subirPreviewDaArvore`).
    if (exceto && nome === exceto) continue
    if ((await derrubarPreview(join(pastaAtividades, nome))).achou) derrubados.push(nome)
  }
  return derrubados
}

/**
 * Sobe o preview e espera a linha `MIKOSHI-PREVIEW`. Nunca lança: o merge não
 * depende do preview — se ele não sobe, o cartão diz o motivo em uma linha.
 */
export async function subirPreview(args: {
  config: ConfigPreview
  cwd: string
  pastaAtividade: string
  slug: string
  refs: Record<string, string>
  /** Repositório -> pasta fotografada (ver `PreviewVivo.arvores`). */
  arvores?: Record<string, string>
  origem?: string
  prazoMs?: number
  /** Variáveis a mais para o comando (ex.: `PREVIEW_MODO`). Vêm antes das do contrato, que nunca são trocadas por elas. */
  envExtra?: Record<string, string>
  /** Linhas a mais no começo do `preview.log` — de onde veio cada ref, para quem ler o log depois. */
  notaDoLog?: string
  /** De onde veio o teto (`primeira subida`, `reinício`): entra no log e no motivo de quem estoura. */
  rotuloDoTeto?: string
  /** Falso do teste: o `docker` que a derrubada (teto estourado, comando que morreu) usa para conferir os contêineres. */
  docker?: ExecutorDeDocker
}): Promise<{ ok: true; preview: PreviewVivo } | { ok: false; motivo: string }> {
  // Instância do executor (18/12): a URL que o preview devolve (porta local da VPS) não existe lá. Última guarda: quem chama já recusa antes.
  const naoRodaNaInstancia = recusaNaInstancia('o preview da atividade')
  if (naoRodaNaInstancia) return { ok: false, motivo: naoRodaNaInstancia }
  const origem = (args.origem ?? process.env.MIKOSHI_PREVIEW_ORIGEM ?? ORIGEM_PADRAO).replace(/\/$/, '')
  const base = `/preview/${args.slug}/`
  const ttlMin = args.config.ttlMin ?? TTL_PADRAO_MIN
  const log = join(args.pastaAtividade, LOG)
  writeFileSync(log, `[ponte] ${new Date().toISOString()} — ${args.config.comando} (em ${args.cwd})\n${args.notaDoLog ? `${args.notaDoLog.trimEnd()}\n` : ''}`, 'utf8')
  const fd = openSync(log, 'a')
  const env: NodeJS.ProcessEnv = { ...process.env, ...args.config.env, ...args.envExtra, PREVIEW_BASE: base, PREVIEW_ORIGEM: origem, PREVIEW_TTL_MIN: String(ttlMin) }
  for (const [repo, ref] of Object.entries(args.refs)) env[variavelDaBranch(repo)] = ref
  let saiu: number | null = null
  let filho: ReturnType<typeof spawn>
  try {
    filho = spawn(args.config.comando, { cwd: args.cwd, shell: true, detached: process.platform !== 'win32', stdio: ['ignore', fd, fd], env, windowsHide: true })
  } catch (err) {
    closeSync(fd)
    return { ok: false, motivo: `o comando não começou: ${String(err)}` }
  } finally {
    // O filho já herdou o descritor; a ponte não escreve mais nele.
    try {
      closeSync(fd)
    } catch {
      /* já fechado no catch */
    }
  }
  filho.on('exit', (codigo) => (saiu = codigo ?? -1))
  filho.on('error', () => (saiu = -1))
  filho.unref()
  const pid = filho.pid
  if (!pid) return { ok: false, motivo: 'o comando não começou (sem pid)' }
  // 15/11 (Onda 0): o pid vai para o disco NA HORA do spawn. Antes só o `preview.json` (que nasce com o ambiente pronto) o tinha; um ambiente
  // "subindo" cuja ponte morreu, ou um `fechar` de outro processo, não sabia quem matar (rodada 5 da REIN: `preview.js` e duas cópias do banco ficaram).
  const prazoMs = args.prazoMs ?? 10 * 60_000
  const prefixos = args.config.conteineres?.prefixos
  const fixos = args.config.conteineres?.fixos
  const processo: ProcessoDoPreview = { pid, comando: args.config.comando, iniciadoEm: new Date().toISOString(), pids: pidsDoGrupo(pid), ...(prefixos?.length ? { prefixos } : {}), ...(fixos?.length ? { fixos } : {}) }
  gravarProcessoDoPreview(args.pastaAtividade, processo)
  writeFileSync(log, `[ponte] teto da subida: ${Math.round(prazoMs / 60_000)} min${args.rotuloDoTeto ? ` (${args.rotuloDoTeto})` : ''}\n`, { flag: 'a' })
  let anotadoEm = Date.now()
  // Derrubada única (processo + contêineres do preview): o teto estourado, a linha inválida e o comando que morre no meio passam por aqui.
  const derrubarTudo = async (): Promise<string> => {
    const r = await derrubarPreview(args.pastaAtividade, { prazoMs: 30_000, ...(prefixos?.length ? { prefixos } : {}), ...(fixos?.length ? { fixos } : {}), ...(args.docker ? { docker: args.docker } : {}) })
    try {
      writeFileSync(log, `[ponte] ${r.resumo}\n`, { flag: 'a' })
    } catch {
      /* o log é rastro */
    }
    return r.limpo ? '' : ` — ${r.resumo}`
  }

  const fim = Date.now() + prazoMs
  while (Date.now() < fim) {
    const linha = readFileSync(log, 'utf8')
      .split('\n')
      .find((l) => l.startsWith(MARCA))
    if (linha) {
      try {
        const pronto = JSON.parse(linha.slice(MARCA.length)) as { rotas?: RotaDoPreview[]; entrada?: string }
        if (!Array.isArray(pronto.rotas) || !pronto.rotas.length) throw new Error('sem "rotas"')
        const preview: PreviewVivo = {
          pid,
          base,
          url: `${origem}${base}${pronto.entrada ?? ''}`,
          rotas: pronto.rotas,
          ...(pronto.entrada ? { entrada: pronto.entrada } : {}),
          refs: args.refs,
          ...(args.arvores && Object.keys(args.arvores).length ? { arvores: args.arvores } : {}),
          subiuEm: new Date().toISOString(),
          ttlMin,
          log
        }
        writeFileSync(join(args.pastaAtividade, ARQUIVO), JSON.stringify(preview, null, 2), 'utf8')
        return { ok: true, preview }
      } catch (err) {
        const sobra = await derrubarTudo()
        return { ok: false, motivo: `a linha MIKOSHI-PREVIEW não é um JSON válido (${String(err)})${sobra}` }
      }
    }
    if (saiu !== null || !vivo(pid)) {
      const fimDoLog = readFileSync(log, 'utf8').trim().split('\n').slice(-2).join(' · ')
      // O script pode ter morrido no meio do dump sem limpar o contêiner: a conferência roda também aqui.
      const sobra = await derrubarTudo()
      return { ok: false, motivo: `o comando saiu (código ${saiu ?? '?'}) antes de ficar pronto: ${fimDoLog.slice(0, 300)}${sobra}` }
    }
    // Os pids do grupo mudam durante a subida (o `preview.js` nasce depois do `sh`): de tempos em tempos vão de novo para o disco.
    if (Date.now() - anotadoEm > 10_000) {
      anotadoEm = Date.now()
      gravarProcessoDoPreview(args.pastaAtividade, { ...processo, pids: pidsDoGrupo(pid) })
    }
    await esperar(500)
  }
  const sobra = await derrubarTudo()
  return { ok: false, motivo: `não ficou pronto em ${Math.round(prazoMs / 60_000)} min (teto${args.rotuloDoTeto ? ` da ${args.rotuloDoTeto}` : ''})${sobra}` }
}

// ---------------------------------------------------------------------------
// Preview por fase (docs/REAVALIACAO-CAPACIDADES.md, item 2)
//
// Decisão do Jean (2026-10-25): o preview só subia no fim, perto do merge, e a
// tela da mudança nunca era vista durante as fases — os problemas de interface
// só apareciam no review ou depois do merge. Agora a Arquiteta sobe o preview
// quando quiser, SOBRE A ÁRVORE DE TRABALHO (inclusive o que a fase ainda não
// commitou), e prova a tela antes de fechar a fase.
// ---------------------------------------------------------------------------

/** Quanto a Arquiteta espera o preview subir numa chamada de ferramenta: menos que os 10 min do gate, que ninguém está esperando em tela. */
export const PRAZO_PREVIEW_DA_ARVORE_MS = 6 * 60_000
/**
 * 15/11 (Onda 0, item 0.2): a subida que traz o banco (a atividade ainda sem nenhum ambiente de pé) levou 332 s na rodada 3, 290 s na 4 e passou de
 * 360 s na 5, sempre encostada no teto de 6 min — e na 5 o estouro derrubou o pré-aquecimento. O reinício com a cópia reaproveitada leva ~35 s e fica com 6.
 */
export const PRAZO_PRIMEIRA_SUBIDA_MS = 12 * 60_000

/**
 * O teto de uma subida e o porquê dele, para o log. A primeira subida monta o banco do zero e leva o teto longo. 29/11 (rodada de teste 18 da REIN): a subida com
 * cópia nova também refaz o dump e a restauração do banco; com o teto de 6 min do reinício a primeira cópia nova da rodada passou raspando e a segunda estourou
 * ("não ficou pronto em 6 min"), com o ambiente ainda montando o banco. Ela passa a levar o mesmo teto da primeira.
 */
export function tetoDaSubida(args: { primeiraSubida?: boolean; copiaNova?: boolean }): { ms: number; rotulo: string } {
  if (args.primeiraSubida) return { ms: PRAZO_PRIMEIRA_SUBIDA_MS, rotulo: 'primeira subida da atividade, com o banco' }
  if (args.copiaNova) return { ms: PRAZO_PRIMEIRA_SUBIDA_MS, rotulo: 'reinício com a cópia do banco refeita' }
  return { ms: PRAZO_PREVIEW_DA_ARVORE_MS, rotulo: 'reinício' }
}

function gitDaArvore(pasta: string, args: string[], env: Record<string, string> = {}): { ok: boolean; saida: string } {
  try {
    const saida = execFileSync('git', args, { cwd: pasta, env: { ...process.env, ...env }, encoding: 'utf8', timeout: 120_000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: true, saida: saida.trim() }
  } catch (err) {
    const e = err as { stderr?: Buffer | string; message?: string }
    return { ok: false, saida: String(e.stderr || e.message || err).trim().slice(0, 300) }
  }
}

export type FotoDaArvore = { ok: true; sha: string; limpa: boolean; arquivos: number } | { ok: false; motivo: string }

/**
 * Fotografa a árvore de trabalho de um repositório num commit, SEM tocar no
 * que é do repositório: índice temporário (cópia do real, para o `add` ser
 * rápido), nenhum ref movido, nada na árvore. O commit nasce em cima do HEAD e
 * leva tudo o que o `.gitignore` deixa — arquivos novos incluídos. O preview
 * sai de um SHA porque é isso que o comando do projeto já sabe receber
 * (`PREVIEW_BRANCH_<REPO>` é "branch ou commit"). Árvore igual ao HEAD: o
 * próprio HEAD, sem objeto novo. O único rastro é o objeto em `.git/objects`,
 * que o `gc` leva depois de duas semanas.
 */
export function fotografarArvore(pasta: string): FotoDaArvore {
  const cabeca = gitDaArvore(pasta, ['rev-parse', '--verify', 'HEAD'])
  if (!cabeca.ok) return { ok: false, motivo: `sem commit em ${pasta}: ${cabeca.saida}` }
  let temporaria: string | null = null
  try {
    temporaria = mkdtempSync(join(tmpdir(), 'mikoshi-preview-indice-'))
    const indice = join(temporaria, 'index')
    const real = gitDaArvore(pasta, ['rev-parse', '--git-path', 'index'])
    if (real.ok && existsSync(resolve(pasta, real.saida))) copyFileSync(resolve(pasta, real.saida), indice)
    const env = { GIT_INDEX_FILE: indice }
    const adicionou = gitDaArvore(pasta, ['add', '-A'], env)
    if (!adicionou.ok) return { ok: false, motivo: `git add na cópia do índice falhou: ${adicionou.saida}` }
    const arvore = gitDaArvore(pasta, ['write-tree'], env)
    if (!arvore.ok) return { ok: false, motivo: `git write-tree falhou: ${arvore.saida}` }
    const daCabeca = gitDaArvore(pasta, ['rev-parse', 'HEAD^{tree}'])
    if (daCabeca.ok && daCabeca.saida === arvore.saida) return { ok: true, sha: cabeca.saida, limpa: true, arquivos: 0 }
    // Autor fixo: o commit é descartável e não pode depender do `user.name` do clone.
    const autor = { GIT_AUTHOR_NAME: 'Mikoshi', GIT_AUTHOR_EMAIL: 'mikoshi@localhost', GIT_COMMITTER_NAME: 'Mikoshi', GIT_COMMITTER_EMAIL: 'mikoshi@localhost' }
    const commit = gitDaArvore(pasta, ['commit-tree', arvore.saida, '-p', cabeca.saida, '-m', 'mikoshi: árvore de trabalho para o preview'], autor)
    if (!commit.ok) return { ok: false, motivo: `git commit-tree falhou: ${commit.saida}` }
    const mudados = gitDaArvore(pasta, ['diff', '--name-only', cabeca.saida, commit.saida])
    return { ok: true, sha: commit.saida, limpa: false, arquivos: mudados.ok ? mudados.saida.split('\n').filter(Boolean).length : 0 }
  } catch (err) {
    return { ok: false, motivo: `não consegui fotografar a árvore: ${String(err).slice(0, 200)}` }
  } finally {
    if (temporaria) rmSync(temporaria, { recursive: true, force: true })
  }
}

/** O preview registrado, só se o processo dele ainda estiver de pé. */
export function previewDePe(pastaAtividade: string): PreviewVivo | null {
  const p = lerPreviewVivo(pastaAtividade)
  return p && vivo(p.pid) ? p : null
}

/**
 * 15/11 (avaliação das rodadas de teste, defeito 5): a QA da rodada 2 testou às 08:51 num preview subido às 08:40, e a fase
 * que corrigiu o C8 saiu às 08:44 — viu o defeito antigo. O preview é uma fotografia da árvore de trabalho, e só `subir_preview`
 * a refaz. Aqui se compara a árvore de agora com a fotografia do preview (por ÁRVORE git, não por commit: a foto é um commit
 * novo a cada vez). Devolve os repositórios que mudaram desde então; vazio = em dia. Sem registro de pastas (preview do
 * merge, ou antigo) ou com git falhando: vazio — não travar a QA por dúvida.
 */
export function repositoriosDefasadosNoPreview(pastaAtividade: string, fotografar: (pasta: string) => FotoDaArvore = fotografarArvore): string[] {
  const p = previewDePe(pastaAtividade)
  if (!p?.arvores) return []
  const defasados: string[] = []
  for (const [nome, pasta] of Object.entries(p.arvores)) {
    const sha = p.refs?.[nome]
    if (!sha || !existsSync(pasta)) continue
    const foto = fotografar(pasta)
    if (!foto.ok) continue
    const daFoto = gitDaArvore(pasta, ['rev-parse', `${sha}^{tree}`])
    const deAgora = gitDaArvore(pasta, ['rev-parse', `${foto.sha}^{tree}`])
    if (daFoto.ok && deAgora.ok && daFoto.saida !== deAgora.saida) defasados.push(nome)
  }
  return defasados
}

/**
 * 15/11 (rodada 4 da REIN, item 6b): o preview de pé JÁ está sobre a árvore de trabalho de agora? Diferente de `repositoriosDefasadosNoPreview`
 * (que na dúvida diz "em dia" para não travar a QA), aqui a dúvida é "não": quem pergunta quer PULAR um reinício, e reiniciar de mais só custa
 * ~30 s. Verdadeiro só com o preview vivo, a pasta de cada repositório tocado conhecida e as árvores git iguais às da foto.
 */
export function previewEmDiaComAArvore(pastaAtividade: string, fotografar: (pasta: string) => FotoDaArvore = fotografarArvore): boolean {
  const p = previewDePe(pastaAtividade)
  if (!p?.arvores || !p.refs) return false
  const repos = Object.entries(p.arvores)
  if (!repos.length) return false
  for (const [nome, pasta] of repos) {
    const sha = p.refs[nome]
    if (!sha || !existsSync(pasta)) return false
    const foto = fotografar(pasta)
    if (!foto.ok) return false
    const daFoto = gitDaArvore(pasta, ['rev-parse', `${sha}^{tree}`])
    const deAgora = gitDaArvore(pasta, ['rev-parse', `${foto.sha}^{tree}`])
    if (!daFoto.ok || !deAgora.ok || daFoto.saida !== deAgora.saida) return false
  }
  return true
}

export type RepoParaOPreview =
  /** Repositório da atividade: o preview sai da árvore de trabalho dele, não da branch. */
  | { nome: string; pasta: string }
  /** Repositório que a atividade não tocou: vai na ref dele (a base), como no preview do merge. */
  | { nome: string; ref: string }

// ---------------------------------------------------------------------------
// Cache por atividade (desenho "Ambiente por atividade", etapa 3c, 15/11)
//
// O script da REIN guarda o build (`<cache>/build/`) e a cópia do banco (`copia.json`, `copia.segredo`) na MESMA pasta
// (`PREVIEW_CACHE_DIR`), e a cópia vale 60 min para todos. Para a QA criar dado à vontade, cada atividade precisa da sua cópia.
// Código da REIN só muda por atividade da Mikoshi, então a plataforma resolve pela variável que o script já aceita: uma pasta de cache
// por atividade, com `build` ligado por symlink ao build da pasta comum (a economia de ~30 s por subida fica). Sem a pasta comum ou sem
// symlink (Windows sem privilégio), o build vai a frio na primeira subida da atividade. O contêiner da cópia tem nome FIXO no script
// (`ctrle7-copia-preview`): pendência da REIN, ver o relatório da 3c.
// ---------------------------------------------------------------------------

const PASTA_CACHE_DA_ATIVIDADE = 'preview-cache'
/** A cópia do banco vale a atividade toda (o script padrão é 60 min); a atividade fechada leva a cópia junto. */
const PRAZO_DA_COPIA_DA_ATIVIDADE_MIN = '1440'

export type CacheDaAtividade = { dir: string; buildCompartilhado: boolean }

/** A pasta de cache comum: a do projeto (`env` do preview.json), a da plataforma, ou o padrão do script da REIN. */
function cacheComumDoPreview(config: ConfigPreview): string {
  return config.env?.PREVIEW_CACHE_DIR || process.env.PREVIEW_CACHE_DIR || join(homedir(), '.cache', 'ctrle7-preview')
}

/** Cria (se faltar) a pasta de cache da atividade e liga o `build` dela ao da pasta comum. Nunca lança. */
export function prepararCacheDaAtividade(pastaAtividade: string, config: ConfigPreview, ligar: (alvo: string, elo: string) => void = (alvo, elo) => symlinkSync(alvo, elo, 'dir')): CacheDaAtividade {
  const dir = join(pastaAtividade, PASTA_CACHE_DA_ATIVIDADE)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const elo = join(dir, 'build')
  const comum = join(cacheComumDoPreview(config), 'build')
  let ligado = false
  try {
    ligado = !!lstatSync(elo, { throwIfNoEntry: false })?.isSymbolicLink()
    if (!ligado && !existsSync(elo) && existsSync(comum)) {
      ligar(comum, elo)
      ligado = true
    }
  } catch {
    ligado = false
  }
  return { dir, buildCompartilhado: ligado }
}

/** Apaga o cache da atividade (a cópia do banco e o elo do build) quando o ambiente cai de vez. O build comum nunca é tocado: o elo sai antes. */
export function apagarCacheDaAtividade(pastaAtividade: string): boolean {
  const dir = join(pastaAtividade, PASTA_CACHE_DA_ATIVIDADE)
  if (!existsSync(dir)) return false
  try {
    const elo = join(dir, 'build')
    if (lstatSync(elo, { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync(elo)
  } catch {
    // o rmSync recursivo também não segue symlink
  }
  rmSync(dir, { recursive: true, force: true })
  return true
}

export type ResultadoPreviewDaArvore ={ ok: true; preview: PreviewVivo; reiniciado: boolean; origens: string[] } | { ok: false; motivo: string }

/** A recusa de `copia_nova` num projeto que não diz como se refaz a cópia do banco (sem isto a plataforma adivinharia uma variável). */
export const SEM_COPIA_DECLARADA = 'este projeto não declara como refazer a cópia do banco do ambiente (`copiaDoBanco` no preview.json); copia_nova não se aplica.'

/**
 * 29/11/2026 (rodada de teste 18): cinco subidas com cópia nova, de ~6 min cada, e só a última serviu à prova. A QA gravava, DEVOLVIA o dado original e só então a recusa
 * do veredito a mandava refazer a cópia, que saía sem o que ela ia ler; o techlead refazia a cópia entre as rodadas, antes de a QA seguinte (sessão nova) gravar de novo.
 * A ordem vai dita na ENTRADA de quem prova (`estado_da_atividade`), e não só na recusa, que chega tarde. Só em projeto que declara `copiaDoBanco`.
 */
export const ROTEIRO_DA_COPIA_PARA_A_QA =
  'CÓPIA DO BANCO: este ambiente LÊ de uma cópia do banco, e o que você grava (pela tela ou pela API) vai ao sistema de origem: uma leitura só mostra o gravado depois de refazer a cópia, e refazer leva minutos. ' +
  'Nos critérios de "gravar e ver depois", nesta ordem: 1) grave o que eles pedem, todos de uma vez, e deixe gravado; 2) chame subir_preview com copia_nova: true (uma cópia por rodada costuma bastar); 3) leia e prove; 4) só então devolva o dado original, o que não pede outra cópia. ' +
  'Devolver o original antes de refazer a cópia apaga o que você ia ler. O que a resposta da própria gravação já prova (o corpo de um PUT, a mensagem da tela) não precisa de cópia.'

/** O mesmo fato para o techlead, que volta depois de uma rodada sem prova: a cópia que ele refaz ali não serve à QA seguinte. */
export const COPIA_ENTRE_RODADAS_PARA_O_TECHLEAD =
  'CÓPIA DO BANCO: este ambiente lê de uma cópia do banco. Refazê-la entre as rodadas da QA (subir_preview com copia_nova) não resolve o que a QA gravou e não viu: a QA da rodada seguinte é uma sessão nova, grava de novo e refaz a cópia ela mesma, depois de gravar. Refazer leva minutos; só o faça se VOCÊ criou, no sistema de origem, massa que a QA precisa achar numa leitura.'

/** A recusa (uma vez por rodada) de `copia_nova` pedida fora da prova da QA numa atividade que tem QA. Repetida, a chamada sobe: criar massa no sistema de origem é o caso que vale. */
export const COPIA_NOVA_FORA_DA_PROVA =
  'copia_nova fora da prova da QA quase nunca adianta, e refazer a cópia leva minutos: o que a QA gravou e não viu não se resolve agora, porque a QA da próxima rodada é uma sessão nova, grava de novo e refaz a cópia ela mesma, depois de gravar. ' +
  'Só vale se você criou agora, no sistema de origem, massa que a QA precisa achar numa leitura: nesse caso repita a chamada, que na segunda vez ela sobe. Para só subir ou reiniciar o ambiente, chame sem copia_nova. Nada foi derrubado.'

/**
 * Sobe (ou reinicia) o preview da atividade sobre a árvore de trabalho dos
 * repositórios dela. Se a atividade já tem um preview de pé, ele cai antes —
 * a mesma base `/preview/<slug>/` serve o novo. Nunca lança: o resultado é
 * "de pé" ou "falhou: motivo", e o que subiu pela metade é derrubado (quem
 * não chegou a ficar pronto não deixa processo para trás). Os falsos
 * (`fotografar`, `subir`) existem para o teste não precisar de git de verdade
 * nem de comando de verdade.
 */
export async function subirPreviewDaArvore(args: {
  config: ConfigPreview
  cwd: string
  pastaAtividade: string
  slug: string
  repos: RepoParaOPreview[]
  origem?: string
  prazoMs?: number
  /** A atividade ainda não teve nenhum ambiente de pé (o banco vem do zero): teto de `PRAZO_PRIMEIRA_SUBIDA_MS` em vez dos 6 min do reinício. */
  primeiraSubida?: boolean
  /**
   * 28/11/2026: esta subida refaz a cópia do banco (`config.copiaDoBanco.envParaRefazer` por cima do `env`), UMA vez: quem chama de novo sem a opção volta ao normal.
   * Sem `copiaDoBanco` na configuração a subida é recusada, em vez de subir com a cópia velha e dizer que refez.
   */
  copiaNova?: boolean
  fotografar?: (pasta: string) => FotoDaArvore
  subir?: typeof subirPreview
  /** Falso do teste: prepara o cache da atividade sem tocar em disco. */
  prepararCache?: typeof prepararCacheDaAtividade
}): Promise<ResultadoPreviewDaArvore> {
  // Instância do executor: antes do `derrubarPreview` abaixo, que mexeria em processo e contêiner que não são desta máquina.
  const naoRodaNaInstancia = recusaNaInstancia('o preview da atividade')
  if (naoRodaNaInstancia) return { ok: false, motivo: naoRodaNaInstancia }
  const fotografar = args.fotografar ?? fotografarArvore
  const subir = args.subir ?? subirPreview
  const reiniciado = previewDePe(args.pastaAtividade) !== null
  if (args.copiaNova && !args.config.copiaDoBanco) return { ok: false, motivo: SEM_COPIA_DECLARADA }
  try {
    // Reiniciar é derrubar e subir: dois processos do mesmo preview nunca convivem.
    await derrubarPreview(args.pastaAtividade, args.config.conteineres ? { prefixos: args.config.conteineres.prefixos, ...(args.config.conteineres.fixos ? { fixos: args.config.conteineres.fixos } : {}) } : {})
    const refs: Record<string, string> = {}
    const origens: string[] = []
    const envExtra: Record<string, string> = { PREVIEW_MODO: 'arvore' }
    // 15/11 (3c): projeto com ambiente da atividade tem cache (cópia do banco) próprio; o `env` do preview.json só vale se já fixar o prazo.
    let notaDoCache = ''
    if (args.config.ambienteDaAtividade) {
      try {
        const cache = (args.prepararCache ?? prepararCacheDaAtividade)(args.pastaAtividade, args.config)
        envExtra.PREVIEW_CACHE_DIR = cache.dir
        if (!args.config.env?.PREVIEW_COPIA_PRAZO_MIN && !process.env.PREVIEW_COPIA_PRAZO_MIN) envExtra.PREVIEW_COPIA_PRAZO_MIN = PRAZO_DA_COPIA_DA_ATIVIDADE_MIN
        notaDoCache = `\n[ponte] cache do preview próprio da atividade (${cache.buildCompartilhado ? 'build compartilhado' : 'build a frio na primeira subida'})`
      } catch {
        // sem cache próprio o preview sobe como antes (cache comum)
      }
    }
    // Depois do prazo padrão de cima, de propósito: se o projeto refaz a cópia por essa mesma variável, o pedido vence o padrão da plataforma.
    if (args.copiaNova && args.config.copiaDoBanco) {
      Object.assign(envExtra, args.config.copiaDoBanco.envParaRefazer)
      notaDoCache += '\n[ponte] cópia do banco REFEITA nesta subida (pedido de copia_nova)'
    }
    const arvores: Record<string, string> = {}
    for (const r of args.repos) {
      if ('ref' in r) {
        refs[r.nome] = r.ref
        origens.push(`${r.nome} @ ${r.ref} (base; a atividade não tocou neste repositório)`)
        continue
      }
      const foto = fotografar(r.pasta)
      if (!foto.ok) return { ok: false, motivo: `${r.nome}: ${foto.motivo}` }
      refs[r.nome] = foto.sha
      arvores[r.nome] = r.pasta
      // Para o comando que preferir ler a pasta a ler o commit.
      envExtra[variavelDaBranch(r.nome).replace('PREVIEW_BRANCH_', 'PREVIEW_ARVORE_')] = r.pasta
      origens.push(`${r.nome} @ ${foto.sha.slice(0, 9)} (${foto.limpa ? 'árvore de trabalho igual ao HEAD' : `árvore de trabalho, ${foto.arquivos} arquivo(s) além do HEAD`})`)
    }
    const r = await subir({
      config: args.config,
      cwd: args.cwd,
      pastaAtividade: args.pastaAtividade,
      slug: args.slug,
      refs,
      arvores,
      ...(args.origem ? { origem: args.origem } : {}),
      // 29/11 (rodada de teste 18 da REIN): a subida com cópia nova refaz o dump e a restauração do banco, como a primeira. Com o teto de 6 min do reinício a
      // primeira cópia nova da rodada passou raspando e a segunda estourou ("não ficou pronto em 6 min"), com o ambiente ainda montando o banco.
      prazoMs: args.prazoMs ?? tetoDaSubida(args).ms,
      rotuloDoTeto: tetoDaSubida(args).rotulo,
      envExtra,
      notaDoLog: `[ponte] preview sobre a árvore de trabalho${reiniciado ? ' (reinício)' : ''}:\n${origens.map((o) => `[ponte]   ${o}`).join('\n')}${notaDoCache}`
    })
    if (!r.ok) return { ok: false, motivo: r.motivo }
    return { ok: true, preview: r.preview, reiniciado, origens }
  } catch (err) {
    // Qualquer exceção no meio: o que tiver subido cai, e o registro some.
    await derrubarPreview(args.pastaAtividade, args.config.conteineres ? { prefixos: args.config.conteineres.prefixos, ...(args.config.conteineres.fixos ? { fixos: args.config.conteineres.fixos } : {}) } : {}).catch(() => {})
    return { ok: false, motivo: `erro ao subir o preview: ${String(err).slice(0, 200)}` }
  }
}

const EXTENSOES_DE_TELA = /\.(vue|tsx|jsx|svelte|css|scss|sass|less|html|blade\.php)$/i
const PASTAS_DE_TELA = /(^|\/)(resources\/views|views|pages|components|layouts|screens|telas)\//i

/**
 * A fase mexe em interface? A régua mais simples que o código permite: a fase é
 * de código, o projeto declarou preview, e (a) a fase está no repositório do
 * preview.json (o do Web) ou (b) algum arquivo mudado da atividade parece de
 * tela. Sem preview declarado, nunca — a Arquiteta não pode subir o que o
 * projeto não sabe subir.
 */
export function faseTocaInterface(
  config: ConfigPreview | null,
  fase: { repositorio?: string; tipo?: string; documentacao?: boolean; so_comentario?: boolean },
  arquivosMudados: readonly string[] = []
): boolean {
  if (!config || fase.tipo === 'ambiente' || fase.documentacao || fase.so_comentario) return false
  if (config.repositorio && fase.repositorio === config.repositorio) return true
  return arquivosMudados.some((c) => {
    const limpo = c.replace(/\\/g, '/')
    return EXTENSOES_DE_TELA.test(limpo) || PASTAS_DE_TELA.test(limpo)
  })
}
