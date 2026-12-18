#!/usr/bin/env node
// Testes do EXECUTOR (executor/): sem rede, sem ssh, sem incus. Dois níveis:
//  1. o núcleo puro, por tabela (I1 a I4, I7 e a ordem do lançamento);
//  2. a integração: a "VPS" e a "instância" são pastas temporárias (cada uma com o seu HOME), os transportes são trocados por
//     execução local, e uma ponte de mentira faz o papel da ponte. O teste faz o papel da web.
import { spawn } from 'node:child_process'
import { strict as assert } from 'node:assert'
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { Executor } from '../executor/executor.mjs'
import {
  cortarEmLinha,
  decidirEspelho,
  decidirFechamento,
  decidirInstancia,
  decidirLancamento,
  decidirPasta,
  diffIncremental,
  diffReconciliar,
  executorNoAr,
  bloqueioVisivel,
  itensDoEspelho,
  montarBatimento,
  montarSinalDeVida,
  planejarAcrescimo,
  refsADevolver,
  resolverRecusa,
  sequenciaDoLancamento,
  sessaoViva
} from '../executor/nucleo.mjs'
import { comandoDoAuxiliar, executar } from '../executor/transportes.mjs'
import { caminhoDaTrava, inicioDoProcesso, tomarTrava, travaExiste } from '../executor/trava.mjs'

let total = 0
const falhas = []
function caso(nome, fn) {
  if (process.env.MK_SO && !nome.includes(process.env.MK_SO)) return Promise.resolve() // depuração: um caso só
  total++
  return Promise.resolve()
    .then(fn)
    .then(() => console.log(`ok   ${nome}`))
    .catch((e) => {
      falhas.push(nome)
      console.log(
        `FALHA ${nome}\n     ${String(e?.message ?? e)
          .split('\n')
          .slice(0, 6)
          .join('\n     ')}`
      )
    })
}
const igual = (a, b, m) => assert.deepStrictEqual(a, b, m)

// =====================================================================================================================
// 1. O NÚCLEO PURO
// =====================================================================================================================
const A = (h) => ({ existe: true, hash: h, mtimeMs: 1000 })
const F = { existe: false }
const par = (v, i) => ({
  vps: v.existe ? { existe: true, hash: v.hash } : { existe: false, hash: '' },
  inst: i.existe ? { existe: true, hash: i.hash } : { existe: false, hash: '' }
})
const um = (id, vence, guard, v, i, extra = {}) =>
  decidirEspelho({
    itens: [{ id, vence }],
    guardado: guard ? { [id]: guard } : {},
    vps: { [id]: v },
    inst: { [id]: i },
    ...extra
  })
const g = (h) => par(h ? A(h) : F, h ? A(h) : F)

// I1: cada linha da tabela. [nome, vence, guardado, vps, inst, esperado]
const tabelaI1 = [
  ['igual nos dois lados: nada', 'vps', g('a'), A('a'), A('a'), []],
  ['ausente nos dois: nada', 'vps', g(null), F, F, []],
  [
    'criado na VPS (pedido): copia para a instância',
    'vps',
    g(null),
    A('a'),
    F,
    [{ tipo: 'copiar', de: 'vps', para: 'inst' }]
  ],
  [
    'alterado na VPS: copia',
    'vps',
    g('a'),
    A('b'),
    A('a'),
    [{ tipo: 'copiar', de: 'vps', para: 'inst' }]
  ],
  [
    'APAGADO na VPS: apaga na instância',
    'vps',
    g('a'),
    F,
    A('a'),
    [{ tipo: 'apagar', de: 'vps', para: 'inst' }]
  ],
  [
    'criado na instância (pergunta): copia para a VPS',
    'ultimo',
    g(null),
    F,
    A('a'),
    [{ tipo: 'copiar', de: 'inst', para: 'vps' }]
  ],
  [
    'alterado na instância: copia para a VPS',
    'ultimo',
    g('a'),
    A('a'),
    A('b'),
    [{ tipo: 'copiar', de: 'inst', para: 'vps' }]
  ],
  [
    'APAGADO na instância (a ponte consumiu a resposta): apaga na VPS',
    'vps',
    g('a'),
    A('a'),
    F,
    [{ tipo: 'apagar', de: 'inst', para: 'vps' }]
  ],
  [
    'conflito, vence a VPS (resposta): VPS alterou e instância apagou',
    'vps',
    g('a'),
    A('b'),
    F,
    [{ tipo: 'copiar', de: 'vps', para: 'inst' }]
  ],
  [
    'conflito, vence a VPS: VPS apagou e instância alterou',
    'vps',
    g('a'),
    F,
    A('b'),
    [{ tipo: 'apagar', de: 'vps', para: 'inst' }]
  ],
  [
    'conflito, os dois criaram diferente (pedido): vence a VPS',
    'vps',
    g(null),
    A('x'),
    A('y'),
    [{ tipo: 'copiar', de: 'vps', para: 'inst' }]
  ],
  [
    'conflito em pergunta: vence o mtime maior (VPS)',
    'ultimo',
    g('a'),
    { ...A('b'), mtimeMs: 9000 },
    { ...A('c'), mtimeMs: 5000 },
    [{ tipo: 'copiar', de: 'vps', para: 'inst' }]
  ],
  [
    'conflito em pergunta: vence o mtime maior (instância)',
    'ultimo',
    g('a'),
    { ...A('b'), mtimeMs: 1000 },
    { ...A('c'), mtimeMs: 5000 },
    [{ tipo: 'copiar', de: 'inst', para: 'vps' }]
  ],
  [
    'conflito em aviso, empate: vence a instância',
    'ultimo',
    g('a'),
    A('b'),
    A('c'),
    [{ tipo: 'copiar', de: 'inst', para: 'vps' }]
  ],
  [
    'conflito em aviso: a web apagou e a ponte escreveu outro: o arquivo vence',
    'ultimo',
    g('a'),
    F,
    A('c'),
    [{ tipo: 'copiar', de: 'inst', para: 'vps' }]
  ],
  [
    'conflito em aviso: a ponte apagou e a VPS tem outro: o arquivo vence',
    'ultimo',
    g('a'),
    A('b'),
    F,
    [{ tipo: 'copiar', de: 'vps', para: 'inst' }]
  ],
  [
    'guardado diz igual mas os lados divergem: trata como conflito',
    'vps',
    par(A('a'), A('b')),
    A('a'),
    A('b'),
    []
  ],
  [
    'arquivo-ponto: mudou na instância sobe',
    'so-sobe',
    g('a'),
    A('a'),
    A('b'),
    [{ tipo: 'copiar', de: 'inst', para: 'vps' }]
  ],
  [
    'arquivo-ponto: mudou só na VPS depois da criação: não desce',
    'so-sobe',
    g('a'),
    A('b'),
    A('a'),
    []
  ],
  [
    'arquivo-ponto apagado na instância sobe como remoção',
    'so-sobe',
    g('a'),
    A('a'),
    F,
    [{ tipo: 'apagar', de: 'inst', para: 'vps' }]
  ]
]
for (const [nome, vence, guard, v, i, esperado] of tabelaI1) {
  await caso(`I1 ${nome}`, () => {
    const r = um('x', vence, guard, v, i)
    // o caso "guardado diz igual mas divergem" tem guardado enganoso: ali a ação esperada é a da regra do arquivo (VPS vence)
    const acoes = r.acoes.map(({ tipo, de, para }) => ({ tipo, de, para }))
    if (nome.startsWith('guardado diz igual'))
      igual(acoes, [{ tipo: 'copiar', de: 'vps', para: 'inst' }])
    else igual(acoes, esperado)
  })
}
await caso('I1 forcarVps: no lançamento a VPS vale mesmo se só a instância mudou', () => {
  const r = um('x', 'vps', g('a'), F, A('resto'), { forcarVps: true })
  igual(
    r.acoes.map((a) => a.tipo + a.de),
    ['apagarvps']
  )
})
await caso('I1 forcarVps não vale para pergunta/aviso', () => {
  const r = um('x', 'ultimo', g('a'), A('a'), A('b'), { forcarVps: true })
  igual(
    r.acoes.map((a) => a.de),
    ['inst']
  )
})
await caso('I1 novoGuardado reflete a ação cumprida', () => {
  const r = um('x', 'vps', g('a'), A('b'), A('a'))
  igual(r.novoGuardado.x, { vps: { existe: true, hash: 'b' }, inst: { existe: true, hash: 'b' } })
  const r2 = um('x', 'vps', g('a'), F, A('a'))
  igual(r2.novoGuardado.x, { vps: { existe: false, hash: '' }, inst: { existe: false, hash: '' } })
})
await caso(
  'I1 os itens cobrem os 7 arquivos de controle e os 4 pontos, com as regras certas',
  () => {
    const itens = Object.fromEntries(itensDoEspelho().map((i) => [i.id, i.vence]))
    igual(Object.keys(itens).length, 11)
    for (const s of [
      'pedido.json',
      'resposta.json',
      'recado.json',
      'interromper',
      'repositorios.json'
    ])
      igual(itens[`c:${s}`], 'vps')
    for (const s of ['pergunta.json', 'aviso.json']) igual(itens[`c:${s}`], 'ultimo')
  }
)

