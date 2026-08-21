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

    const buffer = await this.contexto.decodeAudioData(dados.slice(0))
    return new Promise<void>((resolve) => {
      const fonte = this.contexto!.createBufferSource()
      fonte.buffer = buffer
      fonte.connect(this.contexto!.destination)
      fonte.onended = () => {
        if (this.tocandoAgora === fonte) this.tocandoAgora = null
        resolve()
      }
      this.tocandoAgora = fonte
      fonte.start()
    })
  }
}
