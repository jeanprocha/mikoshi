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
  avaliarGabarito,
  cabecalhoDaRegua,
  carregarAtividade,
  compararCodigo,
  contarDiff,
  esperasDoJean,
  eventosDoSlug,
  executar,
  fmtDur,
  fmtMin,
  fmtUsd,
  formatarCodigo,
  formatarComparacao,
  formatarJuiz,
  formatarTexto,
  lerArgumentos,
  lerCaminho,
  lerCodigoDaRodada,
  lerJsonl,
  linhaDaRegua,
  localizarAtividade,
  montarPernas,
  recorteDaAtividade,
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
e(38, 30, 'juiz-avaliou', { nota: 8, custoUsd: 0.05 }) // depois de concluída: não é tempo da atividade (ver o fim da perna 5)
// A trilha de fundo, que cobra à parte das fases e da condução: 0,02 + 0,05 + 0,08 = 0,15 (o `pulou` sem sessão não cobra)
e(38, 31, 'historiador-escreveu', { tipo: 'conclusao', custoUsd: 0.02 })
e(38, 32, 'documentacao', { slug: SLUG, repositorio: 'Api', arquivos: ['docs/.IA/a.md'], custoUsd: 0.08 })
e(38, 33, 'documentador-pulou', { slug: SLUG, repositorio: 'Web', motivo: 'clone sujo' })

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
perto('condução em % do total (0 a 100, como o gabarito e a régua falam)', c.custo.conducaoPct, 66.25)
perto('a fração da condução fica à parte, para o texto', c.custo.conducaoFracao, 0.6625)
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
// O fundo cobra fora das fases e da condução: historiador 0,02 + juiz 0,05 + documentação 0,08; o `documentador-pulou`
// sem custoUsd (pulou antes de chamar a sessão) não entra, e sem nenhum evento com custo o campo é null, não zero.
perto('custo do fundo somado dos eventos (historiador + juiz + documentador)', c.custo.fundoUsd, 0.15)
igual(
  'sem evento de fundo com custo, fundoUsd é null',
  analisar({
    atividade: ATIVIDADE,
    eventos: eventos
      .filter((v) => !['historiador-escreveu', 'juiz-avaliou', 'documentacao'].includes(v.event))
      .map((v, i) => ({ ...v, seq: i })),
    spec: SPEC,
    plano: PLANO,
    qa: QA,
    pendencias: PENDENCIAS
  }).cabecalho.custo.fundoUsd,
  null
)
// 20/11: com o papel `documentador` gravado, o documentador já está no total e não entra de novo no fundo.
{
  const comPapel = analisar({
    atividade: { ...ATIVIDADE, custoPorPapelUsd: { ...(ATIVIDADE.custoPorPapelUsd ?? {}), documentador: 0.08 } },
    eventos: eventos.map((v, i) => ({ ...v, seq: i })),
    spec: SPEC,
    plano: PLANO,
    qa: QA,
    pendencias: PENDENCIAS
  })
  perto('com o papel documentador no atividade.json, o fundo é só historiador + juiz (0,07)', comPapel.cabecalho.custo.fundoUsd, 0.07)
  perto('e o documentador aparece como já incluído no total', comPapel.cabecalho.custo.documentadorNoTotalUsd, 0.08)
  confere('o texto diz "já incluído no total"', formatarTexto(comPapel).split('\n').some((l) => l.startsWith('fundo') && l.includes('já incluído no total')), formatarTexto(comPapel).split('\n').find((l) => l.startsWith('fundo')))
  igual('atividade antiga, sem o papel, segue como hoje', [c.custo.documentadorNoTotalUsd, c.custo.fundoUsd], [null, 0.15])
}
confere(
  'a seção de custo da tela traz a linha do fundo',
  formatarTexto(r).split('\n').some((l) => l.startsWith('fundo') && l.includes('US$ 0,15')),
  formatarTexto(r).split('\n').find((l) => l.startsWith('fundo'))
)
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
    gabarito: null,
    juiz: false,
    diffContra: null,
    ajuda: false
  })
  igual('argumentos: --juiz e --diff-contra (G30)', [lerArgumentos(['x', '--juiz']).juiz, lerArgumentos(['x', '--diff-contra', 'p']).diffContra, lerArgumentos(['x']).diffContra], [true, 'p', null])
  igual('--gabarito recebe o arquivo', lerArgumentos(['x', '--gabarito', 'g.json']).gabarito, 'g.json')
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