// I2
await caso('I2 acréscimo: nada novo, trecho, divergência', () => {
  igual(planejarAcrescimo({ tamanhoInst: 100, offset: 100 }), null)
  igual(planejarAcrescimo({ tamanhoInst: 100, offset: 40 }), { de: 40, ate: 100 })
  igual(planejarAcrescimo({ tamanhoInst: 5000, offset: 0, maximo: 1000 }), { de: 0, ate: 1000 })
  assert.ok(planejarAcrescimo({ tamanhoInst: 10, offset: 40 }).divergencia)
})
await caso(
  'I2 corta na última quebra de linha; sem quebra espera, a não ser que o trecho esteja cheio',
  () => {
    igual(cortarEmLinha(Buffer.from('a\nbb\ncc'), false), 5)
    igual(cortarEmLinha(Buffer.from('semquebra'), false), 0)
    igual(cortarEmLinha(Buffer.from('semquebra'), true), 9)
    igual(cortarEmLinha(Buffer.from('a\n'), false), 2)
  }
)
await caso('I2 recusa: realinha pelo elo da VPS, ou declara divergência sem adivinhar', () => {
  igual(resolverRecusa({ recebidoNaVps: 70, tamanhoInst: 100, offset: 40 }), {
    tipo: 'realinhar',
    offset: 70
  })
  igual(resolverRecusa({ recebidoNaVps: null, tamanhoInst: 100, offset: 40 }).tipo, 'divergencia')
  igual(resolverRecusa({ recebidoNaVps: 300, tamanhoInst: 100, offset: 40 }).tipo, 'divergencia')
  igual(resolverRecusa({ recebidoNaVps: 40, tamanhoInst: 100, offset: 40 }).tipo, 'divergencia')
})

// I3
await caso(
  'I3 pasta: incremental quando mudou, completa a cada 60 s, com cartão e no fechamento',
  () => {
    const base = {
      assinaturaInst: 'b',
      assinaturaEnviada: 'a',
      agoraMs: 10_000,
      ultimaReconciliacaoMs: 0
    }
    igual(decidirPasta(base).incremental, true)
    igual(decidirPasta({ ...base, assinaturaEnviada: 'b' }), {
      incremental: false,
      reconciliar: false,
      motivo: 'em dia'
    })
    igual(decidirPasta({ ...base, agoraMs: 61_000 }).reconciliar, true)
    igual(decidirPasta({ ...base, cartaoNovo: true }).motivo, 'cartão')
    igual(decidirPasta({ ...base, fechando: true }).motivo, 'fechamento')
    igual(decidirPasta({ ...base, assinaturaInst: null }).reconciliar, false)
  }
)
await caso(
  'I3 diffs: incremental nunca remove; reconciliação remove o que a instância não tem',
  () => {
    igual(diffIncremental({ a: '1:1', b: '2:2' }, { a: '1:1' }), { enviar: ['b'] })
    igual(diffIncremental({ a: '1:2' }, { a: '1:1', z: '0:0' }), { enviar: ['a'] })
    igual(diffReconciliar({ a: '1:1', b: '2:2' }, { a: '1:1', c: '9:9', b: '1:1' }), {
      enviar: ['b'],
      remover: ['c']
    })
  }
)
await caso('I3 fechamento: backlog primeiro, atividades da VPS depois (a ordem da lista)', () => {
  igual(
    decidirFechamento({
      backlogNaInst: true,
      assinaturaBacklogInst: 'x',
      assinaturaBacklogEnviada: null,
      atividadeNaVps: true
    }).passos,
    ['enviar-backlog', 'remover-atividade-na-vps']
  )
  igual(
    decidirFechamento({
      backlogNaInst: true,
      assinaturaBacklogInst: 'x',
      assinaturaBacklogEnviada: 'x',
      atividadeNaVps: true
    }).passos,
    ['remover-atividade-na-vps']
  )
  igual(
    decidirFechamento({
      backlogNaInst: true,
      assinaturaBacklogInst: 'y',
      assinaturaBacklogEnviada: 'x',
      atividadeNaVps: false
    }).passos,
    ['enviar-backlog']
  )
  igual(decidirFechamento({ backlogNaInst: false, atividadeNaVps: true }).passos, [])
})

// I4
const instOk = { existe: true, rodando: true }
await caso('I4 lançamento: criar, reaproveitar (iniciar), lançar, já no ar, recusas', () => {
  igual(
    decidirLancamento({ instancia: { existe: false, rodando: false }, sessao: null, pedidoId: 'n' })
      .acao,
    'criar-e-lancar'
  )
  igual(
    decidirLancamento({
      instancia: { existe: false, rodando: false },
      sessao: { fase: 'encerrada', pedidoId: 'velho' },
      pedidoId: 'n'
    }).acao,
    'criar-e-lancar'
  )
  igual(
    decidirLancamento({
      instancia: { existe: false, rodando: false },
      sessao: { fase: 'criando', pedidoId: null },
      pedidoId: 'n'
    }).acao,
    'criar-e-lancar'
  )
  igual(
    decidirLancamento({
      instancia: { existe: true, rodando: false },
      sessao: { fase: 'ativa', pedidoId: 'velho' },
      pedidoId: 'n'
    }).acao,
    'iniciar-e-lancar'
  )
  igual(
    decidirLancamento({
      instancia: instOk,
      sessao: { fase: 'ativa', pedidoId: 'velho' },
      pedidoId: 'n',
      ponteDePe: false
    }).acao,
    'lancar'
  )
  igual(
    decidirLancamento({
      instancia: instOk,
      sessao: { fase: 'ativa', pedidoId: 'velho' },
      pedidoId: 'n',
      ponteDePe: true
    }).acao,
    'apagar-pedido'
  )
  igual(
    decidirLancamento({
      instancia: instOk,
      sessao: { fase: 'ativa', pedidoId: 'n' },
      pedidoId: 'n',
      ponteDePe: false
    }).acao,
    'apagar-pedido'
  )
  igual(decidirLancamento({ instancia: instOk, sessao: null, pedidoId: 'n' }).acao, 'recusar')
  igual(
    decidirLancamento({
      instancia: instOk,
      sessao: { fase: 'encerrada', pedidoId: 'v' },
      pedidoId: 'n'
    }).acao,
    'recusar'
  )
  igual(
    decidirLancamento({
      instancia: { existe: false, rodando: false },
      sessao: { fase: 'ativa', pedidoId: 'v' },
      pedidoId: 'n'
    }).acao,
    'recusar'
  )
  igual(
    decidirLancamento({
      instancia: { existe: false, rodando: false },
      sessao: { fase: 'perdida', pedidoId: 'v' },
      pedidoId: 'n'
    }).acao,
    'recusar'
  )
})
const tudo = { a: true, b: true, c: true }
await caso('I4 parar: ponte parada há 2 min com a atividade viva; antes disso não', () => {
  igual(
    decidirInstancia({
      rodando: true,
      ponteDePe: false,
      paradaHaMs: 119_000,
      atividadeFechada: false
    }).acao,
    'nada'
  )
  igual(
    decidirInstancia({
      rodando: true,
      ponteDePe: false,
      paradaHaMs: 120_000,
      atividadeFechada: false
    }).acao,
    'parar'
  )
  igual(
    decidirInstancia({
      rodando: false,
      ponteDePe: false,
      paradaHaMs: 999_999,
      atividadeFechada: false
    }).acao,
    'nada'
  )
  igual(
    decidirInstancia({
      rodando: true,
      ponteDePe: true,
      paradaHaMs: 0,
      atividadeFechada: true,
      confirmacoes: tudo
    }).acao,
    'nada'
  )
})
await caso(
  'I4 destruir só com tudo confirmado; qualquer prova faltando não destrói e diz qual',
  () => {
    igual(
      decidirInstancia({
        rodando: true,
        ponteDePe: false,
        paradaHaMs: 9000,
        atividadeFechada: true,
        confirmacoes: tudo
      }).acao,
      'destruir'
    )
    for (const chave of Object.keys(tudo)) {
      const d = decidirInstancia({
        rodando: true,
        ponteDePe: false,
        paradaHaMs: 9000,
        atividadeFechada: true,
        confirmacoes: { ...tudo, [chave]: false }
      })
      igual(d.acao, 'nada')
      igual(d.faltam, [chave])
    }
    igual(
      decidirInstancia({
        rodando: true,
        ponteDePe: false,
        paradaHaMs: 200_000,
        atividadeFechada: true,
        confirmacoes: { ...tudo, a: false }
      }).acao,
      'parar'
    )
    // atividade que não fechou NUNCA destrói, por mais tempo que passe
    igual(
      decidirInstancia({
        rodando: false,
        ponteDePe: false,
        paradaHaMs: 9e9,
        atividadeFechada: false,
        confirmacoes: tudo
      }).acao,
      'nada'
    )
  }
)

