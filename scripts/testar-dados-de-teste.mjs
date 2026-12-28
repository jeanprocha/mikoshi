#!/usr/bin/env node
/**
 * Teste da linha de comando dos dados de teste (`ponte/dados-de-teste.mjs`), contra uma casa e uma web de mentira (sem rede e sem banco).
 *
 * Rode com `node scripts/testar-dados-de-teste.mjs`.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const importar = (p) => import(pathToFileURL(resolve(p)).href)
const CLI = resolve('ponte/dados-de-teste.mjs')
const D = await importar('ponte/dados-de-teste.mjs')
const M = await importar('ponte/mcp-da-mikoshi.mjs')
const A = await importar('ponte/mcp-ambiente.mjs')

let falhas = 0
let total = 0
function ok(nome, cond, detalhe) {
  total++
  if (cond) console.log(`OK   - ${nome}`)
  else {
    falhas++
    console.log(
      `FALHOU - ${nome}${detalhe !== undefined ? `\n         ${String(detalhe).slice(0, 900)}` : ''}`
    )
  }
}
const j = (v) => JSON.stringify(v)

const raiz = mkdtempSync(join(tmpdir(), 'dados-de-teste-'))
const casa = join(raiz, 'casa')
mkdirSync(join(casa, 'mikoshi-web'), { recursive: true })
writeFileSync(
  join(casa, 'mikoshi-web', 'projetos.json'),
  j([{ apelido: 'rein', pasta: '/proj/rein' }])
)

const CHAVE = 'c0de'.repeat(16)
const json = (corpo, status = 200) => new Response(j(corpo), { status })
let mundo
let chamadas = []
const zerar = () => {
  chamadas = []
  mundo = {
    qa: () => json({ existe: true, ficha: { podeCriarDados: true } }),
    vpn: { tipo: 'openvpn3', ligada: true },
    semTransacao: [],
    lote: (c) =>
      json({
        ok: true,
        resultado: {
          modo: c.gravar ? 'gravado' : 'previa',
          lote: 'a1b2c3d4',
          confere: true,
          comandos: c.comandos.map((x) => ({
            afetadas: x.linhasEsperadas,
            linhasEsperadas: x.linhasEsperadas,
            tabela: 'pagrec'
          })),
          ms: 40,
          alvo: 'HML_ · MariaDB · 10.9.8.7/c7hml',
          rede: []
        }
      })
  }
}
const fetchFn = async (url, init) => {
  const caminho = new URL(url).pathname.replace('/api/projetos/rein/', '')
  const corpo = init.body ? JSON.parse(init.body) : null
  chamadas.push({ metodo: init.method, caminho, corpo, chave: init.headers['x-mikoshi-chave'] })
  if (caminho === 'qa') return mundo.qa()
  if (caminho === 'vpn') return json(mundo.vpn)
  if (caminho === 'console-banco')
    return json({
      ok: true,
      vpn: mundo.vpn.tipo,
      ambientes: ['HML_', 'DEV_', 'HML_CORE_'].map((prefixo) => ({
        prefixo,
        tipo: 'mariadb',
        base: 'c7hml',
        pronto: true,
        escrita: prefixo !== 'HML_CORE_'
      }))
    })
  if (caminho === 'console-banco/consulta')
    return json({
      ok: true,
      resultado: { colunas: ['TABLE_NAME', 'ENGINE'], linhas: mundo.semTransacao, cortado: false }
    })
  if (caminho === 'console-banco/lote') return mundo.lote(corpo)
  return json({ erro: 'nao-encontrado', mensagem: `rota desconhecida: ${caminho}` }, 404)
}
const lotes = () => chamadas.filter((c) => c.caminho === 'console-banco/lote')
const base = {
  projeto: 'rein',
  card: 22641,
  ambiente: 'HML_',
  porque: 'Reabrir os títulos do teste do card para repetir a prova.',
  comandos: [
    { sql: "UPDATE pagrec SET status = 'aberto' WHERE id IN (1, 2)", linhasEsperadas: 2 },
    { sql: 'DELETE FROM pendencia WHERE id = 9', linhasEsperadas: 1 }
  ]
}
const rodar = async (mudanca = {}, preparar = () => {}) => {
  zerar()
  preparar()
  const entrada = { ...base, ...mudanca }
  return D.gravarDadosDeTeste({ home: casa, entrada, fetchFn, chaveDaConversa: () => CHAVE })
}
const recusou = (r, trecho) =>
  r.ok === false && trecho.test(r.erro) && /nada foi gravado/i.test(r.erro) && lotes().length === 0

// 1. a forma da entrada: nenhuma chamada sequer
const um = base.comandos[0]
for (const [nome, mudanca, trecho] of [
  ['sem card', { card: undefined }, /card:/],
  ['card que não é número', { card: '22641' }, /card:/],
  ['campo desconhecido', { gravar: true }, /campo desconhecido: gravar/],
  ['sem projeto', { projeto: '' }, /projeto:/],
  ['sem ambiente', { ambiente: undefined }, /ambiente:/],
  ['sem porquê', { porque: ' ' }, /porque:/],
  ['sem comandos', { comandos: [] }, /comandos:/],
  ['21 comandos', { comandos: Array(21).fill(um) }, /comandos:/],
  ['comando sem sql', { comandos: [{ linhasEsperadas: 1 }] }, /item 1: sql/],
  ['linhas zero', { comandos: [um, { ...um, linhasEsperadas: 0 }] }, /item 2: linhasEsperadas/],
  ['campo a mais no comando', { comandos: [{ ...um, tabelaInteira: true }] }, /tabelaInteira/],
  ['ensaio que não é booleano', { ensaio: 'sim' }, /ensaio:/]
]) {
  const r = await rodar(mudanca)
  ok(
    `forma, ${nome}: recusa sem chamar nada`,
    recusou(r, trecho) && chamadas.length === 0,
    j([r, chamadas])
  )
}

// 2 e 3. projeto e ambiente: nenhuma chamada
let r = await rodar({ projeto: 'nada' })
ok(
  'projeto desconhecido: recusa sem chamar nada',
  recusou(r, /projeto desconhecido/) && !chamadas.length,
  j(r)
)
for (const ambiente of ['PROD_', 'HML', 'DEV', 'hml_', 'X_HML_']) {
  r = await rodar({ ambiente })
  ok(
    `ambiente ${ambiente}: recusado aqui, sem chamada nenhuma`,
    recusou(r, /só grava em homologação/) && !chamadas.length,
    j(r)
  )
}

// 4. ficha de QA
for (const [nome, resposta] of [
  ['sem ficha', { existe: false }],
  ['podeCriarDados false', { existe: true, ficha: { podeCriarDados: false } }],
  ['sem o campo', { existe: true, ficha: {} }],
  ['campo em texto', { existe: true, ficha: { podeCriarDados: 'true' } }]
]) {
  r = await rodar({}, () => (mundo.qa = () => json(resposta)))
  ok(
    `ficha de QA, ${nome}: recusa dizendo onde liga`,
    recusou(r, /Configuração → QA/) && chamadas.length === 1,
    j([r, chamadas])
  )
}
r = await rodar({}, () => (mundo.qa = () => json({ erro: 'x', mensagem: 'quebrou' }, 500)))
ok('ficha de QA que não vem: recusa', recusou(r, /não devolveu a ficha de QA.*quebrou/), j(r))

// 5. VPN
r = await rodar({}, () => (mundo.vpn = { tipo: 'openvpn3', ligada: false }))
ok(
  'VPN desligada: recusa mandando ligar, sem ligar',
  recusou(r, /VPN de rein está desligada.*Ligar_VPN/) &&
    !chamadas.some((c) => c.caminho.startsWith('vpn/')),
  j([r, chamadas])
)

// 6. tabela sem transação, também no segundo comando
r = await rodar({}, () => (mundo.semTransacao = [['pendencia', 'MyISAM']]))
ok(
  'tabela sem transação no 2º comando: recusa e não chama o lote',
  recusou(r, /item 2:.*"pendencia".*não tem transação/),
  j(r)
)

// ensaio
r = await rodar({ ensaio: true })
ok(
  'ensaio que confere: chama com gravar false',
  r.ok && r.modo === 'previa' && r.confere === true && lotes()[0]?.corpo.gravar === false,
  j([r, lotes()])
)
r = await rodar({ ensaio: true }, () => {
  mundo.lote = () =>
    json({
      ok: true,
      resultado: {
        modo: 'previa',
        lote: 'ff',
        confere: false,
        comandos: [{ afetadas: 8, linhasEsperadas: 2, tabela: 'pagrec' }]
      }
    })
})
ok(
  'ensaio que não confere: ainda é sucesso, com os números',
  r.ok && r.confere === false && r.comandos[0].afetadas === 8,
  j(r)
)

// gravação
r = await rodar()
const [enviado] = lotes()
ok(
  'gravação: resposta só com o que a sessão precisa (sem o endereço do banco)',
  j(r) ===
    j({
      ok: true,
      modo: 'gravado',
      lote: 'a1b2c3d4',
      confere: true,
      comandos: [
        { afetadas: 2, linhasEsperadas: 2, tabela: 'pagrec' },
        { afetadas: 1, linhasEsperadas: 1, tabela: 'pagrec' }
      ]
    }),
  j(r)
)
ok(
  'gravação: um lote só, com gravar true, origem por-conta, card, porquê e a chave',
  lotes().length === 1 &&
    enviado.metodo === 'POST' &&
    enviado.chave === CHAVE &&
    j(enviado.corpo) ===
      j({
        prefixo: 'HML_',
        comandos: base.comandos,
        porque: base.porque,
        card: 22641,
        origem: 'por-conta',
        gravar: true
      }),
  j(enviado)
)
ok(
  'a lista das tabelas é lida uma vez só para o lote',
  chamadas.filter((c) => c.caminho === 'console-banco/consulta').length === 1,
  j(chamadas)
)
r = await rodar({ ambiente: 'DEV_' })
ok('DEV_ também grava', r.ok && lotes()[0].corpo.prefixo === 'DEV_', j(r))

// recusas da web
for (const [codigo, status] of [
  ['so-leitura', 409],
  ['lote-sem-suporte', 409],
  ['leitura-no-lote', 400],
  ['sem-where', 400],
  ['linhas-invalidas', 400],
  ['linhas-demais', 400],
  ['linhas-diferentes', 409],
  ['lote-desfeito', 409],
  ['banco', 502],
  ['vpn', 503]
]) {
  r = await rodar(
    {},
    () => (mundo.lote = () => json({ erro: codigo, mensagem: `recusa ${codigo}.` }, status))
  )
  ok(
    `web ${codigo}: ok false com o texto e o código, nada gravado`,
    r.ok === false && r.codigo === codigo && r.erro === `recusa ${codigo}. Nada foi gravado.`,
    j(r)
  )
}

// o que não se pode afirmar
const incerto = (x) =>
  x.ok === false &&
  /confira no banco.*antes de repetir/.test(x.erro) &&
  !/nada foi gravado/i.test(x.erro)
r = await rodar(
  {},
  () =>
    (mundo.lote = () =>
      json({ erro: 'gravacao-incerta', mensagem: 'Caiu no COMMIT: NÃO sei se gravou.' }, 502))
)
ok(
  'gravacao-incerta: manda conferir antes de repetir',
  incerto(r) && r.codigo === 'gravacao-incerta',
  j(r)
)
r = await rodar({}, () => {
  mundo.lote = () => {
    throw new Error(`conexão caiu ${CHAVE}`)
  }
})
ok(
  'web sem resposta na gravação: manda conferir, sem a chave no texto',
  incerto(r) && !r.erro.includes(CHAVE),
  j(r)
)
r = await rodar({}, () => (mundo.lote = () => new Response('<html>', { status: 502 })))
ok('5xx sem o código da rota: manda conferir', incerto(r), j(r))
r = await rodar({}, () => (mundo.lote = () => json({ ok: true })))
ok('200 sem confirmar o modo: manda conferir', incerto(r), j(r))
r = await rodar({ ensaio: true }, () => {
  mundo.lote = () => {
    throw new Error('conexão caiu')
  }
})
ok(
  'web sem resposta no ensaio: nada foi gravado',
  r.ok === false && /Nada foi gravado/.test(r.erro),
  j(r)
)
r = await rodar({}, () => (mundo.lote = () => json({}, 401)))
ok(
  'chave recusada: nada gravado',
  r.ok === false && /recusou a chave.*Nada foi gravado/is.test(r.erro),
  j(r)
)

// processo filho: a web de mentira entra por um --import que troca o fetch
const cofre = join(casa, 'acessos', '_web')
mkdirSync(cofre, { recursive: true })
writeFileSync(join(cofre, 'chave-do-claude-code'), CHAVE)
const preparo = join(raiz, 'web-de-mentira.mjs')
writeFileSync(
  preparo,
  `globalThis.fetch = async (url, init) => {
  const c = new URL(url).pathname.replace('/api/projetos/rein/', '')
  const corpo = c === 'qa' ? { existe: true, ficha: { podeCriarDados: true } }
    : c === 'console-banco' ? { ok: true, vpn: 'nenhuma', ambientes: [{ prefixo: 'HML_', tipo: 'mariadb', pronto: true, escrita: true }] }
    : c === 'console-banco/consulta' ? { ok: true, resultado: { linhas: [] } }
    : { ok: true, resultado: { modo: 'gravado', lote: 'abc', confere: true, comandos: JSON.parse(init.body).comandos.map((x) => ({ afetadas: x.linhasEsperadas, linhasEsperadas: x.linhasEsperadas, tabela: 't' })) } }
  return new Response(JSON.stringify(corpo), { status: 200 })
}
`
)
const filho = (entrada, argumentos = ['--home', casa]) => {
  const p = spawnSync(
    process.execPath,
    ['--import', pathToFileURL(preparo).href, CLI, ...argumentos],
    {
      input: entrada,
      encoding: 'utf8',
      timeout: 30_000
    }
  )
  const saida = p.stdout.split('\n').filter(Boolean)
  let dados = null
  try {
    dados = JSON.parse(saida[0])
  } catch {
    // fica null e o caso falha
  }
  return { codigo: p.status, saida, dados, erro: p.stderr }
}
let f = filho(`\uFEFF${j(base)}`)
ok(
  'CLI: uma linha JSON e código 0',
  f.codigo === 0 && f.saida.length === 1 && f.dados?.ok === true && f.dados.lote === 'abc',
  j(f)
)
for (const [nome, entrada, argumentos] of [
  ['recusa', j({ ...base, ambiente: 'PROD_' })],
  ['stdin que não é JSON', 'isto não é JSON'],
  ['argumento torto', j(base), ['--hmoe', casa]]
]) {
  f = filho(entrada, argumentos)
  ok(
    `CLI, ${nome}: uma linha JSON, código 2, sem pilha`,
    f.codigo === 2 &&
      f.saida.length === 1 &&
      f.dados?.ok === false &&
      /Nada foi gravado/.test(f.dados.erro) &&
      !/\n\s+at /.test(`${f.dados.erro}${f.erro}`),
    j(f)
  )
}

// a ferramenta MCP não mudou
const servidor = M.criarServidor(
  A.ferramentasDoAmbiente({ casa, fetchFn, chaveDaConversa: () => CHAVE })
)
const lista = await servidor.atender({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
ok(
  'Gravar_no_Banco segue anunciada com o cartão de permissão',
  lista.result.tools.find((t) => t.name === 'Gravar_no_Banco')?._meta?.[
    'anthropic/requiresUserInteraction'
  ] === true
)

rmSync(raiz, { recursive: true, force: true })
console.log(`\n${total - falhas}/${total} verificações passaram`)
process.exit(falhas ? 1 : 0)
