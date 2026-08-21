import { existsSync, readFileSync, writeFileSync } from 'fs'

type Estado = { sessionId: string; data: string }

function hojeISO(): string {
  const d = new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * Guarda o último session_id do SDK, para reabrir o app no meio de uma
 * conversa em vez de começar do zero (fechar/reabrir apagava tudo na Fase 0).
 * Só resume no mesmo dia — sessão de ontem sempre começa fresca.
 */
export class EstadoSessao {
  constructor(private caminho: string) {}

  /** session_id a retomar, ou null se não há sessão de hoje. */
  sessaoParaRetomar(): string | null {
    const estado = this.ler()
    if (!estado || estado.data !== hojeISO()) return null
    return estado.sessionId
  }

  salvar(sessionId: string): void {
    try {
      writeFileSync(this.caminho, JSON.stringify({ sessionId, data: hojeISO() }), 'utf8')
    } catch {
      // não persistir o estado não é motivo para derrubar a sessão em curso
    }
  }

  limpar(): void {
    try {
      writeFileSync(this.caminho, JSON.stringify({ sessionId: '', data: '' }), 'utf8')
    } catch {
      // idem
    }
  }

  private ler(): Estado | null {
    try {
      if (!existsSync(this.caminho)) return null
      const dados = JSON.parse(readFileSync(this.caminho, 'utf8'))
      if (typeof dados?.sessionId === 'string' && typeof dados?.data === 'string') return dados
      return null
    } catch {
      return null
    }
  }
}
