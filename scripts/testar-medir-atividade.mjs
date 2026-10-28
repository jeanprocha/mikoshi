#!/usr/bin/env node
/**
 * TESTE SECO de `scripts/medir-atividade.mjs` (PENDENCIAS-V2, item 20). Sem modelo, sem rede, sem VPS: um JSONL montado à
 * mão, com os números escolhidos para dar conta de cabeça, e as respostas do script conferidas uma a uma.
 *
 * A atividade de mentira ("medir-teste") passa por cinco pernas, na linha do tempo abaixo (minuto:segundo desde 10:00:00Z):
 *
 *   PO            0:00 → 7:05   espera 2:00 (pergunta) + 3:00 (gate da SPEC); observar_projeto 20 s
 *   arq. plano    7:05 → 11:05  três observar_projeto (a 3ª recusada), definir_fases, gate do plano (1:00)
 *   techlead     11:05 → 18:00  fase 1 (dev 120 s), fase 2 em duas tentativas (a 1ª com NOVA FALHA na verificação)
 *   QA           18:00 → 20:00  uma prova de tela, uma de API, veredito aprovado 2/2
 *   arq. fechamento 20:00 → 38:30  review final (2:00), documentação, uma PARADA de 15 min sem evento, pendências
 *
 * Cobre, em ordem: (1) os auxiliares (leitura tolerante, separação por slug do JSONL compartilhado, intervalos);
 * (2) as pernas (papel, modelo, sessão, duração, custo, chamadas, observações, recusas); (3) tempo de modelo × ferramenta ×
 * espera × parada; (4) as esperas pelo Jean; (5) as fases (tentativas, dev, ciclo, teste, verificação); (6) o contexto por
 * chamada e o alerta de 400 mil; (7) as recusas; (8) a QA; (9) o cabeçalho (custos, condução por papel, cartões,
 * pendências) e a comparação; (10) a localização por slug, a leitura do JSONL compartilhado e do `sessao.jsonl` do
 * backlog; (11) a atividade de antes do G.29 (sem `agente`, sem `uso`, sem `ms`) sem `NaN`; (12) o CLI e o `--json`.
 *
 * Rode com `npm run test:medir`.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  analisar,
  carregarAtividade,
  eventosDoSlug,
  executar,
  fmtDur,
  fmtMin,
  fmtUsd,
  formatarComparacao,
  formatarTexto,
  lerArgumentos,
  lerJsonl,
  localizarAtividade,
  montarPernas,
  tipoDoCartao
} from './medir-atividade.mjs'

let total = 0
let falhas = 0
function confere(nome, ok, detalhe = '') {
  total++
  if (!ok) {
    falhas++
    console.error(`  FALHOU: ${nome}${detalhe ? ` — ${detalhe}` : ''}`)
  }
}
function igual(nome, obtido, esperado) {
  const a = JSON.stringify(obtido)
  const b = JSON.stringify(esperado)
  confere(nome, a === b, `obtido ${a}, esperado ${b}`)
}
/** Número com tolerância de arredondamento (os custos passam por `arredonda(…, 4)`). */
function perto(nome, obtido, esperado, tol = 1e-6) {
  confere(
    nome,
    Number.isFinite(obtido) && Math.abs(obtido - esperado) <= tol,
    `obtido ${obtido}, esperado ${esperado}`
  )
}

// ---------------------------------------------------------------------------
// A atividade de mentira
// ---------------------------------------------------------------------------

const SLUG = 'lab-2026-10-28-medir-teste'
const T0 = Date.parse('2026-10-28T10:00:00.000Z')
const em = (m, s = 0) => new Date(T0 + (m * 60 + s) * 1000).toISOString()
let seq = 0
const eventos = []
/** Acrescenta um evento no instante `m:s`; a ordem do array é a do arquivo. */
const e = (m, s, event, campos = {}) => eventos.push({ em: em(m, s), event, ...campos })

e(0, 0, 'sessao', { sessionId: 's-po', modelo: 'claude-opus-5' })
e(0, 0, 'agente', {
  ator: 'po',
  papel: 'po',
  modelo: 'claude-opus-5',
  motivo: 'inicio',
  sessao: 'nova'
})
e(0, 10, 'atividade', {
  resumo: { projeto: 'lab', slug: SLUG, titulo: 'Medir teste', estado: 'spec' }
})
e(0, 20, 'uso', {
  ator: 'po',
  modelo: 'claude-opus-5',
  entrada: 10,
  saida: 20,
  cacheEscrita: 5000,
  cacheLeitura: 100000,
  custoEstimadoUsd: 0.5
})
e(0, 30, 'ferramenta-inicio', {
  ator: 'po',
  toolUseId: 'u1',
  nome: 'mcp__arquiteta__observar_projeto',
  input: { comando: 'ls' }
})
e(0, 30, 'ferramenta-inicio', { nome: 'observar_projeto', detalhe: true, input: { comando: 'ls' } }) // a cópia "detalhe": não conta
e(0, 50, 'ferramenta-resultado', {
  ator: 'po',
  toolUseId: 'u1',
  nome: 'mcp__arquiteta__observar_projeto',
  ok: true,
  ms: 20000,
  resumo: 'README…'
})
e(1, 0, 'ferramenta-inicio', {
  ator: 'po',
  toolUseId: 'u2',
  nome: 'mcp__arquiteta__perguntar_ao_jean',
  input: {}
})
e(1, 0, 'pergunta', { id: 'p1', tipo: 'pergunta', texto: 'Onde listar as vencidas?' })
e(3, 0, 'resposta', { ator: 'jean', id: 'p1', tipo: 'pergunta', texto: 'no fim', aprovado: false })
e(3, 0, 'ferramenta-resultado', {
  ator: 'po',
  toolUseId: 'u2',
  nome: 'mcp__arquiteta__perguntar_ao_jean',
  ok: true,
  ms: 120000
})
e(3, 10, 'uso', {
  ator: 'po',
  modelo: 'claude-opus-5',
  entrada: 10,
  saida: 20,
  cacheEscrita: 0,
  cacheLeitura: 150000,
  custoEstimadoUsd: 0.3
})
e(4, 0, 'ferramenta-inicio', {
  ator: 'po',
  toolUseId: 'u3',
  nome: 'mcp__arquiteta__aprovar_spec',
  input: {}
})
e(4, 0, 'pergunta', {
  id: 'g1',
  tipo: 'gate-spec',
  frase: 'A SPEC está esperando o seu ok.',
  texto: 'SPEC…'
})
e(7, 0, 'resposta', { ator: 'jean', id: 'g1', tipo: 'gate-spec', texto: 'ok', aprovado: true })
e(7, 0, 'ferramenta-resultado', {
  ator: 'po',
  toolUseId: 'u3',
  nome: 'mcp__arquiteta__aprovar_spec',
  ok: true,
  ms: 180000
})

