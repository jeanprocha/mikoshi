#!/usr/bin/env node
/**
 * `npm run test:ambiente-por-procuracao` — a atividade que roda numa INSTÂNCIA do executor (18/12/2026) lê o ambiente do cliente pela VPS.
 *
 * (1) o cliente do canal (`ponte/ambiente-por-procuracao.mjs`) contra um "executor de mentira" (um laço que lê `.acao-amb.json` e grava
 *     `.acao-amb-resultado.json`): a forma do pedido, o resultado tal qual, as falhas com o prefixo, o id errado, o tempo esgotado, a fila;
 * (2) `ambiente.mjs` sob e fora da instância: `sql` e `comando` pedem à VPS só quando `MIKOSHI_ACAO_BASE` existe; a CLI ignora a variável;
 * (3) as recusas cedo, ANTES do cartão (escrita, envio, plano, tela, preview, `chamar_api` com credencial, `dados_de_teste`), só na instância;
 * (4) `chegouAoServidor` com o prefixo novo;
 * (5) a linha do banco: `nomes` da ficha para a instância (sem NENHUM valor de segredo) e `nomes-do-ambiente.json` nos dois leitores.
 *
 * (10) lote B3a: a ESCRITA por procuração: `comandoEscrita` sob a instância, o cartão com `acao` e o id de volta (`perguntar()`), o texto do
 *      cartão e a CLI `escrita` / `escrita-de-prova` da VPS.
 * (11) lote B3b: o ENVIO de arquivos, os DADOS DE TESTE e o LEGADO por procuração: os três pedidos, os cartões (`acao`, impressão digital), a ferramenta
 *      `dados_de_teste` sob e fora da instância e a lógica do `ler_legado` extraída. (12) a CLI da VPS dos três, com um ssh de mentira.
 *
 * (13) lote B4: o PLANO de publicação por procuração (builds na instância, pedido `plano`, cartão com `acao`, a CLI `plano` e `plano-sem-cartao` da VPS);
 *      o fluxo inteiro da ferramenta (cartão, builds, VPS de mentira) está em `scripts/testar-publicacao-instancia.mjs`.
 *
 * (14) a leitura do card do Azure (função `card`, 21/12/2026): o pedido do canal, `lerCardPelaVps` (marcador trocado, `arquivo` absoluto, recusa da web com o
 *      mesmo código, transporte falho como `sem-acesso-pela-vps`) e as recusas locais. A CLI da VPS: `scripts/testar-card-pela-vps.mjs`; o executor: `testar-executor.mjs`.
 *
 * (15) o `chamar_api` pela VPS (função `api`, 22/12/2026): o pedido do canal e as recusas locais. (16) `chamarApi` numa instância: a rota para a VPS com um
 *      `pedir` falso (host do cliente vai, serviço local fica), a leitura da resposta, a falha de transporte, a numeração e o que lê `provas/qa` depois.
 *      A CLI da VPS: `scripts/testar-api-pela-vps.mjs`; o executor: `testar-executor.mjs`.
 *
 * Usa os bundles de `ponte/` (`npm test` os refaz antes; rodando só esta suíte, gere-os antes com `npm run build:ponte`).
 */
import { buildSync } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

let falhas = 0
let total = 0
function ok(nome, condicao, detalhe = '') {
  total++
  if (condicao) console.log(`  ✓ ${nome}`)
  else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 900).replace(/\n/g, '\n      ')}` : ''}`)
  }
}
const dormir = (ms) => new Promise((r) => setTimeout(r, ms))

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dirBundle = mkdtempSync(join(DIST_TESTE, 'ambiente-por-procuracao-'))
function compilar(entrada, nome) {
  const outfile = join(dirBundle, `${nome}.mjs`)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
  return import(pathToFileURL(outfile).href)
}

// A casa de mentira: o `homedir()` do processo (HOME) aponta para ela ANTES de importar `ambiente.mjs`, que lê `~/acessos` na carga.
const casa = mkdtempSync(join(tmpdir(), 'mikoshi-amb-procuracao-'))
process.env.HOME = casa
delete process.env.MIKOSHI_ACAO_BASE
delete process.env.AMBIENTE_ACESSOS_DIR
const BASE = join(casa, 'mikoshi-ponte', 'sessoes', 'chave-local')
const PEDIDO = `${BASE}.acao-amb.json`
const RESPOSTA = `${BASE}.acao-amb-resultado.json`
const PASTA = join(casa, 'projetos', 'reforma')
const PASTA_REPO = join(PASTA, 'Ctrle')
mkdirSync(join(PASTA, '.IA', 'environment'), { recursive: true })
mkdirSync(PASTA_REPO, { recursive: true })
writeFileSync(
  join(PASTA, '.IA', 'environment', 'ambientes.json'),
  JSON.stringify({ homologacao: { host: 'h-hml', pasta: '/var/www/hml', branchBase: 'homolog', escrita: true } })
)

const cliente = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ambiente-por-procuracao.mjs')).href)
const { pedirAoAmbientePelaVps, PREFIXO_SEM_ACESSO_PELA_VPS } = cliente
const ambientes = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ambientes.bundle.mjs')).href)
const amb = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ambiente.mjs')).href)
const arquiteta = await import(pathToFileURL(join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')).href)

/**
 * O executor de mentira: enquanto ligado, lê o pedido, avisa `aoPedido(pedido)` e grava a resposta que ele devolver (`null` = não responde),
 * apagando o pedido depois, como o executor de verdade. Devolve `{ parar, vistos }`.
 */
function executorDeMentira(aoPedido) {
  const vistos = []
  let rodando = true
  const laco = (async () => {
    while (rodando) {
      if (existsSync(PEDIDO)) {
        let pedido = null
        try {
          pedido = JSON.parse(readFileSync(PEDIDO, 'utf8'))
        } catch {
          // meio da gravação
        }
        if (pedido && !vistos.some((v) => v.id === pedido.id)) {
          vistos.push(pedido)
          const resposta = await aoPedido(pedido)
          if (resposta) {
            writeFileSync(`${RESPOSTA}.tmp`, JSON.stringify({ id: pedido.id, em: new Date().toISOString(), ...resposta }))
            renameSync(`${RESPOSTA}.tmp`, RESPOSTA)
            rmSync(PEDIDO, { force: true })
          }
        }
      }
      await dormir(15)
    }
  })()
  return { vistos, parar: async () => ((rodando = false), await laco) }
}
const limpar = () => {
  for (const f of [PEDIDO, RESPOSTA]) rmSync(f, { force: true })
}
const AMBIENTE = { MIKOSHI_ACAO_BASE: BASE }
const pedir = (extra = {}, opcoes = {}) =>
  pedirAoAmbientePelaVps({ funcao: 'sql', pastaProjeto: PASTA, nomeAmbiente: 'homologacao', texto: 'SELECT 1', ...extra }, { ambiente: AMBIENTE, casa, passoMs: 20, ...opcoes })

console.log('\n(1) o canal: a forma do pedido e o resultado tal qual')
{
  const ex = executorDeMentira(() => ({ ok: true, resultado: { ok: true, saida: 'id\n1', truncado: false, duracaoMs: 7 } }))
  const r = await pedir({}, { esperaMs: 5000 })
  await ex.parar()
  ok('o resultado volta exatamente como a função o devolveria na VPS', JSON.stringify(r) === JSON.stringify({ ok: true, saida: 'id\n1', truncado: false, duracaoMs: 7 }), JSON.stringify(r))
  const p = ex.vistos[0]
  ok('o pedido tem os campos do contrato, e só eles', JSON.stringify(Object.keys(p)) === JSON.stringify(['id', 'em', 'tipo', 'funcao', 'pasta', 'ambiente', 'texto', 'timeoutMs']), Object.keys(p).join(','))
  ok('tipo "ambiente", função "sql", texto e ambiente como pedidos, timeout de 240 s', p.tipo === 'ambiente' && p.funcao === 'sql' && p.texto === 'SELECT 1' && p.ambiente === 'homologacao' && p.timeoutMs === 240000, JSON.stringify(p))
  ok('a pasta vai RELATIVA à casa, com "/"', p.pasta === 'projetos/reforma', p.pasta)
  ok('o id é um uuid e `em` uma data ISO', /^[0-9a-f-]{36}$/.test(p.id) && !Number.isNaN(Date.parse(p.em)), `${p.id} ${p.em}`)
  ok('a resposta é apagada depois de lida e não sobra pedido nem temporário', !existsSync(RESPOSTA) && !existsSync(PEDIDO) && readdirSync(join(BASE, '..')).filter((n) => n.includes('.tmp-')).length === 0)
}
{
  // O modo do arquivo: o executor só pode estar lendo-o já gravado, então se mede com um pedido que fica parado (sem executor).
  limpar()
  const preso = pedir({ texto: 'SELECT secreto' }, { esperaMs: 400 })
  await dormir(150)
  const modo = existsSync(PEDIDO) ? statSync(PEDIDO).mode & 0o777 : null
  ok('o pedido é gravado em modo 600 (o texto pode ter dado de cliente)', modo === 0o600, String(modo?.toString(8)))
  await preso
}
{
  limpar()
  const ex = executorDeMentira((p) => ({ ok: true, resultado: { ok: true, saida: p.funcao, truncado: false, duracaoMs: 1 } }))
  const r = await pedir({ funcao: 'comando', pastaProjeto: PASTA_REPO, texto: 'git log -1' }, { esperaMs: 5000 })
  await ex.parar()
  ok('"comando" também: a função e a pasta de um repositório (projetos/reforma/Ctrle)', r.ok && r.saida === 'comando' && ex.vistos[0].pasta === 'projetos/reforma/Ctrle' && ex.vistos[0].funcao === 'comando', JSON.stringify(ex.vistos[0]))
}
{
  limpar()
  const ex = executorDeMentira(() => ({ ok: true, resultado: { ok: false, saida: 'recusado: sem LIMIT', truncado: true, duracaoMs: 3 } }))
  const r = await pedir({}, { esperaMs: 5000 })
  await ex.parar()
  ok('a recusa da guarda DA FUNÇÃO (resultado.ok false) passa sem o prefixo de acesso: ela rodou na VPS', r.ok === false && r.saida === 'recusado: sem LIMIT' && r.truncado === true && r.duracaoMs === 3, JSON.stringify(r))
}

console.log('\n(2) as falhas que NÃO são resultado da função levam o prefixo')
{
  limpar()
  const ex = executorDeMentira(() => ({ ok: false, saida: 'o projeto não é desta instância' }))
  const r = await pedir({}, { esperaMs: 5000 })
  await ex.parar()
  ok('recusa do executor: ok false e "sem acesso ao ambiente pela VPS: <motivo>"', r.ok === false && r.saida === `${PREFIXO_SEM_ACESSO_PELA_VPS}: o projeto não é desta instância` && r.truncado === false, JSON.stringify(r))
  ok('o prefixo é o mesmo do lado TypeScript (chegouAoServidor)', PREFIXO_SEM_ACESSO_PELA_VPS === ambientes.PREFIXO_SEM_ACESSO_PELA_VPS, `${PREFIXO_SEM_ACESSO_PELA_VPS} | ${ambientes.PREFIXO_SEM_ACESSO_PELA_VPS}`)
}
{
  limpar()
  const ex = executorDeMentira(() => ({ ok: false }))
  const r = await pedir({}, { esperaMs: 5000 })
  await ex.parar()
  ok('recusa sem motivo: o motivo dito é o de que faltou', r.ok === false && r.saida.startsWith(`${PREFIXO_SEM_ACESSO_PELA_VPS}: `) && r.saida.length > PREFIXO_SEM_ACESSO_PELA_VPS.length + 5, r.saida)
}
{
  limpar()
  const ex = executorDeMentira(() => ({ ok: true }))
  const r = await pedir({}, { esperaMs: 5000 })
  await ex.parar()
  ok('ok true sem `resultado` não vira sucesso', r.ok === false && r.saida.startsWith(PREFIXO_SEM_ACESSO_PELA_VPS), JSON.stringify(r))
}
{
  limpar()
  // Resposta de um pedido ANTIGO já no arquivo, e a certa só depois: a de outro id é ignorada (e fica onde está).
  writeFileSync(RESPOSTA, JSON.stringify({ id: 'de-outro-pedido', ok: true, resultado: { ok: true, saida: 'ERRADA', truncado: false, duracaoMs: 1 } }))
  const ex = executorDeMentira(async (p) => {
    await dormir(150)
    return { ok: true, resultado: { ok: true, saida: 'certa', truncado: false, duracaoMs: 2 } }
  })
  const t0 = Date.now()
  const r = await pedir({}, { esperaMs: 5000 })
  await ex.parar()
  ok('resposta com outro id é ignorada: espera a do pedido', r.ok && r.saida === 'certa' && Date.now() - t0 >= 140, JSON.stringify(r))
}
{
  limpar()
  const t0 = Date.now()
  const r = await pedir({}, { esperaMs: 400 })
  ok('tempo esgotado: o prefixo e "sem resposta em N s"', r.ok === false && r.saida.startsWith(`${PREFIXO_SEM_ACESSO_PELA_VPS}: sem resposta em `) && Date.now() - t0 >= 380, r.saida)
  ok('...e o pedido que ficou é removido (o executor, ao voltar, não rodaria uma leitura abandonada)', !existsSync(PEDIDO))
}
{
  const t0 = Date.now()
  const r = await pedirAoAmbientePelaVps({ funcao: 'sql', pastaProjeto: PASTA, nomeAmbiente: 'homologacao', texto: 'SELECT 1' }, { ambiente: {}, casa })
  ok('sem a variável: recusa e NADA gravado', r.ok === false && r.saida.startsWith(PREFIXO_SEM_ACESSO_PELA_VPS) && !existsSync(PEDIDO) && Date.now() - t0 < 200, JSON.stringify(r))
}

console.log('\n(3) recusa local, sem gravar nada')
{
  limpar()
  const fora = await pedir({ pastaProjeto: join(tmpdir(), 'projeto-fora-da-casa') }, { esperaMs: 300 })
  ok('pasta fora da casa: recusa e nada gravado', fora.ok === false && fora.saida.startsWith(PREFIXO_SEM_ACESSO_PELA_VPS) && /fora da casa/.test(fora.saida) && !existsSync(PEDIDO), JSON.stringify(fora))
  const propria = await pedir({ pastaProjeto: casa }, { esperaMs: 300 })
  ok('a própria casa não é pasta de projeto', propria.ok === false && /fora da casa/.test(propria.saida) && !existsSync(PEDIDO))
  const grande = await pedir({ texto: 'x'.repeat(61 * 1024) }, { esperaMs: 300 })
  ok('pedido de mais de 60 KB: recusa e nada gravado', grande.ok === false && /60 KB/.test(grande.saida) && !existsSync(PEDIDO), grande.saida)
  const limite = await pedir({ texto: 'x'.repeat(50 * 1024) }, { esperaMs: 200 })
  ok('50 KB ainda vai (o pedido só some pelo tempo, sem executor)', /sem resposta/.test(limite.saida), limite.saida)
}

console.log('\n(4) um pedido por vez: fila no processo e canal ocupado')
{
  limpar()
  const linha = []
  const amostras = []
  let ocupado = true
  const ex = executorDeMentira(async (p) => {
    linha.push(`pedido:${p.texto}`)
    if (p.texto === 'A') await dormir(350)
    linha.push(`resposta:${p.texto}`)
    return { ok: true, resultado: { ok: true, saida: p.texto, truncado: false, duracaoMs: 1 } }
  })
  // Um vigia lê o arquivo do pedido a cada 8 ms: enquanto A não é respondido o arquivo só pode ter o id de A.
  const vigia = (async () => {
    while (ocupado) {
      try {
        amostras.push(JSON.parse(readFileSync(PEDIDO, 'utf8')).texto)
      } catch {
        // sem arquivo agora
      }
      await dormir(8)
    }
  })()
  const [a, b, c] = await Promise.all([pedir({ texto: 'A' }, { esperaMs: 8000 }), pedir({ texto: 'B' }, { esperaMs: 8000 }), pedir({ texto: 'C' }, { esperaMs: 8000 })])
  ocupado = false
  await vigia
  await ex.parar()
  ok('três chamadas em paralelo, três resultados certos', a.saida === 'A' && b.saida === 'B' && c.saida === 'C', JSON.stringify([a, b, c]))
  ok('nunca dois pedidos ao mesmo tempo: cada um só nasce depois da resposta do anterior', linha.join(' ') === 'pedido:A resposta:A pedido:B resposta:B pedido:C resposta:C', linha.join(' '))
  const sequencia = amostras.filter((x, i) => i === 0 || x !== amostras[i - 1]).join('')
  // O vigia amostra a cada 8 ms: com a máquina cheia (a bateria em paralelo) o pedido curto do C passa sem ser visto. O que importa é a ORDEM:
  // nunca um dono que volta ou aparece fora de ordem; a prova de que os três rodaram, um por vez, é a `linha` acima.
  ok('o arquivo do pedido nunca trocou de dono no meio (A, depois B, depois C)', /^A?B?C?$/.test(sequencia) && sequencia.startsWith('A'), sequencia)
}
{
  limpar()
  // Um pedido de antes (ponte reiniciada) ocupa o canal: o novo NÃO é gravado por cima; passado o prazo o velho é removido.
  writeFileSync(PEDIDO, JSON.stringify({ id: 'velho', tipo: 'ambiente', funcao: 'sql', texto: 'SELECT velho' }))
  const r = await pedir({ texto: 'SELECT novo' }, { esperaMs: 300 })
  ok('com `.acao-amb.json` sem resposta no canal, o pedido novo não é gravado', r.ok === false && /pedido anterior/.test(r.saida) && !existsSync(PEDIDO), JSON.stringify(r))
  const ex = executorDeMentira(() => ({ ok: true, resultado: { ok: true, saida: 'depois', truncado: false, duracaoMs: 1 } }))
  const depois = await pedir({}, { esperaMs: 5000 })
  await ex.parar()
  ok('e o canal volta a servir na chamada seguinte', depois.ok && depois.saida === 'depois', JSON.stringify(depois))
  // Se o executor responde ao velho enquanto se espera, o canal libera e o novo segue.
  limpar()
  writeFileSync(PEDIDO, JSON.stringify({ id: 'velho', tipo: 'ambiente' }))
  const novo = pedir({ texto: 'SELECT novo' }, { esperaMs: 5000 })
  await dormir(120)
  rmSync(PEDIDO, { force: true })
  const ex2 = executorDeMentira(() => ({ ok: true, resultado: { ok: true, saida: 'seguiu', truncado: false, duracaoMs: 1 } }))
  const rn = await novo
  await ex2.parar()
  ok('o executor termina o velho (o apaga) e o novo vai em seguida', rn.ok && rn.saida === 'seguiu', JSON.stringify(rn))
}

console.log('\n(5) ambiente.mjs: sql e comando pedem à VPS só sob a instância')
{
  limpar()
  process.env.MIKOSHI_ACAO_BASE = BASE
  const ex = executorDeMentira((p) => ({ ok: true, resultado: { ok: true, saida: `via-vps:${p.funcao}:${p.texto}`, truncado: false, duracaoMs: 4 } }))
  const s = await amb.sql(PASTA, 'homologacao', 'SELECT 42')
  const c = await amb.comando(PASTA, 'homologacao', 'ls -la')
  await ex.parar()
  delete process.env.MIKOSHI_ACAO_BASE
  ok('sql() devolve o objeto da VPS', s.ok && s.saida === 'via-vps:sql:SELECT 42' && s.duracaoMs === 4, JSON.stringify(s))
  ok('comando() devolve o objeto da VPS', c.ok && c.saida === 'via-vps:comando:ls -la', JSON.stringify(c))
  ok('os dois pedidos têm a pasta relativa à casa', ex.vistos.every((p) => p.pasta === 'projetos/reforma'), JSON.stringify(ex.vistos.map((p) => p.pasta)))
}
{
  limpar()
  // Fora da instância nada muda: o caminho de sempre roda (aqui, sem `segredos.env`, a ficha do banco diz que não há) e nada é gravado.
  const s = await amb.sql(PASTA, 'homologacao', 'SELECT 1')
  const c = await amb.comando(PASTA, 'inexistente', 'ls')
  ok('sem MIKOSHI_ACAO_BASE: sql usa o caminho local (a mensagem é a de sempre, sem prefixo)', s.ok === false && !s.saida.startsWith(PREFIXO_SEM_ACESSO_PELA_VPS) && /não tem banco configurado/.test(s.saida), s.saida)
  ok('...e comando também (ambiente que não existe na ficha)', c.ok === false && /não existe em ambientes\.json/.test(c.saida), c.saida)
  ok('...sem gravar pedido nenhum', !existsSync(PEDIDO))
}
{
  limpar()
  process.env.MIKOSHI_ACAO_BASE = BASE
  const r = spawnSync(process.execPath, [join(process.cwd(), 'ponte', 'ambiente.mjs'), PASTA, 'sql', 'homologacao', 'SELECT', '1'], { encoding: 'utf8', timeout: 20_000, env: { ...process.env, HOME: casa, MIKOSHI_ACAO_BASE: BASE } })
  delete process.env.MIKOSHI_ACAO_BASE
  const linhas = (r.stdout ?? '').split('\n').filter(Boolean)
  let json = null
  try {
    json = JSON.parse(linhas[0])
  } catch {
    // sem JSON
  }
  ok('a CLI ignora MIKOSHI_ACAO_BASE: roda local (a ficha do banco diz que não há), não pede nada à VPS e não espera', json && /não tem banco configurado/.test(json.saida) && !existsSync(PEDIDO), `${r.stdout} ${r.stderr}`)
  ok('a CLI imprime UMA linha de JSON { ok, saida, truncado, duracaoMs } e sai com 1 quando falha', linhas.length === 1 && JSON.stringify(Object.keys(json)) === JSON.stringify(['ok', 'saida', 'truncado', 'duracaoMs']) && r.status === 1, `${r.status} ${r.stdout}`)
  const c = spawnSync(process.execPath, [join(process.cwd(), 'ponte', 'ambiente.mjs'), PASTA, 'comando', 'homologacao', 'ls', '-la'], { encoding: 'utf8', timeout: 20_000, env: { ...process.env, HOME: casa, MIKOSHI_ACAO_BASE: BASE } })
  const j2 = JSON.parse((c.stdout ?? '').split('\n').filter(Boolean)[0] ?? '{}')
  ok('"comando" na CLI: o texto é os argumentos juntos por espaço, e também roda local', typeof j2.saida === 'string' && !j2.saida.startsWith(PREFIXO_SEM_ACESSO_PELA_VPS) && !existsSync(PEDIDO), c.stdout)
}

console.log('\n(6) recusas cedo, só sob a instância')
const FRASE = 'esta atividade roda numa instância do notebook do dono'
{
  const antes = ambientes.recusaNaInstancia('escrever no servidor')
  ok('fora da instância o ajudante não recusa nada', antes === null && ambientes.recusadoNaInstancia('x') === null)
  const f = ambientes.recusaNaInstancia('escrever no servidor do cliente', { MIKOSHI_ACAO_BASE: BASE })
  ok('sob a instância: a frase diz onde roda, que LER funciona, que a ação só roda na VPS e o que fazer', f.startsWith(FRASE) && f.includes('consultar_ambiente') && f.includes('só roda numa atividade aberta na VPS') && /pendência para uma atividade na VPS/.test(f), f)
  ok('a frase diz que não é falta de configuração, e não manda o dono gravar valor nem configurar', /não é falta de configuração/i.test(f) && !/gravar os valores|Configuração →|segredos\.env/.test(f), f)
  ok('com o prefixo "recusado: " para quem decide por ele', ambientes.recusadoNaInstancia('x', { MIKOSHI_ACAO_BASE: BASE }).startsWith(`recusado: ${FRASE}`))
}
{
  // Fora da instância (sem a variável): a guarda de sempre, nada da regra nova.
  const e = amb.avaliarEscrita(PASTA, 'homologacao', 'chmod g+s storage/logs')
  const v = amb.avaliarEnvio(PASTA, 'homologacao', PASTA_REPO, '/var/www/hml/web/novo')
  ok('fora: avaliarEscrita e avaliarEnvio seguem a guarda (nenhum motivo da instância)', !String(e.motivo ?? '').includes(FRASE) && !String(v.motivo ?? '').includes(FRASE), `${e.motivo} | ${v.motivo}`)
  ok('fora: a escrita permitida continua ok', e.ok === true, JSON.stringify(e))
}
{
  process.env.MIKOSHI_ACAO_BASE = BASE
  try {
    const e = amb.avaliarEscrita(PASTA, 'homologacao', 'chmod g+s storage/logs')
    ok('B3a: avaliarEscrita NÃO recusa mais por ser instância: roda a guarda local (o cartão abre só para o que ela aceita)', e.ok === true && !JSON.stringify(e).includes(FRASE), JSON.stringify(e))
    const rec = amb.avaliarEscrita(PASTA, 'homologacao', 'cat .env')
    ok('...e a guarda local ainda recusa o que recusaria (sem cartão para ele)', rec.ok === false && !String(rec.motivo).includes(FRASE), JSON.stringify(rec))
    writeFileSync(join(PASTA_REPO, 'dist-a.txt'), 'conteudo')
    const v = amb.avaliarEnvio(PASTA, 'homologacao', PASTA_REPO, '/var/www/hml/web/novo')
    ok('B3b: avaliarEnvio NÃO recusa mais por ser instância: roda a guarda local (o cartão abre só para o que ela aceita)', v.ok === true && !JSON.stringify(v).includes(FRASE) && v.arquivos === 1, JSON.stringify(v))
    const vFora = amb.avaliarEnvio(PASTA, 'homologacao', join(casa, 'fora-do-projeto'), '/var/www/hml/web/novo')
    ok('...e a guarda local ainda recusa o que recusaria (origem fora do projeto, sem a frase da instância)', vFora.ok === false && !vFora.motivo.includes(FRASE), JSON.stringify(vFora))
    const pl = await amb.executarPlano(PASTA, 'homologacao', [{ tipo: 'comando', comando: 'chmod g+s storage/logs' }], [])
    ok('B4: executarPlano chamado direto numa instância recusa antes de rodar qualquer passo (o plano vai pela VPS: executarPlanoPelaVps)', pl.ok === false && pl.recusado === true && /executarPlano não roda direto numa atividade em instância do notebook/.test(pl.saida) && pl.passos.length === 0, JSON.stringify(pl).slice(0, 300))
    const av = amb.avaliarPlano(PASTA, 'homologacao', [{ tipo: 'comando', comando: 'chmod g+s storage/logs' }], [], [], {})
    ok('avaliarPlano NÃO recusa: o plano continua podendo ser avaliado e aprovado na instância', av.ok === true && !JSON.stringify(av).includes(FRASE), JSON.stringify(av).slice(0, 300))
    const ls = amb.avaliarLeitura(PASTA, 'homologacao', 'ls -la')
    ok('a LEITURA não é recusada (avaliarLeitura)', ls.ok === true, JSON.stringify(ls))
  } finally {
    delete process.env.MIKOSHI_ACAO_BASE
  }
}
{
  const nav = await compilar('src/main/navegador.ts', 'navegador')
  const antes = await nav.executarNaTela({ pastaDaAtividade: casa, apelido: 'reforma', navegadorMjs: 'x', urlInicial: 'http://127.0.0.1:1/' })
  ok('fora da instância executarNaTela segue as guardas de sempre (nenhuma frase da instância)', !String(antes.texto).includes(FRASE), antes.texto)
  process.env.MIKOSHI_ACAO_BASE = BASE
  const r = await nav.executarNaTela({ pastaDaAtividade: casa, apelido: 'reforma', navegadorMjs: 'x', urlInicial: 'http://127.0.0.1:1/' })
  delete process.env.MIKOSHI_ACAO_BASE
  ok('sob a instância executarNaTela já não recusa por ser instância (lote C: a prova vai à VPS); sem o projeto na chamada, falha SEM abrir nada e sem pasta', r.ok === false && r.recusada === true && !r.texto.includes(FRASE) && r.texto.includes(PREFIXO_SEM_ACESSO_PELA_VPS) && !r.pasta && (!existsSync(join(casa, 'provas')) || readdirSync(join(casa, 'provas')).length === 0), r.texto)
  process.env.MIKOSHI_ACAO_BASE = BASE
  const pv = await nav.executarNaTela({ pastaDaAtividade: casa, apelido: 'reforma', navegadorMjs: 'x', pastaDoProjeto: PASTA, urlInicial: 'http://127.0.0.1:47840/preview/abc/' })
  delete process.env.MIKOSHI_ACAO_BASE
  ok('sob a instância a prova do PREVIEW é recusada antes de abrir qualquer coisa, com a frase do preview', pv.ok === false && pv.recusada === true && pv.texto.startsWith('Recusado, nada foi aberto: prova de tela do preview ainda não roda a pedido de uma instância') && !pv.pasta, pv.texto)
}
{
  const prev = await compilar('src/main/preview.ts', 'preview')
  const pastaAtv = mkdtempSync(join(casa, 'atv-'))
  process.env.MIKOSHI_ACAO_BASE = BASE
  const r1 = await prev.subirPreview({ config: { comando: 'echo MIKOSHI-PREVIEW', ttlMin: 1 }, cwd: casa, pastaAtividade: pastaAtv, slug: 'x', refs: {} })
  const r2 = await prev.subirPreviewDaArvore({ config: { comando: 'echo MIKOSHI-PREVIEW', ttlMin: 1 }, cwd: casa, pastaAtividade: pastaAtv, slug: 'x', repos: [] })
  delete process.env.MIKOSHI_ACAO_BASE
  ok('sob a instância o preview não sobe (subirPreview e subirPreviewDaArvore) e nada é criado', r1.ok === false && r1.motivo.startsWith(FRASE) && r2.ok === false && r2.motivo.startsWith(FRASE) && readdirSync(pastaAtv).length === 0, JSON.stringify([r1, r2]))
}
{
  const qa = await compilar('src/main/agentes/ferramentas-qa.ts', 'qa')
  const atividade = mkdtempSync(join(casa, 'atv-qa-'))
  const proj = mkdtempSync(join(casa, 'proj-qa-'))
  mkdirSync(join(casa, 'acessos', 'lab'), { recursive: true })
  mkdirSync(join(proj, '.IA', 'environment'), { recursive: true })
  const login = { url: 'https://api.exemplo.test/entrar', passos: [{ acao: 'clicar', alvo: 'Entrar' }], entrouQuando: { texto: 'ok' } }
  writeFileSync(join(proj, '.IA', 'environment', 'navegador.json'), JSON.stringify({ hosts: ['api.exemplo.test'], logins: { suporte: login } }))
  writeFileSync(join(casa, 'acessos', 'lab', 'segredos.env'), "NAVEGADOR_SUPORTE_USUARIO='u'\nNAVEGADOR_SUPORTE_SENHA='s'\n")
  const ctx = { atividades: { obterAtiva: () => ({ pasta: atividade, slug: 'lab' }) }, papelAtual: () => ({ papel: 'qa' }), emitir: () => {}, home: casa, apelido: 'lab', pastaDoProjeto: proj }
  const enviados = []
  const fetchOk = async (url) => (enviados.push(url), new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } }))
  const fetchCai = async () => {
    throw new TypeError('fetch failed')
  }
  const comCred = { metodo: 'POST', url: 'https://api.exemplo.test/v1/sessao', corpo: { u: '{{usuario}}', s: '{{senha}}' }, credencial: 'suporte' }
  const GET = { metodo: 'GET', url: 'https://api.exemplo.test/v1/clientes/1' }

  const fora = await qa.chamarApi(ctx, comCred, { fetchFn: fetchOk })
  ok('fora da instância chamar_api com credencial segue como sempre (passa)', fora.ok === true && enviados.length === 1, fora.texto)
  const semRede = await qa.chamarApi(ctx, GET, { fetchFn: fetchCai })
  ok('fora da instância a falha de rede não leva a observação da instância', !semRede.ok && !semRede.texto.includes('instância do notebook'), semRede.texto)

  process.env.MIKOSHI_ACAO_BASE = BASE
  const n = enviados.length
  const r = await qa.chamarApi(ctx, comCred, { fetchFn: fetchOk })
  ok('sob a instância: chamar_api com `credencial` recusa cedo, sem enviar nada', !r.ok && r.texto.startsWith('Recusado, nada foi enviado: `credencial` só existe na VPS') && enviados.length === n, r.texto)
  ok('...e sem mandar o dono gravar valor', !/gravar os valores|segredos\.env/.test(r.texto), r.texto)
  const semCred = await qa.chamarApi(ctx, GET, { fetchFn: fetchOk })
  ok('sem credencial a chamada segue (host público funciona)', semCred.ok && enviados.length === n + 1, semCred.texto)
  const cai = await qa.chamarApi(ctx, GET, { fetchFn: fetchCai })
  ok('...e se o fetch falha por rede (no caminho local), a mensagem não diz mais que a VPN do cliente não existe aqui: o host do cliente vai pela VPS', !cai.ok && cai.texto.includes('a conexão falhou') && !cai.texto.includes('instância do notebook') && !/atrás dela não é alcançado/.test(cai.texto) && !/ligue a VPN pelo botão/.test(cai.texto), cai.texto)
  const dados = await qa.dadosDeTeste(ctx, { acao: 'criar' }, { carregarAmbiente: async () => amb, perguntar: async () => ({ texto: 'x' }), rotuloDoBotao: 'Executar' })
  delete process.env.MIKOSHI_ACAO_BASE
  ok('B3b: sob a instância dados_de_teste já não recusa por ser instância (segue as guardas da ficha: aqui a ficha não declara ambienteDeTeste)', !dados.ok && !dados.texto.includes(FRASE) && /não declara o ambienteDeTeste/.test(dados.texto), dados.texto)
  const dadosFora = await qa.dadosDeTeste(ctx, { acao: 'criar' }, { carregarAmbiente: async () => amb, perguntar: async () => ({ texto: 'x' }), rotuloDoBotao: 'Executar' })
  ok('fora da instância dados_de_teste segue as guardas de sempre', !dadosFora.texto.includes(FRASE), dadosFora.texto)
}

