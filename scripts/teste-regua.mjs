#!/usr/bin/env node
/**
 * `npm run teste -- …` — o CLI do MODO TESTE (docs/G30-MODO-TESTE.md §3 e §7; decisões do Jean em PENDENCIAS-V2, 28/10):
 * abre uma rodada da atividade de referência sem o Jean, recomeça uma rodada de um instantâneo (só a QA, só o fechamento…),
 * lista as rodadas da régua e compara duas. Copiado para a pasta da ponte na VPS junto com `medir-atividade.mjs`; no PC só
 * grava o pedido e diz o comando (não há tmux).
 *
 *   npm run teste -- iniciar --projeto <apelido> --referencia <ref> [--ate <etapa>] [--ritmo <ms>] [--pasta <pasta do projeto>]
 *   npm run teste -- iniciar --projeto <apelido> --referencia <ref> --desde <etapa> --rodada <N> [--ate <etapa>]   (= etapa)
 *   npm run teste -- etapa --referencia <ref> --rodada <N> --desde <etapa> [--ate <etapa>] [--ritmo <ms>]
 *   npm run teste -- listar --referencia <ref>
 *   npm run teste -- comparar --referencia <ref> --a <N> --b <M>
 *   npm run teste -- fechar --slug <slug> [--motivo <texto>] [--seco]
 *
 * `iniciar` grava `~/mikoshi-ponte/sessoes/arq-<apelido>.pedido.json` no MESMO formato que a web grava (`cmd`, `pedidoBase64`,
 * `mensagemJeanBase64`, `projeto`, `home`) mais `teste: { referencia, desde, ate, ritmoDoDubleMs }` — a ponte completa `rodada`
 * (a próxima livre em `~/regua/<ref>/`) e `regua` — e lança a ponte como o vigia lança (`lancarSessao`, ponte/vigia.mjs). O pedido
 * é o `pedido.md` da referência. A pasta do projeto vem do pedido anterior da mesma chave (o registro de projetos mora no PC,
 * não na VPS) ou de `--pasta`.
 *
 * `etapa` restaura o instantâneo `~/regua/<ref>/rodada-N/instantaneos/<desde>/` numa pasta NOVA `~/atividades/<slug>-teste-M/`
 * (M = a próxima rodada livre; slug, pasta e `teste` trocados no `atividade.json`; o estado é o do instantâneo), cria em cada
 * clone a branch `feat/<novo slug>` — a partir de `sha` quando a rodada tinha commit, senão de `baseSha` com os `diffs`
 * das fases aplicados por cima (num projeto com vários repositórios o diff traz os três com o prefixo do repositório: só os
 * blocos daquele repositório entram, com `-p2`; diff vazio para um repositório não é erro) — faz checkout dela e lança a
 * ponte, que decide a perna pelo estado em disco (G30 §7: "qualquer pasta num estado é um ponto de partida").
 *
 * `fechar` (15/11, rodada 3 da REIN) roda NA VPS e fecha uma rodada de teste travada do jeito que o fim da rodada da ponte fecharia
 * (`fecharRodadaDeTesteTravada`, ponte/ponte-arquiteta.mjs): derruba o ambiente, marca `concluida` com `merge: 'nao-feito-teste'` e arquiva,
 * devolve os clones à base (branches locais ficam), mede, grava MEDICAO.md/medicao.json e a linha da régua ("fechada à mão: <motivo>").
 * Recusa se a sessão tmux da ponte do projeto está de pé ou se a atividade não é de teste; `--seco` só mostra o que faria.
 *
 * Teste seco: `npm run test:teste-regua` (HOME temporário, clones de laboratório, lançador falso).
 */
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const AQUI = dirname(fileURLToPath(import.meta.url))

export const ETAPAS_DESDE = ['spec-aprovada', 'plano-aprovado', 'execucao-fechada', 'qa-aprovada']
export const ETAPAS_ATE = ['spec', 'plano', 'execucao', 'qa', 'fechamento', 'merge']
export const RITMO_PADRAO_DO_DUBLE_MS = 20_000

const b64 = (t) => Buffer.from(String(t ?? ''), 'utf8').toString('base64')
const chaveArquiteta = (apelido) => `arq-${String(apelido).replace(/[^A-Za-z0-9._-]/g, '_')}`

function lerJson(caminho) {
  try {
    return JSON.parse(readFileSync(caminho, 'utf8'))
  } catch {
    return null
  }
}

// --- onde as coisas moram (os mesmos caminhos da ponte: `ponte-arquiteta.mjs`, bloco G30) ------------------------------------

export const pastaDaReferencia = (home, referencia) => join(home, 'regua', referencia)
export const pastaDaRodada = (home, referencia, rodada) => join(pastaDaReferencia(home, referencia), `rodada-${rodada}`)

/** A próxima rodada livre em `~/regua/<ref>/` — a MESMA conta da ponte (`proximaRodada`), para o CLI e ela nunca discordarem. */
export function proximaRodada(home, referencia) {
  let maior = -1
  try {
    for (const nome of readdirSync(pastaDaReferencia(home, referencia))) {
      const m = /^rodada-(\d+)$/.exec(nome)
      if (m) maior = Math.max(maior, Number(m[1]))
    }
  } catch {
    // sem a pasta: primeira rodada
  }
  return maior + 1
}

