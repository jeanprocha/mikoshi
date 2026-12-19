#!/usr/bin/env node
/**
 * TESTE SECO do lote do ponto 3 da avaliação da semana de 09 a 14/11 (docs/AVALIACAO-PONTO-3-CARTAO.md): a conferência do cartão antes de
 * emitir — 85 dos 118 comentários do chat completavam o cartão.
 *
 *   node scripts/testar-lote-ponto3.mjs
 *
 *  (1) o chat confere o ok antes do Jean: o primeiro cartão sai "pedir"; a devolução do chat volta ao emissor e o segundo cartão leva os
 *      pontos e a resposta; uma volta só;
 *  (2) o cartão do merge mostra o `para_documentar` e a impressão digital do envio;
 *  (3) o comentário do Jean ganha id e estado: a devolução atendida pelo ok revisto, a cobrança no fechamento, o texto do Executar;
 *  (4) o critério revisto depois do ok da SPEC não derruba o ok: o cartão do plano o mostra e o ok do plano regrava o spec.json; o SPEC.md
 *      fica com uma versão por seção antes do ok; a entrega à QA confere o spec.json.
 *  (A mudança 5, o fim de turno sem cartão em qa/revisao, está em testar-agentes-pernas.mjs, que carrega a ponte.)
 *  (5) ponto 4 (docs/AVALIACAO-PONTO-4-ROTULOS.md): o motivo da publicação não provada, que vira o evento de alarme da web.
 */
