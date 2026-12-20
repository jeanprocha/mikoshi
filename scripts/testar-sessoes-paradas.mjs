#!/usr/bin/env node
/**
 * TESTE SECO do zelador das sessões do controle remoto (`ponte/encerrar-sessoes-paradas.mjs`): a regra das 48 h, o que
 * segura uma sessão e o que nunca pode acontecer (SIGKILL, ler `.key`, imprimir os argumentos de uma sessão). Nada toca a
 * máquina: processos, arquivos, sinais e relógio são injetados.
 *
 *   node scripts/testar-sessoes-paradas.mjs
 */
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

let falhas = 0
let total = 0
function ok(nome, condicao, detalhe = '') {
  total++
  if (condicao) console.log(`  ✓ ${nome}`)
  else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 900)}` : ''}`)
  }
}

const caminho = resolve('ponte/encerrar-sessoes-paradas.mjs')
const { zelar, lerArgumentos, agruparPorServidor } = await import(pathToFileURL(caminho).href)

const CASA = '/home/teste'
const AGORA = 1_800_000_000_000
const H = 3_600_000
const SEGREDO = 'https://exemplo.invalid/sessao?token=SEGREDO-DA-URL'
const SERVIDOR = 1000

/**
 * Monta uma máquina de mentira. Cada sessão: { pid, status, idadeH, filhos: ['conector'|'bash'], json: false, procStart,
 * procAtual, transcritoH, nome, saiNaHora }.
 */
function maquina(sessoes, { relogio = null } = {}) {
  const processos = [
    { pid: SERVIDOR, ppid: 1, args: 'claude remote-control --permission-mode auto --name "VPS"' }
  ]
  const arquivos = new Map()
  const transcritos = new Map()
  const vivos = new Set()
  const mortosNaHora = new Map()
  let proximo = 5000
  for (const s of sessoes) {
    processos.push({
      pid: s.pid,
      ppid: SERVIDOR,
      args: `claude --print --sdk-url ${SEGREDO} --session-id x`
    })
    vivos.add(s.pid)
    for (const f of s.filhos ?? []) {
      processos.push({
        pid: proximo++,
        ppid: s.pid,
        args:
          f === 'conector'
            ? 'node /home/jean/mikoshi-ponte/mcp-da-mikoshi.mjs'
            : '/bin/bash -c sleep 100'
      })
    }
    const inicio = s.procStart ?? `${s.pid}00`
    const stat = (t) => `${s.pid} (claude) S ${SERVIDOR} ${'0 '.repeat(17)}${t} 0 0`
    arquivos.set(`/proc/${s.pid}/stat`, stat(s.procAtual ?? inicio))
    if (s.json !== false) {
      arquivos.set(
        `${CASA}/.claude/sessions/${s.pid}.json`,
        JSON.stringify({
          pid: s.pid,
          sessionId: `sessao-${s.pid}-abcdef`,
          name: s.nome ?? `sessão ${s.pid}`,
          status: s.status ?? 'idle',
          updatedAt: AGORA - (s.idadeH ?? 49) * H,
          statusUpdatedAt: AGORA - (s.idadeH ?? 49) * H,
          startedAt: AGORA - 100 * H,
          procStart: inicio
        })
      )
    }
    // O arquivo de segredo existe na pasta; se alguém tocar nele, a leitura é registrada.
    arquivos.set(`${CASA}/.claude/sessions/${s.pid}.abc123.key`, 'SEGREDO-DO-KEY')
    if (s.transcritoH != null)
      transcritos.set(
        `${CASA}/.claude/projects/proj-a/sessao-${s.pid}-abcdef.jsonl`,
        AGORA - s.transcritoH * H
      )
    if (s.saiNaHora != null) mortosNaHora.set(s.pid, s.saiNaHora)
  }
  const tocados = []
  const sinais = []
  const saida = []
  let t = AGORA
  const deps = {
    casa: CASA,
    listarProcessos: () => processos.map((p) => ({ ...p })),
    lerArquivo(c) {
      tocados.push(c)
      if (/^\/proc\/(\d+)\/stat$/.test(c)) {
        const pid = Number(/\d+/.exec(c)[0])
        const quando = mortosNaHora.get(pid)
        if (!vivos.has(pid) || (quando != null && t >= quando))
          throw Object.assign(new Error('sumiu'), { code: 'ENOENT' })
      }
      if (!arquivos.has(c)) throw Object.assign(new Error('não existe'), { code: 'ENOENT' })
      return arquivos.get(c)
    },
    listarDir(c) {
      tocados.push(c)
      if (c === `${CASA}/.claude/projects`) return ['proj-a', 'proj-b']
      throw new Error(`listarDir inesperado: ${c}`)
    },
    mtime(c) {
      tocados.push(c)
      return transcritos.get(c) ?? null
    },
    enviarSinal(pid, sinal) {
      sinais.push([pid, sinal])
      // Sem hora marcada, a sessão sai assim que recebe o sinal.
      if (!mortosNaHora.has(pid)) vivos.delete(pid)
    },
    agora: () => relogio?.() ?? t,
    // O relógio é de mentira: dormir só adianta o tempo, sem esperar de verdade.
    dormir: async (ms) => {
      t += ms
    },
    escrever: (l) => saida.push(l)
  }
  return { deps, sinais, saida, tocados }
}

