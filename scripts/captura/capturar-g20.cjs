// G.20 §1 (docs/G20-AJUSTES-DE-INTERFACE.md §1) — captura dedicada da
// vitrine reduzida, separada de `capturar.cjs`/`capturar-g18.cjs` pelo
// mesmo motivo de sempre: não disputar o roteiro/arquivo de outro agente. O
// roteiro padrão de `duble-preload.js` sempre termina com uma pendência
// presa (turno 3) e um lembrete de 60s — nunca "sem novidades" de verdade —
// então usa as duas cenas dedicadas que este agente acrescentou lá,
// `?cena=vitrine-ociosa` e `?cena=vitrine-atividade`.
//
// Cenas:
//  1. ociosa-sem-novidades — nenhuma ferramenta, pendência, atividade ou
//     quadro da cabine: a vitrine inteira é "sem novidades" + a chave.
//  2. atividade-ferramenta — uma atividade viva (fase em curso) e uma
//     ferramenta rodando: a linha "o agora" com LED+rótulo+ferramenta, e a
//     zona ATIVIDADE sem cabeçalho.
//
// Uso:
//   1. npx electron-vite build
//   2. copiar out/renderer/* para uma pasta de preview, injetar
//      <script src="./duble-preload.js"></script> ANTES do <script type=module>
//      do index.html, e servir a pasta em http://127.0.0.1:47899
//   3. node_modules/electron/dist/electron.exe scripts/captura/capturar-g20.cjs <pasta-de-saida>
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')

const saida = path.resolve(process.argv[2] || __dirname)
app.setPath('userData', path.join(saida, 'userData-captura-g20'))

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
    // Partição própria por janela (achado de `capturar-g18.cjs`): duas
    // `BrowserWindow` sem partição compartilham `localStorage` da sessão
    // padrão do processo Electron — isolar evita qualquer estado vazando
    // de uma cena para a outra.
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
// capturas da vitrine, `capturar.cjs`/`capturar-g18.cjs`).
async function abrirVitrine(win) {
  await mover(win, 960, 5)
  await mover(win, 960, 1)
  await dormir(900)
}

app.whenReady().then(async () => {
  // Cena 1: ociosa — nada de novo, a vitrine inteira encolhe.
  const win1 = await novaJanela('g20-ociosa')
  await win1.loadURL('http://127.0.0.1:47899/index.html?cena=vitrine-ociosa')
  await dormir(800) // o roteiro desta cena só emite session-init — não precisa dos 3,5s de sempre
  await abrirVitrine(win1)
  await foto(win1, 'ociosa-sem-novidades')

  // Cena 2: atividade viva + ferramenta rodando.
  const win2 = await novaJanela('g20-atividade')
  await win2.loadURL('http://127.0.0.1:47899/index.html?cena=vitrine-atividade')
  await dormir(800)
  await abrirVitrine(win2)
  await foto(win2, 'atividade-ferramenta')

  app.quit()
})
