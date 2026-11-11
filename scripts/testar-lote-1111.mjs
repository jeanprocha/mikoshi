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

// ---------------------------------------------------------------------------------------------------------------------
// Avaliação da 7.3 (11/11 à tarde): QA Haiku forçada, medir sem escopo, C12 de regressão na tela, cartões de rodada extra e "prove a olho".
// (B, o medir com alvo, está no testar-navegador R20 e no testar-lote-1011.)
// ---------------------------------------------------------------------------------------------------------------------
const PO = await empacotar('src/main/agentes/ferramentas-po.ts', 'po.mjs')
const QA = await empacotar('src/main/agentes/ferramentas-qa.ts', 'qa.mjs')

console.log('\n(A) a QA de tela longa roda no Sonnet')
{
  const crit = (n, prova = 'tela') => Array.from({ length: n }, (_, i) => ({ id: `C${i + 1}`, texto: 'x', provaPor: prova }))
  const seis = G.decidirModeloDaQa(undefined, { criterios: crit(6) })
  ok('sem pedido, 6 critérios de tela: Sonnet, com o motivo escrito', seis.ok && seis.qa.modelo === 'claude-sonnet-5-5' && /6 critérios de tela/.test(seis.qa.motivoDoModelo ?? ''), JSON.stringify(seis))
  const cinco = G.decidirModeloDaQa(undefined, { criterios: [...crit(5), { id: 'C9', texto: 'x', provaPor: 'api' }] })
  ok('sem pedido, 5 de tela (+1 de API): Haiku', cinco.ok && cinco.qa.modelo === 'claude-haiku-5-5', JSON.stringify(cinco))
  const daArquiteta = G.decidirModeloDaQa({ modelo: 'claude-sonnet-5-5', motivo_do_modelo: 'roteiro longo em duas telas com criação e apagamento de massa, recarga, medida de 390 px e três regressões' })
  ok('o pedido da 7.3 (recusado antes) agora passa', daArquiteta.ok && daArquiteta.qa.modelo === 'claude-sonnet-5-5', JSON.stringify(daArquiteta))
  ok('Sonnet sem motivo continua recusado', !G.decidirModeloDaQa({ modelo: 'claude-sonnet-5-5' }).ok)
  const plano = E.validarPlano?.({ fases: [], qa: { exigida: true, ...seis.qa } })
  ok('o motivo automático satisfaz o validador do plano.json (Sonnet pede motivoDoModelo)', !plano || plano.ok || !/motivoDoModelo/.test(plano.erro ?? ''), JSON.stringify(plano))
}

console.log('\n(C) regressão é da suíte')
{
  const r = PO.criteriosDeRegressaoNaTela([
    { id: 'C1', texto: 'Quando clico em Apagar endereço e confirmo, o endereço some do seletor', provaPor: 'tela' },
    { id: 'C12', texto: 'Editar e salvar o endereço, criar pelo Novo endereço e trocar o endereço da OS continuam funcionando', provaPor: 'tela' },
    { id: 'C13', texto: 'O salvar continua funcionando como antes', provaPor: 'codigo' },
    { id: 'C14', texto: 'A busca por código continua igual', provaPor: 'api' }
  ])
  ok('o C12 da 7.3 (tela) e um "continua igual" de API são recusados; o de código e o critério novo passam', JSON.stringify(r) === '["C12","C14"]', JSON.stringify(r))
  const t = PO.textoDaRecusaDeRegressao(['C12'])
  ok('a recusa manda provaPor "codigo" e diz que nada foi ao Jean', t.includes('provaPor "codigo"') && t.includes('Nada foi enviado ao Jean'), t)
  const fonte = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
  ok('o aprovar_spec da PO chama a recusa antes do cartão', fonte.includes('const regressao = criteriosDeRegressaoNaTela(specJson.valor.spec.criterios)'))
}

