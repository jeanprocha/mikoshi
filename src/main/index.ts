import {
  app,
  shell,
  BrowserWindow,
  dialog,
  Menu,
  Tray,
  desktopCapturer,
  globalShortcut,
  ipcMain,
  nativeImage,
  powerMonitor,
  screen,
  session
} from 'electron'
import { query } from '@anthropic-ai/claude-agent-sdk'
import { existsSync, mkdirSync, rmSync } from 'fs'
import { dirname, join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { AgentService } from './agent'
import { AssuntosService, linhaDeContextoAssuntos } from './assuntos'
import { BriefingManha } from './briefingManha'
import { criarBuscaGoogle } from './buscaGoogle'
import { configurarAutenticacao, type ModoAuth } from './env'
import { AuditLog } from './logger'
import { normalizar, detectarChamado } from './chamado'
import { responder as responderConfirmacao } from './confirmacoes'
import { EstadoSessao } from './estadoSessao'
import {
  PreferenciasService,
  camposTravadosPorEnv,
  modeloEfetivo,
  especulacaoEfetiva,
  backchannelEfetivo
} from './preferencias'
import { ComputadorService } from './computador'
import { ContextoService } from './contexto'
import { criarFerramentas } from './ferramentas'
import { foiVoltaDeOciosidadeLonga, IniciativasService, montarRelatoDaVolta } from './iniciativas'
import { TelegramService } from './telegram'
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
import { EspeculacaoDeTurno, type ResultadoFinal } from './especulacao'
import {
  CosturaDeFala,
  deveEmendarNoTurnoAnterior,
  mesclarContinuacao,
  pareceInacabada
} from './costura'
import { decidirBackchannel } from './backchannel'
import { PercepcaoService } from './percepcao'
import { ProjetosService } from './projetos'
import {
  TrabalhoService,
  textoFinalDaRespostaPergunta,
  turnoSinteticoDecisaoDoPlano,
  turnoSinteticoRespostaPergunta,
  validarDecisaoDoPlano
} from './trabalho'
import { interpretarComando, type CtxComandos } from './comandosDeBarra'
import { interpretarSpecAprovada, interpretarPlanoAprovado } from './documentosAprovados'
import { ServicoSsh, definirServicoSshPadrao, fecharServicoSshPadrao } from './sshVps'
import {
  canalDeFala,
  linhaDePerguntaAberta,
  sortearFraseDoBanco,
  type PerguntaAbertaParaContexto
} from './fraseDaArquiteta'
import {
  formatarDocumentosAtividade,
  formatarSecaoProjetos,
  interpretarHistoricoBruto
} from './historicoProjeto'
import {
  baixarDocumentoVps,
  hostVps,
  lerArquivoVps,
  lerDocumentoVps,
  listarVps,
  statDocumentoParaDownload
} from './arquivosVps'
import { destinoPermitido, nomeSeguroNoWindows } from './downloads'
import { nomeDoCaminho } from '../shared/documentos'
import { spawn as spawnPty } from '@lydell/node-pty'
import {
  GerenciadorTerminais,
  payloadAbrirValido,
  payloadEscreverValido,
  payloadFecharValido,
  payloadRedimensionarValido
} from './terminais'
import {
  abrirConversa as abrirConversaSdk,
  agruparConversa as agruparConversaSdk,
  listarConversas as listarConversasSdk,
  renomearConversa as renomearConversaSdk,
  sessionIdValido
} from './conversas'
import { atualizarMemoriaDeTrabalho } from './memoriaTrabalho'
import { MiniaturaCabineService } from './miniaturaCabine'
import { criarDisparoComDebounce, sincronizarMente } from './sincronizarMente'
import { TunelCabine } from './tunelCabine'
import { DivisorDeSentencas } from './sentencas'
import { markdownParaFala, dividirLongas } from './leitura'
import { VoiceService, type VoiceStatus } from './voice'
import { FalaOuvida } from './falaOuvida'
import { EscutaService } from './escuta'
// [orb hiberna — 7.8.2] SinalAudio só era usado pelo canal 'hud:sinal'
import type { Anexo, MikoshiEvent, ResumoAtividade } from '../shared/types'
import { ServidorMesa, type ManipuladorCanal } from './mesa'
import { guardarAnexos, montarBlocos } from './anexos'
import { tamanhoBase64, validarAnexos } from '../shared/anexos'
import { acaoDeSoltar, decidirPorMemoria, type MotivoSoltarJanela } from './zeladorMemoria'

// Tudo que a Mikoshi gera em runtime mora em ~/Mikoshi (fora do repositório).
const baseDir = join(app.getPath('home'), 'Mikoshi')
const workspaceDir = join(baseDir, 'workspace')
const logDir = join(baseDir, 'logs')
const backupDir = join(baseDir, 'backup')
const memoriaDir = join(baseDir, 'memoria')
/** G.19 (docs/G19-ASSUNTOS.md) — `~/Mikoshi/assuntos/<categoria>/<id>.md`. */
const assuntosDir = join(baseDir, 'assuntos')
const ferramentasDir = join(baseDir, 'ferramentas')
/** G.13 §10: onde cada anexo enviado na conversa ganha uma cópia — `AAAA-MM-DD/hhmmss-<nome seguro>` (ver `main/anexos.ts`). */
const anexosDir = join(baseDir, 'anexos')
/** Raiz do repositório — onde ficam o sidecar de voz e os scripts de launcher. */
const raizProjeto = is.dev ? process.cwd() : join(app.getAppPath(), '..')
/** Onde mora a semente de `ponte/` dentro do app (metodologia, persona). */
const sementeDir = join(raizProjeto, 'ponte')
const estadoPath = join(baseDir, 'estado.json')
const lembretesPath = join(baseDir, 'lembretes.json')
// [orb hiberna — 7.8.2] const hudConfigPath = join(baseDir, 'hud.json')
const tokenTestePath = join(baseDir, 'teste-token.txt')
/** G.14 onda 3 (docs/G14-AUDITORIA.md §11c): modelo/especulação/backchannel — o resto do que O AGORA e Ajustes controlavam (escuta, mudo, microfone, autostart, contexto) já tinha lugar; estes três só existiam como env var. */
const preferenciasPath = join(baseDir, 'preferencias.json')
const preferencias = new PreferenciasService(preferenciasPath)
const auditoria = new AuditLog(logDir)
// A env var sempre venceu (válvula de escape do Jean) — isto só deixa uma
// marca no log de que uma preferência gravada está sendo ignorada agora,
// para não virar mistério ("mudei na tela e não fez efeito nenhum").
for (const [campo, travado] of Object.entries(camposTravadosPorEnv())) {
  if (travado) auditoria.write('preferencia-ignorada-por-env', { campo })
}
// buscar_no_google (incidente do Athletico Paranaense, 2026-09-09): a chave
// vive em ~/Mikoshi/serper-token.txt, lida uma vez por `buscaGoogle.ts`.
const buscaGoogle = criarBuscaGoogle({ baseDir, log: auditoria })

// UMA MENTE (docs/G9-CABINE.md §3, Fase 6/7a do G.9) — a VPS que espelha
// memória e persona é a mesma que a cabine/conversa usam (sincronizarMente.ts,
// conversa.ts, ponte/conversa.mjs). Mesmo alias e mesma variável de ambiente
// de `cabine.ts`/`tunelCabine.ts`: é a MESMA VPS, não uma segunda.
const HOST_MENTE = process.env.CABINE_SSH_HOST || 'mikoshi'
const MEMORIA_REMOTA = '~/mikoshi-conversa/memoria'
const PERSONA_REMOTA_DIR = '~/mikoshi-conversa'
/** G.19 (docs/G19-ASSUNTOS.md §1.3) — mesmo mecanismo de memória, par próprio. */
const ASSUNTOS_REMOTA = '~/mikoshi-conversa/assuntos'

// INICIATIVA (docs/G9-CABINE.md §4 9.6) — quanto tempo parado conta como
// "ele voltou de uma ausência longa" (dispara o "enquanto você não estava").
// Uma ida ao banheiro (2-3 min, já coberta por `linhaParaTurno`) não deveria
// virar relato; vinte minutos é o número que o próprio plano usa (§1, cena
// das 16:10).
const LIMIAR_VOLTA_MS = 20 * 60_000
/** Marca "ele mexeu de novo" — folga sobre o intervalo de poll (15 s) para não confundir uma pausa curta entre polls com "nunca ficou ocioso". */
const LIMIAR_ATIVO_MS = 5_000
/** G.24 §2.2/A1 (docs/G24-ANALISE-DE-USO-E-UX.md): acima disto, `EscutaService` considera o PC ocioso para o motivo `'ociosidade'` — uma frase curta sem o nome dela (ex.: a alucinação "Tchau, tchau." do Whisper) só vira turno se o Jean estiver mesmo ali. 2 minutos, o mesmo número que a proposta A1 mediu. */
const LIMIAR_OCIOSO_ESCUTA_MS = 120_000

let mainWindow: BrowserWindow | null = null
/** O servidor da mesa (docs/G9-CABINE.md §4 9.5) — null até `app.whenReady()` montar o despacho. */
let mesa: ServidorMesa | null = null
let agent: AgentService | null = null
let voz: VoiceService | null = null
let percepcao: PercepcaoService | null = null
let computador: ComputadorService | null = null
let registrador: RegistradorDeTurno | null = null
/** G.19 (docs/G19-ASSUNTOS.md) — null até `app.whenReady()` instanciar; parado no `will-quit`. */
let assuntos: AssuntosService | null = null
let reflexao: ReflexaoDiaria | null = null
let contexto: ContextoService | null = null
/** A escuta permanente (reescrita de 2026-09-09, ver escuta.ts) — null até `app.whenReady()` ligar. */
let escuta: EscutaService | null = null
/** A miniatura ao vivo da cabine (docs/G9-CABINE.md §4 9.3) — null até `app.whenReady()` ligar o laço. */
let miniaturaCabine: MiniaturaCabineService | null = null
/** O túnel SSH para o noVNC (docs/G9-CABINE.md §4 9.3, "assumir a cabine") — morto no `before-quit`. */
let tunelCabine: TunelCabine | null = null
/** O terminal embutido (G.13 §7, docs/G13-PALCO-NO-USO-REAL.md) — null até `app.whenReady()` montar o despacho; morto no `will-quit`. */
let terminais: GerenciadorTerminais | null = null
/**
 * G.24 §3.F (docs/G24-ANALISE-DE-USO-E-UX.md §3.F) — a Mikoshi no bolso.
 * Instanciada perto do fim do boot (depois de `despacho` existir, ver
 * `docs/G26-TELEGRAM.md`); `null` até lá e para sempre sem token em
 * `~/Mikoshi/telegram.txt`. As closures de `aoPerguntar`/`aoAvisar` (dentro
 * da construção de `TrabalhoService`, mais abaixo) leem esta variável só
 * quando de fato disparam — bem depois da atribuição, mesmo padrão de
 * `contexto`/`terminais` acima.
 */
let telegram: TelegramService | null = null
/**
 * O último checklist que a arquiteta anunciou, capturado do MESMO funil que
 * `emitToRenderer` já é para todo `MikoshiEvent` (ver o comentário dela) —
 * sem isto o briefing da manhã não teria como saber o estado da atividade
 * sem duplicar o que `TrabalhoService` já guarda (proibido pela §0.3.2:
 * nunca um segundo lugar declarando a mesma verdade). `trabalho.pedirAtividade()`
 * reemite o resumo atual sob demanda; aqui só se guarda o último visto.
 */
let ultimaAtividadeResumo: ResumoAtividade = null
/** Como a Mikoshi se autentica — definido no boot (ver env.ts). */
let modoAuth: ModoAuth = 'nenhum'
/** Avisos de lembrete calados pelo modo discreto — falam quando ele acaba (docs/G5 §1.3). */
const lembretesRepresados: string[] = []
// [orb hiberna — 7.8.2] let hud: HudService | null = null
let divisor = new DivisorDeSentencas()
let mudo = false
let tray: Tray | null = null
let saindoDeVerdade = false
// O que foi REALMENTE ouvido, por turno (G.10.3, docs/G10-CONVERSA.md §10.3)
// — ver falaOuvida.ts para o porquê.
const falaOuvida = new FalaOuvida()
/**
 * A nota que `cortar()` deixa para a PRÓXIMA pergunta, quando o corte
 * aconteceu antes do modelo saber que foi cortado (G.10.3). Uso único: o
 * `linhaDeContexto` de `criarAgente()`, mais abaixo, lê e zera — o Agent SDK
 * não tem como editar uma mensagem já enviada na sessão (investigado contra
 * `sdk.d.ts`: `rewindFiles` só desfaz ARQUIVOS, não texto de conversa), então
 * o caminho é o mesmo hook `UserPromptSubmit` que `contexto.linhaParaTurno()`
 * já usa — não um mecanismo novo e frágil por cima da sessão.
 */
let notaDeInterrupcaoPendente: string | null = null

/**
 * G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4): a última consulta
 * `/arquiteta` respondida — uso único, mesmo molde de
 * `notaDeInterrupcaoPendente` acima. `linhaDeContexto()` (`criarAgente`, mais
 * abaixo) lê e zera no PRÓXIMO turno da Mikoshi, para ela poder continuar a
 * conversa em cima do que a Arquiteta respondeu sem essa consulta nunca ter
 * entrado na transcrição do SDK (a consulta roda numa sessão da PONTE, não na
 * conversa local). `resposta` já vem cortada aos primeiros ~600 chars — o
 * mesmo teto do §4. G.20 §7: `apelido: null` é o modo geral — a linha de
 * contexto diz "(geral)" em vez do apelido.
 */
let ultimaConsulta: { apelido: string | null; pergunta: string; resposta: string } | null = null

/**
 * G.21 §1.3 (docs/G21-EXEC-SPEC-E-PLAN.md §1.3): a última entrega
 * `/exec-spec`/`/exec-plan` bem-sucedida — uso único, mesmo molde de
 * `ultimaConsulta` acima. `linhaDeContexto()` (`criarAgente`, mais abaixo) lê
 * e zera no PRÓXIMO turno, para a Mikoshi ficar sabendo que o Jean entregou
 * um documento pronto (a entrega em si não passa por turno nenhum — é
 * `trabalho.entregarAArquiteta` direto, como a consulta).
 */
let ultimaEntregaExec: { apelido: string; comando: 'exec-spec' | 'exec-plan'; titulo: string } | null = null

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

  // Só http(s) e mailto saem para o navegador: `shell.openExternal` aceita
  // qualquer esquema (file:, ms-msdt: e afins abrem programa no Windows), e o
  // que chega aqui pode vir de texto que ninguém revisou — a resposta dela ou,
  // desde o G.13, um .md qualquer lido da VPS.
  mainWindow.webContents.setWindowOpenHandler((details) => {
    if (/^(https?:|mailto:)/i.test(details.url)) void shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // Um link comum clicado no conteúdo (sem target) navegaria a PRÓPRIA janela
  // da ilha para fora — e essa janela carrega o preload com `window.mikoshi`,
  // ou seja, uma página externa ganharia o IPC da Mikoshi. Nada navega esta
  // janela: o link abre no navegador. Âncora na mesma página segue livre.
  mainWindow.webContents.on('will-navigate', (evento, url) => {
    const atual = mainWindow?.webContents.getURL() ?? ''
    if (url.split('#')[0] === atual.split('#')[0]) return
    evento.preventDefault()
    if (/^(https?:|mailto:)/i.test(url)) void shell.openExternal(url)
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
    // G.14 §7 (docs/G14-REVISAO-DO-FRONTEND.md §7) — o incidente de
    // 2026-09-11: até esta rodada, só o log era escrito aqui. A janela
    // continuava focável e sem `setIgnoreMouseEvents` — um renderer morto
    // virava um vidro invisível travando o mouse do PC inteiro (transparente
    // + tela cheia + alwaysOnTop). `soltarJanela` é a saída de emergência.
    soltarJanela('render-process-gone')
  })
  // G.14 §7: um renderer que PAROU DE RESPONDER (não morreu — pode voltar
  // sozinho) é o mesmo risco para o mouse do PC enquanto durar. Solta a
  // janela sem recarregar (`acaoDeSoltar`) — se ele se recuperar, o hover
  // volta a abrir a interatividade sozinho (ver o comentário do `emitToRenderer({kind:'panico'})` dentro de `soltarJanela`).
  mainWindow.webContents.on('unresponsive', () => {
    auditoria.write('console-processo-nao-responde')
    soltarJanela('unresponsive')
  })
  mainWindow.webContents.on('responsive', () => {
    auditoria.write('console-processo-recuperou')
  })
  // G.14 §7 — escuta depois do reload (docs/G14-REVISAO-DO-FRONTEND.md §7):
  // a raiz do bug de hoje. Vários pedaços do estado "de boot" (achado do
  // Jean, 2026-09-10/11) só são mandados ao renderer QUANDO MUDAM — a
  // Mikoshi sabe que sidecar está pronto, ou que está muda, ou qual sessão
  // está rodando, mas nada disso é reenviado sozinho. Isso é invisível
  // enquanto a janela é sempre a MESMA (o caso normal), mas `soltarJanela`
  // (render-process-gone/unresponsive/memória/pânico/Ctrl+Alt+Shift+M) faz
  // `webContents.reload()` — o renderer novo nasce sem ter recebido NENHUMA
  // dessas emissões, e passa a mentir na tela (ex.: `vozEstado` preso no
  // `useState` inicial 'parado', a escuta contínua fica desligada de
  // verdade enquanto a chave continua mostrando ligada — log real de hoje,
  // dois 'renderer-recarregado' às 18:39 e zero 'fim-de-turno' depois).
  // `did-finish-load` roda em TODO load bem-sucedido (o primeiro também, não
  // só reload) — reemitir aqui é idempotente nesse caso (o renderer acabou
  // de nascer com os mesmos valores padrão), então não precisa distinguir os
  // dois casos para decidir SE reemite.
  //
  // O que NÃO está aqui, de propósito: gates-do-plano, atividades,
  // atividade-ativa, conversas, terminais, autostart, contexto-percebendo e
  // preferências. Todos eles já são pedidos pelo PRÓPRIO renderer dentro de
  // um `useEffect` de montagem (`useGatesDoPlano.ts`, `useAtividades.ts`,
  // `Ilha.tsx`, `App.tsx`, `useTerminais.ts`, `Configuracao.tsx`) — e
  // `webContents.reload()` remonta a árvore React inteira, então esses
  // `useEffect` disparam de novo sozinhos a cada reload, sem precisar de
  // nenhum empurrão do main. `percepcao` fica de fora também, mas por outro
  // motivo: é transiente por natureza (um sentido fica `ativo` só enquanto a
  // ferramenta MCP correspondente está em curso, segundos), sem um "estado
  // atual" persistente para reenviar — o próximo uso da ferramenta já emite
  // de novo.
  mainWindow.webContents.on('did-finish-load', () => {
    const motivo = motivoUltimoRecarregamento
    motivoUltimoRecarregamento = 'boot'
    const statusVoz = voz?.estadoAtual ?? { estado: 'parado' }
    emitToRenderer(eventoVozStatus(statusVoz))
    emitToRenderer({ kind: 'voz-mudo', mudo })
    // Só existe sessão de verdade depois do primeiro 'system/init' do SDK
    // (ver agent.ts) — sem isto, uma janela nascida ANTES do agente concluir
    // o boot receberia um 'session-init' com o modelo padrão como se fosse
    // real.
    if (agent?.sessionId) emitToRenderer({ kind: 'session-init', model: agent.modelo })
    auditoria.write('renderer-rehidratado', { motivo, voz: statusVoz.estado })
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
  // Guarda o último checklist da arquiteta (docs/G9-CABINE.md §4 9.7) — o
  // briefing da manhã lê `ultimaAtividadeResumo` depois de chamar
  // `trabalho.pedirAtividade()`, que reemite este mesmo evento sob demanda.
  if (evt.kind === 'atividade') ultimaAtividadeResumo = evt.resumo
  // `mainWindow` nunca vira `null` (não há reatribuição no `closed`), então
  // o `?.` sozinho não protege nada — ele segue apontando para uma janela
  // JÁ destruída depois do fechamento. `voz.parar()` (`will-quit`) e o
  // `exit` do sidecar chamam `onStatus` → aqui, e `.webContents` numa
  // janela destruída lança "Object has been destroyed", travando o
  // encerramento no meio (achado pelo Jean, 2026-09-10: a caixa de erro
  // sempre aparecia duas vezes ao fechar). `isDestroyed()` é o único
  // membro seguro de chamar depois da destruição.
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('mikoshi:event', evt)
  }
  // [orb hiberna — 7.8.2] hud?.emitir(evt)
  mesa?.notificar(evt)
}

/**
 * G.13 §7 (docs/G13-PALCO-NO-USO-REAL.md) — a mesma guarda de
 * `emitToRenderer` contra "Object has been destroyed", mas SEM o
 * `mesa?.notificar(evt)`: bytes de um terminal embutido (inclusive senha
 * digitada) ou conteúdo de arquivo do PC do Jean não podem atravessar a rede
 * pela mesa. `terminal-saida`/`terminal-estado` (§7) e, desde o §8,
 * `vps-listagem`/`vps-arquivo`/`vps-documento` usam esta função — todo o
 * resto do app continua em `emitToRenderer`. (Achado do §8: os três últimos
 * usavam `emitToRenderer` até esta rodada — o canal de PEDIR já era
 * só-local, `CANAIS_SO_LOCAIS` abaixo, mas a RESPOSTA vazava para a mesa
 * mesmo assim; ver o comentário em `'vps:listar'`.)
 */
function emitSoJanela(evt: MikoshiEvent): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('mikoshi:event', evt)
  }
}

/**
 * G.14 §7 — escuta depois do reload (docs/G14-REVISAO-DO-FRONTEND.md §7):
 * monta o MESMO evento 'voz-status' a partir de um `VoiceStatus`, para o
 * `onStatus` do sidecar (a cada mudança) e o `did-finish-load` da janela (um
 * renderer recém-nascido, que perdeu qualquer emissão anterior — é a raiz do
 * bug: `voz.onStatus` só dispara em TRANSIÇÃO, então um reload sem transição
 * nenhuma depois dele nunca recebia nada, e `vozEstado` no renderer ficava
 * parado no valor inicial 'parado' para sempre) usarem a MESMA fórmula do
 * `detalhe` — nunca duas contas divergindo do mesmo `VoiceStatus`.
 */
function eventoVozStatus(s: VoiceStatus): MikoshiEvent {
  return {
    kind: 'voz-status',
    estado: s.estado,
    detalhe:
      s.estado === 'pronto'
        ? `${s.engine} · ${s.device}`
        : s.estado === 'erro'
          ? s.mensagem
          : undefined
  }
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

/** O `setInterval` do vigia de memória — só existe enquanto o palco está aberto. */
let amostragemPalco: ReturnType<typeof setInterval> | null = null
/** Quantas amostras desde a última linha `palco-desempenho` no log —
 * agir nos limiares é a cada amostra, mas ESCREVER no log é mais devagar
 * (ver o comentário de `AMOSTRAS_POR_LOG`). */
let amostrasDesdeLog = 0

/** G.13 item 3: só registra 'janela:hover' quando o valor MUDA — sem isto o log vira ruído (o renderer manda a cada movimento do mouse). */
let ultimoHoverJanela: boolean | null = null

/**
 * O vigia de memória do palco (docs/G7.8-PALCO.md §7.8.3; G.14 §7,
 * docs/G14-REVISAO-DO-FRONTEND.md §7) — a ÚNICA medição de desempenho que
 * fica rodando no Windows do Jean (decisão dele, 2026-09-11: "essas medições
 * de performance precisam rodar/existir apenas na VPS com as tarefas da
 * Arquiteta; aqui no Windows precisa ser o mais leve possível" — ver o topo
 * da §7 do doc). Até esta rodada, isto era uma medição ÚNICA (`setTimeout`
 * de 5s, cancelada ao desfocar) a cada 'janela:focar-chat' — o incidente de
 * 2026-09-11 mostrou o renderer subindo de 978 MB (15:24) a 12 834 MB
 * (15:47) com o palco aberto o tempo todo, e a auditoria sem amostra
 * nenhuma entre uma abertura e a próxima para avisar antes do OOM (16:16).
 *
 * Agora: uma amostra a cada `INTERVALO_AMOSTRA_PALCO_MS` ENQUANTO o palco
 * continuar aberto — os LIMIARES (`decidirPorMemoria`, zeladorMemoria.ts)
 * são checados em TODA amostra (uma janela que passou de 6 GB não pode
 * esperar o próximo log para ser solta), mas a LINHA `palco-desempenho` no
 * log só é escrita a cada `AMOSTRAS_POR_LOG` — 2 minutos, não 30s: o Jean só
 * precisa da curva de memória ao longo do tempo, não uma amostra a cada
 * 30s no arquivo.
 */
const INTERVALO_AMOSTRA_PALCO_MS = 30_000
/** 30s × 4 = 2min. */
const AMOSTRAS_POR_LOG = 4

function medirPalco(): void {
  // Mesmo achado do `emitToRenderer`: `mainWindow` nunca vira `null`, e o
  // timer pode disparar depois de a janela ter sido fechada.
  if (!mainWindow || mainWindow.isDestroyed()) return
  // `app.getAppMetrics()` varre todos os processos do Electron (main, gpu,
  // o renderer, utilitários) — nesta app são poucos (raramente mais que
  // 4-5), e chamado a cada 30s o custo é irrelevante; a alternativa
  // (`process.getProcessMemoryInfo()` chamado DENTRO do renderer, via
  // preload, com um canal IPC próprio só para isto) trocaria uma leitura
  // síncrona já barata por uma ida e volta nova — não vale a complexidade
  // para economizar uma amostra a cada meio minuto. `cpuPct` vem do MESMO
  // objeto (`proc.cpu`), sem custo extra — por isso continua.
  const pid = mainWindow.webContents.getOSProcessId()
  const proc = app.getAppMetrics().find((p) => p.pid === pid)
  if (!proc) return
  const memoriaMB = proc.memory ? Math.round(proc.memory.workingSetSize / 1024) : null
  amostrasDesdeLog++
  if (amostrasDesdeLog >= AMOSTRAS_POR_LOG) {
    amostrasDesdeLog = 0
    auditoria.write('palco-desempenho', {
      cpuPct: Number(proc.cpu.percentCPUUsage.toFixed(1)),
      memoriaMB
    })
  }
  const decisao = decidirPorMemoria(memoriaMB)
  if (decisao === 'nada') return
  // O aviso/soltura em si NÃO espera o throttle acima — é raro por natureza
  // (só acontece acima de um limiar), não precisa de mais uma régua de
  // cadência por cima.
  auditoria.write('palco-memoria-alta', { memoriaMB, acao: decisao })
  if (decisao === 'avisar') {
    // O zelador do renderer (zeladorUserTiming.ts) limpa o User Timing na
    // hora ao receber isto — não espera o próprio ciclo de 5s.
    emitToRenderer({ kind: 'memoria-alta', memoriaMB: memoriaMB as number })
    return
  }
  // 'soltar': melhor perder o palco que travar o mouse do PC inteiro — o
  // incidente de 2026-09-11 chegou a 12 834 MB antes do Chromium matar o
  // processo sozinho; isto age bem antes disso.
  soltarJanela('memoria')
}

/** Chamado em 'janela:focar-chat' — nenhum vigia corre com o palco fechado. */
function iniciarAmostragemPalco(): void {
  if (amostragemPalco || !mainWindow) return
  amostrasDesdeLog = 0
  amostragemPalco = setInterval(medirPalco, INTERVALO_AMOSTRA_PALCO_MS)
}

/** Chamado em 'janela:desfocar-chat' e por `soltarJanela`. */
function pararAmostragemPalco(): void {
  if (amostragemPalco) {
    clearInterval(amostragemPalco)
    amostragemPalco = null
  }
}

/**
 * G.14 §7 — escuta depois do reload: o motivo do ÚLTIMO reload pedido por
 * `soltarJanela`, para o `did-finish-load` que vem em seguida (registrado em
 * `createWindow`, escopo diferente da chamada de `.reload()` abaixo) saber
 * SE aquele load é um boot normal ('boot', o valor de repouso) ou uma
 * rehidratação depois de um crash/travamento/pânico — vira o campo `motivo`
 * de `auditoria.write('renderer-rehidratado', ...)`. Consumido (e devolvido
 * a 'boot') pelo próprio `did-finish-load` assim que lido, então um segundo
 * load sem `soltarJanela` no meio (ex.: F5 manual em dev) não herda um
 * motivo velho.
 */
let motivoUltimoRecarregamento: MotivoSoltarJanela | 'boot' = 'boot'

/**
 * G.14 §7 (docs/G14-REVISAO-DO-FRONTEND.md §7) — a saída de emergência da
 * janela: janela transparente + tela inteira + alwaysOnTop + focável é um
 * vidro invisível travando o mouse do PC inteiro assim que o renderer para
 * de responder por qualquer motivo. Vive no processo PRINCIPAL — funciona
 * mesmo com o renderer morto, porque não depende de nenhum JS do lado de
 * lá. Chamada por: 'render-process-gone', 'unresponsive', o atalho de
 * pânico (Ctrl+Alt+P), o atalho "me solta" (Ctrl+Alt+Shift+M), e o vigia de
 * memória (`medirPalco`, acima de `MEMORIA_SOLTAR_MB`).
 */
function soltarJanela(motivo: MotivoSoltarJanela): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  mainWindow.setIgnoreMouseEvents(true, { forward: true })
  mainWindow.setFocusable(false)
  mainWindow.blur()
  // Zera o estado interno de "palco aberto"/hover que o main mantinha —
  // sem isto, o PRÓXIMO 'janela:hover' comparava contra um valor de antes
  // da janela ter sido solta.
  ultimoHoverJanela = null
  pararAmostragemPalco()
  auditoria.write('janela-solta', { motivo })
  const { recarregar } = acaoDeSoltar(motivo)
  // 'unresponsive': o renderer continua vivo (não houve reload) — sem isto,
  // um travamento que se recupera sozinho fica com a janela presa: `modo`
  // (Ilha.tsx) continua 'palco', e o gatilho de hover só reage quando `modo`
  // MUDA (useEffect com dep `[modo]`), então nada re-envia
  // 'janela:hover'/'janela:focar-chat' até o app fechar o palco de verdade.
  // Mandar 'panico' é o que fecha o palco (Ilha.tsx, G.14 §7) e devolve o
  // app ao repouso — o único estado em que o hover reabre a interatividade
  // sozinho. Electron enfileira `webContents.send` mesmo com o processo
  // ocupado; chega assim que ele volta a responder.
  if (motivo === 'unresponsive') emitToRenderer({ kind: 'panico' })
  if (recarregar) {
    setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed()) return
      motivoUltimoRecarregamento = motivo
      mainWindow.webContents.reload()
      auditoria.write('renderer-recarregado', { motivo })
    }, 500)
  }
}

