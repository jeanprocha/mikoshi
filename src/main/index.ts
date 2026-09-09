import {
  app,
  shell,
  BrowserWindow,
  Menu,
  Tray,
  desktopCapturer,
  globalShortcut,
  ipcMain,
  nativeImage,
  screen,
  session
} from 'electron'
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
// [orb hiberna — 7.8.2] import { HudService } from './hud'
import { OverlaySpikeService } from './overlaySpike'
import { Lembretes } from './lembretes'
import { ReflexaoDiaria } from './reflexaoDiaria'
import { RegistradorDeTurno, type Origem } from './turno'
import { carregarFerramentasCustom } from './ferramentasCustom'
import { Lixeira } from './lixeira'
import { MemoriaService } from './memoria'
import { carregarPersona, frasesDeReconhecimento, sortearFrase } from './persona'
import { PercepcaoService } from './percepcao'
import { ProjetosService } from './projetos'
import { TrabalhoService } from './trabalho'
import { MiniaturaCabineService } from './miniaturaCabine'
import { TunelCabine } from './tunelCabine'
import { DivisorDeSentencas } from './sentencas'
import { VoiceService } from './voice'
// [orb hiberna — 7.8.2] SinalAudio só era usado pelo canal 'hud:sinal'
import type { MikoshiEvent } from '../shared/types'
import { ServidorMesa, type ManipuladorCanal } from './mesa'

// Tudo que a Mikoshi gera em runtime mora em ~/Mikoshi (fora do repositório).
const baseDir = join(app.getPath('home'), 'Mikoshi')
const workspaceDir = join(baseDir, 'workspace')
const logDir = join(baseDir, 'logs')
const backupDir = join(baseDir, 'backup')
const memoriaDir = join(baseDir, 'memoria')
const ferramentasDir = join(baseDir, 'ferramentas')
/** Raiz do repositório — onde ficam o sidecar de voz e os scripts de launcher. */
const raizProjeto = is.dev ? process.cwd() : join(app.getAppPath(), '..')
/** Onde mora a semente de `ponte/` dentro do app (metodologia, persona). */
const sementeDir = join(raizProjeto, 'ponte')
const estadoPath = join(baseDir, 'estado.json')
const lembretesPath = join(baseDir, 'lembretes.json')
// [orb hiberna — 7.8.2] const hudConfigPath = join(baseDir, 'hud.json')
const tokenTestePath = join(baseDir, 'teste-token.txt')
const auditoria = new AuditLog(logDir)

let mainWindow: BrowserWindow | null = null
/** O servidor da mesa (docs/G9-CABINE.md §4 9.5) — null até `app.whenReady()` montar o despacho. */
let mesa: ServidorMesa | null = null
let agent: AgentService | null = null
let voz: VoiceService | null = null
let percepcao: PercepcaoService | null = null
let computador: ComputadorService | null = null
let registrador: RegistradorDeTurno | null = null
let reflexao: ReflexaoDiaria | null = null
let contexto: ContextoService | null = null
/** A miniatura ao vivo da cabine (docs/G9-CABINE.md §4 9.3) — null até `app.whenReady()` ligar o laço. */
let miniaturaCabine: MiniaturaCabineService | null = null
/** O túnel SSH para o noVNC (docs/G9-CABINE.md §4 9.3, "assumir a cabine") — morto no `before-quit`. */
let tunelCabine: TunelCabine | null = null
/** Como a Mikoshi se autentica — definido no boot (ver env.ts). */
let modoAuth: ModoAuth = 'nenhum'
/** Avisos de lembrete calados pelo modo discreto — falam quando ele acaba (docs/G5 §1.3). */
const lembretesRepresados: string[] = []
// [orb hiberna — 7.8.2] let hud: HudService | null = null
let divisor = new DivisorDeSentencas()
let mudo = false
let tray: Tray | null = null
let saindoDeVerdade = false

