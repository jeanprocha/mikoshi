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

console.log(`ferramentas declaradas (Mikoshi): ${declaradas.length}`)
console.log(`liberadas no classificador (Mikoshi): ${livres.length}`)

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
console.log(falhou ? '\nFALHOU (Mikoshi)' : '\nOK — toda ferramenta da Mikoshi foi classificada de proposito')

/**
 * Segunda conferencia, irmã da de cima: a mesma doenca ja apareceu do lado
 * da arquiteta, e duas vezes.
 *
 * 1. `entregar_a_arquiteta` foi criada e esquecida na lista `permitidas` de
 *    ponte-arquiteta.mjs — derrubou o primeiro aceite da etapa 8.4b.
 * 2. `consultar_ambiente` foi criada, registrada em risco.ts e coberta por
 *    65 asserções secas, e ESQUECIDA na mesma lista `permitidas`. No primeiro
 *    uso real (2026-09-08) a arquiteta levou 100% de recusa e travou.
 *
 * Nos dois casos o comentario acima da lista, em MAIUSCULAS, ja avisava que
 * ferramenta nova nasce negada — e o aviso nao impediu nada, porque nenhum
 * teste conferia essa lista de fato. E por isso que existe esta conferencia.
 */
const arquitetaSrc = readFileSync('src/main/arquiteta.ts', 'utf8')
const ponteSrc = readFileSync('ponte/ponte-arquiteta.mjs', 'utf8')

// Nomes declarados em arquiteta.ts: tool('nome', ...) — mesmo formato de
// declaracao usado em ferramentas.ts, mesmo regex.
const declaradasArquiteta = [
  ...arquitetaSrc.matchAll(/^\s{6}tool\(\s*\n?\s*'([a-z_]+)'/gm)
].map((m) => `mcp__arquiteta__${m[1]}`)

// A lista `permitidas` em ponte-arquiteta.mjs: nomes crus, sem prefixo — o
// `.map((n) => \`mcp__arquiteta__${n}\`)` no fim da propria lista e quem
// aplica o prefixo em tempo de execucao.
const blocoPonte = ponteSrc.match(/const permitidas = \[([\s\S]*?)\]\.map/)
const permitidasArquiteta = blocoPonte
  ? [...blocoPonte[1].matchAll(/'([a-z_]+)'/g)].map((m) => `mcp__arquiteta__${m[1]}`)
  : []

/** Ferramentas da arquiteta que DEVEM ficar fora de `permitidas` — decisao consciente. */
const NEGADAS_DE_PROPOSITO_ARQUITETA = []

const naoClassificadasArquiteta = declaradasArquiteta.filter(
  (f) => !permitidasArquiteta.includes(f) && !NEGADAS_DE_PROPOSITO_ARQUITETA.includes(f)
)
const orfasArquiteta = permitidasArquiteta.filter((f) => !declaradasArquiteta.includes(f))

console.log(`\nferramentas declaradas (arquiteta): ${declaradasArquiteta.length}`)
console.log(`permitidas em ponte-arquiteta.mjs: ${permitidasArquiteta.length}`)

if (naoClassificadasArquiteta.length) {
  falhou = true
  console.log(
    '\nERRO — ferramentas da arquiteta declaradas em arquiteta.ts e AUSENTES de `permitidas` em ponte-arquiteta.mjs (a arquiteta vai levar recusa a cada chamada):'
  )
  for (const f of naoClassificadasArquiteta) console.log(`  - ${f.replace('mcp__arquiteta__', '')}`)
  console.log('  Acrescente o nome a lista `permitidas` em ponte/ponte-arquiteta.mjs.')
}
if (orfasArquiteta.length) {
  falhou = true
  console.log(
    '\nERRO — nomes em `permitidas` (ponte-arquiteta.mjs) que nao correspondem a nenhuma ferramenta declarada em arquiteta.ts (lista podre — remocao ou erro de digitacao):'
  )
  for (const f of orfasArquiteta) console.log(`  - ${f.replace('mcp__arquiteta__', '')}`)
}
console.log(
  naoClassificadasArquiteta.length || orfasArquiteta.length
    ? '\nFALHOU (arquiteta)'
    : '\nOK — toda ferramenta da arquiteta foi classificada de proposito'
)

process.exit(falhou ? 1 : 0)
