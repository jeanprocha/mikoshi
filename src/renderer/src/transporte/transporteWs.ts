import type { MikoshiEvent } from '../../../shared/types'
import type { Transporte } from './tipo'

/**
 * O mesmo nome de canal que `src/preload/index.ts` usa no `ipcRenderer.send`
 * e que `src/main/index.ts` registra no mapa `despacho` (docs/G9-CABINE.md
 * §4 9.5, entrega 2) — uma verdade só (§0.3.2): o IPC manda para o canal, o
 * WS manda o MESMO nome de canal dentro de `{ tipo: 'comando', canal, ... }`,
 * e os dois caem no mesmo `despacho[canal]` do lado do main.
 */
const CANAL = {
  send: 'chat:send',
  respondTool: 'chat:tool-response',
  interrupt: 'chat:interrupt',
  enviarAudio: 'voz:audio',
  enviarAudioParcial: 'voz:audio-parcial',
  enviarAmbiente: 'voz:ambiente',
  responderCapturaPc: 'voz:pc-capturado',
  definirMudo: 'voz:mudo',
  // soLocal no servidor (a mesa nunca monta um Reprodutor — useMikoshiRuntime.ts
  // é exclusivo da Ilha) — implementado só para o tipo `Transporte` ficar completo.
  sentencaTocada: 'voz:sentenca-tocada',
  novaConversa: 'chat:nova-conversa',
  pedirAutostart: 'config:pedir-autostart',
  definirAutostart: 'config:autostart',
  pedirContexto: 'config:pedir-contexto',
  definirContexto: 'config:contexto',
  // G.14 onda 3: não é soLocal — a preferência CONVERSA vale pela mesa também
  // (só o microfone é exclusivo de cada lado).
  pedirPreferencias: 'config:pedir-preferencias',
  definirPreferencias: 'config:preferencias',
  definirHoverJanela: 'janela:hover',
  focarChat: 'janela:focar-chat',
  desfocarChat: 'janela:desfocar-chat',
  pedirAtividadeAtiva: 'atividade:pedir-ativa',
  pedirAtividades: 'atividades:pedir',
  // G.13 §9 (docs/G13-PALCO-NO-USO-REAL.md §9): não é soLocal — decidir o
  // plano pela tela vale pela mesa também, como as conversas.
  pedirGatesDoPlano: 'arquiteta:pedir-gates',
  // G.17 §A: o par de pedirGatesDoPlano/decidirPlano para as perguntas
  // comuns — mesmo molde dos dois vizinhos, vale pela mesa também.
  pedirPerguntasAbertas: 'arquiteta:pedir-perguntas',
  responderPergunta: 'arquiteta:responder-pergunta',
  decidirPlano: 'arquiteta:decidir-plano',
  pedirEspelhoTrabalho: 'trabalho:pedir-espelho',
  // G.13 §11 (docs/G13-PALCO-NO-USO-REAL.md §11): idem — vale pela mesa.
  pedirLinhaDoTempo: 'trabalho:pedir-linha-do-tempo',
  // G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.4): idem — vale pela mesa.
  pedirBacklog: 'trabalho:pedir-backlog',
  // G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4): não é soLocal — vale pela mesa também.
  listarProjetos: 'projetos:listar',
  // G.19 (docs/G19-ASSUNTOS.md §2.5): não é soLocal — vale pela mesa também.
  listarAssuntos: 'assuntos:listar',
  abrirAssunto: 'assuntos:abrir',
  fecharAssunto: 'assuntos:fechar',
  criarAssunto: 'assuntos:criar',
  renomearAssunto: 'assuntos:renomear',
  moverAssunto: 'assuntos:mover',
  interromperTrabalho: 'trabalho:interromper',
  recadoTrabalho: 'trabalho:recado',
  pedirDocAtividade: 'atividade:pedir-doc',
  assumirTrabalho: 'trabalho:assumir',
  devolverTrabalho: 'trabalho:devolver',
  observarCabine: 'cabine:observar',
  // soLocal no servidor (precisa de `shell.openExternal`) — implementado
  // aqui só para o tipo `Transporte` ficar completo; a mesa nunca chama isto
  // (mostra "assumir pelo PC" em vez do botão, ver `MiniaturaCabine.tsx`).
  assumirCabine: 'trabalho:assumir-cabine',
  // soLocal no servidor (G.13, docs/G13-PALCO-NO-USO-REAL.md item 9): o
  // servidor recusa pelo `CANAIS_SO_LOCAIS` de `index.ts` — arquivos do PC do
  // Jean nunca atravessam a mesa na web. Implementado aqui só para o tipo
  // `Transporte` ficar completo.
  listarVps: 'vps:listar',
  lerArquivoVps: 'vps:ler',
  // G.13 §8: mesmo motivo — abrir uma aba de documento é ida SSH que só o
  // app local pede. Implementado aqui só para o tipo `Transporte` ficar
  // completo.
  lerDocumentoVps: 'vps:ler-documento',
  // G.13 §8 fase 2: mesmo motivo — baixar para a pasta Downloads do Windows
  // é coisa do PC do Jean. Implementados aqui só para o tipo `Transporte`
  // ficar completo.
  baixarDocumentoVps: 'vps:baixar-documento',
  mostrarDownloadNaPasta: 'vps:mostrar-download',
  // G.13 item 7 (docs/G13-PALCO-NO-USO-REAL.md, Onda 3): não é soLocal — o
  // main não integra estes quatro em CANAIS_SO_LOCAIS (index.ts), então a
  // mesa também troca de conversa, renomeia e agrupa.
  listarConversas: 'conversas:listar',
  abrirConversa: 'conversas:abrir',
  renomearConversa: 'conversas:renomear',
  agruparConversa: 'conversas:agrupar',
  // soLocal no servidor (G.13 §7, docs/G13-PALCO-NO-USO-REAL.md): o terminal
  // embutido nunca fala com a mesa na web — o servidor recusa pelo
  // `CANAIS_SO_LOCAIS` de `index.ts`. Implementado aqui só para o tipo
  // `Transporte` ficar completo.
  abrirTerminal: 'terminal:abrir',
  escreverTerminal: 'terminal:escrever',
  redimensionarTerminal: 'terminal:redimensionar',
  fecharTerminal: 'terminal:fechar',
  consultarTerminais: 'terminal:consultar'
} as const