// Contrato com a VPS
await caso(
  'lançamento: o sinal de vida vem ANTES de apagar a fila (e o registro do pedido também)',
  () => {
    for (const o of [{ criar: true }, { iniciar: true }, {}]) {
      const p = sequenciaDoLancamento(o)
      assert.ok(
        p.indexOf('gravar-vivas') >= 0 && p.indexOf('apagar-fila') > p.indexOf('gravar-vivas'),
        `ordem: ${p.join(',')}`
      )
      assert.ok(p.indexOf('registrar-pedido') < p.indexOf('apagar-fila'))
      assert.ok(p.indexOf('lancar-ponte') < p.indexOf('gravar-vivas'))
      igual(p.at(-1), 'apagar-fila')
    }
  }
)
await caso(
  'contrato: executor no ar < 45 s; sessão viva por sinal de-pe < 45 s ou pedido na fila < 120 s',
  () => {
    const t = Date.parse('2026-12-17T10:00:00Z')
    const iso = (ms) => new Date(t - ms).toISOString()
    igual(executorNoAr({ em: iso(44_000) }, t), true)
    igual(executorNoAr({ em: iso(46_000) }, t), false)
    igual(executorNoAr(null, t), false)
    const sinal = (ponte, ms) =>
      montarSinalDeVida({
        chave: 'arq-x',
        apelido: 'x',
        instancia: 'mk-at-x',
        ponteDePe: ponte === 'de-pe',
        agoraIso: iso(ms),
        pedidoId: 'p'
      })
    igual(sessaoViva({ sinal: sinal('de-pe', 10_000), pedidoNaFila: null, agoraMs: t }), true)
    igual(sessaoViva({ sinal: sinal('de-pe', 50_000), pedidoNaFila: null, agoraMs: t }), false)
    igual(sessaoViva({ sinal: sinal('parada', 1000), pedidoNaFila: null, agoraMs: t }), false)
    igual(sessaoViva({ sinal: null, pedidoNaFila: { em: iso(100_000) }, agoraMs: t }), true)
    igual(sessaoViva({ sinal: null, pedidoNaFila: { em: iso(130_000) }, agoraMs: t }), false)
    igual(Object.keys(sinal('de-pe', 0)).sort(), [
      'apelido',
      'chave',
      'em',
      'instancia',
      'pedidoId',
      'ponte'
    ])
  }
)
await caso('I7 refs a devolver: nunca a base, nunca o que já foi devolvido', () => {
  igual(
    refsADevolver({
      heads: { main: 'm2', 'mikoshi/x': 's1', 'mikoshi/y': 's2' },
      base: 'main',
      devolvido: { main: 'm1', 'mikoshi/y': 's2' }
    }),
    ['mikoshi/x']
  )
  igual(refsADevolver({ heads: { main: 'm1' }, base: 'main', devolvido: { main: 'm1' } }), [])
  igual(refsADevolver({ heads: { a: 'novo' }, base: 'main', devolvido: { a: 'velho' } }), ['a'])
})

// =====================================================================================================================
// 2. A INTEGRAÇÃO, com dublês locais
// =====================================================================================================================
process.env.GIT_AUTHOR_NAME = process.env.GIT_COMMITTER_NAME = 'teste'
process.env.GIT_AUTHOR_EMAIL = process.env.GIT_COMMITTER_EMAIL = 'teste@invalido'
process.env.GIT_CONFIG_GLOBAL = '/dev/null'
const TOKEN = 'TOKEN-SECRETO-NAO-PODE-APARECER-123'
const dormir = (ms) => new Promise((r) => setTimeout(r, ms))
const CHAVE = 'arq-laboratorio'
const SLUG = 'laboratorio-2026-12-17-teste'

// A ponte de mentira: lê o pedido, escreve linhas no .jsonl, grava um cartão e espera a resposta, apaga os dois, escreve a pasta da
// atividade, commita numa branch, move a pasta para o backlog, acrescenta a cauda depois do rename e sai.
const PONTE_FALSA = `
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const HOME = process.env.HOME
const chave = process.argv[2]
const S = HOME + '/mikoshi-ponte/sessoes'
const pedido = JSON.parse(readFileSync(S + '/' + chave + '.pedido.json', 'utf8'))
const slug = pedido.slug
const jl = (o) => appendFileSync(S + '/' + chave + '.jsonl', JSON.stringify(o) + '\\n')
const esperar = (ms) => new Promise((r) => setTimeout(r, ms))
const tok = HOME + '/.config/mikoshi/claude-token'
const semente = readFileSync(S + '/' + chave + '.jsonl', 'utf8').split('\\n').filter(Boolean).length
appendFileSync(S + '/' + chave + '.err', 'erro-a\\n')
jl({ event: 'inicio', semente, foraDoGit: existsSync(HOME + '/projetos/laboratorio/fora-do-git.txt'), metodologia: existsSync(HOME + '/metodologia.md'), tokenModo: (statSync(tok).mode & 0o777).toString(8), tokenTam: statSync(tok).size, vermelhos: existsSync(HOME + '/atividades/.vermelhos-aceitos.json'), spec: existsSync(HOME + '/atividades/' + slug + '/SPEC.md') })
const resp = S + '/' + chave + '.resposta.json'
const perg = S + '/' + chave + '.pergunta.json'
rmSync(resp, { force: true })
writeFileSync(perg, JSON.stringify({ id: 'p1', tipo: 'gate' }))
jl({ event: 'pergunta', id: 'p1' })
while (!existsSync(resp)) await esperar(30)
let r
for (;;) { try { r = JSON.parse(readFileSync(resp, 'utf8')); break } catch { await esperar(30) } }
rmSync(resp, { force: true }); rmSync(perg, { force: true })
jl({ event: 'resposta', texto: r.texto })
const pa = HOME + '/atividades/' + slug
mkdirSync(pa + '/fases', { recursive: true })
writeFileSync(pa + '/atividade.json', JSON.stringify({ apelido: 'laboratorio', slug, estado: 'executando' }))
writeFileSync(pa + '/fases/1.json', '{"ok":true}')
jl({ event: 'trabalho' })
await esperar(250)
const repo = HOME + '/projetos/laboratorio'
execFileSync('git', ['-C', repo, 'checkout', '-q', '-b', 'mikoshi/teste'])
writeFileSync(repo + '/novo.txt', 'novo\\n')
execFileSync('git', ['-C', repo, 'add', 'novo.txt'])
execFileSync('git', ['-C', repo, 'commit', '-q', '-m', 'feito pela ponte'])
const sha = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
execFileSync('git', ['-C', repo, 'checkout', '-q', 'main'])
jl({ event: 'commit', sha })
writeFileSync(pa + '/atividade.json', JSON.stringify({ apelido: 'laboratorio', slug, estado: 'concluida' }))
mkdirSync(HOME + '/backlog', { recursive: true })
renameSync(pa, HOME + '/backlog/' + slug)
writeFileSync(S + '/' + chave + '.aviso.json', JSON.stringify({ id: 'a1', tipo: 'concluida' }))
jl({ event: 'aviso' })
await esperar(300)
writeFileSync(HOME + '/backlog/' + slug + '/sessao.jsonl', 'cauda\\n')
jl({ event: 'turno-fim' })
appendFileSync(S + '/' + chave + '.err', 'sem-quebra')
jl({ event: 'processo-fim', code: 0 })
`

// `sub`: a árvore da plataforma na VPS fica numa subpasta (vps.raiz), e o HOME de verdade da "VPS" fica vazio.
function montarMundo({ comToken = true, sub = null } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), 'mk-executor-'))
  const vpsReal = join(raiz, 'vps')
  const vpsHome = sub ? join(vpsReal, sub) : vpsReal
  const instBase = join(raiz, 'inst')
  const estado = join(raiz, 'estado')
  const tokenArq = join(raiz, 'token')
  for (const d of [
    'mikoshi-ponte/sessoes',
    'mikoshi-ponte/executores/fila',
    'atividades',
    'backlog',
    'projetos'
  ])
    mkdirSync(join(vpsHome, d), { recursive: true })
  mkdirSync(instBase, { recursive: true })
  writeFileSync(join(vpsHome, 'mikoshi-ponte', 'ponte-falsa.mjs'), PONTE_FALSA)
  writeFileSync(join(vpsHome, 'mikoshi-ponte', 'executores', 'nao-copiar.txt'), 'x')
  writeFileSync(join(vpsHome, 'metodologia.md'), '# metodologia viva\n')
  const repo = join(vpsHome, 'projetos', 'laboratorio')
  mkdirSync(repo, { recursive: true })
  const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  writeFileSync(join(repo, 'README.md'), 'oi\n')
  git('add', '.')
  git('commit', '-q', '-m', 'inicio')
  writeFileSync(join(repo, 'fora-do-git.txt'), 'arquivo fora do git\n')
  mkdirSync(join(vpsHome, 'atividades', SLUG), { recursive: true })
  writeFileSync(
    join(vpsHome, 'atividades', SLUG, 'atividade.json'),
    JSON.stringify({ apelido: 'laboratorio', slug: SLUG, estado: 'recebida' })
  )
  writeFileSync(join(vpsHome, 'atividades', SLUG, 'SPEC.md'), 'spec\n')
  writeFileSync(join(vpsHome, 'atividades', '.vermelhos-aceitos.json'), '[]')
  const S = join(vpsHome, 'mikoshi-ponte', 'sessoes')
  writeFileSync(join(S, `${CHAVE}.jsonl`), '{"event":"semente"}\n')
  writeFileSync(
    join(S, `${CHAVE}.pedido.json`),
    JSON.stringify({ id: 'ped1', slug: SLUG, projeto: { apelido: 'laboratorio' } })
  )
  if (comToken) {
    writeFileSync(tokenArq, `${TOKEN}\n`)
    chmodSync(tokenArq, 0o600)
  }
  return {
    raiz,
    vpsReal,
    vpsHome,
    raizVps: sub ? vpsHome : null,
    instBase,
    estado,
    tokenArq,
    repo,
    git,
    S,
    fila: join(vpsHome, 'mikoshi-ponte', 'executores', 'fila')
  }
}

