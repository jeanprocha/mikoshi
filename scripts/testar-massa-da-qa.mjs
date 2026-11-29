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
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

  // 28/11/2026: a recusa fala da cópia do banco só quando o projeto a declara, e não cita mais o nome de um sistema de projeto.
  const projeto = mkdtempSync(join(dir, 'proj-'))
  mkdirSync(join(projeto, 'docs', '.IA', 'environment'), { recursive: true })
  const gravaPreview = (obj) => writeFileSync(join(projeto, 'docs', '.IA', 'environment', 'preview.json'), JSON.stringify(obj), 'utf8')
  // Pasta de atividade nova: a anterior já tem a massa_impossivel do techlead gravada, que dispensaria a guarda.
  const pasta2 = mkdtempSync(join(dir, 'ativ-'))
  writeFileSync(join(pasta2, 'spec.json'), readFileSync(join(pasta, 'spec.json'), 'utf8'))
  const ctx2 = { ...ctx, atividades: { obterAtiva: () => ({ estado: 'qa', pasta: pasta2, qa: { rodada: 0, rodadaAbertaEm: new Date(Date.now() - 60_000).toISOString() }, fases }) } }
  const comProjeto = { ...ctx2, pastaDoProjeto: projeto }
  const recusaDe = async (c) => {
    QA.esquecerRecusasIguais()
    try {
      return await QA.entregarVereditoQa(c, { veredito: 'reprovado', criterios: [{ id: 'C1', resultado: 'nao-provado', porque: MASSA }, { id: 'C2', resultado: 'nao-provado', porque: 'teto' }] })
    } catch (e) {
      return { ok: false, texto: String(e.message) }
    }
  }
  gravaPreview({ comando: 'x', copiaDoBanco: { envParaRefazer: { LAB_COPIA_PRAZO_MIN: '0' } } })
  const comCopia = await recusaDe(comProjeto)
  ok('com `copiaDoBanco` no projeto: a recusa diz que o gravado no sistema de origem só aparece na leitura depois de subir_preview com copia_nova: true', /falta de massa/.test(comCopia.texto) && /sistema de origem/.test(comCopia.texto) && /subir_preview com copia_nova: true/.test(comCopia.texto) && /leia de novo/.test(comCopia.texto), comCopia.texto)
  ok('o texto não cita o nome de sistema de projeto (Ctrl-e, teste05)', !/Ctrl-e|teste05/.test(comCopia.texto), comCopia.texto)
  {
    let depoisDaMassa
    try {
      depoisDaMassa = await QA.entregarVereditoQa(comProjeto, { veredito: 'reprovado', criterios: [{ id: 'C1', resultado: 'nao-provado', porque: MASSA }, { id: 'C2', resultado: 'nao-provado', porque: 'teto' }] })
    } catch (e) {
      depoisDaMassa = { ok: false, texto: String(e.message) }
    }
    ok('a recusa de massa já levou o aviso da cópia: o mesmo veredito repetido não ganha a recusa da cópia por cima (uma recusa só)', !/falta de massa/.test(depoisDaMassa.texto ?? '') && !/confira a cópia do banco/.test(depoisDaMassa.texto ?? ''), depoisDaMassa.texto)
  }
  gravaPreview({ comando: 'x' })
  const semCopia = await recusaDe(comProjeto)
  ok('projeto sem `copiaDoBanco`: a recusa fica como era, sem falar de cópia nova', /falta de massa/.test(semCopia.texto) && !/copia_nova/.test(semCopia.texto) && !/Ctrl-e|teste05/.test(semCopia.texto), semCopia.texto)
  const semPasta = await recusaDe(ctx2)
  {
    // 28/11 (rodada de teste 16): "falhou" por não ver na leitura o que acabou de gravar. Com a cópia declarada, uma recusa por rodada com o caminho; repetido, passa.
    const falhou = { veredito: 'reprovado', criterios: [{ id: 'C1', resultado: 'falhou', como: 'recarreguei a tela', oQueVi: 'o campo vazio', esperava: 'o texto gravado' }, { id: 'C2', resultado: 'nao-testavel-aqui', porque: 'a interface não mostra este dado' }] }
    const entregar = async (c) => {
      try {
        return await QA.entregarVereditoQa(c, falhou)
      } catch (e) {
        return { ok: false, texto: String(e.message) }
      }
    }
    gravaPreview({ comando: 'x', copiaDoBanco: { envParaRefazer: { LAB_COPIA_PRAZO_MIN: '0' } } })
    QA.esquecerRecusasIguais()
    const primeira = await entregar(comProjeto)
    ok('projeto com cópia declarada: o "falhou" de tela ou API é recusado uma vez, com o caminho da cópia nova', !primeira.ok && /C1: antes de reprovar, confira a cópia do banco/.test(primeira.texto) && /subir_preview com copia_nova: true/.test(primeira.texto) && /na segunda vez ele é aceito/.test(primeira.texto), primeira.texto)
    const segunda = await entregar(comProjeto)
    ok('...e o mesmo veredito repetido não é mais barrado por essa guarda', !/confira a cópia do banco/.test(segunda.texto ?? ''), segunda.texto)
    ok('a recusa diz o fato da rodada (a cópia ainda não foi refeita) e a ordem: gravar de novo se já devolveu o original, refazer, ler, devolver', /ainda NÃO refez a cópia/.test(primeira.texto) && /grave \(de novo, se você já devolveu o dado original\)/.test(primeira.texto) && /só depois devolva o original/.test(primeira.texto), primeira.texto)
    {
      // 29/11 (rodada de teste 18): a rodada 1 inteira se perdeu com "nao-provado" por não ver o gravado, que passava direto pela guarda.
      const soSemProva = { veredito: 'reprovado', criterios: [{ id: 'C1', resultado: 'nao-provado', porque: 'gravei pela tela e o card não mostra o texto novo depois de recarregar' }, { id: 'C2', resultado: 'nao-testavel-aqui', porque: 'a interface não mostra este dado' }] }
      const entregarSemProva = async () => {
        try {
          return await QA.entregarVereditoQa(comProjeto, soSemProva)
        } catch (e) {
          return { ok: false, texto: String(e.message) }
        }
      }
      QA.esquecerRecusasIguais()
      const np1 = await entregarSemProva()
      ok('o "nao-provado" de tela ou API também é recusado uma vez, com o caminho da cópia', !np1.ok && /C1: antes de reprovar, confira a cópia do banco/.test(np1.texto) && /ainda NÃO refez a cópia/.test(np1.texto), np1.texto)
      const np2 = await entregarSemProva()
      ok('...e repetido não é mais barrado por essa guarda', !/confira a cópia do banco/.test(np2.texto ?? ''), np2.texto)
      // A cópia já refeita NESTA rodada: a recusa diz a hora e o que pode ter dado errado (gravou depois, ou devolveu antes), em vez de mandar refazer às cegas.
      writeFileSync(join(pasta2, 'preview-ativo.json'), JSON.stringify({ url: 'http://127.0.0.1:1/preview/x/', entrada: 'http://127.0.0.1:1/preview/x/', login: 'preview', subidoEm: new Date().toISOString(), estado: 'de-pe', copiaRefeitaEm: new Date().toISOString() }))
      QA.esquecerRecusasIguais()
      const jaRefeita = await entregar(comProjeto)
      ok('com a cópia refeita nesta rodada: a recusa diz a hora dela e os dois enganos (gravou depois, devolveu antes), sem o "ainda NÃO refez"', !jaRefeita.ok && /Você a refez às \d\d:\d\d nesta rodada/.test(jaRefeita.texto) && /devolveu o dado original antes dela/.test(jaRefeita.texto) && !/ainda NÃO refez/.test(jaRefeita.texto) && /na segunda vez ele é aceito/.test(jaRefeita.texto), jaRefeita.texto)
      // Cópia refeita ANTES da abertura da rodada (o techlead, entre as rodadas): não conta como desta rodada.
      writeFileSync(join(pasta2, 'preview-ativo.json'), JSON.stringify({ url: 'http://127.0.0.1:1/preview/x/', entrada: 'http://127.0.0.1:1/preview/x/', login: 'preview', subidoEm: new Date().toISOString(), estado: 'de-pe', copiaRefeitaEm: new Date(Date.now() - 3_600_000).toISOString() }))
      QA.esquecerRecusasIguais()
      const deAntes = await entregar(comProjeto)
      ok('cópia refeita antes de a rodada abrir (entre as rodadas) não conta: a recusa diz que nesta rodada ela não foi refeita', !deAntes.ok && /ainda NÃO refez a cópia/.test(deAntes.texto), deAntes.texto)
      rmSync(join(pasta2, 'preview-ativo.json'), { force: true })
    }
    gravaPreview({ comando: 'x' })
    QA.esquecerRecusasIguais()
    const semCampo = await entregar(comProjeto)
    ok('projeto sem a cópia declarada: o "falhou" não ganha essa recusa', !/confira a cópia do banco/.test(semCampo.texto ?? ''), semCampo.texto)
  }
  ok('contexto sem pasta do projeto (ponte de teste): a recusa fica como era', /falta de massa/.test(semPasta.texto) && !/copia_nova/.test(semPasta.texto), semPasta.texto)
}

