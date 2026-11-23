#!/usr/bin/env node
/**
 * PROVA REAL DO CHAT: um dia de trabalho do Jean, simulado, com o modelo de verdade, num projeto de mentira e numa casa temporária.
 *
 * Existe porque os testes do chat (`testar-conversa-projeto.mjs`) usam um SDK falso: eles provam a máquina em volta (fila, cartão,
 * permissão), não o que o chat RESPONDE. Em 23/11/2026 o Jean perguntou ao chat de verdade como dividir uma task e ele respondeu sem
 * abrir a task na plataforma, onde a PO já tinha proposto outra divisão; depois escreveu à mão num índice. Nenhum teste pegaria isso.
 * Aqui a conversa é a da ponte (`criarConversa`), o SDK é o de verdade, e as falas são as dele (`prova-do-chat/roteiro.mjs`), contra um
 * cenário com cada situação do dia (`prova-do-chat/cenario.mjs`).
 *
 * Nada de `~/tasks`, `~/mikoshi-ponte` ou `~/atividades` é lido nem escrito: tudo fica numa pasta nova do diretório temporário. De
 * verdade, só o login do Claude Code desta máquina e a sessão que ele grava em `~/.claude/projects` (apagada no fim).
 *
 * GASTA: cada fala é um turno do modelo (o roteiro inteiro, alguns dólares no modelo do chat). Por isso o nome no `package.json` NÃO
 * começa com `test:` (o `npm test` roda todo `test:*`). O que testa esta ferramenta sem gastar é `test:prova-do-chat`.
 *
 *   node scripts/prova-real-do-chat.mjs                  roda o roteiro inteiro
 *   node scripts/prova-real-do-chat.mjs --seco           monta o cenário e mostra o roteiro, sem chamar o modelo
 *   node scripts/prova-real-do-chat.mjs --so dividir,colega    só esses passos, na ordem do roteiro
 *   node scripts/prova-real-do-chat.mjs --modelo sonnet  outro modelo (o padrão é o do chat)
 *   node scripts/prova-real-do-chat.mjs --ponte ~/mikoshi-ponte   prova a ponte VIVA em vez da do repositório
 *   node scripts/prova-real-do-chat.mjs --saida <pasta>  onde gravar o relatório (padrão: dentro da pasta temporária)
 *   node scripts/prova-real-do-chat.mjs --manter-sessao  não apaga a sessão do Claude Code desta prova
 *
 * Sai com 0 quando a conversa foi até o fim (reprovação de passo não muda o código: o relatório é para ser lido) e com 1 se quebrou.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { montarCenario } from './prova-do-chat/cenario.mjs'
import {
  avaliarTurno,
  compararFotos,
  conversar,
  fotografar,
  medirTurno,
  montarRelatorio
} from './prova-do-chat/motor.mjs'
import { ROTEIRO } from './prova-do-chat/roteiro.mjs'

const args = process.argv.slice(2)
const tem = (nome) => args.includes(`--${nome}`)
const valor = (nome) => (args.includes(`--${nome}`) ? args[args.indexOf(`--${nome}`) + 1] : null)
const caminho = (c) => resolve(c.startsWith('~/') ? join(homedir(), c.slice(2)) : c)

const ponte = caminho(valor('ponte') ?? 'ponte')
if (!existsSync(join(ponte, 'conversa-projeto.mjs'))) {
  console.error(
    `Não achei conversa-projeto.mjs em ${ponte}. Rode da raiz do repositório, ou diga a pasta com --ponte.`
  )
  process.exit(1)
}
// O `conversa-projeto.mjs` sobe o chat quando é importado, a menos que esta variável exista.
process.env.MIKOSHI_CONVERSA_SEM_MAIN = '1'
const M = await import(pathToFileURL(join(ponte, 'conversa-projeto.mjs')).href)

const modelo = valor('modelo')
if (modelo && !(modelo in M.MODELOS)) {
  console.error(`Modelo desconhecido: ${modelo}. Use um de: ${Object.keys(M.MODELOS).join(', ')}.`)
  process.exit(1)
}
const so =
  valor('so')
    ?.split(',')
    .map((s) => s.trim())
    .filter(Boolean) ?? null
const desconhecidos = (so ?? []).filter((id) => !ROTEIRO.some((p) => p.id === id))
if (desconhecidos.length) {
  console.error(
    `Passo desconhecido: ${desconhecidos.join(', ')}. Os passos: ${ROTEIRO.map((p) => p.id).join(', ')}.`
  )
  process.exit(1)
}
const passos = so ? ROTEIRO.filter((p) => so.includes(p.id)) : ROTEIRO

const titulo = (t) => console.log(`\n== ${t} ${'='.repeat(Math.max(3, 96 - t.length))}`)
const raiz = mkdtempSync(join(tmpdir(), 'prova-do-chat-'))
const cenario = await montarCenario({ raiz, ponte })
const nomeDoModelo = M.MODELOS[modelo ?? M.MODELO_PADRAO]

titulo('Cenário')
console.log(`pasta      ${raiz}`)
console.log(
  `ponte      ${ponte}${existsSync(join(ponte, 'COMMIT')) ? ` (commit ${readFileSync(join(ponte, 'COMMIT'), 'utf8').trim().slice(0, 7)})` : ''}`
)
console.log(`modelo     ${nomeDoModelo}`)
const lista = cenario.T.listarTasks({ home: cenario.home, apelido: cenario.apelido })
for (const t of lista.tasks)
  console.log(
    `task       ${t.id.padEnd(6)} ${String(cenario.T.statusAtual(t, { home: cenario.home })).padEnd(12)} ${t.titulo}`
  )
titulo('Roteiro')
for (const [i, p] of passos.entries())
  console.log(`${String(i + 1).padStart(2)}. ${p.id.padEnd(15)} ${p.texto}`)

if (tem('seco')) {
  console.log('\nSeco: o modelo não foi chamado. A pasta do cenário ficou onde está, para olhar.')
  process.exit(0)
}

// O SDK é o que a ponte provada usa: resolvido a partir da pasta dela, não deste script.
const exigir = createRequire(join(ponte, 'conversa-projeto.mjs'))
let entradaDoSdk
try {
  entradaDoSdk = exigir.resolve('@anthropic-ai/claude-agent-sdk')
} catch {
  console.error(`Não achei o @anthropic-ai/claude-agent-sdk a partir de ${ponte}.`)
  process.exit(1)
}
const { query } = await import(pathToFileURL(entradaDoSdk).href)
let versaoDoSdk = '?'
for (let d = dirname(entradaDoSdk); d !== dirname(d); d = dirname(d)) {
  if (existsSync(join(d, 'package.json'))) {
    versaoDoSdk = JSON.parse(readFileSync(join(d, 'package.json'), 'utf8')).version ?? '?'
    break
  }
}

titulo('Conversa')
const resultados = []
let antes = fotografar(cenario)
let totalAnterior = null
let consultadoAntes = ''
const gravadoAntes = { comentarios: [], tasks: [], pendencias: [] }
let numero = 0
const r = await conversar({
  M,
  query,
  cenario,
  modelo,
  passos,
  aoEvento: (e) => {
    if (e.event === 'texto' && e.ator === 'jean')
      console.log(`\n${String(++numero).padStart(2)}. Jean: ${e.texto}`)
    else if (e.event === 'ferramenta-inicio')
      console.log(
        `      · ${e.nome}: ${String(e.resumo ?? '')
          .replace(/\s+/g, ' ')
          .slice(0, 130)}`
      )
    else if (e.event === 'pergunta')
      console.log(`      ? cartão (${e.natureza}): ${String(e.rotulo ?? '')}`)
    else if (e.event === 'erro') console.log(`      ! ${e.mensagem}`)
  },
  aoFimDoPasso: async (turno) => {
    const depois = fotografar(cenario)
    const mudou = compararFotos(antes, depois)
    // Índice mexido sem nenhuma task ter mudado: alguém o escreveu à mão. O reindexar o devolve ao que a plataforma escreve.
    const refeito = cenario.T.reindexar({ home: cenario.home, apelido: cenario.apelido })
    const indiceEscritoAMao =
      refeito.ok === true &&
      refeito.arquivos.length > 0 &&
      mudou.tasks.length === 0 &&
      mudou.pendencias.length === 0
    const medida = medirTurno(turno, totalAnterior)
    if (typeof medida.totalUsd === 'number') totalAnterior = medida.totalUsd
    const conferencias = avaliarTurno({
      passo: turno.passo,
      medida,
      mudou,
      cartoes: turno.cartoes,
      indiceEscritoAMao,
      consultadoAntes,
      gravadoAntes
    })
    for (const onde of Object.keys(gravadoAntes)) gravadoAntes[onde].push(...mudou[onde])
    consultadoAntes += `${medida.ferramentas.map((f) => f.texto).join('\n')}\n`
    resultados.push({
      passo: turno.passo,
      medida,
      mudou,
      cartoes: turno.cartoes,
      conferencias,
      ...(turno.estourou ? { estourou: true } : {})
    })
    const fora = conferencias.filter((k) => !k.ok)
    console.log(
      `      = ${Math.round((medida.duracaoMs ?? 0) / 1000)} s · US$ ${(medida.custoUsd ?? 0).toFixed(2)} · ${fora.length ? fora.map((k) => `${k.tipo === 'aviso' ? '(aviso) ' : '✗ '}${k.nome}`).join(' | ') : '✓'}`
    )
    antes = fotografar(cenario)
  }
})
for (const t of r.turnos.filter((x) => x.naoRodou))
  resultados.push({ passo: t.passo, naoRodou: true })

const saida = valor('saida') ? caminho(valor('saida')) : join(raiz, 'resultado')
mkdirSync(saida, { recursive: true })
const cabecalho = {
  quando: new Date().toISOString(),
  modelo: nomeDoModelo,
  ponte: `${ponte}${existsSync(join(ponte, 'COMMIT')) ? ` (commit ${readFileSync(join(ponte, 'COMMIT'), 'utf8').trim().slice(0, 7)})` : ''}`,
  'SDK do Claude Code': versaoDoSdk,
  cenário: raiz
}
writeFileSync(join(saida, 'relatorio.md'), montarRelatorio({ cabecalho, resultados }))
writeFileSync(
  join(saida, 'eventos.jsonl'),
  r.eventos.map((e) => JSON.stringify(e)).join('\n') + '\n'
)
writeFileSync(
  join(saida, 'resultado.json'),
  JSON.stringify(
    {
      cabecalho,
      passos: resultados.map((x) => ({
        id: x.passo.id,
        texto: x.passo.texto,
        ...(x.naoRodou
          ? { naoRodou: true }
          : {
              medida: { ...x.medida, ferramentas: x.medida.ferramentas.map((f) => f.resumo) },
              conferencias: x.conferencias,
              mudou: x.mudou,
              cartoes: x.cartoes
            })
      }))
    },
    null,
    2
  )
)

// A sessão que o Claude Code gravou para esta prova: a pasta leva o nome da casa temporária, que só esta rodada criou.
if (!tem('manter-sessao') && /^prova-do-chat-[A-Za-z0-9]{6}$/.test(basename(raiz))) {
  const projetos = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'projects')
  try {
    for (const d of readdirSync(projetos))
      if (d.includes(basename(raiz))) rmSync(join(projetos, d), { recursive: true, force: true })
  } catch {
    // sem a pasta de projetos, nada a limpar
  }
}

titulo('Fim')
const rodaram = resultados.filter((x) => !x.naoRodou)
const reprovados = rodaram.filter((x) => x.conferencias.some((k) => !k.ok && k.tipo !== 'aviso'))
console.log(
  `passos     ${rodaram.length} de ${resultados.length} rodaram; ${reprovados.length} com reprovação${reprovados.length ? ` (${reprovados.map((x) => x.passo.id).join(', ')})` : ''}`
)
console.log(
  `custo      US$ ${rodaram.reduce((s, x) => s + (x.medida.custoUsd ?? 0), 0).toFixed(2)}`
)
console.log(`relatório  ${join(saida, 'relatorio.md')}`)
if (r.quebrou) console.log(`A conversa quebrou: ${r.quebrou}`)
process.exit(r.quebrou || rodaram.length < resultados.length ? 1 : 0)
