#!/usr/bin/env node
/**
 * TESTE SECO do lote de 11/11 (avaliação da 7.2 da REIN: 1h26 de máquina e 2h30 presa entre a entrega e a republicação).
 *
 *   node scripts/testar-lote-1111.mjs
 *
 *  (1) fase com a lista de arquivos medida e VAZIA não conta como código depois da publicação; a "já existia" sem executor grava a lista vazia;
 *  (2) a triagem que passa o último critério de tela/API para o código dispensa a QA, e a entrega vai ao fechamento;
 *  (3) o chamar_api da QA confere a AUSÊNCIA no corpo inteiro (`esperar.nao_contem`), e o corte aponta essa saída.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

let falhas = 0
let total = 0
function ok(nome, condicao, detalhe = '') {
  total++
  if (condicao) console.log(`  ✓ ${nome}`)
  else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 900).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'lote-1111-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const P = await empacotar('src/main/publicacaoNoAr.ts', 'publicacao.mjs')
const S = await empacotar('src/main/atividades.ts', 'atividades.mjs')
const G = await empacotar('src/main/agentes/ferramentas-triagem.ts', 'triagem.mjs')
const E = await empacotar('src/main/agentes/estado.ts', 'estado.mjs')

/** Uma atividade em `executando` numa casa temporária, com o serviço real por cima. */
function atividade(nome, extra) {
  const home = mkdtempSync(join(dir, 'home-'))
  const slug = `lab-2026-11-11-${nome}`
  const raiz = join(home, 'atividades', slug)
  mkdirSync(raiz, { recursive: true })
  const caminho = join(raiz, 'atividade.json')
  writeFileSync(caminho, JSON.stringify({ slug, apelido: 'lab', titulo: nome, objetivo: nome, estado: 'executando', pasta: raiz, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases: [], ...extra }))
  const svc = new S.AtividadeService({ home, projeto: { apelido: 'lab', pasta: join(home, 'projetos', 'lab') }, aoMudar: () => {} })
  return { svc, raiz, slug, ler: () => JSON.parse(readFileSync(caminho, 'utf8')) }
}

console.log('\n(1) fase sem arquivo tocado não pede republicação')
{
  const fase = (numero, iso, extra = {}) => ({ numero, nome: `fase ${numero}`, estado: 'ok', repositorio: 'Ctrle7Api', concluidaEmIso: iso, ...extra })
  ok('lista medida e vazia: não é fase de código', !P.ehFaseDeCodigoOk(fase(5, '2026-11-11T13:49:00Z', { arquivosTocados: [] })))
  ok('sem a lista (fase antiga, medição que não rodou): continua contando', P.ehFaseDeCodigoOk(fase(5, '2026-11-11T13:49:00Z')))
  ok('com arquivo de código: conta', P.ehFaseDeCodigoOk(fase(5, '2026-11-11T13:49:00Z', { arquivosTocados: ['app/X.php'] })))

  // O caso da 7.2: publicação às 05:08, fases de código antes; a fase 5 ("já existia") fechada às 10:49.
  const slug = 'rein-2026-11-11-7-2'
  const publ = { em: '2026-11-11T05:08:00Z', atividade: slug, ambiente: 'homologacao', tipo: 'publicação', comando: '13 passo(s)', ok: true }
  const antes = [fase(1, '2026-11-11T04:40:00Z', { arquivosTocados: ['app/A.php'] }), fase(3, '2026-11-11T04:58:00Z', { arquivosTocados: ['app/B.php'] })]
  const vazia = publ && P.publicacaoDefasada({ entradasDoIndice: [publ], fases: [...antes, fase(5, '2026-11-11T13:49:00Z', { arquivosTocados: [] })], slug })
  ok('7.2: a fase 5 sem arquivo depois da publicação NÃO deixa a homologação defasada', !vazia.defasada, vazia.mensagem)
  const semLista = P.publicacaoDefasada({ entradasDoIndice: [publ], fases: [...antes, fase(5, '2026-11-11T13:49:00Z')], slug })
  ok('...sem a lista ela ainda contaria (o comportamento antigo, para a fase que não foi medida)', semLista.defasada)

  const { svc, ler } = atividade('ja-existia', {
    observacoesForaDeFase: 1,
    fases: [
      { numero: 1, nome: 'código', instrucao: 'x', teste: 'x', depende: [], tentativa: 1, estado: 'ok', arquivosTocados: ['app/A.php'] },
      { numero: 2, nome: 'corrigir C5', instrucao: 'x', teste: 'x', depende: [], tentativa: 1, estado: 'pendente', origem: 'qa' }
    ]
  })
  const r = svc.marcarFase(2, 'ok', 'git log: nada a mudar, o Jean passou o C5 para o código', 'nada', true)
  const f2 = ler().fases.find((f) => f.numero === 2)
  ok('marcar_fase "já existia" sem executor grava arquivosTocados: []', r.ok && Array.isArray(f2.arquivosTocados) && f2.arquivosTocados.length === 0 && f2.origem === 'ja-existia', JSON.stringify({ r, f2 }))
  ok('...e a fase que rodou continua com os arquivos dela', ler().fases[0].arquivosTocados[0] === 'app/A.php')
}

