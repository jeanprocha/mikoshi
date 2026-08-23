/**
 * Captura do microfone em PCM16 16 kHz mono — formato que o Whisper espera.
 *
 * Usa AudioWorklet (roda na thread de áudio, não trava a UI) e detecta fim de
 * fala por energia do sinal: o silêncio encerra a gravação sozinho.
 *
 * Dois modos:
 * - explícito: o Jean aperta Ctrl+Espaço (ou o botão) e fala.
 * - ambiente (escuta contínua): o gravador vigia o microfone o tempo todo e,
 *   quando surge fala, captura a frase inteira e entrega para o main decidir
 *   se começava com "Mikoshi". É a wake word — sem serviço externo: o próprio
 *   Whisper local reconhece o nome.
 */

const TAXA = 16000
const SILENCIO_MS = 800
const MAX_MS = 30_000
const MIN_FALA_MS = 300

// Um microfone condensador aberto capta o som das caixas do PC. Em vez de um
// limiar fixo, medimos o ruído de fundo e só tratamos como fala o que o supera
// com folga — a voz do Jean, perto do microfone, é muito mais forte que o
// vazamento do alto-falante.
const CALIBRAGEM_MS = 250
const PISO_ABSOLUTO = 0.02
const FATOR_SOBRE_RUIDO = 3

// Sem nenhuma fala detectada, encerra sozinho e descarta — evita mandar
// silêncio (ou o áudio de um vídeo) para transcrever.
const DESISTIR_SEM_FALA_MS = 2500

// Escuta contínua: guarda os últimos quadros para não perder a primeira sílaba
// (a fala já começou quando a energia cruza o limiar), e exige um mínimo de
// voz sustentada para não transcrever cada clique de teclado.
const PRE_ROLO_QUADROS = 40 // ~320 ms a 128 amostras/quadro
const MIN_QUADROS_FALA_AMBIENTE = 25 // ~200 ms de voz de verdade
const EMA_RUIDO = 0.05

// Arquivo estático servido pelo próprio app: a CSP (script-src 'self') recusa
// worklets carregados de blob:.
const WORKLET_URL = './coletor-audio.js'

type Modo = 'explicito' | 'ambiente'

export class Gravador {
  private contexto: AudioContext | null = null
  private stream: MediaStream | null = null
  private no: AudioWorkletNode | null = null
  private pedacos: Float32Array[] = []
  private gravando = false
  private modo: Modo = 'explicito'
  private ultimoSomEm = 0
  private inicioEm = 0
  private timer: number | null = null
  private ruidoBase = 0
  private houveFala = false
  private quadrosDeFala = 0

  private escuta = false
  private ruidoAmbiente = 0
  private preRolo: Float32Array[] = []

  private deviceId: string | null = null
  private processamento = false

  constructor(
    /**
     * `bandas` é um proxy BARATO de grave/agudo (taxa de cruzamento por
     * zero: mais cruzamentos ≈ conteúdo mais agudo), não uma FFT — o
     * suficiente para o orb do HUD reagir (docs/G1-HUD.md), sem abrir mão da
     * simplicidade do worklet atual, que só entrega o quadro de amostras.
     */
    private onNivel: (rms: number, bandas: { grave: number; agudo: number }) => void,
    /** Gravação explícita encerrada (null = nada aproveitável). */
    private onFim: (pcm16: ArrayBuffer | null) => void,
    /** Frase captada pela escuta contínua. */
    private onFala: (pcm16: ArrayBuffer) => void
  ) {}

  /** Há uma gravação explícita em andamento? */
  get ativo(): boolean {
    return this.gravando && this.modo === 'explicito'
  }

  get escutando(): boolean {
    return this.escuta
  }

  /** Lista os microfones disponíveis (rótulos só aparecem após a permissão). */
  static async listarMicrofones(): Promise<MediaDeviceInfo[]> {
    const todos = await navigator.mediaDevices.enumerateDevices()
    return todos.filter((d) => d.kind === 'audioinput')
  }

  /** Troca o microfone e refaz o pipeline com o novo dispositivo. */
  async definirDispositivo(deviceId: string | null): Promise<void> {
    this.deviceId = deviceId
    await this.remontar()
  }

  /** Liga/desliga o processamento do Chromium (eco, ruído, ganho). */
  async definirProcessamento(ligado: boolean): Promise<void> {
    this.processamento = ligado
    await this.remontar()
  }

  get processamentoLigado(): boolean {
    return this.processamento
  }

  /** Liga a escuta contínua (wake word). */
  async ligarEscuta(): Promise<void> {
    await this.preparar()
    if (this.contexto?.state === 'suspended') await this.contexto.resume()
    this.escuta = true
    this.ruidoAmbiente = 0
    this.preRolo = []
  }

  desligarEscuta(): void {
    this.escuta = false
    this.preRolo = []
    if (this.gravando && this.modo === 'ambiente') this.cancelar()
  }

