// Spike de viabilidade do HUD: janela transparente, sempre no topo,
// clique atravessando, shader WebGL a 60fps, e — o ponto que mais importa
// para a Mikoshi — invisível na captura de tela (ela tira screenshot para
// "ver a tela"; o HUD não pode aparecer na própria visão dela).
//
// Sai sozinho depois de medir. Não depende de nada do app real.
const { app, BrowserWindow, desktopCapturer, ipcMain, screen } = require('electron')
const { writeFileSync } = require('fs')
const { join } = require('path')

const SAIDA = __dirname
const resultado = { etapas: [] }
let fpsReportado = null

ipcMain.on('fps', (_e, fps) => {
  fpsReportado = fps
})

const dormir = (ms) => new Promise((r) => setTimeout(r, ms))

async function capturar(nome) {
  const { size, scaleFactor } = screen.getPrimaryDisplay()
  const fontes = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: Math.round(size.width * scaleFactor), height: Math.round(size.height * scaleFactor) }
  })
  const png = fontes[0].thumbnail.toPNG()
  const caminho = join(SAIDA, nome)
  writeFileSync(caminho, png)
  return { caminho, bytes: png.length, tamanho: fontes[0].thumbnail.getSize() }
}

function metricas(rotulo) {
  const m = app.getAppMetrics().map((p) => ({
    tipo: p.type,
    cpuPct: Number(p.cpu.percentCPUUsage.toFixed(1)),
    memMB: p.memory ? Math.round(p.memory.workingSetSize / 1024) : null
  }))
  resultado.etapas.push({ rotulo, processos: m })
}

app.whenReady().then(async () => {
  const { workArea } = screen.getPrimaryDisplay()
  const L = 420
  const win = new BrowserWindow({
    width: L,
    height: L,
    x: workArea.x + workArea.width - L - 24,
    y: workArea.y + 24,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    resizable: false,
    show: false,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  })
  // Acima da barra de tarefas: níveis a partir de 'pop-up-menu' ficam acima dela no Windows.
  win.setAlwaysOnTop(true, 'screen-saver')
  // Clique atravessa; `forward` mantém mousemove chegando (para hover no orb, depois).
  win.setIgnoreMouseEvents(true, { forward: true })
  resultado.janela = { x: win.getBounds().x, y: win.getBounds().y, largura: L, altura: L }

  await win.loadFile(join(__dirname, 'index.html'))
  win.showInactive()

  // aquece: 3 s renderizando antes de medir
  await dormir(3000)
  metricas('renderizando 60fps, sem protecao')
  resultado.capturaSemProtecao = await capturar('captura-sem-protecao.png')

  win.setContentProtection(true)
  await dormir(1500)
  resultado.capturaComProtecao = await capturar('captura-com-protecao.png')
  metricas('com protecao de captura')

  // mais 3 s para o fps estabilizar e o renderer reportar
  await dormir(3000)
  resultado.fps = fpsReportado
  metricas('final')

  writeFileSync(join(SAIDA, 'resultado.json'), JSON.stringify(resultado, null, 2))
  app.quit()
})