/** Liga/desliga a fala da Mikoshi — usado pelo toggle da UI e pelo menu da bandeja. */
function definirMudo(valor: boolean): void {
  mudo = valor
  if (mudo) emitToRenderer({ kind: 'voz-silenciar' })
  // G.14 §7 — escuta depois do reload: antes só ligar mandava algo
  // ('voz-silenciar', que é sobre PARAR a fala em curso, não sobre o toggle
  // em si) — desligar não emitia nada, e nenhum dos dois chegava a uma
  // janela recém-nascida (reload) ou a quem não iniciou o toggle (bandeja).
  // 'voz-mudo' é a fonte de verdade explícita do estado, nos dois sentidos.
  emitToRenderer({ kind: 'voz-mudo', mudo })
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

/** G.14 onda 3: emite o par (preferências gravadas, campos travados por env) — a UI desenha travado com `title` explicando, nunca deixa o Jean mudar algo que a env var vai ignorar de qualquer jeito. */
function emitPreferencias(): void {
  emitToRenderer({
    kind: 'preferencias',
    preferencias: preferencias.atual(),
    travados: camposTravadosPorEnv()
  })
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
// --- Latência da voz (fase 8a, docs/G9-CABINE.md §4 9.8 item 2) ---
// Um registro 'voz-latencia' por turno falado, com os pontos que compõem o
// critério da Fase 1 ("~2 s"): fim da fala → texto → primeiro token do
// modelo → primeira sentença pronta → áudio sintetizado. `marcosVoz` nasce
// no bloco final de 'voz:audio-parcial' (ou em 'voz:audio'/'voz:ambiente',
// os dois caminhos mais antigos) e morre na primeira vez que `falar()`
// entrega áudio — dali pra frente é o mesmo `perguntaPorVozEm` de antes,
// só que um registro só em vez de um por campo (§0.3.2: nunca duplicar a
// mesma verdade). O que falta para medir o critério inteiro (não é isto que
// falta, é decisão de escopo): o instante em que o RENDERER começa a TOCAR
// o áudio — exigiria um evento de volta do `Reprodutor`, fora do escopo da
// 8a; fica estimado no relatório da fase a partir do tamanho do MP3.
type MarcosVoz = {
  fimFalaEm: number
  guardaMs?: number
  textoProntoEm?: number
  primeiroTokenEm?: number
  primeiraSentencaEm?: number
}
let marcosVoz: MarcosVoz | null = null

// Fila FIFO por SEQUÊNCIA de fala (G.9.9, docs/G9-CABINE.md §4 9.9) — não
// confundir com o turno de TEXTO do RegistradorDeTurno. Cada vez que uma
// sequência nova de fala começa (resposta do agente, fala por conta
// própria, um aviso solto), ganha um `turnoId` novo; as sentenças daquela
// MESMA sequência (falarSentenca) compartilham o id vigente. `voz.falar`
// usa isto para enfileirar por id (voice.ts, `filasFala`) — sem isso, a
// ordem de entrega do evento 'voz-audio' ao renderer podia sair diferente
// da ordem de geração das sentenças mesmo com o sidecar serializado (o
// ThreadPoolExecutor do lado Python não promete responder na ordem de
// chegada).
let proximoTurnoDeVoz = 1
let turnoDeVozAtual = '0'
function novoTurnoDeVoz(): string {
  turnoDeVozAtual = String(proximoTurnoDeVoz++)
  return turnoDeVozAtual
}

async function falar(texto: string, turnoId: string): Promise<void> {
  if (mudo || !voz?.pronto || contexto?.discreto) return
  try {
    const { audio, format } = await voz.falar(texto, turnoId)
    // turnoId + sentenca (G.10.1/G.10.3): o reprodutor usa o primeiro para
    // recusar áudio de um turno já cortado, e devolve o segundo quando esta
    // sentença tocar até o fim (ver reprodutor.ts, useMikoshiRuntime.ts).
    emitToRenderer({
      kind: 'voz-audio',
      audioBase64: audio,
      formato: format,
      turnoId,
      sentenca: texto
    })
    if (marcosVoz) {
      const m = marcosVoz
      marcosVoz = null
      const agora = Date.now()
      auditoria.write('voz-latencia', {
        guarda_ms: m.guardaMs ?? null, // (a) medido no gravador.ts — null nos caminhos que não mandam (voz:audio/voz:ambiente)
        stt_ms: m.textoProntoEm !== undefined ? m.textoProntoEm - m.fimFalaEm : null, // (b)
        ate_primeiro_token_ms:
          m.primeiroTokenEm !== undefined ? m.primeiroTokenEm - m.fimFalaEm : null, // (c)
        ate_primeira_sentenca_ms:
          m.primeiraSentencaEm !== undefined ? m.primeiraSentencaEm - m.fimFalaEm : null, // (d)
        // (e) aproximado: do texto da 1ª sentença pronto até o áudio sintetizado (inclui o tempo de rede do IPC, desprezível no mesmo processo)
        tts_ms: agora - (m.primeiraSentencaEm ?? m.textoProntoEm ?? m.fimFalaEm),
        // fim da fala → áudio pronto para tocar; (f) início real da reprodução no renderer não é medido aqui
        total_ate_audio_pronto_ms: agora - m.fimFalaEm
      })
    }
  } catch (err) {
    // Até 2026-09-09 (auditoria do G.9.9) este catch engolia TUDO sem
    // registrar nada — uma sentença podia morrer na concorrência do sidecar
    // (RuntimeError do Kokoro, ver sidecar.py) e não sobrava rastro nenhum.
    // O comportamento VISÍVEL continua o mesmo (silêncio é melhor que
    // travar o turno por uma fala que falhou); só deixa de ser invisível.
    auditoria.write('voz-fala-erro', {
      erro: err instanceof Error ? err.message : String(err),
      trecho: texto.slice(0, 80)
    })
  }
}

/** Fala em sequência o que ficou represado durante o modo discreto (docs/G5 §1.3). */
async function falarRepresados(): Promise<void> {
  const pendentes = lembretesRepresados.splice(0, lembretesRepresados.length)
  const turnoId = novoTurnoDeVoz()
  for (const aviso of pendentes) {
    escuta?.registrarFalaIniciada(aviso, Date.now())
    await falar(aviso, turnoId)
  }
}

// Rede de segurança para respostas longas: depois de algumas frases faladas,
// o resto fica só no chat. O system prompt já pede resumo + "---" para voz;
// isto garante mesmo quando o modelo não obedece.
const MAX_SENTENCAS_FALADAS = 8
let sentencasFaladas = 0

function falarSentenca(sentenca: string): void {
  sentencasFaladas++
  if (sentencasFaladas < MAX_SENTENCAS_FALADAS) {
    falaOuvida.gerou(turnoDeVozAtual) // G.10.3: só conta o que de fato vai para falar()
    // O MESMO texto que vai para o TTS alimenta o filtro de eco da escuta
    // permanente — nunca uma terceira cópia do que ela disse (ver escuta.ts,
    // comentário do topo).
    escuta?.registrarFalaIniciada(sentenca, Date.now())
    void falar(sentenca, turnoDeVozAtual)
  } else if (sentencasFaladas === MAX_SENTENCAS_FALADAS) {
    falaOuvida.gerou(turnoDeVozAtual)
    escuta?.registrarFalaIniciada('O resto está no chat.', Date.now())
    void falar('O resto está no chat.', turnoDeVozAtual)
  }
}

/** Encaminha o texto em streaming para o TTS, sentença a sentença. */
function alimentarFala(evt: MikoshiEvent): void {
  if (evt.kind === 'text-delta') {
    if (marcosVoz && marcosVoz.primeiroTokenEm === undefined) marcosVoz.primeiroTokenEm = Date.now()
    for (const sentenca of divisor.adicionar(evt.text)) {
      if (marcosVoz && marcosVoz.primeiraSentencaEm === undefined)
        marcosVoz.primeiraSentencaEm = Date.now()
      falarSentenca(sentenca)
    }
  } else if (evt.kind === 'turn-done' || evt.kind === 'error') {
    const resto = divisor.finalizar()
    if (resto) falarSentenca(resto)
    sentencasFaladas = 0
    // G.10.3: sem corte, a contabilidade "geradas vs ouvidas" deste turno não
    // serve para mais nada — só cresceria para sempre (um turnoId novo por
    // turno, pela vida do processo; mesmo cuidado do comentário de
    // `filasFala` em voice.ts). O atraso dá tempo da ÚLTIMA sentença (o
    // `resto` acima, se houver) terminar a viagem até o TTS e voltar
    // confirmada pelo reprodutor — limpar na hora faria ela reaparecer
    // sozinha no mapa um instante depois, por um aviso atrasado.
    const turnoQueTerminou = turnoDeVozAtual
    setTimeout(() => falaOuvida.esquecer(turnoQueTerminou), 15_000)
  }
}

// --- Leitura em voz alta (G.20 §3, docs/G20-AJUSTES-DE-INTERFACE.md §3) ----
// "Ouvir": o alto-falante de uma fala dela lê a mensagem INTEIRA, indiferente
// do tamanho — de propósito FORA do cano normal (`falar`/`falarSentenca`/
// `divisor` globais, que pertencem à resposta em streaming do agente): um
// divisor próprio por leitura, sem o teto de `MAX_SENTENCAS_FALADAS`, e sem
// checar `contexto?.discreto` (o clique é um pedido explícito do Jean — o
// mesmo espírito de `falar()`, só que essa checagem específica não se
// aplica aqui). `mudo` continua valendo: mudo é "cale-se" em qualquer
// circunstância, inclusive esta.
let proximaLeituraSeq = 1

/**
 * G.20 §5.3 (docs/G20-AJUSTES-DE-INTERFACE.md §5.3): uma sentença sintetizada
 * e mandada para o renderer, aguardando o eco de `'voz:sentenca-tocada'` que
 * prova que ela TOCOU de verdade — o `timer` é o guarda de 60s que força o
 * avanço se o eco nunca chegar (renderer travado, IPC perdido), para nunca
 * prender o ícone da leitura em "lendo" para sempre.
 */
type EcoDeSentencaPendente = { texto: string; timer: ReturnType<typeof setTimeout> }

let leituraAtual: {
  id: string
  /** `turnoId` PRÓPRIO desta leitura (nunca o `turnoDeVozAtual` da conversa) — passado a `voz.falar`/`voz-audio` para reaproveitar o MESMO mecanismo de fila-por-turno e de corte que a fala normal já usa (voice.ts `filasFala`, reprodutor.ts `turnoCortado`). Único por leitura (não um literal fixo "leitura"): duas leituras em sequência não podem colidir no `turnoCortado` do reprodutor (ver o comentário de `encerrarLeitura`). */
  turnoVoz: string
  /**
   * G.20 §5.3: quantas sentenças ainda não TOCARAM (não mais "ainda não
   * voltaram do sidecar" — as promessas resolvem em <1s, bem antes do
   * áudio terminar de tocar, e `fim`/`concluida` saindo ali fazia o ícone
   * voltar para "ouvir" no meio da leitura). Chega a 0 só quando cada
   * sentença: tocou até o fim (eco de `'voz:sentenca-tocada'`), o sidecar
   * não devolveu áudio nenhum (mudo/erro — nada para tocar, conta na
   * hora), ou o guarda de 60s decidiu que o eco nunca vai chegar.
   */
  pendentes: number
  /**
   * Fila FIFO das sentenças com áudio emitido, aguardando o eco. A síntese
   * por `turnoVoz` é sequencial (voice.ts `filasFala` encadeia as promessas
   * por turno) e o reprodutor toca na mesma ordem em que recebe — então o
   * primeiro eco que chegar para este `turnoVoz` é sempre o da entrada mais
   * antiga desta fila; nunca é preciso casar por texto.
   */
  aguardandoEco: EcoDeSentencaPendente[]
} | null = null

/** 60s sem eco de "tocada" para uma sentença já sintetizada: nunca prende o ícone da leitura. */
const TIMEOUT_ECO_LEITURA_MS = 60_000

/** Uma sentença da leitura teve seu destino decidido (tocou, não tinha áudio, ou o guarda de 60s desistiu) — decrementa e, ao chegar a 0, emite `fim` + log `concluida` (G.20 §5.3). */
function concluirSentencaDeLeitura(estado: NonNullable<typeof leituraAtual>): void {
  estado.pendentes--
  if (estado.pendentes > 0) return
  if (leituraAtual === estado) leituraAtual = null
  emitSoJanela({ kind: 'leitura', id: estado.id, estado: 'fim' })
  auditoria.write('leitura-voz', { id: estado.id, motivo: 'concluida' })
}

/** Áudio emitido para o renderer: agenda o guarda de 60s e entra na fila FIFO de quem está esperando o eco de "tocada". */
function agendarEcoDeLeitura(estado: NonNullable<typeof leituraAtual>, sentenca: string): void {
  const pendente = { texto: sentenca } as EcoDeSentencaPendente
  pendente.timer = setTimeout(() => {
    const idx = estado.aguardandoEco.indexOf(pendente)
    if (idx === -1) return // já foi resolvido por um eco de verdade, ou a leitura foi cortada
    estado.aguardandoEco.splice(idx, 1)
    auditoria.write('leitura-voz', { id: estado.id, motivo: 'sem-eco' })
    concluirSentencaDeLeitura(estado)
  }, TIMEOUT_ECO_LEITURA_MS)
  estado.aguardandoEco.push(pendente)
}

/** Eco de `'voz:sentenca-tocada'` para o `turnoVoz` desta leitura: a entrada mais antiga da fila é sempre a certa (ver o comentário de `aguardandoEco`). */
function avancarEcoDeLeitura(estado: NonNullable<typeof leituraAtual>): void {
  const pendente = estado.aguardandoEco.shift()
  if (pendente) clearTimeout(pendente.timer)
  concluirSentencaDeLeitura(estado)
}

/**
 * Sintetiza e toca UMA sentença da leitura, pelo MESMO cano que `falar()`
 * usa para a resposta normal (`voz.falar` → evento `voz-audio` para o
 * renderer tocar) — só que direto, sem passar por `falar()` (que checa
 * `contexto?.discreto`, checagem que a leitura ignora de propósito) nem por
 * `falarSentenca()` (que tem o teto `MAX_SENTENCAS_FALADAS`, que a leitura
 * também ignora). `mudo`/`voz?.pronto` continuam valendo, mesma guarda de
 * `falar()`.
 */
async function falarSentencaDeLeitura(
  texto: string,
  turnoVoz: string
): Promise<{ audio: string; format: string } | null> {
  if (mudo || !voz?.pronto) return null
  try {
    return await voz.falar(texto, turnoVoz)
  } catch (err) {
    auditoria.write('voz-fala-erro', {
      erro: err instanceof Error ? err.message : String(err),
      trecho: texto.slice(0, 80)
    })
    return null
  }
}

/**
 * Encerra a leitura pendente (se houver) — chamada por `cortar()` (qualquer
 * motivo: Esc, interromper, botão, fala nova dela — ver o comentário de
 * `cortar` abaixo), por `comecarNovaConversa()` (que NÃO passa por
 * `cortar()`, ver o comentário de lá) e por `lerEmVozAlta` (só uma leitura
 * por vez: começar uma nova corta a anterior primeiro).
 *
 * "Cancela o que ainda não foi sintetizado": não existe cancelamento de
 * verdade no sidecar (`voz.falar` já enviou o pedido) — o que garante que
 * nada TOQUE depois do corte é o MESMO mecanismo de sempre, `voz-silenciar`
 * com `turnoCortado` (reprodutor.ts recusa qualquer `voz-audio` daquele
 * `turnoId` que chegue depois, mesmo o que já estava a caminho). `leituraAtual
 * = null` antes de emitir corta o efeito colateral do `.then()` de
 * `lerEmVozAlta` também (ele confere `leituraAtual === estado` antes de
 * emitir o áudio de qualquer sentença que ainda resolva depois).
 */
function encerrarLeitura(motivo: string): void {
  if (!leituraAtual) return
  const anterior = leituraAtual
  leituraAtual = null
  // Limpa os guardas de 60s pendentes — sem isto, um que já estava agendado
  // dispararia depois do corte e escreveria 'sem-eco'/'concluida' para uma
  // leitura que já não existe mais.
  for (const pendente of anterior.aguardandoEco) clearTimeout(pendente.timer)
  emitToRenderer({ kind: 'voz-silenciar', turnoCortado: anterior.turnoVoz })
  emitSoJanela({ kind: 'leitura', id: anterior.id, estado: 'fim' })
  auditoria.write('leitura-voz', { id: anterior.id, motivo })
}

/** Canal 'voz:ler' — `markdownParaFala` → `DivisorDeSentencas` PRÓPRIO desta leitura (sem o separador de detalhes: G.20 §5.3, a leitura lê TUDO, `---` incluso) → `dividirLongas` corta o que ficou grande demais → enfileira TUDO na voz, sob um `turnoId` só seu. */
function lerEmVozAlta(id: string, texto: string): void {
  encerrarLeitura('nova-leitura') // só uma leitura por vez
  const divisorLeitura = new DivisorDeSentencas({ separadorDeDetalhes: false })
  const sentencasBrutas = divisorLeitura.adicionar(markdownParaFala(texto))
  const resto = divisorLeitura.finalizar()
  if (resto) sentencasBrutas.push(resto)
  const sentencas = dividirLongas(sentencasBrutas)

  const turnoVoz = `leitura-${proximaLeituraSeq++}`
  auditoria.write('leitura-voz', { id, sentencas: sentencas.length, chars: texto.length })
  emitSoJanela({ kind: 'leitura', id, estado: 'lendo' })

  if (sentencas.length === 0) {
    emitSoJanela({ kind: 'leitura', id, estado: 'fim' })
    return
  }

  const estado = {
    id,
    turnoVoz,
    pendentes: sentencas.length,
    aguardandoEco: [] as EcoDeSentencaPendente[]
  }
  leituraAtual = estado
  for (const sentenca of sentencas) {
    void falarSentencaDeLeitura(sentenca, turnoVoz).then((resultado) => {
      // A leitura foi cortada (ou substituída por outra) antes desta
      // sentença voltar do sidecar: não toca, não decrementa — `estado` já
      // não é `leituraAtual`, ninguém mais olha para ele.
      if (leituraAtual !== estado) return
      if (resultado) {
        emitToRenderer({
          kind: 'voz-audio',
          audioBase64: resultado.audio,
          formato: resultado.format,
          turnoId: turnoVoz,
          sentenca
        })
        // G.20 §5.3: só conta como decidida quando o eco de "tocada"
        // chegar (ou o guarda de 60s desistir) — nunca aqui, na síntese.
        agendarEcoDeLeitura(estado, sentenca)
      } else {
        // Sidecar não devolveu áudio (mudo/erro): nada vai tocar, então
        // nada vai ecoar — conta como decidida na hora, para não prender.
        concluirSentencaDeLeitura(estado)
      }
    })
  }
}

/** Canal 'voz:parar-leitura' — o MESMO corte de sempre (`cortar()` já encerra a leitura pendente, ver o comentário dela). */
function pararLeitura(): void {
  cortar('botao')
}

/**
 * O CORTE (G.10.1 + G.10.3 + G.10.8, docs/G10-CONVERSA.md §10.1/§10.3/§10.8)
 * — os quatro jeitos de interromper (nome, Ctrl+Alt+P, botão, e agora
 * qualquer fala dele enquanto ela fala — G.10.8, full-duplex) convergem
 * AQUI, e só aqui: uma função só para os quatro, para nunca existir um
 * quinto caminho que esqueça um dos passos (§0.3.2 — nunca um segundo lugar
 * declarando a mesma verdade).
 *
 * Até 2026-09-09 (achado do G.10 §3a) só o Ctrl+Alt+P e o botão chamavam
 * `agent.interrupt()`; o barge-in por nome só mandava `voz-silenciar` — o
 * turno do modelo seguia rodando por trás, o divisor seguia fechando
 * sentenças, e a Mikoshi voltava a falar sozinha alguns segundos depois de
 * ter sido cortada.
 *
 * Ordem importa:
 * 1. Corta o MODELO primeiro — para de gerar mais texto para falar.
 * 2. Descarta o fragmento pendente do divisor SEM falar (`finalizar()` é
 *    chamado só pelo efeito colateral de limpar o buffer; o retorno dele é
 *    ignorado de propósito — é o que impede a última sentença incompleta
 *    de escapar pela boca dela depois do corte já ter sido anunciado).
 * 3. Lê o que foi EFETIVAMENTE ouvido daquele turno (`falaOuvida.cortar`,
 *    que também esquece a contabilidade — depois do corte ela não serve
 *    para nada) e, se sobrou algo gerado que ele não ouviu por completo,
 *    guarda a nota para a PRÓXIMA pergunta (consumida uma vez em
 *    `criarAgente`, `linhaDeContexto`, mais abaixo).
 * 4. Só então avisa o renderer — com o `turnoId` cortado — para o
 *    REPRODUTOR (não só o main) recusar áudio daquele turno que ainda
 *    esteja a caminho (10.1: `silenciar()` sozinho não deixava marca
 *    persistente; ver reprodutor.ts).
 *
 * 'especulacao' (G.10.9, docs/G10-CONVERSA.md §10.9): um turno adiantado que
 * saiu errado (o texto mudou, ou o final não bateu com o que foi
 * especulado) passa pela MESMA função — nunca um segundo mecanismo de
 * interrupção. É o que garante, de graça, que uma especulação cancelada
 * nunca termina de falar (o modo cortado por turno do reprodutor recusa o
 * áudio que ainda estiver a caminho) mesmo que ela já tenha começado a
 * sintetizar/tocar quando o cancelamento chega.
 */
function cortar(motivo: 'nome' | 'panico' | 'botao' | 'fala' | 'especulacao'): void {
  const turnoId = turnoDeVozAtual
  // Pânico/botão: o que estava segurado para costura morre junto — nunca vira
  // turno depois de ele mandar parar. Barge-in ('fala'/'nome') NÃO descarta:
  // é justamente o caso em que o pedaço seguinte vai ser emendado.
  if (motivo === 'panico' || motivo === 'botao') {
    ultimaEntregaAmbiente = null
    const descartado = costura.descartar()
    if (descartado)
      auditoria.write('costura', { acao: 'descartada', motivo, tamanho: descartado.length })
  }
  void agent?.interrupt()
  divisor.finalizar() // descarta o fragmento pendente — o retorno NUNCA é falado
  const { geradas, ouvidas, ultimaOuvida } = falaOuvida.cortar(turnoId)
  // Continuação (costura.ts): parte da resposta já foi ouvida — a próxima
  // frase dele é conversa nova, nunca emenda na pergunta anterior.
  if (ouvidas > 0 && ultimaEntregaAmbiente?.turnoId === turnoId) ultimaEntregaAmbiente = null
  if (geradas > 0) {
    auditoria.write('fala-interrompida', { motivo, turnoId, geradas, ouvidas, ultimaOuvida })
    if (ouvidas < geradas) {
      notaDeInterrupcaoPendente = ultimaOuvida
        ? `sua resposta anterior foi interrompida; o Jean ouviu só até: «${ultimaOuvida}»`
        : 'sua resposta anterior foi interrompida antes de o Jean ouvir qualquer parte dela'
    }
  }
  emitToRenderer({ kind: 'voz-silenciar', turnoCortado: turnoId })
  // G.20 §3: qualquer corte (nome, pânico, botão, fala nova dela,
  // especulação errada) também encerra uma leitura em voz alta pendente —
  // nunca um segundo mecanismo de "parar" (ver o comentário de
  // `encerrarLeitura`). No-op quando não há leitura em andamento.
  encerrarLeitura(motivo)
}

// --- Especulação (G.10.9, docs/G10-CONVERSA.md §10.9) ----------------------
// "Começar a pensar antes de ele terminar". O ESTADO e a DECISÃO de quando
// especular moram em especulacao.ts (testável sem Electron, ver o comentário
// do arquivo) — aqui só o fiação com o resto do app: mandar o turno de
// verdade, cortar quando sair errado, e medir o desperdício.
//
// Liga por padrão; MIKOSHI_ESPECULACAO=0 desliga sem rebuildar (mesmo
// padrão de MIKOSHI_MODEL/MIKOSHI_USAR_API, env.ts) — feature nova o
// bastante (um turno disparado ANTES de ele confirmar que terminou de
// falar) para merecer uma saída rápida enquanto o Jean mede se compensa no
// uso real, sem precisar editar código.
//
// G.14 onda 3: agora também controlável pela aba CONFIGURAÇÃO
// (`config:preferencias`) — `let`, não `const`, porque o canal recomputa este
// valor em runtime (`especulacaoEfetiva`, preferencias.ts) sem reiniciar a
// sessão; a env var continua acima disso tudo quando definida.
let especulacaoLigada = especulacaoEfetiva(preferencias.atual())
const especulacao = new EspeculacaoDeTurno({
  normalizar,
  podeDisparar: (texto) => !pareceInacabada(texto)
})

// --- Costura (2026-09-10, costura.ts) ----------------------------------------
// "A Mikoshi não deixa eu terminar a frase": uma frase da escuta ambiente que
// termina parecendo inacabada ("tem uma pasta chamada...") fica segurada por
// uma janela curta e é emendada no pedaço seguinte. Toda frase ambiente que
// vira turno passa por `entregarFrase` — o turno de verdade só sai no
// `onEnviar`.
/** A última frase ambiente que virou turno — a continuação (costura.ts) emenda nela a frase seguinte enquanto nada da resposta foi ouvido. */
let ultimaEntregaAmbiente: { texto: string; urgente: boolean; em: number; turnoId: string } | null =
  null
/** Turno do agente rodando agora: de `enviarAoAgente` até `turn-done`/`error` (ver `acompanharTurno`). */
let turnoEmCurso = false
/** O turno atual já chamou ferramenta — emendar aí recomeçaria trabalho em andamento, não completaria uma frase. */
let ferramentaNesteTurno = false

const costura = new CosturaDeFala({
  onEnviar: ({ texto, urgente, guardaMs, pedacos, motivo }) => {
    if (motivo !== 'direta')
      auditoria.write('costura', { acao: motivo, pedacos, tamanho: texto.length })
    let final = texto
    let finalUrgente = urgente
    // G.17 §B: quando emenda, o reenvio reaproveita o turnoId do turno
    // cortado (ver o parâmetro novo de `enviarAoAgente`) — sem isto ele
    // mintava um turnoId novo e a mesma pergunta virava DOIS turnos no log
    // e na Ilha, nunca um só (o achado do 21:35:39/43 em
    // docs/G17-DECISOES-NA-CONVERSA.md §B).
    let turnoIdParaEnvio: string | undefined
    const anterior = ultimaEntregaAmbiente
    if (anterior) {
      const { geradas, ouvidas } = falaOuvida.consultar(anterior.turnoId)
      const emendar = deveEmendarNoTurnoAnterior({
        msDesdeAEntrega: Date.now() - anterior.em,
        mesmoTurno: anterior.turnoId === turnoDeVozAtual,
        turnoEmCurso,
        usouFerramenta: ferramentaNesteTurno,
        geradas,
        ouvidas
      })
      if (emendar) {
        // Ele continuou antes de ouvir qualquer coisa da resposta: ela era
        // para meia ideia. Corta e manda as duas frases juntas.
        cortar('fala')
        // mesclarContinuacao (costura.ts, G.17 §B): concatena SÓ quando
        // `texto` é de fato o pedaço novo — se a passada final do sidecar
        // vier com a fala inteira de novo (comentário de `transcrever_parcial`
        // final=True, voice/sidecar.py), `texto` já contém `anterior.texto`
        // como prefixo e é usado como está, sem duplicar a frase.
        final = mesclarContinuacao(anterior.texto, texto)
        finalUrgente = urgente || anterior.urgente
        turnoIdParaEnvio = anterior.turnoId
        auditoria.write('costura', {
          acao: 'continuacao',
          tamanho: final.length,
          geradas,
          turnoEmCurso
        })
      }
    }
    marcosVoz = { fimFalaEm: Date.now(), guardaMs }
    // G.17 §B: manda o texto FINAL (emendado), não só o pedaço deste
    // envio — sem isto a Ilha mostrava "E precisa de um comando..." sozinho,
    // como se fosse a fala inteira, em vez da pergunta completa que de fato
    // foi para o modelo.
    emitToRenderer({ kind: 'voz-transcrito', texto: final })
    enviarAoAgente(final, true, 'jean', finalUrgente, undefined, turnoIdParaEnvio)
    ultimaEntregaAmbiente = {
      texto: final,
      urgente: finalUrgente,
      em: Date.now(),
      turnoId: turnoDeVozAtual
    }
  }
})

function entregarFrase(texto: string, urgente: boolean, guardaMs?: number): void {
  if (costura.entregar(texto, urgente, guardaMs) === 'segurada') {
    auditoria.write('costura', { acao: 'segurou', tamanho: texto.length, fim: texto.slice(-24) })
  }
}

/** O que a continuação precisa saber do turno em andamento — alimentado pelo mesmo `emit` de todo evento do agente. */
function acompanharTurno(evt: MikoshiEvent): void {
  if (evt.kind === 'tool-start') ferramentaNesteTurno = true
  else if (evt.kind === 'turn-done' || evt.kind === 'error') turnoEmCurso = false
}

/**
 * G.13 item 2 (docs/G13-PALCO-NO-USO-REAL.md): erro de turno DE VERDADE vira
 * `aviso` — não um turno interrompido pelo Jean (`agent.ts` já filtra isso:
 * `isError: msg.is_error && !wasInterrompido`, ver o comentário de
 * `'result'` em `agent.ts`), e sim algo que ele precisa ver. Ligada no MESMO
 * funil `emit` de `criarAgente` que já processa todo evento do agente —
 * nunca um segundo lugar escutando 'turn-done'/'error'.
 */
function emitirAvisoDeErroDeTurno(evt: MikoshiEvent): void {
  if (evt.kind === 'turn-done' && evt.isError) {
    emitToRenderer({
      kind: 'aviso',
      tipo: 'erro',
      texto: (evt.errorText ?? 'o turno terminou com erro').slice(0, 160),
      em: Date.now()
    })
  } else if (evt.kind === 'error') {
    emitToRenderer({
      kind: 'aviso',
      tipo: 'erro',
      texto: evt.message.slice(0, 160),
      em: Date.now()
    })
  }
}

/**
 * Guardado no momento do CANCELAMENTO e consumido pelo próximo 'turn-done'
 * que chegar (`medirDesperdicioEspeculacao`, ligada no MESMO funil `emit` de
 * `criarAgente` que já processa todo evento do turno) — é o único jeito de
 * medir o desperdício em CUSTO REAL, não estimado: o turno interrompido
 * ainda emite 'turn-done' com o `custoDoTurno` do que já tinha sido gerado
 * até `agent.interrupt()` (ver agent.ts, `handle()`, case 'result',
 * `wasInterrupted`). Como só existe UM turno de cada vez nesta sessão (um
 * `Query` só, ver agent.ts `consume()`/`userMessages()`), o 'turn-done'
 * seguinte a um cancelamento É, sempre, o do turno cancelado — a mesma
 * suposição de ordem estrita que `marcosVoz`/`turnoDeVozAtual` já fazem no
 * resto deste arquivo.
 */
let especulacaoCancelamentoPendente: {
  tamanhoEspeculado: number
  tamanhoAoCancelar: number
  tempoAteCancelarMs: number
  // G.10.11: de qual modo veio a especulação cancelada — sem isto o log de
  // desperdício não distingue "Ctrl+Espaço errou a especulação" de "a escuta
  // contínua errou", e é exatamente essa distinção que o Jean precisa para
  // decidir se o custo novo do ambiente compensa (ver o comentário grande
  // no topo de 'voz:audio-parcial'/'voz:ambiente').
  origem: 'explicito' | 'ambiente'
} | null = null

/** O que já foi mandado ao agente estava errado — corta (reusa `cortar()`, nunca um segundo caminho) e guarda o que falta para medir o custo real. */
function cancelarEspeculacao(
  tamanhoEspeculado: number,
  tamanhoAoCancelar: number,
  tempoAteCancelarMs: number,
  origem: 'explicito' | 'ambiente' = 'explicito'
): void {
  cortar('especulacao')
  especulacaoCancelamentoPendente = {
    tamanhoEspeculado,
    tamanhoAoCancelar,
    tempoAteCancelarMs,
    origem
  }
}

/**
 * Fecha o log 'especulacao' de uma especulação CANCELADA com o custo real do
 * turno interrompido. Ligada no mesmo funil `emit` que já processa
 * `alimentarFala`/`reconhecimentoImediato` para todo evento do agente (ver
 * `criarAgente`, mais abaixo) — nunca um segundo lugar escutando 'turn-done'.
 */
function medirDesperdicioEspeculacao(evt: MikoshiEvent): void {
  if (evt.kind !== 'turn-done' || !especulacaoCancelamentoPendente) return
  const pendente = especulacaoCancelamentoPendente
  especulacaoCancelamentoPendente = null
  auditoria.write('especulacao', {
    resultado: 'cancelada',
    tamanhoEspeculado: pendente.tamanhoEspeculado,
    tamanhoAoCancelar: pendente.tamanhoAoCancelar,
    tempoAteCancelarMs: pendente.tempoAteCancelarMs,
    custoDoTurnoUsd: evt.custoDoTurno,
    origem: pendente.origem
  })
}

// --- Backchannel (G.10.10, docs/G10-CONVERSA.md §10.10) --------------------
// Um "mm-hmm" curto enquanto ele ainda fala uma frase longa. O GATILHO
// (tempo de fala + "ainda não terminou" do Smart Turn v2) mora em
// gravador.ts — ele não sabe nada de mudo/discreto/persona, só PEDE
// (`onBackchannel`, ver useMikoshiRuntime.ts). A DECISÃO (mudo, discreto,
// qual frase) é pura, em backchannel.ts (`decidirBackchannel`) — mesmo
// motivo de especulacao.ts: testável sem subir o Electron.
//
// Liga por padrão; MIKOSHI_BACKCHANNEL=0 desliga sem rebuildar (mesmo
// padrão de especulacaoLigada acima) — outra fala nova dela (por cima
// dele, sem ele ter pedido nada) que vale medir antes de virar permanente.
// G.14 onda 3: idem, `let` — a aba CONFIGURAÇÃO recomputa em runtime.
let backchannelLigado = backchannelEfetivo(preferencias.atual())
let proximoBackchannelId = 1
let ultimaFraseBackchannel: string | null = null

/**
 * Fala a interjeição — chamada pelo canal 'voz:backchannel' (só-local, ver
 * CANAIS_SO_LOCAIS), pedido pelo gravador.ts via useMikoshiRuntime.ts. O
 * renderer já filtrou o único estado que só ELE sabe (ela já estar falando
 * agora — ver o comentário em useMikoshiRuntime.ts); mudo e discreto são
 * checados aqui, fonte de verdade (`decidirBackchannel`).
 *
 * De propósito NÃO passa por `enviarAoAgente`/`novoTurnoDeVoz`: um
 * backchannel nunca é um turno, e reatribuir `turnoDeVozAtual` aqui trocaria
 * o dono das sentenças que uma especulação (G.10.9) ou uma resposta normal
 * ainda estejam gerando em paralelo. Ganha um id só seu, fora da fila por
 * turno de voice.ts (mesmo espírito do turnoId '_solto' que `voice.falar`
 * já usa para chamadas soltas).
 *
 * LIMITE HONESTO (risco aceito, não resolvido — o mesmo espírito do "TTS
 * lendo frase truncada" registrado no commit da 10.7/10.8): o cancelamento
 * de eco do Chromium está desligado de propósito (mesmo motivo de sempre,
 * ver o topo de escuta.ts) — se o Jean não estiver de fone, este áudio pode
 * vazar de volta pelo microfone ENQUANTO ele ainda fala, e entrar como uma
 * palavra a mais dentro da MESMA transcrição (STT por bloco único — não há
 * como recortar um trecho de PCM no meio, fora do escopo desta entrega). A
 * mitigação é a escolha das frases: interjeições de uma palavra só ("hum",
 * "sei") quase nunca mudam o sentido de um comando mesmo se grudarem no
 * meio dele. E o caso comum nem tem caminho de vazamento: ele "trabalha
 * sozinho e de fone" (ver o topo de escuta.ts) — a voz sai direto no ouvido
 * dele, nunca passa pelo ar até o microfone.
 */
async function falarBackchannel(): Promise<void> {
  if (!voz?.pronto) return
  const persona = carregarPersona(baseDir, sementeDir, auditoria)
  const decisao = decidirBackchannel({
    ligado: backchannelLigado,
    mudo,
    vozPronta: voz.pronto,
    discreto: contexto?.discreto ?? false,
    persona,
    ultimaFrase: ultimaFraseBackchannel
  })
  if (!decisao.falar) return
  ultimaFraseBackchannel = decisao.frase
  const turnoId = `backchannel-${proximoBackchannelId++}`
  escuta?.registrarFalaIniciada(decisao.frase, Date.now()) // o MESMO texto que vai para o TTS alimenta o filtro de eco — nunca uma cópia nova
  try {
    const { audio, format } = await voz.falar(decisao.frase, turnoId)
    emitToRenderer({
      kind: 'voz-audio',
      audioBase64: audio,
      formato: format,
      turnoId,
      sentenca: decisao.frase
    })
    auditoria.write('backchannel', { frase: decisao.frase })
  } catch (err) {
    auditoria.write('voz-fala-erro', {
      erro: err instanceof Error ? err.message : String(err),
      trecho: decisao.frase.slice(0, 80)
    })
  }
}

/**
 * G.24 §3.B item 1 (docs/G24-ANALISE-DE-USO-E-UX.md) — a última fala DELA
 * para a vitrine (`Vitrine.tsx`, "duas linhas com 'ouvir' ao lado"), fora do
 * cano de voz/registro de turno: um contador simples é id de sobra (ver o
 * comentário do evento em `shared/types.ts` — `lerEmVozAlta` só precisa de
 * um id único por fala, nunca bater com outro id do sistema).
 */
let proximoIdUltimaFala = 1
function emitUltimaFala(texto: string): void {
  const limpo = texto.trim()
  if (!limpo) return // turno só de ferramenta, sem fala nenhuma — nada para a vitrine mostrar
  emitToRenderer({
    kind: 'ultima-fala',
    texto: limpo,
    em: Date.now(),
    id: `fala-${proximoIdUltimaFala++}`
  })
}

/**
 * FALA POR CONTA PRÓPRIA (docs/G9-CABINE.md §4 9.6/9.7) — o relato da volta
 * e o briefing da manhã já chegam aqui com o texto PRONTO (composto por um
 * Haiku barato ou por concatenação, ver `iniciativas.ts`/`briefingManha.ts`),
 * então não abrem um turno de verdade no `AgentService` (que gastaria o
 * modelo do roteador por uma frase). Em vez disso, entram no MESMO cano que
 * qualquer resposta dela — `text-delta` + `turn-done` é o que `App.tsx` já
 * lê como um balão "assistant" no chat, e `alimentarFala` é o que já faz a
 * divisão em sentenças e o TTS. Sem isto ela ficaria muda (ou invisível no
 * chat) toda vez que fala sem ter sido chamada.
 *
 * G.24 §2.5/A2 (docs/G24-ANALISE-DE-USO-E-UX.md): `abrirChat()` SAIU daqui —
 * mesma régua do G.17 §A que já valia para `aoPerguntar`/`aoAvisar` mais
 * abaixo ("nada abre a tela sozinha"). O texto continua chegando ao fio por
 * `text-delta`/`turn-done` (linha acima) e a frase continua FALADA por quem
 * chama (`tentarRelatoDaVolta`/`tentarBriefingDaManha`) — só o palco inteiro
 * que não abre mais sozinho. G.24 §3.B item 1: também vira `ultima-fala` —
 * sem isto a vitrine ficava mostrando uma resposta velha depois de um
 * relato/briefing falado sem turno.
 */
function falarComoAssistente(texto: string): void {
  divisor = new DivisorDeSentencas()
  sentencasFaladas = 0
  novoTurnoDeVoz()
  const delta: MikoshiEvent = { kind: 'text-delta', text: texto }
  alimentarFala(delta)
  emitToRenderer(delta)
  const fim: MikoshiEvent = {
    kind: 'turn-done',
    costUsd: 0,
    custoDoTurno: 0,
    durationMs: 0,
    isError: false
  }
  alimentarFala(fim)
  emitToRenderer(fim)
  emitUltimaFala(texto)
}

/**
 * Uma sincronização de "uma mente" (docs/G9-CABINE.md §3, Fase 6/7a) — chamada
 * uma vez no boot (sem bloquear: SSH pode estar fora do ar) e, depois, uma
 * vez por escrita de memória, com debounce (`memoria.aoEscrever`, ver o
 * comentário de `sincronizarMente.criarDisparoComDebounce`). Erro de SSH vira
 * log e nada mais — a Mikoshi local continua funcionando com a memória que já
 * tem; é a VPS que fica desatualizada até a próxima tentativa.
 */
async function dispararSincronizacaoMente(): Promise<void> {
  try {
    await sincronizarMente({
      memoriaLocal: memoriaDir,
      personaLocalDir: baseDir,
      host: HOST_MENTE,
      memoriaRemota: MEMORIA_REMOTA,
      personaRemotaDir: PERSONA_REMOTA_DIR,
      // G.19 (docs/G19-ASSUNTOS.md §1.3): só o PC escreve nesta rodada — a
      // VPS ainda não lê, mas o par já sincroniza como o de memória/persona.
      assuntosLocal: assuntosDir,
      assuntosRemota: ASSUNTOS_REMOTA,
      log: auditoria
    })
  } catch (err) {
    auditoria.write('mente-erro', { erro: String(err) })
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
      escuta?.registrarFalaIniciada(frase, Date.now())
      void falar(frase, turnoDeVozAtual)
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
// O nome dela foi dito (escuta.ts) — o roteador (roteador.ts, `esforcoDe`)
// lê este marcador para não puxar o esforço para baixo neste turno. Sempre
// colado DEPOIS de MARCADOR_VOZ (ver enviarAoAgente) — os dois são
// stripados de forma independente lá dentro.
const MARCADOR_URGENTE = ' [urgente]'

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

/** G.13 §10: " [anexos: a.png, b.pdf]" — o resumo que entra no diário/memória (registrador/mensagemDoTurno) DEPOIS do texto, nunca no que vai para o modelo (esse recebe os blocos de verdade, ver `montarBlocos`). Vazio sem anexo — nada muda no caminho de sempre. */
function resumoDeAnexos(anexos?: Anexo[]): string {
  if (!anexos || anexos.length === 0) return ''
  return ` [anexos: ${anexos.map((a) => a.nome).join(', ')}]`
}

function enviarAoAgente(
  texto: string,
  porVoz: boolean,
  origem: Origem = 'jean',
  urgente = false,
  anexos?: Anexo[],
  /**
   * G.17 §B (docs/G17-DECISOES-NA-CONVERSA.md §B) — a continuação da costura
   * (`cortar('fala')` + reenvio, ver o bloco "Costura" abaixo) chama de novo
   * com o texto emendado; sem isto, este reenvio minerava um `turnoId` NOVO
   * (`novoTurnoDeVoz()`) e o turno cortado a meio virava, no log e na Ilha,
   * um segundo turno — a query real do Jean 21:35:39/43: "a resposta saiu em
   * dois turnos". O id é o MESMO de quem foi cortado: mesma pergunta, dita
   * em dois pedaços, é UM turno só, nunca dois.
   */
  turnoIdReaproveitado?: string
): void {
  turnoEmCurso = true
  ferramentaNesteTurno = false
  divisor = new DivisorDeSentencas()
  sentencasFaladas = 0
  // G.15 (0) (docs/G15-VELOCIDADE-DA-COMUNICACAO.md §7): o `turnoId` que
  // faltava para correlacionar `turno`/`uso-contexto`/`roteador`/`turn-result`
  // do MESMO turno no log — reaproveitado de `novoTurnoDeVoz()` (já existia,
  // já é único por turno; §0.3.2 pede não criar um segundo id). G.17 §B: o
  // reenvio da continuação passa o id de quem foi cortado em vez de mintar
  // um novo (ver o parâmetro acima).
  const turnoId = turnoIdReaproveitado ?? novoTurnoDeVoz()
  if (turnoIdReaproveitado) turnoDeVozAtual = turnoIdReaproveitado
  const textoParaRegistro = texto + resumoDeAnexos(anexos)
  mensagemDoTurno = origem === 'jean' ? textoParaRegistro : ''
  turnoAtualPorVoz = porVoz
  reconhecimentoFaladoNesteTurno = false
  limparTimerReconhecimento()
  registrador?.iniciar(textoParaRegistro, origem, turnoId)
  // Antes de qualquer text-delta chegar — é o sinal que o HUD usa para "pensando".
  emitToRenderer({ kind: 'turno-iniciado' })
  // G.15 (0): instante de ENVIAR ao agente — a base de `primeiroTokenMs`
  // (agent.ts soma o delta até o primeiro conteúdo do turno).
  const inicioTurnoEm = Date.now()
  const marcado = porVoz ? texto + MARCADOR_VOZ + (urgente ? MARCADOR_URGENTE : '') : texto
  if (anexos && anexos.length > 0) {
    // G.13 §10: cópia em disco primeiro (o caminho entra nos blocos, para ela
    // poder voltar ao arquivo depois), só então os blocos e o envio.
    const guardados = guardarAnexos(anexosDir, anexos, new Date())
    const blocos = montarBlocos(marcado, guardados)
    agent?.send(
      marcado,
      blocos,
      anexos.map((a) => ({ nome: a.nome, mime: a.mime, tamanho: a.tamanho })),
      turnoId,
      inicioTurnoEm
    )
  } else {
    agent?.send(marcado, undefined, undefined, turnoId, inicioTurnoEm)
  }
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
    onStatus: (s) => emitToRenderer(eventoVozStatus(s))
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
  // Cada escrita (lembrar/esquecer/anotar_procedimento — e, desde G.19, cada
  // mudança de assunto) agenda "uma mente" (docs/G9-CABINE.md §3, Fase 6)
  // daqui a 5s — debounce porque várias escritas do mesmo turno não deveriam
  // virar uma sincronização cada. Uma função só, reaproveitada pelos dois
  // gatilhos (memória e assuntos) — nunca dois debounces disputando a mesma
  // sincronização.
  const disparoSincronizacaoDebounced = criarDisparoComDebounce(
    () => void dispararSincronizacaoMente(),
    5000
  )
  const memoria = new MemoriaService(memoriaDir, disparoSincronizacaoDebounced)
  // Iniciativa com orçamento (docs/G9-CABINE.md §4 9.6) — diário e fila da
  // volta, em disco (~/Mikoshi/iniciativas/), sobrevivendo a reinício.
  const iniciativas = new IniciativasService({ baseDir, log: auditoria })
  // O briefing da manhã (docs/G9-CABINE.md §4 9.7) — mesmo padrão de
  // ReflexaoDiaria (Haiku barato, estado marcado ANTES da chamada).
  const briefing = new BriefingManha({ iniciativas, log: auditoria })
  // G.15 (a), docs/G15-VELOCIDADE-DA-COMUNICACAO.md §6 (autorizado pelo Jean
  // em 2026-09-11): a conexão SSH persistente com a VPS — uma por host,
  // aberta na primeira ida e mantida, no lugar de um `ssh.exe` novo por
  // comando (~375 ms de handshake medidos no §1B do doc). Instanciada aqui,
  // uma vez, e injetada em quem recebe por construtor
  // (`ProjetosService`/`TrabalhoService`); `arquivosVps.ts`/
  // `sincronizarMente.ts` (funções livres, chamadas fora deste ponto) usam o
  // padrão compartilhado (`definirServicoSshPadrao`, ver `sshVps.ts`).
  const servicoSsh = new ServicoSsh({ log: auditoria })
  definirServicoSshPadrao(servicoSsh)
  // Projetos que ela trabalha pelo Claude Code (G.7) — registro + .IA por projeto.
  const projetos = new ProjetosService(baseDir, auditoria, servicoSsh)

  // ASSUNTOS (G.19, docs/G19-ASSUNTOS.md) — uma pasta+_categoria.md por
  // projeto registrado nasce aqui no boot (nunca sobrescreve uma categoria
  // manual já existente); o relógio de ócio (§2.4) roda a cada 30s enquanto
  // o app estiver de pé (parado no `will-quit`, ver abaixo). `assuntosService`
  // (const local) é o que o resto desta função usa direto, sem `?.` — a
  // variável de módulo `assuntos` (mesmo valor) existe só para o `will-quit`,
  // que roda fora deste escopo.
  const assuntosService = new AssuntosService({
    raiz: assuntosDir,
    obterPreferencias: () => preferencias.atual(),
    log: auditoria
  })
  assuntos = assuntosService
  assuntosService.garantirCategoriasAutomaticas(projetos.listar().map((p) => p.apelido))
  assuntosService.iniciarRelogio()
  assuntosService.onNota((texto) => emitToRenderer({ kind: 'nota', texto }))
  assuntosService.onMudanca(({ categorias, recentes }) => {
    emitToRenderer({ kind: 'assuntos', categorias, recentes })
    disparoSincronizacaoDebounced()
  })
  // Terminal embutido na dock do chat (G.13 §7, docs/G13-PALCO-NO-USO-REAL.md)
  // — duas sessões (local/vps) por pseudo-terminal. `emitSoJanela`, nunca
  // `emitToRenderer`: bytes de um shell não podem passar pela mesa na web
  // (ver o comentário da função e CANAIS_SO_LOCAIS abaixo).
  terminais = new GerenciadorTerminais({
    spawnPty,
    pastaUsuario: app.getPath('home'),
    hostVps: () => hostVps(projetos.listar()),
    envBase: process.env,
    onSaida: (tipo, dados) => emitSoJanela({ kind: 'terminal-saida', tipo, dados }),
    onEstado: (tipo, estado) => {
      if (!estado.vivo && estado.codigoSaida !== undefined) {
        auditoria.write('terminal-encerrado', { tipo, codigoSaida: estado.codigoSaida })
      }
      emitSoJanela({ kind: 'terminal-estado', tipo, ...estado })
    }
  })
  // A ponte (docs/G7-MODO-TRABALHO.md §2/§7.3): sessões de trabalho remotas.
  // O consumo dela é da ASSINATURA (claude logado por OAuth na máquina do
  // projeto), não da API — por isso não recebe o orçamento (ver trabalho.ts).
  const trabalho = new TrabalhoService({
    raizProjeto,
    log: auditoria,
    projetos,
    lixeira,
    emit: emitToRenderer,
    // G.15 (a): a mesma conexão persistente instanciada acima.
    servicoSsh,
    // A arquiteta mora na VPS desde a 8.4b e não tem como falar com o Jean
    // sozinha — "alcançar o Jean" é papel da Mikoshi local (§0.6.3: ela vira
    // interface, roteadora e MENSAGEIRA).
    //
    // G.15 (d), docs/G15-VELOCIDADE-DA-COMUNICACAO.md §5 (decisão do Jean,
    // 2026-09-11): até aqui, a pergunta virava nota no chat E um turno
    // SINTÉTICO da conversa (`enviarAoAgente`, abaixo) — pagando de novo a
    // mesma distribuição de latência de um turno de voz (mediana ~2,3-2,7s,
    // p90 pode passar de 5s) só para parafrasear um aviso de template.
    // Agora quem escreve a frase é a PRÓPRIA arquiteta, no instante em que
    // decide parar (`fraseParaOJean`, arquiteta.ts — `aprovar_plano`/
    // `perguntar_ao_jean`) — o PC só FALA, sem turno nenhum. A pergunta
    // continua parada esperando; nada expira.
    aoPerguntar: (apelido, pergunta) => {
      // Sem `frase` (sessão presa a um bundle anterior a esta etapa): o
      // banco fixo por tipo cobre a ausência — nunca chama o modelo para
      // isso (ver o comentário de `sortearFraseDoBanco`).
      const frase = pergunta.frase ?? sortearFraseDoBanco(pergunta.tipo, apelido)
      // O item de chat "recolhido" que a §5 item 2 pede não existe como tipo
      // à parte (checado: `ChatItem`/`MikoshiEvent` em shared/types.ts não
      // têm um "texto completo, escondido atrás da frase curta") — cai no
      // meio-termo que o próprio item 2 prevê: a `nota` leva a frase curta
      // para o chat, e o texto por extenso vai para a aba AVISOS logo
      // abaixo, que já existe para isto.
      emitToRenderer({ kind: 'nota', texto: frase })
      // G.17 §A (docs/G17-DECISOES-NA-CONVERSA.md §A): AVISOS vira uma LINHA
      // por evento, sem o texto da pergunta/plano — quem mostra o texto por
      // extenso é o cartão de decisão (Agente B), aberto pela chave "abrir"
      // desta linha. `acao`/`perguntaId`/`slug` são o que a tela usa para
      // achar o cartão certo sem casar por texto.
      emitToRenderer({
        kind: 'aviso',
        tipo: 'arquiteta',
        texto: `a arquiteta do ${apelido} ${pergunta.tipo === 'gate-plano' ? 'quer o seu ok no plano' : 'tem uma pergunta'}`,
        apelido,
        em: Date.now(),
        acao: pergunta.tipo === 'gate-plano' ? ('gate-plano' as const) : ('pergunta' as const),
        perguntaId: pergunta.id,
        ...(pergunta.slug ? { slug: pergunta.slug } : {})
      })
      // G.24 §3.F: o mesmo instante em que o cartão nasce na tela — o
      // celular ganha o cartão gêmeo. `telegram` é `null` sem token (nunca
      // chama a API à toa); a resposta que voltar de lá entra pelo MESMO
      // despacho que a tela usa (ver a instância de `TelegramService`, mais
      // abaixo, perto de `despacho`).
      if (pergunta.tipo === 'gate-plano') {
        void telegram?.enviarGate({
          id: pergunta.id,
          apelido,
          texto: pergunta.texto,
          titulo: pergunta.titulo,
          fases: pergunta.fases
        })
      } else {
        void telegram?.enviarDecisao({
          id: pergunta.id,
          apelido,
          texto: pergunta.texto,
          opcoes: pergunta.opcoes?.map((o) => o.rotulo),
          recomendacao: pergunta.recomendacao
        })
      }
      // G.17 §A: "nada abre a tela sozinha" (decisão do Jean, 2026-09-11) —
      // `abrirChat()` SAIU daqui. Fica a frase falada (abaixo), o sino desta
      // linha em AVISOS e o cartão esperando; quem decide olhar agora é ele.
      // G.15 (d) item 2: fala na hora, ou represa para quando o discreto
      // acabar — a MESMA régua dos lembretes (`onMudancaDiscreto`/
      // `falarRepresados`, mais abaixo). `falar()` confere `mudo` por conta
      // própria nos dois braços, então não se repete a checagem aqui.
      const represada = canalDeFala(contexto?.discreto ?? false) === 'represar'
      // G.16 (docs/G16-VALIDACAO-DO-FLUXO-PELA-MIKOSHI.md §5, salto 6): o
      // "esperar" do §2.3 é que a frase saia em ~1s depois de a Arquiteta
      // parar, sem passar pelo modelo — `atrasoMs` é exatamente essa conta, e
      // `fonte` diz se veio dela (`fraseParaOJean`) ou do banco fixo
      // (sessão presa a um bundle anterior). `silenciada` cobre os dois jeitos
      // de não soar agora (`mudo`, checado dentro de `falar()`, e `discreto`
      // — que aqui vira represar).
      auditoria.write('fluxo-frase-falada', {
        apelido,
        tipo: pergunta.tipo,
        atrasoMs: pergunta.em ? Date.now() - Date.parse(pergunta.em) : null,
        fonte: pergunta.frase ? 'arquiteta' : 'banco',
        silenciada: mudo || represada
      })
      if (represada) {
        lembretesRepresados.push(frase)
      } else {
        escuta?.registrarFalaIniciada(frase, Date.now())
        void falar(frase, novoTurnoDeVoz())
      }
      // O modelo fica sabendo no PRÓXIMO turno, não por um turno próprio —
      // `linhaDeContexto` (criarAgente, mais abaixo) inclui a pergunta
      // aberta enquanto ela existir (item 3 do §5).
    },
    // O outro lado do mesmo canal (item 2 de docs/PONTOS-FRACOS-ARQUITETA.md):
    // quando ela CONCLUI (ou fica sem progresso), nada avisava ninguém — a
    // pasta migrava para `~/backlog/` e o Jean só descobria ao abrir o app e
    // reparar na falta. Segue o `aoPerguntar` à risca, com uma diferença de
    // propósito: aqui NÃO se espera resposta. É notícia, não gate.
    aoAvisar: (apelido, aviso) => {
      // A triagem dos VIGIAS (vigia-agora/pausa/suspeita, G9-CABINE §4 9.4 —
      // e-mail, WhatsApp, saúde do DKT) é outro assunto: nunca teve
      // `fraseParaOJean` (não há ferramenta da arquiteta ali, é um cron na
      // VPS), então G.15 (d) não a alcança — continua pelo turno sintético
      // de sempre, sem entrar no banco de frases (que só cobre os seis tipos
      // de `arquiteta.ts`, ver `TipoDeFraseDaArquiteta`).
      if (aviso.tipo === 'vigia-agora' || aviso.tipo === 'vigia-pausa' || aviso.tipo === 'vigia-suspeita') {
        const rotuloVigia = 'está parada sem progresso'
        emitToRenderer({ kind: 'nota', texto: `🏗 a arquiteta do "${apelido}" ${rotuloVigia}` })
        emitToRenderer({
          kind: 'aviso',
          tipo: 'vigia',
          texto: `A arquiteta do ${apelido} ${rotuloVigia}${aviso.atividade?.titulo ? ` — ${aviso.atividade.titulo}` : ''}`,
          apelido,
          em: Date.now()
        })
        // G.24 §2.5/A2: `abrirChat()` SAIU daqui — mesma régua do G.17 §A
        // (`aoPerguntar`/`aoAvisar` abaixo, "nada abre a tela sozinha") que
        // este ramo específico (vigia) ainda não seguia. O `aviso` acima já
        // sobe o sino em AVISOS; `enviarAoAgente` ainda fala e escreve no
        // fio — só o palco inteiro que não abre mais sozinho.
        enviarAoAgente(
          `[arquiteta:${apelido}] A arquiteta que conduz a atividade no projeto "${apelido}" ${rotuloVigia}. ` +
            `Conte isto ao Jean com as suas palavras, curto. Ele NÃO precisa responder nada — ` +
            `ninguém está esperando por ele desta vez.

${aviso.texto}`,
          false,
          'arquiteta'
        )
        return
      }
      // Sem `frase` (sessão presa a um bundle anterior, ou os tipos que
      // nunca tiveram modelo redigindo — `parada`, escrita pelo vigia de
      // sessão sem progresso, e `conflito`, montada em código dentro de
      // `executar_fases`): o banco fixo cobre.
      const frase = aviso.frase ?? sortearFraseDoBanco(aviso.tipo, apelido)
      emitToRenderer({ kind: 'nota', texto: frase })
      // G.17 §A: mesma linha curta do `aoPerguntar` acima, em vez do texto
      // completo — só `concluida` ganha `acao` (as outras três ainda não têm
      // cartão nem chave própria na tela).
      {
        const titulo = aviso.atividade?.titulo
        const resumo =
          aviso.tipo === 'concluida'
            ? `concluiu${titulo ? `: ${titulo}` : ''}`
            : aviso.tipo === 'cancelada'
              ? `cancelou${titulo ? `: ${titulo}` : ''}`
              : aviso.tipo === 'conflito'
                ? `deu conflito no merge${titulo ? ` — ${titulo}` : ''}`
                : `está parada sem progresso${titulo ? ` — ${titulo}` : ''}` // 'parada'
        emitToRenderer({
          kind: 'aviso',
          tipo: 'arquiteta',
          texto: `a arquiteta do ${apelido} ${resumo}`,
          apelido,
          em: Date.now(),
          ...(aviso.tipo === 'concluida' ? { acao: 'concluida' as const } : {}),
          ...(aviso.atividade?.slug ? { slug: aviso.atividade.slug } : {})
        })
      }
      // G.24 §3.F: o boletim de entrega também chega ao bolso — só em
      // `concluida` e só quando `aviso.boletim` veio (sessão presa a um
      // bundle anterior não tem o campo, ver o comentário de
      // `AvisoDaArquiteta.boletim` em trabalho.ts). Sem gate/pergunta aqui:
      // é notícia, não pede decisão.
      if (aviso.tipo === 'concluida' && aviso.boletim) {
        void telegram?.enviarBoletim({ apelido, titulo: aviso.atividade?.titulo, ...aviso.boletim })
      }
      // G.17 §A: idem `aoPerguntar` — `abrirChat()` SAIU daqui também.
      const represada = canalDeFala(contexto?.discreto ?? false) === 'represar'
      // G.16 §5, salto 6 (o lado do aviso — concluída/cancelada/parada/
      // conflito): mesmo campo do `aoPerguntar` acima, aqui sem `pergunta.em`
      // — `aviso.em` é o carimbo equivalente, da VPS.
      auditoria.write('fluxo-frase-falada', {
        apelido,
        tipo: aviso.tipo,
        atrasoMs: aviso.em ? Date.now() - Date.parse(aviso.em) : null,
        fonte: aviso.frase ? 'arquiteta' : 'banco',
        silenciada: mudo || represada
      })
      if (represada) {
        lembretesRepresados.push(frase)
      } else {
        escuta?.registrarFalaIniciada(frase, Date.now())
        void falar(frase, novoTurnoDeVoz())
      }
      // G.12.3 (docs/G12-MEMORIA-DO-TRABALHO.md §12.3): a memória do trabalho
      // grava sozinha aqui — diário + memoria/projetos/<apelido>.md — sem
      // depender de a Mikoshi lembrar de anotar depois de contar a novidade.
      // `parada`/`vigia-*` ficam de fora de propósito: não são fim de
      // atividade, e regravar o arquivo neles não traria nada novo.
      if (aviso.tipo === 'concluida' || aviso.tipo === 'cancelada' || aviso.tipo === 'conflito') {
        const rotuloDiario =
          aviso.tipo === 'concluida'
            ? 'concluída'
            : aviso.tipo === 'cancelada'
              ? 'cancelada'
              : 'conflito no merge'
        const titulo = aviso.atividade?.titulo ?? '(sem título)'
        const resultadoCurto = aviso.texto.replace(/\s+/g, ' ').trim().slice(0, 160)
        void atualizarMemoriaDeTrabalho(
          { projetos, memoria, log: auditoria },
          apelido,
          `[${apelido}] ${rotuloDiario}: ${titulo} — ${resultadoCurto}`
        )
      }
    },
    // G.13 §12 (docs/G13-PALCO-NO-USO-REAL.md §12) — "devolver" manda
    // `/exit` para a sessão vps do terminal embutido antes de relançar a
    // arquiteta; `terminais` já nasceu acima (linha do próprio
    // `GerenciadorTerminais`). `vivo()`/`escrever()` em vez do objeto
    // inteiro: `TrabalhoService` não precisa saber de pty, buffer nem do
    // resto do gerenciador — só destas duas coisas.
    terminalVps: {
      vivo: () => terminais?.estado('vps').vivo ?? false,
      escrever: (dados) => terminais?.escrever('vps', dados)
    }
  })
  // G.13 §6, correção de 2026-09-11: o mapa de atividades vivas por projeto
  // só era alimentado pelo JSONL (`case 'atividade'`), e no gate do plano a
  // sessão executora não está rodando — reabrir o app ali deixava o card
  // FASES vazio mesmo com a arquiteta esperando o ok (ver o comentário no
  // topo de `atividadesVivas.ts`). Uma sincronização de boot cobre esse
  // caso mesmo antes de qualquer aviso/pergunta chegar. Atraso curto e sem
  // `await` — vai por SSH, e nada da subida do app pode esperar por ela;
  // `aoPerguntar`/`entregarAviso` (trabalho.ts) cobrem o resto do ciclo.
  setTimeout(() => void trabalho.sincronizarAtividadesVivas(), 3000)
  // Reata o que ficou rodando na VPS enquanto o app estava fechado (etapa 8.4,
  // docs/G8-MIKOSHI-SERVIDOR.md §6): a sessão destacada sobrevive ao app, então
  // abrir a Mikoshi tem que ser reencontrar o trabalho, não perdê-lo de vista.
  // Sem `await`: são idas ao servidor, e nada da abertura depende delas.
  void trabalho.reconectarTudo()

  // G.12.3: no boot, atualiza `~/Mikoshi/memoria/projetos/<apelido>.md` de
  // cada projeto remoto — sem `linhaDiario` (não é notícia, é só a memória
  // ficar em dia com o que aconteceu enquanto o app estava fechado). Atraso
  // inicial para não competir com o resto do boot por SSH, e escalonado por
  // projeto para não abrir várias conexões de uma vez — nenhum `await` aqui,
  // então nada disto atrasa a subida do app.
  setTimeout(() => {
    let atraso = 0
    for (const projeto of projetos.listar()) {
      if (projeto.host === 'local') continue
      atraso += 5000
      setTimeout(
        () =>
          void atualizarMemoriaDeTrabalho({ projetos, memoria, log: auditoria }, projeto.apelido),
        atraso
      )
    }
  }, 20_000)

  // Primeira sincronização de "uma mente" do dia (docs/G9-CABINE.md §3, Fase
  // 6) — sem `await`: SSH fora do ar não pode travar o boot, e o log
  // `mente-erro`/`mente-sincronizada` já conta o que aconteceu.
  void dispararSincronizacaoMente()

  /**
   * O aviso que ficou esperando na VPS (`TrabalhoService.avisoPendente`, já
   * público — item 2 de docs/PONTOS-FRACOS-ARQUITETA.md), traduzido para uma
   * frase por projeto. Usada tanto pelo relato da volta (item 3 da 9.6) quanto
   * pelo briefing da manhã (9.7) — os dois precisam saber "o que aconteceu que
   * o Jean ainda não viu", e a arquiteta na VPS é uma dessas fontes. Não marca
   * nada como entregue (isso é `TrabalhoService.entregarAviso`, privado, e já
   * roda sozinho pelo `aoAvisar` acima assim que o `tail -F` vir o evento) —
   * aqui é só uma leitura extra, então o mesmo aviso pode aparecer duas vezes
   * (uma no relato, outra pelo canal de sempre) até a arquiteta apagar o
   * arquivo remoto. Aceitável: repetir uma notícia é bem mais barato que
   * perder uma.
   */
  async function coletarAvisosRepresados(): Promise<string[]> {
    const avisos: string[] = []
    for (const projeto of projetos.listar()) {
      if (projeto.host === 'local') continue
      try {
        const aviso = await trabalho.avisoPendente(projeto)
        if (aviso) avisos.push(`[${projeto.apelido}] ${aviso.texto}`)
      } catch {
        // sem acesso ao host agora — não impede o resto do relato
      }
    }
    return avisos
  }

  /**
   * O "enquanto você não estava" (docs/G9-CABINE.md §1, §4 9.6, item 3) —
   * disparado pela ociosidade longa terminando ou pela reunião acabando (ver
   * o laço de ociosidade e `onMudancaDiscreto`, abaixo). Passa pelo MESMO
   * teto de interrupções de qualquer outra iniciativa: se o teto já estourou
   * ou ela está discreta, os itens voltam para a fila em vez de se perderem —
   * a próxima volta tenta de novo.
   */
  async function tentarRelatoDaVolta(motivo: string): Promise<void> {
    const daFila = iniciativas.relatoDaVolta()
    const avisos = await coletarAvisosRepresados()
    const itens = [...daFila, ...avisos]
    if (itens.length === 0) return

    const discreto = contexto?.discreto ?? false
    if (!iniciativas.podeInterromper(discreto)) {
      // Não é hora: devolve para a fila em vez de descartar — a próxima
      // volta (ou o próximo teto liberado) tenta de novo.
      for (const item of itens) iniciativas.guardarParaAVolta(item)
      auditoria.write('relato-da-volta-represado', { motivo, itens: itens.length, discreto })
      return
    }

    const texto = await montarRelatoDaVolta(itens, async (lista) => {
      const prompt =
        `Itens que aconteceram enquanto o Jean esteve ausente:\n${lista.map((i) => `- ${i}`).join('\n')}\n\n` +
        'Resuma em no máximo duas frases curtas, no tom de quem está contando rápido o que aconteceu. ' +
        'Sem introdução, direto ao ponto.'
      const q = query({
        prompt,
        options: { model: 'claude-haiku-4-5', maxTurns: 1, permissionMode: 'default' }
      })
      let resultado = ''
      for await (const msg of q) {
        if (msg.type === 'result') resultado = msg.subtype === 'success' ? msg.result : ''
      }
      return resultado
    })
    if (!texto) return

    iniciativas.registrarInterrupcao(`relato-da-volta: ${motivo}`)
    iniciativas.anotar({ oQue: 'perguntei se ele queria o relato do que aconteceu', porQue: motivo })
    auditoria.write('relato-da-volta', { motivo, itens: itens.length })
    // G.24 §2.5/A2: com `abrirChat()` fora de `falarComoAssistente`, o relato
    // da volta não tinha mais NENHUM sinal em AVISOS (só a frase falada e o
    // fio) — diferente de `aoPerguntar`/`aoAvisar`, que já emitiam `aviso`
    // desde o G.17 §A. `tipo: 'volta'` é novo (shared/types.ts) e propositalmente
    // sem cor no painel (PainelAvisos.tsx) — é notícia, não pede decisão.
    //
    // G.24 §3.H.3 ("Está aí?", CHI 2024 "Better to Ask Than Assume"): ela
    // NÃO despeja mais o relato inteiro na volta — só pergunta. O texto de
    // verdade fica guardado (`guardarRelatoPendente`) esperando o "sim" do
    // Jean no PRÓXIMO turno (ver a leitura em `linhaDeContexto`, mais
    // abaixo); sem resposta em 2 minutos, `consumirRelatoPendente` deixa de
    // devolvê-lo — fica só este aviso.
    emitToRenderer({
      kind: 'aviso',
      tipo: 'volta',
      texto: 'Você voltou — quer o relato do que aconteceu?',
      em: Date.now()
    })
    iniciativas.guardarRelatoPendente(texto)
    falarComoAssistente('Você voltou. Quer o relato do que aconteceu?')
  }

  /**
   * O briefing da manhã (docs/G9-CABINE.md §4 9.7, item 4) — tentado a cada
   * "voltou a mexer" (ver o laço de ociosidade abaixo); `briefing.tentar()`
   * decide sozinho se é hora (depois das 5h, uma vez por dia) e só então
   * `coletar` roda de verdade (evita SSH/disco à toa no resto do dia).
   */
  async function tentarBriefingDaManha(): Promise<void> {
    const texto = await briefing.tentar(async () => {
      const hojeISO = new Date().toDateString()
      trabalho.pedirAtividade() // reemite 'atividade' — atualiza ultimaAtividadeResumo na hora
      const resumo = ultimaAtividadeResumo
      return {
        lembretesDeHoje: lembretes
          .listar()
          .filter((l) => new Date(l.quando).toDateString() === hojeISO)
          .map((l) => l.texto),
        atividadeArquiteta: resumo
          ? `${resumo.projeto}: ${resumo.titulo} — ${resumo.estado}`
          : null,
        avisosRepresados: await coletarAvisosRepresados(),
        paraAmanha: reflexao?.lerParaAmanha() ?? ''
      }
    })
    if (!texto) return // não era hora ainda, ou já falou hoje

    if (contexto?.discreto) {
      // Discreta agora (reunião logo de manhã, por exemplo): não perde o
      // briefing, só adia — entra na fila e sai junto do próximo relato da
      // volta.
      iniciativas.guardarParaAVolta(texto)
      auditoria.write('briefing-represado')
      return
    }
    falarComoAssistente(texto)
  }

  // Ociosidade longa terminando (docs/G9-CABINE.md §4 9.6/9.7): o
  // `ContextoService` mede `ociosoHaMs` num timer próprio, mas só chama
  // `onMudanca` quando janela/mídia/reunião mudam — ociosidade sozinha nunca
  // dispara aquele callback (ver contexto.ts). Este laço, com o MESMO
  // intervalo do poll interno dele, é quem detecta a TRANSIÇÃO "estava
  // ocioso, agora não está mais" — o sinal tanto da "volta" quanto da
  // "primeira atividade do dia" (briefing).
  let idleAnterior = 0
  setInterval(() => {
    const ocioso = contexto?.atual().ociosoHaMs ?? 0
    if (foiVoltaDeOciosidadeLonga(idleAnterior, ocioso, LIMIAR_VOLTA_MS, LIMIAR_ATIVO_MS)) {
      void tentarRelatoDaVolta('ociosidade')
    }
    // "Voltou a mexer" (mesmo sem ter ficado ausente 20 min) é também o
    // gatilho da "primeira atividade do dia" (9.7) — checagem mais frouxa
    // que a da volta, só a transição, sem exigir os 20 min.
    if (idleAnterior >= LIMIAR_ATIVO_MS && ocioso < LIMIAR_ATIVO_MS) {
      void tentarBriefingDaManha()
    }
    idleAnterior = ocioso
  }, 15_000)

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
      if (!discreto) {
        void falarRepresados()
        // Discreto vira falso quando reunião OU tela cheia terminam — o
        // "enquanto você não estava" (docs/G9-CABINE.md §4 9.6, item 3) só
        // faz sentido se havia algo represado; `tentarRelatoDaVolta` sai sem
        // fazer nada quando a fila e os avisos estão vazios.
        void tentarRelatoDaVolta('reuniao')
      }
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
      // G.13 item 2: o card AVISOS do palco lê ESTE canal, não a `nota` de
      // cima (essa é o recado do chat) — `texto` já vem pronto (com o prefixo
      // "atrasado" quando é o caso, montado acima).
      emitToRenderer({ kind: 'aviso', tipo: 'lembrete', texto: aviso, em: Date.now() })
      // Em reunião/tela cheia, o lembrete ainda aparece no HUD e no console
      // (acima) — só a voz espera: represa e fala quando o discreto acabar.
      if (contexto?.discreto) {
        lembretesRepresados.push(aviso)
        return
      }
      // G.24 §2.5/A2 (docs/G24-ANALISE-DE-USO-E-UX.md): o TODO(7.7.4) que
      // vivia aqui pedia exatamente isto — o `aviso` (linha acima, tipo
      // `lembrete`) já sobe o sino em AVISOS, e a frase falada avisa por voz;
      // abrir o palco inteiro para um lembrete era mais do que o G7.7 pediu.
      escuta?.registrarFalaIniciada(aviso, Date.now())
      void falar(aviso, novoTurnoDeVoz())
    }
  })
  lembretes.iniciar()

  // A ESCUTA PERMANENTE (reescrita de 2026-09-09, ver o comentário no topo de
  // escuta.ts): sem triagem, sem buffer, sem ação calada e sem consultar o
  // teto de interrupções — toda fala do Jean que sobrar dos filtros de custo
  // zero (eco, fragmento, incoerência) vira turno. Não depende mais de
  // `iniciativas`/`lembretes` (o caminho especial que chamava
  // `lembretes.criar` sem falar nada saiu junto com a triagem).
  escuta = new EscutaService({
    log: auditoria,
    // G.24 §2.2/A1: `powerMonitor.getSystemIdleTime()` (Electron, segundos)
    // — o mesmo sinal de ociosidade que já existia (`ContextoService` mede o
    // próprio, com outro propósito), mas medido direto aqui para não fazer
    // `EscutaService` depender de `contexto` (ele já não depende de nada de
    // Electron por escolha — ver o comentário da classe em escuta.ts).
    ocioso: () => powerMonitor.getSystemIdleTime() * 1000 >= LIMIAR_OCIOSO_ESCUTA_MS
  })

  // O CASO COMUM: o Jean abre o app já sentado ao teclado — não há transição
  // "estava ocioso, agora não está" para o laço de ociosidade detectar
  // (`idleAnterior` começa em 0, ver acima). Uma tentativa direta aqui, já
  // com `lembretes`/`trabalho`/`reflexao` prontos, cobre exatamente esse
  // caso; `briefing.tentar()` decide sozinho se é hora e se já rodou hoje,
  // então chamar aqui não arrisca falar duas vezes.
  void tentarBriefingDaManha()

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
    () => mensagemDoTurno,
    iniciativas,
    buscaGoogle,
    assuntosService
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
      onSessionId: (id) => {
        estadoSessao.salvar(id)
        // G.13 item 7: um session_id novo (primeira mensagem de uma conversa
        // nunca aberta antes) só aparece na lista quando isto dispara — sem
        // reemitir aqui, a aba ficava esperando o Jean pedir de novo.
        void emitirListaDeConversas()
      },
      // G.10.3 (docs/G10-CONVERSA.md §10.3): acrescenta, uso único, a nota de
      // que a resposta anterior foi cortada e até onde o Jean ouviu — o
      // MESMO hook que já injeta "[agora: ...]" (`contexto.linhaParaTurno`),
      // porque o Agent SDK não tem como editar a mensagem já enviada na
      // sessão (ver o comentário de `notaDeInterrupcaoPendente`). Zera na
      // leitura: a nota vale só para a PERGUNTA seguinte ao corte, nunca
      // para as de depois.
      linhaDeContexto: () => {
        // O buffer da escuta permanente saiu (reescrita de 2026-09-09): toda
        // fala do Jean agora vira turno, então o histórico da CONVERSA já é
        // a memória — não existe mais "o que ela ouviu sem responder" para
        // arrastar para o próximo turno.
        let linha = contexto?.linhaParaTurno() ?? ''
        if (notaDeInterrupcaoPendente) {
          const nota = notaDeInterrupcaoPendente
          notaDeInterrupcaoPendente = null
          linha = linha ? `${linha} [${nota}]` : `[${nota}]`
        }
        // G.15 (d) item 3, docs/G15-VELOCIDADE-DA-COMUNICACAO.md §5: enquanto
        // houver pergunta/gate aberto da arquiteta, o modelo já chega sabendo
        // no PRÓXIMO turno — sem gastar um turno síncrono só para descobrir
        // (o `aoPerguntar` acima não manda mais turno nenhum). Some sozinha
        // quando a pergunta é respondida: `gatesDoPlano()` já exclui o que a
        // TELA decidiu (mesmo antes do eco da VPS), e `perguntaEmAberto`
        // limpa no `case 'resposta'` (trabalho.ts) — os dois lados por onde
        // uma resposta chega.
        const abertas: PerguntaAbertaParaContexto[] = trabalho
          .gatesDoPlano()
          .map((g) => ({ apelido: g.apelido, tipo: 'gate-plano' as const, texto: g.texto }))
        for (const apelido of projetos.listar().map((p) => p.apelido)) {
          const pergunta = trabalho.perguntaEmAberto(apelido)
          if (pergunta && pergunta.tipo === 'pergunta') {
            abertas.push({ apelido, tipo: 'pergunta', texto: pergunta.texto })
          }
        }
        const linhaPergunta = linhaDePerguntaAberta(abertas)
        if (linhaPergunta) linha = linha ? `${linha} ${linhaPergunta}` : linhaPergunta

        // G.22 (2026-09-13): o que o card FASES sabe agora, uma linha curta
        // por atividade viva — para "tudo finalizado?" não ser respondido de
        // memória da conversa. É lembrete, não prova: a regra do prompt manda
        // confirmar com estado_do_trabalho antes de afirmar.
        const trabalhoAgora = trabalho
          .apelidosComAtividadeViva()
          .map((apelido) => {
            const a = trabalho.atividadeVivaDe(apelido)
            if (!a) return ''
            const fases = a.fases ?? []
            const ok = fases.filter((f) => f.estado === 'ok').length
            const esperando = trabalho.perguntaEmAberto(apelido) ? ', esperando resposta do Jean' : ''
            return `${apelido}: «${a.titulo.slice(0, 80)}» ${a.estado}, ${ok}/${fases.length} fases ok${esperando}`
          })
          .filter(Boolean)
        if (trabalhoAgora.length) {
          const nota = `[TRABALHO AGORA (memória do app; confirme com estado_do_trabalho) — ${trabalhoAgora.join(' | ')}]`
          linha = linha ? `${linha} ${nota}` : nota
        }

        // G.19 (docs/G19-ASSUNTOS.md §2.6): a linha compacta de abertos/
        // recentes/categorias, e — só quando a TELA acabou de abrir um
        // assunto (assuntos:abrir, sem turno nenhum para devolver o pacote
        // como resultado de ferramenta) — o pacote pendente, uma vez só
        // (mesmo molde de `notaDeInterrupcaoPendente` acima).
        const { categorias, recentes } = assuntosService.listar()
        const abertosAssuntos = recentes.filter((a) => a.aberto)
        const focoAssunto = recentes.find((a) => a.foco)?.id ?? null
        const linhaAssuntos = linhaDeContextoAssuntos(abertosAssuntos, focoAssunto, recentes, categorias)
        if (linhaAssuntos) linha = linha ? `${linha} ${linhaAssuntos}` : linhaAssuntos

        const pacotePendenteAssunto = assuntosService.pacotePendente()
        if (pacotePendenteAssunto) {
          const nota = `[assunto aberto pela tela — ${pacotePendenteAssunto}]`
          linha = linha ? `${linha} ${nota}` : nota
        }

        // G.20 §4: idem — uma vez só, no turno seguinte à resposta da
        // consulta `/arquiteta`, para ela poder continuar a conversa em cima
        // do que a Arquiteta disse.
        if (ultimaConsulta) {
          const { apelido, pergunta, resposta } = ultimaConsulta
          ultimaConsulta = null
          // G.20 §7: sem apelido (modo geral), a linha diz "(geral)" em vez
          // de "do <apelido>".
          const alvo = apelido ? `do ${apelido}` : '(geral)'
          const nota = `[o Jean consultou a Arquiteta ${alvo}: «${pergunta}» — ela respondeu: «${resposta}»]`
          linha = linha ? `${linha} ${nota}` : nota
        }

        // G.21 §1.3: idem — uma vez só, no turno seguinte a uma entrega
        // `/exec-spec`/`/exec-plan` bem-sucedida.
        if (ultimaEntregaExec) {
          const { apelido, comando, titulo } = ultimaEntregaExec
          ultimaEntregaExec = null
          const artefato = comando === 'exec-spec' ? 'uma SPEC' : 'um PLAN'
          const nota = `[o Jean entregou à Arquiteta do ${apelido} ${artefato} pronto: «${titulo}»]`
          linha = linha ? `${linha} ${nota}` : nota
        }

        // G.24 §3.H.3 ("Está aí?"): idem — uso único, e só dentro da janela
        // de 2 minutos que `consumirRelatoPendente` mesma confere (ver o
        // comentário dela em iniciativas.ts). Fora dessa janela devolve
        // `null` sozinha — nada é injetado, e o relato fica só no aviso.
        const relatoPendente = iniciativas.consumirRelatoPendente()
        if (relatoPendente) {
          const nota =
            `[Você perguntou ao voltar: "Você voltou. Quer o relato do que aconteceu?" — se a ` +
            `mensagem dele agora for uma confirmação (sim, conta, quero saber, pode falar e ` +
            `afins), conte com suas próprias palavras: ${relatoPendente} Se ele recusar ou mudar ` +
            `de assunto, não insista.]`
          linha = linha ? `${linha} ${nota}` : nota
        }

        return linha
      },
      apelidosDeProjetos: () => projetos.listar().map((p) => p.apelido),
      // G.12.1: a seção PROJETOS do prompt — lida a cada sessão nova, como a
      // memória e a persona, para um projeto registrado no meio do dia já
      // aparecer na próxima conversa sem reabrir o app.
      resumoProjetos: () => formatarSecaoProjetos(projetos.listar()),
      // G.14 onda 3 (docs/G14-AUDITORIA.md §11c): o modelo fixo da aba
      // CONFIGURAÇÃO (ou de MIKOSHI_MODEL, que continua mandando por cima —
      // ver `modeloEfetivo`, preferencias.ts). Lido a CADA turno
      // (`rotearPeloTexto` chama isto dentro de `send()`), não uma vez só no
      // boot — é o que faz o Jean trocar de modelo na tela valer a partir do
      // PRÓXIMO turno, sem reiniciar a sessão.
      modeloFixo: () => modeloEfetivo(preferencias.atual()),
      emit: (evt) => {
        registrador?.observar(evt)
        acompanharTurno(evt)
        alimentarFala(evt)
        reconhecimentoImediato(evt)
        medirDesperdicioEspeculacao(evt) // G.10.9: fecha o log 'especulacao' cancelada com o custo real do turno interrompido
        emitirAvisoDeErroDeTurno(evt) // G.13 item 2: erro de turno de verdade vira card no AVISOS
        emitToRenderer(evt)
      }
    })
  }

  /**
   * G.13 item 7 (docs/G13-PALCO-NO-USO-REAL.md §Onda 3): o cadastro de
   * conversas do SDK, reemitido pela aba nova aparecer sem o Jean pedir de
   * novo — depois de 'nova-conversa' e sempre que um session_id novo nasce
   * (`onSessionId`, dentro de `criarAgente` acima). `ativa` é o
   * `agent.sessionId` NO INSTANTE do envio, não um valor guardado à parte
   * (o getter de `AgentService` é a única fonte de verdade).
   */
  async function emitirListaDeConversas(): Promise<void> {
    const lista = await listarConversasSdk(workspaceDir, auditoria)
    emitToRenderer({ kind: 'conversas', lista, ativa: agent?.sessionId ?? null })
  }

  // Um registro por turno (pergunta, resposta, ferramentas, custo) — é o que
  // permite comparar modelos com medida em vez de impressão. O custo fica só
  // no log: desde 2026-08-25 a Mikoshi consome o plano da assinatura, não
  // saldo de API, então não há orçamento em dinheiro para controlar.
  // G.19 (docs/G19-ASSUNTOS.md §2.3): o mesmo ponto onde pergunta+resposta do
  // turno já são conhecidas — turno sintético (a Arquiteta avisando, a tela
  // decidindo) NÃO é atribuído, só `origem === 'jean'`.
  registrador = new RegistradorDeTurno(auditoria, (r) => {
    if (r.origem === 'jean') assuntosService.atribuirTurno(r.pergunta, r.resposta)
    // G.24 §3.B item 1: mesmo ponto onde a resposta do turno já está pronta
    // por inteiro (`r.resposta`, acumulada de todo `text-delta` do turno) —
    // a "última fala dela" da vitrine nasce daqui, não de um cano próprio.
    // Um turno só de ferramenta (resposta vazia) não emite nada.
    emitUltimaFala(r.resposta)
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
  // G.20 §4 — "Decisão do Jean" (docs/G20-AJUSTES-DE-INTERFACE.md §4): "tire
  // o push-to-talk do Ctrl+Espaço de vez, eu não uso essa função". O atalho
  // passa a abrir o menu do `/` por padrão (`atalhoCtrlEspaco: 'comandos'`,
  // preferencias.ts) — abre o palco no chat (`abrirChat()`, o mesmo de
  // sempre) e avisa o renderer com `atalho-ctrl-espaco`, que decide o que
  // fazer com o campo (inserir `/`, abrir o menu). Só quem marcar `'falar'`
  // na aba CONFIGURAÇÃO continua com o push-to-talk de antes aqui.
  const registrou = globalShortcut.register('CommandOrControl+Space', () => {
    const agora = Date.now()
    if (agora - ultimoAtalhoEm < 600) return
    ultimoAtalhoEm = agora
    if (preferencias.atual().atalhoCtrlEspaco === 'falar') {
      auditoria.write('atalho-ctrl-espaco', { acao: 'falar' })
      emitToRenderer({ kind: 'voz-alternar-gravacao' })
      return
    }
    auditoria.write('atalho-ctrl-espaco', { acao: 'comandos' })
    abrirChat()
    emitToRenderer({ kind: 'atalho-ctrl-espaco' })
  })
  // G.20 §4.2 (docs/G20-AJUSTES-DE-INTERFACE.md §4.2): registrado no log de
  // auditoria (não só o `voz-status` que ninguém exibe) para diagnosticar
  // um Ctrl+Espaço "sem efeito" sem precisar reproduzir na frente do Jean —
  // se `registrou` vier `false`, outro programa já tem a combinação.
  auditoria.write('atalho-ctrl-espaco-registro', { registrou })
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
    // G.14 §7 (docs/G14-REVISAO-DO-FRONTEND.md §7) — ANTES do resto: é a
    // saída de emergência que funciona mesmo com o renderer morto ou
    // travado (soltarJanela vive no main, não depende de JS do renderer). O
    // resto do pânico (cortar turno, encerrar sessão de controle) só faz
    // sentido com o renderer vivo — mas não custa nada tentar de qualquer
    // jeito, os `?.`/guardas de cada um já cobrem o renderer morto.
    soltarJanela('panico')
    auditoria.write('panico')
    cortar('panico')
    trabalho.interromperTudo()
    // Encerrar a sessão de controle é o mais urgente aqui: interromper o
    // turno não impediria uma ação de mouse/teclado já autorizada de seguir.
    computador?.encerrarSessao('pânico')
    // Se o renderer estiver vivo, ela fecha o palco (Ilha.tsx, G.14 §7,
    // novo case de 'panico') — o mesmo que `soltarJanela('panico')` já
    // fez no lado do main.
    emitToRenderer({ kind: 'panico' })
  })
  if (!registrouPanico) {
    const texto =
      '⚠ não consegui registrar o atalho de pânico (Ctrl+Alt+P) — outro programa já usa essa combinação'
    emitToRenderer({ kind: 'nota', texto })
    // G.13 item 2: uma falha que ele precisa VER, não só uma nota que passa
    // no chat — sem o atalho, Ctrl+Alt+P simplesmente não faz nada.
    emitToRenderer({ kind: 'aviso', tipo: 'erro', texto, em: Date.now() })
  }

  // "Me solta" (G.14 §7, docs/G14-REVISAO-DO-FRONTEND.md §7) — dedicado só a
  // isto: solta a janela e recarrega o renderer, sem tocar em turno/voz/
  // sessão de controle (isso é o pânico, Ctrl+Alt+P, acima). Para quando o
  // palco vira um vidro invisível travando o mouse e nem o pânico ajuda
  // (renderer morto de vez, ou travado a ponto de nem `soltarJanela`
  // sozinho já ter resolvido) — Ctrl+Alt+Shift+M sempre recarrega, ao
  // contrário do pânico.
  const registrouMeSolta = globalShortcut.register('CommandOrControl+Alt+Shift+M', () => {
    auditoria.write('atalho-me-solta')
    soltarJanela('atalho')
  })
  if (!registrouMeSolta) {
    const texto =
      '⚠ não consegui registrar o atalho "me solta" (Ctrl+Alt+Shift+M) — outro programa já usa essa combinação'
    emitToRenderer({ kind: 'nota', texto })
    emitToRenderer({ kind: 'aviso', tipo: 'erro', texto, em: Date.now() })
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
  /**
   * Trocar de conversa e começar uma nova destroem e recriam o agente. Dois
   * pedidos seguidos (clique duplo numa aba) se atropelavam entre o
   * `destruir()` e o `criarAgente()` e deixavam um agente a mais vivo, com o
   * subprocesso vazando. Tudo que troca de sessão passa por esta fila.
   */
  let filaDeTroca: Promise<unknown> = Promise.resolve()
  function emFila<T>(fn: () => Promise<T>): Promise<T> {
    const vez = filaDeTroca.then(fn, fn)
    filaDeTroca = vez.catch(() => {})
    return vez
  }

  async function comecarNovaConversa(): Promise<void> {
    emitToRenderer({ kind: 'voz-silenciar' })
    divisor = new DivisorDeSentencas()
    sentencasFaladas = 0
    // G.20 §3: "nova conversa" não passa por `cortar()` (destrói o agente
    // por baixo, não é um corte de turno) — encerra a leitura pendente aqui,
    // igual ao resto do estado de voz zerado acima.
    encerrarLeitura('nova-conversa')
    computador?.encerrarSessao('nova conversa')
    await agent?.destruir()
    // O corte guarda "sua resposta anterior foi interrompida" para a PRÓXIMA
    // pergunta — que agora cai numa conversa onde isso não faz sentido.
    notaDeInterrupcaoPendente = null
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
    // G.13 item 7: a aba/lista de conversas precisa saber que a ativa virou
    // "nenhuma ainda" (o session_id só nasce no primeiro envio — ver
    // onSessionId em criarAgente) sem esperar o Jean abrir a lista.
    await emitirListaDeConversas()
  }

  /**
   * G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4): o que `interpretarComando`
   * (`comandosDeBarra.ts`, puro) precisa para resolver o apelido do comando
   * `/arquiteta` quando o Jean não o disse — recalculado a cada mensagem
   * (nunca cacheado: foco/atividade viva mudam entre um envio e outro).
   */
  function ctxComandos(): CtxComandos {
    const listaProjetos = projetos.listar()
    const focoAssunto = assuntosService.listar().recentes.find((a) => a.foco)?.categoria ?? null
    return {
      apelidos: listaProjetos.map((p) => p.apelido),
      apelidoDoFoco: focoAssunto,
      apelidosComAtividadeViva: trabalho.apelidosComAtividadeViva(),
      apelidosRemotos: listaProjetos.filter((p) => p.host !== 'local').map((p) => p.apelido)
    }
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
  // G.13 §8 fase 2: os destinos que `vps:baixar-documento` já salvou NESTA
  // sessão — `vps:mostrar-download` (abaixo) só aceita um `destino` que
  // passou por aqui (`destinoPermitido`, `main/downloads.ts`), nunca um
  // caminho arbitrário mandado pelo renderer. Some com o processo — abas de
  // documento também não sobrevivem a fechar o app (mesma decisão do plano).
  const destinosBaixados = new Set<string>()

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

    // G.14 onda 3 (docs/G14-AUDITORIA.md §11c): a aba CONFIGURAÇÃO, seção
    // CONVERSA. Não é só-local (CANAIS_SO_LOCAIS abaixo não integra) — vale
    // pela mesa também.
    'config:pedir-preferencias': () => {
      emitPreferencias()
    },

    'config:preferencias': (payload) => {
      if (!payload || typeof payload !== 'object') return
      const p = payload as Record<string, unknown>
      const parcial: Parameters<PreferenciasService['definir']>[0] = {}
      if (p.modelo === 'auto' || p.modelo === 'haiku' || p.modelo === 'sonnet' || p.modelo === 'opus')
        parcial.modelo = p.modelo
      if (typeof p.especulacao === 'boolean') parcial.especulacao = p.especulacao
      if (typeof p.backchannel === 'boolean') parcial.backchannel = p.backchannel
      const novas = preferencias.definir(parcial)
      // especulação/backchannel valem NA HORA (lidas ao vivo em cada ponto de
      // checagem, ver o comentário de `especulacaoLigada`/`backchannelLigado`
      // acima); o modelo fixo vale a partir do PRÓXIMO turno — `agent.ts`
      // (`rotearPeloTexto`) lê `modeloEfetivo(preferencias.atual())` a cada
      // `send()`, nenhum passo extra aqui.
      especulacaoLigada = especulacaoEfetiva(novas)
      backchannelLigado = backchannelEfetivo(novas)
      auditoria.write('preferencias-alteradas', { ...novas })
      emitPreferencias()
    },

    // G.19 (docs/G19-ASSUNTOS.md §2.5) — os seis canais da barra ASSUNTOS.
    // Nenhum é só-local: vale pela mesa também, é o Jean autenticado onde
    // estiver (mesma régua de conversas/preferências).
    'assuntos:listar': () => {
      const { categorias, recentes } = assuntosService.listar()
      emitToRenderer({ kind: 'assuntos', categorias, recentes })
    },

    // O pacote (quando existir) não volta aqui — não há turno para devolvê-lo
    // como resultado de ferramenta; fica em `pacotePendente()`, que
    // `linhaDeContexto` (criarAgente, acima) consome no PRÓXIMO turno.
    'assuntos:abrir': (payload) => {
      if (typeof payload !== 'string' || !payload) return
      void assuntosService.abrirPelaTela(payload)
    },

    'assuntos:fechar': (payload) => {
      if (typeof payload !== 'string' || !payload) return
      void assuntosService.fechar(payload, 'tela')
    },

    'assuntos:criar': (payload) => {
      if (!payload || typeof payload !== 'object') return
      const p = payload as Record<string, unknown>
      if (typeof p.categoria !== 'string' || !p.categoria || typeof p.titulo !== 'string' || !p.titulo) return
      void assuntosService.criar(p.categoria, p.titulo)
    },

    'assuntos:renomear': (payload) => {
      if (!payload || typeof payload !== 'object') return
      const p = payload as Record<string, unknown>
      if (typeof p.id !== 'string' || !p.id || typeof p.titulo !== 'string' || !p.titulo) return
      assuntosService.renomear(p.id, p.titulo)
    },

    'assuntos:mover': (payload) => {
      if (!payload || typeof payload !== 'object') return
      const p = payload as Record<string, unknown>
      if (typeof p.id !== 'string' || !p.id || typeof p.categoria !== 'string' || !p.categoria) return
      assuntosService.mover(p.id, p.categoria)
    },

    // --- A ilha (docs/G7.7-OVERLAY.md) — soLocal: não existe fora do Electron ---
    'janela:hover': (payload) => {
      const hover = payload === true
      // docs/G20-AJUSTES-DE-INTERFACE.md §1.1: com a janela clique-através
      // (`setIgnoreMouseEvents(true, { forward: true })`), o hover chega por
      // um hook global mesmo com OUTRA janela por cima na pilha — a vitrine
      // abre, mas ao ligar `hover=true` o clique real vai para quem estiver
      // no topo. `alwaysOnTop` costuma se perder depois de alternar
      // `setFocusable` (mesmo achado do G.13 §1). Medimos `noTopo` ANTES de
      // reafirmar: se vier `false`, a causa está confirmada.
      const noTopo = mainWindow?.isAlwaysOnTop() ?? null
      if (hover) {
        if (mainWindow && !mainWindow.isAlwaysOnTop()) {
          mainWindow.setAlwaysOnTop(true)
        }
        mainWindow?.moveTop()
      }
      mainWindow?.setIgnoreMouseEvents(!hover, { forward: true })
      // Só quando MUDA — o renderer manda isto a cada movimento do mouse
      // sobre a zona; logar todo disparo afogaria a auditoria sem dizer nada
      // que o valor anterior já não dissesse.
      if (hover !== ultimoHoverJanela) {
        ultimoHoverJanela = hover
        auditoria.write('janela', { acao: 'hover', hover, noTopo })
      }
    },

    'janela:focar-chat': () => {
      mainWindow?.setFocusable(true)
      // docs/G20-AJUSTES-DE-INTERFACE.md §1.1: abrir o palco pela bandeja ou
      // por Ctrl+Espaço também precisa reafirmar o topo da pilha.
      mainWindow?.moveTop()
      mainWindow?.focus()
      auditoria.write('janela', {
        acao: 'focar-chat',
        focusable: mainWindow?.isFocusable() ?? null
      })
      iniciarAmostragemPalco()
    },

    'janela:desfocar-chat': () => {
      mainWindow?.blur()
      mainWindow?.setFocusable(false)
      // G.13 item 3 (docs/G13-PALCO-NO-USO-REAL.md): no Windows, alternar
      // `focusable` numa janela transparente com clique-através
      // (`setIgnoreMouseEvents(true, { forward: true })`) costuma DERRUBAR o
      // repasse de mouse — o log de 2026-09-10 mostra a vitrine abrindo e
      // fechando seis vezes seguidas sem o clique chegar depois da primeira
      // vez que o palco fechava. Reafirmar aqui, logo depois do
      // `setFocusable(false)`, é o que faz a vitrine continuar clicável da
      // segunda abertura em diante.
      mainWindow?.setIgnoreMouseEvents(true, { forward: true })
      // docs/G20-AJUSTES-DE-INTERFACE.md §1.1: mesma reafirmação de
      // `alwaysOnTop` do handler de hover — medida ANTES, para o diagnóstico.
      const noTopo = mainWindow?.isAlwaysOnTop() ?? null
      if (mainWindow && !mainWindow.isAlwaysOnTop()) {
        mainWindow.setAlwaysOnTop(true)
      }
      auditoria.write('janela', {
        acao: 'desfocar-chat',
        focusable: mainWindow?.isFocusable() ?? null,
        noTopo
      })
      pararAmostragemPalco()
    },

    // --- Espelhos do modo trabalho (docs/G7.8-PALCO.md §7.8.5) ---
    // O checklist não vem mais de disco local (8.4b): o `atividade.json` mora na
    // VPS, junto da pasta da atividade. O que a UI recebe é o último resumo que a
    // arquiteta anunciou pelo JSONL — e reconectar relê o arquivo desde a
    // primeira linha, então o reflexo se refaz sozinho ao reabrir o app.
    'atividade:pedir-ativa': () => {
      trabalho.pedirAtividade()
    },

    // G.13 §6: a lista inteira de atividades vivas, uma por projeto — vale
    // também pela mesa (não entra em CANAIS_SO_LOCAIS abaixo), porque o card
    // FASES novo existe lá tanto quanto na ilha.
    'atividades:pedir': () => {
      trabalho.pedirAtividades()
    },

    // G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4): os apelidos registrados,
    // para o segundo nível do menu de `/` (`/arquiteta ` mostra a lista).
    // Não é só-local — vale pela mesa também, mesmo motivo de
    // 'atividades:pedir' logo acima.
    'projetos:listar': () => {
      emitToRenderer({ kind: 'projetos', apelidos: projetos.listar().map((p) => p.apelido) })
    },

    // G.13 §9 (docs/G13-PALCO-NO-USO-REAL.md §9): hidrata a tela com os
    // gates do plano abertos ao abrir o palco — vale pela mesa também (não
    // entra em CANAIS_SO_LOCAIS abaixo), os dois lados leem o mesmo
    // `gates-do-plano`.
    'arquiteta:pedir-gates': () => {
      trabalho.emitirGates()
    },

    // G.17 §A (docs/G17-DECISOES-NA-CONVERSA.md §A): o irmão de
    // 'arquiteta:pedir-gates' para as perguntas COMUNS — hidrata a tela com
    // os cartões de decisão abertos ao abrir o palco. Vale pela mesa também,
    // mesmo motivo do gate do plano.
    'arquiteta:pedir-perguntas': () => {
      trabalho.emitirPerguntas()
    },

    // G.13 §9: o Jean decide o gate do plano PELA TELA — o MESMO depósito
    // que a ferramenta `responder_a_arquiteta` (ferramentas.ts) faz quando
    // ele decide pela conversa: mesma busca de pergunta (`perguntaEmAberto`
    // ?? `perguntaPendente`), mesmo `trabalho.responderArquiteta`. Não é
    // só-local (CANAIS_SO_LOCAIS abaixo não integra): decidir pela tela vale
    // pela mesa também, como as conversas (§9, "decisões tomadas sem o Jean").
    'arquiteta:decidir-plano': async (payload) => {
      const { apelido, decisao, texto } = (payload ?? {}) as {
        apelido?: string
        decisao?: string
        texto?: string
      }
      if (typeof apelido !== 'string' || !apelido) return
      const projeto = projetos.obter(apelido)
      if (!projeto) return

      const validado = validarDecisaoDoPlano(decisao, texto)
      if (!validado.ok) {
        emitToRenderer({ kind: 'plano-decidido', apelido, ok: false, erro: validado.erro })
        return
      }
      const { decisao: decisaoValida, textoFinal } = validado

      const pendente =
        trabalho.perguntaEmAberto(apelido) ?? (await trabalho.perguntaPendente(projeto))
      if (!pendente || pendente.tipo !== 'gate-plano') {
        emitToRenderer({
          kind: 'plano-decidido',
          apelido,
          ok: false,
          erro: 'a arquiteta não está esperando o ok de plano nenhum'
        })
        return
      }

      try {
        await trabalho.responderArquiteta(projeto, {
          id: pendente.id,
          texto: textoFinal,
          aprovado: decisaoValida === 'aprovar'
        })
        // Marca ANTES do eco da VPS chegar — é o que impede
        // `responder_a_arquiteta` de depositar de novo por cima se o modelo
        // chamar a ferramenta na janela entre o depósito e o eco (ver o
        // comentário de `decisoesPelaTela` em trabalho.ts).
        trabalho.marcarDecididoPelaTela(apelido, pendente.id)
        trabalho.emitirGates()
        auditoria.write('plano-decidido-na-tela', { apelido, decisao: decisaoValida })
        // G.16 (docs/G16-VALIDACAO-DO-FLUXO-PELA-MIKOSHI.md §5, salto 8): o
        // mesmo evento que `responder_a_arquiteta` (ferramentas.ts) escreve
        // para o caminho por VOZ, aqui para o caminho pela TELA —
        // `tamanhoComentario` nunca o texto, e `atrasoDesdePerguntaMs` é o
        // "esperar" do §2.4 (reprovar leva a um plano refeito em 1–3 min).
        auditoria.write('fluxo-decisao', {
          apelido,
          decisao: decisaoValida,
          tamanhoComentario: textoFinal.length,
          atrasoDesdePerguntaMs: pendente.em ? Date.now() - Date.parse(pendente.em) : null,
          via: 'tela'
        })
        void trabalho.sincronizarAtividadesVivas(apelido)
        emitToRenderer({ kind: 'plano-decidido', apelido, ok: true })
        // Um turno sintético, do MESMO jeito que `aoPerguntar`/`aoAvisar`
        // acima — mas sem `abrirChat()`: o Jean já está olhando a tela que
        // acabou de decidir, a janela não precisa pular à frente por cima
        // disso. `porVoz: false`, como os dois irmãos — e o próprio texto
        // pede UMA frase, não um parágrafo para ser falado em voz alta.
        enviarAoAgente(
          turnoSinteticoDecisaoDoPlano(apelido, decisaoValida, textoFinal),
          false,
          'arquiteta'
        )
      } catch (err) {
        emitToRenderer({
          kind: 'plano-decidido',
          apelido,
          ok: false,
          erro: `não consegui entregar a decisão à arquiteta: ${String(err)}`
        })
      }
    },

    // G.17 §A: o Jean responde uma pergunta COMUM (não o gate) PELA TELA —
    // o MESMO depósito que `responder_a_arquiteta` (ferramentas.ts) usa pela
    // conversa. Payload `{ apelido, id, opcao?, texto }`: `opcao` é o rótulo
    // do botão escolhido (ausente quando ele só escreveu no campo "outro").
    // Não é só-local (CANAIS_SO_LOCAIS abaixo não integra) — vale pela mesa
    // também, mesmo motivo do gate do plano.
    'arquiteta:responder-pergunta': async (payload) => {
      const { apelido, id, opcao, texto } = (payload ?? {}) as {
        apelido?: string
        id?: string
        opcao?: string
        texto?: string
      }
      if (typeof apelido !== 'string' || !apelido) return
      if (typeof id !== 'string' || !id) return
      const projeto = projetos.obter(apelido)
      if (!projeto) return

      const pendente =
        trabalho.perguntaEmAberto(apelido) ?? (await trabalho.perguntaPendente(projeto))
      // O id PRECISA bater com a pergunta aberta — sem isto, uma resposta
      // atrasada (o cartão ficou aberto numa aba velha) poderia depositar
      // texto numa pergunta NOVA que o Jean nunca viu.
      if (!pendente || pendente.tipo !== 'pergunta' || pendente.id !== id) {
        emitToRenderer({
          kind: 'pergunta-respondida',
          apelido,
          id,
          ok: false,
          erro: 'a arquiteta não está esperando esta pergunta'
        })
        return
      }

      const validado = textoFinalDaRespostaPergunta(pendente, opcao, texto ?? '')
      if (!validado.ok) {
        emitToRenderer({ kind: 'pergunta-respondida', apelido, id, ok: false, erro: validado.erro })
        return
      }
      const { textoFinal } = validado

      try {
        await trabalho.responderArquiteta(projeto, { id, texto: textoFinal })
        // Marca ANTES do eco da VPS chegar — mesmo motivo de
        // 'arquiteta:decidir-plano' acima: impede `responder_a_arquiteta` de
        // depositar de novo por cima se o modelo chamar a ferramenta na
        // janela entre o depósito e o eco.
        trabalho.marcarDecididoPelaTela(apelido, id)
        trabalho.emitirPerguntas()
        auditoria.write('pergunta-respondida-na-tela', {
          apelido,
          id,
          opcao: !!opcao,
          tamanhoTexto: textoFinal.length
        })
        // G.17 §H: o mesmo `fluxo-decisao` do gate, com `tipo: 'pergunta'` em
        // vez de `decisao` (uma pergunta comum não tem aprovar/reprovar) —
        // não entra no checklist de gate do validador, só na tabela (a).
        auditoria.write('fluxo-decisao', {
          apelido,
          tipo: 'pergunta',
          tamanhoComentario: textoFinal.length,
          atrasoDesdePerguntaMs: pendente.em ? Date.now() - Date.parse(pendente.em) : null,
          via: 'tela'
        })
        void trabalho.sincronizarAtividadesVivas(apelido)
        emitToRenderer({ kind: 'pergunta-respondida', apelido, id, ok: true })
        // Um turno sintético, do MESMO jeito que 'arquiteta:decidir-plano' —
        // sem `abrirChat()`, pelo mesmo motivo: o Jean já está olhando o
        // cartão que acabou de responder.
        enviarAoAgente(turnoSinteticoRespostaPergunta(apelido, textoFinal), false, 'arquiteta')
      } catch (err) {
        emitToRenderer({
          kind: 'pergunta-respondida',
          apelido,
          id,
          ok: false,
          erro: `não consegui entregar a resposta à arquiteta: ${String(err)}`
        })
      }
    },

    'trabalho:pedir-espelho': (payload) => {
      if (typeof payload === 'string' && payload) trabalho.pedirEspelho(payload)
    },

    // G.13 §11 (docs/G13-PALCO-NO-USO-REAL.md §11): a LINHA DO TEMPO de uma
    // atividade. Não é só-local (CANAIS_SO_LOCAIS abaixo não integra) — vale
    // pela mesa também, mesmo motivo de 'trabalho:pedir-espelho'.
    // G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.4/§2): o payload passa a
    // aceitar `{ apelido, slug }` também — uma atividade fechada do backlog.
    'trabalho:pedir-linha-do-tempo': (payload) => {
      if (typeof payload === 'string' && payload) {
        void trabalho.pedirLinhaDoTempo(payload)
        return
      }
      const { apelido, slug } = (payload ?? {}) as { apelido?: unknown; slug?: unknown }
      if (typeof apelido === 'string' && apelido && typeof slug === 'string' && slug) {
        void trabalho.pedirLinhaDoTempo(apelido, slug)
      }
    },

    // G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.4): a lista de
    // atividades fechadas de todos os projetos, para o seletor de backlog da
    // dock lateral. Não é só-local — vale pela mesa também, mesmo motivo de
    // 'trabalho:pedir-linha-do-tempo' (nada sensível: é o mesmo que
    // historico_do_projeto já conta).
    'trabalho:pedir-backlog': () => {
      void trabalho.pedirBacklog()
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
    // G.13 §12: gêmeo de `trabalho:assumir` — sai do terminal, tira o
    // marcador e relança a arquiteta. Só-local, mesmo motivo do irmão (ver
    // CANAIS_SO_LOCAIS abaixo): "devolver" é inseparável do terminal
    // embutido, que a mesa nunca vê.
    'trabalho:devolver': (payload) => {
      if (typeof payload === 'string' && payload) void trabalho.devolver(payload)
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

      if (tipo === 'overview') {
        const markdown = projeto ? await projetos.lerIA(projeto, 'architecture/overview.md') : null
        emitToRenderer({ kind: 'atividade-doc', apelido, tipo: 'overview', markdown })
        return
      }

      // G.13 item 10 (docs/G13-PALCO-NO-USO-REAL.md): acha a viva do MESMO
      // jeito que `historico_do_projeto` — não mais a primeira pasta em
      // ordem alfabética, que podia pegar uma sub-atividade "registrada" em
      // vez da viva de verdade — e lê SPEC.md/PLAN.md/historico.md DESSA
      // pasta específica.
      const bruto = projeto ? await projetos.buscarHistoricoBruto(projeto) : null
      const viva = bruto ? interpretarHistoricoBruto(bruto, apelido).viva : null
      const docs =
        projeto && viva ? await projetos.lerDocumentosDeAtividade(projeto, viva.slug) : null
      emitToRenderer({
        kind: 'atividade-doc',
        apelido,
        tipo: 'atividade',
        markdown: docs ? formatarDocumentosAtividade(docs) : null,
        ...(viva ? { slug: viva.slug } : {}),
        ...(docs
          ? {
              partes: {
                ...(docs.spec ? { spec: docs.spec } : {}),
                ...(docs.plano ? { plano: docs.plano } : {}),
                ...(docs.historico ? { historico: docs.historico } : {})
              }
            }
          : {})
      })
    },

    // --- Arquivos da VPS (G.13, docs/G13-PALCO-NO-USO-REAL.md item 9) ---
    // Só-leitura, sob /home/jean (arquivosVps.ts valida ANTES de qualquer
    // caminho virar comando remoto). soLocal (CANAIS_SO_LOCAIS abaixo): nunca
    // pela mesa na web — arquivos do PC do Jean não atravessam a rede.
    //
    // G.13 §8 (docs/G13-PALCO-NO-USO-REAL.md §8, item 1 da verificação): os
    // três `emit` abaixo eram `emitToRenderer` — que também faz
    // `mesa?.notificar(evt)` (ver o comentário da função). `vps:listar`/
    // `vps:ler` já estavam em `CANAIS_SO_LOCAIS` (a mesa nunca CONSEGUE pedir
    // uma listagem/leitura), mas isso só impede o PEDIDO de entrar pela mesa —
    // a RESPOSTA, uma vez calculada aqui, saía por `emitToRenderer` e
    // atravessava para qualquer cliente da mesa já conectado mesmo assim
    // (achado nesta rodada: o comentário de `caminhoVpsValido` prometia
    // "nunca pela mesa na web", mas o evento saía por ela). Os três canais de
    // documento/VPS usam `emitSoJanela` agora — a mesma guarda que o
    // terminal embutido já usava para não vazar bytes de shell.
    'vps:listar': async (payload) => {
      const caminho = typeof payload === 'string' ? payload : ''
      if (!caminho) return
      const r = await listarVps(hostVps(projetos.listar()), caminho)
      emitSoJanela({
        kind: 'vps-listagem',
        caminho: r.caminho,
        entradas: r.entradas,
        ...(r.erro ? { erro: r.erro } : {})
      })
    },

    'vps:ler': async (payload) => {
      const caminho = typeof payload === 'string' ? payload : ''
      if (!caminho) return
      const r = await lerArquivoVps(hostVps(projetos.listar()), caminho)
      emitSoJanela({
        kind: 'vps-arquivo',
        caminho: r.caminho,
        conteudo: r.conteudo,
        tamanho: r.tamanho,
        truncado: r.truncado,
        binario: r.binario,
        ...(r.erro ? { erro: r.erro } : {})
      })
    },

    // G.13 §8: a aba de documento do card MIKOSHI — abre `.md`/código/`.pdf`/
    // `.docx`/imagem/`.svg`/etc. da VPS numa aba do chat, não mais só a lista
    // (DOCUMENTO na esquerda virou lista; ver `ListaDocumentos.tsx`). Mesma
    // régua de segurança de `vps:ler` (arquivosVps.ts valida o caminho e
    // resolve o real antes de qualquer coisa) — só o teto muda por CATEGORIA
    // (`lerDocumentoVps`/`shared/documentos.ts`: texto 2 MB, binário 20 MB).
    'vps:ler-documento': async (payload) => {
      const caminho = typeof payload === 'string' ? payload : ''
      if (!caminho) return
      const r = await lerDocumentoVps(hostVps(projetos.listar()), caminho)
      emitSoJanela({
        kind: 'vps-documento',
        caminho: r.caminho,
        nome: r.nome,
        tamanho: r.tamanho,
        base64: r.base64,
        ...(r.erro ? { erro: r.erro } : {})
      })
    },

    // G.13 §8 fase 2: baixa o documento — com a janela "salvar como" do
    // Windows (decisão do Jean, revista depois do brief original: "os
    // downloads precisam ter a janela de 'salvar como'"). `'baixando'` sai
    // ANTES de qualquer trabalho (feedback imediato na aba); depois disso
    // `statDocumentoParaDownload` (arquivosVps.ts) faz a ÚNICA coisa que
    // decide se a janela abre: existe, está dentro de `/home/jean`, cabe no
    // teto de 500 MB. Só com um "sim" daquela função é que
    // `dialog.showSaveDialog` aparece — nunca antes, para não abrir uma
    // janela que ia falhar de qualquer jeito logo depois. Cancelar a janela
    // (`canceled`/sem `filePath`) volta ao estado `'ocioso'` da aba, sem
    // mensagem de erro nenhuma — não é uma falha, foi o Jean desistindo.
    // `nomeSeguroNoWindows` só decide o NOME sugerido dentro da janela
    // (`defaultPath`); quem decide a pasta e pode renomear é o Jean, por
    // isso `nomeLivre` (que resolveria colisão sozinho) saiu deste fluxo —
    // continua existindo e testada (`downloads.ts`/`testar-documentos.mjs`)
    // para quem precisar de novo de um fluxo sem janela.
    'vps:baixar-documento': async (payload) => {
      const caminho = typeof payload === 'string' ? payload : ''
      if (!caminho) return
      emitSoJanela({ kind: 'vps-download', caminho, estado: 'baixando' })

      const host = hostVps(projetos.listar())
      const statResultado = await statDocumentoParaDownload(host, caminho)
      if (statResultado.erro) {
        emitSoJanela({ kind: 'vps-download', caminho, estado: 'erro', erro: statResultado.erro })
        return
      }

      const nomeSeguro = nomeSeguroNoWindows(nomeDoCaminho(caminho))
      const opcoesSalvar = {
        title: 'Salvar documento',
        defaultPath: join(app.getPath('downloads'), nomeSeguro)
      }
      const escolha =
        mainWindow && !mainWindow.isDestroyed()
          ? await dialog.showSaveDialog(mainWindow, opcoesSalvar)
          : await dialog.showSaveDialog(opcoesSalvar)
      if (escolha.canceled || !escolha.filePath) {
        emitSoJanela({ kind: 'vps-download', caminho, estado: 'cancelado' })
        return
      }

      const r = await baixarDocumentoVps(host, caminho, escolha.filePath)
      if (r.erro) {
        emitSoJanela({ kind: 'vps-download', caminho, estado: 'erro', erro: r.erro })
        return
      }
      destinosBaixados.add(r.destino!)
      emitSoJanela({ kind: 'vps-download', caminho, estado: 'concluido', destino: r.destino })
    },

    // G.13 §8 fase 2: `shell.showItemInFolder` — NUNCA `shell.openPath`,
    // porque mostrar na pasta não é abrir nem executar o que foi baixado.
    // `destinoPermitido` recusa em silêncio qualquer caminho que não passou
    // por `vps:baixar-documento` nesta sessão (`destinosBaixados`, acima).
    'vps:mostrar-download': (payload) => {
      const { destino } = (payload ?? {}) as { destino?: string }
      if (typeof destino !== 'string' || !destinoPermitido(destino, destinosBaixados)) return
      shell.showItemInFolder(destino)
    },

    // --- Terminal embutido (G.13 §7, docs/G13-PALCO-NO-USO-REAL.md) ---
    // Payload cru do IPC (`unknown`) — as quatro validações são função pura
    // exportada de `terminais.ts` (mesmo padrão de `arquivosVps.ts`):
    // payload malformado (tipo desconhecido, cols/rows fora de 2..500,
    // dados não-string) é recusa SILENCIOSA, nunca exceção. soLocal
    // (CANAIS_SO_LOCAIS abaixo): nunca pela mesa na web.
    'terminal:abrir': (payload) => {
      if (!payloadAbrirValido(payload)) return
      // Só registra quando nasce um processo: reabrir a aba com a sessão viva
      // é só reapresentar a tela, não um terminal novo.
      if (terminais && !terminais.estado(payload.tipo).vivo) {
        auditoria.write('terminal-aberto', { tipo: payload.tipo })
      }
      // G.13 §12: `assumir`, quando vem, é só o APELIDO — o renderer nunca
      // manda comando nenhum (ver o comentário de `abrirTerminal` em
      // shared/types.ts). O comando de verdade nasce AQUI, a partir do
      // registro (`trabalho.comandoAssumir`, que valida o id de sessão
      // como UUID e escapa a pasta) — vale só para `tipo: 'vps'`; sem
      // apelido conhecido ou sem sessão da arquiteta, `comandoAssumir`
      // devolve `null` e `abrir` segue sem comando nenhum, do jeito de sempre.
      const apelidoAssumir = (payload as { assumir?: unknown }).assumir
      const comandoInicial =
        payload.tipo === 'vps' && typeof apelidoAssumir === 'string' && apelidoAssumir
          ? (trabalho.comandoAssumir(apelidoAssumir) ?? undefined)
          : undefined
      terminais?.abrir(payload.tipo, payload.cols, payload.rows, comandoInicial)
    },
    'terminal:escrever': (payload) => {
      if (!payloadEscreverValido(payload)) return
      // NUNCA logar `dados` — é exatamente onde uma senha digitada passaria.
      terminais?.escrever(payload.tipo, payload.dados)
    },
    'terminal:redimensionar': (payload) => {
      if (!payloadRedimensionarValido(payload)) return
      terminais?.redimensionar(payload.tipo, payload.cols, payload.rows)
    },
    'terminal:fechar': (payload) => {
      if (!payloadFecharValido(payload)) return
      terminais?.fechar(payload.tipo)
    },
    // G.13 §7 fase B: sem payload — devolve `terminal-estado` (sem buffer)
    // de cada sessão que já existiu, para o LED da dock não voltar para
    // "nunca aberta" só porque a aba fechou e reabriu (o processo pode
    // continuar vivo no main o tempo todo). `PainelTerminal` pede isto uma
    // vez no mount.
    'terminal:consultar': () => {
      if (!terminais) return
      for (const s of terminais.estadoConhecido()) {
        emitSoJanela({
          kind: 'terminal-estado',
          tipo: s.tipo,
          vivo: s.vivo,
          ...(s.codigoSaida !== undefined ? { codigoSaida: s.codigoSaida } : {})
        })
      }
    },

    // --- Conversas (G.13, docs/G13-PALCO-NO-USO-REAL.md item 7) ---
    // Não é soLocal: valem pela mesa também — é o Jean autenticado ali
    // também (ver CANAIS_SO_LOCAIS abaixo, que estes quatro NÃO integram).
    'conversas:listar': () => void emitirListaDeConversas(),

    'conversas:abrir': async (payload) => {
      const sessionId = typeof payload === 'string' ? payload : ''
      if (!sessionIdValido(sessionId)) return
      await emFila(async () => {
      if (agent?.sessionId === sessionId) {
        // Já é a ativa: só reemite o histórico, sem destruir/recriar nada.
        const itens = await abrirConversaSdk(
          sessionId,
          workspaceDir,
          app.getPath('home'),
          auditoria
        )
        emitToRenderer({ kind: 'conversa-aberta', sessionId, itens })
        return
      }
      // Mesmo corte de "nova conversa": fala e turno em andamento não podem
      // sobreviver à troca de sessão por baixo dos pés.
      cortar('botao')
      computador?.encerrarSessao('troca de conversa')
      await agent?.destruir()
      notaDeInterrupcaoPendente = null // mesmo motivo de comecarNovaConversa
      agent = await criarAgente(sessionId)
      estadoSessao.salvar(sessionId)
      const itens = await abrirConversaSdk(sessionId, workspaceDir, app.getPath('home'), auditoria)
      emitToRenderer({ kind: 'conversa-aberta', sessionId, itens })
      await emitirListaDeConversas()
      })
    },

    'conversas:renomear': async (payload) => {
      const { sessionId, titulo } = (payload ?? {}) as { sessionId?: string; titulo?: string }
      if (!sessionIdValido(sessionId) || typeof titulo !== 'string' || !titulo.trim()) return
      await renomearConversaSdk(sessionId, titulo.trim(), workspaceDir, auditoria)
      await emitirListaDeConversas()
    },

    'conversas:agrupar': async (payload) => {
      const { sessionId, grupo } = (payload ?? {}) as { sessionId?: string; grupo?: string | null }
      if (!sessionIdValido(sessionId)) return
      if (grupo !== null && typeof grupo !== 'string') return
      await agruparConversaSdk(
        sessionId,
        grupo && grupo.trim() ? grupo.trim() : null,
        workspaceDir,
        auditoria
      )
      await emitirListaDeConversas()
    },

    // --- Voz — soLocal: sentidos do PC do Jean, a mesa não tem microfone ---
    // Caminho antigo (fallback quando o transporte não tem
    // `enviarAudioParcial`, ver types.ts): uma transcrição só, sobre o
    // áudio inteiro. Continua existindo tal como sempre foi.
    'voz:audio': async (payload) => {
      const pcm = payload as Uint8Array
      if (!voz?.pronto || !pcm?.byteLength) return
      marcosVoz = { fimFalaEm: Date.now() }
      try {
        const texto = await voz.transcrever(Buffer.from(pcm).toString('base64'))
        if (marcosVoz) marcosVoz.textoProntoEm = Date.now()
        if (!texto) {
          emitToRenderer({ kind: 'voz-transcrito', texto: '' })
          marcosVoz = null
          return
        }
        // Logo depois de "Mikoshi" → "Oi?" (ou de um barge-in), um "ok"/"nada"
        // é só o Jean encerrando — não vira pergunta.
        const recemDespertou = Date.now() - ultimoDespertarEm < JANELA_DESPERTAR_MS
        ultimoDespertarEm = 0
        if (recemDespertou && ehEncerramento(texto)) {
          emitToRenderer({ kind: 'nota', texto: '⏹ ok' })
          marcosVoz = null
          return
        }
        emitToRenderer({ kind: 'voz-transcrito', texto })
        enviarAoAgente(texto, true)
      } catch (err) {
        marcosVoz = null
        emitToRenderer({ kind: 'error', message: `Voz: ${String(err)}` })
      }
    },

    // Fase 8a (docs/G9-CABINE.md §4 9.8 item 2): pedaços da mesma fala
    // enquanto o Jean ainda fala (`final: false`, aquece o sidecar e alimenta
    // a prévia em cinza da barra de voz) e o bloco final (`final: true`, com
    // o ÁUDIO INTEIRO — o gravador.ts já acumula assim) que dispara a mesma
    // sequência de sempre (voz-transcrito → enviarAoAgente). `voice.ts`
    // decide sozinho se usa o sidecar novo ou cai para a passada única.
    'voz:audio-parcial': async (payload) => {
      const { id, pcm, final, guardaMs, ambiente } = (payload ?? {}) as {
        id?: string
        pcm?: Uint8Array
        final?: boolean
        guardaMs?: number
        ambiente?: boolean
      }
      if (!voz?.pronto || typeof id !== 'string' || !pcm?.byteLength) return
      // Costura: um pedaço de fala AMBIENTE chegando é a prova de que ele
      // voltou a falar — estica a janela do que estiver segurado. Antes da
      // guarda de custo abaixo: sinalizar é de graça.
      if (ambiente && !final) costura.sinalDeFala()
      // G.10.11: pedaço parcial vindo do modo AMBIENTE (nunca `final` — o
      // bloco final do ambiente chega por 'voz:ambiente', ver o comentário
      // lá) — duas guardas de CUSTO antes de gastar STT num pedaço que só
      // serve para especular: `mudo` já desliga a escuta inteira (mesma
      // guarda de 'voz:ambiente'), e sem `especulacaoLigada` não há nada que
      // este pedaço possa disparar — "MIKOSHI_ESPECULACAO=0 desliga tudo"
      // inclui o custo NOVO desta entrega, não só o disparo em si.
      if (ambiente && (mudo || !especulacaoLigada)) return
      if (final) marcosVoz = { fimFalaEm: Date.now(), guardaMs }
      try {
        const r = await voz.transcreverParcial(
          id,
          Buffer.from(pcm).toString('base64'),
          final === true
        )
        if (!final) {
          if (r.parcial) {
            emitToRenderer({ kind: 'voz-transcrito-parcial', texto: r.parcial })
            // G.10.9 (docs/G10-CONVERSA.md §10.9): o texto fixado estabilizou
            // (ou mudou, cancelando o que estava em voo) — ver especulacao.ts.
            // especulacaoLigada já foi checada acima para `ambiente`; para o
            // explícito ainda checa aqui (comportamento de sempre).
            if (especulacaoLigada) {
              const resultadoParcial = especulacao.avaliarParcial(id, r.parcial)
              if (resultadoParcial.tipo === 'disparar') {
                if (ambiente) {
                  // G.10.11 — o risco real desta entrega: no ambiente, o texto
                  // especulado ainda não passou por NENHUM filtro (a
                  // especulação em si só olha estabilidade/tamanho). Sem isto,
                  // o eco da própria voz dela (cancelador de eco desligado de
                  // propósito, ver escuta.ts) especularia turno em cima de si
                  // mesma — o laço exato que o filtro de eco existe para
                  // impedir. `filtrarParcial` reusa os MESMOS filtros baratos
                  // de `EscutaService.processar` (eco/vazio/incoerente/
                  // discreto), sem gravar um segundo 'escuta-decisao' (ver o
                  // comentário dela em escuta.ts).
                  // Costura: com um fragmento anterior segurado, especular só
                  // este pedaço mandaria a frase pela metade — o bloco final
                  // é quem emenda os dois.
                  const motivo = costura.segurando
                    ? 'costura'
                    : escuta?.filtrarParcial(
                        resultadoParcial.texto,
                        Date.now(),
                        contexto?.discreto ?? false
                      )
                  if (!escuta || motivo) {
                    especulacao.descartar(id)
                    auditoria.write('especulacao', {
                      resultado: 'filtrada',
                      motivo: motivo ?? 'sem-escuta',
                      tamanho: resultadoParcial.texto.length,
                      origem: 'ambiente'
                    })
                  } else {
                    // Passou nos filtros: o nome, se veio, só decide texto do
                    // comando e urgência — nunca "se ela ouve" (mesma regra de
                    // escuta.ts). Sem `cortar()` antes: ao contrário do
                    // explícito (silenciado no início de `iniciar()`), o
                    // ambiente não sabe se ela está falando agora — decisão de
                    // escopo, ver o comentário do commit; o bloco final
                    // ('voz:ambiente') continua sendo quem trata o barge-in de
                    // verdade quando a especulação não bate.
                    const { chamou, comando } = detectarChamado(resultadoParcial.texto)
                    const textoDisparo = chamou ? comando : resultadoParcial.texto
                    marcosVoz = { fimFalaEm: Date.now() }
                    emitToRenderer({ kind: 'voz-transcrito', texto: textoDisparo })
                    enviarAoAgente(textoDisparo, true, 'jean', chamou)
                    auditoria.write('especulacao', {
                      resultado: 'disparada',
                      tamanho: textoDisparo.length,
                      origem: 'ambiente'
                    })
                  }
                } else {
                  enviarAoAgente(resultadoParcial.texto, true)
                  auditoria.write('especulacao', {
                    resultado: 'disparada',
                    tamanho: resultadoParcial.texto.length
                  })
                }
              } else if (resultadoParcial.tipo === 'cancelar') {
                cancelarEspeculacao(
                  resultadoParcial.textoAnterior.length,
                  r.parcial.length,
                  resultadoParcial.tempoAteCancelarMs,
                  ambiente ? 'ambiente' : 'explicito'
                )
              }
            }
          }
          return
        }
        if (marcosVoz) marcosVoz.textoProntoEm = Date.now()
        const texto = (r.texto ?? '').trim()

        // G.10.9: resolve qualquer especulação DESTA MESMA fala antes de
        // decidir o que fazer com o texto final. 'aproveitada' quer dizer
        // que o turno já está rodando (não manda de novo); 'cancelada' já
        // cortou o turno errado (dentro de `cancelarEspeculacao`), e o texto
        // CERTO segue pelo caminho normal logo abaixo, como se não houvesse
        // especulação nenhuma.
        const resultadoEspeculacao: ResultadoFinal = especulacaoLigada
          ? especulacao.resolverFinal(id, texto)
          : { tipo: 'sem-especulacao' }
        if (resultadoEspeculacao.tipo === 'aproveitada') {
          auditoria.write('especulacao', {
            resultado: 'aproveitada',
            tamanho: texto.length,
            ganhoMs: resultadoEspeculacao.ganhoMs
          })
        } else if (resultadoEspeculacao.tipo === 'cancelada') {
          cancelarEspeculacao(
            resultadoEspeculacao.textoEspeculado.length,
            texto.length,
            resultadoEspeculacao.tempoAteCancelarMs
          )
        }

        if (!texto) {
          emitToRenderer({ kind: 'voz-transcrito', texto: '' })
          marcosVoz = null
          return
        }
        const recemDespertou = Date.now() - ultimoDespertarEm < JANELA_DESPERTAR_MS
        ultimoDespertarEm = 0
        if (recemDespertou && ehEncerramento(texto)) {
          emitToRenderer({ kind: 'nota', texto: '⏹ ok' })
          marcosVoz = null
          return
        }
        emitToRenderer({ kind: 'voz-transcrito', texto })
        // 'aproveitada': não manda de novo — o turno especulado já está
        // rodando com este MESMO texto. Qualquer outro caso (sem
        // especulação, ou cancelada — já foi cortada acima) segue como
        // sempre.
        if (resultadoEspeculacao.tipo !== 'aproveitada') enviarAoAgente(texto, true)
      } catch (err) {
        marcosVoz = null
        if (final) {
          // G.10.9: a transcrição do bloco final falhou — se havia
          // especulação desta fala em voo, não há como confirmar se ela
          // acertou. Mais seguro cancelar (calar o que já estava rodando)
          // do que deixar uma resposta não confirmada escapar pela boca dela.
          if (especulacaoLigada) {
            const pendente = especulacao.emVooAgora
            if (pendente?.audioId === id) {
              especulacao.descartar(id)
              cancelarEspeculacao(pendente.texto.length, 0, Date.now() - pendente.iniciadoEm)
            }
          }
          emitToRenderer({ kind: 'error', message: `Voz: ${String(err)}` })
        }
        // pedaço parcial que falha não vira erro na UI: o bloco final ainda chega
      }
    },

    // Escuta contínua (reescrita de 2026-09-09, ver o comentário no topo de
    // escuta.ts): cada frase captada vem para cá. G.10.8 (docs/G10-CONVERSA.md
    // §10.8, full-duplex): `duranteFala` deixou de restringir a uma guarda
    // separada (só o nome, na primeira palavra) — agora passa pelo MESMO
    // `EscutaService.processar` do caminho normal (filtro de eco incluído:
    // ver o comentário "ESCOPO" no topo de escuta.ts, atualizado nesta
    // entrega) e QUALQUER turno que sobrar dos filtros a interrompe, não só
    // o nome. O nome continua decidindo só duas coisas — nunca "se ela
    // ouve": o texto do comando e a urgência (`decisao.urgente`, um degrau a
    // mais de esforço no roteador).
    'voz:ambiente': async (payload) => {
      const { pcm, duranteFala, id, guardaMs } = (payload ?? {}) as {
        pcm?: Uint8Array
        duranteFala?: boolean
        id?: string
        guardaMs?: number
      }
      if (!voz?.pronto || !pcm?.byteLength || !escuta || typeof id !== 'string') return
      // `mudo`: o mesmo botão que já cala a VOZ agora também desliga a
      // escuta permanente inteira — reusa o controle que já existe em vez de
      // um quarto botão, e evita transcrever à toa enquanto o Jean quis
      // silêncio de verdade (não só "sem áudio saindo").
      if (mudo) return
      // `chegadaMs` (TemposEscuta, escuta.ts): aproxima "fim da fala" por
      // "quando o áudio chegou ao main" — gravador.ts/preload não carregam
      // um timestamp de fala junto do PCM (fora do escopo desta reescrita),
      // então é o ponto mais próximo do fim da fala que dá para medir sem
      // tocar o renderer. Alimenta o log `escuta-decisao` e a checagem de
      // frase velha (`LIMITE_IDADE_MS`).
      const chegadaMs = Date.now()
      // Costura: o bloco final chegou — a transcrição dele leva ~0,7s, e a
      // janela do que estiver segurado não pode esgotar enquanto isso.
      costura.sinalDeFala()
      try {
        const antesDaTranscricao = Date.now()
        // G.10.11: `transcreverParcial(id, ..., true)` no lugar de
        // `transcrever()` — MESMO texto de sempre (sem sessão parcial aberta
        // para este `id`, o sidecar cai sozinho na passada única, ver
        // `transcreverParcialOrdenado` em voice.ts), mas agora FECHA a sessão
        // incremental que os pedaços parciais da especulação (mais acima,
        // 'voz:audio-parcial') possam ter aberto para este MESMO `id`. Sem
        // isto, toda frase do ambiente que ganhasse especulação vazaria uma
        // entrada em `sessoesParciais` (voice.ts) para sempre — a Mikoshi
        // roda o dia todo, não é um custo que se paga uma vez só.
        const r = await voz.transcreverParcial(id, Buffer.from(pcm).toString('base64'), true)
        const sttMs = Date.now() - antesDaTranscricao
        const texto = (r.texto ?? '').trim()

        // G.10.11: resolve qualquer especulação DESTA MESMA fala (o mesmo
        // `id`) ANTES de checar se o texto veio vazio — um final vazio
        // (silêncio puro depois do parcial) TAMBÉM cancela uma especulação em
        // voo (`resolverFinal` trata isso, ver o teste 5c de
        // testar-especulacao.mjs); resolver DEPOIS do `if (!texto) return`
        // deixaria um turno especulado errado tocando sem nunca ser cortado.
        // Mesmo padrão de 'voz:audio-parcial' (G.10.9): 'aproveitada' quer
        // dizer que um turno adiantado já está rodando com este MESMO texto
        // (não manda de novo, e não corta — cortar agora cortaria o turno
        // CERTO, não um errado); 'cancelada' já cortou o turno especulado
        // errado (dentro de `cancelarEspeculacao`), e o texto CERTO segue
        // pelo caminho normal abaixo, como se não houvesse especulação
        // nenhuma.
        const resultadoEspeculacao: ResultadoFinal = especulacaoLigada
          ? especulacao.resolverFinal(id, texto)
          : { tipo: 'sem-especulacao' }
        const aproveitada = resultadoEspeculacao.tipo === 'aproveitada'
        if (resultadoEspeculacao.tipo === 'aproveitada') {
          auditoria.write('especulacao', {
            resultado: 'aproveitada',
            tamanho: texto.length,
            ganhoMs: resultadoEspeculacao.ganhoMs,
            origem: 'ambiente'
          })
        } else if (resultadoEspeculacao.tipo === 'cancelada') {
          cancelarEspeculacao(
            resultadoEspeculacao.textoEspeculado.length,
            texto.length,
            resultadoEspeculacao.tempoAteCancelarMs,
            'ambiente'
          )
        }

        if (!texto) return

        const decisao = await escuta.processar(texto, Date.now(), contexto?.discreto ?? false, {
          chegadaMs,
          sttMs
        })
        if (decisao.tipo === 'nada') return

        // G.10.8: enquanto ela fala, QUALQUER turno a interrompe — não só
        // quando o nome foi dito. Fora de `duranteFala`, o corte continua
        // condicionado ao nome (`decisao.urgente`), como sempre — ele não a
        // chamou, mas decidiu falar com ela sem cortar nada é a regra (ver o
        // comentário grande em escuta.ts). G.10.11: NUNCA corta quando
        // `aproveitada` — o turno em voo É este mesmo turno certo (cortar
        // aqui cortaria a resposta que estamos prestes a aproveitar, não uma
        // errada).
        if (!aproveitada && (duranteFala || decisao.urgente)) {
          // 'acordou' (o pulso "oi?" do HUD) é do NOME — só dispara quando
          // foi ele quem decidiu interromper (decisao.urgente), não para um
          // barge-in sem nome durante a fala.
          if (decisao.urgente) emitToRenderer({ kind: 'acordou' })
          cortar(decisao.urgente ? 'nome' : 'fala') // reusa o corte da G.10.1 — não um segundo caminho (ver o comentário de cortar())
          // '⏹' só faz sentido quando havia mesmo algo tocando para cortar.
          if (duranteFala) emitToRenderer({ kind: 'nota', texto: '⏹' })
          auditoria.write('chamado', {
            comando: decisao.texto || '(só o nome)',
            duranteFala,
            urgente: decisao.urgente
          })

          if (!decisao.texto) {
            // Só "Mikoshi" (só existe quando urgente: sem o nome não há como
            // o comando sair vazio — ver EscutaService.processar): responde
            // e abre a escuta para o pedido. O atraso dá tempo de o "Oi?"
            // terminar antes de o microfone abrir.
            costura.descartar() // o pedido recomeça pela gravação explícita: o que estava segurado não vale mais
            ultimoDespertarEm = Date.now()
            void falar('Oi?', novoTurnoDeVoz())
            setTimeout(() => emitToRenderer({ kind: 'voz-alternar-gravacao' }), 700)
            return
          }
          if (ehEncerramento(decisao.texto)) {
            costura.descartar() // "chega"/"ok" com ela já cortada: nada a fazer, nem com o que estava segurado
            return
          }

          // Pela costura: ela já foi cortada acima, então se o texto parece
          // inacabado ela espera o resto calada, em vez de responder ao meio.
          entregarFrase(decisao.texto, decisao.urgente, guardaMs) // urgente: um degrau a mais de esforço (roteador.ts)
          return
        }

        // Sem nome e ela não estava falando (ou 'aproveitada', ver acima):
        // vira turno normal, sem "Oi?" nem corte — ele não a chamou, mas
        // decidiu falar com ela é a regra agora (não existe mais teto de
        // interrupções neste caminho, nem triagem para negar).
        if (aproveitada) {
          // 'aproveitada': não manda de novo — o turno especulado já está
          // rodando com este MESMO texto (mesma regra de 'voz:audio-parcial').
          // Não passa pela costura: a especulação nunca dispara sobre texto
          // inacabado nem com algo segurado.
          marcosVoz = { fimFalaEm: Date.now(), guardaMs }
          emitToRenderer({ kind: 'voz-transcrito', texto: decisao.texto })
          return
        }
        entregarFrase(decisao.texto, false, guardaMs)
      } catch {
        // a escuta ambiente nunca vira erro na UI — mas se a transcrição do
        // bloco final falhou (sidecar caiu no meio) e havia especulação desta
        // MESMA fala em voo, ela fica pendurada para sempre sem isto (nunca
        // mais chega um 'resolverFinal' para este `id`). Mesmo cuidado do
        // catch de 'voz:audio-parcial' (G.10.9) — sem falar nada na UI.
        if (especulacaoLigada) {
          const pendente = especulacao.emVooAgora
          if (pendente?.audioId === id) {
            especulacao.descartar(id)
            cancelarEspeculacao(
              pendente.texto.length,
              0,
              Date.now() - pendente.iniciadoEm,
              'ambiente'
            )
          }
        }
      }
    },

    // G.10.10 (docs/G10-CONVERSA.md §10.10): o gravador.ts (via
    // useMikoshiRuntime.ts) já filtrou o único estado que só ele sabe (ela
    // já estar falando) — aqui é onde mudo/discreto/persona decidem de
    // verdade (ver `falarBackchannel`).
    'voz:backchannel': () => {
      void falarBackchannel()
    },

    'voz:pc-capturado': (payload) => {
      const dados = (payload ?? {}) as { id: string; pcm: Uint8Array | null }
      percepcao?.entregarAudio(dados.id, dados.pcm ? Buffer.from(dados.pcm) : null)
    },

    'voz:mudo': (payload) => {
      definirMudo(payload === true)
    },

    // G.14 §7 — escuta depois do reload: cinto e suspensório do
    // `did-finish-load` (createWindow) — cobre qualquer montagem tardia de
    // `useMikoshiRuntime.ts` que o reload não explique.
    'voz:pedir-status': () => {
      emitToRenderer(eventoVozStatus(voz?.estadoAtual ?? { estado: 'parado' }))
    },

    // G.10.3 (docs/G10-CONVERSA.md §10.3): só o REPRODUTOR sabe se uma
    // sentença tocou até o FIM — este canal é a única fonte dessa verdade
    // (§0.3.2, nunca duplicada aqui no main). Só-local: a mesa nunca monta
    // um Reprodutor (useMikoshiRuntime.ts é exclusivo da Ilha).
    'voz:sentenca-tocada': (payload) => {
      const { turnoId, sentenca } = (payload ?? {}) as { turnoId?: string; sentenca?: string }
      if (typeof turnoId === 'string' && typeof sentenca === 'string') {
        falaOuvida.ouviu(turnoId, sentenca)
        // G.10.6: fecha a janela de eco daquela sentença — a partir daqui,
        // só a folga curta (FOLGA_ECO_MS em escuta.ts) ainda conta como dela.
        escuta?.registrarFalaConfirmada(sentenca, Date.now())
        // G.20 §5.3: este é o eco que prova que a leitura TOCOU de verdade
        // (não só foi sintetizada) — ver o comentário de `leituraAtual`.
        if (leituraAtual && turnoId === leituraAtual.turnoVoz) {
          avancarEcoDeLeitura(leituraAtual)
        }
      }
    },

    // G.13 §10 (docs/G13-PALCO-NO-USO-REAL.md §10): `payload` continua
    // aceitando string pura (compatibilidade — voz e o arnês de testes
    // mandam assim) OU `{ texto, anexos }`, quando o Jean anexou algo pela
    // tela (o clipe ou colar um print).
    'chat:send': (payload) => {
      const comoObjeto =
        typeof payload === 'object' && payload !== null
          ? (payload as { texto?: unknown; anexos?: unknown; respostaA?: unknown })
          : null
      const text =
        typeof payload === 'string'
          ? payload
          : typeof comoObjeto?.texto === 'string'
            ? comoObjeto.texto
            : ''
      const anexosBrutos: Anexo[] =
        comoObjeto && Array.isArray(comoObjeto.anexos) ? (comoObjeto.anexos as Anexo[]) : []
      if (!text.trim() && anexosBrutos.length === 0) return

      // G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4): comandos de barra —
      // só quando a mensagem COMEÇA com `/` (`interpretarComando` devolve
      // `null` para qualquer outro texto, e o caminho de sempre segue).
      // Fica ANTES do `modoAuth`: a consulta fala com a Arquiteta na VPS por
      // SSH, uma sessão que não depende da autenticação do agente LOCAL.
      const comando = interpretarComando(text.trim(), ctxComandos())
      if (comando) {
        if (comando.tipo === 'desconhecido') {
          emitToRenderer({ kind: 'nota', texto: `comando desconhecido: /${comando.nome}` })
          return
        }
        // G.21 §1.1/§1.3 (docs/G21-EXEC-SPEC-E-PLAN.md): `/exec-spec [projeto]`
        // e `/exec-plan [projeto]` — ao contrário de `/arquiteta`, o projeto é
        // OBRIGATÓRIO (a Arquiteta mora na VPS, e o documento precisa de
        // alguém para receber) e não há resposta síncrona nenhuma: a entrega
        // é `trabalho.entregarAArquiteta` direto (o mesmo hand-off do modo
        // trabalho de sempre), sem voz e sem esperar o turno.
        if (comando.tipo === 'exec') {
          if (!comando.apelido) {
            emitToRenderer({ kind: 'nota', texto: `diga o projeto: /${comando.comando} dkt …` })
            return
          }
          const apelidoExec = comando.apelido
          const projetoExec = projetos.obter(apelidoExec)
          if (!projetoExec) {
            emitToRenderer({ kind: 'nota', texto: `projeto desconhecido: "${apelidoExec}"` })
            return
          }
          // O documento vem do primeiro anexo .md/.txt (mime
          // text/markdown/text/plain, ou a extensão quando o mime não ajuda
          // — o mesmo jeito tolerante de `categoriaDoAnexo`) OU do texto
          // colado abaixo da primeira linha — o anexo VENCE quando os dois
          // vierem (G.21 §1.1).
          const anexoDoDocumento = anexosBrutos.find(
            (a) => a.mime === 'text/markdown' || a.mime === 'text/plain' || /\.(md|txt)$/i.test(a.nome)
          )
          const markdown = anexoDoDocumento
            ? Buffer.from(anexoDoDocumento.base64, 'base64').toString('utf8')
            : comando.documentoInline
          if (!markdown.trim()) {
            const nomeDoc = comando.comando === 'exec-spec' ? 'SPEC.md' : 'PLAN.md'
            emitToRenderer({
              kind: 'nota',
              texto: `cole o ${nomeDoc} abaixo do comando ou anexe o arquivo`
            })
            return
          }
          const primeiraLinha = text.trim().split('\n')[0] ?? ''

          if (comando.comando === 'exec-spec') {
            const resultado = interpretarSpecAprovada(markdown)
            if (!resultado.ok) {
              emitToRenderer({
                kind: 'nota',
                texto: `não entreguei — o SPEC.md tem isto faltando:\n${resultado.faltas.map((f) => `- ${f}`).join('\n')}`
              })
              return
            }
            const titulo = resultado.titulo
            trabalho
              .entregarAArquiteta(
                projetoExec,
                `Atividade entregue pronta pelo Jean via /exec-spec: ${titulo}`,
                undefined,
                undefined,
                primeiraLinha,
                {
                  modo: 'exec-spec',
                  documento: {
                    titulo: resultado.titulo,
                    objetivo: resultado.objetivo,
                    corpo: resultado.corpo,
                    ...(resultado.criterios?.length ? { criterios: resultado.criterios } : {}),
                    ...(resultado.ambiente ? { ambiente: resultado.ambiente } : {}),
                    ...(resultado.branch ? { branch: resultado.branch } : {})
                  }
                }
              )
              .then(() => {
                emitToRenderer({ kind: 'nota', texto: `↳ entregue à Arquiteta: ${titulo} (${apelidoExec})` })
                ultimaEntregaExec = { apelido: apelidoExec, comando: 'exec-spec', titulo }
              })
              .catch((err: unknown) => {
                emitToRenderer({ kind: 'nota', texto: err instanceof Error ? err.message : String(err) })
              })
            return
          }

          // comando.comando === 'exec-plan'
          const resultado = interpretarPlanoAprovado(markdown)
          if (!resultado.ok) {
            emitToRenderer({
              kind: 'nota',
              texto: `não entreguei — o PLAN.md tem isto faltando:\n${resultado.faltas.map((f) => `- ${f}`).join('\n')}`
            })
            return
          }
          const tituloPlano = resultado.spec.titulo
          trabalho
            .entregarAArquiteta(
              projetoExec,
              `Atividade entregue pronta pelo Jean via /exec-plan: ${tituloPlano}`,
              undefined,
              // G.21 §1.3: o gate do plano já nasce aprovado — o mesmo
              // mecanismo de `respostaPrevia`/`aprovar_plano` que já existe
              // para relançar uma sessão morta (ver `perguntar()` em
              // `ponte-arquiteta.mjs`), consumido pela PRIMEIRA pergunta do
              // tipo `gate-plano` — que aqui é a única, porque a sessão é
              // nova.
              {
                tipo: 'gate-plano',
                texto: 'Plano aprovado pelo Jean antes de começar (/exec-plan).',
                aprovado: true
              },
              primeiraLinha,
              {
                modo: 'exec-plan',
                documento: resultado.spec,
                fases: resultado.fases,
                testeFinal: resultado.testeFinal,
                criteriosAceite: resultado.criteriosAceite
              }
            )
            .then(() => {
              emitToRenderer({
                kind: 'nota',
                texto: `↳ entregue à Arquiteta: ${tituloPlano} (${apelidoExec})`
              })
              ultimaEntregaExec = { apelido: apelidoExec, comando: 'exec-plan', titulo: tituloPlano }
            })
            .catch((err: unknown) => {
              emitToRenderer({ kind: 'nota', texto: err instanceof Error ? err.message : String(err) })
            })
          return
        }
        // G.20 §7 (docs/G20-AJUSTES-DE-INTERFACE.md §7): `comando.apelido ===
        // null` NÃO é mais motivo para negar a consulta — é o modo geral
        // (`trabalho.consultarArquiteta(null, …)`, abaixo). A nota "diga o
        // projeto" saiu; "projeto desconhecido" continua (apelido explícito
        // que não bate com nenhum projeto registrado).
        if (comando.perguntaVazia) {
          const sufixo = comando.apelido ? ` ${comando.apelido}` : ''
          emitToRenderer({
            kind: 'nota',
            texto: `diga a pergunta depois do comando: /arquiteta${sufixo} sua pergunta`
          })
          return
        }
        const projeto = comando.apelido ? projetos.obter(comando.apelido) : null
        if (comando.apelido && !projeto) {
          emitToRenderer({ kind: 'nota', texto: `projeto desconhecido: "${comando.apelido}"` })
          return
        }
        const idConsulta = String(Date.now())
        const apelidoConsulta = comando.apelido
        const perguntaConsulta = comando.pergunta
        emitToRenderer({
          kind: 'consulta-arquiteta',
          id: idConsulta,
          apelido: apelidoConsulta,
          pergunta: perguntaConsulta,
          estado: 'pensando'
        })
        trabalho
          .consultarArquiteta(projeto, perguntaConsulta, idConsulta)
          .then(({ resultado }) => {
            emitToRenderer({
              kind: 'consulta-arquiteta',
              id: idConsulta,
              apelido: apelidoConsulta,
              pergunta: perguntaConsulta,
              estado: 'respondeu',
              texto: resultado
            })
            // G.20 §4: uma vez só, para o próximo turno — ver `linhaDeContexto`.
            ultimaConsulta = { apelido: apelidoConsulta, pergunta: perguntaConsulta, resposta: resultado.slice(0, 600) }
          })
          .catch((err: unknown) => {
            emitToRenderer({
              kind: 'consulta-arquiteta',
              id: idConsulta,
              apelido: apelidoConsulta,
              pergunta: perguntaConsulta,
              estado: 'erro',
              texto: err instanceof Error ? err.message : String(err)
            })
          })
        return
      }

      if (modoAuth === 'nenhum') {
        emitToRenderer({
          kind: 'error',
          message:
            'Sem autenticação: gere um token do plano com `claude setup-token` e salve em ~/Mikoshi/assinatura-token.txt (ou defina ANTHROPIC_API_KEY), e reabra o aplicativo.'
        })
        return
      }
      // G.20 §3 (docs/G20-AJUSTES-DE-INTERFACE.md §3): `respostaA` = o Jean
      // clicou "responder" numa fala dela — só aceita `{ trecho: string }`
      // com `trecho` não vazio (depois de tirar quebra de linha; a citação é
      // sempre uma linha só), cortado a 300 chars. O texto que vai ao modelo
      // ganha o marcador na frente — mesmo espírito de MARCADOR_VOZ (abaixo,
      // `enviarAoAgente`), reconhecido de volta por `extrairRespostaA`
      // (conversas.ts) quando a conversa é reaberta.
      const respostaABruta = comoObjeto?.respostaA
      let trechoRespostaA: string | undefined
      if (respostaABruta && typeof respostaABruta === 'object') {
        const bruto = (respostaABruta as { trecho?: unknown }).trecho
        if (typeof bruto === 'string') {
          const semQuebras = bruto.replace(/[\r\n]+/g, ' ').trim()
          if (semQuebras) trechoRespostaA = semQuebras.slice(0, 300)
        }
      }
      const textoParaAgente = trechoRespostaA
        ? `[Respondendo diretamente à sua mensagem: «${trechoRespostaA}»]\n\n${text}`
        : text
      if (anexosBrutos.length === 0) {
        enviarAoAgente(textoParaAgente, false)
        return
      }
      // Nunca confia no que o renderer já validou (o pedido explícito da
      // tarefa): recalcula o tamanho de VERDADE a partir do base64 — o
      // `tamanho` declarado podia estar errado ou forjado — e roda
      // `validarAnexos` de novo, aqui do lado do main.
      const anexos = anexosBrutos.map((a) => ({ ...a, tamanho: tamanhoBase64(a.base64) }))
      const motivos = validarAnexos(anexos).filter((e): e is string => e !== null)
      if (motivos.length > 0) {
        emitToRenderer({ kind: 'error', message: `anexo recusado: ${motivos.join('; ')}` })
        return
      }
      enviarAoAgente(textoParaAgente, false, 'jean', false, anexos)
    },

    // G.20 §3: o alto-falante de uma fala dela — lê a mensagem INTEIRA em
    // voz alta. Só-local, como o microfone (CANAIS_SO_LOCAIS abaixo).
    'voz:ler': (payload) => {
      const dados = (payload ?? {}) as { id?: unknown; texto?: unknown }
      if (typeof dados.id !== 'string' || typeof dados.texto !== 'string') return
      if (!dados.id || dados.texto.length === 0 || dados.texto.length > 20_000) return
      lerEmVozAlta(dados.id, dados.texto)
    },

    // G.20 §3: para a leitura em andamento — o mesmo corte de sempre (ver `pararLeitura`).
    'voz:parar-leitura': () => {
      pararLeitura()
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
      cortar('botao')
      computador?.encerrarSessao('turno interrompido')
    },

    'chat:nova-conversa': () => void emFila(comecarNovaConversa)
  }

  // Canais que só fazem sentido dentro do Electron — a mesa (`mesa.ts`)
  // recusa com o log 'mesa-canal-recusado' em vez de chamar `despacho[canal]`.
  const CANAIS_SO_LOCAIS = new Set([
    'janela:hover',
    'janela:focar-chat',
    'janela:desfocar-chat',
    'voz:audio',
    'voz:audio-parcial',
    'voz:ambiente',
    'voz:backchannel',
    'voz:pc-capturado',
    'voz:sentenca-tocada',
    'voz:pedir-status',
    // G.20 §3: "ouvir" — a leitura em voz alta é iniciada/parada só pela
    // Ilha, mesmo motivo do microfone (a mesa nunca monta um Reprodutor).
    'voz:ler',
    'voz:parar-leitura',
    'config:autostart',
    'config:pedir-autostart',
    'trabalho:assumir-cabine',
    // G.13 item 9: arquivos do PC do Jean (a VPS dele) nunca atravessam a
    // mesa na web — só o app local pode listar/ler.
    'vps:listar',
    'vps:ler',
    // G.13 §8: mesmo motivo — abrir um documento numa aba do chat é ida SSH
    // que só o app local pode pedir.
    'vps:ler-documento',
    // G.13 §8 fase 2: mesmo motivo — baixar para a pasta Downloads do
    // Windows e mostrar na pasta são coisa do PC do Jean.
    'vps:baixar-documento',
    'vps:mostrar-download',
    // G.13 §7: o terminal embutido (bytes de um shell, inclusive senha
    // digitada) nunca atravessa a mesa na web — só o app local.
    'terminal:abrir',
    'terminal:escrever',
    'terminal:redimensionar',
    'terminal:fechar',
    'terminal:consultar',
    // G.13 §12: "assumir"/"devolver" são inseparáveis do terminal embutido
    // (abrem/saem dele) — mesmo motivo do bloco acima. Antes desta rodada
    // `trabalho:assumir` NÃO estava aqui (achado revisando o §12: o
    // `wt.exe` de antes era local por natureza, mas o canal em si não
    // impedia a mesa de pedir); os dois entram juntos agora.
    'trabalho:assumir',
    'trabalho:devolver'
  ])

  for (const canal of Object.keys(despacho)) {
    ipcMain.on(canal, (_event, payload) => {
      void despacho[canal](payload)
    })
  }

  // G.24 §3.F (docs/G24-ANALISE-DE-USO-E-UX.md §3.F, docs/G26-TELEGRAM.md):
  // instanciada só AQUI, depois de `despacho` existir — a resposta que
  // chega pelo Telegram entra pelo MESMO despacho que a tela usa
  // (`arquiteta:responder-pergunta`/`arquiteta:decidir-plano`, os handlers
  // logo acima), então a decisão respondida por um lado resolve o cartão do
  // outro automaticamente (é a mesma pergunta/gate em aberto que os dois
  // lados leem — `trabalho.perguntaEmAberto`/`perguntaPendente`). Sem
  // token, `iniciar()` loga `telegram-desligado` uma vez e para; `telegram`
  // continua não-nulo (só sem long polling ativo) porque `aoPerguntar`/
  // `aoAvisar` acima já usam `telegram?.enviar…` sem checar `pronto`.
  telegram = new TelegramService({
    baseDir,
    log: auditoria,
    aoResponder: (id, resposta) => {
      if (resposta.tipo === 'gate-plano') {
        void despacho['arquiteta:decidir-plano']({
          apelido: resposta.apelido,
          decisao: resposta.decisao,
          texto: resposta.texto
        })
      } else {
        void despacho['arquiteta:responder-pergunta']({
          apelido: resposta.apelido,
          id,
          opcao: resposta.opcao,
          texto: resposta.texto
        })
      }
    }
  })
  telegram.iniciar()

  // G.10.7 (docs/G10-CONVERSA.md §10.7, fim de turno semântico): o ÚNICO
  // canal do protocolo que devolve RESPOSTA — por isso `ipcMain.handle`
  // (correlacionado pelo próprio `invoke`), não o `despacho`/`ipcMain.on`
  // genérico acima (que só manda e empurra a resposta depois, por um evento
  // separado). `gravador.ts` (via `perguntarFimDeTurno`, preload) precisa da
  // resposta ANTES de decidir se corta a gravação, dentro do laço síncrono
  // do worklet — ver o comentário do tipo em `types.ts`. Só-local por
  // natureza (a mesa não implementa `perguntarFimDeTurno`): não entra em
  // `despacho` nem em `CANAIS_SO_LOCAIS`, que existem só para os canais que
  // ESSE loop registra.
  ipcMain.handle('voz:fim-de-turno', async (_event, payload) => {
    const pcm = payload as Uint8Array
    if (!voz?.pronto || !pcm?.byteLength) throw new Error('sidecar indisponível')
    const r = await voz.perguntarFimDeTurno(Buffer.from(pcm).toString('base64'))
    // 2026-09-10: sem a probabilidade no log não dava para saber se o corte
    // no meio da frase era o Smart Turn errando ou o `LIMIAR` (0,5, sidecar.py)
    // frouxo demais para PT-BR — este é o dado para calibrar.
    auditoria.write('fim-de-turno', {
      completo: r.completo,
      probabilidade: r.probabilidade == null ? null : Math.round(r.probabilidade * 1000) / 1000,
      ms: r.ms,
      audioMs: Math.round(pcm.byteLength / 32)
    })
    return r.completo
  })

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
  assuntos?.parar()
  mesa?.parar()
  telegram?.parar()
  miniaturaCabine?.destruir()
  // G.13 §7: nenhum pty deve sobreviver ao app — mesmo lugar onde o resto
  // dos serviços de fundo já faz sua limpeza de saída (a janela principal e
  // o app morrem juntos nesta arquitetura, ver o comentário de `mainWindow`
  // em `emitToRenderer`, então não há um segundo gatilho de "só a janela").
  terminais?.encerrarTudo()
  // G.15 (a): fecha a(s) conexão(ões) SSH persistente(s) — sem isto o
  // processo do Electron poderia ficar preso esperando um socket TCP vivo
  // encerrar sozinho.
  fecharServicoSshPadrao()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
