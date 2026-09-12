// G.19 (docs/G19-ASSUNTOS.md) — captura dedicada da barra ASSUNTOS e da
// subseção nova da aba CONFIGURAÇÃO, separada de `capturar.cjs`/
// `capturar-g18.cjs` pelo mesmo motivo de sempre: não disputar o mesmo
// arquivo nem depender do roteiro de outro agente (G19-ASSUNTOS.md §4,
// "passada final" — território deste agente: `ilha/Configuracao.tsx`,
// `DESIGN.md`, `scripts/captura/**`).
//
// Cenas (uma janela só, `cena=vazia` — sem atividade viva, card limpo; os
// dados de ASSUNTOS do dublê não dependem de `cena`, ver `duble-preload.js`):
//  1. assuntos-expandida — a barra com as 3 categorias, foco em "Melhorar
//     meu currículo" (LED ciano cheio) — e o pin do foco no cabeçalho do
//     card, ao lado do wordmark.
//  2. assuntos-recolhida — o trilho de 36px.
//  3. assuntos-menu — o menu ⋯ aberto no assunto em foco.
//  4. dock-configuracao-assuntos — a aba CONFIGURAÇÃO da dock do chat,
//     rolada até a subseção ASSUNTOS (os três campos numéricos novos).
//
// Uso:
//   1. npx electron-vite build
//   2. copiar out/renderer/* para uma pasta de preview, injetar
//      <script src="./duble-preload.js"></script> ANTES do <script type=module>
//      do index.html, e servir a pasta em http://127.0.0.1:47899
//   3. node_modules/electron/dist/electron.exe scripts/captura/capturar-g19.cjs <pasta-de-saida>
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')

// `path.resolve` (achado da G.18): `app.setPath` exige caminho ABSOLUTO —
// um `<pasta-de-saida>` relativo (ex.: `captura-out`) derruba o app antes
// de `whenReady`.
const saida = path.resolve(process.argv[2] || __dirname)
app.setPath('userData', path.join(saida, 'userData-captura-g19'))

const dormir = (ms) => new Promise((r) => setTimeout(r, ms))

async function foto(win, nome) {
  const img = await win.webContents.capturePage()
  fs.writeFileSync(path.join(saida, `${nome}.png`), img.toPNG())
  console.log('foto', nome)
}
async function mover(win, x, y) {
  win.webContents.sendInputEvent({ type: 'mouseMove', x, y })
  await dormir(80)
}
async function clicar(win, x, y) {
  await mover(win, x, y)
  win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
  await dormir(40)
  win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
  await dormir(500)
}
async function rectPorTexto(win, texto) {
  return win.webContents.executeJavaScript(
    `(()=>{const t=${JSON.stringify(texto)};const e=[...document.querySelectorAll('button,span,div,p')].find(n=>n.children.length===0&&n.textContent.trim()===t);if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`
  )
}
async function rectPorTitle(win, title) {
  return win.webContents.executeJavaScript(
    `(()=>{const e=document.querySelector('[title=' + JSON.stringify(${JSON.stringify(title)}) + ']');if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`
  )
}
// `rectPorTitle` escolhe o PRIMEIRO elemento com aquele `title` no DOM —
// insuficiente aqui porque `title="recolher"` também existe na Dock de
// Atividade (`DockLateral.tsx`, coluna esquerda do palco, DOM-anterior à
// barra ASSUNTOS) e `title="opções"` também existe no menu de
// `ListaDeConversas` (App.tsx). `rectPorSeletor` escopa por um seletor CSS
// completo em vez de só o atributo — usado sempre que houver ambiguidade.
async function rectPorSeletor(win, seletor) {
  return win.webContents.executeJavaScript(
    `(()=>{const e=document.querySelector(${JSON.stringify(seletor)});if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`
  )
}
async function clicarNoSeletor(win, seletor, rotulo) {
  const r = await rectPorSeletor(win, seletor)
  if (!r) {
    console.log(`[g19] seletor não achado: ${rotulo ?? seletor}`)
    return false
  }
  await clicar(win, r.x + r.w / 2, r.y + r.h / 2)
  return true
}
async function clicarNoTitle(win, title, rotulo) {
  const r = await rectPorTitle(win, title)
  if (!r) {
    console.log(`[g19] title não achado: ${rotulo ?? title}`)
    return false
  }
  await clicar(win, r.x + r.w / 2, r.y + r.h / 2)
  return true
}