console.log('\n(7) chegouAoServidor e o que a leitura sem acesso NÃO credita')
{
  const c = arquiteta.chegouAoServidor
  ok('ok: chegou', c({ ok: true, saida: 'x' }) === true)
  ok('"sem acesso ao ambiente pela VPS: …" NÃO chegou (não abre fase de ambiente)', c({ ok: false, saida: `${PREFIXO_SEM_ACESSO_PELA_VPS}: sem resposta em 300 s` }) === false)
  ok('as recusas de antes seguem como estavam', c({ ok: false, saida: 'recusado: x' }) === false && c({ ok: false, saida: 'VPN não subiu: x' }) === false && c({ ok: false, saida: 'não consegui ler os ambientes: x' }) === false && c({ ok: false, saida: 'ambiente "h" não existe em ambientes.json' }) === false)
  ok('falha do ssh no servidor continua "chegou" (o servidor respondeu)', c({ ok: false, saida: 'ls: cannot access x (exit code 2)' }) === true)
  ok('o prefixo no MEIO do texto não conta', c({ ok: false, saida: `erro: ${PREFIXO_SEM_ACESSO_PELA_VPS}` }) === true)
  const s = arquiteta.leituraSemAcessoPelaVps
  ok('leituraSemAcessoPelaVps: só a falha com o prefixo (não credita observação nem vira evidência)', s({ ok: false, saida: `${PREFIXO_SEM_ACESSO_PELA_VPS}: x` }) === true && s({ ok: false, saida: 'recusado: x' }) === false && s({ ok: true, saida: PREFIXO_SEM_ACESSO_PELA_VPS }) === false)
}