/** A pasta da referência (pedido.md, gabarito.json): `MIKOSHI_REFERENCIAS`, `<pasta da ponte>/referencias`, `docs/referencias` do cwd, e a do repositório ao lado deste script. */
export function localizarReferencia(referencia, { base, cwd = process.cwd(), env = process.env } = {}) {
  const raizes = [env.MIKOSHI_REFERENCIAS, base ? join(base, 'referencias') : null, join(cwd, 'docs', 'referencias'), resolve(AQUI, '..', 'docs', 'referencias')].filter(Boolean)
  for (const r of raizes) {
    if (existsSync(join(r, referencia, 'pedido.md')) || existsSync(join(r, referencia, 'gabarito.json'))) return join(r, referencia)
  }
  return null
}

/** O `medir-atividade.mjs`: na VPS mora na pasta da ponte; no repositório, ao lado deste script. */
export function localizarMedir({ base, cwd = process.cwd() } = {}) {
  return [base ? join(base, 'medir-atividade.mjs') : null, join(AQUI, 'medir-atividade.mjs'), join(cwd, 'scripts', 'medir-atividade.mjs')].filter(Boolean).find((c) => existsSync(c)) ?? null
}

// --- argumentos ------------------------------------------------------------------------------------------------------------

export function lerArgumentos(argv) {
  const r = { comando: null, opcoes: {} }
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i]
    if (x.startsWith('--')) {
      const nome = x.slice(2)
      const proximo = argv[i + 1]
      if (proximo === undefined || proximo.startsWith('--')) r.opcoes[nome] = true
      else r.opcoes[nome] = argv[++i]
    } else if (!r.comando) r.comando = x
    else throw new Error(`argumento a mais: ${x}`)
  }
  return r
}

const AJUDA = `npm run teste -- <comando> [opções]

  iniciar  --projeto <apelido> --referencia <ref> [--ate <etapa>] [--ritmo <ms>] [--pasta <pasta do projeto>]
           grava o pedido.json da sessão (com o pedido.md da referência e a marca de teste) e lança a ponte;
           com --desde <etapa> --rodada <N> faz o mesmo que "etapa".
  etapa    --referencia <ref> --rodada <N> --desde <etapa> [--ate <etapa>] [--ritmo <ms>]
           restaura o instantâneo da etapa (${ETAPAS_DESDE.join(' | ')}) da rodada N numa atividade nova
           (~/atividades/<slug>-teste-M), recria as branches nos clones e lança a ponte.
  listar   --referencia <ref>          as rodadas da régua, com o placar.
  comparar --referencia <ref> --a <N> --b <M>   o "medir --contra" entre duas rodadas.
  fechar   --slug <slug> [--motivo <texto>] [--seco]
           na VPS: fecha uma rodada de teste travada (ambiente, estado, clones, medição e régua). Recusa com a sessão da ponte de pé.

  --ate: ${ETAPAS_ATE.join(' | ')} (padrão merge = a rodada inteira). --ritmo: ms por cartão do dublê (padrão ${RITMO_PADRAO_DO_DUBLE_MS}).
`

// --- a marca e o pedido --------------------------------------------------------------------------------------------------------

/** A marca de teste do pedido (`rodada` fica para a ponte, que escolhe a próxima livre). */
export function marcaDeTeste({ referencia, desde = 'inicio', ate = 'merge', ritmo }) {
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(String(referencia ?? ''))) throw new Error('--referencia: o nome da referência (docs/referencias/<ref>/)')
  if (desde !== 'inicio' && !ETAPAS_DESDE.includes(desde)) throw new Error(`--desde: inicio ou ${ETAPAS_DESDE.join(' | ')}`)
  if (!ETAPAS_ATE.includes(ate)) throw new Error(`--ate: ${ETAPAS_ATE.join(' | ')}`)
  const ritmoDoDubleMs = ritmo === undefined ? RITMO_PADRAO_DO_DUBLE_MS : Number(ritmo)
  if (!Number.isInteger(ritmoDoDubleMs) || ritmoDoDubleMs < 0) throw new Error('--ritmo: milissegundos, inteiro a partir de 0')
  return { referencia, desde, ate, ritmoDoDubleMs }
}

/**
 * O `pedido.json` da sessão, no formato da web (`trabalho.ts`, `entregarAArquiteta`): reusa o anterior da mesma chave (é ele que
 * sabe a pasta do projeto e os repositórios — o registro de projetos mora no PC) e troca o pedido, a mensagem literal e a marca.
 * Sem anterior, `--pasta` dá a pasta do projeto.
 */
export function montarPedido({ anterior, apelido, pasta, home, texto, teste }) {
  const projeto = anterior?.projeto?.pasta ? { ...anterior.projeto, apelido: anterior.projeto.apelido ?? apelido } : pasta ? { apelido, pasta } : null
  if (!projeto) throw new Error(`não sei onde o projeto "${apelido}" mora: não há ${chaveArquiteta(apelido)}.pedido.json anterior em ~/mikoshi-ponte/sessoes/ — passe --pasta <pasta do projeto na VPS>`)
  const pedido = {
    ...(anterior ?? {}),
    cmd: 'iniciar',
    pedidoBase64: b64(texto),
    mensagemJeanBase64: b64(texto),
    projeto,
    home: anterior?.home ?? home,
    teste
  }
  // A resposta prévia e os modos são de outra sessão: não entram numa rodada de teste.
  delete pedido.respostaPrevia
  delete pedido.modo
  delete pedido.documentoBase64
  delete pedido.planoBase64
  return pedido
}

// --- os diffs por repositório (projeto com vários repositórios) ---------------------------------------------------------------

