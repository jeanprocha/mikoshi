#!/usr/bin/env node
/**
 * TESTE SECO do mapa de atividades vivas (G.13, docs/G13-PALCO-NO-USO-REAL.md
 * §6) — `src/main/atividadesVivas.ts`.
 *
 * O que prova, em ordem:
 *  1. Os três estados vivos (spec, aguardando-ok, executando) entram no mapa.
 *  2. `null`, `registrada`, `concluida` e `cancelada` tiram o projeto do mapa
 *     (inclusive quando ele nunca esteve lá — remover é idempotente).
 *  3. Dois projetos convivem no mesmo mapa sem um apagar o outro.
 *  4. Atualizar o MESMO projeto substitui a entrada dele, não acumula.
 *  5. A lista sai ordenada por projeto, não pela ordem de chegada.
 *  6. `aplicarResumoAtividade` é pura: nunca muta o mapa recebido.
 *  7. `construirScriptAtividadesVivas` recusa apelido injetado/inválido.
 *  8. `interpretarAtividadesVivas` contra a saída no formato REAL da VPS
 *     (conferido por SSH, só leitura, 2026-09-11): quatro pastas do dkt —
 *     três `registrada` com `fases: []` e uma `aguardando-ok` com uma fase
 *     `pendente` — mais JSON ilegível no meio, sem derrubar as outras.
 *  9. `instrucao` só sai na fase `em-curso`; `ambiente`/`branch` ausentes não
 *     viram chave no resumo.
 *  10. `escolherAtividadeViva`: a mais recente entre duas vivas, `null` com
 *      só `registrada`, e o mesmo `ESTADOS_VIVOS` do mapa por cima.
 *  11. `slug` (G.13 §9, docs/G13-PALCO-NO-USO-REAL.md §9): vem do
 *      `atividade.json` quando presente, ausente (nenhuma chave) quando não
 *      — mesma régua de `ambiente`/`branch` acima. É por ele que a tela abre
 *      o `PLAN.md` de verdade na hora de aprovar/reprovar o plano.
 *
 * Rode com `npm run test:atividades-vivas`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'atividades-vivas-'))

function bundlar(entrada, nome) {
  const outfile = join(dir, `${nome}.mjs`)
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: EXTERNOS_DE_TESTE,
    outfile,
    logLevel: 'error'
  })
  return outfile
}

const {
  aplicarResumoAtividade,
  listaDeAtividadesVivas,
  MAPA_VAZIO,
  construirScriptAtividadesVivas,
  interpretarAtividadesVivas,
  escolherAtividadeViva,
  contarRegistradas
} = await import(pathToFileURL(bundlar('src/main/atividadesVivas.ts', 'atividades-vivas')).href)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

/** Um resumo mínimo, só com o que a régua de vivo/morto e a ordenação usam. */
function resumo(projeto, estado) {
  return { projeto, titulo: `atividade de ${projeto}`, estado, fases: [] }
}

// --- Fixture: o mesmo protocolo de marcadores que construirScriptAtividadesVivas
// gera (ver src/main/atividadesVivas.ts). Duplicado aqui de propósito, não
// importado do módulo — mesma régua de testar-memoria-trabalho.mjs: o teste
// prova que o PARSER entende o formato, não que ele concorda consigo mesmo. ---
const MARCA_PASTA_VIVA = '#--MIKOSHI-VIVA-PASTA--#'
const MARCA_JSON_VIVA = '#--MIKOSHI-VIVA-JSON--#'
const MARCA_FIM_VIVA = '#--MIKOSHI-VIVA-FIM--#'

function registroViva(pasta, jsonTexto = '') {
  return `${MARCA_PASTA_VIVA}${pasta}\n${MARCA_JSON_VIVA}\n${jsonTexto}\n${MARCA_FIM_VIVA}\n`
}
function saidaViva(registros) {
  return registros.join('')
}

