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
 * G.17 §B (docs/G17-DECISOES-NA-CONVERSA.md §B) — registro fantasma. Um turno
 * ABERTO, guardado por `turnoId` (ou por uma chave sintética quando ninguém
 * passa um — ver `iniciar()`).
 */
type TurnoAberto = {
  origem: Origem
  pergunta: string
  resposta: string
  ferramentas: string[]
  confirmacoesPedidas: number
  confirmacoesNegadas: number
  inicioEm: number
  /** O `turnoId` de verdade (pode faltar — ver a chave sintética em `iniciar()`); é o que vai para o registro `turno`, nunca a chave sintética. */
  turnoId?: string
  /**
   * G.17 §B — quantas vezes um `iniciar()` reaproveitou este `turnoId` desde
   * a última finalização de verdade. Cada reaproveitamento é a emenda da
   * costura (`enviarAoAgente(..., turnoIdReaproveitado)`, index.ts) cortando
   * um turno em voo e reenviando com o MESMO id: a conclusão atrasada
   * daquele turno cortado ainda vai chegar (sempre com
   * `errorText: 'interrompido'`, `agent.ts`), mas não é o turno de verdade —
   * ela só CONSOME um reaproveitamento pendente (ver `finalizar()`) em vez de
   * fechar/registrar o turno. Fica em 0 no caminho comum (nunca reaproveitado)
   * e nos cortes de verdade (pânico, botão, barge-in sem reenvio), que
   * continuam fechando normalmente.
   */
  reaproveitamentosPendentes: number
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
 *
 * G.17 §B (docs/G17-DECISOES-NA-CONVERSA.md §B) — registro fantasma: até esta
 * rodada só existia um único `this.atual`. Quando a costura emendava uma
 * segunda frase (`cortar('fala')` + reenvio com o MESMO `turnoId`, ver
 * `enviarAoAgente`/`turnoIdReaproveitado` em index.ts), o `iniciar()` SÍNCRONO
 * do reenvio pisava em `this.atual` ANTES do `finalizar()` ASSÍNCRONO do turno
 * cortado rodar — o resultado era um registro `turno` com a pergunta certa e
 * a resposta em branco (o "segundo turno" que o Jean viu, 2026-09-11 21:35).
 * Agora os turnos abertos vivem por `turnoId` (o mapa `abertos`);
 * `iniciar()`/`finalizar()` operam pelo id, e um `iniciar()` que reaproveita
 * um id já aberto ATUALIZA o mesmo registro (`reaproveitamentosPendentes`)
 * em vez de abrir outro — a conclusão atrasada do turno cortado só consome um
 * reaproveitamento pendente (`finalizar()`), nunca fecha/registra nada.
 */
export class RegistradorDeTurno {
  private abertos = new Map<string, TurnoAberto>()
  /**
   * G.17 §B — o turno "em foco" agora: para onde vão os eventos que NÃO
   * carregam `turnoId` (`text-delta`, `tool-start`, `tool-request`,
   * `tool-resolved`, e o `error` genérico — ver `MikoshiEvent`,
   * shared/types.ts). `turn-done` não depende disto para decidir QUAL
   * registro fechar: ele sempre carrega o próprio `turnoId` (`agent.ts`), e
   * fecha por esse id — é o que permite dois turnos com ids diferentes,
   * intercalados, fecharem cada um o registro certo mesmo que o foco já
   * tenha virado para outro enquanto o primeiro ainda não finalizou.
   */
  private turnoEmFoco: string | null = null
  /** Chave sintética para um `iniciar()` sem `turnoId` — nenhum chamador real faz isso hoje (`enviarAoAgente` sempre passa um), só para não quebrar quem ainda chamar `iniciar(pergunta, origem)` sem o terceiro parâmetro. */
  private proximaChaveSemId = 1
  private modelo = '?'
  private esperas: Espera[] = []
  /** G.17 §B: um `turno-finalizar-orfao` por linha de log a cada vez seria ruído — uma vez basta para o Jean notar que algo terminou sem ter sido iniciado (ou já ter sido finalizado antes). */
  private avisouOrfao = false

  constructor(
    private log: AuditLog,
    private aoFinalizar?: (r: ResumoTurno) => void
  ) {}

  /**
   * `turnoId` (G.15 (0)) é o mesmo id de `novoTurnoDeVoz()` (index.ts) —
   * opcional para não quebrar quem ainda chama `iniciar(pergunta, origem)`
   * sem ele.
   *
   * G.17 §B: se `turnoId` já está aberto (a emenda da costura reaproveitando
   * o id do turno que acabou de cortar, `cortar('fala')` chamado ANTES deste
   * `iniciar()` na mesma passada síncrona), ATUALIZA o registro existente —
   * pergunta e resposta ficam com o texto/turno de agora, e a conclusão
   * atrasada do corte (que vai chegar via `finalizar()`, sempre com
   * `errorText: 'interrompido'`) só consome um reaproveitamento pendente, sem
   * abrir um segundo registro.
   */
  iniciar(pergunta: string, origem: Origem, turnoId?: string): void {
    const chave = turnoId ?? `sem-id-${this.proximaChaveSemId++}`
    const existente = turnoId ? this.abertos.get(chave) : undefined
    if (existente) {
      existente.pergunta = pergunta
      existente.origem = origem
      existente.resposta = ''
      existente.ferramentas = []
      existente.confirmacoesPedidas = 0
      existente.confirmacoesNegadas = 0
      existente.reaproveitamentosPendentes++
      // inicioEm NÃO muda: a duração do registro final é da pergunta inteira
      // (do primeiro envio até a resposta de verdade), não só do reenvio.
    } else {
      this.abertos.set(chave, {
        origem,
        pergunta,
        resposta: '',
        ferramentas: [],
        confirmacoesPedidas: 0,
        confirmacoesNegadas: 0,
        inicioEm: Date.now(),
        turnoId,
        reaproveitamentosPendentes: 0
      })
    }
    this.turnoEmFoco = chave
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

    switch (evt.kind) {
      case 'text-delta': {
        const atual = this.turnoEmFoco ? this.abertos.get(this.turnoEmFoco) : undefined
        if (atual) atual.resposta += evt.text
        break
      }
      case 'tool-start': {
        const atual = this.turnoEmFoco ? this.abertos.get(this.turnoEmFoco) : undefined
        if (atual) atual.ferramentas.push(evt.toolName)
        break
      }
      case 'tool-request': {
        const atual = this.turnoEmFoco ? this.abertos.get(this.turnoEmFoco) : undefined
        if (atual) atual.confirmacoesPedidas++
        break
      }
      case 'tool-resolved': {
        const atual = this.turnoEmFoco ? this.abertos.get(this.turnoEmFoco) : undefined
        if (atual && !evt.approved) atual.confirmacoesNegadas++
        break
      }
      case 'turn-done':
        // G.17 §B: fecha pelo turnoId do PRÓPRIO evento (sempre presente na
        // prática — `agent.ts` manda o mesmo id de `enviarAoAgente`), nunca
        // pelo "em foco" — só assim dois turnos com ids diferentes,
        // intercalados, fecham cada um o registro certo mesmo que o foco já
        // tenha mudado. `evt.errorText` viaja cru (o 6º argumento) mesmo
        // quando `isError` é falso — é o que carrega 'interrompido' tanto no
        // corte de verdade (pânico/botão/barge-in sem reenvio, que fecha
        // normal) quanto na conclusão atrasada de um corte já reaproveitado
        // pela emenda (que `finalizar()` reconhece e só consome, sem fechar).
        this.finalizar(
          evt.turnoId ?? this.turnoEmFoco,
          evt.costUsd,
          evt.custoDoTurno,
          evt.durationMs,
          evt.isError ? evt.errorText : undefined,
          {
            turnoId: evt.turnoId,
            primeiroTokenMs: evt.primeiroTokenMs,
            primeiraFerramentaMs: evt.primeiraFerramentaMs,
            entrada: evt.entrada,
            saida: evt.saida,
            cacheEscrito: evt.cacheEscrito,
            cacheLido: evt.cacheLido,
            contextoChars: evt.contextoChars
          },
          evt.errorText
        )
        break
      case 'error': {
        const atual = this.turnoEmFoco ? this.abertos.get(this.turnoEmFoco) : undefined
        this.finalizar(this.turnoEmFoco, 0, 0, atual ? Date.now() - atual.inicioEm : 0, evt.message)
        break
      }
    }
  }

  private finalizar(
    turnoId: string | null,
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
    },
    /**
     * G.17 §B — o `errorText` CRU do evento, mesmo quando `isError` é falso
     * (o caso de um turno cortado: `agent.ts` força `isError: false` para um
     * corte não virar card de erro no AVISOS, mas `errorText` continua
     * `'interrompido'`). É só isto que decide se esta finalização é a
     * conclusão atrasada de um corte já reaproveitado pela emenda — nunca o
     * `erro` acima, que é o que de fato vai para o registro.
     */
    errorTextCru?: string
  ): void {
    if (!turnoId) return
    const atual = this.abertos.get(turnoId)
    if (!atual) {
      // G.17 §B: um `turnoId` desconhecido aqui não é necessariamente um bug
      // novo — pode ser um `finalizar()` chegando em duplicidade, ou um
      // turno de fora do que este registrador acompanha. De qualquer forma,
      // nada para fechar; o turno de verdade (se houver) já foi ou vai ser
      // registrado pelo seu próprio `turnoId`.
      if (!this.avisouOrfao) {
        this.avisouOrfao = true
        this.log.write('turno-finalizar-orfao', { turnoId })
      }
      return
    }
    if (errorTextCru === 'interrompido' && atual.reaproveitamentosPendentes > 0) {
      // G.17 §B — registro fantasma: esta é a conclusão ATRASADA do turno que
      // a emenda da costura já reenviou com o MESMO turnoId (`iniciar()` já
      // rodou de novo para ele — ver o comentário de `reaproveitamentosPendentes`).
      // Não é o turno de verdade; fechá-lo aqui É o bug (pergunta certa,
      // resposta em branco). Só consome um reaproveitamento pendente — a
      // finalização de verdade (a do reenvio, que ainda está gerando texto)
      // chega depois e fecha o registro normalmente.
      atual.reaproveitamentosPendentes--
      return
    }

    this.abertos.delete(turnoId)
    if (this.turnoEmFoco === turnoId) this.turnoEmFoco = null

    const resumo: ResumoTurno = {
      origem: atual.origem,
      modelo: this.modelo,
      pergunta: atual.pergunta,
      resposta: atual.resposta.trim(),
      ferramentas: atual.ferramentas,
      confirmacoesPedidas: atual.confirmacoesPedidas,
      confirmacoesNegadas: atual.confirmacoesNegadas,
      custoUsd,
      custoDoTurno,
      duracaoMs,
      // Prefere o turnoId do evento (o mesmo turno que gerou os tempos/tokens
      // abaixo); cai para o de `iniciar()` só quando o evento não trouxe um
      // (ex.: caminho de 'error', que não passa por 'turn-done').
      turnoId: extra?.turnoId ?? atual.turnoId,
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
        // G.17 §B: sem um único `this.atual`, o "turno em andamento" do
        // timeout é o que está em foco agora (`turnoEmFoco`) — o arnês de
        // testes manda uma mensagem por vez e espera antes da próxima, então
        // só existe um turno aberto por trás dele neste caminho.
        const atual = this.turnoEmFoco ? this.abertos.get(this.turnoEmFoco) : undefined
        resolve({
          origem: atual?.origem ?? 'teste',
          modelo: this.modelo,
          pergunta: atual?.pergunta ?? '',
          resposta: atual?.resposta.trim() ?? '',
          ferramentas: atual?.ferramentas ?? [],
          confirmacoesPedidas: atual?.confirmacoesPedidas ?? 0,
          confirmacoesNegadas: atual?.confirmacoesNegadas ?? 0,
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
