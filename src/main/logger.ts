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
    const line = JSON.stringify({ ts: `${day} ${time}`, event, ...data })
    try {
      appendFileSync(join(this.dir, `${day}.jsonl`), line + '\n', 'utf8')
    } catch {
      // log nunca pode derrubar o app
    }
  }
}