console.log('\n(D) rodada extra automática enquanto a QA avança')
{
  const fasesOk = [{ numero: 1, nome: 'código', instrucao: 'x', teste: 'x', depende: [], tentativa: 1, estado: 'ok' }]
  const veredito = (provados, total = 9) => ({ veredito: 'reprovado', criterios: Array.from({ length: total }, (_, i) => ({ id: `C${i + 1}`, resultado: i < provados ? 'passou' : 'nao-provado', porque: 'faltou prova' })) })
  const rodar = (sequencia) => {
    const at = atividade(`auto-${sequencia.join('')}`, { estado: 'executando', qa: { exigida: true, rodada: 0 }, fases: fasesOk })
    const destinos = []
    for (const p of sequencia) {
      const e = at.svc.entregarParaQa()
      destinos.push(e.destino ?? `recusa: ${e.mensagem}`)
      if (e.destino !== 'qa') break
      const v = at.svc.registrarVereditoQa(veredito(p))
      if (!v.ok) { destinos.push(`veredito recusado: ${v.mensagem}`); break }
      const b = at.ler()
      if (b.estado !== 'executando') { destinos.push(`estado ${b.estado}`); break }
    }
    const fim = at.svc.entregarParaQa()
    destinos.push(fim.destino)
    return { destinos, a: at.ler() }
  }
  const sete = rodar([0, 3, 5, 7])
  ok('7.3 (0 → 3 → 5 → 7): as rodadas 3 e 4 saem sem cartão; depois da 4ª vai ao fechamento', JSON.stringify(sete.destinos) === '["qa","qa","qa","qa","revisao"]' && sete.a.qa.rodadasAutomaticas === 2, JSON.stringify({ d: sete.destinos, qa: sete.a.qa }))
  ok('...o histórico de provados fica gravado', JSON.stringify(sete.a.qa.provadosPorRodada) === '[0,3,5,7]', JSON.stringify(sete.a.qa.provadosPorRodada))
  const empacou = rodar([3, 3])
  ok('empacada (3 → 3): a terceira volta a ser cartão (vai ao fechamento)', JSON.stringify(empacou.destinos) === '["qa","qa","revisao"]' && !empacou.a.qa.rodadasAutomaticas, JSON.stringify(empacou.destinos))
  ok('...e o histórico mostra a historia (entregaVaiAoFechamento coerente)', JSON.stringify(empacou.a.qa.provadosPorRodada) === '[3,3]')
}

console.log('\n(E) "prove a olho" é o último recurso')
{
  const op = (rotulo, porque = 'um porquê qualquer aqui') => ({ rotulo, porque })
  const fechamento = QA.problemaDeProvaPeloJean('A QA provou 7 de 9. Como fecho a 7.3?', [op('Concluir; C12 vira pendência'), op('Mais uma rodada de QA'), op('Eu provo C11 e C12 a olho')])
  ok('o cartão da 7.3 é recusado, citando a opção e os outros caminhos', !!fechamento && fechamento.includes('"Eu provo C11 e C12 a olho"') && fechamento.includes('semRolagem') && fechamento.includes('Já tentei'), fechamento)
  ok('com "Já tentei: …" na pergunta, passa', QA.problemaDeProvaPeloJean('Já tentei: medir com alvo (o PDF baixado não abre no navegador), chamar_api (não há rota). Você confere o PDF?', [op('Eu confiro o PDF'), op('Fica pendência')]) === null)
  ok('pergunta comum não é afetada (rodar migração manualmente, escolha de produto)', QA.problemaDeProvaPeloJean('Rodo a migração manualmente na homologação ou espero o deploy?', [op('Rodar agora'), op('Esperar o deploy')]) === null && QA.problemaDeProvaPeloJean('O principal pode ser apagado?', [op('Não'), op('Sim, com aviso')]) === null)
  const fonte = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
  ok('o perguntar_ao_jean aplica a recusa', fonte.includes('problemaDeProvaPeloJean(perguntaDita, opcoesDitas)'))
}

console.log(`\n${total - falhas}/${total} passaram`)
process.exit(falhas ? 1 : 0)
