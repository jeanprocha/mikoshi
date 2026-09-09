#!/usr/bin/env node
/**
 * O DAEMON da cabine (docs/G9-CABINE.md, item 9.2 — Fase 3 do G.9).
 *
 * Roda NA VPS, sob `systemd --user` (unidade `cabine-chromium`, escrita por
 * `cabine.sh instalar` — ver o comentário atualizado lá sobre por que o
 * Chromium agora PODE ir para debaixo do systemd). Mantém um Chromium aberto
 * em `persistent context` no DISPLAY `:9` (o Xvfb que `cabine.sh` já sobe),
 * com o perfil em `~/cabine/perfil` — as sessões logadas (WhatsApp, Gmail,
 * o que o Jean conectar pelo noVNC) moram ali entre reinícios.
 *
 * Por cima disso, uma API HTTP em JSON, **só em 127.0.0.1:47830**: quem fala
 * com ela de fora da VPS é `src/main/cabine.ts`, e só por SSH (nunca a porta
 * exposta à internet — mesma regra do resto da cabine, docs/G9-CABINE.md §4).
 * Autenticação por token em `~/cabine/token` (0600, sorteado na primeira
 * subida) — o Windows nunca vê esse arquivo; quem lê é o próprio comando SSH,
 * na VPS (ver o comentário de `src/main/cabine.ts`).
 *
 * ## Por que HTTP e não um protocolo próprio no stdio
 *
 * A ponte de trabalho (`ponte-trabalho.mjs`) fala JSONL por stdio porque o
 * processo Node É a sessão — nasce e morre com ela. Este daemon é o oposto:
 * precisa ficar de pé o dia inteiro, sobreviver a várias chamadas de
 * ferramentas em turnos diferentes, e sobreviver ao Jean reiniciando o app no
 * Windows. HTTP dá isso de graça (cada chamada é uma conexão nova, sem estado
 * de processo para carregar) — é o mesmo motivo que fez a API dela nascer em
 * `127.0.0.1` com token, e não em stdio de um processo que teria de ficar
 * anexado a alguma coisa do lado do Windows o tempo todo.
 *
 * ## Por que os alvos arriscados de clique NÃO usam `src/main/risco.ts`
 *
 * `risco.ts` classifica CHAMADAS DE FERRAMENTA (comando de shell, caminho de
 * arquivo) pela reversibilidade. Aqui a pergunta é outra: o TEXTO VISÍVEL de
 * um elemento de página parece um botão que manda, publica ou paga? É uma
 * forma de decisão diferente (regex sobre `innerText`/`aria-label` de um nó
 * do DOM, não sobre uma linha de comando) — forçá-la a caber em `risco.ts`
 * juntaria duas perguntas que só por acaso soam parecidas. `ALVO_IRREVERSIVEL`
 * abaixo é o equivalente dela para a cabine, e vive aqui de propósito.
 *
 * Rode com `node cabine.mjs` (é o que a unidade `cabine-chromium` faz).
 */
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, appendFileSync, readFileSync, writeFileSync, chmodSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
// A MESMA heurística de "isto parece um segredo" que `computador.ts` usa no
// PC do Jean — extraída para `src/main/segredo.ts` e compilada aqui por
// `npm run build:ponte:segredo` (ver o comentário de topo daquele arquivo).
// Reaproveitar em vez de copiar é a regra §0.3.2: uma recusa, um lugar só.
import { pareceSegredo } from './segredo.bundle.mjs'

const HOME = process.env.HOME || homedir()
const DISPLAY_CABINE = process.env.DISPLAY_CABINE || ':9'
const CABINE_DIR = join(HOME, 'cabine')
const PERFIL_DIR = join(CABINE_DIR, 'perfil')
const TOKEN_PATH = join(CABINE_DIR, 'token')
const PONTE_DIR = join(HOME, 'mikoshi-ponte')
const LOG_PATH = join(PONTE_DIR, 'logs', 'cabine.jsonl')
const PORTA = Number(process.env.CABINE_PORTA) || 47830
const HOST_ESCUTA = '127.0.0.1'
const VIEWPORT = { width: 1600, height: 900 }