function pedirLancamento(m, id = 'f1', extra = {}) {
  writeFileSync(
    join(m.fila, `${CHAVE}.json`),
    JSON.stringify({
      id,
      chave: CHAVE,
      apelido: 'laboratorio',
      modelo: 'claude-teste-1',
      sessao: '',
      em: new Date().toISOString(),
      origem: 'web',
      ...extra
    })
  )
}

/** Os transportes de mentira: a "VPS" e a "instância" executam local, cada uma com o seu HOME. */
function criarDubles(m) {
  const ops = []
  const instancias = new Map() // nome -> { rodando }
  const procs = new Set()
  const sh = (cmd, home) => {
    const p = spawn('sh', ['-c', cmd], {
      env: { ...process.env, HOME: home },
      stdio: ['pipe', 'pipe', 'pipe']
    })
    procs.add(p)
    p.on('close', () => procs.delete(p))
    return p
  }
  const opDe = (cmd) => {
    const x = /-- (\S+) ([A-Za-z0-9+/=]+)$/.exec(cmd)
    return x
      ? { op: x[1], args: JSON.parse(Buffer.from(x[2], 'base64').toString('utf8')) }
      : { op: 'sh', args: null }
  }
  const vps = {
    spawnar(cmd) {
      const { op, args } = opDe(cmd)
      ops.push({ lado: 'vps', op, args })
      return sh(cmd, m.vpsReal)
    }
  }
  const casa = (nome) => join(m.instBase, nome)
  const instancia = {
    spawnarNa(nome, cmd) {
      const { op } = opDe(cmd)
      ops.push({ lado: 'inst', op })
      if (!instancias.get(nome)?.rodando)
        return sh('echo "instância parada" >&2; exit 1', m.instBase)
      return sh(cmd, casa(nome))
    },
    async incus(args) {
      ops.push({ lado: 'incus', op: args[0], args })
      const nome = args[0] === 'copy' ? args[2] : args[0] === 'delete' ? args.at(-1) : args[1]
      const ok = (saida = '') => ({ codigo: 0, saida: Buffer.from(saida), erro: '' })
      if (args[0] === 'copy') {
        mkdirSync(casa(nome), { recursive: true })
        instancias.set(nome, { rodando: false })
        return ok()
      }
      if (args[0] === 'config') return ok()
      if (args[0] === 'start') {
        instancias.get(nome).rodando = true
        return ok()
      }
      if (args[0] === 'stop') {
        instancias.get(nome).rodando = false
        return ok()
      }
      if (args[0] === 'delete') {
        instancias.delete(nome)
        rmSync(casa(nome), { recursive: true, force: true })
        return ok()
      }
      if (args[0] === 'list') {
        const filtro = String(args[1])
        const linhas = [...instancias.entries()]
          .filter(([n]) => (filtro.startsWith('^') ? new RegExp(filtro).test(n) : true))
          .map(([n, v]) => `${n},${v.rodando ? 'RUNNING' : 'STOPPED'}`)
        return ok(linhas.join('\n'))
      }
      return { codigo: 1, saida: Buffer.alloc(0), erro: 'comando desconhecido' }
    }
  }
  return { vps, instancia, ops, instancias, procs, casa }
}

function config(m, extra = {}) {
  return {
    nome: 'notebook',
    vps: m.raizVps ? { raiz: m.raizVps } : {},
    homeInstancia: join(m.instBase, 'mk-at-laboratorio'),
    tokenArquivo: m.tokenArq,
    lancamento: {
      comando:
        '(node "$HOME/mikoshi-ponte/ponte-falsa.mjs" {chave} </dev/null >/dev/null 2>&1 & echo $! > "$HOME/.ponte.pid")',
      viva: 'kill -0 "$(cat "$HOME/.ponte.pid")"'
    },
    projetos: {
      laboratorio: {
        snapshot: 'mk-lab/pronta',
        cpu: 2,
        memoria: '1GiB',
        repositorios: ['projetos/laboratorio']
      }
    },
    ...extra
  }
}

function novoExecutor(m, d, relogio, { ganchos = {}, logs = [] } = {}) {
  return new Executor({
    config: config(m),
    vps: d.vps,
    instancia: d.instancia,
    dirEstado: m.estado,
    relogio,
    log: (x) => {
      logs.push(x)
      if (process.env.MK_DEBUG) console.log(`   · ${x}`)
    },
    dormir: () => dormir(5),
    ganchos
  })
}

/** Roda o executor, ciclo a ciclo (o relógio anda 1 s por ciclo), até a condição valer. */
async function ate(ctx, cond, rotulo, max = 300) {
  for (let i = 0; i < max; i++) {
    await ctx.exe.ciclo()
    await ctx.exe.tickDeVida()
    ctx.t += 1000
    if (await cond()) return
    await dormir(20)
  }
  throw new Error(`não chegou a: ${rotulo}\n${ctx.logs.slice(-12).join('\n')}`)
}

const lerJsonl = (m) => readFileSync(join(m.S, `${CHAVE}.jsonl`), 'utf8')
const eventos = (m) =>
  lerJsonl(m)
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))

async function fluxoCompleto({ queda = false, falhaNoAcrescimo = false, sub = null } = {}) {
  const m = montarMundo({ sub })
  const d = criarDubles(m)
  const logs = []
  const ctx = { t: Date.parse('2026-12-17T10:00:00Z'), logs }
  const relogio = () => ctx.t
  let falhou = false
  const snaps = {}
  const ganchos = {
    'depois-de-acrescentar': async ({ arquivo }) => {
      // a queda entre o "a VPS gravou" e o "eu anotei": só uma vez, quando o cartão já foi respondido
      if (
        falhaNoAcrescimo &&
        arquivo === 'jsonl' &&
        !falhou &&
        existsSync(join(m.S, `${CHAVE}.resposta.json`)) === false &&
        eventos(m).some((e) => e.event === 'resposta')
      ) {
        falhou = true
        throw new Error('queda simulada depois do acréscimo')
      }
    },
    'antes-de-destruir': async ({ instancia }) => {
      const s = join(d.casa(instancia), 'mikoshi-ponte', 'sessoes')
      snaps.jsonl = readFileSync(join(s, `${CHAVE}.jsonl`))
      snaps.err = readFileSync(join(s, `${CHAVE}.err`))
    }
  }
  ctx.logs = logs
  ctx.exe = novoExecutor(m, d, relogio, { ganchos, logs })
  pedirLancamento(m)
  try {
    // 1) a ponte sobe e o cartão aparece na VPS
    await ate(
      ctx,
      () => existsSync(join(m.S, `${CHAVE}.pergunta.json`)),
      'o cartão aparecer na VPS'
    )
    const perguntaNaVps = JSON.parse(readFileSync(join(m.S, `${CHAVE}.pergunta.json`), 'utf8'))
    igual(perguntaNaVps.id, 'p1')
    assert.ok(
      existsSync(join(m.vpsHome, 'mikoshi-ponte', 'executores', 'notebook.json')),
      'batimento'
    )
    assert.ok(!existsSync(join(m.fila, `${CHAVE}.json`)), 'a fila foi apagada com a ponte de pé')
    const vivas = JSON.parse(
      readFileSync(join(m.vpsHome, 'mikoshi-ponte', 'executores', 'vivas', `${CHAVE}.json`), 'utf8')
    )
    igual([vivas.ponte, vivas.pedidoId, vivas.instancia], ['de-pe', 'f1', 'mk-at-laboratorio'])
    igual(vivas.executor, 'notebook', 'o sinal diz de qual executor é')
    assert.ok(!('bloqueio' in vivas), 'sem bloqueio, o campo não existe')
    // o relógio do executor de teste está em 2026-12-17T10:00Z fixo; o `em` é o da "VPS" (agora)
    assert.ok(Math.abs(Date.parse(vivas.em) - Date.now()) < 60_000, 'em carimbado pela VPS')
    if (queda) {
      // O notebook "cai": o processo do executor some entre dois ciclos. A ponte (dentro da instância) segue.
      ctx.exe = novoExecutor(m, d, relogio, { ganchos, logs })
      await ctx.exe.reconciliarAoSubir()
    }
    // 2) a web responde o cartão (gravação atômica, como a web faz)
    writeFileSync(
      join(m.S, `${CHAVE}.resposta.json.tmp`),
      JSON.stringify({ id: 'p1', texto: 'ok do Jean', aprovado: true })
    )
    renameSync(join(m.S, `${CHAVE}.resposta.json.tmp`), join(m.S, `${CHAVE}.resposta.json`))
    await ate(
      ctx,
      () =>
        !existsSync(join(m.S, `${CHAVE}.pergunta.json`)) &&
        !existsSync(join(m.S, `${CHAVE}.resposta.json`)),
      'o cartão e a resposta sumirem da VPS'
    )
    // 3) a atividade fecha e a instância é destruída
    await ate(ctx, () => d.instancias.size === 0, 'a instância ser destruída')
    return { m, d, ctx, logs, snaps }
  } catch (e) {
    if (process.env.MK_DEBUG) console.log(`   · mundo em ${m.raiz}`)
    else {
      for (const p of d.procs) p.kill('SIGKILL')
      rmSync(m.raiz, { recursive: true, force: true })
    }
    throw e
  }
}

