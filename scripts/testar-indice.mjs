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

// 25/10, primeira prova de tela da REIN: cada observar_projeto/consultar_ambiente aparece DUAS vezes no log — o do stream do SDK
// (nome "mcp__arquiteta__…", com toolUseId) e o eco do handler (nome curto, `detalhe: true`, sem toolUseId, que a tela usa para
// mostrar a ferramenta e a saída). O índice só conta o primeiro: o eco não tem toolUseId e não pode virar uma segunda linha.
verificar('projetarEvento: o eco do handler (detalhe:true, sem toolUseId) não vira segunda linha em `ferramentas`', () => {
  const caminho = bancoTemporario('eco')
  const db = abrirIndice(caminho)
  const slug = 'eco-dobro'
  const base = Date.parse('2026-10-25T11:47:49.000Z')
  const em = (ms) => new Date(base + ms).toISOString()
  const eventos = [
    { event: 'ferramenta-inicio', toolUseId: 'tu-obs-1', nome: 'mcp__arquiteta__observar_projeto', ator: 'arquiteta', input: { objetivo: 'x' }, em: em(0) },
    { event: 'ferramenta-inicio', ator: 'arquiteta', detalhe: true, nome: 'observar_projeto', input: { objetivo: 'x' }, em: em(12) },
    { event: 'ferramenta-fim', ator: 'arquiteta', detalhe: true, saida: 'ok', erro: false, em: em(3000) },
    { event: 'ferramenta-resultado', toolUseId: 'tu-obs-1', nome: 'mcp__arquiteta__observar_projeto', ok: true, ms: 3000, em: em(3001) }
  ]
  projetarTudo(db, eventos, slug)
  const n = db.prepare('SELECT COUNT(*) as n FROM ferramentas WHERE slug = ?').get(slug).n
  const nomes = db.prepare('SELECT nome FROM ferramentas WHERE slug = ?').all(slug).map((r) => r.nome)
  assert(n === 1 && nomes[0] === 'mcp__arquiteta__observar_projeto', `esperava 1 linha (a do stream), veio ${n}: ${JSON.stringify(nomes)}`)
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

// ---------------------------------------------------------------------------
// G.25 §10 item 6 (rodada 4d) — estado na conclusão, quando o `atividade`
// da conclusão vem com `resumo: null` (o comportamento REAL: depois de
// concluir/cancelar, `AtividadeService` não tem mais atividade ativa para
// descrever). O fixture acima (EVENTOS_UM etc.) usa um `resumo` completo no
// evento final — não é o caso real, e não pegava o bug.
// ---------------------------------------------------------------------------

verificar(
  'projetarEvento: atividade+resumo:null na conclusão NÃO deixa "estado" travado — o evento "aviso" (tipo=concluida) projeta',
  () => {
    const caminho = bancoTemporario('estado-final-aviso')
    const db = abrirIndice(caminho)
    projetarEvento(db, 'g25-final-a', { event: 'sessao', sessionId: 's-a', modelo: 'claude-opus-4', em: em(0) })
    projetarEvento(db, 'g25-final-a', {
      event: 'atividade',
      resumo: { projeto: 'laboratorio', titulo: 'x', estado: 'executando', slug: 'g25-final-a', fases: [], custoTotalUsd: 0 },
      em: em(1)
    })
    // A conclusão de verdade: "aviso" estruturado, seguido do "atividade" que
    // SEMPRE vem com resumo:null depois de fechar (nada mais para descrever).
    projetarEvento(db, 'g25-final-a', { event: 'aviso', tipo: 'concluida', em: em(50) })
    projetarEvento(db, 'g25-final-a', { event: 'atividade', resumo: null, em: em(50) })

    const linha = db.prepare('SELECT estado, concluidaEm FROM atividades WHERE slug = ?').get('g25-final-a')
    assert(linha?.estado === 'concluida', `estado deveria ser "concluida", veio ${JSON.stringify(linha)}`)
    assert(linha?.concluidaEm === em(50), `concluidaEm deveria ser o "em" do aviso, veio ${linha?.concluidaEm}`)
    db.close()
  }
)

verificar(
  'projetarEvento: "cancelada" pelo aviso também projeta estado (o mesmo defeito só cobria "concluida")',
  () => {
    const caminho = bancoTemporario('estado-final-aviso-cancelada')
    const db = abrirIndice(caminho)
    projetarEvento(db, 'g25-final-b', { event: 'sessao', sessionId: 's-b', modelo: 'claude-opus-4', em: em(0) })
    projetarEvento(db, 'g25-final-b', { event: 'aviso', tipo: 'cancelada', em: em(20) })
    projetarEvento(db, 'g25-final-b', { event: 'atividade', resumo: null, em: em(20) })

    const linha = db.prepare('SELECT estado FROM atividades WHERE slug = ?').get('g25-final-b')
    assert(linha?.estado === 'cancelada', `estado deveria ser "cancelada", veio ${JSON.stringify(linha)}`)
    db.close()
  }
)

verificar(
  'projetarEvento: sem "aviso" nenhum, o par ferramenta-inicio/ferramenta-resultado (ok=true) de concluir_atividade projeta o estado sozinho',
  () => {
    const caminho = bancoTemporario('estado-final-ferramenta')
    const db = abrirIndice(caminho)
    projetarEvento(db, 'g25-final-c', { event: 'sessao', sessionId: 's-c', modelo: 'claude-opus-4', em: em(0) })
    projetarEvento(db, 'g25-final-c', {
      event: 'ferramenta-inicio',
      toolUseId: 't-c',
      nome: 'mcp__arquiteta__concluir_atividade',
      input: {},
      em: em(30)
    })
    projetarEvento(db, 'g25-final-c', {
      event: 'ferramenta-resultado',
      toolUseId: 't-c',
      nome: 'mcp__arquiteta__concluir_atividade',
      ok: true,
      ms: 20,
      em: em(31)
    })
    projetarEvento(db, 'g25-final-c', { event: 'atividade', resumo: null, em: em(31) })

    const linha = db.prepare('SELECT estado FROM atividades WHERE slug = ?').get('g25-final-c')
    assert(linha?.estado === 'concluida', `estado deveria ser "concluida" pelo par ferramenta-inicio/resultado, veio ${JSON.stringify(linha)}`)
    db.close()
  }
)

verificar(
  'projetarEvento: concluir_atividade RECUSADA (ok=false) não projeta estado — só ok=true conta como conclusão de verdade',
  () => {
    const caminho = bancoTemporario('estado-final-ferramenta-recusa')
    const db = abrirIndice(caminho)
    projetarEvento(db, 'g25-final-d', { event: 'sessao', sessionId: 's-d', modelo: 'claude-opus-4', em: em(0) })
    projetarEvento(db, 'g25-final-d', {
      event: 'ferramenta-inicio',
      toolUseId: 't-d',
      nome: 'mcp__arquiteta__concluir_atividade',
      input: {},
      em: em(30)
    })
    projetarEvento(db, 'g25-final-d', {
      event: 'ferramenta-resultado',
      toolUseId: 't-d',
      nome: 'mcp__arquiteta__concluir_atividade',
      ok: false,
      ms: 5,
      em: em(31)
    })

    const linha = db.prepare('SELECT estado FROM atividades WHERE slug = ?').get('g25-final-d')
    assert(linha?.estado !== 'concluida', `uma recusa (ok=false) não deveria marcar "concluida", veio ${JSON.stringify(linha)}`)
    db.close()
  }
)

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

verificar(
  'reprojetarIndice relê atividade.json.juiz.nota da mesma pasta e projeta em juizNota (G.25 §13 rodada 4g item 5, ajuste) — sem isso, reprojetar zerava a nota do juiz de trajetória',
  () => {
    const raizJuiz = join(tmpdir(), `mikoshi-teste-indice-juiz-${process.pid}-${Date.now()}`)
    const backlogJuiz = join(raizJuiz, 'backlog')
    rmSync(raizJuiz, { recursive: true, force: true })

    const pastaComNota = join(backlogJuiz, 'g25-juiz-com-nota')
    mkdirSync(pastaComNota, { recursive: true })
    writeFileSync(
      join(pastaComNota, 'sessao.jsonl'),
      JSON.stringify({
        event: 'atividade',
        resumo: { projeto: 'laboratorio', titulo: 'x', estado: 'concluida', slug: 'g25-juiz-com-nota' },
        em: em(0)
      }) + '\n',
      'utf8'
    )
    writeFileSync(
      join(pastaComNota, 'atividade.json'),
      JSON.stringify({ slug: 'g25-juiz-com-nota', estado: 'concluida', juiz: { nota: 8.5, dimensoes: {}, em: em(1) } }),
      'utf8'
    )

    const pastaSemJuiz = join(backlogJuiz, 'g25-juiz-sem-nota')
    mkdirSync(pastaSemJuiz, { recursive: true })
    writeFileSync(
      join(pastaSemJuiz, 'sessao.jsonl'),
      JSON.stringify({
        event: 'atividade',
        resumo: { projeto: 'laboratorio', titulo: 'y', estado: 'concluida', slug: 'g25-juiz-sem-nota' },
        em: em(0)
      }) + '\n',
      'utf8'
    )
    writeFileSync(join(pastaSemJuiz, 'atividade.json'), JSON.stringify({ slug: 'g25-juiz-sem-nota', estado: 'concluida' }), 'utf8')

    const caminhoDb = bancoTemporario('reprojetar-juiz')
    const db = abrirIndice(caminhoDb)
    const r = reprojetarIndice(db, { backlogDir: backlogJuiz, atividadesDir: null })
    assert(r.totalArquivos === 2, `esperava 2 arquivos, veio ${r.totalArquivos}`)

    const comNota = consultarAtividade(db, 'g25-juiz-com-nota')
    assert(comNota?.juizNota === 8.5, `esperava juizNota = 8.5 vindo de atividade.json, veio ${comNota?.juizNota}`)

    const semNota = consultarAtividade(db, 'g25-juiz-sem-nota')
    assert(semNota?.juizNota === null, `atividade.json sem "juiz" não deveria gravar nota, veio ${semNota?.juizNota}`)

    // IDEMPOTÊNCIA — reprojetar de novo (o caso real: indice.db apagado e
    // reconstruído a partir dos jsonls arquivados) mantém a mesma nota, não
    // some.
    reprojetarIndice(db, { backlogDir: backlogJuiz, atividadesDir: null })
    assert(
      consultarAtividade(db, 'g25-juiz-com-nota').juizNota === 8.5,
      'reprojetar de novo deveria manter a mesma nota, não zerar'
    )

    db.close()
    rmSync(raizJuiz, { recursive: true, force: true })
  }
)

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

verificar(
  'consulta "placar": G.25 §10 item 7 — "teste da fase" conta por FASE, não por tentativa (2 tentativas com teste = 1 de 1)',
  () => {
    const caminho = bancoTemporario('placar-teste-por-fase')
    const db = abrirIndice(caminho)
    const slug = 'g25-teste-por-fase'
    projetarEvento(db, slug, { event: 'sessao', sessionId: 's-x', modelo: 'claude-opus-4', em: em(0) })
    projetarEvento(db, slug, {
      event: 'atividade',
      resumo: {
        projeto: 'laboratorio',
        titulo: 'x',
        estado: 'executando',
        slug,
        fases: [{ numero: 1, nome: 'Fase 1', estado: 'ok', tentativa: 2 }],
        custoTotalUsd: 0
      },
      em: em(1)
    })
    // Tentativa 1: falhou, mas o teste ainda rodou (evidência do defeito).
    projetarEvento(db, slug, { event: 'ferramenta-inicio', toolUseId: 't1', nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 }, em: em(10) })
    projetarEvento(db, slug, { event: 'fase-fim', fase: 1, resultado: 'falhou', sessionId: 's-x', em: em(20) })
    projetarEvento(db, slug, { event: 'teste-da-fase', numero: 1, comando: 'npm test', codigo: 1, ms: 500, em: em(21) })
    // Tentativa 2: passou, com teste de novo — mesma fase, número IGUAL.
    projetarEvento(db, slug, { event: 'ferramenta-inicio', toolUseId: 't2', nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 }, em: em(30) })
    projetarEvento(db, slug, { event: 'fase-fim', fase: 1, resultado: 'ok', sessionId: 's-x', em: em(40) })
    projetarEvento(db, slug, { event: 'teste-da-fase', numero: 1, comando: 'npm test', codigo: 0, ms: 500, em: em(41) })

    const linhas = consultarPlacar(db, slug)
    const linha = linhas.find((l) => l.nome === 'teste da fase')
    assert(linha, 'esperava a linha "teste da fase"')
    assert(
      linha.detalhe.includes('1 de 1'),
      `2 tentativas com teste na MESMA fase deveria contar "1 de 1" (por fase, não por tentativa), veio "${linha.detalhe}"`
    )
    assert(linha.ok === true, `deveria ser ✓ (1 de 1), veio ${JSON.stringify(linha)}`)
    db.close()
  }
)