/** ArrayBuffer não atravessa `JSON.stringify` — vira base64, como o preload já faz com Uint8Array no bridge do Electron. */
function bufferParaBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  let binario = ''
  for (const b of bytes) binario += String.fromCharCode(b)
  return btoa(binario)
}

const RECONEXAO_MS_INICIAL = 500
const RECONEXAO_MS_MAXIMO = 15_000

export type OpcoesTransporteWs = {
  /** Ex.: `ws://127.0.0.1:47822/ws?token=...` — o token já embutido na URL. */
  url: string
}

/**
 * Implementação do transporte por WebSocket (docs/G9-CABINE.md §4 9.5) —
 * fala com `src/main/mesa.ts`. Três coisas que o IPC nunca precisou por ser
 * dentro do mesmo processo:
 *
 * 1. **Fila de envio enquanto desconectado.** A mesa pode reabrir o painel
 *    (ou o Jean pode mandar uma mensagem) no instante entre a queda e a
 *    reconexão — os comandos esperam na fila e saem em ordem assim que o
 *    socket reabre, em vez de se perderem.
 * 2. **Reconexão com backoff exponencial** (500 ms → dobra a cada queda →
 *    teto de 15 s): a VPS ou o PC podem reiniciar sem o Jean estar olhando a
 *    mesa naquele instante; tentar de novo sem descanso só afogaria o
 *    servidor voltando.
 * 3. **O evento sintético `transporte`.** Não existe no IPC (o processo não
 *    desconecta de si mesmo) — é como a faixa do topo da mesa sabe pintar
 *    conectado/desconectado/recusado.
 *
 * `estado-inicial` (o que o servidor manda ao aceitar a conexão, ver
 * `mesa.ts`) é traduzido para os MESMOS eventos que o resto do app já sabe
 * ler (`session-init`, `atividade`, `tool-request`) — nenhum hook
 * (`useVitrine`, `useTrabalho`, `App`) precisa saber que existe um caminho de
 * hidratação diferente do de sempre.
 *
 * Devolve o transporte com um método extra, `fechar`, fora da forma de
 * `Transporte` — não é algo que a UI chama (o WS deveria durar a vida da
 * aba), mas o teste seco (`scripts/testar-transporte.mjs`) precisa encerrar
 * a conexão de propósito sem deixar o processo do Node pendurado, e o
 * `TransporteProvider` chama no cleanup do efeito ao desmontar.
 */