/** Roda e devolve { codigo, sinais, saida, tocados }. */
async function rodar(sessoes, argv = ['--aplicar']) {
  const m = maquina(sessoes)
  const codigo = await zelar(m.deps, argv)
  return { codigo, sinais: m.sinais, saida: m.saida, tocados: m.tocados }
}
const encerrou = (r, pid) => r.sinais.some(([p, s]) => p === pid && s === 'SIGTERM')

console.log('regra das 48 h')
{
  const r = await rodar([{ pid: 11, idadeH: 49 }])
  ok('49 h parada, sem filho: encerra', encerrou(r, 11) && r.codigo === 0, JSON.stringify(r))
}
{
  const r = await rodar([{ pid: 12, idadeH: 47 }])
  ok('47 h: não encerra', r.sinais.length === 0 && r.codigo === 0)
}
{
  const r = await rodar([
    { pid: 13, idadeH: 49, status: 'busy' },
    { pid: 14, idadeH: 49, status: 'waiting' }
  ])
  ok('busy e waiting não encerram', r.sinais.length === 0)
}
{
  const r = await rodar([{ pid: 15, idadeH: 49, filhos: ['conector', 'bash'] }])
  ok('filho bash segura a sessão', r.sinais.length === 0)
}
{
  const r = await rodar([{ pid: 16, idadeH: 49, filhos: ['conector'] }])
  ok('só o conector como filho: encerra', encerrou(r, 16))
}
{
  const r = await rodar([{ pid: 17, idadeH: 49, json: false }])
  ok('sem o json da sessão: não encerra', r.sinais.length === 0)
}
{
  const r = await rodar([{ pid: 18, idadeH: 49, procStart: '111', procAtual: '222' }])
  ok('procStart diferente do /proc: não encerra (pid reaproveitado)', r.sinais.length === 0)
}
{
  const r = await rodar([{ pid: 19, idadeH: 100, transcritoH: 1 }])
  ok('transcrito mexido há 1 h segura mesmo com updatedAt velho', r.sinais.length === 0)
}
{
  const r = await rodar([{ pid: 20, idadeH: 100, transcritoH: 60 }])
  ok('transcrito velho também não segura', encerrou(r, 20))
}
{
  const r = await rodar([{ pid: 21, idadeH: 10 }], ['--aplicar', '--horas', '5'])
  ok('--horas 5 muda o corte', encerrou(r, 21))
}

console.log('argumentos')
for (const ruim of [
  ['--horas', '0'],
  ['--horas', '721'],
  ['--horas', 'abc'],
  ['--horas', '1.5'],
  ['--horas'],
  ['--horas=-3'],
  ['--bobagem']
]) {
  const r = await rodar([{ pid: 30, idadeH: 999 }], ['--aplicar', ...ruim])
  ok(
    `${ruim.join(' ')} é erro e nada é encerrado`,
    r.codigo !== 0 && r.sinais.length === 0 && lerArgumentos(ruim).erro,
    JSON.stringify(r)
  )
}
ok(
  '--horas 1 e 720 valem',
  lerArgumentos(['--horas', '1']).horas === 1 && lerArgumentos(['--horas=720']).horas === 720
)

