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
// G.14 onda 3 (docs/G14-REVISAO-DO-FRONTEND.md §2 item 7): 4º argumento
// opcional — 'travado' simula o Jean com MIKOSHI_MODEL definida
// (`?travado=modelo`, duble-preload.js) para a foto do `<select>` de modelo
// desabilitado na aba CONFIGURAÇÃO. Só muda o nome DAQUELA foto — o resto do
// roteiro (repouso, vitrine, palco, atividades…) é o mesmo de sempre.
const travado = process.argv[4] === 'travado'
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
// G.17 §A — o cartão de decisão nasce onde a pergunta/gate chegou, dentro
// do scroll do chat: em vez de rolar o `<main>` até o fim (que esconderia o
// cartão do gate atrás do da pergunta, ou vice-versa), rola o elemento de
// texto certo para o CENTRO da tela antes da foto — mesmo achador de
// `rectPorTexto` (acima), só que chamando `scrollIntoView` em vez de medir.
async function scrollParaTexto(win, texto) {
  return win.webContents.executeJavaScript(
    `(()=>{const t=${JSON.stringify(texto)};const e=[...document.querySelectorAll('button,span,div,p')].find(n=>n.children.length===0&&n.textContent.trim()===t);if(!e)return false;e.scrollIntoView({block:'center'});return true})()`
  )
}

// G.13 §10 (docs/G13-PALCO-NO-USO-REAL.md §10): põe arquivo(s) de verdade no
// `<input type="file" hidden>` sem diálogo nenhum — `DataTransfer`/`File` são
// construtíveis em script, e atribuir a `.files` + disparar `change` é o
// mesmo caminho que o clique no clipe dispara de verdade (App.tsx só ouve
// `onChange`). `arquivos`: `[{ nome, tipo, base64 }]`.
async function anexar(win, arquivos) {
  const ok = await win.webContents.executeJavaScript(`
    (function(){
      const arquivos = ${JSON.stringify(arquivos)};
      const dt = new DataTransfer();
      for (const a of arquivos) {
        const bin = atob(a.base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        dt.items.add(new File([bytes], a.nome, { type: a.tipo }));
      }
      const input = document.querySelector('input[type="file"]');
      if (!input) return false;
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })();
  `)
  console.log('anexar', ok, arquivos.map((a) => a.nome).join(', '))
  return ok
}

// G.14 onda 2, achados #54-57 (docs/G14-AUDITORIA.md; App.tsx,
// `ListaDeConversas`): arrasta uma linha de conversa por cima de um
// cabeçalho de grupo — o mesmo truque de `anexar` (acima): um `DataTransfer`
// DE VERDADE, construído em script, e eventos nativos disparados no
// elemento (React ouve pela delegação normal, não precisa de nada especial
// no componente). Só `dragstart`+`dragover` — nunca `drop` — porque a foto
// quer PROVAR o destaque ciano "isto vai receber a conversa", não a troca
// de grupo em si (essa já é coberta pelo teste automatizado de
// `App.tsx`/`onAgrupar`, fora do escopo desta captura visual). Duas
// chamadas de `executeJavaScript` (não uma só com os dois `dispatchEvent`
// em sequência): a alça de estado (`arrastando`) que decide se o alvo é o
// PRÓPRIO grupo só existe depois que o React processa o `dragstart` — sem a
// folga entre as duas, o `dragover` leria o estado de ANTES do arrasto
// começar.
async function arrastarConversaParaGrupo(win, textoConversa, textoGrupoAlvo) {
  const iniciado = await win.webContents.executeJavaScript(`
    (function(){
      const linha = [...document.querySelectorAll('.mk-lista-item')].find(
        (e) => e.textContent.includes(${JSON.stringify(textoConversa)})
      );
      if (!linha) return false;
      const dt = new DataTransfer();
      dt.setData('application/x-mikoshi-conversa', 'x');
      window.__mikoshiArrastoTeste = dt;
      linha.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
      return true;
    })();
  `)
  console.log('conversas:arrasto:iniciado', textoConversa, iniciado)
  if (!iniciado) return false
  await dormir(150) // folga para o React aplicar o estado do dragstart antes do dragover ler
  const passouPorCima = await win.webContents.executeJavaScript(`
    (function(){
      const cabecalho = [...document.querySelectorAll('.mk-lista-grupo-cabecalho')].find(
        (e) => e.textContent.includes(${JSON.stringify(textoGrupoAlvo)})
      );
      const dt = window.__mikoshiArrastoTeste;
      if (!cabecalho || !dt) return false;
      cabecalho.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
      return true;
    })();
  `)
  console.log('conversas:arrasto:sobreGrupo', textoGrupoAlvo, passouPorCima)
  return passouPorCima
}

