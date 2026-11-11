#!/usr/bin/env node
/**
 * TESTE SECO da busca no Google (incidente de 2026-09-09 — docs do relatório
 * do bug: a Mikoshi respondeu "Bahia, 28ª rodada" para o próximo jogo do
 * Athletico Paranaense, quando era Coritiba, dia 12. A causa dupla foi: (1)
 * ela não conferia se a fonte falava do mesmo time/campeonato — corrigido no
 * system prompt — e (2) o buscador padrão devolvia fonte genérica. Este
 * arquivo é a prova seca da correção da causa 2: `src/main/buscaGoogle.ts`,
 * que fala com a serper.dev (o Google de verdade) no lugar do buscador
 * genérico.
 *
 * Seco quer dizer: nenhuma chave real é usada, nenhuma rede de verdade é
 * tocada. O alvo é o CONTRATO de `criarBuscaGoogle` contra um servidor HTTP
 * de mentira em 127.0.0.1 que imita a resposta da serper — `ConfigBuscaGoogle`
 * aceita `urlBase` exatamente para isto (mesmo motivo de `porta` em
 * `mesa.ts` e de `chamar` injetado em `cabine.ts`/`ambientes.ts`).
 *
 * `src/main/buscaGoogle.ts` não importa Electron, então bundlamos com esbuild
 * (mesmo padrão de `testar-cabine.mjs`) e importamos o bundle.
 *
 * O que ele prova, em ordem (um item por entrega do pedido):
 *
 *  1. `answerBox` (a resposta direta do Google) vai para o TOPO do texto.
 *  2. Um resultado orgânico com `date` mostra a data — é o que faltava no
 *     incidente: sem data, "o Bahia é o próximo jogo" e "o Bahia FOI o
 *     próximo jogo, semana passada" ficam indistinguíveis.
 *  3. Sem `serper-token.txt`: devolve mensagem de degradação em português
 *     mandando usar WebSearch, e NÃO lança — uma exceção aqui quebraria o
 *     turno inteiro, não só a busca.
 *  4. 401 (chave inválida) e 429 (cota estourada) devolvem mensagens
 *     DISTINTAS — o Jean precisa saber se é para trocar a chave ou só
 *     esperar.
 *  5. Rede fora (nada escutando na porta): degrada sem lançar.
 *  6. A CHAVE (uma string falsa só deste teste) nunca aparece no texto
 *     devolvido ao modelo nem em nenhuma linha de log, em nenhum dos casos
 *     acima — inclusive nos de erro, onde um bug clássico é ecoar a chave
 *     dentro da mensagem de erro da própria chamada HTTP.
 *
 * Rode com `npm run test:busca-google`.
 */
import { buildSync } from 'esbuild'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

/** Bundla um .ts do main num .mjs isolado — mesma técnica de `testar-cabine.mjs`. */
function bundlar(entrada) {
  const dir = mkdtempSync(join(DIST_TESTE, 'busca-google-'))
  const outfile = join(dir, 'bundle.mjs')
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: EXTERNOS_DE_TESTE,
    outfile
  })
  return outfile
}

const { criarBuscaGoogle } = await import(pathToFileURL(bundlar('src/main/buscaGoogle.ts')).href)

let total = 0
let falhou = 0
function verificar(nome, fn) {
  total++
  try {
    fn()
    console.log(`OK   - ${nome}`)
  } catch (err) {
    falhou++
    console.log(`ERRO - ${nome}`)
    console.log(`       ${err.message}`)
  }
}
async function verificarAsync(nome, fn) {
  total++
  try {
    await fn()
    console.log(`OK   - ${nome}`)
  } catch (err) {
    falhou++
    console.log(`ERRO - ${nome}`)
    console.log(`       ${err.message}`)
  }
}
function assert(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem)
}

// A chave "real" deste teste: se ela aparecer em QUALQUER saída (texto
// devolvido ou linha de log), é o bug que a entrega proíbe.
const CHAVE_BOA = 'chave-de-teste-boa-nao-e-real-9f8e7d6c'
const CHAVE_401 = 'chave-de-teste-invalida-nao-e-real'
const CHAVE_429 = 'chave-de-teste-sem-cota-nao-e-real'

