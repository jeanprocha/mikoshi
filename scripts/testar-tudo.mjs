#!/usr/bin/env node
/**
 * `npm test` — roda todo `test:*` do `package.json`, cada uma com 5 min de teto, imprime uma linha por suíte e um resumo no fim.
 * Sai 1 se alguma falhar.
 *
 * Não existe um `npm test` de verdade porque as suítes são scripts `.mjs`
 * independentes (`scripts/testar-*.mjs`/`verificar-*.mjs`), não um runner
 * (vitest/jest) que descobre arquivo — então "rodar tudo" precisa ler a
 * lista do `package.json` e disparar cada `npm run test:<nome>` por conta
 * própria. Este script é esse agregador.
 *
 * Opções:
 *   --so <parte-do-nome>   só roda suítes cujo nome (sem o prefixo "test:")
 *                          contém esta substring
 *   --pular <a,b,c>        pula os nomes listados (separados por vírgula)
 *   --rapido               pula as suítes que DEPENDEM DA VPS (abaixo) —
 *                          útil quando ela está fora do ar
 *   --mudou                só as suítes que o que mudou alcança (não commitado + commits que o origin não tem);
 *                          `--desde <ref>` troca a referência; `--listar` só mostra quais e por quê
 *   --paralelo <n>         quantas rodam juntas (padrão: núcleos − 2, até 8); `--serie` roda uma por vez
 *
 * 10/11: as suítes rodam em PARALELO (eram ~22 min em série), com os bundles da ponte feitos uma vez no começo e uma fila exclusiva
 * para as que falam com a VPS ou usam a pasta do usuário.
 *
 * Suítes que DEPENDEM DA VPS (chamam `ssh` de verdade — achadas com
 * `grep -l ssh scripts/testar-*.mjs`, em 2026-09-14):
 *   ambientes, arquivos-vps, assumir, aviso-direto, avisos, cabine,
 *   documentos, envelope, espelho, gate-do-plano, linha-do-tempo,
 *   memoria-trabalho, mente, miniatura, producao-autonoma, releitura,
 *   ssh-vps, terminais, vigia, vigias
 *
 * Se a lista de scripts que usam `ssh` mudar, atualize `DEPENDEM_DA_VPS`
 * abaixo também (não é derivada automaticamente para o `--rapido` não
 * silenciosamente pular suíte nova sem revisão).
 */
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { limparDistTesteAvulso } from './lib/limpar-dist-teste.mjs'
import { argumentosDoTeste, entradasDosBundles, montarMapa, scriptDoTeste, suitesAlcancadas } from './lib/mapa-dos-testes.mjs'

const DEPENDEM_DA_VPS = [
  'ambientes',
  'arquivos-vps',
  'assumir',
  'aviso-direto',
  'avisos',
  'cabine',
  'documentos',
  'envelope',
  'espelho',
  'gate-do-plano',
  'linha-do-tempo',
  'memoria-trabalho',
  'mente',
  'multi-repo',
  'navegador',
  'miniatura',
  'producao-autonoma',
  'releitura',
  'ssh-vps',
  'terminais',
  'vigia',
  'vigias'
]

const TETO_MS = 5 * 60 * 1000
/** As suítes que passam do teto comum sem defeito. */
// 08/11: o navegador real na VPS ganhou casos (diagnóstico da falha, sessão guardada) e passou de 5 min; o juiz chama o modelo de verdade.
// 10/11: o multi-repo saiu daqui — ~9.900 processos git levavam 6 a 9 min no Windows e estouravam os 10 min; agora roda na VPS (~2 min).
// 16/11: as três maiores suítes secas levam cerca de 2 min sozinhas (agentes-ferramentas 115 s, documentador 121 s) e, com 8 em paralelo, 2,4 a 2,6 vezes
// isso: fecharam em 272 s, 285 s e mais de 300 s numa bateria de 130 suítes com a máquina parada. Estouravam o teto comum sem asserção vermelha.
// 18/12: o executor tem ~145 casos com git e processos de verdade: 265 s sozinho na produção (ea107a7) e 344 s com os casos do segundo canal; sem asserção vermelha, estourava os 5 min.
// 19/12: com os casos cruzados dos lotes B3a e C (processos de verdade, bundles esbuild) e a bateria inteira em paralelo, o executor passou de 9 min
// sem asserção vermelha; 14 min dão folga sem esconder travamento de verdade.
const TETO_POR_SUITE = { executor: 14 * 60 * 1000, navegador: 9 * 60 * 1000, juiz: 9 * 60 * 1000, 'agentes-ferramentas': 9 * 60 * 1000, 'agentes-pernas': 9 * 60 * 1000, documentador: 9 * 60 * 1000 }

