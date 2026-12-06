/**
 * A FICHA DE ACESSOS por projeto (G.22, docs/G22-INTEGRACOES-E-ACESSOS.md
 * §1/§2.5) — leitor e validador PUROS: nada aqui toca rede, nem token, nem
 * decide sozinho o que a arquiteta pode fazer além de calcular a LISTA.
 *
 * Onde a ficha mora (a VPS é a verdade, não o PC): `~/acessos/<apelido>/ACESSOS.md`,
 * fora do alcance do executor (piso do envelope — G.22 §2.5 item 6). Um
 * markdown livre para gente, com UM bloco ```json que é a política que a
 * máquina lê (§1.2).
 *
 * Este arquivo é reexportado por `arquiteta.ts` (ver o fim do arquivo) para
 * chegar ao bundle `arquiteta.bundle.mjs` sem precisar de uma entrada de
 * build própria — o mesmo truque que `estimarCustoUsd`/`PRECOS_USD_POR_MILHAO`
 * já usam.
 */

export type NivelIntegracao = 'nenhum' | 'leitura' | 'total'
export type TipoDeProjeto = 'pessoal' | 'trabalho'
export type ModoDeDeploy = 'jean' | 'autonomo'

export type IntegracaoGitHub = { nivel: NivelIntegracao }
export type IntegracaoComProjetos = { nivel: NivelIntegracao; projetos?: string[] }

/** A conta com que os commits do projeto saem: o `user.name` e o `user.email` do git. */
export type IdentidadeDeCommit = { nome: string; email: string }

export type PoliticaDeAcessos = {
  tipo: TipoDeProjeto
  conta: string
  integracoes: {
    github: IntegracaoGitHub
    vercel: IntegracaoComProjetos
    railway: IntegracaoComProjetos
  }
  deploy: ModoDeDeploy
  criar: boolean
  /**
   * 06/12 (DKT): a conta de commit que o projeto DECLARA (`git.identidade` do bloco json, o campo que a tela Git da mikoshi-web grava).
   * Na DKT todo commit tem de sair como a conta do cliente, e isso dependia só do `.git/config` de um clone, posto à mão: clone refeito
   * commitaria como `jean@<máquina>` sem erro. Com o campo, a plataforma acerta a identidade do clone ao criar a branch da atividade e
   * confere o autor de cada commit antes do cartão de merge (`recusaDeAutorNosCommitsDaAtividade`, src/main/arquiteta.ts).
   * Ausente = o projeto não declara, e nada é conferido.
   */
  identidadeDosCommits?: IdentidadeDeCommit
}

export type ResultadoInterpretacao =
  | { ok: true; politica: PoliticaDeAcessos; documento: string }
  | { ok: false; motivo: string }

const RE_APELIDO = /^[a-z0-9-]+$/
const RE_CONTA = /^[a-z0-9-]+$/
const NIVEIS: NivelIntegracao[] = ['nenhum', 'leitura', 'total']
const TIPOS: TipoDeProjeto[] = ['pessoal', 'trabalho']
const DEPLOYS: ModoDeDeploy[] = ['jean', 'autonomo']

/**
 * A conta de commit declarada em `git.identidade`, ou `undefined`. Valor torto é ignorado em vez de invalidar a ficha: a ficha inválida
 * tira do projeto as integrações e o cartão de merge, e isso é pior que uma conferência a menos (a tela já valida o que grava).
 */