console.log('\n(3) rodada 4 da REIN (15/11), item 4: a exigência da massa vale também com só nao-provado por falta de massa')
{
  /** A QA deu só `nao-provado` (nenhum `falhou`): o qa.json fica na pasta, e não há reprovação a classificar. */
  const soNaoProvado = (nome, porqueC1, porqueC2 = 'o teto de tentativas da tela') => {
    const at = atividade(nome, { estado: 'qa', qa: { exigida: true, rodada: 0 }, criterios, fases: [faseOk(1, { atende: ['C1', 'C2'] })] })
    const criteriosDoVeredito = [{ id: 'C1', resultado: 'nao-provado', porque: porqueC1 }, { id: 'C2', resultado: 'nao-provado', porque: porqueC2 }]
    at.svc.registrarVereditoQa({ veredito: 'reprovado', criterios: criteriosDoVeredito })
    writeFileSync(join(at.raiz, 'qa.json'), JSON.stringify({ rodada: at.ler().qa.rodada, em: new Date().toISOString(), veredito: 'reprovado', criterios: criteriosDoVeredito, notas: [] }))
    return at
  }
  const MASSA = 'não achei a OS do cliente 31625 no preview; Massa: criar OS em /os/nova'
  const a = soNaoProvado('so-nao-provado', MASSA)
  ok('premissa: a plataforma não deixa classificar um veredito sem `falhou` (por isso a exigência nunca disparava)', a.svc.classificarReprovacao([{ id: 'C1', causa: 'massa', evidencia: 'SELECT no ambiente: a OS não existe' }]).ok === false)
  const r = await T.entregarParaQa(ctxDe(a), {}, {})
  ok('veredito só com nao-provado por massa: a entrega sem `massa` é recusada, nomeando só o C1', !r.ok && /a QA voltaria sem a massa de C1\b/.test(r.texto) && !/C2/.test(r.texto), r.texto)
  const boa = await T.entregarParaQa(ctxDe(a), { massa: [{ criterios: ['C1'], o_que: 'OS', id: 36, onde: 'ambiente da atividade' }] }, {})
  ok('com `massa` cobrindo o C1: a regra deixa passar (a recusa que sobra, se houver, é de outra guarda)', !/voltaria sem a massa/.test(boa.texto), boa.texto)
  const outro = soNaoProvado('so-nao-provado-teto', 'o teto de tentativas da tela acabou antes de eu provar')
  const ro = await T.entregarParaQa(ctxDe(outro), {}, {})
  ok('nao-provado por outro motivo (teto de tentativas): sem exigência de massa', !/voltaria sem a massa/.test(ro.texto), ro.texto)
  const antigo = soNaoProvado('so-nao-provado-antigo', MASSA)
  writeFileSync(join(antigo.raiz, 'qa.json'), JSON.stringify({ rodada: antigo.ler().qa.rodada - 1, em: new Date().toISOString(), veredito: 'reprovado', criterios: [{ id: 'C1', resultado: 'nao-provado', porque: MASSA }], notas: [] }))
  ok('o qa.json de uma rodada ANTIGA não exige massa (só o último veredito)', !/voltaria sem a massa/.test((await T.entregarParaQa(ctxDe(antigo), {}, {})).texto))
}

