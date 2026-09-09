#!/usr/bin/env node
/**
 * Prepara `out/renderer` para o Capacitor antes de `cap sync`
 * (docs/G9-CABINE.md §4 9.5, "o bolso"). O Capacitor sempre carrega
 * `webDir/index.html` — a mesa é servida como `mesa.html` (o mesmo build
 * que vai para a VPS, ver `src/renderer/mesa.html`) — então este script faz
 * uma CÓPIA (não um link: o Windows não garante symlink sem privilégio
 * elevado) para `index.html`, sem tocar no `mesa.html` original.
 *
 * `out/renderer/index.html` já existe por outro motivo (o palco do
 * Electron) — este script SOBRESCREVE esse arquivo com a mesa. Rodar
 * `npm run build` de novo no repositório principal restaura o `index.html`
 * do palco; rodar `npm run preparar` aqui troca de volta para a mesa. Os
 * dois nunca precisam coexistir: quem usa `out/renderer/index.html` é
 * SEMPRE o electron-vite (o palco) OU o Capacitor (o bolso), nunca os dois
 * ao mesmo tempo na mesma máquina.
 */
import { copyFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const AQUI = dirname(fileURLToPath(import.meta.url))
const OUT_RENDERER = join(AQUI, '..', 'out', 'renderer')
const ORIGEM = join(OUT_RENDERER, 'mesa.html')
const DESTINO = join(OUT_RENDERER, 'index.html')

if (!existsSync(ORIGEM)) {
  console.error(
    `bolso: ${ORIGEM} não existe — rode 'npm run build' no repositório principal antes.`
  )
  process.exit(1)
}

copyFileSync(ORIGEM, DESTINO)
console.log(
  `bolso: ${DESTINO} pronto (cópia de mesa.html) — rode 'npx cap sync android' em seguida.`
)