export function identidadeDeclarada(git: unknown): IdentidadeDeCommit | undefined {
  if (typeof git !== 'object' || git === null || Array.isArray(git)) return undefined
  const i = (git as Record<string, unknown>).identidade
  if (typeof i !== 'object' || i === null || Array.isArray(i)) return undefined
  const { nome, email } = i as Record<string, unknown>
  if (typeof nome !== 'string' || typeof email !== 'string') return undefined
  const n = nome.trim()
  const e = email.trim()
  // As mesmas réguas da tela (mikoshi-web, servidor/gitprojeto.ts): nome até 80, e-mail com cara de e-mail, até 120.
  if (!n || n.length > 80 || e.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return undefined
  return { nome: n, email: e }
}

/** Acha o PRIMEIRO bloco ```json de um markdown — tolera CRLF. */
function acharBlocoJson(markdown: string): string | null {
  const normalizado = markdown.replace(/\r\n/g, '\n')
  const m = normalizado.match(/```json\s*\n([\s\S]*?)```/)
  return m ? m[1].trim() : null
}

function validarIntegracao(
  valor: unknown,
  nome: string,
  comProjetos: boolean
): { ok: true; v: IntegracaoComProjetos } | { ok: false; motivo: string } {
  if (valor === undefined || valor === null) return { ok: true, v: { nivel: 'nenhum' } }
  if (typeof valor !== 'object' || Array.isArray(valor)) {
    return { ok: false, motivo: `"integracoes.${nome}" deveria ser um objeto` }
  }
  const obj = valor as Record<string, unknown>
  const nivelBruto = obj.nivel
  const nivel: NivelIntegracao = nivelBruto === undefined ? 'nenhum' : (nivelBruto as NivelIntegracao)
  if (!NIVEIS.includes(nivel)) {
    return {
      ok: false,
      motivo: `"integracoes.${nome}.nivel" inválido: "${String(nivelBruto)}" — os valores aceitos são ${NIVEIS.join(', ')}`
    }
  }
  if (!comProjetos) return { ok: true, v: { nivel } }
  if (obj.projetos === undefined) return { ok: true, v: { nivel } }
  if (!Array.isArray(obj.projetos) || obj.projetos.some((p) => typeof p !== 'string')) {
    return { ok: false, motivo: `"integracoes.${nome}.projetos" deveria ser uma lista de strings` }
  }
  return { ok: true, v: { nivel, projetos: obj.projetos as string[] } }
}

/**
 * Acha o primeiro bloco ```json do markdown e valida a política — campo
 * desconhecido é ignorado, valor inválido devolve `ok:false` com o motivo em
 * PT-BR. `documento` é o markdown INTEIRO (vai literal no prompt da
 * arquiteta — G.22 §1.3).
 */
export function interpretarFicha(markdown: string): ResultadoInterpretacao {
  const bloco = acharBlocoJson(markdown)
  if (bloco === null) {
    return { ok: false, motivo: 'não encontrei um bloco ```json na ficha — a política precisa estar nele' }
  }

  let bruto: unknown
  try {
    bruto = JSON.parse(bloco)
  } catch (err) {
    return { ok: false, motivo: `o bloco json da ficha está quebrado: ${String((err as Error).message ?? err)}` }
  }
  if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) {
    return { ok: false, motivo: 'o bloco json da ficha deveria ser um objeto' }
  }
  const obj = bruto as Record<string, unknown>

  if (typeof obj.tipo !== 'string' || !TIPOS.includes(obj.tipo as TipoDeProjeto)) {
    return { ok: false, motivo: `"tipo" inválido: "${String(obj.tipo)}" — os valores aceitos são ${TIPOS.join(', ')}` }
  }
  if (typeof obj.conta !== 'string' || !RE_CONTA.test(obj.conta)) {
    return { ok: false, motivo: `"conta" inválida: "${String(obj.conta)}" — só letras minúsculas, dígitos e "-"` }
  }

  const integracoesBrutas = obj.integracoes
  if (integracoesBrutas !== undefined && (typeof integracoesBrutas !== 'object' || integracoesBrutas === null)) {
    return { ok: false, motivo: '"integracoes" deveria ser um objeto' }
  }
  const io = (integracoesBrutas ?? {}) as Record<string, unknown>

  const github = validarIntegracao(io.github, 'github', false)
  if (!github.ok) return github
  const vercel = validarIntegracao(io.vercel, 'vercel', true)
  if (!vercel.ok) return vercel
  const railway = validarIntegracao(io.railway, 'railway', true)
  if (!railway.ok) return railway

  let deploy: ModoDeDeploy = 'jean'
  if (obj.deploy !== undefined) {
    if (typeof obj.deploy !== 'string' || !DEPLOYS.includes(obj.deploy as ModoDeDeploy)) {
      return { ok: false, motivo: `"deploy" inválido: "${String(obj.deploy)}" — os valores aceitos são ${DEPLOYS.join(', ')}` }
    }
    deploy = obj.deploy as ModoDeDeploy
  }

  let criar = false
  if (obj.criar !== undefined) {
    if (typeof obj.criar !== 'boolean') {
      return { ok: false, motivo: `"criar" deveria ser um boolean, veio "${String(obj.criar)}"` }
    }
    criar = obj.criar
  }

  const politica: PoliticaDeAcessos = {
    tipo: obj.tipo as TipoDeProjeto,
    conta: obj.conta,
    integracoes: { github: { nivel: github.v.nivel }, vercel: vercel.v, railway: railway.v },
    deploy,
    criar
  }
  const identidade = identidadeDeclarada(obj.git)
  if (identidade) politica.identidadeDosCommits = identidade
  return { ok: true, politica, documento: markdown }
}

