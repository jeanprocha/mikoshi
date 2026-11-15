#!/usr/bin/env node
/**
 * TESTE SECO da massa de teste (rodada 2 de teste da REIN, 15/11: seis rodadas da QA, ninguém criou a OS que faltava).
 *
 *   node scripts/testar-massa-da-qa.mjs
 *
 *  (1) entregar_para_qa depois de reprovação por massa: sem `massa` nem `massa_impossivel` recusa; com `massa` aceita e a lista chega à
 *      abertura da QA (blocoDosDadosCriados); com `massa_impossivel` aceita e a QA é mandada a nao-testavel-aqui; reprovação sem causa
 *      massa e primeira entrega: tudo como antes;
 *  (2) a QA que dá nao-provado por falta de massa sem criar nada é recusada UMA vez e aceita na segunda; criar (dados_criados ou uma
 *      chamada de escrita) ou a declaração do techlead dispensa a recusa.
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
const dir = mkdtempSync(join(DIST_TESTE, 'massa-qa-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const S = await empacotar('src/main/atividades.ts', 'atividades.mjs')
const T = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'techlead.mjs')
const QA = await empacotar('src/main/agentes/ferramentas-qa.ts', 'qa.mjs')
const E = await empacotar('src/main/agentes/estado.ts', 'estado.mjs')

function atividade(nome, extra) {
  const home = mkdtempSync(join(dir, 'home-'))
  const slug = `lab-2026-11-15-${nome}`
  const raiz = join(home, 'atividades', slug)
  mkdirSync(raiz, { recursive: true })
  const caminho = join(raiz, 'atividade.json')
  writeFileSync(caminho, JSON.stringify({ slug, apelido: 'lab', titulo: nome, objetivo: nome, estado: 'executando', pasta: raiz, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases: [], ...extra }))
  const svc = new S.AtividadeService({ home, projeto: { apelido: 'lab', pasta: join(home, 'projetos', 'lab') }, aoMudar: () => {} })
  return { svc, raiz, slug, ler: () => JSON.parse(readFileSync(caminho, 'utf8')) }
}
const faseOk = (numero, extra = {}) => ({ numero, nome: `fase ${numero}`, instrucao: 'x', teste: 'x', depende: [], tentativa: 1, estado: 'ok', ...extra })
const criterios = [{ id: 'C1', texto: 'a lista aparece' }, { id: 'C2', texto: 'o total confere' }]
const ctxDe = (at) => ({ atividades: at.svc, emitir: () => {}, papelAtual: () => ({ papel: 'techlead' }), entradasDoIndice: () => [], ambientesDosRepositorios: () => ({}) })

/** A atividade que a QA reprovou na rodada 1 e o techlead classificou: C1 massa, C2 como `causa2`. */
function reprovada(nome, causa2 = 'massa') {
  const at = atividade(nome, { estado: 'qa', qa: { exigida: true, rodada: 0 }, criterios, fases: [faseOk(1, { atende: ['C1', 'C2'] })] })
  at.svc.registrarVereditoQa({ veredito: 'reprovado', criterios: [{ id: 'C1', resultado: 'falhou', como: 'GET /os', oQueVi: 'lista vazia', esperava: 'a OS' }, { id: 'C2', resultado: 'falhou', como: 'GET /os', oQueVi: 'lista vazia', esperava: 'a OS' }] })
  const c = at.svc.classificarReprovacao([
    { id: 'C1', causa: 'massa', evidencia: 'SELECT no ambiente: a OS do cliente 31625 não existe (a rodada 1 não achou)' },
    { id: 'C2', causa: causa2, evidencia: causa2 === 'massa' ? 'SELECT no ambiente: a OS do cliente 31626 também não existe' : 'a QA clicou no botão errado, a prova tela-1 mostra' }
  ])
  if (!c.ok) throw new Error('classificação: ' + c.mensagem)
  return at
}

