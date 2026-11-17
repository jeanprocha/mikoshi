/**
 * O MERGE DE ENSAIO (15/11, item 2.1 do plano de performance do fluxo, docs do plano: `plano-performance-do-fluxo.md`).
 *
 * A rodada de TESTE nunca mergeia, então dois caminhos nunca rodavam de verdade: a publicação da homologação DEPOIS do merge
 * (`publicarDepoisDoMerge`) e o documentador de depois do merge. No fim da rodada que chegou ao cartão do merge, este módulo faz os dois
 * rodarem sobre CÓPIAS locais mergeadas, sem tocar em nada do cliente:
 *   1. um clone local de cada repositório com branch, na base (no commit em que o clone do projeto a tem) + a branch da atividade
 *      mergeada (fast-forward, senão `--no-ff`). Nada de push: o `pushurl` da cópia é inválido de propósito;
 *   2. a publicação (`publicarDepoisDoMerge`, com dependências de ENSAIO) contra uma HOMOLOGAÇÃO FALSA, uma pasta da própria máquina:
 *      o `build` roda de verdade na cópia, o `enviar` copia para dentro da falsa, `mv`/`cp`/`test`/`ls`/`mkdir` com caminho absoluto rodam
 *      reescritos para dentro da falsa, e tudo o que precisa do servidor (`php artisan`, reload, url) fica "simulado" com o motivo;
 *   3. o documentador em modo ensaio (`aoConcluir({ ensaio })`, de `ponte/documentador.mjs`, que é de outra sessão): só chamado e esperado;
 *   4. a limpeza das cópias e da falsa, e o relatório (`ensaio.json` + `ENSAIO.md`) na pasta da atividade e na da régua.
 *
 * Regras duras: NUNCA abre SSH, NUNCA escreve fora da raiz do ensaio (todo caminho é conferido antes), NUNCA derruba o fim da rodada
 * (qualquer erro vira linha do relatório e evento), teto total de 20 min. Tudo é injetável (`git` de verdade, `documentador` falso)
 * para o teste seco (`scripts/testar-merge-de-ensaio.mjs`). Quem orquestra é `fimDaRodada` (`ponte/ponte-arquiteta.mjs`).
 */
import { spawn, spawnSync } from 'child_process'
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, rmdirSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'path'
import { liberarConteiner, prepararComandoComCidfile } from './conteinerDoComando'
import { planoDePublicarDepoisDoMerge, publicarDepoisDoMerge, type FichaDaPublicacaoPosMerge, type PlanoDaPublicacaoPosMerge, type PublicacaoDaHomologacao, type RepositorioMergeado } from './ambienteDaAtividade'

/** O marcador que diz "esta pasta é de um ensaio da Mikoshi": sem ele nada é apagado (guarda de 15/11 contra o `rmSync` da limpeza atingir outra coisa). */
export const MARCADOR_DO_ENSAIO = '.ensaio-da-mikoshi'
export const TETO_TOTAL_DO_ENSAIO_MS = 20 * 60_000
export const TETO_DO_DOCUMENTADOR_NO_ENSAIO_MS = 10 * 60_000
export const TETO_DE_UM_PASSO_MS = 5 * 60_000

export type RepoParaEnsaio = { nome: string; pasta: string; branch: string; base: string | null | undefined }
export type EstadoDoPasso = 'rodou' | 'simulado' | 'falhou'
export type PassoDoEnsaio = {
  grupo: 'publicar' | 'voltar'
  n: number
  tipo: 'build' | 'enviar' | 'comando'
  descricao: string
  estado: EstadoDoPasso
  motivo?: string
  ms: number
  /** 16/11 (rodada 8, item 6): só no `build` — a cauda da saída (últimas ~12 linhas, até 1200 caracteres): "rodou em 3,6 s" sem ela não provava nada. */
  saida?: string
  /** 16/11 (rodada 8, item 6): só no `enviar` — quantos arquivos e bytes foram copiados para a falsa. */
  enviados?: { arquivos: number; bytes: number }
}
export type ConferenciaDoEnsaio = { n: number; descricao: string; estado: EstadoDoPasso; motivo?: string; ms: number }
export type MergeadoDoEnsaio = { nome: string; base: string | null; branch: string; sha: string | null; ok: boolean; modo?: 'fast-forward' | 'merge'; motivo?: string; ms: number }
export type PublicacaoDoEnsaio = {
  ambiente: string
  /** `true`: a ficha não declara `aposMerge` (ou nada alcança o ambiente) — não é falha. */
  semPlano: boolean
  ok: boolean | null
  passos: PassoDoEnsaio[]
  conferencias: ConferenciaDoEnsaio[]
  rodaram: number
  simulados: number
  falharam: number
  boletim: string
  anotacoes: string[]
  motivo?: string
  ms: number
}
export type RetornoDoDocumentador = { ensaio?: boolean; slug?: string | null; tetoEstourado?: boolean; repositorios?: Array<{ nome: string; estado: string; commit?: string | null; arquivos?: string[]; custoUsd?: number; motivo?: string }> }
export type RelatorioDoEnsaio = {
  rodou: boolean
  slug: string
  em: string
  merge: { ok: boolean; repositorios: MergeadoDoEnsaio[]; ms: number }
  publicacoes: PublicacaoDoEnsaio[]
  documentador: { rodou: boolean; motivo?: string; tetoEstourado: boolean; repositorios: Array<{ nome: string; estado: string; commit?: string | null; arquivos?: string[]; custoUsd?: number; motivo?: string; diff?: string }>; ms: number }
  limpeza: { apagado: boolean; motivo?: string }
  tetoEstourado: boolean
  erros: string[]
  ms: number
}

// ---------------------------------------------------------------------------------------------------------------------
// git e caminhos
// ---------------------------------------------------------------------------------------------------------------------

export type Git = (pasta: string, args: string[], timeoutMs?: number) => { ok: boolean; saida: string }

/** O git de verdade: sem prompt, sem pager, saída aparada pelo fim. Nunca lança. */
export const gitDeVerdade: Git = (pasta, args, timeoutMs = 120_000) => {
  try {
    const r = spawnSync('git', ['-c', 'core.quotepath=off', '-C', pasta, ...args], { encoding: 'utf8', timeout: timeoutMs, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_PAGER: 'cat' }, maxBuffer: 16 * 1024 * 1024 })
    const saida = `${r.stdout ?? ''}${r.stderr ?? ''}`.replace(/\s+$/, '')
    return { ok: r.status === 0 && !r.error, saida: r.error ? `${r.error.message}\n${saida}`.trim() : saida }
  } catch (err) {
    return { ok: false, saida: String((err as Error)?.message ?? err) }
  }
}

/** `alvo` está dentro de `raiz` (ou é ela)? Pura. */
export function dentroDe(raiz: string, alvo: string): boolean {
  const r = relative(resolve(raiz), resolve(alvo))
  return r === '' || (!r.startsWith('..') && !isAbsolute(r))
}

/**
 * O caminho ABSOLUTO do "servidor" reescrito para dentro da homologação falsa (`/var/www/app` → `<falsa>/var/www/app`). `null` quando o caminho
 * não é absoluto, escapa da falsa (`..`) ou é a própria raiz. Pura.
 */
export function mapearParaAFalsa(falsa: string, absoluto: string): string | null {
  if (!absoluto.startsWith('/')) return null
  const alvo = resolve(falsa, `.${absoluto}`)
  if (resolve(alvo) === resolve(falsa)) return null
  return dentroDe(falsa, alvo) ? alvo : null
}

// ---------------------------------------------------------------------------------------------------------------------
// o comando de arquivo
// ---------------------------------------------------------------------------------------------------------------------

const OPERACOES_DE_ARQUIVO = new Set(['mv', 'cp', 'test', 'ls', 'mkdir'])
type SubComando = { cmd: string; flags: string[]; caminhos: string[] }

/**
 * O comando é só operação de arquivo (`mv`, `cp`, `test`, `ls`, `mkdir`, unidas por `&&`) com caminho ABSOLUTO? Então devolve as partes;
 * senão o motivo de ficar "simulado". Sem aspas, sem expansão, sem pipe: o que não for exatamente isso nunca roda aqui. Pura.
 */
