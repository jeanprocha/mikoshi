// G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md) — captura dedicada da dock
// lateral de atividade, separada de `capturar.cjs` (compartilhado) pelo
// mesmo motivo de `capturar-g17i.cjs`: não disputar o mesmo arquivo nem
// depender do roteiro de outro agente.
//
// Cenas:
//  1. vazia-recolhida — sem contexto, trilho de 44px.
//  2. vazia-expandida — sem contexto, cabeçalho "sem atividade" + a dica.
//  3. viva-linha-do-tempo — o card FASES selecionado (laboratorio), aba
//     LINHA DO TEMPO (a fonte 1 do §1.2).
//  4. seletor-filtro-dia — o seletor de backlog aberto, filtro de dia
//     aplicado (pedido do Jean: "filtrar por projeto e também por dia").
//  5. backlog-documentos — uma atividade do backlog escolhida (a fonte 2),
//     cabeçalho "concluída", aba DOCUMENTOS.
//
// Uso:
//   1. npx electron-vite build
//   2. copiar out/renderer/* para uma pasta de preview, injetar
//      <script src="./duble-preload.js"></script> ANTES do <script type=module>
//      do index.html, e servir a pasta em http://127.0.0.1:47899
//   3. node_modules/electron/dist/electron.exe scripts/captura/capturar-g18.cjs <pasta-de-saida>
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')

// `path.resolve` (não só `path.join`): `app.setPath` do Electron exige
// caminho ABSOLUTO — um `<pasta-de-saida>` relativo (ex.: `captura-out`)
// batia nisso e o app morria antes de `whenReady` (achado rodando esta
// captura pela primeira vez).
const saida = path.resolve(process.argv[2] || __dirname)
app.setPath('userData', path.join(saida, 'userData-captura-g18'))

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
async function rectPorTexto(win, texto) {
  return win.webContents.executeJavaScript(
    `(()=>{const t=${JSON.stringify(texto)};const e=[...document.querySelectorAll('button,span,div,p')].find(n=>n.children.length===0&&n.textContent.trim()===t);if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`
  )
}
async function rectPorTitle(win, title) {
  return win.webContents.executeJavaScript(
    `(()=>{const e=document.querySelector('[title=' + JSON.stringify(${JSON.stringify(title)}) + ']');if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`
  )
}
async function clicarNoTexto(win, texto, rotulo) {
  const r = await rectPorTexto(win, texto)
  if (!r) {
    console.log(`[g18] texto não achado: ${rotulo ?? texto}`)
    return false
  }
  await clicar(win, r.x + r.w / 2, r.y + r.h / 2)
  return true
}
async function clicarNoTitle(win, title, rotulo) {
  const r = await rectPorTitle(win, title)
  if (!r) {
    console.log(`[g18] title não achado: ${rotulo ?? title}`)
    return false
  }
  await clicar(win, r.x + r.w / 2, r.y + r.h / 2)
  return true
}

async function novaJanela(partition) {
  const win = new BrowserWindow({
    width: 1920,
    height: 1080,
    show: false,
    frame: false,
    // `partition` (achado nesta rodada): duas `BrowserWindow` do MESMO
    // processo Electron, sem partição própria, compartilham `localStorage`
    // (mesma sessão padrão) — a janela da cena 2 nascia com a dock já
    // recolhida por causa do clique em "recolher" na janela da cena 1. Uma
    // partição por janela isola `mikoshi.palco.tamanhos` entre as cenas.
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
    console.log('[g18] "abrir a Mikoshi" não achado — a vitrine não abriu')
    return false
  }
  await clicar(win, abrir.x + abrir.w / 2, abrir.y + abrir.h / 2)
  await dormir(1200)
  return true
}

app.whenReady().then(async () => {
  // Cenas 1-2: cena=vazia — nenhuma atividade viva, contexto nasce null.
  const win1 = await novaJanela('g18-vazia')
  await win1.loadURL('http://127.0.0.1:47899/index.html?cena=vazia')
  await dormir(3500)
  if (await abrirPalco(win1)) {
    await dormir(400)
    await foto(win1, 'vazia-expandida')

    if (await clicarNoTitle(win1, 'recolher', 'chave recolher')) {
      await dormir(400)
      await foto(win1, 'vazia-recolhida')
    }
  } else {
    console.log('[g18] palco não abriu (cena vazia) — sem fotos 1/2')
  }

  // Cena 3: cena=trabalho — seleciona "dkt" no card FASES (é a única das
  // duas atividades sintéticas com `slug` no dublê, `SLUG_ATIVIDADE` — sem
  // slug, `selecionarViva` não troca o contexto, G.18 §1.2; "laboratorio"
  // não tem `slug` na fixture de `laboratorioEmCurso()`). A dock vira
  // contexto `viva`, aba LINHA DO TEMPO (o padrão da aba, sem precisar
  // clicar) — 8 eventos sintéticos, a única atividade com linha do tempo
  // rica no dublê.
  const win2 = await novaJanela('g18-trabalho')
  await win2.loadURL('http://127.0.0.1:47899/index.html?cena=trabalho')
  await dormir(3500)
  if (await abrirPalco(win2)) {
    await dormir(400)
    if (await clicarNoTexto(win2, 'dkt', 'linha do card FASES')) {
      await dormir(500)
      await foto(win2, 'viva-linha-do-tempo')
    }

    // Cena 4 — mesma janela: abre o seletor de backlog e aplica o filtro
    // de dia "12/09" (2 dos 5 itens sintéticos são desse dia).
    if (await clicarNoTexto(win2, 'backlog', 'chave backlog do cabeçalho')) {
      await dormir(500)
      if (await clicarNoTexto(win2, '12/09', 'pin de dia 12/09')) {
        await dormir(400)
        await foto(win2, 'seletor-filtro-dia')
      }

      // Cena 5 — escolhe a atividade do backlog datada 12/09 (dkt ·
      // corrigir filtro de status) e abre DOCUMENTOS: cabeçalho vira
      // "concluída", a aba mostra a raiz do backlog.
      if (
        await clicarNoTitle(
          win2,
          'dkt-2026-09-12-corrigir-filtro-de-status',
          'item do backlog (dkt, 12/09)'
        )
      ) {
        await dormir(500)
        if (await clicarNoTexto(win2, 'DOCUMENTOS', 'aba DOCUMENTOS')) {
          await dormir(500)
          await foto(win2, 'backlog-documentos')
        }
      }
    }
  } else {
    console.log('[g18] palco não abriu (cena trabalho) — sem fotos 3/4/5')
  }

  app.quit()
})