console.log('\n(4) rodada 4 da REIN (15/11), item 5: massa_impossivel não vale quando o critério é criar aquele dado, e a QA não dá "a tela não salva" como não testável')
{
  const crit = [{ id: 'C1', texto: 'a lista aparece' }, { id: 'C6', texto: 'quando o atendente cria um cliente no Novo cliente já com observação, o cliente nasce com ela' }]
  const cenario = (nome) => {
    const x = atividade(nome, { estado: 'qa', qa: { exigida: true, rodada: 0 }, criterios: crit, fases: [faseOk(1, { atende: ['C1', 'C6'] })] })
    x.svc.registrarVereditoQa({ veredito: 'reprovado', criterios: [{ id: 'C1', resultado: 'falhou', como: 'GET', oQueVi: 'v', esperava: 'e' }, { id: 'C6', resultado: 'falhou', como: 'GET', oQueVi: 'v', esperava: 'e' }] })
    const c = x.svc.classificarReprovacao([{ id: 'C1', causa: 'massa', evidencia: 'SELECT no ambiente: a OS do cliente não existe' }, { id: 'C6', causa: 'massa', evidencia: 'o Salvar do Novo cliente não disparou POST, a prova mostra' }])
    if (!c.ok) throw new Error('classificação: ' + c.mensagem)
    return x
  }
  const impossivel = (motivo, criterios2) => ({ massa_impossivel: { criterios: criterios2, motivo } })
  const x1 = cenario('imp-salvar')
  const r1 = await T.entregarParaQa(ctxDe(x1), impossivel('o Salvar do Novo cliente não disparou POST nem mostrou erro: não há evidência de defeito', ['C1', 'C6']), {})
  ok('motivo "o Salvar não disparou POST nem mostrou erro": recusado, dizendo que é defeito (falhou), não massa', !r1.ok && /não vale para C1, C6/.test(r1.texto) && /defeito provável/.test(r1.texto) && x1.ler().estado === 'executando', r1.texto)
  const x2 = cenario('imp-criterio-cria')
  const r2 = await T.entregarParaQa(ctxDe(x2), impossivel('o ambiente não deixou preparar o cliente e eu não consegui seguir adiante com isso', ['C1', 'C6']), {})
  ok('critério que é criar o dado pela tela (C6): recusado mesmo com motivo neutro, nomeando só o C6', !r2.ok && /não vale para C6:/.test(r2.texto) && /criar ou editar esse dado/.test(r2.texto), r2.texto)
  const x3 = cenario('imp-legitimo')
  const r3 = await T.entregarParaQa(ctxDe(x3), { massa: [{ criterios: ['C6'], o_que: 'cliente', id: 7, onde: 'ambiente' }], ...impossivel('a OS do sistema de nota fiscal do cliente 31625 vive em outro banco que o ambiente da atividade não copia: não há como criá-la aqui', ['C1']) }, {})
  ok('massa_impossivel legítimo (dado externo que o ambiente não deixa criar, critério que não cria dado): continua aceito', r3.ok && x3.ler().estado === 'qa', r3.texto)
  ok('massaImpossivelIndevida é pura: sem massa_impossivel devolve null', T.massaImpossivelIndevida({ criterios: crit }, undefined) === null)
  // O C9 da rodada 2: "salva outra coisa" não é criar o dado; a observação antiga acima de 500 só existe no legado (a Api recusa criá-la).
  const c9 = { criterios: [{ id: 'C9', texto: 'quando o cliente tem uma observação antiga acima de 500 caracteres e o atendente salva outra coisa no lápis sem mexer nela, o salvar funciona' }] }
  ok('critério que só "salva" outra coisa (C9, massa externa acima de 500): massa_impossivel aceito', T.massaImpossivelIndevida(c9, { criterios: ['C9'], motivo: 'a observação acima de 500 caracteres só existe no legado: a Api recusa criá-la e o ambiente não tem outra porta' }) === null)

  // A QA: nao-testavel-aqui por "a tela não salva" num critério do ambiente da atividade
  const dosAmbiente = new Set(['C6'])
  const lista = [{ id: 'C6', resultado: 'nao-testavel-aqui', porque: 'o Salvar do Novo cliente não disparou POST nem mostrou erro' }, { id: 'C1', resultado: 'nao-testavel-aqui', porque: 'CAPTCHA no login do legado' }]
  ok('QA: nao-testavel-aqui por "o Salvar não disparou POST" num critério do ambiente: pego', QA.naoTestavelPorTelaQueNaoFaz(lista, dosAmbiente).map((c) => c.id).join() === 'C6')
  ok('QA: nao-testavel-aqui legítimo (CAPTCHA) e critério fora do ambiente da atividade: não pego', QA.naoTestavelPorTelaQueNaoFaz([lista[1]], new Set(['C1'])).length === 0 && QA.naoTestavelPorTelaQueNaoFaz([lista[0]], new Set(['C9'])).length === 0)
  ok('QA: o mesmo texto em falhou não é pego (só o "não testável" disfarça defeito)', QA.naoTestavelPorTelaQueNaoFaz([{ id: 'C6', resultado: 'falhou', porque: 'o Salvar não disparou POST' }], dosAmbiente).length === 0)
}

