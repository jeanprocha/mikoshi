#!/usr/bin/env node
/**
 * Teste da linha de comando da pendência sem cartão (`ponte/registrar-pendencia.mjs`), contra uma casa de mentira (sem rede e sem modelo).
 *
 * Rode com `node scripts/testar-registrar-pendencia.mjs`.
 */
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const importar = (p) => import(pathToFileURL(resolve(p)).href)
const CLI = resolve('ponte/registrar-pendencia.mjs')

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

const raiz = mkdtempSync(join(tmpdir(), 'registrar-pendencia-teste-'))
let nCasas = 0
function novaCasa() {
  const casa = join(raiz, `casa-${++nCasas}`)
  for (const p of ['mikoshi-web', 'atividades', 'backlog', join('mikoshi-ponte', 'sessoes')])
    mkdirSync(join(casa, p), { recursive: true })
  writeFileSync(
    join(casa, 'mikoshi-web', 'projetos.json'),
    j([{ apelido: 'rein', pasta: '/proj/rein' }])
  )
  return casa
}
const retrato = (casa) => {
  const pasta = join(casa, 'tasks', 'rein')
  return existsSync(pasta) ? j(readdirSync(pasta).sort()) : '[]'
}

// Importar não roda nada (o implantador faz `import()` de todo `ponte/*.mjs`): sem stdin, sem saída e sem gravar.
const imp = spawnSync(
  process.execPath,
  ['--input-type=module', '-e', `await import(${j(pathToFileURL(CLI).href)})`],
  {
    encoding: 'utf8',
    timeout: 20_000,
    input: 'lixo'
  }
)
ok(
  'importar o módulo não roda nada',
  imp.status === 0 && imp.stdout === '' && imp.stderr === '',
  j(imp)
)

const R = await importar('ponte/registrar-pendencia.mjs')
const T = await importar('ponte/tasks.mjs')
const M = await importar('ponte/mcp-da-mikoshi.mjs')
const E = await importar('ponte/mcp-escrita.mjs')

const base = {
  projeto: 'rein',
  card: 22688,
  titulo: 'A listagem não trata ordem sem cliente',
  texto:
    'Em app/Lista.php, função montar(), o cliente nulo quebra a tela. Tratar o nulo antes de formatar.'
}
const agora = new Date('2026-12-28T01:00:00Z')
const registrar = (home, extra = {}) =>
  R.registrarPendencia({ home, entrada: { ...base, ...extra }, agora })

const c1 = novaCasa()
const s1 = registrar(c1)
const t1 = T.lerTask({ home: c1, apelido: 'rein', id: 'P1' }).task
ok(
  'cria P1 e a saída tem exatamente os campos do contrato',
  j(s1) ===
    j({ ok: true, id: 'P1', titulo: base.titulo, card: '22688', nivel: 'normal', repetida: false }),
  j(s1)
)
ok(
  'status pendencia, origem chat, card citado no texto (e reconhecido como citação) e a data de Brasília',
  t1.status === 'pendencia' &&
    j(t1.origem) === j({ tipo: 'chat', ref: '22688', nota: 'card 22688, por conta, 27/12/2026' }) &&
    t1.pedido.startsWith('Card 22688. Registrada por uma sessão por conta em 27/12/2026.') &&
    t1.pedido.endsWith(base.texto) &&
    T.idsCitadosNoTexto(t1.pedido).includes('22688'),
  j(t1)
)
ok(
  'o histórico marca a via por-conta',
  readFileSync(join(c1, 'tasks', 'rein', 'P1', 'eventos.jsonl'), 'utf8').includes(
    '"via":"por-conta"'
  )
)

const c2 = novaCasa()
const s2 = registrar(c2, { nivel: 'importante' })
ok(
  'importante aparece no começo do título',
  s2.nivel === 'importante' &&
    s2.titulo === `[importante] ${base.titulo}` &&
    T.lerTask({ home: c2, apelido: 'rein', id: 'P1' }).task.titulo === s2.titulo,
  j(s2)
)