import { buildSync } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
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
const dir = mkdtempSync(join(DIST_TESTE, 'lote-ponto3-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const P = await empacotar('src/main/publicacaoNoAr.ts', 'publicacao.mjs')
const S = await empacotar('src/main/atividades.ts', 'atividades.mjs')
const T = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'techlead.mjs')
const F = await empacotar('src/main/agentes/ferramentas-fechamento.ts', 'fechamento.mjs')
const G = await empacotar('src/main/agentes/ferramentas-triagem.ts', 'triagem.mjs')
const E = await empacotar('src/main/agentes/estado.ts', 'estado.mjs')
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
  return { svc, raiz, slug, ler: () => JSON.parse(readFileSync(caminho, 'utf8')), spec: () => (existsSync(join(raiz, 'SPEC.md')) ? readFileSync(join(raiz, 'SPEC.md'), 'utf8') : '') }
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(1) o chat confere o ok antes do Jean')
{
  const pedir = A.preparoDaConferencia({}, 'gate-plano', undefined, 'a Arquiteta')
  ok('primeiro cartão do ok: conferencia "pedir", sem bloco', pedir.ok && pedir.campos.conferencia === 'pedir' && !pedir.campos.conferenciaDoChat, JSON.stringify(pedir))
  ok('rodada de teste: nada a conferir (o dublê responde e não há chat)', JSON.stringify(A.preparoDaConferencia({ teste: { ate: 'merge' } }, 'gate-plano', undefined, 'x').campos) === '{}')
  const pendente = { conferenciaDoChat: { gate: 'gate-plano', em: '2026-11-14T12:00:00.000Z', pontos: '1. falta o caso do CEP na demonstração' } }
  ok('devolução de OUTRO ok não vale para este: "pedir" de novo', A.preparoDaConferencia(pendente, 'gate-merge', undefined, 'a Arquiteta').campos?.conferencia === 'pedir')
  const semResposta = A.preparoDaConferencia(pendente, 'gate-plano', undefined, 'a Arquiteta')
  ok('depois da devolução do chat, sem "conferencia" a chamada é recusada com os pontos e nada vai ao Jean', !semResposta.ok && semResposta.mensagem.includes('Falta "conferencia"') && semResposta.mensagem.includes('falta o caso do CEP') && semResposta.mensagem.includes('Nada foi enviado ao Jean'), JSON.stringify(semResposta))
  ok('resposta curta demais também é recusada', !A.preparoDaConferencia(pendente, 'gate-plano', 'ok', 'a Arquiteta').ok)
  const feita = A.preparoDaConferencia(pendente, 'gate-plano', 'corrigido: fase 4 cobre o CepDemo (Gateways/Demo/CepDemo.php:12)', 'a Arquiteta')
  ok('com a resposta: conferencia "feita" e o cartão leva pontos, quem e a resposta', feita.ok && feita.campos.conferencia === 'feita' && feita.campos.conferenciaDoChat?.pontos.includes('CEP') && feita.campos.conferenciaDoChat?.quem === 'a Arquiteta' && feita.campos.conferenciaDoChat?.resposta.startsWith('corrigido'), JSON.stringify(feita))
  const volta = A.textoDaDevolucaoDoChat('aprovar_plano', '1. ponto')
  ok('a volta ao emissor diz que é do chat, que o Jean não viu, e manda chamar a mesma ferramenta com "conferencia"', volta.includes('CHAT') && volta.includes('o Jean ainda não viu') && volta.includes('aprovar_plano de novo com "conferencia"'))
  const x = atividade('conferencia', { estado: 'aguardando-ok' })
  x.svc.registrarConferenciaDoChat('gate-plano', '1. ponto do chat')
  ok('registrarConferenciaDoChat grava a devolução no atividade.json', x.ler().conferenciaDoChat?.gate === 'gate-plano' && x.ler().conferenciaDoChat?.pontos === '1. ponto do chat')
  x.svc.registrarConferenciaDoChat('gate-plano', null)
  ok('...e respondido o cartão, some', x.ler().conferenciaDoChat === undefined)
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(2) o cartão do merge mostra o para_documentar e a impressão digital')
{
  ok('sem notas: a linha diz que o documentador decide pelo diff', F.blocoParaDocumentarNoCartao('').includes('sem notas da Arquiteta'))
  const b = F.blocoParaDocumentarNoCartao('Armadilha: o legado devolve data dd/mm/aaaa.')
  ok('com notas: o texto vai ao cartão, dizendo que entra DEPOIS do merge', b.includes('dd/mm/aaaa') && b.includes('DEPOIS do merge'))
  ok('nota longa é cortada no cartão', F.blocoParaDocumentarNoCartao('x'.repeat(F.TETO_PARA_DOCUMENTAR_NO_CARTAO + 50)).includes('cortado'))
  const entradas = [
    { em: '2026-11-14T10:00:00Z', atividade: 's', ambiente: 'homologacao', tipo: 'envio', comando: 'a', ok: true, digitais: { '/srv/web/6.6.0': 'a'.repeat(32) } },
    { em: '2026-11-14T11:00:00Z', atividade: 's', ambiente: 'homologacao', tipo: 'envio', comando: 'b', ok: true, digitais: { '/srv/web/6.6.0': 'b'.repeat(32) } },
    { em: '2026-11-14T12:00:00Z', atividade: 's', ambiente: 'homologacao', tipo: 'envio', comando: 'c', ok: false, digitais: { '/srv/web/6.6.0': 'c'.repeat(32) } },
    { em: '2026-11-14T12:00:00Z', atividade: 's', ambiente: 'teste05', tipo: 'envio', comando: 'd', ok: true, digitais: { '/srv/x': 'd'.repeat(32) } }
  ]
  const d = P.digitaisNoAr(entradas, 'homologacao')
  ok('digitaisNoAr: a última impressão digital ok de cada destino, só do ambiente pedido', d.length === 1 && d[0].md5 === 'b'.repeat(32) && d[0].em === '2026-11-14T11:00:00Z', JSON.stringify(d))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(3) o comentário do Jean tem dono e estado')
{
  const x = atividade('comentarios', { estado: 'executando' })
  const c1 = x.svc.registrarComentarioDoJean('Aprovação · plano', 'devolvo: falta a fase da busca de CEP', 'gate-plano')
  const c2 = x.svc.registrarComentarioDoJean('Aprovação · SPEC', 'na QA, confira o C3 com CPF vazio')
  const c3 = x.svc.registrarComentarioDoJean('Permissão · comando no servidor', 'antes de rodar, troque o padrão vecAviso')
  ok('cada comentário ganha um id cj-N', c1 === 'cj-1' && c2 === 'cj-2' && c3 === 'cj-3')
  ok('o mesmo texto no mesmo cartão não entra de novo', x.svc.registrarComentarioDoJean('Aprovação · SPEC', 'na QA, confira o C3 com CPF vazio') === 'cj-2' && x.ler().comentariosDoJean.length === 3)
  x.svc.atenderComentariosDoGate('gate-plano')
  const lidos = x.ler().comentariosDoJean
  ok('o Jean aprovou o plano revisto: a devolução do plano fica atendida; os outros seguem em aberto', !!lidos[0].atendido && !lidos[1].atendido && !lidos[2].atendido && S.comentariosEmAberto(x.ler()).length === 2)
  const erro = x.svc.atenderComentarios([{ comentario: 'cj-9', como: 'feito na fase 2' }])
  ok('atenderComentarios recusa id que não existe (nada é gravado)', !erro.ok && erro.mensagem.includes('cj-9'))
  ok('...e "como" curto demais', !x.svc.atenderComentarios([{ comentario: '2', como: 'ok' }]).ok)
  const certo = x.svc.atenderComentarios([{ comentario: '2', como: 'provado na rodada 1 da QA (qa.json, C3)' }])
  ok('atenderComentarios aceita "2" e "cj-2" e grava o como', certo.ok && x.ler().comentariosDoJean[1].atendido?.como.startsWith('provado'))
  const bloco = S.blocoDosComentariosDoJean(x.ler().comentariosDoJean)
  ok('o bloco do merge lista em aberto e atendidos, com o como', bloco.includes('2 atendidos, 1 em aberto') && bloco.includes('cj-3') && bloco.includes('vecAviso') && bloco.includes('→ provado na rodada 1'), bloco)
  ok('sem comentário, sem bloco', S.blocoDosComentariosDoJean([]) === '' && S.blocoDosComentariosDoJean(undefined) === '')
  x.svc.marcarComentariosCobrados()
  ok('a cobrança do fechamento fica marcada (vale uma vez)', typeof x.ler().comentariosCobradosEm === 'string')
  ok('complementoDaResposta: o texto além do botão do Executar é o comentário', A.complementoDaResposta([{ rotulo: 'Executar', porque: 'Roda.' }], 'Executar — Roda. antes de rodar, troque X') === 'antes de rodar, troque X' && A.complementoDaResposta([{ rotulo: 'Executar', porque: 'Roda.' }], 'Executar — Roda.') === '')
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(4) o critério revisto segue até o spec.json')
{
  const lidos = S.extrairCriteriosDoRegistro('SPEC — criterios', '- C1: o card mostra o e-mail\n- C2: a rota devolve 422')
  ok('"SPEC — criterios" (sem cabeçalho "Como saber") é a lista inteira', lidos.length === 2 && lidos[1].id === 'C2', JSON.stringify(lidos))
  ok('"SPEC — Decidi sozinha" continua sem critério', S.extrairCriteriosDoRegistro('SPEC — Decidi sozinha', '- C1: não é critério').length === 0)
  const diff = S.blocoDosCriteriosRevistos(['C1: a', 'C2: b', 'C3: c'], [{ id: 'C1', texto: 'a' }, { id: 'C2', texto: 'b revisto' }, { id: 'C4', texto: 'd' }])
  ok('blocoDosCriteriosRevistos: mudou (com o antes), novo e saiu; o igual fica de fora', diff.includes('C2 (mudou): b revisto') && diff.includes('_antes:_ b') && diff.includes('C4 (novo): d') && diff.includes('~~C3~~ (saiu)') && !diff.includes('C1'), diff)

  // A revisão depois do ok, na devolução do plano.
  const C1 = 'o card mostra o e-mail fiscal'
  const C2 = 'a rota devolve 422 com CNPJ inválido'
  const x = atividade('revistos', { estado: 'aguardando-ok', exigeOkSpec: true, specAprovadaEm: '2026-11-14T10:00:00.000Z', criterios: [{ id: 'C1', texto: C1 }, { id: 'C2', texto: C2 }], criteriosAprovados: [`C1: ${C1}`, `C2: ${C2}`] })
  const r = x.svc.registrar('SPEC — criterios', `- C1: ${C1}\n- C2: a rota devolve 422 com CNPJ inválido e diz o campo\n- C3: o botão novo aparece`)
  const depois = x.ler()
  ok('critério revisto depois do ok NÃO derruba o ok nem volta a atividade', depois.specAprovadaEm && depois.estado === 'aguardando-ok' && depois.criteriosRevistosEm && depois.criterios.length === 3, JSON.stringify(depois))
  ok('...e a resposta diz que o cartão do plano mostra e o ok do plano vale', r.mensagem.includes('cartão do plano') && r.mensagem.includes('ok do plano vale'), r.mensagem)
  // O spec.json da QA (os dois critérios aprovados) é regravado no ok do plano.
  const g = E.escreverSpec(x.raiz, { tipo: 'desenvolvimento', porte: 'medio', objetivo: 'mostrar o e-mail fiscal', dentro: ['o card'], fora: [], criterios: [{ id: 'C1', texto: C1, provaPor: 'tela' }, { id: 'C2', texto: C2, provaPor: 'api' }], contrato: { muda: false }, decidiSozinha: [], aprovadaEm: '2026-11-14T10:00:00.000Z' })
  ok('(o spec.json do teste foi gravado)', g.ok, JSON.stringify(g))
  ok('antes do ok do plano a entrega à QA veria a diferença', T.criteriosForaDoSpecJson(depois.criterios, E.lerSpec(x.raiz).valor.criterios).join(' ') === 'C2 (texto mudou) C3 (não está no spec.json)')
  const p = x.svc.aprovarPlano('')
  const aprovado = x.ler()
  ok('o ok do plano aprova os critérios revistos (assinatura nova, marca apagada, seção no SPEC.md)', p.ok && aprovado.criteriosAprovados.length === 3 && !aprovado.criteriosRevistosEm && x.spec().includes('Critérios revistos aprovados com o plano'), JSON.stringify(aprovado))
  const sj = G.criteriosRevistosNoSpecJson(x.raiz, aprovado.criterios)
  const lido = E.lerSpec(x.raiz).valor
  ok('criteriosRevistosNoSpecJson: mesmo id herda o provaPor, id novo ganha o inferido; o texto é o novo', sj.ok && lido.criterios[0].provaPor === 'tela' && lido.criterios[1].provaPor === 'api' && lido.criterios[1].texto.endsWith('e diz o campo') && lido.criterios[2].provaPor === 'tela' && sj.valor.novos[0].id === 'C3', JSON.stringify([sj, lido.criterios]))
  ok('...e agora a entrega à QA não vê diferença', T.criteriosForaDoSpecJson(aprovado.criterios, lido.criterios).length === 0)
  ok('criteriosForaDoSpecJson aponta o que saiu da SPEC e ficou no spec.json; sem spec.json, nada', T.criteriosForaDoSpecJson([{ id: 'C1', texto: 'a' }], [{ id: 'C1', texto: 'a' }, { id: 'C2', texto: 'b' }]).join() === 'C2 (saiu da SPEC, ainda no spec.json)' && T.criteriosForaDoSpecJson([{ id: 'C1', texto: 'a' }], null).length === 0)
  ok('provaPorInferida: tela, api e código pelo texto', G.provaPorInferida('o botão Salvar aparece') === 'tela' && G.provaPorInferida('GET /clientes devolve 422') === 'api' && G.provaPorInferida('o serviço guarda o CNPJ normalizado') === 'codigo')

  // Voltar ao critério aprovado apaga a marca.
  const y = atividade('revistos-volta', { estado: 'plano', specAprovadaEm: '2026-11-14T10:00:00.000Z', criterios: [{ id: 'C1', texto: C1 }], criteriosAprovados: [`C1: ${C1}`] })
  y.svc.registrar('SPEC — Como saber que ficou certo', `- C1: ${C1} e o celular`)
  const marcado = !!y.ler().criteriosRevistosEm
  y.svc.registrar('SPEC — Como saber que ficou certo', `- C1: ${C1}`)
  ok('a revisão que volta ao critério aprovado apaga a marca', marcado && !y.ler().criteriosRevistosEm)

  // 24/11: tirar um critério depois do ok. A lista inteira (C1..C6,C8, com buraco) em "SPEC — criterios" substitui; antes `mesclarCriterios` mantinha o C7.
  const oito = Array.from({ length: 8 }, (_, i) => ({ id: `C${i + 1}`, texto: `critério número ${i + 1} do fuso` }))
  const linhas = (lista) => lista.map((c) => `- ${c.id}: ${c.texto}`).join('\n')
  const t = atividade('tirar-criterio', { estado: 'plano', specAprovadaEm: '2026-11-24T10:00:00.000Z', criterios: oito, criteriosAprovados: oito.map((c) => `${c.id}: ${c.texto}`) })
  t.svc.registrar('SPEC — criterios', linhas(oito.filter((c) => c.id !== 'C7')))
  const tirado = t.ler()
  ok('a lista inteira em "SPEC — criterios" TIRA o C7 (C1..C6, C8) e marca a revisão', tirado.criterios.map((c) => c.id).join() === 'C1,C2,C3,C4,C5,C6,C8' && !!tirado.criteriosRevistosEm, JSON.stringify(tirado.criterios.map((c) => c.id)))
  const m = atividade('mescla-secao-longa', { estado: 'plano', specAprovadaEm: '2026-11-24T10:00:00.000Z', criterios: oito, criteriosAprovados: oito.map((c) => `${c.id}: ${c.texto}`) })
  m.svc.registrar('SPEC — Experiência', `texto\n\n### Como saber que ficou certo\n\n- C1: critério um revisto\n- C3: critério três revisto`)
  ok('seção que não é a lista (critérios dentro de um texto longo) segue mesclando: nada some', m.ler().criterios.length === 8 && m.ler().criterios[0].texto === 'critério um revisto', JSON.stringify(m.ler().criterios.map((c) => c.id)))
  // Revisão PARCIAL (C4 revisto, C6 novo) sob os nomes que se dizem lista: mescla, não apaga C1..C5.
  const cinco = oito.slice(0, 5)
  for (const nome of ['SPEC — Critérios revisados', 'SPEC — Como saber que ficou certo (revisão)']) {
    const q = atividade('parcial-' + nome.length, { estado: 'plano', specAprovadaEm: '2026-11-24T10:00:00.000Z', criterios: cinco, criteriosAprovados: cinco.map((c) => `${c.id}: ${c.texto}`) })
    q.svc.registrar(nome, '- C4: critério quatro revisto\n- C6: critério seis novo')
    ok(`revisão parcial em "${nome}" mescla (C1..C6 ficam, C4 revisto)`, q.ler().criterios.map((c) => c.id).join() === 'C1,C2,C3,C4,C5,C6' && q.ler().criterios[3].texto === 'critério quatro revisto', JSON.stringify(q.ler().criterios.map((c) => c.id)))
  }
  // O `definir_fases` confere o plano contra os critérios vigentes, sem regravar o spec.json.
  const vig = G.criteriosVigentes([{ id: 'C1', texto: 'a', provaPor: 'tela' }, { id: 'C2', texto: 'b', provaPor: 'api' }, { id: 'C3', texto: 'c', provaPor: 'tela' }], [{ id: 'C1', texto: 'a revisto' }, { id: 'C3', texto: 'c' }, { id: 'C4', texto: 'GET /x devolve 422' }])
  ok('criteriosVigentes: o id tirado sai, o mantido herda o provaPor com o texto novo, o novo ganha o inferido', vig.map((c) => c.id).join() === 'C1,C3,C4' && vig[0].provaPor === 'tela' && vig[0].texto === 'a revisto' && vig[2].provaPor === 'api', JSON.stringify(vig))

  // Uma versão por seção no SPEC.md, antes do ok.
  const z = atividade('versoes', { estado: 'spec' })
  z.svc.registrar('SPEC — Experiência', 'versão um da experiência')
  const r2 = z.svc.registrar('SPEC — Experiência', 'versão dois da experiência')
  ok('antes do ok, a seção registrada de novo substitui a anterior no SPEC.md (a anterior vai ao SPEC-anteriores.md)', !z.spec().includes('versão um') && z.spec().includes('versão dois') && (z.spec().match(/## SPEC — Experiência/g) ?? []).length === 1 && readFileSync(join(z.raiz, S.ARQUIVO_SPEC_ANTERIORES), 'utf8').includes('versão um') && r2.mensagem.includes('SPEC-anteriores.md'), z.spec())
  z.svc.registrar('SPEC — Decidi sozinha', '- escolhi X')
  z.svc.registrar('SPEC — Experiência', 'versão três da experiência')
  ok('...a outra seção fica onde estava', z.spec().includes('escolhi X') && !z.spec().includes('versão dois') && z.spec().includes('versão três'))
  const w = atividade('versoes-depois-do-ok', { estado: 'plano', specAprovadaEm: '2026-11-14T10:00:00.000Z', criterios: [], criteriosAprovados: [] })
  w.svc.registrar('SPEC — Experiência', 'antes')
  w.svc.registrar('SPEC — Experiência', 'depois')
  ok('depois do ok, acrescenta (o cartão do plano mostra o que entrou depois do ok pelo tamanho)', w.spec().includes('antes') && w.spec().includes('depois'))
  const v = S.semAsVersoesAnteriores('# SPEC\n\n## A (10:00)\n\num\n## B (10:01)\n\ndois\n## A (10:02)\n\ntrês\n### sub de A\nx\n## C (10:03)\n\nquatro\n', 'A')
  ok('semAsVersoesAnteriores: tira todas as versões da seção, com o subtítulo, e deixa as outras', v.tirados.length === 2 && !v.fica.includes('um') && !v.fica.includes('três') && !v.fica.includes('sub de A') && v.fica.includes('dois') && v.fica.includes('quatro'), JSON.stringify(v))

  // 07/12 (Reforma Tributária): o PLAN.md fica só com o plano que vale; o anterior vai para o PLAN-anteriores.md.
  const pl = S.semOsPlanosAnteriores('\n## Plano — respostas às perguntas da PO (10:00)\n\nresposta\n\n## Plano (10:01)\n\n1. [ ] **Um**\n\n## Teste final\n\nt1\n\n## Critérios de aceite\n\nc1\n\n## Plano — revisão (10:05)\n\n1. [ ] **Dois**\n\n## Teste final\n\nt2\n\n## Critérios de aceite\n\nc2\n\n## Plano aprovado pelo Jean (10:09)\n\nok\n')
  ok(
    'semOsPlanosAnteriores: tira o plano e a revisão, cada um com o seu teste final e os seus critérios, e deixa as outras seções',
    pl.tirados.length === 2 && pl.tirados[0].includes('**Um**') && pl.tirados[0].includes('t1') && pl.tirados[0].includes('c1') && pl.tirados[1].includes('**Dois**') && pl.tirados[1].includes('c2') && !pl.fica.includes('**Um**') && !pl.fica.includes('Teste final') && pl.fica.includes('respostas às perguntas da PO') && pl.fica.includes('Plano aprovado pelo Jean'),
    JSON.stringify(pl)
  )
  ok('semOsPlanosAnteriores: sem plano no arquivo, nada sai', S.semOsPlanosAnteriores('## Plano — roteiro (10:00)\n\nx\n').tirados.length === 0)
  const pr = atividade('plano-revisto', { estado: 'plano', tipo: 'desenvolvimento', porte: 'medio', specAprovadaEm: '2026-12-07T10:00:00.000Z', criterios: [{ id: 'C1', texto: 'quando alguém pede, recebe' }], criteriosAprovados: ['C1: quando alguém pede, recebe'] })
  const plano = (nome) => pr.svc.definirFases([{ nome, instrucao: `faça ${nome} do começo ao fim`, teste: `rode o teste de ${nome}`, atende: ['C1'], repositorio: undefined }], `teste final de ${nome}`, `aceite de ${nome}`, false, 'testes da área', { exigida: false, motivo: 'só código' })
  const p1 = plano('primeira versão')
  pr.svc.registrar('Plano — roteiro de teste', 'o roteiro que a equipe segue')
  const p2 = plano('segunda versão')
  const planMd = existsSync(join(pr.raiz, 'PLAN.md')) ? readFileSync(join(pr.raiz, 'PLAN.md'), 'utf8') : ''
  const anteriores = existsSync(join(pr.raiz, S.ARQUIVO_PLANO_ANTERIORES)) ? readFileSync(join(pr.raiz, S.ARQUIVO_PLANO_ANTERIORES), 'utf8') : ''
  ok(
    'plano gravado de novo: o PLAN.md fica só com o que vale (e o roteiro registrado à parte), e o anterior vai inteiro para o PLAN-anteriores.md',
    p1.ok && p2.ok && planMd.includes('segunda versão') && !planMd.includes('primeira versão') && (planMd.match(/^## Teste final$/gm) ?? []).length === 1 && planMd.includes('o roteiro que a equipe segue') && anteriores.includes('primeira versão') && anteriores.includes('teste final de primeira versão') && anteriores.includes('aceite de primeira versão'),
    `${p1.mensagem ?? ''} | ${p2.mensagem ?? ''}\n${planMd}`
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Ponto 4 (docs/AVALIACAO-PONTO-4-ROTULOS.md): a publicação não provada vira evento, que a web mostra como alarme.
console.log('\n(5) ponto 4: a publicação não provada tem motivo')
{
  const passo = (n, estado, rotulo = `passo ${n}`) => ({ n, estado, rotulo, ok: estado === 'rodou' })
  ok('tudo rodou e as conferências passaram: provada (null)', A.motivoDaPublicacaoNaoProvada({ passos: [passo(1, 'rodou')], conferencias: [passo(1, 'rodou', 'GET /versao')] }) === null)
  ok('sem conferência declarada: null (a resposta já manda conferir)', A.motivoDaPublicacaoNaoProvada({ passos: [passo(1, 'rodou')], conferencias: [] }) === null)
  ok('recusado pela guarda: null (nada rodou)', A.motivoDaPublicacaoNaoProvada({ recusado: true, passos: [], conferencias: [] }) === null)
  ok('a VPN não subiu', A.motivoDaPublicacaoNaoProvada({ vpn: 'openvpn3 falhou', passos: [passo(1, 'nao-rodou')], conferencias: [] })?.startsWith('a VPN do projeto não subiu'))
  ok('o passo que falhou, com o rótulo', A.motivoDaPublicacaoNaoProvada({ passos: [passo(1, 'rodou'), passo(2, 'falhou', 'npm run build'), passo(3, 'nao-rodou')], conferencias: [passo(1, 'nao-rodou')] }) === 'o passo 2 falhou (npm run build) e o plano parou')
  const conf = { n: 2, estado: 'rodou', rotulo: 'GET /versao', ok: false }
  ok('a conferência que falhou (rodou, mas não bateu)', A.motivoDaPublicacaoNaoProvada({ passos: [passo(1, 'rodou')], conferencias: [passo(1, 'rodou'), conf] }) === 'os passos rodaram, mas a conferência 2 falhou (GET /versao)')
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Ponto 5 (docs/AVALIACAO-PONTO-5-FERRAMENTAS.md): as ferramentas pequenas (o envelope está nas suítes do envelope e do risco).
console.log('\n(6) ponto 5: retentativa, fixture, dúvida, correção herdada, provas/ e caminho do observador')
{
  const I = await empacotar('src/main/agentes/impasse.ts', 'impasse.mjs')
  // A retentativa leva o veredito e a verificação que falhou.
  const x = atividade('retentativa', { fases: [{ numero: 1, nome: 'E-mails', instrucao: 'faça', teste: 't', estado: 'em-curso', tentativa: 1 }] })
  const m = x.svc.marcarFase(1, 'falhou', 'o vue-tsc acusou 2 erros nas fixtures de ClienteCard.test.ts:40 (campo emailNfe)', 'nada')
  const fase = x.ler().fases[0]
  ok('marcarFase "falhou" guarda o veredito da tentativa em ultimaFalha', m.ok && fase.tentativa === 2 && fase.ultimaFalha?.tentativa === 1 && fase.ultimaFalha.veredito.includes('emailNfe'), JSON.stringify(fase))
  const pastaFases = join(x.raiz, 'fases')
  mkdirSync(pastaFases, { recursive: true })
  writeFileSync(join(pastaFases, 'verificacao-fase-1.depois.json'), JSON.stringify({ numero: 1, resultados: [{ comando: 'npx vue-tsc --noEmit', codigo: 2, linhas: ['src/x.test.ts(40,7): error TS2741: emailNfe is missing'] }] }))
  const bloco = T.blocoDaTentativaAnterior(pastaFases, { ...fase, verificacao: { nova_falha: true, resumo: '', novas: [{ comando: 'npx vue-tsc --noEmit', codigo: 2 }] } })
  ok('blocoDaTentativaAnterior: o veredito e as últimas linhas da verificação que falhou', bloco.includes('A tentativa 1 desta fase falhou') && bloco.includes('emailNfe') && bloco.includes('error TS2741'), bloco)
  ok('...e nada na primeira tentativa', T.blocoDaTentativaAnterior(pastaFases, { numero: 1, tentativa: 1 }) === '')
  // A fixture de tipo não é "teste além do decidido".
  const diff = [
    'diff --git a/src/a.test.ts b/src/a.test.ts', '--- a/src/a.test.ts', '+++ b/src/a.test.ts', '@@ -1 +1,2 @@', "+  emailNfe: 'x@y.z',",
    'diff --git a/src/b.test.ts b/src/b.test.ts', '--- a/src/b.test.ts', '+++ b/src/b.test.ts', '@@ -1 +1,2 @@', "+it('mostra o e-mail fiscal', () => {})"
  ].join('\n')
  const extras = T.arquivosDeTesteForaDoDecidido(['src/a.test.ts', 'src/b.test.ts', 'src/c.test.ts'], { arquivo: 'src/d.test.ts' }, diff)
  ok('fixture ajustada (sem caso novo) não conta; caso novo conta; arquivo fora do diff conta como antes', extras.join(',') === 'src/b.test.ts,src/c.test.ts', JSON.stringify(extras))
  ok('diffAcrescentaCasoDeTeste reconhece it(, test(, function test e #[Test]', T.diffAcrescentaCasoDeTeste("+  test('x', () => {})") && T.diffAcrescentaCasoDeTeste('+    public function test_cep(): void') && T.diffAcrescentaCasoDeTeste('+    #[Test]') && !T.diffAcrescentaCasoDeTeste("+  emailNfe: 'x@y.z',\n-  nome: 'a',"))
  // A dúvida fora da primeira linha.
  ok('relatoDeDuvida: "DÚVIDA:" numa linha das 6 primeiras vale (a fase 3 dos dois e-mails)', I.relatoDeDuvida('Antes de editar, há uma contradição entre a instrução e o teste decidido.\n\nDÚVIDA: posso ajustar a fixture do ClienteCard?') && !I.relatoDeDuvida('Fiz a fase.\nSem dúvida, o teste passou.'))
  // A fase de correção herda o comoProvar e o repositório.
  const ativa = { fases: [{ numero: 2, atende: ['C3'], comoProvar: 'GET /clientes/12 devolve emailNfe', repositorio: 'Ctrle7Api' }] }
  const repos = [{ nome: 'Ctrle7Api', pasta: '/r/api' }, { nome: 'Ctrle7Web', pasta: '/r/web' }]
  const h = A.completarFasesDeCorrecao([{ instrucao: 'corrija o C3', atende: ['C3'] }], ativa, repos)
  ok('completarFasesDeCorrecao: comoProvar e repositório da fase que atende o mesmo critério, com a nota', h.fases[0].comoProvar === ativa.fases[0].comoProvar && h.fases[0].repositorio === 'Ctrle7Api' && h.notas.length === 2, JSON.stringify(h))
  const pelosArquivos = A.completarFasesDeCorrecao([{ instrucao: 'ajuste src/componentes/ClienteCard.vue', atende: ['C9'] }], ativa, repos, (c) => c.replace(/\\/g, '/').startsWith('/r/web/'))
  ok('...sem fase irmã, o repositório sai dos arquivos citados quando só um os tem', pelosArquivos.fases[0].repositorio === 'Ctrle7Web' && !pelosArquivos.fases[0].comoProvar, JSON.stringify(pelosArquivos))
  const ambiguo = A.completarFasesDeCorrecao([{ instrucao: 'ajuste README.md', atende: ['C9'] }], ativa, repos, () => true)
  ok('...e sem fonte única nada é inventado', !ambiguo.fases[0].repositorio && !ambiguo.notas.length)
  // arquivos_mudados aceita a provas/ da atividade.
  const proj = join(x.raiz, '..', '..', 'projetos', 'lab')
  mkdirSync(proj, { recursive: true })
  mkdirSync(join(x.raiz, 'provas'), { recursive: true })
  writeFileSync(join(x.raiz, 'provas', 'medicao.txt'), 'x')
  const desde = new Date(Date.now() - 60_000).toISOString()
  const c1 = T.conferirArquivosMudados(proj, [join(x.raiz, 'provas', 'medicao.txt')], desde, join(x.raiz, 'provas'))
  ok('conferirArquivosMudados aceita arquivo da provas/ da atividade', c1.ok && c1.arquivos[0] === 'provas/medicao.txt', JSON.stringify(c1))
  ok('...sem a provas/ informada continua fora', !T.conferirArquivosMudados(proj, [join(x.raiz, 'provas', 'medicao.txt')], desde).ok)
  // O observador recebe o caminho que existe com o mesmo nome.
  const d = A.dicasDeCaminho(['cat src/components/ClienteCard.vue', 'grep -n x src/paginas/Inicio.vue:12'], '/r/web', (c) => c.replace(/\\/g, '/').endsWith('src/paginas/Inicio.vue'), () => ['src/componentes/ClienteCard.vue', 'src/paginas/Inicio.vue'])
  ok('dicasDeCaminho: o caminho chutado ganha o que existe com o mesmo nome; o que existe não aparece', d.includes('`src/components/ClienteCard.vue` não existe') && d.includes('`src/componentes/ClienteCard.vue`') && !d.includes('Inicio.vue'), d)
  ok('...e nada quando todos existem', A.dicasDeCaminho(['cat a/b.ts'], '/r', () => true) === '')
  ok('o pedido do observador manda procurar pelo nome e traz a provas/', A.pedidoDoObservador('ver', ['ls'], '/r/web', '/r', [], '/home/x/atividades/s/provas').includes('procure UMA vez pelo NOME') && A.pedidoDoObservador('ver', ['ls'], '/r/web', '/r', [], '/home/x/atividades/s/provas').includes('Provas desta atividade'))
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Ponto 6 (docs/AVALIACAO-PONTO-6-LEGADO.md): o legado lido antes da SPEC, a trava do segredo e a prova de escrita no plano.
console.log('\n(7) ponto 6: trava do segredo, ficha do legado, prova de escrita e leituras')
{
  const AMB = await empacotar('src/main/ambientes.ts', 'ambientes.mjs')
  const g = (q) => AMB.guardaSql(q, 'mariadb')
  ok('SQL: "valor" da configuracao sem filtro fechado é recusado (o segredo da api/v1 mora nela)', !g('SELECT valor FROM configuracao LIMIT 10').ok && !g('SELECT * FROM configuracao LIMIT 5').ok)
  ok('SQL: a chave do segredo é recusada mesmo com filtro', !g("SELECT valor FROM configuracao WHERE key_id = 'API_CTRLE2_SEGREDO' LIMIT 1").ok)
  ok('SQL: parâmetro de regra por filtro fechado passa', g("SELECT key_id, valor FROM configuracao WHERE key_id IN ('CADASTROCNPJ', 'INFADIC_CADCLIENTEFIS') LIMIT 5").ok)
  ok('SQL: OR, LIKE, UNION ou subconsulta abrem o filtro — recusados', !g("SELECT valor FROM configuracao WHERE key_id = 'CADASTROCNPJ' OR 1=1 LIMIT 5").ok && !g("SELECT valor FROM configuracao WHERE key_id LIKE 'API%' LIMIT 5").ok && !g("SELECT valor FROM configuracao WHERE key_id = 'X' UNION SELECT valor FROM configuracao LIMIT 5").ok)
  ok('SQL: só os nomes das chaves (sem valor) passa', g('SELECT key_id FROM configuracao LIMIT 50').ok)
  ok('SQL: token de sessão recusado; contar sessões passa', !g('SELECT token FROM api_sessao LIMIT 1').ok && !g('SELECT * FROM api_sessao LIMIT 1').ok && !g('SELECT codigo_hash FROM api_handoff LIMIT 1').ok && g('SELECT COUNT(*) FROM api_sessao LIMIT 1').ok)
  ok('saída: coluna de credencial e hex longo mascarados; o resto intacto', AMB.mascararSegredosNaSaida('[{"token":"abc","nome":"Ana"}]') === '[{"token":"[mascarado]","nome":"Ana"}]' && AMB.mascararSegredosNaSaida(`x ${'a1'.repeat(32)} y`) === 'x [mascarado] y' && AMB.mascararSegredosNaSaida('md5 d41d8cd98f00b204e9800998ecf8427e') === 'md5 d41d8cd98f00b204e9800998ecf8427e')

  // A ficha: kit com base/raiz e as leituras fixas.
  const x = atividade('legado', { estado: 'plano' })
  const proj = join(x.raiz, '..', '..', 'projetos', 'lab')
  mkdirSync(join(proj, '.IA', 'environment'), { recursive: true })
  const ficha = (extra) => writeFileSync(join(proj, '.IA', 'environment', 'ambientes.json'), JSON.stringify({ teste05: { host: 'alias', pasta: '/srv/t', branchBase: 'x', escrita: true, ...extra } }))
  ficha({ kitDeProva: { pasta: 'kit', base: 'http://teste.invalido/api/v1/index.php', raiz: '/srv/t/api/v1' }, leiturasDoLegado: [{ rotulo: 'obrigatórios', sql: 'SELECT 1 LIMIT 1' }] })
  const lida = AMB.lerAmbientes(proj).teste05
  ok('ficha: kitDeProva com base e raiz, e leiturasDoLegado', lida.kitDeProva?.base?.startsWith('http://') && lida.kitDeProva?.raiz === '/srv/t/api/v1' && lida.leiturasDoLegado?.[0]?.rotulo === 'obrigatórios', JSON.stringify(lida))
  ficha({ kitDeProva: { pasta: 'kit', raiz: 'relativa/api' } })
  let recusou = false
  try { AMB.lerAmbientes(proj) } catch { recusou = true }
  ok('ficha: raiz relativa no kit é recusada', recusou)

  // A prova de escrita antes do código que grava no legado.
  ficha({ kitDeProva: { pasta: 'kit' } })
  const prova = (fases) => x.svc['provaDeEscritaFaltando'](fases)
  const codigo = { nome: 'Gravar o cliente', instrucao: 'POST /clientes na api/v1 do legado com o corpo novo' }
  ok('plano com código que grava no legado e sem prova antes: recusado com a saída', (prova([codigo]) ?? '').includes('PROVA DE ESCRITA') && (prova([codigo]) ?? '').includes('sem prova de escrita'))
  ok('...com a fase de ambiente que roda o escrever-api.php antes: passa', prova([{ nome: 'Prova de escrita no teste05', instrucao: 'rode o escrever-api.php do kit com o corpo', tipo: 'ambiente' }, codigo]) === null)
  ok('...a prova DEPOIS do código não vale', prova([codigo, { nome: 'Prova', instrucao: 'escrever-api.php', tipo: 'ambiente' }]) !== null)
  ok('...e "sem prova de escrita: <porquê>" na fase de código libera', prova([{ ...codigo, instrucao: `${codigo.instrucao}. Sem prova de escrita: não grava coluna nova: PUT /clientes/{id} só repete o que já é gravado hoje.` }]) === null)
  ok('...plano que não grava no legado não é tocado', prova([{ nome: 'Tela', instrucao: 'ajuste o card' }]) === null)

  // As leituras do legado ficam na atividade (o cartão da SPEC as lista).
  x.svc.registrarLeituraDoLegado(['clientes/12'], true)
  x.svc.registrarOlhadaNaExperiencia('lerLegado')
  ok('registrarLeituraDoLegado e a olhada "lerLegado"', x.ler().leiturasDoLegado?.[0]?.rotas?.[0] === 'clientes/12' && x.ler().experienciaOlhada?.lerLegado === 1)

  // ler_legado manda o kit da provas/ da atividade, fora do projeto: o envio só aceita essa origem com a pasta como extra
  // (na 1ª atividade de teste de 14/11 a chamada sem o extra foi recusada e a leitura não aconteceu).
  const AMBM = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ambiente.mjs')).href)
  ficha({})
  const kitLocal = join(x.raiz, 'provas', 'kit-teste05')
  mkdirSync(kitLocal, { recursive: true })
  writeFileSync(join(kitLocal, 'ler-api.php'), '<?php')
  const semExtra = AMBM.avaliarEnvio(proj, 'teste05', kitLocal, '/srv/t/provas/kit-leitura-x')
  const comExtra = AMBM.avaliarEnvio(proj, 'teste05', kitLocal, '/srv/t/provas/kit-leitura-x', [join(x.raiz, 'provas')])
  ok('envio do kit da provas/ da atividade: recusado sem a origem extra, aceito com ela', !semExtra.ok && /fora do projeto/.test(semExtra.motivo) && comExtra.ok, JSON.stringify({ semExtra, comExtra }))
  ok('ler_legado passa a provas/ da atividade como origem extra do envio', /executarLeituraDoLegado\(\{[\s\S]{0,900}origensExtras: origensExtrasDoEnvio\(atividades\)/.test(readFileSync('src/main/arquiteta.ts', 'utf8')) && /enviarKitDeLeitura\(mod, pastaDoProjeto, nomeAmb, local, destino, args\.origensExtras\)/.test(readFileSync('src/main/escritasNaVps.ts', 'utf8')))
}

console.log(`\n${total - falhas}/${total} casos passaram`)
process.exit(falhas ? 1 : 0)