function analisarArgv(argv) {
  const opcoes = { so: null, pular: [], rapido: false, mudou: false, desde: null, listar: false, serie: false, paralelo: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--so') opcoes.so = argv[++i] ?? null
    else if (a === '--pular') {
      opcoes.pular = (argv[++i] ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    } else if (a === '--rapido') opcoes.rapido = true
    else if (a === '--mudou') opcoes.mudou = true
    else if (a === '--desde') {
      opcoes.mudou = true
      opcoes.desde = argv[++i] ?? null
    } else if (a === '--listar') opcoes.listar = true
    else if (a === '--serie') opcoes.serie = true
    else if (a === '--paralelo') opcoes.paralelo = Number(argv[++i]) || null
  }
  return opcoes
}

function formatarDuracao(ms) {
  return `${(ms / 1000).toFixed(1).replace('.', ',')} s`
}

function formatarDuracaoTotal(ms) {
  const totalSeg = Math.round(ms / 1000)
  const min = Math.floor(totalSeg / 60)
  const seg = totalSeg % 60
  return min > 0 ? `${min}m${seg}s` : `${seg}s`
}

const opcoes = analisarArgv(process.argv.slice(2))

// 15/11 (etapa 3c): as pastas soltas de execuções avulsas (205 delas, 327 MB, triplicaram o tempo da `agentes-ferramentas`) saem no começo.
{
  const apagadas = limparDistTesteAvulso(fileURLToPath(new URL('../dist-teste', import.meta.url)))
  if (apagadas.length) console.log(`dist-teste: ${apagadas.length} pasta(s) solta(s) com mais de 1 h apagada(s).`)
}

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
let nomes = Object.keys(pkg.scripts)
  .filter((k) => k.startsWith('test:'))
  .map((k) => k.slice('test:'.length))

if (opcoes.so) nomes = nomes.filter((n) => n.includes(opcoes.so))
if (opcoes.pular.length > 0) nomes = nomes.filter((n) => !opcoes.pular.includes(n))
if (opcoes.rapido) nomes = nomes.filter((n) => !DEPENDEM_DA_VPS.includes(n))

// --mudou: só as suítes que o que mudou alcança (o mapa: scripts/lib/mapa-dos-testes.mjs). "O que mudou" = o que não foi commitado
// (incluindo arquivo novo) + os commits que ainda não estão no origin desta branch (ou desde `--desde <ref>`).
const RAIZ = fileURLToPath(new URL('..', import.meta.url))
const motivoDaEscolha = {}
if (opcoes.mudou) {
  const git = (args) => {
    const r = spawnSync('git', args, { cwd: RAIZ, encoding: 'utf8' })
    return r.status === 0 ? r.stdout.split('\n').map((l) => l.trim()).filter(Boolean) : []
  }
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD'])[0] ?? ''
  const desde = opcoes.desde ?? (git(['rev-parse', '--verify', '--quiet', `origin/${branch}`]).length ? `origin/${branch}` : null)
  const mudados = [...new Set([...git(['diff', '--name-only', 'HEAD']), ...git(['ls-files', '--others', '--exclude-standard']), ...(desde ? git(['diff', '--name-only', `${desde}...HEAD`]) : [])])]
  if (!mudados.length) {
    console.log(`Nada mudou${desde ? ` (desde ${desde})` : ''}: nenhuma suíte a rodar.`)
    process.exit(0)
  }
  const mapa = montarMapa(RAIZ, pkg, nomes)
  const r = suitesAlcancadas(mapa, mudados)
  Object.assign(motivoDaEscolha, r.motivo)
  console.log(`Mudaram ${mudados.length} arquivo(s)${desde ? ` (não commitados + desde ${desde})` : ''}: ${r.todas ? `"${r.motivo[nomes[0]]}" vale para todas` : `${r.escolhidas.length} de ${nomes.length} suítes alcançadas`}.`)
  nomes = nomes.filter((n) => r.escolhidas.includes(n))
}

if (nomes.length === 0) {
  console.log('Nenhuma suíte de teste bate com os filtros dados.')
  process.exit(opcoes.mudou ? 0 : 1)
}
if (opcoes.listar) {
  for (const n of nomes) console.log(`${n}${motivoDaEscolha[n] ? `  ← ${motivoDaEscolha[n]}` : ''}`)
  process.exit(0)
}

// Os bundles da ponte, UMA vez: 12 suítes os refaziam por conta própria e, em paralelo, uma sobrescreveria o arquivo da outra.
// As suítes leem os caminhos destas variáveis e não recompilam (MIKOSHI_BUNDLES_PRONTOS para as que só checam isso).
const ambiente = { ...process.env, MIKOSHI_BUNDLES_PRONTOS: '1' }
{
  const inicio = Date.now()
  const b = spawnSync('npm run --silent build:ponte', { cwd: RAIZ, shell: true, encoding: 'utf8' })
  if (b.status !== 0) {
    console.log(`✗ build da ponte falhou — nenhuma suíte rodou:\n${b.stdout ?? ''}${b.stderr ?? ''}`)
    process.exit(1)
  }
  for (const [nomeDoBundle] of Object.entries(entradasDosBundles(pkg))) {
    // Relativo à raiz (o cwd das suítes): há suíte que monta `join(process.cwd(), process.env.X_BUNDLE)`.
    ambiente[`${nomeDoBundle.toUpperCase()}_BUNDLE`] = `ponte/${nomeDoBundle}.bundle.mjs`
  }
  console.log(`bundles da ponte: ${formatarDuracao(Date.now() - inicio)}`)
}

/**
 * Em paralelo, com uma fila EXCLUSIVA (uma de cada vez, junto das outras): as que falam com a VPS por ssh e as que usam a pasta do
 * usuário sem isolar. As outras usam pastas temporárias próprias. Ordem: as mais demoradas da última rodada primeiro (o tempo total
 * tende ao da maior), e o tempo de cada uma fica em dist-teste/tempos-das-suites.json para a próxima.
 */
const EXCLUSIVAS = new Set([...DEPENDEM_DA_VPS, 'lote-0711', 'modelo'])
// O navegador (Chromium de verdade na VPS, ~6 min) tem fila própria: na exclusiva, somado às outras da VPS, seria o gargalo.
const FILA_PROPRIA = ['navegador']
const ARQUIVO_DE_TEMPOS = join(RAIZ, 'dist-teste', 'tempos-das-suites.json')
let tempos = {}
try {
  tempos = JSON.parse(readFileSync(ARQUIVO_DE_TEMPOS, 'utf8'))
} catch {
  tempos = {}
}
const porTempo = (a, b) => (tempos[b] ?? 30_000) - (tempos[a] ?? 30_000)
const filaComum = nomes.filter((n) => !EXCLUSIVAS.has(n) && !FILA_PROPRIA.includes(n)).sort(porTempo)
const filaExclusiva = nomes.filter((n) => EXCLUSIVAS.has(n) && !FILA_PROPRIA.includes(n)).sort(porTempo)
const filasProprias = FILA_PROPRIA.filter((n) => nomes.includes(n)).map((n) => [n])
const paralelo = opcoes.serie ? 1 : Math.max(1, opcoes.paralelo ?? Math.min(8, Math.max(2, cpus().length - 2)))

function rodarSuite(nome) {
  return new Promise((pronto) => {
    const script = scriptDoTeste(pkg, nome)
    const inicio = Date.now()
    const teto = TETO_POR_SUITE[nome] ?? TETO_MS
    // `node scripts/x.mjs` direto (sem `npm run`, que custava ~1 s por suíte); formato desconhecido cai no npm.
    // Cada suíte com a sua `dist-teste` (MIKOSHI_DIST_TESTE): 27 delas apagam a pasta inteira no fim, e em paralelo levariam junto as
    // pastas das outras. A pasta fica dentro do repositório para os bundles de teste acharem o node_modules.
    const dist = join(RAIZ, 'dist-teste', 'suites', nome)
    rmSync(dist, { recursive: true, force: true })
    mkdirSync(dist, { recursive: true })
    // 16/11: a pasta de teste fica DENTRO do repositório, e o git chamado numa pasta de projeto de mentira (sem `.git`) subia até o repositório
    // de verdade: com a árvore limpa, a suíte lote-1511 fez `fetch` e `checkout main` no worktree de quem a rodava. O teto faz a busca do git
    // parar em `dist-teste`; o repositório que o próprio teste cria (`git init`) continua valendo, e o git na raiz também.
    const env = { ...ambiente, MIKOSHI_DIST_TESTE: dist, GIT_CEILING_DIRECTORIES: join(RAIZ, 'dist-teste').replace(/\\/g, '/') }
    // stdin FECHADO, como o spawnSync de antes: suíte que importa a ponte (que escuta o stdin) esperaria entrada para sempre.
    const stdio = ['ignore', 'pipe', 'pipe']
    const filho = script
      ? spawn(process.execPath, [script, ...argumentosDoTeste(pkg, nome)], { cwd: RAIZ, env, stdio })
      : spawn(`npm run --silent test:${nome}`, { cwd: RAIZ, env, shell: true, stdio })
    let saida = ''
    filho.stdout.on('data', (d) => (saida += d))
    filho.stderr.on('data', (d) => (saida += d))
    let estourou = false
    const relogio = setTimeout(() => {
      estourou = true
      filho.kill()
    }, teto)
    filho.on('close', (codigo) => {
      clearTimeout(relogio)
      rmSync(dist, { recursive: true, force: true, maxRetries: 2 })
      pronto({ nome, codigo, estourou, ms: Date.now() - inicio, saida, teto })
    })
  })
}

const inicioTotal = Date.now()
const resultados = []
async function trabalhador(fila) {
  while (fila.length) {
    const nome = fila.shift()
    const r = await rodarSuite(nome)
    resultados.push(r)
    const passou = !r.estourou && r.codigo === 0
    if (passou) tempos[nome] = r.ms
    console.log(passou ? `✓ ${nome} ${formatarDuracao(r.ms)}` : r.estourou ? `✗ ${nome} (estourou o teto de ${formatarDuracaoTotal(r.teto)})` : `✗ ${nome} (rc=${r.codigo}, ${formatarDuracao(r.ms)})`)
  }
}
await Promise.all([trabalhador(filaExclusiva), ...filasProprias.map((f) => trabalhador(f)), ...Array.from({ length: paralelo }, () => trabalhador(filaComum))])

try {
  mkdirSync(dirname(ARQUIVO_DE_TEMPOS), { recursive: true })
  writeFileSync(ARQUIVO_DE_TEMPOS, JSON.stringify(tempos, null, 2))
} catch {
  /* sem cache de tempos, a próxima rodada só não ordena */
}

const falharam = resultados.filter((r) => r.estourou || r.codigo !== 0)
for (const r of falharam) {
  console.log(`\n✗ ${r.nome}${r.estourou ? ` (estourou o teto de ${formatarDuracaoTotal(r.teto)})` : ` (rc=${r.codigo})`}`)
  for (const linha of r.saida.trim().split('\n').slice(-60)) console.log(`    ${linha}`)
}
const duracaoTotal = Date.now() - inicioTotal
console.log('')
console.log(`${nomes.length} suítes · ${nomes.length - falharam.length} ✓ · ${falharam.length} ✗ · ${formatarDuracaoTotal(duracaoTotal)} (${paralelo} em paralelo + fila exclusiva)`)
if (falharam.length) console.log(`Falharam: ${falharam.map((r) => r.nome).join(', ')}`)

process.exit(falharam.length === 0 ? 0 : 1)
