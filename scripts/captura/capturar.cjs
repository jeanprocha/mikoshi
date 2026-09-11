// Captura a ilha em 1920×1080 num Electron SEPARADO (userData próprio, sem
// bandeja, sem sidecar, sem IPC) — nunca o app que o Jean está usando. É o
// que permitiu inspecionar a repaginada G.11 sem `npm run dev` (2026-09-10):
// o bundle real (`out/renderer`) servido por HTTP com `duble-preload.js` no
// lugar do `window.mikoshi`, tocando um roteiro de eventos sintéticos.
//
// Uso (ver docs/G11-LINHA-DE-PASSOS.md §5):
//   1. npx electron-vite build
//   2. copiar out/renderer/* para uma pasta de preview, injetar
//      <script src="./duble-preload.js"></script> ANTES do <script type=module>
//      do index.html, e servir a pasta: python -m http.server 47899 --bind 127.0.0.1
//   3. node_modules/electron/dist/electron.exe scripts/captura/capturar.cjs <trabalho|vazia> <pasta-de-saida>
// Gera: <cena>-repouso/-vitrine/-palco/-palco-hover-permitir/-palco-permitido/-palco-campo-foco.png
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')

const cena = process.argv[2] || 'trabalho'
const saida = process.argv[3] || __dirname
app.setPath('userData', path.join(saida, 'userData-captura'))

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

