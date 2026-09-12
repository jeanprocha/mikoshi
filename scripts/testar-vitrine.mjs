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
 *
 * Rode com `npm run test:vitrine`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const DIST_TESTE = join(process.cwd(), 'dist-teste')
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

const { semNovidades } = await import(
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

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
