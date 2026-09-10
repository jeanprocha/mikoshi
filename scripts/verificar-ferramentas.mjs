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

const riscoSrc = readFileSync('src/main/risco.ts', 'utf8')

/**
 * Desde 2026-09-09 (docs/G9-CABINE.md, Fase 7a) oito ferramentas da cabine e
 * três de memória saíram de `ferramentas.ts` para `ferramentasCabine.ts` e
 * `ferramentasMemoria.ts` — a conversa que roda na VPS reaproveita as mesmas
 * (não duplica, §0.3.2). Este script precisa ler os TRÊS arquivos para achar
 * toda `tool('nome', ...)` que `ferramentas.ts` acaba registrando, direto ou
 * por spread (`...criarFerramentasCabine(...)`). A indentação deixou de ser
 * fixa em 6 espaços (os dois arquivos novos indentam a 4), então o padrão
 * não ancora mais na coluna — só exige que `tool(` comece uma linha.
 */
const ARQUIVOS_COM_FERRAMENTAS = [
  'src/main/ferramentas.ts',
  'src/main/ferramentasCabine.ts',
  'src/main/ferramentasMemoria.ts'
]
const fontesFerramentas = ARQUIVOS_COM_FERRAMENTAS.map((f) => readFileSync(f, 'utf8')).join('\n')

// Nomes declarados nos três arquivos: tool('nome', ...)
const declaradas = [...fontesFerramentas.matchAll(/^\s*tool\(\s*\n?\s*'([a-z_]+)'/gm)].map(
  (m) => `mcp__mikoshi__${m[1]}`
)

// Nomes liberados no classificador.
const bloco = riscoSrc.match(/FERRAMENTAS_MIKOSHI_LIVRES = new Set\(\[([\s\S]*?)\]\)/)
const livres = bloco ? [...bloco[1].matchAll(/'(mcp__mikoshi__[a-z_]+)'/g)].map((m) => m[1]) : []

/** Ferramentas que DEVEM pedir confirmacao — decisao consciente, nao esquecimento. */
const CONFIRMAM_DE_PROPOSITO = [
  // enviar_ao_claude_code entrega uma mensagem numa sessao de agente com
  // plenos poderes na maquina do Jean (le, edita, roda comando) — nao tem
  // como desfazer. Fica de fora de FERRAMENTAS_MIKOSHI_LIVRES de proposito
  // (ver o comentario la, e claudeCode.ts) para sempre pedir o cartao,
  // mostrando o texto exato antes de sair.
  'mcp__mikoshi__enviar_ao_claude_code'
]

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

// A mesma pergunta do lado da arquiteta (arquiteta.ts vs a lista `permitidas`
// de ponte-arquiteta.mjs) é `npm run test:permitidas` (scripts/verificar-permitidas.mjs).
// São duas listas sem nada em comum além do formato, escritas em arquivos e
// momentos diferentes; manter os dois testes num só arquivo seria o segundo
// lugar declarando a mesma verdade, que a regra do projeto (§0.3.2) proíbe.

process.exit(falhou ? 1 : 0)
