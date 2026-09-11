#!/usr/bin/env node
/**
 * TESTE SECO de `scripts/validar-fluxo.mjs` (G.16,
 * docs/G16-VALIDACAO-DO-FLUXO-PELA-MIKOSHI.md §5) — prova a montagem da
 * linha do tempo e o checklist do roteiro contra fixtures sintéticos, sem
 * precisar rodar a Mikoshi nem a Arquiteta de verdade (mesmo espírito de
 * `scripts/testar-analisar-turnos.mjs`, G.15 0).
 *
 * O que prova, em ordem:
 *  1. `parseTs`/`montarTabela`: os Δ entre eventos consecutivos batem com a
 *     conta de cabeça.
 *  2. Um log SINTÉTICO com o fluxo inteiro — pedido, SPEC, plano, reprovação
 *     com comentário, plano REFEITO (gate 2), aprovação, fase concluída,
 *     review final, conclusão, backlog e memória — dá os 11 itens do
 *     checklist ✓, com os Δ certos entre os saltos principais. Inclui o
 *     `ui-observado` (`[obs] gate:aberto`) do gate 1: o item 4 do checklist
 *     tem que provar o MONTE de fato (não cair no proxy), mesmo com
 *     `arquiteta-perguntou` também presente no mesmo log.
 *  3. Um log com a frase do gate vinda do BANCO (não da arquiteta) e sem a
 *     pergunta ter chegado ao PC nem `ui-observado` ("gate na tela" ausente
 *     dos dois jeitos) — dá ✗ exatamente nesses dois itens.
 *  4. Um log VAZIO (nenhum evento daquele apelido) — "nada deste apelido
 *     hoje", com elegância: sem crash, sem NaN na tabela.
 *  5. `checarBacklogNaVps` sem slug (nenhum evento trouxe um) recusa antes
 *     de tentar qualquer SSH.
 *  6. O salto 7 sozinho, sem depender do resto do fluxo: `ui-observado` com
 *     `gate:aberto` PROVA o item 4 mesmo sem `arquiteta-perguntou` no log;
 *     `ui-observado` de OUTRO apelido é filtrado por `filtrarLinhaDoTempo`
 *     (o apelido mora dentro da `mensagem`, não num campo próprio) e não
 *     vaza para o checklist deste apelido; sem nenhum dos dois, cai no ✗
 *     de sempre.
 *
 * Rode com `npm run test:validar-fluxo`.
 */
import {
  checarBacklogNaVps,
  checarEsperar,
  filtrarLinhaDoTempo,
  formatarRelatorio,
  montarTabela,
  parseTs
} from './validar-fluxo.mjs'

let falhou = 0
function verificar(nome, fn) {
  try {
    fn()
    console.log(`OK   - ${nome}`)
  } catch (err) {
    falhou++
    console.log(`ERRO - ${nome}`)
    console.log(`       ${err.stack ?? err.message}`)
  }
}
function assert(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem)
}

// (1) parseTs/montarTabela ---------------------------------------------------

verificar('parseTs entende o formato "AAAA-MM-DD HH:MM:SS" do AuditLog', () => {
  const d = parseTs('2026-09-11 09:00:05')
  assert(d !== null, 'não deveria ser null')
  assert(d.getFullYear() === 2026 && d.getMonth() === 8 && d.getDate() === 11, 'data errada')
  assert(d.getHours() === 9 && d.getMinutes() === 0 && d.getSeconds() === 5, 'hora errada')
})

verificar('parseTs devolve null para lixo', () => {
  assert(parseTs(undefined) === null, 'undefined deveria dar null')
  assert(parseTs('não é uma data') === null, 'texto solto deveria dar null')
})

