/**
 * Escuta o áudio que o PC está tocando, sob demanda da própria Mikoshi.
 *
 * Não fica ligado o tempo todo nem depende de o Jean apertar nada: quando ele
 * pergunta "que música é essa?", o agente chama a ferramenta `ouvir_o_pc` e
 * isto aqui grava alguns segundos e devolve.
 *
 * Privacidade: só captura durante a janela pedida, o indicador acende na UI
 * enquanto isso, e nada é mantido depois de entregue.
 */

const TAXA = 16000
const WORKLET_URL = './coletor-audio.js'

export class OuvinteDoPc {
  private capturando = false

  constructor(private onNivel: (rms: number) => void) {}

  get ativo(): boolean {
    return this.capturando
  }

  /** Grava o som do sistema por `segundos` e devolve PCM16 16 kHz mono. */
  async capturar(segundos: number): Promise<ArrayBuffer | null> {
    if (this.capturando) return null
    this.capturando = true

    let stream: MediaStream | null = null
    let contexto: AudioContext | null = null

    try {
      // O Electron responde com o áudio do sistema; o vídeo vem junto por
      // exigência da API e é descartado na hora.
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
      stream.getVideoTracks().forEach((t) => {
        t.stop()
        stream!.removeTrack(t)
      })
      if (stream.getAudioTracks().length === 0) {
        throw new Error('o Windows não entregou o áudio do sistema')
      }

      contexto = new AudioContext({ sampleRate: TAXA })
      await contexto.audioWorklet.addModule(new URL(WORKLET_URL, window.location.href).href)

      const pedacos: Float32Array[] = []
      const fonte = contexto.createMediaStreamSource(stream)
      const no = new AudioWorkletNode(contexto, 'coletor')
      no.port.onmessage = (e) => {
        const quadro = e.data as Float32Array
        pedacos.push(quadro)
        let soma = 0
        for (let i = 0; i < quadro.length; i++) soma += quadro[i] * quadro[i]
        this.onNivel(Math.sqrt(soma / quadro.length))
      }
      fonte.connect(no)

      await new Promise((r) => setTimeout(r, segundos * 1000))
      no.disconnect()

      const total = pedacos.reduce((n, p) => n + p.length, 0)
      if (total < TAXA / 2) return null

      const pcm = new Int16Array(total)
      let pos = 0
      let pico = 0
      for (const p of pedacos) {
        for (let i = 0; i < p.length; i++) {
          const v = Math.max(-1, Math.min(1, p[i]))
          pico = Math.max(pico, Math.abs(v))
          pcm[pos++] = v < 0 ? v * 0x8000 : v * 0x7fff
        }
      }

      // Silêncio absoluto: não vale transcrever.
      return pico < 0.005 ? null : pcm.buffer
    } finally {
      this.capturando = false
      this.onNivel(0)
      stream?.getTracks().forEach((t) => t.stop())
      void contexto?.close()
    }
  }
}
