import type { MikoshiEvent } from '../shared/types'
import type { AuditLog } from './logger'

/** De onde veio a mensagem — o log de auditoria nunca deve confundir as duas. */
/**
 * Quem provocou o turno. `arquiteta` entrou na 8.4b: um turno que não nasce do
 * Jean nem de um script de teste, mas da arquiteta na VPS pedindo uma decisão
 * dele (docs/G8-MIKOSHI-SERVIDOR.md §0.6.3). Distinguir importa no log — é
 * como se separa "ele pediu" de "ela precisou dele".
 */
export type Origem = 'jean' | 'teste' | 'arquiteta'

export type ResumoTurno = {
  origem: Origem
  modelo: string
  pergunta: string
  resposta: string
  ferramentas: string[]
  confirmacoesPedidas: number
  confirmacoesNegadas: number
  /** Acumulado da sessão inteira no momento deste turno (mantido por depuração). */
  custoUsd: number
  /** O que ESTE turno custou — é isto que o orçamento mensal soma. */
  custoDoTurno: number
  duracaoMs: number
  erro?: string
}

type Espera = {
  resolve: (r: ResumoTurno) => void
  timer: NodeJS.Timeout
}

/**
 * Junta tudo que aconteceu num turno num registro só.
 *
 * O log já tinha os eventos soltos (mensagem, cada ferramenta, custo), mas
 * faltava o principal para avaliar qualidade: o TEXTO da resposta. Sem ele
 * dá para dizer quanto custou, não se respondeu bem — e comparar dois
 * modelos vira impressão em vez de medida.
 *
 * Também serve de ponto de espera para o arnês de testes: quem manda uma
 * mensagem consegue aguardar o resumo do turno inteiro.
 *
 * `aoFinalizar` é um gancho opcional para quem quiser reagir a cada turno
 * concluído sem reler os logs.
 */
export class RegistradorDeTurno {
  private atual: {
    origem: Origem
    pergunta: string
    resposta: string
    ferramentas: string[]
    confirmacoesPedidas: number
    confirmacoesNegadas: number
    inicioEm: number
  } | null = null
  private modelo = '?'
  private esperas: Espera[] = []

  constructor(
    private log: AuditLog,
    private aoFinalizar?: (r: ResumoTurno) => void
  ) {}

  iniciar(pergunta: string, origem: Origem): void {
    this.atual = {
      origem,
      pergunta,
      resposta: '',
      ferramentas: [],
      confirmacoesPedidas: 0,
      confirmacoesNegadas: 0,
      inicioEm: Date.now()
    }
  }

  /** Alimentado pelo mesmo fluxo de eventos que a UI recebe. */
  observar(evt: MikoshiEvent): void {
    if (evt.kind === 'session-init') {
      this.modelo = evt.model
      return
    }
    // Um turno pode subir de modelo no meio (ver roteador.ts); o que
    // responde de fato é o que terminou, não o da abertura da sessão.
    if (evt.kind === 'modelo-trocado') {
      this.modelo = evt.modelo
      return
    }
    if (!this.atual) return

    switch (evt.kind) {
      case 'text-delta':
        this.atual.resposta += evt.text
        break
      case 'tool-start':
        this.atual.ferramentas.push(evt.toolName)
        break
      case 'tool-request':
        this.atual.confirmacoesPedidas++
        break
      case 'tool-resolved':
        if (!evt.approved) this.atual.confirmacoesNegadas++
        break
      case 'turn-done':
        this.finalizar(
          evt.costUsd,
          evt.custoDoTurno,
          evt.durationMs,
          evt.isError ? evt.errorText : undefined
        )
        break
      case 'error':
        this.finalizar(0, 0, Date.now() - this.atual.inicioEm, evt.message)
        break
    }
  }

  private finalizar(
    custoUsd: number,
    custoDoTurno: number,
    duracaoMs: number,
    erro?: string
  ): void {
    if (!this.atual) return
    const resumo: ResumoTurno = {
      origem: this.atual.origem,
      modelo: this.modelo,
      pergunta: this.atual.pergunta,
      resposta: this.atual.resposta.trim(),
      ferramentas: this.atual.ferramentas,
      confirmacoesPedidas: this.atual.confirmacoesPedidas,
      confirmacoesNegadas: this.atual.confirmacoesNegadas,
      custoUsd,
      custoDoTurno,
      duracaoMs,
      ...(erro ? { erro } : {})
    }
    this.atual = null

    this.log.write('turno', {
      ...resumo,
      // O texto inteiro pode ser longo; o log guarda o suficiente para
      // avaliar a resposta sem virar um despejo ilegível.
      resposta: resumo.resposta.slice(0, 2000),
      respostaCompleta: resumo.resposta.length > 2000 ? resumo.resposta.length : undefined
    })

    this.aoFinalizar?.(resumo)

    for (const e of this.esperas) {
      clearTimeout(e.timer)
      e.resolve(resumo)
    }
    this.esperas = []
  }

  /** Aguarda o fim do turno em andamento (usado pelo arnês de testes). */
  aguardar(timeoutMs: number): Promise<ResumoTurno> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.esperas = this.esperas.filter((e) => e.timer !== timer)
        resolve({
          origem: this.atual?.origem ?? 'teste',
          modelo: this.modelo,
          pergunta: this.atual?.pergunta ?? '',
          resposta: this.atual?.resposta.trim() ?? '',
          ferramentas: this.atual?.ferramentas ?? [],
          confirmacoesPedidas: this.atual?.confirmacoesPedidas ?? 0,
          confirmacoesNegadas: this.atual?.confirmacoesNegadas ?? 0,
          custoUsd: 0,
          custoDoTurno: 0,
          duracaoMs: timeoutMs,
          erro: 'tempo esgotado esperando o turno terminar'
        })
      }, timeoutMs)
      this.esperas.push({ resolve, timer })
    })
  }
}
