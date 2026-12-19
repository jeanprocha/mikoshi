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
 *
 * Usa os bundles de `ponte/` (`npm test` os refaz antes; rodando só esta suíte, gere-os antes com `npm run build:ponte`).
 */
import { buildSync } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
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
    const v = amb.avaliarEnvio(PASTA, 'homologacao', PASTA_REPO, '/var/www/hml/web/novo')
    ok('avaliarEnvio recusa com a frase', v.ok === false && v.motivo.startsWith(FRASE), JSON.stringify(v))
    const ev = await amb.enviarParaAmbiente(PASTA, 'homologacao', PASTA_REPO, '/var/www/hml/web/novo')
    ok('enviarParaAmbiente (o kit do ler_legado) devolve "recusado: <frase>"', ev.ok === false && ev.saida.startsWith(`recusado: ${FRASE}`) && arquiteta.chegouAoServidor(ev) === false, ev.saida)
    const pl = await amb.executarPlano(PASTA, 'homologacao', [{ tipo: 'comando', comando: 'chmod g+s storage/logs' }], [])
    ok('executarPlano recusa antes de rodar qualquer passo', pl.ok === false && pl.recusado === true && pl.saida.startsWith(`recusado: ${FRASE}`) && pl.passos.length === 0, JSON.stringify(pl).slice(0, 300))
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
  ok('sob a instância: chamar_api com `credencial` recusa cedo, sem enviar nada', !r.ok && r.texto.startsWith(`recusado: ${FRASE}`) && enviados.length === n, r.texto)
  ok('...e sem mandar o dono gravar valor', !/gravar os valores|segredos\.env/.test(r.texto), r.texto)
  const semCred = await qa.chamarApi(ctx, GET, { fetchFn: fetchOk })
  ok('sem credencial a chamada segue (host público funciona)', semCred.ok && enviados.length === n + 1, semCred.texto)
  const cai = await qa.chamarApi(ctx, GET, { fetchFn: fetchCai })
  ok('...e se o fetch falha por rede, a mensagem diz que a atividade roda no notebook e que a VPN do cliente não é alcançada daqui', !cai.ok && cai.texto.includes('a conexão falhou') && cai.texto.includes('instância do notebook') && /atrás dela não é alcançado/.test(cai.texto) && !/ligue a VPN pelo botão/.test(cai.texto), cai.texto)
  const dados = await qa.dadosDeTeste(ctx, { acao: 'criar' }, { carregarAmbiente: async () => amb, perguntar: async () => ({ texto: 'x' }), rotuloDoBotao: 'Executar' })
  delete process.env.MIKOSHI_ACAO_BASE
  ok('sob a instância: dados_de_teste recusa antes da guarda e antes do cartão, com a frase uma vez só', !dados.ok && dados.texto.startsWith(`recusado: ${FRASE}`) && !/quem corrige é o Jean/i.test(dados.texto) && dados.texto.split(FRASE).length === 2, dados.texto)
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
  ok('publicar_no_ambiente recusa antes do cartão e depois da conferência do `porque`', tem(/recusadoNaInstancia\('a publicação no servidor do cliente \(publicar_no_ambiente\)'\)[\s\S]{0,200}return recusa\(naoRodaNaInstancia\)/))
  ok('a recusa vem ANTES do cartão "Permissão · plano de publicação"', fonte.indexOf("recusadoNaInstancia('a publicação no servidor do cliente") < fonte.indexOf("rotulo: 'Permissão · plano de publicação'"))
  ok('ler_legado recusa antes de enviar o kit', tem(/recusadoNaInstancia\('o ler_legado[^']*'\)\s*\n\s*if \(naoRodaNaInstancia\) return erro\(naoRodaNaInstancia\)/))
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
    [`HML_DB_HOST=${HOST}`, `HML_DB_SENHA=${SENHA}`, `HML_DB_USUARIO=${USUARIO}`, 'HML_DB_BASE=rein', `DEV_DB_HOST=`, `DEV_DB_SENHA=${SENHA}`, `PROD_DB_HOST=${HOST}`, `OUTRO_TOKEN=${SENHA}`].join('\n')
  )
  writeFileSync(join(casa, 'acessos', apelido, 'vpn', 'config.json'), JSON.stringify({ tipo: 'openvpn3', perfil: PERFIL, alvos: [ALVO], ligarNaAtividade: true }))
  const r = spawnSync(process.execPath, [join(process.cwd(), 'ponte', 'ficha-para-instancia.mjs'), apelido, '--home', casa], { encoding: 'utf8', timeout: 30_000 })
  const linhas = (r.stdout ?? '').split('\n').filter(Boolean)
  const json = JSON.parse(linhas[linhas.length - 1] ?? '{}')
  ok('estado ok, código 0 e uma linha só', r.status === 0 && json.estado === 'ok' && linhas.length === 1, `${r.status} ${r.stderr}`)
  ok('`nomes` = só os prefixos que têm banco e o tipo e a marca da VPN', JSON.stringify(json.nomes) === JSON.stringify({ prefixosDoBanco: ['HML_'], vpn: { tipo: 'openvpn3', ligarNaAtividade: true } }), JSON.stringify(json.nomes))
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
  ok('...sem o arquivo: [] como hoje', JSON.stringify(leitor(home, 'nao-existe', fs)) === '[]')
  writeFileSync(nomesArq, JSON.stringify({ prefixosDoBanco: ['PROD_'], vpn: { tipo: 'nenhuma', ligarNaAtividade: false } }))
  ok('...arquivo com prefixo desconhecido ou torto: [] (só os nomes certos descem)', JSON.stringify(leitor(home, 'so-nomes', fs)) === '[]')
  writeFileSync(nomesArq, '{torto')
  ok('...arquivo ilegível: []', JSON.stringify(leitor(home, 'so-nomes', fs)) === '[]')
  writeFileSync(nomesArq, JSON.stringify({ prefixosDoBanco: ['HML_'], vpn: { tipo: 'openvpn3', ligarNaAtividade: false } }))
  ok('com segredos.env (VPS) ele manda: o arquivo de nomes é ignorado', JSON.stringify(leitor(home, apelido, fs)) === JSON.stringify(['HML_']))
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

rmSync(casa, { recursive: true, force: true })
rmSync(dirBundle, { recursive: true, force: true })
console.log(`\n${falhas === 0 ? `OK — ${total} verificações` : `${falhas} FALHA(S) em ${total} verificações`}`)
process.exit(falhas === 0 ? 0 : 1)
