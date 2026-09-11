/**
 * Fila de reprodução da fala da Mikoshi.
 *
 * O TTS entrega uma sentença por vez; a fila garante que toquem em ordem,
 * sem sobreposição, e que um barge-in silencie tudo na hora.
 *
 * G.10.1 (docs/G10-CONVERSA.md §10.1) acrescentou o MODO CORTADO POR TURNO:
 * até 2026-09-09, `silenciar()` esvaziava a fila e parava o que estava
 * tocando, mas não deixava marca nenhuma — um áudio que já estivesse a
 * caminho do main para o renderer (a viagem passa por sidecar Python e IPC,
 * nada disso é instantâneo) ainda era enfileirado e tocava alguns segundos
 * DEPOIS do corte, como se ela tivesse voltado a falar sozinha. Agora
 * `silenciar(turnoId)` marca aquele turno como cortado, e `enfileirar`
 * recusa qualquer áudio que chegue depois com o MESMO `turnoId` — um turno
 * NOVO (id diferente, ver `novoTurnoDeVoz` em index.ts) nunca é afetado, o
 * que é o que mantém o "Oi?" do wake word e a resposta do turno seguinte
 * funcionando normalmente depois de um corte.
 *
 * G.10.3 (§10.3) acrescentou o aviso de volta: quando uma sentença termina
 * de tocar POR CONTA PRÓPRIA (nunca quando é cortada à força), `tocar()`
 * chama `onSentencaTocada` — é como o main fica sabendo o que foi
 * REALMENTE ouvido, para truncar o que o modelo acredita ter dito.
 */

/** Um item da fila: o áudio, o turno a que pertence (10.1) e o texto que fala (10.3). */
type ItemFala = { audio: ArrayBuffer; turnoId: string; sentenca: string }

/**
 * A vez (2026-09-10, "ela continua me cortando"): antes de COMEÇAR uma
 * resposta, o reprodutor espera o Jean terminar a frase que estiver no meio.
 * Teto para ruído que pareça fala (vídeo, outra pessoa) nunca calá-la.
 */
const ESPERA_VEZ_MAX_MS = 6000
const ESPERA_VEZ_PASSO_MS = 50

export class Reprodutor {
  private contexto: AudioContext | null = null
  private fila: ItemFala[] = []
  private tocandoAgora: AudioBufferSourceNode | null = null
  /**
   * `true` só entre o `.stop()` forçado (dentro de `silenciar`) e o
   * `onended` que ele dispara. A Web Audio API não distingue "acabou
   * sozinho" de "mandaram parar" — os dois disparam `onended` — então esta
   * flag é o que permite `tocar()` saber qual dos dois foi, para nunca
   * reportar como "ouvida" uma sentença que foi cortada no meio.
   */
  private paradaForcada = false
  private ocupado = false
  /** Dentro de `consumir`, esperando a vez (ver `esperarVez`) — ainda não começou a falar. */
  private aguardandoVez = false
  /** Muda a cada `silenciar`: o consumidor que estava esperando a vez descobre que foi cortado e morre. */
  private epoca = 0
  /** `performance.now()` da última vez que ela parou de falar (0 = nunca falou) — vai para `esperarVez`, que separa com isto uma fala nova do Jean do eco da própria voz dela. */
  private paradoEm = 0
  private mudo = false
  /**
   * O `turnoId` do último corte (10.1) — `enfileirar` recusa áudio deste
   * turno específico a partir daqui. `null` = nenhum corte pendente.
   */
  private turnoCortado: string | null = null
  /** Só para o HUD ler o nível da fala dela — não afeta o áudio (ver amostrar()). */
  private analyser: AnalyserNode | null = null
  private dadosFreq: Uint8Array<ArrayBuffer> | null = null

  constructor(
    private onFalandoMudou: (falando: boolean) => void,
    /**
     * G.10.3: avisa que uma sentença tocou até o FIM. Opcional porque o
     * teste seco (`scripts/testar-barge-in.mjs`) e qualquer uso que não
     * precise da confirmação (nenhum hoje, mas o tipo não deveria obrigar)
     * podem construir o Reprodutor sem ele.
     */
    private onSentencaTocada?: (turnoId: string, sentenca: string) => void,
    /**
     * 2026-09-10: devolve true enquanto o Jean está no meio de uma frase
     * (useMikoshiRuntime.ts decide, com o gravador; recebe quando ela parou
     * de falar pela última vez). Consultado só antes de
     * COMEÇAR a falar — nunca entre sentenças da mesma resposta, onde o que o
     * microfone ouve é o eco dela. Opcional: sem ele, fala na hora.
     */
    private esperarVez?: (parouDeFalarEm: number) => boolean
  ) {}

  /** Esperando a vez ainda não é falar: o main não pode tratar a frase do Jean como interrupção de uma resposta que nem começou. */
  get falando(): boolean {
    return this.ocupado && !this.aguardandoVez
  }
  definirMudo(mudo: boolean): void {
    this.mudo = mudo
    if (mudo) this.silenciar()
  }