console.log('\n(1) entregar_para_qa depois de reprovação por massa')
{
  const at = reprovada('sem-massa')
  const r = await T.entregarParaQa(ctxDe(at), {}, {})
  ok('sem `massa` nem `massa_impossivel`: recusada, dizendo para criar pelo ambiente da atividade (chamar_api) e declarar em `massa`', !r.ok && /a QA voltaria sem a massa de C1, C2/.test(r.texto) && /chamar_api/.test(r.texto) && /"massa"/.test(r.texto) && at.ler().estado === 'executando', r.texto)

  const parcial = await T.entregarParaQa(ctxDe(at), { massa: [{ criterios: ['C1'], o_que: 'OS', id: 36, onde: 'ambiente da atividade' }] }, {})
  ok('`massa` que cobre só o C1: recusada, e o C2 aparece como o que falta', !parcial.ok && /C2/.test(parcial.texto) && !/C1/.test(parcial.texto) && at.ler().estado === 'executando', parcial.texto)

  const curto = await T.entregarParaQa(ctxDe(at), { massa_impossivel: { criterios: ['C1', 'C2'], motivo: 'não dá' } }, {})
  ok('`massa_impossivel` com motivo curto demais: recusada', !curto.ok && /30 caracteres/.test(curto.texto), curto.texto)

  const boa = await T.entregarParaQa(ctxDe(at), { massa: [{ criterios: ['C1', 'C2'], o_que: 'OS', id: 36, onde: 'ambiente da atividade' }] }, {})
  ok('com `massa` cobrindo os dois: aceita e a bola vai à QA', boa.ok && at.ler().estado === 'qa', boa.texto)
  const bloco = E.blocoDosDadosCriados(at.raiz)
  ok('a lista chega à abertura da QA (blocoDosDadosCriados): a OS 36, os critérios e a regra de não mexer na massa de outro critério', /OS 36 \(ambiente da atividade; critérios C1, C2\)/.test(bloco) && /restaure-a/.test(bloco), bloco)

  const imp = reprovada('impossivel')
  const ri = await T.entregarParaQa(ctxDe(imp), { massa_impossivel: { criterios: ['C1', 'C2'], motivo: 'o POST /api/v1/os devolve 422 sem o cliente e o GET /clientes ignora a busca: não há OS achável' } }, {})
  ok('com `massa_impossivel` cobrindo os dois: aceita, pelo caminho que já existe', ri.ok && imp.ler().estado === 'qa', ri.texto)
  const blocoI = E.blocoDosDadosCriados(imp.raiz)
  ok('e a abertura da QA manda marcá-los nao-testavel-aqui com o motivo (segue para pendência ou para o Jean)', /impossível criar a massa de C1, C2/.test(blocoI) && /nao-testavel-aqui/.test(blocoI) && /422/.test(blocoI), blocoI)

  const so1 = reprovada('so-um', 'prova')
  const r1 = await T.entregarParaQa(ctxDe(so1), {}, {})
  ok('só um critério é massa (o outro, prova): a recusa nomeia só o C1', !r1.ok && /massa de C1 \(/.test(r1.texto) && !/C2/.test(r1.texto), r1.texto)

  const semMassa = atividade('sem-causa-massa', { estado: 'qa', qa: { exigida: true, rodada: 0 }, criterios, fases: [faseOk(1, { atende: ['C1', 'C2'] })] })
  semMassa.svc.registrarVereditoQa({ veredito: 'reprovado', criterios: [{ id: 'C1', resultado: 'falhou', como: 'x', oQueVi: 'erro 503', esperava: 'a lista' }, { id: 'C2', resultado: 'passou', prova: 'provas/qa/2/' }] })
  semMassa.svc.classificarReprovacao([{ id: 'C1', causa: 'prova', evidencia: 'a QA clicou no botão errado, a prova tela-1 mostra o modal certo' }])
  const rs = await T.entregarParaQa(ctxDe(semMassa), {}, {})
  ok('reprovação SEM causa massa: a entrega é como sempre (sem `massa`, aceita)', rs.ok && semMassa.ler().estado === 'qa', rs.texto)
  ok('...e nada de massa-do-techlead.json nem de bloco de massa', E.lerMassaDoTechlead(semMassa.raiz) === null && E.blocoDosDadosCriados(semMassa.raiz) === '')

  const virgem = atividade('virgem', { qa: { exigida: true, rodada: 0 }, fases: [faseOk(1)] })
  ok('primeira entrega (sem reprovação): aceita sem `massa`', (await T.entregarParaQa(ctxDe(virgem), {}, {})).ok)
}

console.log('\n(2) a QA que dá nao-provado por falta de massa sem criar nada')
{
  const pasta = mkdtempSync(join(dir, 'ativ-'))
  writeFileSync(join(pasta, 'spec.json'), JSON.stringify({ tipo: 'desenvolvimento', porte: 'medio', objetivo: 'provar a observação do cliente', dentro: ['x'], fora: [], criterios: [{ id: 'C1', texto: 'quando abre a OS, vê a observação', provaPor: 'tela' }, { id: 'C2', texto: 'a rota devolve', provaPor: 'api' }], contrato: { muda: false }, decidiSozinha: [], aprovadaEm: new Date().toISOString() }))
  const fases = [{ numero: 1, nome: 'f', estado: 'ok', sessionId: 's1', repositorio: 'Api', atende: ['C1', 'C2'] }]
  const ctx = { atividades: { obterAtiva: () => ({ estado: 'qa', pasta, qa: { rodada: 0, rodadaAbertaEm: new Date(Date.now() - 60_000).toISOString() }, fases }) }, coberturaDoAmbiente: () => ({ cobertos: ['Api'], multi: true, nomeDaPasta: 'proj' }) }
  const veredito = async (porque, extra = {}) => {
    try {
      return await QA.entregarVereditoQa(ctx, { veredito: 'reprovado', criterios: [{ id: 'C1', resultado: 'nao-provado', porque }, { id: 'C2', resultado: 'nao-provado', porque: 'o teto de tentativas da tela' }], ...extra })
    } catch (e) {
      return { ok: false, texto: '(seguiu além da guarda: ' + e.message + ')' }
    }
  }
  const MASSA = 'não achei a OS do cliente 31625 no preview; Massa: criar OS em /os/nova'
  QA.esquecerRecusasIguais()
  const r1 = await veredito(MASSA)
  ok('1ª vez: nao-provado por massa, sem criar nada: recusado, com a instrução de criar (tela ou chamar_api) e declarar em dados_criados', !r1.ok && /falta de massa/.test(r1.texto) && /chamar_api/.test(r1.texto) && /dados_criados/.test(r1.texto) && /Nada foi gravado/.test(r1.texto), r1.texto)
  const r2 = await veredito(MASSA)
  ok('2ª vez, o mesmo veredito: a guarda de massa não recusa mais', !/falta de massa/.test(r2.texto), r2.texto)

  QA.esquecerRecusasIguais()
  const r3 = await veredito(MASSA, { dados_criados: [{ o_que: 'OS', id: '36', onde: 'ambiente da atividade' }] })
  ok('com `dados_criados` (a QA criou): não recusa por massa', !/falta de massa/.test(r3.texto), r3.texto)

  QA.esquecerRecusasIguais()
  mkdirSync(join(pasta, 'provas', 'qa', '1'), { recursive: true })
  writeFileSync(join(pasta, 'provas', 'qa', '1', 'requisicao.json'), JSON.stringify({ metodo: 'POST', url: 'https://amb.exemplo/api/v1/os', corpo: '{}' }))
  ok('tentouCriarMassa: um POST em /os desde a abertura conta', QA.tentouCriarMassa(pasta, new Date(Date.now() - 60_000).toISOString()) === true)
  const r4 = await veredito(MASSA)
  ok('com uma chamada de escrita na rodada (tentou criar): não recusa por massa', !/falta de massa/.test(r4.texto), r4.texto)
  writeFileSync(join(pasta, 'provas', 'qa', '1', 'requisicao.json'), JSON.stringify({ metodo: 'POST', url: 'https://amb.exemplo/api/v1/sessao', corpo: '{"senha":"x"}' }))
  ok('tentouCriarMassa: o login (POST /sessao) não conta como criar', QA.tentouCriarMassa(pasta, new Date(Date.now() - 60_000).toISOString()) === false)

  QA.esquecerRecusasIguais()
  const r5 = await veredito('o teto de tentativas da tela acabou antes de eu provar')
  ok('nao-provado por outro motivo (teto de tentativas): a guarda de massa não age', !/falta de massa/.test(r5.texto), r5.texto)

  QA.esquecerRecusasIguais()
  E.gravarMassaDoTechlead(pasta, { rodada: 1, em: new Date().toISOString(), massa: [], impossivel: { criterios: ['C1'], motivo: 'o POST /os devolve 422 e nenhum cliente tem OS' } })
  const r6 = await veredito(MASSA)
  ok('o techlead declarou massa_impossivel para o C1: a QA não é recusada por massa', !/falta de massa/.test(r6.texto), r6.texto)

  QA.esquecerRecusasIguais()
  const ctxSemAmb = { atividades: ctx.atividades, coberturaDoAmbiente: () => null }
  let r7
  try {
    r7 = await QA.entregarVereditoQa(ctxSemAmb, { veredito: 'reprovado', criterios: [{ id: 'C1', resultado: 'nao-provado', porque: MASSA }, { id: 'C2', resultado: 'nao-provado', porque: 'teto' }] })
  } catch (e) {
    r7 = { ok: false, texto: String(e.message) }
  }
  ok('sem ambiente da atividade cobrindo o critério (legado): a guarda não age', !/falta de massa/.test(r7.texto), r7.texto)
}

console.log(`\n${total - falhas}/${total} passaram`)
process.exit(falhas ? 1 : 0)
