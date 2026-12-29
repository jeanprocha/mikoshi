/**
 * O mapa de dependências de cada suíte do `npm test` — para o `--mudou` rodar só as que o que mudou alcança (10/11: a suíte inteira
 * levava ~22 min, e uma mudança no navegador não precisa reprovar o merge-multi-repo).
 *
 * De onde vêm as dependências de uma suíte (lidas do texto do script, sem rodá-lo):
 *  - o próprio script e os módulos locais que ele importa (`./lib/x.mjs`, `./apoio-*.mjs`), recursivamente;
 *  - caminhos citados: `'src/main/x.ts'`, `'ponte/x.mjs'`, `join(..., 'src', 'main', 'x.ts')` e afins;
 *  - os bundles da ponte que ele usa (`ponte/<nome>.bundle.mjs`, `npm run build:ponte:<nome>`, `ARQUITETA_BUNDLE`), trocados pela
 *    entrada do `package.json` (`build:ponte:<nome>` → `esbuild src/main/<x>.ts`);
 *  - cada arquivo de `src/` alcançado vira a árvore inteira de imports dele, pelo metafile do esbuild (o que o bundle de verdade leva).
 * Suíte em que nada disso aparece fica `semMapa` e roda sempre: na dúvida, roda.
 */
import { buildSync } from 'esbuild'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, posix, relative, resolve } from 'node:path'

const PASTAS_DO_REPO = ['src', 'ponte', 'scripts', 'docs', 'skills', '.claude', 'web', 'fixtures', 'por-conta']
const PASTAS_DE_NOME_SOLTO = ['ponte', 'src/main', 'src/main/agentes']
const posixDe = (p) => p.split('\\').join('/')

