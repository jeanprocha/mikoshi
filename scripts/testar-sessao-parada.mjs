#!/usr/bin/env node
/**
 * TESTE SECO da sessão do dev que entregou o relato e não fecha (atividade real da REIN, 17/11, fase 3).
 *
 *   node scripts/testar-sessao-parada.mjs      (ou `npm run test:sessao-parada`)
 *
 *  (1) a árvore de processos: `descendentesDe` com uma árvore falsa (profundidade 1 = a sessão do Claude Code, 2 em diante = os shells e filhos);
 *  (2) o vigia (`criarVigiaDeSessaoParada`) com relógio, árvore e `matar` falsos: o texto final sem o `result` encerra os filhos e depois corta;
 *      o `result` a tempo, a ferramenta pendente e o trabalho novo não disparam nada;
 *  (3) a ponte de verdade (`ponte-trabalho.mjs`) contra um SDK falso: sessão que entrega e não fecha, sessão que fecha, sessão com ferramenta em andamento.
 */
import { spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

let falhas = 0
function ok(nome, condicao, detalhe = '') {
  if (condicao) console.log(`  ✓ ${nome}`)
  else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 900).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const M = await import(pathToFileURL(resolve('ponte/provas-e-conteineres.mjs')).href)

console.log('\n(1) a árvore de processos')
// 100 = a ponte; 200 = a sessão do Claude Code; 300 = o shell do Bash; 301 = o laço de espera; 302 = o sleep; 900 = de outra árvore.
const ARVORE = [
  { pid: 100, ppid: 1, cmd: 'node ponte-trabalho.mjs' },
  { pid: 200, ppid: 100, cmd: 'claude --output-format stream-json' },
  { pid: 300, ppid: 200, cmd: '/bin/bash -c until ! pgrep -f "php artisan test --parallel"; do sleep 10; done' },
  { pid: 301, ppid: 300, cmd: '/bin/bash -c until ! pgrep -f "php artisan test --parallel"; do sleep 10; done' },
  { pid: 302, ppid: 301, cmd: 'sleep 10' },
  { pid: 900, ppid: 1, cmd: 'outra coisa' }
]
{
  const d = M.descendentesDe(ARVORE, 100)
  ok('descendentes: sessão (1), shell (2), laço (3) e sleep (4); o processo de fora não entra', d.map((p) => `${p.pid}:${p.profundidade}`).join(',') === '200:1,300:2,301:3,302:4', JSON.stringify(d))
  ok('sem filhos: lista vazia', M.descendentesDe(ARVORE, 302).length === 0)
  ok('árvore com ciclo não trava', M.descendentesDe([{ pid: 1, ppid: 2, cmd: 'a' }, { pid: 2, ppid: 1, cmd: 'b' }], 1).length === 1)
  const real = M.arvoreDeProcessosDoSistema()
  ok('a árvore do sistema devolve lista (vazia fora do Linux; com este processo no Linux)', Array.isArray(real) && (process.platform !== 'linux' || real.some((p) => p.pid === process.pid)))
}

console.log('\n(2) o vigia, com relógio e processos falsos')
function montar(arvore = ARVORE) {
  const timers = []
  let agora = 0
  const eventos = []
  const mortes = []
  const vigia = M.criarVigiaDeSessaoParada({
    esperaMs: 75_000,
    depoisDeDestravarMs: 45_000,
    raiz: 100,
    arvore: () => arvore,
    matar: (pids, sinal) => mortes.push({ pids: [...pids], sinal }),
    aoDestravar: (o) => eventos.push({ tipo: 'destravada', ...o }),
    aoCortar: (o) => eventos.push({ tipo: 'cortada', ...o }),
    agendar: (fn, ms) => {
      const t = { fn, em: agora + ms, vivo: true, unref() {} }
      timers.push(t)
      return t
    },
    cancelar: (t) => {
      if (t) t.vivo = false
    }
  })
  const avancar = (ms) => {
    const alvo = agora + ms
    for (;;) {
      const prox = timers.filter((t) => t.vivo && t.em <= alvo).sort((a, b) => a.em - b.em)[0]
      if (!prox) break
      prox.vivo = false
      agora = prox.em
      prox.fn()
    }
    agora = alvo
  }
  return { vigia, avancar, eventos, mortes }
}
const texto = (t) => ({ type: 'assistant', message: { content: [{ type: 'text', text: t }] } })
const comFerramenta = { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'x', name: 'Bash', input: {} }] } }

