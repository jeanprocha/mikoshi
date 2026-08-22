/**
 * Confere que TODA ferramenta da Mikoshi foi classificada de proposito.
 *
 * Nasceu de um bug real: abrir_no_navegador, abrir_arquivo, criar_lembrete,
 * listar/cancelar_lembrete e trabalhar_no_projeto foram criadas sem entrar na
 * lista do classificador, e passaram a pedir confirmacao a cada uso. Como o
 * padrao e "falha fechada", nada quebrou de forma visivel — so ficou
 * irritante, e ninguem percebeu ate um roteiro medir o comportamento.
 *
 * O teste falha se aparecer ferramenta que ninguem decidiu classificar.
 * Ferramenta nova deve ser adicionada a uma das duas listas abaixo, de
 * proposito — inclusive se a decisao for "esta pede confirmacao mesmo".
 */
import { readFileSync } from 'fs'

const ferramentasSrc = readFileSync('src/main/ferramentas.ts', 'utf8')
const riscoSrc = readFileSync('src/main/risco.ts', 'utf8')

// Nomes declarados em ferramentas.ts: tool('nome', ...)
const declaradas = [...ferramentasSrc.matchAll(/^\s{6}tool\(\s*\n?\s*'([a-z_]+)'/gm)].map(
  (m) => `mcp__mikoshi__${m[1]}`
)

// Nomes liberados no classificador.
const bloco = riscoSrc.match(/FERRAMENTAS_MIKOSHI_LIVRES = new Set\(\[([\s\S]*?)\]\)/)
const livres = bloco ? [...bloco[1].matchAll(/'(mcp__mikoshi__[a-z_]+)'/g)].map((m) => m[1]) : []

/** Ferramentas que DEVEM pedir confirmacao — decisao consciente, nao esquecimento. */
const CONFIRMAM_DE_PROPOSITO = []

const naoClassificadas = declaradas.filter(
  (f) => !livres.includes(f) && !CONFIRMAM_DE_PROPOSITO.includes(f)
)
const orfas = livres.filter((f) => !declaradas.includes(f))

console.log(`ferramentas declaradas: ${declaradas.length}`)
console.log(`liberadas no classificador: ${livres.length}`)

let falhou = false
if (naoClassificadas.length) {
  falhou = true
  console.log('\nERRO — ferramentas sem classificacao explicita (vao pedir confirmacao a cada uso):')
  for (const f of naoClassificadas) console.log(`  - ${f}`)
  console.log('  Adicione a FERRAMENTAS_MIKOSHI_LIVRES em risco.ts, ou a CONFIRMAM_DE_PROPOSITO aqui.')
}
if (orfas.length) {
  falhou = true
  console.log('\nERRO — liberadas no classificador mas inexistentes (lista desatualizada):')
  for (const f of orfas) console.log(`  - ${f}`)
}
console.log(falhou ? '\nFALHOU' : '\nOK — toda ferramenta foi classificada de proposito')
process.exit(falhou ? 1 : 0)