/**
 * A janela principal virou a ilha (docs/G7.7-OVERLAY.md): cobre a tela toda,
 * transparente, clique-através por padrão — o console de antes não existe
 * mais como janela separada, é o mesmo BrowserWindow com outra configuração.
 *
 * Nunca chame `.hide()`/`.show()` depois de criada: é a mesma regra do
 * HudService (ver hud.ts) — `setContentProtection` fica bugado depois de um
 * hide/show (electron#29085), voltando como retângulo preto na captura.
 * "Fechar" o chat é só devolver o foco e voltar a ignorar o mouse
 * (`janela:hover`/`janela:desfocar-chat`), a janela em si sempre existe.
 */
function createWindow(): void {
  const area = screen.getPrimaryDisplay().bounds

  mainWindow = new BrowserWindow({
    x: area.x,
    y: area.y,
    width: area.width,
    height: area.height,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    resizable: false,
    movable: false,
    show: false,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      backgroundThrottling: false
    }
  })

  mainWindow.setAlwaysOnTop(true, 'screen-saver')
  mainWindow.setIgnoreMouseEvents(true, { forward: true })
  mainWindow.setContentProtection(true)

  mainWindow.on('ready-to-show', () => {
    mainWindow?.showInactive()
    mainWindow?.setContentProtection(true)
  })

  // Sem titulo/moldura não há botão de fechar — isto só existe como rede de
  // segurança contra um Alt+F4 acidental enquanto o chat está focado. Nunca
  // esconde (ver comentário da função); só recusa fechar.
  mainWindow.on('close', (e) => {
    if (saindoDeVerdade) return
    e.preventDefault()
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
    auditoria.write('console-processo-morreu', {
      reason: details.reason,
      exitCode: details.exitCode
    })
  })
  mainWindow.webContents.on('console-message', (evt) => {
    if (evt.level === 'error' || evt.level === 'warning') {
      auditoria.write('console-erro-js', {
        level: evt.level,
        message: evt.message,
        line: evt.lineNumber
      })
    } else if (evt.message.startsWith('[obs]')) {
      // Migalhas deliberadas do renderer (console.info('[obs] ...')) — o
      // Jean tem content protection ligado (docs/G1-HUD.md), então nunca
      // consegue tirar print da ilha; isto é o jeito de eu confirmar pelo
      // log o que a UI realmente montou/mostrou, sem depender de screenshot
      // (achado testando a 7.8.5, 2026-08-26).
      auditoria.write('ui-observado', { mensagem: evt.message.slice(5).trim() })
    }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

/**
 * Manda o evento para a ilha. Espelhava também para o HUD (docs/G1-HUD.md)
 * até o orb hibernar (docs/G7.8-PALCO.md §7.8.2) — a linha da ilha assumiu
 * a leitura de estado de relance. Desde a 9.5 (docs/G9-CABINE.md §4) espelha
 * também para a mesa: este é o ÚNICO funil por onde todo `MikoshiEvent` já
 * passava antes de existir um segundo hospedeiro — inclusive os eventos
 * `'trabalho'`/`'trabalho-espelho'` que o `TrabalhoService` emite direto
 * (não passam pelo trio observador/fala/reconhecimento de `criarAgente`), e
 * que a mesa também precisa para o Espelho. Plugar aqui, e não naquele
 * trio, é o que garante "todo evento", não só os de turno do agente.
 */
function emitToRenderer(evt: MikoshiEvent): void {
  mainWindow?.webContents.send('mikoshi:event', evt)
  // [orb hiberna — 7.8.2] hud?.emitir(evt)
  mesa?.notificar(evt)
}

/**
 * Traz o painel de chat da ilha para frente (docs/G7.7-OVERLAY.md) — bandeja,
 * clique no orb e lembrete disparado usam isto. A janela nunca é escondida
 * nem mostrada de novo (ver comentário de `createWindow`): "abrir" aqui é só
 * avisar o renderer, que decide o `modo` e pede foco pela ilha.ts local.
 */
function abrirChat(): void {
  emitToRenderer({ kind: 'abrir-chat' })
}

/** Evita medir duas vezes se o Jean fechar e reabrir o palco rapidinho. */
let medicaoPalcoAgendada: ReturnType<typeof setTimeout> | null = null

/**
 * Custo do palco aberto (docs/G7.8-PALCO.md §7.8.3) — critério de aceite é
 * "medido, não estimado", mesmo espírito do `registrarMetricas` do HUD
 * (hud.ts). Uma amostra ~5s depois de focar dá tempo do véu/coluna
 * estabilizarem antes de medir.
 */
function agendarMedicaoPalco(): void {
  if (medicaoPalcoAgendada || !mainWindow) return
  medicaoPalcoAgendada = setTimeout(() => {
    medicaoPalcoAgendada = null
    if (!mainWindow) return
    const pid = mainWindow.webContents.getOSProcessId()
    const proc = app.getAppMetrics().find((p) => p.pid === pid)
    if (!proc) return
    auditoria.write('palco-desempenho', {
      cpuPct: Number(proc.cpu.percentCPUUsage.toFixed(1)),
      memoriaMB: proc.memory ? Math.round(proc.memory.workingSetSize / 1024) : null
    })
  }, 5000)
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
  return join(
    app.getPath('appData'),
    'Microsoft',
    'Windows',
    'Start Menu',
    'Programs',
    'Startup',
    'Mikoshi.lnk'
  )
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
  tray.on('click', () => abrirChat())
  atualizarTray()
}

function atualizarTray(): void {
  if (!tray) return
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: 'Mostrar Mikoshi',
        click: () => abrirChat()
      },
      { type: 'separator' },
      {
        label: 'Mudo',
        type: 'checkbox',
        checked: mudo,
        click: (item) => definirMudo(item.checked)
      },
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
      auditoria.write('latencia-voz', {
        ms_apos_silencio: ms,
        silencio_ms: 800,
        total_ms: ms + 800
      })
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

// --- Reconhecimento imediato (etapa 9.8 item 1, docs/G9-CABINE.md §4 9.8) ---
// Um turno por voz que dispara uma ferramenta e ainda não disse nada solta
// uma frase curta da persona enquanto espera ("deixa eu ver"), para não
// parecer que ela sumiu. Custo zero, sensação de presença. No máximo uma
// por turno, e nunca a mesma duas vezes seguidas (sortearFrase, persona.ts).
let turnoAtualPorVoz = false
let reconhecimentoFaladoNesteTurno = false
let reconhecimentoTimer: ReturnType<typeof setTimeout> | null = null
let ultimaFraseReconhecimento: string | null = null
const ATRASO_RECONHECIMENTO_MS = 900

function limparTimerReconhecimento(): void {
  if (reconhecimentoTimer) {
    clearTimeout(reconhecimentoTimer)
    reconhecimentoTimer = null
  }
}

/**
 * Alimentada pelo mesmo trio de eventos que já chega em `alimentarFala`
 * (tool-start, text-delta, e por tabela block-done). O block-done não cancela
 * nada aqui: ele marca o fim do BLOCO que descreve a chamada da ferramenta,
 * não o fim da execução dela. Cancelar nele apagaria o timer segundos antes
 * de a ferramenta responder de verdade, e a frase nunca sairia.
 */
function reconhecimentoImediato(evt: MikoshiEvent): void {
  if (evt.kind === 'tool-start') {
    if (!turnoAtualPorVoz || reconhecimentoFaladoNesteTurno) return
    limparTimerReconhecimento()
    reconhecimentoTimer = setTimeout(() => {
      reconhecimentoTimer = null
      // Reconferido na hora de falar, não só ao agendar: modo discreto, mudo
      // ou uma frase já dita por outro caminho podem ter mudado nesse meio
      // segundo.
      if (reconhecimentoFaladoNesteTurno || sentencasFaladas > 0) return
      if (mudo || !voz?.pronto || contexto?.discreto) return
      const persona = carregarPersona(baseDir, sementeDir, auditoria)
      const frase = sortearFrase(frasesDeReconhecimento(persona), ultimaFraseReconhecimento)
      if (!frase) return
      ultimaFraseReconhecimento = frase
      reconhecimentoFaladoNesteTurno = true
      auditoria.write('reconhecimento-falado', { frase })
      // Nota discreta no chat (não é resposta da assistente) + a mesma fala
      // que qualquer sentença normal, pelo caminho voice.falar → voz-audio.
      emitToRenderer({ kind: 'nota', texto: frase })
      void falar(frase)
    }, ATRASO_RECONHECIMENTO_MS)
  } else if (evt.kind === 'text-delta' || evt.kind === 'turn-done' || evt.kind === 'error') {
    // Ela já está respondendo, ou o turno acabou: a ferramenta não demorou o
    // bastante para valer a frase de espera.
    limparTimerReconhecimento()
  }
}

// Mensagens ditas levam um marcador: o system prompt pede resposta curta,
// "como quem fala", para o que será lido em voz alta.
const MARCADOR_VOZ = ' [voz]'

/**
 * A MENSAGEM DESTE TURNO, COMO O JEAN A ESCREVEU (item 12 de
 * docs/PONTOS-FRACOS-ARQUITETA.md).
 *
 * Aqui é o último ponto em que o texto dele ainda é o texto dele: daqui para
 * frente ele entra num turno de modelo, e o que sair do outro lado é
 * interpretação. Guardar uma cópia agora é o "medido, não relatado" do lado
 * certo da ponte — e é ela que o `entregar_a_arquiteta` manda ao gate do plano,
 * num campo que nenhum modelo escreve.
 *
 * Turno que NÃO começou com fala dele — a notícia da arquiteta, o arnês de
 * teste — zera a variável em vez de deixar a mensagem anterior de pé. A
 * mensagem velha estaria ali por acidente de ordem, e o gate a mostraria com o
 * título "como o Jean escreveu": mentira mais cara que silêncio.
 *
 * O marcador de voz não entra: ele é instrução para ela, não palavra dele.
 */
let mensagemDoTurno = ''

function enviarAoAgente(texto: string, porVoz: boolean, origem: Origem = 'jean'): void {
  divisor = new DivisorDeSentencas()
  sentencasFaladas = 0
  mensagemDoTurno = origem === 'jean' ? texto : ''
  turnoAtualPorVoz = porVoz
  reconhecimentoFaladoNesteTurno = false
  limparTimerReconhecimento()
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
    emit: emitToRenderer,
    // A arquiteta mora na VPS desde a 8.4b e não tem como falar com o Jean
    // sozinha — "alcançar o Jean" é papel da Mikoshi local (§0.6.3: ela vira
    // interface, roteadora e MENSAGEIRA). Aqui a pergunta vira nota no chat e
    // um turno da conversa, que é o que faz ele ver mesmo se estiver noutra
    // coisa. Ela continua parada esperando; nada expira.
    aoPerguntar: (apelido, pergunta) => {
      const rotulo = pergunta.tipo === 'gate-plano' ? 'quer o seu ok no plano' : 'tem uma pergunta'
      emitToRenderer({ kind: 'nota', texto: `🏗 a arquiteta do "${apelido}" ${rotulo}` })
      abrirChat()
      enviarAoAgente(
        `[arquiteta:${apelido}] A arquiteta que conduz a atividade no projeto "${apelido}" parou e ${rotulo}. ` +
          `Mostre isto ao Jean com as suas palavras e ESPERE a resposta dele — não responda por ele. ` +
          `Quando ele responder, chame responder_a_arquiteta.

${pergunta.texto}`,
        false,
        'arquiteta'
      )
    },
    // O outro lado do mesmo canal (item 2 de docs/PONTOS-FRACOS-ARQUITETA.md):
    // quando ela CONCLUI (ou o vigia vê que a sessão parou de andar), nada
    // avisava ninguém — a pasta migrava para `~/backlog/` e o Jean só descobria
    // ao abrir o app e reparar na falta. Segue o `aoPerguntar` à risca, com uma
    // diferença de propósito: aqui NÃO se espera resposta. É notícia, não gate.
    aoAvisar: (apelido, aviso) => {
      const rotulo =
        aviso.tipo === 'concluida'
          ? 'concluiu a atividade'
          : aviso.tipo === 'cancelada'
            ? 'cancelou a atividade'
            : aviso.tipo === 'conflito'
              ? // Notícia, não pedido: ela já vai resolver com uma fase nova. O
                // Jean fica sabendo que aprovou como independentes duas fases
                // que não eram — antes, isso só aparecia diluído na deriva.
                'teve duas fases colidindo no merge'
              : 'está parada sem progresso'
      emitToRenderer({ kind: 'nota', texto: `🏗 a arquiteta do "${apelido}" ${rotulo}` })
      abrirChat()
      enviarAoAgente(
        `[arquiteta:${apelido}] A arquiteta que conduz a atividade no projeto "${apelido}" ${rotulo}. ` +
          `Conte isto ao Jean com as suas palavras, curto. Ele NÃO precisa responder nada — ` +
          `ninguém está esperando por ele desta vez.

${aviso.texto}`,
        false,
        'arquiteta'
      )
    }
  })
  // Reata o que ficou rodando na VPS enquanto o app estava fechado (etapa 8.4,
  // docs/G8-MIKOSHI-SERVIDOR.md §6): a sessão destacada sobrevive ao app, então
  // abrir a Mikoshi tem que ser reencontrar o trabalho, não perdê-lo de vista.
  // Sem `await`: são idas ao servidor, e nada da abertura depende delas.
  void trabalho.reconectarTudo()

  // A miniatura ao vivo da cabine (docs/G9-CABINE.md §4 9.3, Fase 4 do G.9):
  // usa o MESMO `trabalho.cabine` que as ferramentas dela chamam — nenhum
  // segundo cliente SSH. Fica parada (custo zero) até a vitrine ou a mesa
  // avisarem, pelo canal `cabine:observar`, que alguém está olhando.
  miniaturaCabine = new MiniaturaCabineService({
    cabine: trabalho.cabine,
    emit: emitToRenderer,
    log: auditoria
  })
  tunelCabine = new TunelCabine({ log: auditoria })

  const estadoSessao = new EstadoSessao(estadoPath)

  // Bloco F: ao fim do dia, promove fatos do diário para o perfil sozinha —
  // silenciosa por decisão do Jean, nada aparece no chat nem na voz.
  reflexao = new ReflexaoDiaria({
    baseDir,
    memoria,
    log: auditoria
  })
  reflexao.iniciar()

  // [orb hiberna — 7.8.2] A presença dela era o overlay do HUD (docs/G1-HUD.md);
  // a ilha assumiu o papel. hud = new HudService({ log: auditoria, hudConfigPath, aoAbrirConsole: () => abrirChat() })

  // O que está acontecendo no PC agora — janela, mídia, reunião, ociosidade
  // (docs/G5-CONTEXTO-WAKEWORD.md).
  contexto = new ContextoService({
    raizProjeto,
    log: auditoria,
    // [orb hiberna — 7.8.2] onMudancaTelaCheia comandava o HUD sumindo em tela
    // cheia (docs/G1-HUD.md §7). Sem consumidor por ora — a linha da ilha
    // continua aparecendo mesmo sobre vídeo/jogo, é o ponto dela existir
    // (docs/G7.7-OVERLAY.md §4). Não remover a opção do ContextoService.
    onMudancaTelaCheia: () => {},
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
      // TODO(7.7.4): trocar por só piscar a linha de pendência — abrir o chat
      // inteiro para um lembrete é mais do que o G7.7 pediu, mas preserva o
      // comportamento de antes até a linha existir.
      abrirChat()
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
    contexto,
    projetos,
    trabalho,
    sementeDir,
    () => mensagemDoTurno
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
      persona: () => carregarPersona(baseDir, sementeDir, auditoria),
      resumeSessionId,
      mcpServers: { mikoshi: ferramentas, ...custom },
      onSessionId: (id) => estadoSessao.salvar(id),
      linhaDeContexto: () => contexto?.linhaParaTurno() ?? '',
      apelidosDeProjetos: () => projetos.listar().map((p) => p.apelido),
      emit: (evt) => {
        registrador?.observar(evt)
        alimentarFala(evt)
        reconhecimentoImediato(evt)
        emitToRenderer(evt)
      }
    })
  }

  // Um registro por turno (pergunta, resposta, ferramentas, custo) — é o que
  // permite comparar modelos com medida em vez de impressão. O custo fica só
  // no log: desde 2026-08-25 a Mikoshi consome o plano da assinatura, não
  // saldo de API, então não há orçamento em dinheiro para controlar.
  registrador = new RegistradorDeTurno(auditoria)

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
      texto:
        '⚠ não consegui registrar o atalho de pânico (Ctrl+Alt+P) — outro programa já usa essa combinação'
    })
  }

  /**
   * Zera a conversa em curso (a memória de longo prazo continua intacta).
   *
   * Virou função com nome porque o arnês de testes precisa exatamente disto:
   * sem começar limpo, cada rodada do roteiro herdava a anterior e a Mikoshi
   * respondia "já fiz isso antes" — o que é o comportamento CERTO dela, mas
   * transformava a medição em lixo. Duas rodadas iguais têm que ser iguais.
   *
   * Declaração de função (não `const`): referenciada pelo `despacho` logo
   * abaixo antes desta linha do arquivo — uma declaração de função é
   * hoisted inteira (corpo incluso), um arrow em `const` cairia na zona
   * morta temporal.
   */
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
    emitToRenderer({
      kind: 'nota',
      texto: '🧹 nova conversa (ela ainda lembra de tudo na memória)'
    })
  }

  /**
   * O despacho único (docs/G9-CABINE.md §4 9.5, entrega 2): cada canal que
   * antes só existia como `ipcMain.on(canal, ...)` vira uma entrada aqui,
   * registrada UMA vez logo abaixo — o IPC e o WebSocket da mesa (`mesa.ts`)
   * chamam o MESMO `despacho[canal]`, então uma ferramenta nova ou uma regra
   * de negócio só é escrita num lugar (§0.3.2: nunca um segundo lugar que
   * declara a mesma verdade). O `payload` chega como `unknown` porque o WS
   * não tem o tipo do TypeScript do lado de cá — cada handler faz a mesma
   * checagem de forma que já fazia lendo o argumento do `ipcMain.on`.
   */
  const despacho: Record<string, ManipuladorCanal> = {
    'config:pedir-autostart': () => {
      emitToRenderer({ kind: 'autostart', ligado: autostartLigado() })
    },

    'config:autostart': (payload) => {
      definirAutostart(payload === true)
    },

    'config:pedir-contexto': () => {
      emitToRenderer({ kind: 'contexto-percebendo', ligado: contexto?.percebendo ?? true })
    },

    'config:contexto': (payload) => {
      const ligado = payload === true
      if (ligado) contexto?.retomar()
      else contexto?.pausar()
      auditoria.write('contexto-percebendo', { ligado })
      emitToRenderer({ kind: 'contexto-percebendo', ligado })
    },

    // --- A ilha (docs/G7.7-OVERLAY.md) — soLocal: não existe fora do Electron ---
    'janela:hover': (payload) => {
      mainWindow?.setIgnoreMouseEvents(payload !== true, { forward: true })
    },

    'janela:focar-chat': () => {
      mainWindow?.setFocusable(true)
      mainWindow?.focus()
      agendarMedicaoPalco()
    },

    'janela:desfocar-chat': () => {
      mainWindow?.blur()
      mainWindow?.setFocusable(false)
      if (medicaoPalcoAgendada) {
        clearTimeout(medicaoPalcoAgendada)
        medicaoPalcoAgendada = null
      }
    },

    // --- Espelhos do modo trabalho (docs/G7.8-PALCO.md §7.8.5) ---
    // O checklist não vem mais de disco local (8.4b): o `atividade.json` mora na
    // VPS, junto da pasta da atividade. O que a UI recebe é o último resumo que a
    // arquiteta anunciou pelo JSONL — e reconectar relê o arquivo desde a
    // primeira linha, então o reflexo se refaz sozinho ao reabrir o app.
    'atividade:pedir-ativa': () => {
      trabalho.pedirAtividade()
    },

    'trabalho:pedir-espelho': (payload) => {
      if (typeof payload === 'string' && payload) trabalho.pedirEspelho(payload)
    },

    'trabalho:interromper': (payload) => {
      if (typeof payload === 'string' && payload) trabalho.interromper(payload)
    },

    // O RECADO (item 4 de docs/PONTOS-FRACOS-ARQUITETA.md): falar com uma
    // atividade em curso sem cortá-la. Objeto e não dois argumentos porque o
    // texto é livre — mesmo formato de 'atividade:pedir-doc', logo abaixo.
    'trabalho:recado': (payload) => {
      const { apelido, texto } = (payload ?? {}) as { apelido?: string; texto?: string }
      if (typeof apelido !== 'string' || !apelido) return
      if (typeof texto !== 'string' || !texto.trim()) return
      void trabalho.recado(apelido, texto)
    },

    'trabalho:assumir': (payload) => {
      if (typeof payload === 'string' && payload) void trabalho.assumir(payload)
    },

    // --- A cabine (docs/G9-CABINE.md §4 9.3) ---
    // Permitido pelo WS (não é só-local): a vitrine manda pelo IPC, a mesa
    // pelo WebSocket quando a aba fica visível/oculta — os dois caem no
    // mesmo contador de `MiniaturaCabineService.observar`.
    'cabine:observar': (payload) => {
      miniaturaCabine?.observar(payload === true)
    },

    // Só-local (ver CANAIS_SO_LOCAIS abaixo): precisa de `shell.openExternal`,
    // que só existe dentro do Electron. Garante o túnel SSH (reaproveitado se
    // já vivo) e só então abre o noVNC — com uma folga curta na primeira vez,
    // para o `ssh -N -L` terminar o handshake antes do navegador tentar.
    'trabalho:assumir-cabine': () => {
      const abriuAgora = tunelCabine?.garantir() ?? false
      const abrirNoVnc = (): void => {
        shell.openExternal('http://127.0.0.1:6080/vnc.html?autoconnect=1&resize=scale')
      }
      if (abriuAgora) setTimeout(abrirNoVnc, 1000)
      else abrirNoVnc()
    },

    // async porque a .IA do projeto pode morar noutra máquina (G.8 §0.3):
    // ler o doc da atividade passou a ser ida por SSH, não leitura de disco.
    'atividade:pedir-doc': async (payload) => {
      const { apelido, tipo } = (payload ?? {}) as {
        apelido?: string
        tipo?: 'atividade' | 'overview'
      }
      if (typeof apelido !== 'string' || !apelido) return
      const projeto = projetos.obter(apelido)
      const markdown = !projeto
        ? null
        : tipo === 'overview'
          ? await projetos.lerIA(projeto, 'architecture/overview.md')
          : // A pasta da atividade viva é `~/atividades/<apelido>-*` na máquina
            // do projeto (G8 §4). Sem AtividadeService local para consultar, a
            // pasta é a verdade — mesma regra que a arquiteta usa lá.
            await projetos.lerDocAtividadeViva(projeto)
      emitToRenderer({
        kind: 'atividade-doc',
        apelido,
        tipo: tipo === 'overview' ? 'overview' : 'atividade',
        markdown
      })
    },

    // --- Voz — soLocal: sentidos do PC do Jean, a mesa não tem microfone ---
    'voz:audio': async (payload) => {
      const pcm = payload as Uint8Array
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
    },

    // Escuta contínua (wake word): cada frase captada vem para cá. Só vira ação
    // se começava com "Mikoshi"; o resto é descartado sem registro — é conversa
    // do Jean com outras pessoas, não com ela.
    'voz:ambiente': async (payload) => {
      const { pcm, duranteFala } = (payload ?? {}) as {
        pcm?: Uint8Array
        duranteFala?: boolean
      }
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
    },

    'voz:pc-capturado': (payload) => {
      const dados = (payload ?? {}) as { id: string; pcm: Uint8Array | null }
      percepcao?.entregarAudio(dados.id, dados.pcm ? Buffer.from(dados.pcm) : null)
    },

    'voz:mudo': (payload) => {
      definirMudo(payload === true)
    },

    'chat:send': (payload) => {
      const text = payload as string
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
    },

    'chat:tool-response': (payload) => {
      const dados = payload as { id: string; approved: boolean } | undefined
      if (dados && typeof dados.id === 'string') {
        // Roteado pela central de confirmações — atende tanto o agente
        // principal quanto qualquer subagente de projeto em andamento.
        responderConfirmacao(dados.id, dados.approved === true)
      }
    },

    'chat:interrupt': () => {
      void agent?.interrupt()
      computador?.encerrarSessao('turno interrompido')
      divisor.finalizar() // descarta o texto pendente: não falar o que foi cortado
      emitToRenderer({ kind: 'voz-silenciar' })
    },

    'chat:nova-conversa': () => void comecarNovaConversa()
  }

  // Canais que só fazem sentido dentro do Electron — a mesa (`mesa.ts`)
  // recusa com o log 'mesa-canal-recusado' em vez de chamar `despacho[canal]`.
  const CANAIS_SO_LOCAIS = new Set([
    'janela:hover',
    'janela:focar-chat',
    'janela:desfocar-chat',
    'voz:audio',
    'voz:ambiente',
    'voz:pc-capturado',
    'config:autostart',
    'config:pedir-autostart',
    'trabalho:assumir-cabine'
  ])

  for (const canal of Object.keys(despacho)) {
    ipcMain.on(canal, (_event, payload) => {
      void despacho[canal](payload)
    })
  }

  // O servidor da mesa (docs/G9-CABINE.md §4 9.5, Fase 2): sempre ligado, só
  // em loopback — o custo é zero enquanto ninguém conecta e é o Jean quem
  // decide abrir a porta 47822 (mesma decisão já tomada para o arnês, 47821).
  // `pastaMesaEstatica` usa o MESMO caminho que `createWindow()` usa para
  // `loadFile` (só muda a extensão do arquivo servido): em produção é
  // `out/renderer` de verdade; em dev, exige `npm run build` ao menos uma
  // vez — a mesa não faz proxy para o Vite dev server, fora do escopo desta
  // fase (a ilha em dev usa `ELECTRON_RENDERER_URL`, caminho que a mesa não
  // tem como imitar sem um proxy HTTP dedicado).
  const pastaMesaEstatica = join(__dirname, '../renderer')
  mesa = new ServidorMesa({
    baseDir,
    diretorioEstatico: pastaMesaEstatica,
    despacho,
    canaisSoLocais: CANAIS_SO_LOCAIS,
    log: auditoria
  })
  mesa.iniciar()

  createWindow()
  criarTray()
  // [orb hiberna — 7.8.2] hud.criar()

  // Spike descartável da 7.7.1 (docs/G7.7-OVERLAY.md) — nunca entra sozinho.
  if (process.env.MIKOSHI_SPIKE_OVERLAY === '1') {
    new OverlaySpikeService(auditoria).criar()
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
    else abrirChat()
  })
})

app.on('before-quit', () => {
  saindoDeVerdade = true
  // O túnel do noVNC (docs/G9-CABINE.md §4 9.3) — um `ssh -N` órfão não
  // serve para nada sem o resto do Mikoshi de pé.
  tunelCabine?.encerrar()
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
  voz?.parar()
  reflexao?.parar()
  contexto?.parar()
  mesa?.parar()
  miniaturaCabine?.destruir()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