verificar(
  'consulta "placar": G.25 §10 item 7 — "review final" separa real de síntese (review-fundo estado=sintese)',
  () => {
    const caminho = bancoTemporario('placar-review-sintese')
    const db = abrirIndice(caminho)
    const slug = 'g25-review-sintese'
    projetarEvento(db, slug, { event: 'sessao', sessionId: 's-y', modelo: 'claude-opus-4', em: em(0) })
    // Final 1: real (Opus de verdade) — abre e fecha com fase-fim sem `fase`.
    projetarEvento(db, slug, { event: 'ferramenta-inicio', toolUseId: 'r1', nome: 'mcp__arquiteta__revisar_mudanca', input: { tipo: 'final' }, em: em(10) })
    projetarEvento(db, slug, { event: 'fase-fim', resultado: 'ok', sessionId: 's-y', em: em(20) })
    // Final 2: virou síntese — mesmo par ferramenta-inicio (abre a linha
    // tipo=final), mas o `review-fundo{estado:'sintese'}` marca ela como tal.
    projetarEvento(db, slug, { event: 'ferramenta-inicio', toolUseId: 'r2', nome: 'mcp__arquiteta__revisar_mudanca', input: { tipo: 'final' }, em: em(30) })
    projetarEvento(db, slug, { event: 'review-fundo', estado: 'sintese', em: em(31) })
    projetarEvento(db, slug, { event: 'fase-fim', resultado: 'ok', sessionId: 's-y', em: em(32) })

    const linhas = consultarPlacar(db, slug)
    const linha = linhas.find((l) => l.nome === 'review final')
    assert(linha, 'esperava a linha "review final"')
    assert(
      linha.detalhe.includes('1 real') && linha.detalhe.includes('1 síntese'),
      `esperava "1 real" e "1 síntese" no detalhe, veio "${linha.detalhe}"`
    )
    assert(linha.ok === true, `1 real é o alvo (síntese não conta contra), esperava ✓, veio ${JSON.stringify(linha)}`)

    // IDEMPOTÊNCIA: reprojetar os mesmos eventos de novo não deveria mudar a conta.
    const eventosDeNovo = [
      { event: 'ferramenta-inicio', toolUseId: 'r1', nome: 'mcp__arquiteta__revisar_mudanca', input: { tipo: 'final' }, em: em(10) },
      { event: 'fase-fim', resultado: 'ok', sessionId: 's-y', em: em(20) },
      { event: 'ferramenta-inicio', toolUseId: 'r2', nome: 'mcp__arquiteta__revisar_mudanca', input: { tipo: 'final' }, em: em(30) },
      { event: 'review-fundo', estado: 'sintese', em: em(31) },
      { event: 'fase-fim', resultado: 'ok', sessionId: 's-y', em: em(32) }
    ]
    for (const e of eventosDeNovo) projetarEvento(db, slug, e)
    const linhaDeNovo = consultarPlacar(db, slug).find((l) => l.nome === 'review final')
    assert(
      linhaDeNovo.detalhe === linha.detalhe,
      `reprojetar de novo deveria dar a MESMA conta, antes "${linha.detalhe}" depois "${linhaDeNovo.detalhe}"`
    )
    db.close()
  }
)