e(7, 5, 'agente', {
  ator: 'arquiteta',
  papel: 'arquiteta',
  momento: 'plano',
  modelo: 'claude-opus-5',
  motivo: 'troca',
  sessao: 'nova'
})
e(7, 20, 'uso', {
  ator: 'arquiteta',
  modelo: 'claude-opus-5',
  entrada: 10,
  saida: 20,
  cacheEscrita: 0,
  cacheLeitura: 450000,
  custoEstimadoUsd: 1.2
})
e(7, 30, 'ferramenta-inicio', {
  ator: 'arquiteta',
  toolUseId: 'a1',
  nome: 'mcp__arquiteta__observar_projeto',
  input: {}
})
e(8, 0, 'ferramenta-resultado', {
  ator: 'arquiteta',
  toolUseId: 'a1',
  nome: 'mcp__arquiteta__observar_projeto',
  ok: true,
  ms: 30000
})
e(8, 10, 'ferramenta-inicio', {
  ator: 'arquiteta',
  toolUseId: 'a2',
  nome: 'mcp__arquiteta__observar_projeto',
  input: {}
})
e(8, 40, 'ferramenta-resultado', {
  ator: 'arquiteta',
  toolUseId: 'a2',
  nome: 'mcp__arquiteta__observar_projeto',
  ok: true,
  ms: 30000
})
e(8, 50, 'ferramenta-inicio', {
  ator: 'arquiteta',
  toolUseId: 'a3',
  nome: 'mcp__arquiteta__observar_projeto',
  input: {}
})
e(8, 51, 'observacao-recusada', { papel: 'arquiteta', momento: 'plano', n: 3 })
e(8, 51, 'ferramenta-resultado', {
  ator: 'arquiteta',
  toolUseId: 'a3',
  nome: 'mcp__arquiteta__observar_projeto',
  ok: false,
  ms: 1000,
  resumo:
    'Recusado: o teto de 2 observações por momento já foi usado; o prompt de abertura traz o material.'
})
e(9, 30, 'ferramenta-inicio', {
  ator: 'arquiteta',
  toolUseId: 'a4',
  nome: 'mcp__arquiteta__definir_fases',
  input: {}
})
e(9, 31, 'ferramenta-resultado', {
  ator: 'arquiteta',
  toolUseId: 'a4',
  nome: 'mcp__arquiteta__definir_fases',
  ok: true,
  ms: 1000,
  resumo: 'plano com 2 fases'
})
e(10, 0, 'ferramenta-inicio', {
  ator: 'arquiteta',
  toolUseId: 'a5',
  nome: 'mcp__arquiteta__aprovar_plano',
  input: {}
})
e(10, 0, 'pergunta', { id: 'g2', tipo: 'gate-plano', texto: 'Plano…' })
e(11, 0, 'resposta', { ator: 'jean', id: 'g2', tipo: 'gate-plano', texto: 'ok', aprovado: true })
e(11, 0, 'ferramenta-resultado', {
  ator: 'arquiteta',
  toolUseId: 'a5',
  nome: 'mcp__arquiteta__aprovar_plano',
  ok: true,
  ms: 60000
})

e(11, 5, 'agente', {
  ator: 'techlead',
  papel: 'techlead',
  modelo: 'claude-sonnet-5',
  motivo: 'troca',
  sessao: 'fork'
})
e(11, 10, 'ferramenta-inicio', {
  ator: 'techlead',
  toolUseId: 't1',
  nome: 'mcp__arquiteta__executar_fase',
  input: { numero: 1 }
})
e(11, 20, 'ferramenta-inicio', {
  ator: 'executor',
  fase: 1,
  toolUseId: 'x1',
  nome: 'Bash',
  input: { command: 'ls' }
})
e(11, 30, 'ferramenta-inicio', {
  ator: 'executor',
  fase: 1,
  toolUseId: 'x2',
  nome: 'Read',
  input: {}
})
e(11, 40, 'ferramenta-inicio', {
  ator: 'executor',
  fase: 1,
  toolUseId: 'x3',
  nome: 'Edit',
  input: {}
})
e(11, 45, 'uso', {
  ator: 'executor',
  fase: 1,
  modelo: 'claude-sonnet-5',
  entrada: 5,
  saida: 5,
  cacheEscrita: 1000,
  cacheLeitura: 200000,
  custoEstimadoUsd: 0.1
})
e(12, 30, 'uso', {
  ator: 'executor',
  fase: 1,
  modelo: 'claude-sonnet-5',
  entrada: 5,
  saida: 5,
  cacheEscrita: 0,
  cacheLeitura: 300000,
  custoEstimadoUsd: 0.2
})
e(13, 10, 'fase-fim', {
  ator: 'executor',
  fase: 1,
  sessionId: 'dev-1',
  custoUsd: 0.3,
  modelo: 'claude-sonnet-5',
  ms: 120000,
  resultado: 'pronto'
})
e(13, 12, 'teste-da-fase', {
  ator: 'techlead',
  numero: 1,
  comando: 'node testar.mjs',
  codigo: 0,
  ms: 1400
})
e(13, 15, 'ferramenta-resultado', {
  ator: 'techlead',
  toolUseId: 't1',
  nome: 'mcp__arquiteta__executar_fase',
  ok: true,
  ms: 125000
})
e(13, 20, 'uso', {
  ator: 'techlead',
  modelo: 'claude-sonnet-5',
  entrada: 5,
  saida: 5,
  cacheEscrita: 0,
  cacheLeitura: 80000,
  custoEstimadoUsd: 0.15
})
e(13, 30, 'ferramenta-inicio', {
  ator: 'techlead',
  toolUseId: 't2',
  nome: 'mcp__arquiteta__julgar_fase',
  input: { numero: 1, passou: true }
})
e(13, 31, 'ferramenta-resultado', {
  ator: 'techlead',
  toolUseId: 't2',
  nome: 'mcp__arquiteta__julgar_fase',
  ok: true,
  ms: 1000
})
e(13, 40, 'ferramenta-inicio', {
  ator: 'techlead',
  toolUseId: 't3',
  nome: 'mcp__arquiteta__observar_projeto',
  input: {}
})
e(13, 50, 'ferramenta-resultado', {
  ator: 'techlead',
  toolUseId: 't3',
  nome: 'mcp__arquiteta__observar_projeto',
  ok: true,
  ms: 10000
})
// fase 2, tentativa 1: o teste passa de ruído mas a verificação do projeto quebra por causa dela
e(14, 0, 'ferramenta-inicio', {
  ator: 'techlead',
  toolUseId: 't4',
  nome: 'mcp__arquiteta__executar_fase',
  input: { numero: 2 }
})
e(15, 0, 'fase-fim', {
  ator: 'executor',
  fase: 2,
  sessionId: 'dev-2a',
  custoUsd: 0.25,
  modelo: 'claude-sonnet-5',
  ms: 60000,
  resultado: 'pronto'
})
e(15, 2, 'teste-da-fase', {
  ator: 'techlead',
  numero: 2,
  comando: 'node testar.mjs',
  codigo: 1,
  ms: 1500
})
e(15, 3, 'verificacao-da-fase', {
  ator: 'techlead',
  numero: 2,
  resultados: [
    { comando: 'npm run lint', codigo: 1, antes: 0 },
    { comando: 'node testar.mjs', codigo: 0, antes: 0 }
  ]
})
e(15, 5, 'ferramenta-resultado', {
  ator: 'techlead',
  toolUseId: 't4',
  nome: 'mcp__arquiteta__executar_fase',
  ok: true,
  ms: 65000
})
e(15, 10, 'ferramenta-inicio', {
  ator: 'techlead',
  toolUseId: 't5',
  nome: 'mcp__arquiteta__julgar_fase',
  input: { numero: 2, passou: false }
})
e(15, 11, 'ferramenta-resultado', {
  ator: 'techlead',
  toolUseId: 't5',
  nome: 'mcp__arquiteta__julgar_fase',
  ok: true,
  ms: 1000
})
// fase 2, tentativa 2
e(16, 0, 'ferramenta-inicio', {
  ator: 'techlead',
  toolUseId: 't6',
  nome: 'mcp__arquiteta__executar_fase',
  input: { numero: 2 }
})
e(17, 0, 'fase-fim', {
  ator: 'executor',
  fase: 2,
  sessionId: 'dev-2b',
  custoUsd: 0.2,
  modelo: 'claude-sonnet-5',
  ms: 60000,
  resultado: 'pronto'
})
e(17, 2, 'teste-da-fase', {
  ator: 'techlead',
  numero: 2,
  comando: 'node testar.mjs',
  codigo: 0,
  ms: 1500
})
e(17, 3, 'verificacao-da-fase', {
  ator: 'techlead',
  numero: 2,
  resultados: [
    { comando: 'npm run lint', codigo: 0, antes: 0 },
    { comando: 'node testar.mjs', codigo: 0, antes: 0 }
  ]
})
e(17, 5, 'ferramenta-resultado', {
  ator: 'techlead',
  toolUseId: 't6',
  nome: 'mcp__arquiteta__executar_fase',
  ok: true,
  ms: 65000
})
e(17, 10, 'ferramenta-inicio', {
  ator: 'techlead',
  toolUseId: 't7',
  nome: 'mcp__arquiteta__julgar_fase',
  input: { numero: 2, passou: true }
})
e(17, 11, 'ferramenta-resultado', {
  ator: 'techlead',
  toolUseId: 't7',
  nome: 'mcp__arquiteta__julgar_fase',
  ok: true,
  ms: 1000
})

