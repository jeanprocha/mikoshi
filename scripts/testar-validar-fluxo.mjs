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
 *     review final, conclusão, backlog e memória — dá os 12 itens do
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
 *  7. G.17 §H: "plano refeito" bate mesmo SEM o evento `fluxo-plano-refeito`
 *     no log (a régua nova é direto de `arquiteta-perguntou`/`fluxo-decisao`,
 *     não depende mais dele) — e falha quando o segundo gate chega ANTES da
 *     reprovação (não é plano refeito nenhum).
 *  8. G.17 §H: `desvioRelogioMsDoLog` estimado a partir de vários
 *     `arquiteta-perguntou` com `em`/`chegouEm`, e o desconto dele vira um
 *     `atrasoMs` negativo (VPS adiantada) em ✓ no item da frase do gate.
 *  9. G.17 §H: `fluxo-review` sem `tipo` ou com `tipo: 'fase'` NÃO conta como
 *     "review final rodou" — só `tipo: 'final'` conta.
 * 10. G.17 §H: a régua nova do salto 1 — "sessão da Arquiteta em <60s" e
 *     "atividade registrada em <15min" são dois itens agora, cada um podendo
 *     falhar independente do outro.
 * 11. G.25 §1/§8 (o placar, seção (d) de `validar-fluxo.mjs`): uma fixture
 *     sintética de `sessao.jsonl` (com CRLF, de propósito — o arquivo
 *     atravessa Windows↔VPS) prova de cabeça a decomposição (executor,
 *     review, espera pelo Jean, condução) e as 13 linhas do placar, todas ✓
 *     (G.25 §11, rodada 4e: "tempo total" só tem TETO — até 14min, não uma
 *     faixa 8–14 — e a fixture de 76s bate o alvo); uma segunda fixture,
 *     sintética também, prova que passar de 14min dá ✗; e que sem
 *     sessao.jsonl/atividade.json nenhuma medida sai ✗ — todas saem
 *     "– sem dado", elegante.
 *
 * Rode com `npm run test:validar-fluxo`.
 */