async function rect(win, seletor) {
  return win.webContents.executeJavaScript(
    `(()=>{const e=document.querySelector(${JSON.stringify(seletor)});if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`
  )
}
async function rectPorTitle(win, title) {
  return win.webContents.executeJavaScript(
    `(()=>{const e=document.querySelector('[title=' + JSON.stringify(${JSON.stringify(title)}) + ']');if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`
  )
}
async function rectPorTexto(win, texto) {
  return win.webContents.executeJavaScript(
    `(()=>{const t=${JSON.stringify(texto)};const e=[...document.querySelectorAll('button,span,div,p')].find(n=>n.children.length===0&&n.textContent.trim()===t);if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`
  )
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1920,
    height: 1080,
    show: false,
    frame: false,
    webPreferences: { offscreen: true, backgroundThrottling: false }
  })
  win.webContents.setFrameRate(30)
  // Erro no renderer derruba a árvore React inteira sem aviso na foto — imprime.
  win.webContents.on('console-message', (e) => {
    const nivel = e.level ?? e
    if (nivel === 'error' || nivel === 3) console.log('[renderer:erro]', (e.message ?? '').slice(0, 300))
  })
  win.webContents.on('render-process-gone', (_e, d) => console.log('[renderer:caiu]', d.reason))
  await win.loadURL(`http://127.0.0.1:47899/index.html?cena=${cena}`)
  await dormir(3500) // o roteiro do stub termina em ~2s
  await foto(win, `${cena}-repouso`)

  // Hover no fio: a zona é 320×2 no topo central.
  await mover(win, 960, 5)
  await mover(win, 960, 1)
  await dormir(900)
  await foto(win, `${cena}-vitrine`)

  const abrir = await rectPorTexto(win, 'abrir a Mikoshi')
  console.log('abrir', abrir)
  if (abrir) {
    await clicar(win, abrir.x + abrir.w / 2, abrir.y + abrir.h / 2)
    await dormir(1200)
    await foto(win, `${cena}-palco`)

    // O card de atividades (G.13 §6, docs/G13-PALCO-NO-USO-REAL.md §6):
    // recolhido é o padrão (a lista, sem seleção); clicar na linha do
    // 'laboratorio' expande a fileira DELA e faz a esquerda (cabine +
    // Espelho) aparecer — só existe com seleção agora.
    await foto(win, `${cena}-atividades`)
    const linhaLaboratorio = await rectPorTexto(win, 'laboratorio')
    console.log('atividades:laboratorio', linhaLaboratorio)
    if (linhaLaboratorio) {
      await clicar(
        win,
        linhaLaboratorio.x + linhaLaboratorio.w / 2,
        linhaLaboratorio.y + linhaLaboratorio.h / 2
      )
      await dormir(400)
      await foto(win, `${cena}-atividade-selecionada`)
    }

    // G.13 §8 (docs/G13-PALCO-NO-USO-REAL.md §8): DOCUMENTO virou lista (na
    // coluna esquerda, dentro do Espelho) e clicar num arquivo abre uma aba
    // do card MIKOSHI — a lista fica de pé na esquerda o tempo todo (só a
    // coluna do chat troca), então dá para clicar em cada arquivo em
    // sequência sem voltar à lista entre um e outro. `duble-preload.js`
    // responde `/home/jean/atividades/<slug>` com SPEC/PLAN e mais um de
    // cada tipo rico (pdf/docx/imagem/svg), servidos de `./fixtures/`
    // (arquivos DE VERDADE, não texto inventado).
    if (linhaLaboratorio) {
      const abaDocumento = await rectPorTexto(win, 'DOCUMENTO')
      console.log('espelho:documento', abaDocumento)
      if (abaDocumento) {
        await clicar(win, abaDocumento.x + abaDocumento.w / 2, abaDocumento.y + abaDocumento.h / 2)
        await dormir(500)
        await foto(win, `${cena}-documento-lista`)

        const abrirArquivoDaLista = async (nomeArquivo, sufixoCena, esperaMs) => {
          const linha = await rectPorTexto(win, nomeArquivo)
          console.log('documento:arquivo', nomeArquivo, linha)
          if (!linha) return
          await clicar(win, linha.x + linha.w / 2, linha.y + linha.h / 2)
          await dormir(esperaMs)
          await foto(win, `${cena}-documento-${sufixoCena}`)
        }

        await abrirArquivoDaLista('SPEC.md', 'md', 500)
        // pdf.js (worker + primeira página) e mammoth+DOMPurify (docx) são
        // `React.lazy` — a primeira abertura de cada tipo espera o chunk
        // carregar, por isso a folga maior nestas duas.
        await abrirArquivoDaLista('relatorio.pdf', 'pdf', 2000)
        await abrirArquivoDaLista('proposta.docx', 'docx', 2000)
        await abrirArquivoDaLista('captura.png', 'imagem', 600)
        await abrirArquivoDaLista('diagrama.svg', 'svg', 600)

        // Volta para a conversa (clicar na aba dela, já aberta desde o
        // boot) — sem isto o campo de texto do rodapé (step de baixo)
        // continuaria escondido atrás da última aba de documento.
        const abaConversa = await rectPorTexto(win, 'Coluna zerada no pedido da DKT')
        if (abaConversa) {
          await clicar(win, abaConversa.x + abaConversa.w / 2, abaConversa.y + abaConversa.h / 2)
          await dormir(300)
        }
      }
    }

    const permitir = await rectPorTexto(win, 'PERMITIR')
    console.log('permitir', permitir)
    if (permitir) {
      await mover(win, permitir.x + permitir.w / 2, permitir.y + permitir.h / 2)
      await dormir(200)
      await foto(win, `${cena}-palco-hover-permitir`)
      await clicar(win, permitir.x + permitir.w / 2, permitir.y + permitir.h / 2)
      await dormir(600)
      await foto(win, `${cena}-palco-permitido`)
    }

    // A dock lateral do card do chat (o pedido do Jean): três ícones no
    // cabeçalho — conversas/avisos/o agora — cada um abrindo a mesma dock à
    // direita, por dentro do card. Clica pelos `title` exatos que App.tsx
    // desenha ("conversas"/"avisos"/"o agora"); uma foto por aba, e uma
    // última depois de clicar de novo no ícone já ativo (recolhe).
    const iconeConversas = await rectPorTitle(win, 'conversas')
    console.log('dock:conversas', iconeConversas)
    if (iconeConversas) {
      await clicar(win, iconeConversas.x + iconeConversas.w / 2, iconeConversas.y + iconeConversas.h / 2)
      await dormir(300)
      await foto(win, `${cena}-dock-conversas`)
    }

    const iconeAvisos = await rectPorTitle(win, 'avisos')
    console.log('dock:avisos', iconeAvisos)
    if (iconeAvisos) {
      await clicar(win, iconeAvisos.x + iconeAvisos.w / 2, iconeAvisos.y + iconeAvisos.h / 2)
      await dormir(300)
      await foto(win, `${cena}-dock-avisos`)
    }

    const iconeAgora = await rectPorTitle(win, 'o agora')
    console.log('dock:o agora', iconeAgora)
    if (iconeAgora) {
      await clicar(win, iconeAgora.x + iconeAgora.w / 2, iconeAgora.y + iconeAgora.h / 2)
      await dormir(300)
      await foto(win, `${cena}-dock-agora`)
    }

    // O painel de ajustes (a engrenagem da barra de voz) — mora dentro da
    // aba "o agora" da dock, que já está aberta pelo passo acima.
    const ajustes = await rectPorTitle(win, 'Escolher microfone')
    console.log('ajustes', ajustes)
    if (ajustes) {
      await clicar(win, ajustes.x + ajustes.w / 2, ajustes.y + ajustes.h / 2)
      await dormir(800)
      await foto(win, `${cena}-palco-ajustes`)
      const fechar = await rect(win, '.ilha-ajustes .ilha-chat-fechar')
      if (fechar) await clicar(win, fechar.x + fechar.w / 2, fechar.y + fechar.h / 2)
      await dormir(400)
    }

    // Clicar de novo no ícone já ativo ("o agora") recolhe a dock.
    if (iconeAgora) {
      await clicar(win, iconeAgora.x + iconeAgora.w / 2, iconeAgora.y + iconeAgora.h / 2)
      await dormir(300)
      await foto(win, `${cena}-dock-recolhida`)
    }

    // A quarta aba — VPS (G.13 item 3, docs/G13-PALCO-NO-USO-REAL.md §7):
    // os arquivos, à mão com ou sem atividade selecionada. Abre e fecha de
    // novo (mesmo ícone), devolvendo a dock ao estado recolhido.
    const iconeVps = await rectPorTitle(win, 'vps')
    console.log('dock:vps', iconeVps)
    if (iconeVps) {
      await clicar(win, iconeVps.x + iconeVps.w / 2, iconeVps.y + iconeVps.h / 2)
      await dormir(400)
      await foto(win, `${cena}-dock-vps`)

      // G.13 §8 (docs/G13-PALCO-NO-USO-REAL.md §8): "a aba VPS da dock abre
      // arquivo pelo mesmo caminho [que DOCUMENTO], em vez do visualizador
      // estreito de hoje" — clica um arquivo da listagem (README.md, sempre
      // presente na resposta sintética de `listarVps`) e confirma que abre
      // como aba do card MIKOSHI, com a dock VPS ainda aberta ao lado.
      const linhaReadme = await rectPorTexto(win, 'README.md')
      console.log('vps:readme', linhaReadme)
      if (linhaReadme) {
        await clicar(win, linhaReadme.x + linhaReadme.w / 2, linhaReadme.y + linhaReadme.h / 2)
        await dormir(500)
        await foto(win, `${cena}-dock-vps-documento`)

        // Volta ao chat (mesmo motivo do bloco DOCUMENTO, acima): sem isto o
        // campo de texto do rodapé (step de baixo) ficaria escondido atrás
        // da aba de documento para o resto da captura.
        const abaConversa = await rectPorTexto(win, 'Coluna zerada no pedido da DKT')
        if (abaConversa) {
          await clicar(win, abaConversa.x + abaConversa.w / 2, abaConversa.y + abaConversa.h / 2)
          await dormir(300)
        }
      }

      await clicar(win, iconeVps.x + iconeVps.w / 2, iconeVps.y + iconeVps.h / 2)
      await dormir(200)
    }

    // A quinta aba — TERMINAL (G.13 §7 fase B, docs/G13-PALCO-NO-USO-REAL.md):
    // duas opções internas (local/vps), cada uma um pseudo-terminal de
    // verdade. O dublê responde `abrirTerminal` com uma sessão já viva e uma
    // saída com prompt falso colorido (ANSI), para o xterm desenhar algo na
    // foto — e a dock fica mais larga que as outras abas (min(720px, 58%)
    // do card de chat).
    const iconeTerminal = await rectPorTitle(win, 'terminal')
    console.log('dock:terminal', iconeTerminal)
    if (iconeTerminal) {
      await clicar(win, iconeTerminal.x + iconeTerminal.w / 2, iconeTerminal.y + iconeTerminal.h / 2)
      await dormir(600)
      await foto(win, `${cena}-dock-terminal`)
      await clicar(win, iconeTerminal.x + iconeTerminal.w / 2, iconeTerminal.y + iconeTerminal.h / 2)
      await dormir(200)
    }

    // Foco por teclado no campo, e um texto digitado.
    const campo = await rect(win, 'textarea')
    if (campo) {
      await clicar(win, campo.x + 40, campo.y + campo.h / 2)
      win.webContents.sendInputEvent({ type: 'char', keyCode: 'O' })
      await dormir(300)
      await foto(win, `${cena}-palco-campo-foco`)
    }
  }
  app.quit()
})
