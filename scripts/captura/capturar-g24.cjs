// G.24 §3.B (docs/G24-ANALISE-DE-USO-E-UX.md) — captura dedicada do modo
// relance da vitrine: decisão pendente + última fala + atividade com custo
// na mesma foto, provando a ordem pendências → decisão → o agora → última
// fala → atividade → cabine → botão. Mesmo molde de `capturar-g20.cjs`
// (arquivo próprio, para não disputar roteiro/cena com outro agente) — usa
// a cena isolada `?cena=vitrine-relance` que este agente acrescentou a
// `duble-preload.js`.
//
// Uso:
//   1. npx electron-vite build
//   2. copiar out/renderer/* para uma pasta de preview, injetar
//      <script src="./duble-preload.js"></script> ANTES do <script type=module>
//      do index.html, e servir a pasta em http://127.0.0.1:47899
//   3. node_modules/electron/dist/electron.exe scripts/captura/capturar-g24.cjs <pasta-de-saida>
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')

const saida = path.resolve(process.argv[2] || __dirname)
app.setPath('userData', path.join(saida, 'userData-captura-g24'))

const dormir = (ms) => new Promise((r) => setTimeout(r, ms))

async function foto(win, nome) {
  const img = await win.webContents.capturePage()
  fs.writeFileSync(path.join(saida, `${nome}.png`), img.toPNG())
  console.log('foto', nome)
}
async function mover(win, x, y) {
  win.webContents.sendInputEvent({ type: 'mouseMove', x, y })
  await dormir(80)
}

async function novaJanela(partition) {
  const win = new BrowserWindow({
    width: 1920,
    height: 1080,
    show: false,
    frame: false,
    webPreferences: { offscreen: true, backgroundThrottling: false, partition }
  })
  win.webContents.setFrameRate(30)
  win.webContents.on('console-message', (e) => {
    const nivel = e.level ?? e
    if (nivel === 'error' || nivel === 3)
      console.log('[renderer:erro]', (e.message ?? '').slice(0, 300))
  })
  win.webContents.on('render-process-gone', (_e, d) => console.log('[renderer:caiu]', d.reason))
  return win
}

// Hover no fio: a zona é 320×2 no topo central (mesmo achador das outras
// capturas da vitrine, `capturar.cjs`/`capturar-g18.cjs`/`capturar-g20.cjs`).
async function abrirVitrine(win) {
  await mover(win, 960, 5)
  await mover(win, 960, 1)
  await dormir(900)
}

app.whenReady().then(async () => {
  const win = await novaJanela('g24-vitrine-relance')
  await win.loadURL('http://127.0.0.1:47899/index.html?cena=vitrine-relance')
  await dormir(800)
  await abrirVitrine(win)
  await foto(win, 'g24-vitrine-relance')
  app.quit()
})