console.log('\n(5) 28/11 (atividade de 25/11, rodada 3 da QA): critério de código "nao-provado" tem saída dita antes de gravar, e os textos do veredito dizem a mesma regra')
{
  // O caso: C2 era de API e a triagem o passou para prova por código; a QA, na rodada seguinte, ainda o entregou "nao-provado".
  const pasta = mkdtempSync(join(dir, 'ativ-codigo-'))
  const criterios = [
    { id: 'C1', texto: 'a lista aparece', provaPor: 'api' },
    { id: 'C2', texto: 'a leitura mostra o que o legado gravou', provaPor: 'codigo' },
    { id: 'C3', texto: 'o total confere', provaPor: 'codigo' }
  ]
  writeFileSync(join(pasta, 'spec.json'), JSON.stringify({ tipo: 'desenvolvimento', porte: 'medio', objetivo: 'a leitura vê o legado', dentro: ['x'], fora: [], criterios, contrato: { muda: false }, decidiSozinha: [], aprovadaEm: new Date().toISOString() }))
  mkdirSync(join(pasta, 'provas', 'qa', '1'), { recursive: true })
  writeFileSync(join(pasta, 'provas', 'qa', '1', 'requisicao.json'), JSON.stringify({ metodo: 'GET', url: 'https://amb.exemplo/api/v1/os' }))
  const fases = [{ numero: 1, nome: 'f', estado: 'ok', sessionId: 's1', repositorio: 'Api', atende: ['C1', 'C2', 'C3'] }]
  let chamadas = []
  const svc = {
    obterAtiva: () => ({ estado: 'qa', pasta, slug: 'lab-codigo', qa: { rodada: 0, rodadaAbertaEm: new Date(Date.now() - 60_000).toISOString() }, fases }),
    registrarVereditoQa: (vd) => {
      chamadas.push(vd)
      return { ok: true, rodada: 1, mensagem: 'ok' }
    }
  }
  const ctx2 = { atividades: svc, emitir: () => {}, pastaDoProjeto: pasta, coberturaDoAmbiente: () => ({ cobertos: ['Api'], multi: true, nomeDaPasta: 'proj' }) }
  const entregar = (veredito, lista) => Promise.resolve().then(() => QA.entregarVereditoQa(ctx2, { veredito, criterios: lista })).catch((e) => ({ ok: false, texto: String(e.message) }))
  const c1 = { id: 'C1', resultado: 'passou', prova: 'provas/qa/1', como: 'GET' }
  const SEM_MASSA = 'não achei o cliente no preview. Massa a reusar na próxima rodada: cliente 31649'

  QA.esquecerRecusasIguais()
  const um = await entregar('reprovado', [c1, { id: 'C2', resultado: 'nao-provado', porque: SEM_MASSA }])
  ok(
    'critério de código "nao-provado": recusado ANTES da guarda da massa, com a saída (nao-testavel-aqui, o veredito sai dos de tela e API)',
    !um.ok && /C2 se prova pelo CÓDIGO/.test(um.texto) && /"nao-testavel-aqui"/.test(um.texto) && /"aprovado" se nenhum deles falhou/.test(um.texto) && !/falta de massa/.test(um.texto) && /Nada foi gravado/.test(um.texto),
    um.texto
  )
  ok('...e nada foi gravado nem chegou à troca de estado (era o beco: qa.json gravado e a rodada aberta)', chamadas.length === 0 && !existsSync(join(pasta, 'qa.json')))
  const dois = await entregar('reprovado', [c1, { id: 'C2', resultado: 'nao-provado', porque: 'x' }, { id: 'C3', resultado: 'nao-provado', porque: 'y' }])
  ok('com dois, a frase vai no plural e cita os dois', !dois.ok && /C2, C3 se provam pelo CÓDIGO/.test(dois.texto) && /não são seus de provar/.test(dois.texto), dois.texto)
  ok('a recusa não se esgota: repetir o mesmo veredito segue recusado (não é a guarda de "uma vez só")', !(await entregar('reprovado', [c1, { id: 'C2', resultado: 'nao-provado', porque: 'x' }])).ok)

  // A saída dita funciona: os de código como "nao-testavel-aqui" e o veredito pelos de tela e API.
  chamadas = []
  const saida = await entregar('aprovado', [c1, { id: 'C2', resultado: 'nao-testavel-aqui', porque: 'prova por código' }, { id: 'C3', resultado: 'nao-testavel-aqui', porque: 'prova por código' }])
  ok('a saída dita passa: aprovado, com os de código como "nao-testavel-aqui"', saida.ok && chamadas.length === 1 && chamadas[0].veredito === 'aprovado', saida.texto)
  ok('...e a troca de estado recebe só o critério de API (os de código não contam)', chamadas[0]?.criterios.map((c) => c.id).join() === 'C1')

  // "falhou" num critério de código continua valendo: defeito visto pela interface é correção a abrir.
  const pasta2 = mkdtempSync(join(dir, 'ativ-codigo-falhou-'))
  writeFileSync(join(pasta2, 'spec.json'), readFileSync(join(pasta, 'spec.json'), 'utf8'))
  mkdirSync(join(pasta2, 'provas', 'qa', '1'), { recursive: true })
  writeFileSync(join(pasta2, 'provas', 'qa', '1', 'requisicao.json'), JSON.stringify({ metodo: 'GET', url: 'https://amb.exemplo/api/v1/os' }))
  let chamadas2 = []
  const ctx3 = { ...ctx2, pastaDoProjeto: pasta2, atividades: { obterAtiva: () => ({ estado: 'qa', pasta: pasta2, slug: 'lab-codigo-2', qa: { rodada: 0, rodadaAbertaEm: new Date(Date.now() - 60_000).toISOString() }, fases }), registrarVereditoQa: (vd) => (chamadas2.push(vd), { ok: true, rodada: 1, mensagem: 'ok' }) } }
  const falhou = await Promise.resolve()
    .then(() => QA.entregarVereditoQa(ctx3, { veredito: 'reprovado', criterios: [c1, { id: 'C2', resultado: 'falhou', como: 'GET /os/1', oQueVi: 'o nome antigo', esperava: 'o nome novo' }, { id: 'C3', resultado: 'nao-testavel-aqui', porque: 'prova por código' }] }))
    .catch((e) => ({ ok: false, texto: String(e.message) }))
  ok('critério de código que FALHOU pela interface segue indo à plataforma, como antes', falhou.ok && chamadas2[0]?.criterios.some((c) => c.id === 'C2' && c.resultado === 'falhou'), falhou.texto)

  // As três combinações do veredito na troca de estado, e os textos dizendo a mesma regra.
  const crit2 = [{ id: 'C1', texto: 'a lista aparece' }, { id: 'C2', texto: 'o detalhe abre' }]
  const nova = (nome) => atividade(nome, { estado: 'qa', qa: { exigida: true, rodada: 0 }, criterios: crit2, fases: [faseOk(1, { atende: ['C1', 'C2'] })] })
  const passou = { id: 'C1', resultado: 'passou', prova: 'provas/qa/1', como: 'GET /os' }
  const a1 = nova('combo-aprovado')
  ok('nada falhou e nada ficou sem prova: aprovado vai ao fechamento (revisao)', a1.svc.registrarVereditoQa({ veredito: 'aprovado', criterios: [passou, { id: 'C2', resultado: 'passou', prova: 'provas/qa/2', como: 'GET /os/1' }] }).ok && a1.ler().estado === 'revisao')
  const a2 = nova('combo-reprovado-vazio')
  const rv = a2.svc.registrarVereditoQa({ veredito: 'reprovado', criterios: [passou, { id: 'C2', resultado: 'passou', prova: 'provas/qa/2', como: 'GET /os/1' }] })
  ok('...e "reprovado" assim é recusado com a regra inteira e a saída (aprovado; o de código como nao-testavel-aqui)', !rv.ok && /"falhou" ou "nao-provado"/.test(rv.mensagem) && /o veredito é "aprovado"/.test(rv.mensagem) && /"nao-testavel-aqui"/.test(rv.mensagem) && a2.ler().estado === 'qa', rv.mensagem)
  const b = nova('combo-falhou')
  const rb = b.svc.registrarVereditoQa({ veredito: 'reprovado', criterios: [passou, { id: 'C2', resultado: 'falhou', como: 'GET', oQueVi: 'lista vazia', esperava: 'a OS' }] })
  ok('algum falhou: reprovado volta ao techlead para classificar', rb.ok && rb.aClassificar?.join() === 'C2' && b.ler().agente === 'techlead')
  const c = nova('combo-nao-provado')
  const rc = c.svc.registrarVereditoQa({ veredito: 'reprovado', criterios: [passou, { id: 'C2', resultado: 'nao-provado', porque: 'o teto de tentativas da tela acabou' }] })
  ok('nenhum falhou e um de tela ficou sem prova: reprovado FECHA a rodada, sem fase de código, e a bola volta ao techlead', rc.ok && c.ler().estado === 'executando' && c.ler().agente === 'techlead' && c.ler().qa.rodadasSemDefeito === 1, rc.mensagem)
  const v = (veredito, lista) => E.validarQa({ rodada: 1, em: new Date().toISOString(), veredito, criterios: lista, notas: [] })
  ok('o qa.json diz a mesma regra: reprovado sem falhou nem nao-provado é recusado, e só com nao-provado é válido', /"falhou" ou "nao-provado"/.test(v('reprovado', [{ id: 'C1', resultado: 'nao-testavel-aqui', porque: 'x' }]).erro ?? '') && v('reprovado', [{ id: 'C1', resultado: 'nao-provado', porque: 'o teto de tentativas acabou' }]).ok)
  const desc = (await empacotar('src/main/agentes/descricoes.ts', 'descricoes.mjs')).DESCRICAO_ENTREGAR_VEREDITO_QA
  ok('a descrição da ferramenta diz a mesma regra e o destino do critério de código', /`reprovado` exige ao menos um dos dois/.test(desc) && /nem ficou `nao-provado`/.test(desc) && /Critério de prova por código nunca é `nao-provado`: use `nao-testavel-aqui`/.test(desc), desc.slice(0, 400))
}