// ---------------------------------------------------------------------------
// (13) a rodada 0 em miniatura (28/10): a perna da PO que antecede o iniciar_atividade, a composição do custo, o plano.json,
//      os tetos e as sessões, o dublê do Jean e o gabarito. Um JSONL só, montado à mão, com os números para dar conta de cabeça.
//
//   po (nova)        0:00 → 5:02   observar 1 (+ a cópia "detalhe", que não conta); uso 0,50      <- ANTES do `atividade`... depois do agente
//   po (retomada)    5:02 → 6:00   gate da SPEC respondido pelo DUBLÊ (20 s); uso 0,30
//   arq/plano (nova) 6:00 → 9:00   sessao-nova por contexto grande; teto 2; 3 observações (a 3ª recusada pelo teto)
//   techlead (fork)  9:00 → 12:00  executar_fases [1,2]; devs 1,00 + 0,50; uma recusa "fora do papel"
//   qa (nova)       12:00 → 13:00  uma pergunta ao Jean (20 s, respondida por ele)
//   arq/fech (ret.) 13:00 → 15:00  revisor 2,00; observador (uso) 0,40; documentações 0,30 + 0,20; gate do merge sem resposta
// ---------------------------------------------------------------------------
console.log('(13) a rodada 0 em miniatura')
{
  const SLUG2 = 'lab-2026-10-28-rodada-zero'
  const ev2 = []
  /** Evento no instante m:s (+ ms) desde as 10:00Z. A ponte de 28/10 grava `agente`/`hooks-da-perna`/`sessao-nova` ANTES do `sessao`. */
  const x = (m, s, event, campos = {}, ms = 0) =>
    ev2.push({ em: new Date(T0 + (m * 60 + s) * 1000 + ms).toISOString(), event, ...campos })
  const ferr = (m, s, ator, nome, id, extra = {}) =>
    x(m, s, 'ferramenta-inicio', { ator, toolUseId: id, nome: `mcp__arquiteta__${nome}`, input: {}, ...extra })

  // PO, 1ª perna: o `agente` (motivo inicio) vem ANTES do `sessao` e do `atividade` que dá o slug
  x(0, 0, 'agente', { ator: 'po', papel: 'po', modelo: 'claude-opus-5', motivo: 'inicio', sessao: 'nova' })
  x(0, 3, 'sessao', { ator: 'po', sessionId: 'aaaa1111-0000', modelo: 'claude-opus-5', papel: 'po', sessao: 'nova' })
  // A ponte repete o `atividade` com o slug depois de cada `sessao` (é o que re-ancora o JSONL compartilhado)
  const ativ = (m, s, estado) =>
    x(m, s, 'atividade', { ator: 'arquiteta', resumo: { projeto: 'lab', slug: SLUG2, titulo: 'Rodada zero', estado } })
  ativ(0, 5, 'recebida')
  x(0, 10, 'uso', { ator: 'po', modelo: 'claude-opus-5', entrada: 1, saida: 1, cacheEscrita: 0, cacheLeitura: 50000, custoEstimadoUsd: 0.5 })
  ferr(0, 20, 'po', 'observar_projeto', 'p1')
  x(0, 20, 'ferramenta-inicio', { nome: 'observar_projeto', detalhe: true, input: {} }) // a cópia "detalhe": sem ator, não conta
  x(0, 30, 'ferramenta-resultado', { ator: 'po', toolUseId: 'p1', nome: 'mcp__arquiteta__observar_projeto', ok: true, ms: 10000 })
  x(5, 0, 'interrompido', { ator: 'po' })
  // PO, 2ª perna: retomada da mesma sessão
  x(5, 2, 'agente', { ator: 'po', papel: 'po', modelo: 'claude-opus-5', motivo: 'retomada', sessao: 'retomada', sessaoDe: 'aaaa1111-0000' })
  x(5, 3, 'sessao', { ator: 'po', sessionId: 'aaaa1111-0000', modelo: 'claude-opus-5', papel: 'po', sessao: 'retomada' })
  ativ(5, 4, 'spec')
  x(5, 10, 'pergunta', { ator: 'po', id: 'g1', tipo: 'gate-spec', texto: 'SPEC…' })
  x(5, 30, 'resposta', { ator: 'jean', id: 'g1', tipo: 'gate-spec', texto: 'ok', aprovado: true, respondidoPor: 'duble' })
  x(5, 40, 'uso', { ator: 'po', modelo: 'claude-opus-5', entrada: 1, saida: 1, cacheEscrita: 0, cacheLeitura: 60000, custoEstimadoUsd: 0.3 })
  // Arquiteta do plano: o contexto da retomada estourou o teto do modelo e a sessão nasceu nova
  x(6, 0, 'sessao-nova', { ator: 'arquiteta', motivo: 'contexto-grande', papel: 'arquiteta', momento: 'plano', retomadaDescartada: 'bbbb2222-0000', razao: 'tokens', tokens: 159079, teto: 150000 })
  x(6, 0, 'agente', { ator: 'arquiteta', papel: 'arquiteta', momento: 'plano', modelo: 'claude-opus-5', motivo: 'troca', sessao: 'nova' }, 500)
  x(6, 0, 'hooks-da-perna', { ator: 'arquiteta', papel: 'arquiteta', momento: 'plano', teto: 2, matchers: ['mcp__arquiteta__assumir_atividade', 'mcp__arquiteta__observar_projeto'] }, 600)
  x(6, 2, 'sessao', { ator: 'arquiteta', sessionId: 'bbbb2222-1111', modelo: 'claude-opus-5', papel: 'arquiteta', momento: 'plano', sessao: 'nova' })
  ativ(6, 3, 'plano')
  ferr(6, 10, 'arquiteta', 'observar_projeto', 'a1')
  x(6, 10, 'hook-observacao', { ator: 'arquiteta', tool: 'mcp__arquiteta__observar_projeto', toolUseId: 'a1', n: 1, teto: 2 })
  x(6, 40, 'ferramenta-resultado', { ator: 'arquiteta', toolUseId: 'a1', nome: 'mcp__arquiteta__observar_projeto', ok: true, ms: 30000 })
  ferr(6, 50, 'arquiteta', 'observar_projeto', 'a2')
  x(6, 50, 'hook-observacao', { ator: 'arquiteta', tool: 'mcp__arquiteta__observar_projeto', toolUseId: 'a2', n: 2, teto: 2 })
  x(7, 20, 'ferramenta-resultado', { ator: 'arquiteta', toolUseId: 'a2', nome: 'mcp__arquiteta__observar_projeto', ok: true, ms: 30000 })
  ferr(7, 30, 'arquiteta', 'observar_projeto', 'a3')
  x(7, 30, 'hook-observacao', { ator: 'arquiteta', tool: 'mcp__arquiteta__observar_projeto', toolUseId: 'a3', n: 3, teto: 2 })
  x(7, 30, 'observacao-recusada', { ator: 'arquiteta', papel: 'arquiteta', momento: 'plano', n: 3 })
  x(7, 31, 'ferramenta-resultado', { ator: 'arquiteta', toolUseId: 'a3', nome: 'mcp__arquiteta__observar_projeto', ok: false, ms: 50, resumo: 'Recusado: teto de 2 observações nesta perna.' })
  ferr(8, 0, 'arquiteta', 'procurar_consumidores', 'a4')
  ferr(8, 10, 'arquiteta', 'consultar_ambiente', 'a5')
  // Techlead por fork; sem teto de observação (o gancho dele não registra observar_projeto)
  x(9, 0, 'agente', { ator: 'techlead', papel: 'techlead', modelo: 'claude-sonnet-5', motivo: 'troca', sessao: 'fork', sessaoDe: 'bbbb2222-1111' })
  x(9, 0, 'hooks-da-perna', { ator: 'techlead', papel: 'techlead', momento: null, teto: null, matchers: ['mcp__arquiteta__assumir_atividade'] }, 10)
  x(9, 2, 'sessao', { ator: 'techlead', sessionId: 'cccc3333-0000', modelo: 'claude-sonnet-5', papel: 'techlead', sessao: 'fork' })
  ativ(9, 3, 'executando')
  ferr(9, 10, 'techlead', 'executar_fases', 'z1', { input: { numeros: [1, 2] } })
  x(9, 15, 'paralelo-inicio', { ator: 'techlead', fases: [1, 2] })
  x(9, 30, 'ferramenta-resultado', { ator: 'techlead', toolUseId: 'zx', nome: 'mcp__arquiteta__ver_tela', ok: false, ms: 5, resumo: 'Recusado: ver_tela está fora do papel do techlead; as dele são executar_fase, julgar_fase.' })
  x(11, 0, 'fase-fim', { ator: 'executor', fase: 1, subtype: 'success', sessionId: 'd1', custoUsd: 1.0, ms: 100000, modelo: 'claude-sonnet-5', resultado: 'pronto' })
  x(11, 10, 'fase-fim', { ator: 'executor', fase: 2, subtype: 'success', sessionId: 'd2', custoUsd: 0.5, ms: 100000, modelo: 'claude-sonnet-5', resultado: 'pronto' })
  x(11, 20, 'verificacao-da-fase', { numero: 1, resultados: [{ comando: 'npm run lint', codigo: 1, antes: 0 }] })
  x(11, 30, 'verificacao-da-fase', { numero: 2, resultados: [{ comando: 'npm run lint', codigo: 0, antes: 0 }] })
  // QA em sessão nova; uma pergunta que o Jean respondeu (20 s)
  x(12, 0, 'agente', { ator: 'qa', papel: 'qa', modelo: 'claude-haiku-4-5', motivo: 'troca', sessao: 'nova' })
  x(12, 10, 'tela', { ator: 'qa', ok: true, passos: 1, passos_ok: 1, ms: 1000 })
  x(12, 20, 'pergunta', { ator: 'qa', id: 'q1', tipo: 'pergunta', texto: 'Qual o login?' })
  x(12, 40, 'resposta', { ator: 'jean', id: 'q1', tipo: 'pergunta', texto: 'demo', aprovado: false })
  // Fechamento: retoma a sessão da Arquiteta do plano; revisor, observador e documentações
  x(13, 0, 'agente', { ator: 'arquiteta', papel: 'arquiteta', momento: 'fechamento', modelo: 'claude-opus-5', motivo: 'troca', sessao: 'retomada', sessaoDe: 'bbbb2222-1111' })
  x(13, 0, 'hooks-da-perna', { ator: 'arquiteta', papel: 'arquiteta', momento: 'fechamento', teto: 2, matchers: ['mcp__arquiteta__observar_projeto'] }, 10)
  x(13, 10, 'fase-fim', { ator: 'revisor', subtype: 'success', sessionId: 'r1', custoUsd: 2.0, ms: 60000, modelo: 'claude-opus-5', resultado: '[corrige] x' })
  x(13, 20, 'uso', { ator: 'observador', modelo: 'claude-haiku-4-5', entrada: 1, saida: 1, cacheEscrita: 0, cacheLeitura: 10000, custoEstimadoUsd: 0.4 })
  x(13, 30, 'documentacao-feita', { ator: 'arquiteta', id: 'd-1', arquivos: ['docs/a.md'], modelo: 'claude-sonnet-5', custoUsd: 0.3, ms: 1000 })
  x(13, 40, 'documentacao-feita', { ator: 'arquiteta', id: 'd-2', arquivos: ['docs/b.md'], modelo: 'claude-sonnet-5', custoUsd: 0.2, ms: 1000 })
  x(15, 0, 'pergunta', { ator: 'arquiteta', id: 'm1', tipo: 'gate-merge', texto: 'Posso fazer o merge?' })

  const fase = (numero, origem, extra = {}) => ({ numero, nome: `f${numero}`, origem, estado: 'ok', tentativa: 1, ...extra })
  const ATIV2 = {
    apelido: 'lab',
    slug: SLUG2,
    titulo: 'Rodada zero',
    objetivo: 'x',
    estado: 'aguardando-merge',
    criadaEm: new Date(T0 + 5000).toISOString(), // o iniciar_atividade grava depois do 1º `agente`
    custoFasesUsd: 4.4,
    custoConducaoUsd: 1.0,
    custoTotalUsd: 5.4,
    custoPorPapelUsd: { po: 0.8, arquiteta: 0.1, techlead: 0.1 },
    documentacoes: [{ id: 'd-1' }, { id: 'd-2' }],
    fases: [
      fase(1, 'plano', { repositorio: 'Api' }),
      fase(2, 'plano', { repositorio: 'Web' }),
      fase(3, 'review', { repositorio: 'Web', acrescentadaEm: new Date(T0 + 13 * 60000).toISOString() }),
      fase(4, 'ja-existia', { repositorio: 'Web', acrescentadaEm: new Date(T0 + 12 * 60000).toISOString() })
    ]
  }
  const PLANO2 = {
    fases: [{ numero: 1, origem: 'plano' }, { numero: 2, origem: 'plano' }, { numero: 3, origem: 'review' }],
    qa: { exigida: false }
  }
  const SPEC2 = {
    criterios: [
      { id: 'C1', provaPor: 'tela' },
      { id: 'C2', provaPor: 'tela' },
      { id: 'C3', provaPor: 'api' }
    ],
    contrato: { muda: true },
    perguntasParaArquiteta: ['Qual   método\n do Ctrl-e?']
  }
  const montar = (ativ = ATIV2, plano = PLANO2) =>
    analisar({
      atividade: ativ,
      eventos: ev2.map((v, i) => ({ ...v, seq: i })),
      plano,
      spec: SPEC2
    })
  const r2 = montar()

  console.log('(13a) a perna anterior ao `atividade` entra')
  {
    // O mesmo JSONL, com `sessao` antes do `atividade`, como a ponte grava: o `agente` motivo inicio não pode cair no reset.
    const completo = ev2.map((v, i) => ({ ...v, seq: i }))
    const doSlug = eventosDoSlug(completo, SLUG2)
    igual('o 1º evento da atividade é o `agente` da PO, e nada some', [doSlug[0].event, doSlug.length], ['agente', ev2.length])
    // início do arquivo, abertura sem dono (atual === null)
    igual(
      'abertura (agente, hooks) antes do sessao vai junto da atividade que vem depois',
      eventosDoSlug(
        [
          { event: 'agente', motivo: 'inicio', em: em(0, 0), seq: 0 },
          { event: 'hooks-da-perna', em: em(0, 1), seq: 1 },
          { event: 'sessao', em: em(0, 2), seq: 2 },
          { event: 'atividade', resumo: { slug: 'y' }, em: em(0, 3), seq: 3 },
          { event: 'texto', em: em(0, 4), seq: 4 }
        ],
        'y'
      ).map((v) => v.event),
      ['agente', 'hooks-da-perna', 'sessao', 'atividade', 'texto']
    )
    // meio do arquivo: o `agente inicio` da NOVA atividade vem depois de eventos da anterior e não é dela
    const dois = [
      { event: 'atividade', resumo: { slug: 'anterior' }, em: em(-20), seq: 0 },
      { event: 'texto', em: em(-19), seq: 1 },
      { event: 'agente', motivo: 'inicio', em: em(0, 0), seq: 2 },
      { event: 'sessao', em: em(0, 2), seq: 3 },
      { event: 'atividade', resumo: { slug: 'nova' }, em: em(0, 3), seq: 4 }
    ]
    igual('o agente inicio é da atividade nova', eventosDoSlug(dois, 'nova').map((v) => v.event), ['agente', 'sessao', 'atividade'])
    igual('e deixa de ser da anterior', eventosDoSlug(dois, 'anterior').map((v) => v.event), ['atividade', 'texto'])
    // retomada da mesma atividade: o agente (motivo retomada) fica onde estava, sem sumir nem duplicar
    const retoma = [
      { event: 'sessao', em: em(0, 0), seq: 0 },
      { event: 'atividade', resumo: { slug: 'y' }, em: em(0, 1), seq: 1 },
      { event: 'agente', motivo: 'retomada', em: em(5, 0), seq: 2 },
      { event: 'sessao', em: em(5, 1), seq: 3 },
      { event: 'atividade', resumo: { slug: 'y' }, em: em(5, 2), seq: 4 },
      { event: 'texto', em: em(5, 3), seq: 5 }
    ]
    igual(
      'uma retomada não perde nem duplica o agente',
      eventosDoSlug(retoma, 'y').map((v) => v.event).sort(),
      ['agente', 'atividade', 'atividade', 'sessao', 'sessao', 'texto']
    )
    igual(
      'seis pernas, a 1ª da PO desde o primeiro `agente`',
      r2.pernas.map((p) => `${p.papel}${p.momento ? '/' + p.momento : ''}`),
      ['po', 'po', 'arquiteta/plano', 'techlead', 'qa', 'arquiteta/fechamento']
    )
    igual('a 1ª perna começa às 10:00:00 (antes da criação, 10:00:05)', r2.pernas[0].inicio, T0)
    igual('duração da 1ª perna: até a retomada, 5:02', r2.pernas[0].duracaoMs / 1000, 302)
    perto('o custo da PO antes do `atividade` entra na perna 1', r2.pernas[0].custoUsd, 0.5)
    perto('e o da retomada na perna 2', r2.pernas[1].custoUsd, 0.3)
    igual('chamadas da 1ª perna (a cópia "detalhe" não conta)', [r2.pernas[0].chamadas, r2.pernas[0].observacoes], [1, 1])
    igual(
      'como cada sessão começou (e o `sessao-nova` gravado ANTES do agente vale para a perna dele)',
      r2.pernas.map((p) => p.sessao),
      ['nova', 'retomada', 'nova', 'fork', 'nova', 'retomada']
    )
    igual('o fork e a retomada guardam de onde vieram', [r2.pernas[1].sessaoDe, r2.pernas[3].sessaoDe], ['aaaa1111-0000', 'bbbb2222-1111'])
    const t2 = formatarTexto(r2)
    confere('o cabeçalho mostra a 1ª perna junto da criação', t2.includes('(1ª perna: po às 10:00:00)'), t2.split('\n').find((l) => l.startsWith('criada')))
    igual('a duração da atividade conta desde o 1º agente (10:00:00), não desde a criação (10:00:05)', r2.cabecalho.duracaoMs, 15 * 60000)
  }

  console.log('(13b) composição do custo das fases')
  {
    const c0 = r2.conferencia[0]
    igual(
      'devs 1,50 + revisor 2,00 + documentações 0,50 + observações 0,40 = 4,40: bate',
      [c0.estado, c0.ok, c0.eventos, c0.atividade, c0.residuo],
      ['ok', true, 4.4, 4.4, 0]
    )
    igual(
      'a composição diz de onde veio cada parcela',
      c0.composicao.map((p) => [p.rotulo, p.usd, p.n, p.fonte]),
      [
        ['devs', 1.5, 2, 'fase-fim'],
        ['revisores', 2, 1, 'fase-fim'],
        ['documentações', 0.5, 2, 'documentacao-feita'],
        ['observações', 0.4, 1, 'estimativa dos uso']
      ]
    )
    const t2 = formatarTexto(r2)
    confere('o texto traz a composição', t2.includes('devs US$ 1,50 (2, fase-fim) + revisores US$ 2,00 (1, fase-fim) + documentações US$ 0,50 (2, documentacao-feita)'))
    // o log tem só a estimativa do observador; o SDK cobrou mais: resíduo que cabe nas observações é "explicado", não DIVERGE
    const explicado = montar({ ...ATIV2, custoFasesUsd: 4.7 }).conferencia[0]
    igual('resíduo de 0,30 dentro do tamanho das observações: explicado', [explicado.estado, explicado.ok, explicado.residuo], ['explicado', true, 0.3])
    const diverge = montar({ ...ATIV2, custoFasesUsd: 9 }).conferencia[0]
    igual('resíduo maior que as observações: DIVERGE', [diverge.estado, diverge.ok], ['diverge', false])
    const abaixo = montar({ ...ATIV2, custoFasesUsd: 3 }).conferencia[0]
    igual('custo da atividade MENOR que os eventos: DIVERGE', [abaixo.estado, abaixo.ok], ['diverge', false])
    confere('o texto escreve DIVERGE onde diverge', /DIVERGE\s+custoFasesUsd/.test(formatarTexto(montar({ ...ATIV2, custoFasesUsd: 9 }))))
  }

  console.log('(13c) fases do plano.json × atividade.json')
  {
    const cp = r2.conferencia.find((v) => v.item.startsWith('fases do plano.json'))
    igual(
      'a fase de review está nos dois; a da devolução da QA (ja-existia) não entra no plano.json: explicado',
      [cp.eventos, cp.atividade, cp.estado, cp.ok],
      [3, 4, 'explicado', true]
    )
    confere('a nota diz a fase e a limitação', cp.nota.includes('fase(s) 4') && cp.nota.includes('limitação conhecida'), cp.nota)
    // 16/11 (rodada 8 da REIN, item C): a fase dispensada pela triagem fica `ok`, mas não foi entregue: a medição a conta à parte.
    const comDispensada = montar({ ...ATIV2, fases: ATIV2.fases.map((f, i) => (i === 1 ? { ...f, dispensada: { motivo: 'substituída pela fase 5 da triagem t-1', triagem: 't-1', em: '2026-10-28T10:30:00Z' } } : f)) })
    igual('a fase dispensada pela triagem é contada à parte: total, dispensadas e entregues', [comDispensada.cabecalho.fases.total, comDispensada.cabecalho.fases.dispensadas, comDispensada.cabecalho.fases.entregues], [r2.cabecalho.fases.total, 1, r2.cabecalho.fases.total - 1])
    confere('o texto diz quantas foram dispensadas e quantas entregues', formatarTexto(comDispensada).includes('1 dispensada(s) pela triagem'))
    igual('sem fase dispensada, o campo é zero e o texto não muda', [r2.cabecalho.fases.dispensadas, formatarTexto(r2).includes('dispensada(s)')], [0, false])
    const qaPura = montar({ ...ATIV2, fases: [...ATIV2.fases.slice(0, 3), fase(4, 'qa', { acrescentadaEm: ATIV2.fases[3].acrescentadaEm })] })
    igual('origem qa também é a limitação conhecida', qaPura.conferencia.find((v) => v.item.startsWith('fases do plano.json')).estado, 'explicado')
    const outra = montar({ ...ATIV2, fases: [...ATIV2.fases, fase(5, 'triagem', { acrescentadaEm: ATIV2.fases[3].acrescentadaEm })] })
    const co = outra.conferencia.find((v) => v.item.startsWith('fases do plano.json'))
    igual('uma fase de triagem ausente do plano.json é DIVERGE de verdade', [co.estado, co.ok], ['diverge', false])
    const semNada = montar({ ...ATIV2, fases: ATIV2.fases.slice(0, 3) }).conferencia.find((v) => v.item.startsWith('fases do plano.json'))
    igual('tudo igual: ok, sem nota', [semNada.estado, semNada.nota], ['ok', null])
  }

  console.log('(13d) tetos e sessões')
  {
    const tp = r2.tetos.porPerna
    igual('teto e gancho da Arquiteta do plano: 2, com observar_projeto, 3 passaram, maior n 3, 1 recusada', [tp[2].valor, tp[2].gancho, tp[2].hookObservacao, tp[2].maiorN, tp[2].recusadasPeloTeto], [2, { teto: 2, observarNoGancho: true }, 3, 3, 1])
    igual('o techlead não tem teto e o gancho dele não registra observar_projeto', [tp[3].valor, tp[3].gancho], [null, { teto: null, observarNoGancho: false }])
    igual('a PO não tem hooks-da-perna: gancho n/d', [tp[0].valor, tp[0].gancho], [null, null])
    igual('o fechamento: teto 2', [tp[5].valor, tp[5].gancho.observarNoGancho], [2, true])
    igual('recusas do teto no total', r2.tetos.recusadasPeloTeto, 1)
    igual(
      'a sessao-nova por contexto grande, com razão e tokens × teto, vale para a perna que ela abriu',
      r2.tetos.sessoesNovas.map((s) => [s.perna, s.papel, s.momento, s.motivo, s.razao, s.tokens, s.teto, s.descartada]),
      [[3, 'arquiteta', 'plano', 'contexto-grande', 'tokens', 159079, 150000, 'bbbb2222-0000']]
    )
    igual('retomadas e forks', [r2.tetos.retomadas, r2.tetos.forks, r2.tetos.sessoesNovasPorContexto], [2, 1, 1])
    igual(
      'quem retomou/forkou de onde',
      r2.tetos.retomadasEForks.map((v) => [v.perna, v.tipo, v.de]),
      [[2, 'retomada', 'aaaa1111-0000'], [4, 'fork', 'bbbb2222-1111'], [6, 'retomada', 'bbbb2222-1111']]
    )
    const t2 = formatarTexto(r2)
    confere('a seção 9 existe', t2.includes('## 9. Tetos e sessões'))
    confere('mostra 159 mil × 150 mil e a razão', /contexto-grande\s+tokens\s+159 mil × 150 mil/.test(t2))
    confere('mostra o fork e a retomada com a sessão de origem', t2.includes('perna 4 techlead: fork da sessão bbbb2222') && t2.includes('perna 2 po: retomada da sessão aaaa1111'))
    confere('marca o gancho sem observar_projeto como NÃO', /techlead\s+-\s+NÃO/.test(t2))
    igual('o cabeçalho do JSON resume', r2.cabecalho.tetos, { recusasDoTeto: 1, sessoesNovasPorContexto: 1, retomadas: 2, forks: 1 })
    confere('o cabeçalho do texto resume', t2.includes('1 recusa(s) do teto de observações · 1 sessão(ões) nova(s) por contexto grande · retomadas 2 · forks 1'))
    // no --contra
    const cmp = formatarComparacao(r2, r2)
    confere('a comparação traz os números novos', ['recusas do teto de observação', 'sessões novas por contexto grande', 'retomadas', 'forks', 'ritmo do dublê'].every((s) => cmp.includes(s)))
    // atividade antiga (sem hooks-da-perna): n/d, sem inventar zero
    const antiga = analisar({ atividade: { apelido: 'x', slug: 'x', titulo: 'Antiga', objetivo: '', estado: 'concluida', criadaEm: '2026-09-01T10:00:00Z', fases: [] }, eventos: [] })
    confere('sem hooks-da-perna a seção mostra n/d', formatarTexto(antiga).includes('## 9. Tetos e sessões') && !/NaN|undefined/.test(formatarTexto(antiga)))
    igual('no fluxo antigo o porMomento não ganha momentos inventados', Object.keys(antiga.cabecalho.observacoes.porMomento), ['arquiteta'])
  }

  console.log('(13e) o dublê do Jean não é espera')
  {
    const l = r2.esperas.lista
    igual('os três cartões, com papel', l.map((v) => [v.id, v.tipo, v.papel]), [['g1', 'gate-spec', 'po'], ['q1', 'pergunta', 'qa'], ['m1', 'gate-merge', 'arquiteta']])
    igual('quem respondeu', l.map((v) => v.respondidoPor), ['duble', 'jean', 'jean'])
    igual('o que cada um virou', l.map((v) => v.resposta), ['aprovou', 'respondeu', 'sem-resposta'])
    igual('a espera pelo Jean é só a da pergunta da QA (20 s); o dublê fica à parte', [r2.esperas.totalMs / 1000, r2.esperas.dubleMs / 1000], [20, 20])
    igual('o cabeçalho separa as duas', [r2.cabecalho.esperaDoJeanMs / 1000, r2.cabecalho.ritmoDoDubleMs / 1000], [20, 20])
    const t2 = formatarTexto(r2)
    confere('a seção 3 ganha a coluna e a linha do ritmo do dublê', /quem respondeu/.test(t2) && /dublê\s+aprovou/.test(t2) && t2.includes('ritmo do dublê: 0,3 min em 1 cartão(ões) (fora da espera pelo Jean)'))
    confere('o cabeçalho de duração fala do dublê', t2.includes('(e 0,3 min de ritmo do dublê, que não conta como espera)'))
    igual('o cartão do dublê conta no total de cartões e no campo próprio', [r2.cabecalho.cartoesAoJean.total, r2.cabecalho.cartoesAoJean.respondidosPeloDuble, r2.cabecalho.cartoesAoJean.semComando, r2.cabecalho.cartoesAoJean.comando], [3, 1, 3, 0])
    // sem dublê, uma resposta do Jean (padrão) continua sendo espera
    igual('resposta sem respondidoPor é do Jean', esperasDoJean([{ event: 'pergunta', id: 'a', em: em(0), tipo: 'pergunta' }, { event: 'resposta', id: 'a', em: em(1) }], 0).lista[0].respondidoPor, 'jean')
  }

  console.log('(13e2) 21/11: o cartão devolvido pela conferência do chat não é cartão do dono')
  {
    const base = ev2.length
    const T = (m, s) => new Date(T0 + (m * 60 + s) * 1000).toISOString()
    ev2.push({ em: T(16, 0), event: 'pergunta', ator: 'arquiteta', id: 'cx1', tipo: 'gate-merge', texto: 'Posso fazer o merge? (devolvido pelo chat)' })
    ev2.push({ em: T(17, 30), event: 'resposta', id: 'cx1', aprovado: false, respondidoPor: 'chat' })
    try {
      const rc = montar()
      const linha = rc.esperas.lista.find((v) => v.id === 'cx1')
      igual('a linha é do chat', linha.respondidoPor, 'chat')
      igual('o total de espera não soma o 1,5 min do chat', [linha.ms, rc.esperas.totalMs], [90000, rc.esperas.lista.filter((v) => v.respondidoPor === 'jean').reduce((t, v) => t + v.ms, 0)])
      igual('o cabeçalho conta um cartão a menos que a lista, e o chat à parte', [rc.cabecalho.cartoesAoJean.total, rc.cabecalho.cartoesAoJean.respondidosPeloChat, rc.cabecalho.cartoesAoJean.porTipo['gate-merge']], [r2.cabecalho.cartoesAoJean.total, 1, r2.cabecalho.cartoesAoJean.porTipo['gate-merge']])
      const tc = formatarTexto(rc)
      confere('a coluna diz "chat (conferência)" e não "Jean" para ele', /gate-merge[^\n]*chat \(conferência\)\s+não aprovou/.test(tc), tc.split('\n').filter((l) => l.includes('devolvido pelo chat')).join('|'))
      confere('o total fala só dos cartões do dono', tc.includes(`esperando o Jean em ${rc.esperas.lista.length - 1 - rc.esperas.lista.filter((v) => v.respondidoPor === 'duble').length} cartão(ões)`))
    } finally {
      ev2.length = base
    }
  }

  console.log('(13f) números do cabeçalho que o gabarito lê')
  {
    const c = r2.cabecalho
    igual('observações por momento (os cinco, com zero)', c.observacoes.porMomento, { po: 1, 'arquiteta/plano': 3, techlead: 0, qa: 0, 'arquiteta/fechamento': 0 })
    igual('fases: documentação e por origem (com zero)', [c.fases.documentacao, c.fases.porOrigem], [0, { plano: 2, qa: 0, review: 1, triagem: 0, techlead: 0, 'ja-existia': 1 }])
    igual('verificação: a fase 1 quebrou o lint por culpa dela', [c.verificacao.fasesComFalhaNova, c.verificacao.fasesComFalhaNovaNaUltima], [1, 1])
    igual('a condução é percentual', [c.custo.totalUsd, c.custo.conducaoPct], [5.4, 18.52])
    igual('o plano e a SPEC em números', [r2.plano.fases, r2.plano.repositorios, r2.plano.paralelizavel], [2, ['Api', 'Web'], [[1, 2]]])
    igual('SPEC: critérios, provaPor contado, contrato, perguntas normalizadas', [r2.spec.criterios.length, r2.spec.provaPor, r2.spec.contrato, r2.spec.perguntasParaArquiteta], [3, { tela: 2, api: 1, codigo: 0 }, { muda: true }, ['Qual método do Ctrl-e?']])
    igual('chamadas por papel (só as MCP da própria perna)', [r2.chamadasPorPapel.po, r2.chamadasPorPapel.techlead, r2.chamadasPorPapel.arquiteta], [{ observar_projeto: 1 }, { executar_fases: 1 }, { observar_projeto: 3, procurar_consumidores: 1, consultar_ambiente: 1 }])
    igual('as recusas guardam o motivo', r2.recusas.lista.map((v) => [v.papel, v.ferramenta]), [['arquiteta', 'observar_projeto'], ['techlead', 'ver_tela']])
    confere('JSON sem NaN nem undefined', !/NaN|undefined/.test(JSON.stringify(r2)))
  }

  console.log('(13g) --gabarito')
  {
    igual(
      'lerCaminho: ponto, filtro, índice, length e chave com barra',
      [
        lerCaminho({ a: { b: [{ k: 'x', v: 1 }, { k: 'y', v: 2 }] } }, 'a.b[k=y][0].v'),
        lerCaminho({ a: { b: [1, 2, 3] } }, 'a.b.length'),
        lerCaminho({ m: { 'arquiteta/plano': 7 } }, 'm.arquiteta/plano'),
        lerCaminho({ a: [] }, 'a[0]'),
        lerCaminho({ a: null }, 'a.b'),
        lerCaminho({ a: null }, 'a')
      ],
      [{ achou: true, valor: 2 }, { achou: true, valor: 3 }, { achou: true, valor: 7 }, { achou: false }, { achou: false }, { achou: true, valor: null }]
    )
    let lancou = false
    try {
      lerCaminho({}, 'a[xyz]')
    } catch {
      lancou = true
    }
    confere('colchete malformado no gabarito é erro de gabarito', lancou)

    const gab = {
      referencia: 'mini',
      versao: 1,
      conferencias: [
        { id: 'g1', caminho: 'pernas[papel=po][0].modelo', op: 'contem', valor: 'opus', texto: 'PO em Opus' },
        { id: 'g2', caminho: 'pernas[papel=techlead][0].sessao', op: '==', valor: 'fork', texto: 'techlead por fork' },
        { id: 'g3', caminho: 'pernas[papel=arquiteta][momento=fechamento][0].sessao', op: '==', valor: 'nova', texto: 'fechamento em sessão nova' },
        { id: 'g4', caminho: 'cabecalho.observacoes.porMomento.arquiteta/plano', op: '<=', valor: 2, texto: 'plano com até 2 observações' },
        { id: 'g5', caminho: 'plano.repositorios.length', op: '>=', valor: 2, texto: 'dois repositórios' },
        { id: 'g6', caminho: 'spec.provaPor.tela', op: '==', valor: 2, texto: 'dois critérios de tela' },
        { id: 'g7', caminho: 'campo.que.nao.existe', op: '==', valor: 1, texto: 'campo inexistente' },
        { id: 'g8', caminho: 'pernas[papel=nada][0].modelo', op: '==', valor: 'x', texto: 'perna que não houve' },
        { id: 'g9', evento: { papel: 'arquiteta', nome: ['procurar_consumidores', 'consultar_ambiente'] }, op: '>=', valor: 2, texto: 'consumidores e ambiente' },
        { id: 'g10', evento: { papel: 'po', nome: 'observar_projeto' }, op: '==', valor: 1, texto: 'a PO observou uma vez' },
        { id: 'g11', esperas: { tipo: 'gate-spec', papel: 'po' }, op: '==', valor: 1, texto: 'um gate da SPEC da PO' },
        { id: 'g12', esperas: { tipo: 'gate-merge' }, op: '==', valor: 1, texto: 'chegou ao merge' },
        { id: 'g13', esperas: { tipo: 'gate-spec', resposta: 'devolveu' }, op: '==', valor: 0, texto: 'nenhuma devolução' },
        { id: 'g14', recusas: { papel: 'techlead', motivo: 'FORA DO PAPEL' }, op: '==', valor: 1, texto: 'techlead fora do papel (sem caixa)' },
        { id: 'g15', recusas: { papel: 'qa' }, op: '<=', valor: 0, texto: 'QA sem recusa' },
        { id: 'g16', caminho: 'cabecalho.custo.totalUsd', op: 'existe', texto: 'tem custo total' },
        { id: 'g17', caminho: 'nada.aqui', op: 'existe', valor: false, texto: 'não existe, e diz que não existe' },
        { id: 'g18', caminho: 'pernas[0].papel', op: '!=', valor: 'qa', texto: 'a 1ª perna não é a QA' },
        { id: 'g19', caminho: 'pernas[0].papel', op: '==', dentre: ['qa', 'po'], texto: 'a 1ª é QA ou PO' },
        { id: 'g20', caminho: 'pernas[papel=techlead][0].modelo', op: 'nao-contem', valor: 'haiku', texto: 'techlead sem Haiku' },
        { id: 'g21', caminho: 'cabecalho.triagens', op: '~~', valor: 1, texto: 'operador que não existe' },
        { id: 'g22', caminho: 'pernas[papel=po][1].sessaoDe', op: 'contem', valor: 'aaaa', texto: 'a retomada da PO diz de onde veio' },
        { id: 'g23', caminho: 'cabecalho.custo.conducaoPct', op: '<=', valor: 25, texto: 'condução até 25%' },
        { id: 'g24', caminho: 'tetos.sessoesNovas[0].razao', op: '==', valor: 'tokens', texto: 'sessão nova por tokens' }
      ]
    }
    const g = avaliarGabarito(r2, gab)
    igual(
      'quais conferências passam (g3, g4, g7, g8 e g21 falham)',
      g.conferencias.filter((v) => !v.ok).map((v) => v.id),
      ['g3', 'g4', 'g7', 'g8', 'g21']
    )
    igual('o placar', g.placar, { ok: 19, total: 24, texto: '19 de 24' })
    igual('o que veio nos que falharam', [g.conferencias[2].veio, g.conferencias[3].veio], ['retomada', 3])
    igual('campo ausente tem motivo próprio, não exceção', [g.conferencias[6].motivo, g.conferencias[7].motivo, g.conferencias[20].motivo], ['campo ausente', 'campo ausente', 'operador desconhecido "~~"'])
    const linhas = formatarTexto(r2, g)
    confere('o texto traz a seção do gabarito, o ok e o FALHOU com esperado/veio', linhas.includes('## 10. Gabarito mini v1') && linhas.includes('  ok      g1 — PO em Opus') && linhas.includes('  FALHOU  g4 — plano com até 2 observações: esperado <= 2, veio 3') && linhas.includes('veio campo ausente') && linhas.includes('placar: 19 de 24'))
    confere('o gabarito nunca aparece sem a opção', !formatarTexto(r2).includes('## 10.'))
    // sem JSONL, contar eventos não tem o que contar: campo ausente, não zero inventado
    const semLog = analisar({ atividade: { apelido: 'x', slug: 'x', titulo: 'Sem log', objetivo: '', estado: 'concluida', fases: [] }, eventos: [] })
    igual(
      'sem JSONL, evento/esperas/recusas são "campo ausente"',
      avaliarGabarito(semLog, { conferencias: [{ id: 'e', evento: { papel: 'po', nome: 'x' }, op: '==', valor: 0 }, { id: 's', esperas: { tipo: 'gate-spec' }, op: '==', valor: 0 }, { id: 'r', recusas: { papel: 'qa' }, op: '==', valor: 0 }] }).conferencias.map((v) => [v.ok, v.motivo]),
      [[false, 'campo ausente'], [false, 'campo ausente'], [false, 'campo ausente']]
    )
    let semLista = false
    try {
      avaliarGabarito(r2, {})
    } catch {
      semLista = true
    }
    confere('arquivo sem "conferencias" é erro', semLista)

    // pelo CLI, com a pasta no disco
    const raiz2 = mkdtempSync(join(tmpdir(), 'medir-gab-'))
    try {
      const pasta = join(raiz2, 'backlog', SLUG2)
      mkdirSync(pasta, { recursive: true })
      writeFileSync(join(pasta, 'atividade.json'), JSON.stringify(ATIV2))
      writeFileSync(join(pasta, 'plano.json'), JSON.stringify(PLANO2))
      writeFileSync(join(pasta, 'spec.json'), JSON.stringify(SPEC2))
      writeFileSync(join(pasta, 'sessao.jsonl'), ev2.map((v) => JSON.stringify(v)).join('\n') + '\n')
      const arq = join(raiz2, 'gabarito.json')
      writeFileSync(arq, JSON.stringify(gab))
      let saida = ''
      const cod = executar(['--raiz', raiz2, SLUG2, '--gabarito', arq], (t) => (saida += t))
      confere('o CLI imprime o relatório e o placar', cod === 0 && saida.includes('## 10. Gabarito') && saida.includes('placar: 19 de 24'), saida.slice(-300))
      confere('o relatório do disco tem a PO desde o primeiro agente', saida.includes('(1ª perna: po às 10:00:00)'))
      saida = ''
      executar(['--raiz', raiz2, SLUG2, '--gabarito', arq, '--json'], (t) => (saida += t))
      const j2 = JSON.parse(saida)
      igual('--json: gabarito.placar e as conferências {id, ok, veio}', [j2.gabarito.placar.texto, j2.gabarito.conferencias.length, j2.gabarito.conferencias[2].id, j2.gabarito.conferencias[2].ok, j2.gabarito.conferencias[2].veio], ['19 de 24', 24, 'g3', false, 'retomada'])
      confere('--json sem --gabarito não tem o campo', !('gabarito' in JSON.parse((() => { let s = ''; executar(['--raiz', raiz2, SLUG2, '--json'], (t) => (s += t)); return s })())))
      let erro = ''
      try {
        executar(['--raiz', raiz2, SLUG2, '--gabarito', join(raiz2, 'nao-existe.json')], () => {})
      } catch (err) {
        erro = String(err.message)
      }
      confere('gabarito ilegível é erro claro', erro.includes('não consegui ler o gabarito'), erro)
      saida = ''
      executar(['--raiz', raiz2, SLUG2, '--contra', SLUG2, '--gabarito', arq], (t) => (saida += t))
      confere('com --contra o placar sai depois da comparação', saida.includes('# Comparação') && saida.includes('placar: 19 de 24'))
    } finally {
      rmSync(raiz2, { recursive: true, force: true })
    }
  }
}