/**
 * Palavras que, no texto visível ou no `aria-label` de um alvo de clique,
 * pedem a palavra do Jean antes de agir (docs/G9-CABINE.md §5 — "enviar em
 * nome dele" é a regra que não muda). Português e inglês, porque as contas
 * logadas na cabine (WhatsApp Web, Gmail, o que mais o Jean conectar) mostram
 * os dois. Lista curta e explícita, no espírito de "ferramenta nova nasce
 * restrita": um alvo que não bate aqui passa — o objetivo não é travar
 * qualquer botão, é travar os que MANDAM, PUBLICAM ou PAGAM.
 */
const ALVO_IRREVERSIVEL =
  /\b(?:enviar|mandar|publicar|postar|pagar|comprar|finalizar\s+compra|confirmar\s+pedido|confirmar\s+pagamento|excluir\s+conta|apagar\s+conta|transferir|send|post|publish|pay|buy|purchase|checkout|confirm\s+order|delete\s+account|transfer)\b/i

log('log', true, { mensagem: 'daemon iniciando', pid: process.pid })

// --------------------------------------------------------------- o token

function garantirToken() {
  mkdirSync(CABINE_DIR, { recursive: true, mode: 0o700 })
  if (existsSync(TOKEN_PATH)) {
    return readFileSync(TOKEN_PATH, 'utf8').trim()
  }
  const token = randomBytes(24).toString('hex')
  writeFileSync(TOKEN_PATH, `${token}\n`, { mode: 0o600 })
  chmodSync(TOKEN_PATH, 0o600) // writeFileSync já aplica o modo, mas umask pode afrouxar — reforça.
  log('log', true, { mensagem: 'token novo sorteado' })
  return token
}

const TOKEN = garantirToken()

// ------------------------------------------------------------------ log

/**
 * Uma linha JSONL por chamada — NUNCA conteúdo de página, NUNCA segredo
 * (docs/G9-CABINE.md, item 9.2: "sem conteúdo de página, sem segredos"). Só
 * o nome do endpoint, se deu certo, quanto levou, e um motivo curto de erro
 * quando falhou (a mensagem de erro em si, nunca a página ou o texto
 * digitado).
 */
function log(endpoint, ok, extra = {}) {
  try {
    mkdirSync(dirname(LOG_PATH), { recursive: true })
    const linha = { ts: new Date().toISOString(), endpoint, ok, ...extra }
    appendFileSync(LOG_PATH, `${JSON.stringify(linha)}\n`)
  } catch {
    // Log é apoio, não caminho crítico — uma falha de disco aqui não pode
    // derrubar a chamada que estava sendo servida.
  }
}

// ------------------------------------------------------------ o Chromium

let contexto = null
let ultimaAcaoMs = Date.now()

function marcarAcao() {
  ultimaAcaoMs = Date.now()
}

/**
 * Abre o Chromium (persistent context, perfil em disco) se ainda não estiver
 * aberto, ou se o anterior morreu — "reabre o Chromium se ele morrer" do
 * item 9.2. `--disable-gpu`: achado ao vivo na VPS por `cabine-prova.mjs`
 * (2026-09-09) — sem isso o Xvfb sem GPU nenhuma derruba `screenshot()`.
 */
async function garantirContexto() {
  if (contexto) return contexto
  process.env.DISPLAY = DISPLAY_CABINE
  contexto = await chromium.launchPersistentContext(PERFIL_DIR, {
    headless: false,
    viewport: VIEWPORT,
    locale: 'pt-BR',
    args: ['--disable-gpu']
  })
  contexto.on('close', () => {
    log('processo', true, { motivo: 'contexto fechado — reabre na próxima chamada' })
    contexto = null
  })
  return contexto
}

/** A aba ativa — a primeira que existir, ou uma nova se todas fecharam. */
async function paginaAtual() {
  const ctx = await garantirContexto()
  const paginas = ctx.pages()
  return paginas[paginas.length - 1] ?? (await ctx.newPage())
}

// -------------------------------------------------------- lógica de cada rota

