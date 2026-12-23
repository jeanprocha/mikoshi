#!/usr/bin/env node
/**
 * SIMULAÇÃO LOCAL do G.29 (docs/PLANO-G29.md, passo 2) — o fluxo inteiro com agentes, sem gastar modelo, com as regras de
 * docs/G29-MELHORIAS-POR-AGENTE.md §7 (blocos 1, 1b, 2, 4, 5 e 6) — 11 pernas, 7 fases:
 *
 *   PO (discovery sem código; SPEC com "Experiência", decisões de produto, pergunta para a Arquiteta) → gate da SPEC →
 *   Arquiteta (plano: `padroes` e `comoProvar` por fase, QA exigida, "grupos que podem rodar juntos") → gate do plano →
 *   techlead e dev:
 *     · fase 1: o dev deixa a verificação do projeto (`comandosDeVerificacao`) falhar por causa dele → `julgar_fase passou:true`
 *       recusa → reexecução com complemento na `instrucao` → passa;
 *     · fase 2 falha: o ajuste é um ARQUIVO NOVO, então a correção própria do techlead (`acrescentar_fase origem techlead`) é
 *       recusada (limite b) e é triagem (`pedir_triagem` → a Arquiteta responde `fase`, a camada de dados);
 *     · fase 3 passa com um furo de teste → o techlead abre sozinho a fase 5 (`origem techlead`, dentro dos limites) →
 *   QA reprova (C1) → correção `origem qa` → QA aprova →
 *   Arquiteta (fechamento): review final com um `[corrige]` de código e um de README → `documentar` o README (sem fase) e
 *   `acrescentar_fase origem review` para o código (o techlead roda) → 2º review final RECUSADO (um por atividade) → a Arquiteta
 *   confere a correção com `conferir_correcao` (diff, depois a baixa) → fase de review recusada, outro review "o anterior vale" e a
 *   conferência repetida recusada → pendências → consolidar → concluir (sem `achados_resolvidos`: as baixas foram automáticas).
 *
 * As ferramentas, o `atividade.json`, os arquivos de passagem (`spec.json`, `plano.json`, `triagem.json`, `qa.json`,
 * `pendencias.json`…), os gates e a troca de perna da PONTE (`ponte/ponte-arquiteta.mjs`) são os de verdade; o que é falso é
 * o raciocínio dos agentes (um `queryFn` roteirizado por papel, scripts/lib/simulacao-agentes.mjs), o dev, o revisor, o
 * subagente de documentação e o observador da PO (scripts/lib/simulacao-dev-falso.mjs), o navegador da QA e, no modo
 * automático, o Jean. Tudo grava numa pasta que imita o HOME da VPS, e é essa pasta que a plataforma web (mikoshi-web) mostra.
 *
 * FICA DE FORA, de propósito: `ver_tela` e `testar_na_tela` (`ponte/navegador.mjs` precisa do Chromium do Playwright, que não
 * existe aqui — a QA e a PO leem o HTML pelo `chamar_api` do mesmo servidor) e `dados_de_teste` (exige um `ssh` dublê e um
 * ambiente com `escrita`). E `executar_fases` (as duas fases do grupo paralelizável rodam em série; a simulação só confere que o
 * grupo aparece no `plano.json`).
 *
 * COMO RODAR
 *
 *   npm run simular:agentes -- [--raiz <pasta>] [--modo automatico|com-jean] [--ritmo <ms>] [--limpar]
 *                              [--porta-api 4780] [--porta-web 47845] [--limite <segundos>] [--sem-build]
 *                              [--ambiente [--porta-preview <porta>]]
 *
 *   --raiz    padrão %USERPROFILE%\Mikoshi\simulacao-g29 (só apaga pasta que tenha a marca .simulacao-g29)
 *   --limpar  apaga a raiz e recria tudo; sem ele a rodada mantém o backlog/ das simulações anteriores
 *   --ritmo   ms entre uma chamada de ferramenta e outra (padrão 1500): é o que dá frequência à tela ao vivo
 *   --ambiente  o SEGUNDO ROTEIRO (15/11, etapa 3c do "Ambiente por atividade"): o laboratório com `ambienteDaAtividade` no preview.json
 *               e o subidor de preview FALSO (um proxy para o servidor do laboratório). A plataforma sobe o ambiente na 1ª fase de código
 *               ok, roda o ensaio de API a cada fase, o review final vem ANTES da QA (entregar_para_revisao → liberar_publicacao), a
 *               entrega à QA não tem publicação, a QA prova no ambiente e a conclusão derruba o ambiente e apaga o cache dele.
 *   --modo automatico (padrão)  um dublê do Jean responde sozinho, depois de --ritmo ms: gates aprovados, pergunta com a
 *                               primeira opção
 *   --modo com-jean             NÃO responde nada: imprime onde responder e espera o .resposta.json que a web grava
 *
 * VER PELA WEB (o servidor da web precisa apontar para a mesma raiz; a conferência do tmux fica desligada, porque a Arquiteta
 * aqui não é uma sessão tmux):
 *
 *   cd C:\Users\pierr\Documents\mikoshi-web
 *   $env:MIKOSHI_RAIZ = "$env:USERPROFILE\Mikoshi\simulacao-g29"; $env:MIKOSHI_CHECAR_SESSAO = '0'; $env:MIKOSHI_PORTA = '47845'
 *   npm run web:build; npm run servidor              # http://127.0.0.1:47845/p/laboratorio
 *
 * e, noutro terminal, `npm run simular:agentes -- --limpar --ritmo 1500`. Para responder PELA WEB, rode com
 * `--modo com-jean`; a web só escreve com a chave de um navegador liberado: com `MIKOSHI_RAIZ` apontando para a raiz da
 * simulação, rode `node --no-warnings servidor/chave.ts autorizar <hash> "PC"` (o hash está no botão "Liberar escrita").
 *
 * COMO A PONTE É LANÇADA: sem tmux e sem o stdin do `rodar-arquiteta.sh`. A simulação grava o `.pedido.json` no formato da web
 * (a linha `iniciar`), lê-o de volta e chama `main()` direto no processo com os mesmos campos que o listener de stdin da ponte
 * decodifica (pedido, mensagemJean, projeto, home). O que é injetado: `queryFn` e `ferramentas` (as de verdade, só embrulhadas
 * para a simulação enxergar o servidor MCP). O historiador e o juiz, que chamam modelo, ficam inertes por
 * `MIKOSHI_SEM_FUNDO=1`. Contratos, ficha de acessos, índice SQLite: os reais, lidos da raiz (HOME/USERPROFILE apontam para ela).
 *
 * Sai com 0 só se o fluxo chegou a `concluida` com `qa.json` aprovado, uma pendência registrada como sub-atividade, o
 * `REVIEW.md`, o `fases/fase-N.diff` de cada fase, a `triagem.json` respondida, o `historico.md` e as conferências das
 * regras novas: `padroes` em toda fase de código do `plano.json`, `paralelizavel` não vazio, `spec.json` com `experiencia`
 * e `provaPor`, a verificação do projeto antes/depois, a correção do techlead, a documentação sem fase (`doc-1.diff`), o 3º
 * review recusado e o custo da condução batendo com o custo por papel.
 */