console.log('\n1. Os três estados vivos entram no mapa')
for (const estado of ['spec', 'aguardando-ok', 'executando']) {
  const mapa = aplicarResumoAtividade(MAPA_VAZIO, 'dkt', resumo('dkt', estado))
  const lista = listaDeAtividadesVivas(mapa)
  ok(
    lista.length === 1 && lista[0].projeto === 'dkt' && lista[0].estado === estado,
    `estado "${estado}" fica no mapa`
  )
}

console.log('\n2. null/registrada/concluida/cancelada tiram do mapa')
for (const [rotulo, entrada] of [
  ['null', null],
  ['registrada', resumo('dkt', 'registrada')],
  ['concluida', resumo('dkt', 'concluida')],
  ['cancelada', resumo('dkt', 'cancelada')]
]) {
  const comAtividade = aplicarResumoAtividade(MAPA_VAZIO, 'dkt', resumo('dkt', 'executando'))
  const depois = aplicarResumoAtividade(comAtividade, 'dkt', entrada)
  ok(listaDeAtividadesVivas(depois).length === 0, `"${rotulo}" remove um projeto que estava vivo`)

  const semNunca = aplicarResumoAtividade(MAPA_VAZIO, 'dkt', entrada)
  ok(
    listaDeAtividadesVivas(semNunca).length === 0,
    `"${rotulo}" não adiciona quem nunca esteve lá (idempotente)`
  )
}

console.log('\n3. Dois projetos convivem')
{
  let mapa = aplicarResumoAtividade(MAPA_VAZIO, 'dkt', resumo('dkt', 'executando'))
  mapa = aplicarResumoAtividade(mapa, 'mikoshi', resumo('mikoshi', 'spec'))
  const lista = listaDeAtividadesVivas(mapa)
  ok(lista.length === 2, 'os dois aparecem na lista')
  ok(
    lista.some((r) => r.projeto === 'dkt' && r.estado === 'executando') &&
      lista.some((r) => r.projeto === 'mikoshi' && r.estado === 'spec'),
    'cada um com o próprio estado, nenhum apagou o outro'
  )
}

console.log('\n4. Atualizar o mesmo projeto substitui, não acumula')
{
  let mapa = aplicarResumoAtividade(MAPA_VAZIO, 'dkt', resumo('dkt', 'spec'))
  mapa = aplicarResumoAtividade(mapa, 'dkt', resumo('dkt', 'aguardando-ok'))
  mapa = aplicarResumoAtividade(mapa, 'dkt', resumo('dkt', 'executando'))
  const lista = listaDeAtividadesVivas(mapa)
  ok(
    lista.length === 1 && lista[0].estado === 'executando',
    'só a última entrada de "dkt" sobrevive'
  )
}

console.log('\n5. A lista sai ordenada por projeto')
{
  let mapa = aplicarResumoAtividade(MAPA_VAZIO, 'zeta', resumo('zeta', 'executando'))
  mapa = aplicarResumoAtividade(mapa, 'alfa', resumo('alfa', 'spec'))
  mapa = aplicarResumoAtividade(mapa, 'meio', resumo('meio', 'aguardando-ok'))
  const lista = listaDeAtividadesVivas(mapa)
  ok(
    lista.map((r) => r.projeto).join(',') === 'alfa,meio,zeta',
    `ordem alfabética por projeto, não a de chegada: ${lista.map((r) => r.projeto).join(',')}`
  )
}

console.log('\n6. aplicarResumoAtividade é pura — nunca muta o mapa recebido')
{
  const original = aplicarResumoAtividade(MAPA_VAZIO, 'dkt', resumo('dkt', 'spec'))
  const tamanhoAntes = original.size
  const depois = aplicarResumoAtividade(original, 'dkt', resumo('dkt', 'concluida'))
  ok(
    original.size === tamanhoAntes && listaDeAtividadesVivas(original).length === 1,
    'o mapa original continua com "dkt" vivo'
  )
  ok(listaDeAtividadesVivas(depois).length === 0, 'o mapa novo, devolvido, é quem mudou')
  ok(depois !== original, 'são duas instâncias diferentes')

  const semNadaMuda = aplicarResumoAtividade(MAPA_VAZIO, 'dkt', resumo('dkt', 'spec'))
  ok(MAPA_VAZIO.size === 0, 'MAPA_VAZIO nunca é escrito por quem o usa como ponto de partida')
  ok(semNadaMuda.size === 1, 'o mapa vazio original não ganhou a entrada')
}

