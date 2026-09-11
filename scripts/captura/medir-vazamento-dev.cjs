// G.14 §7 (docs/G14-REVISAO-DO-FRONTEND.md §7) — a PROVA do mecanismo do
// incidente, isolada: `dist-teste/ticker.jsx` (um componente que
// re-renderiza a cada 1s, bundlado com o react-dom de DESENVOLVIMENTO via
// esbuild --define, sem depender de `npm run dev`/servidor de Vite nenhum —
// ver dist-teste/bundlar-ticker.mjs) servido em 127.0.0.1:47901. Mede
// `performance.getEntriesByType('measure').length` e
// `performance.memory.usedJSHeapSize` aos 0s e 30s — com e sem o zelador
// (`limparUserTimingAgora`, replicado aqui via `executeJavaScript` a cada
// 5s, mesma cadência de `zeladorUserTiming.ts`).
//
// Uso: node_modules/electron/dist/electron.exe scripts/captura/medir-vazamento-dev.cjs [--zelador]
const { app, BrowserWindow } = require('electron')
const path = require('path')
const os = require('os')

const comZelador = process.argv.includes('--zelador')
// Fora do repo (mesmo espírito de capturar.cjs) — nunca fica para trás em `scripts/captura/`.
app.setPath('userData', path.join(os.tmpdir(), `mikoshi-vazamento-${comZelador ? 'on' : 'off'}`))

const dormir = (ms) => new Promise((r) => setTimeout(r, ms))

async function medir(win) {
  return win.webContents.executeJavaScript(`({
    measures: performance.getEntriesByType('measure').length,
    marks: performance.getEntriesByType('mark').length,
    heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1024 / 1024) : null
  })`)
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 800,
    height: 600,
    show: false,
    webPreferences: { offscreen: true, backgroundThrottling: false }
  })
  win.webContents.on('console-message', (e) => {
    const nivel = e.level ?? e
    if (nivel === 'error' || nivel === 3) console.log('[erro]', (e.message ?? '').slice(0, 300))
  })

  await win.loadURL('http://127.0.0.1:47901/index.html')
  await dormir(500)

  let zeladorId = null
  if (comZelador) {
    // Mesma função que zeladorUserTiming.ts#limparUserTimingAgora — replicada
    // aqui (não importada: é um `setInterval` do LADO DO MAIN sobre a janela
    // de teste, só para não precisar montar um segundo bundle com o zelador
    // dentro). A lógica é idêntica: limpa marks/measures se houver alguma.
    zeladorId = setInterval(() => {
      win.webContents
        .executeJavaScript(
          `(function(){ if (performance.getEntriesByType('measure').length > 0) { performance.clearMarks(); performance.clearMeasures(); } })()`
        )
        .catch(() => {})
    }, 5000)
  }

  const t0 = await medir(win)
  console.log(`t=0s  zelador=${comZelador} measures=${t0.measures} marks=${t0.marks} heapMB=${t0.heapMB}`)

  await dormir(30_000)

  const t30 = await medir(win)
  console.log(`t=30s zelador=${comZelador} measures=${t30.measures} marks=${t30.marks} heapMB=${t30.heapMB}`)

  if (zeladorId) clearInterval(zeladorId)
  console.log(
    `RESULTADO zelador=${comZelador} measures0=${t0.measures} measures30=${t30.measures} heap0=${t0.heapMB} heap30=${t30.heapMB}`
  )
  app.quit()
})
