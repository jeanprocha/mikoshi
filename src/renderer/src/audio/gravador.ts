/**
 * Captura do microfone em PCM16 16 kHz mono — formato que o Whisper espera.
 *
 * Usa AudioWorklet (roda na thread de áudio, não trava a UI) e detecta fim de
 * fala HÍBRIDO (G.10.7, docs/G10-CONVERSA.md §10.7): a energia continua
 * sendo o gatilho barato — um silêncio CURTO (SILENCIO_CURTO_MS) é só a
 * pergunta "talvez ele tenha terminado?" — mas quem decide de verdade é o
 * Smart Turn v2 (sidecar, `detectorFimDeTurno`, injetado pelo chamador via
 * IPC): "sim" corta, "não" continua gravando até o PRÓXIMO silêncio. Um teto
 * absoluto (TETO_ESPERA_SEMANTICA_MS) nunca deixa a espera travar. Sem
 * detector injetado, ou se ele falhar uma vez nesta gravação, cai
 * inteiramente no comportamento antigo — só energia, SILENCIO_MS — a voz
 * nunca pode parar de funcionar por causa disto.
 *
 * Dois modos:
 * - explícito: o Jean aperta Ctrl+Espaço (ou o botão) e fala.
 * - ambiente (escuta contínua): o gravador vigia o microfone o tempo todo e,
 *   quando surge fala, captura a frase inteira e entrega para o main decidir
 *   se começava com "Mikoshi". É a wake word — sem serviço externo: o próprio
 *   Whisper local reconhece o nome.
 *
 * G.10.9/G.10.10 (docs/G10-CONVERSA.md §10.9/§10.10) acrescentaram dois
 * CALLBACKS: `onParcial` já existia (fase 8a) e agora também alimenta a
 * decisão de ESPECULAR um turno adiantado (`especulacao.ts`, chamado de
 * index.ts, não daqui — este arquivo só entrega o texto parcial, não decide
 * nada sobre turno); e `onBackchannel`, novo, PEDE um "mm-hmm" quando o Smart
 * Turn v2 confirma que ele ainda não terminou de falar
 * (`considerarBackchannel`) — este continua só no modo EXPLÍCITO (ver o
 * comentário dele).
 *
 * G.10.11 (docs/G10-CONVERSA.md §10.11, achado do log real de 2026-09-10: o
 * Jean usa a escuta permanente, não Ctrl+Espaço, e G.10.9/G.10.10 nunca o
 * alcançavam): `onParcial` passou a disparar nos DOIS modos — guardado, no
 * ambiente, por um mínimo de voz REAL (`MIN_QUADROS_FALA_AMBIENTE`, o MESMO
 * guard que já decidia "isto é ruído ou fala?" no fim da captura — reusado,
 * não um segundo limiar inventado) antes do primeiro pedaço sair, para não
 * gastar STT em ruído/clique que o filtro de fim de captura descartaria de
 * qualquer jeito. `onFala` (o bloco final do modo ambiente) agora carrega
 * `id`/`guardaMs` — o MESMO `id` desta gravação (index.ts usa para casar com
 * os pedaços parciais e fechar a especulação) e o MESMO campo `guardaMs` que
 * já existia só no explícito (o log `voz-latencia` mentia por omissão para
 * quem só usa a escuta contínua). A DECISÃO de especular sobre um pedaço do
 * ambiente (filtros de eco/vazio/incoerente/discreto antes de virar turno) é
 * toda de `index.ts`/`escuta.ts` — este arquivo continua só entregando áudio.
 */

const TAXA = 16000
// Fase 8a (docs/G9-CABINE.md §4 9.8 item 2, transcrição parcial): antes era
// 800ms. Com a transcrição parcial aquecendo a GPU e adiantando a maior
// parte do texto ENQUANTO o Jean ainda fala, o custo de fechar cedo demais
// caiu — o que sobra depois do silêncio é só a cauda (~1,5s), não a fala
// inteira. O risco de um corte falso no meio de uma frase vira histerese
// (FATOR_SUSTENTAR abaixo), não um silêncio maior.
const SILENCIO_MS = 450
const MAX_MS = 30_000
const MIN_FALA_MS = 300