e(18, 0, 'agente', { ator: 'qa', papel: 'qa', modelo: 'claude-sonnet-5', motivo: 'troca' })
e(18, 5, 'sessao-nova', { motivo: 'papel-diferente', papel: 'qa' })
e(18, 8, 'uso', {
  ator: 'qa',
  modelo: 'claude-sonnet-5',
  entrada: 5,
  saida: 5,
  cacheEscrita: 0,
  cacheLeitura: 60000,
  custoEstimadoUsd: 0.1
})
e(18, 10, 'ferramenta-inicio', {
  ator: 'qa',
  toolUseId: 'q1',
  nome: 'mcp__arquiteta__testar_na_tela',
  input: {}
})
e(18, 40, 'tela', { ator: 'qa', ok: true, passos: 4, passos_ok: 4, ms: 29000 })
e(18, 40, 'ferramenta-resultado', {
  ator: 'qa',
  toolUseId: 'q1',
  nome: 'mcp__arquiteta__testar_na_tela',
  ok: true,
  ms: 30000
})
e(18, 50, 'ferramenta-inicio', {
  ator: 'qa',
  toolUseId: 'q2',
  nome: 'mcp__arquiteta__chamar_api',
  input: {}
})
e(18, 59, 'api', { ator: 'qa', metodo: 'GET', url: 'http://x/api', status: 200 })
e(19, 0, 'ferramenta-resultado', {
  ator: 'qa',
  toolUseId: 'q2',
  nome: 'mcp__arquiteta__chamar_api',
  ok: true,
  ms: 10000
})
e(19, 30, 'ferramenta-inicio', {
  ator: 'qa',
  toolUseId: 'q3',
  nome: 'mcp__arquiteta__entregar_veredito_qa',
  input: {}
})
e(19, 31, 'qa-veredito', { ator: 'qa', veredito: 'aprovado', provados: 2, total: 2, rodada: 1 })
e(19, 31, 'ferramenta-resultado', {
  ator: 'qa',
  toolUseId: 'q3',
  nome: 'mcp__arquiteta__entregar_veredito_qa',
  ok: true,
  ms: 1000
})

e(20, 0, 'agente', {
  ator: 'arquiteta',
  papel: 'arquiteta',
  momento: 'fechamento',
  modelo: 'claude-opus-5',
  motivo: 'retomada'
})
e(20, 10, 'ferramenta-inicio', {
  ator: 'arquiteta',
  toolUseId: 'f1',
  nome: 'mcp__arquiteta__revisar_mudanca',
  input: {}
})
e(20, 18, 'uso', {
  ator: 'revisor',
  modelo: 'claude-opus-5',
  entrada: 5,
  saida: 5,
  cacheEscrita: 0,
  cacheLeitura: 90000,
  custoEstimadoUsd: 0.6
})
e(22, 8, 'fase-fim', {
  ator: 'revisor',
  sessionId: 'rev-1',
  custoUsd: 0.6,
  modelo: 'claude-opus-5',
  ms: 110000,
  resultado: '[corrige] x'
})
e(22, 9, 'review-veredito', {
  tipo: 'final',
  sintese: false,
  achados: { bloqueia: 0, corrige: 1, nit: 2 },
  ms: 118000
})
e(22, 10, 'ferramenta-resultado', {
  ator: 'arquiteta',
  toolUseId: 'f1',
  nome: 'mcp__arquiteta__revisar_mudanca',
  ok: true,
  ms: 120000
})
e(22, 20, 'uso', {
  ator: 'arquiteta',
  modelo: 'claude-opus-5',
  entrada: 5,
  saida: 5,
  cacheEscrita: 0,
  cacheLeitura: 380000,
  custoEstimadoUsd: 0.4
})
e(22, 30, 'ferramenta-inicio', {
  ator: 'arquiteta',
  toolUseId: 'f2',
  nome: 'mcp__arquiteta__observar_projeto',
  input: {}
})
e(22, 40, 'ferramenta-resultado', {
  ator: 'arquiteta',
  toolUseId: 'f2',
  nome: 'mcp__arquiteta__observar_projeto',
  ok: true,
  ms: 10000
})
e(22, 50, 'documentacao-feita', { ator: 'arquiteta', id: 'd-1', arquivos: ['docs/x.md'] })
e(23, 0, 'ferramenta-inicio', {
  ator: 'arquiteta',
  toolUseId: 'f3',
  nome: 'mcp__arquiteta__concluir_atividade',
  input: {}
})
e(23, 1, 'ferramenta-resultado', {
  ator: 'arquiteta',
  toolUseId: 'f3',
  nome: 'mcp__arquiteta__concluir_atividade',
  ok: true,
  ms: 1000
})
// 15 minutos sem NENHUM evento (a ponte caiu e o vigia relançou): parada, não tempo de modelo
e(38, 0, 'ferramenta-inicio', {
  ator: 'arquiteta',
  toolUseId: 'f4',
  nome: 'mcp__arquiteta__registrar_pendencias',
  input: {}
})
e(38, 1, 'ferramenta-resultado', {
  ator: 'arquiteta',
  toolUseId: 'f4',
  nome: 'mcp__arquiteta__registrar_pendencias',
  ok: true,
  ms: 1000
})
e(38, 2, 'pendencias-registradas', { ator: 'arquiteta', quantas: 2 })
e(38, 20, 'atividade', {
  resumo: { projeto: 'lab', slug: SLUG, titulo: 'Medir teste', estado: 'concluida' }
})
e(38, 30, 'juiz-avaliou', { nota: 8 }) // depois de concluída: não é tempo da atividade (ver o fim da perna 5)

