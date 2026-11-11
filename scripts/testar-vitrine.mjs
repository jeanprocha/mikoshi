#!/usr/bin/env node
/**
 * TESTE SECO de `semNovidades` (G.20 §1, docs/G20-AJUSTES-DE-INTERFACE.md
 * §1) — `src/renderer/src/ilha/vitrineRegras.ts`. Só a lógica PURA: a
 * função não monta React nem toca DOM (o molde é `testar-tamanhos-palco.mjs`
 * — esbuild bundla o módulo `.ts` puro para node/esm). `semNovidades` mora
 * num arquivo separado de `Vitrine.tsx` de propósito: bundlar o componente
 * inteiro puxaria `ToolCard`/`MiniaturaCabine`/`useTransporte` (Electron,
 * IPC) para dentro de um teste que só quer testar uma decisão booleana.
 *
 * O que prova, em ordem:
 *  1. Rótulo-padrão (`ouvindo`/`ociosa`) sem ferramenta/pendência/
 *     atividade/cabine → sem novidades.
 *  2. Qualquer OUTRO rótulo (`falando`, `ouvindo você`, `fazendo algo`,
 *     `trabalhando`, `finalizou`, `esperando você`, `algo deu errado`) É
 *     novidade, mesmo sem ferramenta/pendência/atividade/cabine.
 *  3. Rótulo-padrão, mas com ferramenta em uso → é novidade.
 *  4. Rótulo-padrão, mas com pendência → é novidade.
 *  5. Rótulo-padrão, mas com atividade viva → é novidade.
 *  6. Rótulo-padrão, mas com quadro da cabine → é novidade.
 *  7. G.24 §3.B (docs/G24-ANALISE-DE-USO-E-UX.md) — rótulo-padrão, mas com
 *     uma decisão pendente (pergunta ou gate do plano) → é novidade; sem
 *     `temDecisao` (campo opcional) o comportamento de antes continua igual.
 *  8. `secoesVisiveis` — ordem fixa pendências → decisão → o agora → última
 *     fala → atividade → cabine, presença de cada seção independente das
 *     outras, "o agora" sempre presente.
 *  9. `decisaoPendente` — a mais antiga primeiro (pergunta ou gate,
 *     misturados numa fila só), a contagem de "restantes", e a lista vazia.
 *
 * Rode com `npm run test:vitrine`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'vitrine-'))

function bundlar(entrada, nome) {
  const outfile = join(dir, `${nome}.mjs`)
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile,
    logLevel: 'error'
  })
  return outfile
}

const { semNovidades, secoesVisiveis, decisaoPendente } = await import(
  pathToFileURL(bundlar('src/renderer/src/ilha/vitrineRegras.ts', 'vitrine-regras')).href
)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

const BASE = { ferramenta: null, temPendencia: false, atividade: null, cabine: null }

console.log('\n1. rótulo-padrão, nada mais — sem novidades')
ok(semNovidades({ ...BASE, rotulo: 'ouvindo' }) === true, "rotulo: 'ouvindo' → sem novidades")
ok(semNovidades({ ...BASE, rotulo: 'ociosa' }) === true, "rotulo: 'ociosa' → sem novidades")

console.log('\n2. qualquer outro rótulo é novidade, mesmo sem mais nada')
for (const rotulo of [
  'falando',
  'ouvindo você',
  'fazendo algo',
  'trabalhando',
  'finalizou',
  'esperando você',
  'algo deu errado'
]) {
  ok(semNovidades({ ...BASE, rotulo }) === false, `rotulo: '${rotulo}' → é novidade`)
}

console.log('\n3. rótulo-padrão + ferramenta em uso → é novidade')
ok(
  semNovidades({ ...BASE, rotulo: 'ouvindo', ferramenta: 'mcp__mikoshi__ver_a_tela' }) === false,
  'ferramenta rodando vira novidade'
)

console.log('\n4. rótulo-padrão + pendência → é novidade')
ok(
  semNovidades({ ...BASE, rotulo: 'ociosa', temPendencia: true }) === false,
  'pendência (cartão ou lembrete) vira novidade'
)

console.log('\n5. rótulo-padrão + atividade viva → é novidade')
ok(
  semNovidades({
    ...BASE,
    rotulo: 'ouvindo',
    atividade: { projeto: 'mikoshi', titulo: 'x', fases: [], estado: 'em-curso' }
  }) === false,
  'atividade viva vira novidade'
)

console.log('\n6. rótulo-padrão + quadro da cabine → é novidade')
ok(
  semNovidades({ ...BASE, rotulo: 'ociosa', cabine: { jpegBase64: 'x' } }) === false,
  'quadro da cabine vira novidade'
)

console.log('\n7. G.24 §3.B — rótulo-padrão + decisão pendente → é novidade')
ok(
  semNovidades({ ...BASE, rotulo: 'ouvindo', temDecisao: true }) === false,
  'pergunta/gate esperando o Jean vira novidade, mesmo sem pendência de ferramenta'
)
ok(
  semNovidades({ ...BASE, rotulo: 'ociosa', temDecisao: false }) === true,
  'temDecisao: false explícito continua sem novidades'
)
ok(
  semNovidades({ ...BASE, rotulo: 'ociosa' }) === true,
  'sem o campo temDecisao (opcional) o comportamento de antes do G.24 continua igual'
)

console.log('\n8. secoesVisiveis — ordem fixa e presença independente')
const SEM_SECAO = {
  temPendencia: false,
  temDecisao: false,
  temUltimaFala: false,
  temAtividade: false,
  temCabine: false
}
ok(
  JSON.stringify(secoesVisiveis(SEM_SECAO)) === JSON.stringify(['agora']),
  "nada além do rótulo → só 'agora' (a única seção que nunca some sozinha)"
)
ok(
  JSON.stringify(
    secoesVisiveis({
      temPendencia: true,
      temDecisao: true,
      temUltimaFala: true,
      temAtividade: true,
      temCabine: true
    })
  ) === JSON.stringify(['pendencias', 'decisao', 'agora', 'ultima-fala', 'atividade', 'cabine']),
  'tudo presente → pendências → decisão → o agora → última fala → atividade → cabine, nesta ordem'
)
ok(
  JSON.stringify(secoesVisiveis({ ...SEM_SECAO, temCabine: true, temDecisao: true })) ===
    JSON.stringify(['decisao', 'agora', 'cabine']),
  'só decisão e cabine → aparecem só elas, na ordem fixa (nunca a ordem em que os campos chegaram)'
)
ok(
  JSON.stringify(secoesVisiveis({ ...SEM_SECAO, temUltimaFala: true })) ===
    JSON.stringify(['agora', 'ultima-fala']),
  'só última fala → o agora + última fala, sem as outras'
)

console.log('\n9. decisaoPendente — a mais antiga primeiro, mistura pergunta e gate')
ok(
  JSON.stringify(decisaoPendente([], [])) === JSON.stringify({ atual: null, restantes: 0 }),
  'sem pergunta nem gate → nenhuma decisão'
)
{
  const perguntas = [
    { apelido: 'dkt', id: 'p1', texto: 'p1?', em: '2026-09-13T10:00:00.000Z' },
    { apelido: 'ctrle2', id: 'p2', texto: 'p2?', em: '2026-09-13T12:00:00.000Z' }
  ]
  const gates = [{ apelido: 'mikoshi', texto: 'g1', em: '2026-09-13T09:00:00.000Z' }]
  const r = decisaoPendente(perguntas, gates)
  ok(r.restantes === 2, "3 decisões abertas → 'atual' + 2 restantes")
  ok(
    r.atual.tipo === 'gate-plano' && r.atual.apelido === 'mikoshi',
    'o gate das 09:00 é o mais antigo dos três → é o atual, mesmo sendo o único gate'
  )
}
{
  // Sem `em` nenhum, a ordem de chegada decide (perguntas antes de gates) —
  // nunca lança nem inventa uma data.
  const r = decisaoPendente(
    [{ apelido: 'dkt', id: 'p1', texto: 'p1?' }],
    [{ apelido: 'mikoshi', texto: 'g1' }]
  )
  ok(r.atual.tipo === 'pergunta' && r.restantes === 1, 'sem `em`, a primeira da lista some como a mais antiga')
}

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
