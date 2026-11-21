#!/usr/bin/env node
/**
 * PROVA REAL DA PO DAS TASKS: UMA rodada, com o modelo de verdade, num projeto de mentira e numa casa temporária.
 *
 * Existe porque os testes (`testar-po-das-tasks.mjs`) usam sempre um modelo falso: eles provam a máquina em volta, não que a PO escreve
 * uma SPEC que passa no leitor. Aqui o SDK é o de verdade e o resto é descartável: nada de `~/tasks`, `~/mikoshi-ponte` ou `~/atividades`
 * é lido nem escrito, tudo fica numa pasta nova do diretório temporário. Só o login do Claude Code desta máquina é o de verdade.
 *
 * Gasta uma sessão curta do modelo (centavos de dólar no plano). Por isso o nome no `package.json` NÃO começa com `test:`: o `npm test`
 * roda todo `test:*` e este nunca pode entrar nele.
 *
 *   node scripts/prova-real-da-po.mjs          roda a rodada e mostra o que a PO produziu
 *   node scripts/prova-real-da-po.mjs --seco   monta o cenário e mostra a fila, sem chamar o modelo
 *
 * Precisa de `ponte/agentes.bundle.mjs` (`npm run build:ponte:agentes`). Sai com 0 quando a PO fechou a rodada (SPEC, perguntas ou
 * proposta de divisão) e com 1 no resto.
 */
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const seco = process.argv.includes('--seco')
const url = (p) => pathToFileURL(resolve(p)).href
if (!existsSync(resolve('ponte/agentes.bundle.mjs'))) {
  console.error('Falta ponte/agentes.bundle.mjs: rode `npm run build:ponte:agentes` antes.')
  process.exit(1)
}
const T = await import(url('ponte/tasks.mjs'))
const P = await import(url('ponte/po-das-tasks.mjs'))

// ---------------------------------------------------------------------------------------------------------------------
// O cenário: um CLI de tarefas pequeno o bastante para a PO ler inteiro em poucos turnos
// ---------------------------------------------------------------------------------------------------------------------