/**
 * `${home}/acessos/${apelido}/ACESSOS.md` — `null` quando o apelido não é
 * seguro para virar caminho (fora de `/^[a-z0-9-]+$/`, o que já barra `../`
 * e `/`) ou é `"geral"` (a consulta sem projeto, G.20 §7 — não existe ficha
 * para "geral").
 */
export function caminhoDaFicha(home: string, apelido: string): string | null {
  if (!RE_APELIDO.test(apelido) || apelido === 'geral') return null
  return `${home}/acessos/${apelido}/ACESSOS.md`
}

export type FsParaFicha = {
  existsSync: (caminho: string) => boolean
  readFileSync: (caminho: string, encoding: 'utf8') => string
}

export type EstadoDaFicha =
  | { estado: 'ausente' }
  | { estado: 'invalida'; motivo: string }
  | { estado: 'ok'; politica: PoliticaDeAcessos; documento: string }

/**
 * Lê e valida a ficha de um projeto. `fs` é injetável (teste seco, sem
 * disco de verdade) — produção usa `existsSync`/`readFileSync` do Node,
 * passados por quem chama (`ponte-arquiteta.mjs`), não importados aqui
 * (mantém este módulo livre de I/O até a hora de chamar).
 *
 * Apelido inválido/`"geral"` (`caminhoDaFicha` devolve `null`) é tratado
 * como "ausente" — não é um erro do Jean, é a consulta sem projeto.
 */
export function lerFicha(home: string, apelido: string, fs: FsParaFicha): EstadoDaFicha {
  const caminho = caminhoDaFicha(home, apelido)
  if (!caminho) return { estado: 'ausente' }
  if (!fs.existsSync(caminho)) return { estado: 'ausente' }
  let conteudo: string
  try {
    conteudo = fs.readFileSync(caminho, 'utf8')
  } catch (err) {
    return { estado: 'invalida', motivo: `não consegui ler ${caminho}: ${String(err)}` }
  }
  const r = interpretarFicha(conteudo)
  if (!r.ok) return { estado: 'invalida', motivo: r.motivo }
  return { estado: 'ok', politica: r.politica, documento: r.documento }
}

// --------------------------------------------------------------------------
// As listas EXPLÍCITAS por nível (G.22 §2.5 item 5) — `canUseTool` compara
// nome exato, nunca prefixo/wildcard.

