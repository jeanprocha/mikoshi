import { app, shell, BrowserWindow, Menu, Tray, desktopCapturer, globalShortcut, ipcMain, nativeImage, session } from 'electron'
import { existsSync, mkdirSync, rmSync } from 'fs'
import { dirname, join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { AgentService } from './agent'
import { configurarAutenticacao, type ModoAuth } from './env'
import { AuditLog } from './logger'
import { detectarChamado, normalizar } from './chamado'
import { responder as responderConfirmacao } from './confirmacoes'
import { EstadoSessao } from './estadoSessao'
import { ComputadorService } from './computador'
import { ContextoService } from './contexto'
import { criarFerramentas } from './ferramentas'
import { ArnesTestes } from './arnesTestes'
import { HudService } from './hud'
import { Lembretes } from './lembretes'
import { Orcamento } from './orcamento'
import { ReflexaoDiaria } from './reflexaoDiaria'
import { RegistradorDeTurno, type Origem } from './turno'
import { carregarFerramentasCustom } from './ferramentasCustom'
import { Lixeira } from './lixeira'
import { MemoriaService } from './memoria'
import { PercepcaoService } from './percepcao'
import { AtividadeService } from './atividades'
import { carregarMetodologia } from './metodologia'
import { ProjetosService } from './projetos'
import { TrabalhoService } from './trabalho'
import { DivisorDeSentencas } from './sentencas'
import { VoiceService } from './voice'
import type { MikoshiEvent, SinalAudio } from '../shared/types'

// Tudo que a Mikoshi gera em runtime mora em ~/Mikoshi (fora do repositório).
const baseDir = join(app.getPath('home'), 'Mikoshi')
const workspaceDir = join(baseDir, 'workspace')
const logDir = join(baseDir, 'logs')
const backupDir = join(baseDir, 'backup')
const memoriaDir = join(baseDir, 'memoria')
const metodologiaPath = join(baseDir, 'metodologia.md')
const ferramentasDir = join(baseDir, 'ferramentas')
/** Raiz do repositório — onde ficam o sidecar de voz e os scripts de launcher. */
const raizProjeto = is.dev ? process.cwd() : join(app.getAppPath(), '..')
const estadoPath = join(baseDir, 'estado.json')
const lembretesPath = join(baseDir, 'lembretes.json')
const configPath = join(baseDir, 'config.json')
const hudConfigPath = join(baseDir, 'hud.json')
const tokenTestePath = join(baseDir, 'teste-token.txt')
const auditoria = new AuditLog(logDir)

let mainWindow: BrowserWindow | null = null
let agent: AgentService | null = null
let voz: VoiceService | null = null
let percepcao: PercepcaoService | null = null
let computador: ComputadorService | null = null
let registrador: RegistradorDeTurno | null = null
let orcamento: Orcamento | null = null
let reflexao: ReflexaoDiaria | null = null
let contexto: ContextoService | null = null
/** Como a Mikoshi se autentica — definido no boot (ver env.ts). */
let modoAuth: ModoAuth = 'nenhum'
/** Avisos de lembrete calados pelo modo discreto — falam quando ele acaba (docs/G5 §1.3). */
let lembretesRepresados: string[] = []
let hud: HudService | null = null
let divisor = new DivisorDeSentencas()
let mudo = false
let tray: Tray | null = null
let saindoDeVerdade = false

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1000,
    height: 720,
    minWidth: 560,
    minHeight: 480,
    show: false,
    autoHideMenuBar: true,
    title: 'Mikoshi',
    backgroundColor: '#09090b',
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  // Fechar a janela (botao X) minimiza para a bandeja em vez de encerrar —
  // a Mikoshi so sai de verdade pelo menu da bandeja ou por before-quit.
  mainWindow.on('close', (e) => {
    if (saindoDeVerdade) return
    e.preventDefault()
    mainWindow?.hide()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // Sem isto, um crash do console é invisível: a janela some, e o log não
  // guarda pista nenhuma do porquê (achado investigando 2026-08-24 — a HUD
  // já tinha o mesmo cuidado desde o G1, o console nunca teve).
  mainWindow.webContents.on('did-fail-load', (_e, code, description, url) => {
    auditoria.write('console-falhou-carregar', { code, description, url })
  })
  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    auditoria.write('console-processo-morreu', { reason: details.reason, exitCode: details.exitCode })
  })
  mainWindow.webContents.on('console-message', (evt) => {
    if (evt.level === 'error' || evt.level === 'warning') {
      auditoria.write('console-erro-js', { level: evt.level, message: evt.message, line: evt.lineNumber })
    }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

/** Espelha para o console E para o HUD — as duas janelas veem os mesmos eventos. */
function emitToRenderer(evt: MikoshiEvent): void {
  mainWindow?.webContents.send('mikoshi:event', evt)
  hud?.emitir(evt)
}

/** Liga/desliga a fala da Mikoshi — usado pelo toggle da UI e pelo menu da bandeja. */
function definirMudo(valor: boolean): void {
  mudo = valor
  if (mudo) emitToRenderer({ kind: 'voz-silenciar' })
  atualizarTray()
}

/**
 * Iniciar com o Windows: um atalho na pasta Inicializar, não uma chave de
 * registro.
 *
 * Duas razões. Primeira, o alvo: aponta para o MESMO launcher do atalho da
 * área de trabalho (wscript + iniciar-mikoshi.vbs) — `process.execPath` em
 * desenvolvimento é o electron.exe do node_modules, que sozinho não sobe o
 * app. Segunda, a transparência: `app.setLoginItemSettings` nomeia a entrada
 * do registro a partir de `app.getName()`, o que na prática vira
 * "electron.app.Electron" e apareceria assim no Gerenciador de Tarefas do
 * Jean. Um atalho chamado "Mikoshi" numa pasta que ele pode abrir e apagar
 * é mais honesto e mais fácil de reverter sem depender de mim.
 */
function caminhoAtalhoInicializar(): string {
  return join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Mikoshi.lnk')
}

function autostartLigado(): boolean {
  return existsSync(caminhoAtalhoInicializar())
}

/** Só muda quando o Jean pede pela UI — nunca sozinho. */
function definirAutostart(ligado: boolean): void {
  const atalho = caminhoAtalhoInicializar()
  try {
    if (ligado) {
      mkdirSync(dirname(atalho), { recursive: true })
      shell.writeShortcutLink(atalho, 'create', {
        target: join(process.env.WINDIR ?? 'C:\\Windows', 'System32', 'wscript.exe'),
        args: `"${join(raizProjeto, 'scripts', 'iniciar-mikoshi.vbs')}"`,
        cwd: raizProjeto,
        icon: join(raizProjeto, 'build', 'icon.ico'),
        iconIndex: 0,
        description: 'Mikoshi — assistente pessoal'
      })
    } else if (existsSync(atalho)) {
      rmSync(atalho, { force: true })
    }
  } catch (err) {
    auditoria.write('autostart-erro', { pedido: ligado, erro: String(err) })
  }
  const efetivo = autostartLigado()
  auditoria.write('autostart', { pedido: ligado, efetivo })
  emitToRenderer({ kind: 'autostart', ligado: efetivo })
}

/**
 * Icone na bandeja do Windows: fechar a janela (X) so esconde, a Mikoshi
 * continua ouvindo. Sair de verdade e so por aqui.
 */
function criarTray(): void {
  tray = new Tray(nativeImage.createFromPath(icon))
  tray.setToolTip('Mikoshi')
  tray.on('click', () => {
    mainWindow?.show()
    mainWindow?.focus()
  })
  atualizarTray()
}

function atualizarTray(): void {
  if (!tray) return
  if (orcamento) {
    const r = orcamento.resumo()
    tray.setToolTip(`Mikoshi · US$ ${r.totalUsd.toFixed(2)} este mês`)
  }
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: 'Mostrar Mikoshi',
        click: () => {
          mainWindow?.show()
          mainWindow?.focus()
        }
      },
      { type: 'separator' },
      { label: 'Mudo', type: 'checkbox', checked: mudo, click: (item) => definirMudo(item.checked) },
      { type: 'separator' },
      {
        label: 'Sair',
        click: () => {
          saindoDeVerdade = true
          app.quit()
        }
      }
    ])
  )
}