async function conferirFluxo({ m, d, logs, snaps }, { falhaNoAcrescimo }) {
  // o .jsonl da VPS: idêntico ao da instância no fim, sem repetir nem perder byte
  assert.ok(
    Buffer.compare(readFileSync(join(m.S, `${CHAVE}.jsonl`)), snaps.jsonl) === 0,
    '.jsonl idêntico'
  )
  assert.ok(
    Buffer.compare(readFileSync(join(m.S, `${CHAVE}.err`)), snaps.err) === 0,
    '.err idêntico (inclusive a linha sem quebra)'
  )
  const ev = eventos(m)
  igual(
    ev.map((e) => e.event),
    [
      'semente',
      'inicio',
      'pergunta',
      'resposta',
      'trabalho',
      'commit',
      'aviso',
      'turno-fim',
      'processo-fim'
    ]
  )
  const inicio = ev[1]
  igual(
    [
      inicio.semente,
      inicio.foraDoGit,
      inicio.metodologia,
      inicio.tokenModo,
      inicio.tokenTam,
      inicio.vermelhos,
      inicio.spec
    ],
    [1, true, true, '600', TOKEN.length + 1, true, true]
  )
  // a pasta no backlog, e fora de atividades
  assert.ok(existsSync(join(m.vpsHome, 'backlog', SLUG, 'atividade.json')))
  igual(
    JSON.parse(readFileSync(join(m.vpsHome, 'backlog', SLUG, 'atividade.json'), 'utf8')).estado,
    'concluida'
  )
  assert.ok(existsSync(join(m.vpsHome, 'backlog', SLUG, 'fases', '1.json')))
  igual(
    readFileSync(join(m.vpsHome, 'backlog', SLUG, 'sessao.jsonl'), 'utf8'),
    'cauda\n',
    'a cauda que a ponte acrescenta depois do rename chegou'
  )
  assert.ok(!existsSync(join(m.vpsHome, 'atividades', SLUG)), 'atividades/<slug> removida da VPS')
  // o aviso chegou; o cartão sumiu; a fila e as falhas estão vazias; o sinal de vida foi retirado
  assert.ok(existsSync(join(m.S, `${CHAVE}.aviso.json`)))
  igual(
    readdirSync(m.fila).filter((n) => n.endsWith('.json')),
    []
  )
  assert.ok(!existsSync(join(m.fila, 'falhas', `${CHAVE}.json`)))
  assert.ok(!existsSync(join(m.vpsHome, 'mikoshi-ponte', 'executores', 'vivas', `${CHAVE}.json`)))
  // o código: a branch chegou ao clone da VPS, o HEAD e a base não se mexeram, e a árvore de trabalho ficou como estava
  const commit = ev.find((e) => e.event === 'commit').sha
  igual(m.git('rev-parse', 'refs/heads/mikoshi/teste'), commit)
  igual(m.git('symbolic-ref', '--short', 'HEAD'), 'main')
  igual(m.git('log', '--format=%s', 'main'), 'inicio')
  igual(m.git('status', '--porcelain'), '?? fora-do-git.txt')
  assert.ok(!existsSync(join(m.repo, 'novo.txt')))
  // o estado em disco: sessão encerrada
  igual(
    JSON.parse(readFileSync(join(m.estado, 'estado.json'), 'utf8')).sessoes[CHAVE].fase,
    'encerrada'
  )
  // segredos: o token nunca aparece nos logs nem nas linhas de comando
  assert.ok(!logs.join('\n').includes(TOKEN))
  assert.ok(!JSON.stringify(d.ops).includes(TOKEN))
  assert.ok(!JSON.stringify(d.ops).includes('ok do Jean'))
  if (falhaNoAcrescimo)
    assert.ok(
      logs.some((l) => /realinhado/.test(l)),
      'o realinhamento pelo elo aconteceu'
    )
}

async function limpar(ctx) {
  if (process.env.MK_DEBUG) console.log(`   · mundo em ${ctx.m.raiz}`)
  for (const p of ctx.d.procs) p.kill('SIGKILL')
  rmSync(ctx.m.raiz, { recursive: true, force: true })
}