console.log(
  '\n7. construirScriptAtividadesVivas — recusa apelido cru antes de virar comando remoto'
)
{
  const script = construirScriptAtividadesVivas('dkt')
  ok(script.includes('"$HOME"/atividades/dkt-*'), 'monta o glob certo para o apelido válido')
  ok(!script.includes('backlog'), 'nunca olha ~/backlog — atividade viva mora só em ~/atividades')
  for (const ruim of ['dkt; rm -rf ~', '../x', 'DKT']) {
    let lancou = false
    try {
      construirScriptAtividadesVivas(ruim)
    } catch {
      lancou = true
    }
    ok(lancou, `"${ruim}" é recusado antes de virar script`)
  }
}

console.log(
  '\n8. interpretarAtividadesVivas — a saída no formato REAL da VPS (dkt, 2026-09-11: 3 "registrada" com fases: [] + 1 "aguardando-ok")'
)
{
  const bruto = saidaViva([
    registroViva(
      '/home/jean/atividades/dkt-2026-09-08-corrigir-total-do-carrinho',
      '{"titulo":"Corrigir total do carrinho","estado":"registrada","fases":[]}'
    ),
    registroViva(
      '/home/jean/atividades/dkt-2026-09-09-exportar-relatorio-pdf',
      '{"titulo":"Exportar relatório em PDF","estado":"registrada","fases":[]}'
    ),
    // JSON ilegível no meio — não pode derrubar a leitura das outras pastas.
    registroViva('/home/jean/atividades/dkt-2026-09-10-x-quebrada', '{json truncado'),
    registroViva(
      '/home/jean/atividades/dkt-2026-09-10-revisar-permissoes-usuario',
      '{"titulo":"Revisar permissões de usuário","estado":"registrada","fases":[]}'
    ),
    registroViva(
      '/home/jean/atividades/dkt-2026-09-11-analise-da-quantidade-zerada-que-anula-a-coluna-valor-prod-i',
      JSON.stringify({
        titulo: 'Análise da quantidade zerada que anula a coluna valor',
        estado: 'aguardando-ok',
        criadaEm: '2026-09-11T07:40:00.000Z',
        fases: [{ numero: 1, nome: 'Reproduzir o defeito', estado: 'pendente', tentativa: 1 }]
      })
    )
  ])
  const itens = interpretarAtividadesVivas(bruto, 'dkt')
  ok(
    itens.length === 4,
    `4 pastas válidas — a de JSON ilegível foi descartada, nunca lançou: ${itens.length}`
  )
  ok(
    itens.filter((i) => i.resumo.estado === 'registrada').length === 3,
    '3 "registrada", com fases: []'
  )
  ok(
    itens.filter((i) => i.resumo.estado === 'registrada').every((i) => i.resumo.fases.length === 0),
    'as "registrada" vieram mesmo com fases vazias, não descartadas'
  )
  const achadaViva = itens.find((i) => i.resumo.estado === 'aguardando-ok')
  ok(achadaViva !== undefined, 'achou a "aguardando-ok"')
  ok(
    achadaViva.resumo.titulo === 'Análise da quantidade zerada que anula a coluna valor',
    `título: "${achadaViva.resumo.titulo}"`
  )
  ok(achadaViva.resumo.projeto === 'dkt', 'projeto vem do apelido pedido, não de um campo do json')
  ok(
    achadaViva.resumo.fases.length === 1 && achadaViva.resumo.fases[0].estado === 'pendente',
    'a fase única está "pendente" — é o que faz o card FASES aparecer'
  )
  ok(achadaViva.criadaEm === '2026-09-11T07:40:00.000Z', 'criadaEm vem do json')
}