async function novaJanela(partition) {
  const win = new BrowserWindow({
    width: 1920,
    height: 1080,
    show: false,
    frame: false,
    webPreferences: { offscreen: true, backgroundThrottling: false, partition }
  })
  win.webContents.setFrameRate(30)
  win.webContents.on('console-message', (e) => {
    const nivel = e.level ?? e
    if (nivel === 'error' || nivel === 3)
      console.log('[renderer:erro]', (e.message ?? '').slice(0, 300))
  })
  win.webContents.on('render-process-gone', (_e, d) => console.log('[renderer:caiu]', d.reason))
  return win
}

async function abrirPalco(win) {
  await mover(win, 960, 5)
  await mover(win, 960, 1)
  await dormir(900)
  const abrir = await rectPorTexto(win, 'abrir a Mikoshi')
  if (!abrir) {
    console.log('[g19] "abrir a Mikoshi" não achado — a vitrine não abriu')
    return false
  }
  await clicar(win, abrir.x + abrir.w / 2, abrir.y + abrir.h / 2)
  await dormir(1200)
  return true
}

app.whenReady().then(async () => {
  const win = await novaJanela('g19-vazia')
  await win.loadURL('http://127.0.0.1:47899/index.html?cena=vazia')
  await dormir(3500)
  if (!(await abrirPalco(win))) {
    console.log('[g19] palco não abriu — nenhuma foto')
    app.quit()
    return
  }
  // `listarAssuntos()` sai no mount do App — dá uma folga para o evento
  // `assuntos` sintético chegar antes da primeira foto.
  await dormir(400)

  // Cena 1: a barra expandida, 3 categorias, foco em "Melhorar meu
  // currículo" (o LED ciano cheio da primeira linha de PESSOAL) — e o pin
  // do foco na faixa "ao vivo" do cabeçalho, ao lado do wordmark.
  await foto(win, 'assuntos-expandida')

  // Cena 2: recolhida — o botão do cabeçalho da barra tem `title="recolher"`,
  // mas NÃO é o único da janela (a Dock de Atividade, coluna esquerda do
  // palco, tem outro igual e vem antes no DOM) — escopado por `.mk-assuntos`.
  if (
    await clicarNoSeletor(
      win,
      '.mk-assuntos button[title="recolher"]',
      'chave recolher da barra ASSUNTOS'
    )
  ) {
    await dormir(400)
    await foto(win, 'assuntos-recolhida')

    // Volta a expandir para as cenas seguintes — o trilho recolhido é
    // `.mk-assuntos-trilho` (title="assuntos", também não-único: a Dock de
    // Atividade não usa esse title, mas por consistência escopa igual).
    if (await clicarNoSeletor(win, '.mk-assuntos-trilho', 'trilho da barra ASSUNTOS')) {
      await dormir(400)
    }
  } else {
    console.log('[g19] não recolheu — pulando a expansão de novo')
  }

  // Cena 3: o menu ⋯ do assunto em foco — o primeiro botão `title="opções"`
  // DENTRO de `.mk-assuntos-item` é o da linha mais recente de PESSOAL
  // (ordenada por `tocadoEm` desc, BarraAssuntos.tsx), "Melhorar meu
  // currículo" no dublê — escopado porque `ListaDeConversas` (App.tsx) usa o
  // mesmo `title="opções"` no menu de conversa.
  if (
    await clicarNoSeletor(
      win,
      '.mk-assuntos-item button[title="opções"]',
      'menu ⋯ do assunto em foco'
    )
  ) {
    await dormir(400)
    await foto(win, 'assuntos-menu')

    // Fecha o menu (clicar de novo no mesmo botão alterna) antes da cena 4,
    // para o popup não sobrar por cima da dock.
    await clicarNoSeletor(
      win,
      '.mk-assuntos-item button[title="opções"]',
      'menu ⋯ do assunto em foco (fechar)'
    )
    await dormir(300)
  } else {
    console.log('[g19] menu ⋯ não achado — sem foto 3')
  }

  // Cena 4: a aba CONFIGURAÇÃO da dock do chat, rolada até a subseção
  // ASSUNTOS (§3.3) — mesmo caminho de `capturar.cjs` (ícone `title="configuração"`
  // no cabeçalho do chat).
  if (await clicarNoTitle(win, 'configuração', 'ícone configuração da dock do chat')) {
    await dormir(500) // pedirPreferencias() responde por evento — dá tempo de chegar
    await win.webContents.executeJavaScript(
      `(() => { const c = document.querySelector('.mk-dock-lateral-corpo'); if (c) c.scrollTop = c.scrollHeight })()`
    )
    await dormir(200)
    await foto(win, 'dock-configuracao-assuntos')
  } else {
    console.log('[g19] ícone configuração não achado — sem foto 4')
  }

  app.quit()
})
