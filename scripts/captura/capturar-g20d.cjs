// G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4) — captura dedicada do menu
// de comandos (`/arquiteta`) e do bloco ARQUITETA no chat, separada de
// `capturar-g20c.cjs` pelo mesmo motivo de sempre: não disputar o mesmo
// arquivo nem depender do roteiro de outro agente (território deste
// agente: `App.tsx`, `components/MenuDeComandos.tsx`/`comandos.ts`/
// `menuDeComandos.css` — todos novos —, `duble-preload.js` (a cena `g20d`),
// `scripts/captura/**` — porta própria (47895) para não brigar com
// `capturar-g20c.cjs` (47896), `capturar-g20b.cjs` (47898) nem
// `capturar-g19.cjs`/`capturar.cjs` (47899)).
//
// Cena dedicada `?cena=g20d` (`duble-preload.js`): emite `projetos`
// `{ apelidos: ['dkt', 'laboratorio'] }` para o segundo nível do menu ter o
// que listar, e intercepta qualquer `chat:send` começando com `/arquiteta`
// respondendo pelo canal `consulta-arquiteta` — `pensando` na hora,
// `respondeu` 900ms depois com um markdown curto — em vez de deixar a
// Mikoshi (`roteiroResposta`) responder (não é ela quem responde a uma
// consulta).
//
// Fotos:
//  1. g20d-menu-comando — o rascunho é só `/`: o popover no nível comando
//     (nome + descrição de `/arquiteta`), acima do campo.
//  2. g20d-menu-apelido — depois de `/arquiteta `: o popover no nível
//     apelido (dkt, laboratorio).
//  3. g20d-arquiteta-pensando — logo depois de enviar `/arquiteta dkt
//     <pergunta>`: o bloco ARQUITETA "a arquiteta está olhando…" pulsando,
//     abaixo da bolha do Jean.
//  4. g20d-arquiteta-respondido — depois dos 900ms da cena: o mesmo bloco
//     já com a resposta em markdown, o pin `ARQUITETA · dkt` no rodapé, e a
//     barra de ações (copiar/responder/ouvir) visível — mouse em cima do
//     bloco.
//
// Uso:
//   1. npx electron-vite build
//   2. copiar out/renderer/* para uma pasta de preview, injetar
//      <script src="./duble-preload.js"></script> ANTES do <script type=module>
//      do index.html, e servir a pasta em http://127.0.0.1:47895
//   3. node_modules/electron/dist/electron.exe scripts/captura/capturar-g20d.cjs <pasta-de-saida>
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')

// `path.resolve` (achado da G.18): `app.setPath` exige caminho ABSOLUTO.
const saida = path.resolve(process.argv[2] || __dirname)
app.setPath('userData', path.join(saida, 'userData-captura-g20d'))

const dormir = (ms) => new Promise((r) => setTimeout(r, ms))

async function foto(win, nome, rect) {
  const img = await win.webContents.capturePage(rect)
  fs.writeFileSync(path.join(saida, `${nome}.png`), img.toPNG())
  console.log('foto', nome, rect ?? '(completa)')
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
  await dormir(300)
}
async function rectPorTexto(win, texto) {
  return win.webContents.executeJavaScript(
    `(()=>{const t=${JSON.stringify(texto)};const e=[...document.querySelectorAll('button,span,div,p')].find(n=>n.children.length===0&&n.textContent.trim()===t);if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`
  )
}
async function rectPorSeletor(win, seletor) {
  return win.webContents.executeJavaScript(
    `(()=>{const e=document.querySelector(${JSON.stringify(seletor)});if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`
  )
}
// O wrapper (`div.flex.flex-col.items-start.gap-1`) em volta do bloco
// carrega o pin de dia/hora que mora FORA dele (App.tsx) — sem um seletor
// próprio para o wrapper, pega o PAI do que já sabemos achar.
async function rectPaiDoSeletor(win, seletor) {
  return win.webContents.executeJavaScript(
    `(()=>{const e=document.querySelector(${JSON.stringify(seletor)});if(!e||!e.parentElement)return null;const r=e.parentElement.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`
  )
}
async function clicarNoSeletor(win, seletor, rotulo) {
  const r = await rectPorSeletor(win, seletor)
  if (!r) {
    console.log(`[g20d] seletor não achado: ${rotulo ?? seletor}`)
    return false
  }
  await clicar(win, r.x + r.w / 2, r.y + r.h / 2)
  return true
}
async function digitar(win, texto) {
  for (const ch of texto) {
    win.webContents.sendInputEvent({ type: 'char', keyCode: ch })
    await dormir(15)
  }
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
    console.log('[g20d] "abrir a Mikoshi" não achado — a vitrine não abriu')
    return false
  }
  await clicar(win, abrir.x + abrir.w / 2, abrir.y + abrir.h / 2)
  await dormir(1200)
  return true
}

