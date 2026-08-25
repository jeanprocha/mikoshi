import { app, BrowserWindow, ipcMain, screen } from 'electron'
import type { AuditLog } from './logger'

const INTERVALO_METRICAS_MS = 10_000
/** Tolerância de saída — sem isto, um pixel de folga já fecha o dropdown. */
const ZONA_ATIVA = { largura: 420, altura: 220 }

/**
 * SPIKE descartável da etapa 7.7.1 (docs/G7.7-OVERLAY.md) — não é a
 * implementação final, é só para medir com dado antes de decidir: RAM/GPU de
 * uma janela transparente cobrindo a tela toda, clique-através funcionando
 * sobre outro app, hover-zone via `forward`, e content protection. Ligado só
 * com MIKOSHI_SPIKE_OVERLAY=1 — nunca entra no boot normal.
 *
 * Deliberadamente fora do padrão de preload/contextBridge do resto do app
 * (nodeIntegration direto): é uma página HTML inline, fixa, sem conteúdo
 * externo — não há superfície de ataque a proteger, e criar entradas novas
 * no electron.vite.config para algo descartável seria trabalho jogado fora.
 */
export class OverlaySpikeService {
  private win: BrowserWindow | null = null
  private timerMetricas: NodeJS.Timeout | null = null

  constructor(private log: AuditLog) {}

  criar(): void {
    const area = screen.getPrimaryDisplay().bounds

    this.win = new BrowserWindow({
      x: area.x,
      y: area.y,
      width: area.width,
      height: area.height,
      transparent: true,
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      focusable: false,
      hasShadow: false,
      resizable: false,
      movable: false,
      show: false,
      webPreferences: {
        nodeIntegration: true,
        contextIsolation: false,
        backgroundThrottling: false,
        sandbox: false
      }
    })

    this.win.setAlwaysOnTop(true, 'screen-saver')
    this.win.setIgnoreMouseEvents(true, { forward: true })
    this.win.setContentProtection(true)
    this.win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

    void this.win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(HTML)}`)

    this.win.once('ready-to-show', () => {
      this.win?.showInactive()
      this.win?.setContentProtection(true)
    })

    this.win.webContents.on('console-message', (evt) => {
      if (evt.level === 'error' || evt.level === 'warning') {
        this.log.write('spike-overlay-console', { level: evt.level, message: evt.message })
      }
    })

    ipcMain.on('spike:hover', (_e, ativo: boolean) => {
      this.win?.setIgnoreMouseEvents(!ativo, { forward: true })
    })

    this.timerMetricas = setInterval(() => this.registrarMetricas(), INTERVALO_METRICAS_MS)
    this.registrarMetricas()

    this.log.write('spike-overlay-criado', {
      display: area,
      zonaAtiva: ZONA_ATIVA,
      aviso: 'mova o mouse ao topo central da tela — o resto do PC deve continuar clicável normalmente'
    })
  }

  /** Mesmo espírito do HudService: número real no log, não impressão. */
  private registrarMetricas(): void {
    if (!this.win) return
    const pid = this.win.webContents.getOSProcessId()
    const proc = app.getAppMetrics().find((p) => p.pid === pid)
    if (!proc) return
    this.log.write('spike-overlay-desempenho', {
      cpuPct: Number(proc.cpu.percentCPUUsage.toFixed(1)),
      memoriaMB: proc.memory ? Math.round(proc.memory.workingSetSize / 1024) : null,
      nota: 'GPU% não sai da API do Electron — conferir na aba Detalhes do Gerenciador de Tarefas, processo Electron/Mikoshi deste pid'
    })
  }

  destruir(): void {
    if (this.timerMetricas) clearInterval(this.timerMetricas)
    ipcMain.removeAllListeners('spike:hover')
    this.win?.destroy()
    this.win = null
  }
}

const HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; background: transparent; overflow: hidden; width: 100%; height: 100%; }
  * { box-sizing: border-box; }
  #gatilho {
    position: fixed; top: 0; left: 50%; transform: translateX(-50%);
    width: 320px; height: 10px; background: rgba(79, 227, 208, 0.35);
    border-radius: 0 0 8px 8px; transition: background 120ms ease;
  }
  #gatilho.ativo { background: rgba(79, 227, 208, 0.9); height: 14px; }
  #dropdown {
    position: fixed; top: 0; left: 50%; transform: translateX(-50%);
    width: 420px; min-height: 200px; margin-top: 10px;
    background: rgba(9, 9, 11, 0.92); border: 1px solid rgba(79, 227, 208, 0.6);
    border-radius: 12px; padding: 16px; display: none;
    font: 14px 'Segoe UI', sans-serif; color: #e4f7f3;
  }
  #dropdown.aberto { display: block; }
  #dropdown h1 { font-size: 15px; margin: 0 0 8px; color: #4fe3d0; }
  #dropdown p { margin: 4px 0; opacity: 0.85; }
  #metricas {
    position: fixed; bottom: 16px; left: 16px; font: 12px 'Consolas', monospace;
    color: #4fe3d0; background: rgba(9,9,11,0.7); padding: 8px 12px; border-radius: 6px;
  }
</style>
</head>
<body>
  <div id="gatilho"></div>
  <div id="dropdown">
    <h1>spike da ilha — 7.7.1</h1>
    <p>isto é só o esqueleto: gatilho + zona de hover + medição.</p>
    <p>mova o mouse para fora para fechar. Esc também fecha.</p>
    <p id="tempo-ativo"></p>
  </div>
  <div id="metricas">movendo o mouse por cima do gatilho no topo central deve abrir isto —
    o resto da tela continua clicável</div>
<script>
  const { ipcRenderer } = require('electron')
  const gatilho = document.getElementById('gatilho')
  const dropdown = document.getElementById('dropdown')
  const tempoEl = document.getElementById('tempo-ativo')
  let ativo = false
  let abertoDesde = 0
  let saiuEm = 0

  function zonaAtiva(x, y) {
    const cx = window.innerWidth / 2
    if (y < 0) return false
    if (!ativo) return Math.abs(x - cx) < 160 && y < 10
    return Math.abs(x - cx) < 210 && y < 220
  }

  function definirAtivo(novo) {
    if (novo === ativo) return
    ativo = novo
    gatilho.classList.toggle('ativo', ativo)
    dropdown.classList.toggle('aberto', ativo)
    if (ativo) abertoDesde = performance.now()
    ipcRenderer.send('spike:hover', ativo)
  }

  window.addEventListener('mousemove', (e) => {
    const dentro = zonaAtiva(e.clientX, e.clientY)
    if (dentro) {
      saiuEm = 0
      definirAtivo(true)
    } else if (ativo) {
      if (!saiuEm) saiuEm = performance.now()
      else if (performance.now() - saiuEm > 300) definirAtivo(false)
    }
  })

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') definirAtivo(false)
  })

  setInterval(() => {
    if (ativo) tempoEl.textContent = 'aberto há ' + Math.round((performance.now() - abertoDesde) / 1000) + 's'
  }, 500)
</script>
</body>
</html>`