/**
 * Sintetiza uma sentença e manda para o renderer tocar.
 *
 * A fila do reprodutor mantém a ordem; aqui só garantimos que uma falha de
 * síntese não interrompa a resposta — a Mikoshi segue, só não fala aquele
 * trecho.
 */
// Critério da Fase 1 ("~2 s"): do áudio da pergunta chegar ao main até a
// primeira frase da resposta estar sintetizada. Somar a janela de silêncio
// (~800 ms) que o gravador espera antes de fechar a fala do Jean.
let perguntaPorVozEm = 0

async function falar(texto: string): Promise<void> {
  if (mudo || !voz?.pronto || contexto?.discreto) return
  try {
    const { audio, format } = await voz.falar(texto)
    emitToRenderer({ kind: 'voz-audio', audioBase64: audio, formato: format })
    if (perguntaPorVozEm) {
      const ms = Date.now() - perguntaPorVozEm
      perguntaPorVozEm = 0
      auditoria.write('latencia-voz', { ms_apos_silencio: ms, silencio_ms: 800, total_ms: ms + 800 })
    }
  } catch {
    // silêncio é melhor que travar o turno
  }
}

/** Fala em sequência o que ficou represado durante o modo discreto (docs/G5 §1.3). */
async function falarRepresados(): Promise<void> {
  const pendentes = lembretesRepresados.splice(0, lembretesRepresados.length)
  for (const aviso of pendentes) await falar(aviso)
}