const ATIVIDADE = {
  apelido: 'lab',
  slug: SLUG,
  titulo: 'Medir teste',
  objetivo: 'x',
  estado: 'concluida',
  tipo: 'desenvolvimento',
  porte: 'medio',
  criadaEm: em(0, 10),
  concluidaEm: em(38, 30),
  custoFasesUsd: 1.35,
  custoConducaoUsd: 2.65,
  custoTotalUsd: 4.0,
  custoPorPapelUsd: { po: 0.8, arquiteta: 1.6, techlead: 0.15, qa: 0.1 },
  qa: { exigida: true, motivo: 'C1 por tela, C2 por API', rodada: 1, ultimoVeredito: 'aprovado' },
  documentacoes: [{ id: 'd-1' }],
  fases: [
    {
      numero: 1,
      nome: 'Fase 1',
      origem: 'plano',
      estado: 'ok',
      tentativa: 1,
      modelo: 'claude-sonnet-5',
      repositorio: 'Api'
    },
    {
      numero: 2,
      nome: 'Fase 2',
      origem: 'plano',
      estado: 'ok',
      tentativa: 2,
      modelo: 'claude-sonnet-5',
      repositorio: 'Web'
    },
    {
      numero: 3,
      nome: 'Corrigir C1 (QA)',
      origem: 'qa',
      acrescentadaEm: em(20, 0),
      estado: 'ok',
      tentativa: 1
    }
  ]
}
const SPEC = {
  criterios: [
    { id: 'C1', provaPor: 'tela' },
    { id: 'C2', provaPor: 'api' }
  ]
}
const PLANO = { fases: [{ numero: 1 }, { numero: 2 }], paralelizavel: [] }
const QA = {
  rodada: 1,
  veredito: 'aprovado',
  criterios: [
    { id: 'C1', resultado: 'passou', prova: 'provas/qa/c1/', como: 'abri a tela e vi a marca' },
    { id: 'C2', resultado: 'passou', prova: 'provas/qa/c2/', como: 'GET devolveu 200 com o campo' }
  ],
  notas: [{ nivel: 'nit', oQue: 'x' }]
}
const PENDENCIAS = {
  pendencias: [
    { id: 'p-1', titulo: 'a', subAtividade: 'lab-2026-10-28-a' },
    { id: 'p-2', titulo: 'b', subAtividade: null }
  ]
}

// ---------------------------------------------------------------------------
// (1) Auxiliares
// ---------------------------------------------------------------------------
console.log('(1) leitura, separação por slug, nomes de ferramenta')
{
  const texto = [
    '{"event":"a","em":"2026-10-28T10:00:00Z"}',
    '{quebrada',
    '',
    '\0\0\0{"event":"b"}',
    '{"semEvento":1}'
  ].join('\n')
  const ev = lerJsonl(texto)
  igual(
    'linha quebrada, vazia e sem `event` saem; bytes nulos não escondem o evento colado',
    ev.map((x) => x.event),
    ['a', 'b']
  )
  igual(
    'o seq é o número da linha',
    ev.map((x) => x.seq),
    [0, 3]
  )

  // JSONL compartilhado: outra atividade antes, a nossa depois; o que vem antes do primeiro `atividade` da rodada é nosso
  const outro = [
    { event: 'sessao', em: em(-60) },
    { event: 'atividade', resumo: { slug: 'outra', estado: 'spec' }, em: em(-59) },
    { event: 'texto', texto: 'da outra', em: em(-58) },
    { event: 'sessao', em: em(0) },
    { event: 'agente', papel: 'po', em: em(0) },
    { event: 'atividade', resumo: { slug: SLUG, estado: 'spec' }, em: em(1) },
    { event: 'texto', texto: 'nossa', em: em(2) },
    { event: 'sessao', em: em(10) },
    { event: 'atividade', resumo: { slug: 'terceira', estado: 'spec' }, em: em(11) },
    { event: 'texto', texto: 'da terceira', em: em(12) }
  ].map((x, i) => ({ ...x, seq: i }))
  igual(
    'eventosDoSlug separa pelo slug e leva a abertura da rodada junto',
    eventosDoSlug(outro, SLUG).map((x) => x.event),
    ['sessao', 'agente', 'atividade', 'texto']
  )
  igual('eventosDoSlug de um slug sem eventos é vazio', eventosDoSlug(outro, 'nao-existe'), [])
}
{
  const pernas = montarPernas([], 1000)
  igual(
    'sem eventos `agente` é uma perna só, a Arquiteta única',
    [pernas.length, pernas[0].papel, pernas[0].legado],
    [1, 'arquiteta', true]
  )
}

// ---------------------------------------------------------------------------
// (2) a análise inteira
// ---------------------------------------------------------------------------
const r = analisar({
  atividade: ATIVIDADE,
  eventos: eventos.map((x) => ({ ...x, seq: seq++ })),
  spec: SPEC,
  plano: PLANO,
  qa: QA,
  pendencias: PENDENCIAS,
  prompts: [
    { nome: '01-po.md', tamanho: 4096 },
    { nome: 'dev-fase-1.md', tamanho: 10240 }
  ]
})

