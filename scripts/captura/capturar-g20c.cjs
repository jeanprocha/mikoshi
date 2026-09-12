// G.20 §3/§5 (docs/G20-AJUSTES-DE-INTERFACE.md §3, §5.1, §5.2) — captura
// dedicada da hora fora do bloco, da barra de ações (agora na linha de
// baixo, ao lado da hora — G.20 §5.2), do rodapé com os ícones alinhados
// (G.20 §5.1), da ficha "respondendo" e da citação no balão do Jean,
// separada de `capturar-g20.cjs`/`capturar-g20b.cjs` pelo mesmo motivo de
// sempre: não disputar o mesmo arquivo nem depender do roteiro de outro
// agente (território deste agente: `App.tsx`, `Icones.tsx`
// (`IconeCopiar`/`IconeCheck`/`IconeResponder`, novos), `acoesDaFala.ts`
// (novo), `assets/main.css` (só o bloco da fala), `DESIGN.md` (só "Balão e
// Bloco de Fala"), `scripts/captura/**` — porta própria (47896) para não
// brigar com `capturar-g19.cjs` (47899) nem `capturar-g20b.cjs` (47898)).
//
// Cena dedicada `?cena=g20c` (`duble-preload.js`): um turno curto e
// COMPLETO — balão do Jean + UMA fala dela com markdown de verdade (título,
// lista, negrito), `done`, com modelo e duração no rodapé — para fotografar
// um bloco de verdade, não um streaming pela metade.
//
// Fotos:
//  1. g20c-completa — a janela inteira, para contexto.
//  2. g20c-bloco-repouso — o WRAPPER (bloco + linha de baixo) em repouso: a
//     barra de ações invisível, só a hora aparece na linha de baixo.
//  3. g20c-bloco-hover — o mesmo recorte, mouse em cima do bloco (que
//     bubbla o `:hover` até o wrapper, G.20 §5.2): a barra de ações
//     (copiar/responder/ouvir) aparece na linha de baixo, à ESQUERDA da
//     hora, sem empurrar nada.
//  4. g20c-rodape-uma-linha — o rodapé com o campo de UMA linha: medidor,
//     microfone, clipe, campo e Enviar alinhados pelo centro vertical
//     (G.20 §5.1).
//  5. g20c-rodape-tres-linhas — o mesmo rodapé com o campo em 3 linhas: os
//     ícones voltam a alinhar pela base (comportamento antigo, mantido de
//     propósito).
//  6. g20c-ficha-respondendo — depois de clicar "responder": a ficha
//     `↩ respondendo: «trecho»` acima do campo, ao lado de onde as fichas de
//     anexo apareceriam.
//  7. g20c-balao-citacao — depois de digitar uma resposta e enviar: o balão
//     do Jean com a citação `↳ «trecho»` acima do texto.
//
// Uso:
//   1. npx electron-vite build
//   2. copiar out/renderer/* para uma pasta de preview, injetar
//      <script src="./duble-preload.js"></script> ANTES do <script type=module>
//      do index.html, e servir a pasta em http://127.0.0.1:47896
//   3. node_modules/electron/dist/electron.exe scripts/captura/capturar-g20c.cjs <pasta-de-saida>
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')