export function interpretarComandoDeArquivo(comando: string): { ok: true; subs: SubComando[]; eco?: string } | { ok: false; motivo: string } {
  const texto = String(comando ?? '').trim()
  if (!texto) return { ok: false, motivo: 'comando vazio' }
  if (/[;|<>`$()*?\\"'\n{}]/.test(texto)) return { ok: false, motivo: 'tem aspas, pipe, redirecionamento ou expansão: só o servidor sabe rodar' }
  const subs: SubComando[] = []
  // 16/11 (rodada 8, item 6): `<operação de arquivo> && echo <texto>` no fim é inofensivo (só imprime depois de a operação dar certo). SÓ essa forma exata:
  // um `echo` de palavras simples como ÚLTIMA parte, depois de ao menos uma operação; qualquer outra coisa depois do `&&` continua simulada.
  const partes = texto.split('&&')
  let eco: string | undefined
  const ultima = partes[partes.length - 1]!.trim()
  const mEco = partes.length > 1 ? /^echo((?:\s+[\w.:-]+)+)$/.exec(ultima) : null
  if (mEco) {
    eco = mEco[1]!.trim()
    partes.pop()
  }
  for (const parte of partes) {
    const tokens = parte.trim().split(/\s+/).filter(Boolean)
    const cmd = tokens[0] ?? ''
    if (!OPERACOES_DE_ARQUIVO.has(cmd)) return { ok: false, motivo: `\`${cmd || '?'}\` não é operação de arquivo (mv, cp, test, ls, mkdir): rodaria no servidor` }
    const flags = tokens.slice(1).filter((t) => t.startsWith('-'))
    const caminhos = tokens.slice(1).filter((t) => !t.startsWith('-'))
    if (!caminhos.length) return { ok: false, motivo: `\`${cmd}\` sem caminho` }
    const relativo = caminhos.find((c) => !c.startsWith('/'))
    if (relativo) return { ok: false, motivo: `caminho relativo \`${relativo}\`: no servidor cairia na pasta do ambiente; só caminho absoluto roda na falsa` }
    if ((cmd === 'mv' || cmd === 'cp') && caminhos.length < 2) return { ok: false, motivo: `\`${cmd}\` precisa de origem e destino` }
    subs.push({ cmd, flags, caminhos })
  }
  return { ok: true, subs, ...(eco ? { eco } : {}) }
}

class CaminhoRecusado extends Error {}

function mapear(falsa: string, caminho: string): string {
  const m = mapearParaAFalsa(falsa, caminho)
  if (!m) throw new CaminhoRecusado(`recusado: o caminho \`${caminho}\` escapa da homologação falsa (nada foi escrito fora dela)`)
  return m
}

/** Roda uma operação de arquivo dentro da falsa, em processo (sem shell, sem `mv` do sistema). Devolve a saída e o código de saída. */
function executarSubComando(falsa: string, s: SubComando): { codigo: number; saida: string } {
  const abs = s.caminhos.map((c) => mapear(falsa, c))
  const recursivo = s.flags.some((f) => /^-[a-zA-Z]*[rRa][a-zA-Z]*$/.test(f))
  switch (s.cmd) {
    case 'test': {
      const alvo = abs[0]!
      const existe = existsSync(alvo)
      const tipo = s.flags.find((f) => /^-[fde]$/.test(f))
      if (!existe) return { codigo: 1, saida: '' }
      if (tipo === '-d') return { codigo: statSync(alvo).isDirectory() ? 0 : 1, saida: '' }
      if (tipo === '-f') return { codigo: statSync(alvo).isFile() ? 0 : 1, saida: '' }
      return { codigo: 0, saida: '' }
    }
    case 'ls': {
      const linhas: string[] = []
      for (const [i, alvo] of abs.entries()) {
        if (!existsSync(alvo)) return { codigo: 2, saida: `ls: cannot access '${s.caminhos[i]}': No such file or directory` }
        // Arquivo: o `ls` de verdade imprime o caminho COMO FOI PASSADO (não o nome-base). A conferência `ls .../routes/api.php` esperando `routes/api.php`
        // falhou falso no ensaio da rodada 10 da REIN (16/11); no servidor passa. Diretório continua listando as entradas.
        linhas.push(...(statSync(alvo).isDirectory() ? readdirSync(alvo).sort() : [s.caminhos[i]!]))
      }
      return { codigo: 0, saida: linhas.join('\n') }
    }
    case 'mkdir': {
      const comP = s.flags.some((f) => /^-[a-zA-Z]*p[a-zA-Z]*$/.test(f))
      for (const [i, alvo] of abs.entries()) {
        if (existsSync(alvo)) {
          if (comP) continue
          return { codigo: 1, saida: `mkdir: cannot create directory '${s.caminhos[i]}': File exists` }
        }
        if (!comP && !existsSync(dirname(alvo))) return { codigo: 1, saida: `mkdir: cannot create directory '${s.caminhos[i]}': No such file or directory` }
        mkdirSync(alvo, { recursive: true })
      }
      return { codigo: 0, saida: '' }
    }
    case 'mv':
    case 'cp': {
      const destino = abs[abs.length - 1]!
      const origens = abs.slice(0, -1)
      const destinoDir = existsSync(destino) && statSync(destino).isDirectory()
      if (origens.length > 1 && !destinoDir) return { codigo: 1, saida: `${s.cmd}: target '${s.caminhos[s.caminhos.length - 1]}' is not a directory` }
      for (const [i, o] of origens.entries()) {
        if (!existsSync(o)) return { codigo: 1, saida: `${s.cmd}: cannot stat '${s.caminhos[i]}': No such file or directory` }
        const alvo = destinoDir ? join(destino, basename(o)) : destino
        if (!existsSync(dirname(alvo))) return { codigo: 1, saida: `${s.cmd}: cannot create '${s.caminhos[s.caminhos.length - 1]}': No such file or directory` }
        if (s.cmd === 'mv') renameSync(o, alvo)
        else {
          if (statSync(o).isDirectory() && !recursivo) return { codigo: 1, saida: `cp: -r not specified; omitting directory '${s.caminhos[i]}'` }
          cpSync(o, alvo, { recursive: true })
        }
      }
      return { codigo: 0, saida: '' }
    }
  }
  return { codigo: 1, saida: `operação ${s.cmd} desconhecida` }
}

/**
 * "Semeia" a homologação falsa antes do plano: as pastas que os `mv`/`cp`/`test`/`ls` esperam achar (as "atuais" do servidor) e as mães dos
 * destinos, vazias com um marcador. Só semeia o que o plano ainda não criou antes (um `enviar` ou um `mv` anterior). Nunca lança.
 */
export function semearAFalsa(falsa: string, passos: PlanoDaPublicacaoPosMerge['passos']): string[] {
  const semeados: string[] = []
  const produzidos = new Set<string>()
  // Um caminho dentro de algo que o plano ainda vai criar (o `test -f .../app/artisan` depois do `mv app.novo app`) NÃO se semeia: semear faria o teste passar de mentira.
  const seraProduzido = (alvo: string): boolean => [...produzidos].some((p) => dentroDe(p, alvo))
  const semear = (alvo: string, comoPasta: boolean): void => {
    if (seraProduzido(alvo) || existsSync(alvo)) return
    try {
      if (comoPasta) {
        mkdirSync(alvo, { recursive: true })
        writeFileSync(join(alvo, '.ensaio-marcador'), 'pasta "atual" semeada pelo ensaio (vazia de propósito)\n', 'utf8')
      } else {
        mkdirSync(dirname(alvo), { recursive: true })
        writeFileSync(alvo, 'semeado pelo ensaio\n', 'utf8')
      }
      semeados.push(alvo)
    } catch {
      /* semear é cortesia: o passo falha sozinho se faltar */
    }
  }
  const mae = (alvo: string): void => {
    try {
      mkdirSync(dirname(alvo), { recursive: true })
    } catch {
      /* idem */
    }
  }
  for (const p of passos) {
    if (p.tipo === 'enviar') {
      const d = mapearParaAFalsa(falsa, p.destino)
      if (d) {
        mae(d)
        produzidos.add(d)
      }
      continue
    }
    if (p.tipo !== 'comando') continue
    const it = interpretarComandoDeArquivo(p.comando)
    if (!it.ok) continue
    for (const s of it.subs) {
      const abs = s.caminhos.map((c) => mapearParaAFalsa(falsa, c))
      if (abs.some((a) => !a)) continue
      const caminhos = abs as string[]
      if (s.cmd === 'mv' || s.cmd === 'cp') {
        const recursivo = s.flags.some((f) => /^-[a-zA-Z]*[rRa][a-zA-Z]*$/.test(f)) || s.cmd === 'mv'
        for (const o of caminhos.slice(0, -1)) semear(o, recursivo)
        const d = caminhos[caminhos.length - 1]!
        mae(d)
        produzidos.add(d)
      } else if (s.cmd === 'mkdir') caminhos.forEach((c) => produzidos.add(c))
    }
  }
  return semeados
}