console.log(
  '\n9. interpretarAtividadesVivas — instrucao só na fase em-curso; ambiente/branch ausentes não viram chave'
)
{
  const json = JSON.stringify({
    titulo: 'Com fase em curso',
    estado: 'executando',
    fases: [
      {
        numero: 1,
        nome: 'Preparar',
        estado: 'ok',
        tentativa: 1,
        instrucao: 'não deveria aparecer'
      },
      {
        numero: 2,
        nome: 'Rodar',
        estado: 'em-curso',
        tentativa: 1,
        instrucao: 'instrução de verdade'
      }
    ]
  })
  const [item] = interpretarAtividadesVivas(
    registroViva('/home/jean/atividades/dkt-2026-09-05-com-fase-em-curso', json),
    'dkt'
  )
  ok(item.resumo.fases[0].instrucao === undefined, 'fase "ok": instrucao ausente')
  ok(
    item.resumo.fases[1].instrucao === 'instrução de verdade',
    'fase "em-curso": instrucao presente'
  )
  ok(
    !('ambiente' in item.resumo) && !('branch' in item.resumo),
    'sem ambiente/branch no json: nenhuma das duas chaves aparece no resumo'
  )

  const [itemComAmbiente] = interpretarAtividadesVivas(
    registroViva(
      '/home/jean/atividades/dkt-2026-09-05-com-ambiente',
      JSON.stringify({
        titulo: 'x',
        estado: 'executando',
        fases: [],
        ambiente: 'homolog',
        branch: 'mikoshi/x'
      })
    ),
    'dkt'
  )
  ok(
    itemComAmbiente.resumo.ambiente === 'homolog' && itemComAmbiente.resumo.branch === 'mikoshi/x',
    'com ambiente/branch no json: as duas chaves aparecem'
  )
}

console.log('\n10. escolherAtividadeViva — a mais recente entre as vivas, ESTADOS_VIVOS por cima')
{
  ok(escolherAtividadeViva([]) === null, 'sem itens: null')

  const soRegistrada = interpretarAtividadesVivas(
    registroViva(
      '/home/jean/atividades/dkt-2026-09-08-a',
      '{"titulo":"a","estado":"registrada","fases":[]}'
    ),
    'dkt'
  )
  ok(escolherAtividadeViva(soRegistrada) === null, 'só "registrada": null (não é estado vivo)')

  const duasVivas = interpretarAtividadesVivas(
    saidaViva([
      registroViva(
        '/home/jean/atividades/dkt-2026-09-05-antiga',
        '{"titulo":"Antiga","estado":"executando","criadaEm":"2026-09-05T10:00:00.000Z","fases":[]}'
      ),
      registroViva(
        '/home/jean/atividades/dkt-2026-09-10-recente',
        '{"titulo":"Recente","estado":"aguardando-ok","criadaEm":"2026-09-10T10:00:00.000Z","fases":[]}'
      )
    ]),
    'dkt'
  )
  const escolhida = escolherAtividadeViva(duasVivas)
  ok(
    escolhida !== null && escolhida.titulo === 'Recente',
    `entre duas vivas, a de criadaEm mais recente: "${escolhida?.titulo}"`
  )

  for (const estado of ['spec', 'aguardando-ok', 'executando']) {
    const itens = interpretarAtividadesVivas(
      registroViva(
        '/home/jean/atividades/dkt-2026-09-08-x',
        `{"titulo":"x","estado":"${estado}","fases":[]}`
      ),
      'dkt'
    )
    ok(
      escolherAtividadeViva(itens)?.estado === estado,
      `estado "${estado}" é elegível para escolha`
    )
  }
}