// Rede de segurança para respostas longas: depois de algumas frases faladas,
// o resto fica só no chat. O system prompt já pede resumo + "---" para voz;
// isto garante mesmo quando o modelo não obedece.
const MAX_SENTENCAS_FALADAS = 8
let sentencasFaladas = 0

function falarSentenca(sentenca: string): void {
  sentencasFaladas++
  if (sentencasFaladas < MAX_SENTENCAS_FALADAS) {
    void falar(sentenca)
  } else if (sentencasFaladas === MAX_SENTENCAS_FALADAS) {
    void falar('O resto está no chat.')
  }
}

/** Encaminha o texto em streaming para o TTS, sentença a sentença. */
function alimentarFala(evt: MikoshiEvent): void {
  if (evt.kind === 'text-delta') {
    for (const sentenca of divisor.adicionar(evt.text)) falarSentenca(sentenca)
  } else if (evt.kind === 'turn-done' || evt.kind === 'error') {
    const resto = divisor.finalizar()
    if (resto) falarSentenca(resto)
    sentencasFaladas = 0
  }
}

function emitirOrcamento(): void {
  if (!orcamento) return
  emitToRenderer({ kind: 'orcamento', resumo: orcamento.resumo() })
}

/**
 * Chamado depois de cada turno registrado (via `aoFinalizar` do
 * RegistradorDeTurno): soma no orçamento do mês, atualiza a UI e a bandeja, e
 * fala uma vez por patamar cruzado (80% avisa, 90% avisa e trava no Haiku —
 * ver orcamento.ts e agent.ts).
 */
function tratarOrcamentoPosTurno(): void {
  if (!orcamento) return
  emitirOrcamento()
  atualizarTray()
  // No modo assinatura o "custo" é estimativa de referência, não dinheiro —
  // avisar aos 80% e travar no Haiku aos 90% só faz sentido com saldo de
  // API de verdade. O medidor continua visível no console.
  if (modoAuth === 'assinatura') return
  let patamar: number | null
  while ((patamar = orcamento.proximoAvisoPendente()) !== null) {
    orcamento.marcarAvisado(patamar)
    const r = orcamento.resumo()
    const aviso =
      patamar >= 90
        ? `Atenção: o orçamento do mês passou de ${patamar}%. US$ ${r.totalUsd.toFixed(2)} de ${r.limiteUsd.toFixed(2)}. Vou responder no modelo econômico até o mês virar.`
        : `Aviso: o orçamento do mês passou de ${patamar}%. US$ ${r.totalUsd.toFixed(2)} de ${r.limiteUsd.toFixed(2)}.`
    auditoria.write('orcamento-aviso', { patamar, mes: r.mes, totalUsd: r.totalUsd, limiteUsd: r.limiteUsd })
    emitToRenderer({ kind: 'nota', texto: `💸 ${aviso}` })
    mainWindow?.show()
    void falar(aviso)
  }
}

