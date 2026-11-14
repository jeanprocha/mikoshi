#!/usr/bin/env node
/**
 * TESTE SECO do lote de 14/11 (ponto 1 da avaliação da semana de 09 a 14/11: a QA que queima rodada — 36 de 47 rodadas reprovadas não eram
 * defeito de código, 18 de 28 fases "Corrigir Cn" fecharam como "já existia").
 *
 *   node scripts/testar-lote-1411.mjs
 *
 *  (1) a reprovação com "falhou" não abre fase sozinha: o techlead classifica (código, ambiente, massa, critério, prova); só "código" abre fase;
 *  (2) só a rodada com defeito de código conta no teto de duas; teto total de 6; duas rodadas seguidas sem avanço vão ao fechamento;
 *  (3) a rodada extra com condição do Jean volta ao techlead e a entrega seguinte abre a rodada;
 *  (4) a rodada sem nenhuma prova (QA sem ferramentas) não conta;
 *  (5) a fumaça da entrega: obrigatória com ambiente publicado; 5xx, 404 e conferência que falha seguram a bola;
 *  (6) o repositório sem publicação própria não herda a de outro; o cache do artisan pede reload; o prefixo do repositório termina na barra;
 *  (7) o teto de falhas de tela vira pausa que a leitura no código libera;
 *  (8) a triagem com o Jean reescreve o texto do critério no spec.json.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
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
const dir = mkdtempSync(join(DIST_TESTE, 'lote-1411-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const P = await empacotar('src/main/publicacaoNoAr.ts', 'publicacao.mjs')
const S = await empacotar('src/main/atividades.ts', 'atividades.mjs')
const T = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'techlead.mjs')
const QA = await empacotar('src/main/agentes/ferramentas-qa.ts', 'qa.mjs')
const G = await empacotar('src/main/agentes/ferramentas-triagem.ts', 'triagem.mjs')
const E = await empacotar('src/main/agentes/estado.ts', 'estado.mjs')
const N = await empacotar('src/main/navegador.ts', 'navegador.mjs')
const A = await empacotar('src/main/arquiteta.ts', 'arquiteta.mjs')

/** Uma atividade numa casa temporária, com o serviço real por cima. */
function atividade(nome, extra) {
  const home = mkdtempSync(join(dir, 'home-'))
  const slug = `lab-2026-11-14-${nome}`
  const raiz = join(home, 'atividades', slug)
  mkdirSync(raiz, { recursive: true })
  const caminho = join(raiz, 'atividade.json')
  writeFileSync(caminho, JSON.stringify({ slug, apelido: 'lab', titulo: nome, objetivo: nome, estado: 'executando', pasta: raiz, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases: [], ...extra }))
  const svc = new S.AtividadeService({ home, projeto: { apelido: 'lab', pasta: join(home, 'projetos', 'lab') }, aoMudar: () => {} })
  return { svc, raiz, slug, ler: () => JSON.parse(readFileSync(caminho, 'utf8')) }
}
const faseOk = (numero, extra = {}) => ({ numero, nome: `fase ${numero}`, instrucao: 'x', teste: 'x', depende: [], tentativa: 1, estado: 'ok', ...extra })
const reprova = (falhou, passou = []) => ({
  veredito: 'reprovado',
  criterios: [
    ...passou.map((id) => ({ id, resultado: 'passou', prova: `provas/qa/${id}/` })),
    ...falhou.map((id) => ({ id, resultado: 'falhou', como: 'GET /itens', oQueVi: 'erro 503', esperava: 'a lista' }))
  ]
})

