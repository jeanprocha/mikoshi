#!/usr/bin/env node
/**
 * QUANTAS INSTRUÇÕES ESTAMOS PEDINDO QUE ELA OBEDEÇA (2026-09-04).
 *
 * O contrato é medido hoje em linhas e palavras, e as duas medidas são a
 * errada. O que degrada não é o tamanho do texto: é o **número de instruções**.
 * O campo mede que modelos de fronteira seguem ~150-200 instruções com
 * consistência razoável, que o system prompt do Claude Code já consome ~50, e —
 * a parte que assusta — que a degradação é **uniforme**: o modelo não ignora as
 * últimas regras que você acrescentou, ele ignora todas um pouco
 * (docs/PESQUISA-METODOLOGIA-2026-09.md, ponto 2).
 *
 * Se isso vale para nós, cada regra nova ENFRAQUECE as anteriores, e nenhum
 * eval individual acusa: a suíte testa seis propriedades, não as cento e tantas.
 * O sinal que o campo manda procurar já apareceu na nossa própria régua — a
 * série do bench saturou (1,22 → 1,35 → 1,39 US$) quando o contrato cresceu sem
 * trazer ganho, e o único ganho real veio de UMA regra, a visibilidade de custo.
 *
 * ## A definição, e por que ela vem antes de estar certa
 *
 * Uma régua precisa ser REPRODUTÍVEL antes de ser correta. Esta conta:
 *
 *   - todo item de lista (`- ` ou `N. `) conta como 1 instrução;
 *   - todo span em **negrito** dentro de parágrafo de prosa conta como 1;
 *   - linha de tabela de dados conta como 1 (as tabelas do contrato são
 *     referências de decisão: cada linha é um caso a seguir);
 *   - cabeçalho, citação, bloco de código e prosa sem negrito não contam.
 *
 * Ela vai errar em casos particulares — um negrito que é só ênfase, um item de
 * lista que é exemplo. Não importa para o uso: o número absoluto vale pouco, o
 * que vale é a DIFERENÇA entre duas versões do mesmo arquivo. Uma régua torta
 * mas fixa mede evolução; uma régua "certa" que muda de critério não mede nada.
 *
 * Uso:
 *   node scripts/contar-instrucoes.mjs                  a semente do repositório
 *   node scripts/contar-instrucoes.mjs --vps            o arquivo VIVO, na VPS
 */
import { execFileSync } from 'child_process'
import { readFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const HOST = process.env.MIKOSHI_HOST || 'mikoshi'

/** Um teto de referência, não uma regra: ~150-200 no total, ~50 já gastos pelo harness. */
const ORCAMENTO = { total: 175, jaGasto: 50 }

function contarBloco(linhas) {
  let n = 0
  let emCodigo = false
  for (const bruta of linhas) {
    const l = bruta.trim()
    if (l.startsWith('```')) {
      emCodigo = !emCodigo
      continue
    }
    if (emCodigo || !l) continue
    if (l.startsWith('#')) continue
    if (l.startsWith('>')) continue
    if (l.startsWith('<!--') || l.startsWith('-->')) continue

    // Tabela: só as linhas de dados. O cabeçalho e o separador não são casos.
    if (l.startsWith('|')) {
      if (!/^\|[\s:|-]+\|$/.test(l)) n++
      continue
    }
    // Item de lista: um item, uma instrução — mesmo que traga negrito dentro.
    if (/^([-*]\s|\d+\.\s)/.test(l)) {
      n++
      continue
    }
    // Prosa: cada span em negrito é uma regra que alguém quis destacar.
    const negritos = l.match(/\*\*[^*]+\*\*/g)
    if (negritos) n += negritos.length
  }
  return n
}

function analisar(texto) {
  const linhas = texto.split('\n')
  const contratos = []
  let atual = null
  let secao = null

  for (const l of linhas) {
    const h2 = l.match(/^##\s+(.+?)\s*$/)
    const h3 = l.match(/^###\s+(.+?)\s*$/)
    if (h2 && !l.startsWith('###')) {
      atual = { titulo: h2[1], linhas: [], secoes: [] }
      contratos.push(atual)
      secao = null
      continue
    }
    if (h3 && atual) {
      secao = { titulo: h3[1], linhas: [] }
      atual.secoes.push(secao)
    }
    if (atual) atual.linhas.push(l)
    if (secao) secao.linhas.push(l)
  }

  for (const c of contratos) {
    c.instrucoes = contarBloco(c.linhas)
    c.palavras = c.linhas.join(' ').split(/\s+/).filter(Boolean).length
    for (const s of c.secoes) s.instrucoes = contarBloco(s.linhas)
  }
  return contratos
}

function ler() {
  if (process.argv.includes('--vps')) {
    const saida = execFileSync(
      'ssh',
      ['-o', 'BatchMode=yes', HOST, 'cat ~/metodologia.md'],
      { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }
    )
    return { texto: saida, onde: `${HOST}:~/metodologia.md (VIVO)` }
  }
  const p = join(RAIZ, 'ponte', 'metodologia.md')
  return { texto: readFileSync(p, 'utf8'), onde: 'ponte/metodologia.md (semente)' }
}

const cinza = (t) => `\x1b[90m${t}\x1b[0m`
const forte = (t) => `\x1b[1m${t}\x1b[0m`

const { texto, onde } = ler()
const contratos = analisar(texto)

console.log(forte('\ninstrucoes por contrato'))
console.log(cinza(`  ${onde}\n`))

let total = 0
for (const c of contratos) {
  total += c.instrucoes
  console.log(`  ${c.titulo}`)
  console.log(cinza(`    ${c.instrucoes} instrucoes · ${c.palavras} palavras`))
  // Só as subseções que pesam: uma lista de todas viraria ruído.
  const pesadas = c.secoes.filter((s) => s.instrucoes >= 3).sort((a, b) => b.instrucoes - a.instrucoes)
  for (const s of pesadas) console.log(cinza(`      ${String(s.instrucoes).padStart(3)}  ${s.titulo}`))
  console.log('')
}

const arquiteta = contratos.find((c) => /arquiteta/i.test(c.titulo))
console.log(forte(`  TOTAL do arquivo: ${total} instrucoes`))
if (arquiteta) {
  // O que importa é o contrato que UMA sessão recebe, não a soma dos três:
  // a arquiteta nunca vê o contrato do revisor, e vice-versa.
  const sobra = ORCAMENTO.total - ORCAMENTO.jaGasto - arquiteta.instrucoes
  console.log(
    cinza(
      `  a sessão da arquiteta recebe ${arquiteta.instrucoes}; com ~${ORCAMENTO.jaGasto} ja gastos pelo harness, ` +
        `sobram ~${sobra} do teto de referencia de ${ORCAMENTO.total}`
    )
  )
  if (sobra < 0) {
    console.log(cinza('  acima do teto de referencia — regra nova deveria vir com uma candidata a sair'))
  }
}
console.log('')
