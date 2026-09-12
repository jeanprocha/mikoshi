// G.20 §2 (docs/G20-AJUSTES-DE-INTERFACE.md §2) — captura dedicada do
// cabeçalho e do rodapé do card MIKOSHI depois do reordenamento dos ícones,
// separada de `capturar-g19.cjs`/`capturar-g20.cjs` pelo mesmo motivo de
// sempre: não disputar o mesmo arquivo nem depender do roteiro de outro
// agente (território deste agente: `App.tsx`, `Icones.tsx` (só
// `IconeAjustes`), `DESIGN.md` (só "Dock do Chat"/"Buttons (Chaves)"),
// `scripts/captura/**` — nome com `b` para não colidir com o `capturar-g20.cjs`
// de outro agente, que mexe na Vitrine).
//
// Cenas (uma janela só, `cena=vazia` — sem atividade viva, card MIKOSHI
// aberto):
//  1. g20b-completa — a janela inteira, para contexto.
//  2. g20b-cabecalho-direita — zoom (crop, `capturePage(rect)`) no canto
//     direito do cabeçalho: +/conversas/avisos/vps/terminal/configuração
//     e o "fechar" com borda, depois do vão maior.
//  3. g20b-rodape-esquerda — zoom no canto esquerdo do rodapé: o medidor,
//     o microfone (novo aqui) e o clipe de anexar.
//
// Uso:
//   1. npx electron-vite build
//   2. copiar out/renderer/* para uma pasta de preview, injetar
//      <script src="./duble-preload.js"></script> ANTES do <script type=module>
//      do index.html, e servir a pasta em http://127.0.0.1:47898
//   3. node_modules/electron/dist/electron.exe scripts/captura/capturar-g20b.cjs <pasta-de-saida>
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')

// `path.resolve` (achado da G.18): `app.setPath` exige caminho ABSOLUTO.
const saida = path.resolve(process.argv[2] || __dirname)
app.setPath('userData', path.join(saida, 'userData-captura-g20b'))

const dormir = (ms) => new Promise((r) => setTimeout(r, ms))

async function foto(win, nome, rect) {
  const img = await win.webContents.capturePage(rect)
  fs.writeFileSync(path.join(saida, `${nome}.png`), img.toPNG())
  console.log('foto', nome, rect ?? '(completa)')
}
async function mover(win, x, y) {
  win.webContents.sendInputEvent({ type: 'mouseMove', x, y })
  await dormir(80)
}
async function clicar(win, x, y) {
  await mover(win, x, y)
  win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
  await dormir(40)
  win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
  await dormir(500)
}
async function rectPorTexto(win, texto) {
  return win.webContents.executeJavaScript(
    `(()=>{const t=${JSON.stringify(texto)};const e=[...document.querySelectorAll('button,span,div,p')].find(n=>n.children.length===0&&n.textContent.trim()===t);if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`
  )
}
async function rectPorSeletor(win, seletor) {
  return win.webContents.executeJavaScript(
    `(()=>{const e=document.querySelector(${JSON.stringify(seletor)});if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`
  )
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

async function abrirPalco(win) {
  await mover(win, 960, 5)
  await mover(win, 960, 1)
  await dormir(900)
  const abrir = await rectPorTexto(win, 'abrir a Mikoshi')
  if (!abrir) {
    console.log('[g20b] "abrir a Mikoshi" não achado — a vitrine não abriu')
    return false
  }
  await clicar(win, abrir.x + abrir.w / 2, abrir.y + abrir.h / 2)
  await dormir(1200)
  return true
}

// Um retângulo (DOMRect em CSS px) para `capturePage`, arredondado e com
// uma margem de sobra em volta — `capturePage` exige inteiros.
function retanguloComMargem(r, margem = 12) {
  return {
    x: Math.max(0, Math.round(r.x - margem)),
    y: Math.max(0, Math.round(r.y - margem)),
    width: Math.round(r.w + margem * 2),
    height: Math.round(r.h + margem * 2)
  }
}

app.whenReady().then(async () => {
  const win = await novaJanela('g20b-vazia')
  await win.loadURL('http://127.0.0.1:47898/index.html?cena=vazia')
  await dormir(3500)
  if (!(await abrirPalco(win))) {
    console.log('[g20b] palco não abriu — nenhuma foto')
    app.quit()
    return
  }
  await dormir(400)

  // Cena 1: a janela inteira, para contexto.
  await foto(win, 'g20b-completa')

  // Cena 2: zoom no canto direito do cabeçalho — da aba `conversas` (mais à
  // esquerda que ainda cabe no crop) até o `fechar`, incluindo o vão maior
  // entre a engrenagem e o X.
  const cabecalho = await rectPorSeletor(win, 'header')
  const fechar = await rectPorSeletor(win, 'button[title="Fechar a Mikoshi (Esc)"]')
  if (cabecalho && fechar) {
    const largura = 340
    const rect = {
      x: Math.max(0, Math.round(fechar.x + fechar.w - largura)),
      y: Math.max(0, Math.round(cabecalho.y - 6)),
      width: largura + 20,
      height: Math.round(cabecalho.h + 12)
    }
    await foto(win, 'g20b-cabecalho-direita', rect)
  } else {
    console.log('[g20b] cabeçalho ou botão fechar não achado — sem foto 2')
  }

  // Cena 3: zoom no canto esquerdo do rodapé — o medidor, o microfone (novo
  // aqui) e o clipe de anexar.
  const anexar = await rectPorSeletor(win, 'button[title="anexar"]')
  if (anexar) {
    const rect = retanguloComMargem(
      { x: anexar.x - 160, y: anexar.y, w: anexar.w + 160, h: anexar.h },
      16
    )
    await foto(win, 'g20b-rodape-esquerda', rect)
  } else {
    console.log('[g20b] botão "anexar" não achado — sem foto 3')
  }

  // Cenas 4 e 5: crops BEM apertados (sem mexer em zoom de página — isso
  // reflui o layout e muda as posições) na engrenagem+fechar e no
  // microfone+clipe, para julgar o traço de perto sem depender de upscale.
  const config = await rectPorSeletor(win, 'button[title="configuração"]')
  if (config && fechar) {
    const rect = retanguloComMargem(
      { x: config.x, y: config.y, w: fechar.x + fechar.w - config.x, h: config.h },
      10
    )
    await foto(win, 'g20b-engrenagem-fechar', rect)
  }
  const microfone = await rectPorSeletor(win, 'button[title="Falar — push-to-talk (Ctrl+Espaço)"]')
  if (microfone && anexar) {
    const rect = retanguloComMargem(
      { x: microfone.x, y: microfone.y, w: anexar.x + anexar.w - microfone.x, h: anexar.h },
      10
    )
    await foto(win, 'g20b-microfone-clipe', rect)
  } else {
    console.log('[g20b] microfone ou anexar não achado — sem foto do rodapé apertada')
  }

  app.quit()
})