  /** Recusa áudio do turno cortado (10.1); turno NOVO (id diferente) sempre passa. */
  enfileirar(audio: ArrayBuffer, turnoId: string, sentenca: string): void {
    if (this.mudo) return
    if (turnoId === this.turnoCortado) return
    this.fila.push({ audio, turnoId, sentenca })
    if (!this.ocupado) void this.consumir()
  }

  /**
   * Corta a fala imediatamente e esvazia a fila (barge-in, mudo, interromper).
   *
   * `turnoId`, quando informado, é o turno que está sendo cortado de
   * verdade (10.1) — liga a recusa em `enfileirar` para aquele id
   * especificamente. Omitir (mudo, nova conversa) só para o áudio atual e
   * esvazia a fila, sem marcar nenhum turno como cortado — não há turno
   * "voltando sozinho" nesses casos, então não há nada para recusar depois.
   */
  silenciar(turnoId?: string): void {
    this.epoca++
    if (turnoId !== undefined) this.turnoCortado = turnoId
    this.fila = []
    if (this.tocandoAgora) {
      this.paradaForcada = true
      try {
        this.tocandoAgora.stop()
      } catch {
        // já havia terminado
      }
      this.tocandoAgora = null
    }
    if (this.ocupado) {
      const jaAvisou = !this.aguardandoVez
      this.ocupado = false
      this.aguardandoVez = false
      if (jaAvisou) {
        this.paradoEm = performance.now()
        this.onFalandoMudou(false)
      }
    }
  }

  private async consumir(): Promise<void> {
    this.ocupado = true
    if (this.esperarVez) {
      const epoca = this.epoca
      this.aguardandoVez = true
      await this.aguardarVez(epoca)
      // Cortado (ou mudo) durante a espera: `silenciar` já zerou o estado, e
      // um consumidor novo pode estar rodando — este morre aqui.
      if (epoca !== this.epoca) return
      this.aguardandoVez = false
      if (this.fila.length === 0 || this.mudo) {
        this.ocupado = false
        return
      }
    }
    this.onFalandoMudou(true)

    while (this.fila.length > 0 && !this.mudo) {
      const item = this.fila.shift()!
      try {
        await this.tocar(item)
      } catch {
        // um trecho corrompido não pode travar a fila
      }
    }

    this.ocupado = false
    this.paradoEm = performance.now()
    this.onFalandoMudou(false)
  }

  private async aguardarVez(epoca: number): Promise<void> {
    const inicio = Date.now()
    while (epoca === this.epoca && this.esperarVez?.(this.paradoEm) && Date.now() - inicio < ESPERA_VEZ_MAX_MS) {
      await new Promise((r) => setTimeout(r, ESPERA_VEZ_PASSO_MS))
    }
  }

  private async tocar(item: ItemFala): Promise<void> {
    this.contexto ??= new AudioContext()
    if (this.contexto.state === 'suspended') await this.contexto.resume()
    if (!this.analyser) {
      this.analyser = this.contexto.createAnalyser()
      this.analyser.fftSize = 256
      this.analyser.connect(this.contexto.destination)
      this.dadosFreq = new Uint8Array(this.analyser.frequencyBinCount)
    }

    const buffer = await this.contexto.decodeAudioData(item.audio.slice(0))
    return new Promise<void>((resolve) => {
      const fonte = this.contexto!.createBufferSource()
      fonte.buffer = buffer
      fonte.connect(this.analyser!)
      this.paradaForcada = false
      fonte.onended = () => {
        if (this.tocandoAgora === fonte) this.tocandoAgora = null
        // Só conta como "ouvida" (10.3) quando terminou por conta própria —
        // um corte também dispara onended (comentário da classe), e
        // reportar aquela sentença como ouvida mentiria para o modelo
        // sobre o que o Jean realmente escutou.
        if (!this.paradaForcada) this.onSentencaTocada?.(item.turnoId, item.sentenca)
        resolve()
      }
      this.tocandoAgora = fonte
      fonte.start()
    })
  }

  /**
   * Nível atual da fala dela, para o orb do HUD reagir (docs/G1-HUD.md).
   * Bandas grave/agudo por FFT de verdade (ao contrário do proxy do
   * microfone em gravador.ts) — aqui é de graça, o `AnalyserNode` já faz.
   */
  amostrar(): { nivel: number; grave: number; agudo: number } {
    if (!this.analyser || !this.dadosFreq || !this.ocupado) return { nivel: 0, grave: 0, agudo: 0 }
    this.analyser.getByteFrequencyData(this.dadosFreq)
    const corte = Math.floor(this.dadosFreq.length / 3)
    let grave = 0
    let agudo = 0
    for (let i = 0; i < this.dadosFreq.length; i++) {
      if (i < corte) grave += this.dadosFreq[i]
      else agudo += this.dadosFreq[i]
    }
    grave = grave / corte / 255
    agudo = agudo / (this.dadosFreq.length - corte) / 255
    return { nivel: Math.min(1, (grave + agudo) / 1.4), grave, agudo }
  }
}