const GITHUB_LEITURA = [
  'get_me', 'get_commit', 'get_file_contents', 'get_job_logs', 'get_label', 'get_latest_release',
  'get_release_by_tag', 'get_tag', 'get_team_members', 'get_teams', 'issue_read', 'list_branches',
  'list_commits', 'list_issue_fields', 'list_issue_types', 'list_issues', 'list_pull_requests',
  'list_releases', 'list_repository_collaborators', 'list_tags', 'pull_request_read', 'search_code',
  'search_commits', 'search_issues', 'search_pull_requests', 'search_repositories', 'actions_get',
  'actions_list'
]
const GITHUB_TOTAL_EXTRA = [
  'create_branch', 'create_pull_request', 'update_pull_request', 'update_pull_request_branch',
  'issue_write', 'add_issue_comment', 'add_comment_to_pending_review', 'add_reply_to_pull_request_comment',
  'pull_request_review_write', 'sub_issue_write', 'actions_run_trigger'
]
const GITHUB_AUTONOMO = ['merge_pull_request']
const GITHUB_CRIAR = ['create_repository', 'fork_repository']
const GITHUB_SEMPRE_NEGADAS = ['push_files', 'create_or_update_file', 'delete_file']
const GITHUB_UNIVERSO = [...GITHUB_LEITURA, ...GITHUB_TOTAL_EXTRA, ...GITHUB_AUTONOMO, ...GITHUB_CRIAR]

const RAILWAY_LEITURA = [
  'whoami', 'list_workspaces', 'list_projects', 'list_services', 'list_deployments', 'list_domains',
  'list_tcp_proxies', 'get_logs', 'get_service_config', 'get_tcp_proxy', 'domain_status',
  'environment_status', 'private_network_status', 'service_metrics', 'http_requests', 'http_error_rate',
  'http_response_time', 'docs_search', 'docs_fetch', 'search_templates'
]
const RAILWAY_TOTAL_EXTRA = [
  'set_variables', 'add_reference_variable', 'generate_domain', 'update_domain',
  'retry_domain_certificate', 'scale_service', 'update_service', 'update_volume', 'link_environment',
  'link_service', 'connect_service_source', 'create_environment', 'create_tcp_proxy',
  'private_network_update'
]
const RAILWAY_AUTONOMO = ['deploy']
const RAILWAY_CRIAR = ['create_project', 'create_service', 'create_bucket', 'create_volume', 'deploy_template']
const RAILWAY_SEMPRE_NEGADAS = [
  'remove_service', 'remove_volume', 'remove_bucket', 'remove_tcp_proxy', 'delete_domain',
  'disconnect_service_source', 'list_variables'
]
const RAILWAY_UNIVERSO = [...RAILWAY_LEITURA, ...RAILWAY_TOTAL_EXTRA, ...RAILWAY_AUTONOMO, ...RAILWAY_CRIAR]

const VERCEL_LEITURA = ['vercel_projetos', 'vercel_deploys', 'vercel_deploy_detalhe', 'vercel_env_nomes']
const VERCEL_TOTAL = ['vercel_env_definir', 'vercel_dominio_adicionar']
const VERCEL_AUTONOMO = ['vercel_redeploy', 'vercel_promover', 'vercel_rollback']
const VERCEL_CRIAR = ['vercel_criar_projeto']
const VERCEL_UNIVERSO = [...VERCEL_LEITURA, ...VERCEL_TOTAL, ...VERCEL_AUTONOMO, ...VERCEL_CRIAR]

/** Nível efetivo — modo consulta nunca passa de leitura, qualquer que seja a ficha (§2.5 item 5, "sempre"). */
function nivelEfetivo(nivel: NivelIntegracao, consulta: boolean): NivelIntegracao {
  if (nivel === 'nenhum') return 'nenhum'
  return consulta ? 'leitura' : nivel
}

/**
 * Projeto de trabalho com merge autônomo: o merge é o da plataforma, com o ok do Jean no cartão (`mergeComGate`, em arquiteta.ts).
 * Com a ficha assim, o merge por PR não é liberado nem descrito: seria um caminho para a base que não passa pelo cartão.
 */
export function mergePeloCartao(politica: Pick<PoliticaDeAcessos, 'tipo' | 'deploy'>): boolean {
  return politica.tipo === 'trabalho' && politica.deploy === 'autonomo'
}