import { buildSync } from 'esbuild'
import { spawnSync } from 'node:child_process'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  APELIDO,
  CHAVE,
  ajustarPorta,
  gitDoLab,
  iniciarServidorDoLab,
  prepararRaiz
} from './lib/simulacao-lab.mjs'
import { criarQueryFn, iniciarJean, lerAtividade } from './lib/simulacao-agentes.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(AQUI, '..')
const stdoutOriginal = process.stdout.write.bind(process.stdout)
const imprimir = (linha = '') => stdoutOriginal(`${linha}\n`)

// ---------------------------------------------------------------------------------------------------------------------
// Argumentos
// ---------------------------------------------------------------------------------------------------------------------
function lerArgs(argv) {
  const a = {
    raiz: join(homedir(), 'Mikoshi', 'simulacao-g29'),
    modo: 'automatico',
    ritmo: 1500,
    limpar: false,
    portaApi: 4780,
    portaWeb: 47845,
    limite: null,
    semBuild: false,
    ambiente: false,
    portaPreview: 0,
    soBuild: false
  }
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]
    const v = () => {
      if (i + 1 >= argv.length) throw new Error(`${k} precisa de um valor`)
      return argv[++i]
    }
    if (k === '--raiz') a.raiz = resolve(v())
    else if (k === '--modo') a.modo = v()
    else if (k === '--ritmo') a.ritmo = Number(v())
    else if (k === '--limpar') a.limpar = true
    else if (k === '--porta-api') a.portaApi = Number(v())
    else if (k === '--porta-web') a.portaWeb = Number(v())
    else if (k === '--limite') a.limite = Number(v())
    else if (k === '--sem-build') a.semBuild = true
    else if (k === '--ambiente') a.ambiente = true
    else if (k === '--so-build') a.soBuild = true
    else if (k === '--porta-preview') a.portaPreview = Number(v())
    else if (k === '--ajuda' || k === '-h') {
      imprimir(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0])
      process.exit(0)
    } else throw new Error(`argumento desconhecido: ${k} (veja --ajuda)`)
  }
  if (!['automatico', 'com-jean'].includes(a.modo))
    throw new Error('--modo é "automatico" ou "com-jean"')
  if (!Number.isFinite(a.ritmo) || a.ritmo < 0)
    throw new Error('--ritmo precisa ser um número de milissegundos')
  if (a.limite === null) a.limite = a.modo === 'automatico' ? 900 : 0
  return a
}

const args = lerArgs(process.argv.slice(2))

// ---------------------------------------------------------------------------------------------------------------------
// Os bundles: os mesmos comandos de `build:ponte:arquiteta|agentes|metodologia|envelope`, sem o `build:ponte` inteiro.
// ---------------------------------------------------------------------------------------------------------------------
if (!args.semBuild) {
  const feitos = [
    ['src/main/envelope.ts', 'ponte/envelope.bundle.mjs', []],
    [
      'src/main/arquiteta.ts',
      'ponte/arquiteta.bundle.mjs',
      ['@anthropic-ai/claude-agent-sdk', 'zod']
    ],
    ['src/main/agentes/para-ponte.ts', 'ponte/agentes.bundle.mjs', []],
    ['src/main/metodologia.ts', 'ponte/metodologia.bundle.mjs', []]
  ]
  for (const [entrada, saida, external] of feitos) {
    buildSync({
      entryPoints: [join(REPO, entrada)],
      bundle: true,
      format: 'esm',
      platform: 'node',
      external,
      outfile: join(REPO, saida),
      logLevel: 'error'
    })
  }
}

// `--so-build`: só refaz os bundles e sai (o portão `testar-simulacao.mjs` roda os dois roteiros em paralelo e não deixa os dois
// reescreverem os mesmos arquivos ao mesmo tempo).
if (args.soBuild) process.exit(0)

// O node tem de estar no PATH dos filhos (o dev falso é `node ponte-trabalho.mjs`, e a fumaça roda `node testar.mjs`).
process.env.PATH = `${dirname(process.execPath)}${process.platform === 'win32' ? ';' : ':'}${process.env.PATH ?? ''}`

// ---------------------------------------------------------------------------------------------------------------------
// A raiz, o repositório do laboratório e o servidor que faz de ambiente de teste
// ---------------------------------------------------------------------------------------------------------------------
const lab = prepararRaiz({ raiz: args.raiz, limpar: args.limpar, portaApi: args.portaApi, ambiente: args.ambiente })
const api = await iniciarServidorDoLab({ pasta: lab.pasta, porta: args.portaApi })
if (api.porta !== args.portaApi) {
  ajustarPorta({ pasta: lab.pasta, porta: api.porta })
  gitDoLab(lab.pasta, 'status', '--porcelain') // só para confirmar que o repositório segue legível
}