// ---------------------------------------------------------------------------
// (14) G30 §5/§6: o juiz (--juiz), o código contra a rodada anterior (--diff-contra) e a linha da régua
// ---------------------------------------------------------------------------
console.log('(14) --juiz, --diff-contra e a linha da régua')
{
  // ----- contarDiff: o cabeçalho de arquivo não é linha de código, e "-- x" dentro do hunk é remoção -----
  const DIFF_A = [
    'diff --git a/Api/app/A.php b/Api/app/A.php',
    'index 111..222 100644',
    '--- a/Api/app/A.php',
    '+++ b/Api/app/A.php',
    '@@ -1,3 +1,4 @@',
    ' contexto',
    '-velha',
    '--- comentario SQL removido',
    '+nova 1',
    '+nova 2',
    '\\ No newline at end of file',
    'diff --git a/Web/src/B.vue b/Web/src/B.vue',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/Web/src/B.vue',
    '@@ -0,0 +1,2 @@',
    '+<template/>',
    '+++ not a header',
    'diff --git a/Api/old.php b/Api/old.php',
    'deleted file mode 100644',
    '--- a/Api/old.php',
    '+++ /dev/null',
    '@@ -1,2 +0,0 @@',
    '-a',
    '-b',
    ''
  ].join('\n')
  const c = contarDiff(DIFF_A)
  igual(
    'contarDiff: linhas +/- por arquivo (cabeçalho não conta; "--- x" e "+++ x" dentro do hunk contam; apagado e novo entram)',
    [...c].map(([k, v]) => [k, v.add, v.rem]),
    [['Api/app/A.php', 2, 2], ['Web/src/B.vue', 2, 0], ['Api/old.php', 0, 2]]
  )
  igual('contarDiff: texto vazio ou lixo não lança', [contarDiff('').size, contarDiff(null).size, contarDiff('qualquer coisa\nsem diff').size], [0, 0, 0])

  // ----- as pastas: duas rodadas de régua com instantâneos e uma atividade com a régua da rodada 2 -----
  const mk = (arquivo, add, rem) => {
    const linhas = [`diff --git a/${arquivo} b/${arquivo}`, `--- a/${arquivo}`, `+++ b/${arquivo}`, `@@ -1 +1 @@`]
    for (let i = 0; i < rem; i++) linhas.push(`-r${i}`)
    for (let i = 0; i < add; i++) linhas.push(`+a${i}`)
    return linhas.join('\n') + '\n'
  }
  const raiz14 = mkdtempSync(join(tmpdir(), 'medir-g30-'))
  try {
    const reguaDe = (n) => join(raiz14, 'regua', 'ref-x', `rodada-${n}`)
    const instantaneo = (rodada, etapa, fases, json) => {
      const dir = join(reguaDe(rodada), 'instantaneos', etapa)
      mkdirSync(join(dir, 'fases'), { recursive: true })
      writeFileSync(join(dir, 'instantaneo.json'), JSON.stringify(json))
      for (const [nome, texto] of Object.entries(fases)) writeFileSync(join(dir, 'fases', nome), texto)
      return dir
    }
    // Rodada 2 (a desta atividade): o diff da fase 2 é o acumulado da 1 (A.php cresceu de 2+1 para 3+1) e acrescenta o Web.
    instantaneo(2, 'revisao-fechada', { 'fase-1.diff': mk('Api/app/A.php', 2, 1), 'fase-2.diff': mk('Api/app/A.php', 3, 1) + mk('Web/src/B.vue', 2, 0) }, { em: '2026-10-28T12:00:00Z', repositorios: { Api: 'aaaaaaaaaaaa', Web: 'bbbbbbbbbbbb' } })
    // Um instantâneo anterior na mesma rodada, que NÃO deve ser o escolhido (existe o revisao-fechada).
    instantaneo(2, 'plano-aprovado', { 'fase-1.diff': mk('Api/app/Z.php', 9, 9) }, { em: '2026-10-28T09:00:00Z' })
    // Rodada 1 (a anterior): sem o revisao-fechada; vale o ÚLTIMO instantâneo (pelo `em`), que é o 'qa-aprovada'.
    instantaneo(1, 'plano-aprovado', { 'fase-1.diff': mk('Api/app/velho.php', 1, 1) }, { em: '2026-10-27T09:00:00Z' })
    instantaneo(1, 'qa-aprovada', { 'fase-1.diff': mk('Api/app/A.php', 2, 1) + mk('Api/app/C.php', 1, 0) + mk('Ctrle/api/v1/D.php', 4, 0) }, { em: '2026-10-27T12:00:00Z', repositorios: [{ repositorio: 'Api', sha: 'cccccccccccc' }] })

    const lado1 = lerCodigoDaRodada(reguaDe(1))
    igual('lerCodigoDaRodada: sem revisao-fechada, vale o último instantâneo pelo "em"', [lado1.ok, lado1.etapa, Object.keys(lado1.repositorios)], [true, 'qa-aprovada', ['Api', 'Ctrle']])
    const lado2 = lerCodigoDaRodada(reguaDe(2))
    igual('lerCodigoDaRodada: com revisao-fechada, é ele; o diff é acumulado, vale a última fase que traz o arquivo (3+1, não 5+2)', [lado2.etapa, lado2.diffs, lado2.repositorios.Api.arquivos['Api/app/A.php'], lado2.repositorios.Api.add, lado2.repositorios.Web.rem], ['revisao-fechada', 2, { add: 3, rem: 1 }, 3, 0])
    igual('lerCodigoDaRodada: os shas do instantaneo.json (objeto e lista), com 10 caracteres', [lado2.shas, lado1.shas], [{ Api: 'aaaaaaaaaa', Web: 'bbbbbbbbbb' }, { Api: 'cccccccccc' }])
    igual('lerCodigoDaRodada: pasta que não existe, ou sem instantâneos nem fases, é {ok:false} com o motivo (não lança)', [lerCodigoDaRodada(join(raiz14, 'nada')).ok, lerCodigoDaRodada(raiz14).ok, lerCodigoDaRodada(raiz14).motivo.includes('sem instantâneos')], [false, false, true])
    const cmp14 = compararCodigo(lado2, lado1)
    igual('compararCodigo: só em A, só em B, em comum e o que mudou de tamanho, por repositório', [cmp14.repositorios.Api.soEmA, cmp14.repositorios.Api.soEmB, cmp14.repositorios.Api.emComum, cmp14.repositorios.Api.tamanhoDiferente, cmp14.repositorios.Web.soEmA, cmp14.repositorios.Ctrle.soEmB], [[], ['Api/app/C.php'], 1, ['Api/app/A.php'], ['Web/src/B.vue'], ['Ctrle/api/v1/D.php']])

    // ----- a atividade: pasta com atividade.json (régua da rodada 2) e o juiz.json só na régua -----
    const atividadeJson = (extra) => ({ apelido: 'ref', slug: 'ref-2026-10-28-a', titulo: 'Atividade A', objetivo: '', estado: 'concluida', fases: [], ...extra })
    const pastaA = join(raiz14, 'atividades', 'ref-2026-10-28-a')
    mkdirSync(pastaA, { recursive: true })
    writeFileSync(join(pastaA, 'atividade.json'), JSON.stringify(atividadeJson({ teste: { referencia: 'ref-x', rodada: 2, regua: '<HOME>/regua/ref-x/rodada-2' } })))
    const JUIZ = { versao: 1, em: '2026-10-28T13:00:00Z', referencia: 'ref-x', rodada: 2, nota: 8.1, dimensoes: { a: { nota: 8, justificativa: 'x' }, b: { nota: 8.2, justificativa: 'y' } }, agentes: { po: { nota: 9, motivo: 'perna certa' }, arquiteta: { nota: 7, motivo: 'plano em cadeia' }, techlead: { nota: 4, motivo: 'sem executar_fases' }, qa: { nota: 8, motivo: 'aprovou' }, fechamento: null }, mediaAgentes: 7, naoCumpridos: ['TL-2', 'TL-9'], naoVerificaveis: ['PO-3'], resumo: 'O techlead rodou fase por fase.' }
    writeFileSync(join(reguaDe(2), 'juiz.json'), JSON.stringify(JUIZ))

    // sem o juiz.json e sem --juiz: nada muda no relatório
    const base14 = (extra = []) => {
      let s = ''
      const cod = executar(['--raiz', raiz14, 'ref-2026-10-28-a', ...extra], (t) => (s += t))
      return { cod, s }
    }
    confere('sem --juiz e sem --diff-contra o relatório não tem as seções 11 e 12', !base14().s.includes('## 11.') && !base14().s.includes('## 12.'))

    // --juiz lendo da régua (<HOME> expandido pela --raiz)
    const comJuiz = base14(['--juiz'])
    confere('--juiz: a seção 11 traz a fonte (a pasta da régua), a nota por agente, a média, os não cumpridos e o resumo', comJuiz.cod === 0 && comJuiz.s.includes('## 11. Juiz de trajetória') && comJuiz.s.includes(join(reguaDe(2), 'juiz.json')) && /techlead\s+4,0\s+sem executar_fases/.test(comJuiz.s) && comJuiz.s.includes('média dos agentes: 7,0/10') && comJuiz.s.includes('não cumpridos do gabarito: TL-2, TL-9') && comJuiz.s.includes('não verificáveis pelo resumo da trajetória: PO-3') && comJuiz.s.includes('resumo: O techlead rodou fase por fase.'), comJuiz.s.slice(-900))
    confere('--juiz: agente sem nota válida aparece como n/d', /fechamento\s+n\/d/.test(comJuiz.s))
    const jsonJuiz = JSON.parse(base14(['--juiz', '--json']).s)
    igual('--juiz --json: o campo "juiz" com a média dos agentes e a fonte', [jsonJuiz.juiz.mediaAgentes, jsonJuiz.juiz.naoCumpridos, jsonJuiz.juiz.fonte.endsWith('juiz.json')], [7, ['TL-2', 'TL-9'], true])
    confere('--json sem --juiz não traz o campo "juiz" nem "codigoContra"', !('juiz' in JSON.parse(base14(['--json']).s)) && !('codigoContra' in JSON.parse(base14(['--json']).s)))
    // o juiz.json da pasta da atividade vale mais que o da régua
    writeFileSync(join(pastaA, 'juiz.json'), JSON.stringify({ ...JUIZ, mediaAgentes: 5.5, agentes: null }))
    igual('lerJuiz: o juiz.json da pasta da atividade vem antes do da régua', JSON.parse(base14(['--juiz', '--json']).s).juiz.mediaAgentes, 5.5)
    rmSync(join(pastaA, 'juiz.json'))
    // sem juiz.json em lugar nenhum: "sem juiz"; e a nota antiga do atividade.json (juiz sem gabarito) ainda aparece
    const pastaB = join(raiz14, 'atividades', 'ref-2026-10-28-b')
    mkdirSync(pastaB, { recursive: true })
    writeFileSync(join(pastaB, 'atividade.json'), JSON.stringify(atividadeJson({ slug: 'ref-2026-10-28-b', titulo: 'Atividade B' })))
    const semJuiz = (() => { let s = ''; executar(['--raiz', raiz14, 'ref-2026-10-28-b', '--juiz'], (t) => (s += t)); return s })()
    confere('--juiz sem juiz.json diz "sem juiz"', semJuiz.includes('## 11. Juiz de trajetória') && semJuiz.includes('sem juiz:'), semJuiz.slice(-300))
    igual('--juiz --json sem juízo: juiz é null', JSON.parse((() => { let s = ''; executar(['--raiz', raiz14, 'ref-2026-10-28-b', '--juiz', '--json'], (t) => (s += t)); return s })()).juiz, null)
    writeFileSync(join(pastaB, 'atividade.json'), JSON.stringify(atividadeJson({ slug: 'ref-2026-10-28-b', titulo: 'Atividade B', juiz: { nota: 7.5, dimensoes: { a: { nota: 7, justificativa: 'k' } }, em: '2026-10-20T00:00:00Z' } })))
    const antigo = (() => { let s = ''; executar(['--raiz', raiz14, 'ref-2026-10-28-b', '--juiz'], (t) => (s += t)); return s })()
    confere('--juiz com só o atividade.json.juiz (sem gabarito): mostra a nota média e avisa que não há nota por agente', antigo.includes('sem nota por agente') && antigo.includes('7,5/10') && antigo.includes('atividade.json'), antigo.slice(-400))

    // --contra compara as notas do juiz
    const cmpJuiz = (() => { let s = ''; executar(['--raiz', raiz14, 'ref-2026-10-28-a', '--contra', 'ref-2026-10-28-b', '--juiz'], (t) => (s += t)); return s })()
    confere('--juiz --contra: a comparação ganha as linhas do juiz (média dos agentes 7,0 contra n/d) e a seção 11 da A', cmpJuiz.includes('juiz: média dos agentes') && /juiz: média dos agentes\s+7,0\s+n\/d/.test(cmpJuiz) && /juiz: média das seis dimensões\s+8,1\s+7,5\s+-0,6/.test(cmpJuiz) && cmpJuiz.includes('## 11. Juiz de trajetória'), cmpJuiz)
    const cmpSem = (() => { let s = ''; executar(['--raiz', raiz14, 'ref-2026-10-28-a', '--contra', 'ref-2026-10-28-b'], (t) => (s += t)); return s })()
    confere('--contra sem --juiz não mostra as linhas do juiz (opcionais)', !cmpSem.includes('juiz:'))
    const cmpJson = JSON.parse((() => { let s = ''; executar(['--raiz', raiz14, 'ref-2026-10-28-a', '--contra', 'ref-2026-10-28-b', '--juiz', '--json'], (t) => (s += t)); return s })())
    igual('--contra --juiz --json: a comparação traz a média dos agentes de A e B', cmpJson.comparacao.find((x) => x.medida === 'juiz: média dos agentes'), { medida: 'juiz: média dos agentes', a: 7, b: null })

    // --diff-contra: o lado A é a régua da atividade (rodada 2), o B é a pasta dada
    const comDiff = base14(['--diff-contra', reguaDe(1)])
    confere('--diff-contra: a seção 12 diz de qual rodada, as fontes, a tabela por repositório e as três listas', comDiff.s.includes('## 12. Código contra rodada 1') && comDiff.s.includes('instantâneo revisao-fechada') && comDiff.s.includes('instantâneo qa-aprovada') && /Api\s+1\s+2\s+1\s+\+3 -1\s+\+3 -1/.test(comDiff.s) && comDiff.s.includes('tocou nesta e não em rodada 1:') && comDiff.s.includes('Web/src/B.vue') && comDiff.s.includes('tocou em rodada 1 e não nesta:') && comDiff.s.includes('Api/app/C.php') && comDiff.s.includes('Ctrle/api/v1/D.php') && comDiff.s.includes('nos dois, mas com linhas diferentes:') && comDiff.s.includes('shas: esta Api aaaaaaaaaa'), comDiff.s.slice(-1500))
    const jsonDiff = JSON.parse(base14(['--diff-contra', reguaDe(1), '--json']).s)
    igual('--diff-contra --json: codigoContra com o rótulo, as etapas e a comparação', [jsonDiff.codigoContra.rotulo, jsonDiff.codigoContra.a.etapa, jsonDiff.codigoContra.b.etapa, jsonDiff.codigoContra.comparacao.repositorios.Api.soEmB], ['rodada 1', 'revisao-fechada', 'qa-aprovada', ['Api/app/C.php']])
    // a outra rodada sem instantâneos: diz isso e segue (o resto do relatório sai)
    const vazio = mkdtempSync(join(tmpdir(), 'medir-g30-vazio-'))
    try {
      const semInst = base14(['--diff-contra', vazio])
      confere('--diff-contra com a outra pasta sem instantâneos: diz isso e o relatório segue', semInst.cod === 0 && semInst.s.includes('# Atividade A') && semInst.s.includes('## 12. Código contra') && semInst.s.includes('sem instantâneos em') && semInst.s.includes('a próxima rodada de teste os grava'), semInst.s.slice(-400))
      igual('--diff-contra --json sem instantâneos: codigoContra.erro', typeof JSON.parse(base14(['--diff-contra', vazio, '--json']).s).codigoContra.erro, 'string')
    } finally {
      rmSync(vazio, { recursive: true, force: true })
    }
    // a atividade sem régua nem instantâneos, mas com fases/fase-N.diff na própria pasta (a rodada 0 foi assim): serve de lado A
    mkdirSync(join(pastaB, 'fases'), { recursive: true })
    writeFileSync(join(pastaB, 'fases', 'fase-1.diff'), mk('Api/app/A.php', 2, 1) + mk('Api/app/E.php', 1, 0))
    const daPasta = (() => { let s = ''; executar(['--raiz', raiz14, 'ref-2026-10-28-b', '--diff-contra', reguaDe(1)], (t) => (s += t)); return s })()
    confere('--diff-contra: sem instantâneo, a pasta da atividade (fases/fase-N.diff) vale como lado A, e a fonte diz isso', daPasta.includes('pasta da atividade (sem instantâneo)') && daPasta.includes('Api/app/E.php') && daPasta.includes('Api/app/C.php'), daPasta.slice(-900))
    // a outra rodada pode ser dada como slug de atividade
    const porSlug = (() => { let s = ''; executar(['--raiz', raiz14, 'ref-2026-10-28-a', '--diff-contra', 'ref-2026-10-28-b'], (t) => (s += t)); return s })()
    confere('--diff-contra aceita o slug de outra atividade quando não é uma pasta', porSlug.includes('pasta da atividade (sem instantâneo)') && porSlug.includes('Api/app/E.php'), porSlug.slice(-600))
    // --juiz e --diff-contra juntos, com --contra: as duas seções saem depois da comparação
    const tudo = (() => { let s = ''; executar(['--raiz', raiz14, 'ref-2026-10-28-a', '--contra', 'ref-2026-10-28-b', '--juiz', '--diff-contra', reguaDe(1)], (t) => (s += t)); return s })()
    confere('--contra + --juiz + --diff-contra: as seções 11 e 12 saem depois da comparação', tudo.indexOf('# Comparação') < tudo.indexOf('## 11.') && tudo.indexOf('## 11.') < tudo.indexOf('## 12.'))
    // a ajuda fala das duas opções
    let ajuda = ''
    executar(['--ajuda'], (t) => (ajuda += t))
    confere('a ajuda documenta --juiz e --diff-contra', ajuda.includes('--juiz') && ajuda.includes('--diff-contra'))
  } finally {
    rmSync(raiz14, { recursive: true, force: true })
  }

  // ----- formatarJuiz / formatarCodigo isolados -----
  confere('formatarJuiz(null): "sem juiz"', formatarJuiz(null).join('\n').includes('sem juiz'))
  confere('formatarCodigo({erro}): só a mensagem', formatarCodigo({ rotulo: 'rodada 4', erro: 'sem nada' }).join('\n') === '\n## 12. Código contra rodada 4\n  sem nada')

  // ----- a linha da régua -----
  const MED = {
    cabecalho: {
      concluidaEm: '2026-10-28T15:00:00.000Z',
      duracaoMs: 90 * 60_000,
      esperaDoJeanMs: 0,
      ritmoDoDubleMs: 10 * 60_000,
      custo: { totalUsd: 15.5, conducaoPct: 24.6 },
      cartoesAoJean: { total: 12, comandosNoAmbiente: 3 },
      observacoes: { porMomento: { po: 2, 'arquiteta/plano': 6, techlead: 1, qa: 0, 'arquiteta/fechamento': 2, 'arquiteta/triagem': 1 } }
    },
    gabarito: { placar: { texto: '40 de 57' } }
  }
  const cab = cabecalhoDaRegua().split('\n')
  igual('cabecalhoDaRegua: duas linhas, 11 colunas, a segunda é a separação', [cab.length, cab[0].split('|').length - 2, /^\| (--- \| ){10}---? \|$/.test(cab[1]) || /^\| --- /.test(cab[1])], [2, 11, true])
  confere('cabecalhoDaRegua tem as colunas do G30 (data, rodada, commit, min sem espera, custo, condução, cartões, observações, placar, juiz, parou em)', ['Data', 'Rodada', 'Commit', 'Min sem espera', 'Custo', 'Condução', 'Cartões', 'Observações por momento', 'Placar', 'Juiz', 'Parou em'].every((t) => cab[0].includes(t)))
  igual(
    'linhaDaRegua: data da conclusão, minutos sem a espera E sem o ritmo do dublê (80), custo, condução arredondada, cartões com os de comando, momentos, placar, juiz (média dos agentes), parou em',
    linhaDaRegua(MED, { rodada: 1, commit: '0dbf603abcdef', paradoEm: 'merge', juiz: { mediaAgentes: 6.9, nota: 8.1 } }),
    '| 2026-10-28 | 1 | 0dbf603 | 80,0 | US$ 15,50 | 25% | 12 (3 de comando) | po 2 · plano 6 · tl 1 · qa 0 · fech 2 · arquiteta/triagem 1 | 40 de 57 | 6,9 | merge |'
  )
  igual('linhaDaRegua: o juiz vem do medicaoJson.juiz quando a opção não passa; sem mediaAgentes cai na nota das seis dimensões', [linhaDaRegua({ ...MED, juiz: { mediaAgentes: 5.25 } }).split(' | ')[9], linhaDaRegua({ ...MED, juiz: { nota: 8.12 } }).split(' | ')[9]], ['5,3', '8,1 (6 dim.)'])
  const vaziaLinha = linhaDaRegua({})
  igual('linhaDaRegua: medição vazia vira n/d, nunca NaN nem zero inventado, e mantém as 11 colunas', [vaziaLinha.includes('NaN'), vaziaLinha.split(' | ').length, vaziaLinha.split(' | ').filter((x) => x.replace(/[| ]/g, '') === 'n/d').length >= 9], [false, 11, true])
  confere('linhaDaRegua escapa "|" nas células', linhaDaRegua(MED, { paradoEm: 'qa|merge' }).includes('qa\\|merge'))
  // com o relatório de verdade (analisar), não só com um objeto à mão
  const rMini = analisar({ atividade: { apelido: 'x', slug: 'x', titulo: 'T', objetivo: '', estado: 'concluida', fases: [], criadaEm: '2026-10-28T10:00:00Z', concluidaEm: '2026-10-28T11:00:00Z', custoFasesUsd: 2, custoConducaoUsd: 1, custoTotalUsd: 3 }, eventos: [] })
  const linhaMini = linhaDaRegua(rMini, { rodada: 7, commit: 'abc1234', paradoEm: 'qa' })
  confere('linhaDaRegua sobre o analisar() de verdade: 60 min, US$ 3,00, 33% de condução', linhaMini.startsWith('| 2026-10-28 | 7 | abc1234 | 60,0 | US$ 3,00 | 33% | 0 |'), linhaMini)
}