// Um PNG 1×1 de verdade (bytes reais, não texto inventado) — pequeno o
// bastante para não pesar a captura, válido o bastante para desenhar a
// miniatura de 40px da ficha e do balão. Um PDF fake (só os bytes que
// caracterizam a extensão) — a ficha do anexo nunca renderiza o conteúdo do
// pdf, só ícone + nome + tamanho, então não precisa ser um PDF de verdade.
const PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const PDF_FAKE_BASE64 = Buffer.from('%PDF-1.4\n%captura headless G.13 §10\n%%EOF').toString(
  'base64'
)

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
    if (nivel === 'error' || nivel === 3)
      console.log('[renderer:erro]', (e.message ?? '').slice(0, 300))
  })
  win.webContents.on('render-process-gone', (_e, d) => console.log('[renderer:caiu]', d.reason))
  await win.loadURL(
    `http://127.0.0.1:47899/index.html?cena=${cena}${travado ? '&travado=modelo' : ''}`
  )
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

    // G.17 §A (docs/G17-DECISOES-NA-CONVERSA.md §A): os cartões de decisão
    // no chat nascem sozinhos, sem clique nenhum — `App.tsx` já pede
    // `perguntas-abertas`/`gates-do-plano` ao montar (mesmo antes de "abrir
    // a Mikoshi": os hooks rodam com o palco fechado também), e o dublê
    // responde com a pergunta do laboratório (3 opções da SPEC real —
    // valores/como se define/ordenação) e o gate do plano da dkt.
    if (cena === 'trabalho') {
      const achouPergunta = await scrollParaTexto(win, 'A ARQUITETA DO LABORATORIO PERGUNTA')
      console.log('decisao:cartao-pergunta', achouPergunta)
      if (achouPergunta) {
        await dormir(300)
        await foto(win, `${cena}-cartao-pergunta`)

        const responder = await rectPorTexto(win, 'responder')
        console.log('decisao:responder', responder)
        if (responder) {
          await clicar(win, responder.x + responder.w / 2, responder.y + responder.h / 2)
          await dormir(500)
          // O cartão recolhe ao responder (G.17 §A) e o chat rola sozinho
          // para o fim (o `useEffect` de sempre em `App.tsx`) — sem isto a
          // foto pegaria a base da conversa, não o selo "✓ respondido"
          // recolhido. A opção pré-selecionada é a recomendada
          // ('como se define', `duble-preload.js`).
          const achouRespondido = await scrollParaTexto(win, '✓ respondido: como se define')
          console.log('decisao:respondido-achado', achouRespondido)
          await dormir(200)
          await foto(win, `${cena}-cartao-pergunta-respondido`)
        }
      }

      const achouGate = await scrollParaTexto(win, 'ver o plano')
      console.log('decisao:cartao-gate', achouGate)
      if (achouGate) {
        await dormir(300)
        await foto(win, `${cena}-cartao-gate`)
      }

      // Volta o chat para o fim — sem isto o resto do roteiro (rodapé,
      // anexos) fotografaria com a rolagem ainda presa nos cartões acima.
      await win.webContents.executeJavaScript(
        `(() => { const m = document.querySelector('main'); if (m) m.scrollTop = m.scrollHeight })()`
      )
      await dormir(200)
    }

    // G.14 onda 3 (docs/G14-REVISAO-DO-FRONTEND.md §2 item 1): a faixa "ao
    // vivo" do cabeçalho do chat — LED + "há mm:ss" + a frase + o pin. G.17
    // §D (docs/G17-DECISOES-NA-CONVERSA.md §D): a frase só fala da fase em
    // curso com uma atividade SELECIONADA agora — seleciona 'laboratorio'
    // (a que já nasce com uma fase `em-curso`, `duble-preload.js`), tira a
    // foto, e desseleciona de novo (clicar na mesma linha recolhe, G.13 §6)
    // para não atrapalhar o card de atividades recolhido que o resto do
    // roteiro espera.
    if (cena === 'trabalho') {
      const linhaLabParaFaixa = await rectPorTexto(win, 'laboratorio')
      console.log('cabecalho-ao-vivo:selecionar-laboratorio', linhaLabParaFaixa)
      if (linhaLabParaFaixa) {
        await clicar(
          win,
          linhaLabParaFaixa.x + linhaLabParaFaixa.w / 2,
          linhaLabParaFaixa.y + linhaLabParaFaixa.h / 2
        )
        await dormir(1300) // o relógio da fase (useRelogioDeFase) soma pelo menos 1s antes da foto
        await foto(win, `${cena}-cabecalho-ao-vivo`)
        await clicar(
          win,
          linhaLabParaFaixa.x + linhaLabParaFaixa.w / 2,
          linhaLabParaFaixa.y + linhaLabParaFaixa.h / 2
        )
        await dormir(300)
      }
    }

    // O card de atividades (G.13 §6, docs/G13-PALCO-NO-USO-REAL.md §6):
    // recolhido é o padrão (a lista, sem seleção); clicar na linha do
    // 'laboratorio' expande a fileira DELA e faz a esquerda (cabine +
    // Espelho) aparecer — só existe com seleção agora.
    await foto(win, `${cena}-atividades`)

    // G.13 §9 (docs/G13-PALCO-NO-USO-REAL.md §9): "Aprovar o plano pela
    // tela" — seleciona 'dkt' (o gate do plano aberto, `duble-preload.js`)
    // e prova as três portas: a tecla PLANO piscando (clicável, com o
    // `assumir` no lugar do antigo mostrador de tempo), a barra de decisão
    // no PLAN.md aberto por ela, e o estado depois de aprovar.
    const linhaDkt = await rectPorTexto(win, 'dkt')
    console.log('atividades:dkt', linhaDkt)
    if (linhaDkt) {
      await clicar(win, linhaDkt.x + linhaDkt.w / 2, linhaDkt.y + linhaDkt.h / 2)
      await dormir(400)

      // G.13 §11 (docs/G13-PALCO-NO-USO-REAL.md §11): LINHA DO TEMPO é a aba
      // padrão do espelho ao selecionar uma atividade — a dkt do dublê tem 8
      // eventos sintéticos (registrada, spec, plano proposto, pergunta,
      // aprovada, fase 1 concluída, fase 2 iniciada, agora).
      const abaLinhaDoTempo = await rectPorTexto(win, 'LINHA DO TEMPO')
      console.log('linha-do-tempo:aba', abaLinhaDoTempo)
      if (abaLinhaDoTempo) {
        await clicar(
          win,
          abaLinhaDoTempo.x + abaLinhaDoTempo.w / 2,
          abaLinhaDoTempo.y + abaLinhaDoTempo.h / 2
        )
        await dormir(500)
        await foto(win, `${cena}-linha-do-tempo`)
      }

      await foto(win, `${cena}-plano-tecla`)

      const teclaPlano = await rectPorTitle(win, 'esperando o seu ok — abrir o plano')
      console.log('plano:tecla', teclaPlano)
      if (teclaPlano) {
        await clicar(win, teclaPlano.x + teclaPlano.w / 2, teclaPlano.y + teclaPlano.h / 2)
        await dormir(500)
        await foto(win, `${cena}-plano-barra`)

        const aprovar = await rectPorTexto(win, 'aprovar')
        console.log('plano:aprovar', aprovar)
        if (aprovar) {
          await clicar(win, aprovar.x + aprovar.w / 2, aprovar.y + aprovar.h / 2)
          await dormir(500)
          await foto(win, `${cena}-plano-decidido`)
        }

        // Volta para a conversa (mesmo motivo dos outros blocos de
        // documento, abaixo): sem isto o campo de texto do rodapé ficaria
        // escondido atrás da aba do PLAN.md pelo resto da captura.
        const abaConversaPlano = await rectPorTexto(win, 'Coluna zerada no pedido da DKT')
        if (abaConversaPlano) {
          await clicar(
            win,
            abaConversaPlano.x + abaConversaPlano.w / 2,
            abaConversaPlano.y + abaConversaPlano.h / 2
          )
          await dormir(300)
        }
      }

      // G.13 §12 (docs/G13-PALCO-NO-USO-REAL.md §12) — "assumir": a chave
      // no cabeçalho do card (só existe com dkt ainda selecionada, que
      // continua sendo o caso aqui). O dublê responde `assumir-pronto`
      // (`duble-preload.js`), o que faz o App abrir a dock na aba TERMINAL
      // sozinho, e `PainelTerminal` nascer já na opção `vps`, mandando
      // `abrirTerminal('vps', …, {assumir:'dkt'})` — o dublê devolve um
      // prompt falso do `claude --resume` "retomando" a sessão da
      // arquiteta. Folga maior que as outras: dois roundtrips do dublê
      // (assumir-pronto → abaDock, e o mount do xterm → abrirTerminal →
      // terminal-saida) mais o CSS de abrir a dock.
      const chaveAssumir = await rectPorTitle(
        win,
        'Pausa a arquiteta e abre a sessão dela no terminal — a partir daqui, você opera.'
      )
      console.log('atividades:assumir', chaveAssumir)
      if (chaveAssumir) {
        await clicar(win, chaveAssumir.x + chaveAssumir.w / 2, chaveAssumir.y + chaveAssumir.h / 2)
        await dormir(900)
        await foto(win, `${cena}-assumida`)

        // devolver — a mesma chave, virada: prova que o botão alterna e que
        // `devolverTrabalho` (dublê) reemite a lista sem `assumida`.
        const chaveDevolver = await rectPorTitle(
          win,
          'Sai do terminal e relança a arquiteta de onde parou.'
        )
        console.log('atividades:devolver', chaveDevolver)
        if (chaveDevolver) {
          await clicar(
            win,
            chaveDevolver.x + chaveDevolver.w / 2,
            chaveDevolver.y + chaveDevolver.h / 2
          )
          await dormir(400)
        }

        // Fecha a dock de novo (mesmo ícone que abriu) — sem isto ela fica
        // aberta na aba TERMINAL pelo resto da captura, cobrindo o que as
        // cenas seguintes (laboratorio, VPS, documentos) querem mostrar.
        const iconeTerminalAberto = await rectPorTitle(win, 'terminal')
        if (iconeTerminalAberto) {
          await clicar(
            win,
            iconeTerminalAberto.x + iconeTerminalAberto.w / 2,
            iconeTerminalAberto.y + iconeTerminalAberto.h / 2
          )
          await dormir(200)
        }
      }
    }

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

        // G.13 §8 fase 2: baixar — a chave no cabeçalho do visualizador, à
        // esquerda de "atualizar". O dublê (`duble-preload.js`) responde
        // `baixarDocumentoVps` com `'baixando'` e, depois de uma folga,
        // `'concluido'` — a foto prova o cabeçalho com `baixar`, `salvo em
        // Downloads` e a chave fantasma `mostrar na pasta`, tudo na mesma
        // aba SPEC.md que já está aberta.
        const botaoBaixar = await rectPorTexto(win, 'baixar')
        console.log('documento:baixar', botaoBaixar)
        if (botaoBaixar) {
          await clicar(win, botaoBaixar.x + botaoBaixar.w / 2, botaoBaixar.y + botaoBaixar.h / 2)
          await dormir(1100) // o dublê emite 'concluido' 700ms depois de 'baixando'
          await foto(win, `${cena}-documento-baixado`)
        }

        // pdf.js (worker + primeira página) e mammoth+DOMPurify (docx) são
        // `React.lazy` — a primeira abertura de cada tipo espera o chunk
        // carregar, por isso a folga maior nestas duas.
        await abrirArquivoDaLista('relatorio.pdf', 'pdf', 2000)
        await abrirArquivoDaLista('proposta.docx', 'docx', 2000)
        await abrirArquivoDaLista('captura.png', 'imagem', 600)
        await abrirArquivoDaLista('diagrama.svg', 'svg', 600)

        // G.13 §8 fase 2: `dados.json` tem uma string de 400 caracteres sem
        // espaço e um objeto bem aninhado — prova que a quebra de linha
        // (ligada por padrão, sem opção de desligar em json) nunca deixa
        // rolagem horizontal aparecer.
        await abrirArquivoDaLista('dados.json', 'json-longo', 600)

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

    // A dock lateral do card do chat (o pedido do Jean): quatro/cinco ícones
    // no cabeçalho — conversas/avisos/configuração(/vps/terminal) — cada um
    // abrindo a mesma dock à direita, por dentro do card. Clica pelos
    // `title` exatos que App.tsx desenha; uma foto por aba, e uma última
    // depois de clicar de novo no ícone já ativo (recolhe).
    const iconeConversas = await rectPorTitle(win, 'conversas')
    console.log('dock:conversas', iconeConversas)
    if (iconeConversas) {
      await clicar(
        win,
        iconeConversas.x + iconeConversas.w / 2,
        iconeConversas.y + iconeConversas.h / 2
      )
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

    // G.14 onda 3 (docs/G14-REVISAO-DO-FRONTEND.md §2 item 7): O AGORA virou
    // CONFIGURAÇÃO — engrenagem, mesma posição, corpo fundido (ESCUTA,
    // MICROFONE, SISTEMA, CONVERSA) sem painel/clique extra nenhum: o que
    // era a aba `${cena}-palco-ajustes` (o painel lateral próprio) não
    // existe mais, MICROFONE já mora aqui dentro. `travado` renomeia esta
    // foto (o `<select>` de modelo nasce desabilitado, `duble-preload.js`).
    const iconeConfiguracao = await rectPorTitle(win, 'configuração')
    console.log('dock:configuração', iconeConfiguracao)
    if (iconeConfiguracao) {
      await clicar(
        win,
        iconeConfiguracao.x + iconeConfiguracao.w / 2,
        iconeConfiguracao.y + iconeConfiguracao.h / 2
      )
      await dormir(500) // pedirPreferencias()/pedirAutostart()/pedirContexto() respondem via evento — dá tempo de chegar
      // ESCUTA + MICROFONE (a lista de dispositivos do dublê) já enchem a
      // dock antes de CONVERSA aparecer — rola até o fim para a foto provar
      // o `<select>` de modelo (travado ou livre) e os dois toggles, não só
      // o topo do painel.
      await win.webContents.executeJavaScript(
        `(() => { const c = document.querySelector('.mk-dock-lateral-corpo'); if (c) c.scrollTop = c.scrollHeight })()`
      )
      await dormir(200)
      await foto(win, `${cena}-dock-configuracao${travado ? '-travada' : ''}`)
    }

    // Clicar de novo no ícone já ativo (CONFIGURAÇÃO) recolhe a dock.
    if (iconeConfiguracao) {
      await clicar(
        win,
        iconeConfiguracao.x + iconeConfiguracao.w / 2,
        iconeConfiguracao.y + iconeConfiguracao.h / 2
      )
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
      await clicar(
        win,
        iconeTerminal.x + iconeTerminal.w / 2,
        iconeTerminal.y + iconeTerminal.h / 2
      )
      await dormir(600)
      await foto(win, `${cena}-dock-terminal`)
      await clicar(
        win,
        iconeTerminal.x + iconeTerminal.w / 2,
        iconeTerminal.y + iconeTerminal.h / 2
      )
      await dormir(200)
    }

    // Foco por teclado no campo, e um texto digitado.
    const campo = await rect(win, 'textarea')
    if (campo) {
      await clicar(win, campo.x + 40, campo.y + campo.h / 2)
      win.webContents.sendInputEvent({ type: 'char', keyCode: 'O' })
      await dormir(300)
      await foto(win, `${cena}-palco-campo-foco`)
      // Limpa o "O" digitado acima — a cena de anexos (abaixo) quer o campo
      // vazio de verdade ("texto vazio com anexo também envia", G.13 §10).
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Backspace' })
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Backspace' })
      await dormir(100)
    }

    // G.13 §10 (docs/G13-PALCO-NO-USO-REAL.md §10): "Anexos na conversa" —
    // primeiro um anexo (imagem) mandado de verdade, sem texto nenhum, vira
    // o balão já enviado com a miniatura; depois duas fichas NOVAS (um print
    // e um pdf) ficam pendentes acima do campo, sem enviar — as duas coisas
    // juntas na mesma foto (`${cena}-anexos.png`). "nova conversa" primeiro:
    // o roteiro sintético acima termina com um `tool-request` sem resolver
    // (turno 3 fica pendente de propósito, para a foto de PENDÊNCIAS) — sem
    // zerar, `busy` continuaria travado e o Enviar não faria nada.
    const novaConversa = await rectPorTitle(win, 'nova conversa')
    if (novaConversa) {
      await clicar(win, novaConversa.x + novaConversa.w / 2, novaConversa.y + novaConversa.h / 2)
      await dormir(300)
    }
    const clipe = await rectPorTitle(win, 'anexar')
    console.log('anexos:clipe', clipe)
    if (clipe) {
      await anexar(win, [{ nome: 'diagrama.png', tipo: 'image/png', base64: PNG_1X1_BASE64 }])
      await dormir(400)
      await foto(win, `${cena}-anexos-ficha-pendente`)

      const enviar = await rectPorTexto(win, 'Enviar')
      console.log('anexos:enviar', enviar)
      if (enviar) {
        await clicar(win, enviar.x + enviar.w / 2, enviar.y + enviar.h / 2)
        await dormir(500)
      }

      await anexar(win, [
        { nome: 'print-2026-09-11-090512.png', tipo: 'image/png', base64: PNG_1X1_BASE64 },
        { nome: 'relatorio.pdf', tipo: 'application/pdf', base64: PDF_FAKE_BASE64 }
      ])
      await dormir(400)
      await foto(win, `${cena}-anexos`)
    }

    // G.14 onda 2, achados #51-53 (docs/G14-AUDITORIA.md;
    // docs/G14-REVISAO-DO-FRONTEND.md §2 item 2): os tamanhos do palco
    // arrastados — em vez de simular o arrasto pixel a pixel (o que a foto
    // precisa provar é que os NÚMEROS persistidos mudam a grade, não o
    // gesto em si — isso o Jean prova no app), injeta
    // `localStorage['mikoshi.palco.tamanhos']` direto e RECARREGA: o hook
    // (`usePalcoRedimensionavel.ts`) só lê a chave no primeiro render.
    // `cabine: null` de propósito — a altura da cabine é a única das quatro
    // sem um número para conferir numa captura estática além do próprio
    // recorte da imagem, então esta cena fica só com as três que dão para
    // MEDIR na foto (esquerda/trilho/dock).
    await win.webContents.executeJavaScript(
      `localStorage.setItem('mikoshi.palco.tamanhos', ${JSON.stringify(
        JSON.stringify({ versao: 1, esquerda: 520, trilho: 360, cabine: null, dock: 520 })
      )})`
    )
    await win.loadURL(
    `http://127.0.0.1:47899/index.html?cena=${cena}${travado ? '&travado=modelo' : ''}`
  )
    await dormir(3500) // o roteiro do stub termina em ~2s, de novo — a página é NOVA depois do reload
    // Hover no fio de novo (mesmo gesto do início do script — a página
    // recarregada volta ao modo 'repouso'; sem passar pela vitrine, "abrir a
    // Mikoshi" não existe na árvore ainda).
    await mover(win, 960, 5)
    await mover(win, 960, 1)
    await dormir(900)
    const abrirDeNovo = await rectPorTexto(win, 'abrir a Mikoshi')
    console.log('redimensionado:abrir', abrirDeNovo)
    if (abrirDeNovo) {
      await clicar(win, abrirDeNovo.x + abrirDeNovo.w / 2, abrirDeNovo.y + abrirDeNovo.h / 2)
      await dormir(1000)

      // Seleciona 'laboratorio' — sem seleção a coluna esquerda nem monta
      // (G.13 §6), e é ela que teria "buraco" na grade se `gradePalco`
      // (Ilha.tsx) não tivesse pego a largura persistida direito.
      const linhaLabDeNovo = await rectPorTexto(win, 'laboratorio')
      console.log('redimensionado:laboratorio', linhaLabDeNovo)
      if (linhaLabDeNovo) {
        await clicar(
          win,
          linhaLabDeNovo.x + linhaLabDeNovo.w / 2,
          linhaLabDeNovo.y + linhaLabDeNovo.h / 2
        )
        await dormir(400)
      }

      // Abre a dock em CONVERSAS — a largura dela (520px persistidos) é a
      // terceira coluna que a foto precisa provar, ao lado de
      // esquerda/trilho.
      const iconeConversasDeNovo = await rectPorTitle(win, 'conversas')
      console.log('redimensionado:conversas', iconeConversasDeNovo)
      if (iconeConversasDeNovo) {
        await clicar(
          win,
          iconeConversasDeNovo.x + iconeConversasDeNovo.w / 2,
          iconeConversasDeNovo.y + iconeConversasDeNovo.h / 2
        )
        await dormir(400)
      }

      await foto(win, `${cena}-palco-redimensionado`)

      // G.14 onda 2, achados #54-57: uma conversa do grupo DKT arrastada
      // por cima do cabeçalho "sem grupo" (grupo DIFERENTE do dela — o
      // destaque só teria por que aparecer nesse caso; soltar no PRÓPRIO
      // grupo não faz nada, `App.tsx`). A dock de conversas já está aberta
      // do passo acima — reaproveita.
      const arrastou = await arrastarConversaParaGrupo(
        win,
        'Última tarefa feita na DKT',
        'SEM GRUPO'
      )
      if (arrastou) {
        await dormir(200)
        await foto(win, `${cena}-dock-conversas-arrasto`)
      }
    }
  }
  app.quit()
})
