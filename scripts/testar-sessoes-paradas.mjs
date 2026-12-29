#!/usr/bin/env node
/**
 * TESTE SECO do zelador das sessões do controle remoto (`ponte/encerrar-sessoes-paradas.mjs`): a regra das 48 h, o que
 * segura uma sessão e o que nunca pode acontecer (SIGKILL, ler `.key`, imprimir os argumentos de uma sessão). Nada toca a
 * máquina: processos, arquivos, sinais e relógio são injetados. Cobre também os filhos de uma sessão do notebook e as
 * unidades do systemd de lá (`por-conta/servicos/`).
 *
 *   node scripts/testar-sessoes-paradas.mjs
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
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
const { zelar, lerArgumentos, agruparPorServidor, tetoDoServidor, TETO_PADRAO } = await import(
  pathToFileURL(caminho).href
)

const CASA = '/home/teste'
const AGORA = 1_800_000_000_000
const H = 3_600_000
const SEGREDO = 'https://exemplo.invalid/sessao?token=SEGREDO-DA-URL'
const SERVIDOR = 1000

// As linhas de comando dos filhos como aparecem no /proc; 'conector-ssh' e 'railway' são os dois de uma sessão do notebook.
const FILHOS = {
  conector: 'node /home/jean/mikoshi-ponte/mcp-da-mikoshi.mjs',
  'conector-ssh':
    'ssh mikoshi MIKOSHI_VIA_SSH=mikoshi node --no-warnings mikoshi-ponte/mcp-da-mikoshi.mjs',
  railway: 'node /home/jean/.local/bin/railway mcp',
  'bash-railway': '/bin/bash -c railway mcp',
  bash: '/bin/bash -c sleep 100'
}

/**
 * Monta uma máquina de mentira. Cada sessão: { pid, status, idadeH, filhos: chaves de FILHOS, json: false, procStart,
 * procAtual, transcritoH, nome, saiNaHora }.
 */