/** O script `.mjs` que `test:<nome>` roda (`node scripts/x.mjs ...`), relativo à raiz; `null` se não for esse formato. */
export function scriptDoTeste(pkg, nome) {
  const m = /node\s+(scripts\/[^\s"']+\.mjs)/.exec(pkg.scripts?.[`test:${nome}`] ?? '')
  return m ? m[1] : null
}

/** Os argumentos depois do script (`node scripts/x.mjs --a b`). */
export function argumentosDoTeste(pkg, nome) {
  const s = pkg.scripts?.[`test:${nome}`] ?? ''
  const m = /node\s+scripts\/[^\s"']+\.mjs\s*(.*)$/.exec(s)
  return m && m[1].trim() ? m[1].trim().split(/\s+/) : []
}

/** As entradas dos bundles da ponte: `{ arquiteta: 'src/main/arquiteta.ts', ... }`, lidas dos `build:ponte:<nome>`. */
export function entradasDosBundles(pkg) {
  const r = {}
  for (const [k, v] of Object.entries(pkg.scripts ?? {})) {
    const m = /^build:ponte:([a-z0-9-]+)$/.exec(k)
    const e = /esbuild\s+(\S+\.ts)/.exec(String(v))
    if (m && e) r[m[1]] = e[1]
  }
  return r
}

/** Caminhos do repositório citados num texto de script (relativos à raiz, com `/`). Puro: o teste do mapa usa direto. */
export function caminhosCitados(texto, entradas) {
  const achados = new Set()
  const bundles = new Set()
  // 'src/main/x.ts', "ponte/navegador.mjs", `docs/x.md`
  for (const m of texto.matchAll(/['"`]((?:src|ponte|scripts|docs|skills|\.claude|web|fixtures|por-conta)\/[^'"`\s$]+?)['"`]/g)) achados.add(m[1])
  // join(RAIZ, 'src', 'main', 'arquiteta.ts') — a sequência de literais a partir da primeira pasta do repositório
  // (um nível de parênteses dentro: `join(process.cwd(), 'src', 'main', 'x.ts')`)
  for (const m of texto.matchAll(/join\(((?:[^()]|\([^()]*\))*)\)/g)) {
    const literais = [...m[1].matchAll(/'([^']*)'|"([^"]*)"/g)].map((x) => x[1] ?? x[2])
    const i = literais.findIndex((l) => PASTAS_DO_REPO.includes(l))
    if (i >= 0 && literais.length > i + 1) achados.add(literais.slice(i).join('/'))
  }
  // Nome de arquivo solto ('navegador.mjs', 'mudancas-da-plataforma.md') que existe numa pasta do código: o script chega a ele por uma
  // variável de pasta (DIR, PONTE). Incluir a mais só faz a suíte rodar a mais — o lado seguro.
  for (const m of texto.matchAll(/['"`]([\w.-]+\.(?:mjs|ts|md|json))['"`]/g)) for (const pasta of PASTAS_DE_NOME_SOLTO) achados.add(`${pasta}/${m[1]}`)
  for (const m of texto.matchAll(/ponte\/([a-z0-9-]+)\.bundle\.mjs/g)) bundles.add(m[1])
  for (const m of texto.matchAll(/'([a-z0-9-]+)\.bundle\.mjs'/g)) bundles.add(m[1])
  for (const m of texto.matchAll(/build:ponte:([a-z0-9-]+)/g)) bundles.add(m[1])
  if (/npm run (?:--silent )?build:ponte(?![:\w])/.test(texto)) for (const b of Object.keys(entradas)) bundles.add(b)
  for (const m of texto.matchAll(/\b([A-Z]+)_BUNDLE\b/g)) bundles.add(m[1].toLowerCase())
  const deBundles = [...bundles].map((b) => entradas[b]).filter(Boolean)
  return { citados: [...achados].map((c) => c.replace(/\/+$/, '')), bundles: [...bundles].filter((b) => entradas[b]), entradasDeBundle: deBundles }
}

const arvoreCache = new Map()
/** A árvore de imports de um arquivo de `src/` (o que o bundle dele levaria), relativa à raiz. */
function arvoreDeImports(raiz, entrada) {
  if (arvoreCache.has(entrada)) return arvoreCache.get(entrada)
  let r = [entrada]
  try {
    const b = buildSync({ entryPoints: [join(raiz, entrada)], bundle: true, write: false, metafile: true, platform: 'node', format: 'esm', packages: 'external', logLevel: 'silent', absWorkingDir: raiz })
    r = Object.keys(b.metafile.inputs).map(posixDe).filter((p) => !p.startsWith('node_modules/') && !p.includes(':'))
  } catch {
    /* entrada que não compila sozinha (um .vue, um .json): fica só ela */
  }
  arvoreCache.set(entrada, r)
  return r
}

/** As dependências de um script de teste: `{ arquivos: Set, semMapa: boolean }`. */
export function dependenciasDoScript(raiz, script, entradas) {
  const arquivos = new Set()
  const vistos = new Set()
  let algumCodigo = false
  const visitar = (rel) => {
    if (vistos.has(rel)) return
    vistos.add(rel)
    arquivos.add(rel)
    const abs = join(raiz, rel)
    if (!existsSync(abs)) return
    const texto = readFileSync(abs, 'utf8')
    // módulos locais importados pelo script
    for (const m of texto.matchAll(/(?:from\s+|import\(\s*)['"](\.\.?\/[^'"]+\.m?js)['"]/g)) visitar(posixDe(relative(raiz, resolve(dirname(abs), m[1]))))
    const { citados, entradasDeBundle } = caminhosCitados(texto, entradas)
    for (const c of [...citados, ...entradasDeBundle]) {
      if (!existsSync(join(raiz, c))) continue
      algumCodigo = true
      if (/^src\/.*\.(ts|tsx|mjs|js)$/.test(c)) for (const a of arvoreDeImports(raiz, c)) arquivos.add(a)
      else if (/^scripts\/.*\.mjs$/.test(c)) visitar(c)
      else arquivos.add(c)
    }
  }
  visitar(posixDe(script))
  return { arquivos, semMapa: !algumCodigo }
}

/** Uma mudança nestes arquivos vale para todas as suítes (o executor, o mapa, as dependências, a configuração do TypeScript). */
export const MUDANCA_GERAL = /^(package\.json|package-lock\.json|tsconfig[^/]*\.json|scripts\/testar-tudo\.mjs|scripts\/lib\/mapa-dos-testes\.mjs|scripts\/lib\/externos-de-teste\.mjs)$/

/**
 * Quais suítes o que mudou alcança. `mudados`: caminhos relativos à raiz, com `/`. Devolve `{ todas, escolhidas, motivo }` —
 * `motivo` por suíte: o primeiro arquivo mudado que ela alcança, ou "sem mapa".
 */
export function suitesAlcancadas(mapa, mudados) {
  const geral = mudados.find((m) => MUDANCA_GERAL.test(m))
  if (geral) return { todas: true, escolhidas: Object.keys(mapa), motivo: Object.fromEntries(Object.keys(mapa).map((n) => [n, geral])) }
  const escolhidas = []
  const motivo = {}
  for (const [nome, dep] of Object.entries(mapa)) {
    if (dep.semMapa) {
      escolhidas.push(nome)
      motivo[nome] = 'sem mapa (roda sempre)'
      continue
    }
    const achado = mudados.find((m) => dep.arquivos.has(m))
    if (achado) {
      escolhidas.push(nome)
      motivo[nome] = achado
    }
  }
  return { todas: false, escolhidas, motivo }
}

/** O mapa de todas as suítes `test:*` do package.json. */
export function montarMapa(raiz, pkg, nomes) {
  const entradas = entradasDosBundles(pkg)
  const mapa = {}
  for (const nome of nomes) {
    const script = scriptDoTeste(pkg, nome)
    mapa[nome] = script ? dependenciasDoScript(raiz, script, entradas) : { arquivos: new Set(), semMapa: true }
  }
  return mapa
}

export { posix }
