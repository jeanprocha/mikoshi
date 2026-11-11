#!/usr/bin/env node
/**
 * TESTE SECO da Mikoshi no bolso (G.24 §3.F, docs/G24-ANALISE-DE-USO-E-UX.md
 * §3.F — `src/main/telegram.ts`, `docs/G26-TELEGRAM.md`).
 *
 * Seco quer dizer: nenhuma chamada de verdade à API do Telegram — `fetch` é
 * injetado (`fetchImpl`), e o backoff também não espera de verdade
 * (`esperar` injetado, mesmo padrão de `agora` em `iniciativas.ts`). O "HOME"
 * é uma pasta temporária — nada aqui toca `~/Mikoshi` de verdade.
 *
 * O que ele prova, em ordem:
 *
 *  1. Sem `telegram.txt`: `iniciar()` loga `telegram-desligado` e nunca
 *     chama a API.
 *  2. `/start` de um chat novo grava `telegram-chat.txt` e confirma.
 *  3. Mensagem de um chat DIFERENTE do registrado é ignorada (log sem texto).
 *  4. `enviarDecisao` monta o teclado certo — um botão por opção, a
 *     recomendada marcada com "· recomendada", mais "outro…".
 *  5. `callback_query` de um botão de opção chama `aoResponder` com o rótulo.
 *  6. "outro…" seguido da PRÓXIMA mensagem de texto chama `aoResponder` com
 *     esse texto.
 *  7. Backoff exponencial: cresce a cada erro até o teto de 30s.
 *
 * Rode com `npm run test:telegram`.
 */
import { buildSync } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

function bundlar(entrada) {
  const dir = mkdtempSync(join(DIST_TESTE, 'telegram-'))
  const outfile = join(dir, 'bundle.mjs')
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: [...EXTERNOS_DE_TESTE],
    outfile
  })
  return outfile
}

const { TelegramService } = await import(pathToFileURL(bundlar('src/main/telegram.ts')).href)

let falhou = 0
async function verificar(nome, fn) {
  try {
    await fn()
    console.log(`OK   - ${nome}`)
  } catch (err) {
    falhou++
    console.log(`ERRO - ${nome}`)
    console.log(`       ${err.stack ?? err.message}`)
  }
}
function assert(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem)
}

function novoHomeFalso() {
  return mkdtempSync(join(tmpdir(), 'mikoshi-telegram-teste-'))
}

function novoLog() {
  const linhas = []
  return { linhas, log: { write: (evento, dados) => linhas.push({ evento, dados }) } }
}

/** Metodo do bot da URL `https://api.telegram.org/bot<token>/<metodo>`. */
function metodoDaUrl(url) {
  const m = /\/bot[^/]+\/([^/?]+)/.exec(url)
  return m?.[1] ?? ''
}

function respostaOk(result) {
  return { json: async () => ({ ok: true, result }) }
}

/** `roteiro`: metodo -> fila de respostas (uma por chamada, a última se repete). Chamadas ficam em `chamadas`. */
function fetchFake(roteiro) {
  const chamadas = []
  const fetchImpl = async (url, init) => {
    const metodo = metodoDaUrl(url)
    const corpo = init?.body ? JSON.parse(init.body) : {}
    chamadas.push({ metodo, corpo })
    const fila = roteiro[metodo]
    if (!fila) return respostaOk(metodo === 'getUpdates' ? [] : {})
    const proxima = fila.length > 1 ? fila.shift() : fila[0]
    return typeof proxima === 'function' ? proxima(corpo) : respostaOk(proxima)
  }
  return { fetchImpl, chamadas }
}

function esperarFalso() {
  const esperas = []
  return { esperar: async (ms) => void esperas.push(ms), esperas }
}

function escreverToken(home, token = '123456:ABC-teste') {
  writeFileSync(join(home, 'telegram.txt'), token, 'utf8')
}

function escreverChat(home, chatId) {
  writeFileSync(join(home, 'telegram-chat.txt'), String(chatId), 'utf8')
}

