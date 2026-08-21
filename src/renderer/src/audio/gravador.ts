/**
 * Captura do microfone em PCM16 16 kHz mono — formato que o Whisper espera.
 *
 * Usa AudioWorklet (roda na thread de áudio, não trava a UI) e detecta fim de
 * fala por energia do sinal: o silêncio encerra a gravação sozinho.
 */

const TAXA = 16000
const SILENCIO_MS = 800
const MAX_MS = 30_000
const MIN_FALA_MS = 300

// Um microfone condensador aberto capta o som das caixas do PC. Em vez de um
// limiar fixo, medimos o ruído de fundo nos primeiros instantes da gravação e
// só tratamos como fala o que o supera com folga — a voz do Jean, perto do
// microfone, é muito mais forte que o vazamento do alto-falante.
const CALIBRAGEM_MS = 250
const PISO_ABSOLUTO = 0.02
const FATOR_SOBRE_RUIDO = 3

// Sem nenhuma fala detectada, encerra sozinho e descarta — evita mandar
// silêncio (ou o áudio de um vídeo) para transcrever.
const DESISTIR_SEM_FALA_MS = 2500

// Arquivo estático servido pelo próprio app: a CSP (script-src 'self') recusa
// worklets carregados de blob:.
const WORKLET_URL = './coletor-audio.js'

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
  private ruidoBase = 0
  private houveFala = false

  private deviceId: string | null = null
  private processamento = false

  constructor(
    private onNivel: (rms: number) => void,
    private onFim: (pcm16: ArrayBuffer | null) => void
  ) {}

  get ativo(): boolean {
    return this.gravando
  }

  /** Lista os microfones disponíveis (rótulos só aparecem após a permissão). */
  static async listarMicrofones(): Promise<MediaDeviceInfo[]> {
    const todos = await navigator.mediaDevices.enumerateDevices()
    return todos.filter((d) => d.kind === 'audioinput')
  }

  /** Troca o microfone e refaz o pipeline com o novo dispositivo. */
  async definirDispositivo(deviceId: string | null): Promise<void> {
    this.deviceId = deviceId
    this.desmontar()
    await this.preparar()
  }

  /** Liga/desliga o processamento do Chromium (eco, ruído, ganho). */
  async definirProcessamento(ligado: boolean): Promise<void> {
    this.processamento = ligado
    this.desmontar()
    await this.preparar()
  }

  get processamentoLigado(): boolean {
    return this.processamento
  }

  private desmontar(): void {
    this.cancelar()
    this.no?.disconnect()
    this.no = null
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    void this.contexto?.close()
    this.contexto = null
  }

  /** Pede permissão e prepara o pipeline. Chamar uma vez. */
  async preparar(): Promise<void> {
    if (this.contexto) return

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        // O Chromium tem noção própria de "padrão", que nem sempre é a do
        // Windows — por isso o dispositivo é explícito quando o Jean escolhe.
        ...(this.deviceId ? { deviceId: { exact: this.deviceId } } : {}),
        channelCount: 1,
        // Desligados por padrão. O cancelador de eco do Chromium no Windows
        // usa o áudio que o sistema está tocando como referência (loopback),
        // e essa referência pode vazar para dentro da captura — foi o que fez
        // a Mikoshi transcrever vídeos mesmo com o Jean de fone de ouvido.
        // Com fone não há eco a cancelar, então o processamento só atrapalha.
        echoCancellation: this.processamento,
        noiseSuppression: this.processamento,
        autoGainControl: this.processamento
      }
    })

    this.contexto = new AudioContext({ sampleRate: TAXA })
    await this.contexto.audioWorklet.addModule(new URL(WORKLET_URL, window.location.href).href)

    const fonte = this.contexto.createMediaStreamSource(this.stream)
    this.no = new AudioWorkletNode(this.contexto, 'coletor')
    this.no.port.onmessage = (e) => this.receber(e.data as Float32Array)
    fonte.connect(this.no)
  }

  /** Nome do dispositivo em uso, para conferência na UI. */
  dispositivoAtivo(): string | null {
    return this.stream?.getAudioTracks()[0]?.label ?? null
  }

  private receber(quadro: Float32Array): void {
    let soma = 0
    for (let i = 0; i < quadro.length; i++) soma += quadro[i] * quadro[i]
    const rms = Math.sqrt(soma / quadro.length)
    this.onNivel(rms)

    if (!this.gravando) return

    this.pedacos.push(quadro)
    const agora = performance.now()
    const decorrido = agora - this.inicioEm

    // Calibragem: os primeiros milissegundos definem o que é "fundo" agora.
    if (decorrido < CALIBRAGEM_MS) {
      this.ruidoBase = Math.max(this.ruidoBase, rms)
      return
    }

    const limiar = Math.max(PISO_ABSOLUTO, this.ruidoBase * FATOR_SOBRE_RUIDO)
    if (rms > limiar) {
      this.ultimoSomEm = agora
      this.houveFala = true
    }

    if (!this.houveFala) {
      // Ninguém falou: encerra sem mandar nada para transcrever.
      if (decorrido > DESISTIR_SEM_FALA_MS) this.descartar()
      return
    }

    const falouTempoSuficiente = decorrido > MIN_FALA_MS
    const silenciouDemais = agora - this.ultimoSomEm > SILENCIO_MS
    if (falouTempoSuficiente && silenciouDemais) this.parar()
  }

  /** Encerra sem entregar áudio (nada dito, ou só ruído de fundo). */
  private descartar(): void {
    this.cancelar()
    this.onFim(null)
  }

  async iniciar(): Promise<void> {
    await this.preparar()
    if (this.gravando) return

    if (this.contexto?.state === 'suspended') await this.contexto.resume()
    this.pedacos = []
    this.gravando = true
    this.ruidoBase = 0
    this.houveFala = false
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
    if (duracaoMs < MIN_FALA_MS || !this.houveFala) {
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