// O HOME da simulação: a ponte lê HOME na carga do módulo e o índice SQLite usa `os.homedir()` (USERPROFILE no Windows).
process.env.HOME = lab.raiz
process.env.USERPROFILE = lab.raiz
process.env.MIKOSHI_SEM_FUNDO = '1'
if (args.ambiente) {
  // O ambiente da atividade (subidor falso): a origem que o navegador veria, a porta dela e o servidor do laboratório atrás.
  if (!args.portaPreview) {
    const { createServer } = await import('node:net')
    args.portaPreview = await new Promise((ok, falha) => {
      const t = createServer()
      t.once('error', falha)
      t.listen(0, '127.0.0.1', () => {
        const { port } = t.address()
        t.close(() => ok(port))
      })
    })
  }
  process.env.MIKOSHI_PREVIEW_ORIGEM = `http://127.0.0.1:${args.portaPreview}`
  process.env.SIM_LAB_URL = `http://127.0.0.1:${api.porta}`
  process.env.SIM_AMBIENTE = '1'
}
delete process.env.MIKOSHI_ARQUITETA_MODELO_EXECUCAO
process.env.SIM_RITMO = String(Math.round(args.ritmo / 2))
process.chdir(lab.raiz)
process.argv[2] = process.env.MIKOSHI_MODELO_ARQUITETA || 'claude-opus-5'
process.argv[3] = ''
process.argv[4] = CHAVE

// No Windows `/bin/sh` (que `executarBruto` de arquiteta.ts chama por nome) não existe: sem o desvio todo teste de fase
// "falharia" com ENOENT. Aponta o nome para o sh do Git, só neste processo.
if (process.platform === 'win32') {
  const candidatos = [
    process.env.MIKOSHI_SH,
    'C:\\Program Files\\Git\\bin\\sh.exe',
    'C:\\Program Files\\Git\\usr\\bin\\sh.exe',
    'C:\\Program Files (x86)\\Git\\bin\\sh.exe'
  ].filter(Boolean)
  const sh = candidatos.find((c) => existsSync(c))
  if (sh) {
    const cp = createRequire(import.meta.url)('node:child_process')
    const original = cp.execFile
    cp.execFile = function (file, ...resto) {
      return original.call(this, file === '/bin/sh' ? sh : file, ...resto)
    }
    syncBuiltinESMExports()
  } else
    imprimir(
      'aviso: não achei o sh do Git; os testes das fases rodados por executar_fase vão falhar com ENOENT'
    )
}

// ---------------------------------------------------------------------------------------------------------------------
// O pedido: a casca "recebida" que a web cria no envio, e o `.pedido.json` no formato dela.
// ---------------------------------------------------------------------------------------------------------------------
const PEDIDO =
  'As tarefas vencidas precisam aparecer destacadas na listagem do laboratório. Quero ver o que está atrasado sem procurar, na tela e também pela API, e o teste da função que separa as vencidas.'

function criarRecebida(raiz, pedido) {
  const agora = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  const data = `${agora.getFullYear()}-${pad(agora.getMonth() + 1)}-${pad(agora.getDate())}`
  const texto =
    pedido
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60)
      .replace(/-+$/, '') || 'atividade'
  const base = `${APELIDO}-${data}-${texto}`
  let slug = base
  for (
    let n = 2;
    existsSync(join(raiz, 'atividades', slug)) || existsSync(join(raiz, 'backlog', slug));
    n++
  )
    slug = `${base}-${n}`
  const pasta = join(raiz, 'atividades', slug)
  mkdirSync(pasta, { recursive: true })
  const titulo = pedido.replace(/\s+/g, ' ').trim()
  writeFileSync(
    join(pasta, 'atividade.json'),
    JSON.stringify(
      {
        apelido: APELIDO,
        slug,
        titulo: titulo.length > 80 ? `${titulo.slice(0, 79)}…` : titulo,
        objetivo: pedido.trim(),
        estado: 'recebida',
        fases: [],
        criadaEm: agora.toISOString(),
        custoFasesUsd: 0,
        pasta
      },
      null,
      2
    ),
    'utf8'
  )
  writeFileSync(
    join(pasta, 'historico.md'),
    `# Pedido recebido\n\n> ${pedido.trim().replace(/\n/g, '\n> ')}\n`,
    'utf8'
  )
  return slug
}
const slugRecebida = criarRecebida(lab.raiz, PEDIDO)

const b64 = (t) => Buffer.from(t, 'utf8').toString('base64')
const arqPedido = join(lab.sessoes, `${CHAVE}.pedido.json`)
const jsonl = join(lab.sessoes, `${CHAVE}.jsonl`)
writeFileSync(
  arqPedido,
  `${JSON.stringify({ cmd: 'iniciar', pedidoBase64: b64(PEDIDO), mensagemJeanBase64: b64(PEDIDO), projeto: { apelido: APELIDO, pasta: lab.pasta }, home: lab.raiz })}\n`,
  'utf8'
)
writeFileSync(jsonl, '')

// ---------------------------------------------------------------------------------------------------------------------
// A ponte
// ---------------------------------------------------------------------------------------------------------------------
const ferr = await import(pathToFileURL(join(REPO, 'ponte', 'arquiteta.bundle.mjs')).href)
const sim = {
  raiz: lab.raiz,
  base: lab.base,
  sessoes: lab.sessoes,
  pastaProjeto: lab.pasta,
  ritmo: args.ritmo,
  urlApi: `http://127.0.0.1:${api.porta}`,
  portaApi: api.porta,
  posicao: 'topo',
  seq: 0,
  msgs: 0,
  pernas: [],
  chamadas: [],
  problemas: [],
  contadores: { techlead: 0, qa: 0, fechamento: 0 },
  imprimir,
  gitDoLab,
  estimar: ferr.estimarCustoUsd,
  servidor: null,
  ferramentasOpts: null,
  abortou: false,
  ambiente: args.ambiente
}
const ferramentas = {
  // As de verdade; só `criar` é embrulhada, para a simulação guardar o servidor MCP e as opções (`papelAtual`).
  criar: (opts) => {
    sim.ferramentasOpts = opts
    sim.servidor = ferr.criarFerramentasArquiteta(opts)
    return sim.servidor
  },
  estimarCustoUsd: ferr.estimarCustoUsd,
  lerFicha: ferr.lerFicha ?? null,
  planoDeIntegracoes: ferr.planoDeIntegracoes ?? null,
  validarRepositorios: ferr.validarRepositorios ?? null,
  blocoRepositorios: ferr.blocoRepositorios ?? null,
  blocoContextoDoProjeto: ferr.blocoContextoDoProjeto ?? null
}

