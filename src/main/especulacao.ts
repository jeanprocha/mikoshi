/**
 * G.10.9 (docs/G10-CONVERSA.md §10.9) — "começar a pensar antes de ele
 * terminar": o estado e a DECISÃO de disparar um turno adiantado a partir do
 * texto parcial de uma fala EXPLÍCITA (Ctrl+Espaço — os pedaços de ~1s que
 * `gravador.ts` já manda por `voz:audio-parcial`, fase 8a).
 *
 * Escopo: só a fala EXPLÍCITA. Na escuta AMBIENTE (G.10.6) ainda não se sabe
 * se aquilo é PARA ELA (vídeo, outra pessoa, ele pensando alto) até
 * `EscutaService.processar` decidir — especular ali seria disparar um turno
 * antes até de saber se algum turno deveria existir. `index.ts` só chama
 * este arquivo a partir do canal `voz:audio-parcial`, nunca de `voz:ambiente`.
 *
 * Critério de disparo: o texto FIXADO estabiliza (dois pedaços PARCIAIS
 * seguidos, da MESMA fala, com o mesmo texto — ele fez uma pausa maior que
 * um pedaço sem terminar de falar) e já tem tamanho mínimo
 * (`minCaracteres`, padrão 12: abaixo disso um texto fixado costuma ser
 * início de frase truncado — "abre o" — não uma frase que valha o risco de
 * especular; tempo de fala não entrou como critério separado porque, na
 * prática, um texto deste tamanho quase nunca sai num pedaço só de ~1s).
 *
 * Se a fala continuar e o texto mudar — ou o texto FINAL sair diferente do
 * que foi especulado —, a especulação é CANCELADA: quem chama (`index.ts`)
 * é quem sabe cortar de verdade (`cortar()`, G.10.1), este arquivo só avisa
 * que precisa.
 *
 * Extraído de `index.ts` (que importa `electron` e só roda dentro de um
 * processo Electron de verdade) para ser testável sozinho, sem GPU nem
 * sidecar nem agente — mesma separação de `falaOuvida.ts`/`escuta.ts`.
 * `index.ts` decide O QUE FAZER com cada resultado (mandar ao agente, cortar
 * o turno errado); esta classe só decide QUANDO.
 */

export type ResultadoParcial =
  | { tipo: 'nada' }
  | { tipo: 'disparar'; texto: string }
  | { tipo: 'cancelar'; textoAnterior: string; tempoAteCancelarMs: number }

export type ResultadoFinal =
  | { tipo: 'sem-especulacao' }
  | { tipo: 'aproveitada'; ganhoMs: number }
  | { tipo: 'cancelada'; textoEspeculado: string; tempoAteCancelarMs: number }

type EmVoo = { audioId: string; texto: string; iniciadoEm: number }

type Opcoes = {
  /** Mesma normalização de sempre (`chamado.ts`, `normalizar`) — reusada, não reimplementada: comparar sem acento/pontuação evita reagir a diferença de grafia do Whisper que não muda o sentido. */
  normalizar: (texto: string) => string
  /** Abaixo disto (caracteres), o texto fixado não dispara — ver o comentário do arquivo. */
  minCaracteres?: number
  /**
   * 2026-09-10 (costura.ts): um texto estável que ainda assim PARECE
   * inacabado ("tem uma pasta chamada...") não dispara — era a pausa de
   * hesitação do Jean virando turno. Opcional: sem ele, qualquer texto
   * estável dispara (o comportamento de antes).
   */
  podeDisparar?: (texto: string) => boolean
  /** Injetável para teste; produção usa `Date.now`. */
  agora?: () => number
}

const MIN_CARACTERES_PADRAO = 12

export class EspeculacaoDeTurno {
  private emVoo: EmVoo | null = null
  /** O último pedaço parcial visto desta fala — dois pedaços SEGUIDOS com o mesmo texto é o que conta como "estabilizou". */
  private ultimoParcialEstavel: { audioId: string; texto: string } | null = null
  private readonly minCaracteres: number
  private readonly podeDisparar: (texto: string) => boolean
  private readonly normalizarTexto: (t: string) => string
  private readonly agora: () => number

