#!/usr/bin/env node
/**
 * TESTE SECO da cabine (etapa 9.2, Fase 3 do G.9 — docs/G9-CABINE.md).
 *
 * Seco quer dizer: nenhuma VPS é tocada, nenhum SSH de verdade acontece,
 * nenhum Chromium é aberto. O que este teste prova é o CLIENTE
 * (`src/main/cabine.ts`, a classe `CabineService`) contra um daemon FALSO —
 * um `http.Server` de verdade, em 127.0.0.1, que imita o contrato HTTP de
 * `ponte/cabine.mjs` sem Playwright nenhum por trás. `CabineService` aceita
 * um `chamar` injetado exatamente para isto: em produção ele fala por SSH
 * (ver o comentário de topo de `cabine.ts` sobre por quê), aqui ele fala
 * HTTP direto com o daemon falso, sem passar pelo SSH nem pelo token — a
 * mecânica de SSH em si (o hop que só existe pela regra "o token nunca sai
 * da VPS") é provada AO VIVO no relatório da etapa, com `curl` de verdade
 * pela VPS, não aqui.
 *
 * `src/main/cabine.ts` e `src/main/segredo.ts` não têm dependência de
 * Electron, então bundlamos os dois com esbuild (mesmo padrão de
 * `testar-envelope.mjs`/`testar-persona.mjs`) e importamos o bundle.
 *
 * Desde a Fase 7a do G.9 (docs/G9-CABINE.md, 2026-09-09) `CabineService` não
 * decide mais COMO confirmar um clique perigoso — só reporta
 * `precisaConfirmacao` e devolve (ver o comentário da classe em cabine.ts).
 * Quem faz a pergunta ao Jean e repete a chamada com `confirmado: true` é
 * `criarFerramentasCabine` (ferramentasCabine.ts), que por sua vez recebe um
 * `confirmar` diferente por hospedeiro — isso é testado em
 * `scripts/testar-conversa.mjs` (lado da VPS) e pelo uso real no app (lado
 * do PC). Aqui o alvo continua sendo só o CONTRATO deste cliente com o
 * daemon, então `confirmacoes.ts` não precisa mais entrar no bundle.
 *
 * O que ele prova, em ordem (um item por entrega do pedido):
 *
 *  1. Token errado: o daemon falso recusa (401), e `CabineService` repassa
 *     `ok:false` em vez de travar ou lançar.
 *  2. `ver_cabine`/`CabineService.ver()` devolve a imagem (base64 + mimeType).
 *  3. `clicar({texto:'Enviar'})` reporta `precisaConfirmacao` sem clicar;
 *     chamando de novo com `confirmado: true` completa o clique.
 *  4. `digitar("senha: abc123")` é recusado — a heurística de segredo roda
 *     no daemon (aqui, no falso), não no cliente.
 *  5. A heurística de segredo (`pareceSegredo`, `src/main/segredo.ts`) em 6
 *     casos: 3 que devem recusar, 3 que não devem.
 *
 * Rode com `npm run test:cabine`.
 */
import { buildSync } from 'esbuild'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

/** Bundla um .ts do main num .mjs isolado — mesma técnica de `testar-persona.mjs`. */
function bundlar(entrada, externos = []) {
  const dir = mkdtempSync(join(DIST_TESTE, 'cabine-'))
  const outfile = join(dir, 'bundle.mjs')
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: [...externos, ...EXTERNOS_DE_TESTE],
    outfile
  })
  return outfile
}

const { CabineService } = await import(pathToFileURL(bundlar('src/main/cabine.ts')).href)
const { pareceSegredo } = await import(pathToFileURL(bundlar('src/main/segredo.ts')).href)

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