console.log('\n(1) a reprovação espera a causa do techlead')
{
  const at = atividade('classificar', { estado: 'qa', qa: { exigida: true, rodada: 0 }, criterios: [{ id: 'C1', texto: 'a lista aparece' }, { id: 'C2', texto: 'o total confere' }, { id: 'C3', texto: 'a busca filtra' }], fases: [faseOk(1, { atende: ['C1', 'C2', 'C3'] })] })
  const r = at.svc.registrarVereditoQa(reprova(['C1', 'C2', 'C3']))
  const a = at.ler()
  ok('reprovado: nenhuma fase nasce; a bola vai ao techlead com a lista a classificar', r.ok && a.fases.length === 1 && a.estado === 'executando' && a.agente === 'techlead' && r.aClassificar.join() === 'C1,C2,C3', JSON.stringify({ r, estado: a.estado }))
  ok('nada roda antes da classificação', !at.svc.podeExecutarFase(1).ok && at.svc.podeExecutarFase(1).mensagem.includes('classificar_reprovacao'))
  ok('classificar só parte: recusado (todo critério que falhou leva causa)', !at.svc.classificarReprovacao([{ id: 'C1', causa: 'codigo', evidencia: 'Itens.php:40 não trata a lista vazia, o 503 vem daí' }]).ok)
  ok('causa que não existe: recusada', !at.svc.classificarReprovacao([
    { id: 'C1', causa: 'codigo', evidencia: 'Itens.php:40 não trata a lista vazia, o 503 vem daí' },
    { id: 'C2', causa: 'sorte', evidencia: 'nenhuma evidência boa, só para testar a recusa' },
    { id: 'C3', causa: 'prova', evidencia: 'a QA clicou no botão errado, a prova tela-1 mostra' }
  ]).ok)
  const c = at.svc.classificarReprovacao([
    { id: 'C1', causa: 'codigo', evidencia: 'Itens.php:40 não trata a lista vazia, o 503 vem daí' },
    { id: 'C2', causa: 'massa', evidencia: 'SELECT na OS 24: foi apagada pela rodada anterior da QA' },
    { id: 'C3', causa: 'prova', evidencia: 'a QA clicou no botão errado, a prova tela-1 mostra o modal certo' }
  ])
  const b = at.ler()
  ok('só "código" abre fase: uma "Corrigir C1", origem qa, com a evidência na instrução', c.ok && b.fases.length === 2 && b.fases[1].nome === 'Corrigir C1 (QA, rodada 1)' && b.fases[1].origem === 'qa' && b.fases[1].instrucao.includes('Itens.php:40'), JSON.stringify(b.fases[1]))
  ok('com causa no código, a rodada CONTA no teto', !b.qa.rodadasSemDefeito && b.qa.classificacoes.length === 3 && !b.qa.aClassificar)
  ok('a resposta diz o que fazer com cada causa', c.mensagem.includes('massa (C2)') && c.mensagem.includes('prova (C3)'), c.mensagem)
}

console.log('\n(2) a contagem de rodadas')
{
  ok('rodadasQueContam desconta as sem defeito', S.rodadasQueContam({ qa: { rodada: 4, rodadasSemDefeito: 3 } }) === 1)
  ok('teto total 6, mais as extras do Jean (as automáticas não sobem)', S.tetoTotalDeRodadas({ qa: { rodadasExtras: 3, rodadasAutomaticas: 2 } }) === 7)
  ok('empacada: duas seguidas sem avanço (2 → 2 → 1)', S.qaEmpacada({ qa: { provadosPorRodada: [2, 2, 1] } }) && !S.qaEmpacada({ qa: { provadosPorRodada: [2, 2] } }) && !S.qaEmpacada({ qa: { provadosPorRodada: [1, 1, 2] } }))
  const semDefeito = S.proximaRodadaDaQa({ qa: { rodada: 3, rodadasSemDefeito: 3, provadosPorRodada: [1, 2, 3] } })
  ok('3 rodadas sem defeito, avançando: abre a quarta sem cartão', semDefeito.abre === true && !semDefeito.automatica)
  const extra = S.proximaRodadaDaQa({ qa: { rodada: 6, provadosPorRodada: [1, 1, 1], extraLiberada: true } })
  ok('a extra que o Jean liberou abre mesmo empacada e no teto', extra.abre === true)
  const at = atividade('ambiente-nao-conta', { estado: 'qa', qa: { exigida: true, rodada: 0 }, criterios: [{ id: 'C1', texto: 'a lista' }], fases: [faseOk(1, { atende: ['C1'] })] })
  at.svc.registrarVereditoQa(reprova(['C1']))
  at.svc.classificarReprovacao([{ id: 'C1', causa: 'ambiente', evidencia: 'o route:cache rodou depois do reload; o servidor serve a rota velha' }])
  const e2 = at.svc.entregarParaQa()
  ok('rodada classificada como ambiente: não conta, a entrega abre a rodada 2', e2.ok && e2.destino === 'qa' && at.ler().qa.rodadasSemDefeito === 1, e2.mensagem)
}