console.log('(15) review sem veredito e contagem de endurece (avaliação de 14/11, item A4)')
{
  const base = { atividade: { apelido: 'x', slug: 'x', titulo: 'T', objetivo: '', estado: 'concluida', fases: [], criadaEm: '2026-11-14T10:00:00Z', concluidaEm: '2026-11-14T11:00:00Z', custoFasesUsd: 2, custoConducaoUsd: 1, custoTotalUsd: 3 } }
  const ev = (lista) => lista.map((x, i) => ({ seq: i, em: `2026-11-14T10:0${i}:00Z`, ...x }))
  const semVeredito = analisar({
    ...base,
    eventos: ev([
      { event: 'review-veredito', tipo: 'final', sintese: false, semVeredito: true, achados: { bloqueia: 0, corrige: 0, endurece: 0, nit: 0 } },
      { event: 'review-veredito', tipo: 'final', sintese: false, achados: { bloqueia: 1, corrige: 2, endurece: 3, nit: 4 } }
    ])
  })
  const linha = formatarTexto(semVeredito).split('\n').find((l) => l.startsWith('reviews')) ?? ''
  confere('a linha "reviews" mostra "sem veredito: 1"', linha.includes('sem veredito: 1'), linha)
  confere('a contagem de achados inclui o endurece (b/c/e/n)', linha.includes('b1/c2/e3/n4'), linha)
  confere('o review sem veredito não entra na lista de achados (nada de "b0/c0/e0/n0")', !linha.includes('b0/c0/e0/n0'), linha)
  igual('o relatório guarda semVeredito e conta só o review com veredito como achados', [semVeredito.cabecalho.reviews.semVeredito, semVeredito.cabecalho.reviews.achados.length], [1, 1])
  const limpo = analisar({ ...base, eventos: ev([{ event: 'review-veredito', tipo: 'final', sintese: false, achados: { bloqueia: 0, corrige: 0, nit: 0 } }]) })
  const linhaLimpa = formatarTexto(limpo).split('\n').find((l) => l.startsWith('reviews')) ?? ''
  confere('sem review sem veredito, a linha não fala em "sem veredito"; achados sem endurece valem 0', !linhaLimpa.includes('sem veredito') && linhaLimpa.includes('b0/c0/e0/n0'), linhaLimpa)
}