// ------------------------------------------------------- 5. heurística de segredo
// (medido primeiro — não depende do daemon falso, e se a heurística mentir,
// os testes 3/4 abaixo também mentiriam sobre o motivo.)
const CASOS_SEGREDO = [
  { texto: 'senha: minhaSenha123', deveRecusar: true, rotulo: 'padrão "senha: valor"' },
  { texto: 'sk-ant-abcdef0123456789ABCD', deveRecusar: true, rotulo: 'chave de API' },
  { texto: '-----BEGIN RSA PRIVATE KEY-----', deveRecusar: true, rotulo: 'chave privada' },
  { texto: '4111 1111 1111 1111', deveRecusar: true, rotulo: 'número de cartão' },
  { texto: 'bom dia, tudo bem?', deveRecusar: false, rotulo: 'saudação comum' },
  { texto: 'a reunião é às 15h de amanhã', deveRecusar: false, rotulo: 'frase de agenda' }
]
for (const c of CASOS_SEGREDO) {
  verificar(`pareceSegredo: ${c.rotulo}`, () => {
    const r = pareceSegredo(c.texto)
    assert(
      c.deveRecusar ? r !== null : r === null,
      `esperava ${c.deveRecusar ? 'recusa' : 'passar'}, veio ${JSON.stringify(r)}`
    )
  })
}

// -------------------------------------------------------------- o daemon falso
//
// Imita só o suficiente do contrato de `ponte/cabine.mjs` para os testes 1-4
// — não é o daemon de verdade, é um dublê (mesmo espírito do dublê de `ssh`
// em `testar-ambientes.mjs`).
const TOKEN_TESTE = 'token-de-teste-nao-e-segredo-real'
const IMAGEM_FALSA_BASE64 = Buffer.from('imagem-jpeg-de-mentira').toString('base64')

const servidor = createServer((req, res) => {
  const auth = req.headers.authorization || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (token !== TOKEN_TESTE) {
    res.writeHead(401, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: false, erro: 'token inválido' }))
    return
  }
  let corpoBruto = ''
  req.on('data', (d) => (corpoBruto += d))
  req.on('end', () => {
    let corpo = {}
    try {
      corpo = corpoBruto ? JSON.parse(corpoBruto) : {}
    } catch {
      // corpo vazio/malformado vira {} — os testes abaixo não exercitam isto.
    }
    const rota = (req.url || '/').replace(/^\/+/, '')
    res.writeHead(200, { 'Content-Type': 'application/json' })

    if (rota === 'ver') {
      res.end(JSON.stringify({ ok: true, imagemBase64: IMAGEM_FALSA_BASE64, mimeType: 'image/jpeg', largura: 1600, altura: 900 }))
      return
    }
    if (rota === 'clicar') {
      if (corpo.texto === 'Enviar' && !corpo.confirmado) {
        res.end(JSON.stringify({ ok: true, precisaConfirmacao: true, alvo: 'Enviar' }))
        return
      }
      res.end(JSON.stringify({ ok: true, mensagem: `Cliquei em "${corpo.texto ?? corpo.seletor ?? ''}".` }))
      return
    }
    if (rota === 'digitar') {
      const suspeita = pareceSegredo(String(corpo.texto ?? ''))
      if (suspeita) {
        res.end(JSON.stringify({ ok: false, erro: `recusei digitar isso porque ${suspeita.motivo}.` }))
        return
      }
      res.end(JSON.stringify({ ok: true, mensagem: `Digitei ${String(corpo.texto ?? '').length} caracteres.` }))
      return
    }
    if (rota === 'estado') {
      res.end(JSON.stringify({ ok: true, url: 'about:blank', titulo: '', ociosoDesdeMs: 0 }))
      return
    }
    res.end(JSON.stringify({ ok: false, erro: `rota não implementada no dublê: ${rota}` }))
  })
})

await new Promise((resolveListen) => servidor.listen(0, '127.0.0.1', resolveListen))
const PORTA = servidor.address().port

