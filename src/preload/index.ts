import { clipboard, contextBridge, ipcRenderer } from 'electron'
import type { MikoshiApi, MikoshiEvent } from '../shared/types'

const mikoshi: MikoshiApi = {
  // G.13 §10 (docs/G13-PALCO-NO-USO-REAL.md §10) + G.20 §3 (docs/G20-AJUSTES-
  // DE-INTERFACE.md §3): sem anexo nem `respostaA`, manda a string pura de
  // sempre — só vira `{ texto, anexos?, respostaA? }` quando há um dos dois,
  // para não mudar a forma do payload no caminho simples (compatibilidade
  // com o arnês de testes, que já manda string).
  send: (text, anexos, respostaA) => {
    const temAnexos = !!anexos && anexos.length > 0
    if (!temAnexos && !respostaA) {
      ipcRenderer.send('chat:send', text)
      return
    }
    ipcRenderer.send('chat:send', {
      texto: text,
      ...(temAnexos ? { anexos } : {}),
      ...(respostaA ? { respostaA } : {})
    })
  },
  respondTool: (id, approved) => {
    ipcRenderer.send('chat:tool-response', { id, approved })
  },
  interrupt: () => {
    ipcRenderer.send('chat:interrupt')
  },
  enviarAudio: (pcm) => {
    // Uint8Array atravessa o bridge; ArrayBuffer cru não.
    ipcRenderer.send('voz:audio', new Uint8Array(pcm))
  },
  enviarAudioParcial: (id, pcm, final, guardaMs, ambiente) => {
    ipcRenderer.send('voz:audio-parcial', {
      id,
      pcm: new Uint8Array(pcm),
      final,
      guardaMs,
      ambiente
    })
  },
  enviarAmbiente: (pcm, duranteFala, id, guardaMs) => {
    ipcRenderer.send('voz:ambiente', { pcm: new Uint8Array(pcm), duranteFala, id, guardaMs })
  },
  // G.10.7: único `invoke` do preload (ver o comentário do tipo em
  // types.ts) — o main usa `ipcMain.handle`, não o `despacho`/`ipcMain.on`
  // genérico que trata todo o resto (main/index.ts).
  perguntarFimDeTurno: (pcm) => ipcRenderer.invoke('voz:fim-de-turno', new Uint8Array(pcm)),
  // G.10.10: sem resposta — dispara e segue, como enviarAmbiente/enviarAudio.
  pedirBackchannel: () => {
    ipcRenderer.send('voz:backchannel')
  },
  // G.14 §7 — escuta depois do reload: sem resposta direta — a resposta
  // chega pelo mesmo 'voz-status' de sempre, via onEvent.
  pedirVozStatus: () => {
    ipcRenderer.send('voz:pedir-status')
  },
  // G.20 §3: "ouvir" — lê a fala inteira em voz alta. Só-local, como o
  // microfone (CANAIS_SO_LOCAIS em index.ts).
  lerEmVozAlta: (id, texto) => {
    ipcRenderer.send('voz:ler', { id, texto })
  },
  pararLeitura: () => {
    ipcRenderer.send('voz:parar-leitura')
  },
  // G.13 §7 fase B: fallback de área de transferência — só o terminal
  // embutido chama, quando `navigator.clipboard` falhou primeiro.
  lerAreaDeTransferencia: () => clipboard.readText(),
  escreverAreaDeTransferencia: (texto) => {
    clipboard.writeText(texto)
  },
  responderCapturaPc: (id, pcm) => {
    ipcRenderer.send('voz:pc-capturado', { id, pcm: pcm ? new Uint8Array(pcm) : null })
  },
  definirMudo: (mudo) => {
    ipcRenderer.send('voz:mudo', mudo)
  },
  sentencaTocada: (turnoId, sentenca) => {
    ipcRenderer.send('voz:sentenca-tocada', { turnoId, sentenca })
  },
  novaConversa: () => {
    ipcRenderer.send('chat:nova-conversa')
  },
  pedirAutostart: () => {
    ipcRenderer.send('config:pedir-autostart')
  },
  definirAutostart: (ligado) => {
    ipcRenderer.send('config:autostart', ligado)
  },
  pedirContexto: () => {
    ipcRenderer.send('config:pedir-contexto')
  },
  definirContexto: (ligado) => {
    ipcRenderer.send('config:contexto', ligado)
  },
  pedirPreferencias: () => {
    ipcRenderer.send('config:pedir-preferencias')
  },
  definirPreferencias: (parcial) => {
    ipcRenderer.send('config:preferencias', parcial)
  },
  definirHoverJanela: (hover) => {
    ipcRenderer.send('janela:hover', hover)
  },
  focarChat: () => {
    ipcRenderer.send('janela:focar-chat')
  },
  desfocarChat: () => {
    ipcRenderer.send('janela:desfocar-chat')
  },
  pedirAtividadeAtiva: () => {
    ipcRenderer.send('atividade:pedir-ativa')
  },
  pedirAtividades: () => {
    ipcRenderer.send('atividades:pedir')
  },
  pedirGatesDoPlano: () => {
    ipcRenderer.send('arquiteta:pedir-gates')
  },
  // G.17 §A: o par de pedirGatesDoPlano/decidirPlano para as perguntas
  // comuns — mesmo molde dos dois vizinhos.
  pedirPerguntasAbertas: () => {
    ipcRenderer.send('arquiteta:pedir-perguntas')
  },
  responderPergunta: (apelido, id, resposta) => {
    ipcRenderer.send('arquiteta:responder-pergunta', { apelido, id, ...resposta })
  },
  decidirPlano: (apelido, decisao, texto) => {
    ipcRenderer.send('arquiteta:decidir-plano', { apelido, decisao, texto })
  },
  pedirEspelhoTrabalho: (apelido) => {
    ipcRenderer.send('trabalho:pedir-espelho', apelido)
  },
  pedirLinhaDoTempo: (apelido, slug) => {
    ipcRenderer.send('trabalho:pedir-linha-do-tempo', slug ? { apelido, slug } : apelido)
  },
  pedirBacklog: () => {
    ipcRenderer.send('trabalho:pedir-backlog')
  },
  // G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4): os apelidos registrados,
  // para o segundo nível do menu de `/` (vem via 'projetos').
  listarProjetos: () => {
    ipcRenderer.send('projetos:listar')
  },
  // G.19 (docs/G19-ASSUNTOS.md §2.5): os seis canais da barra ASSUNTOS.
  listarAssuntos: () => {
    ipcRenderer.send('assuntos:listar')
  },
  abrirAssunto: (id) => {
    ipcRenderer.send('assuntos:abrir', id)
  },
  fecharAssunto: (id) => {
    ipcRenderer.send('assuntos:fechar', id)
  },
  criarAssunto: (categoria, titulo) => {
    ipcRenderer.send('assuntos:criar', { categoria, titulo })
  },
  renomearAssunto: (id, titulo) => {
    ipcRenderer.send('assuntos:renomear', { id, titulo })
  },
  moverAssunto: (id, categoria) => {
    ipcRenderer.send('assuntos:mover', { id, categoria })
  },
  interromperTrabalho: (apelido) => {
    ipcRenderer.send('trabalho:interromper', apelido)
  },
  recadoTrabalho: (apelido, texto) => {
    ipcRenderer.send('trabalho:recado', { apelido, texto })
  },
  pedirDocAtividade: (apelido, tipo) => {
    ipcRenderer.send('atividade:pedir-doc', { apelido, tipo })
  },
  assumirTrabalho: (apelido) => {
    ipcRenderer.send('trabalho:assumir', apelido)
  },
  devolverTrabalho: (apelido) => {
    ipcRenderer.send('trabalho:devolver', apelido)
  },
  observarCabine: (ativo) => {
    ipcRenderer.send('cabine:observar', ativo)
  },
  assumirCabine: () => {
    ipcRenderer.send('trabalho:assumir-cabine')
  },
  listarVps: (caminho) => {
    ipcRenderer.send('vps:listar', caminho)
  },
  lerArquivoVps: (caminho) => {
    ipcRenderer.send('vps:ler', caminho)
  },
  lerDocumentoVps: (caminho) => {
    ipcRenderer.send('vps:ler-documento', caminho)
  },
  baixarDocumentoVps: (caminho) => {
    ipcRenderer.send('vps:baixar-documento', caminho)
  },
  mostrarDownloadNaPasta: (destino) => {
    ipcRenderer.send('vps:mostrar-download', destino)
  },
  listarConversas: () => {
    ipcRenderer.send('conversas:listar')
  },
  abrirConversa: (sessionId) => {
    ipcRenderer.send('conversas:abrir', sessionId)
  },
  renomearConversa: (sessionId, titulo) => {
    ipcRenderer.send('conversas:renomear', { sessionId, titulo })
  },
  agruparConversa: (sessionId, grupo) => {
    ipcRenderer.send('conversas:agrupar', { sessionId, grupo })
  },
  abrirTerminal: (tipo, cols, rows, opts) => {
    ipcRenderer.send('terminal:abrir', { tipo, cols, rows, ...(opts ? { assumir: opts.assumir } : {}) })
  },
  escreverTerminal: (tipo, dados) => {
    ipcRenderer.send('terminal:escrever', { tipo, dados })
  },
  redimensionarTerminal: (tipo, cols, rows) => {
    ipcRenderer.send('terminal:redimensionar', { tipo, cols, rows })
  },
  fecharTerminal: (tipo) => {
    ipcRenderer.send('terminal:fechar', { tipo })
  },
  consultarTerminais: () => {
    ipcRenderer.send('terminal:consultar')
  },
  onEvent: (cb) => {
    const listener = (_: unknown, evt: MikoshiEvent): void => cb(evt)
    ipcRenderer.on('mikoshi:event', listener)
    return () => {
      ipcRenderer.removeListener('mikoshi:event', listener)
    }
  }
}

contextBridge.exposeInMainWorld('mikoshi', mikoshi)
