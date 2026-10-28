/**
 * Confere que toda ferramenta declarada no servidor MCP da arquiteta está na
 * lista fechada `permitidas` de `ponte/ponte-arquiteta.mjs` (docs/G8.8-AMBIENTE-DKT.md
 * §8.8, "A proposta de teste que este achado pede").
 *
 * O defeito que este teste existe para pegar já derrubou dois aceites, dos
 * dois lados possíveis:
 *
 * 1. `entregar_a_arquiteta` foi criada e esquecida em `permitidas` (1º
 *    aceite da 8.4b).
 * 2. `consultar_ambiente` foi criada, registrada em risco.ts e coberta por
 *    65 asserções secas, e ESQUECIDA em `permitidas` de novo. No primeiro
 *    uso real a arquiteta levou 100% de recusa e travou (2026-09-08).
 *
 * Nos dois casos havia um comentário em MAIÚSCULAS avisando, acima da
 * própria lista, e o aviso não impediu nada porque nenhum teste conferia a
 * lista de fato. É por isso que esta conferência é código, não comentário:
 * `src/main/arquiteta.ts` declara o que o servidor MCP expõe, e
 * `ponte/ponte-arquiteta.mjs` decide o que o SDK recebe como `allowedTools`
 * (`permitidas.map(n => \`mcp__arquiteta__${n}\`)`), e as duas listas vivem
 * em arquivos diferentes, escritos em momentos diferentes. Só comparar as
 * duas por igualdade de conjunto pega a divergência antes do primeiro uso
 * real, não depois.
 *
 * Separado de `verificar-ferramentas.mjs` (que faz a mesma pergunta do lado
 * da Mikoshi, contra risco.ts) porque as duas listas não têm nada em comum
 * além do formato: são servidores MCP diferentes, arquivos diferentes,
 * decisões de pessoas diferentes em momentos diferentes. Rode com
 * `npm run test:permitidas`.
 */
import { readFileSync } from 'fs'

const arquitetaSrc = readFileSync('src/main/arquiteta.ts', 'utf8')
const ponteSrc = readFileSync('ponte/ponte-arquiteta.mjs', 'utf8')

// Nomes declarados em arquiteta.ts: tool('nome', ...), mesmo formato de
// declaracao usado em ferramentas.ts (ver verificar-ferramentas.mjs).
const declaradas = [...arquitetaSrc.matchAll(/^\s{6}tool\(\s*\n?\s*'([a-z_]+)'/gm)].map(
  (m) => `mcp__arquiteta__${m[1]}`
)

// G.20 §4: a lista fechada virou DUAS constantes em ponte-arquiteta.mjs —
// `FERRAMENTAS_DO_CICLO` e `FERRAMENTAS_DE_LEITURA` — que `ferramentasPermitidas(modo)`
// junta (modo normal) ou reduz à leitura (modo consulta), aplicando o prefixo.
// A união das duas é o que o modo normal libera; é ela que precisa bater com o
// que `arquiteta.ts` declara.
function listaDaConstante(nome) {
  const m = ponteSrc.match(new RegExp('const ' + nome + ' = \\[([\\s\\S]*?)\\]'))
  return m ? [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => `mcp__arquiteta__${x[1]}`) : null
}
const ciclo = listaDaConstante('FERRAMENTAS_DO_CICLO')
const leitura = listaDaConstante('FERRAMENTAS_DE_LEITURA')
const blocoPermitidas = ciclo && leitura

// G29 (27/10): com agentes, o que o SDK recebe como `allowedTools` vem de `FERRAMENTAS_POR_PAPEL` (src/main/agentes/papeis.ts),
// uma lista por papel/momento, e a lista legada da ponte vale só para a atividade sem `agente`. Uma ferramenta que só um
// papel usa (`julgar_fase`, `conferir_correcao`, `entregar_veredito_qa`…) não está na legada de propósito: aqui a união das
// listas por papel conta como permitida. A pergunta continua a mesma — "alguém pode chamar o que arquiteta.ts declara?".
const papeisSrc = readFileSync('src/main/agentes/papeis.ts', 'utf8')
const blocoPapeis = papeisSrc.match(/export const FERRAMENTAS_POR_PAPEL = \{([\s\S]*?)\n\}/)
// Só as ENTRADAS das listas (uma por linha, `'nome',`): a chave `'arquiteta-plano'` e um `'techlead'` citado em comentário não são ferramenta.
const porPapel = blocoPapeis ? [...new Set([...blocoPapeis[1].matchAll(/^\s*'([a-z_]+)',?\s*(?:\/\/.*)?$/gm)].map((x) => `mcp__arquiteta__${x[1]}`))] : null
if (!porPapel) {
  console.log('ERRO: não encontrei FERRAMENTAS_POR_PAPEL em src/main/agentes/papeis.ts (o formato esperado é `export const FERRAMENTAS_POR_PAPEL = { … }`)')
  process.exit(1)
}
const permitidas = blocoPermitidas ? [...new Set([...leitura, ...ciclo, ...porPapel])] : []

if (!blocoPermitidas) {
  console.log('ERRO: não encontrei FERRAMENTAS_DO_CICLO/FERRAMENTAS_DE_LEITURA em ponte/ponte-arquiteta.mjs')
  console.log('  O formato esperado é `const FERRAMENTAS_DO_CICLO = [...]` e `const FERRAMENTAS_DE_LEITURA = [...]`; o arquivo mudou de forma.')
  process.exit(1)
}

/** Ferramentas da arquiteta que DEVEM ficar fora de `permitidas`, decisão consciente. */
const NEGADAS_DE_PROPOSITO = []

const semPermissao = declaradas.filter(
  (f) => !permitidas.includes(f) && !NEGADAS_DE_PROPOSITO.includes(f)
)
const orfas = permitidas.filter((f) => !declaradas.includes(f))

console.log(`ferramentas declaradas em arquiteta.ts: ${declaradas.length}`)
console.log(`permitidas (legada da ponte + por papel em papeis.ts): ${permitidas.length}`)

let falhou = false

if (semPermissao.length) {
  falhou = true
  console.log(
    '\nERRO: declaradas em src/main/arquiteta.ts e AUSENTES de `permitidas` em ponte/ponte-arquiteta.mjs:'
  )
  for (const f of semPermissao) console.log(`  - ${f.replace('mcp__arquiteta__', '')}`)
  console.log(
    '  Quem chamar leva recusa. Acrescente o nome à lista legada da ponte (FERRAMENTAS_DO_CICLO/DE_LEITURA) ou à lista do papel em papeis.ts.'
  )
}

if (orfas.length) {
  falhou = true
  console.log(
    '\nERRO: permitida (lista legada da ponte ou FERRAMENTAS_POR_PAPEL) mas sem ferramenta correspondente em src/main/arquiteta.ts:'
  )
  for (const f of orfas) console.log(`  - ${f.replace('mcp__arquiteta__', '')}`)
  console.log('  Lista desatualizada: a ferramenta foi removida ou o nome está com erro de digitação.')
}

console.log(falhou ? '\nFALHOU' : '\nOK: toda ferramenta da arquiteta está em `permitidas`, nos dois sentidos')

process.exit(falhou ? 1 : 0)