// Um retângulo (DOMRect em CSS px) para `capturePage`, arredondado e com
// uma margem de sobra em volta — `capturePage` exige inteiros.
function retanguloComMargem(r, margem = 16) {
  return {
    x: Math.max(0, Math.round(r.x - margem)),
    y: Math.max(0, Math.round(r.y - margem)),
    width: Math.round(r.w + margem * 2),
    height: Math.round(r.h + margem * 2)
  }
}
// União de dois retângulos — o popover do menu (`position: absolute`,
// FORA do fluxo do wrapper que o contém) precisa de um recorte que cubra
// ELE e o campo, não só um dos dois.
function retanguloUniao(a, b) {
  const x0 = Math.min(a.x, b.x)
  const y0 = Math.min(a.y, b.y)
  const x1 = Math.max(a.x + a.w, b.x + b.w)
  const y1 = Math.max(a.y + a.h, b.y + b.h)
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

app.whenReady().then(async () => {
  const win = await novaJanela('g20d-vazia')
  await win.loadURL('http://127.0.0.1:47895/index.html?cena=g20d')
  await dormir(3500)
  if (!(await abrirPalco(win))) {
    console.log('[g20d] palco não abriu — nenhuma foto')
    app.quit()
    return
  }

  const campo = await rectPorSeletor(win, 'textarea')
  if (!campo) {
    console.log('[g20d] <textarea> não achado — nenhuma foto')
    app.quit()
    return
  }
  await clicar(win, campo.x + 30, campo.y + campo.h / 2)

  // Cena 1: só a barra — nível comando.
  await digitar(win, '/')
  await dormir(200)
  {
    const menu = await rectPorSeletor(win, '.mk-menu-comandos')
    const campoAgora = await rectPorSeletor(win, 'textarea')
    if (menu && campoAgora) {
      await foto(win, 'g20d-menu-comando', retanguloComMargem(retanguloUniao(menu, campoAgora), 14))
    } else {
      console.log('[g20d] menu (nível comando) não achado — sem foto 1')
    }
  }

  // Cena 2: completa o nome do comando — nível apelido.
  await digitar(win, 'arquiteta ')
  await dormir(200)
  {
    const menu = await rectPorSeletor(win, '.mk-menu-comandos')
    const campoAgora = await rectPorSeletor(win, 'textarea')
    if (menu && campoAgora) {
      await foto(win, 'g20d-menu-apelido', retanguloComMargem(retanguloUniao(menu, campoAgora), 14))
    } else {
      console.log('[g20d] menu (nível apelido) não achado — sem foto 2')
    }
  }

  // Escolhe "dkt" clicando no item (prova o clique, não só o teclado) — o
  // menu fecha sozinho (`/arquiteta dkt ` não tem mais o que sugerir).
  const escolheuApelido = await (async () => {
    const item = await rectPorTexto(win, 'dkt')
    if (!item) return false
    await clicar(win, item.x + item.w / 2, item.y + item.h / 2)
    return true
  })()
  if (!escolheuApelido) {
    console.log('[g20d] item "dkt" do menu não achado — completando por teclado')
    await digitar(win, 'dkt ')
  }
  await dormir(150)
  await digitar(win, 'como funciona o cache de sessão?')
  await dormir(150)

  const enviou = await clicarNoSeletor(
    win,
    'button[title="Enviar a mensagem (Enter)"]',
    'chave Enviar'
  )
  if (!enviou) {
    console.log('[g20d] chave Enviar não achada/desabilitada — sem fotos 3/4')
    app.quit()
    return
  }

  // Cena 3: logo depois de enviar — o bloco ARQUITETA em 'pensando'
  // (a cena `g20d` do dublê emite 'respondeu' só 900ms depois).
  await dormir(300)
  {
    const wrapper = await rectPaiDoSeletor(win, '.mk-fala-arquiteta')
    if (wrapper) {
      await foto(win, 'g20d-arquiteta-pensando', retanguloComMargem(wrapper, 14))
    } else {
      console.log('[g20d] .mk-fala-arquiteta (pensando) não achado — sem foto 3')
    }
  }

  // Cena 4: depois dos 900ms — respondida, com o mouse em cima (a barra de
  // ações some/aparece só no hover, mesmo desenho do bloco da Mikoshi).
  await dormir(900)
  {
    const wrapper = await rectPaiDoSeletor(win, '.mk-fala-arquiteta')
    const bloco = await rectPorSeletor(win, '.mk-fala-arquiteta')
    if (wrapper && bloco) {
      await mover(win, bloco.x + bloco.w / 2, bloco.y + bloco.h / 2)
      await dormir(200) // o fade de 120ms da barra de ações.
      await foto(win, 'g20d-arquiteta-respondido', retanguloComMargem(wrapper, 14))
    } else {
      console.log('[g20d] .mk-fala-arquiteta (respondido) não achado — sem foto 4')
    }
  }

  app.quit()
})