// G.10.7 (fim de turno semântico): o silêncio CURTO que dispara a pergunta
// ao Smart Turn v2 — bem mais curto que SILENCIO_MS porque não é mais quem
// decide sozinho, só o gatilho barato para perguntar "talvez tenha
// terminado?". Baixo o bastante para não atrasar uma resposta óbvia, alto o
// bastante para não perguntar a cada respiração.
const SILENCIO_CURTO_MS = 200
// Teto absoluto de espera pela resposta semântica, medido do ÚLTIMO SOM
// (mesma referência de SILENCIO_MS/SILENCIO_CURTO_MS) — mesmo que o modelo
// insista que a fala não terminou, corta depois disto. Nunca deixa o Jean
// "preso" esperando uma resposta que não vem; dá até 2s de pausa real (mais
// que o dobro do SILENCIO_MS de hoje) antes de decidir sozinha que ele
// acabou — número escolhido para cobrir uma pausa de "deixa eu pensar"
// comum sem parecer que ela travou.
const TETO_ESPERA_SEMANTICA_MS = 2000
// Janela de áudio mandada ao detector semântico — só a CAUDA da fala, não a
// fala inteira: mesmo padrão default do Smart Turn v2 upstream (pipecat
// `BaseSmartTurn.max_duration_secs = 8.0`), o tamanho de janela que o
// modelo foi de fato treinado/avaliado para receber; mandar mais não ajuda
// (o fim está sempre no fim) e só infla o IPC numa fala longa.
const JANELA_SEMANTICA_S = 8

// Um microfone condensador aberto capta o som das caixas do PC. Em vez de um
// limiar fixo, medimos o ruído de fundo e só tratamos como fala o que o supera
// com folga — a voz do Jean, perto do microfone, é muito mais forte que o
// vazamento do alto-falante.
const CALIBRAGEM_MS = 250
const PISO_ABSOLUTO = 0.02
const FATOR_SOBRE_RUIDO = 3
// Histerese (fase 8a): limiar mais baixo para CONTINUAR contando como fala
// depois que ela já começou — sem isto, o SILENCIO_MS menor cortaria no fim
// de palavra (fricativa, respiração) mais frequentemente. Detectar o INÍCIO
// da fala continua exigindo o limiar cheio (FATOR_SOBRE_RUIDO), para não
// abrir gravação com qualquer ruído.
const FATOR_SUSTENTAR = 1.6

// Fase 8a: de quanto em quanto tempo um pedaço da fala em andamento (modo
// explícito) sai para o sidecar aquecer a transcrição antes do fim da fala.
const PEDACO_PARCIAL_MS = 1000