// `path.resolve` (achado da G.18): `app.setPath` exige caminho ABSOLUTO.
const saida = path.resolve(process.argv[2] || __dirname)
app.setPath('userData', path.join(saida, 'userData-captura-g20c'))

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
  await dormir(500)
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
// O wrapper (`div.flex.flex-col.items-start.gap-1`) em volta do bloco/balão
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
    console.log(`[g20c] seletor não achado: ${rotulo ?? seletor}`)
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
// G.20 §5.1: escreve direto no `<textarea>` do campo via o setter nativo
// (React só nota a mudança se o `input` vier depois de um setter que NÃO
// seja o do próprio React) — mais confiável que `digitar` (char a char) para
// forçar 3 linhas de propósito (quebras de linha reais, não Enter que
// enviaria a mensagem).
async function definirCampo(win, texto) {
  await win.webContents.executeJavaScript(
    `(()=>{const e=document.querySelector('textarea');if(!e)return false;const setter=Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set;setter.call(e,${JSON.stringify(texto)});e.dispatchEvent(new Event('input',{bubbles:true}));return true})()`
  )
  await dormir(150)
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
    console.log('[g20c] "abrir a Mikoshi" não achado — a vitrine não abriu')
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

app.whenReady().then(async () => {
  const win = await novaJanela('g20c-vazia')
  await win.loadURL('http://127.0.0.1:47896/index.html?cena=g20c')
  await dormir(3500)
  if (!(await abrirPalco(win))) {
    console.log('[g20c] palco não abriu — nenhuma foto')
    app.quit()
    return
  }
  // A cena `g20c` é um turno curto — por essa altura (3500ms de espera antes
  // do clique + o tempo do próprio clique) o roteiro já emitiu `turn-done`.
  // Uma folga extra por segurança (streaming palavra a palavra + a Mikoshi
  // rolar até o fim).
  await dormir(600)

  // Cena 1: a janela inteira, para contexto.
  await foto(win, 'g20c-completa')

  // Cenas 2 e 3: o bloco da fala dela — repouso e hover — recorte no
  // wrapper (bloco + o pin de dia/hora fora dele, embaixo).
  const wrapper = await rectPaiDoSeletor(win, '.mk-fala-bloco')
  if (wrapper) {
    const rect = retanguloComMargem(wrapper, 14)
    await foto(win, 'g20c-bloco-repouso', rect)

    const bloco = await rectPorSeletor(win, '.mk-fala-bloco')
    if (bloco) {
      await mover(win, bloco.x + bloco.w / 2, bloco.y + bloco.h / 2)
      await dormir(200) // o fade de 120ms da barra de ações.
      await foto(win, 'g20c-bloco-hover', rect)
    } else {
      console.log('[g20c] .mk-fala-bloco sumiu entre as duas fotos — sem hover')
    }
  } else {
    console.log('[g20c] .mk-fala-bloco não achado — sem fotos 2/3')
  }

  // Cenas 4 e 5 (G.20 §5.1): o rodapé com o campo de UMA linha e depois com
  // 3 linhas — a régua pedida é o alinhamento vertical dos quatro elementos
  // à esquerda do Enviar (medidor/microfone/clipe/campo) mudar de centro
  // (uma linha) para base (3+ linhas) sem nada mais se mexer.
  await definirCampo(win, 'uma linha só')
  const rodapeUmaLinha = await rectPorSeletor(win, 'footer')
  if (rodapeUmaLinha) {
    await foto(win, 'g20c-rodape-uma-linha', retanguloComMargem(rodapeUmaLinha, 8))
  } else {
    console.log('[g20c] <footer> não achado — sem foto 4 (rodapé, uma linha)')
  }

  await definirCampo(win, 'linha um\nlinha dois\nlinha três')
  const rodapeTresLinhas = await rectPorSeletor(win, 'footer')
  if (rodapeTresLinhas) {
    await foto(win, 'g20c-rodape-tres-linhas', retanguloComMargem(rodapeTresLinhas, 8))
  } else {
    console.log('[g20c] <footer> não achado — sem foto 5 (rodapé, 3 linhas)')
  }

  // Limpa o campo antes do roteiro de "responder"/"enviar" abaixo — sem
  // isso, `digitar` (cena 7) só ACRESCENTA caracteres ao que já está lá.
  await definirCampo(win, '')

  // Cena 6: clicar "responder" na barra de ações (o mouse já está em cima
  // do bloco, da cena 3 — a barra está visível) e fotografar a ficha acima
  // do campo.
  const clicouResponder = await clicarNoSeletor(
    win,
    '.mk-fala-acoes button[title="responder"]',
    'chave responder da barra de ações'
  )
  if (clicouResponder) {
    await dormir(300)
    const footer = await rectPorSeletor(win, 'footer')
    if (footer) {
      const rect = retanguloComMargem({ x: footer.x, y: footer.y, w: footer.w, h: footer.h }, 8)
      await foto(win, 'g20c-ficha-respondendo', rect)
    } else {
      console.log('[g20c] <footer> não achado — sem foto 6')
    }

    // Cena 7: digita uma resposta curta e envia — o balão do Jean nasce já
    // com a citação acima do texto.
    const campo = await rectPorSeletor(win, 'textarea')
    if (campo) {
      await clicar(win, campo.x + 30, campo.y + campo.h / 2)
      await digitar(win, 'Perfeito, pode seguir com isso.')
      await dormir(200)
      const enviou = await clicarNoSeletor(
        win,
        'button[title="Enviar a mensagem (Enter)"]',
        'chave Enviar'
      )
      if (enviou) {
        await dormir(400)
        const balaoWrapper = await win.webContents.executeJavaScript(
          `(()=>{const bs=[...document.querySelectorAll('.mk-balao')];const e=bs[bs.length-1];if(!e||!e.parentElement)return null;const r=e.parentElement.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`
        )
        if (balaoWrapper) {
          await foto(win, 'g20c-balao-citacao', retanguloComMargem(balaoWrapper, 14))
        } else {
          console.log('[g20c] balão do Jean não achado depois de enviar — sem foto 7')
        }
      } else {
        console.log('[g20c] chave Enviar não achada/desabilitada — sem foto 7')
      }
    } else {
      console.log('[g20c] <textarea> não achado — sem foto 7')
    }
  } else {
    console.log('[g20c] chave "responder" não achada — sem fotos 6/7')
  }

  app.quit()
})