// ---------------------------------------------------------------------------------------------------------------------
// o executor de ensaio (a "homologação falsa")
// ---------------------------------------------------------------------------------------------------------------------

export type RodarShell = (comando: string, cwd: string, tetoMs: number) => Promise<{ ok: boolean; saida: string }>

/** O build de verdade: o comando da ficha como string de shell, na pasta da cópia. Teto próprio; estourou, mata. Nunca lança. */
export const rodarShellDeVerdade: RodarShell = (comando, cwd, tetoMs) =>
  new Promise((resolver) => {
    // 17/11: contêiner do build que passou do teto não morre com o SIGKILL do grupo (só o cliente do docker morre): ver `conteinerDoComando.ts`.
    const preparado = prepararComandoComCidfile(comando)
    let proc: ReturnType<typeof spawn>
    try {
      proc = spawn(preparado.comando, { shell: true, cwd, env: { ...process.env, MIKOSHI_PLANO_BUILD: '1', MIKOSHI_ENSAIO: '1' }, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' })
    } catch (err) {
      void liberarConteiner(preparado, { cortado: false, cancelado: false })
      resolver({ ok: false, saida: `não consegui iniciar o comando: ${String((err as Error)?.message ?? err)}` })
      return
    }
    let saida = ''
    let feito = false
    const fim = (ok: boolean, extra = '', cortado = false): void => {
      if (feito) return
      feito = true
      clearTimeout(t)
      // Resolve só depois de matar o contêiner (e de apagar o cidfile): o próximo passo roda com a máquina livre.
      void liberarConteiner(preparado, { cortado, cancelado: false }).then(() => resolver({ ok, saida: `${saida}${extra}`.trim().slice(-1500) }))
    }
    const t = setTimeout(() => {
      try {
        if (process.platform !== 'win32' && proc.pid) process.kill(-proc.pid, 'SIGKILL')
        else proc.kill('SIGKILL')
      } catch {
        /* já morreu */
      }
      fim(false, `\n(não terminou em ${Math.round(tetoMs / 1000)} s e foi morto)`, true)
    }, Math.max(1000, tetoMs))
    proc.stdout?.on('data', (d) => (saida += d))
    proc.stderr?.on('data', (d) => (saida += d))
    proc.on('close', (codigo) => fim(codigo === 0, codigo === 0 ? '' : `\n(exit code ${codigo ?? '?'})`))
    proc.on('error', (e) => fim(false, `\n${String(e?.message ?? e)}`))
  })

const USA_NODE = /\b(npm|npx|yarn|pnpm|node|vite|tsc|webpack|esbuild)\b/

/**
 * Liga o `node_modules` do clone do projeto à cópia quando o `package-lock.json` é igual (como o preview faz), para o build da cópia não
 * baixar o mundo. Devolve o motivo de não ter ligado. O link é o PRIMEIRO a sair na limpeza (apagar a cópia nunca segue o link).
 */
export function ligarNodeModules(clone: string, copia: string): { ligado: boolean; motivo?: string } {
  if (!existsSync(join(copia, 'package.json'))) return { ligado: false, motivo: 'a cópia não tem package.json' }
  const destino = join(copia, 'node_modules')
  if (existsSync(destino) || lstatSync(destino, { throwIfNoEntry: false })) return { ligado: true }
  const origem = join(clone, 'node_modules')
  if (!existsSync(origem)) return { ligado: false, motivo: 'o clone do projeto não tem node_modules para ligar' }
  const lockCopia = join(copia, 'package-lock.json')
  const lockClone = join(clone, 'package-lock.json')
  if (!existsSync(lockCopia) || !existsSync(lockClone)) return { ligado: false, motivo: 'falta package-lock.json para conferir o node_modules' }
  try {
    // Sem o retorno de carro: no Windows o checkout da cópia converte o fim de linha e o mesmo lock chegaria "diferente".
    const semCr = (p: string): string => readFileSync(p, 'utf8').replace(/\r/g, '')
    if (semCr(lockCopia) !== semCr(lockClone)) return { ligado: false, motivo: 'o package-lock.json da cópia mergeada difere do clone: o node_modules do clone não vale' }
    symlinkSync(origem, destino, 'junction')
    return { ligado: true }
  } catch (err) {
    return { ligado: false, motivo: `não consegui ligar o node_modules: ${String((err as Error)?.message ?? err)}` }
  }
}

/** Tira o link do `node_modules` (sem seguir) — antes de apagar a cópia. */
export function soltarNodeModules(copia: string): void {
  const link = join(copia, 'node_modules')
  try {
    if (!lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) return
    try {
      unlinkSync(link)
    } catch {
      rmdirSync(link)
    }
  } catch {
    /* sem link, nada a soltar */
  }
}

/** A cauda da saída de um comando: as últimas ~12 linhas, até 1200 caracteres (o fim, onde o build diz se acabou e o que gerou). */
export function caudaDaSaida(saida: string): string {
  const linhas = String(saida ?? '').split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim() !== '')
  return linhas.slice(-12).join('\n').slice(-1200)
}

/** Quantos arquivos (e bytes) há numa origem de envio: o arquivo em si, ou a pasta inteira. Nunca lança. */
export function contarArquivos(origem: string): { arquivos: number; bytes: number } {
  const total = { arquivos: 0, bytes: 0 }
  const ande = (caminho: string): void => {
    const st = lstatSync(caminho, { throwIfNoEntry: false })
    if (!st) return
    if (st.isDirectory()) {
      for (const nome of readdirSync(caminho)) ande(join(caminho, nome))
      return
    }
    total.arquivos += 1
    total.bytes += st.size
  }
  try {
    ande(origem)
  } catch {
    /* o que não deu para ler não conta */
  }
  return total
}

/** A última linha com conteúdo da saída (a que o ENSAIO.md mostra do build). */
function ultimaLinhaUtil(saida: string | undefined): string {
  const linhas = String(saida ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  return linhas[linhas.length - 1] ?? ''
}

export type DepsDoExecutor = {
  falsa: string
  /** repositório → pasta da cópia mergeada. */
  copias: Readonly<Record<string, string>>
  /** repositório → pasta do clone do projeto (só para o `node_modules`). */
  clones: Readonly<Record<string, string>>
  raizDasCopias: string
  tetoDoPassoMs: number
  /** ms que ainda restam do teto total do ensaio. */
  restanteMs: () => number
  rodarShell?: RodarShell
  agora?: () => number
}

export type PlanoParaOEnsaio = { ambiente: string; porque?: string; passos: PlanoDaPublicacaoPosMerge['passos']; conferir: Array<{ comando?: string; url?: string; esperado_texto?: string; esperado_status?: number; esperado_vazio?: boolean }> }
export type ExecutorDeEnsaio = { publicar: (plano: PlanoParaOEnsaio) => Promise<{ saida: string; erro: boolean }>; passos: PassoDoEnsaio[]; conferencias: ConferenciaDoEnsaio[] }

/**
 * O executor que `publicarDepoisDoMerge` usa no lugar do `publicarNoAmbienteComOk`. Cada chamada vira um GRUPO de passos e conferências no
 * relatório (a publicação e, se ela falhar, a volta). Para no primeiro passo que falha, como a de verdade.
 */
export function criarExecutorDeEnsaio(deps: DepsDoExecutor): ExecutorDeEnsaio {
  const rodarShell = deps.rodarShell ?? rodarShellDeVerdade
  const agora = deps.agora ?? Date.now
  const passos: PassoDoEnsaio[] = []
  const conferencias: ConferenciaDoEnsaio[] = []
  let chamadas = 0

  const executarOperacao = (comando: string): { estado: EstadoDoPasso; motivo?: string; saida: string; codigo: number } => {
    const it = interpretarComandoDeArquivo(comando)
    if (!it.ok) return { estado: 'simulado', motivo: `rodaria no servidor, não rodou aqui — ${it.motivo}`, saida: '', codigo: 0 }
    let saida = ''
    try {
      for (const s of it.subs) {
        const r = executarSubComando(deps.falsa, s)
        saida = [saida, r.saida].filter(Boolean).join('\n')
        if (r.codigo !== 0) return { estado: 'falhou', motivo: r.saida || `\`${s.cmd}\` saiu com código ${r.codigo}`, saida, codigo: r.codigo }
      }
    } catch (err) {
      return { estado: 'falhou', motivo: String((err as Error)?.message ?? err), saida, codigo: 1 }
    }
    // o `echo` do fim só imprimiria porque a operação deu certo: a saída o leva, para um `esperado_texto` que o cite valer como no servidor.
    if (it.eco) saida = [saida, it.eco].filter(Boolean).join('\n')
    return { estado: 'rodou', saida, codigo: 0 }
  }

  const executarEnvio = (origem: string, destino: string): { estado: EstadoDoPasso; motivo?: string; enviados?: { arquivos: number; bytes: number } } => {
    try {
      const o = resolve(deps.raizDasCopias, origem)
      if (isAbsolute(origem) || !dentroDe(deps.raizDasCopias, o)) throw new CaminhoRecusado(`recusado: a origem \`${origem}\` não está dentro das cópias mergeadas`)
      const d = mapear(deps.falsa, destino)
      if (!existsSync(o)) return { estado: 'falhou', motivo: `a origem \`${origem}\` não existe na cópia mergeada` }
      // 16/11 (rodada 8, item 6): "rodou em 10 ms" não provava que algo foi enviado. Origem vazia é falha (um build que não gerou o dist), e o relatório diz o que foi copiado.
      const contado = contarArquivos(o)
      if (contado.arquivos === 0) return { estado: 'falhou', motivo: `a origem \`${origem}\` está vazia (nenhum arquivo para enviar): o build não gerou nada?` }
      if (existsSync(d)) return { estado: 'falhou', motivo: `o destino \`${destino}\` já existe (o envio nunca sobrescreve)` }
      if (!existsSync(dirname(d))) return { estado: 'falhou', motivo: `a pasta mãe de \`${destino}\` não existe na homologação falsa` }
      cpSync(o, d, { recursive: true })
      return { estado: 'rodou', enviados: contado }
    } catch (err) {
      return { estado: 'falhou', motivo: String((err as Error)?.message ?? err) }
    }
  }

  const executarBuild = async (repositorio: string, comando: string): Promise<{ estado: EstadoDoPasso; motivo?: string; saida?: string }> => {
    const copia = deps.copias[repositorio]
    if (!copia || !existsSync(copia)) return { estado: 'falhou', motivo: `o repositório "${repositorio}" não tem cópia mergeada` }
    if (USA_NODE.test(comando)) {
      const liga = ligarNodeModules(deps.clones[repositorio] ?? '', copia)
      if (!liga.ligado) return { estado: 'simulado', motivo: `build não rodado na cópia — ${liga.motivo ?? 'sem node_modules'}` }
    }
    const teto = Math.min(deps.tetoDoPassoMs, Math.max(1000, deps.restanteMs()))
    const r = await rodarShell(comando, copia, teto)
    return r.ok ? { estado: 'rodou', saida: caudaDaSaida(r.saida) } : { estado: 'falhou', motivo: r.saida || 'o build saiu com erro', saida: caudaDaSaida(r.saida) }
  }

  const publicar = async (plano: PlanoParaOEnsaio): Promise<{ saida: string; erro: boolean }> => {
    chamadas += 1
    const grupo: 'publicar' | 'voltar' = chamadas === 1 ? 'publicar' : 'voltar'
    if (grupo === 'publicar') semearAFalsa(deps.falsa, plano.passos)
    const linhas: string[] = []
    let falhou = false
    let n = 0
    for (const p of plano.passos) {
      n += 1
      if (deps.restanteMs() <= 0) {
        falhou = true
        linhas.push(`passo ${n}: NÃO RODOU — o teto total do ensaio acabou`)
        break
      }
      const t0 = agora()
      const descricao = p.tipo === 'build' ? `build ${p.repositorio}: ${p.comando}` : p.tipo === 'enviar' ? `enviar ${p.origem} → ${p.destino}` : p.comando
      const r = p.tipo === 'build' ? await executarBuild(p.repositorio, p.comando) : p.tipo === 'enviar' ? executarEnvio(p.origem, p.destino) : executarOperacao(p.comando)
      const extra = r as { saida?: string; enviados?: { arquivos: number; bytes: number } }
      const registro: PassoDoEnsaio = {
        grupo,
        n,
        tipo: p.tipo,
        descricao,
        estado: r.estado,
        ...(r.motivo ? { motivo: r.motivo.slice(0, 600) } : {}),
        ms: agora() - t0,
        ...(p.tipo === 'build' && extra.saida ? { saida: extra.saida } : {}),
        ...(p.tipo === 'enviar' && extra.enviados ? { enviados: extra.enviados } : {})
      }
      passos.push(registro)
      linhas.push(`passo ${n} (${descricao}): ${r.estado === 'falhou' ? 'FALHOU' : r.estado}${r.motivo ? ` — ${r.motivo.slice(0, 300)}` : ''}`)
      if (r.estado === 'falhou') {
        falhou = true
        break
      }
    }
    if (!falhou) {
      let c = 0
      for (const conf of plano.conferir) {
        c += 1
        const t0 = agora()
        const descricao = conf.comando ?? conf.url ?? '?'
        let estado: EstadoDoPasso
        let motivo: string | undefined
        if (conf.url) {
          estado = 'simulado'
          motivo = 'a url só responde no servidor: simulada'
        } else {
          const r = executarOperacao(conf.comando ?? '')
          estado = r.estado
          motivo = r.motivo
          if (r.estado === 'rodou') {
            const textoOk = conf.esperado_texto === undefined || r.saida.includes(conf.esperado_texto)
            const vazioOk = conf.esperado_vazio !== true || r.saida.trim() === ''
            if (!textoOk || !vazioOk) {
              estado = 'falhou'
              motivo = !textoOk ? `o texto "${conf.esperado_texto}" não apareceu na saída` : 'a saída deveria ser vazia e não é'
            }
          }
        }
        conferencias.push({ n: c, descricao, estado, ...(motivo ? { motivo: motivo.slice(0, 600) } : {}), ms: agora() - t0 })
        linhas.push(`conferência ${c} (${descricao}): ${estado === 'falhou' ? 'FALHOU' : estado}${motivo ? ` — ${motivo.slice(0, 300)}` : ''}`)
        if (estado === 'falhou') falhou = true
      }
    }
    return { saida: linhas.join('\n'), erro: falhou }
  }

  return { publicar, passos, conferencias }
}

// ---------------------------------------------------------------------------------------------------------------------
// as cópias mergeadas
// ---------------------------------------------------------------------------------------------------------------------

const IDENTIDADE_DO_ENSAIO = ['-c', 'user.name=Mikoshi (ensaio)', '-c', 'user.email=ensaio@mikoshi.invalid']

/**
 * Clone LOCAL de um repositório do projeto, na base (no commit em que o clone do projeto a tem) com a branch da atividade mergeada.
 * O clone do projeto só é LIDO. Sem push possível: o `pushurl` da cópia é inválido. Conflito: `merge --abort` e `ok: false`.
 */
export function copiaMergeada(git: Git, repo: RepoParaEnsaio, raizDasCopias: string, agora: () => number = Date.now): MergeadoDoEnsaio & { pastaDaCopia: string } {
  const t0 = agora()
  const pastaDaCopia = join(raizDasCopias, repo.nome)
  const falha = (motivo: string, extra: Partial<MergeadoDoEnsaio> = {}): MergeadoDoEnsaio & { pastaDaCopia: string } => ({ nome: repo.nome, base: repo.base ?? null, branch: repo.branch, sha: null, ok: false, motivo: motivo.slice(0, 600), ms: agora() - t0, pastaDaCopia, ...extra })
  if (!repo.base) return falha('não sei qual é a branch base deste repositório (nem no ambientes.json, nem na ficha)')
  const sha = (ref: string): string | null => {
    const r = git(repo.pasta, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])
    return r.ok && r.saida ? r.saida.split('\n')[0]! : null
  }
  const baseSha = sha(`refs/heads/${repo.base}`) ?? sha(`refs/remotes/origin/${repo.base}`)
  if (!baseSha) return falha(`a base \`${repo.base}\` não existe no clone do projeto`)
  const branchSha = sha(`refs/heads/${repo.branch}`)
  if (!branchSha) return falha(`a branch \`${repo.branch}\` não existe no clone do projeto`)
  mkdirSync(raizDasCopias, { recursive: true })
  const clone = gitDeVerdade(raizDasCopias, ['clone', '-q', '--local', '--no-checkout', repo.pasta, pastaDaCopia], 300_000)
  if (!clone.ok) return falha(`o clone local falhou: ${clone.saida.split('\n')[0]}`)
  // Nunca há push daqui: a URL de push da cópia não existe.
  git(pastaDaCopia, ['config', 'remote.origin.pushurl', 'ensaio-sem-push://nunca'])
  git(pastaDaCopia, ['config', 'user.name', 'Mikoshi (ensaio)'])
  git(pastaDaCopia, ['config', 'user.email', 'ensaio@mikoshi.invalid'])
  const sai = git(pastaDaCopia, ['checkout', '-q', '-B', repo.base, baseSha], 300_000)
  if (!sai.ok) return falha(`não consegui pôr a cópia na base \`${repo.base}\`: ${sai.saida.split('\n')[0]}`)
  const ff = git(pastaDaCopia, ['merge', '-q', '--ff-only', branchSha])
  let modo: 'fast-forward' | 'merge' = 'fast-forward'
  if (!ff.ok) {
    modo = 'merge'
    const m = git(pastaDaCopia, [...IDENTIDADE_DO_ENSAIO, 'merge', '-q', '--no-ff', '-m', `ensaio: merge de ${repo.branch} em ${repo.base}`, branchSha])
    if (!m.ok) {
      git(pastaDaCopia, ['merge', '--abort'])
      return falha(`o merge de \`${repo.branch}\` em \`${repo.base}\` não entrou (${m.saida.split('\n').find((l) => /conflict/i.test(l)) ?? m.saida.split('\n')[0]})`, { sha: null })
    }
  }
  const cabeca = git(pastaDaCopia, ['rev-parse', 'HEAD'])
  if (!cabeca.ok) return falha('não consegui ler o HEAD da cópia mergeada')
  return { nome: repo.nome, base: repo.base, branch: repo.branch, sha: cabeca.saida.split('\n')[0]!, ok: true, modo, ms: agora() - t0, pastaDaCopia }
}

/** Por que a raiz NÃO pode ser usada (ou `null` se pode). Pura, só olha o caminho e as pastas conhecidas. */
export function motivoDeRecusarARaiz(raiz: string, repositorios: readonly { pasta: string }[], pastaDaAtividade: string): string | null {
  if (!raiz || !isAbsolute(raiz)) return 'a raiz do ensaio não é um caminho absoluto'
  const partes = resolve(raiz).split(/[\\/]+/).filter(Boolean)
  if (partes[partes.length - 1] !== 'ensaio') return 'a raiz do ensaio não termina em "ensaio"'
  if (partes.length < 4) return 'a raiz do ensaio é rasa demais (menos de 4 segmentos)'
  const repo = repositorios.find((r) => r.pasta && dentroDe(r.pasta, raiz))
  if (repo) return `a raiz do ensaio é (ou está dentro de) a pasta do repositório ${repo.pasta}`
  if (pastaDaAtividade && dentroDe(pastaDaAtividade, raiz)) return 'a raiz do ensaio é (ou está dentro de) a pasta da atividade'
  return null
}

// ---------------------------------------------------------------------------------------------------------------------
// o ensaio inteiro
// ---------------------------------------------------------------------------------------------------------------------

export type EntradaDoEnsaio = {
  slug: string
  /** A pasta de trabalho do ensaio (apagada no fim): `copias/` e `homologacao-falsa/` nascem dentro dela. */
  raiz: string
  repositorios: RepoParaEnsaio[]
  /** Os ambientes que a publicação depois do merge atinge, dado o que foi mergeado. Vazio = sem plano. */
  publicacoes: (mergeados: RepositorioMergeado[]) => PublicacaoDaHomologacao[]
  ficha: (ambiente: string) => FichaDaPublicacaoPosMerge | undefined
  /**
   * 16/11 (rodada 10, item 10): a guarda de verdade da publicação (`avaliarPlano` da ponte de ambientes) avaliando o plano SEM executar. Com recusa dela nada
   * roda na homologação falsa: cada passo ou conferência recusado sai `falhou` com o motivo da guarda, e a publicação de ensaio fica com `ok: false`. O ensaio
   * nunca é mais permissivo que a publicação de verdade (a conferência `test -f … && echo …` passava aqui e a guarda a recusou depois do merge). Ausente = sem guarda.
   */
  guarda?: (alvo: PublicacaoDaHomologacao) => Promise<{ ok: true } | { ok: false; motivo: string; correcao?: string; porPasso?: Record<number, string>; porConferencia?: Record<number, string> }>
  /** `aoConcluir` do documentador (ou `null`). Chamado com `{ slug, pasta, ensaio }` e esperado. */
  documentador: ((dados: unknown) => unknown) | null
  /** A pasta da atividade (o documentador grava em `observacoes/`). */
  pastaDaAtividade: string
  /** Onde o `ensaio.json` e o `ENSAIO.md` ficam (a pasta da atividade e a da régua da rodada). */
  pastasDoRelatorio: string[]
  emitir: (evento: Record<string, unknown>) => void
  tetoMs?: number
  tetoDoDocumentadorMs?: number
  tetoDeUmPassoMs?: number
  /** Folga que a guarda externa dá ao teto do documentador (ele aborta e responde sozinho; a guarda é o cinto). Padrão 30 s; o teste encurta. */
  folgaDaGuardaMs?: number
  git?: Git
  rodarShell?: RodarShell
  agora?: () => number
  /** Só para o teste: o que o ensaio faz entre a publicação e o documentador. */
  aoMeio?: () => void
  /**
   * 16/11 (rodada 7 da REIN): a atividade encerrada sem código (`encerradaSemCodigo`) não tem commit nem branch para mergear. O motivo aqui faz o ensaio
   * NÃO rodar: sem cópia, sem publicação falsa, sem documentador (não há diff a documentar). O evento e o relatório dizem `rodou: false` e por quê.
   */
  semCodigo?: string
}

/**
 * Roda o ensaio e devolve o relatório. NUNCA lança e nunca passa do teto total (20 min): qualquer erro vira linha do relatório e evento.
 * A limpeza das cópias e da falsa roda sempre, e o relatório é gravado depois dela.
 */
export async function rodarMergeDeEnsaio(entrada: EntradaDoEnsaio): Promise<RelatorioDoEnsaio> {
  const agora = entrada.agora ?? Date.now
  const git = entrada.git ?? gitDeVerdade
  const inicio = agora()
  const tetoMs = entrada.tetoMs ?? TETO_TOTAL_DO_ENSAIO_MS
  const restante = (): number => tetoMs - (agora() - inicio)
  const copias = join(entrada.raiz, 'copias')
  const falsa = join(entrada.raiz, 'homologacao-falsa')
  const relatorio: RelatorioDoEnsaio = {
    rodou: true,
    slug: entrada.slug,
    em: new Date(inicio).toISOString(),
    merge: { ok: false, repositorios: [], ms: 0 },
    publicacoes: [],
    documentador: { rodou: false, tetoEstourado: false, repositorios: [], ms: 0 },
    limpeza: { apagado: false },
    tetoEstourado: false,
    erros: [],
    ms: 0
  }
  const emitir = (evento: Record<string, unknown>): void => {
    try {
      entrada.emitir(evento)
    } catch {
      /* o emitir nunca derruba o ensaio */
    }
  }
  const erro = (texto: string): void => {
    relatorio.erros.push(texto.slice(0, 400))
  }
  if (entrada.semCodigo) {
    relatorio.rodou = false
    relatorio.documentador.motivo = 'a atividade foi encerrada sem código: não há diff a documentar'
    relatorio.limpeza = { apagado: false, motivo: 'nada foi criado: o ensaio não rodou' }
    relatorio.ms = agora() - inicio
    emitir({ event: 'merge-de-ensaio', rodou: false, motivo: entrada.semCodigo, repositorios: [], ok: false, ms: 0 })
    gravarRelatorioDoEnsaio(entrada.pastasDoRelatorio, relatorio, erro, emitir)
    return relatorio
  }
  const mapaDeCopias: Record<string, string> = {}
  const mapaDeClones: Record<string, string> = {}
  // Guarda ANTES de qualquer escrita: a limpeza apaga a raiz inteira, então a raiz tem de ser inequivocamente a pasta de um ensaio.
  const marcador = join(entrada.raiz, MARCADOR_DO_ENSAIO)
  let recusa = motivoDeRecusarARaiz(entrada.raiz, entrada.repositorios, entrada.pastaDaAtividade)
  if (!recusa && existsSync(entrada.raiz)) {
    let vazia = false
    try {
      vazia = readdirSync(entrada.raiz).length === 0
    } catch {
      recusa = 'a pasta do ensaio já existe e não consegui lê-la'
    }
    if (!recusa && !vazia) {
      if (existsSync(marcador)) {
        // sobra de um ensaio anterior interrompido: é minha, apaga e recomeça
        try {
          rmSync(entrada.raiz, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
        } catch (err) {
          recusa = `não consegui apagar a sobra do ensaio anterior: ${String((err as Error)?.message ?? err).slice(0, 200)}`
        }
      } else recusa = 'a pasta do ensaio já existe e não é minha (sem o marcador ' + MARCADOR_DO_ENSAIO + ')'
    }
  }
  if (recusa) {
    relatorio.rodou = false
    relatorio.limpeza = { apagado: false, motivo: `nada foi criado nem apagado: ${recusa}` }
    erro(`o ensaio não rodou: ${recusa}`)
    relatorio.ms = agora() - inicio
    emitir({ event: 'aviso', tipo: 'rodada-de-teste', texto: `O merge de ensaio não rodou: ${recusa}` })
    gravarRelatorioDoEnsaio(entrada.pastasDoRelatorio, relatorio, erro, emitir)
    return relatorio
  }
  try {
    mkdirSync(entrada.raiz, { recursive: true })
    writeFileSync(marcador, 'pasta de trabalho de um merge de ensaio da Mikoshi; pode ser apagada', 'utf8')
  } catch (err) {
    erro(`não consegui criar a raiz do ensaio: ${String((err as Error)?.message ?? err)}`)
    relatorio.rodou = false
    relatorio.ms = agora() - inicio
    gravarRelatorioDoEnsaio(entrada.pastasDoRelatorio, relatorio, erro, emitir)
    return relatorio
  }
  try {
    // 1. as cópias mergeadas
    const t0 = agora()
    mkdirSync(copias, { recursive: true })
    mkdirSync(falsa, { recursive: true })
    if (!entrada.repositorios.length) erro('a atividade não tem repositório com branch: nada a mergear')
    const arquivosDoMerge: Record<string, string[]> = {}
    const NOVA_LINHA = String.fromCharCode(10)
    for (const repo of entrada.repositorios) {
      if (restante() <= 0) {
        relatorio.tetoEstourado = true
        relatorio.merge.repositorios.push({ nome: repo.nome, base: repo.base ?? null, branch: repo.branch, sha: null, ok: false, motivo: 'o teto total do ensaio acabou antes deste repositório', ms: 0 })
        continue
      }
      try {
        const { pastaDaCopia, ...m } = copiaMergeada(git, repo, copias, agora)
        relatorio.merge.repositorios.push(m)
        if (m.ok) {
          mapaDeCopias[repo.nome] = pastaDaCopia
          mapaDeClones[repo.nome] = repo.pasta
          // 16/11 (rodada 9, item 8): o que o merge muda, para o ensaio publicar só o que o merge de verdade publicaria (a mesma regra do cartão).
          const daBase = git(repo.pasta, ['diff', '--name-only', `refs/heads/${m.base}...refs/heads/${m.branch}`])
          const d = daBase.ok ? daBase : git(repo.pasta, ['diff', '--name-only', `refs/remotes/origin/${m.base}...refs/heads/${m.branch}`])
          if (d.ok) arquivosDoMerge[repo.nome] = d.saida.split(NOVA_LINHA).map((l) => l.trim()).filter(Boolean)
        }
      } catch (err) {
        relatorio.merge.repositorios.push({ nome: repo.nome, base: repo.base ?? null, branch: repo.branch, sha: null, ok: false, motivo: String((err as Error)?.message ?? err).slice(0, 400), ms: 0 })
      }
    }
    relatorio.merge.ok = relatorio.merge.repositorios.length > 0 && relatorio.merge.repositorios.every((r) => r.ok)
    relatorio.merge.ms = agora() - t0
    emitir({ event: 'merge-de-ensaio', repositorios: relatorio.merge.repositorios.map(({ nome, base, sha, ok }) => ({ nome, base, sha, ok })), ok: relatorio.merge.ok, ms: relatorio.merge.ms })

    if (relatorio.merge.ok && !relatorio.tetoEstourado) {
      // 2. a publicação de ensaio, contra a homologação falsa
      const mergeados: RepositorioMergeado[] = relatorio.merge.repositorios.map((r) => ({ repositorio: r.nome, base: r.base ?? '', sha: r.sha ?? '', ...(arquivosDoMerge[r.nome]?.length ? { arquivos: arquivosDoMerge[r.nome] } : {}) }))
      let alvos: PublicacaoDaHomologacao[] = []
      try {
        alvos = entrada.publicacoes(mergeados)
      } catch (err) {
        erro(`não consegui montar as publicações: ${String((err as Error)?.message ?? err)}`)
      }
      if (!alvos.length) {
        const sem: PublicacaoDoEnsaio = { ambiente: '', semPlano: true, ok: null, passos: [], conferencias: [], rodaram: 0, simulados: 0, falharam: 0, boletim: '', anotacoes: [], motivo: 'nenhum ambiente da ficha publica estes repositórios depois do merge (sem plano)', ms: 0 }
        relatorio.publicacoes.push(sem)
        emitir({ event: 'publicacao-de-ensaio', ambiente: null, semPlano: true, passos: 0, rodaram: 0, simulados: 0, falharam: 0, conferencias: 0, ok: null, ms: 0 })
      }
      for (const alvo of alvos) {
        const t1 = agora()
        if (restante() <= 0) {
          relatorio.tetoEstourado = true
          break
        }
        const pastaFalsa = join(falsa, alvo.ambiente)
        mkdirSync(pastaFalsa, { recursive: true })
        const executor = criarExecutorDeEnsaio({ falsa: pastaFalsa, copias: mapaDeCopias, clones: mapaDeClones, raizDasCopias: copias, tetoDoPassoMs: entrada.tetoDeUmPassoMs ?? TETO_DE_UM_PASSO_MS, restanteMs: restante, rodarShell: entrada.rodarShell, agora })
        const anotacoes: string[] = []
        let naBase = false
        const montado = planoDePublicarDepoisDoMerge(alvo, entrada.ficha(alvo.ambiente))
        // 16/11 (rodada 10, item 10): o plano passa pela guarda de verdade ANTES de qualquer passo; recusa dela = nada roda, `falhou` com o motivo dela, `ok: false`.
        if (montado.ok && entrada.guarda) {
          let g: Awaited<ReturnType<NonNullable<EntradaDoEnsaio['guarda']>>> = { ok: true }
          try {
            g = await entrada.guarda(alvo)
          } catch {
            g = { ok: true }
          }
          if (!g.ok) {
            const geral = 'não rodou: a guarda da publicação recusou o plano inteiro'
            const passosG: PassoDoEnsaio[] = montado.plano.passos.map((p, i) => ({
              grupo: 'publicar',
              n: i + 1,
              tipo: p.tipo,
              descricao: p.tipo === 'build' ? `build ${p.repositorio}: ${p.comando}` : p.tipo === 'enviar' ? `enviar ${p.origem} → ${p.destino}` : p.comando,
              estado: g.porPasso?.[i + 1] ? 'falhou' : 'simulado',
              motivo: g.porPasso?.[i + 1] ?? geral,
              ms: 0
            }))
            const confsG: ConferenciaDoEnsaio[] = montado.plano.conferir.map((c, i) => ({
              n: i + 1,
              descricao: c.comando ?? c.url ?? '',
              estado: g.porConferencia?.[i + 1] ? 'falhou' : 'simulado',
              motivo: g.porConferencia?.[i + 1] ?? geral,
              ms: 0
            }))
            const todosG = [...passosG, ...confsG]
            const pubG: PublicacaoDoEnsaio = {
              ambiente: alvo.ambiente,
              semPlano: false,
              ok: false,
              passos: passosG,
              conferencias: confsG,
              rodaram: 0,
              simulados: todosG.filter((x) => x.estado === 'simulado').length,
              falharam: todosG.filter((x) => x.estado === 'falhou').length,
              boletim: `a guarda da publicação RECUSARIA este plano depois do merge: ${g.motivo}${g.correcao ? ` ${g.correcao}` : ''}`.slice(0, 3000),
              anotacoes: [],
              motivo: g.motivo.slice(0, 400),
              ms: agora() - t1
            }
            relatorio.publicacoes.push(pubG)
            emitir({ event: 'publicacao-de-ensaio', ambiente: pubG.ambiente, passos: passosG.length, rodaram: 0, simulados: pubG.simulados, falharam: pubG.falharam, conferencias: confsG.length, ok: false, guardaRecusou: true, ms: pubG.ms })
            continue
          }
        }
        let boletim = ''
        try {
          boletim = await publicarDepoisDoMerge(alvo, {
            ficha: (ambiente) => entrada.ficha(ambiente),
            cabecaDoClone: (repositorio) => {
              const pasta = mapaDeCopias[repositorio]
              const r = pasta ? git(pasta, ['rev-parse', 'HEAD']) : null
              return r?.ok ? r.saida.split('\n')[0]! : null
            },
            publicar: (plano) => executor.publicar(plano),
            registrarForaDaBase: (ambiente, base, saida) => anotacoes.push(`${ambiente} registrado FORA da base \`${base}\` (ensaio, nada gravado de verdade): ${saida.slice(0, 300)}`),
            registrarNaBase: (ambiente) => {
              naBase = true
              anotacoes.push(`${ambiente} registrado NA base (ensaio, nada gravado de verdade)`)
            },
            truncar: (texto, limite) => (texto.length > limite ? `${texto.slice(0, limite - 1)}…` : texto)
          })
        } catch (err) {
          erro(`a publicação de ensaio de ${alvo.ambiente} falhou por erro inesperado: ${String((err as Error)?.message ?? err)}`)
        }
        const todos = [...executor.passos, ...executor.conferencias]
        const pub: PublicacaoDoEnsaio = {
          ambiente: alvo.ambiente,
          semPlano: !montado.ok,
          ok: montado.ok ? naBase : null,
          passos: executor.passos,
          conferencias: executor.conferencias,
          rodaram: todos.filter((p) => p.estado === 'rodou').length,
          simulados: todos.filter((p) => p.estado === 'simulado').length,
          falharam: todos.filter((p) => p.estado === 'falhou').length,
          boletim: boletim.trim().slice(0, 3000),
          anotacoes,
          ...(montado.ok ? {} : { motivo: montado.motivo.slice(0, 400) }),
          ms: agora() - t1
        }
        relatorio.publicacoes.push(pub)
        emitir({ event: 'publicacao-de-ensaio', ambiente: pub.ambiente, ...(pub.semPlano ? { semPlano: true } : {}), passos: executor.passos.length, rodaram: pub.rodaram, simulados: pub.simulados, falharam: pub.falharam, conferencias: executor.conferencias.length, ok: pub.ok, ms: pub.ms })
      }
      entrada.aoMeio?.()
      // O documentador confere que a cópia está limpa e na base: o build deixa `dist/` e o link do node_modules. O link sai primeiro (nada segue
      // link), depois a cópia (só ela, descartável) volta ao commit do merge e perde o que o build criou. O que o .gitignore cobre não conta como sujo.
      for (const copia of Object.values(mapaDeCopias)) {
        soltarNodeModules(copia)
        git(copia, ['reset', '-q', '--hard', 'HEAD'])
        git(copia, ['clean', '-fdq'])
      }

      // 3. o documentador em modo ensaio
      const t2 = agora()
      if (!entrada.documentador) {
        relatorio.documentador = { rodou: false, motivo: 'sem documentador (inerte nesta sessão)', tetoEstourado: false, repositorios: [], ms: 0 }
      } else if (restante() <= 0) {
        relatorio.tetoEstourado = true
        relatorio.documentador = { rodou: false, motivo: 'o teto total do ensaio acabou antes do documentador', tetoEstourado: true, repositorios: [], ms: 0 }
      } else {
        const teto = Math.max(1000, Math.min(entrada.tetoDoDocumentadorMs ?? TETO_DO_DOCUMENTADOR_NO_ENSAIO_MS, restante()))
        const dados = {
          slug: entrada.slug,
          pasta: entrada.pastaDaAtividade,
          ensaio: { raiz: copias, repositorios: relatorio.merge.repositorios.filter((r) => r.ok).map((r) => ({ nome: r.nome, pasta: mapaDeCopias[r.nome]!, base: r.base })), tetoMs: teto }
        }
        let guarda: ReturnType<typeof setTimeout> | undefined
        try {
          // A guarda externa dá folga ao teto do próprio documentador: ele aborta a sessão e responde sozinho; a guarda é o cinto.
          const retorno = await Promise.race([
            Promise.resolve(entrada.documentador(dados)),
            new Promise<'guarda'>((fim) => {
              guarda = setTimeout(() => fim('guarda'), teto + (entrada.folgaDaGuardaMs ?? 30_000))
            })
          ])
          if (retorno === 'guarda') {
            relatorio.tetoEstourado = true
            relatorio.documentador = { rodou: true, motivo: 'o documentador não respondeu dentro do teto', tetoEstourado: true, repositorios: [], ms: agora() - t2 }
          } else {
            const r = (retorno ?? null) as RetornoDoDocumentador | null
            relatorio.documentador = { rodou: !!r?.repositorios, ...(r?.repositorios ? {} : { motivo: 'o documentador não devolveu resultado (inerte ou versão antiga)' }), tetoEstourado: !!r?.tetoEstourado, repositorios: r?.repositorios ?? [], ms: agora() - t2 }
            if (r?.tetoEstourado) relatorio.tetoEstourado = true
          }
        } catch (err) {
          erro(`o documentador de ensaio lançou: ${String((err as Error)?.message ?? err)}`)
          relatorio.documentador = { rodou: false, motivo: String((err as Error)?.message ?? err).slice(0, 300), tetoEstourado: false, repositorios: [], ms: agora() - t2 }
        } finally {
          if (guarda) clearTimeout(guarda)
        }
      }
      // O commit do documentador na cópia morre com a limpeza e o diff dele é o único lugar para ler o que o agente escreveria na base de
      // conhecimento: guarda-se ANTES de apagar (15/11, pedido da sessão do documentador). Falha vira linha em `erros`.
      try {
        guardarDiffsDoDocumentador({ relatorio, copias: mapaDeCopias, git, pastas: entrada.pastasDoRelatorio, erro })
      } catch (err) {
        erro(`não consegui guardar o diff do documentador: ${String((err as Error)?.message ?? err)}`)
      }
      emitir({ event: 'documentador-de-ensaio', repositorios: relatorio.documentador.repositorios.map(({ nome, estado }) => ({ nome, estado })), tetoEstourado: relatorio.documentador.tetoEstourado, rodou: relatorio.documentador.rodou, ...(relatorio.documentador.motivo ? { motivo: relatorio.documentador.motivo } : {}), ms: relatorio.documentador.ms })
    } else if (!relatorio.merge.ok) {
      relatorio.documentador = { rodou: false, motivo: 'o merge de ensaio não entrou: o ensaio parou antes da publicação e do documentador', tetoEstourado: false, repositorios: [], ms: 0 }
    }
  } catch (err) {
    erro(`erro inesperado no ensaio: ${String((err as Error)?.message ?? err)}`)
  } finally {
    // 4. a limpeza: o link do node_modules sai ANTES (apagar a cópia nunca segue o link), depois tudo.
    for (const copia of Object.values(mapaDeCopias)) soltarNodeModules(copia)
    try {
      if (!existsSync(marcador)) relatorio.limpeza = { apagado: false, motivo: 'a raiz perdeu o marcador ' + MARCADOR_DO_ENSAIO + ': não apaguei nada' }
      else rmSync(entrada.raiz, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
      if (existsSync(marcador) || !existsSync(entrada.raiz)) relatorio.limpeza = existsSync(entrada.raiz) ? { apagado: false, motivo: 'a pasta do ensaio continua no disco' } : { apagado: true }
    } catch (err) {
      relatorio.limpeza = { apagado: false, motivo: String((err as Error)?.message ?? err).slice(0, 300) }
    }
    relatorio.ms = agora() - inicio
    gravarRelatorioDoEnsaio(entrada.pastasDoRelatorio, relatorio, erro, emitir)
  }
  return relatorio
}

export const TETO_DO_DIFF_BYTES = 400 * 1024

/**
 * Para cada repositório que o documentador ESCREVEU na cópia (`commit` ou `arquivos`), lê o diff (`git show --stat --patch <commit>`; sem commit mas com
 * o HEAD à frente do merge, `git diff <sha do merge>..HEAD`) e grava `documentador-ensaio-<Repo>.diff` em cada pasta do relatório, cortado em 400 KB.
 * Põe o nome do arquivo em `documentador.repositorios[].diff`. Nunca lança: cada falha vira linha em `erros`.
 */
export function guardarDiffsDoDocumentador(a: { relatorio: RelatorioDoEnsaio; copias: Readonly<Record<string, string>>; git: Git; pastas: readonly string[]; erro: (t: string) => void }): void {
  for (const r of a.relatorio.documentador.repositorios) {
    const copia = a.copias[r.nome]
    if (!copia || !(r.commit || r.arquivos?.length)) continue
    try {
      const shaDoMerge = a.relatorio.merge.repositorios.find((m) => m.nome === r.nome)?.sha
      let saida: { ok: boolean; saida: string } | null = null
      if (r.commit) saida = a.git(copia, ['show', '--stat', '--patch', r.commit])
      else {
        const cabeca = a.git(copia, ['rev-parse', 'HEAD'])
        if (shaDoMerge && cabeca.ok && cabeca.saida.split('\n')[0] !== shaDoMerge) saida = a.git(copia, ['diff', `${shaDoMerge}..HEAD`])
      }
      if (!saida) continue
      if (!saida.ok || !saida.saida.trim()) {
        a.erro(`não consegui ler o diff do documentador em ${r.nome}: ${saida.saida.split('\n')[0] || 'saída vazia'}`)
        continue
      }
      let texto = saida.saida
      if (Buffer.byteLength(texto) > TETO_DO_DIFF_BYTES) texto = `${Buffer.from(texto).subarray(0, TETO_DO_DIFF_BYTES).toString('utf8')}

[... diff cortado em ${TETO_DO_DIFF_BYTES / 1024} KB pelo ensaio ...]`
      const nome = `documentador-ensaio-${r.nome.replace(/[^\w.-]/g, '_')}.diff`
      let gravou = 0
      for (const pasta of a.pastas) {
        try {
          mkdirSync(pasta, { recursive: true })
          writeFileSync(join(pasta, nome), `${texto}
`, 'utf8')
          gravou += 1
        } catch (err) {
          a.erro(`não consegui gravar ${nome} em ${pasta}: ${String((err as Error)?.message ?? err)}`)
        }
      }
      if (gravou) r.diff = nome
    } catch (err) {
      a.erro(`diff do documentador em ${r.nome}: ${String((err as Error)?.message ?? err)}`)
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// o relatório
// ---------------------------------------------------------------------------------------------------------------------

const seg = (ms: number): string => `${Math.round(ms / 100) / 10} s`

/** O `ENSAIO.md` curto da rodada. Pura. */
export function textoDoEnsaio(r: RelatorioDoEnsaio): string {
  const L: string[] = [`# Merge de ensaio — ${r.slug}`, '', `Rodou em ${r.em} e levou ${seg(r.ms)}${r.tetoEstourado ? ' (**teto total estourado**)' : ''}. Nada foi enviado a servidor, nada foi empurrado e nada do cliente mudou: as cópias e a homologação falsa foram apagadas${r.limpeza.apagado ? '' : ` (**NÃO**: ${r.limpeza.motivo ?? '?'})`}.`, '']
  L.push('## O que mergeou', '')
  if (!r.rodou && !r.merge.repositorios.length && !r.erros.length) L.push('- o ensaio não rodou: a atividade foi encerrada sem código (nada a mergear)')
  else if (!r.merge.repositorios.length) L.push('- nenhum repositório com branch')
  for (const m of r.merge.repositorios) L.push(`- ${m.ok ? 'ok' : '**FALHOU**'} ${m.nome}: \`${m.branch}\` em \`${m.base ?? '?'}\`${m.sha ? ` → \`${m.sha.slice(0, 7)}\` (${m.modo})` : ''}${m.motivo ? ` — ${m.motivo}` : ''}`)
  L.push('', '## A publicação (homologação falsa)', '')
  for (const p of r.publicacoes) {
    if (p.semPlano) {
      L.push(`- ${p.ambiente ? `\`${p.ambiente}\`: ` : ''}sem plano — ${p.motivo ?? 'a ficha não declara o plano'}`)
      continue
    }
    L.push(`- \`${p.ambiente}\`: ${p.ok ? 'publicada na falsa' : '**NÃO publicou**'} — ${p.rodaram} rodou, ${p.simulados} simulado, ${p.falharam} falhou (${seg(p.ms)})`)
    for (const x of p.passos) {
      L.push(`  - passo ${x.n}${x.grupo === 'voltar' ? ' (volta)' : ''} ${x.estado}: ${x.descricao.slice(0, 120)}${x.motivo ? ` — ${x.motivo.slice(0, 160)}` : ''}`)
      // 16/11 (rodada 8, item 6): a prova de que o build gerou algo e de que o envio copiou algo.
      if (x.tipo === 'build' && x.saida) L.push(`    - saída do build (última linha): ${ultimaLinhaUtil(x.saida).slice(0, 160)}`)
      if (x.tipo === 'enviar' && x.enviados) L.push(`    - enviado: ${x.enviados.arquivos} arquivo(s), ${x.enviados.bytes} bytes`)
    }
    for (const c of p.conferencias) L.push(`  - conferência ${c.n} ${c.estado}: ${c.descricao.slice(0, 120)}${c.motivo ? ` — ${c.motivo.slice(0, 160)}` : ''}`)
  }
  L.push('', '## O documentador', '')
  if (!r.documentador.rodou) L.push(`- não rodou — ${r.documentador.motivo ?? '?'}`)
  for (const d of r.documentador.repositorios) L.push(`- ${d.nome}: ${d.estado}${d.commit ? ` (commit \`${String(d.commit).slice(0, 7)}\`)` : ''}${d.arquivos?.length ? `, ${d.arquivos.length} arquivo(s)` : ''}${d.motivo ? ` — ${d.motivo}` : ''}${d.diff ? ` — diff em \`${d.diff}\`` : ''}`)
  if (r.documentador.tetoEstourado) L.push('- teto estourado')
  if (r.erros.length) L.push('', '## Erros', '', ...r.erros.map((e) => `- ${e}`))
  return `${L.join('\n')}\n`
}

function gravarRelatorioDoEnsaio(pastas: readonly string[], r: RelatorioDoEnsaio, erro: (t: string) => void, emitir: (e: Record<string, unknown>) => void): void {
  const json = `${JSON.stringify(r, null, 2)}\n`
  const md = textoDoEnsaio(r)
  for (const pasta of pastas) {
    try {
      mkdirSync(pasta, { recursive: true })
      writeFileSync(join(pasta, 'ensaio.json'), json, 'utf8')
      writeFileSync(join(pasta, 'ENSAIO.md'), md, 'utf8')
    } catch (err) {
      erro(`não consegui gravar o relatório em ${pasta}: ${String((err as Error)?.message ?? err)}`)
      emitir({ event: 'aviso', tipo: 'rodada-de-teste', texto: `não consegui gravar o ensaio em ${pasta}: ${String((err as Error)?.message ?? err)}` })
    }
  }
}
