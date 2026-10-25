/**
 * O custo de condução é da atividade, não da sessão (decisão do Jean, 2026-10-25).
 *
 *   node scripts/testar-custo-por-atividade.mjs
 *
 * O caso real (24/10): o processo da Arquiteta atravessou uma cadeia de atividades e cada uma gravou o ACUMULADO do
 * processo — 4,6 → 7,1 → 10,1 → 13,2 → 16,6 → 17,7 — em vez do que gastou enquanto esteve ativa. Aqui a `query` é
 * falsa e o preço é de brinquedo (US$ 1 por mil tokens de saída), para a conta fechar em número redondo:
 *
 *   - A gasta 2,0; ao fechar (`fecharContaDaConducao`) a condução dela é 2,0;
 *   - B gasta 3,0 (e uma mensagem REPETIDA pelo SDK, com o mesmo `message.id`, que não conta duas vezes): B = 3,0 e não 5,0;
 *   - a casca `recebida` que sobra no fim leva só o que gastou depois de B (0,5), não o acumulado do processo.
 *
 * A ponte lê HOME, a sessão a retomar e a chave na carga do módulo: os três vêm antes do import.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const home = mkdtempSync(join(tmpdir(), 'custo-por-atividade-'))
process.env.HOME = home
process.argv[3] = ''
process.argv[4] = 'arq-teste'
mkdirSync(join(home, 'mikoshi-ponte', 'sessoes'), { recursive: true })
const { main } = await import(pathToFileURL(resolve('ponte/ponte-arquiteta.mjs')).href)

let total = 0
let falhou = 0
const conferir = (rotulo, ok, detalhe) => {
  total++
  if (!ok) {
    falhou++
    console.log(`FALHOU  ${rotulo}${detalhe ? `\n        ${String(detalhe).slice(0, 600)}` : ''}`)
  } else console.log(`  ✓ ${rotulo}`)
}
const perto = (a, b) => Math.abs(a - b) < 1e-9

const msgUso = (id, saidaTokens) => ({
  type: 'assistant',
  message: { id, model: 'modelo-de-teste', usage: { input_tokens: 0, output_tokens: saidaTokens, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }, content: [] }
})
// US$ 1 por mil tokens de saída; o resto é de graça.
const estimarCustoUsd = (_modelo, uso) => (uso.output_tokens ?? 0) / 1000

async function rodar(roteiro) {
  const saida = []
  const original = process.stdout.write.bind(process.stdout)
  process.stdout.write = (l) => (saida.push(String(l)), true)
  let opcoes = null
  const queryFn = () => ({
    async *[Symbol.asyncIterator]() {
      yield { type: 'system', subtype: 'init', session_id: 's1', model: 'modelo-de-teste' }
      yield* roteiro(() => opcoes)
      yield { type: 'result', subtype: 'success', result: 'pronto', total_cost_usd: 99, session_id: 's1' }
    },
    interrupt: async () => {}
  })
  try {
    await main({
      pedido: 'faça o trabalho',
      mensagemJean: 'faça o trabalho',
      projeto: { apelido: 'teste', pasta: join(home, 'projeto') },
      home,
      queryFn,
      ferramentas: {
        criar: (o) => {
          opcoes = o
          return {}
        },
        estimarCustoUsd,
        blocoContextoDoProjeto: () => ''
      },
      contratos: { arquiteta: 'CONTRATO', executor: '', revisor: '', situacionais: {} },
      lerFicha: null,
      sair: () => {}
    })
  } finally {
    process.stdout.write = original
  }
  return saida.join('').split('\n').filter((l) => l.trim().startsWith('{')).map((l) => JSON.parse(l))
}

try {
  // A casca recebida que sobra no fim do processo (a Arquiteta só respondeu): fecha com o custo do trecho dela.
  mkdirSync(join(home, 'atividades', 'teste-casca'), { recursive: true })
  writeFileSync(join(home, 'atividades', 'teste-casca', 'atividade.json'), JSON.stringify({ apelido: 'teste', slug: 'teste-casca', titulo: 'casca', estado: 'recebida', fases: [], custoFasesUsd: 0 }))
  writeFileSync(join(home, 'atividades', 'teste-casca', 'historico.md'), '# Pedido recebido\n')

  const lidos = {}
  const eventos = await rodar(async function* (opcoes) {
    // Atividade A: 2,0 de condução (a segunda mensagem repete o id da primeira: o SDK divide a resposta em pedaços).
    yield msgUso('m1', 1500)
    yield msgUso('m1', 1500)
    yield msgUso('m2', 500)
    lidos.aAoVivo = opcoes().custoDaConducaoUsd()
    opcoes().fecharContaDaConducao() // concluir_atividade deu certo
    // Atividade B: 3,0.
    yield msgUso('m3', 3000)
    lidos.bAntes = opcoes().custoDaConducaoUsd()
    opcoes().fecharContaDaConducao() // cancelar_atividade deu certo
    lidos.depoisDeFechar = opcoes().custoDaConducaoUsd()
    // O trecho final, da casca recebida: 0,5.
    yield msgUso('m4', 500)
    lidos.cascaAoVivo = opcoes().custoDaConducaoUsd()
  })

  conferir('A: a condução ao vivo é o que ela gastou (2,0), com a mensagem repetida do SDK contada uma vez só', perto(lidos.aAoVivo, 2), JSON.stringify(lidos))
  conferir('B: começa do zero depois que A fechou — 3,0 e não 5,0 (o acumulado do processo)', perto(lidos.bAntes, 3), JSON.stringify(lidos))
  conferir('logo depois de fechar a conta, a próxima atividade está em zero', perto(lidos.depoisDeFechar, 0), JSON.stringify(lidos))
  conferir('a casca do fim vê só o trecho dela (0,5)', perto(lidos.cascaAoVivo, 0.5), JSON.stringify(lidos))

  const usos = eventos.filter((e) => e.event === 'uso' && e.ator === 'arquiteta')
  conferir('os eventos `uso` são os mesmos números da conta (a mensagem repetida sai uma vez): 4 eventos, soma 5,5', usos.length === 4 && perto(usos.reduce((s, e) => s + e.custoEstimadoUsd, 0), 5.5), JSON.stringify(usos.map((e) => e.custoEstimadoUsd)))

  const arquivada = join(home, 'backlog', 'teste-casca', 'atividade.json')
  const casca = existsSync(arquivada) ? JSON.parse(readFileSync(arquivada, 'utf8')) : null
  conferir('a casca recebida fechou como respondida', casca?.estado === 'concluida' && casca.respondida === true, JSON.stringify(casca))
  conferir('e levou só 0,5 de condução — não o acumulado (5,5) nem o custo real do processo (99)', casca && perto(casca.custoConducaoUsd, 0.5) && perto(casca.custoTotalUsd, 0.5), JSON.stringify(casca))
} finally {
  rmSync(home, { recursive: true, force: true })
}

console.log(`${total - falhou}/${total} casos passaram`)
process.exit(falhou ? 1 : 0)