console.log('\n(6) 29/11: a recusa da herança diz "ficou sem prova" do critério que não foi provado, em vez de "falhou … sem relato"')
{
  // 29/11 (rodadas de teste 16 e 17): o critério que ficou "nao-provado" não "falhou": a recusa diz que ficou sem prova e o que impediu, sem "viu: sem relato".
  const anterior2 = { rodada: 1, criterios: [{ id: 'C1', resultado: 'nao-provado', porque: 'o teto de tentativas\n da tela acabou' }, { id: 'C2', resultado: 'falhou', prova: 'provas/tela-1', oQueVi: 'lista vazia', esperava: 'a OS' }, { id: 'C3', resultado: 'nao-provado' }, { id: 'C4', resultado: 'passou', prova: 'provas/tela-4' }] }
  const h3 = QA.herdarDaRodadaAnterior(anterior2, [{ id: 'C4', resultado: 'passou', prova: 'provas/tela-9', como: 'abriu' }], ['C1', 'C2', 'C3', 'C4'])
  ok(
    'critério sem prova que não veio: "ficou sem prova … (o que impediu: …)", e o que falhou segue com o que a rodada viu',
    !h3.ok && h3.texto.includes('C1 ficou sem prova na rodada 1 e não veio: prove-o (o que impediu: o teto de tentativas da tela acabou)') && h3.texto.includes('C2 falhou na rodada 1 e não veio: prove-o (a rodada 1 viu: lista vazia; esperava: a OS)') && h3.texto.includes('C3 ficou sem prova na rodada 1 e não veio: prove-o. Na rodada 2') && !/C1 falhou|C3 falhou|C1[^;]*sem relato|C3[^;]*sem relato/.test(h3.texto),
    h3.ok ? '' : h3.texto
  )
  ok('...e o fecho da frase fala dos dois casos', !h3.ok && h3.texto.includes('você entrega os critérios que falharam ou ficaram sem prova; só os que passaram herdam a prova da rodada 1'), h3.ok ? '' : h3.texto)
}

console.log(`\n${total - falhas}/${total} passaram`)
process.exit(falhas ? 1 : 0)
