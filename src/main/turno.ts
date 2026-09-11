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
  /**
   * G.15 (0) (docs/G15-VELOCIDADE-DA-COMUNICACAO.md §7) — instrumentação
   * SÓ-LOG da hipótese "o tempo até o 1º token depende do tamanho do
   * contexto por turno": todos os campos abaixo chegam pelo MESMO evento
   * `turn-done` que já alimentava `finalizar()` (ver `observar()`) — nenhum
   * campo novo é lido de outro lugar, nenhum timer novo. `turnoId` é o
   * mesmo id de `novoTurnoDeVoz()` (index.ts) — o que permite juntar esta
   * linha com `uso-contexto`/`roteador`/`turn-result` do MESMO turno no log
   * (achado §3 h do doc: sem id comum não dá para correlacionar).
   */
  turnoId?: string
  /** Instante do primeiro conteúdo do turno (texto OU ferramenta) menos o instante de `enviarAoAgente` — a métrica central da hipótese. */
  primeiroTokenMs?: number
  /** Igual a `primeiroTokenMs`, só presente quando o PRIMEIRO conteúdo foi uma chamada de ferramenta. */
  primeiraFerramentaMs?: number
  /** `usage.input_tokens`/`output_tokens`/`cache_creation_input_tokens`/`cache_read_input_tokens` do `result` do SDK. `cacheLido` é a peça-chave: alto e o 1º token ainda demora, o problema não é o tamanho do prompt. */
  entrada?: number
  saida?: number
  cacheEscrito?: number
  cacheLido?: number
  /** Tamanho em caracteres da `linhaDeContexto()` deste turno — estimativa de tokens (chars/3,5) fica por conta do script de análise. */
  contextoChars?: number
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
    /** G.15 (0) — guardado aqui como reserva: `finalizar()` prefere o `turnoId` que vem no próprio evento `turn-done` (o mesmo turno que gerou os tempos/tokens), mas um `error` sem `turn-done` não carrega nada, então cai neste. */
    turnoId?: string
  } | null = null
  private modelo = '?'
  private esperas: Espera[] = []

  constructor(
    private log: AuditLog,
    private aoFinalizar?: (r: ResumoTurno) => void
  ) {}

  /** `turnoId` (G.15 (0)) é o mesmo id de `novoTurnoDeVoz()` (index.ts) — opcional para não quebrar quem ainda chama `iniciar(pergunta, origem)` sem ele. */
  iniciar(pergunta: string, origem: Origem, turnoId?: string): void {
    this.atual = {
      origem,
      pergunta,
      resposta: '',
      ferramentas: [],
      confirmacoesPedidas: 0,
      confirmacoesNegadas: 0,
      inicioEm: Date.now(),
      turnoId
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
          evt.isError ? evt.errorText : undefined,
          // G.15 (0): os campos novos vêm todos no MESMO evento — nada de
          // reler outra linha do log ou abrir um segundo canal.
          {
            turnoId: evt.turnoId,
            primeiroTokenMs: evt.primeiroTokenMs,
            primeiraFerramentaMs: evt.primeiraFerramentaMs,
            entrada: evt.entrada,
            saida: evt.saida,
            cacheEscrito: evt.cacheEscrito,
            cacheLido: evt.cacheLido,
            contextoChars: evt.contextoChars
          }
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
    erro?: string,
    /** G.15 (0) — best-effort, ausente no caminho de erro (que não passa por `turn-done`). */
    extra?: {
      turnoId?: string
      primeiroTokenMs?: number
      primeiraFerramentaMs?: number
      entrada?: number
      saida?: number
      cacheEscrito?: number
      cacheLido?: number
      contextoChars?: number
    }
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
      // Prefere o turnoId do evento (o mesmo turno que gerou os tempos/tokens
      // abaixo); cai para o de `iniciar()` só quando o evento não trouxe um
      // (ex.: caminho de 'error', que não passa por 'turn-done').
      turnoId: extra?.turnoId ?? this.atual.turnoId,
      ...(extra?.primeiroTokenMs !== undefined ? { primeiroTokenMs: extra.primeiroTokenMs } : {}),
      ...(extra?.primeiraFerramentaMs !== undefined
        ? { primeiraFerramentaMs: extra.primeiraFerramentaMs }
        : {}),
      ...(extra?.entrada !== undefined ? { entrada: extra.entrada } : {}),
      ...(extra?.saida !== undefined ? { saida: extra.saida } : {}),
      ...(extra?.cacheEscrito !== undefined ? { cacheEscrito: extra.cacheEscrito } : {}),
      ...(extra?.cacheLido !== undefined ? { cacheLido: extra.cacheLido } : {}),
      ...(extra?.contextoChars !== undefined ? { contextoChars: extra.contextoChars } : {}),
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