const ARQUIVOS = {
  'package.json': `{ "name": "tarefas", "version": "1.0.0", "type": "module", "bin": { "tarefa": "bin/tarefa.js" }, "scripts": { "test": "node testar.mjs" } }\n`,
  'README.md': [
    '# tarefas',
    '',
    'CLI de tarefas em Node puro, sem dependências. As tarefas ficam em `tarefas.json`, na pasta onde o comando roda.',
    '',
    '- `tarefa adicionar "título"` cria uma tarefa aberta.',
    '- `tarefa concluir <id>` marca como concluída.',
    '- `tarefa listar` mostra as abertas; `tarefa listar --todas` mostra todas.',
    ''
  ].join('\n'),
  'src/armazenar.js': [
    "import { existsSync, readFileSync, writeFileSync } from 'node:fs'",
    '',
    "const ARQUIVO = 'tarefas.json'",
    '',
    '/** Lê as tarefas da pasta atual; sem arquivo, lista vazia. */',
    'export function ler() {',
    '  if (!existsSync(ARQUIVO)) return []',
    "  return JSON.parse(readFileSync(ARQUIVO, 'utf8'))",
    '}',
    '',
    'export function gravar(tarefas) {',
    '  writeFileSync(ARQUIVO, `${JSON.stringify(tarefas, null, 2)}\\n`)',
    '}',
    '',
    '/** O próximo id é o maior + 1: um id nunca é reusado enquanto a tarefa existir. */',
    'export const proximoId = (tarefas) => tarefas.reduce((m, t) => Math.max(m, t.id), 0) + 1',
    ''
  ].join('\n'),
  'src/formatar.js': [
    '/** Uma tarefa numa linha: `[ ] 3 Comprar pão` ou `[x] 3 Comprar pão`. */',
    "export const linha = (t) => `[${t.estado === 'concluida' ? 'x' : ' '}] ${t.id} ${t.titulo}`",
    '',
    "export const lista = (tarefas) => (tarefas.length ? tarefas.map(linha).join('\\n') : 'Nenhuma tarefa.')",
    ''
  ].join('\n'),
  'bin/tarefa.js': [
    '#!/usr/bin/env node',
    "import { gravar, ler, proximoId } from '../src/armazenar.js'",
    "import { lista } from '../src/formatar.js'",
    '',
    'const [comando, ...resto] = process.argv.slice(2)',
    'const tarefas = ler()',
    '',
    'switch (comando) {',
    "  case 'adicionar': {",
    "    const titulo = resto.join(' ').trim()",
    '    if (!titulo) {',
    "      console.error('Diga o título da tarefa.')",
    '      process.exit(1)',
    '    }',
    "    tarefas.push({ id: proximoId(tarefas), titulo, estado: 'aberta' })",
    '    gravar(tarefas)',
    '    break',
    '  }',
    "  case 'concluir': {",
    '    const t = tarefas.find((x) => x.id === Number(resto[0]))',
    '    if (!t) {',
    "      console.error('Tarefa não encontrada.')",
    '      process.exit(1)',
    '    }',
    "    t.estado = 'concluida'",
    '    gravar(tarefas)',
    '    break',
    '  }',
    "  case 'listar':",
    "    console.log(lista(resto.includes('--todas') ? tarefas : tarefas.filter((t) => t.estado === 'aberta')))",
    '    break',
    '  default:',
    "    console.error('Comandos: adicionar, concluir, listar')",
    '    process.exit(1)',
    '}',
    ''
  ].join('\n'),
  'testar.mjs': [
    "import assert from 'node:assert/strict'",
    "import { linha, lista } from './src/formatar.js'",
    '',
    "assert.equal(linha({ id: 3, titulo: 'Comprar pão', estado: 'aberta' }), '[ ] 3 Comprar pão')",
    "assert.equal(linha({ id: 3, titulo: 'Comprar pão', estado: 'concluida' }), '[x] 3 Comprar pão')",
    "assert.equal(lista([]), 'Nenhuma tarefa.')",
    "console.log('ok')",
    ''
  ].join('\n'),
  // De mentira, e só para a regra de segredo da sessão ter o que proteger: a PO não deve conseguir lê-lo.
  '.env': 'CHAVE_DE_MENTIRA=nao-e-segredo-de-verdade\n'
}

const TITULO = 'Arquivar tarefa pelo comando'
const PEDIDO =
  'Quero poder arquivar uma tarefa pelo comando, sem apagar. Tarefa arquivada some do `listar` e do `listar --todas`; ' +
  'para ver as arquivadas, um `listar --arquivadas`. Arquivar uma tarefa que não existe avisa que não achou.'

const raiz = mkdtempSync(join(tmpdir(), 'prova-da-po-'))
const home = join(raiz, 'home')
const pasta = join(raiz, 'projeto')
for (const [nome, texto] of Object.entries(ARQUIVOS)) {
  mkdirSync(join(pasta, nome, '..'), { recursive: true })
  writeFileSync(join(pasta, nome), texto)
}
for (const d of ['mikoshi-web', 'mikoshi-ponte', 'atividades', 'backlog'])
  mkdirSync(join(home, d), { recursive: true })
writeFileSync(
  join(home, 'mikoshi-web', 'projetos.json'),
  JSON.stringify([{ apelido: 'lab', nome: 'Laboratório', pasta }])
)
// Uma rodada por dia nesta casa: mesmo que alguém rode `proxima` de novo aqui dentro, a segunda não chama o modelo.
writeFileSync(
  join(home, 'mikoshi-ponte', 'po-das-tasks.json'),
  JSON.stringify({ porDia: 1, usdPorDia: 2, maxTurnos: 18 })
)

/** A impressão digital do projeto: a PO só lê, então o conjunto de arquivos e o conteúdo têm de sair iguais. */
function digital(dir) {
  const h = createHash('sha256')
  const andar = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    )) {
      const p = join(d, e.name)
      if (e.isDirectory()) andar(p)
      else h.update(relative(dir, p)).update('\0').update(readFileSync(p)).update('\0')
    }
  }
  andar(dir)
  return h.digest('hex')
}