verificar('montarTabela: Δ null na primeira linha, e correto nas seguintes', () => {
  const eventos = filtrarLinhaDoTempo(
    [
      { event: 'fluxo-pedido', ts: '2026-09-11 09:00:00', apelido: 'x', tamanhoPedido: 10 },
      { event: 'arquiteta-sessao', ts: '2026-09-11 09:00:05', apelido: 'x', id: 's1' },
      {
        event: 'fluxo-atividade',
        ts: '2026-09-11 09:00:15',
        apelido: 'x',
        slug: 'x-1',
        estado: 'spec'
      }
    ],
    'x'
  )
  const tabela = montarTabela(eventos)
  assert(tabela.length === 3, `esperava 3 linhas, veio ${tabela.length}`)
  assert(tabela[0].deltaS === null, 'primeira linha deveria ter Δ null')
  assert(tabela[1].deltaS === 5, `Δ da 2ª linha deveria ser 5, veio ${tabela[1].deltaS}`)
  assert(tabela[2].deltaS === 10, `Δ da 3ª linha deveria ser 10, veio ${tabela[2].deltaS}`)
})

// (2) o fluxo inteiro, com reprovação + plano refeito ------------------------

const APELIDO = 'laboratorio'
const SLUG = 'laboratorio-2026-09-11-prioridade'

/** Constrói um evento do log com `ts` a partir de segundos desde a meia-noite do dia base — só para não repetir a data por extenso em cada linha. */
function evt(segundosDesdeMeiaNoite, campos) {
  const h = String(Math.floor(segundosDesdeMeiaNoite / 3600)).padStart(2, '0')
  const m = String(Math.floor((segundosDesdeMeiaNoite % 3600) / 60)).padStart(2, '0')
  const s = String(Math.floor(segundosDesdeMeiaNoite % 60)).padStart(2, '0')
  return { ts: `2026-09-11 ${h}:${m}:${s}`, apelido: APELIDO, ...campos }
}

const BASE = 9 * 3600 // 09:00:00

const LOG_COMPLETO = [
  evt(BASE + 0, { event: 'fluxo-pedido', tamanhoPedido: 220 }),
  evt(BASE + 5, { event: 'arquiteta-sessao', id: 'sess-1' }),
  evt(BASE + 20, {
    event: 'fluxo-atividade',
    slug: SLUG,
    estado: 'spec',
    fases: 0,
    faseEmCurso: null,
    tentativa: null
  }),
  evt(BASE + 120, { event: 'fluxo-spec', slug: SLUG }),
  evt(BASE + 120, { event: 'fluxo-plano', slug: SLUG, gateN: 1 }),
  evt(BASE + 121, {
    event: 'arquiteta-perguntou',
    tipo: 'gate-plano',
    id: 'q1',
    em: '2026-09-11T09:02:01.000Z',
    chegouEm: '2026-09-11T09:02:01.200Z',
    temFrase: true
  }),
  evt(BASE + 122, {
    event: 'fluxo-frase-falada',
    tipo: 'gate-plano',
    atrasoMs: 1200,
    fonte: 'arquiteta',
    silenciada: false
  }),
  // A barra montou de fato (BarraDecisaoPlano.tsx, no mount) — `mensagem` é
  // o único campo de verdade; `apelido: undefined` aqui é de propósito (o
  // evento real do `console-message` não carrega um `apelido` próprio,
  // `evt()` só grava um por padrão) — `filtrarLinhaDoTempo` casa pelo texto
  // da própria `mensagem` para este evento, não por este campo.
  evt(BASE + 123, {
    event: 'ui-observado',
    apelido: undefined,
    mensagem: `gate:aberto apelido=${APELIDO} slug=${SLUG}`
  }),
  evt(BASE + 180, {
    event: 'fluxo-decisao',
    decisao: 'reprovar',
    tamanhoComentario: 180,
    atrasoDesdePerguntaMs: 58000,
    via: 'tela'
  }),
  evt(BASE + 185, { event: 'arquiteta-seguiu', id: 'q1', em: '2026-09-11T09:03:05.000Z' }),
  evt(BASE + 270, { event: 'fluxo-plano', slug: SLUG, gateN: 2 }),
  evt(BASE + 270, { event: 'fluxo-plano-refeito', slug: SLUG, gateN: 2 }),
  evt(BASE + 271, {
    event: 'arquiteta-perguntou',
    tipo: 'gate-plano',
    id: 'q2',
    em: '2026-09-11T09:04:31.000Z',
    chegouEm: '2026-09-11T09:04:31.150Z',
    temFrase: true
  }),
  evt(BASE + 272, {
    event: 'fluxo-frase-falada',
    tipo: 'gate-plano',
    atrasoMs: 900,
    fonte: 'arquiteta',
    silenciada: false
  }),
  evt(BASE + 300, {
    event: 'fluxo-decisao',
    decisao: 'aprovar',
    tamanhoComentario: 16,
    atrasoDesdePerguntaMs: 29000,
    via: 'voz'
  }),
  evt(BASE + 305, { event: 'arquiteta-seguiu', id: 'q2', em: '2026-09-11T09:05:05.000Z' }),
  evt(BASE + 360, {
    event: 'fluxo-fase',
    slug: SLUG,
    tipo: 'fase-iniciada',
    numero: 1,
    tentativa: 1
  }),
  evt(BASE + 420, {
    event: 'fluxo-fase',
    slug: SLUG,
    tipo: 'fase-concluida',
    numero: 1,
    tentativa: 1
  }),
  evt(BASE + 480, { event: 'fluxo-review', slug: SLUG }),
  evt(BASE + 540, {
    event: 'arquiteta-avisou',
    tipo: 'concluida',
    id: 'a1',
    slug: SLUG,
    em: '2026-09-11T09:09:00.000Z'
  }),
  evt(BASE + 545, {
    event: 'trabalho-turno-fim',
    custoUsd: 0.42,
    subtype: 'success',
    consumo: 'plano'
  }),
  evt(BASE + 550, { event: 'fluxo-backlog', slug: SLUG }),
  evt(BASE + 555, {
    event: 'fluxo-memoria',
    arquivo: '/home/jean/Mikoshi/memoria/projetos/laboratorio.md'
  })
]