console.log('(16) dúvidas do dev (avaliação de 14/11, item 6.4)')
{
  const base = { atividade: { apelido: 'x', slug: 'x', titulo: 'T', objetivo: '', estado: 'concluida', fases: [], criadaEm: '2026-11-14T10:00:00Z', concluidaEm: '2026-11-14T11:00:00Z', custoFasesUsd: 0, custoConducaoUsd: 0, custoTotalUsd: 0 } }
  const ev = (lista) => lista.map((x, i) => ({ seq: i, em: `2026-11-14T10:0${i}:00Z`, ...x }))
  const r = analisar({
    ...base,
    eventos: ev([
      { event: 'fase-fim', ator: 'executor', fase: 2, subtype: 'impasse', impasse: true, impasseMotivo: 'duvida', custoUsd: 0, ms: 1000 },
      { event: 'fase-fim', ator: 'executor', fase: 2, subtype: 'impasse', impasse: true, impasseMotivo: 'duvida', custoUsd: 0, ms: 1000 },
      { event: 'fase-fim', ator: 'executor', fase: 3, subtype: 'impasse', impasse: true, impasseMotivo: 'duvida', custoUsd: 0, ms: 1000 },
      { event: 'fase-fim', ator: 'executor', fase: 4, subtype: 'impasse', impasse: true, impasseMotivo: 'tempo', custoUsd: 0, ms: 1000 },
      { event: 'fase-fim', ator: 'executor', fase: 5, subtype: 'success', custoUsd: 0, ms: 1000 }
    ])
  })
  const linha = formatarTexto(r).split('\n').find((l) => l.startsWith('dúvidas do dev')) ?? ''
  igual('o cabeçalho conta 3 dúvidas (impasse de motivo duvida) nas fases 2 e 3; impasse de tempo e fase sem impasse não contam', [r.cabecalho.duvidasDoDev.total, r.cabecalho.duvidasDoDev.fases], [3, [2, 3]])
  confere('a linha "dúvidas do dev: 3 (fases 2, 3)" aparece no texto', linha.includes('3 (fases 2, 3)'), linha)
  const sem = analisar({ ...base, eventos: ev([{ event: 'fase-fim', ator: 'executor', fase: 1, subtype: 'success', custoUsd: 0, ms: 1000 }]) })
  const linhaSem = formatarTexto(sem).split('\n').find((l) => l.startsWith('dúvidas do dev')) ?? ''
  confere('sem dúvida, a linha existe e diz 0', linhaSem.trim().endsWith('0') && sem.cabecalho.duvidasDoDev.total === 0, linhaSem)
}

