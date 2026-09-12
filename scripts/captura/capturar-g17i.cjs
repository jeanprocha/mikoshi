// G.17 §I / J.5 (docs/G17-DECISOES-NA-CONVERSA.md §I, §J.5) — captura
// dedicada do pin "N mapeadas", separada de `capturar.cjs` (compartilhado,
// cena 'trabalho' padrão sem o parâmetro `?mapeadas=1` — ver o comentário em
// `duble-preload.js`) pelo mesmo motivo de `capturar-g17.cjs` (G.17 §C/§G):
// não disputar o mesmo arquivo nem depender do roteiro de outro agente.
//
// J.5 tirou a linha de cabeçalho "<projeto> · N mapeadas" (sem LED) que
// existia para projeto SEM atividade viva — o card FASES volta a só existir
// com `atividades.length > 0`. Esta captura prova as duas pontas: (1) o pin
// continua na linha de quem está ao vivo; (2) sem nenhuma atividade viva,
// mesmo com `mapeadas` preenchido, o card FASES não aparece.
//
// Uso:
//   1. npx electron-vite build
//   2. copiar out/renderer/* para uma pasta de preview, injetar
//      <script src="./duble-preload.js"></script> ANTES do <script type=module>
//      do index.html, e servir a pasta em http://127.0.0.1:47899
//   3. node_modules/electron/dist/electron.exe scripts/captura/capturar-g17i.cjs <pasta-de-saida>
// Gera: trabalho-atividades.png (o pin "1 mapeada" na linha do laboratorio)
// e vazia-sem-card-fases.png (lista vazia + mapeadas com dkt:4 — sem card).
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
async function existeSeletor(win, seletor) {
  return win.webContents.executeJavaScript(`!!document.querySelector(${JSON.stringify(seletor)})`)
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
  // Cena 1 — `cena=trabalho&mapeadas=1`: laboratorio continua rodando fase
  // (o pin "1 mapeada" fica ao lado da linha dela); dkt sai da lista de "ao
  // vivo" (as 4 pastas dela são todas `registrada` na VPS de verdade,
  // conferido por SSH em 2026-09-12) e entra só em `mapeadas` — desde J.5,
  // isso não desenha nada para ela.
  const win1 = await novaJanela()
  await win1.loadURL('http://127.0.0.1:47899/index.html?cena=trabalho&mapeadas=1')
  await dormir(3500)
  if (await abrirPalco(win1)) {
    await dormir(500)
    const pin = await rectPorTexto(win1, '1 mapeada')
    console.log('g17i:pin-laboratorio', pin)
    await foto(win1, 'trabalho-atividades')
  } else {
    console.log('[g17i] palco não abriu (cena trabalho) — sem foto')
  }

  // Cena 2 — `cena=vazia&mapeadas=1`: nenhuma atividade viva (`lista: []`),
  // mas `mapeadas` preenchido (`{laboratorio:1, dkt:4}`) — o cenário que J.5
  // corrigiu. Prova esperada: o card FASES (`.ilha-atividades`) não existe.
  const win2 = await novaJanela()
  await win2.loadURL('http://127.0.0.1:47899/index.html?cena=vazia&mapeadas=1')
  await dormir(3500)
  if (await abrirPalco(win2)) {
    await dormir(500)
    const temCardFases = await existeSeletor(win2, '.ilha-atividades')
    console.log('g17i:card-fases-existe (esperado false)', temCardFases)
    await foto(win2, 'vazia-sem-card-fases')
  } else {
    console.log('[g17i] palco não abriu (cena vazia) — sem foto')
  }

  app.quit()
})