// Mensagens ditas levam um marcador: o system prompt pede resposta curta,
// "como quem fala", para o que será lido em voz alta.
const MARCADOR_VOZ = ' [voz]'

function enviarAoAgente(texto: string, porVoz: boolean, origem: Origem = 'jean'): void {
  divisor = new DivisorDeSentencas()
  sentencasFaladas = 0
  registrador?.iniciar(texto, origem)
  // Antes de qualquer text-delta chegar — é o sinal que o HUD usa para "pensando".
  emitToRenderer({ kind: 'turno-iniciado' })
  agent?.send(porVoz ? texto + MARCADOR_VOZ : texto)
}

// "ok", "chega", "deixa": o Jean encerrando o assunto — não é pedido.
const ENCERRAMENTO =
  /^(?:ok|ta|ta bom|tudo bem|beleza|valeu|obrigad[oa]|nao|nada|nada nao|deixa|deixa pra la|esquece|chega|para|pare|parar|pode parar|silencio|quieta|ja entendi|ja sei|so isso|e isso|entendi)$/

function ehEncerramento(texto: string): boolean {
  return ENCERRAMENTO.test(normalizar(texto))
}

// Janela após um despertar pelo nome (ou barge-in) em que um "ok" solto é
// tratado como encerramento e não vai para o agente.
let ultimoDespertarEm = 0
const JANELA_DESPERTAR_MS = 15_000