async function rotaVer({ largura }) {
  const pagina = await paginaAtual()
  const alvo = Number(largura) > 0 && Number(largura) < VIEWPORT.width ? Math.round(Number(largura)) : null

  if (!alvo) {
    const buffer = await pagina.screenshot({ type: 'jpeg', quality: 70 })
    return {
      ok: true,
      imagemBase64: buffer.toString('base64'),
      mimeType: 'image/jpeg',
      largura: VIEWPORT.width,
      altura: VIEWPORT.height
    }
  }

  // Playwright não redimensiona a captura sozinho, e instalar uma lib de
  // imagem só para isto (sharp precisa de binário nativo, mais um risco de
  // build na VPS) seria peso demais para um recurso que existe só para a
  // vitrine (9.3, próxima fase) economizar banda no túnel SSH. O jeito mais
  // simples e correto é reduzir a JANELA por um instante, capturar, e
  // devolver ao tamanho de trabalho — a página nunca fica menor por mais
  // tempo do que os dois `setViewportSize` levam para rodar, e a vitrine só
  // pede isto quando está espiando, não enquanto a Mikoshi está agindo.
  const alturaAlvo = Math.round((VIEWPORT.height / VIEWPORT.width) * alvo)
  await pagina.setViewportSize({ width: alvo, height: alturaAlvo })
  try {
    const buffer = await pagina.screenshot({ type: 'jpeg', quality: 60 })
    return {
      ok: true,
      imagemBase64: buffer.toString('base64'),
      mimeType: 'image/jpeg',
      largura: alvo,
      altura: alturaAlvo
    }
  } finally {
    await pagina.setViewportSize(VIEWPORT)
  }
}

async function rotaNavegar({ url }) {
  if (!url || typeof url !== 'string') return { ok: false, erro: 'faltou "url"' }
  let protocolo
  try {
    protocolo = new URL(url).protocol
  } catch {
    return { ok: false, erro: 'url inválida' }
  }
  // http(s) é o uso normal; `data:` entra também porque não toca disco nem
  // rede da VPS (é conteúdo literal na própria URL) — útil para testar a
  // guarda de clique sem depender de um site de verdade no ar (é assim que
  // o roteiro de aceite desta etapa prova `clicar` com uma página local:
  // `data:text/html,<button>Enviar</button>`). `file:` continua de fora de
  // propósito: leria o disco da VPS, o mesmo risco que `abrir_no_navegador`
  // já recusa no PC do Jean.
  if (protocolo !== 'http:' && protocolo !== 'https:' && protocolo !== 'data:') {
    return { ok: false, erro: 'só navego para http(s) ou data:' }
  }
  const pagina = await paginaAtual()
  await pagina.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  marcarAcao()
  return { ok: true, url: pagina.url(), titulo: await pagina.title() }
}

/** Texto que representa o alvo, para casar contra `ALVO_IRREVERSIVEL` e para a mensagem ao Jean. */
async function textoDoAlvo(pagina, { x, y, seletor, texto }) {
  if (typeof texto === 'string' && texto) return texto
  try {
    if (typeof seletor === 'string' && seletor) {
      const loc = pagina.locator(seletor).first()
      return (await loc.textContent({ timeout: 2000 })) || (await loc.getAttribute('aria-label')) || seletor
    }
    if (typeof x === 'number' && typeof y === 'number') {
      return await pagina.evaluate(
        ([px, py]) => {
          const el = document.elementFromPoint(px, py)
          if (!el) return null
          return el.getAttribute('aria-label') || el.textContent || null
        },
        [x, y]
      )
    }
  } catch {
    return null
  }
  return null
}

async function rotaClicar({ x, y, seletor, texto, confirmado }) {
  const pagina = await paginaAtual()
  const alvoTexto = (await textoDoAlvo(pagina, { x, y, seletor, texto }))?.trim().slice(0, 200) || null

  // A guarda do §5: um alvo que parece "enviar/publicar/pagar" para sem
  // clicar, a não ser que quem pediu já tenha a palavra do Jean
  // (`confirmado: true` — só chega assim depois de `src/main/cabine.ts`
  // mostrar o cartão de confirmação e ele aprovar).
  if (!confirmado && alvoTexto && ALVO_IRREVERSIVEL.test(alvoTexto)) {
    return { ok: true, precisaConfirmacao: true, alvo: alvoTexto }
  }

  try {
    if (typeof seletor === 'string' && seletor) {
      await pagina.locator(seletor).first().click({ timeout: 10_000 })
    } else if (typeof texto === 'string' && texto) {
      await pagina.getByText(texto, { exact: false }).first().click({ timeout: 10_000 })
    } else if (typeof x === 'number' && typeof y === 'number') {
      await pagina.mouse.click(x, y)
    } else {
      return { ok: false, erro: 'informe x/y, seletor ou texto' }
    }
  } catch (err) {
    return { ok: false, erro: `não encontrei ou não consegui clicar: ${err.message}` }
  }
  marcarAcao()
  return { ok: true, mensagem: alvoTexto ? `Cliquei em "${alvoTexto}".` : 'Cliquei.' }
}