verificar(
  'consulta "placar": G.25 §15, rodada 4i (item c) — parcial em fundo sobrepõe o executor sem derrubar a condução pra 0',
  () => {
    const caminho = bancoTemporario('placar-decomposicao-sobreposta')
    const db = abrirIndice(caminho)
    const slug = 'g25-decomposicao-sobreposta'
    // Executor: 0 → 60s (60s).
    projetarEvento(db, slug, { event: 'ferramenta-inicio', toolUseId: 'e1', nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 }, em: em(0) })
    projetarEvento(db, slug, { event: 'fase-fim', fase: 1, resultado: 'ok', em: em(60) })
    // Parcial em fundo: 20 → 120s (100s) — sobrepõe o executor (20–60) e o
    // final (90–120) inteiro. NÃO bloqueia — não pode entrar na subtração.
    projetarEvento(db, slug, { event: 'review-fundo', estado: 'iniciado', fase: 1, em: em(20) })
    projetarEvento(db, slug, { event: 'review-fundo', estado: 'concluido', fase: 1, em: em(120) })
    // Final: 90 → 120s (30s) — bloqueia.
    projetarEvento(db, slug, { event: 'ferramenta-inicio', toolUseId: 'f1', nome: 'mcp__arquiteta__revisar_mudanca', input: { tipo: 'final' }, em: em(90) })
    projetarEvento(db, slug, { event: 'fase-fim', resultado: 'ok', em: em(120) })

    const linha = consultarPlacar(db, slug).find((l) => l.nome === 'decomposição')
    assert(linha, 'esperava a linha "decomposição"')
    // total 120s − executor 60s − final 30s = condução 30s (0,5min) — NUNCA
    // 0,0: o defeito medido (§15 item 4) era exatamente subtrair o parcial
    // (100s) junto e travar em zero por causa da sobreposição.
    assert(linha.detalhe.includes('executor 1.0min'), `executor deveria ser 1.0min (60s), veio "${linha.detalhe}"`)
    assert(linha.detalhe.includes('review final 0.5min (bloqueia)'), `review final deveria ser 0.5min (30s), veio "${linha.detalhe}"`)
    assert(linha.detalhe.includes('parciais em fundo 1.7min (não bloqueiam)'), `parciais em fundo deveria ser 1.7min (100s), veio "${linha.detalhe}"`)
    assert(linha.detalhe.includes('condução 0.5min (alvo <5)'), `condução deveria ser 0.5min (30s, não 0), veio "${linha.detalhe}"`)
    assert(linha.ok === true, `condução de 0.5min bate o alvo <5min — deveria ser ✓, veio ${JSON.stringify(linha)}`)
    db.close()
  }
)