export function criarTransporteWs(opts: OpcoesTransporteWs): Transporte & { fechar: () => void } {
  let ws: WebSocket | null = null
  let fechadoDeProposito = false
  let tentativas = 0
  let timerReconexao: ReturnType<typeof setTimeout> | null = null
  const fila: Array<{ canal: string; payload?: unknown }> = []
  const ouvintes = new Set<(evt: MikoshiEvent) => void>()

  function emitirLocal(evt: MikoshiEvent): void {
    for (const cb of ouvintes) cb(evt)
  }

  function enviarBruto(canal: string, payload?: unknown): void {
    ws!.send(JSON.stringify({ tipo: 'comando', canal, payload }))
  }

  function esvaziarFila(): void {
    while (fila.length > 0) {
      const cmd = fila.shift()!
      enviarBruto(cmd.canal, cmd.payload)
    }
  }

  function agendarReconexao(): void {
    if (fechadoDeProposito || timerReconexao) return
    const espera = Math.min(RECONEXAO_MS_INICIAL * 2 ** tentativas, RECONEXAO_MS_MAXIMO)
    tentativas++
    timerReconexao = setTimeout(() => {
      timerReconexao = null
      conectar()
    }, espera)
  }

  function conectar(): void {
    if (fechadoDeProposito) return
    const socket = new WebSocket(opts.url)
    ws = socket

    socket.addEventListener('open', () => {
      tentativas = 0
      emitirLocal({ kind: 'transporte', estado: 'conectado' })
      esvaziarFila()
    })

    socket.addEventListener('message', (ev) => {
      let msg: Record<string, unknown>
      try {
        msg = JSON.parse(String(ev.data))
      } catch {
        return // mensagem malformada não derruba a conexão
      }
      if (msg.tipo === 'evento') {
        emitirLocal(msg.evento as MikoshiEvent)
      } else if (msg.tipo === 'estado-inicial') {
        if (typeof msg.modelo === 'string') emitirLocal({ kind: 'session-init', model: msg.modelo })
        if ('atividade' in msg)
          emitirLocal({
            kind: 'atividade',
            resumo: msg.atividade as Extract<MikoshiEvent, { kind: 'atividade' }>['resumo']
          })
        if (Array.isArray(msg.atividades))
          emitirLocal({
            kind: 'atividades',
            lista: msg.atividades as Extract<MikoshiEvent, { kind: 'atividades' }>['lista'],
            // G.17 §I: aditivo — ausente em estado-inicial antigo (mesa
            // desatualizada) vira objeto vazio, nunca `undefined` explodindo
            // em algum `Object.entries` do lado da tela.
            mapeadas: (msg.mapeadas as Record<string, number> | undefined) ?? {}
          })
        const pendencias = Array.isArray(msg.pendencias) ? msg.pendencias : []
        for (const request of pendencias) emitirLocal({ kind: 'tool-request', request })
      }
    })

    socket.addEventListener('close', (ev) => {
      ws = null
      if (ev.code === 4401) {
        // Token recusado: reconectar sem um token novo só bateria na mesma
        // porta de novo. Quem decide um token novo é a tela de login da mesa.
        emitirLocal({ kind: 'transporte', estado: 'recusado' })
        return
      }
      emitirLocal({ kind: 'transporte', estado: 'desconectado' })
      agendarReconexao()
    })

    // 'error' sempre vem seguido de 'close' no WebSocket padrão — a
    // reconexão já é tratada lá; aqui só evita um unhandled error no console.
    socket.addEventListener('error', () => {})
  }

  function enviar(canal: string, payload?: unknown): void {
    if (ws && ws.readyState === WebSocket.OPEN) enviarBruto(canal, payload)
    else fila.push({ canal, payload })
  }

  conectar()

  return {
    // G.13 §10 (docs/G13-PALCO-NO-USO-REAL.md §10) + G.20 §3 (docs/G20-
    // AJUSTES-DE-INTERFACE.md §3): mesma forma de payload que o preload
    // manda por IPC — string pura sem anexo nem `respostaA`, `{ texto,
    // anexos?, respostaA? }` com um dos dois (a mesa também vale para
    // "responder": é o Jean clicando na tela, não algo que precise de
    // sidecar/voz local).
    send: (text, anexos, respostaA) => {
      const temAnexos = !!anexos && anexos.length > 0
      if (!temAnexos && !respostaA) {
        enviar(CANAL.send, text)
        return
      }
      enviar(CANAL.send, {
        texto: text,
        ...(temAnexos ? { anexos } : {}),
        ...(respostaA ? { respostaA } : {})
      })
    },
    respondTool: (id, approved) => enviar(CANAL.respondTool, { id, approved }),
    interrupt: () => enviar(CANAL.interrupt),
    // enviarAudio/enviarAudioParcial/enviarAmbiente/responderCapturaPc:
    // soLocal no servidor (a mesa não tem microfone) — implementados para o
    // tipo fechar, mas nunca deveriam ser chamados a partir da UI da mesa.
    enviarAudio: (pcm) => enviar(CANAL.enviarAudio, bufferParaBase64(pcm)),
    enviarAudioParcial: (id, pcm, final, guardaMs) =>
      enviar(CANAL.enviarAudioParcial, { id, pcm: bufferParaBase64(pcm), final, guardaMs }),
    enviarAmbiente: (pcm, duranteFala) =>
      enviar(CANAL.enviarAmbiente, { pcm: bufferParaBase64(pcm), duranteFala }),
    responderCapturaPc: (id, pcm) =>
      enviar(CANAL.responderCapturaPc, { id, pcm: pcm ? bufferParaBase64(pcm) : null }),
    definirMudo: (mudo) => enviar(CANAL.definirMudo, mudo),
    sentencaTocada: (turnoId, sentenca) => enviar(CANAL.sentencaTocada, { turnoId, sentenca }),
    novaConversa: () => enviar(CANAL.novaConversa),
    pedirAutostart: () => enviar(CANAL.pedirAutostart),
    definirAutostart: (ligado) => enviar(CANAL.definirAutostart, ligado),
    pedirContexto: () => enviar(CANAL.pedirContexto),
    definirContexto: (ligado) => enviar(CANAL.definirContexto, ligado),
    pedirPreferencias: () => enviar(CANAL.pedirPreferencias),
    definirPreferencias: (parcial) => enviar(CANAL.definirPreferencias, parcial),
    definirHoverJanela: (hover) => enviar(CANAL.definirHoverJanela, hover),
    focarChat: () => enviar(CANAL.focarChat),
    desfocarChat: () => enviar(CANAL.desfocarChat),
    pedirAtividadeAtiva: () => enviar(CANAL.pedirAtividadeAtiva),
    pedirAtividades: () => enviar(CANAL.pedirAtividades),
    pedirGatesDoPlano: () => enviar(CANAL.pedirGatesDoPlano),
    pedirPerguntasAbertas: () => enviar(CANAL.pedirPerguntasAbertas),
    responderPergunta: (apelido, id, resposta) =>
      enviar(CANAL.responderPergunta, { apelido, id, ...resposta }),
    decidirPlano: (apelido, decisao, texto) =>
      enviar(CANAL.decidirPlano, { apelido, decisao, texto }),
    pedirEspelhoTrabalho: (apelido) => enviar(CANAL.pedirEspelhoTrabalho, apelido),
    pedirLinhaDoTempo: (apelido, slug) =>
      enviar(CANAL.pedirLinhaDoTempo, slug ? { apelido, slug } : apelido),
    pedirBacklog: () => enviar(CANAL.pedirBacklog),
    listarProjetos: () => enviar(CANAL.listarProjetos),
    listarAssuntos: () => enviar(CANAL.listarAssuntos),
    abrirAssunto: (id) => enviar(CANAL.abrirAssunto, id),
    fecharAssunto: (id) => enviar(CANAL.fecharAssunto, id),
    criarAssunto: (categoria, titulo) => enviar(CANAL.criarAssunto, { categoria, titulo }),
    renomearAssunto: (id, titulo) => enviar(CANAL.renomearAssunto, { id, titulo }),
    moverAssunto: (id, categoria) => enviar(CANAL.moverAssunto, { id, categoria }),
    interromperTrabalho: (apelido) => enviar(CANAL.interromperTrabalho, apelido),
    recadoTrabalho: (apelido, texto) => enviar(CANAL.recadoTrabalho, { apelido, texto }),
    pedirDocAtividade: (apelido, tipo) => enviar(CANAL.pedirDocAtividade, { apelido, tipo }),
    assumirTrabalho: (apelido) => enviar(CANAL.assumirTrabalho, apelido),
    devolverTrabalho: (apelido) => enviar(CANAL.devolverTrabalho, apelido),
    observarCabine: (ativo) => enviar(CANAL.observarCabine, ativo),
    assumirCabine: () => enviar(CANAL.assumirCabine),
    listarVps: (caminho) => enviar(CANAL.listarVps, caminho),
    lerArquivoVps: (caminho) => enviar(CANAL.lerArquivoVps, caminho),
    lerDocumentoVps: (caminho) => enviar(CANAL.lerDocumentoVps, caminho),
    baixarDocumentoVps: (caminho) => enviar(CANAL.baixarDocumentoVps, caminho),
    mostrarDownloadNaPasta: (destino) => enviar(CANAL.mostrarDownloadNaPasta, destino),
    listarConversas: () => enviar(CANAL.listarConversas),
    abrirConversa: (sessionId) => enviar(CANAL.abrirConversa, sessionId),
    renomearConversa: (sessionId, titulo) => enviar(CANAL.renomearConversa, { sessionId, titulo }),
    agruparConversa: (sessionId, grupo) => enviar(CANAL.agruparConversa, { sessionId, grupo }),
    // G.13 §12: `opts.assumir` NUNCA chega até o servidor de verdade — o
    // canal é só-local no `mesa.ts` (bytes de terminal do PC do Jean não
    // atravessam a rede) — mas o parâmetro precisa existir aqui só para a
    // forma bater com `MikoshiApi`; a mesa nunca tem `PainelTerminal` para
    // chamar isto com `opts` preenchido de verdade.
    abrirTerminal: (tipo, cols, rows, opts) =>
      enviar(CANAL.abrirTerminal, { tipo, cols, rows, ...(opts ? { assumir: opts.assumir } : {}) }),
    escreverTerminal: (tipo, dados) => enviar(CANAL.escreverTerminal, { tipo, dados }),
    redimensionarTerminal: (tipo, cols, rows) =>
      enviar(CANAL.redimensionarTerminal, { tipo, cols, rows }),
    fecharTerminal: (tipo) => enviar(CANAL.fecharTerminal, { tipo }),
    consultarTerminais: () => enviar(CANAL.consultarTerminais),
    onEvent: (cb) => {
      ouvintes.add(cb)
      return () => ouvintes.delete(cb)
    },
    fechar: () => {
      fechadoDeProposito = true
      if (timerReconexao) clearTimeout(timerReconexao)
      ws?.close()
    }
  }
}