/**
 * Os blocos `diff --git` de um `fases/fase-N.diff` que pertencem a UM repositório, pelo prefixo `<nome>/` do caminho (é como a
 * ponte grava o diff de uma atividade multi-repo: `a/Ctrle7Api/app/...`). Devolve `{ texto, strip }`: os blocos do repositório
 * para `git apply -p<strip>` (2, tirando `a/` e o prefixo) — ou, quando NENHUM bloco do diff tem prefixo de repositório
 * (projeto de uma pasta só), o diff inteiro com strip 1. Texto vazio = nada deste repositório neste diff (não é erro).
 */
export function diffDoRepositorio(diff, nome, nomesDosRepositorios = [nome]) {
  const texto = String(diff ?? '')
  if (!texto.trim()) return { texto: '', strip: 1 }
  const partes = texto.split(/^(?=diff --git )/m).filter((p) => p.trim())
  const prefixoDe = (bloco) => /^diff --git a\/([^/\s]+)\//.exec(bloco)?.[1] ?? null
  const comPrefixo = partes.some((p) => nomesDosRepositorios.includes(prefixoDe(p)))
  // Nenhum bloco com prefixo de repositório: num projeto de uma pasta só é o diff inteiro (-p1); com vários, não é de ninguém.
  if (!comPrefixo) return { texto: nomesDosRepositorios.length > 1 ? '' : texto, strip: 1 }
  const meus = partes.filter((p) => prefixoDe(p) === nome)
  return { texto: meus.join(''), strip: 2 }
}

const git = (pasta, args, extra = {}) =>
  execFileSync('git', ['-C', pasta, ...args], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, ...extra })

/**
 * Recria a branch da rodada nova num clone, a partir do instantâneo: `git branch <nova> <sha ?? baseSha>`, checkout, e os diffs
 * aplicados sobre a árvore quando a rodada de origem não tinha commit (`sha` nulo). Árvore suja recusa (o trabalho de alguém
 * ficaria por baixo). Devolve as linhas do relato.
 */
export function restaurarClone({ repositorio, nova, pastaDaAtividade, nomesDosRepositorios }) {
  const { nome, pasta, sha, baseSha, diffs = [] } = repositorio
  const linhas = []
  if (!pasta || !existsSync(pasta)) throw new Error(`${nome}: o clone ${pasta ?? '(sem pasta)'} não existe`)
  const sujo = git(pasta, ['status', '--porcelain']).trim()
  if (sujo) throw new Error(`${nome}: a árvore de ${pasta} tem mudança sem commit — limpe antes de restaurar:\n${sujo}`)
  const ponto = sha ?? baseSha
  if (!ponto) throw new Error(`${nome}: o instantâneo não tem sha nem baseSha — não sei de onde a branch nasce`)
  try {
    git(pasta, ['fetch', '-q', 'origin'], { timeout: 60_000 })
  } catch {
    linhas.push(`- ${nome}: não consegui buscar o remoto (seguindo com o que o clone tem)`)
  }
  if (git(pasta, ['branch', '--list', nova]).trim()) throw new Error(`${nome}: a branch ${nova} já existe no clone ${pasta}`)
  // Onde o clone estava (para o desfazer de `etapa` devolvê-lo, se outro repositório falhar depois deste).
  repositorio.antes = git(pasta, ['rev-parse', '--abbrev-ref', 'HEAD']).trim() || null
  if (repositorio.antes === 'HEAD') repositorio.antes = git(pasta, ['rev-parse', 'HEAD']).trim()
  git(pasta, ['branch', nova, ponto])
  git(pasta, ['checkout', '-q', nova])
  linhas.push(`- ${nome}: branch \`${nova}\` criada em ${ponto.slice(0, 7)} (${sha ? 'o commit da rodada' : 'a base'}) e em uso no clone`)
  if (!sha) {
    let aplicados = 0
    for (const rel of diffs) {
      const arquivo = join(pastaDaAtividade, rel)
      if (!existsSync(arquivo)) {
        linhas.push(`- ${nome}: ${rel} não está na pasta restaurada — pulado`)
        continue
      }
      const { texto, strip } = diffDoRepositorio(readFileSync(arquivo, 'utf8'), nome, nomesDosRepositorios)
      if (!texto.trim()) continue
      git(pasta, ['apply', `-p${strip}`, '--whitespace=nowarn', '-'], { input: texto })
      aplicados++
    }
    linhas.push(`- ${nome}: ${aplicados} diff(s) de fase aplicado(s) sobre a base (árvore sem commit, como na rodada de origem)`)
  }
  return linhas
}

// --- os comandos -------------------------------------------------------------------------------------------------------------

function lancadorPadrao(base) {
  return async (chave, opcoes) => {
    // O lançador do vigia (`lancarSessao`): tmux na VPS. Importado só aqui, sem rodar o `main()` do vigia.
    process.env.MIKOSHI_VIGIA_SEM_MAIN = '1'
    const vigia = await import(pathToFileURL(existsSync(join(base, 'vigia.mjs')) ? join(base, 'vigia.mjs') : resolve(AQUI, '..', 'ponte', 'vigia.mjs')).href)
    let temTmux = true
    try {
      execFileSync('tmux', ['-V'], { stdio: 'ignore' })
    } catch {
      temTmux = false
    }
    // Sem tmux (o PC): só grava o pedido e diz o comando — é o Jean (ou a VPS) quem lança.
    const r = vigia.lancarSessao(chave, { ...opcoes, ...(temTmux ? {} : { tmux: () => {} }) })
    return { ...r, soGravou: !temTmux }
  }
}