function maquina(sessoes, { relogio = null, servidorArgs = null, servidores = null } = {}) {
  // `servidores` põe outros servidores na máquina; a sessão escolhe o dela por `servidor` (padrão: SERVIDOR).
  const processos = [
    {
      pid: SERVIDOR,
      ppid: 1,
      args: servidorArgs ?? 'claude remote-control --permission-mode auto --name "VPS"'
    },
    ...(servidores ?? [])
  ]
  const arquivos = new Map()
  const transcritos = new Map()
  const vivos = new Set()
  const mortosNaHora = new Map()
  let proximo = 5000
  for (const s of sessoes) {
    processos.push({
      pid: s.pid,
      ppid: s.servidor ?? SERVIDOR,
      args: `claude --print --sdk-url ${SEGREDO} --session-id x`
    })
    vivos.add(s.pid)
    for (const f of s.filhos ?? []) {
      // Tipo desconhecido vira erro: um nome digitado errado não pode passar por prova.
      if (!FILHOS[f]) throw new Error(`filho desconhecido: ${f}`)
      processos.push({ pid: proximo++, ppid: s.pid, args: FILHOS[f] })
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
async function rodar(sessoes, argv = ['--aplicar'], opcoes = {}) {
  const m = maquina(sessoes, opcoes)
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

console.log('lotação')
// Sessões paradas há `idades[i]` h (pid a partir de `base`); o teto é o padrão (32) e a folga 8, então o alvo é 24.
const paradas = (base, idades, extra = {}) =>
  idades.map((idadeH, i) => ({ pid: base + i, idadeH, ...extra }))
const escada = (n) => Array.from({ length: n }, (_, i) => 3 + i)
const saiuPorLotacao = (r) => r.saida.filter((l) => l.endsWith(' (lotação)'))
const resumoDe = (r, pid = 1000) => r.saida.find((l) => l.startsWith(`servidor pid=${pid}:`))
{
  const r = await rodar(paradas(100, Array(24).fill(10)))
  ok(
    'no alvo: ninguém sai por lotação',
    r.sinais.length === 0 && r.codigo === 0,
    r.saida.join('\n')
  )
  const r2 = await rodar(paradas(200, Array(20).fill(10)))
  ok('abaixo do alvo: ninguém sai', r2.sinais.length === 0)
  ok(
    'sem lotação a linha lotado: não aparece',
    !r.saida.some((l) => l.startsWith('lotado:')) && !r2.saida.some((l) => l.startsWith('lotado:'))
  )
}
{
  // 30 sessões (3 a 32 h): excesso 6; saem as 6 paradas há mais tempo (32 a 27 h).
  const r = await rodar(paradas(300, escada(30)))
  const esperadas = [329, 328, 327, 326, 325, 324]
  ok(
    'acima do alvo: saem exatamente as que faltam, as mais paradas primeiro',
    r.sinais.length === 6 && esperadas.every((p) => encerrou(r, p)),
    JSON.stringify(r.sinais)
  )
  ok('todas levam a marca (lotação)', saiuPorLotacao(r).length === 6, r.saida.join('\n'))
  ok(
    'a mais parada é a primeira a receber o sinal',
    r.sinais.map(([p]) => p).join() === esperadas.join()
  )
  ok(
    'resumo diz o teto e a conta',
    /tinha 30 de 32, saíram 6, ficaram 24/.test(resumoDe(r)) && resumoDe(r).includes('recente=24'),
    resumoDe(r)
  )
  ok('não está lotado depois', !r.saida.some((l) => l.startsWith('lotado:')))
  ok(
    'só SIGTERM',
    r.sinais.every(([, sg]) => sg === 'SIGTERM')
  )
}
{
  // 30 sessões, 20 há 5 h e 10 há 1 h (abaixo do piso de 2 h): o excesso de 6 sai só das de 5 h.
  const r = await rodar([...paradas(400, Array(20).fill(5)), ...paradas(430, Array(10).fill(1))])
  ok(
    'o piso é respeitado: só as paradas há 2 h ou mais saem',
    r.sinais.length === 6 && r.sinais.every(([p]) => p < 420)
  )
  const l = await rodar(paradas(500, Array(30).fill(1)))
  ok('todas abaixo do piso: ninguém sai', l.sinais.length === 0)
  ok(
    'e sai a linha lotado:',
    l.saida.includes(
      'lotado: pid=1000 segue com 30 de 32; as demais estão ocupadas ou paradas há menos de 2 h'
    ),
    l.saida.join('\n')
  )
  const p = await rodar(paradas(540, Array(30).fill(1)), ['--aplicar', '--piso', '1'])
  ok('--piso 1 deixa sair as paradas há 1 h', p.sinais.length === 6)
}
{
  const r = await rodar([
    ...paradas(600, Array(10).fill(30), { status: 'busy' }),
    ...paradas(620, Array(10).fill(30), { status: 'waiting' }),
    ...paradas(640, Array(5).fill(30), { filhos: ['conector', 'bash'] }),
    ...paradas(660, Array(5).fill(30), { json: false })
  ])
  ok(
    'busy, waiting, com filho e sem json não saem',
    r.sinais.length === 0,
    JSON.stringify(r.sinais)
  )
  ok(
    'e o servidor segue lotado',
    r.saida.some((l) => l.startsWith('lotado: pid=1000 segue com 30 de 32'))
  )
  // 28 sessões, 10 ocupadas e 18 paradas: o excesso de 4 sai só das paradas.
  const m = await rodar([
    ...paradas(700, Array(10).fill(30), { status: 'busy' }),
    ...paradas(720, Array(18).fill(10))
  ])
  ok(
    'a mistura tira só as paradas',
    m.sinais.length === 4 && m.sinais.every(([p]) => p >= 720),
    JSON.stringify(m.sinais)
  )
}
{
  // 30 sessões, 4 com 60 h e 26 com 5 h: o excesso de 6 é 4 pela regra das 48 h e só 2 por lotação.
  const r = await rodar([...paradas(800, Array(4).fill(60)), ...paradas(810, Array(26).fill(5))])
  ok(
    'as de 48 h contam para abrir vaga e a lotação só completa',
    r.sinais.length === 6 && saiuPorLotacao(r).length === 2,
    r.saida.join('\n')
  )
  ok(
    'as de 48 h não levam a marca de lotação',
    r.saida
      .filter((l) => l.startsWith('encerrada') && l.includes('60.0h'))
      .every((l) => !l.endsWith('(lotação)'))
  )
  const c = await rodar([...paradas(850, Array(4).fill(60)), ...paradas(860, Array(24).fill(5))])
  ok(
    'se as de 48 h bastam, a lotação não age',
    c.sinais.length === 4 && saiuPorLotacao(c).length === 0
  )
}
{
  const z = await rodar(paradas(900, escada(30)), ['--aplicar', '--folga', '0'])
  ok('--folga 0 desliga a lotação', z.sinais.length === 0 && z.codigo === 0)
  ok('e não escreve lotado:', !z.saida.some((l) => l.startsWith('lotado:')))
  const e = await rodar(paradas(950, escada(30)), ['--aplicar', '--folga=10'])
  ok('--folga=10 muda o alvo para 22', e.sinais.length === 8, JSON.stringify(e.sinais))
}
for (const ruim of [
  ['--folga', '-1'],
  ['--folga', '32'],
  ['--folga', 'x'],
  ['--folga'],
  ['--piso', '0'],
  ['--piso', '721'],
  ['--piso', '1.5'],
  ['--piso=abc'],
  ['--piso']
]) {
  const r = await rodar(
    paradas(
      1100,
      Array.from({ length: 30 }, (_, i) => 60 + i)
    ),
    ['--aplicar', ...ruim]
  )
  ok(
    `${ruim.join(' ')} é erro e nada é encerrado`,
    r.codigo !== 0 && r.sinais.length === 0 && lerArgumentos(ruim).erro,
    JSON.stringify(r)
  )
}
ok(
  'folga 0 e 31, piso 1 e 720 valem',
  lerArgumentos(['--folga', '0']).folga === 0 &&
    lerArgumentos(['--folga=31']).folga === 31 &&
    lerArgumentos(['--piso', '1']).piso === 1 &&
    lerArgumentos(['--piso=720']).piso === 720
)
ok(
  'os padrões valem só com --aplicar (a unidade do systemd não passa mais nada)',
  lerArgumentos(['--aplicar']).folga === 8 && lerArgumentos(['--aplicar']).piso === 2
)
{
  // --capacity 10 na linha do servidor: alvo 2; das 12 sessões saem 10.
  const c = await rodar(paradas(1200, escada(12)), ['--aplicar'], {
    servidorArgs: 'claude remote-control --capacity 10 --name "VPS"'
  })
  ok(
    '--capacity N na linha do servidor muda o teto',
    c.sinais.length === 10 && /tinha 12 de 10, saíram 10, ficaram 2/.test(resumoDe(c)),
    c.saida.join('\n')
  )
  const e = await rodar(paradas(1250, escada(12)), ['--aplicar'], {
    servidorArgs: 'claude remote-control --capacity=20 --name "VPS"'
  })
  ok('--capacity=N também vale (alvo 12: ninguém sai)', e.sinais.length === 0)
  const d = await rodar(paradas(1300, escada(12)), ['--aplicar'])
  ok('sem --capacity vale 32', d.sinais.length === 0 && /tinha 12 de 32/.test(resumoDe(d)))
  for (const ruimCap of ['--capacity 0', '--capacity 1001', '--capacity abc', '--capacity']) {
    ok(
      `${ruimCap} cai no padrão ${TETO_PADRAO}`,
      TETO_PADRAO === 32 && tetoDoServidor(`claude remote-control ${ruimCap}`) === 32
    )
  }
  // folga >= teto: a regra não age (sem conta negativa).
  const f = await rodar(paradas(1400, Array(12).fill(10)), ['--aplicar', '--folga', '10'], {
    servidorArgs: 'claude remote-control --capacity 8'
  })
  ok('folga maior ou igual ao teto: a regra não age', f.sinais.length === 0 && f.codigo === 0)
}
{
  const r = await rodar(paradas(1500, escada(30)), [])
  ok('no ensaio nenhum sinal é enviado', r.sinais.length === 0 && r.codigo === 0)
  ok(
    'o ensaio usa o condicional e a marca (lotação)',
    saiuPorLotacao(r).length === 6 && saiuPorLotacao(r).every((l) => l.startsWith('encerraria')),
    r.saida.join('\n')
  )
  ok(
    'resumo do ensaio',
    /tinha 30 de 32, sairiam 6, ficaram 24/.test(resumoDe(r)) && resumoDe(r).includes('[ensaio'),
    resumoDe(r)
  )
  const l = await rodar(paradas(1550, Array(30).fill(1)), [])
  ok(
    'lotado no ensaio fala no condicional',
    l.saida.some((x) => x.startsWith('lotado: pid=1000 seguiria com 30 de 32'))
  )
}
{
  // Dois servidores na mesma máquina: um com --capacity 10, o outro com o padrão.
  const m = await rodar(
    [...paradas(1600, escada(12)), ...paradas(1700, escada(26), { servidor: 2000 })],
    ['--aplicar'],
    {
      servidorArgs: 'claude remote-control --capacity 10',
      servidores: [{ pid: 2000, ppid: 1, args: 'claude remote-control --name outro' }]
    }
  )
  ok(
    'dois servidores: cada um com a sua conta',
    /tinha 12 de 10, saíram 10, ficaram 2/.test(resumoDe(m, 1000)) &&
      /tinha 26 de 32, saíram 2, ficaram 24/.test(resumoDe(m, 2000)),
    m.saida.join('\n')
  )
  ok(
    'e as sessões de um não saem pelo outro',
    m.sinais.filter(([p]) => p < 1700).length === 10 &&
      m.sinais.filter(([p]) => p >= 1700).length === 2,
    JSON.stringify(m.sinais)
  )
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
    /tinha 4 de 32, saíram 2, ficaram 2/.test(resumo) &&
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

console.log('notebook')
{
  const r = await rodar([{ pid: 80, idadeH: 49, filhos: ['railway', 'conector-ssh'] }])
  ok(
    '49 h com railway mcp e o conector por ssh: encerra',
    encerrou(r, 80) && r.codigo === 0,
    r.saida.join('\n')
  )
  const b = await rodar([{ pid: 81, idadeH: 49, filhos: ['railway', 'conector-ssh', 'bash'] }])
  ok('com um bash junto dos conectores: não encerra', b.sinais.length === 0, b.saida.join('\n'))
  const s = await rodar([{ pid: 82, idadeH: 49, filhos: ['bash-railway'] }])
  ok(
    'shell rodando railway mcp é trabalho: não encerra',
    s.sinais.length === 0 && resumoDe(s).includes('com-trabalho=1'),
    s.saida.join('\n')
  )
  // O caso de 29/12: 32 de 32, todas paradas há menos de 48 h; só a lotação abre vaga.
  const l = await rodar(paradas(1800, escada(32), { filhos: ['railway', 'conector-ssh'] }))
  ok(
    'notebook cheio (32 de 32): saem 8 por lotação e ficam 24',
    l.sinais.length === 8 &&
      saiuPorLotacao(l).length === 8 &&
      /tinha 32 de 32, saíram 8, ficaram 24/.test(resumoDe(l)),
    l.saida.join('\n')
  )
}
{
  const servico = readFileSync('por-conta/servicos/claude-sessoes-paradas.service', 'utf8')
  const timer = readFileSync('por-conta/servicos/claude-sessoes-paradas.timer', 'utf8')
  ok(
    'a unidade do notebook roda a cópia instalada, com --aplicar',
    /^ExecStart=.*node \/home\/jean\/\.local\/share\/por-conta\/encerrar-sessoes-paradas\.mjs --aplicar'\r?$/m.test(
      servico
    ),
    servico
  )
  ok(
    'o timer do notebook é de hora em hora e recupera a hora perdida',
    /^OnCalendar=hourly\r?$/m.test(timer) && /^Persistent=true\r?$/m.test(timer),
    timer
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
