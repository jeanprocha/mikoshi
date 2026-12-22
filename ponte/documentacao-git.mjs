/**
 * O GIT DA DOCUMENTAÇÃO (21/12/2026) — o histórico da base de conhecimento (`docs/.IA`) de cada repositório, num git SEPARADO.
 *
 * Por que separado: a `.IA` mora FORA do git do repositório (o cliente não aceita arquivo nosso no histórico dele), então nada
 * dizia quem mudou uma página, quando e por quê. Este git guarda isso em `<home>/documentacao-git/<apelido>/<repositório>.git`, com
 * `core.worktree` apontando para a pasta `.IA` do repositório. NUNCA nasce um `.git` dentro da `.IA`: agentes a varrem e a copiam,
 * e uma pasta `.git` ali seria lida como código, copiada para instâncias e cairia no diff de quem a visse. Por isso toda chamada
 * leva `--git-dir` e `--work-tree` explícitos, e o `info/exclude` fica de fora das partes locais (`environment/`, `state/`) e dos
 * backups (`*.bak*`) e temporários (`*.tmp`), que não são documento.
 *
 * Solto na VPS: só Node. Importar não faz nada.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

/** Quem assina os commits (sem assinatura criptográfica nem trailer de agente: o histórico é da documentação, não de uma sessão). */
export const IDENTIDADE = { nome: 'Mikoshi (documentação)', email: 'documentacao@mikoshi.local' }
/** O que o git da documentação ignora: as partes locais da `.IA`, os backups e os temporários (22/12/2026: um `ARMADILHAS.md.tmp` do escritor entrou no histórico). */
export const EXCLUDE = ['/environment/', '/state/', '*.bak*', '*.tmp']
/** Teto de cada chamada ao git: a `.IA` é pequena, e uma chamada que passa disso travou. */
const TETO_MS = 60_000

const pastaDosGits = (home, apelido) => join(home, 'documentacao-git', apelido)

/** Onde mora o git de um repositório. Só letras, números, `.`, `_` e `-` no nome: ele vira nome de pasta. */
export function pastaDoGit(home, apelido, repositorio) {
  const nome = String(repositorio ?? '')
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(nome) || nome.includes('..'))
    throw new Error(
      `nome de repositório inválido para o git da documentação: ${JSON.stringify(nome)}`
    )
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,60}$/.test(String(apelido ?? '')))
    throw new Error(`apelido inválido: ${JSON.stringify(apelido)}`)
  return join(pastaDosGits(home, apelido), `${nome}.git`)
}

/** `git --git-dir=... --work-tree=... <args>`. Lança com a primeira linha do erro; devolve a saída sem o fim de linha final. */
function git({ gitDir, pastaIA }, args, { entrada, ignorarSaida1 = false } = {}) {
  const base = [
    '-c',
    'core.quotepath=off',
    `--git-dir=${gitDir}`,
    ...(pastaIA ? [`--work-tree=${pastaIA}`] : [])
  ]
  try {
    const saida = execFileSync('git', [...base, ...args], {
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      input: entrada,
      timeout: TETO_MS,
      maxBuffer: 128 * 1024 * 1024,
      // Identidade por ambiente: nada da configuração do usuário da VPS entra no commit.
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_AUTHOR_NAME: IDENTIDADE.nome,
        GIT_AUTHOR_EMAIL: IDENTIDADE.email,
        GIT_COMMITTER_NAME: IDENTIDADE.nome,
        GIT_COMMITTER_EMAIL: IDENTIDADE.email
      }
    })
    return String(saida).replace(/\s+$/, '')
  } catch (err) {
    if (ignorarSaida1 && err?.status === 1 && typeof err.stdout === 'string')
      return err.stdout.replace(/\s+$/, '')
    const texto = String(err?.stderr || err?.stdout || err?.message || err)
      .trim()
      .split('\n')[0]
    throw new Error(`git ${args[0]}: ${texto}`.slice(0, 300))
  }
}

/**
 * Garante o git da documentação: cria quando falta (com `core.bare false`, `core.worktree` na `.IA`, o `info/exclude` e a identidade) e
 * corrige a configuração quando ela divergiu (a pasta `.IA` mudou de lugar, por exemplo). NÃO faz commit nenhum: o primeiro commit é de quem
 * chama. Devolve `{ gitDir, criou }`. Lança se não conseguir (quem chama decide se isso derruba o repositório da passada).
 */