app.whenReady().then(async () => {
  electronApp.setAppUserModelId('dev.jean.mikoshi')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  mkdirSync(workspaceDir, { recursive: true })
  // Decisão do Jean (2026-08-25): consumir o plano Max, não saldo de API.
  // 'assinatura' remove a API key do ambiente e usa o token OAuth do plano;
  // MIKOSHI_USAR_API=1 é a válvula de escape para comparar/reverter.
  modoAuth = configurarAutenticacao(baseDir)
  auditoria.write('auth-modo', { modo: modoAuth })

  // Permite ao renderer capturar o áudio do sistema (loopback), para a Mikoshi
  // poder comentar um vídeo ou identificar uma música. É sempre iniciado pelo
  // Jean: o renderer só pede quando ele liga "ouvir o PC".
  session.defaultSession.setDisplayMediaRequestHandler(
    (_request, callback) => {
      desktopCapturer
        .getSources({ types: ['screen'] })
        .then((fontes) => callback({ video: fontes[0], audio: 'loopback' }))
        .catch(() => callback({}))
    },
    { useSystemPicker: false }
  )

  // A voz é opcional: se o sidecar não subir, o chat por texto continua.
  voz = new VoiceService({
    raizProjeto,
    log: new AuditLog(logDir),
    onStatus: (s) =>
      emitToRenderer({
        kind: 'voz-status',
        estado: s.estado,
        detalhe:
          s.estado === 'pronto'
            ? `${s.engine} · ${s.device}`
            : s.estado === 'erro'
              ? s.mensagem
              : undefined
      })
  })
  void voz.iniciar().catch(() => {
    // status de erro já foi emitido; nada a fazer aqui
  })

  // Os sentidos da Mikoshi, expostos a ela como ferramentas MCP.
  percepcao = new PercepcaoService({
    log: new AuditLog(logDir),
    webContents: () => mainWindow?.webContents ?? null,
    transcrever: (base64) => {
      if (!voz?.pronto) throw new Error('voz indisponível')
      return voz.transcrever(base64)
    },
    onAtividade: ({ sentido, ativo }) => emitToRenderer({ kind: 'percepcao', sentido, ativo })
  })

  const lixeira = new Lixeira(backupDir)
  const memoria = new MemoriaService(memoriaDir)
  // Projetos que ela trabalha pelo Claude Code (G.7) — registro + .IA por projeto.
  const projetos = new ProjetosService(baseDir, auditoria)
  // A ponte (docs/G7-MODO-TRABALHO.md §2/§7.3): sessões de trabalho remotas.
  // O consumo dela é da ASSINATURA (claude logado por OAuth na máquina do
  // projeto), não da API — por isso não recebe o orçamento (ver trabalho.ts).
  const trabalho = new TrabalhoService({
    raizProjeto,
    log: auditoria,
    projetos,
    lixeira,
    emit: emitToRenderer
  })
  // O ciclo de atividades (G.7.6): SPEC → plano aprovado → fases → review → consolidação.
  const atividades = new AtividadeService(projetos, auditoria, emitToRenderer)
  const estadoSessao = new EstadoSessao(estadoPath)
  // Soma o gasto do mês pelos logs já existentes; a partir daqui, incrementa
  // por turno (ver `registrador` abaixo). Ver docs/G3-ORCAMENTO.md.
  orcamento = new Orcamento({ logDir, configPath, log: auditoria })

  // Bloco F: ao fim do dia, promove fatos do diário para o perfil sozinha —
  // silenciosa por decisão do Jean, nada aparece no chat nem na voz.
  reflexao = new ReflexaoDiaria({
    baseDir,
    memoria,
    log: auditoria,
    aoConcluir: (custoDoTurno) => {
      if (custoDoTurno > 0) orcamento?.registrar('jean', 'claude-haiku-4-5', custoDoTurno)
    }
  })
  reflexao.iniciar()

  // A presença dela: overlay transparente, sempre no topo (docs/G1-HUD.md).
  hud = new HudService({
    log: auditoria,
    hudConfigPath,
    aoAbrirConsole: () => {
      mainWindow?.show()
      mainWindow?.focus()
    }
  })

  // O que está acontecendo no PC agora — janela, mídia, reunião, ociosidade
  // (docs/G5-CONTEXTO-WAKEWORD.md). Também comanda o HUD sumindo em tela
  // cheia (docs/G1-HUD.md §7, antes era telaCheia.ts).
  contexto = new ContextoService({
    raizProjeto,
    log: auditoria,
    onMudancaTelaCheia: (cheia) => hud?.definirOpacidade(cheia ? 0 : 1),
    onMudancaDiscreto: (discreto) => {
      if (!discreto) void falarRepresados()
    },
    onMudanca: (ctx) =>
      emitToRenderer({
        kind: 'contexto',
        resumo: {
          programa: ctx.programa,
          titulo: ctx.titulo,
          discreto: ctx.emReuniao || ctx.telaCheia,
          emReuniao: ctx.emReuniao
        }
      })
  })
  contexto.iniciar()

  computador = new ComputadorService({
    log: auditoria,
    emit: emitToRenderer,
    onAtividade: ({ sentido, ativo }) => emitToRenderer({ kind: 'percepcao', sentido, ativo })
  })

  // Primeira peça do modo proativo: quando a hora chega, ela fala sozinha —
  // sem o Jean ter perguntado nada.
  const lembretes = new Lembretes({
    arquivo: lembretesPath,
    log: auditoria,
    aoDisparar: (l) => {
      const atrasado = Date.now() - l.quando > 60_000
      const aviso = atrasado
        ? `Lembrete atrasado, de ${new Date(l.quando).toLocaleString('pt-BR')}: ${l.texto}`
        : `Lembrete: ${l.texto}`
      emitToRenderer({ kind: 'lembrete-disparado', texto: l.texto })
      emitToRenderer({ kind: 'nota', texto: `⏰ ${aviso}` })
      // Em reunião/tela cheia, o lembrete ainda aparece no HUD e no console
      // (acima) — só a voz espera: represa e fala quando o discreto acabar.
      if (contexto?.discreto) {
        lembretesRepresados.push(aviso)
        return
      }
      mainWindow?.show()
      void falar(aviso)
    }
  })
  lembretes.iniciar()

  const ferramentas = criarFerramentas(
    percepcao,
    lixeira,
    memoria,
    (mensagem) => emitToRenderer({ kind: 'nota', texto: `🧠 ${mensagem}` }),
    auditoria,
    emitToRenderer,
    computador,
    lembretes,
    (url) => shell.openExternal(url),
    (caminho) => shell.openPath(caminho),
    orcamento,
    contexto,
    projetos,
    trabalho,
    atividades,
    metodologiaPath
  )

  /**
   * Recria o agente — usado no boot e no "nova conversa". Reescaneia
   * ~/Mikoshi/ferramentas/ a cada chamada: uma ferramenta que a Mikoshi
   * acabou de criar já existe na conversa seguinte, sem reabrir o app.
   */
  async function criarAgente(resumeSessionId: string | null): Promise<AgentService> {
    const custom = await carregarFerramentasCustom(ferramentasDir, auditoria)
    return new AgentService({
      workspaceDir,
      logDir,
      lixeira,
      memoria,
      resumeSessionId,
      mcpServers: { mikoshi: ferramentas, ...custom },
      onSessionId: (id) => estadoSessao.salvar(id),
      emModoEconomico: () => modoAuth !== 'assinatura' && (orcamento?.emModoEconomico() ?? false),
      linhaDeContexto: () => contexto?.linhaParaTurno() ?? '',
      contratoArquiteta: () => carregarMetodologia(metodologiaPath).arquiteta,
      apelidosDeProjetos: () => projetos.listar().map((p) => p.apelido),
      emit: (evt) => {
        registrador?.observar(evt)
        alimentarFala(evt)
        emitToRenderer(evt)
      }
    })
  }

  // Um registro por turno (pergunta, resposta, ferramentas, custo) — é o que
  // permite comparar modelos com medida em vez de impressão. `aoFinalizar`
  // alimenta o orçamento do mês, sem reler os logs a cada turno.
  registrador = new RegistradorDeTurno(auditoria, (resumo) => {
    orcamento?.registrar(resumo.origem, resumo.modelo, resumo.custoDoTurno)
    tratarOrcamentoPosTurno()
  })

  const sessaoDeHoje = estadoSessao.sessaoParaRetomar()
  agent = await criarAgente(sessaoDeHoje)
  if (sessaoDeHoje) {
    emitToRenderer({ kind: 'nota', texto: '🔄 retomando a conversa de hoje' })
  }

  // Canal local para dirigir a Mikoshi por script. Desligado sem MIKOSHI_TESTE=1.
  new ArnesTestes({
    registrador,
    log: auditoria,
    arquivoToken: tokenTestePath,
    enviar: (texto) => enviarAoAgente(texto, false, 'teste'),
    novaConversa: comecarNovaConversa
  }).iniciar()

  // globalShortcut só dispara no pressionar (não há evento de soltar), então
  // o atalho alterna: aperta para falar, e o silêncio encerra sozinho.
  //
  // O Windows repete o atalho enquanto a tecla fica pressionada — e a reação
  // natural de quem espera "segurar para falar" é justamente segurar, o que
  // ligava e desligava a gravação várias vezes seguidas. A janela de guarda
  // transforma o segurar num único disparo.
  let ultimoAtalhoEm = 0
  const registrou = globalShortcut.register('CommandOrControl+Space', () => {
    const agora = Date.now()
    if (agora - ultimoAtalhoEm < 600) return
    ultimoAtalhoEm = agora
    emitToRenderer({ kind: 'voz-alternar-gravacao' })
  })
  if (!registrou) {
    emitToRenderer({
      kind: 'voz-status',
      estado: 'erro',
      detalhe: 'Ctrl+Espaço já está em uso por outro programa'
    })
  }

  // Botao de panico (SS7): mata qualquer execucao em andamento — o turno do
  // agente, a fala e uma gravacao que porventura esteja rolando no renderer.
  const registrouPanico = globalShortcut.register('CommandOrControl+Alt+P', () => {
    auditoria.write('panico')
    void agent?.interrupt()
    trabalho.interromperTudo()
    // Encerrar a sessão de controle é o mais urgente aqui: interromper o
    // turno não impediria uma ação de mouse/teclado já autorizada de seguir.
    computador?.encerrarSessao('pânico')
    divisor.finalizar()
    emitToRenderer({ kind: 'voz-silenciar' })
    emitToRenderer({ kind: 'panico' })
  })
  if (!registrouPanico) {
    emitToRenderer({
      kind: 'nota',
      texto: '⚠ não consegui registrar o atalho de pânico (Ctrl+Alt+P) — outro programa já usa essa combinação'
    })
  }

  ipcMain.on('config:pedir-autostart', () => {
    emitToRenderer({ kind: 'autostart', ligado: autostartLigado() })
  })

  ipcMain.on('config:autostart', (_event, ligado: boolean) => {
    definirAutostart(ligado === true)
  })

  ipcMain.on('config:pedir-orcamento', () => {
    emitirOrcamento()
  })

  ipcMain.on('config:limite-orcamento', (_event, usd: number) => {
    if (typeof usd === 'number' && Number.isFinite(usd) && usd > 0) {
      orcamento?.definirLimiteMensal(usd)
      emitirOrcamento()
    }
  })

  ipcMain.on('config:pedir-contexto', () => {
    emitToRenderer({ kind: 'contexto-percebendo', ligado: contexto?.percebendo ?? true })
  })

  ipcMain.on('config:contexto', (_event, ligado: boolean) => {
    if (ligado === true) contexto?.retomar()
    else contexto?.pausar()
    auditoria.write('contexto-percebendo', { ligado: ligado === true })
    emitToRenderer({ kind: 'contexto-percebendo', ligado: ligado === true })
  })

  // --- Espelhados para o HUD (docs/G1-HUD.md) ---
  ipcMain.on('estado:ouvindo', (_event, ativo: boolean) => {
    emitToRenderer({ kind: 'ouvindo-voce', ativo: ativo === true })
  })

  ipcMain.on('estado:falando', (_event, ativo: boolean) => {
    emitToRenderer({ kind: 'falando-mikoshi', ativo: ativo === true })
  })

  ipcMain.on('estado:escuta-continua', (_event, ligado: boolean) => {
    emitToRenderer({ kind: 'escuta-continua', ligado: ligado === true })
  })

  ipcMain.on('hud:sinal', (_event, sinal: SinalAudio) => {
    hud?.enviarSinal(sinal)
  })

  ipcMain.on('hud:hover', (_event, hover: boolean) => {
    hud?.definirHover(hover === true)
  })

  ipcMain.on('hud:arrastar', (_event, dx: number, dy: number) => {
    hud?.arrastar(dx, dy)
  })

  ipcMain.on('hud:soltar-arraste', () => {
    hud?.agendarSalvar()
  })

  ipcMain.on('hud:abrir-console', () => {
    hud?.abrirConsole()
  })

  ipcMain.on('voz:audio', async (_event, pcm: Uint8Array) => {
    if (!voz?.pronto || !pcm?.byteLength) return
    perguntaPorVozEm = Date.now()
    try {
      const texto = await voz.transcrever(Buffer.from(pcm).toString('base64'))
      if (!texto) {
        emitToRenderer({ kind: 'voz-transcrito', texto: '' })
        return
      }
      // Logo depois de "Mikoshi" → "Oi?" (ou de um barge-in), um "ok"/"nada"
      // é só o Jean encerrando — não vira pergunta.
      const recemDespertou = Date.now() - ultimoDespertarEm < JANELA_DESPERTAR_MS
      ultimoDespertarEm = 0
      if (recemDespertou && ehEncerramento(texto)) {
        emitToRenderer({ kind: 'nota', texto: '⏹ ok' })
        return
      }
      emitToRenderer({ kind: 'voz-transcrito', texto })
      enviarAoAgente(texto, true)
    } catch (err) {
      emitToRenderer({ kind: 'error', message: `Voz: ${String(err)}` })
    }
  })

  // Escuta contínua (wake word): cada frase captada vem para cá. Só vira ação
  // se começava com "Mikoshi"; o resto é descartado sem registro — é conversa
  // do Jean com outras pessoas, não com ela.
  ipcMain.on('voz:ambiente', async (_event, dados: { pcm: Uint8Array; duranteFala: boolean }) => {
    const { pcm, duranteFala } = dados ?? {}
    if (!voz?.pronto || !pcm?.byteLength) return
    try {
      const texto = await voz.transcrever(Buffer.from(pcm).toString('base64'))
      if (!texto) return
      // Enquanto ela fala (e a voz dela pode voltar pelo microfone), o nome
      // tem de ser a primeira palavra.
      const { chamou, comando } = detectarChamado(texto, duranteFala ? 0 : 4)
      if (!chamou) return

      emitToRenderer({ kind: 'acordou' }) // o HUD pulsa o "oi?" independente do que vier a seguir
      emitToRenderer({ kind: 'voz-silenciar' }) // barge-in: cala na hora
      const encerrar = !comando || ehEncerramento(comando)

      if (duranteFala && encerrar) {
        // Ela estava falando e o Jean chamou: o que ele quer é que ela pare.
        // Sem "Oi?" — cala e abre a escuta em silêncio, caso venha um pedido.
        auditoria.write('chamado', { comando: comando || '(interrompeu)', duranteFala: true })
        ultimoDespertarEm = Date.now()
        emitToRenderer({ kind: 'nota', texto: '⏹' })
        if (!comando) setTimeout(() => emitToRenderer({ kind: 'voz-alternar-gravacao' }), 300)
        return
      }

      auditoria.write('chamado', { comando: comando || '(só o nome)' })

      if (!comando) {
        // Só "Mikoshi": responde e abre a escuta para o pedido. O atraso dá
        // tempo de o "Oi?" terminar antes de o microfone abrir.
        ultimoDespertarEm = Date.now()
        void falar('Oi?')
        setTimeout(() => emitToRenderer({ kind: 'voz-alternar-gravacao' }), 700)
        return
      }
      if (encerrar) return // "Mikoshi, chega" com ela já calada: nada a fazer

      perguntaPorVozEm = Date.now()
      emitToRenderer({ kind: 'voz-transcrito', texto: comando })
      enviarAoAgente(comando, true)
    } catch {
      // a escuta ambiente nunca vira erro na UI
    }
  })

  ipcMain.on('voz:pc-capturado', (_event, dados: { id: string; pcm: Uint8Array | null }) => {
    percepcao?.entregarAudio(dados.id, dados.pcm ? Buffer.from(dados.pcm) : null)
  })

  ipcMain.on('voz:mudo', (_event, valor: boolean) => {
    definirMudo(valor === true)
  })

  ipcMain.on('chat:send', (_event, text: string) => {
    if (typeof text !== 'string' || !text.trim()) return
    if (modoAuth === 'nenhum') {
      emitToRenderer({
        kind: 'error',
        message:
          'Sem autenticação: gere um token do plano com `claude setup-token` e salve em ~/Mikoshi/assinatura-token.txt (ou defina ANTHROPIC_API_KEY), e reabra o aplicativo.'
      })
      return
    }
    enviarAoAgente(text, false)
  })

  ipcMain.on('chat:tool-response', (_event, payload: { id: string; approved: boolean }) => {
    if (payload && typeof payload.id === 'string') {
      // Roteado pela central de confirmações — atende tanto o agente
      // principal quanto qualquer subagente de projeto em andamento.
      responderConfirmacao(payload.id, payload.approved === true)
    }
  })

  ipcMain.on('chat:interrupt', () => {
    void agent?.interrupt()
    computador?.encerrarSessao('turno interrompido')
    divisor.finalizar() // descarta o texto pendente: não falar o que foi cortado
    emitToRenderer({ kind: 'voz-silenciar' })
  })

  /**
   * Zera a conversa em curso (a memória de longo prazo continua intacta).
   *
   * Virou função com nome porque o arnês de testes precisa exatamente disto:
   * sem começar limpo, cada rodada do roteiro herdava a anterior e a Mikoshi
   * respondia "já fiz isso antes" — o que é o comportamento CERTO dela, mas
   * transformava a medição em lixo. Duas rodadas iguais têm que ser iguais.
   */
  // Declaração de função (não `const`): o arnês é montado antes daqui, e um
  // arrow em `const` cairia na zona morta temporal.
  async function comecarNovaConversa(): Promise<void> {
    emitToRenderer({ kind: 'voz-silenciar' })
    divisor = new DivisorDeSentencas()
    sentencasFaladas = 0
    computador?.encerrarSessao('nova conversa')
    await agent?.destruir()
    estadoSessao.limpar()
    agent = await criarAgente(null)
    // O botão do console já limpa a tela sozinho (otimista), mas o arnês de
    // testes chama esta mesma função sem passar pelo botão — sem este
    // evento, cada rodada de teste empilhava no `items` para sempre. Foi
    // isso que inflou o renderer do console a 323 MB numa noite de testes.
    emitToRenderer({ kind: 'nova-conversa' })
    emitToRenderer({ kind: 'nota', texto: '🧹 nova conversa (ela ainda lembra de tudo na memória)' })
  }

  ipcMain.on('chat:nova-conversa', () => void comecarNovaConversa())

  createWindow()
  criarTray()
  hud.criar()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
    else mainWindow?.show()
  })
})

app.on('before-quit', () => {
  saindoDeVerdade = true
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
  voz?.parar()
  reflexao?.parar()
  contexto?.parar()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