function permitidasGitHub(nivel: NivelIntegracao, deploy: ModoDeDeploy, criar: boolean, tipo: TipoDeProjeto): Set<string> {
  const s = new Set<string>()
  if (nivel === 'nenhum') return s
  GITHUB_LEITURA.forEach((n) => s.add(n))
  if (nivel === 'total') {
    GITHUB_TOTAL_EXTRA.forEach((n) => s.add(n))
    if (deploy === 'autonomo' && !mergePeloCartao({ tipo, deploy })) GITHUB_AUTONOMO.forEach((n) => s.add(n))
    if (criar) GITHUB_CRIAR.forEach((n) => s.add(n))
  }
  return s
}

function permitidasRailway(nivel: NivelIntegracao, deploy: ModoDeDeploy, criar: boolean): Set<string> {
  const s = new Set<string>()
  if (nivel === 'nenhum') return s
  RAILWAY_LEITURA.forEach((n) => s.add(n))
  if (nivel === 'total') {
    RAILWAY_TOTAL_EXTRA.forEach((n) => s.add(n))
    if (deploy === 'autonomo') RAILWAY_AUTONOMO.forEach((n) => s.add(n))
    if (criar) RAILWAY_CRIAR.forEach((n) => s.add(n))
  }
  return s
}

function permitidasVercel(nivel: NivelIntegracao, deploy: ModoDeDeploy, criar: boolean): Set<string> {
  const s = new Set<string>()
  if (nivel === 'nenhum') return s
  VERCEL_LEITURA.forEach((n) => s.add(n))
  if (nivel === 'total') {
    VERCEL_TOTAL.forEach((n) => s.add(n))
    if (deploy === 'autonomo') VERCEL_AUTONOMO.forEach((n) => s.add(n))
    if (criar) VERCEL_CRIAR.forEach((n) => s.add(n))
  }
  return s
}

export type ServidorMcp = { command: string; args: string[] }

export type PlanoDeIntegracoes = {
  mcpServers: Record<string, ServidorMcp>
  /** Nomes com prefixo completo (`mcp__github__get_me`, `mcp__arquiteta__vercel_projetos`, …). */
  permitidas: string[]
  negadas: string[]
  /** Nomes CURTOS das ferramentas Vercel liberadas (sem prefixo). */
  ferramentasVercel: string[]
  publicarBranch: boolean
  blocoPrompt: string
}

export type OpcoesPlano = {
  politica: PoliticaDeAcessos
  /** O markdown INTEIRO da ficha (`EstadoDaFicha.documento`) — vai literal no `blocoPrompt` (G.22 §1.3). */
  documento: string
  /** `'consulta'` acha nível-teto leitura em tudo e nunca libera `publicar_branch`; qualquer outro valor é o ciclo normal. */
  modo?: string
  /** `~/mikoshi-ponte` — onde moram os wrappers `integracoes/mcp-github.sh`/`mcp-railway.sh`. */
  ponteDir: string
}

/**
 * Monta o plano de integrações desta sessão a partir da política da ficha —
 * pura, sem tocar disco/rede: só decide NOMES e listas (G.22 §2.5 item 5).
 */