console.log('\n(2) a triagem que tira o último critério de interface dispensa a QA')
{
  const preparar = (provas) => {
    const at = atividade(`triagem-${provas.join('')}`, { qa: { exigida: true, rodada: 1, ultimoVeredito: 'reprovado' }, fases: [{ numero: 1, nome: 'código', instrucao: 'x', teste: 'x', depende: [], tentativa: 1, estado: 'ok' }] })
    const criterios = provas.map((p, i) => ({ id: `C${i + 1}`, texto: `quando ${i}, então ${i}`, provaPor: p }))
    writeFileSync(join(at.raiz, 'spec.json'), JSON.stringify({ tipo: 'desenvolvimento', porte: 'medio', objetivo: 'portas do cliente', dentro: ['a'], fora: [], criterios, contrato: { muda: false }, decidiSozinha: [], aprovadaEm: new Date().toISOString() }))
    const lida = E.lerSpec(at.raiz)
    const aberta = E.abrirTriagem(at.raiz, { motivo: 'entregar_para_qa recusou', bloqueia: true })
    at.svc.abrirTriagem()
    const ctx = { atividades: at.svc, validarTetos: () => null, emitir: () => {}, arquivosCitados: () => [] }
    return { ...at, ctx, preparo: { spec: lida.ok, triagem: aberta.ok ?? !!aberta } }
  }
  const deps = { perguntouDepoisDe: () => true }

  const tudo = preparar(['api', 'tela', 'codigo'])
  const r = G.responderTriagem(tudo.ctx, { decisao: 'jean', texto: 'O Jean passou C1 e C2 para prova pelo código e dispensou a QA.', criterios_por_codigo: ['C1', 'C2'] }, deps)
  const a = tudo.ler()
  ok('preparo: spec.json válido e triagem aberta', tudo.preparo.spec && tudo.preparo.triagem, JSON.stringify(tudo.preparo))
  ok('todos os critérios no código: qa.exigida vira false, com o motivo', !r.erro && a.qa.exigida === false && /triagem/.test(a.qa.motivo ?? ''), JSON.stringify({ texto: r.texto ?? r, qa: a.qa }))
  ok('...a resposta diz que a QA foi dispensada', JSON.stringify(r).includes('QA foi DISPENSADA'))
  ok('...e a entrega passa a ir ao fechamento', tudo.svc.entregaVaiAoFechamento())

  const parte = preparar(['api', 'tela'])
  G.responderTriagem(parte.ctx, { decisao: 'jean', texto: 'O Jean passou só o C1 para prova pelo código.', criterios_por_codigo: ['C1'] }, deps)
  ok('ainda sobra critério de tela: a QA continua exigida', parte.ler().qa.exigida === true && !parte.svc.entregaVaiAoFechamento())

  const de = atividade('dispensar', { qa: { exigida: false, motivo: 'só código', rodada: 0 } })
  const d = de.svc.dispensarQaSemCriterioDeInterface('x')
  ok('QA já dispensada: não reescreve o motivo', d.ok && d.dispensou === false && de.ler().qa.motivo === 'só código')
}

console.log('\n(3) a QA confere a ausência no corpo inteiro')
{
  const fonte = readFileSync(join(process.cwd(), 'src', 'main', 'agentes', 'ferramentas-qa.ts'), 'utf8')
  ok('o esquema do chamar_api tem esperar.nao_contem', /nao_contem: z\.string\(\)\.optional\(\)/.test(fonte))
  ok('a conferência recusa quando o corpo (inteiro, mascarado) contém o texto', fonte.includes('corpoMascarado.toLowerCase().includes(args.esperar.nao_contem.toLowerCase())'))
  ok('o aviso do corte manda usar esperar.contem/nao_contem', fonte.includes('chame de novo com esperar.contem ou esperar.nao_contem'))
}

console.log(`\n${total - falhas}/${total} passaram`)
process.exit(falhas ? 1 : 0)
