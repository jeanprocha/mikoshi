#!/usr/bin/env node
/**
 * TESTE SECO do BACKLOG da dock lateral (G.18, docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md
 * §1.4) — `construirScriptBacklog`/`interpretarBacklog`/`ordenarBacklog`
 * (`src/main/historicoProjeto.ts`), puras.
 *
 * Seco: nenhum SSH de verdade — mesmo padrão de `testar-memoria-trabalho.mjs`
 * e `testar-atividades-vivas.mjs`: bundla com esbuild e alimenta o
 * INTERPRETADOR com uma fixture no formato que `construirScriptBacklog`
 * produziria contra `~/backlog` de verdade. Os marcadores
 * (`#--MIKOSHI-BL-*--#`) são duplicados aqui de propósito, não importados do
 * módulo — o teste prova que o PARSER entende o formato, não que ele
 * concorda consigo mesmo.
 *
 * O que prova, em ordem:
 *  1. `construirScriptBacklog` — o glob percorre `~/backlog/*\/` (nunca
 *     `~/atividades`), os três marcadores aparecem, e a barra final do glob
 *     é removida antes de imprimir a pasta.
 *  2. `interpretarBacklog` — descarte: pasta sem `atividade.json` (cat
 *     falhou, `jsonBruto` vazio), JSON ilegível, sem `titulo` ou sem
 *     `estado` (os dois precisam ser string), slug inválido (maiúscula).
 *  3. `interpretarBacklog` — resolução do apelido: o campo `projeto` do JSON
 *     vence quando está entre os conhecidos; sem ele, o prefixo `<apelido>-`
 *     do slug decide; nenhum apelido conhecido casando descarta a pasta;
 *     entre dois apelidos conhecidos cujo prefixo os DOIS casam (`dkt` e
 *     `dkt-migracao` contra o slug `dkt-migracao-2026-09-01-corrigir-algo`),
 *     o MAIS LONGO vence (`acharApelidoDoSlug`, já usado por
 *     `historico_do_projeto`).
 *  4. `interpretarBacklog`/`ordenarBacklog` — a ordem final: `concluidaEm`
 *     desc primeiro, `dataSlug` desc como desempate (pasta sem
 *     `concluidaEm`, formato anterior à 8.4b), `slug` desc por último;
 *     `estado: 'cancelada'` sobrevive junto das concluídas (o parser não
 *     filtra por estado, só a tela decide o que mostrar).
 *
 * Rode com `npm run test:backlog`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'backlog-'))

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

const { construirScriptBacklog, interpretarBacklog, ordenarBacklog } = await import(
  pathToFileURL(bundlar('src/main/historicoProjeto.ts', 'historico-backlog')).href
)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

// --- Fixture: o mesmo protocolo de marcadores que construirScriptBacklog
// gera — duplicado de propósito, não importado (ver o comentário do topo). ---
const MARCA_BL_PASTA = '#--MIKOSHI-BL-PASTA--#'
const MARCA_BL_JSON = '#--MIKOSHI-BL-JSON--#'
const MARCA_BL_FIM = '#--MIKOSHI-BL-FIM--#'

function registroBacklog(pasta, jsonTexto = '') {
  return `${MARCA_BL_PASTA}${pasta}\n${MARCA_BL_JSON}\n${jsonTexto}\n${MARCA_BL_FIM}\n`
}
function saidaBacklog(registros) {
  return registros.join('')
}

// =============================================================================
console.log('\n1. construirScriptBacklog — o script em si')
// =============================================================================
{
  const script = construirScriptBacklog()
  ok(script.includes('"$HOME"/backlog/*/'), 'percorre ~/backlog/*/ (com barra final: só pasta, nunca arquivo solto)')
  ok(!script.includes('atividades'), 'nunca olha ~/atividades — isto é só o backlog')
  ok(script.includes(MARCA_BL_PASTA), 'marca o começo de cada pasta')
  ok(script.includes(MARCA_BL_JSON), 'marca o começo do atividade.json')
  ok(script.includes(MARCA_BL_FIM), 'marca o fim de cada pasta')
  ok(script.includes('cat "$d/atividade.json" 2>/dev/null'), 'lê o atividade.json com 2>/dev/null (arquivo ausente não derruba o script)')
  ok(script.includes('${d%/}'), 'tira a barra final do glob antes de imprimir a pasta (senão o slug viria vazio)')
}

// =============================================================================
console.log('\n2. interpretarBacklog — descarte silencioso')
// =============================================================================
{
  const semJson = interpretarBacklog(
    registroBacklog('/home/jean/backlog/dkt-2026-09-01-sem-json', ''),
    ['dkt']
  )
  ok(semJson.length === 0, 'pasta sem atividade.json (cat falhou, jsonBruto vazio): descartada')

  const jsonIlegivel = interpretarBacklog(
    registroBacklog('/home/jean/backlog/dkt-2026-09-01-json-quebrado', '{json truncado'),
    ['dkt']
  )
  ok(jsonIlegivel.length === 0, 'JSON ilegível: descartada, nunca lança')

  const semTitulo = interpretarBacklog(
    registroBacklog(
      '/home/jean/backlog/dkt-2026-09-01-sem-titulo',
      JSON.stringify({ estado: 'concluida' })
    ),
    ['dkt']
  )
  ok(semTitulo.length === 0, 'sem "titulo": descartada')

  const semEstado = interpretarBacklog(
    registroBacklog(
      '/home/jean/backlog/dkt-2026-09-01-sem-estado',
      JSON.stringify({ titulo: 'Alguma coisa' })
    ),
    ['dkt']
  )
  ok(semEstado.length === 0, 'sem "estado": descartada')

  const slugInvalido = interpretarBacklog(
    registroBacklog(
      '/home/jean/backlog/DKT-2026-09-01-Maiuscula',
      JSON.stringify({ titulo: 'x', estado: 'concluida' })
    ),
    ['dkt']
  )
  ok(slugInvalido.length === 0, 'nome de pasta com maiúscula (slugValido recusa): descartada')

  const nenhumApelidoCasa = interpretarBacklog(
    registroBacklog(
      '/home/jean/backlog/laboratorio-2026-09-01-tarefa-orfa',
      JSON.stringify({ titulo: 'Órfã', estado: 'concluida' })
    ),
    ['dkt', 'mikoshi']
  )
  ok(nenhumApelidoCasa.length === 0, 'nenhum apelido conhecido casa o prefixo: descartada')
}

// =============================================================================
console.log('\n3. interpretarBacklog — resolução do apelido')
// =============================================================================
{
  const doisProjetos = interpretarBacklog(
    saidaBacklog([
      registroBacklog(
        '/home/jean/backlog/dkt-2026-09-01-corrigir-total',
        JSON.stringify({ titulo: 'Corrigir total do carrinho', estado: 'concluida', concluidaEm: '2026-09-01T10:00:00.000Z' })
      ),
      registroBacklog(
        '/home/jean/backlog/mikoshi-2026-09-02-ajustar-dock',
        JSON.stringify({ titulo: 'Ajustar a dock lateral', estado: 'concluida', concluidaEm: '2026-09-02T10:00:00.000Z' })
      )
    ]),
    ['dkt', 'mikoshi']
  )
  ok(doisProjetos.length === 2, 'dois projetos, duas pastas: as duas sobrevivem')
  ok(
    doisProjetos.some((i) => i.apelido === 'dkt') && doisProjetos.some((i) => i.apelido === 'mikoshi'),
    'cada uma com o apelido certo, casado pelo prefixo da pasta'
  )

  const cancelada = interpretarBacklog(
    registroBacklog(
      '/home/jean/backlog/dkt-2026-09-03-tentativa-cancelada',
      JSON.stringify({ titulo: 'Tentativa cancelada', estado: 'cancelada', concluidaEm: '2026-09-03T10:00:00.000Z' })
    ),
    ['dkt']
  )
  ok(
    cancelada.length === 1 && cancelada[0].estado === 'cancelada',
    'estado "cancelada" sobrevive junto — o parser não filtra por estado'
  )

  const apelidoDoJson = interpretarBacklog(
    registroBacklog(
      // A pasta começaria batendo com "dkt" pelo prefixo, mas o "projeto" do JSON vence.
      '/home/jean/backlog/dkt-2026-09-04-migrado-de-outro-projeto',
      JSON.stringify({ titulo: 'Migrado', estado: 'concluida', projeto: 'mikoshi' })
    ),
    ['dkt', 'mikoshi']
  )
  ok(
    apelidoDoJson.length === 1 && apelidoDoJson[0].apelido === 'mikoshi',
    `"projeto" do JSON vence sobre o prefixo da pasta — apelido resolvido: "${apelidoDoJson[0]?.apelido}"`
  )

  const projetoDesconhecidoNoJson = interpretarBacklog(
    registroBacklog(
      '/home/jean/backlog/dkt-2026-09-05-projeto-json-nao-cadastrado',
      JSON.stringify({ titulo: 'x', estado: 'concluida', projeto: 'nao-existe' })
    ),
    ['dkt', 'mikoshi']
  )
  ok(
    projetoDesconhecidoNoJson.length === 1 && projetoDesconhecidoNoJson[0].apelido === 'dkt',
    '"projeto" do JSON que não está entre os conhecidos: cai de volta no prefixo da pasta'
  )

  const soPeloPrefixo = interpretarBacklog(
    registroBacklog(
      '/home/jean/backlog/mikoshi-2026-09-06-so-prefixo',
      JSON.stringify({ titulo: 'Só o prefixo decide', estado: 'concluida' })
    ),
    ['dkt', 'mikoshi']
  )
  ok(
    soPeloPrefixo.length === 1 && soPeloPrefixo[0].apelido === 'mikoshi',
    'sem "projeto" no JSON: o apelido vem só do prefixo do slug'
  )

  // Prefixo AMBÍGUO: "dkt" e "dkt-migracao" são os dois apelidos conhecidos,
  // e o slug começa com "dkt-migracao-" — o prefixo "dkt-" TAMBÉM casa (é
  // prefixo de "dkt-migracao-..."), então os DOIS são candidatos válidos
  // (acharApelidoDoSlug, historicoProjeto.ts); o MAIS LONGO vence.
  const prefixoAmbiguo = interpretarBacklog(
    registroBacklog(
      '/home/jean/backlog/dkt-migracao-2026-09-07-corrigir-algo',
      JSON.stringify({ titulo: 'Corrigir algo da migração', estado: 'concluida' })
    ),
    ['dkt', 'dkt-migracao']
  )
  ok(
    prefixoAmbiguo.length === 1 && prefixoAmbiguo[0].apelido === 'dkt-migracao',
    `prefixo ambíguo "dkt" vs "dkt-migracao": o mais longo vence — resolvido "${prefixoAmbiguo[0]?.apelido}"`
  )
}

// =============================================================================
console.log('\n4. ordenação — concluidaEm desc, depois dataSlug desc, depois slug desc')
// =============================================================================
{
  const bruto = saidaBacklog([
    registroBacklog(
      '/home/jean/backlog/dkt-2026-09-01-mais-antiga-com-data',
      JSON.stringify({ titulo: 'Mais antiga (concluidaEm)', estado: 'concluida', concluidaEm: '2026-09-01T08:00:00.000Z' })
    ),
    registroBacklog(
      '/home/jean/backlog/dkt-2026-09-05-mais-recente-com-data',
      JSON.stringify({ titulo: 'Mais recente (concluidaEm)', estado: 'concluida', concluidaEm: '2026-09-05T08:00:00.000Z' })
    ),
    // Sem atividade.json com concluidaEm (formato anterior à 8.4b) — só a
    // data do slug decide, e fica atrás de QUALQUER uma com concluidaEm.
    registroBacklog(
      '/home/jean/backlog/dkt-2026-09-10-sem-concluidaem',
      JSON.stringify({ titulo: 'Sem concluidaEm, data do slug mais recente que as outras duas', estado: 'concluida' })
    ),
    registroBacklog(
      '/home/jean/backlog/dkt-2026-09-03-tambem-sem-concluidaem',
      JSON.stringify({ titulo: 'Sem concluidaEm, data do slug mais antiga', estado: 'concluida' })
    )
  ])
  const itens = interpretarBacklog(bruto, ['dkt'])
  ok(
    itens.map((i) => i.slug).join(',') ===
      [
        'dkt-2026-09-05-mais-recente-com-data',
        'dkt-2026-09-01-mais-antiga-com-data',
        'dkt-2026-09-10-sem-concluidaem',
        'dkt-2026-09-03-tambem-sem-concluidaem'
      ].join(','),
    `ordem: as com concluidaEm primeiro (mais recente em cima), depois as sem, por dataSlug desc — ${itens.map((i) => i.slug).join(', ')}`
  )

  // ordenarBacklog é a mesma função, exportada separadamente — mesmo
  // resultado batendo direto, sem passar por interpretarBacklog.
  const reordenado = ordenarBacklog([...itens].reverse())
  ok(
    reordenado.map((i) => i.slug).join(',') === itens.map((i) => i.slug).join(','),
    'ordenarBacklog, chamada direto sobre a lista embaralhada, devolve a MESMA ordem'
  )

  // Desempate final por slug desc, quando concluidaEm E dataSlug empatam.
  const empatados = ordenarBacklog([
    { apelido: 'dkt', slug: 'dkt-2026-09-01-a', titulo: 'a', estado: 'concluida', dataSlug: '2026-09-01', concluidaEm: null },
    { apelido: 'dkt', slug: 'dkt-2026-09-01-b', titulo: 'b', estado: 'concluida', dataSlug: '2026-09-01', concluidaEm: null }
  ])
  ok(
    empatados.map((i) => i.slug).join(',') === 'dkt-2026-09-01-b,dkt-2026-09-01-a',
    `empate total: desempata por slug desc — ${empatados.map((i) => i.slug).join(', ')}`
  )
}

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
