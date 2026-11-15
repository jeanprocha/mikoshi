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
import { spawn, execFileSync } from 'child_process'
import { closeSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'fs'
import { homedir, tmpdir } from 'os'
import { join, resolve } from 'path'
import { pastaIA } from './pastaIA'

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
  const env = bruto.env && typeof bruto.env === 'object' ? Object.fromEntries(Object.entries(bruto.env).filter((e): e is [string, string] => /^[A-Z][A-Z0-9_]*$/.test(e[0]) && typeof e[1] === 'string')) : {}
  return {
    comando: bruto.comando,
    ...(typeof bruto.repositorio === 'string' ? { repositorio: bruto.repositorio } : {}),
    ...(typeof bruto.ttlMin === 'number' ? { ttlMin: bruto.ttlMin } : {}),
    ...(Object.keys(env).length ? { env } : {}),
    ...(bruto.vpn === true ? { vpn: true } : {}),
    ...(repositoriosDoAmbiente.length ? { ambienteDaAtividade: { repositorios: repositoriosDoAmbiente } } : {}),
    ...(apiDoAmbiente && Object.keys(apiDoAmbiente).length ? { apiDoAmbiente } : {})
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

/**
 * Derruba o processo do preview e a árvore dele. No Linux o comando roda num
 * grupo próprio (`detached`), e o SIGTERM vai ao grupo: o script derruba o
 * contêiner e o build sozinho. Passado o prazo, SIGKILL — o que sobrar fica
 * registrado no log. No Windows (só nos testes) não há grupo: `taskkill /T`.
 */
async function matarArvore(pid: number, prazoMs: number, log?: string): Promise<void> {
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' })
    } catch {
      /* já tinha saído */
    }
    return
  }
  try {
    process.kill(-pid, 'SIGTERM')
  } catch {
    return
  }
  const fim = Date.now() + prazoMs
  while (Date.now() < fim) {
    try {
      process.kill(-pid, 0)
    } catch {
      return
    }
    await esperar(500)
  }
  try {
    process.kill(-pid, 'SIGKILL')
    if (log) writeFileSync(log, `\n[ponte] o preview não saiu em ${Math.round(prazoMs / 1000)} s depois do SIGTERM: SIGKILL no grupo — confira se sobrou contêiner\n`, { flag: 'a' })
  } catch {
    /* saiu no último instante */
  }
}

/** Derruba o preview desta atividade, se houver, e apaga o registro. */
export async function derrubarPreview(pastaAtividade: string, prazoMs = 90_000): Promise<boolean> {
  const p = lerPreviewVivo(pastaAtividade)
  if (!p) return false
  await matarArvore(p.pid, prazoMs, p.log)
  rmSync(join(pastaAtividade, ARQUIVO), { force: true })
  return true
}

/**
 * Derruba os previews que sobraram de outra sessão da ponte (um gate que ninguém
 * mais espera) — só os das atividades deste projeto, cuja pasta começa pelo
 * apelido. Um por projeto: subir outro também passa por aqui.
 */
export async function varrerPreviews(pastaAtividades: string, apelido: string, exceto?: string): Promise<string[]> {
  if (!existsSync(pastaAtividades)) return []
  const derrubados: string[] = []
  for (const nome of readdirSync(pastaAtividades)) {
    if (!nome.startsWith(`${apelido}-`)) continue
    // `exceto`: a pasta da atividade que vai subir o próprio preview — ela reinicia por conta dela (`subirPreviewDaArvore`).
    if (exceto && nome === exceto) continue
    if (await derrubarPreview(join(pastaAtividades, nome))) derrubados.push(nome)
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
}): Promise<{ ok: true; preview: PreviewVivo } | { ok: false; motivo: string }> {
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

  const fim = Date.now() + (args.prazoMs ?? 10 * 60_000)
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
        await matarArvore(pid, 30_000, log)
        return { ok: false, motivo: `a linha MIKOSHI-PREVIEW não é um JSON válido (${String(err)})` }
      }
    }
    if (saiu !== null || !vivo(pid)) {
      const fimDoLog = readFileSync(log, 'utf8').trim().split('\n').slice(-2).join(' · ')
      return { ok: false, motivo: `o comando saiu (código ${saiu ?? '?'}) antes de ficar pronto: ${fimDoLog.slice(0, 300)}` }
    }
    await esperar(500)
  }
  await matarArvore(pid, 30_000, log)
  return { ok: false, motivo: `não ficou pronto em ${Math.round((args.prazoMs ?? 600_000) / 60_000)} min` }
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
  fotografar?: (pasta: string) => FotoDaArvore
  subir?: typeof subirPreview
  /** Falso do teste: prepara o cache da atividade sem tocar em disco. */
  prepararCache?: typeof prepararCacheDaAtividade
}): Promise<ResultadoPreviewDaArvore> {
  const fotografar = args.fotografar ?? fotografarArvore
  const subir = args.subir ?? subirPreview
  const reiniciado = previewDePe(args.pastaAtividade) !== null
  try {
    // Reiniciar é derrubar e subir: dois processos do mesmo preview nunca convivem.
    await derrubarPreview(args.pastaAtividade)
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
      prazoMs: args.prazoMs ?? PRAZO_PREVIEW_DA_ARVORE_MS,
      envExtra,
      notaDoLog: `[ponte] preview sobre a árvore de trabalho${reiniciado ? ' (reinício)' : ''}:\n${origens.map((o) => `[ponte]   ${o}`).join('\n')}${notaDoCache}`
    })
    if (!r.ok) return { ok: false, motivo: r.motivo }
    return { ok: true, preview: r.preview, reiniciado, origens }
  } catch (err) {
    // Qualquer exceção no meio: o que tiver subido cai, e o registro some.
    await derrubarPreview(args.pastaAtividade).catch(() => {})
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
