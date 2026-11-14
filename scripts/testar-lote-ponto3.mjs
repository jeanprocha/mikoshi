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

console.log(`\n${total - falhas}/${total} casos passaram`)
process.exit(falhas ? 1 : 0)