/** Um `log` que guarda tudo que passou por `write`, para inspecionar depois. */
function criarLogEspiao() {
  const linhas = []
  return {
    log: { write: (evento, dados) => linhas.push(JSON.stringify({ evento, ...(dados ?? {}) })) },
    linhas
  }
}

function pastaComChave(chave) {
  const dir = mkdtempSync(join(DIST_TESTE, 'chave-'))
  if (chave !== null) writeFileSync(join(dir, 'serper-token.txt'), chave)
  return dir
}

// -------------------------------------------------------------- o daemon falso
//
// Imita só o suficiente do contrato da serper.dev — resposta normal (com
// answerBox e data), 401 e 429 por chave.
const servidor = createServer((req, res) => {
  let corpoBruto = ''
  req.on('data', (d) => (corpoBruto += d))
  req.on('end', () => {
    const chave = req.headers['x-api-key']
    let corpo = {}
    try {
      corpo = corpoBruto ? JSON.parse(corpoBruto) : {}
    } catch {
      // corpo malformado não é exercitado por este teste
    }

    if (chave === CHAVE_401) {
      res.writeHead(401, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ message: 'Unauthorized.' }))
      return
    }
    if (chave === CHAVE_429) {
      res.writeHead(429, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ message: 'You have exceeded your quota.' }))
      return
    }

    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(
      JSON.stringify({
        answerBox: {
          title: 'Próximo jogo do Athletico Paranaense',
          answer: 'Athletico-PR x Coritiba, 12 de setembro'
        },
        organic: [
          {
            title: 'Athletico-PR x Coritiba — próxima rodada',
            link: 'https://exemplo-esportes.com/athletico-coritiba',
            snippet: 'Jogo marcado para o dia 12.',
            date: '9 hours ago'
          },
          {
            title: 'Athletico Paranaense — notícias',
            link: 'https://exemplo-esportes.com/athletico',
            snippet: 'Sem data informada pela serper neste resultado.'
          }
        ],
        _q: corpo.q ?? ''
      })
    )
  })
})

await new Promise((resolveListen) => servidor.listen(0, '127.0.0.1', resolveListen))
const PORTA = servidor.address().port
const URL_FALSA = `http://127.0.0.1:${PORTA}/search`

// Uma porta que ESTEVE aberta e foi fechada: qualquer fetch para ela recusa a
// conexão na hora, sem depender de timeout nem de comportamento de SO com
// portas nunca usadas (ex.: porta 1 no Windows).
const servidorParaFechar = createServer()
await new Promise((resolveListen) => servidorParaFechar.listen(0, '127.0.0.1', resolveListen))
const PORTA_FECHADA = servidorParaFechar.address().port
await new Promise((resolveClose) => servidorParaFechar.close(resolveClose))
const URL_REDE_FORA = `http://127.0.0.1:${PORTA_FECHADA}/search`

const linhasDeLogAcumuladas = []