async function rotaDigitar({ texto }) {
  if (typeof texto !== 'string' || !texto) return { ok: false, erro: 'faltou "texto"' }
  const suspeita = pareceSegredo(texto)
  if (suspeita) {
    return {
      ok: false,
      erro: `recusei digitar isso porque ${suspeita.motivo}. Peça ao Jean para logar pelo noVNC — a cabine nunca digita credencial.`
    }
  }
  const pagina = await paginaAtual()
  await pagina.keyboard.type(texto)
  marcarAcao()
  return { ok: true, mensagem: `Digitei ${texto.length} caracteres.` }
}

/** Nomes aceitos: os mesmos do nut.js que `computador.ts` já usa no PC do Jean, para o mesmo vocabulário valer nos dois lados. */
const TECLAS_PLAYWRIGHT = {
  Enter: 'Enter',
  Tab: 'Tab',
  Escape: 'Escape',
  Space: 'Space',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Up: 'ArrowUp',
  Down: 'ArrowDown',
  Left: 'ArrowLeft',
  Right: 'ArrowRight',
  Home: 'Home',
  End: 'End',
  LeftControl: 'Control',
  LeftAlt: 'Alt',
  LeftShift: 'Shift',
  LeftSuper: 'Meta'
}

async function rotaTeclar({ tecla }) {
  if (typeof tecla !== 'string' || !tecla) return { ok: false, erro: 'faltou "tecla"' }
  const partes = tecla.split('+').map((t) => TECLAS_PLAYWRIGHT[t] || t)
  const pagina = await paginaAtual()
  await pagina.keyboard.press(partes.join('+'))
  marcarAcao()
  return { ok: true, mensagem: `Teclei ${tecla}.` }
}

async function rotaRolar({ dx, dy }) {
  const pagina = await paginaAtual()
  await pagina.mouse.wheel(Number(dx) || 0, Number(dy) || 0)
  marcarAcao()
  return { ok: true, mensagem: `Rolei (${dx ?? 0}, ${dy ?? 0}).` }
}

/**
 * Árvore de acessibilidade resumida, com refs numeradas — mais confiável que
 * clique por pixel para WhatsApp/Gmail (docs/G9-CABINE.md §4 9.2). `ref` aqui
 * é só o índice do nó nesta chamada: não persiste entre chamadas (a página
 * muda), então `clicar_na_cabine` com `ref` resolve de novo pelo texto/role
 * — é por isso que a rota de clicar não aceita `ref` diretamente, só x/y,
 * seletor ou texto; o `ref` serve para o modelo ESCOLHER o alvo lendo a
 * árvore, não como um identificador estável de elemento.
 *
 * `page.accessibility.snapshot()` (a API antiga do Playwright) simplesmente
 * não existe mais nesta versão instalada (`playwright` 1.63 — achado ao vivo
 * na VPS, 2026-09-09: `page.accessibility` vem `undefined`, e o
 * `ler_pagina_da_cabine` real devolvia árvore sempre vazia sem avisar
 * ninguém). Em vez de depender de uma API que pode sumir de novo, a árvore
 * é montada por uma varredura de DOM comum (`querySelectorAll` dos papéis
 * que interessam para clicar: links, botões, campos, itens com `role`),
 * rodando DENTRO da página via `evaluate` — mais barato que o protocolo de
 * acessibilidade do Chromium, e não depende de nenhuma API específica do
 * Playwright continuar existindo.
 */
async function rotaLerPagina() {
  const pagina = await paginaAtual()
  const titulo = await pagina.title()
  const url = pagina.url()
  const texto = (await pagina.evaluate(() => document.body?.innerText || '')).slice(0, 20_000)
  const arvore = await pagina.evaluate(() => {
    const SELETOR = 'a, button, input, textarea, select, [role], [contenteditable="true"], h1, h2, h3'
    const nos = Array.from(document.querySelectorAll(SELETOR)).slice(0, 300)
    const linhas = []
    nos.forEach((el, indice) => {
      const estilo = window.getComputedStyle(el)
      if (estilo.display === 'none' || estilo.visibility === 'hidden') return
      const papel = el.getAttribute('role') || el.tagName.toLowerCase()
      const nome = (
        el.getAttribute('aria-label') ||
        el.getAttribute('placeholder') ||
        el.value ||
        el.innerText ||
        ''
      )
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 120)
      if (!nome) return
      linhas.push({ ref: indice, papel, nome })
    })
    return linhas.slice(0, 200)
  })
  return { ok: true, titulo, url, texto, arvore }
}