// stdout da ponte = o jsonl da sessão, como o `rodar-arquiteta.sh` faz. O que a simulação diz vai por `imprimir`.
process.stdout.write = (chunk, enc, cb) => {
  appendFileSync(jsonl, typeof chunk === 'string' ? chunk : Buffer.from(chunk))
  if (typeof enc === 'function') enc()
  else if (typeof cb === 'function') cb()
  return true
}

const ponte = await import(
  `${pathToFileURL(join(REPO, 'ponte', 'ponte-arquiteta.mjs')).href}?sim=${Date.now()}`
)

const urlWeb = `http://127.0.0.1:${args.portaWeb}`
const slugAtual = () => {
  try {
    const dir = join(lab.raiz, 'atividades')
    for (const s of readdirSync(dir)) {
      const e = JSON.parse(readFileSync(join(dir, s, 'atividade.json'), 'utf8')).estado
      if (!['concluida', 'cancelada', 'registrada'].includes(e)) return s
    }
  } catch {
    // sem atividade viva ainda
  }
  return slugRecebida
}
const jean = iniciarJean({
  sessoes: lab.sessoes,
  modo: args.modo,
  ritmo: args.ritmo,
  urlWeb,
  slug: slugAtual,
  imprimir
})

imprimir(`Simulação do G.29 — raiz ${lab.raiz}`)
imprimir(`  projeto ${APELIDO} (${lab.pasta})`)
imprimir(
  `  ambiente de teste local: ${sim.urlApi}  |  modo: ${args.modo}  |  ritmo: ${args.ritmo} ms`
)
imprimir(`  ver na web: ${urlWeb}/p/${APELIDO}  e  ${urlWeb}/a/${slugRecebida}`)
imprimir(`  (a web precisa de MIKOSHI_RAIZ=${lab.raiz} e MIKOSHI_CHECAR_SESSAO=0)`)

let relogio = null
if (args.limite > 0) {
  relogio = setTimeout(() => {
    imprimir(
      `\n✗ estourou o limite de ${args.limite} s — a simulação parou onde estava (use --limite para mudar)`
    )
    resumirEPararSePreciso(true)
  }, args.limite * 1000)
}

let saiu = null
const inicio = Date.now()
const decodificado = JSON.parse(readFileSync(arqPedido, 'utf8').split('\n')[0])
const de64 = (b) => (b ? Buffer.from(b, 'base64').toString('utf8') : '')
let erroDaPonte = null
try {
  await ponte.main({
    pedido: de64(decodificado.pedidoBase64),
    mensagemJean: de64(decodificado.mensagemJeanBase64),
    projeto: decodificado.projeto,
    home: decodificado.home,
    modo: undefined,
    queryFn: criarQueryFn(sim),
    ferramentas,
    sair: (codigo) => {
      saiu = codigo
    }
  })
} catch (err) {
  erroDaPonte = err
}
appendFileSync(
  jsonl,
  `${JSON.stringify({ event: 'processo-fim', code: erroDaPonte ? 1 : (saiu ?? 0) })}\n`
)
clearTimeout(relogio)
jean.parar()
resumirEPararSePreciso(false)

// ---------------------------------------------------------------------------------------------------------------------
// O resumo e o veredito da simulação
// ---------------------------------------------------------------------------------------------------------------------
function lerEventos() {
  return readFileSync(jsonl, 'utf8')
    .split('\n')
    .filter((l) => l.trim().startsWith('{'))
    .map((l) => {
      try {
        return JSON.parse(l)
      } catch {
        return null
      }
    })
    .filter(Boolean)
}

function arvore(pasta, prefixo = '') {
  const itens = []
  for (const nome of readdirSync(pasta).sort()) {
    const completo = join(pasta, nome)
    if (statSync(completo).isDirectory()) itens.push(...arvore(completo, `${prefixo}${nome}/`))
    else itens.push(`${prefixo}${nome}`)
  }
  return itens
}

/** O subidor falso que sobrou de pé (a atividade não chegou ao fechamento, ou o limite estourou) não pode prender a pasta da simulação. */
function matarPreviewsSobrando() {
  if (!args.ambiente) return
  for (const sub of ['atividades', 'backlog']) {
    const dir = join(lab.raiz, sub)
    if (!existsSync(dir)) continue
    for (const nome of readdirSync(dir)) {
      try {
        const { pid } = JSON.parse(readFileSync(join(dir, nome, 'preview.json'), 'utf8'))
        if (!pid) continue
        if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' })
        else process.kill(-pid, 'SIGKILL')
      } catch {
        // sem preview.json ou já caiu
      }
    }
  }
}