// G.10.10 (docs/G10-CONVERSA.md §10.10, backchannel): tempo mínimo de fala
// (contado do INÍCIO desta gravação, não do último som) antes de um "mm-hmm"
// valer a pena — frase curta não precisa de incentivo. Mais que o dobro do
// TETO_ESPERA_SEMANTICA_MS (2s) de puro silêncio: a conta é "tempo falado o
// bastante para ele notar o silêncio dela e se perguntar se ainda está
// sendo ouvido", não um número medido (isso só se prova ao vivo).
const BACKCHANNEL_MIN_FALA_MS = 4000
// Intervalo mínimo entre dois backchannels SEGUIDOS — de falas DIFERENTES,
// não só desta: sem isto, uma sequência de frases longas uma atrás da outra
// viraria um "hum" a cada uma, o tique que a persona já evita para o humor
// ("não escala e não vira hábito", ponte/persona.md). Generoso de propósito.
const BACKCHANNEL_INTERVALO_MIN_MS = 20_000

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
  private timer: ReturnType<typeof setTimeout> | null = null
  private ruidoBase = 0
  private houveFala = false
  private quadrosDeFala = 0

  // Fase 8a: identifica os pedaços de uma mesma gravação para o protocolo
  // parcial (voz:audio-parcial); `ultimoParcialEm`/`indicePedacoParcial`
  // marcam até onde `pedacos` já foi mandado.
  private idAtual = ''
  private ultimoParcialEm = 0
  private indicePedacoParcial = 0

  private escuta = false
  private ruidoAmbiente = 0
  private preRolo: Float32Array[] = []

  private deviceId: string | null = null
  private processamento = false

  // G.10.7 (fim de turno semântico) — estado da pergunta ao detector:
  // `perguntandoSemantico` evita perguntar duas vezes em paralelo;
  // `silencioJaPerguntado` evita perguntar de novo dentro do MESMO silêncio
  // depois de uma resposta "não terminou" (só pergunta de novo no PRÓXIMO
  // silêncio, depois de nova fala) — reseta sempre que chega som real, em
  // `receber()`; `detectorFalhou` desliga o detector pelo resto DESTA
  // gravação assim que ele falhar uma vez (comecarCaptura zera para a
  // próxima) — ver o comentário grande no topo do arquivo.
  private perguntandoSemantico = false
  private silencioJaPerguntado = false
  private detectorFalhou = false

  // G.10.10 (backchannel) — `backchannelDisparadoNestaFala` é o teto de UM
  // por fala, resetado a cada `comecarCaptura`; `ultimoBackchannelEm` NÃO é
  // resetado por fala de propósito — é o que faz o intervalo mínimo valer
  // ENTRE falas diferentes, não só dentro de uma (ver BACKCHANNEL_INTERVALO_MIN_MS).
  private backchannelDisparadoNestaFala = false
  private ultimoBackchannelEm = -Infinity

  constructor(
    /**
     * `bandas` é um proxy BARATO de grave/agudo (taxa de cruzamento por
     * zero: mais cruzamentos ≈ conteúdo mais agudo), não uma FFT — o
     * suficiente para o orb do HUD reagir (docs/G1-HUD.md), sem abrir mão da
     * simplicidade do worklet atual, que só entrega o quadro de amostras.
     */
    private onNivel: (rms: number, bandas: { grave: number; agudo: number }) => void,
    /**
     * Gravação explícita encerrada (null = nada aproveitável). `info.id`
     * agrupa esta gravação e qualquer pedaço parcial já mandado dela;
     * `info.guardaMs` é quanto o detector esperou depois do último som antes
     * de decidir que a fala acabou (fase 8a, log de latência em index.ts).
     */
    private onFim: (pcm16: ArrayBuffer | null, info: { id: string; guardaMs: number }) => void,
    /**
     * Frase captada pela escuta contínua. `info.id`/`info.guardaMs` (G.10.11)
     * espelham `onFim`: o mesmo `id` desta gravação (casa com qualquer pedaço
     * parcial já mandado dela) e quanto o detector esperou depois do último
     * som — antes só existia no explícito, ver o comentário do topo.
     */
    private onFala: (pcm16: ArrayBuffer, info: { id: string; guardaMs: number }) => void,
    /**
     * Fase 8a (docs/G9-CABINE.md §4 9.8 item 2): pedaço de ~1s da fala em
     * andamento — aquece a transcrição antes do fim da fala. G.10.11: agora
     * dispara nos dois modos (guardado no ambiente, ver o comentário do topo
     * do arquivo); `ambiente` diz a `index.ts` de qual modo este pedaço veio
     * (ele decide passar ou não pelos filtros de eco/vazio/incoerente/discreto
     * antes de especular — este arquivo não sabe nada disso). Opcional: sem
     * ele, o gravador simplesmente não faz pedaços (só manda o áudio inteiro
     * no fim, como sempre).
     */
    private onParcial?: (id: string, pcm16: ArrayBuffer, ambiente: boolean) => void,
    /**
     * G.10.7 (docs/G10-CONVERSA.md §10.7): pergunta se a fala acumulada até
     * agora parece terminada — `true` corta, `false` continua gravando até
     * o próximo silêncio. REJEITAR (não resolver `false`) é o sinal de
     * "detector indisponível" — a partir daí esta gravação cai inteira para
     * o comportamento por energia (SILENCIO_MS). Opcional: sem ele, o
     * gravador nunca pergunta nada — sempre o comportamento de sempre (é o
     * que o teste seco, `scripts/testar-fim-de-turno.mjs`, injeta com um
     * detector falso, sem GPU nem sidecar).
     */
    private detectorFimDeTurno?: (pcm16: ArrayBuffer) => Promise<boolean>,
    /**
     * G.10.10 (docs/G10-CONVERSA.md §10.10): PEDE um backchannel — não fala
     * nada sozinho. Este arquivo só decide QUANDO (tempo de fala + o Smart
     * Turn v2 dizendo "ainda não terminou", ver `considerarBackchannel`);
     * quem decide SE de verdade vira áudio (mudo, discreto, ela já estar
     * falando) é quem recebe o pedido (useMikoshiRuntime.ts/index.ts) — este
     * arquivo não sabe nada disso. Opcional: sem ele, nenhum backchannel é
     * pedido (é o que o teste seco, `scripts/testar-backchannel.mjs`,
     * confere sem injetar nada).
     */
    private onBackchannel?: () => void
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

    // Histerese: detectar o INÍCIO da fala exige o limiar cheio; uma vez
    // falando, um limiar mais baixo já basta para CONTINUAR contando como
    // fala (fim de palavra, respiração) — ver FATOR_SUSTENTAR.
    const fator = this.houveFala ? FATOR_SUSTENTAR : FATOR_SOBRE_RUIDO
    const limiar = Math.max(PISO_ABSOLUTO, this.ruidoBase * fator)
    if (rms > limiar) {
      this.ultimoSomEm = agora
      this.houveFala = true
      this.quadrosDeFala++
      // G.10.7: som real de novo — o silêncio anterior (se houve pergunta e
      // resposta "não terminou") acabou; um silêncio FUTURO é um silêncio
      // NOVO e pode perguntar de novo.
      this.silencioJaPerguntado = false
    }

    if (!this.houveFala) {
      // Ninguém falou: encerra sem mandar nada para transcrever.
      if (decorrido > DESISTIR_SEM_FALA_MS) this.descartar()
      return
    }

    // G.10.11: no ambiente, só começa a mandar pedaço depois de
    // MIN_QUADROS_FALA_AMBIENTE de voz REAL (o mesmo guard que `parar()` já
    // usa para separar fala de ruído, ver `soRuido` mais abaixo) — sem isto,
    // qualquer clique/respiração que cruzasse o limiar abriria uma sessão de
    // transcrição parcial no sidecar (custo de GPU) para algo que o filtro de
    // fim de captura ia descartar de qualquer jeito.
    const podeParcial = this.modo === 'explicito' || this.quadrosDeFala >= MIN_QUADROS_FALA_AMBIENTE
    if (podeParcial && agora - this.ultimoParcialEm >= PEDACO_PARCIAL_MS) {
      this.enviarParcial(agora)
    }

    if (!(decorrido > MIN_FALA_MS)) return
    this.avaliarFimDeFala(agora)
  }

  /**
   * G.10.7 — o coração do desenho híbrido. Chamado a cada quadro, uma vez
   * que já falou tempo suficiente (`MIN_FALA_MS`). Ordem das checagens
   * importa: o teto absoluto vem ANTES de tudo (nunca trava, aconteça o que
   * acontecer com o detector); sem detector (ou já tendo falhado nesta
   * gravação), cai direto no caminho de sempre — só energia.
   */
  private avaliarFimDeFala(agora: number): void {
    const silencioMs = agora - this.ultimoSomEm

    // Teto absoluto: não importa o que o detector semântico esteja dizendo
    // (ou não tenha respondido ainda) — nunca espera além disto.
    if (silencioMs > TETO_ESPERA_SEMANTICA_MS) {
      this.parar()
      return
    }

    if (!this.detectorFimDeTurno || this.detectorFalhou) {
      // Caminho de sempre: só energia, o SILENCIO_MS original.
      if (silencioMs > SILENCIO_MS) this.parar()
      return
    }

    // Detector disponível: o silêncio CURTO é só o gatilho para perguntar —
    // nunca decide sozinho. Uma pergunta por silêncio (silencioJaPerguntado);
    // a próxima só depois de nova fala (resetado em `receber`, acima).
    if (silencioMs > SILENCIO_CURTO_MS && !this.perguntandoSemantico && !this.silencioJaPerguntado) {
      this.silencioJaPerguntado = true
      this.perguntarSemantico()
    }
  }

  /**
   * Pergunta ao detector se a fala parece terminada. Fire-and-forget do
   * ponto de vista de `receber()` — a gravação continua correndo (mais
   * quadros chegam) enquanto a resposta viaja pelo IPC/sidecar.
   */
  private perguntarSemantico(): void {
    this.perguntandoSemantico = true
    const somNoMomentoDaPergunta = this.ultimoSomEm
    const pcm = this.montarJanelaSemantica()
    this.detectorFimDeTurno!(pcm)
      .then((completo) => {
        this.perguntandoSemantico = false
        if (!this.gravando) return
        // Chegou som novo enquanto a resposta viajava: ela é sobre um
        // silêncio que já não existe mais — ignora (o próximo silêncio,
        // se houver, pergunta de novo).
        if (this.ultimoSomEm !== somNoMomentoDaPergunta) return
        if (completo) {
          this.parar()
          return
        }
        // G.10.10: "não terminou" é exatamente o sinal que o backchannel
        // espera — ela SABE (não chuta) que ele ainda está falando. O teto
        // absoluto e um eventual próximo silêncio continuam cuidando do
        // resto.
        this.considerarBackchannel()
      })
      .catch(() => {
        // Falha do detector (modelo indisponível, IPC caiu, timeout): cai
        // para o comportamento por energia pelo resto DESTA gravação — a
        // voz nunca pode parar de funcionar por causa disto.
        this.perguntandoSemantico = false
        this.detectorFalhou = true
      })
  }

  /**
   * G.10.10 (docs/G10-CONVERSA.md §10.10) — chamado só quando o Smart Turn
   * v2 acabou de confirmar "não terminou" (ver `perguntarSemantico`, acima).
   *
   * Escopo: só a fala EXPLÍCITA (Ctrl+Espaço) — mesmo escopo de 10.9
   * (especulacao.ts). Na escuta AMBIENTE ainda não se sabe se aquela fala é
   * PARA ELA (vídeo, outra pessoa, ele pensando alto); um "mm-hmm" em cima
   * disso seria exatamente o que a persona já proíbe ("Quando falar",
   * ponte/persona.md: "o que ela nunca faz aqui: responder a uma fala que
   * claramente não é dele").
   *
   * Critério de disparo: tempo de fala (do INÍCIO desta gravação) já passou
   * de `BACKCHANNEL_MIN_FALA_MS` E o intervalo desde o ÚLTIMO backchannel —
   * de QUALQUER fala, não só desta — passou de
   * `BACKCHANNEL_INTERVALO_MIN_MS`. Teto PRÓPRIO por fala:
   * `backchannelDisparadoNestaFala` garante no máximo um.
   *
   * Só PEDE (`onBackchannel`) — quem decide se vira áudio de verdade
   * (mudo, discreto, ela já estar falando) é quem recebe o pedido; este
   * arquivo não sabe nada disso, mesma separação de sempre entre captura e
   * decisão de negócio.
   */
  private considerarBackchannel(): void {
    if (this.modo !== 'explicito') return
    if (!this.onBackchannel || this.backchannelDisparadoNestaFala) return
    const agora = performance.now()
    if (agora - this.inicioEm < BACKCHANNEL_MIN_FALA_MS) return
    if (agora - this.ultimoBackchannelEm < BACKCHANNEL_INTERVALO_MIN_MS) return
    this.backchannelDisparadoNestaFala = true
    this.ultimoBackchannelEm = agora
    this.onBackchannel()
  }

  /** Últimos ~JANELA_SEMANTICA_S segundos de `pedacos`, em PCM16 — o Smart Turn v2 olha só a CAUDA da fala (ver a constante). */
  private montarJanelaSemantica(): ArrayBuffer {
    const alvoAmostras = JANELA_SEMANTICA_S * TAXA
    let total = 0
    let inicio = this.pedacos.length
    while (inicio > 0 && total < alvoAmostras) {
      inicio--
      total += this.pedacos[inicio].length
    }
    return Gravador.paraPcm16(this.pedacos.slice(inicio))
  }

  /** Float32 (-1..1) → PCM16 — a mesma conversão de sempre, num único lugar (parar/enviarParcial/montarJanelaSemantica usavam cópias soltas dela). */
  private static paraPcm16(pedacos: Float32Array[]): ArrayBuffer {
    const total = pedacos.reduce((n, p) => n + p.length, 0)
    const pcm = new Int16Array(total)
    let pos = 0
    for (const p of pedacos) {
      for (let i = 0; i < p.length; i++) {
        const v = Math.max(-1, Math.min(1, p[i]))
        pcm[pos++] = v < 0 ? v * 0x8000 : v * 0x7fff
      }
    }
    return pcm.buffer
  }

  /**
   * Fase 8a: manda o que foi dito desde o último pedaço (não a fala
   * inteira de novo) — é o que deixa o sidecar aquecendo em paralelo ao
   * Jean ainda falando, em vez de só no fim.
   */
  private enviarParcial(agora: number): void {
    this.ultimoParcialEm = agora
    const novos = this.pedacos.slice(this.indicePedacoParcial)
    this.indicePedacoParcial = this.pedacos.length
    if (novos.length === 0 || !this.onParcial) return
    this.onParcial(this.idAtual, Gravador.paraPcm16(novos), this.modo === 'ambiente')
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
    this.idAtual = crypto.randomUUID()
    this.ultimoParcialEm = this.inicioEm
    this.indicePedacoParcial = semente.length
    // G.10.7: uma gravação nova começa sem nenhum histórico de pergunta
    // semântica — mesmo que o detector tenha falhado na gravação ANTERIOR,
    // esta ganha uma chance nova (uma falha transitória não desliga o
    // detector para sempre, só para o resto de uma gravação).
    this.perguntandoSemantico = false
    this.silencioJaPerguntado = false
    this.detectorFalhou = false
    // G.10.10: teto de UM backchannel por fala — `ultimoBackchannelEm` NÃO
    // reseta aqui de propósito (ver o comentário do campo, mais acima).
    this.backchannelDisparadoNestaFala = false
    this.timer = setTimeout(() => this.parar(), MAX_MS)
  }

  /** Encerra sem entregar áudio (nada dito, ou só ruído de fundo). */
  private descartar(): void {
    const modo = this.modo
    const id = this.idAtual
    this.cancelar()
    if (modo === 'explicito') this.onFim(null, { id, guardaMs: 0 })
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

  /**
   * 2026-09-10: o Jean está no meio de uma frase AGORA — captura aberta com
   * voz de verdade (no ambiente, o mesmo `MIN_QUADROS_FALA_AMBIENTE` que
   * separa fala de ruído em `parar`). O reprodutor pergunta isto antes de
   * começar uma resposta (`esperarVez`, reprodutor.ts).
   */
  get falaDoJeanEmCurso(): boolean {
    return this.gravando && (this.modo === 'explicito' || this.quadrosDeFala >= MIN_QUADROS_FALA_AMBIENTE)
  }

  /** `performance.now()` do começo da captura atual — separa fala que começou com ela calada do eco da própria voz dela. */
  get capturaIniciadaEm(): number {
    return this.inicioEm
  }

  /** Encerra e entrega o áudio; no modo explícito devolve null se não houve fala. */
  parar(): void {
    if (!this.gravando) return
    const modo = this.modo
    const id = this.idAtual
    // Quanto o detector esperou depois do último som antes de decidir que a
    // fala acabou (fase 8a, log 'voz-latencia' em index.ts) — só tem sentido
    // quando foi o silêncio que decidiu parar; em `MAX_MS`/parada manual é
    // um número solto, mas não atrapalha (não é usado nesses casos).
    const guardaMs = Math.round(performance.now() - this.ultimoSomEm)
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
      if (modo === 'explicito') this.onFim(null, { id, guardaMs })
      return
    }

    const pcm = Gravador.paraPcm16(this.pedacos)
    this.pedacos = []

    if (modo === 'ambiente') this.onFala(pcm, { id, guardaMs })
    else this.onFim(pcm, { id, guardaMs })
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