{
  const { vigia, avancar, eventos, mortes } = montar()
  vigia.viu({ type: 'system', subtype: 'init' }, 0)
  vigia.viu(texto('Entreguei. Relato final.'), 0)
  avancar(74_000)
  ok('antes dos 75 s: nada acontece', eventos.length === 0 && mortes.length === 0)
  avancar(2_000)
  ok('aos 75 s sem o `result`: os filhos da sessão (shell, laço, sleep) são encerrados; a sessão do Claude Code (200) fica', mortes.length === 1 && mortes[0].sinal === 'SIGTERM' && mortes[0].pids.join(',') === '300,301,302', JSON.stringify(mortes))
  ok('sai o evento de destravada com os comandos mortos', eventos.length === 1 && eventos[0].tipo === 'destravada' && eventos[0].comandos.length === 3 && eventos[0].comandos[0].includes('pgrep -f'), JSON.stringify(eventos))
  avancar(3_000)
  ok('quem ignorou o TERM leva KILL 3 s depois', mortes.length === 2 && mortes[1].sinal === 'SIGKILL' && mortes[1].pids.join(',') === '300,301,302', JSON.stringify(mortes))
  avancar(40_000)
  ok('antes do corte (45 s depois): ainda não cortou', eventos.length === 1)
  avancar(5_000)
  ok('se a sessão ainda não fechou, é cortada, com os comandos que já tinham sido mortos', eventos.length === 2 && eventos[1].tipo === 'cortada' && eventos[1].comandos.length === 3, JSON.stringify(eventos))
  vigia.matarTudo()
  ok('matarTudo mata a árvore inteira, inclusive o Claude Code', mortes.at(-1).sinal === 'SIGKILL' && mortes.at(-1).pids.join(',') === '200,300,301,302', JSON.stringify(mortes.at(-1)))
}
{
  const { vigia, avancar, eventos, mortes } = montar()
  vigia.viu(texto('Entreguei.'), 0)
  avancar(10_000)
  vigia.viu({ type: 'result', subtype: 'success' }, 0)
  avancar(600_000)
  ok('o `result` chegou a tempo: nada é encerrado, nada é cortado', eventos.length === 0 && mortes.length === 0)
}
{
  const { vigia, avancar, eventos, mortes } = montar()
  vigia.viu(texto('Vou rodar a suíte.'), 0)
  vigia.viu(comFerramenta, 0)
  avancar(600_000)
  ok('texto seguido de ferramenta: o dev está trabalhando, o teto não vale', eventos.length === 0 && mortes.length === 0)
  vigia.viu(texto('Tudo certo.'), 1)
  avancar(600_000)
  ok('texto final com ferramenta ainda em andamento (sem `tool_result`): não é cortado por este teto', eventos.length === 0 && mortes.length === 0)
}
{
  const { vigia, avancar, eventos } = montar()
  vigia.viu(texto('Entreguei.'), 0)
  avancar(60_000)
  vigia.viu({ type: 'system', subtype: 'task_notification' }, 0)
  avancar(60_000)
  ok('uma mensagem de sistema no meio zera a conta (só o silêncio total conta)', eventos.length === 0)
  avancar(20_000)
  ok('e a conta recomeça dela', eventos.length === 1 && eventos[0].tipo === 'destravada')
}
{
  const { vigia, avancar, eventos } = montar()
  vigia.viu(texto('Entreguei.'), 0)
  avancar(76_000)
  vigia.viu(texto('A tarefa de espera terminou com código 144.'), 0)
  avancar(40_000)
  ok('depois de destravar, um texto novo da sessão cancela o corte e recomeça a espera do `result`', eventos.length === 1)
  avancar(40_000)
  ok('e se o `result` não vier, destrava de novo e depois corta', eventos.length >= 2)
}
{
  const { vigia, avancar, eventos, mortes } = montar([])
  vigia.viu(texto('Entreguei.'), 0)
  avancar(76_000)
  ok('sem árvore (Windows, sem /proc): nada a matar, o evento sai com a lista vazia', mortes.length === 0 && eventos.length === 1 && eventos[0].comandos.length === 0)
  avancar(46_000)
  ok('e só o teto de espera vale: a sessão é cortada', eventos.at(-1).tipo === 'cortada')
}
{
  const { vigia, avancar, eventos } = montar([{ pid: 200, ppid: 100, cmd: 'claude' }])
  vigia.viu(texto('Entreguei.'), 0)
  avancar(76_000)
  ok('só a sessão do Claude Code viva, sem filhos: ela não é morta no destravar', eventos[0]?.pids?.length === 0)
}

