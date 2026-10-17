/**
 * `npm run test:pasta-ia` — onde a `.IA` do projeto mora (src/main/pastaIA.ts).
 *
 * O padrão é `docs/.IA` (formato da REIN, versionada; environment/, state/ e
 * rascunho/ ficam fora do git). A `.IA` da raiz é o formato antigo e só vale
 * onde existe e a nova não. Confere pela porta que a ponte usa de verdade: o
 * `lerAmbientes` do pacote `ambientes.bundle.mjs`.
 */
import { execSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const bundle = process.env.AMBIENTES_BUNDLE
if (!bundle) execSync('npm run --silent build:ponte:ambientes', { stdio: 'inherit' })
const { lerAmbientes } = await import(pathToFileURL(resolve(bundle ?? 'ponte/ambientes.bundle.mjs')).href)

let total = 0
let falhou = 0
const conferir = (rotulo, ok, detalhe) => {
  total++
  if (!ok) {
    falhou++
    console.log(`FALHOU  ${rotulo}${detalhe ? `\n        ${detalhe}` : ''}`)
  }
}
const ambiente = (branch) => JSON.stringify({ hml: { host: 'h', pasta: '/p', branchBase: branch } })

const raiz = mkdtempSync(join(tmpdir(), 'pasta-ia-'))
try {
  // Projeto novo: docs/.IA.
  const novo = join(raiz, 'novo')
  mkdirSync(join(novo, 'docs', '.IA', 'environment'), { recursive: true })
  writeFileSync(join(novo, 'docs', '.IA', 'environment', 'ambientes.json'), ambiente('homolog'))
  conferir('docs/.IA: lerAmbientes acha o ambientes.json', lerAmbientes(novo).hml?.branchBase === 'homolog')

  // Projeto antigo: só a .IA da raiz.
  const antigo = join(raiz, 'antigo')
  mkdirSync(join(antigo, '.IA', 'environment'), { recursive: true })
  writeFileSync(join(antigo, '.IA', 'environment', 'ambientes.json'), ambiente('main'))
  conferir('.IA antiga: continua valendo onde a docs/.IA não existe', lerAmbientes(antigo).hml?.branchBase === 'main')

  // Os dois: vale a docs/.IA.
  mkdirSync(join(antigo, 'docs', '.IA', 'environment'), { recursive: true })
  writeFileSync(join(antigo, 'docs', '.IA', 'environment', 'ambientes.json'), ambiente('develop'))
  conferir('com as duas, vale a docs/.IA', lerAmbientes(antigo).hml?.branchBase === 'develop')

  // Nenhuma: a mensagem aponta para o lugar novo.
  const vazio = join(raiz, 'vazio')
  mkdirSync(vazio)
  let msg = ''
  try {
    lerAmbientes(vazio)
  } catch (e) {
    msg = String(e.message)
  }
  conferir('sem .IA: o erro aponta docs/.IA', /docs[\\/]\.IA[\\/]environment[\\/]ambientes\.json/.test(msg), msg)
} finally {
  rmSync(raiz, { recursive: true, force: true })
}

console.log(`${total - falhou}/${total} ok`)
process.exit(falhou ? 1 : 0)