verificar(
  'projetarEvento("custo-final"): G.25 §11 (rodada 4e, achado 2) — sobrescreve fases/condução/total com a FONTE (atividade.json), corrigindo a soma heurística que perdia o custo do review',
  () => {
    const caminho = bancoTemporario('custo-final')
    const db = abrirIndice(caminho)
    const slug = 'g25-custo-final'
    projetarEvento(db, slug, { event: 'sessao', sessionId: 's-cf', modelo: 'claude-opus-4', em: em(0) })
    // Fase 1: custoUsd 0.01 — ENTRA na soma heurística de `fases` (tem `fase` numérica).
    projetarEvento(db, slug, { event: 'ferramenta-inicio', toolUseId: 't1', nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 }, em: em(10) })
    projetarEvento(db, slug, { event: 'fase-fim', fase: 1, custoUsd: 0.01, resultado: 'ok', sessionId: 's-cf', em: em(20) })
    // Review final: custoUsd 0.03 — fase-fim SEM `fase` numérica: a soma
    // heurística de `fases` NUNCA vê este custo (o defeito medido: US$ 1,17
    // no índice contra US$ 2,61 no boletim — o review "sumia").
    projetarEvento(db, slug, { event: 'ferramenta-inicio', toolUseId: 't2', nome: 'mcp__arquiteta__revisar_mudanca', input: { tipo: 'final' }, em: em(30) })
    projetarEvento(db, slug, { event: 'fase-fim', custoUsd: 0.03, resultado: 'ok', sessionId: 's-cf', em: em(40) })
    projetarEvento(db, slug, { event: 'turno-fim', sessionId: 's-cf', custoUsd: 0.02, resultado: 'ok', em: em(50) })

    // Antes do `custo-final`: a soma heurística de `fases` só viu a fase 1 (0.01).
    const antes = consultarAtividade(db, slug)
    assert(Math.abs(antes.custoFasesUsd - 0.01) < 1e-9, `antes do custo-final, custoFasesUsd deveria ser só a fase (0.01), veio ${antes.custoFasesUsd}`)

    // `concluir_atividade` (arquiteta.ts) emite isto lendo `atividade.json`
    // já com `custoFasesUsd = 0.04` (fase 0.01 + review 0.03) — a FONTE.
    projetarEvento(db, slug, { event: 'custo-final', fases: 0.04, conducao: 0.02, total: 0.06, em: em(51) })

    const depois = consultarAtividade(db, slug)
    assert(Math.abs(depois.custoFasesUsd - 0.04) < 1e-9, `depois do custo-final, custoFasesUsd deveria incluir o review (0.04), veio ${depois.custoFasesUsd}`)
    assert(Math.abs(depois.custoConducaoUsd - 0.02) < 1e-9, `custoConducaoUsd deveria ser 0.02, veio ${depois.custoConducaoUsd}`)
    assert(Math.abs(depois.custoTotalUsd - 0.06) < 1e-9, `custoTotalUsd deveria ser 0.06 (fases+condução), veio ${depois.custoTotalUsd}`)

    const linha = consultarPlacar(db, slug).find((l) => l.nome === 'custo')
    assert(linha.ok === true, `linha "custo" deveria ser ✓, veio ${JSON.stringify(linha)}`)
    assert(
      linha.detalhe.includes('0.0600') && linha.detalhe.includes('0.0400') && linha.detalhe.includes('0.0200'),
      `detalhe deveria citar os três números, veio "${linha.detalhe}"`
    )

    // IDEMPOTÊNCIA: projetar o mesmo custo-final de novo não muda nada.
    projetarEvento(db, slug, { event: 'custo-final', fases: 0.04, conducao: 0.02, total: 0.06, em: em(51) })
    const depoisDeNovo = consultarAtividade(db, slug)
    assert(
      depoisDeNovo.custoFasesUsd === depois.custoFasesUsd &&
        depoisDeNovo.custoConducaoUsd === depois.custoConducaoUsd &&
        depoisDeNovo.custoTotalUsd === depois.custoTotalUsd,
      'reprojetar o mesmo custo-final deveria dar os MESMOS três números'
    )
    db.close()
  }
)