console.log('\n(3) a rodada extra com a condição do Jean')
{
  const at = atividade('extra-condicao', { estado: 'revisao', qa: { exigida: true, rodada: 3, provadosPorRodada: [2, 2, 2], ultimoVeredito: 'reprovado', rodadasSemDefeito: 3 }, fases: [faseOk(1)] })
  ok('condição: o texto do Jean depois do porquê do botão', A.condicaoDaRodadaExtra(`Liberar rodada — ${A.PORQUE_DA_RODADA_EXTRA.replace(/\.$/, '')}. Antes, republique a Api e crie a OS de teste`) === 'Antes, republique a Api e crie a OS de teste')
  ok('só o clique: sem condição', A.condicaoDaRodadaExtra(`Liberar rodada — ${A.PORQUE_DA_RODADA_EXTRA}`) === '')
  const r = at.svc.liberarRodadaExtraDaQa('as rodadas provaram o build velho', { condicao: 'Antes, republique a Api e crie a OS de teste' })
  const a = at.ler()
  ok('com condição: volta ao techlead, não à QA', r.ok && r.paraOTechlead && a.estado === 'executando' && a.agente === 'techlead' && a.qa.extraLiberada === true && a.qa.condicaoDaExtra.includes('republique'), JSON.stringify({ r, estado: a.estado }))
  ok('a condição vai ao caderno', readFileSync(join(at.raiz, 'caderno.md'), 'utf8').includes('republique a Api'))
  const e = at.svc.entregarParaQa()
  ok('a entrega seguinte abre a rodada, mesmo com a QA "empacada"', e.ok && e.destino === 'qa' && !at.ler().qa.extraLiberada, e.mensagem)
  const sem = atividade('extra-sem-condicao', { estado: 'revisao', qa: { exigida: true, rodada: 2, provadosPorRodada: [2, 2], ultimoVeredito: 'reprovado' }, fases: [faseOk(1)] })
  const r2 = sem.svc.liberarRodadaExtraDaQa('faltou prova de tela')
  ok('sem condição: direto à QA, como antes', r2.ok && sem.ler().estado === 'qa' && !!sem.ler().qa.rodadaAbertaEm)
  const cedo = atividade('extra-cedo', { estado: 'revisao', qa: { exigida: true, rodada: 1, provadosPorRodada: [2], ultimoVeredito: 'reprovado' }, fases: [faseOk(1)] })
  ok('com rodada ainda livre: recusada (entregar_para_qa abre a próxima)', !cedo.svc.liberarRodadaExtraDaQa('mais uma').ok)
}

console.log('\n(4) a rodada sem nenhuma prova não conta')
{
  const at = atividade('sem-ferramentas', { estado: 'qa', qa: { exigida: true, rodada: 0, rodadaAbertaEm: new Date(Date.now() - 60_000).toISOString() }, fases: [faseOk(1)] })
  ok('provasDaRodada: nada em provas/ desde a abertura = 0', QA.provasDaRodada(at.raiz, at.ler().qa.rodadaAbertaEm, 1) === 0)
  ok('provasDaRodada: sem a hora de abertura, null (ninguém é dispensado)', QA.provasDaRodada(at.raiz, undefined, 1) === null)
  mkdirSync(join(at.raiz, 'provas', 'tela-0915'), { recursive: true })
  ok('provasDaRodada: uma pasta de tela nova conta', QA.provasDaRodada(at.raiz, at.ler().qa.rodadaAbertaEm, 1) === 1)
  const velha = join(at.raiz, 'provas', 'qa', '1')
  mkdirSync(velha, { recursive: true })
  const antes = new Date(Date.now() - 3_600_000)
  utimesSync(velha, antes, antes)
  ok('provasDaRodada: a prova de antes da rodada não conta', QA.provasDaRodada(at.raiz, at.ler().qa.rodadaAbertaEm, 1) === 1)
  const r = at.svc.registrarVereditoQa({ veredito: 'reprovado', criterios: [{ id: 'C1', resultado: 'nao-provado', porque: 'não consegui abrir a tela' }] }, { semFerramentas: true })
  const a = at.ler()
  ok('veredito todo "não provado" sem prova nenhuma: a rodada não conta e volta ao techlead', r.ok && a.qa.rodada === 0 && a.qa.rodadasSemPreview === 1 && a.estado === 'executando', JSON.stringify({ r, qa: a.qa }))
}

