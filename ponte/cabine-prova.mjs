#!/usr/bin/env node
/**
 * PROVA DE VIDA da cabine (docs/G9-CABINE.md, item 9.2, 2026-09-09).
 *
 * Roda NA VPS, à mão, depois de `cabine.sh instalar` + `cabine.sh subir`.
 * Não é chamado por systemd nem por cron: é o daemon da próxima fase que vai
 * abrir e fechar o Chromium de verdade, num `persistent context` que fica
 * vivo entre chamadas de ferramenta. Este script existe só para provar, uma
 * vez, que o desktop virtual (Xvfb + openbox) e o perfil persistente
 * (`~/cabine/perfil`) seguram um Chromium de cabeça de verdade — a mesma
 * combinação que o daemon vai usar depois.
 *
 * `headless: false` de propósito: é o que desenha na tela que o noVNC
 * mostra. Um Chromium headless não precisaria de Xvfb nenhum, e não provaria
 * nada sobre a cabine.
 *
 *   node cabine-prova.mjs
 */
import { chromium } from 'playwright'
import { homedir } from 'node:os'
import { join } from 'node:path'

const DISPLAY_CABINE = process.env.DISPLAY || ':9'
process.env.DISPLAY = DISPLAY_CABINE

const perfilDir = join(homedir(), 'cabine', 'perfil')
const capturaPath = join(homedir(), 'cabine', 'prova.png')

const contexto = await chromium.launchPersistentContext(perfilDir, {
  headless: false,
  viewport: { width: 1600, height: 900 },
  // --disable-gpu: achado ao vivo na VPS (2026-09-09) — sem isto,
  // `page.screenshot()` falha com "Unable to capture screenshot" porque o
  // Xvfb não tem GPU nenhuma para a composição acelerada que o Chromium tenta
  // usar por padrão. Só afeta a captura de tela via CDP; a página em si
  // navega e desenha normal (é por isso que o `pagina.title()` já funcionava
  // antes deste ajuste, e só o `screenshot` quebrava).
  args: ['--disable-gpu']
})

try {
  const pagina = contexto.pages()[0] ?? (await contexto.newPage())
  await pagina.goto('https://example.com', { waitUntil: 'load' })
  const titulo = await pagina.title()
  await pagina.screenshot({ path: capturaPath })
  console.log(`titulo: ${titulo}`)
  console.log(`captura: ${capturaPath}`)
} finally {
  await contexto.close()
}
