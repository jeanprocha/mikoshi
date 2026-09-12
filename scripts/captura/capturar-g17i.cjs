// G.17 §I (docs/G17-DECISOES-NA-CONVERSA.md §I) — captura dedicada do pin
// "N mapeadas", separada de `capturar.cjs` (compartilhado, cena 'trabalho'
// padrão sem o parâmetro `?mapeadas=1` — ver o comentário em
// `duble-preload.js`) pelo mesmo motivo de `capturar-g17.cjs` (G.17 §C/§G):
// não disputar o mesmo arquivo nem depender do roteiro de outro agente.
//
// Uso:
//   1. npx electron-vite build
//   2. copiar out/renderer/* para uma pasta de preview, injetar
//      <script src="./duble-preload.js"></script> ANTES do <script type=module>
//      do index.html, e servir a pasta em http://127.0.0.1:47899
//   3. node_modules/electron/dist/electron.exe scripts/captura/capturar-g17i.cjs <pasta-de-saida>
// Gera: trabalho-atividades.png (o pin "1 mapeada" na linha do laboratorio,
// e a linha de cabeçalho "dkt · 4 mapeadas" sem atividade em andamento).
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')

const saida = process.argv[2] || __dirname
app.setPath('userData', path.join(saida, 'userData-captura-g17i'))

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
async function rectPorTexto(win, texto) {
  return win.webContents.executeJavaScript(
    `(()=>{const t=${JSON.stringify(texto)};const e=[...document.querySelectorAll('button,span,div,p')].find(n=>n.children.length===0&&n.textContent.trim()===t);if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`
  )
}
async function textoDaPagina(win, seletor) {
  return win.webContents.executeJavaScript(
    `[...document.querySelectorAll(${JSON.stringify(seletor)})].map(e=>e.textContent.trim())`
  )
}

async function novaJanela() {
  const win = new BrowserWindow({
    width: 1920,
    height: 1080,
    show: false,
    frame: false,
    webPreferences: { offscreen: true, backgroundThrottling: false }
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

async function abrirPalco(win) {
  await mover(win, 960, 5)
  await mover(win, 960, 1)
  await dormir(900)
  const abrir = await rectPorTexto(win, 'abrir a Mikoshi')
  if (!abrir) {
    console.log('[g17i] "abrir a Mikoshi" não achado — a vitrine não abriu')
    return false
  }
  win.webContents.sendInputEvent({ type: 'mouseDown', x: abrir.x + abrir.w / 2, y: abrir.y + abrir.h / 2, button: 'left', clickCount: 1 })
  await dormir(40)
  win.webContents.sendInputEvent({ type: 'mouseUp', x: abrir.x + abrir.w / 2, y: abrir.y + abrir.h / 2, button: 'left', clickCount: 1 })
  await dormir(1200)
  return true
}

app.whenReady().then(async () => {
  const win = await novaJanela()

  // `?mapeadas=1`: laboratorio continua rodando fase (o pin "1 mapeada" fica
  // ao lado da linha dela); dkt sai da lista de "ao vivo" — as 4 pastas dela
  // são todas `registrada` na VPS de verdade hoje (conferido por SSH,
  // 2026-09-12) — e vira a linha de cabeçalho "dkt · 4 mapeadas", sem LED.
  await win.loadURL('http://127.0.0.1:47899/index.html?cena=trabalho&mapeadas=1')
  await dormir(3500)
  if (await abrirPalco(win)) {
    await dormir(500)
    const pin = await rectPorTexto(win, '1 mapeada')
    console.log('g17i:pin-laboratorio', pin)
    const linhaDkt = await textoDaPagina(win, '.ilha-atividades-linha-mapeada')
    console.log('g17i:linha-dkt-cabecalho', linhaDkt)
    await foto(win, 'trabalho-atividades')
  } else {
    console.log('[g17i] palco não abriu — sem foto')
  }

  app.quit()
})