await caso(
  'integração: o fluxo inteiro (pedido, ponte, cartão, resposta, pasta, backlog, código, destruição)',
  async () => {
    const ctx = await fluxoCompleto()
    try {
      await conferirFluxo(ctx, {})
      // a ordem do contrato no lançamento: o sinal de vida (escrever com vivas) vem antes de apagar a fila
      const ops = ctx.d.ops.filter((o) => o.lado === 'vps')
      const iVivas = ops.findIndex((o) => o.op === 'escrever' && o.args?.vivas?.length)
      const iFila = ops.findIndex((o) => o.op === 'fila-apagar')
      assert.ok(iVivas >= 0 && iFila > iVivas, `escrever(vivas)=${iVivas}, fila-apagar=${iFila}`)
      // a instância nasceu como clone do snapshot configurado, com os limites
      const incus = ctx.d.ops.filter((o) => o.lado === 'incus')
      igual(incus.find((o) => o.op === 'copy').args, ['copy', 'mk-lab/pronta', 'mk-at-laboratorio'])
      assert.ok(incus.some((o) => o.op === 'config' && o.args.includes('limits.cpu=2')))
      assert.ok(incus.some((o) => o.op === 'delete'))
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'integração: queda do executor no meio (processo novo, mesmo estado em disco) e queda depois do acréscimo: nada duplica nem se perde',
  async () => {
    const ctx = await fluxoCompleto({ queda: true, falhaNoAcrescimo: true })
    try {
      await conferirFluxo(ctx, { queda: true, falhaNoAcrescimo: true })
    } finally {
      await limpar(ctx)
    }
  }
)

await caso('integração: um ciclo parado custa 1 chamada à VPS e 1 à instância', async () => {
  const m = montarMundo()
  const d = criarDubles(m)
  const ctx = { t: Date.parse('2026-12-17T10:00:00Z'), logs: [] }
  ctx.exe = novoExecutor(m, d, () => ctx.t, { logs: ctx.logs })
  pedirLancamento(m)
  try {
    await ate(ctx, () => existsSync(join(m.S, `${CHAVE}.pergunta.json`)), 'o cartão')
    // ponte esperando a resposta: assenta o espelho, depois mede
    for (let i = 0; i < 4; i++) await ctx.exe.ciclo()
    const antes = d.ops.length
    await ctx.exe.ciclo()
    const novas = d.ops.slice(antes)
    igual(
      novas.filter((o) => o.lado === 'vps').map((o) => o.op),
      ['ciclo']
    )
    igual(
      novas.filter((o) => o.lado === 'inst').map((o) => o.op),
      ['retrato']
    )
    igual(novas.filter((o) => o.lado === 'incus').length, 0)
    // sem sessão nenhuma e sem fila: só a chamada da VPS
    const m2 = montarMundo()
    const d2 = criarDubles(m2)
    const e2 = novoExecutor(m2, d2, () => ctx.t)
    await e2.ciclo()
    igual(
      d2.ops.map((o) => `${o.lado}:${o.op}`),
      ['vps:ciclo']
    )
    for (const p of d2.procs) p.kill('SIGKILL')
    rmSync(m2.raiz, { recursive: true, force: true })
  } finally {
    await limpar({ m, d })
  }
})

await caso(
  'integração: batimento e sinal de vida saem a cada 10 s num laço próprio, mesmo com o ciclo preso numa transferência',
  async () => {
    const m = montarMundo()
    const d = criarDubles(m)
    const exe = novoExecutor(m, d, () => Date.now())
    try {
      exe.emCiclo = true // o ciclo "está preso": nada do ciclo roda
      await exe.tickDeVida()
      const b = JSON.parse(
        readFileSync(join(m.vpsHome, 'mikoshi-ponte', 'executores', 'notebook.json'), 'utf8')
      )
      igual([b.nome, b.versao, b.ativas], ['notebook', 1, 0])
      assert.ok(Date.now() - Date.parse(b.em) < 5000)
      // o desligamento limpo retira o batimento
      const parar = exe.iniciar({ cicloMs: 10, tickMs: 10 })
      await dormir(60)
      await parar()
      assert.ok(!existsSync(join(m.vpsHome, 'mikoshi-ponte', 'executores', 'notebook.json')))
    } finally {
      await limpar({ m, d })
    }
  }
)

await caso(
  'integração: lançamento sem token vai para fila/falhas na VPS, gravado na hora, com o erro; a fila fica vazia e nada é criado',
  async () => {
    const m = montarMundo({ comToken: false })
    const d = criarDubles(m)
    const exe = novoExecutor(m, d, () => Date.now())
    pedirLancamento(m)
    const antes = Date.now() - 1000
    try {
      await exe.ciclo()
      assert.ok(!existsSync(join(m.fila, `${CHAVE}.json`)))
      const f = JSON.parse(readFileSync(join(m.fila, 'falhas', `${CHAVE}.json`), 'utf8'))
      assert.ok(/token/.test(f.erro) && f.id === 'f1' && f.chave === CHAVE)
      assert.ok(
        Math.abs(Date.parse(f.em) - Date.now()) < 60_000 && f.emPedido,
        'em da falha carimbado pela VPS'
      )
      assert.ok(
        statSync(join(m.fila, 'falhas', `${CHAVE}.json`)).mtimeMs >= antes,
        'mtime de agora, não o do pedido'
      )
      igual(d.instancias.size, 0)
    } finally {
      await limpar({ m, d })
    }
  }
)

await caso(
  'integração: pedido de projeto que este executor não configurou fica na fila, intocado',
  async () => {
    const m = montarMundo()
    const d = criarDubles(m)
    const exe = novoExecutor(m, d, () => Date.now())
    writeFileSync(
      join(m.fila, 'arq-outro.json'),
      JSON.stringify({
        id: 'z',
        chave: 'arq-outro',
        apelido: 'outro',
        modelo: 'm',
        sessao: '',
        em: new Date().toISOString(),
        origem: 'web'
      })
    )
    try {
      await exe.ciclo()
      assert.ok(existsSync(join(m.fila, 'arq-outro.json')))
      igual(d.instancias.size, 0)
    } finally {
      await limpar({ m, d })
    }
  }
)

await caso(
  'integração: queda DEPOIS da VPS gravar e ANTES do elo fechar (pendente) não repete o trecho',
  async () => {
    const m = montarMundo()
    const d = criarDubles(m)
    const exe = novoExecutor(m, d, () => Date.now())
    const arq = join(m.S, 'x.jsonl')
    try {
      writeFileSync(arq, 'a\n')
      await exe.vpsOp(
        'jsonl-completo',
        { chave: 'x', arquivo: 'jsonl', pedidoId: 'E' },
        { bruto: true }
      )
      const elo = JSON.parse(readFileSync(`${arq}.elo`, 'utf8'))
      igual(elo.recebido, 2)
      // um trecho acrescentado normalmente
      igual(
        (
          await exe.vpsOp(
            'acrescentar',
            { chave: 'x', arquivo: 'jsonl', esperado: 2, pedidoId: 'E' },
            { entrada: Buffer.from('b\n') }
          )
        ).recebido,
        4
      )
      // simula a queda: o arquivo ganhou "c\n" (e um "pulso" do vigia no meio) mas o elo ficou com `pendente` e recebido antigo
      appendFileSync(arq, 'c\n')
      appendFileSync(arq, 'pulso-do-vigia\n')
      writeFileSync(
        `${arq}.elo`,
        JSON.stringify({
          pedidoId: 'E',
          recebido: 4,
          pendente: {
            tamAntes: 4,
            len: 2,
            hash: execFileSync('sha1sum', { input: 'c\n' }).toString().slice(0, 40)
          }
        })
      )
      // o executor, sem saber, reenvia "c\n" e já com "d\n" junto
      const r = await exe.vpsOp(
        'acrescentar',
        { chave: 'x', arquivo: 'jsonl', esperado: 4, pedidoId: 'E' },
        { entrada: Buffer.from('c\nd\n') }
      )
      igual(r, { ok: true, recebido: 8 })
      igual(readFileSync(arq, 'utf8'), 'a\nb\nc\npulso-do-vigia\nd\n')
      // recusa por elo diferente e por pedido de outro lançamento; nunca trunca
      igual(
        await exe.vpsOp(
          'acrescentar',
          { chave: 'x', arquivo: 'jsonl', esperado: 3, pedidoId: 'E' },
          { entrada: Buffer.from('zzz\n') }
        ),
        { ok: false, recebido: 8 }
      )
      igual(
        (
          await exe.vpsOp(
            'acrescentar',
            { chave: 'x', arquivo: 'jsonl', esperado: 8, pedidoId: 'OUTRO' },
            { entrada: Buffer.from('zzz\n') }
          )
        ).ok,
        false
      )
      igual(readFileSync(arq, 'utf8'), 'a\nb\nc\npulso-do-vigia\nd\n')
    } finally {
      await limpar({ m, d })
    }
  }
)

await caso(
  'integração: branch que o executor mesmo entregou e a Arquiteta emendou é reescrita; o resto continua só-avanço',
  async () => {
    const m = montarMundo()
    const d = criarDubles(m)
    const exe = novoExecutor(m, d, () => Date.now())
    const inst = join(m.raiz, 'clone-da-instancia')
    try {
      execFileSync('git', ['clone', '-q', m.repo, inst])
      const gi = (...a) => execFileSync('git', ['-C', inst, ...a], { encoding: 'utf8' }).trim()
      const base = m.git('rev-parse', 'main')
      const levar = async (esperado) => {
        const arq = join(m.raiz, 'x.bundle')
        gi('bundle', 'create', arq, 'feat', `^${base}`)
        const r = await exe.vpsOp(
          'fetch-bundle',
          { repo: 'projetos/laboratorio', refs: ['feat'], esperado },
          { entrada: readFileSync(arq) }
        )
        return r.feat
      }
      gi('checkout', '-q', '-b', 'feat')
      writeFileSync(join(inst, 'a.txt'), 'a\n')
      gi('add', 'a.txt')
      gi('commit', '-q', '-m', 'primeiro')
      const a1 = gi('rev-parse', 'HEAD')
      igual(await levar({}), { ok: true })
      igual(m.git('rev-parse', 'feat'), a1)
      // a Arquiteta emenda o commit já entregue: sem `esperado`, só-avanço recusa (non-fast-forward)
      writeFileSync(join(inst, 'a.txt'), 'a2\n')
      gi('commit', '-q', '--amend', '-a', '-m', 'primeiro (emendado)')
      const a2 = gi('rev-parse', 'HEAD')
      assert.notEqual(a1, a2)
      igual((await levar({})).ok, false)
      igual(m.git('rev-parse', 'feat'), a1, 'sem esperado, a branch da VPS não muda')
      // com um `esperado` que não é o sha atual da VPS (alguém mexeu): continua recusando
      const r2 = await levar({ feat: base })
      igual(r2.ok, false)
      assert.ok(/não reescrevo/.test(r2.motivo), r2.motivo)
      igual(m.git('rev-parse', 'feat'), a1)
      // com o `esperado` certo (a VPS ainda está onde o executor deixou): reescreve, sem tocar HEAD, base nem árvore de trabalho
      igual(await levar({ feat: a1 }), { ok: true, reescrita: true })
      igual(m.git('rev-parse', 'feat'), a2)
      igual(m.git('symbolic-ref', '--short', 'HEAD'), 'main')
      igual(m.git('rev-parse', 'main'), base)
      igual(m.git('status', '--porcelain'), '?? fora-do-git.txt')
      igual(m.git('for-each-ref', 'refs/mikoshi-elo'), '', 'a ref temporária não fica')
    } finally {
      await limpar({ m, d })
    }
  }
)

await caso('integração: o auxiliar recusa nomes de caminho fora do padrão', async () => {
  const m = montarMundo()
  const d = criarDubles(m)
  const exe = novoExecutor(m, d, () => Date.now())
  try {
    await assert.rejects(
      exe.vpsOp('remover-pasta', { raiz: 'atividades', slug: '../mikoshi-ponte' })
    )
    await assert.rejects(exe.vpsOp('ler', { chave: 'arq-x', ids: ['c:../../etc/passwd'] }))
    await assert.rejects(exe.vpsOp('ler', { chave: '../x', ids: ['c:pedido.json'] }))
    const r = await executar(() =>
      d.vps.spawnar(
        comandoDoAuxiliar('auxiliar-vps.mjs', 'ler', { chave: CHAVE, ids: ['c:pedido.json'] })
      )
    )
    igual(r.codigo, 0)
  } finally {
    await limpar({ m, d })
  }
})

await caso(
  'integração: o `em` do batimento e do sinal de vida sai com a hora da VPS, com o relógio do executor 10 min adiantado ou atrasado',
  async () => {
    for (const desvio of [10 * 60_000, -10 * 60_000]) {
      const m = montarMundo()
      const d = criarDubles(m)
      const exe = novoExecutor(m, d, () => Date.now() + desvio)
      try {
        exe.estado.sessoes[CHAVE] = {
          chave: CHAVE,
          apelido: 'laboratorio',
          instancia: 'mk-at-laboratorio',
          fase: 'ativa',
          pedidoId: 'p',
          instRodando: true,
          ponteDePe: true
        }
        await exe.tickDeVida()
        const dir = join(m.vpsHome, 'mikoshi-ponte', 'executores')
        for (const arq of [join(dir, 'notebook.json'), join(dir, 'vivas', `${CHAVE}.json`)]) {
          const em = JSON.parse(readFileSync(arq, 'utf8')).em
          assert.ok(
            Math.abs(Date.parse(em) - Date.now()) < 30_000,
            `${arq}: ${em} (desvio ${desvio})`
          )
        }
      } finally {
        await limpar({ m, d })
      }
    }
  }
)

await caso(
  'integração: com vps.raiz diferente do HOME, tudo do lado da VPS fica sob ela (o HOME fica intocado)',
  async () => {
    const ctx = await fluxoCompleto({ sub: 'elo-teste' })
    try {
      await conferirFluxo(ctx, {})
      assert.ok(!existsSync(join(ctx.m.vpsReal, 'mikoshi-ponte')), 'nada criado no HOME da VPS')
      assert.ok(!existsSync(join(ctx.m.vpsReal, 'atividades')))
      assert.ok(!existsSync(join(ctx.m.vpsReal, 'backlog')))
    } finally {
      await limpar(ctx)
    }
  }
)

// =====================================================================================================================
// 3. ENDURECIMENTO (depois da primeira prova real): a trava do estado, o sinal de vida que acaba e o bloqueio visível
// =====================================================================================================================
const MAIN = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'executor', 'main.mjs')
const lerVivas = (m, chave = CHAVE) => {
  try {
    return JSON.parse(
      readFileSync(join(m.vpsHome, 'mikoshi-ponte', 'executores', 'vivas', `${chave}.json`), 'utf8')
    )
  } catch {
    return null
  }
}
const lerBatimento = (m) =>
  JSON.parse(readFileSync(join(m.vpsHome, 'mikoshi-ponte', 'executores', 'notebook.json'), 'utf8'))
const gravarVivas = (m, chave, json) => {
  mkdirSync(join(m.vpsHome, 'mikoshi-ponte', 'executores', 'vivas'), { recursive: true })
  writeFileSync(
    join(m.vpsHome, 'mikoshi-ponte', 'executores', 'vivas', `${chave}.json`),
    JSON.stringify(json)
  )
}
const sessaoAtiva = (extra = {}) => ({
  chave: CHAVE,
  apelido: 'laboratorio',
  instancia: 'mk-at-laboratorio',
  fase: 'ativa',
  pedidoId: 'f1',
  instRodando: true,
  ponteDePe: true,
  guardado: {},
  jsonl: { offset: 0 },
  err: { offset: 0 },
  slugs: [],
  pastas: {},
  backlog: {},
  backlogInicial: [],
  refs: {},
  ...extra
})

/** Um mundo para rodar o `main.mjs` de verdade, com `ssh` e `incus` de mentira no PATH (acusam em `marcas` se foram chamados). */
function mundoDoMain() {
  const raiz = mkdtempSync(join(tmpdir(), 'mk-executor-main-'))
  const bin = join(raiz, 'bin')
  mkdirSync(bin)
  const marcas = join(raiz, 'marcas')
  mkdirSync(marcas)
  for (const cmd of ['ssh', 'incus']) {
    writeFileSync(join(bin, cmd), `#!/bin/sh\ntouch "${marcas}/${cmd}"\nexit 1\n`)
    chmodSync(join(bin, cmd), 0o755)
  }
  const dirEstado = join(raiz, 'estado')
  const arq = join(raiz, 'config.json')
  writeFileSync(
    arq,
    JSON.stringify({
      nome: 'notebook',
      vps: { host: 'x.invalido', usuario: 'u', chave: join(raiz, 'chave') },
      tokenArquivo: join(raiz, 'token'),
      dirEstado,
      projetos: { laboratorio: { snapshot: 's' } }
    })
  )
  const rodar = () => {
    const p = spawn(process.execPath, [MAIN, '--config', arq], {
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
      stdio: ['ignore', 'pipe', 'pipe']
    })
    const r = { saida: '', fim: null }
    p.stdout.on('data', (x) => (r.saida += x))
    p.stderr.on('data', (x) => (r.saida += x))
    r.fim = new Promise((res) => p.on('close', (codigo) => res(codigo)))
    r.p = p
    return r
  }
  return { raiz, dirEstado, marcas, rodar }
}

await caso(
  'trava: com outro executor vivo sobre o mesmo estado, o segundo sai com código 3 sem tocar a VPS nem o Incus',
  async () => {
    const w = mundoDoMain()
    // O "outro executor" é este próprio processo de teste (vivo, com o início certo).
    const t = tomarTrava(w.dirEstado, { nome: 'antigo' })
    try {
      assert.ok(t.ok)
      const r = w.rodar()
      const codigo = await r.fim
      igual(codigo, 3)
      assert.ok(
        /já há um executor rodando/.test(r.saida) && r.saida.includes(String(process.pid)),
        r.saida
      )
      igual(readdirSync(w.marcas), [], 'nem ssh nem incus foram chamados')
      assert.ok(!existsSync(join(w.dirEstado, 'estado.json')), 'o estado não foi tocado')
      // a trava do primeiro continua dele
      assert.ok(travaExiste(w.dirEstado))
    } finally {
      t.soltar()
      rmSync(w.raiz, { recursive: true, force: true })
    }
  }
)

await caso(
  'trava: a trava de um processo que não existe mais é assumida, com aviso no log',
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mk-trava-'))
    try {
      // um pid de verdade que já morreu
      const f = spawn(process.execPath, ['-e', ''])
      await new Promise((r) => f.on('close', r))
      writeFileSync(
        caminhoDaTrava(dir),
        JSON.stringify({ pid: f.pid, inicio: '123', nome: 'morto', em: '2026-12-16T00:00:00Z' })
      )
      const logs = []
      const t = tomarTrava(dir, { nome: 'novo', log: (m) => logs.push(m) })
      assert.ok(t.ok)
      assert.ok(
        logs.some((l) => /órfã/.test(l) && l.includes(String(f.pid))),
        logs.join('|')
      )
      igual(JSON.parse(readFileSync(caminhoDaTrava(dir), 'utf8')).pid, process.pid)
      // e um segundo, agora, é recusado (a trava é minha e estou vivo)
      const t2 = tomarTrava(dir, { nome: 'outro' })
      assert.ok(!t2.ok && /já há um executor/.test(t2.motivo))
      t.soltar()
      assert.ok(!travaExiste(dir), 'soltar remove')
      // lixo ilegível também é órfã
      writeFileSync(caminhoDaTrava(dir), '{pela metade')
      const t3 = tomarTrava(dir, { log: (m) => logs.push(m) })
      assert.ok(t3.ok)
      t3.soltar()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
)

await caso(
  'trava: pid reaproveitado (vivo, mas com outro início de processo) conta como órfã',
  async () => {
    if (inicioDoProcesso(process.pid) == null) return // sem /proc: só o pid decide, nada a provar
    const dir = mkdtempSync(join(tmpdir(), 'mk-trava-'))
    try {
      writeFileSync(
        caminhoDaTrava(dir),
        JSON.stringify({
          pid: process.pid,
          inicio: 'de-outro-processo',
          nome: 'velho',
          em: '2026-01-01T00:00:00Z'
        })
      )
      const logs = []
      const t = tomarTrava(dir, { log: (m) => logs.push(m) })
      assert.ok(t.ok && logs.some((l) => /órfã/.test(l)))
      t.soltar()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
)

// O "no ar" do main.mjs é o sinal de pronto: só depois dele o SIGTERM prova o desligamento do regime (fecha os laços e retira o
// batimento). Esperar só a trava era corrida: ela aparece antes de a subida terminar.
await caso('trava: o main.mjs toma a trava ao subir e a solta no SIGTERM (saída 0)', async () => {
  const w = mundoDoMain()
  const r = w.rodar()
  try {
    for (let i = 0; i < 400 && !/executor "notebook" no ar/.test(r.saida); i++) await dormir(25)
    assert.ok(
      /executor "notebook" no ar/.test(r.saida),
      `o executor não chegou ao "no ar"\n${r.saida}`
    )
    assert.ok(travaExiste(w.dirEstado), `a trava não apareceu\n${r.saida}`)
    const dados = JSON.parse(readFileSync(caminhoDaTrava(w.dirEstado), 'utf8'))
    igual(dados.pid, r.p.pid)
    r.p.kill('SIGTERM')
    const codigo = await Promise.race([r.fim, dormir(30_000).then(() => 'estourou')])
    igual(codigo, 0, r.saida)
    assert.ok(!travaExiste(w.dirEstado), 'a trava foi removida no desligamento limpo')
  } finally {
    r.p.kill('SIGKILL')
    rmSync(w.raiz, { recursive: true, force: true })
  }
})

await caso(
  'trava: o SIGTERM que chega DURANTE a subida (trava tomada, ainda sem "no ar") sai com 0 e solta a trava',
  async () => {
    // Várias voltas: a janela é de milissegundos e, sem o tratador instalado no início do processo, cada uma morria pelo sinal.
    for (let volta = 0; volta < 5; volta++) {
      const w = mundoDoMain()
      const r = w.rodar()
      try {
        for (let i = 0; i < 4000 && !travaExiste(w.dirEstado); i++) await dormir(1)
        assert.ok(travaExiste(w.dirEstado), `a trava não apareceu\n${r.saida}`)
        r.p.kill('SIGTERM')
        const codigo = await Promise.race([r.fim, dormir(30_000).then(() => 'estourou')])
        igual(codigo, 0, r.saida)
        assert.ok(!travaExiste(w.dirEstado), 'a trava foi removida mesmo com o sinal na subida')
      } finally {
        r.p.kill('SIGKILL')
        rmSync(w.raiz, { recursive: true, force: true })
      }
    }
  }
)

await caso(
  'sinal de vida: sessão encerrada tem o arquivo REMOVIDO da VPS, mesmo que uma gravação atrasada o tenha recriado',
  async () => {
    const m = montarMundo()
    const d = criarDubles(m)
    const exe = novoExecutor(m, d, () => Date.now())
    try {
      exe.estado.sessoes[CHAVE] = sessaoAtiva({
        fase: 'encerrada',
        ponteDePe: false,
        instRodando: false
      })
      // o que sobraria da corrida entre o tick e a destruição
      gravarVivas(m, CHAVE, { chave: CHAVE, executor: 'notebook', ponte: 'parada', pedidoId: 'f1' })
      await exe.tickDeVida()
      igual(lerVivas(m), null)
      igual(exe.estado.sessoes[CHAVE].vivaRetirada, true)
      // não repete a retirada nos ticks seguintes
      d.ops.length = 0
      await exe.tickDeVida()
      assert.ok(!d.ops.some((o) => o.op === 'escrever' && o.args?.removerVivas))
      // e a sessão encerrada não entra nos sinais nem na contagem
      igual(lerBatimento(m).ativas, 0)
    } finally {
      await limpar({ m, d })
    }
  }
)

await caso(
  'sinal de vida: a subida remove os `vivas` deste executor sem sessão conhecida, e só esses',
  async () => {
    const m = montarMundo()
    const d = criarDubles(m)
    const exe = novoExecutor(m, d, () => Date.now())
    const logs = []
    exe.logBruto = (x) => logs.push(x)
    try {
      d.instancias.set('mk-at-laboratorio', { rodando: true })
      exe.estado.sessoes[CHAVE] = sessaoAtiva()
      exe.estado.sessoes['arq-velha'] = sessaoAtiva({
        chave: 'arq-velha',
        fase: 'encerrada',
        instancia: 'mk-at-velha'
      })
      gravarVivas(m, CHAVE, { chave: CHAVE, executor: 'notebook', ponte: 'de-pe' }) // conhecida: fica
      gravarVivas(m, 'arq-velha', { chave: 'arq-velha', executor: 'notebook', ponte: 'parada' }) // encerrada: sai
      gravarVivas(m, 'arq-sumida', { chave: 'arq-sumida', executor: 'notebook', ponte: 'parada' }) // desconhecida: sai
      gravarVivas(m, 'arq-de-outro', {
        chave: 'arq-de-outro',
        executor: 'outro-pc',
        ponte: 'de-pe'
      }) // de outro executor: fica
      gravarVivas(m, 'arq-sem-campo', { chave: 'arq-sem-campo', ponte: 'parada' }) // sem o campo: fica
      await exe.reconciliarAoSubir()
      igual(lerVivas(m, 'arq-velha'), null)
      igual(lerVivas(m, 'arq-sumida'), null)
      assert.ok(lerVivas(m, CHAVE) && lerVivas(m, 'arq-de-outro') && lerVivas(m, 'arq-sem-campo'))
      assert.ok(
        logs.some((l) => /arq-sumida/.test(l) && /arq-velha/.test(l)),
        logs.join('|')
      )
    } finally {
      await limpar({ m, d })
    }
  }
)

await caso(
  'bloqueio: bloqueioVisivel só mostra depois de 5 min e escolhe o mais antigo (pura)',
  () => {
    const t0 = Date.parse('2026-12-17T10:00:00Z')
    igual(bloqueioVisivel(undefined, t0), null)
    igual(bloqueioVisivel({ a: { desdeMs: t0, motivo: 'x' } }, t0 + 5 * 60_000 - 1), null)
    const v = bloqueioVisivel(
      {
        a: { desdeMs: t0 + 1000, motivo: 'novo' },
        b: { desdeMs: t0, motivo: 'velho   com\nquebra' }
      },
      t0 + 5 * 60_000 + 1000
    )
    igual(v, { desde: '2026-12-17T10:00:00.000Z', motivo: 'velho com quebra' })
    igual(
      montarSinalDeVida({
        chave: 'c',
        apelido: 'a',
        instancia: 'i',
        ponteDePe: true,
        agoraIso: 'z',
        pedidoId: 'p'
      }).bloqueio,
      undefined
    )
    igual(montarBatimento({ nome: 'n', agoraIso: 'z', ativas: 1 }).bloqueadas, 0)
  }
)

await caso(
  'bloqueio: devolução de código recusada aparece em `vivas` e no batimento depois de 5 min e some quando passa',
  async () => {
    const m = montarMundo()
    const d = criarDubles(m)
    const ctx = { t: Date.parse('2026-12-17T10:00:00Z') }
    const exe = novoExecutor(m, d, () => ctx.t)
    const rel = 'projetos/laboratorio'
    let recusar = true
    const vpsOriginal = exe.vpsOp.bind(exe)
    exe.vpsOp = async (op, args, o) =>
      op === 'fetch-bundle'
        ? Object.fromEntries(
            args.refs.map((r) => [
              r,
              recusar ? { ok: false, motivo: 'non-fast-forward' } : { ok: true }
            ])
          )
        : vpsOriginal(op, args, o)
    exe.instOp = async () => ({ codigo: 0, saida: Buffer.from('bundle') })
    try {
      exe.estado.sessoes[CHAVE] = sessaoAtiva({
        refs: { [rel]: { base: 'main', inicial: {}, devolvido: {} } }
      })
      const ir = { repos: { [rel]: { heads: { 'mikoshi/x': 'abc123' } } } }
      const s = exe.estado.sessoes[CHAVE]
      await exe.devolverCodigo(s, ir)
      await exe.tickDeVida()
      assert.ok(!('bloqueio' in lerVivas(m)), 'logo depois: ainda é tropeço')
      igual(lerBatimento(m).bloqueadas, 0)
      ctx.t += 4 * 60_000
      await exe.devolverCodigo(s, ir) // tentar de novo não zera o relógio
      await exe.tickDeVida()
      assert.ok(!('bloqueio' in lerVivas(m)), 'aos 4 min ainda não')
      ctx.t += 2 * 60_000
      await exe.devolverCodigo(s, ir)
      await exe.tickDeVida()
      const v = lerVivas(m)
      igual(v.bloqueio.desde, '2026-12-17T10:00:00.000Z')
      assert.ok(/recusado/.test(v.bloqueio.motivo) && /non-fast-forward/.test(v.bloqueio.motivo))
      igual(v.executor, 'notebook')
      igual(lerBatimento(m).bloqueadas, 1)
      // o bloqueio passa: a devolução dá certo
      recusar = false
      await exe.devolverCodigo(s, ir)
      await exe.tickDeVida()
      assert.ok(!('bloqueio' in lerVivas(m)), 'o campo some')
      igual(lerBatimento(m).bloqueadas, 0)
    } finally {
      await limpar({ m, d })
    }
  }
)

await caso(
  'bloqueio: instância perdida fica visível (ponte parada) com bloqueio depois de 5 min, e o .jsonl bloqueado também',
  async () => {
    const m = montarMundo()
    const d = criarDubles(m)
    const ctx = { t: Date.parse('2026-12-17T10:00:00Z') }
    const exe = novoExecutor(m, d, () => ctx.t)
    try {
      exe.estado.sessoes[CHAVE] = sessaoAtiva() // a instância não existe no Incus de mentira
      exe.estado.sessoes.outra = sessaoAtiva({
        chave: 'outra',
        instancia: 'mk-at-outra',
        jsonl: { offset: 5, bloqueado: 'divergência' }
      })
      d.instancias.set('mk-at-outra', { rodando: true })
      await exe.reconciliarAoSubir()
      igual(exe.estado.sessoes[CHAVE].fase, 'perdida')
      // a bloqueada do .jsonl entra na contagem pelo próprio ciclo da sessão
      await exe.acrescentarSessao(exe.estado.sessoes.outra, { jsonl: { tam: 9 }, err: { tam: 0 } })
      ctx.t += 6 * 60_000
      await exe.tickDeVida()
      const v = lerVivas(m)
      igual(v.ponte, 'parada')
      assert.ok(/sumiu do Incus/.test(v.bloqueio.motivo))
      const o = lerVivas(m, 'outra')
      assert.ok(/jsonl bloqueado/.test(o.bloqueio.motivo))
      igual(lerBatimento(m).bloqueadas, 2)
      igual(lerBatimento(m).ativas, 1)
    } finally {
      await limpar({ m, d })
    }
  }
)

await caso(
  'bloqueio: destruição adiada por prova faltando só aparece depois de 5 min e some ao confirmar',
  async () => {
    const m = montarMundo()
    const d = criarDubles(m)
    const ctx = { t: Date.parse('2026-12-17T10:00:00Z') }
    const exe = novoExecutor(m, d, () => ctx.t)
    try {
      d.instancias.set('mk-at-laboratorio', { rodando: true })
      const s = (exe.estado.sessoes[CHAVE] = sessaoAtiva({
        ponteDePe: false,
        paradaDesdeMs: ctx.t
      }))
      // atividade fechada (há backlog novo) mas o backlog nunca foi enviado: falta confirmar
      const ir = {
        viva: false,
        jsonl: { tam: 0 },
        err: { tam: 0 },
        repos: {},
        pastas: { backlog: { x: 'a' }, atividades: {} }
      }
      const vr = { atividades: { x: true } }
      await exe.cuidarDaInstancia(s, vr, ir, { emDia: true })
      assert.ok(s.bloqueios?.destruicao, 'registrado')
      await exe.tickDeVida()
      assert.ok(!('bloqueio' in lerVivas(m)))
      ctx.t += 6 * 60_000
      await exe.tickDeVida()
      assert.ok(/destruição adiada/.test(lerVivas(m).bloqueio.motivo))
      // a ponte volta: o bloqueio passa
      ir.viva = true
      await exe.cuidarDaInstancia(s, vr, ir, { emDia: true })
      await exe.tickDeVida()
      assert.ok(!('bloqueio' in lerVivas(m)))
    } finally {
      await limpar({ m, d })
    }
  }
)

console.log(`\n${total - falhas.length}/${total} casos ok`)
if (falhas.length) {
  console.log(`falharam: ${falhas.join(' | ')}`)
  process.exit(1)
}
process.exit(0)