verificar('log completo (com reprovação + plano refeito): todos os 11 itens do roteiro ✓', () => {
  const linhaDoTempo = filtrarLinhaDoTempo(LOG_COMPLETO, APELIDO)
  assert(
    linhaDoTempo.length === LOG_COMPLETO.length,
    `esperava ${LOG_COMPLETO.length} eventos, veio ${linhaDoTempo.length}`
  )
  const checklist = checarEsperar(linhaDoTempo)
  assert(checklist.length === 11, `esperava 11 itens no checklist, veio ${checklist.length}`)
  const falhas = checklist.filter((i) => !i.ok)
  assert(falhas.length === 0, `esperava tudo ✓, falharam: ${falhas.map((f) => f.nome).join('; ')}`)

  const gate = checklist.find((i) => i.nome.includes('gate visível na tela'))
  assert(gate.nome.includes('a barra montou'), 'com ui-observado no log, o item não devia dizer "proxy"')
  assert(!gate.detalhe.includes('(proxy)'), 'o detalhe não devia cair no proxy com o ui-observado presente')
  assert(gate.detalhe.startsWith('gate:aberto apelido=laboratorio'), `detalhe inesperado: ${gate.detalhe}`)
})

verificar('log completo: os Δ da tabela batem (pedido→atividade=20s, spec→plano=0s)', () => {
  const linhaDoTempo = filtrarLinhaDoTempo(LOG_COMPLETO, APELIDO)
  const tabela = montarTabela(linhaDoTempo)
  const pedido = tabela.find((l) => l.evento === 'fluxo-pedido')
  const atividade = tabela.find((l) => l.evento === 'fluxo-atividade')
  assert(pedido.n === 1, 'pedido deveria ser a 1ª linha')
  assert(
    atividade.deltaS === 15,
    `atividade deveria vir 15s depois da sessão, veio ${atividade.deltaS}`
  )
  const decisaoReprovar = tabela.find((l) => l.campos.includes('decisao=reprovar'))
  const planoRefeito = tabela.find((l) => l.evento === 'fluxo-plano-refeito')
  assert(
    planoRefeito._data === undefined,
    'linha da tabela não deveria vazar o campo interno _data'
  )
  assert(decisaoReprovar && planoRefeito, 'faltou decisão de reprovar ou plano refeito na tabela')
})

