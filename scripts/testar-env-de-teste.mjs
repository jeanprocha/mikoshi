#!/usr/bin/env node
/**
 * TESTE do `.env` de teste gerado pela plataforma (`src/main/envDeTeste.ts`, decisão do Jean de 2026-10-25) e do campo
 * `envDeTeste` do `ambientes.json` (`src/main/ambientes.ts`). Repositórios git TEMPORÁRIOS de verdade (o `git check-ignore`
 * é parte do que se prova), sem rede e sem segredo.
 *
 * Prova, em ordem:
 *  1. repositório que ignora `.env` e declara `envDeTeste`: o `.env` nasce com o base, os `valores` aplicados, uma chave nova
 *     ao fim e `APP_KEY` no formato do Laravel (`base64:` + 32 bytes); permissão 600 (fora do Windows);
 *  2. a linha devolvida é só "gerado .env de teste em <repo>" — nenhum valor, nenhuma chave;
 *  3. segunda chamada: nada a dizer e o arquivo intacto (mesmo editado à mão: nunca sobrescreve);
 *  4. `.env` que já existia (do Jean) nunca é tocado;
 *  5. `.env` NÃO ignorado pelo git: não cria, avisa; pasta que nem é repositório: idem;
 *  6. base ausente, fora do repositório (`../`) ou absoluto: não cria, avisa;
 *  7. `APP_KEY` já preenchido no base fica como está; o `APP_KEY` de `valores` vale, se declarado;
 *  8. valor com espaço/aspas sai citado de um jeito que o dotenv lê; base com CRLF não vira lixo;
 *  9. escolha do ambiente (o da atividade; sem ele, o primeiro que declara) e repositório sem o campo: silêncio;
 * 10. `ambientes.json` com `envDeTeste` inválido (valor com quebra de linha, chave estranha) é recusado pela leitura;
 * 11. projeto com vários repositórios: um por um, cada um com o seu resultado.
 *
 * Rode com `npm run test:env-de-teste`.
 */