console.log('\n(5) a fumaça da entrega')
{
  const resposta = (status, ok = true) => ({ ok, texto: `GET https://homolog/api/itens → ${status} OK (40 ms)\nCorpo…` })
  const tudoOk = await T.rodarFumaca([{ metodo: 'GET', url: 'https://homolog/api/itens/31603', esperar: { contem: 'cep' } }], async () => resposta(200))
  ok('200 com a conferência: passa', tudoOk.ok && tudoOk.linhas[0].includes('→ 200'), JSON.stringify(tudoOk))
  const cinco = await T.rodarFumaca([{ metodo: 'GET', url: 'https://homolog/api/itens' }, { metodo: 'GET', url: 'https://homolog/api/outra' }], async () => resposta(503))
  ok('503: segura a bola e para na primeira', !cinco.ok && cinco.linhas.length === 1 && cinco.linhas[0].includes('FALHOU'), JSON.stringify(cinco))
  const nao = await T.rodarFumaca([{ metodo: 'GET', url: 'https://homolog/api/nova' }], async () => resposta(404))
  ok('404 (rota nova que não está no ar): segura', !nao.ok)
  const conf = await T.rodarFumaca([{ metodo: 'GET', url: 'https://homolog/api/itens', esperar: { contem: 'cep' } }], async () => ({ ok: false, texto: 'CONFERÊNCIA FALHOU: o corpo não contém "cep".\nGET https://homolog/api/itens → 200 OK (30 ms)' }))
  ok('conferência que falha (texto ausente): segura', !conf.ok && conf.linhas[0].includes('não contém'), JSON.stringify(conf))
  const post = await T.rodarFumaca([{ metodo: 'POST', url: 'https://homolog/api/itens' }], async () => resposta(200))
  ok('POST sem credencial: recusado (fumaça é leitura; POST só para entrar)', !post.ok)
  const semRede = await T.rodarFumaca([{ metodo: 'GET', url: 'https://fora/x' }], async () => ({ ok: false, texto: 'Recusado, nada foi enviado: o host não é da ficha.' }))
  ok('chamada recusada (host fora da ficha): segura', !semRede.ok)

  const slug = 'lab-2026-11-14-fumaca'
  const publicacao = { em: new Date(Date.now() - 3_600_000).toISOString(), atividade: slug, ambiente: 'homologacao', tipo: 'publicação', comando: '3 passo(s)', ok: true }
  const montar = () => {
    const at = atividade('fumaca', { qa: { exigida: true, rodada: 0 }, fases: [faseOk(1, { concluidaEmIso: new Date(Date.now() - 7_200_000).toISOString() })] })
    const ctx = { atividades: at.svc, emitir: () => {}, papelAtual: () => ({ papel: 'techlead' }), entradasDoIndice: () => [{ ...publicacao, atividade: at.slug }], ambientesDosRepositorios: () => ({}) }
    return { at, ctx }
  }
  const { at, ctx } = montar()
  const semFumaca = await T.entregarParaQa(ctx, {}, { chamar: async () => resposta(200) })
  ok('ambiente publicado e QA exigida: sem fumaça, recusa e diz o que declarar', !semFumaca.ok && semFumaca.texto.includes('falta a fumaça') && at.ler().estado === 'executando', semFumaca.texto)
  const ruim = await T.entregarParaQa(ctx, { fumaca: [{ metodo: 'GET', url: 'https://homolog/api/itens' }] }, { chamar: async () => resposta(500) })
  ok('fumaça com 500: a bola não passa', !ruim.ok && ruim.texto.includes('a bola NÃO passou') && at.ler().estado === 'executando', ruim.texto)
  const boa = await T.entregarParaQa(ctx, { fumaca: [{ metodo: 'GET', url: 'https://homolog/api/itens', esperar: { status: 200 } }] }, { chamar: async () => resposta(200) })
  ok('fumaça ok: entregue à QA, e a fumaça fica no histórico', boa.ok && at.ler().estado === 'qa' && readFileSync(join(at.raiz, 'historico.md'), 'utf8').includes('Fumaça da entrega'), boa.texto)
  const semPublicacao = atividade('fumaca-preview', { qa: { exigida: true, rodada: 0 }, fases: [faseOk(1)] })
  const pv = await T.entregarParaQa({ ...ctx, atividades: semPublicacao.svc, entradasDoIndice: () => [] }, {}, {})
  ok('sem publicação (a QA prova no preview): a fumaça não é exigida', pv.ok && semPublicacao.ler().estado === 'qa', pv.texto)
}