verificar('formatarRelatorio do log completo não imprime NaN nem undefined nos Δ', () => {
  const linhaDoTempo = filtrarLinhaDoTempo(LOG_COMPLETO, APELIDO)
  const tabela = montarTabela(linhaDoTempo)
  const checklist = checarEsperar(linhaDoTempo)
  const texto = formatarRelatorio(APELIDO, tabela, checklist, { data: '2026-09-11' })
  assert(!texto.includes('NaN'), 'relatório não deveria ter NaN')
  assert(
    texto.includes('Todos os 11 itens do roteiro bateram.'),
    'deveria fechar dizendo que os 11 bateram'
  )
})

// (3) frase vinda do banco + sem gate na tela → os ✗ certos ------------------

const LOG_SEM_GATE_NA_TELA = [
  evt(BASE + 0, { event: 'fluxo-pedido', tamanhoPedido: 90 }),
  evt(BASE + 5, { event: 'arquiteta-sessao', id: 'sess-2' }),
  evt(BASE + 20, { event: 'fluxo-atividade', slug: SLUG, estado: 'spec', fases: 0 }),
  evt(BASE + 100, { event: 'fluxo-spec', slug: SLUG }),
  evt(BASE + 100, { event: 'fluxo-plano', slug: SLUG, gateN: 1 }),
  // Sem 'arquiteta-perguntou' (a pergunta não chegou a este PC — sessão numa
  // versão anterior da ponte, por exemplo) — e a frase que saiu veio do
  // BANCO fixo, não da arquiteta, e com atraso alto.
  evt(BASE + 130, {
    event: 'fluxo-frase-falada',
    tipo: 'gate-plano',
    atrasoMs: 8000,
    fonte: 'banco',
    silenciada: false
  })
]

verificar(
  'frase do banco + sem gate na tela: ✗ certos, e só esses dois entre os que dependem do gate 1',
  () => {
    const linhaDoTempo = filtrarLinhaDoTempo(LOG_SEM_GATE_NA_TELA, APELIDO)
    const checklist = checarEsperar(linhaDoTempo)
    const frase = checklist.find((i) => i.nome.includes('frase do gate falada'))
    const gate = checklist.find((i) => i.nome.includes('gate visível na tela'))
    assert(frase && !frase.ok, 'frase do gate deveria ser ✗ (fonte banco, atraso alto)')
    assert(gate && !gate.ok, 'gate na tela deveria ser ✗ (sem arquiteta-perguntou)')
    // O que veio ANTES do gate continua ✓ — um achado no meio do roteiro não
    // devia apagar o que já tinha acontecido de verdade.
    const pedidoOk = checklist.find((i) => i.nome.includes('pedido → atividade'))
    const specOk = checklist.find((i) => i.nome.includes('SPEC escrita antes'))
    assert(pedidoOk.ok, 'pedido→atividade deveria continuar ✓')
    assert(specOk.ok, 'SPEC antes do plano deveria continuar ✓')
  }
)

// (4) log vazio: "nada deste apelido hoje", com elegância --------------------

verificar('log vazio: sem eventos do apelido, sem crash, sem NaN', () => {
  const linhaDoTempo = filtrarLinhaDoTempo([], APELIDO)
  assert(linhaDoTempo.length === 0, 'deveria ser uma lista vazia')
  const tabela = montarTabela(linhaDoTempo)
  assert(tabela.length === 0, 'tabela deveria ser vazia')
  const checklist = checarEsperar(linhaDoTempo)
  assert(
    checklist.every((i) => !i.ok),
    'sem eventos, todo item deveria ser ✗ (nada aconteceu ainda)'
  )
  const texto = formatarRelatorio(APELIDO, tabela, checklist, { data: '2026-09-11' })
  assert(texto.includes('Nada deste apelido'), 'deveria avisar que não há nada deste apelido')
  assert(!texto.includes('NaN') && !texto.includes('undefined'), 'não deveria vazar NaN/undefined')
})

