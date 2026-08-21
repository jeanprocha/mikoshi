import { app, shell, BrowserWindow, ipcMain } from 'electron'
import { mkdirSync } from 'fs'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { AgentService } from './agent'
import { ensureAnthropicKey } from './env'
import type { MikoshiEvent } from '../shared/types'

// Tudo que a Mikoshi gera em runtime mora em ~/Mikoshi (fora do repositório).
const baseDir = join(app.getPath('home'), 'Mikoshi')
const workspaceDir = join(baseDir, 'workspace')
const logDir = join(baseDir, 'logs')

let mainWindow: BrowserWindow | null = null
let agent: AgentService | null = null

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1000,
    height: 720,
    minWidth: 560,
    minHeight: 480,
    show: false,
    autoHideMenuBar: true,
    title: 'Mikoshi',
    backgroundColor: '#09090b',
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function emitToRenderer(evt: MikoshiEvent): void {
  mainWindow?.webContents.send('mikoshi:event', evt)
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('dev.jean.mikoshi')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  mkdirSync(workspaceDir, { recursive: true })
  const hasKey = ensureAnthropicKey()

  agent = new AgentService({ workspaceDir, logDir, emit: emitToRenderer })

  ipcMain.on('chat:send', (_event, text: string) => {
    if (typeof text !== 'string' || !text.trim()) return
    if (!hasKey) {
      emitToRenderer({
        kind: 'error',
        message:
          'ANTHROPIC_API_KEY não encontrada. Defina a variável de ambiente e reabra o aplicativo.'
      })
      return
    }
    agent?.send(text)
  })

  ipcMain.on('chat:tool-response', (_event, payload: { id: string; approved: boolean }) => {
    if (payload && typeof payload.id === 'string') {
      agent?.respondTool(payload.id, payload.approved === true)
    }
  })

  ipcMain.on('chat:interrupt', () => {
    void agent?.interrupt()
  })

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
