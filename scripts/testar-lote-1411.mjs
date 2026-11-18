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
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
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

// =====================================================================================================================================
// Ponto 2 da avaliação da semana (fases que nascem depois do plano): as seis propostas, na ordem em que foram feitas.
// =====================================================================================================================================
const R = await empacotar('src/main/receitaDePublicacao.ts', 'receita.mjs')
const F = await empacotar('src/main/agentes/ferramentas-fechamento.ts', 'fechamento.mjs')
const AMB = await empacotar('src/main/ambientes.ts', 'ambientes.mjs')

/** Um projeto temporário com a ficha (`docs/.IA/environment/ambientes.json`) e o que mais o teste pedir. */
function projetoComFicha(ambientes) {
  const pasta = mkdtempSync(join(dir, 'projeto-'))
  mkdirSync(join(pasta, 'docs', '.IA', 'environment'), { recursive: true })
  writeFileSync(join(pasta, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify(ambientes, null, 2))
  return pasta
}
const teste05 = { host: 'servidor-de-teste', pasta: '/srv/teste05', branchBase: 'base' }

console.log('\n(9) a triagem "jean" grava as fases e as pendências que vêm junto')
{
  const preparar = (nome) => {
    const at = atividade(nome, { qa: { exigida: true, rodada: 0 }, fases: [faseOk(1)] })
    E.abrirTriagem(at.raiz, { motivo: 'o legado recusa a data no formato ISO', bloqueia: true })
    at.svc.abrirTriagem()
    const ctx = { atividades: at.svc, validarTetos: () => null, emitir: () => {}, arquivosCitados: () => [] }
    return { ...at, ctx }
  }
  const deps = { perguntouDepoisDe: () => true }
  const comFase = preparar('jean-fase')
  const r = G.responderTriagem(comFase.ctx, { decisao: 'jean', texto: 'O Jean decidiu converter a data para DD-MM-AAAA antes de enviar.', fases: [{ nome: 'Converter a data para o legado', instrucao: 'Converta a data de nascimento para DD-MM-AAAA antes do POST em ClienteCtrle.php.', teste: 'o POST manda 20-05-1990', atende: [] }] }, deps)
  const a = comFase.ler()
  ok('"jean" com fases: a fase entra no plano (antes era descartada sem aviso)', !r.erro && a.fases.length === 2 && a.fases[1].origem === 'triagem', JSON.stringify(r).slice(0, 400))
  const comPend = preparar('jean-pend')
  const p = G.responderTriagem(comPend.ctx, { decisao: 'jean', texto: 'O Jean adiou a máscara do telefone.', pendencias: [{ titulo: 'Máscara do telefone', motivo: 'o Jean adiou para a próxima', nivel: 'corrige' }] }, deps)
  ok('"jean" com pendências: a pendência fica gravada', !p.erro && JSON.stringify(p).includes('p-1'), JSON.stringify(p).slice(0, 300))
}

console.log('\n(10) o plano que só prova não espera o review')
{
  const fases = [{ nome: 'Código da API', instrucao: 'x' }, { nome: 'Publicar na homologação', instrucao: 'publicar com a receita', tipo: 'ambiente' }]
  const prova = [{ tipo: 'enviar', origem: '/home/x/atividades/a/provas/kit-teste05', destino: '/srv/teste05/prova/kit.novo' }, { tipo: 'comando', comando: 'php prova/kit/escrever-api.php --rota=clientes' }, { tipo: 'comando', comando: 'rm -rf prova/kit' }]
  ok('plano de prova (script de provas/, rodar, apagar): não publica código', !R.planoPublicaCodigo(prova))
  ok('...e passa pela trava do review antes de publicar', R.recusaDePublicacaoAntesDoReview({ fases }, prova) === null)
  ok('plano com build: publica, e a trava segue', R.planoPublicaCodigo([{ tipo: 'build', repositorio: 'Web' }]) && !!R.recusaDePublicacaoAntesDoReview({ fases }, [{ tipo: 'build', repositorio: 'Web' }]))
  ok('checkout no clone e mv de pasta publicam', R.planoPublicaCodigo([{ tipo: 'comando', comando: 'git checkout -B x origin/x' }]) && R.planoPublicaCodigo([{ tipo: 'comando', comando: 'mv v1 v1.pub07' }]))
  ok('sem os passos (o push): a trava de sempre', !!R.recusaDePublicacaoAntesDoReview({ fases }))
  const at = atividade('revisao-com-prova', { fases: [faseOk(1), { numero: 2, nome: 'Prova no teste05', instrucao: 'rodar o POST', teste: 'x', depende: [], tentativa: 1, estado: 'em-curso', tipo: 'ambiente' }, { numero: 3, nome: 'Publicar na homologação', instrucao: 'publicar com a receita', teste: 'x', depende: [], tentativa: 1, estado: 'pendente', tipo: 'ambiente' }] })
  const e = at.svc.entregarParaRevisao()
  ok('fase de AMBIENTE em curso não prende a entrega à revisão', e.ok && at.ler().estado === 'revisao', e.mensagem)
}

console.log('\n(11) o kit de prova do legado')
{
  const pasta = projetoComFicha({ teste05: { ...teste05, kitDeProva: { pasta: 'kit-prova-teste05', descricao: 'api/v1 assinada' } } })
  const kit = join(pasta, 'docs', '.IA', 'environment', 'kit-prova-teste05')
  mkdirSync(kit)
  writeFileSync(join(kit, 'escrever-api.php'), '<?php // escrita assinada\n')
  writeFileSync(join(kit, 'LEIA.md'), '# Kit\nUse escrever-api.php para POST e PUT.\n')
  ok('a ficha aceita kitDeProva', AMB.lerAmbientes(pasta).teste05.kitDeProva?.pasta === 'kit-prova-teste05')
  const ruim = projetoComFicha({ teste05: { ...teste05, kitDeProva: { pasta: '../fora' } } })
  let recusou = false
  try { AMB.lerAmbientes(ruim) } catch { recusou = true }
  ok('kitDeProva com ".." é recusado', recusou)
  const at = atividade('kit', {})
  const copiados = A.copiarKitsDeProva(pasta, at.raiz)
  ok('o kit vai para provas/kit-<ambiente>/ da atividade, com o LEIA.md', copiados[0]?.pasta === 'provas/kit-teste05' && existsSync(join(at.raiz, 'provas', 'kit-teste05', 'escrever-api.php')) && copiados[0].leia.includes('POST e PUT'), JSON.stringify(copiados))
  ok('a regra "grava no legado": POST na api/v1 e "gravar no Ctrl-e" casam; Ctrle7Api não', S.RE_GRAVA_NO_LEGADO.test('Faça o POST /clientes na api/v1 com o corpo novo') && S.RE_GRAVA_NO_LEGADO.test('gravar o cliente no Ctrl-e') && !S.RE_GRAVA_NO_LEGADO.test('PUT /clientes no Ctrle7Api'))
  ok('o arquivo:linha do método do legado é reconhecido', S.RE_ARQUIVO_LINHA_DO_LEGADO.test('valida em includes/classes/ctrle7.class.php:812') && !S.RE_ARQUIVO_LINHA_DO_LEGADO.test('valida no legado'))
  // acrescentar_fase numa atividade de um projeto com kit: a fase que grava no legado sem o método citado é recusada.
  const home = mkdtempSync(join(dir, 'home-kit-'))
  const raiz = join(home, 'atividades', 'lab-2026-11-14-legado')
  mkdirSync(raiz, { recursive: true })
  writeFileSync(join(raiz, 'atividade.json'), JSON.stringify({ slug: 'lab-2026-11-14-legado', apelido: 'lab', titulo: 'legado', objetivo: 'x', estado: 'executando', pasta: raiz, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases: [faseOk(1)] }))
  const svc = new S.AtividadeService({ home, projeto: { apelido: 'lab', pasta }, aoMudar: () => {} })
  const sem = svc.acrescentarFases([{ nome: 'Gravar o cliente', instrucao: 'Faça o POST /clientes na api/v1 com a data de nascimento.', teste: 'x', origem: 'techlead' }], 'x')
  ok('fase que grava no legado sem o método citado: recusada, dizendo o que citar', !sem.ok && sem.mensagem.includes('arquivo.php:linha'), sem.mensagem)
  const com = svc.acrescentarFases([{ nome: 'Gravar o cliente', instrucao: 'Faça o POST /clientes na api/v1; a data segue a validação de ctrle7.class.php:812 (DD-MM-AAAA).', teste: 'x', origem: 'techlead' }], 'x')
  ok('...com o arquivo:linha: aceita', com.ok, com.mensagem)
}

console.log('\n(12) medição e republicação pela plataforma')
{
  const fases = [{ numero: 1, nome: 'api', estado: 'ok', repositorio: 'Api', arquivosTocados: ['Api/app/X.php'], concluidaEmIso: '2026-11-14T10:00:00Z' }]
  ok('suíte da plataforma depois da última fase: cobre', F.suiteDaPlataformaCobre({ fases, suitesMedidas: [{ repositorio: 'Api', em: '2026-11-14T10:20:00Z', comando: 'x', codigo: 1, ms: 1, resumo: '' }] }))
  ok('suíte medida ANTES da última fase: não cobre', !F.suiteDaPlataformaCobre({ fases, suitesMedidas: [{ repositorio: 'Api', em: '2026-11-14T09:00:00Z', comando: 'x', codigo: 0, ms: 1, resumo: '' }] }))
  const pendente = F.suiteDoReviewPendente({ fases, suiteDoReview: { estado: 'nao-rodada', texto: 'docker recusado', em: '2026-11-14T10:05:00Z' }, pendencias: [], suitesMedidas: [{ repositorio: 'Api', em: '2026-11-14T10:20:00Z', comando: 'x', codigo: 0, ms: 1, resumo: '' }] }, 'pendente-ou-ok')
  ok('review sem suíte, mas a plataforma mediu: nada de fase de medição', pendente === null, pendente)
  const sem = F.suiteDoReviewPendente({ fases, suiteDoReview: { estado: 'nao-rodada', texto: 'docker recusado', em: '2026-11-14T10:05:00Z' }, pendencias: [] }, 'pendente-ou-ok')
  ok('...sem medida da plataforma: a trava de antes', !!sem && sem.includes('FASE DE MEDIÇÃO'))
  const plano = [{ tipo: 'build', repositorio: 'Web' }, { tipo: 'comando', comando: 'mv 6.6.0 6.6.0.pub07' }, { tipo: 'comando', comando: 'mv 6.6.0.novo 6.6.0' }, { tipo: 'comando', comando: 'rm -rf 6.6.0.pub06' }]
  const novo = R.planoParaRepublicar(plano)
  ok('republicar: o backup ganha a letra seguinte e o rm de backup antigo sai', novo.length === 3 && novo[1].comando === 'mv 6.6.0 6.6.0.pub07b' && novo[2].comando === 'mv 6.6.0.novo 6.6.0', JSON.stringify(novo))
  ok('...e de novo: pub07b vira pub07c', R.planoParaRepublicar(novo)[1].comando === 'mv 6.6.0 6.6.0.pub07c')
  // 18/11 (REIN, task 22462): o plano depois do merge nomeia o backup pelo commit; refeito, o mesmo nome jogaria a pasta dentro dele.
  const comCommit = [{ tipo: 'comando', comando: 'mv /x/api/app /x/api/app.pub-7c5ecb8' }, { tipo: 'comando', comando: 'mv /x/api/app.novo /x/api/app' }, { tipo: 'comando', comando: 'rm -rf /x/api/app.pub-fcbb336' }]
  const refeito = R.planoParaRepublicar(comCommit)
  ok('republicar com backup pelo commit: ganha -b e o rm de backup antigo sai', refeito.length === 2 && refeito[0].comando === 'mv /x/api/app /x/api/app.pub-7c5ecb8-b' && refeito[1].comando === 'mv /x/api/app.novo /x/api/app', JSON.stringify(refeito))
  ok('...e de novo: -b vira -c', R.planoParaRepublicar(refeito)[0].comando === 'mv /x/api/app /x/api/app.pub-7c5ecb8-c')
  ok('...e o rm de um nome feito à mão (.pub-backup) não é da receita: fica', R.planoParaRepublicar([{ tipo: 'comando', comando: 'rm -rf /x/api/app.pub-backup' }]).length === 1)
  const pasta = mkdtempSync(join(dir, 'plano-'))
  A.guardarPlanoAprovado(pasta, 'homologacao', { passos: plano, conferir: [{ tipo: 'url', url: 'https://x' }], porque: 'publicar', em: '2026-11-14T10:00:00Z' })
  ok('o plano que rodou fica guardado por ambiente', A.lerPlanoAprovado(pasta, 'homologacao')?.passos.length === 4 && A.lerPlanoAprovado(pasta, 'teste05') === null)
}

console.log('\n(13) os casos do plano chegam à fase')
{
  const casos = T.casosPedidosNoPlano('Casos: (a) CPF válido grava; (b) CPF inválido recusa (c) CNPJ válido grava, (d) CNPJ inválido recusa (e) vazio recusa (f) com máscara grava (g) repetido avisa. Passou: 7 casos')
  ok('lista "(a) … (g)" vira 7 casos (antes, 3)', casos.length === 7 && casos[0].startsWith('CPF válido') && casos[6].startsWith('repetido'), JSON.stringify(casos))
  ok('lista com ";" segue igual', T.casosPedidosNoPlano('Casos: grava o CPF; recusa o inválido; avisa o repetido').length === 3)
  const diff = ['+++ b/tests/ClienteTest.php', "+    public function test_cpf_valido_grava(): void", "+    it('recusa o cpf inválido', function () {"].join('\n')
  const dec = (situacao, outros) => ({ situacao, arquivo: 'tests/ClienteTest.php', caso: 'test_cpf_valido_grava', outros })
  ok('caso decidido que está no arquivo dele no diff: nada falta', T.casosDecididosForaDoDiff(dec('novo', [{ arquivo: 'tests/ClienteTest.php', caso: 'recusa o cpf inválido' }]), diff).length === 0)
  ok('caso decidido que não está no arquivo dele: é cobrado', T.casosDecididosForaDoDiff(dec('estendido', [{ arquivo: 'tests/ClienteTest.php', caso: 'avisa o repetido' }]), diff).join() === 'avisa o repetido')
  ok('o arquivo do caso fora do diff: nada é cobrado (não há como julgar)', T.casosDecididosForaDoDiff(dec('novo', [{ arquivo: 'tests/OutroTest.php', caso: 'avisa o repetido' }]), diff).length === 0)
  ok('ja-coberto e sem diff: nada é cobrado', !T.casosDecididosForaDoDiff({ situacao: 'ja-coberto', arquivo: 'tests/ClienteTest.php', caso: 'x' }, diff).length && !T.casosDecididosForaDoDiff(dec('novo', []), null).length)
}

console.log('\n(14) o achado num arquivo da fase se corrige na fase')
{
  const achados = [
    { nivel: 'corrige', oQue: 'o nome do método não segue o padrão', onde: 'app/Services/Cliente.php:40' },
    { nivel: 'corrige', oQue: 'arquivo de outra fase', onde: 'app/Outro.php:3' },
    { nivel: 'nit', oQue: 'vírgula', onde: 'app/Services/Cliente.php:2' }
  ]
  const naFase = T.achadosNosArquivosDaFase(achados, ['Ctrle7Api/app/Services/Cliente.php'])
  ok('só o [corrige] num arquivo que a fase tocou (pelo caminho no repositório)', naFase.length === 1 && naFase[0].oQue.startsWith('o nome do método'), JSON.stringify(naFase))
  const at = atividade('ajuste', { fases: [{ numero: 1, nome: 'serviço', instrucao: 'x', teste: 'x', depende: [], tentativa: 2, estado: 'pendente' }] })
  at.svc.devolverTentativaDoAjuste(1)
  const f = at.ler().fases[0]
  ok('o ajuste devolve a tentativa e conta o ajuste', f.tentativa === 1 && f.ajustesNaFase === 1, JSON.stringify(f))
}

console.log('\n(15) a régua do review no plano')
{
  const repo = mkdtempSync(join(dir, 'repo-'))
  mkdirSync(join(repo, 'skills', 'code-review-repo'), { recursive: true })
  writeFileSync(join(repo, 'skills', 'code-review-repo', 'SKILL.md'), ['# Code review', '', '## Checklist do projeto', '', '1. Rota nova entra no grupo fechado — `grep` → seguranca.md', '2. Tipo mudado atualiza as fixtures → testes.md', '', '## O que ler antes', '', '1. não entra'].join('\n'))
  const itens = A.checklistDoReviewCondensado(repo)
  ok('o checklist vem condensado na primeira frase de cada item, só da seção "Checklist do projeto"', itens.length === 2 && itens[0] === '1. Rota nova entra no grupo fechado' && itens[1] === '2. Tipo mudado atualiza as fixtures', JSON.stringify(itens))
  ok('repositório sem a skill: nada', A.checklistDoReviewCondensado(mkdtempSync(join(dir, 'vazio-'))).length === 0)
}

console.log(`\n${total - falhas}/${total} passaram`)
process.exit(falhas ? 1 : 0)