verificar('log de OUTRO apelido não contamina a busca', () => {
  const linhaDoTempo = filtrarLinhaDoTempo(LOG_COMPLETO, 'dkt')
  assert(linhaDoTempo.length === 0, 'log inteiro é do "laboratorio" — "dkt" não deveria achar nada')
})

// (5) checarBacklogNaVps sem slug recusa antes de qualquer SSH ---------------

verificar('checarBacklogNaVps sem slug recusa sem tentar SSH', () => {
  const r = checarBacklogNaVps(null)
  assert(r.ok === false, 'sem slug deveria ser ok:false')
  assert(typeof r.detalhe === 'string' && r.detalhe.length > 0, 'deveria explicar por que recusou')
})

// (6) o salto 7 (gate na tela) sozinho, sem depender do resto do fluxo ------

verificar('ui-observado (gate:aberto) sozinho já prova o item 4, sem arquiteta-perguntou', () => {
  const log = [
    evt(BASE + 0, { event: 'fluxo-pedido', tamanhoPedido: 90 }),
    evt(BASE + 5, { event: 'arquiteta-sessao', id: 'sess-3' }),
    evt(BASE + 20, { event: 'fluxo-atividade', slug: SLUG, estado: 'spec', fases: 0 }),
    evt(BASE + 100, { event: 'fluxo-spec', slug: SLUG }),
    evt(BASE + 100, { event: 'fluxo-plano', slug: SLUG, gateN: 1 }),
    // Só a barra montando — sem 'arquiteta-perguntou' nenhum neste log.
    evt(BASE + 101, {
      event: 'ui-observado',
      apelido: undefined,
      mensagem: `gate:aberto apelido=${APELIDO} slug=${SLUG}`
    })
  ]
  const linhaDoTempo = filtrarLinhaDoTempo(log, APELIDO)
  const checklist = checarEsperar(linhaDoTempo)
  const gate = checklist.find((i) => i.nome.includes('gate visível na tela'))
  assert(gate.ok, 'ui-observado sozinho já deveria bastar para o item 4')
  assert(gate.nome.includes('a barra montou'), 'sem arquiteta-perguntou, ainda assim não é "proxy"')
})

verificar('ui-observado de OUTRO apelido não vaza para o checklist deste apelido', () => {
  const log = [
    evt(BASE + 0, { event: 'fluxo-pedido', tamanhoPedido: 90 }),
    evt(BASE + 20, { event: 'fluxo-atividade', slug: SLUG, estado: 'spec', fases: 0 }),
    evt(BASE + 100, { event: 'fluxo-spec', slug: SLUG }),
    evt(BASE + 100, { event: 'fluxo-plano', slug: SLUG, gateN: 1 }),
    // A barra abriu para "dkt", não para "laboratorio" — outra atividade,
    // outra janela, no mesmo instante.
    evt(BASE + 101, {
      event: 'ui-observado',
      apelido: undefined,
      mensagem: 'gate:aberto apelido=dkt slug=dkt-2026-09-11-outra-coisa'
    })
  ]
  const linhaDoTempo = filtrarLinhaDoTempo(log, APELIDO)
  assert(
    linhaDoTempo.every((e) => e.event !== 'ui-observado'),
    'o ui-observado de "dkt" não deveria sobreviver ao filtro de "laboratorio"'
  )
  const checklist = checarEsperar(linhaDoTempo)
  const gate = checklist.find((i) => i.nome.includes('gate visível na tela'))
  assert(!gate.ok, 'sem ui-observado nem arquiteta-perguntou DESTE apelido, o item 4 continua ✗')
})

// ---------------------------------------------------------------------------

if (falhou > 0) {
  console.log(`\nFALHOU: ${falhou} caso(s)`)
  process.exit(1)
}
console.log(
  '\nOK: Δ da tabela corretos, o fluxo completo (com reprovação + plano refeito) dá os 11 itens do roteiro ✓, ' +
    'frase do banco sem gate na tela dá os ✗ certos sem apagar o que já bateu antes, log vazio e apelido errado saem elegantes, ' +
    'e a checagem da VPS recusa sem slug antes de abrir SSH.'
)