function resumirEPararSePreciso(estourou) {
  const eventos = lerEventos()
  const pastaFinal = (() => {
    const b = join(lab.raiz, 'backlog')
    if (existsSync(join(b, slugRecebida))) return join(b, slugRecebida)
    // A Arquiteta pode ter aberto a atividade com outro slug: a mais nova do backlog, criada depois do começo da rodada.
    const nova = existsSync(b)
      ? readdirSync(b).find((s) => {
          try {
            const a = JSON.parse(readFileSync(join(b, s, 'atividade.json'), 'utf8'))
            return (
              a.apelido === APELIDO &&
              Date.parse(a.criadaEm) >= inicio - 5000 &&
              a.origem === undefined
            )
          } catch {
            return false
          }
        })
      : null
    return nova ? join(b, nova) : null
  })()
  const viva = lerAtividade(sim)
  const pasta = pastaFinal ?? (viva ? viva.pasta : null)
  const ativ =
    pasta && existsSync(join(pasta, 'atividade.json'))
      ? JSON.parse(readFileSync(join(pasta, 'atividade.json'), 'utf8'))
      : null
  const lerJson = (arq) => {
    try {
      return JSON.parse(readFileSync(join(pasta, arq), 'utf8'))
    } catch {
      return null
    }
  }

  imprimir('\n══════════ RESUMO DA SIMULAÇÃO ══════════')
  // Estados pelos quais passou: os eventos `atividade` do JSONL, sem repetir seguidos.
  const estados = []
  for (const e of eventos) {
    const s = e.event === 'atividade' ? e.resumo?.estado : null
    if (s && estados.at(-1) !== s) estados.push(s)
  }
  if (ativ?.estado && estados.at(-1) !== ativ.estado) estados.push(ativ.estado)
  imprimir(`\nEstados: ${estados.join(' → ') || '(nenhum)'}`)

  imprimir('\nPernas (papel, modelo, sessão):')
  const trocas = eventos.filter((e) => e.event === 'agente')
  sim.pernas.forEach((p, i) => {
    const t = trocas[i]
    imprimir(
      `  ${String(i + 1).padStart(2)}. ${p.rotulo.padEnd(20)} ${String(p.options.model).padEnd(16)} ${p.options.resume ? 'resume' : 'sessão nova'}${t?.motivo ? ` (${t.motivo})` : ''}  — ${p.ferramentasPermitidas?.length ?? '?'} ferramentas permitidas`
    )
  })

  imprimir(
    `\nFerramentas chamadas: ${sim.chamadas.length} (${sim.chamadas.filter((c) => !c.ok).length} recusadas, ${sim.chamadas.filter((c) => !c.ok && c.esperadaRecusa).length} esperadas)`
  )

  imprimir('\nJean:')
  for (const r of jean.respostas)
    imprimir(
      `  ${r.tipo.padEnd(14)} ${r.esperando ? '(esperando a web)' : r.aprovado === undefined ? r.texto : r.aprovado ? 'aprovado' : 'recusado'}`
    )

  const custo = eventos.find((e) => e.event === 'custo-final')
  imprimir('\nCusto (FICTÍCIO: o `usage` dos agentes falsos, no preço de tabela do modelo):')
  if (custo?.porPapel) {
    for (const [papel, usd] of Object.entries(custo.porPapel))
      imprimir(`  ${papel.padEnd(10)} US$ ${Number(usd).toFixed(4)}`)
    imprimir(
      `  condução US$ ${Number(custo.conducao ?? 0).toFixed(4)}  fases US$ ${Number(custo.fases ?? 0).toFixed(4)}  total US$ ${Number(custo.total ?? 0).toFixed(4)}`
    )
  } else if (ativ?.custoPorPapelUsd) {
    for (const [papel, usd] of Object.entries(ativ.custoPorPapelUsd))
      imprimir(`  ${papel.padEnd(10)} US$ ${Number(usd).toFixed(4)}`)
  } else imprimir('  (sem custo-final: a atividade não concluiu)')

  if (pasta) {
    imprimir(`\nPasta final: ${pasta}`)
    const arquivos = arvore(pasta).filter((a) => a !== 'sessao.jsonl')
    imprimir(
      `Arquivos gerados na pasta da atividade (${arquivos.length}${existsSync(join(pasta, 'sessao.jsonl')) ? ' + sessao.jsonl' : ''}):`
    )
    for (const a of arquivos) imprimir(`  ${a}`)
  } else imprimir('\nSem pasta de atividade.')

  // ---- a conferência que decide o exit code
  const confere = []
  const ok = (nome, cond, detalhe = '') => confere.push({ nome, ok: !!cond, detalhe })
  ok(
    'a atividade foi concluída e arquivada no backlog',
    !!pastaFinal && ativ?.estado === 'concluida',
    `estado: ${ativ?.estado ?? '(sem atividade)'}`
  )
  const qa = pasta ? lerJson('qa.json') : null
  ok(
    'qa.json aprovado (rodada 2)',
    qa?.veredito === 'aprovado' && qa.rodada === 2,
    JSON.stringify({ veredito: qa?.veredito, rodada: qa?.rodada })
  )
  const pend = (pasta ? lerJson('pendencias.json') : null)?.pendencias ?? []
  ok(
    'pendencias.json: 1 pendência, registrada como sub-atividade',
    pend.length === 1 && !!pend[0]?.subAtividade,
    JSON.stringify(pend)
  )
  const sub = pend[0]?.subAtividade
  ok(
    'a sub-atividade existe em atividades/ no estado "registrada"',
    !!sub &&
      existsSync(join(lab.raiz, 'atividades', sub, 'atividade.json')) &&
      JSON.parse(readFileSync(join(lab.raiz, 'atividades', sub, 'atividade.json'), 'utf8'))
        .estado === 'registrada',
    sub
  )
  ok('REVIEW.md existe', !!pasta && existsSync(join(pasta, 'REVIEW.md')))
  const fases = ativ?.fases ?? []
  const semDiff = fases
    .filter((f) => !existsSync(join(pasta ?? '', 'fases', `fase-${f.numero}.diff`)))
    .map((f) => f.numero)
  ok(
    `fases/fase-N.diff para cada uma das ${fases.length} fases`,
    fases.length >= 7 && semDiff.length === 0,
    `sem diff: ${semDiff.join(',') || 'nenhuma'}`
  )
  const triagem = pasta ? lerJson('triagem.json') : null
  ok(
    'triagem.json respondida',
    !!triagem?.resposta,
    JSON.stringify(triagem?.resposta ?? null).slice(0, 120)
  )
  ok('historico.md existe', !!pasta && existsSync(join(pasta, 'historico.md')))

  // ---- as regras de docs/G29-MELHORIAS-POR-AGENTE.md §7 (blocos 1, 1b, 2, 4, 5 e 6)
  ok('o fluxo teve as 11 pernas do roteiro', sim.pernas.length === 11, `pernas: ${sim.pernas.length}`)
  const spec = pasta ? lerJson('spec.json') : null
  ok(
    'spec.json: `experiencia` não vazia (bloco 4), `provaPor` em todo critério e a pergunta para a Arquiteta',
    typeof spec?.experiencia === 'string' &&
      spec.experiencia.includes('Fluxo: 1.') &&
      (spec.criterios ?? []).length === 3 &&
      spec.criterios.every((c) => !!c.provaPor) &&
      spec.perguntasParaArquiteta?.length === 1,
    JSON.stringify({
      experiencia: String(spec?.experiencia ?? '').slice(0, 40),
      provaPor: (spec?.criterios ?? []).map((c) => `${c.id}:${c.provaPor}`),
      perguntas: spec?.perguntasParaArquiteta?.length
    })
  )
  // O `plano.json` DEPOIS de `definir_fases` (o arquivo final perde os grupos: `acrescentar_fase` os recalcula só com o que ainda está
  // pendente, e no fim nada está) e o do fim da atividade (as fases acrescentadas entram nele; a de correção da QA não).
  const plano0 = sim.planoInicial
  const planoFim = pasta ? lerJson('plano.json') : null
  ok(
    'plano.json (depois de definir_fases): `padroes` e `comoProvar` por fase, `qa.exigida` e `paralelizavel` [[2,3]]',
    (plano0?.fases ?? []).length === 3 &&
      plano0.fases.every((f) => (f.padroes ?? []).some((p) => p.startsWith('CLAUDE.md')) && !!f.comoProvar) &&
      plano0.qa?.exigida === true &&
      JSON.stringify(plano0.paralelizavel) === '[[2,3]]',
    JSON.stringify({ padroes: (plano0?.fases ?? []).map((f) => f.padroes?.length), qa: plano0?.qa, paralelizavel: plano0?.paralelizavel })
  )
  ok(
    'plano.json (no fim): `padroes` em toda fase (triagem, correção do techlead e do review incluídas)',
    (planoFim?.fases ?? []).length >= 6 && planoFim.fases.every((f) => (f.padroes ?? []).length >= 1),
    JSON.stringify((planoFim?.fases ?? []).map((f) => [f.numero, f.origem, f.padroes?.length ?? 0]))
  )
  const respDefinir = sim.chamadas.find((c) => c.nome === 'definir_fases')?.texto ?? ''
  ok(
    'a resposta de definir_fases traz "grupos que podem rodar juntos: [2,3]"',
    respDefinir.includes('grupos que podem rodar juntos: [2,3]'),
    respDefinir.slice(-300)
  )
  // A verificação do projeto (`comandosDeVerificacao`): medida antes e depois de cada fase; na fase 1 a falha foi NOVA, na tentativa 1.
  const verif = (n, quando) => (pasta ? lerJson(`fases/verificacao-fase-${n}.${quando}.json`) : null)
  const eventoVerif = eventos.find(
    (e) =>
      e.event === 'verificacao-da-fase' &&
      e.numero === 1 &&
      (e.resultados ?? []).some((r) => r.codigo !== 0 && r.antes === 0)
  )
  ok(
    'verificação do projeto: fases/verificacao-fase-1.antes|depois.json existem, e a fase 1 teve falha NOVA na tentativa 1 (evento verificacao-da-fase)',
    !!verif(1, 'antes') && !!verif(1, 'depois') && !!eventoVerif && fases.find((f) => f.numero === 1)?.tentativa === 2,
    JSON.stringify({ antes: !!verif(1, 'antes'), depois: !!verif(1, 'depois'), evento: eventoVerif?.resultados, tentativa: fases.find((f) => f.numero === 1)?.tentativa })
  )
  ok(
    '...e fechou verde na tentativa 2 (tipos 0 no depois.json, sem nova_falha na fase)',
    verif(1, 'depois')?.resultados?.every((r) => r.codigo === 0) && fases.find((f) => f.numero === 1)?.verificacao?.nova_falha === false,
    JSON.stringify(verif(1, 'depois')?.resultados)
  )
  ok(
    'a correção do techlead: correcoesDoTechlead >= 1 e uma fase `origem: techlead` ok, sem triagem para ela (só a t-1, da camada de dados)',
    (ativ?.correcoesDoTechlead ?? 0) >= 1 &&
      fases.some((f) => f.origem === 'techlead' && f.estado === 'ok') &&
      (ativ?.triagens ?? 0) === 1,
    JSON.stringify({ correcoes: ativ?.correcoesDoTechlead, triagens: ativ?.triagens, origens: fases.map((f) => f.origem ?? 'plano') })
  )
  ok(
    'a triagem foi por arquivo novo: a correção própria da camada de dados foi recusada pelo limite (b) antes de pedir_triagem',
    sim.chamadas.some((c) => c.nome === 'acrescentar_fase' && !c.ok && c.texto.includes('limite (b)')) &&
      fases.some((f) => f.origem === 'triagem' && f.estado === 'ok'),
    ''
  )
  // 23/12/2026: o lab tem ficha `deploy: jean`, um ambiente só e remoto, então a atividade HERDA o ambiente
  // (`ambientesQueAAtividadeHerda`): a branch é publicada e o clone volta à base no fechamento. O README escrito
  // pela documentação fica na branch da atividade, não mais na árvore de trabalho; é lá que se confere.
  const readmeNaBranch = ativ?.branch
    ? (spawnSync('git', ['-C', lab.pasta, 'show', `${ativ.branch}:README.md`], { encoding: 'utf8' }).stdout ?? '')
    : existsSync(join(lab.pasta, 'README.md'))
      ? readFileSync(join(lab.pasta, 'README.md'), 'utf8')
      : ''
  ok(
    'a documentação não é fase: documentacoes com 1 item, fases/doc-1.diff, nenhuma fase `documentacao: true` e o README escrito na branch da atividade',
    (ativ?.documentacoes ?? []).length === 1 &&
      existsSync(join(pasta ?? '', 'fases', 'doc-1.diff')) &&
      !fases.some((f) => f.documentacao === true) &&
      readmeNaBranch.includes('## Tarefas vencidas'),
    JSON.stringify({ documentacoes: ativ?.documentacoes?.map((d) => [d.id, d.arquivos, d.diff]), branch: ativ?.branch ?? null })
  )
  const reviews = sim.chamadas.filter((c) => c.nome === 'revisar_mudanca')
  ok(
    'review final: o 1º veio SEM veredito e não valeu, o 2º (refeito) valeu, o 3º foi RECUSADO ("um review final por atividade"), o 4º devolveu "o anterior vale"; totalReviewsFinais 1',
    reviews.length === 4 &&
      reviews[0].ok &&
      reviews[0].texto.includes('REVIEW SEM VEREDITO') &&
      reviews[1].ok &&
      !reviews[1].texto.includes('REVIEW SEM VEREDITO') &&
      !reviews[2].ok &&
      reviews[2].esperadaRecusa &&
      reviews[2].texto.includes('um review final por atividade') &&
      reviews[3].ok &&
      reviews[3].texto.includes('anterior vale') &&
      ativ?.totalReviewsFinais === 1,
    reviews.map((c) => `${c.ok ? 'ok' : 'recusou'}: ${c.texto.slice(0, 60)}`).join(' | ')
  )
  const conferencias = sim.chamadas.filter((c) => c.nome === 'conferir_correcao')
  const fase7 = ativ?.fases.find((f) => f.origem === 'review')?.numero
  ok(
    'conferir_correcao: a 1ª devolve o diff da fase de correção sem gravar, a 2ª grava (atividade.json.conferenciaDaCorrecao e REVIEW.md), a 3ª é recusada',
    conferencias.length === 3 &&
      conferencias[0].ok &&
      conferencias[0].texto.includes('Diff das fases de correção') &&
      conferencias[1].ok &&
      !conferencias[2].ok &&
      conferencias[2].esperadaRecusa &&
      Array.isArray(ativ?.conferenciaDaCorrecao?.fases) &&
      ativ.conferenciaDaCorrecao.fases.join() === (args.ambiente ? [fase7, ativ.fases.find((f) => f.origem === 'qa')?.numero].sort((a, b) => a - b).join() : String(fase7)) &&
      existsSync(join(ativ.pasta, 'REVIEW.md')) &&
      readFileSync(join(ativ.pasta, 'REVIEW.md'), 'utf8').includes('## Conferência da correção pela arquiteta'),
    conferencias.map((c) => `${c.ok ? 'ok' : 'recusou'}: ${c.texto.slice(0, 60)}`).join(' | ')
  )
  // A lista achadosDoFinal some do atividade.json quando a pendência vira sub-atividade (decisão de 22/10): a prova fica no REVIEW.md
  // (a conferência) e na resposta de documentar (a baixa automática do README).
  const documentou = sim.chamadas.find((c) => c.nome === 'documentar')
  ok(
    'achados do review final: src/vencidas.js:6 resolvido pela conferência (REVIEW.md) e README.md:3 por baixa automática em documentar; concluir sem achados_resolvidos',
    existsSync(join(ativ?.pasta ?? '', 'REVIEW.md')) &&
      readFileSync(join(ativ.pasta, 'REVIEW.md'), 'utf8').includes('Achados do review final resolvidos pela correção:**\n- src/vencidas.js:6') &&
      ativ?.conferenciaDaCorrecao?.achadosResolvidos === 1 &&
      !!documentou?.ok &&
      documentou.texto.includes('Baixa automática em 1 achado(s) de documentação do review final'),
    `conferencia ${JSON.stringify(ativ?.conferenciaDaCorrecao)} · documentar: ${documentou?.texto.slice(0, 120)}`
  )
  const somaPapeis = Object.values(ativ?.custoPorPapelUsd ?? {}).reduce((s, v) => s + Number(v), 0)
  ok(
    'custoConducaoUsd igual à soma de custoPorPapelUsd (tolerância de US$ 0,01)',
    ativ?.custoConducaoUsd !== undefined && Math.abs(ativ.custoConducaoUsd - somaPapeis) <= 0.01,
    `conducao ${ativ?.custoConducaoUsd} × soma por papel ${somaPapeis}`
  )
  const decisoes = sim.chamadas.filter((c) => c.nome === 'decidir_teste')
  ok(
    'regra do teste: decidir_teste aceito uma vez por fase antes de executar_fase, e toda fase ok tem testeDecidido',
    decisoes.length >= 1 && decisoes.every((c) => c.ok || c.esperadaRecusa) && decisoes.filter((c) => !c.ok).length === 1 && (ativ?.fases ?? []).filter((f) => f.estado === 'ok' && !f.tipo && !f.documentacao && !f.so_comentario).every((f) => f.testeDecidido?.arquivo),
    `decisões ${decisoes.length} (${decisoes.filter((c) => !c.ok).length} recusadas) · fases sem teste: ${(ativ?.fases ?? []).filter((f) => f.estado === 'ok' && !f.testeDecidido).map((f) => f.numero).join(',') || 'nenhuma'}`
  )
  const classificacoes = sim.chamadas.filter((c) => c.nome === 'classificar_reprovacao')
  ok(
    'classificar_reprovacao: a reprovação da QA (C1) foi classificada como código antes da fase de correção, e a volta à QA só veio depois',
    classificacoes.length === 1 &&
      classificacoes[0].ok &&
      (ativ?.fases ?? []).some((f) => f.origem === 'qa' && f.estado === 'ok'),
    classificacoes.map((c) => c.texto.slice(0, 120)).join(' | ')
  )
  const recusasEsperadas = sim.chamadas.filter((c) => !c.ok && c.esperadaRecusa).map((c) => c.nome)
  ok(
    'as 6 recusas esperadas aconteceram: julgar_fase com falha nova, decidir_teste fora do plano, correção do techlead fora do limite, 2º review final, fase de review depois da conferência e a conferência repetida',
    recusasEsperadas.join() === (args.ambiente ? 'julgar_fase,decidir_teste,acrescentar_fase,entregar_para_qa,revisar_mudanca,acrescentar_fase,conferir_correcao' : 'julgar_fase,decidir_teste,acrescentar_fase,revisar_mudanca,acrescentar_fase,conferir_correcao'),
    recusasEsperadas.join()
  )
  ok(
    'nenhuma ferramenta recusou o que o roteiro esperava aceito',
    sim.problemas.length === 0,
    sim.problemas.join(' | ')
  )
  // ---- 15/11 (etapa 3c): o roteiro do ambiente da atividade (`--ambiente`) — o que o fluxo novo tem de diferente
  if (args.ambiente) {
    const reg = pasta ? lerJson('preview-ativo.json') : null
    const planoDoFim = pasta ? lerJson('plano.json') : null
    const ensaios = eventos.filter((e) => e.event === 'ensaio-da-fase')
    const chamadasDaQa = sim.chamadas.filter((c) => c.papel === 'qa' && c.nome === 'chamar_api')
    const log = pasta && existsSync(join(pasta, 'preview.log')) ? readFileSync(join(pasta, 'preview.log'), 'utf8') : ''
    ok(
      'o ambiente da atividade: subiu pela plataforma (preview.log do subidor falso), caiu no fechamento (estado "encerrado", sem preview.json) e o cache dele sumiu',
      log.includes('MIKOSHI-PREVIEW') && reg?.estado === 'encerrado' && !existsSync(join(pasta ?? '', 'preview.json')) && !existsSync(join(pasta ?? '', 'preview-cache')),
      JSON.stringify({ estado: reg?.estado, cache: existsSync(join(pasta ?? '', 'preview-cache')), preview: existsSync(join(pasta ?? '', 'preview.json')) })
    )
    ok(
      'o cache do preview é da atividade: o comando recebeu a pasta própria (nota do preview.log)',
      log.includes('cache do preview próprio da atividade'),
      log.slice(0, 400)
    )
    ok(
      'o plano não tem fase de publicação (repositório coberto): nenhuma fase `tipo: ambiente`',
      (planoDoFim?.fases ?? []).length >= 6 && !(planoDoFim?.fases ?? []).some((f) => f.tipo === 'ambiente') && !fases.some((f) => f.tipo === 'ambiente'),
      JSON.stringify((planoDoFim?.fases ?? []).map((f) => [f.numero, f.tipo ?? 'codigo']))
    )
    ok(
      'o ensaio de API rodou verde no ambiente depois da fase da rota (evento ensaio-da-fase)',
      ensaios.length >= 1 && ensaios.every((e) => e.verde === true),
      JSON.stringify(ensaios.map((e) => [e.numero, e.verde, e.linha]))
    )
    const entregas = sim.chamadas.filter((c) => c.nome === 'entregar_para_qa' || c.nome === 'entregar_para_revisao')
    ok(
      'a entrega: à QA recusada antes do review (cobertura), à revisão aceita; depois do review a entrega à QA vai com a fumaça rodada no ambiente',
      entregas[0]?.nome === 'entregar_para_qa' && !entregas[0].ok && entregas[1]?.nome === 'entregar_para_revisao' && entregas[1].ok && entregas.slice(2).every((e) => e.ok && /fuma[cç]a/i.test(e.texto)),
      entregas.map((e) => `${e.nome}:${e.ok ? 'ok' : 'recusou'}`).join(' ')
    )
    ok(
      'o review final veio ANTES da QA (revisaoDoCodigo liberada, review anterior ao veredito) e o fechamento não pediu outro',
      !!ativ?.revisaoDoCodigo?.liberadaEm && !!ativ?.ultimoReviewFinalEm && !!qa?.em && ativ.ultimoReviewFinalEm < qa.em,
      JSON.stringify({ revisao: ativ?.revisaoDoCodigo, review: ativ?.ultimoReviewFinalEm, qa: qa?.em })
    )
    ok(
      'a QA provou no ambiente (chamar_api no /preview/ da atividade) e o veredito carrega a foto dele, a mesma do ambiente de pé na entrega',
      chamadasDaQa.length >= 2 && sim.chamadas.some((c) => c.papel === 'qa' && c.ok && /preview\//.test(c.texto)) && JSON.stringify(qa?.ambiente?.foto) === JSON.stringify(reg?.entrega?.foto),
      JSON.stringify({ chamadas: chamadasDaQa.length, foto: qa?.ambiente?.foto, entrega: reg?.entrega?.foto })
    )
  }
  ok(
    'a ponte terminou sem erro',
    !erroDaPonte && !estourou,
    erroDaPonte
      ? String(erroDaPonte.stack ?? erroDaPonte).slice(0, 400)
      : estourou
        ? 'limite de tempo'
        : ''
  )

  imprimir('\nConferência:')
  for (const c of confere)
    imprimir(`  ${c.ok ? '✓' : '✗'} ${c.nome}${!c.ok && c.detalhe ? `\n      ${c.detalhe}` : ''}`)
  const tudo = confere.every((c) => c.ok)
  imprimir(`\n${tudo ? 'OK: o fluxo inteiro chegou ao fim.' : 'FALHOU: veja a conferência acima.'}`)
  imprimir(
    `Para ver: ${urlWeb}/p/${APELIDO}  (web com MIKOSHI_RAIZ=${lab.raiz} MIKOSHI_CHECAR_SESSAO=0)`
  )
  api.servidor.close()
  matarPreviewsSobrando()
  process.exit(tudo ? 0 : 1)
}
