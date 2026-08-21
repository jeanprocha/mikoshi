import { execFile } from 'child_process'
import { desktopCapturer, screen, WebContents } from 'electron'
import { promisify } from 'util'
import type { AuditLog } from './logger'

const execFileAsync = promisify(execFile)

const CAPTURA_TIMEOUT_MS = 60_000

type PendenteAudio = {
  resolve: (pcm: Buffer | null) => void
  timer: NodeJS.Timeout
}

type Opcoes = {
  log: AuditLog
  /** Para pedir ao renderer que capture o áudio do sistema. */
  webContents: () => WebContents | null
  /** Transcreve PCM16 16 kHz mono (base64). */
  transcrever: (base64: string) => Promise<string>
  /** Avisa a UI que a Mikoshi está usando um sentido. */
  onAtividade: (o: { sentido: string; ativo: boolean }) => void
}

/**
 * Os "sentidos" da Mikoshi: ouvir o computador, ver a tela e saber onde o
 * Jean está.
 *
 * Ficam como ferramentas para o próprio agente decidir quando usar — em vez
 * de botões que o Jean teria de lembrar de apertar antes de perguntar.
 */
export class PercepcaoService {
  private pendentes = new Map<string, PendenteAudio>()
  private proximoId = 1

  constructor(private opts: Opcoes) {}

  /** Chamado pelo IPC quando o renderer termina de capturar. */
  entregarAudio(id: string, pcm: Buffer | null): void {
    const p = this.pendentes.get(id)
    if (!p) return
    clearTimeout(p.timer)
    this.pendentes.delete(id)
    p.resolve(pcm)
  }

  /** Escuta o som do sistema por alguns segundos e devolve a transcrição. */
  async ouvirOPc(segundos: number): Promise<string> {
    const wc = this.opts.webContents()
    if (!wc) throw new Error('janela indisponível')

    const id = String(this.proximoId++)
    this.opts.log.write('percepcao-ouvir', { segundos })
    this.opts.onAtividade({ sentido: 'ouvindo o PC', ativo: true })

    try {
      const pcm = await new Promise<Buffer | null>((resolve) => {
        const timer = setTimeout(() => {
          this.pendentes.delete(id)
          resolve(null)
        }, segundos * 1000 + CAPTURA_TIMEOUT_MS)
        this.pendentes.set(id, { resolve, timer })
        wc.send('mikoshi:event', { kind: 'voz-capturar-pc', id, segundos })
      })

      if (!pcm?.length) return 'Não consegui captar o áudio do computador.'

      const texto = await this.opts.transcrever(pcm.toString('base64'))
      return texto || 'O computador estava em silêncio (ou sem fala reconhecível).'
    } finally {
      this.opts.onAtividade({ sentido: 'ouvindo o PC', ativo: false })
    }
  }

  /** Captura a tela principal como PNG em base64. */
  async verATela(): Promise<{ base64: string; largura: number; altura: number }> {
    this.opts.log.write('percepcao-tela')
    this.opts.onAtividade({ sentido: 'vendo a tela', ativo: true })
    try {
      const { width, height } = screen.getPrimaryDisplay().size
      // Reduz mantendo proporção: 1280 de largura basta para o modelo ler a
      // tela e evita imagens caríssimas em tokens.
      const largura = Math.min(1280, width)
      const altura = Math.round((largura / width) * height)

      const fontes = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: largura, height: altura }
      })
      if (fontes.length === 0) throw new Error('nenhuma tela disponível')

      return {
        base64: fontes[0].thumbnail.toPNG().toString('base64'),
        largura,
        altura
      }
    } finally {
      this.opts.onAtividade({ sentido: 'vendo a tela', ativo: false })
    }
  }

  /**
   * Título e programa da janela em foco.
   *
   * Em navegador, o título costuma trazer o nome da página ou do vídeo — é o
   * sinal mais barato e direto para saber o que o Jean está vendo.
   */
  async janelaAtiva(): Promise<string> {
    this.opts.log.write('percepcao-janela')
    const script = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Fg {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
}
"@
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$h = [Fg]::GetForegroundWindow()
$n = [Fg]::GetWindowTextLength($h)
$sb = New-Object System.Text.StringBuilder ($n + 1)
[void][Fg]::GetWindowText($h, $sb, $sb.Capacity)
# $pid é variável automática somente leitura no PowerShell: usar outro nome.
$idProc = 0
[void][Fg]::GetWindowThreadProcessId($h, [ref]$idProc)
$proc = (Get-Process -Id $idProc -ErrorAction SilentlyContinue).ProcessName
Write-Output ("{0}|{1}" -f $proc, $sb.ToString())
`.trim()

    try {
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', script],
        { timeout: 15_000, encoding: 'utf8', windowsHide: true }
      )
      const [programa, ...resto] = stdout.trim().split('|')
      const titulo = resto.join('|').trim()
      if (!titulo && !programa) return 'Não consegui identificar a janela em foco.'
      return `Programa: ${programa || 'desconhecido'}\nTítulo da janela: ${titulo || '(sem título)'}`
    } catch (err) {
      return `Não consegui ler a janela em foco (${String(err)}).`
    }
  }
}