console.log('\n(8) o que as ferramentas fazem antes do cartão (o fonte, para ninguém tirar a guarda sem ver)')
{
  const fonte = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
  const tem = (re) => re.test(fonte)
  ok('B4: publicar_no_ambiente já não recusa por ser instância: os builds rodam aqui (rodarBuildsDoPlano) e o resto vai à VPS (executarPlanoPelaVps)', !tem(/recusadoNaInstancia\('a publicação no servidor do cliente/) && tem(/mod\.rodarBuildsDoPlano\(avaliado\)/) && tem(/mod\.executarPlanoPelaVps!\(opts\.projeto\.pasta, ambiente, avaliado, planoDaVps, buildsDaInstancia/))
  ok('B4: os builds rodam e a `acao` é montada ANTES do cartão "Permissão · plano de publicação", que leva a `acao`; a VPS só é chamada depois do ok', fonte.indexOf('mod.rodarBuildsDoPlano(avaliado)') < fonte.indexOf('acaoDePlanoDoCartao(opts.projeto.pasta') && fonte.indexOf('acaoDePlanoDoCartao(opts.projeto.pasta') < fonte.indexOf("rotulo: 'Permissão · plano de publicação'") && fonte.indexOf("rotulo: 'Permissão · plano de publicação'") < fonte.indexOf('mod.executarPlanoPelaVps!(') && /\.\.\.\(acaoDoCartao \? \{ acao: acaoDoCartao \} : \{\}\)\s*\}\)\s*const aprovado = resposta\.texto\.startsWith/.test(fonte))
  ok('B3b: ler_legado já não recusa por ser instância: pede à VPS (lerLegadoPelaVps) e não copia kit local', !tem(/recusadoNaInstancia\('o ler_legado/) && tem(/mod\.lerLegadoPelaVps\(opts\.projeto\.pasta, escolhido\.nome/))
  ok('testar_na_tela e ver_tela já não recusam por ser instância: a prova vai à VPS (a recusa do preview mora em executarNaTela)', !/recusaNaInstancia\('a prova de tela'\)/.test(fonte) && (fonte.match(/pastaDoProjeto: opts\.projeto\.pasta/g) ?? []).length >= 1)
  ok('subir_preview recusa pela mesma frase (e a subida automática nem dispara)', tem(/recusaNaInstancia\('o preview da atividade'\)/) && (fonte.match(/if \(naInstancia\(\)\) return\n/g) ?? []).length >= 3)
  ok('o plano da fase continua conferido só pela forma (a guarda local de avaliarEscrita, sem a regra da instância)', tem(/avaliarEscrita\(opts\.projeto\.pasta, ambiente, comando\)/) && !/soGuarda: true \}\)\n\s*const daReceita/.test(fonte))
  ok('executar_no_ambiente e enviar_ao_ambiente recusam pela previa da ponte, antes do cartão', fonte.indexOf('const previa = mod.avaliarEscrita(opts.projeto.pasta, ambiente, cmd)') < fonte.indexOf("rotulo: 'Permissão · comando no servidor'") && fonte.indexOf('const previa = mod.avaliarEnvio(opts.projeto.pasta, ambiente, origem, destino, origensExtras)') < fonte.indexOf("rotulo: 'Permissão · envio ao servidor'"))
}

console.log('\n(9) a linha do banco: `nomes` da ficha e `nomes-do-ambiente.json`')
const SENHA = 'S3nh4-MUITO-secreta-9981'
const HOST = 'banco-interno-xyz.cliente.local'
const USUARIO = 'usuario_secreto_77'
const PERFIL = 'PerfilSecretoVPN'
const ALVO = 'alvo-vpn-secreto.cliente.local'
{
  const apelido = 'reforma'
  mkdirSync(join(casa, 'acessos', apelido, 'vpn'), { recursive: true })
  writeFileSync(
    join(casa, 'acessos', apelido, 'ACESSOS.md'),
    `# Acessos\n\n\`\`\`json\n${JSON.stringify({ tipo: 'trabalho', conta: 'rein', integracoes: { github: { nivel: 'nenhum' }, vercel: { nivel: 'nenhum' }, railway: { nivel: 'nenhum' } }, deploy: 'autonomo', criar: false })}\n\`\`\`\n`
  )
  writeFileSync(
    join(casa, 'acessos', apelido, 'segredos.env'),
    [`HML_DB_HOST=${HOST}`, `HML_DB_SENHA=${SENHA}`, `HML_DB_USUARIO=${USUARIO}`, 'HML_DB_BASE=rein', `HML_CORE_DB_HOST=${HOST}`, `HML_CORE_DB_SENHA=${SENHA}`, `DEV_DB_HOST=`, `DEV_DB_SENHA=${SENHA}`, `PROD_DB_HOST=${HOST}`, `OUTRO_TOKEN=${SENHA}`].join('\n')
  )
  writeFileSync(join(casa, 'acessos', apelido, 'vpn', 'config.json'), JSON.stringify({ tipo: 'openvpn3', perfil: PERFIL, alvos: [ALVO], ligarNaAtividade: true }))
  const r = spawnSync(process.execPath, [join(process.cwd(), 'ponte', 'ficha-para-instancia.mjs'), apelido, '--home', casa], { encoding: 'utf8', timeout: 30_000 })
  const linhas = (r.stdout ?? '').split('\n').filter(Boolean)
  const json = JSON.parse(linhas[linhas.length - 1] ?? '{}')
  ok('estado ok, código 0 e uma linha só', r.status === 0 && json.estado === 'ok' && linhas.length === 1, `${r.status} ${r.stderr}`)
  ok('`nomes` = só os prefixos que têm banco (o principal e o secundário HML_CORE_ pelo nome exato) e o tipo e a marca da VPN', JSON.stringify(json.nomes) === JSON.stringify({ prefixosDoBanco: ['HML_', 'HML_CORE_'], vpn: { tipo: 'openvpn3', ligarNaAtividade: true } }), JSON.stringify(json.nomes))
  const tudo = `${r.stdout}${r.stderr}`
  ok('NENHUM valor de segredo na saída (senha, host do banco, usuário, perfil, alvo da VPN, token)', ![SENHA, HOST, USUARIO, PERFIL, ALVO].some((v) => tudo.includes(v)), tudo)
  ok('os nomes não levam chave além de prefixosDoBanco e vpn{tipo,ligarNaAtividade}', Object.keys(json.nomes).join() === 'prefixosDoBanco,vpn' && Object.keys(json.nomes.vpn).join() === 'tipo,ligarNaAtividade')

  // Sem banco e sem ficha de VPN: nomes vazios (e ficha ausente não devolve `nomes` nenhum).
  mkdirSync(join(casa, 'acessos', 'semnada'), { recursive: true })
  writeFileSync(join(casa, 'acessos', 'semnada', 'ACESSOS.md'), readFileSync(join(casa, 'acessos', apelido, 'ACESSOS.md'), 'utf8'))
  const s = JSON.parse(spawnSync(process.execPath, [join(process.cwd(), 'ponte', 'ficha-para-instancia.mjs'), 'semnada', '--home', casa], { encoding: 'utf8' }).stdout.trim().split('\n').pop())
  ok('sem segredos.env nem vpn: prefixos vazios e VPN "nenhuma"', JSON.stringify(s.nomes) === JSON.stringify({ prefixosDoBanco: [], vpn: { tipo: 'nenhuma', ligarNaAtividade: false } }), JSON.stringify(s.nomes))
  const aus = JSON.parse(spawnSync(process.execPath, [join(process.cwd(), 'ponte', 'ficha-para-instancia.mjs'), 'inexistente', '--home', casa], { encoding: 'utf8' }).stdout.trim().split('\n').pop())
  ok('ficha ausente: só { estado: "ausente" }', JSON.stringify(aus) === JSON.stringify({ estado: 'ausente' }), JSON.stringify(aus))

  // A leitura da VPN da ficha dá o mesmo tipo e a mesma marca que `vpnDoApelido` (a cópia não pode divergir).
  const ficha = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ficha-para-instancia.mjs')).href)
  const formas = [
    ['f-snx', { tipo: 'snx-rs', ligarNaAtividade: true }],
    ['f-snx-sem', { tipo: 'snx-rs' }],
    ['f-ovpn', { tipo: 'openvpn3', perfil: 'ReinVPN' }],
    ['f-ovpn-ruim', { tipo: 'openvpn3', perfil: 'perfil com espaço' }],
    ['f-ovpn-sem', { tipo: 'openvpn3' }],
    ['f-nenhuma', { tipo: 'nenhuma', ligarNaAtividade: true }],
    ['f-estranha', { tipo: 'wireguard' }]
  ]
  for (const [nome, cfg] of formas) {
    mkdirSync(join(casa, 'acessos', nome, 'vpn'), { recursive: true })
    writeFileSync(join(casa, 'acessos', nome, 'vpn', 'config.json'), JSON.stringify(cfg))
  }
  mkdirSync(join(casa, 'acessos', 'f-torta', 'vpn'), { recursive: true })
  writeFileSync(join(casa, 'acessos', 'f-torta', 'vpn', 'config.json'), '{não é json')
  const apelidos = [...formas.map(([n]) => n), 'f-torta', 'dkt', 'qualquer-sem-ficha']
  const divergem = apelidos.filter((a) => {
    const real = amb.vpnDoApelido(a, join(casa, 'acessos'))
    const copia = ficha.vpnParaNomes(casa, a)
    return real.tipo !== copia.tipo || (real.ligarNaAtividade === true) !== copia.ligarNaAtividade
  })
  ok('vpnParaNomes (da ficha) e vpnDoApelido (da ponte) concordam em todas as formas, inclusive a DKT de antes das fichas', divergem.length === 0, divergem.join(', '))
}
{
  const apelido = 'reforma'
  const home = casa
  const nomesArq = join(home, 'acessos', 'so-nomes', 'nomes-do-ambiente.json')
  mkdirSync(join(home, 'acessos', 'so-nomes'), { recursive: true })
  writeFileSync(nomesArq, JSON.stringify({ prefixosDoBanco: ['HML_', 'DEV_'], vpn: { tipo: 'openvpn3', ligarNaAtividade: true } }))
  const fs = { existsSync, readFileSync }
  const leitor = arquiteta.prefixosDoBancoDaPlataforma
  ok('leitor do prompt, fora da instância: sem segredos.env, o arquivo de nomes NÃO vale (comportamento de hoje)', JSON.stringify(leitor(home, 'so-nomes', fs)) === '[]')
  process.env.MIKOSHI_ACAO_BASE = BASE
  ok('leitor do prompt, na instância sem segredos.env: usa os nomes do arquivo', JSON.stringify(leitor(home, 'so-nomes', fs)) === JSON.stringify(['HML_', 'DEV_']), JSON.stringify(leitor(home, 'so-nomes', fs)))
  // 23/12: o secundário chega inteiro ao agente da instância; a régua é a FORMA, e o que sai dela é descartado (o arquivo todo vira []).
  writeFileSync(nomesArq, JSON.stringify({ prefixosDoBanco: ['HML_', 'HML_CORE_', 'DEV_'], vpn: { tipo: 'openvpn3', ligarNaAtividade: true } }))
  ok('leitor do prompt, na instância: o arquivo com HML_CORE_ chega com os três nomes', JSON.stringify(leitor(home, 'so-nomes', fs)) === JSON.stringify(['HML_', 'HML_CORE_', 'DEV_']), JSON.stringify(leitor(home, 'so-nomes', fs)))
  for (const estranho of ['hml_core_', 'HML_core_', 'PROD_CORE_', 'HML_CORE', 'HML__', 'HML_/x', 'HML_CORE_ ', 'XHML_CORE_']) {
    writeFileSync(nomesArq, JSON.stringify({ prefixosDoBanco: ['HML_', estranho], vpn: { tipo: 'openvpn3', ligarNaAtividade: true } }))
    ok(`leitor do prompt: o nome estranho ${JSON.stringify(estranho)} no arquivo derruba o arquivo`, JSON.stringify(leitor(home, 'so-nomes', fs)) === '[]', JSON.stringify(leitor(home, 'so-nomes', fs)))
  }
  writeFileSync(nomesArq, JSON.stringify({ prefixosDoBanco: ['HML_', 'DEV_'], vpn: { tipo: 'openvpn3', ligarNaAtividade: true } }))
  ok('...sem o arquivo: [] como hoje', JSON.stringify(leitor(home, 'nao-existe', fs)) === '[]')
  writeFileSync(nomesArq, JSON.stringify({ prefixosDoBanco: ['PROD_'], vpn: { tipo: 'nenhuma', ligarNaAtividade: false } }))
  ok('...arquivo com prefixo desconhecido ou torto: [] (só os nomes certos descem)', JSON.stringify(leitor(home, 'so-nomes', fs)) === '[]')
  writeFileSync(nomesArq, '{torto')
  ok('...arquivo ilegível: []', JSON.stringify(leitor(home, 'so-nomes', fs)) === '[]')
  writeFileSync(nomesArq, JSON.stringify({ prefixosDoBanco: ['HML_'], vpn: { tipo: 'openvpn3', ligarNaAtividade: false } }))
  ok('com segredos.env (VPS) ele manda: o arquivo de nomes é ignorado (o espelho do prompt lista HML_ e HML_CORE_)', JSON.stringify(leitor(home, apelido, fs)) === JSON.stringify(['HML_', 'HML_CORE_']), JSON.stringify(leitor(home, apelido, fs)))
  // O leitor da ponte (`prefixosDoBancoDaPlataforma` de ambiente.mjs): pasta de projeto cujo apelido é o nome da pasta.
  const pastaSoNomes = join(casa, 'projetos', 'so-nomes')
  mkdirSync(pastaSoNomes, { recursive: true })
  ok('leitor da ponte, na instância: os nomes do arquivo', JSON.stringify(amb.prefixosDoBancoDaPlataforma(pastaSoNomes)) === JSON.stringify(['HML_']), JSON.stringify(amb.prefixosDoBancoDaPlataforma(pastaSoNomes)))
  delete process.env.MIKOSHI_ACAO_BASE
  ok('leitor da ponte, fora da instância: [] (nada muda na VPS)', JSON.stringify(amb.prefixosDoBancoDaPlataforma(pastaSoNomes)) === '[]')
  // A linha que entra no prompt: na instância ela volta pelos nomes e manda usar `consultar_ambiente` (que agora funciona).
  const bloco = (env) => {
    if (env) process.env.MIKOSHI_ACAO_BASE = BASE
    else delete process.env.MIKOSHI_ACAO_BASE
    try {
      return arquiteta.blocoContextoDoProjeto({ apelido: 'so-nomes', pasta: pastaSoNomes }, home, { existsSync, readFileSync, readdirSync }, {})
    } finally {
      delete process.env.MIKOSHI_ACAO_BASE
    }
  }
  const naInst = bloco(true)
  ok('o prompt na instância traz a linha "banco da plataforma" e manda usar consultar_ambiente', /banco da plataforma[^\n]*HML_[^\n]*consultar_ambiente/.test(naInst), naInst.slice(0, 600))
  ok('...e fora da instância ela some, como hoje (sem segredos.env)', !bloco(false).includes('banco da plataforma'))
  ok('a linha não leva valor nenhum (só o prefixo)', !naInst.includes(SENHA) && !naInst.includes(HOST))
}

console.log('\n(10) B3a: a ESCRITA por procuração (cartão com `acao`, pedido com `cartao`, CLI da VPS)')
{
  // --- o cliente: comandoEscrita sob a instância
  limpar()
  process.env.MIKOSHI_ACAO_BASE = BASE
  const ex = executorDeMentira((p) => ({ ok: true, resultado: { ok: true, saida: `escreveu:${p.texto}`, truncado: false, duracaoMs: 9 } }))
  const comCartao = await amb.comandoEscrita(PASTA, 'homologacao', 'chmod g+s storage/logs', { cartao: '1766111111111' })
  const semCartao = await amb.comandoEscrita(PASTA, 'homologacao', 'git fetch origin')
  await ex.parar()
  delete process.env.MIKOSHI_ACAO_BASE
  const [p1, p2] = ex.vistos
  ok('comandoEscrita sob a instância grava o pedido com funcao "escrita", o `cartao` e o timeout de 420 s', p1.funcao === 'escrita' && p1.cartao === '1766111111111' && p1.timeoutMs === 420000 && p1.texto === 'chmod g+s storage/logs' && p1.pasta === 'projetos/reforma' && p1.ambiente === 'homologacao' && p1.tipo === 'ambiente', JSON.stringify(p1))
  ok('...com os campos do contrato, na ordem, `cartao` por último', JSON.stringify(Object.keys(p1)) === JSON.stringify(['id', 'em', 'tipo', 'funcao', 'pasta', 'ambiente', 'texto', 'timeoutMs', 'cartao']), Object.keys(p1).join(','))
  ok('...e devolve o resultado da VPS tal qual', JSON.stringify(comCartao) === JSON.stringify({ ok: true, saida: 'escreveu:chmod g+s storage/logs', truncado: false, duracaoMs: 9 }), JSON.stringify(comCartao))
  ok('sem `cartao` o campo não aparece no pedido', p2.funcao === 'escrita' && !('cartao' in p2) && semCartao.ok, JSON.stringify(p2))
  ok('a leitura segue com 240 s (só a escrita tem 420)', ex.vistos.length === 2 && cliente.TIMEOUT_PADRAO_MS === 240000 && cliente.TIMEOUT_DA_ESCRITA_MS === 420000)
  limpar()
  const ex2 = executorDeMentira(() => ({ ok: true, resultado: { ok: false, saida: 'recusado: este comando só roda com o ok do Jean no cartão (…)', truncado: false, duracaoMs: 0 } }))
  const rec = await pedir({ funcao: 'escrita', texto: 'rm -rf x' }, { esperaMs: 5000 })
  await ex2.parar()
  ok('resultado "recusado: " da VPS volta tal qual (a VPS decidiu, sem prefixo de acesso)', rec.ok === false && rec.saida.startsWith('recusado: ') && arquiteta.leituraSemAcessoPelaVps(rec) === false, JSON.stringify(rec))
  limpar()
  const semExecutor = await pedir({ funcao: 'escrita', texto: 'chmod g+s x', cartao: '123' }, { esperaMs: 300 })
  ok('falha de transporte (ninguém responde) vira o prefixo "sem acesso", que não conta como escrita feita', semExecutor.ok === false && arquiteta.leituraSemAcessoPelaVps(semExecutor) && arquiteta.chegouAoServidor(semExecutor) === false, semExecutor.saida)
  limpar()
  const ruim = await pedir({ funcao: 'escrita', texto: 'x', cartao: '12; rm -rf /' }, { esperaMs: 300 })
  ok('`cartao` que não é só dígitos não vai ao pedido', ruim.ok === false && ruim.saida.startsWith(PREFIXO_SEM_ACESSO_PELA_VPS) && !existsSync(PEDIDO), JSON.stringify(ruim))
  const desconhecida = await pedir({ funcao: 'apagar' }, { esperaMs: 300 })
  ok('função desconhecida não vai ao pedido', desconhecida.ok === false && !existsSync(PEDIDO))
  // Fora da instância: caminho local (o ambiente da ficha existe, mas sem ssh o teste usa um que não existe) e nenhum pedido gravado.
  limpar()
  const fora = await amb.comandoEscrita(PASTA, 'inexistente', 'chmod g+s x', { cartao: '123' })
  ok('fora da instância o cartão não muda nada: caminho local, nenhum pedido gravado', fora.ok === false && /não existe em ambientes\.json/.test(fora.saida) && !existsSync(PEDIDO), JSON.stringify(fora))

  // --- o cartão: a forma do texto e a `acao`
  const trecho = arquiteta.trechoDoComandoNoCartao
  const comandos = ['chmod g+s storage/logs', "echo 'a \"b\"' > x", 'echo `date` $HOME $(id)', 'printf "%s\\n" a\nb']
  ok('trechoDoComandoNoCartao: crases, quebra, comando, quebra, crases — inclusive crase, aspas e $', comandos.every((c) => trecho(c) === '```\n' + c + '\n```'), trecho(comandos[2]))
  const fonte = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
  const iCartao = fonte.indexOf("rotulo: 'Permissão · comando no servidor'")
  const blocoDoCartao = fonte.slice(iCartao, iCartao + 1500)
  ok('o texto do cartão de executar_no_ambiente monta o comando SÓ por trechoDoComandoNoCartao(cmd)', blocoDoCartao.includes('?\\n\\n${trechoDoComandoNoCartao(cmd)}\\n\\nPor quê'), blocoDoCartao.slice(0, 400))
  ok('...manda `acao` com o mesmo `cmd`, e só aceita o ok pelo botão "Executar — "', blocoDoCartao.includes('...(acaoDoCartao ? { acao: acaoDoCartao } : {})') && fonte.includes('acaoDeEscritaDoCartao(opts.projeto.pasta, ambiente, cmd)') && arquiteta.ROTULO_EXECUTAR_NO_AMBIENTE === 'Executar' && fonte.includes('resposta.texto.startsWith(`${ROTULO_EXECUTAR_NO_AMBIENTE} — `)'))
  ok('com cartão aprovado o id do cartão vai a comandoEscrita; na prova sem cartão não', fonte.includes('cartaoDoOk = resposta.perguntaId') && fonte.includes('mod.comandoEscrita(opts.projeto.pasta, ambiente, cmd, cartaoDoOk ? { cartao: cartaoDoOk } : undefined)'))
  const acao = arquiteta.acaoDeEscritaDoCartao(PASTA, 'homologacao', comandos[2], casa)
  ok('acaoDeEscritaDoCartao: { funcao, ambiente, pasta relativa à casa com "/", comando exato }', JSON.stringify(acao) === JSON.stringify({ funcao: 'escrita', ambiente: 'homologacao', pasta: 'projetos/reforma', comando: comandos[2] }), JSON.stringify(acao))
  ok('...e pasta fora da casa não gera `acao`', arquiteta.acaoDeEscritaDoCartao(join(tmpdir(), 'fora'), 'h', 'x', casa) === null && arquiteta.acaoDeEscritaDoCartao(casa, 'h', 'x', casa) === null)

  // --- a ponte: `perguntar()` grava `acao` válida, descarta malformada e devolve o id do cartão
  const pa = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs')).href)
  const SESSOES_P = join(casa, 'mikoshi-ponte', 'sessoes')
  mkdirSync(SESSOES_P, { recursive: true })
  const ARQ_P = join(SESSOES_P, 'undefined.pergunta.json')
  const ARQ_R = join(SESSOES_P, 'undefined.resposta.json')
  const escrever = process.stdout.write.bind(process.stdout)
  const perguntarEResponder = async (extra) => {
    process.stdout.write = () => true // a ponte narra cada evento no stdout; aqui só interessa o arquivo
    try {
      const espera = pa.perguntar({ tipo: 'pergunta', texto: 'Posso?', ...extra })
      const gravada = JSON.parse(readFileSync(ARQ_P, 'utf8'))
      writeFileSync(ARQ_R, JSON.stringify({ id: gravada.id, texto: 'Executar — ok' }))
      const resposta = await espera
      return { gravada, resposta }
    } finally {
      process.stdout.write = escrever
    }
  }
  const valida = { funcao: 'escrita', ambiente: 'homologacao', pasta: 'projetos/reforma', comando: comandos[2] }
  const a = await perguntarEResponder({ acao: valida })
  ok('perguntar(): `acao` válida aparece tal qual no .pergunta.json', JSON.stringify(a.gravada.acao) === JSON.stringify(valida), JSON.stringify(a.gravada))
  ok('...e o id do cartão volta a quem perguntou (`perguntaId`) junto da resposta', a.resposta.perguntaId === a.gravada.id && /^\d+$/.test(a.resposta.perguntaId) && a.resposta.texto === 'Executar — ok', JSON.stringify(a.resposta))
  await dormir(5) // o id é `Date.now()`: duas perguntas no mesmo milissegundo teriam o mesmo id
  const malformadas = [{ ...valida, funcao: 'envio' }, { ...valida, comando: '' }, { ...valida, comando: 'x'.repeat(60001) }, { ...valida, pasta: '/home/jean/projetos/reforma' }, { ...valida, pasta: 'projetos/../x' }, { ...valida, ambiente: 7 }, 'texto', [valida]]
  let todasDescartadas = true
  for (const m of malformadas) {
    const r = await perguntarEResponder({ acao: m })
    if ('acao' in r.gravada) todasDescartadas = false
    await dormir(5)
  }
  ok('perguntar(): `acao` malformada (funcao, comando vazio ou de 60 001, pasta absoluta ou com "..", tipos errados) não entra no cartão', todasDescartadas)
  ok('...e o comando de exatamente 60 000 caracteres entra', 'acao' in (await perguntarEResponder({ acao: { ...valida, comando: 'x'.repeat(60000) } })).gravada)
  await dormir(5)
  const sem = await perguntarEResponder({})
  ok('quem não usa o campo não vê mudança: cartão sem `acao`', !('acao' in sem.gravada))
  ok('acaoDoCartaoValida da ponte aceita o que acaoDeEscritaDoCartao produz e devolve só os 4 campos', pa.acaoDoCartaoValida(acao) !== null && !('extra' in pa.acaoDoCartaoValida({ ...acao, extra: 1 })))

  // --- a CLI da VPS
  const cli = (...args) => {
    const r = spawnSync(process.execPath, [join(process.cwd(), 'ponte', 'ambiente.mjs'), PASTA, ...args], { encoding: 'utf8', timeout: 20_000, env: { ...process.env, HOME: casa, MIKOSHI_ACAO_BASE: BASE, AMBIENTE_SSH_CMD: '/bin/false' } })
    const linhas = (r.stdout ?? '').split('\n').filter(Boolean)
    let json = null
    try {
      json = JSON.parse(linhas[0])
    } catch {
      // sem JSON
    }
    return { r, linhas, json }
  }
  limpar()
  const e1 = cli('escrita', 'inexistente', 'chmod', 'g+s', 'x')
  ok('CLI `escrita` com ambiente que não existe: UM JSON "não existe", saída 1, nada de ssh nem de pedido', e1.linhas.length === 1 && e1.json?.ok === false && /^recusado: ambiente "inexistente" não existe em ambientes\.json/.test(e1.json.saida) && e1.r.status === 1 && !existsSync(PEDIDO), `${e1.r.stdout} ${e1.r.stderr}`)
  ok('...com a forma { ok, saida, truncado, duracaoMs }', JSON.stringify(Object.keys(e1.json)) === JSON.stringify(['ok', 'saida', 'truncado', 'duracaoMs']))
  const e2 = cli('escrita-de-prova', 'inexistente', 'chmod g+s x')
  ok('CLI `escrita-de-prova` com ambiente que não existe: o mesmo JSON "não existe"', e2.json?.ok === false && /não existe em ambientes\.json/.test(e2.json.saida) && e2.r.status === 1, `${e2.r.stdout}`)
  const e3 = cli('escrita-de-prova', 'homologacao', 'chmod g+s storage/logs')
  ok('CLI `escrita-de-prova` de ficha SEM prova sem cartão: a recusa nova, sem tentar ssh', e3.json?.ok === false && e3.json.saida === 'recusado: este comando só roda com o ok do Jean no cartão (a ficha da VPS não o reconhece como prova sem cartão)' && e3.json.saida.startsWith(arquiteta.RECUSA_SEM_CARTAO_DA_VPS) && e3.r.status === 1 && e3.json.duracaoMs === 0, `${e3.r.stdout} ${e3.r.stderr}`)
  const e4 = cli('escrita-de-prova', 'homologacao', 'cat .env')
  ok('CLI `escrita-de-prova`: o que a guarda recusa volta com o motivo da guarda (não o da prova)', e4.json?.ok === false && e4.json.saida.startsWith('recusado: ') && !e4.json.saida.includes('ok do Jean no cartão'), e4.json?.saida)
  const e5 = cli('escrita', 'homologacao', 'cat', '.env')
  ok('CLI `escrita` roda a guarda de novo (recusa sem ssh) e junta os argumentos por espaço', e5.json?.ok === false && e5.json.saida.startsWith('recusado: ') && e5.r.status === 1, e5.json?.saida)
  ok('a CLI ignora MIKOSHI_ACAO_BASE também na escrita (nenhum pedido gravado)', !existsSync(PEDIDO))
  // Branches da atividade: a variável malformada vira lista vazia, bem formada passa.
  const b = amb.branchesDaVariavel
  const malf = [b(undefined), b('{torto'), b('{"a":1}'), b('[1,"a"]'), b('null')]
  ok('MIKOSHI_BRANCHES_DA_ATIVIDADE: ausente, não-JSON, objeto e lista com não-texto viram []', JSON.stringify(malf) === '[[],[],[],[],[]]', JSON.stringify(malf))
  ok('...e a lista de nomes passa', JSON.stringify(b('["mikoshi/x","mikoshi/y"]')) === '["mikoshi/x","mikoshi/y"]')
  // Uma ficha com prova sem cartão: a branch da atividade vem da variável e decide (o ssh é `/bin/false`: nada sai daqui).
  const projProva = join(casa, 'projetos', 'com-prova')
  mkdirSync(join(projProva, '.IA', 'environment'), { recursive: true })
  writeFileSync(join(projProva, '.IA', 'environment', 'ambientes.json'), JSON.stringify({ teste: { host: 'h-teste', pasta: '/var/www/t', branchBase: 'homolog', escrita: true, escritaExtra: ['/var/www/prova'], provaSemCartao: { pasta: '/var/www/prova' } } }))
  const decide = (branch, env) => {
    const r = spawnSync(process.execPath, [join(process.cwd(), 'ponte', 'ambiente.mjs'), projProva, 'escrita-de-prova', 'teste', `git fetch origin ${branch}`], { encoding: 'utf8', timeout: 20_000, env: { ...process.env, HOME: casa, AMBIENTE_SSH_CMD: '/bin/false', ...env } })
    try {
      return JSON.parse(r.stdout.split('\n').filter(Boolean)[0])
    } catch {
      return { ok: false, saida: `sem JSON: ${r.stdout} ${r.stderr}` }
    }
  }
  const naoDaAtividade = decide('mikoshi/da-atividade', {})
  ok('escrita-de-prova: branch fora da lista (variável ausente) é recusada como "só roda com o ok do Jean"', naoDaAtividade.ok === false && naoDaAtividade.saida.startsWith(arquiteta.RECUSA_SEM_CARTAO_DA_VPS), JSON.stringify(naoDaAtividade))
  const daAtividade = decide('mikoshi/da-atividade', { MIKOSHI_BRANCHES_DA_ATIVIDADE: '["mikoshi/da-atividade"]' })
  ok('...e a branch listada na variável passa pela prova (a resposta já não é a recusa da prova: seguiu para a escrita)', !String(daAtividade.saida).startsWith(arquiteta.RECUSA_SEM_CARTAO_DA_VPS), JSON.stringify(daAtividade))
}

console.log('\n(11) B3b: envio de arquivos, dados de teste e legado por procuração (pedidos, cartões, CLI da VPS)')
{
  // ---------------------------------------------------------------------------------------------- o cliente: as três funções novas
  limpar()
  process.env.MIKOSHI_ACAO_BASE = BASE
  writeFileSync(join(PASTA_REPO, 'dist-a.txt'), 'conteudo')
  const ex = executorDeMentira((p) => ({ ok: true, resultado: { ok: true, saida: `feito:${p.funcao}`, truncado: false, duracaoMs: 11 } }))
  const DESTINO = '/var/www/hml/web/novo'
  const e1 = await amb.enviarParaAmbiente(PASTA, 'homologacao', PASTA_REPO, DESTINO, [], { cartao: '1766111111111' })
  const e2 = await amb.enviarParaAmbiente(PASTA, 'homologacao', 'Ctrle', DESTINO, [])
  const provas = join(casa, 'atividades', 'lab-1', 'provas')
  mkdirSync(join(provas, 'kit'), { recursive: true })
  writeFileSync(join(provas, 'kit', 'prova.php'), '<?php echo 1;')
  await amb.enviarParaAmbiente(PASTA, 'homologacao', join(provas, 'kit'), '/var/www/hml/web/prova-x', [provas])
  const d1 = await amb.dadosDeTesteNaVps(PASTA, 'homologacao', 'criar', { cartao: '1766111111112' })
  const d2 = await amb.dadosDeTesteNaVps(PASTA, 'homologacao', 'limpar')
  const l1 = await amb.lerLegadoPelaVps(PASTA, 'homologacao', ['clientes/1', 'listas/ie'])
  await ex.parar()
  delete process.env.MIKOSHI_ACAO_BASE
  const [p1, p2, p3, p4, p5, p6] = ex.vistos
  const CHAVES = ['id', 'em', 'tipo', 'funcao', 'pasta', 'ambiente', 'texto', 'timeoutMs']
  ok('envio: o pedido tem funcao "envio", a origem RELATIVA à casa e o destino no texto (JSON), o `cartao` por último e 600 s', p1.funcao === 'envio' && JSON.stringify(JSON.parse(p1.texto)) === JSON.stringify({ origem: 'projetos/reforma/Ctrle', destino: DESTINO }) && p1.cartao === '1766111111111' && p1.timeoutMs === 600000 && p1.pasta === 'projetos/reforma' && p1.ambiente === 'homologacao' && JSON.stringify(Object.keys(p1)) === JSON.stringify([...CHAVES, 'cartao']), JSON.stringify(p1))
  ok('...e devolve o resultado da VPS tal qual', JSON.stringify(e1) === JSON.stringify({ ok: true, saida: 'feito:envio', truncado: false, duracaoMs: 11 }), JSON.stringify(e1))
  ok('envio sem cartão (prova): o campo `cartao` não aparece; a origem relativa ao projeto também vira relativa à casa', p2.funcao === 'envio' && !('cartao' in p2) && JSON.parse(p2.texto).origem === 'projetos/reforma/Ctrle' && e2.ok, JSON.stringify(p2))
  ok('envio de uma pasta da provas/ da atividade: a origem é atividades/<slug>/provas/…', p3.funcao === 'envio' && JSON.parse(p3.texto).origem === 'atividades/lab-1/provas/kit' && JSON.parse(p3.texto).destino === '/var/www/hml/web/prova-x', JSON.stringify(p3))
  ok('dados-de-teste: funcao, texto { operacao, ambiente }, cartão só quando houve, 600 s', p4.funcao === 'dados-de-teste' && JSON.stringify(JSON.parse(p4.texto)) === JSON.stringify({ operacao: 'criar', ambiente: 'homologacao' }) && p4.cartao === '1766111111112' && p4.timeoutMs === 600000 && !('cartao' in p5) && JSON.parse(p5.texto).operacao === 'limpar' && d1.ok && d2.ok, JSON.stringify([p4, p5]))
  ok('ler-legado: funcao, texto { rotas }, NUNCA cartão e 420 s; nenhum kit local sai', p6.funcao === 'ler-legado' && JSON.stringify(JSON.parse(p6.texto)) === JSON.stringify({ rotas: ['clientes/1', 'listas/ie'] }) && !('cartao' in p6) && p6.timeoutMs === 420000 && JSON.stringify(Object.keys(p6)) === JSON.stringify(CHAVES) && l1.ok, JSON.stringify(p6))
  ok('os timeouts exportados: 600 s, 600 s e 420 s', cliente.TIMEOUT_DO_ENVIO_MS === 600000 && cliente.TIMEOUT_DOS_DADOS_DE_TESTE_MS === 600000 && cliente.TIMEOUT_DO_LEGADO_MS === 420000)

  // a recusa da guarda local vem ANTES do pedido (e antes do cartão); a origem de fora da casa nunca vira pedido
  limpar()
  process.env.MIKOSHI_ACAO_BASE = BASE
  const fora = join(casa, 'fora')
  mkdirSync(join(fora, 'x'), { recursive: true })
  writeFileSync(join(fora, 'x', 'a.txt'), '1')
  const foraDoProjeto = await amb.enviarParaAmbiente(PASTA, 'homologacao', join(fora, 'x'), DESTINO, [])
  const foraDaRegua = await amb.enviarParaAmbiente(PASTA, 'homologacao', join(fora, 'x'), DESTINO, [fora])
  delete process.env.MIKOSHI_ACAO_BASE
  ok('origem fora do projeto e da provas/: recusada pela guarda local, nenhum pedido', foraDoProjeto.ok === false && foraDoProjeto.saida.startsWith('recusado: ') && !existsSync(PEDIDO), foraDoProjeto.saida)
  ok('origem que a guarda aceita (origem extra) mas que não está em projetos/ nem em atividades/<slug>/provas/ da casa: recusada, nenhum pedido', foraDaRegua.ok === false && /não está em projetos\/<apelido>\/<pasta> nem em atividades\/<slug>\/provas\//.test(foraDaRegua.saida) && !existsSync(PEDIDO), foraDaRegua.saida)

  // o texto de cada pedido é conferido antes de ir à VPS
  limpar()
  const mal = []
  for (const extra of [
    { funcao: 'envio', texto: 'não é json' },
    { funcao: 'envio', texto: JSON.stringify({ origem: '/etc', destino: DESTINO }) },
    { funcao: 'envio', texto: JSON.stringify({ origem: 'projetos/x/../../y', destino: DESTINO }) },
    { funcao: 'envio', texto: JSON.stringify({ origem: 'outra/pasta/a', destino: DESTINO }) },
    { funcao: 'envio', texto: JSON.stringify({ origem: 'projetos/reforma/Ctrle', destino: 'relativo' }) },
    { funcao: 'envio', texto: JSON.stringify({ origem: 'projetos/reforma/Ctrle', destino: '/a/../b' }) },
    { funcao: 'dados-de-teste', texto: JSON.stringify({ operacao: 'apagar-tudo' }) },
    { funcao: 'ler-legado', texto: JSON.stringify({ rotas: [] }) },
    { funcao: 'ler-legado', texto: JSON.stringify({ rotas: ['a', 'b', 'c', 'd', 'e', 'f'] }) },
    { funcao: 'ler-legado', texto: JSON.stringify({ rotas: ['a'] }), cartao: '123' }
  ]) {
    const r = await pedir(extra, { esperaMs: 200 })
    mal.push(r.ok === false && r.saida.startsWith(PREFIXO_SEM_ACESSO_PELA_VPS) && !existsSync(PEDIDO))
  }
  ok('texto torto, origem de fora da régua, destino relativo, operação inventada, 0 ou 6 rotas e legado com cartão: nenhum vai à VPS', mal.every(Boolean), JSON.stringify(mal))
  limpar()
  const exCerto = executorDeMentira(() => ({ ok: true, resultado: { ok: true, saida: 'x', truncado: false, duracaoMs: 1 } }))
  const certo = await pedir({ funcao: 'envio', texto: JSON.stringify({ origem: 'atividades/lab-1/provas/kit', destino: DESTINO }) }, { esperaMs: 3000 })
  await exCerto.parar()
  ok('...e a forma certa passa (a validação não barra o que o contrato permite)', certo.ok === true && exCerto.vistos.length === 1)

  // a VPS que não chegou a rodar: o prefixo "sem acesso", que não conta como feito nas três ferramentas
  limpar()
  const exRecusa = executorDeMentira(() => ({ ok: false, saida: 'o cartão não foi visto sair da instância' }))
  const semAcesso = await pedir({ funcao: 'envio', texto: JSON.stringify({ origem: 'projetos/reforma/Ctrle', destino: DESTINO }), cartao: '999' }, { esperaMs: 3000 })
  await exRecusa.parar()
  ok('recusa do executor vira "sem acesso ao ambiente pela VPS: …" (não chegou ao servidor, não credita observação)', semAcesso.ok === false && semAcesso.saida.startsWith(`${PREFIXO_SEM_ACESSO_PELA_VPS}: o cartão`) && arquiteta.leituraSemAcessoPelaVps(semAcesso) && arquiteta.chegouAoServidor(semAcesso) === false, semAcesso.saida)
  ok('a recusa "só roda com o ok do Jean no cartão" do envio e dos dados é da VPS (sem o prefixo de acesso) e não chega ao servidor', arquiteta.RECUSA_ENVIO_SEM_CARTAO_DA_VPS.startsWith('recusado: ') && arquiteta.RECUSA_DADOS_SEM_CARTAO_DA_VPS.startsWith('recusado: ') && arquiteta.chegouAoServidor({ ok: false, saida: `${arquiteta.RECUSA_ENVIO_SEM_CARTAO_DA_VPS} (…)` }) === false)

  // fora da instância: o caminho antigo, nenhum pedido
  limpar()
  const foraDaInstancia = await amb.enviarParaAmbiente(PASTA, 'inexistente', PASTA_REPO, DESTINO, [], { cartao: '123' })
  ok('fora da instância o envio segue o caminho local (a guarda diz "não existe") e nenhum pedido é gravado', foraDaInstancia.ok === false && /não existe em ambientes\.json/.test(foraDaInstancia.saida) && !existsSync(PEDIDO), foraDaInstancia.saida)

  // ---------------------------------------------------------------------------------------------- os cartões: `acao` e a impressão digital
  const pa = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs')).href)
  const digest = amb.impressaoDigitalLocal(PASTA_REPO)
  const acaoEnvio = ambientes.acaoDeEnvioDoCartao(PASTA, 'homologacao', 'projetos/reforma/Ctrle', DESTINO, digest, 1, 8, casa)
  ok('acaoDeEnvioDoCartao: { funcao, ambiente, pasta, origem, destino, digest, arquivos, bytes } com a impressão digital de impressaoDigitalLocal da origem', JSON.stringify(acaoEnvio) === JSON.stringify({ funcao: 'envio', ambiente: 'homologacao', pasta: 'projetos/reforma', origem: 'projetos/reforma/Ctrle', destino: DESTINO, digest, arquivos: 1, bytes: 8 }) && /^[0-9a-f]{32}$/.test(digest), JSON.stringify(acaoEnvio))
  ok('...e pasta do projeto fora da casa não gera `acao`', ambientes.acaoDeEnvioDoCartao(join(tmpdir(), 'fora'), 'h', 'projetos/x/y', DESTINO, digest, 1, 1, casa) === null)
  const acaoDados = ambientes.acaoDeDadosDoCartao(PASTA, 'teste', 'criar', casa)
  ok('acaoDeDadosDoCartao: { funcao, ambiente, pasta, operacao } (sem comandos: quem decide é a ficha da VPS)', JSON.stringify(acaoDados) === JSON.stringify({ funcao: 'dados-de-teste', ambiente: 'teste', pasta: 'projetos/reforma', operacao: 'criar' }), JSON.stringify(acaoDados))
  ok('origemDoEnvioRelativaACasa: só projetos/<apelido>/… e atividades/<slug>/provas/…', ambientes.origemDoEnvioRelativaACasa(PASTA_REPO, casa) === 'projetos/reforma/Ctrle' && ambientes.origemDoEnvioRelativaACasa(join(provas, 'kit'), casa) === 'atividades/lab-1/provas/kit' && ambientes.origemDoEnvioRelativaACasa(PASTA, casa) === null && ambientes.origemDoEnvioRelativaACasa(fora, casa) === null && ambientes.origemDoEnvioRelativaACasa(join(casa, 'atividades', 'lab-1', 'x'), casa) === null)
  // A junção B3b: a régua da origem e do destino é a do executor (executor/nucleo.mjs), e a impressão digital não segue link de pasta
  ok('origemDoEnvioRelativaACasa: pasta com espaço, acento, nome oculto ou segmento vazio é recusada (o executor a recusaria depois do ok); `provas` exata vale; a raiz do projeto não',
    ambientes.origemDoEnvioRelativaACasa(join(PASTA_REPO, 'dist com espaço'), casa) === null && ambientes.origemDoEnvioRelativaACasa(join(PASTA_REPO, 'distribuição'), casa) === null && ambientes.origemDoEnvioRelativaACasa(join(PASTA_REPO, '.oculta', 'x'), casa) === null &&
      ambientes.origemDoEnvioRelativaACasa(provas, casa) === 'atividades/lab-1/provas' && ambientes.origemDoEnvioRelativaACasa(PASTA, casa) === null)
  ok('motivoDoDestinoDoEnvioNaInstancia: 300 caracteres vale, 301 não; espaço, acento e ".." não',
    ambientes.motivoDoDestinoDoEnvioNaInstancia(`/${'d'.repeat(299)}`) === null && ambientes.motivoDoDestinoDoEnvioNaInstancia(`/${'d'.repeat(300)}`) !== null && ['/a b', '/ação', '/a/../b', 'relativo'].every((d) => ambientes.motivoDoDestinoDoEnvioNaInstancia(d) !== null))
  {
    const dig = join(casa, 'digest-sem-link')
    mkdirSync(join(dig, 'sub'), { recursive: true })
    writeFileSync(join(dig, 'a.txt'), 'a')
    writeFileSync(join(dig, 'sub', 'b.txt'), 'b')
    const semLink = amb.impressaoDigitalLocal(dig)
    symlinkSync(join(dig, 'sub'), join(dig, 'ldir'))
    symlinkSync(join(dig, 'a.txt'), join(dig, 'lfile'))
    mkdirSync(join(dig, 'vazia'))
    ok('impressaoDigitalLocal não segue link de pasta nem conta link de arquivo e pasta vazia (o `find -type f` do servidor e a cópia do executor também não)', amb.impressaoDigitalLocal(dig) === semLink, `${amb.impressaoDigitalLocal(dig)} != ${semLink}`)
  }
  ok('acaoDoCartaoValida aceita as três formas, só com os campos delas', JSON.stringify(pa.acaoDoCartaoValida(acaoEnvio)) === JSON.stringify(acaoEnvio) && JSON.stringify(pa.acaoDoCartaoValida(acaoDados)) === JSON.stringify(acaoDados) && pa.acaoDoCartaoValida({ ...acaoEnvio, extra: 1 }).extra === undefined)
  const malformadas = [
    { ...acaoEnvio, origem: '/etc/passwd' }, { ...acaoEnvio, origem: 'projetos/x/../../y' }, { ...acaoEnvio, origem: 'outra/pasta/a' }, { ...acaoEnvio, origem: 7 },
    { ...acaoEnvio, destino: 'relativo' }, { ...acaoEnvio, destino: '/a/../b' }, { ...acaoEnvio, destino: '/a b' },
    { ...acaoEnvio, digest: 'xyz' }, { ...acaoEnvio, digest: digest.toUpperCase() }, { ...acaoEnvio, digest: undefined },
    { ...acaoEnvio, arquivos: 0 }, { ...acaoEnvio, arquivos: 1.5 }, { ...acaoEnvio, arquivos: '1' }, { ...acaoEnvio, bytes: -1 }, { ...acaoEnvio, bytes: undefined },
    { ...acaoEnvio, pasta: '/abs' }, { ...acaoEnvio, pasta: 'a/../b' }, { ...acaoEnvio, ambiente: '' },
    { ...acaoDados, operacao: 'apagar' }, { ...acaoDados, operacao: undefined }, { ...acaoDados, pasta: '' }, { ...acaoDados, funcao: 'dados' }
  ]
  ok('acaoDoCartaoValida recusa as malformadas (origem fora da régua, destino torto, digest que não é md5, contagem inválida, operação inventada, pasta torta)', malformadas.every((m) => pa.acaoDoCartaoValida(m) === null), JSON.stringify(malformadas.filter((m) => pa.acaoDoCartaoValida(m) !== null)))

  // perguntar(): a `acao` do envio e a dos dados de teste chegam ao .pergunta.json tal qual
  const SESSOES_P = join(casa, 'mikoshi-ponte', 'sessoes')
  mkdirSync(SESSOES_P, { recursive: true })
  const ARQ_P = join(SESSOES_P, 'undefined.pergunta.json')
  const ARQ_R = join(SESSOES_P, 'undefined.resposta.json')
  const escrever = process.stdout.write.bind(process.stdout)
  const perguntarEResponder = async (extra) => {
    process.stdout.write = () => true
    try {
      const espera = pa.perguntar({ tipo: 'pergunta', texto: 'Posso?', ...extra })
      const gravada = JSON.parse(readFileSync(ARQ_P, 'utf8'))
      writeFileSync(ARQ_R, JSON.stringify({ id: gravada.id, texto: 'Executar — ok' }))
      return { gravada, resposta: await espera }
    } finally {
      process.stdout.write = escrever
    }
  }
  const g1 = await perguntarEResponder({ acao: acaoEnvio, natureza: 'permissao', rotulo: 'Permissão · envio ao servidor' })
  await dormir(5)
  const g2 = await perguntarEResponder({ acao: acaoDados, natureza: 'permissao', rotulo: 'Permissão · dados de teste' })
  await dormir(5)
  const g3 = await perguntarEResponder({ acao: { ...acaoEnvio, digest: 'torto' } })
  ok('perguntar(): a `acao` de envio e a de dados de teste entram tal qual no .pergunta.json, com o id do cartão de volta; a malformada é descartada', JSON.stringify(g1.gravada.acao) === JSON.stringify(acaoEnvio) && JSON.stringify(g2.gravada.acao) === JSON.stringify(acaoDados) && g2.gravada.natureza === 'permissao' && g2.gravada.rotulo === 'Permissão · dados de teste' && g1.resposta.perguntaId === g1.gravada.id && !('acao' in g3.gravada), JSON.stringify([g1.gravada, g3.gravada]))

  // o fonte: o que o handler de enviar_ao_ambiente e o de ler_legado fazem (como na seção 8)
  const fonte = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
  const iEnvio = fonte.indexOf("rotulo: 'Permissão · envio ao servidor'")
  const antesDoCartao = fonte.slice(Math.max(0, iEnvio - 5200), iEnvio)
  const blocoEnvio = fonte.slice(iEnvio - 200, iEnvio + 1400)
  ok('enviar_ao_ambiente: a impressão digital é calculada ANTES do cartão (impressaoDigitalLocal da origem resolvida) e o cartão leva `acao` e o texto dela', antesDoCartao.includes('mod.impressaoDigitalLocal?.(previa.origem)') && antesDoCartao.includes('acaoDeEnvioDoCartao(opts.projeto.pasta, ambiente, origemRelativa, destino, digest, previa.arquivos ?? 0, previa.bytes ?? 0, homedir())') && blocoEnvio.includes('textoDoCartaoDeEnvio({') && readFileSync(join(process.cwd(), 'src', 'main', 'escritasNaVps.ts'), 'utf8').includes('impressão digital da origem (md5 dos arquivos)') && blocoEnvio.includes('...(acaoDoCartao ? { acao: acaoDoCartao } : {})'))
  ok('...o rótulo do botão é exatamente `Executar`, e o id do cartão aprovado vai a enviarParaAmbiente (sem cartão, na prova, não vai)', arquiteta.ROTULO_EXECUTAR_NO_AMBIENTE === 'Executar' && blocoEnvio.includes('ROTULO_EXECUTAR_NO_AMBIENTE') && fonte.includes('cartaoDoOk = resposta.perguntaId') && fonte.includes('mod.enviarParaAmbiente(opts.projeto.pasta, ambiente, origem, destino, origensExtras, cartaoDoOk ? { cartao: cartaoDoOk } : undefined)'))
  ok('...a ficha da VPS que não reconhece a prova sem cartão que a local reconheceu e o "sem acesso" não abrem fase, não creditam observação e não entram no índice', fonte.includes("const fichasDiferentes = proSemCartao && !r.ok && r.saida.startsWith(RECUSA_ENVIO_SEM_CARTAO_DA_VPS)") && /if \(!semAcessoPelaVps && !fichasDiferentes\) atividades\.registrarObservacao\(\)/.test(fonte) && fonte.includes('chegouAoServidor(r) && !fichasDiferentes ? abrirFaseDeAmbienteDaChamada()'))
  const fonteQa = readFileSync(join(process.cwd(), 'src', 'main', 'agentes', 'ferramentas-qa.ts'), 'utf8')
  ok('dados_de_teste: o cartão ganha natureza "permissao", o rótulo "Permissão · dados de teste" e `acao`; já não recusa por ser instância', fonteQa.includes("rotulo: 'Permissão · dados de teste'") && fonteQa.includes("natureza: 'permissao'") && fonteQa.includes('...(acao ? { acao } : {})') && !/recusaNaInstancia\('criar ou limpar dado/.test(fonteQa))
}

// ---------------------------------------------------------------------------------------------------- dados_de_teste, a ferramenta
{
  const qa = await compilar('src/main/agentes/ferramentas-qa.ts', 'qa-b3b')
  const proj = mkdtempSync(join(casa, 'proj-dados-'))
  const atividade = mkdtempSync(join(casa, 'atv-dados-'))
  mkdirSync(join(proj, '.IA', 'environment'), { recursive: true })
  mkdirSync(join(casa, 'acessos', 'lab-dados'), { recursive: true })
  writeFileSync(join(proj, '.IA', 'environment', 'ambientes.json'), JSON.stringify({ teste: { host: 'h-teste', pasta: '/var/www/teste', branchBase: 'homolog', escrita: true }, producao: { host: 'h-prod', pasta: '/var/www/prod', branchBase: 'master', escrita: true } }))
  const ficha = (extra = {}) => writeFileSync(join(proj, '.IA', 'environment', 'navegador.json'), JSON.stringify({ hosts: [], logins: {}, ambienteDeTeste: 'teste', podeCriarDados: true, dadosDeTeste: { criar: ['php artisan qa:semear', 'php artisan depois'], limpar: ['php artisan qa:limpar'] }, ...extra }))
  const eventos = []
  const ctx = { atividades: { obterAtiva: () => ({ pasta: atividade, slug: 'lab' }) }, papelAtual: () => ({ papel: 'qa' }), emitir: (e) => eventos.push(e), home: casa, apelido: 'lab-dados', pastaDoProjeto: proj }
  const BLOCOS = '$ php artisan qa:semear\nfeito\n[ok — comando 1 de 2]\n\n$ php artisan depois\nfeito 2\n[ok — comando 2 de 2]'
  const chamadas = { local: [], vps: [] }
  const cartoes = []
  const montar = ({ vps, aprovar = true, idDoCartao = '1766999999999' }) => {
    const mod = {
      avaliarEscrita: () => ({ ok: true }),
      comandoEscrita: async (_p, _a, c) => (chamadas.local.push(c), { ok: true, saida: `local:${c}`, truncado: false, duracaoMs: 1 }),
      dadosDeTesteNaVps: async (_p, a, op, o) => (chamadas.vps.push({ a, op, cartao: o?.cartao }), vps(o?.cartao))
    }
    return { carregarAmbiente: async () => mod, perguntar: async (c) => (cartoes.push(c), aprovar ? { texto: 'Executar — ok', perguntaId: idDoCartao } : { texto: 'Não executar — agora não', perguntaId: idDoCartao }), rotuloDoBotao: 'Executar', aoRodar: (a, c, ok) => indice.push([a, c, ok]) }
  }
  const indice = []
  const zerar = () => {
    chamadas.local.length = 0
    chamadas.vps.length = 0
    cartoes.length = 0
    indice.length = 0
    eventos.length = 0
  }

  // fora da instância: os comandos rodam daqui, um a um, e a VPS nunca é pedida
  ficha()
  zerar()
  const fora = await qa.dadosDeTeste(ctx, { acao: 'criar' }, montar({ vps: () => ({ ok: true, saida: 'não deveria' }) }))
  ok('fora da instância: roda os comandos da ficha local em ordem (comandoEscrita), nenhum pedido à VPS, sem cartão com podeCriarDados', fora.ok && chamadas.local.join('|') === 'php artisan qa:semear|php artisan depois' && chamadas.vps.length === 0 && cartoes.length === 0 && indice.length === 2 && fora.texto.includes('2 de 2 comando(s) rodaram'), fora.texto)
  ficha({ podeCriarDados: false })
  zerar()
  const foraCartao = await qa.dadosDeTeste(ctx, { acao: 'limpar' }, montar({ vps: () => ({ ok: true, saida: 'x' }) }))
  const c0 = cartoes[0]
  ok('fora da instância o cartão de dados tem natureza "permissao", o rótulo "Permissão · dados de teste", `acao` e as opções Executar / Não executar', cartoes.length === 1 && c0.natureza === 'permissao' && c0.rotulo === 'Permissão · dados de teste' && c0.opcoes.map((o) => o.rotulo).join('|') === 'Executar|Não executar' && JSON.stringify(c0.acao) === JSON.stringify({ funcao: 'dados-de-teste', ambiente: 'teste', pasta: relativeDe(proj), operacao: 'limpar' }) && foraCartao.ok, JSON.stringify(c0))
  function relativeDe(p) {
    return p.slice(casa.length + 1).split('\\').join('/')
  }

  process.env.MIKOSHI_ACAO_BASE = BASE
  try {
    // sob a instância, ficha local dispensa o cartão e a VPS também: pede sem cartão, o arquivo e o índice vêm da saída da VPS
    ficha()
    zerar()
    const a = await qa.dadosDeTeste(ctx, { acao: 'criar' }, montar({ vps: () => ({ ok: true, saida: BLOCOS, truncado: false, duracaoMs: 5 }) }))
    ok('instância + podeCriarDados: a VPS é pedida SEM cartão, nenhum comando roda daqui e nenhum cartão abre', a.ok && chamadas.vps.length === 1 && chamadas.vps[0].cartao === undefined && chamadas.vps[0].op === 'criar' && chamadas.vps[0].a === 'teste' && chamadas.local.length === 0 && cartoes.length === 0, JSON.stringify(chamadas))
    const arq = readFileSync(join(atividade, 'provas', 'qa', 'dados-criar-1.txt'), 'utf8')
    ok('...o arquivo da prova e a resposta têm a saída da VPS ([ok — comando i de n]), "sem cartão", e cada comando entra no índice pelo texto lido', arq.includes('[ok — comando 2 de 2]') && arq.includes('sem cartão') && a.texto.includes('2 de 2 comando(s) rodaram') && JSON.stringify(indice) === JSON.stringify([['teste', 'php artisan qa:semear', true], ['teste', 'php artisan depois', true]]) && eventos.some((e) => e.event === 'dados-de-teste' && e.semCartao === true && e.ok === true), `${a.texto}\n${JSON.stringify(indice)}`)

    // a VPS exige o cartão que a ficha local dispensava: o cartão abre UMA vez e a VPS é pedida de novo, agora com o id
    zerar()
    const b = await qa.dadosDeTeste(ctx, { acao: 'criar' }, montar({ vps: (cartao) => (cartao ? { ok: true, saida: BLOCOS } : { ok: false, saida: `${arquiteta.RECUSA_DADOS_SEM_CARTAO_DA_VPS} (a ficha da VPS não marca podeCriarDados em "teste")` }) }))
    ok('a ficha da VPS exige o cartão: um cartão (com `acao` e o aviso da ficha da VPS) e a segunda chamada leva o `cartao`', b.ok && cartoes.length === 1 && chamadas.vps.length === 2 && chamadas.vps[0].cartao === undefined && chamadas.vps[1].cartao === '1766999999999' && cartoes[0].texto.includes('ficha de QA do projeto NA VPS') && cartoes[0].acao?.funcao === 'dados-de-teste' && b.texto.includes('com o ok do Jean'), JSON.stringify([chamadas, cartoes[0]?.texto]))
    zerar()
    const b2 = await qa.dadosDeTeste(ctx, { acao: 'criar' }, montar({ aprovar: false, vps: () => ({ ok: false, saida: `${arquiteta.RECUSA_DADOS_SEM_CARTAO_DA_VPS} (…)` }) }))
    ok('...se o dono não aprova, nada mais é pedido à VPS', chamadas.vps.length === 1 && b2.texto.includes('NÃO aprovou'), b2.texto)

    // ficha local pede cartão: o cartão vem ANTES e a VPS recebe o id
    ficha({ podeCriarDados: false })
    zerar()
    const c = await qa.dadosDeTeste(ctx, { acao: 'criar' }, montar({ vps: (cartao) => (cartao ? { ok: true, saida: BLOCOS } : { ok: false, saida: 'sem cartão?' }) }))
    ok('ficha local sem podeCriarDados: o cartão abre primeiro e a VPS é pedida UMA vez, com o `cartao`; o texto mostra os comandos da ficha local e diz que rodam os da VPS', c.ok && cartoes.length === 1 && chamadas.vps.length === 1 && chamadas.vps[0].cartao === '1766999999999' && cartoes[0].texto.includes('php artisan qa:semear') && /ficha de QA do projeto NA VPS/.test(cartoes[0].texto), JSON.stringify([chamadas, cartoes[0]?.texto]))
    zerar()
    const c2 = await qa.dadosDeTeste(ctx, { acao: 'criar' }, montar({ aprovar: false, vps: () => ({ ok: true, saida: BLOCOS }) }))
    ok('sem o Executar do dono nada vai à VPS', chamadas.vps.length === 0 && c2.texto.includes('NÃO aprovou'))

    // falha de um comando na VPS: o resumo diz quantos rodaram, o arquivo marca, o índice vê só o que rodou
    ficha()
    zerar()
    const FALHA = '$ php artisan qa:semear\nok\n[ok — comando 1 de 2]\n\n$ php artisan depois\nbum\n[FALHOU — comando 2 de 2]'
    const f = await qa.dadosDeTeste(ctx, { acao: 'criar' }, montar({ vps: () => ({ ok: false, saida: FALHA }) }))
    ok('comando que falha na VPS: erro com "FALHOU — 2 de 2", o arquivo marca o comando que falhou e o índice recebe os dois', !f.ok && f.texto.includes('FALHOU — 2 de 2 comando(s) rodaram') && JSON.stringify(indice) === JSON.stringify([['teste', 'php artisan qa:semear', true], ['teste', 'php artisan depois', false]]), f.texto)

    // não chegou ao servidor: sem arquivo, sem índice, sem evento
    for (const [rotulo, saida] of [['sem acesso pela VPS', `${PREFIXO_SEM_ACESSO_PELA_VPS}: sem resposta em 660 s`], ['recusado pela VPS (produção, guarda, ficha)', 'recusado: "producao" é produção (o nome diz "prod")']]) {
      zerar()
      const antes = existsSync(join(atividade, 'provas', 'qa')) ? readdirSync(join(atividade, 'provas', 'qa')).length : 0
      const r = await qa.dadosDeTeste(ctx, { acao: 'limpar' }, montar({ vps: () => ({ ok: false, saida }) }))
      const depois = existsSync(join(atividade, 'provas', 'qa')) ? readdirSync(join(atividade, 'provas', 'qa')).length : 0
      ok(`${rotulo}: NÃO rodaram, nada vira arquivo, índice nem evento "dados criados"`, !r.ok && r.texto.includes('NÃO rodaram') && depois === antes && indice.length === 0 && eventos.length === 0, r.texto)
    }
    // a guarda local ainda recusa antes de tudo (sem cartão e sem pedido)
    zerar()
    const mod = montar({ vps: () => ({ ok: true, saida: BLOCOS }) })
    const rec = await qa.dadosDeTeste(ctx, { acao: 'criar' }, { ...mod, carregarAmbiente: async () => ({ ...(await mod.carregarAmbiente()), avaliarEscrita: () => ({ ok: false, motivo: 'sudo não' }) }) })
    ok('a guarda local recusa a lista antes do cartão e do pedido à VPS', !rec.ok && rec.texto.includes('sudo não') && cartoes.length === 0 && chamadas.vps.length === 0, rec.texto)
    // produção sempre recusada, também sob a instância
    zerar()
    const prod = await qa.dadosDeTeste(ctx, { acao: 'criar', ambiente: 'producao' }, montar({ vps: () => ({ ok: true, saida: BLOCOS }) }))
    ok('produção é recusada pela ficha local antes de qualquer pedido, com o mesmo texto de fora', !prod.ok && prod.texto.includes('é produção') && chamadas.vps.length === 0 && cartoes.length === 0, prod.texto)
  } finally {
    delete process.env.MIKOSHI_ACAO_BASE
  }
}

// ---------------------------------------------------------------------------------------------------- ler_legado: a lógica extraída
{
  const chamadas = []
  const proj = mkdtempSync(join(casa, 'proj-legado-'))
  mkdirSync(join(proj, '.IA', 'environment', 'kit-leitura'), { recursive: true })
  writeFileSync(join(proj, '.IA', 'environment', 'ambientes.json'), JSON.stringify({ teste: { host: 'h-teste', pasta: '/var/www/t', branchBase: 'homolog', escrita: true, escritaExtra: ['/var/www/prova'], provaSemCartao: { pasta: '/var/www/prova' }, kitDeProva: { pasta: 'kit-leitura', base: 'https://api.teste/index.php', raiz: '/var/www/t/api' } } }))
  writeFileSync(join(proj, '.IA', 'environment', 'kit-leitura', 'ler-api.php'), '<?php echo "ler";')
  const mod = {
    pastaDeProvaDoAmbiente: () => '/var/www/prova',
    envioDeProvaSemCartao: () => ({ semCartao: true }),
    comandoDeProvaSemCartao: () => ({ semCartao: true }),
    comando: async (_p, _a, c) => (chamadas.push(['comando', c]), { ok: true, saida: 'nao-existe' }),
    enviarParaAmbiente: async (_p, _a, o, d, extras) => (chamadas.push(['envio', o, d, extras]), { ok: true, saida: 'enviados 1' }),
    comandoEscrita: async (_p, _a, c) => (chamadas.push(['escrita', c]), { ok: true, saida: 'GET 200 {"id":1}' })
  }
  const base = { pastaDoProjeto: proj, rotas: ['clientes/1'], mod, origensExtras: [] }
  const r1 = await ambientes.executarLeituraDoLegado({ ...base, origemDoKit: () => join(proj, '.IA', 'environment', 'kit-leitura') })
  ok('executarLeituraDoLegado: envia o kit à pasta de prova (com a versão do script no nome) e roda ler-api.php com a base e a raiz da ficha', r1.nomeAmb === 'teste' && r1.r.ok && chamadas.length === 3 && chamadas[1][2].startsWith('/var/www/prova/kit-leitura-') && /^php \/var\/www\/prova\/kit-leitura-[0-9a-f]{8}\/ler-api\.php --base=https:\/\/api\.teste\/index\.php --raiz=\/var\/www\/t\/api --rota=clientes\/1$/.test(chamadas[2][1]), JSON.stringify(chamadas))
  chamadas.length = 0
  const r2 = await ambientes.executarLeituraDoLegado({ ...base, rotas: ['../x'], origemDoKit: () => '' })
  const r3 = await ambientes.executarLeituraDoLegado({ ...base, origemDoKit: () => join(proj, 'sem-kit') })
  ok('rota inválida e kit sem ler-api.php: `erro` e nada enviado nem rodado', 'erro' in r2 && /rota inválida/.test(r2.erro) && 'erro' in r3 && /não tem ler-api\.php/.test(r3.erro) && chamadas.length === 0, JSON.stringify([r2, r3]))
  const r4 = await ambientes.executarLeituraDoLegado({ ...base, ambiente: 'producao', origemDoKit: () => '' })
  ok('ambiente que não tem kit na ficha (produção): pede para dizer o ambiente', 'erro' in r4 && /diga o ambiente: "teste"/.test(r4.erro), JSON.stringify(r4))
  ok('saidaDoLegado: máscara e as 12 000 últimas letras', ambientes.saidaDoLegado('a'.repeat(20000) + 'FIM').length === 12000 && ambientes.saidaDoLegado('x').length === 1)
}

// ---------------------------------------------------------------------------------------------------- a CLI da VPS (B3b)
console.log('\n(12) B3b: a CLI da VPS (envio, envio-de-prova, dados-de-teste, dados-de-teste-sem-cartao, ler-legado)')
{
  const raiz = mkdtempSync(join(casa, 'cli-b3b-'))
  const logDoSsh = join(raiz, 'ssh.log')
  writeFileSync(logDoSsh, '')
  const dubleSsh = join(raiz, 'ssh-duble.mjs')
  // O servidor de mentira: grava o script que recebeu; "tar -C" lê o tar do stdin e responde a contagem e (se FAKE_MD5) a impressão digital;
  // "FALHA" sai 3; o resto responde "feito: <script>".
  writeFileSync(
    dubleSsh,
    [
      "import { appendFileSync } from 'node:fs'",
      "const script = process.argv[process.argv.length - 1] || ''",
      "appendFileSync(process.env.FAKE_SSH_LOG, script + '\\n')",
      "if (script.includes(\"tar -C '\")) {",
      "  process.stdin.on('data', () => {})",
      "  process.stdin.on('end', () => { process.stdout.write('3\\n' + (process.env.FAKE_MD5 ? process.env.FAKE_MD5 + '  -\\n' : '')); process.exit(0) })",
      "} else if (script.includes('FALHA')) { process.stderr.write('falha simulada\\n'); process.exit(3)",
      "} else { process.stdout.write('feito: ' + script + '\\n'); process.exit(0) }"
    ].join('\n')
  )
  const proj = join(casa, 'projetos', 'b3b')
  mkdirSync(join(proj, '.IA', 'environment', 'kit-leitura'), { recursive: true })
  writeFileSync(
    join(proj, '.IA', 'environment', 'ambientes.json'),
    JSON.stringify({
      teste: { host: 'h-teste', pasta: '/var/www/t', branchBase: 'homolog', escrita: true, leituraExtra: ['/var/www/prova'], escritaExtra: ['/var/www/prova'], provaSemCartao: { pasta: '/var/www/prova' }, kitDeProva: { pasta: 'kit-leitura', base: 'https://api.teste/index.php', raiz: '/var/www/t/api' } },
      producao: { host: 'h-prod', pasta: '/var/www/prod', branchBase: 'master', escrita: true }
    })
  )
  writeFileSync(join(proj, '.IA', 'environment', 'kit-leitura', 'ler-api.php'), '<?php echo "ler";')
  writeFileSync(join(proj, '.IA', 'environment', 'kit-leitura', 'LEIA.md'), 'leia')
  const ficha = (extra = {}) => writeFileSync(join(proj, '.IA', 'environment', 'navegador.json'), JSON.stringify({ hosts: [], logins: {}, ambienteDeTeste: 'teste', podeCriarDados: false, dadosDeTeste: { criar: ['php artisan qa:semear', 'php artisan FALHA', 'php artisan depois'], limpar: ['php artisan qa:limpar'] }, ...extra }))
  const sshLog = () => readFileSync(logDoSsh, 'utf8').split('\n').filter(Boolean)
  const limparLog = () => writeFileSync(logDoSsh, '')
  const espera = join(raiz, 'espera')
  mkdirSync(join(espera, 'sub'), { recursive: true })
  writeFileSync(join(espera, 'a.txt'), 'aaa')
  writeFileSync(join(espera, 'sub', 'b.txt'), 'bbb')
  const digestDaEspera = amb.impressaoDigitalLocal(espera)
  const cli = (args, { env = {}, entrada } = {}) => {
    const r = spawnSync(process.execPath, [join(process.cwd(), 'ponte', 'ambiente.mjs'), proj, ...args], {
      encoding: 'utf8',
      timeout: 30_000,
      input: entrada,
      env: { ...process.env, HOME: casa, MIKOSHI_ACAO_BASE: BASE, MIKOSHI_EXECUTOR: '1', AMBIENTE_SSH_CMD: dubleSsh, FAKE_SSH_LOG: logDoSsh, FAKE_MD5: '', ...env }
    })
    const linhas = (r.stdout ?? '').split('\n').filter(Boolean)
    let json = null
    try {
      json = JSON.parse(linhas[0])
    } catch {
      // sem JSON
    }
    return { r, linhas, json }
  }
  const forma = (j) => j && JSON.stringify(Object.keys(j).slice(0, 4)) === JSON.stringify(['ok', 'saida', 'truncado', 'duracaoMs'])

  // ---- envio
  limparLog()
  limpar()
  const DEST = '/var/www/t/web/novo'
  const v1 = cli(['envio', 'teste', espera, DEST], { env: { MIKOSHI_DIGEST_ESPERADO: 'a'.repeat(32) } })
  ok('envio com MIKOSHI_DIGEST_ESPERADO diferente: "o conteúdo mudou depois do ok do Jean", saída 1, UMA linha e o servidor não é tocado', v1.json?.ok === false && v1.json.saida === 'recusado: o conteúdo mudou depois do ok do Jean' && v1.r.status === 1 && v1.linhas.length === 1 && forma(v1.json) && sshLog().length === 0, `${v1.r.stdout} ${v1.r.stderr} ${sshLog()}`)
  const v2 = cli(['envio', 'teste', espera, DEST], { env: { MIKOSHI_DIGEST_ESPERADO: digestDaEspera, FAKE_MD5: digestDaEspera } })
  ok('envio com a impressão digital certa: roda o envio de verdade (tar | ssh), com a conferência local × remota "igual nos dois lados", saída 0', v2.json?.ok === true && v2.r.status === 0 && /enviados 2 arquivo\(s\) para \/var\/www\/t\/web\/novo/.test(v2.json.saida) && v2.json.saida.includes('igual nos dois lados') && sshLog().length === 1 && sshLog()[0].includes(`mkdir -- '${DEST}'`), `${v2.r.stdout} ${v2.r.stderr}`)
  limparLog()
  const v3 = cli(['envio', 'teste', espera, DEST], { env: { MIKOSHI_DIGEST_ESPERADO: digestDaEspera, FAKE_MD5: 'f'.repeat(32) } })
  ok('a impressão digital que chegou lá diferente da local: o envio FALHA (ok false) com o aviso, como sempre', v3.json?.ok === false && v3.json.saida.includes('impressão digital DIFERENTE') && v3.r.status === 1, v3.json?.saida)
  limparLog()
  const v4 = cli(['envio', 'teste', espera, DEST])
  ok('sem MIKOSHI_DIGEST_ESPERADO o envio não confere a impressão do cartão (o executor decide se a exige) mas mantém todas as guardas', v4.json?.ok === true && sshLog().length === 1, `${v4.r.stdout}`)
  limparLog()
  const segredoDir = join(raiz, 'espera-segredo')
  mkdirSync(segredoDir, { recursive: true })
  writeFileSync(join(segredoDir, '.env'), 'X=1')
  writeFileSync(join(segredoDir, 'ok.txt'), 'ok')
  const v5 = cli(['envio', 'teste', segredoDir, DEST])
  const v6 = cli(['envio', 'teste', espera, '/etc/nginx/novo'])
  const v7 = cli(['envio', 'teste', 'relativa/espera', DEST])
  const v8 = cli(['envio', 'inexistente', espera, DEST])
  ok('as guardas de hoje valem na VPS: nome de segredo, destino fora da pasta do ambiente, pasta de espera relativa e ambiente que não existe recusam SEM tocar o servidor', [v5, v6, v7, v8].every((v) => v.json?.ok === false && v.json.saida.startsWith('recusado: ') && v.r.status === 1) && /segredo/.test(v5.json.saida) && /fora de/.test(v6.json.saida) && sshLog().length === 0, JSON.stringify([v5.json, v6.json, v7.json, v8.json]))

  // ---- envio-de-prova
  const p1 = cli(['envio-de-prova', 'teste', espera, DEST])
  ok('envio-de-prova para fora da pasta de prova: "só roda com o ok do Jean no cartão", sem tocar o servidor', p1.json?.ok === false && p1.json.saida === 'recusado: este envio só roda com o ok do Jean no cartão (a ficha da VPS não o reconhece como prova sem cartão)' && p1.json.saida.startsWith(arquiteta.RECUSA_ENVIO_SEM_CARTAO_DA_VPS) && p1.r.status === 1 && sshLog().length === 0, `${p1.r.stdout}`)
  const p2 = cli(['envio-de-prova', 'teste', espera, '/var/www/prova/rota-x'], { env: { FAKE_MD5: digestDaEspera, MIKOSHI_DIGEST_ESPERADO: digestDaEspera } })
  ok('envio-de-prova para um subdiretório novo da pasta de prova da ficha DA VPS: envia', p2.json?.ok === true && sshLog().length === 1 && sshLog()[0].includes("mkdir -- '/var/www/prova/rota-x'"), `${p2.r.stdout} ${p2.r.stderr}`)
  limparLog()
  const p3 = cli(['envio-de-prova', 'teste', espera, '/var/www/prova/rota-y'], { env: { MIKOSHI_DIGEST_ESPERADO: 'b'.repeat(32) } })
  ok('envio-de-prova também confere a impressão digital quando a variável vem', p3.json?.ok === false && p3.json.saida === 'recusado: o conteúdo mudou depois do ok do Jean' && sshLog().length === 0)
  const p4 = cli(['envio-de-prova', 'producao', espera, '/var/www/prova/rota-z'])
  ok('envio-de-prova em produção: nunca (a ficha de lá não tem prova em ambiente "prod")', p4.json?.ok === false && p4.json.saida.startsWith('recusado: ') && sshLog().length === 0, p4.json?.saida)

  // ---- dados de teste
  limparLog()
  ficha({ podeCriarDados: false })
  const s1 = cli(['dados-de-teste-sem-cartao', 'criar'])
  ok('dados-de-teste-sem-cartao com a ficha de mentira EXIGINDO cartão: "só rodam com o ok do Jean no cartão", sem tocar o servidor', s1.json?.ok === false && s1.json.saida.startsWith(arquiteta.RECUSA_DADOS_SEM_CARTAO_DA_VPS) && s1.r.status === 1 && sshLog().length === 0 && forma(s1.json), `${s1.r.stdout}`)
  const s2 = cli(['dados-de-teste', 'criar'])
  ok('dados-de-teste (com o ok do dono já conferido) roda os comandos da ficha DA VPS em ordem e PARA no primeiro que falha', s2.json?.ok === false && s2.r.status === 1 && sshLog().length === 2 && sshLog()[0].includes("cd '/var/www/t' && php artisan qa:semear") && sshLog()[1].includes('php artisan FALHA') && s2.json.saida.includes('[ok — comando 1 de 3]') && s2.json.saida.includes('[FALHOU — comando 2 de 3]') && s2.json.saida.includes('(não rodou: um comando anterior falhou)') && !sshLog().some((l) => l.includes('depois')), `${s2.json?.saida}\n${sshLog().join('\n')}`)
  limparLog()
  ficha({ podeCriarDados: true, dadosDeTeste: { criar: ['php artisan qa:semear', 'php artisan depois'], limpar: ['php artisan qa:limpar'] } })
  const s3 = cli(['dados-de-teste-sem-cartao', 'criar'])
  ok('dados-de-teste-sem-cartao com a ficha da VPS dispensando o cartão (podeCriarDados): roda os dois, saída 0, cada bloco com $ comando, saída e a marca', s3.json?.ok === true && s3.r.status === 0 && sshLog().length === 2 && s3.json.saida.includes('$ php artisan qa:semear') && s3.json.saida.includes('[ok — comando 2 de 2]'), `${s3.json?.saida}`)
  limparLog()
  const s4 = cli(['dados-de-teste-sem-cartao', 'limpar', 'teste'])
  ok('limpar com o ambiente igual ao da ficha é aceito e roda dadosDeTeste.limpar', s4.json?.ok === true && sshLog().length === 1 && sshLog()[0].includes('php artisan qa:limpar'), s4.json?.saida)
  limparLog()
  const s5 = cli(['dados-de-teste-sem-cartao', 'criar', 'producao'])
  const s6 = cli(['dados-de-teste', 'criar', 'producao'])
  ok('produção é recusada SEMPRE (com e sem cartão), sem tocar o servidor', [s5, s6].every((s) => s.json?.ok === false && /é produção/.test(s.json.saida) && s.json.saida.startsWith('recusado: ')) && sshLog().length === 0, JSON.stringify([s5.json, s6.json]))
  ficha({ ambienteDeTeste: 'producao', podeCriarDados: true })
  const s7 = cli(['dados-de-teste-sem-cartao', 'criar'])
  ok('...nem quando é a PRÓPRIA ficha que declara "producao" como ambienteDeTeste', s7.json?.ok === false && /é produção/.test(s7.json.saida) && sshLog().length === 0, s7.json?.saida)
  ficha({ podeCriarDados: true })
  const s8 = cli(['dados-de-teste-sem-cartao', 'apagar'])
  const s9 = cli(['dados-de-teste-sem-cartao', 'criar', 'outro-teste'])
  ok('operação inventada e ambiente que não é o da ficha: recusados sem tocar o servidor', s8.json?.ok === false && s9.json?.ok === false && /não é ele|não declara/.test(s9.json.saida) && sshLog().length === 0, JSON.stringify([s8.json, s9.json]))
  writeFileSync(join(proj, '.IA', 'environment', 'navegador.json'), JSON.stringify({ hosts: [], logins: {}, ambienteDeTeste: 'teste', podeCriarDados: true, dadosDeTeste: { criar: ['sudo reboot'], limpar: [] } }))
  const s10 = cli(['dados-de-teste-sem-cartao', 'criar'])
  ok('comando que a guarda de escrita recusa recusa a lista inteira (nada roda)', s10.json?.ok === false && /Recusado antes de rodar/.test(s10.json.saida) && sshLog().length === 0, s10.json?.saida)

  // ---- ler-legado
  limparLog()
  ficha()
  const lg = cli(['ler-legado', 'teste'], { entrada: JSON.stringify({ rotas: ['clientes/1', 'listas/ie'] }) })
  const log = sshLog()
  ok('ler-legado: usa o kit da ficha DA VPS: ls -d de leitura, envio do kit à pasta de prova e php ler-api.php com a base e a raiz, saída 0', lg.json?.ok === true && lg.r.status === 0 && log.length === 3 && log[0].includes("ls -d '/var/www/prova/kit-leitura-") && log[1].includes("tar -C '/var/www/prova/kit-leitura-") && /php \/var\/www\/prova\/kit-leitura-[0-9a-f]{8}\/ler-api\.php --base=https:\/\/api\.teste\/index\.php --raiz=\/var\/www\/t\/api --rota=clientes\/1 --rota=listas\/ie/.test(log[2]) && lg.json.saida.includes('feito:'), `${lg.r.stdout} ${lg.r.stderr}\n${log.join('\n')}`)
  limparLog()
  const lg2 = cli(['ler-legado', 'teste'], { entrada: JSON.stringify({ rotas: ['../x'] }) })
  const lg3 = cli(['ler-legado', 'teste'], { entrada: 'não é json' })
  const lg4 = cli(['ler-legado', 'teste'], { entrada: JSON.stringify({ rotas: ['a', 'b', 'c', 'd', 'e', 'f'] }) })
  ok('ler-legado com rota inválida, stdin torto ou 6 rotas: recusado, sem tocar o servidor', [lg2, lg3, lg4].every((l) => l.json?.ok === false && l.json.saida.startsWith('recusado: ') && l.r.status === 1) && sshLog().length === 0, JSON.stringify([lg2.json, lg3.json, lg4.json]))
  rmSync(join(proj, '.IA', 'environment', 'kit-leitura', 'ler-api.php'))
  const lg5 = cli(['ler-legado', 'teste'], { entrada: JSON.stringify({ rotas: ['clientes/1'] }) })
  ok('ficha sem o ler-api.php do kit: recusado ("não tem ler-api.php"), sem tocar o servidor', lg5.json?.ok === false && /ler-api\.php/.test(lg5.json.saida) && sshLog().length === 0, lg5.json?.saida)
  ok('a CLI ignora MIKOSHI_ACAO_BASE/MIKOSHI_EXECUTOR nos cinco subcomandos (nenhum pedido gravado) e uma linha só por chamada', !existsSync(PEDIDO) && [v1, v2, p1, s1, lg].every((c) => c.linhas.length === 1))
  const desc = cli(['envio-misterioso', 'x'])
  ok('subcomando desconhecido continua recusado', desc.json?.ok === false && /subcomando desconhecido/.test(desc.json.saida))
}

// ---------------------------------------------------------------------------------------------------- o plano de publicação (B4)
console.log('\n(13) B4: o plano de publicação por procuração (pedido, cartão com `acao`, builds na instância, CLI da VPS)')
{
  const pa = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs')).href)
  const proj = join(casa, 'projetos', 'b4')
  const repoWeb = join(proj, 'Web')
  mkdirSync(join(proj, '.IA', 'environment'), { recursive: true })
  mkdirSync(repoWeb, { recursive: true })
  const BUILD_OK = 'mkdir -p dist && echo ok > dist/index.html && echo construiu-o-web'
  writeFileSync(
    join(proj, '.IA', 'environment', 'ambientes.json'),
    JSON.stringify({
      homologacao: {
        host: 'h-hml',
        pasta: '/var/www/hml',
        branchBase: 'homolog',
        escrita: true,
        publicaNoOkDoPlano: true,
        publicacao: { receita: ['envie para .novo', 'troque no ar'], build: { Web: BUILD_OK }, aposMerge: { passos: [{ tipo: 'comando', comando: 'chmod g+s storage/logs' }], conferir: [] } }
      },
      'homologacao-sem-merge': { host: 'h-hml2', pasta: '/var/www/hml2', branchBase: 'homolog', escrita: true, publicaNoOkDoPlano: true },
      teste: { host: 'h-teste', pasta: '/var/www/t', branchBase: 'homolog', escrita: true },
      producao: { host: 'h-prod', pasta: '/var/www/prod', branchBase: 'master', escrita: true, publicaNoOkDoPlano: true }
    })
  )
  const REPOS = { Web: repoWeb }
  const DEST = '/var/www/hml/web.novo'
  const comInstancia = async (fn) => {
    process.env.MIKOSHI_ACAO_BASE = BASE
    try {
      return await fn()
    } finally {
      delete process.env.MIKOSHI_ACAO_BASE
    }
  }
  const PLANO = [
    { tipo: 'build', repositorio: 'Web', comando: BUILD_OK },
    { tipo: 'enviar', origem: 'Web/dist', destino: DEST },
    { tipo: 'comando', comando: 'chmod g+s storage/logs' }
  ]
  const CONFERIR = [
    { comando: 'cat versao.txt', esperadoTexto: '6.6' },
    { url: 'https://homolog.exemplo.com.br/versao', esperadoStatus: 200 }
  ]

  // ---- a ordem dos builds: só numa instância
  const fora = amb.avaliarPlano(proj, 'homologacao', [{ tipo: 'comando', comando: 'chmod g+s storage/logs' }, PLANO[0]], [], [], { repositorios: REPOS })
  const dentro = await comInstancia(() => amb.avaliarPlano(proj, 'homologacao', [{ tipo: 'comando', comando: 'chmod g+s storage/logs' }, PLANO[0]], [], [], { repositorios: REPOS }))
  ok('fora da instância o build depois de um comando continua valendo (a VPS de sempre não muda)', fora.ok === true, fora.problemas?.join('; '))
  ok('numa instância o build depois de um passo que toca o servidor é recusado cedo, com a frase que manda pôr os builds no começo', dentro.ok === false && /builds rodam NA INSTÂNCIA[^]*ANTES do primeiro passo que toca o servidor \(o passo 1\)[^]*ponha os builds no começo/.test(dentro.problemas.join(' ')), dentro.problemas?.join('; '))
  const depoisDeEnviar = await comInstancia(() => amb.avaliarPlano(proj, 'homologacao', [PLANO[0], { tipo: 'enviar', origem: 'Web/dist', destino: DEST }, { ...PLANO[0] }], [], [], { repositorios: REPOS, depoisDosBuilds: true }))
  ok('...e o build depois de um `enviar` também (as duas regras, a antiga e a nova, dizem o mesmo)', depoisDeEnviar.ok === false, depoisDeEnviar.problemas?.join('; '))

  // ---- a origem que o build ainda vai gerar
  rmSync(join(repoWeb, 'dist'), { recursive: true, force: true })
  const semDist = await comInstancia(() => amb.avaliarPlano(proj, 'homologacao', PLANO, [], [], { repositorios: REPOS }))
  const comFolga = await comInstancia(() => amb.avaliarPlano(proj, 'homologacao', PLANO, [], [], { repositorios: REPOS, depoisDosBuilds: true }))
  const foraComFolga = amb.avaliarPlano(proj, 'homologacao', PLANO, [], [], { repositorios: REPOS, depoisDosBuilds: true })
  ok('sem o dist, a avaliação de sempre recusa ("não existe"); com a folga dos builds, numa instância, aceita', semDist.ok === false && /não existe/.test(semDist.problemas.join(' ')) && comFolga.ok === true, JSON.stringify([semDist.problemas, comFolga.problemas]))
  ok('...e a folga NÃO vale fora da instância (a VPS de sempre mantém a guarda como está)', foraComFolga.ok === false && /não existe/.test(foraComFolga.problemas.join(' ')))

  // ---- os builds rodam na instância, em ordem, e o resultado vem no formato de executarPlano
  const construido = await comInstancia(async () => {
    const av = amb.avaliarPlano(proj, 'homologacao', PLANO, [], [], { repositorios: REPOS, depoisDosBuilds: true })
    return { av, feitos: await amb.rodarBuildsDoPlano(av) }
  })
  const b0 = construido.feitos.builds[0]
  ok('rodarBuildsDoPlano: o build rodou na pasta do repositório (dist criado), n/tipo/rótulo/estado/saída no formato dos passos', construido.feitos.ok === true && construido.feitos.builds.length === 1 && b0.n === 1 && b0.tipo === 'build' && b0.estado === 'rodou' && b0.ok === true && /construiu-o-web/.test(b0.saida) && existsSync(join(repoWeb, 'dist', 'index.html')), JSON.stringify(construido.feitos))
  const depois = await comInstancia(() => amb.avaliarPlano(proj, 'homologacao', PLANO, CONFERIR, [], { repositorios: REPOS }))
  ok('depois do build a avaliação de verdade (sem a folga) passa, com a contagem da pasta', depois.ok === true && depois.itens[1].previa.arquivos === 1, JSON.stringify(depois.problemas))

  // build que falha: o resultado já vem inteiro, e nenhum pedido sai
  limpar()
  const REPOS_FALHA = { Web: repoWeb }
  const falhaBuild = await comInstancia(async () => {
    const ficha = join(proj, '.IA', 'environment', 'ambientes.json')
    const original = readFileSync(ficha, 'utf8')
    writeFileSync(ficha, original.replace(BUILD_OK, 'echo quebrou && exit 3'))
    try {
      const plano = [{ tipo: 'build', repositorio: 'Web', comando: 'echo quebrou && exit 3' }, PLANO[1], PLANO[2]]
      const av = amb.avaliarPlano(proj, 'homologacao', plano, CONFERIR, [], { repositorios: REPOS_FALHA })
      return { av, feitos: await amb.rodarBuildsDoPlano(av) }
    } finally {
      writeFileSync(ficha, original)
    }
  })
  const rf = falhaBuild.feitos.resultado
  ok('build que falha: ok false, o build "falhou" com a saída, os demais passos e todas as conferências "não rodou", e a guarda já tinha avaliado o plano', falhaBuild.av.ok === true && falhaBuild.feitos.ok === false && rf.ok === false && rf.passos.map((p) => p.estado).join() === 'falhou,nao-rodou,nao-rodou' && /quebrou/.test(rf.passos[0].saida) && rf.conferencias.length === 2 && rf.conferencias.every((c) => c.estado === 'nao-rodou'), JSON.stringify(rf))
  ok('...e nada foi pedido à VPS (o canal ficou sem pedido)', !existsSync(PEDIDO))

  // ---- planoParaAVps: o que vai ao pedido e ao cartão
  const montado = await comInstancia(() => amb.planoParaAVps(proj, 'homologacao', depois))
  const digestDoDist = amb.impressaoDigitalLocal(join(repoWeb, 'dist'))
  ok('planoParaAVps: sem os builds, a origem do `enviar` RELATIVA à casa, a impressão digital certa (na ordem dos envios) e as conferências em snake_case', montado.ok === true && JSON.stringify(montado.passos) === JSON.stringify([{ tipo: 'enviar', origem: 'projetos/b4/Web/dist', destino: DEST }, { tipo: 'comando', comando: 'chmod g+s storage/logs' }]) && JSON.stringify(montado.digests) === JSON.stringify([digestDoDist]) && JSON.stringify(montado.conferir) === JSON.stringify([{ comando: 'cat versao.txt', esperado_texto: '6.6' }, { url: 'https://homolog.exemplo.com.br/versao', esperado_status: 200 }]), JSON.stringify(montado))
  const soBuild = await comInstancia(() => amb.planoParaAVps(proj, 'homologacao', { ok: true, itens: [{ n: 1, tipo: 'build' }], conferencias: [] }))
  ok('plano só de build não vai à VPS (não há o que mandar ao servidor)', soBuild.ok === false && /nenhum passo que toque o servidor/.test(soBuild.motivo), JSON.stringify(soBuild))
  const nomeRuim = await comInstancia(() => amb.planoParaAVps(proj, 'homologacao com espaço', depois))
  // 20 comandos de 3900 caracteres (cada um dentro do teto de 4000 do executor): o que passa dos 60 KB é a SOMA, não um passo ou uma conferência só
  const grande = await comInstancia(() => amb.planoParaAVps(proj, 'homologacao', { ...depois, itens: [...depois.itens, ...Array.from({ length: 20 }, (_, i) => ({ n: 10 + i, tipo: 'comando', comando: `echo ${'x'.repeat(3900)}` }))] }))
  ok('nome de ambiente que o executor recusa e plano maior que 60 KB: recusados ANTES do cartão, com a frase', nomeRuim.ok === false && /caractere que o executor não aceita/.test(nomeRuim.motivo) && grande.ok === false && /canal leva no máximo 60 KB/.test(grande.motivo), JSON.stringify([nomeRuim, grande.motivo]))
  ok('o plano de 60 KB que passou na conta não é recusado de novo pelo canal (a conta usa o pior caso do envelope)', cliente.tamanhoDoPedidoEmBytes({ funcao: 'plano', pastaProjeto: proj, nomeAmbiente: 'homologacao', texto: JSON.stringify({ x: 'y'.repeat(100) }), cartao: '0'.repeat(20) }, casa) < cliente.TETO_DO_PEDIDO_BYTES && cliente.tamanhoDoPedidoEmBytes({ funcao: 'plano', pastaProjeto: join(tmpdir(), 'fora'), nomeAmbiente: 'h', texto: '{}' }, casa) === null)

  // ---- executarPlanoPelaVps: o pedido e o resultado juntado (executor de mentira)
  limpar()
  const respostaDaVps = (p) => {
    const c = JSON.parse(p.texto)
    return {
      ok: true,
      resultado: {
        ok: false,
        saida: '',
        truncado: false,
        duracaoMs: 5,
        passos: [
          { n: 1, tipo: 'enviar', rotulo: 'enviar `/espera/1` → `x`', estado: 'rodou', ok: true, saida: 'enviados 1', truncado: false, duracaoMs: 2 },
          { n: 2, tipo: 'comando', rotulo: '`chmod`', estado: 'falhou', ok: false, saida: `falhou: ${c.passos.length} passos`, truncado: false, duracaoMs: 1 }
        ],
        conferencias: [
          { n: 1, tipo: 'comando', rotulo: 'x', estado: 'nao-rodou', ok: false, saida: '', truncado: false, duracaoMs: 0 },
          { n: 2, tipo: 'url', rotulo: 'y', estado: 'nao-rodou', ok: false, saida: '', truncado: false, duracaoMs: 0 }
        ]
      }
    }
  }
  const ex = executorDeMentira(respostaDaVps)
  const rCartao = await comInstancia(() => amb.executarPlanoPelaVps(proj, 'homologacao', depois, montado, construido.feitos.builds, { autorizacao: 'cartao', cartao: '1766111111111', reloadDepoisDosPassos: true }))
  const rPlano = await comInstancia(() => amb.executarPlanoPelaVps(proj, 'homologacao', depois, montado, construido.feitos.builds, { autorizacao: 'plano' }))
  const rMerge = await comInstancia(() => amb.executarPlanoPelaVps(proj, 'homologacao', depois, montado, construido.feitos.builds, { autorizacao: 'merge', reloadDepoisDosPassos: false }))
  await ex.parar()
  const [q1, q2, q3] = ex.vistos
  const textoDe = (q) => JSON.parse(q.texto)
  ok('o pedido `plano` tem funcao "plano", os campos do contrato (com `cartao` por último, só no caso do cartão) e 1 800 000 ms', q1.funcao === 'plano' && JSON.stringify(Object.keys(q1)) === JSON.stringify(['id', 'em', 'tipo', 'funcao', 'pasta', 'ambiente', 'texto', 'timeoutMs', 'cartao']) && q1.timeoutMs === 1_800_000 && q1.cartao === '1766111111111' && q1.pasta === 'projetos/b4' && q1.ambiente === 'homologacao' && cliente.TIMEOUT_DO_PLANO_MS === 1_800_000 && cliente.FOLGA_DO_EXECUTOR_MS === 60_000, JSON.stringify(Object.keys(q1)))
  ok('o texto é { passos, conferir, digests, opcoes, autorizacao }: os builds NÃO vão, os digests seguem a ordem dos envios', JSON.stringify(Object.keys(textoDe(q1))) === JSON.stringify(['passos', 'conferir', 'digests', 'opcoes', 'autorizacao']) && !JSON.stringify(textoDe(q1).passos).includes('build') && JSON.stringify(textoDe(q1).digests) === JSON.stringify([digestDoDist]) && JSON.stringify(textoDe(q1).passos) === JSON.stringify(montado.passos), q1.texto.slice(0, 300))
  ok('autorizacao certa nos três casos: "cartao" (com o id do cartão e o reload pedido), "plano" e "merge" (sem `cartao`)', textoDe(q1).autorizacao === 'cartao' && textoDe(q1).opcoes.reloadDepoisDosPassos === true && textoDe(q2).autorizacao === 'plano' && !('cartao' in q2) && textoDe(q2).opcoes.reloadDepoisDosPassos === false && textoDe(q3).autorizacao === 'merge' && !('cartao' in q3), JSON.stringify([q1.cartao, textoDe(q2).autorizacao, textoDe(q3).autorizacao]))
  ok('o resultado junta o build daqui e os passos da VPS na ordem do plano, com o n e o rótulo que o Jean leu (não os da VPS)', rCartao.passos.length === 3 && rCartao.passos.map((p) => `${p.n}:${p.tipo}:${p.estado}`).join() === '1:build:rodou,2:enviar:rodou,3:comando:falhou' && rCartao.passos[1].rotulo === depois.itens[1].rotulo && rCartao.passos[0].saida.includes('construiu-o-web') && rCartao.ok === false && rCartao.conferencias.length === 2 && rCartao.conferencias[0].rotulo === depois.conferencias[0].rotulo, JSON.stringify(rCartao.passos.map((p) => [p.n, p.tipo, p.estado, p.rotulo])))
  ok('...e um resultado `recusado` não aparece num plano que rodou (só passos que falharam)', !('recusado' in rCartao) && !('recusado' in rPlano) && !('recusado' in rMerge))

  // ---- o que NÃO vira publicado: sem acesso, recusa de quem autoriza, id do cartão inconsistente
  limpar()
  const exSemAcesso = executorDeMentira(() => ({ ok: false, saida: 'o cartão não foi visto sair da instância' }))
  const semAcesso = await comInstancia(() => amb.executarPlanoPelaVps(proj, 'homologacao', depois, montado, construido.feitos.builds, { autorizacao: 'cartao', cartao: '1766111111112' }))
  await exSemAcesso.parar()
  ok('"sem acesso ao ambiente pela VPS": ok false, `recusado`, o prefixo, o build que rodou aqui preservado e o resto "não rodou"', semAcesso.ok === false && semAcesso.recusado === true && semAcesso.saida.startsWith(`${PREFIXO_SEM_ACESSO_PELA_VPS}: `) && arquiteta.leituraSemAcessoPelaVps(semAcesso) && semAcesso.passos.map((p) => p.estado).join() === 'rodou,nao-rodou,nao-rodou', JSON.stringify(semAcesso))
  limpar()
  const exRecusa = executorDeMentira(() => ({ ok: true, resultado: { ok: false, saida: `${arquiteta.RECUSA_PLANO_SEM_CARTAO_DA_VPS} (a ficha da VPS não dispensa o cartão)`, truncado: false, duracaoMs: 0 } }))
  const recusadoPelaVps = await comInstancia(() => amb.executarPlanoPelaVps(proj, 'homologacao', depois, montado, construido.feitos.builds, { autorizacao: 'plano' }))
  await exRecusa.parar()
  ok('a VPS que recusa (a ficha dela não dispensa o cartão: a CLI devolve só `ok: false` e a frase, sem passos nem a marca) volta `recusado`, sem o prefixo de acesso e com todos os passos do servidor "não rodou"', recusadoPelaVps.ok === false && recusadoPelaVps.recusado === true && recusadoPelaVps.saida.startsWith(arquiteta.RECUSA_PLANO_SEM_CARTAO_DA_VPS) && !arquiteta.leituraSemAcessoPelaVps(recusadoPelaVps) && recusadoPelaVps.passos.map((p) => p.estado).join() === 'rodou,nao-rodou,nao-rodou', JSON.stringify(recusadoPelaVps))
  limpar()
  const semPedido = await comInstancia(async () => [
    await amb.executarPlanoPelaVps(proj, 'homologacao', depois, montado, [], { autorizacao: 'cartao' }),
    await amb.executarPlanoPelaVps(proj, 'homologacao', depois, montado, [], { autorizacao: 'plano', cartao: '123' }),
    await amb.executarPlanoPelaVps(proj, 'homologacao', depois, montado, [], { autorizacao: 'qualquer' })
  ])
  ok('cartão sem id, id sem cartão e autorização inventada: recusados aqui, nenhum pedido gravado', semPedido.every((r) => r.ok === false && r.recusado === true && r.saida.startsWith('recusado: ')) && !existsSync(PEDIDO), JSON.stringify(semPedido.map((r) => r.saida)))

  // ---- o cliente confere a FORMA do texto antes de ir
  limpar()
  const base = { passos: [{ tipo: 'comando', comando: 'chmod g+s x' }], conferir: [], digests: [], opcoes: {}, autorizacao: 'plano' }
  const feio = []
  for (const [texto, cartao] of [
    ['não é json'], [{ ...base, autorizacao: 'outra' }], [{ ...base, autorizacao: 'cartao' }], [base, '123'], [{ ...base, passos: [] }],
    [{ ...base, passos: [{ tipo: 'build', repositorio: 'Web', comando: 'x' }] }],
    [{ ...base, passos: [{ tipo: 'enviar', origem: 'projetos/b4/Web/dist', destino: DEST }] }],
    [{ ...base, passos: [{ tipo: 'enviar', origem: '/etc', destino: DEST }], digests: ['a'.repeat(32)] }],
    [{ ...base, passos: [{ tipo: 'enviar', origem: 'projetos/b4/Web/dist', destino: 'relativo' }], digests: ['a'.repeat(32)] }],
    [{ ...base, passos: [{ tipo: 'enviar', origem: 'projetos/b4/Web/dist', destino: DEST }], digests: ['XYZ'] }],
    [{ ...base, conferir: [1, 2, 3, 4, 5, 6].map(() => ({ comando: 'x' })) }]
  ]) {
    const r = await pedir({ funcao: 'plano', pastaProjeto: proj, nomeAmbiente: 'homologacao', texto: typeof texto === 'string' ? texto : JSON.stringify(texto), ...(cartao ? { cartao } : {}) }, { esperaMs: 200 })
    feio.push(r.ok === false && r.saida.startsWith(PREFIXO_SEM_ACESSO_PELA_VPS) && !existsSync(PEDIDO))
  }
  ok('texto torto, autorização inventada, cartão fora de lugar, 0 passos, build no pedido, envio sem digest, origem/destino fora da régua, digest que não é md5 e 6 conferências: nenhum vai à VPS', feio.every(Boolean), JSON.stringify(feio))
  limpar()
  const gigante = await pedir({ funcao: 'plano', pastaProjeto: proj, nomeAmbiente: 'homologacao', texto: JSON.stringify({ ...base, conferir: [{ comando: 'cat x', esperado_texto: 'x'.repeat(70_000) }] }) }, { esperaMs: 200 })
  ok('o canal recusa o plano de mais de 60 KB com a frase do plano (não a da consulta), sem gravar nada', gigante.ok === false && /plano vai à VPS num pedido de \d+ KB[^]*60 KB[^]*divida em dois planos/.test(gigante.saida) && !existsSync(PEDIDO), gigante.saida)

  // Os tetos do executor valem antes do cartão: comando de mais de 4000 caracteres (ou com NUL), 26 passos e conferência de mais de 2000 caracteres de JSON
  const comandoLongo = await comInstancia(() => amb.planoParaAVps(proj, 'homologacao', { ...depois, itens: [...depois.itens, { n: 9, tipo: 'comando', comando: `echo ${'x'.repeat(4000)}` }] }))
  const comandoComNul = await comInstancia(() => amb.planoParaAVps(proj, 'homologacao', { ...depois, itens: [...depois.itens, { n: 9, tipo: 'comando', comando: 'echo a\0b' }] }))
  const conferenciaLonga = await comInstancia(() => amb.planoParaAVps(proj, 'homologacao', { ...depois, conferencias: [{ n: 1, tipo: 'comando', comando: 'cat versao.txt', esperadoTexto: 'x'.repeat(2000) }] }))
  const passosDemais = await comInstancia(() => amb.planoParaAVps(proj, 'homologacao', { ...depois, itens: [...depois.itens, ...Array.from({ length: 25 }, (_, i) => ({ n: 10 + i, tipo: 'comando', comando: 'true' }))] }))
  ok('os tetos do executor valem ANTES do cartão: comando de mais de 4000 caracteres, comando com NUL, conferência de mais de 2000 caracteres de JSON e mais de 25 passos no servidor', [comandoLongo, comandoComNul, conferenciaLonga, passosDemais].every((r) => r.ok === false) && /4000 caracteres/.test(comandoLongo.motivo) && /4000 caracteres/.test(comandoComNul.motivo) && /2000 caracteres/.test(conferenciaLonga.motivo) && /no máximo 25/.test(passosDemais.motivo), JSON.stringify([comandoLongo, comandoComNul, conferenciaLonga, passosDemais].map((r) => r.motivo)))

  // ---- acaoDoCartaoValida e a `acao` do cartão
  const acao = ambientes.acaoDePlanoDoCartao(proj, 'homologacao', montado.passos, montado.conferir, montado.digests, casa, { reloadDepoisDosPassos: true })
  ok('acaoDePlanoDoCartao: { funcao "plano", ambiente, pasta, passos, conferir, digests, opcoes } com os MESMOS passos, conferências, digests e opções do pedido', JSON.stringify(acao) === JSON.stringify({ funcao: 'plano', ambiente: 'homologacao', pasta: 'projetos/b4', passos: montado.passos, conferir: montado.conferir, digests: montado.digests, opcoes: { reloadDepoisDosPassos: true } }) && JSON.stringify(acao.opcoes) === JSON.stringify(textoDe(q1).opcoes) && JSON.stringify(acao.passos) === JSON.stringify(textoDe(q1).passos) && JSON.stringify(acao.conferir) === JSON.stringify(textoDe(q1).conferir) && JSON.stringify(acao.digests) === JSON.stringify(textoDe(q1).digests), JSON.stringify(acao))
  ok('...e a pasta do projeto fora da casa não gera `acao`', ambientes.acaoDePlanoDoCartao(join(tmpdir(), 'fora'), 'h', montado.passos, [], montado.digests, casa, { reloadDepoisDosPassos: false }) === null)
  ok('as `opcoes` entram na `acao` (a instância não muda o reload depois do ok): acaoDoCartaoValida exige o booleano, descarta chave a mais e recusa a forma sem opções', JSON.stringify(pa.acaoDoCartaoValida({ ...acao, opcoes: { reloadDepoisDosPassos: false, outra: 1 } }).opcoes) === JSON.stringify({ reloadDepoisDosPassos: false }) && [undefined, null, [], 'x', {}, { reloadDepoisDosPassos: 'true' }, { reloadDepoisDosPassos: 1 }].every((o) => pa.acaoDoCartaoValida({ ...acao, opcoes: o }) === null))
  ok('acaoDoCartaoValida aceita a forma do plano tal qual e descarta o campo que não é dela', JSON.stringify(pa.acaoDoCartaoValida(acao)) === JSON.stringify(acao) && pa.acaoDoCartaoValida({ ...acao, extra: 1 }).extra === undefined && pa.acaoDoCartaoValida({ ...acao, passos: [{ tipo: 'comando', comando: 'x', lixo: 1 }], digests: [] }).passos[0].lixo === undefined)
  const AC = { ...acao }
  const malformadasDoPlano = [
    { ...AC, passos: [] }, { ...AC, passos: 'x' }, { ...AC, passos: new Array(26).fill({ tipo: 'comando', comando: 'x' }), digests: [] },
    { ...AC, passos: [{ tipo: 'build', repositorio: 'Web', comando: 'x' }], digests: [] }, { ...AC, passos: [{ tipo: 'comando', comando: '' }], digests: [] },
    { ...AC, passos: [{ tipo: 'enviar', origem: 'outra/pasta', destino: DEST }] }, { ...AC, passos: [{ tipo: 'enviar', origem: 'projetos/b4/Web/dist', destino: '/a/../b' }] },
    { ...AC, digests: [] }, { ...AC, digests: ['a'.repeat(32), 'b'.repeat(32)] }, { ...AC, digests: ['ABC'] }, { ...AC, digests: undefined },
    { ...AC, conferir: 'x' }, { ...AC, conferir: [{}] }, { ...AC, conferir: [{ comando: 'a', url: 'http://x' }] }, { ...AC, conferir: [{ comando: 'a', esperado_status: 'ok' }] },
    { ...AC, conferir: [{ url: 'http://x', esperado_vazio: false }] }, { ...AC, conferir: [1] }, { ...AC, conferir: new Array(6).fill({ comando: 'a' }) },
    { ...AC, pasta: '/abs' }, { ...AC, ambiente: '' }
  ]
  ok('acaoDoCartaoValida recusa o plano malformado (sem passo, passo build, envio fora da régua, digests que não fecham, conferência torta, pasta torta)', malformadasDoPlano.every((m) => pa.acaoDoCartaoValida(m) === null), JSON.stringify(malformadasDoPlano.filter((m) => pa.acaoDoCartaoValida(m) !== null).map((m) => Object.keys(m))))

  // ---- a CLI da VPS: plano e plano-sem-cartao, com um ssh de mentira
  const raiz = mkdtempSync(join(casa, 'cli-b4-'))
  const logDoSsh = join(raiz, 'ssh.log')
  writeFileSync(logDoSsh, '')
  const dubleSsh = join(raiz, 'ssh-duble.mjs')
  writeFileSync(
    dubleSsh,
    [
      "import { appendFileSync } from 'node:fs'",
      "const script = process.argv[process.argv.length - 1] || ''",
      "appendFileSync(process.env.FAKE_SSH_LOG, script + '\\n')",
      "if (script.includes(\"tar -C '\")) {",
      "  process.stdin.on('data', () => {})",
      "  process.stdin.on('end', () => { process.stdout.write('1\\n'); process.exit(0) })",
      "} else if (script.includes('FALHA')) { process.stderr.write('falha simulada\\n'); process.exit(3)",
      "} else if (script.includes('saida-grande')) { process.stdout.write('INICIO ' + 'x'.repeat(6000) + ' ' + 'a1'.repeat(40) + ' FIM\\n'); process.exit(0)",
      "} else if (script.includes('cat versao.txt')) { process.stdout.write('6.6.0.1\\n'); process.exit(0)",
      "} else { process.stdout.write('feito: ' + script + '\\n'); process.exit(0) }"
    ].join('\n')
  )
  const sshLog = () => readFileSync(logDoSsh, 'utf8').split('\n').filter(Boolean)
  const limparLog = () => writeFileSync(logDoSsh, '')
  const espera = join(raiz, 'espera-1')
  mkdirSync(join(espera, 'assets'), { recursive: true })
  writeFileSync(join(espera, 'index.html'), '<html/>')
  writeFileSync(join(espera, 'assets', 'a.js'), 'a')
  const digestDaEspera = amb.impressaoDigitalLocal(espera)
  const cli = (args, entrada, env = {}) => {
    const r = spawnSync(process.execPath, [join(process.cwd(), 'ponte', 'ambiente.mjs'), proj, ...args], {
      encoding: 'utf8',
      timeout: 30_000,
      input: typeof entrada === 'string' ? entrada : JSON.stringify(entrada),
      env: { ...process.env, HOME: casa, MIKOSHI_ACAO_BASE: BASE, MIKOSHI_EXECUTOR: '1', AMBIENTE_SSH_CMD: dubleSsh, FAKE_SSH_LOG: logDoSsh, ...env }
    })
    const linhas = (r.stdout ?? '').split('\n').filter(Boolean)
    let json = null
    try {
      json = JSON.parse(linhas[0])
    } catch {
      // sem JSON
    }
    return { r, linhas, json }
  }
  const stdin = (extra = {}) => ({
    passos: [{ tipo: 'enviar', origem: 'projetos/b4/Web/dist', destino: DEST }, { tipo: 'comando', comando: 'chmod g+s storage/logs' }],
    conferir: [{ comando: 'cat versao.txt', esperado_texto: '6.6' }],
    opcoes: {},
    digests: [digestDaEspera],
    esperas: [espera],
    ...extra
  })
  const forma = (j) => j && JSON.stringify(Object.keys(j).slice(0, 4)) === JSON.stringify(['ok', 'saida', 'truncado', 'duracaoMs'])

  limparLog()
  const c1 = cli(['plano', 'homologacao'], stdin({ digests: ['a'.repeat(32)] }))
  ok('plano com a impressão digital da espera DIFERENTE da do cartão: "o conteúdo mudou depois do ok do Jean", saída 1, UMA linha e o servidor não é tocado', c1.json?.ok === false && c1.json.saida === 'recusado: o conteúdo mudou depois do ok do Jean' && c1.r.status === 1 && c1.linhas.length === 1 && forma(c1.json) && sshLog().length === 0, `${c1.r.stdout} ${c1.r.stderr}`)
  limparLog()
  const c2 = cli(['plano', 'homologacao'], stdin())
  ok('plano bom: roda os passos em ordem pelo ssh de mentira (o envio da PASTA DE ESPERA, depois o comando), depois a conferência; saída 0, tudo "rodou"', c2.json?.ok === true && c2.r.status === 0 && sshLog().length === 3 && sshLog()[0].includes(`mkdir -- '${DEST}'`) && sshLog()[1].includes('chmod g+s storage/logs') && sshLog()[2].includes('cat versao.txt') && c2.json.passos.map((p) => p.estado).join() === 'rodou,rodou' && c2.json.conferencias[0].ok === true && c2.json.conferencias[0].saida.includes('6.6.0.1'), `${c2.r.stdout}\n${sshLog().join('\n')}`)
  ok('...com o formato de executarPlano (ok, saida, truncado, duracaoMs, passos, conferencias) e os passos com n/tipo/rótulo/estado/duração', forma(c2.json) && c2.json.passos.every((p) => typeof p.n === 'number' && typeof p.tipo === 'string' && typeof p.rotulo === 'string' && typeof p.duracaoMs === 'number') && c2.json.passos[0].tipo === 'enviar' && c2.json.passos[1].tipo === 'comando', JSON.stringify(c2.json).slice(0, 400))
  limparLog()
  const c3 = cli(['plano', 'homologacao'], stdin({ passos: [{ tipo: 'enviar', origem: 'x', destino: DEST }, { tipo: 'comando', comando: 'touch FALHA' }, { tipo: 'comando', comando: 'chmod g+s depois' }] }))
  ok('plano PARA no primeiro passo que falha: o seguinte "não rodou" (nunca chega ao ssh), as conferências "não rodou", saída 1', c3.json?.ok === false && c3.r.status === 1 && c3.json.passos.map((p) => p.estado).join() === 'rodou,falhou,nao-rodou' && c3.json.conferencias.map((c) => c.estado).join() === 'nao-rodou' && !sshLog().some((l) => l.includes('depois')) && sshLog().some((l) => l.includes('FALHA')), `${c3.r.stdout}\n${sshLog().join('\n')}`)
  limparLog()
  const c4 = cli(['plano', 'homologacao'], stdin({ passos: [{ tipo: 'enviar', origem: 'x', destino: DEST }, { tipo: 'comando', comando: 'touch saida-grande.txt' }], conferir: [] }))
  const saidaGrande = c4.json?.passos?.[1]?.saida ?? ''
  ok('a saída de cada passo vem aparada nos 3000 finais e mascarada (hex longo vira [mascarado])', c4.json?.ok === true && saidaGrande.length <= 3000 && saidaGrande.includes('FIM') && !saidaGrande.includes('INICIO') && saidaGrande.includes('[mascarado]') && !/(?:a1){20}/.test(saidaGrande), saidaGrande.slice(-120))
  limparLog()
  const c5 = cli(['plano', 'homologacao'], stdin({ passos: [{ tipo: 'build', repositorio: 'Web', comando: BUILD_OK }, { tipo: 'enviar', origem: 'x', destino: DEST }] }))
  const c6 = cli(['plano', 'homologacao'], 'não é json')
  const c7 = cli(['plano', 'homologacao'], stdin({ esperas: [] }))
  const c8 = cli(['plano', 'homologacao'], stdin({ digests: [] }))
  const c9 = cli(['plano', 'homologacao'], stdin({ esperas: ['relativa/espera'] }))
  const c10 = cli(['plano', 'inexistente'], stdin())
  const c11 = cli(['plano', 'homologacao'], stdin({ passos: [{ tipo: 'enviar', origem: 'x', destino: '/etc/nginx/novo' }, { tipo: 'comando', comando: 'chmod g+s a' }] }))
  const c12 = cli(['plano', 'homologacao'], stdin({ conferir: [{ url: 'http://127.0.0.1:9/fora', esperado_status: 200 }] }), { AMBIENTE_CONFERIR_LOCAL: '1', AMBIENTE_TIMEOUT_ENDERECO_ANTES_MS: '3000' })
  ok('stdin torto, passo build, esperas ou digests que não fecham, espera relativa, ambiente que não existe, destino fora da pasta e endereço de conferência que não responde: recusados SEM tocar o servidor', [c5, c6, c7, c8, c9, c10, c11, c12].every((c) => c.json?.ok === false && c.json.saida.startsWith('recusado: ') && c.r.status === 1) && sshLog().length === 0 && /build/.test(c5.json.saida) && /fora de/.test(c11.json.saida) && /não responde/.test(c12.json.saida), JSON.stringify([c5, c6, c7, c8, c9, c10, c11, c12].map((c) => c.json?.saida)))

  // plano-sem-cartao: a ficha DA VPS decide
  limparLog()
  const FRASE_FICHA = 'recusado: este plano só roda com o ok do Jean no cartão (a ficha da VPS não dispensa o cartão)'
  const s1 = cli(['plano-sem-cartao', 'homologacao', 'plano'], stdin())
  ok('plano-sem-cartao "plano": a ficha tem publicaNoOkDoPlano e o ambiente não é de produção: roda os passos, saída 0', s1.json?.ok === true && s1.r.status === 0 && sshLog().length === 3, `${s1.r.stdout}`)
  limparLog()
  const s2 = cli(['plano-sem-cartao', 'teste', 'plano'], stdin())
  const s3 = cli(['plano-sem-cartao', 'producao', 'plano'], stdin())
  const s3b = cli(['plano-sem-cartao', 'producao', 'merge'], stdin())
  ok('...sem `publicaNoOkDoPlano` na ficha da VPS, ou em produção (mesmo com a marca na ficha): a frase da ficha, saída 1, sem tocar o servidor', [s2, s3, s3b].every((s) => s.json?.ok === false && s.json.saida === FRASE_FICHA && s.json.saida === arquiteta.RECUSA_PLANO_SEM_CARTAO_DA_VPS + ' (a ficha da VPS não dispensa o cartão)' && s.r.status === 1 && s.linhas.length === 1) && sshLog().length === 0, JSON.stringify([s2.json, s3.json, s3b.json]))
  limparLog()
  const m1 = cli(['plano-sem-cartao', 'homologacao', 'merge'], stdin())
  ok('plano-sem-cartao "merge": a ficha declara a publicação depois do merge (aposMerge) e dispensa o cartão: roda', m1.json?.ok === true && m1.r.status === 0 && sshLog().length === 3, `${m1.r.stdout}`)
  limparLog()
  const m2 = cli(['plano-sem-cartao', 'homologacao-sem-merge', 'merge'], stdin())
  const m3 = cli(['plano-sem-cartao', 'homologacao-sem-merge', 'plano'], stdin({ passos: [{ tipo: 'enviar', origem: 'x', destino: '/var/www/hml2/web.novo' }, { tipo: 'comando', comando: 'chmod g+s storage/logs' }] }))
  ok('...sem `aposMerge` na ficha o motivo "merge" vale IGUAL ao da produção (a declaração é de quem MONTA o plano depois do merge, não da dispensa do cartão: `origemDaAutorizacaoDaPublicacao` só olha `publicaNoOkDoPlano` e o nome), e ambiente inexistente ou motivo inventado recusam', m2.json?.saida !== FRASE_FICHA && m3.json?.ok === true && cli(['plano-sem-cartao', 'nao-existe', 'plano'], stdin()).json?.saida.includes('não existe') && /uso: plano-sem-cartao/.test(cli(['plano-sem-cartao', 'homologacao', 'qualquer'], stdin()).json?.saida), JSON.stringify([m2.json, m3.json]))
  limparLog()
  const s4 = cli(['plano-sem-cartao', 'teste', 'plano'], stdin({ digests: ['a'.repeat(32)] }))
  ok('a ficha vem ANTES da impressão digital: a recusa de dispensa não depende do conteúdo', s4.json?.saida === FRASE_FICHA && sshLog().length === 0)
  const opcoesDoPedido = cli(['plano', 'homologacao'], stdin({ opcoes: { reloadDepoisDosPassos: true, repositorios: { Web: '/etc' } }, passos: [{ tipo: 'enviar', origem: 'x', destino: '/var/www/hml/web.dois' }] }))
  ok('as opções do stdin só valem as que são seguras (`repositorios` nunca vem de fora) e a CLI ignora MIKOSHI_ACAO_BASE (nenhum pedido gravado)', opcoesDoPedido.json?.ok === true && !existsSync(PEDIDO))

  // ---- o roteador da CLI lista os dois subcomandos
  const semArgs = spawnSync(process.execPath, [join(process.cwd(), 'ponte', 'ambiente.mjs')], { encoding: 'utf8' })
  ok('o uso da CLI lista plano e plano-sem-cartao', /plano\|plano-sem-cartao/.test(semArgs.stdout), semArgs.stdout)
  const semAmbiente = cli(['plano'], stdin())
  ok('plano sem ambiente: uso, sem tocar o servidor', semAmbiente.json?.ok === false && /uso: plano/.test(semAmbiente.json.saida))

  // ---- executarPlano sob a instância: nenhum caminho o chama direto
  const direto = await comInstancia(() => amb.executarPlano(proj, 'homologacao', [{ tipo: 'comando', comando: 'chmod g+s storage/logs' }], []))
  ok('executarPlano chamado direto sob a instância recusa antes do primeiro passo, com a frase verdadeira (o plano vai pela VPS)', direto.ok === false && direto.recusado === true && /executarPlano não roda direto numa atividade em instância do notebook/.test(direto.saida) && direto.passos.length === 0, direto.saida)
  ok('...e a frase da instância diz que a publicação por plano roda (os builds aqui, o resto na VPS) e que só o preview fica fora', (() => {
    const f = ambientes.recusaNaInstancia('x', { MIKOSHI_ACAO_BASE: BASE })
    return f.includes('publicação por plano (publicar_no_ambiente') && f.includes('os builds rodam aqui') && f.includes('Continua fora só o preview') && !/Continuam fora: a publicação por plano/.test(f)
  })())
}

console.log('\n(14) a leitura do card pela VPS (função `card`): o pedido, `lerCardPelaVps` e as recusas')
{
  const { lerCardPelaVps, TIMEOUT_DO_CARD_MS, MARCADOR_DA_PASTA_DO_CARD, CODIGO_SEM_ACESSO_PELA_VPS } = cliente
  const cardCli = await import(pathToFileURL(join(process.cwd(), 'ponte', 'card-pela-vps.mjs')).href)
  const SLUG = 'ajusta-desconto-2612'
  const PASTA_DO_CARD = join(casa, 'atividades', SLUG, 'card')
  const RETRATO = join(PASTA_DO_CARD, '22460.md')
  const leituraDaCli = { card: 22460, titulo: 'Ajusta o desconto', lidoEm: '2026-12-21T10:00:00.000Z', comentarios: 3, comentariosDeOutros: 2, anexos: { lidos: 1, naoLidos: [{ nome: 'demo.mp4', motivo: 'vídeo' }] }, leitura: 'completa' }
  const TEXTO_DO_RETRATO = `# Card 22460\n\nVeja [imagem: ${MARCADOR_DA_PASTA_DO_CARD}/anexos/1111-tela.png]\n\n## Imagens e anexos (1)\n\n- ${MARCADOR_DA_PASTA_DO_CARD}/anexos/1111-tela.png — lido\n`
  // O executor de mentira de uma leitura boa: faz o que o de verdade faz (copia o retrato para o destino ANTES de responder) e devolve a linha da CLI.
  const comRetrato = (linha, { retrato = TEXTO_DO_RETRATO } = {}) => (pedido) => {
    if (retrato !== null) {
      mkdirSync(join(casa, pedido.destino, 'anexos'), { recursive: true })
      writeFileSync(join(casa, pedido.destino, '22460.md'), retrato)
      writeFileSync(join(casa, pedido.destino, 'anexos', '1111-tela.png'), 'PNG')
    }
    return { ok: true, resultado: { ok: linha.ok === true, saida: JSON.stringify(linha), truncado: false, duracaoMs: 9 } }
  }
  const ler = (opcoes = {}) => lerCardPelaVps({ casa, slug: SLUG, ambiente: AMBIENTE, passoMs: 20, esperaMs: 5000, ...opcoes })
  ok('o marcador e o prazo do canal são os mesmos da CLI da VPS e do contrato', MARCADOR_DA_PASTA_DO_CARD === cardCli.MARCADOR_DA_PASTA_DO_CARD && TIMEOUT_DO_CARD_MS === 300_000)

  limpar()
  rmSync(join(casa, 'atividades'), { recursive: true, force: true })
  let ex = executorDeMentira(comRetrato({ ok: true, leitura: leituraDaCli }))
  let r = await ler()('reforma', 22460)
  await ex.parar()
  const p = ex.vistos[0]
  ok('o pedido: função "card", ambiente "card", texto { card }, pasta do projeto, destino RELATIVO `atividades/<slug>/card`, 300 s, sem cartão', JSON.stringify(Object.keys(p)) === JSON.stringify(['id', 'em', 'tipo', 'funcao', 'pasta', 'ambiente', 'texto', 'timeoutMs', 'destino']) && p.funcao === 'card' && p.ambiente === 'card' && p.texto === '{"card":22460}' && p.pasta === 'projetos/reforma' && p.destino === `atividades/${SLUG}/card` && p.timeoutMs === 300_000, JSON.stringify(p))
  ok('sucesso: a mesma forma de `lerCardPelaWeb` (campos do contrato) e `arquivo` é o retrato ABSOLUTO na instância', r.ok === true && r.card === 22460 && r.titulo === 'Ajusta o desconto' && r.lidoEm === leituraDaCli.lidoEm && r.arquivo === RETRATO && r.comentarios === 3 && r.comentariosDeOutros === 2 && r.anexos.lidos === 1 && r.anexos.naoLidos[0].nome === 'demo.mp4' && r.leitura === 'completa', JSON.stringify(r))
  const lido = readFileSync(RETRATO, 'utf8')
  ok('o marcador virou o caminho absoluto da pasta `card` (as imagens citadas existem lá) e não sobra marcador', !lido.includes(MARCADOR_DA_PASTA_DO_CARD) && lido.includes(`[imagem: ${PASTA_DO_CARD}/anexos/1111-tela.png]`) && existsSync(join(PASTA_DO_CARD, 'anexos', '1111-tela.png')), lido)
  ok('nenhum temporário nem pedido sobra, e o retrato fica em modo 600', readdirSync(PASTA_DO_CARD).every((n) => !n.includes('.tmp-')) && !existsSync(PEDIDO) && !existsSync(RESPOSTA) && (statSync(RETRATO).mode & 0o777) === 0o600)

  // `slug` como função (a ponte nasce antes de a atividade existir): recebe o apelido
  limpar()
  const vistoSlug = []
  ex = executorDeMentira(comRetrato({ ok: true, leitura: { ...leituraDaCli, leitura: 'incompleta' } }))
  r = await ler({ slug: (a) => (vistoSlug.push(a), SLUG) })('reforma', 22460)
  await ex.parar()
  ok('`slug` pode ser uma função do apelido; leitura incompleta passa como incompleta', r.ok === true && r.leitura === 'incompleta' && vistoSlug.join() === 'reforma', JSON.stringify(r))

  // a web recusou: o MESMO código
  for (const codigo of ['azure-desconectado', 'sem-itens', 'card-desconhecido', 'azure-fora', 'web-fora', 'leitura-incompleta-transitoria']) {
    limpar()
    ex = executorDeMentira(comRetrato({ ok: true, recusa: { codigo, mensagem: `recusa ${codigo}` } }, { retrato: null }))
    r = await ler()('reforma', 22460)
    await ex.parar()
    ok(`recusa da web "${codigo}": { ok: false } com o MESMO código e a mensagem`, r.ok === false && r.codigo === codigo && r.mensagem === `recusa ${codigo}`, JSON.stringify(r))
  }

  // transporte: nada disso é recusa da web
  const transporte = async (nome, resposta, opcoes = {}, conferir = () => true) => {
    limpar()
    rmSync(PASTA_DO_CARD, { recursive: true, force: true })
    const e = resposta === null ? null : executorDeMentira(resposta)
    const t = await ler(opcoes)('reforma', 22460)
    await e?.parar()
    ok(nome, t.ok === false && t.codigo === CODIGO_SEM_ACESSO_PELA_VPS && typeof t.mensagem === 'string' && t.mensagem.length > 5 && conferir(t), JSON.stringify(t))
  }
  await transporte('o executor recusou o pedido: "sem-acesso-pela-vps" com o motivo', () => ({ ok: false, saida: 'a ponte da VPS ainda não sabe ler o card a pedido' }), {}, (t) => t.mensagem.includes('ainda não sabe ler o card'))
  await transporte('a CLI disse que nem rodou (`{ ok: false, saida }`): o motivo dela, sem o JSON em volta', () => ({ ok: true, resultado: { ok: false, saida: JSON.stringify({ ok: false, saida: 'o retrato do card não está em tasks/<apelido> desta VPS' }), truncado: false, duracaoMs: 1 } }), {}, (t) => t.mensagem === 'o retrato do card não está em tasks/<apelido> desta VPS')
  await transporte('sem resposta no prazo: transporte', null, { esperaMs: 300 }, (t) => /sem resposta em/.test(t.mensagem))
  await transporte('a linha da CLI ilegível: transporte', () => ({ ok: true, resultado: { ok: true, saida: 'isto não é json', truncado: false, duracaoMs: 1 } }))
  await transporte('o retrato não chegou à instância (a cópia falhou sem erro): transporte', comRetrato({ ok: true, leitura: leituraDaCli }, { retrato: null }), {}, (t) => /não chegou/.test(t.mensagem))
  await transporte('leitura sem o objeto `leitura` nem `recusa`: transporte', () => ({ ok: true, resultado: { ok: true, saida: JSON.stringify({ ok: true }), truncado: false, duracaoMs: 1 } }))

  // validações locais, ANTES de gravar qualquer pedido
  const rejeita = async (nome, chamar, parte) => {
    limpar()
    const t = await chamar()
    ok(nome, t.ok === false && (t.codigo === CODIGO_SEM_ACESSO_PELA_VPS || String(t.saida ?? '').startsWith(PREFIXO_SEM_ACESSO_PELA_VPS)) && !existsSync(PEDIDO) && String(t.mensagem ?? t.saida).includes(parte), JSON.stringify(t))
  }
  await rejeita('card com poucos dígitos, texto ou negativo: nada é gravado', () => ler()('reforma', 12), 'número do card')
  await rejeita('apelido com "/" ou ".." não vira pasta: nada é gravado', () => ler()('../x', 22460), 'apelido')
  await rejeita('sem slug da atividade: nada é gravado', () => ler({ slug: () => undefined })('reforma', 22460), 'não achei a atividade')
  await rejeita('slug com ".." não sai da pasta de atividades: nada é gravado', () => ler({ slug: '..' })('reforma', 22460), 'não achei a atividade')
  for (const [nome, extra, parte] of [
    ['destino fora de atividades/<slug>/card (provas/)', { destino: join(casa, 'atividades', SLUG, 'provas', 'tela-20261219-101500') }, 'destino do card'],
    ['destino sem pasta', { destino: undefined }, 'destino do card'],
    ['destino fora da casa', { destino: '/tmp/card' }, 'destino do card'],
    ['destino com subpasta de card', { destino: join(PASTA_DO_CARD, 'x') }, 'destino do card'],
    ['texto que não é { card }', { texto: '{"card":22460,"outro":1}' }, 'JSON'],
    ['texto com card de 2 dígitos', { texto: '{"card":12}' }, 'JSON'],
    ['texto com card em texto', { texto: '{"card":"22460"}' }, 'JSON'],
    ['com cartão', { cartao: '123' }, 'cartão']
  ]) {
    limpar()
    const t = await pedirAoAmbientePelaVps({ funcao: 'card', pastaProjeto: PASTA, nomeAmbiente: 'card', texto: '{"card":22460}', destino: PASTA_DO_CARD, ...extra }, { ambiente: AMBIENTE, casa, passoMs: 20, esperaMs: 300 })
    ok(`pedido cru recusado antes de gravar: ${nome}`, t.ok === false && t.saida.startsWith(PREFIXO_SEM_ACESSO_PELA_VPS) && t.saida.includes(parte) && !existsSync(PEDIDO), JSON.stringify(t))
  }
  // sem a variável da instância: a leitura nunca grava canal torto
  limpar()
  r = await lerCardPelaVps({ casa, slug: SLUG, ambiente: {} })('reforma', 22460)
  ok('sem MIKOSHI_ACAO_BASE: sem-acesso-pela-vps e nada gravado', r.ok === false && r.codigo === CODIGO_SEM_ACESSO_PELA_VPS && !existsSync(PEDIDO), JSON.stringify(r))
  // `pedir` que lança: nunca lança para fora
  r = await lerCardPelaVps({ casa, slug: SLUG, pedir: () => { throw new Error('quebrou por dentro') } })('reforma', 22460)
  ok('nunca lança: erro inesperado vira sem-acesso-pela-vps', r.ok === false && r.codigo === CODIGO_SEM_ACESSO_PELA_VPS && /quebrou por dentro/.test(r.mensagem), JSON.stringify(r))
}

console.log('\n(15) o chamar_api pela VPS (função `api`): o pedido e as recusas locais')
{
  const { TIMEOUT_DA_API_MS } = cliente
  const SLUG = 'mede-api-2212'
  const PASTA_QA = join(casa, 'atividades', SLUG, 'provas', 'qa')
  const TEXTO = JSON.stringify({ papel: 'qa', numero: 3, args: { metodo: 'GET', url: 'https://api.exemplo.test/v1/clientes/1' } })
  ok('o prazo do canal é de 480 s', TIMEOUT_DA_API_MS === 480_000)
  limpar()
  const ex = executorDeMentira(() => ({ ok: true, resultado: { ok: true, saida: JSON.stringify({ falhou: false, texto: 'GET → 200', tokens: [], pastas: [3] }), truncado: false, duracaoMs: 9 } }))
  const r = await pedirAoAmbientePelaVps({ funcao: 'api', pastaProjeto: PASTA, nomeAmbiente: 'api', texto: TEXTO, destino: PASTA_QA }, { ambiente: AMBIENTE, casa, passoMs: 20, esperaMs: 5000 })
  await ex.parar()
  const p = ex.vistos[0]
  ok('o pedido: função "api", ambiente "api", o texto como veio, a pasta do projeto, destino RELATIVO `atividades/<slug>/provas/qa`, 480 s, sem cartão', JSON.stringify(Object.keys(p)) === JSON.stringify(['id', 'em', 'tipo', 'funcao', 'pasta', 'ambiente', 'texto', 'timeoutMs', 'destino']) && p.funcao === 'api' && p.ambiente === 'api' && p.texto === TEXTO && p.pasta === 'projetos/reforma' && p.destino === `atividades/${SLUG}/provas/qa` && p.timeoutMs === 480_000, JSON.stringify(p))
  ok('o resultado volta tal qual (a linha de JSON da CLI na `saida`)', r.ok === true && JSON.parse(r.saida).texto === 'GET → 200', JSON.stringify(r))
  const textoCom = (o) => JSON.stringify({ papel: 'qa', numero: 1, args: { metodo: 'GET', url: 'https://x.test/' }, ...o })
  for (const [nome, extra, parte] of [
    ['destino em outra pasta de provas', { destino: join(casa, 'atividades', SLUG, 'provas', 'tela-20261219-101500') }, 'destino das provas da API'],
    ['destino com subpasta (provas/qa/1)', { destino: join(PASTA_QA, '1') }, 'destino das provas da API'],
    ['destino sem pasta', { destino: undefined }, 'destino das provas da API'],
    ['destino fora da casa', { destino: '/tmp/provas/qa' }, 'destino das provas da API'],
    ['texto que não é JSON', { texto: 'GET https://x.test/' }, 'JSON'],
    ['texto sem papel', { texto: JSON.stringify({ numero: 1, args: {} }) }, 'JSON'],
    ['texto com numero 0', { texto: textoCom({ numero: 0 }) }, 'JSON'],
    ['texto com numero fracionário', { texto: textoCom({ numero: 1.5 }) }, 'JSON'],
    ['texto com args em lista', { texto: textoCom({ args: [] }) }, 'JSON'],
    ['texto sem args', { texto: textoCom({ args: undefined }) }, 'JSON'],
    ['com cartão', { cartao: '123' }, 'cartão']
  ]) {
    limpar()
    const t = await pedirAoAmbientePelaVps({ funcao: 'api', pastaProjeto: PASTA, nomeAmbiente: 'api', texto: TEXTO, destino: PASTA_QA, ...extra }, { ambiente: AMBIENTE, casa, passoMs: 20, esperaMs: 300 })
    ok(`pedido cru recusado antes de gravar: ${nome}`, t.ok === false && t.saida.startsWith(PREFIXO_SEM_ACESSO_PELA_VPS) && t.saida.includes(parte) && !existsSync(PEDIDO), JSON.stringify(t))
  }
  limpar()
  const sem = await pedirAoAmbientePelaVps({ funcao: 'api', pastaProjeto: PASTA, nomeAmbiente: 'api', texto: TEXTO, destino: PASTA_QA }, { ambiente: {}, casa })
  ok('sem MIKOSHI_ACAO_BASE: sem acesso e nada gravado', sem.ok === false && sem.saida.startsWith(PREFIXO_SEM_ACESSO_PELA_VPS) && !existsSync(PEDIDO), JSON.stringify(sem))
  const semResposta = await pedirAoAmbientePelaVps({ funcao: 'api', pastaProjeto: PASTA, nomeAmbiente: 'api', texto: TEXTO, destino: PASTA_QA }, { ambiente: AMBIENTE, casa, passoMs: 20, esperaMs: 200 })
  ok('sem resposta no prazo: sem acesso, e o pedido não fica', semResposta.ok === false && semResposta.saida.startsWith(PREFIXO_SEM_ACESSO_PELA_VPS) && /sem resposta em/.test(semResposta.saida) && !existsSync(PEDIDO), JSON.stringify(semResposta))
}

console.log('\n(16) chamarApi numa instância: rota para a VPS, leitura da resposta e o que lê provas/qa depois')
{
  const qa = await compilar('src/main/agentes/ferramentas-qa.ts', 'qa-api')
  const proj = mkdtempSync(join(casa, 'proj-api-'))
  mkdirSync(join(proj, '.IA', 'environment'), { recursive: true })
  // A ficha local declara o serviço da própria máquina (o caminho local confere host; o do cliente é conferido pela VPS, não aqui).
  writeFileSync(join(proj, '.IA', 'environment', 'navegador.json'), JSON.stringify({ hosts: ['localhost', '127.0.0.1'] }))
  const novaAtividade = () => mkdtempSync(join(casa, 'atv-api-'))
  const naoRede = async () => {
    throw new Error('fetch não devia ser chamado')
  }
  const eventos = []
  const ctxDe = (atividade, papel = 'qa') => ({ atividades: { obterAtiva: () => ({ pasta: atividade, slug: 'api' }) }, papelAtual: () => ({ papel }), emitir: (e) => eventos.push(e), home: casa, apelido: 'lab', pastaDoProjeto: proj })
  const REMOTO = { metodo: 'GET', url: 'https://api.cliente.test/v1/clientes/1?token=segredo-do-agente' }
  // O `pedir` de mentira faz o que o executor faz: grava as provas na instância (`provas/qa/<n>`) e devolve a linha da CLI.
  const pedirComo = (resposta, { gravar = [] } = {}) => {
    const chamadas = []
    const pedir = async (p) => {
      chamadas.push({ ...p, pedido: JSON.parse(p.texto) })
      for (const n of gravar) {
        mkdirSync(join(p.destino, String(n)), { recursive: true })
        writeFileSync(join(p.destino, String(n), 'requisicao.json'), JSON.stringify({ metodo: chamadas.at(-1).pedido.args.metodo, url: 'https://api.cliente.test/v1/clientes/1?token=***' }))
        writeFileSync(join(p.destino, String(n), 'resposta.json'), JSON.stringify({ status: 200 }))
      }
      return typeof resposta === 'function' ? resposta(p) : resposta
    }
    return { pedir, chamadas }
  }
  const linha = (o) => ({ ok: true, saida: JSON.stringify({ falhou: false, texto: 'GET https://api.cliente.test/v1/clientes/1?token=*** → 200 (12 ms)\nGravado em: provas/qa/1/', status: 200, tokens: [], pastas: [1], ...o }) })

  // fora da instância nada muda: `pedir` nunca é chamado
  delete process.env.MIKOSHI_ACAO_BASE
  {
    const { pedir, chamadas } = pedirComo(linha({}))
    const atv = novaAtividade()
    let rede = 0
    const fora = await qa.chamarApi(ctxDe(atv), { metodo: 'GET', url: 'http://localhost:3000/x' }, { pedirPelaVps: pedir, fetchFn: async () => (rede++, new Response('{}', { status: 200 })) })
    const foraDoCliente = await qa.chamarApi(ctxDe(atv), REMOTO, { pedirPelaVps: pedir, fetchFn: naoRede })
    ok('fora da instância `pedirPelaVps` nunca é chamado (o caminho é o de sempre: a rede daqui, e a ficha local confere o host)', chamadas.length === 0 && fora.ok === true && rede === 1 && foraDoCliente.ok === false && /não está|host/i.test(foraDoCliente.texto), JSON.stringify([fora, foraDoCliente]))
  }

  process.env.MIKOSHI_ACAO_BASE = BASE
  try {
    // 1) host do cliente: vai à VPS com papel, numero e args como chegaram
    const atv = novaAtividade()
    const { pedir, chamadas } = pedirComo(linha({}), { gravar: [1] })
    const args = { metodo: 'POST', url: 'https://api.cliente.test/v1/sessao', corpo: { u: '{{usuario}}', s: '{{senha}}', enchimento: { $repetir: { texto: 'ab', vezes: 5 } } }, credencial: 'suporte', guardar_como: 'sessao', usar: 'outro', esperar: { status: 200 } }
    const r = await qa.chamarApi(ctxDe(atv), args, { pedirPelaVps: pedir, fetchFn: naoRede })
    const c = chamadas[0]
    ok('host do cliente: UM pedido à VPS, com papel, numero (próximo livre) e args exatamente como chegaram (inclusive credencial, guardar_como, usar e o $repetir por expandir)', chamadas.length === 1 && c.pedido.papel === 'qa' && c.pedido.numero === 1 && JSON.stringify(c.pedido.args) === JSON.stringify(args) && Object.keys(c.pedido).join() === 'papel,numero,args', JSON.stringify(c.pedido))
    ok('o pedido leva a pasta do projeto e o destino `provas/qa` desta atividade', c.pastaDoProjeto === proj && c.destino === join(atv, 'provas', 'qa'), JSON.stringify(c))
    ok('a resposta é o texto da VPS, tal qual, como sucesso', r.ok === true && r.texto.startsWith('GET https://api.cliente.test/v1/clientes/1?token=*** → 200'), r.texto)
    const ev = eventos.at(-1)
    ok('o evento `api` sai como no caminho local: ator, método, a URL como a VPS a gravou (mascarada) e o status', ev?.event === 'api' && ev.ator === 'qa' && ev.metodo === 'POST' && ev.url === 'https://api.cliente.test/v1/clientes/1?token=***' && ev.status === 200 && !('erro' in ev), JSON.stringify(ev))

    // 2) a instância não decide nada: papel da PO com POST e usar de token que ela não tem também vão (a VPS recusa)
    const po = pedirComo({ ok: true, saida: JSON.stringify({ falhou: true, texto: 'Recusado, nada foi enviado: a PO só consulta — POST escreve no sistema.', tokens: [], pastas: [] }) })
    const rpo = await qa.chamarApi(ctxDe(atv, 'po'), { metodo: 'POST', url: 'https://api.cliente.test/v1/x', usar: 'nao-existe' }, { pedirPelaVps: po.pedir, fetchFn: naoRede })
    ok('a instância não confere papel, host, `usar` nem token: o pedido vai, e a recusa da VPS volta como recusa com o texto dela', po.chamadas.length === 1 && po.chamadas[0].pedido.papel === 'po' && rpo.ok === false && rpo.texto === 'Recusado, nada foi enviado: a PO só consulta — POST escreve no sistema.', JSON.stringify([po.chamadas, rpo]))
    ok('...e sem pasta de prova, sem evento de chamada', eventos.at(-1) === ev, JSON.stringify(eventos.at(-1)))

    // 3) conferência que falhou na VPS: `falhou: true` vira recusa com o texto (com a conferência) e o status
    const fa = pedirComo({ ok: true, saida: JSON.stringify({ falhou: true, texto: 'CONFERÊNCIA FALHOU: esperava status 200, veio 500.', status: 500, tokens: [], pastas: [2] }) })
    const rfa = await qa.chamarApi(ctxDe(atv), REMOTO, { pedirPelaVps: fa.pedir, fetchFn: naoRede })
    ok('`falhou: true` vira recusa com o texto da VPS; o evento leva o status', rfa.ok === false && rfa.texto.startsWith('CONFERÊNCIA FALHOU') && eventos.at(-1).status === 500, JSON.stringify([rfa, eventos.at(-1)]))
    // sem conexão no servidor do cliente: evento com `erro`
    const sc = pedirComo({ ok: true, saida: JSON.stringify({ falhou: true, texto: 'GET x: a conexão falhou.', semConexao: true, tokens: [], pastas: [3] }) })
    await qa.chamarApi(ctxDe(atv), REMOTO, { pedirPelaVps: sc.pedir, fetchFn: naoRede })
    ok('sem conexão na VPS: o evento sai com `erro: true` e sem status', eventos.at(-1).erro === true && !('status' in eventos.at(-1)), JSON.stringify(eventos.at(-1)))

    // 4) o que a VPS recusou antes de rodar
    const re = pedirComo({ ok: false, saida: 'recusado: o endereço é a própria VPS (localhost). Chame um endereço do cliente' })
    const rre = await qa.chamarApi(ctxDe(atv), REMOTO, { pedirPelaVps: re.pedir, fetchFn: naoRede })
    ok('`recusado: …` da VPS vira recusa com o motivo, dizendo que nada foi enviado', rre.ok === false && rre.texto === 'Recusado, nada foi enviado: o endereço é a própria VPS (localhost). Chame um endereço do cliente', rre.texto)

    // 5) transporte e saída ilegível: NÃO chegou ao servidor, não é defeito do endereço, vale repetir uma vez
    const checarNaoChegou = (nome, r) => ok(nome, r.ok === false && /NÃO chegou ao servidor/.test(r.texto) && /não é defeito do endereço/.test(r.texto) && /UMA vez/.test(r.texto) && !/\bnao-testavel-aqui\b.*imediat/.test(r.texto), r.texto)
    const tr = pedirComo({ ok: false, saida: `${PREFIXO_SEM_ACESSO_PELA_VPS}: sem resposta em 540 s` })
    const rtr = await qa.chamarApi(ctxDe(atv), REMOTO, { pedirPelaVps: tr.pedir, fetchFn: naoRede })
    checarNaoChegou('falha de transporte (sem acesso pela VPS): a chamada NÃO chegou ao servidor, e o texto traz o motivo', rtr)
    ok('...com o motivo do canal', /sem resposta em 540 s/.test(rtr.texto), rtr.texto)
    const il = pedirComo({ ok: true, saida: 'isto não é json' })
    checarNaoChegou('saída ilegível: NÃO chegou ao servidor', await qa.chamarApi(ctxDe(atv), REMOTO, { pedirPelaVps: il.pedir, fetchFn: naoRede }))
    const il2 = pedirComo({ ok: true, saida: JSON.stringify({ falhou: 'sim', texto: 5 }) })
    checarNaoChegou('JSON de forma errada: NÃO chegou ao servidor', await qa.chamarApi(ctxDe(atv), REMOTO, { pedirPelaVps: il2.pedir, fetchFn: naoRede }))
    const lanca = async () => {
      throw new Error('o canal quebrou por dentro')
    }
    const rl = await qa.chamarApi(ctxDe(atv), REMOTO, { pedirPelaVps: lanca, fetchFn: naoRede })
    checarNaoChegou('`pedir` que lança: nunca lança para fora; NÃO chegou ao servidor', rl)
    ok('...nenhuma dessas falhas emite o evento `api` de chamada', eventos.at(-1).status === undefined && eventos.at(-1).erro === true, JSON.stringify(eventos.at(-1)))

    // 6) o serviço da própria máquina segue pelo caminho de hoje (a rede daqui) e não vai à VPS
    for (const url of ['http://localhost:3000/x', 'http://127.0.0.1:8080/x', 'http://127.1.2.3/x', 'http://[::1]:9/x', 'http://0.0.0.0:80/x', 'http://app.localhost/x']) {
      const l = pedirComo(linha({}))
      const vistos = []
      await qa.chamarApi(ctxDe(atv), { metodo: 'GET', url }, { pedirPelaVps: l.pedir, fetchFn: async (u) => (vistos.push(u), new Response('{}', { status: 200 })) })
      ok(`alvo da própria máquina fica local (${url}): não vai à VPS`, l.chamadas.length === 0, JSON.stringify(vistos))
    }
    ok('a régua é UMA: a CLI da VPS importa a mesma `ehAlvoDaPropriaMaquina`', qa.ehAlvoDaPropriaMaquina('http://localhost/') === true && qa.ehAlvoDaPropriaMaquina('https://api.cliente.test/') === false && qa.ehAlvoDaPropriaMaquina('http://[::ffff:7f00:1]/') === true && qa.ehAlvoDaPropriaMaquina('http://10.0.0.5/') === false && qa.ehAlvoDaPropriaMaquina('lixo') === false)
    ok('no alvo local, `credencial` continua recusada (a instância não a tem)', (await qa.chamarApi(ctxDe(atv), { metodo: 'POST', url: 'http://localhost:3000/s', corpo: { s: '{{senha}}' }, credencial: 'suporte' }, { pedirPelaVps: pedirComo(linha({})).pedir, fetchFn: naoRede })).texto.startsWith('Recusado, nada foi enviado: `credencial` só existe na VPS'))

    // 7) numeração: o próximo `provas/qa/<n>` livre, e duas chamadas ao mesmo tempo não repetem o número
    const atv2 = novaAtividade()
    mkdirSync(join(atv2, 'provas', 'qa', '1'), { recursive: true })
    mkdirSync(join(atv2, 'provas', 'qa', '4'), { recursive: true })
    writeFileSync(join(atv2, 'provas', 'qa', 'roteiros.json'), '{}')
    const nums = []
    const devagar = async (p) => {
      const n = JSON.parse(p.texto).numero
      nums.push(n)
      await dormir(40)
      // o executor deixa a pasta (e a da repetição depois da VPN, n+1) antes de responder
      mkdirSync(join(p.destino, String(n)), { recursive: true })
      return linha({ pastas: [n] })
    }
    const [ra, rb] = await Promise.all([qa.chamarApi(ctxDe(atv2), REMOTO, { pedirPelaVps: devagar, fetchFn: naoRede }), qa.chamarApi(ctxDe(atv2), REMOTO, { pedirPelaVps: devagar, fetchFn: naoRede })])
    ok('numeração: o próximo livre depois do maior (4 → 5), e a segunda chamada em paralelo espera a primeira voltar (5 e 6, nunca o mesmo número)', ra.ok && rb.ok && nums.join() === '5,6', nums.join())

    // 8) o que lê `provas/qa` depois funciona com o que o executor copiou
    const atv3 = novaAtividade()
    ok('sem token copiado, `tokensGuardados` é vazio sob a instância', qa.tokensGuardados(atv3).length === 0)
    mkdirSync(join(atv3, 'provas', 'qa'), { recursive: true })
    writeFileSync(join(atv3, 'provas', 'qa', 'tokens.json'), JSON.stringify({ aviso: 'x', tokens: [{ nome: 'sessao', tipo: 'bearer', origem: 'o corpo JSON', guardadoEm: 'agora' }, { nome: 'outro' }] }))
    ok('`tokensGuardados` lê os NOMES de provas/qa/tokens.json sob a instância (o porta-tokens é o da VPS)', qa.tokensGuardados(atv3).join() === 'sessao,outro', qa.tokensGuardados(atv3).join())
    delete process.env.MIKOSHI_ACAO_BASE
    ok('...e fora da instância só vale a memória (o arquivo não vira token)', qa.tokensGuardados(atv3).length === 0)
    process.env.MIKOSHI_ACAO_BASE = BASE
    const atv4 = novaAtividade()
    const p4 = pedirComo(linha({}), { gravar: [1] })
    await qa.chamarApi(ctxDe(atv4), { metodo: 'POST', url: 'https://api.cliente.test/v1/clientes', corpo: { a: 1 } }, { pedirPelaVps: p4.pedir, fetchFn: naoRede })
    ok('`tentouCriarMassa` enxerga o POST que a VPS provou (a pasta copiada tem `requisicao.json`)', qa.tentouCriarMassa(atv4, undefined) === true)
    const atv5 = novaAtividade()
    const p5 = pedirComo(linha({ status: 401 }), { gravar: [1] })
    // a prova de uma tentativa de sessão que falhou: POST na rota de login com {{senha}} e resposta 401
    const p5b = async (p) => {
      mkdirSync(join(p.destino, '1'), { recursive: true })
      writeFileSync(join(p.destino, '1', 'requisicao.json'), JSON.stringify({ metodo: 'POST', url: 'https://api.cliente.test/v1/sessao', corpo: '{"s":"{{senha}}"}' }))
      writeFileSync(join(p.destino, '1', 'resposta.json'), JSON.stringify({ status: 401 }))
      return linha({ status: 401 })
    }
    void p5
    await qa.chamarApi(ctxDe(atv5), { metodo: 'POST', url: 'https://api.cliente.test/v1/sessao', corpo: { s: '{{senha}}' }, credencial: 'suporte' }, { pedirPelaVps: p5b, fetchFn: naoRede })
    ok('`tentativasDeSessaoQueFalharam` enxerga a tentativa de login que a VPS fez', qa.tentativasDeSessaoQueFalharam(atv5).join() === 'provas/qa/1', qa.tentativasDeSessaoQueFalharam(atv5).join())
  } finally {
    delete process.env.MIKOSHI_ACAO_BASE
  }
}

rmSync(casa, { recursive: true, force: true })
rmSync(dirBundle, { recursive: true, force: true })
console.log(`\n${falhas === 0 ? `OK — ${total} verificações` : `${falhas} FALHA(S) em ${total} verificações`}`)
process.exit(falhas === 0 ? 0 : 1)