// ----------------------------------------------------- 1. sem token → desligado
await verificar('sem telegram.txt: iniciar() loga telegram-desligado e nunca chama a API', () => {
  const home = novoHomeFalso()
  try {
    const { log, linhas } = novoLog()
    const { fetchImpl, chamadas } = fetchFake({})
    const svc = new TelegramService({ baseDir: home, log, fetchImpl, aoResponder: () => {} })
    svc.iniciar()
    assert(
      linhas.some((l) => l.evento === 'telegram-desligado'),
      'deveria logar telegram-desligado'
    )
    assert(chamadas.length === 0, 'não deveria ter chamado a API sem token')
    assert(!svc.pronto, 'sem token, pronto deveria ser falso')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

// --------------------------------------------------------- 2. /start grava chat
await verificar('/start de um chat novo grava telegram-chat.txt e confirma', async () => {
  const home = novoHomeFalso()
  try {
    escreverToken(home)
    const { log, linhas } = novoLog()
    const { fetchImpl, chamadas } = fetchFake({
      getUpdates: [[{ update_id: 1, message: { chat: { id: 555 }, text: '/start' } }]]
    })
    const svc = new TelegramService({ baseDir: home, log, fetchImpl, aoResponder: () => {} })
    await svc.cicloDeAtualizacoes()

    assert(existsSync(join(home, 'telegram-chat.txt')), 'telegram-chat.txt deveria ter sido criado')
    assert(
      readFileSync(join(home, 'telegram-chat.txt'), 'utf8').trim() === '555',
      'o chat id gravado deveria ser 555'
    )
    assert(svc.pronto, 'depois do /start, pronto deveria ser verdadeiro')
    assert(
      linhas.some((l) => l.evento === 'telegram-chat-registrado'),
      'deveria logar telegram-chat-registrado'
    )
    const confirmacao = chamadas.find((c) => c.metodo === 'sendMessage')
    assert(
      String(confirmacao?.corpo.chat_id) === '555',
      'deveria ter mandado uma confirmação para o chat 555'
    )
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

// ------------------------------------------------- 3. mensagem de outro chat
await verificar('mensagem de um chat diferente do registrado é ignorada, sem o texto no log', async () => {
  const home = novoHomeFalso()
  try {
    escreverToken(home)
    escreverChat(home, 555)
    const { log, linhas } = novoLog()
    const { fetchImpl } = fetchFake({
      getUpdates: [[{ update_id: 1, message: { chat: { id: 999 }, text: 'segredo que não pode vazar' } }]]
    })
    let chamouAoResponder = false
    const svc = new TelegramService({
      baseDir: home,
      log,
      fetchImpl,
      aoResponder: () => {
        chamouAoResponder = true
      }
    })
    await svc.cicloDeAtualizacoes()

    assert(!chamouAoResponder, 'não deveria ter chamado aoResponder para um chat estranho')
    const ignorado = linhas.find((l) => l.evento === 'telegram-ignorado')
    assert(ignorado, 'deveria logar telegram-ignorado')
    assert(ignorado.dados.motivo === 'outro-chat', `motivo inesperado: ${ignorado.dados.motivo}`)
    assert(
      JSON.stringify(linhas).indexOf('segredo que não pode vazar') === -1,
      'o texto da mensagem NUNCA pode aparecer no log'
    )
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

// ---------------------------------------- 4. enviarDecisao monta o teclado certo
await verificar('enviarDecisao: um botão por opção, a recomendada marcada, mais "outro…"', async () => {
  const home = novoHomeFalso()
  try {
    escreverToken(home)
    escreverChat(home, 555)
    const { fetchImpl, chamadas } = fetchFake({})
    const svc = new TelegramService({ baseDir: home, fetchImpl, aoResponder: () => {} })

    await svc.enviarDecisao({
      id: '42',
      apelido: 'dkt',
      texto: 'qual caminho?',
      opcoes: ['plano A', 'plano B'],
      recomendacao: 'plano B'
    })

    const envio = chamadas.find((c) => c.metodo === 'sendMessage')
    assert(envio, 'deveria ter chamado sendMessage')
    const teclado = envio.corpo.reply_markup.inline_keyboard
    assert(teclado.length === 3, `esperava 3 linhas (2 opções + outro), veio ${teclado.length}`)
    assert(teclado[0][0].text === 'plano A', `primeira opção inesperada: "${teclado[0][0].text}"`)
    assert(teclado[0][0].callback_data === 'p|42|o0', 'callback_data da primeira opção incorreto')
    assert(
      teclado[1][0].text === 'plano B · recomendada',
      `a recomendada deveria vir marcada, veio "${teclado[1][0].text}"`
    )
    assert(teclado[1][0].callback_data === 'p|42|o1', 'callback_data da segunda opção incorreto')
    assert(teclado[2][0].text === 'outro…', 'a última linha deveria ser "outro…"')
    assert(teclado[2][0].callback_data === 'p|42|outro', 'callback_data de "outro…" incorreto')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

// -------------------------------------- 5. callback_query chama aoResponder
await verificar('callback_query de uma opção chama aoResponder com o rótulo escolhido', async () => {
  const home = novoHomeFalso()
  try {
    escreverToken(home)
    escreverChat(home, 555)
    const { fetchImpl } = fetchFake({
      getUpdates: [
        [
          {
            update_id: 1,
            callback_query: { id: 'cb1', data: 'p|42|o1', message: { chat: { id: 555 } } }
          }
        ]
      ]
    })
    let recebida = null
    const svc = new TelegramService({
      baseDir: home,
      fetchImpl,
      aoResponder: (id, resposta) => {
        recebida = { id, resposta }
      }
    })
    // A pergunta precisa estar "aberta" no serviço para ele saber o rótulo
    // por trás do índice — o mesmo `enviarDecisao` que a mandou de verdade.
    await svc.enviarDecisao({ id: '42', apelido: 'dkt', texto: 'qual caminho?', opcoes: ['plano A', 'plano B'] })
    await svc.cicloDeAtualizacoes()

    assert(recebida, 'aoResponder deveria ter sido chamado')
    assert(recebida.id === '42', `id inesperado: ${recebida.id}`)
    assert(recebida.resposta.tipo === 'pergunta', 'tipo deveria ser "pergunta"')
    assert(recebida.resposta.apelido === 'dkt', 'apelido deveria ser "dkt"')
    assert(recebida.resposta.opcao === 'plano B', `opção inesperada: "${recebida.resposta.opcao}"`)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

// -------------------------------------- 6. "outro…" + texto livre
await verificar('"outro…" seguido de uma mensagem de texto chama aoResponder com esse texto', async () => {
  const home = novoHomeFalso()
  try {
    escreverToken(home)
    escreverChat(home, 555)
    const atualizacoes = [
      [{ update_id: 1, callback_query: { id: 'cb2', data: 'p|43|outro', message: { chat: { id: 555 } } } }],
      [{ update_id: 2, message: { chat: { id: 555 }, text: 'quero adiar para amanhã' } }]
    ]
    let chamada = 0
    const fetchImpl = async (url, init) => {
      const metodo = metodoDaUrl(url)
      if (metodo === 'getUpdates') {
        const lote = atualizacoes[chamada] ?? []
        chamada++
        return respostaOk(lote)
      }
      return respostaOk({})
    }
    let recebida = null
    const svc = new TelegramService({
      baseDir: home,
      fetchImpl,
      aoResponder: (id, resposta) => {
        recebida = { id, resposta }
      }
    })
    await svc.enviarDecisao({ id: '43', apelido: 'dkt', texto: 'confirma?' })
    await svc.cicloDeAtualizacoes() // recebe o clique em "outro…"
    assert(!recebida, 'ainda não deveria ter respondido — só pediu o texto livre')
    await svc.cicloDeAtualizacoes() // recebe a mensagem de texto livre

    assert(recebida, 'aoResponder deveria ter sido chamado depois do texto livre')
    assert(recebida.id === '43', `id inesperado: ${recebida.id}`)
    assert(recebida.resposta.texto === 'quero adiar para amanhã', `texto inesperado: "${recebida.resposta.texto}"`)
    assert(recebida.resposta.opcao === undefined, '"outro…" não deveria carregar opção')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

// -------------------------------------------- 7. backoff cresce até 30s
await verificar('backoff exponencial: dobra a cada erro até o teto de 30s', async () => {
  const home = novoHomeFalso()
  try {
    escreverToken(home)
    const fetchImpl = async () => {
      throw new Error('rede fora do ar')
    }
    const { esperar, esperas } = esperarFalso()
    const svc = new TelegramService({ baseDir: home, fetchImpl, esperar, aoResponder: () => {} })

    const backoffs = []
    for (let i = 0; i < 6; i++) {
      await svc.cicloDeAtualizacoes()
      backoffs.push(svc.backoffAtualMs())
    }
    assert(
      backoffs.every((v, i) => (i === 0 ? true : v >= backoffs[i - 1])),
      `backoff deveria só crescer (ou ficar no teto): ${backoffs.join(', ')}`
    )
    assert(backoffs[backoffs.length - 1] === 30_000, `esperava o teto de 30000ms, veio ${backoffs.at(-1)}`)
    assert(Math.max(...backoffs) === 30_000, 'nunca deveria passar de 30000ms')
    // A ESPERA de cada volta usa o backoff de ANTES de dobrar — a primeira é 1000ms.
    assert(esperas[0] === 1000, `a primeira espera deveria ser 1000ms, veio ${esperas[0]}`)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

rmSync(DIST_TESTE, { recursive: true, force: true })

console.log(falhou ? `\n${falhou} verificação(ões) falharam` : '\nOK: telegram íntegro')
process.exit(falhou ? 1 : 0)