import { buildSync } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'env-de-teste-'))
const outfile = join(dir, 'env-de-teste.mjs')
buildSync({ entryPoints: ['src/main/envDeTeste.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
const { prepararEnvDeTesteDosClones, gerarEnvDeTeste, montarEnvDeTeste } = await import(pathToFileURL(outfile).href)
const ambientesMod = join(dir, 'ambientes.mjs')
buildSync({ entryPoints: ['src/main/ambientes.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: ambientesMod, logLevel: 'error' })
const { lerAmbientes } = await import(pathToFileURL(ambientesMod).href)

let falhas = 0
function ok(cond, descricao) {
  if (cond) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'ignore' })
const temporarios = []

/** Um repositório git de verdade; `ignora` põe `.env` no .gitignore. */
function repo({ ignora = true, base = 'APP_NAME=Laravel\nAPP_ENV=local\nAPP_KEY=\nDB_CONNECTION=sqlite\nREDIS_PASSWORD=null\n', baseNome = '.env.example', ambientes } = {}) {
  const pasta = mkdtempSync(join(tmpdir(), 'env-de-teste-repo-'))
  temporarios.push(pasta)
  git(pasta, 'init', '-q')
  if (ignora) writeFileSync(join(pasta, '.gitignore'), '.env\nvendor/\n')
  if (base !== null) writeFileSync(join(pasta, baseNome), base)
  if (ambientes !== undefined) {
    mkdirSync(join(pasta, 'docs', '.IA', 'environment'), { recursive: true })
    writeFileSync(join(pasta, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify(ambientes))
  }
  return pasta
}

const AMBIENTE = (envDeTeste, extra = {}) => ({ host: 'mikoshi', pasta: '/x', branchBase: 'homolog', ...(envDeTeste ? { envDeTeste } : {}), ...extra })
const SPEC = { base: '.env.example', valores: { APP_ENV: 'testing', APP_DEBUG: 'false', CACHE_STORE: 'array' } }

console.log('\n1. repositório que ignora .env e declara envDeTeste: o .env nasce')
{
  const pasta = repo({ ambientes: { desenvolvimento: AMBIENTE(SPEC) } })
  const linhas = prepararEnvDeTesteDosClones([{ nome: 'api', pasta }])
  const env = readFileSync(join(pasta, '.env'), 'utf8')
  ok(/^APP_ENV=testing$/m.test(env), 'APP_ENV veio de `valores` (sobrescreveu o local do base)')
  ok(/^APP_NAME=Laravel$/m.test(env) && /^DB_CONNECTION=sqlite$/m.test(env), 'o resto do base foi copiado')
  ok(/^APP_DEBUG=false$/m.test(env) && /^CACHE_STORE=array$/m.test(env), 'chave de `valores` que o base não tinha foi acrescentada')
  const chave = /^APP_KEY=(.*)$/m.exec(env)?.[1] ?? ''
  ok(/^base64:[A-Za-z0-9+/]{43}=$/.test(chave), `APP_KEY no formato do Laravel (base64: + 32 bytes), veio "${chave.replace(/./g, (c, i) => (i < 7 ? c : '*'))}"`)
  if (process.platform !== 'win32') ok((statSync(join(pasta, '.env')).mode & 0o777) === 0o600, 'permissão 600')
  else console.log('  - permissão 600 não se aplica no Windows')
  let ignorado = true
  try {
    git(pasta, 'check-ignore', '-q', '.env')
  } catch {
    ignorado = false
  }
  ok(ignorado, 'o .env criado está ignorado pelo git')

  console.log('\n2. a linha devolvida não carrega valor nenhum')
  ok(linhas.length === 1 && linhas[0] === 'gerado .env de teste em api', `só "gerado .env de teste em api", veio ${JSON.stringify(linhas)}`)
  ok(!linhas.join('').includes(chave) && !linhas.join('').includes('testing'), 'nem a chave gerada nem um valor aparecem')

  console.log('\n3. segunda chamada: silêncio e arquivo intacto, mesmo editado à mão')
  writeFileSync(join(pasta, '.env'), `${env}EDITADO_A_MAO=1\n`)
  const de_novo = prepararEnvDeTesteDosClones([{ nome: 'api', pasta }])
  ok(de_novo.length === 0, 'nenhuma linha na segunda vez')
  ok(readFileSync(join(pasta, '.env'), 'utf8').endsWith('EDITADO_A_MAO=1\n'), 'a edição à mão continua lá (nunca sobrescreve)')
}

console.log('\n4. .env do Jean que já existia nunca é tocado')
{
  const pasta = repo({ ambientes: { dev: AMBIENTE(SPEC) } })
  writeFileSync(join(pasta, '.env'), 'APP_KEY=base64:do-jean\nDB_PASSWORD=segredo-dele\n')
  const antes = readFileSync(join(pasta, '.env'), 'utf8')
  const linhas = prepararEnvDeTesteDosClones([{ nome: 'api', pasta }])
  ok(linhas.length === 0, 'sem linha')
  ok(readFileSync(join(pasta, '.env'), 'utf8') === antes, 'conteúdo idêntico')
}

console.log('\n5. .env não ignorado pelo git, ou pasta que não é repositório: não cria, avisa')
{
  const pasta = repo({ ignora: false, ambientes: { dev: AMBIENTE(SPEC) } })
  const linhas = prepararEnvDeTesteDosClones([{ nome: 'api', pasta }])
  ok(!existsSync(join(pasta, '.env')), 'o .env NÃO foi criado')
  ok(linhas.length === 1 && linhas[0].startsWith('⚠ api:') && linhas[0].includes('ignorado'), `aviso explica (ignorado pelo git), veio ${JSON.stringify(linhas)}`)

  const solta = mkdtempSync(join(tmpdir(), 'env-de-teste-solta-'))
  temporarios.push(solta)
  writeFileSync(join(solta, '.env.example'), 'A=1\n')
  const r = gerarEnvDeTeste(solta, 'solta', { base: '.env.example' })
  ok(r.resultado === 'aviso' && !existsSync(join(solta, '.env')), 'pasta fora de repositório git: aviso, sem .env')
}

console.log('\n6. base ausente, fora do repositório ou absoluto: não cria, avisa')
{
  const pasta = repo({ ambientes: { dev: AMBIENTE({ base: '.env.nao-existe' }) } })
  const l1 = prepararEnvDeTesteDosClones([{ nome: 'api', pasta }])
  ok(l1.length === 1 && l1[0].includes('não existe') && !existsSync(join(pasta, '.env')), `base ausente: aviso, veio ${JSON.stringify(l1)}`)
  const fora = join(pasta, '..', 'fora.env')
  writeFileSync(fora, 'SEGREDO_DE_FORA=1\n')
  temporarios.push(fora)
  const r1 = gerarEnvDeTeste(pasta, 'api', { base: '../fora.env' })
  const r2 = gerarEnvDeTeste(pasta, 'api', { base: fora })
  ok(r1.resultado === 'aviso' && r2.resultado === 'aviso' && !existsSync(join(pasta, '.env')), 'base com `../` ou absoluto é recusado e nada é criado')
}

console.log('\n7. APP_KEY: o do base preenchido fica; o de `valores` vale se declarado')
{
  const pasta = repo({ base: 'APP_KEY=base64:ja-vem-do-base\nX=1\n' })
  gerarEnvDeTeste(pasta, 'api', { base: '.env.example' })
  ok(/^APP_KEY=base64:ja-vem-do-base$/m.test(readFileSync(join(pasta, '.env'), 'utf8')), 'APP_KEY preenchido no base não é trocado')
  const outro = repo({})
  gerarEnvDeTeste(outro, 'api', { base: '.env.example', valores: { APP_KEY: 'base64:declarada' } })
  ok(/^APP_KEY=base64:declarada$/m.test(readFileSync(join(outro, '.env'), 'utf8')), 'APP_KEY em `valores` vale')
  const duas = montarEnvDeTeste('APP_KEY=\nAPP_KEY2=\n', {}, () => 'base64:fixa')
  ok(duas === 'APP_KEY=base64:fixa\nAPP_KEY2=\n', 'só a chave APP_KEY exata é preenchida')
  const aspas = montarEnvDeTeste('APP_KEY=""\n', {}, () => 'base64:fixa')
  ok(aspas === 'APP_KEY=base64:fixa\n', 'APP_KEY="" (vazio entre aspas) também é vazio')
}

console.log('\n8. valores com espaço/aspas e base com CRLF')
{
  const t = montarEnvDeTeste('A=1\r\n# comentario\r\nB=2\r\n', { NOME: 'CTRLE7 DEMO', COM_ASPA: "it's $x", PLANO: 'http://localhost:8000' })
  ok(!t.includes('\r'), 'sem CR sobrando')
  ok(t.includes("NOME='CTRLE7 DEMO'"), 'valor com espaço entre aspas simples')
  ok(t.includes('COM_ASPA="it\'s \\$x"'), 'valor com aspa simples entre aspas duplas, $ escapado')
  ok(t.includes('PLANO=http://localhost:8000') && t.includes('# comentario'), 'valor simples cru e comentário preservado')
}

console.log('\n9. escolha do ambiente e repositório sem o campo')
{
  const pasta = repo({
    ambientes: { homologacao: AMBIENTE(null), desenvolvimento: AMBIENTE({ base: '.env.example', valores: { QUAL: 'dev' } }), outro: AMBIENTE({ base: '.env.example', valores: { QUAL: 'outro' } }) }
  })
  prepararEnvDeTesteDosClones([{ nome: 'api', pasta }])
  ok(/^QUAL=dev$/m.test(readFileSync(join(pasta, '.env'), 'utf8')), 'sem ambiente da atividade: o primeiro que declara')
  rmSync(join(pasta, '.env'))
  prepararEnvDeTesteDosClones([{ nome: 'api', pasta }], 'outro')
  ok(/^QUAL=outro$/m.test(readFileSync(join(pasta, '.env'), 'utf8')), 'com ambiente da atividade: o dele')
  const semCampo = repo({ ambientes: { dev: AMBIENTE(null) } })
  ok(prepararEnvDeTesteDosClones([{ nome: 'web', pasta: semCampo }]).length === 0 && !existsSync(join(semCampo, '.env')), 'repositório sem envDeTeste: silêncio e nada criado')
  const semArquivo = repo({})
  ok(prepararEnvDeTesteDosClones([{ nome: 'web', pasta: semArquivo }]).length === 0, 'repositório sem ambientes.json: silêncio')
}

console.log('\n10. envDeTeste inválido é recusado na leitura do ambientes.json')
{
  const base = { ambientes: {} }
  for (const [rotulo, env] of [
    ['valor com quebra de linha', { base: '.env.example', valores: { A: 'x\nB=y' } }],
    ['nome de variável estranho', { base: '.env.example', valores: { 'A B': 'x' } }],
    ['sem base', { valores: { A: 'x' } }],
    ['valor que não é texto', { base: '.env.example', valores: { A: 1 } }]
  ]) {
    const pasta = repo({ ambientes: { dev: { host: 'h', pasta: '/p', branchBase: 'b', envDeTeste: env } } })
    let erro = ''
    try {
      lerAmbientes(pasta)
    } catch (e) {
      erro = String(e.message)
    }
    ok(erro.includes('envDeTeste'), `${rotulo}: ${erro ? 'recusado' : 'ACEITO'}`)
    ok(prepararEnvDeTesteDosClones([{ nome: 'api', pasta }]).length === 0 && !existsSync(join(pasta, '.env')), `${rotulo}: nada é criado`)
  }
  void base
}

console.log('\n11. projeto com vários repositórios: um resultado por repositório')
{
  const api = repo({ ambientes: { dev: AMBIENTE(SPEC) } })
  const sujo = repo({ ignora: false, ambientes: { dev: AMBIENTE(SPEC) } })
  const web = repo({ ambientes: { dev: AMBIENTE(null) } })
  const linhas = prepararEnvDeTesteDosClones([
    { nome: 'api', pasta: api },
    { nome: 'sujo', pasta: sujo },
    { nome: 'web', pasta: web }
  ])
  ok(linhas.length === 2 && linhas[0] === 'gerado .env de teste em api' && linhas[1].startsWith('⚠ sujo:'), `api gerado, sujo avisado, web calado: ${JSON.stringify(linhas)}`)
}

for (const p of temporarios) rmSync(p, { recursive: true, force: true })
void chmodSync
rmSync(DIST_TESTE, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