  constructor(opts: Opcoes) {
    this.minCaracteres = opts.minCaracteres ?? MIN_CARACTERES_PADRAO
    this.podeDisparar = opts.podeDisparar ?? (() => true)
    this.normalizarTexto = opts.normalizar
    this.agora = opts.agora ?? Date.now
  }

  /** A especulação em voo agora, se houver — só leitura (index.ts usa para decidir o que fazer quando a transcrição do bloco final falha e não há como chamar `resolverFinal`). */
  get emVooAgora(): Readonly<EmVoo> | null {
    return this.emVoo
  }

  /**
   * Chamado a cada pedaço PARCIAL (não-final) de uma fala explícita.
   * `audioId` é o `id` do `Gravador` para esta fala — nunca mistura
   * especulação de uma fala com pedaço de outra.
   */
  avaliarParcial(audioId: string, textoParcial: string): ResultadoParcial {
    const texto = textoParcial.trim()
    if (!texto) return { tipo: 'nada' }

    // Fala nova (id diferente): qualquer rastro de uma fala anterior que não
    // tenha sido resolvida no `resolverFinal` dela (pânico cancelando a
    // gravação no meio, por exemplo) é lixo — os dois estados são POR FALA,
    // nunca cumulativos entre falas diferentes.
    if (this.ultimoParcialEstavel && this.ultimoParcialEstavel.audioId !== audioId) {
      this.ultimoParcialEstavel = null
    }
    if (this.emVoo && this.emVoo.audioId !== audioId) this.emVoo = null

    if (this.emVoo) {
      if (this.normalizarTexto(texto) === this.normalizarTexto(this.emVoo.texto)) return { tipo: 'nada' }
      const resultado: ResultadoParcial = {
        tipo: 'cancelar',
        textoAnterior: this.emVoo.texto,
        tempoAteCancelarMs: this.agora() - this.emVoo.iniciadoEm
      }
      this.emVoo = null
      this.ultimoParcialEstavel = { audioId, texto } // este pedaço é o novo ponto de partida da estabilização
      return resultado
    }

    if (
      this.ultimoParcialEstavel?.audioId === audioId &&
      this.normalizarTexto(this.ultimoParcialEstavel.texto) === this.normalizarTexto(texto)
    ) {
      if (texto.length < this.minCaracteres) return { tipo: 'nada' }
      // Estável, mas pendurado: pausa de hesitação, não fim — sem `emVoo`,
      // nada fica para `resolverFinal` julgar (ver `podeDisparar`).
      if (!this.podeDisparar(texto)) return { tipo: 'nada' }
      this.emVoo = { audioId, texto, iniciadoEm: this.agora() }
      return { tipo: 'disparar', texto }
    }

    this.ultimoParcialEstavel = { audioId, texto }
    return { tipo: 'nada' }
  }

  /**
   * Chamado quando o bloco FINAL de uma fala chega, com o texto definitivo
   * (string vazia se a transcrição saiu vazia). Resolve QUALQUER
   * especulação em voo desta MESMA fala — nunca deixa uma pendurada.
   */
  resolverFinal(audioId: string, textoFinal: string): ResultadoFinal {
    if (this.emVoo?.audioId !== audioId) return { tipo: 'sem-especulacao' }
    const especulacao = this.emVoo
    this.emVoo = null
    const texto = textoFinal.trim()
    if (texto && this.normalizarTexto(texto) === this.normalizarTexto(especulacao.texto)) {
      return { tipo: 'aproveitada', ganhoMs: this.agora() - especulacao.iniciadoEm }
    }
    return {
      tipo: 'cancelada',
      textoEspeculado: especulacao.texto,
      tempoAteCancelarMs: this.agora() - especulacao.iniciadoEm
    }
  }

  /**
   * Descarta uma especulação em voo sem julgar acerto/erro — usado quando
   * `index.ts` sabe, por outro motivo (a própria transcrição do bloco final
   * falhou), que não há como chamar `resolverFinal` com um texto de
   * verdade. Idempotente: chamar para um `audioId` que não é o da
   * especulação atual não faz nada.
   */
  descartar(audioId: string): void {
    if (this.emVoo?.audioId === audioId) this.emVoo = null
  }
}