console.log('\n(3) a ponte de verdade contra o SDK falso')
const raiz = process.cwd()
const dir = mkdtempSync(join(raiz, 'dist-teste-sessao-parada-'))
function prepararPonte(nome, roteiro) {
  const ponte = join(dir, nome)
  const sdk = join(ponte, 'node_modules', '@anthropic-ai', 'claude-agent-sdk')
  mkdirSync(sdk, { recursive: true })
  for (const f of ['ponte-trabalho.mjs', 'ferramentas-negadas.mjs', 'provas-e-conteineres.mjs', 'custo-da-sessao.mjs', 'sem-atribuicao.mjs']) copyFileSync(join(raiz, 'ponte', f), join(ponte, f))
  writeFileSync(join(sdk, 'package.json'), JSON.stringify({ name: '@anthropic-ai/claude-agent-sdk', type: 'module', main: 'index.js' }))
  writeFileSync(
    join(sdk, 'index.js'),
    `export function query() {
  return {
    interrupt: async () => {},
    async *[Symbol.asyncIterator]() {
      yield { type: 'system', subtype: 'init', session_id: 's-falsa', model: 'modelo-falso' }
      ${roteiro}
    }
  }
}
`
  )
  return ponte
}
function rodar(ponte, { esperaMs, ficarMs }) {
  return new Promise((resolvePromise) => {
    const proc = spawn('node', [join(ponte, 'ponte-trabalho.mjs'), 'modelo-falso', ''], {
      cwd: ponte,
      stdio: ['pipe', 'pipe', 'inherit'],
      env: { ...process.env, MIKOSHI_ESPERA_FIM_DA_SESSAO_MS: String(esperaMs), MIKOSHI_ESPERA_DEPOIS_DE_DESTRAVAR_MS: String(esperaMs) }
    })
    const eventos = []
    let buffer = ''
    let saiu = false
    const t0 = Date.now()
    proc.stdout.on('data', (d) => {
      buffer += d
      let i
      while ((i = buffer.indexOf('\n')) >= 0) {
        const linha = buffer.slice(0, i)
        buffer = buffer.slice(i + 1)
        try {
          eventos.push(JSON.parse(linha))
        } catch {
          // ruído
        }
      }
    })
    proc.on('exit', () => {
      saiu = true
      resolvePromise({ eventos, saiu, ms: Date.now() - t0 })
    })
    proc.stdin.write(`${JSON.stringify({ cmd: 'iniciar', pedidoBase64: Buffer.from('faça a fase').toString('base64') })}\n`)
    setTimeout(() => {
      if (saiu) return
      proc.kill()
    }, ficarMs)
  })
}
{
  // O dev entrega o relato e o `result` nunca vem (o iterador fica pendurado para sempre, como na fase 3 da REIN).
  const ponte = prepararPonte('presa', `yield { type: 'assistant', message: { content: [{ type: 'text', text: 'Fase 3 pronta. Commit abc123. Suíte verde.' }] } }
      await new Promise(() => {})`)
  const r = await rodar(ponte, { esperaMs: 400, ficarMs: 20_000 })
  const nomes = r.eventos.map((e) => e.event)
  const fim = r.eventos.find((e) => e.event === 'turno-fim')
  ok('sessão que entrega e não fecha: sai o evento sessao-do-dev-destravada e depois o sessao-do-dev-cortada', nomes.includes('sessao-do-dev-destravada') && nomes.indexOf('sessao-do-dev-destravada') < nomes.indexOf('sessao-do-dev-cortada'), nomes.join(','))
  ok('o turno-fim sai com o relato que o dev já tinha escrito, como success', fim?.resultado === 'Fase 3 pronta. Commit abc123. Suíte verde.' && fim.subtype === 'success', JSON.stringify(fim))
  ok('o turno-fim sai uma vez só, depois dos dois eventos, e a ponte sai sozinha', nomes.filter((n) => n === 'turno-fim').length === 1 && nomes.indexOf('turno-fim') > nomes.indexOf('sessao-do-dev-cortada') && r.saiu && r.ms < 15_000, `${nomes.join(',')} ${r.ms} ms`)
}
{
  const ponte = prepararPonte('presa-com-duvida', `yield { type: 'assistant', message: { content: [{ type: 'text', text: 'DÚVIDA: a rota x não existe; qual usar?' }] } }
      yield { type: 'assistant', message: { content: [{ type: 'text', text: 'Aguardo a resposta.' }] } }
      await new Promise(() => {})`)
  const r = await rodar(ponte, { esperaMs: 400, ficarMs: 20_000 })
  const fim = r.eventos.find((e) => e.event === 'turno-fim')
  ok('o corte também guarda a DÚVIDA do dev, não só a última frase (mesma escolha do `result`)', fim?.resultado?.startsWith('DÚVIDA: a rota x não existe'), JSON.stringify(fim))
}
{
  const ponte = prepararPonte('normal', `yield { type: 'assistant', message: { content: [{ type: 'text', text: 'Pronto.' }] } }
      yield { type: 'result', subtype: 'success', result: 'Pronto.', total_cost_usd: 0.5, session_id: 's-falsa' }`)
  const r = await rodar(ponte, { esperaMs: 400, ficarMs: 20_000 })
  const nomes = r.eventos.map((e) => e.event)
  const fim = r.eventos.find((e) => e.event === 'turno-fim')
  ok('sessão que fecha normalmente: nenhum evento novo, o turno-fim é o de sempre (com o custo do `result`)', !nomes.some((n) => n.startsWith('sessao-do-dev-')) && fim?.resultado === 'Pronto.' && fim.custoUsd === 0.5, nomes.join(','))
}
{
  // Ferramenta em andamento: o `tool_use` não tem `tool_result` (uma suíte longa de verdade) e a sessão fica muda por mais que o dobro do teto.
  const ponte = prepararPonte('ferramenta', `yield { type: 'assistant', message: { content: [{ type: 'text', text: 'Rodo a suíte inteira.' }, { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'sleep 1' } }] } }
      await new Promise(() => {})`)
  const r = await rodar(ponte, { esperaMs: 300, ficarMs: 2_500 })
  const nomes = r.eventos.map((e) => e.event)
  ok('sessão com ferramenta em andamento: não é cortada pelo teto (nem destravada, nem turno-fim)', !nomes.some((n) => n.startsWith('sessao-do-dev-')) && !nomes.includes('turno-fim'), nomes.join(','))
}

rmSync(dir, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
