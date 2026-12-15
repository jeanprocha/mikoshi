#!/usr/bin/env node
/**
 * Mede as bases de conhecimento de um repositório contra os tetos (15/11/2026): `node scripts/conferir-bases.mjs <pasta do repositório>`.
 * Imprime uma linha por arquivo (ARMADILHAS, CLAUDE.md, README da .IA) com linhas e teto, e os ponteiros quebrados de cada um.
 * Sai 1 se algum arquivo passar do teto; ponteiro quebrado só é avisado (o dono arruma na passada seguinte do documentador).
 * Mesmas regras de `ponte/conferencia-das-bases.mjs`, que o documentador usa antes de commitar.
 */
import { existsSync, readFileSync } from 'fs'
import { isAbsolute, join, resolve } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'

const aqui = fileURLToPath(new URL('.', import.meta.url))
const { TETOS, acharIrmaos, acharPastaIA, caminhosCitados, contarLinhas, criarIndiceDeCaminhos, pastasDeQuemCita } = await import(pathToFileURL(resolve(aqui, '..', 'ponte', 'conferencia-das-bases.mjs')).href)

const pasta = process.argv[2] ? resolve(process.argv[2]) : null
if (!pasta || !existsSync(pasta)) {
  console.error('uso: node scripts/conferir-bases.mjs <pasta do repositório>')
  process.exit(2)
}
const prefixoIA = acharPastaIA(pasta) ?? 'docs/.IA'
const arquivos = [
  { rotulo: 'ARMADILHAS', rel: `${prefixoIA}/ARMADILHAS.md`, teto: TETOS.armadilhas },
  { rotulo: 'CLAUDE.md', rel: 'CLAUDE.md', teto: TETOS.claude },
  { rotulo: 'README da .IA', rel: `${prefixoIA}/README.md`, teto: TETOS.readmeDaIA }
]
// O caminho citado é procurado na raiz do repositório, na pasta da .IA e em docs/ (como os documentos costumam citar).
// Depois, o índice do git do repositório e dos irmãos (caminho igual ou terminando em `/<citado>`).
const indiceDeCaminhos = criarIndiceDeCaminhos({ repositorio: pasta, irmaos: acharIrmaos(pasta) })
// 15/12: e a partir da pasta do arquivo que cita e das pastas acima dela, como o documentador (`pastasDeQuemCita`).
const existe = (c, de) => (isAbsolute(c) ? [c] : [join(pasta, c), join(pasta, prefixoIA, c), join(pasta, 'docs', c), ...pastasDeQuemCita(de).map((p) => join(pasta, p, c))]).some((p) => existsSync(p)) || indiceDeCaminhos.tem(c)

let passou = false
for (const a of arquivos) {
  const alvo = join(pasta, a.rel)
  if (!existsSync(alvo)) {
    console.log(`${a.rotulo.padEnd(14)} ${a.rel} — não existe`)
    continue
  }
  const texto = readFileSync(alvo, 'utf8')
  const linhas = contarLinhas(texto)
  const acima = linhas > a.teto
  if (acima) passou = true
  console.log(`${a.rotulo.padEnd(14)} ${a.rel} — ${linhas} linhas, teto ${a.teto}${acima ? ' — ACIMA DO TETO' : ''}`)
  for (const c of caminhosCitados(texto).filter((x) => !existe(x, a.rel))) console.log(`  ponteiro quebrado: ${c}`)
}
process.exit(passou ? 1 : 0)
