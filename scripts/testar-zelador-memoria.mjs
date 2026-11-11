#!/usr/bin/env node
/**
 * TESTE SECO do vigia de memória do palco e da saída de emergência da janela
 * (G.14 §7, docs/G14-REVISAO-DO-FRONTEND.md §7) — `src/main/zeladorMemoria.ts`.
 * Só a lógica PURA: a decisão por limiar (`decidirPorMemoria`) e o que
 * `soltarJanela` faz para cada motivo (`acaoDeSoltar`), sem montar
 * `BrowserWindow` nem Electron nenhum (mesmo padrão de
 * `testar-tamanhos-palco.mjs`).
 *
 * O que prova, em ordem:
 *  1. `decidirPorMemoria`: `null` nunca decide nada ('nada').
 *  2. Abaixo de `MEMORIA_AVISO_MB` → 'nada'.
 *  3. Exatamente em `MEMORIA_AVISO_MB` → 'avisar' (limiar é INCLUSIVO).
 *  4. Entre os dois limiares → 'avisar'.
 *  5. Exatamente em `MEMORIA_SOLTAR_MB` → 'soltar' (limiar é INCLUSIVO).
 *  6. Acima de `MEMORIA_SOLTAR_MB` → 'soltar'.
 *  7. O incidente de verdade (12 834 MB, 2026-09-11) → 'soltar'.
 *  8. `MEMORIA_SOLTAR_MB` > `MEMORIA_AVISO_MB` (a ordem dos limiares faz
 *     sentido — um teste de sanidade contra os dois valores trocados).
 *  9. `acaoDeSoltar`: 'render-process-gone' recarrega.
 *  10. `acaoDeSoltar`: 'atalho' (Ctrl+Alt+Shift+M) recarrega.
 *  11. `acaoDeSoltar`: 'memoria' recarrega.
 *  12. `acaoDeSoltar`: 'panico' NÃO recarrega (o renderer costuma estar são).
 *  13. `acaoDeSoltar`: 'unresponsive' NÃO recarrega (pode se recuperar
 *      sozinho).
 *
 * Rode com `npm run test:zelador-memoria`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'zelador-memoria-'))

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

const { MEMORIA_AVISO_MB, MEMORIA_SOLTAR_MB, decidirPorMemoria, acaoDeSoltar } = await import(
  pathToFileURL(bundlar('src/main/zeladorMemoria.ts', 'zelador-memoria')).href
)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

console.log('\n1. decidirPorMemoria: null nunca decide nada')
ok(decidirPorMemoria(null) === 'nada', 'memoriaMB null -> nada (métrica ausente, não decide)')

console.log('\n2. Abaixo de MEMORIA_AVISO_MB -> nada')
ok(decidirPorMemoria(0) === 'nada', '0 MB -> nada')
ok(decidirPorMemoria(978) === 'nada', '978 MB (a primeira amostra do incidente) -> nada')
ok(decidirPorMemoria(MEMORIA_AVISO_MB - 1) === 'nada', `${MEMORIA_AVISO_MB - 1} MB (1 abaixo do limiar) -> nada`)

console.log('\n3. Exatamente em MEMORIA_AVISO_MB -> avisar (limiar inclusivo)')
ok(decidirPorMemoria(MEMORIA_AVISO_MB) === 'avisar', `${MEMORIA_AVISO_MB} MB -> avisar`)

console.log('\n4. Entre os dois limiares -> avisar')
ok(
  decidirPorMemoria(Math.round((MEMORIA_AVISO_MB + MEMORIA_SOLTAR_MB) / 2)) === 'avisar',
  'o meio do caminho entre os dois limiares -> avisar'
)
ok(decidirPorMemoria(MEMORIA_SOLTAR_MB - 1) === 'avisar', `${MEMORIA_SOLTAR_MB - 1} MB (1 abaixo do limiar de soltar) -> avisar`)

console.log('\n5. Exatamente em MEMORIA_SOLTAR_MB -> soltar (limiar inclusivo)')
ok(decidirPorMemoria(MEMORIA_SOLTAR_MB) === 'soltar', `${MEMORIA_SOLTAR_MB} MB -> soltar`)

console.log('\n6. Acima de MEMORIA_SOLTAR_MB -> soltar')
ok(decidirPorMemoria(MEMORIA_SOLTAR_MB + 1) === 'soltar', `${MEMORIA_SOLTAR_MB + 1} MB -> soltar`)

console.log('\n7. O incidente de verdade (2026-09-11) -> soltar')
ok(decidirPorMemoria(12834) === 'soltar', '12 834 MB (o pico real do incidente) -> soltar, bem acima do limiar')

console.log('\n8. Sanidade dos limiares')
ok(MEMORIA_SOLTAR_MB > MEMORIA_AVISO_MB, 'MEMORIA_SOLTAR_MB > MEMORIA_AVISO_MB')

console.log('\n9-13. acaoDeSoltar: quem recarrega e quem não')
ok(acaoDeSoltar('render-process-gone').recarregar === true, "'render-process-gone' recarrega (o processo já morreu)")
ok(acaoDeSoltar('atalho').recarregar === true, "'atalho' (Ctrl+Alt+Shift+M) recarrega")
ok(acaoDeSoltar('memoria').recarregar === true, "'memoria' (acima de MEMORIA_SOLTAR_MB) recarrega")
ok(acaoDeSoltar('panico').recarregar === false, "'panico' (Ctrl+Alt+P) NÃO recarrega — o renderer costuma estar são")
ok(acaoDeSoltar('unresponsive').recarregar === false, "'unresponsive' NÃO recarrega — pode se recuperar sozinho")

console.log(`\n${falhas === 0 ? '✓ tudo passou' : `✗ ${falhas} falha(s)`}\n`)
process.exit(falhas === 0 ? 0 : 1)
