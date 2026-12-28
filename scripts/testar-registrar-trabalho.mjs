#!/usr/bin/env node
/**
 * Teste da linha de comando do registro de trabalho (`ponte/registrar-trabalho.mjs`), contra uma casa de mentira, com web e documentação de
 * mentira (sem rede, sem modelo, sem o SDK).
 *
 * Rode com `node scripts/testar-registrar-trabalho.mjs`.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const importar = (p) => import(pathToFileURL(resolve(p)).href)
const CLI = resolve('ponte/registrar-trabalho.mjs')
const R = await importar('ponte/registrar-trabalho.mjs')
const M = await importar('ponte/mcp-da-mikoshi.mjs')
const E = await importar('ponte/mcp-escrita.mjs')

let falhas = 0
let total = 0
function ok(nome, cond, detalhe) {
  total++
  if (cond) console.log(`OK   - ${nome}`)
  else {
    falhas++
    console.log(
      `FALHOU - ${nome}${detalhe !== undefined ? `\n         ${String(detalhe).slice(0, 900)}` : ''}`
    )
  }
}
const j = (v) => JSON.stringify(v)

const raiz = mkdtempSync(join(tmpdir(), 'registrar-trabalho-teste-'))
let nCasas = 0
function novaCasa() {
  const casa = join(raiz, `casa-${++nCasas}`)
  for (const p of [
    'mikoshi-web',
    'atividades',
    'backlog',
    join('mikoshi-ponte', 'sessoes'),
    join('tasks', 'rein')
  ])
    mkdirSync(join(casa, p), { recursive: true })
  writeFileSync(
    join(casa, 'mikoshi-web', 'projetos.json'),
    j([{ apelido: 'rein', pasta: '/proj/rein' }])
  )
  return casa
}
const arquivo = (casa) => join(casa, 'tasks', 'rein', 'trabalhos-rapidos.jsonl')
const linhas = (casa) =>
  existsSync(arquivo(casa))
    ? readFileSync(arquivo(casa), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : []

const enfileiradas = []
const deps = {
  chaveDaConversa: () => 'c0de'.repeat(16),
  fetchFn: async () =>
    new Response(j({ git: { repositorios: [{ pasta: '/proj/rein/Ctrle7Api' }] } }), {
      status: 200
    }),
  documentacao: {
    ligada: async () => true,
    enfileirar: async (a) => {
      enfileiradas.push(a)
      return { ok: true, enfileirado: true, slug: 'pedido-20261228100000' }
    }
  }
}
const base = {
  projeto: 'rein',
  card: 22685,
  assunto: 'Conferir o campo cliente da ordem',
  conclusao:
    'Conferi a rota no código e rodei a consulta no banco de teste: o campo vem vazio quando a ordem não tem cliente.'
}

// 1. registro simples
const c1 = novaCasa()
const s1 = await R.registrarPorConta({ home: c1, entrada: base, ...deps })
const l1 = linhas(c1)
ok(
  'registro simples: ok, gravado, id R1 e documentação não pedida',
  s1.ok === true &&
    s1.gravado === true &&
    s1.id === 'R1' &&
    s1.documentacao?.pedida === false &&
    enfileiradas.length === 0,
  j(s1)
)
ok(
  'registro simples: uma linha com via "por-conta", card como texto, assunto e conclusão',
  l1.length === 1 &&
    l1[0].via === 'por-conta' &&
    l1[0].card === '22685' &&
    l1[0].assunto === base.assunto &&
    l1[0].conclusao === base.conclusao,
  j(l1)
)

// 2. igual à ferramenta MCP
const c2 = novaCasa()
const completo = { ...base, gravado: 'Linha 5 de os_teste no teste05' }
const servidor = M.criarServidor(E.ferramentasDeEscrita({ casa: c2, ...deps }))
const chamada = await servidor.atender({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name: 'Registrar_Trabalho', arguments: completo }
})
const c2b = novaCasa()
const s2 = await R.registrarPorConta({ home: c2b, entrada: completo, ...deps })
// `id`, `em` e `via` são os únicos que podem diferir entre os dois caminhos.
const semVariaveis = (registro) =>
  Object.fromEntries(Object.entries(registro).filter(([k]) => !['id', 'em', 'via'].includes(k)))
ok(
  'ferramenta MCP e comando: registros iguais fora id, em e via',
  linhas(c2).length === 1 && j(semVariaveis(linhas(c2)[0])) === j(semVariaveis(linhas(c2b)[0])),
  j([linhas(c2), linhas(c2b)])
)
ok('a via da ferramenta MCP segue "claude-code"', linhas(c2)[0]?.via === 'claude-code')
const daFerramenta = JSON.parse(chamada.result.content[0].text)
ok(
  'a resposta é a da ferramenta, com `ok` a mais',
  j(s2) === j({ ok: true, ...daFerramenta }),
  j([s2, daFerramenta])
)

// 3. recusas da CLI, como processo (código de saída e nada gravado)
const rodar = (casa, entrada, argumentos = ['--home', casa]) => {
  const r = spawnSync(process.execPath, [CLI, ...argumentos], {
    input: entrada,
    encoding: 'utf8',
    timeout: 30_000
  })
  const saida = r.stdout.split('\n').filter(Boolean)
  let dados = null
  try {
    dados = JSON.parse(saida[0])
  } catch {
    // fica null e o caso falha
  }
  return { codigo: r.status, saida, dados, erro: r.stderr }
}
const sem = (campo) => Object.fromEntries(Object.entries(base).filter(([k]) => k !== campo))
const c3 = novaCasa()
for (const [nome, entrada, esperado] of [
  ['sem card', j(sem('card')), /por conta de um card/],
  ['sem assunto', j(sem('assunto')), /assunto/],
  ['conclusão curta demais', j({ ...base, conclusao: 'Conferi.' }), /conclusao:.*40 a 2000/],
  [
    'documentar sem fonte',
    j({ ...base, documentar: 'A rota devolve cliente null.' }),
    /documentar:.*fonte/
  ],
  ['stdin que não é JSON', 'isto não é JSON', /não é JSON/],
  ['stdin vazio', '', /não é JSON/],
  ['lista no lugar de objeto', j([base]), /objeto JSON/],
  ['campo que a ferramenta não tem', j({ ...base, status: 'x' }), /argumento desconhecido: status/]
]) {
  const r = rodar(c3, entrada)
  ok(
    `${nome}: código 2, ok false, uma linha, sem pilha e nada gravado`,
    r.codigo === 2 &&
      r.saida.length === 1 &&
      r.dados?.ok === false &&
      esperado.test(r.dados.erro) &&
      !/\n\s+at /.test(`${r.dados.erro}${r.erro}`) &&
      !existsSync(arquivo(c3)),
    j(r)
  )
}
const torto = rodar(c3, j(base), ['--hmoe', c3])
ok(
  'argumento desconhecido na linha de comando: código 2 e nada gravado',
  torto.codigo === 2 && torto.dados?.ok === false && !existsSync(arquivo(c3)),
  j(torto)
)

// 5. documentar com fonte
const c5 = novaCasa()
const s5 = await R.registrarPorConta({
  home: c5,
  entrada: {
    ...base,
    documentar: 'A rota devolve cliente null quando a ordem não tem cliente.',
    fonte: 'Ctrle7Api/app/X.php:8'
  },
  ...deps
})
const pedido = enfileiradas.at(-1)
ok(
  'documentar com fonte: um item na fila, com o id do registro, e a resposta diz que foi pedido',
  s5.ok === true &&
    enfileiradas.length === 1 &&
    pedido.home === c5 &&
    pedido.so === 'Ctrle7Api' &&
    pedido.pedido.itens[0].id === s5.id &&
    s5.documentacao?.pedida === true &&
    s5.documentacao.pedido === 'pedido-20261228100000' &&
    /fila da documentação/.test(s5.oQueAconteceAgora),
  j(s5)
)

// 6. processo filho e o cartão da ferramenta MCP
const c6 = novaCasa()
const r6 = rodar(c6, j(base))
ok(
  'CLI como processo filho: código 0, uma linha JSON e o registro gravado',
  r6.codigo === 0 &&
    r6.saida.length === 1 &&
    r6.dados?.ok === true &&
    r6.dados.id === 'R1' &&
    linhas(c6)[0]?.via === 'por-conta',
  j(r6)
)
const lista = await servidor.atender({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
ok(
  'a ferramenta MCP Registrar_Trabalho segue anunciada com o cartão de permissão',
  lista.result.tools.find((t) => t.name === 'Registrar_Trabalho')?._meta?.[
    'anthropic/requiresUserInteraction'
  ] === true
)

rmSync(raiz, { recursive: true, force: true })
console.log(`\n${total - falhas}/${total} verificações passaram`)
process.exit(falhas ? 1 : 0)