const r1 = registrar(c1, { titulo: `  a LISTAGEM  não trata ordem sem cliente ` })
const r2 = registrar(c1, { nivel: 'importante' })
ok(
  'repetida (caixa, espaços e nível à parte): devolve a existente e não cria outra',
  r1.ok &&
    r1.id === 'P1' &&
    r1.repetida === true &&
    r2.id === 'P1' &&
    r2.repetida === true &&
    r2.nivel === 'normal' &&
    T.listarTasks({ home: c1, apelido: 'rein' }).tasks.length === 1,
  j([r1, r2])
)
T.mudarStatus({ home: c1, apelido: 'rein', id: 'P1', para: 'cancelada', por: 'jean' })
const r3 = registrar(c1)
ok(
  'pendência já cancelada não conta como repetida',
  r3.ok && r3.id === 'P2' && r3.repetida === false,
  j(r3)
)

const c3 = novaCasa()
// Com cards do Azure guardados, o card segue obrigatório: é o que as recusas abaixo medem.
mkdirSync(join(c3, 'tasks', 'rein', 'referencia-do-azure'), { recursive: true })
writeFileSync(join(c3, 'tasks', 'rein', 'referencia-do-azure', 'indice.md'), '- 22688 card\n')
const sem = (campo) => Object.fromEntries(Object.entries(base).filter(([k]) => k !== campo))
for (const [nome, entrada, esperado] of [
  ['sem card', sem('card'), /card:/],
  ['card que é id de task', { ...base, card: 'T3' }, /card:/],
  ['sem título', sem('titulo'), /titulo:/],
  ['título só com a marca', { ...base, titulo: '[importante]' }, /titulo:/],
  ['título em duas linhas', { ...base, titulo: 'um\ndois' }, /titulo:/],
  ['título acima do teto', { ...base, titulo: 'x'.repeat(161) }, /titulo:.*160/],
  [
    'título que estoura com a marca',
    { ...base, titulo: 'x'.repeat(150), nivel: 'importante' },
    /titulo:.*160.*marca/
  ],
  ['sem texto', sem('texto'), /texto:.*40/],
  ['texto curto', { ...base, texto: 'quebra a tela' }, /texto:.*40/],
  ['texto acima do teto', { ...base, texto: 'x'.repeat(6000) }, /texto:.*limite/],
  ['nível desconhecido', { ...base, nivel: 'urgente' }, /nivel:/],
  ['chave desconhecida', { ...base, pai: 'T1' }, /chave desconhecida: pai/],
  ['projeto inexistente', { ...base, projeto: 'outro' }, /projeto desconhecido/],
  ['lista no lugar de objeto', [base], /objeto JSON/]
]) {
  const antes = retrato(c3)
  const r = R.registrarPendencia({ home: c3, entrada })
  ok(
    `recusa ${nome}`,
    r.ok === false &&
      esperado.test(r.erro) &&
      /Nada foi gravado\./.test(r.erro) &&
      retrato(c3) === antes,
    j(r)
  )
}
ok(
  'título de 160 caracteres passa',
  R.registrarPendencia({ home: novaCasa(), entrada: { ...base, titulo: 'x'.repeat(160) } }).ok ===
    true
)

const rodar = (casa, input, args = ['--home', casa]) => {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    input,
    encoding: 'utf8',
    timeout: 30_000
  })
  const linhas = r.stdout.split('\n').filter(Boolean)
  let dados = null
  try {
    dados = JSON.parse(linhas[0])
  } catch {
    // fica null e o caso falha
  }
  return { codigo: r.status, linhas, dados, erro: r.stderr }
}
const c4 = novaCasa()
const p1 = rodar(c4, `\uFEFF${j(base)}`)
ok(
  'CLI: código 0 e uma linha JSON (com BOM na entrada)',
  p1.codigo === 0 && p1.linhas.length === 1 && p1.dados?.ok === true && p1.dados.id === 'P1',
  j(p1)
)
for (const [nome, input, args] of [
  ['stdin que não é JSON', 'isto não é JSON'],
  ['recusa de campo', j({ ...base, x: 1 })],
  ['argumento torto', j(base), ['--hmoe', c4]]
]) {
  const r = rodar(c4, input, args)
  ok(
    `CLI ${nome}: código 2, uma linha, sem pilha`,
    r.codigo === 2 &&
      r.linhas.length === 1 &&
      r.dados?.ok === false &&
      /Nada foi gravado/.test(r.dados.erro) &&
      !/\n\s+at /.test(`${r.dados.erro}${r.erro}`),
    j(r)
  )
}