  private async remontar(): Promise<void> {
    const estavaEscutando = this.escuta
    this.desmontar()
    await this.preparar()
    if (estavaEscutando) await this.ligarEscuta()
  }

  private desmontar(): void {
    this.cancelar()
    this.escuta = false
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
    let cruzamentos = 0
    for (let i = 0; i < quadro.length; i++) {
      soma += quadro[i] * quadro[i]
      if (i > 0 && (quadro[i] >= 0) !== (quadro[i - 1] >= 0)) cruzamentos++
    }
    const rms = Math.sqrt(soma / quadro.length)
    // Taxa de cruzamento por zero normalizada: perto de 0 = grave (voz),
    // perto de 1 = agudo (consoantes, sibilantes). Sem fala (rms baixo) os
    // dois ficam a 0 — não faz sentido "colorir" silêncio.
    const zcr = quadro.length > 1 ? Math.min(1, (cruzamentos / (quadro.length - 1)) * 4) : 0
    this.onNivel(rms, { grave: rms * (1 - zcr), agudo: rms * zcr })

    if (!this.gravando) {
      if (this.escuta) this.vigiar(quadro, rms)
      return
    }

    this.pedacos.push(quadro)
    const agora = performance.now()
    const decorrido = agora - this.inicioEm

    // Calibragem (só no modo explícito): os primeiros milissegundos definem o
    // que é "fundo" agora. No ambiente o piso já vem da vigilância.
    if (this.modo === 'explicito' && decorrido < CALIBRAGEM_MS) {
      this.ruidoBase = Math.max(this.ruidoBase, rms)
      return
    }

    const limiar = Math.max(PISO_ABSOLUTO, this.ruidoBase * FATOR_SOBRE_RUIDO)
    if (rms > limiar) {
      this.ultimoSomEm = agora
      this.houveFala = true
      this.quadrosDeFala++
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

  /**
   * Escuta contínua: acompanha o ruído de fundo e dispara uma captura assim
   * que surge fala. Só o que está abaixo do limiar atualiza o piso — a voz
   * não pode inflar a medida do próprio fundo.
   */
  private vigiar(quadro: Float32Array, rms: number): void {
    this.preRolo.push(quadro)
    if (this.preRolo.length > PRE_ROLO_QUADROS) this.preRolo.shift()

    if (this.ruidoAmbiente === 0) {
      this.ruidoAmbiente = rms
      return
    }
    const limiar = Math.max(PISO_ABSOLUTO, this.ruidoAmbiente * FATOR_SOBRE_RUIDO)
    if (rms <= limiar) {
      this.ruidoAmbiente = this.ruidoAmbiente * (1 - EMA_RUIDO) + rms * EMA_RUIDO
      return
    }

    this.comecarCaptura('ambiente', this.preRolo)
    this.preRolo = []
  }

  private comecarCaptura(modo: Modo, semente: Float32Array[] = []): void {
    this.modo = modo
    this.pedacos = [...semente]
    this.gravando = true
    this.houveFala = modo === 'ambiente' // no ambiente foi a fala que disparou
    this.quadrosDeFala = 0
    this.ruidoBase = modo === 'ambiente' ? this.ruidoAmbiente : 0
    this.inicioEm = performance.now()
    this.ultimoSomEm = this.inicioEm
    this.timer = window.setTimeout(() => this.parar(), MAX_MS)
  }

  /** Encerra sem entregar áudio (nada dito, ou só ruído de fundo). */
  private descartar(): void {
    const modo = this.modo
    this.cancelar()
    if (modo === 'explicito') this.onFim(null)
  }

  /** Gravação explícita (Ctrl+Espaço / botão). Interrompe captura ambiente em curso. */
  async iniciar(): Promise<void> {
    await this.preparar()
    if (this.gravando) {
      if (this.modo === 'explicito') return
      this.cancelar()
    }
    if (this.contexto?.state === 'suspended') await this.contexto.resume()
    this.comecarCaptura('explicito')
  }

  /** Encerra e entrega o áudio; no modo explícito devolve null se não houve fala. */
  parar(): void {
    if (!this.gravando) return
    const modo = this.modo
    this.gravando = false
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }

    const total = this.pedacos.reduce((n, p) => n + p.length, 0)
    const duracaoMs = (total / TAXA) * 1000
    const curtaDemais = duracaoMs < MIN_FALA_MS || !this.houveFala
    const soRuido = modo === 'ambiente' && this.quadrosDeFala < MIN_QUADROS_FALA_AMBIENTE
    if (curtaDemais || soRuido) {
      this.pedacos = []
      if (modo === 'explicito') this.onFim(null)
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

    if (modo === 'ambiente') this.onFala(pcm.buffer)
    else this.onFim(pcm.buffer)
  }

  cancelar(): void {
    this.gravando = false
    this.modo = 'explicito'
    this.pedacos = []
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }
}
