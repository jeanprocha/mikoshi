import { ChildProcess, spawn } from 'child_process'
import { join } from 'path'
import { createInterface } from 'readline'
import type { AuditLog } from './logger'

type Opcoes = {
  raizProjeto: string
  log: AuditLog
  onMudanca: (telaCheia: boolean) => void
}

/**
 * Sabe se alguma janela está em tela cheia (jogo, vídeo, apresentação) para o
 * HUD sumir por cima dela — decisão adiada em docs/G1-HUD.md §7, resolvida
 * agora.
 *
 * Mesmo padrão do sidecar de voz (voice.ts): processo de vida longa, stdio
 * JSONL, uma linha só quando o estado MUDA — o poll de verdade (1s) fica
 * dentro do PowerShell, aqui só se ouve mudanças reais.
 *
 * Não usa hide()/show() na janela do HUD: `setContentProtection` fica
 * bugado depois de um hide/show (electron#29085, ver hud.ts) — "sumir" aqui
 * é sempre opacidade 0, nunca esconder a janela de verdade.
 */
export class TelaCheiaService {
  private proc: ChildProcess | null = null

  constructor(private opts: Opcoes) {}

  iniciar(): void {
    if (this.proc) return
    const script = join(this.opts.raizProjeto, 'scripts', 'detector-tela-cheia.ps1')

    const proc = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], {
      stdio: ['ignore', 'pipe', 'pipe']
    })
    this.proc = proc

    proc.stderr?.on('data', (d: Buffer) => {
      const texto = d.toString().trim()
      if (texto) this.opts.log.write('tela-cheia-stderr', { texto: texto.slice(0, 500) })
    })

    proc.on('error', (err) => {
      this.opts.log.write('tela-cheia-erro', { erro: err.message })
      this.proc = null
    })

    proc.on('exit', (code) => {
      this.opts.log.write('tela-cheia-encerrado', { code })
      this.proc = null
    })

    createInterface({ input: proc.stdout! }).on('line', (linha) => {
      let msg: { telaCheia?: boolean }
      try {
        msg = JSON.parse(linha)
      } catch {
        return // linha de ruído: ignora
      }
      if (typeof msg.telaCheia === 'boolean') this.opts.onMudanca(msg.telaCheia)
    })
  }

  parar(): void {
    this.proc?.kill()
    this.proc = null
  }
}
