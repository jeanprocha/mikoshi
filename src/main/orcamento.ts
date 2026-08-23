import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname } from 'path'
import type { AuditLog } from './logger'

/** Sem config: US$ 20/mês — decisão do Jean (2026-08-22). */
const LIMITE_PADRAO_USD = 20
/** Aviso por voz, sem mudar o modelo. */
const PATAMAR_AVISO = 80
/** A partir daqui o roteador trava no Haiku até o mês virar — decisão do Jean. */
const PATAMAR_TRAVA = 90

export type ResumoOrcamento = {
  mes: string
  limiteUsd: number
  totalUsd: number
  realUsd: number
  testeUsd: number
  porModelo: Record<string, number>
  /** totalUsd / limiteUsd — pode passar de 1. */
  fracao: number
}

type Config = {
  orcamentoMensalUsd: number
  /** mês (AAAA-MM) → patamares (80/90) já avisados por voz naquele mês. */
  avisos: Record<string, number[]>
}

type Quantia = { origem: string; modelo: string; usd: number }

/**
 * Soma o custo de um mês varrendo os `.jsonl` do log — exportada (não método
 * de classe) para o teste poder chamar direto com um mês e uma pasta
 * sintéticos, sem mexer no relógio do sistema.
 *
 * A fonte primária é o `turn-result`, não o `turno`. Descoberta rodando
 * contra os logs reais: `RegistradorDeTurno.finalizar()` não escreve nada
 * quando não há um turno em andamento que ela reconheça (`this.atual` nulo)
 * — acontece, por exemplo, quando o app é encerrado no meio de um turno e a
 * sessão retomada recebe um resultado tardio antes de qualquer mensagem nova
 * ter sido iniciada nesta execução. Contamos 148 `turn-result` contra só 107
 * `turno` nos logs de agosto — 41 turnos cujo custo simplesmente
 * desapareceria se a soma dependesse do `turno`. Já o `turn-result` é escrito
 * incondicionalmente por agent.ts a cada resultado da SDK, sem depender do
 * estado do registrador — por isso é a base, e o `turno` imediatamente
 * seguinte (quando existe, na MESMA linha seguinte — a escrita é síncrona)
 * só é consultado para saber a origem (jean/teste). Sem ele, assume 'jean':
 * mais seguro contar como uso real do que esconder gasto na conta de teste.
 *
 * Dois formatos de custo convivem, porque a maioria dos logs já gravados é de
 * ANTES de `turn-result` carregar `custoDoTurno`:
 * - Novo: `turn-result` já traz `custoDoTurno` pronto (calculado em agent.ts
 *   na hora — é o número certo, sem reconstrução).
 * - Antigo: só existe `costUsd`, o ACUMULADO da sessão inteira até aquele
 *   turno. O delta é a diferença para o acumulado anterior da MESMA sessão;
 *   se o acumulado cai, o subprocesso reiniciou — série nova, o valor
 *   inteiro é o delta.
 */
export function lerQuantiasDoMes(logDir: string, mes: string): Quantia[] {
  if (!existsSync(logDir)) return []
  const arquivos = readdirSync(logDir)
    .filter((f) => f.startsWith(mes) && f.endsWith('.jsonl'))
    .sort()

  const quantias: Quantia[] = []

  for (const arquivo of arquivos) {
    let conteudo: string
    try {
      conteudo = readFileSync(`${logDir}/${arquivo}`, 'utf8')
    } catch {
      continue // arquivo sumiu ou sem permissão: não pode derrubar a soma
    }

    const linhas = conteudo.split('\n')
    const eventos: Array<Record<string, unknown> | null> = linhas.map((linha) => {
      if (!linha.trim()) return null
      try {
        return JSON.parse(linha)
      } catch {
        return null // linha corrompida: pula, não derruba o arquivo inteiro
      }
    })

    const ultimoCustoPorSessao = new Map<string, number>()

    for (let i = 0; i < eventos.length; i++) {
      const o = eventos[i]
      if (!o || o.event !== 'turn-result') continue

      const sessionId = typeof o.sessionId === 'string' ? o.sessionId : ''
      const modelo = typeof o.modelo === 'string' ? o.modelo : '?'

      let usd: number
      if (typeof o.custoDoTurno === 'number') {
        usd = o.custoDoTurno
      } else {
        const anterior = ultimoCustoPorSessao.get(sessionId) ?? 0
        const atual = typeof o.costUsd === 'number' ? o.costUsd : 0
        usd = atual >= anterior ? atual - anterior : atual
        ultimoCustoPorSessao.set(sessionId, atual)
      }

      // A linha 'turno' correspondente (quando existe) vem logo em seguida —
      // escrita síncrona, no mesmo tick. Só ela sabe se foi jean ou teste.
      let origem = 'jean'
      const proximo = eventos[i + 1]
      if (proximo && proximo.event === 'turno') {
        origem = proximo.origem === 'teste' ? 'teste' : 'jean'
      }

      quantias.push({ origem, modelo, usd })
    }
  }

  return quantias
}