export async function iniciar(op, ctx) {
  const { home, base, escrever, lancar } = ctx
  if (op.desde && op.desde !== 'inicio') return etapa({ ...op }, ctx)
  const apelido = op.projeto
  if (!apelido || apelido === true) throw new Error('--projeto <apelido> é obrigatório')
  const teste = marcaDeTeste({ referencia: op.referencia, ate: op.ate ?? 'merge', ritmo: op.ritmo })
  const pastaRef = localizarReferencia(teste.referencia, { base, cwd: ctx.cwd, env: ctx.env })
  if (!pastaRef || !existsSync(join(pastaRef, 'pedido.md'))) throw new Error(`não achei o pedido.md da referência "${teste.referencia}" (MIKOSHI_REFERENCIAS, <ponte>/referencias ou docs/referencias)`)
  const texto = readFileSync(join(pastaRef, 'pedido.md'), 'utf8').trim()
  // 02/11: o ponto de partida da referência (`inicio.json`: { "repositorios": { "<nome>": "<sha>" } }) — sem ele a rodada lê o
  // código de hoje, que já pode ter a funcionalidade pronta. A ponte põe cada clone no commit, com o HEAD solto, antes do discovery.
  const arquivoInicio = lerJson(join(pastaRef, 'inicio.json'))
  const inicio = arquivoInicio?.repositorios
  if (inicio && typeof inicio === 'object' && Object.keys(inicio).length) teste.inicio = { ...inicio }
  // A data da referência: a sessão não vê as atividades arquivadas depois dela (a rodada da GET /clientes viu a real e fechou sem SPEC).
  if (typeof arquivoInicio?.data === 'string' && Number.isFinite(Date.parse(arquivoInicio.data))) teste.corte = arquivoInicio.data
  const chave = chaveArquiteta(apelido)
  const anterior = lerJson(join(base, 'sessoes', `${chave}.pedido.json`))
  const pedido = montarPedido({ anterior, apelido, pasta: typeof op.pasta === 'string' ? op.pasta : null, home, texto, teste })
  const viva = await atividadeVivaDoProjeto(home, pedido.projeto.apelido, base)
  if (viva) throw new Error(`já existe uma atividade viva em "${pedido.projeto.apelido}" (${viva.slug}, ${viva.estado}) — conclua ou cancele antes de abrir uma rodada de teste`)
  // 08/11: o modelo da PO e da Arquiteta é o da plataforma (Opus 5.5); o fixo antigo fazia a rodada inteira delas no Opus 5.
  const r = await lancar(chave, { modelo: 'claude-opus-5-5', sessao: '', pedido })
  if (!r.ok) throw new Error(`não consegui lançar a ponte: ${r.motivo}`)
  const rodada = proximaRodada(home, teste.referencia)
  if (teste.inicio) escrever(`Ponto de partida fixo: ${Object.entries(teste.inicio).map(([repo, sha]) => `${repo}@${String(sha).slice(0, 7)}`).join(', ')}${teste.corte ? ` · o mundo termina em ${teste.corte}` : ''}\n`)
  escrever(`Rodada de teste da referência ${teste.referencia} (a ponte vai numerá-la ${rodada}; desde ${teste.desde}, até ${teste.ate}, dublê a cada ${teste.ritmoDoDubleMs} ms)\n`)
  escrever(`  pedido: ${r.pedido ?? join(base, 'sessoes', `${chave}.pedido.json`)}\n`)
  escrever(r.soGravou ? `  sem tmux aqui: o pedido está gravado; na VPS, lance com\n    ${r.comando}\n` : `  ponte lançada: ${r.comando}\n`)
  return 0
}

/**
 * A atividade viva do projeto NESTA máquina. A rodada de teste sempre roda na VPS, e num projeto com executor `~/atividades` guarda
 * também o ESPELHO das atividades de instância (`pista` ausente ou diferente de `vps`): elas rodam no notebook e não ocupam a pista
 * da VPS — antes uma delas bloqueava abrir a rodada. A regra da pista é a de `ponte/chave-da-sessao.mjs` (`pistaDaAtividade`, a mesma
 * de `soPistaVps` na ponte): importada de ao lado da ponte implantada ou de `../ponte/` no repositório (este script é copiado solto
 * para a pasta da ponte, então um import estático de `./chave-da-sessao.mjs` não valeria nas duas árvores). Projeto sem executor: todas contam.
 */
async function atividadeVivaDoProjeto(home, apelido, base) {
  const raiz = join(home, 'atividades')
  const dir = base && existsSync(join(base, 'chave-da-sessao.mjs')) ? base : resolve(AQUI, '..', 'ponte')
  const { executorDe, pistaEfetiva } = await import(pathToFileURL(join(dir, 'chave-da-sessao.mjs')).href)
  const executor = executorDe(home, apelido)
  try {
    for (const nome of readdirSync(raiz)) {
      const a = lerJson(join(raiz, nome, 'atividade.json'))
      if (a?.apelido === apelido && !['concluida', 'cancelada', 'registrada'].includes(a.estado) && pistaEfetiva(executor, a.pista) !== 'instancia') return a
    }
  } catch {
    // sem ~/atividades: nenhuma viva
  }
  return null
}