console.log('\n11. slug (G.13 §9) — vem do atividade.json quando presente, ausente quando não')
{
  const [semSlug] = interpretarAtividadesVivas(
    registroViva(
      '/home/jean/atividades/dkt-2026-09-11-sem-slug-no-json',
      '{"titulo":"Sem slug no json","estado":"aguardando-ok","fases":[]}'
    ),
    'dkt'
  )
  ok(!('slug' in semSlug.resumo), 'sem slug no json: a chave nem aparece no resumo')

  const [comSlug] = interpretarAtividadesVivas(
    registroViva(
      '/home/jean/atividades/dkt-2026-09-11-com-slug-no-json',
      JSON.stringify({
        titulo: 'Com slug no json',
        estado: 'aguardando-ok',
        fases: [],
        slug: 'dkt-2026-09-11-com-slug-no-json'
      })
    ),
    'dkt'
  )
  ok(
    comSlug.resumo.slug === 'dkt-2026-09-11-com-slug-no-json',
    `com slug no json: a chave chega intacta — "${comSlug.resumo.slug}"`
  )
}

console.log(
  '\n12. G.17 §I (docs/G17-DECISOES-NA-CONVERSA.md §I) — contarRegistradas, contra o formato REAL da dkt (o mesmo do bloco 8: 3 registradas + 1 aguardando-ok)'
)
{
  const bruto = saidaViva([
    registroViva(
      '/home/jean/atividades/dkt-2026-09-08-corrigir-total-do-carrinho',
      '{"titulo":"Corrigir total do carrinho","estado":"registrada","fases":[]}'
    ),
    registroViva(
      '/home/jean/atividades/dkt-2026-09-09-exportar-relatorio-pdf',
      '{"titulo":"Exportar relatório em PDF","estado":"registrada","fases":[]}'
    ),
    registroViva('/home/jean/atividades/dkt-2026-09-10-x-quebrada', '{json truncado'),
    registroViva(
      '/home/jean/atividades/dkt-2026-09-10-revisar-permissoes-usuario',
      '{"titulo":"Revisar permissões de usuário","estado":"registrada","fases":[]}'
    ),
    registroViva(
      '/home/jean/atividades/dkt-2026-09-11-analise-da-quantidade-zerada-que-anula-a-coluna-valor-prod-i',
      JSON.stringify({
        titulo: 'Análise da quantidade zerada que anula a coluna valor',
        estado: 'aguardando-ok',
        fases: [{ numero: 1, nome: 'Reproduzir o defeito', estado: 'pendente', tentativa: 1 }]
      })
    )
  ])
  const itens = interpretarAtividadesVivas(bruto, 'dkt')
  ok(contarRegistradas(itens) === 3, `3 registradas, a "aguardando-ok" e a quebrada não contam: ${contarRegistradas(itens)}`)
  ok(contarRegistradas([]) === 0, 'lista vazia: zero, não lança')

  // O caso real de HOJE (2026-09-12, SSH só-leitura): as 4 pastas da dkt são
  // TODAS registrada, nenhuma viva — exatamente o cenário do pin de cabeçalho
  // "dkt · 4 mapeadas" sem LED (G.17 §I, item 3).
  const soRegistradas = interpretarAtividadesVivas(
    saidaViva([
      registroViva('/home/jean/atividades/dkt-a', '{"titulo":"a","estado":"registrada","fases":[]}'),
      registroViva('/home/jean/atividades/dkt-b', '{"titulo":"b","estado":"registrada","fases":[]}'),
      registroViva('/home/jean/atividades/dkt-c', '{"titulo":"c","estado":"registrada","fases":[]}'),
      registroViva('/home/jean/atividades/dkt-d', '{"titulo":"d","estado":"registrada","fases":[]}')
    ]),
    'dkt'
  )
  ok(contarRegistradas(soRegistradas) === 4, '4 registradas, nenhuma viva: o pin conta as 4 mesmo com escolherAtividadeViva devolvendo null')
  ok(escolherAtividadeViva(soRegistradas) === null, 'e a atividade viva continua null, como sempre — os dois convivem sem conflito')
}

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
