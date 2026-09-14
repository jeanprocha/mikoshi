#!/usr/bin/env node
/**
 * TESTE SECO de `ponte/indice.mjs` (G.28 E8,
 * docs/G28-EVOLUCAO-DO-FLUXO-DA-ARQUITETA.md §3/§6) — projeta um
 * `sessao.jsonl` sintético (molde do fixture G.25 de
 * `scripts/testar-validar-fluxo.mjs`) num banco `node:sqlite` temporário e
 * prova:
 *  1. cada tabela recebe as linhas certas a partir dos eventos certos;
 *  2. IDEMPOTÊNCIA — projetar o MESMO evento (ou reprojetar o MESMO
 *     arquivo) duas vezes produz as MESMAS linhas, nunca duplicatas;
 *  3. as cinco consultas prontas (`perguntas-abertas`, `atividade`,
 *     `custo-por-projeto`, `fases-lentas`, `placar`) devolvem o que o
 *     fixture prevê.
 *
 * Rode com `npm run test:indice`.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import {
  abrirIndice,
  consultarAtividade,
  consultarCustoPorProjeto,
  consultarFasesLentas,
  consultarPerguntasAbertas,
  consultarPlacar,
  projetarEvento,
  registrarNotaJuiz,
  reprojetarArquivo,
  reprojetarIndice
} from '../ponte/indice.mjs'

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

// ---------------------------------------------------------------------------
// Fixture — mesmo molde do G.25 em testar-validar-fluxo.mjs: sessao, gate
// (pergunta→resposta, espera=5s), executar_fase→fase-fim (executor=30s),
// teste-da-fase, marcar_fase, modelo pós-gate, revisar_mudanca final→texto
// achado→fase-fim (review=20s), consolidar, turno-fim, aviso concluída.
// Duas atividades, dois projetos, para custo-por-projeto/fases-lentas terem
// o que comparar; uma terceira atividade fica com a pergunta do gate SEM
// resposta, para perguntas-abertas ter o que achar.
// ---------------------------------------------------------------------------

const BASE = Date.parse('2026-09-14T10:00:00.000Z')
function em(offsetSeg) {
  return new Date(BASE + offsetSeg * 1000).toISOString()
}

function eventosAtividade({ slug, apelido, numeroFase, duracaoExecutorSeg, respondida }) {
  const t0 = 0
  const eventos = [
    { event: 'sessao', sessionId: `s-${slug}`, modelo: 'claude-opus-4', em: em(t0) },
    {
      event: 'atividade',
      resumo: {
        projeto: apelido,
        titulo: `atividade ${slug}`,
        estado: 'executando',
        slug,
        fases: [{ numero: numeroFase, nome: `Fase ${numeroFase}`, estado: 'em-curso', tentativa: 1 }],
        custoTotalUsd: 0.01
      },
      em: em(t0 + 1)
    },
    { event: 'pergunta', id: `g-${slug}`, tipo: 'gate-plano', em: em(t0 + 1) }
  ]
  if (respondida) {
    eventos.push({ event: 'resposta', id: `g-${slug}`, tipo: 'gate-plano', aprovado: true, em: em(t0 + 6) })
  } else {
    // sem atividade concluída de propósito — fica em `perguntas-abertas`
    return eventos
  }
  eventos.push(
    { event: 'ferramenta-inicio', toolUseId: `t1-${slug}`, nome: 'mcp__arquiteta__executar_fase', input: { numero: numeroFase }, em: em(t0 + 10) },
    { event: 'fase-fim', fase: numeroFase, custoUsd: 0.01, resultado: 'ok', sessionId: `s-${slug}`, em: em(t0 + 10 + duracaoExecutorSeg) },
    { event: 'teste-da-fase', numero: numeroFase, comando: 'npm test', codigo: 0, ms: 1200, em: em(t0 + 11 + duracaoExecutorSeg) },
    {
      event: 'ferramenta-inicio',
      toolUseId: `t2-${slug}`,
      nome: 'mcp__arquiteta__marcar_fase',
      input: { numero: numeroFase, resultado: 'ok', evidencia: 'npm test saiu 0' },
      em: em(t0 + 12 + duracaoExecutorSeg)
    },
    { event: 'modelo', modelo: 'claude-sonnet-5', motivo: 'pos-gate', em: em(t0 + 13 + duracaoExecutorSeg) },
    { event: 'ferramenta-inicio', toolUseId: `t3-${slug}`, nome: 'mcp__arquiteta__revisar_mudanca', input: { tipo: 'final' }, em: em(t0 + 20 + duracaoExecutorSeg) },
    { event: 'texto', texto: 'achado x', tipo: 'achado', em: em(t0 + 25 + duracaoExecutorSeg) },
    { event: 'fase-fim', custoUsd: 0.03, resultado: 'ok', sessionId: `s-${slug}`, em: em(t0 + 40 + duracaoExecutorSeg) },
    { event: 'ferramenta-inicio', toolUseId: `t4-${slug}`, nome: 'mcp__arquiteta__consolidar', input: {}, em: em(t0 + 42 + duracaoExecutorSeg) },
    { event: 'ferramenta-resultado', toolUseId: `t4-${slug}`, nome: 'mcp__arquiteta__consolidar', ok: true, ms: 400, em: em(t0 + 43 + duracaoExecutorSeg) },
    { event: 'turno-fim', sessionId: `s-${slug}`, custoUsd: 0.02, resultado: 'ok', em: em(t0 + 45 + duracaoExecutorSeg) },
    { event: 'aviso', tipo: 'concluida', boletim: { custoTempo: 'x' }, em: em(t0 + 46 + duracaoExecutorSeg) },
    {
      event: 'atividade',
      resumo: {
        projeto: apelido,
        titulo: `atividade ${slug}`,
        estado: 'concluida',
        slug,
        fases: [{ numero: numeroFase, nome: `Fase ${numeroFase}`, estado: 'ok', tentativa: 1 }],
        custoTotalUsd: 0.03
      },
      em: em(t0 + 46 + duracaoExecutorSeg)
    }
  )
  return eventos
}

const EVENTOS_UM = eventosAtividade({ slug: 'g28-um', apelido: 'laboratorio', numeroFase: 1, duracaoExecutorSeg: 30, respondida: true })
const EVENTOS_DOIS = eventosAtividade({ slug: 'g28-dois', apelido: 'laboratorio', numeroFase: 1, duracaoExecutorSeg: 90, respondida: true })
const EVENTOS_DKT = eventosAtividade({ slug: 'g28-dkt', apelido: 'dkt', numeroFase: 1, duracaoExecutorSeg: 10, respondida: true })
const EVENTOS_PENDENTE = eventosAtividade({ slug: 'g28-pendente', apelido: 'laboratorio', numeroFase: 1, duracaoExecutorSeg: 0, respondida: false })

// ---------------------------------------------------------------------------
// (1) projetarEvento — tabelas certas, e IDEMPOTÊNCIA (projetar 2x = igual)
// ---------------------------------------------------------------------------

function bancoTemporario(nome) {
  const caminho = join(tmpdir(), `mikoshi-teste-indice-${nome}-${process.pid}-${Date.now()}.db`)
  for (const f of [caminho, `${caminho}-wal`, `${caminho}-shm`]) rmSync(f, { force: true })
  return caminho
}

function projetarTudo(db, eventos, slug) {
  for (const evento of eventos) {
    // O mesmo rastreio de slug que `criarOuvinteDoIndice` (ponte-arquiteta.mjs)
    // faz ao vivo — aqui simplificado porque cada fixture já tem UM slug fixo.
    projetarEvento(db, slug, evento)
  }
}

verificar('projetarEvento: fase-fim + teste-da-fase + marcar_fase (nome) resultam numa linha certa em `fases`', () => {
  const caminho = bancoTemporario('fases')
  const db = abrirIndice(caminho)
  projetarTudo(db, EVENTOS_UM, 'g28-um')
  const atividade = consultarAtividade(db, 'g28-um')
  assert(atividade !== null, 'atividade deveria existir')
  assert(atividade.fases.length === 1, `esperava 1 fase, veio ${atividade.fases.length}`)
  const fase = atividade.fases[0]
  assert(fase.numero === 1 && fase.tentativa === 1, 'numero/tentativa errados')
  assert(fase.resultado === 'ok', `resultado deveria ser ok, veio ${fase.resultado}`)
  assert(fase.testeCodigo === 0, `testeCodigo deveria ser 0, veio ${fase.testeCodigo}`)
  assert(fase.nome === 'Fase 1', `nome deveria vir do evento atividade, veio ${fase.nome}`)
  assert(fase.custoUsd === 0.01, `custoUsd errado: ${fase.custoUsd}`)
  db.close()
})

verificar('projetarEvento: pergunta+resposta viram uma linha em `perguntas` com respondidaEm/aprovado', () => {
  const caminho = bancoTemporario('perguntas')
  const db = abrirIndice(caminho)
  projetarTudo(db, EVENTOS_UM, 'g28-um')
  const atividade = consultarAtividade(db, 'g28-um')
  assert(atividade.perguntas.length === 1, 'esperava 1 pergunta')
  assert(atividade.perguntas[0].respondidaEm !== null, 'deveria ter respondidaEm')
  assert(atividade.perguntas[0].aprovado === 1, 'aprovado deveria ser 1 (true)')
  db.close()
})

verificar('projetarEvento: revisar_mudanca (final) + fase-fim sem `fase` vira uma linha em `reviews`', () => {
  const caminho = bancoTemporario('reviews')
  const db = abrirIndice(caminho)
  projetarTudo(db, EVENTOS_UM, 'g28-um')
  const atividade = consultarAtividade(db, 'g28-um')
  assert(atividade.reviews.length === 1, `esperava 1 review, veio ${atividade.reviews.length}`)
  assert(atividade.reviews[0].tipo === 'final', 'tipo deveria ser final')
  assert(atividade.reviews[0].fim !== null, 'review deveria estar fechado (fim preenchido)')
  db.close()
})

verificar('projetarEvento: ferramenta-inicio+resultado (consolidar) vira uma linha em `ferramentas` com ok/ms', () => {
  const caminho = bancoTemporario('ferramentas')
  const db = abrirIndice(caminho)
  projetarTudo(db, EVENTOS_UM, 'g28-um')
  // 4 chamadas mcp__arquiteta__ com toolUseId no fixture: executar_fase, marcar_fase, revisar_mudanca, consolidar
  const n = db.prepare("SELECT COUNT(*) as n FROM ferramentas WHERE slug = 'g28-um'").get().n
  assert(n === 4, `esperava 4 linhas em ferramentas, veio ${n}`)
  const consolidar = db
    .prepare("SELECT ok, ms FROM ferramentas WHERE slug = 'g28-um' AND nome = 'mcp__arquiteta__consolidar'")
    .get()
  assert(consolidar.ok === 1, `consolidar deveria ter ok=1 (verdadeiro), veio ${consolidar.ok}`)
  assert(consolidar.ms === 400, `ms do consolidar errado: ${consolidar.ms}`)
  db.close()
})

verificar('projetarEvento: sessoes recebe modelo (pós-gate) e custoUsd (turno-fim)', () => {
  const caminho = bancoTemporario('sessoes')
  const db = abrirIndice(caminho)
  projetarTudo(db, EVENTOS_UM, 'g28-um')
  const atividade = consultarAtividade(db, 'g28-um')
  assert(atividade.sessoes.length === 1, 'esperava 1 sessão')
  assert(atividade.sessoes[0].modelo === 'claude-sonnet-5', `modelo deveria ser sonnet pós-gate, veio ${atividade.sessoes[0].modelo}`)
  assert(atividade.sessoes[0].custoUsd === 0.02, `custoUsd da sessão errado: ${atividade.sessoes[0].custoUsd}`)
  db.close()
})

verificar('IDEMPOTÊNCIA: projetar o mesmo array de eventos DUAS vezes no mesmo banco dá as MESMAS linhas (fases/perguntas/reviews/sessoes/atividades)', () => {
  const caminho = bancoTemporario('idempotencia')
  const db = abrirIndice(caminho)
  projetarTudo(db, EVENTOS_UM, 'g28-um')
  const antes = JSON.stringify(consultarAtividade(db, 'g28-um'))
  const antesFerramentas = db.prepare("SELECT COUNT(*) as n FROM ferramentas WHERE slug = 'g28-um'").get().n

  // Segunda passada — o MESMO array, do início ao fim, de novo.
  projetarTudo(db, EVENTOS_UM, 'g28-um')
  const depois = JSON.stringify(consultarAtividade(db, 'g28-um'))
  const depoisFerramentas = db.prepare("SELECT COUNT(*) as n FROM ferramentas WHERE slug = 'g28-um'").get().n

  assert(antes === depois, 'projetar duas vezes deveria dar exatamente a mesma linha de atividade (fases/perguntas/reviews/sessoes inclusos)')
  assert(antesFerramentas === depoisFerramentas, `ferramentas duplicou: ${antesFerramentas} → ${depoisFerramentas}`)
  assert(depoisFerramentas > 0, 'deveria ter ao menos 1 ferramenta registrada')
  db.close()
})

// ---------------------------------------------------------------------------
// (2) reprojetarArquivo/reprojetarIndice — a partir de arquivos em disco
// ---------------------------------------------------------------------------

const RAIZ_FIXTURE = join(tmpdir(), `mikoshi-teste-indice-arquivos-${process.pid}-${Date.now()}`)
const BACKLOG_DIR = join(RAIZ_FIXTURE, 'backlog')
const ATIVIDADES_DIR = join(RAIZ_FIXTURE, 'atividades')

function escreverFixtureEmDisco() {
  rmSync(RAIZ_FIXTURE, { recursive: true, force: true })
  for (const [slug, eventos] of [
    ['g28-um', EVENTOS_UM],
    ['g28-dois', EVENTOS_DOIS],
    ['g28-dkt', EVENTOS_DKT]
  ]) {
    const pasta = join(BACKLOG_DIR, slug)
    mkdirSync(pasta, { recursive: true })
    // CRLF de propósito — o jsonl atravessa Windows↔VPS (mesma prova de
    // testar-validar-fluxo.mjs: `parseJsonlSolto`/aqui `linhasJsonl` tem
    // que tolerar).
    writeFileSync(join(pasta, 'sessao.jsonl'), eventos.map((e) => JSON.stringify(e)).join('\r\n') + '\r\n')
  }
  // g28-pendente fica em `atividades/` (ainda aberta — nunca concluiu).
  const pastaPendente = join(ATIVIDADES_DIR, 'g28-pendente')
  mkdirSync(pastaPendente, { recursive: true })
  writeFileSync(join(pastaPendente, 'sessao.jsonl'), EVENTOS_PENDENTE.map((e) => JSON.stringify(e)).join('\n') + '\n')
}

verificar('reprojetarArquivo lê um sessao.jsonl com CRLF e projeta pelo slug = nome da pasta', () => {
  escreverFixtureEmDisco()
  const caminho = bancoTemporario('reprojetar-arquivo')
  const db = abrirIndice(caminho)
  const n = reprojetarArquivo(db, 'g28-um', join(BACKLOG_DIR, 'g28-um', 'sessao.jsonl'))
  assert(n === EVENTOS_UM.length, `esperava ${EVENTOS_UM.length} eventos lidos, veio ${n}`)
  const atividade = consultarAtividade(db, 'g28-um')
  assert(atividade !== null && atividade.estado === 'concluida', 'atividade deveria existir e estar concluída')
  db.close()
})

verificar('reprojetarIndice varre backlog/ e atividades/, e é IDEMPOTENTE (rodar duas vezes = mesmas linhas)', () => {
  const caminho = bancoTemporario('reprojetar-indice')
  const db = abrirIndice(caminho)
  const r1 = reprojetarIndice(db, { backlogDir: BACKLOG_DIR, atividadesDir: ATIVIDADES_DIR })
  assert(r1.totalArquivos === 4, `esperava 4 arquivos (3 em backlog + 1 em atividades), veio ${r1.totalArquivos}`)
  const antes = JSON.stringify([
    consultarAtividade(db, 'g28-um'),
    consultarAtividade(db, 'g28-dois'),
    consultarAtividade(db, 'g28-dkt'),
    consultarAtividade(db, 'g28-pendente')
  ])

  const r2 = reprojetarIndice(db, { backlogDir: BACKLOG_DIR, atividadesDir: ATIVIDADES_DIR })
  assert(r2.totalArquivos === r1.totalArquivos, 'segunda reprojeção deveria achar os mesmos arquivos')
  const depois = JSON.stringify([
    consultarAtividade(db, 'g28-um'),
    consultarAtividade(db, 'g28-dois'),
    consultarAtividade(db, 'g28-dkt'),
    consultarAtividade(db, 'g28-pendente')
  ])
  assert(antes === depois, 'reprojetar duas vezes sobre os mesmos arquivos deveria dar exatamente as mesmas linhas')
  db.close()
})

// ---------------------------------------------------------------------------
// (3) as cinco consultas
// ---------------------------------------------------------------------------

let dbConsultas
verificar('prepara o banco das consultas (reprojeta a fixture inteira uma vez)', () => {
  escreverFixtureEmDisco()
  const caminho = bancoTemporario('consultas')
  dbConsultas = abrirIndice(caminho)
  const r = reprojetarIndice(dbConsultas, { backlogDir: BACKLOG_DIR, atividadesDir: ATIVIDADES_DIR })
  assert(r.totalArquivos === 4, 'preparo da fixture falhou')
})

verificar('consulta "perguntas-abertas": só a de g28-pendente, sem respondidaEm', () => {
  const abertas = consultarPerguntasAbertas(dbConsultas)
  assert(abertas.length === 1, `esperava 1 pergunta aberta, veio ${abertas.length}: ${JSON.stringify(abertas)}`)
  assert(abertas[0].slug === 'g28-pendente', `esperava g28-pendente, veio ${abertas[0].slug}`)
})

verificar('consulta "atividade <slug>": traz atividade + fases + perguntas + reviews + sessoes juntos', () => {
  const a = consultarAtividade(dbConsultas, 'g28-dkt')
  assert(a.apelido === 'dkt' && a.estado === 'concluida', 'campos básicos errados')
  assert(a.fases.length === 1 && a.perguntas.length === 1 && a.reviews.length === 1 && a.sessoes.length === 1, 'alguma sub-tabela vazia')
  assert(consultarAtividade(dbConsultas, 'não-existe') === null, 'slug inexistente deveria devolver null')
})

verificar('consulta "custo-por-projeto": agrupa laboratorio (2 atividades) e dkt (1), soma custoTotalUsd', () => {
  const linhas = consultarCustoPorProjeto(dbConsultas, 3650)
  const lab = linhas.find((l) => l.apelido === 'laboratorio')
  const dkt = linhas.find((l) => l.apelido === 'dkt')
  assert(lab && lab.atividades === 3, `laboratorio deveria ter 3 atividades (g28-um, g28-dois, g28-pendente), veio ${lab?.atividades}`)
  assert(dkt && dkt.atividades === 1, `dkt deveria ter 1 atividade, veio ${dkt?.atividades}`)
  assert(Math.abs(dkt.custoTotalUsd - 0.03) < 1e-9, `custo do dkt errado: ${dkt.custoTotalUsd}`)
})

verificar('consulta "fases-lentas": g28-dois (executor 90s) vem antes de g28-dkt (executor 10s)', () => {
  const lentas = consultarFasesLentas(dbConsultas, 10)
  const doisIdx = lentas.findIndex((f) => f.slug === 'g28-dois')
  const dktIdx = lentas.findIndex((f) => f.slug === 'g28-dkt')
  assert(doisIdx !== -1 && dktIdx !== -1, 'as duas fases deveriam aparecer')
  assert(doisIdx < dktIdx, 'g28-dois (fase mais longa) deveria vir antes de g28-dkt na lista ordenada por duração')
})

verificar('consulta "placar <slug>": tempo total/decomposição/custo batem com a fixture; slug inexistente devolve null', () => {
  const linhas = consultarPlacar(dbConsultas, 'g28-um')
  assert(Array.isArray(linhas) && linhas.length === 15, `esperava 15 linhas, veio ${linhas?.length}`)
  const porNome = Object.fromEntries(linhas.map((l) => [l.nome, l]))
  assert(porNome['custo'].ok === true, 'linha de custo deveria ser ok (atividade tem custoTotalUsd)')
  assert(porNome['review final'].ok === true, 'review final deveria ser ok (1 chamada tipo=final)')
  assert(porNome['recusas de ferramenta'].ok === true, 'sem recusas na fixture, deveria ser ok')
  assert(porNome['caracteres gerados pela Arquiteta'].ok === null, 'linha que depende de texto deveria sair "– sem dado" (ok null)')
  assert(consultarPlacar(dbConsultas, 'não-existe') === null, 'slug inexistente deveria devolver null')
})

verificar('registrarNotaJuiz grava em atividades.juizNota e rejeita nota fora de 0–10', () => {
  registrarNotaJuiz(dbConsultas, 'g28-um', 7.5)
  assert(consultarAtividade(dbConsultas, 'g28-um').juizNota === 7.5, 'nota válida deveria ter sido gravada')
  registrarNotaJuiz(dbConsultas, 'g28-um', 15)
  assert(consultarAtividade(dbConsultas, 'g28-um').juizNota === 7.5, 'nota fora de 0–10 não deveria substituir a válida')
  dbConsultas.close()
})

// ---------------------------------------------------------------------------
console.log('')
if (falhou > 0) {
  console.log(`FALHOU: ${falhou} verificação(ões) com erro`)
  process.exit(1)
} else {
  console.log('OK: indice.mjs projeta, é idempotente, e as cinco consultas batem com a fixture')
}