import {
  analisarFasesDoPlano,
  buscarFontesDoPlacarG25NaVps,
  caracteresGeradosPelaArquiteta,
  checarBacklogNaVps,
  checarEsperar,
  cicloDeReviewMs,
  completarSessaoComPonteViva,
  contarReviewFinalPorTipo,
  decomporSessaoG25,
  desvioRelogioMsDoLog,
  estatisticasVeredito,
  filtrarLinhaDoTempo,
  formatarPlacarG25,
  formatarRelatorio,
  modeloPosGateDaSessao,
  montarPlacarG25,
  montarTabela,
  ordenarSessaoPorEm,
  parseJsonlSolto,
  parseTs,
  recusasDeFerramenta,
  sessaoNasceuEmSonnet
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

/**
 * O EQUIVALENTE em UTC (`em`/`chegouEm`, sempre `Date.toISOString()` na
 * ponte/index.ts de verdade) do mesmo instante que `evt()` grava como `ts`
 * LOCAL — construído a partir do MESMO `new Date(...)` sem `Z` que
 * `parseTs` usa para reler o `ts`. Isto é o que mantém o fixture correto
 * seja qual for o fuso horário de quem roda o teste: `ts` "09:03:00" e um
 * `em` escrito à mão como "...T09:03:00Z" só coincidem por acaso numa
 * máquina em UTC — em qualquer outro fuso (a VPS mora em UTC, o PC do Jean
 * em America/Sao_Paulo) os dois já nasceriam horas afastados um do outro, o
 * que quebraria justamente a comparação `em`-contra-`ts` que G.17 §H
 * introduziu (`checarEsperar` item 6, `plano refeito`). `deltaMs` é o
 * "atraso" que se quer simular por cima do mesmo instante (latência de
 * rede, desvio de relógio da VPS).
 */
function emISO(segundosDesdeMeiaNoite, deltaMs = 0) {
  const h = String(Math.floor(segundosDesdeMeiaNoite / 3600)).padStart(2, '0')
  const m = String(Math.floor((segundosDesdeMeiaNoite % 3600) / 60)).padStart(2, '0')
  const s = String(Math.floor(segundosDesdeMeiaNoite % 60)).padStart(2, '0')
  const base = new Date(`2026-09-11T${h}:${m}:${s}`).getTime()
  return new Date(base + deltaMs).toISOString()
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
    em: emISO(BASE + 121),
    chegouEm: emISO(BASE + 121, 200),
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
  evt(BASE + 185, { event: 'arquiteta-seguiu', id: 'q1', em: emISO(BASE + 185) }),
  evt(BASE + 270, { event: 'fluxo-plano', slug: SLUG, gateN: 2 }),
  evt(BASE + 270, { event: 'fluxo-plano-refeito', slug: SLUG, gateN: 2 }),
  evt(BASE + 271, {
    event: 'arquiteta-perguntou',
    tipo: 'gate-plano',
    id: 'q2',
    em: emISO(BASE + 271),
    chegouEm: emISO(BASE + 271, 150),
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
  evt(BASE + 305, { event: 'arquiteta-seguiu', id: 'q2', em: emISO(BASE + 305) }),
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
  // G.17 §H: `tipo: 'final'` — sem ele este evento NÃO conta mais como
  // "review final rodou" (ver o item 9 de `checarEsperar` e o teste (9) mais
  // abaixo, que prova a diferença entre 'fase' e 'final').
  evt(BASE + 480, { event: 'fluxo-review', slug: SLUG, tipo: 'final' }),
  evt(BASE + 540, {
    event: 'arquiteta-avisou',
    tipo: 'concluida',
    id: 'a1',
    slug: SLUG,
    em: emISO(BASE + 540)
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

verificar('log completo (com reprovação + plano refeito): todos os 12 itens do roteiro ✓', () => {
  const linhaDoTempo = filtrarLinhaDoTempo(LOG_COMPLETO, APELIDO)
  assert(
    linhaDoTempo.length === LOG_COMPLETO.length,
    `esperava ${LOG_COMPLETO.length} eventos, veio ${linhaDoTempo.length}`
  )
  const desvio = desvioRelogioMsDoLog(linhaDoTempo)
  const checklist = checarEsperar(linhaDoTempo, desvio)
  // G.17 §H: o item 1 do roteiro virou dois (sessão da Arquiteta <60s, e
  // atividade registrada <15min) — 11 + 1 = 12.
  assert(checklist.length === 12, `esperava 12 itens no checklist, veio ${checklist.length}`)
  const falhas = checklist.filter((i) => !i.ok)
  assert(falhas.length === 0, `esperava tudo ✓, falharam: ${falhas.map((f) => f.nome).join('; ')}`)

  const gate = checklist.find((i) => i.nome.includes('gate visível na tela'))
  assert(
    gate.nome.includes('a barra montou'),
    'com ui-observado no log, o item não devia dizer "proxy"'
  )
  assert(
    !gate.detalhe.includes('(proxy)'),
    'o detalhe não devia cair no proxy com o ui-observado presente'
  )
  assert(
    gate.detalhe.startsWith('gate:aberto apelido=laboratorio'),
    `detalhe inesperado: ${gate.detalhe}`
  )

  const sessaoRapida = checklist.find((i) => i.nome.includes('sessão da Arquiteta'))
  const atividadeRapida = checklist.find((i) => i.nome.includes('atividade registrada em <15min'))
  assert(sessaoRapida.ok, 'pedido→sessão da Arquiteta deveria ser ✓ (5s)')
  assert(atividadeRapida.ok, 'pedido→atividade registrada deveria ser ✓ (20s)')

  const planoRefeito = checklist.find((i) => i.nome.includes('plano refeito'))
  assert(planoRefeito.ok, 'plano refeito (gate 2, depois da reprovação) deveria ser ✓')

  const reviewFinal = checklist.find((i) => i.nome.includes('review final rodou'))
  assert(reviewFinal.ok, 'review final (tipo=final) deveria ser ✓')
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
  const desvio = desvioRelogioMsDoLog(linhaDoTempo)
  const checklist = checarEsperar(linhaDoTempo, desvio)
  const texto = formatarRelatorio(APELIDO, tabela, checklist, {
    data: '2026-09-11',
    desvioRelogioMs: desvio
  })
  assert(!texto.includes('NaN'), 'relatório não deveria ter NaN')
  assert(
    texto.includes('Todos os 12 itens do roteiro bateram.'),
    'deveria fechar dizendo que os 12 bateram'
  )
  assert(
    texto.includes('Desvio de relógio estimado'),
    'deveria mostrar a linha do desvio de relógio'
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

// (7) G.17 §H: "plano refeito" sem depender de fluxo-plano-refeito nem de
// transição de estado — direto de arquiteta-perguntou/fluxo-decisao --------

verificar(
  'plano refeito bate mesmo SEM o evento fluxo-plano-refeito no log (a régua nova não depende dele)',
  () => {
    const log = [
      evt(BASE + 0, { event: 'fluxo-pedido', tamanhoPedido: 90 }),
      evt(BASE + 121, {
        event: 'arquiteta-perguntou',
        tipo: 'gate-plano',
        id: 'q1',
        em: emISO(BASE + 121)
      }),
      evt(BASE + 180, {
        event: 'fluxo-decisao',
        decisao: 'reprovar',
        tamanhoComentario: 20,
        via: 'voz'
      }),
      // Gate 2 chega DEPOIS da reprovação — SEM nenhum 'fluxo-plano-refeito'
      // neste log (nem 'fluxo-plano', nem transição de estado nenhuma).
      evt(BASE + 271, {
        event: 'arquiteta-perguntou',
        tipo: 'gate-plano',
        id: 'q2',
        em: emISO(BASE + 271)
      })
    ]
    const linhaDoTempo = filtrarLinhaDoTempo(log, APELIDO)
    const checklist = checarEsperar(linhaDoTempo)
    const refeito = checklist.find((i) => i.nome.includes('plano refeito'))
    assert(refeito.ok, 'deveria achar o gate 2 depois da reprovação mesmo sem fluxo-plano-refeito')
  }
)

verificar('plano refeito é ✗ quando o segundo gate chega ANTES da reprovação', () => {
  const log = [
    evt(BASE + 0, { event: 'fluxo-pedido', tamanhoPedido: 90 }),
    evt(BASE + 121, {
      event: 'arquiteta-perguntou',
      tipo: 'gate-plano',
      id: 'q1',
      em: emISO(BASE + 121)
    }),
    // Um segundo gate chega ANTES de qualquer reprovação — não é plano
    // refeito, é só o mesmo gate ainda esperando (ou um bug no log).
    evt(BASE + 130, {
      event: 'arquiteta-perguntou',
      tipo: 'gate-plano',
      id: 'q1b',
      em: emISO(BASE + 130)
    }),
    evt(BASE + 180, {
      event: 'fluxo-decisao',
      decisao: 'reprovar',
      tamanhoComentario: 20,
      via: 'voz'
    })
  ]
  const linhaDoTempo = filtrarLinhaDoTempo(log, APELIDO)
  const checklist = checarEsperar(linhaDoTempo)
  const refeito = checklist.find((i) => i.nome.includes('plano refeito'))
  assert(!refeito.ok, 'sem gate-plano DEPOIS da reprovação, o item continua ✗')
})

// (8) G.17 §H: desvioRelogioMsDoLog expõe um atraso de verdade que a VPS
// adiantada estaria MASCARANDO como rápido demais para ser real ------------

verificar(
  'desvioRelogioMsDoLog estima o adiantamento da VPS, e o desconto DESMASCARA um atraso real',
  () => {
    // A VPS está 3500ms adiantada: `em` sempre chega 3500ms à frente do
    // `chegouEm` (o PC) — o mesmo padrão medido no laboratório de
    // 2026-09-11 (~3,5s). Sem isto, um atraso REAL de 6s (bem acima do
    // limite de 3s) passa medido como `atrasoMs = trueLatency − desvio =
    // 6000 − 3500 = 2500`, sob o teto de 3000ms — um FALSO ✓ escondendo um
    // atraso de verdade. Descontar o desvio (`atrasoMs + desvio = 6000`)
    // é o que revela o atraso real e vira ✗, corretamente.
    const DESVIO_SIMULADO = 3500
    const log = [
      evt(BASE + 0, { event: 'fluxo-pedido', tamanhoPedido: 90 }),
      evt(BASE + 120, {
        event: 'arquiteta-perguntou',
        tipo: 'gate-plano',
        id: 'q1',
        em: emISO(BASE + 120, DESVIO_SIMULADO),
        chegouEm: emISO(BASE + 120)
      }),
      evt(BASE + 121, {
        event: 'arquiteta-perguntou',
        tipo: 'pergunta',
        id: 'q2',
        em: emISO(BASE + 400, DESVIO_SIMULADO),
        chegouEm: emISO(BASE + 400)
      }),
      // O atraso REAL da frase foi 6000ms (ruim, deveria ✗) — mas
      // `index.ts` mede `Date.now() - Date.parse(pergunta.em)`, e com a VPS
      // adiantada em 3500ms isso sai 2500ms, sob o teto.
      evt(BASE + 120, {
        event: 'fluxo-frase-falada',
        tipo: 'gate-plano',
        atrasoMs: 2500,
        fonte: 'arquiteta',
        silenciada: false
      })
    ]
    const linhaDoTempo = filtrarLinhaDoTempo(log, APELIDO)
    const desvio = desvioRelogioMsDoLog(linhaDoTempo)
    assert(
      Math.abs(desvio - DESVIO_SIMULADO) < 5,
      `desvio deveria ficar perto de ${DESVIO_SIMULADO}ms, veio ${desvio}`
    )

    const semDesconto = checarEsperar(linhaDoTempo, 0)
    const fraseSemDesconto = semDesconto.find((i) => i.nome.includes('frase do gate falada'))
    assert(
      fraseSemDesconto.ok,
      'sem desconto, 2500ms < 3000ms passaria (o falso ✓ que o desvio mascara)'
    )

    const comDesconto = checarEsperar(linhaDoTempo, desvio)
    const fraseComDesconto = comDesconto.find((i) => i.nome.includes('frase do gate falada'))
    assert(!fraseComDesconto.ok, 'com o desvio descontado, o atraso REAL (6000ms) deveria falhar')
  }
)

// (9) G.17 §H: fluxo-review só conta como "final" com tipo: 'final' ---------

verificar('fluxo-review sem tipo (ou tipo "fase") não conta como review final', () => {
  const semTipo = checarEsperar(
    filtrarLinhaDoTempo([evt(BASE + 0, { event: 'fluxo-review', slug: SLUG })], APELIDO)
  )
  const deFase = checarEsperar(
    filtrarLinhaDoTempo(
      [evt(BASE + 0, { event: 'fluxo-review', slug: SLUG, tipo: 'fase' })],
      APELIDO
    )
  )
  const deFinal = checarEsperar(
    filtrarLinhaDoTempo(
      [evt(BASE + 0, { event: 'fluxo-review', slug: SLUG, tipo: 'final' })],
      APELIDO
    )
  )
  assert(!semTipo.find((i) => i.nome.includes('review final')).ok, 'sem tipo: ✗')
  assert(!deFase.find((i) => i.nome.includes('review final')).ok, 'tipo "fase": ✗ (não é o final)')
  assert(deFinal.find((i) => i.nome.includes('review final')).ok, 'tipo "final": ✓')
})

// (10) G.17 §J.2: o validador avalia UMA atividade — slug mais recente por
// padrão, --slug escolhe outra, eventos sem slug caem na janela certa, e a
// releitura do boot (`historico: true`) some inteira, mesmo carregando slug
// -----------------------------------------------------------------------

const SLUG_A = 'laboratorio-2026-09-11-tarefa-a'
const SLUG_B = 'laboratorio-2026-09-11-tarefa-b'
const SLUG_ANTIGO = 'laboratorio-2026-09-10-antiga'

const LOG_DUAS_ATIVIDADES = [
  // Releitura do boot (G.17 §J.1/§J.2): tudo com `historico: true` — nunca
  // deveria aparecer na avaliação de hoje, nem por estar cronologicamente
  // antes de tudo, nem por carregar um slug que bateria com nada de hoje.
  {
    ...evt(BASE - 120, {
      event: 'arquiteta-perguntou',
      tipo: 'pergunta',
      id: 'velha',
      em: emISO(BASE - 120)
    }),
    historico: true
  },
  {
    ...evt(BASE - 100, {
      event: 'fluxo-atividade',
      slug: SLUG_ANTIGO,
      estado: 'concluida',
      fases: 3,
      faseEmCurso: null,
      tentativa: null
    }),
    historico: true
  },

  // Atividade A ---------------------------------------------------------
  evt(BASE + 0, { event: 'fluxo-pedido', tamanhoPedido: 40 }),
  evt(BASE + 5, { event: 'arquiteta-sessao', id: 'sess-a' }),
  evt(BASE + 20, {
    event: 'fluxo-atividade',
    slug: SLUG_A,
    estado: 'spec',
    fases: 0,
    faseEmCurso: null,
    tentativa: null
  }),
  evt(BASE + 100, { event: 'fluxo-spec', slug: SLUG_A }),
  evt(BASE + 100, { event: 'fluxo-plano', slug: SLUG_A, gateN: 1 }),
  evt(BASE + 101, {
    event: 'arquiteta-perguntou',
    tipo: 'gate-plano',
    id: 'a1',
    em: emISO(BASE + 101)
  }),
  evt(BASE + 102, {
    event: 'fluxo-frase-falada',
    tipo: 'gate-plano',
    atrasoMs: 900,
    fonte: 'arquiteta',
    silenciada: false
  }),
  evt(BASE + 110, {
    event: 'fluxo-decisao',
    decisao: 'aprovar',
    tamanhoComentario: 12,
    via: 'tela'
  }),
  evt(BASE + 111, { event: 'arquiteta-seguiu', id: 'a1', em: emISO(BASE + 111) }),
  evt(BASE + 150, {
    event: 'fluxo-fase',
    slug: SLUG_A,
    tipo: 'fase-concluida',
    numero: 1,
    tentativa: 1
  }),
  evt(BASE + 160, { event: 'fluxo-review', slug: SLUG_A, tipo: 'final' }),
  evt(BASE + 170, {
    event: 'arquiteta-avisou',
    tipo: 'concluida',
    id: 'a1',
    slug: SLUG_A,
    em: emISO(BASE + 170)
  }),
  evt(BASE + 171, { event: 'fluxo-memoria', arquivo: '/x/a.md' }),
  evt(BASE + 172, {
    event: 'trabalho-turno-fim',
    custoUsd: 0.1,
    subtype: 'success',
    consumo: 'plano'
  }),

  // Atividade B — a mais recente ------------------------------------------
  evt(BASE + 200, { event: 'fluxo-pedido', tamanhoPedido: 55 }),
  evt(BASE + 205, { event: 'arquiteta-sessao', id: 'sess-b' }),
  evt(BASE + 220, {
    event: 'fluxo-atividade',
    slug: SLUG_B,
    estado: 'spec',
    fases: 0,
    faseEmCurso: null,
    tentativa: null
  }),
  evt(BASE + 300, { event: 'fluxo-spec', slug: SLUG_B }),
  evt(BASE + 300, { event: 'fluxo-plano', slug: SLUG_B, gateN: 1 }),
  evt(BASE + 301, {
    event: 'ui-observado',
    apelido: undefined,
    mensagem: `gate:aberto apelido=${APELIDO} slug=${SLUG_B}`
  }),
  evt(BASE + 302, {
    event: 'arquiteta-perguntou',
    tipo: 'gate-plano',
    id: 'b1',
    em: emISO(BASE + 302)
  }),
  evt(BASE + 303, {
    event: 'fluxo-frase-falada',
    tipo: 'gate-plano',
    atrasoMs: 800,
    fonte: 'arquiteta',
    silenciada: false
  }),
  evt(BASE + 310, { event: 'fluxo-decisao', decisao: 'aprovar', tamanhoComentario: 9, via: 'voz' }),
  evt(BASE + 311, { event: 'arquiteta-seguiu', id: 'b1', em: emISO(BASE + 311) }),
  evt(BASE + 350, {
    event: 'fluxo-fase',
    slug: SLUG_B,
    tipo: 'fase-concluida',
    numero: 1,
    tentativa: 1
  }),
  evt(BASE + 360, { event: 'fluxo-review', slug: SLUG_B, tipo: 'final' }),
  evt(BASE + 370, {
    event: 'arquiteta-avisou',
    tipo: 'concluida',
    id: 'b1',
    slug: SLUG_B,
    em: emISO(BASE + 370)
  }),
  evt(BASE + 371, { event: 'fluxo-memoria', arquivo: '/x/b.md' }),
  evt(BASE + 372, {
    event: 'trabalho-turno-fim',
    custoUsd: 0.2,
    subtype: 'success',
    consumo: 'plano'
  })
]

verificar('slug padrão (sem --slug) é o MAIS RECENTE do log — atividade B', () => {
  const linhaDoTempo = filtrarLinhaDoTempo(LOG_DUAS_ATIVIDADES, APELIDO)
  const concluida = linhaDoTempo.find(
    (e) => e.event === 'arquiteta-avisou' && e.tipo === 'concluida'
  )
  assert(
    concluida && concluida.slug === SLUG_B,
    `deveria avaliar B por padrão, veio ${concluida?.slug}`
  )
  assert(
    linhaDoTempo.every((e) => e.historico !== true),
    'a releitura do boot (historico: true) nunca deveria sobreviver ao filtro, nem por engano na janela de B'
  )
  assert(
    linhaDoTempo.every((e) => e.event !== 'fluxo-atividade' || e.slug === SLUG_B),
    'nenhum fluxo-atividade de outro slug (A ou a antiga do boot) deveria sobreviver avaliando B'
  )
})

verificar('--slug escolhe a OUTRA atividade (A), isolada da janela de B', () => {
  const linhaDoTempo = filtrarLinhaDoTempo(LOG_DUAS_ATIVIDADES, APELIDO, undefined, SLUG_A)
  const concluida = linhaDoTempo.find(
    (e) => e.event === 'arquiteta-avisou' && e.tipo === 'concluida'
  )
  assert(
    concluida && concluida.slug === SLUG_A,
    `deveria avaliar A via --slug, veio ${concluida?.slug}`
  )
  const decisoes = linhaDoTempo.filter((e) => e.event === 'fluxo-decisao')
  assert(
    decisoes.length === 1 && decisoes[0].tamanhoComentario === 12,
    'só a decisão de A (tamanhoComentario=12) deveria sobrar na janela de A — a de B (310) não entra'
  )
})

verificar(
  'a decisão de B não entra na janela de A, e vice-versa (o fluxo-pedido de cada uma fica com a sua)',
  () => {
    const deA = filtrarLinhaDoTempo(LOG_DUAS_ATIVIDADES, APELIDO, undefined, SLUG_A)
    const deB = filtrarLinhaDoTempo(LOG_DUAS_ATIVIDADES, APELIDO, undefined, SLUG_B)
    const checklistA = checarEsperar(deA)
    const checklistB = checarEsperar(deB)
    const sessaoA = checklistA.find((i) => i.nome.includes('sessão da Arquiteta'))
    const atividadeA = checklistA.find((i) => i.nome.includes('atividade registrada em <15min'))
    const sessaoB = checklistB.find((i) => i.nome.includes('sessão da Arquiteta'))
    const atividadeB = checklistB.find((i) => i.nome.includes('atividade registrada em <15min'))
    assert(
      sessaoA.ok && sessaoA.detalhe === '5.0s',
      `A: esperava 5.0s (pedido→sessão de A), veio ${sessaoA.detalhe}`
    )
    assert(
      atividadeA.ok && atividadeA.detalhe === '20.0s',
      `A: esperava 20.0s (pedido→atividade de A), veio ${atividadeA.detalhe}`
    )
    assert(
      sessaoB.ok && sessaoB.detalhe === '5.0s',
      `B: esperava 5.0s (pedido→sessão de B), veio ${sessaoB.detalhe}`
    )
    assert(
      atividadeB.ok && atividadeB.detalhe === '20.0s',
      `B: esperava 20.0s (pedido→atividade de B), veio ${atividadeB.detalhe}`
    )
  }
)

// (11) G.17 §J.2c: §2.4 sem nenhuma reprovação não é falha ------------------

verificar(
  '§2.4 sem reprovação na atividade: "não exercitado" (–), e não derruba o exit code',
  () => {
    const linhaDoTempo = filtrarLinhaDoTempo(LOG_DUAS_ATIVIDADES, APELIDO, undefined, SLUG_B)
    const checklist = checarEsperar(linhaDoTempo)
    const reprovar = checklist.find((i) => i.nome.includes('decisão "reprovar"'))
    const refeito = checklist.find((i) => i.nome.includes('plano refeito'))
    assert(
      reprovar.naoExercitado === true,
      '§2.4 "reprovar" deveria vir não-exercitado (nenhuma reprovação em B)'
    )
    assert(
      refeito.naoExercitado === true,
      '§2.4 "plano refeito" deveria vir não-exercitado (nenhuma reprovação em B)'
    )
    const falhouDeVerdade = checklist.some((i) => !i.naoExercitado && !i.ok)
    assert(
      !falhouDeVerdade,
      `nenhum item exercitado deveria falhar, falharam: ${checklist
        .filter((i) => !i.naoExercitado && !i.ok)
        .map((i) => i.nome)
        .join('; ')}`
    )
    const texto = formatarRelatorio(APELIDO, montarTabela(linhaDoTempo), checklist, {
      data: '2026-09-11'
    })
    assert(
      texto.includes('– §2.4'),
      'o relatório deveria mostrar "–" para os itens de §2.4 não exercitados'
    )
    assert(!texto.includes('NaN') && !texto.includes('undefined'), 'sem NaN/undefined no relatório')
    assert(
      texto.includes('não exercitado(s) nesta rodada'),
      'a linha de fechamento deveria avisar que houve item não exercitado'
    )
  }
)

verificar(
  'com reprovação presente (log completo), §2.4 continua ✓/✗ como antes — sem "não exercitado"',
  () => {
    const linhaDoTempo = filtrarLinhaDoTempo(LOG_COMPLETO, APELIDO)
    const checklist = checarEsperar(linhaDoTempo, desvioRelogioMsDoLog(linhaDoTempo))
    const doSecao24 = checklist.filter((i) => i.nome.includes('§2.4'))
    assert(
      doSecao24.length === 2 && doSecao24.every((i) => !i.naoExercitado),
      'com reprovação no log, nenhum item de §2.4 deveria vir "não exercitado"'
    )
    assert(
      doSecao24.every((i) => i.ok),
      'e os dois deveriam continuar ✓ (a reprovação com comentário e o plano refeito, como sempre)'
    )
  }
)

// ---------------------------------------------------------------------------
// (11) G.25 — o placar (seção (d) de validar-fluxo.mjs), fixture sintética
// ---------------------------------------------------------------------------

const BASE_G25 = Date.parse('2026-09-14T10:00:00.000Z')
function emG25(offsetSeg) {
  return new Date(BASE_G25 + offsetSeg * 1000).toISOString()
}

// 15 eventos: sessao, gate (pergunta→resposta, espera=5s), executar_fase→
// fase-fim (executor=30s), teste-da-fase, marcar_fase (evidencia curta),
// modelo pos-gate, historiador-escreveu, review-fundo concluido,
// revisar_mudanca final→texto (review=20s), consolidar, turno-fim, aviso
// com boletim — as 13 medidas do placar têm o que ler.
const EVENTOS_SESSAO_G25 = [
  { event: 'sessao', sessionId: 's1', em: emG25(0) },
  { event: 'pergunta', id: 'g1', tipo: 'gate-plano', texto: 'aprova o plano?', em: emG25(1) },
  { event: 'resposta', id: 'g1', tipo: 'gate-plano', texto: 'sim', aprovado: true, em: emG25(6) },
  { event: 'ferramenta-inicio', nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 }, em: emG25(10) },
  // fase-fim COM `fase` — é o executor fechando (rodarExecutor com extra.fase).
  { event: 'fase-fim', fase: 1, custoUsd: 0.01, resultado: 'ok', subtype: 'success', em: emG25(40) },
  { event: 'teste-da-fase', numero: 1, comando: 'npm test', codigo: 0, ms: 1200, em: emG25(41) },
  {
    event: 'ferramenta-inicio',
    nome: 'mcp__arquiteta__marcar_fase',
    input: { numero: 1, resultado: 'ok', evidencia: 'npm test saiu 0 — 5/5', achados: 'nada' },
    em: emG25(42)
  },
  { event: 'modelo', modelo: 'claude-sonnet-5', motivo: 'pos-gate', em: emG25(43) },
  { event: 'historiador-escreveu', tipo: 'fase', numero: 1, tentativa: 1, em: emG25(44) },
  { event: 'review-fundo', fase: 1, estado: 'concluido', em: emG25(45) },
  {
    event: 'ferramenta-inicio',
    toolUseId: 'rm1',
    nome: 'mcp__arquiteta__revisar_mudanca',
    input: { foco: 'conferir x', caminhos: ['a.ts'], tipo: 'final' },
    em: emG25(50)
  },
  // Ruído REAL: o revisor usa ferramentas por dentro (rodarExecutor repassa
  // cru) — não deve fechar nem contaminar o review, só o fase-fim sem
  // `fase` (abaixo) fecha.
  { event: 'ferramenta-inicio', nome: 'Bash', input: { command: 'git diff --stat' }, em: emG25(55) },
  { event: 'ferramenta-fim', saida: '2 files changed', erro: false, em: emG25(56) },
  { event: 'texto', texto: 'Revisão concluída, sem achados.', em: emG25(60) },
  // G.25 §15, rodada 4i (item c) — `review-veredito` (rodada 4h item a) é a
  // fonte de `reviewFinaisMs` agora: tipo + ms direto do handler, 20s
  // (50→70), o mesmo total que o bracket antigo dava.
  { event: 'review-veredito', tipo: 'final', sintese: false, achados: { bloqueia: 0, corrige: 0, nit: 0, nota: 1 }, ms: 20000, em: emG25(69) },
  // fase-fim SEM `fase` — é o review fechando (rodarExecutor sem extra.fase).
  { event: 'fase-fim', custoUsd: 0.03, resultado: 'ok', subtype: 'success', em: emG25(70) },
  {
    event: 'ferramenta-inicio',
    nome: 'mcp__arquiteta__consolidar',
    input: { mensagem: 'consolida atividade x' },
    em: emG25(72)
  },
  { event: 'turno-fim', sessionId: 's1', custoUsd: 0.02, resultado: 'ok', subtype: 'success', em: emG25(75) },
  {
    event: 'aviso',
    id: 'a1',
    tipo: 'concluida',
    texto: 'pronto',
    boletim: { pronto: 'atividade x concluída', custoTempo: 'US$ 0,0300 em 1min' },
    em: emG25(76)
  }
]

// CRLF de propósito — o jsonl atravessa Windows↔VPS; prova que parseJsonlSolto tolera.
const SESSAO_JSONL_TEXTO_G25 = EVENTOS_SESSAO_G25.map((e) => JSON.stringify(e)).join('\r\n') + '\r\n'

const ATIVIDADE_JSON_G25 = {
  slug: 'g25-fixture',
  custoTotalUsd: 0.01,
  custoConducaoUsd: 0.02,
  fases: [{ numero: 1, nome: 'Implementar x', instrucao: 'faça x acontecer', estado: 'ok', tentativa: 1 }]
}

const HISTORICO_MD_G25 =
  '### Fase 1 · tentativa 1\n\nfaça x acontecer\n\n' +
  '#### Fase 1 · tentativa 1 — o que aconteceu (10:01)\n\n<!-- historiador: fase-1-1 -->\n\ncorpo curto\n'

verificar('parseJsonlSolto lê o jsonl com CRLF (Windows↔VPS) e ignora linha corrompida', () => {
  const eventos = parseJsonlSolto(SESSAO_JSONL_TEXTO_G25 + 'isto não é json\n')
  assert(
    eventos.length === EVENTOS_SESSAO_G25.length,
    `esperava ${EVENTOS_SESSAO_G25.length} eventos, veio ${eventos.length}`
  )
  assert(eventos[0].event === 'sessao', 'primeiro evento deveria ser sessao')
})

verificar('decomporSessaoG25 bate a decomposição de cabeça: executor 30s, review final 20s (via review-veredito), espera 5s, condução o resto', () => {
  const eventos = ordenarSessaoPorEm(parseJsonlSolto(SESSAO_JSONL_TEXTO_G25))
  const d = decomporSessaoG25(eventos)
  assert(d.totalMs === 76000, `totalMs esperado 76000, veio ${d.totalMs}`)
  assert(d.executorMs === 30000, `executorMs esperado 30000, veio ${d.executorMs}`)
  assert(d.reviewFinaisMs === 20000, `reviewFinaisMs esperado 20000, veio ${d.reviewFinaisMs}`)
  // O `review-fundo` da fixture só tem `estado: 'concluido'` (sem `iniciado`
  // antes) — não há intervalo pra medir, fica 0 (nunca negativo/NaN).
  assert(d.reviewFundoMs === 0, `reviewFundoMs esperado 0 (sem 'iniciado' casado na fixture), veio ${d.reviewFundoMs}`)
  assert(d.esperaMs === 5000, `esperaMs esperado 5000, veio ${d.esperaMs}`)
  assert(d.conducaoMs === 21000, `conducaoMs esperado 21000 (76000-30000-20000-5000), veio ${d.conducaoMs}`)
  assert(d.conducaoSobreposta === false, 'conducaoSobreposta deveria ser false (conta não deu negativa)')
})

verificar('decomporSessaoG25: sem review-veredito, cai no fallback ferramenta-resultado.ms pareado por toolUseId', () => {
  const BASE_FALLBACK = Date.parse('2026-09-15T09:00:00.000Z')
  const emF = (offsetSeg) => new Date(BASE_FALLBACK + offsetSeg * 1000).toISOString()
  const eventosFallback = ordenarSessaoPorEm([
    { event: 'sessao', sessionId: 's2', em: emF(0) },
    { event: 'ferramenta-inicio', toolUseId: 'rmF', nome: 'mcp__arquiteta__revisar_mudanca', input: { foco: 'x', caminhos: ['a.ts'], tipo: 'final' }, em: emF(10) },
    { event: 'ferramenta-resultado', toolUseId: 'rmF', nome: 'mcp__arquiteta__revisar_mudanca', ok: true, ms: 15000, em: emF(25) }
  ])
  const d = decomporSessaoG25(eventosFallback)
  assert(d.reviewFinaisMs === 15000, `sem review-veredito, reviewFinaisMs deveria vir do ferramenta-resultado.ms (15000), veio ${d.reviewFinaisMs}`)
})

verificar(
  'decomporSessaoG25: G.25 §15 (rodada 4i, item c) — parcial em fundo de 100s sobrepõe executor 60s + final 30s num total de 120s ⇒ condução 30s (não 0)',
  () => {
    const BASE_SOBREP = Date.parse('2026-09-15T09:30:00.000Z')
    const emS = (offsetSeg) => new Date(BASE_SOBREP + offsetSeg * 1000).toISOString()
    const eventosSobrepostos = ordenarSessaoPorEm([
      { event: 'sessao', sessionId: 's3', em: emS(0) },
      // Executor: 0 → 60s (60s).
      { event: 'ferramenta-inicio', nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 }, em: emS(0) },
      { event: 'fase-fim', fase: 1, resultado: 'ok', em: emS(60) },
      // Parcial em fundo: 20 → 120s (100s) — sobrepõe o executor inteiro e o final inteiro. Não bloqueia.
      { event: 'review-fundo', fase: 1, estado: 'iniciado', em: emS(20) },
      { event: 'review-fundo', fase: 1, estado: 'concluido', em: emS(120) },
      // Final: 90 → 120s (30s) — bloqueia.
      { event: 'review-veredito', tipo: 'final', sintese: false, achados: { bloqueia: 0, corrige: 0, nit: 0, nota: 1 }, ms: 30000, em: emS(120) }
    ])
    const d = decomporSessaoG25(eventosSobrepostos)
    assert(d.totalMs === 120000, `totalMs esperado 120000, veio ${d.totalMs}`)
    assert(d.executorMs === 60000, `executorMs esperado 60000, veio ${d.executorMs}`)
    assert(d.reviewFinaisMs === 30000, `reviewFinaisMs esperado 30000, veio ${d.reviewFinaisMs}`)
    assert(d.reviewFundoMs === 100000, `reviewFundoMs esperado 100000, veio ${d.reviewFundoMs}`)
    assert(d.conducaoMs === 30000, `conducaoMs esperado 30000 (120000-60000-30000, sem o parcial), veio ${d.conducaoMs}`)
    assert(d.conducaoSobreposta === false, 'conducaoSobreposta deveria ser false (30000 não é negativo)')
  }
)

verificar('caracteresGeradosPelaArquiteta soma texto + input das ferramenta-inicio mcp__arquiteta__*', () => {
  const eventos = ordenarSessaoPorEm(parseJsonlSolto(SESSAO_JSONL_TEXTO_G25))
  const esperado =
    'Revisão concluída, sem achados.'.length +
    JSON.stringify({ numero: 1 }).length +
    JSON.stringify({ numero: 1, resultado: 'ok', evidencia: 'npm test saiu 0 — 5/5', achados: 'nada' }).length +
    JSON.stringify({ foco: 'conferir x', caminhos: ['a.ts'], tipo: 'final' }).length +
    JSON.stringify({ mensagem: 'consolida atividade x' }).length
  const real = caracteresGeradosPelaArquiteta(eventos)
  assert(real === esperado, `esperava ${esperado}, veio ${real}`)
})

verificar('estatisticasVeredito lê o tamanho de evidencia do marcar_fase', () => {
  const eventos = ordenarSessaoPorEm(parseJsonlSolto(SESSAO_JSONL_TEXTO_G25))
  const stats = estatisticasVeredito(eventos)
  assert(stats.n === 1, 'deveria achar 1 marcar_fase')
  assert(stats.max === 'npm test saiu 0 — 5/5'.length, 'max deveria ser o tamanho da evidencia')
  assert(stats.mediana === stats.max, 'mediana de 1 valor é o próprio valor')
})

verificar('analisarFasesDoPlano conta planejadas/executadas/tentativas e a heurística de evidência/commit', () => {
  const info = analisarFasesDoPlano(ATIVIDADE_JSON_G25)
  assert(info.planejadas === 1 && info.executadasNumero === 1 && info.tentativas === 1, 'contagens básicas erradas')
  assert(info.deEvidenciaOuCommit === 0, 'a fase da fixture não deveria bater a heurística de evidência/commit')
})

verificar('montarPlacarG25: tudo ✓, incluindo "tempo total" — G.25 §11: o alvo é "até 14min", não uma faixa 8–14 (76s bate)', () => {
  const fontes = {
    origemSessao: 'backlog',
    eventosSessao: parseJsonlSolto(SESSAO_JSONL_TEXTO_G25),
    atividadeJson: ATIVIDADE_JSON_G25,
    historicoMd: HISTORICO_MD_G25,
    arquivosFases: ['review-1.md', 'fase-1.diff']
  }
  const linhas = montarPlacarG25(fontes)
  const porNome = Object.fromEntries(linhas.map((l) => [l.nome, l]))

  assert(porNome['tempo total'].ok === true, 'tempo total deveria dar ✓ (76s está dentro do alvo "até 14min")')
  assert(porNome['tempo total'].detalhe.includes('até 14'), `detalhe deveria citar o alvo "até 14", veio "${porNome['tempo total'].detalhe}"`)
  assert(porNome['decomposição'].ok === true, 'condução (21s) deveria bater o alvo <5min')
  assert(
    porNome['decomposição'].detalhe.includes('review final 0.3min (bloqueia)') &&
      porNome['decomposição'].detalhe.includes('parciais em fundo 0.0min (não bloqueiam)') &&
      porNome['decomposição'].detalhe.includes('condução 0.3min (alvo <5)'),
    `detalhe da decomposição deveria separar review final/parciais em fundo, veio "${porNome['decomposição'].detalhe}"`
  )
  assert(porNome['modelo pós-gate'].ok === true, 'modelo pos-gate=claude-sonnet-5 deveria bater "sonnet"')
  assert(porNome['caracteres gerados pela Arquiteta'].ok === true, 'fixture é bem menor que 40 mil caracteres')
  assert(porNome['vereditos (marcar_fase)'].ok === true, 'evidencia curta deveria bater ≤200')
  assert(porNome['fases (planejadas × executadas)'].ok === true, '0 fases de evidência/commit na fixture')
  assert(porNome['teste da fase'].ok === true, '1 teste-da-fase para a única fase executada')
  assert(porNome['historiador'].ok === true, '1 historiador-escreveu (fase) para a única fase executada')
  assert(porNome['reviews parciais'].ok === true, '1 review-fundo concluido casa com 1 arquivo review-1.md')
  assert(porNome['review final'].ok === true, '1 revisar_mudanca tipo=final')
  assert(porNome['consolidar'].ok === true, 'consolidar foi chamado e nenhuma fase tem "git commit" na instrução')
  assert(porNome['boletim'].ok === true, 'aviso concluida com boletim.custoTempo presente')
  assert(porNome['custo'].ok === true, 'custoTotalUsd presente no atividade.json')

  const falhas = linhas.filter((l) => l.ok === false)
  assert(falhas.length === 0, `nenhuma linha deveria falhar nesta fixture, falharam: ${falhas.map((l) => l.nome).join(', ')}`)

  const texto = formatarPlacarG25(linhas)
  assert(texto.includes('✓ tempo total'), 'texto formatado deveria mostrar ✓ em tempo total')
})

verificar('montarPlacarG25: "tempo total" ✗ quando passa de 14min (alvo é só o teto, não uma faixa)', () => {
  const t0 = '2026-09-14T13:00:00.000Z'
  const t1 = '2026-09-14T13:15:01.000Z' // 15min01s depois — 1s acima do teto
  const eventos = ordenarSessaoPorEm([
    { event: 'sessao', sessionId: 's1', modelo: 'claude-opus-4', em: t0 },
    { event: 'turno-fim', sessionId: 's1', custoUsd: 0, resultado: 'ok', em: t1 }
  ])
  const linhas = montarPlacarG25({ origemSessao: 'backlog', eventosSessao: eventos, atividadeJson: null, historicoMd: '', arquivosFases: [] })
  const porNome = Object.fromEntries(linhas.map((l) => [l.nome, l]))
  assert(porNome['tempo total'].ok === false, `15min01s deveria estourar o alvo "até 14min", veio ${JSON.stringify(porNome['tempo total'])}`)

  const texto = formatarPlacarG25(linhas)
  assert(texto.includes('✗ tempo total'), 'texto formatado deveria mostrar ✗ em tempo total')
  assert(texto.includes('medida(s) fora do alvo'), 'veredito final deveria citar a falha')
})

verificar(
  'montarPlacarG25: "custo" ✓ no formato NOVO (custoFasesUsd + custoConducaoUsd + custoTotalUsd, consistentes) — a fonte é atividade.json',
  () => {
    const atividadeJson = {
      slug: 'g25-custo-novo',
      custoFasesUsd: 2.23,
      custoConducaoUsd: 0.38,
      custoTotalUsd: 2.61, // gravado de verdade por concluir() — bate com fases+condução
      fases: []
    }
    const linhas = montarPlacarG25({ origemSessao: 'backlog', eventosSessao: [], atividadeJson, historicoMd: '', arquivosFases: [] })
    const linha = linhas.find((l) => l.nome === 'custo')
    assert(linha.ok === true, `esperava ✓ (os três números batem), veio ${JSON.stringify(linha)}`)
    assert(
      linha.detalhe.includes('2.6100') && linha.detalhe.includes('2.2300') && linha.detalhe.includes('0.3800'),
      `detalhe deveria citar os três números, veio "${linha.detalhe}"`
    )
  }
)

verificar(
  'montarPlacarG25: "custo" ✗ quando custoTotalUsd NÃO bate com fases+condução (formato novo, inconsistente)',
  () => {
    const atividadeJson = {
      slug: 'g25-custo-inconsistente',
      custoFasesUsd: 2.23,
      custoConducaoUsd: 0.38,
      custoTotalUsd: 1.17, // não é 2.23+0.38 — o defeito que este achado corrigiu (G.25 §11)
      fases: []
    }
    const linhas = montarPlacarG25({ origemSessao: 'backlog', eventosSessao: [], atividadeJson, historicoMd: '', arquivosFases: [] })
    const linha = linhas.find((l) => l.nome === 'custo')
    assert(linha.ok === false, `esperava ✗ (custoTotalUsd não bate com fases+condução), veio ${JSON.stringify(linha)}`)
    assert(linha.detalhe.includes('NÃO BATE'), `detalhe deveria sinalizar a inconsistência, veio "${linha.detalhe}"`)
  }
)

verificar('montarPlacarG25: "custo" no formato ANTIGO (só custoTotalUsd, sem custoFasesUsd) continua ✓ — compatibilidade com atividade arquivada antes desta rodada', () => {
  const atividadeJson = { slug: 'g25-custo-antigo', custoTotalUsd: 0.01, custoConducaoUsd: 0.02, fases: [] }
  const linhas = montarPlacarG25({ origemSessao: 'backlog', eventosSessao: [], atividadeJson, historicoMd: '', arquivosFases: [] })
  const linha = linhas.find((l) => l.nome === 'custo')
  assert(linha.ok === true, `formato antigo sem custoFasesUsd deveria continuar ✓ por compatibilidade, veio ${JSON.stringify(linha)}`)
  assert(linha.detalhe.includes('formato antigo'), `detalhe deveria avisar que é formato antigo, veio "${linha.detalhe}"`)
})

verificar('montarPlacarG25 sem sessao.jsonl e sem atividade.json sai "– sem dado" em tudo, elegante', () => {
  const linhas = montarPlacarG25({ eventosSessao: [], atividadeJson: null, historicoMd: null, arquivosFases: [] })
  assert(
    linhas.every((l) => l.ok === null),
    'sem nenhuma fonte, toda linha deveria ser "– sem dado" (null), nunca ✗'
  )
  const texto = formatarPlacarG25(linhas)
  assert(!texto.includes('NaN') && !texto.includes('undefined'), 'sem NaN/undefined mesmo sem fonte nenhuma')
  assert(
    texto.includes('sem dado nesta rodada'),
    'o veredito final deveria avisar que faltou dado, sem contar como falha'
  )
})

verificar('buscarFontesDoPlacarG25NaVps recusa sem slug antes de tentar SSH (mesma régua de checarBacklogNaVps)', () => {
  assert(buscarFontesDoPlacarG25NaVps(null, 'laboratorio') === null, 'sem slug deveria devolver null direto')
})

// ---------------------------------------------------------------------------
// G.25 §9 (R4d) — item 3: "nasceu em sonnet", cauda da ponte viva, e o
// "ciclo de review".
// ---------------------------------------------------------------------------

verificar('sessaoNasceuEmSonnet: true quando o evento sessao já chega em claude-sonnet-5', () => {
  const eventos = [{ event: 'sessao', sessionId: 's1', modelo: 'claude-sonnet-5', em: emG25(0) }]
  assert(sessaoNasceuEmSonnet(eventos) === true, 'deveria reconhecer nascimento em sonnet')
  assert(
    sessaoNasceuEmSonnet([{ event: 'sessao', sessionId: 's1', modelo: 'claude-opus-4-5', em: emG25(0) }]) === false,
    'sessão nascida em opus não deveria bater'
  )
  assert(sessaoNasceuEmSonnet([]) === false, 'sem evento sessao nenhum, false')
})

verificar('montarPlacarG25 — "modelo pós-gate": ✓ com "nasceu em sonnet" quando falta o evento modelo{motivo:pos-gate} MAS a sessão já nasceu em sonnet (modo exec-plan)', () => {
  const eventos = [
    { event: 'sessao', sessionId: 'sx', modelo: 'claude-sonnet-5', em: emG25(0) },
    { event: 'turno-fim', sessionId: 'sx', custoUsd: 0.01, em: emG25(5) }
  ]
  assert(modeloPosGateDaSessao(eventos) === null, 'fixture não tem evento modelo{motivo:pos-gate} de propósito')
  const linhas = montarPlacarG25({ eventosSessao: eventos, atividadeJson: null, historicoMd: null, arquivosFases: [] })
  const linha = linhas.find((l) => l.nome === 'modelo pós-gate')
  assert(linha.ok === true, `esperava ✓ (nasceu em sonnet), veio ${JSON.stringify(linha)}`)
  assert(linha.detalhe.includes('nasceu em sonnet'), `detalhe deveria citar "nasceu em sonnet", veio "${linha.detalhe}"`)
})

verificar('completarSessaoComPonteViva: sessao.jsonl arquivado que JÁ termina em processo-fim não muda', () => {
  const arquivados = [
    { event: 'sessao', sessionId: 's1', em: emG25(0) },
    { event: 'processo-fim', code: 0, em: emG25(10) }
  ]
  const resultado = completarSessaoComPonteViva(arquivados, [{ event: 'sessao', sessionId: 's1', em: emG25(0) }])
  assert(resultado === arquivados, 'já tem processo-fim — deveria devolver o MESMO array, sem tocar')
})

verificar('completarSessaoComPonteViva: arquivado parado no meio (sem processo-fim) ganha a cauda do jsonl vivo, da MESMA sessão', () => {
  const arquivados = [
    { event: 'sessao', sessionId: 's1', em: emG25(0) }
    // parou aqui — sem aviso, turno-fim nem processo-fim (arquivarPasta correu ANTES deles)
  ]
  const vivo = [
    { event: 'sessao', sessionId: 's1', em: emG25(0) },
    { event: 'aviso', tipo: 'concluida', boletim: { custoTempo: 'US$ 0,01 em 1min' }, em: emG25(5) },
    { event: 'turno-fim', sessionId: 's1', custoUsd: 0.01, em: emG25(6) },
    { event: 'processo-fim', code: 0, em: emG25(7) }
  ]
  const completo = completarSessaoComPonteViva(arquivados, vivo)
  assert(completo.length === 4, `esperava 4 eventos (1 arquivado + 3 novos), veio ${completo.length}`)
  assert(completo.some((e) => e.event === 'turno-fim'), 'deveria ter ganhado o turno-fim')
  assert(completo.some((e) => e.event === 'processo-fim'), 'deveria ter ganhado o processo-fim')
})

verificar('completarSessaoComPonteViva: NÃO vaza eventos de uma atividade SEGUINTE que já escreveu na mesma chave (sessionId diferente)', () => {
  const arquivados = [{ event: 'sessao', sessionId: 'atividade-velha', em: emG25(0) }]
  const vivo = [
    { event: 'sessao', sessionId: 'atividade-velha', em: emG25(0) },
    { event: 'turno-fim', sessionId: 'atividade-velha', custoUsd: 0.01, em: emG25(5) },
    { event: 'processo-fim', code: 0, em: emG25(6) },
    // A atividade SEGUINTE já começou a escrever na mesma chave por projeto.
    { event: 'sessao', sessionId: 'atividade-nova', em: emG25(20) },
    { event: 'ferramenta-inicio', nome: 'mcp__arquiteta__iniciar_atividade', input: {}, em: emG25(21) }
  ]
  const completo = completarSessaoComPonteViva(arquivados, vivo)
  assert(
    !completo.some((e) => e.sessionId === 'atividade-nova' || e.input?.numero !== undefined),
    'não deveria ter pego nada da atividade seguinte'
  )
  assert(completo.some((e) => e.event === 'turno-fim'), 'deveria ter pego o turno-fim da atividade certa')
})

verificar('completarSessaoComPonteViva: sem sessionId no arquivado, ou sem jsonl vivo, devolve o arquivado sem mudar', () => {
  const semSessionId = [{ event: 'aviso', tipo: 'concluida', em: emG25(0) }]
  assert(completarSessaoComPonteViva(semSessionId, [{ event: 'sessao', em: emG25(0) }]) === semSessionId)
  const comSessionId = [{ event: 'sessao', sessionId: 's1', em: emG25(0) }]
  assert(completarSessaoComPonteViva(comSessionId, []) === comSessionId, 'sem jsonl vivo, devolve o arquivado')
  assert(completarSessaoComPonteViva([], [{ event: 'sessao', em: emG25(0) }]).length === 0, 'sem arquivado, [] fica []')
})

verificar('cicloDeReviewMs: do fim da última fase NUMERADA até o boletim de conclusão', () => {
  const eventos = ordenarSessaoPorEm([
    { event: 'sessao', sessionId: 's1', em: emG25(0) },
    { event: 'fase-fim', fase: 1, em: emG25(10) },
    { event: 'fase-fim', fase: 2, em: emG25(40) }, // a ÚLTIMA fase numerada — o ciclo começa aqui
    { event: 'fase-fim', em: emG25(80) }, // review de fase/final, SEM `fase` — não conta como "fase do plano"
    { event: 'aviso', tipo: 'concluida', boletim: { custoTempo: 'x' }, em: emG25(400) }
  ])
  const ms = cicloDeReviewMs(eventos)
  assert(ms === (400 - 40) * 1000, `esperava ${(400 - 40) * 1000}ms, veio ${ms}`)
})

verificar('cicloDeReviewMs: sem boletim, cai para o ferramenta-inicio de concluir_atividade/cancelar_atividade', () => {
  const eventos = ordenarSessaoPorEm([
    { event: 'fase-fim', fase: 1, em: emG25(10) },
    { event: 'ferramenta-inicio', nome: 'mcp__arquiteta__cancelar_atividade', input: {}, em: emG25(70) }
  ])
  assert(cicloDeReviewMs(eventos) === 60000, `esperava 60000ms, veio ${cicloDeReviewMs(eventos)}`)
})

verificar('cicloDeReviewMs: null sem fase numerada fechada, ou sem conclusão nesta sessão', () => {
  assert(cicloDeReviewMs(ordenarSessaoPorEm([{ event: 'sessao', em: emG25(0) }])) === null, 'sem fase-fim numerado')
  assert(
    cicloDeReviewMs(ordenarSessaoPorEm([{ event: 'fase-fim', fase: 1, em: emG25(10) }])) === null,
    'sem conclusão nesta sessão'
  )
})

verificar('montarPlacarG25 — linha nova "ciclo de review": ✓ abaixo de 6min, ✗ acima, com a fixture G.25', () => {
  const fontes = {
    origemSessao: 'backlog',
    eventosSessao: parseJsonlSolto(SESSAO_JSONL_TEXTO_G25),
    atividadeJson: ATIVIDADE_JSON_G25,
    historicoMd: HISTORICO_MD_G25,
    arquivosFases: ['review-1.md', 'fase-1.diff']
  }
  const linhas = montarPlacarG25(fontes)
  const linha = linhas.find((l) => l.nome === 'ciclo de review')
  assert(linha, 'esperava a linha "ciclo de review" no placar')
  // Fixture: última fase numerada fecha em emG25(40), boletim em emG25(76) — 36s, bem abaixo de 6min.
  assert(linha.ok === true, `esperava ✓ (36s « 6min), veio ${JSON.stringify(linha)}`)
  assert(linha.detalhe.includes('min'), 'detalhe deveria trazer os minutos')

  // Acima do alvo: empurra o boletim para 10 minutos depois da última fase.
  const eventosLentos = ordenarSessaoPorEm(parseJsonlSolto(SESSAO_JSONL_TEXTO_G25)).map((e) =>
    e.event === 'aviso' ? { ...e, em: new Date(Date.parse(e.em) + 10 * 60_000).toISOString() } : e
  )
  const linhasLentas = montarPlacarG25({ ...fontes, eventosSessao: eventosLentos })
  const linhaLenta = linhasLentas.find((l) => l.nome === 'ciclo de review')
  assert(linhaLenta.ok === false, `esperava ✗ (>6min), veio ${JSON.stringify(linhaLenta)}`)
})

// ---------------------------------------------------------------------------
// G.27 §6 — "recusas de ferramenta": o placar lê `ferramenta-resultado` com
// `ok: false` (o novo evento da ponte) e mostra a contagem mais os nomes.
// ---------------------------------------------------------------------------

verificar('recusasDeFerramenta: zero recusas quando não há evento ferramenta-resultado com ok:false', () => {
  const r = recusasDeFerramenta([
    { event: 'ferramenta-resultado', nome: 'mcp__arquiteta__marcar_fase', ok: true, ms: 10, em: emG25(0) }
  ])
  assert(r.total === 0 && r.nomes.length === 0, `esperava zero recusas, veio ${JSON.stringify(r)}`)
})

verificar('recusasDeFerramenta: conta ok:false e devolve os nomes CURTOS distintos, sem repetir', () => {
  const r = recusasDeFerramenta([
    { event: 'ferramenta-resultado', nome: 'mcp__arquiteta__executar_fase', ok: false, ms: 5, em: emG25(0) },
    { event: 'ferramenta-resultado', nome: 'mcp__arquiteta__marcar_fase', ok: true, ms: 5, em: emG25(1) },
    { event: 'ferramenta-resultado', nome: 'mcp__arquiteta__executar_fase', ok: false, ms: 5, em: emG25(2) },
    { event: 'ferramenta-resultado', nome: 'mcp__arquiteta__observar_projeto', ok: false, ms: 5, em: emG25(3) }
  ])
  assert(r.total === 3, `esperava 3 recusas, veio ${r.total}`)
  assert(
    JSON.stringify(r.nomes) === JSON.stringify(['executar_fase', 'observar_projeto']),
    `esperava nomes curtos e distintos (ordenados), veio ${JSON.stringify(r.nomes)}`
  )
})

verificar(
  'contarReviewFinalPorTipo: G.25 §10 item 7 — separa REAL de SÍNTESE, "real" nunca conta a síntese',
  () => {
    const soUmReal = contarReviewFinalPorTipo([
      { event: 'ferramenta-inicio', nome: 'mcp__arquiteta__revisar_mudanca', input: { tipo: 'final' }, em: emG25(0) }
    ])
    assert(
      soUmReal.total === 1 && soUmReal.sintese === 0 && soUmReal.real === 1,
      `1 chamada final, sem síntese: esperava {total:1,sintese:0,real:1}, veio ${JSON.stringify(soUmReal)}`
    )

    // O caso do achado (rodada 4d, "buscar 2"): um final REAL + um SEGUNDO
    // final que virou síntese (G.25 §9) — antes contava "2 chamadas tipo=final"
    // e acusava a atividade de ter rodado dois reviews de verdade.
    const realMaisSintese = contarReviewFinalPorTipo([
      { event: 'ferramenta-inicio', nome: 'mcp__arquiteta__revisar_mudanca', input: { tipo: 'final' }, em: emG25(0) },
      { event: 'ferramenta-inicio', nome: 'mcp__arquiteta__revisar_mudanca', input: { tipo: 'final' }, em: emG25(30) },
      { event: 'review-fundo', estado: 'sintese', em: emG25(31) }
    ])
    assert(
      realMaisSintese.total === 2 && realMaisSintese.sintese === 1 && realMaisSintese.real === 1,
      `1 real + 1 síntese: esperava {total:2,sintese:1,real:1}, veio ${JSON.stringify(realMaisSintese)}`
    )

    // review-fundo de PARCIAL (estado 'concluido'/'iniciado'/'erro'/'coberto')
    // não é síntese — não pode contar como se fosse.
    const comParcialConcluido = contarReviewFinalPorTipo([
      { event: 'ferramenta-inicio', nome: 'mcp__arquiteta__revisar_mudanca', input: { tipo: 'final' }, em: emG25(0) },
      { event: 'review-fundo', estado: 'concluido', fase: 1, em: emG25(1) }
    ])
    assert(
      comParcialConcluido.sintese === 0 && comParcialConcluido.real === 1,
      `review-fundo de parcial não deveria contar como síntese, veio ${JSON.stringify(comParcialConcluido)}`
    )
  }
)

verificar('montarPlacarG25 — "review final" com uma síntese: "1 real + 1 síntese", ✓ (alvo é 1 REAL, não 1 total)', () => {
  const fontes = {
    origemSessao: 'backlog',
    eventosSessao: parseJsonlSolto(SESSAO_JSONL_TEXTO_G25),
    atividadeJson: ATIVIDADE_JSON_G25,
    historicoMd: HISTORICO_MD_G25,
    arquivosFases: ['review-1.md', 'fase-1.diff']
  }
  // A fixture G.25 tem exatamente 1 revisar_mudanca(final) — acrescenta um
  // SEGUNDO final que virou síntese, o cenário real da rodada 4d ("buscar 2").
  const comSintese = [
    ...ordenarSessaoPorEm(parseJsonlSolto(SESSAO_JSONL_TEXTO_G25)),
    { event: 'ferramenta-inicio', toolUseId: 'sintese-1', nome: 'mcp__arquiteta__revisar_mudanca', input: { tipo: 'final' }, em: emG25(200) },
    { event: 'review-fundo', estado: 'sintese', em: emG25(201) }
  ]
  const linhas = montarPlacarG25({ ...fontes, eventosSessao: comSintese })
  const linha = linhas.find((l) => l.nome === 'review final')
  assert(linha, 'esperava a linha "review final" no placar')
  assert(linha.ok === true, `1 real + 1 síntese ainda é ✓ (alvo é 1 REAL), veio ${JSON.stringify(linha)}`)
  assert(
    linha.detalhe.includes('1 real') && linha.detalhe.includes('1 síntese'),
    `detalhe deveria citar "1 real" e "1 síntese", veio "${linha.detalhe}"`
  )
})

verificar('montarPlacarG25 — linha nova "recusas de ferramenta": ✓ com zero recusas, ✗ com alguma, nomes no detalhe', () => {
  const fontes = {
    origemSessao: 'backlog',
    eventosSessao: parseJsonlSolto(SESSAO_JSONL_TEXTO_G25),
    atividadeJson: ATIVIDADE_JSON_G25,
    historicoMd: HISTORICO_MD_G25,
    arquivosFases: ['review-1.md', 'fase-1.diff']
  }
  const linhas = montarPlacarG25(fontes)
  const linha = linhas.find((l) => l.nome === 'recusas de ferramenta')
  assert(linha, 'esperava a linha "recusas de ferramenta" no placar')
  // A fixture G.25 não tem evento ferramenta-resultado nenhum — zero recusas, ✓.
  assert(linha.ok === true, `sem ferramenta-resultado nenhum, esperava ✓, veio ${JSON.stringify(linha)}`)
  assert(linha.detalhe.includes('0'), 'detalhe deveria citar 0 recusas')

  const comRecusa = [
    ...ordenarSessaoPorEm(parseJsonlSolto(SESSAO_JSONL_TEXTO_G25)),
    { event: 'ferramenta-resultado', nome: 'mcp__arquiteta__executar_fase', ok: false, ms: 5, em: emG25(41) }
  ]
  const linhasComRecusa = montarPlacarG25({ ...fontes, eventosSessao: comRecusa })
  const linhaComRecusa = linhasComRecusa.find((l) => l.nome === 'recusas de ferramenta')
  assert(linhaComRecusa.ok === false, `com uma recusa, esperava ✗, veio ${JSON.stringify(linhaComRecusa)}`)
  assert(linhaComRecusa.detalhe.includes('executar_fase'), `detalhe deveria citar o nome, veio "${linhaComRecusa.detalhe}"`)
})

// ---------------------------------------------------------------------------

if (falhou > 0) {
  console.log(`\nFALHOU: ${falhou} caso(s)`)
  process.exit(1)
}
console.log(
  '\nOK: Δ da tabela corretos, o fluxo completo (com reprovação + plano refeito) dá os 12 itens do roteiro ✓, ' +
    'frase do banco sem gate na tela dá os ✗ certos sem apagar o que já bateu antes, log vazio e apelido errado saem elegantes, ' +
    'a checagem da VPS recusa sem slug antes de abrir SSH, "plano refeito" e "review final" não dependem mais de evento/estado ' +
    'algum específico (G.17 §H), desvioRelogioMsDoLog corrige o atraso da frase do gate quando a VPS está adiantada, ' +
    'e o placar G.25 (seção (d)) bate a decomposição e as 13 medidas de cabeça contra uma fixture sintética, com "sem dado" ' +
    'elegante quando a fonte não existe.'
)
