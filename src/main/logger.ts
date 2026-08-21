import { appendFileSync, mkdirSync } from 'fs'
import { join } from 'path'

/** Log auditável em JSONL, um arquivo por dia (§7 do planejamento). */
export class AuditLog {
  constructor(private dir: string) {
    mkdirSync(dir, { recursive: true })
  }

  write(event: string, data: Record<string, unknown> = {}): void {
    const now = new Date()
    // Nome do arquivo e carimbo em hora LOCAL: um log de auditoria precisa
    // bater com o relógio do Jean, não com UTC.
    const pad = (n: number): string => String(n).padStart(2, '0')
    const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
    const time = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
    // `event` e `ts` vêm por último: dados de terceiros (respostas do sidecar,
    // entrada de ferramenta) não podem sobrescrever a identidade do registro.
    const line = JSON.stringify({ ...data, ts: `${day} ${time}`, event })
    try {
      appendFileSync(join(this.dir, `${day}.jsonl`), line + '\n', 'utf8')
    } catch {
      // log nunca pode derrubar o app
    }
  }
}
