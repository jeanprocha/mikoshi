/**
 * Captura do microfone em PCM16 16 kHz mono — formato que o Whisper espera.
 *
 * Usa AudioWorklet (roda na thread de áudio, não trava a UI) e detecta fim de
 * fala por energia do sinal: o silêncio encerra a gravação sozinho.
 */

const TAXA = 16000
const SILENCIO_MS = 700
const LIMITE_SILENCIO = 0.012 // RMS abaixo disso conta como silêncio
const MAX_MS = 30_000
const MIN_FALA_MS = 300

// O worklet só empacota os quadros; a decisão de parar fica no lado principal.
const WORKLET = `
class Coletor extends AudioWorkletProcessor {
  process(entradas) {
    const canal = entradas[0]?.[0]
    if (canal && canal.length) {
      this.port.postMessage(new Float32Array(canal))
    }
    return true
  }
}
registerProcessor('coletor', Coletor)
`

export type EstadoGravacao = 'ocioso' | 'gravando'

export class Gravador {
  private contexto: AudioContext | null = null
  private stream: MediaStream | null = null
  private no: AudioWorkletNode | null = null
  private pedacos: Float32Array[] = []
  private gravando = false
  private ultimoSomEm = 0
  private inicioEm = 0
  private timer: number | null = null

  constructor(
    private onNivel: (rms: number) => void,
    private onFim: (pcm16: ArrayBuffer | null) => void
  ) {}

  get ativo(): boolean {
    return this.gravando
  }

  /** Pede permissão e prepara o pipeline. Chamar uma vez. */
  async preparar(): Promise<void> {
    if (this.contexto) return

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    })

    this.contexto = new AudioContext({ sampleRate: TAXA })
    const blob = new Blob([WORKLET], { type: 'application/javascript' })
    await this.contexto.audioWorklet.addModule(URL.createObjectURL(blob))

    const fonte = this.contexto.createMediaStreamSource(this.stream)
    this.no = new AudioWorkletNode(this.contexto, 'coletor')
    this.no.port.onmessage = (e) => this.receber(e.data as Float32Array)
    fonte.connect(this.no)
  }

  private receber(quadro: Float32Array): void {
    let soma = 0
    for (let i = 0; i < quadro.length; i++) soma += quadro[i] * quadro[i]
    const rms = Math.sqrt(soma / quadro.length)
    this.onNivel(rms)

    if (!this.gravando) return

    this.pedacos.push(quadro)
    const agora = performance.now()
    if (rms > LIMITE_SILENCIO) this.ultimoSomEm = agora

    const falouTempoSuficiente = agora - this.inicioEm > MIN_FALA_MS
    const silenciouDemais = agora - this.ultimoSomEm > SILENCIO_MS
    if (falouTempoSuficiente && silenciouDemais) this.parar()
  }

  async iniciar(): Promise<void> {
    await this.preparar()
    if (this.gravando) return

    if (this.contexto?.state === 'suspended') await this.contexto.resume()
    this.pedacos = []
    this.gravando = true
    this.inicioEm = performance.now()
    this.ultimoSomEm = this.inicioEm
    this.timer = window.setTimeout(() => this.parar(), MAX_MS)
  }

  /** Encerra e entrega o áudio; devolve null se não houve fala aproveitável. */
  parar(): void {
    if (!this.gravando) return
    this.gravando = false
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }

    const total = this.pedacos.reduce((n, p) => n + p.length, 0)
    const duracaoMs = (total / TAXA) * 1000
    if (duracaoMs < MIN_FALA_MS) {
      this.pedacos = []
      this.onFim(null)
      return
    }

    const junto = new Float32Array(total)
    let pos = 0
    for (const p of this.pedacos) {
      junto.set(p, pos)
      pos += p.length
    }
    this.pedacos = []

    const pcm = new Int16Array(total)
    for (let i = 0; i < total; i++) {
      const v = Math.max(-1, Math.min(1, junto[i]))
      pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff
    }
    this.onFim(pcm.buffer)
  }

  cancelar(): void {
    this.gravando = false
    this.pedacos = []
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }
}