console.log('\n(6) o que está no ar, por repositório')
{
  const slug = 'rein-2026-11-13-7-5'
  const fase = (numero, repositorio, iso) => ({ numero, nome: `fase ${numero}`, estado: 'ok', repositorio, concluidaEmIso: iso, arquivosTocados: [`${repositorio}/x.php`] })
  const homolog = { em: '2026-11-13T23:29:00Z', atividade: slug, ambiente: 'homologacao', tipo: 'publicação', comando: '12 passo(s)', ok: true, repositorios: ['Ctrle7Api'] }
  const fases = [fase(1, 'Ctrle7Api', '2026-11-13T22:00:00Z'), fase(11, 'Ctrle', '2026-11-13T22:30:00Z')]
  const antiga = P.publicacaoDefasada({ entradasDoIndice: [homolog], fases, slug })
  ok('sem a ficha dizer quem serve o Ctrle: a regra de antes (herda a última publicação)', !antiga.defasada)
  const mapa = { Ctrle7Api: ['homologacao'], Ctrle7Web: ['homologacao'], Ctrle: ['teste05'] }
  const nova = P.publicacaoDefasada({ entradasDoIndice: [homolog], fases, slug, ambientesDosRepositorios: mapa })
  ok('com a ficha: a fase do Ctrle sem publicação no teste05 segura a entrega', nova.defasada && nova.mensagem.includes('Ctrle (ambiente: teste05)') && nova.fasesDepois.map((f) => f.numero).join() === '11', nova.mensagem)
  const teste05 = { em: '2026-11-13T23:40:00Z', atividade: slug, ambiente: 'teste05', tipo: 'escrita', comando: 'git checkout -B rein-7-5 origin/rein-7-5', ok: true, repositorios: ['Ctrle'] }
  ok('com o checkout no teste05 gravado com o repositório: libera', !P.publicacaoDefasada({ entradasDoIndice: [homolog, teste05], fases, slug, ambientesDosRepositorios: mapa }).defasada)
  ok('no fechamento, a pendência de publicação libera', !P.publicacaoDefasada({ entradasDoIndice: [homolog], fases, slug, ambientesDosRepositorios: mapa, para: 'fechamento', pendencias: [{ titulo: 'Publicação do Ctrle adiada', motivo: 'o Jean decidiu' }] }).defasada)

  ok('artisan route:cache pede reload', P.planoTrocaCodigoDoServidor([{ tipo: 'comando', comando: 'php artisan route:cache' }], []))
  ok('artisan config:cache e optimize também; artisan migrate:status não', P.RE_ARTISAN_QUE_CACHEIA.test('cd api && php artisan config:cache') && P.RE_ARTISAN_QUE_CACHEIA.test('php artisan optimize') && !P.RE_ARTISAN_QUE_CACHEIA.test('php artisan migrate:status'))

  const projeto = { pasta: '/home/jean/projetos/rein', repositorios: [{ nome: 'Ctrle', pasta: '/home/jean/projetos/rein/Ctrle' }, { nome: 'Ctrle7Api', pasta: '/home/jean/projetos/rein/Ctrle7Api' }] }
  ok('"Ctrle7Api/app" é do Ctrle7Api, e não do Ctrle (o prefixo termina na barra)', A.repositoriosDaOrigem(projeto, ['Ctrle7Api/app']).join() === 'Ctrle7Api', JSON.stringify(A.repositoriosDaOrigem(projeto, ['Ctrle7Api/app'])))
  ok('"Ctrle/api/v1" continua do Ctrle', A.repositoriosDaOrigem(projeto, ['Ctrle/api/v1']).join() === 'Ctrle')
}

