#!/usr/bin/env node
/**
 * SIMULAÇÃO LOCAL do G.29 (docs/PLANO-G29.md, passo 2) — o fluxo inteiro com agentes, sem gastar modelo:
 *
 *   PO → gate da SPEC → Arquiteta (plano) → gate do plano → techlead e dev → triagem (a fase 2 falha três vezes) →
 *   QA reprova → correção → QA aprova → Arquiteta (fechamento) → review final → correção do review → review limpo →
 *   pendências → consolidar → concluir.
 *
 * As ferramentas, o `atividade.json`, os arquivos de passagem (`spec.json`, `plano.json`, `triagem.json`, `qa.json`,
 * `pendencias.json`…), os gates e a troca de perna da PONTE (`ponte/ponte-arquiteta.mjs`) são os de verdade; o que é falso é
 * o raciocínio dos agentes (um `queryFn` roteirizado por papel, scripts/lib/simulacao-agentes.mjs), o dev e o revisor
 * (scripts/lib/simulacao-dev-falso.mjs), o navegador da QA e, no modo automático, o Jean. Tudo grava numa pasta que imita o
 * HOME da VPS, e é essa pasta que a plataforma web (mikoshi-web) mostra.
 *
 * COMO RODAR
 *
 *   npm run simular:agentes -- [--raiz <pasta>] [--modo automatico|com-jean] [--ritmo <ms>] [--limpar]
 *                              [--porta-api 4780] [--porta-web 47845] [--limite <segundos>] [--sem-build]
 *
 *   --raiz    padrão %USERPROFILE%\Mikoshi\simulacao-g29 (só apaga pasta que tenha a marca .simulacao-g29)
 *   --limpar  apaga a raiz e recria tudo; sem ele a rodada mantém o backlog/ das simulações anteriores
 *   --ritmo   ms entre uma chamada de ferramenta e outra (padrão 1500): é o que dá frequência à tela ao vivo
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
 * `REVIEW.md`, o `fases/fase-N.diff` de cada fase, a `triagem.json` respondida e o `historico.md`.
 */
import { buildSync } from 'esbuild'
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
    semBuild: false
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

// O node tem de estar no PATH dos filhos (o dev falso é `node ponte-trabalho.mjs`, e a fumaça roda `node testar.mjs`).
process.env.PATH = `${dirname(process.execPath)}${process.platform === 'win32' ? ';' : ':'}${process.env.PATH ?? ''}`

// ---------------------------------------------------------------------------------------------------------------------
// A raiz, o repositório do laboratório e o servidor que faz de ambiente de teste
// ---------------------------------------------------------------------------------------------------------------------
const lab = prepararRaiz({ raiz: args.raiz, limpar: args.limpar, portaApi: args.portaApi })
const api = await iniciarServidorDoLab({ pasta: lab.pasta, porta: args.portaApi })
if (api.porta !== args.portaApi) {
  ajustarPorta({ pasta: lab.pasta, porta: api.porta })
  gitDoLab(lab.pasta, 'status', '--porcelain') // só para confirmar que o repositório segue legível
}

// O HOME da simulação: a ponte lê HOME na carga do módulo e o índice SQLite usa `os.homedir()` (USERPROFILE no Windows).
process.env.HOME = lab.raiz
process.env.USERPROFILE = lab.raiz
process.env.MIKOSHI_SEM_FUNDO = '1'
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
  abortou: false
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
    fases.length >= 6 && semDiff.length === 0,
    `sem diff: ${semDiff.join(',') || 'nenhuma'}`
  )
  const triagem = pasta ? lerJson('triagem.json') : null
  ok(
    'triagem.json respondida',
    !!triagem?.resposta,
    JSON.stringify(triagem?.resposta ?? null).slice(0, 120)
  )
  ok('historico.md existe', !!pasta && existsSync(join(pasta, 'historico.md')))
  ok(
    'nenhuma ferramenta recusou o que o roteiro esperava aceito',
    sim.problemas.length === 0,
    sim.problemas.join(' | ')
  )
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
  process.exit(tudo ? 0 : 1)
}