export function planoDeIntegracoes(opts: OpcoesPlano): PlanoDeIntegracoes {
  const { politica } = opts
  const consulta = opts.modo === 'consulta'
  const { deploy, criar } = politica

  const mcpServers: Record<string, ServidorMcp> = {}
  const permitidas: string[] = []
  const negadas: string[] = []
  const ferramentasVercel: string[] = []

  // GitHub
  const ghNivel = nivelEfetivo(politica.integracoes.github.nivel, consulta)
  const ghPermitidas = permitidasGitHub(ghNivel, deploy, criar, politica.tipo)
  if (ghNivel !== 'nenhum') {
    mcpServers.github = {
      command: `${opts.ponteDir}/integracoes/mcp-github.sh`,
      args: [politica.conta, ...(ghNivel === 'leitura' ? ['leitura'] : [])]
    }
  }
  for (const n of GITHUB_UNIVERSO) {
    const nome = `mcp__github__${n}`
    if (ghPermitidas.has(n)) permitidas.push(nome)
    else negadas.push(nome)
  }
  for (const n of GITHUB_SEMPRE_NEGADAS) negadas.push(`mcp__github__${n}`)

  // Railway
  const rwNivel = nivelEfetivo(politica.integracoes.railway.nivel, consulta)
  const rwPermitidas = permitidasRailway(rwNivel, deploy, criar)
  if (rwNivel !== 'nenhum') {
    mcpServers.railway = { command: `${opts.ponteDir}/integracoes/mcp-railway.sh`, args: [politica.conta] }
  }
  for (const n of RAILWAY_UNIVERSO) {
    const nome = `mcp__railway__${n}`
    if (rwPermitidas.has(n)) permitidas.push(nome)
    else negadas.push(nome)
  }
  for (const n of RAILWAY_SEMPRE_NEGADAS) negadas.push(`mcp__railway__${n}`)

  // Vercel (ferramentas nossas, no servidor `arquiteta`)
  const vcNivel = nivelEfetivo(politica.integracoes.vercel.nivel, consulta)
  const vcPermitidas = permitidasVercel(vcNivel, deploy, criar)
  for (const n of VERCEL_UNIVERSO) {
    const nome = `mcp__arquiteta__${n}`
    if (vcPermitidas.has(n)) {
      permitidas.push(nome)
      ferramentasVercel.push(n)
    } else {
      negadas.push(nome)
    }
  }

  // `publicar_branch` — só ciclo normal (nunca consulta) com GitHub total.
  const publicarBranch = !consulta && ghNivel === 'total'
  if (publicarBranch) permitidas.push('mcp__arquiteta__publicar_branch')
  else negadas.push('mcp__arquiteta__publicar_branch')

  const blocoPrompt = montarBlocoPrompt(politica, opts.documento, opts.modo)

  return { mcpServers, permitidas, negadas, ferramentasVercel, publicarBranch, blocoPrompt }
}

function montarBlocoPrompt(politica: PoliticaDeAcessos, documento: string, modo: string | undefined): string {
  const regras = [
    politica.deploy === 'autonomo'
      ? 'Deploy e merge autônomos: o fluxo é revisar_mudanca aprovado → publicar_branch → create_pull_request → merge_pull_request → acompanhar o deploy pela Vercel (vercel_deploys/vercel_deploy_detalhe) e pela Railway (list_deployments/get_logs) até ficar verde → só então concluir_atividade. Se o deploy quebrar, leia o log e abra uma fase de correção — não conclua com produção vermelha.'
      : 'Deploy é sempre do Jean: publique a branch quando o ciclo permitir (publicar_branch) e pare — nunca chame merge_pull_request nem qualquer ferramenta de deploy.',
    'Apagar recurso (repositório, serviço, volume, domínio…) e comprar qualquer coisa: nunca autônomo — peça ao Jean por perguntar_ao_jean.',
    'Valor de segredo (token, senha, chave) nunca vai para texto — nem no seu raciocínio, nem no resultado de uma ferramenta.'
  ]
  // 02/12: no projeto de trabalho o texto do merge por PR mandaria a Arquiteta por um caminho que a ficha não libera.
  if (mergePeloCartao(politica)) {
    regras[0] =
      'Projeto de trabalho: o merge na base é feito pela plataforma, com o ok do Jean. Você não abre PR para mergear, não chama merge_pull_request e não empurra para a base: concluir_atividade publica a branch da atividade e abre o cartão de merge; com o ok dele a plataforma faz o merge por fast-forward. Se a base andou, traga-a para dentro da branch numa fase antes de concluir. Publicar em servidor só pelo que o ambiente declarar; fora disso é do Jean.'
  }
  const avisoConsulta = modo === 'consulta' ? '\n\n(modo consulta: só leitura, mesmo que a ficha libere mais.)' : ''
  return (
    `\n\n## ACESSOS DESTE PROJETO\n\n${documento.trim()}\n\n` +
    `${regras.join(' ')}${avisoConsulta}`
  )
}