async function rotaAbas({ acao, indice }) {
  const ctx = await garantirContexto()
  const paginas = ctx.pages()
  if (acao === 'trocar' && typeof indice === 'number' && paginas[indice]) {
    await paginas[indice].bringToFront()
    marcarAcao()
  }
  const lista = []
  for (let i = 0; i < paginas.length; i++) {
    lista.push({
      indice: i,
      url: paginas[i].url(),
      titulo: await paginas[i].title().catch(() => ''),
      ativa: paginas[i] === paginas[paginas.length - 1]
    })
  }
  return { ok: true, abas: lista }
}

async function rotaEstado() {
  const pagina = contexto ? await paginaAtual() : null
  return {
    ok: true,
    url: pagina ? pagina.url() : null,
    titulo: pagina ? await pagina.title().catch(() => null) : null,
    ociosoDesdeMs: Date.now() - ultimaAcaoMs
  }
}

const ROTAS = {
  ver: rotaVer,
  navegar: rotaNavegar,
  clicar: rotaClicar,
  digitar: rotaDigitar,
  teclar: rotaTeclar,
  rolar: rotaRolar,
  ler_pagina: rotaLerPagina,
  abas: rotaAbas,
  estado: rotaEstado
}

// -------------------------------------------------------------- o servidor

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    let dados = ''
    req.on('data', (pedaco) => {
      dados += pedaco
      if (dados.length > 5 * 1024 * 1024) {
        req.destroy()
        reject(new Error('corpo grande demais'))
      }
    })
    req.on('end', () => resolve(dados))
    req.on('error', reject)
  })
}

const servidor = createServer(async (req, res) => {
  const inicio = Date.now()
  const caminho = (req.url || '/').replace(/^\/+/, '')
  const responder = (status, corpo) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify(corpo))
  }

  // Token primeiro, antes de gastar tempo com rota ou corpo — recusa rápida.
  const auth = req.headers.authorization || ''
  const tokenRecebido = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
  if (tokenRecebido !== TOKEN) {
    log(caminho, false, { duracaoMs: Date.now() - inicio, erro: 'token invalido' })
    responder(401, { ok: false, erro: 'token inválido' })
    return
  }

  if (req.method !== 'POST' || !ROTAS[caminho]) {
    responder(404, { ok: false, erro: `rota desconhecida: ${caminho}` })
    return
  }

  let corpo = {}
  try {
    const bruto = await lerCorpo(req)
    corpo = bruto ? JSON.parse(bruto) : {}
  } catch (err) {
    responder(400, { ok: false, erro: `corpo inválido: ${err.message}` })
    return
  }

  try {
    const resultado = await ROTAS[caminho](corpo)
    log(caminho, Boolean(resultado.ok), { duracaoMs: Date.now() - inicio })
    responder(200, resultado)
  } catch (err) {
    log(caminho, false, { duracaoMs: Date.now() - inicio, erro: String(err?.message || err) })
    responder(500, { ok: false, erro: `erro inesperado: ${err?.message || err}` })
  }
})

servidor.listen(PORTA, HOST_ESCUTA, () => {
  log('log', true, { mensagem: `escutando em ${HOST_ESCUTA}:${PORTA}` })
})

// Encerramento limpo: fecha o Chromium (o perfil em disco guarda o que
// importa) antes de sair, para o systemd não ver um processo travado.
for (const sinal of ['SIGTERM', 'SIGINT']) {
  process.on(sinal, async () => {
    try {
      if (contexto) await contexto.close()
    } finally {
      process.exit(0)
    }
  })
}

// Abre o Chromium já na subida, em vez de esperar a primeira chamada — é o
// que faz `estado` responder de imediato e o Jean ver a janela no noVNC
// assim que o serviço sobe, sem precisar acordar ela com uma chamada antes.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  garantirContexto().catch((err) => log('log', false, { erro: `não abri o Chromium: ${err.message}` }))
}
