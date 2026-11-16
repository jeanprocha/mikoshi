#!/usr/bin/env node
/**
 * TESTE SECO do lote de 08/11 (avaliação da 6.4 da REIN, fase 7: 21 min de um dev investigando em vez de perguntar).
 *
 *   node scripts/testar-lote-0811.mjs
 *
 * A parte pura do vigia (o teste vermelho, a DÚVIDA, os textos) está em `scripts/testar-impasse.mjs`, seção (5). Aqui:
 *  (1) `conferirRespostaAoDev`: a resposta do techlead só vale para a fase em curso cuja última volta foi dúvida ou vermelho, com a
 *      sessão do dev guardada — impasse comum continua indo à triagem;
 *  (2) `gravarPromptDoDev` com o sufixo da retomada não sobrescreve o pedido da primeira volta;
 *  (3) `lerBaseDaVerificacao` devolve a base gravada na primeira volta (a retomada compara com ela);
 *  (4) o contrato do executor na semente da metodologia: o dev executa, pergunta e não pesquisa.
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
const dir = mkdtempSync(join(DIST_TESTE, 'lote-0811-'))
const outfile = join(dir, 'techlead.mjs')
buildSync({ entryPoints: ['src/main/agentes/ferramentas-techlead.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
const L = await import(pathToFileURL(outfile).href)

console.log('(1) conferirRespostaAoDev')
{
  const fase = (extra = {}) => ({ numero: 7, nome: 'Corrigir a guarda', estado: 'em-curso', tentativa: 1, sessionId: 'sess-7', modelo: 'claude-sonnet-5', impasse: { em: '2026-11-08T00:04:00Z', minutos: 4, motivo: 'duvida', narracao: 'DÚVIDA: x' }, ...extra })
  const ativ = (f, estado = 'executando') => ({ estado, fases: [f] })
  const r = L.conferirRespostaAoDev(ativ(fase()), 7)
  ok('dúvida com a sessão guardada: ok, com a sessão e o modelo do dev', r.ok && r.sessionId === 'sess-7' && r.modelo === 'claude-sonnet-5', JSON.stringify(r))
  ok('o teste vermelho que parou o dev também se responde', L.conferirRespostaAoDev(ativ(fase({ impasse: { em: 'x', minutos: 6, motivo: 'vermelho', narracao: '' } })), 7).ok)
  const imp = L.conferirRespostaAoDev(ativ(fase({ impasse: { em: 'x', minutos: 15, motivo: 'sem-escrita', narracao: '' } })), 7)
  ok('impasse de 15 min sem escrita NÃO: vai à triagem, e a recusa diz isso', !imp.ok && imp.mensagem.includes('vai à triagem'), imp.mensagem)
  const sem = L.conferirRespostaAoDev(ativ(fase({ impasse: undefined })), 7)
  ok('fase sem dúvida pendente: recusa que manda julgar e usar `instrucao`', !sem.ok && sem.mensagem.includes('sem dúvida pendente') && sem.mensagem.includes('instrucao'), sem.mensagem)
  ok('fase já ok: recusa', !L.conferirRespostaAoDev(ativ(fase({ estado: 'ok' })), 7).ok)
  const semSessao = L.conferirRespostaAoDev(ativ(fase({ sessionId: undefined })), 7)
  ok('sem a sessão do dev guardada: recusa que manda reexecutar com a resposta na instrução', !semSessao.ok && semSessao.mensagem.includes('não foi guardada'), semSessao.mensagem)
  ok('atividade fora de "executando": recusa', !L.conferirRespostaAoDev(ativ(fase(), 'qa'), 7).ok)
  ok('fase que não existe: recusa', !L.conferirRespostaAoDev(ativ(fase()), 9).ok)
  ok('sem atividade: recusa', !L.conferirRespostaAoDev(null, 7).ok)
}

console.log('\n(2) gravarPromptDoDev com o sufixo da retomada')
{
  const pasta = mkdtempSync(join(dir, 'ativ-'))
  mkdirSync(join(pasta, 'prompts'))
  const c = (pedido) => ({ modelo: 'claude-sonnet-5', pasta: '/x', systemPrompt: 'contrato', pedido })
  const a = L.gravarPromptDoDev(pasta, { numero: 7, tentativa: 1 }, c('o pacote inteiro'))
  const b = L.gravarPromptDoDev(pasta, { numero: 7, tentativa: 1 }, c('Resposta do techlead à sua dúvida: só a guarda'), 'resposta')
  ok('a primeira volta fica em dev-fase-7-t1.md e a retomada em dev-fase-7-t1-resposta.md', a?.endsWith('dev-fase-7-t1.md') && b?.endsWith('dev-fase-7-t1-resposta.md'))
  ok('o pedido da primeira volta não foi sobrescrito', readFileSync(a, 'utf8').includes('o pacote inteiro') && readFileSync(b, 'utf8').includes('só a guarda'))
}

console.log('\n(3) lerBaseDaVerificacao')
{
  const fases = mkdtempSync(join(dir, 'fases-'))
  ok('sem arquivo: null', L.lerBaseDaVerificacao(fases, 7) === null)
  const base = [{ comando: 'npm run lint', codigo: 0, ms: 10, saida: '' }]
  L.gravarBaseDaVerificacao(fases, 7, 1, base)
  const lida = L.lerBaseDaVerificacao(fases, 7)
  ok('devolve a base gravada na primeira volta', Array.isArray(lida) && lida.length === 1 && lida[0].comando === 'npm run lint', JSON.stringify(lida))
  writeFileSync(join(fases, 'verificacao-fase-8.antes.json'), '{quebrado')
  ok('arquivo ilegível: null (a retomada mede de novo)', L.lerBaseDaVerificacao(fases, 8) === null)
}

console.log('\n(4) o contrato do executor na semente')
{
  const md = readFileSync('ponte/metodologia.md', 'utf8')
  const i = md.indexOf('## Contrato do executor\n')
  const j = md.indexOf('\n## ', i + 5)
  const c = md.slice(i, j)
  ok('o dev EXECUTA e o que a instrução não responde é dúvida do techlead', c.includes('você EXECUTA a instrução') && c.includes('**dúvida dele**, não pesquisa sua'))
  ok('o ritmo: ler só o que vai editar, em paralelo; teste uma vez; lint num comando só; só as checagens que o pacote listar (1.3, 15/11), sem suíte nem build', c.includes('Leia só o que vai editar') && c.includes('em paralelo') && c.includes('Rode o teste da fase, uma vez') && c.includes('num comando só') && c.includes('não os rode'))
  ok('vermelho causado pela instrução: DÚVIDA na hora, no formato da primeira linha', c.includes('pare na hora com a DÚVIDA') && c.includes('`DÚVIDA: <o fato medido'))
  ok('proibido numa fase: node_modules, script de prova, console.log, aplicar parte da instrução', c.includes('node_modules/') && c.includes('script de prova') && c.includes('console.log') && c.includes('aplicar só parte da instrução'))
  ok('as regras de antes que continuam: dependência, commit, .IA, rastro, comentário do porquê, sem code review', c.includes('Nunca altere versão de dependência') && c.includes('Sem commit nem push') && c.includes('não escreve na `.IA`') && c.includes('O repositório não fala da plataforma') && c.includes('Comente o PORQUÊ') && c.includes('Não rode code review'))
  ok('a seção paralela continua no lugar (situacional do executor)', md.includes('### Quando você é uma fase PARALELA') && md.indexOf('### Quando você é uma fase PARALELA') > i)
  ok('o "pode ser um pedido avulso (investigar…)" saiu', !c.includes('Pode ser um pedido avulso (investigar'))
}

console.log('\n(5) 08/11 manhã — o plano em partes, a suíte pela plataforma e o esforço do revisor')
{
  const F = await import(pathToFileURL((() => { const o = join(dir, 'fechamento.mjs'); buildSync({ entryPoints: ['src/main/agentes/ferramentas-fechamento.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' }); return o })()).href)
  const D = await import(pathToFileURL((() => { const o = join(dir, 'descricoes.mjs'); buildSync({ entryPoints: ['src/main/agentes/descricoes.ts'], bundle: true, format: 'esm', platform: 'node', outfile: o, logLevel: 'error' }); return o })()).href)
  ok('o revisor (final e de fundo) roda com esforço médio', D.TETOS_DOS_AGENTES.esforcoDoRevisor === 'medium')

  // o rascunho do plano
  const pasta = mkdtempSync(join(dir, 'rascunho-'))
  ok('sem rascunho: null', L.lerRascunhoDoPlano(pasta) === null)
  const plano = { fases: [{ nome: 'Provar a porta', instrucao: 'x'.repeat(20), teste: 'y'.repeat(20), depende: [], tipo: 'ambiente', repositorio: 'Ctrle7Api' }, { nome: 'Chamadas', instrucao: 'a'.repeat(20), teste: 'b'.repeat(20), depende: [1], comoProvar: 'no preview' }], teste_final: 't'.repeat(20), criterios_aceite: 'c'.repeat(20) }
  L.gravarRascunhoDoPlano(pasta, plano)
  const lido = L.lerRascunhoDoPlano(pasta)
  ok('o definir_fases (gravado ou recusado) deixa o rascunho', lido && lido.fases.length === 2)
  const r = L.aplicarAjustesAoRascunho(lido, { ajustes: [{ numero: 1, repositorio: null }, { numero: 2, repositorio: 'Ctrle7Web', comoProvar: 'no hospedado' }] })
  ok('a recusa da 6.4 corrigida em partes: a fase de ambiente perde o repositorio (null apaga) e a 2 ganha o dela', r.ok && !('repositorio' in r.args.fases[0]) && r.args.fases[1].repositorio === 'Ctrle7Web' && r.args.fases[1].comoProvar === 'no hospedado', JSON.stringify(r))
  ok('...e o resto do plano fica intacto (nome, instrução, teste_final)', r.ok && r.args.fases[1].instrucao === 'a'.repeat(20) && r.args.teste_final === 't'.repeat(20) && r.args.fases[0].tipo === 'ambiente')
  ok('o rascunho no disco não muda com o ajuste (quem grava de novo é o definir_fases, ao passar)', L.lerRascunhoDoPlano(pasta).fases[0].repositorio === 'Ctrle7Api')
  const fora = L.aplicarAjustesAoRascunho(lido, { ajustes: [{ numero: 5, nome: 'zz' }] })
  ok('fase que não existe no rascunho: recusa dizendo quantas há', !fora.ok && fora.motivo.includes('2 fase(s)'), JSON.stringify(fora))
  const tirada = L.aplicarAjustesAoRascunho(lido, { ajustes: [{ numero: 1, remover: true }] })
  ok('remover tira a fase', tirada.ok && tirada.args.fases.length === 1 && tirada.args.fases[0].nome === 'Chamadas')
  ok('tirar todas: recusa', !L.aplicarAjustesAoRascunho(lido, { ajustes: [{ numero: 1, remover: true }, { numero: 2, remover: true }] }).ok)
  ok('sem nada a ajustar: recusa', !L.aplicarAjustesAoRascunho(lido, {}).ok)
  const topo = L.aplicarAjustesAoRascunho(lido, { criterios_aceite: 'novo critério de aceite' })
  ok('campo do plano (criterios_aceite) também se ajusta sozinho', topo.ok && topo.args.criterios_aceite === 'novo critério de aceite' && topo.args.fases.length === 2)
  ok('a dica que vai em toda recusa do definir_fases cita o ajustar_plano', L.DICA_DO_RASCUNHO.includes('ajustar_plano') && L.DICA_DO_RASCUNHO.includes('sem reescrever'))

  // a suíte medida pela plataforma
  const fase = (numero, repositorio, concluidaEmIso, extra = {}) => ({ numero, repositorio, estado: 'ok', concluidaEmIso, arquivosTocados: ['a.ts'], ...extra })
  const base = { suiteDoReview: { estado: 'rodada', texto: '2103', em: '2026-11-08T00:00:00Z' }, fases: [fase(7, 'Ctrle7Web', '2026-11-08T00:22:00Z'), fase(9, 'Ctrle7Web', '2026-11-08T00:53:00Z')] }
  const tem = () => true
  const v = F.reposComSuiteVelha(base, tem)
  ok('as fases 7 e 9 depois do review envelhecem a suíte do Ctrle7Web', v.faltam.length === 1 && v.faltam[0] === 'Ctrle7Web' && v.fases.join() === '7,9', JSON.stringify(v))
  ok('...e o texto antigo continua valendo enquanto ninguém mediu', F.suiteVelhaNoMerge(base, tem)?.includes('anterior às fases 7, 9'))
  const medida = { ...base, suitesMedidas: [{ repositorio: 'Ctrle7Web', em: '2026-11-08T01:07:50Z', comando: 'npm test', codigo: 0, ms: 156000, resumo: '2115 passed' }] }
  ok('a suíte que a plataforma rodou depois da última fase, verde, cobre o repositório', F.reposComSuiteVelha(medida, tem).faltam.length === 0 && F.suiteVelhaNoMerge(medida, tem) === null)
  const vermelha = { ...base, suitesMedidas: [{ ...medida.suitesMedidas[0], codigo: 1 }] }
  ok('vermelha não cobre', F.reposComSuiteVelha(vermelha, tem).faltam.length === 1)
  const antiga = { ...base, suitesMedidas: [{ ...medida.suitesMedidas[0], em: '2026-11-08T00:30:00Z' }] }
  ok('medida antes da última fase de código não cobre', F.reposComSuiteVelha(antiga, tem).faltam.length === 1)
  ok('sem suíte do review rodada não há o que envelhecer', F.reposComSuiteVelha({ ...base, suiteDoReview: undefined }, tem).faltam.length === 0)
}

console.log('\n(6) 08/11 — fase de ambiente (do techlead) que pede chamada autenticada é recusada no plano')
{
  const fase1 = { nome: 'Provar a porta da Api na homologação', tipo: 'ambiente', instrucao: 'Faça 3 chamadas autenticadas (Bearer do usuário Suporte) em /ctrle7/bridge/6.6.0/api/v1/clientes/380/enderecos na homologação e grave as respostas.', teste: 'GET devolve 200 com a lista.' }
  const p1 = L.fasesDeAmbienteComLogin([fase1])
  ok('a fase 1 da 6.4 (Bearer + /api/) é recusada, dizendo que a prova é da QA ou da suíte', p1.length === 1 && p1[0].includes('fase 1') && p1[0].includes('só a QA tem credencial'), JSON.stringify(p1))
  ok('publicação de ambiente sem login passa', L.fasesDeAmbienteComLogin([{ nome: 'Publicar', tipo: 'ambiente', instrucao: 'build, enviar e conferir GET /api/v1/versao responde 200', teste: 'o grep acha o texto' }]).length === 0)
  ok('fase de código que fala de token não é de ambiente: passa', L.fasesDeAmbienteComLogin([{ nome: 'Token', instrucao: 'renove o token de sessão no POST /sessao', teste: 'npm test' }]).length === 0)
  ok('ambiente que fala de credencial sem chamar a API passa (ex.: conferir um arquivo)', L.fasesDeAmbienteComLogin([{ nome: 'Conferir', tipo: 'ambiente', instrucao: 'confira que o arquivo de credencial NÃO foi enviado (ls)', teste: 'ls vazio' }]).length === 0)
}

console.log('\n(7) 08/11 — o Laboratório (comando resumo): a dúvida que a parada forçou a reescrever, e a linha de critério com "alta"')
{
  const I = await import(pathToFileURL((() => { const o = join(dir, 'impasse.mjs'); buildSync({ entryPoints: ['src/main/agentes/impasse.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' }); return o })()).href)
  ok('a resposta real do dev ("Continuo parado na DÚVIDA anterior…") é dúvida', I.relatoDeDuvida('Continuo parado na DÚVIDA anterior e não escrevi os casos de teste. Motivo: git merge-base saiu 1.'))
  ok('"DÚVIDA (repetida):" numa linha do começo também', I.relatoDeDuvida('Não alterei nenhum arquivo.\n\nDÚVIDA (repetida): o fato medido é a saída exit 1; devo trazer o commit?'))
  ok('relato normal com "sem dúvida" em minúsculas não é dúvida', !I.relatoDeDuvida('Fase concluída. Sem dúvida o teste cobre o caso; parei no fim.'))
  ok('"DÚVIDA" lá no fim do relato (não no começo) não conta', !I.relatoDeDuvida('Fiz.\n1\n2\n3\n4\n5\n6\n7\nDÚVIDA: devo?'))

  const A = await import(pathToFileURL((() => { const o = join(dir, 'arquiteta.mjs'); buildSync({ entryPoints: ['src/main/arquiteta.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' }); return o })()).href)
  const veredito = '**Achados:**\n- [endurece] bin/tarefa.js:272 — etiqueta em branco diz undefined.\n- [nit] testar.mjs:4246 — linha de uso sem teste.\n\n**Por critério:**\n- C3 ATENDIDO: :535-536, e o teste "alta 2, media 0, baixa 1".\n- C12 PARCIAL: a suíte passa; o README fica para o fechamento.'
  const achados = A.extrairAchados(veredito, 0)
  ok('o veredito real do review: só o [endurece] e o [nit] — a linha "C3 ATENDIDO … alta 2" não vira [bloqueia]', achados.length === 2 && !achados.some((x) => x.gravidade === 'bloqueia'), JSON.stringify(achados.map((x) => [x.gravidade, x.texto.slice(0, 30)])))
  const conta = A.contarMarcadoresDeNivel(veredito)
  ok('a contagem do juiz também: 0 bloqueia, 1 endurece, 1 nit', conta.bloqueia === 0 && conta.endurece === 1 && conta.nit === 1, JSON.stringify(conta))
  ok('sem marcador, "gravidade alta" ainda vale como bloqueio (compatibilidade)', A.extrairAchados('- o cálculo da taxa erra para 0 — gravidade alta', 0)[0]?.gravidade === 'bloqueia')
  ok('sem marcador, a prioridade "alta" de uma tarefa é só nota', A.extrairAchados('- a tarefa de prioridade alta aparece primeiro', 0)[0]?.gravidade === 'nota')
}

console.log('\n(8) 08/11 — rodada 0 dos vendedores: o vermelho que já existia, a triagem que muda a prova e a medição')
{
  const F = await import(pathToFileURL(join(dir, 'fechamento.mjs')).href)
  const fase = (numero, repositorio, concluidaEmIso, extra = {}) => ({ numero, repositorio, estado: 'ok', concluidaEmIso, arquivosTocados: ['a.php'], ...extra })
  const base = { suiteDoReview: { estado: 'rodada', texto: '1355', em: '2026-11-08T11:58:00Z' }, fases: [fase(7, 'Ctrle7Api', '2026-11-08T12:00:30Z')] }
  const tem = () => true
  const medida = { repositorio: 'Ctrle7Api', em: '2026-11-08T12:07:14Z', comando: 'php artisan test', codigo: 1, ms: 276000, resumo: '1 failed, 1354 passed' }
  const v = F.reposComSuiteVelha(base, tem)
  ok('reposComSuiteVelha devolve a hora da última mudança por repositório', v.ultimas.Ctrle7Api === '2026-11-08T12:00:30Z', JSON.stringify(v))
  ok('vermelha sem o ok do Jean não cobre', F.reposComSuiteVelha({ ...base, suitesMedidas: [medida] }, tem).faltam.length === 1)
  ok('vermelha aceita pelo Jean cobre', F.reposComSuiteVelha({ ...base, suitesMedidas: [{ ...medida, aceitaPeloJean: 'Concluir com o vermelho da base' }] }, tem).faltam.length === 0)
  const medicaoVermelha = fase(8, 'Ctrle7Api', '2026-11-08T12:33:00Z', { medicao: true, testeDaFase: { codigo: 1 } })
  ok('a fase de medição "ok" com a suíte vermelha NÃO cobre mais o repositório', F.reposComSuiteVelha({ ...base, fases: [...base.fases, medicaoVermelha] }, tem).faltam.length === 1)
  const medicaoVerde = fase(8, 'Ctrle7Api', '2026-11-08T12:33:00Z', { medicao: true, testeDaFase: { codigo: 0 } })
  ok('...e a verde cobre, como antes', F.reposComSuiteVelha({ ...base, fases: [...base.fases, medicaoVerde] }, tem).faltam.length === 0)
  ok('suiteJaMedida acha a medida depois da última mudança (não roda de novo)', F.suiteJaMedida({ suitesMedidas: [medida] }, 'Ctrle7Api', v.ultimas.Ctrle7Api)?.em === medida.em)
  ok('...e ignora a medida de antes da última mudança', F.suiteJaMedida({ suitesMedidas: [{ ...medida, em: '2026-11-08T11:59:00Z' }] }, 'Ctrle7Api', v.ultimas.Ctrle7Api) === null)
  ok('...e a de outro repositório', F.suiteJaMedida({ suitesMedidas: [medida] }, 'Ctrle7Web', v.ultimas.Ctrle7Api) === null)
  const perguntas = [
    { resumo: 'antes', resposta: 'Corrigir o Web nesta atividade — uma fase curta', em: '2026-11-08T11:39:45Z' },
    { resumo: 'a suite', resposta: 'Concluir com o vermelho da base — A falha é anterior, fora do escopo.', em: '2026-11-08T12:12:59Z' }
  ]
  ok('a resposta do Jean DEPOIS da medida, com o rótulo citado, aceita o vermelho', F.respostaQueAceitaVermelho(perguntas, medida.em, 'concluir com o vermelho da base')?.startsWith('Concluir'))
  ok('...com aspas e acento diferentes também', !!F.respostaQueAceitaVermelho(perguntas, medida.em, '"Concluir com o vermelho  da base"'))
  ok('a resposta de ANTES da medida não aceita', F.respostaQueAceitaVermelho(perguntas, '2026-11-08T12:20:00Z', 'Concluir com o vermelho da base') === null)
  ok('trecho que o Jean não disse não aceita', F.respostaQueAceitaVermelho(perguntas, medida.em, 'pode concluir sem a suíte') === null)
  ok('trecho curto demais não aceita', F.respostaQueAceitaVermelho(perguntas, medida.em, 'base') === null)
  ok('resposta antiga, sem hora gravada, não aceita', F.respostaQueAceitaVermelho([{ resumo: 'x', resposta: 'Concluir com o vermelho da base' }], medida.em, 'Concluir com o vermelho da base') === null)

  const T = await import(pathToFileURL((() => { const o = join(dir, 'triagem.mjs'); buildSync({ entryPoints: ['src/main/agentes/ferramentas-triagem.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' }); return o })()).href)
  const pasta = mkdtempSync(join(DIST_TESTE, 'spec-0811-'))
  const spec = {
    tipo: 'desenvolvimento', porte: 'medio', objetivo: 'Vendedores pela api/v1', dentro: ['a troca'], fora: ['o 2.3'], decisoes: [],
    criterios: [{ id: 'C1', texto: 'a porta', provaPor: 'api' }, { id: 'C2', texto: 'a Nova OS lista', provaPor: 'tela' }, { id: 'C3', texto: 'a Api devolve', provaPor: 'api' }],
    contrato: { muda: false }, decidiSozinha: [], aprovadaEm: '2026-11-08T11:36:32Z'
  }
  writeFileSync(join(pasta, 'spec.json'), JSON.stringify(spec))
  const r = T.provarPeloCodigo(pasta, ['c2', 'C3'])
  const depois = JSON.parse(readFileSync(join(pasta, 'spec.json'), 'utf8'))
  ok('provarPeloCodigo troca o provaPor de C2 e C3 para codigo e deixa o C1', r.ok && depois.criterios.map((c) => c.provaPor).join() === 'api,codigo,codigo', JSON.stringify(r.ok ? depois.criterios : r))
  const r2 = T.provarPeloCodigo(pasta, ['C9'])
  ok('...e recusa critério que a SPEC não tem, sem gravar nada', !r2.ok && r2.erro.includes('C9'), JSON.stringify(r2))

  const Q = await import(pathToFileURL((() => { const o = join(dir, 'qa.mjs'); buildSync({ entryPoints: ['src/main/agentes/ferramentas-qa.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' }); return o })()).href)
  const anterior = { rodada: 1, criterios: [{ id: 'C2', resultado: 'falhou', prova: 'provas/tela-1', oQueVi: 'demo' }, { id: 'C3', resultado: 'falhou', prova: 'provas/tela-2' }, { id: 'C4', resultado: 'nao-provado' }] }
  const h = Q.herdarDaRodadaAnterior(anterior, [{ id: 'C4', resultado: 'passou', prova: 'provas/tela-3', como: 'abriu a OS' }], ['C1', 'C2', 'C3', 'C4'], ['C2', 'C3'])
  ok('rodada 2: C2 e C3 passados ao código não são exigidos de novo', h.ok, JSON.stringify(h))
  ok('...e não herdam a falha (viram nao-testavel-aqui com o porquê)', h.ok && h.criterios.filter((c) => c.id === 'C2' || c.id === 'C3').every((c) => c.resultado === 'nao-testavel-aqui' && /triagem/.test(c.porque)), JSON.stringify(h.ok && h.criterios))
  const h2 = Q.herdarDaRodadaAnterior(anterior, [{ id: 'C4', resultado: 'passou', prova: 'provas/tela-3', como: 'abriu' }], ['C1', 'C2', 'C3', 'C4'])
  ok('sem a troca, C2 que falhou e não veio continua recusado', !h2.ok && h2.texto.includes('C2 falhou'))

  const M = await import(pathToFileURL(join(process.cwd(), 'scripts', 'medir-atividade.mjs')).href)
  const provas = join(pasta, 'provas')
  mkdirSync(join(provas, 'tela-20261108-085139'), { recursive: true })
  mkdirSync(join(provas, 'tela-20261108-085117'), { recursive: true })
  writeFileSync(join(provas, 'tela-20261108-085139', 'respostas-api.json'), '[]')
  ok('medir: a prova de tela com respostas-api.json é achada', M.provasDeTelaComApi(provas).join() === 'tela-20261108-085139')
  ok('medir: sem pasta de provas, lista vazia', M.provasDeTelaComApi(join(pasta, 'nao-ha')).length === 0)
}

// (9) Rodada 1 da rein-vendedores (08/11): a QA provou no teste05 (código publicado) com o preview de pé; e o preview.json passa env.
{
  console.log('\n(9) prova fora do preview e env do preview.json')
  const Q = await import(pathToFileURL((() => { const o = join(dir, 'qa9.mjs'); buildSync({ entryPoints: ['src/main/agentes/ferramentas-qa.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' }); return o })()).href)
  const pasta = mkdtempSync(join(DIST_TESTE, 'preview-0811-'))
  const slug = 'rein-2026-11-08-vendedores-teste-1'
  const prev = { url: `http://127.0.0.1:47840/preview/${slug}/` }
  const gravar = (rel, nome, conteudo) => { mkdirSync(join(pasta, rel), { recursive: true }); writeFileSync(join(pasta, rel, nome), JSON.stringify(conteudo)) }
  gravar('provas/tela-1', 'passos.json', { passos: [{ acao: 'abrir', url: 'https://cdn.rein.net.br/ctrle7/6.6.0/os?os=nova' }, { acao: 'esperar', ms: 1 }] })
  gravar('provas/tela-2', 'passos.json', { passos: [{ acao: 'abrir', url: `http://127.0.0.1:47840/preview/${slug}/os?os=nova` }] })
  gravar('provas/qa/1', 'origem.json', { url: 'https://cdn.rein.net.br/ctrle7/6.6.0/os?os=20' })
  gravar('provas/qa/2', 'requisicao.json', { metodo: 'GET', url: `http://127.0.0.1:47840/preview/${slug}/api/v1/vendedores` })
  mkdirSync(join(pasta, 'provas/tela-3'), { recursive: true })
  ok('urlDaProva lê o 1º abrir do passos.json', Q.urlDaProva(pasta, 'provas/tela-1') === 'https://cdn.rein.net.br/ctrle7/6.6.0/os?os=nova')
  ok('...o origem.json do ver_tela e o requisicao.json do chamar_api', Q.urlDaProva(pasta, 'provas/qa/1')?.endsWith('os=20') && Q.urlDaProva(pasta, 'provas/qa/2')?.includes('/preview/'))
  ok('...e null quando a pasta não diz', Q.urlDaProva(pasta, 'provas/tela-3') === null)
  const provaPor = (id) => ({ C1: 'api', C2: 'tela', C3: 'tela', C4: 'tela', C5: 'codigo' })[id]
  const fora = Q.criteriosProvadosForaDoPreview(pasta, [
    { id: 'C1', resultado: 'passou', prova: 'provas/qa/2' },
    { id: 'C2', resultado: 'passou', prova: 'provas/tela-1' },
    { id: 'C3', resultado: 'passou', prova: 'provas/tela-1, provas/tela-2' },
    { id: 'C4', resultado: 'nao-provado' },
    { id: 'C5', resultado: 'passou', prova: 'provas/qa/1' }
  ], prev, provaPor)
  ok('só o C2 (todas as provas no teste05) é apontado, com o host', fora.length === 1 && fora[0].id === 'C2' && fora[0].hosts.join() === 'cdn.rein.net.br', JSON.stringify(fora))
  ok('prova sem URL não é recusada', Q.criteriosProvadosForaDoPreview(pasta, [{ id: 'C2', resultado: 'passou', prova: 'provas/tela-3' }], prev, provaPor).length === 0)

  const P = await import(pathToFileURL((() => { const o = join(dir, 'preview.mjs'); buildSync({ entryPoints: ['src/main/preview.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' }); return o })()).href)
  const projeto = mkdtempSync(join(DIST_TESTE, 'projeto-0811-'))
  mkdirSync(join(projeto, '.IA', 'environment'), { recursive: true })
  writeFileSync(join(projeto, '.IA', 'environment', 'preview.json'), JSON.stringify({ repositorio: 'Ctrle7Web', comando: 'npm run preview:atividade', env: { PREVIEW_FONTE: 'ctrle', minusculo: 'x', NUMERO: 3 } }))
  const cfg = P.lerConfigPreview(projeto)
  ok('preview.json: env com nome em maiúsculas e valor texto passa; o resto cai', JSON.stringify(cfg.env) === '{"PREVIEW_FONTE":"ctrle"}', JSON.stringify(cfg))
}

console.log(`\n${total - falhas}/${total} ok`)
process.exit(falhas ? 1 : 0)
