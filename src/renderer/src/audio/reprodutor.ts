/**
 * Fila de reprodução da fala da Mikoshi.
 *
 * O TTS entrega uma sentença por vez; a fila garante que toquem em ordem,
 * sem sobreposição, e que um barge-in silencie tudo na hora.
 */

export class Reprodutor {
  private contexto: AudioContext | null = null
  private fila: ArrayBuffer[] = []
  private tocandoAgora: AudioBufferSourceNode | null = null
  private ocupado = false
  private mudo = false
  /** Só para o HUD ler o nível da fala dela — não afeta o áudio (ver amostrar()). */
  private analyser: AnalyserNode | null = null
  private dadosFreq: Uint8Array<ArrayBuffer> | null = null

  constructor(private onFalandoMudou: (falando: boolean) => void) {}

  get falando(): boolean {
    return this.ocupado
  }

  definirMudo(mudo: boolean): void {
    this.mudo = mudo
    if (mudo) this.silenciar()
  }

  enfileirar(audio: ArrayBuffer): void {
    if (this.mudo) return
    this.fila.push(audio)
    if (!this.ocupado) void this.consumir()
  }

  /** Corta a fala imediatamente e esvazia a fila (barge-in, mudo, interromper). */
  silenciar(): void {
    this.fila = []
    if (this.tocandoAgora) {
      try {
        this.tocandoAgora.stop()
      } catch {
        // já havia terminado
      }
      this.tocandoAgora = null
    }
    if (this.ocupado) {
      this.ocupado = false
      this.onFalandoMudou(false)
    }
  }

  private async consumir(): Promise<void> {
    this.ocupado = true
    this.onFalandoMudou(true)

    while (this.fila.length > 0 && !this.mudo) {
      const dados = this.fila.shift()!
      try {
        await this.tocar(dados)
      } catch {
        // um trecho corrompido não pode travar a fila
      }
    }

    this.ocupado = false
    this.onFalandoMudou(false)
  }

  private async tocar(dados: ArrayBuffer): Promise<void> {
    this.contexto ??= new AudioContext()
    if (this.contexto.state === 'suspended') await this.contexto.resume()
    if (!this.analyser) {
      this.analyser = this.contexto.createAnalyser()
      this.analyser.fftSize = 256
      this.analyser.connect(this.contexto.destination)
      this.dadosFreq = new Uint8Array(this.analyser.frequencyBinCount)
    }

    const buffer = await this.contexto.decodeAudioData(dados.slice(0))
    return new Promise<void>((resolve) => {
      const fonte = this.contexto!.createBufferSource()
      fonte.buffer = buffer
      fonte.connect(this.analyser!)
      fonte.onended = () => {
        if (this.tocandoAgora === fonte) this.tocandoAgora = null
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
