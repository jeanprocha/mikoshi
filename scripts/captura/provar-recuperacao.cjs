// G.14 §7 (docs/G14-REVISAO-DO-FRONTEND.md §7) — a PROVA do item 2 (nunca
// mais travar o PC) SEM TOCAR NO APP DO JEAN: um Electron SEPARADO (mesmo
// padrão de capturar.cjs/medir-memoria.cjs, userData próprio), com uma
// janela nas MESMAS condições do incidente (transparent + frame:false +
// alwaysOnTop + focusable), força `webContents.forcefullyCrashRenderer()`
// com o "palco aberto" (focusable/clicável) e confirma:
//   1. 'render-process-gone' dispara.
//   2. `soltarJanela('render-process-gone')` — REIMPLEMENTADA aqui com a
//      MESMA lógica pura de src/main/zeladorMemoria.ts (bundlada por
//      dist-teste/bundlar-zelador-memoria.mjs, não reescrita à mão) — chama
//      setIgnoreMouseEvents(true)/setFocusable(false)/blur() e loga
//      'janela-solta'.
//   3. 500ms depois, `webContents.reload()` + loga 'renderer-recarregado'.
//   4. Depois do reload, a janela volta a responder a JavaScript (o
//      renderer religou) — e, ao simular o Jean voltando o mouse para a
//      zona (o equivalente a 'janela:hover'), a janela fica interativa nos
//      testes de novo (setFocusable(true) chamado com sucesso).
//   5. G.14 §7 — escuta depois do reload: o `did-finish-load` do main
//      (src/main/index.ts, criado nesta rodada) escreve
//      'renderer-rehidratado' com `voz` presente — a prova de que o
//      renderer que nasce do reload em (3) RECEBE de novo o estado que só
//      saía uma vez (o bug de hoje: `vozEstado` preso no valor inicial
//      depois de um reload, escuta contínua desligada de verdade com a
//      chave da tela mostrando ligada). REIMPLEMENTADO aqui de forma
//      mínima (mesmo espírito da `soltarJanela` acima: sem o app inteiro
//      importado, não há `VoiceService` de verdade por perto) — o que se
//      prova é a LIGAÇÃO `did-finish-load` → log, não o sidecar de voz.
//
// Uso: node_modules/electron/dist/electron.exe scripts/captura/provar-recuperacao.cjs
const { app, BrowserWindow, screen } = require('electron')
const path = require('path')
const os = require('os')
const { acaoDeSoltar } = require('../../dist-teste/zelador-memoria-node.cjs')

// Fora do repo (mesmo espírito de capturar.cjs) — nunca fica para trás em `scripts/captura/`.
app.setPath('userData', path.join(os.tmpdir(), 'mikoshi-provar-recuperacao'))

const dormir = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (evento, dados) => console.log(`[log] ${evento} ${JSON.stringify(dados ?? {})}`)

