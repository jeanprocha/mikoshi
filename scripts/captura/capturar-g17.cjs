// G.17 §C/§G (docs/G17-DECISOES-NA-CONVERSA.md) — capturas dedicadas do
// Agente C, separadas de `capturar.cjs` (compartilhado, em fluxo ativo com
// os outros agentes desta rodada) para não disputar o mesmo arquivo nem
// depender do roteiro deles terminando primeiro. Mesmo padrão de Electron
// offscreen + HTTP local (ver o cabeçalho de `capturar.cjs`).
//
// Uso:
//   1. npx electron-vite build
//   2. copiar out/renderer/* para uma pasta de preview, injetar
//      <script src="./duble-preload.js"></script> ANTES do <script type=module>
//      do index.html, e servir a pasta em http://127.0.0.1:47899
//   3. node_modules/electron/dist/electron.exe scripts/captura/capturar-g17.cjs <pasta-de-saida>
// Gera: trabalho-plano-versoes.png, trabalho-trilha-3.png,
//       trabalho-trilha-8.png, trabalho-trilha-12.png.
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')

const saida = process.argv[2] || __dirname
app.setPath('userData', path.join(saida, 'userData-captura-g17'))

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
async function clicar(win, x, y) {
  await mover(win, x, y)
  win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
  await dormir(40)
  win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
  await dormir(500)
}
async function rectPorTitle(win, title) {
  return win.webContents.executeJavaScript(
    `(()=>{const e=document.querySelector('[title=' + JSON.stringify(${JSON.stringify(title)}) + ']');if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`
  )
}
async function rectPorTexto(win, texto) {
  return win.webContents.executeJavaScript(
    `(()=>{const t=${JSON.stringify(texto)};const e=[...document.querySelectorAll('button,span,div,p')].find(n=>n.children.length===0&&n.textContent.trim()===t);if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`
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

// Abre o palco (hover no fio + clique em "abrir a Mikoshi") — mesmo gesto
// de `capturar.cjs`.
async function abrirPalco(win) {
  await mover(win, 960, 5)
  await mover(win, 960, 1)
  await dormir(900)
  const abrir = await rectPorTexto(win, 'abrir a Mikoshi')
  if (!abrir) {
    console.log('[g17] "abrir a Mikoshi" não achado — a vitrine não abriu')
    return false
  }
  await clicar(win, abrir.x + abrir.w / 2, abrir.y + abrir.h / 2)
  await dormir(1200)
  return true
}

app.whenReady().then(async () => {
  // Uma janela só, reaproveitada com `loadURL` entre cenas — duas
  // `BrowserWindow` offscreen em sequência (criar/destruir) derrubou o
  // segundo carregamento com `ERR_FAILED` numa corrida entre o `destroy()`
  // e o próximo `loadURL` (achado nesta rodada); `loadURL` de novo na MESMA
  // janela é o mesmo truque que `capturar.cjs` já usa para a cena
  // "redimensionado".
  const win = await novaJanela()

  // --- G.17 §C: trabalho-plano-versoes.png ---------------------------
  // Seleciona 'dkt' (no gate do plano) e clica no ponto PLANO piscando —
  // abre o PLAN.md numa aba de documento. O PLAN.md sintético do dublê
  // (`duble-preload.js`) agora carrega 4 cabeçalhos datados (v1, revisão,
  // aprovado, +fase) só para esta foto provar o seletor de versões
  // (`DocMarkdown.tsx`) com mais de uma chave.
  {
    await win.loadURL('http://127.0.0.1:47899/index.html?cena=trabalho')
    await dormir(3500)
    if (await abrirPalco(win)) {
      const linhaDkt = await rectPorTexto(win, 'dkt')
      console.log('g17:dkt', linhaDkt)
      if (linhaDkt) {
        await clicar(win, linhaDkt.x + linhaDkt.w / 2, linhaDkt.y + linhaDkt.h / 2)
        await dormir(400)
        const teclaPlano = await rectPorTitle(win, 'esperando o seu ok — abrir o plano')
        console.log('g17:plano:tecla', teclaPlano)
        if (teclaPlano) {
          await clicar(win, teclaPlano.x + teclaPlano.w / 2, teclaPlano.y + teclaPlano.h / 2)
          await dormir(700)
          await foto(win, 'trabalho-plano-versoes')

          // Bônus: clica na chave "revisão" para provar que o seletor
          // troca de fato a fatia mostrada (não só o padrão "atual").
          const chaveRevisao = await rectPorTexto(win, 'revisão 00:44')
          console.log('g17:plano:versao-revisao', chaveRevisao)
          if (chaveRevisao) {
            await clicar(win, chaveRevisao.x + chaveRevisao.w / 2, chaveRevisao.y + chaveRevisao.h / 2)
            await dormir(300)
            await foto(win, 'trabalho-plano-versoes-revisao')
          }
        } else {
          console.log('g17:plano:tecla NÃO achada — foto de versões pulada')
        }
      }
    }
  }

  // --- G.17 §G: trabalho-trilha-{3,8,12}.png --------------------------
  // `?trilha=N` acrescenta UMA atividade sintética de N fases
  // ('trilha-teste', `duble-preload.js`) — seleciona a linha dela e
  // fotografa a trilha expandida. Mesma janela, recarregada a cada N — o
  // dublê reconstrói toda a árvore do zero a cada `loadURL`, então não há
  // estado de uma rodada vazando para a próxima.
  for (const n of [3, 8, 12]) {
    await win.loadURL(`http://127.0.0.1:47899/index.html?cena=trabalho&trilha=${n}`)
    await dormir(3500)
    if (await abrirPalco(win)) {
      const linha = await rectPorTexto(win, 'trilha-teste')
      console.log(`g17:trilha-${n}:linha`, linha)
      if (linha) {
        await clicar(win, linha.x + linha.w / 2, linha.y + linha.h / 2)
        await dormir(500)
        await foto(win, `trabalho-trilha-${n}`)
      } else {
        console.log(`g17:trilha-${n}: linha "trilha-teste" não achada`)
      }
    }
  }

  win.destroy()
  app.quit()
})