verificar(
  'projetarEvento: G.25 §13 rodada 4g item 5 — turno-fim depois de custo-final não sobrescreve (nem a soma de fases)',
  () => {
    const caminho = bancoTemporario('custo-final-turno-fim-depois')
    const db = abrirIndice(caminho)
    const slug = 'g25-custo-final-turno-fim-depois'
    projetarEvento(db, slug, { event: 'sessao', sessionId: 's-a', modelo: 'claude-opus-4', em: em(0) })
    projetarEvento(db, slug, { event: 'ferramenta-inicio', toolUseId: 't1', nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 }, em: em(10) })
    projetarEvento(db, slug, { event: 'fase-fim', fase: 1, custoUsd: 0.01, resultado: 'ok', sessionId: 's-a', em: em(20) })
    // Primeiro turno-fim, ANTES do custo-final — a soma de `sessoes` ainda é
    // a única fonte (nenhum custo-final gravado ainda), então ela vale.
    projetarEvento(db, slug, { event: 'turno-fim', sessionId: 's-a', custoUsd: 0.7, resultado: 'ok', em: em(30) })
    const antes = consultarAtividade(db, slug)
    assert(Math.abs(antes.custoConducaoUsd - 0.7) < 1e-9, `antes do custo-final, custoConducaoUsd deveria vir da soma de sessoes (0.7), veio ${antes.custoConducaoUsd}`)

    // `concluir_atividade` grava a FONTE (`atividade.json`) e trava (custoFinalEm).
    projetarEvento(db, slug, { event: 'custo-final', fases: 0.01, conducao: 0.7814, total: 0.7914, em: em(51) })
    const depoisDoFinal = consultarAtividade(db, slug)
    assert(Math.abs(depoisDoFinal.custoConducaoUsd - 0.7814) < 1e-9, `logo após o custo-final, custoConducaoUsd deveria ser 0.7814, veio ${depoisDoFinal.custoConducaoUsd}`)
    assert(depoisDoFinal.custoFinalEm === em(51), `custoFinalEm deveria ter gravado o "em" do custo-final, veio ${depoisDoFinal.custoFinalEm}`)

    // G.25 §13 (medido): a sessão da Arquiteta fecha 6s DEPOIS — um segundo
    // turno-fim que, sem a trava, recalcularia a soma de `sessoes` e
    // sobrescreveria 0.7814 por outro número (o defeito medido: 0.7814 virou
    // 0.6996). Com a trava, este turno-fim não deve mexer em nada.
    projetarEvento(db, slug, { event: 'sessao', sessionId: 's-b', modelo: 'claude-opus-4', em: em(52) })
    projetarEvento(db, slug, { event: 'turno-fim', sessionId: 's-b', custoUsd: 0.0182, resultado: 'ok', em: em(57) })
    const depoisDoTurnoFim = consultarAtividade(db, slug)
    assert(
      Math.abs(depoisDoTurnoFim.custoConducaoUsd - 0.7814) < 1e-9,
      `turno-fim depois de custo-final NÃO deveria sobrescrever custoConducaoUsd (esperava continuar 0.7814), veio ${depoisDoTurnoFim.custoConducaoUsd}`
    )

    // Uma fase que fecha depois também não deveria sobrescrever custoFasesUsd.
    projetarEvento(db, slug, { event: 'ferramenta-inicio', toolUseId: 't9', nome: 'mcp__arquiteta__executar_fase', input: { numero: 2 }, em: em(60) })
    projetarEvento(db, slug, { event: 'fase-fim', fase: 2, custoUsd: 0.5, resultado: 'ok', sessionId: 's-b', em: em(70) })
    const depoisDaFase = consultarAtividade(db, slug)
    assert(
      Math.abs(depoisDaFase.custoFasesUsd - 0.01) < 1e-9,
      `fase-fim depois de custo-final NÃO deveria sobrescrever custoFasesUsd (esperava continuar 0.01, a soma de antes do custo-final), veio ${depoisDaFase.custoFasesUsd}`
    )
    assert(Math.abs(depoisDaFase.custoTotalUsd - 0.7914) < 1e-9, `custoTotalUsd deveria continuar sendo o do custo-final (0.7914), veio ${depoisDaFase.custoTotalUsd}`)

    db.close()
  }
)