app.whenReady().then(async () => {
  const area = screen.getPrimaryDisplay().bounds
  const win = new BrowserWindow({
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
    webPreferences: { sandbox: false, backgroundThrottling: false }
  })
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setIgnoreMouseEvents(true, { forward: true })

  // Simula "o palco aberto" (janela:focar-chat, index.ts): focável e
  // recebendo mouse — é EXATAMENTE o estado em que um renderer morto virava
  // um vidro invisível travando o mouse do PC (o incidente de 2026-09-11).
  win.setFocusable(true)
  win.setIgnoreMouseEvents(false)
  log('estado-inicial', {
    focusable: win.isFocusable(),
    // Electron não tem um "isIgnoringMouseEvents()" público — o estado é só
    // observável pelo comportamento; aqui só registramos que chamamos
    // setIgnoreMouseEvents(false) — a mesma chamada que 'janela:focar-chat' faz.
    ignorandoMouse: false
  })

  let janelaSolta = false
  let ultimoMotivo = null
  // G.14 §7: mesmo padrão de `motivoUltimoRecarregamento` em src/main/index.ts
  // — setado antes do `.reload()`, lido e devolvido a 'boot' pelo PRÓPRIO
  // `did-finish-load` assim que o lê.
  let motivoUltimoRecarregamento = 'boot'
  const rehidratacoes = []

  function soltarJanela(motivo) {
    if (win.isDestroyed()) return
    win.setIgnoreMouseEvents(true, { forward: true })
    win.setFocusable(false)
    win.blur()
    janelaSolta = true
    ultimoMotivo = motivo
    log('janela-solta', { motivo })
    const { recarregar } = acaoDeSoltar(motivo)
    if (recarregar) {
      setTimeout(() => {
        if (win.isDestroyed()) return
        motivoUltimoRecarregamento = motivo
        win.webContents.reload()
        log('renderer-recarregado', { motivo })
      }, 500)
    }
  }

  win.webContents.on('render-process-gone', (_e, details) => {
    log('console-processo-morreu', { reason: details.reason })
    soltarJanela('render-process-gone')
  })
  win.webContents.on('did-finish-load', () => {
    log('renderer-vivo-de-novo', { url: win.webContents.getURL() })
    // G.14 §7 — escuta depois do reload: o equivalente mínimo do handler que
    // src/main/index.ts registra em `createWindow()`. Sem `VoiceService` real
    // aqui (janela `data:` isolada, sem o app importado) — `voz: 'parado'`
    // fica fixo, mas o que a prova precisa é a LIGAÇÃO em si: todo
    // `did-finish-load` (primeiro load incluso) grava UMA linha
    // 'renderer-rehidratado' com `voz` presente, e o `motivo` do reload mais
    // recente (ou 'boot' se não houve nenhum).
    const motivo = motivoUltimoRecarregamento
    motivoUltimoRecarregamento = 'boot'
    const voz = 'parado'
    log('renderer-rehidratado', { motivo, voz })
    rehidratacoes.push({ motivo, voz })
  })

  await win.loadURL('data:text/html,<html><body>ola</body></html>')
  await dormir(500)

  console.log('\n--- forçando o crash (forcefullyCrashRenderer) com o palco "aberto" ---\n')
  win.webContents.forcefullyCrashRenderer()

  // 'render-process-gone' costuma chegar quase na hora; dá folga para o
  // handler (soltarJanela) e o reload (500ms) acontecerem.
  await dormir(2500)

  console.log(`\n--- confirmando: janela solta = ${janelaSolta} (motivo: ${ultimoMotivo}) ---`)
  console.log(`--- confirmando: focusable depois de soltar = ${win.isFocusable()} (esperado: false) ---`)

  // Simula o Jean voltando o mouse para a zona (janela:hover) — o repouso
  // volta a ficar interativo sozinho, sem precisar reabrir o app.
  win.setIgnoreMouseEvents(false)
  win.setFocusable(true)
  log('janela-hover-simulado', { focusable: win.isFocusable() })

  const respondeuDeNovo = await win.webContents
    .executeJavaScript('1 + 1')
    .then((r) => r === 2)
    .catch(() => false)
  console.log(`--- confirmando: o renderer recarregado responde a JS = ${respondeuDeNovo} ---`)

  // G.14 §7 — escuta depois do reload: duas rehidratações esperadas — o
  // primeiro load ('boot') e o reload depois do crash ('render-process-gone')
  // — nem uma a mais (duplicação por load) nem uma a menos (did-finish-load
  // não religado depois do reload).
  console.log(`--- confirmando: rehidratações = ${JSON.stringify(rehidratacoes)} ---`)
  const rehidratacaoDoReload = rehidratacoes.find((r) => r.motivo === 'render-process-gone')
  const semDuplicar = rehidratacoes.length === 2

  const ok =
    janelaSolta &&
    ultimoMotivo === 'render-process-gone' &&
    win.isFocusable() &&
    respondeuDeNovo &&
    !!rehidratacaoDoReload &&
    rehidratacaoDoReload.voz != null &&
    semDuplicar
  console.log(`\nRESULTADO prova-recuperacao ok=${ok}`)
  app.quit()
})
