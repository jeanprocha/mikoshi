import { app, BrowserWindow, screen } from 'electron'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import type { MikoshiEvent, SinalAudio } from '../shared/types'
import type { AuditLog } from './logger'
import { HudConfig } from './hudConfig'

/** ~220 px, decisão do Jean (2026-08-22). */
const TAMANHO = 220
const MARGEM = 24
/** Espera esse tempo depois do último arraste antes de gravar em disco. */
const DEBOUNCE_SALVAR_MS = 600
const INTERVALO_METRICAS_MS = 5 * 60_000

type Opcoes = {
  log: AuditLog
  hudConfigPath: string
  /** Traz o console para frente — clicar no orb sem arrastar. */
  aoAbrirConsole: () => void
}

/**
 * Janela de presença: transparente, sem moldura, sempre no topo, clique
 * atravessando por padrão. É a "casca" do orb (docs/G1-HUD.md) — o desenho de
 * verdade (shader, anéis, estados) mora no renderer; aqui só a mecânica de
 * janela que o Electron exige.
 *
 * Nunca é escondida (`hide()`): `setContentProtection` fica bugado depois de
 * um hide/show (electron#29085), voltando como retângulo preto na captura.
 * Para "sumir" seria opacidade 0 ou mover para fora da tela — não usado ainda
 * (ver docs/G1-HUD.md §7, item de tela cheia, deixado para depois).
 */
export class HudService {
  private win: BrowserWindow | null = null
  private hudConfig: HudConfig
  private timerSalvar: NodeJS.Timeout | null = null
  private timerMetricas: NodeJS.Timeout | null = null

  constructor(private opts: Opcoes) {
    this.hudConfig = new HudConfig(opts.hudConfigPath)
  }

  private posicaoInicial(): { x: number; y: number } {
    const salva = this.hudConfig.ler()
    const area = screen.getPrimaryDisplay().workArea
    if (salva && this.dentroDeAlgumMonitor(salva)) return salva
    return { x: area.x + area.width - TAMANHO - MARGEM, y: area.y + MARGEM }
  }

  /** A posição salva pode ser de um monitor que não existe mais (trocou de setup). */
  private dentroDeAlgumMonitor(p: { x: number; y: number }): boolean {
    return screen.getAllDisplays().some((d) => {
      const a = d.workArea
      return p.x >= a.x - TAMANHO && p.x <= a.x + a.width && p.y >= a.y - TAMANHO && p.y <= a.y + a.height
    })
  }

  criar(): void {
    const { x, y } = this.posicaoInicial()

    this.win = new BrowserWindow({
      width: TAMANHO,
      height: TAMANHO,
      x,
      y,
      transparent: true,
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      focusable: false,
      hasShadow: false,
      resizable: false,
      movable: false, // o arraste é manual (setPosition via IPC) — ver Hud.tsx
      show: false,
      webPreferences: {
        preload: join(__dirname, '../preload/hud.js'),
        sandbox: false,
        backgroundThrottling: false
      }
    })

    // Nível 'screen-saver': fica acima da barra de tarefas no Windows.
    this.win.setAlwaysOnTop(true, 'screen-saver')
    this.win.setIgnoreMouseEvents(true, { forward: true })
    this.win.setContentProtection(true)

    if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
      void this.win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/hud.html`)
    } else {
      void this.win.loadFile(join(__dirname, '../renderer/hud.html'))
    }

    this.win.once('ready-to-show', () => {
      this.win?.showInactive()
      // Reaplica por segurança: o show acima é o primeiro depois de criada,
      // mas casos futuros de hide/show (se vierem a existir) precisam disto.
      this.win?.setContentProtection(true)
    })

    // A janela é invisível de propósito (setContentProtection) — sem isto,
    // um erro de JS no React do overlay não apareceria em lugar nenhum.
    this.win.webContents.on('console-message', (evt) => {
      if (evt.level === 'error' || evt.level === 'warning') {
        this.opts.log.write('hud-console', { level: evt.level, message: evt.message, line: evt.lineNumber })
      }
    })

    // Mudou de monitor ou de resolução: se o HUD ficou fora da área visível,
    // reencaixa no canto padrão em vez de sumir numa tela que não existe mais.
    screen.on('display-metrics-changed', () => this.reencaixarSeNecessario())

    this.timerMetricas = setInterval(() => this.registrarMetricas(), INTERVALO_METRICAS_MS)
  }

  private reencaixarSeNecessario(): void {
    if (!this.win) return
    const [x, y] = this.win.getPosition()
    if (this.dentroDeAlgumMonitor({ x, y })) return
    const area = screen.getPrimaryDisplay().workArea
    this.win.setPosition(area.x + area.width - TAMANHO - MARGEM, area.y + MARGEM)
    this.agendarSalvar()
  }

  emitir(evt: MikoshiEvent): void {
    this.win?.webContents.send('mikoshi:event', evt)
  }

  enviarSinal(sinal: SinalAudio): void {
    this.win?.webContents.send('hud:sinal', sinal)
  }

  definirHover(hover: boolean): void {
    this.win?.setIgnoreMouseEvents(!hover, { forward: true })
  }

  /** Some por cima de tela cheia (jogo, vídeo) sem esconder a janela de
   * verdade — ver o comentário da classe sobre `setContentProtection`. */
  definirOpacidade(op: number): void {
    this.win?.setOpacity(op)
  }

  /** Delta em pixels de tela — o renderer mede o próprio arraste (ver Hud.tsx). */
  arrastar(dx: number, dy: number): void {
    if (!this.win) return
    const [x, y] = this.win.getPosition()
    this.win.setPosition(Math.round(x + dx), Math.round(y + dy))
  }

  /** Debounced: um arraste gera muitos eventos, a posição final é o que importa. */
  agendarSalvar(): void {
    if (this.timerSalvar) clearTimeout(this.timerSalvar)
    this.timerSalvar = setTimeout(() => {
      if (!this.win) return
      const [x, y] = this.win.getPosition()
      this.hudConfig.salvar({ x, y })
    }, DEBOUNCE_SALVAR_MS)
  }

  abrirConsole(): void {
    this.opts.aoAbrirConsole()
  }

  /**
   * Dado verificável do critério de aceite ("menos de 3% de GPU e ~100MB") —
   * mesmo espírito do orçamento: não confiar em impressão, medir.
   * `app.getAppMetrics()` é global (todos os processos); filtra pelo pid do
   * webContents do overlay para isolar só o custo dele.
   */
  private registrarMetricas(): void {
    if (!this.win) return
    const pid = this.win.webContents.getOSProcessId()
    const proc = app.getAppMetrics().find((p) => p.pid === pid)
    if (!proc) return
    this.opts.log.write('hud-desempenho', {
      cpuPct: Number(proc.cpu.percentCPUUsage.toFixed(1)),
      memoriaMB: proc.memory ? Math.round(proc.memory.workingSetSize / 1024) : null
    })
  }

  destruir(): void {
    if (this.timerMetricas) clearInterval(this.timerMetricas)
    if (this.timerSalvar) clearTimeout(this.timerSalvar)
    this.win?.destroy()
    this.win = null
  }
}