console.log('(2) pernas')
igual(
  'cinco pernas',
  r.pernas.map((p) => `${p.papel}${p.momento ? '/' + p.momento : ''}`),
  ['po', 'arquiteta/plano', 'techlead', 'qa', 'arquiteta/fechamento']
)
igual(
  'modelos',
  r.pernas.map((p) => p.modelo),
  ['claude-opus-5', 'claude-opus-5', 'claude-sonnet-5', 'claude-sonnet-5', 'claude-opus-5']
)
igual(
  'como a sessão começou (campo, fork, evento sessao-nova, motivo retomada)',
  r.pernas.map((p) => p.sessao),
  ['nova', 'nova', 'fork', 'nova', 'retomada']
)
igual(
  'duração de cada perna (s): até o agente seguinte; a última até a conclusão',
  r.pernas.map((p) => p.duracaoMs / 1000),
  [425, 240, 415, 120, 1110]
)
igual(
  'chamadas de ferramenta da perna (a cópia "detalhe" e as do dev não contam)',
  r.pernas.map((p) => p.chamadas),
  [3, 5, 7, 3, 4]
)
igual(
  'observar_projeto por perna',
  r.pernas.map((p) => p.observacoes),
  [1, 3, 1, 0, 1]
)
igual(
  'recusas por perna',
  r.pernas.map((p) => p.recusas),
  [0, 1, 0, 0, 0]
)
perto('custo da condução da PO (uso do ator po)', r.pernas[0].custoUsd, 0.8)
perto('custo da Arquiteta no plano', r.pernas[1].custoUsd, 1.2)
perto('custo do techlead (o uso do executor NÃO entra na perna)', r.pernas[2].custoUsd, 0.15)
perto('custo da QA', r.pernas[3].custoUsd, 0.1)
perto('custo da Arquiteta no fechamento (o uso do revisor não entra)', r.pernas[4].custoUsd, 0.4)
perto(
  'filhos que terminaram na perna do techlead: 3 devs (0,30 + 0,25 + 0,20)',
  r.pernas[2].custoDosFilhosUsd,
  0.75
)
perto('filhos na perna do fechamento: o revisor', r.pernas[4].custoDosFilhosUsd, 0.6)
igual('perna sem filho não inventa custo', r.pernas[0].custoDosFilhosUsd, null)

console.log('(3) modelo × ferramenta × espera × parada (s)')
igual(
  'ferramenta por perna, sem a espera do Jean e sem contar duas vezes o fase-fim dentro do executar_fase',
  r.pernas.map((p) => p.ferramentaMs / 1000),
  [20, 62, 268, 41, 132]
)
igual(
  'espera pelo Jean por perna',
  r.pernas.map((p) => p.esperaDoJeanMs / 1000),
  [300, 60, 0, 0, 0]
)
igual(
  'parada (15 min sem evento) só na última',
  r.pernas.map((p) => p.paradaMs / 1000),
  [0, 0, 0, 0, 899]
)
igual(
  'modelo = duração − ferramenta − espera − parada',
  r.pernas.map((p) => p.modeloMs / 1000),
  [105, 118, 147, 79, 79]
)
igual(
  'as quatro parcelas fecham a duração de cada perna',
  r.pernas.every(
    (p) => p.modeloMs + p.ferramentaMs + p.esperaDoJeanMs + p.paradaMs === p.duracaoMs
  ),
  true
)
igual(
  'uma parada listada, com 899 s',
  r.paradas.map((p) => p.ms / 1000),
  [899]
)

console.log('(4) esperas pelo Jean')
igual(
  'três cartões: pergunta, gate da SPEC, gate do plano',
  r.esperas.lista.map((x) => x.tipo),
  ['pergunta', 'gate-spec', 'gate-plano']
)
igual(
  'minutos de cada espera',
  r.esperas.lista.map((x) => x.ms / 60000),
  [2, 3, 1]
)
igual('total 6 min', r.esperas.totalMs / 60000, 6)
igual(
  'a resposta aprovada fica registrada',
  r.esperas.lista.map((x) => x.aprovado),
  [false, true, true]
)
igual(
  'o `frase` do cartão serve de texto',
  r.esperas.lista[1].texto,
  'A SPEC está esperando o seu ok.'
)

console.log('(5) fases')
const f1 = r.fases[0]
const f2 = r.fases[1]
const f3 = r.fases[2]
igual(
  'fase 1: 1 tentativa, dev 120 s, US$ 0,30, ciclo 140 s, teste exit 0, 3 chamadas do dev, repositório',
  [
    f1.tentativas,
    f1.devMs / 1000,
    f1.devCustoUsd,
    f1.cicloMs / 1000,
    f1.testeCodigo,
    f1.chamadasDoDev,
    f1.repositorio
  ],
  [1, 120, 0.3, 140, 0, 3, 'Api']
)
igual(
  'fase 2: 2 tentativas, dev 120 s (60 + 60), US$ 0,45, ciclo 140 s (70 + 70), teste final exit 0 em 2 rodadas',
  [
    f2.tentativas,
    f2.devMs / 1000,
    f2.devCustoUsd,
    f2.cicloMs / 1000,
    f2.testeCodigo,
    f2.testeRodadas
  ],
  [2, 120, 0.45, 140, 0, 2]
)
igual('fase 1 sem verificação medida: n/d (null)', f1.verificacao, null)
igual(
  'fase 2: a última verificação está limpa, mas a tentativa anterior teve NOVA falha',
  [f2.verificacao.novaFalha, f2.verificacao.novaFalhaEmTentativaAnterior],
  [false, true]
)
igual(
  'fase 3 (aberta pela QA): origem qa, sem eventos próprios, nada inventado',
  [f3.origem, f3.devMs, f3.cicloMs, f3.testeCodigo, f3.verificacao],
  ['qa', null, null, null, null]
)
igual('modelo curto', [f1.modelo, f3.modelo], ['sonnet-5', null])

console.log('(6) contexto por chamada')
const porPapel = Object.fromEntries(r.contexto.porPapel.map((x) => [x.chave, x]))
igual(
  'Arquiteta: duas chamadas, maior 450 mil, média 415 mil, ALERTA',
  [
    porPapel.arquiteta.chamadas,
    porPapel.arquiteta.maxCacheLeitura,
    porPapel.arquiteta.mediaCacheLeitura,
    porPapel.arquiteta.alerta
  ],
  [2, 450000, 415000, true]
)
igual(
  'PO: maior 150 mil, média 125 mil, sem alerta',
  [porPapel.po.maxCacheLeitura, porPapel.po.mediaCacheLeitura, porPapel.po.alerta],
  [150000, 125000, false]
)
igual(
  'executor: média 250 mil, maior 300 mil, sem alerta',
  [
    porPapel.executor.mediaCacheLeitura,
    porPapel.executor.maxCacheLeitura,
    porPapel.executor.alerta
  ],
  [250000, 300000, false]
)
igual(
  'só um papel passa de 400 mil (a 380 mil do fechamento está abaixo do limite)',
  r.contexto.porPapel.filter((x) => x.alerta).map((x) => x.chave),
  ['arquiteta']
)
perto('custo estimado da Arquiteta nos usos: 1,20 + 0,40', porPapel.arquiteta.custoUsd, 1.6)
igual(
  'por fase (dev): só a fase 1 tem uso, 2 chamadas',
  r.contexto.porFase.map((x) => [x.chave, x.chamadas, x.maxCacheLeitura]),
  [[1, 2, 300000]]
)
igual('maior cacheLeitura da atividade', r.contexto.maxCacheLeitura, 450000)