const lista = await M.criarServidor(E.ferramentasDeEscrita({ casa: c4 })).atender({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/list'
})
ok(
  'Registrar_Task segue anunciada com o cartão de permissão',
  lista.result.tools.find((t) => t.name === 'Registrar_Task')?._meta?.[
    'anthropic/requiresUserInteraction'
  ] === true
)

// Card de task, e sem card: projeto sem Azure (sem a lista de cards guardada) e projeto com.
const comAzure = (casa) => {
  mkdirSync(join(casa, 'tasks', 'rein', 'referencia-do-azure'), { recursive: true })
  writeFileSync(join(casa, 'tasks', 'rein', 'referencia-do-azure', 'indice.md'), '- 22688 card\n')
  return casa
}
const c5 = novaCasa()
const tarefa = T.criarTask({
  home: c5,
  apelido: 'rein',
  titulo: 'Task do projeto sem Azure',
  pedido: 'Uma task qualquer do projeto, para a pendência apontar.',
  origem: { tipo: 'chat' }
})
const s5 = registrar(c5, { card: tarefa.task.id })
const t5 = T.lerTask({ home: c5, apelido: 'rein', id: s5.id })?.task
ok(
  'pendência com task que existe: card é o id e a nota e o texto dizem "task"',
  s5.ok &&
    s5.card === tarefa.task.id &&
    j(t5.origem) ===
      j({
        tipo: 'chat',
        ref: tarefa.task.id,
        nota: `task ${tarefa.task.id}, por conta, 27/12/2026`
      }) &&
    t5.pedido.startsWith(`Task ${tarefa.task.id}. Registrada por uma sessão por conta`),
  j([s5, t5])
)
const antesDaFalta = retrato(c5)
const s6 = registrar(c5, { card: 'T99', titulo: 'outra' })
ok(
  'pendência com task que não existe é recusada',
  !s6.ok &&
    /task T99 não existe/.test(s6.erro) &&
    /Nada foi gravado/.test(s6.erro) &&
    retrato(c5) === antesDaFalta,
  j(s6)
)
const s7 = R.registrarPendencia({
  home: c5,
  entrada: { ...sem('card'), titulo: 'sem card nenhum' },
  agora
})
const t7 = T.lerTask({ home: c5, apelido: 'rein', id: s7.id })?.task
ok(
  'sem card em projeto sem Azure: grava, card null, nota só com a origem e a data',
  s7.ok &&
    s7.card === null &&
    j(t7.origem) === j({ tipo: 'chat', nota: 'por conta, 27/12/2026' }) &&
    t7.pedido.startsWith('Registrada por uma sessão por conta em 27/12/2026.'),
  j([s7, t7])
)
const c6 = comAzure(novaCasa())
const s8 = R.registrarPendencia({ home: c6, entrada: sem('card') })
ok(
  'sem card em projeto com Azure: recusa com a mensagem de hoje',
  !s8.ok &&
    s8.erro === 'card: informe o número do card do Azure (de 3 a 9 dígitos). Nada foi gravado.',
  j(s8)
)
ok('com Azure, o número do card continua valendo', registrar(c6).ok === true)

rmSync(raiz, { recursive: true, force: true })
console.log(`\n${total - falhas}/${total} verificações passaram`)
process.exit(falhas ? 1 : 0)