console.log('(17) ambiente por atividade, ensaio, ordem review x QA e agente de documentação da verdade (15/11)')
{
  const base = { apelido: 'x', slug: 'x', titulo: 'T', objetivo: '', estado: 'concluida', fases: [], criadaEm: '2026-11-15T10:00:00Z', concluidaEm: '2026-11-15T12:00:00Z', custoFasesUsd: 0, custoConducaoUsd: 0, custoTotalUsd: 0 }
  const hh = (m) => `2026-11-15T10:${String(m).padStart(2, '0')}:00Z`
  const lista = (xs) => xs.map(([min, x], i) => ({ seq: i, em: hh(min), ...x }))
  const cartao = (extra) =>
    `**Merge na base** — a atividade "T" está pronta.\n\n- repo${extra}\n\n**Para a documentação de fundo** (.IA): sem notas.`
  const publicacao = '\n\n**Com o seu ok, a plataforma publica depois do merge, a partir da base mergeada** (um clique só):\n- Web `main` ← `abc1234` → `teste05`: sem build.'
  const docNoCartao = '\n\n**Documentação escrita pela arquiteta (documentar):**\n- d-1 (base da verdade): `docs/a.md` — porque sim'

  // --- (a) atividade com tudo: dois ensaios (um verde, um vermelho), review antes da QA, QA com foto, documentação escrita, cartão com os dois blocos
  const completa = analisar({
    atividade: base,
    ambiente: { url: 'u', entrada: 'e', login: 'preview', subidoEm: hh(1), estado: 'encerrado', foto: { Api: 'a1', Web: 'w1' }, entrega: { em: hh(30), foto: { Api: 'a2', Web: 'w2', Extra: 'e2' } } },
    qa: { rodada: 2, veredito: 'aprovado', criterios: [], ambiente: { foto: { Api: 'a2' }, em: hh(31) } },
    qasArquivadas: [{ rodada: 1, veredito: 'reprovado', criterios: [], ambiente: { foto: { Api: 'a1' }, em: hh(20) } }, { rodada: 0, criterios: [] }],
    documentacaoDaVerdade: { em: hh(50), chave: 'k', estado: 'escrito', escritos: ['docs/a.md'], commit: 'c0ffee1', custoUsd: 0.4, ms: 5000, falha: null },
    eventos: lista([
      [2, { event: 'agente', ator: 'techlead', papel: 'techlead', motivo: 'troca', sessao: 'nova' }],
      [5, { event: 'ensaio-da-fase', numero: 1, verde: false, rotas: 2, linha: 'vermelho' }],
      [8, { event: 'ensaio-da-fase', numero: 1, verde: true, rotas: 2, linha: 'verde' }],
      [10, { event: 'ensaio-da-fase', numero: 2, verde: false, rotas: 3, linha: 'vermelho' }],
      [15, { event: 'review-veredito', tipo: 'final', ator: 'revisor' }],
      [20, { event: 'agente', ator: 'qa', papel: 'qa', motivo: 'troca', sessao: 'nova' }],
      [40, { event: 'documentacao-da-verdade', slug: 'x', itens: ['docs/a.md'], escritos: ['docs/a.md'], commit: 'c0ffee1', nada: '', custoUsd: 0.4, ms: 5000, reaproveitado: false, falha: null }],
      [45, { event: 'pergunta', id: 'm1', tipo: 'gate-merge', ator: 'arquiteta', texto: cartao(publicacao + docNoCartao) }]
    ])
  })
  igual('ambiente: declarado, estado final, entrega com foto e os repositórios da foto da entrega', completa.ambiente, { declarado: true, registro: true, estadoFinal: 'encerrado', entregaComFoto: true, repositoriosNaFoto: ['Api', 'Extra', 'Web'], preaquecido: null, motivoDoPreaquecimento: null, derrubadaLimpa: null })
  igual('ensaio: vale o último de cada fase (fase 1 vermelho->verde, fase 2 vermelho), rotas somadas das finais', completa.ensaio, { adiados: 0, msDeEspera: 0, msNasVerificacoes: 0, msNosAdiados: 0, comoMediu: completa.ensaio.comoMediu, fases: 2, verdes: 1, vermelhos: 1, rotas: 5, eventos: 3 })
  igual('ordem: o review final veio antes da primeira perna da QA', completa.ordem, { reviewAntesDaQa: true })
  igual('QA: duas das três rodadas (qa.json + arquivadas) têm a foto do ambiente', completa.qa.provasComFotoDoAmbiente, 2)
  igual('documentação da verdade: escrito, lista, commit, ms, custo e fonte do evento', completa.documentacaoDaVerdade, { rodou: true, estado: 'escrito', escritos: ['docs/a.md'], commit: 'c0ffee1', ms: 5000, custoUsd: 0.4, falha: null, reaproveitado: false, fonte: 'evento' })
  igual('cartão do merge: traz a lista da publicação e o bloco da documentação', completa.cartaoDoMerge, { cartoes: 1, listaPublicacao: true, blocoDaDocumentacao: true })
  const linha = formatarTexto(completa).split('\n').find((l) => l.startsWith('ambiente e docs')) ?? ''
  confere('o texto tem a linha curta com ensaio, review antes da QA e documentação', /ensaio 2 fase\(s\) \(1 verde, 1 vermelho, 5 rota/.test(linha) && /review antes da QA sim/.test(linha) && /escrito \(1 arquivo/.test(linha), linha)
  confere('o custo da documentação da verdade não entra no total (já está nele): total e fases seguem os do atividade.json', completa.cabecalho.custo.totalUsd === 0 && completa.cabecalho.custo.fundoUsd === null)

  // --- (b) atividade de antes: nada disso, sem erro, zeros e null
  const antiga = analisar({
    atividade: { ...base, primeiroReviewFinalEm: hh(40) },
    qa: { rodada: 1, veredito: 'aprovado', criterios: [] },
    eventos: lista([
      [1, { event: 'agente', ator: 'qa', papel: 'qa', motivo: 'troca', sessao: 'nova' }],
      [30, { event: 'pergunta', id: 'm1', tipo: 'gate-merge', ator: 'arquiteta' }]
    ])
  })
  igual('antiga: ambiente sem registro', antiga.ambiente, { declarado: false, registro: false, estadoFinal: null, entregaComFoto: false, repositoriosNaFoto: [], preaquecido: null, motivoDoPreaquecimento: null, derrubadaLimpa: null })
  igual('antiga: ensaio zerado', antiga.ensaio, { adiados: 0, msDeEspera: 0, msNasVerificacoes: 0, msNosAdiados: 0, comoMediu: antiga.ensaio.comoMediu, fases: 0, verdes: 0, vermelhos: 0, rotas: 0, eventos: 0 })
  igual('antiga: voltas zeradas', antiga.voltas, { verificacaoNaMesmaSessao: 0, fasesComVoltaDaVerificacao: 0, reprovacaoNaMesmaSessao: 0 })
  igual('antiga: o review (só o primeiroReviewFinalEm do atividade.json) veio depois da QA', antiga.ordem, { reviewAntesDaQa: false })
  igual('antiga: QA sem foto', antiga.qa.provasComFotoDoAmbiente, 0)
  igual('antiga: documentação da verdade não rodou', antiga.documentacaoDaVerdade, { rodou: false, estado: null, escritos: [], commit: null, ms: null, custoUsd: 0, falha: null, reaproveitado: false, fonte: null })
  igual('antiga: cartão sem texto no evento fica null (não chuta)', antiga.cartaoDoMerge, { cartoes: 1, listaPublicacao: null, blocoDaDocumentacao: null })
  const vazia = analisar({ atividade: base, eventos: [] })
  igual('sem nada (nem QA nem review): a ordem é null e nada lança', [vazia.ordem, vazia.cartaoDoMerge.cartoes, vazia.ambiente.registro], [{ reviewAntesDaQa: null }, 0, false])
  confere('o texto da antiga sai sem NaN nem undefined', !/NaN|undefined/.test(formatarTexto(antiga)))

  // --- (c) documentação que falhou: o evento não traz estado, a falha o define; o cartão leva o aviso
  const falhou = analisar({
    atividade: base,
    eventos: lista([
      [30, { event: 'documentacao-da-verdade', slug: 'x', itens: [], escritos: [], commit: null, nada: '', custoUsd: 0.2, ms: 700, reaproveitado: false, falha: 'a sessão de decisão passou do teto' }],
      [31, { event: 'documentacao-da-verdade', slug: 'x', itens: [], escritos: [], commit: null, nada: '', custoUsd: 0, ms: 3, reaproveitado: true, falha: 'a sessão de decisão passou do teto' }],
      [35, { event: 'pergunta', id: 'm1', tipo: 'gate-merge', ator: 'arquiteta', texto: cartao('\n\n**⚠ Documentação da base da verdade pendente:** a sessão de decisão passou do teto') }]
    ])
  })
  igual('falhou: estado falhou, a falha e o custo somado (o reaproveitado vem com 0); o efetivo é o que rodou de fato', [falhou.documentacaoDaVerdade.estado, falhou.documentacaoDaVerdade.falha, falhou.documentacaoDaVerdade.custoUsd, falhou.documentacaoDaVerdade.ms, falhou.documentacaoDaVerdade.reaproveitado], ['falhou', 'a sessão de decisão passou do teto', 0.2, 700, false])
  igual('falhou: o cartão traz o aviso da base da verdade e não a lista da publicação', falhou.cartaoDoMerge, { cartoes: 1, listaPublicacao: false, blocoDaDocumentacao: true })

  // --- (d) só o arquivo (sem evento): vale o estado gravado, inclusive "nada"
  const soArquivo = analisar({ atividade: base, eventos: [], documentacaoDaVerdade: { em: hh(1), chave: 'k', estado: 'nada', escritos: [], commit: null, nada: 'só refatoração', custoUsd: 0.1, ms: 900, falha: null } })
  igual('só o arquivo: rodou, estado nada, custo e ms do arquivo', [soArquivo.documentacaoDaVerdade.rodou, soArquivo.documentacaoDaVerdade.estado, soArquivo.documentacaoDaVerdade.custoUsd, soArquivo.documentacaoDaVerdade.ms, soArquivo.documentacaoDaVerdade.fonte], [true, 'nada', 0.1, 900, 'arquivo'])
  // --- (e) 20/11 (rodada 12): a conclusão voltou; a 1ª passada escreveu, a 2ª concluiu "nada": o estado é "escrito" (qualquer evento com escritos e sem falha)
  const duas = analisar({
    atividade: base,
    eventos: lista([
      [30, { event: 'documentacao-da-verdade', slug: 'x', itens: ['docs/a.md'], escritos: ['docs/a.md', 'docs/b.md'], commit: 'b2143338', nada: '', custoUsd: 0.48, ms: 127000, reaproveitado: false, falha: null }],
      [31, { event: 'documentacao-da-verdade', slug: 'x', itens: [], escritos: [], commit: null, nada: 'já está coberto na base', custoUsd: 0.09, ms: 9500, reaproveitado: false, falha: null }]
    ]),
    documentacaoDaVerdade: { em: hh(1), chave: 'k', estado: 'nada', escritos: [], commit: null, nada: 'já está coberto na base', custoUsd: 0.09, ms: 9500, falha: null }
  })
  igual('duas passadas, a última "nada": o estado é escrito, com os arquivos e o commit da que escreveu e o custo das duas', [duas.documentacaoDaVerdade.estado, duas.documentacaoDaVerdade.escritos, duas.documentacaoDaVerdade.commit, duas.documentacaoDaVerdade.custoUsd], ['escrito', ['docs/a.md', 'docs/b.md'], 'b2143338', 0.57])
  const escritaComFalha = analisar({ atividade: base, eventos: lista([[30, { event: 'documentacao-da-verdade', slug: 'x', itens: [], escritos: ['docs/a.md'], commit: 'c1', nada: '', custoUsd: 0.1, ms: 1, reaproveitado: false, falha: 'decisão sem marca' }]]) })
  igual('passada que escreveu COM falha não vira "escrito" por esta regra (segue falhou)', escritaComFalha.documentacaoDaVerdade.estado, 'falhou')
  igual('ensaio que não concluiu (verde null) conta em fases, mas nem verde nem vermelho', analisar({ atividade: base, eventos: lista([[1, { event: 'ensaio-da-fase', numero: 4, verde: null, rotas: 0 }]]) }).ensaio.eventos, 1)
}

console.log('(17e) Ondas 0 e 1 do plano de performance: pré-aquecimento, derrubada, ensaio adiado e voltas na mesma sessão (15/11)')
{
  const base = { apelido: 'x', slug: 'x', titulo: 'T', objetivo: '', estado: 'concluida', fases: [], criadaEm: '2026-11-15T10:00:00Z', concluidaEm: '2026-11-15T12:00:00Z', custoFasesUsd: 0, custoConducaoUsd: 0, custoTotalUsd: 0 }
  const hh = (m) => `2026-11-15T10:${String(m).padStart(2, '0')}:00Z`
  const lista = (xs) => xs.map(([min, x], i) => ({ seq: i, em: hh(min), ...x }))
  const comando = 'ensaio de API no ambiente da atividade'
  const nova = analisar({
    atividade: base,
    eventos: lista([
      [1, { event: 'ambiente-preaquecido', ok: false, motivo: 'não ficou pronto em 6 min' }],
      [5, { event: 'ensaio-da-fase', numero: 1, verde: null, adiado: true, rotas: 0, linha: 'ensaio adiado: o ambiente ainda estava montando (180 s); roda na próxima verificação' }],
      [6, { event: 'ensaio-da-fase', numero: 1, verde: null, adiado: true, rotas: 0, linha: 'ensaio adiado: o ambiente ainda está na primeira subida (banco); roda na próxima verificação' }],
      [8, { event: 'verificacao-da-fase', numero: 1, resultados: [{ comando: 'npm test', codigo: 0, antes: 0, ms: 9000 }, { comando, codigo: 0, ms: 4000 }] }],
      [9, { event: 'verificacao-da-fase', numero: 2, resultados: [{ comando, codigo: 0, ms: 1500 }] }],
      [10, { event: 'verificacao-devolvida-ao-dev', numero: 1, volta: 1, comandos: ['npm test'] }],
      [11, { event: 'verificacao-devolvida-ao-dev', numero: 1, volta: 2, comandos: ['npm test'] }],
      [12, { event: 'verificacao-devolvida-ao-dev', numero: 3, volta: 1, comandos: ['x'] }],
      [13, { event: 'reprovacao-na-mesma-sessao', numero: 2, volta: 1 }],
      [14, { event: 'ambiente-derrubado', limpo: true, resumo: 'derrubado e conferido' }]
    ])
  })
  igual('ambiente: não pré-aquecido, com o motivo, e a derrubada limpa', [nova.ambiente.preaquecido, nova.ambiente.motivoDoPreaquecimento, nova.ambiente.derrubadaLimpa], [false, 'não ficou pronto em 6 min', true])
  igual('ensaio: 2 adiados; espera = 4000 + 1500 dos itens + 180 s lidos da linha do adiado (o outro não traz tempo)', [nova.ensaio.adiados, nova.ensaio.msNasVerificacoes, nova.ensaio.msNosAdiados, nova.ensaio.msDeEspera], [2, 5500, 180000, 185500])
  confere('ensaio: o JSON diz como mediu', /ensaio de API no ambiente da atividade/.test(nova.ensaio.comoMediu) && /adiado/.test(nova.ensaio.comoMediu))
  igual('voltas: 3 da verificação em 2 fases, 1 reprovação', nova.voltas, { verificacaoNaMesmaSessao: 3, fasesComVoltaDaVerificacao: 2, reprovacaoNaMesmaSessao: 1 })
  const linha = formatarTexto(nova).split(String.fromCharCode(10)).find((l) => l.startsWith('ambiente e docs')) ?? ''
  confere('o texto traz pré-aquecimento, derrubada, adiados e voltas', linha.includes('pré-aquecido não (não ficou pronto em 6 min)') && linha.includes('derrubada limpa') && linha.includes('2 adiado(s); espera 186 s') && linha.includes('verificação 3 (2 fase(s)), reprovação 1'), linha)
  const ok = analisar({ atividade: base, eventos: lista([[1, { event: 'ambiente-preaquecido', ok: true }], [2, { event: 'ambiente-derrubado', limpo: false, resumo: 'sobrou o preview' }]]) })
  igual('pré-aquecido ok: true, sem motivo; derrubada suja: false', [ok.ambiente.preaquecido, ok.ambiente.motivoDoPreaquecimento, ok.ambiente.derrubadaLimpa], [true, null, false])
  const antiga = analisar({ atividade: base, eventos: [] })
  igual('atividade antiga: null e zeros, sem erro', [antiga.ambiente.preaquecido, antiga.ambiente.derrubadaLimpa, antiga.ensaio.adiados, antiga.ensaio.msDeEspera, antiga.voltas], [null, null, 0, 0, { verificacaoNaMesmaSessao: 0, fasesComVoltaDaVerificacao: 0, reprovacaoNaMesmaSessao: 0 }])
  confere('o texto da antiga não tem NaN nem undefined', !/NaN|undefined/.test(formatarTexto(antiga)))
  const comOrigens = analisar({ atividade: { ...base, fases: [{ numero: 1, origem: 'plano', repositorio: 'W' }, { numero: 2, origem: 'triagem', repositorio: 'W', acrescentadaEm: hh(5) }, { numero: 3, origem: 'review', repositorio: 'W', acrescentadaEm: hh(6) }] }, eventos: [] })
  igual('fases acrescentadas por origem: triagem e review certos', comOrigens.cabecalho.fases.acrescentadasPorOrigem, { triagem: 1, review: 1 })
}

console.log('(17c) cartão do merge: os dois títulos do bloco da documentação (15/11)')
{
  const base = { apelido: 'x', slug: 'x', titulo: 'T', objetivo: '', estado: 'concluida', fases: [], criadaEm: '2026-11-15T10:00:00Z' }
  const comTexto = (texto) => analisar({ atividade: base, eventos: [{ seq: 0, em: '2026-11-15T10:35:00Z', event: 'pergunta', id: 'm', tipo: 'gate-merge', ator: 'arquiteta', texto }] }).cartaoDoMerge.blocoDaDocumentacao
  const corpo = '- d-1 (base da verdade): `docs/a.md` — porque sim'
  igual('título antigo (escrita pela arquiteta)', comTexto(`**Merge**\n\n**Documentação escrita pela arquiteta (documentar):**\n${corpo}`), true)
  igual('título novo (escrita pelo agente de documentação)', comTexto(`**Merge**\n\n**Documentação escrita pelo agente de documentação (base da verdade):**\n${corpo}\n`), true)
  igual('sem o item da base da verdade não é o bloco', comTexto('**Merge**\n\n**Documentação escrita pelo agente de documentação (base da verdade):**\n- nada'), false)
}

console.log('(17d) sessão que atravessa atividades: o recorte começa nesta (15/11, rodada 2 da REIN)')
{
  const ev = (em, extra) => JSON.stringify({ em, ...extra })
  const ini = (em) => ev(em, { event: 'agente', ator: 'po', motivo: 'inicio' })
  const ativ = (em, slug) => ev(em, { event: 'atividade', resumo: { slug } })
  const ferr = (em, ms) => ev(em, { event: 'ferramenta-resultado', nome: 'mcp__arquiteta__executar_fase', ok: true, ms })
  const uso = (em, custo) => ev(em, { event: 'uso', ator: 'arquiteta', custoUsd: custo })
  const recusa = (em) => ev(em, { event: 'ferramenta-resultado', nome: 'mcp__arquiteta__x', ok: false, resumo: 'recusada' })
  // rodada 1 (slug -teste-1) de 06:49 a 08:00, parada de 5 h dentro dela; rodada 2 (slug -teste-2) começa 15:39:38 (criada 15:39:49)
  const antes = [
    ini('2026-11-15T06:49:00Z'), ativ('2026-11-15T06:49:10Z', 'base-teste-1'), uso('2026-11-15T06:50:00Z', 9), recusa('2026-11-15T06:51:00Z'),
    ferr('2026-11-15T07:00:00Z', 60000), uso('2026-11-15T12:30:00Z', 9), recusa('2026-11-15T12:31:00Z')
  ]
  const desta = [
    ini('2026-11-15T15:39:38Z'), ativ('2026-11-15T15:39:49Z', 'base-teste-2'), uso('2026-11-15T15:45:00Z', 1.5), ferr('2026-11-15T15:50:00Z', 120000), recusa('2026-11-15T15:55:00Z'), uso('2026-11-15T16:30:00Z', 0.5)
  ]
  const atividade = { apelido: 'x', slug: 'base-teste-2', titulo: 'T', objetivo: '', estado: 'concluida', fases: [], criadaEm: '2026-11-15T15:39:49Z', concluidaEm: '2026-11-15T16:30:00Z' }
  const pasta = mkdtempSync(join(tmpdir(), 'medir-recorte-'))
  try {
    writeFileSync(join(pasta, 'atividade.json'), JSON.stringify(atividade))
    const mede = (linhas) => {
      writeFileSync(join(pasta, 'sessao.jsonl'), `${linhas.join('\n')}\n`)
      return analisar(carregarAtividade(pasta, { raiz: join(pasta, 'nao-existe') }))
    }
    const so = mede(desta)
    const dois = mede([...antes, ...desta])
    igual('duas atividades seguidas: a medição da segunda é idêntica à do arquivo só com ela (JSON inteiro)', JSON.stringify(dois), JSON.stringify(so))
    confere('nenhum evento de antes das 15:39 sobrou', !JSON.stringify(dois).includes('06:49') && !JSON.stringify(dois).includes('T12:3'))
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
  // chat sem PO: não há `agente` de início; vale criadaEm - 2 min (a atividade anterior termina antes)
  const semPo = recorteDaAtividade(
    [JSON.parse(uso('2026-11-15T15:30:00Z', 9)), JSON.parse(uso('2026-11-15T15:37:00Z', 9)), JSON.parse(ativ('2026-11-15T15:39:49Z', 'base-teste-2')), JSON.parse(uso('2026-11-15T15:45:00Z', 1))],
    '2026-11-15T15:39:49Z', 'base-teste-2'
  )
  igual('sem PO (criada pelo chat): corta em criadaEm menos 2 min (15:37:49)', semPo.map((e) => e.em), ['2026-11-15T15:39:49Z', '2026-11-15T15:45:00Z'])
  // o `agente` de início da atividade ANTERIOR (sem PO na nova) não vale: há um `atividade` de outro slug entre ele e a criação
  const ancoraErrada = recorteDaAtividade(
    [JSON.parse(ini('2026-11-15T15:20:00Z')), JSON.parse(ativ('2026-11-15T15:20:10Z', 'outra')), JSON.parse(uso('2026-11-15T15:36:00Z', 9)), JSON.parse(ativ('2026-11-15T15:39:49Z', 'base-teste-2'))],
    '2026-11-15T15:39:49Z', 'base-teste-2'
  )
  igual('o início de outra atividade não é tomado como o desta', ancoraErrada.map((e) => e.em), ['2026-11-15T15:39:49Z'])
  // atividade antiga: o jsonl já começa depois do corte → fica igual (mesma referência, nada cortado)
  const antigo = [JSON.parse(ativ('2026-11-15T15:39:50Z', 'base-teste-2')), JSON.parse(uso('2026-11-15T15:45:00Z', 1))]
  igual('jsonl que começa depois de criadaEm fica igual', recorteDaAtividade(antigo, '2026-11-15T15:39:49Z', 'base-teste-2'), antigo)
  igual('sem criadaEm legível não corta', recorteDaAtividade(antigo, undefined, 'x'), antigo)
}

console.log('(17b) do disco: preview-ativo.json, qa.rodada-N.json e observacoes/documentacao-da-verdade.json')
{
  const pasta = mkdtempSync(join(tmpdir(), 'medir-amb-'))
  try {
    const slug = 'amb-1'
    writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ apelido: 'x', slug, titulo: 'T', objetivo: '', estado: 'concluida', fases: [], criadaEm: '2026-11-15T10:00:00Z' }))
    writeFileSync(join(pasta, 'preview-ativo.json'), JSON.stringify({ url: 'u', entrada: 'e', login: 'preview', subidoEm: '2026-11-15T10:01:00Z', estado: 'de-pe', foto: { Web: 'w1' } }))
    writeFileSync(join(pasta, 'qa.json'), JSON.stringify({ rodada: 2, veredito: 'aprovado', criterios: [], ambiente: { foto: { Web: 'w1' }, em: '2026-11-15T10:20:00Z' } }))
    writeFileSync(join(pasta, 'qa.rodada-1.json'), JSON.stringify({ rodada: 1, veredito: 'reprovado', criterios: [], ambiente: { foto: { Web: 'w0' }, em: '2026-11-15T10:10:00Z' } }))
    mkdirSync(join(pasta, 'observacoes'))
    writeFileSync(join(pasta, 'observacoes', 'documentacao-da-verdade.json'), JSON.stringify({ em: '2026-11-15T10:30:00Z', chave: 'k', estado: 'escrito', escritos: ['docs/b.md'], commit: 'abc', custoUsd: 0.3, ms: 100, falha: null }))
    const r = analisar(carregarAtividade(pasta, { raiz: join(pasta, 'nao-existe') }))
    igual('lido do disco: ambiente de pé com foto da Web, QA com foto nas duas rodadas, documentação escrita pelo arquivo', [r.ambiente.estadoFinal, r.ambiente.repositoriosNaFoto, r.qa.provasComFotoDoAmbiente, r.documentacaoDaVerdade.estado, r.documentacaoDaVerdade.escritos], ['de-pe', ['Web'], 2, 'escrito', ['docs/b.md']])
    writeFileSync(join(pasta, 'preview-ativo.json'), '{ quebrado')
    igual('registro do ambiente ilegível não lança: vira sem registro', analisar(carregarAtividade(pasta, { raiz: join(pasta, 'nao-existe') })).ambiente.registro, false)
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
}

console.log('(17d) o merge de ensaio do fim da rodada de teste (15/11, plano de performance 2.1)')
{
  const base = { apelido: 'x', slug: 'x', titulo: 'T', objetivo: '', estado: 'concluida', fases: [], criadaEm: '2026-11-15T10:00:00Z' }
  const lista = (eventos) => eventos.map((e, i) => ({ seq: i, em: '2026-11-15T10:35:00Z', ...e }))
  const sem = analisar({ atividade: base, eventos: [] })
  igual('atividade sem ensaio: rodou false e o resto null, sem linha no texto', [sem.ensaioDoMerge.rodou, sem.ensaioDoMerge.mergeOk, sem.ensaioDoMerge.publicacao, sem.ensaioDoMerge.documentador, formatarTexto(sem).includes('merge de ensaio')], [false, null, null, null, false])
  const com = analisar({
    atividade: base,
    eventos: lista([
      { event: 'merge-de-ensaio', repositorios: [{ nome: 'A', base: 'develop', sha: 'abc', ok: true }], ok: true, ms: 1000 },
      { event: 'publicacao-de-ensaio', ambiente: 'homologacao', passos: 8, rodaram: 9, simulados: 2, falharam: 0, conferencias: 3, ok: true, ms: 2000 },
      { event: 'documentador-de-ensaio', repositorios: [{ nome: 'A', estado: 'escrito' }, { nome: 'B', estado: 'nada' }], tetoEstourado: false, ms: 3000 }
    ])
  })
  igual('ensaio completo: merge ok, publicação somada, estados do documentador por repositório, ms somados', com.ensaioDoMerge, { rodou: true, mergeOk: true, publicacao: { ok: true, passos: 8, rodaram: 9, simulados: 2, falharam: 0 }, documentador: { estados: { A: 'escrito', B: 'nada' }, tetoEstourado: false }, ms: 6000 })
  const linha = formatarTexto(com).split(String.fromCharCode(10)).find((l) => l.startsWith('merge de ensaio')) ?? ''
  confere('o texto traz a linha "merge de ensaio" com merge, publicação e documentador', linha.includes('merge ok') && linha.includes('9 rodou, 2 simulado, 0 falhou') && linha.includes('A: escrito') && linha.includes('6 s'), linha)
  const semPlano = analisar({ atividade: base, eventos: lista([{ event: 'merge-de-ensaio', repositorios: [], ok: true, ms: 5 }, { event: 'publicacao-de-ensaio', ambiente: null, semPlano: true, passos: 0, rodaram: 0, simulados: 0, falharam: 0, conferencias: 0, ok: null, ms: 0 }, { event: 'documentador-de-ensaio', repositorios: [], tetoEstourado: true, ms: 1 }]) })
  igual('sem plano: publicação.ok null (não é falha); documentador com teto estourado aparece', [semPlano.ensaioDoMerge.publicacao.ok, semPlano.ensaioDoMerge.documentador.tetoEstourado], [null, true])
  const conflito = analisar({ atividade: base, eventos: lista([{ event: 'merge-de-ensaio', repositorios: [{ nome: 'A', base: 'develop', sha: null, ok: false }], ok: false, ms: 9 }]) })
  igual('merge em conflito: mergeOk false, sem publicação nem documentador', [conflito.ensaioDoMerge.rodou, conflito.ensaioDoMerge.mergeOk, conflito.ensaioDoMerge.publicacao, conflito.ensaioDoMerge.documentador], [true, false, null, null])
  confere('o texto do conflito não tem NaN nem undefined', !/NaN|undefined/.test(formatarTexto(conflito)))
}

console.log(
  falhas === 0
    ? `\nOK: ${total}/${total} casos passaram.`
    : `\nFALHOU: ${falhas} de ${total} casos.`
)
process.exit(falhas === 0 ? 0 : 1)