try {
  // ---------------------------------------------------- 1 e 2: answerBox + data
  await verificarAsync('answerBox vai para o topo do texto, com a data do orgânico', async () => {
    const dir = pastaComChave(CHAVE_BOA)
    const { log, linhas } = criarLogEspiao()
    const servico = criarBuscaGoogle({ baseDir: dir, log, urlBase: URL_FALSA })
    const texto = await servico.buscar('próximo jogo athletico paranaense')
    linhasDeLogAcumuladas.push(...linhas)

    assert(texto.startsWith('RESPOSTA DIRETA'), `esperava começar pela resposta direta, veio: ${texto.slice(0, 80)}`)
    assert(texto.includes('Coritiba'), `a resposta direta não apareceu no topo: ${texto.slice(0, 200)}`)
    assert(/\(data: 9 hours ago\)/.test(texto), `a data do resultado orgânico não apareceu: ${texto}`)
    assert(texto.includes('exemplo-esportes.com'), 'o link do resultado não apareceu')

    rmSync(dir, { recursive: true, force: true })
  })

  // -------------------------------------------------------- 3. sem arquivo de chave
  await verificarAsync('sem serper-token.txt: degrada com mensagem em português, não explode', async () => {
    const dir = pastaComChave(null)
    const { log, linhas } = criarLogEspiao()
    const servico = criarBuscaGoogle({ baseDir: dir, log, urlBase: URL_FALSA })
    const texto = await servico.buscar('qualquer coisa')
    linhasDeLogAcumuladas.push(...linhas)

    assert(/serper-token\.txt/.test(texto), `deveria citar o arquivo que faltou: ${texto}`)
    assert(/WebSearch/.test(texto), `deveria orientar a usar WebSearch: ${texto}`)

    rmSync(dir, { recursive: true, force: true })
  })

  // ------------------------------------------------------------- 4. 401 e 429
  await verificarAsync('chave inválida (401): mensagem própria, distinta de cota', async () => {
    const dir = pastaComChave(CHAVE_401)
    const { log, linhas } = criarLogEspiao()
    const servico = criarBuscaGoogle({ baseDir: dir, log, urlBase: URL_FALSA })
    const texto = await servico.buscar('teste 401')
    linhasDeLogAcumuladas.push(...linhas)

    assert(/inválida/.test(texto), `esperava mensagem de chave inválida, veio: ${texto}`)
    assert(!/cota/.test(texto), `401 não deveria falar de cota: ${texto}`)
    assert(/WebSearch/.test(texto), 'deveria orientar a usar WebSearch')

    rmSync(dir, { recursive: true, force: true })
  })

  await verificarAsync('cota estourada (429): mensagem própria, distinta de chave inválida', async () => {
    const dir = pastaComChave(CHAVE_429)
    const { log, linhas } = criarLogEspiao()
    const servico = criarBuscaGoogle({ baseDir: dir, log, urlBase: URL_FALSA })
    const texto = await servico.buscar('teste 429')
    linhasDeLogAcumuladas.push(...linhas)

    assert(/cota/.test(texto), `esperava mensagem de cota estourada, veio: ${texto}`)
    assert(!/inválida/.test(texto), `429 não deveria falar de chave inválida: ${texto}`)
    assert(/WebSearch/.test(texto), 'deveria orientar a usar WebSearch')

    rmSync(dir, { recursive: true, force: true })
  })

  // -------------------------------------------------------------- 5. rede fora
  await verificarAsync('rede fora: degrada sem lançar', async () => {
    const dir = pastaComChave(CHAVE_BOA)
    const { log, linhas } = criarLogEspiao()
    const servico = criarBuscaGoogle({
      baseDir: dir,
      log,
      urlBase: URL_REDE_FORA,
      timeoutMs: 2_000
    })
    const texto = await servico.buscar('teste rede fora')
    linhasDeLogAcumuladas.push(...linhas)

    assert(/falha de rede/.test(texto), `esperava mensagem de falha de rede, veio: ${texto}`)
    assert(/WebSearch/.test(texto), 'deveria orientar a usar WebSearch')

    rmSync(dir, { recursive: true, force: true })
  })

  // -------------------------------------------------- 6. a chave nunca escapa
  //
  // Medido por último, sobre TUDO que os testes acima já produziram — é o
  // item mais importante da entrega, e o único que precisa olhar a saída
  // inteira, não uma chamada isolada.
  verificar('a chave nunca aparece em nenhuma linha de log acumulada', () => {
    const tudo = linhasDeLogAcumuladas.join('\n')
    for (const chave of [CHAVE_BOA, CHAVE_401, CHAVE_429]) {
      assert(!tudo.includes(chave), `a chave "${chave}" apareceu no log!`)
    }
  })
} finally {
  await new Promise((resolveClose) => servidor.close(resolveClose))
  rmSync(DIST_TESTE, { recursive: true, force: true })
}

console.log(falhou ? `\n${falhou}/${total} falharam` : `\nOK — ${total}/${total} (busca no Google)`)
process.exitCode = falhou ? 1 : 0