export function garantir({ home, apelido, repositorio, pastaIA }) {
  if (!pastaIA || !existsSync(pastaIA)) throw new Error(`a pasta da .IA não existe: ${pastaIA}`)
  const pastaAbs = resolve(pastaIA)
  const gitDir = pastaDoGit(home, apelido, repositorio)
  let criou = false
  if (!existsSync(join(gitDir, 'HEAD'))) {
    mkdirSync(dirname(gitDir), { recursive: true })
    // `--bare` só para o git nascer sem pasta de trabalho (e sem `.git` em lugar nenhum); logo abaixo `core.bare` vira `false` e o `core.worktree` aponta para a `.IA`.
    execFileSync('git', ['init', '-q', '--bare', '--', gitDir], {
      stdio: 'pipe',
      timeout: TETO_MS,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
    })
    criou = true
  }
  const ctx = { gitDir, pastaIA: pastaAbs }
  git(ctx, ['config', 'core.bare', 'false'])
  git(ctx, ['config', 'core.worktree', pastaAbs])
  git(ctx, ['config', 'user.name', IDENTIDADE.nome])
  git(ctx, ['config', 'user.email', IDENTIDADE.email])
  git(ctx, ['config', 'commit.gpgsign', 'false'])
  // A branch do histórico é sempre `main`: o nome que o `init` escolhe depende da configuração da máquina.
  if (criou) git(ctx, ['symbolic-ref', 'HEAD', 'refs/heads/main'])
  mkdirSync(join(gitDir, 'info'), { recursive: true })
  const arquivoExclude = join(gitDir, 'info', 'exclude')
  const atual = existsSync(arquivoExclude) ? readFileSync(arquivoExclude, 'utf8') : ''
  const faltam = EXCLUDE.filter((l) => !atual.split('\n').includes(l))
  if (faltam.length)
    writeFileSync(
      arquivoExclude,
      `${atual}${atual && !atual.endsWith('\n') ? '\n' : ''}${faltam.join('\n')}\n`,
      'utf8'
    )
  // A `.IA` NUNCA tem `.git`: se alguém criou um, o histórico dela ficaria duplicado e agentes o varreriam como código.
  if (existsSync(join(pastaAbs, '.git')))
    throw new Error(`há um .git dentro de ${pastaAbs}: apague-o (o histórico fica em ${gitDir})`)
  return { gitDir, criou }
}

const contexto = ({ home, apelido, repositorio, pastaIA }) => ({
  gitDir: pastaDoGit(home, apelido, repositorio),
  pastaIA: resolve(pastaIA)
})

/** O HEAD do git da documentação, ou `null` se ainda não há commit. */
export function cabeca(args) {
  try {
    return git(contexto(args), ['rev-parse', '--verify', '-q', 'HEAD'])
  } catch {
    return null
  }
}

/**
 * Commita TUDO o que mudou na `.IA` (o `info/exclude` já deixa de fora o que não é documento). Devolve `{ commit, nada }`: o hash curto, ou
 * `{ commit: null, nada: true, motivo: 'nada a commitar' }` quando não há o que gravar. A mensagem tem a primeira linha e, se vier, o corpo.
 */
export function commitar({ home, apelido, repositorio, pastaIA, mensagem }) {
  const ctx = contexto({ home, apelido, repositorio, pastaIA })
  git(ctx, ['add', '-A'])
  const pendente = git(ctx, ['status', '--porcelain'])
  if (!pendente.trim()) return { commit: null, nada: true, motivo: 'nada a commitar' }
  git(ctx, ['commit', '-q', '--no-verify', '--no-gpg-sign', '-F', '-'], {
    entrada: `${String(mensagem ?? 'documentação').trim()}\n`
  })
  return { commit: git(ctx, ['rev-parse', '--short', 'HEAD']), nada: false }
}

/**
 * O que a documentação mudou desde `rev` (padrão: o último commit), em diff unificado, incluindo o que é novo. Marca os arquivos novos
 * no índice (`add -A`) para o `diff` os ver: o índice do git da documentação é só nosso. Texto vazio quando nada mudou. `arquivos` (relativos
 * à `.IA`) restringe o diff a eles: a vistoria confere um lote de cada vez e o conferente não deve reler o que o lote anterior já passou.
 */