export async function etapa(op, ctx) {
  const { home, base, escrever, lancar } = ctx
  const desde = op.desde
  if (!ETAPAS_DESDE.includes(desde)) throw new Error(`--desde: ${ETAPAS_DESDE.join(' | ')}`)
  const rodadaDeOrigem = Number(op.rodada)
  if (!Number.isInteger(rodadaDeOrigem) || rodadaDeOrigem < 0) throw new Error('--rodada <N>: a rodada de onde vem o instantâneo')
  const teste = marcaDeTeste({ referencia: op.referencia, desde, ate: op.ate ?? 'merge', ritmo: op.ritmo })
  const pastaDoInstantaneo = join(pastaDaRodada(home, teste.referencia, rodadaDeOrigem), 'instantaneos', desde)
  const instantaneo = lerJson(join(pastaDoInstantaneo, 'instantaneo.json'))
  if (!instantaneo || !existsSync(join(pastaDoInstantaneo, 'atividade', 'atividade.json'))) {
    throw new Error(`não há instantâneo "${desde}" da rodada ${rodadaDeOrigem} em ${pastaDoInstantaneo} (precisa de instantaneo.json e atividade/)`)
  }
  const original = lerJson(join(pastaDoInstantaneo, 'atividade', 'atividade.json'))
  if (!original?.slug || !original.apelido) throw new Error('o atividade.json do instantâneo não tem slug/apelido')
  const apelido = typeof op.projeto === 'string' ? op.projeto : original.apelido
  const viva = await atividadeVivaDoProjeto(home, apelido, base)
  if (viva) throw new Error(`já existe uma atividade viva em "${apelido}" (${viva.slug}, ${viva.estado}) — conclua ou cancele antes de restaurar uma etapa`)

  const rodada = proximaRodada(home, teste.referencia)
  const slug = `${original.slug.replace(/-teste-\d+$/, '')}-teste-${rodada}`
  const pasta = join(home, 'atividades', slug)
  if (existsSync(pasta) || existsSync(join(home, 'backlog', slug))) throw new Error(`já existe ${slug} em atividades/ ou backlog/`)
  // 02/11: nenhum nome de branch cita a plataforma (era `mikoshi/<slug>`).
  const nova = `feat/${slug}`
  const marca = { ...teste, rodada, regua: pastaDaRodada(home, teste.referencia, rodada) }
  // A pasta da rodada na régua nasce AGORA: é ela que reserva o número (a próxima `etapa`/`iniciar` conta a partir daqui), mesmo
  // que a rodada morra antes do primeiro marco. A ponte faz o mesmo ao subir com a marca.
  mkdirSync(marca.regua, { recursive: true })

  // 1. a pasta: cópia do instantâneo com slug, pasta, teste e branches trocados; sessões dos papéis e restos da rodada de origem fora.
  mkdirSync(join(home, 'atividades'), { recursive: true })
  cpSync(join(pastaDoInstantaneo, 'atividade'), pasta, { recursive: true })
  for (const resto of ['sessao.jsonl', 'medicao.json', 'MEDICAO.md', 'JUIZ.md', 'preview.json', 'preview-ativo.json']) rmSync(join(pasta, resto), { force: true })
  const a = { ...original, slug, pasta, teste: marca, estado: original.estado }
  delete a.merge
  delete a.concluidaEm
  delete a.sessoes
  delete a.sessaoExecutor
  if (a.branch) a.branch = nova
  if (a.branches) a.branches = Object.fromEntries(Object.keys(a.branches).map((n) => [n, nova]))
  a.restauradoDe = { referencia: teste.referencia, rodada: rodadaDeOrigem, etapa: desde, slug: original.slug, em: new Date().toISOString() }
  writeFileSync(join(pasta, 'atividade.json'), `${JSON.stringify(a, null, 2)}\n`, 'utf8')

  // 2. as branches em cada clone (um repositório que falha desfaz o que já foi feito: pasta e branches).
  const repositorios = Array.isArray(instantaneo.repositorios) ? instantaneo.repositorios : []
  const chave = chaveArquiteta(apelido)
  const anterior = lerJson(join(base, 'sessoes', `${chave}.pedido.json`))
  // A pasta do clone: a do instantâneo (o caminho da VPS), ou a do pedido anterior quando o nome bate (clone que mudou de lugar).
  const pastaDoClone = (r) => anterior?.projeto?.repositorios?.find((x) => x.nome === r.nome)?.pasta ?? (repositorios.length === 1 && anterior?.projeto?.pasta && !anterior.projeto.repositorios?.length ? anterior.projeto.pasta : null) ?? r.pasta
  const nomes = repositorios.map((r) => r.nome)
  const relato = []
  const feitos = []
  try {
    for (const r of repositorios) {
      const repo = { ...r, pasta: pastaDoClone(r) }
      if (!repo.branch && !repo.sha && !repo.baseSha) {
        relato.push(`- ${repo.nome}: sem branch nem sha no instantâneo (a rodada de origem não tocou este repositório) — nada a restaurar`)
        continue
      }
      relato.push(...restaurarClone({ repositorio: repo, nova, pastaDaAtividade: pasta, nomesDosRepositorios: nomes }))
      feitos.push(repo)
    }
  } catch (err) {
    // Desfaz nos clones já restaurados: a árvore volta ao que era (ela estava LIMPA antes — `restaurarClone` recusa suja — então o
    // `clean` só tira o que os diffs puseram), o clone volta para onde estava e a branch nova some.
    for (const f of feitos) {
      try {
        git(f.pasta, ['checkout', '-q', '--', '.'])
        git(f.pasta, ['clean', '-fdq'])
        git(f.pasta, ['checkout', '-q', f.antes ?? f.sha ?? f.baseSha])
        git(f.pasta, ['branch', '-D', nova])
      } catch {
        // o relato do erro original é o que importa
      }
    }
    rmSync(pasta, { recursive: true, force: true })
    rmSync(marca.regua, { recursive: true, force: true })
    throw err
  }
  if (a.branches) {
    // Só os repositórios que de fato ganharam branch ficam no mapa (os outros a atividade não tocou).
    a.branches = Object.fromEntries(feitos.map((f) => [f.nome, nova]))
    writeFileSync(join(pasta, 'atividade.json'), `${JSON.stringify(a, null, 2)}\n`, 'utf8')
  }

  // 3. o pedido e a ponte.
  const pastaRef = localizarReferencia(teste.referencia, { base, cwd: ctx.cwd, env: ctx.env })
  const literal = pastaRef && existsSync(join(pastaRef, 'pedido.md')) ? readFileSync(join(pastaRef, 'pedido.md'), 'utf8').trim() : (original.objetivo ?? original.titulo)
  const textoDaRetomada =
    `Rodada de teste ${rodada} da referência "${teste.referencia}", restaurada do instantâneo "${desde}" da rodada ${rodadaDeOrigem} (G30 §7). ` +
    `A atividade "${a.titulo}" (\`${slug}\`) está no estado "${a.estado}", em ${pasta}; as branches dos repositórios são \`${nova}\` e já estão nos clones. ` +
    `Sua memória é a pasta da atividade: leia o que está lá e continue de onde a etapa parou, sem refazer o que já está ok. O pedido original do Jean:\n\n${literal}`
  const pedido = montarPedido({ anterior, apelido, pasta: anterior?.projeto?.pasta ?? (typeof op.pasta === 'string' ? op.pasta : null), home, texto: textoDaRetomada, teste: marca })
  pedido.mensagemJeanBase64 = b64(literal)
  const modelo = ['spec-aprovada'].includes(desde) || a.estado === 'revisao' || a.estado === 'aguardando-merge' ? 'claude-opus-5-5' : 'claude-sonnet-5-5'
  const r = await lancar(chave, { modelo, sessao: '', pedido })
  if (!r.ok) throw new Error(`a pasta e as branches estão restauradas, mas não consegui lançar a ponte: ${r.motivo}`)
  escrever(`Rodada ${rodada} da referência ${teste.referencia}, desde "${desde}" (instantâneo da rodada ${rodadaDeOrigem}), até ${teste.ate}\n  atividade: ${pasta} (estado ${a.estado})\n${relato.join('\n')}\n  pedido: ${r.pedido ?? ''}\n`)
  escrever(r.soGravou ? `  sem tmux aqui: o pedido está gravado; na VPS, lance com\n    ${r.comando}\n` : `  ponte lançada: ${r.comando}\n`)
  return 0
}

