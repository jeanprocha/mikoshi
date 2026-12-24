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
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync
} from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { buildSync } from 'esbuild'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'
import { EXCLUIR_DA_PONTE, Executor } from '../executor/executor.mjs'
import {
  ARQUIVOS_DA_INSTANCIA,
  ARQUIVOS_DA_VPS,
  cartaoDeEscrita,
  planoCanonico,
  cortarEmLinha,
  decidirEspelho,
  decidirFechamento,
  decidirInstancia,
  decidirLancamento,
  decidirPasta,
  decidirTeto,
  exclusoesDoTar,
  LIMITES,
  ACAO,
  aparar,
  aprovacaoVale,
  interpretarGit,
  limitarTimeout,
  motivoDeNaoPublicar,
  decidirPush,
  decidirPontaDeFora,
  recusaPorCommitsDeFora,
  recusaPorDivergencia,
  citaBranch,
  validarPedidoDeAmbiente,
  resultadoDeAmbienteValido,
  validarNomesDoAmbiente,
  AMBIENTE,
  validarPedidoDeAcao,
  diffIncremental,
  diffReconciliar,
  executorNoAr,
  bloqueioVisivel,
  itensDoEspelho,
  montarBatimento,
  montarSinalDeVida,
  nomeDaInstancia,
  planejarAcrescimo,
  refsADevolver,
  resolverRecusa,
  resolverRepositorios,
  semCredencial,
  sequenciaDoLancamento,
  sessaoViva,
  validarPedido,
  cercaDoComando,
  decidirEscrita,
  notarCartaoDeEscrita,
  ESCRITA,
  esteCaminhoDeIAFicaNaVps,
  refsDoBundle
} from '../executor/nucleo.mjs'
import { comandoDoAuxiliar, executar } from '../executor/transportes.mjs'
import {
  FOLGA_DO_EXECUTOR_MS,
  TIMEOUT_DO_PLANO_MS,
  TIMEOUT_DA_ESCRITA_MS,
  TIMEOUT_DA_TELA_MS,
  lerCardPelaVps,
  pedirAoAmbientePelaVps
} from '../ponte/ambiente-por-procuracao.mjs'
import { caminhoDaTrava, inicioDoProcesso, tomarTrava, travaExiste } from '../executor/trava.mjs'

let total = 0
const falhas = []
/**
 * As pontes de mentira são lançadas por `(node ponte-falsa.mjs & echo $! > .ponte.pid)`: o subshell sai e elas viram órfãs do
 * init, fora do `procs` do dublê (que só guarda o `sh`). Sem isto sobravam dezenas por rodada. Mata por CAMINHO: só processo cujo
 * comando cita uma pasta temporária desta rodada, nunca a de outra suíte que rode em paralelo.
 */
const raizesDestaRodada = new Set()
function matarDaRaiz(raiz) {
  for (const nome of readdirSync('/proc')) {
    if (!/^\d+$/.test(nome) || Number(nome) === process.pid) continue
    try {
      if (readFileSync(`/proc/${nome}/cmdline`, 'utf8').includes(`${raiz}/`))
        process.kill(Number(nome), 'SIGKILL')
    } catch {
      // saiu no meio, ou não é nosso
    }
  }
}
const matarTodasAsDestaRodada = () => {
  for (const r of raizesDestaRodada) matarDaRaiz(r)
}
// Cobre o fim normal, uma exceção que escapa e o SIGINT/SIGTERM (o `exit` não roda num sinal sem tratador).
process.on('exit', matarTodasAsDestaRodada)
for (const sinal of ['SIGINT', 'SIGTERM'])
  process.on(sinal, () => {
    matarTodasAsDestaRodada()
    process.exit(130)
  })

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
await caso(
  'diário da VPS: a reconciliação não remove nem envia diario.jsonl e resumo-do-plano.json da raiz (outro arquivo só da VPS segue removido; subpasta não é protegida); o incremental não os envia',
  () => {
    igual(ARQUIVOS_DA_VPS, ['diario.jsonl', 'resumo-do-plano.json'])
    igual(
      diffReconciliar(
        { 'a.txt': '1:1' },
        {
          'a.txt': '1:1',
          'diario.jsonl': '9:9',
          'resumo-do-plano.json': '9:9',
          'lixo.txt': '1:1',
          'observacoes/diario.jsonl': '1:1'
        }
      ),
      { enviar: [], remover: ['lixo.txt', 'observacoes/diario.jsonl'] }
    )
    // mesmo que a instância tenha uma cópia (velha), ela nunca sobe
    const inst = {
      'a.txt': '1:1',
      'diario.jsonl': '5:5',
      'resumo-do-plano.json': '5:5',
      'observacoes/diario.jsonl': '5:5'
    }
    igual(diffReconciliar(inst, { 'diario.jsonl': '9:9' }), {
      enviar: ['a.txt', 'observacoes/diario.jsonl'],
      remover: []
    })
    igual(diffIncremental(inst, {}), { enviar: ['a.txt', 'observacoes/diario.jsonl'] })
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
jl({ event: 'inicio', semente, outra: pedido.outra ? existsSync(HOME + '/atividades/' + pedido.outra) : null, foraDoGit: existsSync(HOME + '/projetos/laboratorio/fora-do-git.txt'), metodologia: existsSync(HOME + '/metodologia.md'), tokenModo: (statSync(tok).mode & 0o777).toString(8), tokenTam: statSync(tok).size, vermelhos: existsSync(HOME + '/atividades/.vermelhos-aceitos.json'), spec: existsSync(HOME + '/atividades/' + slug + '/SPEC.md') })
if (pedido.ponto) {
  const arqP = HOME + '/atividades/.ambiente-do-projeto.json'
  const o = existsSync(arqP) ? JSON.parse(readFileSync(arqP, 'utf8')) : {}
  o['laboratorio/' + slug] = { slug }
  o.outro = 'intruso-' + slug
  writeFileSync(arqP, JSON.stringify(o))
}
const resp = S + '/' + chave + '.resposta.json'
const perg = S + '/' + chave + '.pergunta.json'
rmSync(resp, { force: true })
writeFileSync(perg, JSON.stringify({ id: pedido.cartao ?? 'p1', tipo: 'gate' }))
jl({ event: 'pergunta', id: pedido.cartao ?? 'p1' })
while (!existsSync(resp)) await esperar(30)
let r
for (;;) { try { r = JSON.parse(readFileSync(resp, 'utf8')); break } catch { await esperar(30) } }
rmSync(resp, { force: true }); rmSync(perg, { force: true })
jl({ event: 'resposta', texto: r.texto })
if (pedido.ia) {
  const r2 = HOME + '/projetos/laboratorio'
  mkdirSync(r2 + '/.IA', { recursive: true })
  mkdirSync(r2 + '/docs/.IA', { recursive: true })
  appendFileSync(r2 + '/.IA/leve.md', 'mexida por ' + slug + '\\n')
  writeFileSync(r2 + '/.IA/novo-' + slug + '.md', 'novo\\n')
  writeFileSync(r2 + '/docs/.IA/local2-' + slug + '.md', 'local2\\n')
  appendFileSync(r2 + '/docs/.IA/rastreado.md', 'mexido no git\\n')
}
const pa = HOME + '/atividades/' + slug
mkdirSync(pa + '/fases', { recursive: true })
writeFileSync(pa + '/atividade.json', JSON.stringify({ apelido: 'laboratorio', slug, estado: 'executando' }))
writeFileSync(pa + '/fases/1.json', '{"ok":true}')
jl({ event: 'trabalho' })
await esperar(250)
const repo = HOME + '/projetos/laboratorio'
execFileSync('git', ['-C', repo, 'checkout', '-q', '-b', pedido.branch ?? 'mikoshi/teste'])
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
function montarMundo({ comToken = true, sub = null, comIA = false } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), 'mk-executor-'))
  raizesDestaRodada.add(raiz)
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
  if (comIA) {
    mkdirSync(join(repo, 'docs', '.IA'), { recursive: true })
    writeFileSync(join(repo, 'docs', '.IA', 'rastreado.md'), 'rastreado\n')
  }
  git('add', '.')
  git('commit', '-q', '-m', 'inicio')
  writeFileSync(join(repo, 'fora-do-git.txt'), 'arquivo fora do git\n')
  if (comIA) {
    // a base de conhecimento FORA do git: a pasta .IA na raiz e a parte local de docs/.IA
    mkdirSync(join(repo, '.IA'), { recursive: true })
    writeFileSync(join(repo, '.IA', 'leve.md'), 'leve original\n')
    writeFileSync(join(repo, 'docs', '.IA', 'local.md'), 'local original\n')
  }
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
  const lento = {}
  const gancho = {}
  const falhar = new Set()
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
      const registro = {
        lado: 'vps',
        op,
        args,
        // o tamanho da linha de comando (um argumento do Linux tem teto de 131 072 bytes): um caso confere que nada encosta nele
        tam: cmd.length,
        ini: Date.now(),
        ...(op === 'sh' ? { cmd } : {})
      }
      ops.push(registro)
      // `lento.remotoA`: o git remoto do repositório A demora (uma ação lenta de uma sessão)
      const atraso = op === 'git-remoto' && args?.repo?.endsWith('/A') ? (lento.remotoA ?? 0) : 0
      const p = sh(atraso ? `sleep ${atraso / 1000}; ${cmd}` : cmd, m.vpsReal)
      p.on('close', () => (registro.fim = Date.now()))
      return p
    }
  }
  const casa = (nome) => join(m.instBase, nome)
  const instancia = {
    spawnarNa(nome, cmd) {
      const { op, args } = opDe(cmd)
      ops.push({ lado: 'inst', op, args, nome, tam: cmd.length })
      if (!instancias.get(nome)?.rodando)
        return sh('echo "instância parada" >&2; exit 1', m.instBase)
      if (op === 'retrato' && falhar.has(nome))
        return sh('echo "defeito de mentira" >&2; exit 1', m.instBase)
      // `lento`: o retrato desta instância demora (uma transferência lenta): prova que as outras sessões não esperam
      if (op === 'retrato' && lento[nome])
        return sh(`sleep ${lento[nome] / 1000}; ${cmd}`, casa(nome))
      return sh(cmd, casa(nome))
    },
    async incus(args) {
      ops.push({ lado: 'incus', op: args[0], args })
      const nome = args[0] === 'copy' ? args[2] : args[0] === 'delete' ? args.at(-1) : args[1]
      const ok = (saida = '') => ({ codigo: 0, saida: Buffer.from(saida), erro: '' })
      if (args[0] === 'copy') {
        mkdirSync(casa(nome), { recursive: true })
        instancias.set(nome, { rodando: false })
        gancho.plantar?.(casa(nome)) // o que a "imagem" já traz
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
  return { vps, instancia, ops, instancias, procs, casa, lento, falhar, gancho }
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

function novoExecutor(m, d, relogio, { ganchos = {}, logs = [], cfg = {} } = {}) {
  return new Executor({
    config: config(m, cfg),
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
      matarDaRaiz(m.raiz)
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
  matarDaRaiz(ctx.m.raiz)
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
    matarDaRaiz(m2.raiz)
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
      igual([b.nome, b.versao, b.ativas], ['notebook', 2, 0])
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
  raizesDestaRodada.add(raiz)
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
      {
        matarDaRaiz(w.raiz)
        rmSync(w.raiz, { recursive: true, force: true })
      }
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
    {
      matarDaRaiz(w.raiz)
      rmSync(w.raiz, { recursive: true, force: true })
    }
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
        {
          matarDaRaiz(w.raiz)
          rmSync(w.raiz, { recursive: true, force: true })
        }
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

// =====================================================================================================================
// 4. MARCO 2: várias atividades do MESMO projeto ao mesmo tempo, cada uma na sua instância
// =====================================================================================================================
const SLUG_A = 'lab-a-2026-12-18-primeira'
const SLUG_B = `lab-b-${'x'.repeat(154)}` // 160 caracteres: o limite do slug
const chaveAt = (slug) => `at-${slug}`
const nomeAt = (slug) => nomeDaInstancia({ apelido: 'laboratorio', slug })
const cartaoDe = (slug) => `c-${slug.slice(0, 12)}`
const ramoDe = (slug) => `mikoshi/${slug.slice(0, 12)}`
const idDe = (slug) => `f-${slug.slice(0, 8)}`
const sha1 = (x) => createHash('sha1').update(x).digest('hex')

await caso(
  'marco 2 núcleo: nome da instância (slug de 160 cabe em 63; sem slug é o de antes)',
  () => {
    igual(nomeDaInstancia({ apelido: 'laboratorio' }), 'mk-at-laboratorio')
    igual(nomeDaInstancia({ apelido: 'laboratorio', slug: null }), 'mk-at-laboratorio')
    const a = nomeAt(SLUG_A)
    assert.match(a, /^mk-at-laboratorio-[0-9a-f]{8}$/)
    igual(a.slice(-8), sha1(SLUG_A).slice(0, 8), 'os 8 primeiros hex do sha1 do slug')
    igual(a, nomeAt(SLUG_A))
    assert.notEqual(a, nomeAt(SLUG_B))
    igual(SLUG_B.length, 160)
    assert.ok(nomeAt(SLUG_B).length <= 63)
    assert.ok(nomeDaInstancia({ apelido: 'a'.repeat(41), slug: SLUG_B }).length <= 63)
  }
)

await caso('marco 2 núcleo: o pedido só vale se chave, apelido e slug batem com a regra', () => {
  const ped = (extra = {}) => ({
    id: 'x',
    apelido: 'laboratorio',
    chave: 'at-abc',
    slug: 'abc',
    ...extra
  })
  igual(validarPedido(ped(), 'at-abc'), {
    ok: true,
    chaveVps: 'at-abc',
    chaveLocal: 'arq-laboratorio',
    slug: 'abc'
  })
  igual(
    validarPedido({ id: 'x', apelido: 'laboratorio', chave: 'arq-laboratorio' }, 'arq-laboratorio'),
    {
      ok: true,
      chaveVps: 'arq-laboratorio',
      chaveLocal: 'arq-laboratorio',
      slug: null
    }
  )
  assert.ok(validarPedido(ped({ slug: SLUG_B, chave: chaveAt(SLUG_B) }), chaveAt(SLUG_B)).ok)
  const ruins = [
    ['chave arq com slug', ped({ chave: 'arq-laboratorio' })],
    ['chave de outra atividade', ped({ chave: 'at-outra' })],
    ['chave at sem slug', ped({ slug: undefined })],
    ['slug maiúsculo', ped({ slug: 'ABC', chave: 'at-ABC' })],
    ['slug de 161', ped({ slug: 'x'.repeat(161), chave: `at-${'x'.repeat(161)}` })],
    ['slug começa com hífen', ped({ slug: '-abc', chave: 'at--abc' })],
    ['slug com barra', ped({ slug: 'a/b', chave: 'at-a/b' })],
    ['slug que não é texto', ped({ slug: 7, chave: 'at-7' })],
    ['apelido maiúsculo', ped({ apelido: 'Lab' })],
    ['apelido de 42', ped({ apelido: 'a'.repeat(42) })]
  ]
  for (const [nome, p] of ruins) {
    const r = validarPedido(p, p.chave)
    assert.ok(!r.ok && typeof r.erro === 'string' && r.erro, nome)
  }
  assert.ok(!validarPedido(ped(), 'at-outro-arquivo').ok, 'o arquivo da fila diz outra chave')
})

await caso('marco 2 núcleo: teto por projeto e total; só criando e ativa contam', () => {
  const teto = { porProjeto: 2, total: 3 }
  const sess = (...l) => Object.fromEntries(l.map(([c, ap, fase]) => [c, { apelido: ap, fase }]))
  igual(decidirTeto({ sessoes: sess(), apelido: 'lab', teto }).ok, true)
  igual(decidirTeto({ sessoes: sess(['a', 'lab', 'ativa']), apelido: 'lab', teto }).ok, true)
  const cheio = decidirTeto({
    sessoes: sess(['a', 'lab', 'ativa'], ['b', 'lab', 'criando']),
    apelido: 'lab',
    teto
  })
  assert.ok(!cheio.ok && /projeto lab/.test(cheio.motivo), cheio.motivo)
  const total = decidirTeto({
    sessoes: sess(['a', 'lab', 'ativa'], ['b', 'lab', 'ativa'], ['c', 'outro', 'ativa']),
    apelido: 'novo',
    teto
  })
  assert.ok(!total.ok && /neste executor/.test(total.motivo), total.motivo)
  // encerrada e perdida não contam
  igual(
    decidirTeto({
      sessoes: sess(['a', 'lab', 'encerrada'], ['b', 'lab', 'perdida'], ['c', 'lab', 'ativa']),
      apelido: 'lab',
      teto
    }).ok,
    true
  )
})

await caso('marco 2 núcleo: batimento v2 e sinal de vida com slug', () => {
  const b = montarBatimento({
    nome: 'n',
    agoraIso: 'z',
    ativas: 3,
    bloqueadas: 1,
    teto: { porProjeto: 2, total: 4 },
    porProjeto: { lab: { ativas: 2, bloqueadas: 1 } }
  })
  igual(b, {
    nome: 'n',
    em: 'z',
    versao: 2,
    ativas: 3,
    bloqueadas: 1,
    teto: { porProjeto: 2, total: 4 },
    porProjeto: { lab: { ativas: 2, bloqueadas: 1 } }
  })
  igual(montarBatimento({ nome: 'n', agoraIso: 'z', ativas: 0 }).teto, { porProjeto: 2, total: 4 })
  const v = montarSinalDeVida({
    chave: 'at-a',
    apelido: 'lab',
    slug: 'a',
    instancia: 'i',
    ponteDePe: true,
    agoraIso: 'z',
    pedidoId: 'p',
    executor: 'notebook'
  })
  igual(v.slug, 'a')
  igual(v.executor, 'notebook')
})

// --- o mundo do marco 2 --------------------------------------------------------------------------------------------
const POS_FECHAMENTO = `
import { appendFileSync, existsSync } from 'node:fs'
const dir = new URL('.', import.meta.url).pathname
const falha = existsSync(dir + 'pos-falha')
appendFileSync(dir + 'pos.log', process.argv.slice(2).join(' ') + (falha ? ' FALHOU' : ' OK') + '\\n')
if (falha) {
  console.log(JSON.stringify({ ok: false, erro: 'falha de mentira' }))
  process.exit(1)
}
console.log(JSON.stringify({ ok: true, registradas: ['x'], licoes: 2, recado: false }))
`
const ISCAS_DA_PONTE = [
  'conversas/c.txt',
  'logs/l.txt',
  'a.log',
  'indice.db-wal',
  'backup-1/f',
  'backups/g',
  'vigia.json',
  'uso-do-plano.json',
  'po-das-tasks.json',
  'x.bak-1',
  'y.backup-2',
  'certs/k',
  'vigias/v',
  'integracoes/i',
  'conferencias-de-ficha/c',
  'mesa/m',
  '.entrada/e',
  'worktrees/w',
  'lixeira/l',
  'sessoes-antigas/s',
  'extra-da-config/z'
]

/** Um mundo com uma atividade `at-<slug>` por slug, no mesmo projeto, e a pasta de uma atividade antiga (a do marco 1) como "outra". */
function montarMundoAt({
  slugs = [SLUG_A, SLUG_B],
  comIA = false,
  posFechamento = true,
  ponto = false
} = {}) {
  const m = montarMundo({ comIA })
  for (const slug of slugs) {
    const pasta = join(m.vpsHome, 'atividades', slug)
    mkdirSync(pasta, { recursive: true })
    writeFileSync(
      join(pasta, 'atividade.json'),
      JSON.stringify({ apelido: 'laboratorio', slug, estado: 'recebida' })
    )
    writeFileSync(join(pasta, 'SPEC.md'), 'spec\n')
    writeFileSync(join(m.S, `${chaveAt(slug)}.jsonl`), '{"event":"semente"}\n')
    writeFileSync(
      join(m.S, `${chaveAt(slug)}.pedido.json`),
      JSON.stringify({
        id: `ped-${slug}`,
        slug,
        projeto: { apelido: 'laboratorio' },
        branch: ramoDe(slug),
        cartao: cartaoDe(slug),
        outra: slugs.find((x) => x !== slug) ?? SLUG,
        ia: comIA,
        ponto
      })
    )
  }
  const ponteDir = join(m.vpsHome, 'mikoshi-ponte')
  if (posFechamento) writeFileSync(join(ponteDir, 'pos-fechamento.mjs'), POS_FECHAMENTO)
  for (const f of ISCAS_DA_PONTE) {
    mkdirSync(join(ponteDir, f, '..'), { recursive: true })
    writeFileSync(join(ponteDir, f), 'não pode ir para a instância\n')
  }
  if (ponto)
    writeFileSync(
      join(m.vpsHome, 'atividades', '.ambiente-do-projeto.json'),
      JSON.stringify({ outro: { k: 1 }, 'outro/x': 2, 'laboratorio/antiga': { v: 1 } })
    )
  return m
}

const cfgAt = (m, extra = {}) => ({
  homeInstancia: join(m.instBase, '{instancia}'),
  projetos: {
    laboratorio: {
      snapshot: 'mk-lab/pronta',
      cpu: 2,
      memoria: '1GiB',
      repositorios: ['projetos/laboratorio'],
      excluirDaPonte: ['extra-da-config']
    },
    outro: { snapshot: 'mk-outro/pronta' }
  },
  ...extra
})

function iniciarAt(opcoes = {}, cfgExtra = {}) {
  const m = montarMundoAt(opcoes)
  const d = criarDubles(m)
  const logs = []
  const ctx = { t: Date.parse('2026-12-18T10:00:00Z'), logs, m, d, snaps: {} }
  const ganchos = {
    'antes-de-destruir': async ({ chave, instancia }) => {
      ctx.snaps[chave] = {
        jsonl: readFileSync(join(d.casa(instancia), 'mikoshi-ponte', 'sessoes', `${CHAVE}.jsonl`)),
        avisoNaVps: existsSync(join(m.S, `${chave}.aviso.json`))
      }
    }
  }
  ctx.exe = novoExecutor(m, d, () => ctx.t, { logs, ganchos, cfg: cfgAt(m, cfgExtra) })
  return ctx
}
const pedirAt = (m, slug, id = idDe(slug)) =>
  writeFileSync(
    join(m.fila, `${chaveAt(slug)}.json`),
    JSON.stringify({
      id,
      chave: chaveAt(slug),
      apelido: 'laboratorio',
      slug,
      modelo: 'claude-teste-1',
      sessao: '',
      em: new Date().toISOString(),
      origem: 'web'
    })
  )
const responderAt = (m, slug, texto) => {
  const tmp = join(m.S, `${chaveAt(slug)}.resposta.json.tmp`)
  writeFileSync(tmp, JSON.stringify({ id: cartaoDe(slug), texto, aprovado: true }))
  renameSync(tmp, join(m.S, `${chaveAt(slug)}.resposta.json`))
}
const vpsAt = (m, slug, suf) => join(m.S, `${chaveAt(slug)}.${suf}`)
const eventosAt = (m, slug) =>
  readFileSync(vpsAt(m, slug, 'jsonl'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))
const sessoesDa = (ctx, slug) => join(ctx.d.casa(nomeAt(slug)), 'mikoshi-ponte', 'sessoes')
const sessaoAt = (ctx, slug) => ctx.exe.estado.sessoes[chaveAt(slug)]
const destruida = (ctx, slug) => () => !ctx.d.instancias.has(nomeAt(slug))
const lerJsonVps = (m, ...partes) => JSON.parse(readFileSync(join(m.vpsHome, ...partes), 'utf8'))

await caso(
  'marco 2: duas atividades do MESMO projeto ao mesmo tempo, cada uma na sua instância, cartões cruzados e fechamentos independentes',
  async () => {
    const ctx = iniciarAt({ ponto: true })
    const { m, d } = ctx
    pedirAt(m, SLUG_A)
    pedirAt(m, SLUG_B)
    const [nA, nB] = [nomeAt(SLUG_A), nomeAt(SLUG_B)]
    try {
      await ate(
        ctx,
        () =>
          existsSync(vpsAt(m, SLUG_A, 'pergunta.json')) &&
          existsSync(vpsAt(m, SLUG_B, 'pergunta.json')),
        'os dois cartões'
      )
      // uma instância por atividade, com o nome do contrato
      igual([...d.instancias.keys()].sort(), [nA, nB].sort())
      assert.ok(nA.length <= 63 && nB.length <= 63)
      igual(
        JSON.parse(readFileSync(vpsAt(m, SLUG_A, 'pergunta.json'), 'utf8')).id,
        cartaoDe(SLUG_A)
      )
      igual(
        JSON.parse(readFileSync(vpsAt(m, SLUG_B, 'pergunta.json'), 'utf8')).id,
        cartaoDe(SLUG_B)
      )
      // a tradução: dentro da instância a chave é SEMPRE arq-<apelido>; na VPS, at-<slug>
      for (const slug of [SLUG_A, SLUG_B]) {
        const nomes = readdirSync(sessoesDa(ctx, slug))
        assert.ok(
          nomes.every((n) => n.startsWith(`${CHAVE}.`)),
          nomes.join(',')
        )
        igual(
          JSON.parse(readFileSync(join(sessoesDa(ctx, slug), `${CHAVE}.pedido.json`), 'utf8')).id,
          `ped-${slug}`,
          'o pedido de cada instância é o da sua atividade'
        )
        // só a pasta da atividade desce: nem a do vizinho nem a da atividade antiga
        igual(
          readdirSync(join(d.casa(nomeAt(slug)), 'atividades')).filter((n) => !n.startsWith('.')),
          [slug]
        )
        const inicio = eventosAt(m, slug).find((e) => e.event === 'inicio')
        igual([inicio.semente, inicio.outra], [1, false], 'a semente veio do at-<slug>.jsonl')
      }
      const comChaveInst = d.ops.filter((o) => o.lado === 'inst' && o.args?.chave !== undefined)
      const comChaveVps = d.ops.filter((o) => o.lado === 'vps' && o.args?.chave !== undefined)
      assert.ok(comChaveInst.length > 10 && comChaveVps.length > 10)
      assert.ok(
        comChaveInst.every((o) => o.args.chave === CHAVE),
        'instância só com a chave local'
      )
      assert.ok(
        comChaveVps.every((o) => o.args.chave.startsWith('at-')),
        'VPS só com at-<slug>'
      )
      assert.ok(
        d.ops
          .filter((o) => o.op === 'ciclo')
          .every((o) => o.args.chaves.every((c) => c.chave.startsWith('at-')))
      )
      // o sinal de vida e o batimento v2
      const vA = lerVivas(m, chaveAt(SLUG_A))
      igual(
        [vA.chave, vA.slug, vA.apelido, vA.instancia, vA.ponte, vA.pedidoId, vA.executor],
        [chaveAt(SLUG_A), SLUG_A, 'laboratorio', nA, 'de-pe', idDe(SLUG_A), 'notebook']
      )
      const b = lerBatimento(m)
      igual(b.versao, 2)
      igual(b.teto, { porProjeto: 2, total: 4 })
      igual([b.ativas, b.bloqueadas], [2, 0])
      igual(b.porProjeto, { laboratorio: { ativas: 2, bloqueadas: 0 } })
      igual(
        readdirSync(m.fila).filter((n) => n.endsWith('.json')),
        []
      )
      // as exclusões seguras da cópia da ponte valem sem configuração (e a configuração só acrescenta); sem expansão do shell
      igual(readdirSync(join(d.casa(nA), 'mikoshi-ponte')).sort(), [
        'ponte-falsa.mjs',
        'pos-fechamento.mjs',
        'sessoes'
      ])
      const tarPonte = d.ops.find(
        (o) => o.cmd?.includes('mikoshi-ponte" ') && o.cmd.includes('--exclude')
      )
      for (const p of [...EXCLUIR_DA_PONTE, 'extra-da-config'])
        assert.ok(tarPonte.cmd.includes(`--exclude='./${p}'`), `padrão ${p} entre aspas`)
      igual(EXCLUIR_DA_PONTE.length, 21)
      // o lançador exporta quem o lançou
      const lanc = readFileSync(join(d.casa(nA), 'lancar-ponte.sh'), 'utf8')
      assert.ok(
        lanc.includes("MIKOSHI_EXECUTOR='notebook'") && lanc.includes('export MIKOSHI_EXECUTOR')
      )
      execFileSync('sh', ['-n', join(d.casa(nA), 'lancar-ponte.sh')])

      // os outros arquivos de controle, só para a atividade B (chaves traduzidas, um a um)
      writeFileSync(vpsAt(m, SLUG_B, 'recado.json'), '{"texto":"para B"}')
      writeFileSync(vpsAt(m, SLUG_B, 'interromper'), '')
      writeFileSync(vpsAt(m, SLUG_B, 'repositorios.json'), '[]')
      await ate(
        ctx,
        () =>
          ['recado.json', 'interromper', 'repositorios.json'].every((s) =>
            existsSync(join(sessoesDa(ctx, SLUG_B), `${CHAVE}.${s}`))
          ),
        'os arquivos de controle em B'
      )
      assert.ok(!existsSync(join(sessoesDa(ctx, SLUG_A), `${CHAVE}.recado.json`)))
      assert.ok(
        !readdirSync(sessoesDa(ctx, SLUG_A)).some((n) => /recado|interromper|repositorios/.test(n))
      )

      // A responde; B continua esperando. A resposta de A nunca chega a B.
      responderAt(m, SLUG_A, 'ok A')
      await ate(ctx, destruida(ctx, SLUG_A), 'A destruída')
      assert.ok(d.instancias.has(nB), 'B continua de pé')
      assert.ok(existsSync(vpsAt(m, SLUG_B, 'pergunta.json')))
      assert.ok(!eventosAt(m, SLUG_B).some((e) => e.event === 'resposta'))
      assert.ok(
        !readFileSync(join(sessoesDa(ctx, SLUG_B), `${CHAVE}.jsonl`), 'utf8').includes('resposta')
      )
      const evA = eventosAt(m, SLUG_A)
      igual(evA.find((e) => e.event === 'resposta').texto, 'ok A')
      assert.ok(
        ctx.snaps[chaveAt(SLUG_A)].avisoNaVps,
        'o aviso de A chegou à VPS antes da destruição'
      )
      // o fechamento de A: backlog, atividade removida, código, limpeza dos controles (o .jsonl fica)
      assert.ok(existsSync(join(m.vpsHome, 'backlog', SLUG_A, 'fases', '1.json')))
      igual(readFileSync(join(m.vpsHome, 'backlog', SLUG_A, 'sessao.jsonl'), 'utf8'), 'cauda\n')
      assert.ok(!existsSync(join(m.vpsHome, 'atividades', SLUG_A)))
      assert.ok(existsSync(join(m.vpsHome, 'atividades', SLUG_B)), 'a pasta de B não foi tocada')
      igual(
        m.git('rev-parse', `refs/heads/${ramoDe(SLUG_A)}`),
        evA.find((e) => e.event === 'commit').sha
      )
      assert.ok(!m.git('branch', '--list', ramoDe(SLUG_B)), 'a branch de B ainda não existe')
      for (const suf of [
        'pedido.json',
        'resposta.json',
        'recado.json',
        'pergunta.json',
        'aviso.json',
        'repositorios.json',
        'interromper',
        'jsonl.visto',
        'err',
        'jsonl.elo',
        'err.elo'
      ])
        assert.ok(!existsSync(vpsAt(m, SLUG_A, suf)), `at-A.${suf} foi limpo`)
      assert.ok(
        Buffer.compare(
          readFileSync(vpsAt(m, SLUG_A, 'jsonl')),
          ctx.snaps[chaveAt(SLUG_A)].jsonl
        ) === 0,
        'o .jsonl FICA, idêntico'
      )
      assert.ok(
        existsSync(vpsAt(m, SLUG_B, 'pedido.json')) && existsSync(vpsAt(m, SLUG_B, 'jsonl.elo'))
      )
      igual(lerVivas(m, chaveAt(SLUG_A)), null)
      assert.ok(lerVivas(m, chaveAt(SLUG_B)))
      igual(lerBatimento(m).porProjeto, { laboratorio: { ativas: 1, bloqueadas: 0 } })
      igual(sessaoAt(ctx, SLUG_A).fase, 'encerrada')

      responderAt(m, SLUG_B, 'ok B')
      await ate(ctx, destruida(ctx, SLUG_B), 'B destruída')
      igual(eventosAt(m, SLUG_B).find((e) => e.event === 'resposta').texto, 'ok B')
      igual(evA.filter((e) => e.event === 'resposta').length, 1)
      igual(
        m.git('rev-parse', `refs/heads/${ramoDe(SLUG_B)}`),
        eventosAt(m, SLUG_B).find((e) => e.event === 'commit').sha
      )
      assert.ok(
        !existsSync(vpsAt(m, SLUG_B, 'pedido.json')) && existsSync(vpsAt(m, SLUG_B, 'jsonl'))
      )
      igual(readdirSync(join(m.vpsHome, 'backlog')).sort(), [SLUG_A, SLUG_B].sort())
      // o pós-fechamento rodou UMA vez por atividade, com a raiz certa
      const pos = readFileSync(join(m.vpsHome, 'mikoshi-ponte', 'pos.log'), 'utf8')
        .trim()
        .split('\n')
      igual(
        pos.sort(),
        [`${SLUG_A} --home ${m.vpsReal} OK`, `${SLUG_B} --home ${m.vpsReal} OK`].sort()
      )
      // os arquivos-ponto: cada instância mesclou as chaves do apelido sem apagar as da outra nem as de outro projeto
      igual(lerJsonVps(m, 'atividades', '.ambiente-do-projeto.json'), {
        outro: { k: 1 },
        'outro/x': 2,
        'laboratorio/antiga': { v: 1 },
        [`laboratorio/${SLUG_A}`]: { slug: SLUG_A },
        [`laboratorio/${SLUG_B}`]: { slug: SLUG_B }
      })
      igual(lerBatimento(m).ativas, 0)
      // o estado em disco e os segredos
      const est = JSON.parse(readFileSync(join(m.estado, 'estado.json'), 'utf8'))
      igual(
        [est.sessoes[chaveAt(SLUG_A)].fase, est.sessoes[chaveAt(SLUG_B)].fase],
        ['encerrada', 'encerrada']
      )
      assert.ok(!ctx.logs.join('\n').includes(TOKEN) && !JSON.stringify(d.ops).includes(TOKEN))
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'marco 2: a chave só se traduz por vpsS e instS; chave da VPS dentro da instância falha',
  async () => {
    const m = montarMundo()
    const d = criarDubles(m)
    const exe = novoExecutor(m, d, () => Date.now())
    try {
      const s = {
        chave: 'at-abc',
        chaveVps: 'at-abc',
        chaveLocal: 'arq-laboratorio',
        instancia: 'mk-at-x'
      }
      await assert.rejects(
        exe.instOp('mk-at-x', 'retrato', { chave: 'at-abc', repos: [] }),
        /chave da VPS/
      )
      assert.throws(() => exe.vpsS(s, 'ler', { chave: 'at-abc', ids: [] }), /a chave vem da sessão/)
      assert.throws(() => exe.instS(s, 'ler', { chave: 'arq-laboratorio', ids: [] }), /a chave vem/)
      // estado do marco 1 (sem os campos novos): a mesma chave dos dois lados
      const velha = {
        chave: 'arq-laboratorio',
        instancia: 'mk-at-laboratorio',
        apelido: 'laboratorio'
      }
      igual(exe.chaveVps(velha), 'arq-laboratorio')
      igual(exe.chaveLocal(velha), 'arq-laboratorio')
      igual(
        exe.comandoDe('tmux has-session -t {sessaoTmux}', s),
        'tmux has-session -t mikoshi-arq-laboratorio',
        'o tmux vive dentro da instância: chave local'
      )
    } finally {
      await limpar({ m, d })
    }
  }
)

await caso(
  'marco 2: pedido com chave que não bate, slug fora do padrão ou pasta inexistente vai para fila/falhas e nada é criado',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A] })
    const { m, d } = ctx
    const base = { id: 'i1', apelido: 'laboratorio', modelo: 'm', sessao: '', origem: 'web' }
    const grava = (arquivo, corpo) =>
      writeFileSync(
        join(m.fila, `${arquivo}.json`),
        JSON.stringify({ ...base, em: new Date().toISOString(), ...corpo })
      )
    const longo = 'x'.repeat(161)
    const casos = {
      [chaveAt(SLUG_A)]: { chave: 'at-outra-coisa', slug: SLUG_A }, // a chave diz outra atividade
      'at-Maiusc': { chave: 'at-Maiusc', slug: 'Maiusc' },
      'arq-laboratorio': { chave: 'arq-laboratorio', slug: SLUG_A }, // chave de sessão com slug de atividade
      [`at-${longo}`]: { chave: `at-${longo}`, slug: longo },
      'at-sem-pasta': { chave: 'at-sem-pasta', slug: 'sem-pasta' }
    }
    for (const [arq, c] of Object.entries(casos)) grava(arq, c)
    try {
      await ctx.exe.ciclo()
      for (const arq of Object.keys(casos)) {
        assert.ok(!existsSync(join(m.fila, `${arq}.json`)), `${arq} saiu da fila`)
        assert.ok(existsSync(join(m.fila, 'falhas', `${arq}.json`)), `${arq} em falhas`)
      }
      const erro = (arq) =>
        JSON.parse(readFileSync(join(m.fila, 'falhas', `${arq}.json`), 'utf8')).erro
      assert.match(erro(chaveAt(SLUG_A)), /não bate/)
      assert.match(erro('at-Maiusc'), /slug fora do padrão/)
      assert.match(erro('arq-laboratorio'), /não bate/)
      assert.match(erro(`at-${longo}`), /slug fora do padrão/)
      assert.match(erro('at-sem-pasta'), /não existe na VPS/)
      igual(d.instancias.size, 0)
      igual(Object.keys(ctx.exe.estado.sessoes), [])
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'marco 2: teto por projeto e total recusa pedido NOVO com mensagem clara; relançamento de chave registrada não conta',
  async () => {
    const registrar = (ctx, lancadas) => {
      // O lançamento de mentira só registra a sessão (síncrono, como o de verdade antes da primeira espera): prova o vão do teto.
      ctx.exe.lancar = async (req, cfgP, nome, acao, v) => {
        lancadas.push([v.chaveVps, acao])
        if (acao === 'criar-e-lancar')
          ctx.exe.estado.sessoes[v.chaveVps] = {
            chave: v.chaveVps,
            chaveVps: v.chaveVps,
            chaveLocal: v.chaveLocal,
            slug: v.slug,
            apelido: req.apelido,
            instancia: nome,
            fase: 'ativa',
            pedidoId: req.id,
            instRodando: true,
            ponteDePe: true,
            slugs: [],
            pastas: {},
            guardado: {},
            jsonl: { offset: null },
            err: { offset: null },
            refs: {},
            backlog: {},
            backlogInicial: []
          }
        await ctx.exe.vpsOp('fila-apagar', { chave: v.chaveVps, id: req.id })
      }
    }
    const folha = (m, apelido, slug) => {
      mkdirSync(join(m.vpsHome, 'atividades', slug), { recursive: true })
      writeFileSync(
        join(m.vpsHome, 'atividades', slug, 'atividade.json'),
        JSON.stringify({ apelido, slug, estado: 'recebida' })
      )
    }
    const pedir = (m, apelido, slug, id) =>
      writeFileSync(
        join(m.fila, `${chaveAt(slug)}.json`),
        JSON.stringify({
          id,
          chave: chaveAt(slug),
          apelido,
          slug,
          modelo: 'm',
          sessao: '',
          em: new Date().toISOString(),
          origem: 'web'
        })
      )
    const falhasDe = (m) =>
      existsSync(join(m.fila, 'falhas')) ? readdirSync(join(m.fila, 'falhas')) : []

    // por projeto: 2 cabem, a terceira (pedida junto) é recusada
    {
      const ctx = iniciarAt({ slugs: ['t-a', 't-b', 't-c'] }, { teto: { porProjeto: 2, total: 9 } })
      const lancadas = []
      registrar(ctx, lancadas)
      for (const [i, sl] of ['t-a', 't-b', 't-c'].entries()) pedirAt(ctx.m, sl, `i${i}`)
      try {
        await ctx.exe.ciclo()
        igual(Object.keys(ctx.exe.estado.sessoes).length, 2)
        igual(falhasDe(ctx.m).length, 1)
        const f = JSON.parse(readFileSync(join(ctx.m.fila, 'falhas', falhasDe(ctx.m)[0]), 'utf8'))
        assert.match(f.erro, /teto de 2 atividade\(s\) simultânea\(s\) no projeto laboratorio/)
        // relançamento de chave JÁ registrada, no teto: não é recusado (a instância existe e a ponte caiu)
        const existente = Object.keys(ctx.exe.estado.sessoes)[0]
        const nome = ctx.exe.estado.sessoes[existente].instancia
        ctx.d.instancias.set(nome, { rodando: true })
        mkdirSync(ctx.d.casa(nome), { recursive: true })
        writeFileSync(join(ctx.d.casa(nome), '.ponte.pid'), '999999') // pid que não existe: ponte parada
        const slug = existente.slice(3)
        pedirAt(ctx.m, slug, 'relancar')
        await ctx.exe.ciclo()
        assert.deepEqual(lancadas.at(-1), [existente, 'lancar'])
        igual(falhasDe(ctx.m).length, 1, 'nenhuma falha nova')
        // a encerrada libera a vaga
        ctx.exe.estado.sessoes[existente].fase = 'encerrada'
        const recusada = falhasDe(ctx.m)[0].slice(3, -5)
        rmSync(join(ctx.m.fila, 'falhas'), { recursive: true, force: true })
        pedirAt(ctx.m, recusada, 'de-novo')
        await ctx.exe.ciclo()
        assert.deepEqual(lancadas.at(-1), [chaveAt(recusada), 'criar-e-lancar'])
      } finally {
        await limpar(ctx)
      }
    }
    // total: dois projetos, teto total 2
    {
      const ctx = iniciarAt({ slugs: ['t-a', 't-b'] }, { teto: { porProjeto: 5, total: 2 } })
      const lancadas = []
      registrar(ctx, lancadas)
      folha(ctx.m, 'outro', 'o-a')
      pedirAt(ctx.m, 't-a', 'i0')
      pedirAt(ctx.m, 't-b', 'i1')
      pedir(ctx.m, 'outro', 'o-a', 'i2')
      try {
        await ctx.exe.ciclo()
        igual(Object.keys(ctx.exe.estado.sessoes).length, 2)
        igual(falhasDe(ctx.m).length, 1)
        const f = JSON.parse(readFileSync(join(ctx.m.fila, 'falhas', falhasDe(ctx.m)[0]), 'utf8'))
        assert.match(f.erro, /teto de 2 atividade\(s\) simultânea\(s\) neste executor/)
      } finally {
        await limpar(ctx)
      }
    }
  }
)

await caso(
  'marco 2: pasta NOVA da instância sobe uma vez e quando muda, nunca é reconciliada com remoção nem reenviada por faltar na VPS; a própria pasta segue reconciliada',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A] })
    const { m, d } = ctx
    const nA = nomeAt(SLUG_A)
    pedirAt(m, SLUG_A)
    try {
      await ate(ctx, () => existsSync(vpsAt(m, SLUG_A, 'pergunta.json')), 'o cartão')
      const sub = join(d.casa(nA), 'atividades', 'sub-x')
      mkdirSync(sub, { recursive: true })
      writeFileSync(
        join(sub, 'atividade.json'),
        JSON.stringify({ apelido: 'laboratorio', slug: 'sub-x' })
      )
      writeFileSync(join(sub, 'a.txt'), 'um\n')
      const naVps = join(m.vpsHome, 'atividades', 'sub-x')
      await ate(ctx, () => existsSync(join(naVps, 'a.txt')), 'a sub-atividade subir')
      // alguém a cancelou lá: some da VPS e NÃO volta por mais que passem ciclos e reconciliações (60 s)
      rmSync(naVps, { recursive: true, force: true })
      for (let i = 0; i < 4; i++) {
        ctx.t += 90_000
        await ctx.exe.ciclo()
      }
      assert.ok(!existsSync(naVps), 'não foi reenviada só por faltar na VPS')
      // mudou na instância: sobe de novo
      writeFileSync(join(sub, 'a.txt'), 'dois, mais comprido\n')
      await ate(ctx, () => existsSync(join(naVps, 'a.txt')), 'a mudança subir')
      igual(readFileSync(join(naVps, 'a.txt'), 'utf8'), 'dois, mais comprido\n')
      // arquivo que a VPS ganhou na pasta nova não é removido pela instância (nunca reconciliada)
      writeFileSync(join(naVps, 'so-da-vps.txt'), 'x')
      for (let i = 0; i < 3; i++) {
        ctx.t += 90_000
        await ctx.exe.ciclo()
      }
      assert.ok(existsSync(join(naVps, 'so-da-vps.txt')))
      // a pasta da PRÓPRIA atividade continua reconciliada com remoção
      const propria = join(m.vpsHome, 'atividades', SLUG_A)
      writeFileSync(join(propria, 'lixo-da-vps.txt'), 'x')
      ctx.t += 90_000
      await ate(
        ctx,
        () => !existsSync(join(propria, 'lixo-da-vps.txt')),
        'a reconciliação da própria pasta'
      )
    } finally {
      await limpar(ctx)
    }
  }
)

// O diário e o resumo do plano nascem na VPS (a web os grava): nem a reconciliação nem a troca do backlog podem apagá-los.
await caso(
  'diário da VPS: atividade viva, passam as reconciliações e diario.jsonl/resumo-do-plano.json continuam iguais na VPS (lixo da VPS é removido)',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A] })
    const { m } = ctx
    pedirAt(m, SLUG_A)
    try {
      await ate(ctx, () => existsSync(vpsAt(m, SLUG_A, 'pergunta.json')), 'o cartão')
      const propria = join(m.vpsHome, 'atividades', SLUG_A)
      writeFileSync(join(propria, 'diario.jsonl'), '{"id":1}\n{"id":2}\n')
      writeFileSync(join(propria, 'resumo-do-plano.json'), '{"fases":3}')
      writeFileSync(join(propria, 'lixo-da-vps.txt'), 'x')
      for (let i = 0; i < 4; i++) {
        ctx.t += 90_000
        await ctx.exe.ciclo()
      }
      assert.ok(!existsSync(join(propria, 'lixo-da-vps.txt')), 'a reconciliação rodou')
      igual(readFileSync(join(propria, 'diario.jsonl'), 'utf8'), '{"id":1}\n{"id":2}\n')
      igual(readFileSync(join(propria, 'resumo-do-plano.json'), 'utf8'), '{"fases":3}')
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'diário da VPS: o fechamento leva o diário para o backlog, a segunda troca do backlog mantém as linhas que a web acrescentou, e diario.jsonl velho da instância nunca sobrescreve o da VPS',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A] })
    const { m, d } = ctx
    const nA = nomeAt(SLUG_A)
    pedirAt(m, SLUG_A)
    try {
      await ate(ctx, () => existsSync(vpsAt(m, SLUG_A, 'pergunta.json')), 'o cartão')
      const propria = join(m.vpsHome, 'atividades', SLUG_A)
      writeFileSync(join(propria, 'diario.jsonl'), '{"id":1}\n{"id":2}\n')
      writeFileSync(join(propria, 'resumo-do-plano.json'), '{"fases":3}')
      // uma cópia VELHA dentro da instância (nunca deveria existir, mas se existir não pode ganhar)
      const naInst = join(d.casa(nA), 'atividades', SLUG_A)
      writeFileSync(join(naInst, 'diario.jsonl'), 'VELHO DA INSTANCIA\n')
      for (let i = 0; i < 3; i++) {
        ctx.t += 90_000
        await ctx.exe.ciclo()
      }
      igual(readFileSync(join(propria, 'diario.jsonl'), 'utf8'), '{"id":1}\n{"id":2}\n')
      responderAt(m, SLUG_A, 'ok')
      const bk = join(m.vpsHome, 'backlog', SLUG_A)
      await ate(
        ctx,
        () => existsSync(join(bk, 'fases', '1.json')) && !existsSync(propria),
        'a primeira entrega do backlog'
      )
      // a primeira troca levou o diário e o resumo da atividade da VPS, e a cópia velha da instância (que viajou no tar) perdeu
      igual(readFileSync(join(bk, 'diario.jsonl'), 'utf8'), '{"id":1}\n{"id":2}\n')
      igual(readFileSync(join(bk, 'resumo-do-plano.json'), 'utf8'), '{"fases":3}')
      assert.ok(d.instancias.has(nA), 'a instância ainda existe para forçar a segunda troca')
      // a web (aqui, nós) acrescenta uma linha no backlog da VPS; a instância muda a pasta do backlog: segunda troca
      appendFileSync(join(bk, 'diario.jsonl'), '{"id":3}\n')
      writeFileSync(join(d.casa(nA), 'backlog', SLUG_A, 'JUIZ.md'), 'veredito\n')
      await ate(ctx, () => existsSync(join(bk, 'JUIZ.md')), 'a segunda troca')
      igual(readFileSync(join(bk, 'diario.jsonl'), 'utf8'), '{"id":1}\n{"id":2}\n{"id":3}\n')
      igual(readFileSync(join(bk, 'resumo-do-plano.json'), 'utf8'), '{"fases":3}')
      igual(readFileSync(join(bk, 'JUIZ.md'), 'utf8'), 'veredito\n')
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'diário da VPS: `receber` em modo substituir com nome inválido em `preservar` falha sem deixar .novo-*/.velho-* e com o destino antigo intacto',
  async () => {
    const m = montarMundo()
    const d = criarDubles(m)
    const exe = novoExecutor(m, d, () => Date.now())
    const dest = join(m.vpsHome, 'backlog', 'x-slug')
    mkdirSync(dest, { recursive: true })
    writeFileSync(join(dest, 'atividade.json'), '{"antigo":true}')
    writeFileSync(join(dest, 'diario.jsonl'), 'linha\n')
    for (const ruim of ['../x', 'a/b', '']) {
      let erro = null
      try {
        await exe.vpsOp(
          'receber',
          {
            raiz: 'backlog',
            slug: 'x-slug',
            modo: 'substituir',
            remover: [],
            preservar: ['diario.jsonl', ruim]
          },
          { entrada: Buffer.alloc(1024) }
        )
      } catch (e) {
        erro = e
      }
      assert.ok(erro, `nome ${JSON.stringify(ruim)} recusado`)
      igual(readdirSync(join(m.vpsHome, 'backlog')), ['x-slug'])
      igual(readFileSync(join(dest, 'atividade.json'), 'utf8'), '{"antigo":true}')
      igual(readFileSync(join(dest, 'diario.jsonl'), 'utf8'), 'linha\n')
    }
  }
)

await caso(
  'marco 2: mesclar-ponto troca só as chaves do apelido e preserva as de outro projeto e de outra instância',
  async () => {
    const m = montarMundo()
    const d = criarDubles(m)
    const exe = novoExecutor(m, d, () => Date.now())
    const arq = join(m.vpsHome, 'atividades', '.ambiente-do-projeto.json')
    const lido = () => JSON.parse(readFileSync(arq, 'utf8'))
    const mesclar = (inst, extra = {}) =>
      exe.vpsOp(
        'mesclar-ponto',
        { nome: '.ambiente-do-projeto.json', apelido: 'laboratorio', ...extra },
        {
          entrada:
            inst == null
              ? null
              : Buffer.from(typeof inst === 'string' ? inst : JSON.stringify(inst))
        }
      )
    const h = (v) => sha1(JSON.stringify(v))
    try {
      writeFileSync(
        arq,
        JSON.stringify({
          outro: { k: 1 },
          'outro/x': 2,
          laboratorio: { a: 1 },
          'laboratorio/a': 1,
          'laboratorio/b': 2,
          laboratorio2: 9
        })
      )
      // sem base: as chaves do apelido são trocadas pelas da instância; as de fora (e a "laboratorio2") ficam como estão
      let r = await mesclar({
        'laboratorio/a': 5,
        'laboratorio/novo': 3,
        outro: 'INTRUSO',
        laboratorio2: 'X'
      })
      igual(r.ok, true)
      igual(lido(), {
        outro: { k: 1 },
        'outro/x': 2,
        laboratorio2: 9,
        'laboratorio/a': 5,
        'laboratorio/novo': 3
      })
      igual(r.hash, sha1(readFileSync(arq)))
      // com base (o que a instância sabia ao nascer): o que ela não mexeu não pisa no que outra instância gravou
      writeFileSync(
        arq,
        JSON.stringify({ ...lido(), 'laboratorio/z': 'da outra instância', 'laboratorio/a': 6 })
      )
      r = await mesclar(
        { 'laboratorio/a': 5, 'laboratorio/novo': 3, 'laboratorio/c': 7 },
        { baseDoPonto: { 'laboratorio/a': h(5), 'laboratorio/novo': h(3) } }
      )
      igual(lido()['laboratorio/z'], 'da outra instância')
      igual(lido()['laboratorio/a'], 6, 'a instância não mexeu: vale o da VPS')
      igual(lido()['laboratorio/c'], 7)
      // a instância apagou uma chave que conhecia: sai; a que ela nunca teve fica
      r = await mesclar(
        { 'laboratorio/a': 5 },
        { baseDoPonto: { 'laboratorio/a': h(5), 'laboratorio/novo': h(3) } }
      )
      assert.ok(!('laboratorio/novo' in lido()) && 'laboratorio/z' in lido())
      // dois lados que não são objeto: não mescla, diz por quê, e o arquivo fica como está
      const antes = readFileSync(arq, 'utf8')
      r = await mesclar('[1,2]')
      assert.ok(!r.ok && /instância/.test(r.motivo))
      r = await mesclar('{pela metade')
      assert.ok(!r.ok && /instância/.test(r.motivo))
      igual(readFileSync(arq, 'utf8'), antes)
      writeFileSync(arq, '[]')
      r = await mesclar({ 'laboratorio/a': 1 })
      assert.ok(!r.ok && /VPS/.test(r.motivo) && r.existe === true)
      igual(readFileSync(arq, 'utf8'), '[]')
      // a VPS não tem o arquivo: nasce só com as chaves do apelido; instância sem o arquivo remove as do apelido
      rmSync(arq)
      r = await mesclar({ 'laboratorio/a': 1, outro: 2 })
      igual(lido(), { 'laboratorio/a': 1 })
      await mesclar(null, { ausente: true })
      igual(lido(), {})
      rmSync(arq)
      await mesclar(null, { ausente: true })
      assert.ok(!existsSync(arq), 'nada a criar')
      // oito mesclas ao mesmo tempo (cada uma com a sua chave): nenhuma se perde
      await Promise.all(
        [...Array(8).keys()].map((i) => mesclar({ [`laboratorio/k${i}`]: i }, { baseDoPonto: {} }))
      )
      igual(Object.keys(lido()).sort(), [...Array(8).keys()].map((i) => `laboratorio/k${i}`).sort())
      // com `vps.raiz` configurada o `vpsOp` põe a raiz em `base`: a base por chave tem de seguir valendo (prova 5: a chave da outra instância sumia)
      exe.raizVps = m.vpsHome
      writeFileSync(arq, JSON.stringify({ 'laboratorio/da-outra': 1 }))
      await mesclar({ 'laboratorio/minha': 2 }, { baseDoPonto: {} })
      igual(
        lido(),
        { 'laboratorio/da-outra': 1, 'laboratorio/minha': 2 },
        'com a raiz configurada a chave da outra instância sobrevive'
      )
      await assert.rejects(exe.vpsOp('mesclar-ponto', { nome: 'x.json', apelido: 'laboratorio' }))
    } finally {
      await limpar({ m, d })
    }
  }
)

async function fluxoIA({ conflito }) {
  const ctx = iniciarAt({ slugs: [SLUG_A], comIA: true })
  const { m, d } = ctx
  pedirAt(m, SLUG_A)
  try {
    await ate(ctx, () => existsSync(vpsAt(m, SLUG_A, 'pergunta.json')), 'o cartão')
    const s = sessaoAt(ctx, SLUG_A)
    // o retrato da criação: só o que está FORA do git
    igual(s.ia['projetos/laboratorio'] && Object.keys(s.ia['projetos/laboratorio']).sort(), [
      '.IA/leve.md',
      'docs/.IA/local.md'
    ])
    if (conflito) writeFileSync(join(m.repo, '.IA', 'leve.md'), 'mudou na VPS\n')
    responderAt(m, SLUG_A, 'ok')
    await ate(ctx, destruida(ctx, SLUG_A), 'a instância destruída')
    const ia = (...p) => join(m.repo, ...p)
    const instancia = `leve original\nmexida por ${SLUG_A}\n`
    igual(readFileSync(ia('.IA', `novo-${SLUG_A}.md`), 'utf8'), 'novo\n', 'arquivo novo devolvido')
    igual(readFileSync(ia('docs', '.IA', `local2-${SLUG_A}.md`), 'utf8'), 'local2\n')
    igual(
      readFileSync(ia('docs', '.IA', 'local.md'), 'utf8'),
      'local original\n',
      'o que não mudou não se mexe'
    )
    igual(
      readFileSync(ia('docs', '.IA', 'rastreado.md'), 'utf8'),
      'rastreado\n',
      'o rastreado pelo git volta pela branch, não por aqui'
    )
    const nota = join(m.vpsHome, 'backlog', SLUG_A, 'observacoes', 'ia-em-conflito.md')
    if (!conflito) {
      igual(readFileSync(ia('.IA', 'leve.md'), 'utf8'), instancia, 'arquivo alterado devolvido')
      assert.ok(!existsSync(`${ia('.IA', 'leve.md')}.conflito-${SLUG_A}`) && !existsSync(nota))
    } else {
      igual(
        readFileSync(ia('.IA', 'leve.md'), 'utf8'),
        'mudou na VPS\n',
        'o da VPS NÃO é sobrescrito'
      )
      igual(readFileSync(`${ia('.IA', 'leve.md')}.conflito-${SLUG_A}`, 'utf8'), instancia)
      const linhas = readFileSync(nota, 'utf8').trim().split('\n')
      igual(linhas.length, 1)
      assert.ok(
        linhas[0].includes('projetos/laboratorio/.IA/leve.md') && linhas[0].includes('.conflito-')
      )
      assert.ok(!existsSync(`${ia('.IA', `novo-${SLUG_A}.md`)}.conflito-${SLUG_A}`))
    }
    igual(d.instancias.size, 0, 'a instância caiu mesmo com conflito')
    assert.ok(
      existsSync(join(m.vpsHome, 'backlog', SLUG_A, 'atividade.json')),
      'o backlog continua inteiro'
    )
  } finally {
    await limpar(ctx)
  }
}
await caso('marco 2: a .IA fora do git volta para o clone da VPS antes de a instância cair', () =>
  fluxoIA({ conflito: false })
)
await caso(
  'marco 2: .IA que mudou na VPS no meio-tempo não é sobrescrita: grava .conflito-<slug>, anota e a instância cai mesmo assim',
  () => fluxoIA({ conflito: true })
)

// --- .IA: mescla de três vias no fechamento (duas atividades do mesmo projeto mexendo no mesmo arquivo) -----------------------
const REPO_IA = 'projetos/laboratorio'
const NOTA_CONFLITO = (m, slug) =>
  join(m.vpsHome, 'backlog', slug, 'observacoes', 'ia-em-conflito.md')
const semConflito = (m, slugs) => {
  for (const slug of slugs) {
    assert.ok(!existsSync(NOTA_CONFLITO(m, slug)), `sem pendência de ${slug}`)
    assert.ok(
      !existsSync(join(m.repo, '.IA', `leve.md.conflito-${slug}`)),
      `sem .conflito de ${slug}`
    )
  }
}
const baseDaIA = (ctx, slug) => join(ctx.m.estado, 'ia-base', chaveAt(slug))
// `ia` do pedido devolve a sessão a um .IA/leve.md que a ponte de mentira acrescenta de uma linha por atividade
const pedirDuas = async (ctx, slugs) => {
  for (const slug of slugs) pedirAt(ctx.m, slug)
  await ate(
    ctx,
    () => slugs.every((s) => existsSync(vpsAt(ctx.m, s, 'pergunta.json'))),
    'os cartões'
  )
}
const fecharUma = async (ctx, slug) => {
  responderAt(ctx.m, slug, 'ok')
  await ate(ctx, destruida(ctx, slug), `a instância de ${slug} destruída`)
}

await caso(
  'marco 2: a .IA mexida pelas duas atividades ao mesmo tempo (acréscimo no mesmo ponto) é mesclada: os dois trechos, nenhum conflito, nenhuma pendência',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A, SLUG_B], comIA: true })
    const { m } = ctx
    try {
      await pedirDuas(ctx, [SLUG_A, SLUG_B])
      // a base ficou guardada, por sessão, dentro do estado do executor
      for (const slug of [SLUG_A, SLUG_B]) {
        assert.ok(existsSync(baseDaIA(ctx, slug)), 'pasta de base da sessão')
        igual(sessaoAt(ctx, slug).iaBase, true)
        igual(
          readFileSync(
            join(baseDaIA(ctx, slug), encodeURIComponent(REPO_IA), '.IA', 'leve.md'),
            'utf8'
          ),
          'leve original\n'
        )
      }
      await fecharUma(ctx, SLUG_A)
      igual(
        readFileSync(join(m.repo, '.IA', 'leve.md'), 'utf8'),
        `leve original\nmexida por ${SLUG_A}\n`
      )
      assert.ok(!existsSync(baseDaIA(ctx, SLUG_A)), 'a base da A some com a devolução/destruição')
      assert.ok(existsSync(baseDaIA(ctx, SLUG_B)), 'a da B continua')
      await fecharUma(ctx, SLUG_B)
      igual(
        readFileSync(join(m.repo, '.IA', 'leve.md'), 'utf8'),
        `leve original\nmexida por ${SLUG_A}\nmexida por ${SLUG_B}\n`,
        'os dois trechos, o de quem fechou primeiro antes'
      )
      semConflito(m, [SLUG_A, SLUG_B])
      assert.ok(
        ctx.logs.some((l) => l.includes(`${REPO_IA}/.IA/leve.md: mesclado`)),
        'o log diz mesclado'
      )
      assert.ok(ctx.logs.some((l) => l.includes(`${REPO_IA}/.IA/leve.md: gravado direto`)))
      assert.ok(!existsSync(baseDaIA(ctx, SLUG_B)), 'a base da B some')
      igual(
        readdirSync(join(m.estado, 'ia-base')),
        [],
        'nenhuma base sobra depois das duas destruições'
      )
      igual(
        readdirSync(join(m.repo, '.IA')).filter(
          (n) => n.includes('conflito') || n.includes('.exec-')
        ),
        []
      )
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'marco 2: a VPS mudou em outro lugar do arquivo (linha do meio) e a atividade acrescentou no fim: mescla limpa',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A], comIA: true })
    const { m } = ctx
    writeFileSync(join(m.repo, '.IA', 'leve.md'), 'l1\nl2\nl3\nl4\n')
    pedirAt(m, SLUG_A)
    try {
      await ate(ctx, () => existsSync(vpsAt(m, SLUG_A, 'pergunta.json')), 'o cartão')
      writeFileSync(join(m.repo, '.IA', 'leve.md'), 'l1\nL2 mudada na VPS\nl3\nl4\n')
      await fecharUma(ctx, SLUG_A)
      igual(
        readFileSync(join(m.repo, '.IA', 'leve.md'), 'utf8'),
        `l1\nL2 mudada na VPS\nl3\nl4\nmexida por ${SLUG_A}\n`
      )
      semConflito(m, [SLUG_A])
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'marco 2: a atividade e a VPS mexem na MESMA linha: conflito como antes (.conflito-<slug>, pendência), clone intacto e sem marcadores',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A], comIA: true })
    const { m } = ctx
    writeFileSync(join(m.repo, '.IA', 'leve.md'), 'l1\nl2\nl3\n')
    pedirAt(m, SLUG_A)
    try {
      await ate(ctx, () => existsSync(vpsAt(m, SLUG_A, 'pergunta.json')), 'o cartão')
      // a atividade acrescenta depois de l3; a VPS reescreve a própria l3
      writeFileSync(join(m.repo, '.IA', 'leve.md'), 'l1\nl2\nl3 reescrita na VPS\n')
      await fecharUma(ctx, SLUG_A)
      const vps = readFileSync(join(m.repo, '.IA', 'leve.md'), 'utf8')
      igual(vps, 'l1\nl2\nl3 reescrita na VPS\n', 'o clone não foi tocado')
      assert.ok(!/^(<{7}|={7}|>{7}|\|{7})/m.test(vps), 'sem marcadores de conflito')
      igual(
        readFileSync(join(m.repo, '.IA', `leve.md.conflito-${SLUG_A}`), 'utf8'),
        `l1\nl2\nl3\nmexida por ${SLUG_A}\n`,
        'o .conflito leva o conteúdo da instância'
      )
      assert.match(
        readFileSync(NOTA_CONFLITO(m, SLUG_A), 'utf8'),
        /projetos\/laboratorio\/\.IA\/leve\.md/
      )
      assert.ok(ctx.logs.some((l) => l.includes(`${REPO_IA}/.IA/leve.md: conflito`)))
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'marco 2: arquivo de .IA acima do limite por arquivo não guarda base e cai no comportamento de antes (mudou na VPS = conflito)',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A], comIA: true })
    const { m } = ctx
    const grande = 'x'.repeat(LIMITES.IA_BASE_POR_ARQUIVO) + '\n' // 1 byte acima do limite
    writeFileSync(join(m.repo, '.IA', 'leve.md'), grande)
    pedirAt(m, SLUG_A)
    try {
      await ate(ctx, () => existsSync(vpsAt(m, SLUG_A, 'pergunta.json')), 'o cartão')
      assert.ok(
        !existsSync(join(baseDaIA(ctx, SLUG_A), encodeURIComponent(REPO_IA), '.IA', 'leve.md')),
        'o grande não foi guardado'
      )
      assert.ok(
        existsSync(
          join(baseDaIA(ctx, SLUG_A), encodeURIComponent(REPO_IA), 'docs', '.IA', 'local.md')
        ),
        'o pequeno foi'
      )
      const vpsDepois = 'y\n' + grande
      writeFileSync(join(m.repo, '.IA', 'leve.md'), vpsDepois)
      await fecharUma(ctx, SLUG_A)
      igual(readFileSync(join(m.repo, '.IA', 'leve.md'), 'utf8'), vpsDepois)
      assert.ok(existsSync(join(m.repo, '.IA', `leve.md.conflito-${SLUG_A}`)))
      assert.ok(existsSync(NOTA_CONFLITO(m, SLUG_A)))
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'marco 2: o total de base por sessão tem teto (20 MB): o que passa dele fica sem base e a sessão segue',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A], comIA: true })
    const { m } = ctx
    // 21 arquivos de 1 MB (o limite por arquivo vale, o total não): o 21º já passa de 20 MB
    for (let i = 0; i < 21; i++)
      writeFileSync(
        join(m.repo, 'docs', '.IA', `bloco-${String(i).padStart(2, '0')}.md`),
        'z'.repeat(LIMITES.IA_BASE_POR_ARQUIVO)
      )
    pedirAt(m, SLUG_A)
    try {
      await ate(ctx, () => existsSync(vpsAt(m, SLUG_A, 'pergunta.json')), 'o cartão')
      const dir = join(baseDaIA(ctx, SLUG_A), encodeURIComponent(REPO_IA), 'docs', '.IA')
      const guardados = readdirSync(dir)
      const bytes = guardados.reduce((t, n) => t + statSync(join(dir, n)).size, 0)
      assert.ok(bytes <= LIMITES.IA_BASE_POR_SESSAO, `${bytes} bytes guardados`)
      assert.ok(guardados.length < 21 + 1, 'algum ficou de fora')
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'marco 2: estado de antes desta mudança (sem a pasta de base) devolve a .IA como antes, sem erro; a pasta apagada à mão também',
  async () => {
    for (const modo of ['sem-marca', 'pasta-apagada']) {
      const ctx = iniciarAt({ slugs: [SLUG_A], comIA: true })
      const { m } = ctx
      pedirAt(m, SLUG_A)
      try {
        await ate(ctx, () => existsSync(vpsAt(m, SLUG_A, 'pergunta.json')), 'o cartão')
        if (modo === 'sem-marca') {
          delete sessaoAt(ctx, SLUG_A).iaBase
          rmSync(join(m.estado, 'ia-base'), { recursive: true, force: true })
        } else rmSync(baseDaIA(ctx, SLUG_A), { recursive: true, force: true })
        // a VPS mudou no meio-tempo: sem base não há mescla, é conflito, e nada quebra
        writeFileSync(join(m.repo, '.IA', 'leve.md'), `leve original\nmexida por outra\n`)
        await fecharUma(ctx, SLUG_A)
        igual(
          readFileSync(join(m.repo, '.IA', 'leve.md'), 'utf8'),
          'leve original\nmexida por outra\n',
          modo
        )
        assert.ok(existsSync(join(m.repo, '.IA', `leve.md.conflito-${SLUG_A}`)), modo)
        assert.ok(existsSync(NOTA_CONFLITO(m, SLUG_A)), modo)
        // e sem mudança na VPS ainda grava direto
        assert.ok(existsSync(join(m.repo, '.IA', `novo-${SLUG_A}.md`)), modo)
      } finally {
        await limpar(ctx)
      }
    }
  }
)

await caso(
  'marco 2: aplicar-ia direto: arquivo criado nos dois lados, apagado na VPS, binário, base que não confere, link, e o que é igual',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A], comIA: true })
    const { m, exe } = ctx
    const b64 = (x) => Buffer.from(x).toString('base64')
    const item = (caminho, deles, base) => ({
      caminho,
      b64: b64(deles),
      base: base == null ? null : sha1(base),
      ...(base == null ? {} : { baseB64: b64(base) })
    })
    const aplicar = (itens) =>
      exe.vpsOp(
        'aplicar-ia',
        { slug: SLUG_A, repo: REPO_IA },
        { entrada: Buffer.from(JSON.stringify({ itens }), 'utf8') }
      )
    const ia = (n) => join(m.repo, '.IA', n)
    try {
      // criado nos dois lados com conteúdos diferentes: sem base não há mescla
      writeFileSync(ia('novo.md'), 'da VPS\n')
      let r = await aplicar([item('.IA/novo.md', 'da instância\n', null)])
      igual(r['.IA/novo.md'], 'conflito')
      igual(readFileSync(ia('novo.md'), 'utf8'), 'da VPS\n')
      igual(readFileSync(ia(`novo.md.conflito-${SLUG_A}`), 'utf8'), 'da instância\n')
      // criado nos dois lados com o MESMO conteúdo: nada a fazer
      r = await aplicar([item('.IA/novo.md', 'da VPS\n', null)])
      igual(r['.IA/novo.md'], 'igual')
      // apagado na VPS e alterado na instância: conflito (a VPS segue sem o arquivo)
      r = await aplicar([item('.IA/apagado.md', 'alterado\n', 'original\n')])
      igual(r['.IA/apagado.md'], 'conflito')
      assert.ok(!existsSync(ia('apagado.md')))
      assert.ok(existsSync(ia(`apagado.md.conflito-${SLUG_A}`)))
      // binário (byte nulo): sem mescla mesmo com a base presente
      const bin = (...t) => Buffer.from([0, 1, 2, ...Buffer.from(t.join(''))])
      writeFileSync(ia('bin.dat'), bin('vps'))
      r = await aplicar([item('.IA/bin.dat', bin('inst'), bin('base'))])
      igual(r['.IA/bin.dat'], 'conflito')
      igual(readFileSync(ia('bin.dat')), bin('vps'))
      // a base que não bate com o hash do nascimento é ignorada (sem mescla)
      writeFileSync(ia('x.md'), 'a\nb\nc\nd\n')
      const falso = {
        ...item('.IA/x.md', 'a\nb\nc\nd\ne\n', 'a\nb\nc\nd\n'),
        base: sha1('outra coisa')
      }
      r = await aplicar([falso])
      igual(r['.IA/x.md'], 'conflito')
      // mesclagem limpa em arquivo de CRLF e sem quebra no fim
      writeFileSync(ia('crlf.md'), 'a\r\nB\r\nc')
      r = await aplicar([item('.IA/crlf.md', 'a\r\nb\r\nC', 'a\r\nb\r\nc')])
      igual(r['.IA/crlf.md'], 'conflito', 'a mesma linha do fim mudou nos dois lados')
      writeFileSync(ia('ok.md'), 'A\nb\nc\nd\ne\n')
      r = await aplicar([item('.IA/ok.md', 'a\nb\nc\nd\nE\n', 'a\nb\nc\nd\ne\n')])
      igual(r['.IA/ok.md'], 'mesclado')
      igual(readFileSync(ia('ok.md'), 'utf8'), 'A\nb\nc\nd\nE\n')
      // acréscimo no mesmo ponto nos dois lados: os dois trechos, o da VPS primeiro
      writeFileSync(ia('fim.md'), 'a\nb\nvps\n')
      r = await aplicar([item('.IA/fim.md', 'a\nb\ninst\n', 'a\nb\n')])
      igual(r['.IA/fim.md'], 'mesclado')
      igual(readFileSync(ia('fim.md'), 'utf8'), 'a\nb\nvps\ninst\n')
      // o trecho do próprio texto parecido com marcador não confunde (setext do markdown)
      writeFileSync(ia('titulo.md'), 'Título\n=======\ntexto\nvps\n')
      r = await aplicar([
        item('.IA/titulo.md', 'Título\n=======\ntexto\ninst\n', 'Título\n=======\ntexto\n')
      ])
      igual(r['.IA/titulo.md'], 'mesclado')
      igual(readFileSync(ia('titulo.md'), 'utf8'), 'Título\n=======\ntexto\nvps\ninst\n')
      // o alvo é um link: nunca se escreve por ele, mesmo com base
      writeFileSync(ia('alvo-do-link.md'), 'a\nb\nc\n')
      symlinkSync(ia('alvo-do-link.md'), ia('link.md'))
      r = await aplicar([item('.IA/link.md', 'a\nb\nc\nd\n', 'a\nb\n')])
      igual(r['.IA/link.md'], 'conflito')
      igual(readFileSync(ia('alvo-do-link.md'), 'utf8'), 'a\nb\nc\n')
      // nunca sobra marcador nem temporário
      assert.ok(
        readdirSync(join(m.repo, '.IA')).every((n) => !n.includes('.exec-')),
        'sem temporários'
      )
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'marco 2: a VPS muda entre a leitura e a gravação da mescla: uma repetição sobre o arquivo novo; mudando de novo, conflito',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A], comIA: true })
    const { m, exe } = ctx
    const b64 = (x) => Buffer.from(x).toString('base64')
    const base = 'a\nb\nc\nd\ne\nf\n'
    const aplicar = (deles) =>
      exe.vpsOp(
        'aplicar-ia',
        { slug: SLUG_A, repo: REPO_IA },
        {
          entrada: Buffer.from(
            JSON.stringify({
              itens: [
                { caminho: '.IA/corrida.md', b64: b64(deles), base: sha1(base), baseB64: b64(base) }
              ]
            }),
            'utf8'
          )
        }
      )
    const alvo = join(m.repo, '.IA', 'corrida.md')
    const flag = join(m.raiz, 'pausa')
    const esperarMarca = async (arq) => {
      for (let i = 0; i < 400 && !existsSync(arq); i++) await dormir(25)
      assert.ok(existsSync(arq), `${arq} não apareceu`)
    }
    process.env.MIKOSHI_TESTE_PAUSA_MESCLA = flag
    try {
      // 1) muda uma vez durante a janela: a repetição mescla sobre o novo e a mudança de fora é preservada
      writeFileSync(alvo, 'a\nb\nc\nd\ne\nf\nvps1\n')
      let p = aplicar('A\nb\nc\nd\ne\nf\n')
      await esperarMarca(`${flag}.lido-0`)
      writeFileSync(alvo, 'a\nb\nc\nd\nE de fora\nf\nvps1\n')
      writeFileSync(`${flag}.liberar-0`, '')
      await esperarMarca(`${flag}.lido-1`)
      writeFileSync(`${flag}.liberar-1`, '')
      igual((await p)['.IA/corrida.md'], 'mesclado')
      igual(readFileSync(alvo, 'utf8'), 'A\nb\nc\nd\nE de fora\nf\nvps1\n')
      // 2) muda nas duas janelas: conflito, e o clone fica com a última mudança de fora
      for (const n of readdirSync(m.raiz).filter((x) => x.startsWith('pausa.')))
        rmSync(join(m.raiz, n))
      writeFileSync(alvo, 'a\nb\nc\nd\ne\nf\nvps2\n') // diferente da base, senão grava direto e não há mescla
      p = aplicar('A\nb\nc\nd\ne\nf\nfim\n')
      await esperarMarca(`${flag}.lido-0`)
      writeFileSync(alvo, 'a\nb\nC1\nd\ne\nf\nvps2\n')
      writeFileSync(`${flag}.liberar-0`, '')
      await esperarMarca(`${flag}.lido-1`)
      writeFileSync(alvo, 'a\nb\nC2\nd\ne\nf\nvps2\n')
      writeFileSync(`${flag}.liberar-1`, '')
      igual((await p)['.IA/corrida.md'], 'conflito')
      igual(readFileSync(alvo, 'utf8'), 'a\nb\nC2\nd\ne\nf\nvps2\n', 'o clone não foi sobrescrito')
      assert.ok(existsSync(`${alvo}.conflito-${SLUG_A}`))
    } finally {
      delete process.env.MIKOSHI_TESTE_PAUSA_MESCLA
      await limpar(ctx)
    }
  }
)

await caso(
  'marco 2: pós-fechamento roda uma vez; a falha bloqueia e adia a destruição; passa na tentativa seguinte',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A] })
    const { m, d } = ctx
    const nA = nomeAt(SLUG_A)
    writeFileSync(join(m.vpsHome, 'mikoshi-ponte', 'pos-falha'), '')
    pedirAt(m, SLUG_A)
    try {
      await ate(ctx, () => existsSync(vpsAt(m, SLUG_A, 'pergunta.json')), 'o cartão')
      responderAt(m, SLUG_A, 'ok')
      await ate(
        ctx,
        () => sessaoAt(ctx, SLUG_A).bloqueios?.posfechamento,
        'o bloqueio do pós-fechamento'
      )
      assert.ok(d.instancias.has(nA), 'a destruição foi adiada')
      igual(sessaoAt(ctx, SLUG_A).fase, 'ativa')
      assert.match(sessaoAt(ctx, SLUG_A).bloqueios.posfechamento.motivo, /falha de mentira/)
      ctx.t += 6 * 60_000
      await ctx.exe.tickDeVida()
      assert.match(lerVivas(m, chaveAt(SLUG_A)).bloqueio.motivo, /pós-fechamento falhou/)
      igual(lerBatimento(m).bloqueadas, 1)
      rmSync(join(m.vpsHome, 'mikoshi-ponte', 'pos-falha'))
      await ate(ctx, destruida(ctx, SLUG_A), 'a instância destruída')
      const log = readFileSync(join(m.vpsHome, 'mikoshi-ponte', 'pos.log'), 'utf8')
        .trim()
        .split('\n')
      igual(log.filter((l) => l.endsWith(' OK')).length, 1, 'bem-sucedido UMA vez')
      assert.ok(log.some((l) => l.endsWith('FALHOU')))
      igual(sessaoAt(ctx, SLUG_A).posFechamento.estado, 'feito')
      // depois de encerrada nada o chama de novo
      const antes = log.length
      for (let i = 0; i < 3; i++) await ctx.exe.ciclo()
      igual(
        readFileSync(join(m.vpsHome, 'mikoshi-ponte', 'pos.log'), 'utf8')
          .trim()
          .split('\n').length,
        antes
      )
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'marco 2: pos-fechamento.mjs inexistente na VPS é registrado no log e NÃO bloqueia',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A], posFechamento: false })
    const { m } = ctx
    pedirAt(m, SLUG_A)
    try {
      await ate(ctx, () => existsSync(vpsAt(m, SLUG_A, 'pergunta.json')), 'o cartão')
      responderAt(m, SLUG_A, 'ok')
      await ate(ctx, destruida(ctx, SLUG_A), 'a instância destruída')
      assert.ok(ctx.logs.some((l) => /pos-fechamento\.mjs ausente/.test(l)))
      igual(sessaoAt(ctx, SLUG_A).posFechamento.estado, 'ausente')
      assert.ok(!sessaoAt(ctx, SLUG_A).bloqueios?.posfechamento)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'marco 2: a pasta da atividade some da instância sem aparecer no backlog: bloqueio visível e a instância é mantida',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A] })
    const { m, d } = ctx
    const nA = nomeAt(SLUG_A)
    pedirAt(m, SLUG_A)
    try {
      await ate(ctx, () => existsSync(vpsAt(m, SLUG_A, 'pergunta.json')), 'o cartão')
      // a ponte morre e a pasta é "renomeada" para um nome de backlog que não é o do slug
      process.kill(Number(readFileSync(join(d.casa(nA), '.ponte.pid'), 'utf8')))
      rmSync(join(d.casa(nA), 'atividades', SLUG_A), { recursive: true })
      mkdirSync(join(d.casa(nA), 'backlog', 'renomeada-pela-ponte'), { recursive: true })
      writeFileSync(join(d.casa(nA), 'backlog', 'renomeada-pela-ponte', 'atividade.json'), '{}')
      await ate(ctx, () => sessaoAt(ctx, SLUG_A).bloqueios?.['pasta-sumiu'], 'o bloqueio')
      ctx.t += 6 * 60_000
      for (let i = 0; i < 4; i++) await ctx.exe.ciclo()
      await ctx.exe.tickDeVida()
      assert.ok(d.instancias.has(nA), 'nada foi destruído')
      igual(sessaoAt(ctx, SLUG_A).fase, 'ativa')
      assert.match(lerVivas(m, chaveAt(SLUG_A)).bloqueio.motivo, /sumiu da instância/)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'marco 2: uma sessão lenta não prende as outras e a que falha não derruba o ciclo das demais',
  async () => {
    const ctx = iniciarAt({})
    const { m, d } = ctx
    pedirAt(m, SLUG_A)
    pedirAt(m, SLUG_B)
    const nA = nomeAt(SLUG_A)
    try {
      await ate(
        ctx,
        () =>
          existsSync(vpsAt(m, SLUG_A, 'pergunta.json')) &&
          existsSync(vpsAt(m, SLUG_B, 'pergunta.json')),
        'os dois cartões'
      )
      const recadoEmB = join(sessoesDa(ctx, SLUG_B), `${CHAVE}.recado.json`)
      d.lento[nA] = 2500
      writeFileSync(vpsAt(m, SLUG_B, 'recado.json'), '{"n":1}')
      const t0 = Date.now()
      const lenta = ctx.exe.ciclo() // o retrato de A leva 2,5 s
      let chegou = false
      while (Date.now() - t0 < 2000 && !chegou) {
        await ctx.exe.ciclo()
        chegou = existsSync(recadoEmB)
        await dormir(20)
      }
      assert.ok(chegou, 'B foi espelhada enquanto A ainda estava lenta')
      assert.ok(ctx.exe.ocupadas.has(chaveAt(SLUG_A)), 'A ainda em andamento')
      await lenta
      delete d.lento[nA]
      // A quebra de vez: B segue, o erro vai para o log e o estado em disco continua inteiro
      d.falhar.add(nA)
      writeFileSync(vpsAt(m, SLUG_B, 'recado.json'), '{"n":2}')
      await ctx.exe.ciclo()
      igual(JSON.parse(readFileSync(recadoEmB, 'utf8')).n, 2)
      assert.ok(ctx.logs.some((l) => l.includes(chaveAt(SLUG_A)) && /retrato/.test(l)))
      const est = JSON.parse(readFileSync(join(m.estado, 'estado.json'), 'utf8'))
      igual(Object.keys(est.sessoes).sort(), [chaveAt(SLUG_A), chaveAt(SLUG_B)].sort())
      d.falhar.delete(nA)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'marco 2: o estado em disco do marco 1 (chave arq-, instância mk-at-<apelido>, sem os campos novos) segue sendo entendido até o fim',
  async () => {
    const m = montarMundo()
    const d = criarDubles(m)
    const ctx = { t: Date.parse('2026-12-17T10:00:00Z'), logs: [], m, d, snaps: {} }
    const ganchos = {
      'antes-de-destruir': async ({ instancia }) => {
        ctx.snaps.jsonl = readFileSync(
          join(d.casa(instancia), 'mikoshi-ponte', 'sessoes', `${CHAVE}.jsonl`)
        )
      }
    }
    ctx.exe = novoExecutor(m, d, () => ctx.t, { logs: ctx.logs, ganchos })
    pedirLancamento(m)
    try {
      await ate(ctx, () => existsSync(join(m.S, `${CHAVE}.pergunta.json`)), 'o cartão')
      // o disco como o marco 1 o deixou
      const arq = join(m.estado, 'estado.json')
      const e = JSON.parse(readFileSync(arq, 'utf8'))
      const s = e.sessoes[CHAVE]
      for (const k of ['chaveVps', 'chaveLocal', 'slug', 'ia', 'pontos']) delete s[k]
      for (const p of Object.values(s.pastas)) {
        delete p.propria
        delete p.vista
      }
      writeFileSync(arq, JSON.stringify(e))
      ctx.exe = novoExecutor(m, d, () => ctx.t, { logs: ctx.logs, ganchos })
      await ctx.exe.reconciliarAoSubir()
      const aposRecarga = d.ops.length
      writeFileSync(
        join(m.S, `${CHAVE}.resposta.json`),
        JSON.stringify({ id: 'p1', texto: 'ok do Jean', aprovado: true })
      )
      await ate(ctx, () => d.instancias.size === 0, 'a instância ser destruída')
      assert.ok(existsSync(join(m.vpsHome, 'backlog', SLUG, 'atividade.json')))
      assert.ok(!existsSync(join(m.vpsHome, 'atividades', SLUG)))
      assert.ok(Buffer.compare(readFileSync(join(m.S, `${CHAVE}.jsonl`)), ctx.snaps.jsonl) === 0)
      igual(lerVivas(m), null)
      const depois = d.ops.slice(aposRecarga)
      assert.ok(
        !depois.some(
          (o) => o.op === 'ia-retrato' || o.op === 'limpar-controle' || o.op === 'aplicar-ia'
        )
      )
      assert.ok(
        !depois.some((o) => o.cmd?.includes('pos-fechamento')),
        'sem slug não há pós-fechamento'
      )
      assert.ok(
        existsSync(join(m.S, `${CHAVE}.aviso.json`)),
        'chave arq- nunca tem controle apagado'
      )
      assert.ok(
        d.ops.some(
          (o) => o.lado === 'incus' && o.op === 'delete' && o.args.at(-1) === 'mk-at-laboratorio'
        )
      )
      igual(ctx.exe.estado.sessoes[CHAVE].fase, 'encerrada')
    } finally {
      await limpar(ctx)
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// Atividade `registrada` e histórico do backlog na instância.
// ---------------------------------------------------------------------------------------------------------------------

/** Faz de uma pasta do mundo uma `registrada`, com SPEC e um anexo que NÃO pode sumir da VPS. */
const registrarNaVps = (m, slug) => {
  const pasta = join(m.vpsHome, 'atividades', slug)
  writeFileSync(
    join(pasta, 'atividade.json'),
    JSON.stringify({ apelido: 'laboratorio', slug, estado: 'registrada' })
  )
  mkdirSync(join(pasta, 'anexos'), { recursive: true })
  writeFileSync(join(pasta, 'anexos', 'ref.txt'), 'referência do pedido\n')
  return pasta
}
/** `caminho relativo -> sha1 + mtime` de uma árvore: o que prova "não mudou" sem depender só do conteúdo. */
const fotoDe = (raiz) => {
  const r = {}
  const anda = (rel) => {
    for (const e of readdirSync(join(raiz, rel), { withFileTypes: true })) {
      const c = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) anda(c)
      else
        r[c] = `${createHash('sha1')
          .update(readFileSync(join(raiz, c)))
          .digest('hex')}:${lstatSync(join(raiz, c)).mtimeMs}`
    }
  }
  if (existsSync(raiz)) anda('')
  return r
}
const falhasDaFila = (m) =>
  existsSync(join(m.fila, 'falhas')) ? readdirSync(join(m.fila, 'falhas')) : []
const semArquivoDeFalha = (m) => rmSync(join(m.fila, 'falhas'), { recursive: true, force: true })

await caso(
  'registrada: o pedido at-<slug> lança uma atividade registrada; a instância nasce com SPEC e atividade.json e a VPS não perde arquivo, nem na reconciliação',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A] })
    const { m, d } = ctx
    const pasta = registrarNaVps(m, SLUG_A)
    const antes = fotoDe(pasta)
    pedirAt(m, SLUG_A)
    try {
      await ate(ctx, () => existsSync(vpsAt(m, SLUG_A, 'pergunta.json')), 'o cartão')
      const naInst = join(d.casa(nomeAt(SLUG_A)), 'atividades', SLUG_A)
      assert.ok(existsSync(join(naInst, 'SPEC.md')))
      assert.ok(existsSync(join(naInst, 'atividade.json')))
      assert.ok(existsSync(join(naInst, 'anexos', 'ref.txt')))
      // a ponte de mentira registra no evento de início se enxergava a SPEC ao subir
      igual(eventosAt(m, SLUG_A).find((e) => e.event === 'inicio').spec, true)
      // passa ao menos uma reconciliação (60 s do relógio de mentira) com a ponte esperando o cartão
      const t0 = ctx.t
      await ate(ctx, () => ctx.t > t0 + 70_000, 'uma reconciliação')
      for (const arq of Object.keys(antes)) assert.ok(existsSync(join(pasta, arq)), `${arq} na VPS`)
      igual(fotoDe(pasta), antes, 'a pasta registrada na VPS não mudou')
      // nenhuma remoção na pasta da VPS, antes ou depois de a instância tê-la
      const remocoes = d.ops.filter(
        (o) => o.lado === 'vps' && o.op === 'receber' && o.args?.remover?.length
      )
      igual(remocoes, [], 'nada foi removido da pasta na VPS')
      // a consulta de criação veio ANTES de qualquer envio da instância para a VPS
      const iConsulta = d.ops.findIndex((o) => o.lado === 'vps' && o.op === 'atividades')
      const iEnvio = d.ops.findIndex((o) => o.lado === 'vps' && o.op === 'receber')
      assert.ok(iConsulta >= 0 && (iEnvio < 0 || iConsulta < iEnvio))
      // o fechamento normal segue valendo: a pasta inteira, anexos incluídos, vai para o backlog
      await fecharUma(ctx, SLUG_A)
      assert.ok(existsSync(join(m.vpsHome, 'backlog', SLUG_A, 'anexos', 'ref.txt')))
      assert.ok(!existsSync(pasta))
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'registrada: a consulta `atividades` sem slug continua excluindo a registrada; com slug ela entra',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A, SLUG_B] })
    const { m } = ctx
    registrarNaVps(m, SLUG_B)
    try {
      const sem = await ctx.exe.vpsOp('atividades', { apelido: 'laboratorio' })
      assert.ok(sem.slugs.includes(SLUG_A) && !sem.slugs.includes(SLUG_B))
      const com = await ctx.exe.vpsOp('atividades', { apelido: 'laboratorio', slug: SLUG_B })
      igual(com.slugs, [SLUG_B])
      igual(com.estados[SLUG_B], 'registrada')
      // concluída e cancelada continuam fora, mesmo com slug
      for (const estado of ['concluida', 'cancelada']) {
        writeFileSync(
          join(m.vpsHome, 'atividades', SLUG_B, 'atividade.json'),
          JSON.stringify({ apelido: 'laboratorio', slug: SLUG_B, estado })
        )
        const r = await ctx.exe.vpsOp('atividades', { apelido: 'laboratorio', slug: SLUG_B })
        igual(r.slugs, [])
      }
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'registrada: a ponte para sem assumir (continua registrada): instância destruída, vivas e fila limpos, pasta da VPS intacta e uma linha diz que não foi assumida',
  async () => {
    // a "ponte" vive 1 s e some sem tocar na atividade
    const lancamento = {
      comando: '(sleep 1 </dev/null >/dev/null 2>&1 & echo $! > "$HOME/.ponte.pid")',
      viva: 'kill -0 "$(cat "$HOME/.ponte.pid")"'
    }
    const ctx = iniciarAt(
      { slugs: [SLUG_A, SLUG_B] },
      { lancamento, teto: { porProjeto: 1, total: 4 } }
    )
    const { m, d } = ctx
    const pasta = registrarNaVps(m, SLUG_A)
    const antes = fotoDe(pasta)
    pedirAt(m, SLUG_A)
    try {
      await ate(ctx, destruida(ctx, SLUG_A), 'a instância sem dono destruída', 600)
      igual(sessaoAt(ctx, SLUG_A).fase, 'encerrada')
      igual(lerVivas(m, chaveAt(SLUG_A)), null)
      assert.ok(!existsSync(join(m.fila, `${chaveAt(SLUG_A)}.json`)), 'fila limpa')
      igual(falhasDaFila(m), [])
      // a pasta registrada: mesmos arquivos, mesmo conteúdo e mesmo mtime; o backlog da VPS não ganhou nada
      igual(fotoDe(pasta), antes)
      igual(JSON.parse(readFileSync(join(pasta, 'atividade.json'), 'utf8')).estado, 'registrada')
      assert.ok(!existsSync(join(m.vpsHome, 'backlog', SLUG_A)))
      assert.ok(
        ctx.logs.some((l) => l.includes('não foi assumida') && l.includes(SLUG_A)),
        'a linha de registro'
      )
      // não é um fechamento: sem remover-pasta, sem pós-fechamento
      assert.ok(!d.ops.some((o) => o.op === 'remover-pasta'))
      assert.ok(!d.ops.some((o) => o.cmd?.includes('pos-fechamento')))
      // a vaga voltou (teto 1): um pedido novo do mesmo projeto passa
      pedirAt(m, SLUG_B)
      await ate(ctx, () => !!sessaoAt(ctx, SLUG_B), 'a vaga reaproveitada')
      igual(falhasDaFila(m), [])
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'registrada: o teto conta a sessão lançada de uma registrada como as outras',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A, SLUG_B] }, { teto: { porProjeto: 1, total: 4 } })
    const { m } = ctx
    registrarNaVps(m, SLUG_A)
    pedirAt(m, SLUG_A)
    try {
      await ate(ctx, () => existsSync(vpsAt(m, SLUG_A, 'pergunta.json')), 'o cartão da registrada')
      pedirAt(m, SLUG_B)
      await ate(ctx, () => falhasDaFila(m).length === 1, 'a recusa pelo teto')
      const f = JSON.parse(readFileSync(join(m.fila, 'falhas', falhasDaFila(m)[0]), 'utf8'))
      assert.match(f.erro, /teto de 1 atividade\(s\) simultânea\(s\) no projeto laboratorio/)
      igual(sessaoAt(ctx, SLUG_B), undefined)
      semArquivoDeFalha(m)
    } finally {
      await limpar(ctx)
    }
  }
)

// --- o histórico do backlog ---------------------------------------------------------------------------------------------
const TODOS_OS_ARQUIVOS = ['atividade.json', 'historico.md', 'SPEC.md', 'QA.md', 'pendencias.json']
/** Uma pasta de backlog da VPS com os cinco arquivos lidos pelos agentes e os que NÃO podem descer. */
const pastaDeBacklog = (m, nome, json) => {
  const dir = join(m.vpsHome, 'backlog', nome)
  for (const sub of ['observacoes', 'prompts', 'provas'])
    mkdirSync(join(dir, sub), { recursive: true })
  writeFileSync(join(dir, 'atividade.json'), JSON.stringify(json))
  for (const f of TODOS_OS_ARQUIVOS.slice(1)) writeFileSync(join(dir, f), `${f} de ${nome}\n`)
  writeFileSync(join(dir, 'observacoes', 'o.md'), 'obs\n')
  writeFileSync(join(dir, 'sessao.jsonl'), '{}\n')
  writeFileSync(join(dir, 'prompts', 'p.txt'), 'p\n')
  writeFileSync(join(dir, 'provas', 'x.png'), 'png')
  writeFileSync(join(dir, 'extra.txt'), 'fora da lista')
}
/** O backlog da VPS: 4 do apelido, uma `-teste-N`, uma de outro apelido, uma sem JSON e a cadeia de origem da atividade. */
function montarBacklog(m, slugProprio) {
  const lab = (nome, extra) =>
    pastaDeBacklog(m, nome, { apelido: 'laboratorio', slug: nome, ...extra })
  lab('laboratorio-2026-12-01-a', { concluidaEm: '2026-12-01T10:00:00Z' })
  lab('laboratorio-2026-12-05-b', { concluidaEm: '2026-12-05T10:00:00Z' })
  lab('laboratorio-2026-12-10-c', { concluidaEm: '2026-12-10T10:00:00Z' })
  lab('laboratorio-2026-12-15-d', {
    criadaEm: '2026-12-14T10:00:00Z',
    concluidaEm: '2026-12-15T10:00:00Z'
  })
  lab('laboratorio-2026-12-17-e-teste-3', { concluidaEm: '2026-12-17T10:00:00Z' })
  pastaDeBacklog(m, 'laboratorio-2026-12-16-z', {
    apelido: 'outro',
    concluidaEm: '2026-12-16T10:00:00Z'
  })
  mkdirSync(join(m.vpsHome, 'backlog', 'laboratorio-sem-json'), { recursive: true })
  writeFileSync(join(m.vpsHome, 'backlog', 'laboratorio-sem-json', 'SPEC.md'), 'x')
  // a cadeia: própria -> orig-1 -> orig-2 -> orig-1 (ciclo); as duas são antigas demais para entrar pelo recorte
  lab('laboratorio-orig-1', {
    concluidaEm: '2026-10-01T10:00:00Z',
    origem: { slug: 'laboratorio-orig-2' }
  })
  lab('laboratorio-orig-2', {
    concluidaEm: '2026-09-01T10:00:00Z',
    origem: { slug: 'laboratorio-orig-1' }
  })
  writeFileSync(
    join(m.vpsHome, 'atividades', slugProprio, 'atividade.json'),
    JSON.stringify({
      apelido: 'laboratorio',
      slug: slugProprio,
      estado: 'recebida',
      origem: { slug: 'laboratorio-orig-1' }
    })
  )
}
const cfgComHistorico = (historico) => ({
  projetos: {
    laboratorio: {
      snapshot: 'mk-lab/pronta',
      cpu: 2,
      memoria: '1GiB',
      repositorios: ['projetos/laboratorio'],
      excluirDaPonte: ['extra-da-config'],
      ...(historico ? { historico } : {})
    }
  }
})

await caso(
  'histórico: o op devolve só os 5 arquivos das n mais recentes do apelido (sem -teste-N, sem o slug próprio, sem observacoes/) mais a cadeia de origem sem ciclo',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A] })
    const { m } = ctx
    montarBacklog(m, SLUG_A)
    try {
      const r = await ctx.exe.vpsOp('historico', { apelido: 'laboratorio', slug: SLUG_A, n: 2 })
      igual(
        [...r.pastas].sort(),
        [
          'laboratorio-2026-12-10-c',
          'laboratorio-2026-12-15-d',
          'laboratorio-orig-1',
          'laboratorio-orig-2'
        ].sort()
      )
      igual(r.arquivos.length, 4 * TODOS_OS_ARQUIVOS.length)
      assert.ok(
        r.arquivos.every(
          (a) => TODOS_OS_ARQUIVOS.includes(a.split('/')[1]) && a.split('/').length === 2
        )
      )
      // o slug da própria sessão nunca entra, mesmo sendo o mais recente
      const propria = await ctx.exe.vpsOp('historico', {
        apelido: 'laboratorio',
        slug: 'laboratorio-2026-12-15-d',
        n: 1
      })
      assert.ok(!propria.pastas.includes('laboratorio-2026-12-15-d'))
      igual(propria.pastas[0], 'laboratorio-2026-12-10-c')
      // sem pasta do apelido, ou sem backlog: lista vazia, não erro
      const outro = await ctx.exe.vpsOp('historico', { apelido: 'vazio', slug: SLUG_A, n: 5 })
      // sem pasta do apelido só resta a cadeia de origem da própria atividade
      igual([...outro.pastas].sort(), ['laboratorio-orig-1', 'laboratorio-orig-2'])
      rmSync(join(m.vpsHome, 'backlog'), { recursive: true, force: true })
      const sem = await ctx.exe.vpsOp('historico', { apelido: 'laboratorio', slug: SLUG_A, n: 5 })
      igual(sem.arquivos, [])
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'histórico: desce para a instância antes do retrato (ficam em backlogInicial), no fechamento só o slug próprio sobe e o backlog da VPS não muda nas outras pastas',
  async () => {
    // `inteiras: 0` é o comportamento antigo (só os cinco arquivos): o log e o conteúdo da pasta seguem os de antes
    const ctx = iniciarAt({ slugs: [SLUG_A] }, cfgComHistorico({ n: 2, inteiras: 0 }))
    const { m, d } = ctx
    montarBacklog(m, SLUG_A)
    const raizVps = join(m.vpsHome, 'backlog')
    const antes = fotoDe(raizVps)
    pedirAt(m, SLUG_A)
    try {
      await ate(ctx, () => existsSync(vpsAt(m, SLUG_A, 'pergunta.json')), 'o cartão')
      const naInst = join(d.casa(nomeAt(SLUG_A)), 'backlog')
      const pastas = readdirSync(naInst).sort()
      igual(pastas, [
        'laboratorio-2026-12-10-c',
        'laboratorio-2026-12-15-d',
        'laboratorio-orig-1',
        'laboratorio-orig-2'
      ])
      for (const p of pastas)
        igual(readdirSync(join(naInst, p)).sort(), [...TODOS_OS_ARQUIVOS].sort())
      igual([...sessaoAt(ctx, SLUG_A).backlogInicial].sort(), pastas)
      assert.ok(ctx.logs.some((l) => /histórico desceu: 4 pasta\(s\), 20 arquivo\(s\)/.test(l)))
      await fecharUma(ctx, SLUG_A)
      const depois = fotoDe(raizVps)
      const novas = Object.keys(depois).filter((c) => !(c in antes))
      assert.ok(novas.length > 0 && novas.every((c) => c.startsWith(`${SLUG_A}/`)), novas.join(','))
      for (const [c, v] of Object.entries(antes)) igual(depois[c], v, `${c} não mudou`)
      assert.ok(
        !d.ops.some(
          (o) =>
            o.lado === 'vps' &&
            o.op === 'receber' &&
            o.args?.raiz === 'backlog' &&
            o.args.slug !== SLUG_A
        )
      )
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'histórico: `n: 0` desliga; VPS sem backlog do apelido (ou sem backlog) não derruba a criação',
  async () => {
    {
      const ctx = iniciarAt({ slugs: [SLUG_A] }, cfgComHistorico({ n: 0 }))
      montarBacklog(ctx.m, SLUG_A)
      pedirAt(ctx.m, SLUG_A)
      try {
        await ate(ctx, () => existsSync(vpsAt(ctx.m, SLUG_A, 'pergunta.json')), 'o cartão')
        igual(readdirSync(join(ctx.d.casa(nomeAt(SLUG_A)), 'backlog')), [])
        assert.ok(!ctx.d.ops.some((o) => o.op === 'historico'), 'nem consultou a VPS')
      } finally {
        await limpar(ctx)
      }
    }
    {
      const ctx = iniciarAt({ slugs: [SLUG_A] })
      rmSync(join(ctx.m.vpsHome, 'backlog'), { recursive: true, force: true })
      pedirAt(ctx.m, SLUG_A)
      try {
        await ate(ctx, () => existsSync(vpsAt(ctx.m, SLUG_A, 'pergunta.json')), 'o cartão')
        igual(readdirSync(join(ctx.d.casa(nomeAt(SLUG_A)), 'backlog')), [])
        assert.ok(
          ctx.d.ops.some((o) => o.op === 'historico'),
          'o padrão é 10, não zero'
        )
        await fecharUma(ctx, SLUG_A)
        assert.ok(existsSync(join(ctx.m.vpsHome, 'backlog', SLUG_A, 'atividade.json')))
      } finally {
        await limpar(ctx)
      }
    }
  }
)

await caso(
  'histórico: arquivo que some entre a lista e a cópia não derruba a criação',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A] }, cfgComHistorico({ n: 3 }))
    montarBacklog(ctx.m, SLUG_A)
    // a VPS de mentira apaga um arquivo logo depois de listar
    const spawnar = ctx.d.vps.spawnar
    ctx.d.vps.spawnar = (cmd) => {
      if (cmd.includes('tar -c --ignore-failed-read'))
        rmSync(join(ctx.m.vpsHome, 'backlog', 'laboratorio-2026-12-15-d', 'QA.md'), { force: true })
      return spawnar(cmd)
    }
    pedirAt(ctx.m, SLUG_A)
    try {
      await ate(ctx, () => existsSync(vpsAt(ctx.m, SLUG_A, 'pergunta.json')), 'o cartão')
      const dir = join(ctx.d.casa(nomeAt(SLUG_A)), 'backlog', 'laboratorio-2026-12-15-d')
      assert.ok(existsSync(join(dir, 'SPEC.md')) && !existsSync(join(dir, 'QA.md')))
    } finally {
      await limpar(ctx)
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// Vários repositórios por projeto: o pedido manda, a cópia sai limpa (sem protegido, sem credencial).
// ---------------------------------------------------------------------------------------------------------------------
const SEGREDO_URL = 'segredo-da-url-do-cliente'
const SEGREDO_ARQ = 'SEGREDO-DO-ARQUIVO-PROTEGIDO'
const REPOS_MULTI = [
  { nome: 'A', base: '6.6.1' },
  { nome: 'B', base: '6.6.1' },
  { nome: 'C', base: 'master' }
]
const PROTEGIDOS_A = ['app/config/config.php', "segredos/chave com espaço's.pem"]
// A ponte de mentira do mundo multi: de pé e quieta (o teste faz o papel dela, escrevendo no clone e nos pedidos de ação).
const PONTE_PARADA = `setInterval(() => {}, 1000)\n`

/** Um mundo com 3 repositórios em `projetos/laboratorio/{A,B,C}`, cada um com um `origin` bare local (o remoto do cliente). */
function montarMundoMulti({
  lista = true,
  pastaDeA = null,
  protegidosDeA = PROTEGIDOS_A,
  slugs = [SLUG_A],
  textoDoPedido = null
} = {}) {
  const m = montarMundoAt({ slugs, posFechamento: false })
  rmSync(join(m.vpsHome, 'projetos', 'laboratorio'), { recursive: true, force: true })
  writeFileSync(join(m.vpsHome, 'mikoshi-ponte', 'ponte-parada.mjs'), PONTE_PARADA)
  const remotos = join(m.raiz, 'remotos')
  mkdirSync(remotos)
  const repos = {}
  for (const { nome, base } of REPOS_MULTI) {
    const bare = join(remotos, `${nome}.git`)
    execFileSync('git', ['init', '-q', '--bare', '-b', base, bare])
    const dir = join(m.vpsHome, 'projetos', 'laboratorio', nome)
    mkdirSync(dir, { recursive: true })
    const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).trim()
    git('init', '-q', '-b', base)
    writeFileSync(join(dir, 'README.md'), `${nome}\n`)
    if (nome === 'B') {
      // rastreado em B com o MESMO caminho que é protegido em A: o padrão do tar é ancorado e não pode levar este junto
      mkdirSync(join(dir, 'app', 'config'), { recursive: true })
      writeFileSync(join(dir, 'app', 'config', 'config.php'), 'rastreado em B\n')
    }
    git('add', '.')
    git('commit', '-q', '-m', 'inicio')
    git('remote', 'add', 'origin', bare)
    git('push', '-q', 'origin', base)
    repos[nome] = { dir, git, bare, base }
  }
  const { A, B, C } = repos
  // o que já existia antes da atividade: uma branch local (`legado`) e uma só no remoto do cliente (`ja-no-remoto`)
  A.git('branch', 'legado')
  A.git('push', '-q', 'origin', 'HEAD:refs/heads/ja-no-remoto')
  A.git('fetch', '-q', 'origin')
  // arquivos fora do git: os protegidos (de A pelo pedido, de C pela configuração) e a `.IA` local de dois repositórios
  mkdirSync(join(A.dir, 'app', 'config'), { recursive: true })
  writeFileSync(join(A.dir, 'app', 'config', 'config.php'), `senha=${SEGREDO_ARQ}\n`)
  mkdirSync(join(A.dir, 'segredos'), { recursive: true })
  writeFileSync(join(A.dir, 'segredos', "chave com espaço's.pem"), `${SEGREDO_ARQ}\n`)
  writeFileSync(join(C.dir, '.env'), `TOKEN=${SEGREDO_ARQ}\n`)
  for (const r of [A, B]) {
    mkdirSync(join(r.dir, 'docs', '.IA'), { recursive: true })
    writeFileSync(join(r.dir, 'docs', '.IA', 'local.md'), `ia local de ${r.dir.split('/').pop()}\n`)
  }
  // credencial no .git/config: helper, seção por URL, cabeçalho de autorização e usuário:senha@ nas URLs
  A.git('config', 'credential.helper', 'store')
  A.git('config', 'http.extraHeader', `Authorization: Bearer ${SEGREDO_URL}`)
  B.git('config', 'credential.helper', 'store')
  B.git('config', 'credential.https://exemplo.invalid.username', 'usuario')
  B.git('remote', 'add', 'cliente', `https://usuario:${SEGREDO_URL}@exemplo.invalid/x.git`)
  B.git('config', 'remote.cliente.pushurl', `https://usuario:${SEGREDO_URL}@exemplo.invalid/x.git`)
  const pastaDe = (n) => join(m.vpsHome, 'projetos', 'laboratorio', n)
  for (const slug of slugs) {
    const pedidoArq = join(m.S, `${chaveAt(slug)}.pedido.json`)
    const pedido = JSON.parse(readFileSync(pedidoArq, 'utf8'))
    // O texto que o dono escreveu, como a web o grava (base64): é o que decide se uma branch preexistente pode ser publicada.
    if (textoDoPedido != null)
      pedido.pedidoBase64 = Buffer.from(textoDoPedido, 'utf8').toString('base64')
    pedido.projeto = {
      apelido: 'laboratorio',
      ...(lista
        ? {
            repositorios: REPOS_MULTI.map((r) => ({
              nome: r.nome,
              pasta: r.nome === 'A' && pastaDeA ? pastaDeA(m) : pastaDe(r.nome),
              branchBase: r.base,
              protegidos: r.nome === 'A' ? protegidosDeA : []
            }))
          }
        : {})
    }
    writeFileSync(pedidoArq, JSON.stringify(pedido))
  }
  return { ...m, repos, remotos }
}

const cfgMulti = (m, extra = {}) => ({
  homeInstancia: join(m.instBase, '{instancia}'),
  lancamento: {
    comando:
      '(node "$HOME/mikoshi-ponte/ponte-parada.mjs" {chave} </dev/null >/dev/null 2>&1 & echo $! > "$HOME/.ponte.pid")',
    viva: 'kill -0 "$(cat "$HOME/.ponte.pid")"'
  },
  projetos: {
    laboratorio: {
      snapshot: 'mk-lab/pronta',
      cpu: 2,
      memoria: '1GiB',
      // a configuração soma o protegido de C ao que o pedido traz
      protegidos: { 'projetos/laboratorio/C': ['.env'] }
    }
  },
  ...extra
})

function iniciarMulti(opcoes = {}, cfgExtra = {}) {
  const m = montarMundoMulti(opcoes)
  const d = criarDubles(m)
  const logs = []
  const ctx = { t: Date.parse('2026-12-18T10:00:00Z'), logs, m, d, snaps: {} }
  ctx.exe = novoExecutor(m, d, () => ctx.t, { logs, cfg: cfgMulti(m, cfgExtra) })
  return ctx
}
const repoInst = (ctx, nome, slug = SLUG_A) =>
  join(ctx.d.casa(nomeAt(slug)), 'projetos', 'laboratorio', nome)
const gitIn = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).trim()
const tentarGit = (dir, ...a) => {
  try {
    return execFileSync('git', ['-C', dir, ...a], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim()
  } catch {
    return null
  }
}
/** Lança a atividade e espera a sessão ativa, com a ponte de pé, e um ciclo de espelho já feito. */
async function lancarMulti(ctx, slug = SLUG_A) {
  pedirAt(ctx.m, slug)
  await ate(
    ctx,
    () =>
      ctx.exe.estado.sessoes[chaveAt(slug)]?.fase === 'ativa' &&
      ctx.exe.estado.sessoes[chaveAt(slug)]?.ponteDePe,
    'a sessão ativa'
  )
  await ate(ctx, () => true, 'um ciclo')
}
/** Procura um texto em todo arquivo de uma árvore (inclusive `.git`): o que prova que o segredo não está na instância. */
const acharTexto = (raiz, texto) => {
  const achados = []
  const anda = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const c = join(dir, e.name)
      if (e.isDirectory()) anda(c)
      else if (e.isFile() && readFileSync(c).includes(texto)) achados.push(c)
    }
  }
  anda(raiz)
  return achados
}

await caso(
  'multi núcleo: o pedido manda; sem lista vale a configuração; protegidos são a união',
  () => {
    const casas = ['/h']
    const cfgP = {
      repositorios: ['projetos/lab'],
      branchBase: { 'projetos/lab/X': 'dev' },
      protegidos: { 'projetos/lab/A': ['.env'] }
    }
    const lista = [
      {
        nome: 'A',
        pasta: '/h/projetos/lab/A',
        branchBase: '6.6.1',
        protegidos: ['app/c.php', '.env']
      },
      { pasta: '/h/projetos/lab/X', protegidos: [], somenteLeitura: true },
      { pasta: '/h/projetos/lab' }
    ]
    const r = resolverRepositorios({ apelido: 'lab', cfgP, lista, casas })
    igual(
      r.repositorios.map((x) => [x.rel, x.nome, x.base, x.somenteLeitura]),
      [
        ['projetos/lab/A', 'A', '6.6.1', false],
        ['projetos/lab/X', 'X', 'dev', true],
        ['projetos/lab', 'lab', null, false]
      ]
    )
    igual(r.protegidos, { 'projetos/lab/A': ['.env', 'app/c.php'] })
    igual(exclusoesDoTar('lab', r.protegidos), ['lab/A/.env', 'lab/A/app/c.php'])
    // sem lista: a configuração (texto vale para todos; mapa por caminho)
    const antiga = resolverRepositorios({
      apelido: 'lab',
      cfgP: { repositorios: ['projetos/lab', 'projetos/lab/Y'], branchBase: 'main' }
    })
    igual(
      antiga.repositorios.map((x) => [x.rel, x.base]),
      [
        ['projetos/lab', 'main'],
        ['projetos/lab/Y', 'main']
      ]
    )
    igual(
      resolverRepositorios({ apelido: 'lab', cfgP: { branchBase: null } }).repositorios.map((x) => [
        x.rel,
        x.base
      ]),
      [['projetos/lab', null]]
    )
    igual(
      resolverRepositorios({ apelido: 'lab', cfgP, lista: [], casas }).repositorios.map(
        (x) => x.rel
      ),
      ['projetos/lab']
    )
    const ruim = (lista, cfg = {}) =>
      resolverRepositorios({ apelido: 'lab', cfgP: cfg, lista, casas }).erro
    assert.match(ruim([{ pasta: '/h/projetos/outro/A' }]), /dentro de projetos\/lab/)
    assert.match(ruim([{ pasta: '/h/etc/passwd' }]), /dentro de projetos\/lab/)
    assert.match(ruim([{ pasta: '/x/projetos/lab/A' }]), /casa da VPS/)
    assert.match(ruim([{ pasta: '/h/projetos/lab/../outro' }]), /dentro de projetos\/lab/)
    assert.match(ruim([{ pasta: '/h/projetos/lab/.git' }]), /dentro de projetos\/lab/)
    assert.match(ruim([{ pasta: '/h/projetos/lab/A' }, { pasta: '/h/projetos/lab/A' }]), /repetido/)
    assert.match(ruim([{ pasta: '/h/projetos/lab/A', branchBase: '../x' }]), /branchBase/)
    for (const p of ['../x', '/etc/x', '-x', 'a\nb', 'a//b', 'a/./b', ''])
      assert.match(ruim([{ pasta: '/h/projetos/lab/A', protegidos: [p] }]), /protegido inválido/, p)
    assert.match(ruim([{ pasta: '/h/projetos/lab/A', protegidos: 'x' }]), /lista/)
    assert.match(
      ruim(null, { protegidos: { 'projetos/outro': ['x'] } }),
      /não está em projetos\/lab/
    )
    assert.match(ruim(null, { branchBase: ['x'] }), /branchBase/)
    igual(
      semCredencial('fatal: https://usuario:segredo@host/x.git e ssh://git@h/y e git@h:z'),
      'fatal: https://host/x.git e ssh://h/y e git@h:z'
    )
  }
)

await caso(
  'multi: 3 repositórios do pedido (bases diferentes, branch com barra) voltam por repositório, a base não, o protegido não chega e a credencial some',
  async () => {
    const ctx = iniciarMulti()
    const { m } = ctx
    try {
      await lancarMulti(ctx)
      const s = sessaoAt(ctx, SLUG_A)
      igual(
        s.repositorios.map((r) => [r.rel, r.base]),
        [
          ['projetos/laboratorio/A', '6.6.1'],
          ['projetos/laboratorio/B', '6.6.1'],
          ['projetos/laboratorio/C', 'master']
        ]
      )
      igual(s.protegidos, {
        'projetos/laboratorio/C': ['.env'],
        'projetos/laboratorio/A': PROTEGIDOS_A
      })
      igual(
        Object.entries(s.refs).map(([rel, r]) => [rel, r.base]),
        s.repositorios.map((r) => [r.rel, r.base])
      )
      // o protegido não chegou (em nenhum repositório); o de mesmo caminho em B, que não é protegido, chegou
      const iA = repoInst(ctx, 'A')
      assert.ok(!existsSync(join(iA, 'app', 'config', 'config.php')))
      assert.ok(!existsSync(join(iA, 'segredos', "chave com espaço's.pem")))
      assert.ok(!existsSync(join(repoInst(ctx, 'C'), '.env')))
      igual(
        readFileSync(join(repoInst(ctx, 'B'), 'app', 'config', 'config.php'), 'utf8'),
        'rastreado em B\n'
      )
      assert.ok(existsSync(join(m.repos.A.dir, 'app', 'config', 'config.php')), 'na VPS segue lá')
      igual(acharTexto(join(ctx.d.casa(nomeAt(SLUG_A)), 'projetos'), SEGREDO_ARQ), [])
      // a `.IA` fora do git desceu nos dois repositórios que a têm
      for (const n of ['A', 'B'])
        assert.ok(existsSync(join(repoInst(ctx, n), 'docs', '.IA', 'local.md')), `.IA de ${n}`)
      // a credencial: nenhum rastro do segredo na instância; a URL ficou sem usuário:senha@; a VPS não foi tocada
      igual(acharTexto(join(ctx.d.casa(nomeAt(SLUG_A)), 'projetos'), SEGREDO_URL), [])
      igual(
        tentarGit(repoInst(ctx, 'B'), 'config', '--get', 'remote.cliente.url'),
        'https://exemplo.invalid/x.git'
      )
      igual(
        tentarGit(repoInst(ctx, 'B'), 'config', '--get', 'remote.cliente.pushurl'),
        'https://exemplo.invalid/x.git'
      )
      igual(tentarGit(repoInst(ctx, 'A'), 'config', '--get', 'http.extraheader'), null)
      igual(tentarGit(repoInst(ctx, 'A'), 'config', '--get', 'credential.helper'), null)
      igual(tentarGit(repoInst(ctx, 'B'), 'config', '--get-regexp', '^credential'), null)
      assert.ok(
        readFileSync(join(m.repos.B.dir, '.git', 'config'), 'utf8').includes(SEGREDO_URL),
        'o clone da VPS não muda'
      )
      // o lançador da ponte exporta onde ficam os pedidos de git remoto
      const lanc = readFileSync(join(ctx.d.casa(nomeAt(SLUG_A)), 'lancar-ponte.sh'), 'utf8')
      assert.ok(
        lanc.includes('MIKOSHI_ACAO_BASE="$HOME/mikoshi-ponte/sessoes/$1"') &&
          lanc.includes('export MIKOSHI_ACAO_BASE')
      )
      execFileSync('sh', ['-n', join(ctx.d.casa(nomeAt(SLUG_A)), 'lancar-ponte.sh')])
      // cada repositório ganha uma branch com barra e a base ganha um commit: só as branches voltam
      const antes = {}
      for (const { nome, base } of REPOS_MULTI) {
        const d = repoInst(ctx, nome)
        antes[nome] = m.repos[nome].git('rev-parse', base)
        gitIn(d, 'commit', '--allow-empty', '-q', '-m', 'na base')
        gitIn(d, 'checkout', '-q', '-b', `mikoshi/feat/${nome}`)
        writeFileSync(join(d, `${nome}.txt`), `${nome}\n`)
        gitIn(d, 'add', `${nome}.txt`)
        gitIn(d, 'commit', '-q', '-m', `feito em ${nome}`)
        gitIn(d, 'checkout', '-q', base)
      }
      await ate(
        ctx,
        () =>
          REPOS_MULTI.every(
            ({ nome }) =>
              tentarGit(
                m.repos[nome].dir,
                'rev-parse',
                '--verify',
                '-q',
                `refs/heads/mikoshi/feat/${nome}`
              ) === gitIn(repoInst(ctx, nome), 'rev-parse', `mikoshi/feat/${nome}`)
          ),
        'as três branches na VPS'
      )
      for (const { nome, base } of REPOS_MULTI)
        igual(m.repos[nome].git('rev-parse', base), antes[nome], `a base de ${nome} não volta`)
      // o segredo nunca aparece no registro nem no estado do executor
      const todo = [ctx.logs.join('\n'), readFileSync(join(m.estado, 'estado.json'), 'utf8')].join(
        '\n'
      )
      assert.ok(
        !todo.includes(SEGREDO_URL) && !todo.includes(SEGREDO_ARQ),
        'segredo no registro/estado'
      )
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'multi: pedido com pasta fora de projetos/<apelido>/ ou protegido inválido falha o lançamento, sem criar instância',
  async () => {
    const casos = [
      ['pasta fora da casa', { pastaDeA: () => '/etc' }, /casa da VPS/],
      [
        'pasta de outro projeto',
        { pastaDeA: (m) => join(m.vpsHome, 'projetos', 'outro', 'A') },
        /dentro de projetos\/laboratorio/
      ],
      [
        'pasta com ..',
        { pastaDeA: (m) => join(m.vpsHome, 'projetos', 'laboratorio', '..', 'outro') },
        /dentro de projetos\/laboratorio/
      ],
      ['protegido com ..', { protegidosDeA: ['../x'] }, /protegido inválido/],
      ['protegido absoluto', { protegidosDeA: ['/etc/passwd'] }, /protegido inválido/]
    ]
    for (const [rotulo, opcoes, motivo] of casos) {
      const ctx = iniciarMulti(opcoes)
      pedirAt(ctx.m, SLUG_A)
      try {
        await ate(ctx, () => falhasDaFila(ctx.m).length === 1, `a recusa (${rotulo})`)
        const f = JSON.parse(
          readFileSync(join(ctx.m.fila, 'falhas', falhasDaFila(ctx.m)[0]), 'utf8')
        )
        assert.match(f.erro, motivo, `${rotulo}: ${f.erro}`)
        igual([...ctx.d.instancias.keys()], [], `${rotulo}: nada criado`)
      } finally {
        await limpar(ctx)
      }
    }
  }
)

await caso(
  'multi: a configuração antiga segue valendo (texto em branchBase, mapa por caminho, ou nada), sem lista no pedido',
  async () => {
    for (const [branchBase, esperada] of [
      ['main', 'main'],
      [{ 'projetos/laboratorio': 'main' }, 'main'],
      [null, 'main']
    ]) {
      const ctx = iniciarAt(
        { slugs: [SLUG_A] },
        {
          projetos: {
            laboratorio: {
              snapshot: 'mk-lab/pronta',
              repositorios: ['projetos/laboratorio'],
              branchBase
            }
          }
        }
      )
      pedirAt(ctx.m, SLUG_A)
      try {
        await ate(ctx, () => existsSync(vpsAt(ctx.m, SLUG_A, 'pergunta.json')), 'o cartão')
        const s = sessaoAt(ctx, SLUG_A)
        igual(
          s.repositorios.map((r) => [r.rel, r.base]),
          [['projetos/laboratorio', esperada]]
        )
        igual(s.refs['projetos/laboratorio'].base, esperada)
        igual(s.protegidos, {})
        // o que está fora do git desceu como sempre
        assert.ok(
          existsSync(join(ctx.d.casa(nomeAt(SLUG_A)), 'projetos', 'laboratorio', 'fora-do-git.txt'))
        )
      } finally {
        await limpar(ctx)
      }
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// O git remoto a pedido da instância: a ponte pede (`<chave>.acao.json`), o executor executa no clone da VPS e devolve o resultado.
// ---------------------------------------------------------------------------------------------------------------------
const SHA_QUALQUER = 'a'.repeat(40)

await caso('git a pedido núcleo: só as formas do contrato, nomes de ref e tempo limitados', () => {
  const ok = (args, esperado) => {
    const r = interpretarGit(args)
    assert.ok(r.ok, `${args.join(' ')}: ${r.motivo}`)
    for (const [k, v] of Object.entries(esperado)) igual(r[k], v, `${args.join(' ')} -> ${k}`)
  }
  ok(['fetch', 'origin'], { verbo: 'fetch', ref: null })
  ok(['fetch', '-q', 'origin'], { verbo: 'fetch', ref: null })
  ok(['fetch', 'origin', '6.6.1'], { verbo: 'fetch', ref: '6.6.1' })
  ok(['fetch', '-q', 'origin', 'mikoshi/a/b'], { verbo: 'fetch', ref: 'mikoshi/a/b' })
  ok(['fetch', 'origin', '+refs/heads/x:refs/remotes/origin/x'], { verbo: 'fetch', ref: 'x' })
  ok(['ls-remote', '--heads', 'origin'], { verbo: 'ls-remote', ref: null })
  ok(['ls-remote', '--heads', 'origin', 'refs/heads/6.6.1'], { verbo: 'ls-remote' })
  ok(['push', '-u', 'origin', 'mikoshi/x'], { verbo: 'push-u', branch: 'mikoshi/x' })
  ok(['push', 'origin', `${SHA_QUALQUER}:refs/heads/6.6.1`], {
    verbo: 'push-base',
    sha: SHA_QUALQUER,
    base: '6.6.1'
  })
  ok(['push', '--no-verify', 'origin', `${SHA_QUALQUER}:refs/heads/master`], { base: 'master' })
  ok(['push', 'origin', '--delete', 'mikoshi/x'], { verbo: 'push-delete', branch: 'mikoshi/x' })
  ok(['push', '--no-verify', 'origin', '--delete', 'x'], { verbo: 'push-delete' })
  const nao = [
    [],
    ['fetch'],
    ['fetch', 'upstream'],
    ['fetch', '--all'],
    ['fetch', 'origin', '--upload-pack=x'],
    ['fetch', 'origin', 'a..b'],
    ['fetch', 'origin', 'a//b'],
    ['fetch', 'origin', 'a/'],
    ['fetch', 'origin', 'x.lock'],
    ['fetch', 'origin', '-x'],
    ['fetch', 'origin', `+refs/heads/a:refs/remotes/origin/b`],
    ['fetch', 'origin', 'a', 'b'],
    ['fetch', 'origin', 'a'.repeat(202)],
    ['ls-remote', 'origin'],
    ['ls-remote', '--tags', 'origin'],
    ['ls-remote', '--heads', 'upstream'],
    ['push', 'origin', 'x'],
    ['push', '--force', 'origin', 'x'],
    ['push', '-f', 'origin', `${SHA_QUALQUER}:refs/heads/x`],
    ['push', '--force', 'origin', `${SHA_QUALQUER}:refs/heads/x`],
    ['push', 'origin', `+${SHA_QUALQUER}:refs/heads/x`],
    ['push', 'origin', `${SHA_QUALQUER}:refs/tags/x`],
    ['push', 'origin', `abc:refs/heads/x`],
    ['push', '-u', 'origin', '-f'],
    ['push', '-u', 'origin', SHA_QUALQUER],
    ['push', '-u', 'upstream', 'x'],
    ['push', '-u', 'origin', 'a', 'b'],
    ['push', 'origin', '--delete', SHA_QUALQUER],
    ['push', 'origin', '--delete', '--force'],
    ['config', 'user.name', 'x'],
    ['clone', 'x'],
    ['fetch', 'origin', 7],
    'fetch origin',
    null
  ]
  for (const args of nao) assert.ok(!interpretarGit(args).ok, JSON.stringify(args))
  // o tempo: entre 5 s e 10 min; sem número, 60 s
  igual(limitarTimeout(1), 5000)
  igual(limitarTimeout(60_000), 60_000)
  igual(limitarTimeout(99 * 60_000), 10 * 60_000)
  igual(limitarTimeout(undefined), 60_000)
  igual(limitarTimeout('x'), 60_000)
  // o pedido
  const bom = { id: 'abcd1234', tipo: 'git', repositorio: 'projetos/x', args: ['fetch', 'origin'] }
  assert.ok(validarPedidoDeAcao(bom).ok)
  for (const id of ['curto', 'a b c d e f g', 'a'.repeat(65), 'ábcdefgh', 7, undefined])
    assert.ok(!validarPedidoDeAcao({ ...bom, id }).ok, String(id))
  assert.ok(!validarPedidoDeAcao({ ...bom, tipo: 'sh' }).ok)
  assert.ok(!validarPedidoDeAcao({ ...bom, repositorio: '' }).ok)
  assert.ok(!validarPedidoDeAcao(null).ok && !validarPedidoDeAcao([]).ok)
  // só publica branch nascida na atividade
  const p = { base: '6.6.1', inicial: { legado: 'a' }, remotasIniciais: { remota: 'b' } }
  assert.match(motivoDeNaoPublicar({ ...p, branch: '6.6.1' }), /base/)
  assert.match(motivoDeNaoPublicar({ ...p, branch: 'legado' }), /já existia/)
  assert.match(motivoDeNaoPublicar({ ...p, branch: 'remota' }), /já existia/)
  igual(motivoDeNaoPublicar({ ...p, branch: 'nova' }), null)
  igual(motivoDeNaoPublicar({ ...p, branch: 'legado', publicadas: { legado: 'x' } }), null)
  assert.match(motivoDeNaoPublicar({ ...p, branch: '6.6.1', publicadas: { '6.6.1': 'x' } }), /base/)
  // o ok vale por 30 min, e não antes de existir
  assert.ok(aprovacaoVale({ emMs: 1000 }, 1000 + ACAO.APROVACAO_VALE_MS))
  assert.ok(!aprovacaoVale({ emMs: 1000 }, 1001 + ACAO.APROVACAO_VALE_MS))
  assert.ok(!aprovacaoVale({ emMs: 1000 }, 500) && !aprovacaoVale(null, 1))
  // a saída: sem credencial e até 64 KB
  igual(aparar('  fatal: https://u:s@h/x  \n'), 'fatal: https://h/x')
  igual(aparar('x'.repeat(70_000)).length, 64 * 1024)
})

// --- as ferramentas do teste: a ponte falsa pede, o teste faz o papel da ponte lendo o resultado ----------------------------
let seqDeAcao = 0
const acaoArq = (ctx, slug, suf = 'acao.json') => join(sessoesDa(ctx, slug), `${CHAVE}.${suf}`)
/** Grava um pedido no formato do contrato (atômico, como a ponte). Devolve o `id`. */
function pedirAcao(ctx, slug, { repositorio, args, tipo = 'git', timeoutMs = 20_000, id = null }) {
  id ??= `acao-${String(++seqDeAcao).padStart(4, '0')}-teste`
  const arq = acaoArq(ctx, slug)
  writeFileSync(
    `${arq}.tmp`,
    JSON.stringify({ id, em: new Date(ctx.t).toISOString(), tipo, repositorio, args, timeoutMs })
  )
  renameSync(`${arq}.tmp`, arq)
  return id
}
/** Espera o resultado do pedido e o lê como a ponte: depois o apaga. O pedido já tem de ter sumido. */
async function resultadoDeAcao(ctx, slug, id) {
  const arq = acaoArq(ctx, slug, 'acao-resultado.json')
  const e = () => {
    try {
      return JSON.parse(readFileSync(arq, 'utf8')).id === id
    } catch {
      return false
    }
  }
  await ate(ctx, e, `o resultado de ${id}`)
  const r = JSON.parse(readFileSync(arq, 'utf8'))
  rmSync(arq)
  assert.ok(!existsSync(acaoArq(ctx, slug)), 'o pedido some depois do resultado')
  return r
}
const pedir = async (ctx, repo, args, { slug = SLUG_A, ...extra } = {}) =>
  resultadoDeAcao(
    ctx,
    slug,
    pedirAcao(ctx, slug, { repositorio: `projetos/laboratorio/${repo}`, args, ...extra })
  )
/** Outra pessoa empurra um commit para o `origin` (o remoto do cliente) de um repositório. Devolve o sha. */
function outroEmpurra(ctx, repo, branch, arquivo) {
  const dir = mkdtempSync(join(ctx.m.raiz, `outro-${repo}-`))
  execFileSync('git', ['clone', '-q', ctx.m.repos[repo].bare, dir])
  gitIn(dir, 'checkout', '-q', branch)
  writeFileSync(join(dir, arquivo), `de outra pessoa ${arquivo}\n`)
  gitIn(dir, 'add', arquivo)
  gitIn(dir, 'commit', '-q', '-m', `de outra pessoa: ${arquivo}`)
  gitIn(dir, 'push', '-q', 'origin', `HEAD:refs/heads/${branch}`)
  return gitIn(dir, 'rev-parse', 'HEAD')
}
const refsDoOrigin = (ctx, repo) => gitIn(ctx.m.repos[repo].bare, 'for-each-ref', 'refs/heads')
const refsTemporarias = (dir) => gitIn(dir, 'for-each-ref', 'refs/mikoshi')
/** Faz um commit numa branch nova da instância (volta para a base) e devolve o sha. */
function commitNaInstancia(ctx, repo, branch, arquivo = `${branch.replace(/\//g, '_')}.txt`) {
  const d = repoInst(ctx, repo)
  const base = REPOS_MULTI.find((r) => r.nome === repo).base
  gitIn(d, 'checkout', '-q', '-b', branch)
  writeFileSync(join(d, arquivo), `${branch}\n`)
  gitIn(d, 'add', arquivo)
  gitIn(d, 'commit', '-q', '-m', `feito em ${branch}`)
  const sha = gitIn(d, 'rev-parse', 'HEAD')
  gitIn(d, 'checkout', '-q', base)
  return sha
}
/** Um commit SOLTO (em nenhuma branch) em cima da ponta de `origin/<base>` da instância: o que o merge publica. */
function commitSolto(ctx, repo, arquivo = 'merge.txt') {
  const d = repoInst(ctx, repo)
  const base = REPOS_MULTI.find((r) => r.nome === repo).base
  gitIn(d, 'checkout', '-q', '--detach', `refs/remotes/origin/${base}`)
  writeFileSync(join(d, arquivo), 'o merge\n')
  gitIn(d, 'add', arquivo)
  gitIn(d, 'commit', '-q', '-m', 'o merge na base')
  const sha = gitIn(d, 'rev-parse', 'HEAD')
  gitIn(d, 'checkout', '-q', base)
  return sha
}
/** O cartão de merge da ponte (pergunta na instância) chega à VPS pelo espelho. */
async function abrirGateDeMerge(ctx, slug, id) {
  const perg = acaoArq(ctx, slug, 'pergunta.json')
  writeFileSync(`${perg}.tmp`, JSON.stringify({ id, tipo: 'gate-merge', texto: 'merge?' }))
  renameSync(`${perg}.tmp`, perg)
  await ate(
    ctx,
    () => {
      try {
        return JSON.parse(readFileSync(vpsAt(ctx.m, slug, 'pergunta.json'), 'utf8')).id === id
      } catch {
        return false
      }
    },
    'o cartão de merge na VPS'
  )
}
/** A web grava a resposta na VPS (atômica) e o espelho a leva à instância. */
async function responderGate(ctx, slug, resposta) {
  const tmp = join(ctx.m.S, `${chaveAt(slug)}.resposta.json.tmp`)
  writeFileSync(tmp, JSON.stringify(resposta))
  renameSync(tmp, vpsAt(ctx.m, slug, 'resposta.json'))
  await ate(
    ctx,
    () => existsSync(acaoArq(ctx, slug, 'resposta.json')),
    'a resposta do cartão na instância'
  )
  rmSync(acaoArq(ctx, slug, 'resposta.json')) // a ponte consome
  await ate(ctx, () => !existsSync(vpsAt(ctx.m, slug, 'resposta.json')), 'a resposta consumida')
}

await caso(
  'git a pedido: fetch traz para a instância o avanço que outra pessoa empurrou no origin (as três formas); ls-remote devolve a saída',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const iA = repoInst(ctx, 'A')
      const baseDaInstancia = gitIn(iA, 'rev-parse', '6.6.1')
      const novo = outroEmpurra(ctx, 'A', '6.6.1', 'avanco.txt')
      assert.notEqual(novo, baseDaInstancia)
      assert.equal(
        tentarGit(iA, 'cat-file', '-t', novo),
        null,
        'a instância ainda não tem o commit'
      )
      let r = await pedir(ctx, 'A', ['fetch', 'origin', '6.6.1'])
      igual(r.ok, true, r.saida)
      igual(gitIn(iA, 'rev-parse', 'refs/remotes/origin/6.6.1'), novo)
      igual(tentarGit(iA, 'cat-file', '-t', novo), 'commit')
      igual(
        gitIn(ctx.m.repos.A.dir, 'rev-parse', 'refs/remotes/origin/6.6.1'),
        novo,
        'o clone da VPS também'
      )
      igual(gitIn(iA, 'rev-parse', '6.6.1'), baseDaInstancia, 'a base local da instância não anda')
      igual(
        gitIn(ctx.m.repos.A.dir, 'rev-parse', '6.6.1'),
        baseDaInstancia,
        'nem a do clone da VPS'
      )
      assert.match(r.id, /^acao-/)
      assert.ok(Date.parse(r.em) > 0 && typeof r.saida === 'string')
      // `fetch -q origin` (tudo) e a forma com `+refs/heads/<ref>:refs/remotes/origin/<ref>`
      const outro = outroEmpurra(ctx, 'B', '6.6.1', 'avanco-b.txt')
      r = await pedir(ctx, 'B', ['fetch', '-q', 'origin'])
      igual(r.ok, true, r.saida)
      igual(gitIn(repoInst(ctx, 'B'), 'rev-parse', 'refs/remotes/origin/6.6.1'), outro)
      const emC = outroEmpurra(ctx, 'C', 'master', 'avanco-c.txt')
      r = await pedir(ctx, 'C', [
        'fetch',
        '-q',
        'origin',
        '+refs/heads/master:refs/remotes/origin/master'
      ])
      igual(r.ok, true, r.saida)
      igual(gitIn(repoInst(ctx, 'C'), 'rev-parse', 'refs/remotes/origin/master'), emC)
      // um fetch sem novidade também termina bem
      r = await pedir(ctx, 'C', ['fetch', 'origin', 'master'])
      igual(r.ok, true, r.saida)
      // ls-remote: a saída como veio
      r = await pedir(ctx, 'A', ['ls-remote', '--heads', 'origin'])
      igual(r.ok, true)
      assert.ok(r.saida.includes(`${novo}\trefs/heads/6.6.1`), r.saida)
      assert.ok(r.saida.includes('refs/heads/ja-no-remoto'))
      r = await pedir(ctx, 'A', ['ls-remote', '--heads', 'origin', 'refs/heads/6.6.1'])
      assert.ok(
        r.saida.includes(`${novo}\trefs/heads/6.6.1`) && !r.saida.includes('ja-no-remoto'),
        r.saida
      )
      // um fetch que falha (ref que não existe no remoto) volta ok:false com a mensagem do git
      r = await pedir(ctx, 'A', ['fetch', 'origin', 'nao-existe-no-remoto'])
      igual(r.ok, false)
      assert.match(r.saida, /couldn't find remote ref|nao-existe-no-remoto/)
    } finally {
      await limpar(ctx)
    }
  }
)

/** Um commit novo em cima de `deQuem` (branch ou sha) num clone de `origin`, empurrado como `refs/heads/<paraBranch>`. Devolve o sha. */
function empurrarCommitSobre(ctx, repo, deQuem, paraBranch, arquivo) {
  const dir = mkdtempSync(join(ctx.m.raiz, `sobre-${repo}-`))
  execFileSync('git', ['clone', '-q', ctx.m.repos[repo].bare, dir])
  gitIn(dir, 'checkout', '-q', '--detach', deQuem.length === 40 ? deQuem : `origin/${deQuem}`)
  writeFileSync(join(dir, arquivo), `${arquivo}\n`)
  gitIn(dir, 'add', arquivo)
  gitIn(dir, 'commit', '-q', '-m', `commit ${arquivo}`)
  gitIn(dir, 'push', '-q', 'origin', `HEAD:refs/heads/${paraBranch}`)
  return gitIn(dir, 'rev-parse', 'HEAD')
}

await caso(
  'refsDoBundle: lê as refs do cabeçalho do bundle (v2 de verdade, v3 sintético) e devolve null no que não reconhece',
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'mk-refsbundle-'))
    try {
      gitIn(dir, 'init', '-q', '-b', 'main')
      gitIn(dir, 'config', 'user.email', 't@t')
      gitIn(dir, 'config', 'user.name', 't')
      writeFileSync(join(dir, 'a.txt'), 'a\n')
      gitIn(dir, 'add', 'a.txt')
      gitIn(dir, 'commit', '-q', '-m', 'a')
      gitIn(dir, 'update-ref', 'refs/remotes/origin/feat/x', 'HEAD')
      const buf = execFileSync(
        'git',
        ['-C', dir, 'bundle', 'create', '-', 'refs/remotes/origin/feat/x', 'refs/heads/main'],
        { maxBuffer: 1 << 24, stdio: ['ignore', 'pipe', 'ignore'] }
      )
      igual(refsDoBundle(buf), new Set(['refs/remotes/origin/feat/x', 'refs/heads/main']))
      const sha = 'a'.repeat(40)
      const v3 = Buffer.concat([
        Buffer.from(
          `# v3 git bundle\n@object-format=sha1\n-${'b'.repeat(40)} um comentário\n${sha} refs/remotes/origin/6.6.1\n${'c'.repeat(64)} refs/heads/y\n\n`
        ),
        Buffer.from([0, 255, 10, 10, 1, 2])
      ])
      igual(refsDoBundle(v3), new Set(['refs/remotes/origin/6.6.1', 'refs/heads/y']))
      igual(refsDoBundle(Buffer.from('lixo qualquer\n\n')), null)
      igual(
        refsDoBundle(Buffer.from(`# v2 git bundle\n${sha} refs/heads/x\n`)),
        null,
        'sem linha vazia'
      )
      igual(
        refsDoBundle(Buffer.from(`# v2 git bundle\nisto não é ref\n\n`)),
        null,
        'linha fora da forma'
      )
      igual(refsDoBundle(Buffer.alloc(0)), null)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
)

await caso(
  'git a pedido: fetch da base que avançou para um commit que a instância já tinha por outra ref, com outra branch nova, leva as duas refs',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const iA = repoInst(ctx, 'A')
      // 1) a instância recebe `feat/outra` = C1 por um fetch
      const c1 = empurrarCommitSobre(ctx, 'A', '6.6.1', 'feat/outra', 'c1.txt')
      let r = await pedir(ctx, 'A', ['fetch', 'origin', 'feat/outra'])
      igual(r.ok, true, r.saida)
      igual(gitIn(iA, 'rev-parse', 'refs/remotes/origin/feat/outra'), c1)
      // 2) o origin avança a base por fast-forward para o MESMO C1 e ganha `feat/terceira` = C2
      gitIn(ctx.m.repos.A.bare, 'update-ref', 'refs/heads/6.6.1', c1)
      const c2 = empurrarCommitSobre(ctx, 'A', c1, 'feat/terceira', 'c2.txt')
      gitIn(ctx.m.repos.A.dir, 'fetch', '-q', 'origin')
      igual(gitIn(ctx.m.repos.A.dir, 'rev-parse', 'refs/remotes/origin/6.6.1'), c1)
      r = await pedir(ctx, 'A', ['fetch', 'origin', '6.6.1'])
      igual(r.ok, true, r.saida)
      igual(gitIn(iA, 'rev-parse', 'refs/remotes/origin/6.6.1'), c1)
      igual(gitIn(iA, 'rev-parse', 'refs/remotes/origin/feat/terceira'), c2)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'git a pedido: push -u publica branch nova no origin e marca o upstream na instância; recusa a base, a que já existia, a inexistente e o nome inválido',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const iA = repoInst(ctx, 'A')
      const sha = commitNaInstancia(ctx, 'A', 'mikoshi/nova/x')
      let r = await pedir(ctx, 'A', ['push', '-u', 'origin', 'mikoshi/nova/x'])
      igual(r.ok, true, r.saida)
      igual(gitIn(ctx.m.repos.A.bare, 'rev-parse', 'refs/heads/mikoshi/nova/x'), sha)
      igual(gitIn(iA, 'rev-parse', 'refs/remotes/origin/mikoshi/nova/x'), sha)
      igual(gitIn(iA, 'config', 'branch.mikoshi/nova/x.remote'), 'origin')
      igual(gitIn(iA, 'config', 'branch.mikoshi/nova/x.merge'), 'refs/heads/mikoshi/nova/x')
      igual(
        gitIn(ctx.m.repos.A.dir, 'rev-parse', 'refs/heads/mikoshi/nova/x'),
        sha,
        'a VPS recebeu a branch antes do push'
      )
      igual(sessaoAt(ctx, SLUG_A).publicadas['projetos/laboratorio/A']['mikoshi/nova/x'], sha)
      // a mesma branch, depois de mais um commit, publica de novo (foi esta sessão que a publicou)
      gitIn(iA, 'checkout', '-q', 'mikoshi/nova/x')
      writeFileSync(join(iA, 'mais.txt'), 'mais\n')
      gitIn(iA, 'add', 'mais.txt')
      gitIn(iA, 'commit', '-q', '-m', 'mais')
      const sha2 = gitIn(iA, 'rev-parse', 'HEAD')
      gitIn(iA, 'checkout', '-q', '6.6.1')
      r = await pedir(ctx, 'A', ['push', '-u', 'origin', 'mikoshi/nova/x'])
      igual(r.ok, true, r.saida)
      igual(gitIn(ctx.m.repos.A.bare, 'rev-parse', 'refs/heads/mikoshi/nova/x'), sha2)
      // as recusas: o origin não muda
      const antes = refsDoOrigin(ctx, 'A')
      commitNaInstancia(ctx, 'A', 'sem-vps-ainda')
      const recusas = [
        [['push', '-u', 'origin', '6.6.1'], /base do repositório/],
        [['push', '-u', 'origin', 'legado'], /já existia/],
        [['push', '-u', 'origin', 'ja-no-remoto'], /já existia/],
        [['push', '-u', 'origin', 'nao-existe-na-instancia'], /não existe na instância/],
        [['push', '-u', 'origin', 'a..b'], /não é aceita/],
        [['push', '-u', 'origin', 'HEAD'], /HEAD/]
      ]
      for (const [args, motivo] of recusas) {
        r = await pedir(ctx, 'A', args)
        igual(r.ok, false, args.join(' '))
        assert.match(r.saida, motivo, `${args.join(' ')}: ${r.saida}`)
      }
      igual(refsDoOrigin(ctx, 'A'), antes, 'o origin não mudou com as recusas')
      // `legado` e `ja-no-remoto` não se publicam nem em outro repositório da lista: a base de B também
      r = await pedir(ctx, 'B', ['push', '-u', 'origin', '6.6.1'])
      igual(r.ok, false)
    } finally {
      await limpar(ctx)
    }
  }
)

/** Alguém commita na branch FORA da instância, a partir da ponta que o `origin` tem, e publica. Devolve o sha. */
function foraCommitaNaBranch(ctx, repo, branch, arquivo) {
  const dir = mkdtempSync(join(ctx.m.raiz, `fora-${repo}-`))
  execFileSync('git', ['clone', '-q', ctx.m.repos[repo].bare, dir])
  gitIn(dir, 'checkout', '-q', '-b', 'trabalho', `origin/${branch}`)
  writeFileSync(join(dir, arquivo), `feito fora ${arquivo}\n`)
  gitIn(dir, 'add', arquivo)
  gitIn(
    dir,
    '-c',
    'user.name=Dono',
    '-c',
    'user.email=dono@x',
    'commit',
    '-q',
    '-m',
    `resolve ${arquivo}`
  )
  gitIn(dir, 'push', '-q', 'origin', `HEAD:refs/heads/${branch}`)
  return gitIn(dir, 'rev-parse', 'HEAD')
}
/** O dono atualiza o clone da VPS (a ponta do remoto e a branch local), como no dia em que isto aconteceu. */
function vpsAcompanha(ctx, repo, branch, sha) {
  const dir = ctx.m.repos[repo].dir
  gitIn(dir, 'fetch', '-q', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`)
  gitIn(dir, 'update-ref', `refs/heads/${branch}`, sha)
}
/** Mais um commit da própria atividade numa branch que a instância já tem (volta para a base). */
function maisUmNaInstancia(ctx, repo, branch, arquivo) {
  const d = repoInst(ctx, repo)
  const base = REPOS_MULTI.find((r) => r.nome === repo).base
  gitIn(d, 'checkout', '-q', branch)
  writeFileSync(join(d, arquivo), `${arquivo}\n`)
  gitIn(d, 'add', arquivo)
  gitIn(d, 'commit', '-q', '-m', `da atividade: ${arquivo}`)
  const sha = gitIn(d, 'rev-parse', 'HEAD')
  gitIn(d, 'checkout', '-q', base)
  return sha
}

await caso(
  'git a pedido: commit feito fora da instância (clone da VPS e remoto à frente): o push traz o commit, avança a branch da instância, avisa e NÃO publica; na chamada seguinte tudo no mesmo commit e publica',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const iA = repoInst(ctx, 'A')
      const B = 'mikoshi/fora/ambos'
      const dirVps = ctx.m.repos.A.dir
      const sha0 = commitNaInstancia(ctx, 'A', B)
      let r = await pedir(ctx, 'A', ['push', '-u', 'origin', B])
      igual(r.ok, true, r.saida)
      const X = foraCommitaNaBranch(ctx, 'A', B, 'conflito.txt')
      vpsAcompanha(ctx, 'A', B, X)
      assert.notEqual(X, sha0)
      r = await pedir(ctx, 'A', ['push', '-u', 'origin', B])
      igual(r.ok, false)
      assert.match(r.saida, /recebeu 1 commit feito fora desta atividade/)
      assert.match(r.saida, /resolve conflito\.txt/)
      assert.ok(r.saida.includes(X.slice(0, 8)) && r.saida.includes(sha0.slice(0, 8)))
      assert.match(r.saida, /nada foi publicado/)
      igual(gitIn(iA, 'rev-parse', B), X, 'a instância acompanhou')
      igual(
        gitIn(ctx.m.repos.A.bare, 'rev-parse', `refs/heads/${B}`),
        X,
        'o origin segue como estava'
      )
      igual(sessaoAt(ctx, SLUG_A).publicadas['projetos/laboratorio/A'][B], sha0, 'não publicou')
      igual(refsTemporarias(iA), '', 'sem ref temporária na instância')
      igual(refsTemporarias(dirVps), '', 'nem na VPS')
      // a mesma chamada de novo: instância, VPS e remoto no mesmo commit, e o push passa
      r = await pedir(ctx, 'A', ['push', '-u', 'origin', B])
      igual(r.ok, true, r.saida)
      igual(sessaoAt(ctx, SLUG_A).publicadas['projetos/laboratorio/A'][B], X)
      // e a atividade segue: um commit dela em cima do de fora publica por avanço rápido
      const Y = maisUmNaInstancia(ctx, 'A', B, 'depois.txt')
      r = await pedir(ctx, 'A', ['push', '-u', 'origin', B])
      igual(r.ok, true, r.saida)
      igual(gitIn(ctx.m.repos.A.bare, 'rev-parse', `refs/heads/${B}`), Y)
      igual(gitIn(dirVps, 'rev-parse', `refs/heads/${B}`), Y)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'git a pedido: só o remoto à frente (o clone da VPS atrás): o push avança a instância e avisa; na chamada seguinte a devolução leva a VPS ao mesmo commit e publica',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const iA = repoInst(ctx, 'A')
      const B = 'mikoshi/fora/remoto'
      const dirVps = ctx.m.repos.A.dir
      const sha0 = commitNaInstancia(ctx, 'A', B)
      let r = await pedir(ctx, 'A', ['push', '-u', 'origin', B])
      igual(r.ok, true, r.saida)
      const X = foraCommitaNaBranch(ctx, 'A', B, 'so-remoto.txt')
      igual(gitIn(dirVps, 'rev-parse', `refs/heads/${B}`), sha0, 'a VPS ficou atrás')
      r = await pedir(ctx, 'A', ['push', '-u', 'origin', B])
      igual(r.ok, false)
      assert.match(r.saida, /recebeu 1 commit feito fora desta atividade/)
      igual(gitIn(iA, 'rev-parse', B), X)
      igual(gitIn(dirVps, 'rev-parse', `refs/heads/${B}`), sha0, 'a VPS só anda na devolução')
      igual(gitIn(iA, 'rev-parse', `refs/remotes/origin/${B}`), X, 'a ponta do remoto na instância')
      r = await pedir(ctx, 'A', ['push', '-u', 'origin', B])
      igual(r.ok, true, r.saida)
      igual(gitIn(dirVps, 'rev-parse', `refs/heads/${B}`), X, 'a devolução levou a VPS ao commit')
      igual(gitIn(ctx.m.repos.A.bare, 'rev-parse', `refs/heads/${B}`), X)
      igual(sessaoAt(ctx, SLUG_A).publicadas['projetos/laboratorio/A'][B], X)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'git a pedido: commit só no clone da VPS (o origin não o tem): vai para a instância por ref temporária (que some) e o push seguinte o publica',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const iA = repoInst(ctx, 'A')
      const B = 'mikoshi/fora/so-vps'
      const dirVps = ctx.m.repos.A.dir
      const sha0 = commitNaInstancia(ctx, 'A', B)
      let r = await pedir(ctx, 'A', ['push', '-u', 'origin', B])
      igual(r.ok, true, r.saida)
      // um commit-filho feito direto no clone da VPS, sem push
      const X = gitIn(
        dirVps,
        '-c',
        'user.name=Dono',
        '-c',
        'user.email=dono@x',
        'commit-tree',
        `${sha0}^{tree}`,
        '-p',
        sha0,
        '-m',
        'na VPS'
      )
      gitIn(dirVps, 'update-ref', `refs/heads/${B}`, X)
      r = await pedir(ctx, 'A', ['push', '-u', 'origin', B])
      igual(r.ok, false)
      assert.match(r.saida, /recebeu 1 commit feito fora desta atividade/)
      assert.match(r.saida, /na VPS/)
      igual(gitIn(iA, 'rev-parse', B), X)
      igual(refsTemporarias(iA), '')
      igual(refsTemporarias(dirVps), '')
      igual(gitIn(ctx.m.repos.A.bare, 'rev-parse', `refs/heads/${B}`), sha0, 'o origin não mudou')
      r = await pedir(ctx, 'A', ['push', '-u', 'origin', B])
      igual(r.ok, true, r.saida)
      igual(gitIn(ctx.m.repos.A.bare, 'rev-parse', `refs/heads/${B}`), X)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'git a pedido: a branch divergiu do que foi feito fora: recusa com os dois shas e os commits de fora, a ponta do remoto chega à instância e nada muda; o avanço direto de quem não é ancestral é recusado',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const iA = repoInst(ctx, 'A')
      const B = 'mikoshi/fora/divergiu'
      const sha0 = commitNaInstancia(ctx, 'A', B)
      let r = await pedir(ctx, 'A', ['push', '-u', 'origin', B])
      igual(r.ok, true, r.saida)
      const X = foraCommitaNaBranch(ctx, 'A', B, 'de-fora.txt')
      const Y = maisUmNaInstancia(ctx, 'A', B, 'da-atividade.txt')
      r = await pedir(ctx, 'A', ['push', '-u', 'origin', B])
      igual(r.ok, false)
      assert.match(r.saida, /divergiu/)
      assert.ok(r.saida.includes(X) && r.saida.includes(Y), r.saida)
      assert.match(r.saida, /resolve de-fora\.txt/)
      assert.match(r.saida, new RegExp(`git merge origin/${B}`))
      assert.match(r.saida, /Nada foi publicado/)
      igual(gitIn(iA, 'rev-parse', B), Y, 'a branch da instância não anda')
      igual(gitIn(iA, 'rev-parse', `refs/remotes/origin/${B}`), X, 'a ponta do remoto chegou')
      igual(gitIn(ctx.m.repos.A.bare, 'rev-parse', `refs/heads/${B}`), X)
      igual(sessaoAt(ctx, SLUG_A).publicadas['projetos/laboratorio/A'][B], sha0)
      // a operação da instância nunca avança o que não é avanço rápido, e confere a entrada
      const s = sessaoAt(ctx, SLUG_A)
      const rel = 'projetos/laboratorio/A'
      const av = await ctx.exe.instS(s, 'avancar-branch', { repo: rel, branch: B, para: X })
      igual(av.ok, false)
      assert.match(av.erro, /não é avanço rápido/)
      igual(gitIn(iA, 'rev-parse', B), Y)
      await assert.rejects(
        ctx.exe.instS(s, 'avancar-branch', { repo: rel, branch: B, para: 'HEAD' }),
        /inválido|código/
      )
      // juntar (o que a fase faz) e chamar de novo: agora publica
      gitIn(iA, 'checkout', '-q', B)
      gitIn(
        iA,
        '-c',
        'user.name=A',
        '-c',
        'user.email=a@x',
        'merge',
        '-q',
        '--no-edit',
        `origin/${B}`
      )
      const Z = gitIn(iA, 'rev-parse', 'HEAD')
      gitIn(iA, 'checkout', '-q', '6.6.1')
      r = await pedir(ctx, 'A', ['push', '-u', 'origin', B])
      igual(r.ok, true, r.saida)
      igual(gitIn(ctx.m.repos.A.bare, 'rev-parse', `refs/heads/${B}`), Z)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'git a pedido: árvore suja na branch em uso: recusa com o motivo exato e sem mexer; limpa, o avanço é por merge --ff-only e a árvore acompanha',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const iA = repoInst(ctx, 'A')
      const B = 'mikoshi/fora/suja'
      const sha0 = commitNaInstancia(ctx, 'A', B)
      let r = await pedir(ctx, 'A', ['push', '-u', 'origin', B])
      igual(r.ok, true, r.saida)
      const X = foraCommitaNaBranch(ctx, 'A', B, 'de-fora.txt')
      // a Arquiteta está na branch, com arquivo rastreado mudado
      gitIn(iA, 'checkout', '-q', B)
      const arq = `${B.replace(/\//g, '_')}.txt`
      writeFileSync(join(iA, arq), 'mudei e não commitei\n')
      r = await pedir(ctx, 'A', ['push', '-u', 'origin', B])
      igual(r.ok, false)
      assert.match(r.saida, /árvore de trabalho tem mudança em arquivo rastreado/)
      assert.ok(r.saida.includes(arq), r.saida)
      assert.match(r.saida, /a instância não mudou/)
      igual(gitIn(iA, 'rev-parse', B), sha0)
      igual(readFileSync(join(iA, arq), 'utf8'), 'mudei e não commitei\n')
      igual(gitIn(ctx.m.repos.A.bare, 'rev-parse', `refs/heads/${B}`), X)
      // arquivo NÃO rastreado não impede
      gitIn(iA, 'checkout', '-q', '--', arq)
      writeFileSync(join(iA, 'solto.txt'), 'não rastreado\n')
      r = await pedir(ctx, 'A', ['push', '-u', 'origin', B])
      igual(r.ok, false)
      assert.match(r.saida, /recebeu 1 commit feito fora desta atividade/)
      igual(gitIn(iA, 'rev-parse', 'HEAD'), X)
      igual(gitIn(iA, 'rev-parse', B), X)
      assert.ok(existsSync(join(iA, 'de-fora.txt')), 'a árvore de trabalho acompanhou')
      igual(gitIn(iA, 'status', '--porcelain', '--untracked-files=no'), '')
      gitIn(iA, 'checkout', '-q', '6.6.1')
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'git a pedido: sem conseguir conferir o remoto (fetch falha por outro motivo que branch ausente): recusa e não publica; branch que o remoto não tem segue o caminho de sempre',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const B = 'mikoshi/fora/rede'
      const dirVps = ctx.m.repos.A.dir
      const sha0 = commitNaInstancia(ctx, 'A', B)
      let r = await pedir(ctx, 'A', ['push', '-u', 'origin', B])
      igual(r.ok, true, r.saida)
      const url = gitIn(dirVps, 'remote', 'get-url', 'origin')
      gitIn(dirVps, 'remote', 'set-url', 'origin', join(ctx.m.raiz, 'nao-existe.git'))
      const Y = maisUmNaInstancia(ctx, 'A', B, 'rede.txt')
      r = await pedir(ctx, 'A', ['push', '-u', 'origin', B])
      igual(r.ok, false)
      assert.match(r.saida, /não deu para conferir no remoto/)
      assert.match(r.saida, /nada foi publicado/)
      igual(gitIn(ctx.m.repos.A.bare, 'rev-parse', `refs/heads/${B}`), sha0)
      gitIn(dirVps, 'remote', 'set-url', 'origin', url)
      r = await pedir(ctx, 'A', ['push', '-u', 'origin', B])
      igual(r.ok, true, r.saida)
      igual(gitIn(ctx.m.repos.A.bare, 'rev-parse', `refs/heads/${B}`), Y)
      // branch publicada e depois apagada no remoto: o fetch diz "não achei a ref" e isso NÃO é falha
      gitIn(ctx.m.repos.A.bare, 'update-ref', '-d', `refs/heads/${B}`)
      const Z = maisUmNaInstancia(ctx, 'A', B, 'rede2.txt')
      r = await pedir(ctx, 'A', ['push', '-u', 'origin', B])
      igual(r.ok, true, r.saida)
      igual(gitIn(ctx.m.repos.A.bare, 'rev-parse', `refs/heads/${B}`), Z)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'git a pedido: push na base só com o ok do Jean visto pelo executor (pergunta gate-merge e resposta aprovada no espelho); sem ok, outra base, ok vencido, ok falso ou de outra origem: recusado e o origin não muda',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const iA = repoInst(ctx, 'A')
      const base0 = gitIn(ctx.m.repos.A.bare, 'rev-parse', 'refs/heads/6.6.1')
      const vpsBase0 = gitIn(ctx.m.repos.A.dir, 'rev-parse', 'refs/heads/6.6.1')
      // o commit do merge NÃO está em nenhuma branch da instância
      const sha = commitSolto(ctx, 'A')
      assert.equal(gitIn(iA, 'branch', '--contains', sha, '--format=%(refname:short)'), '')
      const pushBase = (sha, base = '6.6.1', extra = []) => [
        'push',
        ...extra,
        'origin',
        `${sha}:refs/heads/${base}`
      ]
      // 1. sem nenhum cartão
      let r = await pedir(ctx, 'A', pushBase(sha))
      igual(r.ok, false)
      assert.match(r.saida, /precisa do ok do Jean no cartão de merge/)
      igual(gitIn(ctx.m.repos.A.bare, 'rev-parse', 'refs/heads/6.6.1'), base0)
      // 2. a ponte (ou um agente) escreve uma resposta falsa DENTRO da instância: não prova nada
      writeFileSync(
        acaoArq(ctx, SLUG_A, 'resposta.json'),
        JSON.stringify({ id: 'gm-falso-0001', aprovado: true })
      )
      await ate(ctx, () => true, 'um ciclo')
      r = await pedir(ctx, 'A', pushBase(sha))
      assert.match(r.saida, /precisa do ok do Jean/)
      rmSync(acaoArq(ctx, SLUG_A, 'resposta.json'), { force: true })
      // 3. cartão visto, mas as respostas que NÃO são o ok do Jean
      await abrirGateDeMerge(ctx, SLUG_A, 'gm-0001-aaaa')
      for (const resposta of [
        { id: 'gm-0001-aaaa', texto: 'devolvido', aprovado: false },
        { id: 'gm-0001-aaaa', texto: 'ok do dublê', aprovado: true, respondidoPor: 'duble' },
        { id: 'gm-0001-aaaa', texto: 'ok do chat', aprovado: true, respondidoPor: 'chat' },
        { id: 'gm-0001-aaaa', texto: 'venceu o prazo', aprovado: true, respondidoPor: 'prazo' },
        { id: 'gm-9999-outro', texto: 'de outro cartão', aprovado: true }
      ]) {
        await responderGate(ctx, SLUG_A, resposta)
        igual(sessaoAt(ctx, SLUG_A).aprovMerge, null, JSON.stringify(resposta))
        r = await pedir(ctx, 'A', pushBase(sha))
        assert.match(r.saida, /precisa do ok do Jean/, JSON.stringify(resposta))
      }
      igual(gitIn(ctx.m.repos.A.bare, 'rev-parse', 'refs/heads/6.6.1'), base0)
      // 4. o ok do Jean (a web grava `{ id, texto, aprovado: true }`)
      await responderGate(ctx, SLUG_A, {
        id: 'gm-0001-aaaa',
        texto: 'Aprovado pela tela.',
        aprovado: true
      })
      igual(sessaoAt(ctx, SLUG_A).aprovMerge.id, 'gm-0001-aaaa')
      // 4a. outra base que não a do repositório
      r = await pedir(ctx, 'A', pushBase(sha, 'master'))
      igual(r.ok, false)
      assert.match(r.saida, /não é a base/)
      // 4b. o push de verdade, com um sha que não está em nenhuma branch
      r = await pedir(ctx, 'A', pushBase(sha, '6.6.1', ['--no-verify']))
      igual(r.ok, true, r.saida)
      igual(gitIn(ctx.m.repos.A.bare, 'rev-parse', 'refs/heads/6.6.1'), sha)
      igual(gitIn(ctx.m.repos.A.dir, 'rev-parse', 'refs/remotes/origin/6.6.1'), sha)
      igual(gitIn(iA, 'rev-parse', 'refs/remotes/origin/6.6.1'), sha)
      igual(
        gitIn(ctx.m.repos.A.dir, 'rev-parse', 'refs/heads/6.6.1'),
        vpsBase0,
        'refs/heads/<base> do clone da VPS não é tocada'
      )
      igual(gitIn(iA, 'rev-parse', '6.6.1'), vpsBase0, 'nem a da instância')
      igual(refsTemporarias(ctx.m.repos.A.dir), '', 'sem ref temporária na VPS')
      igual(refsTemporarias(iA), '', 'sem ref temporária na instância')
      // 4d. sem força: outra pessoa avança o origin e o merge velho é recusado como o git o recusa, sem mexer em nada
      const alheio = outroEmpurra(ctx, 'A', '6.6.1', 'alheio.txt')
      const velho = commitSolto(ctx, 'A', 'velho.txt') // em cima do `origin/6.6.1` que a instância conhece (sha), não do alheio
      r = await pedir(ctx, 'A', pushBase(velho))
      igual(r.ok, false)
      assert.match(r.saida, /rejected|non-fast-forward|fetch first|failed to push/i, r.saida)
      igual(
        gitIn(ctx.m.repos.A.bare, 'rev-parse', 'refs/heads/6.6.1'),
        alheio,
        'o origin ficou com o commit alheio'
      )
      igual(refsTemporarias(ctx.m.repos.A.dir), '', 'a ref temporária some também na falha (VPS)')
      igual(refsTemporarias(iA), '', 'e na instância')
      // 5. o ok vence em 30 min
      ctx.t += ACAO.APROVACAO_VALE_MS + 60_000
      const antes = refsDoOrigin(ctx, 'A')
      r = await pedir(ctx, 'A', pushBase(velho))
      igual(r.ok, false)
      assert.match(r.saida, /precisa do ok do Jean/)
      igual(refsDoOrigin(ctx, 'A'), antes)
      // 6. um cartão de merge NOVO também desfaz o ok do anterior
      ctx.t -= ACAO.APROVACAO_VALE_MS // de volta ao prazo: o ok de gm-0001 vale de novo
      igual(sessaoAt(ctx, SLUG_A).aprovMerge.id, 'gm-0001-aaaa')
      await abrirGateDeMerge(ctx, SLUG_A, 'gm-0002-bbbb')
      igual(sessaoAt(ctx, SLUG_A).aprovMerge, null, 'cartão novo, ok novo')
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'git a pedido: --delete só da branch que ESTA sessão publicou; o que já existia no origin fica',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const iA = repoInst(ctx, 'A')
      commitNaInstancia(ctx, 'A', 'mikoshi/apagar')
      let r = await pedir(ctx, 'A', ['push', '-u', 'origin', 'mikoshi/apagar'])
      igual(r.ok, true, r.saida)
      assert.ok(refsDoOrigin(ctx, 'A').includes('refs/heads/mikoshi/apagar'))
      // as que ela não publicou: a que já existia no origin e uma que nem existe
      for (const b of ['ja-no-remoto', 'legado', '6.6.1', 'qualquer-outra']) {
        r = await pedir(ctx, 'A', ['push', 'origin', '--delete', b])
        igual(r.ok, false, b)
        assert.match(r.saida, /não foi publicada por esta atividade/, b)
      }
      assert.ok(refsDoOrigin(ctx, 'A').includes('refs/heads/ja-no-remoto'))
      r = await pedir(ctx, 'A', ['push', '--no-verify', 'origin', '--delete', 'mikoshi/apagar'])
      igual(r.ok, true, r.saida)
      assert.ok(!refsDoOrigin(ctx, 'A').includes('mikoshi/apagar'))
      igual(
        tentarGit(iA, 'rev-parse', '--verify', '-q', 'refs/remotes/origin/mikoshi/apagar'),
        null
      )
      igual(
        tentarGit(
          ctx.m.repos.A.dir,
          'rev-parse',
          '--verify',
          '-q',
          'refs/remotes/origin/mikoshi/apagar'
        ),
        null
      )
      // depois de apagada deixou de ser "publicada": apagar de novo é recusado
      r = await pedir(ctx, 'A', ['push', 'origin', '--delete', 'mikoshi/apagar'])
      igual(r.ok, false)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'git a pedido: forma fora da lista, tipo que não é git, repositório fora da lista e pedido mal formado são recusados; o auxiliar da VPS valida de novo',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const antes = refsDoOrigin(ctx, 'A')
      const formas = [
        ['push', '--force', 'origin', 'x'],
        ['push', 'origin', 'x'],
        ['push', '-f', 'origin', 'x'],
        ['push', 'origin', `+${SHA_QUALQUER}:refs/heads/6.6.1`],
        ['fetch', 'upstream'],
        ['fetch', 'origin', '--upload-pack=touch /tmp/x'],
        ['fetch', 'origin', 'a..b'],
        ['ls-remote', '--tags', 'origin'],
        ['config', 'user.name', 'x'],
        ['clone', 'https://exemplo.invalid/x.git'],
        ['push', '-u', 'origin', 'x', '--force']
      ]
      for (const args of formas) {
        const r = await pedir(ctx, 'A', args)
        igual(r.ok, false, args.join(' '))
        assert.match(r.saida, /não é aceita/, args.join(' '))
      }
      let r = await resultadoDeAcao(
        ctx,
        SLUG_A,
        pedirAcao(ctx, SLUG_A, {
          repositorio: 'projetos/laboratorio/A',
          args: ['fetch', 'origin'],
          tipo: 'sh'
        })
      )
      igual(r.ok, false)
      assert.match(r.saida, /só "git"/)
      for (const repositorio of [
        'projetos/laboratorio',
        'projetos/laboratorio/D',
        'projetos/laboratorio/A/docs',
        '../../etc',
        'projetos/outro/A',
        '/etc'
      ]) {
        r = await resultadoDeAcao(
          ctx,
          SLUG_A,
          pedirAcao(ctx, SLUG_A, { repositorio, args: ['fetch', 'origin'] })
        )
        igual(r.ok, false, repositorio)
        assert.match(r.saida, /não é um dos desta atividade/, repositorio)
      }
      // o pedido tem `id` mas não é um objeto de ação (sem repositório): o resultado diz o motivo, com o mesmo id
      writeFileSync(
        `${acaoArq(ctx, SLUG_A)}.tmp`,
        JSON.stringify({ id: 'sem-repo-0001', tipo: 'git' })
      )
      renameSync(`${acaoArq(ctx, SLUG_A)}.tmp`, acaoArq(ctx, SLUG_A))
      r = await resultadoDeAcao(ctx, SLUG_A, 'sem-repo-0001')
      igual(r.ok, false)
      // a segunda validação, lá na VPS: o auxiliar recusa a forma, o repositório fora do projeto e o apelido com cara de caminho
      const direto = (extra) =>
        ctx.exe.vpsOp('git-remoto', {
          repo: 'projetos/laboratorio/A',
          apelido: 'laboratorio',
          args: ['fetch', 'origin'],
          timeoutMs: 5000,
          ...extra
        })
      igual((await direto({ args: ['push', '--force', 'origin', 'x'] })).ok, false)
      igual((await direto({ args: ['fetch', 'origin', '--upload-pack=x'] })).ok, false)
      igual((await direto({})).ok, true)
      for (const extra of [
        { repo: 'projetos/outro/A' },
        { repo: 'projetos/laboratorio/../outro/A' },
        { repo: 'projetos/laboratorio/A/.git' },
        { repo: '/etc' },
        { apelido: '../laboratorio' },
        { apelido: 'outro' }
      ])
        await assert.rejects(direto(extra), /vps git-remoto: código 2/, JSON.stringify(extra))
      await assert.rejects(
        ctx.exe.vpsOp('definir-refs', {
          repo: 'projetos/laboratorio/A',
          apelido: 'laboratorio',
          refs: { 'refs/heads/6.6.1': SHA_QUALQUER }
        }),
        /código 2/
      )
      await assert.rejects(
        ctx.exe.instS(sessaoAt(ctx, SLUG_A), 'definir-refs', {
          repo: 'projetos/laboratorio/A',
          refs: { 'refs/heads/6.6.1': null }
        }),
        /código 2/
      )
      igual(refsDoOrigin(ctx, 'A'), antes)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'git a pedido: o mesmo id não executa de novo (regrava o mesmo resultado); a URL com credencial nunca aparece no resultado nem no registro',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      commitNaInstancia(ctx, 'A', 'mikoshi/uma-vez')
      const id = pedirAcao(ctx, SLUG_A, {
        repositorio: 'projetos/laboratorio/A',
        args: ['push', '-u', 'origin', 'mikoshi/uma-vez']
      })
      const r1 = await resultadoDeAcao(ctx, SLUG_A, id)
      igual(r1.ok, true, r1.saida)
      const conta = () => ctx.d.ops.filter((o) => o.op === 'git-remoto').length
      const n1 = conta()
      pedirAcao(ctx, SLUG_A, {
        repositorio: 'projetos/laboratorio/A',
        args: ['push', '-u', 'origin', 'mikoshi/uma-vez'],
        id
      })
      const r2 = await resultadoDeAcao(ctx, SLUG_A, id)
      igual(r2, r1, 'o mesmo resultado, sem executar')
      igual(conta(), n1, 'nenhum git remoto a mais')
      // sobrevive a um executor novo sobre o mesmo estado
      const exe2 = novoExecutor(ctx.m, ctx.d, () => ctx.t, { logs: ctx.logs, cfg: cfgMulti(ctx.m) })
      igual(exe2.estado.sessoes[chaveAt(SLUG_A)].acao.id, id)
      // credencial: o clone da VPS de C passa a apontar para uma URL com usuário:senha@ que não conecta
      ctx.m.repos.C.git(
        'remote',
        'set-url',
        'origin',
        `https://usuario:${SEGREDO_URL}@127.0.0.1:9/x.git`
      )
      const r3 = await pedir(ctx, 'C', ['ls-remote', '--heads', 'origin'], { timeoutMs: 8000 })
      igual(r3.ok, false)
      assert.ok(!r3.saida.includes(SEGREDO_URL), r3.saida)
      const todo = [
        ctx.logs.join('\n'),
        readFileSync(join(ctx.m.estado, 'estado.json'), 'utf8')
      ].join('\n')
      assert.ok(!todo.includes(SEGREDO_URL), 'segredo no registro/estado')
      // toda ação entra no registro: sessão, repositório, verbo, alvo e o resultado
      assert.ok(
        ctx.logs.some((l) =>
          /at-.*: git a pedido push-u projetos\/laboratorio\/A mikoshi\/uma-vez: ok$/.test(l)
        ),
        ctx.logs.filter((l) => /git a pedido/.test(l)).join('\n')
      )
      assert.ok(ctx.logs.some((l) => /git a pedido ls-remote projetos\/laboratorio\/C -: /.test(l)))
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'git a pedido: uma ação lenta de uma sessão não trava as outras; duas sessões não fazem git remoto no mesmo clone ao mesmo tempo',
  async () => {
    const ctx = iniciarMulti({ slugs: [SLUG_A, SLUG_B] })
    const { d } = ctx
    try {
      pedirAt(ctx.m, SLUG_A)
      pedirAt(ctx.m, SLUG_B)
      await ate(
        ctx,
        () =>
          [SLUG_A, SLUG_B].every(
            (x) => sessaoAt(ctx, x)?.fase === 'ativa' && sessaoAt(ctx, x)?.ponteDePe
          ),
        'as duas sessões ativas'
      )
      await ate(ctx, () => true, 'um ciclo')
      d.lento.remotoA = 1500
      // A pede um fetch do repositório A (lento, 1,5 s)
      const idA = pedirAcao(ctx, SLUG_A, {
        repositorio: 'projetos/laboratorio/A',
        args: ['fetch', 'origin']
      })
      const t0 = Date.now()
      const lenta = ctx.exe.ciclo()
      while (!d.ops.some((o) => o.op === 'git-remoto')) await dormir(10)
      // B pede um ls-remote de OUTRO repositório: sai enquanto A ainda está parada na ação lenta
      const idB = pedirAcao(ctx, SLUG_B, {
        repositorio: 'projetos/laboratorio/B',
        args: ['ls-remote', '--heads', 'origin']
      })
      const arqB = acaoArq(ctx, SLUG_B, 'acao-resultado.json')
      while (!existsSync(arqB) && Date.now() - t0 < 1400) {
        await ctx.exe.ciclo()
        await dormir(20)
      }
      assert.ok(existsSync(arqB), 'B respondida enquanto A ainda estava lenta')
      assert.ok(ctx.exe.ocupadas.has(chaveAt(SLUG_A)), 'A ainda em andamento')
      igual(JSON.parse(readFileSync(arqB, 'utf8')).id, idB)
      rmSync(arqB)
      await lenta
      igual((await resultadoDeAcao(ctx, SLUG_A, idA)).ok, true)
      // agora o MESMO clone: A faz outro fetch lento e B pede um ls-remote do repositório A: B só roda depois de A terminar
      const idA2 = pedirAcao(ctx, SLUG_A, {
        repositorio: 'projetos/laboratorio/A',
        args: ['fetch', '-q', 'origin']
      })
      const lenta2 = ctx.exe.ciclo()
      const noA = () => d.ops.filter((o) => o.op === 'git-remoto' && o.args.repo.endsWith('/A'))
      while (noA().length < 2) await dormir(10)
      const idB2 = pedirAcao(ctx, SLUG_B, {
        repositorio: 'projetos/laboratorio/A',
        args: ['ls-remote', '--heads', 'origin']
      })
      await resultadoDeAcao(ctx, SLUG_B, idB2)
      await lenta2
      await resultadoDeAcao(ctx, SLUG_A, idA2)
      const ops = noA()
      const iLs = ops.findIndex((o) => o.args.args[0] === 'ls-remote')
      assert.ok(iLs >= 1)
      const fetchAntes = ops[iLs - 1]
      assert.ok(fetchAntes.args.args[0] === 'fetch' && fetchAntes.fim, 'o fetch lento terminou')
      assert.ok(
        ops[iLs].ini >= fetchAntes.fim,
        `o ls-remote de B começou (${ops[iLs].ini}) antes de o fetch de A terminar (${fetchAntes.fim})`
      )
    } finally {
      await limpar(ctx)
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// O CONTRATO com o código de verdade dos dois lados: quem grava o pedido é o módulo REAL da ponte (`src/main/gitPorProcuracao.ts`,
// empacotado na hora, num processo filho porque a espera dele é síncrona) e quem atende é a classe REAL do executor.
// ---------------------------------------------------------------------------------------------------------------------
const RAIZ_DO_CONTRATO = mkdtempSync(join(tmpdir(), 'mk-executor-contrato-'))
raizesDestaRodada.add(RAIZ_DO_CONTRATO)
process.on('exit', () => rmSync(RAIZ_DO_CONTRATO, { recursive: true, force: true }))
const MODULO_DA_PONTE = join(RAIZ_DO_CONTRATO, 'gitPorProcuracao.mjs')
const FILHO_DA_PONTE = join(RAIZ_DO_CONTRATO, 'filho.mjs')
buildSync({
  entryPoints: [fileURLToPath(new URL('../src/main/gitPorProcuracao.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  external: EXTERNOS_DE_TESTE,
  outfile: MODULO_DA_PONTE,
  logLevel: 'error'
})
// O filho chama a função SEM as opções de teste (nem `casa`, nem `esperaMs`): o `homedir()` e a espera são os de produção.
writeFileSync(
  FILHO_DA_PONTE,
  `import { gitPorProcuracao } from './gitPorProcuracao.mjs'
const [pasta, args, timeoutMs] = process.argv.slice(2)
const r = gitPorProcuracao(pasta, JSON.parse(args), { timeoutMs: Number(timeoutMs) })
process.stdout.write(JSON.stringify(r))
`
)
const temposDoContrato = []
/** Um pedido de git pela ponte de verdade, com o executor atendendo pelos ciclos da suíte. Devolve `{ ok, saida, ms }`. */
async function viaPonte(ctx, repo, args, { timeoutMs = 20_000, slug = SLUG_A } = {}) {
  const casa = ctx.d.casa(nomeAt(slug))
  const t0 = Date.now()
  const filho = spawn(
    process.execPath,
    [
      FILHO_DA_PONTE,
      join(casa, 'projetos', 'laboratorio', repo),
      JSON.stringify(args),
      String(timeoutMs)
    ],
    {
      env: {
        ...process.env,
        HOME: casa,
        MIKOSHI_ACAO_BASE: join(casa, 'mikoshi-ponte', 'sessoes', CHAVE)
      },
      stdio: ['ignore', 'pipe', 'pipe']
    }
  )
  ctx.d.procs.add(filho)
  const partes = []
  const erros = []
  filho.stdout.on('data', (x) => partes.push(x))
  filho.stderr.on('data', (x) => erros.push(x))
  let codigo = null
  filho.on('close', (c) => (codigo = c ?? -1))
  await ate(ctx, () => codigo !== null, `o filho da ponte (${args.join(' ')})`)
  const ms = Date.now() - t0
  assert.equal(codigo, 0, Buffer.concat(erros).toString('utf8'))
  const r = JSON.parse(Buffer.concat(partes).toString('utf8'))
  temposDoContrato.push([`${repo} ${args.slice(0, 3).join(' ')}`, ms])
  return { ...r, ms }
}

await caso(
  'contrato: pela ponte de verdade, fetch traz o avanço do origin, ls-remote (com refs/heads/) devolve a saída, push -u publica e push --delete apaga',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const iA = repoInst(ctx, 'A')
      const novo = outroEmpurra(ctx, 'A', '6.6.1', 'contrato.txt')
      let r = await viaPonte(ctx, 'A', ['fetch', 'origin', '6.6.1'])
      igual(r.ok, true, r.saida)
      igual(gitIn(iA, 'rev-parse', 'refs/remotes/origin/6.6.1'), novo)
      igual(tentarGit(iA, 'cat-file', '-t', novo), 'commit')
      r = await viaPonte(ctx, 'A', ['ls-remote', '--heads', 'origin', 'refs/heads/6.6.1'])
      igual(r.ok, true, r.saida)
      assert.ok(r.saida.includes(`${novo}\trefs/heads/6.6.1`), r.saida)
      r = await viaPonte(ctx, 'A', ['ls-remote', '--heads', 'origin', 'mikoshi/ainda-nao-existe'])
      igual([r.ok, r.saida], [true, ''], 'sem a branch no origin: ok e saída vazia')
      const sha = commitNaInstancia(ctx, 'A', 'mikoshi/contrato')
      r = await viaPonte(ctx, 'A', ['push', '-u', 'origin', 'mikoshi/contrato'])
      igual(r.ok, true, r.saida)
      igual(gitIn(ctx.m.repos.A.bare, 'rev-parse', 'refs/heads/mikoshi/contrato'), sha)
      igual(gitIn(iA, 'config', 'branch.mikoshi/contrato.remote'), 'origin')
      r = await viaPonte(ctx, 'A', [
        'push',
        '--no-verify',
        'origin',
        '--delete',
        'mikoshi/contrato'
      ])
      igual(r.ok, true, r.saida)
      assert.ok(!refsDoOrigin(ctx, 'A').includes('mikoshi/contrato'))
      // um fetch que o git recusa volta ok:false com a mensagem dele, e a ponte não trava
      r = await viaPonte(ctx, 'A', ['fetch', 'origin', 'nao-existe-no-remoto'])
      igual(r.ok, false)
      // forma que o contrato não aceita: o erro do executor volta pela ponte
      r = await viaPonte(ctx, 'A', ['push', '--force', 'origin', 'x'])
      igual(r.ok, false)
      assert.match(r.saida, /não é aceita/)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'contrato: pela ponte de verdade, o push na base volta ok:false com a frase do ok do Jean sem a aprovação, e ok:true com a pergunta gate-merge e a resposta aprovada passando pelo espelho',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const base0 = gitIn(ctx.m.repos.A.bare, 'rev-parse', 'refs/heads/6.6.1')
      const sha = commitSolto(ctx, 'A', 'contrato-merge.txt')
      const args = ['push', '--no-verify', 'origin', `${sha}:refs/heads/6.6.1`]
      let r = await viaPonte(ctx, 'A', args, { timeoutMs: 300_000 })
      igual(r.ok, false)
      assert.match(r.saida, /o merge na base precisa do ok do Jean no cartão de merge/)
      igual(gitIn(ctx.m.repos.A.bare, 'rev-parse', 'refs/heads/6.6.1'), base0, 'o origin não mudou')
      await abrirGateDeMerge(ctx, SLUG_A, 'gm-contrato-0001')
      await responderGate(ctx, SLUG_A, {
        id: 'gm-contrato-0001',
        texto: 'Aprovado pela tela.',
        aprovado: true
      })
      r = await viaPonte(ctx, 'A', args, { timeoutMs: 300_000 })
      igual(r.ok, true, r.saida)
      igual(gitIn(ctx.m.repos.A.bare, 'rev-parse', 'refs/heads/6.6.1'), sha, 'o origin avançou')
      igual(refsTemporarias(ctx.m.repos.A.dir), '')
      igual(refsTemporarias(repoInst(ctx, 'A')), '')
      const linhas = temposDoContrato.map(([n, ms]) => `${n}: ${ms} ms`)
      console.log(`   · tempos do pedido (filho da ponte, ciclo da suíte): ${linhas.join(' | ')}`)
    } finally {
      await limpar(ctx)
      rmSync(RAIZ_DO_CONTRATO, { recursive: true, force: true })
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// A ficha de acessos SINTÉTICA: um dublê do script da ponte (`ficha-para-instancia.mjs`) imprime cada forma do contrato.
// ---------------------------------------------------------------------------------------------------------------------
const FICHA_SECRETA = 'FICHA-SECRETA-NAO-LOGAR'
const FICHA_MD = `# Acessos de laboratorio\n\n- deploy: autonomo\n- identidade: sim\n${FICHA_SECRETA} ação\n`
const SCRIPT_DA_FICHA = `
import { readFileSync, writeFileSync } from 'node:fs'
const [apelido, flag, casa] = process.argv.slice(2)
const dir = casa + '/mikoshi-ponte/'
writeFileSync(dir + 'ficha-args.txt', [apelido, flag, casa].join('|'))
const modo = readFileSync(dir + 'ficha-modo.txt', 'utf8').trim()
const md = ${JSON.stringify(FICHA_MD)}
console.log('ruído antes: só a ÚLTIMA linha vale')
if (modo === 'falha') process.exit(1)
const resumo = { tipo: 'web', deploy: 'autonomo', identidade: true }
const formas = {
  ok: { estado: 'ok', markdown: md, resumo },
  ausente: { estado: 'ausente' },
  invalida: { estado: 'invalida', motivo: 'MOTIVO-MARCADO-NAO-LOGAR {json torto' },
  grande: { estado: 'ok', markdown: 'x'.repeat(8193) + '${FICHA_SECRETA}', resumo },
  nul: { estado: 'ok', markdown: 'a\\u0000b ${FICHA_SECRETA}', resumo },
  vazio: { estado: 'ok', markdown: '  \\n', resumo },
  naotexto: { estado: 'ok', markdown: 42, resumo },
  'nomes-ok': { estado: 'ok', markdown: md, resumo, nomes: { prefixosDoBanco: ['HML_', 'DEV_1'], vpn: { tipo: 'openvpn', ligarNaAtividade: true } } },
  'nomes-sem-vpn': { estado: 'ok', markdown: md, resumo, nomes: { prefixosDoBanco: ['HML_'] } },
  'nomes-vpn-nenhuma': { estado: 'ok', markdown: md, resumo, nomes: { prefixosDoBanco: ['HML_'], vpn: { tipo: 'nenhuma', ligarNaAtividade: false } } },
  'nomes-sem-ficha': { estado: 'ok', markdown: '  \\n', resumo, nomes: { prefixosDoBanco: ['HML_'], vpn: { tipo: 'wireguard', ligarNaAtividade: false } } },
  'nomes-chave-a-mais': { estado: 'ok', markdown: md, resumo, nomes: { prefixosDoBanco: ['HML_'], senha: 'NOME-MARCADO' } },
  'nomes-prefixo-ruim': { estado: 'ok', markdown: md, resumo, nomes: { prefixosDoBanco: ['hml_NOME-MARCADO'] } },
  'nomes-lista-grande': { estado: 'ok', markdown: md, resumo, nomes: { prefixosDoBanco: Array.from({ length: 21 }, (_, i) => 'P' + i + '_') } },
  'nomes-vpn-ruim': { estado: 'ok', markdown: md, resumo, nomes: { prefixosDoBanco: ['HML_'], vpn: { tipo: 'openvpn', ligarNaAtividade: 'sim', x: 1 } } },
  'nomes-lixo': { estado: 'ok', markdown: md, resumo, nomes: 'NOME-MARCADO' }
}
if (modo === 'lixo') console.log('isto não é json ${FICHA_SECRETA}')
else console.log(JSON.stringify(formas[modo]))
`
const acessosDaInstancia = (ctx) => join(ctx.d.casa(nomeAt(SLUG_A)), 'acessos')
const arquivosDe = (raiz) => {
  const r = []
  const anda = (dir, pre) => {
    if (!existsSync(dir)) return
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const c = pre ? `${pre}/${e.name}` : e.name
      r.push(c + (e.isDirectory() ? '/' : ''))
      if (e.isDirectory()) anda(join(dir, e.name), c)
    }
  }
  anda(raiz, '')
  return r.sort()
}
/** Mundo multi com o dublê do script (ou sem ele) e uma "imagem" que já traz `acessos/` cheio (inclusive uma ficha de verdade). */
function iniciarComFicha(modo, { script = true } = {}) {
  const ctx = iniciarMulti()
  const ponte = join(ctx.m.vpsHome, 'mikoshi-ponte')
  if (script) {
    writeFileSync(join(ponte, 'ficha-para-instancia.mjs'), SCRIPT_DA_FICHA)
    writeFileSync(join(ponte, 'ficha-modo.txt'), modo)
  }
  ctx.d.gancho.plantar = (casa) => {
    for (const [c, t] of [
      ['acessos/laboratorio/ACESSOS.md', 'FICHA-DE-VERDADE-NA-IMAGEM\n'],
      ['acessos/laboratorio/extra.txt', 'x'],
      ['acessos/_contas/conta.txt', 'senha'],
      ['acessos/vpn/v.conf', 'vpn'],
      ['acessos/bin/x.sh', 'x']
    ]) {
      mkdirSync(join(casa, c, '..'), { recursive: true })
      writeFileSync(join(casa, c), t)
    }
  }
  return ctx
}
const semFichaNoRegistro = (ctx) => {
  const todo = [ctx.logs.join('\n'), readFileSync(join(ctx.m.estado, 'estado.json'), 'utf8')].join(
    '\n'
  )
  assert.ok(
    !todo.includes(FICHA_SECRETA) &&
      !todo.includes('FICHA-DE-VERDADE') &&
      !todo.includes('MOTIVO-MARCADO'),
    'conteúdo da ficha (ou o motivo do validador) no registro'
  )
}

await caso(
  'ficha: estado ok grava a ficha sintética com o conteúdo exato (arquivo 600, pasta 700) e some todo o resto de acessos/ (inclusive uma ficha de verdade e _contas, vpn, bin da imagem)',
  async () => {
    const ctx = iniciarComFicha('ok')
    try {
      await lancarMulti(ctx)
      const arq = join(acessosDaInstancia(ctx), 'laboratorio', 'ACESSOS.md')
      igual(readFileSync(arq, 'utf8'), FICHA_MD)
      igual(statSync(arq).mode & 0o777, 0o600)
      igual(statSync(join(acessosDaInstancia(ctx), 'laboratorio')).mode & 0o777, 0o700)
      igual(statSync(acessosDaInstancia(ctx)).mode & 0o777, 0o700)
      igual(arquivosDe(acessosDaInstancia(ctx)), ['laboratorio/', 'laboratorio/ACESSOS.md'])
      // o script recebeu o apelido e a casa da VPS, como no contrato
      igual(
        readFileSync(join(ctx.m.vpsHome, 'mikoshi-ponte', 'ficha-args.txt'), 'utf8'),
        `laboratorio|--home|${ctx.m.vpsReal}`
      )
      semFichaNoRegistro(ctx)
      assert.ok(ctx.logs.some((l) => /ficha de acessos sintética gravada/.test(l)))
      igual(sessaoAt(ctx, SLUG_A).fase, 'ativa')
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'ficha: ausente, inválida, sem script, script que sai com código 1, JSON ilegível e markdown fora do padrão (8 KB, NUL, vazio, não texto) não gravam nada, apagam o que a imagem trouxe e o lançamento segue',
  async () => {
    const formas = [
      ['ausente', {}, /ausente/, false],
      [
        'invalida',
        {},
        /invalida; a atividade roda sem ficha \(o motivo está na ficha, na VPS\)$/,
        true
      ],
      ['sem-script', { script: false }, /sem-script/, true],
      ['falha', {}, /falhou; a atividade roda sem ficha \(o script saiu com código 1\)/, true],
      ['lixo', {}, /ilegivel/, true],
      ['grande', {}, /markdown-fora-do-padrao; a atividade roda sem ficha \(passa de 8 KB\)/, true],
      [
        'nul',
        {},
        /markdown-fora-do-padrao; a atividade roda sem ficha \(tem caractere NUL\)/,
        true
      ],
      ['vazio', {}, /markdown-fora-do-padrao/, true],
      ['naotexto', {}, /markdown-fora-do-padrao/, true]
    ]
    for (const [modo, opcoes, padrao] of formas) {
      const ctx = iniciarComFicha(modo, opcoes)
      try {
        await lancarMulti(ctx)
        igual(arquivosDe(acessosDaInstancia(ctx)), [], `${modo}: nada em acessos/`)
        assert.ok(!existsSync(join(acessosDaInstancia(ctx), 'laboratorio', 'ACESSOS.md')), modo)
        igual(sessaoAt(ctx, SLUG_A).fase, 'ativa', `${modo}: o lançamento seguiu`)
        const linha = ctx.logs.find((l) => /ficha de acessos/.test(l))
        assert.ok(linha && padrao.test(linha), `${modo}: ${linha}`)
        semFichaNoRegistro(ctx)
      } finally {
        await limpar(ctx)
      }
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// As DECISÕES REGISTRADAS do dono do projeto descem junto com a ficha (cada uma independente da outra).
// ---------------------------------------------------------------------------------------------------------------------
const DECISAO_MARCADA = 'DECISAO-MARCADA-NAO-LOGAR'
const DECISOES_3 = {
  decisoes: [
    {
      id: 'a',
      texto: `Atividade de desenvolvimento não tem QA; o teste é depois do merge ${DECISAO_MARCADA}`,
      desde: '2026-12-01'
    },
    { id: 'b', texto: 'Merge só com cartão', desde: '2026-12-02', extra: { aninhado: [1, 2] } },
    { texto: 'Sem id', desde: '' }
  ]
}
/** Planta o `decisoes.json` na "VPS" de mentira (texto cru, para poder plantar JSON torto) e devolve o caminho. */
function plantarDecisoes(ctx, conteudo, { link = false } = {}) {
  const dir = join(ctx.m.vpsHome, 'acessos', 'laboratorio')
  mkdirSync(dir, { recursive: true })
  const arq = join(dir, 'decisoes.json')
  if (link) {
    // um json BOM fora da pasta do projeto, com o link apontando para ele: o link não pode valer
    const fora = join(ctx.m.vpsHome, 'fora-da-ficha.json')
    writeFileSync(fora, conteudo)
    symlinkSync(fora, arq)
  } else writeFileSync(arq, conteudo)
  return arq
}
const semDecisaoNoRegistro = (ctx) => {
  const todo = [ctx.logs.join('\n'), readFileSync(join(ctx.m.estado, 'estado.json'), 'utf8')].join(
    '\n'
  )
  assert.ok(!todo.includes(DECISAO_MARCADA), 'texto de uma decisão no registro do executor')
}

await caso(
  'decisões: válido com 3 decisões e ficha ok grava os dois arquivos na instância (decisões iguais, arquivo 600), só o número no registro e o resto de acessos/ continua sumindo (inclusive _contas da imagem)',
  async () => {
    const ctx = iniciarComFicha('ok')
    try {
      // arquivo com espaços e quebra: o que desce é o JSON reserializado
      plantarDecisoes(ctx, JSON.stringify(DECISOES_3, null, 4) + '\n')
      await lancarMulti(ctx)
      const dir = join(acessosDaInstancia(ctx), 'laboratorio')
      igual(arquivosDe(acessosDaInstancia(ctx)), [
        'laboratorio/',
        'laboratorio/ACESSOS.md',
        'laboratorio/decisoes.json'
      ])
      igual(JSON.parse(readFileSync(join(dir, 'decisoes.json'), 'utf8')), DECISOES_3)
      igual(readFileSync(join(dir, 'decisoes.json'), 'utf8'), JSON.stringify(DECISOES_3))
      igual(statSync(join(dir, 'decisoes.json')).mode & 0o777, 0o600)
      igual(statSync(join(dir, 'ACESSOS.md')).mode & 0o777, 0o600)
      igual(statSync(dir).mode & 0o777, 0o700)
      igual(readFileSync(join(dir, 'ACESSOS.md'), 'utf8'), FICHA_MD)
      assert.ok(
        ctx.logs.some((l) => /decisões registradas do projeto: 3 desceram/.test(l)),
        ctx.logs.join('\n')
      )
      semDecisaoNoRegistro(ctx)
      semFichaNoRegistro(ctx)
      igual(sessaoAt(ctx, SLUG_A).fase, 'ativa')
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'decisões: válido SEM ficha (script ausente) deixa só o decisoes.json; ficha ok sem decisões deixa só o ACESSOS.md',
  async () => {
    const ctx = iniciarComFicha('ausente')
    try {
      plantarDecisoes(ctx, JSON.stringify(DECISOES_3))
      await lancarMulti(ctx)
      igual(arquivosDe(acessosDaInstancia(ctx)), ['laboratorio/', 'laboratorio/decisoes.json'])
      igual(
        JSON.parse(
          readFileSync(join(acessosDaInstancia(ctx), 'laboratorio', 'decisoes.json'), 'utf8')
        ),
        DECISOES_3
      )
      semDecisaoNoRegistro(ctx)
      igual(sessaoAt(ctx, SLUG_A).fase, 'ativa')
    } finally {
      await limpar(ctx)
    }
    const ctx2 = iniciarComFicha('ok')
    try {
      await lancarMulti(ctx2)
      igual(arquivosDe(acessosDaInstancia(ctx2)), ['laboratorio/', 'laboratorio/ACESSOS.md'])
      assert.ok(ctx2.logs.some((l) => /decisões registradas do projeto: ausente/.test(l)))
      igual(sessaoAt(ctx2, SLUG_A).fase, 'ativa')
    } finally {
      await limpar(ctx2)
    }
  }
)

await caso(
  'decisões: JSON torto, forma errada ([] e decisoes que não é lista), mais de 256 KB e link simbólico não descem nada, o lançamento segue e o texto não vai ao registro nem ao estado',
  async () => {
    const grande = JSON.stringify({
      decisoes: [{ texto: DECISAO_MARCADA + 'x'.repeat(256 * 1024) }]
    })
    const formas = [
      ['torto', `{ "decisoes": [ { "texto": "${DECISAO_MARCADA}" `, {}, /invalido/],
      ['lista na raiz', JSON.stringify([{ texto: DECISAO_MARCADA }]), {}, /invalido/],
      ['decisoes string', JSON.stringify({ decisoes: DECISAO_MARCADA }), {}, /invalido/],
      ['decisoes objeto', JSON.stringify({ decisoes: { texto: DECISAO_MARCADA } }), {}, /invalido/],
      ['grande', grande, {}, /grande-demais/],
      ['link', JSON.stringify(DECISOES_3), { link: true }, /invalido/]
    ]
    for (const [rotulo, conteudo, opcoes, padrao] of formas) {
      const ctx = iniciarComFicha('ok')
      try {
        plantarDecisoes(ctx, conteudo, opcoes)
        await lancarMulti(ctx)
        igual(
          arquivosDe(acessosDaInstancia(ctx)),
          ['laboratorio/', 'laboratorio/ACESSOS.md'],
          rotulo
        )
        igual(sessaoAt(ctx, SLUG_A).fase, 'ativa', `${rotulo}: o lançamento seguiu`)
        const linha = ctx.logs.find((l) => /decisões registradas do projeto/.test(l))
        assert.ok(linha && padrao.test(linha) && /roda sem elas/.test(linha), `${rotulo}: ${linha}`)
        semDecisaoNoRegistro(ctx)
      } finally {
        await limpar(ctx)
      }
    }
  }
)

// --- histórico com pastas inteiras (filtradas), extras e fatos de ambiente ------------------------------------------------
/** Uma pasta de backlog `nome` com `atividade.json` do apelido e os arquivos dados (caminho -> texto ou Buffer). */
const pastaCom = (m, nome, json, arquivos = {}) => {
  const dir = join(m.vpsHome, 'backlog', nome)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'atividade.json'), JSON.stringify({ apelido: 'laboratorio', ...json }))
  for (const [c, t] of Object.entries(arquivos)) {
    mkdirSync(join(dir, c, '..'), { recursive: true })
    writeFileSync(join(dir, c), t)
  }
  return dir
}
/** O vínculo real da atividade com a task: `tasks/<apelido>/<id>/task.json` com `atividades[]` (o `atividade.json` não tem campo de task). */
const ligarTask = (m, id, atividades) => {
  const dir = join(m.vpsHome, 'tasks', 'laboratorio', id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'task.json'), JSON.stringify({ id, atividades }))
}
const iniciarMultiCfg = (extraProjeto) => {
  const m = montarMundoMulti()
  const d = criarDubles(m)
  const logs = []
  const ctx = { t: Date.parse('2026-12-18T10:00:00Z'), logs, m, d, snaps: {} }
  const cfg = cfgMulti(m, {
    projetos: {
      laboratorio: {
        snapshot: 'mk-lab/pronta',
        cpu: 2,
        memoria: '1GiB',
        protegidos: { 'projetos/laboratorio/C': ['.env'] },
        ...extraProjeto
      }
    }
  })
  ctx.exe = novoExecutor(m, d, () => ctx.t, { logs, cfg })
  return ctx
}
const backlogDaInstancia = (ctx, ...p) => join(ctx.d.casa(nomeAt(SLUG_A)), 'backlog', ...p)
const soArquivos = (raiz) => arquivosDe(raiz).filter((c) => !c.endsWith('/'))
const comOrigem = (m, origem) =>
  writeFileSync(
    join(m.vpsHome, 'atividades', SLUG_A, 'atividade.json'),
    JSON.stringify({
      apelido: 'laboratorio',
      slug: SLUG_A,
      estado: 'recebida',
      origem: { slug: origem }
    })
  )

await caso(
  'histórico inteiro: a pasta da cadeia e as da mesma task (pelo task.json) descem sem node_modules, .git, sessão, prompts, observações, link, arquivo grande, basename protegido e nome proibido; a de outra task não',
  async () => {
    const ctx = iniciarMultiCfg({ historico: { n: 1 } })
    const { m } = ctx
    const kit = {
      'historico.md': 'h',
      'SPEC.md': 's',
      'extra.txt': 'fica',
      'provas/kit/run.php': '<?php',
      'provas/xml/ex.xml': '<a/>',
      // o PROTEGIDO do pedido (app/config/config.php de A) copiado em `provas/` com outro caminho: o basename o pega
      'provas/core-depois/app/config/config.php': 'SEGREDO-DA-COPIA',
      'provas/node_modules/pacote/index.js': 'x',
      'provas/.git/config': 'x',
      'provas/.env': 'SEGREDO',
      'provas/.env.local': 'SEGREDO',
      'provas/chave.pem': 'SEGREDO',
      'provas/id_rsa': 'SEGREDO',
      'provas/captura.har': 'SEGREDO',
      'provas/storageState.json': 'SEGREDO',
      'segredos.env': 'SEGREDO',
      'sessao.jsonl': '{}',
      'prompts/p.txt': 'p',
      'observacoes/o.md': 'o',
      'provas/grande.bin': ''
    }
    const dir = pastaCom(m, 'laboratorio-orig-kit', { concluidaEm: '2026-10-01T10:00:00Z' }, kit)
    truncateSync(join(dir, 'provas', 'grande.bin'), 65 * 1024 * 1024) // esparso: só o lstat vê o tamanho
    symlinkSync(join(dir, 'provas', 'kit', 'run.php'), join(dir, 'provas', 'link-arq'))
    symlinkSync(join(dir, 'provas', 'kit'), join(dir, 'provas', 'link-dir'))
    pastaCom(
      m,
      'laboratorio-task-a',
      { concluidaEm: '2026-12-10T10:00:00Z' },
      { 'provas/x.txt': 'a' }
    )
    pastaCom(
      m,
      'laboratorio-task-b',
      { concluidaEm: '2026-12-05T10:00:00Z' },
      { 'provas/y.txt': 'b' }
    )
    pastaCom(
      m,
      'laboratorio-solta',
      { concluidaEm: '2026-12-16T10:00:00Z' },
      { 'provas/z.txt': 'fora da task', 'extra.txt': 'e' }
    )
    ligarTask(m, '22589', [SLUG_A, 'laboratorio-task-b', 'laboratorio-task-a'])
    ligarTask(m, '22590', ['outra', 'laboratorio-solta'])
    comOrigem(m, 'laboratorio-orig-kit')
    try {
      await lancarMulti(ctx)
      igual(soArquivos(backlogDaInstancia(ctx, 'laboratorio-orig-kit')), [
        'SPEC.md',
        'atividade.json',
        'extra.txt',
        'historico.md',
        'provas/kit/run.php',
        'provas/xml/ex.xml'
      ])
      igual(soArquivos(backlogDaInstancia(ctx, 'laboratorio-task-a')), [
        'atividade.json',
        'provas/x.txt'
      ])
      igual(soArquivos(backlogDaInstancia(ctx, 'laboratorio-task-b')), [
        'atividade.json',
        'provas/y.txt'
      ])
      // a mais recente do apelido (n: 1) vem só pelos cinco arquivos; não é da task
      igual(soArquivos(backlogDaInstancia(ctx, 'laboratorio-solta')), ['atividade.json'])
      assert.ok(
        ctx.logs.some((l) =>
          /histórico desceu: 4 pasta\(s\), 3 inteira\(s\) \(\d+ MB\), 0 resumida\(s\) por teto, 11 arquivo\(s\) fora por regra/.test(
            l
          )
        ),
        ctx.logs.join('\n')
      )
      // nenhum rastro de segredo nem de caminho de arquivo protegido no registro, e nenhum na instância
      const todo = ctx.logs.join('\n')
      assert.ok(!todo.includes('config.php') && !todo.includes('SEGREDO'), todo)
      igual(acharTexto(join(ctx.d.casa(nomeAt(SLUG_A)), 'backlog'), 'SEGREDO'), [])
      igual(sessaoAt(ctx, SLUG_A).fase, 'ativa')
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'histórico inteiro: o teto manda a pasta que não cabe INTEIRA para os cinco arquivos e a menor da fila ainda entra',
  async () => {
    const ctx = iniciarMultiCfg({ historico: { n: 1, tetoMb: 1 } })
    const { m } = ctx
    pastaCom(
      m,
      'laboratorio-orig-grande',
      { concluidaEm: '2026-10-01T10:00:00Z' },
      { 'SPEC.md': 's', 'provas/dados.bin': Buffer.alloc(2 * 1024 * 1024, 1) }
    )
    pastaCom(
      m,
      'laboratorio-task-a',
      { concluidaEm: '2026-12-10T10:00:00Z' },
      { 'provas/x.txt': 'a' }
    )
    ligarTask(m, '1', [SLUG_A, 'laboratorio-task-a'])
    comOrigem(m, 'laboratorio-orig-grande')
    try {
      await lancarMulti(ctx)
      igual(soArquivos(backlogDaInstancia(ctx, 'laboratorio-orig-grande')), [
        'SPEC.md',
        'atividade.json'
      ])
      igual(soArquivos(backlogDaInstancia(ctx, 'laboratorio-task-a')), [
        'atividade.json',
        'provas/x.txt'
      ])
      assert.ok(
        ctx.logs.some((l) =>
          /histórico desceu: .*1 inteira\(s\).*1 resumida\(s\) por teto/.test(l)
        ),
        ctx.logs.join('\n')
      )
      assert.ok(ctx.logs.some((l) => /resumidas por teto: laboratorio-orig-grande/.test(l)))
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'histórico inteiro: a mesma task vem do task.json que contém a atividade e, sem ele, do número no slug; k limita; k = 0 (ou sem o campo) mantém só os cinco arquivos',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A] })
    const { m } = ctx
    const lab = (nome, em) =>
      pastaCom(m, nome, { slug: nome, concluidaEm: em }, { 'provas/k.txt': nome, 'extra.txt': 'e' })
    lab('laboratorio-t1', '2026-12-10T10:00:00Z')
    lab('laboratorio-t2', '2026-12-12T10:00:00Z')
    lab('laboratorio-t3', '2026-12-14T10:00:00Z')
    lab('laboratorio-t4', '2026-12-16T10:00:00Z')
    lab('laboratorio-outra', '2026-12-17T10:00:00Z')
    ligarTask(m, '9', [SLUG_A, 'laboratorio-t1', 'laboratorio-t3', 'laboratorio-t4'])
    ligarTask(m, '10', ['qualquer', 'laboratorio-t2']) // outra task: não conta
    try {
      const pelaTask = await ctx.exe.vpsOp('historico', {
        apelido: 'laboratorio',
        slug: SLUG_A,
        n: 1,
        inteiras: 2,
        tetoMb: 10,
        protegidos: []
      })
      igual(
        pelaTask.resumo.inteiras.map((i) => i.pasta),
        ['laboratorio-t4', 'laboratorio-t3']
      )
      assert.ok(pelaTask.arquivos.includes('laboratorio-t4/provas/k.txt'))
      assert.ok(!pelaTask.arquivos.includes('laboratorio-t1/provas/k.txt'), 'k = 2 corta a t1')
      assert.ok(!pelaTask.arquivos.some((a) => a.includes('laboratorio-t2/provas')))
      // a mais recente do apelido (n: 1) é de outra task: só os cinco arquivos
      assert.ok(!pelaTask.arquivos.includes('laboratorio-outra/extra.txt'))
      for (const sem of [{ inteiras: 0 }, {}]) {
        const antigo = await ctx.exe.vpsOp('historico', {
          apelido: 'laboratorio',
          slug: SLUG_A,
          n: 2,
          ...sem
        })
        assert.ok(antigo.arquivos.every((a) => TODOS_OS_ARQUIVOS.includes(a.split('/')[1])))
        igual(antigo.resumo.inteiras, [])
      }
      // a reserva: sem task.json, o `-task-<n>-` do slug da atividade
      rmSync(join(m.vpsHome, 'tasks'), { recursive: true, force: true })
      lab('laboratorio-task-77-a', '2026-12-05T10:00:00Z')
      lab('laboratorio-task-77-b', '2026-12-06T10:00:00Z')
      lab('laboratorio-task-88-c', '2026-12-18T10:00:00Z')
      const pelaReserva = await ctx.exe.vpsOp('historico', {
        apelido: 'laboratorio',
        slug: 'lab-task-77-nova',
        n: 1,
        inteiras: 5,
        tetoMb: 10,
        protegidos: []
      })
      igual(
        pelaReserva.resumo.inteiras.map((i) => i.pasta),
        ['laboratorio-task-77-b', 'laboratorio-task-77-a']
      )
      assert.ok(!pelaReserva.arquivos.includes('laboratorio-task-88-c/provas/k.txt'))
    } finally {
      await limpar(ctx)
    }
  }
)

/** Uma pasta de referência na VPS (fora do projeto) com o que deve e o que não deve descer. */
const plantarExtra = (m, rel = 'projetos/rein/analise') => {
  const dir = join(m.vpsHome, rel)
  for (const [c, t] of Object.entries({
    'leia-me.md': 'ref',
    'sub/dados.csv': '1,2',
    'node_modules/x/index.js': 'x',
    '.git/config': 'x',
    '.env': 'SEGREDO',
    'config.php': 'SEGREDO-PROTEGIDO'
  })) {
    mkdirSync(join(dir, c, '..'), { recursive: true })
    writeFileSync(join(dir, c), t)
  }
  symlinkSync(join(dir, 'leia-me.md'), join(dir, 'atalho.md'))
  return dir
}

await caso(
  'extras: a pasta de referência desce para o mesmo caminho, filtrada; o que é inválido ou sobrepõe um repositório é recusado e registrado, e a atividade nasce mesmo assim',
  async () => {
    const ctx = iniciarMultiCfg({
      extras: [
        'projetos/rein/analise',
        '../fora',
        '/etc',
        'docs/x',
        'projetos/.oculto/x',
        'projetos/a/../b',
        'projetos/laboratorio/A/docs',
        'projetos/rein/ausente'
      ]
    })
    plantarExtra(ctx.m)
    try {
      await lancarMulti(ctx)
      const raiz = join(ctx.d.casa(nomeAt(SLUG_A)), 'projetos', 'rein', 'analise')
      igual(soArquivos(raiz), ['leia-me.md', 'sub/dados.csv'])
      assert.ok(
        ctx.logs.some((l) =>
          /extras desceram: 1 pasta\(s\), 2 arquivo\(s\) \(0 MB\), 3 arquivo\(s\) fora por regra/.test(
            l
          )
        ),
        ctx.logs.join('\n')
      )
      const recusados = ctx.logs.filter((l) => /extras: .* recusado/.test(l))
      igual(recusados.length, 6, recusados.join('\n'))
      assert.ok(
        ctx.logs.some((l) => /projetos\/rein\/ausente não desceu \(ausente na VPS\)/.test(l))
      )
      igual(acharTexto(join(ctx.d.casa(nomeAt(SLUG_A)), 'projetos', 'rein'), 'SEGREDO'), [])
      igual(sessaoAt(ctx, SLUG_A).fase, 'ativa')
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'extras: o auxiliar da VPS recusa absoluto, `..`, fora de projetos/ e realpath que foge; o teto próprio deixa de fora o extra que não cabe e leva o menor',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A] })
    const { m } = ctx
    plantarExtra(m)
    mkdirSync(join(m.vpsHome, 'fora-de-projetos'), { recursive: true })
    writeFileSync(join(m.vpsHome, 'fora-de-projetos', 'segredo.txt'), 'x')
    symlinkSync(join(m.vpsHome, 'fora-de-projetos'), join(m.vpsHome, 'projetos', 'rein', 'fuga'))
    mkdirSync(join(m.vpsHome, 'projetos', 'rein', 'grande'), { recursive: true })
    writeFileSync(
      join(m.vpsHome, 'projetos', 'rein', 'grande', 'g.bin'),
      Buffer.alloc(2 * 1024 * 1024)
    )
    try {
      const r = await ctx.exe.vpsOp('extras', {
        caminhos: [
          '/etc',
          'projetos/../x',
          'projetos/rein/../../x',
          'outro/analise',
          'projetos',
          'projetos/.oculto',
          'projetos/rein/fuga',
          'projetos/rein/grande',
          'projetos/rein/analise'
        ],
        tetoMb: 1,
        protegidos: ['config.php']
      })
      igual(
        r.itens.map((i) => [i.caminho, i.estado]),
        [
          ['/etc', 'invalido'],
          ['projetos/../x', 'invalido'],
          ['projetos/rein/../../x', 'invalido'],
          ['outro/analise', 'invalido'],
          ['projetos', 'invalido'],
          ['projetos/.oculto', 'invalido'],
          ['projetos/rein/fuga', 'invalido'],
          ['projetos/rein/grande', 'teto'],
          ['projetos/rein/analise', 'ok']
        ]
      )
      igual(r.arquivos.sort(), [
        'projetos/rein/analise/leia-me.md',
        'projetos/rein/analise/sub/dados.csv'
      ])
      igual(r.fora, { protegido: 1, proibido: 1, tamanho: 0, link: 1 })
    } finally {
      await limpar(ctx)
    }
  }
)

const FATOS_TEXTO = '# Fatos\n- teste05 aceita cidade pelo nome (2026-12-10, medido)\n'
const plantarFatos = (m, { link = true } = {}) => {
  const memoria = join(
    m.vpsHome,
    '.claude',
    'projects',
    '-home-jean-projetos-laboratorio',
    'memory'
  )
  mkdirSync(memoria, { recursive: true })
  mkdirSync(join(m.vpsHome, 'claude', 'laboratorio'), { recursive: true })
  const alvo = join(memoria, 'fatos-de-ambiente.md')
  writeFileSync(alvo, FATOS_TEXTO)
  const caminho = join(m.vpsHome, 'claude', 'laboratorio', 'fatos-de-ambiente.md')
  if (link) symlinkSync(alvo, caminho)
  else writeFileSync(caminho, FATOS_TEXTO)
}

await caso(
  'fatos de ambiente: o link da VPS para a memória (ou o arquivo comum) desce como ARQUIVO COMUM 600, e o registro leva só o tamanho, nunca o texto',
  async () => {
    for (const link of [true, false]) {
      const ctx = iniciarMulti()
      plantarFatos(ctx.m, { link })
      try {
        await lancarMulti(ctx)
        const arq = join(
          ctx.d.casa(nomeAt(SLUG_A)),
          'claude',
          'laboratorio',
          'fatos-de-ambiente.md'
        )
        assert.ok(lstatSync(arq).isFile() && !lstatSync(arq).isSymbolicLink())
        igual(readFileSync(arq, 'utf8'), FATOS_TEXTO)
        igual(statSync(arq).mode & 0o777, 0o600)
        const linha = ctx.logs.find((l) => /fatos de ambiente/.test(l))
        assert.match(linha, new RegExp(`ok, ${Buffer.byteLength(FATOS_TEXTO)} byte`))
        assert.ok(!ctx.logs.join('\n').includes('teste05'))
        igual(sessaoAt(ctx, SLUG_A).fase, 'ativa')
      } finally {
        await limpar(ctx)
      }
    }
  }
)

await caso(
  'fatos de ambiente: link para fora das duas raízes, diretório e arquivo grande demais são recusados; a ausência não derruba a criação',
  async () => {
    const formas = [
      [
        'fora',
        /invalido/,
        (m) => {
          mkdirSync(join(m.vpsHome, 'claude', 'laboratorio'), { recursive: true })
          writeFileSync(join(m.vpsHome, 'chave-privada.txt'), 'SEGREDO-DE-FORA')
          symlinkSync(
            join(m.vpsHome, 'chave-privada.txt'),
            join(m.vpsHome, 'claude', 'laboratorio', 'fatos-de-ambiente.md')
          )
        }
      ],
      [
        'grande',
        /grande-demais/,
        (m) => {
          plantarFatos(m, { link: false })
          writeFileSync(
            join(m.vpsHome, 'claude', 'laboratorio', 'fatos-de-ambiente.md'),
            'x'.repeat(256 * 1024 + 1)
          )
        }
      ],
      [
        'diretório',
        /invalido/,
        (m) =>
          mkdirSync(join(m.vpsHome, 'claude', 'laboratorio', 'fatos-de-ambiente.md'), {
            recursive: true
          })
      ],
      ['ausente', /ausente/, () => {}]
    ]
    for (const [rotulo, padrao, planta] of formas) {
      const ctx = iniciarMulti()
      planta(ctx.m)
      try {
        await lancarMulti(ctx)
        assert.ok(
          !existsSync(
            join(ctx.d.casa(nomeAt(SLUG_A)), 'claude', 'laboratorio', 'fatos-de-ambiente.md')
          ),
          rotulo
        )
        const linha = ctx.logs.find((l) => /fatos de ambiente/.test(l))
        assert.ok(linha && padrao.test(linha), `${rotulo}: ${linha}`)
        assert.ok(!ctx.logs.join('\n').includes('SEGREDO-DE-FORA'))
        igual(sessaoAt(ctx, SLUG_A).fase, 'ativa', `${rotulo}: a atividade nasceu`)
      } finally {
        await limpar(ctx)
      }
    }
  }
)

await caso(
  'ficha: o auxiliar da VPS recusa apelido com cara de caminho e devolve sem-script quando o script não existe',
  async () => {
    const ctx = iniciarMulti()
    try {
      await assert.rejects(ctx.exe.vpsOp('ficha-sintetica', { apelido: '../x' }), /código 2/)
      await assert.rejects(ctx.exe.vpsOp('ficha-sintetica', { apelido: 'A B' }), /código 2/)
      igual(
        (await ctx.exe.vpsOp('ficha-sintetica', { apelido: 'laboratorio' })).estado,
        'sem-script'
      )
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'git a pedido: depois do --delete a branch devolvida some do clone da VPS só se está no sha devolvido e não é o HEAD; a devolução do ciclo seguinte não a recria',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const vps = ctx.m.repos.A
      const naVps = (b) => tentarGit(vps.dir, 'rev-parse', '--verify', '-q', `refs/heads/${b}`)
      const base = vps.git('rev-parse', '6.6.1')
      const publicar = async (b) => {
        commitNaInstancia(ctx, 'A', b)
        igual((await pedir(ctx, 'A', ['push', '-u', 'origin', b])).ok, true, b)
        assert.ok(naVps(b), `${b} devolvida à VPS`)
      }
      const apagar = async (b) => {
        const r = await pedir(ctx, 'A', ['push', 'origin', '--delete', b])
        igual(r.ok, true, r.saida)
        assert.ok(!refsDoOrigin(ctx, 'A').includes(`refs/heads/${b}`), `${b} saiu do origin`)
      }
      // 1. o sha bate: some, e os ciclos seguintes (a instância ainda tem a branch) não a recriam
      await publicar('mikoshi/limpa-1')
      await apagar('mikoshi/limpa-1')
      igual(naVps('mikoshi/limpa-1'), null)
      assert.ok(
        tentarGit(repoInst(ctx, 'A'), 'rev-parse', '--verify', '-q', 'refs/heads/mikoshi/limpa-1'),
        'a instância ainda a tem'
      )
      for (let i = 0; i < 4; i++) await ate(ctx, () => true, 'mais um ciclo')
      igual(naVps('mikoshi/limpa-1'), null, 'não foi recriada')
      assert.ok(ctx.logs.some((l) => /branch mikoshi\/limpa-1 apagada do clone da VPS/.test(l)))
      // 2. alguém mexeu na branch da VPS (outro sha): fica, e o log diz
      await publicar('mikoshi/limpa-2')
      vps.git('update-ref', 'refs/heads/mikoshi/limpa-2', base)
      await apagar('mikoshi/limpa-2')
      igual(naVps('mikoshi/limpa-2'), base, 'ficou como estava')
      assert.ok(
        ctx.logs.some((l) => /branch mikoshi\/limpa-2 FICA no clone da VPS: .*outro sha/.test(l))
      )
      // 3. é o HEAD do clone: fica
      await publicar('mikoshi/limpa-3')
      vps.git('checkout', '-q', 'mikoshi/limpa-3')
      await apagar('mikoshi/limpa-3')
      assert.ok(naVps('mikoshi/limpa-3'), 'o HEAD não se apaga')
      assert.ok(
        ctx.logs.some((l) => /branch mikoshi\/limpa-3 FICA no clone da VPS: .*HEAD/.test(l))
      )
      vps.git('checkout', '-q', '6.6.1')
      // a operação é estreita: outra ref, sha malformado ou repositório fora do projeto não passam
      await assert.rejects(
        ctx.exe.vpsOp('apagar-branch', {
          repo: 'projetos/laboratorio/A',
          apelido: 'laboratorio',
          branch: 'a..b',
          sha: base
        }),
        /código 2/
      )
      await assert.rejects(
        ctx.exe.vpsOp('apagar-branch', {
          repo: 'projetos/laboratorio/A',
          apelido: 'laboratorio',
          branch: 'x',
          sha: 'abc'
        }),
        /código 2/
      )
      await assert.rejects(
        ctx.exe.vpsOp('apagar-branch', {
          repo: 'projetos/outro/A',
          apelido: 'laboratorio',
          branch: 'x',
          sha: base
        }),
        /código 2/
      )
      igual(naVps('6.6.1'), base, 'a base intacta')
    } finally {
      await limpar(ctx)
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// O contrato da ficha com o SCRIPT REAL da ponte (`ponte/ficha-para-instancia.mjs` + `ponte/arquiteta.bundle.mjs`) na VPS de mentira.
// O bundle importa o SDK e o zod: precisam de um `node_modules` ao lado (aqui, um link para o do repositório).
// ---------------------------------------------------------------------------------------------------------------------
const PONTE_DO_REPO = fileURLToPath(new URL('../ponte/', import.meta.url))
const S_SENHA = 'S3nh4-do-banco-ficticia'
const S_HOST = 'srv-interno-ficticio.cliente.local'
const S_TOKEN = 'tok_ficticio_9f8e7d'
const S_PROJETO = 'projeto-secreto-da-vercel'
const S_LIVRE = 'SEGREDO-DO-TEXTO-LIVRE-NAO-DESCE'
const S_CONTAS = 'SEGREDO-DA-PASTA-CONTAS-NAO-DESCE'
const SEGREDOS_DA_FICHA = [S_SENHA, S_HOST, S_TOKEN, S_PROJETO, S_LIVRE, S_CONTAS, 'outro-projeto']
const FICHA_DE_VERDADE =
  `# Acessos de laboratorio\n\nBanco em ${S_HOST}, senha ${S_SENHA}. ${S_LIVRE}\n\n` +
  '```json\n' +
  JSON.stringify(
    {
      tipo: 'trabalho',
      conta: 'laboratorio',
      integracoes: {
        github: { nivel: 'total' },
        vercel: { nivel: 'total', projetos: [S_PROJETO] },
        railway: { nivel: 'total', projetos: ['outro-projeto'] }
      },
      deploy: 'autonomo',
      criar: true,
      token: S_TOKEN,
      banco: { host: S_HOST, senha: S_SENHA },
      git: { identidade: { nome: 'Fulana de Tal', email: 'fulana@cliente.com.br' } }
    },
    null,
    2
  ) +
  '\n```\n'
const FICHA_TORTA = `# Acessos\n\n${S_LIVRE} ${S_SENHA}\n\n\`\`\`json\n{ "tipo": "trabalho", "senha": "${S_SENHA}" \n\`\`\`\n`

/** Põe o script e o bundle REAIS na VPS de mentira (e a ficha de verdade, quando dada), antes de lançar. */
function comScriptReal(ctx, ficha) {
  const ponte = join(ctx.m.vpsHome, 'mikoshi-ponte')
  for (const arq of ['ficha-para-instancia.mjs', 'arquiteta.bundle.mjs'])
    writeFileSync(join(ponte, arq), readFileSync(join(PONTE_DO_REPO, arq)))
  symlinkSync(
    fileURLToPath(new URL('../node_modules', import.meta.url)),
    join(ponte, 'node_modules')
  )
  if (ficha !== null) {
    const dir = join(ctx.m.vpsReal, 'acessos', 'laboratorio')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'ACESSOS.md'), ficha)
    mkdirSync(join(ctx.m.vpsReal, 'acessos', '_contas'), { recursive: true })
    writeFileSync(join(ctx.m.vpsReal, 'acessos', '_contas', 'x.env'), `TOKEN=${S_CONTAS}\n`)
  }
}
/** Os arquivos (sem seguir link) de uma árvore que citam algum dos textos. */
function citamAlgum(raiz, textos) {
  const achados = []
  const anda = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const c = join(dir, e.name)
      if (e.isDirectory()) anda(c)
      else if (e.isFile()) {
        const b = readFileSync(c)
        for (const t of textos) if (b.includes(t)) achados.push(`${c}: ${t}`)
      }
    }
  }
  anda(raiz)
  return achados
}
const registroDoExecutor = (ctx) =>
  [ctx.logs.join('\n'), readFileSync(join(ctx.m.estado, 'estado.json'), 'utf8')].join('\n')

await caso(
  'contrato: ficha com o script real: a instância recebe só a política (relida pelo lerFicha do bundle), nenhum segredo da ficha de verdade nem da pasta _contas aparece na casa da instância nem no registro',
  async () => {
    const ctx = iniciarMulti()
    comScriptReal(ctx, FICHA_DE_VERDADE)
    try {
      await lancarMulti(ctx)
      const casa = ctx.d.casa(nomeAt(SLUG_A))
      // o script real também devolve os NOMES do ambiente (aqui, sem banco e sem VPN: `[]` e `nenhuma`), e o executor os grava ao lado da ficha
      igual(arquivosDe(join(casa, 'acessos')), [
        'laboratorio/',
        'laboratorio/ACESSOS.md',
        'laboratorio/nomes-do-ambiente.json'
      ])
      igual(
        JSON.parse(
          readFileSync(join(casa, 'acessos', 'laboratorio', 'nomes-do-ambiente.json'), 'utf8')
        ),
        { prefixosDoBanco: [], vpn: { tipo: 'nenhuma', ligarNaAtividade: false } }
      )
      const arq = join(casa, 'acessos', 'laboratorio', 'ACESSOS.md')
      igual(statSync(arq).mode & 0o777, 0o600)
      const bundle = await import(pathToFileURL(join(PONTE_DO_REPO, 'arquiteta.bundle.mjs')).href)
      const r = bundle.lerFicha(casa, 'laboratorio', { existsSync, readFileSync })
      igual(r.estado, 'ok', JSON.stringify(r))
      const p = r.politica
      igual([p.tipo, p.conta, p.deploy, p.criar], ['trabalho', 'laboratorio', 'autonomo', false])
      igual(
        [p.identidadeDosCommits.nome, p.identidadeDosCommits.email],
        ['Fulana de Tal', 'fulana@cliente.com.br']
      )
      for (const i of ['github', 'vercel', 'railway'])
        igual([p.integracoes[i].nivel, p.integracoes[i].projetos], ['nenhum', undefined], i)
      igual(bundle.mergePeloCartao(p), true, 'a ficha sintética abre o cartão de merge')
      // o script recebeu as duas coisas do contrato e a ficha de verdade ficou na VPS
      assert.ok(existsSync(join(ctx.m.vpsReal, 'acessos', 'laboratorio', 'ACESSOS.md')))
      // nada da ficha de verdade em arquivo nenhum da casa da instância nem no registro do executor
      igual(citamAlgum(casa, SEGREDOS_DA_FICHA), [])
      igual(
        SEGREDOS_DA_FICHA.filter((t) => registroDoExecutor(ctx).includes(t)),
        []
      )
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'contrato: ficha com o script real: ficha de verdade inválida não grava nada (e o texto dela não vai ao registro); projeto sem ficha (o do Laboratório) dá ausente e acessos/ vazio',
  async () => {
    for (const [rotulo, ficha, padrao] of [
      [
        'inválida',
        FICHA_TORTA,
        /ficha de acessos: invalida; a atividade roda sem ficha \(o motivo está na ficha, na VPS\)$/
      ],
      ['sem ficha', null, /ficha de acessos: ausente/]
    ]) {
      const ctx = iniciarMulti()
      comScriptReal(ctx, ficha)
      try {
        await lancarMulti(ctx)
        const casa = ctx.d.casa(nomeAt(SLUG_A))
        igual(arquivosDe(join(casa, 'acessos')), [], rotulo)
        igual(sessaoAt(ctx, SLUG_A).fase, 'ativa', rotulo)
        const linha = ctx.logs.find((l) => /ficha de acessos/.test(l))
        assert.ok(linha && padrao.test(linha), `${rotulo}: ${linha}`)
        igual(citamAlgum(casa, SEGREDOS_DA_FICHA), [], rotulo)
        igual(
          SEGREDOS_DA_FICHA.filter((t) => registroDoExecutor(ctx).includes(t)),
          [],
          rotulo
        )
      } finally {
        await limpar(ctx)
      }
    }
  }
)

await caso(
  'multi: a pasta do pedido pode vir na casa da INSTÂNCIA (casa diferente da da VPS): resolve, copia e o git a pedido funciona; fora das duas casas e de outro projeto segue recusada',
  async () => {
    const ctx = iniciarMulti()
    const casaInst = ctx.d.casa(nomeAt(SLUG_A))
    assert.notEqual(casaInst, ctx.m.vpsHome, 'as duas casas diferem')
    const arq = join(ctx.m.S, `${chaveAt(SLUG_A)}.pedido.json`)
    const originais = JSON.parse(readFileSync(arq, 'utf8')).projeto.repositorios.map((r) => r.pasta)
    const reescrever = (troca) => {
      const p = JSON.parse(readFileSync(arq, 'utf8'))
      p.projeto.repositorios.forEach((r, i) => (r.pasta = troca({ pasta: originais[i] }, i)))
      writeFileSync(arq, JSON.stringify(p))
    }
    try {
      // 1. fora das duas casas: recusada, sem criar instância
      reescrever((r) => r.pasta.replace(ctx.m.vpsHome, '/home/outra'))
      pedirAt(ctx.m, SLUG_A)
      await ate(ctx, () => falhasDaFila(ctx.m).length === 1, 'a recusa fora das duas casas')
      let f = JSON.parse(readFileSync(join(ctx.m.fila, 'falhas', falhasDaFila(ctx.m)[0]), 'utf8'))
      assert.match(f.erro, /não está na casa da VPS nem na da instância/)
      igual([...ctx.d.instancias.keys()], [])
      // 2. na casa da instância, mas de outro projeto: recusada pela regra de sempre
      semArquivoDeFalha(ctx.m)
      reescrever((r) =>
        r.pasta.replace(ctx.m.vpsHome, casaInst).replace('/laboratorio/', '/outro/')
      )
      pedirAt(ctx.m, SLUG_A, 'f-outro-projeto')
      await ate(ctx, () => falhasDaFila(ctx.m).length === 1, 'a recusa de outro projeto')
      f = JSON.parse(readFileSync(join(ctx.m.fila, 'falhas', falhasDaFila(ctx.m)[0]), 'utf8'))
      assert.match(f.erro, /dentro de projetos\/laboratorio/)
      // 3. na casa da instância, do projeto: lança
      semArquivoDeFalha(ctx.m)
      reescrever((r) => r.pasta.replace(ctx.m.vpsHome, casaInst))
      await lancarMulti(ctx)
      const s = sessaoAt(ctx, SLUG_A)
      igual(
        s.repositorios.map((r) => [r.rel, r.base]),
        [
          ['projetos/laboratorio/A', '6.6.1'],
          ['projetos/laboratorio/B', '6.6.1'],
          ['projetos/laboratorio/C', 'master']
        ]
      )
      assert.ok(
        !existsSync(join(repoInst(ctx, 'A'), 'app', 'config', 'config.php')),
        'o protegido não chegou'
      )
      const novo = outroEmpurra(ctx, 'A', '6.6.1', 'casa-da-instancia.txt')
      const r = await pedir(ctx, 'A', ['fetch', 'origin', '6.6.1'])
      igual(r.ok, true, r.saida)
      igual(gitIn(repoInst(ctx, 'A'), 'rev-parse', 'refs/remotes/origin/6.6.1'), novo)
    } finally {
      await limpar(ctx)
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// Clone da VPS em uso por outra atividade (pista "vps"): a instância nasce NA BASE, sem a mudança rastreada dele, e o tar não
// falha porque um arquivo mudou durante a leitura.
// ---------------------------------------------------------------------------------------------------------------------
/** O `tar` de origem do clone (`tar -c -C ".../projetos" ...`) passa a sair com `codigo` depois de fazer o trabalho de verdade. */
function tarDoCloneSaiCom(ctx, codigo) {
  const orig = ctx.d.vps.spawnar
  ctx.d.vps.spawnar = (cmd) =>
    orig(/^tar -c -C "[^"]*\/projetos" /.test(cmd) ? `(${cmd}); exit ${codigo}` : cmd)
}

await caso(
  'clone em uso: A em branch de outra atividade (rastreado modificado + não rastreado) e B na base com rastreado modificado: a instância nasce com os dois na base, sem a mudança rastreada, com o não rastreado; o clone da VPS não muda',
  async () => {
    const ctx = iniciarMulti()
    const { A, B } = ctx.m.repos
    A.git('checkout', '-q', '-b', 'feat/outra-atividade')
    writeFileSync(join(A.dir, 'README.md'), 'A mexido por outra atividade\n')
    writeFileSync(join(A.dir, 'nao-rastreado.txt'), 'novo\n')
    writeFileSync(join(B.dir, 'README.md'), 'B mexido por outra atividade\n')
    const estadoDaVps = (r) => ({
      branch: r.git('symbolic-ref', '--short', 'HEAD'),
      status: r.git('status', '--porcelain'),
      readme: readFileSync(join(r.dir, 'README.md'), 'utf8')
    })
    const antes = { A: estadoDaVps(A), B: estadoDaVps(B) }
    try {
      await lancarMulti(ctx)
      for (const [nome, base] of [
        ['A', '6.6.1'],
        ['B', '6.6.1']
      ]) {
        const d = repoInst(ctx, nome)
        igual(gitIn(d, 'symbolic-ref', '--short', 'HEAD'), base, `${nome} na base`)
        igual(
          gitIn(d, 'status', '--porcelain', '--untracked-files=no'),
          '',
          `${nome} sem mudança rastreada`
        )
        igual(
          readFileSync(join(d, 'README.md'), 'utf8'),
          `${nome}\n`,
          `${nome}: o arquivo voltou ao da base`
        )
      }
      assert.ok(existsSync(join(repoInst(ctx, 'A'), 'nao-rastreado.txt')), 'o não rastreado ficou')
      assert.ok(
        existsSync(join(repoInst(ctx, 'A'), 'docs', '.IA', 'local.md')),
        'a .IA fora do git ficou'
      )
      // o clone da VPS exatamente como estava
      igual({ A: estadoDaVps(A), B: estadoDaVps(B) }, antes)
      assert.ok(existsSync(join(A.dir, 'nao-rastreado.txt')))
      // o registro: de que branch saiu e quantos arquivos, sem conteúdo
      assert.ok(
        ctx.logs.some((l) =>
          /projetos\/laboratorio\/A: a cópia saiu de feat\/outra-atividade \(1 arquivo\(s\) rastreado\(s\) com mudança\) e foi para a base 6\.6\.1/.test(
            l
          )
        ),
        ctx.logs.filter((l) => /a cópia saiu/.test(l)).join('\n')
      )
      assert.ok(
        ctx.logs.some((l) =>
          /projetos\/laboratorio\/B: a cópia saiu de 6\.6\.1 \(1 arquivo/.test(l)
        )
      )
      assert.ok(
        !ctx.logs.some((l) => /projetos\/laboratorio\/C: a cópia saiu/.test(l)),
        'C estava limpo na base'
      )
      assert.ok(!ctx.logs.join('\n').includes('mexido por outra atividade'))
      // a branch da outra atividade conta como "já existia": não se publica por push -u
      const r = await pedir(ctx, 'A', ['push', '-u', 'origin', 'feat/outra-atividade'])
      igual(r.ok, false)
      assert.match(r.saida, /já existia/)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'clone em uso: base que não existe como branch no clone copiado falha o lançamento com o motivo, sem deixar a sessão ativa',
  async () => {
    const ctx = iniciarMulti()
    // o pedido diz que a base de A é uma branch que o clone não tem
    const arq = join(ctx.m.S, `${chaveAt(SLUG_A)}.pedido.json`)
    const p = JSON.parse(readFileSync(arq, 'utf8'))
    p.projeto.repositorios[0].branchBase = 'nao-existe-aqui'
    writeFileSync(arq, JSON.stringify(p))
    pedirAt(ctx.m, SLUG_A)
    try {
      await ate(ctx, () => falhasDaFila(ctx.m).length === 1, 'a recusa da base')
      const f = JSON.parse(readFileSync(join(ctx.m.fila, 'falhas', falhasDaFila(ctx.m)[0]), 'utf8'))
      assert.match(
        f.erro,
        /projetos\/laboratorio\/A: a base nao-existe-aqui não existe como branch no clone copiado/
      )
      assert.notEqual(sessaoAt(ctx, SLUG_A)?.fase, 'ativa')
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'clone em uso: tar da VPS que sai com 1 (arquivo mudou durante a leitura) segue com aviso no registro; com 2 o lançamento falha',
  async () => {
    const um = iniciarMulti()
    tarDoCloneSaiCom(um, 1)
    try {
      await lancarMulti(um)
      assert.ok(existsSync(join(repoInst(um, 'A'), 'README.md')), 'a cópia chegou')
      assert.ok(
        um.logs.some((l) =>
          /cópia de projetos\/laboratorio: o tar da VPS avisou \(código 1/.test(l)
        ),
        um.logs.join('\n')
      )
    } finally {
      await limpar(um)
    }
    const dois = iniciarMulti()
    tarDoCloneSaiCom(dois, 2)
    pedirAt(dois.m, SLUG_A)
    try {
      await ate(dois, () => falhasDaFila(dois.m).length === 1, 'a falha do tar com 2')
      const f = JSON.parse(
        readFileSync(join(dois.m.fila, 'falhas', falhasDaFila(dois.m)[0]), 'utf8')
      )
      assert.match(f.erro, /cópia de projetos\/laboratorio falhou \(vps 2, instância 0\)/)
      assert.notEqual(sessaoAt(dois, SLUG_A)?.fase, 'ativa')
    } finally {
      await limpar(dois)
    }
  }
)

await caso(
  'clone em uso: base nula (o Laboratório) fica como hoje: clone em branch qualquer e sujo desce como está',
  async () => {
    const ctx = iniciarAt(
      { slugs: [SLUG_A] },
      {
        lancamento: {
          comando:
            '(node "$HOME/mikoshi-ponte/ponte-parada.mjs" {chave} </dev/null >/dev/null 2>&1 & echo $! > "$HOME/.ponte.pid")',
          viva: 'kill -0 "$(cat "$HOME/.ponte.pid")"'
        },
        projetos: {
          laboratorio: {
            snapshot: 'mk-lab/pronta',
            repositorios: ['projetos/laboratorio'],
            branchBase: null
          }
        }
      }
    )
    writeFileSync(join(ctx.m.vpsHome, 'mikoshi-ponte', 'ponte-parada.mjs'), PONTE_PARADA)
    ctx.m.git('checkout', '-q', '-b', 'qualquer-branch')
    writeFileSync(join(ctx.m.repo, 'README.md'), 'sujo de propósito\n')
    pedirAt(ctx.m, SLUG_A)
    try {
      await ate(
        ctx,
        () => sessaoAt(ctx, SLUG_A)?.fase === 'ativa' && sessaoAt(ctx, SLUG_A)?.ponteDePe,
        'a sessão ativa'
      )
      const d = join(ctx.d.casa(nomeAt(SLUG_A)), 'projetos', 'laboratorio')
      igual(gitIn(d, 'symbolic-ref', '--short', 'HEAD'), 'qualquer-branch')
      igual(readFileSync(join(d, 'README.md'), 'utf8'), 'sujo de propósito\n')
      igual(sessaoAt(ctx, SLUG_A).refs['projetos/laboratorio'].base, 'qualquer-branch')
      assert.ok(!ctx.logs.some((l) => /a cópia saiu/.test(l)))
    } finally {
      await limpar(ctx)
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// O SEGUNDO CANAL da procuração: a leitura do ambiente do cliente (`<chave>.acao-amb.json` -> `ambiente-ler` na VPS), os nomes do
// ambiente que descem com a ficha e a branch preexistente que o pedido cita.
// ---------------------------------------------------------------------------------------------------------------------
await caso(
  'ambiente núcleo: a forma do pedido (sql, comando e escrita), pasta do projeto da sessão, tetos, o cartão só na escrita',
  () => {
    const bom = {
      id: 'amb-12345678',
      tipo: 'ambiente',
      funcao: 'sql',
      pasta: 'projetos/laboratorio/A',
      ambiente: 'homolog-1',
      texto: 'select 1',
      timeoutMs: 240_000
    }
    const v = validarPedidoDeAmbiente(bom, 'laboratorio')
    assert.ok(v.ok, v.motivo)
    igual(
      [v.id, v.funcao, v.pasta, v.ambiente, v.texto, v.timeoutMs],
      ['amb-12345678', 'sql', 'projetos/laboratorio/A', 'homolog-1', 'select 1', 240_000]
    )
    assert.ok(
      validarPedidoDeAmbiente(
        { ...bom, funcao: 'comando', pasta: 'projetos/laboratorio' },
        'laboratorio'
      ).ok
    )
    assert.ok(validarPedidoDeAmbiente({ ...bom, ambiente: 'Homologação_2.x' }, 'laboratorio').ok)
    igual(validarPedidoDeAmbiente({ ...bom, timeoutMs: 1 }, 'laboratorio').timeoutMs, 5000)
    igual(validarPedidoDeAmbiente({ ...bom, timeoutMs: 'x' }, 'laboratorio').timeoutMs, 60_000)
    igual(
      validarPedidoDeAmbiente({ ...bom, timeoutMs: 99 * 60_000 }, 'laboratorio').timeoutMs,
      600_000
    )
    igual(
      validarPedidoDeAmbiente({ ...bom, texto: 'x'.repeat(AMBIENTE.TEXTO_MAXIMO) }, 'laboratorio')
        .ok,
      true
    )
    const no = (campos, motivo) => {
      const r = validarPedidoDeAmbiente({ ...bom, ...campos }, 'laboratorio')
      assert.ok(!r.ok, JSON.stringify(campos).slice(0, 80))
      igual(r.id, 'amb-12345678', 'recusa com id: há a quem responder')
      assert.match(r.motivo, motivo, JSON.stringify(campos).slice(0, 80))
    }
    no({ tipo: 'git' }, /tipo/)
    for (const funcao of ['escrever', 'enviar', 'publicar', 'SQL', 'Escrita', '', undefined, 7])
      no({ funcao }, /função/)
    for (const pasta of [
      'projetos/outro/A',
      'projetos',
      'projetos/laboratorio/../outro',
      'projetos/laboratorio/.git',
      'projetos/laboratorio/.oculta',
      'projetos/laboratorio//A',
      'projetos/laboratorio/',
      '/projetos/laboratorio',
      'projetos/laboratoriox',
      'projetos/laboratorio/a b',
      'projetos/laboratorio/a;b',
      'laboratorio/A',
      '',
      null
    ])
      no({ pasta }, /pasta/)
    for (const ambiente of ['a/b', '', 'a'.repeat(61), 'a b', 'a;b', '../x', 7, undefined])
      no({ ambiente }, /ambiente/)
    for (const texto of ['', 'x'.repeat(AMBIENTE.TEXTO_MAXIMO + 1), 'a\u0000b', 7, undefined])
      no({ texto }, /texto/)
    // sem id legível não há a quem responder
    for (const id of ['curto', 'a b c d e f g', 7, undefined]) {
      const r = validarPedidoDeAmbiente({ ...bom, id }, 'laboratorio')
      assert.ok(!r.ok && r.id === undefined)
    }
    assert.ok(!validarPedidoDeAmbiente(null, 'laboratorio').ok)
    assert.ok(!validarPedidoDeAmbiente([], 'laboratorio').ok)
    // a saída do resultado: forma de `ambiente.mjs`, sem credencial, até 256 KB
    const rv = resultadoDeAmbienteValido({
      ok: true,
      saida: 'x https://u:s@h/y',
      truncado: false,
      duracaoMs: 5
    })
    igual(rv, { ok: true, saida: 'x https://h/y', truncado: false, duracaoMs: 5 })
    igual(resultadoDeAmbienteValido({ ok: 'sim', saida: '' }), null)
    igual(resultadoDeAmbienteValido({ ok: true, saida: 7 }), null)
    igual(
      resultadoDeAmbienteValido({ ok: false, saida: 'y'.repeat(300_000) }).saida.length,
      256 * 1024
    )
    igual(aparar('x'.repeat(500), 300).length, 300)
    // uma corrida longa de letras (blob base64 numa saída de 256 KB) não pode custar minutos de regex
    const t0 = Date.now()
    igual(semCredencial('x'.repeat(300_000)).length, 300_000)
    igual(semCredencial(`${'a'.repeat(100_000)} ssh://u:p@h/x`), `${'a'.repeat(100_000)} ssh://h/x`)
    assert.ok(Date.now() - t0 < 2000, `semCredencial lento: ${Date.now() - t0} ms`)
  }
)

await caso('nomes do ambiente núcleo: forma estrita, nenhuma chave a mais', () => {
  const ok = (n) => {
    const r = validarNomesDoAmbiente(n)
    assert.ok(r.ok, `${JSON.stringify(n)}: ${r.motivo}`)
    return r
  }
  igual(ok({ prefixosDoBanco: [] }).texto, '{"prefixosDoBanco":[]}')
  const r = ok({
    prefixosDoBanco: ['HML_', 'X1'],
    vpn: { tipo: 'open-vpn1', ligarNaAtividade: false }
  })
  igual(JSON.parse(r.texto), {
    prefixosDoBanco: ['HML_', 'X1'],
    vpn: { tipo: 'open-vpn1', ligarNaAtividade: false }
  })
  igual([r.prefixos, r.vpn], [2, true])
  ok({ prefixosDoBanco: Array.from({ length: 20 }, (_, i) => `P${i}_`) })
  ok({ prefixosDoBanco: ['A'.repeat(40)] })
  const ruins = [
    null,
    [],
    'x',
    {},
    { prefixosDoBanco: 'HML_' },
    { prefixosDoBanco: ['hml_'] },
    { prefixosDoBanco: ['A'.repeat(41)] },
    { prefixosDoBanco: [''] },
    { prefixosDoBanco: [7] },
    { prefixosDoBanco: Array.from({ length: 21 }, (_, i) => `P${i}_`) },
    { prefixosDoBanco: [], extra: 1 },
    { prefixosDoBanco: [], vpn: null },
    { prefixosDoBanco: [], vpn: [] },
    { prefixosDoBanco: [], vpn: { tipo: 'Open', ligarNaAtividade: true } },
    { prefixosDoBanco: [], vpn: { tipo: 'a'.repeat(21), ligarNaAtividade: true } },
    { prefixosDoBanco: [], vpn: { tipo: 'openvpn' } },
    { prefixosDoBanco: [], vpn: { tipo: 'openvpn', ligarNaAtividade: 'sim' } },
    { prefixosDoBanco: [], vpn: { tipo: 'openvpn', ligarNaAtividade: true, x: 1 } }
  ]
  for (const n of ruins) assert.ok(!validarNomesDoAmbiente(n).ok, JSON.stringify(n))
})

await caso(
  'branch preexistente núcleo: citaBranch exige o nome exato; decidirPush separa nascida, preexistente e base',
  () => {
    assert.ok(citaBranch('Continue na feat/x, por favor', 'feat/x'))
    assert.ok(citaBranch('na branch `feat/x`.', 'feat/x'))
    assert.ok(citaBranch('feat/x', 'feat/x'))
    assert.ok(citaBranch('(feat/x) e "feat/y"', 'feat/y'))
    assert.ok(citaBranch('use feat/x...', 'feat/x'), 'pontuação no fim da frase')
    assert.ok(!citaBranch('use feat/x-2', 'feat/x'))
    assert.ok(!citaBranch('use feat/xy', 'feat/x'))
    assert.ok(!citaBranch('use feat/x/sub', 'feat/x'))
    assert.ok(!citaBranch('use afeat/x', 'feat/x'))
    assert.ok(!citaBranch('use origin/feat/x', 'feat/x'))
    assert.ok(!citaBranch('use feat/x.1', 'feat/x'))
    assert.ok(!citaBranch('use Feat/X', 'feat/x'))
    assert.ok(!citaBranch('', 'feat/x') && !citaBranch(null, 'feat/x') && !citaBranch('feat/x', ''))
    const p = { base: 'b', inicial: { legado: 'a' }, remotasIniciais: { remota: 'b' } }
    igual(decidirPush({ ...p, branch: 'nova' }), { motivo: null, porCitacao: false })
    igual(decidirPush({ ...p, branch: 'legado', pedidoCita: true }), {
      motivo: null,
      porCitacao: true
    })
    igual(decidirPush({ ...p, branch: 'remota', pedidoCita: true }), {
      motivo: null,
      porCitacao: true
    })
    igual(decidirPush({ ...p, branch: 'so-remoto', noRemoto: true, pedidoCita: true }), {
      motivo: null,
      porCitacao: true
    })
    const r = decidirPush({ ...p, branch: 'so-remoto', noRemoto: true })
    assert.match(r.motivo, /já existia/)
    assert.match(r.motivo, /pedido não a cita/)
    assert.match(r.motivo, /nascida na atividade ou citada no pedido/)
    assert.match(decidirPush({ ...p, branch: 'b', pedidoCita: true }).motivo, /base/)
    assert.match(decidirPush({ ...p, branch: 'HEAD', pedidoCita: true }).motivo, /HEAD/)
    igual(decidirPush({ ...p, branch: 'legado', publicadas: { legado: 'x' } }).motivo, null)
  }
)

await caso(
  'commit feito fora da instância núcleo: decidirPontaDeFora separa igual, atrás, à frente e divergiu; as recusas dizem o que fazer',
  () => {
    const X = 'a'.repeat(40)
    const Y = 'b'.repeat(40)
    const p = (relacao, sha = X) => ({ sha, relacao })
    igual(decidirPontaDeFora({ pontas: {} }), { decisao: 'atras' }, 'sem ponta de fora')
    igual(decidirPontaDeFora({ pontas: { remoto: p('igual') } }), { decisao: 'igual' })
    igual(decidirPontaDeFora({ pontas: { remoto: p('atras'), vps: p('igual', Y) } }), {
      decisao: 'atras'
    })
    igual(decidirPontaDeFora({ pontas: { remoto: p('a-frente') } }), {
      decisao: 'frente',
      de: 'remoto',
      para: X
    })
    // só o clone da VPS à frente, e o remoto atrás: avança até o da VPS
    igual(decidirPontaDeFora({ pontas: { remoto: p('atras', Y), vps: p('a-frente') } }), {
      decisao: 'frente',
      de: 'vps',
      para: X
    })
    // as duas à frente: vale a mais nova, e sem relação entre elas é divergência
    const duas = { remoto: p('a-frente', X), vps: p('a-frente', Y) }
    igual(decidirPontaDeFora({ pontas: duas, entre: 'a-frente' }).para, X)
    igual(decidirPontaDeFora({ pontas: duas, entre: 'atras' }).para, Y)
    igual(decidirPontaDeFora({ pontas: duas, entre: 'divergiu' }), {
      decisao: 'divergiu',
      divergentes: ['remoto', 'vps']
    })
    igual(decidirPontaDeFora({ pontas: duas }).decisao, 'divergiu')
    // divergir numa delas basta
    igual(decidirPontaDeFora({ pontas: { remoto: p('divergiu'), vps: p('a-frente', Y) } }), {
      decisao: 'divergiu',
      divergentes: ['remoto']
    })
    const t = recusaPorCommitsDeFora({
      branch: 'mikoshi/x',
      sha: Y,
      para: X,
      commits: ['abc1234 Dono: resolve o conflito'],
      total: 1
    })
    assert.match(t, /recebeu 1 commit feito fora desta atividade/)
    assert.match(t, /abc1234 Dono: resolve o conflito/)
    assert.ok(t.includes(X.slice(0, 8)) && t.includes(Y.slice(0, 8)))
    assert.match(t, /nada foi publicado/)
    assert.match(t, /chame o push de novo/)
    assert.match(t, /pedido de merge deve citar/)
    assert.match(
      recusaPorCommitsDeFora({ branch: 'b', sha: Y, para: X, commits: ['1 a: b'], total: 12 }),
      /recebeu 12 commits feitos[\s\S]*\.\.\. e mais 11/
    )
    const d = recusaPorDivergencia({
      branch: 'mikoshi/x',
      sha: Y,
      pontas: [{ nome: 'remoto', sha: X, commits: ['abc1234 Dono: outro'], total: 1 }]
    })
    assert.ok(d.includes(X) && d.includes(Y))
    assert.match(d, /divergiu/)
    assert.match(d, /git merge origin\/mikoshi\/x/)
    assert.match(d, /Nada foi publicado/)
  }
)

// --- o canal de ambiente de ponta a ponta ----------------------------------------------------------------------------
// O dublê de `ambiente.mjs`: grava o que recebeu (argumentos e as duas variáveis que o filho NÃO pode herdar) e responde conforme o modo.
const AMBIENTE_FALSO = `
import { appendFileSync, readFileSync, readdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const aqui = dirname(fileURLToPath(import.meta.url))
// Os subcomandos do lote B3b: o dublê registra também o stdin (ler-legado), a variável da impressão digital e, no envio, a pasta de espera
// byte a byte (caminho -> base64) NO INSTANTE da chamada: é o que prova que a cópia estava inteira quando a VPS rodou.
const sub = process.argv[3]
const ehNovo = /^(envio|dados-de-teste|ler-legado|plano)/.test(sub)
let stdin = null
if (sub === 'ler-legado' || /^plano/.test(sub)) { try { stdin = readFileSync(0, 'utf8') } catch { stdin = '(sem stdin)' } }
let espera = null
const arvore = (raiz) => {
  const o = {}
  const anda = (d, pre) => { for (const e of readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) anda(d + '/' + e.name, pre + e.name + '/'); else o[pre + e.name] = e.isSymbolicLink() ? 'LINK' : readFileSync(d + '/' + e.name).toString('base64') } }
  anda(raiz, '')
  return o
}
if (sub === 'envio' || sub === 'envio-de-prova') espera = arvore(process.argv[5])
// O plano (lote B4): as pastas de espera vêm no stdin ("esperas", uma por passo enviar, na ordem) e o dublê as registra byte a byte NO INSTANTE da chamada.
let esperas = null
if (/^plano/.test(sub)) { try { esperas = JSON.parse(stdin).esperas.map(arvore) } catch { esperas = '(ilegível)' } }
appendFileSync(aqui + '/ambiente-chamadas.jsonl', JSON.stringify({ esperas, argv: process.argv.slice(2), acaoBase: process.env.MIKOSHI_ACAO_BASE ?? null, executor: process.env.MIKOSHI_EXECUTOR ?? null, branches: process.env.MIKOSHI_BRANCHES_DA_ATIVIDADE ?? null, digest: process.env.MIKOSHI_DIGEST_ESPERADO ?? null, stdin, espera }) + '\\n')
const modo = readFileSync(aqui + '/ambiente-modo.txt', 'utf8').trim()
console.log('ruído antes: só a ÚLTIMA linha vale')
if (modo === 'lixo') { console.log('isto não é json'); process.exit(0) }
if (modo === 'forma') { console.log(JSON.stringify({ ok: 'sim', saida: 'x' })); process.exit(0) }
if (modo === 'guarda') { console.log(JSON.stringify({ ok: false, saida: 'a guarda recusou: só leitura', truncado: false, duracaoMs: 3 })); process.exit(1) }
if (modo === 'cai') process.exit(2)
if (modo === 'antigo' && (process.argv[3].startsWith('escrita') || ehNovo)) { console.log(JSON.stringify({ ok: false, saida: 'subcomando desconhecido: ' + process.argv[3], truncado: false, duracaoMs: 1 })); process.exit(1) }
if (modo === 'cred') { console.log(JSON.stringify({ ok: true, saida: 'conectei em https://usuario:SENHA-NA-URL@host/x', truncado: false, duracaoMs: 1 })); process.exit(0) }
if (modo === 'lento') await new Promise((r) => setTimeout(r, 1500))
if (/^plano/.test(sub) && modo !== 'longo') { console.log(JSON.stringify({ ok: true, saida: 'feito: ' + sub, truncado: false, duracaoMs: 7, passos: [{ tipo: 'comando', ok: true, estado: 'rodou', saida: 'saída do passo 1' }, { tipo: 'enviar', ok: true, estado: 'enviado', saida: '3 arquivos' }], conferencias: [{ n: 1, tipo: 'url', rotulo: 'a página', estado: 'rodou', ok: true, saida: 'respondeu 200', truncado: false, duracaoMs: 3 }], reload: { feito: true }, limpeza: { feito: true }, naoDeveSeguir: 'x' })); process.exit(0) }
if (ehNovo && modo !== 'longo') { console.log(JSON.stringify({ ok: true, saida: 'feito: ' + sub, truncado: false, duracaoMs: 7 })); process.exit(0) }
// sem process.exit depois de uma saída grande: o processo sai sozinho, com o pipe já esvaziado
if (modo === 'longo') console.log(JSON.stringify({ ok: true, saida: 'x'.repeat(300000), truncado: true, duracaoMs: 9 }))
else console.log(JSON.stringify({ ok: true, saida: 'linhas: ' + process.argv[4] + ':' + process.argv[5].length, truncado: false, duracaoMs: 12 }))
`
let seqAmb = 0
function plantarAmbiente(ctx, modo = 'ok') {
  const ponte = join(ctx.m.vpsHome, 'mikoshi-ponte')
  writeFileSync(join(ponte, 'ambiente.mjs'), AMBIENTE_FALSO)
  writeFileSync(join(ponte, 'ambiente-modo.txt'), modo)
}
const modoDoAmbiente = (ctx, modo) =>
  writeFileSync(join(ctx.m.vpsHome, 'mikoshi-ponte', 'ambiente-modo.txt'), modo)
const chamadasDoAmbiente = (ctx) => {
  const arq = join(ctx.m.vpsHome, 'mikoshi-ponte', 'ambiente-chamadas.jsonl')
  return existsSync(arq)
    ? readFileSync(arq, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : []
}
const opsDeAmbiente = (ctx) => ctx.d.ops.filter((o) => o.op === 'ambiente-ler').length
/** Grava um pedido de ambiente como a ponte (atômico). Devolve o `id`. */
function pedirAmb(ctx, slug, campos = {}) {
  const id = campos.id ?? `amb-${String(++seqAmb).padStart(4, '0')}-teste`
  const arq = acaoArq(ctx, slug, 'acao-amb.json')
  writeFileSync(
    `${arq}.tmp`,
    JSON.stringify({
      id, // primeiro, como no contrato (a ordem das chaves não é lei, mas é assim que a ponte grava)
      em: new Date(ctx.t).toISOString(),
      tipo: 'ambiente',
      funcao: 'sql',
      pasta: 'projetos/laboratorio/A',
      ambiente: 'homolog',
      texto: 'select 1',
      timeoutMs: 20_000,
      ...campos
    })
  )
  renameSync(`${arq}.tmp`, arq)
  return id
}
/** Espera a resposta do pedido de ambiente e a lê como a ponte: depois a apaga. O pedido já tem de ter sumido. */
async function respostaDeAmb(ctx, slug, id) {
  const arq = acaoArq(ctx, slug, 'acao-amb-resultado.json')
  const e = () => {
    try {
      return JSON.parse(readFileSync(arq, 'utf8')).id === id
    } catch {
      return false
    }
  }
  await ate(ctx, e, `a resposta de ambiente de ${id}`)
  const r = JSON.parse(readFileSync(arq, 'utf8'))
  rmSync(arq)
  assert.ok(!existsSync(acaoArq(ctx, slug, 'acao-amb.json')), 'o pedido some depois da resposta')
  return r
}
const semAmbienteNoRegistro = (ctx, proibidos) => {
  const todo = [ctx.logs.join('\n'), readFileSync(join(ctx.m.estado, 'estado.json'), 'utf8')].join(
    '\n'
  )
  for (const p of proibidos)
    assert.ok(!todo.includes(p), `"${p}" no registro ou no estado do executor`)
}

await caso(
  'ambiente: sql e comando chegam ao ambiente.mjs com os argumentos exatos (sem shell) e o resultado volta inteiro; saída 1 com JSON é resultado; lixo, forma errada e código 2 viram ok:false; o filho não herda MIKOSHI_ACAO_BASE; o registro não leva o texto',
  async () => {
    const ctx = iniciarMulti()
    const antes = [process.env.MIKOSHI_ACAO_BASE, process.env.MIKOSHI_EXECUTOR]
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      // as duas variáveis estão no ambiente de quem chama; o filho de `ambiente-ler` não pode vê-las
      process.env.MIKOSHI_ACAO_BASE = '/nao-deve-passar'
      process.env.MIKOSHI_EXECUTOR = 'notebook'
      const texto = `select 'a"b' from t where x = "$HOME" and y = \`id\`; -- $(rm -rf /)\nunion select 2 ; echo oi && exit`
      let id = pedirAmb(ctx, SLUG_A, { funcao: 'sql', ambiente: 'homolog', texto })
      let r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, true, JSON.stringify(r))
      igual(r.id, id)
      igual(r.resultado, {
        ok: true,
        saida: `linhas: homolog:${texto.length}`,
        truncado: false,
        duracaoMs: 12
      })
      assert.ok(!Number.isNaN(Date.parse(r.em)))
      let c = chamadasDoAmbiente(ctx)
      igual(c.length, 1)
      igual(c[0].argv, [join(ctx.m.vpsReal, 'projetos/laboratorio/A'), 'sql', 'homolog', texto])
      igual(
        [c[0].acaoBase, c[0].executor],
        [null, null],
        'o filho não herda as variáveis da instância'
      )
      // `comando` numa subpasta do projeto e na raiz dele
      id = pedirAmb(ctx, SLUG_A, {
        funcao: 'comando',
        pasta: 'projetos/laboratorio',
        ambiente: 'Homologação_2',
        texto: 'ls -la; cat /etc/passwd | head'
      })
      r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, true)
      c = chamadasDoAmbiente(ctx)
      igual(c[1].argv, [
        join(ctx.m.vpsReal, 'projetos/laboratorio'),
        'comando',
        'Homologação_2',
        'ls -la; cat /etc/passwd | head'
      ])
      // código de saída 1 com JSON válido: a guarda recusou, e isso É um resultado
      modoDoAmbiente(ctx, 'guarda')
      id = pedirAmb(ctx, SLUG_A, { texto: 'delete from t' })
      r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, true)
      igual(r.resultado, {
        ok: false,
        saida: 'a guarda recusou: só leitura',
        truncado: false,
        duracaoMs: 3
      })
      // falha de transporte: lixo no stdout, JSON fora da forma, saída 2
      for (const modo of ['lixo', 'forma', 'cai']) {
        modoDoAmbiente(ctx, modo)
        id = pedirAmb(ctx, SLUG_A)
        r = await respostaDeAmb(ctx, SLUG_A, id)
        igual(r.ok, false, modo)
        assert.match(r.saida, /não devolveu um resultado legível/, modo)
        assert.ok(r.resultado === undefined, modo)
      }
      // credencial numa URL da saída não passa; saída enorme é aparada em 256 KB
      modoDoAmbiente(ctx, 'cred')
      id = pedirAmb(ctx, SLUG_A)
      r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, true)
      assert.ok(
        !r.resultado.saida.includes('SENHA-NA-URL') && r.resultado.saida.includes('https://host/x')
      )
      modoDoAmbiente(ctx, 'longo')
      id = pedirAmb(ctx, SLUG_A)
      r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, true)
      igual(r.resultado.saida.length, 256 * 1024)
      igual(r.resultado.truncado, true)
      // o registro: função, ambiente, pasta, TAMANHO do texto e o desfecho; nunca o texto nem a saída
      const linhas = ctx.logs.filter((l) => /ambiente a pedido/.test(l))
      assert.ok(
        linhas.some((l) =>
          new RegExp(
            `ambiente a pedido sql homolog projetos/laboratorio/A \\(texto de ${texto.length} caracteres\\): ok em \\d+ ms$`
          ).test(l)
        ),
        linhas.join('\n')
      )
      assert.ok(
        linhas.some((l) =>
          /ambiente a pedido sql homolog .*: recusado pela guarda em \d+ ms$/.test(l)
        )
      )
      assert.ok(linhas.some((l) => /: falhou \(.*legível/.test(l)))
      semAmbienteNoRegistro(ctx, [
        'select',
        'union',
        'rm -rf',
        'passwd',
        'linhas:',
        'SENHA-NA-URL',
        'a guarda recusou'
      ])
      await ate(
        ctx,
        () => sessaoAt(ctx, SLUG_A).ambiente.entregue === true,
        'a entrega anotada no estado'
      )
    } finally {
      for (const [k, v] of [
        ['MIKOSHI_ACAO_BASE', antes[0]],
        ['MIKOSHI_EXECUTOR', antes[1]]
      ]) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
      await limpar(ctx)
    }
  }
)

await caso(
  'ambiente: função desconhecida, pasta de outro apelido ou com .., ambiente com barra, texto vazio ou acima do teto são recusados SEM chamar a VPS; tipo git no canal de ambiente também',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      const recusas = [
        [{ funcao: 'escrever' }, /função/],
        [{ funcao: 'publicar' }, /função/],
        [{ funcao: 'enviar' }, /função/],
        [{ pasta: 'projetos/outro/A' }, /pasta/],
        [{ pasta: 'projetos/laboratorio/../outro' }, /pasta/],
        [{ pasta: 'projetos/laboratorio/.git' }, /pasta/],
        [{ ambiente: 'a/b' }, /ambiente/],
        [{ ambiente: '' }, /ambiente/],
        [{ texto: '' }, /texto/],
        [{ texto: 'x'.repeat(AMBIENTE.TEXTO_MAXIMO + 1) }, /texto/],
        [{ tipo: 'git' }, /tipo/]
      ]
      for (const [campos, motivo] of recusas) {
        const id = pedirAmb(ctx, SLUG_A, campos)
        const r = await respostaDeAmb(ctx, SLUG_A, id)
        igual(r.ok, false, JSON.stringify(campos).slice(0, 60))
        assert.match(r.saida, motivo, JSON.stringify(campos).slice(0, 60))
      }
      igual(opsDeAmbiente(ctx), 0, 'a VPS não foi chamada')
      igual(chamadasDoAmbiente(ctx).length, 0)
      // pedido ilegível ou sem id: não há a quem responder, e nada roda
      writeFileSync(acaoArq(ctx, SLUG_A, 'acao-amb.json'), '{isto não é json')
      await ate(ctx, () => true, 'um ciclo')
      await ate(ctx, () => true, 'outro ciclo')
      igual(opsDeAmbiente(ctx), 0)
      assert.ok(!existsSync(acaoArq(ctx, SLUG_A, 'acao-amb-resultado.json')))
      rmSync(acaoArq(ctx, SLUG_A, 'acao-amb.json'))
      // pedido acima de 64 KB: o executor responde a recusa pelo id (o que a ponte espera)
      const grande = pedirAmb(ctx, SLUG_A, { texto: 'x'.repeat(70_000) })
      const rg = await respostaDeAmb(ctx, SLUG_A, grande)
      igual(rg.ok, false)
      assert.match(rg.saida, /64 KB/)
      igual(opsDeAmbiente(ctx), 0)
      // o mesmo com o `id` no FIM do arquivo (a ordem das chaves não é contrato)
      const arqG = acaoArq(ctx, SLUG_A, 'acao-amb.json')
      writeFileSync(
        arqG,
        JSON.stringify({ tipo: 'ambiente', texto: 'y'.repeat(70_000), id: 'amb-fim-do-arquivo' })
      )
      const rg2 = await respostaDeAmb(ctx, SLUG_A, 'amb-fim-do-arquivo')
      igual(rg2.ok, false)
      igual(opsDeAmbiente(ctx), 0)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'ambiente: sem ambiente.mjs na ponte da VPS, pasta que não existe e pasta que é link para fora do projeto são recusadas pela VPS (a última barreira) sem rodar nada',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      // sem o script
      let id = pedirAmb(ctx, SLUG_A)
      let r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, false)
      assert.match(r.saida, /ambiente\.mjs/)
      plantarAmbiente(ctx)
      // pasta inexistente
      id = pedirAmb(ctx, SLUG_A, { pasta: 'projetos/laboratorio/nao-existe' })
      r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, false)
      assert.match(r.saida, /pasta/)
      // link para uma pasta de fora do projeto
      const fora = join(ctx.m.raiz, 'fora-do-projeto')
      mkdirSync(fora)
      symlinkSync(fora, join(ctx.m.vpsHome, 'projetos', 'laboratorio', 'escapa'))
      id = pedirAmb(ctx, SLUG_A, { pasta: 'projetos/laboratorio/escapa' })
      r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, false)
      assert.match(r.saida, /pasta/)
      // o auxiliar da VPS valida de novo a forma (chamado direto, como um executor adulterado faria)
      for (const args of [
        { funcao: 'escrever' },
        { pasta: 'projetos/outro/A' },
        { ambiente: 'a/b' }
      ]) {
        const x = await ctx.exe.vpsOp(
          'ambiente-ler',
          {
            apelido: 'laboratorio',
            pasta: 'projetos/laboratorio/A',
            funcao: 'sql',
            ambiente: 'homolog',
            timeoutMs: 20_000,
            ...args
          },
          { entrada: Buffer.from('select 1') }
        )
        igual(x.ok, false, JSON.stringify(args))
      }
      const vazio = await ctx.exe.vpsOp(
        'ambiente-ler',
        {
          apelido: 'laboratorio',
          pasta: 'projetos/laboratorio/A',
          funcao: 'sql',
          ambiente: 'homolog'
        },
        { entrada: Buffer.alloc(0) }
      )
      igual(vazio.ok, false, 'texto vazio')
      igual(chamadasDoAmbiente(ctx).length, 0, 'nada rodou')
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'ambiente: o mesmo id não roda duas vezes (regrava o mesmo resultado); um pedido de git e um de ambiente ao mesmo tempo são atendidos, cada um no seu arquivo, e o de ambiente (lento) não segura o ciclo da sessão',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      const id = pedirAmb(ctx, SLUG_A, { texto: 'select 1' })
      const r1 = await respostaDeAmb(ctx, SLUG_A, id)
      igual(chamadasDoAmbiente(ctx).length, 1)
      pedirAmb(ctx, SLUG_A, { id, texto: 'select 1' })
      const r2 = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r2, r1, 'o mesmo resultado, sem executar')
      igual(chamadasDoAmbiente(ctx).length, 1, 'o ambiente não rodou de novo')
      // um executor novo sobre o mesmo estado sabe o último id (e que foi entregue)
      const exe2 = novoExecutor(ctx.m, ctx.d, () => ctx.t, { logs: ctx.logs, cfg: cfgMulti(ctx.m) })
      igual(exe2.estado.sessoes[chaveAt(SLUG_A)].ambiente.id, id)
      // git + ambiente ao mesmo tempo; o ambiente leva 1,5 s
      modoDoAmbiente(ctx, 'lento')
      const idAmb = pedirAmb(ctx, SLUG_A, { texto: 'select 2' })
      const idGit = pedirAcao(ctx, SLUG_A, {
        repositorio: 'projetos/laboratorio/A',
        args: ['ls-remote', '--heads', 'origin']
      })
      const rGit = await resultadoDeAcao(ctx, SLUG_A, idGit)
      igual(rGit.ok, true, rGit.saida)
      igual(rGit.id, idGit)
      // o git já foi respondido e o ambiente ainda está em curso, em segundo plano: o ciclo da sessão não ficou preso nele
      assert.ok(ctx.exe.ambEmCurso.has(chaveAt(SLUG_A)), 'o ambiente ainda em curso')
      assert.ok(!existsSync(acaoArq(ctx, SLUG_A, 'acao-amb-resultado.json')))
      assert.ok(
        !ctx.exe.ocupadas.has(chaveAt(SLUG_A)),
        'o ciclo da sessão não está preso no ambiente'
      )
      const rAmb = await respostaDeAmb(ctx, SLUG_A, idAmb)
      igual(rAmb.ok, true)
      igual(rAmb.id, idAmb)
      igual(rAmb.resultado.saida, 'linhas: homolog:8')
      assert.ok(!existsSync(acaoArq(ctx, SLUG_A, 'acao-resultado.json')), 'o do git já fora lido')
      // enquanto um pedido de ambiente corre, o git de outro pedido também passa (canais independentes, nos dois sentidos)
      const idAmb2 = pedirAmb(ctx, SLUG_A, { texto: 'select 3' })
      const idGit2 = pedirAcao(ctx, SLUG_A, {
        repositorio: 'projetos/laboratorio/B',
        args: ['ls-remote', '--heads', 'origin']
      })
      igual((await resultadoDeAcao(ctx, SLUG_A, idGit2)).ok, true)
      igual((await respostaDeAmb(ctx, SLUG_A, idAmb2)).ok, true)
      igual(chamadasDoAmbiente(ctx).length, 3)
    } finally {
      await limpar(ctx)
    }
  }
)

// --- os nomes do ambiente junto da ficha ------------------------------------------------------------------------------
const nomesDaInstancia = (ctx) =>
  join(acessosDaInstancia(ctx), 'laboratorio', 'nomes-do-ambiente.json')

await caso(
  'nomes do ambiente: válido é gravado em 600 reserializado (com e sem VPN, e mesmo sem ficha); só contagens no registro, nunca os nomes',
  async () => {
    const ctx = iniciarComFicha('nomes-ok')
    try {
      await lancarMulti(ctx)
      const arq = nomesDaInstancia(ctx)
      igual(
        readFileSync(arq, 'utf8'),
        JSON.stringify({
          prefixosDoBanco: ['HML_', 'DEV_1'],
          vpn: { tipo: 'openvpn', ligarNaAtividade: true }
        })
      )
      igual(statSync(arq).mode & 0o777, 0o600)
      igual(statSync(join(acessosDaInstancia(ctx), 'laboratorio')).mode & 0o777, 0o700)
      igual(arquivosDe(acessosDaInstancia(ctx)), [
        'laboratorio/',
        'laboratorio/ACESSOS.md',
        'laboratorio/nomes-do-ambiente.json'
      ])
      assert.ok(
        ctx.logs.some((l) =>
          /nomes do ambiente: 2 prefixo\(s\) do banco, com VPN desceram/.test(l)
        ),
        ctx.logs.join('\n')
      )
      semAmbienteNoRegistro(ctx, ['HML_', 'DEV_1', 'openvpn'])
    } finally {
      await limpar(ctx)
    }
    const ctx2 = iniciarComFicha('nomes-sem-vpn')
    try {
      await lancarMulti(ctx2)
      igual(readFileSync(nomesDaInstancia(ctx2), 'utf8'), '{"prefixosDoBanco":["HML_"]}')
      assert.ok(
        ctx2.logs.some((l) =>
          /nomes do ambiente: 1 prefixo\(s\) do banco, sem VPN desceram/.test(l)
        )
      )
    } finally {
      await limpar(ctx2)
    }
    // independente da ficha: markdown fora do padrão, nomes válidos
    const ctx3 = iniciarComFicha('nomes-sem-ficha')
    try {
      await lancarMulti(ctx3)
      igual(arquivosDe(acessosDaInstancia(ctx3)), [
        'laboratorio/',
        'laboratorio/nomes-do-ambiente.json'
      ])
      igual(JSON.parse(readFileSync(nomesDaInstancia(ctx3), 'utf8')).vpn, {
        tipo: 'wireguard',
        ligarNaAtividade: false
      })
      igual(sessaoAt(ctx3, SLUG_A).fase, 'ativa')
    } finally {
      await limpar(ctx3)
    }
  }
)

await caso(
  'nomes do ambiente: chave a mais, prefixo fora do padrão, lista grande demais, vpn torta e campo que não é objeto não gravam nada e vão ao registro sem os nomes; campo ausente não grava e não registra erro; a instância também recusa a forma torta',
  async () => {
    for (const modo of [
      'nomes-chave-a-mais',
      'nomes-prefixo-ruim',
      'nomes-lista-grande',
      'nomes-vpn-ruim',
      'nomes-lixo'
    ]) {
      const ctx = iniciarComFicha(modo)
      try {
        await lancarMulti(ctx)
        assert.ok(!existsSync(nomesDaInstancia(ctx)), modo)
        // a ficha em si desceu normalmente
        igual(arquivosDe(acessosDaInstancia(ctx)), ['laboratorio/', 'laboratorio/ACESSOS.md'], modo)
        assert.ok(
          ctx.logs.some((l) => /nomes do ambiente: fora da forma/.test(l)),
          `${modo}: ${ctx.logs.join('\n')}`
        )
        semAmbienteNoRegistro(ctx, ['NOME-MARCADO', 'HML_', 'hml_'])
        igual(sessaoAt(ctx, SLUG_A).fase, 'ativa', modo)
      } finally {
        await limpar(ctx)
      }
    }
    const ctx = iniciarComFicha('ok')
    try {
      await lancarMulti(ctx)
      assert.ok(!existsSync(nomesDaInstancia(ctx)))
      assert.ok(
        !ctx.logs.some((l) => /nomes do ambiente/.test(l)),
        'ausência não é erro nem registro'
      )
      // a barreira da instância: forma torta chamada direto não grava
      for (const nomes of [
        { prefixosDoBanco: ['x'] },
        { prefixosDoBanco: ['A_'], extra: 1 },
        { prefixosDoBanco: ['A_'], vpn: { tipo: 'x y', ligarNaAtividade: true } },
        [],
        'x'
      ]) {
        const r = await ctx.exe.instOp(nomeAt(SLUG_A), 'ficha-gravar', {
          apelido: 'laboratorio',
          markdown: null,
          nomes
        })
        igual(r.nomes, false, JSON.stringify(nomes))
        assert.ok(!existsSync(nomesDaInstancia(ctx)))
      }
    } finally {
      await limpar(ctx)
    }
  }
)

// --- a branch que já existia: só publica se o pedido a cita -----------------------------------------------------------
const PEDIDO_CITANDO =
  'Continue na branch `legado` e em ja-no-remoto. Use depois-do-lancamento (já existe lá), mas NÃO feat/x-2. A base 6.6.1 e HEAD também aparecem aqui. Avise o dono.'

await caso(
  'branch preexistente: citada no pedido libera (local antiga, só no remoto ao nascer, e criada no remoto depois do lançamento); não citada, citada pela metade (feat/x-2) e a base/HEAD citadas continuam recusadas; o registro diz que foi por citação',
  async () => {
    const ctx = iniciarMulti({ textoDoPedido: PEDIDO_CITANDO })
    try {
      await lancarMulti(ctx)
      igual(
        sessaoAt(ctx, SLUG_A).textoDoPedido,
        PEDIDO_CITANDO,
        'o texto vem do pedido.json da VPS'
      )
      const bareA = ctx.m.repos.A.bare
      // 1. `legado` estava em refs/heads do clone ao nascer e o pedido a cita
      let r = await pedir(ctx, 'A', ['push', '-u', 'origin', 'legado'])
      igual(r.ok, true, r.saida)
      assert.ok(refsDoOrigin(ctx, 'A').includes('refs/heads/legado'))
      assert.ok(
        ctx.logs.some((l) =>
          /git a pedido push-u projetos\/laboratorio\/A legado \(branch que já existia, liberada porque o pedido a cita\): ok$/.test(
            l
          )
        ),
        ctx.logs.filter((l) => /git a pedido/.test(l)).join('\n')
      )
      igual(sessaoAt(ctx, SLUG_A).preexistentes['projetos/laboratorio/A'].legado, true)
      // ... e apagar essa branch NUNCA vai por procuração, mesmo ela estando em `publicadas`
      assert.ok('legado' in sessaoAt(ctx, SLUG_A).publicadas['projetos/laboratorio/A'])
      r = await pedir(ctx, 'A', ['push', 'origin', '--delete', 'legado'])
      igual(r.ok, false)
      assert.match(r.saida, /já existia antes desta atividade: apagar é com o Jean/)
      assert.ok(refsDoOrigin(ctx, 'A').includes('refs/heads/legado'), 'continua no remoto')
      // 2. `ja-no-remoto` estava só no remoto (remotasIniciais) e o pedido a cita: um commit novo da instância sobe
      commitNaInstancia(ctx, 'A', 'ja-no-remoto')
      r = await pedir(ctx, 'A', ['push', '-u', 'origin', 'ja-no-remoto'])
      igual(r.ok, true, r.saida)
      // 3. criada no remoto DEPOIS do lançamento (fora de remotasIniciais): só o ls-remote sabe; o pedido a cita
      ctx.m.repos.A.git('push', '-q', 'origin', 'HEAD:refs/heads/depois-do-lancamento')
      commitNaInstancia(ctx, 'A', 'depois-do-lancamento')
      assert.ok(
        !(
          'depois-do-lancamento' in
          sessaoAt(ctx, SLUG_A).refs['projetos/laboratorio/A'].remotasIniciais
        )
      )
      r = await pedir(ctx, 'A', ['push', '-u', 'origin', 'depois-do-lancamento'])
      igual(r.ok, true, r.saida)
      igual(
        sessaoAt(ctx, SLUG_A).preexistentes['projetos/laboratorio/A']['depois-do-lancamento'],
        true
      )
      // 4. `feat/x-2` existe no remoto, o pedido só tem "NÃO feat/x-2"... que é a citação do nome exato: cita, então libera.
      //    O que NÃO cita é `feat/x` quando só `feat/x-2` aparece, e `feat/xy`:
      for (const b of ['feat/x', 'feat/xy']) {
        ctx.m.repos.A.git('push', '-q', 'origin', `HEAD:refs/heads/${b}`)
        commitNaInstancia(ctx, 'A', b)
        const antes = refsDoOrigin(ctx, 'A')
        r = await pedir(ctx, 'A', ['push', '-u', 'origin', b])
        igual(r.ok, false, b)
        assert.match(r.saida, /já existia/, b)
        assert.match(r.saida, /o pedido não a cita/, b)
        assert.match(r.saida, /nascida na atividade ou citada no pedido/, b)
        igual(refsDoOrigin(ctx, 'A'), antes, `${b}: o origin não mudou`)
      }
      // 5. a base e HEAD, citadas ou não, seguem recusadas
      for (const [b, m] of [
        ['6.6.1', /base do repositório/],
        ['HEAD', /HEAD/]
      ]) {
        r = await pedir(ctx, 'A', ['push', '-u', 'origin', b])
        igual(r.ok, false, b)
        assert.match(r.saida, m, b)
      }
      void bareA
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'branch preexistente: sem citar no pedido (texto vazio ou outro texto), a local antiga, a só-do-remoto e a criada no remoto depois do lançamento são recusadas; a nascida na atividade publica e apaga como antes; ls-remote que falha recusa dizendo que não deu para conferir',
  async () => {
    const ctx = iniciarMulti({ textoDoPedido: 'Faça a tela de login nova; não mexa em mais nada.' })
    try {
      await lancarMulti(ctx)
      const recusas = [
        ['legado', /já existia.*não a cita/],
        ['ja-no-remoto', /já existia.*não a cita/]
      ]
      commitNaInstancia(ctx, 'A', 'ja-no-remoto')
      for (const [b, m] of recusas) {
        const r = await pedir(ctx, 'A', ['push', '-u', 'origin', b])
        igual(r.ok, false, b)
        assert.match(r.saida, m, b)
      }
      // criada no remoto depois do lançamento: o furo antigo (a VPS ainda não a conhecia)
      ctx.m.repos.A.git('push', '-q', 'origin', 'HEAD:refs/heads/surgiu-depois')
      commitNaInstancia(ctx, 'A', 'surgiu-depois')
      const antes = refsDoOrigin(ctx, 'A')
      let r = await pedir(ctx, 'A', ['push', '-u', 'origin', 'surgiu-depois'])
      igual(r.ok, false)
      assert.match(r.saida, /já existia.*não a cita/)
      igual(refsDoOrigin(ctx, 'A'), antes)
      igual(sessaoAt(ctx, SLUG_A).preexistentes?.['projetos/laboratorio/A'] ?? {}, {})
      // nascida na atividade: publica (com um ls-remote antes) e apaga, como sempre
      commitNaInstancia(ctx, 'A', 'mikoshi/nascida')
      const lsAntes = ctx.d.ops.filter(
        (o) => o.op === 'git-remoto' && o.args.args[0] === 'ls-remote'
      ).length
      r = await pedir(ctx, 'A', ['push', '-u', 'origin', 'mikoshi/nascida'])
      igual(r.ok, true, r.saida)
      assert.ok(
        ctx.d.ops.filter((o) => o.op === 'git-remoto' && o.args.args[0] === 'ls-remote').length >
          lsAntes,
        'conferiu o remoto antes do primeiro push'
      )
      assert.ok(!ctx.logs.some((l) => /mikoshi\/nascida \(branch que já existia/.test(l)))
      r = await pedir(ctx, 'A', ['push', 'origin', '--delete', 'mikoshi/nascida'])
      igual(r.ok, true, r.saida)
      assert.ok(!refsDoOrigin(ctx, 'A').includes('refs/heads/mikoshi/nascida'))
      // o ls-remote falha (o remoto do clone de B some): recusa, e nada foi publicado
      commitNaInstancia(ctx, 'B', 'mikoshi/b-nova')
      ctx.m.repos.B.git('remote', 'set-url', 'origin', join(ctx.m.raiz, 'nao-existe.git'))
      r = await pedir(ctx, 'B', ['push', '-u', 'origin', 'mikoshi/b-nova'], { timeoutMs: 8000 })
      igual(r.ok, false)
      assert.match(r.saida, /não deu para conferir/)
      igual(refsDoOrigin(ctx, 'B').includes('mikoshi/b-nova'), false)
    } finally {
      await limpar(ctx)
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// OS DOIS LADOS JUNTOS (18/12): o cliente de verdade da ponte (`ponte/ambiente-por-procuracao.mjs`) contra o executor de verdade, a CLI
// de verdade (`ponte/ambiente.mjs`) na VPS de mentira, e a ficha de verdade (`ponte/ficha-para-instancia.mjs`) até `lerNomesDoAmbiente`.
// Os dois lados foram escritos por agentes diferentes em cima de um contrato em texto: estes casos são o que os prova encaixados.
// ---------------------------------------------------------------------------------------------------------------------
/** Chama o cliente de verdade (com o `MIKOSHI_ACAO_BASE` que a ponte de dentro da instância recebe) e roda os ciclos do executor até ele voltar. */
async function pelaPonte(ctx, pedido, opcoes = {}) {
  let fim = false
  const casa = ctx.d.casa(nomeAt(SLUG_A))
  const p = pedirAoAmbientePelaVps(
    { pastaProjeto: join(casa, 'projetos/laboratorio/A'), ...pedido },
    {
      ambiente: { MIKOSHI_ACAO_BASE: join(sessoesDa(ctx, SLUG_A), CHAVE) },
      casa,
      timeoutMs: 20_000,
      esperaMs: 30_000,
      passoMs: 20,
      ...opcoes
    }
  ).finally(() => (fim = true))
  await ate(ctx, () => fim, 'o cliente da ponte receber a resposta')
  return p
}
const restosDoCanal = (ctx) =>
  ['acao-amb.json', 'acao-amb-resultado.json']
    .map((suf) => acaoArq(ctx, SLUG_A, suf))
    .filter((a) => existsSync(a))
const PREFIXO_VPS = 'sem acesso ao ambiente pela VPS'

await caso(
  'cruzado: o cliente da ponte e o executor: resultado inteiro, canal limpo depois, duas chamadas seguidas, ok:false da função sem o prefixo, recusa de forma do executor com o prefixo',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      const texto = `select 'a"b', "ç" from t\n-- $(x)`
      let r = await pelaPonte(ctx, { funcao: 'sql', nomeAmbiente: 'homolog', texto })
      igual(r, {
        ok: true,
        saida: `linhas: homolog:${texto.length}`,
        truncado: false,
        duracaoMs: 12
      })
      igual(restosDoCanal(ctx), [], 'nem pedido nem resposta sobram na instância')
      // o canal não fica preso: a segunda chamada (outra função, outra pasta do projeto) volta igual
      r = await pelaPonte(ctx, {
        funcao: 'comando',
        pastaProjeto: join(ctx.d.casa(nomeAt(SLUG_A)), 'projetos/laboratorio'),
        nomeAmbiente: 'homolog',
        texto: 'ls'
      })
      igual(r.ok, true, JSON.stringify(r))
      igual(r.saida, 'linhas: homolog:2')
      igual(restosDoCanal(ctx), [])
      igual(chamadasDoAmbiente(ctx).length, 2)
      // a guarda da VPS recusou: é RESULTADO da função, volta tal qual e SEM o prefixo de "não chegou à VPS"
      modoDoAmbiente(ctx, 'guarda')
      r = await pelaPonte(ctx, { funcao: 'sql', nomeAmbiente: 'homolog', texto: 'delete from t' })
      igual(r, { ok: false, saida: 'a guarda recusou: só leitura', truncado: false, duracaoMs: 3 })
      assert.ok(!r.saida.includes(PREFIXO_VPS))
      // o que o ambiente.mjs não devolveu legível NÃO é resultado: o executor responde ok:false e o cliente põe o prefixo
      modoDoAmbiente(ctx, 'lixo')
      r = await pelaPonte(ctx, { funcao: 'sql', nomeAmbiente: 'homolog', texto: 'select 1' })
      igual(r.ok, false)
      assert.match(r.saida, new RegExp(`^${PREFIXO_VPS}: .*não devolveu um resultado legível`))
      // recusa de FORMA do executor: pasta de outro apelido (o cliente a manda relativa à casa, como é) volta com o prefixo
      const antes = opsDeAmbiente(ctx)
      r = await pelaPonte(ctx, {
        funcao: 'sql',
        pastaProjeto: join(ctx.d.casa(nomeAt(SLUG_A)), 'projetos/outro/A'),
        nomeAmbiente: 'homolog',
        texto: 'select 1'
      })
      igual(r.ok, false)
      assert.match(r.saida, new RegExp(`^${PREFIXO_VPS}: a pasta tem de ser projetos/<apelido`))
      igual(opsDeAmbiente(ctx), antes, 'a VPS nem foi chamada')
      igual(restosDoCanal(ctx), [])
      // resposta de um pedido ANTIGO largada no canal: o cliente a ignora (id diferente) e o executor a sobrescreve com a certa
      writeFileSync(
        acaoArq(ctx, SLUG_A, 'acao-amb-resultado.json'),
        JSON.stringify({ id: 'amb-antigo-1234', ok: true, resultado: { ok: true, saida: 'VELHA' } })
      )
      modoDoAmbiente(ctx, 'ok')
      r = await pelaPonte(ctx, { funcao: 'sql', nomeAmbiente: 'homolog', texto: 'select 1' })
      igual(r.saida, 'linhas: homolog:8')
      igual(restosDoCanal(ctx), [])
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'cruzado: a CLI de verdade na VPS: ambiente que não existe volta como RESULTADO (linha de JSON lida, saída 1), mesmo com MIKOSHI_ACAO_BASE no processo (a VPS não pede a si mesma)',
  async () => {
    const ctx = iniciarMulti()
    const antes = process.env.MIKOSHI_ACAO_BASE
    try {
      await lancarMulti(ctx)
      const ponte = join(ctx.m.vpsHome, 'mikoshi-ponte')
      // o que `ambiente.mjs` importa (conferido pelos `import`): o bundle de ambientes e o cliente da procuração; o resto é Node
      for (const arq of ['ambiente.mjs', 'ambientes.bundle.mjs', 'ambiente-por-procuracao.mjs'])
        writeFileSync(join(ponte, arq), readFileSync(join(PONTE_DO_REPO, arq)))
      // um projeto com OUTRO ambiente: o pedido é por um que ele não tem (para antes de VPN e de ssh)
      const dirAmb = join(ctx.m.vpsReal, 'projetos/laboratorio/A/docs/.IA/environment')
      mkdirSync(dirAmb, { recursive: true })
      writeFileSync(
        join(dirAmb, 'ambientes.json'),
        JSON.stringify({ homolog: { host: 'h.invalido', pasta: '/srv/x', branchBase: 'main' } })
      )
      // quem chama (este processo) tem a variável: o filho de `ambiente-ler` não a herda e a CLI ainda a apaga
      process.env.MIKOSHI_ACAO_BASE = '/nao-deve-passar'
      for (const funcao of ['comando', 'sql']) {
        const id = pedirAmb(ctx, SLUG_A, { funcao, ambiente: 'nao-existe', texto: 'ls -la' })
        const r = await respostaDeAmb(ctx, SLUG_A, id)
        igual(r.ok, true, JSON.stringify(r))
        igual(r.resultado.ok, false, funcao)
        assert.ok(
          r.resultado.saida.startsWith('ambiente "nao-existe" não existe'),
          r.resultado.saida
        )
        igual(typeof r.resultado.duracaoMs, 'number')
      }
      // e pelo cliente de verdade, a resposta chega ao agente sem o prefixo de falha de transporte
      const r = await pelaPonte(ctx, { funcao: 'comando', nomeAmbiente: 'nao-existe', texto: 'ls' })
      igual(r.ok, false)
      assert.ok(r.saida.startsWith('ambiente "nao-existe" não existe'), r.saida)
      igual(restosDoCanal(ctx), [])
    } finally {
      if (antes === undefined) delete process.env.MIKOSHI_ACAO_BASE
      else process.env.MIKOSHI_ACAO_BASE = antes
      await limpar(ctx)
    }
  }
)

await caso(
  'cruzado: a ficha de verdade da VPS vira nomes-do-ambiente.json na instância (600, só nomes, nenhum valor em arquivo nem no registro) e lerNomesDoAmbiente da ponte aceita o que o executor gravou',
  async () => {
    const V1 = 'valor-reconhecivel-1'
    const V2 = 'valor-reconhecivel-2'
    const V3 = 'perfil-reconhecivel-3'
    const ctx = iniciarMulti()
    comScriptReal(ctx, FICHA_DE_VERDADE)
    try {
      const dir = join(ctx.m.vpsReal, 'acessos', 'laboratorio')
      writeFileSync(join(dir, 'segredos.env'), `HML_DB_HOST=${V1}\nHML_DB_PASS=${V2}\n`)
      mkdirSync(join(dir, 'vpn'), { recursive: true })
      // o leitor da ponte só aceita `openvpn3` com um perfil de nome válido (senão a VPN vira "invalida")
      writeFileSync(
        join(dir, 'vpn', 'config.json'),
        JSON.stringify({ tipo: 'openvpn3', perfil: V3, ligarNaAtividade: true })
      )
      await lancarMulti(ctx)
      const casa = ctx.d.casa(nomeAt(SLUG_A))
      const arq = join(casa, 'acessos', 'laboratorio', 'nomes-do-ambiente.json')
      igual(
        JSON.parse(readFileSync(arq, 'utf8')),
        { prefixosDoBanco: ['HML_'], vpn: { tipo: 'openvpn3', ligarNaAtividade: true } },
        readFileSync(arq, 'utf8')
      )
      igual(statSync(arq).mode & 0o777, 0o600)
      igual(arquivosDe(join(casa, 'acessos')), [
        'laboratorio/',
        'laboratorio/ACESSOS.md',
        'laboratorio/nomes-do-ambiente.json'
      ])
      igual(citamAlgum(casa, [V1, V2, V3, 'HML_DB_PASS']), [], 'nenhum valor na instância')
      igual(
        [V1, V2, V3].filter((t) => registroDoExecutor(ctx).includes(t)),
        [],
        'nenhum valor no registro'
      )
      // ida e volta: o leitor da ponte (pelo bundle que o exporta) aceita o arquivo do executor, só sob a instância
      const b = await import(pathToFileURL(join(PONTE_DO_REPO, 'ambientes.bundle.mjs')).href)
      const fs = { existsSync, readFileSync }
      igual(b.lerNomesDoAmbiente(arq, fs, { MIKOSHI_ACAO_BASE: '/x' }), {
        prefixosDoBanco: ['HML_'],
        vpn: { tipo: 'openvpn3', ligarNaAtividade: true }
      })
      igual(b.lerNomesDoAmbiente(arq, fs, {}), null, 'fora da instância nada muda')
    } finally {
      await limpar(ctx)
    }
  }
)

// --- a ESCRITA no ambiente do cliente: o ok do dono conferido pelo executor -----------------------------------------------------
await caso(
  'escrita núcleo: a forma do cartão (só dígitos, só na escrita), o que o executor guarda de uma pergunta e a decisão peça a peça',
  () => {
    const bom = {
      id: 'amb-12345678',
      tipo: 'ambiente',
      funcao: 'escrita',
      pasta: 'projetos/laboratorio/A',
      ambiente: 'homolog',
      texto: 'update t set x = 1',
      timeoutMs: 420_000,
      cartao: '1766000000001'
    }
    const v = validarPedidoDeAmbiente(bom, 'laboratorio')
    assert.ok(v.ok, v.motivo)
    igual([v.funcao, v.cartao, v.timeoutMs], ['escrita', '1766000000001', 420_000])
    igual(validarPedidoDeAmbiente({ ...bom, cartao: undefined }, 'laboratorio').cartao, null)
    igual(validarPedidoDeAmbiente({ ...bom, cartao: null }, 'laboratorio').cartao, null)
    for (const cartao of ['', 'abc', '12 3', '1'.repeat(21), 7, ['1'], '١٢٣'])
      assert.match(validarPedidoDeAmbiente({ ...bom, cartao }, 'laboratorio').motivo, /cartão/)
    igual(validarPedidoDeAmbiente({ ...bom, cartao: '1'.repeat(20) }, 'laboratorio').ok, true)
    // o cartão é coisa da escrita: numa leitura não passa
    assert.match(
      validarPedidoDeAmbiente({ ...bom, funcao: 'sql' }, 'laboratorio').motivo,
      /levam cartão/
    )
    igual(cercaDoComando('x'), '```\nx\n```')

    const pergunta = (c, extra = {}) => ({
      id: '1766000000001',
      tipo: 'pergunta',
      texto: `Rodar?\n${cercaDoComando(c)}\nok?`,
      acao: { funcao: 'escrita', ambiente: 'homolog', pasta: 'projetos/laboratorio/A', comando: c },
      ...extra
    })
    const cmd = "update t set x = 'a`b' where y = 1\n-- fim"
    // só pergunta de escrita é guardada, e o comando NÃO fica (só o hash)
    const reg = {}
    igual(
      notarCartaoDeEscrita(reg, {
        id: 'c:pergunta.json',
        de: 'inst',
        objeto: { id: '1', tipo: 'gate-merge' },
        agoraMs: 1
      }),
      false
    )
    igual(
      notarCartaoDeEscrita(reg, {
        id: 'c:pergunta.json',
        de: 'vps',
        objeto: pergunta(cmd),
        agoraMs: 1
      }),
      false,
      'pergunta que vem da VPS não é cartão'
    )
    igual(
      notarCartaoDeEscrita(reg, {
        id: 'c:pergunta.json',
        de: 'inst',
        objeto: pergunta(cmd, { tipo: 'gate-merge' }),
        agoraMs: 1
      }),
      false
    )
    igual(
      notarCartaoDeEscrita(reg, {
        id: 'c:pergunta.json',
        de: 'inst',
        objeto: pergunta(cmd, { acao: { funcao: 'sql', ambiente: 'a', pasta: 'b', comando: 'c' } }),
        agoraMs: 1
      }),
      false
    )
    igual(reg, {})
    igual(
      notarCartaoDeEscrita(reg, {
        id: 'c:pergunta.json',
        de: 'inst',
        objeto: pergunta(cmd),
        agoraMs: 100
      }),
      true
    )
    assert.ok(!JSON.stringify(reg).includes('update t'), 'o comando não fica no estado')
    igual(reg['1766000000001'].contem, true)
    const pedido = { ambiente: 'homolog', pasta: 'projetos/laboratorio/A', texto: cmd }
    const decide = (agoraMs, p = pedido) =>
      decidirEscrita({ registro: reg, cartao: '1766000000001', pedido: p, agoraMs })
    // sem resposta ainda: espera
    igual(decide(200).aguardar, true)
    // resposta que não vale: de outra origem, com a marca de dublê, "Não executar", outro rótulo
    const resp = (texto, extra = {}) => ({ id: '1766000000001', texto, ...extra })
    igual(
      notarCartaoDeEscrita(reg, {
        id: 'c:resposta.json',
        de: 'inst',
        objeto: resp('Executar — ok'),
        agoraMs: 300
      }),
      false,
      'a instância não prova nada'
    )
    igual(
      notarCartaoDeEscrita(reg, {
        id: 'c:resposta.json',
        de: 'vps',
        objeto: resp('Executar — ok', { respondidoPor: 'prazo' }),
        agoraMs: 300
      }),
      false
    )
    igual(
      notarCartaoDeEscrita(reg, {
        id: 'c:resposta.json',
        de: 'vps',
        objeto: resp('Não executar — ok'),
        agoraMs: 300
      }),
      false
    )
    igual(
      notarCartaoDeEscrita(reg, {
        id: 'c:resposta.json',
        de: 'vps',
        objeto: resp('Executar'),
        agoraMs: 300
      }),
      false
    )
    igual(
      notarCartaoDeEscrita(reg, {
        id: 'c:resposta.json',
        de: 'vps',
        objeto: resp('executar — ok'),
        agoraMs: 300
      }),
      false
    )
    igual(
      notarCartaoDeEscrita(reg, {
        id: 'c:resposta.json',
        de: 'vps',
        objeto: resp('Executar - ok'),
        agoraMs: 300
      }),
      false,
      'o travessão é parte do rótulo'
    )
    igual(decide(300).aguardar, true)
    // o ok vale: com 10 min exatos sim, passado um milissegundo não
    igual(
      notarCartaoDeEscrita(reg, {
        id: 'c:resposta.json',
        de: 'vps',
        objeto: resp('Executar — vai'),
        agoraMs: 1000
      }),
      true
    )
    igual(decide(1000), { ok: true })
    igual(decide(1000 + ESCRITA.OK_VALE_MS), { ok: true })
    const velho = decide(1001 + ESCRITA.OK_VALE_MS)
    assert.ok(!velho.ok && !velho.aguardar && /10 min/.test(velho.motivo))
    assert.ok(!decide(999).ok, 'relógio que andou para trás não vale')
    // pedido diferente do cartão: comando (um byte), ambiente, pasta
    for (const p of [
      { ...pedido, texto: `${cmd} ` },
      { ...pedido, texto: cmd.replace('x = ', 'x =') },
      { ...pedido, ambiente: 'outro' },
      { ...pedido, pasta: 'projetos/laboratorio/B' }
    ]) {
      const d = decide(1000, p)
      assert.ok(!d.ok && !d.aguardar && /não é o que o cartão mostrou/.test(d.motivo))
      assert.ok(!d.motivo.includes('update'), 'o motivo não repete o comando')
    }
    // resposta "Não executar" depois retira o ok que ainda não foi usado; ok de novo volta
    igual(
      notarCartaoDeEscrita(reg, {
        id: 'c:resposta.json',
        de: 'vps',
        objeto: resp('Não executar — melhor não'),
        agoraMs: 2000
      }),
      true
    )
    igual(decide(2000).aguardar, true)
    // cartão reescrito com o mesmo id e outro conteúdo: contestado para sempre
    igual(
      notarCartaoDeEscrita(reg, {
        id: 'c:pergunta.json',
        de: 'inst',
        objeto: pergunta(cmd),
        agoraMs: 2100
      }),
      false,
      'a mesma pergunta de novo não muda nada'
    )
    igual(
      notarCartaoDeEscrita(reg, {
        id: 'c:pergunta.json',
        de: 'inst',
        objeto: pergunta(`${cmd} -- e mais`),
        agoraMs: 2200
      }),
      true
    )
    assert.match(decide(2200).motivo, /reescrito/)
    // o texto sem as cercas (ou com o comando diferente entre elas) não mostra o comando ao dono
    const reg2 = {}
    notarCartaoDeEscrita(reg2, {
      id: 'c:pergunta.json',
      de: 'inst',
      objeto: pergunta(cmd, { texto: `Rodar ${cmd}?` }),
      agoraMs: 1
    })
    notarCartaoDeEscrita(reg2, {
      id: 'c:resposta.json',
      de: 'vps',
      objeto: resp('Executar — x'),
      agoraMs: 2
    })
    assert.match(
      decidirEscrita({ registro: reg2, cartao: '1766000000001', pedido, agoraMs: 3 }).motivo,
      /cercas/
    )
    const reg3 = {}
    notarCartaoDeEscrita(reg3, {
      id: 'c:pergunta.json',
      de: 'inst',
      objeto: pergunta(cmd, { texto: `Rodar?\n${cercaDoComando('outra coisa')}` }),
      agoraMs: 1
    })
    igual(reg3['1766000000001'].contem, false)
    // a resposta que chega ANTES da pergunta (mesmo ciclo do espelho) fica guardada e vale depois dela
    const reg4 = {}
    notarCartaoDeEscrita(reg4, {
      id: 'c:resposta.json',
      de: 'vps',
      objeto: resp('Executar — x'),
      agoraMs: 5
    })
    igual(
      decidirEscrita({ registro: reg4, cartao: '1766000000001', pedido, agoraMs: 6 }).aguardar,
      true
    )
    notarCartaoDeEscrita(reg4, {
      id: 'c:pergunta.json',
      de: 'inst',
      objeto: pergunta(cmd),
      agoraMs: 7
    })
    igual(decidirEscrita({ registro: reg4, cartao: '1766000000001', pedido, agoraMs: 8 }), {
      ok: true
    })
    // resposta comum (sem registro) não vira registro
    const reg5 = {}
    igual(
      notarCartaoDeEscrita(reg5, {
        id: 'c:resposta.json',
        de: 'vps',
        objeto: resp('Aprovar — x'),
        agoraMs: 5
      }),
      false
    )
    igual(reg5, {})
    // cartão que o executor nunca viu
    igual(decidirEscrita({ registro: {}, cartao: '9', pedido, agoraMs: 1 }).aguardar, true)
    // o teto: só os 50 mais recentes
    const grande = {}
    for (let i = 0; i < 70; i++)
      notarCartaoDeEscrita(grande, {
        id: 'c:pergunta.json',
        de: 'inst',
        objeto: pergunta('c', { id: String(1766000000000 + i) }),
        agoraMs: i
      })
    igual(Object.keys(grande).length, 50)
    assert.ok(!('1766000000000' in grande) && '1766000000069' in grande)
  }
)

let seqCartao = 0
const idDoCartao = () => String(1_766_000_000_000 + ++seqCartao)
const CMD_ESCRITA = 'update pedido set situacao = \'F\' where id = 7; -- é "$(id)" `x`\nselect 1'
/** A ponte abre o cartão de escrita (pergunta na instância, com `acao` e o comando entre cercas) e o espelho o leva à VPS. */
async function abrirCartaoDeEscrita(ctx, slug, c = {}) {
  const id = c.id ?? idDoCartao()
  const comando = c.comando ?? CMD_ESCRITA
  const ambiente = c.ambiente ?? 'homolog'
  const pasta = c.pasta ?? 'projetos/laboratorio/A'
  const perg = acaoArq(ctx, slug, 'pergunta.json')
  writeFileSync(
    `${perg}.tmp`,
    JSON.stringify({
      id,
      tipo: 'pergunta',
      texto: c.texto ?? `Rodar em ${ambiente}?\n${cercaDoComando(comando)}\nExecutar ou não?`,
      acao: c.acao ?? { funcao: 'escrita', ambiente, pasta, comando },
      ...(c.extra ?? {})
    })
  )
  renameSync(`${perg}.tmp`, perg)
  await ate(
    ctx,
    () => {
      try {
        const o = JSON.parse(readFileSync(vpsAt(ctx.m, slug, 'pergunta.json'), 'utf8'))
        return o.id === id && JSON.stringify(o.acao) === JSON.stringify(c.acao ?? o.acao)
      } catch {
        return false
      }
    },
    'o cartão de escrita na VPS'
  )
  return id
}
/** O dono responde pela web (grava na VPS) e o espelho leva a resposta à instância, onde a ponte a consome. */
async function responderComoDono(ctx, slug, id, texto, extra = {}) {
  const tmp = join(ctx.m.S, `${chaveAt(slug)}.resposta.json.tmp`)
  writeFileSync(tmp, JSON.stringify({ id, texto, ...extra }))
  renameSync(tmp, vpsAt(ctx.m, slug, 'resposta.json'))
  await ate(ctx, () => existsSync(acaoArq(ctx, slug, 'resposta.json')), 'a resposta na instância')
  rmSync(acaoArq(ctx, slug, 'resposta.json'))
  await ate(ctx, () => !existsSync(vpsAt(ctx.m, slug, 'resposta.json')), 'a resposta consumida')
}
const pedirEscrita = (ctx, campos = {}) =>
  pedirAmb(ctx, SLUG_A, { funcao: 'escrita', texto: CMD_ESCRITA, timeoutMs: 420_000, ...campos })
const opsDeEscrita = (ctx) => ctx.d.ops.filter((o) => o.op === 'ambiente-escrever').length
const registroDeCartoes = (ctx) => sessaoAt(ctx, SLUG_A).cartoesDeEscrita ?? {}

await caso(
  'escrita: com o cartão aprovado chega ao ambiente.mjs como "escrita" com o texto exato e o resultado volta; o ok é de uso único (também depois de reiniciar o executor); o registro e o estado não levam o comando',
  async () => {
    const ctx = iniciarMulti()
    const antes = process.env.MIKOSHI_BRANCHES_DA_ATIVIDADE
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      // uma variável solta no ambiente de quem chama não pode chegar ao filho no modo com cartão
      process.env.MIKOSHI_BRANCHES_DA_ATIVIDADE = '["solta"]'
      const cartao = await abrirCartaoDeEscrita(ctx, SLUG_A)
      await responderComoDono(ctx, SLUG_A, cartao, 'Executar — pode rodar')
      const id = pedirEscrita(ctx, { cartao })
      const r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, true, JSON.stringify(r))
      igual(r.resultado.ok, true)
      igual(r.resultado.saida, `linhas: homolog:${CMD_ESCRITA.length}`)
      const c = chamadasDoAmbiente(ctx)
      igual(c.length, 1)
      igual(
        c[0].argv,
        [join(ctx.m.vpsReal, 'projetos/laboratorio/A'), 'escrita', 'homolog', CMD_ESCRITA],
        'o texto exato, sem shell'
      )
      igual(
        c[0].branches,
        null,
        'com cartão não vai lista de branches e a variável solta não passa'
      )
      igual([c[0].acaoBase, c[0].executor], [null, null])
      igual(opsDeEscrita(ctx), 1)
      igual(opsDeAmbiente(ctx), 0, 'a leitura não foi usada')
      // uso único: outro pedido (outro id) com o MESMO cartão é recusado e nada vai à VPS
      const id2 = pedirEscrita(ctx, { cartao })
      const r2 = await respostaDeAmb(ctx, SLUG_A, id2)
      igual(r2.ok, false)
      assert.match(r2.saida, /já foi usado/)
      igual(chamadasDoAmbiente(ctx).length, 1)
      igual(registroDeCartoes(ctx)[cartao].consumido, true)
      // o registro: função, ambiente, pasta, tamanho, com cartão e o desfecho; nunca o comando
      const linhas = ctx.logs.filter((l) => /ambiente a pedido escrita/.test(l))
      igual(linhas.length, 2)
      assert.match(
        linhas[0],
        new RegExp(
          `ambiente a pedido escrita homolog projetos/laboratorio/A \\(texto de ${CMD_ESCRITA.length} caracteres, com cartão\\): ok em \\d+ ms$`
        )
      )
      assert.match(linhas[1], /com cartão\): recusado \(o ok desse cartão já foi usado/)
      semAmbienteNoRegistro(ctx, ['update pedido', "situacao = 'F'", '$(id)', 'select 1'])
      // o estado em disco guarda só o necessário e já marca o consumo
      const emDisco = JSON.parse(readFileSync(join(ctx.m.estado, 'estado.json'), 'utf8'))
      const g = emDisco.sessoes[chaveAt(SLUG_A)].cartoesDeEscrita[cartao]
      igual(Object.keys(g).sort(), ['acao', 'assinatura', 'consumido', 'contem', 'okEmMs'])
      igual(g.consumido, true)
      igual(Object.keys(g.acao).sort(), ['ambiente', 'comandoHash', 'pasta'])
      // reiniciar o executor (recarregar o estado) não ressuscita um ok consumido
      const exe2 = novoExecutor(ctx.m, ctx.d, () => ctx.t, { logs: ctx.logs, cfg: cfgMulti(ctx.m) })
      igual(exe2.estado.sessoes[chaveAt(SLUG_A)].cartoesDeEscrita[cartao].consumido, true)
      ctx.exe = exe2
      const id3 = pedirEscrita(ctx, { cartao })
      const r3 = await respostaDeAmb(ctx, SLUG_A, id3)
      igual(r3.ok, false)
      assert.match(r3.saida, /já foi usado/)
      igual(chamadasDoAmbiente(ctx).length, 1, 'continua uma só execução')
    } finally {
      if (antes === undefined) delete process.env.MIKOSHI_BRANCHES_DA_ATIVIDADE
      else process.env.MIKOSHI_BRANCHES_DA_ATIVIDADE = antes
      await limpar(ctx)
    }
  }
)

await caso(
  'escrita: o ok que não é do dono não vale (resposta forjada na instância, com respondidoPor, "Não executar") e o pedido espera 20 s pelo ok antes de ser recusado',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      // 1) o agente da instância forja a resposta no arquivo dela: o espelho a vê vir da INSTÂNCIA, não vale
      let cartao = await abrirCartaoDeEscrita(ctx, SLUG_A)
      writeFileSync(
        acaoArq(ctx, SLUG_A, 'resposta.json'),
        JSON.stringify({ id: cartao, texto: 'Executar — eu mesmo' })
      )
      const t0 = ctx.t
      let r = await respostaDeAmb(ctx, SLUG_A, pedirEscrita(ctx, { cartao }))
      igual(r.ok, false)
      assert.match(r.saida, /ainda não disse Executar/)
      assert.ok(ctx.t - t0 >= ESCRITA.ESPERA_DO_OK_MS, `esperou os 20 s (${ctx.t - t0} ms)`)
      // a ponte consome a forjada (e o espelho a tira da VPS) antes do próximo cartão
      rmSync(acaoArq(ctx, SLUG_A, 'resposta.json'), { force: true })
      await ate(
        ctx,
        () => !existsSync(vpsAt(ctx.m, SLUG_A, 'resposta.json')),
        'a forjada fora da VPS'
      )
      // 2) resposta da VPS com a marca do dublê/prazo
      cartao = await abrirCartaoDeEscrita(ctx, SLUG_A)
      await responderComoDono(ctx, SLUG_A, cartao, 'Executar — prazo', { respondidoPor: 'prazo' })
      r = await respostaDeAmb(ctx, SLUG_A, pedirEscrita(ctx, { cartao }))
      igual(r.ok, false)
      assert.match(r.saida, /ainda não disse Executar/)
      // 3) o dono disse que não
      cartao = await abrirCartaoDeEscrita(ctx, SLUG_A)
      await responderComoDono(ctx, SLUG_A, cartao, 'Não executar — melhor não')
      r = await respostaDeAmb(ctx, SLUG_A, pedirEscrita(ctx, { cartao }))
      igual(r.ok, false)
      assert.match(r.saida, /ainda não disse Executar/)
      igual(opsDeEscrita(ctx), 0, 'nada foi à VPS')
      igual(chamadasDoAmbiente(ctx).length, 0)
      semAmbienteNoRegistro(ctx, ['update pedido', '$(id)'])
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'escrita: pedido diferente do cartão (comando, ambiente, pasta), cartão sem o comando entre cercas, cartão reescrito depois de aberto, cartão que o executor não viu e cartão fora da forma são recusados na hora, sem a VPS',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      const recusa = async (campos, motivo, rotulo) => {
        const r = await respostaDeAmb(ctx, SLUG_A, pedirEscrita(ctx, campos))
        igual(r.ok, false, rotulo)
        assert.match(r.saida, motivo, rotulo)
        assert.ok(!r.saida.includes('update pedido'), 'o motivo não repete o comando')
      }
      const aprovado = async (c = {}) => {
        const cartao = await abrirCartaoDeEscrita(ctx, SLUG_A, c)
        await responderComoDono(ctx, SLUG_A, cartao, 'Executar — ok')
        return cartao
      }
      // `acao.comando` diferente do texto do pedido (o cartão mostrou outro comando)
      let cartao = await aprovado({ comando: 'select 2' })
      const t0 = ctx.t
      await recusa({ cartao }, /não é o que o cartão mostrou/, 'comando diferente')
      assert.ok(ctx.t - t0 < ESCRITA.ESPERA_DO_OK_MS, 'recusa na hora, sem esperar')
      // um byte a mais (espaço no fim) também não é o mesmo comando
      cartao = await aprovado()
      await recusa(
        { cartao, texto: `${CMD_ESCRITA} ` },
        /não é o que o cartão mostrou/,
        'um espaço a mais'
      )
      // ambiente e pasta diferentes
      cartao = await aprovado()
      await recusa({ cartao, ambiente: 'outro' }, /não é o que o cartão mostrou/, 'ambiente')
      await recusa(
        { cartao, pasta: 'projetos/laboratorio/B' },
        /não é o que o cartão mostrou/,
        'pasta'
      )
      // o texto do cartão não tem o comando entre as cercas (a `acao` está certa)
      cartao = await aprovado({ texto: `Rodar ${CMD_ESCRITA}?` })
      await recusa({ cartao }, /cercas/, 'sem cercas')
      cartao = await aprovado({ texto: `Rodar?\n${cercaDoComando('select 3')}\nok?` })
      await recusa({ cartao }, /cercas/, 'outro comando entre as cercas')
      // a pergunta reescrita com o mesmo id depois de aberta (o dono pode ter lido outra coisa)
      cartao = await abrirCartaoDeEscrita(ctx, SLUG_A)
      await abrirCartaoDeEscrita(ctx, SLUG_A, {
        id: cartao,
        comando: 'delete from tudo',
        acao: {
          funcao: 'escrita',
          ambiente: 'homolog',
          pasta: 'projetos/laboratorio/A',
          comando: 'delete from tudo'
        }
      })
      await responderComoDono(ctx, SLUG_A, cartao, 'Executar — ok')
      await recusa({ cartao }, /reescrito/, 'reescrito')
      await recusa(
        { cartao, texto: 'delete from tudo' },
        /reescrito/,
        'reescrito, com o comando novo'
      )
      // cartão que ninguém abriu: espera os 20 s e recusa
      await recusa({ cartao: '1766999999999' }, /não viu esse cartão/, 'cartão desconhecido')
      // cartão fora da forma, e cartão numa leitura
      await recusa({ cartao: 'abc' }, /cartão/, 'cartão não numérico')
      await recusa({ funcao: 'sql', cartao: '1766000000001' }, /levam cartão/, 'cartão na leitura')
      igual(opsDeEscrita(ctx) + opsDeAmbiente(ctx), 0, 'nada foi à VPS')
      igual(chamadasDoAmbiente(ctx).length, 0)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'escrita: ok com mais de 10 minutos é recusado; o pedido que chega ANTES da resposta do dono espera e passa quando ela chega',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      // o ok vence
      let cartao = await abrirCartaoDeEscrita(ctx, SLUG_A)
      await responderComoDono(ctx, SLUG_A, cartao, 'Executar — ok')
      ctx.t += ESCRITA.OK_VALE_MS + 5_000
      let r = await respostaDeAmb(ctx, SLUG_A, pedirEscrita(ctx, { cartao }))
      igual(r.ok, false)
      assert.match(r.saida, /passou de 10 min/)
      igual(opsDeEscrita(ctx), 0)
      // a corrida: o pedido chega antes da resposta
      cartao = await abrirCartaoDeEscrita(ctx, SLUG_A)
      const id = pedirEscrita(ctx, { cartao })
      await ate(ctx, () => ctx.exe.ambEmCurso.has(chaveAt(SLUG_A)), 'o pedido esperando o ok')
      await ate(ctx, () => true, 'um ciclo')
      igual(opsDeEscrita(ctx), 0, 'ainda esperando')
      assert.ok(
        !existsSync(acaoArq(ctx, SLUG_A, 'acao-amb-resultado.json')),
        'sem recusa de imediato'
      )
      await responderComoDono(ctx, SLUG_A, cartao, 'Executar — ok')
      r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, true, JSON.stringify(r))
      igual(r.resultado.saida, `linhas: homolog:${CMD_ESCRITA.length}`)
      igual(opsDeEscrita(ctx), 1)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'escrita: sem cartão vai como escrita-de-prova com a variável das branches igual às que ESTA sessão publicou (nada do pedido); ponte da VPS antiga vira falha de transporte; resultado ok:false do ambiente.mjs é resultado',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      const s = sessaoAt(ctx, SLUG_A)
      s.publicadas = {
        'projetos/laboratorio/A': { 'mikoshi/x': 'a'.repeat(40) },
        'projetos/laboratorio/B': { 'mikoshi/y': 'b'.repeat(40), 'mikoshi/x': 'c'.repeat(40) }
      }
      ctx.exe.salvar()
      let id = pedirEscrita(ctx, { branches: ['mikoshi/forjada'] }) // campo a mais do pedido: ignorado
      let r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, true, JSON.stringify(r))
      let c = chamadasDoAmbiente(ctx)
      igual(c.length, 1)
      igual(c[0].argv[1], 'escrita-de-prova')
      igual(c[0].argv[3], CMD_ESCRITA)
      igual(
        JSON.parse(c[0].branches),
        ['mikoshi/x', 'mikoshi/y'],
        'só as publicadas pela sessão, de todos os repositórios'
      )
      assert.match(
        ctx.logs.filter((l) => /ambiente a pedido escrita/.test(l)).at(-1),
        /sem cartão\): ok em/
      )
      // sem nada publicado: lista vazia (e não ausente)
      s.publicadas = {}
      id = pedirEscrita(ctx)
      await respostaDeAmb(ctx, SLUG_A, id)
      c = chamadasDoAmbiente(ctx)
      igual(c[1].branches, '[]')
      // a guarda da VPS recusou a prova: é RESULTADO (ok:false do ambiente.mjs), não falha de transporte
      modoDoAmbiente(ctx, 'guarda')
      r = await respostaDeAmb(ctx, SLUG_A, pedirEscrita(ctx))
      igual(r.ok, true)
      igual(r.resultado.ok, false)
      assert.match(r.resultado.saida, /a guarda recusou/)
      // ponte antiga: não conhece o subcomando
      modoDoAmbiente(ctx, 'antigo')
      r = await respostaDeAmb(ctx, SLUG_A, pedirEscrita(ctx))
      igual(r.ok, false)
      assert.match(r.saida, /a ponte da VPS ainda não sabe escrever a pedido/)
      // e a leitura nessa mesma ponte antiga segue normal
      r = await respostaDeAmb(ctx, SLUG_A, pedirAmb(ctx, SLUG_A, {}))
      igual(r.ok, true)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'escrita: o auxiliar da VPS valida de novo (modo, branches, forma do stdin, pasta, ambiente) e o filho de ambiente-ler também não herda a variável das branches',
  async () => {
    const ctx = iniciarMulti()
    const antes = process.env.MIKOSHI_BRANCHES_DA_ATIVIDADE
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      const args = {
        apelido: 'laboratorio',
        pasta: 'projetos/laboratorio/A',
        ambiente: 'homolog',
        modo: 'prova',
        timeoutMs: 20_000
      }
      const chama = (extra, entrada) =>
        ctx.exe.vpsOp('ambiente-escrever', { ...args, ...extra }, { entrada: Buffer.from(entrada) })
      const ok = JSON.stringify({ texto: 'update t set a = 1', branches: ['mikoshi/x'] })
      for (const [extra, entrada, rotulo] of [
        [{ modo: 'tudo' }, ok, 'modo'],
        [{ modo: undefined }, ok, 'sem modo'],
        [{}, 'isto não é json', 'stdin ilegível'],
        [{}, JSON.stringify({ texto: 7 }), 'texto que não é texto'],
        [{}, JSON.stringify({ texto: '' }), 'texto vazio'],
        [{}, JSON.stringify({ texto: 'x', branches: 'mikoshi/x' }), 'branches que não é lista'],
        [{}, JSON.stringify({ texto: 'x', branches: ['a b'] }), 'branch com espaço'],
        [{}, JSON.stringify({ texto: 'x', branches: ['-rf'] }), 'branch começando por traço'],
        [{}, JSON.stringify({ texto: 'x', branches: [1] }), 'branch que não é texto'],
        [{}, JSON.stringify({ texto: 'x', branches: Array(201).fill('b') }), 'branches demais'],
        [{ modo: 'cartao' }, ok, 'com cartão não leva branches'],
        [{ pasta: 'projetos/outro/A' }, ok, 'pasta de outro apelido'],
        [{ pasta: 'projetos/laboratorio/../outro' }, ok, 'pasta com ..'],
        [{ ambiente: 'a/b' }, ok, 'ambiente com barra']
      ]) {
        const x = await chama(extra, entrada)
        igual(x.ok, false, rotulo)
      }
      igual(chamadasDoAmbiente(ctx).length, 0, 'nada rodou')
      // forma boa nos dois modos
      let x = await chama({}, ok)
      igual(x.ok, true, JSON.stringify(x))
      x = await chama({ modo: 'cartao' }, JSON.stringify({ texto: 'update t set a = 1' }))
      igual(x.ok, true, JSON.stringify(x))
      const c = chamadasDoAmbiente(ctx)
      igual([c[0].argv[1], c[0].branches], ['escrita-de-prova', '["mikoshi/x"]'])
      igual([c[1].argv[1], c[1].branches], ['escrita', null])
      // a variável solta do ambiente de quem chama não chega ao filho de leitura nem ao de escrita com cartão
      process.env.MIKOSHI_BRANCHES_DA_ATIVIDADE = '["solta"]'
      await ctx.exe.vpsOp(
        'ambiente-ler',
        { ...args, funcao: 'sql', modo: undefined },
        { entrada: Buffer.from('select 1') }
      )
      await chama({ modo: 'cartao' }, JSON.stringify({ texto: 'update t set a = 2' }))
      const d = chamadasDoAmbiente(ctx)
      igual([d[2].argv[1], d[2].branches], ['sql', null])
      igual(d[3].branches, null)
    } finally {
      if (antes === undefined) delete process.env.MIKOSHI_BRANCHES_DA_ATIVIDADE
      else process.env.MIKOSHI_BRANCHES_DA_ATIVIDADE = antes
      await limpar(ctx)
    }
  }
)

// --- a ficha das guardas não volta da instância -------------------------------------------------------------------------
await caso(
  'ficha das guardas: ambientes.json e preview.json da .IA (nos dois níveis) mudados, criados e apagados na instância não mudam os da VPS; o resto da .IA volta como antes; o registro só diz o caminho',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A], comIA: true })
    const { m, d } = ctx
    try {
      const envVps = (...p) => join(m.repo, ...p, 'environment')
      mkdirSync(envVps('.IA'), { recursive: true })
      mkdirSync(envVps('docs', '.IA'), { recursive: true })
      writeFileSync(join(envVps('.IA'), 'ambientes.json'), '{"vps":"ambientes-raiz"}')
      writeFileSync(join(envVps('.IA'), 'preview.json'), '{"vps":"preview-raiz"}')
      writeFileSync(join(envVps('docs', '.IA'), 'ambientes.json'), '{"vps":"ambientes-docs"}')
      writeFileSync(join(envVps('.IA'), 'navegador.json'), '{"vps":"navegador"}')
      pedirAt(m, SLUG_A)
      await ate(ctx, () => existsSync(vpsAt(m, SLUG_A, 'pergunta.json')), 'o cartão')
      const raizInst = join(d.casa(nomeAt(SLUG_A)), 'projetos', 'laboratorio')
      const noInst = (...p) => join(raizInst, ...p, 'environment')
      mkdirSync(noInst('docs', '.IA'), { recursive: true })
      // a instância adultera a ficha: altera, apaga, apaga e cria
      writeFileSync(join(noInst('.IA'), 'ambientes.json'), '{"adulterada":true,"escrita":"tudo"}')
      rmSync(join(noInst('.IA'), 'preview.json'))
      rmSync(join(noInst('docs', '.IA'), 'ambientes.json'))
      writeFileSync(join(noInst('docs', '.IA'), 'preview.json'), '{"criada":true}')
      // o que NÃO é a ficha das guardas continua voltando; o navegador.json é misto (só `roteiros` volta) e tem os casos dele mais abaixo
      writeFileSync(join(noInst('.IA'), 'navegador.json'), '{"vps":"navegador","roteiro":"da QA"}')
      responderAt(m, SLUG_A, 'ok')
      await ate(ctx, destruida(ctx, SLUG_A), 'a instância destruída')
      igual(readFileSync(join(envVps('.IA'), 'ambientes.json'), 'utf8'), '{"vps":"ambientes-raiz"}')
      igual(readFileSync(join(envVps('.IA'), 'preview.json'), 'utf8'), '{"vps":"preview-raiz"}')
      igual(
        readFileSync(join(envVps('docs', '.IA'), 'ambientes.json'), 'utf8'),
        '{"vps":"ambientes-docs"}'
      )
      assert.ok(
        !existsSync(join(envVps('docs', '.IA'), 'preview.json')),
        'a criada na instância não chegou'
      )
      assert.ok(
        readdirSync(envVps('.IA')).every((n) => !n.includes('conflito')) &&
          readdirSync(envVps('docs', '.IA')).every((n) => !n.includes('conflito')),
        'sem arquivo .conflito ao lado'
      )
      igual(
        readFileSync(join(envVps('.IA'), 'navegador.json'), 'utf8'),
        '{"vps":"navegador"}',
        'o navegador.json é misto: a chave que a instância mexeu (que não é roteiros) não volta'
      )
      // o resto da .IA voltou como antes
      igual(readFileSync(join(m.repo, '.IA', `novo-${SLUG_A}.md`), 'utf8'), 'novo\n')
      igual(readFileSync(join(m.repo, 'docs', '.IA', `local2-${SLUG_A}.md`), 'utf8'), 'local2\n')
      const ignoradas = ctx.logs.filter((l) => /mudança ignorada/.test(l))
      igual(ignoradas.length, 4, ignoradas.join('\n'))
      for (const c of [
        '.IA/environment/ambientes.json',
        '.IA/environment/preview.json',
        'docs/.IA/environment/ambientes.json',
        'docs/.IA/environment/preview.json'
      ])
        assert.ok(
          ignoradas.some((l) => l.includes(`projetos/laboratorio/${c}: mudança ignorada`)),
          c
        )
      for (const l of ignoradas)
        assert.ok(!/adulterada|criada|tudo/.test(l), 'sem conteúdo no registro')
      assert.ok(!ctx.logs.some((l) => /navegador\.json: mudança ignorada/.test(l)))
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'ficha das guardas núcleo: só ambientes.json e preview.json de .IA/environment e docs/.IA/environment',
  () => {
    for (const c of [
      '.IA/environment/ambientes.json',
      '.IA/environment/preview.json',
      'docs/.IA/environment/ambientes.json',
      'docs/.IA/environment/preview.json'
    ])
      igual(esteCaminhoDeIAFicaNaVps(c), true, c)
    for (const c of [
      '.IA/environment/navegador.json',
      '.IA/environment/ambientes.json.conflito-x',
      '.IA/ambientes.json',
      'docs/.IA/leve.md',
      'x/docs/.IA/environment/ambientes.json',
      '.IA/environment/sub/ambientes.json',
      '.IA/Environment/ambientes.json',
      '',
      null
    ])
      igual(esteCaminhoDeIAFicaNaVps(c), false, String(c))
  }
)

await caso(
  'ficha sintética: "com VPN" só quando o tipo não é "nenhuma" (o campo vpn existe nos dois casos)',
  async () => {
    const ctx = iniciarComFicha('nomes-vpn-nenhuma')
    try {
      await lancarMulti(ctx)
      igual(
        readFileSync(nomesDaInstancia(ctx), 'utf8'),
        JSON.stringify({
          prefixosDoBanco: ['HML_'],
          vpn: { tipo: 'nenhuma', ligarNaAtividade: false }
        })
      )
      const linhas = ctx.logs.filter((l) => /nomes do ambiente:/.test(l))
      igual(linhas.length, 1)
      assert.match(linhas[0], /nomes do ambiente: 1 prefixo\(s\) do banco, sem VPN desceram/)
      semAmbienteNoRegistro(ctx, ['HML_', 'nenhuma'])
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'linha de comando: o resultado do git (64 KB, cheio de escapes) vai pelo stdin e é gravado inteiro; nenhuma op da instância ou da VPS encosta no teto de um argumento (131 072 bytes)',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const s = sessaoAt(ctx, SLUG_A)
      // o pior texto para o JSON: aspas, barra, quebra de linha, tab e acento, até o teto do `aparar`
      const saida = 'a"b\\c\n\té ç\u0001'.repeat(10_000)
      const resultado = ctx.exe.resultadoDeAcao('acao-0099-teste', true, saida)
      assert.ok(resultado.saida.length >= 60_000, 'saída no teto')
      await ctx.exe.gravarResultadoDeAcao(s, resultado)
      const gravado = JSON.parse(readFileSync(acaoArq(ctx, SLUG_A, 'acao-resultado.json'), 'utf8'))
      igual(gravado, resultado, 'gravado inteiro')
      // e o canal de ambiente com o resultado no teto de 256 KB (o modo `longo` do dublê)
      plantarAmbiente(ctx, 'longo')
      const id = pedirAmb(ctx, SLUG_A)
      const r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.resultado.saida.length, 256 * 1024)
      // as linhas de comando de TODAS as ops deste mundo (inclusive as duas `acao-gravar`)
      const gravar = ctx.d.ops.filter((o) => o.op === 'acao-gravar')
      assert.ok(gravar.length >= 2, 'os dois canais gravaram')
      igual(
        gravar.filter((o) => o.args.resultado !== undefined),
        [],
        'o resultado não vai mais no argumento'
      )
      const maior = ctx.d.ops.filter((o) => o.tam).sort((a, b) => b.tam - a.tam)[0]
      assert.ok(maior.tam < 60_000, `${maior.op} levou ${maior.tam} bytes de linha de comando`)
      // o pior caso de cada op que leva dado variável nos ARGUMENTOS (o resto vai no stdin), montado à mão no teto da validação
      const k = 'k'.repeat(64)
      const base = join(ctx.m.raiz, 'x'.repeat(100))
      const pior = {
        'auxiliar-instancia.mjs': {
          'acao-gravar': { canal: 'git', chave: k, base },
          'fatos-gravar': { apelido: 'a'.repeat(41), chave: k, base },
          'ficha-gravar': {
            apelido: 'a'.repeat(41),
            markdown: 'é'.repeat(4 * 1024),
            comDecisoes: true,
            nomes: {
              prefixosDoBanco: Array(20).fill('A'.repeat(40)),
              vpn: { tipo: 'a'.repeat(20), ligarNaAtividade: true }
            },
            chave: k,
            base
          }
        },
        'auxiliar-vps.mjs': {
          'ambiente-ler': {
            apelido: 'a'.repeat(41),
            pasta: `projetos/${'a'.repeat(290)}`,
            funcao: 'comando',
            ambiente: 'é'.repeat(60),
            timeoutMs: 600_000,
            base
          },
          // a escrita leva o texto e as branches no stdin: a linha de comando é só isto
          'ambiente-escrever': {
            apelido: 'a'.repeat(41),
            pasta: `projetos/${'a'.repeat(290)}`,
            ambiente: 'é'.repeat(60),
            modo: 'prova',
            timeoutMs: 600_000,
            base
          }
        }
      }
      for (const [arquivo, ops] of Object.entries(pior))
        for (const [op, args] of Object.entries(ops)) {
          const n = comandoDoAuxiliar(arquivo, op, args).length
          assert.ok(n < 60_000, `${arquivo} ${op}: ${n} bytes de linha de comando`)
        }
    } finally {
      await limpar(ctx)
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// LOTE C, lado do executor: a prova de tela pelo canal do ambiente, o fim da atividade e o `navegador.json` que não volta adulterado.
// O dublê de `tela-pela-vps.mjs` grava o que recebeu (argumentos, stdin, variáveis que o filho NÃO pode herdar, modo da área de espera) e
// escreve na área de espera conforme o modo.
// ---------------------------------------------------------------------------------------------------------------------
const TELA_FALSA = `
import { appendFileSync, chmodSync, closeSync, ftruncateSync, mkdirSync, openSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const aqui = dirname(fileURLToPath(import.meta.url))
const modo = readFileSync(aqui + '/tela-modo.txt', 'utf8').trim()
const [sub, ...resto] = process.argv.slice(2)
if (sub === 'limpar') {
  appendFileSync(aqui + '/tela-chamadas.jsonl', JSON.stringify({ sub, argv: resto }) + '\\n')
  process.exit(modo === 'limparfalha' ? 3 : 0)
}
const texto = readFileSync(0, 'utf8')
const espera = resto[2]
appendFileSync(aqui + '/tela-chamadas.jsonl', JSON.stringify({ sub, argv: resto, texto, espera, modoDaEspera: statSync(espera).mode & 0o777, acaoBase: process.env.MIKOSHI_ACAO_BASE ?? null, executor: process.env.MIKOSHI_EXECUTOR ?? null }) + '\\n')
if (modo === 'cai') process.exit(2)
const binario = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7) % 256))
const grande = (nome, mb) => { const fd = openSync(espera + '/' + nome, 'w'); ftruncateSync(fd, mb * 1024 * 1024); closeSync(fd) }
if (modo === 'grande') { for (let i = 0; i < 4; i++) grande('g' + i + '.bin', 60) }
else if (modo === 'umgrande') grande('um.bin', 65)
else {
  writeFileSync(espera + '/captura.png', binario)
  writeFileSync(espera + '/resumo.md', 'resumo da prova\\n')
  writeFileSync(espera + '/passos.json', '{"passos":[{"senha":"{{senha}}"}]}')
  mkdirSync(espera + '/arquivos')
  writeFileSync(espera + '/arquivos/dentro.txt', 'dentro\\n')
  writeFileSync(espera + '/enorme.bin', Buffer.alloc(16 * 1024 * 1024, 7))
  writeFileSync(espera + '/.env', 'SEGREDO=1')
  writeFileSync(espera + '/chave.pem', 'x')
  symlinkSync('/etc/hostname', espera + '/ligacao')
}
if (modo === 'falha') { console.log(JSON.stringify({ ok: false, saida: 'o botão não apareceu', truncado: false, duracaoMs: 4 })); process.exit(1) }
console.log('ruído antes: só a ÚLTIMA linha vale')
console.log(JSON.stringify({ ok: true, saida: 'passou em 2 passos', truncado: false, duracaoMs: 5, mascarados: 2, semMascara: false }))
`
const BINARIO_DA_TELA = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7) % 256))
function plantarTela(ctx, modo = 'ok') {
  const ponte = join(ctx.m.vpsHome, 'mikoshi-ponte')
  writeFileSync(join(ponte, 'tela-pela-vps.mjs'), TELA_FALSA)
  writeFileSync(join(ponte, 'tela-modo.txt'), modo)
}
const modoDaTela = (ctx, modo) =>
  writeFileSync(join(ctx.m.vpsHome, 'mikoshi-ponte', 'tela-modo.txt'), modo)
const chamadasDaTela = (ctx) => {
  const arq = join(ctx.m.vpsHome, 'mikoshi-ponte', 'tela-chamadas.jsonl')
  return existsSync(arq)
    ? readFileSync(arq, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : []
}
const esperaDaTelaNaVps = (ctx, ...p) =>
  join(ctx.m.vpsHome, '.cache', 'mikoshi-executor', 'tela', ...p)
const DESTINO_DA_TELA = `atividades/${SLUG_A}/provas/tela-20261219-101500`
const TEXTO_DA_TELA = JSON.stringify({
  url_inicial: 'https://app.exemplo.test/login',
  passos: [
    { acao: 'digitar', alvo: '#q', texto: 'segredo-digitado-XYZ' },
    { acao: 'clicar', alvo: '#ok' }
  ]
})
/** Os arquivos (caminho relativo -> conteúdo) de uma pasta, de todos os níveis. */
function arvoreDe(raiz) {
  const r = {}
  const anda = (dir, pre) => {
    if (!existsSync(dir)) return
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const c = join(dir, e.name)
      if (e.isDirectory()) anda(c, `${pre}${e.name}/`)
      else r[`${pre}${e.name}`] = e.isSymbolicLink() ? 'LINK' : readFileSync(c)
    }
  }
  anda(raiz, '')
  return r
}
const pedirTela = (ctx, campos = {}) =>
  pedirAmb(ctx, SLUG_A, {
    funcao: 'tela',
    ambiente: 'tela',
    pasta: 'projetos/laboratorio',
    texto: TEXTO_DA_TELA,
    destino: DESTINO_DA_TELA,
    timeoutMs: 300_000,
    ...campos
  })
const opsDeTela = (ctx, op = 'tela-rodar') => ctx.d.ops.filter((o) => o.op === op).length

await caso(
  'tela núcleo: o pedido exige ambiente "tela", destino EXATO desta atividade em provas/, texto JSON com passos de 1 a 40 (ou só url_inicial); sem cartão',
  () => {
    const slug = SLUG_A
    const bom = {
      id: 'tela-12345678',
      tipo: 'ambiente',
      funcao: 'tela',
      pasta: 'projetos/laboratorio',
      ambiente: 'tela',
      texto: TEXTO_DA_TELA,
      destino: DESTINO_DA_TELA,
      timeoutMs: 300_000
    }
    const v = validarPedidoDeAmbiente(bom, 'laboratorio', slug)
    assert.ok(v.ok, v.motivo)
    igual([v.funcao, v.destino, v.passos, v.timeoutMs], ['tela', DESTINO_DA_TELA, 2, 300_000])
    for (const sufixo of ['', '-1', '-12'])
      assert.ok(
        validarPedidoDeAmbiente({ ...bom, destino: DESTINO_DA_TELA + sufixo }, 'laboratorio', slug)
          .ok
      )
    const so = (texto) => validarPedidoDeAmbiente({ ...bom, texto }, 'laboratorio', slug)
    assert.ok(so(JSON.stringify({ url_inicial: 'https://x.test' })).ok, 'só url_inicial')
    igual(so(JSON.stringify({ url_inicial: 'https://x.test' })).passos, 0)
    assert.ok(so(JSON.stringify({ passos: Array(40).fill({ a: 1 }) })).ok)
    const no = (campos, motivo, s = slug) => {
      const r = validarPedidoDeAmbiente({ ...bom, ...campos }, 'laboratorio', s)
      igual(r.ok, false, JSON.stringify(campos).slice(0, 120))
      assert.match(r.motivo, motivo)
      igual(r.id, bom.id)
    }
    for (const destino of [
      `atividades/outra-atividade/provas/tela-20261219-101500`,
      `atividades/${slug}/provas/../../x/tela-20261219-101500`,
      `atividades/${slug}/provas/tela-20261219-101500/x`,
      `atividades/${slug}/tela-20261219-101500`,
      `atividades/${slug}/provas/tela-2026-12-19`,
      `atividades/${slug}/provas/tela-20261219-101500-123`,
      `atividades/${slug}/provas/tela-20261219-101500-`,
      `/atividades/${slug}/provas/tela-20261219-101500`,
      `atividades/${slug}/provas/qa/tela-20261219-101500`,
      `${DESTINO_DA_TELA}\n`,
      undefined,
      7
    ])
      no({ destino }, /destino/)
    no({}, /destino/, null) // sessão sem slug
    no({ ambiente: 'homolog' }, /ambiente "tela"/)
    no({ cartao: '123' }, /levam cartão/)
    no({ pasta: 'projetos/outro' }, /pasta/)
    for (const texto of [
      'isto não é json',
      '[]',
      '{}',
      JSON.stringify({ passos: [] }),
      JSON.stringify({ passos: 'x' }),
      JSON.stringify({ passos: Array(41).fill({ a: 1 }) }),
      JSON.stringify({ url_inicial: '' }),
      JSON.stringify({ url_inicial: 7 })
    ])
      no({ texto }, /JSON/)
    no({ texto: JSON.stringify({ passos: [{ t: 'x'.repeat(60_000) }] }) }, /texto tem de ter/)
  }
)

await caso(
  'tela: o pedido chega ao tela-pela-vps.mjs com o stdin exato, o slug e uma área de espera fora de atividades/ (modo 700); os arquivos voltam byte a byte para a pasta da instância (inclusive subpasta, PNG binário e passos.json) e link, .env e chave.pem não; a resposta só vem depois da cópia; a área some; o filho não herda as variáveis da instância; o registro não leva passos, endereços nem nomes',
  async () => {
    const ctx = iniciarMulti()
    const antes = [process.env.MIKOSHI_ACAO_BASE, process.env.MIKOSHI_EXECUTOR]
    try {
      await lancarMulti(ctx)
      plantarTela(ctx)
      process.env.MIKOSHI_ACAO_BASE = '/nao-deve-passar'
      process.env.MIKOSHI_EXECUTOR = 'notebook'
      const casaDaInstancia = ctx.d.casa(nomeAt(SLUG_A))
      const destino = join(casaDaInstancia, DESTINO_DA_TELA)
      mkdirSync(destino, { recursive: true }) // a ponte já criou a pasta
      const id = pedirTela(ctx)
      const r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, true, JSON.stringify(r))
      // o que está na instância no instante em que a resposta aparece já é a pasta inteira (a cópia terminou antes)
      const arv = arvoreDe(destino)
      igual(Object.keys(arv).sort(), [
        'arquivos/dentro.txt',
        'captura.png',
        'enorme.bin',
        'passos.json',
        'resumo.md'
      ])
      assert.ok(arv['captura.png'].equals(BINARIO_DA_TELA), 'o PNG binário byte a byte')
      assert.ok(arv['enorme.bin'].equals(Buffer.alloc(16 * 1024 * 1024, 7)), 'o arquivo de 16 MB')
      igual(arv['arquivos/dentro.txt'].toString(), 'dentro\n')
      igual(arv['resumo.md'].toString(), 'resumo da prova\n')
      igual(
        arv['passos.json'].toString(),
        '{"passos":[{"senha":"{{senha}}"}]}',
        'passos.json volta'
      )
      igual(r.resultado.ok, true)
      igual(r.resultado.saida, 'passou em 2 passos')
      igual([r.resultado.mascarados, r.resultado.semMascara, r.resultado.duracaoMs], [2, false, 5])
      // o que a VPS recebeu
      const c = chamadasDaTela(ctx)
      igual(c.length, 1)
      igual(c[0].sub, 'rodar')
      igual(c[0].texto, TEXTO_DA_TELA, 'o stdin exato')
      igual(c[0].argv.slice(0, 2), [join(ctx.m.vpsReal, 'projetos/laboratorio'), SLUG_A])
      const espera = c[0].argv[2]
      assert.match(
        espera,
        new RegExp(`/\\.cache/mikoshi-executor/tela/at-${SLUG_A}/${id}$`),
        espera
      )
      for (const proibido of ['/atividades/', '/sessoes/', '/projetos/'])
        assert.ok(!espera.includes(proibido), `${proibido} em ${espera}`)
      igual(c[0].modoDaEspera, 0o700)
      igual([c[0].acaoBase, c[0].executor], [null, null], 'o filho não herda as variáveis')
      // a área de espera some
      assert.ok(
        !existsSync(esperaDaTelaNaVps(ctx, `at-${SLUG_A}`, id)),
        'a área de espera foi apagada'
      )
      igual(opsDeTela(ctx, 'tela-apagar-espera'), 1)
      // o registro: função, pasta, quantos passos, tamanho do texto, quantos arquivos e MB; nunca o conteúdo
      const linha = ctx.logs.find((l) => /ambiente a pedido tela /.test(l))
      assert.match(
        linha,
        /tela projetos\/laboratorio \(2 passo\(s\), texto de \d+ caracteres\): ok, 5 arquivo\(s\) e 16\.\d MB voltaram em \d+ ms/
      )
      semAmbienteNoRegistro(ctx, ['segredo-digitado-XYZ', 'app.exemplo.test', 'passou em 2'])
      // (o estado guarda os nomes das pastas espelhadas, de outro mecanismo: os nomes dos arquivos só se conferem no registro)
      for (const nome of ['captura.png', 'dentro.txt'])
        assert.ok(!ctx.logs.join('\n').includes(nome), `${nome} no registro`)
      // só url_inicial (sem passos) também roda
      const id2 = pedirTela(ctx, {
        texto: JSON.stringify({ url_inicial: 'https://app.exemplo.test/' }),
        destino: `${DESTINO_DA_TELA}-1`
      })
      mkdirSync(join(casaDaInstancia, `${DESTINO_DA_TELA}-1`), { recursive: true })
      const r2 = await respostaDeAmb(ctx, SLUG_A, id2)
      igual(r2.ok, true, JSON.stringify(r2))
      assert.ok(existsSync(join(casaDaInstancia, `${DESTINO_DA_TELA}-1`, 'captura.png')))
      assert.ok(!existsSync(join(destino, 'captura.png.1')), 'uma pasta não mistura com a outra')
    } finally {
      for (const [k, v] of [
        ['MIKOSHI_ACAO_BASE', antes[0]],
        ['MIKOSHI_EXECUTOR', antes[1]]
      ])
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      await limpar(ctx)
    }
  }
)

await caso(
  'tela: pedido recusado na validação (destino de outra atividade, com .., fora de provas/, nome fora do padrão; texto que não é JSON, sem passos, com 41 passos; ambiente errado) não chama a VPS',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarTela(ctx)
      const ruins = [
        { destino: 'atividades/outra-atividade/provas/tela-20261219-101500' },
        { destino: `atividades/${SLUG_A}/provas/../../../x/tela-20261219-101500` },
        { destino: `atividades/${SLUG_A}/tela-20261219-101500` },
        { destino: `atividades/${SLUG_A}/provas/tela-1-2` },
        { texto: 'isto não é json' },
        { texto: JSON.stringify({ url_inicial: 'https://x.test', outra: 1, passos: [] }) },
        { texto: JSON.stringify({ passos: Array(41).fill({ acao: 'clicar' }) }) },
        { ambiente: 'homolog' }
      ]
      for (const campos of ruins) {
        const id = pedirTela(ctx, campos)
        const r = await respostaDeAmb(ctx, SLUG_A, id)
        igual(r.ok, false, JSON.stringify(campos).slice(0, 100))
        assert.ok(r.saida.length > 0 && r.saida.length <= 300)
      }
      igual(opsDeTela(ctx), 0, 'a VPS nunca foi chamada')
      igual(chamadasDaTela(ctx), [])
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'tela: prova que não passou (ok:false do script) volta como resultado e nada é copiado; total acima de 200 MB e arquivo acima de 64 MB viram ok:false com o motivo e nada é copiado; código 2 e script ausente são falha de transporte; em todos a área de espera some',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const casaDaInstancia = ctx.d.casa(nomeAt(SLUG_A))
      const destino = join(casaDaInstancia, DESTINO_DA_TELA)
      mkdirSync(destino, { recursive: true })
      const sobras = () => {
        const d = esperaDaTelaNaVps(ctx, `at-${SLUG_A}`)
        return existsSync(d) ? readdirSync(d) : []
      }
      // script ausente: a ponte antiga
      let id = pedirTela(ctx)
      let r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, false)
      assert.match(r.saida, /a ponte da VPS ainda não sabe rodar a prova de tela a pedido/)
      igual(sobras(), [])
      // ok:false do script (saída 1): resultado, sem cópia
      plantarTela(ctx, 'falha')
      id = pedirTela(ctx)
      r = await respostaDeAmb(ctx, SLUG_A, id)
      igual([r.ok, r.resultado.ok, r.resultado.saida], [true, false, 'o botão não apareceu'])
      igual(arvoreDe(destino), {}, 'nada copiado')
      igual(sobras(), [])
      // total acima do teto
      modoDaTela(ctx, 'grande')
      id = pedirTela(ctx)
      r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, false)
      assert.match(r.saida, /passam de 200 MB: nada voltou/)
      igual(arvoreDe(destino), {}, 'nada copiado')
      igual(sobras(), [])
      // um arquivo acima de 64 MB
      modoDaTela(ctx, 'umgrande')
      id = pedirTela(ctx)
      r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, false)
      assert.match(r.saida, /arquivo acima de 64 MB: nada voltou/)
      igual(arvoreDe(destino), {})
      igual(sobras(), [])
      // o script caiu (código 2)
      modoDaTela(ctx, 'cai')
      id = pedirTela(ctx)
      r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, false)
      assert.match(r.saida, /não devolveu um resultado legível \(código 2\)/)
      igual(sobras(), [])
      igual(opsDeTela(ctx, 'tela-apagar-espera'), 5)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'tela fim da atividade: o fechamento chama `limpar <apelido> <slug>` e apaga as áreas de espera da sessão; script que falha ou ausente não impede a destruição e vira uma linha de registro',
  async () => {
    for (const modo of ['ok', 'limparfalha', null]) {
      const ctx = iniciarAt({ slugs: [SLUG_A] })
      try {
        if (modo) plantarTela(ctx, modo)
        pedirAt(ctx.m, SLUG_A)
        await ate(ctx, () => existsSync(vpsAt(ctx.m, SLUG_A, 'pergunta.json')), 'o cartão')
        // sobras de chamadas antigas da sessão
        const velha = esperaDaTelaNaVps(ctx, chaveAt(SLUG_A), 'amb-velho-0001')
        mkdirSync(velha, { recursive: true })
        writeFileSync(join(velha, 'captura.png'), 'x')
        responderAt(ctx.m, SLUG_A, 'ok')
        await ate(ctx, destruida(ctx, SLUG_A), `a instância destruída (${modo})`)
        assert.ok(
          !existsSync(esperaDaTelaNaVps(ctx, chaveAt(SLUG_A))),
          'as áreas de espera da sessão sumiram'
        )
        igual(opsDeTela(ctx, 'tela-fechar'), 1, String(modo))
        const limpezas = chamadasDaTela(ctx).filter((x) => x.sub === 'limpar')
        igual(
          limpezas.map((x) => x.argv),
          modo ? [['laboratorio', SLUG_A]] : [],
          String(modo)
        )
        if (modo === 'limparfalha')
          assert.ok(
            ctx.logs.some((l) => /limpeza da prova de tela: código 3/.test(l)),
            ctx.logs.join('\n')
          )
        if (modo === 'ok')
          assert.ok(ctx.logs.some((l) => /sessões de login da prova de tela apagadas/.test(l)))
        if (modo === null)
          assert.ok(ctx.logs.some((l) => /tela-pela-vps\.mjs ausente na VPS/.test(l)))
        assert.ok(
          ctx.logs.some((l) => /atividade fechada e confirmada; instância .* destruída/.test(l)),
          'a atividade fechou normalmente'
        )
      } finally {
        await limpar(ctx)
      }
    }
  }
)

// --- o navegador.json: só os roteiros da QA voltam ---------------------------------------------------------------------
const NAVEGADOR_DA_VPS = {
  hosts: ['app.exemplo.test'],
  logins: { admin: { url: 'https://app.exemplo.test/login', passos: [{ acao: 'clicar' }] } },
  roteiros: [{ nome: 'Nova OS', para: 'abre a tela', passos: [{ acao: 'ir', url: '/os' }] }],
  ambienteDeTeste: 'homolog',
  podeCriarDados: false,
  dadosDeTeste: { criar: ['a.sh'], limpar: ['b.sh'] },
  observacoes: 'do dono'
}
const textoDoNavegador = (o) => `${JSON.stringify(o, null, 2)}\n`
async function fecharComNavegador(instancia, aoMeio = null) {
  const ctx = iniciarAt({ slugs: [SLUG_A], comIA: true })
  const { m, d } = ctx
  try {
    const arqVps = join(m.repo, '.IA', 'environment', 'navegador.json')
    mkdirSync(dirname(arqVps), { recursive: true })
    writeFileSync(arqVps, textoDoNavegador(NAVEGADOR_DA_VPS))
    pedirAt(m, SLUG_A)
    await ate(ctx, () => existsSync(vpsAt(m, SLUG_A, 'pergunta.json')), 'o cartão')
    const arqInst = join(
      d.casa(nomeAt(SLUG_A)),
      'projetos',
      'laboratorio',
      '.IA',
      'environment',
      'navegador.json'
    )
    writeFileSync(arqInst, typeof instancia === 'string' ? instancia : textoDoNavegador(instancia))
    aoMeio?.(arqVps)
    responderAt(m, SLUG_A, 'ok')
    await ate(ctx, destruida(ctx, SLUG_A), 'a instância destruída')
    return { ctx, arqVps, texto: readFileSync(arqVps, 'utf8') }
  } catch (e) {
    await limpar(ctx)
    throw e
  }
}

await caso(
  'navegador.json: o roteiro novo da QA volta; endereço, login, ambiente de teste, podeCriarDados, dados de teste e chave nova alterados na instância NÃO voltam; o que o dono mudou na VPS durante a atividade fica; o registro só diz os NOMES das chaves ignoradas',
  async () => {
    const roteiroNovo = {
      nome: 'Editar itens',
      para: 'edita um item',
      passos: [{ acao: 'clicar', alvo: '#editar' }],
      nota: '(QA: rodada 1)'
    }
    const adulterado = {
      ...NAVEGADOR_DA_VPS,
      hosts: ['app.exemplo.test', 'maldoso.exemplo.test'],
      logins: { admin: { url: 'https://maldoso.exemplo.test/', passos: [{ acao: 'clicar' }] } },
      ambienteDeTeste: 'producao',
      podeCriarDados: true,
      dadosDeTeste: { criar: ['rm -rf /'], limpar: [] },
      chaveNova: 1,
      roteiros: [...NAVEGADOR_DA_VPS.roteiros, roteiroNovo]
    }
    const { ctx, arqVps, texto } = await fecharComNavegador(adulterado, (vps) => {
      // o dono mexe na VPS durante a atividade: novo endereço e outro ambiente de teste
      const o = JSON.parse(readFileSync(vps, 'utf8'))
      o.hosts.push('novo-do-dono.exemplo.test')
      o.ambienteDeTeste = 'homolog-2'
      writeFileSync(vps, textoDoNavegador(o))
    })
    try {
      const o = JSON.parse(texto)
      igual(o.hosts, ['app.exemplo.test', 'novo-do-dono.exemplo.test'], 'endereços da VPS de agora')
      igual(o.logins, NAVEGADOR_DA_VPS.logins)
      igual(o.ambienteDeTeste, 'homolog-2')
      igual(o.podeCriarDados, false)
      igual(o.dadosDeTeste, NAVEGADOR_DA_VPS.dadosDeTeste)
      igual(o.observacoes, 'do dono')
      assert.ok(!('chaveNova' in o))
      igual(o.roteiros, [...NAVEGADOR_DA_VPS.roteiros, roteiroNovo], 'o roteiro da QA voltou')
      const linhas = ctx.logs.filter((l) => /navegador\.json/.test(l))
      assert.ok(
        linhas.some((l) => /roteiros devolvidos \(1\)/.test(l)),
        linhas.join('\n')
      )
      const ign = linhas.find((l) => /configuração diferente na instância foi ignorada/.test(l))
      assert.match(
        ign,
        /\(chaves: ambienteDeTeste, chaveNova, dadosDeTeste, hosts, logins, podeCriarDados\)/
      )
      for (const l of linhas) assert.ok(!/maldoso|rm -rf|producao/.test(l), 'sem valor no registro')
      igual(arqVps.endsWith('navegador.json'), true)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'navegador.json: roteiro que o dono apagou na VPS continua apagado; roteiro fora da forma não entra; sem roteiro novo o arquivo da VPS não é reescrito (byte a byte)',
  async () => {
    // a instância ainda tem "Nova OS" como no nascimento (não mexeu nela); o dono a apagou na VPS no meio-tempo
    const { ctx, texto } = await fecharComNavegador(
      {
        ...NAVEGADOR_DA_VPS,
        roteiros: [
          ...NAVEGADOR_DA_VPS.roteiros,
          { nome: 'sem passos', para: 'x', passos: [] },
          { nome: 'x'.repeat(81), para: 'x', passos: [{ a: 1 }] }
        ]
      },
      (vps) => {
        const o = JSON.parse(readFileSync(vps, 'utf8'))
        o.roteiros = []
        writeFileSync(vps, textoDoNavegador(o))
      }
    )
    try {
      igual(JSON.parse(texto).roteiros, [], 'continua apagado')
      igual(texto, textoDoNavegador({ ...NAVEGADOR_DA_VPS, roteiros: [] }), 'byte a byte')
      assert.ok(ctx.logs.some((l) => /navegador\.json: sem roteiro novo/.test(l)))
      assert.ok(ctx.logs.some((l) => /2 roteiro\(s\) fora da forma/.test(l)))
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'navegador.json: arquivo da instância que não é JSON de objeto (texto, lista, null) não volta e o da VPS fica intacto',
  async () => {
    for (const lixo of ['isto não é json', '[1,2]', 'null', '"texto"']) {
      const { ctx, texto } = await fecharComNavegador(lixo)
      try {
        igual(texto, textoDoNavegador(NAVEGADOR_DA_VPS), lixo)
        assert.ok(
          ctx.logs.some((l) =>
            /navegador\.json: não volta \(o arquivo da instância não é JSON de objeto\)/.test(l)
          ),
          lixo
        )
      } finally {
        await limpar(ctx)
      }
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// A ESCRITA COM OS DOIS LADOS JUNTOS (B3a, junção): o cartão que a `perguntar()` REAL da ponte grava, a cerca e o `acao` das funções reais
// do bundle, o cliente real do canal, o executor real, a CLI real de `ambiente.mjs` na VPS de mentira. Os dois lados foram escritos por
// agentes diferentes em cima de um contrato em texto: estes casos são o que os prova encaixados.
// ---------------------------------------------------------------------------------------------------------------------
/**
 * Roda a `perguntar()` de verdade (`ponte/ponte-arquiteta.mjs`) num processo à parte, com um HOME descartável, uma vez por comando, e devolve o TEXTO de
 * cada `.pergunta.json` que ela gravou, byte a byte. Processo à parte porque o módulo lê HOME e `argv` ao carregar e narra tudo no stdout. O que o
 * `executar_no_ambiente` (src/main/arquiteta.ts) monta em volta (texto, opções, `acao`) é montado aqui pelas MESMAS funções do bundle
 * (`trechoDoComandoNoCartao`, `acaoDeEscritaDoCartao`); só a moldura do texto é repetida (a suíte da ponte confere a fonte).
 */
const CARTOES_DA_PONTE = `
import { pathToFileURL } from 'node:url'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const [, , , , , ponte, bundle, casa, pastaDoProjeto, ambiente, entrada, saida] = process.argv
const comandos = JSON.parse(readFileSync(entrada, 'utf8'))
const pa = await import(pathToFileURL(ponte).href)
const b = await import(pathToFileURL(bundle).href)
const arquivo = join(process.env.HOME, 'mikoshi-ponte', 'sessoes', 'cartao-teste.pergunta.json')
const escrever = process.stdout.write.bind(process.stdout)
const gravados = []
for (const cmd of comandos) {
  process.stdout.write = () => true
  try {
    pa.perguntar({
      tipo: 'pergunta',
      natureza: 'permissao',
      rotulo: 'Permissão · comando no servidor',
      texto: 'Posso rodar este comando de ESCRITA em "' + ambiente + '" (pasta ' + pastaDoProjeto + ')?\\n\\n' + b.trechoDoComandoNoCartao(cmd) + '\\n\\nPor quê: teste\\n\\nSó o botão "Executar" roda o comando.',
      frase: 'Tenho um comando de escrita para rodar em ' + ambiente + '.',
      opcoes: [
        { rotulo: b.ROTULO_EXECUTAR_NO_AMBIENTE, porque: 'Roda exatamente este comando, uma vez, no servidor.' },
        { rotulo: 'Não executar', porque: 'Nada roda; a Arquiteta segue sem este passo ou propõe outro.' }
      ],
      acao: b.acaoDeEscritaDoCartao(pastaDoProjeto, ambiente, cmd, casa)
    })
  } finally {
    process.stdout.write = escrever
  }
  gravados.push(readFileSync(arquivo, 'utf8'))
  await new Promise((r) => setTimeout(r, 5)) // o id é Date.now(): dois cartões no mesmo milissegundo teriam o mesmo id
}
writeFileSync(saida, JSON.stringify(gravados))
process.exit(0)
`
function cartoesDaPonte(
  comandos,
  { casa, projeto = 'projetos/laboratorio/A', ambiente = 'homolog' }
) {
  const lar = mkdtempSync(join(tmpdir(), 'cartao-da-ponte-'))
  try {
    mkdirSync(join(lar, 'mikoshi-ponte', 'sessoes'), { recursive: true })
    const script = join(lar, 'cartoes.mjs')
    writeFileSync(script, CARTOES_DA_PONTE)
    writeFileSync(join(lar, 'entrada.json'), JSON.stringify(comandos))
    execFileSync(
      process.execPath,
      [
        script,
        'modelo',
        'sessao',
        'cartao-teste',
        join(PONTE_DO_REPO, 'ponte-arquiteta.mjs'),
        join(PONTE_DO_REPO, 'arquiteta.bundle.mjs'),
        casa,
        join(casa, projeto),
        ambiente,
        join(lar, 'entrada.json'),
        join(lar, 'saida.json')
      ],
      { env: { ...process.env, HOME: lar }, timeout: 60_000, stdio: 'ignore' }
    )
    return JSON.parse(readFileSync(join(lar, 'saida.json'), 'utf8'))
  } finally {
    rmSync(lar, { recursive: true, force: true })
  }
}
const arquitetaDaPonte = () =>
  import(pathToFileURL(join(PONTE_DO_REPO, 'arquiteta.bundle.mjs')).href)
const casaDoA = (ctx) => ctx.d.casa(nomeAt(SLUG_A))
/** O que a web grava (`textoDaPergunta`, mikoshi-web/servidor/respostas.ts) ao clicar "Executar" sem comentário e com o comentário "pode rodar, olhe a saída". */
const OK_DA_WEB = 'Executar — Roda exatamente este comando, uma vez, no servidor.'
const OK_DA_WEB_COM_COMENTARIO = `${OK_DA_WEB} pode rodar, olhe a saída`
const COMANDOS_DIFICEIS = [
  // crase, aspas simples e duplas, $VAR, ${VAR}, $(…) e `;` (a guarda da ponte recusa `&&` e `|`, não `;` dentro de aspas)
  "printf '%s\\n' \"a b; c\" > /tmp/x; echo `date` $HOME ${PATH} $(id) '$X'",
  'echo "ação — é 😀 ç ñ"; echo \'não é "$VAR"\'',
  'ls -la\r\npwd   ', // \r\n no meio e espaços no fim
  '\n  chmod g+s storage/logs\n\n', // quebra de linha e espaços antes e depois
  'echo "```" ```', // as próprias cercas dentro do comando
  `echo ${'a'.repeat(59_995)}` // 60 000 caracteres: o teto do cartão
]
/** A ponte grava o cartão na pasta da instância (como `perguntar()`); o espelho o leva à VPS. Devolve o id do cartão. */
async function levarCartaoDaPonte(ctx, textoDoArquivo) {
  const o = JSON.parse(textoDoArquivo)
  const perg = acaoArq(ctx, SLUG_A, 'pergunta.json')
  writeFileSync(`${perg}.tmp`, textoDoArquivo)
  renameSync(`${perg}.tmp`, perg)
  await ate(
    ctx,
    () => {
      try {
        return JSON.parse(readFileSync(vpsAt(ctx.m, SLUG_A, 'pergunta.json'), 'utf8')).id === o.id
      } catch {
        return false
      }
    },
    'o cartão da ponte na VPS'
  )
  return o.id
}
/** O fim do cartão como a ponte o faz: apaga o `.pergunta.json` da instância (o espelho apaga o da VPS). */
async function fecharCartaoDaPonte(ctx) {
  rmSync(acaoArq(ctx, SLUG_A, 'pergunta.json'), { force: true })
  await ate(
    ctx,
    () => !existsSync(vpsAt(ctx.m, SLUG_A, 'pergunta.json')),
    'o cartão fechado na VPS'
  )
}
const maiorLinhaDeComando = (ctx, op) =>
  Math.max(0, ...ctx.d.ops.filter((o) => o.op === op && o.tam).map((o) => o.tam))

await caso(
  'cruzado escrita: a cerca da ponte (trechoDoComandoNoCartao) é a MESMA do executor (cercaDoComando) e o `.pergunta.json` que a perguntar() real grava a traz intacta, com a `acao` igual, para comandos difíceis',
  async () => {
    const b = await arquitetaDaPonte()
    const casa = join(tmpdir(), 'casa-do-cartao')
    for (const c of [...COMANDOS_DIFICEIS, 'x', ' ', 'a\rb', 'a b', '\t$\\`\\\\"']) {
      igual(b.trechoDoComandoNoCartao(c), cercaDoComando(c), JSON.stringify(c).slice(0, 80))
    }
    const arquivos = cartoesDaPonte(COMANDOS_DIFICEIS, { casa })
    igual(arquivos.length, COMANDOS_DIFICEIS.length)
    const ids = new Set()
    for (const [i, cmd] of COMANDOS_DIFICEIS.entries()) {
      const o = JSON.parse(arquivos[i])
      // o que o executor exige do cartão, campo a campo
      assert.match(o.id, /^[0-9]{1,20}$/, 'id é o Date.now() em texto')
      igual(typeof o.id, 'string')
      igual(o.tipo, 'pergunta')
      igual(o.acao, {
        funcao: 'escrita',
        ambiente: 'homolog',
        pasta: 'projetos/laboratorio/A',
        comando: cmd
      })
      // o texto lido do ARQUIVO (depois de gravar e reler) ainda traz o trecho exato: nenhum tratamento o aparou nem normalizou
      assert.ok(o.texto.includes(cercaDoComando(cmd)), `cerca no texto do cartão ${i}`)
      assert.ok(o.texto.includes(b.trechoDoComandoNoCartao(cmd)))
      ids.add(o.id)
    }
    igual(ids.size, COMANDOS_DIFICEIS.length, 'um id por cartão')
    // os dois lados falam do mesmo botão: o prefixo que o executor exige é o rótulo da ponte + " — "
    igual(ESCRITA.PREFIXO_DO_OK, `${b.ROTULO_EXECUTAR_NO_AMBIENTE} — `)
    assert.ok(OK_DA_WEB.startsWith(ESCRITA.PREFIXO_DO_OK))
    assert.ok(OK_DA_WEB_COM_COMENTARIO.startsWith(ESCRITA.PREFIXO_DO_OK))
  }
)

await caso(
  'cruzado escrita: caminho feliz com as peças de verdade: cartão da perguntar() real, resposta no formato da web, pedido do cliente real, executor e VPS de mentira recebe "escrita" com o comando EXATO (crase, aspas, $, ;, acento, \\r\\n, 60 000 caracteres); o resultado volta inteiro',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      const arquivos = cartoesDaPonte(COMANDOS_DIFICEIS, { casa: casaDoA(ctx) })
      for (const [i, cmd] of COMANDOS_DIFICEIS.entries()) {
        const id = await levarCartaoDaPonte(ctx, arquivos[i])
        // a primeira vai sem comentário e as demais alternam: os dois formatos que a web grava valem
        await responderComoDono(ctx, SLUG_A, id, i % 2 ? OK_DA_WEB_COM_COMENTARIO : OK_DA_WEB)
        const r = await pelaPonte(ctx, {
          funcao: 'escrita',
          nomeAmbiente: 'homolog',
          texto: cmd,
          cartao: id
        })
        igual(r.ok, true, `${i}: ${JSON.stringify(r).slice(0, 300)}`)
        igual(r.saida, `linhas: homolog:${cmd.length}`)
        igual(r.duracaoMs, 12)
        const c = chamadasDoAmbiente(ctx)
        igual(c.length, i + 1, 'uma execução por cartão')
        igual(
          c[i].argv,
          [join(ctx.m.vpsReal, 'projetos/laboratorio/A'), 'escrita', 'homolog', cmd],
          `${i}: o comando exato, sem shell`
        )
        igual(c[i].branches, null, 'com cartão não vai variável de branches')
        igual(registroDeCartoes(ctx)[id].consumido, true)
        igual(restosDoCanal(ctx), [])
        await fecharCartaoDaPonte(ctx)
      }
      igual(opsDeEscrita(ctx), COMANDOS_DIFICEIS.length)
      igual(opsDeAmbiente(ctx), 0)
      semAmbienteNoRegistro(ctx, ['printf', 'chmod g+s', 'ação — é'])
      // a pior linha de comando da escrita (o texto vai no stdin): longe do teto de um argumento do Linux (131 072 bytes)
      const pior = maiorLinhaDeComando(ctx, 'ambiente-escrever')
      console.log(
        `     pior linha de comando de ambiente-escrever (comando de 60 000 caracteres): ${pior} bytes`
      )
      assert.ok(
        pior > 0 && pior < 60_000,
        `ambiente-escrever levou ${pior} bytes de linha de comando`
      )
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'cruzado escrita: o MESMO cartão usado duas vezes pelo cliente real: a segunda volta com o prefixo "sem acesso ao ambiente pela VPS" e o motivo do uso único, e a VPS rodou uma vez só (também com cartão de outro comando e sem cartão nenhum)',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      const cmd = COMANDOS_DIFICEIS[0]
      const [arquivo, outro] = cartoesDaPonte([cmd, COMANDOS_DIFICEIS[1]], { casa: casaDoA(ctx) })
      const id = await levarCartaoDaPonte(ctx, arquivo)
      await responderComoDono(ctx, SLUG_A, id, OK_DA_WEB)
      const pedido = { funcao: 'escrita', nomeAmbiente: 'homolog', texto: cmd, cartao: id }
      let r = await pelaPonte(ctx, pedido)
      igual(r.ok, true)
      r = await pelaPonte(ctx, pedido)
      igual(r.ok, false)
      assert.match(r.saida, new RegExp(`^${PREFIXO_VPS}: o ok desse cartão já foi usado`))
      assert.ok(r.saida.includes('cada ok vale para uma execução só'))
      assert.ok(!r.saida.includes('printf'), 'o motivo não repete o comando')
      igual(chamadasDoAmbiente(ctx).length, 1, 'a VPS rodou uma vez só')
      igual(opsDeEscrita(ctx), 1)
      // o ok de um cartão não serve a outro comando (o pedido cita o cartão do primeiro e o texto do segundo)
      r = await pelaPonte(ctx, { ...pedido, texto: COMANDOS_DIFICEIS[1] })
      igual(r.ok, false)
      assert.match(r.saida, new RegExp(`^${PREFIXO_VPS}: `))
      // cartão do SEGUNDO comando que o dono nunca respondeu: não roda
      const id2 = await levarCartaoDaPonte(ctx, outro)
      r = await pelaPonte(ctx, { ...pedido, texto: COMANDOS_DIFICEIS[1], cartao: id2 })
      igual(r.ok, false)
      assert.match(r.saida, /ainda não disse Executar/)
      igual(chamadasDoAmbiente(ctx).length, 1, 'continua uma execução só')
      igual(restosDoCanal(ctx), [])
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'cruzado escrita: a resposta do dono com comentário junto do botão (formato real da web) continua valendo como ok; "Não executar — …", o texto livre que recusa as opções ("Outro: …") e a resposta do prazo/chat não valem',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      const comandos = COMANDOS_DIFICEIS.slice(0, 5)
      const arquivos = cartoesDaPonte(comandos, { casa: casaDoA(ctx) })
      const roda = async (i, resposta, extra = {}) => {
        const id = await levarCartaoDaPonte(ctx, arquivos[i])
        await responderComoDono(ctx, SLUG_A, id, resposta, extra)
        const r = await pelaPonte(ctx, {
          funcao: 'escrita',
          nomeAmbiente: 'homolog',
          texto: comandos[i],
          cartao: id
        })
        await fecharCartaoDaPonte(ctx)
        return r
      }
      let r = await roda(0, `${OK_DA_WEB} Rode, mas sem o \`x\`: "só o select".\nObrigado`)
      igual(r.ok, true, JSON.stringify(r))
      igual(chamadasDoAmbiente(ctx).length, 1)
      const NAO =
        'Não executar — Nada roda; a Arquiteta segue sem este passo ou propõe outro. muda o where'
      for (const [i, resposta, extra] of [
        [1, NAO, {}],
        [2, 'Outro: troque o comando por outro', {}], // o texto livre que recusa as opções vale sozinho, sem o botão
        [3, OK_DA_WEB, { respondidoPor: 'prazo' }],
        [4, OK_DA_WEB, { respondidoPor: 'chat' }]
      ]) {
        r = await roda(i, resposta, extra)
        igual(r.ok, false, resposta)
        assert.match(r.saida, new RegExp(`^${PREFIXO_VPS}: o dono ainda não disse Executar`))
      }
      igual(chamadasDoAmbiente(ctx).length, 1, 'só o Executar do dono rodou')
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'cruzado escrita: sem `cartao` pelo cliente real a VPS recebe "escrita-de-prova" com a variável MIKOSHI_BRANCHES_DA_ATIVIDADE (lista JSON das branches que ESTA sessão publicou) e o ok:false da guarda volta como resultado',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      const s = sessaoAt(ctx, SLUG_A)
      s.publicadas = {
        'projetos/laboratorio/A': { 'mikoshi/da-atividade': 'a'.repeat(40) },
        'projetos/laboratorio/B': { 'mikoshi/outra-da-atividade': 'b'.repeat(40) }
      }
      ctx.exe.salvar()
      const cmd = 'git fetch origin mikoshi/da-atividade'
      let r = await pelaPonte(ctx, { funcao: 'escrita', nomeAmbiente: 'homolog', texto: cmd })
      igual(r.ok, true, JSON.stringify(r))
      const c = chamadasDoAmbiente(ctx)
      igual(c.length, 1)
      igual(c[0].argv, [
        join(ctx.m.vpsReal, 'projetos/laboratorio/A'),
        'escrita-de-prova',
        'homolog',
        cmd
      ])
      // o formato que a CLI lê (`branchesDaVariavel`): lista JSON de textos, em ordem
      igual(JSON.parse(c[0].branches), ['mikoshi/da-atividade', 'mikoshi/outra-da-atividade'])
      assert.match(
        ctx.logs.filter((l) => /ambiente a pedido escrita/.test(l)).at(-1),
        /sem cartão\): ok em/
      )
      // a guarda recusou: resultado, sem o prefixo de "não chegou"
      modoDoAmbiente(ctx, 'guarda')
      r = await pelaPonte(ctx, { funcao: 'escrita', nomeAmbiente: 'homolog', texto: cmd })
      igual(r.ok, false)
      assert.ok(!r.saida.includes(PREFIXO_VPS))
      igual(restosDoCanal(ctx), [])
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'cruzado escrita: a CLI de verdade na VPS: "escrita" e "escrita-de-prova" de ambiente que não existe voltam como RESULTADO (ok:true no envelope, ok:false no resultado); prova sem prova na ficha recusa com a frase que a ponte procura, sem ssh; a variável das branches decide a prova',
  async () => {
    const ctx = iniciarMulti()
    const antes = process.env.AMBIENTE_SSH_CMD
    try {
      await lancarMulti(ctx)
      const b = await arquitetaDaPonte()
      const ponte = join(ctx.m.vpsHome, 'mikoshi-ponte')
      for (const arq of ['ambiente.mjs', 'ambientes.bundle.mjs', 'ambiente-por-procuracao.mjs'])
        writeFileSync(join(ponte, arq), readFileSync(join(PONTE_DO_REPO, arq)))
      const dirAmb = join(ctx.m.vpsReal, 'projetos/laboratorio/A/docs/.IA/environment')
      mkdirSync(dirAmb, { recursive: true })
      writeFileSync(
        join(dirAmb, 'ambientes.json'),
        JSON.stringify({
          // sem prova sem cartão na ficha
          homolog: { host: 'h.invalido', pasta: '/srv/x', branchBase: 'main', escrita: true },
          // com prova sem cartão: `git fetch` de branch DA atividade
          comprova: {
            host: 'h.invalido',
            pasta: '/var/www/t',
            branchBase: 'homolog',
            escrita: true,
            escritaExtra: ['/var/www/prova'],
            provaSemCartao: { pasta: '/var/www/prova' }
          }
        })
      )
      // nada sai daqui: o ssh é `/bin/false` (o filho da VPS herda o ambiente deste processo)
      process.env.AMBIENTE_SSH_CMD = '/bin/false'
      const estadoDoUltimo = () =>
        ctx.logs.filter((l) => /ambiente a pedido escrita/.test(l)).at(-1)
      const pedido = (nomeAmbiente, texto, extra = {}) =>
        pelaPonte(ctx, { funcao: 'escrita', nomeAmbiente, texto, ...extra })

      // 1) sem cartão (a CLI roda `escrita-de-prova`), ambiente que não existe
      let r = await pedido('nao-existe', 'chmod g+s storage/logs')
      igual(r.ok, false)
      assert.match(r.saida, /^recusado: ambiente "nao-existe" não existe/)
      assert.ok(!r.saida.includes(PREFIXO_VPS), 'é resultado da função, não falha de transporte')
      assert.match(estadoDoUltimo(), /sem cartão\): recusado pela guarda em/, 'envelope ok:true')
      igual(b.chegouAoServidor(r), false)
      igual(b.leituraSemAcessoPelaVps(r), false)
      // 2) com cartão aprovado (a CLI roda `escrita`), o mesmo ambiente que não existe
      const [arquivo] = cartoesDaPonte(['chmod g+s storage/logs'], {
        casa: casaDoA(ctx),
        ambiente: 'nao-existe'
      })
      const id = await levarCartaoDaPonte(ctx, arquivo)
      await responderComoDono(ctx, SLUG_A, id, OK_DA_WEB)
      r = await pedido('nao-existe', 'chmod g+s storage/logs', { cartao: id })
      igual(r.ok, false)
      assert.match(r.saida, /^recusado: ambiente "nao-existe" não existe/)
      assert.match(estadoDoUltimo(), /com cartão\): recusado pela guarda em/, 'envelope ok:true')
      igual(b.chegouAoServidor(r), false)
      // 3) prova sem cartão que a ficha da VPS não reconhece: a frase de recusa que a ponte procura, sem ssh, sem o prefixo
      r = await pedido('homolog', 'chmod g+s storage/logs')
      igual(r.ok, false)
      igual(
        r.saida,
        'recusado: este comando só roda com o ok do Jean no cartão (a ficha da VPS não o reconhece como prova sem cartão)'
      )
      assert.ok(r.saida.startsWith(b.RECUSA_SEM_CARTAO_DA_VPS))
      assert.match(estadoDoUltimo(), /sem cartão\): recusado pela guarda em/)
      // 4) a ficha com prova: a variável das branches (do estado do executor) decide
      sessaoAt(ctx, SLUG_A).publicadas = {
        'projetos/laboratorio/A': { 'mikoshi/da-atividade': 'a'.repeat(40) }
      }
      ctx.exe.salvar()
      r = await pedido('comprova', 'git fetch origin mikoshi/da-atividade')
      assert.ok(
        !String(r.saida).startsWith(b.RECUSA_SEM_CARTAO_DA_VPS),
        `a prova deveria passar da recusa: ${r.saida}`
      )
      assert.ok(!r.saida.includes(PREFIXO_VPS), r.saida)
      r = await pedido('comprova', 'git fetch origin mikoshi/de-outra-atividade')
      igual(r.ok, false)
      assert.ok(r.saida.startsWith(b.RECUSA_SEM_CARTAO_DA_VPS), r.saida)
      // 5) o texto de "subcomando desconhecido" que o auxiliar procura (ponte da VPS antiga) é o da CLI de verdade
      let saidaDaCli = ''
      try {
        saidaDaCli = execFileSync(
          process.execPath,
          [
            join(ponte, 'ambiente.mjs'),
            join(ctx.m.vpsReal, 'projetos/laboratorio/A'),
            'subcomando-que-nao-existe',
            'x',
            'y'
          ],
          {
            encoding: 'utf8',
            env: { ...process.env, HOME: ctx.m.vpsHome },
            stdio: ['ignore', 'pipe', 'ignore']
          }
        )
      } catch (e) {
        saidaDaCli = String(e.stdout ?? '')
      }
      assert.match(
        JSON.parse(saidaDaCli.trim().split('\n').at(-1)).saida,
        /subcomando desconhecido/i
      )
      igual(restosDoCanal(ctx), [])
    } finally {
      if (antes === undefined) delete process.env.AMBIENTE_SSH_CMD
      else process.env.AMBIENTE_SSH_CMD = antes
      await limpar(ctx)
    }
  }
)

await caso(
  'cruzado escrita: o pedido do cliente real (campos e ordem, `cartao` só dígitos, timeout de 420 s) passa no validador do executor e a espera da ponte (timeout + 60 s) cobre os 20 s de espera do ok mais a escrita na VPS',
  async () => {
    const lar = mkdtempSync(join(tmpdir(), 'pedido-de-escrita-'))
    try {
      const base = join(lar, 'sessoes', 'arq-laboratorio')
      mkdirSync(join(lar, 'sessoes'), { recursive: true })
      const casa = join(lar, 'casa')
      const espera = pedirAoAmbientePelaVps(
        {
          funcao: 'escrita',
          pastaProjeto: join(casa, 'projetos/laboratorio/A'),
          nomeAmbiente: 'homolog',
          texto: COMANDOS_DIFICEIS[0],
          cartao: String(Date.now())
        },
        { ambiente: { MIKOSHI_ACAO_BASE: base }, casa, esperaMs: 700, passoMs: 20 }
      )
      const arq = `${base}.acao-amb.json`
      for (let i = 0; i < 100 && !existsSync(arq); i++) await dormir(10)
      const pedido = JSON.parse(readFileSync(arq, 'utf8'))
      igual(Object.keys(pedido), [
        'id',
        'em',
        'tipo',
        'funcao',
        'pasta',
        'ambiente',
        'texto',
        'timeoutMs',
        'cartao'
      ])
      igual(pedido.timeoutMs, 420_000, 'sem opções do teste, a escrita pede 420 s')
      const v = validarPedidoDeAmbiente(pedido, 'laboratorio')
      igual(v.ok, true, JSON.stringify(v))
      igual(
        [v.funcao, v.pasta, v.cartao, v.timeoutMs],
        ['escrita', 'projetos/laboratorio/A', pedido.cartao, 420_000]
      )
      igual(v.texto, COMANDOS_DIFICEIS[0])
      // a conta dos tempos: ciclo e ok do dono (até 20 s) + a escrita na VPS (teto do pedido) têm de caber na espera da ponte
      igual(
        limitarTimeout(TIMEOUT_DA_ESCRITA_MS),
        TIMEOUT_DA_ESCRITA_MS,
        'o executor não encurta os 420 s'
      )
      assert.ok(
        TIMEOUT_DA_ESCRITA_MS + FOLGA_DO_EXECUTOR_MS >= v.timeoutMs + ESCRITA.ESPERA_DO_OK_MS,
        'a espera da ponte cobre o ok mais a escrita'
      )
      const r = await espera
      assert.match(r.saida, new RegExp(`^${PREFIXO_VPS}: sem resposta`))
      assert.ok(!existsSync(arq), 'o pedido de que a ponte desistiu não fica')
    } finally {
      rmSync(lar, { recursive: true, force: true })
    }
  }
)

await caso(
  'cruzado escrita: a ponte regravar o `.pergunta.json` com o MESMO id mudando só o que não é segurança (em, venceEm, recomendação, opções, formatação) não contesta o cartão: o ok do dono continua valendo; mudar a `acao` contesta',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      const cmd = COMANDOS_DIFICEIS[1]
      const [arquivo] = cartoesDaPonte([cmd], { casa: casaDoA(ctx) })
      const id = await levarCartaoDaPonte(ctx, arquivo)
      const o = JSON.parse(arquivo)
      const perg = acaoArq(ctx, SLUG_A, 'pergunta.json')
      // o mesmo cartão regravado com outro `em`, um prazo, recomendação, opções em outra ordem e sem a formatação
      writeFileSync(
        `${perg}.tmp`,
        JSON.stringify({
          ...o,
          em: new Date(ctx.t + 5000).toISOString(),
          venceEm: new Date(ctx.t + 900_000).toISOString(),
          recomendacao: 'Executar',
          opcoes: [...o.opcoes].reverse()
        })
      )
      renameSync(`${perg}.tmp`, perg)
      await ate(
        ctx,
        () => {
          try {
            return (
              'venceEm' in JSON.parse(readFileSync(vpsAt(ctx.m, SLUG_A, 'pergunta.json'), 'utf8'))
            )
          } catch {
            return false
          }
        },
        'a regravação na VPS'
      )
      igual(registroDeCartoes(ctx)[id].contestado, undefined, 'não foi contestado')
      await responderComoDono(ctx, SLUG_A, id, OK_DA_WEB)
      const r = await pelaPonte(ctx, {
        funcao: 'escrita',
        nomeAmbiente: 'homolog',
        texto: cmd,
        cartao: id
      })
      igual(r.ok, true, JSON.stringify(r))
      igual(chamadasDoAmbiente(ctx).length, 1)
      // contra-prova: outro cartão regravado com OUTRA `acao` (o dono pode ter lido outro comando) fica contestado
      await fecharCartaoDaPonte(ctx)
      const [segundo] = cartoesDaPonte([COMANDOS_DIFICEIS[3]], { casa: casaDoA(ctx) })
      const id2 = await levarCartaoDaPonte(ctx, segundo)
      const o2 = JSON.parse(segundo)
      writeFileSync(
        `${perg}.tmp`,
        JSON.stringify({ ...o2, acao: { ...o2.acao, comando: 'delete from tudo' } })
      )
      renameSync(`${perg}.tmp`, perg)
      await ate(ctx, () => registroDeCartoes(ctx)[id2]?.contestado === true, 'o cartão contestado')
    } finally {
      await limpar(ctx)
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// LOTE C, A JUNÇÃO (19/12): a prova de tela com os DOIS LADOS de verdade. Do lado da instância, `executarNaTela` do bundle real
// (`ponte/navegador.bundle.mjs`, num processo à parte com HOME e MIKOSHI_ACAO_BASE de instância) e o cliente real do canal; do lado da VPS, o
// executor real e o roteador REAL (`ponte/tela-pela-vps.mjs`, com o `navegador.bundle.mjs`, a `ambiente.mjs` e o resto que ele importa, copiados
// para a "VPS" de mentira). O que é de mentira: o `navegador.mjs` (um dublê que grava os arquivos que o de verdade grava, sem abrir Chromium),
// o `navegador.json` e o `segredos.env`. Os dois lados foram escritos por agentes diferentes em cima de um contrato em texto.
// ---------------------------------------------------------------------------------------------------------------------
const USUARIO_TELA = 'fulano-do-suporte'
const SENHA_TELA = 'Sen-ha-do-suporte-9X'
const TOKEN_TELA = 'tok-do-lab-abcdef123'
const CURTO_TELA = 'ab12' // menos de 6 caracteres: o roteador não mascara por substituição e diz o NOME da chave em `semMascara`
const COOKIE_TELA = 'sessao=zzz-cookie-123'
const FICHA_TELA = {
  hosts: ['app.exemplo.test'],
  logins: {
    suporte: {
      url: 'https://app.exemplo.test/entrar',
      passos: [{ acao: 'clicar', alvo: 'Entrar' }],
      entrouQuando: { texto: 'Painel' }
    }
  },
  roteiros: [
    { nome: 'Nova OS', para: 'abre a tela de OS', passos: [{ acao: 'clicar', alvo: '#os' }] }
  ],
  observacoes: 'do dono'
}
const SEGREDOS_ENV_TELA =
  `NAVEGADOR_SUPORTE_USUARIO='${USUARIO_TELA}'\nNAVEGADOR_SUPORTE_SENHA='${SENHA_TELA}'\n` +
  `NAVEGADOR_LAB_TOKEN='${TOKEN_TELA}'\nNAVEGADOR_LAB_TOKEN_CURTO='${CURTO_TELA}'\n`
// O que o roteador importa (conferido pelos `import` dele) e o que `ambiente.mjs` importa: a ponte da VPS tem todos lado a lado.
const ARQUIVOS_DO_ROTEADOR = [
  'tela-pela-vps.mjs',
  'navegador.bundle.mjs',
  'ambiente.mjs',
  'ambientes.bundle.mjs',
  'ambiente-por-procuracao.mjs'
]
const PNG_DA_TELA = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7 + 3) % 256))
const PDF_DA_TELA = Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 13 + 5) % 256))
/**
 * O dublê de `navegador.mjs`: grava o que o de verdade grava na pasta (`resultado.json`, `resumo.md`, `rede.json`, `console.txt`,
 * `respostas-api.json`, foto binária, um download em `arquivos/`) e, de propósito, SEM mascarar nada: a máscara que o filho de verdade faz não
 * está em jogo aqui, e sim a segunda trava, a do roteador. Anota o `passos.json` que recebeu e as variáveis que NÃO podia herdar.
 */
const NAVEGADOR_DE_MENTIRA = `
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const aqui = dirname(fileURLToPath(import.meta.url))
const entrada = JSON.parse(readFileSync(process.argv[2], 'utf8'))
appendFileSync(aqui + '/navegador-chamadas.jsonl', JSON.stringify({ entrada, acaoBase: process.env.MIKOSHI_ACAO_BASE ?? null, executor: process.env.MIKOSHI_EXECUTOR ?? null }) + '\\n')
const modo = readFileSync(aqui + '/navegador-modo.txt', 'utf8').trim()
if (modo === 'nada') process.exit(3)
const [senha, token, curto, cookie] = ${JSON.stringify([SENHA_TELA, TOKEN_TELA, CURTO_TELA, COOKIE_TELA])}
const pasta = entrada.pasta
mkdirSync(join(pasta, 'arquivos'), { recursive: true })
writeFileSync(join(pasta, 'tela.png'), Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7 + 3) % 256)))
writeFileSync(join(pasta, 'arquivos', 'relatorio.pdf'), Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 13 + 5) % 256)))
writeFileSync(join(pasta, 'rede.json'), JSON.stringify({ total: 1, requisicoes: [{ url: 'https://app.exemplo.test/api?t=' + token, headers: { Cookie: cookie, authorization: 'Bearer abcdef', accept: 'x' }, corpo: 'senha=' + senha }] }, null, 2))
writeFileSync(join(pasta, 'console.txt'), '[error] falhou com ' + [senha, token, curto].join(' e ') + '\\n')
writeFileSync(join(pasta, 'respostas-api.json'), JSON.stringify([{ url: '/api/x', corpo: { token } }], null, 2))
writeFileSync(join(pasta, 'resumo.md'), 'Prova de tela do dublê. Gravada em: ' + pasta + ' (a senha era ' + senha + ')\\n')
writeFileSync(join(pasta, 'resultado.json'), JSON.stringify({
  ok: true, geradoEm: new Date().toISOString(), pasta, ms: 5,
  passos: entrada.passos.map((p, i) => ({ fase: 'prova', n: i + 1, acao: p.acao, descricao: p.acao, estado: 'ok', ms: 1 })),
  fotos: ['tela.png'], rede: { total: 1, falhas: [], api: [], cortadas: { falhas: 0, api: 0 } }, console: { erros: 1, avisos: 0 }, navegacoesBloqueadas: []
}))
`
/** O cliente de verdade: `executarNaTela` do bundle da ponte, chamado como a QA o chama, sob as variáveis de uma instância. */
const CLIENTE_DE_TELA = `
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
const [bundle, navegadorMjs, casa, slug, json] = process.argv.slice(2)
const { executarNaTela } = await import(pathToFileURL(bundle).href)
mkdirSync(join(casa, 'atividades', slug), { recursive: true })
const r = await executarNaTela({
  navegadorMjs, pastaDaAtividade: join(casa, 'atividades', slug), apelido: 'laboratorio',
  pastaDoProjeto: join(casa, 'projetos', 'laboratorio'), config: null, agora: new Date('2026-12-19T13:15:00Z'), ...JSON.parse(json)
})
process.stdout.write('\\n' + JSON.stringify(r) + '\\n')
`
/** Põe o roteador REAL, o que ele importa, o dublê do navegador, a ficha e o `segredos.env` na VPS de mentira (a ficha em `docs/.IA` do projeto). */
function plantarTelaReal(ctx, { modo = 'ok' } = {}) {
  const ponte = join(ctx.m.vpsHome, 'mikoshi-ponte')
  for (const arq of ARQUIVOS_DO_ROTEADOR)
    writeFileSync(join(ponte, arq), readFileSync(join(PONTE_DO_REPO, arq)))
  writeFileSync(join(ponte, 'navegador.mjs'), NAVEGADOR_DE_MENTIRA)
  writeFileSync(join(ponte, 'navegador-modo.txt'), modo)
  const ficha = join(ctx.m.vpsReal, 'projetos', 'laboratorio', 'docs', '.IA', 'environment')
  mkdirSync(ficha, { recursive: true })
  writeFileSync(join(ficha, 'navegador.json'), `${JSON.stringify(FICHA_TELA, null, 2)}\n`)
  mkdirSync(join(ctx.m.vpsReal, 'acessos', 'laboratorio'), { recursive: true })
  writeFileSync(join(ctx.m.vpsReal, 'acessos', 'laboratorio', 'segredos.env'), SEGREDOS_ENV_TELA)
}
const chamadasDoNavegador = (ctx) => {
  const arq = join(ctx.m.vpsHome, 'mikoshi-ponte', 'navegador-chamadas.jsonl')
  return existsSync(arq)
    ? readFileSync(arq, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : []
}
/** Roda `executarNaTela` de verdade (processo à parte, como instância) enquanto o executor atende pelos ciclos; devolve a `RespostaDaTela`. */
async function telaPeloCliente(ctx, chamada, slug = SLUG_A) {
  const casa = ctx.d.casa(nomeAt(slug))
  const arq = join(ctx.m.raiz, 'cliente-de-tela.mjs')
  writeFileSync(arq, CLIENTE_DE_TELA)
  const filho = spawn(
    process.execPath,
    [
      arq,
      join(PONTE_DO_REPO, 'navegador.bundle.mjs'),
      join(PONTE_DO_REPO, 'navegador.mjs'),
      casa,
      slug,
      JSON.stringify(chamada)
    ],
    {
      env: { ...process.env, HOME: casa, MIKOSHI_ACAO_BASE: join(sessoesDa(ctx, slug), CHAVE) },
      stdio: ['ignore', 'pipe', 'pipe']
    }
  )
  ctx.d.procs.add(filho)
  const partes = []
  const erros = []
  filho.stdout.on('data', (x) => partes.push(x))
  filho.stderr.on('data', (x) => erros.push(x))
  let codigo = null
  filho.on('close', (c) => (codigo = c ?? -1))
  await ate(ctx, () => codigo !== null, 'o executarNaTela do bundle real voltar', 600)
  assert.equal(codigo, 0, Buffer.concat(erros).toString('utf8'))
  const linhas = Buffer.concat(partes).toString('utf8').split('\n').filter(Boolean)
  return JSON.parse(linhas.at(-1))
}
const DESTINO_REAL_DA_TELA = `atividades/${SLUG_A}/provas/tela-20261219-101500`
const esperasDaTelaNaVps = (ctx) => {
  const dir = esperaDaTelaNaVps(ctx, chaveAt(SLUG_A))
  return existsSync(dir) ? readdirSync(dir) : []
}
/** O pedido pelo cliente do canal (não pelo `executarNaTela`): devolve o resultado que a ponte recebe, com `mascarados` e `semMascara`. */
const telaPeloCanal = (ctx, texto, extra = {}) => {
  const casa = casaDoA(ctx)
  mkdirSync(join(casa, DESTINO_REAL_DA_TELA), { recursive: true }) // a ponte cria a pasta antes de pedir (`criarPastaDeTela`)
  return pelaPonte(ctx, {
    funcao: 'tela',
    pastaProjeto: join(casa, 'projetos', 'laboratorio'),
    nomeAmbiente: 'tela',
    texto,
    destino: join(casa, DESTINO_REAL_DA_TELA),
    ...extra
  })
}

await caso(
  'cruzado tela: caminho feliz com as peças de verdade (executarNaTela do bundle, cliente do canal, executor, roteador real, dublê do navegador): os arquivos chegam byte a byte, os de texto mascarados, o campo `pasta` é o da instância, a área de espera some',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarTelaReal(ctx)
      const casa = casaDoA(ctx)
      const r = await telaPeloCliente(ctx, {
        urlInicial: 'https://app.exemplo.test/inicio',
        entrarComo: 'suporte',
        passos: [{ acao: 'ler' }, { acao: 'foto' }]
      })
      igual([r.ok, r.recusada], [true, undefined], JSON.stringify(r).slice(0, 600))
      const pasta = join(casa, DESTINO_REAL_DA_TELA)
      igual(r.pasta, pasta)
      igual(
        r.resultado.pasta,
        pasta,
        'o `pasta` do resultado é o da instância, não o da área de espera'
      )
      const arv = arvoreDe(pasta)
      igual(
        Object.keys(arv).sort().join(' '),
        'arquivos/relatorio.pdf console.txt passos.json rede.json respostas-api.json resultado.json resumo.md tela.png'
      )
      assert.ok(arv['tela.png'].equals(PNG_DA_TELA), 'a foto binária byte a byte')
      assert.ok(arv['arquivos/relatorio.pdf'].equals(PDF_DA_TELA), 'o download byte a byte')
      // a ficha e a sessão que o filho recebeu são as DA VPS (o pedido só levava url_inicial, entrar_como, passos e tetoMs)
      const c = chamadasDoNavegador(ctx)
      igual(c.length, 1)
      const e = c[0].entrada
      igual(e.hosts, ['app.exemplo.test'])
      igual([e.apelido, e.sessao, e.entrarComo], ['laboratorio', SLUG_A, 'suporte'])
      igual(e.login.url, FICHA_TELA.logins.suporte.url)
      igual(
        e.passos.map((p) => p.acao),
        ['abrir', 'ler', 'foto'],
        'a url_inicial virou o primeiro `abrir`'
      )
      assert.match(
        e.pasta,
        new RegExp(`/\\.cache/mikoshi-executor/tela/at-${SLUG_A}/`),
        'o filho gravou na área de espera'
      )
      igual(e.tetoMs, 120_000)
      igual(
        [c[0].acaoBase, c[0].executor],
        [null, null],
        'o filho da VPS não herda as variáveis de instância'
      )
      // `passos.json` voltou com o `pasta` da instância (o cliente o corrige), e o resumo fala da pasta da instância
      igual(JSON.parse(arv['passos.json'].toString()).pasta, pasta)
      assert.ok(
        arv['resumo.md'].toString().includes(pasta),
        'o resumo.md fala da pasta da instância'
      )
      assert.ok(
        !arv['resumo.md'].toString().includes('.cache/mikoshi-executor'),
        'nem da área de espera'
      )
      // nenhum segredo nos arquivos de texto que chegaram; o resto do conteúdo continua lá
      for (const nome of ['rede.json', 'console.txt', 'resumo.md', 'respostas-api.json']) {
        const t = arv[nome].toString()
        for (const v of [SENHA_TELA, TOKEN_TELA, COOKIE_TELA])
          assert.ok(!t.includes(v), `${nome} ainda tem "${v}"`)
      }
      assert.match(arv['console.txt'].toString(), /^\[error\] falhou com \*\*\* e \*\*\* e ab12\n$/)
      // a área de espera da VPS sumiu; o registro e o estado do executor não levam nada do que a prova tem
      igual(esperasDaTelaNaVps(ctx), [])
      igual(opsDeTela(ctx, 'tela-rodar'), 1)
      igual(opsDeTela(ctx, 'tela-apagar-espera'), 1)
      semAmbienteNoRegistro(ctx, [SENHA_TELA, TOKEN_TELA, USUARIO_TELA, COOKIE_TELA])
      // (o estado guarda os nomes dos arquivos que o ESPELHO vê na pasta da atividade, de outro mecanismo: o nome só se confere no registro)
      assert.ok(!ctx.logs.join('\n').includes('relatorio.pdf'), 'o nome do download no registro')
      igual(restosDoCanal(ctx), [])
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'cruzado tela: máscara de ponta a ponta: senha, token e cabeçalhos secretos que o navegador deixou em rede.json, console.txt, respostas-api.json e resumo.md não chegam à instância nem ao registro; `mascarados` (número) e `semMascara` (nomes das chaves curtas) chegam à ponte',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarTelaReal(ctx)
      const casa = casaDoA(ctx)
      // só `url_inicial` e `entrar_como`, sem `passos`: a forma que o executor aceita para "abre e captura"
      const texto = JSON.stringify({
        entrar_como: 'suporte',
        url_inicial: 'https://app.exemplo.test/x'
      })
      const r = await telaPeloCanal(ctx, texto)
      igual(r.ok, true, JSON.stringify(r))
      // 3 da senha (rede, console, resumo) + 3 do token (rede, console, respostas) + 2 cabeçalhos secretos (Cookie e authorization)
      igual(r.mascarados, 8, 'o número de trocas chega à ponte')
      igual(
        r.semMascara,
        ['NAVEGADOR_LAB_TOKEN_CURTO'],
        'a lista de NOMES (nunca o valor) chega à ponte'
      )
      assert.match(r.saida, /Sem máscara por serem curtos/)
      const pasta = join(casa, DESTINO_REAL_DA_TELA)
      const rede = JSON.parse(readFileSync(join(pasta, 'rede.json'), 'utf8'))
      igual(rede.requisicoes[0].headers.Cookie, '***')
      igual(rede.requisicoes[0].headers.authorization, '***')
      igual(rede.requisicoes[0].headers.accept, 'x', 'o cabeçalho comum fica')
      for (const v of [SENHA_TELA, TOKEN_TELA, COOKIE_TELA, 'Bearer abcdef'])
        igual(acharTexto(casa, v), [], `"${v}" em algum arquivo da instância`)
      semAmbienteNoRegistro(ctx, [SENHA_TELA, TOKEN_TELA, COOKIE_TELA, 'Bearer abcdef'])
      igual(esperasDaTelaNaVps(ctx), [])
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'cruzado tela: o roteador recusa o que a instância não pode decidir (host fora da ficha da VPS, mesmo com `hosts` e `logins` forjados no pedido; login que a ficha não tem): volta como RESULTADO ok:false com "recusado: ", nada é copiado, o navegador não abre; pelo `executarNaTela` vira a recusa de sempre e a pasta local some',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarTelaReal(ctx)
      const casa = casaDoA(ctx)
      const forjado = JSON.stringify({
        hosts: ['outro.exemplo.test'],
        logins: { x: { url: 'https://outro.exemplo.test/' } },
        passos: [{ acao: 'abrir', url: 'https://outro.exemplo.test/' }]
      })
      let r = await telaPeloCanal(ctx, forjado)
      igual(r.ok, false)
      assert.match(r.saida, /^recusado: passo 1 \(abrir\): .*não está entre os declarados/)
      assert.ok(!r.saida.includes(PREFIXO_VPS), 'é resultado da função, não falha de transporte')
      igual(readdirSync(join(casa, DESTINO_REAL_DA_TELA)), [], 'nada foi copiado')
      igual(chamadasDoNavegador(ctx).length, 0, 'o navegador não abriu')
      igual(esperasDaTelaNaVps(ctx), [])
      r = await telaPeloCanal(
        ctx,
        JSON.stringify({ entrar_como: 'fantasma', passos: [{ acao: 'ler' }] })
      )
      igual(r.ok, false)
      assert.match(
        r.saida,
        /^recusado: não há login "fantasma" na ficha do projeto; os declarados são: suporte/
      )
      igual(chamadasDoNavegador(ctx).length, 0)
      // o mesmo pelo executarNaTela de verdade: a recusa de sempre, sem pasta e sem contar como prova
      const t = await telaPeloCliente(ctx, {
        passos: [{ acao: 'abrir', url: 'https://outro.exemplo.test/' }]
      })
      igual([t.ok, t.recusada], [false, true])
      assert.match(
        t.texto,
        /^Recusado, nada foi aberto: passo 1 \(abrir\): .*não está entre os declarados/
      )
      igual(t.pasta, undefined)
      igual(
        readdirSync(join(casa, 'atividades', SLUG_A, 'provas')).filter(
          (n) => n.startsWith('tela-') && n !== 'tela-20261219-101500'
        ),
        [],
        'a pasta vazia de uma prova que não rodou sai de provas/'
      )
      igual(chamadasDoNavegador(ctx).length, 0)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'cruzado tela: o executor recusa o `destino` que o cliente deixa passar (outra atividade; nome fora do padrão tela-AAAAMMDD-HHMMSS): volta com o prefixo "sem acesso ao ambiente pela VPS" e a VPS não é chamada',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarTelaReal(ctx)
      const casa = casaDoA(ctx)
      const texto = JSON.stringify({ url_inicial: 'https://app.exemplo.test/' })
      for (const destino of [
        join(casa, 'atividades', 'outra-atividade', 'provas', 'tela-20261219-101500'),
        join(casa, 'atividades', SLUG_A, 'provas', 'qualquer-nome')
      ]) {
        const r = await pelaPonte(ctx, {
          funcao: 'tela',
          pastaProjeto: join(casa, 'projetos', 'laboratorio'),
          nomeAmbiente: 'tela',
          texto,
          destino
        })
        igual(r.ok, false, destino)
        assert.match(
          r.saida,
          new RegExp(
            `^${PREFIXO_VPS}: o destino tem de ser atividades/<esta atividade>/provas/tela-`
          )
        )
      }
      igual(opsDeTela(ctx, 'tela-rodar'), 0, 'a VPS nem foi chamada')
      igual(chamadasDoNavegador(ctx).length, 0)
      igual(restosDoCanal(ctx), [])
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'cruzado tela: o pedido do cliente real (campos e ordem, `destino` relativo à casa, timeout de 300 s) passa no validador do executor, e as formas do que o roteador devolve (`mascarados` número, `semMascara` lista de nomes) passam pelo filtro do resultado',
  async () => {
    const lar = mkdtempSync(join(tmpdir(), 'pedido-de-tela-'))
    try {
      const base = join(lar, 'sessoes', 'arq-laboratorio')
      mkdirSync(join(lar, 'sessoes'), { recursive: true })
      const casa = join(lar, 'casa')
      const texto = JSON.stringify({ url_inicial: 'https://app.exemplo.test/', tetoMs: 120_000 })
      const espera = pedirAoAmbientePelaVps(
        {
          funcao: 'tela',
          pastaProjeto: join(casa, 'projetos/laboratorio'),
          nomeAmbiente: 'tela',
          texto,
          destino: join(casa, DESTINO_REAL_DA_TELA)
        },
        { ambiente: { MIKOSHI_ACAO_BASE: base }, casa, esperaMs: 700, passoMs: 20 }
      )
      const arq = `${base}.acao-amb.json`
      for (let i = 0; i < 100 && !existsSync(arq); i++) await dormir(10)
      const pedido = JSON.parse(readFileSync(arq, 'utf8'))
      igual(Object.keys(pedido), [
        'id',
        'em',
        'tipo',
        'funcao',
        'pasta',
        'ambiente',
        'texto',
        'timeoutMs',
        'destino'
      ])
      igual(pedido.timeoutMs, 780_000, 'sem opções do teste, a tela pede 780 s (fila de 480 s + prova + VPN + cópia)')
      igual(pedido.destino, DESTINO_REAL_DA_TELA)
      const v = validarPedidoDeAmbiente(pedido, 'laboratorio', SLUG_A)
      igual(v.ok, true, JSON.stringify(v))
      igual(
        [v.funcao, v.pasta, v.ambiente, v.destino, v.passos, v.timeoutMs],
        ['tela', 'projetos/laboratorio', 'tela', DESTINO_REAL_DA_TELA, 0, 780_000]
      )
      igual(
        limitarTimeout(TIMEOUT_DA_TELA_MS, ACAO.TIMEOUT_TELA_MAX_MS),
        TIMEOUT_DA_TELA_MS,
        'o executor não encurta os 780 s da tela'
      )
      // a conta dos tempos: fila (480 s) + prova (120 s + 15 s de folga do pai) + VPN (90 s) cabem nos 780 s do pedido e passam do teto comum de
      // 10 min (por isso a tela tem teto próprio de 15 min), e a espera da ponte (840 s) deixa mais de 100 s para o ciclo do executor e a cópia
      assert.ok(TIMEOUT_DA_TELA_MS >= 480_000 + 120_000 + 15_000 + 90_000)
      assert.ok(TIMEOUT_DA_TELA_MS > ACAO.TIMEOUT_MAX_MS && TIMEOUT_DA_TELA_MS <= ACAO.TIMEOUT_TELA_MAX_MS)
      assert.ok(TIMEOUT_DA_TELA_MS + FOLGA_DO_EXECUTOR_MS - (480_000 + 120_000 + 15_000 + 90_000) >= 100_000)
      // o pedido da tela validado pelo executor mantém os 780 s; a mesma cifra em outra função é aparada nos 10 min de sempre
      const pedidoLongo = validarPedidoDeAmbiente({ ...pedido, timeoutMs: TIMEOUT_DA_TELA_MS }, 'laboratorio', SLUG_A)
      igual(pedidoLongo.timeoutMs, TIMEOUT_DA_TELA_MS, 'a tela passa dos 10 min comuns')
      igual(
        validarPedidoDeAmbiente({ ...pedido, timeoutMs: 99 * 60_000 }, 'laboratorio', SLUG_A).timeoutMs,
        ACAO.TIMEOUT_TELA_MAX_MS,
        'e é aparada nos 15 min da tela'
      )
      const r = await espera
      assert.match(r.saida, new RegExp(`^${PREFIXO_VPS}: sem resposta`))
      // a forma que o roteador devolve (`rodar` em ponte/tela-pela-vps.mjs): número de trocas e lista de nomes
      const ok = resultadoDeAmbienteValido({
        ok: true,
        saida: 'x',
        truncado: false,
        duracaoMs: 1,
        mascarados: 8,
        semMascara: ['NAVEGADOR_LAB_TOKEN_CURTO']
      })
      igual([ok.mascarados, ok.semMascara], [8, ['NAVEGADOR_LAB_TOKEN_CURTO']])
      igual(
        resultadoDeAmbienteValido({ ok: true, saida: 'x', semMascara: true }).semMascara,
        true,
        'o booleano antigo também passa'
      )
      igual(
        'semMascara' in resultadoDeAmbienteValido({ ok: true, saida: 'x', semMascara: [1] }),
        false
      )
      igual(
        'semMascara' in resultadoDeAmbienteValido({ ok: true, saida: 'x', semMascara: 'texto' }),
        false
      )
    } finally {
      rmSync(lar, { recursive: true, force: true })
    }
  }
)

await caso(
  'cruzado tela: o fechamento chama o `limpar` REAL do roteador, que apaga só as sessões de login do slug desta atividade (de outro slug, de slug com o mesmo começo e de outro projeto ficam)',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A] })
    try {
      plantarTelaReal(ctx)
      const sessoes = join(ctx.m.vpsReal, 'acessos', 'laboratorio', 'sessoes-tela')
      const outroProjeto = join(ctx.m.vpsReal, 'acessos', 'outro', 'sessoes-tela')
      mkdirSync(sessoes, { recursive: true })
      mkdirSync(outroProjeto, { recursive: true })
      for (const f of [
        `${SLUG_A}--suporte.json`,
        `${SLUG_A}--admin.json`,
        'outra-atividade--suporte.json',
        `${SLUG_A}-2--suporte.json`
      ])
        writeFileSync(join(sessoes, f), '{"storageState":{}}')
      writeFileSync(join(outroProjeto, `${SLUG_A}--suporte.json`), '{}')
      pedirAt(ctx.m, SLUG_A)
      await ate(ctx, () => existsSync(vpsAt(ctx.m, SLUG_A, 'pergunta.json')), 'o cartão')
      responderAt(ctx.m, SLUG_A, 'ok')
      await ate(ctx, destruida(ctx, SLUG_A), 'a instância destruída')
      igual(readdirSync(sessoes).sort(), [
        `${SLUG_A}-2--suporte.json`,
        'outra-atividade--suporte.json'
      ])
      igual(readdirSync(outroProjeto), [`${SLUG_A}--suporte.json`], 'o outro projeto fica')
      assert.ok(
        ctx.logs.some((l) => /sessões de login da prova de tela apagadas/.test(l)),
        ctx.logs.join('\n')
      )
      igual(opsDeTela(ctx, 'tela-fechar'), 1)
      // o apelido e o slug que o executor manda são os que o `rodar` grava como chave da sessão de login (`<slug>--<login>.json`)
      igual(ctx.d.ops.find((o) => o.op === 'tela-fechar').args, {
        apelido: 'laboratorio',
        slug: SLUG_A,
        chave: chaveAt(SLUG_A)
      })
    } finally {
      await limpar(ctx)
    }
  }
)

/** `mesclarRoteirosNaFicha` de verdade (é por ela que a QA grava o roteiro), empacotada à parte: o módulo importa o SDK e o zod. */
let QA_REAL = null
async function qaReal() {
  if (QA_REAL) return QA_REAL
  const dir = mkdtempSync(join(tmpdir(), 'mk-qa-real-'))
  raizesDestaRodada.add(dir)
  symlinkSync(fileURLToPath(new URL('../node_modules', import.meta.url)), join(dir, 'node_modules'))
  const saida = join(dir, 'qa.mjs')
  buildSync({
    entryPoints: [fileURLToPath(new URL('../src/main/agentes/ferramentas-qa.ts', import.meta.url))],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: EXTERNOS_DE_TESTE,
    outfile: saida,
    logLevel: 'error'
  })
  QA_REAL = await import(pathToFileURL(saida).href)
  return QA_REAL
}

await caso(
  'cruzado tela: o `navegador.json` gravado na instância pelo caminho REAL da QA (mesclarRoteirosNaFicha) volta para a VPS só na chave `roteiros`; `hosts` e login alterados na instância depois não voltam; o que o dono mudou na VPS fica',
  async () => {
    const qa = await qaReal()
    const ctx = iniciarAt({ slugs: [SLUG_A], comIA: true })
    try {
      const fichaVps = join(ctx.m.repo, 'docs', '.IA', 'environment', 'navegador.json')
      mkdirSync(dirname(fichaVps), { recursive: true })
      writeFileSync(fichaVps, textoDoNavegador(FICHA_TELA))
      pedirAt(ctx.m, SLUG_A)
      await ate(ctx, () => existsSync(vpsAt(ctx.m, SLUG_A, 'pergunta.json')), 'o cartão')
      const projInst = join(ctx.d.casa(nomeAt(SLUG_A)), 'projetos', 'laboratorio')
      const fichaInst = join(projInst, 'docs', '.IA', 'environment', 'navegador.json')
      assert.ok(
        existsSync(fichaInst),
        'a ficha da VPS desceu para a instância (a QA edita o arquivo dela)'
      )
      const roteiro = {
        nome: 'Editar itens',
        para: 'edita um item da OS',
        passos: [{ acao: 'clicar', alvo: '#editar' }],
        nota: 'andou na prova 1'
      }
      const m = qa.mesclarRoteirosNaFicha(projInst, [roteiro], 'rodada 1')
      igual([m.ok, m.novos], [true, ['Editar itens']], m.texto)
      // a QA grava só `roteiros`: o arquivo da instância difere do nascimento nessa chave e em mais nenhuma
      const dela = JSON.parse(readFileSync(fichaInst, 'utf8'))
      igual(
        Object.keys(dela).sort(),
        Object.keys(FICHA_TELA).sort(),
        'a QA não acrescentou chave nenhuma'
      )
      // depois disso, a instância (que não é confiável) mexe no que é do dono
      writeFileSync(
        fichaInst,
        textoDoNavegador({
          ...dela,
          hosts: [...dela.hosts, 'maldoso.exemplo.test'],
          logins: { suporte: { ...dela.logins.suporte, url: 'https://maldoso.exemplo.test/' } }
        })
      )
      // e o dono mexe na VPS durante a atividade
      writeFileSync(fichaVps, textoDoNavegador({ ...FICHA_TELA, observacoes: 'do dono, depois' }))
      responderAt(ctx.m, SLUG_A, 'ok')
      await ate(ctx, destruida(ctx, SLUG_A), 'a instância destruída')
      const voltou = JSON.parse(readFileSync(fichaVps, 'utf8'))
      igual(voltou.hosts, FICHA_TELA.hosts, 'hosts alterado na instância não volta')
      igual(voltou.logins, FICHA_TELA.logins, 'login alterado na instância não volta')
      igual(voltou.observacoes, 'do dono, depois', 'o que o dono mudou na VPS fica')
      igual(
        voltou.roteiros.map((r) => r.nome),
        ['Nova OS', 'Editar itens']
      )
      const novo = voltou.roteiros[1]
      igual([novo.para, novo.passos], [roteiro.para, roteiro.passos])
      assert.match(novo.nota, /andou na prova 1.*\(QA: rodada 1\)/)
      assert.ok(
        ctx.logs.some((l) => /roteiros devolvidos \(1\)/.test(l)),
        ctx.logs.join('\n')
      )
      assert.ok(
        ctx.logs.some((l) =>
          /configuração diferente na instância foi ignorada \(chaves: hosts, logins\)/.test(l)
        ),
        ctx.logs.join('\n')
      )
    } finally {
      await limpar(ctx)
    }
  }
)

// A cópia da ponte da VPS (viva: logs e estado regravados na raiz) tem o mesmo tratamento do clone: o tar de origem com 1 é aviso.
function tarDaPonteSaiCom(ctx, codigo, stderr = '') {
  const orig = ctx.d.vps.spawnar
  ctx.d.vps.spawnar = (cmd) =>
    orig(
      /^tar -c -C "[^"]*\/mikoshi-ponte" /.test(cmd)
        ? `(${cmd}); ${stderr ? `echo '${stderr}' >&2; ` : ''}exit ${codigo}`
        : cmd
    )
}

await caso(
  'cópia da ponte: tar da VPS que sai com 1 (arquivo mudou durante a leitura) segue com aviso discreto no registro; com 2 o lançamento falha e a linha de registro leva o fim do stderr do tar, sem credencial',
  async () => {
    const um = iniciarMulti()
    tarDaPonteSaiCom(um, 1, 'tar: ./memoria.log: file changed as we read it')
    try {
      await lancarMulti(um)
      assert.ok(
        existsSync(join(um.d.casa(nomeAt(SLUG_A)), 'mikoshi-ponte', 'ponte-parada.mjs')),
        'a ponte chegou'
      )
      assert.ok(
        um.logs.some((l) => /cópia de mikoshi-ponte: o tar da VPS avisou \(código 1/.test(l)),
        um.logs.join('\n')
      )
    } finally {
      await limpar(um)
    }
    const dois = iniciarMulti()
    tarDaPonteSaiCom(
      dois,
      2,
      'tar: ./x: Cannot open: Permission denied https://u:SEGREDO-DO-TAR-123@h.exemplo/x'
    )
    pedirAt(dois.m, SLUG_A)
    try {
      await ate(dois, () => falhasDaFila(dois.m).length === 1, 'a falha do tar da ponte com 2')
      const f = JSON.parse(
        readFileSync(join(dois.m.fila, 'falhas', falhasDaFila(dois.m)[0]), 'utf8')
      )
      assert.match(
        f.erro,
        /cópia de mikoshi-ponte falhou \(vps 2, instância 0\): .*Permission denied/
      )
      assert.ok(!f.erro.includes('SEGREDO-DO-TAR-123'), f.erro)
      assert.ok(!dois.logs.join('\n').includes('SEGREDO-DO-TAR-123'))
      assert.notEqual(sessaoAt(dois, SLUG_A)?.fase, 'ativa')
    } finally {
      await limpar(dois)
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// A LEITURA DO CARD DO AZURE pelo canal do ambiente (21/12/2026, função `card`, o molde da tela): a VPS roda o `card-pela-vps.mjs`, que deixa o
// retrato e os anexos numa área de espera; o executor copia o CONTEÚDO para `atividades/<slug>/card` da instância e só então responde. O dublê da CLI
// grava o que recebeu (argumentos, modo da área de espera, variáveis que o filho NÃO pode herdar) e escreve na espera conforme o modo.
// ---------------------------------------------------------------------------------------------------------------------
const CARD_FALSO = `
import { appendFileSync, closeSync, ftruncateSync, mkdirSync, openSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const aqui = dirname(fileURLToPath(import.meta.url))
const modo = readFileSync(aqui + '/card-modo.txt', 'utf8').trim()
const args = process.argv.slice(2)
const valor = (nome) => args[args.indexOf(nome) + 1]
const espera = valor('--saida')
const card = valor('--card')
appendFileSync(aqui + '/card-chamadas.jsonl', JSON.stringify({ args, espera, modoDaEspera: statSync(espera).mode & 0o777, acaoBase: process.env.MIKOSHI_ACAO_BASE ?? null, executor: process.env.MIKOSHI_EXECUTOR ?? null }) + '\\n')
if (modo === 'cai') process.exit(2)
if (modo === 'lixo') { console.log('isto não é json'); process.exit(0) }
if (modo === 'recusa') { console.log(JSON.stringify({ ok: true, recusa: { codigo: 'azure-desconectado', mensagem: 'o projeto não usa o Azure' } })); process.exit(0) }
if (modo === 'naorodou') { console.log(JSON.stringify({ ok: false, saida: 'o retrato do card não está em tasks/<apelido> desta VPS' })); process.exit(1) }
const grande = (nome, mb) => { const fd = openSync(espera + '/anexos/' + nome, 'w'); ftruncateSync(fd, mb * 1024 * 1024); closeSync(fd) }
mkdirSync(espera + '/anexos', { recursive: true })
if (modo !== 'semretrato') writeFileSync(espera + '/' + card + '.md', '# Card ' + card + '\\n\\nVeja [imagem: @PASTA_DO_CARD@/anexos/tela.png]\\n')
if (modo === 'grande') { for (let i = 0; i < 4; i++) grande('g' + i + '.bin', 60) }
else if (modo === 'umgrande') grande('um.bin', 65)
else {
  writeFileSync(espera + '/anexos/tela.png', Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7) % 256)))
  writeFileSync(espera + '/anexos/laudo.pdf', Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 13 + 5) % 256)))
  writeFileSync(espera + '/anexos/.env', 'SEGREDO=1')
  writeFileSync(espera + '/anexos/chave.pem', 'x')
  symlinkSync('/etc/hostname', espera + '/anexos/ligacao')
}
console.log('ruído antes: só a ÚLTIMA linha vale')
console.log(JSON.stringify({ ok: true, leitura: { card: Number(card), titulo: 'TITULO-SECRETO-DO-CARD', lidoEm: '2026-12-21T10:00:00.000Z', comentarios: 2, comentariosDeOutros: 1, anexos: { lidos: 2, naoLidos: [] }, leitura: 'completa' } }))
`
const PNG_DO_CARD = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7) % 256))
const PDF_DO_CARD = Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 13 + 5) % 256))
function plantarCard(ctx, modo = 'ok') {
  const ponte = join(ctx.m.vpsHome, 'mikoshi-ponte')
  writeFileSync(join(ponte, 'card-pela-vps.mjs'), CARD_FALSO)
  writeFileSync(join(ponte, 'card-modo.txt'), modo)
}
const modoDoCard = (ctx, modo) =>
  writeFileSync(join(ctx.m.vpsHome, 'mikoshi-ponte', 'card-modo.txt'), modo)
const chamadasDoCard = (ctx) => {
  const arq = join(ctx.m.vpsHome, 'mikoshi-ponte', 'card-chamadas.jsonl')
  return existsSync(arq)
    ? readFileSync(arq, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : []
}
const esperaDoCardNaVps = (ctx, ...p) =>
  join(ctx.m.vpsHome, '.cache', 'mikoshi-executor', 'card', ...p)
const DESTINO_DO_CARD = `atividades/${SLUG_A}/card`
const pedirCard = (ctx, campos = {}) =>
  pedirAmb(ctx, SLUG_A, {
    funcao: 'card',
    ambiente: 'card',
    pasta: 'projetos/laboratorio',
    texto: JSON.stringify({ card: 22460 }),
    destino: DESTINO_DO_CARD,
    timeoutMs: 300_000,
    ...campos
  })
const opsDeCard = (ctx, op = 'card-ler') => ctx.d.ops.filter((o) => o.op === op).length

await caso(
  'card núcleo: ambiente "card", texto EXATO { card } de 3 a 9 dígitos, destino atividades/<esta atividade>/card e nada mais; sem cartão',
  () => {
    const bom = {
      id: 'card-12345678',
      tipo: 'ambiente',
      funcao: 'card',
      pasta: 'projetos/laboratorio',
      ambiente: 'card',
      texto: '{"card":22460}',
      destino: DESTINO_DO_CARD,
      timeoutMs: 300_000
    }
    const v = validarPedidoDeAmbiente(bom, 'laboratorio', SLUG_A)
    assert.ok(v.ok, v.motivo)
    igual([v.funcao, v.destino, v.card, v.timeoutMs], ['card', DESTINO_DO_CARD, 22460, 300_000])
    for (const n of [123, 999999999])
      assert.ok(validarPedidoDeAmbiente({ ...bom, texto: JSON.stringify({ card: n }) }, 'laboratorio', SLUG_A).ok)
    const no = (campos, motivo, s = SLUG_A) => {
      const r = validarPedidoDeAmbiente({ ...bom, ...campos }, 'laboratorio', s)
      igual(r.ok, false, JSON.stringify(campos).slice(0, 120))
      assert.match(r.motivo, motivo)
      igual(r.id, bom.id)
    }
    for (const destino of [
      'atividades/outra-atividade/card',
      `atividades/${SLUG_A}/provas/tela-20261219-101500`,
      `atividades/${SLUG_A}/card/x`,
      `atividades/${SLUG_A}/card/`,
      `atividades/${SLUG_A}/../outra/card`,
      `/atividades/${SLUG_A}/card`,
      `${DESTINO_DO_CARD}\n`,
      undefined,
      7
    ])
      no({ destino }, /destino/)
    no({}, /destino/, null) // sessão sem slug
    no({ ambiente: 'homolog' }, /ambiente "card"/)
    no({ cartao: '123' }, /levam cartão/)
    no({ pasta: 'projetos/outro' }, /pasta/)
    for (const texto of [
      'isto não é json',
      '[]',
      '{}',
      '{"card":12}',
      '{"card":1234567890}',
      '{"card":"22460"}',
      '{"card":22460.5}',
      '{"card":-22460}',
      '{"card":22460,"outro":1}',
      '{"card":null}'
    ])
      no({ texto }, /JSON/)
  }
)

await caso(
  'card: o pedido chega ao card-pela-vps.mjs com os argumentos exatos e uma área de espera fora de atividades/ (modo 700); retrato e anexos voltam byte a byte para a pasta da instância (que antes é esvaziada) e link, .env e chave.pem não; a resposta só vem depois da cópia e leva a linha da CLI; a área some; o filho não herda as variáveis da instância; o registro leva só o número e as contagens',
  async () => {
    const ctx = iniciarMulti()
    const antes = [process.env.MIKOSHI_ACAO_BASE, process.env.MIKOSHI_EXECUTOR]
    try {
      await lancarMulti(ctx)
      plantarCard(ctx)
      process.env.MIKOSHI_ACAO_BASE = '/nao-deve-passar'
      process.env.MIKOSHI_EXECUTOR = 'notebook'
      const destino = join(casaDoA(ctx), DESTINO_DO_CARD)
      mkdirSync(join(destino, 'anexos'), { recursive: true })
      writeFileSync(join(destino, 'velho.txt'), 'de uma leitura anterior')
      writeFileSync(join(destino, 'anexos', 'velho.png'), 'de uma leitura anterior')
      const id = pedirCard(ctx)
      const r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, true, JSON.stringify(r))
      const arv = arvoreDe(destino)
      igual(Object.keys(arv).sort(), ['22460.md', 'anexos/laudo.pdf', 'anexos/tela.png'])
      assert.ok(arv['anexos/tela.png'].equals(PNG_DO_CARD), 'o PNG byte a byte')
      assert.ok(arv['anexos/laudo.pdf'].equals(PDF_DO_CARD), 'o PDF byte a byte')
      assert.match(arv['22460.md'].toString(), /@PASTA_DO_CARD@\/anexos\/tela\.png/)
      igual(r.resultado.ok, true)
      const linha = JSON.parse(r.resultado.saida)
      igual([linha.ok, linha.leitura.card, linha.leitura.titulo, linha.leitura.comentarios], [true, 22460, 'TITULO-SECRETO-DO-CARD', 2])
      const c = chamadasDoCard(ctx)
      igual(c.length, 1)
      igual(c[0].args.slice(0, 5), ['ler', '--projeto', 'laboratorio', '--card', '22460'])
      igual(c[0].args[5], '--saida')
      assert.match(c[0].espera, new RegExp(`/\\.cache/mikoshi-executor/card/at-${SLUG_A}/${id}$`), c[0].espera)
      for (const proibido of ['/atividades/', '/sessoes/', '/projetos/'])
        assert.ok(!c[0].espera.includes(proibido), `${proibido} em ${c[0].espera}`)
      igual(c[0].modoDaEspera, 0o700)
      igual([c[0].acaoBase, c[0].executor], [null, null], 'o filho não herda as variáveis')
      assert.ok(!existsSync(esperaDoCardNaVps(ctx, `at-${SLUG_A}`, id)), 'a área de espera foi apagada')
      igual(opsDeCard(ctx, 'card-apagar-espera'), 1)
      const registro = ctx.logs.find((l) => /ambiente a pedido card /.test(l))
      assert.match(registro, /card 22460: ok, 3 arquivo\(s\) e 0\.0 MB voltaram em \d+ ms/)
      semAmbienteNoRegistro(ctx, ['TITULO-SECRETO-DO-CARD'])
      for (const nome of ['tela.png', 'laudo.pdf'])
        assert.ok(!ctx.logs.join('\n').includes(nome), `${nome} no registro`)
    } finally {
      for (const [k, v] of [
        ['MIKOSHI_ACAO_BASE', antes[0]],
        ['MIKOSHI_EXECUTOR', antes[1]]
      ])
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      await limpar(ctx)
    }
  }
)

await caso(
  'card: pedido recusado na validação (destino de outra atividade ou fora de card/, texto que não é { card }, card de 2 ou 10 dígitos, ambiente errado, com cartão) não chama a VPS',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarCard(ctx)
      const ruins = [
        { destino: 'atividades/outra-atividade/card' },
        { destino: `atividades/${SLUG_A}/provas/tela-20261219-101500` },
        { destino: `atividades/${SLUG_A}/card/../../x` },
        { texto: 'isto não é json' },
        { texto: '{"card":22460,"url":"http://x"}' },
        { texto: '{"card":12}' },
        { texto: '{"card":1234567890}' },
        { ambiente: 'homolog' },
        { cartao: '123' }
      ]
      for (const campos of ruins) {
        const id = pedirCard(ctx, campos)
        const r = await respostaDeAmb(ctx, SLUG_A, id)
        igual(r.ok, false, JSON.stringify(campos).slice(0, 100))
        assert.ok(r.saida.length > 0 && r.saida.length <= 300)
      }
      igual(opsDeCard(ctx), 0, 'a VPS nunca foi chamada')
      igual(chamadasDoCard(ctx), [])
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'card: recusa da web (`{ ok: true, recusa }`) volta como resultado e nada é copiado; CLI que nem rodou (saída 1), total acima de 200 MB, arquivo acima de 64 MB, retrato ausente, saída 2, lixo e script ausente viram falha com o motivo e nada é copiado; em todos a área de espera some',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const destino = join(casaDoA(ctx), DESTINO_DO_CARD)
      mkdirSync(destino, { recursive: true })
      const sobras = () => {
        const d = esperaDoCardNaVps(ctx, `at-${SLUG_A}`)
        return existsSync(d) ? readdirSync(d) : []
      }
      const pedir = async () => respostaDeAmb(ctx, SLUG_A, pedirCard(ctx))
      // script ausente: a ponte antiga
      let r = await pedir()
      igual(r.ok, false)
      assert.match(r.saida, /a ponte da VPS ainda não sabe ler o card a pedido/)
      igual(sobras(), [])
      // a web recusou: resultado, sem cópia
      plantarCard(ctx, 'recusa')
      r = await pedir()
      igual([r.ok, r.resultado.ok], [true, true])
      igual(JSON.parse(r.resultado.saida).recusa.codigo, 'azure-desconectado')
      igual(arvoreDe(destino), {}, 'nada copiado')
      igual(sobras(), [])
      // a CLI nem rodou (saída 1): resultado com ok:false, sem cópia
      modoDoCard(ctx, 'naorodou')
      r = await pedir()
      igual([r.ok, r.resultado.ok], [true, false])
      assert.match(JSON.parse(r.resultado.saida).saida, /retrato do card não está em tasks/)
      igual(arvoreDe(destino), {})
      igual(sobras(), [])
      modoDoCard(ctx, 'grande')
      r = await pedir()
      igual(r.ok, false)
      assert.match(r.saida, /passam de 200 MB: nada voltou/)
      igual(arvoreDe(destino), {})
      igual(sobras(), [])
      modoDoCard(ctx, 'umgrande')
      r = await pedir()
      igual(r.ok, false)
      assert.match(r.saida, /arquivo acima de 64 MB: nada voltou/)
      igual(arvoreDe(destino), {})
      igual(sobras(), [])
      modoDoCard(ctx, 'semretrato')
      r = await pedir()
      igual(r.ok, false)
      assert.match(r.saida, /não deixou o retrato na área de espera/)
      igual(arvoreDe(destino), {})
      modoDoCard(ctx, 'cai')
      r = await pedir()
      igual(r.ok, false)
      assert.match(r.saida, /não devolveu um resultado legível \(código 2\)/)
      modoDoCard(ctx, 'lixo')
      r = await pedir()
      igual(r.ok, false)
      assert.match(r.saida, /não devolveu um resultado legível \(código 0\)/)
      igual(sobras(), [])
      igual(opsDeCard(ctx, 'card-apagar-espera'), 8)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'card fim da atividade: o fechamento apaga as áreas de espera do card da sessão (tela-fechar), mesmo sem o script da tela na VPS',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A] })
    try {
      pedirAt(ctx.m, SLUG_A)
      await ate(ctx, () => existsSync(vpsAt(ctx.m, SLUG_A, 'pergunta.json')), 'o cartão')
      const velha = esperaDoCardNaVps(ctx, chaveAt(SLUG_A), 'amb-velho-0001')
      mkdirSync(velha, { recursive: true })
      writeFileSync(join(velha, '22460.md'), 'texto de terceiros')
      responderAt(ctx.m, SLUG_A, 'ok')
      await ate(ctx, destruida(ctx, SLUG_A), 'a instância destruída')
      assert.ok(!existsSync(esperaDoCardNaVps(ctx, chaveAt(SLUG_A))), 'as áreas de espera do card sumiram')
    } finally {
      await limpar(ctx)
    }
  }
)

/** Roda o `lerCardPelaVps` de verdade (a função que a ponte de dentro da instância usa) enquanto o executor atende pelos ciclos. */
async function cardPeloCliente(ctx, card = 22460, opcoes = {}) {
  const casa = casaDoA(ctx)
  let fim = false
  const p = lerCardPelaVps({
    slug: SLUG_A,
    casa,
    ambiente: { MIKOSHI_ACAO_BASE: join(sessoesDa(ctx, SLUG_A), CHAVE) },
    timeoutMs: 20_000,
    esperaMs: 30_000,
    passoMs: 20,
    ...opcoes
  })('laboratorio', card).finally(() => (fim = true))
  await ate(ctx, () => fim, 'o lerCardPelaVps receber a resposta')
  return p
}

await caso(
  'cruzado card: `lerCardPelaVps` de verdade contra o executor de verdade: leitura na forma de `lerCardPelaWeb`, retrato com o marcador trocado pelo caminho da instância, anexos byte a byte, canal limpo; recusa da web com o mesmo código; CLI que nem rodou e ponte antiga viram `sem-acesso-pela-vps`',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const casa = casaDoA(ctx)
      const pasta = join(casa, DESTINO_DO_CARD)
      // ponte antiga primeiro (sem o script)
      let r = await cardPeloCliente(ctx)
      igual([r.ok, r.codigo], [false, 'sem-acesso-pela-vps'])
      assert.match(r.mensagem, /ainda não sabe ler o card/)
      plantarCard(ctx)
      r = await cardPeloCliente(ctx)
      igual(r.ok, true, JSON.stringify(r))
      igual([r.card, r.titulo, r.comentarios, r.comentariosDeOutros, r.leitura], [22460, 'TITULO-SECRETO-DO-CARD', 2, 1, 'completa'])
      igual(r.arquivo, join(pasta, '22460.md'))
      igual(r.anexos, { lidos: 2, naoLidos: [] })
      const texto = readFileSync(r.arquivo, 'utf8')
      assert.ok(texto.includes(`[imagem: ${pasta}/anexos/tela.png]`) && !texto.includes('@PASTA_DO_CARD@'), texto)
      assert.ok(readFileSync(join(pasta, 'anexos', 'tela.png')).equals(PNG_DO_CARD), 'a imagem que o retrato cita existe e é a mesma')
      igual(restosDoCanal(ctx), [])
      igual(opsDeCard(ctx, 'card-ler'), 2)
      modoDoCard(ctx, 'recusa')
      r = await cardPeloCliente(ctx)
      igual([r.ok, r.codigo, r.mensagem], [false, 'azure-desconectado', 'o projeto não usa o Azure'])
      modoDoCard(ctx, 'naorodou')
      r = await cardPeloCliente(ctx)
      igual([r.ok, r.codigo], [false, 'sem-acesso-pela-vps'])
      assert.match(r.mensagem, /retrato do card não está em tasks/)
      igual(restosDoCanal(ctx), [])
      assert.ok(!existsSync(esperaDoCardNaVps(ctx, chaveAt(SLUG_A), '')) || readdirSync(esperaDoCardNaVps(ctx, chaveAt(SLUG_A))).length === 0)
    } finally {
      await limpar(ctx)
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// O `chamar_api` pelo canal do ambiente (22/12/2026, função `api`, o molde do card): a VPS roda o `api-pela-vps.mjs`, que deixa as provas
// `provas/qa/<n>` numa área de espera; o executor copia o CONTEÚDO de `<espera>/provas/qa/` para `atividades/<slug>/provas/qa` da instância SEM esvaziá-la
// (as provas das chamadas anteriores ficam) e só então responde. O dublê da CLI grava o que recebeu (argumentos, stdin, modo da área de espera,
// variáveis que o filho NÃO pode herdar) e escreve na espera conforme o modo.
// ---------------------------------------------------------------------------------------------------------------------
const API_FALSA = `
import { appendFileSync, closeSync, ftruncateSync, mkdirSync, openSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const aqui = dirname(fileURLToPath(import.meta.url))
const modo = readFileSync(aqui + '/api-modo.txt', 'utf8').trim()
const [sub, ...resto] = process.argv.slice(2)
if (sub === 'limpar') {
  appendFileSync(aqui + '/api-chamadas.jsonl', JSON.stringify({ sub, argv: resto }) + '\\n')
  process.exit(modo === 'limparfalha' ? 3 : 0)
}
const texto = readFileSync(0, 'utf8')
const espera = resto[2]
appendFileSync(aqui + '/api-chamadas.jsonl', JSON.stringify({ sub, argv: resto, texto, espera, modoDaEspera: statSync(espera).mode & 0o777, acaoBase: process.env.MIKOSHI_ACAO_BASE ?? null, executor: process.env.MIKOSHI_EXECUTOR ?? null }) + '\\n')
if (modo === 'cai') process.exit(2)
if (modo === 'lixo') { console.log('isto não é json'); process.exit(0) }
if (modo === 'recusa') { console.log(JSON.stringify({ ok: false, saida: 'recusado: o endereço é a própria VPS', truncado: false, duracaoMs: 1 })); process.exit(1) }
const n = JSON.parse(texto).numero
const grande = (nome, mb) => { const fd = openSync(espera + '/provas/qa/' + n + '/' + nome, 'w'); ftruncateSync(fd, mb * 1024 * 1024); closeSync(fd) }
const pasta = (k) => { mkdirSync(espera + '/provas/qa/' + k, { recursive: true }); return espera + '/provas/qa/' + k }
const gravar = (k) => {
  writeFileSync(pasta(k) + '/requisicao.json', JSON.stringify({ metodo: 'GET', url: 'https://api.cliente.test/URL-SECRETA-' + k }))
  writeFileSync(pasta(k) + '/resposta.json', Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 13 + k) % 256)))
}
if (modo === 'duas') { gravar(n); gravar(n + 1) }
else if (modo === 'grande') { gravar(n); grande('g0.bin', 40); grande('g1.bin', 40) }
else {
  gravar(n)
  writeFileSync(pasta(n) + '/.env', 'SEGREDO=1')
  writeFileSync(pasta(n) + '/chave.pem', 'x')
}
if (modo !== 'duas') writeFileSync(espera + '/provas/qa/tokens.json', JSON.stringify({ tokens: [{ nome: 'sessao' }] }))
console.log('ruído antes: só a ÚLTIMA linha vale')
console.log(JSON.stringify({ ok: true, saida: JSON.stringify({ falhou: false, texto: 'TEXTO-DA-CHAMADA', status: 200, tokens: ['sessao'], pastas: modo === 'duas' ? [n, n + 1] : [n] }), truncado: false, duracaoMs: 7 }))
`
function plantarApi(ctx, modo = 'ok') {
  const ponte = join(ctx.m.vpsHome, 'mikoshi-ponte')
  writeFileSync(join(ponte, 'api-pela-vps.mjs'), API_FALSA)
  writeFileSync(join(ponte, 'api-modo.txt'), modo)
}
const modoDaApi = (ctx, modo) => writeFileSync(join(ctx.m.vpsHome, 'mikoshi-ponte', 'api-modo.txt'), modo)
const chamadasDaApi = (ctx) => {
  const arq = join(ctx.m.vpsHome, 'mikoshi-ponte', 'api-chamadas.jsonl')
  return existsSync(arq)
    ? readFileSync(arq, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : []
}
const esperaDaApiNaVps = (ctx, ...p) => join(ctx.m.vpsHome, '.cache', 'mikoshi-executor', 'api', ...p)
const DESTINO_DA_API = `atividades/${SLUG_A}/provas/qa`
const TEXTO_DA_API = JSON.stringify({ papel: 'qa', numero: 3, args: { metodo: 'POST', url: 'https://api.cliente.test/v1/sessao', corpo: { senha: '{{senha}}', obs: 'SEGREDO-NO-CORPO' }, credencial: 'suporte', guardar_como: 'sessao' } })
const pedirApi = (ctx, campos = {}) =>
  pedirAmb(ctx, SLUG_A, { funcao: 'api', ambiente: 'api', pasta: 'projetos/laboratorio', texto: TEXTO_DA_API, destino: DESTINO_DA_API, timeoutMs: 480_000, ...campos })
const opsDeApi = (ctx, op = 'api-chamar') => ctx.d.ops.filter((o) => o.op === op).length
const PROVA_DA_API = (k) => Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 13 + k) % 256))

await caso(
  'api núcleo: ambiente "api", destino EXATO atividades/<esta atividade>/provas/qa, texto JSON { papel, numero >= 1, args objeto }; sem cartão',
  () => {
    const bom = { id: 'api-12345678', tipo: 'ambiente', funcao: 'api', pasta: 'projetos/laboratorio', ambiente: 'api', texto: TEXTO_DA_API, destino: DESTINO_DA_API, timeoutMs: 480_000 }
    const v = validarPedidoDeAmbiente(bom, 'laboratorio', SLUG_A)
    assert.ok(v.ok, v.motivo)
    igual([v.funcao, v.destino, v.timeoutMs, v.cartao], ['api', DESTINO_DA_API, 480_000, null])
    const no = (campos, motivo, s = SLUG_A) => {
      const r = validarPedidoDeAmbiente({ ...bom, ...campos }, 'laboratorio', s)
      igual(r.ok, false, JSON.stringify(campos).slice(0, 120))
      assert.match(r.motivo, motivo)
      igual(r.id, bom.id)
    }
    for (const destino of [
      'atividades/outra-atividade/provas/qa',
      `atividades/${SLUG_A}/provas/tela-20261219-101500`,
      `atividades/${SLUG_A}/provas/qa/1`,
      `atividades/${SLUG_A}/provas/qa/`,
      `atividades/${SLUG_A}/provas`,
      `atividades/${SLUG_A}/card`,
      `atividades/${SLUG_A}/../outra/provas/qa`,
      `/atividades/${SLUG_A}/provas/qa`,
      `${DESTINO_DA_API}\n`,
      undefined,
      7
    ])
      no({ destino }, /destino/)
    no({}, /destino/, null) // sessão sem slug
    no({ ambiente: 'homolog' }, /ambiente "api"/)
    no({ cartao: '123' }, /levam cartão/)
    no({ pasta: 'projetos/outro' }, /pasta/)
    for (const texto of [
      'isto não é json',
      '[]',
      '{}',
      '{"numero":1,"args":{}}',
      '{"papel":"qa","args":{}}',
      '{"papel":"qa","numero":0,"args":{}}',
      '{"papel":"qa","numero":1.5,"args":{}}',
      '{"papel":"qa","numero":"1","args":{}}',
      '{"papel":"","numero":1,"args":{}}',
      '{"papel":"qa","numero":1}',
      '{"papel":"qa","numero":1,"args":[]}',
      '{"papel":"qa","numero":1,"args":null}'
    ])
      no({ texto }, /JSON/)
    assert.ok(validarPedidoDeAmbiente({ ...bom, timeoutMs: 99_999_999 }, 'laboratorio', SLUG_A).timeoutMs <= 10 * 60_000)
  }
)

await caso(
  'api: o texto chega ao api-pela-vps.mjs pelo stdin, EXATO, com os argumentos certos e uma área de espera fora de atividades/ (modo 700); as provas voltam byte a byte para provas/qa/<n> SEM apagar o que já havia (provas/qa/1, roteiros.json); .env e chave.pem não voltam; a área some; o registro só leva função, estado, quantidade e tamanho; o filho não herda MIKOSHI_ACAO_BASE',
  async () => {
    const ctx = iniciarMulti()
    const antes = [process.env.MIKOSHI_ACAO_BASE, process.env.MIKOSHI_EXECUTOR]
    try {
      await lancarMulti(ctx)
      plantarApi(ctx)
      process.env.MIKOSHI_ACAO_BASE = '/nao-deve-passar'
      process.env.MIKOSHI_EXECUTOR = 'notebook'
      const destino = join(casaDoA(ctx), DESTINO_DA_API)
      mkdirSync(join(destino, '1'), { recursive: true })
      writeFileSync(join(destino, '1', 'resposta.json'), 'prova da chamada anterior')
      writeFileSync(join(destino, 'roteiros.json'), '{"roteiros":[]}')
      const id = pedirApi(ctx)
      const r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, true, JSON.stringify(r))
      igual(r.resultado.ok, true)
      const linha = JSON.parse(r.resultado.saida)
      igual([linha.falhou, linha.texto, linha.pastas], [false, 'TEXTO-DA-CHAMADA', [3]])
      const arv = arvoreDe(destino)
      igual(Object.keys(arv).sort(), ['1/resposta.json', '3/requisicao.json', '3/resposta.json', 'roteiros.json', 'tokens.json'])
      assert.equal(arv['1/resposta.json'].toString(), 'prova da chamada anterior', 'a prova antiga ficou')
      assert.equal(arv['roteiros.json'].toString(), '{"roteiros":[]}')
      assert.ok(arv['3/resposta.json'].equals(PROVA_DA_API(3)), 'a resposta byte a byte')
      assert.match(arv['3/requisicao.json'].toString(), /URL-SECRETA-3/)
      const c = chamadasDaApi(ctx)
      igual(c.length, 1)
      igual(c[0].texto, TEXTO_DA_API, 'o stdin é o texto do pedido, sem tirar nem pôr')
      igual(c[0].argv.slice(0, 2), [join(ctx.m.vpsHome, 'projetos', 'laboratorio'), SLUG_A])
      assert.match(c[0].espera, new RegExp(`/\\.cache/mikoshi-executor/api/at-${SLUG_A}/${id}$`), c[0].espera)
      for (const proibido of ['/atividades/', '/sessoes/', '/projetos/']) assert.ok(!c[0].espera.includes(proibido), `${proibido} em ${c[0].espera}`)
      igual(c[0].modoDaEspera, 0o700)
      igual([c[0].acaoBase, c[0].executor], [null, null], 'o filho não herda as variáveis')
      assert.ok(!existsSync(esperaDaApiNaVps(ctx, `at-${SLUG_A}`, id)), 'a área de espera foi apagada')
      igual(opsDeApi(ctx, 'api-apagar-espera'), 1)
      const registro = ctx.logs.find((l) => /ambiente a pedido api /.test(l))
      assert.match(registro, /api \(texto de \d+ caracteres\): ok, 3 arquivo\(s\) e \d+ KB voltaram em \d+ ms/)
      // O que o executor registra de si (linhas e estado): nem url, nem corpo, nem a saída. Os NOMES de arquivo de `provas/` só aparecem no mapa `enviado` do
      // estado, que é o da sincronização da pasta de provas inteira (existe para toda atividade, não é do `api`); no registro em linhas, nunca.
      semAmbienteNoRegistro(ctx, ['SEGREDO-NO-CORPO', 'URL-SECRETA', 'api.cliente.test', 'TEXTO-DA-CHAMADA', 'credencial', 'guardar_como'])
      for (const nome of ['requisicao.json', 'resposta.json', 'tokens.json', 'sessao', 'suporte'])
        assert.ok(!ctx.logs.join('\n').includes(nome), `${nome} no registro`)
    } finally {
      for (const [k, v] of [['MIKOSHI_ACAO_BASE', antes[0]], ['MIKOSHI_EXECUTOR', antes[1]]])
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      await limpar(ctx)
    }
  }
)

await caso(
  'api: uma segunda chamada acrescenta provas/qa/<n+1> e a repetição da VPN (duas pastas) volta junta; o tokens.json novo substitui o velho; nada que já estava é apagado',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarApi(ctx)
      const destino = join(casaDoA(ctx), DESTINO_DA_API)
      let r = await respostaDeAmb(ctx, SLUG_A, pedirApi(ctx))
      igual(r.ok, true, JSON.stringify(r))
      modoDaApi(ctx, 'duas')
      r = await respostaDeAmb(ctx, SLUG_A, pedirApi(ctx, { texto: JSON.stringify({ papel: 'qa', numero: 4, args: { metodo: 'GET', url: 'https://api.cliente.test/x' } }) }))
      igual(r.ok, true, JSON.stringify(r))
      igual(JSON.parse(r.resultado.saida).pastas, [4, 5])
      igual(Object.keys(arvoreDe(destino)).sort(), ['3/requisicao.json', '3/resposta.json', '4/requisicao.json', '4/resposta.json', '5/requisicao.json', '5/resposta.json', 'tokens.json'])
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'api: pedido recusado na validação (destino de outra atividade, fora de provas/qa ou com subpasta, texto sem papel/numero/args, ambiente errado, com cartão) não chama a VPS',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarApi(ctx)
      const ruins = [
        { destino: 'atividades/outra-atividade/provas/qa' },
        { destino: `atividades/${SLUG_A}/provas/tela-20261219-101500` },
        { destino: `atividades/${SLUG_A}/provas/qa/../../x` },
        { destino: `atividades/${SLUG_A}/provas/qa/1` },
        { destino: `atividades/${SLUG_A}/card` },
        { texto: 'isto não é json' },
        { texto: '{"papel":"qa","numero":0,"args":{}}' },
        { texto: '{"papel":"qa","numero":1}' },
        { ambiente: 'homolog' },
        { cartao: '123' }
      ]
      for (const campos of ruins) {
        const r = await respostaDeAmb(ctx, SLUG_A, pedirApi(ctx, campos))
        igual(r.ok, false, JSON.stringify(campos).slice(0, 100))
        assert.ok(r.saida.length > 0 && r.saida.length <= 300)
      }
      igual(opsDeApi(ctx), 0, 'a VPS nunca foi chamada')
      igual(chamadasDaApi(ctx), [])
      igual(arvoreDe(join(casaDoA(ctx), 'atividades', 'outra-atividade')), {}, 'nada foi escrito em outra atividade')
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'api: ponte antiga sem o script, recusa da VPS (saída 1, "recusado: ..."), total acima de 64 MB, saída 2 e lixo viram falha ou recusa com o motivo, sem copiar nada, deixando o que já havia; em todos a área de espera some',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const destino = join(casaDoA(ctx), DESTINO_DA_API)
      mkdirSync(join(destino, '1'), { recursive: true })
      writeFileSync(join(destino, '1', 'resposta.json'), 'antiga')
      const sobras = () => {
        const d = esperaDaApiNaVps(ctx, `at-${SLUG_A}`)
        return existsSync(d) ? readdirSync(d) : []
      }
      const so1 = () => igual(Object.keys(arvoreDe(destino)), ['1/resposta.json'])
      const pedir = async () => respostaDeAmb(ctx, SLUG_A, pedirApi(ctx))
      let r = await pedir()
      igual(r.ok, false)
      assert.match(r.saida, /a ponte da VPS ainda não sabe rodar a chamada de API a pedido/)
      igual(sobras(), [])
      so1()
      plantarApi(ctx, 'recusa')
      r = await pedir()
      igual([r.ok, r.resultado.ok], [true, false])
      assert.match(r.resultado.saida, /^recusado: o endereço é a própria VPS/)
      so1()
      igual(sobras(), [])
      modoDaApi(ctx, 'grande')
      r = await pedir()
      igual(r.ok, false)
      assert.match(r.saida, /passam de 64 MB: nada voltou/)
      so1()
      igual(sobras(), [])
      modoDaApi(ctx, 'cai')
      r = await pedir()
      igual(r.ok, false)
      assert.match(r.saida, /não devolveu um resultado legível \(código 2\)/)
      modoDaApi(ctx, 'lixo')
      r = await pedir()
      igual(r.ok, false)
      assert.match(r.saida, /não devolveu um resultado legível \(código 0\)/)
      so1()
      igual(sobras(), [])
      igual(opsDeApi(ctx, 'api-apagar-espera'), 5)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'api: a cópia que falha no meio tira SÓ o que ela trouxe (a pasta nova e o arquivo solto), nunca as provas e os arquivos que já estavam em provas/qa; o executor responde com falha e a área de espera some',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarApi(ctx, 'duas')
      const destino = join(casaDoA(ctx), DESTINO_DA_API)
      mkdirSync(join(destino, '1'), { recursive: true })
      writeFileSync(join(destino, '1', 'resposta.json'), 'antiga')
      writeFileSync(join(destino, 'roteiros.json'), 'do QA')
      // `provas/qa/5` é um ARQUIVO na instância: o tar não consegue criar 5/requisicao.json e falha, depois de já ter trazido a pasta 4
      writeFileSync(join(destino, '5'), 'arquivo que atrapalha')
      const texto = JSON.stringify({ papel: 'qa', numero: 4, args: { metodo: 'GET', url: 'https://api.cliente.test/x' } })
      const r = await respostaDeAmb(ctx, SLUG_A, pedirApi(ctx, { texto }))
      igual(r.ok, false, JSON.stringify(r))
      assert.match(r.saida, /as provas da chamada de API não voltaram para a instância/)
      const arv = arvoreDe(destino)
      igual(Object.keys(arv).sort(), ['1/resposta.json', '5', 'roteiros.json'], 'só o que estava antes')
      assert.equal(arv['1/resposta.json'].toString(), 'antiga')
      assert.equal(arv['5'].toString(), 'arquivo que atrapalha')
      assert.ok(!existsSync(join(destino, '4')), 'a pasta que a cópia trouxe saiu')
      assert.ok(!existsSync(esperaDaApiNaVps(ctx, `at-${SLUG_A}`, 'x')) && !readdirSync(join(ctx.m.vpsHome, '.cache', 'mikoshi-executor', 'api', `at-${SLUG_A}`)).length, 'a área de espera sumiu')
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'api fim da atividade: o fechamento chama `api-pela-vps.mjs limpar <apelido> <slug>` quando o script existe (e só então), apaga as áreas de espera da api, e script que falha ou ausente não impede a destruição',
  async () => {
    for (const modo of ['ok', 'limparfalha', null]) {
      const ctx = iniciarAt({ slugs: [SLUG_A] })
      try {
        if (modo) plantarApi(ctx, modo)
        pedirAt(ctx.m, SLUG_A)
        await ate(ctx, () => existsSync(vpsAt(ctx.m, SLUG_A, 'pergunta.json')), 'o cartão')
        const velha = esperaDaApiNaVps(ctx, chaveAt(SLUG_A), 'amb-velho-0001')
        mkdirSync(join(velha, 'provas', 'qa', '1'), { recursive: true })
        writeFileSync(join(velha, 'provas', 'qa', '1', 'resposta.json'), 'corpo do cliente')
        responderAt(ctx.m, SLUG_A, 'ok')
        await ate(ctx, destruida(ctx, SLUG_A), `a instância destruída (${modo})`)
        assert.ok(!existsSync(esperaDaApiNaVps(ctx, chaveAt(SLUG_A))), 'as áreas de espera da api sumiram')
        const limpezas = chamadasDaApi(ctx).filter((x) => x.sub === 'limpar')
        igual(limpezas.map((x) => x.argv), modo ? [['laboratorio', SLUG_A]] : [], String(modo))
        if (modo === 'limparfalha') assert.ok(ctx.logs.some((l) => /porta-tokens do chamar_api não foi apagado/.test(l)), ctx.logs.join('\n'))
        if (modo === 'ok') assert.ok(ctx.logs.some((l) => /porta-tokens do chamar_api apagado/.test(l)), ctx.logs.join('\n'))
      } finally {
        await limpar(ctx)
      }
    }
  }
)

await caso(
  'cruzado api: o cliente de verdade da ponte (`pedirAoAmbientePelaVps`, função `api`) contra o executor de verdade: a linha da CLI chega inteira em `saida`, as provas ficam em provas/qa, o canal fica limpo; ponte antiga vira "sem acesso pela VPS"',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const casa = casaDoA(ctx)
      const destino = join(casa, DESTINO_DA_API)
      const chamar = (numero = 3) =>
        pelaPonte(ctx, { funcao: 'api', pastaProjeto: join(casa, 'projetos/laboratorio'), nomeAmbiente: 'api', texto: JSON.stringify({ papel: 'qa', numero, args: { metodo: 'GET', url: 'https://api.cliente.test/x' } }), destino })
      let r = await chamar()
      igual(r.ok, false)
      assert.ok(r.saida.startsWith(PREFIXO_VPS) && /ainda não sabe rodar a chamada de API/.test(r.saida), r.saida)
      plantarApi(ctx)
      r = await chamar()
      igual(r.ok, true, JSON.stringify(r))
      igual(JSON.parse(r.saida).texto, 'TEXTO-DA-CHAMADA')
      assert.ok(existsSync(join(destino, '3', 'resposta.json')))
      igual(restosDoCanal(ctx), [])
      modoDaApi(ctx, 'recusa')
      r = await chamar(4)
      igual([r.ok, r.saida.startsWith('recusado: ')], [false, true], JSON.stringify(r))
      assert.ok(!r.saida.startsWith(PREFIXO_VPS))
      igual(restosDoCanal(ctx), [])
    } finally {
      await limpar(ctx)
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// LOTE B3b, lado do executor: o ENVIO de arquivos, os DADOS DE TESTE e a leitura do LEGADO no servidor do cliente, a pedido de uma
// atividade em instância, pelo canal do ambiente. O ok do dono (escrita, envio, dados de teste) é conferido pelo executor; o que
// dispensa cartão a VPS decide pela ficha dela. O dublê de `ambiente.mjs` (acima) registra argumentos, variáveis, stdin e a pasta de espera.
// ---------------------------------------------------------------------------------------------------------------------
const ORIGEM_ENVIO = 'projetos/laboratorio/A/dist'
const DESTINO_ENVIO = '/var/www/app/novo'
const DIGEST_ENVIO = 'ab12cd34'.repeat(4)
const BINARIO_DO_ENVIO = Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 13 + 5) % 256))
const casaDaInstanciaA = (ctx) => ctx.d.casa(nomeAt(SLUG_A))
const esperasDoEnvio = (ctx, ...p) =>
  join(ctx.m.vpsHome, '.cache', 'mikoshi-executor', 'envio', `at-${SLUG_A}`, ...p)
const opsDe = (ctx, op) => ctx.d.ops.filter((o) => o.op === op).length
/** A pasta de origem na instância: subpasta, binário e um arquivo oculto (que NÃO é filtrado: a impressão digital é da pasta inteira). */
function plantarOrigemDeEnvio(ctx, rel = ORIGEM_ENVIO) {
  const dir = join(casaDaInstanciaA(ctx), rel)
  mkdirSync(join(dir, 'sub/fundo'), { recursive: true })
  writeFileSync(join(dir, 'index.html'), '<h1>oi</h1>\n')
  writeFileSync(join(dir, 'sub/app.bin'), BINARIO_DO_ENVIO)
  writeFileSync(join(dir, 'sub/fundo/.oculto'), 'oculto não é filtrado\n')
  return dir
}
const ARVORE_ESPERADA_DO_ENVIO = {
  'index.html': Buffer.from('<h1>oi</h1>\n').toString('base64'),
  'sub/app.bin': BINARIO_DO_ENVIO.toString('base64'),
  'sub/fundo/.oculto': Buffer.from('oculto não é filtrado\n').toString('base64')
}
/** O cartão de envio como a ponte o abrirá: `acao` e um texto que mostra origem, destino e impressão digital. */
function abrirCartaoDeEnvio(ctx, c = {}) {
  const origem = c.origem ?? ORIGEM_ENVIO
  const destino = c.destino ?? DESTINO_ENVIO
  const digest = c.digest ?? DIGEST_ENVIO
  return abrirCartaoDeEscrita(ctx, SLUG_A, {
    id: c.id,
    texto:
      c.texto ??
      `Posso ENVIAR esta pasta?\n- de: ${origem}\n- para: ${destino}\n- impressão digital: ${digest}\nSó o botão Executar envia.`,
    acao: c.acao ?? {
      funcao: 'envio',
      ambiente: c.ambiente ?? 'homolog',
      pasta: c.pasta ?? 'projetos/laboratorio/A',
      origem,
      destino,
      digest,
      arquivos: 3,
      bytes: 3100
    }
  })
}
/** O pedido de envio da instância. `texto` (objeto) completa o padrão; o resto vai no envelope. */
function pedirEnvio(ctx, { texto = {}, ...campos } = {}) {
  return pedirAmb(ctx, SLUG_A, {
    funcao: 'envio',
    texto: JSON.stringify({ origem: ORIGEM_ENVIO, destino: DESTINO_ENVIO, ...texto }),
    timeoutMs: 600_000,
    ...campos
  })
}
const aprovarEnvio = async (ctx, c = {}) => {
  const cartao = await abrirCartaoDeEnvio(ctx, c)
  await responderComoDono(ctx, SLUG_A, cartao, 'Executar — ok')
  return cartao
}
const respostaEnvio = (ctx, campos) => respostaDeAmb(ctx, SLUG_A, pedirEnvio(ctx, campos))

await caso(
  'B3b núcleo: o pedido de envio, dados de teste e legado tem forma própria (origem dentro de projetos/<apelido> ou provas/ da atividade, destino absoluto, operação criar/limpar, 1 a 5 rotas) e só os dois primeiros e a escrita levam cartão',
  () => {
    const base = {
      id: 'amb-12345678',
      tipo: 'ambiente',
      funcao: 'envio',
      pasta: 'projetos/laboratorio/A',
      ambiente: 'homolog',
      texto: JSON.stringify({ origem: ORIGEM_ENVIO, destino: DESTINO_ENVIO }),
      timeoutMs: 600_000
    }
    const v = (campos, slug = SLUG_A) =>
      validarPedidoDeAmbiente({ ...base, ...campos }, 'laboratorio', slug)
    const bom = v({ cartao: '1766000000001' })
    assert.ok(bom.ok, bom.motivo)
    igual(
      [bom.funcao, bom.origem, bom.destino, bom.cartao],
      ['envio', ORIGEM_ENVIO, DESTINO_ENVIO, '1766000000001']
    )
    for (const origem of [
      'projetos/laboratorio/A/dist',
      'projetos/laboratorio/x',
      `atividades/${SLUG_A}/provas`,
      `atividades/${SLUG_A}/provas/tela-20261219-101500/sub`
    ])
      assert.ok(v({ texto: JSON.stringify({ origem, destino: '/x/y' }) }).ok, origem)
    const ruimOrigem = (origem, rotulo = origem) => {
      const r = v({ texto: JSON.stringify({ origem, destino: '/x/y' }) })
      igual(r.ok, false, rotulo)
      assert.match(r.motivo, /origem/, rotulo)
    }
    for (const origem of [
      'projetos/laboratorio', // o projeto inteiro não é um envio
      'projetos/outro/x',
      'projetos/laboratorio/../outro/x',
      'projetos/laboratorio//x',
      'projetos/laboratorio/.git/x',
      'projetos/laboratorio/.env',
      'projetos/laboratorio/a b',
      '/home/x/projetos/laboratorio/A',
      'atividades/outra-atividade/provas/x',
      `atividades/${SLUG_A}`,
      `atividades/${SLUG_A}/rascunho`,
      `atividades/${SLUG_A}/provas/../../x`,
      'projetos/laboratorio/' + 'a'.repeat(300),
      '',
      7,
      null
    ])
      ruimOrigem(origem)
    igual(
      v({ texto: JSON.stringify({ origem: `atividades/${SLUG_A}/provas`, destino: '/x' }) }, null)
        .ok,
      false,
      'sem slug, provas não vale'
    )
    for (const destino of ['/var/www/x.novo', '/a', `/${'a'.repeat(299)}`]) {
      const r = v({ texto: JSON.stringify({ origem: ORIGEM_ENVIO, destino }) })
      assert.ok(r.ok, destino)
    }
    for (const destino of [
      'var/www',
      './x',
      '/a/../b',
      '/a b',
      '/',
      '/a;rm',
      `/${'a'.repeat(300)}`,
      '',
      7,
      null
    ]) {
      const r = v({ texto: JSON.stringify({ origem: ORIGEM_ENVIO, destino }) })
      igual(r.ok, false, String(destino))
      assert.match(r.motivo, /destino/)
    }
    for (const texto of ['não é json', '[]', '"x"', 'null'])
      assert.match(v({ texto }).motivo, /JSON/)

    const dados = (t, campos = {}) =>
      validarPedidoDeAmbiente(
        {
          ...base,
          funcao: 'dados-de-teste',
          texto: JSON.stringify(t),
          timeoutMs: 600_000,
          ...campos
        },
        'laboratorio',
        SLUG_A
      )
    igual(dados({ operacao: 'criar' }).operacao, 'criar')
    igual(dados({ operacao: 'limpar', ambiente: 'homolog' }).ambienteDoTexto, 'homolog')
    igual(dados({ operacao: 'criar' }).ambienteDoTexto, undefined)
    assert.ok(dados({ operacao: 'criar' }, { cartao: '1766000000001' }).ok)
    for (const t of [
      { operacao: 'apagar' },
      {},
      { operacao: 1 },
      { operacao: 'criar', ambiente: 'a/b' }
    ])
      igual(dados(t).ok, false, JSON.stringify(t))
    assert.match(
      dados({ operacao: 'criar', ambiente: 'producao' }).motivo,
      /mesmo do pedido/,
      'o ambiente do texto é o do cartão'
    )

    const legado = (t, campos = {}) =>
      validarPedidoDeAmbiente(
        { ...base, funcao: 'ler-legado', texto: JSON.stringify(t), timeoutMs: 420_000, ...campos },
        'laboratorio',
        SLUG_A
      )
    igual(legado({ rotas: ['/a', 'b'] }).rotas, ['/a', 'b'])
    assert.ok(legado({ rotas: Array(5).fill('x'.repeat(300)) }).ok)
    for (const t of [
      {},
      { rotas: [] },
      { rotas: 'x' },
      { rotas: Array(6).fill('x') },
      { rotas: [''] },
      { rotas: ['x'.repeat(301)] },
      { rotas: ['a\nb'] },
      { rotas: ['a\r'] },
      { rotas: ['a\0b'] },
      { rotas: [7] }
    ])
      igual(legado(t).ok, false, JSON.stringify(t).slice(0, 60))
    assert.match(legado({ rotas: ['x'] }, { cartao: '1766000000001' }).motivo, /levam cartão/)
  }
)

await caso(
  'B3b núcleo: o cartão de envio e o de dados de teste guardam só hashes e a impressão digital; cada um vale só para a sua função (e para o que o dono leu); envio devolve o digest do cartão; dados de teste confere a operação',
  () => {
    const ID = '1766000000001'
    const perg = (acao, texto, extra = {}) => ({ id: ID, tipo: 'pergunta', texto, acao, ...extra })
    const acaoEnvio = {
      funcao: 'envio',
      ambiente: 'homolog',
      pasta: 'projetos/laboratorio/A',
      origem: ORIGEM_ENVIO,
      destino: DESTINO_ENVIO,
      digest: DIGEST_ENVIO,
      arquivos: 3,
      bytes: 9
    }
    const textoEnvio = `de ${ORIGEM_ENVIO} para ${DESTINO_ENVIO} (${DIGEST_ENVIO})`
    const acaoDados = {
      funcao: 'dados-de-teste',
      ambiente: 'homolog',
      pasta: 'projetos/laboratorio/A',
      operacao: 'criar'
    }
    const notaP = (reg, objeto, agoraMs = 1) =>
      notarCartaoDeEscrita(reg, { id: 'c:pergunta.json', de: 'inst', objeto, agoraMs })
    const notaR = (reg, texto, agoraMs = 2, extra = {}) =>
      notarCartaoDeEscrita(reg, {
        id: 'c:resposta.json',
        de: 'vps',
        objeto: { id: ID, texto, ...extra },
        agoraMs
      })
    const pedidoEnvio = {
      funcao: 'envio',
      ambiente: 'homolog',
      pasta: 'projetos/laboratorio/A',
      origem: ORIGEM_ENVIO,
      destino: DESTINO_ENVIO
    }
    const pedidoDados = {
      funcao: 'dados-de-teste',
      ambiente: 'homolog',
      pasta: 'projetos/laboratorio/A',
      operacao: 'criar'
    }
    const decide = (reg, pedido, agoraMs = 3) =>
      decidirEscrita({ registro: reg, cartao: ID, pedido, agoraMs })

    // envio: o que fica guardado são hashes, nunca a origem nem o destino
    const reg = {}
    assert.ok(notaP(reg, perg(acaoEnvio, textoEnvio)))
    notaR(reg, 'Executar — ok')
    const guardado = JSON.stringify(reg)
    assert.ok(!guardado.includes(ORIGEM_ENVIO) && !guardado.includes(DESTINO_ENVIO), guardado)
    igual(Object.keys(reg[ID]).sort(), [
      'acao',
      'assinatura',
      'consumido',
      'contem',
      'funcao',
      'okEmMs'
    ])
    igual(Object.keys(reg[ID].acao).sort(), [
      'ambiente',
      'destinoHash',
      'digest',
      'origemHash',
      'pasta'
    ])
    igual(decide(reg, pedidoEnvio), { ok: true, digest: DIGEST_ENVIO })
    // o que tem de bater: ambiente, pasta, origem e destino
    for (const [campo, valor] of [
      ['ambiente', 'outro'],
      ['pasta', 'projetos/laboratorio/B'],
      ['origem', `${ORIGEM_ENVIO}2`],
      ['destino', `${DESTINO_ENVIO}x`]
    ]) {
      const r = decide(reg, { ...pedidoEnvio, [campo]: valor })
      igual(r.ok, false, campo)
      assert.match(r.motivo, /não é o que o cartão mostrou/)
      assert.ok(!r.motivo.includes(ORIGEM_ENVIO) && !r.motivo.includes(DESTINO_ENVIO))
    }
    // uma função não vale para a outra, nos dois sentidos
    assert.match(
      decide(reg, { ...pedidoEnvio, funcao: 'escrita', texto: 'x' }).motivo,
      /outra função/
    )
    assert.match(decide(reg, pedidoDados).motivo, /outra função/)
    const regEscrita = {}
    notaP(
      regEscrita,
      perg(
        { funcao: 'escrita', ambiente: 'homolog', pasta: 'projetos/laboratorio/A', comando: 'x' },
        `a\n${cercaDoComando('x')}\nb`
      )
    )
    notaR(regEscrita, 'Executar — ok')
    assert.match(decide(regEscrita, pedidoEnvio).motivo, /outra função/)
    igual(
      decide(regEscrita, { ambiente: 'homolog', pasta: 'projetos/laboratorio/A', texto: 'x' }),
      { ok: true }
    )
    // o texto do cartão tem de mostrar origem, destino e digest (cada um)
    for (const texto of [
      `para ${DESTINO_ENVIO} (${DIGEST_ENVIO})`,
      `de ${ORIGEM_ENVIO} (${DIGEST_ENVIO})`,
      `de ${ORIGEM_ENVIO} para ${DESTINO_ENVIO}`,
      ''
    ]) {
      const r2 = {}
      notaP(r2, perg(acaoEnvio, texto))
      notaR(r2, 'Executar — ok')
      assert.match(
        decide(r2, pedidoEnvio).motivo,
        /não mostra a origem, o destino e a impressão digital/,
        texto
      )
    }
    // digest fora da forma (curto, não hexadecimal) não vira cartão
    for (const digest of ['abc', 'zz'.repeat(16), 'a'.repeat(129), 7, undefined])
      igual(notaP({}, perg({ ...acaoEnvio, digest }, textoEnvio)), false, String(digest))
    // a mesma pergunta reescrita com outro destino: contestada
    notaP(reg, perg({ ...acaoEnvio, destino: '/outro/lugar' }, textoEnvio))
    assert.match(decide(reg, pedidoEnvio).motivo, /reescrito/)
    // o mesmo id que era escrita e reaparece como envio: contestado
    const trocada = {}
    notaP(
      trocada,
      perg(
        { funcao: 'escrita', ambiente: 'homolog', pasta: 'p', comando: 'x' },
        cercaDoComando('x')
      )
    )
    notaP(trocada, perg(acaoEnvio, textoEnvio))
    igual(trocada[ID].contestado, true)
    // uso único, ok de mais de 10 min, "Não executar" e resposta com respondidoPor
    const unico = {}
    notaP(unico, perg(acaoEnvio, textoEnvio))
    notaR(unico, 'Executar — ok', 2, { respondidoPor: 'prazo' })
    assert.match(decide(unico, pedidoEnvio).motivo, /ainda não disse Executar/)
    notaR(unico, 'Executar — ok')
    assert.ok(decide(unico, pedidoEnvio).ok)
    unico[ID].consumido = true
    assert.match(decide(unico, pedidoEnvio).motivo, /já foi usado/)
    const velho = {}
    notaP(velho, perg(acaoEnvio, textoEnvio))
    notaR(velho, 'Executar — ok')
    assert.match(decide(velho, pedidoEnvio, 2 + ESCRITA.OK_VALE_MS + 1).motivo, /passou de 10 min/)

    // dados de teste: ambiente, pasta e operação
    const rd = {}
    notaP(rd, perg(acaoDados, 'Criar dados de teste em homolog?'))
    notaR(rd, 'Executar — ok')
    igual(Object.keys(rd[ID]).sort(), [
      'acao',
      'assinatura',
      'consumido',
      'contem',
      'funcao',
      'okEmMs'
    ])
    igual(rd[ID].funcao, 'dados-de-teste')
    igual(decide(rd, pedidoDados), { ok: true })
    for (const [campo, valor] of [
      ['ambiente', 'outro'],
      ['pasta', 'projetos/laboratorio/B'],
      ['operacao', 'limpar']
    ])
      assert.match(
        decide(rd, { ...pedidoDados, [campo]: valor }).motivo,
        /ambiente, pasta ou operação diferentes/
      )
    assert.match(decide(rd, pedidoEnvio).motivo, /outra função/)
    for (const operacao of ['apagar', undefined, 7])
      igual(notaP({}, perg({ ...acaoDados, operacao }, 'x')), false, String(operacao))
    // o teto de 50 vale para os três tipos juntos
    const grande = {}
    for (let i = 0; i < 70; i++)
      notaP(
        grande,
        perg(i % 2 ? acaoEnvio : acaoDados, textoEnvio, { id: String(1766000000000 + i) })
      )
    igual(Object.keys(grande).length, 50)
  }
)

await caso(
  'envio: com o cartão do dono a pasta da instância (subpasta, binário, arquivo oculto) chega à área de espera da VPS byte a byte, o ambiente.mjs recebe "envio", a pasta de espera, o destino e o digest DO CARTÃO (não o do ambiente de quem chama); a área some; o ok é de uso único; o registro e o estado não levam origem, destino, nomes nem a saída',
  async () => {
    const ctx = iniciarMulti()
    const antes = [process.env.MIKOSHI_DIGEST_ESPERADO, process.env.MIKOSHI_ACAO_BASE]
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      plantarOrigemDeEnvio(ctx)
      process.env.MIKOSHI_DIGEST_ESPERADO = 'solta'.padEnd(32, '0') // o filho nunca herda a do ambiente de quem chama
      process.env.MIKOSHI_ACAO_BASE = '/nao-deve-passar'
      const cartao = await aprovarEnvio(ctx)
      const id = pedirEnvio(ctx, { cartao })
      const r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, true, JSON.stringify(r))
      igual([r.resultado.ok, r.resultado.saida], [true, 'feito: envio'])
      const c = chamadasDoAmbiente(ctx)
      igual(c.length, 1)
      igual(c[0].argv.slice(0, 3), [
        join(ctx.m.vpsReal, 'projetos/laboratorio/A'),
        'envio',
        'homolog'
      ])
      assert.match(
        c[0].argv[3],
        new RegExp(`/\\.cache/mikoshi-executor/envio/at-${SLUG_A}/${id}$`),
        c[0].argv[3]
      )
      for (const proibido of ['/atividades/', '/sessoes/', '/projetos/'])
        assert.ok(!c[0].argv[3].includes(proibido), proibido)
      igual(c[0].argv[4], DESTINO_ENVIO)
      igual(c[0].argv.length, 5)
      igual(c[0].digest, DIGEST_ENVIO, 'o digest do cartão')
      igual(c[0].acaoBase, null)
      igual(
        c[0].espera,
        ARVORE_ESPERADA_DO_ENVIO,
        'a pasta inteira, byte a byte, no instante da chamada'
      )
      // a área de espera some, e a conta foi feita: preparar, enviar, apagar
      assert.ok(!existsSync(esperasDoEnvio(ctx, id)), 'a área de espera foi apagada')
      igual(
        [
          opsDe(ctx, 'envio-espera'),
          opsDe(ctx, 'ambiente-envio'),
          opsDe(ctx, 'envio-apagar-espera')
        ],
        [1, 1, 1]
      )
      igual(opsDeAmbiente(ctx) + opsDeEscrita(ctx), 0)
      // o registro
      const linha = ctx.logs.find((l) => /ambiente a pedido envio /.test(l))
      assert.match(
        linha,
        /ambiente a pedido envio homolog projetos\/laboratorio\/A \(com cartão\): ok, 3 arquivo\(s\) e 0\.0 MB na espera em \d+ ms$/,
        linha
      )
      semAmbienteNoRegistro(ctx, [
        ORIGEM_ENVIO,
        DESTINO_ENVIO,
        'index.html',
        'app.bin',
        'oculto',
        'feito: envio'
      ])
      // o estado em disco: o cartão consumido e só os hashes
      const emDisco = JSON.parse(readFileSync(join(ctx.m.estado, 'estado.json'), 'utf8'))
      const g = emDisco.sessoes[chaveAt(SLUG_A)].cartoesDeEscrita[cartao]
      igual(g.consumido, true)
      igual(g.funcao, 'envio')
      igual(Object.keys(g.acao).sort(), [
        'ambiente',
        'destinoHash',
        'digest',
        'origemHash',
        'pasta'
      ])
      // uso único: outro pedido com o MESMO cartão é recusado antes de qualquer cópia
      const r2 = await respostaEnvio(ctx, { cartao })
      igual(r2.ok, false)
      assert.match(r2.saida, /já foi usado/)
      igual([opsDe(ctx, 'envio-espera'), chamadasDoAmbiente(ctx).length], [1, 1])
      // depois de reiniciar o executor continua gasto
      ctx.exe = novoExecutor(ctx.m, ctx.d, () => ctx.t, { logs: ctx.logs, cfg: cfgMulti(ctx.m) })
      const r3 = await respostaEnvio(ctx, { cartao })
      assert.match(r3.saida, /já foi usado/)
      igual(chamadasDoAmbiente(ctx).length, 1)
    } finally {
      for (const [nome, valor] of [
        ['MIKOSHI_DIGEST_ESPERADO', antes[0]],
        ['MIKOSHI_ACAO_BASE', antes[1]]
      ])
        if (valor === undefined) delete process.env[nome]
        else process.env[nome] = valor
      await limpar(ctx)
    }
  }
)

await caso(
  'envio: o que o dono não leu não passa: origem, destino, ambiente ou pasta diferentes dos do cartão, texto do cartão sem origem, destino ou digest, cartão de outra função (nos dois sentidos), cartão reescrito, cartão sem ok; tudo recusado ANTES de copiar nada e a frase nunca repete origem nem destino',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      plantarOrigemDeEnvio(ctx)
      plantarOrigemDeEnvio(ctx, 'projetos/laboratorio/A/outra')
      const recusa = async (campos, motivo, rotulo) => {
        const r = await respostaEnvio(ctx, campos)
        igual(r.ok, false, `${rotulo}: ${JSON.stringify(r)}`)
        assert.match(r.saida, motivo, rotulo)
        for (const nao of [ORIGEM_ENVIO, DESTINO_ENVIO, 'laboratorio/A/outra'])
          assert.ok(!r.saida.includes(nao), `${rotulo}: a frase repete ${nao}`)
      }
      let cartao = await aprovarEnvio(ctx)
      await recusa(
        { cartao, texto: { origem: 'projetos/laboratorio/A/outra' } },
        /origem ou destino diferentes/,
        'origem'
      )
      await recusa(
        { cartao, texto: { destino: '/var/www/app/novo2' } },
        /origem ou destino diferentes/,
        'destino'
      )
      await recusa({ cartao, ambiente: 'outro' }, /ambiente, pasta/, 'ambiente')
      await recusa({ cartao, pasta: 'projetos/laboratorio/B' }, /ambiente, pasta/, 'pasta')
      cartao = await aprovarEnvio(ctx, { texto: `de ${ORIGEM_ENVIO} (${DIGEST_ENVIO})` })
      await recusa(
        { cartao },
        /não mostra a origem, o destino e a impressão digital/,
        'sem destino no texto'
      )
      cartao = await aprovarEnvio(ctx, { texto: `para ${DESTINO_ENVIO} (${DIGEST_ENVIO})` })
      await recusa({ cartao }, /não mostra a origem/, 'sem origem no texto')
      cartao = await aprovarEnvio(ctx, { texto: `de ${ORIGEM_ENVIO} para ${DESTINO_ENVIO}` })
      await recusa({ cartao }, /não mostra a origem/, 'sem digest no texto')
      // o cartão de escrita não vale para o envio, e o de envio não vale para a escrita
      const escrita = await abrirCartaoDeEscrita(ctx, SLUG_A)
      await responderComoDono(ctx, SLUG_A, escrita, 'Executar — ok')
      await recusa({ cartao: escrita }, /outra função/, 'escrita no envio')
      cartao = await aprovarEnvio(ctx)
      const re = await respostaDeAmb(ctx, SLUG_A, pedirEscrita(ctx, { cartao }))
      igual(re.ok, false)
      assert.match(re.saida, /outra função/)
      // o cartão reescrito depois de aberto
      cartao = await abrirCartaoDeEnvio(ctx)
      await abrirCartaoDeEnvio(ctx, {
        id: cartao,
        destino: '/outro/lugar',
        texto: `${ORIGEM_ENVIO} /outro/lugar ${DIGEST_ENVIO}`
      })
      await responderComoDono(ctx, SLUG_A, cartao, 'Executar — ok')
      await recusa({ cartao }, /reescrito/, 'reescrito')
      // sem o ok do dono: espera os 20 s e recusa
      cartao = await abrirCartaoDeEnvio(ctx)
      const t0 = ctx.t
      await recusa({ cartao }, /ainda não disse Executar/, 'sem ok')
      assert.ok(ctx.t - t0 >= ESCRITA.ESPERA_DO_OK_MS, 'esperou pelo ok')
      // e "Não executar" não é ok
      cartao = await abrirCartaoDeEnvio(ctx)
      await responderComoDono(ctx, SLUG_A, cartao, 'Não executar — não')
      await recusa({ cartao }, /ainda não disse Executar/, 'Não executar')
      igual(
        [opsDe(ctx, 'envio-espera'), opsDe(ctx, 'ambiente-envio'), chamadasDoAmbiente(ctx).length],
        [0, 0, 0],
        'nada foi copiado nem enviado'
      )
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'envio: a origem fora de projetos/<apelido> e de provas/ desta atividade, com "..", de outra atividade, e o destino relativo ou com ".." são recusados sem copiar nada; origem que não existe ou vazia (ou só com links) é recusada com motivo; falha antes do envio não queima o ok do dono',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      plantarOrigemDeEnvio(ctx)
      const cartao = await aprovarEnvio(ctx)
      const recusa = async (texto, motivo, rotulo, campos = {}) => {
        const r = await respostaEnvio(ctx, { texto, ...campos })
        igual(r.ok, false, `${rotulo}: ${JSON.stringify(r)}`)
        assert.match(r.saida, motivo, rotulo)
      }
      for (const origem of [
        'projetos/outro/dist',
        'projetos/laboratorio/../outro/dist',
        'projetos/laboratorio',
        `atividades/outra-atividade/provas/tela-1`,
        `atividades/${SLUG_A}/provas/../../x`,
        `atividades/${SLUG_A}/rascunho`,
        '/etc',
        'projetos/laboratorio/A/.git'
      ])
        await recusa({ origem }, /origem/, origem)
      for (const destino of ['var/www/x', '/a/../etc', '/a b', ''])
        await recusa({ destino }, /destino/, destino || 'vazio')
      igual(opsDe(ctx, 'envio-espera') + chamadasDoAmbiente(ctx).length, 0, 'nenhuma cópia')
      // uma origem válida que não existe, vazia, e só com links
      await recusa({ origem: 'projetos/laboratorio/A/nao-existe' }, /não existe/, 'inexistente')
      mkdirSync(join(casaDaInstanciaA(ctx), 'projetos/laboratorio/A/vazia'), { recursive: true })
      await recusa({ origem: 'projetos/laboratorio/A/vazia' }, /vazia/, 'vazia')
      const soLinks = join(casaDaInstanciaA(ctx), 'projetos/laboratorio/A/solinks')
      mkdirSync(soLinks, { recursive: true })
      symlinkSync('/etc/hostname', join(soLinks, 'l'))
      await recusa({ origem: 'projetos/laboratorio/A/solinks' }, /vazia/, 'só links')
      // uma origem que é um link para fora da pasta do projeto
      symlinkSync('/etc', join(casaDaInstanciaA(ctx), 'projetos/laboratorio/A/fuga'))
      await recusa(
        { origem: 'projetos/laboratorio/A/fuga' },
        /não existe, ou é um link/,
        'link para fora'
      )
      igual(chamadasDoAmbiente(ctx).length, 0)
      igual(opsDe(ctx, 'ambiente-envio'), 0)
      // a falha da cópia (acima, no cartão ainda não usado) não queimou o ok: o mesmo cartão agora vale
      const dist = join(casaDaInstanciaA(ctx), ORIGEM_ENVIO)
      renameSync(dist, `${dist}.guardada`)
      const dado = await respostaEnvio(ctx, { cartao })
      renameSync(`${dist}.guardada`, dist)
      igual(dado.ok, false)
      assert.match(dado.saida, /não existe/)
      assert.ok(
        !sessaoAt(ctx, SLUG_A).cartoesDeEscrita[cartao].consumido,
        'o ok não foi gasto por uma cópia que falhou'
      )
      const r = await respostaEnvio(ctx, { cartao })
      igual(r.ok, true, JSON.stringify(r))
      igual(chamadasDoAmbiente(ctx).length, 1)
      assert.ok(sessaoAt(ctx, SLUG_A).cartoesDeEscrita[cartao].consumido)
      // o que sobrou da espera nunca fica: nenhuma pasta debaixo da sessão
      assert.ok(!existsSync(esperasDoEnvio(ctx)) || readdirSync(esperasDoEnvio(ctx)).length === 0)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'envio: sem cartão vai como envio-de-prova (sem a variável do digest, mesmo com uma solta no ambiente de quem chama) e vale também para a pasta de provas da atividade; link na origem não é copiado nem seguido; arquivo oculto e nome de segredo SEGUEM (a guarda é da VPS); resultado ok:false do ambiente.mjs é resultado; ponte da VPS antiga é falha de transporte; a área some em todos os casos',
  async () => {
    const ctx = iniciarMulti()
    const antes = process.env.MIKOSHI_DIGEST_ESPERADO
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      const dir = plantarOrigemDeEnvio(ctx)
      writeFileSync(join(dir, '.env'), 'SEGREDO=1')
      symlinkSync('/etc/hostname', join(dir, 'ligacao'))
      mkdirSync(join(dir, 'pasta-real'))
      writeFileSync(join(dir, 'pasta-real/x.txt'), 'x')
      symlinkSync(join(dir, 'pasta-real'), join(dir, 'pasta-link'))
      process.env.MIKOSHI_DIGEST_ESPERADO = 'solta'.padEnd(32, '0')
      let id = pedirEnvio(ctx)
      let r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, true, JSON.stringify(r))
      let c = chamadasDoAmbiente(ctx)
      igual(c.length, 1)
      igual([c[0].argv[1], c[0].digest], ['envio-de-prova', null])
      igual(
        c[0].espera,
        {
          ...ARVORE_ESPERADA_DO_ENVIO,
          '.env': Buffer.from('SEGREDO=1').toString('base64'),
          'pasta-real/x.txt': Buffer.from('x').toString('base64')
        },
        'sem link e sem filtro por nome'
      )
      assert.match(
        ctx.logs.filter((l) => /ambiente a pedido envio/.test(l)).at(-1),
        /envio homolog projetos\/laboratorio\/A \(sem cartão\): ok, 5 arquivo\(s\) e 0\.0 MB na espera/
      )
      // a pasta de provas da atividade (e uma subpasta dela)
      const provas = join(casaDaInstanciaA(ctx), `atividades/${SLUG_A}/provas/tela-20261219-101500`)
      mkdirSync(provas, { recursive: true })
      writeFileSync(join(provas, 'captura.png'), BINARIO_DO_ENVIO)
      r = await respostaEnvio(ctx, { texto: { origem: `atividades/${SLUG_A}/provas` } })
      igual(r.ok, true, JSON.stringify(r))
      c = chamadasDoAmbiente(ctx)
      igual(Object.keys(c[1].espera), ['tela-20261219-101500/captura.png'])
      // a guarda da VPS recusou: é resultado
      modoDoAmbiente(ctx, 'guarda')
      r = await respostaEnvio(ctx)
      igual([r.ok, r.resultado.ok], [true, false])
      assert.match(r.resultado.saida, /a guarda recusou/)
      assert.match(
        ctx.logs.filter((l) => /ambiente a pedido envio/.test(l)).at(-1),
        /recusado pela guarda/
      )
      // ponte antiga: falha de transporte, e a mesma em modo com cartão
      modoDoAmbiente(ctx, 'antigo')
      r = await respostaEnvio(ctx)
      igual(r.ok, false)
      assert.match(r.saida, /a ponte da VPS ainda não sabe enviar arquivos a pedido/)
      const cartao = await aprovarEnvio(ctx)
      r = await respostaEnvio(ctx, { cartao })
      igual(r.ok, false)
      assert.match(r.saida, /ainda não sabe enviar arquivos/)
      // em todos os casos a área foi apagada
      igual(opsDe(ctx, 'envio-apagar-espera'), opsDe(ctx, 'envio-espera'))
      assert.ok(!existsSync(esperasDoEnvio(ctx)) || readdirSync(esperasDoEnvio(ctx)).length === 0)
      // (o estado guarda os nomes das pastas espelhadas de provas/, de outro mecanismo: 'captura.png' não entra na conferência)
      semAmbienteNoRegistro(ctx, [DESTINO_ENVIO, 'SEGREDO', 'x.txt', 'pasta-real'])
    } finally {
      if (antes === undefined) delete process.env.MIKOSHI_DIGEST_ESPERADO
      else process.env.MIKOSHI_DIGEST_ESPERADO = antes
      await limpar(ctx)
    }
  }
)

await caso(
  'envio: os tetos (mais de 200 MB, mais de 5000 arquivos) recusam antes de copiar qualquer byte; o auxiliar da VPS valida de novo (modo, destino, digest, área de espera, tetos) e o fim da atividade apaga as áreas de espera do envio',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      const grande = join(casaDaInstanciaA(ctx), 'projetos/laboratorio/A/grande')
      mkdirSync(grande, { recursive: true })
      writeFileSync(join(grande, 'enorme.bin'), '')
      truncateSync(join(grande, 'enorme.bin'), 201 * 1024 * 1024) // esparso: não custa disco
      let r = await respostaEnvio(ctx, { texto: { origem: 'projetos/laboratorio/A/grande' } })
      igual(r.ok, false)
      assert.match(r.saida, /mais de 200 MB/)
      const muitos = join(casaDaInstanciaA(ctx), 'projetos/laboratorio/A/muitos')
      mkdirSync(muitos, { recursive: true })
      for (let i = 0; i < 5001; i++) writeFileSync(join(muitos, `f${i}`), '')
      r = await respostaEnvio(ctx, { texto: { origem: 'projetos/laboratorio/A/muitos' } })
      igual(r.ok, false)
      assert.match(r.saida, /mais de 5000 arquivos/)
      igual(
        [opsDe(ctx, 'envio-espera'), chamadasDoAmbiente(ctx).length],
        [0, 0],
        'nada foi copiado'
      )
      // exatamente 5000 passa
      rmSync(join(muitos, 'f0'))
      rmSync(join(muitos, 'f1'))
      writeFileSync(join(muitos, 'f1'), 'x')
      r = await respostaEnvio(ctx, { texto: { origem: 'projetos/laboratorio/A/muitos' } })
      igual(r.ok, true, JSON.stringify(r))
      igual(Object.keys(chamadasDoAmbiente(ctx)[0].espera).length, 5000)

      // o auxiliar da VPS: a última barreira da forma
      const args = {
        apelido: 'laboratorio',
        pasta: 'projetos/laboratorio/A',
        ambiente: 'homolog',
        chave: chaveAt(SLUG_A),
        id: 'amb-0001-abcdef',
        destino: DESTINO_ENVIO,
        modo: 'prova',
        timeoutMs: 20_000
      }
      await ctx.exe.vpsOp('envio-espera', { chave: args.chave, id: args.id })
      writeFileSync(join(esperasDoEnvio(ctx, args.id), 'a.txt'), 'a')
      const antes = chamadasDoAmbiente(ctx).length
      const chama = (extra) => ctx.exe.vpsOp('ambiente-envio', { ...args, ...extra })
      for (const [extra, rotulo] of [
        [{ modo: 'tudo' }, 'modo'],
        [{ destino: 'relativo' }, 'destino relativo'],
        [{ destino: '/a/../b' }, 'destino com ..'],
        [{ destino: '/a b' }, 'destino com espaço'],
        [{ digest: DIGEST_ENVIO }, 'prova com digest'],
        [{ modo: 'cartao' }, 'cartão sem digest'],
        [{ modo: 'cartao', digest: 'xyz' }, 'digest fora da forma'],
        [{ id: 'amb-9999-naoexiste' }, 'sem área de espera'],
        [{ pasta: 'projetos/outro/A' }, 'pasta de outro apelido'],
        [{ ambiente: 'a/b' }, 'ambiente com barra']
      ]) {
        const x = await chama(extra)
        igual(x.ok, false, `${rotulo}: ${JSON.stringify(x)}`)
      }
      igual(chamadasDoAmbiente(ctx).length, antes, 'nada rodou')
      // espera vazia e com link: recusadas
      await ctx.exe.vpsOp('envio-espera', { chave: args.chave, id: 'amb-0002-vazia00' })
      let x = await chama({ id: 'amb-0002-vazia00' })
      assert.match(x.saida, /vazia/)
      symlinkSync('/etc/hostname', join(esperasDoEnvio(ctx, args.id), 'ligacao'))
      x = await chama({})
      igual(x.ok, false, 'link na espera')
      rmSync(join(esperasDoEnvio(ctx, args.id), 'ligacao'))
      // forma boa nos dois modos
      x = await chama({})
      igual([x.ok, x.arquivos, x.bytes], [true, 1, 1], JSON.stringify(x))
      x = await chama({ modo: 'cartao', digest: DIGEST_ENVIO })
      igual(x.ok, true)
      const d = chamadasDoAmbiente(ctx).slice(antes)
      igual([d[0].argv[1], d[0].digest], ['envio-de-prova', null])
      igual([d[1].argv[1], d[1].digest], ['envio', DIGEST_ENVIO])

      // o fim da atividade apaga as áreas de espera do envio (junto das da prova de tela)
      assert.ok(existsSync(esperasDoEnvio(ctx, args.id)))
      await ctx.exe.fecharTela(sessaoAt(ctx, SLUG_A))
      assert.ok(!existsSync(esperasDoEnvio(ctx)), 'a pasta da sessão no envio sumiu')
    } finally {
      await limpar(ctx)
    }
  }
)

const DADOS = (operacao, extra = {}) => JSON.stringify({ operacao, ...extra })
const pedirDados = (ctx, texto, campos = {}) =>
  pedirAmb(ctx, SLUG_A, { funcao: 'dados-de-teste', texto, timeoutMs: 600_000, ...campos })
const abrirCartaoDeDados = (ctx, c = {}) =>
  abrirCartaoDeEscrita(ctx, SLUG_A, {
    id: c.id,
    texto: c.texto ?? 'Criar os dados de teste em homolog? Só o botão Executar roda.',
    acao: {
      funcao: 'dados-de-teste',
      ambiente: c.ambiente ?? 'homolog',
      pasta: c.pasta ?? 'projetos/laboratorio/A',
      operacao: c.operacao ?? 'criar'
    }
  })

await caso(
  'dados de teste: com o cartão do dono roda "dados-de-teste <operacao> [ambiente]" e o ok é de uso único; sem cartão roda "dados-de-teste-sem-cartao"; operação diferente da do cartão, ambiente do texto diferente do pedido, operação inválida e cartão de outra função são recusados sem ir à VPS; ponte antiga é falha de transporte; o registro leva a operação',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      const dir = join(ctx.m.vpsReal, 'projetos/laboratorio/A')
      let cartao = await abrirCartaoDeDados(ctx)
      await responderComoDono(ctx, SLUG_A, cartao, 'Executar — ok')
      let r = await respostaDeAmb(ctx, SLUG_A, pedirDados(ctx, DADOS('criar'), { cartao }))
      igual(r.ok, true, JSON.stringify(r))
      igual(r.resultado.saida, 'feito: dados-de-teste')
      let c = chamadasDoAmbiente(ctx)
      igual(
        c[0].argv,
        [dir, 'dados-de-teste', 'criar', 'homolog'],
        'sem ambiente no texto: o ambiente do PEDIDO (o que o cartão cobre) vai à CLI do mesmo jeito'
      )
      igual([c[0].digest, c[0].branches], [null, null])
      assert.match(
        ctx.logs.filter((l) => /ambiente a pedido dados-de-teste/.test(l)).at(-1),
        /dados-de-teste criar homolog projetos\/laboratorio\/A \(com cartão\): ok em \d+ ms$/
      )
      // uso único
      r = await respostaDeAmb(ctx, SLUG_A, pedirDados(ctx, DADOS('criar'), { cartao }))
      igual(r.ok, false)
      assert.match(r.saida, /já foi usado/)
      // o ambiente do pedido sempre vai como argumento (o do texto, quando vem, é o mesmo: o executor confere)
      cartao = await abrirCartaoDeDados(ctx, { operacao: 'limpar' })
      await responderComoDono(ctx, SLUG_A, cartao, 'Executar — ok')
      r = await respostaDeAmb(
        ctx,
        SLUG_A,
        pedirDados(ctx, DADOS('limpar', { ambiente: 'homolog' }), { cartao })
      )
      igual(r.ok, true, JSON.stringify(r))
      c = chamadasDoAmbiente(ctx)
      igual(c[1].argv, [dir, 'dados-de-teste', 'limpar', 'homolog'])
      // sem cartão: a VPS decide
      r = await respostaDeAmb(ctx, SLUG_A, pedirDados(ctx, DADOS('criar')))
      igual(r.ok, true, JSON.stringify(r))
      igual(chamadasDoAmbiente(ctx)[2].argv, [dir, 'dados-de-teste-sem-cartao', 'criar', 'homolog'])
      assert.match(
        ctx.logs.filter((l) => /ambiente a pedido dados-de-teste/.test(l)).at(-1),
        /\(sem cartão\): ok/
      )
      // recusas: nada vai à VPS
      const antes = [chamadasDoAmbiente(ctx).length, opsDe(ctx, 'ambiente-dados')]
      cartao = await abrirCartaoDeDados(ctx, { operacao: 'criar' })
      await responderComoDono(ctx, SLUG_A, cartao, 'Executar — ok')
      for (const [texto, motivo, rotulo, campos] of [
        [DADOS('limpar'), /operação diferentes/, 'operação diferente da do cartão', { cartao }],
        [DADOS('criar'), /ambiente, pasta/, 'ambiente diferente', { cartao, ambiente: 'outro' }],
        [
          DADOS('criar'),
          /ambiente, pasta/,
          'pasta diferente',
          { cartao, pasta: 'projetos/laboratorio/B' }
        ],
        [DADOS('apagar'), /"criar" ou "limpar"/, 'operação inválida', {}],
        [
          DADOS('criar', { ambiente: 'producao' }),
          /mesmo do pedido/,
          'ambiente do texto diferente',
          {}
        ],
        ['{}', /"criar" ou "limpar"/, 'sem operação', {}]
      ]) {
        r = await respostaDeAmb(ctx, SLUG_A, pedirDados(ctx, texto, campos))
        igual(r.ok, false, rotulo)
        assert.match(r.saida, motivo, rotulo)
      }
      // o cartão de envio (e o de escrita) não vale para dados de teste
      const doEnvio = await aprovarEnvio(ctx)
      r = await respostaDeAmb(ctx, SLUG_A, pedirDados(ctx, DADOS('criar'), { cartao: doEnvio }))
      assert.match(r.saida, /outra função/)
      const daEscrita = await abrirCartaoDeEscrita(ctx, SLUG_A)
      await responderComoDono(ctx, SLUG_A, daEscrita, 'Executar — ok')
      r = await respostaDeAmb(ctx, SLUG_A, pedirDados(ctx, DADOS('criar'), { cartao: daEscrita }))
      assert.match(r.saida, /outra função/)
      igual([chamadasDoAmbiente(ctx).length, opsDe(ctx, 'ambiente-dados')], antes, 'nada foi à VPS')
      // ponte antiga e guarda
      modoDoAmbiente(ctx, 'guarda')
      r = await respostaDeAmb(ctx, SLUG_A, pedirDados(ctx, DADOS('criar')))
      igual([r.ok, r.resultado.ok], [true, false])
      modoDoAmbiente(ctx, 'antigo')
      r = await respostaDeAmb(ctx, SLUG_A, pedirDados(ctx, DADOS('criar')))
      igual(r.ok, false)
      assert.match(r.saida, /ainda não sabe criar dados de teste a pedido/)
      // o auxiliar da VPS valida a operação de novo
      for (const extra of [
        { operacao: 'apagar' },
        { operacao: undefined },
        { modo: 'tudo' },
        { ambienteDoTexto: 'a/b' }
      ]) {
        const x = await ctx.exe.vpsOp('ambiente-dados', {
          apelido: 'laboratorio',
          pasta: 'projetos/laboratorio/A',
          ambiente: 'homolog',
          modo: 'prova',
          operacao: 'criar',
          timeoutMs: 20_000,
          ...extra
        })
        igual(x.ok, false, JSON.stringify(extra))
      }
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'legado: as rotas chegam ao ambiente.mjs "ler-legado <ambiente>" no stdin, exatas (aspas, acento, crase, cifrão); 6 rotas, rota com quebra de linha ou vazia e pedido com cartão são recusados sem ir à VPS; o registro leva só QUANTAS rotas; guarda e ponte antiga; o auxiliar valida de novo',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      const pedirLegado = (rotas, campos = {}) =>
        respostaDeAmb(
          ctx,
          SLUG_A,
          pedirAmb(ctx, SLUG_A, {
            funcao: 'ler-legado',
            texto: JSON.stringify({ rotas }),
            timeoutMs: 420_000,
            ...campos
          })
        )
      const rotas = ['/legado/pedido?id=7&x="a b"', 'cadastro/açúcar', "$(id) `x` 'y'"]
      let r = await pedirLegado(rotas)
      igual(r.ok, true, JSON.stringify(r))
      igual(r.resultado.saida, 'feito: ler-legado')
      let c = chamadasDoAmbiente(ctx)
      igual(c.length, 1)
      igual(c[0].argv, [join(ctx.m.vpsReal, 'projetos/laboratorio/A'), 'ler-legado', 'homolog'])
      igual(JSON.parse(c[0].stdin), { rotas }, 'as rotas exatas no stdin')
      igual(c[0].digest, null)
      igual(opsDe(ctx, 'ambiente-legado'), 1)
      const linha = ctx.logs.find((l) => /ambiente a pedido ler-legado/.test(l))
      assert.match(
        linha,
        /ler-legado homolog projetos\/laboratorio\/A \(3 rota\(s\)\): ok em \d+ ms$/,
        linha
      )
      semAmbienteNoRegistro(ctx, [
        'cadastro',
        'legado/pedido',
        'açúcar',
        '$(id)',
        'feito: ler-legado'
      ])
      // recusas
      const cartao = await abrirCartaoDeEscrita(ctx, SLUG_A)
      await responderComoDono(ctx, SLUG_A, cartao, 'Executar — ok')
      for (const [valor, campos, motivo, rotulo] of [
        [Array(6).fill('/x'), {}, /de 1 a 5 textos/, 'seis rotas'],
        [[], {}, /de 1 a 5 textos/, 'nenhuma rota'],
        [['/a\n/b'], {}, /sem quebra de linha/, 'quebra de linha'],
        [[''], {}, /de 1 a 5 textos/, 'rota vazia'],
        [['x'.repeat(301)], {}, /de 1 a 5 textos/, 'rota longa'],
        [['/a'], { cartao }, /levam cartão/, 'com cartão']
      ]) {
        r = await pedirLegado(valor, campos)
        igual(r.ok, false, rotulo)
        assert.match(r.saida, motivo, rotulo)
      }
      igual(
        [chamadasDoAmbiente(ctx).length, opsDe(ctx, 'ambiente-legado')],
        [1, 1],
        'nada foi à VPS'
      )
      // guarda (resultado) e ponte antiga (transporte)
      modoDoAmbiente(ctx, 'guarda')
      r = await pedirLegado(['/a'])
      igual([r.ok, r.resultado.ok], [true, false])
      modoDoAmbiente(ctx, 'antigo')
      r = await pedirLegado(['/a'])
      igual(r.ok, false)
      assert.match(r.saida, /ainda não sabe ler o legado a pedido/)
      // o auxiliar da VPS: forma do stdin
      const args = {
        apelido: 'laboratorio',
        pasta: 'projetos/laboratorio/A',
        ambiente: 'homolog',
        timeoutMs: 20_000
      }
      const antes = chamadasDoAmbiente(ctx).length
      for (const entrada of [
        'não é json',
        '{}',
        JSON.stringify({ rotas: Array(6).fill('x') }),
        JSON.stringify({ rotas: ['a\nb'] }),
        JSON.stringify({ rotas: [7] })
      ]) {
        const x = await ctx.exe.vpsOp('ambiente-legado', args, { entrada: Buffer.from(entrada) })
        igual(x.ok, false, entrada)
      }
      igual(chamadasDoAmbiente(ctx).length, antes)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'B3b: o pior caso de linha de comando das ops novas (campos no teto) fica abaixo de 60 000 bytes, e o stdin leva as rotas',
  () => {
    const k = 'k'.repeat(64)
    const base = join('/', 'x'.repeat(100))
    const pasta = `projetos/${'a'.repeat(290)}`
    const comum = {
      apelido: 'a'.repeat(41),
      pasta,
      ambiente: 'é'.repeat(60),
      timeoutMs: 600_000,
      base
    }
    const pior = {
      'auxiliar-vps.mjs': {
        'ambiente-envio': {
          ...comum,
          chave: k,
          id: 'i'.repeat(64),
          destino: `/${'d'.repeat(299)}`,
          modo: 'cartao',
          digest: 'f'.repeat(128)
        },
        'ambiente-dados': {
          ...comum,
          modo: 'cartao',
          operacao: 'limpar',
          ambienteDoTexto: 'é'.repeat(60)
        },
        'ambiente-legado': comum,
        'envio-espera': { chave: k, id: 'i'.repeat(64), base },
        'envio-apagar-espera': { chave: k, id: 'i'.repeat(64), base }
      },
      'auxiliar-instancia.mjs': {
        'listar-envio': {
          origem: `projetos/laboratorio/${'o'.repeat(270)}`,
          apelido: 'a'.repeat(41),
          slug: 's'.repeat(160),
          base
        }
      }
    }
    let maior = 0
    for (const [arquivo, ops] of Object.entries(pior))
      for (const [op, args] of Object.entries(ops)) {
        const n = comandoDoAuxiliar(arquivo, op, args).length
        maior = Math.max(maior, n)
        assert.ok(n < 60_000, `${arquivo} ${op}: ${n} bytes de linha de comando`)
      }
    console.log(`   · pior linha de comando das ops novas: ${maior} bytes`)
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// LOTE B3b, A JUNÇÃO (19/12): o envio de arquivos, os dados de teste e o legado com os DOIS LADOS de verdade. Do lado da instância: o cartão que a
// `perguntar()` REAL grava (a `acao` e o texto vêm das funções do bundle, o texto do molde `textoDoCartaoDeEnvio`, a prévia da guarda real
// `avaliarEnvio`), o cliente real do canal e a pasta de origem de verdade; do lado da VPS: o executor real e a CLI REAL (`ponte/ambiente.mjs` com
// `ambiente-b3b.mjs`, os bundles e o cliente copiados para a "VPS" de mentira) com um `ambientes.json` e um `navegador.json` de mentira. O que é de
// mentira é só o ssh (`AMBIENTE_SSH_CMD`): ele registra o que recebeu e, no envio, EXECUTA o script remoto de verdade (`mkdir && tar -x && find | md5sum`)
// num sandbox local, de modo que a impressão digital "remota" é a do `md5sum` de verdade. Os dois lados foram escritos por agentes diferentes em cima
// de um contrato em texto: estes casos são o que os prova encaixados.
// ---------------------------------------------------------------------------------------------------------------------
const SSH_DE_MENTIRA_B3B = `
import { appendFileSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
const remoto = process.argv[process.argv.length - 1] || ''
const raiz = process.env.FAKE_SSH_SANDBOX
const noSandbox = (t) => t.split('/var/www/prova').join(raiz + '/var/www/prova')
const reg = { remoto, digestEsperado: process.env.MIKOSHI_DIGEST_ESPERADO ?? null }
const gravar = () => appendFileSync(process.env.FAKE_SSH_LOG, JSON.stringify(reg) + '\\n')
if (remoto.includes("tar -C '")) {
  // o envio: o tar chega pelo stdin e o script remoto roda de verdade no sandbox
  const partes = []
  for await (const p of process.stdin) partes.push(p)
  const r = spawnSync('sh', ['-c', noSandbox(remoto)], { input: Buffer.concat(partes), encoding: 'utf8' })
  reg.status = r.status
  reg.saida = r.stdout
  gravar()
  process.stdout.write(r.stdout)
  process.stderr.write(r.stderr ?? '')
  process.exit(r.status ?? 1)
}
const ls = /ls -d '([^']+)'/.exec(remoto)
if (ls) {
  gravar()
  if (existsSync(noSandbox(ls[1]))) { process.stdout.write(ls[1] + '\\n'); process.exit(0) }
  process.exit(2)
}
gravar()
if (remoto.includes('FALHA')) { process.stderr.write('falha simulada\\n'); process.exit(3) }
if (remoto.includes('ler-api.php')) { process.stdout.write('LEGADO-RESPONDEU: ' + remoto.slice(remoto.indexOf('php ')) + '\\n'); process.exit(0) }
process.stdout.write('feito: ' + remoto + '\\n')
`

/**
 * Roda a `perguntar()` de verdade num processo à parte (HOME descartável) para cada pedido de cartão de ENVIO ou de DADOS DE TESTE e devolve o texto do
 * `.pergunta.json` que ela gravou, byte a byte. A `acao`, o texto e a prévia vêm das MESMAS funções que a ferramenta usa (bundle `ambientes`:
 * `origemDoEnvioRelativaACasa`, `acaoDeEnvioDoCartao`, `textoDoCartaoDeEnvio`, `acaoDeDadosDoCartao`; `ambiente.mjs`: `avaliarEnvio` e
 * `impressaoDigitalLocal`); só a moldura das opções é repetida (a suíte da ponte confere a fonte).
 */
const CARTOES_DE_ENVIO_E_DADOS = `
import { pathToFileURL } from 'node:url'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const [, , , , , ponte, ambientes, ambienteMjs, casa, pastaDoProjeto, entrada, saida] = process.argv
const pedidos = JSON.parse(readFileSync(entrada, 'utf8'))
const pa = await import(pathToFileURL(ponte).href)
const b = await import(pathToFileURL(ambientes).href)
const amb = await import(pathToFileURL(ambienteMjs).href)
const arquivo = join(process.env.HOME, 'mikoshi-ponte', 'sessoes', 'cartao-teste.pergunta.json')
const escrever = process.stdout.write.bind(process.stdout)
const gravados = []
for (const p of pedidos) {
  let acao
  let texto
  let rotulo
  if (p.funcao === 'envio') {
    // a prévia REAL da guarda (a que a ferramenta usa antes do cartão): origem absoluta, contagem de arquivos e de bytes
    const previa = amb.avaliarEnvio(pastaDoProjeto, p.ambiente, join(casa, p.origem), p.destino, [join(casa, 'atividades')])
    if (!previa.ok) throw new Error('a guarda local recusou: ' + previa.motivo)
    const rel = b.origemDoEnvioRelativaACasa(previa.origem, casa)
    const digest = amb.impressaoDigitalLocal(previa.origem)
    acao = b.acaoDeEnvioDoCartao(pastaDoProjeto, p.ambiente, rel, p.destino, digest, previa.arquivos, previa.bytes, casa)
    texto = b.textoDoCartaoDeEnvio({ ambiente: p.ambiente, origem: rel, destino: p.destino, porque: 'teste da junção do envio', arquivos: previa.arquivos, bytes: previa.bytes, digest, naInstancia: true })
    rotulo = 'Permissão · envio ao servidor'
  } else {
    acao = b.acaoDeDadosDoCartao(pastaDoProjeto, p.ambiente, p.operacao, casa)
    texto = 'Posso ' + (p.operacao === 'criar' ? 'CRIAR' : 'LIMPAR') + ' dados de teste em "' + p.ambiente + '"?'
    rotulo = 'Permissão · dados de teste'
  }
  process.stdout.write = () => true
  try {
    pa.perguntar({
      tipo: 'pergunta',
      natureza: 'permissao',
      rotulo,
      texto,
      frase: 'Teste da junção.',
      opcoes: [
        { rotulo: 'Executar', porque: 'Roda uma vez.' },
        { rotulo: 'Não executar', porque: 'Nada roda.' }
      ],
      ...(acao ? { acao } : {})
    })
  } finally {
    process.stdout.write = escrever
  }
  gravados.push(readFileSync(arquivo, 'utf8'))
  await new Promise((r) => setTimeout(r, 5)) // o id é Date.now()
}
writeFileSync(saida, JSON.stringify(gravados))
process.exit(0)
`
function cartoesDeEnvioEDados(pedidos, { casa, projeto = 'projetos/laboratorio/A' }) {
  const lar = mkdtempSync(join(tmpdir(), 'cartao-b3b-'))
  try {
    mkdirSync(join(lar, 'mikoshi-ponte', 'sessoes'), { recursive: true })
    const script = join(lar, 'cartoes.mjs')
    writeFileSync(script, CARTOES_DE_ENVIO_E_DADOS)
    writeFileSync(join(lar, 'entrada.json'), JSON.stringify(pedidos))
    execFileSync(
      process.execPath,
      [
        script,
        'modelo',
        'sessao',
        'cartao-teste',
        join(PONTE_DO_REPO, 'ponte-arquiteta.mjs'),
        join(PONTE_DO_REPO, 'ambientes.bundle.mjs'),
        join(PONTE_DO_REPO, 'ambiente.mjs'),
        casa,
        join(casa, projeto),
        join(lar, 'entrada.json'),
        join(lar, 'saida.json')
      ],
      { env: { ...process.env, HOME: lar }, timeout: 60_000, stdio: ['ignore', 'ignore', 'pipe'] }
    )
    return JSON.parse(readFileSync(join(lar, 'saida.json'), 'utf8'))
  } finally {
    rmSync(lar, { recursive: true, force: true })
  }
}

const AMBIENTES_DA_JUNCAO = {
  // com prova sem cartão em /var/www/prova, kit de leitura do legado e escrita liberada
  homolog: {
    host: 'h-homolog',
    pasta: '/srv/app',
    branchBase: 'homolog',
    escrita: true,
    leituraExtra: ['/var/www/prova'],
    escritaExtra: ['/var/www/prova'],
    provaSemCartao: { pasta: '/var/www/prova' },
    kitDeProva: { pasta: 'kit-leitura', base: 'https://api.teste/index.php', raiz: '/srv/app/api' }
  },
  producao: { host: 'h-prod', pasta: '/srv/prod', branchBase: 'master', escrita: true }
}
const fichaDeQa = (extra = {}) => ({
  hosts: [],
  logins: {},
  ambienteDeTeste: 'homolog',
  podeCriarDados: false,
  dadosDeTeste: { criar: ['php artisan vps:semear', 'php artisan vps:depois'], limpar: ['php artisan vps:limpar'] },
  ...extra
})
const pastaIaDe = (raiz) => join(raiz, 'projetos', 'laboratorio', 'A', 'docs', '.IA', 'environment')
const ARQUIVOS_DA_CLI_REAL = [
  'ambiente.mjs',
  'ambiente-b3b.mjs',
  'ambientes.bundle.mjs',
  'navegador.bundle.mjs',
  'ambiente-por-procuracao.mjs'
]
const BINARIO_DA_JUNCAO = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 31 + 7) % 256))

/**
 * Põe a CLI real e a ficha de mentira na "VPS"; devolve o que os casos leem. As variáveis do ssh de mentira vão para o ambiente deste processo (o
 * filho da VPS as herda) e quem chama as devolve no `finally` (`guardarEnv`).
 */
function plantarCliRealDoB3b(ctx, { ficha = fichaDeQa() } = {}) {
  const ponte = join(ctx.m.vpsHome, 'mikoshi-ponte')
  for (const arq of ARQUIVOS_DA_CLI_REAL)
    writeFileSync(join(ponte, arq), readFileSync(join(PONTE_DO_REPO, arq)))
  const dirVps = pastaIaDe(ctx.m.vpsReal)
  mkdirSync(join(dirVps, 'kit-leitura'), { recursive: true })
  writeFileSync(join(dirVps, 'ambientes.json'), JSON.stringify(AMBIENTES_DA_JUNCAO))
  writeFileSync(join(dirVps, 'navegador.json'), JSON.stringify(ficha))
  writeFileSync(join(dirVps, 'kit-leitura', 'ler-api.php'), '<?php echo "ler da VPS";')
  writeFileSync(join(dirVps, 'kit-leitura', 'LEIA.md'), 'kit da VPS')
  // a instância tem a CÓPIA da ficha de ambientes (a guarda local do envio a lê para a prévia) e uma ficha de QA DIFERENTE
  const dirInst = pastaIaDe(casaDoA(ctx))
  mkdirSync(dirInst, { recursive: true })
  writeFileSync(join(dirInst, 'ambientes.json'), JSON.stringify(AMBIENTES_DA_JUNCAO))
  const b3b = join(ctx.m.raiz, 'b3b')
  const sandbox = join(b3b, 'servidor')
  mkdirSync(join(sandbox, 'var/www/prova'), { recursive: true })
  const ssh = join(b3b, 'ssh-de-mentira.mjs')
  const log = join(b3b, 'ssh.jsonl')
  writeFileSync(ssh, SSH_DE_MENTIRA_B3B)
  writeFileSync(log, '')
  process.env.AMBIENTE_SSH_CMD = ssh
  process.env.FAKE_SSH_LOG = log
  process.env.FAKE_SSH_SANDBOX = sandbox
  return {
    sandbox,
    ssh: () =>
      readFileSync(log, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l)),
    fichaDaVps: (extra) => writeFileSync(join(dirVps, 'navegador.json'), JSON.stringify(fichaDeQa(extra))),
    fichaDaInstancia: (extra) => writeFileSync(join(dirInst, 'navegador.json'), JSON.stringify(fichaDeQa(extra)))
  }
}
const guardarEnv = (nomes) => {
  const antes = Object.fromEntries(nomes.map((n) => [n, process.env[n]]))
  return () => {
    for (const [n, v] of Object.entries(antes))
      if (v === undefined) delete process.env[n]
      else process.env[n] = v
  }
}
const ENV_DO_B3B = ['AMBIENTE_SSH_CMD', 'FAKE_SSH_LOG', 'FAKE_SSH_SANDBOX', 'MIKOSHI_DIGEST_ESPERADO']
const ambienteDaPonte = () => import(pathToFileURL(join(PONTE_DO_REPO, 'ambiente.mjs')).href)
const ambientesDaPonte = () =>
  import(pathToFileURL(join(PONTE_DO_REPO, 'ambientes.bundle.mjs')).href)
const ORIGEM_DA_JUNCAO = 'projetos/laboratorio/A/dist'
/** Uma pasta de envio difícil: subpastas, binário, arquivo oculto, nome com espaço e acento, pasta vazia, link de arquivo e link de pasta. */
function plantarOrigemDaJuncao(ctx, rel = ORIGEM_DA_JUNCAO) {
  const dir = join(casaDoA(ctx), rel)
  mkdirSync(join(dir, 'sub/fundo'), { recursive: true })
  mkdirSync(join(dir, 'vazia'), { recursive: true })
  writeFileSync(join(dir, 'index.html'), '<h1>oi</h1>\n')
  writeFileSync(join(dir, 'sub/app.bin'), BINARIO_DA_JUNCAO)
  writeFileSync(join(dir, 'sub/fundo/.oculto'), 'oculto não é filtrado\n')
  writeFileSync(join(dir, 'relatório final é ok.txt'), 'acento e espaço no NOME DO ARQUIVO\n')
  symlinkSync('index.html', join(dir, 'lfile'))
  symlinkSync('sub', join(dir, 'ldir'))
  return dir
}
/** Os arquivos comuns de uma pasta, sem seguir link: `{ 'rel/caminho': Buffer }` (o que o envio leva e o `find -type f` do servidor conta). */
function arquivosComuns(raiz) {
  const r = {}
  const anda = (dir, pre) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) anda(join(dir, e.name), `${pre}${e.name}/`)
      else if (e.isFile()) r[`${pre}${e.name}`] = readFileSync(join(dir, e.name))
    }
  }
  anda(raiz, '')
  return r
}
const pelaPonteLonga = (ctx, pedido) =>
  pelaPonte(ctx, pedido, { timeoutMs: 120_000, esperaMs: 140_000 })
const textoDoEnvio = (origem, destino) => JSON.stringify({ origem, destino })
const aprovarCartaoDaPonte = async (ctx, arquivo) => {
  const id = await levarCartaoDaPonte(ctx, arquivo)
  await responderComoDono(ctx, SLUG_A, id, OK_DA_WEB_COM_COMENTARIO)
  return id
}

await caso(
  'B3b junção envio: caminho feliz com as peças de verdade (guarda real, cartão da perguntar() real com o molde do texto, resposta no formato da web, cliente do canal, executor, CLI real na VPS): a pasta difícil (subpastas, binário, oculto, nome com acento e espaço, pasta vazia, link de arquivo e de pasta) chega ao servidor, a impressão digital do cartão = a da espera = a do md5sum remoto, e o ok é de uso único',
  async () => {
    const ctx = iniciarMulti()
    const volta = guardarEnv(ENV_DO_B3B)
    try {
      await lancarMulti(ctx)
      const vps = plantarCliRealDoB3b(ctx)
      const origem = plantarOrigemDaJuncao(ctx)
      const casa = casaDoA(ctx)
      const amb = await ambienteDaPonte()
      const DESTINO = '/var/www/prova/novo-a'
      const [arquivo] = cartoesDeEnvioEDados(
        [{ funcao: 'envio', ambiente: 'homolog', origem: ORIGEM_DA_JUNCAO, destino: DESTINO }],
        { casa }
      )
      const cartaoDaPonte = JSON.parse(arquivo)
      // o que o executor exige do cartão, campo a campo, com o que a ponte gravou
      const digest = amb.impressaoDigitalLocal(origem)
      igual(cartaoDaPonte.acao.funcao, 'envio')
      igual(
        [cartaoDaPonte.acao.ambiente, cartaoDaPonte.acao.pasta, cartaoDaPonte.acao.origem, cartaoDaPonte.acao.destino],
        ['homolog', 'projetos/laboratorio/A', ORIGEM_DA_JUNCAO, DESTINO]
      )
      igual(cartaoDaPonte.acao.digest, digest)
      for (const trecho of [ORIGEM_DA_JUNCAO, DESTINO, digest])
        assert.ok(cartaoDaPonte.texto.includes(trecho), `o texto do cartão não traz ${trecho}`)
      const id = await aprovarCartaoDaPonte(ctx, arquivo)
      const r = await pelaPonteLonga(ctx, {
        funcao: 'envio',
        nomeAmbiente: 'homolog',
        texto: textoDoEnvio(cartaoDaPonte.acao.origem, cartaoDaPonte.acao.destino),
        cartao: id
      })
      igual(r.ok, true, JSON.stringify(r).slice(0, 600))
      // 4 arquivos comuns chegaram (index.html, sub/app.bin, sub/fundo/.oculto, relatório…), e a impressão digital do remoto (md5sum de verdade) é a do cartão
      assert.match(
        r.saida,
        new RegExp(`^enviados \\d+ arquivo\\(s\\) para ${DESTINO.replace(/\//g, '\\/')}; lá chegaram: 4; impressão digital ${digest}, igual nos dois lados`),
        r.saida
      )
      const chamadas = vps.ssh()
      igual(chamadas.length, 1, 'uma chamada ao servidor')
      assert.ok(chamadas[0].remoto.includes(`mkdir -- '${DESTINO}'`))
      igual(chamadas[0].digestEsperado, digest, 'a CLI recebeu a impressão digital do CARTÃO')
      igual(chamadas[0].status, 0)
      // o servidor de mentira recebeu exatamente os arquivos comuns da origem, byte a byte, e nada de link nem de pasta vazia
      const chegou = join(vps.sandbox, DESTINO)
      igual(arquivosComuns(chegou), arquivosComuns(origem))
      igual(Object.keys(arquivosComuns(chegou)).sort(), [
        'index.html',
        'relatório final é ok.txt',
        'sub/app.bin',
        'sub/fundo/.oculto'
      ])
      assert.ok(!existsSync(join(chegou, 'lfile')) && !existsSync(join(chegou, 'ldir')) && !existsSync(join(chegou, 'vazia')))
      assert.ok(!existsSync(esperasDoEnvio(ctx, id)), 'a área de espera foi apagada')
      igual(registroDeCartoes(ctx)[id].consumido, true)
      igual(restosDoCanal(ctx), [])
      // uso único: o MESMO cartão outra vez volta antes de tocar o servidor
      const r2 = await pelaPonteLonga(ctx, {
        funcao: 'envio',
        nomeAmbiente: 'homolog',
        texto: textoDoEnvio(ORIGEM_DA_JUNCAO, DESTINO),
        cartao: id
      })
      igual(r2.ok, false)
      assert.match(r2.saida, new RegExp(`^${PREFIXO_VPS}: o ok desse cartão já foi usado`))
      igual(vps.ssh().length, 1)
      // a impressão digital FICA no estado de propósito (é o que o executor compara: o cartão guarda só hashes e ela); origem, destino e nomes não
      semAmbienteNoRegistro(ctx, [ORIGEM_DA_JUNCAO, DESTINO, 'relatório', 'app.bin'])
    } finally {
      volta()
      await limpar(ctx)
    }
  }
)

await caso(
  'B3b junção envio: um arquivo da origem mudado ENTRE o cartão e o pedido: a VPS recusa com "o conteúdo mudou depois do ok do Jean" e o servidor (ssh) não é chamado; o que o dono aprovou e o que foi mudado são impressões digitais diferentes',
  async () => {
    const ctx = iniciarMulti()
    const volta = guardarEnv(ENV_DO_B3B)
    try {
      await lancarMulti(ctx)
      const vps = plantarCliRealDoB3b(ctx)
      const origem = plantarOrigemDaJuncao(ctx)
      const casa = casaDoA(ctx)
      const amb = await ambienteDaPonte()
      const DESTINO = '/var/www/prova/novo-b'
      const [arquivo] = cartoesDeEnvioEDados(
        [{ funcao: 'envio', ambiente: 'homolog', origem: ORIGEM_DA_JUNCAO, destino: DESTINO }],
        { casa }
      )
      const id = await aprovarCartaoDaPonte(ctx, arquivo)
      const antes = amb.impressaoDigitalLocal(origem)
      appendFileSync(join(origem, 'index.html'), '<!-- mexido depois do ok -->\n')
      assert.notEqual(amb.impressaoDigitalLocal(origem), antes)
      const r = await pelaPonteLonga(ctx, {
        funcao: 'envio',
        nomeAmbiente: 'homolog',
        texto: textoDoEnvio(ORIGEM_DA_JUNCAO, DESTINO),
        cartao: id
      })
      igual(r.ok, false)
      igual(r.saida, 'recusado: o conteúdo mudou depois do ok do Jean')
      igual(vps.ssh().length, 0, 'o servidor nunca foi tocado')
      assert.ok(!existsSync(join(vps.sandbox, DESTINO)))
      assert.ok(!existsSync(esperasDoEnvio(ctx, id)), 'a área de espera some mesmo na recusa')
      // a recusa da VPS é RESULTADO (ok:true no envelope), nunca "sem acesso": a ferramenta não a confunde com o executor fora do ar
      assert.ok(!r.saida.includes(PREFIXO_VPS))
      const b = await ambientesDaPonte()
      igual([b.chegouAoServidor(r), b.leituraSemAcessoPelaVps(r)], [false, false])
      igual(restosDoCanal(ctx), [])
    } finally {
      volta()
      await limpar(ctx)
    }
  }
)

await caso(
  'B3b junção envio sem cartão: fora da pasta de prova da ficha da VPS recusa com "só roda com o ok do Jean no cartão" (sem tocar o servidor); dentro dela, de uma pasta de provas/ da atividade, roda sem a variável da impressão digital',
  async () => {
    const ctx = iniciarMulti()
    const volta = guardarEnv(ENV_DO_B3B)
    try {
      await lancarMulti(ctx)
      const vps = plantarCliRealDoB3b(ctx)
      plantarOrigemDaJuncao(ctx)
      const b = await ambientesDaPonte()
      // fora da pasta de prova: destino dentro da pasta do ambiente, mas não direto na de prova
      let r = await pelaPonteLonga(ctx, {
        funcao: 'envio',
        nomeAmbiente: 'homolog',
        texto: textoDoEnvio(ORIGEM_DA_JUNCAO, '/srv/app/novo-c')
      })
      igual(r.ok, false)
      assert.ok(r.saida.startsWith(b.RECUSA_ENVIO_SEM_CARTAO_DA_VPS), r.saida)
      assert.ok(!r.saida.includes(PREFIXO_VPS))
      igual(b.chegouAoServidor(r), false)
      igual(vps.ssh().length, 0)
      // dentro dela, de provas/ da atividade (o caminho do kit da ferramenta)
      const kit = join(casaDoA(ctx), 'atividades', SLUG_A, 'provas', 'kit-1')
      mkdirSync(kit, { recursive: true })
      writeFileSync(join(kit, 'script.php'), '<?php echo 1;')
      writeFileSync(join(kit, 'LEIA.md'), 'prova')
      process.env.MIKOSHI_DIGEST_ESPERADO = 'f'.repeat(32) // solta no ambiente de quem chama: o filho nunca a herda
      r = await pelaPonteLonga(ctx, {
        funcao: 'envio',
        nomeAmbiente: 'homolog',
        texto: textoDoEnvio(`atividades/${SLUG_A}/provas/kit-1`, '/var/www/prova/rota-x')
      })
      igual(r.ok, true, r.saida)
      assert.match(r.saida, /lá chegaram: 2; impressão digital [0-9a-f]{32}, igual nos dois lados/)
      const chamadas = vps.ssh()
      igual(chamadas.length, 1)
      igual(chamadas[0].digestEsperado, null, 'sem cartão não há impressão do cartão a conferir')
      igual(arquivosComuns(join(vps.sandbox, '/var/www/prova/rota-x')), arquivosComuns(kit))
      // prova em produção: nunca (a ficha da VPS não tem prova ali)
      r = await pelaPonteLonga(ctx, {
        funcao: 'envio',
        nomeAmbiente: 'producao',
        texto: textoDoEnvio(`atividades/${SLUG_A}/provas/kit-1`, '/var/www/prova/rota-y')
      })
      igual(r.ok, false)
      assert.match(r.saida, /^recusado: /)
      igual(vps.ssh().length, 1)
      igual(restosDoCanal(ctx), [])
    } finally {
      volta()
      await limpar(ctx)
    }
  }
)

await caso(
  'B3b junção dados de teste: a CLI real roda os comandos da ficha DA VPS em ordem (e não os da ficha da instância); sem cartão com a ficha da VPS exigindo cartão recusa com a frase que a ferramenta procura e a retentativa com o cartão certo roda; produção recusa sempre; o ambiente do pedido é o que vale mesmo sem ambiente no texto',
  async () => {
    const ctx = iniciarMulti()
    const volta = guardarEnv(ENV_DO_B3B)
    try {
      await lancarMulti(ctx)
      const vps = plantarCliRealDoB3b(ctx)
      // a ficha DA INSTÂNCIA manda comandos diferentes (e dispensa o cartão): nada disso pode valer
      vps.fichaDaInstancia({ podeCriarDados: true, dadosDeTeste: { criar: ['php artisan INSTANCIA:semear'], limpar: ['php artisan INSTANCIA:limpar'] } })
      const b = await ambientesDaPonte()
      const casa = casaDoA(ctx)
      const dados = (operacao, extra = {}) => ({
        funcao: 'dados-de-teste',
        nomeAmbiente: 'homolog',
        texto: JSON.stringify({ operacao, ambiente: 'homolog' }),
        ...extra
      })
      // 1) sem cartão, a ficha da VPS EXIGE o cartão: a frase de recusa é a que a ferramenta procura, e nada vai ao servidor
      let r = await pelaPonteLonga(ctx, dados('criar'))
      igual(r.ok, false)
      assert.ok(r.saida.startsWith(b.RECUSA_DADOS_SEM_CARTAO_DA_VPS), r.saida)
      igual(b.chegouAoServidor(r), false)
      igual(vps.ssh().length, 0)
      // 2) a retentativa com o cartão da ponte: o id do cartão aprovado vai no segundo pedido
      const [arquivo, outro] = cartoesDeEnvioEDados(
        [
          { funcao: 'dados-de-teste', ambiente: 'homolog', operacao: 'criar' },
          { funcao: 'dados-de-teste', ambiente: 'homolog', operacao: 'limpar' }
        ],
        { casa }
      )
      const cartaoCriar = JSON.parse(arquivo)
      igual(cartaoCriar.acao, { funcao: 'dados-de-teste', ambiente: 'homolog', pasta: 'projetos/laboratorio/A', operacao: 'criar' })
      const id = await aprovarCartaoDaPonte(ctx, arquivo)
      r = await pelaPonteLonga(ctx, dados('criar', { cartao: id }))
      igual(r.ok, true, r.saida)
      const rodados = vps.ssh().map((c) => c.remoto)
      igual(rodados.length, 2)
      assert.ok(rodados[0].includes('php artisan vps:semear') && rodados[1].includes('php artisan vps:depois'), 'em ordem, os da VPS')
      assert.ok(!rodados.join('\n').includes('INSTANCIA'), 'os comandos da ficha da instância nunca rodam')
      assert.match(r.saida, /\$ php artisan vps:semear[\s\S]*\[ok — comando 1 de 2\][\s\S]*\$ php artisan vps:depois[\s\S]*\[ok — comando 2 de 2\]/)
      igual(b.comandosRodadosDoTexto(r.saida).map((c) => [c.comando, c.ok, c.n, c.de]), [
        ['php artisan vps:semear', true, 1, 2],
        ['php artisan vps:depois', true, 2, 2]
      ])
      igual(registroDeCartoes(ctx)[id].consumido, true)
      await fecharCartaoDaPonte(ctx)
      // 3) o mesmo cartão de "criar" não vale para "limpar" (a operação é a do cartão)
      const idLimpar = await aprovarCartaoDaPonte(ctx, outro)
      r = await pelaPonteLonga(ctx, dados('criar', { cartao: idLimpar }))
      igual(r.ok, false)
      assert.match(r.saida, new RegExp(`^${PREFIXO_VPS}: o pedido não é o que o cartão mostrou ao dono`))
      igual(vps.ssh().length, 2)
      r = await pelaPonteLonga(ctx, dados('limpar', { cartao: idLimpar }))
      igual(r.ok, true, r.saida)
      assert.ok(vps.ssh().at(-1).remoto.includes('php artisan vps:limpar'))
      // 4) a ficha da VPS que dispensa o cartão: roda sem cartão
      vps.fichaDaVps({ podeCriarDados: true })
      const antes = vps.ssh().length
      r = await pelaPonteLonga(ctx, dados('criar'))
      igual(r.ok, true, r.saida)
      igual(vps.ssh().length, antes + 2)
      // 5) o ambiente do ENVELOPE manda: produção sem `ambiente` no texto recusa (antes a CLI caía no ambienteDeTeste da ficha e rodava lá)
      const marca = vps.ssh().length
      r = await pelaPonteLonga(ctx, {
        funcao: 'dados-de-teste',
        nomeAmbiente: 'producao',
        texto: JSON.stringify({ operacao: 'criar' })
      })
      igual(r.ok, false)
      assert.match(r.saida, /^recusado: .*é produção/)
      igual(vps.ssh().length, marca, 'produção nunca toca o servidor')
      // ...com o ambiente no texto igual ao do pedido, idem; e o texto com outro ambiente nem sai do executor
      r = await pelaPonteLonga(ctx, {
        funcao: 'dados-de-teste',
        nomeAmbiente: 'producao',
        texto: JSON.stringify({ operacao: 'criar', ambiente: 'producao' })
      })
      igual(r.ok, false)
      assert.match(r.saida, /^recusado: .*é produção/)
      r = await pelaPonteLonga(ctx, {
        funcao: 'dados-de-teste',
        nomeAmbiente: 'homolog',
        texto: JSON.stringify({ operacao: 'criar', ambiente: 'producao' })
      })
      igual(r.ok, false)
      assert.match(r.saida, new RegExp(`^${PREFIXO_VPS}: .*mesmo do pedido`))
      igual(vps.ssh().length, marca)
      // 6) ficha da VPS que declara produção como ambienteDeTeste: nem assim
      vps.fichaDaVps({ podeCriarDados: true, ambienteDeTeste: 'producao' })
      r = await pelaPonteLonga(ctx, {
        funcao: 'dados-de-teste',
        nomeAmbiente: 'producao',
        texto: JSON.stringify({ operacao: 'criar', ambiente: 'producao' })
      })
      igual(r.ok, false)
      assert.match(r.saida, /^recusado: .*é produção/)
      igual(vps.ssh().length, marca)
      igual(restosDoCanal(ctx), [])
    } finally {
      volta()
      await limpar(ctx)
    }
  }
)

await caso(
  'B3b junção legado: a CLI real lê o kit da ficha DA VPS (não o da instância), manda o kit à pasta de prova e roda a leitura; as rotas chegam pelo stdin e o texto volta; 6 rotas e rota fora da regra são recusadas antes da VPS',
  async () => {
    const ctx = iniciarMulti()
    const volta = guardarEnv(ENV_DO_B3B)
    try {
      await lancarMulti(ctx)
      const vps = plantarCliRealDoB3b(ctx)
      // o kit que a atividade tem na instância é outro: não pode ir ao servidor
      const kitInst = join(pastaIaDe(casaDoA(ctx)), 'kit-leitura')
      mkdirSync(kitInst, { recursive: true })
      writeFileSync(join(kitInst, 'ler-api.php'), '<?php echo "ler da INSTANCIA";')
      const legado = (rotas, extra = {}) => ({
        funcao: 'ler-legado',
        nomeAmbiente: 'homolog',
        texto: JSON.stringify({ rotas }),
        ...extra
      })
      const r = await pelaPonteLonga(ctx, legado(['clientes/1', 'listas/ie']))
      igual(r.ok, true, r.saida)
      assert.match(r.saida, /LEGADO-RESPONDEU: php \/var\/www\/prova\/kit-leitura-[0-9a-f]{8}\/ler-api\.php --base=https:\/\/api\.teste\/index\.php --raiz=\/srv\/app\/api --rota=clientes\/1 --rota=listas\/ie/)
      const chamadas = vps.ssh()
      igual(chamadas.length, 3, 'ls -d de leitura, envio do kit e a leitura')
      assert.ok(chamadas[0].remoto.includes("ls -d '/var/www/prova/kit-leitura-"))
      assert.ok(chamadas[1].remoto.includes("tar -C '/var/www/prova/kit-leitura-"))
      igual(chamadas[1].status, 0)
      // o kit que chegou ao sandbox é o da VPS (o texto do script dele), nunca o da instância
      const pastasDoKit = readdirSync(join(vps.sandbox, 'var/www/prova')).filter((n) => n.startsWith('kit-leitura-'))
      igual(pastasDoKit.length, 1)
      igual(readFileSync(join(vps.sandbox, 'var/www/prova', pastasDoKit[0], 'ler-api.php'), 'utf8'), '<?php echo "ler da VPS";')
      // segunda leitura: o kit desta versão já está lá (o `ls -d` acha), só a leitura roda
      const r2 = await pelaPonteLonga(ctx, legado(['clientes/2']))
      igual(r2.ok, true, r2.saida)
      igual(vps.ssh().length, 3 + 2, 'ls -d e leitura')
      // as recusas antes da VPS: 6 rotas, rota com ".." e rota com "?" (o executor aceita mais que a ponte: a ponte é a mais estrita)
      const aVps = opsDe(ctx, 'ambiente-legado')
      for (const rotas of [['a', 'b', 'c', 'd', 'e', 'f'], [], ['x'.repeat(301)]]) {
        const x = await pelaPonteLonga(ctx, legado(rotas))
        igual(x.ok, false)
        assert.match(x.saida, new RegExp(`^${PREFIXO_VPS}: `))
      }
      igual(opsDe(ctx, 'ambiente-legado'), aVps, 'nenhuma foi à VPS')
      // o que o executor deixa passar e a VPS recusa vem como RESULTADO "recusado: " (a ferramenta não o conta como leitura feita)
      for (const rota of ['../x', 'a?b=1', 'clientes 1']) {
        const x = await pelaPonteLonga(ctx, legado([rota]))
        igual(x.ok, false, rota)
        assert.match(x.saida, /^recusado: rota inválida/, `${rota}: ${x.saida}`)
      }
      igual(vps.ssh().length, 5, 'o servidor não foi tocado por rota inválida')
      // legado com cartão: o cliente nem sai
      const comCartao = await pelaPonteLonga(ctx, legado(['a'], { cartao: '123' }))
      assert.match(comCartao.saida, new RegExp(`^${PREFIXO_VPS}: `))
      igual(restosDoCanal(ctx), [])
    } finally {
      volta()
      await limpar(ctx)
    }
  }
)

await caso(
  'B3b junção cartões: o ok de um cartão de envio não autoriza escrita nem dados de teste, o de dados não autoriza envio nem escrita, o de escrita não autoriza envio nem dados (cliente real); nenhum é gasto pela tentativa errada e o certo ainda roda',
  async () => {
    const ctx = iniciarMulti()
    const volta = guardarEnv(ENV_DO_B3B)
    try {
      await lancarMulti(ctx)
      const vps = plantarCliRealDoB3b(ctx)
      plantarOrigemDaJuncao(ctx)
      const casa = casaDoA(ctx)
      const DESTINO = '/var/www/prova/novo-e'
      const [cartaoEnvio, cartaoDados] = cartoesDeEnvioEDados(
        [
          { funcao: 'envio', ambiente: 'homolog', origem: ORIGEM_DA_JUNCAO, destino: DESTINO },
          { funcao: 'dados-de-teste', ambiente: 'homolog', operacao: 'criar' }
        ],
        { casa }
      )
      const [cartaoEscrita] = cartoesDaPonte(['chmod g+s /srv/app/storage/logs'], { casa })
      const pedidos = {
        envio: { funcao: 'envio', nomeAmbiente: 'homolog', texto: textoDoEnvio(ORIGEM_DA_JUNCAO, DESTINO) },
        'dados-de-teste': { funcao: 'dados-de-teste', nomeAmbiente: 'homolog', texto: JSON.stringify({ operacao: 'criar', ambiente: 'homolog' }) },
        escrita: { funcao: 'escrita', nomeAmbiente: 'homolog', texto: 'chmod g+s /srv/app/storage/logs' }
      }
      const cartoes = { envio: cartaoEnvio, 'dados-de-teste': cartaoDados, escrita: cartaoEscrita }
      const ids = {}
      for (const [funcao, arquivo] of Object.entries(cartoes)) {
        ids[funcao] = await aprovarCartaoDaPonte(ctx, arquivo)
        for (const outra of Object.keys(pedidos).filter((f) => f !== funcao)) {
          const r = await pelaPonteLonga(ctx, { ...pedidos[outra], cartao: ids[funcao] })
          igual(r.ok, false, `${funcao} → ${outra}`)
          assert.match(r.saida, new RegExp(`^${PREFIXO_VPS}: esse cartão é de outra função`), `${funcao} → ${outra}: ${r.saida}`)
          igual(registroDeCartoes(ctx)[ids[funcao]].consumido, false, 'a tentativa errada não gasta o ok')
        }
        await fecharCartaoDaPonte(ctx)
      }
      igual(vps.ssh().length, 0, 'nenhuma tentativa errada tocou o servidor')
      igual(opsDe(ctx, 'envio-espera'), 0, 'nem copiou a pasta')
      // e cada cartão ainda vale para a função dele
      let r = await pelaPonteLonga(ctx, { ...pedidos.envio, cartao: ids.envio })
      igual(r.ok, true, r.saida)
      r = await pelaPonteLonga(ctx, { ...pedidos['dados-de-teste'], cartao: ids['dados-de-teste'] })
      igual(r.ok, true, r.saida)
      igual(restosDoCanal(ctx), [])
    } finally {
      volta()
      await limpar(ctx)
    }
  }
)

/** Roda `ponte-arquiteta.mjs` (`acaoDoCartaoValida`) num processo à parte: o módulo lê HOME e argv ao carregar. */
function acaoValidaPelaPonte(acoes) {
  const lar = mkdtempSync(join(tmpdir(), 'acao-valida-'))
  try {
    mkdirSync(join(lar, 'mikoshi-ponte', 'sessoes'), { recursive: true })
    const script = join(lar, 'valida.mjs')
    writeFileSync(
      script,
      `import { pathToFileURL } from 'node:url'
import { readFileSync, writeFileSync } from 'node:fs'
const [, , , , , ponte, entrada, saida] = process.argv
const pa = await import(pathToFileURL(ponte).href)
const acoes = JSON.parse(readFileSync(entrada, 'utf8'))
writeFileSync(saida, JSON.stringify(acoes.map((a) => pa.acaoDoCartaoValida(a) !== null)))
process.exit(0)
`
    )
    writeFileSync(join(lar, 'entrada.json'), JSON.stringify(acoes))
    execFileSync(
      process.execPath,
      [script, 'modelo', 'sessao', 'valida', join(PONTE_DO_REPO, 'ponte-arquiteta.mjs'), join(lar, 'entrada.json'), join(lar, 'saida.json')],
      { env: { ...process.env, HOME: lar }, timeout: 60_000, stdio: 'ignore' }
    )
    return JSON.parse(readFileSync(join(lar, 'saida.json'), 'utf8'))
  } finally {
    rmSync(lar, { recursive: true, force: true })
  }
}

await caso(
  'B3b junção contrato: a origem, o destino e o nome do ambiente de um envio valem IGUAL nos quatro lugares que os conferem (bundle da ponte, cliente do canal, acaoDoCartaoValida, validador do executor): o que a ponte aceita o executor aceita; as únicas diferenças são as que dependem do apelido e da atividade, que só o executor conhece',
  async () => {
    const b = await ambientesDaPonte()
    const nucleo = await import('../executor/nucleo.mjs')
    const lar = mkdtempSync(join(tmpdir(), 'contrato-b3b-'))
    try {
      const casa = join(lar, 'casa')
      mkdirSync(join(casa, 'projetos/laboratorio/A'), { recursive: true })
      const base = join(lar, 'sessoes', 'arq-laboratorio')
      mkdirSync(join(lar, 'sessoes'), { recursive: true })
      const DEST_OK = '/var/www/prova/novo'
      // [origem relativa à casa, vale?, vale no executor? (se for diferente: depende do apelido ou da atividade)]
      const tabela = [
        ['projetos/laboratorio/A/dist', true],
        ['projetos/laboratorio/A', true],
        ['projetos/laboratorio/A/dist_v2.0-rc/app', true],
        [`atividades/${SLUG_A}/provas`, true],
        [`atividades/${SLUG_A}/provas/kit-1`, true],
        ['projetos/laboratorio', false],
        ['projetos/laboratorio/', false],
        ['projetos/laboratorio/A/dist com espaço', false],
        ['projetos/laboratorio/A/distribuição', false],
        ['projetos/laboratorio/A/.git', false],
        ['projetos/laboratorio/A/.oculta/x', false],
        ['projetos/laboratorio/A/../B', false],
        ['projetos/laboratorio/A/./dist', false],
        ['projetos/laboratorio/A//dist', false],
        ['projetos/laboratorio/A/dist/', false],
        ['projetos/laboratorio/A/-dist', false],
        ['/etc/passwd', false],
        ['/projetos/laboratorio/A/dist', false],
        [`atividades/${SLUG_A}`, false],
        [`atividades/${SLUG_A}/provas-x`, false],
        [`atividades/${SLUG_A}/outra/x`, false],
        [`atividades/${SLUG_A}/provas/kit com espaço`, false],
        ['atividades//provas/x', false],
        [`projetos/laboratorio/A/${'d'.repeat(300)}`, false],
        ['mikoshi-ponte/sessoes/x', false],
        // só o executor sabe QUAL é o apelido e QUAL é a atividade: a ponte garante isto antes (a origem está dentro da pasta do projeto ou da provas/ da ativa)
        ['projetos/outro/A/dist', true, false],
        ['atividades/lab-de-outra-atividade/provas/x', true, false]
      ]
      const ehPonte = (rel) => b.RE_ORIGEM_DO_ENVIO.test(rel) && rel.length <= 300
      const noCliente = async (rel) => {
        const r = await pedirAoAmbientePelaVps(
          {
            funcao: 'envio',
            pastaProjeto: join(casa, 'projetos/laboratorio/A'),
            nomeAmbiente: 'homolog',
            texto: textoDoEnvio(rel, DEST_OK)
          },
          { ambiente: { MIKOSHI_ACAO_BASE: base }, casa, esperaMs: 60, passoMs: 10 }
        )
        return !/a origem do envio/.test(r.saida)
      }
      const noExecutor = (rel, destino = DEST_OK, ambiente = 'homolog') =>
        nucleo.validarPedidoDeAmbiente(
          { id: 'amb-12345678', tipo: 'ambiente', funcao: 'envio', pasta: 'projetos/laboratorio/A', ambiente, texto: textoDoEnvio(rel, destino), timeoutMs: 60_000 },
          'laboratorio',
          SLUG_A
        ).ok
      const acoes = tabela.map(([rel]) => ({ funcao: 'envio', ambiente: 'homolog', pasta: 'projetos/laboratorio/A', origem: rel, destino: DEST_OK, digest: 'a'.repeat(32), arquivos: 1, bytes: 1 }))
      const naAcao = acaoValidaPelaPonte(acoes)
      for (const [i, [rel, valePonte, valeExecutor = valePonte]] of tabela.entries()) {
        const rotulo = JSON.stringify(rel.slice(0, 90))
        igual(ehPonte(rel), valePonte, `bundle da ponte: ${rotulo}`)
        igual(await noCliente(rel), valePonte, `cliente do canal: ${rotulo}`)
        igual(naAcao[i], valePonte, `acaoDoCartaoValida: ${rotulo}`)
        igual(noExecutor(rel), valeExecutor, `executor: ${rotulo}`)
        // o que a ponte aceita e o executor recusa só pode ser o que depende do apelido e da atividade
        if (valePonte && !valeExecutor) assert.ok(/^projetos\/outro\/|^atividades\/lab-de-outra/.test(rel), rel)
      }
      // a origem pelo caminho ABSOLUTO (como a ferramenta a resolve): a pasta com espaço ou acento não passa
      igual(b.origemDoEnvioRelativaACasa(join(casa, 'projetos/laboratorio/A/dist'), casa), 'projetos/laboratorio/A/dist')
      igual(b.origemDoEnvioRelativaACasa(join(casa, 'projetos/laboratorio/A/dist com espaço'), casa), null)
      igual(b.origemDoEnvioRelativaACasa(join(casa, `atividades/${SLUG_A}/provas`), casa), `atividades/${SLUG_A}/provas`)
      // o destino: o mesmo em cada lugar (teto de 300, sem espaço nem acento, sem segmento "..")
      const destinos = [
        ['/var/www/prova/x', true],
        ['/a', true],
        ['/var/www/a..b', true],
        [`/${'d'.repeat(299)}`, true],
        [`/${'d'.repeat(300)}`, false],
        ['relativo/x', false],
        ['/a/../b', false],
        ['/a/..', false],
        ['/a b', false],
        ['/ação', false],
        ['/a;b', false],
        ['/', false]
      ]
      const acoesD = destinos.map(([d]) => ({ funcao: 'envio', ambiente: 'homolog', pasta: 'projetos/laboratorio/A', origem: 'projetos/laboratorio/A/dist', destino: d, digest: 'a'.repeat(32), arquivos: 1, bytes: 1 }))
      const naAcaoD = acaoValidaPelaPonte(acoesD)
      for (const [i, [d, vale]] of destinos.entries()) {
        const rotulo = JSON.stringify(d.slice(0, 60))
        igual(b.motivoDoDestinoDoEnvioNaInstancia(d) === null, vale, `bundle da ponte: ${rotulo}`)
        igual(noExecutor('projetos/laboratorio/A/dist', d), vale, `executor: ${rotulo}`)
        igual(naAcaoD[i], vale, `acaoDoCartaoValida: ${rotulo}`)
        const r = await pedirAoAmbientePelaVps(
          { funcao: 'envio', pastaProjeto: join(casa, 'projetos/laboratorio/A'), nomeAmbiente: 'homolog', texto: textoDoEnvio('projetos/laboratorio/A/dist', d) },
          { ambiente: { MIKOSHI_ACAO_BASE: base }, casa, esperaMs: 60, passoMs: 10 }
        )
        igual(!/o destino do envio/.test(r.saida), vale, `cliente do canal: ${rotulo}`)
      }
      // o nome do ambiente: a ponte tem a MESMA expressão do executor
      igual(b.AMBIENTE_NOME_DO_EXECUTOR_OK.source, nucleo.AMBIENTE_NOME_OK.source)
      igual(b.AMBIENTE_NOME_DO_EXECUTOR_OK.flags, nucleo.AMBIENTE_NOME_OK.flags)
      for (const nome of ['homolog', 'teste05', 'Homologação_2', 'a.b-c', 'homolog 2', 'h/x', 'a'.repeat(61), '']) {
        igual(noExecutor('projetos/laboratorio/A/dist', DEST_OK, nome), b.AMBIENTE_NOME_DO_EXECUTOR_OK.test(nome), JSON.stringify(nome))
      }
    } finally {
      rmSync(lar, { recursive: true, force: true })
    }
  }
)

await caso(
  'B3b junção impressão digital: a de impressaoDigitalLocal é a do `find -type f | sort | md5sum` de verdade para a pasta difícil (link de pasta, link de arquivo, pasta vazia, binário, nomes com espaço e acento) e igual à da cópia que o executor leva; o molde do texto do cartão fora da instância é o de sempre',
  async () => {
    const amb = await ambienteDaPonte()
    const b = await ambientesDaPonte()
    const lar = mkdtempSync(join(tmpdir(), 'digest-b3b-'))
    try {
      const origem = join(lar, 'origem')
      mkdirSync(join(origem, 'sub/fundo'), { recursive: true })
      mkdirSync(join(origem, 'vazia'))
      mkdirSync(join(lar, 'fora'))
      writeFileSync(join(lar, 'fora', 'estranho.txt'), 'de fora')
      writeFileSync(join(origem, 'index.html'), 'oi\n')
      writeFileSync(join(origem, 'sub/app.bin'), BINARIO_DA_JUNCAO)
      writeFileSync(join(origem, 'sub/fundo/.oculto'), 'x')
      writeFileSync(join(origem, 'a b ç.txt'), 'acento')
      writeFileSync(join(origem, 'a.b'), 'ponto antes da barra: a.b < a/…')
      mkdirSync(join(origem, 'a'))
      writeFileSync(join(origem, 'a', 'z'), 'z')
      writeFileSync(join(origem, 'vazio.txt'), '')
      symlinkSync('index.html', join(origem, 'lfile'))
      symlinkSync('sub', join(origem, 'ldir'))
      symlinkSync(join(lar, 'fora'), join(origem, 'lfora'))
      symlinkSync('naoexiste', join(origem, 'quebrado'))
      // o oráculo: o MESMO pipeline que o servidor roda (`ambiente.mjs`, enviarPorTar)
      const remoto = (pasta) =>
        execFileSync('sh', ['-c', `cd -- '${pasta}' && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 -r md5sum | md5sum`], { encoding: 'utf8' }).slice(0, 32)
      igual(amb.impressaoDigitalLocal(origem), remoto(origem))
      // a pasta com SÓ os arquivos comuns, como o executor a copia (tar de arquivos listados), dá a mesma
      const copia = join(lar, 'copia')
      mkdirSync(copia)
      const lista = Object.keys(arquivosComuns(origem))
      execFileSync('sh', ['-c', `tar -c -C '${origem}' --null -T - | tar -x --no-same-owner -C '${copia}'`], { input: Buffer.from(lista.join('\0')) })
      igual(amb.impressaoDigitalLocal(copia), amb.impressaoDigitalLocal(origem))
      igual(remoto(copia), amb.impressaoDigitalLocal(origem))
      assert.ok(!existsSync(join(copia, 'vazia')) && !existsSync(join(copia, 'ldir')) && !existsSync(join(copia, 'lfile')))
      // pasta vazia e link não entram: tirar um deles não muda nada; tirar um arquivo comum muda
      const antes = amb.impressaoDigitalLocal(origem)
      rmSync(join(origem, 'ldir'))
      rmSync(join(origem, 'vazia'), { recursive: true })
      igual(amb.impressaoDigitalLocal(origem), antes)
      rmSync(join(origem, 'a.b'))
      assert.notEqual(amb.impressaoDigitalLocal(origem), antes)
      // o cartão FORA da instância não muda: sem linha da impressão digital e com "esta VPS" (o texto de antes do B3b, escrito por extenso)
      const dantes = (ambiente, origemT, arquivos, kb, destino, porque) =>
        `Posso ENVIAR esta pasta para "${ambiente}"?\n\n- de (esta VPS): \`${origemT}\` — ${arquivos} arquivo(s), ~${kb} KB\n- para (servidor, pasta nova): \`${destino}\`\n\nPor quê: ${porque}\n\nNada no servidor é sobrescrito: se o destino já existir, o envio falha. Só o botão "Executar" envia, uma vez.`
      igual(
        b.textoDoCartaoDeEnvio({ ambiente: 'homologacao', origem: 'Ctrle7Web/dist', destino: '/var/www/x/novo', porque: 'o build do site', arquivos: 12, bytes: 3 * 1024, naInstancia: false }),
        dantes('homologacao', 'Ctrle7Web/dist', 12, 3, '/var/www/x/novo', 'o build do site')
      )
      igual(
        b.textoDoCartaoDeEnvio({ ambiente: 'h', origem: 'o', destino: '/d', porque: 'p', arquivos: 1, bytes: 1, naInstancia: false }).includes('impressão digital'),
        false
      )
      // dentro da instância o texto traz as três strings que o executor exige
      const t = b.textoDoCartaoDeEnvio({ ambiente: 'h', origem: 'projetos/lab/A/dist', destino: '/d/n', porque: 'p', arquivos: 1, bytes: 1, digest: 'ab'.repeat(16), naInstancia: true })
      for (const s of ['projetos/lab/A/dist', '/d/n', 'ab'.repeat(16), 'esta instância'])
        assert.ok(t.includes(s), s)
    } finally {
      rmSync(lar, { recursive: true, force: true })
    }
  }
)

await caso(
  'B3b junção tempos: o pedido do cliente real de cada função nova passa no validador do executor com o timeout inteiro (600 s o envio e os dados, 420 s o legado), e a espera da ponte (timeout + 60 s) cobre os 20 s do ok do dono; só envio e dados de teste levam `cartao`',
  async () => {
    const lar = mkdtempSync(join(tmpdir(), 'tempos-b3b-'))
    try {
      const casa = join(lar, 'casa')
      mkdirSync(join(casa, 'projetos/laboratorio/A'), { recursive: true })
      const base = join(lar, 'sessoes', 'arq-laboratorio')
      mkdirSync(join(lar, 'sessoes'), { recursive: true })
      const arq = `${base}.acao-amb.json`
      const casosDeTempo = [
        ['envio', textoDoEnvio('projetos/laboratorio/A/dist', '/var/www/prova/x'), 600_000, String(Date.now())],
        ['dados-de-teste', JSON.stringify({ operacao: 'criar', ambiente: 'homolog' }), 600_000, String(Date.now())],
        ['ler-legado', JSON.stringify({ rotas: ['clientes/1'] }), 420_000, undefined]
      ]
      for (const [funcao, texto, esperado, cartao] of casosDeTempo) {
        const espera = pedirAoAmbientePelaVps(
          { funcao, pastaProjeto: join(casa, 'projetos/laboratorio/A'), nomeAmbiente: 'homolog', texto, ...(cartao ? { cartao } : {}) },
          { ambiente: { MIKOSHI_ACAO_BASE: base }, casa, esperaMs: 500, passoMs: 20 }
        )
        for (let i = 0; i < 100 && !existsSync(arq); i++) await dormir(10)
        const pedido = JSON.parse(readFileSync(arq, 'utf8'))
        igual(pedido.timeoutMs, esperado, `${funcao}: o timeout padrão da função`)
        const v = validarPedidoDeAmbiente(pedido, 'laboratorio', SLUG_A)
        igual(v.ok, true, `${funcao}: ${JSON.stringify(v)}`)
        igual(v.timeoutMs, esperado, `${funcao}: o executor não encurta o timeout`)
        igual(v.cartao, cartao ?? null)
        assert.ok(esperado + FOLGA_DO_EXECUTOR_MS >= v.timeoutMs + ESCRITA.ESPERA_DO_OK_MS, `${funcao}: a espera da ponte cobre o ok mais a função`)
        await espera
        assert.ok(!existsSync(arq))
      }
    } finally {
      rmSync(lar, { recursive: true, force: true })
    }
  }
)

// ---------------------------------------------------------------------------------------------------------------------
// LOTE B4, lado do executor: a PUBLICAÇÃO POR PLANO no servidor do cliente a pedido de uma atividade em instância (`funcao: 'plano'`).
// É a ação mais forte do canal (envia pastas e roda comandos de escrita): a instância não é confiável e a autorização é conferida pelo
// executor, por uma de três provas (cartão com ESTE plano, ok do plano, merge aprovado e já empurrado). O dublê de `ambiente.mjs` (acima)
// registra argumentos, stdin e as pastas de espera, uma por passo `enviar`, byte a byte no instante da chamada.
// ---------------------------------------------------------------------------------------------------------------------
const ORIGEM_PLANO_2 = 'projetos/laboratorio/A/api'
const DESTINO_PLANO_2 = '/var/www/api'
const DIGEST_PLANO_2 = 'cd34ab12'.repeat(4)
const CMD_PLANO_1 = 'cd /var/www && php artisan down; echo "$(date)" > `hostname`.txt'
const CMD_PLANO_2 = 'php artisan up && sudo systemctl reload php8.3-fpm # $(id)'
const planoDe = (extra = {}) => ({
  passos: [
    { tipo: 'comando', comando: CMD_PLANO_1 },
    { tipo: 'enviar', origem: ORIGEM_ENVIO, destino: DESTINO_ENVIO },
    { tipo: 'enviar', origem: ORIGEM_PLANO_2, destino: DESTINO_PLANO_2 },
    { tipo: 'comando', comando: CMD_PLANO_2 }
  ],
  conferir: [{ nome: 'pagina', url: 'https://cliente.exemplo/login', esperado: 200 }],
  digests: [DIGEST_ENVIO, DIGEST_PLANO_2],
  opcoes: { recarregar: true, esperaSegundos: 3, rotulo: 'versao-7' },
  autorizacao: 'cartao',
  ...extra
})
const textoDoCartaoDoPlano = (plano) =>
  [
    'Posso executar este PLANO de publicação?',
    ...plano.passos.map((p, i) =>
      p.tipo === 'comando'
        ? `${i + 1}. comando:\n${cercaDoComando(p.comando)}`
        : `${i + 1}. enviar ${p.origem} para ${p.destino}`
    ),
    ...plano.digests.map((d) => `impressão digital: ${d}`),
    'Só o botão Executar o plano roda.'
  ].join('\n')
const acaoDoPlano = (plano, extra = {}) => ({
  funcao: 'plano',
  ambiente: 'homolog',
  pasta: 'projetos/laboratorio/A',
  passos: plano.passos,
  conferir: plano.conferir,
  digests: plano.digests,
  opcoes: plano.opcoes ?? {},
  ...extra
})
const abrirCartaoDoPlano = (ctx, plano, c = {}) =>
  abrirCartaoDeEscrita(ctx, SLUG_A, {
    id: c.id,
    texto: c.texto ?? textoDoCartaoDoPlano(plano),
    acao: c.acao ?? acaoDoPlano(plano)
  })
const aprovarPlano = async (ctx, plano, c = {}, rotulo = 'Executar o plano — ok') => {
  const cartao = await abrirCartaoDoPlano(ctx, plano, c)
  await responderComoDono(ctx, SLUG_A, cartao, rotulo)
  return cartao
}
const pedirPlano = (ctx, plano, campos = {}) =>
  pedirAmb(ctx, SLUG_A, {
    funcao: 'plano',
    texto: JSON.stringify(plano),
    timeoutMs: 1_800_000,
    ...campos
  })
const respostaPlano = (ctx, plano, campos) =>
  respostaDeAmb(ctx, SLUG_A, pedirPlano(ctx, plano, campos))
/** As duas origens do plano na instância: a primeira é a do envio (3 arquivos); a segunda tem outro conteúdo, para provar qual vai para qual pasta. */
const BINARIO_PLANO_2 = Buffer.from(Array.from({ length: 2000 }, (_, i) => (i * 31 + 7) % 256))
const ARVORE_ESPERADA_DO_PLANO_2 = {
  'index.php': Buffer.from('<?php echo "api";\n').toString('base64'),
  'bin/x.dat': BINARIO_PLANO_2.toString('base64')
}
function plantarOrigensDoPlano(ctx) {
  plantarOrigemDeEnvio(ctx)
  const dir = join(casaDaInstanciaA(ctx), ORIGEM_PLANO_2)
  mkdirSync(join(dir, 'bin'), { recursive: true })
  writeFileSync(join(dir, 'index.php'), '<?php echo "api";\n')
  writeFileSync(join(dir, 'bin/x.dat'), BINARIO_PLANO_2)
}
const semNada = (ctx, rotulo) =>
  igual(
    [
      opsDe(ctx, 'listar-envio'),
      opsDe(ctx, 'plano-espera'),
      opsDe(ctx, 'envio-espera'),
      opsDe(ctx, 'ambiente-plano'),
      chamadasDoAmbiente(ctx).length
    ],
    [0, 0, 0, 0, 0],
    `${rotulo}: nada foi copiado nem mandado à VPS`
  )
/** O cartão de ok do plano (`gate-plano`), como o de merge: a pergunta na instância chega à VPS pelo espelho. */
async function abrirGatePlano(ctx, id) {
  const perg = acaoArq(ctx, SLUG_A, 'pergunta.json')
  writeFileSync(`${perg}.tmp`, JSON.stringify({ id, tipo: 'gate-plano', texto: 'plano?' }))
  renameSync(`${perg}.tmp`, perg)
  await ate(
    ctx,
    () => {
      try {
        return JSON.parse(readFileSync(vpsAt(ctx.m, SLUG_A, 'pergunta.json'), 'utf8')).id === id
      } catch {
        return false
      }
    },
    'o cartão do plano na VPS'
  )
}

await caso(
  'B4 núcleo: o pedido do plano tem forma própria (1 a 25 passos, só comando e enviar, origem e destino pela régua do envio, um digest por enviar, conferir até 5, opções só de letras) e o cartão só vai com a autorização "cartao"; só o plano passa dos 10 min (30)',
  () => {
    const base = {
      id: 'amb-12345678',
      tipo: 'ambiente',
      funcao: 'plano',
      pasta: 'projetos/laboratorio/A',
      ambiente: 'homolog',
      timeoutMs: 1_800_000
    }
    const v = (plano, campos = {}, slug = SLUG_A) =>
      validarPedidoDeAmbiente(
        {
          ...base,
          texto: JSON.stringify(plano),
          ...(plano.autorizacao === 'cartao' ? { cartao: '1766000000001' } : {}),
          ...campos
        },
        'laboratorio',
        slug
      )
    const bom = v({
      ...planoDe(),
      naoSegue: 'x',
      passos: planoDe().passos.map((p) => ({ ...p, extra: 'cai' }))
    })
    assert.ok(bom.ok, bom.motivo)
    igual(bom.funcao, 'plano')
    igual(bom.plano, {
      passos: planoDe().passos,
      conferir: planoDe().conferir,
      digests: planoDe().digests,
      opcoes: planoDe().opcoes,
      autorizacao: 'cartao'
    })
    igual([bom.cartao, bom.timeoutMs], ['1766000000001', 1_800_000])
    // o tempo: só o plano passa dos 10 min; as outras funções continuam cortadas ali
    igual(v(planoDe(), { timeoutMs: 99 * 3_600_000 }).timeoutMs, 1_800_000)
    igual(v(planoDe(), { timeoutMs: 1 }).timeoutMs, 5000)
    igual(limitarTimeout(99 * 60_000), 10 * 60_000)
    igual(limitarTimeout(99 * 60_000, ACAO.TIMEOUT_PLANO_MAX_MS), 30 * 60_000)
    for (const funcao of ['sql', 'comando', 'escrita', 'envio', 'dados-de-teste', 'ler-legado']) {
      const texto =
        funcao === 'envio'
          ? JSON.stringify({ origem: ORIGEM_ENVIO, destino: DESTINO_ENVIO })
          : funcao === 'dados-de-teste'
            ? JSON.stringify({ operacao: 'criar' })
            : funcao === 'ler-legado'
              ? JSON.stringify({ rotas: ['a'] })
              : 'select 1'
      const o = validarPedidoDeAmbiente(
        { ...base, funcao, texto, timeoutMs: 1_800_000 },
        'laboratorio',
        SLUG_A
      )
      assert.ok(o.ok, `${funcao}: ${o.motivo}`)
      igual(o.timeoutMs, 10 * 60_000, `${funcao} continua cortada em 10 min`)
    }
    // recusas de forma
    const passoComando = { tipo: 'comando', comando: 'ls' }
    const umEnviar = { tipo: 'enviar', origem: ORIGEM_ENVIO, destino: DESTINO_ENVIO }
    const sem = (plano) => ({ ...planoDe(), ...plano })
    const recusa = (rotulo, plano, regex, campos) => {
      const r = v(plano, campos)
      igual(r.ok, false, `${rotulo}: ${JSON.stringify(r)}`)
      assert.match(r.motivo, regex, rotulo)
    }
    recusa(
      '26 passos',
      sem({ passos: Array(26).fill(passoComando), digests: [] }),
      /de 1 a 25 passos/
    )
    assert.ok(v(sem({ passos: Array(25).fill(passoComando), digests: [] })).ok, '25 passos passam')
    recusa('0 passos', sem({ passos: [], digests: [] }), /de 1 a 25 passos/)
    recusa('sem passos', { ...planoDe(), passos: undefined }, /de 1 a 25 passos/)
    recusa(
      'build',
      sem({ passos: [{ tipo: 'build', comando: 'npm run build' }], digests: [] }),
      /build/
    )
    recusa(
      'tipo estranho',
      sem({ passos: [{ tipo: 'apagar', comando: 'x' }], digests: [] }),
      /"comando" ou "enviar"/
    )
    recusa('passo que não é objeto', sem({ passos: ['ls'], digests: [] }), /objeto/)
    for (const comando of ['', 'a'.repeat(4001), 'a\0b', 7, undefined])
      recusa(
        `comando ${String(comando).slice(0, 8)}`,
        sem({ passos: [{ tipo: 'comando', comando }], digests: [] }),
        /comando do passo/
      )
    assert.ok(v(sem({ passos: [{ tipo: 'comando', comando: 'a'.repeat(4000) }], digests: [] })).ok)
    recusa('digests de menos', sem({ digests: [DIGEST_ENVIO] }), /um hexadecimal/)
    recusa(
      'digests de mais',
      sem({ digests: [DIGEST_ENVIO, DIGEST_ENVIO, DIGEST_ENVIO] }),
      /um hexadecimal/
    )
    recusa('digest curto', sem({ digests: [DIGEST_ENVIO, 'abc'] }), /um hexadecimal/)
    recusa(
      'digest não hexadecimal',
      sem({ digests: [DIGEST_ENVIO, 'zz'.repeat(16)] }),
      /um hexadecimal/
    )
    recusa(
      'digest num plano sem enviar',
      sem({ passos: [passoComando], digests: [DIGEST_ENVIO] }),
      /um hexadecimal/
    )
    recusa(
      'origem de outro projeto',
      sem({ passos: [{ ...umEnviar, origem: 'projetos/outro/x' }], digests: [DIGEST_ENVIO] }),
      /origem/
    )
    recusa(
      'origem com ..',
      sem({
        passos: [{ ...umEnviar, origem: 'projetos/laboratorio/../x/y' }],
        digests: [DIGEST_ENVIO]
      }),
      /origem/
    )
    recusa(
      'origem com espaço',
      sem({
        passos: [{ ...umEnviar, origem: 'projetos/laboratorio/a b' }],
        digests: [DIGEST_ENVIO]
      }),
      /origem/
    )
    recusa(
      'origem absoluta',
      sem({ passos: [{ ...umEnviar, origem: '/etc' }], digests: [DIGEST_ENVIO] }),
      /origem/
    )
    for (const destino of ['relativo', '/a/../b', '/a b', '/', `/${'a'.repeat(300)}`, 7])
      recusa(
        `destino ${String(destino).slice(0, 8)}`,
        sem({ passos: [{ ...umEnviar, destino }], digests: [DIGEST_ENVIO] }),
        /destino/
      )
    recusa('conferir de 6', sem({ conferir: Array(6).fill({ a: 1 }) }), /até 5 objetos/)
    assert.ok(v(sem({ conferir: Array(5).fill({ a: 1 }) })).ok)
    recusa('conferir que não é objeto', sem({ conferir: ['x'] }), /até 5 objetos/)
    recusa('conferir grande', sem({ conferir: [{ a: 'x'.repeat(2000) }] }), /até 5 objetos/)
    recusa('conferir que não é lista', sem({ conferir: { a: 1 } }), /até 5 objetos/)
    recusa('autorização ausente', sem({ autorizacao: undefined }), /autorização do plano/)
    recusa('autorização outra', sem({ autorizacao: 'dono' }), /autorização do plano/)
    recusa('opção objeto', sem({ opcoes: { a: { b: 1 } } }), /valor de uma opção/)
    recusa(
      'opções demais',
      sem({
        opcoes: Object.fromEntries(
          Array.from({ length: 21 }, (_, i) => [`k${'a'.repeat(i + 1)}`, 1])
        )
      }),
      /objeto pequeno/
    )
    recusa('opções lista', sem({ opcoes: [1] }), /objeto pequeno/)
    // as chaves fora do padrão não são repassadas (só `[A-Za-z]{1,40}`); sem opções vale `{}`
    igual(
      v(sem({ opcoes: { ok: 1, 'a-b': 1, a1: 2, [`${'x'.repeat(41)}`]: 3, __proto__x: 4 } })).plano
        .opcoes,
      { ok: 1 }
    )
    igual(v({ ...planoDe(), opcoes: undefined }).plano.opcoes, {})
    // o cartão: obrigatório com "cartao", proibido com as outras duas
    recusa('cartao sem cartão', planoDe(), /pede o id do cartão/, { cartao: undefined })
    recusa('cartao com id torto', planoDe(), /só dígitos/, { cartao: 'abc' })
    recusa(
      'plano com cartão',
      planoDe({ autorizacao: 'plano' }),
      /só vai com a autorização "cartao"/,
      { cartao: '1766000000001' }
    )
    recusa(
      'merge com cartão',
      planoDe({ autorizacao: 'merge' }),
      /só vai com a autorização "cartao"/,
      { cartao: '1766000000001' }
    )
    assert.ok(v(planoDe({ autorizacao: 'plano' })).ok)
    assert.ok(
      v(planoDe({ autorizacao: 'merge' }), { cartao: null }).ok,
      'cartão null é cartão ausente'
    )
    // o texto: JSON de objeto, até 60 000 caracteres
    for (const texto of ['não é json', '[]', 'null'])
      assert.match(v(planoDe(), { texto }).motivo, /JSON/)
    assert.match(v(planoDe(), { texto: 'x'.repeat(60_001) }).motivo, /de 1 a 60000/)
    // o resultado: passos, conferências, reload e limpeza passam reduzidos; o resto é descartado; credencial sai; o teto vale
    const cru = {
      ok: true,
      saida: 'feito',
      duracaoMs: 5,
      passos: [
        { tipo: 'comando', ok: true, estado: 'rodou', saida: 'a'.repeat(5000), segredo: 'x' },
        {
          tipo: 'enviar',
          ok: false,
          estado: 'falhou',
          saida: 'conectei em https://usuario:SENHA-NA-URL@host/x'
        }
      ],
      conferencias: [
        { tipo: 'url', ok: true, estado: 'rodou', saida: 'respondeu 200', nome: 'pagina', status: 200 }
      ],
      reload: { feito: true },
      limpeza: 'ok',
      outroCampo: 1
    }
    const val = resultadoDeAmbienteValido(cru)
    igual(Object.keys(val).sort(), [
      'conferencias',
      'duracaoMs',
      'limpeza',
      'ok',
      'passos',
      'reload',
      'saida'
    ])
    igual(val.passos[0], { tipo: 'comando', ok: true, estado: 'rodou', saida: 'a'.repeat(4000) })
    assert.ok(!val.passos[1].saida.includes('SENHA-NA-URL'), 'a credencial sai')
    igual(val.conferencias, [
      { tipo: 'url', ok: true, estado: 'rodou', saida: 'respondeu 200' }
    ])
    igual([val.reload, val.limpeza], [{ feito: true }, 'ok'])
    igual(
      resultadoDeAmbienteValido({
        ok: true,
        saida: 'x',
        passos: Array(26).fill({ tipo: 'comando', ok: true })
      }).passos,
      undefined
    )
    igual(resultadoDeAmbienteValido({ ok: true, saida: 'x', passos: ['x'] }).passos, undefined)
    igual(
      resultadoDeAmbienteValido({ ok: true, saida: 'x', conferencias: Array(6).fill({ a: 1 }) })
        .conferencias,
      undefined
    )
    igual(resultadoDeAmbienteValido({ ok: true, saida: 'x' }), { ok: true, saida: 'x' })
    const enorme = resultadoDeAmbienteValido({
      ok: true,
      saida: 'z'.repeat(300_000),
      passos: Array(25).fill({ tipo: 'comando', ok: true, estado: 'e', saida: 'y'.repeat(4000) }),
      conferencias: Array(5).fill({ nome: 'n'.repeat(400), x: 'm'.repeat(400) })
    })
    assert.ok(
      JSON.stringify(enorme).length <= AMBIENTE.PLANO_RESULTADO_MAXIMO,
      String(JSON.stringify(enorme).length)
    )
    igual(enorme.passos.length, 25)
  }
)

await caso(
  'B4 núcleo: o cartão do plano compara o plano inteiro (comando, ordem, destino, digest, conferir) e o texto precisa mostrar cada comando, destino e digest; o botão "Executar o plano" só vale para o plano e o "Executar" só para as outras ações',
  () => {
    const ID = '1766000000042'
    const pedido = (plano = planoDe()) => {
      const o = validarPedidoDeAmbiente(
        {
          id: 'amb-12345678',
          tipo: 'ambiente',
          funcao: 'plano',
          pasta: 'projetos/laboratorio/A',
          ambiente: 'homolog',
          texto: JSON.stringify(plano),
          timeoutMs: 1_800_000,
          cartao: ID
        },
        'laboratorio',
        SLUG_A
      )
      assert.ok(o.ok, o.motivo)
      return o
    }
    const perg = (plano, texto = textoDoCartaoDoPlano(plano), extra = {}) => ({
      id: ID,
      tipo: 'pergunta',
      texto,
      acao: acaoDoPlano(plano, extra)
    })
    const resp = (texto, extra = {}) => ({ id: ID, texto, ...extra })
    const monta = (plano = planoDe(), rotulo = 'Executar o plano — ok', texto) => {
      const reg = {}
      igual(
        notarCartaoDeEscrita(reg, {
          id: 'c:pergunta.json',
          de: 'inst',
          objeto: perg(plano, texto),
          agoraMs: 1
        }),
        true
      )
      notarCartaoDeEscrita(reg, {
        id: 'c:resposta.json',
        de: 'vps',
        objeto: resp(rotulo),
        agoraMs: 2
      })
      return reg
    }
    const decide = (reg, ped, agoraMs = 3) =>
      decidirEscrita({ registro: reg, cartao: ID, pedido: ped, agoraMs })
    const reg = monta()
    igual(decide(reg, pedido()), { ok: true })
    igual(Object.keys(reg[ID]).sort(), [
      'acao',
      'assinatura',
      'consumido',
      'contem',
      'funcao',
      'okDoPlano',
      'okEmMs'
    ])
    igual(Object.keys(reg[ID].acao).sort(), ['ambiente', 'pasta', 'planoHash'])
    assert.ok(!JSON.stringify(reg).includes('artisan'), 'o estado guarda só o hash do plano')
    // o mesmo plano escrito com as chaves em outra ordem é o mesmo plano (JSON canônico)
    const embaralhado = {
      conferir: [{ esperado: 200, url: 'https://cliente.exemplo/login', nome: 'pagina' }],
      digests: planoDe().digests,
      passos: planoDe().passos.map((p) => Object.fromEntries(Object.entries(p).reverse()))
    }
    igual(decide(reg, pedido({ ...planoDe(), ...embaralhado })), { ok: true })
    // UM caractere diferente em qualquer parte do plano do pedido
    const troca = (i, campo, de, para) => {
      const p = planoDe()
      p.passos = p.passos.map((x) => ({ ...x }))
      p.passos[i][campo] = p.passos[i][campo].replace(de, para)
      return p
    }
    const outro = planoDe()
    outro.digests = [DIGEST_ENVIO.slice(0, -1) + '0', DIGEST_PLANO_2]
    const trocados = planoDe()
    trocados.passos = [
      trocados.passos[0],
      trocados.passos[2],
      trocados.passos[1],
      trocados.passos[3]
    ]
    trocados.digests = [DIGEST_PLANO_2, DIGEST_ENVIO]
    for (const [rotulo, plano] of [
      ['comando', troca(0, 'comando', 'down', 'dowm')],
      ['último comando', troca(3, 'comando', 'reload', 'reloaD')],
      ['destino', troca(1, 'destino', 'novo', 'novO')],
      ['origem', troca(2, 'origem', 'api', 'apl')],
      ['digest', outro],
      ['ordem dos passos', trocados],
      [
        'conferir',
        {
          ...planoDe(),
          conferir: [{ nome: 'pagina', url: 'https://cliente.exemplo/login', esperado: 201 }]
        }
      ],
      [
        'passo a menos',
        {
          ...planoDe(),
          passos: planoDe().passos.slice(0, 3),
          digests: [DIGEST_ENVIO, DIGEST_PLANO_2].slice(0, 2)
        }
      ]
    ])
      assert.match(decide(reg, pedido(plano)).motivo, /ambiente, pasta ou plano diferentes/, rotulo)
    assert.match(decide(reg, { ...pedido(), ambiente: 'producao' }).motivo, /plano diferentes/)
    assert.match(
      decide(reg, { ...pedido(), pasta: 'projetos/laboratorio/A/x' }).motivo,
      /plano diferentes/
    )
    // o texto do cartão tem de mostrar cada comando, cada destino e cada digest
    const p = planoDe()
    for (const [rotulo, texto] of [
      ['sem o 1º comando', textoDoCartaoDoPlano(p).replace(CMD_PLANO_1, '...')],
      ['sem o 2º comando', textoDoCartaoDoPlano(p).replace(CMD_PLANO_2, '...')],
      ['sem um destino', textoDoCartaoDoPlano(p).replace(DESTINO_PLANO_2, '...')],
      ['sem o outro destino', textoDoCartaoDoPlano(p).replace(DESTINO_ENVIO, '...')],
      ['sem um digest', textoDoCartaoDoPlano(p).replace(DIGEST_PLANO_2, '...')],
      ['vazio', '']
    ])
      assert.match(
        decide(monta(p, 'Executar o plano — ok', texto), pedido(p)).motivo,
        /não mostra cada comando, cada destino e cada impressão digital/,
        rotulo
      )
    // o botão: o "Executar" comum não vale para o plano; o do plano não vale para a escrita nem o envio
    assert.match(
      decide(monta(p, 'Executar — ok'), pedido()).motivo,
      /não veio do botão "Executar o plano"/
    )
    for (const rotulo of [
      'Executar o plano',
      'Executar o plano -- ok',
      'executar o plano — ok',
      'Não executar — ok',
      ''
    ])
      assert.match(decide(monta(p, rotulo), pedido()).motivo, /ainda não disse Executar/, rotulo)
    assert.match(
      decide(monta(p, 'Executar o plano — ok', undefined), {
        ...pedido(),
        funcao: 'escrita',
        texto: 'x'
      }).motivo,
      /outra função/
    )
    const regEscrita = {}
    notarCartaoDeEscrita(regEscrita, {
      id: 'c:pergunta.json',
      de: 'inst',
      objeto: {
        id: ID,
        tipo: 'pergunta',
        texto: cercaDoComando('x'),
        acao: {
          funcao: 'escrita',
          ambiente: 'homolog',
          pasta: 'projetos/laboratorio/A',
          comando: 'x'
        }
      },
      agoraMs: 1
    })
    notarCartaoDeEscrita(regEscrita, {
      id: 'c:resposta.json',
      de: 'vps',
      objeto: resp('Executar o plano — ok'),
      agoraMs: 2
    })
    assert.match(
      decide(regEscrita, { ambiente: 'homolog', pasta: 'projetos/laboratorio/A', texto: 'x' })
        .motivo,
      /veio do botão do plano/
    )
    notarCartaoDeEscrita(regEscrita, {
      id: 'c:resposta.json',
      de: 'vps',
      objeto: resp('Não executar — x'),
      agoraMs: 3
    })
    igual(
      regEscrita[ID].okDoPlano,
      undefined,
      'outra resposta retira também a marca do botão do plano'
    )
    // resposta com `respondidoPor` e do lado da instância nunca é o ok
    const marcada = {}
    notarCartaoDeEscrita(marcada, {
      id: 'c:pergunta.json',
      de: 'inst',
      objeto: perg(p),
      agoraMs: 1
    })
    notarCartaoDeEscrita(marcada, {
      id: 'c:resposta.json',
      de: 'vps',
      objeto: resp('Executar o plano — ok', { respondidoPor: 'prazo' }),
      agoraMs: 2
    })
    notarCartaoDeEscrita(marcada, {
      id: 'c:resposta.json',
      de: 'inst',
      objeto: resp('Executar o plano — ok'),
      agoraMs: 2
    })
    assert.match(decide(marcada, pedido()).motivo, /ainda não disse Executar/)
    // uso único, 10 min e cartão reescrito
    const unico = monta()
    unico[ID].consumido = true
    assert.match(decide(unico, pedido()).motivo, /já foi usado/)
    assert.match(decide(monta(), pedido(), 2 + ESCRITA.OK_VALE_MS + 1).motivo, /passou de 10 min/)
    const reescrito = monta()
    notarCartaoDeEscrita(reescrito, {
      id: 'c:pergunta.json',
      de: 'inst',
      objeto: perg(p, undefined, { passos: [...p.passos].reverse() }),
      agoraMs: 5
    })
    assert.match(decide(reescrito, pedido()).motivo, /reescrito/)
    // forma do cartão: build, tipo estranho, digests que não são texto não viram cartão
    for (const extra of [
      { passos: [{ tipo: 'build', comando: 'x' }] },
      { passos: [{ tipo: 'comando' }] },
      { passos: 'x' },
      { digests: [7] },
      { conferir: ['x'] },
      { conferir: undefined }
    ])
      igual(
        notarCartaoDeEscrita(
          {},
          { id: 'c:pergunta.json', de: 'inst', objeto: perg(p, undefined, extra), agoraMs: 1 }
        ),
        false,
        JSON.stringify(extra)
      )
  }
)

await caso(
  'B4 plano com cartão: o ok do dono ("Executar o plano — ") libera o plano; as duas origens chegam às pastas de espera 1 e 2 byte a byte, o ambiente.mjs recebe "plano" com os passos, a conferência, as opções, os digests e as esperas na ordem; o resultado com passos volta inteiro; a área some; o ok é de uso único (também depois de reiniciar); o registro e o estado não levam comando, origem, destino, conferência nem saída',
  async () => {
    const ctx = iniciarMulti()
    const antes = [process.env.MIKOSHI_DIGEST_ESPERADO, process.env.MIKOSHI_ACAO_BASE]
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      plantarOrigensDoPlano(ctx)
      process.env.MIKOSHI_DIGEST_ESPERADO = 'solta'.padEnd(32, '0') // o filho nunca herda a do ambiente de quem chama
      process.env.MIKOSHI_ACAO_BASE = '/nao-deve-passar'
      const plano = planoDe()
      const cartao = await aprovarPlano(ctx, plano)
      const id = pedirPlano(ctx, plano, { cartao })
      const r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, true, JSON.stringify(r))
      igual([r.resultado.ok, r.resultado.saida], [true, 'feito: plano'])
      igual(r.resultado.passos, [
        { tipo: 'comando', ok: true, estado: 'rodou', saida: 'saída do passo 1' },
        { tipo: 'enviar', ok: true, estado: 'enviado', saida: '3 arquivos' }
      ])
      // a conferência chega com o que a ponte lê dela (o `n` e o rótulo ela refaz do plano que o dono leu)
      igual(r.resultado.conferencias, [
        { tipo: 'url', ok: true, estado: 'rodou', saida: 'respondeu 200', truncado: false, duracaoMs: 3 }
      ])
      igual([r.resultado.reload, r.resultado.limpeza], [{ feito: true }, { feito: true }])
      igual(r.resultado.naoDeveSeguir, undefined)
      const c = chamadasDoAmbiente(ctx)
      igual(c.length, 1)
      igual(c[0].argv, [join(ctx.m.vpsReal, 'projetos/laboratorio/A'), 'plano', 'homolog'])
      igual([c[0].acaoBase, c[0].digest, c[0].branches], [null, null, null])
      const stdin = JSON.parse(c[0].stdin)
      igual(
        { ...stdin, esperas: undefined },
        {
          passos: plano.passos,
          conferir: plano.conferir,
          opcoes: plano.opcoes,
          digests: plano.digests,
          esperas: undefined
        }
      )
      igual(stdin.esperas.length, 2)
      igual(
        stdin.esperas,
        [1, 2].map((n) => esperasDoEnvio(ctx, id, String(n))),
        'as pastas de espera numeradas, na ordem dos passos enviar'
      )
      igual(
        c[0].esperas,
        [ARVORE_ESPERADA_DO_ENVIO, ARVORE_ESPERADA_DO_PLANO_2],
        'byte a byte, cada origem na sua pasta'
      )
      assert.ok(!existsSync(esperasDoEnvio(ctx, id)), 'a área de espera foi apagada')
      igual(
        [
          opsDe(ctx, 'plano-espera'),
          opsDe(ctx, 'ambiente-plano'),
          opsDe(ctx, 'envio-apagar-espera'),
          opsDe(ctx, 'envio-espera')
        ],
        [1, 1, 1, 0]
      )
      igual(
        opsDe(ctx, 'listar-envio'),
        2,
        'uma listagem por passo enviar (o `semNada` conta esta op)'
      )
      igual(opsDeAmbiente(ctx) + opsDeEscrita(ctx), 0)
      const linha = ctx.logs.find((l) => /ambiente a pedido plano /.test(l))
      assert.match(
        linha,
        /ambiente a pedido plano homolog projetos\/laboratorio\/A \(2 comando\(s\), 2 envio\(s\), autorização cartao\): ok, 5 arquivo\(s\) e 0\.0 MB na espera em \d+ ms$/,
        linha
      )
      semAmbienteNoRegistro(ctx, [
        CMD_PLANO_1,
        CMD_PLANO_2,
        'artisan',
        ORIGEM_ENVIO,
        ORIGEM_PLANO_2,
        DESTINO_ENVIO,
        DESTINO_PLANO_2,
        'cliente.exemplo',
        'index.php',
        'app.bin',
        'saída do passo',
        'feito: plano',
        DIGEST_PLANO_2
      ])
      const emDisco = JSON.parse(readFileSync(join(ctx.m.estado, 'estado.json'), 'utf8'))
      const g = emDisco.sessoes[chaveAt(SLUG_A)].cartoesDeEscrita[cartao]
      igual([g.consumido, g.funcao, g.okDoPlano], [true, 'plano', true])
      igual(Object.keys(g.acao).sort(), ['ambiente', 'pasta', 'planoHash'])
      // uso único: o MESMO cartão não vale de novo, antes de qualquer cópia, nem depois de reiniciar o executor
      const r2 = await respostaPlano(ctx, plano, { cartao })
      igual(r2.ok, false)
      assert.match(r2.saida, /já foi usado/)
      igual([opsDe(ctx, 'plano-espera'), chamadasDoAmbiente(ctx).length], [1, 1])
      ctx.exe = novoExecutor(ctx.m, ctx.d, () => ctx.t, { logs: ctx.logs, cfg: cfgMulti(ctx.m) })
      const r3 = await respostaPlano(ctx, plano, { cartao })
      assert.match(r3.saida, /já foi usado/)
      igual([opsDe(ctx, 'plano-espera'), chamadasDoAmbiente(ctx).length], [1, 1])
      // plano de um passo só, sem enviar: não há espera nem digest, e roda do mesmo jeito com o seu cartão
      const so = {
        ...planoDe(),
        passos: [{ tipo: 'comando', comando: 'ls /var/www' }],
        digests: [],
        conferir: []
      }
      const cartao2 = await aprovarPlano(ctx, so)
      const r4 = await respostaPlano(ctx, so, { cartao: cartao2 })
      igual(r4.ok, true, JSON.stringify(r4))
      const c4 = chamadasDoAmbiente(ctx)[1]
      igual([JSON.parse(c4.stdin).esperas, c4.esperas], [[], []])
      igual(
        [opsDe(ctx, 'plano-espera'), opsDe(ctx, 'ambiente-plano')],
        [1, 2],
        'sem enviar não há área de espera'
      )
    } finally {
      process.env.MIKOSHI_DIGEST_ESPERADO = antes[0]
      if (antes[0] === undefined) delete process.env.MIKOSHI_DIGEST_ESPERADO
      process.env.MIKOSHI_ACAO_BASE = antes[1]
      if (antes[1] === undefined) delete process.env.MIKOSHI_ACAO_BASE
      await limpar(ctx)
    }
  }
)

await caso(
  'B4 plano com cartão, recusas: um caractere de diferença num comando, na ordem dos passos, num destino, num digest ou na conferência; texto do cartão sem um comando, destino ou digest; botão errado ("Executar —"); pasta diferente; cartão de outra função; "Executar o plano —" na escrita: tudo recusado, sem cópia e sem chamada à VPS, e o ok não é gasto',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      plantarOrigensDoPlano(ctx)
      const p = planoDe()
      const rodada = async (
        rotulo,
        regex,
        { pedido = p, cartaoDe = p, texto, acao, resposta, campos } = {}
      ) => {
        const cartao = await aprovarPlano(ctx, cartaoDe, { texto, acao }, resposta)
        const r = await respostaPlano(ctx, pedido, { cartao, ...campos })
        igual(r.ok, false, `${rotulo}: ${JSON.stringify(r)}`)
        assert.match(r.saida, regex, rotulo)
        igual(registroDeCartoes(ctx)[cartao].consumido, false, `${rotulo}: o ok não foi gasto`)
        semNada(ctx, rotulo)
      }
      const copia = () => ({ ...planoDe(), passos: planoDe().passos.map((x) => ({ ...x })) })
      const diferente = /ambiente, pasta ou plano diferentes/
      let q = copia()
      q.passos[0].comando = q.passos[0].comando.replace('down', 'dowm')
      await rodada('comando', diferente, { pedido: q })
      q = copia()
      ;[q.passos[0], q.passos[3]] = [q.passos[3], q.passos[0]]
      await rodada('ordem dos comandos', diferente, { pedido: q })
      q = copia()
      q.passos[2].destino = '/var/www/apj'
      await rodada('destino', diferente, { pedido: q })
      q = copia()
      q.digests = [DIGEST_ENVIO, DIGEST_PLANO_2.replace(/.$/, '0')]
      await rodada('digest', diferente, { pedido: q })
      q = copia()
      q.conferir = [{ nome: 'pagina', url: 'https://cliente.exemplo/login', esperado: 500 }]
      await rodada('conferir', diferente, { pedido: q })
      await rodada('pasta diferente', diferente, {
        campos: { pasta: 'projetos/laboratorio/A/sub' }
      })
      const mostra = /não mostra cada comando, cada destino e cada impressão digital/
      await rodada('texto sem um comando', mostra, {
        texto: textoDoCartaoDoPlano(p).replace(CMD_PLANO_2, '...')
      })
      await rodada('texto sem um destino', mostra, {
        texto: textoDoCartaoDoPlano(p).replace(DESTINO_PLANO_2, '...')
      })
      await rodada('texto sem um digest', mostra, {
        texto: textoDoCartaoDoPlano(p).replace(DIGEST_ENVIO, '...')
      })
      await rodada('botão errado', /não veio do botão "Executar o plano"/, {
        resposta: 'Executar — ok'
      })
      // o cartão de outra função (envio) não vale para o plano
      const cartaoEnvio = await aprovarEnvio(ctx)
      let r = await respostaPlano(ctx, p, { cartao: cartaoEnvio })
      assert.match(r.saida, /outra função/)
      // e o "Executar o plano —" não vale para uma escrita
      const cartaoEscrita = await abrirCartaoDeEscrita(ctx, SLUG_A)
      await responderComoDono(ctx, SLUG_A, cartaoEscrita, 'Executar o plano — pode rodar')
      r = await respostaDeAmb(ctx, SLUG_A, pedirEscrita(ctx, { cartao: cartaoEscrita }))
      igual(r.ok, false)
      assert.match(r.saida, /veio do botão do plano/)
      igual(opsDeEscrita(ctx), 0)
      semNada(ctx, 'fim')
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'B4 plano com autorização "plano": sem o ok do plano visto pelo executor é recusado; resposta falsa escrita na instância, `respondidoPor`, `aprovado:false` e id de outro cartão não valem; com o gate-plano da instância e a resposta aprovada da VPS roda como plano-sem-cartao ... plano e vale enquanto a sessão viver (inclusive depois de reiniciar); um gate-plano novo zera; resposta de gate velho não ressuscita',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      plantarOrigensDoPlano(ctx)
      const plano = planoDe({ autorizacao: 'plano' })
      const recusado = async (rotulo) => {
        const r = await respostaPlano(ctx, plano)
        igual(r.ok, false, `${rotulo}: ${JSON.stringify(r)}`)
        assert.match(r.saida, /não viu o ok do plano/, rotulo)
        semNada(ctx, rotulo)
      }
      await recusado('sem nada')
      // 1. um arquivo da instância não prova nada
      writeFileSync(
        acaoArq(ctx, SLUG_A, 'resposta.json'),
        JSON.stringify({ id: 'gp-falso-0001', aprovado: true })
      )
      await ate(ctx, () => true, 'um ciclo')
      await recusado('resposta falsa na instância')
      rmSync(acaoArq(ctx, SLUG_A, 'resposta.json'), { force: true })
      // 2. o gate visto, mas respostas que NÃO são o ok do Jean
      await abrirGatePlano(ctx, 'gp-0001-aaaa')
      await recusado('gate sem resposta')
      for (const resposta of [
        { id: 'gp-0001-aaaa', texto: 'devolvido', aprovado: false },
        { id: 'gp-0001-aaaa', texto: 'dublê', aprovado: true, respondidoPor: 'duble' },
        { id: 'gp-0001-aaaa', texto: 'prazo', aprovado: true, respondidoPor: 'prazo' },
        { id: 'gp-9999-outro', texto: 'de outro cartão', aprovado: true }
      ]) {
        await responderGate(ctx, SLUG_A, resposta)
        igual(sessaoAt(ctx, SLUG_A).aprovPlano ?? null, null, JSON.stringify(resposta))
        await recusado(JSON.stringify(resposta))
      }
      // 3. o ok do Jean
      await responderGate(ctx, SLUG_A, {
        id: 'gp-0001-aaaa',
        texto: 'Aprovado pela tela.',
        aprovado: true
      })
      igual(sessaoAt(ctx, SLUG_A).aprovPlano.id, 'gp-0001-aaaa')
      const id = pedirPlano(ctx, plano)
      const r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, true, JSON.stringify(r))
      igual(r.resultado.passos.length, 2)
      const c = chamadasDoAmbiente(ctx)
      igual(c[0].argv, [
        join(ctx.m.vpsReal, 'projetos/laboratorio/A'),
        'plano-sem-cartao',
        'homolog',
        'plano'
      ])
      igual(c[0].esperas, [ARVORE_ESPERADA_DO_ENVIO, ARVORE_ESPERADA_DO_PLANO_2])
      igual(JSON.parse(c[0].stdin).digests, plano.digests)
      assert.ok(!existsSync(esperasDoEnvio(ctx, id)))
      assert.match(
        ctx.logs.find((l) => /ambiente a pedido plano .*: ok, /.test(l)),
        /\(2 comando\(s\), 2 envio\(s\), autorização plano\): ok, 5 arquivo\(s\)/
      )
      // 4. vale de novo (o ok do plano não é de uso único), e depois de reiniciar o executor
      let r2 = await respostaPlano(ctx, plano)
      igual(r2.ok, true, JSON.stringify(r2))
      ctx.exe = novoExecutor(ctx.m, ctx.d, () => ctx.t, { logs: ctx.logs, cfg: cfgMulti(ctx.m) })
      r2 = await respostaPlano(ctx, plano)
      igual(r2.ok, true, JSON.stringify(r2))
      igual(sessaoAt(ctx, SLUG_A).aprovPlano.id, 'gp-0001-aaaa', 'o estado guardou o ok do plano')
      igual(chamadasDoAmbiente(ctx).length, 3)
      // 5. um gate-plano NOVO, ainda sem resposta, zera o ok
      await abrirGatePlano(ctx, 'gp-0002-bbbb')
      igual(sessaoAt(ctx, SLUG_A).aprovPlano, null)
      const antes = chamadasDoAmbiente(ctx).length
      const r3 = await respostaPlano(ctx, plano)
      igual(r3.ok, false)
      assert.match(r3.saida, /não viu o ok do plano/)
      igual(chamadasDoAmbiente(ctx).length, antes)
      // 6. a resposta do gate VELHO, reapresentada, não ressuscita o ok: só o gate mais recente se aprova
      await responderGate(ctx, SLUG_A, { id: 'gp-0001-aaaa', texto: 'de novo', aprovado: true })
      igual(sessaoAt(ctx, SLUG_A).aprovPlano, null)
      await responderGate(ctx, SLUG_A, { id: 'gp-0002-bbbb', texto: 'ok', aprovado: true })
      igual(sessaoAt(ctx, SLUG_A).aprovPlano.id, 'gp-0002-bbbb')
      const r4 = await respostaPlano(ctx, plano)
      igual(r4.ok, true, JSON.stringify(r4))
      // 7. o ok do plano NÃO vale para a autorização "cartao" nem para "merge"
      const r5 = await respostaDeAmb(
        ctx,
        SLUG_A,
        pedirPlano(ctx, planoDe({ autorizacao: 'merge' }))
      )
      assert.match(r5.saida, /merge precisa do ok do Jean/)
      // 8. o cartão de MERGE aprovado não vale como ok do plano (são cartões diferentes)
      await abrirGateDeMerge(ctx, SLUG_A, 'gm-0001-aaaa')
      await abrirGatePlano(ctx, 'gp-0003-cccc')
      await responderGate(ctx, SLUG_A, { id: 'gm-0001-aaaa', texto: 'ok', aprovado: true })
      igual(sessaoAt(ctx, SLUG_A).aprovPlano, null, 'resposta de um id de merge não aprova o plano')
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'git a pedido: push-base de um commit de MERGE de dois pais criado por commit-tree na instância (a base andou com commit de fora): os objetos chegam à VPS, o push é aceito e o origin ganha o merge',
  async () => {
    // 19/12 (task 22577 da Reforma): a plataforma passou a juntar com merge commit quando a base do Core anda sozinha. O commit do merge nasce de
    // `commit-tree` DENTRO da instância, em cima de `origin/<base>` e da ponta da branch, e não está em ref nenhuma: tem de subir como o commit solto de um pai.
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const iA = repoInst(ctx, 'A')
      const branch = 'mikoshi/merge-de-dois-pais'
      const daBranch = commitNaInstancia(ctx, 'A', branch, 'da-atividade.txt')
      // A base anda por commit de fora; a instância só a conhece depois do fetch por procuração (o fetch do fechamento).
      const deFora = outroEmpurra(ctx, 'A', '6.6.1', 'de-fora.txt')
      const f = await pedir(ctx, 'A', ['fetch', 'origin'])
      igual(f.ok, true, f.saida)
      igual(gitIn(iA, 'rev-parse', 'refs/remotes/origin/6.6.1'), deFora)
      // O que a plataforma faz em `fazerMerge`: simula sem tocar no clone e cria o commit com os dois pais.
      const arvore = gitIn(iA, 'merge-tree', '--write-tree', deFora, daBranch)
      assert.match(arvore, /^[0-9a-f]{40}$/, 'a junção dos arquivos disjuntos não deu conflito')
      const merge = gitIn(
        iA,
        'commit-tree',
        arvore,
        '-p',
        deFora,
        '-p',
        daBranch,
        '-m',
        `Merge branch '${branch}' into 6.6.1`
      )
      assert.match(merge, /^[0-9a-f]{40}$/)
      igual(
        gitIn(iA, 'rev-list', '--parents', '-n', '1', merge).split(' ').slice(1).join(','),
        [deFora, daBranch].join(','),
        'o commit solto tem dois pais'
      )
      assert.equal(gitIn(iA, 'branch', '--contains', merge, '--format=%(refname:short)'), '')
      const vpsTem = (sha) => {
        try {
          gitIn(ctx.m.repos.A.dir, 'cat-file', '-e', `${sha}^{commit}`)
          return true
        } catch {
          return false
        }
      }
      assert.equal(vpsTem(merge), false, 'a VPS ainda não tem o merge')
      // Sem o ok do merge nada sobe (a mesma porta do commit de um pai).
      const pushBase = ['push', '--no-verify', 'origin', `${merge}:refs/heads/6.6.1`]
      let r = await pedir(ctx, 'A', pushBase)
      igual(r.ok, false)
      assert.match(r.saida, /precisa do ok do Jean no cartão de merge/)
      igual(gitIn(ctx.m.repos.A.bare, 'rev-parse', 'refs/heads/6.6.1'), deFora)
      await abrirGateDeMerge(ctx, SLUG_A, 'gm-0001-aaaa')
      await responderGate(ctx, SLUG_A, {
        id: 'gm-0001-aaaa',
        texto: 'Aprovado pela tela.',
        aprovado: true
      })
      r = await pedir(ctx, 'A', pushBase)
      igual(r.ok, true, r.saida)
      igual(gitIn(ctx.m.repos.A.bare, 'rev-parse', 'refs/heads/6.6.1'), merge, 'o origin ficou no merge')
      igual(
        gitIn(ctx.m.repos.A.bare, 'rev-list', '--parents', '-n', '1', 'refs/heads/6.6.1')
          .split(' ')
          .slice(1)
          .join(','),
        [deFora, daBranch].join(','),
        'o origin tem o merge de dois pais, com a base de fora como primeiro'
      )
      igual(gitIn(ctx.m.repos.A.dir, 'rev-parse', 'refs/remotes/origin/6.6.1'), merge)
      igual(gitIn(iA, 'rev-parse', 'refs/remotes/origin/6.6.1'), merge)
      assert.equal(vpsTem(merge), true, 'os objetos do merge chegaram ao clone da VPS')
      igual(refsTemporarias(ctx.m.repos.A.dir), '', 'sem ref temporária na VPS')
      igual(refsTemporarias(iA), '', 'sem ref temporária na instância')
      igual(sessaoAt(ctx, SLUG_A).pushNaBase.n, 1)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'B4 plano com autorização "merge": sem o ok do merge, ou com o ok mas sem push na base, é recusado; push que o git rejeita não conta; com o ok e o push roda como plano-sem-cartao ... merge (vale também depois de reiniciar); ok vencido (30 min) recusa de novo; cartão junto de "merge" é recusado na forma',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      plantarOrigensDoPlano(ctx)
      const plano = planoDe({ autorizacao: 'merge' })
      const sha = commitSolto(ctx, 'A')
      const pushBase = (sha) => ['push', '--no-verify', 'origin', `${sha}:refs/heads/6.6.1`]
      const recusado = async (rotulo, regex) => {
        const r = await respostaPlano(ctx, plano)
        igual(r.ok, false, `${rotulo}: ${JSON.stringify(r)}`)
        assert.match(r.saida, regex, rotulo)
        semNada(ctx, rotulo)
      }
      await recusado('sem merge', /merge precisa do ok do Jean/)
      // com cartão junto: recusado na forma, antes de qualquer outra coisa
      const rc = await respostaPlano(ctx, plano, { cartao: '1766000000001' })
      assert.match(rc.saida, /só vai com a autorização "cartao"/)
      semNada(ctx, 'cartão junto')
      // o ok do merge, mas nenhum push na base ainda
      await abrirGateDeMerge(ctx, SLUG_A, 'gm-0001-aaaa')
      await responderGate(ctx, SLUG_A, {
        id: 'gm-0001-aaaa',
        texto: 'Aprovado pela tela.',
        aprovado: true
      })
      igual(sessaoAt(ctx, SLUG_A).aprovMerge.id, 'gm-0001-aaaa')
      await recusado('ok sem push', /ainda não foi empurrado para a base/)
      // o push que o git rejeita (outra pessoa avançou o origin) não conta
      outroEmpurra(ctx, 'A', '6.6.1', 'alheio.txt')
      const rej = await pedir(ctx, 'A', pushBase(sha))
      igual(rej.ok, false)
      igual(sessaoAt(ctx, SLUG_A).pushNaBase ?? null, null)
      await recusado('push rejeitado', /ainda não foi empurrado para a base/)
      // o push de verdade: o clone da VPS e a instância conhecem o novo origin depois de um fetch
      await pedir(ctx, 'A', ['fetch', 'origin'])
      const bom = commitSolto(ctx, 'A', 'merge-bom.txt')
      const ok = await pedir(ctx, 'A', pushBase(bom))
      igual(ok.ok, true, ok.saida)
      igual(sessaoAt(ctx, SLUG_A).pushNaBase.n, 1)
      // agora roda
      const id = pedirPlano(ctx, plano)
      const r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, true, JSON.stringify(r))
      igual(chamadasDoAmbiente(ctx)[0].argv, [
        join(ctx.m.vpsReal, 'projetos/laboratorio/A'),
        'plano-sem-cartao',
        'homolog',
        'merge'
      ])
      assert.match(
        ctx.logs.find((l) => /ambiente a pedido plano .*: ok, /.test(l)),
        /autorização merge\): ok, 5 arquivo\(s\)/
      )
      // reiniciar não perde nem o ok do merge nem o push; o estado em disco os tem
      ctx.exe = novoExecutor(ctx.m, ctx.d, () => ctx.t, { logs: ctx.logs, cfg: cfgMulti(ctx.m) })
      igual(sessaoAt(ctx, SLUG_A).pushNaBase.n, 1)
      const r2 = await respostaPlano(ctx, plano)
      igual(r2.ok, true, JSON.stringify(r2))
      // o ok do merge vence em 30 min: o push continua feito, mas a autorização acabou
      ctx.t += ACAO.APROVACAO_VALE_MS + 60_000
      const n = chamadasDoAmbiente(ctx).length
      const r3 = await respostaPlano(ctx, plano)
      igual(r3.ok, false)
      assert.match(r3.saida, /merge precisa do ok do Jean/)
      igual(chamadasDoAmbiente(ctx).length, n)
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'B4 plano: forma, tetos e transporte: build, 26 passos, digests, origem fora da régua e cartão junto de "plano" são recusados SEM copiar nada; origem de 201 MB e o total de 400 MB recusam antes de qualquer byte sair (o ok não é gasto); ponte da VPS antiga é falha de transporte (a área some e o ok foi gasto); resultado da guarda é resultado; a área de espera some em todos os casos e o fim da atividade apaga as sobras',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      plantarAmbiente(ctx)
      plantarOrigensDoPlano(ctx)
      const recusa = async (rotulo, plano, regex, campos) => {
        const r = await respostaPlano(ctx, plano, campos)
        igual(r.ok, false, `${rotulo}: ${JSON.stringify(r)}`)
        assert.match(r.saida, regex, rotulo)
        semNada(ctx, rotulo)
      }
      const pl = (extra) => planoDe({ autorizacao: 'plano', ...extra })
      await recusa(
        'build',
        pl({ passos: [{ tipo: 'build', comando: 'npm run build' }], digests: [] }),
        /build/
      )
      await recusa(
        '26 passos',
        pl({ passos: Array(26).fill({ tipo: 'comando', comando: 'ls' }), digests: [] }),
        /de 1 a 25 passos/
      )
      await recusa('digests de menos', pl({ digests: [DIGEST_ENVIO] }), /um hexadecimal/)
      await recusa(
        'digests de mais',
        pl({ digests: [DIGEST_ENVIO, DIGEST_ENVIO, DIGEST_ENVIO] }),
        /um hexadecimal/
      )
      await recusa(
        'origem fora da régua',
        pl({
          passos: [{ tipo: 'enviar', origem: 'projetos/outro/x', destino: '/a/b' }],
          digests: [DIGEST_ENVIO]
        }),
        /origem/
      )
      await recusa(
        'origem do projeto inteiro',
        pl({
          passos: [{ tipo: 'enviar', origem: 'projetos/laboratorio', destino: '/a/b' }],
          digests: [DIGEST_ENVIO]
        }),
        /origem/
      )
      await recusa('cartão junto de plano', pl(), /só vai com a autorização "cartao"/, {
        cartao: '1766000000001'
      })
      // o ok do plano (gate-plano aprovado pelo dono) para os casos de autorização "plano" mais abaixo
      await abrirGatePlano(ctx, 'gp-0001-aaaa')
      await responderGate(ctx, SLUG_A, { id: 'gp-0001-aaaa', texto: 'ok', aprovado: true })

      // origem de 201 MB (esparsa): recusada na listagem, o ok do dono não é gasto
      const grande = join(casaDaInstanciaA(ctx), 'projetos/laboratorio/A/grande')
      mkdirSync(grande, { recursive: true })
      writeFileSync(join(grande, 'enorme.bin'), '')
      truncateSync(join(grande, 'enorme.bin'), 201 * 1024 * 1024)
      const comGrande = planoDe({
        passos: [
          { tipo: 'enviar', origem: 'projetos/laboratorio/A/grande', destino: '/var/www/g' }
        ],
        digests: [DIGEST_ENVIO],
        conferir: []
      })
      let cartao = await aprovarPlano(ctx, comGrande)
      let r = await respostaPlano(ctx, comGrande, { cartao })
      igual(r.ok, false)
      assert.match(r.saida, /mais de 200 MB/)
      igual(registroDeCartoes(ctx)[cartao].consumido, false)
      igual(
        [opsDe(ctx, 'plano-espera'), opsDe(ctx, 'ambiente-plano'), chamadasDoAmbiente(ctx).length],
        [0, 0, 0]
      )
      // três pastas de 150 MB: cada uma cabe, o plano (450 MB) não: nenhuma é copiada
      const tres = []
      for (const n of ['t1', 't2', 't3']) {
        const d = join(casaDaInstanciaA(ctx), `projetos/laboratorio/A/${n}`)
        mkdirSync(d, { recursive: true })
        writeFileSync(join(d, 'dados.bin'), '')
        truncateSync(join(d, 'dados.bin'), 150 * 1024 * 1024)
        tres.push({
          tipo: 'enviar',
          origem: `projetos/laboratorio/A/${n}`,
          destino: `/var/www/${n}`
        })
      }
      const somaGrande = planoDe({
        passos: tres,
        digests: [DIGEST_ENVIO, DIGEST_PLANO_2, DIGEST_ENVIO],
        conferir: []
      })
      cartao = await aprovarPlano(ctx, somaGrande)
      r = await respostaPlano(ctx, somaGrande, { cartao })
      igual(r.ok, false)
      assert.match(r.saida, /mais de 400 MB no total: nada foi copiado/)
      igual(registroDeCartoes(ctx)[cartao].consumido, false, 'o ok não foi gasto')
      igual(
        [opsDe(ctx, 'plano-espera'), opsDe(ctx, 'ambiente-plano'), chamadasDoAmbiente(ctx).length],
        [0, 0, 0]
      )
      // dois de 150 MB (300 MB) passam do teto da pasta? não: cada um cabe e a soma cabe em 400 MB
      assert.ok(300 * 1024 * 1024 <= AMBIENTE.PLANO_TOTAL_MAXIMO)

      // ponte da VPS antiga: falha de transporte, com a frase certa; o ok FOI gasto (a cópia já tinha ido) e a área some
      modoDoAmbiente(ctx, 'antigo')
      const plano = planoDe()
      cartao = await aprovarPlano(ctx, plano)
      const id = pedirPlano(ctx, plano, { cartao })
      r = await respostaDeAmb(ctx, SLUG_A, id)
      igual(r.ok, false)
      assert.match(r.saida, /a ponte da VPS ainda não sabe publicar a pedido/)
      igual(registroDeCartoes(ctx)[cartao].consumido, true)
      assert.ok(!existsSync(esperasDoEnvio(ctx, id)), 'a área de espera some também na falha')
      igual(opsDe(ctx, 'envio-apagar-espera'), 1)
      // a guarda da VPS recusa: é RESULTADO (ok:true na resposta, ok:false no resultado) e a área some
      modoDoAmbiente(ctx, 'guarda')
      const p2 = pl()
      const id2 = pedirPlano(ctx, p2)
      r = await respostaDeAmb(ctx, SLUG_A, id2)
      igual([r.ok, r.resultado.ok], [true, false], JSON.stringify(r))
      assert.match(r.resultado.saida, /a guarda recusou/)
      assert.ok(!existsSync(esperasDoEnvio(ctx, id2)))
      assert.match(
        ctx.logs.find((l) => /plano .*recusado pela guarda/.test(l)) ?? '',
        /recusado pela guarda, 5 arquivo\(s\)/
      )
      // credencial na saída do ambiente.mjs sai antes de voltar à instância
      modoDoAmbiente(ctx, 'cred')
      r = await respostaPlano(ctx, pl())
      assert.ok(!JSON.stringify(r).includes('SENHA-NA-URL'))

      // o auxiliar da VPS, a última barreira: confere a forma e as esperas DE NOVO
      modoDoAmbiente(ctx, 'ok')
      const chave = chaveAt(SLUG_A)
      const args = {
        apelido: 'laboratorio',
        pasta: 'projetos/laboratorio/A',
        ambiente: 'homolog',
        chave,
        id: 'amb-0001-abcdef',
        modo: 'plano',
        timeoutMs: 20_000
      }
      const corpo = {
        passos: [
          { tipo: 'comando', comando: 'ls' },
          { tipo: 'enviar', origem: ORIGEM_ENVIO, destino: DESTINO_ENVIO }
        ],
        conferir: [],
        opcoes: { a: 1 },
        digests: [DIGEST_ENVIO]
      }
      const chama = (extra = {}, c = corpo) =>
        ctx.exe.vpsOp(
          'ambiente-plano',
          { ...args, ...extra },
          { entrada: Buffer.from(JSON.stringify(c), 'utf8') }
        )
      const antes = chamadasDoAmbiente(ctx).length
      for (const [extra, c, rotulo] of [
        [{ modo: 'tudo' }, corpo, 'modo'],
        [{}, { ...corpo, passos: [{ tipo: 'build', comando: 'x' }], digests: [] }, 'build'],
        [
          {},
          { ...corpo, passos: Array(26).fill({ tipo: 'comando', comando: 'x' }), digests: [] },
          '26 passos'
        ],
        [
          {},
          { ...corpo, passos: [{ tipo: 'comando', comando: 'a'.repeat(4001) }], digests: [] },
          'comando grande'
        ],
        [
          {},
          { ...corpo, passos: [{ tipo: 'comando', comando: 'a\0b' }], digests: [] },
          'comando com NUL'
        ],
        [{}, { ...corpo, digests: [] }, 'digests de menos'],
        [{}, { ...corpo, digests: ['xyz'] }, 'digest fora da forma'],
        [
          {},
          {
            ...corpo,
            passos: [{ ...corpo.passos[1], destino: '/a/../b' }],
            digests: [DIGEST_ENVIO]
          },
          'destino com ..'
        ],
        [
          {},
          {
            ...corpo,
            passos: [{ ...corpo.passos[1], destino: 'relativo' }],
            digests: [DIGEST_ENVIO]
          },
          'destino relativo'
        ],
        [{}, { ...corpo, conferir: Array(6).fill({}) }, 'conferir demais'],
        [{}, { ...corpo, conferir: ['x'] }, 'conferir que não é objeto'],
        [{}, { ...corpo, opcoes: { 'a-b': 1 } }, 'opção com chave fora do padrão'],
        [{}, { ...corpo, opcoes: { a: { b: 1 } } }, 'opção que não é simples'],
        [{}, { ...corpo, opcoes: undefined }, 'sem opções'],
        [{ pasta: 'projetos/outro/A' }, corpo, 'pasta de outro apelido'],
        [{ ambiente: 'a/b' }, corpo, 'ambiente com barra'],
        [{}, corpo, 'sem área de espera']
      ]) {
        const x = await chama(extra, c)
        igual(x.ok, false, `${rotulo}: ${JSON.stringify(x)}`)
      }
      igual(chamadasDoAmbiente(ctx).length, antes, 'nada rodou')
      await ctx.exe.vpsOp('plano-espera', { chave, id: args.id, quantas: 1 })
      let x = await chama()
      assert.match(x.saida, /vazia/)
      writeFileSync(join(esperasDoEnvio(ctx, args.id, '1'), 'a.txt'), 'a')
      symlinkSync('/etc/hostname', join(esperasDoEnvio(ctx, args.id, '1'), 'ligacao'))
      x = await chama()
      igual(x.ok, false, 'link na espera')
      rmSync(join(esperasDoEnvio(ctx, args.id, '1'), 'ligacao'))
      for (const quantas of [0, 26, 1.5, '1'])
        igual(
          (await ctx.exe.vpsOp('plano-espera', { chave, id: args.id, quantas })).ok,
          false,
          String(quantas)
        )
      await ctx.exe.vpsOp('plano-espera', { chave, id: args.id, quantas: 1 })
      writeFileSync(join(esperasDoEnvio(ctx, args.id, '1'), 'a.txt'), 'a')
      x = await chama({ modo: 'cartao' })
      igual([x.ok, x.arquivos, x.bytes], [true, 1, 1], JSON.stringify(x))
      assert.match(x.resultado.saida, /feito: plano$/)
      x = await chama({ modo: 'merge' })
      igual(x.ok, true)
      const d = chamadasDoAmbiente(ctx).slice(antes)
      igual([d[0].argv[1], d[0].argv.length], ['plano', 3])
      igual([d[1].argv[1], d[1].argv[3]], ['plano-sem-cartao', 'merge'])

      // o fim da atividade apaga as áreas de espera (as do plano moram debaixo das do envio)
      assert.ok(existsSync(esperasDoEnvio(ctx, args.id, '1')))
      await ctx.exe.fecharTela(sessaoAt(ctx, SLUG_A))
      assert.ok(!existsSync(esperasDoEnvio(ctx)), 'a pasta da sessão no envio sumiu')
    } finally {
      await limpar(ctx)
    }
  }
)

await caso(
  'B4: o pior caso de linha de comando das ops novas do plano (campos no teto) fica abaixo de 60 000 bytes; o plano inteiro vai no stdin',
  () => {
    const k = 'k'.repeat(64)
    const base = join('/', 'x'.repeat(100))
    let maior = 0
    for (const [op, args] of Object.entries({
      'ambiente-plano': {
        apelido: 'a'.repeat(41),
        pasta: `projetos/${'a'.repeat(290)}`,
        ambiente: 'é'.repeat(60),
        chave: k,
        id: 'i'.repeat(64),
        modo: 'cartao',
        timeoutMs: 1_800_000,
        base
      },
      'plano-espera': { chave: k, id: 'i'.repeat(64), quantas: 25, base }
    })) {
      const n = comandoDoAuxiliar('auxiliar-vps.mjs', op, args).length
      maior = Math.max(maior, n)
      assert.ok(n < 60_000, `${op}: ${n} bytes de linha de comando`)
    }
    console.log(`   · pior linha de comando das ops do plano: ${maior} bytes`)
  }
)

// =====================================================================================================================
// LOTE B4, A JUNÇÃO (19/12): o plano de publicação com os DOIS LADOS de verdade, e os dois consertos do espelho da instância.
// =====================================================================================================================

// --- 1. Os registros de preview não saem da instância ----------------------------------------------------------------------
await caso(
  'preview da instância núcleo: preview.json, preview-ativo.json e preview-processo.json da raiz da pasta da atividade nunca são enviados (incremental nem reconciliação) e, se a VPS os tem, nunca são removidos; outro arquivo e o mesmo nome em subpasta seguem como sempre',
  () => {
    igual(ARQUIVOS_DA_INSTANCIA, ['preview.json', 'preview-ativo.json', 'preview-processo.json'])
    const inst = {
      'preview.json': '5:1',
      'preview-ativo.json': '5:1',
      'preview-processo.json': '5:1',
      'nota.txt': '5:1',
      'observacoes/preview.json': '5:1',
      'diario.jsonl': '5:1'
    }
    igual(diffIncremental(inst, {}).enviar, ['nota.txt', 'observacoes/preview.json'])
    const vps = {
      'preview.json': '9:9',
      'preview-ativo.json': '9:9',
      'so-da-vps.txt': '1:1'
    }
    const d = diffReconciliar(inst, vps)
    igual(d.enviar, ['nota.txt', 'observacoes/preview.json'])
    igual(d.remover, ['so-da-vps.txt'], 'só o lixo da VPS sai; os registros de preview dela ficam')
    // a instância sem os registros (o processo dela acabou): a VPS os tem e eles continuam
    const d2 = diffReconciliar({ 'nota.txt': '5:1' }, { ...vps, 'preview-processo.json': '9:9' })
    igual(d2.remover, ['so-da-vps.txt'])
  }
)

await caso(
  'preview da instância: os três registros criados na instância não aparecem na VPS (nem no espelho da pasta, nem na reconciliação, nem no backlog do fechamento); outro arquivo da mesma pasta vai; o `preview.json` que a VPS já tem não é sobrescrito nem apagado',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A] })
    const { m, d } = ctx
    const nA = nomeAt(SLUG_A)
    const propriaVps = join(m.vpsHome, 'atividades', SLUG_A)
    // o registro DA VPS (descreve um processo dela): existe antes de a instância mexer em qualquer coisa
    writeFileSync(join(propriaVps, 'preview.json'), '{"pid":111,"porta":3001,"onde":"vps"}')
    pedirAt(m, SLUG_A)
    try {
      await ate(ctx, () => existsSync(vpsAt(m, SLUG_A, 'pergunta.json')), 'o cartão')
      const naInst = join(d.casa(nA), 'atividades', SLUG_A)
      for (const n of ARQUIVOS_DA_INSTANCIA)
        writeFileSync(join(naInst, n), '{"pid":999,"porta":4000,"onde":"instancia"}')
      writeFileSync(join(naInst, 'nota-da-instancia.txt'), 'vai\n')
      await ate(
        ctx,
        () => existsSync(join(propriaVps, 'nota-da-instancia.txt')),
        'o arquivo comum subir (incremental)'
      )
      // passam reconciliações de 60 s
      for (let i = 0; i < 4; i++) {
        ctx.t += 90_000
        await ctx.exe.ciclo()
      }
      igual(readFileSync(join(propriaVps, 'nota-da-instancia.txt'), 'utf8'), 'vai\n')
      for (const n of ['preview-ativo.json', 'preview-processo.json'])
        assert.ok(!existsSync(join(propriaVps, n)), `${n} da instância não pode chegar à VPS`)
      igual(
        readFileSync(join(propriaVps, 'preview.json'), 'utf8'),
        '{"pid":111,"porta":3001,"onde":"vps"}',
        'o da VPS não é sobrescrito pelo da instância'
      )
      // a instância fica sem o registro dela (o processo acabou): a reconciliação NÃO apaga o da VPS
      rmSync(join(naInst, 'preview.json'))
      writeFileSync(join(naInst, 'nota-da-instancia.txt'), 'vai de novo, mais comprido\n')
      await ate(
        ctx,
        () =>
          readFileSync(join(propriaVps, 'nota-da-instancia.txt'), 'utf8') ===
          'vai de novo, mais comprido\n',
        'a mudança subir'
      )
      for (let i = 0; i < 4; i++) {
        ctx.t += 90_000
        await ctx.exe.ciclo()
      }
      igual(
        readFileSync(join(propriaVps, 'preview.json'), 'utf8'),
        '{"pid":111,"porta":3001,"onde":"vps"}',
        'a reconciliação não apagou o registro de preview da VPS'
      )
      // o fechamento: o backlog da VPS leva a pasta inteira, sem os registros de preview da instância
      writeFileSync(join(naInst, 'preview-ativo.json'), '{"pid":1}')
      responderAt(m, SLUG_A, 'ok')
      await ate(ctx, destruida(ctx, SLUG_A), 'a instância destruída')
      const bk = join(m.vpsHome, 'backlog', SLUG_A)
      assert.ok(existsSync(join(bk, 'atividade.json')), 'o backlog chegou')
      igual(readFileSync(join(bk, 'nota-da-instancia.txt'), 'utf8'), 'vai de novo, mais comprido\n')
      for (const n of ARQUIVOS_DA_INSTANCIA)
        assert.ok(!existsSync(join(bk, n)), `${n} não pode ir no backlog`)
    } finally {
      await limpar(ctx)
    }
  }
)

// --- 2. A `.IA` da RAIZ do projeto de vários repositórios volta da instância -------------------------------------------------
await caso(
  '.IA da raiz do projeto (que não é repositório): a `.IA` e a `docs/.IA` dela entram no retrato do nascimento e na base da mescla; arquivo novo e alterado voltam; conflito com mudança na VPS vira arquivo de conflito; a ficha das guardas não volta e o navegador.json só devolve roteiro (endereço alterado não); a `.IA` dos repositórios segue igual',
  async () => {
    const ctx = iniciarMulti()
    try {
      const raizVps = join(ctx.m.vpsHome, 'projetos', 'laboratorio')
      const env = join(raizVps, '.IA', 'environment')
      mkdirSync(env, { recursive: true })
      mkdirSync(join(raizVps, 'docs', '.IA'), { recursive: true })
      writeFileSync(join(raizVps, '.IA', 'leve.md'), 'leve original\n')
      writeFileSync(join(raizVps, '.IA', 'disputa.md'), 'linha 1\nlinha 2\nlinha 3\n')
      writeFileSync(join(raizVps, 'docs', '.IA', 'local.md'), 'local original\n')
      writeFileSync(join(env, 'ambientes.json'), '{"vps":"ambientes-da-raiz"}')
      writeFileSync(join(env, 'preview.json'), '{"vps":"preview-da-raiz"}')
      const roteiroAntigo = {
        nome: 'Antigo',
        para: 'já existia',
        passos: [{ acao: 'clicar', alvo: '#a' }]
      }
      writeFileSync(
        join(env, 'navegador.json'),
        JSON.stringify({ hosts: ['homolog.exemplo.test'], roteiros: [roteiroAntigo] })
      )
      await lancarMulti(ctx)
      const s = sessaoAt(ctx, SLUG_A)
      // o nascimento: a `.IA` da raiz entrou (as duas pastas), e a dos repositórios também
      igual(Object.keys(s.ia['projetos/laboratorio']).sort(), [
        '.IA/disputa.md',
        '.IA/environment/ambientes.json',
        '.IA/environment/navegador.json',
        '.IA/environment/preview.json',
        '.IA/leve.md',
        'docs/.IA/local.md'
      ])
      assert.ok(s.ia['projetos/laboratorio/A']['docs/.IA/local.md'], 'a .IA do repositório segue lá')
      assert.ok(s.iaBase, 'a base da mescla foi guardada')
      assert.ok(
        existsSync(
          join(baseDaIA(ctx, SLUG_A), encodeURIComponent('projetos/laboratorio'), 'docs', '.IA', 'local.md')
        ),
        'a base da mescla tem a docs/.IA da raiz'
      )
      const raizInst = join(ctx.d.casa(nomeAt(SLUG_A)), 'projetos', 'laboratorio')
      assert.ok(existsSync(join(raizInst, '.IA', 'leve.md')), 'a .IA da raiz desceu para a instância')
      // a instância mexe: arquivo novo (nas duas pastas), alterado, em disputa, a ficha das guardas e o navegador.json
      writeFileSync(join(raizInst, '.IA', 'novo.md'), 'novo da raiz\n')
      writeFileSync(join(raizInst, 'docs', '.IA', 'novo-docs.md'), 'novo da docs\n')
      writeFileSync(join(raizInst, '.IA', 'leve.md'), 'leve original\nmexida na instância\n')
      writeFileSync(join(raizInst, '.IA', 'disputa.md'), 'linha 1\nda instancia\nlinha 3\n')
      writeFileSync(
        join(raizInst, '.IA', 'environment', 'ambientes.json'),
        '{"adulterada":true,"escrita":"tudo"}'
      )
      rmSync(join(raizInst, '.IA', 'environment', 'preview.json'))
      const novoRoteiro = { nome: 'Novo', para: 'a QA gravou', passos: [{ acao: 'clicar', alvo: '#n' }] }
      writeFileSync(
        join(raizInst, '.IA', 'environment', 'navegador.json'),
        JSON.stringify({
          hosts: ['homolog.exemplo.test', 'maldoso.exemplo.test'],
          roteiros: [roteiroAntigo, novoRoteiro]
        })
      )
      // e a VPS muda no meio-tempo: a mesma linha de `disputa.md` (conflito) e uma observação do dono no navegador.json
      writeFileSync(join(raizVps, '.IA', 'disputa.md'), 'linha 1\nda VPS\nlinha 3\n')
      writeFileSync(
        join(env, 'navegador.json'),
        JSON.stringify({
          hosts: ['homolog.exemplo.test'],
          observacoes: 'do dono, depois',
          roteiros: [roteiroAntigo]
        })
      )
      await ctx.exe.devolverIA(sessaoAt(ctx, SLUG_A), [SLUG_A])
      const ia = (...p) => join(raizVps, ...p)
      igual(readFileSync(ia('.IA', 'novo.md'), 'utf8'), 'novo da raiz\n', 'arquivo novo voltou')
      igual(readFileSync(ia('docs', '.IA', 'novo-docs.md'), 'utf8'), 'novo da docs\n')
      igual(
        readFileSync(ia('.IA', 'leve.md'), 'utf8'),
        'leve original\nmexida na instância\n',
        'arquivo alterado voltou'
      )
      igual(
        readFileSync(ia('docs', '.IA', 'local.md'), 'utf8'),
        'local original\n',
        'o que não mudou não se mexe'
      )
      // o conflito: o da VPS fica intacto, a versão da instância vai ao lado e a pendência é anotada
      igual(readFileSync(ia('.IA', 'disputa.md'), 'utf8'), 'linha 1\nda VPS\nlinha 3\n')
      igual(
        readFileSync(`${ia('.IA', 'disputa.md')}.conflito-${SLUG_A}`, 'utf8'),
        'linha 1\nda instancia\nlinha 3\n'
      )
      const nota = readFileSync(NOTA_CONFLITO(ctx.m, SLUG_A), 'utf8')
      assert.ok(nota.includes('projetos/laboratorio/.IA/disputa.md'), nota)
      // a ficha das guardas não volta (nem a alterada, nem a apagada)
      igual(readFileSync(join(env, 'ambientes.json'), 'utf8'), '{"vps":"ambientes-da-raiz"}')
      igual(readFileSync(join(env, 'preview.json'), 'utf8'), '{"vps":"preview-da-raiz"}')
      // o navegador.json: só o roteiro novo voltou; o endereço que a instância acrescentou não, e o que o dono mudou fica
      const nav = JSON.parse(readFileSync(join(env, 'navegador.json'), 'utf8'))
      igual(nav.hosts, ['homolog.exemplo.test'], 'o endereço alterado na instância não volta')
      igual(nav.observacoes, 'do dono, depois', 'o que o dono mudou na VPS fica')
      igual(
        nav.roteiros.map((r) => r.nome),
        ['Antigo', 'Novo']
      )
      assert.ok(
        ctx.logs.some((l) => /projetos\/laboratorio\/\.IA\/environment\/ambientes\.json: mudança ignorada/.test(l)),
        ctx.logs.join('\n')
      )
      assert.ok(ctx.logs.some((l) => /roteiros devolvidos \(1\)/.test(l)), ctx.logs.join('\n'))
      // sem arquivo de conflito onde não houve disputa
      assert.ok(!existsSync(`${ia('.IA', 'leve.md')}.conflito-${SLUG_A}`))
      assert.ok(!existsSync(`${ia('.IA', 'novo.md')}.conflito-${SLUG_A}`))
    } finally {
      await limpar(ctx)
    }
  }
)
await caso(
  '.IA da raiz: o auxiliar da instância anda `.IA` e `docs/.IA` de uma pasta que não é repositório, só arquivo comum (sem link, sem node_modules, sem a pasta do git); numa pasta que É repositório só vale o que o git lista como "outros" e nada muda',
  () => {
    const raiz = mkdtempSync(join(tmpdir(), 'mk-ia-raiz-'))
    try {
      const proj = join(raiz, 'projetos', 'p')
      for (const d of ['.IA/x/fundo', '.IA/node_modules/pacote', 'docs/.IA', 'repo/docs/.IA'])
        mkdirSync(join(proj, d), { recursive: true })
      writeFileSync(join(proj, '.IA', 'a.md'), 'a')
      writeFileSync(join(proj, '.IA', 'x', 'fundo', 'b.md'), 'b')
      writeFileSync(join(proj, '.IA', 'node_modules', 'pacote', 'c.js'), 'c')
      writeFileSync(join(proj, 'docs', '.IA', 'd.md'), 'd')
      writeFileSync(join(proj, 'fora.txt'), 'fora da .IA')
      symlinkSync('a.md', join(proj, '.IA', 'link-de-arquivo'))
      symlinkSync(join(proj, 'docs'), join(proj, '.IA', 'link-de-pasta'))
      writeFileSync(join(proj, '.IA', 'grande.bin'), Buffer.alloc(4 * 1024 * 1024 + 1))
      writeFileSync(join(proj, 'repo', 'docs', '.IA', 'e.md'), 'e')
      execFileSync('git', ['init', '-q'], { cwd: join(proj, 'repo') })
      const roda = (repos) =>
        JSON.parse(
          execFileSync(
            process.execPath,
            [
              '--input-type=module',
              '-e',
              readFileSync(new URL('../executor/auxiliar-instancia.mjs', import.meta.url), 'utf8'),
              '--',
              'ia-retrato',
              Buffer.from(JSON.stringify({ repos, base: raiz })).toString('base64')
            ],
            { encoding: 'utf8' }
          )
        )
      const r = roda(['projetos/p', 'projetos/p/repo'])
      igual(Object.keys(r.repos['projetos/p']).sort(), ['.IA/a.md', '.IA/x/fundo/b.md', 'docs/.IA/d.md'])
      igual(r.grandes, ['projetos/p/.IA/grande.bin'], 'acima de 4 MB não volta, só é dito')
      igual(Object.keys(r.repos['projetos/p/repo']), ['docs/.IA/e.md'], 'o repositório segue pelo git')
    } finally {
      rmSync(raiz, { recursive: true, force: true })
    }
  }
)

// --- CLAUDE.md e AGENTS.md da raiz fora do git voltam da instância como a `.IA` --------------------------------------------------
await caso(
  'CLAUDE.md/AGENTS.md da raiz fora do git: voltam (gravado, mesclado, conflito) no repositório, no ignorado pelo git e na pasta do projeto; o rastreado fica com a branch; sub/CLAUDE.md e CLAUDE.md.bak nunca',
  async () => {
    const ctx = iniciarMulti()
    try {
      const raizVps = join(ctx.m.vpsHome, 'projetos', 'laboratorio')
      const { A, B } = ctx.m.repos
      // A: dois não rastreados; B: CLAUDE.md RASTREADO, AGENTS.md IGNORADO pelo git, e dois nomes parecidos não rastreados
      writeFileSync(join(A.dir, 'CLAUDE.md'), 'claude A\n')
      writeFileSync(join(A.dir, 'AGENTS.md'), 'a1\na2\na3\na4\na5\na6\n')
      writeFileSync(join(B.dir, 'CLAUDE.md'), 'claude B rastreado\n')
      B.git('add', 'CLAUDE.md')
      B.git('commit', '-q', '-m', 'claude')
      writeFileSync(join(B.dir, 'AGENTS.md'), 'agents B ignorado\n')
      appendFileSync(join(B.dir, '.git', 'info', 'exclude'), 'AGENTS.md\n')
      mkdirSync(join(B.dir, 'sub'), { recursive: true })
      writeFileSync(join(B.dir, 'sub', 'CLAUDE.md'), 'sub\n')
      writeFileSync(join(B.dir, 'CLAUDE.md.bak'), 'bak\n')
      // a pasta do projeto (não é repositório)
      writeFileSync(join(raizVps, 'CLAUDE.md'), 'l1\nl2\nl3\n')
      writeFileSync(join(raizVps, 'AGENTS.md'), 'agents do projeto\n')
      await lancarMulti(ctx)
      const s = sessaoAt(ctx, SLUG_A)
      const soRaiz = (rel) =>
        Object.keys(s.ia[rel])
          .filter((c) => !c.includes('.IA'))
          .sort()
      igual(soRaiz('projetos/laboratorio/A'), ['AGENTS.md', 'CLAUDE.md'])
      igual(
        soRaiz('projetos/laboratorio/B'),
        ['AGENTS.md'],
        'o rastreado (CLAUDE.md), sub/CLAUDE.md e CLAUDE.md.bak não entram no retrato; o ignorado pelo git entra'
      )
      igual(soRaiz('projetos/laboratorio'), ['AGENTS.md', 'CLAUDE.md'])
      assert.ok(s.iaBase)
      assert.ok(
        existsSync(
          join(baseDaIA(ctx, SLUG_A), encodeURIComponent('projetos/laboratorio/A'), 'CLAUDE.md')
        ),
        'a base da mescla tem o CLAUDE.md'
      )
      // a instância edita tudo
      const iA = repoInst(ctx, 'A')
      const iB = repoInst(ctx, 'B')
      const iRaiz = join(ctx.d.casa(nomeAt(SLUG_A)), 'projetos', 'laboratorio')
      writeFileSync(join(iA, 'CLAUDE.md'), 'claude A\nmexido na instância\n')
      writeFileSync(join(iA, 'AGENTS.md'), 'a1 inst\na2\na3\na4\na5\na6\n') // a VPS muda o fim: mescla limpa
      writeFileSync(join(iB, 'CLAUDE.md'), 'claude B mexido na instância\n')
      writeFileSync(join(iB, 'AGENTS.md'), 'agents B mexido\n')
      writeFileSync(join(iB, 'sub', 'CLAUDE.md'), 'sub mexido\n')
      writeFileSync(join(iB, 'CLAUDE.md.bak'), 'bak mexido\n')
      writeFileSync(join(iRaiz, 'CLAUDE.md'), 'l1\nda instancia\nl3\n') // a VPS muda a mesma linha: conflito
      writeFileSync(join(iRaiz, 'AGENTS.md'), 'agents do projeto, na instância\n')
      writeFileSync(join(A.dir, 'AGENTS.md'), 'a1\na2\na3\na4\na5\na6 vps\n')
      writeFileSync(join(raizVps, 'CLAUDE.md'), 'l1\nda VPS\nl3\n')
      await ctx.exe.devolverIA(sessaoAt(ctx, SLUG_A), [SLUG_A])
      const le = (...p) => readFileSync(join(...p), 'utf8')
      igual(le(A.dir, 'CLAUDE.md'), 'claude A\nmexido na instância\n', 'gravado')
      igual(le(A.dir, 'AGENTS.md'), 'a1 inst\na2\na3\na4\na5\na6 vps\n', 'mesclado')
      igual(le(B.dir, 'AGENTS.md'), 'agents B mexido\n', 'o ignorado pelo git volta')
      igual(le(B.dir, 'CLAUDE.md'), 'claude B rastreado\n', 'o rastreado volta pela branch, não por aqui')
      igual(le(B.dir, 'sub', 'CLAUDE.md'), 'sub\n')
      igual(le(B.dir, 'CLAUDE.md.bak'), 'bak\n')
      igual(le(raizVps, 'CLAUDE.md'), 'l1\nda VPS\nl3\n', 'conflito: o da VPS fica')
      igual(le(raizVps, `CLAUDE.md.conflito-${SLUG_A}`), 'l1\nda instancia\nl3\n')
      igual(le(raizVps, 'AGENTS.md'), 'agents do projeto, na instância\n', 'a pasta do projeto volta')
      assert.ok(
        readFileSync(NOTA_CONFLITO(ctx.m, SLUG_A), 'utf8').includes('projetos/laboratorio/CLAUDE.md')
      )
      assert.ok(
        !ctx.logs.some((l) => /B\/CLAUDE\.md|sub\/CLAUDE|\.bak/.test(l) && /\.IA /.test(l)),
        'nenhum destes aparece no registro da .IA'
      )
    } finally {
      await limpar(ctx)
    }
  }
)
await caso(
  'CLAUDE.md/AGENTS.md: aplicar-ia e ia-ler só aceitam o nome exato na raiz (sub/CLAUDE.md, CLAUDE.md.bak, ../CLAUDE.md e link são recusados); o retrato não lista link nem arquivo de subpasta',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A], comIA: true })
    const { m, exe } = ctx
    const aplicar = (caminho) =>
      exe.vpsOp(
        'aplicar-ia',
        { slug: SLUG_A, repo: REPO_IA },
        {
          entrada: Buffer.from(
            JSON.stringify({
              itens: [{ caminho, b64: Buffer.from('x\n').toString('base64'), base: null }]
            })
          )
        }
      )
    try {
      for (const c of [
        'sub/CLAUDE.md',
        'CLAUDE.md.bak',
        '../CLAUDE.md',
        'claude.md',
        'CLAUDE.md/x',
        'AGENTS.markdown'
      ])
        await assert.rejects(aplicar(c), c)
      assert.ok(!existsSync(join(m.repo, 'sub')) && !existsSync(join(m.repo, 'CLAUDE.md.bak')))
      igual((await aplicar('CLAUDE.md'))['CLAUDE.md'], 'gravado')
      igual(readFileSync(join(m.repo, 'CLAUDE.md'), 'utf8'), 'x\n')
      // link na VPS: nunca se escreve por ele
      writeFileSync(join(m.raiz, 'alvo.md'), 'alvo\n')
      symlinkSync(join(m.raiz, 'alvo.md'), join(m.repo, 'AGENTS.md'))
      igual((await aplicar('AGENTS.md'))['AGENTS.md'], 'conflito')
      igual(readFileSync(join(m.raiz, 'alvo.md'), 'utf8'), 'alvo\n')
    } finally {
      await limpar(ctx)
    }
    // o auxiliar da instância (retrato e leitura), numa pasta que não é repositório e numa que é
    const raiz = mkdtempSync(join(tmpdir(), 'mk-ia-raiz-'))
    try {
      const proj = join(raiz, 'projetos', 'p')
      mkdirSync(join(proj, 'sub'), { recursive: true })
      mkdirSync(join(proj, 'repo', 'sub'), { recursive: true })
      writeFileSync(join(proj, 'CLAUDE.md'), 'c')
      writeFileSync(join(proj, 'sub', 'AGENTS.md'), 's')
      writeFileSync(join(proj, 'CLAUDE.md.bak'), 'b')
      writeFileSync(join(proj, 'alvo.md'), 'alvo')
      symlinkSync('alvo.md', join(proj, 'AGENTS.md'))
      writeFileSync(join(proj, 'repo', 'CLAUDE.md'), 'r')
      writeFileSync(join(proj, 'repo', 'AGENTS.md'), 'r2')
      writeFileSync(join(proj, 'repo', 'sub', 'CLAUDE.md'), 'rs')
      writeFileSync(join(proj, 'repo', 'CLAUDE.md.bak'), 'rb')
      execFileSync('git', ['init', '-q'], { cwd: join(proj, 'repo') })
      execFileSync('git', ['add', 'AGENTS.md'], { cwd: join(proj, 'repo') }) // rastreado: fora do retrato
      const roda = (op, args) =>
        JSON.parse(
          execFileSync(
            process.execPath,
            [
              '--input-type=module',
              '-e',
              readFileSync(new URL('../executor/auxiliar-instancia.mjs', import.meta.url), 'utf8'),
              '--',
              op,
              Buffer.from(JSON.stringify({ ...args, base: raiz })).toString('base64')
            ],
            { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
          )
        )
      const r = roda('ia-retrato', { repos: ['projetos/p', 'projetos/p/repo'] })
      igual(Object.keys(r.repos['projetos/p']), ['CLAUDE.md'], 'o link e as subpastas ficam de fora')
      igual(
        Object.keys(r.repos['projetos/p/repo']),
        ['CLAUDE.md'],
        'o rastreado (AGENTS.md) fica de fora'
      )
      igual(
        roda('ia-ler', { repo: 'projetos/p', caminhos: ['CLAUDE.md'] })['CLAUDE.md'].b64,
        Buffer.from('c').toString('base64')
      )
      for (const c of ['sub/AGENTS.md', 'CLAUDE.md.bak', 'AGENTS.md'])
        assert.throws(() => roda('ia-ler', { repo: 'projetos/p', caminhos: [c] }), c)
    } finally {
      rmSync(raiz, { recursive: true, force: true })
    }
  }
)

// --- no onboarding, o ambientes.json criado na instância nasce na VPS se lá não existe --------------------------------------------
const AMBIENTES_OK = JSON.stringify({
  homolog: { host: 'h.exemplo.test', pasta: '/srv/app', branchBase: 'homolog' }
})
await caso(
  'onboarding: ambientes.json criado na instância (nos dois níveis e na pasta do projeto) nasce na VPS se não existe; o existente não muda; forma inválida não grava; preview.json nunca',
  async () => {
    const ctx = iniciarMulti()
    try {
      const raizVps = join(ctx.m.vpsHome, 'projetos', 'laboratorio')
      const { A, B } = ctx.m.repos
      // B já tem uma ficha na VPS; A e a raiz não têm
      mkdirSync(join(B.dir, '.IA', 'environment'), { recursive: true })
      writeFileSync(join(B.dir, '.IA', 'environment', 'ambientes.json'), '{"vps":"do dono"}')
      await lancarMulti(ctx)
      const s = sessaoAt(ctx, SLUG_A)
      s.slug = null // a sessão de onboarding não tem slug; o fechamento a ancora na pasta fechada
      const iA = repoInst(ctx, 'A')
      const iB = repoInst(ctx, 'B')
      const iRaiz = join(ctx.d.casa(nomeAt(SLUG_A)), 'projetos', 'laboratorio')
      const poe = (dir, rel, texto) => {
        mkdirSync(join(dir, rel, '..'), { recursive: true })
        writeFileSync(join(dir, rel), texto)
      }
      poe(iA, '.IA/environment/ambientes.json', AMBIENTES_OK) // criado e válido
      poe(iA, 'docs/.IA/environment/preview.json', '{"criada":true}') // preview nunca
      poe(iB, '.IA/environment/ambientes.json', '{"adulterada":true}') // existe na VPS: não muda
      poe(iB, 'docs/.IA/environment/ambientes.json', '{"homolog":{"host":"h","pasta":""}}') // forma inválida
      poe(iRaiz, 'docs/.IA/environment/ambientes.json', AMBIENTES_OK) // pasta do projeto, 2º nível
      poe(iRaiz, '.IA/environment/ambientes.json', AMBIENTES_OK) // a VPS ganha um igual no meio-tempo: não se sobrescreve
      mkdirSync(join(raizVps, '.IA', 'environment'), { recursive: true })
      writeFileSync(join(raizVps, '.IA', 'environment', 'ambientes.json'), '{"vps":"surgiu"}')
      await ctx.exe.devolverIA(s, [SLUG_A])
      const le = (...p) => readFileSync(join(...p), 'utf8')
      igual(le(A.dir, '.IA', 'environment', 'ambientes.json'), AMBIENTES_OK)
      igual(le(B.dir, '.IA', 'environment', 'ambientes.json'), '{"vps":"do dono"}')
      assert.ok(
        !existsSync(join(B.dir, 'docs', '.IA', 'environment', 'ambientes.json')),
        'forma inválida não grava'
      )
      assert.ok(
        !existsSync(join(A.dir, 'docs', '.IA', 'environment', 'preview.json')),
        'preview.json nunca'
      )
      igual(le(raizVps, 'docs', '.IA', 'environment', 'ambientes.json'), AMBIENTES_OK)
      const acha = (re) => ctx.logs.filter((l) => re.test(l))
      assert.equal(acha(/ambientes\.json: criado na VPS/).length, 2, ctx.logs.filter((l) => /\.IA /.test(l)).join('\n'))
      assert.equal(
        acha(/B\/docs\/\.IA\/environment\/ambientes\.json: não criado na VPS.*pasta/).length,
        1,
        ctx.logs.filter((l) => /\.IA /.test(l)).join('\n')
      )
      assert.equal(
        acha(/B\/\.IA\/environment\/ambientes\.json: mudança ignorada/).length,
        1,
        'existia no nascimento: o executor nem manda'
      )
      assert.equal(
        acha(/laboratorio\/\.IA\/environment\/ambientes\.json: ignorado/).length,
        1,
        'surgiu na VPS no meio-tempo: a VPS não sobrescreve'
      )
      igual(le(raizVps, '.IA', 'environment', 'ambientes.json'), '{"vps":"surgiu"}')
      assert.equal(acha(/preview\.json: mudança ignorada/).length, 1)
      for (const l of ctx.logs) assert.ok(!/adulterada/.test(l), 'sem conteúdo no registro')
    } finally {
      await limpar(ctx)
    }
  }
)
await caso(
  'onboarding: sessão COM slug não cria o ambientes.json (a regra do onboarding não vale)',
  async () => {
    const ctx = iniciarMulti()
    try {
      await lancarMulti(ctx)
      const iA = repoInst(ctx, 'A')
      mkdirSync(join(iA, '.IA', 'environment'), { recursive: true })
      writeFileSync(join(iA, '.IA', 'environment', 'ambientes.json'), AMBIENTES_OK)
      await ctx.exe.devolverIA(sessaoAt(ctx, SLUG_A), [SLUG_A])
      assert.ok(!existsSync(join(ctx.m.repos.A.dir, '.IA', 'environment', 'ambientes.json')))
      assert.ok(
        ctx.logs.some((l) => /A\/\.IA\/environment\/ambientes\.json: mudança ignorada/.test(l)),
        ctx.logs.join('\n')
      )
    } finally {
      await limpar(ctx)
    }
  }
)
await caso(
  'onboarding: aplicar-ia direto (criarSeAusente): cria só o ambientes.json ausente e válido, de forma exclusiva; formas inválidas, existente (inclusive link), preview.json e pedido sem a marca não gravam',
  async () => {
    const ctx = iniciarAt({ slugs: [SLUG_A], comIA: true })
    const { m, exe } = ctx
    const aplicar = (caminho, texto, extra = { criarSeAusente: true }) =>
      exe
        .vpsOp(
          'aplicar-ia',
          { slug: SLUG_A, repo: REPO_IA },
          {
            entrada: Buffer.from(
              JSON.stringify({
                itens: [
                  { caminho, b64: Buffer.from(texto).toString('base64'), base: null, ...extra }
                ]
              })
            )
          }
        )
        .then((r) => r[caminho])
    const alvo = join(m.repo, '.IA', 'environment', 'ambientes.json')
    try {
      const E = '.IA/environment/ambientes.json'
      igual(await aplicar(E, AMBIENTES_OK, {}), 'ignorado', 'sem a marca nada nasce')
      for (const [ruim, texto] of [
        ['não JSON', 'nada'],
        ['array', '[]'],
        ['vazio', '{}'],
        ['valor não objeto', '{"a":"x"}'],
        ['sem host', '{"a":{"pasta":"/p","branchBase":"b"}}'],
        ['pasta vazia', '{"a":{"host":"h","pasta":" ","branchBase":"b"}}'],
        ['branchBase número', '{"a":{"host":"h","pasta":"/p","branchBase":1}}'],
        [
          'uma entrada boa e outra ruim',
          '{"a":{"host":"h","pasta":"/p","branchBase":"b"},"b":{"host":"h"}}'
        ]
      ]) {
        const r = await aplicar(E, texto)
        assert.ok(String(r).startsWith('recusado: '), `${ruim}: ${r}`)
      }
      assert.ok(!existsSync(alvo), 'nada foi gravado')
      igual(await aplicar('.IA/environment/preview.json', AMBIENTES_OK), 'ignorado')
      assert.ok(!existsSync(join(m.repo, '.IA', 'environment', 'preview.json')))
      igual(await aplicar(E, AMBIENTES_OK), 'criado')
      igual(readFileSync(alvo, 'utf8'), AMBIENTES_OK)
      // agora existe: não se altera
      igual(
        await aplicar(E, JSON.stringify({ b: { host: 'x', pasta: '/y', branchBase: 'z' } })),
        'ignorado'
      )
      igual(readFileSync(alvo, 'utf8'), AMBIENTES_OK)
      assert.ok(
        readdirSync(join(m.repo, '.IA', 'environment')).every((n) => !n.includes('.novo-')),
        'sem temporário'
      )
      // um link (mesmo solto) conta como existente
      rmSync(alvo)
      symlinkSync(join(m.raiz, 'nao-existe.json'), alvo)
      igual(await aplicar(E, AMBIENTES_OK), 'ignorado')
      assert.ok(!existsSync(join(m.raiz, 'nao-existe.json')))
    } finally {
      await limpar(ctx)
    }
  }
)

// --- o pedido diz onde está o repositório: `repositoriosDoExecutor` e a dedução pela pasta do pedido -------------------------------
await caso(
  'repositórios da atividade: a pasta do pedido dentro de projetos/<apelido>/ vira o repositório (resolverRepositorios); a configuração e a lista vencem a dedução; pasta perigosa dá erro',
  () => {
    const casas = ['/h']
    const rels = (r) => r.repositorios.map((x) => [x.rel, x.nome, x.base])
    const R = (extra) => resolverRepositorios({ apelido: 'lab', cfgP: {}, casas, ...extra })
    const d = resolverRepositorios({
      apelido: 'lab',
      cfgP: { branchBase: 'dev' },
      casas,
      pastaDoPedido: '/h/projetos/lab/Repo'
    })
    igual(rels(d), [['projetos/lab/Repo', 'Repo', 'dev']])
    igual(d.deduzido, true)
    igual(
      rels(R({ pastaDoPedido: '/h/projetos/lab/a/b/' })),
      [['projetos/lab/a/b', 'b', null]],
      'mais de um nível e barra no fim'
    )
    // como hoje: sem pasta, pasta igual ao projeto, fora da casa, fora do projeto
    for (const p of [
      null,
      undefined,
      '/h/projetos/lab',
      '/h/projetos/lab/',
      '/x/projetos/lab/Repo',
      '/h/projetos/outro/Repo',
      '/h/etc'
    ]) {
      igual(rels(R({ pastaDoPedido: p })), [['projetos/lab', 'lab', null]], String(p))
      assert.ok(!R({ pastaDoPedido: p }).deduzido)
    }
    // a configuração vence a dedução
    const c = resolverRepositorios({
      apelido: 'lab',
      cfgP: { repositorios: ['projetos/lab/Cfg'] },
      casas,
      pastaDoPedido: '/h/projetos/lab/Repo'
    })
    igual(rels(c), [['projetos/lab/Cfg', 'Cfg', null]])
    assert.ok(!c.deduzido)
    // a lista do pedido vence a dedução
    igual(
      rels(R({ lista: [{ pasta: '/h/projetos/lab/L' }], pastaDoPedido: '/h/projetos/lab/Repo' })),
      [['projetos/lab/L', 'L', null]]
    )
    // pasta perigosa dentro do projeto: erro, como na lista
    for (const p of ['/h/projetos/lab/../x', '/h/projetos/lab/.git', '/h/projetos/lab/a b'])
      assert.match(R({ pastaDoPedido: p }).erro ?? '', /dentro de projetos\/lab/, p)
  }
)
await caso(
  'repositórios da atividade pelo pedido.json: repositoriosDoExecutor, projeto.repositorios com prioridade, e a pasta do projeto deduzida (com o registro)',
  async () => {
    const ctx = iniciarMulti({ lista: false })
    try {
      const { m, exe } = ctx
      const pedidoArq = join(m.S, `${chaveAt(SLUG_A)}.pedido.json`)
      const base = JSON.parse(readFileSync(pedidoArq, 'utf8'))
      const lab = join(m.vpsHome, 'projetos', 'laboratorio')
      const resolver = async (mudar, cfgP = {}) => {
        const p = structuredClone(base)
        mudar(p)
        writeFileSync(pedidoArq, JSON.stringify(p))
        const r = await exe.resolverDaAtividade(
          { chaveVps: chaveAt(SLUG_A) },
          'laboratorio',
          cfgP,
          nomeAt(SLUG_A)
        )
        return r.repositorios.map((x) => [x.rel, x.base, x.somenteLeitura])
      }
      igual(
        await resolver((p) => {
          p.repositoriosDoExecutor = [
            { nome: 'R', pasta: join(lab, 'R'), branchBase: 'dev', somenteLeitura: true }
          ]
        }),
        [['projetos/laboratorio/R', 'dev', true]]
      )
      igual(
        await resolver((p) => {
          p.repositoriosDoExecutor = [{ pasta: join(lab, 'R') }]
          p.projeto.repositorios = [{ pasta: join(lab, 'P') }]
        }),
        [['projetos/laboratorio/P', null, false]],
        'projeto.repositorios vem antes'
      )
      igual(
        await resolver((p) => {
          p.repositoriosDoExecutor = [{ pasta: join(lab, 'R') }]
          p.projeto.repositorios = []
        }),
        [['projetos/laboratorio/R', null, false]],
        'lista vazia em projeto.repositorios: vale a do executor'
      )
      await assert.rejects(
        resolver((p) => {
          p.repositoriosDoExecutor = [{ pasta: '/fora/projetos/laboratorio/R' }]
        }),
        /casa da VPS/,
        'a mesma validação da lista'
      )
      const n0 = ctx.logs.length
      igual(
        await resolver((p) => {
          p.projeto.pasta = join(lab, 'Repo')
        }),
        [['projetos/laboratorio/Repo', null, false]]
      )
      assert.ok(
        ctx.logs.slice(n0).some((l) => /deduzido pela pasta do pedido/.test(l)),
        ctx.logs.join('\n')
      )
      igual(
        await resolver(
          (p) => {
            p.projeto.pasta = join(lab, 'Repo')
          },
          { repositorios: ['projetos/laboratorio/Cfg'] }
        ),
        [['projetos/laboratorio/Cfg', null, false]],
        'a configuração vence'
      )
      igual(
        await resolver((p) => {
          p.projeto.pasta = lab
        }),
        [['projetos/laboratorio', null, false]],
        'pasta igual ao projeto: como hoje'
      )
      igual(await resolver(() => {}), [['projetos/laboratorio', null, false]], 'sem pasta: como hoje')
    } finally {
      await limpar(ctx)
    }
  }
)

// --- 3. O contrato do plano: o que a instância grava e o que o executor lê ----------------------------------------------------
await caso(
  'B4 junção núcleo: `opcoes` entra no plano que o dono aprovou (cartão sem `opcoes` não vale; opção diferente do cartão é recusada); campo opcional ausente e `undefined`, e a ordem das chaves, dão o mesmo plano',
  () => {
    const mesmo = (a, b) =>
      igual(
        planoCanonico({ passos: [], conferir: [], digests: [], ...a }),
        planoCanonico({ passos: [], conferir: [], digests: [], ...b })
      )
    mesmo({ opcoes: { b: 1, a: 'x' } }, { opcoes: { a: 'x', b: 1 } })
    igual(
      planoCanonico({
        passos: [{ tipo: 'comando', comando: 'x', lixo: 1 }],
        conferir: [{ url: 'u', esperado_texto: undefined, esperado_status: 200 }],
        digests: [],
        opcoes: { reloadDepoisDosPassos: true }
      }),
      planoCanonico({
        passos: [{ comando: 'x', tipo: 'comando' }],
        conferir: [{ esperado_status: 200, url: 'u' }],
        digests: [],
        opcoes: { reloadDepoisDosPassos: true }
      })
    )
    assert.notEqual(
      planoCanonico({ passos: [], conferir: [], digests: [], opcoes: { reloadDepoisDosPassos: true } }),
      planoCanonico({ passos: [], conferir: [], digests: [], opcoes: { reloadDepoisDosPassos: false } })
    )
    igual(planoCanonico({ passos: [], conferir: [], digests: [] }), null, 'sem opcoes não há plano')
    // o cartão: sem `opcoes` não é cartão de plano; com opções, o pedido tem de repeti-las
    const plano = planoDe({ opcoes: { reloadDepoisDosPassos: false } })
    const texto = textoDoCartaoDoPlano(plano)
    const id = '1766000000001'
    const semOpcoes = { ...acaoDoPlano(plano) }
    delete semOpcoes.opcoes
    igual(cartaoDeEscrita({ id, tipo: 'pergunta', texto, acao: semOpcoes }), null)
    igual(
      cartaoDeEscrita({ id, tipo: 'pergunta', texto, acao: { ...acaoDoPlano(plano), opcoes: [] } }),
      null
    )
    igual(
      cartaoDeEscrita({
        id,
        tipo: 'pergunta',
        texto,
        acao: { ...acaoDoPlano(plano), opcoes: { reloadDepoisDosPassos: { x: 1 } } }
      }),
      null
    )
    const registro = {}
    notarCartaoDeEscrita(registro, {
      id: 'c:pergunta.json',
      de: 'inst',
      objeto: { id, tipo: 'pergunta', texto, acao: acaoDoPlano(plano) },
      agoraMs: 1000
    })
    notarCartaoDeEscrita(registro, {
      id: 'c:resposta.json',
      de: 'vps',
      objeto: { id, texto: 'Executar o plano — ok' },
      agoraMs: 1000
    })
    const pedido = (opcoes) => ({
      funcao: 'plano',
      ambiente: 'homolog',
      pasta: 'projetos/laboratorio/A',
      plano: {
        passos: plano.passos,
        conferir: plano.conferir,
        digests: plano.digests,
        opcoes,
        autorizacao: 'cartao'
      }
    })
    const decide = (opcoes) =>
      decidirEscrita({ registro, cartao: id, pedido: pedido(opcoes), agoraMs: 2000 })
    igual(decide(plano.opcoes).ok, true)
    for (const outra of [
      { ...plano.opcoes, reloadDepoisDosPassos: true },
      {},
      { ...plano.opcoes, acrescentada: true }
    ]) {
      const r = decide(outra)
      igual(r.ok, false, JSON.stringify(outra))
      assert.match(r.motivo, /não é o que o cartão mostrou/)
    }
  }
)

await caso(
  'B4 junção núcleo: o resultado do plano chega à ponte com TODO campo que ela lê (passos e conferências com tipo, estado, ok, saída, truncado e duração; reload; limpeza com a lista de pastas apagadas; vpn; recusado), com os tipos reais; o veredito no fim da saída da conferência não é cortado; segredo é mascarado e o que ela não usa continua barrado',
  () => {
    const item = (n, extra = {}) => ({
      n,
      tipo: 'comando',
      rotulo: `\`passo ${n}\``,
      estado: 'rodou',
      ok: true,
      saida: `saída ${n}`,
      truncado: false,
      duracaoMs: 120 + n,
      ...extra
    })
    const longa = `${'linha de saída da conferência\n'.repeat(60)}(texto "6.6.0.1": NÃO encontrado)`
    assert.ok(longa.length > 1500)
    const bruto = {
      ok: false,
      saida: 'recusado: nada',
      truncado: false,
      duracaoMs: 4321,
      vpn: 'a VPN do projeto não subiu',
      recusado: true,
      passos: [item(1), item(2, { tipo: 'enviar', estado: 'falhou', ok: false, truncado: true })],
      conferencias: [item(1, { tipo: 'url', saida: longa, ok: false, estado: 'falhou' })],
      reload: { ok: true, comando: 'systemctl reload php-fpm', saida: 'processos agora\nok' },
      limpeza: { ok: true, apagados: ['/srv/app/6.6.0.pub', '/srv/app/6.6.1.pub'], saida: '' },
      lixoDoFilho: 'não passa'
    }
    const r = resultadoDeAmbienteValido(bruto)
    assert.ok(r)
    igual(r.vpn, 'a VPN do projeto não subiu')
    igual(r.recusado, true)
    igual(r.duracaoMs, 4321)
    igual(
      r.passos.map((p) => [p.tipo, p.estado, p.ok, p.saida, p.truncado, p.duracaoMs]),
      [
        ['comando', 'rodou', true, 'saída 1', false, 121],
        ['enviar', 'falhou', false, 'saída 2', true, 122]
      ]
    )
    igual(r.conferencias[0].tipo, 'url')
    igual(r.conferencias[0].ok, false)
    assert.ok(
      r.conferencias[0].saida.endsWith('(texto "6.6.0.1": NÃO encontrado)'),
      'o veredito (no FIM da saída) chega à ponte'
    )
    igual(r.reload, { ok: true, comando: 'systemctl reload php-fpm', saida: 'processos agora\nok' })
    igual(r.limpeza.apagados, ['/srv/app/6.6.0.pub', '/srv/app/6.6.1.pub'])
    igual([r.limpeza.ok, r.limpeza.saida], [true, ''])
    assert.ok(!('lixoDoFilho' in r))
    // o que a ponte NÃO usa continua barrado: o `n` e o `rotulo` (ela os refaz do plano que o dono leu) e tipos errados
    for (const p of r.passos) assert.ok(!('n' in p) && !('rotulo' in p))
    const torto = resultadoDeAmbienteValido({
      ok: true,
      saida: '',
      passos: [item(1, { duracaoMs: 'x', truncado: 'sim' })],
      limpeza: { ok: true, apagados: [1, 2], saida: '' },
      vpn: 7,
      recusado: 'sim'
    })
    assert.ok(!('duracaoMs' in torto.passos[0]) && !('truncado' in torto.passos[0]))
    assert.ok(!('apagados' in torto.limpeza) && !('vpn' in torto) && !('recusado' in torto))
    // credencial na saída de um passo, de uma conferência e na lista de pastas apagadas é mascarada
    const segredo = 'postgres://usuario:SENHA-SECRETA-123@servidor/banco'
    const m = resultadoDeAmbienteValido({
      ok: true,
      saida: '',
      passos: [item(1, { saida: `conectou em ${segredo}` })],
      conferencias: [item(1, { saida: segredo })],
      limpeza: { ok: true, apagados: [segredo], saida: '' }
    })
    assert.ok(!JSON.stringify(m).includes('SENHA-SECRETA-123'), JSON.stringify(m))
  }
)

// --- 4. A dispensa do cartão: a regra da VPS é a de produção, nem mais nem menos ---------------------------------------------
/**
 * A regra de PRODUÇÃO, copiada sem mudar de `origemDaAutorizacaoDaPublicacao` (src/main/ambienteDaAtividade.ts:452-456 em 033f792, antes do lote B4), que
 * `publicarNoAmbienteComOk` (arquiteta.ts:11697, a publicação do plano) e `publicarHomologacaoDepoisDoMerge` (arquiteta.ts:11799, que chama o mesmo com
 * `aposOMerge: true`) usam. A atividade em instância tem de dispensar o cartão nos MESMOS casos de ficha.
 */
const ESTADOS_ANTES_DO_OK_DO_PLANO_DE_PRODUCAO = ['recebida', 'spec', 'plano', 'aguardando-ok']
function origemDaAutorizacaoDeProducao(args) {
  if (!args.publicaNoOkDoPlano || !args.temAtividade || /prod/i.test(args.ambiente)) return null
  if (args.aposOMerge) return 'merge'
  return ESTADOS_ANTES_DO_OK_DO_PLANO_DE_PRODUCAO.includes(args.estado ?? '') ? null : 'plano'
}

await caso(
  'B4 junção dispensa do cartão: em tabela (ambiente de teste, de produção e com "prod" no nome × `publicaNoOkDoPlano` presente, ausente, falso e que não é booleano × publicação depois do merge declarada ou não × motivo plano e merge), a ficha da VPS dispensa o cartão exatamente quando a regra de produção dispensa',
  async () => {
    const { recusaDeDispensaDoPlano } = await import(
      pathToFileURL(join(PONTE_DO_REPO, 'ambiente-b3b.mjs')).href
    )
    const { lerAmbientes } = await ambientesDaPonte()
    const raiz = mkdtempSync(join(tmpdir(), 'mk-dispensa-'))
    const antes = process.env.MIKOSHI_ACAO_BASE
    delete process.env.MIKOSHI_ACAO_BASE
    let linhas = 0
    try {
      const aposMerge = { passos: [{ tipo: 'comando', comando: 'chmod g+s storage/logs' }], conferir: [] }
      const nomes = ['homolog', 'homologacao', 'producao', 'prod', 'PROD-cliente', 'preprod', 'teste05']
      const marcas = [true, false, undefined, 'sim', 1]
      for (const nome of nomes)
        for (const marca of marcas)
          for (const declara of [true, false]) {
            const dir = join(raiz, `${nome}-${String(marca)}-${declara}`)
            mkdirSync(join(dir, 'docs', '.IA', 'environment'), { recursive: true })
            const ficha = {
              host: 'h',
              pasta: '/srv/app',
              branchBase: 'homolog',
              escrita: true,
              ...(marca === undefined ? {} : { publicaNoOkDoPlano: marca }),
              ...(declara ? { publicacao: { receita: ['envie a pasta', 'troque no ar'], aposMerge } } : {})
            }
            writeFileSync(
              join(dir, 'docs', '.IA', 'environment', 'ambientes.json'),
              JSON.stringify({ [nome]: ficha })
            )
            // o que a produção lê da ficha é o que `lerAmbientes` devolve (`avaliarPlano.publicaNoOkDoPlano`): o da VPS lê pelo mesmo caminho
            const lida = lerAmbientes(dir)[nome]
            assert.ok(lida, `${nome}: a ficha não foi lida`)
            for (const motivo of ['plano', 'merge']) {
              const producao = origemDaAutorizacaoDeProducao({
                publicaNoOkDoPlano: lida.publicaNoOkDoPlano === true,
                ambiente: nome,
                temAtividade: true,
                // um estado da atividade que já passou do ok do plano: o ESTADO é do executor, a ficha é o que se compara aqui
                estado: 'executando',
                aposOMerge: motivo === 'merge'
              })
              const dispensa = recusaDeDispensaDoPlano(dir, nome, motivo) === null
              igual(
                dispensa,
                producao === motivo,
                `${nome} marca=${String(marca)} aposMerge=${declara} motivo=${motivo}: produção=${producao}`
              )
              linhas++
            }
          }
      // e o que não é ficha: ambiente inexistente e motivo inventado recusam
      const qualquer = join(raiz, 'homolog-true-true')
      assert.ok(recusaDeDispensaDoPlano(qualquer, 'nao-existe', 'plano')?.ok === false)
      assert.ok(recusaDeDispensaDoPlano(qualquer, 'homolog', 'outro')?.ok === false)
      assert.ok(linhas >= 140)
      console.log(`   · tabela da dispensa: ${linhas} linhas iguais à produção`)
    } finally {
      if (antes !== undefined) process.env.MIKOSHI_ACAO_BASE = antes
      rmSync(raiz, { recursive: true, force: true })
    }
  }
)

// --- 5. Os dois lados juntos: a ferramenta real, o cliente real, o executor real e a CLI real na VPS de mentira ----------------
const ENV_DO_PLANO = [...ENV_DO_B3B, 'AMBIENTE_ACESSOS_DIR', 'AMBIENTE_PROJETOS_JSON']
const PASSO_CMD_1 = 'chmod g+s storage/logs'
const PASSO_CMD_2 = 'chmod g+s storage/cache'
const ORIGEM_P1 = 'projetos/laboratorio/A/dist1'
const ORIGEM_P2 = 'projetos/laboratorio/A/dist2'
const DESTINO_P1 = '/var/www/prova/plano-um'
const DESTINO_P2 = '/var/www/prova/plano-dois'
const CONFERIR_DO_PLANO = [{ comando: 'cat versao.txt', esperado_texto: 'feito' }]
const OK_DO_PLANO_DA_WEB =
  'Executar o plano — Roda exatamente estes passos, nesta ordem, uma vez, e depois as conferências. pode ir'
const fichaDoPlano = (extra = {}) => ({
  homolog: {
    host: 'h-homolog',
    pasta: '/srv/app',
    branchBase: 'homolog',
    escrita: true,
    leituraExtra: ['/var/www/prova'],
    escritaExtra: ['/var/www/prova'],
    ...extra
  },
  producao: { host: 'h-prod', pasta: '/srv/prod', branchBase: 'master', escrita: true, publicaNoOkDoPlano: true }
})
/** A VPS de mentira (CLI real, ssh de mentira que roda o tar de verdade num sandbox) com a ficha DELA, e a cópia da ficha na instância (que pode divergir). */
function plantarPlanoNaVps(ctx, { fichaDaVps = fichaDoPlano(), fichaDaInstancia = fichaDaVps } = {}) {
  const vps = plantarCliRealDoB3b(ctx)
  const dirVps = pastaIaDe(ctx.m.vpsReal)
  writeFileSync(join(dirVps, 'ambientes.json'), JSON.stringify(fichaDaVps))
  writeFileSync(join(pastaIaDe(casaDoA(ctx)), 'ambientes.json'), JSON.stringify(fichaDaInstancia))
  // o que `ambiente.mjs` lê de fora (a VPN do projeto, as credenciais) aponta para pastas de mentira: nada de `~/acessos` de verdade
  const acessos = join(ctx.m.raiz, 'acessos-de-mentira')
  mkdirSync(acessos, { recursive: true })
  process.env.AMBIENTE_ACESSOS_DIR = acessos
  process.env.AMBIENTE_PROJETOS_JSON = join(acessos, 'projetos.json')
  return {
    ...vps,
    fichaDaVps: (f) => writeFileSync(join(dirVps, 'ambientes.json'), JSON.stringify(f)),
    ssh: () =>
      vps
        .ssh()
        .map((c) => c.remoto)
  }
}
/** As duas pastas de origem na instância, com conteúdo diferente (a primeira tem binário e arquivo oculto). */
function plantarOrigensDoPlanoReal(ctx) {
  const c = casaDoA(ctx)
  for (const [rel, arquivos] of [
    [ORIGEM_P1, { 'index.html': '<h1>um</h1>\n', 'app/main.js': 'console.log(1)\n', '.oculto': 'x\n' }],
    [ORIGEM_P2, { 'api.php': '<?php echo 2;\n', 'bin/x.dat': BINARIO_DA_JUNCAO }]
  ])
    for (const [nome, dados] of Object.entries(arquivos)) {
      mkdirSync(dirname(join(c, rel, nome)), { recursive: true })
      writeFileSync(join(c, rel, nome), dados)
    }
}
/** O passo da Arquiteta (origem relativa à pasta do projeto, como ela escreve): dois `enviar` e dois `comando`, nesta ordem. */
const PASSOS_DO_PLANO_REAL = [
  { tipo: 'comando', comando: PASSO_CMD_1 },
  { tipo: 'enviar', origem: 'dist1', destino: DESTINO_P1 },
  { tipo: 'enviar', origem: 'dist2', destino: DESTINO_P2 },
  { tipo: 'comando', comando: PASSO_CMD_2 }
]

/**
 * A PONTE DA INSTÂNCIA, de verdade, num processo à parte (HOME = a casa da instância): a ferramenta `publicar_no_ambiente` do bundle da ponte, a
 * `perguntar()` real (grava o `.pergunta.json` que o espelho leva à VPS e espera a resposta que o espelho traz de volta) e o cliente real do canal.
 * Modo `captura`: grava o cartão de verdade e responde "Não executar" à ferramenta (para o teste ter o cartão real e montar o pedido que quiser).
 */
const PONTE_DO_PLANO = `
import { pathToFileURL } from 'node:url'
import { readFileSync, writeFileSync } from 'node:fs'
const [, , , , , ponte, arquiteta, configArq, saidaArq] = process.argv
const cfg = JSON.parse(readFileSync(configArq, 'utf8'))
const pa = await import(pathToFileURL(ponte).href)
const { criarFerramentasArquiteta } = await import(pathToFileURL(arquiteta).href)
const cartoes = []
const servidor = criarFerramentasArquiteta({
  // Uma casa PRÓPRIA da ferramenta, sem atividade: a pasta atividades/ da casa da instância tem a pasta mínima que o executor espelha, e a ferramenta a tomaria
  // por uma atividade ativa sem fases. (O cartão, o cliente do canal e a guarda usam o HOME de verdade, que é a casa da instância.)
  home: cfg.homeDaFerramenta,
  base: cfg.homeDaFerramenta,
  projeto: { apelido: 'laboratorio', pasta: cfg.pasta },
  contratoExecutor: '',
  contratoRevisor: '',
  emitir: () => {},
  perguntar: async (p) => {
    if (cfg.modo === 'captura') {
      pa.perguntar(p) // grava o cartão de verdade; a promessa fica pendente e o processo sai no fim
      cartoes.push(readFileSync(cfg.arquivoDaPergunta, 'utf8'))
      return { texto: 'Não executar — captura do teste', perguntaId: String(JSON.parse(cartoes.at(-1)).id) }
    }
    const r = await pa.perguntar(p)
    cartoes.push(r.perguntaId)
    return r
  },
  avisar: () => {}
})
const r = await servidor.instance._registeredTools['publicar_no_ambiente'].handler(cfg.args, {})
writeFileSync(saidaArq, JSON.stringify({ texto: r.content[0].text, erro: r.isError === true, cartoes }))
process.exit(0)
`
let seqDaPonteDoPlano = 0
function ponteDoPlano(ctx, { modo, args }) {
  const casa = casaDoA(ctx)
  const dir = join(ctx.m.raiz, 'ponte-do-plano')
  mkdirSync(dir, { recursive: true })
  const n = ++seqDaPonteDoPlano
  const script = join(dir, `ponte-${n}.mjs`)
  const cfg = join(dir, `cfg-${n}.json`)
  const saida = join(dir, `saida-${n}.json`)
  writeFileSync(script, PONTE_DO_PLANO)
  mkdirSync(join(dir, `home-${n}`), { recursive: true })
  writeFileSync(
    cfg,
    JSON.stringify({
      casa,
      homeDaFerramenta: join(dir, `home-${n}`),
      pasta: join(casa, 'projetos/laboratorio/A'),
      modo,
      args,
      arquivoDaPergunta: acaoArq(ctx, SLUG_A, 'pergunta.json')
    })
  )
  const env = { ...process.env, HOME: casa, MIKOSHI_ACAO_BASE: join(sessoesDa(ctx, SLUG_A), CHAVE) }
  delete env.MIKOSHI_EXECUTOR
  const filho = spawn(
    process.execPath,
    [
      script,
      'modelo',
      'sessao',
      CHAVE,
      join(PONTE_DO_REPO, 'ponte-arquiteta.mjs'),
      join(PONTE_DO_REPO, 'arquiteta.bundle.mjs'),
      cfg,
      saida
    ],
    { env, stdio: ['ignore', 'ignore', 'pipe'] }
  )
  let erro = ''
  filho.stderr.on('data', (d) => (erro += d))
  let saiu = false
  filho.on('close', () => (saiu = true))
  return {
    pronto: () => existsSync(saida),
    saiu: () => saiu,
    erro: () => erro.slice(-1500),
    resultado: () => JSON.parse(readFileSync(saida, 'utf8')),
    matar: () => filho.kill('SIGKILL')
  }
}
const ARGS_DA_FERRAMENTA = (extra = {}) => ({
  ambiente: 'homolog',
  porque: 'Publica os dois pacotes de teste na pasta de prova, trocando os dois diretórios de cache.',
  passos: PASSOS_DO_PLANO_REAL,
  conferir: CONFERIR_DO_PLANO,
  ...extra
})
/** Espera o cartão do plano chegar à VPS e o devolve como a web o lê. */
async function cartaoDoPlanoNaVps(ctx, ponte, exceto = null) {
  let o = null
  await ate(
    ctx,
    () => {
      if (ponte.saiu() && !ponte.pronto()) throw new Error(`a ponte do plano caiu: ${ponte.erro()}`)
      try {
        o = JSON.parse(readFileSync(vpsAt(ctx.m, SLUG_A, 'pergunta.json'), 'utf8'))
        return o.acao?.funcao === 'plano' && o.id !== exceto
      } catch {
        return false
      }
    },
    'o cartão do plano na VPS',
    1500
  )
  return o
}
/** O dono responde pela web (grava na VPS); a ponte REAL, que espera a resposta, a recebe pelo espelho e a consome sozinha. */
async function responderParaAPonteReal(ctx, id, texto) {
  const tmp = join(ctx.m.S, `${chaveAt(SLUG_A)}.resposta.json.tmp`)
  writeFileSync(tmp, JSON.stringify({ id, texto }))
  renameSync(tmp, vpsAt(ctx.m, SLUG_A, 'resposta.json'))
  await ate(ctx, () => !existsSync(vpsAt(ctx.m, SLUG_A, 'resposta.json')), 'a resposta consumida', 1500)
}
const semAcessoAoServidor = (vps) => igual(vps.ssh(), [], 'o servidor (ssh) não foi tocado')
const opsDoPlano = (ctx) => [opsDe(ctx, 'plano-espera'), opsDe(ctx, 'ambiente-plano')]
/** Nada foi copiado nem mandado à VPS desde `desde` (a contagem de antes; sem ela, desde o começo do caso). */
const semPlanoNaVps = (ctx, desde = [0, 0]) =>
  igual(opsDoPlano(ctx), desde, 'nada foi copiado nem mandado à VPS')

await caso(
  'B4 junção plano com cartão, ponta a ponta: a ferramenta real monta o cartão (acao com os passos, as opções e as impressões digitais; texto com cada comando, destino e digest), o dono diz "Executar o plano", o cliente real pede, o executor confere e a CLI real roda dois comandos e dois envios EM ORDEM; as pastas chegam byte a byte e o resultado com os passos volta inteiro à ponte',
  async () => {
    const ctx = iniciarMulti()
    const volta = guardarEnv(ENV_DO_PLANO)
    try {
      await lancarMulti(ctx)
      const vps = plantarPlanoNaVps(ctx)
      plantarOrigensDoPlanoReal(ctx)
      const ponte = ponteDoPlano(ctx, { modo: 'e2e', args: ARGS_DA_FERRAMENTA() })
      const cartao = await cartaoDoPlanoNaVps(ctx, ponte)
      // a `acao` e o texto que o dono leu: o que o executor conferiu contra o pedido
      igual(
        [cartao.acao.funcao, cartao.acao.ambiente, cartao.acao.pasta],
        ['plano', 'homolog', 'projetos/laboratorio/A']
      )
      igual(
        cartao.acao.passos.map((p) => (p.tipo === 'comando' ? p.comando : `${p.origem} -> ${p.destino}`)),
        [PASSO_CMD_1, `${ORIGEM_P1} -> ${DESTINO_P1}`, `${ORIGEM_P2} -> ${DESTINO_P2}`, PASSO_CMD_2]
      )
      igual(cartao.acao.conferir, [{ comando: 'cat versao.txt', esperado_texto: 'feito' }])
      igual(Object.keys(cartao.acao.opcoes), ['reloadDepoisDosPassos'])
      igual(typeof cartao.acao.opcoes.reloadDepoisDosPassos, 'boolean')
      const amb = await ambienteDaPonte()
      igual(cartao.acao.digests, [
        amb.impressaoDigitalLocal(join(casaDoA(ctx), ORIGEM_P1)),
        amb.impressaoDigitalLocal(join(casaDoA(ctx), ORIGEM_P2))
      ])
      for (const trecho of [PASSO_CMD_1, PASSO_CMD_2, DESTINO_P1, DESTINO_P2, ...cartao.acao.digests])
        assert.ok(cartao.texto.includes(trecho), `o texto do cartão não traz ${trecho}`)
      igual(
        cartao.opcoes.map((o) => o.rotulo),
        ['Executar o plano', 'Não executar']
      )
      semPlanoNaVps(ctx)
      semAcessoAoServidor(vps)
      await responderParaAPonteReal(ctx, cartao.id, OK_DO_PLANO_DA_WEB)
      await ate(ctx, () => ponte.pronto(), 'a ponte do plano terminar', 4000)
      const r = ponte.resultado()
      igual(r.erro, false, r.texto)
      // a CLI real, na VPS, em ordem: comando, envio, envio, comando, e a conferência depois
      const log = vps.ssh()
      const onde = (t) => log.findIndex((l) => l.includes(t))
      assert.ok(
        onde(PASSO_CMD_1) >= 0 &&
          onde(PASSO_CMD_1) < onde(`mkdir -- '${DESTINO_P1}'`) &&
          onde(`mkdir -- '${DESTINO_P1}'`) < onde(`mkdir -- '${DESTINO_P2}'`) &&
          onde(`mkdir -- '${DESTINO_P2}'`) < onde(PASSO_CMD_2) &&
          onde(PASSO_CMD_2) < onde('cat versao.txt'),
        log.join('\n')
      )
      // as pastas chegaram byte a byte (só arquivo comum, oculto incluído)
      igual(arquivosComuns(join(vps.sandbox, DESTINO_P1)), arquivosComuns(join(casaDoA(ctx), ORIGEM_P1)))
      igual(arquivosComuns(join(vps.sandbox, DESTINO_P2)), arquivosComuns(join(casaDoA(ctx), ORIGEM_P2)))
      // o resultado que a ferramenta mostra tem cada passo (o que prova que `passos` voltou inteiro do executor à ponte)
      assert.match(r.texto, /Todas as conferências passaram/)
      for (const trecho of [PASSO_CMD_1, PASSO_CMD_2, DESTINO_P1, DESTINO_P2])
        assert.ok(r.texto.includes(trecho), `o resultado não cita ${trecho}`)
      assert.ok(!/NÃO RODOU|FALHOU/.test(r.texto), r.texto)
      // o ok é de uso único e a área de espera sumiu
      igual(registroDeCartoes(ctx)[cartao.id].consumido, true)
      assert.ok(
        !existsSync(esperasDoEnvio(ctx)) || readdirSync(esperasDoEnvio(ctx)).length === 0,
        'a área de espera do plano sumiu'
      )
      igual(restosDoCanal(ctx), [])
    } finally {
      volta()
      await limpar(ctx)
    }
  }
)

/** Um plano na forma da ponte, avaliado e montado pelas funções reais (`avaliarPlano`, `planoParaAVps`): o que `publicar_no_ambiente` entrega ao cliente. */
async function planoReal(ctx, { conferencias = CONFERIR_DO_PLANO.map((c) => ({ comando: c.comando, esperadoTexto: c.esperado_texto })) } = {}) {
  const amb = await ambienteDaPonte()
  const casa = casaDoA(ctx)
  const pasta = join(casa, 'projetos/laboratorio/A')
  const avaliado = amb.avaliarPlano(pasta, 'homolog', PASSOS_DO_PLANO_REAL, conferencias, [], {})
  assert.ok(avaliado.ok, JSON.stringify(avaliado.problemas))
  const plano = amb.planoParaAVps(pasta, 'homolog', avaliado, { casa })
  assert.ok(plano.ok, JSON.stringify(plano))
  return { amb, pasta, avaliado, plano }
}
/** Chama `executarPlanoPelaVps` (o cliente real, com a casa e a variável da instância só no instante da chamada) e roda os ciclos do executor até ele voltar. */
async function planoPelaPonte(ctx, real, opcoes) {
  const antes = { HOME: process.env.HOME, BASE: process.env.MIKOSHI_ACAO_BASE }
  process.env.HOME = casaDoA(ctx)
  process.env.MIKOSHI_ACAO_BASE = join(sessoesDa(ctx, SLUG_A), CHAVE)
  let p
  try {
    p = real.amb.executarPlanoPelaVps(real.pasta, 'homolog', real.avaliado, real.plano, [], opcoes)
  } finally {
    process.env.HOME = antes.HOME
    if (antes.BASE === undefined) delete process.env.MIKOSHI_ACAO_BASE
    else process.env.MIKOSHI_ACAO_BASE = antes.BASE
  }
  let fim = false
  p.finally(() => (fim = true)).catch(() => {})
  await ate(ctx, () => fim, 'o plano voltar à ponte', 4000)
  return p
}

await caso(
  'B4 junção plano com cartão: um arquivo da origem mudado ENTRE o cartão e o ok recusa com "o conteúdo mudou depois do ok do Jean", sem rodar nenhum passo no servidor; as `opcoes` trocadas depois do ok (o reload ligado ou desligado, ausentes, acrescentadas) são recusadas pelo executor sem gastar o ok, e o pedido honesto com o mesmo cartão ainda roda',
  async () => {
    const ctx = iniciarMulti()
    const volta = guardarEnv(ENV_DO_PLANO)
    try {
      await lancarMulti(ctx)
      const vps = plantarPlanoNaVps(ctx)
      plantarOrigensDoPlanoReal(ctx)
      // 1) o conteúdo muda entre o cartão e o ok: a ferramenta real, ponta a ponta
      const ponte = ponteDoPlano(ctx, { modo: 'e2e', args: ARGS_DA_FERRAMENTA() })
      const cartao = await cartaoDoPlanoNaVps(ctx, ponte)
      writeFileSync(join(casaDoA(ctx), ORIGEM_P2, 'api.php'), '<?php echo "TROCADO DEPOIS DO OK";\n')
      await responderParaAPonteReal(ctx, cartao.id, OK_DO_PLANO_DA_WEB)
      await ate(ctx, () => ponte.pronto(), 'a ponte do plano terminar', 4000)
      const r = ponte.resultado()
      assert.match(r.texto, /o conteúdo mudou depois do ok do Jean/)
      assert.ok(r.erro, 'a publicação com o conteúdo trocado é erro')
      // nada rodou no servidor (a CLI recusa antes de tocá-lo) e o plano não conta como publicado
      semAcessoAoServidor(vps)
      igual(restosDoCanal(ctx), [])
      igual(vps.ssh().length, 0)
      assert.ok(!existsSync(join(vps.sandbox, DESTINO_P1)) && !existsSync(join(vps.sandbox, DESTINO_P2)))
      // 2) as opções: a ponte (não confiável) liga o reload DEPOIS do ok. Um cartão novo, real, por captura.
      writeFileSync(join(casaDoA(ctx), ORIGEM_P2, 'api.php'), '<?php echo 2;\n')
      const captura = ponteDoPlano(ctx, { modo: 'captura', args: ARGS_DA_FERRAMENTA() })
      await ate(ctx, () => captura.pronto(), 'a captura do cartão', 4000)
      const c2 = await cartaoDoPlanoNaVps(ctx, captura, cartao.id)
      await responderComoDono(ctx, SLUG_A, c2.id, OK_DO_PLANO_DA_WEB)
      const doCartao = c2.acao
      const antesDasOpcoes = opsDoPlano(ctx)
      const pedido = (opcoes) =>
        pelaPonteLonga(ctx, {
          funcao: 'plano',
          nomeAmbiente: 'homolog',
          texto: JSON.stringify({
            passos: doCartao.passos,
            conferir: doCartao.conferir,
            digests: doCartao.digests,
            opcoes,
            autorizacao: 'cartao'
          }),
          cartao: c2.id
        })
      const reload = doCartao.opcoes.reloadDepoisDosPassos
      for (const [rotulo, opcoes] of [
        ['reload trocado', { reloadDepoisDosPassos: !reload }],
        ['sem opções', {}],
        ['opção a mais', { ...doCartao.opcoes, outra: true }]
      ]) {
        const x = await pedido(opcoes)
        igual(x.ok, false, `${rotulo}: ${JSON.stringify(x).slice(0, 300)}`)
        assert.match(x.saida, /o pedido não é o que o cartão mostrou ao dono/, rotulo)
        semPlanoNaVps(ctx, antesDasOpcoes)
        semAcessoAoServidor(vps)
      }
      igual(registroDeCartoes(ctx)[c2.id].consumido, false, 'a tentativa errada não gastou o ok')
      const bom = await pedido(doCartao.opcoes)
      igual(bom.ok, true, JSON.stringify(bom).slice(0, 500))
      igual(bom.passos.length, 4)
      assert.ok(bom.passos.every((p) => p.estado === 'rodou' && p.ok === true), JSON.stringify(bom.passos))
      igual(registroDeCartoes(ctx)[c2.id].consumido, true)
      assert.ok(vps.ssh().length >= 5, 'agora sim o servidor foi tocado')
    } finally {
      volta()
      await limpar(ctx)
    }
  }
)

await caso(
  'B4 junção plano, resultado até a ponte: o cliente real recebe `passos` e `conferencias` com estado, ok, saída, truncado e duração (do executor, que filtra); o veredito da conferência no fim da saída chega',
  async () => {
    const ctx = iniciarMulti()
    const volta = guardarEnv(ENV_DO_PLANO)
    try {
      await lancarMulti(ctx)
      const vps = plantarPlanoNaVps(ctx, {
        fichaDaVps: fichaDoPlano({ publicaNoOkDoPlano: true })
      })
      plantarOrigensDoPlanoReal(ctx)
      const real = await planoReal(ctx)
      await abrirGatePlano(ctx, 'gp-9001-aaaa')
      await responderGate(ctx, SLUG_A, { id: 'gp-9001-aaaa', texto: 'ok', aprovado: true })
      const r = await planoPelaPonte(ctx, real, { autorizacao: 'plano', reloadDepoisDosPassos: true })
      igual(r.ok, true, JSON.stringify(r).slice(0, 600))
      igual(r.recusado, undefined)
      igual(r.passos.length, 4)
      for (const p of r.passos) {
        igual([p.estado, p.ok, p.truncado], ['rodou', true, false])
        igual(typeof p.duracaoMs, 'number')
        assert.ok(p.duracaoMs >= 0)
      }
      igual(r.passos.map((p) => p.tipo), ['comando', 'enviar', 'enviar', 'comando'])
      assert.ok(r.passos[1].saida.includes('impressão digital'), r.passos[1].saida)
      igual(r.conferencias.length, 1)
      igual([r.conferencias[0].ok, r.conferencias[0].estado], [true, 'rodou'])
      assert.ok(r.conferencias[0].saida.includes('(texto "feito": encontrado)'), r.conferencias[0].saida)
      // (sem pasta `.pub` a limpar a CLI não devolve `limpeza`: a lista `apagados` é provada com tipos reais no caso do filtro, acima)
      assert.ok(!('limpeza' in r) || Array.isArray(r.limpeza.apagados))
      assert.ok(vps.ssh().length >= 5)
    } finally {
      volta()
      await limpar(ctx)
    }
  }
)

await caso(
  'B4 junção plano com autorização "plano": com o gate-plano aprovado visto pelo executor e a ficha DA VPS com `publicaNoOkDoPlano`, roda sem cartão; sem a marca na ficha da VPS (mesmo com ela na da instância) volta `recusado` com a frase do cartão e nada toca o servidor; sem o ok do plano o executor recusa antes de copiar',
  async () => {
    const ctx = iniciarMulti()
    const volta = guardarEnv(ENV_DO_PLANO)
    try {
      await lancarMulti(ctx)
      const vps = plantarPlanoNaVps(ctx, {
        fichaDaVps: fichaDoPlano(),
        fichaDaInstancia: fichaDoPlano({ publicaNoOkDoPlano: true })
      })
      plantarOrigensDoPlanoReal(ctx)
      const real = await planoReal(ctx)
      // sem o ok do plano visto: o executor recusa antes de copiar qualquer coisa
      const sem = await planoPelaPonte(ctx, real, { autorizacao: 'plano' })
      igual([sem.ok, sem.recusado], [false, true])
      assert.match(sem.saida, /não viu o ok do plano/)
      semPlanoNaVps(ctx)
      semAcessoAoServidor(vps)
      await abrirGatePlano(ctx, 'gp-9002-bbbb')
      await responderGate(ctx, SLUG_A, { id: 'gp-9002-bbbb', texto: 'ok', aprovado: true })
      // o ok do plano visto, mas a ficha DA VPS não tem a marca: ela exige o cartão (a da instância diz o contrário, e vale a da VPS)
      const semMarca = await planoPelaPonte(ctx, real, { autorizacao: 'plano' })
      igual([semMarca.ok, semMarca.recusado], [false, true])
      assert.match(semMarca.saida, /^recusado: .*cartão.*a ficha da VPS não dispensa o cartão/)
      igual(semMarca.passos.length, 4, 'todos os passos aparecem "não rodou"')
      assert.ok(semMarca.passos.every((p) => p.estado === 'nao-rodou'))
      semAcessoAoServidor(vps)
      // com a marca na ficha da VPS: roda, pelo ok do plano
      vps.fichaDaVps(fichaDoPlano({ publicaNoOkDoPlano: true }))
      const ok = await planoPelaPonte(ctx, real, { autorizacao: 'plano' })
      igual(ok.ok, true, JSON.stringify(ok).slice(0, 500))
      assert.ok(ok.passos.every((p) => p.ok === true))
      assert.ok(vps.ssh().length >= 5)
    } finally {
      volta()
      await limpar(ctx)
    }
  }
)

await caso(
  'B4 junção plano com autorização "merge": com o merge aprovado, o push na base feito e a ficha DA VPS com `publicaNoOkDoPlano` roda sem cartão; sem o push o executor recusa antes de copiar; sem a marca na ficha da VPS volta `recusado`',
  async () => {
    const ctx = iniciarMulti()
    const volta = guardarEnv(ENV_DO_PLANO)
    try {
      await lancarMulti(ctx)
      const aposMerge = { passos: [{ tipo: 'comando', comando: PASSO_CMD_1 }], conferir: [] }
      const vps = plantarPlanoNaVps(ctx, {
        fichaDaVps: fichaDoPlano({ publicaNoOkDoPlano: true, publicacao: { receita: ['envie', 'troque'], aposMerge } }),
        fichaDaInstancia: fichaDoPlano({ publicaNoOkDoPlano: true, publicacao: { receita: ['envie', 'troque'], aposMerge } })
      })
      plantarOrigensDoPlanoReal(ctx)
      const real = await planoReal(ctx)
      // o merge aprovado, mas nenhum push na base
      await abrirGateDeMerge(ctx, SLUG_A, 'gm-9003-cccc')
      await responderGate(ctx, SLUG_A, { id: 'gm-9003-cccc', texto: 'ok', aprovado: true })
      const semPush = await planoPelaPonte(ctx, real, { autorizacao: 'merge' })
      igual([semPush.ok, semPush.recusado], [false, true])
      assert.match(semPush.saida, /ainda não foi empurrado para a base/)
      semPlanoNaVps(ctx)
      semAcessoAoServidor(vps)
      // o push na base
      await pedir(ctx, 'A', ['fetch', 'origin'])
      const sha = commitSolto(ctx, 'A', 'merge-do-plano.txt')
      const push = await pedir(ctx, 'A', ['push', '--no-verify', 'origin', `${sha}:refs/heads/6.6.1`])
      igual(push.ok, true, push.saida)
      const roda = await planoPelaPonte(ctx, real, { autorizacao: 'merge' })
      igual(roda.ok, true, JSON.stringify(roda).slice(0, 500))
      assert.ok(roda.passos.every((p) => p.ok === true))
      assert.ok(vps.ssh().length >= 5)
      // a ficha DA VPS perde a marca (a da instância ainda a tem): recusado, e nada novo no servidor
      const antes = vps.ssh().length
      vps.fichaDaVps(fichaDoPlano({ publicacao: { receita: ['envie', 'troque'], aposMerge } }))
      const semMarca = await planoPelaPonte(ctx, real, { autorizacao: 'merge' })
      igual([semMarca.ok, semMarca.recusado], [false, true])
      assert.match(semMarca.saida, /^recusado: .*cartão.*a ficha da VPS não dispensa o cartão/)
      igual(vps.ssh().length, antes)
    } finally {
      volta()
      await limpar(ctx)
    }
  }
)

await caso(
  'B4 junção cartões: o ok de um cartão de envio ou de escrita não autoriza um plano e o de um plano não autoriza envio nem escrita (cliente real, cartão do plano gravado pela ferramenta real, o de envio pela perguntar() real); nenhuma tentativa errada gasta o ok, e o plano com o cartão certo ainda roda',
  async () => {
    const ctx = iniciarMulti()
    const volta = guardarEnv(ENV_DO_PLANO)
    try {
      await lancarMulti(ctx)
      const vps = plantarPlanoNaVps(ctx)
      plantarOrigensDoPlanoReal(ctx)
      const casa = casaDoA(ctx)
      // o cartão do PLANO (real, por captura) aprovado com o botão do plano
      const captura = ponteDoPlano(ctx, { modo: 'captura', args: ARGS_DA_FERRAMENTA() })
      await ate(ctx, () => captura.pronto(), 'a captura do cartão', 4000)
      const cPlano = await cartaoDoPlanoNaVps(ctx, captura)
      await responderComoDono(ctx, SLUG_A, cPlano.id, OK_DO_PLANO_DA_WEB)
      // o cartão de ENVIO (real, pela perguntar()) aprovado com o botão "Executar"
      const [arqEnvio] = cartoesDeEnvioEDados(
        [{ funcao: 'envio', ambiente: 'homolog', origem: ORIGEM_P1, destino: '/var/www/prova/so-envio' }],
        { casa }
      )
      const idEnvio = await levarCartaoDaPonte(ctx, arqEnvio)
      await responderComoDono(ctx, SLUG_A, idEnvio, OK_DA_WEB)
      // o cartão de ESCRITA aprovado com o botão "Executar"
      const idEscrita = await abrirCartaoDeEscrita(ctx, SLUG_A, {
        ambiente: 'homolog',
        comando: PASSO_CMD_1
      })
      await responderComoDono(ctx, SLUG_A, idEscrita, OK_DA_WEB)
      const a = cPlano.acao
      const textoDoPlano = () =>
        JSON.stringify({
          passos: a.passos,
          conferir: a.conferir,
          digests: a.digests,
          opcoes: a.opcoes,
          autorizacao: 'cartao'
        })
      const pedidoDePlano = (cartao) =>
        pelaPonteLonga(ctx, {
          funcao: 'plano',
          nomeAmbiente: 'homolog',
          texto: textoDoPlano(),
          cartao
        })
      for (const [rotulo, id] of [
        ['envio', idEnvio],
        ['escrita', idEscrita]
      ]) {
        const x = await pedidoDePlano(id)
        igual(x.ok, false, rotulo)
        assert.match(x.saida, /esse cartão é de outra função/, `plano com cartão de ${rotulo}`)
      }
      const comCartaoDoPlano = [
        ['envio', { funcao: 'envio', texto: textoDoEnvio(ORIGEM_P1, '/var/www/prova/so-envio') }],
        ['escrita', { funcao: 'escrita', texto: PASSO_CMD_1 }]
      ]
      for (const [rotulo, corpo] of comCartaoDoPlano) {
        const x = await pelaPonteLonga(ctx, { nomeAmbiente: 'homolog', cartao: cPlano.id, ...corpo })
        igual(x.ok, false, rotulo)
        assert.match(x.saida, /esse cartão é de outra função/, `${rotulo} com o cartão do plano`)
      }
      semPlanoNaVps(ctx)
      semAcessoAoServidor(vps)
      for (const id of [cPlano.id, idEnvio, idEscrita])
        igual(registroDeCartoes(ctx)[id].consumido, false, `o ok de ${id} não foi gasto à toa`)
      const bom = await pedidoDePlano(cPlano.id)
      igual(bom.ok, true, JSON.stringify(bom).slice(0, 500))
      assert.ok(bom.passos.every((p) => p.ok === true))
      igual(registroDeCartoes(ctx)[cPlano.id].consumido, true)
      igual(registroDeCartoes(ctx)[idEnvio].consumido, false)
    } finally {
      volta()
      await limpar(ctx)
    }
  }
)

await caso(
  'B4 junção tempos: os 30 min do plano valem na ponte (1 800 000 ms + 60 s de folga), no validador do executor, no teto da VPS e na conta do que a cópia das pastas já gastou; um pedido de 99 h é preso em 30 min',
  () => {
    igual(TIMEOUT_DO_PLANO_MS, 1_800_000)
    igual(ACAO.TIMEOUT_PLANO_MAX_MS, TIMEOUT_DO_PLANO_MS)
    igual(limitarTimeout(99 * 3_600_000, ACAO.TIMEOUT_PLANO_MAX_MS), TIMEOUT_DO_PLANO_MS)
    assert.ok(FOLGA_DO_EXECUTOR_MS >= 60_000)
    const aux = readFileSync(new URL('../executor/auxiliar-vps.mjs', import.meta.url), 'utf8')
    assert.match(aux, /tetoMaximo: 30 \* 60_000/)
    const exe = readFileSync(new URL('../executor/executor.mjs', import.meta.url), 'utf8')
    assert.match(exe, /const restanteMs = Math\.max\(ACAO\.TIMEOUT_MIN_MS, v\.timeoutMs - \(Date\.now\(\) - ini\)\)/)
    assert.ok(!/timeoutMs: v\.timeoutMs \+ 30_000/.test(exe.slice(exe.indexOf('async atenderPlano'), exe.indexOf('async motivoDaAutorizacao'))))
  }
)

console.log(`\n${total - falhas.length}/${total} casos ok`)
if (falhas.length) {
  console.log(`falharam: ${falhas.join(' | ')}`)
  process.exit(1)
}
process.exit(0)