/** `chamar` injetado — HTTP direto com o daemon falso, no lugar do SSH real. */
function criarChamar(token) {
  return async (rota, corpo) => {
    const resp = await fetch(`http://127.0.0.1:${PORTA}/${rota}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo ?? {})
    })
    return await resp.json()
  }
}

const eventosEmitidos = []
function criarServico(token) {
  return new CabineService({
    log: { write: () => {} },
    emit: (evt) => eventosEmitidos.push(evt),
    chamar: criarChamar(token)
  })
}

try {
  // --------------------------------------------------------- 1. token errado
  await verificarAsync('token errado: a cabine recusa e o cliente não trava', async () => {
    const cabine = criarServico('token-errado-de-proposito')
    const r = await cabine.estado()
    assert(r.ok === false, 'CabineService deveria repassar ok:false com token errado')
  })

  // ------------------------------------------------------------- 2. ver
  await verificarAsync('ver_cabine (CabineService.ver): devolve a imagem', async () => {
    const cabine = criarServico(TOKEN_TESTE)
    const r = await cabine.ver()
    assert(r.ok === true, `esperava ok:true, veio ${JSON.stringify(r)}`)
    assert(r.base64 === IMAGEM_FALSA_BASE64, 'o base64 devolvido não é o que o daemon falso mandou')
    assert(r.mimeType === 'image/jpeg', `mimeType inesperado: ${r.mimeType}`)
  })

  // -------------------------------------------------- 3. clicar + confirmação
  //
  // Desde a Fase 7a (2026-09-09) `CabineService.clicar` não decide mais COMO
  // perguntar ao Jean — só reporta `precisaConfirmacao` e devolve na hora,
  // sem promessa pendurada em evento nenhum. Quem pergunta e repete com
  // `confirmado: true` é `criarFerramentasCabine` (testado em
  // `scripts/testar-conversa.mjs`); aqui o alvo é só o contrato com o daemon.
  await verificarAsync('clicar {texto:"Enviar"}: reporta precisaConfirmacao sem clicar', async () => {
    const cabine = criarServico(TOKEN_TESTE)
    const r = await cabine.clicar({ texto: 'Enviar' })
    assert(r.ok === true, `esperava ok:true (a chamada em si não falhou), veio ${JSON.stringify(r)}`)
    assert(r.precisaConfirmacao === true, 'deveria reportar precisaConfirmacao')
    assert(r.alvoTexto === 'Enviar', `alvoTexto inesperado: ${r.alvoTexto}`)
  })

  await verificarAsync('clicar {texto:"Enviar"}, confirmado: completa o clique', async () => {
    const cabine = criarServico(TOKEN_TESTE)
    const r = await cabine.clicar({ texto: 'Enviar' }, true)
    assert(r.ok === true, `esperava ok:true, veio ${JSON.stringify(r)}`)
    assert(!r.precisaConfirmacao, 'já confirmado não deveria pedir de novo')
    assert(/Enviar/.test(r.mensagem), `mensagem não confirma o clique: ${r.mensagem}`)
  })

  // ---------------------------------------------------------- 4. digitar segredo
  await verificarAsync('digitar "senha: abc123" é recusado', async () => {
    const cabine = criarServico(TOKEN_TESTE)
    const r = await cabine.digitar('senha: abc123')
    assert(r.ok === false, `esperava recusa, veio ${JSON.stringify(r)}`)
    assert(/senha/.test(r.mensagem), `a mensagem de recusa deveria mencionar o motivo: ${r.mensagem}`)
  })

  await verificarAsync('digitar um texto comum passa', async () => {
    const cabine = criarServico(TOKEN_TESTE)
    const r = await cabine.digitar('bom dia')
    assert(r.ok === true, `esperava ok:true, veio ${JSON.stringify(r)}`)
  })
} finally {
  // `await` no fechamento (e não um `.close()` solto): encerrar o processo
  // com o servidor ainda soltando sockets keep-alive do `fetch` embutido do
  // Node derrubou o processo com um assert do libuv no Windows, achado ao
  // vivo escrevendo este teste — fechar e ESPERAR antes de sair evita a
  // corrida entre o `close()` e a saída do processo.
  await new Promise((resolveClose) => servidor.close(resolveClose))
  rmSync(DIST_TESTE, { recursive: true, force: true })
}

console.log(falhou ? `\n${falhou}/${total} falharam` : `\nOK — ${total}/${total} (cabine)`)
// `exitCode` em vez de `process.exit()`: deixa o processo terminar sozinho
// quando não houver mais nada prendendo o loop de eventos — mesmo motivo do
// `await` no `close()` acima.
process.exitCode = falhou ? 1 : 0
