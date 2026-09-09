import { spawn, type ChildProcess } from 'node:child_process'

/**
 * O TÚNEL SSH PARA O NOVNC DA CABINE (docs/G9-CABINE.md §4 9.3, "assumir a
 * cabine" pela vitrine).
 *
 * O daemon `ponte/cabine.mjs` expõe o noVNC só em `127.0.0.1` na VPS (§4
 * 9.2 do mesmo doc) — ninguém chega nele pela internet, só quem já tem SSH
 * até `mikoshi`. "Assumir" é abrir `ssh -N -L 6080:127.0.0.1:6080 mikoshi`
 * (encaminha a porta local 6080 para a remota) e só então apontar o
 * navegador do Jean para `http://127.0.0.1:6080/vnc.html`.
 *
 * DELIBERADAMENTE sem `electron`: só `spawn`. A chamada de
 * `shell.openExternal` (que PRECISA de Electron) fica no despacho de
 * `index.ts`, depois de `garantir()` — o mesmo corte que `cabine.ts` já faz
 * entre "fala com a VPS" e "mexe na janela do Jean".
 *
 * Um processo só, reaproveitado enquanto vivo — abrir um túnel novo a cada
 * clique em "assumir" empilharia `ssh` órfãos brigando pela mesma porta
 * 6080 local.
 */

const HOST = process.env.CABINE_SSH_HOST || 'mikoshi'
const SSH_CMD = process.env.CABINE_SSH_CMD || 'ssh'
/** A mesma porta do noVNC na VPS (docs/G9-CABINE.md §4 9.2) — encaminhada 1:1. */
const PORTA_NOVNC = 6080

export type DepsTunelCabine = {
  log: { write: (evento: string, dados?: Record<string, unknown>) => void }
}

export class TunelCabine {
  private processo: ChildProcess | null = null

  constructor(private deps: DepsTunelCabine) {}

  /**
   * Garante o túnel vivo. Devolve `true` quando um processo NOVO foi
   * aberto agora (o chamador pode querer dar um instante antes de abrir o
   * navegador) e `false` quando já havia um vivo sendo reaproveitado.
   */
  garantir(): boolean {
    if (this.processo && !this.processo.killed && this.processo.exitCode === null) return false

    const args = ['-N', '-L', `${PORTA_NOVNC}:127.0.0.1:${PORTA_NOVNC}`, HOST]
    try {
      const proc = spawn(SSH_CMD, args, { stdio: 'ignore', windowsHide: true })
      this.processo = proc
      this.deps.log.write('tunel-cabine-aberto')
      proc.on('exit', (codigo) => {
        this.deps.log.write('tunel-cabine-caiu', { codigo })
        if (this.processo === proc) this.processo = null
      })
      proc.on('error', (err) => {
        this.deps.log.write('tunel-cabine-erro', { erro: String(err) })
        if (this.processo === proc) this.processo = null
      })
    } catch (err) {
      this.deps.log.write('tunel-cabine-erro', { erro: String((err as Error)?.message ?? err) })
      this.processo = null
    }
    return true
  }

  /** Mata o túnel — chamado no `before-quit` do app; um `ssh -N` órfão não serve para nada sem o resto do Mikoshi de pé. */
  encerrar(): void {
    if (this.processo && !this.processo.killed) {
      try {
        this.processo.kill()
      } catch {
        // já pode ter morrido
      }
    }
    this.processo = null
  }
}