console.log('ensaio e aplicação')
{
  const r = await rodar(
    [
      { pid: 40, idadeH: 60, nome: 'velha' },
      { pid: 41, idadeH: 1, nome: 'nova' }
    ],
    []
  )
  ok('ensaio não manda sinal e sai com 0', r.sinais.length === 0 && r.codigo === 0)
  ok(
    'ensaio mostra o que encerraria',
    r.saida.some((l) => l.includes('encerraria') && l.includes('pid=40') && l.includes('60.0h')),
    r.saida.join('\n')
  )
}
{
  const r = await rodar([
    { pid: 50, idadeH: 60 },
    { pid: 51, idadeH: 1 },
    { pid: 52, idadeH: 70, status: 'busy' },
    { pid: 53, idadeH: 80 }
  ])
  ok(
    'com --aplicar manda SIGTERM só para as escolhidas',
    r.sinais.length === 2 && encerrou(r, 50) && encerrou(r, 53),
    JSON.stringify(r.sinais)
  )
  ok(
    'nunca SIGKILL',
    r.sinais.every(([, s]) => s === 'SIGTERM')
  )
  const resumo = r.saida.find((l) => l.startsWith('servidor'))
  ok(
    'resumo por servidor com a contagem por motivo',
    /tinha 4, saíram 2, ficaram 2/.test(resumo) &&
      resumo.includes('recente=1') &&
      resumo.includes('ocupada=1'),
    resumo
  )
  ok(
    'mantidas não ganham linha própria',
    !r.saida.some((l) => l.includes('pid=51') || l.includes('pid=52'))
  )
}
{
  const r = await rodar([{ pid: 60, idadeH: 60, nome: 'x'.repeat(200) }])
  ok(
    'nome sai cortado em 60 caracteres',
    r.saida.some((l) => l.includes(`"${'x'.repeat(60)}"`)) &&
      !r.saida.some((l) => l.includes('x'.repeat(61)))
  )
}
{
  const r = await rodar([{ pid: 61, idadeH: 60, saiNaHora: AGORA + 10 * H }])
  ok(
    'sessão que não sai em 40 s vira código 1, sem SIGKILL',
    r.codigo === 1 &&
      r.sinais.every(([, s]) => s === 'SIGTERM') &&
      r.saida.some((l) => l.includes('NAO SAIU')),
    JSON.stringify(r)
  )
  ok(
    'nesse caso o resumo conta como ficou',
    /saíram 0, ficaram 1 \(nao-saiu=1\)/.test(r.saida.find((l) => l.startsWith('servidor'))),
    r.saida.join('\n')
  )
}
{
  const r = await rodar([{ pid: 62, idadeH: 60, saiNaHora: AGORA + 5_000 }])
  ok(
    'sessão que sai em 5 s: código 0',
    r.codigo === 0 && r.saida.some((l) => l.startsWith('encerrada')),
    JSON.stringify(r)
  )
}

console.log('segredos')
{
  const r = await rodar([
    { pid: 70, idadeH: 60, filhos: ['conector'] },
    { pid: 71, idadeH: 1, filhos: ['bash'] },
    { pid: 72, idadeH: 60, json: false }
  ])
  ok(
    'nenhum caminho lido ou listado é .key',
    !r.tocados.some((c) => /\.key$/.test(c)),
    r.tocados.join('\n')
  )
  ok('a pasta de sessões nunca é listada', !r.tocados.some((c) => c === `${CASA}/.claude/sessions`))
  const tudo = r.saida.join('\n')
  ok(
    'os argumentos da sessão nunca aparecem na saída',
    !tudo.includes('SEGREDO') && !tudo.includes('--sdk-url') && !tudo.includes('exemplo.invalid'),
    tudo
  )
}
{
  const m = maquina([])
  const codigo = await zelar(
    { ...m.deps, listarProcessos: () => [{ pid: 1, ppid: 0, args: 'init' }] },
    ['--aplicar']
  )
  ok(
    'sem servidor: sai com 0 dizendo isso',
    codigo === 0 && /nenhum servidor/.test(m.saida.join('\n'))
  )
}

console.log('achar o servidor')
{
  const sessao = `/usr/lib/node_modules/@anthropic-ai/claude-code/bin/claude.exe --print --sdk-url ${SEGREDO} --session-id cse_x`
  const achados = (args) =>
    agruparPorServidor([
      { pid: 1000, ppid: 1, args },
      { pid: 1001, ppid: 1000, args: sessao }
    ])
  const r1 = achados('/usr/bin/claude remote-control --name VPS')
  ok(
    'servidor chamado pelo caminho inteiro do binário é achado, com a sessão dele',
    r1.length === 1 && r1[0].pid === 1000 && r1[0].sessoes.length === 1,
    JSON.stringify(r1.map((s) => s.pid))
  )
  ok(
    'servidor chamado por claude.exe também',
    achados('/opt/x/claude.exe remote-control').length === 1
  )
  ok(
    'a sessão nunca é tomada por servidor, nem um comando que só cita o nome',
    achados(sessao).length === 0 && achados('grep claude remote-control').length === 0
  )
}

console.log('importar não roda nada')
{
  const r = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `await import(${JSON.stringify(pathToFileURL(caminho).href)}); console.log('importado')`
    ],
    {
      encoding: 'utf8',
      timeout: 20_000
    }
  )
  ok(
    'o import real não imprime nem sai com erro',
    r.status === 0 && r.stdout.trim() === 'importado' && r.stderr === '',
    `${r.status} ${r.stdout} ${r.stderr}`
  )
}

console.log(`\n${total - falhas}/${total} passaram`)
process.exit(falhas ? 1 : 0)