function mesDe(data: Date): string {
  return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, '0')}`
}

/**
 * Soma o custo da API por mês, separando uso real de teste e por modelo —
 * a pergunta que originou o roteador ("dá pra fazer mais barato?") só se
 * responde com o gasto real, não com um roteiro de 10 casos.
 *
 * Lê os logs uma vez no boot; depois disso soma incrementalmente a cada
 * turno (`registrar`), sem reler nada — ver G3-ORCAMENTO.md.
 */
export class Orcamento {
  private mesCarregado = ''
  private totalUsd = 0
  private realUsd = 0
  private testeUsd = 0
  private porModelo: Record<string, number> = {}
  private config: Config

  constructor(
    private opts: {
      logDir: string
      configPath: string
      log: AuditLog
      /** Injetável para teste — nunca usa `new Date()` fora daqui. */
      agora?: () => Date
    }
  ) {
    this.config = this.lerConfig()
    this.carregarMes()
  }

  private agora(): Date {
    return this.opts.agora ? this.opts.agora() : new Date()
  }

  private lerConfig(): Config {
    try {
      if (existsSync(this.opts.configPath)) {
        const d = JSON.parse(readFileSync(this.opts.configPath, 'utf8'))
        return {
          orcamentoMensalUsd:
            typeof d.orcamentoMensalUsd === 'number' && d.orcamentoMensalUsd > 0
              ? d.orcamentoMensalUsd
              : LIMITE_PADRAO_USD,
          avisos: d.avisos && typeof d.avisos === 'object' ? d.avisos : {}
        }
      }
    } catch {
      // config corrompido não pode impedir o app de abrir — volta ao padrão
    }
    return { orcamentoMensalUsd: LIMITE_PADRAO_USD, avisos: {} }
  }

  private salvarConfig(): void {
    try {
      mkdirSync(dirname(this.opts.configPath), { recursive: true })
      writeFileSync(this.opts.configPath, JSON.stringify(this.config, null, 2), 'utf8')
    } catch (err) {
      this.opts.log.write('orcamento-erro-salvar', { erro: String(err) })
    }
  }

  private carregarMes(): void {
    const mes = mesDe(this.agora())
    this.mesCarregado = mes
    this.totalUsd = 0
    this.realUsd = 0
    this.testeUsd = 0
    this.porModelo = {}
    for (const q of lerQuantiasDoMes(this.opts.logDir, mes)) this.acumular(q.origem, q.modelo, q.usd)
  }

  private acumular(origem: string, modelo: string, usd: number): void {
    this.totalUsd += usd
    if (origem === 'teste') this.testeUsd += usd
    else this.realUsd += usd
    this.porModelo[modelo] = (this.porModelo[modelo] ?? 0) + usd
  }

  /** Vira o mês? Recarrega do zero antes de aplicar qualquer operação. */
  private conferirMes(): void {
    if (mesDe(this.agora()) !== this.mesCarregado) this.carregarMes()
  }

  /** Chamado a cada turno finalizado — soma incremental, sem reler os logs. */
  registrar(origem: string, modelo: string, custoDoTurno: number): void {
    this.conferirMes()
    this.acumular(origem, modelo, custoDoTurno)
  }

  resumo(): ResumoOrcamento {
    this.conferirMes()
    const limiteUsd = this.config.orcamentoMensalUsd
    return {
      mes: this.mesCarregado,
      limiteUsd,
      totalUsd: this.totalUsd,
      realUsd: this.realUsd,
      testeUsd: this.testeUsd,
      porModelo: { ...this.porModelo },
      fracao: limiteUsd > 0 ? this.totalUsd / limiteUsd : 0
    }
  }

  /**
   * A partir de 90% do orçamento, o roteador trava no Haiku até o mês virar
   * (decisão do Jean, 2026-08-22 — preferiu travar a só avisar).
   */
  emModoEconomico(): boolean {
    return this.resumo().fracao >= PATAMAR_TRAVA / 100
  }

  definirLimiteMensal(usd: number): void {
    if (!Number.isFinite(usd) || usd <= 0) return
    this.config.orcamentoMensalUsd = usd
    this.salvarConfig()
  }

  /**
   * Próximo patamar (90 antes de 80: se o mês saltou os dois de uma vez,
   * avisa o mais urgente primeiro) cruzado e ainda não avisado por voz neste
   * mês, ou null. Quem chama deve marcar como avisado e pode chamar de novo
   * em seguida para pegar o outro patamar, se também foi cruzado.
   */
  proximoAvisoPendente(): number | null {
    this.conferirMes()
    const fracaoPct = this.resumo().fracao * 100
    const avisados = this.config.avisos[this.mesCarregado] ?? []
    for (const patamar of [PATAMAR_TRAVA, PATAMAR_AVISO]) {
      if (fracaoPct >= patamar && !avisados.includes(patamar)) return patamar
    }
    return null
  }

  marcarAvisado(patamar: number): void {
    this.conferirMes()
    const avisados = this.config.avisos[this.mesCarregado] ?? []
    if (avisados.includes(patamar)) return
    this.config.avisos[this.mesCarregado] = [...avisados, patamar]
    this.salvarConfig()
  }
}