export function diffDesde({ home, apelido, repositorio, pastaIA, rev = 'HEAD', arquivos }) {
  const ctx = contexto({ home, apelido, repositorio, pastaIA })
  git(ctx, ['add', '-A'])
  const caminhos = Array.isArray(arquivos)
    ? arquivos.map(String).filter((a) => a && !a.split('/').includes('..'))
    : null
  // Lista vazia pedida = nada a mostrar (sem caminhos o git devolveria o diff inteiro).
  if (caminhos && !caminhos.length) return ''
  const so = caminhos ? ['--', ...caminhos] : []
  // Sem nenhum commit o `diff --cached` já compara com a árvore vazia.
  if (!cabeca({ home, apelido, repositorio, pastaIA }))
    return git(ctx, ['diff', '--cached', '--no-color', ...so])
  return git(ctx, ['diff', '--cached', '--no-color', rev, ...so])
}

/** Os caminhos que mudaram desde o último commit (relativos à `.IA`), com `A` (novo), `M` (mudou) ou `D` (apagado). */
export function mudadosDesde({ home, apelido, repositorio, pastaIA }) {
  const ctx = contexto({ home, apelido, repositorio, pastaIA })
  git(ctx, ['add', '-A'])
  const saida = git(ctx, ['status', '--porcelain', '-uall'])
  return saida
    .split('\n')
    .filter(Boolean)
    .map((l) => ({ estado: l[0] === 'R' ? 'M' : l[0], caminho: l.slice(3).replace(/^.* -> /, '') }))
}

/**
 * Devolve `arquivos` (relativos à `.IA`) ao estado do último commit: o que existia volta ao conteúdo de lá; o que é novo (não está no
 * commit) é apagado. Sem commit ainda, tudo o que é listado é apagado. O que o `info/exclude` ignora (`environment/`, `state/`, `*.bak*`, `*.tmp`) NÃO é tocado. Devolve `{ restaurados, apagados, ignorados }`.
 */
export function restaurar({ home, apelido, repositorio, pastaIA, arquivos }) {
  const ctx = contexto({ home, apelido, repositorio, pastaIA })
  const restaurados = []
  const apagados = []
  const ignorados = []
  const temCommit = !!cabeca({ home, apelido, repositorio, pastaIA })
  for (const bruto of arquivos ?? []) {
    const rel = String(bruto ?? '')
      .replace(/\\/g, '/')
      .replace(/^\.\//, '')
    // Sem caminho que suba nem absoluto: o git da documentação nunca mexe fora da `.IA`.
    if (!rel || rel.startsWith('/') || rel.split('/').includes('..')) continue
    // O que o `info/exclude` deixa de fora (partes locais, backups, temporários) o git não conhece: apagar "o que é novo" aqui destruiria arquivo local.
    let ignorado = false
    try {
      git(ctx, ['check-ignore', '-q', '--', rel])
      ignorado = true
    } catch {
      /* saída 1 = não ignorado */
    }
    if (ignorado) {
      ignorados.push(rel)
      continue
    }
    const noCommit = temCommit && git(ctx, ['ls-tree', '--name-only', 'HEAD', '--', rel]) !== ''
    if (noCommit) {
      git(ctx, ['restore', '--source=HEAD', '--staged', '--worktree', '--', rel])
      restaurados.push(rel)
    } else {
      if (temCommit || existsSync(join(pastaIA, rel))) {
        try {
          git(ctx, ['rm', '-q', '--cached', '--ignore-unmatch', '--', rel])
        } catch {
          /* sem índice para esse caminho: só o arquivo sai */
        }
      }
      rmSync(join(pastaIA, rel), { force: true })
      apagados.push(rel)
    }
  }
  return { restaurados, apagados, ignorados }
}

/** O histórico (do mais novo ao mais antigo): `[{ commit, em, assunto }]`. */
export function historico({ home, apelido, repositorio, pastaIA, n = 20 }) {
  if (!cabeca({ home, apelido, repositorio, pastaIA })) return []
  const saida = git(contexto({ home, apelido, repositorio, pastaIA }), [
    'log',
    `-n${Math.max(1, n | 0)}`,
    '--format=%h%x09%aI%x09%s'
  ])
  return saida
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      const [commit, em, ...resto] = l.split('\t')
      return { commit, em, assunto: resto.join('\t') }
    })
}