console.log('(7) recusas')
igual('uma recusa: Arquiteta, observar_projeto', r.recusas.porPapelEFerramenta, [
  { papel: 'arquiteta', ferramenta: 'observar_projeto', n: 1 }
])
confere(
  'o começo do motivo vem junto',
  r.recusas.exemplos[0].comeco.startsWith('Recusado: o teto de 2 observações'),
  r.recusas.exemplos[0].comeco
)
igual(
  'o teto de observação é contado à parte (não soma de novo)',
  [r.recusas.total, r.recusas.tetosDeObservacao],
  [1, 1]
)

console.log('(8) QA')
igual(
  'dois critérios provados de dois, com o provaPor da SPEC',
  r.qa.criterios.map((k) => [k.id, k.provaPor, k.resultado]),
  [
    ['C1', 'tela', 'passou'],
    ['C2', 'api', 'passou']
  ]
)
igual(
  'uma prova de tela (ok) e uma de API, só do ator qa',
  [r.qa.provasDeTela, r.qa.provasDeTelaOk, r.qa.provasDeApi],
  [1, 1, 1]
)
igual(
  'veredito, rodadas e vereditos do log',
  [r.qa.veredito, r.qa.rodadas, r.qa.vereditos.length],
  ['aprovado', 1, 1]
)

console.log('(9) cabeçalho')
const c = r.cabecalho
igual('estados percorridos (do evento `atividade`, sem repetir)', c.estados, ['spec', 'concluida'])
igual('duração total: da primeira ação à conclusão (38:30)', c.duracaoMs / 1000, 38 * 60 + 30)
igual(
  'esperas pelo Jean 6 min; sem elas 32:30',
  [c.esperaDoJeanMs / 60000, c.duracaoSemEsperaMs / 1000],
  [6, 38 * 60 + 30 - 360]
)
perto('custo total e partes (1,35 fases + 2,65 condução)', c.custo.totalUsd, 4)
perto('condução em % do total', c.custo.conducaoPct, 0.6625)
igual(
  'condução por papel e % da condução',
  c.custo.porPapel.map((p) => [p.papel, p.usd, Math.round(p.pct * 10000) / 10000]),
  [
    ['po', 0.8, 0.3019],
    ['arquiteta', 1.6, 0.6038],
    ['techlead', 0.15, 0.0566],
    ['qa', 0.1, 0.0377]
  ]
)
igual(
  'a condução medida nos eventos uso bate com o custoPorPapelUsd',
  [
    c.custo.porPapelMedidoNosEventos.po,
    c.custo.porPapelMedidoNosEventos.arquiteta,
    c.custo.porPapelMedidoNosEventos.techlead,
    c.custo.porPapelMedidoNosEventos.qa
  ],
  [0.8, 1.6, 0.15, 0.1]
)
perto('soma dos fase-fim: 0,30 + 0,25 + 0,20 + 0,60', c.custo.dosFilhosNosEventosUsd, 1.35)
igual(
  'fases: 3 no total, 2 do plano (aprovado com 2), 1 acrescentada pela QA',
  [
    c.fases.total,
    c.fases.noPlano,
    c.fases.noPlanoAprovado,
    c.fases.acrescentadas,
    c.fases.acrescentadasPorOrigem
  ],
  [3, 2, 2, 1, { qa: 1 }]
)
igual(
  'tentativas: 4, 1 repetida (fase 2)',
  [c.tentativas.total, c.tentativas.repetidas, c.tentativas.fasesRepetidas],
  [4, 1, [2]]
)
igual('triagens 0 (sem campo, sem evento)', c.triagens, 0)
igual(
  'reviews: 1 final real, nenhum parcial',
  [c.reviews.finais, c.reviews.sinteses, c.reviews.parciais],
  [1, 0, 0]
)
igual(
  'QA no cabeçalho: 1 rodada, aprovado, 2 de 2',
  [c.qa.rodadas, c.qa.veredito, c.qa.provados, c.qa.total],
  [1, 'aprovado', 2, 2]
)
igual(
  'documentações 1, pendências 2 (1 virou atividade)',
  [c.documentacoes, c.pendencias, c.pendenciasComAtividade],
  [1, 2, 1]
)
igual(
  'cartões ao Jean: 3, por tipo',
  [c.cartoesAoJean.total, c.cartoesAoJean.porTipo],
  [3, { pergunta: 1, 'gate-spec': 1, 'gate-plano': 1 }]
)
igual(
  'observar_projeto por momento (a perna sem momento usa só o papel)',
  c.observacoes.porMomento,
  { po: 1, 'arquiteta/plano': 3, techlead: 1, qa: 0, 'arquiteta/fechamento': 1 }
)
igual(
  'observar_projeto total 6; recusas 1; pernas 5',
  [c.observacoes.total, c.recusas, c.pernas],
  [6, 1, 5]
)
igual(
  'prompts gravados: 2 arquivos, 14 KB, o maior é o dev',
  [c.prompts.arquivos, c.prompts.bytes, c.prompts.maior.nome],
  [2, 14336, 'dev-fase-1.md']
)
igual(
  'conferência com o atividade.json: tudo bate',
  r.conferencia.map((x) => x.ok),
  [true, true, true, true]
)
igual('JSON sem NaN nem undefined', /NaN|undefined/.test(JSON.stringify(r)), false)

