// G.14 §7 (docs/G14-REVISAO-DO-FRONTEND.md §7) — a PROVA do vazamento de
// User Timing e da correção: abre a cena 'trabalho' num Electron SEPARADO
// (mesmo padrão de capturar.cjs), abre o palco, força uma fase em curso
// (o relógio começa a contar) e mede `performance.getEntriesByType('measure').length`
// e `performance.memory.usedJSHeapSize` aos 0s e 30s.
//
// Uso:
//   node_modules/electron/dist/electron.exe scripts/captura/medir-memoria.cjs <porta> [--zelador-desligado] [--repouso] [--duracao=MS]
//
// <porta>: onde o bundle (com duble-preload.js injetado) está servido
// (python -m http.server <porta>, ver o cabeçalho de capturar.cjs).
// --zelador-desligado: seta `window.__mikoshiZeladorDesligado = true` logo
// após carregar — mede o vazamento SEM a limpeza (a prova do "antes").
// --repouso: NÃO abre o palco (o fio de 2px, o "consumo em repouso" do
// relatório) — sem isto o script abre o palco e força uma fase em curso.
// --duracao=MS: quanto tempo esperar entre a medida em 0 e a segunda
// (padrão 30000 — o relatório também usa 300000 para os 5 minutos).
const { app, BrowserWindow } = require('electron')
const path = require('path')
const os = require('os')

const porta = process.argv[2] || '47899'
const zeladorDesligado = process.argv.includes('--zelador-desligado')
const repouso = process.argv.includes('--repouso')
const duracaoArg = process.argv.find((a) => a.startsWith('--duracao='))
const duracaoMs = duracaoArg ? Number(duracaoArg.split('=')[1]) : 30_000
// Fora do repo, mesmo espírito de capturar.cjs (userData num diretório à
// parte) — nunca fica para trás em `scripts/captura/`.
app.setPath(
  'userData',
  path.join(
    os.tmpdir(),
    `mikoshi-medir-memoria-${porta}-${zeladorDesligado ? 'off' : 'on'}-${repouso ? 'repouso' : 'palco'}`
  )
)

const dormir = (ms) => new Promise((r) => setTimeout(r, ms))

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

async function medir(win) {
  return win.webContents.executeJavaScript(`({
    measures: performance.getEntriesByType('measure').length,
    marks: performance.getEntriesByType('mark').length,
    heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1024 / 1024) : null
  })`)
}

app.whenReady().then(async () => {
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
    if (nivel === 'error' || nivel === 3) console.log('[renderer:erro]', (e.message ?? '').slice(0, 300))
  })
  win.webContents.on('render-process-gone', (_e, d) => console.log('[renderer:caiu]', d.reason))

  await win.loadURL(`http://127.0.0.1:${porta}/index.html?cena=trabalho`)
  await dormir(3500) // o roteiro do stub termina em ~2s

  if (zeladorDesligado) {
    await win.webContents.executeJavaScript('window.__mikoshiZeladorDesligado = true')
    console.log('zelador desligado para esta medição')
  }

  if (!repouso) {
    // Abre o palco e força uma fase em curso — é o relógio (useRelogioDeFase,
    // agora só dentro de FaixaAoVivoView) que faz o cabeçalho re-renderizar a
    // cada segundo; sem uma fase em curso não há tick nenhum para medir.
    await mover(win, 960, 5)
    await mover(win, 960, 1)
    await dormir(900)
    const abrir = await rectPorTexto(win, 'abrir a Mikoshi')
    if (!abrir) {
      console.log('ERRO: não achou "abrir a Mikoshi" — a cena não carregou certo')
      app.quit()
      return
    }
    await clicar(win, abrir.x + abrir.w / 2, abrir.y + abrir.h / 2)
    await dormir(1200)
    await win.webContents.executeJavaScript(
      'window.__mikoshiForcarFaseEmCurso && window.__mikoshiForcarFaseEmCurso()'
    )
    await dormir(1300)
  }

  const t0 = await medir(win)
  console.log(`t=0s  measures=${t0.measures} marks=${t0.marks} heapMB=${t0.heapMB}`)

  await dormir(duracaoMs)

  const t1 = await medir(win)
  console.log(`t=${Math.round(duracaoMs / 1000)}s measures=${t1.measures} marks=${t1.marks} heapMB=${t1.heapMB}`)

  console.log(
    `RESULTADO porta=${porta} repouso=${repouso} zeladorDesligado=${zeladorDesligado} duracaoMs=${duracaoMs} measures0=${t0.measures} measuresFim=${t1.measures} heap0=${t0.heapMB} heapFim=${t1.heapMB}`
  )
  app.quit()
})