console.log('\n(7) o teto de falhas de tela é pausa')
{
  const passo = (alvo) => ({ acao: 'clicar', alvo })
  const falhas = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`clicar|#b${i}`, { n: 1, passo: `clicar #b${i}` }]))
  const tetos = { provas: 15, falhasNoMesmoPasso: 3, falhasNaRodada: 5 }
  const parado = N.avaliarLimiteDeProvas({ chamadas: 5, falhas: falhas(5) }, [passo('#novo')], tetos)
  ok('5 falhas: recusa e diz que a leitura no código reabre', !parado.ok && parado.motivo.includes('reabre 3 tentativas'), parado.motivo)
  const liberado = N.liberarRodadaPelaLeitura({ chamadas: 5, falhas: falhas(5) }, 5)
  ok('a leitura com a rodada parada soma uma liberação', liberado?.liberacoes === 1)
  ok('liberada: a 6ª tentativa passa', N.avaliarLimiteDeProvas({ ...liberado, falhas: falhas(5) }, [passo('#novo')], tetos).ok)
  ok('...até 8 falhas', !N.avaliarLimiteDeProvas({ chamadas: 8, falhas: falhas(8), liberacoes: 1 }, [passo('#novo')], tetos).ok)
  ok('leitura sem a rodada parada não libera nada', N.liberarRodadaPelaLeitura({ chamadas: 2, falhas: falhas(2) }, 5) === null)
  ok('duas liberações: a terceira não vem', N.liberarRodadaPelaLeitura({ chamadas: 11, falhas: falhas(11), liberacoes: 2 }, 5) === null)
  const fim = N.avaliarLimiteDeProvas({ chamadas: 11, falhas: falhas(11), liberacoes: 2 }, [passo('#novo')], tetos)
  ok('depois de duas leituras: feche o veredito', !fim.ok && fim.motivo.includes('feche o veredito'), fim.motivo)
  ok('o teto de 15 provas segue duro', !N.avaliarLimiteDeProvas({ chamadas: 15, falhas: {}, liberacoes: 1 }, [passo('#novo')], tetos).ok)
  const pasta = mkdtempSync(join(dir, 'hist-'))
  N.gravarHistoricoDeProvas(pasta, 2, { chamadas: 6, falhas: falhas(5), liberacoes: 1 })
  ok('a liberação sobrevive à leitura do disco', N.lerHistoricoDeProvas(pasta, 2).liberacoes === 1)
}

console.log('\n(8) a triagem com o Jean reescreve o critério')
{
  const pasta = mkdtempSync(join(dir, 'spec-'))
  const g = E.escreverSpec(pasta, { tipo: 'desenvolvimento', porte: 'medio', objetivo: 'mostrar a lista de itens', dentro: ['a lista'], fora: [], contrato: { muda: false }, decidiSozinha: [], aprovadaEm: new Date().toISOString(), criterios: [{ id: 'C1', texto: 'a lista mostra cinco itens', provaPor: 'tela' }, { id: 'C2', texto: 'o total confere', provaPor: 'api' }] })
  ok('spec.json de teste gravado', g.ok, g.erro)
  const r = G.reescreverCriteriosDaSpec(pasta, [{ id: 'c1', texto: 'a lista mostra os itens ativos, sem os cancelados' }])
  const lido = E.lerSpec(pasta)
  ok('o texto novo vai ao spec.json; o provaPor fica', r.ok && lido.valor.criterios[0].texto === 'a lista mostra os itens ativos, sem os cancelados' && lido.valor.criterios[0].provaPor === 'tela' && lido.valor.criterios[1].texto === 'o total confere', JSON.stringify(lido.valor?.criterios))
  ok('critério que a SPEC não tem: recusado, nada gravado', !G.reescreverCriteriosDaSpec(pasta, [{ id: 'C9', texto: 'qualquer coisa com tamanho' }]).ok)
  const at = atividade('reescrever', { criterios: [{ id: 'C1', texto: 'velho' }] })
  at.svc.reescreverCriterios([{ id: 'C1', texto: 'a lista mostra os itens ativos' }], 'decisão do Jean na triagem t-2')
  ok('a atividade acompanha e o histórico registra', at.ler().criterios[0].texto === 'a lista mostra os itens ativos' && readFileSync(join(at.raiz, 'historico.md'), 'utf8').includes('Critério reescrito'))
}

console.log(`\n${total - falhas}/${total} passaram`)
process.exit(falhas ? 1 : 0)