const texto = formatarTexto(r)
console.log('(9a) cartões de comando no ambiente')
{
  // O cartão de comando no ambiente sai como `pergunta` comum, só que com o botão "Executar": é contado à parte.
  igual(
    'tipoDoCartao separa o cartão de comando',
    [
      tipoDoCartao({
        tipo: 'pergunta',
        opcoes: [{ rotulo: 'Executar' }, { rotulo: 'Não executar' }]
      }),
      tipoDoCartao({
        tipo: 'pergunta',
        opcoes: [{ rotulo: 'Executar o plano' }, { rotulo: 'Não executar' }]
      }),
      tipoDoCartao({
        tipo: 'pergunta',
        opcoes: [{ rotulo: 'Só leitura' }, { rotulo: 'Com link' }]
      }),
      tipoDoCartao({ tipo: 'gate-merge' }),
      tipoDoCartao({})
    ],
    ['comando-no-ambiente', 'comando-no-ambiente', 'pergunta', 'gate-merge', 'pergunta']
  )
  const mini = analisar({
    atividade: {
      apelido: 'x',
      slug: 'x',
      titulo: 'Mini',
      objetivo: '',
      estado: 'executando',
      criadaEm: em(0),
      fases: []
    },
    eventos: [
      {
        em: em(0),
        event: 'pergunta',
        id: 'c1',
        tipo: 'pergunta',
        opcoes: [{ rotulo: 'Executar' }]
      },
      { em: em(1), event: 'resposta', id: 'c1', tipo: 'pergunta', aprovado: true },
      {
        em: em(2),
        event: 'pergunta',
        id: 'c2',
        tipo: 'pergunta',
        opcoes: [{ rotulo: 'Só leitura' }]
      },
      { em: em(5), event: 'resposta', id: 'c2', tipo: 'pergunta', aprovado: false },
      { em: em(6), event: 'pergunta', id: 'c3', tipo: 'gate-merge' }
    ].map((x, i) => ({ ...x, seq: i }))
  })
  igual(
    '3 cartões, 1 deles de comando',
    [
      mini.cabecalho.cartoesAoJean.total,
      mini.cabecalho.cartoesAoJean.comandosNoAmbiente,
      mini.cabecalho.cartoesAoJean.porTipo
    ],
    [3, 1, { 'comando-no-ambiente': 1, pergunta: 1, 'gate-merge': 1 }]
  )
  igual(
    'o cartão sem resposta fica marcado, e a espera vai até o fim da atividade',
    [mini.esperas.lista[2].respondida, mini.esperas.lista[2].ms],
    [false, 0]
  )
  confere('o texto mostra SEM RESPOSTA', formatarTexto(mini).includes('SEM RESPOSTA'))
}

console.log('(9b) o texto')
for (const parte of [
  '# Medir teste',
  'condução',
  'po US$ 0,80 (30%)',
  'arquiteta US$ 1,60 (60%)',
  '## 1. Pernas',
  '## 2. Tempo de modelo × ferramenta por perna',
  '## 3. Esperas pelo Jean',
  '## 4. Fases',
  '## 5. Contexto por chamada',
  'ALERTA',
  '## 6. Recusas',
  '## 7. QA',
  '## 8. Conferência',
  'arquiteta/plano',
  'parada: '
]) {
  confere(`o relatório traz "${parte}"`, texto.includes(parte), parte)
}
confere(
  'a fase 2 aparece como "ok (falhou antes)" na verificação',
  texto.includes('ok (falhou antes)')
)
confere('sem NaN, undefined nem Infinity no texto', !/NaN|undefined|Infinity/.test(texto))
igual(
  'formatadores',
  [
    fmtDur(425000),
    fmtDur(45000),
    fmtDur(3_900_000),
    fmtDur(null),
    fmtMin(90000),
    fmtUsd(21.7),
    fmtUsd(0.053),
    fmtUsd(null)
  ],
  ['7m05s', '45s', '1h05m', 'n/d', '1,5 min', 'US$ 21,70', 'US$ 0,053', 'n/d']
)