verificar(
  'reprojetarArquivo: G.25 §13 rodada 4g item 5 — o replay do jsonl na ordem do arquivo mantém o valor do custo-final, e reprojetar de novo dá o MESMO resultado',
  () => {
    const slug = 'g25-reprojetar-custo-final'
    const pastaFixture = join(tmpdir(), `mikoshi-teste-indice-reprojetar-custo-final-${process.pid}-${Date.now()}`)
    mkdirSync(pastaFixture, { recursive: true })
    const caminhoJsonl = join(pastaFixture, 'sessao.jsonl')
    // Ordem REAL de arquivo (G.25 §13): a fase fecha, o `custo-final` grava a
    // fonte, e só DEPOIS o `turno-fim` da sessão da Arquiteta fechando chega
    // — a mesma ordem que produziu o defeito medido (0.7814 → 0.6996).
    const eventos = [
      { event: 'sessao', sessionId: 's-r', modelo: 'claude-opus-4', em: em(0) },
      { event: 'ferramenta-inicio', toolUseId: 't1', nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 }, em: em(10) },
      { event: 'fase-fim', fase: 1, custoUsd: 0.01, resultado: 'ok', sessionId: 's-r', em: em(20) },
      { event: 'custo-final', fases: 0.01, conducao: 0.7814, total: 0.7914, em: em(51) },
      { event: 'turno-fim', sessionId: 's-r', custoUsd: 0.6996, resultado: 'ok', em: em(57) }
    ]
    writeFileSync(caminhoJsonl, eventos.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8')

    const caminhoDb = bancoTemporario('reprojetar-custo-final')
    const db = abrirIndice(caminhoDb)
    reprojetarArquivo(db, slug, caminhoJsonl)
    const primeira = consultarAtividade(db, slug)
    assert(
      Math.abs(primeira.custoConducaoUsd - 0.7814) < 1e-9,
      `primeira reprojeção: custoConducaoUsd deveria ser o do custo-final (0.7814), não a soma de sessoes (0.6996) — veio ${primeira.custoConducaoUsd}`
    )

    // IDEMPOTÊNCIA — reprojetar o MESMO arquivo de novo dá o MESMO resultado.
    reprojetarArquivo(db, slug, caminhoJsonl)
    const segunda = consultarAtividade(db, slug)
    assert(
      Math.abs(segunda.custoConducaoUsd - 0.7814) < 1e-9,
      `segunda reprojeção deveria manter custoConducaoUsd = 0.7814, veio ${segunda.custoConducaoUsd}`
    )
    assert(segunda.custoFinalEm === primeira.custoFinalEm, 'custoFinalEm deveria ser igual entre as duas reprojeções')

    db.close()
    rmSync(pastaFixture, { recursive: true, force: true })
  }
)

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