function tmuxVivo(nome) {
  try {
    execFileSync('tmux', ['has-session', '-t', nome], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

/**
 * As dependências do `fechar` na VPS: a pasta da ponte (onde moram `ponte-arquiteta.mjs` e os bundles; no repositório, `ponte/`). O
 * `ponte-arquiteta.mjs` liga o stdin ao importar (é um processo de sessão): o CLI o solta logo depois, para não ficar pendurado.
 */
async function carregarParaFechar(base, { home, projeto }) {
  const dir = [base, resolve(AQUI, '..', 'ponte'), AQUI].find((d) => existsSync(join(d, 'ponte-arquiteta.mjs')))
  if (!dir) throw new Error(`não achei ponte-arquiteta.mjs em ${base} nem em ponte/ — o fechar roda na VPS (ou com a ponte construída: npm run build:ponte)`)
  const importar = (arquivo) => import(pathToFileURL(join(dir, arquivo)).href)
  const ponte = await importar('ponte-arquiteta.mjs')
  try {
    process.stdin.destroy()
  } catch {
    // sem stdin para soltar
  }
  const arquiteta = await importar('arquiteta.bundle.mjs')
  const agentes = await importar('agentes.bundle.mjs')
  if (typeof agentes.AtividadeService !== 'function') throw new Error('agentes.bundle.mjs sem AtividadeService')
  // A VPN da atividade: o `ambiente.mjs` é o que o fim normal da atividade usa (`vpnFimDaAtividade`). Sem ele (checkout sem a ponte), o fechar avisa em vez de calar.
  let vpn = null
  try {
    const amb = await importar('ambiente.mjs')
    if (typeof amb.vpnFimDaAtividade === 'function' && typeof amb.vpnDoProjeto === 'function') vpn = { tipo: (pasta) => amb.vpnDoProjeto(pasta).tipo, derrubar: amb.vpnFimDaAtividade }
  } catch {
    vpn = null
  }
  return {
    fecharRodada: ponte.fecharRodadaDeTesteTravada,
    vpn,
    svc: new agentes.AtividadeService({ home, projeto: { apelido: projeto.apelido, pasta: projeto.pasta }, aoMudar: () => {} }),
    ferramentas: { devolverClonesABase: arquiteta.devolverClonesABase },
    derrubarAmbiente: typeof arquiteta.derrubarAmbienteDaAtividade === 'function' ? arquiteta.derrubarAmbienteDaAtividade : null
  }
}

export async function fechar(op, ctx) {
  const { home, base, escrever } = ctx
  const slug = op.slug
  if (!slug || slug === true || !/^[\w.-]+$/.test(slug)) throw new Error('--slug <slug> é obrigatório (o slug da atividade de teste, em ~/atividades ou ~/backlog)')
  const pasta = [join(home, 'atividades', slug), join(home, 'backlog', slug)].find((p) => existsSync(join(p, 'atividade.json')))
  if (!pasta) throw new Error(`não achei ${slug} em ${join(home, 'atividades')} nem em ${join(home, 'backlog')}`)
  const atividade = lerJson(join(pasta, 'atividade.json'))
  // Recusa 1: só rodada de teste. Atividade de verdade fecha por concluir_atividade (com o merge do Jean), nunca por aqui.
  if (!atividade?.teste) throw new Error(`${slug} não é uma atividade de teste (sem a marca teste no atividade.json) — este comando só fecha rodada de teste`)
  const apelido = atividade.apelido
  if (!apelido) throw new Error(`o atividade.json de ${slug} não tem apelido do projeto`)
  const chave = chaveArquiteta(apelido)
  // Recusa 2: a ponte do projeto ainda de pé — fechar por fora enquanto ela anda faria as duas escreverem na mesma pasta.
  const sessaoTmux = `mikoshi-${chave}`
  if ((ctx.tmuxVivo ?? tmuxVivo)(sessaoTmux)) {
    throw new Error(`a sessão da ponte "${sessaoTmux}" está de pé: pare-a antes (tmux kill-session -t ${sessaoTmux}) ou deixe a rodada terminar sozinha. Nada foi feito.`)
  }
  const anterior = lerJson(join(base, 'sessoes', `${chave}.pedido.json`))
  const projeto = anterior?.projeto
  if (!projeto?.pasta) throw new Error(`não sei onde o projeto "${apelido}" mora: não há ${chave}.pedido.json em ${join(base, 'sessoes')}`)
  const motivo = typeof op.motivo === 'string' && op.motivo.trim() ? op.motivo.trim() : 'rodada travada'
  const seco = !!op.seco
  const deps = await (ctx.carregarParaFechar ?? carregarParaFechar)(base, { home, projeto })
  const r = await deps.fecharRodada({
    home,
    base,
    projeto,
    slug,
    motivo,
    seco,
    svc: deps.svc,
    ferramentas: deps.ferramentas,
    derrubarAmbiente: deps.derrubarAmbiente,
    vpn: deps.vpn ?? null,
    jsonlDaSessao: join(base, 'sessoes', `${chave}.jsonl`),
    arquivoDaPergunta: join(base, 'sessoes', `${chave}.pergunta.json`)
  })
  escrever(`${seco ? 'Fechar (seco)' : 'Fechar'} ${slug}\n${r.linhas.join('\n')}\n`)
  if (!r.ok) throw new Error(r.erro ?? 'não consegui fechar a rodada')
  if (!seco) escrever(`Rodada fechada: ${r.pasta}. As branches da rodada ficam só nos clones (sem push).\n`)
  return 0
}

/** As rodadas da régua de uma referência: número, pasta, `medicao.json` (se houver) e as etapas com instantâneo. */
export function rodadasDaReferencia(home, referencia) {
  const raiz = pastaDaReferencia(home, referencia)
  let nomes = []
  try {
    nomes = readdirSync(raiz)
  } catch {
    return []
  }
  return nomes
    .map((n) => /^rodada-(\d+)$/.exec(n))
    .filter(Boolean)
    .map((m) => Number(m[1]))
    .sort((x, y) => x - y)
    .map((rodada) => {
      const pasta = pastaDaRodada(home, referencia, rodada)
      let instantaneos = []
      try {
        instantaneos = readdirSync(join(pasta, 'instantaneos')).filter((e) => existsSync(join(pasta, 'instantaneos', e, 'instantaneo.json')))
      } catch {
        instantaneos = []
      }
      return { rodada, pasta, medicao: lerJson(join(pasta, 'medicao.json')), instantaneos }
    })
}

export function listar(op, { home, escrever }) {
  if (!op.referencia || op.referencia === true) throw new Error('--referencia <ref> é obrigatório')
  const rodadas = rodadasDaReferencia(home, op.referencia)
  if (!rodadas.length) {
    escrever(`nenhuma rodada em ${pastaDaReferencia(home, op.referencia)}\n`)
    return 0
  }
  const n = (v, f = String) => (typeof v === 'number' && Number.isFinite(v) ? f(v) : 'n/d')
  escrever(`Régua — ${op.referencia} (${pastaDaReferencia(home, op.referencia)})\n`)
  escrever('rodada  parou em           placar      custo      min s/ espera  cartões  desde            instantâneos\n')
  for (const r of rodadas) {
    const c = r.medicao?.cabecalho ?? null
    const t = r.medicao?.rodadaDeTeste ?? null
    const placar = r.medicao?.gabarito?.placar?.texto ?? (r.medicao ? 'sem gabarito' : 'sem medição')
    escrever(
      `${String(r.rodada).padEnd(7)} ${`${t?.paradoEm ?? '—'}${t?.fechadaAMao ? ' (à mão)' : ''}`.padEnd(18)} ${placar.padEnd(11)} ${n(c?.custo?.totalUsd, (v) => `US$ ${v.toFixed(2)}`).padEnd(10)} ${n(c?.duracaoSemEsperaMs, (v) => String(Math.round(v / 60000))).padEnd(14)} ${n(c?.cartoesAoJean?.total).padEnd(8)} ${String(t?.desde ?? '—').padEnd(16)} ${r.instantaneos.join(', ') || '—'}\n`
    )
  }
  const regua = join(pastaDaReferencia(home, op.referencia), 'REGUA.md')
  if (existsSync(regua)) escrever(`\n${readFileSync(regua, 'utf8')}`)
  return 0
}

/** A pasta da atividade de uma rodada, pelo `medicao.json` (slug) — no backlog, ou viva ainda. */
function pastaDaAtividadeDaRodada(home, rodada) {
  const slug = rodada.medicao?.rodadaDeTeste?.slug
  if (!slug) return null
  return [join(home, 'backlog', slug), join(home, 'atividades', slug)].find((p) => existsSync(join(p, 'atividade.json'))) ?? null
}

export async function comparar(op, { home, base, escrever, cwd, env }) {
  if (!op.referencia || op.referencia === true) throw new Error('--referencia <ref> é obrigatório')
  const A = Number(op.a)
  const B = Number(op.b)
  if (!Number.isInteger(A) || !Number.isInteger(B)) throw new Error('--a <N> --b <M>: as duas rodadas a comparar')
  const rodadas = rodadasDaReferencia(home, op.referencia)
  const ra = rodadas.find((r) => r.rodada === A)
  const rb = rodadas.find((r) => r.rodada === B)
  if (!ra || !rb) throw new Error(`rodada ${!ra ? A : B} não existe em ${pastaDaReferencia(home, op.referencia)}`)
  const medir = localizarMedir({ base, cwd })
  const pa = pastaDaAtividadeDaRodada(home, ra)
  const pb = pastaDaAtividadeDaRodada(home, rb)
  if (medir && pa && pb) {
    // O `--contra` de verdade, sobre as duas pastas.
    const saida = execFileSync(process.execPath, [medir, pa, '--contra', pb], { encoding: 'utf8', env: { ...env, HOME: home, MIKOSHI_RAIZ: home }, maxBuffer: 64 * 1024 * 1024 })
    escrever(`medir ${A} --contra ${B}\n${saida}`)
    return 0
  }
  // Sem as pastas (a rodada 0, reconstruída; uma atividade apagada): os números do cabeçalho dos dois medicao.json, lado a lado.
  if (!ra.medicao || !rb.medicao) throw new Error(`sem medicao.json na rodada ${!ra.medicao ? A : B} — não há o que comparar`)
  const mod = medir ? await import(pathToFileURL(medir).href) : null
  const linhas = mod?.numerosDoCabecalho ? mod.numerosDoCabecalho(ra.medicao).map(([rotulo, va, f], i) => [rotulo, va, mod.numerosDoCabecalho(rb.medicao)[i]?.[1] ?? null, f]) : []
  escrever(`rodada ${A} × rodada ${B} (pelos medicao.json; as pastas das atividades não estão aqui)\n`)
  for (const [rotulo, va, vb, f] of linhas) {
    const fmt = (v) => (v === null || v === undefined ? 'n/d' : f ? f(v) : String(v))
    escrever(`${rotulo.padEnd(40)} ${fmt(va).padStart(14)} ${fmt(vb).padStart(14)}\n`)
  }
  const pa2 = ra.medicao.gabarito?.placar?.texto ?? 'sem gabarito'
  const pb2 = rb.medicao.gabarito?.placar?.texto ?? 'sem gabarito'
  escrever(`${'placar do gabarito'.padEnd(40)} ${pa2.padStart(14)} ${pb2.padStart(14)}\n`)
  return 0
}

/** O ponto de entrada, injetável para o teste seco: `home`, `base` (a pasta da ponte), `lancar(chave, opções)`, `escrever`; no `fechar`, `tmuxVivo(nome)` e `carregarParaFechar(base, { home, projeto })`. */
export async function executar(argv, { home = process.env.HOME || homedir(), base = null, cwd = process.cwd(), env = process.env, escrever = (t) => process.stdout.write(t), lancar = null, tmuxVivo: tmuxVivoInjetado = null, carregarParaFechar: carregarInjetado = null } = {}) {
  const { comando, opcoes } = lerArgumentos(argv)
  const baseDaPonte = base ?? join(home, 'mikoshi-ponte')
  const ctx = { home, base: baseDaPonte, cwd, env, escrever, lancar: lancar ?? lancadorPadrao(baseDaPonte), tmuxVivo: tmuxVivoInjetado, carregarParaFechar: carregarInjetado }
  if (!comando || comando === 'ajuda' || opcoes.ajuda || opcoes.help) {
    escrever(AJUDA)
    return comando ? 0 : 2
  }
  if (comando === 'iniciar') return iniciar(opcoes, ctx)
  if (comando === 'etapa') return etapa(opcoes, ctx)
  if (comando === 'listar') return listar(opcoes, ctx)
  if (comando === 'comparar') return comparar(opcoes, ctx)
  if (comando === 'fechar') return fechar(opcoes, ctx)
  throw new Error(`comando desconhecido: ${comando}\n${AJUDA}`)
}

function ehChamadaDireta() {
  const argv1 = process.argv[1]
  if (!argv1) return false
  try {
    return import.meta.url === pathToFileURL(argv1).href
  } catch {
    return false
  }
}

if (ehChamadaDireta()) {
  executar(process.argv.slice(2))
    .then((codigo) => {
      process.exitCode = codigo
    })
    .catch((err) => {
      process.stderr.write(`teste: ${err instanceof Error ? err.message : String(err)}\n`)
      process.exitCode = 2
    })
}