// ---------------------------------------------------------------------------
// (10) Disco: localização por slug, JSONL compartilhado, backlog
// ---------------------------------------------------------------------------
console.log('(10) disco')
const raiz = mkdtempSync(join(tmpdir(), 'medir-'))
try {
  const viva = join(raiz, 'atividades', SLUG)
  mkdirSync(viva, { recursive: true })
  mkdirSync(join(raiz, 'mikoshi-ponte', 'sessoes'), { recursive: true })
  mkdirSync(join(viva, 'prompts'))
  writeFileSync(join(viva, 'atividade.json'), JSON.stringify(ATIVIDADE))
  writeFileSync(join(viva, 'qa.json'), JSON.stringify(QA))
  writeFileSync(join(viva, 'spec.json'), JSON.stringify(SPEC))
  writeFileSync(join(viva, 'pendencias.json'), JSON.stringify(PENDENCIAS))
  writeFileSync(join(viva, 'prompts', '01-po.md'), 'x'.repeat(2048))
  // JSONL do PROJETO: uma atividade anterior, depois a nossa
  const anterior = [
    { event: 'sessao', em: em(-120) },
    { event: 'atividade', resumo: { slug: 'lab-anterior', estado: 'spec' }, em: em(-119) },
    { event: 'uso', ator: 'arquiteta', cacheLeitura: 999999, custoEstimadoUsd: 9, em: em(-118) }
  ]
  writeFileSync(
    join(raiz, 'mikoshi-ponte', 'sessoes', 'arq-lab.jsonl'),
    [...anterior, ...eventos].map((x) => JSON.stringify(x)).join('\n') + '\n'
  )

  const achou = localizarAtividade('medir-teste', { raiz })
  igual('o slug parcial acha a atividade viva', achou.pasta, viva)
  igual('o slug inteiro também', localizarAtividade(SLUG, { raiz }).pasta, viva)
  igual('a pasta direta também', localizarAtividade(viva, { raiz: '/nao-existe' }).pasta, viva)
  confere(
    'slug desconhecido dá erro legível',
    /não achei/.test(localizarAtividade('zzz', { raiz }).erro ?? '')
  )

  const dados = carregarAtividade(viva, { raiz })
  confere(
    'o JSONL do projeto é achado pela raiz da pasta (…/atividades/<slug> → mikoshi-ponte/sessoes/arq-<apelido>.jsonl)',
    dados.fonteDoJsonl?.endsWith('arq-lab.jsonl'),
    dados.fonteDoJsonl
  )
  igual(
    'só os eventos da NOSSA atividade (a anterior fica de fora)',
    dados.eventos.some((x) => x.cacheLeitura === 999999),
    false
  )
  igual('mesmo número de eventos do JSONL montado', dados.eventos.length, eventos.length)
  const r2 = analisar(dados)
  igual(
    'a análise do disco dá as mesmas pernas e esperas',
    [r2.pernas.map((p) => p.modeloMs), r2.esperas.totalMs],
    [r.pernas.map((p) => p.modeloMs), r.esperas.totalMs]
  )
  igual(
    'a análise do disco lê spec.json, qa.json, pendencias.json e prompts/',
    [r2.qa.criterios[0].provaPor, r2.cabecalho.pendencias, r2.cabecalho.prompts.arquivos],
    ['tela', 2, 1]
  )

  // O backlog: o `sessao.jsonl` mora na pasta e é todo da atividade
  const backlog = join(raiz, 'backlog', 'lab-2026-10-20-arquivada')
  mkdirSync(backlog, { recursive: true })
  writeFileSync(
    join(backlog, 'atividade.json'),
    JSON.stringify({ ...ATIVIDADE, slug: 'lab-2026-10-20-arquivada' })
  )
  writeFileSync(
    join(backlog, 'sessao.jsonl'),
    eventos.map((x) => JSON.stringify(x)).join('\n') + '\n'
  ) // sem evento `atividade` com o slug: vale o arquivo inteiro
  const d3 = carregarAtividade(backlog, { raiz: '/nao-existe' })
  confere(
    'no backlog o sessao.jsonl da pasta é lido e, sem marca de slug, vale inteiro',
    d3.fonteDoJsonl?.endsWith('sessao.jsonl') && d3.eventos.length > 0,
    d3.fonteDoJsonl
  )
  confere(
    'duas atividades com o mesmo pedaço do nome pedem o slug inteiro',
    /mais de uma/.test(localizarAtividade('lab-2026-10', { raiz }).erro ?? '')
  )

  // ---------------------------------------------------------------------------
  // (11) Atividade de antes do G.29: sem agente, sem uso, sem ms, sem custoPorPapelUsd
  // ---------------------------------------------------------------------------
  console.log('(11) atividade antiga')
  const velha = join(raiz, 'backlog', 'lab-2026-09-14-velha')
  mkdirSync(velha, { recursive: true })
  writeFileSync(
    join(velha, 'atividade.json'),
    JSON.stringify({
      apelido: 'lab',
      slug: 'lab-2026-09-14-velha',
      titulo: 'Velha',
      objetivo: 'x',
      estado: 'concluida',
      criadaEm: '2026-09-14T16:28:00Z',
      concluidaEm: '2026-09-14T16:33:00Z',
      custoTotalUsd: 2.2291013,
      custoConducaoUsd: 0.38,
      fases: [{ numero: 1, nome: 'f1', estado: 'ok', tentativa: 1, concluidaEm: '16:30' }]
    })
  )
  writeFileSync(
    join(velha, 'sessao.jsonl'),
    [
      { em: '2026-09-14T16:28:00Z', event: 'sessao', modelo: 'claude-sonnet-5' },
      {
        em: '2026-09-14T16:28:30Z',
        event: 'ferramenta-inicio',
        nome: 'mcp__arquiteta__executar_fase',
        input: { numero: 1 }
      },
      {
        em: '2026-09-14T16:29:16Z',
        event: 'fase-fim',
        sessionId: 's',
        custoUsd: 2.2291013,
        fase: 1
      },
      {
        em: '2026-09-14T16:29:50Z',
        event: 'ferramenta-inicio',
        nome: 'mcp__arquiteta__marcar_fase',
        input: { numero: 1, resultado: 'ok' }
      },
      { em: '2026-09-14T16:33:00Z', event: 'turno-fim', custoUsd: 0.4 }
    ]
      .map((x) => JSON.stringify(x))
      .join('\n') + '\n'
  )
  const rv = analisar(carregarAtividade(velha, { raiz: '/nao-existe' }))
  const tv = formatarTexto(rv)
  igual(
    'uma perna só, a Arquiteta única',
    [rv.pernas.length, rv.pernas[0].papel, rv.pernas[0].custoUsd],
    [1, 'arquiteta', null]
  )
  perto(
    'o custoTotalUsd antigo era só das fases: total = fases + condução',
    rv.cabecalho.custo.totalUsd,
    2.2291013 + 0.38,
    1e-3
  )
  igual(
    'sem custoPorPapelUsd: condução por papel vazia, sem inventar',
    [rv.cabecalho.custo.porPapel.length, rv.cabecalho.maiorCacheLeitura],
    [0, null]
  )
  igual(
    'dev sem ms: null (n/d), e o ciclo da fase vem do executar_fase → marcar_fase (80 s)',
    [rv.fases[0].devMs, rv.fases[0].cicloMs / 1000],
    [null, 80]
  )
  confere(
    'o texto da atividade antiga não tem NaN nem undefined',
    !/NaN|undefined|Infinity/.test(tv) && tv.includes('n/d')
  )
  const vazia = analisar({
    atividade: {
      apelido: 'x',
      slug: 'x',
      titulo: 'Sem nada',
      objetivo: '',
      estado: 'registrada',
      criadaEm: '2026-10-15T10:00:00Z',
      fases: []
    },
    eventos: []
  })
  confere(
    'atividade sem JSONL e sem fases também roda, com aviso',
    formatarTexto(vazia).includes('sem JSONL') && !/NaN|undefined/.test(formatarTexto(vazia))
  )

  // -------------------------------------------------------------------------
  // (12) CLI, --json, --contra
  // -------------------------------------------------------------------------
  console.log('(12) CLI')
  let saida = ''
  const cod = executar(['--raiz', raiz, 'medir-teste'], (t) => (saida += t))
  confere('executar devolve 0 e imprime o relatório', cod === 0 && saida.includes('# Medir teste'))
  saida = ''
  executar(['--raiz', raiz, SLUG, '--json'], (t) => (saida += t))
  const j = JSON.parse(saida)
  igual(
    '--json: o mesmo cabeçalho, para máquina',
    [j.cabecalho.slug, j.cabecalho.cartoesAoJean.total, j.pernas.length],
    [SLUG, 3, 5]
  )
  saida = ''
  executar(['--raiz', raiz, SLUG, '--contra', 'lab-2026-09-14-velha'], (t) => (saida += t))
  confere(
    '--contra imprime as duas colunas lado a lado, com a diferença',
    saida.includes('# Comparação') &&
      saida.includes('cartões ao Jean') &&
      /\s3\s+0\s+-3/.test(saida),
    saida.slice(0, 400)
  )
  const cmp = formatarComparacao(r, rv, 'nova', 'velha')
  confere(
    'a comparação traz o custo, a condução e a diferença em dinheiro',
    cmp.includes('custo total') && cmp.includes('condução %') && cmp.includes('US$')
  )
  saida = ''
  executar(
    ['--raiz', raiz, SLUG, '--contra', 'lab-2026-09-14-velha', '--json'],
    (t) => (saida += t)
  )
  igual('--json com --contra traz a, b e a comparação', Object.keys(JSON.parse(saida)), [
    'a',
    'b',
    'comparacao'
  ])
  igual('argumentos', lerArgumentos(['x', '--contra', 'y', '--json', '--raiz', 'r']), {
    pastaOuSlug: 'x',
    contra: 'y',
    json: true,
    raiz: 'r',
    sessao: null,
    ajuda: false
  })
  let lancou = false
  try {
    lerArgumentos(['--que-nao-existe'])
  } catch {
    lancou = true
  }
  confere('opção desconhecida é erro', lancou)
  saida = ''
  igual(
    'sem argumento mostra a ajuda e sai 2',
    [executar([], (t) => (saida += t)), saida.includes('npm run medir')],
    [2, true]
  )
} finally {
  rmSync(raiz, { recursive: true, force: true })
}

console.log(
  falhas === 0
    ? `\nOK: ${total}/${total} casos passaram.`
    : `\nFALHOU: ${falhas} de ${total} casos.`
)
process.exit(falhas === 0 ? 0 : 1)
