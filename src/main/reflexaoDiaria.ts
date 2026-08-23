import { query } from '@anthropic-ai/claude-agent-sdk'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { AuditLog } from './logger'
import type { MemoriaService } from './memoria'

const INTERVALO_VERIFICACAO_MS = 30 * 60_000
/** Só roda depois desta hora local — dá o dia inteiro para o diário encher. */
const HORA_MINIMA = 23
const MODELO = 'claude-haiku-4-5'

type Estado = { ultimaData: string }

type Opcoes = {
  /** ~/Mikoshi — onde fica o estado.json desta rotina (não confundir com memoriaDir). */
  baseDir: string
  memoria: MemoriaService
  log: AuditLog
  /** Repassa o custo real ao orçamento do mês — esta rotina não passa pelo
   * caminho normal (agent.ts → RegistradorDeTurno), então sem isto o gasto
   * ficaria invisível ao G3-ORCAMENTO.md apesar de ser dinheiro real. */
  aoConcluir: (custoDoTurno: number) => void
}

function hojeISO(): string {
  const d = new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * Ao fim do dia, relê o diário de hoje e o perfil.md, e decide sozinha o que
 * merece virar fato durável — sem perguntar, sem aparecer no chat, sem falar.
 * Decisão do Jean (2026-08-22): "não vou querer ver esse resumo diário ou
 * sugestões" — isto roda inteiramente em silêncio; só o log de auditoria e o
 * orçamento do mês percebem que aconteceu.
 *
 * Deliberadamente restrito a promover para perfil.md — não mexe no diário
 * nem cria procedimentos. É a ação mais segura e mais claramente definida
 * para rodar sem ninguém olhando.
 */
export class ReflexaoDiaria {
  private timer: NodeJS.Timeout | null = null
  private estadoPath: string
  private rodando = false

  constructor(private opts: Opcoes) {
    this.estadoPath = join(opts.baseDir, 'reflexao.json')
  }

  iniciar(): void {
    if (this.timer) return
    this.timer = setInterval(() => void this.verificar(), INTERVALO_VERIFICACAO_MS)
    void this.verificar()
  }

  parar(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  private lerEstado(): Estado {
    try {
      if (!existsSync(this.estadoPath)) return { ultimaData: '' }
      const dados = JSON.parse(readFileSync(this.estadoPath, 'utf8'))
      return { ultimaData: typeof dados?.ultimaData === 'string' ? dados.ultimaData : '' }
    } catch {
      return { ultimaData: '' }
    }
  }

  private salvarEstado(estado: Estado): void {
    try {
      writeFileSync(this.estadoPath, JSON.stringify(estado, null, 2), 'utf8')
    } catch (err) {
      this.opts.log.write('reflexao-erro', { etapa: 'salvar-estado', erro: String(err) })
    }
  }

  private async verificar(): Promise<void> {
    if (this.rodando) return
    const agora = new Date()
    const hoje = hojeISO()
    if (agora.getHours() < HORA_MINIMA) return
    if (this.lerEstado().ultimaData === hoje) return

    // Marca ANTES de chamar a API: uma falha não deve virar retry-storm a
    // cada 30 min pelo resto da noite.
    this.salvarEstado({ ultimaData: hoje })
    this.rodando = true
    try {
      await this.refletir(hoje)
    } catch (err) {
      this.opts.log.write('reflexao-erro', { etapa: 'refletir', erro: String(err) })
    } finally {
      this.rodando = false
    }
  }

  private async refletir(hoje: string): Promise<void> {
    const diario = this.opts.memoria.lerDiarioDoDia(hoje)
    if (!diario.trim()) {
      this.opts.log.write('reflexao', { data: hoje, resultado: 'diario-vazio' })
      return
    }
    const perfilAtual = this.opts.memoria.lerPerfil()

    const prompt =
      `Diário de hoje (${hoje}):\n${diario}\n\n` +
      `Perfil atual (fatos já conhecidos, não repita nenhum destes):\n${perfilAtual || '(vazio)'}\n\n` +
      'Releia o diário de hoje. Para cada fato NOVO e durável sobre o Jean, a máquina ' +
      'dele ou preferências dele — algo que valeria a pena lembrar em conversas futuras, ' +
      'não um detalhe de uma tarefa pontual — responda com uma linha "PROMOVER: <fato>". ' +
      'Se nada do dia merece virar fato durável, não escreva nenhuma linha PROMOVER. ' +
      'Sem introdução, sem explicação, só as linhas PROMOVER (pode ser zero).'

    const q = query({
      prompt,
      options: { model: MODELO, maxTurns: 1, permissionMode: 'default' }
    })

    let textoFinal = ''
    let custoDoTurno = 0
    for await (const msg of q) {
      if (msg.type === 'result') {
        textoFinal = msg.subtype === 'success' ? msg.result : ''
        custoDoTurno = msg.total_cost_usd ?? 0
      }
    }

    const existentes = perfilAtual.toLowerCase()
    const promovidos: string[] = []
    for (const linha of textoFinal.split('\n')) {
      const m = /^PROMOVER:\s*(.+)$/.exec(linha.trim())
      if (!m) continue
      const fato = m[1].trim()
      if (!fato || existentes.includes(fato.toLowerCase())) continue
      this.opts.memoria.lembrar(fato, 'perfil')
      promovidos.push(fato)
    }

    this.opts.log.write('reflexao', { data: hoje, promovidos, custoUsd: custoDoTurno })
    this.opts.aoConcluir(custoDoTurno)
  }
}