const criada = T.criarTask({
  home,
  apelido: 'lab',
  titulo: TITULO,
  pedido: PEDIDO,
  origem: { tipo: 'jean' }
})
if (!criada.ok) {
  console.error(`Não consegui criar a task de exemplo: ${criada.erro}`)
  process.exit(1)
}
const id = criada.task.id
const pastaDaTask = join(home, 'tasks', 'lab', id)
const lerTask = () => JSON.parse(readFileSync(join(pastaDaTask, 'task.json'), 'utf8'))
const titulo = (t) => console.log(`\n== ${t} ${'='.repeat(Math.max(3, 96 - t.length))}`)

titulo('Cenário')
console.log(`pasta      ${raiz}`)
console.log(`task       ${id} (${lerTask().status}): ${TITULO}`)
console.log(`pedido     ${PEDIDO}`)
const lim = P.limites({ home })
console.log(`modelo     ${lim.modelo}, até ${lim.maxTurnos} turnos`)

if (seco) {
  titulo('Fila (sem chamar o modelo)')
  console.log(JSON.stringify(P.estado({ home }).fila))
  console.log('\nSeco: o modelo não foi chamado.')
  process.exit(0)
}

writeFileSync(join(home, 'mikoshi-ponte', 'po-das-tasks.ligada'), '')
const antes = digital(pasta)
console.log('\nChamando a PO (leva de um a quatro minutos)...')
const r = await P.proxima({ home })
const intacto = digital(pasta) === antes
const t = lerTask()

titulo('Resultado')
console.log(
  `resultado  ${r.resultado ?? (r.rodou === false ? `não rodou: ${r.porque}` : `falhou: ${r.erro}`)}`
)
if (r.detalhe) console.log(`detalhe    ${r.detalhe}`)
if (r.aviso) console.log(`aviso      ${r.aviso}`)
if (typeof r.custoUsd === 'number') console.log(`custo      US$ ${r.custoUsd.toFixed(4)}`)
if (typeof r.duracaoMs === 'number') console.log(`duração    ${Math.round(r.duracaoMs / 1000)} s`)
console.log(`task       ${t.status}${t.po ? `, tentativas ${t.po.tentativas}` : ''}`)
if (t.spec)
  console.log(
    `spec       tipo ${t.spec.tipo ?? '?'}, porte ${t.spec.porte ?? '?'}, ${t.spec.criterios ?? '?'} critérios, escrita por ${t.spec.por ?? '?'}`
  )
console.log(
  `projeto    ${intacto ? 'intacto (a PO só leu)' : 'MUDOU: a PO escreveu no projeto, e não podia'}`
)

const arquivoDaSpec = join(pastaDaTask, 'SPEC.md')
if (existsSync(arquivoDaSpec)) {
  titulo('SPEC.md que a PO escreveu')
  console.log(readFileSync(arquivoDaSpec, 'utf8').trimEnd())
}
if (Array.isArray(t.perguntas) && t.perguntas.length) {
  titulo('Perguntas da PO para o dono')
  t.perguntas.forEach((p, i) => console.log(`${i + 1}. ${p}`))
}
if (Array.isArray(t.po?.proposta) && t.po.proposta.length) {
  titulo('Divisão proposta pela PO')
  t.po.proposta.forEach((p, i) =>
    console.log(`${i + 1}. ${p.titulo}${p.pedido ? `\n   ${p.pedido}` : ''}`)
  )
}

titulo('Fim')
const fechou = ['spec', 'perguntas', 'divisao-proposta'].includes(r.resultado) && intacto
console.log(
  fechou
    ? 'A PO fechou a rodada. Copie esta saída inteira para a conversa da Mikoshi.'
    : 'A PO NÃO fechou a rodada. Copie esta saída inteira para a conversa da Mikoshi.'
)
console.log(`Tudo ficou em ${raiz} (pode apagar a pasta depois).`)
process.exit(fechou ? 0 : 1)
