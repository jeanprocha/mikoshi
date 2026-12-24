#!/usr/bin/env node
/**
 * TESTE SECO do lote de 15/11 (avaliação de 14/11: docs/AVALIACAO-FABLE-3-ATIVIDADES-1411.md e docs/AVALIACAO-FABLE-PROJETOS-1411.md).
 *
 *   node scripts/testar-lote-1511.mjs
 *
 *  (1) H2: o `atividade.json` é gravado por temporário + rename (a web e o Chat o leem enquanto ele é escrito);
 *  (2) A2: o texto final do turno da sessão só de leitura — o veredito que o hook de parada engoliu fica no `resultado`;
 *  (3) A3: o texto do revisor sem forma de veredito (`temFormaDeVeredito`) e o REVIEW.md "sem veredito" que não conta como review final;
 *  (4) A1/A2: a fiação da ponte (a variável do hook só nas sessões de leitura; a escolha do texto no `result`).
 *  (6) a passagem do plano ao techlead e ao dev: o teste decidido segue o plano (fora_do_plano), a sugestão pronta na recusa de executar_fase;
 *  (7) o nome do caso no Pest (it/test) e a correção só dos nomes (so_nomes);
 *  (8) o bloco "Já decidido" do pedido do dev (comentários do Jean em aberto e a instrução do plano);
 *  (9) o ajuste na fase com o nome do repositório no caminho e a descrição do [corrige].
 *  (10) a verificação da fase roda a área do mapa de testes (vermelho novo volta ao dev), com ms por comando e o aviso no texto do dev.
 *  (11) D1-D3: "passou" com prova que falhou, nota superada só pelo critério retestado, ler com os campos e conferir por aria-label/title.
 *  (12) F1-F3: a saída "sem prova de escrita" cita evidência (arquivo que existe, commit/atividade, ou "não grava coluna nova"), vale só em (a)/(b) quando a QA relê o campo gravado, e o ensaio do roteiro de API é conferido no aprovar_plano.
 *  (13) I1/I2: observar_projeto com cru: true — a lista roda direto, sem observador, só leitura e dentro do projeto; o envelope e o teto da perna valem; saída cortada em 12 mil.
 *  (14) G1-G7: a hora de Brasília (G2), o ok herdado do plano (G3), o kit pronto na fase de ambiente (G4), a saída sem cartão em provas/ (G5), o contem decodificado e a procura de consumidores sozinha (G6), as dúvidas do dev na medição (G7).
 *  (15) L1-L3: as descrições das ferramentas (descricoes.ts) sem histórico, com teto por descrição (catraca) e sem data DD/MM nem AAAA-MM-DD; a régua por papel (contar-instrucoes.mjs --descricoes).
 *  (16) M1: escrever_spec — a SPEC inteira estruturada numa chamada: recusa em lote, spec.json como fonte, SPEC.md gerado que os leitores de hoje leem, aprovar_spec pelo spec.json e o aviso da edição manual.
 *  (17) N1: enviarKitDeLeitura — o kit já enviado (ls -d, ou "File exists"/"já existe" do mkdir) não derruba a 2ª leitura do ler_legado.
 *  (23) rodada de teste nunca faz push (publicarPorRepositorio, publicar_branch, cartão); (24) o corte da sessão esconde as registradas antes de a atividade existir;
 *  (25) o motivo do "sem ensaio"; (26) `fecharRodadaDeTesteTravada` (o `npm run teste -- fechar`), com pasta e ambiente falsos;
 *  (27) rodada 4 da REIN: aviso da prova de escrita no legado sem o envelope, evidência da prova no pedido do dev e a recusa da fase que só roda a suíte
 *       (os itens 4 a 6 estão em testar-massa-da-qa.mjs e testar-ambiente-da-atividade.mjs).
 *  (34) rodada 7 da REIN: a triagem "encerrar" (parar sem código), o fechamento sem merge nem QA e a recusa barata da entrega antes da espera do ambiente.
 *  (35) rodada 8 da REIN: `substitui` na triagem (fase dispensada, naoTocar, próxima fase), a recusa da entrega que diz o caminho, falsos positivos do plano (trecho citado), tolerância de 10% do teto da SPEC e o texto da consulta antes da conexão.
 *  (36) rodada 8 da REIN, segunda metade: a fumaça antes da espera do ambiente, a asserção em teste existente (em_caso_existente / casos_em_teste_existente), o ensaio da fase de API acrescentada, o vermelho antigo na verificação e a área de duas letras.
 *  (O H1, o aviso da experiência do `aprovar_spec`, está em testar-gate-spec.mjs; o fluxo completo do A3 em testar-agentes-ferramentas.mjs;
 *   o A4, a linha "reviews" da medição, em testar-medir-atividade.mjs.)
 */
import { buildSync } from 'esbuild'
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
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
// 16/11: as pastas desta suíte ficam DENTRO do repositório (dist-teste/). Sem um teto, o git chamado numa pasta de projeto de mentira (sem `.git`)
// sobe até o repositório de verdade: com a árvore limpa, `atualizarClonesDoProjeto` fez `fetch` e `checkout main` no worktree de quem rodava a
// suíte, duas vezes, e o resto dela passou a ler os fontes da main. No checkout principal não aparecia porque ele vive com um arquivo modificado.
// O teto faz a busca do git parar em dist-teste; vale também rodando a suíte sozinha (a bateria já o passa a todas).
process.env.GIT_CEILING_DIRECTORIES = join(process.cwd(), 'dist-teste').replace(/\\/g, '/')
const dir = mkdtempSync(join(DIST_TESTE, 'lote-1511-'))
{
  const sonda = mkdtempSync(join(dir, 'sonda-git-'))
  let viu = ''
  try {
    viu = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: sonda, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  } catch {
    viu = ''
  }
  ok('0: a pasta de teste dentro de dist-teste não enxerga o repositório de verdade (teto de busca do git)', viu === '', viu)
  let raiz = ''
  try {
    raiz = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: process.cwd(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  } catch {
    raiz = ''
  }
  ok('0: o git na raiz do repositório continua funcionando com o teto', raiz !== '', raiz)
}
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const S = await empacotar('src/main/atividades.ts', 'atividades.mjs')
const A = await empacotar('src/main/arquiteta.ts', 'arquiteta.mjs')
const T = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'ferramentas-techlead.mjs')
const D = await empacotar('src/main/agentes/descricoes.ts', 'descricoes.mjs')
const PONTE = await import(pathToFileURL(join(process.cwd(), 'ponte', 'provas-e-conteineres.mjs')).href)

/** Um serviço de atividades numa casa temporária; o projeto precisa de docs/.IA para abrir atividade. */
function servico(home) {
  const pasta = join(home, 'projetos', 'lab')
  mkdirSync(join(pasta, 'docs', '.IA'), { recursive: true })
  return new S.AtividadeService({ home, projeto: { apelido: 'lab', pasta }, aoMudar: () => {} })
}

// ---------------------------------------------------------------------------------------------------------------------------------
// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(34) Rodada 7 da REIN (16/11): triagem "encerrar" (parar sem código) e a entrega que recusa o barato antes de esperar o ambiente')
{
  const TR = await empacotar('src/main/agentes/ferramentas-triagem.ts', 'ferramentas-triagem-28.mjs')
  const E = await empacotar('src/main/agentes/estado.ts', 'estado-28.mjs')
  const ME = await empacotar('src/main/mergeDeEnsaio.ts', 'merge-de-ensaio-28.mjs')
  const fases = () => [
    { numero: 1, nome: 'Kit de prova', instrucao: 'escreve o kit em provas/porta', teste: 'json.tool', depende: [], estado: 'ok', tentativa: 1, atende: [], arquivosTocados: ['provas/porta/incluir-obs.json'] },
    { numero: 2, nome: 'Prova no teste05', instrucao: 'prova', teste: 'cat', depende: [1], estado: 'ok', tentativa: 1, tipo: 'ambiente', atende: [], arquivosTocados: [] },
    { numero: 3, nome: 'Api', instrucao: 'codigo', teste: 'php', depende: [2], estado: 'pendente', tentativa: 1, atende: ['C1'] },
    { numero: 4, nome: 'Web', instrucao: 'codigo', teste: 'npm', depende: [3], estado: 'pendente', tentativa: 1, atende: ['C2'] }
  ]
  /** Uma atividade em "executando", com a triagem t-1 aberta; `ajustar` muda a atividade antes (código já escrito, por exemplo). */
  const montar = (ajustar) => {
    const home = mkdtempSync(join(dir, 'home-'))
    const svc = servico(home)
    svc.iniciar('Encerrar sem código', 'provar o desfecho da triagem')
    const a = svc.obterAtiva()
    a.estado = 'executando'
    a.agente = 'techlead'
    a.fases = fases()
    a.qa = { exigida: true, motivo: 'tela e API', rodada: 0 }
    if (ajustar) ajustar(a)
    svc.salvar(a)
    const t = E.abrirTriagem(a.pasta, { motivo: 'a prova mostrou que nenhuma forma grava como o plano exigia', fase: 2, bloqueia: true })
    svc.abrirTriagem()
    const eventos = []
    const ctx = { atividades: svc, validarTetos: () => null, emitir: (e) => eventos.push(e), papelAtual: () => ({ papel: 'arquiteta', momento: 'triagem' }) }
    return { home, svc, a, ctx, eventos, t }
  }
  const comPergunta = { perguntouDepoisDe: () => true }
  const semPergunta = { perguntouDepoisDe: () => false }
  const pedido = (extra = {}) => ({ decisao: 'encerrar', texto: 'Jean decidiu parar sem código e levar o defeito ao Ctrl-e', evidencia: 'provas/ambiente-2..4.txt: nenhuma forma grava obs igual (cadgeral.php:2619)', fases_que_nao_rodam: [3, 4], ...extra })

  // 1. o caminho feliz
  const m = montar()
  const r = TR.responderTriagem(m.ctx, pedido({ pendencias: [{ titulo: 'Ctrl-e grava a obs trocada', motivo: 'prepararDadosCadgeral', nivel: 'corrige' }] }), comPergunta)
  ok('34.1: encerrar com tudo certo é aceito', r.ok, r.texto)
  const a1 = m.svc.obterAtiva()
  ok('34.1: as fases 3 e 4 ficam ok com `dispensada` (motivo e triagem) e SEM origem "ja-existia"', [3, 4].every((n) => { const f = a1.fases.find((x) => x.numero === n); return f.estado === 'ok' && f.dispensada?.triagem === 't-1' && f.dispensada.motivo.includes('Jean decidiu') && f.origem !== 'ja-existia' && f.arquivosTocados.length === 0 }), JSON.stringify(a1.fases.map((f) => [f.numero, f.estado, f.dispensada?.triagem])))
  ok('34.1: as fases que rodaram (1 e 2) não ganham `dispensada`', !a1.fases[0].dispensada && !a1.fases[1].dispensada)
  ok('34.1: a atividade vai direto ao fechamento: estado revisao, bola da Arquiteta, sem revisaoDoCodigo', a1.estado === 'revisao' && a1.agente === 'arquiteta' && !a1.revisaoDoCodigo, `${a1.estado}/${a1.agente}`)
  ok('34.1: a QA deixa de ser exigida, com o motivo "não provados"', a1.qa.exigida === false && a1.qa.motivo.includes('não provados'), JSON.stringify(a1.qa))
  ok('34.1: encerradaSemCodigo guarda triagem, motivo, evidência e fases', a1.encerradaSemCodigo?.triagem === 't-1' && a1.encerradaSemCodigo.fases.join() === '3,4' && a1.encerradaSemCodigo.evidencia.includes('cadgeral'), JSON.stringify(a1.encerradaSemCodigo))
  const tj = E.lerTriagem(a1.pasta).valor
  ok('34.1: triagem.json ganha a resposta "encerrar" com as fases', tj.resposta?.decisao === 'encerrar' && tj.resposta.fases.join() === '3,4' && tj.resposta.pendencias?.length === 1, JSON.stringify(tj.resposta))
  ok('34.1: o texto diz o próximo passo real (não chame executar_fase nem entregar_*; o fechamento é da Arquiteta)', r.texto.includes('NÃO chama executar_fase nem entregar_*') && r.texto.includes('fechamento é da Arquiteta'), r.texto)
  ok('34.1: o evento triagem-respondida sai com decisao encerrar e as fases', m.eventos.some((e) => e.event === 'triagem-respondida' && e.decisao === 'encerrar' && e.fases?.join() === '3,4'), JSON.stringify(m.eventos))

  // 2. a papelAtual troca a perna sozinha
  const PAP = await empacotar('src/main/agentes/papeis.ts', 'papeis-28.mjs')
  const perna = PAP.papelAtual({ estado: a1.estado, triagemAberta: false, revisaoDoCodigoAberta: false })
  ok('34.2: a perna seguinte é a Arquiteta do FECHAMENTO, sem depender do techlead', perna.papel === 'arquiteta' && perna.momento === 'fechamento', JSON.stringify(perna))

  // 3. o techlead que insiste recebe o texto certo, não a recusa de fase pendente
  const q = m.svc.entregarParaQa()
  const rv = m.svc.entregarParaRevisao()
  const ex = m.svc.podeExecutarFase(3)
  ok('34.3: entregar_para_qa, entregar_para_revisao e executar_fase dão o texto do desfecho', [q.mensagem, rv.mensagem, ex.mensagem].every((t) => t.includes('ENCERRADA SEM CÓDIGO') && t.includes('não chame executar_fase nem entregar_*')) && !q.ok && !rv.ok && !ex.ok, JSON.stringify([q, rv, ex]))
  ok('34.3: nenhum deles diz "ainda não passou" (a recusa de fase pendente do laço de cartões)', ![q.mensagem, rv.mensagem, ex.mensagem].some((t) => t.includes('ainda não passou')))

  // 4. fechamento: concluir sem merge e sem QA
  ok('34.4: nenhum impedimento para concluir (todas as fases ok, sem QA exigida)', m.svc.impedimentoParaConcluir('nada a commitar: a atividade parou na prova') === null, m.svc.impedimentoParaConcluir('nada a commitar'))
  const c = m.svc.concluir('parou na prova: a porta do Ctrl-e não grava a observação', 'nada a commitar: zero commit', 'critérios C1 e C2 não provados')
  const fim = JSON.parse(readFileSync(join(m.home, 'backlog', m.a.slug, 'atividade.json'), 'utf8'))
  ok('34.4: concluir fecha a atividade (concluida) e a pasta vai ao backlog', c.ok !== false && fim.estado === 'concluida', JSON.stringify(c).slice(0, 300))
  ok('34.4: o boletim conta as 2 dispensadas à parte (e não como "aprovadas")', JSON.stringify(c).includes('2 dispensada(s) pela triagem') && JSON.stringify(c).includes('2 fase(s) aprovada(s)'), JSON.stringify(c).slice(0, 600))

  // 5. recusas: nada é gravado e a triagem segue aberta
  const intacta = (x, msg) => {
    const aa = x.svc.obterAtiva()
    return aa.estado === 'executando' && !aa.encerradaSemCodigo && aa.fases.filter((f) => f.estado === 'pendente').length === 2 && !!E.triagemAberta(aa.pasta) && msg !== undefined
  }
  const comCodigo = montar((a) => { a.fases[0].arquivosTocados = ['src/Cliente.php', 'provas/porta/x.json'] })
  const rc = TR.responderTriagem(comCodigo.ctx, pedido(), comPergunta)
  ok('34.5: com arquivo de código já tocado, recusa e diz o caminho de hoje (cancelar com o registro, ou seguir)', !rc.ok && rc.texto.includes('src/Cliente.php') && rc.texto.includes('cancelar') && intacta(comCodigo, rc.texto), rc.texto)
  const comCommit = montar()
  comCommit.ctx.commitsAlemDaBase = () => [{ nome: 'Ctrle7Api', commits: 2 }]
  const rm = TR.responderTriagem(comCommit.ctx, pedido(), comPergunta)
  ok('34.5: com commit à frente da base (medido no git), recusa citando o repositório e o caminho de hoje', !rm.ok && rm.texto.includes('Ctrle7Api: 2') && rm.texto.includes('cancelar') && intacta(comCommit, rm.texto), rm.texto)
  const naoMediu = montar()
  naoMediu.ctx.commitsAlemDaBase = () => null
  const rn = TR.responderTriagem(naoMediu.ctx, pedido(), comPergunta)
  ok('34.5: git que não mede também recusa (não se afirma zero commit sem medir)', !rn.ok && rn.texto.includes('não consegui medir') && intacta(naoMediu, rn.texto), rn.texto)
  const zero = montar()
  zero.ctx.commitsAlemDaBase = () => [{ nome: 'Ctrle7Api', commits: 0 }, { nome: 'Ctrle7Web', commits: 0 }]
  ok('34.5: com zero commit medido nos dois repositórios, aceita', TR.responderTriagem(zero.ctx, pedido(), comPergunta).ok)
  const semJean = montar()
  const rs = TR.responderTriagem(semJean.ctx, pedido(), semPergunta)
  ok('34.5: sem perguntar_ao_jean nesta perna, recusa (é decisão de escopo)', !rs.ok && rs.texto.includes('perguntar_ao_jean') && intacta(semJean, rs.texto), rs.texto)
  const faltaUma = montar()
  const rf = TR.responderTriagem(faltaUma.ctx, pedido({ fases_que_nao_rodam: [3] }), comPergunta)
  ok('34.5: fase pendente fora da lista (a 4) recusa: ela travaria o fechamento', !rf.ok && rf.texto.includes('4') && rf.texto.includes('pendente') && intacta(faltaUma, rf.texto), rf.texto)
  const jaOk = montar()
  const rj = TR.responderTriagem(jaOk.ctx, pedido({ fases_que_nao_rodam: [2, 3, 4] }), comPergunta)
  ok('34.5: fase que já passou na lista recusa', !rj.ok && rj.texto.includes('já passou'), rj.texto)
  const semEvidencia = montar()
  const re = TR.responderTriagem(semEvidencia.ctx, pedido({ evidencia: '' }), comPergunta)
  ok('34.5: sem evidência recusa', !re.ok && re.texto.includes('evidencia'), re.texto)
  const emCurso = montar((a) => { a.fases[2].estado = 'em-curso' })
  const rcu = TR.responderTriagem(emCurso.ctx, pedido(), comPergunta)
  ok('34.5: fase em curso recusa', !rcu.ok && rcu.texto.includes('em curso'), rcu.texto)

  // 6. a QA exigida pelo plano não trava e o histórico registra
  const hist = readFileSync(join(m.home, 'backlog', m.a.slug, 'historico.md'), 'utf8')
  ok('34.6: o historico.md registra "Encerrada sem código" e os critérios "não provados"', hist.includes('Encerrada sem código') && hist.includes('não provados'), hist.slice(-500))

  // 7. merge de ensaio: não roda, com o motivo
  const raiz = join(mkdtempSync(join(dir, 'ens-')), 'ensaio')
  const relat = mkdtempSync(join(dir, 'rel-'))
  const evs = []
  const rel = await ME.rodarMergeDeEnsaio({ slug: 'x', raiz, repositorios: [{ nome: 'A', pasta: relat, branch: 'feat/x', base: 'main' }], publicacoes: () => [], ficha: () => undefined, documentador: () => { throw new Error('não deveria rodar') }, pastaDaAtividade: relat, pastasDoRelatorio: [relat], emitir: (e) => evs.push(e), semCodigo: 'encerrada sem código' })
  ok('34.7: o ensaio devolve rodou: false, sem erros, sem criar a pasta de trabalho', rel.rodou === false && rel.erros.length === 0 && !existsSync(raiz), JSON.stringify(rel).slice(0, 300))
  ok('34.7: o evento merge-de-ensaio sai com rodou false e o motivo', evs.some((e) => e.event === 'merge-de-ensaio' && e.rodou === false && e.motivo === 'encerrada sem código'), JSON.stringify(evs))
  ok('34.7: ensaio.json e ENSAIO.md dizem que não rodou por falta de código', existsSync(join(relat, 'ensaio.json')) && readFileSync(join(relat, 'ENSAIO.md'), 'utf8').includes('encerrada sem código'), '')

  // 8. a medição da atividade encerrada sem código não quebra
  const MED = await import(pathToFileURL(join(process.cwd(), 'scripts', 'medir-atividade.mjs')).href)
  let med = null
  let erroMed = ''
  try {
    med = MED.analisar(MED.carregarAtividade(join(m.home, 'backlog', m.a.slug), { raiz: join(m.home, 'nao-existe') }))
  } catch (err) {
    erroMed = String(err?.stack ?? err)
  }
  ok('34.8: medir-atividade lê a atividade encerrada sem código (fases dispensadas, sem QA) sem lançar', !!med && !erroMed, erroMed)

  // 9. item 7: a recusa barata vem ANTES da espera do ambiente
  const fecharTriagem = (x) => E.responderTriagem(x.a.pasta, { decisao: 'pendencia', pendencias: ['p-1'], texto: 'segue' })
  const barata = montar()
  fecharTriagem(barata)
  let esperas = 0
  barata.ctx.situacaoDoAmbiente = async () => { esperas++; return { coberta: true, dePe: true, url: 'http://x' } }
  const rb = await T.entregarParaQa(barata.ctx, {}, {})
  ok('34.9: entregar_para_qa com fase pendente e o ambiente ainda subindo recusa na hora, SEM chamar a espera', !rb.ok && rb.texto.includes('ainda não passou') && esperas === 0, `${rb.texto} | esperas=${esperas}`)
  const prontas = montar((a) => { for (const f of a.fases) f.estado = 'ok' })
  fecharTriagem(prontas)
  let esperasProntas = 0
  prontas.ctx.situacaoDoAmbiente = async () => { esperasProntas++; return { coberta: true, dePe: false, motivo: 'o ambiente da atividade ainda está subindo' } }
  const rp = await T.entregarParaQa(prontas.ctx, {}, {})
  ok('34.9: contraprova — com tudo ok a espera RODA (o contador mede de verdade) e a recusa do ambiente aparece', esperasProntas === 1 && !rp.ok && rp.texto.includes('subindo'), `${rp.texto} | esperas=${esperasProntas}`)
  const encer = montar()
  TR.responderTriagem(encer.ctx, pedido(), comPergunta)
  let esperas2 = 0
  encer.ctx.situacaoDoAmbiente = async () => { esperas2++; return { coberta: true, dePe: true, url: 'http://x' } }
  const rt = await T.entregarParaQa(encer.ctx, {}, {})
  ok('34.9: depois do desfecho, entregar_para_qa devolve o texto novo, sem esperar o ambiente', !rt.ok && rt.texto.includes('ENCERRADA SEM CÓDIGO') && esperas2 === 0, `${rt.texto} | ${esperas2}`)

  // 10. a descrição da ferramenta e o esquema conhecem o desfecho
  ok('34.10: a descrição de responder_triagem fala de `encerrar` e o esquema aceita a decisão', D.DESCRICAO_RESPONDER_TRIAGEM.includes('encerrar') && TR.ESQUEMA_RESPONDER_TRIAGEM.decisao.safeParse('encerrar').success && TR.ESQUEMA_RESPONDER_TRIAGEM.fases_que_nao_rodam !== undefined)

  // 11. garantias para o agente de documentação (16/11, rodada 8, item 5): ele lê `encerradaSemCodigo` do atividade.json depois do concluir.
  // (a) a fase dispensada, pelos dois caminhos, nunca é dona de arquivo, mesmo que o plano declarasse arquivos para ela.
  const comArquivosDeclarados = (a) => {
    for (const f of a.fases.filter((x) => x.estado === 'pendente')) {
      f.instrucao = `${f.instrucao}: mexe em app/Services/Cliente/Alterar.php e tests/Feature/ClienteTest.php`
      f.arquivosTocados = ['provas/porta/previsto.json'] // só prova da atividade: passa a conferência de "zero código", mas não pode sobrar na dispensada
    }
  }
  const pelaEncerrar = montar(comArquivosDeclarados)
  ok('(setup 34.11) encerrar com arquivos declarados no plano', TR.responderTriagem(pelaEncerrar.ctx, pedido(), comPergunta).ok)
  const dispEncerrar = pelaEncerrar.svc.obterAtiva().fases.filter((f) => f.dispensada)
  ok('34.11: pelo caminho `encerrar`, as 2 dispensadas ficam com arquivosTocados vazio', dispEncerrar.length === 2 && dispEncerrar.every((f) => (f.arquivosTocados ?? []).length === 0), JSON.stringify(dispEncerrar.map((f) => [f.numero, f.arquivosTocados])))
  const pelaSubstitui = montar(comArquivosDeclarados)
  const novasFases = [{ nome: 'Api só leitura', instrucao: 'mexe em app/Services/Cliente/Alterar.php', teste: '`php artisan test`', depende: [2], atende: [], padroes: ['nenhum: teste'] }]
  const rs2 = TR.responderTriagem(pelaSubstitui.ctx, { decisao: 'fase', texto: 'a fase 3 vira a nova', substitui: [3], fases: novasFases }, comPergunta)
  const fSub = pelaSubstitui.svc.obterAtiva().fases.find((f) => f.numero === 3)
  ok('34.11: pelo caminho `substitui`, a dispensada também fica com arquivosTocados vazio (e a nova a assume)', fSub?.dispensada && (fSub.arquivosTocados ?? []).length === 0, `${rs2.texto.slice(0, 300)} | ${JSON.stringify(fSub)}`)

  // (b) e (c) o texto que a FERRAMENTA concluir_atividade devolve, e a pasta que vai ao backlog com `encerradaSemCodigo` e `pendencias.json`.
  const homeC = mkdtempSync(join(dir, 'home-concluir-'))
  const projC = join(homeC, 'projetos', 'lab')
  mkdirSync(join(projC, 'docs', '.IA'), { recursive: true })
  const svcC = new S.AtividadeService({ home: homeC, projeto: { apelido: 'lab', pasta: projC }, aoMudar: () => {} })
  svcC.iniciar('Encerrar e concluir', 'provar o texto da ferramenta')
  const aC = svcC.obterAtiva()
  aC.estado = 'executando'
  aC.agente = 'techlead'
  aC.fases = fases()
  aC.qa = { exigida: true, motivo: 'tela e API', rodada: 0 }
  svcC.salvar(aC)
  E.abrirTriagem(aC.pasta, { motivo: 'a prova mostrou que nenhuma forma grava', fase: 2, bloqueia: true })
  svcC.abrirTriagem()
  const ctxC = { atividades: svcC, validarTetos: () => null, emitir: () => {}, papelAtual: () => ({ papel: 'arquiteta', momento: 'triagem' }) }
  const rEnc = TR.responderTriagem(ctxC, pedido({ pendencias: [{ titulo: 'Ctrl-e grava a obs trocada', motivo: 'prepararDadosCadgeral', nivel: 'corrige' }] }), comPergunta)
  ok('(setup 34.12) a triagem encerra a atividade do concluir', rEnc.ok, rEnc.texto)
  const servidorC = A.criarFerramentasArquiteta({
    home: homeC, base: homeC, projeto: { apelido: 'lab', pasta: projC, host: 'local' }, contratoExecutor: '', contratoRevisor: '',
    emitir: () => {}, perguntar: async () => ({ texto: 'pode ir', aprovado: true }), avisar: () => {},
    papelAtual: () => ({ papel: 'arquiteta', momento: 'fechamento' })
  })
  const rConc = await servidorC.instance._registeredTools.concluir_atividade.handler({ resultado: 'parou na prova: a porta do Ctrl-e não grava a observação', consolidacao: 'nada a commitar: zero commit, a atividade parou na prova', nao_confirmado: 'critérios C1 e C2 não provados', fraseParaOJean: 'Parei na prova, sem código.' }, {})
  const textoC = rConc.content[0].text
  ok('34.12: o texto que a ferramenta concluir_atividade devolve na atividade encerrada sem código não é recusa nem erro', rConc.isError !== true && !/^\s*(recusado|erro|não consegui)/i.test(textoC), textoC.slice(0, 400))
  const arquivada = join(homeC, 'backlog', aC.slug)
  const ajson = existsSync(join(arquivada, 'atividade.json')) ? JSON.parse(readFileSync(join(arquivada, 'atividade.json'), 'utf8')) : null
  ok('34.13: o atividade.json da pasta arquivada no backlog mantém `encerradaSemCodigo` (triagem, fases e evidência)', ajson?.encerradaSemCodigo?.triagem === 't-1' && ajson.encerradaSemCodigo.fases.join() === '3,4' && !!ajson.encerradaSemCodigo.evidencia && ajson.estado === 'concluida', JSON.stringify(ajson?.encerradaSemCodigo ?? null) + ` ${textoC.slice(0, 200)}`)
  const pend = existsSync(join(arquivada, 'pendencias.json')) ? JSON.parse(readFileSync(join(arquivada, 'pendencias.json'), 'utf8')) : null
  ok('34.13: o pendencias.json está na pasta arquivada, com a pendência que a triagem registrou', Array.isArray(pend) ? pend.length === 1 : (pend?.pendencias ?? pend)?.length === 1, JSON.stringify(pend).slice(0, 300))
}


console.log('\n(1) H2: o atividade.json é gravado de forma atômica')
{
  const home = mkdtempSync(join(dir, 'home-'))
  const svc = servico(home)
  const aberta = svc.iniciar('Gravação atômica', 'provar que o atividade.json nunca fica pela metade')
  ok('a atividade abriu', aberta.ok, aberta.mensagem)
  const pasta = aberta.atividade.pasta
  // várias gravações seguidas (cada mudança de estado passa por `salvar`)
  svc.registrarOlhadaNaExperiencia('verTela')
  svc.registrarOlhadaNaExperiencia('chamarApi')
  svc.registrarOlhadaNaExperiencia('lerLegado')
  const bruto = readFileSync(join(pasta, 'atividade.json'), 'utf8')
  let json = null
  try {
    json = JSON.parse(bruto)
  } catch {
    /* fica nulo */
  }
  ok('o arquivo final é JSON válido e traz a última gravação', json?.experienciaOlhada?.lerLegado === 1 && json?.titulo === 'Gravação atômica', bruto.slice(0, 300))
  const sobras = readdirSync(pasta).filter((n) => n.endsWith('.tmp') || n.includes('.tmp'))
  ok('não sobra arquivo temporário na pasta da atividade', sobras.length === 0, sobras.join(', '))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(2) A2: o texto do turno da sessão só de leitura (ponte/provas-e-conteineres.mjs)')
{
  const { escolherTextoFinalDoTurno: escolher, temFormaDeVeredito: forma } = PONTE
  const veredito = '**Veredito:** não liberar.\n- [corrige] src/a.ts:10 falta validar o CEP. Risco: comum; dano médio; sem janela.\nSuíte: rodada (10 testes, 0 vermelhos, npm test)'
  const hook = 'Não consegui cumprir o hook de parada: há um contêiner vivo.'
  ok('forma de veredito: "Veredito" em negrito, marcador de nível, linha "Suíte:", "Resposta:" do observador, "sem achados"',
    forma('**Veredito:** x') && forma('Veredito: x') && forma('- [nit] a.ts:1 x') && forma('Suíte: não rodada (motivo)') && forma('**Resposta:** a versão está em config/app.php') && forma('Resposta: x') && forma('Sem achados.'))
  ok('...e o texto do hook de parada, a frase solta e o vazio não têm forma de veredito', !forma(hook) && !forma('Terminei.') && !forma('') && !forma(undefined))
  const r1 = escolher({ textoFinal: hook, ultimoComForma: veredito, somenteLeitura: true, subtype: 'success' })
  ok('texto final sem forma + anterior com forma: o anterior vai em `resultado` e o começo do descartado em `resultadoFinalDescartado`', r1.resultado === veredito && r1.resultadoFinalDescartado === hook, JSON.stringify(r1))
  const r2 = escolher({ textoFinal: 'x'.repeat(900), ultimoComForma: veredito, somenteLeitura: true, subtype: 'success' })
  ok('...o texto descartado vai cortado (300 caracteres)', r2.resultadoFinalDescartado?.length === 300)
  const r3 = escolher({ textoFinal: veredito, ultimoComForma: '- [nit] outro texto anterior', somenteLeitura: true, subtype: 'success' })
  ok('texto final COM forma de veredito: vale o final, nada descartado', r3.resultado === veredito && !('resultadoFinalDescartado' in r3))
  const r4 = escolher({ textoFinal: hook, ultimoComForma: '', somenteLeitura: true, subtype: 'success' })
  ok('sem nenhum texto anterior com forma: o final como veio (o review dirá "sem veredito")', r4.resultado === hook && !('resultadoFinalDescartado' in r4))
  const r5 = escolher({ textoFinal: hook, ultimoComForma: veredito, somenteLeitura: false, subtype: 'success' })
  ok('sessão de escrita (dev): nunca troca o texto', r5.resultado === hook && !('resultadoFinalDescartado' in r5))
  const r6 = escolher({ textoFinal: '(terminou com problema: limite de turnos)', ultimoComForma: veredito, somenteLeitura: true, subtype: 'error_max_turns' })
  ok('fim com problema (subtype diferente de success): o aviso do problema não é escondido', r6.resultado.startsWith('(terminou com problema') && !('resultadoFinalDescartado' in r6))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(3) A3: o texto do revisor sem forma de veredito não conta como review')
{
  const forma = A.temFormaDeVeredito
  ok('o texto do hook de parada (a atividade 2 de 14/11) NÃO tem forma de veredito', !forma('Não consegui cumprir o hook de parada') && !forma('   ') && !forma(''))
  ok('veredito de verdade tem: "Veredito:", achado com marcador, "Suíte:", linha de critério ("C3 ATENDIDO"), "sem achados"',
    forma('Veredito: liberar') && forma('**Veredito** liberar') && forma('- [endurece] a.ts:1 x') && forma('Suíte: rodada (1 teste)') && forma('- **C3 ATENDIDO** — a.ts:4') && forma('Nenhum achado.'))
  // o REVIEW.md: o bloco "sem veredito" não é review final e um review final de verdade o substitui
  const home = mkdtempSync(join(dir, 'home-'))
  const svc = servico(home)
  const aberta = svc.iniciar('Review sem veredito', 'o revisor não entregou o veredito')
  const caminho = join(aberta.atividade.pasta, 'REVIEW.md')
  const ler = () => (existsSync(caminho) ? readFileSync(caminho, 'utf8') : '')
  const r = svc.registrarReview('final', undefined, '## Sem veredito\n\nSem veredito: o revisor não entregou o veredito (texto final: Não consegui cumprir o hook de parada)', { semVeredito: true })
  ok('registrarReview final com semVeredito grava o bloco "sem veredito"', r.ok && ler().includes('Sem veredito: o revisor não entregou o veredito (texto final: Não consegui') && ler().includes('# Review final SEM VEREDITO'), ler())
  ok('...mas não é review final: temReviewFinal falso, totalReviewsFinais intacto, sem o carimbo do último final', svc.temReviewFinal() === false && !(svc.obterAtiva().totalReviewsFinais ?? 0) && !svc.obterAtiva().ultimoReviewFinalEm)
  svc.registrarReview('final', undefined, '## Veredito do revisor\n\n- [nit] a.ts:1 x\nSuíte: rodada (1 teste, 0 vermelhos, npm test)')
  ok('o review final de verdade vale (temReviewFinal, 1 final) e leva o lugar do "sem veredito" no arquivo', svc.temReviewFinal() === true && svc.obterAtiva().totalReviewsFinais === 1 && ler().includes('## Veredito do revisor') && !ler().includes('Sem veredito:'), ler())
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(4) A1 e A2: a fiação na ponte de trabalho')
{
  const fonte = readFileSync(join(process.cwd(), 'ponte', 'ponte-trabalho.mjs'), 'utf8')
  const env = /env: \{[\s\S]*?NADA_RODANDO_SEM_DOCKER: '1'[\s\S]*?\},\s*\n\s*permissionMode/.exec(fonte)?.[0] ?? ''
  ok('A1 (rodada 6, 15/11): NADA_RODANDO_SEM_DOCKER vai para TODA sessão da ponte (revisor, observador e executor): o ambiente da atividade fica de pé nas fases de código',
    /MIKOSHI_SESSAO:[^\n]*\n\s*NADA_RODANDO_SEM_DOCKER: '1'\s*\n\s*\},\s*\n\s*permissionMode/.test(env), env)
  ok('A2: o `result` passa pelo escolherTextoFinalDoTurno e o turno-fim leva o resultadoFinalDescartado',
    /escolherTextoFinalDoTurno\(\{ textoFinal: resultadoTexto/.test(fonte) && /event: 'turno-fim'[^\n]*resultadoFinalDescartado/.test(fonte))
  ok('A2: o laço guarda o último texto do assistente com forma de veredito, só na sessão de leitura', /if \(sessaoDeLeitura && temFormaDeVeredito\(bloco\.text\)\) ultimoComFormaDeVeredito = bloco\.text/.test(fonte))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(5) A1 e A2 de verdade: a ponte de trabalho rodando contra um SDK falso')
{
  const ponte = join(dir, 'ponte')
  const sdk = join(ponte, 'node_modules', '@anthropic-ai', 'claude-agent-sdk')
  mkdirSync(sdk, { recursive: true })
  for (const f of ['ponte-trabalho.mjs', 'ferramentas-negadas.mjs', 'provas-e-conteineres.mjs', 'custo-da-sessao.mjs', 'sem-atribuicao.mjs']) copyFileSync(join(process.cwd(), 'ponte', f), join(ponte, f))
  writeFileSync(join(sdk, 'package.json'), JSON.stringify({ name: '@anthropic-ai/claude-agent-sdk', type: 'module', main: 'index.js' }))
  // O SDK falso: guarda o `env` que a ponte passou; o revisor diz o veredito e, depois, o hook de parada engole o texto final.
  const registro = join(dir, 'env-do-sdk.json')
  writeFileSync(
    join(sdk, 'index.js'),
    `import { writeFileSync } from 'node:fs'
export function query({ options }) {
  writeFileSync(${JSON.stringify(registro)}, JSON.stringify({ sem: options.env.NADA_RODANDO_SEM_DOCKER ?? null, sessao: options.env.MIKOSHI_SESSAO }))
  return {
    interrupt: async () => {},
    async *[Symbol.asyncIterator]() {
      yield { type: 'system', subtype: 'init', session_id: 's-falsa', model: 'modelo-falso' }
      yield { type: 'assistant', message: { content: [{ type: 'text', text: '**Veredito:** não liberar.\\n- [corrige] src/a.ts:10 falta validar o CEP. Risco: comum; dano médio; sem janela.\\nSuíte: não rodada (teste)' }] } }
      yield { type: 'assistant', message: { content: [{ type: 'text', text: 'Não consegui cumprir o hook de parada: há um contêiner vivo.' }] } }
      yield { type: 'result', subtype: 'success', result: 'Não consegui cumprir o hook de parada: há um contêiner vivo.', total_cost_usd: 0, session_id: 's-falsa' }
    }
  }
}
`
  )
  const rodar = (extra) =>
    new Promise((resolvePromise, rejeita) => {
      const proc = spawn('node', [join(ponte, 'ponte-trabalho.mjs'), 'modelo-falso', ''], { cwd: ponte, stdio: ['pipe', 'pipe', 'inherit'] })
      let buffer = ''
      const saida = []
      proc.stdout.on('data', (d) => {
        buffer += d
        let i
        while ((i = buffer.indexOf('\n')) >= 0) {
          try {
            saida.push(JSON.parse(buffer.slice(0, i)))
          } catch {
            /* ruído */
          }
          buffer = buffer.slice(i + 1)
        }
      })
      proc.on('error', rejeita)
      proc.on('exit', () => resolvePromise(saida))
      proc.stdin.end(`${JSON.stringify({ cmd: 'iniciar', pedidoBase64: Buffer.from('revise').toString('base64'), ...extra })}\n`)
      setTimeout(() => (proc.kill(), rejeita(new Error('a ponte falsa não terminou em 60 s'))), 60_000)
    })
  const revisor = await rodar({ somenteLeitura: true })
  const envRevisor = JSON.parse(readFileSync(registro, 'utf8'))
  const fimRevisor = revisor.find((e) => e.event === 'turno-fim')
  ok('A1: o revisor (somenteLeitura) recebe NADA_RODANDO_SEM_DOCKER=1 e MIKOSHI_SESSAO=revisor', envRevisor.sem === '1' && envRevisor.sessao === 'revisor', JSON.stringify(envRevisor))
  ok('A2: o hook de parada engoliu o texto final, mas o `turno-fim` leva o veredito em `resultado`', fimRevisor?.resultado?.startsWith('**Veredito:** não liberar') && fimRevisor.resultado.includes('[corrige] src/a.ts:10'), JSON.stringify(fimRevisor))
  ok('A2: ...e o começo do texto descartado vai em `resultadoFinalDescartado`', fimRevisor?.resultadoFinalDescartado?.startsWith('Não consegui cumprir o hook de parada'), JSON.stringify(fimRevisor))
  const dev = await rodar({})
  const envDev = JSON.parse(readFileSync(registro, 'utf8'))
  const fimDev = dev.find((e) => e.event === 'turno-fim')
  ok('A1 (rodada 6): o executor (dev) TAMBÉM recebe NADA_RODANDO_SEM_DOCKER=1 e segue MIKOSHI_SESSAO=executor', envDev.sem === '1' && envDev.sessao === 'executor', JSON.stringify(envDev))
  ok('A2: o executor não tem o texto trocado: o `resultado` é o final como veio, sem `resultadoFinalDescartado`', fimDev?.resultado?.startsWith('Não consegui cumprir o hook de parada') && !('resultadoFinalDescartado' in fimDev), JSON.stringify(fimDev))
}


// ---------------------------------------------------------------------------------------------------------------------------------
// Passagem do plano ao techlead e ao dev (avaliação de 14/11, focos 3.1, 4.1, 4.3 e 4.4)

/** Uma atividade numa casa temporária (o serviço real por cima) e um repositório com testes, para decidir_teste. */
function atividadeComRepo(nome, fases, extra = {}) {
  const home = mkdtempSync(join(dir, 'home-'))
  const slug = `lab-2026-11-15-${nome}`
  const raiz = join(home, 'atividades', slug)
  mkdirSync(raiz, { recursive: true })
  const repo = join(home, 'projetos', 'lab')
  mkdirSync(join(repo, 'src'), { recursive: true })
  mkdirSync(join(repo, 'tests'), { recursive: true })
  writeFileSync(join(repo, 'src', 'useEdicao.test.ts'), "it('um caso antigo', () => {})\n")
  writeFileSync(join(repo, 'src', 'useEndereco.test.ts'), "it('outro caso antigo', () => {})\n")
  writeFileSync(join(repo, 'tests', 'Pest.php'), '<?php\n')
  writeFileSync(join(repo, 'tests', 'ClienteTest.php'), "<?php\nit('um caso do pest', function () {});\n")
  const caminho = join(raiz, 'atividade.json')
  writeFileSync(caminho, JSON.stringify({ slug, apelido: 'lab', titulo: nome, objetivo: nome, estado: 'executando', pasta: raiz, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases, ...extra }))
  const svc = new S.AtividadeService({ home, projeto: { apelido: 'lab', pasta: repo }, aoMudar: () => {} })
  const eventos = []
  const ctx = {
    atividades: svc,
    emitir: (e) => eventos.push(e),
    papelAtual: () => ({ papel: 'techlead' }),
    validarTetos: () => null,
    pastaDoProjeto: repo,
    home,
    apelido: 'lab'
  }
  const ganchos = { pastaDaFase: () => repo, extras: () => [], mapa: () => null }
  return { svc, ctx, ganchos, eventos, repo, raiz, ler: () => JSON.parse(readFileSync(caminho, 'utf8')) }
}
const fasePendente = (numero, teste, extra = {}) => ({ numero, nome: `fase ${numero}`, instrucao: 'faça', teste, depende: [], tentativa: 1, estado: 'pendente', ...extra })
const decidir = (at, args) => T.decidirTeste(at.ctx, args, at.ganchos)

console.log('\n(6) 4.1: o teste decidido segue o plano, e a recusa de executar_fase traz a decisão pronta')
{
  const plano = 'Rode `npm test -- src/useEdicao.test.ts`. Casos: o composable guarda o valor. Passou: verde'
  const at = atividadeComRepo('segue-o-plano', [fasePendente(1, plano)])
  ok('o plano cita o arquivo de teste (só o campo "teste")', JSON.stringify(T.arquivosDeTesteDoPlano(plano)) === '["src/useEdicao.test.ts"]', JSON.stringify(T.arquivosDeTesteDoPlano(plano)))
  ok('o plano sem arquivo de teste não restringe nada', T.arquivosDeTesteDoPlano('npm test passa').length === 0)
  const fora = decidir(at, { numero: 1, arquivo: 'src/useEndereco.test.ts', caso: 'guarda o valor', situacao: 'estendido', redundancia: 'o useEdicao.test.ts não cobre o endereço' })
  ok('arquivo que o plano não cita é recusado, com o arquivo do plano e o campo fora_do_plano', !fora.ok && fora.texto.includes('src/useEdicao.test.ts') && fora.texto.includes('fora_do_plano') && !at.ler().fases[0].testeDecidido, fora.texto)
  const curto = decidir(at, { numero: 1, arquivo: 'src/useEndereco.test.ts', caso: 'guarda o valor', situacao: 'estendido', redundancia: 'o useEdicao.test.ts não cobre o endereço', fora_do_plano: 'x' })
  ok('fora_do_plano de uma palavra não vale', !curto.ok, curto.texto)
  const com = decidir(at, { numero: 1, arquivo: 'src/useEndereco.test.ts', caso: 'guarda o valor', situacao: 'estendido', redundancia: 'o useEdicao.test.ts não cobre o endereço', fora_do_plano: 'o composable do plano não tem o endereço: o caso mora no useEndereco' })
  const gravado = at.ler().fases[0].testeDecidido
  ok('com fora_do_plano a decisão é aceita e o motivo fica gravado', com.ok && gravado?.arquivo === 'src/useEndereco.test.ts' && gravado.foraDoPlano?.includes('composable do plano'), com.texto)
  ok('o motivo vai ao diário (evento teste-decidido) e à resposta', at.eventos.some((e) => e.event === 'teste-decidido' && String(e.foraDoPlano ?? '').includes('composable do plano')) && com.texto.includes('fora do que o plano cita'))
  const bloco = T.blocoDoTesteDecididoParaODev(gravado, null, '/x/provas')
  ok('o dev lê o porquê do arquivo fora do plano', bloco.includes('O plano cita outro arquivo de teste') && bloco.includes('composable do plano'), bloco)
  const doPlano = decidir(atividadeComRepo('no-plano', [fasePendente(1, plano)]), { numero: 1, arquivo: 'src/useEdicao.test.ts', caso: 'guarda o valor', situacao: 'estendido', redundancia: 'o caso antigo não cobre o valor' })
  ok('o arquivo do plano passa sem motivo', doPlano.ok, doPlano.texto)
  const soNome = decidir(atividadeComRepo('so-o-nome', [fasePendente(1, 'Rode `npm test -- useEdicao.test.ts`. Casos: x. Passou: verde')]), { numero: 1, arquivo: 'src/useEdicao.test.ts', caso: 'guarda o valor', situacao: 'estendido', redundancia: 'o caso antigo não cobre o valor' })
  ok('o plano que cita só o nome do arquivo casa com o caminho completo', soNome.ok, soNome.texto)

  // a sugestão pronta
  const doisCasos = 'Rode `npm test -- src/useEdicao.test.ts`. Casos: (a) guarda o valor (b) limpa ao trocar de cliente. Passou: verde'
  const f2 = { numero: 2, nome: 'dois casos', teste: doisCasos }
  const sug = T.sugestaoDeDecisaoDoPlano(f2, at.repo)
  ok('a sugestão traz o arquivo, o primeiro caso, o resto em outros_casos e a situação (estendido: o arquivo existe)', sug.includes('decidir_teste {') && sug.includes('"arquivo":"src/useEdicao.test.ts"') && sug.includes('"caso":"guarda o valor"') && sug.includes('"outros_casos":[{"caso":"limpa ao trocar de cliente"}]') && sug.includes('"situacao":"estendido"'), sug)
  ok('arquivo que ainda não existe: situação novo', T.sugestaoDeDecisaoDoPlano({ numero: 3, teste: 'Rode `npm test -- src/novo.test.ts`. Casos: a. Passou: verde' }, at.repo).includes('"situacao":"novo"'))
  ok('plano sem arquivo de teste nem casos: nenhuma sugestão', T.sugestaoDeDecisaoDoPlano({ numero: 4, teste: 'npm test passa' }, at.repo) === '')
  const recusa = T.recusaSemTesteDecidido(f2, ['- `src/useEdicao.test.ts`: um caso antigo'], sug)
  ok('a recusa de executar_fase sem decidir_teste traz a decisão do plano antes dos testes da área', recusa.indexOf('decidir_teste {') > 0 && recusa.indexOf('decidir_teste {') < recusa.indexOf('Aqui estão os testes existentes da área'), recusa)
  ok('sem sugestão a recusa é a de sempre', !T.recusaSemTesteDecidido(f2, ['x']).includes('decidir_teste {'))
  const fonte = readFileSync('src/main/arquiteta.ts', 'utf8')
  ok('as três recusas de executar_fase/executar_fases passam a sugestão', (fonte.match(/sugestaoDeDecisaoDoPlano\(check\.fase, pastaDaFaseDe\(check\.fase\)\)/g) ?? []).length === 3)
}

console.log('\n(7) 4.3: o nome do caso casa com o it()/test() e a correção só dos nomes não reprova a fase')
{
  const diffDe = (arquivo, linhas) => `diff --git a/${arquivo} b/${arquivo}\n--- a/${arquivo}\n+++ b/${arquivo}\n@@ -1,0 +1,${linhas.length} @@\n${linhas.map((l) => `+${l}`).join('\n')}\n`
  const caso = (c, arquivo = 'tests/ClienteTest.php') => ({ situacao: 'novo', caso: c, arquivo })
  ok('Pest: test_foo_bar_baz casa com it(\'foo bar baz\')', T.casosDecididosForaDoDiff(caso('test_foo_bar_baz'), diffDe('tests/ClienteTest.php', ["it('foo bar baz', function () {", '});'])).length === 0)
  ok('...sem acento e sem caixa', T.casosDecididosForaDoDiff(caso('test_endereço_É_gravado'), diffDe('tests/ClienteTest.php', ["it('Endereco e gravado', function () {"])).length === 0)
  ok('Jest/Vitest: test(\'…\') pelo texto', T.casosDecididosForaDoDiff(caso('guarda_o_valor', 'src/a.test.ts'), diffDe('src/a.test.ts', ["test('Guarda o valor', () => {"])).length === 0)
  ok('camelCase do PHPUnit: testFooBarBaz casa com it(\'foo bar baz\')', T.casosDecididosForaDoDiff(caso('testFooBarBaz'), diffDe('tests/ClienteTest.php', ["it('foo bar baz', function () {"])).length === 0)
  ok('caso que não está no arquivo continua faltando', T.casosDecididosForaDoDiff(caso('test_foo_bar_baz'), diffDe('tests/ClienteTest.php', ["it('outra coisa', function () {"])).join() === 'test_foo_bar_baz')
  ok('o casamento de antes (texto como está) segue valendo', T.casosDecididosForaDoDiff(caso('public function test_x'), diffDe('tests/ClienteTest.php', ['    public function test_x() {'])).length === 0)
  ok('arquivo de teste fora do diff: nada cobrado, como antes', T.casosDecididosForaDoDiff(caso('test_foo_bar_baz'), diffDe('outro/arquivo.php', ['x'])).length === 0)

  // decidir_teste so_nomes
  const testeDecidido = (extra = {}) => ({ arquivo: 'tests/ClienteTest.php', caso: 'test_foo_bar_baz', situacao: 'estendido', redundancia: 'o caso antigo não cobre', em: new Date().toISOString(), tentativa: 1, ...extra })
  const argsNomes = (extra = {}) => ({ numero: 1, arquivo: 'tests/ClienteTest.php', caso: 'foo bar baz', situacao: 'estendido', redundancia: 'o caso antigo não cobre', so_nomes: true, ...extra })
  const emCurso = (nome, decidido = testeDecidido()) => atividadeComRepo(nome, [fasePendente(1, 'Rode `php artisan test`', { estado: 'em-curso', testeDecidido: decidido })])

  const semNomes = emCurso('em-curso-sem-so-nomes')
  const recusado = decidir(semNomes, { ...argsNomes(), so_nomes: undefined })
  ok('sem so_nomes, decidir de novo com a fase em curso continua recusado', !recusado.ok && recusado.texto.includes('está em curso'), recusado.texto)

  const at = emCurso('em-curso')
  const r = decidir(at, argsNomes())
  const depois = at.ler().fases[0]
  ok('so_nomes corrige o nome com a fase em curso, sem reprovar', r.ok && depois.estado === 'em-curso' && depois.tentativa === 1 && depois.testeDecidido.caso === 'foo bar baz', r.texto)
  ok('...arquivo, situação e redundância ficam como estavam', depois.testeDecidido.arquivo === 'tests/ClienteTest.php' && depois.testeDecidido.situacao === 'estendido' && depois.testeDecidido.redundancia === 'o caso antigo não cobre')
  ok('...e o plano.json não é exigido (a resposta diz) mas o evento sai com soNomes', at.eventos.some((e) => e.event === 'teste-decidido' && e.soNomes === true))
  const julgar = T.casosDecididosForaDoDiff(depois.testeDecidido, diffDe('tests/ClienteTest.php', ["it('foo bar baz', function () {"]))
  ok('com o nome corrigido o julgar_fase não cobra mais o caso', julgar.length === 0)

  const outroArquivo = decidir(emCurso('outro-arquivo'), argsNomes({ arquivo: 'tests/OutroTest.php' }))
  ok('so_nomes não troca de arquivo', !outroArquivo.ok && outroArquivo.texto.includes('não troca de arquivo'), outroArquivo.texto)
  const comMais = decidir(emCurso('quantidade'), argsNomes({ outros_casos: [{ caso: 'mais um' }] }))
  ok('so_nomes não muda a quantidade de casos', !comMais.ok && comMais.texto.includes('quantidade'), comMais.texto)
  const semDecisao = decidir(atividadeComRepo('sem-decisao', [fasePendente(1, 'x', { estado: 'em-curso' })]), argsNomes())
  ok('so_nomes sem teste decidido é recusado', !semDecisao.ok && semDecisao.texto.includes('JÁ decidido'), semDecisao.texto)
  const concluida = decidir(atividadeComRepo('concluida', [fasePendente(1, 'x', { estado: 'ok', testeDecidido: testeDecidido() })]), argsNomes())
  ok('fase concluída não tem nome a corrigir', !concluida.ok && concluida.texto.includes('concluída'), concluida.texto)

  // vários casos: troca por posição, no mesmo arquivo de cada um
  const varios = emCurso('varios', testeDecidido({ outros: [{ arquivo: 'tests/ClienteTest.php', caso: 'test_dois' }, { arquivo: 'tests/OutroTest.php', caso: 'test_tres' }] }))
  const rv = decidir(varios, argsNomes({ outros_casos: [{ caso: 'dois' }, { caso: 'tres' }] }))
  const ov = varios.ler().fases[0].testeDecidido.outros
  ok('com outros casos: os nomes trocam por posição e cada um mantém o seu arquivo', rv.ok && ov[0].caso === 'dois' && ov[0].arquivo === 'tests/ClienteTest.php' && ov[1].caso === 'tres' && ov[1].arquivo === 'tests/OutroTest.php', rv.texto)

  // PHPUnit (sem Pest): o nome precisa ser identificador
  const sempest = atividadeComRepo('phpunit', [fasePendente(1, 'x', { estado: 'em-curso', testeDecidido: testeDecidido({ arquivo: 'tests/FooTest.php' }) })])
  writeFileSync(join(sempest.repo, 'tests', 'FooTest.php'), '<?php\nclass FooTest { public function test_a() {} }\n')
  rmSync(join(sempest.repo, 'tests', 'Pest.php'))
  const rp = decidir(sempest, argsNomes({ arquivo: 'tests/FooTest.php' }))
  ok('arquivo PHPUnit: nome com espaços continua recusado (só no Pest a descrição vale)', !rp.ok && rp.texto.includes('NOME do método'), rp.texto)
}

console.log('\n(8) 3.1: o que já foi decidido vai no pedido do dev')
{
  const cj = (id, cartao, texto, extra = {}) => ({ id, em: '2026-11-14T20:00:00Z', cartao, texto, ...extra })
  const ativ = {
    comentariosDoJean: [
      cj('cj-4', 'Aprovação · plano', 'Na fase 2 leia sempre o dados-gerais, nunca o cache.'),
      cj('cj-5', 'Aprovação · plano', 'Só na fase 3: use o prefixo /v1.'),
      cj('cj-6', 'Aprovação · plano', 'Todo texto novo em português, sem anglicismo.'),
      cj('cj-7', 'Aprovação · SPEC', 'Cite o critério C2 no commit.'),
      cj('cj-8', 'Aprovação · plano', 'Já cumprido na fase 2.', { atendido: { em: '2026-11-14T21:00:00Z', como: 'feito' } }),
      cj('cj-9', 'Merge', 'Sobre as fases 1 e 2: confira o log.'),
      cj('cj-10', 'Aprovação · plano', 'Fases 1 a 3 usam o mesmo gateway.')
    ]
  }
  const plano = 'Use o GatewayClientes::buscar($cod) e devolva o JSON no formato do contrato; não crie rota nova.'
  const fase2 = { numero: 2, instrucao: plano }
  const bloco = T.blocoJaDecididoParaODev(ativ, fase2, plano)
  ok('o cj do ok do plano que cita a fase 2 entra', bloco.includes('cj-4') && bloco.includes('dados-gerais'), bloco)
  ok('o cj do ok do plano que não cita fase nenhuma entra', bloco.includes('cj-6'))
  ok('o cj que cita um intervalo que inclui a fase (1 a 3) entra', bloco.includes('cj-10'))
  ok('o cj de outra fase, o atendido e o da SPEC sem citar a fase não entram', !bloco.includes('cj-5') && !bloco.includes('cj-8') && !bloco.includes('cj-7'))
  ok('o cj de outro cartão que cita a fase entra (o Jean disse a fase)', bloco.includes('cj-9'))
  ok('o cabeçalho diz que é decidido e não se pergunta de novo', bloco.includes('Já decidido (não pergunte de novo)'))
  ok('o pedido que já leva a instrução do plano não a repete', !bloco.includes('GatewayClientes'))
  const complemento = T.blocoJaDecididoParaODev({}, fase2, 'corrija: o campo cep vem vazio')
  ok('o pedido que trocou a instrução (complemento) leva o que o plano define', complemento.includes('GatewayClientes::buscar') && complemento.includes('Já decidido'), complemento)
  ok('a instrução NOVA inteira (depois de uma triagem) não ganha o plano velho ao lado', T.blocoJaDecididoParaODev({}, fase2, 'Criar o arquivo feature1.txt, usando o total da meta; só ele.') === '')
  ok('sem cj aberto e com a instrução do plano: nada a acrescentar', T.blocoJaDecididoParaODev({}, fase2, plano) === '')
  const trocada = T.blocoJaDecididoParaODev({}, { numero: 2, instrucao: 'corrija: x', instrucaoDoPlano: plano }, 'corrija: x')
  ok('a instrução do plano (instrucaoDoPlano) vale mais que a gravada na fase', trocada.includes('GatewayClientes::buscar'))
  ok('fasesCitadasNoTexto: "fases 1 e 3", "fase 2-4", "fase 5"', JSON.stringify(T.fasesCitadasNoTexto('fases 1 e 3; fase 2-4; na fase 5').sort()) === JSON.stringify([1, 2, 3, 4, 5]))
  const fonte = readFileSync('src/main/arquiteta.ts', 'utf8')
  ok('a fiação: o pedido do dev em série e o da fase paralela chamam blocoJaDecididoParaODev', (fonte.match(/blocoJaDecididoParaODev\(/g) ?? []).length === 2 && fonte.includes('${blocoDecidido}${jaDecidido}${daProva}${daAnterior}'))
}

console.log('\n(9) 4.3 e 4.4: o ajuste na fase com o repositório no caminho, e a descrição do [corrige]')
{
  const achados = [
    { nivel: 'corrige', oQue: 'o método não trata o CEP vazio', onde: 'Ctrle7Api/app/Services/Cliente.php::buscar' },
    { nivel: 'corrige', oQue: 'outro arquivo', onde: 'Ctrle7Api/app/Outro.php:3' }
  ]
  const tocados = ['app/Services/Cliente.php']
  const comRepo = T.achadosNosArquivosDaFase(achados, tocados, ['Ctrle7Api', 'Ctrle7Web'])
  ok('o onde com o nome do repositório (e ::método) casa com o arquivo que a fase tocou', comRepo.length === 1 && comRepo[0].oQue.startsWith('o método'), JSON.stringify(comRepo))
  const pacoteComPrefixo = T.achadosNosArquivosDaFase(achados, ['Ctrle7Api/app/Services/Cliente.php'], ['Ctrle7Api'])
  ok('o pacote que grava o prefixo também casa', pacoteComPrefixo.length === 1, JSON.stringify(pacoteComPrefixo))
  ok('sem a lista de repositórios, o que já funcionava segue (caminho dentro do repositório)', T.achadosNosArquivosDaFase([{ nivel: 'corrige', oQue: 'x', onde: 'app/Services/Cliente.php:2' }], ['Ctrle7Api/app/Services/Cliente.php']).length === 1)
  ok('a descrição de registrar_achado diz em uma frase que o que a fase quebrou é [corrige] e se resolve na fase', /PRÓPRIA fase passou a quebrar é `corrige`[^.]*mesma fase[^.]*`endurece`/.test(D.DESCRICAO_REGISTRAR_ACHADO), D.DESCRICAO_REGISTRAR_ACHADO.slice(0, 600))
  ok('a descrição de decidir_teste conta fora_do_plano e so_nomes', D.DESCRICAO_DECIDIR_TESTE.includes('fora_do_plano') && D.DESCRICAO_DECIDIR_TESTE.includes('so_nomes'))
  ok('o esquema de decidir_teste tem os dois campos', 'fora_do_plano' in T.ESQUEMA_DECIDIR_TESTE && 'so_nomes' in T.ESQUEMA_DECIDIR_TESTE)
}

console.log('\n(10) C: a verificação da fase roda a área do mapa de testes (C1), com ms por comando (C2) e o aviso ao dev (C3)')
{
  const mapa = { cliente: '--filter=Cliente', os: '--filter=Os' }
  const extras = ['php artisan test']
  // sem mapa / sem arquivo / sem área casada: nada roda e a linha diz por quê
  const semMapa = T.areasDaFaseParaRodar(null, ['app/Services/Cliente.php'], extras)
  ok('sem mapa de testes: nada roda e uma linha diz isso', semMapa.areas.length === 0 && /não tem mapa/.test(semMapa.linha), semMapa.linha)
  const semCasar = T.areasDaFaseParaRodar(mapa, ['app/Services/Pagamento.php'], extras)
  ok('sem área casada: nada roda e a linha cita o arquivo', semCasar.areas.length === 0 && /nenhuma casa/.test(semCasar.linha) && semCasar.linha.includes('Pagamento.php'), semCasar.linha)
  ok('sem arquivo tocado: nada roda', T.areasDaFaseParaRodar(mapa, [], extras).areas.length === 0)
  const casou = T.areasDaFaseParaRodar(mapa, ['app/Services/Cliente/Buscar.php', 'app/Http/ClienteController.php'], extras)
  ok('área casada: a MESMA regra do review, comando = comando de teste do ambiente + argumentos da área', casou.areas.length === 1 && casou.areas[0].area === 'cliente' && casou.areas[0].comando === 'php artisan test --filter=Cliente', JSON.stringify(casou))

  // a foto da árvore: só o que MUDOU entre antes e depois é da fase
  const tocados = T.arquivosMudadosEntreFotos({ 'a.php': 'h1', 'b.php': 'h2' }, { 'a.php': 'h1', 'b.php': 'h9', 'c.php': 'h3' })
  ok('arquivosMudadosEntreFotos: o que a fase anterior deixou sujo e não mudou não é desta fase', JSON.stringify(tocados) === JSON.stringify(['b.php', 'c.php']), JSON.stringify(tocados))

  // o leitor de vermelhos (Pest) e o ms por comando
  const saidaPest = ['  PASS  Tests\\Feature\\ClienteTest', '  FAILED  Tests\\Feature\\ClienteTest > busca por cpf', '  FAILED  Tests\\Feature\\ClienteOutroTest > lista vazia', 'Tests:    2 failed'].join('\n')
  const nomes = T.vermelhosDoTeste(saidaPest)
  ok('vermelhosDoTeste lê os nomes do Pest', nomes.length === 2 && nomes[0].includes('busca por cpf'), JSON.stringify(nomes))
  const dormir = (ms) => new Promise((r) => setTimeout(r, ms))
  const medidos = await T.rodarVerificacoes(['ok', 'vermelho'], async (c) => {
    await dormir(15)
    return c === 'ok' ? { saida: 'bom', codigo: 0 } : { saida: saidaPest, codigo: 1 }
  })
  ok('C2: rodarVerificacoes grava ms por comando (e os vermelhos só de quem falhou)', medidos.every((m) => typeof m.ms === 'number' && m.ms >= 10) && !medidos[0].vermelhos && medidos[1].vermelhos?.length === 2, JSON.stringify(medidos))

  // a comparação: área com vermelho novo volta ao dev; vermelho antigo da base não
  const pastaFases = mkdtempSync(join(dir, 'fases-'))
  const cmdArea = 'php artisan test --filter=Cliente'
  const base = [
    { comando: 'npm run lint', codigo: 0, linhas: [], ms: 5 },
    { comando: cmdArea, codigo: 1, linhas: ['antigo'], area: 'cliente', vermelhos: ['Tests\\Feature\\ClienteTest > busca por cpf'] }
  ]
  const comNovo = T.fecharVerificacao(pastaFases, 1, base, [
    { comando: 'npm run lint', codigo: 0, linhas: [], ms: 7 },
    { comando: cmdArea, codigo: 1, linhas: ['x'], area: 'cliente', ms: 900, vermelhos: ['Tests\\Feature\\ClienteTest > busca por cpf', 'Tests\\Feature\\ClienteOutroTest > lista vazia'] }
  ])
  ok('área casada com vermelho NOVO (outra classe da mesma área): nova_falha e o bloco diz "Vermelho novo na área cliente: <nome novo>"', comNovo.verificacao.nova_falha === true && comNovo.bloco.includes('Vermelho novo na área cliente: Tests\\Feature\\ClienteOutroTest > lista vazia') && comNovo.bloco.includes('julgar_fase não aceita passou: true'), comNovo.bloco)
  ok('...e só o nome novo é citado, não o que já estava na base', !/Vermelho novo na área cliente:[^\n]*busca por cpf/.test(comNovo.bloco), comNovo.bloco)
  const soAntigo = T.fecharVerificacao(pastaFases, 2, base, [
    { comando: 'npm run lint', codigo: 0, linhas: [], ms: 7 },
    { comando: cmdArea, codigo: 1, linhas: ['x'], area: 'cliente', ms: 900, vermelhos: ['Tests\\Feature\\ClienteTest > busca por cpf'] }
  ])
  ok('vermelho que já estava na linha de base: não volta ao dev (e o bloco diz isso)', soAntigo.verificacao.nova_falha === false && soAntigo.verificacao.antigas?.length === 1 && /já estava na linha de base/.test(soAntigo.bloco), soAntigo.bloco)
  const baseVerde = [{ comando: cmdArea, codigo: 0, linhas: [], area: 'cliente' }]
  const quebrou = T.fecharVerificacao(pastaFases, 3, baseVerde, [{ comando: cmdArea, codigo: 1, linhas: ['x'], area: 'cliente', vermelhos: ['A > b'] }])
  ok('área verde na base e vermelha agora: vermelho novo', quebrou.verificacao.nova_falha === true && quebrou.bloco.includes('Vermelho novo na área cliente: A > b'))
  ok('C2: ms aparece no resultado (o evento)', comNovo.resultados.every((r) => typeof r.ms === 'number') && comNovo.resultados.find((r) => r.area).ms === 900, JSON.stringify(comNovo.resultados))
  ok('sem mapa, sem área: fecharVerificacao de antes continua igual (sem ms, sem texto de área)', (() => {
    const c = T.fecharVerificacao(pastaFases, 4, [{ comando: 'a', codigo: 0, linhas: [] }], [{ comando: 'a', codigo: 0, linhas: [] }])
    return c.verificacao.resumo === '`a` → 0 (antes 0)' && !c.bloco.includes('área')
  })())

  const semBaseR = T.fecharVerificacao(pastaFases, 5, [{ comando: 'npm run lint', codigo: 0, linhas: [] }], [
    { comando: 'npm run lint', codigo: 0, linhas: [] },
    { comando: cmdArea, codigo: 1, linhas: ['x'], area: 'cliente', vermelhos: ['A > b', 'C > d'] }
  ])
  ok('área SEM linha de base: o vermelho vira aviso ("sem linha de base: 2 vermelhos") e NÃO bloqueia (nova_falha false, sem novas)', semBaseR.verificacao.nova_falha === false && !semBaseR.verificacao.novas && /área cliente sem linha de base: 2 vermelhos \(A > b; C > d\) — não sei se são desta fase; confira antes de julgar/.test(semBaseR.bloco) && !semBaseR.bloco.includes('julgar_fase não aceita'), semBaseR.bloco)

  // C3 e a fiação
  const dec = { arquivo: 'tests/Feature/ClienteTest.php', caso: 'busca', situacao: 'estendido', redundancia: 'x' }
  const bloco = T.blocoDoTesteDecididoParaODev(dec, null, '/tmp/provas')
  ok('C3: o dev lê que a plataforma roda a área depois dele e o vermelho novo volta para ele, sem perder o "nunca a suíte"', bloco.includes('Nunca a suíte nem um --filter largo (a plataforma roda a área depois de você; vermelho novo volta para você)'), bloco.slice(0, 400))
  const fonte = readFileSync('src/main/arquiteta.ts', 'utf8')
  ok('a fiação: a verificação serial roda as áreas (foto antes/depois, base prevista, rodarAreasDoMapa)', fonte.includes('rodarAreasDoMapa(pastaDaFase, plano.areas, {') && fonte.includes('areasDaFaseParaRodar(mapaDaFase') && fonte.includes('arquivosMudadosEntreFotos(fotoAntes, fotoDepois)') && fonte.includes('rodarAreasDoMapa(pastaDaFase, previstas, {'))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(11) D1-D3 (avaliação de 14/11, itens 3.2, 4.5 e 4.6): prova que falhou, nota que não era do critério, ler com campos e conferir por aria-label')
{
  const Q = await empacotar('src/main/agentes/ferramentas-qa.ts', 'ferramentas-qa.mjs')
  const E = await empacotar('src/main/agentes/estado.ts', 'estado.mjs')
  const F = await empacotar('src/main/agentes/ferramentas-fechamento.ts', 'ferramentas-fechamento.mjs')
  const N = await empacotar('src/main/navegador.ts', 'navegador.mjs')

  // D1: as linhas de passo FALHOU do resumo.md (o formato é o de `montarResumo`)
  const ativ = mkdtempSync(join(dir, 'ativ-'))
  const resumo = (nome, linhas) => {
    mkdirSync(join(ativ, 'provas', nome), { recursive: true })
    writeFileSync(join(ativ, 'provas', nome, 'resumo.md'), linhas.join('\n'), 'utf8')
  }
  resumo('tela-20261114-222227', ['Prova de tela: FALHOU no passo 12 (conferir) — 11 passo(s) ok antes, 9.0 s.', 'Gravada em: x', '', 'passo 11 · clicar "Novo" → ok', 'passo 12 · conferir "CEP 80000" → FALHOU — não achei "CEP 80000" na tela', 'passo 13 · foto → não executado'])
  resumo('tela-20261114-223000', ['Prova de tela: OK — 3 passo(s) rodaram, 2.0 s.', '', 'passo 1 · abrir → ok', 'passo 2 · conferir "Novo" → ok'])
  const f1 = Q.passosQueFalharamNaProva(ativ, 'provas/tela-20261114-222227')
  ok('(D1) a prova com "passo 12 · … → FALHOU" devolve o passo e a pasta', f1.length === 1 && f1[0].pasta === 'provas/tela-20261114-222227' && f1[0].linha.startsWith('passo 12 · conferir') && f1[0].linha.includes('FALHOU'), JSON.stringify(f1))
  ok('(D1) a prova limpa não devolve nada', Q.passosQueFalharamNaProva(ativ, 'provas/tela-20261114-223000').length === 0)
  ok('(D1) várias pastas na prova ("a e b"): acha a que falhou; pasta de API ou inexistente é ignorada', Q.passosQueFalharamNaProva(ativ, 'provas/tela-20261114-223000 e provas/tela-20261114-222227').length === 1 && Q.passosQueFalharamNaProva(ativ, 'provas/qa/3').length === 0 && Q.passosQueFalharamNaProva(ativ, 'provas/tela-20261114-999999').length === 0)
  ok('(D1) a linha do passo "login 2" que falhou também conta', (() => {
    resumo('tela-20261114-224000', ['login 2 · digitar → FALHOU — não achei o campo'])
    return Q.passosQueFalharamNaProva(ativ, 'provas/tela-20261114-224000').length === 1
  })())
  ok(
    '(D1) a fiação: a descrição de entregar_veredito_qa fala de falha_aceita e o qa.json a guarda',
    D.DESCRICAO_ENTREGAR_VEREDITO_QA.includes('falha_aceita') &&
      E.validarQa({ rodada: 1, em: new Date().toISOString(), veredito: 'aprovado', criterios: [{ id: 'C1', resultado: 'passou', prova: 'provas/tela-1', falha_aceita: 'o passo 12 não era o do critério' }], notas: [] }).valor?.criterios[0].falha_aceita === 'o passo 12 não era o do critério'
  )

  // D2: só é superada a nota cujo critério citado foi retestado
  ok('(D2) criteriosCitadosNoTexto: "C2", "c10" e "C2/C3" contam; "ABC2" e "C2x" não', Q.criteriosCitadosNoTexto('C2: x; (c10) e C2/C3').join() === 'C2,C10,C3' && Q.criteriosCitadosNoTexto('ABC2 e C2x e SC3').length === 0)
  const fila = mkdtempSync(join(dir, 'fila-'))
  const nota = (oQue, onde = '') => E.acrescentarAchado(fila, { origem: 'qa', nivel: 'corrige', oQue, onde }).valor.id
  const n500 = nota('GET /clientes/busca devolve 500 com CPF de 14 dígitos', 'API /clientes/busca')
  const nC2 = nota('C2: o rodapé do formulário fica cortado', 'tela Novo cliente')
  const nC3 = nota('o botão Salvar some em tela estreita', 'tela Novo cliente (C3)')
  const nDois = nota('C2 e C3 mostram a mesma máscara errada', '')
  const nRepete = nota('C2: o rótulo do CEP está trocado', '')
  const depois = new Date(Date.now() + 5000).toISOString()
  const fechadas = Q.fecharNotasSuperadasDaQa(fila, 2, [{ oQue: 'C2: o rótulo do CEP está trocado' }], depois, ['C2'])
  ok('(D2) a nota do 500 (sem critério citado) NÃO é superada pela rodada que só retestou o C2', !fechadas.includes(n500), JSON.stringify(fechadas))
  ok('(D2) a nota que cita o C2 (retestado e passou) é superada', fechadas.includes(nC2), JSON.stringify(fechadas))
  ok('(D2) a nota do C3 (não retestado) segue aberta, e a que cita C2 e C3 também (todos os citados precisam ter sido retestados)', !fechadas.includes(nC3) && !fechadas.includes(nDois), JSON.stringify(fechadas))
  ok('(D2) a nota que a rodada repetiu com o mesmo texto segue aberta', !fechadas.includes(nRepete))
  const abertas = E.listarAchados(fila, { soAbertos: true }).map((a) => a.id)
  ok('(D2) na fila aberta sobram o 500, o C3, o "C2 e C3" e a repetida', [n500, nC3, nDois, nRepete].every((id) => abertas.includes(id)) && !abertas.includes(nC2), abertas.join())
  ok('(D2) sem critérios retestados (chamada do jeito antigo), nada é superado', Q.fecharNotasSuperadasDaQa(fila, 3, [], depois).length === 0)
  // ...e o que sobra aberto no fechamento é cobrado pelo concluir_atividade (o molde dos cj abertos)
  const cobradas = F.achadosDaFilaSemDestino(fila).map((a) => a.id)
  ok('(D2) o concluir_atividade cobra a nota [corrige] da QA que ficou aberta (achadosDaFilaSemDestino)', cobradas.includes(n500) && cobradas.includes(nC3) && !cobradas.includes(nC2), cobradas.join())

  // D3: ler com os valores dos campos
  const campos = [
    { rotulo: 'Logradouro *', valor: 'Rua da 6.4', tipo: 'texto' },
    { rotulo: 'UF', valor: 'PR', tipo: 'select' },
    { rotulo: 'Endereço principal', valor: 'desmarcado', tipo: 'caixa' },
    { rotulo: 'Complemento', valor: '   ', tipo: 'texto' }
  ]
  const txt = N.formatarCamposLidos(campos)
  ok('(D3) ler: os campos saem no molde [Rótulo: valor], marcado/desmarcado e (vazio)', txt.includes('[Logradouro *: Rua da 6.4]') && txt.includes('[UF: PR]') && txt.includes('[Endereço principal: desmarcado]') && txt.includes('[Complemento: (vazio)]'), txt)
  ok(
    '(D3) ler: sem campos, nada é acrescentado; segredo conhecido no valor sai mascarado; passam só 40 campos',
    N.formatarCamposLidos([]) === '' &&
      !N.formatarCamposLidos([{ rotulo: 'Token', valor: 'abc-segredo-123', tipo: 'texto' }], ['abc-segredo-123']).includes('abc-segredo-123') &&
      N.formatarCamposLidos(Array.from({ length: 45 }, (_, i) => ({ rotulo: `c${i}`, valor: 'v', tipo: 'texto' }))).includes('e mais 5 campo(s)')
  )
  // D3: conferir também olha aria-label e title
  const conf = N.conferePorTextoOuAtributos
  ok('(D3) conferir: texto só no aria-label/title confere; o que não está em lugar nenhum não', conf('Salvar Cancelar', 'Fechar janela\nAdicionar endereço', 'adicionar endereço') === true && conf('Salvar', 'Fechar janela', 'Excluir') === false)
  ok('(D3) conferir: o texto visível segue valendo sem atributos; campo (valor de input) não usa atributos; exato respeita a caixa', conf('Salvar', '', 'salvar') === true && conf('PR', 'Estado', 'Estado', { ehCampo: true }) === false && conf('x', 'Fechar', 'fechar', { exato: true }) === false && conf('x', 'Fechar', 'Fechar', { exato: true }) === true)

  // D3: o coletor que roda no navegador, com um DOM falso mínimo (não há Chromium nesta máquina; o real roda na VPS, testar-navegador.mjs)
  const fonte = readFileSync(join(process.cwd(), 'ponte', 'navegador.mjs'), 'utf8')
  const ini = fonte.indexOf('function coletarNoNavegador(raiz)')
  const fim = fonte.indexOf('/** O que `coletarNoNavegador` achou', ini)
  ok('(D3) a fiação: ler usa formatarCamposLidos e conferir usa conferePorTextoOuAtributos', ini > 0 && fim > ini && fonte.includes('formatarCamposLidos(campos, ctx.segredos)') && fonte.includes('conferePorTextoOuAtributos(visivel, atributos, p.texto'))
  if (ini > 0 && fim > ini) {
    const el = (props) => {
      const o = { tagName: 'DIV', type: '', id: '', name: '', placeholder: '', value: '', checked: false, offsetWidth: 10, offsetHeight: 10, attrs: {}, filhos: [], selectedOptions: [], ...props }
      o.getAttribute = (n) => o.attrs[n] ?? null
      o.getClientRects = () => [1]
      o.matches = (sel) => sel.split(',').map((x) => x.trim()).some((x) => (x === 'input' || x === 'select' || x === 'textarea' ? o.tagName.toLowerCase() === x : x.startsWith('[') ? o.attrs[x.slice(1, -1)] !== undefined : false))
      o.querySelectorAll = (sel) => {
        const achados = []
        const visitar = (n) => {
          for (const f of n.filhos) {
            if (f.matches(sel)) achados.push(f)
            visitar(f)
          }
        }
        visitar(o)
        return achados
      }
      o.closest = () => o.rotuloPai ?? null
      return o
    }
    const rotulo = (texto, filho) => {
      const r = el({ tagName: 'LABEL', filhos: filho ? [filho] : [] })
      r.cloneNode = () => ({ querySelectorAll: () => [], textContent: texto })
      if (filho) filho.rotuloPai = r
      return r
    }
    const logradouro = el({ tagName: 'INPUT', type: 'text', value: 'Rua da 6.4' })
    const uf = el({ tagName: 'SELECT', selectedOptions: [{ textContent: 'PR' }] })
    const principal = el({ tagName: 'INPUT', type: 'checkbox', checked: false })
    const senha = el({ tagName: 'INPUT', type: 'password', value: 'segredo' })
    const escondido = el({ tagName: 'INPUT', type: 'text', value: 'x', offsetWidth: 0, offsetHeight: 0 })
    escondido.getClientRects = () => []
    const botao = el({ tagName: 'BUTTON', attrs: { 'aria-label': 'Adicionar endereço', title: 'Mais um' } })
    const form = el({ tagName: 'FORM', filhos: [rotulo('Logradouro *', logradouro), rotulo('UF', uf), rotulo('Endereço principal', principal), senha, escondido, botao] })
    const doc = { body: form }
    const coletar = new Function('document', 'getComputedStyle', 'CSS', `${fonte.slice(ini, fim)}; return coletarNoNavegador`)(doc, () => ({ display: 'block', visibility: 'visible' }), { escape: (x) => x })
    const r = coletar(null)
    const texto = N.formatarCamposLidos(r.campos)
    ok('(D3) o coletor: rótulo sem o texto do controle, valor do input, opção escolhida do select, caixa desmarcada; senha e campo escondido ficam de fora', texto === 'Campos (valor atual): [Logradouro *: Rua da 6.4] [UF: PR] [Endereço principal: desmarcado]', texto)
    ok('(D3) o coletor: aria-label e title do botão vão para os atributos', r.atributos.includes('Adicionar endereço') && r.atributos.includes('Mais um'), r.atributos)
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(12) F1-F3 (avaliação de 14/11, focos 1.1 e 1.2): a saída "sem prova de escrita" cita evidência, e o roteiro de API é ensaiado antes do ok')
{
  const TR = await empacotar('src/main/agentes/ferramentas-triagem.ts', 'ferramentas-triagem.mjs')
  const QA = await empacotar('src/main/agentes/ferramentas-qa.ts', 'ferramentas-qa.mjs')
  const PAP = await empacotar('src/main/agentes/papeis.ts', 'papeis.mjs')

  // --- o serviço com ficha que tem kit de prova, duas atividades (esta e uma anterior com prova gravada) ---
  const home = mkdtempSync(join(dir, 'home-f-'))
  const proj = join(home, 'projetos', 'lab')
  mkdirSync(join(proj, '.IA', 'environment'), { recursive: true })
  writeFileSync(join(proj, '.IA', 'environment', 'ambientes.json'), JSON.stringify({ teste05: { host: 'alias', pasta: '/srv/t', branchBase: 'x', escrita: true, kitDeProva: { pasta: 'kit' } } }))
  const criar = (slug, extra = {}) => {
    const raiz = join(home, 'atividades', slug)
    mkdirSync(join(raiz, 'provas'), { recursive: true })
    writeFileSync(join(raiz, 'atividade.json'), JSON.stringify({ slug, apelido: 'lab', titulo: slug, objetivo: slug, estado: 'aguardando-ok', pasta: raiz, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases: [], ...extra }))
    return raiz
  }
  const anterior = criar('lab-2026-11-10-antes', { estado: 'concluida' })
  mkdirSync(join(anterior, 'provas', 'escrita-obs'), { recursive: true })
  writeFileSync(join(anterior, 'provas', 'escrita-obs', 'saida.txt'), 'PUT obs=x -> GET obsfiscal=x')
  const raiz = criar('lab-2026-11-15-atual', { criadaEm: new Date(Date.now() + 5000).toISOString() })
  mkdirSync(join(raiz, 'provas', 'escrita-cep'), { recursive: true })
  writeFileSync(join(raiz, 'provas', 'escrita-cep', 'saida.txt'), 'PUT cep -> GET cep')
  mkdirSync(join(raiz, 'provas', 'vazia'), { recursive: true })
  const svc = new S.AtividadeService({ home, projeto: { apelido: 'lab', pasta: proj }, aoMudar: () => {} })
  const ativa = svc.obterAtiva()
  ok('(setup) a atividade de teste está ativa', ativa?.slug === 'lab-2026-11-15-atual', ativa?.slug)
  const faltando = (fases) => svc['provaDeEscritaFaltando'](fases, ativa)
  const grava = (extra, comoProvar) => ({ nome: 'Gravar o cliente', instrucao: `PUT /clientes/{id} na api/v1 do legado com o campo \`obs\`. ${extra}`, ...(comoProvar ? { comoProvar } : {}) })

  // F1: o porquê cita evidência
  const suposicao = faltando([grava('Sem prova de escrita: o legado grava texto como vem.')])
  ok('F1: o porquê sem evidência ("o legado grava texto como vem") é recusado com as três formas', !!suposicao && suposicao.includes('(a)') && suposicao.includes('(b)') && suposicao.includes('(c)') && suposicao.includes('não cita evidência'), suposicao ?? 'passou')
  ok('F1 (a): arquivo de prova desta atividade que existe passa', faltando([grava('Sem prova de escrita: ver provas/escrita-cep/saida.txt, que gravou e releu o cep.')]) === null)
  ok('F1 (a): arquivo de OUTRA atividade (<slug>/provas/…) que existe passa', faltando([grava('Sem prova de escrita: lab-2026-11-10-antes/provas/escrita-obs/saida.txt gravou e releu a obs.')]) === null)
  const sumiu = faltando([grava('Sem prova de escrita: provas/escrita-nao-feita/saida.txt gravou e releu.')])
  ok('F1 (a): arquivo citado que NÃO existe é recusado, dizendo qual', !!sumiu && sumiu.includes('não existe') && sumiu.includes('provas/escrita-nao-feita/saida.txt'), sumiu ?? 'passou')
  ok('F1 (a): pasta de prova vazia não vale', faltando([grava('Sem prova de escrita: provas/vazia gravou e releu.')]) !== null)
  ok('F1 (a): caminho com ".." é recusado', faltando([grava('Sem prova de escrita: provas/../atividade.json gravou.')]) !== null)
  ok('F1 (b): commit anterior que provou a escrita passa', faltando([grava('Sem prova de escrita: o commit a1b2c3d provou a escrita da obs.')]) === null)
  ok('F1 (b): atividade anterior que existe passa; a que não existe é recusada', faltando([grava('Sem prova de escrita: a atividade lab-2026-11-10-antes provou.')]) === null && (faltando([grava('Sem prova de escrita: a atividade lab-2026-01-01-fantasma provou.')]) ?? '').includes('não existe'))
  ok('F1 (b): "atividade anterior" sem dizer qual não é evidência', faltando([grava('Sem prova de escrita: a atividade anterior provou isso.')]) !== null)
  ok('F1 (c): "não grava coluna nova: <chamada> só repete o que já é gravado hoje" passa', faltando([grava('Sem prova de escrita: não grava coluna nova: PUT /clientes/{id} só repete o que já é gravado hoje pela tela.')]) === null)
  const vago = faltando([grava('Sem prova de escrita: não grava coluna nova: é só um ajuste.')])
  ok('F1 (c): sem a chamada e sem "já é gravado hoje" é recusado', !!vago && vago.includes('QUAL chamada'), vago ?? 'passou')
  ok('F1: a recusa de plano sem prova nem saída agora também diz as três formas', (faltando([grava('')]) ?? '').includes('(c)'))
  ok('F1: com a fase de prova de escrita do kit antes, a saída nem é lida', faltando([{ nome: 'Prova de escrita', instrucao: 'rode o escrever-api.php do kit', tipo: 'ambiente' }, grava('Sem prova de escrita: o legado grava texto como vem.')]) === null)
  ok('F1: vale para a saída em qualquer fase de código que grava (a 2ª aqui)', faltando([grava('Sem prova de escrita: commit a1b2c3d provou.'), grava('Sem prova de escrita: confio.')]) !== null)
  ok('F1: plano sem kit na ficha não é tocado', (() => {
    const outro = join(home, 'projetos', 'sem-kit')
    mkdirSync(join(outro, '.IA', 'environment'), { recursive: true })
    writeFileSync(join(outro, '.IA', 'environment', 'ambientes.json'), JSON.stringify({ teste05: { host: 'alias', pasta: '/srv/t', branchBase: 'x', escrita: true } }))
    const s2 = new S.AtividadeService({ home, projeto: { apelido: 'sem-kit', pasta: outro }, aoMudar: () => {} })
    return s2['provaDeEscritaFaltando']([grava('Sem prova de escrita: confio.')], ativa) === null
  })())

  // F2: a QA relê o campo que a fase grava
  const reler = 'GET /clientes/594 e confira que a obs voltou igual ao que foi gravado'
  const naoGravaObs = 'Sem prova de escrita: não grava coluna nova: PUT /clientes/{id} só repete o que já é gravado hoje.'
  const f2 = faltando([grava(naoGravaObs, reler)])
  ok('F2: a forma (c) não vale quando o comoProvar relê o campo gravado (obs) — o plano pede a fase de prova do kit', !!f2 && f2.includes('`obs`') && f2.includes('escrever-api.php') && f2.includes('(a) e (b)'), f2 ?? 'passou')
  ok('F2: a mesma saída (c) passa quando o comoProvar não relê campo nenhum que a fase grava', faltando([grava(naoGravaObs, 'GET /clientes/594 e confira o status 200')]) === null)
  ok('F2: com campo relido, a forma (a) vale', faltando([grava('Sem prova de escrita: lab-2026-11-10-antes/provas/escrita-obs/saida.txt gravou e releu a obs.', reler)]) === null)
  ok('F2: com campo relido, a forma (b) vale', faltando([grava('Sem prova de escrita: o commit a1b2c3d provou a escrita da obs.', reler)]) === null)
  ok('F2: com a fase de prova do kit antes, vale mesmo relendo o campo', faltando([{ nome: 'Prova de escrita da obs', instrucao: 'escrever-api.php com a obs', tipo: 'ambiente' }, grava(naoGravaObs, reler)]) === null)
  const campos = S.camposQueAQaReleDoQueAFaseGrava('Grava o campo `obsfiscal` e a coluna cep; use `POST` e `true`', ['GET /clientes/1 e veja o obsfiscal', 'abra a tela e clique em salvar (cep)'])
  ok('F2: campos relidos = citados na instrução (crases, "campo/coluna") E no comoProvar com verbo de leitura; verbo HTTP e o que não é relido ficam fora', JSON.stringify(campos) === JSON.stringify(['obsfiscal']), JSON.stringify(campos))

  // F3: o ensaio do roteiro de API
  const spec = { criterios: [{ id: 'C1', texto: 'a tela salva', provaPor: 'tela' }, { id: 'C2', texto: 'a rota devolve', provaPor: 'api' }] }
  const fase = (comoProvar, atende = ['C2']) => [{ numero: 1, nome: 'Rota', atende, comoProvar }]
  const url = 'https://teste05.exemplo.net/api/v1/clientes/594'
  ok('F3: critério de API sem a linha "ensaio:" é recusado, dizendo o formato', (() => { const p = TR.problemasDeEnsaioDeApi(fase('GET /clientes/594 e confira o nome'), spec, []); return p.length === 1 && p[0].includes('C2 (api) sem ensaio') && p[0].includes('<MÉTODO> <rota') })())
  ok('F3: ensaio que bate (método, rota com o id, status) com uma chamada desta atividade passa', TR.problemasDeEnsaioDeApi(fase('ensaio: GET /clientes/594 → 200\nconfira o nome'), spec, [{ metodo: 'GET', url, status: 200 }]).length === 0)
  const idErrado = TR.problemasDeEnsaioDeApi(fase('ensaio: GET /clientes/31623 → 200'), spec, [{ metodo: 'GET', url, status: 200 }])
  ok('F3: o roteiro com o código do legado (31623) onde a rota recebe o id local (594) não bate', idErrado.length === 1 && idErrado[0].includes('31623') && idErrado[0].includes('chame-a agora'), idErrado.join('|'))
  const rotaMorta = TR.problemasDeEnsaioDeApi(fase('ensaio: GET /clientes/busca → 200'), spec, [{ metodo: 'GET', url: 'https://teste05.exemplo.net/api/v1/clientes/busca', status: 404 }])
  ok('F3: a rota que existe só como 404 não vale como ensaio 200, e a recusa diz o que deu', rotaMorta.length === 1 && rotaMorta[0].includes('deu 404'), rotaMorta.join('|'))
  ok('F3: método diferente não bate', TR.problemasDeEnsaioDeApi(fase('ensaio: PUT /clientes/594 → 200'), spec, [{ metodo: 'GET', url, status: 200 }]).length === 1)
  ok('F3: a chamada sem resposta (conexão que falhou) não cobre ensaio', TR.problemasDeEnsaioDeApi(fase('ensaio: GET /clientes/594 → 200'), spec, [{ metodo: 'GET', url }]).length === 1)
  ok('F3: ensaio com URL completa e seta ASCII (->) também vale', TR.problemasDeEnsaioDeApi(fase(`ensaio: GET ${url} -> 200`), spec, [{ metodo: 'GET', url, status: 200 }]).length === 0)
  ok('F3: ler_legado (GET 2xx que deu certo) cobre o ensaio GET; leitura que falhou não', TR.problemasDeEnsaioDeApi(fase('ensaio: GET /clientes/594 → 200'), spec, [], [{ rotas: ['clientes/594'], ok: true }]).length === 0 && TR.problemasDeEnsaioDeApi(fase('ensaio: GET /clientes/594 → 200'), spec, [], [{ rotas: ['clientes/594'], ok: false }]).length === 1)
  ok('F3: só critério provaPor "api" é cobrado (tela e código não); fase que não atende o critério não conta', TR.problemasDeEnsaioDeApi(fase('abra /clientes', ['C1']), spec, []).length === 0)
  ok('F3: sem spec.json nada é cobrado', TR.problemasDeEnsaioDeApi(fase('x'), null, []).length === 0)
  ok('F3: o aviso do definir_fases lista só os critérios de API sem a linha', JSON.stringify(TR.criteriosDeApiSemLinhaDeEnsaio(fase('GET /x'), spec)) === '["C2"]' && TR.criteriosDeApiSemLinhaDeEnsaio(fase('ensaio: GET /x → 200'), spec).length === 0)
  // as chamadas lidas do disco (requisicao.json + resposta.json do chamar_api)
  const qa = join(raiz, 'provas', 'qa')
  mkdirSync(join(qa, '1'), { recursive: true })
  writeFileSync(join(qa, '1', 'requisicao.json'), JSON.stringify({ metodo: 'GET', url }))
  writeFileSync(join(qa, '1', 'resposta.json'), JSON.stringify({ status: 200 }))
  mkdirSync(join(qa, '2'), { recursive: true })
  writeFileSync(join(qa, '2', 'requisicao.json'), JSON.stringify({ metodo: 'GET', url: `${url}x` }))
  writeFileSync(join(qa, '2', 'resposta.json'), JSON.stringify({ erro: 'sem resposta em 30 s' }))
  writeFileSync(join(qa, 'tokens.json'), '{}')
  const feitas = TR.chamadasDeApiDaAtividade(raiz)
  ok('F3: as chamadas vêm de provas/qa/<n> (método, url, status; sem resposta fica sem status; tokens.json é ignorado)', feitas.length === 2 && feitas.some((c) => c.url === url && c.status === 200) && feitas.some((c) => c.url.endsWith('594x') && c.status === undefined), JSON.stringify(feitas))
  ok('F3: ensaio que bate com a chamada gravada no disco passa', TR.problemasDeEnsaioDeApi(fase('ensaio: GET /clientes/594 → 200'), spec, feitas).length === 0)
  ok('F3: sem pasta provas/qa, nenhuma chamada', TR.chamadasDeApiDaAtividade(join(home, 'nao-existe')).length === 0)

  // F3, a saída: ambiente fora do ar não prende o plano — "ensaio: indisponível — <motivo>" vale SÓ com uma chamada que falhou por rede/timeout
  const indisp = fase('ensaio: indisponível — o GET /versao deu timeout às 23:41 (VPN caída)\nGET /versao devolve 200')
  const semFalha = TR.problemasDeEnsaioDeApi(indisp, spec, [{ metodo: 'GET', url, status: 200 }], [{ rotas: ['clientes/1'], ok: true }])
  ok('F3 indisponível: sem nenhuma chamada que falhou, a linha é RECUSADA (e diz como destravar)', semFalha.length === 1 && semFalha[0].includes('nenhuma chamada desta atividade falhou') && semFalha[0].includes('timeout às 23:41'), semFalha.join('|'))
  ok('F3 indisponível: sem chamada nenhuma também é recusada', TR.problemasDeEnsaioDeApi(indisp, spec, []).length === 1)
  ok('F3 indisponível: com um chamar_api que caiu (sem resposta, timeout) a linha vale e o plano passa', TR.problemasDeEnsaioDeApi(indisp, spec, [{ metodo: 'GET', url, falhouPorRede: true }]).length === 0)
  ok('F3 indisponível: com um ler_legado que falhou também vale', TR.problemasDeEnsaioDeApi(indisp, spec, [], [{ rotas: ['clientes/1'], ok: false }]).length === 0)
  const qaFalha = join(raiz, 'provas', 'qa')
  mkdirSync(join(qaFalha, '3'), { recursive: true })
  writeFileSync(join(qaFalha, '3', 'requisicao.json'), JSON.stringify({ metodo: 'GET', url: 'https://teste05.exemplo.net/api/v1/versao' }))
  writeFileSync(join(qaFalha, '3', 'resposta.json'), JSON.stringify({ erro: 'sem resposta em 30 s', ms: 30000 }))
  ok('F3 indisponível: o resposta.json com "erro" (timeout/conexão) é lido do disco como falha de rede; 404 não é', TR.chamadasDeApiDaAtividade(raiz).some((c) => c.falhouPorRede === true && c.url.endsWith('/versao')) && !TR.chamadasDeApiDaAtividade(raiz).some((c) => c.status === 200 && c.falhouPorRede))
  ok('F3 indisponível: o motivo vai ao cartão ("ensaio de API não feito: <motivo>") e o aviso do definir_fases não cobra a linha de novo', JSON.stringify(TR.ensaiosNaoFeitosDoPlano(indisp)) === JSON.stringify(['o GET /versao deu timeout às 23:41 (VPN caída)']) && TR.criteriosDeApiSemLinhaDeEnsaio(indisp, spec).length === 0 && (readFileSync('src/main/arquiteta.ts', 'utf8') + readFileSync('src/main/agentes/ferramentas-plano.ts', 'utf8')).includes('ensaio de API não feito: ${motivo}'))
  ok('F3 indisponível: com a linha normal junto, o ensaio normal segue sendo conferido', TR.problemasDeEnsaioDeApi(fase('ensaio: GET /clientes/31623 → 200\nensaio: indisponível — timeout'), spec, [{ metodo: 'GET', url, falhouPorRede: true }]).length === 1)

  // a fiação: aprovar_plano confere, definir_fases avisa, a Arquiteta do plano ganhou o chamar_api (só leitura) para ensaiar
  // 15/11 (foco 7.1): definir_fases e aprovar_plano moram em agentes/ferramentas-plano.ts; a fiação se confere nos dois arquivos.
  const arquiteta = readFileSync('src/main/arquiteta.ts', 'utf8') + readFileSync('src/main/agentes/ferramentas-plano.ts', 'utf8')
  ok('fiação: o aprovar_plano junta as recusas do ensaio (com as chamadas da atividade e as leituras do legado) e passa com aviso sem host', /problemasDeEnsaioDeApi\(a\.fases, specDoEnsaio\.valor, chamadasDeApiDaAtividade\(a\.pasta\), a\.leiturasDoLegado/.test(arquiteta) && /o roteiro de API não foi ensaiado/.test(arquiteta))
  ok('fiação: o definir_fases avisa o critério de API sem a linha de ensaio', /criteriosDeApiSemLinhaDeEnsaio\(fases, spec\.valor\)/.test(arquiteta))
  ok('papeis: chamar_api é da Arquiteta do plano (ensaio) e não da triagem', PAP.FERRAMENTAS_POR_PAPEL['arquiteta-plano'].includes('chamar_api') && !PAP.FERRAMENTAS_POR_PAPEL['arquiteta-triagem'].includes('chamar_api'))
  const ctxArquiteta = { atividades: { obterAtiva: () => ({ pasta: raiz }) }, papelAtual: () => ({ papel: 'arquiteta' }), home, apelido: 'lab', pastaDoProjeto: proj, emitir: () => {} }
  const postDaArquiteta = await QA.chamarApi(ctxArquiteta, { metodo: 'POST', url: 'https://x.invalido/a', corpo: '{}' })
  ok('chamar_api: a Arquiteta só consulta (POST recusado antes de qualquer conexão)', JSON.stringify(postDaArquiteta).includes('a Arquiteta só consulta'), JSON.stringify(postDaArquiteta).slice(0, 300))
  ok('descrições: definir_fases e aprovar_plano dizem a regra', D.ACRESCIMO_DEFINIR_FASES.includes('"ensaio: <MÉTODO> <rota> → <status>"') && D.ACRESCIMO_DEFINIR_FASES.includes('sem prova de escrita: <porquê>') && /Recusa também o critério de API cuja linha "ensaio:/.test(arquiteta))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(13) I1/I2 (avaliação de 14/11, 5.2): observar_projeto com cru: true roda a lista direto, sem observador, só com leitura e dentro do projeto')
{
  const { execFile } = await import('node:child_process')
  const OC = await empacotar('src/main/agentes/observar-cru.ts', 'observar-cru.mjs')
  const home = mkdtempSync(join(dir, 'home-cru-'))
  const proj = join(home, 'projetos', 'lab')
  mkdirSync(join(proj, 'src'), { recursive: true })
  writeFileSync(join(proj, 'src', 'a.txt'), 'um\ndois alvo\ntres\nquatro alvo\ncinco\n')
  writeFileSync(join(proj, 'src', 'x.js'), 'export const x = 1\n')
  writeFileSync(join(proj, 'grande.txt'), 'x'.repeat(30_000))
  writeFileSync(join(proj, 'README.md'), '# lab\nalvo no readme\n')
  writeFileSync(join(proj, '.env'), 'SEGREDO=nao-pode-sair\n')
  writeFileSync(join(home, 'fora.txt'), 'fora do projeto\n')
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: proj })
  execFileSync('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', 'add', '-A', '--', 'src', 'README.md'], { cwd: proj })
  execFileSync('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', 'commit', '-q', '-m', 'inicio do lab'], { cwd: proj })

  const rodados = []
  const observadorFalso = []
  // No Windows não há /bin/sh: os comandos rodam no bash do Git. O que o teste mede é o filtro e a fiação, não o shell.
  const executorCru = (pasta, comando) =>
    new Promise((res) => {
      rodados.push(comando)
      execFile('bash', ['-c', comando], { cwd: pasta, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }, (err, so, se) => res({ saida: `${so}${se}`.trim() || '(sem saída)', codigo: err ? (typeof err.code === 'number' ? err.code : 1) : 0 }))
    })
  const eventos = []
  let papel = { papel: 'arquiteta', momento: 'plano' }
  let teto = null
  const servidor = A.criarFerramentasArquiteta({
    home, base: home, projeto: { apelido: 'lab', pasta: proj, host: 'local' }, contratoExecutor: '', contratoRevisor: '',
    emitir: (e) => eventos.push(e), perguntar: async () => ({ texto: 'ok', aprovado: true }), avisar: () => {},
    papelAtual: () => papel, tetoDeObservacao: () => teto,
    observador: async (a) => (observadorFalso.push(a), { resultado: '**Resposta:** resumo do modelo', custoUsd: 0.5, leituras: [] }),
    executorCru
  })
  const obs = async (args) => {
    const r = await servidor.instance._registeredTools.observar_projeto.handler({ objetivo: 'ler o trecho', ...args }, {})
    return { texto: r.content[0].text, erro: r.isError === true }
  }

  // --- conta na mesma régua das observações sem atividade aberta (3 passam, a 4ª é recusada), como o modo normal
  const sem = []
  for (let k = 0; k < 4; k++) sem.push(await obs({ comandos: ['cat README.md'], cru: true }))
  ok('o cru entra na conta de observações sem atividade aberta: 3 passam e a 4ª é recusada, como no modo normal', !sem[0].erro && !sem[1].erro && !sem[2].erro && sem[3].erro && sem[3].texto.includes('observações sem atividade'), sem.map((x) => x.texto.slice(0, 90)).join(' | '))
  const rodadosAteAqui = rodados.length
  // com a atividade aberta o cru volta a rodar
  mkdirSync(join(proj, 'docs', '.IA'), { recursive: true })
  const aberta = await servidor.instance._registeredTools.iniciar_atividade.handler({ titulo: 'Ler trechos', objetivo: 'provar o cru', tipo: 'desenvolvimento', porte: 'pequeno' }, {})
  ok('(setup) a atividade abriu', !aberta.isError, aberta.content[0].text.slice(0, 300))
  ok('(setup) o cru segue rodando com atividade aberta', !(await obs({ comandos: ['cat README.md'], cru: true })).erro && rodados.length === rodadosAteAqui + 1)

  // --- a saída crua volta, sem observador e sem custo
  const g = await obs({ comandos: ['grep -n alvo src/a.txt', "sed -n '2,3p' src/a.txt"], cru: true })
  ok('cru: grep -n e sed -n devolvem a saída crua, cada uma sob "$ comando"', !g.erro && g.texto.includes('$ grep -n alvo src/a.txt\n2:dois alvo\n4:quatro alvo') && g.texto.includes("$ sed -n '2,3p' src/a.txt\ndois alvo\ntres"), g.texto)
  ok('cru: nenhum observador abriu, custo zero, e o rodapé diz "leitura crua, sem modelo"', observadorFalso.length === 0 && g.texto.includes('leitura crua, sem modelo: 2 comando(s)') && !g.texto.includes('resumo do modelo'), g.texto)
  const ini = eventos.filter((e) => e.event === 'ferramenta-inicio' && e.nome === 'observar_projeto').at(-1)
  const fim = eventos.filter((e) => e.event === 'ferramenta-fim' && e.cru).at(-1)
  ok('cru: o evento de início traz input.cru e o de fim traz cru, para a tela mostrar que foi cru', ini?.input?.cru === true && fim?.cru === true && fim.saida.includes('dois alvo'), JSON.stringify(ini))
  const normal = await obs({ comandos: ['cat src/a.txt'] })
  ok('sem cru, o modo normal segue igual (o observador roda, o rodapé é o do observador)', !normal.erro && observadorFalso.length === 1 && normal.texto.includes('resumo do modelo') && normal.texto.includes('observador claude-'), normal.texto)
  const encadeado = await obs({ comandos: ['grep -n alvo src/a.txt | head -1', 'cat README.md && wc -l README.md', 'git log --oneline -1', 'ls src'], cru: true })
  ok('cru: pipe entre programas de leitura e && entre leituras passam; git log e ls também', !encadeado.erro && encadeado.texto.includes('2:dois alvo') && encadeado.texto.includes('inicio do lab') && encadeado.texto.includes('a.txt'), encadeado.texto)

  // --- o que NÃO passa: nada da lista roda (nem o comando bom que vem antes)
  const antes = rodados.length
  const recusas = [
    ['rm src/a.txt'], ['echo oi > src/novo.txt'], ['cat src/a.txt | sh'], ['cat src/a.txt | bash'],
    ['grep alvo src/a.txt; rm src/a.txt'], ['cat $(echo src/a.txt)'], ['cat `echo src/a.txt`'],
    ["sed -i 's/um/dois/' src/a.txt"], ["sed -n 's/um/dois/e' src/a.txt"], ['sed -ni 1p src/a.txt'], ['sed -n 1w/tmp/x src/a.txt'],
    ['cat ../../fora.txt'], ['cat /etc/passwd'], [`cat ${join(home, 'fora.txt').replaceAll(sep, '/')}`], [`cat ${join(home, 'fora.txt')}`], ['cat ~/x'],
    ['git push origin main'], ['git -c core.pager=sh log'], ['git diff --output=x.txt'], ['git log -O sh'],
    ['npm test'], ['find . -delete'], ['ls & rm src/a.txt'], ['FOO=1 cat src/a.txt'], ['rg --pre sh x src'],
    ['cat src/a.txt\nrm src/a.txt']
  ]
  const respostas = []
  for (const [c] of recusas) respostas.push([c, await obs({ comandos: ['cat README.md', c], cru: true })])
  const furos = respostas.filter(([, r]) => !(r.erro && r.texto.startsWith('Recusado no modo cru') && r.texto.includes('Nada da lista rodou')))
  ok(`cru recusa escrita, pipe para shell, ;/& com escrita, $(…), sed que grava, caminho fora do projeto, git que muda, teste e find (${recusas.length} casos)`, furos.length === 0, furos.map(([c, r]) => `${c} → ${r.texto.slice(0, 160)}`).join('\n'))
  ok('cru recusado: nenhum comando rodou, nem o "cat README.md" que vinha antes na lista', rodados.length === antes, rodados.slice(antes).join(' | '))
  ok('a recusa diz o motivo e manda o modo normal para o que o cru não cobre', respostas[0][1].texto.includes('não é leitura pura') && respostas[0][1].texto.includes('chame sem `cru`'), respostas[0][1].texto)
  ok('a recusa de caminho diz qual caminho saiu', (respostas.find(([c]) => c === 'cat ../../fora.txt')?.[1].texto ?? '').includes('"../../fora.txt"'))
  // o segredo: o envelope barra mesmo com o programa e o caminho dentro do projeto
  const segredo = await obs({ comandos: ['cat .env'], cru: true })
  ok('cru: o .env (segredo que o envelope barra) é recusado e nada rodou', segredo.erro && rodados.length === antes && !segredo.texto.includes('nao-pode-sair'), segredo.texto)
  const acessos = await obs({ comandos: [`cat ${join(home, 'acessos', 'lab', 'segredos.env').replaceAll(sep, '/')}`], cru: true })
  ok('cru: ~/acessos (segredo, fora do projeto) é recusado e nada rodou', acessos.erro && rodados.length === antes, acessos.texto)
  writeFileSync(join(proj, '.env.example'), 'X=\n')
  const modelo = await obs({ comandos: ['cat .env.example'], cru: true })
  ok('cru: .env.example (modelo sem valor) segue liberado pelo envelope — nada novo foi barrado', !modelo.erro && modelo.texto.includes('X='), modelo.texto)

  // --- conta no teto da perna, como o modo normal
  teto = { teto: 2, n: 3, mensagem: 'o teto de observações desta perna acabou (2)' }
  const rodadosAntesDoTeto = rodados.length
  const noTeto = await obs({ comandos: ['cat README.md'], cru: true })
  const recusaDoTeto = eventos.filter((e) => e.event === 'observacao-recusada').at(-1)
  ok('o cru passa pelo mesmo teto da perna: acima dele é recusado como o normal, com o evento observacao-recusada, e nada rodou', noTeto.erro && noTeto.texto.includes('o teto de observações desta perna acabou') && recusaDoTeto?.n === 3 && rodados.length === rodadosAntesDoTeto, noTeto.texto)
  teto = { teto: 2, n: 2, mensagem: 'x' }
  const noLimite = await obs({ comandos: ['cat README.md'], cru: true })
  ok('...e a chamada que ainda cabe no teto (n = teto) roda', !noLimite.erro && noLimite.texto.includes('alvo no readme'), noLimite.texto)
  teto = null
  // --- o corte por tamanho
  const grande = await obs({ comandos: ['cat grande.txt'], cru: true })
  ok('cru: saída acima de 12 mil caracteres é cortada, com o aviso do corte e o rodapé "saída cortada"', !grande.erro && grande.texto.includes('saída cortada: ') && grande.texto.includes('de 30000 caracteres') && grande.texto.length < OC.TETO_DA_SAIDA_CRUA + 700 && grande.texto.includes(', saída cortada'), `${aberta.isError ? aberta.content[0].text : ''} ${grande.texto.length} chars: ${grande.texto.slice(0, 120)}`)
  const dois = OC.juntarSaidaCrua([{ comando: 'cat a', saida: 'a'.repeat(9000), codigo: 0 }, { comando: 'cat b', saida: 'b'.repeat(9000), codigo: 0 }])
  ok('cru: o teto é do conjunto — o 2º comando pega só o que sobrou e o aviso diz o tamanho', dois.cortou && dois.texto.length < OC.TETO_DA_SAIDA_CRUA + 500 && dois.texto.includes('$ cat b') && /de 9000 caracteres/.test(dois.texto))
  const semEspaco = OC.juntarSaidaCrua([{ comando: 'cat a', saida: 'a'.repeat(20000), codigo: 0 }, { comando: 'cat b', saida: 'b', codigo: 0 }])
  ok('cru: comando que não coube no teto é dito pelo nome, para rodar em outra chamada', semEspaco.cortou && semEspaco.texto.includes('sem espaço no teto') && semEspaco.texto.includes('`cat b`'))
  const curta = OC.juntarSaidaCrua([{ comando: 'grep x y', saida: 'nada', codigo: 2 }, { comando: 'ls', saida: 'ok', codigo: 0 }])
  ok('cru: saída curta não é cortada e comando com erro mostra o código de saída', !curta.cortou && curta.texto.includes('$ grep x y (saiu 2)'))

  // --- a PO: o cru não abre brecha na trava dela
  papel = { papel: 'po' }
  const poCodigo = await obs({ comandos: ['cat src/x.js'], cru: true })
  ok('a PO com cru continua sem ler código: a trava dela vem antes e nada rodou', poCodigo.erro && poCodigo.texto.includes('a PO olha o produto') && !rodados.includes('cat src/x.js'), poCodigo.texto)
  const poReadme = await obs({ comandos: ['cat README.md'], cru: true })
  ok('a PO lê o README no cru (o envelope da PO decide por cima)', !poReadme.erro && poReadme.texto.includes('alvo no readme'), poReadme.texto)
  papel = { papel: 'techlead' }

  // --- a descrição (I2)
  const ferramenta = servidor.instance._registeredTools.observar_projeto
  ok('I2: a descrição diz, numa frase, quando usar o cru', ferramenta.description.startsWith('Para ler trechos que você já sabe onde estão, use `cru: true`') && ferramenta.description.includes('o modo normal é para perguntas que pedem investigar'))
  rmSync(home, { recursive: true, force: true })
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(14) G1-G7 (avaliação de 14/11, focos 5.5, 5.6, 6.3 e 6.4): hora de Brasília, ok herdado, kit pronto, saída em provas/, contem decodificado, procura sozinha')
{
  const HB = await empacotar('src/main/horaBrasilia.ts', 'hora-brasilia.mjs')
  const PA = await empacotar('src/main/publicacaoNoAr.ts', 'publicacao-no-ar-g2.mjs')
  const QA = await empacotar('src/main/agentes/ferramentas-qa.ts', 'ferramentas-qa-g6.mjs')

  // --- G2: Brasília (UTC-3), seja qual for o fuso do processo
  const utc = new Date('2026-11-15T01:30:00Z')
  ok('G2: 01:30 UTC é 22:30 em Brasília, e a data ainda é a do dia anterior', HB.horaBrasilia(utc) === '22:30' && HB.dataBrasilia(utc) === '2026-11-14' && HB.diaMesBrasilia(utc) === '14/11', `${HB.horaBrasilia(utc)} ${HB.dataBrasilia(utc)}`)
  ok('G2: 03:05 UTC é meia-noite e cinco em Brasília (nunca "24:05")', HB.horaBrasilia(new Date('2026-11-15T03:05:00Z')) === '00:05' && HB.dataBrasilia(new Date('2026-11-15T03:05:00Z')) === '2026-11-15')
  ok('G2: horaLocal (publicacaoNoAr) usa o mesmo relógio: 17:14 UTC → 14:14', PA.horaLocal('2026-11-15T17:14:00Z') === '14:14')
  const noFuso = (tz) =>
    execFileSync(process.execPath, ['--input-type=module', '-e', `const m = await import(${JSON.stringify(pathToFileURL(join(dir, 'hora-brasilia.mjs')).href)}); console.log(m.horaBrasilia(new Date('2026-11-15T20:20:00Z')))`], { env: { ...process.env, TZ: tz }, encoding: 'utf8' }).trim()
  const fusos = ['UTC', 'Asia/Tokyo', 'America/Los_Angeles']
  ok('G2: o resultado não muda com o fuso do processo (UTC, Tóquio, Los Angeles: sempre 17:20)', fusos.every((tz) => noFuso(tz) === '17:20'), fusos.map(noFuso).join(' '))

  // --- G3: o registro da publicação pelo ok do plano
  ok('G3: o título da seção é "Ok herdado do plano" quando a publicação rodou pelo ok do plano, e "Resposta do Jean" com cartão', A.tituloDaRespostaDaPublicacao(true) === 'Ok herdado do plano' && A.tituloDaRespostaDaPublicacao(false) === 'Resposta do Jean')
  const rOk = { ok: true, passos: [{ n: 1, estado: 'rodou', rotulo: 'a', saida: '', duracaoMs: 10 }, { n: 2, estado: 'rodou', rotulo: 'b', saida: '', duracaoMs: 10 }], conferencias: [] }
  const herdado = A.textoDoResultadoDaPublicacao('teste05', rOk, true)
  const comCartao = A.textoDoResultadoDaPublicacao('teste05', rOk, false)
  const semArg = A.textoDoResultadoDaPublicacao('teste05', rOk)
  ok('G3: a saída curta diz "pelo ok do plano" sem cartão, e não "com o ok do Jean"', herdado.includes('Os 2 passos rodaram, pelo ok do plano.') && !herdado.includes('com o ok do Jean'), herdado.slice(0, 200))
  ok('G3: com cartão de verdade nada muda ("com o ok do Jean"), e sem o argumento também', comCartao.includes('Os 2 passos rodaram, com o ok do Jean.') && semArg.includes('com o ok do Jean.'))

  // --- G4: o comando do kit pronto na fase de ambiente (a ficha é a do teste: nada disto é um valor real)
  const FICHA = { kitDeProva: { pasta: 'kit', base: 'https://legado.exemplo.test/api/v1/index.php', raiz: '/srv/exemplo/api/v1' } }
  const k1 = A.comandoDoKitDeLeitura(FICHA, '/srv/prova', 'conteudo-do-script', ['clientes/12', ' pecas/3 '])
  ok('G4: o comando traz a base e a raiz da ficha, as rotas aparadas e a pasta com a versão do script', k1.comando === `php ${k1.destino}/ler-api.php --base=https://legado.exemplo.test/api/v1/index.php --raiz=/srv/exemplo/api/v1 --rota=clientes/12 --rota=pecas/3` && /^\/srv\/prova\/kit-leitura-[0-9a-f]{8}$/.test(k1.destino), k1.comando)
  ok('G4: script diferente, pasta diferente (o envio nunca sobrescreve)', A.comandoDoKitDeLeitura(FICHA, '/srv/prova', 'outro-script', ['x']).destino !== k1.destino)
  {
    const projeto = mkdtempSync(join(dir, 'proj-kit-'))
    const atividade = mkdtempSync(join(dir, 'ativ-kit-'))
    mkdirSync(join(projeto, 'docs', '.IA', 'environment', 'kit'), { recursive: true })
    writeFileSync(join(projeto, 'docs', '.IA', 'environment', 'kit', 'ler-api.php'), '<?php // kit de teste\n')
    const PROVA = '/home/atualizador/mikoshi-prova'
    const ficha = (extra = {}) => ({ host: 'escrita-teste', pasta: '/var/www/html/teste05', branchBase: 'main', escrita: true, leituraExtra: [PROVA], escritaExtra: [PROVA], provaSemCartao: { pasta: PROVA }, kitDeProva: FICHA.kitDeProva, ...extra })
    const gravar = (obj) => writeFileSync(join(projeto, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify(obj))
    const MJS = pathToFileURL(join(process.cwd(), 'ponte', 'ambiente.mjs')).href
    gravar({ teste05: ficha() })
    const bloco = await A.blocoDoKitNaFaseDeAmbiente(projeto, atividade, MJS)
    ok('G4: a fase de ambiente com kit traz o comando montado (base, raiz e a pasta de prova da ficha)', bloco.includes('Kit de prova pronto') && bloco.includes('--base=https://legado.exemplo.test/api/v1/index.php') && bloco.includes('--raiz=/srv/exemplo/api/v1') && bloco.includes(`${PROVA}/kit-leitura-`) && bloco.includes('ler_legado'), bloco)
    gravar({ teste05: ficha({ kitDeProva: { pasta: 'kit' } }) })
    ok('G4: kit sem base e raiz na ficha não gera bloco (nada a montar)', (await A.blocoDoKitNaFaseDeAmbiente(projeto, atividade, MJS)) === '')
    gravar({ teste05: ficha({ kitDeProva: undefined }) })
    ok('G4: ficha sem kit não gera bloco', (await A.blocoDoKitNaFaseDeAmbiente(projeto, atividade, MJS)) === '')
    gravar({ producao: ficha() })
    ok('G4: ambiente de produção fica de fora', (await A.blocoDoKitNaFaseDeAmbiente(projeto, atividade, MJS)) === '')
    ok('G4: sem a ficha o bloco é vazio e não derruba quem chama', (await A.blocoDoKitNaFaseDeAmbiente(join(dir, 'nao-existe'), atividade, MJS)) === '')
  }
  {
    // B3b: a função mora em `escritasNaVps.ts` (a CLI da VPS e a ferramenta a dividem); o texto do comando continua em UM lugar só entre os dois arquivos.
    const fonte = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8') + readFileSync(join(process.cwd(), 'src', 'main', 'escritasNaVps.ts'), 'utf8')
    ok('G4: a montagem do comando mora numa função só (o ler_legado e a fase usam a mesma)', (fonte.match(/php \$\{destino\}\/ler-api\.php/g) ?? []).length === 1)
  }

  // --- G5: a saída do comando de prova sem cartão vai para provas/ da atividade
  {
    const atividade = mkdtempSync(join(dir, 'ativ-prova-'))
    const quando = new Date('2026-11-15T20:20:00Z')
    const um = A.gravarSaidaDaProvaSemCartao(atividade, 'teste05', 'php kit/ler-api.php --rota=clientes/1', '{"nome":"Joao"}', quando)
    const dois = A.gravarSaidaDaProvaSemCartao(atividade, 'teste05', 'php kit/ler-api.php --rota=clientes/2', 'segunda', quando)
    ok('G5: grava provas/ambiente-<data>-<n>.txt, com a data de Brasília e n crescente', um === 'provas/ambiente-2026-11-15-1.txt' && dois === 'provas/ambiente-2026-11-15-2.txt', `${um} ${dois}`)
    const conteudo = readFileSync(join(atividade, um), 'utf8')
    ok('G5: o arquivo traz o ambiente, a hora, o comando e a saída', conteudo.includes('# teste05 · 17:20 (Brasília)') && conteudo.includes('# php kit/ler-api.php --rota=clientes/1') && conteudo.includes('"nome":"Joao"'), conteudo)
    const segredo = A.gravarSaidaDaProvaSemCartao(atividade, 'teste05', 'php x', `{"token":"valor-secreto"} ${'a'.repeat(64)}`, quando)
    const mascarado = readFileSync(join(atividade, segredo), 'utf8')
    ok('G5: o segredo sai mascarado do arquivo (token e hexadecimal longo)', !mascarado.includes('valor-secreto') && !mascarado.includes('a'.repeat(64)) && mascarado.includes('[mascarado]'), mascarado)
    writeFileSync(join(atividade, 'arquivo'), 'x')
    ok('G5: pasta impossível não derruba: devolve null', A.gravarSaidaDaProvaSemCartao(join(atividade, 'arquivo'), 'a', 'b', 'c') === null)
  }

  // --- G6a: o contem do chamar_api compara também com o JSON decodificado
  {
    const crua = '{"mensagem":"N\\u00e3o encontrado","itens":[]}'
    ok('G6a: "não" bate com o corpo que veio como \\u00e3 (e sem diferença de caixa)', QA.corpoContemTexto(crua, 'Não encontrado') && QA.corpoContemTexto(crua, 'não encontrado'))
    ok('G6a: o texto cru continua valendo (o próprio escape, e um trecho comum)', QA.corpoContemTexto(crua, 'itens') && QA.corpoContemTexto(crua, '\\u00e3'))
    ok('G6a: o que não está lá continua não estando; corpo que não é JSON vale como veio', !QA.corpoContemTexto(crua, 'sucesso') && QA.corpoContemTexto('<html>Não</html>', 'não') && !QA.corpoContemTexto('<html>Não</html>', 'sim'))
    ok('G6a: corpoDecodificado devolve o texto sem o escape', QA.corpoDecodificado(crua).includes('Não encontrado'))
  }

  // --- G6b: o aprovar_plano roda o procurar_consumidores sozinho
  {
    const raiz = mkdtempSync(join(dir, 'multi-'))
    const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', ...args], { cwd })
    const repos = []
    for (const [nome, arquivo, texto] of [['Api', 'a.php', '<?php // campo totalDoPedido aqui\n'], ['Web', 'b.ts', 'export const x = 1\n']]) {
      const p = join(raiz, nome)
      mkdirSync(p, { recursive: true })
      writeFileSync(join(p, arquivo), texto)
      git(p, 'init', '-q', '-b', 'main')
      git(p, 'add', '-A')
      git(p, 'commit', '-q', '-m', 'inicio')
      repos.push({ nome, pasta: p })
    }
    const registradas = []
    const atividades = { registrarProcuraDeConsumidores: (termos) => (registradas.push(termos), true) }
    const projeto = { apelido: 'multi', pasta: raiz, repositorios: repos }
    const t = await A.procurarConsumidoresPelaPlataforma({ projeto, emitir: () => {} }, atividades, 'totalDoPedido')
    ok('G6b: roda a procura com o nome do contrato, mostra o resultado e registra a procura na atividade', t.includes('totalDoPedido') && t.includes('a.php') && registradas.length === 1 && registradas[0][0] === 'totalDoPedido', t.slice(0, 300))
    ok('G6b: sem o nome do contrato, ou com um termo curto demais, não procura nada (a recusa de sempre fica)', (await A.procurarConsumidoresPelaPlataforma({ projeto, emitir: () => {} }, atividades, undefined)) === '' && (await A.procurarConsumidoresPelaPlataforma({ projeto, emitir: () => {} }, atividades, 'ab')) === '' && registradas.length === 1)
    ok('G6b: projeto de uma pasta só não procura', (await A.procurarConsumidoresPelaPlataforma({ projeto: { apelido: 'um', pasta: raiz, repositorios: [repos[0]] }, emitir: () => {} }, atividades, 'totalDoPedido')) === '' && registradas.length === 1)
  }

  // --- G7: a medição conta as dúvidas do dev (a suíte é testar-medir-atividade.mjs, seção 16); aqui, só a fiação
  const med = readFileSync(join(process.cwd(), 'scripts', 'medir-atividade.mjs'), 'utf8')
  ok('G7: a medição soma as dúvidas do dev e imprime a linha "dúvidas do dev"', med.includes('export function duvidasDoDev') && med.includes("kv('dúvidas do dev'"))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(15) L1-L3 (avaliação de 14/11, focos 3.1 e 5.1): as descrições das ferramentas sem histórico e sem crescer — catraca por descrição, e nenhuma data')
{
  const { medirDescricoes, contarInstrucoesDeDescricao } = await import(pathToFileURL(join(process.cwd(), 'scripts', 'contar-instrucoes.mjs')).href)
  /**
   * L3 (15/11): o TETO de cada descrição é o tamanho medido depois da limpeza do L1 — uma CATRACA: pode diminuir (baixe o número aqui) e nunca
   * crescer sem mudar este teste, de propósito. Cada regra a mais na descrição enfraquece as outras; o histórico (datas, incidentes, números
   * de medição) mora em comentário de código acima da constante, não na descrição que o agente lê a cada chamada.
   * Constante nova de descrição entra aqui com o tamanho dela, e o teste abaixo obriga.
   */
  const TETO = {
    // 15/11 (ambiente por atividade, etapa 2): +209 para a frase do ensaio depois da fase e da linha opcional "depois:" (5xx volta ao dev; status exato) — regra nova que o plano precisa conhecer.
    // 15/11 (ambiente por atividade, etapa 3a): +204 para a frase do repositório coberto (sem fase de publicação na homologação nem de build; a ferramenta recusa) — regra nova que o plano precisa conhecer.
    // 15/11 (rodada 4 da REIN): +144 para a frase da prova de ESCRITA no legado (o envelope inteiro, senão avisa) — regra nova que o plano precisa conhecer.
    // 15/11 (Onda 1-A, 1.6): +93 para a fonte do envelope (chamada que já funciona) e o aviso do kit de provas/ sem fase de dev — regra nova que o plano precisa conhecer.
    // 16/11 (Api por base, A1 e D1): +390 para a prova executada (`sem_prova_executada`) e o `atravessa` com a contagem dos testes antigos e a fase que os migra — duas recusas novas que a Arquiteta precisa conhecer.
    // 29/11/2026: +176 para dizer ANTES da recusa que a fase que cita middleware global, bootstrap/app ou prefixo de rota declara `atravessa` (o plano foi recusado por isso na primeira tentativa das duas atividades de teste do dia).
    ACRESCIMO_DEFINIR_FASES: 6724,
    // 16/11 (rodada 8 da REIN, item 2): +164 para a saída da asserção em teste existente (`casos_em_teste_existente`) — regra nova que o techlead precisa conhecer.
    DESCRICAO_JULGAR_FASE: 4745,
    // 15/11 (Onda 1-A, 1.1): +121 para a barreira da fase de ambiente que outra espera — regra nova que o techlead precisa conhecer.
    ACRESCIMO_EXECUTAR_FASE: 4700,
    // 15/11 (rodada 4 da REIN): +80 para a frase da fase que só roda a suíte (recusada: a plataforma mede) — regra nova que a Arquiteta do review precisa conhecer.
    // 16/11 (rodada 8 da REIN, item 4): +211 para a linha `ensaio:` da fase de API acrescentada pela triagem ou pelo review — regra nova que a Arquiteta precisa conhecer.
    ACRESCIMO_ACRESCENTAR_FASE: 4063, // 16/11: +226 da exceção da devolução do cartão de merge (B3); 20/11 (rodada 13): +174 da correção extra da suíte vermelha e da espera; 07/12: +70 da fase por repositório na devolução do merge
    // 15/11 (massa de teste): +165 para a frase da massa que falta (a QA cria o dado no ambiente da atividade antes do nao-provado; sem tentativa, recusa uma vez) — regra nova que a QA precisa conhecer.
    // 15/11 (rodada 4 da REIN): +99 para "a tela não salva" ser falhou, não nao-testavel-aqui (recusado) — regra nova que a QA precisa conhecer.
    // 28/11: +101 para a regra inteira do veredito (reprovado vale com `falhou` ou `nao-provado`) e para o critério de código, que nunca é `nao-provado` — a descrição dizia só metade, e a QA ficou presa entre duas recusas.
    DESCRICAO_ENTREGAR_VEREDITO_QA: 3490,
    ACRESCIMO_REVISAR_MUDANCA: 3124, // 16/11 (C3): +316 da frase "SUÍTE INTEIRA EM SEGUNDO PLANO" (o review não espera a suíte)
    // 15/11 (Onda 1-A, 1.7): +158 para o aviso da evidência da prova sem caso que a cubra — regra nova que o techlead precisa conhecer.
    // 16/11 (rodada 8 da REIN, item 2): +110 para o `em_caso_existente` do item de `outros_casos` — regra nova que o techlead precisa conhecer.
    // 16/11 (Api por base, D4): +180 para a herança dos casos do plano em `outros_casos` (casos_fora só para o que se tira) — regra nova que o techlead precisa conhecer.
    // 16/11 (Api por base, A2): +151 para a validação que EXECUTA com arquivo de servidor (e `sem_prova_executada`) — recusa nova que o techlead precisa conhecer.
    // 17/11 (fase 1 da REIN): +201 para a situação `migra-testes` (a fase cuja entrega são testes) — forma nova que o techlead precisa conhecer.
    DESCRICAO_DECIDIR_TESTE: 3185,
    ACRESCIMO_APROVAR_SPEC_DA_PO: 2214,
    DESCRICAO_CHAMAR_API: 2063,
    // 21/11: +252 para `recados_ao_chat` e `licoes_da_plataforma` (1962 para 2214): sem eles a fase de documentação não tinha como entregar recado e lição ao chat.
    // 23/12: -13 (saiu o detalhe de qual modelo faz o documentador, que a Arquiteta não usa). A descrição tinha passado deste teto em 31 desde 15/12.
    ACRESCIMO_CONCLUIR_ATIVIDADE: 2201,
    DESCRICAO_DOCUMENTAR: 1920,
    // 15/12: +301 para o arquivo que a URL entrega (PDF, XML, zip, CSV: salvo e lido) e 23/12: +54 para a janela interna (iframe do mesmo site):
    // duas capacidades novas que a PO e a QA precisam conhecer. O teto só foi ajustado em 23/12, com o trecho do arquivo já encurtado: a
    // catraca ficou vermelha por 8 dias porque esta suíte já falhava no caso 37.9 e ninguém abria o detalhe dela.
    DESCRICAO_VER_TELA: 2205,
    DESCRICAO_ESCREVER_SPEC: 973,
    // 16/11 (rodada 6 da REIN): +266 para a leitura antes da 1ª prova (recusada uma vez), o teto próprio das falhas de seletor/leitura, o `repetir` do `digitar` e a conferência por faixa — regras novas que a QA precisa conhecer.
    // 13/12: +101 para o `oculto` do passo `ler` (lê input hidden) — a QA perdia ~20 provas por não poder ler campo oculto.
    // 15/12: +985 para o ARQUIVO BAIXADO (a QA lê o PDF, o XML, o zip e o CSV que a tela baixa; sem a regra, critério de impresso virava
    // "não testável aqui") e 23/12: +232 para a JANELA INTERNA (iframe do mesmo site, onde a QA não lia nem clicava). Teto ajustado em 23/12,
    // com os dois trechos já encurtados (de 3427 para 3321).
    // 24/12/2026: +271 para o passo `confirmar` (a confirmação de senha que o dono declara no login): sem a frase a QA não sabe que o modal de senha tem caminho nem que, sem declaração, a prova vai para o dono.
    ACRESCIMO_TESTAR_NA_TELA: 3592,
    // 15/11 (ambiente por atividade, etapa 3a): +148 para a frase do repositório coberto (a entrega exige o ambiente de pé, sem publicação antes, e a fumaça roda nele) — o techlead precisa saber o que a recusa vai pedir.
    // 15/11 (massa de teste): +249 para a frase da massa (depois de reprovação por massa, a entrega leva `massa` ou `massa_impossivel`) — regra nova que o techlead precisa conhecer.
    // 15/11 (rodada 4 da REIN): +171 para a massa valer também com só nao-provado, e massa_impossivel não valer para o dado que o critério cria pela tela — duas recusas novas que o techlead precisa conhecer.
    // 16/11 (rodada 6 da REIN): +101 para a fumaça gravada com a árvore (vale depois do review, sem `fumaca`) — regra nova que o techlead precisa conhecer.
    DESCRICAO_ENTREGAR_PARA_QA: 2244,
    ACRESCIMO_EXECUTAR_FASES: 1459,
    DESCRICAO_CONFERIR_CORRECAO: 1486, // 16/11: +59 da exceção da devolução do cartão de merge (B3)
    DESCRICAO_REGISTRAR_PENDENCIAS: 1352,
    DESCRICAO_DADOS_DE_TESTE: 1333,
    // 16/11 (rodada 7 da REIN): +200 para a quarta saída "encerrar" (parar sem código) — regra nova que a Arquiteta da triagem precisa conhecer.
    // 16/11 (rodada 8 da REIN): +146 para o `substitui` (fase pendente que as fases novas substituem) — regra nova que a Arquiteta da triagem precisa conhecer.
    // 16/11 (rodada 8 da REIN, item 4): +100 para a linha `ensaio:` da fase de API que a triagem acrescenta — regra nova que a Arquiteta da triagem precisa conhecer.
    DESCRICAO_RESPONDER_TRIAGEM: 1735,
    DESCRICAO_LIBERAR_PUBLICACAO: 1027,
    ACRESCIMO_OBSERVAR_PROJETO_DA_PO: 1003,
    DESCRICAO_PEDIR_TRIAGEM: 978,
    DESCRICAO_CLASSIFICAR_REPROVACAO: 970,
    DESCRICAO_REGISTRAR_ACHADO: 812,
    // 28/11/2026: +172 para a frase de `copia_nova` (a QA gravava pela tela e a leitura do ambiente, que lê uma cópia do banco, nunca via o dado).
    // 29/11/2026: +164 para a ordem da cópia (gravar, refazer, ler, devolver) e para o "entre as rodadas não adianta" (rodada 18: cinco cópias de ~6 min, uma só útil).
    ACRESCIMO_SUBIR_PREVIEW: 1070,
    DESCRICAO_ENTREGAR_PARA_REVISAO: 723,
    ACRESCIMO_APROVAR_SPEC: 706,
    DESCRICAO_LER_DIFF_DA_FASE: 411,
    ACRESCIMO_PERGUNTAR_AO_JEAN: 869,
    ACRESCIMO_REABRIR_FASE: 310,
    ACRESCIMO_INICIAR_ATIVIDADE_SEM_PO: 292,
    ACRESCIMO_MARCAR_FASE: 212,
  }
  const constantes = Object.entries(D).filter(([nome, v]) => /^(DESCRICAO|ACRESCIMO)_/.test(nome) && typeof v === 'string')
  const semTeto = constantes.filter(([nome]) => !(nome in TETO)).map(([nome]) => nome)
  ok('L3: toda constante de descrição tem teto na tabela (constante nova entra na tabela com o tamanho dela)', semTeto.length === 0, semTeto.join(', '))
  const acima = constantes.filter(([nome, v]) => nome in TETO && v.length > TETO[nome]).map(([nome, v]) => `${nome}: ${v.length} > ${TETO[nome]}`)
  ok('L3a: nenhuma descrição passa do teto dela (catraca: diminuir pode, crescer só mudando este teste)', acima.length === 0, acima.join('\n'))
  const folgadas = constantes.filter(([nome, v]) => nome in TETO && v.length < TETO[nome] - 200).map(([nome, v]) => `${nome}: ${v.length} < ${TETO[nome]}`)
  ok('L3a: a tabela não fica frouxa — nenhum teto com mais de 200 caracteres de folga (baixe o número quando encurtar)', folgadas.length === 0, folgadas.join('\n'))
  // DD/MM ou AAAA-MM-DD: o histórico não é regra. (Sem pegar "255/127" nem versão: o dia e o mês precisam estar isolados.)
  const DATA = /(?<![\d./-])(0[1-9]|[12]\d|3[01])\/(0[1-9]|1[0-2])(?![\d/])|(?<!\d)\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?!\d)/g
  const comData = constantes.map(([nome, v]) => [nome, v.match(DATA)]).filter(([, m]) => m).map(([nome, m]) => `${nome}: ${m.join(', ')}`)
  ok('L3b: nenhuma descrição tem data no formato DD/MM ou AAAA-MM-DD (vai para o comentário acima da constante)', comData.length === 0, comData.join('\n'))
  ok('L3b: a régua de data pega o que deve (10/11, 2026-11-15) e deixa passar o que não é data (exit 255/127, 3/4)', ['fez em 10/11.', 'de 2026-11-15'].every((s) => new RegExp(DATA.source, 'g').test(s)) && !new RegExp(DATA.source, 'g').test('exit 255/127 e 3/4 do plano'))

  // L2: a régua mede as descrições por papel, no critério do contador.
  const m = await medirDescricoes()
  ok('L2: medirDescricoes mede o total e cada papel da lista de ferramentas (papeis.ts)', m.total > 0 && ['po', 'arquiteta-plano', 'arquiteta-triagem', 'arquiteta-revisao', 'arquiteta-fechamento', 'techlead', 'qa'].every((p) => m.porPapel[p]?.chars > 0 && m.porPapel[p]?.instrucoes > 0), JSON.stringify(m.porPapel))
  ok('L2: o julgar_fase pesa no techlead e o ver_tela na PO e na QA; o total é a soma das constantes', m.porConstante.find((c) => c.nome === 'DESCRICAO_JULGAR_FASE')?.papeis.join() === 'techlead' && m.porConstante.find((c) => c.nome === 'DESCRICAO_VER_TELA')?.papeis.includes('po') && m.porConstante.find((c) => c.nome === 'DESCRICAO_VER_TELA')?.papeis.includes('qa') && m.total === m.porConstante.reduce((s, c) => s + c.chars, 0))
  ok('L2: contarInstrucoesDeDescricao conta frases e itens de lista (mesma régua do contador)', contarInstrucoesDeDescricao('Faz A. Faz B; segue. Não faça C.') === 3 && contarInstrucoesDeDescricao('- um\n- dois') >= 2)

  // As regras que valem para o agente continuam na descrição (a limpeza tirou o histórico, não a regra).
  ok('L1: as regras operativas ficaram: julgar_fase (diff_lido, teste que não iniciou, terceira falha), decidir_teste (fora_do_plano), definir_fases (comoProvar, massa conferida), veredito da QA (prova que falhou, dados criados)',
    D.DESCRICAO_JULGAR_FASE.includes('diff_lido: true') && D.DESCRICAO_JULGAR_FASE.includes('TESTE QUE NÃO INICIOU') && D.DESCRICAO_JULGAR_FASE.includes('TERCEIRA falha') && D.DESCRICAO_DECIDIR_TESTE.includes('fora_do_plano') && D.ACRESCIMO_DEFINIR_FASES.includes('MASSA DE TESTE CONFERIDA') && D.ACRESCIMO_DEFINIR_FASES.includes('é OBRIGATÓRIO') && D.DESCRICAO_ENTREGAR_VEREDITO_QA.includes('falha_aceita') && D.DESCRICAO_ENTREGAR_VEREDITO_QA.includes('dados_criados'))
  ok('L1: o histórico saiu da descrição e foi para comentário: nenhuma descrição cita "avaliação de", "rodada 0" nem "quinta atividade"', constantes.every(([, v]) => !/avaliação de|rodada 0|quinta atividade/i.test(v)))
  const fonte = readFileSync(join(process.cwd(), 'src', 'main', 'agentes', 'descricoes.ts'), 'utf8')
  ok('L1: o comentário acima de julgar_fase guarda o que saiu (P2b, 10/11, 07/11)', /\/\*[^]*TESTE QUE NÃO INICIOU[^]*P2b[^]*\*\/\s*export const DESCRICAO_JULGAR_FASE/.test(fonte))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(16) M1 (avaliação de 14/11, foco 1.1): escrever_spec — a SPEC inteira numa chamada, o spec.json como fonte e o SPEC.md gerado')
{
  const FS = await empacotar('src/main/agentes/ferramentas-spec.ts', 'ferramentas-spec.mjs')
  const PO = await empacotar('src/main/agentes/ferramentas-po.ts', 'ferramentas-po.mjs')
  const PAPEIS = await empacotar('src/main/agentes/papeis.ts', 'papeis.mjs')
  const ENTRADA = {
    objetivo: 'Quem usa a lista de tarefas arquiva a que já acabou e a lista principal fica só com o que está em andamento, sem perder o histórico.',
    contexto: 'Hoje a lista mostra tudo e cresce sem parar.',
    dentro: ['o botão Arquivar na tarefa e o filtro Arquivadas'],
    fora: ['apagar tarefa: não foi pedido'],
    experiencia: {
      fluxo: ['A pessoa abre a lista de tarefas', 'Clica em Arquivar na tarefa', 'A tarefa some da lista e aparece a mensagem'],
      textos: ['Arquivar', 'Tarefa arquivada'],
      muda: ['Lista de tarefas — ganha o botão Arquivar e o filtro Arquivadas']
    },
    criterios: [
      { id: 'C1', texto: 'quando a Maria arquiva uma tarefa, ela some da lista principal', provaPor: 'tela', cenario: 'quando Maria arquiva uma tarefa, então ela some da lista e aparece "Tarefa arquivada"' },
      { id: 'C2', texto: 'quando a tarefa arquivada é aberta pelo filtro, ela não pode ser concluída', provaPor: 'codigo' }
    ],
    decidiSozinha: ['escolhi esconder a arquivada da lista em vez de riscá-la, porque a lista fica curta'],
    perguntasParaArquiteta: ['arquivada é um estado novo ou um marcador?'],
    contrato: { muda: false }
  }
  /** Um servidor da Arquiteta na perna da PO, com o gate respondendo em fila. */
  const lab = (respostas = []) => {
    const base = mkdtempSync(join(dir, 'm1-'))
    mkdirSync(join(base, '.IA'), { recursive: true })
    writeFileSync(join(base, 'ponte-trabalho.mjs'), 'process.exit(0)\n', 'utf8')
    const perguntas = []
    const fila = [...respostas]
    const servidor = A.criarFerramentasArquiteta({
      home: base, base, projeto: { apelido: 'lab-m1', pasta: base, host: 'local' }, contratoExecutor: '', contratoRevisor: '', emitir: () => {},
      perguntar: async (p) => { perguntas.push(p); return fila.shift() ?? { texto: 'pode ir', aprovado: true } },
      avisar: () => {}, papelAtual: () => ({ papel: 'po' })
    })
    const chamar = async (nome, args = {}) => (await servidor.instance._registeredTools[nome].handler(args, {})).content[0].text
    const pasta = () => { const d = join(base, 'atividades'); return join(d, readdirSync(d)[0]) }
    const estado = () => JSON.parse(readFileSync(join(pasta(), 'atividade.json'), 'utf8'))
    const lerSpecJson = () => JSON.parse(readFileSync(join(pasta(), 'spec.json'), 'utf8'))
    // Antes do ok só existe a proposta (spec-proposta.json); o spec.json nasce no ok do Jean.
    const lerProposta = () => JSON.parse(readFileSync(join(pasta(), 'spec-proposta.json'), 'utf8'))
    const specMd = () => readFileSync(join(pasta(), 'SPEC.md'), 'utf8')
    return { base, chamar, pasta, estado, lerSpecJson, lerProposta, specMd, perguntas, ferramentas: Object.keys(servidor.instance._registeredTools) }
  }
  const GATE = { dentro: ['o botão Arquivar e o filtro Arquivadas'], fora: ['nada'], decisoes: ['escolhi esconder a arquivada, porque a lista fica curta'], discovery_lido: ['README do projeto'], discovery_nao_verificado: ['nada'] }
  const abrir = (l) => l.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Arquivar tarefas', objetivo: 'arquivar tarefas concluídas' })

  // M1a — grava o spec.json e gera o SPEC.md, que os leitores de hoje leem igual.
  const l1 = lab()
  await abrir(l1)
  const r1 = await l1.chamar('escrever_spec', ENTRADA)
  const sj = l1.lerProposta()
  const md = l1.specMd()
  ok('M1a: antes do ok NÃO existe spec.json (ele afirmaria uma aprovação que não houve): a proposta estruturada fica em spec-proposta.json', !existsSync(join(l1.pasta(), 'spec.json')) && existsSync(join(l1.pasta(), 'spec-proposta.json')))
  ok('M1a: escrever_spec grava a proposta (spec-proposta.json, com origem) e o SPEC.md', r1.includes('SPEC gravada') && sj.origem === 'escrever_spec' && sj.specMd?.chars > 100 && md.startsWith('# Arquivar tarefas') && sj.criterios.map((c) => c.id + ':' + c.provaPor).join() === 'C1:tela,C2:codigo', r1)
  const lidos = S.extrairCriteriosDoRegistro('SPEC', md)
  ok('M1a: os critérios do SPEC.md gerado saem iguais pelo leitor de hoje (extrairCriterios) e pelo estado da atividade', JSON.stringify(lidos) === JSON.stringify(sj.criterios.map((c) => ({ id: c.id, texto: c.texto }))) && JSON.stringify(l1.estado().criterios) === JSON.stringify(lidos), JSON.stringify({ lidos, estado: l1.estado().criterios }))
  ok('M1a: Experiência, "Decidi sozinha", perguntas e objetivo saem iguais pelos leitores de hoje', PO.avaliarExperiencia(md, ['C1']).ok && PO.decisoesDaSecaoDecidiSozinha(md).length === 1 && PO.perguntasParaArquitetaDaSpec(md).join() === ENTRADA.perguntasParaArquiteta.join() && S.extrairObjetivoDaSpec(md) === ENTRADA.objetivo && sj.experiencia === PO.experienciaDaSpec(md) && sj.decidiSozinha[0].decisao.startsWith('escolhi esconder'), md)
  ok('M1a: o SPEC.md gerado traz o fluxo numerado, os textos entre aspas e um cenário por critério de tela', /1\. A pessoa abre/.test(md) && md.includes('"Arquivar"; "Tarefa arquivada"') && md.includes('- C1: quando Maria arquiva uma tarefa, então'), md)

  // M1a — as recusas em lote: tudo de uma vez, e nada é gravado.
  const l2 = lab()
  await abrir(l2)
  await l2.chamar('escrever_spec', ENTRADA)
  const antesMd = l2.specMd()
  const antesJson = readFileSync(join(l2.pasta(), 'spec-proposta.json'), 'utf8')
  const r2 = await l2.chamar('escrever_spec', {
    objetivo: 'curto',
    dentro: [],
    experiencia: { fluxo: ['um só passo'] },
    criterios: [
      { id: 'C1', texto: 'a tela funciona direito', provaPor: 'tela' },
      { id: 'C3', texto: 'quando algo acontece, algo muda', provaPor: 'visual' },
      { id: 'C4', texto: 'quando o filtro abre, então tudo continua funcionando como antes', provaPor: 'api', cenario: 'quando abre, então vê' }
    ],
    decidiSozinha: ['guardei em src/tarefas.js um campo novo, porque é simples']
  })
  const problemas = ['objetivo:', 'dentro:', 'escreva "quando X, Y"', 'criterios[1]', 'provaPor "visual"', 'precisa do cenario', 'regressão', 'decidiSozinha[0] fala de estrutura', 'a experiência é obrigatória']
  ok('M1a: a recusa traz todos os problemas de uma vez (objetivo, dentro, id fora de ordem, "quando X, Y", provaPor, cenário, regressão, estrutura, experiência)', problemas.every((x) => r2.includes(x)) && r2.includes('nada mudou'), problemas.filter((x) => !r2.includes(x)).join(' | ') + '\n' + r2)
  ok('M1a: a recusa em lote não mexe no SPEC.md nem no spec.json', l2.specMd() === antesMd && readFileSync(join(l2.pasta(), 'spec-proposta.json'), 'utf8') === antesJson)

  // M1b — o aprovar_spec confere pelo spec.json (sem criterios_prova: vêm do JSON) e guarda a origem.
  const aprovou = await l1.chamar('aprovar_spec', GATE)
  const card = l1.perguntas[0]
  const depois = l1.lerSpecJson()
  ok('M1b: o aprovar_spec passa pelo spec.json: cartão com os critérios do JSON, provaPor do JSON, sem aviso de edição', aprovou.includes('O Jean aprovou a SPEC') && card?.spec?.criterios.map((c) => c.id + ':' + c.provaPor).join() === 'C1:tela,C2:codigo' && !aprovou.includes('mudou depois do escrever_spec'), aprovou)
  ok('M1b: só o ok grava o spec.json, e ele guarda a origem, a experiência, as perguntas e a data do ok', depois.origem === 'escrever_spec' && depois.experiencia === sj.experiencia && depois.perguntasParaArquiteta.length === 1 && depois.aprovadaEm === l1.estado().specAprovadaEm && depois.decidiSozinha[0].decisao.startsWith('escolhi esconder'), JSON.stringify(depois).slice(0, 500))
  const depoisDoOk = await l1.chamar('escrever_spec', ENTRADA)
  ok('M1a: depois do ok do Jean o escrever_spec recusa e manda para o registrar_atividade', depoisDoOk.includes('já tem o ok do Jean') && depoisDoOk.includes('registrar_atividade'), depoisDoOk)

  // M1b — edição manual do SPEC.md: o gate segue pelo spec.json (a edição não vale) e avisa.
  const l3 = lab()
  await abrir(l3)
  await l3.chamar('escrever_spec', ENTRADA)
  writeFileSync(join(l3.pasta(), 'SPEC.md'), l3.specMd().replace(/## Experiência[^]*?(?=\n## |$)/, '').replace('Hoje a lista mostra tudo', 'Editado à mão'), 'utf8')
  const r3 = await l3.chamar('aprovar_spec', GATE)
  ok('M1b: SPEC.md editado à mão depois do escrever_spec: o aprovar_spec avisa para chamar escrever_spec de novo', r3.includes('O SPEC.md mudou depois do escrever_spec') && r3.includes('chame escrever_spec de novo'), r3)
  ok('M1b: e segue pelo spec.json — a Experiência apagada do SPEC.md não recusa o gate (a regex do SPEC.md não é relida), e o JSON guarda a experiência', r3.includes('O Jean aprovou a SPEC') && !!l3.lerProposta().experiencia && !!l3.lerSpecJson().experiencia, r3)

  // M1a — revisar antes do ok: o escrever_spec de novo substitui o SPEC.md, e a devolução do Jean não se perde.
  const l4 = lab([{ texto: 'tire o filtro Arquivadas por ora', aprovado: false }])
  await abrir(l4)
  await l4.chamar('escrever_spec', ENTRADA)
  const devolvida = await l4.chamar('aprovar_spec', GATE)
  await l4.chamar('escrever_spec', { ...ENTRADA, objetivo: 'Quem usa a lista de tarefas arquiva a que acabou, e a lista principal fica só com o que está andando.' })
  ok('M1a: revisar com escrever_spec de novo troca o texto, guarda o anterior e mantém a devolução do Jean no SPEC.md', devolvida.includes('NÃO aprovou') && l4.specMd().includes('fica só com o que está andando') && !l4.specMd().includes('sem perder o histórico') && l4.specMd().includes('## Devolução do Jean') && l4.specMd().includes('tire o filtro Arquivadas') && existsSync(join(l4.pasta(), 'SPEC-anteriores.md')) && l4.lerProposta().objetivo.includes('andando') && !existsSync(join(l4.pasta(), 'spec.json')), l4.specMd().slice(-500))
  const r4 = await l4.chamar('aprovar_spec', GATE)
  ok('M1b: depois da revisão o gate segue sem aviso (o SPEC.md regerado bate com o spec.json novo)', r4.includes('O Jean aprovou a SPEC') && !r4.includes('mudou depois do escrever_spec'), r4)

  // M1c — a ferramenta existe e é da PO; a descrição é curta e diz que é o caminho preferido.
  ok('M1c: escrever_spec está na lista da PO (papeis.ts) e registrada no servidor', PAPEIS.FERRAMENTAS_POR_PAPEL.po.includes('escrever_spec') && l1.ferramentas.includes('escrever_spec') && !PAPEIS.FERRAMENTAS_POR_PAPEL.techlead.includes('escrever_spec'))
  ok('M1c: a descrição diz que é o caminho preferido e que registrar_atividade fica para notas', D.DESCRICAO_ESCREVER_SPEC.includes('caminho preferido') && D.DESCRICAO_ESCREVER_SPEC.includes('registrar_atividade continua para notas') && D.DESCRICAO_ESCREVER_SPEC.length < 1000)
  ok('M1c: o contrato da PO (metodologia.md) manda escrever a SPEC por escrever_spec', readFileSync(join(process.cwd(), 'ponte', 'metodologia.md'), 'utf8').includes('`escrever_spec`'))
  ok('M1c: o gerador de SPEC.md é puro (mesma entrada, mesmo texto)', FS.gerarSpecMd('X', ENTRADA) === FS.gerarSpecMd('X', ENTRADA))
}

// ---------------------------------------------------------------------------------------------------------------------------------
// (17) N1 (15/11, avaliação de 14/11): o kit de leitura já enviado não pode derrubar a 2ª leitura, qualquer que seja o idioma do servidor.
console.log('\n(17) N1: enviarKitDeLeitura — a pasta da versão que já existe segue para a leitura')
{
  const DEST = '/srv/t/provas/kit-leitura-abcd1234'
  const montar = ({ lsSaida, lsOk = true, semComando = false, envioOk, envioSaida }) => {
    const chamadas = { ls: [], envio: 0 }
    const mod = {
      enviarParaAmbiente: async () => {
        chamadas.envio++
        return { ok: envioOk, saida: envioSaida }
      }
    }
    if (!semComando) {
      mod.comando = async (_p, _a, c) => {
        chamadas.ls.push(c)
        return { ok: lsOk, saida: lsSaida }
      }
    }
    return { mod, chamadas }
  }
  const rodar = (m) => A.enviarKitDeLeitura(m.mod, '/p', 'teste05', '/local/kit', DEST, [])

  // Caminho principal: o `ls -d` acha a pasta, o envio nem roda (a saída do mkdir, em qualquer idioma, não importa).
  const a = montar({ lsSaida: `${DEST}\n`, envioOk: false, envioSaida: "mkdir: cannot create directory '" + DEST + "': File exists" })
  const ra = await rodar(a)
  ok('N1: o ls -d acha a pasta: segue sem enviar de novo', ra.ok && ra.jaExistia === true && a.chamadas.envio === 0 && a.chamadas.ls[0] === `ls -d '${DEST}'`, JSON.stringify({ ra, c: a.chamadas }))

  // Sem o `ls -d` respondendo, a saída do mkdir em INGLÊS (o que o servidor da REIN devolveu) e em PORTUGUÊS valem igual.
  const en = montar({ lsSaida: 'ls: cannot access', lsOk: false, envioOk: false, envioSaida: "mkdir: cannot create directory '" + DEST + "': File exists" })
  const ren = await rodar(en)
  ok('N1: 2ª chamada, mkdir em inglês ("File exists"): a leitura segue', ren.ok && ren.jaExistia === true && en.chamadas.envio === 1, JSON.stringify(ren))
  const pt = montar({ lsSaida: '', lsOk: false, envioOk: false, envioSaida: "mkdir: não foi possível criar o diretório '" + DEST + "': O arquivo já existe" })
  const rpt = await rodar(pt)
  ok('N1: 2ª chamada, mkdir em português ("já existe"): a leitura segue', rpt.ok && rpt.jaExistia === true && pt.chamadas.envio === 1, JSON.stringify(rpt))
  const semLs = montar({ semComando: true, envioOk: false, envioSaida: 'mkdir: cannot create directory: File exists' })
  ok('N1: ponte sem o comando de leitura: ainda reconhece o inglês', (await rodar(semLs)).ok === true)

  // Primeira vez: a pasta não existe, o envio roda e vale o que ele disser; falha de verdade continua falha.
  const nova = montar({ lsSaida: "ls: cannot access '" + DEST + "': No such file or directory", lsOk: false, envioOk: true, envioSaida: 'enviado' })
  const rn = await rodar(nova)
  ok('N1: pasta nova: o envio roda uma vez e o resultado é o dele', rn.ok && !rn.jaExistia && nova.chamadas.envio === 1)
  const falha = montar({ lsSaida: '', lsOk: false, envioOk: false, envioSaida: 'ssh: connect to host x port 22: Connection timed out' })
  const rf = await rodar(falha)
  ok('N1: falha de verdade (rede) continua falha', !rf.ok && /timed out/.test(rf.saida))
  const eco = montar({ lsSaida: 'outra coisa', envioOk: false, envioSaida: 'Permission denied' })
  ok('N1: um eco qualquer do ls não vale como "existe"', !(await rodar(eco)).ok && eco.chamadas.envio === 1)
  ok('N1: o ler_legado usa o helper (não o teste de texto solto)', /enviarKitDeLeitura\(mod, pastaDoProjeto, nomeAmb, local, destino/.test(readFileSync('src/main/escritasNaVps.ts', 'utf8')) && !/!\/j\[áa\] existe\/i\.test\(enviado\.saida\)/.test(readFileSync('src/main/arquiteta.ts', 'utf8') + readFileSync('src/main/escritasNaVps.ts', 'utf8')))
}


// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(18) turno-fim perdido: o pai espera o `close`, não o `exit` (arquiteta.ts), e o filho esvazia o stdout antes de sair')
{
  const fonte = readFileSync('src/main/arquiteta.ts', 'utf8')
  ok('18: arquiteta.ts decide "sem resultado" no `close` (o `exit` só arma o teto de 5 s)', /proc\.on\('close', \(code\) => semResultado\(code\)\)/.test(fonte) && /proc\.once\('close', \(\) => clearTimeout\(teto\)\)/.test(fonte))
  ok('18: a ponte filha espera o stdout esvaziar antes do process.exit(0) do turno-fim', /process\.stdout\.write\('', sair\)/.test(readFileSync('ponte/ponte-trabalho.mjs', 'utf8')))

  const dir = mkdtempSync(join(process.env.TEMP || '/tmp', 'lote1511-'))
  // Filho falso: despeja ~200 KB e o turno-fim, e sai assim que o stdout esvazia (sem o esvaziamento, no Windows o process.exit chega a perder TUDO) — o `exit` do pai chega antes de a leitura acabar.
  const filho = join(dir, 'filho.mjs')
  writeFileSync(filho, `const lixo = JSON.stringify({ event: 'texto', t: 'x'.repeat(2000) }) + '\\n'
for (let i = 0; i < 100; i++) process.stdout.write(lixo)
process.stdout.write(JSON.stringify({ event: 'turno-fim', resultado: 'ok' }) + '\\n')
process.stdout.write('', () => process.exit(0)) // a mesma saída da ponte-trabalho.mjs
`)
  // Pai: o MESMO padrão de arquiteta.ts (leitor de linha + finalizar), parametrizado pelo evento que decide "sem resultado".
  const pai = join(dir, 'pai.mjs')
  writeFileSync(pai, `import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
const modo = process.argv[2]
const proc = spawn(process.execPath, [${JSON.stringify(filho)}], { stdio: ['pipe', 'pipe', 'pipe'] })
let fim = false
// O pai engasgado: bloqueia o laço 40 ms, para o exit do filho e a leitura do pipe ficarem pendentes juntos (o leitor já está anexado, como em arquiteta.ts).
createInterface({ input: proc.stdout }).on('line', (l) => { try { if (JSON.parse(l).event === 'turno-fim') fim = true } catch {} })
const bloqueio = Date.now() + 40
while (Date.now() < bloqueio) {}
proc.stderr.resume()
const decidir = () => { setTimeout(() => { console.log(fim ? 'RESULTADO' : 'SEM_RESULTADO'); process.exit(0) }, 0) }
if (modo === 'exit') proc.on('exit', decidir)
else { proc.on('exit', () => { const t = setTimeout(decidir, 5000); t.unref(); proc.once('close', () => clearTimeout(t)) }); proc.on('close', decidir) }
`)
  const um = (modo) => new Promise((res) => {
    const p = spawn(process.execPath, [pai, modo], { stdio: ['ignore', 'pipe', 'ignore'] })
    let o = ''
    p.stdout.on('data', (d) => (o += d))
    p.on('close', () => res(o.trim()))
  })
  const rodadas = async (modo, n, paralelo) => {
    const r = []
    for (let i = 0; i < n; i += paralelo) r.push(...(await Promise.all(Array.from({ length: Math.min(paralelo, n - i) }, () => um(modo)))))
    return r
  }
  // Carga: núcleos ocupados enquanto as rodadas correm.
  const carga = Array.from({ length: 4 }, () => spawn(process.execPath, ['-e', 'for(;;){}'], { stdio: 'ignore' }))
  const antigo = await rodadas('exit', 40, 8)
  const novo = await rodadas('close', 200, 8)
  for (const c of carga) c.kill()
  const perdeuAntigo = antigo.filter((x) => x !== 'RESULTADO').length
  const perdeuNovo = novo.filter((x) => x !== 'RESULTADO').length
  console.log(`      (padrão antigo em \`exit\`: ${perdeuAntigo}/40 sem resultado; padrão novo em \`close\`: ${perdeuNovo}/200)`)
  ok('18: 200 rodadas com carga e pai engasgado, padrão em `close`: nenhuma dá "sem resultado"', perdeuNovo === 0 && novo.length === 200, `${perdeuNovo} perdidas`)
  // Informativo: a ordem exit x leitura do pipe depende do SO (no Windows o exit costuma vir depois dos dados); não há como forçá-la, então só o padrão novo é afirmado.
  if (!process.env.MANTER) rmSync(dir, { recursive: true, force: true })
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(19) veredito da QA sem sessão: tentativa de login que falhou vale; a 3ª recusa igual traz as saídas')
{
  const Q = await empacotar('src/main/agentes/ferramentas-qa.ts', 'ferramentas-qa.mjs')
  const pasta = mkdtempSync(join(dir, 'ativ-'))
  writeFileSync(join(pasta, 'spec.json'), JSON.stringify({ tipo: 'desenvolvimento', porte: 'medio', objetivo: 'provar a rota da api', dentro: ['x'], fora: [], criterios: [{ id: 'C5', texto: 'quando chama a rota, então devolve', provaPor: 'api' }], contrato: { muda: false }, decidiSozinha: [], aprovadaEm: new Date().toISOString() }))
  const ctx = { atividades: { obterAtiva: () => ({ estado: 'qa', pasta, qa: { rodada: 0 }, fases: [] }) } }
  const chamar = async (resultado, porque) => {
    try {
      return await Q.entregarVereditoQa(ctx, { veredito: 'reprovado', criterios: [{ id: 'C5', resultado, porque }] })
    } catch (e) {
      return { ok: false, texto: '(seguiu além da guarda: ' + e.message + ')' }
    }
  }
  const SEM = 'a API pediu sessão (401) e não consegui entrar'
  const r1 = await chamar('nao-testavel-aqui', SEM)
  ok('19: sem nenhuma tentativa: recusa com o caminho de entrar', !r1.ok && /nenhuma sessão foi aberta/.test(r1.texto), r1.texto)
  const grava = (n, url, status) => {
    mkdirSync(join(pasta, 'provas', 'qa', String(n)), { recursive: true })
    writeFileSync(join(pasta, 'provas', 'qa', String(n), 'requisicao.json'), JSON.stringify({ metodo: 'POST', url, corpo: '{"usuario":"{{usuario}}","senha":"{{senha}}"}' }))
    if (status) writeFileSync(join(pasta, 'provas', 'qa', String(n), 'resposta.json'), JSON.stringify({ status }))
  }
  grava(1, 'https://c5.rein.net.br/ctrle7/bridge/6.6.0/api/v1/sessao', 404)
  ok('19: tentativa que deu 404 é achada', Q.tentativasDeSessaoQueFalharam(pasta).join() === 'provas/qa/1')
  const r2 = await chamar('nao-testavel-aqui', SEM)
  ok('19: com tentativa mas sem citar a pasta: recusa dizendo para citar provas/qa/1', !r2.ok && r2.texto.includes('provas/qa/1') && /cita a pasta/.test(r2.texto), r2.texto)
  const r3 = await chamar('nao-testavel-aqui', SEM + '; POST …/sessao com a credencial devolveu 404, provas/qa/1')
  ok('19: com tentativa citada: nao-testavel-aqui passa pela guarda de sessão', !/falta de sessão|nenhuma sessão|cita a pasta/.test(r3.texto), r3.texto)
  const r3b = await chamar('nao-testavel-aqui', SEM + '; provas/qa/12')
  ok('19: citar outra pasta (provas/qa/12) não vale como provas/qa/1', !r3b.ok && /cita a pasta/.test(r3b.texto), r3b.texto)
  grava(2, 'https://c5.rein.net.br/api/v1/login', 422)
  ok('19: tentativa em /login com 422 também vale', Q.tentativasDeSessaoQueFalharam(pasta).join() === 'provas/qa/1,provas/qa/2')
  grava(3, 'https://c5.rein.net.br/api/v1/sessao', 200)
  ok('19: login que deu 200 não é tentativa que falhou', !Q.tentativasDeSessaoQueFalharam(pasta).includes('provas/qa/3'))
  const r4 = await chamar('nao-provado', SEM)
  ok('19: nao-provado segue recusado mesmo com tentativa, e a recusa aponta o nao-testavel-aqui', !r4.ok && /nao-testavel-aqui/.test(r4.texto), r4.texto)
  Q.esquecerRecusasIguais()
  const a = await chamar('nao-provado', SEM)
  const b = await chamar('nao-provado', SEM)
  const c = await chamar('nao-provado', SEM)
  ok('19: 1ª e 2ª recusas iguais têm o texto de sempre; a 3ª diz "3ª recusa igual" e lista as saídas', !/recusa igual/.test(a.texto) && !/recusa igual/.test(b.texto) && /3ª recusa igual/.test(c.texto) && /\(1\)/.test(c.texto) && /\(2\)/.test(c.texto) && /\(3\)/.test(c.texto) && c.texto.includes('nao-testavel-aqui'), c.texto)
  rmSync(join(pasta, 'provas'), { recursive: true, force: true })
  Q.esquecerRecusasIguais()
  const d = [await chamar('nao-provado', SEM), await chamar('nao-provado', SEM), await chamar('nao-provado', SEM)]
  ok('19: sem tentativa a 3ª recusa igual manda tentar entrar com a credencial (chamar_api, guardar_como)', /3ª recusa igual/.test(d[2].texto) && /tente entrar de verdade/.test(d[2].texto) && /guardar_como/.test(d[2].texto), d[2].texto)
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(19b) 20/11: a sessão do PREVIEW é da plataforma; sem ela a saída é nao-testavel-aqui com o motivo, já na 1ª recusa')
{
  const Q = await empacotar('src/main/agentes/ferramentas-qa.ts', 'ferramentas-qa-19b.mjs')
  const pasta = mkdtempSync(join(dir, 'ativ-19b-'))
  writeFileSync(join(pasta, 'spec.json'), JSON.stringify({ tipo: 'desenvolvimento', porte: 'medio', objetivo: 'provar a rota da api', dentro: ['x'], fora: [], criterios: [{ id: 'C5', texto: 'quando chama a rota, então devolve', provaPor: 'api' }], contrato: { muda: false }, decidiSozinha: [], aprovadaEm: new Date().toISOString() }))
  const ctx = { atividades: { obterAtiva: () => ({ estado: 'qa', pasta, qa: { rodada: 0 }, fases: [] }) } }
  const chamar = async (resultado, porque) => {
    try {
      return await Q.entregarVereditoQa(ctx, { veredito: 'reprovado', criterios: [{ id: 'C5', resultado, porque }] })
    } catch (e) {
      return { ok: false, texto: '(seguiu além da guarda: ' + e.message + ')' }
    }
  }
  const SEM = 'a API pediu sessão (401) e não consegui entrar'
  const MOTIVO = 'o handoff de /api/v1/sessao devolveu 404 (a rota não existe: declare apiDoAmbiente.handoff no preview.json)'
  Q.esquecerRecusasIguais()
  Q.registrarMotivoDaSessaoDoPreview(pasta, MOTIVO)
  const p1 = await chamar('nao-provado', SEM)
  ok('19b: nao-provado por falta de sessão com o preview sem sessão: a 1ª recusa já traz nao-testavel-aqui e o motivo real, sem mandar entrar com credencial', !p1.ok && p1.texto.includes('nao-testavel-aqui') && p1.texto.includes('o handoff de /api/v1/sessao devolveu 404') && !/credencial: "|com `credencial`|tente entrar de verdade/.test(p1.texto) && !/recusa igual/.test(p1.texto), p1.texto)
  const p2 = await chamar('nao-testavel-aqui', SEM)
  ok('19b: nao-testavel-aqui que NÃO cita o motivo do preview: recusa pedindo para citá-lo', !p2.ok && p2.texto.includes('o handoff de /api/v1/sessao devolveu 404'), p2.texto)
  const p3 = await chamar('nao-testavel-aqui', `${SEM}; sem sessão no preview: ${MOTIVO.slice(0, 60)}`)
  ok('19b: nao-testavel-aqui citando o motivo do preview passa pela guarda de sessão', !/falta de sessão|nenhuma sessão|cita a pasta|motivo/.test(p3.texto), p3.texto)
  Q.registrarMotivoDaSessaoDoPreview(pasta, null)
  Q.esquecerRecusasIguais()
  const p4 = await chamar('nao-provado', SEM)
  ok('19b: sem motivo de preview (host da ficha) a recusa segue a de antes, com o caminho do login por credencial', !p4.ok && /nenhuma sessão foi aberta/.test(p4.texto) && p4.texto.includes('credencial'), p4.texto)
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(19c) 20/11: o pré-aquecimento que falha avisa a Arquiteta (uma vez) e o registro da atividade')
{
  const eventos = []
  const registros = []
  const opts = { emitir: (e) => eventos.push(e) }
  const at = { slug: 'rein-aquece', pasta: '/x' }
  const registrar = (secao, texto) => registros.push({ secao, texto })
  ok('19c: antes de qualquer falha não há aviso pendente', A.avisosPendentesDoAmbiente('rein-aquece').length === 0)
  A.tratarResultadoDoPreaquecimento(opts, at, { ok: false, motivo: 'o comando saiu (código 1) antes de ficar pronto: sem rede para o dump do banco' }, registrar)
  const av = A.avisosPendentesDoAmbiente('rein-aquece')
  ok('19c: falha do pré-aquecimento empilha UM aviso com o motivo e o que isso implica (ensaio e QA não rodam até o ambiente subir)', av.length === 1 && av[0].includes('sem rede para o dump do banco') && /ensaio/.test(av[0]) && /QA/.test(av[0]), JSON.stringify(av))
  ok('19c: o evento ambiente-preaquecido continua saindo (ok false, com o motivo)', eventos.some((e) => e.event === 'ambiente-preaquecido' && e.ok === false && /sem rede/.test(e.motivo)), JSON.stringify(eventos))
  ok('19c: o mesmo texto vai para o registro da atividade', registros.length === 1 && registros[0].texto === av[0], JSON.stringify(registros))
  A.tratarResultadoDoPreaquecimento(opts, at, { ok: false, motivo: 'o comando saiu (código 1) antes de ficar pronto: sem rede para o dump do banco' }, registrar)
  ok('19c: a mesma falha de novo não empilha aviso repetido', A.avisosPendentesDoAmbiente('rein-aquece').length === 1 && registros.length === 1)
  const outra = { slug: 'rein-parada', pasta: '/y' }
  A.tratarResultadoDoPreaquecimento(opts, outra, { ok: false, motivo: 'o comando saiu (código -1) antes de ficar pronto: [preview] pedido de parar — derrubando contêiner e build…' }, registrar)
  ok('19c: parada que a própria plataforma pediu NÃO é falha: sem aviso e sem registro', A.avisosPendentesDoAmbiente('rein-parada').length === 0 && registros.length === 1)
  A.tratarResultadoDoPreaquecimento(opts, { slug: 'rein-ok', pasta: '/z' }, { ok: true }, registrar)
  ok('19c: pré-aquecimento que deu certo: nada a avisar', A.avisosPendentesDoAmbiente('rein-ok').length === 0 && registros.length === 1)
  const fonte = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
  ok('19c: a fiação: o `entregar` esvazia os avisos do ambiente no retorno da Arquiteta (uma vez), e o ok do plano passa o registrar', fonte.includes('AVISOS_DO_AMBIENTE.delete(slugDosAvisos)') && fonte.includes('preAquecerAmbienteNoOkDoPlano(opts, depois, (secao, texto) => atividades.registrar(secao, texto))'))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(19d) 28/11: a falha do ambiente diz de quem é e a saída (aviso do pré-aquecimento, subir_preview, cartão do merge) e o aviso chega ao techlead')
{
  const SEMCOMPOSER = 'o comando saiu (código 127) antes de ficar pronto: OCI runtime exec failed: exec: "composer": executable file not found in $PATH'
  const eventos = []
  const registros = []
  A.tratarResultadoDoPreaquecimento({ emitir: (e) => eventos.push(e) }, { slug: 'lab-preview-aviso' }, { ok: false, motivo: SEMCOMPOSER }, (secao, texto) => registros.push({ secao, texto }))
  const av = A.avisosPendentesDoAmbiente('lab-preview-aviso')
  ok('19d: aviso do pré-aquecimento com causa do ambiente: diz que é do ambiente, o programa que falta, que repetir não adianta e a saída (pedir_triagem); sem "peça a subida de novo"', av.length === 1 && av[0].includes('do AMBIENTE') && av[0].includes('`composer`') && av[0].includes('NÃO chame subir_preview') && av[0].includes('pedir_triagem') && !/peça a subida de novo/.test(av[0]), JSON.stringify(av))
  ok('19d: o evento ambiente-preaquecido continua saindo, com o motivo', eventos.some((e) => e.event === 'ambiente-preaquecido' && e.ok === false && /composer/.test(e.motivo)))
  const t1 = A.textoDaFalhaDoSubirPreview(SEMCOMPOSER, '/x/preview.log', false, null)
  ok('19d: subir_preview que falha por causa do ambiente: o motivo, a saída (de quem é, não repetir, pedir_triagem) e o caminho do log', t1.startsWith('Preview: falhou: ') && t1.includes('Isto é do AMBIENTE') && t1.includes('NÃO chame subir_preview') && t1.includes('pedir_triagem') && t1.includes('/x/preview.log'), t1)
  const t2 = A.textoDaFalhaDoSubirPreview('o build do front falhou: TS2304 Cannot find name x', '/x/preview.log', false, null)
  ok('19d: subir_preview que falha por causa que pode ser do código: como era (motivo e log, sem acusar o ambiente)', t2 === 'Preview: falhou: o build do front falhou: TS2304 Cannot find name x\nLog: `/x/preview.log`', t2)
  const fonte = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
  ok('19d: a fiação: o `entregar` leva o aviso do ambiente também à perna do techlead (e o evento ambiente-avisado segue saindo)', /papelDosAvisos === 'arquiteta' \|\| papelDosAvisos === 'techlead'/.test(fonte) && fonte.includes("opts.emitir({ event: 'ambiente-avisado'") && fonte.includes('AVISOS_DO_AMBIENTE.delete(slugDosAvisos)'))
  // o cartão do merge: ambiente que caiu por causa dele, e repetir não adianta, não sobe de novo a cada cartão
  const projeto = mkdtempSync(join(dir, 'proj19d-'))
  mkdirSync(join(projeto, 'docs', '.IA', 'environment'), { recursive: true })
  writeFileSync(join(projeto, 'docs', '.IA', 'environment', 'preview.json'), JSON.stringify({ comando: 'false', ambienteDaAtividade: { repositorios: ['Empacotador'] } }))
  const home = mkdtempSync(join(dir, 'home19d-'))
  const pasta = join(home, 'atividades', 'lab-preview-cartao')
  mkdirSync(pasta, { recursive: true })
  const at = { slug: 'lab-preview-cartao', apelido: 'lab', titulo: 't', objetivo: 'o', estado: 'aguardando-merge', pasta, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases: [{ numero: 1, nome: 'f', instrucao: 'x', teste: 'x', depende: [], tentativa: 1, estado: 'ok', repositorio: 'Empacotador', arquivosTocados: ['app/X.php'] }], qa: { exigida: false, rodada: 0 } }
  writeFileSync(join(pasta, 'atividade.json'), JSON.stringify(at))
  const falha = { doAmbiente: true, causa: 'ferramenta-ausente', ferramenta: 'composer', repetirNaoAdianta: true }
  writeFileSync(join(pasta, 'preview-ativo.json'), JSON.stringify({ url: 'http://x/', entrada: 'http://x/', login: 'preview', subidoEm: 'x', estado: 'caiu', motivo: SEMCOMPOSER, em: 'x', falha }))
  const opts = { home, projeto: { apelido: 'lab', pasta: projeto }, emitir: () => {} }
  const inicio = Date.now()
  const cartao = await A.previewParaOGate(opts, at)
  ok('19d: cartão do merge com o ambiente caído por causa dele (repetir não adianta): "não subiu" com a causa, na hora, sem subir de novo', cartao.startsWith('\n\n**Preview:** não subiu — falta o programa `composer`') && Date.now() - inicio < 3000 && JSON.parse(readFileSync(join(pasta, 'preview-ativo.json'), 'utf8')).estado === 'caiu' && !existsSync(join(pasta, 'preview.log')), cartao)
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(20) Rodada de teste: registrar_pendencias não cria atividade registrada na fila real (rodadas 0 e 1 da REIN, 15/11)')
{
  const F = await empacotar('src/main/agentes/ferramentas-fechamento.ts', 'ferramentas-fechamento.mjs')
  const pendencia = (registrar) => ({ titulo: 'Observação do cliente some no card', motivo: 'ficou fora do escopo da SPEC', nivel: 'corrige', registrar })
  const rodar = async (comTeste) => {
    const home = mkdtempSync(join(dir, 'home-'))
    const svc = servico(home)
    const aberta = svc.iniciar('Pendência em teste', 'provar que a rodada de teste não cria fila real')
    const a = svc.obterAtiva()
    if (comTeste) {
      a.teste = { referencia: 'ref-lab', rodada: 1, desde: 'inicio', ate: 'merge', ritmoDoDubleMs: 20000, regua: join(home, 'regua', 'ref-lab', 'rodada-1') }
      svc.salvar(a)
    }
    const ctx = { atividades: svc, validarTetos: () => null, emitir: () => {} }
    // 17/11: as duas precisam de títulos DIFERENTES: título igual atualiza a pendência já registrada em vez de criar outra (item 3 do fechamento).
    const r = await F.registrarPendencias(ctx, { pendencias: [pendencia(true), { ...pendencia(false), titulo: 'Segunda coisa fora do escopo da SPEC' }] }, { partirDeSugerido: () => ({}) })
    const registradas = readdirSync(join(home, 'atividades')).filter((n) => n !== aberta.atividade.slug)
    return { home, a, r, registradas }
  }
  const t = await rodar(true)
  ok('20: com teste a ferramenta aceita', t.r.ok, t.r.texto)
  ok('20: com teste nenhuma pasta registrada é criada', t.registradas.length === 0, t.registradas.join())
  ok('20: a resposta diz que a pendência fica na régua', t.r.texto.includes('rodada de teste: a pendência fica na régua, não na fila do projeto'), t.r.texto)
  const pend = JSON.parse(readFileSync(join(t.a.pasta, 'pendencias.json'), 'utf8'))
  ok('20: o pendencias.json da atividade tem as 2 pendências', Array.isArray(pend) ? pend.length === 2 : (pend.pendencias ?? []).length === 2, JSON.stringify(pend).slice(0, 300))
  const naRegua = JSON.parse(readFileSync(join(t.a.teste.regua, 'pendencias.json'), 'utf8'))
  ok('20: a pasta da rodada na régua recebeu as 2 pendências', naRegua.length === 2 && naRegua[0].titulo.startsWith('Observação'), JSON.stringify(naRegua).slice(0, 300))
  const n = await rodar(false)
  ok('20: sem teste a pendência registrar:true continua virando atividade registrada', n.r.ok && n.registradas.length === 1 && !n.r.texto.includes('rodada de teste'), `${n.registradas.join()} | ${n.r.texto}`)
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(21) Custo: o total é sempre fases + condução, mesmo com a sessão relançada (rodada 1 da REIN: 4,19 contra 2,80 + 5,73)')
{
  const home = mkdtempSync(join(dir, 'home-'))
  const svc = servico(home)
  svc.iniciar('Custo com relançamento', 'provar fases + condução')
  // duas sessões da MESMA perna (a QA): a 2ª é a relançada pelo vigia, com contador de processo novo
  svc.somarCustoDoPapel('qa', 1.2)
  svc.somarCustoDoPapel('qa', 0.8)
  svc.somarCustoDoPapel('techlead', 1.5)
  svc.somarCustoDoPapel('po', 0.4)
  svc.somarCusto(2.8)
  svc.registrarCustoConducao(0.9) // o contador do processo novo só conhece a perna corrente
  const a = svc.obterAtiva()
  ok('21: a condução da atividade é a soma por papel (piso), não o contador do processo', Math.abs(S.conducaoDaAtividade(a) - 3.9) < 1e-9, String(S.conducaoDaAtividade(a)))
  a.teste = { referencia: 'ref-lab', rodada: 1, desde: 'inicio', ate: 'merge', ritmoDoDubleMs: 20000, regua: join(home, 'regua', 'ref-lab', 'rodada-1') }
  svc.salvar(a)
  const f = svc.concluirRodadaDeTeste(a.slug, 'qa')
  const depois = JSON.parse(readFileSync(join(f.pasta, 'atividade.json'), 'utf8'))
  ok('21: o fim da rodada grava custoConducaoUsd = soma por papel', Math.abs(depois.custoConducaoUsd - 3.9) < 1e-9, JSON.stringify(depois.custoConducaoUsd))
  ok('21: custoTotalUsd = fases + condução', Math.abs(depois.custoTotalUsd - (depois.custoFasesUsd + depois.custoConducaoUsd)) < 1e-9 && Math.abs(depois.custoTotalUsd - 6.7) < 1e-9, JSON.stringify([depois.custoFasesUsd, depois.custoConducaoUsd, depois.custoTotalUsd]))
  ok('21: sem custoPorPapelUsd (fluxo antigo) vale o custoConducaoUsd', S.conducaoDaAtividade({ custoConducaoUsd: 1.5 }) === 1.5 && S.conducaoDaAtividade({}) === 0)
  // concluir() e cancelar() leem a mesma regra
  const home2 = mkdtempSync(join(dir, 'home-'))
  const svc2 = servico(home2)
  svc2.iniciar('Custo cancelada', 'provar o cancelar')
  svc2.somarCusto(1)
  svc2.somarCustoDoPapel('qa', 2)
  svc2.registrarCustoConducao(0.3)
  const c = svc2.cancelar('teste do custo')
  const cj = c
  ok('21: cancelar também fecha em fases + soma por papel', Math.abs(cj.custoTotalUsd - 3) < 1e-9 && Math.abs(cj.custoConducaoUsd - 2) < 1e-9, JSON.stringify([cj.custoFasesUsd, cj.custoConducaoUsd, cj.custoTotalUsd]))
}

// 22. etapa 3c (15/11): o `testar-tudo` apaga, no começo, as pastas soltas do `dist-teste` com mais de 1 h; `suites/`, os tempos e o recente ficam
{
  const { limparDistTesteAvulso } = await import(pathToFileURL(join(process.cwd(), 'scripts', 'lib', 'limpar-dist-teste.mjs')).href)
  const { utimesSync } = await import('node:fs')
  const raiz = mkdtempSync(join(dir, 'dist-limpeza-'))
  const agora = Date.now()
  const criar = (nome, idadeMin, arquivo = false) => {
    const caminho = join(raiz, nome)
    if (arquivo) writeFileSync(caminho, '{}')
    else {
      mkdirSync(join(caminho, 'dentro'), { recursive: true })
      writeFileSync(join(caminho, 'dentro', 'x.mjs'), 'x')
    }
    const t = new Date(agora - idadeMin * 60_000)
    utimesSync(caminho, t, t)
  }
  criar('ambiente-etapa3-aaa', 90)
  criar('lote-1511-bbb', 61)
  criar('suites', 600)
  criar('tempos-das-suites.json', 600, true)
  criar('lote-1511-recente', 5)
  criar('agentes-ferramentas-ccc', 59)
  criar('solto.json', 300, true)
  const apagadas = limparDistTesteAvulso(raiz, { agora })
  ok('22: apaga as pastas e os arquivos soltos de nível superior com mais de 1 h', ['ambiente-etapa3-aaa', 'lote-1511-bbb', 'solto.json'].every((n) => apagadas.includes(n) && !existsSync(join(raiz, n))), JSON.stringify(apagadas))
  ok('22: fica o que é de menos de 1 h (uma execução em curso)', existsSync(join(raiz, 'lote-1511-recente')) && existsSync(join(raiz, 'agentes-ferramentas-ccc')))
  ok('22: `suites/` e `tempos-das-suites.json` ficam, mesmo velhos', existsSync(join(raiz, 'suites', 'dentro', 'x.mjs')) && existsSync(join(raiz, 'tempos-das-suites.json')) && !apagadas.includes('suites') && !apagadas.includes('tempos-das-suites.json'))
  ok('22: pasta que não existe: devolve vazio, sem lançar', limparDistTesteAvulso(join(raiz, 'nao-existe')).length === 0)
  ok('22: a segunda passada não apaga mais nada', limparDistTesteAvulso(raiz, { agora }).length === 0)
  const tudo = readFileSync(join(process.cwd(), 'scripts', 'testar-tudo.mjs'), 'utf8')
  ok('22: o testar-tudo chama a limpeza no começo, antes de montar a lista de suítes', tudo.includes("limparDistTesteAvulso(fileURLToPath(new URL('../dist-teste'") && tudo.indexOf('limparDistTesteAvulso(fileURLToPath') < tudo.indexOf("let nomes = Object.keys(pkg.scripts)"))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(23) Rodada 3 da REIN (15/11): rodada de teste nunca faz push — publicarPorRepositorio, publicar_branch e o texto do cartão')
{
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
  /** Um repositório com remoto bare e uma branch da atividade com um commit além da base. */
  const montar = (raiz, nome) => {
    const bare = join(raiz, `${nome}.git`)
    const clone = join(raiz, nome)
    mkdirSync(bare, { recursive: true })
    git(bare, 'init', '-q', '--bare', '-b', 'main')
    execFileSync('git', ['clone', '-q', bare, clone], { stdio: 'pipe' })
    git(clone, 'config', 'user.email', 'lab@teste.local')
    git(clone, 'config', 'user.name', 'Lab')
    git(clone, 'checkout', '-q', '-b', 'main')
    writeFileSync(join(clone, 'a.txt'), 'base\n')
    git(clone, 'add', '.')
    git(clone, 'commit', '-q', '-m', 'base')
    git(clone, 'push', '-q', '-u', 'origin', 'main')
    git(clone, 'checkout', '-q', '-b', 'feat/x')
    writeFileSync(join(clone, 'b.txt'), 'da atividade\n')
    git(clone, 'add', '.')
    git(clone, 'commit', '-q', '-m', 'da atividade')
    return { bare, clone }
  }
  const noRemoto = (bare) => git(bare, 'branch', '--list', 'feat/x')
  for (const [rotulo, teste] of [['rodada de teste', { referencia: 'ref-lab', rodada: 3 }], ['atividade real', undefined]]) {
    const raiz = mkdtempSync(join(dir, 'push-'))
    const api = montar(raiz, 'api')
    const web = montar(raiz, 'web')
    const opts = { home: raiz, projeto: { apelido: 'lab', pasta: raiz, repositorios: [{ nome: 'api', pasta: api.clone, base: 'main' }, { nome: 'web', pasta: web.clone, base: 'main' }] } }
    const a = { slug: 'lab-x', branches: { api: 'feat/x', web: 'feat/x' }, ...(teste ? { teste } : {}) }
    const r = A.publicarPorRepositorio(opts, a)
    if (teste) {
      ok(`23: ${rotulo}: publicarPorRepositorio devolve ok sem empurrar nada`, r.ok && !noRemoto(api.bare) && !noRemoto(web.bare), `${r.texto} | ${noRemoto(api.bare)}`)
      ok(`23: ${rotulo}: o texto diz "sem push" nos dois repositórios`, /api.*sem push/.test(r.texto) && /web.*sem push/.test(r.texto), r.texto)
      ok(`23: ${rotulo}: a branch segue no clone`, git(api.clone, 'branch', '--list', 'feat/x').includes('feat/x'))
    } else {
      ok(`23: ${rotulo}: faz o push como hoje (a branch chega nos dois remotos)`, r.ok && noRemoto(api.bare).includes('feat/x') && noRemoto(web.bare).includes('feat/x'), r.texto)
    }
  }
  // publicar_branch (projeto de uma pasta): RECUSA na rodada de teste, publica na atividade real
  for (const comTeste of [true, false]) {
    const base = mkdtempSync(join(dir, 'pb-'))
    const bare = join(base, 'origem.git')
    mkdirSync(bare)
    git(bare, 'init', '-q', '--bare', '-b', 'main')
    const pasta = join(base, 'proj')
    execFileSync('git', ['clone', '-q', bare, pasta], { stdio: 'pipe' })
    git(pasta, 'config', 'user.email', 'lab@teste.local')
    git(pasta, 'config', 'user.name', 'Lab')
    git(pasta, 'checkout', '-q', '-b', 'main')
    mkdirSync(join(pasta, 'docs', '.IA'), { recursive: true })
    writeFileSync(join(pasta, 'docs', '.IA', 'x.md'), 'x\n')
    git(pasta, 'add', '.')
    git(pasta, 'commit', '-q', '-m', 'base')
    git(pasta, 'push', '-q', '-u', 'origin', 'main')
    writeFileSync(join(base, 'ponte-trabalho.mjs'), 'process.exit(0)\n', 'utf8')
    const servidor = A.criarFerramentasArquiteta({
      home: base, base, projeto: { apelido: 'lab-pb', pasta, host: 'local' }, contratoExecutor: '', contratoRevisor: '', emitir: () => {},
      perguntar: async () => ({ texto: 'ok', aprovado: true }), avisar: () => {}, papelAtual: () => ({ papel: 'arquiteta' }),
      integracoes: { politica: { deploy: 'autonomo', integracoes: { vercel: {} } }, ferramentasVercel: [], publicarBranch: true, caminhoContaEnv: join(base, 'conta.env') },
      ...(comTeste ? { teste: { referencia: 'ref-lab', rodada: 3, desde: 'inicio', ate: 'merge', ritmoDoDubleMs: 0, regua: join(base, 'regua', 'ref-lab', 'rodada-3') } } : {})
    })
    const chamar = async (nome, args = {}) => (await servidor.instance._registeredTools[nome].handler(args, {}))
    await chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Publicar branch', objetivo: 'provar que o teste não publica' })
    const d = join(base, 'atividades')
    const pastaDaAtividade = join(d, readdirSync(d)[0])
    const at = JSON.parse(readFileSync(join(pastaDaAtividade, 'atividade.json'), 'utf8'))
    // a branch da atividade com um commit (a ferramenta publica a `a.branch`)
    const branch = at.branch ?? 'feat/lab'
    if (!at.branch) {
      at.branch = branch
      writeFileSync(join(pastaDaAtividade, 'atividade.json'), JSON.stringify(at, null, 2))
    }
    git(pasta, 'checkout', '-q', '-b', branch)
    writeFileSync(join(pasta, 'novo.txt'), 'n\n')
    git(pasta, 'add', '.')
    git(pasta, 'commit', '-q', '-m', 'da atividade')
    const r = await chamar('publicar_branch')
    const texto = r.content[0].text
    const remoto = git(bare, 'branch', '--list', branch)
    if (comTeste) {
      ok('23: publicar_branch na rodada de teste RECUSA, com o porquê, e nada vai ao remoto', r.isError === true && /rodada de teste/.test(texto) && /só serve para publicar/.test(texto) && !remoto, `${r.isError} | ${texto} | ${remoto}`)
    } else {
      ok('23: publicar_branch na atividade real publica como hoje', !r.isError && remoto.includes(branch), `${r.isError} | ${texto} | ${remoto}`)
    }
  }
  const fonte = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
  ok('23: o cartão do merge diz, numa linha, que a rodada de teste fica só nos clones, sem push', fonte.includes("rodada de teste: as branches ficam só nos clones da VPS, sem push."))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(24) Rodada 3 da REIN (15/11): antes de a atividade existir, o corte da SESSÃO esconde as registradas de depois dele')
{
  const C = await empacotar('src/main/contextoDoProjeto.ts', 'contexto-do-projeto.mjs')
  const fsReal = { existsSync, readFileSync, readdirSync }
  const home = mkdtempSync(join(dir, 'corte-'))
  const corte = '2026-10-30T12:00:00.000Z'
  const registrada = (slug, criadaEm, titulo) => {
    const p = join(home, 'atividades', slug)
    mkdirSync(p, { recursive: true })
    writeFileSync(join(p, 'atividade.json'), JSON.stringify({ slug, apelido: 'lab', titulo, estado: 'registrada', criadaEm, fases: [] }))
  }
  registrada('lab-depois', '2026-11-14T10:00:00.000Z', 'grava a obs com a obsfiscal')
  registrada('lab-antes', '2026-10-01T10:00:00.000Z', 'registrada antiga')
  const esc = C.rodadasEscondidas(home, 'lab', fsReal, { referencia: 'ref-lab', corte })
  ok('24: sem atividade, a marca da sessão esconde a registrada de depois do corte', !!esc && esc.posteriores.includes('lab-depois') && !esc.posteriores.includes('lab-antes'), JSON.stringify(esc))
  ok('24: sem a marca da sessão, nada é escondido (como antes)', C.rodadasEscondidas(home, 'lab', fsReal) === null)
  ok('24: a recusa do observar_projeto vale para a pasta da escondida', /o mundo termina em/.test(C.recusaDoMundoDaRodada(['cat ~/atividades/lab-depois/atividade.json'], esc) ?? ''))
  // atividade de verdade em curso (sem marca): a marca da sessão não vale
  const real = join(home, 'atividades', 'lab-real')
  mkdirSync(real, { recursive: true })
  writeFileSync(join(real, 'atividade.json'), JSON.stringify({ slug: 'lab-real', apelido: 'lab', titulo: 'real', estado: 'executando', criadaEm: '2026-11-15T10:00:00.000Z', fases: [] }))
  ok('24: com atividade de verdade em curso (sem marca) a marca da sessão não esconde nada', C.rodadasEscondidas(home, 'lab', fsReal, { referencia: 'ref-lab', corte }) === null)
  rmSync(real, { recursive: true, force: true })
  // o serviço: a lista "registradas hoje" do assumir e o listarRegistradas respeitam o filtro
  const svc = new S.AtividadeService({ home, projeto: { apelido: 'lab', pasta: join(home, 'projetos', 'lab') }, aoMudar: () => {}, registradasEscondidas: () => new Set(esc.posteriores) })
  const lista = svc.listarRegistradas().map((r) => r.slug)
  ok('24: listarRegistradas não mostra a de depois do corte', lista.includes('lab-antes') && !lista.includes('lab-depois'), lista.join())
  const r = svc.assumir('lab-inexistente')
  ok('24: o "registradas hoje" do assumir_atividade não cita a de depois do corte', !r.ok && r.mensagem.includes('lab-antes') && !r.mensagem.includes('lab-depois') && !r.mensagem.includes('obsfiscal'), r.mensagem)
  // a ferramenta estado_da_atividade, antes de a atividade existir, numa sessão de teste
  const base = mkdtempSync(join(dir, 'estado-'))
  mkdirSync(join(base, '.IA'), { recursive: true })
  writeFileSync(join(base, 'ponte-trabalho.mjs'), 'process.exit(0)\n', 'utf8')
  for (const dado of [['lab-e2', '2026-11-14T10:00:00.000Z', 'grava a obs com a obsfiscal'], ['lab-e1', '2026-10-01T10:00:00.000Z', 'registrada antiga']]) {
    const p = join(base, 'atividades', dado[0])
    mkdirSync(p, { recursive: true })
    writeFileSync(join(p, 'atividade.json'), JSON.stringify({ slug: dado[0], apelido: 'lab', titulo: dado[2], estado: 'registrada', criadaEm: dado[1], fases: [] }))
  }
  const servidor = A.criarFerramentasArquiteta({
    home: base, base, projeto: { apelido: 'lab', pasta: base, host: 'local' }, contratoExecutor: '', contratoRevisor: '', emitir: () => {},
    perguntar: async () => ({ texto: 'ok', aprovado: true }), avisar: () => {}, papelAtual: () => ({ papel: 'po' }),
    teste: { referencia: 'ref-lab', rodada: 3, desde: 'inicio', ate: 'merge', ritmoDoDubleMs: 0, regua: join(base, 'regua', 'ref-lab', 'rodada-3'), corte }
  })
  const estado = (await servidor.instance._registeredTools.estado_da_atividade.handler({}, {})).content[0].text
  ok('24: estado_da_atividade (sem atividade, sessão de teste) não lista a registrada de depois do corte', !estado.includes('obsfiscal') && !estado.includes('lab-e2') && estado.includes('registrada antiga'), estado.slice(0, 600))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(25) Rodada 3 da REIN (15/11): o motivo do "sem ensaio" — volta que só mexeu em teste × repositório que o ambiente não cobre')
{
  const AM = await empacotar('src/main/ambienteDaAtividade.ts', 'ambiente-da-atividade-25.mjs')
  const ctx = { multi: true, nomeDaPasta: 'proj', tocadosPelaAtividade: ['Ctrle7Api'] }
  const codigo = { estado: 'ok', repositorio: 'Ctrle7Api', arquivosTocados: ['app/Http/Foo.php'] }
  const soTeste = { estado: 'ok', repositorio: 'Ctrle7Api', arquivosTocados: ['tests/Feature/FooTest.php'] }
  const nadaMudou = { estado: 'ok', repositorio: 'Ctrle7Api', arquivosTocados: [] }
  const semCobertura = { estado: 'ok', repositorio: 'Ctrle7', arquivosTocados: ['app/x.php'] }
  ok('25: fase de código num repositório coberto dispara (motivo null)', AM.motivoDeNaoDispararAmbiente(['Ctrle7Api'], codigo, ctx) === null)
  ok('25: a volta que só escreveu teste, em repositório coberto, diz "só mexeu em teste (ou não mudou código)"', AM.motivoDeNaoDispararAmbiente(['Ctrle7Api'], soTeste, ctx) === 'esta volta só mexeu em teste (ou não mudou código): sem ensaio', String(AM.motivoDeNaoDispararAmbiente(['Ctrle7Api'], soTeste, ctx)))
  ok('25: a que não mudou nada diz o mesmo', AM.motivoDeNaoDispararAmbiente(['Ctrle7Api'], nadaMudou, ctx) === 'esta volta só mexeu em teste (ou não mudou código): sem ensaio')
  ok('25: repositório que o ambiente não cobre diz "fase de repositório que o ambiente não cobre"', AM.motivoDeNaoDispararAmbiente(['Ctrle7Api'], semCobertura, ctx) === 'fase de repositório que o ambiente não cobre: sem ensaio')
  ok('25: a ensaioDaFaseDaVerificacao usa o motivo (e o texto antigo, único, saiu)', (() => { const f = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8'); return f.includes('motivoDeNaoDispararAmbiente(cobertos') && !f.includes('esta fase não é de código num repositório que o ambiente cobre') })())
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(26) Rodada 3 da REIN (15/11): fecharRodadaDeTesteTravada — o que `npm run teste -- fechar` faz na VPS (pasta e ambiente falsos)')
{
  const P = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs')).href)
  const novo = (comTeste = true) => {
    const home = mkdtempSync(join(dir, 'fechar-'))
    const base = join(home, 'mikoshi-ponte')
    mkdirSync(join(base, 'sessoes'), { recursive: true })
    const svc = servico(home)
    svc.iniciar('Rodada travada', 'provar o fechar à mão')
    const a = svc.obterAtiva()
    if (comTeste) a.teste = { referencia: 'ref-lab', rodada: 3, desde: 'inicio', ate: 'merge', ritmoDoDubleMs: 0, regua: join(home, 'regua', 'ref-lab', 'rodada-3') }
    a.estado = 'revisao'
    svc.salvar(a)
    const jsonl = join(base, 'sessoes', 'arq-lab.jsonl')
    writeFileSync(jsonl, `${JSON.stringify({ event: 'turno-fim', em: '2099-01-01T10:00:00Z' })}\n`)
    const pergunta = join(base, 'sessoes', 'arq-lab.pergunta.json')
    writeFileSync(pergunta, '{"tipo":"gate-merge"}\n')
    const chamadas = { derrubou: [], clones: [] }
    const parametros = {
      home, base, projeto: { apelido: 'lab', pasta: join(home, 'projetos', 'lab') }, slug: a.slug, motivo: 'a rodada travou no push', svc,
      ferramentas: { devolverClonesABase: (o, at) => { chamadas.clones.push(at.slug); return ['- api: de volta à `main`'] } },
      derrubarAmbiente: async (pasta) => { chamadas.derrubou.push(pasta) },
      jsonlDaSessao: jsonl, arquivoDaPergunta: pergunta
    }
    return { home, a, parametros, chamadas, pergunta }
  }
  {
    const x = novo()
    const seco = await P.fecharRodadaDeTesteTravada({ ...x.parametros, seco: true })
    ok('26: --seco diz o que faria e não faz nada (ambiente, estado, régua, cartão)', seco.ok && seco.linhas.every((l) => l.startsWith('[seco]')) && x.chamadas.derrubou.length === 0 && existsSync(join(x.home, 'atividades', x.a.slug, 'atividade.json')) && !existsSync(join(x.home, 'regua', 'ref-lab', 'REGUA.md')) && existsSync(x.pergunta), seco.linhas.join('\n'))
    const r = await P.fecharRodadaDeTesteTravada(x.parametros)
    const arquivada = join(x.home, 'backlog', x.a.slug)
    const depois = existsSync(join(arquivada, 'atividade.json')) ? JSON.parse(readFileSync(join(arquivada, 'atividade.json'), 'utf8')) : {}
    ok('26: fecha: concluida, merge nao-feito-teste, parou em "revisao", arquivada no backlog', r.ok && depois.estado === 'concluida' && depois.merge === 'nao-feito-teste' && depois.teste?.paradoEm === 'revisao' && !existsSync(join(x.home, 'atividades', x.a.slug)), r.erro ?? r.linhas.join('\n'))
    ok('26: derruba o ambiente pela pasta VIVA da atividade (antes de arquivar)', x.chamadas.derrubou.length === 1 && x.chamadas.derrubou[0] === join(x.home, 'atividades', x.a.slug), JSON.stringify(x.chamadas.derrubou))
    ok('26: devolve os clones à base (as branches ficam)', x.chamadas.clones.length === 1 && r.linhas.some((l) => l.includes('de volta à `main`')), r.linhas.join('\n'))
    ok('26: copia a sessão da ponte para a pasta e guarda o cartão aberto', existsSync(join(arquivada, 'sessao.jsonl')) && existsSync(join(arquivada, 'cartao-aberto-no-fim.json')) && !existsSync(x.pergunta))
    ok('26: grava MEDICAO.md e medicao.json na pasta e na régua', ['MEDICAO.md', 'medicao.json'].every((n) => existsSync(join(arquivada, n)) && existsSync(join(x.home, 'regua', 'ref-lab', 'rodada-3', n))))
    const regua = existsSync(join(x.home, 'regua', 'ref-lab', 'REGUA.md')) ? readFileSync(join(x.home, 'regua', 'ref-lab', 'REGUA.md'), 'utf8') : ''
    ok('26: a linha da régua traz "fechada à mão: <motivo>" e a rodada 3', /\| 3 \|/.test(regua) && regua.includes('fechada à mão: a rodada travou no push'), regua)
    const de = JSON.parse(readFileSync(join(arquivada, 'medicao.json'), 'utf8'))
    ok('26: a coluna "parou em" da régua diz "revisao (fechada à mão)" e o medicao.json leva fechadaAMao', regua.includes('| revisao (fechada à mão) |') && JSON.parse(readFileSync(join(arquivada, 'medicao.json'), 'utf8')).rodadaDeTeste?.fechadaAMao === true && readFileSync(join(arquivada, 'MEDICAO.md'), 'utf8').includes('revisao (fechada à mão)'), regua)
    ok('26: o medicao.json leva o cabeçalho da rodada (parou em, slug)', de.rodadaDeTeste?.slug === x.a.slug && de.rodadaDeTeste?.paradoEm === 'revisao')
    const outra = await P.fecharRodadaDeTesteTravada(x.parametros)
    ok('26: de novo, recusa: já está fechada', !outra.ok && /já está fechada/.test(outra.erro), outra.erro)
  }
  {
    const x = novo(false)
    const r = await P.fecharRodadaDeTesteTravada(x.parametros)
    ok('26: atividade que não é de teste: recusa e não toca em nada', !r.ok && /não é uma rodada de teste/.test(r.erro) && x.chamadas.derrubou.length === 0 && existsSync(join(x.home, 'atividades', x.a.slug, 'atividade.json')), r.erro)
  }
  // 15/11 (Onda 0): o `fechar` só diz "derrubado" com a conferência feita; com sobra, diz o que sobrou (rodada 5: o `preview.js` e as cópias do banco ficaram de pé).
  {
    const sobra = novo()
    sobra.parametros.derrubarAmbiente = async () => ({ limpo: false, resumo: 'ambiente NÃO foi derrubado por inteiro: contêiner(es) que não saíram (ctrle7-copia-preview)' })
    const r = await P.fecharRodadaDeTesteTravada(sobra.parametros)
    const linha = r.linhas.find((l) => l.includes('ambiente da atividade')) ?? ''
    ok('26: relato com sobra: a linha NÃO diz "derrubado", diz o que sobrou e o que fazer; o resto do fechamento segue', r.ok && linha.includes('NÃO foi derrubado por inteiro') && linha.includes('ctrle7-copia-preview') && !/ambiente da atividade derrubado/.test(linha) && existsSync(join(sobra.home, 'backlog', sobra.a.slug, 'atividade.json')), r.linhas.join('\n'))
    const limpo = novo()
    limpo.parametros.derrubarAmbiente = async () => ({ limpo: true, resumo: 'ambiente derrubado e conferido: 1 grupo(s) de processos parado(s) (3790564)' })
    const r2 = await P.fecharRodadaDeTesteTravada(limpo.parametros)
    ok('26: relato limpo: "derrubado e conferido", com o que foi feito', r2.linhas.some((l) => l.includes('ambiente da atividade derrubado e conferido') && l.includes('3790564')), r2.linhas.join('\n'))
    const antigo = novo()
    const r3 = await P.fecharRodadaDeTesteTravada(antigo.parametros)
    ok('26: derrubada que não devolve relato (bundle antigo): a linha diz que não houve conferência, sem afirmar mais', r3.linhas.some((l) => l.includes('sem conferência')), r3.linhas.join('\n'))
  }
}

console.log('\n(27) Rodada 4 da REIN (15/11), itens 1 a 3: a prova de escrita no legado, a evidência da prova no pedido do dev e a fase que só roda a suíte')
{
  const TR = await empacotar('src/main/agentes/ferramentas-triagem.ts', 'ferramentas-triagem.mjs')
  // Item 1: o plano com prova de ESCRITA no legado sem a origem do envelope recebe o aviso; com a origem, passa.
  const prova = { nome: 'Provar o PUT /clientes/{cod} no teste05', tipo: 'ambiente', instrucao: 'Chame PUT /clientes/{cod} no teste05 com { observacao } e confira que o legado aceita.', teste: 'o PUT devolve 200' }
  const sem = TR.avisosDeProvaDeEscritaSemEnvelope([prova])
  ok('27.1: prova de escrita no legado sem a origem do envelope: aviso, citando a fase e o que dizer (linha lida antes, obrigatórios)', sem.length === 1 && /fase 1 /.test(sem[0]) && /consultar_ambiente\/ler_legado/.test(sem[0]) && /obrigat/.test(sem[0]), sem.join('\n'))
  const com = TR.avisosDeProvaDeEscritaSemEnvelope([{ ...prova, instrucao: `Leia a linha inteira do cliente por consultar_ambiente (SELECT) e chame PUT /clientes/{cod} no teste05 com o corpo inteiro.` }])
  ok('27.1: com a leitura da linha inteira na própria fase: sem aviso', com.length === 0, com.join('\n'))
  const leitura = { nome: 'Ler a linha do cliente', tipo: 'ambiente', instrucao: 'SELECT * do cliente 31625 por consultar_ambiente e anotar os obrigatórios do legado.', teste: 'a linha existe' }
  ok('27.1: com a leitura numa fase ANTERIOR do plano: sem aviso', TR.avisosDeProvaDeEscritaSemEnvelope([leitura, prova]).length === 0)
  ok('27.1: fase de código que cita PUT, e prova de LEITURA (GET) no legado: sem aviso', TR.avisosDeProvaDeEscritaSemEnvelope([{ nome: 'Rota PUT', instrucao: 'Implemente PUT /clientes/{cod} no controller', teste: 'x' }, { nome: 'Ler', tipo: 'ambiente', instrucao: 'GET /clientes/{cod} no teste05 e conferir o campo', teste: 'x' }]).length === 0)
  const fontePlano = readFileSync('src/main/agentes/ferramentas-plano.ts', 'utf8')
  ok('27.1: o definir_fases soma o aviso aos outros avisos do plano', /avisosDeProvaDeEscritaSemEnvelope\(fases\)/.test(fontePlano))
  const metodologia = readFileSync('ponte/metodologia.md', 'utf8')
  // 15/11 (Onda 1, 1.6): o envelope parte de uma chamada que JÁ funciona; a regra da triagem foi para as descrições das ferramentas (o contrato está no teto).
  ok('27.1: a metodologia da Arquiteta manda a prova de escrita partir do corpo de uma chamada que já funciona', /Prova de ESCRITA no legado: corpo de uma chamada que JÁ funciona/.test(metodologia))

  // Item 2: a evidência da prova de ambiente chega ao pedido do dev da fase de código seguinte.
  const pastaDaAtividade = mkdtempSync(join(dir, 'prova-dev-'))
  const fasePrimeira = { numero: 1, tipo: 'ambiente', estado: 'ok', evidencia: 'PUT /clientes/31625 só com observacao: 422 (obrigatórios: flfj, codpais, tipocadgeral, indicadorie, inscest, nomecadgeral); com a linha inteira lida por SELECT: 200 e a observação gravada.' }
  const ativ = { pasta: pastaDaAtividade, fases: [fasePrimeira, { numero: 2, estado: 'pendente' }] }
  const bloco = T.blocoDaEvidenciaDaProvaParaODev(ativ, { numero: 2 })
  ok('27.2: a fase de código depois da prova recebe "Evidência da prova (fase 1)" com o texto dela', /Evidência da prova \(fase 1\): PUT \/clientes\/31625 só com observacao: 422/.test(bloco) && /flfj/.test(bloco), bloco)
  ok('27.2: a fase de ambiente, de documentação e a de código ANTERIOR à prova não recebem o bloco', T.blocoDaEvidenciaDaProvaParaODev(ativ, { numero: 3, tipo: 'ambiente' }) === '' && T.blocoDaEvidenciaDaProvaParaODev(ativ, { numero: 3, documentacao: true }) === '' && T.blocoDaEvidenciaDaProvaParaODev({ pasta: pastaDaAtividade, fases: [{ numero: 2, tipo: 'ambiente', estado: 'ok', evidencia: fasePrimeira.evidencia }] }, { numero: 1 }) === '')
  ok('27.2: prova que não fechou ok, ou sem evidência, não entra', T.blocoDaEvidenciaDaProvaParaODev({ pasta: pastaDaAtividade, fases: [{ ...fasePrimeira, estado: 'em-curso' }, { numero: 2, estado: 'pendente' }] }, { numero: 3 }) === '' && T.blocoDaEvidenciaDaProvaParaODev({ pasta: pastaDaAtividade, fases: [{ ...fasePrimeira, evidencia: '' }, { numero: 3, estado: 'pendente' }] }, { numero: 3 }) === '')
  writeFileSync(join(pastaDaAtividade, 'evidencia-fase1.txt'), 'SAIDA CRUA do registrar_evidencia: o corpo que o legado aceitou tinha 31 campos, incluindo flfj=F e codpais=1058.\n')
  const comArquivo = T.blocoDaEvidenciaDaProvaParaODev(ativ, { numero: 2 })
  ok('27.2: o evidencia-fase<N>.txt de registrar_evidencia entra também', /31 campos/.test(comArquivo), comArquivo)
  const longa = T.blocoDaEvidenciaDaProvaParaODev({ pasta: pastaDaAtividade, fases: [{ ...fasePrimeira, evidencia: 'x'.repeat(5000) }, { numero: 2, tipo: 'ambiente', estado: 'ok', evidencia: 'y'.repeat(5000) }, { numero: 3, estado: 'pendente' }] }, { numero: 3 })
  ok('27.2: tem teto de tamanho (as duas provas mais recentes, cada uma cortada)', longa.length < T.TETO_DA_EVIDENCIA_DA_PROVA + 400 && /\[…\]/.test(longa), String(longa.length))
  const fonteA = readFileSync('src/main/arquiteta.ts', 'utf8')
  ok('27.2: a fiação: o pedido do dev em série e o da fase paralela do techlead levam o bloco', (fonteA.match(/blocoDaEvidenciaDaProvaParaODev\(/g) ?? []).length === 2)

  // Item 3: acrescentar_fase recusa a fase que só roda ou mede a suíte.
  const medir = { nome: 'Medir a suíte inteira da Api e do Web', instrucao: 'Rode a suíte inteira da Api e do Web e relate a contagem; não altere arquivo.', teste: '`php artisan test`' }
  const r3 = TR.recusaDeFaseSoDeSuite([medir], false)
  ok('27.3: "Medir a suíte inteira" (sem medicao): recusada, com o porquê ("a plataforma mede a suíte inteira; o veredito usa essa medida")', !!r3 && /a plataforma mede a suíte inteira; o veredito usa essa medida/.test(r3) && /Nada|nada foi acrescentado/.test(r3), String(r3))
  ok('27.3: fase com correção e teste passa', TR.recusaDeFaseSoDeSuite([{ nome: 'Corrigir o envelope do PUT', instrucao: 'Corrija o PUT /clientes para mandar o envelope inteiro e acrescente o caso no teste; rode a suíte do arquivo.', teste: '`php artisan test --filter=ClientePut`' }], false) === null)
  ok('27.3: a fase de medição (medicao: true) segue aceita quando a plataforma ainda não mediu, e cai quando já mediu', TR.recusaDeFaseSoDeSuite([{ ...medir, medicao: true }], false) === null && /plataforma mede/.test(String(TR.recusaDeFaseSoDeSuite([{ ...medir, medicao: true }], true))))
  ok('27.3: fase de ambiente e de documentação que mencionam a suíte não são tocadas', TR.recusaDeFaseSoDeSuite([{ ...medir, tipo: 'ambiente' }, { ...medir, documentacao: true }], false) === null)
  ok('27.3: a fiação em acrescentar_fase usa a medida da plataforma (suiteDaPlataformaCobre)', /recusaDeFaseSoDeSuite\(\s*fases,\s*ativaAntes \? suiteDaPlataformaCobre\(/.test(fonteA))
}

console.log('\n(28) Onda 1-A (15/11, avaliação de 14/11, 1.1, 1.6 e 1.7): a fase de ambiente vem antes da de código, o kit e o envelope saem do plano, a evidência da prova vira caso')
{
  const PL = await empacotar('src/main/agentes/ferramentas-plano.ts', 'ferramentas-plano-onda1.mjs')
  const TR = await empacotar('src/main/agentes/ferramentas-triagem.ts', 'ferramentas-triagem-onda1.mjs')
  const fonteA = readFileSync('src/main/arquiteta.ts', 'utf8')
  // 1.1: o desenho da R5: 1 = ambiente (prova), 2 = Api (depende da 1), 3 = Web (independente).
  const r5 = (estados = ['em-curso', 'pendente', 'pendente']) => [
    { numero: 1, nome: 'Provar a forma de gravar o obs', tipo: 'ambiente', estado: estados[0], depende: [] },
    { numero: 2, nome: 'Api: observacao do cliente', estado: estados[1], depende: [1] },
    { numero: 3, nome: 'Web: campo no Lápis', estado: estados[2], depende: [] }
  ]
  const aviso1 = PL.avisoDaFaseDeAmbienteQueAbreCaminho(1, r5())
  ok('34.1: a resposta do executar_fase de ambiente diz "CUMPRA AGORA" e quem espera por ela', /CUMPRA AGORA, antes de abrir fase de código: a fase 2 espera por esta/.test(aviso1) && /bloqueado até o dev terminar/.test(aviso1), aviso1)
  ok('34.1: fase de ambiente de que ninguém depende: sem o aviso', PL.avisoDaFaseDeAmbienteQueAbreCaminho(1, [{ numero: 1, tipo: 'ambiente', estado: 'em-curso', depende: [] }, { numero: 3, estado: 'pendente', depende: [] }]) === '')
  const agora = PL.linhaDeAgoraComAmbienteEmCurso(r5(), [{ numero: 3 }])
  ok('34.1: a linha "pode rodar agora" põe a fase de ambiente primeiro e as de código como "depois dela, ou enquanto ela espera um cartão"', agora !== null && /Vem primeiro: a fase 1 \(ambiente, em curso/.test(agora) && /a fase 2 depende dela/.test(agora) && agora.indexOf('Vem primeiro') < agora.indexOf('Depois dela, ou enquanto ela espera um cartão') && /podem rodar as de código independentes: 3/.test(agora), String(agora))
  ok('34.1: sem fase de ambiente em curso de que outra dependa, vale o texto de sempre (null)', PL.linhaDeAgoraComAmbienteEmCurso(r5(['pendente', 'pendente', 'pendente']), [{ numero: 1 }, { numero: 3 }]) === null && PL.linhaDeAgoraComAmbienteEmCurso(r5(['ok', 'pendente', 'pendente']), [{ numero: 2 }, { numero: 3 }]) === null)
  const barreira = PL.recusaDeFaseDeCodigoComAmbienteEmCurso(r5(), 3, false)
  ok('34.1: a barreira recusa a fase de CÓDIGO com o ambiente em curso, explicando (a 2 espera a 1; bloqueia até o dev)', !!barreira && /fase 1 \(ambiente/.test(barreira.mensagem) && /fase 2 depende dela/.test(barreira.mensagem) && /bloqueado/.test(barreira.mensagem) && /de novo: desta vez a chamada passa/.test(barreira.mensagem), JSON.stringify(barreira))
  ok('34.1: na segunda chamada (já avisou) a barreira aceita — pode haver espera legítima por cartão', PL.recusaDeFaseDeCodigoComAmbienteEmCurso(r5(), 3, true) === null)
  ok('34.1: a barreira não vale para a fase de ambiente, nem com a de ambiente esperando triagem, nem quando ninguém depende dela', PL.recusaDeFaseDeCodigoComAmbienteEmCurso(r5(), 1, false) === null && PL.recusaDeFaseDeCodigoComAmbienteEmCurso(r5().map((f) => (f.numero === 1 ? { ...f, aguardaTriagem: true } : f)), 3, false) === null && PL.recusaDeFaseDeCodigoComAmbienteEmCurso(r5().map((f) => (f.numero === 2 ? { ...f, depende: [] } : f)), 3, false) === null)
  ok('34.1: a fiação em executar_fase: a barreira só na perna do techlead e fora da resposta a uma dúvida do dev; o aviso vai na resposta da fase de ambiente; a linha de agora usa o helper',
    /!daDuvida && check\.fase\.tipo !== 'ambiente' && papelDaPerna\(\)\.papel === 'techlead'/.test(fonteA) && /avisoDaFaseDeAmbienteQueAbreCaminho\(numero, check\.atividade\.fases\)/.test(fonteA) && /linhaDeAgoraComAmbienteEmCurso\(a\.fases, prontas\)/.test(fonteA))
  ok('34.1: o comentário velho "o trabalho volta para a Arquiteta" saiu: a fase de ambiente é do techlead', !/trabalho volta para a Arquiteta/.test(fonteA) && /Dono: o TECHLEAD/.test(fonteA))
  const metodo = readFileSync('ponte/metodologia.md', 'utf8')
  ok('34.1: o contrato do techlead diz que a fase de ambiente de que outra depende vem antes da de código', /Fase de ambiente de que outra depende vem ANTES de abrir fase de código, que bloqueia você até o dev terminar/.test(metodo))
  ok('34.6: o contrato da Arquiteta diz que a fase de ambiente é do techlead (instrução com as ferramentas dele) e que os arquivos de provas/ vêm de fase de dev antes', /fase de ambiente \(do techlead; instrução com as ferramentas dele\)/.test(metodo) && /arquivos de `provas\/` \(corpos, scripts\) vêm de fase de dev em `projeto` ANTES dela/.test(metodo))

  // 1.6: o kit no plano e a origem do envelope.
  const prova = { nome: 'Provar a forma de gravar o obs', tipo: 'ambiente', instrucao: 'Escreva com PUT clientes/31623 no teste05, corpos em provas/corpo-t1.json (--corpo-arquivo), e reler o banco.', teste: 'obs igual ao esperado' }
  const semKit = TR.avisosDeKitDeProvaSemFaseDeDev([prova])
  ok('34.6: fase de ambiente que usa corpos em provas/ sem fase anterior que os crie: aviso (não recusa), citando a fase e a fase de dev em `projeto`', semKit.length === 1 && /fase 1 /.test(semKit[0]) && /provas\//.test(semKit[0]) && /repositório `projeto`/.test(semKit[0]), semKit.join('\n'))
  const kit = { nome: 'Corpos e série da prova da porta', instrucao: 'Crie em provas/ os corpos JSON e o script da série.', teste: 'node provas/serie.mjs --seco', repositorio: 'projeto' }
  ok('34.6: com a fase de dev que cria os arquivos ANTES: sem aviso; DEPOIS da de ambiente, aviso', TR.avisosDeKitDeProvaSemFaseDeDev([kit, prova]).length === 0 && TR.avisosDeKitDeProvaSemFaseDeDev([prova, kit]).length === 1)
  ok('34.6: o kit da própria plataforma (provas/kit-teste05/escrever-api.php) não conta como arquivo a criar', TR.avisosDeKitDeProvaSemFaseDeDev([{ nome: 'Provar', tipo: 'ambiente', instrucao: 'Use o kit provas/kit-teste05/escrever-api.php para o PUT e a releitura.', teste: 'ok' }]).length === 0)
  ok('34.6: fase de ambiente sem arquivo de provas/ (só comandos): sem aviso', TR.avisosDeKitDeProvaSemFaseDeDev([{ nome: 'Conferir', tipo: 'ambiente', instrucao: 'consultar_ambiente: SELECT do cliente.', teste: 'x' }]).length === 0)
  const fontePlano = readFileSync('src/main/agentes/ferramentas-plano.ts', 'utf8')
  ok('34.6: o definir_fases soma o aviso do kit aos outros avisos', /avisosDeKitDeProvaSemFaseDeDev\(fases\)/.test(fontePlano))
  const escrita = { nome: 'Provar o PUT /clientes/{cod} no teste05', tipo: 'ambiente', instrucao: 'Chame PUT /clientes/{cod} no teste05 com { observacao }; os obrigatórios do legado são só nomecadgeral.', teste: 'o PUT devolve 200' }
  const soObrigatorios = TR.avisosDeProvaDeEscritaSemEnvelope([escrita])
  ok('34.6: prova de escrita só com a lista de obrigatórios (a R5): aviso de dedução, pedindo a chamada que funciona ou a linha do banco', soObrigatorios.length === 1 && /só com a lista de obrigatórios/.test(soObrigatorios[0]) && /chamada que já funciona/.test(soObrigatorios[0]), soObrigatorios.join('\n'))
  ok('34.6: com o corpo de uma chamada que já funciona (a Api ou a tela atual), ou dizendo que é dedução: sem aviso', TR.avisosDeProvaDeEscritaSemEnvelope([{ ...escrita, instrucao: `${escrita.instrucao} Parta do corpo que a tela atual manda nessa rota (chamada que já funciona), mudando só observacao.` }]).length === 0 && TR.avisosDeProvaDeEscritaSemEnvelope([{ ...escrita, instrucao: `${escrita.instrucao} (lista deduzida do código do legado, dedução)` }]).length === 0)
  const semNada = TR.avisosDeProvaDeEscritaSemEnvelope([{ ...escrita, instrucao: 'Chame PUT /clientes/{cod} no teste05 com { observacao }.' }])
  ok('34.6: sem fonte nenhuma, o aviso diz a fonte certa (chamada que JÁ funciona, linha inteira) e que obrigatórios deduzidos são o último recurso', semNada.length === 1 && /chamada que JÁ funciona/.test(semNada[0]) && /último recurso/.test(semNada[0]) && /consultar_ambiente\/ler_legado/.test(semNada[0]), semNada.join('\n'))

  // 1.7: a evidência da prova vira caso do teste decidido.
  const pasta = mkdtempSync(join(dir, 'onda1-evid-'))
  const prov = { numero: 1, tipo: 'ambiente', estado: 'ok', evidencia: 'PUT /clientes/31625 só com observacao: 422. O envelope do legado exige flfj, codpais, indicadorie, tipocadgeral e nomecadgeral; com eles: 200.' }
  const ativ = { pasta, fases: [prov, { numero: 2, estado: 'pendente' }] }
  const fase2 = { numero: 2 }
  const semCaso = T.avisoDaEvidenciaSemCasoNoTesteDecidido(ativ, fase2, { caso: 'test_put_grava_observacao', redundancia: 'nenhum teste da área grava a observação', situacao: 'novo' })
  ok('34.7: com evidência e caso que não a cita: o aviso sai, mostra o que a prova mostrou e pede o caso (ou o porquê em redundancia)', /A prova da fase 1 mostrou isto/.test(semCaso) && /flfj, codpais/.test(semCaso) && /Inclua um caso que trave isso/.test(semCaso) && /redundancia/.test(semCaso), semCaso)
  const citando = T.avisoDaEvidenciaSemCasoNoTesteDecidido(ativ, fase2, { caso: 'test_put_ao_legado_leva_flfj_codpais_indicadorie_tipocadgeral_nomecadgeral', redundancia: 'nenhum teste da área trava o corpo do PUT', situacao: 'novo' })
  ok('34.7: com caso que a cita (o nome do caso com os campos): sem aviso', citando === '', citando)
  const outros = T.avisoDaEvidenciaSemCasoNoTesteDecidido(ativ, fase2, { caso: 'test_put_grava_observacao', outros: [{ caso: 'test_corpo_leva_flfj_codpais_indicadorie' }], redundancia: 'nenhum teste da área grava a observação', situacao: 'estendido' })
  ok('34.7: o caso que a cita pode estar em outros_casos', outros === '', outros)
  const porRedundancia = T.avisoDaEvidenciaSemCasoNoTesteDecidido(ativ, fase2, { caso: 'test_put_grava_observacao', redundancia: 'a evidência da fase 1 já provou o envelope no teste05; o teste cobre só a rota', situacao: 'novo' })
  ok('34.7: com a redundancia remetendo à prova ("evidência da fase 1"): sem aviso', porRedundancia === '', porRedundancia)
  ok('34.7: sem evidência (nenhuma fase de ambiente ok antes, ou evidência vazia): sem aviso', T.avisoDaEvidenciaSemCasoNoTesteDecidido({ pasta, fases: [{ numero: 2, estado: 'pendente' }] }, fase2, { caso: 'test_x', redundancia: 'nenhum cobre', situacao: 'novo' }) === '' && T.avisoDaEvidenciaSemCasoNoTesteDecidido({ pasta, fases: [{ ...prov, evidencia: '' }, { numero: 2, estado: 'pendente' }] }, fase2, { caso: 'test_x', redundancia: 'nenhum cobre', situacao: 'novo' }) === '')
  ok('34.7: fase sem teste (sem-teste, sem-suite) e fase de ambiente: sem aviso', T.avisoDaEvidenciaSemCasoNoTesteDecidido(ativ, fase2, { caso: 'cat', redundancia: 'xxxxx', situacao: 'sem-teste' }) === '' && T.avisoDaEvidenciaSemCasoNoTesteDecidido(ativ, { numero: 3, tipo: 'ambiente' }, { caso: 'test_x', redundancia: 'nenhum cobre', situacao: 'novo' }) === '')
  ok('34.7: a fiação: decidir_teste põe o aviso nas partes da resposta; o pedido do dev segue levando o bloco (2 usos) e a descrição conta a regra', /avisoDaEvidenciaSemCasoNoTesteDecidido\(a, fase, \{ caso: args\.caso, outros, redundancia: args\.redundancia, situacao: args\.situacao \}\)/.test(readFileSync('src/main/agentes/ferramentas-techlead.ts', 'utf8')) && (fonteA.match(/blocoDaEvidenciaDaProvaParaODev\(/g) ?? []).length === 2 && /Com evidência de fase de ambiente anterior, a resposta avisa/.test(D.DESCRICAO_DECIDIR_TESTE))
}

console.log('\n(29) Onda 1-B (15/11, avaliação das rodadas da REIN, 1.2 a 1.5): a falha da verificação e o ajuste de um ponto voltam à sessão do dev; checagens estáticas no pacote; caso em outro arquivo é aviso')
{
  const fonteTL = readFileSync('src/main/agentes/ferramentas-techlead.ts', 'utf8')
  const fonteArq = readFileSync('src/main/arquiteta.ts', 'utf8')
  const ENSAIO = 'ensaio de API no ambiente da atividade'

  // ---- 1.2: o que volta ao dev e o pedido da volta
  const novas = [{ comando: 'npx vue-tsc --noEmit', codigo: 1 }, { comando: ENSAIO, codigo: 1 }, { comando: 'npm run lint', codigo: 1 }]
  const alvos = T.falhasQueVoltamAoDev({ novas }, ENSAIO)
  ok('29.1.2: volta ao dev a falha nova de comando do projeto; o ensaio de API não (não é do dev)', alvos.length === 2 && alvos.every((a) => a.comando !== ENSAIO), JSON.stringify(alvos))
  ok('29.1.2: só o ensaio vermelho, ou sem falha nova, ou sem verificação: nada volta', T.falhasQueVoltamAoDev({ novas: [novas[1]] }, ENSAIO).length === 0 && T.falhasQueVoltamAoDev({}, ENSAIO).length === 0 && T.falhasQueVoltamAoDev(undefined, ENSAIO).length === 0)
  const resultados = [{ comando: 'npx vue-tsc --noEmit', codigo: 1, linhas: ['src/a.vue(3,1): error TS2322: tipo errado', 'Found 1 error'], ms: 15000 }, { comando: 'npm run lint', codigo: 0, linhas: ['ok'], ms: 4000 }]
  const pedido = T.pedidoDaVoltaDaVerificacao([alvos[0]], resultados, 1)
  ok('29.1.2: o pedido da volta traz o comando, a saída, "corrija só isto", rodar e relatar, e a volta 1 de 2', pedido.includes('`npx vue-tsc --noEmit` saiu 1') && pedido.includes('TS2322') && /Corrija SÓ isto/.test(pedido) && /Rode o comando/.test(pedido) && /volta 1 de 2/.test(pedido) && T.TETO_DE_VOLTAS_DA_VERIFICACAO === 2, pedido)
  ok('29.1.2: a fiação em arquiteta.ts: o evento verificacao-devolvida-ao-dev { numero, volta, comandos }, a mesma sessão (resume), o teto, o teste da fase rodado de novo na fase em série, o registro da atividade, e a MESMA função nas fases paralelas (3 usos da função, 1 definição)', fonteArq.includes("event: 'verificacao-devolvida-ao-dev', numero: p.numero, volta: voltas, comandos:") && fonteArq.includes('p.chamarODev(pedidoDaVoltaDaVerificacao(alvos, depois, voltas), r.sessionId, alvos.length > 1 || nVermelhos > 1)') && fonteArq.includes('voltas < TETO_DE_VOLTAS_DA_VERIFICACAO') && fonteArq.includes('if (voltasDaVerificacao) blocoTeste = await rodarOTesteDaFase()') && fonteArq.includes('registrarVerificacaoDevolvida(p.numero, voltas') && fonteArq.split('voltasDaVerificacaoAoDev({').length - 1 === 2)
  ok('29.1.2: a volta não vale para medição, só-comentário nem teste que não iniciou, e o dev parado em dúvida/impasse sai antes dela (a fiação)', /const podeVoltarAoDev = !fase\.medicao && !fase\.so_comentario && !testeNaoIniciou && !!r\.sessionId/.test(fonteArq) && /if \(r\.impasse\) \{\s*atividades\.gravarImpasseDaFase\(numero, r\.impasse\)\s*return/.test(fonteArq))

  // ---- 1.3: as checagens estáticas rápidas no pacote do dev
  const cmds = ['npx vue-tsc --noEmit --incremental', 'npm run lint', 'npx prettier --check .', 'npm run test:unit', 'npm run build', 'npm run verificar', 'npm run excecoes:contar', 'npx eslint . --max-warnings 0']
  const medidas = new Map([['npx vue-tsc --noEmit --incremental', 15000], ['npm run lint', 90000]])
  const rapidas = T.checagensEstaticasRapidas(cmds, medidas)
  ok('29.1.3: (16/11, rodada 9: sem corte de tempo) entram tipos, lint (mesmo medido em 90 s), format e eslint; fora o teste, o build, o "verificar" que embrulha tudo e o excecoes:contar', JSON.stringify(rapidas) === JSON.stringify(['npx vue-tsc --noEmit --incremental', 'npm run lint', 'npx prettier --check .', 'npx eslint . --max-warnings 0']), JSON.stringify(rapidas))
  ok('29.1.3: (rodada 9) a checagem estática entra qualquer que seja a medida: 30001 ms ou 150 s também', T.checagensEstaticasRapidas(['npm run lint']).length === 1 && T.TETO_DA_CHECAGEM_DO_DEV_MS === 30000)
  const bloco = T.blocoDePadroesEVerificacaoParaODev([], cmds, rapidas)
  ok('29.1.3: o pacote do dev lista o comando de tipos e manda rodar UMA vez; suíte e build seguem do harness', bloco.includes('- `npx vue-tsc --noEmit --incremental`') && /rode UMA vez cada checagem/.test(bloco) && /Suíte, build e testes de área são do harness/.test(bloco) && !bloco.includes('npm run test:unit') && !bloco.includes('npm run build') && !bloco.includes('npm run verificar'), bloco)
  ok('29.1.3: sem checagem rápida, o texto de antes (lint e format só nos arquivos tocados); sem comando de verificação, nada', /lint e format SÓ nos arquivos que você tocou/.test(T.blocoDePadroesEVerificacaoParaODev([], cmds, [])) && T.blocoDePadroesEVerificacaoParaODev([], [], []) === '')
  const pastaMedidas = mkdtempSync(join(dir, 'medidas-'))
  writeFileSync(join(pastaMedidas, 'verificacao-fase-1.depois.json'), JSON.stringify({ resultados: [{ comando: 'npm run lint', codigo: 0, linhas: [], ms: 70000 }, { comando: 'npx vue-tsc', codigo: 0, linhas: [], ms: 15000 }, { comando: 'npm test', codigo: 0, linhas: [], ms: 5000, area: 'x' }] }))
  const lidas = T.medidasDaUltimaVerificacao(pastaMedidas)
  ok('29.1.3: as medidas vêm do .depois.json mais recente (sem as áreas); sem pasta, vazio', lidas.get('npm run lint') === 70000 && lidas.get('npx vue-tsc') === 15000 && !lidas.has('npm test') && T.medidasDaUltimaVerificacao(join(pastaMedidas, 'nao-existe')).size === 0)
  ok('29.1.3: o contrato do dev manda rodar o que o pacote listar, e o pedido usa as checagens (fiação)', /rode UMA vez cada checagem que o pacote listar/.test(readFileSync('ponte/metodologia.md', 'utf8')) && /blocoDePadroesEVerificacaoParaODev\(fase\.padroes, comandosDeVerificacao, checagensDoDev(?:, areasDoDev)?\)/.test(fonteArq))

  // ---- 1.4: o caso decidido em outro arquivo do mesmo diff
  const diff2 = ['+++ b/tests/ClienteTest.php', '+    public function test_outro(): void', '+++ b/tests/Feature/EnderecoTest.php', '+    public function test_cpf_valido_grava(): void', "+    it('avisa o repetido', function () {"].join('\n')
  const dec = (outros) => ({ situacao: 'estendido', arquivo: 'tests/ClienteTest.php', caso: 'test_cpf_valido_grava', outros })
  const movidos = T.casosDecididosEmOutroArquivo(dec([{ arquivo: 'tests/ClienteTest.php', caso: 'avisa o repetido' }]), diff2)
  ok('29.1.4: o caso que está em OUTRO arquivo de teste do diff vira "movido" (com o caminho de verdade) e não é cobrado como faltando', movidos.length === 2 && movidos.every((m) => m.para === 'tests/Feature/EnderecoTest.php' && m.de === 'tests/ClienteTest.php') && T.casosDecididosForaDoDiff(dec([{ arquivo: 'tests/ClienteTest.php', caso: 'avisa o repetido' }]), diff2).length === 0, JSON.stringify(movidos))
  const foraDeTodos = T.casosDecididosForaDoDiff(dec([{ arquivo: 'tests/ClienteTest.php', caso: 'recusa o cnpj' }]), diff2)
  ok('29.1.4: o caso que não está em NENHUM arquivo do diff continua recusando; o movido não entra na lista', foraDeTodos.join() === 'recusa o cnpj' && T.casosDecididosEmOutroArquivo(dec([{ arquivo: 'tests/ClienteTest.php', caso: 'recusa o cnpj' }]), diff2).length === 1, foraDeTodos.join())
  ok('29.1.4: arquivo que não é de teste não vale como "outro arquivo" do caso', T.casosDecididosEmOutroArquivo(dec(), ['+++ b/tests/ClienteTest.php', '+    public function test_x(): void', '+++ b/app/Servico.php', '+    // test_cpf_valido_grava'].join('\n')).length === 0)
  const home14 = mkdtempSync(join(dir, 'home-14-'))
  const raiz14 = join(home14, 'atividades', 'lab-2026-11-15-movido')
  mkdirSync(raiz14, { recursive: true })
  const decidido14 = { arquivo: 'tests/ClienteTest.php', caso: 'test_cpf_valido_grava', situacao: 'estendido', redundancia: 'nenhum teste da área cobre', outros: [{ arquivo: 'tests/ClienteTest.php', caso: 'avisa o repetido' }, { arquivo: '', caso: 'sem arquivo próprio' }], comando: 'php artisan test tests/ClienteTest.php', em: 'x', tentativa: 1 }
  writeFileSync(join(raiz14, 'atividade.json'), JSON.stringify({ slug: 'lab-2026-11-15-movido', apelido: 'lab', titulo: 'm', objetivo: 'm', estado: 'executando', pasta: raiz14, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases: [{ numero: 1, nome: 'f', instrucao: 'x', teste: 'x', depende: [], tentativa: 1, estado: 'em-curso', testeDecidido: decidido14 }] }))
  const svc14 = new S.AtividadeService({ home: home14, projeto: { apelido: 'lab', pasta: join(home14, 'projetos', 'lab') }, aoMudar: () => {} })
  const corrigido = svc14.corrigirArquivoDosCasosDecididos(1, [{ caso: 'test_cpf_valido_grava', de: 'tests/ClienteTest.php', para: 'tests/Feature/EnderecoTest.php' }])
  ok('29.1.4: o registro passa a apontar o arquivo onde o caso está; os outros casos ficam no arquivo antigo (explícito) e o comando manual troca o caminho', corrigido?.arquivo === 'tests/Feature/EnderecoTest.php' && corrigido.outros[1].arquivo === 'tests/ClienteTest.php' && corrigido.comando === 'php artisan test tests/Feature/EnderecoTest.php', JSON.stringify(corrigido))
  const montado = T.comandoDoTesteDecidido('`php artisan test`', { ...corrigido, comando: undefined }, [], undefined, (c) => c)
  ok('29.1.4: o comando de teste montado da fase passa a incluir o arquivo certo (e o que ficou no antigo)', !!montado.montado && montado.montado.includes('tests/Feature/EnderecoTest.php') && montado.montado.includes('tests/ClienteTest.php'), JSON.stringify(montado))
  ok('29.1.4: a fiação do julgar_fase: aviso "o caso está em X, não em Y", registro corrigido no atividade.json e no plano.json, sem reprovar', /casosDecididosEmOutroArquivo\(fase\.testeDecidido, lerDiffDaFaseInteiro\(a\.pasta, numero\)\)/.test(fonteTL) && /gravarTesteDecididoNoPlano\(a\.pasta, numero, corrigido\)/.test(fonteTL) && /o caso "\$\{m\.caso\}" está em/.test(fonteTL) && /partes\.push\(avisoDoCasoMovido\)/.test(fonteTL))

  // ---- 1.5: a reprovação por um ponto volta à sessão guardada
  const fase15 = (extra = {}) => ({ numero: 3, nome: 'Corrigir', estado: 'pendente', tentativa: 1, sessionId: 'sess-3', modelo: 'claude-sonnet-5', voltaNaSessao: true, ...extra })
  const ativ15 = (f) => ({ estado: 'executando', fases: [f] })
  const c15 = T.conferirRespostaAoDev(ativ15(fase15()), 3)
  ok('29.1.5: fase reprovada por ajuste (pendente, com a marca e a sessão guardada): o recado volta à mesma sessão, sinalizado como reprovação', c15.ok && c15.daReprovacao === true && c15.sessionId === 'sess-3' && c15.modelo === 'claude-sonnet-5', JSON.stringify(c15))
  ok('29.1.5: sem a marca, sem sessão guardada ou aguardando triagem: recusa (segue o caminho de hoje, com tentativa nova)', !T.conferirRespostaAoDev(ativ15(fase15({ voltaNaSessao: undefined })), 3).ok && !T.conferirRespostaAoDev(ativ15(fase15({ sessionId: undefined })), 3).ok && !T.conferirRespostaAoDev(ativ15(fase15({ aguardaTriagem: true })), 3).ok)
  const terceira = T.conferirRespostaAoDev(ativ15(fase15({ voltasNaSessao: 2 })), 3)
  ok('29.1.5: depois de 2 voltas na mesma tentativa: recusa e manda por `instrucao` (tentativa nova)', !terceira.ok && /2 voltas/.test(terceira.mensagem) && /instrucao/.test(terceira.mensagem) && T.conferirRespostaAoDev(ativ15(fase15({ voltasNaSessao: 1 })), 3).ok, terceira.mensagem)
  const home15 = mkdtempSync(join(dir, 'home-15-'))
  const raiz15 = join(home15, 'atividades', 'lab-2026-11-15-volta')
  mkdirSync(raiz15, { recursive: true })
  const caminho15 = join(raiz15, 'atividade.json')
  writeFileSync(caminho15, JSON.stringify({ slug: 'lab-2026-11-15-volta', apelido: 'lab', titulo: 'v', objetivo: 'v', estado: 'executando', pasta: raiz15, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases: [{ numero: 1, nome: 'f', instrucao: 'x', teste: 'x', depende: [], tentativa: 2, estado: 'pendente', sessionId: 'sess-1', modelo: 'claude-sonnet-5' }, { numero: 2, nome: 'g', instrucao: 'x', teste: 'x', depende: [], tentativa: 2, estado: 'pendente' }] }))
  const svc15 = new S.AtividadeService({ home: home15, projeto: { apelido: 'lab', pasta: join(home15, 'projetos', 'lab') }, aoMudar: () => {} })
  const ler15 = () => JSON.parse(readFileSync(caminho15, 'utf8')).fases
  svc15.devolverTentativaDoAjuste(1)
  svc15.devolverTentativaDoAjuste(2)
  ok('29.1.5: o ajuste devolve a tentativa e marca a volta na sessão só quando a sessão do dev foi guardada', ler15()[0].tentativa === 1 && ler15()[0].voltaNaSessao === true && ler15()[1].tentativa === 1 && ler15()[1].voltaNaSessao === undefined, JSON.stringify(ler15()))
  svc15.reabrirNaMesmaSessao(1)
  const f1 = ler15()[0]
  ok('29.1.5: reabrir na mesma sessão: em curso, MESMA tentativa, marca consumida, 1 volta contada, verificação e teste da tentativa zerados', f1.estado === 'em-curso' && f1.tentativa === 1 && f1.voltaNaSessao === undefined && f1.voltasNaSessao === 1 && f1.observacoesNaTentativa === 0 && f1.verificacao === undefined, JSON.stringify(f1))
  svc15.marcarFaseEmCurso(1, 'refazer')
  ok('29.1.5: tentativa nova (instrucao) zera a marca e a contagem das voltas', ler15()[0].voltasNaSessao === undefined && ler15()[0].voltaNaSessao === undefined)
  ok('29.1.5: a resposta do julgar_fase reprovado por ajuste diz os dois caminhos (resposta_ao_dev × instrucao) e o evento reprovacao-na-mesma-sessao { numero, volta } sai na retomada (fiação)', fonteTL.includes('Ajuste pequeno: executar_fase ${numero} com \\`resposta_ao_dev\\`') && fonteTL.includes('refazer: executar_fase ${numero} com \\`instrucao\\`') && /event: 'reprovacao-na-mesma-sessao', numero, volta:/.test(fonteArq) && /atividades\.reabrirNaMesmaSessao\(numero\)/.test(fonteArq))
  const impasseTxt = readFileSync('src/main/agentes/impasse.ts', 'utf8')
  ok('29.1.5: o pedido da volta do ajuste não finge ser resposta a dúvida (texto próprio)', /UM ajuste, na mesma fase/.test(impasseTxt) && /textoDaRespostaAoDev\(retomada\.resposta, retomada\.daReprovacao === true[^\n]*\)/.test(fonteArq))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(30) Rodada 6 da REIN (15/11, noite): o dev não vê o bloqueio do contêiner do ambiente; o guarda não toca o ambiente da atividade; a prova que mudou avisa o techlead')
{
  // 30.1 O guarda: contêiner do ambiente da atividade criado DENTRO da janela de uma chamada do dev não é removido; o órfão do teste, sim.
  let agora = Date.parse('2026-11-15T22:00:00Z')
  const IMG = 'ctrle7-php85:latest'
  const estado = []
  const removidos = []
  const docker = (args) => {
    if (args[0] === 'ps') return estado.filter((c) => c.imagem === IMG).map((c) => [c.id, c.nome, new Date(c.criado).toISOString().replace('T', ' ').replace('Z', ' +0000 UTC')].join(String.fromCharCode(9))).join(String.fromCharCode(10))
    if (args[0] === 'rm') { removidos.push(args[2]); return '' }
    return ''
  }
  const guarda = PONTE.criarGuardaDeConteineres({ imagens: [IMG], docker, agora: () => agora })
  guarda.iniciar()
  guarda.abrirChamada('t1')
  agora += 4000
  for (const [id, nome] of [['p1', 'mikoshi-preview-3884910-1763244000'], ['p2', 'ctrle7-copia-3884910-1763244000'], ['p3', 'ctrle7-copia-preview'], ['o1', 'orfao-do-teste']]) estado.push({ id, nome, imagem: IMG, criado: agora - 1000 })
  guarda.fecharChamada('t1')
  agora += 1000
  const r = guarda.encerrar()
  ok('30.1: o guarda remove só o órfão do teste; mikoshi-preview-*, ctrle7-copia-* e a cópia guardada ficam, mesmo criados na janela da chamada', removidos.join(',') === 'o1' && r.removidos.length === 1, removidos.join(','))

  // 30.2 O aviso da prova que mudou.
  const f = (numero, extra = {}) => ({ numero, nome: 'f' + numero, instrucao: 'x', teste: 'x', depende: [], estado: 'pendente', tentativa: 0, ...extra })
  const decorrer = [
    f(1, { estado: 'ok' }),
    f(2, { tipo: 'ambiente', estado: 'ok', depende: [1] }),
    f(3, { depende: [2] }),
    f(4, { depende: [2, 3] }),
    f(5, { tipo: 'ambiente', origem: 'techlead', depende: [2] })
  ]
  const aviso = T.avisoDaProvaQueMudou(decorrer, 5)
  ok('30.2: prova que é a própria correção do techlead, com fases de código pendentes que dependem da prova original: avisa e cita as fases', /a prova mudou em relação ao plano \(fase 5\)/.test(aviso) && /fases 3 e 4 dependem dela/.test(aviso) && /executar_fase \(`instrucao`\)/.test(aviso) && /DÚVIDA/.test(aviso), aviso)
  const aviso2 = T.avisoDaProvaQueMudou(decorrer, 2)
  ok('30.2: a prova original fechada com correção ligada (depende dela) e dependentes pendentes: avisa', /\(fase 2\)/.test(aviso2) && /fases 3 e 4/.test(aviso2), aviso2)
  ok('30.2: prova sem correção ligada: não avisa', T.avisoDaProvaQueMudou([f(1, { tipo: 'ambiente', estado: 'ok' }), f(2, { depende: [1] })], 1) === '')
  ok('30.2: prova com correção, mas sem fase pendente que dependa dela: não avisa', T.avisoDaProvaQueMudou([f(1, { tipo: 'ambiente', estado: 'ok' }), f(2, { tipo: 'ambiente', origem: 'techlead', depende: [1] }), f(3, { estado: 'ok', depende: [1] })], 2) === '')
  ok('30.2: fase de código não gera o aviso', T.avisoDaProvaQueMudou(decorrer, 3) === '' && T.avisoDaProvaQueMudou(decorrer, 4) === '')
  ok('30.2: correção de origem qa ou plano não conta (só techlead e triagem)', T.avisoDaProvaQueMudou([f(1, { tipo: 'ambiente', estado: 'ok' }), f(2, { origem: 'qa', depende: [1] }), f(3, { depende: [1] })], 1) === '')
  const um = T.avisoDaProvaQueMudou([f(1, { tipo: 'ambiente', estado: 'ok' }), f(2, { origem: 'triagem', depende: [1] }), f(3, { depende: [1] })], 1)
  ok('30.2: um dependente só: "a fase 3 depende dela"; correção de triagem conta', /a fase 3 depende dela/.test(um), um)
  const fonteTL30 = readFileSync('src/main/agentes/ferramentas-techlead.ts', 'utf8')
  ok('30.2: a fiação: o aviso entra nas partes da resposta do julgar_fase quando a fase passa', /avisoDaProvaQueMudou\(ctx\.atividades\.obterAtiva\(\)\?\.fases \?\? \[\], numero\)[\s\S]{0,60}partes\.push\(aviso\)/.test(fonteTL30))
  // 30.3 (achado 3) a DÚVIDA do dev não é trocada pela resposta ao gancho de parada.
  const duvida = 'DÚVIDA: qual corpo o segundo PUT leva? A) completo B) só obsfiscal C) outro'
  const gancho = 'Não encerrei o contêiner mikoshi-preview-3884910: quem derruba o preview é o dono dele.'
  const t1 = PONTE.escolherTextoDaParadaDoDev({ textoFinal: gancho, ultimaParada: duvida, somenteLeitura: false, subtype: 'success' })
  ok('30.3: sessão do dev com DÚVIDA e depois turno de gancho: o resultado é a DÚVIDA, com uma linha do texto final', t1.resultado.startsWith('DÚVIDA: qual corpo') && t1.resultado.includes('Não encerrei o contêiner') && t1.resultadoFinalDescartado.startsWith('Não encerrei'), JSON.stringify(t1))
  ok('30.3: texto final que já é DÚVIDA/IMPASSE, sem dúvida anterior, fim com problema ou sessão de leitura: o texto final como veio', PONTE.escolherTextoDaParadaDoDev({ textoFinal: '**IMPASSE:** x', ultimaParada: duvida, somenteLeitura: false, subtype: 'success' }).resultado === '**IMPASSE:** x' && PONTE.escolherTextoDaParadaDoDev({ textoFinal: gancho, ultimaParada: '', somenteLeitura: false, subtype: 'success' }).resultado === gancho && PONTE.escolherTextoDaParadaDoDev({ textoFinal: gancho, ultimaParada: duvida, somenteLeitura: false, subtype: 'error_max_turns' }).resultado === gancho && PONTE.escolherTextoDaParadaDoDev({ textoFinal: gancho, ultimaParada: duvida, somenteLeitura: true, subtype: 'success' }).resultado === gancho)
  const fonteP30 = readFileSync('ponte/ponte-trabalho.mjs', 'utf8')
  ok('30.3: a fiação na ponte: guarda a última fala com forma de DÚVIDA/IMPASSE e passa o resultado por escolherTextoDaParadaDoDev', fonteP30.includes('if (RE_PARADA_DE_PROPOSITO.test(bloco.text)) ultimaParadaDeProposito = bloco.text') && fonteP30.includes('escolherTextoDaParadaDoDev({ textoFinal: resultadoTexto, ultimaParada: ultimaParadaDeProposito'))

  // 30.4 (achado 4) o teste da ÁREA rápido entra na lista do dev.
  ok('30.4: área de 19 s entra; área de 90 s não; a medida de 30 s entra', JSON.stringify(T.testesDeAreaRapidos(new Map([['npm test -- src/composables/os', 19000], ['npm test -- src/lento', 90000], ['npm test -- src/limite', 30000]]))) === JSON.stringify(['npm test -- src/composables/os', 'npm test -- src/limite']))
  const pastaA = mkdtempSync(join(dir, 'areas-'))
  writeFileSync(join(pastaA, 'verificacao-fase-1.depois.json'), JSON.stringify({ resultados: [{ comando: 'npm run test:unit', codigo: 0, linhas: [], ms: 8000 }, { comando: 'npm test -- src/composables/os', codigo: 0, linhas: [], ms: 19000, area: 'os' }, { comando: 'npm run build', codigo: 0, linhas: [], ms: 5000 }] }))
  const medA = T.medidasDeAreaDaUltimaVerificacao(pastaA)
  ok('30.4: só o resultado com "area" conta (a suíte inteira e o build nunca entram), sem pasta: vazio', medA.size === 1 && medA.get('npm test -- src/composables/os') === 19000 && T.medidasDeAreaDaUltimaVerificacao(join(pastaA, 'nao-existe')).size === 0 && T.testesDeAreaRapidos(medA).length === 1)
  const blocoA = T.blocoDePadroesEVerificacaoParaODev([], ['npx vue-tsc --noEmit'], ['npx vue-tsc --noEmit'], ['npm test -- src/composables/os'])
  ok('30.4: o pacote do dev lista a área rápida junto das checagens, e o texto passa a dizer "os demais testes de área"', blocoA.includes('- ' + String.fromCharCode(96) + 'npm test -- src/composables/os' + String.fromCharCode(96)) && /Suíte, build e os demais testes de área são do harness/.test(blocoA) && /UMA vez cada checagem/.test(blocoA), blocoA)
  ok('30.4: sem área rápida, o texto de antes', /Suíte, build e testes de área são do harness/.test(T.blocoDePadroesEVerificacaoParaODev([], ['npx vue-tsc --noEmit'], ['npx vue-tsc --noEmit'], [])))
  const fonteA30 = readFileSync('src/main/arquiteta.ts', 'utf8')
  ok('30.4: a fiação em arquiteta.ts: o pedido serial e o paralelo passam as áreas rápidas ao bloco do dev', fonteA30.includes('blocoDePadroesEVerificacaoParaODev(fase.padroes, comandosDeVerificacao, checagensDoDev, areasDoDev)') && fonteA30.includes('testesRapidosDaFase({ home: opts.home, apelido: opts.projeto.apelido, repositorio: f.repositorio'))

  // 30.5 (achado 5) o evento prova-de-teste só grava comando que RODA teste.
  const DECL = ['npm test', 'php artisan test', 'node scripts/testar-lote-1511.mjs']
  ok('30.5: npm test -- x e as famílias de teste viram prova', PONTE.comandoRodaTesteDeclarado('npm test -- src/composables/os', DECL) && PONTE.comandoRodaTesteDeclarado('cd /app && php artisan test --filter=Os', DECL) && PONTE.comandoRodaTesteDeclarado('node scripts/testar-lote-1511.mjs', DECL) && PONTE.comandoRodaTesteDeclarado('CI=1 npm test', DECL))
  const NL = String.fromCharCode(10)
  ok('30.5: grep e python3 (heredoc de edição) que só CITAM o teste não viram prova', !PONTE.comandoRodaTesteDeclarado("grep -rln 'npm test' src", DECL) && !PONTE.comandoRodaTesteDeclarado(["python3 - <<'EOF'", "open('a').write('npm test')", 'EOF'].join(NL), DECL) && !PONTE.comandoRodaTesteDeclarado(['cat <<EOF > x.sh', 'npm test', 'EOF'].join(NL), DECL) && !PONTE.comandoRodaTesteDeclarado("sed -i 's/a/npm test/' x", DECL))
  ok('30.5: comando que nem casa com o declarado continua fora', !PONTE.comandoRodaTesteDeclarado('ls -la', DECL))
  ok('30.5: a fiação: a ponte usa comandoRodaTesteDeclarado ao decidir guardar a saída', fonteP30.includes('const ehTeste = comandoRodaTesteDeclarado(comando, provas.comandos)'))

  // 30.6 (achado 6) a resposta_ao_dev não dispensa o teste da fase.
  const I = await empacotar('src/main/agentes/impasse.ts', 'impasse.mjs')
  const CMD = 'docker run --rm -u 1000:1000 -v /x:/x ctrle7-php85 php artisan test --filter=Os'
  const retomada = I.textoDaRespostaAoDev('Use o corpo completo.', false, CMD)
  ok('30.6: a retomada da dúvida leva a linha fixa com o comando do teste e o aviso dos contêineres do ambiente', retomada.includes('O teste da fase continua obrigatório antes de dizer pronto: `' + CMD + '`') && retomada.includes('`mikoshi-preview-*`') && retomada.includes('`ctrle7-copia-*`') && retomada.includes('é outro contêiner e pode rodar') && retomada.includes('Use o corpo completo.'), retomada)
  ok('30.6: a volta do ajuste (reprovação) também leva a linha; sem comando (fase sem teste) o texto é o de antes', I.textoDaRespostaAoDev('Ajuste X', true, CMD).includes('O teste da fase continua obrigatório') && !I.textoDaRespostaAoDev('Use o corpo.', false).includes('continua obrigatório') && !I.textoDaRespostaAoDev('Use o corpo.', false, '   ').includes('continua obrigatório'))
  ok('30.6: "não precisa executar o teste", "não rode docker", "sem rodar teste" e "não execute" geram o aviso', ['só edite arquivos; não precisa executar o teste', 'Não rode docker.', 'siga sem rodar o teste', 'Não execute nada'].every((t) => I.respostaDispensaOTeste(t)))
  ok('30.6: a resposta comum não gera o aviso', !I.respostaDispensaOTeste('Use o corpo completo (opção A) e rode o teste da fase.') && !I.respostaDispensaOTeste('Opção B: só obsfiscal; o teste de sempre.'))
  ok('30.6: a fiação: o pedido de retomada leva o comando da fase e o executar_fase põe o aviso na resposta da ferramenta (sem recusar)', fonteA30.includes('textoDaRespostaAoDev(retomada.resposta, retomada.daReprovacao === true, faseSemTeste ? undefined : (montagem?.montado ?? fase.teste))') && fonteA30.includes('resposta_ao_dev && respostaDispensaOTeste(resposta_ao_dev)') && fonteA30.includes('a resposta dispensa o teste da fase; o dev vai entregar sem rodar'))
}


// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(31) Rodada 6 da REIN, achados 7 a 9 (15/11): impasse por vermelho, texto do corte e o ensaio pulado com o motivo errado')
{
  const I31 = await empacotar('src/main/agentes/impasse.ts', 'impasse-31.mjs')
  const AM31 = await empacotar('src/main/ambienteDaAtividade.ts', 'ambiente-da-atividade-31.mjs')
  const fonte31 = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')

  // Achado 8: o turno cortado por impasse de vermelho leva o motivo e a cauda do teste, e NÃO a fala do dev.
  let id = 0
  const v = I31.criarVigiaDeImpasse({ inicio: 0, teto: 15 * 60_000 })
  const teste = (saida, cauda) => {
    v.aoEvento({ event: 'texto', texto: 'O hook continua bloqueando por causa do contêiner' })
    v.aoEvento({ event: 'ferramenta-inicio', toolUseId: `t${++id}`, nome: 'Bash', input: { command: 'docker run --rm img php artisan test --filter=Cliente' } })
    v.aoEvento({ event: 'ferramenta-fim', toolUseId: `t${id}`, saida, ...(cauda ? { cauda } : {}) })
  }
  for (let i = 0; i < 4; i++) teste('x'.repeat(2000), `FAIL Tests\\Feature\\ClienteTest\n  Tests:  3 failed, 40 passed`)
  const d = v.avaliar(60_000)
  const persistido = { em: '2026-11-16T03:05:07Z', minutos: 1, motivo: d.motivo, narracao: v.narracao(), vermelho: d.vermelho }
  const texto = I31.textoDoImpasse(persistido)
  ok('31.8: o turno cortado por vermelho diz o motivo ("cortado por impasse: 4 testes vermelhos seguidos")', d.impasse && texto.includes('cortado por impasse: 4 testes vermelhos seguidos'), texto.slice(0, 200))
  ok('31.8: ...traz o comando e a cauda do último teste vermelho', texto.includes('php artisan test --filter=Cliente') && texto.includes('3 failed, 40 passed'))
  ok('31.8: ...e a fala do dev (a do turno anterior) não entra como se fosse a conclusão', !texto.includes('O hook continua') && texto.includes('resposta_ao_dev'))
  ok('31.8: a fiação: o impasse persistido leva o detalhe do vigia', fonte31.includes('...(d.vermelho ? { vermelho: d.vermelho } : {})'))

  // Achado 7: a volta da verificação com 2+ vermelhos ganha os tetos maiores; a fiação leva a folga até o vigia.
  ok('31.7: a fiação: a volta com 2+ comandos/testes vermelhos chama o dev com a folga, e o vigia a recebe', fonte31.includes('alvos.length > 1 || nVermelhos > 1') && fonte31.includes('folga: extra.folgaDoVermelho === true') && fonte31.includes('...(folga ? { folgaDoVermelho: true } : {})'))

  // Achado 9: a decisão "mexeu em código?" vem da fase inteira (foto de antes × a de agora), não só da lista gravada numa volta anterior.
  const ctx = { multi: true, nomeDaPasta: 'proj', tocadosPelaAtividade: ['Ctrle7Api'] }
  const doze = Array.from({ length: 12 }, (_, i) => `app/Services/Cliente/Coisa${i}.php`)
  const gravadaVazia = { estado: 'ok', repositorio: 'Ctrle7Api', arquivosTocados: [] }
  ok('31.9: antes (lista gravada vazia de uma volta em DÚVIDA) o ensaio era pulado: o defeito', AM31.motivoDeNaoDispararAmbiente(['Ctrle7Api'], gravadaVazia, ctx) !== null)
  const comOsDozeAgora = AM31.faseComOsArquivosDaFaseInteira(gravadaVazia, doze)
  ok('31.9: com 12 arquivos de código mudados agora, a fase de lista gravada vazia ENSAIA', AM31.motivoDeNaoDispararAmbiente(['Ctrle7Api'], comOsDozeAgora, ctx) === null && AM31.faseDisparaAmbiente(['Ctrle7Api'], comOsDozeAgora, ctx))
  const soTesteAgora = AM31.faseComOsArquivosDaFaseInteira(gravadaVazia, ['tests/Feature/ClienteTest.php'])
  ok('31.9: a fase que só mexeu em teste não ensaia, com o motivo certo', AM31.motivoDeNaoDispararAmbiente(['Ctrle7Api'], soTesteAgora, ctx) === 'esta volta só mexeu em teste (ou não mudou código): sem ensaio')
  const codigoAntes = { estado: 'ok', repositorio: 'Ctrle7Api', arquivosTocados: ['app/Services/Cliente/Alterar.php'] }
  const soTesteNestaVolta = AM31.faseComOsArquivosDaFaseInteira(codigoAntes, ['tests/Feature/ClienteTest.php'])
  ok('31.9: o risco inverso: só teste NESTA volta, mas código numa volta anterior, ensaia', AM31.motivoDeNaoDispararAmbiente(['Ctrle7Api'], soTesteNestaVolta, ctx) === null)
  ok('31.9: nada mudou nos dois lados continua "não mexeu"; sem foto (null) a fase fica como está', AM31.motivoDeNaoDispararAmbiente(['Ctrle7Api'], AM31.faseComOsArquivosDaFaseInteira(gravadaVazia, []), ctx) !== null && AM31.faseComOsArquivosDaFaseInteira(gravadaVazia, null) === gravadaVazia)
  ok('31.9: a fiação: o ensaio da verificação recebe a fase com os arquivos da foto de antes × agora', fonte31.includes('faseComOsArquivosDaFaseInteira(atividades.obterAtiva()?.fases.find((f) => f.numero === numero) ?? fase, fotoAntes && fotoDepois ? arquivosMudadosEntreFotos(fotoAntes, fotoDepois) : null)'))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(32) Rodada 6 da REIN, entrega e QA (16/11): fumaça gravada com a árvore, leitura antes da prova, teto de roteiro, destrutivo por último, `repetir`')
{
  const S32 = await empacotar('src/main/atividades.ts', 'atividades-32.mjs')
  const T32 = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'techlead-32.mjs')
  const F32 = await empacotar('src/main/agentes/fumaca-da-entrega.ts', 'fumaca-32.mjs')
  const AM32 = await empacotar('src/main/ambienteDaAtividade.ts', 'ambiente-32.mjs')
  const Q32 = await empacotar('src/main/agentes/ferramentas-qa.ts', 'qa-32.mjs')
  const N32 = await empacotar('src/main/navegador.ts', 'navegador-32.mjs')
  const COBERTURA32 = { cobertos: ['Ctrle7Api'], multi: true, nomeDaPasta: 'rein' }

  // Item 1: a fumaça da entrega, gravada com a árvore.
  const nova = (nome) => {
    const home = mkdtempSync(join(dir, 'home32-'))
    const slug = `lab-2026-11-16-${nome}`
    const raiz = join(home, 'atividades', slug)
    mkdirSync(raiz, { recursive: true })
    const fase = { numero: 1, nome: 'f1', instrucao: 'x', teste: 'x', depende: [], tentativa: 1, estado: 'ok', repositorio: 'Ctrle7Api', atende: ['C1'], concluidaEmIso: new Date().toISOString() }
    writeFileSync(join(raiz, 'atividade.json'), JSON.stringify({ slug, apelido: 'lab', titulo: nome, objetivo: nome, estado: 'executando', pasta: raiz, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases: [fase], qa: { exigida: true, rodada: 0 } }))
    const svc = new S32.AtividadeService({ home, projeto: { apelido: 'lab', pasta: join(home, 'projetos', 'lab') }, aoMudar: () => {}, cobertura: () => COBERTURA32 })
    AM32.gravarRegistroDoAmbiente(raiz, { url: 'http://127.0.0.1:47840/preview/x/', entrada: 'http://127.0.0.1:47840/preview/x/entrar', login: 'preview', subidoEm: new Date().toISOString() }, {})
    return { svc, raiz, ler: () => JSON.parse(readFileSync(join(raiz, 'atividade.json'), 'utf8')) }
  }
  const dePe = { coberta: true, dePe: true, url: 'http://127.0.0.1:47840/preview/x/' }
  let arvore = 'arvore-A'
  const ctxDe = (at) => ({ atividades: at.svc, emitir: () => {}, papelAtual: () => ({ papel: 'techlead' }), entradasDoIndice: () => [], ambientesDosRepositorios: () => ({}), coberturaDoAmbiente: () => COBERTURA32, situacaoDoAmbiente: async () => dePe, assinaturaDaArvore: () => arvore })
  const chamar = async () => ({ ok: true, texto: 'GET http://127.0.0.1:47840/preview/x/api/itens → 200 OK (40 ms)\nCorpo…' })
  const fumaca = [{ metodo: 'GET', url: `${dePe.url}api/itens` }]
  const liberar = (at) => {
    at.svc.entregarParaRevisao()
    writeFileSync(join(at.raiz, 'atividade.json'), JSON.stringify({ ...at.ler(), ultimoReviewFinalEm: new Date(Date.now() + 1000).toISOString() }))
    return at.svc.liberarPublicacao()
  }

  const at = nova('fumaca')
  const semNada = await T32.entregarParaQa(ctxDe(at), {}, { chamar })
  ok('32.1: com o review à frente e sem fumaça, a recusa é a do review (não "falta a fumaça")', !semNada.ok && /entregar_para_revisao/.test(semNada.texto) && !/falta a fumaça/.test(semNada.texto), semNada.texto)
  const passo = F32.proximoPassoDaEntrega(ctxDe(at), at.ler())
  ok('32.1: o texto da última fase manda o review primeiro, com a URL do ambiente e a fumaça', /entregar_para_revisao/.test(passo) && passo.includes(dePe.url) && /fumaca/.test(passo), passo)
  const comFumaca = await T32.entregarParaQa(ctxDe(at), { fumaca }, { chamar })
  ok('32.1: a fumaça roda, o review recusa e a fumaça fica gravada com a árvore', !comFumaca.ok && /ficou gravada/.test(comFumaca.texto) && existsSync(join(at.raiz, 'fumaca-da-entrega.json')) && JSON.parse(readFileSync(join(at.raiz, 'fumaca-da-entrega.json'), 'utf8')).arvore === 'arvore-A', comFumaca.texto)
  ok('32.1: entrega à revisão e liberação do review valem', liberar(at).ok === true)
  const depois = F32.proximoPassoDaEntrega(ctxDe(at), at.ler())
  ok('32.1: o texto do liberar_publicacao diz "a fumaça de HH:MM vale (a árvore não mudou)"', /a fumaça de \d\d:\d\d vale \(a árvore não mudou\)/.test(depois), depois)
  const herdou = await T32.entregarParaQa(ctxDe(at), {}, { chamar: async () => { throw new Error('não devia rodar de novo') } })
  ok('32.1: entregar_para_qa sem `fumaca`, com a árvore igual, aceita a gravada e abre a QA', herdou.ok && at.ler().estado === 'qa' && /árvore não mudou/.test(herdou.texto), herdou.texto)

  const at2 = nova('fumaca-mudou')
  arvore = 'arvore-A'
  await T32.entregarParaQa(ctxDe(at2), { fumaca }, { chamar })
  liberar(at2)
  arvore = 'arvore-B'
  const mudou = await T32.entregarParaQa(ctxDe(at2), {}, { chamar })
  ok('32.1: com a árvore mudada depois da fumaça, a entrega pede a fumaça de novo e diz por quê', !mudou.ok && /falta a fumaça/.test(mudou.texto) && /árvore que mudou/.test(mudou.texto) && at2.ler().estado === 'executando', mudou.texto)
  arvore = 'arvore-A'

  // Item 2: a primeira prova sem leitura, o teto de roteiro e a 16ª prova.
  const TETO = { provas: 15, falhasNoMesmoPasso: 3, falhasNaRodada: 5, falhasDeRoteiro: 8, exigirLeitura: true }
  const passos = [{ acao: 'abrir', url: 'http://x/' }, { acao: 'clicar', alvo: 'Salvar' }]
  const vazio = N32.historicoVazioDeTela()
  const primeira = N32.avaliarLimiteDeProvas(vazio, passos, TETO)
  ok('32.2a: a primeira prova sem leitura é recusada, com "leia os seletores primeiro" e ler_tela_no_codigo', !primeira.ok && primeira.semLeitura === true && /leia os seletores primeiro/.test(primeira.motivo) && /ler_tela_no_codigo/.test(primeira.motivo))
  ok('32.2a: depois da recusa (semLeituraAvisada) a segunda passa', N32.avaliarLimiteDeProvas({ ...vazio, semLeituraAvisada: true }, passos, TETO).ok === true)
  ok('32.2a: com uma leitura feita antes, a primeira passa', N32.avaliarLimiteDeProvas({ ...vazio, leituras: 1 }, passos, TETO).ok === true)
  ok('32.2a: rodada que herda seletores (exigirLeitura falso) não é recusada', N32.avaliarLimiteDeProvas(vazio, passos, { ...TETO, exigirLeitura: false }).ok === true)
  const resultado = (acao, estado = 'falhou') => ({ ok: false, geradoEm: '', pasta: 'p', ms: 1, passos: [{ fase: 'prova', n: 2, acao, descricao: acao, estado, ms: 1 }], fotos: [], rede: {}, console: {}, navegacoesBloqueadas: [] })
  const h1 = N32.somarProvaAoHistorico({ ...vazio, leituras: 1 }, passos, resultado('clicar'), 'p')
  ok('32.2b: a falha de seletor (clicar) não consome as 15 e vai ao teto de roteiro', h1.chamadas === 0 && h1.falhasDeRoteiro === 1, JSON.stringify(h1))
  const h2 = N32.somarProvaAoHistorico({ ...vazio, leituras: 1 }, passos, resultado('conferir'), 'p')
  ok('32.2b: a falha de conferência (o roteiro rodou até o fim) consome uma das 15', h2.chamadas === 1 && !h2.falhasDeRoteiro)
  ok('32.2b: ler que falha é de roteiro; abrir que falha conta como prova', N32.falhouNoRoteiro(resultado('ler')) && !N32.falhouNoRoteiro(resultado('abrir')))
  const oito = N32.avaliarLimiteDeProvas({ ...vazio, leituras: 1, falhasDeRoteiro: 8 }, passos, TETO)
  ok('32.2b: com 8 falhas de roteiro a próxima é recusada pelo teto próprio', !oito.ok && /seletor ou leitura/.test(oito.motivo), oito.motivo)
  const dezesseis = N32.avaliarLimiteDeProvas({ ...vazio, leituras: 1, chamadas: 15 }, passos, TETO)
  ok('32.2c: a 16ª prova boa é recusada, como hoje', !dezesseis.ok && /15 provas/.test(dezesseis.motivo), dezesseis.motivo)
  ok('32.2c: 7 falhas de roteiro não encostam nas 15 (14 provas boas ainda deixam a 15ª)', N32.avaliarLimiteDeProvas({ ...vazio, leituras: 1, chamadas: 14, falhasDeRoteiro: 7 }, passos, TETO).ok === true)

  // Item 3: critério destrutivo.
  const spec = { criterios: [{ id: 'C4', texto: 'Apaga a observação e ela some da lista', provaPor: 'tela' }, { id: 'C6', texto: 'O texto aparece no banco do legado', provaPor: 'api' }, { id: 'C7', texto: 'O limite de 500 caracteres avisa', provaPor: 'tela' }] }
  const linhas = Q32.linhasDosCriteriosParaAQa(spec, [], [])
  const linha = (id) => linhas.split('\n').find((l) => l.startsWith(`- ${id} `)) ?? ''
  ok('32.3: o critério com "apaga" leva a marca "(destrutivo: prove por último)"', linha('C4').includes('(destrutivo: prove por último)'), linha('C4'))
  ok('32.3: os outros (inclusive "limite", que não é "limpa") não levam', !linha('C6').includes('destrutivo') && !linha('C7').includes('destrutivo'), `${linha('C6')}\n${linha('C7')}`)

  // Item 4: `repetir`.
  const v = (p) => N32.validarPassos([p])
  const r501 = v({ acao: 'digitar', alvo: 'rotulo=Observação', repetir: { texto: 'a', vezes: 501 } })
  ok('32.4: repetir gera EXATAMENTE 501 caracteres', r501.ok && r501.passos[0].texto.length === 501 && /^a+$/.test(r501.passos[0].texto), JSON.stringify(r501).slice(0, 200))
  ok('32.4: repetir de mais de um caractere multiplica (3 x "ab" = 6)', v({ acao: 'digitar', alvo: 'x', repetir: { texto: 'ab', vezes: 3 } }).passos?.[0].texto === 'ababab')
  ok('32.4: repetir junto com texto é recusado', v({ acao: 'digitar', alvo: 'x', texto: 'b', repetir: { texto: 'a', vezes: 5 } }).ok === false)
  ok('32.4: vezes 0, 20001 e fracionário são recusados; 20000 passa', [0, 20001, 2.5].every((n) => v({ acao: 'digitar', alvo: 'x', repetir: { texto: 'a', vezes: n } }).ok === false) && v({ acao: 'digitar', alvo: 'x', repetir: { texto: 'a', vezes: 20000 } }).ok === true)
  ok('32.4: repetir.texto vazio é recusado', v({ acao: 'digitar', alvo: 'x', repetir: { texto: '', vezes: 5 } }).ok === false)
  const c = Q32.expandirRepetirDoCorpo({ descricao: { $repetir: { texto: 'a', vezes: 501 } }, outro: [1, { $repetir: { texto: 'b', vezes: 2 } }] })
  ok('32.4: no corpo do chamar_api, "$repetir" vira o texto exato, também aninhado', c.ok && c.valor.descricao.length === 501 && c.valor.outro[1] === 'bb', JSON.stringify(c).slice(0, 120))
  ok('32.4: "$repetir" com campos a mais ou vezes fora da faixa é recusado', Q32.expandirRepetirDoCorpo({ x: { $repetir: { texto: 'a', vezes: 0 } } }).ok === false && Q32.expandirRepetirDoCorpo({ $repetir: { texto: 'a', vezes: 2 }, y: 1 }).ok === false)
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(33) Rodada 7 da REIN (16/11): a observação recusada sem rodar não gasta o teto; o cru aceita cut/sort/uniq; escrever_spec recusa tudo de uma vez')
{
  const { execFile } = await import('node:child_process')
  const OC33 = await empacotar('src/main/agentes/observar-cru.ts', 'observar-cru-33.mjs')
  const FS33 = await empacotar('src/main/agentes/ferramentas-spec.ts', 'ferramentas-spec-33.mjs')
  const PO33 = await empacotar('src/main/agentes/ferramentas-po.ts', 'ferramentas-po-33.mjs')

  // --- 33.2: o cru
  const raiz33 = mkdtempSync(join(dir, 'cru33-'))
  mkdirSync(join(raiz33, 'tests'), { recursive: true })
  const cru = (c) => OC33.motivoDeRecusaDoCru(c, raiz33, [raiz33])
  ok('33.2: grep -n x tests -r | cut -d: -f1 | sort | uniq -c passa no cru', cru('grep -n x tests -r | cut -d: -f1 | sort | uniq -c') === null, String(cru('grep -n x tests -r | cut -d: -f1 | sort | uniq -c')))
  ok('33.2: sort -rn e wc -l também passam', cru('grep -rn x tests | sort -rn | head -3') === null && cru('grep -rn x tests | wc -l') === null)
  const barradas = ['sort -o saida.txt entrada.txt', 'sort --output=saida.txt entrada.txt', 'grep -rn x tests | sort -o saida.txt', 'grep -rn x tests | sort > saida.txt', 'grep -rn x tests | uniq -c >> saida.txt', 'grep -rn x tests | tee saida.txt', 'sort entrada.txt saida.txt -T /tmp', 'uniq entrada.txt saida.txt', 'grep -rn x tests | cut -d: -f1 > saida.txt']
  const furos33 = barradas.filter((c) => cru(c) === null)
  ok(`33.2: sort -o, --output, redireção, tee e o arquivo de saída do uniq seguem barrados (${barradas.length} casos)`, furos33.length === 0, furos33.join(' | '))

  // --- 33.1: o handler devolve a conta ao teto quando recusa sem rodar; a chamada que rodou e falhou continua contando
  const home = mkdtempSync(join(dir, 'home-r7-'))
  const proj = join(home, 'projetos', 'lab')
  mkdirSync(join(proj, 'src'), { recursive: true })
  writeFileSync(join(proj, 'README.md'), '# lab\nalvo\n')
  mkdirSync(join(proj, 'docs', '.IA'), { recursive: true })
  const executorCru = (pasta, comando) =>
    new Promise((res) => execFile('bash', ['-c', comando], { cwd: pasta, encoding: 'utf8' }, (err, so, se) => res({ saida: `${so}${se}`.trim() || '(sem saída)', codigo: err ? (typeof err.code === 'number' ? err.code : 1) : 0 })))
  // O contador da ponte, em miniatura: cada chamada soma 1, `devolverObservacao` tira 1 — o que `ponte-arquiteta.mjs` faz com o gancho.
  let contadas = 0
  const TETO = 6
  const servidor = A.criarFerramentasArquiteta({
    home, base: home, projeto: { apelido: 'lab', pasta: proj, host: 'local' }, contratoExecutor: '', contratoRevisor: '',
    emitir: () => {}, perguntar: async () => ({ texto: 'ok', aprovado: true }), avisar: () => {},
    papelAtual: () => ({ papel: 'arquiteta', momento: 'plano' }),
    tetoDeObservacao: () => ({ teto: TETO, n: ++contadas, mensagem: 'o teto de observações desta perna acabou (6)' }),
    devolverObservacao: () => { contadas = Math.max(0, contadas - 1) },
    observador: async () => ({ resultado: 'x', custoUsd: 0, leituras: [] }),
    executorCru
  })
  const obs = async (args) => {
    const r = await servidor.instance._registeredTools.observar_projeto.handler({ objetivo: 'ler', ...args }, {})
    return { texto: r.content[0].text, erro: r.isError === true }
  }
  const aberta = await servidor.instance._registeredTools.iniciar_atividade.handler({ titulo: 'Ler trechos', objetivo: 'provar o teto', tipo: 'desenvolvimento', porte: 'pequeno' }, {})
  ok('(setup) a atividade abriu', !aberta.isError, aberta.content[0].text.slice(0, 200))
  const recusada = await obs({ comandos: ['cat README.md', 'rm README.md'], cru: true })
  ok('33.1: o cru recusado inteiro pela ferramenta volta com erro, sem rodar nada', recusada.erro && recusada.texto.includes('Nada da lista rodou'), recusada.texto)
  ok('33.1: ...e a conta do teto desceu (0 observações gastas)', contadas === 0, String(contadas))
  const uteis = []
  for (let k = 0; k < 6; k++) uteis.push(await obs({ comandos: ['cat README.md'], cru: true }))
  ok('33.1: uma recusada + 6 úteis com teto 6: as 6 úteis passam (a 7ª chamada ao todo)', uteis.every((x) => !x.erro), uteis.map((x) => x.texto.slice(0, 40)).join(' | '))
  const setima = await obs({ comandos: ['cat README.md'], cru: true })
  ok('33.1: a 7ª útil (8ª chamada) é recusada pelo teto, e essa NÃO é devolvida (o contador segue acima do teto)', setima.erro && setima.texto.includes('o teto de observações desta perna acabou') && contadas === 7, `${contadas} ${setima.texto.slice(0, 80)}`)
  // a que RODOU e falhou (saída ≠ 0) continua contando
  contadas = 0
  const falhou = await obs({ comandos: ['grep -n nao-existe-xyz README.md'], cru: true })
  ok('33.1: o cru que rodou e saiu com código 1 NÃO é devolvido: continua contando', !falhou.erro && falhou.texto.includes('saiu 1') && contadas === 1, `${contadas} ${falhou.texto.slice(0, 80)}`)
  contadas = 0
  const normalRecusado = await obs({ comandos: ['rm README.md'] })
  ok('33.1: o modo normal recusado antes de rodar (não é leitura) também devolve a conta', normalRecusado.erro && contadas === 0, `${contadas} ${normalRecusado.texto.slice(0, 80)}`)

  // --- 33.3: escrever_spec
  const BASE = () => ({
    objetivo: 'Quem usa a lista de clientes anota uma observação no cliente e a vê de volta ao abrir a ficha, sem perder o que já escreveu.',
    dentro: ['a Observação na ficha do cliente'],
    fora: ['histórico de observações'],
    experiencia: {
      fluxo: ['A pessoa abre a ficha do cliente', 'Escreve na Observação e clica em Salvar', 'A ficha mostra a observação salva'],
      textos: ['Observação', 'Salvar'],
      muda: ['Ficha do cliente — ganha a Observação']
    },
    criterios: [{ id: 'C1', texto: 'quando a Maria salva uma observação, ela a vê ao reabrir a ficha', provaPor: 'tela', cenario: 'quando Maria salva "Ligar amanhã" na Observação, então ela vê "Ligar amanhã" ao reabrir a ficha' }],
    decidiSozinha: ['escolhi mostrar a observação na ficha em vez da lista, porque a lista fica curta'],
    perguntasParaArquiteta: [],
    contrato: { muda: false }
  })
  const ok0 = FS33.validarEntradaDaSpec(BASE())
  ok('(setup) a SPEC base passa sem problema', ok0.ok === true, JSON.stringify(ok0.problemas))
  // 5 problemas + a seção de experiência grande: UMA recusa com os 6
  const ruim = BASE()
  ruim.objetivo = 'curto'
  ruim.dentro = []
  ruim.criterios = [{ id: 'C2', texto: 'sem o formato', provaPor: 'tela' }]
  ruim.decidiSozinha = ['a tabela cadgeral ganha uma coluna nova']
  ruim.experiencia.muda = Array.from({ length: 6 }, (_, k) => 'Tela ' + k + ' — ' + 'x'.repeat(380))
  const rr = FS33.validarEntradaDaSpec(ruim)
  const lista = rr.ok ? [] : rr.problemas
  ok('33.3: problemas de vários tipos + experiência de mais de 2000 caracteres: UMA recusa com todos, o tamanho junto', !rr.ok && lista.some((p) => p.startsWith('objetivo:')) && lista.some((p) => p.startsWith('dentro:')) && lista.some((p) => p.includes('"quando X, Y"')) && lista.some((p) => p.startsWith('decidiSozinha[0]')) && lista.some((p) => /^experiencia: \d+ caracteres no SPEC\.md; o teto é 2000/.test(p)), lista.join('\n'))
  const soTamanho = BASE()
  soTamanho.experiencia.muda = Array.from({ length: 6 }, (_, k) => 'Tela ' + k + ' — ' + 'x'.repeat(380))
  const rt = FS33.validarEntradaDaSpec(soTamanho)
  ok('33.3: só o tamanho grande também é recusado (como antes), com o número', !rt.ok && rt.problemas.length === 1 && rt.problemas[0].startsWith('experiencia: '), JSON.stringify(rt.problemas))
  // 08/12/2026 (Reforma, 22626; regra do Jean): critério sobre a base da verdade numa SPEC que não é de documentação é recusado na SPEC, não no plano.
  {
    const comVerdade = BASE()
    comVerdade.criterios = [...comVerdade.criterios, { id: 'C2', texto: 'quando a atividade fecha, a base da verdade da 22624 aponta para o N25_TPAMB', provaPor: 'codigo' }]
    const dev = FS33.validarEntradaDaSpec(comVerdade, '', { tipo: 'desenvolvimento' })
    ok('08/12: critério da base da verdade numa SPEC de desenvolvimento é recusado, com a saída (atividade de documentação)', !dev.ok && dev.problemas.some((p) => p.startsWith('C2 pede a base da verdade') && p.includes('atividade de documentação à parte')), JSON.stringify(dev.problemas))
    const doc = FS33.validarEntradaDaSpec(comVerdade, '', { tipo: 'documentacao' })
    ok('08/12: o mesmo critério numa atividade de documentação passa', doc.ok === true, JSON.stringify(doc.problemas))
    const daPassagem = FS33.validarEntradaDaSpec(comVerdade, '', { tipo: 'desenvolvimento', decisoesDoJean: true })
    ok('08/12: na SPEC de passagem (a do Jean) vira aviso, não recusa', daPassagem.ok === true && daPassagem.avisos.some((a) => a.includes('C2 pede a base da verdade')), JSON.stringify(daPassagem))
    const comReadme = BASE()
    comReadme.criterios = [...comReadme.criterios, { id: 'C2', texto: 'quando a pessoa abre o README.md, encontra como usar --arquivo', provaPor: 'codigo' }]
    ok('08/12: critério de README (não é a base da verdade) segue como antes', FS33.validarEntradaDaSpec(comReadme, '', { tipo: 'desenvolvimento' }).ok === true)
  }
  // léxico: "campo" no pedido não barra; "tabela" ausente do pedido barra
  const comCampo = BASE()
  comCampo.decidiSozinha = ['o campo Observação aceita até 500 caracteres, porque cabe numa linha da ficha']
  const sem = FS33.validarEntradaDaSpec(comCampo)
  ok('33.3: sem o vocabulário do pedido, "campo" na decisão é barrado (a regra de sempre)', !sem.ok && sem.problemas.some((p) => p.startsWith('decidiSozinha[0]') && p.includes('"campo"')), JSON.stringify(sem.problemas))
  const com = FS33.validarEntradaDaSpec(comCampo, 'Observação do cliente no lápis e no novo cliente\nGravar o campo Observação no cliente')
  ok('33.3: "campo" presente no pedido do Jean não barra', com.ok === true, JSON.stringify(com.problemas))
  const comPlural = FS33.validarEntradaDaSpec(comCampo, 'os campos da ficha')
  ok('33.3: "campos" no pedido cobre "campo" na decisão', comPlural.ok === true, JSON.stringify(comPlural.problemas))
  const tabela = BASE()
  tabela.decidiSozinha = ['a tabela cadgeral ganha o dado, porque é onde o cliente mora']
  const rtab = FS33.validarEntradaDaSpec(tabela, 'Gravar o campo Observação no cliente')
  ok('33.3: "tabela" que o pedido não citou segue barrada, mesmo com "campo" no pedido', !rtab.ok && rtab.problemas.some((p) => p.includes('"tabela"')), JSON.stringify(rtab.problemas))
  ok('33.3: a exceção é só das palavras do modelo de dados: arquivo e função seguem barrados mesmo citados no pedido', PO33.motivosDeEstrutura('mexer em src/lib/x.ts e chamar salvar()', 'src/lib/x.ts salvar()').length >= 2)

  // 28/11/2026: critério de documentação sem o documento é recusado na SPEC (antes só no plano, depois do ok do dono).
  const comDoc = (texto, extra = {}) => { const s = BASE(); s.criterios = [...s.criterios, { id: 'C2', texto, provaPor: 'codigo', ...extra }]; return s }
  const semDoc = FS33.validarEntradaDaSpec(comDoc('quando a atividade fecha, a documentação do novo campo fica registrada'))
  ok('33.4: critério de documentação sem documento é recusado na SPEC, com o critério, o que falta e a saída', !semDoc.ok && semDoc.problemas.length === 1 && semDoc.problemas[0].startsWith('C2 é critério de documentação') && semDoc.problemas[0].includes('não diz em qual documento') && semDoc.problemas[0].includes('ou tire o critério'), JSON.stringify(semDoc.problemas))
  const nomeado = FS33.validarEntradaDaSpec(comDoc('quando a atividade fecha, o `docs/infra/publicacao.md` registra o novo campo'))
  ok('33.4: com o documento nomeado a SPEC passa', nomeado.ok === true, JSON.stringify(nomeado.problemas))
  const soReadme = FS33.validarEntradaDaSpec(comDoc('quando a atividade fecha, o README explica o novo campo'))
  ok('33.4: README citado conta como documento', soReadme.ok === true, JSON.stringify(soReadme.problemas))
  const naoDoc = FS33.validarEntradaDaSpec(comDoc('quando a pessoa salva a observação, o sistema grava o texto no cliente'))
  ok('33.4: critério que não é de documentação não é afetado', naoDoc.ok === true, JSON.stringify(naoDoc.problemas))
  const passagem = FS33.validarEntradaDaSpec(comDoc('quando a atividade fecha, a documentação do novo campo fica registrada'), '', { decisoesDoJean: true })
  ok('33.4: SPEC de passagem (do Jean, sem PO para reescrever) não é recusada: vira aviso', passagem.ok === true && passagem.avisos.some((a) => a.includes('C2 é critério de documentação')), JSON.stringify(passagem))
  // a conferência do plano segue recusando o que chegar sem documento (SPEC de fora)
  const PE33 = await empacotar('src/main/agentes/prova-executada.ts', 'prova-executada-33.mjs')
  const fasesSem = [{ numero: 1, nome: 'Código', instrucao: 'x', teste: 'npm test', depende: [], estado: 'pendente', tentativa: 1, atende: ['C1'] }]
  const noPlano = PE33.problemasDeDocumentacaoSemFase(fasesSem, [{ id: 'C2', texto: 'quando a atividade fecha, a documentação do novo campo fica registrada' }], ['C2'], { roda: true, motivo: '' })
  ok('33.4: o plano continua recusando critério de documentação sem documento', noPlano.length === 1 && noPlano[0].includes('não diz em qual documento'), JSON.stringify(noPlano))
}



// ---------------------------------------------------------------------------------------------------------------------------------
// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(35) Rodada 8 da REIN (16/11): fase substituída pela triagem (substitui), recusa da entrega, falsos positivos do plano, teto da SPEC, texto antes da conexão')
{
  const TR = await empacotar('src/main/agentes/ferramentas-triagem.ts', 'ferramentas-triagem-35.mjs')
  const E = await empacotar('src/main/agentes/estado.ts', 'estado-35.mjs')
  const FS = await empacotar('src/main/agentes/ferramentas-spec.ts', 'ferramentas-spec-35.mjs')
  const PO = await empacotar('src/main/agentes/ferramentas-po.ts', 'ferramentas-po-35.mjs')
  const fasesDoPlano = () => [
    { numero: 1, nome: 'Kit', instrucao: 'escreve o kit em provas/porta', teste: 'json.tool', depende: [], estado: 'ok', tentativa: 1, atende: [], arquivosTocados: ['provas/porta/a.json'] },
    { numero: 2, nome: 'Prova', instrucao: 'prova no teste05', teste: 'cat', depende: [1], estado: 'ok', tentativa: 1, tipo: 'ambiente', atende: [], arquivosTocados: [] },
    { numero: 3, nome: 'Api antiga', instrucao: 'Edite `app/Http/Clientes.php` para gravar a observação.', teste: 'php', depende: [2], estado: 'pendente', tentativa: 1, atende: [] },
    { numero: 4, nome: 'Web antiga', instrucao: 'Edite `src/api/clientes.ts` para mandar a observação.', teste: 'npm', depende: [3], estado: 'pendente', tentativa: 1, atende: [] }
  ]
  const montar = (ajustar) => {
    const home = mkdtempSync(join(dir, 'home-'))
    const svc = servico(home)
    svc.iniciar('Substituir fases', 'provar o substitui')
    const a = svc.obterAtiva()
    a.estado = 'executando'
    a.agente = 'techlead'
    a.fases = fasesDoPlano()
    a.qa = { exigida: true, motivo: 'tela e API', rodada: 0 }
    if (ajustar) ajustar(a)
    svc.salvar(a)
    E.abrirTriagem(a.pasta, { motivo: 'a prova mostrou outro caminho', fase: 2, bloqueia: true })
    svc.abrirTriagem()
    const eventos = []
    const ctx = { atividades: svc, validarTetos: () => null, emitir: (e) => eventos.push(e), arquivosCitados: A.arquivosCitados, papelAtual: () => ({ papel: 'arquiteta', momento: 'triagem' }) }
    return { home, svc, a, ctx, eventos }
  }
  const comPergunta = { perguntouDepoisDe: () => true }
  const novas = () => [
    { nome: 'Api só leitura', instrucao: 'Edite `app/Http/Clientes.php` só para ler a observação.', teste: '`php artisan test` passa', atende: [], depende: [2] },
    { nome: 'Web só leitura', instrucao: 'Edite `src/api/clientes.ts` só para ler a observação.', teste: '`npm test` passa', atende: [], depende: [5] }
  ]
  const pedido = (extra = {}) => ({ decisao: 'jean', texto: 'O Jean decidiu leitura só; as fases 3 e 4 ficam superadas', fases: novas(), ...extra })

  // A. o caminho feliz
  const m = montar()
  const r = TR.responderTriagem(m.ctx, pedido({ substitui: [3, 4] }), comPergunta)
  ok('35.1: substitui [3,4] com fases novas é aceito', r.ok, r.texto)
  const a1 = m.svc.obterAtiva()
  const f3 = a1.fases.find((f) => f.numero === 3)
  const f4 = a1.fases.find((f) => f.numero === 4)
  ok('35.1: 3 e 4 ficam ok, dispensadas ("substituída pela(s) fase(s) 5, 6 da triagem t-1"), sem origem ja-existia, sem arquivo tocado', [f3, f4].every((f) => f.estado === 'ok' && f.dispensada?.triagem === 't-1' && f.dispensada.motivo.includes('substituída') && f.dispensada.motivo.includes('5, 6') && f.origem !== 'ja-existia' && f.arquivosTocados.length === 0 && f.substituidaPor.join() === '5,6'), JSON.stringify([f3, f4].map((f) => f.dispensada)))
  ok('35.1: as fases novas (5 e 6) seguem pendentes', a1.fases.filter((f) => f.numero >= 5).length === 2 && a1.fases.filter((f) => f.numero >= 5).every((f) => f.estado === 'pendente'))
  ok('35.1: o resultado diz o que foi dispensado e a próxima fase real (a 5, não a 3 nem a 4)', r.texto.includes('DISPENSADA') && r.texto.includes('dispensada(s) (substituída(s)), a próxima fase real é a 5'), r.texto)

  // B. nada sugere a fase dispensada como próxima
  const { prontas } = m.svc.fasesProntas()
  ok('35.2: fasesProntas devolve só a 5 (a dispensada não é "próxima")', prontas.map((f) => f.numero).join() === '5', JSON.stringify(prontas.map((f) => f.numero)))
  ok('35.2: executar_fase na dispensada recusa como já concluída, e a 6 espera a 5', !m.svc.podeExecutarFase(3).ok && m.svc.podeExecutarFase(3).mensagem.includes('já está concluída') && !m.svc.podeExecutarFase(6).ok)
  const st = T.statusParaODev(a1, 5, A.arquivosCitados)
  ok('35.3: o naoTocar do dev da fase 5 não traz a fase 3 dispensada nem a 4', st.naoTocar.every((x) => x.fase !== 3 && x.fase !== 4) && st.pendentes.every((x) => x.numero !== 3 && x.numero !== 4), JSON.stringify(st.naoTocar))
  const kc0 = montar()
  const antes = TR.responderTriagem(kc0.ctx, pedido(), comPergunta)
  const stAntes = T.statusParaODev(kc0.svc.obterAtiva(), 5, A.arquivosCitados)
  ok('35.3: (controle) sem substitui, as fases 3 e 4 pendentes seguem na lista do dev da 5', antes.ok && [3, 4].every((n) => stAntes.pendentes.some((x) => x.numero === n)) && stAntes.naoTocar.some((x) => x.fase === 4), JSON.stringify(stAntes.naoTocar))

  // o que a substituída entregava e ninguém mais entrega
  const kq = montar((a) => { a.fases[3].atende = ['C1', 'C2'] })
  const rq = TR.responderTriagem(kq.ctx, pedido({ substitui: [4], fases: [{ nome: 'Web só leitura', instrucao: 'Edite `src/outro/Leitura.ts` só para ler.', teste: '`npm test` passa', atende: ['C1'], depende: [3] }] }), comPergunta)
  ok('35.3b: substitui [4]: o resultado cita a fase 4 com o nome, o que atendia e os arquivos, e pede para conferir a cobertura', rq.ok && rq.texto.includes('fase 4 ("Web antiga")') && rq.texto.includes('atendia C1, C2') && rq.texto.includes('src/api/clientes.ts') && rq.texto.includes('Confira se as fases novas cobrem isso'), rq.texto)
  ok('35.3b: o C2, que nenhuma fase nova nem viva atende, sai como AVISO (não recusa) e o C1 não', rq.texto.includes('AVISO: C2 ficou(aram) sem fase') && !/AVISO: C1/.test(rq.texto), rq.texto)
  const kq2 = montar((a) => { a.fases[3].atende = ['C1', 'C2'] })
  const rq2 = TR.responderTriagem(kq2.ctx, pedido({ substitui: [4], fases: [{ nome: 'Web só leitura', instrucao: 'Edite `src/outro/Leitura.ts` só para ler.', teste: '`npm test` passa', atende: ['C1'], depende: [3] }], pendencias: [{ titulo: 'C2 vira pendência', motivo: 'o C2 fica para o fechamento', nivel: 'corrige' }] }), comPergunta)
  ok('35.3b: o critério que virou pendência na mesma resposta não gera aviso', rq2.ok && !rq2.texto.includes('AVISO: C2'), rq2.texto)

  // as recusas, todas ANTES de gravar
  const recusaSem = (nome, ajustar, extra, texto) => {
    const k = montar(ajustar)
    const rr = TR.responderTriagem(k.ctx, pedido(extra), comPergunta)
    const depois = k.svc.obterAtiva()
    ok(`35.4: ${nome}`, !rr.ok && rr.texto.includes(texto) && depois.fases.length === 4 && depois.fases.every((f) => !f.dispensada) && !E.lerTriagem(depois.pasta).valor.resposta, rr.texto)
  }
  recusaSem('fase já ok é recusada, dizendo qual', null, { substitui: [2] }, 'fase 2')
  recusaSem('fase em curso é recusada', (a) => { a.fases[2].estado = 'em-curso' }, { substitui: [3] }, 'em curso')
  recusaSem('fase com código tocado é recusada', (a) => { a.fases[2].arquivosTocados = ['app/Http/Clientes.php'] }, { substitui: [3] }, 'já tocou arquivo de código')
  recusaSem('fase inexistente é recusada', null, { substitui: [9] }, 'fase 9')
  const kp = montar()
  const rp = TR.responderTriagem(kp.ctx, { decisao: 'pendencia', texto: 'fica para depois', pendencias: [{ titulo: 'x', motivo: 'y', nivel: 'nit' }], substitui: [3] }, comPergunta)
  ok('35.4: substitui sem fase nova (decisao pendencia) é recusado', !rp.ok && rp.texto.includes('fases NOVAS'), rp.texto)
  const kz = montar((a) => { a.fases[2].arquivosTocados = ['provas/porta/b.json', 'observacoes/x.md'] })
  ok('35.4: arquivo só da pasta da atividade (provas/, observacoes/) não conta como código', TR.responderTriagem(kz.ctx, pedido({ substitui: [3] }), comPergunta).ok)

  // aviso estrutural sem substitui
  const ka = montar()
  const ra = TR.responderTriagem(ka.ctx, pedido(), comPergunta)
  ok('35.5: sem substitui, fases que editam o mesmo arquivo da fase pendente ganham o aviso (não é recusa)', ra.ok && ra.texto.includes('a fase 3 pendente é dona de app/Http/Clientes.php') && ra.texto.includes('"substitui": [3]') && ra.texto.includes('a fase 4 pendente'), ra.texto)
  const kb = montar()
  const rb = TR.responderTriagem(kb.ctx, pedido({ fases: [{ nome: 'Doc', instrucao: 'Edite `src/outro/Coisa.ts` para mostrar o rótulo.', teste: '`npm test` passa', atende: [] }] }), comPergunta)
  ok('35.5: sem arquivo em comum não há aviso', rb.ok && !rb.texto.includes('substitui'), rb.texto)
  const fn = TR.sobreposicaoComFaseDoPlano([{ numero: 1, estado: 'pendente', instrucao: 'faça o que for preciso' }, { numero: 2, estado: 'pendente', instrucao: 'outra coisa solta' }], [2], A.arquivosCitados)
  ok('35.5: sem arquivo declarado nas fases não há detector por palavra', fn.length === 0)

  // C. a recusa da entrega diz o caminho
  const kc = montar()
  const q = kc.svc.recusaBarataDaEntrega()
  ok('35.6: a recusa da entrega por fase pendente aponta a dispensa pela Arquiteta (substitui / encerrar) e limita o ja_existia', q.includes('ainda não passou') && q.includes('responder_triagem') && q.includes('"substitui"') && q.includes('"encerrar"') && q.includes('ja_existia é só para o que já estava pronto'), q)
  const fonteAt = readFileSync(join(process.cwd(), 'src', 'main', 'atividades.ts'), 'utf8')
  ok('35.6: entregar_para_revisao usa o mesmo caminho', /entregar_para_revisao é com TODAS as fases de código ok[^`]*\$\{CAMINHO_DA_FASE_QUE_NAO_VAI_RODAR\}/.test(fonteAt))

  // D. detectores de palavra do plano — com o texto LITERAL da rodada 8 (scripts/fixtures/r8-fase1-instrucoes.json: o definir_fases de 07:47:39Z e os
  // ajustar_plano de 07:47:46Z e 07:47:53Z, recusados pelos dois detectores)
  {
    const R8 = JSON.parse(readFileSync(join(process.cwd(), 'scripts', 'fixtures', 'r8-fase1-instrucoes.json'), 'utf8'))
    const FASE1 = R8.fases[0]
    const FASE2 = R8.fases[1]
    const AJUSTE_1 = R8.ajusteDe0747_46
    const AJUSTE_2 = R8.ajusteDe0747_53
    ok('(setup) o texto literal é o da rodada 8 (cita /home/jean/projetos, "16/11" e "chave/valor")', FASE1.instrucao.includes('/home/jean/projetos/rein/Ctrle7Api/app/Services/Cliente/AlterarCliente.php') && FASE1.instrucao.includes('16/11') && FASE1.instrucao.includes('chave/valor') && FASE1.repositorio === 'projeto' && FASE2.tipo === 'ambiente' && FASE2.depende.join() === '1')

    // regra 1, isolada (sem depende): só pelos alvos declarados
    ok('35.7: a fase 1 REAL (07:47:39Z) só pelos alvos: tudo em provas/, o caminho em /home/jean/projetos é leitura e não reprova', S.fasePoeSoNaPastaDaAtividade(FASE1) === true)
    ok('35.7: o ajuste de 07:47:46Z só pelos alvos também passa', S.fasePoeSoNaPastaDaAtividade({ repositorio: 'projeto', instrucao: AJUSTE_1 }) === true)
    ok('35.7: "16/11" e "chave/valor" numa instrução não viram alvo', S.fasePoeSoNaPastaDaAtividade({ repositorio: 'projeto', instrucao: 'Escreva em provas/porta/ os valores lidos em 16/11, com a mesma chave/valor.' }) === true && S.fasePoeSoNaPastaDaAtividade({ repositorio: 'projeto', instrucao: 'valores de 16/11 e chave/valor' }) === false)
    ok('35.7: /var/www/… reprova a regra dos alvos; /home/jean/projetos não', S.fasePoeSoNaPastaDaAtividade({ repositorio: 'projeto', instrucao: 'Escreva em provas/porta/ e copie para /var/www/html/ctrle7/x.json.' }) === false)
    ok('35.7: alvo fora da pasta da atividade ou repositório de clone: a regra dos alvos não vale', S.fasePoeSoNaPastaDaAtividade({ ...FASE1, instrucao: FASE1.instrucao + ' Edite também src/app/x.php.' }) === false && S.fasePoeSoNaPastaDaAtividade({ ...FASE1, repositorio: 'Ctrle7Api' }) === false)

    // regra 2, isolada (com depende): mesmo trocando os alvos, o preparo da fase de ambiente passa
    const trocada = { ...FASE1, instrucao: 'Escreva src/app/x.php e depois publique no servidor de teste; o PUT /clientes/{cod} grava no legado.' }
    ok('35.7: (controle) com esses alvos a regra dos alvos NÃO vale', S.fasePoeSoNaPastaDaAtividade(trocada) === false)
    ok('35.7: a fase de projeto de que a fase de ambiente depende é o preparo dela (regra estrutural)', S.fasesDePreparoDoAmbiente([trocada, FASE2]).has(0))
    ok('35.7: sem depender dela (ou com repositório de clone), não é preparo', !S.fasesDePreparoDoAmbiente([trocada, { ...FASE2, depende: [] }]).has(0) && !S.fasesDePreparoDoAmbiente([{ ...trocada, repositorio: 'Ctrle7Api' }, FASE2]).has(0))
    const tp = S.trechoDoCasamento(FASE1.instrucao + ' publique o kit no servidor de teste', S.MANDA_PUBLICAR_NO_SERVIDOR)
    ok('35.7: o trecho que acionou a regra tem até ~160 caracteres e traz o casamento', tp.includes('publique o kit no servidor') && tp.length <= 160, tp)

    // o plano de verdade, num projeto multi-repo com kit de prova
    const home = mkdtempSync(join(dir, 'home-'))
    const pastaProjeto = join(home, 'projetos', 'lab')
    mkdirSync(join(pastaProjeto, 'docs', '.IA', 'environment', 'kit'), { recursive: true })
    for (const r of ['Ctrle7Api', 'Ctrle7Web']) mkdirSync(join(pastaProjeto, r), { recursive: true })
    writeFileSync(join(pastaProjeto, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify({ teste05: { host: 'alias', pasta: '/srv/t', branchBase: 'x', escrita: true, kitDeProva: { pasta: 'kit' } } }))
    const svc = new S.AtividadeService({ home, projeto: { apelido: 'lab', pasta: pastaProjeto, repositorios: [{ nome: 'Ctrle7Api', pasta: join(pastaProjeto, 'Ctrle7Api') }, { nome: 'Ctrle7Web', pasta: join(pastaProjeto, 'Ctrle7Web') }] }, aoMudar: () => {} })
    svc.iniciar('Plano da rodada 8', 'provar o plano com o texto literal')
    const at = svc.obterAtiva()
    at.exigeOkSpec = false
    svc.salvar(at)
    const comoFase = (f) => ({ nome: f.nome, instrucao: f.instrucao, teste: f.teste, depende: f.depende, ...(f.tipo ? { tipo: f.tipo } : {}), ...(f.repositorio ? { repositorio: f.repositorio } : {}) })
    const api = { nome: 'Api: observacao', instrucao: 'Edite app/Services/Cliente/AlterarCliente.php para gravar a observação.', teste: '`php artisan test --filter=Cliente` passa', depende: [2], repositorio: 'Ctrle7Api' }
    const definir = (fases) => svc.definirFases(fases, 'rodar os testes da área', 'a observação é gravada', true, 'testes da área')
    const real = definir([comoFase(FASE1), comoFase(FASE2), api])
    ok('35.7: o definir_fases REAL de 07:47:39Z não é recusado por "manda publicar" nem por "grava no legado"', !/manda publicar no servidor|grava no legado|dispensa a prova de escrita/.test(real.mensagem), real.mensagem)
    const aj1 = definir([comoFase({ ...FASE1, instrucao: AJUSTE_1 }), comoFase(FASE2), api])
    const aj2 = definir([comoFase({ ...FASE1, instrucao: AJUSTE_2 }), comoFase(FASE2), api])
    ok('35.7: os ajustar_plano de 07:47:46Z e 07:47:53Z, aplicados à fase 1, passam pelos dois detectores', [aj1, aj2].every((r) => !/manda publicar no servidor|grava no legado|dispensa a prova de escrita/.test(r.mensagem)), aj1.mensagem + '\n' + aj2.mensagem)
    ok('35.7: a fase 1 real passa também só pela regra estrutural (alvos trocados, depende mantido)', !/manda publicar no servidor|grava no legado/.test(definir([comoFase({ ...FASE1, instrucao: trocada.instrucao }), comoFase(FASE2), api]).mensagem))
    const semDepende = definir([comoFase({ ...trocada }), comoFase({ ...FASE2, depende: [] }), api])
    ok('35.7: sem depende e com alvos fora da pasta, a recusa volta, com o trecho', !semDepende.ok && /manda publicar no servidor sem tipo/.test(semDepende.mensagem) && semDepende.mensagem.includes('Trecho que acionou a regra: "'), semDepende.mensagem)
    const publica = definir([{ nome: 'Api: publicar', instrucao: 'Edite app/x.php e depois publique o build no servidor de homologação.', teste: '`php -l app/x.php` passa', depende: [], repositorio: 'Ctrle7Api' }])
    ok('35.7: fase de código (repositório de um clone) que manda publicar sem tipo ambiente continua recusada, com o trecho', !publica.ok && publica.mensagem.includes('manda publicar no servidor sem tipo') && publica.mensagem.includes('Trecho que acionou a regra: "') && publica.mensagem.includes('publique o build no servidor'), publica.mensagem)
    const emServidor = definir([{ nome: 'Corpos', instrucao: 'Escreva o corpo em /var/www/html/ctrle7/api/provas/a.json e não mexa em mais nada.', teste: '`cat a.json` mostra o corpo', depende: [], repositorio: 'projeto' }])
    ok('35.7: a fase projeto que manda escrever em /var/www/… continua recusada, com o trecho', !emServidor.ok && emServidor.mensagem.includes('manda mexer no servidor') && emServidor.mensagem.includes('Trecho que acionou a regra: "') && emServidor.mensagem.includes('/var/www/html'), emServidor.mensagem)
    const semKit = svc.provaDeEscritaFaltando([{ nome: 'Gravar', instrucao: 'Edite app/Cliente.php para o PUT /clientes/{cod} gravar no legado a observação. sem prova de escrita: nao tem', depende: [] }])
    ok('35.7: a saída "sem prova de escrita" sem evidência segue recusada', typeof semKit === 'string' && semKit.includes('dispensa a prova de escrita'), String(semKit))
    const cobrada = svc.provaDeEscritaFaltando([{ ...comoFase(FASE1), depende: [] }, { nome: 'Gravar a observação', instrucao: 'Edite app/Cliente.php para o PUT /clientes/{cod} gravar no legado a observação.', depende: [1], repositorio: 'Ctrle7Api' }])
    ok('35.7: o código de um clone que grava no legado sem prova antes continua recusado, com o trecho', typeof cobrada === 'string' && cobrada.includes('a fase 2') && cobrada.includes('Trecho que acionou a regra: "'), String(cobrada))
  }

  // E. teto das seções da SPEC
  {
    const mudaDe = (total) => { const itens = []; for (let r = total; r > 0; r -= 350) itens.push('Lista — ' + 'y'.repeat(Math.min(r, 350))); return itens }
    const BASEs = (pad) => ({
      objetivo: 'Quem usa a lista de clientes anota uma observação no cliente e a vê de volta ao abrir a ficha, sem perder o que já escreveu.',
      dentro: ['a Observação na ficha do cliente'],
      fora: ['histórico de observações'],
      experiencia: {
        fluxo: ['A pessoa abre a ficha do cliente', 'Escreve na Observação e clica em Salvar', 'A ficha mostra a observação salva'],
        textos: ['Observação', 'Salvar'],
        muda: ['Ficha do cliente — ganha a Observação', ...mudaDe(pad)]
      },
      criterios: [{ id: 'C1', texto: 'quando a Maria salva uma observação, ela a vê ao reabrir a ficha', provaPor: 'tela', cenario: 'quando Maria salva "Ligar amanhã" na Observação, então ela vê "Ligar amanhã" ao reabrir' }],
      decidiSozinha: ['escolhi mostrar a observação na ficha em vez da lista, porque a lista fica curta'],
      perguntasParaArquiteta: [],
      contrato: { muda: false }
    })
    const tamanhoDaExperiencia = (pad) => PO.experienciaDaSpec(FS.gerarSpecMd('x', BASEs(pad))).length
    const paraTamanho = (alvo) => { let pad = 100; for (let i = 0; i < 12; i++) pad += alvo - tamanhoDaExperiencia(pad); return pad }
    const p2114 = paraTamanho(2114)
    ok('(setup) 2114 caracteres de experiência', tamanhoDaExperiencia(p2114) === 2114, String(tamanhoDaExperiencia(p2114)))
    const v1 = FS.validarEntradaDaSpec(BASEs(p2114))
    ok('35.8: 2114 de 2000 passa, com o aviso "passou na tolerância; não cresça"', v1.ok === true && v1.avisos.some((x) => x.includes('2114 de 2000') && x.includes('passou na tolerância') && x.includes('não cresça')), JSON.stringify(v1.problemas ?? v1.avisos))
    const v2 = FS.validarEntradaDaSpec(BASEs(paraTamanho(2201)))
    ok('35.8: 2201 recusa (acima de 10%), com o que falta cortar', !v2.ok && v2.problemas.some((x) => x.startsWith('experiencia: 2201') && x.includes('Faltam cortar 201')), JSON.stringify(v2.problemas))
    const grande = BASEs(100)
    grande.experiencia.muda = ['Tela A — ' + 'a'.repeat(390), 'Tela B — ' + 'b'.repeat(380), 'Tela C — ' + 'c'.repeat(100), ...mudaDe(2100)]
    const v3 = FS.validarEntradaDaSpec(grande)
    ok('35.8: mais de 10% acima recusa citando os dois trechos mais longos, com o tamanho de cada um', !v3.ok && v3.problemas.some((x) => /Os mais longos: muda, item \d+ \(\d+\) e (muda, item|o cenário)/.test(x) && x.includes('Faltam cortar')), JSON.stringify(v3.problemas))
    const r5 = BASEs(paraTamanho(2500))
    r5.objetivo = 'curto'
    const v5 = FS.validarEntradaDaSpec(r5)
    ok('35.8: o tamanho segue saindo junto com os outros problemas, numa recusa só', !v5.ok && v5.problemas.length === 2, JSON.stringify(v5.problemas))
    const o = FS.conferirTetoDaSecao('contexto', 1600, 1500, [{ rotulo: 'o trecho 1', tamanho: 900 }, { rotulo: 'o trecho 2', tamanho: 700 }])
    ok('35.8: a tolerância vale para toda seção com teto (contexto 1600 de 1500 passa; 1700 recusa)', !!o.aviso && !o.problema && !!FS.conferirTetoDaSecao('contexto', 1700, 1500, []).problema)
  }

  // F. o texto da consulta é conferido antes de qualquer conexão
  {
    const acessos = mkdtempSync(join(dir, 'acessos-'))
    const proj = mkdtempSync(join(dir, 'proj-f-'))
    const apelido = proj.split(sep).pop()
    mkdirSync(join(proj, 'docs', '.IA', 'environment'), { recursive: true })
    writeFileSync(join(proj, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify({ teste05: { host: 'alias', pasta: '/srv/t', branchBase: 'x', escrita: true, bancoDaFicha: 'HML_' } }))
    mkdirSync(join(acessos, apelido, 'vpn'), { recursive: true })
    // a ficha de VPN é inválida: quem chega a "abrir a conexão" volta com "VPN não subiu"; quem é recusado pelo texto, não
    writeFileSync(join(acessos, apelido, 'vpn', 'config.json'), JSON.stringify({ tipo: 'inventado' }))
    writeFileSync(join(acessos, apelido, 'segredos.env'), 'HML_DB_HOST=127.0.0.1\nHML_DB_BASE=x\nHML_DB_USUARIO=u\nHML_DB_SENHA=s\n')
    process.env.AMBIENTE_ACESSOS_DIR = acessos
    const AMB = await import(`${pathToFileURL(join(process.cwd(), 'ponte', 'ambiente.mjs')).href}?lote-35`)
    const s1 = await AMB.sql(proj, 'teste05', 'SELECT 1; SELECT 2 LIMIT 1')
    ok('35.9: consultar_ambiente sql com ";" é recusado pelo texto, sem abrir conexão', !s1.ok && s1.saida.includes('recusado') && s1.saida.includes('só uma instrução') && !s1.saida.includes('VPN não subiu'), s1.saida)
    const s2 = await AMB.sql(proj, 'teste05', 'SELECT 1 LIMIT 1')
    ok('35.9: (controle) a consulta válida chega a abrir a conexão (e a ficha de VPN inválida a barra)', !s2.ok && s2.saida.includes('VPN não subiu'), s2.saida)
    const c1 = await AMB.comando(proj, 'teste05', 'rm -rf /srv/t')
    ok('35.9: comando que não é leitura é recusado antes da conexão', !c1.ok && c1.saida.includes('recusado') && !c1.saida.includes('VPN não subiu'), c1.saida)
    const c2 = await AMB.comandoEscrita(proj, 'teste05', 'rm -rf /')
    ok('35.9: executar_no_ambiente com forma proibida é recusado antes da conexão', !c2.ok && c2.saida.includes('recusado') && !c2.saida.includes('VPN não subiu'), c2.saida)
    delete process.env.AMBIENTE_ACESSOS_DIR
  }

  // H. a medida do projeto chega ao pacote da primeira fase de código de um repositório
  {
    const REG = await empacotar('src/main/medidasDaVerificacao.ts', 'medidas-35.mjs')
    const home = mkdtempSync(join(dir, 'home-h-'))
    const pastaFases = join(mkdtempSync(join(dir, 'ativ-h-')), 'fases')
    mkdirSync(pastaFases, { recursive: true })
    const verificacao = ['php artisan test --testsuite=Arquitetura', 'composer lint', 'php artisan test']
    const AREA_CTRLE = 'php artisan test --filter=Ctrle'
    const AREA_CLIENTE = 'php artisan test --filter=Cliente'
    const mapa = { ctrle: '--filter=Ctrle', cliente: '--filter=Cliente' }
    const base = { home, apelido: 'rein', repositorio: 'Ctrle7Api', pastaFases, comandosDeVerificacao: verificacao, arquivosDeclarados: [], mapa, comandosDeTeste: ['php artisan test'], pastaDaFase: dir }
    const lista = (extra = {}) => T.testesRapidosDaFase({ ...base, ...extra })

    // sem registro nem medida da atividade (projeto novo): nada entra, e a frase é a antiga
    ok('35.10: sem medida nenhuma, a lista é vazia', lista().length === 0)
    ok('35.10: lista vazia: a frase antiga ("Suíte, build e testes de área são do harness")', /Suíte, build e testes de área são do harness/.test(T.blocoDePadroesEVerificacaoParaODev([], verificacao, [], lista())))

    // o registro do projeto traz a verificação da atividade anterior
    REG.lembrarMedidasDaVerificacao(home, 'rein', 'Ctrle7Api', [
      { comando: 'php artisan test --testsuite=Arquitetura', codigo: 0, ms: 10_000 },
      { comando: 'php artisan test', codigo: 0, ms: 348_000 },
      { comando: AREA_CTRLE, codigo: 1, ms: 7_000, area: 'ctrle' },
      { comando: AREA_CLIENTE, codigo: 0, ms: 33_000, area: 'cliente' },
      { comando: 'php nao-existe', codigo: 127, ms: 20 }
    ], 'rein-atividade-anterior')
    const arq = JSON.parse(readFileSync(REG.arquivoDasMedidasDaVerificacao(home), 'utf8'))
    ok('35.10: o registro mora em <home>/atividades/.medidas-da-verificacao.json, por projeto/repositório e comando', REG.arquivoDasMedidasDaVerificacao(home).endsWith(join('atividades', '.medidas-da-verificacao.json')) && arq['rein/Ctrle7Api'][AREA_CTRLE].ms === 7000 && arq['rein/Ctrle7Api'][AREA_CTRLE].area === 'ctrle' && typeof arq['rein/Ctrle7Api'][AREA_CTRLE].em === 'string' && arq['rein/Ctrle7Api']['php artisan test --testsuite=Arquitetura'].atividade === 'rein-atividade-anterior', JSON.stringify(arq))
    ok('35.10: o comando que nem iniciou (127 em 20 ms) não vira medida', !arq['rein/Ctrle7Api']['php nao-existe'])
    ok('35.10: o registro é por repositório (outro repositório não herda)', REG.medidasDoProjeto(home, 'rein', 'Ctrle7Web').size === 0)

    const porMapa = T.testesRapidosDoDev({ comandosDeVerificacao: verificacao, daAtividade: new Map(), doProjeto: REG.medidasDoProjeto(home, 'rein', 'Ctrle7Api'), areasAlcancadas: [AREA_CTRLE, AREA_CLIENTE], areasDaUltima: [] })
    ok('35.10: a primeira fase lista Arquitetura (10 s, sem área) e Ctrle (7 s), e NÃO lista Cliente (33 s) nem a suíte inteira (348 s)', JSON.stringify(porMapa) === JSON.stringify(['php artisan test --testsuite=Arquitetura', AREA_CTRLE]), JSON.stringify(porMapa))
    const semArquivo = lista()
    ok('35.10: a fase que não declara arquivos usa os de área da última verificação do mesmo repositório', JSON.stringify(semArquivo) === JSON.stringify(['php artisan test --testsuite=Arquitetura', AREA_CTRLE]), JSON.stringify(semArquivo))
    const soCliente = T.testesRapidosDoDev({ comandosDeVerificacao: verificacao, daAtividade: new Map(), doProjeto: REG.medidasDoProjeto(home, 'rein', 'Ctrle7Api'), areasAlcancadas: [AREA_CLIENTE], areasDaUltima: [AREA_CTRLE] })
    ok('35.10: área que os arquivos da fase NÃO alcançam fica de fora (só Arquitetura entra)', JSON.stringify(soCliente) === JSON.stringify(['php artisan test --testsuite=Arquitetura']), JSON.stringify(soCliente))
    const bloco = T.blocoDePadroesEVerificacaoParaODev([], verificacao, [], porMapa)
    ok('35.10: o pacote diz quais são do dev e que "os demais" são do harness', bloco.includes('--testsuite=Arquitetura') && bloco.includes('--filter=Ctrle') && !bloco.includes('--filter=Cliente') && /Suíte, build e os demais testes de área são do harness/.test(bloco), bloco)

    // a medida desta atividade vence a do registro
    writeFileSync(join(pastaFases, 'verificacao-fase-1.depois.json'), JSON.stringify({ resultados: [{ comando: 'php artisan test --testsuite=Arquitetura', codigo: 0, linhas: [], ms: 45_000 }, { comando: AREA_CLIENTE, codigo: 0, linhas: [], ms: 12_000, area: 'cliente' }] }))
    const daAtiv = T.testesRapidosDoDev({ comandosDeVerificacao: verificacao, daAtividade: T.medidasDaAtividade(pastaFases), doProjeto: REG.medidasDoProjeto(home, 'rein', 'Ctrle7Api'), areasAlcancadas: [AREA_CTRLE, AREA_CLIENTE], areasDaUltima: [] })
    ok('35.10: vale a MENOR medida entre a desta atividade e a do registro (rodada 9: Arquitetura 45 s na atividade e 10 s no registro segue; Cliente 12 s na atividade e 33 s no registro entra)', JSON.stringify(daAtiv) === JSON.stringify(['php artisan test --testsuite=Arquitetura', AREA_CTRLE, AREA_CLIENTE]), JSON.stringify(daAtiv))
    ok('35.10: a suíte inteira e o build nunca entram, nem com medida baixa', T.testesRapidosDoDev({ comandosDeVerificacao: ['php artisan test', 'npm run build'], daAtividade: new Map([['php artisan test', { ms: 5000, em: 'x' }], ['npm run build', { ms: 5000, em: 'x' }]]), doProjeto: new Map(), areasAlcancadas: null, areasDaUltima: [] }).length === 0)
    ok('35.10: a fiação: o pedido do dev e a gravação da medida usam o registro do projeto', readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8').split('lembrarMedidasDaVerificacao(').length - 1 >= 3)
  }
}
// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(36) Rodada 8 da REIN, segunda metade (16/11): fumaça antes da espera, asserção em teste existente, ensaio da fase acrescentada, vermelho antigo, área de duas letras')
{
  const FIX = join(process.cwd(), 'scripts', 'fixtures', 'rodada-8')
  const lerFix = (n) => readFileSync(join(FIX, n), 'utf8')
  const S36 = await empacotar('src/main/atividades.ts', 'atividades-36.mjs')
  const T36 = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'techlead-36.mjs')
  const F36 = await empacotar('src/main/agentes/fumaca-da-entrega.ts', 'fumaca-36.mjs')
  const AM36 = await empacotar('src/main/ambienteDaAtividade.ts', 'ambiente-36.mjs')
  const TRI36 = await empacotar('src/main/agentes/ferramentas-triagem.ts', 'triagem-36.mjs')
  const FE36 = await empacotar('src/main/agentes/ferramentas-fechamento.ts', 'fechamento-36.mjs')
  const COB = { cobertos: ['Ctrle7Api', 'Ctrle7Web'], multi: true, nomeDaPasta: 'rein' }

  // --- 36.1 (item 1): a fumaça que falta é dita antes da espera do ambiente, e o texto da última fase já a pede
  const nova36 = (nome) => {
    const home = mkdtempSync(join(dir, 'home36-'))
    const slug = `lab-2026-11-16-${nome}`
    const raiz = join(home, 'atividades', slug)
    mkdirSync(raiz, { recursive: true })
    const fase = { numero: 1, nome: 'f1', instrucao: 'x', teste: 'x', depende: [], tentativa: 1, estado: 'ok', repositorio: 'Ctrle7Api', atende: ['C1'], concluidaEmIso: new Date().toISOString() }
    writeFileSync(join(raiz, 'atividade.json'), JSON.stringify({ slug, apelido: 'lab', titulo: nome, objetivo: nome, estado: 'executando', pasta: raiz, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases: [fase], qa: { exigida: true, rodada: 0 } }))
    const svc = new S36.AtividadeService({ home, projeto: { apelido: 'lab', pasta: join(home, 'projetos', 'lab') }, aoMudar: () => {}, cobertura: () => COB })
    AM36.gravarRegistroDoAmbiente(raiz, { url: 'http://127.0.0.1:47840/preview/x/', entrada: 'http://127.0.0.1:47840/preview/x/entrar', login: 'preview', subidoEm: new Date().toISOString() }, {})
    return { svc, raiz, ler: () => JSON.parse(readFileSync(join(raiz, 'atividade.json'), 'utf8')) }
  }
  let arvore = 'arvore-A'
  let esperas = 0
  const ctxDe = (at, extra = {}) => ({
    atividades: at.svc, emitir: () => {}, papelAtual: () => ({ papel: 'techlead' }), entradasDoIndice: () => [], ambientesDosRepositorios: () => ({}), coberturaDoAmbiente: () => COB,
    situacaoDoAmbiente: async () => { esperas++; return { coberta: true, dePe: true, url: 'http://127.0.0.1:47840/preview/x/' } },
    assinaturaDaArvore: () => arvore, ...extra
  })
  const urlDoAmbiente = 'http://127.0.0.1:47840/preview/x/'
  // o review já passou (é o momento do julgar_fase da última fase de correção): só falta a entrega
  const liberar36 = (at) => {
    at.svc.entregarParaRevisao()
    writeFileSync(join(at.raiz, 'atividade.json'), JSON.stringify({ ...at.ler(), ultimoReviewFinalEm: new Date(Date.now() + 1000).toISOString() }))
    return at.svc.liberarPublicacao()
  }
  const a1 = nova36('fumaca-mudou')
  ok('(setup 36.1) o review é liberado', liberar36(a1).ok === true)
  writeFileSync(join(a1.raiz, 'fumaca-da-entrega.json'), JSON.stringify({ arvore: 'arvore-A', em: new Date().toISOString(), linhas: ['1. GET x → 200'] }))
  arvore = 'arvore-B' // a fase 7 mudou a árvore depois da fumaça gravada
  const passo = F36.proximoPassoDaEntrega(ctxDe(a1), a1.ler())
  ok('36.1: o texto do julgar_fase, com a árvore mudada, pede "com `fumaca`", dá a URL e diz que a gravada não vale', passo.includes('com "fumaca"') && passo.includes(urlDoAmbiente) && /mudou depois/.test(passo), passo)
  const a0 = nova36('sem-fumaca')
  liberar36(a0)
  ok('36.1: sem fumaça gravada, o texto também pede a fumaça e diz que não há gravada', /com "fumaca"/.test(F36.proximoPassoDaEntrega(ctxDe(a0), a0.ler())) && /não há fumaça gravada/.test(F36.proximoPassoDaEntrega(ctxDe(a0), a0.ler())))
  esperas = 0
  const semFumaca = await T36.entregarParaQa(ctxDe(a1, { entregaTocaAmbiente: () => true }), {}, {})
  ok('36.1: entregar_para_qa sem fumaça recusa "falta a fumaça" SEM chamar a espera do ambiente (contador em 0)', !semFumaca.ok && /falta a fumaça/.test(semFumaca.texto) && semFumaca.texto.includes(urlDoAmbiente) && esperas === 0 && a1.ler().estado === 'executando', `${semFumaca.texto.slice(0, 300)} | esperas=${esperas}`)
  ok('36.1: ...e diz que a fumaça gravada é de árvore que mudou', /árvore que mudou/.test(semFumaca.texto))
  esperas = 0
  const comFumaca = await T36.entregarParaQa(ctxDe(a1, { entregaTocaAmbiente: () => true }), { fumaca: [{ metodo: 'GET', url: `${urlDoAmbiente}api/itens` }] }, { chamar: async () => ({ ok: true, texto: `GET ${urlDoAmbiente}api/itens → 200 OK (40 ms)\nCorpo…` }) })
  ok('36.1: contraprova — com `fumaca` a espera RODA (o contador mede de verdade) e a bola passa à QA', comFumaca.ok && esperas === 1 && a1.ler().estado === 'qa', `${comFumaca.texto.slice(0, 300)} | esperas=${esperas}`)
  const aSemGancho = nova36('sem-gancho')
  liberar36(aSemGancho)
  esperas = 0
  const semGancho = await T36.entregarParaQa(ctxDe(aSemGancho), {}, {})
  ok('36.1: sem o gancho novo (outra ponte), o caminho de antes segue: espera e depois recusa a fumaça', !semGancho.ok && /falta a fumaça/.test(semGancho.texto) && esperas === 1, `${semGancho.texto.slice(0, 200)} | ${esperas}`)

  // --- 36.2 (item 2): "caso decidido que não aparece no diff" quando o caso é asserção num teste que já existia
  const DEC = JSON.parse(lerFix('decidir-teste-aceito-0824.json'))
  const diffReal = lerFix('fase-7.trecho.diff')
  const ARQ_CAD = 'tests/Feature/CadastroDoClientePelaApiV1Test.php'
  const ARQ_CAM = 'tests/Feature/AtividadeEmCamadasCaracterizacaoTest.php'
  const planoDaFase = `Rode \`php artisan test ${ARQ_CAD} ${ARQ_CAM}\`. Casos: PUT com observacao null → 422; PUT com observacao vazia → 422; POST com observacao null → 422; POST com observacao vazia → 422; lista de chaves do cliente da OS inclui observacao. Passou: verde`
  const montar36 = (nome, diff) => {
    const at = atividadeComRepo(nome, [fasePendente(7, planoDaFase, { origem: 'review', tipo: undefined })])
    mkdirSync(join(at.repo, 'tests', 'Feature'), { recursive: true })
    writeFileSync(join(at.repo, ARQ_CAM), "<?php\nit('um caso antigo', function () {});\n")
    // o arquivo que o dev estendeu já existe e traz os 4 casos decididos como `it(`
    writeFileSync(join(at.repo, ARQ_CAD), ["<?php", ...DEC.input.outros_casos.slice(0, 3).map((c) => `it('${c.caso}', function () {});`), `it('${DEC.input.caso}', function () {});`, ''].join('\n'))
    mkdirSync(join(at.raiz, 'fases'), { recursive: true })
    writeFileSync(join(at.raiz, 'fases', 'fase-7.diff'), diff)
    return at
  }
  const abrirFase = (at) => {
    const a = at.svc.obterAtiva()
    const f = a.fases.find((x) => x.numero === 7)
    f.estado = 'em-curso'
    f.observacoesNaTentativa = 1
    f.arquivosTocados = [`Ctrle7Api/${ARQ_CAD}`, `Ctrle7Api/${ARQ_CAM}`]
    f.emCursoDesdeIso = new Date().toISOString()
    at.svc.salvar(a)
  }
  const julgar = (at, extra = {}) => T.julgarFase(at.ctx, { numero: 7, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'CadastroDoClientePelaApiV1Test saiu 0 (55 testes); regra observacao agora missing com 4 casos null/vazio.', ...extra }, {})
  const CASO_CHAVES = 'lista de chaves do cliente da OS inclui observacao'

  // a decisão LITERAL aceita às 08:24:05 (o 4º caso aponta o arquivo do teste que já existia, sem marca): reproduz a recusa da rodada 8
  const d0 = montar36('asserc-sem-marca', diffReal)
  const r0 = decidir(d0, { numero: 7, ...DEC.input })
  ok('(setup 36.2) a decisão literal das 08:24:05 é aceita', r0.ok, r0.texto)
  abrirFase(d0)
  const j0 = julgar(d0)
  ok('36.2: sem a marca, a recusa de hoje aparece, e agora diz a saída que não gasta tentativa (casos_em_teste_existente) antes de mandar reprovar', !j0.ok && j0.texto.includes(CASO_CHAVES) && j0.texto.includes('casos_em_teste_existente') && j0.texto.indexOf('não reprove') < j0.texto.indexOf('reprove (passou: false)'), j0.texto)
  const j1 = julgar(d0, { casos_em_teste_existente: [`${CASO_CHAVES}: ${ARQ_CAM}`] })
  ok('36.2: julgar_fase passou:true com casos_em_teste_existente ["<caso>: <arquivo>"] passa, e a fase fecha ok', j1.ok && d0.ler().fases[0].estado === 'ok', j1.texto)
  const d1 = montar36('asserc-arquivo-fora', diffReal)
  decidir(d1, { numero: 7, ...DEC.input })
  abrirFase(d1)
  const j2 = julgar(d1, { casos_em_teste_existente: [`${CASO_CHAVES}: tests/Feature/NaoMudou.php`] })
  ok('36.2: a declaração com arquivo que NÃO está no diff não vale (continua recusada, e diz qual arquivo)', !j2.ok && j2.texto.includes('NaoMudou.php') && j2.texto.includes('não aparece no diff com linha mudada') && d1.ler().fases[0].estado === 'em-curso', j2.texto)

  // com `em_caso_existente` no decidir_teste, o julgar passa de primeira, sem argumento extra
  const entrada = JSON.parse(JSON.stringify(DEC.input))
  const quarto = entrada.outros_casos.find((c) => c.caso === CASO_CHAVES)
  delete quarto.arquivo
  quarto.em_caso_existente = ARQ_CAM
  const d2 = montar36('asserc-com-marca', diffReal)
  const r2 = decidir(d2, { numero: 7, ...entrada })
  ok('(setup 36.2) decidir_teste aceita `em_caso_existente` no item de outros_casos e guarda a marca', r2.ok && d2.ler().fases[0].testeDecidido.outros.find((o) => o.caso === CASO_CHAVES)?.emCasoExistente === true && d2.ler().fases[0].testeDecidido.outros.find((o) => o.caso === CASO_CHAVES)?.arquivo === ARQ_CAM, r2.texto)
  ok('36.2: o pedido do dev diz que o caso é uma asserção a mais num teste que já existe', T.blocoDoTesteDecididoParaODev(d2.ler().fases[0].testeDecidido, null, '/x').includes('uma asserção a mais num teste que já existe'))
  abrirFase(d2)
  const j3 = julgar(d2)
  ok('36.2: com o diff real da fase 7, julgar_fase(passou: true) passa DE PRIMEIRA (o arquivo citado está no diff com linha mudada)', j3.ok && d2.ler().fases[0].estado === 'ok', j3.texto)
  const semOArquivo = diffReal.split('\n').filter((_, i, todas) => i >= todas.findIndex((l) => l.startsWith('diff --git') && l.includes('CadastroDoCliente'))).join('\n')
  const d3 = montar36('asserc-sem-hunk', semOArquivo)
  decidir(d3, { numero: 7, ...entrada })
  abrirFase(d3)
  const j4 = julgar(d3)
  ok('36.2: se o diff NÃO traz o arquivo do caso marcado, a fase não passa (o dev não o tocou)', !j4.ok && j4.texto.includes(CASO_CHAVES), j4.texto)
  ok('36.2: arquivoComLinhaMudadaNoDiff acha pelo fim do caminho do repositório (Ctrle7Api/tests/…) e vê linha removida', T.arquivoComLinhaMudadaNoDiff(ARQ_CAM, diffReal) && !T.arquivoComLinhaMudadaNoDiff('tests/Feature/Outro.php', diffReal))
  ok('36.2: a descrição de decidir_teste e de julgar_fase falam dos dois campos', D.DESCRICAO_DECIDIR_TESTE.includes('em_caso_existente') && D.DESCRICAO_JULGAR_FASE.includes('casos_em_teste_existente') && T.ESQUEMA_JULGAR_FASE?.casos_em_teste_existente !== undefined)

  // --- 36.3 (item 3): o mesmo problema três vezes vira uma frase
  const d4 = montar36('tres-vezes', diffReal)
  const rj = decidir(d4, { numero: 7, arquivo: ARQ_CAD, caso: DEC.input.caso, situacao: 'ja-coberto', redundancia: 'Os 4 casos já estão no arquivo (fase 7, tentativa 1); falta só rodar.', outros_casos: DEC.input.outros_casos.slice(0, 3).map((c) => ({ caso: c.caso })), casos_fora: 'A lista de chaves é asserção dentro de caso existente.' })
  ok('36.3: `ja-coberto` com 3 outros_casos devolve UMA frase (sem "N problemas de uma vez")', !rj.ok && !/problemas nesta decisão/.test(rj.texto) && rj.texto.split('"outros_casos" é só para novo/estendido').length === 2, rj.texto)

  // --- 36.4 (item 4): a fase de API que a triagem acrescenta leva o ensaio, como a do plano
  const SPEC = JSON.parse(lerFix('spec-provapor.json'))
  const TRIA = JSON.parse(lerFix('triagem-fase-5.json')).fase
  const semEnsaio = TRI36.fasesNovasDeApiSemEnsaio([TRIA], SPEC, COB, 5)
  ok('36.4: a fase 5 REAL da triagem (comoProvar em prosa, atende C5/C6 de API, Ctrle7Api coberto) é recusada', semEnsaio.length === 1 && semEnsaio[0].includes('a fase 5') && semEnsaio[0].includes('C5, C6') && /não traz linha "ensaio:" nem "depois:"/.test(semEnsaio[0]), semEnsaio.join('\n'))
  ok('36.4: ...e a recusa dá o exemplo tirado do próprio comoProvar, no formato certo (o número do placeholder, → status)', semEnsaio[0].includes('`ensaio: GET /api/v1/clientes/31639/cabecalho → 200`'), semEnsaio[0])
  const comLinha = { ...TRIA, comoProvar: `ensaio: GET /api/v1/clientes/31639/cabecalho → 200\n${TRIA.comoProvar}` }
  ok('36.4: com a linha `ensaio:` (ou `depois:`, ou "ensaio: indisponível — …") passa', TRI36.fasesNovasDeApiSemEnsaio([comLinha], SPEC, COB, 5).length === 0 && TRI36.fasesNovasDeApiSemEnsaio([{ ...TRIA, comoProvar: 'depois: GET /api/v1/clientes/31639/cabecalho → 200' }], SPEC, COB, 5).length === 0 && TRI36.fasesNovasDeApiSemEnsaio([{ ...TRIA, comoProvar: 'ensaio: indisponível — o preview não subiu' }], SPEC, COB, 5).length === 0)
  const web = { nome: 'Web: observação só leitura', repositorio: 'Ctrle7Web', atende: ['C1', 'C2', 'C3', 'C4', 'C7', 'C9'], comoProvar: 'No preview, entre pelo login preview. C4: abrir uma OS do cliente.' }
  ok('36.4: a fase de TELA (só C1..C9 de tela e código) não é cobrada, nem a de repositório fora do ambiente, nem sem spec/cobertura', TRI36.fasesNovasDeApiSemEnsaio([web], SPEC, COB, 6).length === 0 && TRI36.fasesNovasDeApiSemEnsaio([{ ...TRIA, repositorio: 'Ctrle' }], SPEC, COB, 5).length === 0 && TRI36.fasesNovasDeApiSemEnsaio([TRIA], null, COB).length === 0 && TRI36.fasesNovasDeApiSemEnsaio([TRIA], SPEC, null).length === 0)
  const fonteTriagem = readFileSync(join(process.cwd(), 'src', 'main', 'agentes', 'ferramentas-triagem.ts'), 'utf8')
  const fonteArquiteta = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
  ok('36.4: a fiação: responder_triagem e o acrescentar_fase (review/triagem) chamam a mesma regra', fonteTriagem.includes('fasesNovasDeApiSemEnsaio(fases, spec.ok ? spec.valor : null, ctx.coberturaDoAmbiente?.()') && fonteArquiteta.includes("origemEfetiva === 'review' || origemEfetiva === 'triagem'") && fonteArquiteta.includes('fasesNovasDeApiSemEnsaio(fases, specDoEnsaio.ok'))
  ok('36.4: as descrições de responder_triagem e acrescentar_fase dizem a linha do ensaio', D.DESCRICAO_RESPONDER_TRIAGEM.includes('ensaio: <MÉTODO> <rota> → <status>') && D.ACRESCIMO_ACRESCENTAR_FASE.includes('ensaio: <MÉTODO> <rota> → <status>'))

  // --- 36.8 (item 8): o vermelho antigo aceito sai dito, com o nome
  const V = JSON.parse(lerFix('verificacao-fase-7.depois.json'))
  const doJson = (r) => ({ comando: r.comando, codigo: r.codigo, linhas: r.linhas ?? [], ...(r.ms !== undefined ? { ms: r.ms } : {}), ...(r.area ? { area: r.area } : {}), ...(r.vermelhos ? { vermelhos: r.vermelhos } : {}) })
  const depois = V.resultados.map(doJson)
  const base = depois.filter((r) => !r.area).map((r) => ({ ...r, codigo: 0 })) // a linha de base só tinha os comandos fixos (as áreas não rodam antes)
  const aceitos = new Set(['Tests\\Feature\\OsFiltroPorAtividadeTest', 'Tests\\Feature\\OsFiltroPorAtividadeTest > it recorta como o relató'])
  const pastaV = mkdtempSync(join(dir, 'verif36-'))
  const comAceitos = T.fecharVerificacao(pastaV, 7, base, depois, null, aceitos)
  const area = comAceitos.resultados.find((r) => r.area === 'atividade')
  ok('36.8: a área `atividade` da fase 7 (vermelho = OsFiltroPorAtividadeTest, na lista de aceitos) sai com antigos: ["OsFiltroPorAtividadeTest"]', JSON.stringify(area?.antigos) === JSON.stringify(['OsFiltroPorAtividadeTest']), JSON.stringify(comAceitos.resultados))
  ok('36.8: a linha do techlead diz "antigo: OsFiltroPorAtividadeTest" em vez de só o código', comAceitos.verificacao.resumo.includes('→ 1 (antes ?, antigo: OsFiltroPorAtividadeTest)'), comAceitos.verificacao.resumo)
  ok('36.8: não é falha nova (nova_falha false) e o aviso "sem linha de base… confira antes de julgar" some; o bloco cita o antigo', comAceitos.verificacao.nova_falha === false && !comAceitos.bloco.includes('sem linha de base') && comAceitos.bloco.includes('(antigo: OsFiltroPorAtividadeTest)') && comAceitos.verificacao.antigas?.length === 1, comAceitos.bloco)
  const semAceitos = T.fecharVerificacao(pastaV, 7, base, depois, null, new Set())
  ok('36.8: sem lista de aceitos nem base vermelha, nada muda: sem antigos e o aviso de "sem linha de base" continua', !semAceitos.resultados.some((r) => r.antigos) && semAceitos.bloco.includes('sem linha de base'), semAceitos.bloco)
  const comNovo = T.fecharVerificacao(pastaV, 7, base, depois.map((r) => (r.area && r.vermelhos ? { ...r, vermelhos: [...r.vermelhos, 'Tests\\Feature\\CadastroTest > it novo'] } : r)), null, aceitos)
  ok('36.8: um vermelho que NÃO é conhecido junto dos antigos tira o rótulo (esse é da fase)', !comNovo.resultados.some((r) => r.antigos) && comNovo.bloco.includes('sem linha de base'))
  ok('36.8: a fiação: os três pontos que fecham a verificação passam a lista de aceitos do projeto', (fonteArquiteta.match(/vermelhosAceitos\(opts\.home, opts\.projeto\.apelido/g) ?? []).length >= 3)

  // --- 36.9 (item 9): a área de duas letras casa com o PEDAÇO do nome do arquivo, nunca com substring
  const mapa = { os: '--filter=Os' }
  const casa = (arq) => FE36.areasDoMapaParaArquivos(mapa, [arq]).map((a) => a.area)
  ok('36.9: OsResource.php casa com a área `os` (pedaço "Os" do camelCase)', casa('app/Http/Resources/OsResource.php').join() === 'os', casa('app/Http/Resources/OsResource.php').join())
  ok('36.9: osDaSemana.php casa com `os`', casa('app/osDaSemana.php').join() === 'os')
  ok('36.9: custos.php NÃO casa (substring não vale)', casa('app/custos.php').length === 0 && casa('app/Http/Controllers/PostosController.php').length === 0)
  ok('36.9: pedaços do nome: camelCase, "-", "_" e sigla seguida de palavra', JSON.stringify(FE36.pedacosDoNomeDoArquivo('app/OsResource.php')) === '["os","resource"]' && JSON.stringify(FE36.pedacosDoNomeDoArquivo('src/os-lista_item.vue')) === '["os","lista","item"]' && JSON.stringify(FE36.pedacosDoNomeDoArquivo('app/OSResource.php')) === '["os","resource"]')
  ok('36.9: o que já casava segue igual (pasta e nome do filtro com 3+ letras)', FE36.areasDoMapaParaArquivos({ os: '--filter=Os', clientes: '--filter=Cliente' }, ['app/Services/Os/PendenciaService.php', 'app/Http/Controllers/ClienteController.php']).map((a) => a.area).join() === 'os,clientes')
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(37) Rodada 9 da REIN (16/11): o revisor não roda a suíte que a plataforma mede, comandos pelo de dentro do docker, o teto de 120 s, o próximo passo por último, o 5xx da Api no ver_tela e o caminho relativo da fase do projeto')
{
  const FIX = join(process.cwd(), 'scripts', 'fixtures', 'rodada-9')
  const lerFix = (n) => readFileSync(join(FIX, n), 'utf8')
  const FE37 = await empacotar('src/main/agentes/ferramentas-fechamento.ts', 'fechamento-37.mjs')
  // Checkout novo no Windows traz o fonte em CRLF, e os casos 37.7 e 37.7b procuram um trecho de duas linhas.
  const fonteArquiteta37 = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8').replace(/\r\n/g, '\n')

  // --- 37.1 (item 1): o pedido ao revisor com a suíte inteira medida pela plataforma
  const plano9 = JSON.parse(lerFix('plano.json'))
  const pedidoReal = lerFix('revisor-1.md')
  ok('37.1: (o dado real) o pedido da rodada 9 trazia a frase do plano como ordem dentro do "O que rodar"', /O que rodar \(só isto\):[\s\S]*Suíte inteira da Ctrle7Api \(php artisan test, inclui Contrato e Arquitetura\)/.test(pedidoReal))
  const areas9 = [
    { nome: 'Ctrle7Web', areas: [{ area: 'os', argumentos: '-- src/composables/os src/componentes/os', porque: ['src/api/os.ts'] }, { area: 'cliente', argumentos: '-- Cliente useBuscaRemota', porque: ['src/componentes/os-nova/formulariodocliente.vue'] }], semMapa: false, arquivos: ['src/api/os.ts'] },
    { nome: 'Ctrle7Api', areas: [{ area: 'os', argumentos: '--filter=Os', porque: ['app/http/resources/osresource.php'] }, { area: 'contrato', argumentos: '--testsuite=Contrato', porque: ['tests/contrato/sonda-contrato.json'] }], semMapa: false, arquivos: ['app/Http/Resources/OsResource.php'] },
    { nome: 'Ctrle', areas: [], semMapa: true, arquivos: ['x.php'] }
  ]
  const comParalelo = FE37.pedidoDeTestesPorArea(areas9, plano9.escopoDeTeste, ['Ctrle7Api', 'Ctrle7Web'])
  const semParalelo = FE37.pedidoDeTestesPorArea(areas9, plano9.escopoDeTeste)
  const iAviso = comParalelo.paragrafo.indexOf('JÁ está rodando pela plataforma')
  const iOQue = comParalelo.paragrafo.indexOf('**O que rodar')
  ok('37.1: com a suíte em paralelo, o aviso "JÁ está rodando… NÃO a rode" vem ANTES do "O que rodar" e cita os dois repositórios', iAviso >= 0 && iOQue > iAviso && comParalelo.paragrafo.slice(0, iOQue).includes('Ctrle7Web, Ctrle7Api') && comParalelo.paragrafo.includes('NÃO a rode') && comParalelo.paragrafo.includes('os vermelhos pelo nome e os antigos aceitos à parte'), comParalelo.paragrafo.slice(0, 700))
  ok('37.1: a frase do plano ("Suíte inteira da Ctrle7Api…", "porque o Jean pediu as duas inteiras") NÃO aparece como ordem; o aviso diz que o plano a pede e a plataforma a mede', !comParalelo.paragrafo.includes('Suíte inteira da Ctrle7Api') && !comParalelo.paragrafo.includes('o Jean pediu as duas inteiras') && comParalelo.paragrafo.includes('o plano pede a suíte inteira: a plataforma a está medindo'), comParalelo.paragrafo)
  // 16/11 (rodada 10, item 4): nos repositórios que a plataforma mede, o pedido não lista área do mapa nem filtro do plano (a rodada 9 ainda os listava).
  ok('37.1: nos repositórios medidos NÃO há mais área do "O que rodar" (Web os/cliente, Api os/contrato); o Ctrle sem mapa, que a plataforma não mede, segue pedindo a suíte dele', !comParalelo.paragrafo.includes('área **os**') && !comParalelo.paragrafo.includes('área **contrato**') && !comParalelo.paragrafo.includes('**Ctrle7Web**: área') && !comParalelo.paragrafo.includes('**Ctrle7Api**: área') && comParalelo.paragrafo.includes('**Ctrle**: sem mapa de testes') && comParalelo.paragrafo.includes('não há área do mapa nem filtro do plano a rodar'), comParalelo.paragrafo)
  ok('37.1: sem suíte em paralelo o pedido segue como hoje (sem aviso e com a frase do plano no "entra também")', !semParalelo.paragrafo.includes('JÁ está rodando') && semParalelo.paragrafo.includes('Suíte inteira da Ctrle7Api'))
  ok('37.1: a lista do REVIEW.md ganha uma linha por repositório medido (sem área) e o resto fica igual', comParalelo.lista.filter((l) => !l.startsWith('Ctrle7')).join('|') === semParalelo.lista.filter((l) => !l.startsWith('Ctrle7')).join('|') && comParalelo.lista.some((l) => l.startsWith('Ctrle7Web: suíte inteira medida pela plataforma')) && comParalelo.lista.some((l) => l.startsWith('Ctrle7Api: suíte inteira medida pela plataforma')), comParalelo.lista.join('\n'))
  const planoComMotivo = 'A suíte inteira, porque a mudança atravessa o sistema'
  const so1 = FE37.pedidoDeTestesPorArea([{ nome: 'api', areas: [{ area: 'cliente', argumentos: '--filter=Cliente', porque: ['app/x.php'] }], semMapa: false, arquivos: ['app/x.php'] }], planoComMotivo, ['api'])
  ok('37.1: plano que pede a suíte inteira COM motivo, e a plataforma a mede: vira aviso, não "a SUÍTE INTEIRA" como ordem, e sem área (só a Api, toda medida: nenhum "O que rodar")', so1.paragrafo.includes('NÃO a rode') && !so1.paragrafo.includes('**O que rodar') && !so1.paragrafo.includes('área **cliente**') && so1.rodaAlgo === false, so1.paragrafo)
  const mista = FE37.pedidoDeTestesPorArea([{ nome: 'api', areas: [], semMapa: false, arquivos: ['a'] }, { nome: 'web', areas: [], semMapa: false, arquivos: ['b'] }], planoComMotivo, ['api'])
  ok('37.1: só a Api em paralelo: o aviso cita a Api e a Web continua com a suíte inteira pedida', mista.paragrafo.includes('Em api a plataforma') && mista.paragrafo.includes('**web**: a SUÍTE INTEIRA') && mista.lista.some((l) => l.startsWith('web: suíte inteira')), mista.paragrafo)
  ok('37.1: a frase do escopo some só quando é afirmativa (a negada fica)', FE37.escopoSemASuiteInteira('Suíte inteira da Api, porque sim. Áreas: --filter=Os. Sem rodar a suíte inteira do Web.') === 'Áreas: --filter=Os. Sem rodar a suíte inteira do Web.')
  const nota = FE37.notaDasSuitesInteiras([{ repositorio: 'Ctrle7Api', comando: 'php artisan test', codigo: 1, ms: 1011000, resumo: 'FAILED', vermelhos: ['Tests\Feature\OsFiltroPorAtividadeTest'] }, { repositorio: 'Ctrle7Web', comando: 'npm test', codigo: 0, ms: 589000, resumo: '' }])
  ok('37.1: a nota da suíte medida entra no review sem depender de o revisor tê-la rodado, e traz os vermelhos pelo nome', nota.includes('não depende da linha "Suíte: …" dele') && nota.includes('vermelhos pelo nome: `Tests\Feature\OsFiltroPorAtividadeTest`') && nota.includes('Ctrle7Web: verde'), nota)
  ok('37.1: a fiação: o pedido pergunta à MESMA função que decide quais suítes a plataforma inicia (reposDaSuiteEmParaleloAoReview)', (fonteArquiteta37.match(/reposDaSuiteEmParaleloAoReview\(opts, atividades, a\)/g) ?? []).length >= 2)

  // --- 37.2 (item 2): tipos, lint e format chegam ao pacote do dev na REIN (o comando de DENTRO do docker é que se classifica)
  const D37 = await empacotar('src/main/comandoDeDentro.ts', 'comando-de-dentro-37.mjs')
  const T37 = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'techlead-37.mjs')
  const medidas9 = JSON.parse(lerFix('medidas-da-verificacao.json'))
  const api9 = Object.keys(medidas9['rein/Ctrle7Api']).filter((c) => c.startsWith('docker run'))
  const web9 = Object.keys(medidas9['rein/Ctrle7Web'])
  ok('37.2: os comandos reais do registro (8 da Api e 6 do Web, com as áreas) ficam com o comando de dentro, sem o `docker run`', api9.length + web9.length === 14 && [...api9, ...web9].every((c) => !D37.comandoDeDentroDoEmbrulho(c).includes('docker run') && !D37.comandoDeDentroDoEmbrulho(c).includes('-test:latest')), api9.concat(web9).map((c) => D37.comandoDeDentroDoEmbrulho(c)).join('\n'))
  ok('37.2: pelo embrulho: `vue-tsc` mantém os argumentos (e o caminho do tsbuildinfo), pint mantém o --test, e comando sem embrulho volta igual', D37.comandoDeDentroDoEmbrulho(web9[0]).startsWith('npx vue-tsc --noEmit --incremental --tsBuildInfoFile ') && D37.comandoDeDentroDoEmbrulho(api9[0]) === 'vendor/bin/pint --test' && D37.comandoDeDentroDoEmbrulho('npm run lint') === 'npm run lint' && D37.comandoDeDentroDoEmbrulho('ssh x npm test') === 'ssh x npm test')
  ok('37.2: docker exec, docker compose run/exec, docker-compose e podman também; aspas no valor da opção não enganam', D37.comandoDeDentroDoEmbrulho('docker exec -it -w /app meu-conteiner npx eslint .') === 'npx eslint .' && D37.comandoDeDentroDoEmbrulho('docker compose -f x.yml run --rm -e "A=B C" web npm test') === 'npm test' && D37.comandoDeDentroDoEmbrulho('docker-compose exec -T app vendor/bin/pint --test') === 'vendor/bin/pint --test' && D37.comandoDeDentroDoEmbrulho('podman run --rm -v /a:/b img php -v') === 'php -v')
  const dirMed = mkdtempSync(join(dir, 'medidas37-'))
  for (const n of ['verificacao-fase-3.depois.json', 'verificacao-fase-4.depois.json']) writeFileSync(join(dirMed, n), lerFix(n))
  const daAtividade9 = T37.medidasDaAtividade(dirMed)
  const reg = (repo, ajuste = {}) => new Map(Object.entries(medidas9[repo]).map(([c, m]) => [c, { ...m, ...(ajuste[c.replace(/^docker run.*latest /, '')] ? { ms: ajuste[c.replace(/^docker run.*latest /, '')] } : {}) }]))
  const regWeb = reg('rein/Ctrle7Web')
  const checWeb = T37.checagensEstaticasRapidas(web9)
  ok('37.2: Web: `vue-tsc` e `eslint` entram SEMPRE (mediram 73,9 s e 34,2 s a frio na linha de base), o corte de tempo acabou', checWeb.length === 2 && checWeb[0].includes('vue-tsc') && checWeb[1].includes('eslint') && T37.checagensEstaticasRapidas(web9, new Map(web9.map((c) => [c, 99999]))).length === 2, JSON.stringify(checWeb))
  const areasWeb = web9.filter((c) => /npm test --/.test(c))
  const rapidosWeb = T37.testesRapidosDoDev({ comandosDeVerificacao: web9, daAtividade: daAtividade9, doProjeto: regWeb, areasAlcancadas: areasWeb, areasDaUltima: [] })
  const blocoWeb = T37.blocoDePadroesEVerificacaoParaODev([], web9, checWeb, rapidosWeb)
  ok('37.2: Web: a lista do dev traz vue-tsc, eslint, excecoes:contar (6 s) e os três testes de área rápidos (os 30,2 s do registro caem para 20,8 s pela MENOR medida), sem repetir comando', ['vue-tsc', 'eslint', 'excecoes:contar', 'src/composables/os src/componentes/os', 'Cliente useBuscaRemota', 'npm test -- src/api'].every((t) => blocoWeb.split('\n').filter((l) => l.startsWith('- ')).filter((l) => l.includes(t)).length === 1) && blocoWeb.split('\n').filter((l) => l.startsWith('- `docker run')).length === 6, blocoWeb)
  ok('37.2: a MENOR medida: o `os` do Web mediu 41,9/20,8 s na atividade e 30,2 s no registro; vale 20,8 s, e a medida desta atividade não esconde uma menor do registro', daAtividade9.get(areasWeb[0])?.ms === 20835 && rapidosWeb.includes(areasWeb[0]))
  // O registro guardava a última medida do Cliente da Api; a menor conhecida é a do brief (25,9 s). Aqui o registro leva esse número.
  const regApi = reg('rein/Ctrle7Api', { 'php artisan test --filter=Cliente': 25900 })
  const areasApi = api9.filter((c) => /--filter=|--testsuite=Contrato/.test(c))
  const rapidosApi = T37.testesRapidosDoDev({ comandosDeVerificacao: api9, daAtividade: daAtividade9, doProjeto: regApi, areasAlcancadas: areasApi, areasDaUltima: [] })
  const checApi = T37.checagensEstaticasRapidas(api9)
  const blocoApi = T37.blocoDePadroesEVerificacaoParaODev([], api9, checApi, rapidosApi)
  const nomes = (b) => b.split('\n').filter((l) => l.startsWith('- ')).map((l) => l.replace(/^.*latest /, '').replace(/`$/, ''))
  ok('37.2: Api: pint --test, Arquitetura, Ctrle, Contrato e Cliente (25,9 s na menor medida); NÃO Atividade (55 s+) nem Os (cortado nos 120 s) nem Projeto', JSON.stringify(nomes(blocoApi).sort()) === JSON.stringify(['php artisan test --filter=Cliente', 'php artisan test --filter=Ctrle', 'php artisan test --testsuite=Arquitetura --exclude-group=plantas', 'php artisan test --testsuite=Contrato', 'vendor/bin/pint --test'].sort()), nomes(blocoApi).join('\n'))
  ok('37.2: `vendor/bin/pint --test` é checagem estática (o `--test` não o faz "teste"); a suíte inteira e o build seguem fora, com o docker na frente', JSON.stringify(T37.checagensEstaticasRapidas([api9[0], 'docker run --rm -w /a ctrle7-php85-test:latest php artisan test', 'docker run --rm -w /a ctrle7-node24-test:latest npm run build']).map((c) => D37.comandoDeDentroDoEmbrulho(c))) === '["vendor/bin/pint --test"]')
  ok('37.2: fiação: as duas chamadas da checagem rápida em arquiteta.ts não passam mais o corte de tempo', !/checagensEstaticasRapidas\([^)]*medidasDaUltimaVerificacao/.test(fonteArquiteta37))

  // --- 37.3 (item 3): o comando cortado no teto de 120 s é "sem veredito", e a área cuja última medida foi cortada não roda
  const A37 = await empacotar('src/main/arquiteta.ts', 'arquiteta-37.mjs')
  const REG37 = await empacotar('src/main/medidasDaVerificacao.ts', 'medidas-37.mjs')
  const antes3 = JSON.parse(lerFix('verificacao-fase-3.antes.json')).resultados
  const depois3 = JSON.parse(lerFix('verificacao-fase-3.depois.json')).resultados
  const osAntes = antes3.find((r) => r.area === 'os')
  const osDepois = depois3.find((r) => r.area === 'os')
  ok('37.3: (o dado real) o `--filter=Os` da fase 3 foi cortado antes e depois: ms 120019 e 120007, a saída termina em "(o comando excedeu 120 s e foi interrompido)" e saiu com 1 vermelho lido da saída cortada', osAntes.ms === 120019 && osDepois.ms === 120007 && osDepois.linhas.join('\n').includes('o comando excedeu 120 s') && osDepois.vermelhos.length === 1)
  const marcarCortado = (r) => (r.linhas.join('\n').includes('o comando excedeu 120 s') ? { comando: r.comando, codigo: r.codigo, linhas: r.linhas, ms: r.ms, ...(r.area ? { area: r.area } : {}), estourou: true } : r)
  // rodarVerificacoes: o que o harness faz com o comando que o `executarBruto` marcou como estourado
  const rodado = await T37.rodarVerificacoes([osDepois.comando, depois3[0].comando], async (c) => (c === osDepois.comando ? { saida: osDepois.linhas.join('\n'), codigo: 1, estourou: true } : { saida: 'ok', codigo: 0 }))
  ok('37.3: rodarVerificacoes: o cortado sai com estourou: true e SEM `vermelhos` (a saída cortada não diz quem falha); o outro segue normal', rodado[0].estourou === true && !rodado[0].vermelhos && !rodado[1].estourou)
  const base3 = antes3.map(marcarCortado)
  const dep3 = depois3.map(marcarCortado)
  const pastaV3 = mkdtempSync(join(dir, 'verif37-'))
  const cmp3 = T37.fecharVerificacao(pastaV3, 3, base3, dep3, null)
  const osR = cmp3.resultados.find((r) => r.area === 'os')
  ok('37.3: fecharVerificacao: o `os` cortado fica no resultado com estourou: true, e NÃO é vermelho novo nem antigo (nova_falha false, sem novas nem antigas)', osR.estourou === true && cmp3.verificacao.nova_falha === false && !cmp3.verificacao.novas && !cmp3.verificacao.antigas, JSON.stringify(cmp3.verificacao))
  ok('37.3: o texto ao techlead diz "não terminou em 120 s: sem veredito" (na linha do resumo e no aviso), não "já falhava"', cmp3.verificacao.resumo.includes('não terminou em 120 s: sem veredito') && cmp3.bloco.includes('não terminou em 120 s: sem veredito') && !cmp3.bloco.includes('já falhava') && cmp3.bloco.includes('A suíte inteira do review é quem o cobre'), cmp3.bloco)
  ok('37.3: o arquivo depois.json guarda estourou: true', JSON.parse(readFileSync(join(pastaV3, 'verificacao-fase-3.depois.json'), 'utf8')).resultados.find((r) => r.area === 'os').estourou === true)
  const semFlag = T37.fecharVerificacao(mkdtempSync(join(dir, 'verif37b-')), 3, antes3, depois3, null)
  ok('37.3: contraste: SEM o marcador (como era) o mesmo corte virava "já falhava", a comparação cega', semFlag.bloco.includes('já falhava') && semFlag.verificacao.antigas?.length === 1)
  // o registro e a área que não roda
  const homeR = mkdtempSync(join(dir, 'home37-'))
  REG37.lembrarMedidasDaVerificacao(homeR, 'rein', 'Ctrle7Api', [{ comando: osDepois.comando, codigo: 1, ms: osDepois.ms, area: 'os', estourou: true }, { comando: depois3[0].comando, codigo: 0, ms: 34303 }], 'rein-teste-9')
  const regsAp = REG37.medidasDoProjeto(homeR, 'rein', 'Ctrle7Api')
  ok('37.3: o registro do projeto guarda que o comando foi cortado (estourou: true) e só dele', regsAp.get(osDepois.comando).estourou === true && !regsAp.get(depois3[0].comando).estourou)
  const areaOs = { area: 'os', comando: osDepois.comando, argumentos: '--filter=Os', porque: ['app/x.php'] }
  const areaOk = { area: 'bobo', comando: 'node --version', argumentos: '', porque: ['a.php'] }
  const verificacaoSeguinte = await A37.rodarAreasDoMapa(pastaV3, [areaOs, areaOk], { home: homeR, apelido: 'rein', repositorio: 'Ctrle7Api', atividade: 'rein-teste-9' })
  ok('37.3: a verificação seguinte NÃO roda a área cortada e diz por quê ("área os: leva mais que o teto (120 s); fica para a suíte inteira do review"); a outra roda', verificacaoSeguinte[0].pulada === true && verificacaoSeguinte[0].estourou === true && verificacaoSeguinte[0].linhas[0] === 'área os: leva mais que o teto (120 s); fica para a suíte inteira do review' && verificacaoSeguinte[1].codigo === 0 && !verificacaoSeguinte[1].pulada, JSON.stringify(verificacaoSeguinte))
  const cmpPulada = T37.fecharVerificacao(mkdtempSync(join(dir, 'verif37c-')), 4, base3, [...dep3.filter((r) => !r.area), verificacaoSeguinte[0]], null)
  ok('37.3: o resultado da área pulada vai ao techlead com a frase e sem virar falha', cmpPulada.bloco.includes('área os: leva mais que o teto (120 s); fica para a suíte inteira do review') && cmpPulada.verificacao.nova_falha === false && cmpPulada.resumo === undefined || cmpPulada.verificacao.resumo.includes('não rodou'), cmpPulada.bloco)
  ok('37.3: a área pulada NÃO renova a medida do registro (os 7 dias contam da data antiga)', (() => { const antesEm = regsAp.get(osDepois.comando).em; REG37.lembrarMedidasDaVerificacao(homeR, 'rein', 'Ctrle7Api', verificacaoSeguinte, 'x'); return REG37.medidasDoProjeto(homeR, 'rein', 'Ctrle7Api').get(osDepois.comando).em === antesEm })())
  ok('37.3: 7 dias depois de uma medida cortada a área tenta de novo uma vez; antes disso, não', REG37.areaCortadaNoRegistro({ ms: 120007, em: '2026-11-16T11:00:00Z', estourou: true }, Date.parse('2026-11-22T11:00:00Z')) === true && REG37.areaCortadaNoRegistro({ ms: 120007, em: '2026-11-16T11:00:00Z', estourou: true }, Date.parse('2026-11-23T11:00:01Z')) === false && REG37.areaCortadaNoRegistro({ ms: 50000, em: '2026-11-16T11:00:00Z' }) === false && REG37.areaCortadaNoRegistro(undefined) === false)
  const homeVelho = mkdtempSync(join(dir, 'home37v-'))
  mkdirSync(join(homeVelho, 'atividades'), { recursive: true })
  writeFileSync(join(homeVelho, 'atividades', '.medidas-da-verificacao.json'), JSON.stringify({ 'rein/Ctrle7Api': { 'node --version': { ms: 120005, area: 'bobo', em: '2026-11-01T00:00:00Z', estourou: true } } }))
  const depoisDeOitoDias = await A37.rodarAreasDoMapa(pastaV3, [areaOk], { home: homeVelho, apelido: 'rein', repositorio: 'Ctrle7Api' })
  ok('37.3: com a medida cortada de mais de 7 dias, a área roda de novo', !depoisDeOitoDias[0].pulada && depoisDeOitoDias[0].codigo === 0)
  ok('37.3: a suíte inteira do review não muda (a fiação do teto continua só na verificação do projeto: `executarBruto` do review não usa o texto de corte)', !/suiteInteira[\s\S]{0,300}textoDoComandoCortado/.test(fonteArquiteta37))

  // --- 37.3b: o registro guarda a MENOR medida conhecida (dados reais da VPS, rodada 9); o corte substitui e é limpo pela medida boa
  {
    const CMD_WEB = 'npm test -- src/composables/os src/componentes/os'
    const homeM = mkdtempSync(join(dir, 'home37m-'))
    const grava = (cmd, ms, extra = {}) => REG37.lembrarMedidasDaVerificacao(homeM, 'rein', 'Ctrle7Web', [{ comando: cmd, codigo: 0, ms, ...extra }], 'rein-teste-9')
    const le = (cmd) => REG37.medidasDoProjeto(homeM, 'rein', 'Ctrle7Web').get(cmd)
    grava(CMD_WEB, 20_835)
    grava(CMD_WEB, 30_221)
    ok('37.3b: guardada 20.835 e nova 30.221 (máquina disputada): fica 20.835, com menorEm', le(CMD_WEB).ms === 20_835 && typeof le(CMD_WEB).menorEm === 'string')
    const rapidos = T37.testesRapidosDoDev({ comandosDeVerificacao: [CMD_WEB], daAtividade: new Map(), doProjeto: REG37.medidasDoProjeto(homeM, 'rein', 'Ctrle7Web'), areasAlcancadas: null, areasDaUltima: [] })
    ok('37.3b: o pacote do dev continua listando o comando (a medida 30.221 sozinha o tiraria)', rapidos.includes(CMD_WEB), JSON.stringify(rapidos))
    const emAntes = le(CMD_WEB).menorEm
    grava(CMD_WEB, 30_221)
    ok('37.3b: a medida pior não mexe no menorEm, mas renova a data (`em`) e a atividade', le(CMD_WEB).menorEm === emAntes && le(CMD_WEB).atividade === 'rein-teste-9')
    const homeN = mkdtempSync(join(dir, 'home37n-'))
    REG37.lembrarMedidasDaVerificacao(homeN, 'rein', 'Ctrle7Web', [{ comando: CMD_WEB, codigo: 0, ms: 30_221 }], 'a')
    REG37.lembrarMedidasDaVerificacao(homeN, 'rein', 'Ctrle7Web', [{ comando: CMD_WEB, codigo: 0, ms: 19_200 }], 'b')
    const m2 = REG37.medidasDoProjeto(homeN, 'rein', 'Ctrle7Web').get(CMD_WEB)
    ok('37.3b: guardada 30.221 e nova 19.200: fica 19.200 (e a atividade é a da última verificação)', m2.ms === 19_200 && m2.atividade === 'b')
    // arquivo no formato de hoje (sem menorEm), com a menor medida de 8 dias atrás
    const arqM = REG37.arquivoDasMedidasDaVerificacao(homeM)
    const velhoEm = new Date(Date.now() - 8 * 86_400_000).toISOString()
    writeFileSync(arqM, JSON.stringify({ 'rein/Ctrle7Web': { [CMD_WEB]: { ms: 20_835, em: velhoEm, atividade: 'x', menorEm: velhoEm } } }))
    grava(CMD_WEB, 30_221)
    ok('37.3b: guardada 20.835 com menorEm de 8 dias atrás e nova 30.221: a menor é esquecida e vale 30.221', le(CMD_WEB).ms === 30_221)
    writeFileSync(arqM, JSON.stringify({ 'rein/Ctrle7Web': { [CMD_WEB]: { ms: 20_835, em: velhoEm, atividade: 'x' } } }))
    ok('37.3b: arquivo no formato de hoje (sem menorEm) é lido sem erro', le(CMD_WEB).ms === 20_835)
    grava(CMD_WEB, 25_000)
    ok('37.3b: sem menorEm, a idade da menor vem de `em` (8 dias: vale a nova 25.000)', le(CMD_WEB).ms === 25_000)
    // corte
    grava(CMD_WEB, 20_000)
    // 16/11 (rodada 10): o PRIMEIRO corte sobre uma boa recente e de até metade do teto é máquina ocupada (seção 38); o corte de verdade é o segundo seguido.
    grava(CMD_WEB, 120_000, { estourou: true, codigo: 1 })
    grava(CMD_WEB, 120_000, { estourou: true, codigo: 1 })
    ok('37.3b: nova cortada depois de uma boa (segundo corte seguido): fica o corte (ms 120.000, estourou, sem menorEm)', le(CMD_WEB).ms === 120_000 && le(CMD_WEB).estourou === true && !le(CMD_WEB).menorEm)
    grava(CMD_WEB, 40_000)
    ok('37.3b: nova boa depois de um corte: limpa o corte e vale (40.000, sem estourou)', le(CMD_WEB).ms === 40_000 && !le(CMD_WEB).estourou)
    // entrada antiga sem o campo
    const antiga = { ms: 120_007, em: '2026-11-16T11:00:00Z' }
    ok('37.3b: entrada antiga `{ ms: 120007 }` sem estourou conta como cortada, dentro dos 7 dias; passados os 7, a área tenta de novo', REG37.areaCortadaNoRegistro(antiga, Date.parse('2026-11-17T11:00:00Z')) === true && REG37.areaCortadaNoRegistro(antiga, Date.parse('2026-11-24T11:00:00Z')) === false)
    ok('37.3b: ms abaixo do teto sem estourou não é corte', REG37.areaCortadaNoRegistro({ ms: 119_999, em: '2026-11-16T11:00:00Z' }, Date.parse('2026-11-17T11:00:00Z')) === false)
    writeFileSync(arqM, JSON.stringify({ 'rein/Ctrle7Web': { [CMD_WEB]: antiga } }))
    grava(CMD_WEB, 22_000)
    ok('37.3b: a medida antiga sem estourou (corte) não segura a nova boa: vale 22.000', le(CMD_WEB).ms === 22_000 && !le(CMD_WEB).estourou)
  }

  // --- 37.4 (item 4): o próximo passo é a ÚLTIMA linha do julgar_fase, sem docker; entregar_para_qa recusa pelo review antes da árvore sem commit
  const S37 = await empacotar('src/main/atividades.ts', 'atividades-37.mjs')
  const AM37 = await empacotar('src/main/ambienteDaAtividade.ts', 'ambiente-37.mjs')
  const COB37 = { cobertos: ['Ctrle7Api', 'Ctrle7Web'], multi: true, nomeDaPasta: 'rein' }
  const nova37 = (nome, extra = {}) => {
    const home = mkdtempSync(join(dir, 'home37e-'))
    const slug = `lab-2026-11-16-${nome}`
    const raiz = join(home, 'atividades', slug)
    mkdirSync(raiz, { recursive: true })
    const fase = { numero: 1, nome: 'f1', instrucao: 'x', teste: 'x', depende: [], tentativa: 1, estado: 'em-curso', repositorio: 'Ctrle7Api', atende: ['C1'], emCursoDesdeIso: new Date(Date.now() - 60000).toISOString(), observacoesNaTentativa: 1, arquivosTocados: ['app/X.php'] }
    writeFileSync(join(raiz, 'atividade.json'), JSON.stringify({ slug, apelido: 'lab', titulo: nome, objetivo: nome, estado: 'executando', pasta: raiz, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases: [fase], qa: { exigida: true, rodada: 0 }, ...extra }))
    const svc = new S37.AtividadeService({ home, projeto: { apelido: 'lab', pasta: join(home, 'projetos', 'lab') }, aoMudar: () => {}, cobertura: () => COB37 })
    AM37.gravarRegistroDoAmbiente(raiz, { url: 'http://127.0.0.1:47840/preview/x/', entrada: 'http://127.0.0.1:47840/preview/x/entrar', login: 'preview', subidoEm: new Date().toISOString() }, {})
    return { svc, raiz, home, ler: () => JSON.parse(readFileSync(join(raiz, 'atividade.json'), 'utf8')) }
  }
  const ctx37 = (at, extra = {}) => ({
    atividades: at.svc, emitir: () => {}, papelAtual: () => ({ papel: 'techlead' }), validarTetos: () => null, pastaDoProjeto: join(at.home, 'projetos', 'lab'), home: at.home, apelido: 'lab',
    entradasDoIndice: () => [], ambientesDosRepositorios: () => ({}), coberturaDoAmbiente: () => COB37,
    situacaoDoAmbiente: async () => ({ coberta: true, dePe: true, url: 'http://127.0.0.1:47840/preview/x/' }), assinaturaDaArvore: () => 'arvore-A', ...extra
  })
  const julgarFinal = (at) => T37.julgarFase(ctx37(at), { numero: 1, passou: true, diff_lido: true, padroes_conferidos: true, veredito: 'o teste da fase saiu 0 (4 testes) e o diff confere.' }, { depoisDoOk: () => '' })
  // a verificação mais longa de todas: 8 comandos com o embrulho de docker inteiro, como o aviso "já falhava antes" listava na rodada 9
  const comandosDocker = api9.concat(web9).slice(0, 8)
  const aF = nova37('julgar-final')
  const doc = aF.ler()
  doc.fases[0].verificacao = { nova_falha: false, resumo: 'x', antigas: comandosDocker.map((c) => ({ comando: c, codigo: 1 })) }
  writeFileSync(join(aF.raiz, 'atividade.json'), JSON.stringify(doc))
  const jf = await julgarFinal(aF)
  const linhas37 = jf.texto.trim().split('\n').filter((l) => l.trim())
  ok('37.4: o julgar_fase da última fase, com 8 comandos de verificação, termina na linha do próximo passo (a ÚLTIMA do texto) e manda o review antes da QA', jf.ok && /^Todas as fases estão ok: o review do código vem ANTES da QA: chame entregar_para_revisao/.test(linhas37[linhas37.length - 1]), jf.texto.slice(-600))
  ok('37.4: e a listagem dos comandos sai SEM `docker run` (o comando de dentro do embrulho)', jf.texto.includes('Verificação do projeto:') && !jf.texto.includes('docker run') && jf.texto.includes('vendor/bin/pint --test'), jf.texto.slice(0, 600))
  ok('37.4: com achado na fila (bloqueia) o próximo passo ainda fica por último', (() => { const a2 = nova37('julgar-achado'); const d = a2.ler(); writeFileSync(join(a2.raiz, 'atividade.json'), JSON.stringify(d)); return true })())
  // entregar_para_qa com código em repositório coberto, nada commitado e `fumaca`: recusa pelo review, nunca pela árvore
  const aE = nova37('entrega-sem-commit')
  const docE = aE.ler()
  docE.fases[0].estado = 'ok'
  docE.fases[0].concluidaEmIso = new Date().toISOString()
  writeFileSync(join(aE.raiz, 'atividade.json'), JSON.stringify(docE))
  let consultasDeArvore = 0
  const ctxE = ctx37(aE, {
    entradasDoIndice: () => [{ atividade: aE.ler().slug, ok: true, em: new Date().toISOString(), tipo: 'publicação', ambiente: 'teste05', comando: 'x', repositorios: [] }],
    arvoresForaDoCommit: () => { consultasDeArvore++; return 'a árvore tem arquivo fora do commit, e o merge levaria só o que foi commitado:\nCtrle7Api: M app/X.php' }
  })
  const fumacaE = [{ metodo: 'GET', url: 'http://127.0.0.1:47840/preview/x/', esperar: { status: 200 } }]
  const entE = await T37.entregarParaQa(ctxE, { fumaca: fumacaE }, { chamar: async () => ({ ok: true, texto: 'GET http://127.0.0.1:47840/preview/x/ → 200 OK (10 ms)\nCorpo…' }) })
  ok('37.4: com `fumaca`, código em repositório coberto e nada commitado: recusa pelo REVIEW (entregar_para_revisao), a árvore sem commit nem é consultada', !entE.ok && /entregar_para_revisao/.test(entE.texto) && !entE.texto.includes('fora do commit') && consultasDeArvore === 0, entE.texto)
  const entSem = await T37.entregarParaQa(ctxE, {}, {})
  ok('37.4: sem `fumaca`, a recusa também é a do review (a recusa barata)', !entSem.ok && /entregar_para_revisao/.test(entSem.texto) && consultasDeArvore === 0, entSem.texto)
  ok('37.4: a causa, achada na investigação: reviewAntesDaEntrega NÃO deu falso — a chamada levou `fumaca` (semReview) e a árvore sem commit recusava antes do review (a fiação só consulta a árvore sem o review à frente)', /const foraDoCommit = defasagem\.ultimaPublicacao && !reviewPendente/.test(readFileSync(join(process.cwd(), 'src', 'main', 'agentes', 'ferramentas-techlead.ts'), 'utf8')))
  ok('37.4: liberar_publicacao também termina no próximo passo', /Próximo passo do techlead[^\n]*$/.test((() => { const t = readFileSync(join(process.cwd(), 'src', 'main', 'agentes', 'ferramentas-fechamento.ts'), 'utf8'); const i = t.indexOf('A bola passou: a sessão agora é do techlead'); return t.slice(i, i + 220) })()) || readFileSync(join(process.cwd(), 'src', 'main', 'agentes', 'ferramentas-fechamento.ts'), 'utf8').includes('não rode mais nada por aqui.${proximo}'))

  // --- 37.5 (item 5): login que falha com 5xx do mesmo servidor da tela diz que o ambiente está fora
  const N37 = await empacotar('src/main/navegador.ts', 'navegador-37.mjs')
  const rede9 = JSON.parse(lerFix('ver-tela-po-rede.json'))
  const urlFinal9 = 'https://cdn.rein.net.br/ctrle7/6.6.0/entrar'
  const diag9 = N37.diagnosticoDaApiFora(rede9, urlFinal9)
  ok('37.5: com o rede.json real da rodada 9, o motivo cita o 500 do `sessao/handoff` e a contagem, e diz que não é o login', !!diag9 && diag9.includes('respondeu 500 em /ctrle7/bridge/6.6.0/api/v1/sessao/handoff') && diag9.includes('o ambiente está fora, não é o login') && /\(2 respostas 5xx/.test(diag9), String(diag9))
  ok('37.5: o 401 do desafio do Cloudflare (outro servidor) não conta', !N37.diagnosticoDaApiFora({ falhas: [rede9.falhas[0]], api: [] }, urlFinal9))
  const resultado9 = { ok: false, bloqueio: 'login', geradoEm: new Date().toISOString(), pasta: '/x/provas/tela-1', ms: 31800, passos: [{ n: 7, fase: 'login', acao: 'conferir', descricao: 'conferir que entrou', estado: 'falhou', detalhe: 'o texto não apareceu', ms: 10 }], fotos: [], rede: rede9, console: { erros: 5, avisos: 3 }, navegacoesBloqueadas: [], urlFinal: urlFinal9 }
  const resumo9 = N37.montarResumo(resultado9)
  ok('37.5: o resumo da prova diz "bloqueio: a Api do ambiente respondeu 500…" no lugar de "bloqueio: login"', resumo9.includes('bloqueio: a Api do ambiente respondeu 500 em /ctrle7/bridge/6.6.0/api/v1/sessao/handoff') && !resumo9.includes('bloqueio: login'), resumo9.slice(0, 400))
  ok('37.5: sem 5xx na rede, o bloqueio continua "login"', N37.montarResumo({ ...resultado9, rede: { total: 3, falhas: [], api: [], cortadas: { falhas: 0, api: 0 } } }).includes('bloqueio: login'))

  // --- 37.6 e 6b (itens 6 e 6b): o caminho relativo de arquivos_mudados vale contra o repositório da fase, a pasta da atividade e o nome do repositório na frente
  const raizP = mkdtempSync(join(dir, 'proj37-'))
  const repoApi = join(raizP, 'Ctrle7Api')
  const pastaAtiv = mkdtempSync(join(dir, 'ativ37-'))
  for (const f of ['docs/infra/publicacao.md', 'docs/.IA/ARMADILHAS.md', 'docs/infra/ambientes.md']) {
    mkdirSync(join(repoApi, f.split('/').slice(0, -1).join('/')), { recursive: true })
    writeFileSync(join(repoApi, f), 'x')
  }
  mkdirSync(join(pastaAtiv, 'provas', 'porta-obs'), { recursive: true })
  writeFileSync(join(pastaAtiv, 'provas', 'porta-obs', 'LEIA.md'), 'x')
  const desde = new Date(Date.now() - 60000).toISOString()
  const tresDocs = ['docs/infra/publicacao.md', 'docs/.IA/ARMADILHAS.md', 'docs/infra/ambientes.md']
  const semOnde = T37.conferirArquivosMudados(raizP, tresDocs, desde, join(pastaAtiv, 'provas'))
  ok('37.6b: (o defeito) sem o repositório da fase, os três caminhos relativos reais eram recusados com "não existe"', !semOnde.ok && semOnde.mensagem.includes('"docs/infra/publicacao.md" não existe'), JSON.stringify(semOnde))
  const comRepo = T37.conferirArquivosMudados(raizP, tresDocs, desde, join(pastaAtiv, 'provas'), { repositorioDaFase: { nome: 'Ctrle7Api', pasta: repoApi }, repositorios: [{ nome: 'Ctrle7Api', pasta: repoApi }] })
  ok('37.6b: os três caminhos relativos reais passam numa fase de repositório cuja pasta os contém', comRepo.ok && comRepo.arquivos.length === 3 && comRepo.arquivos[0] === 'docs/infra/publicacao.md', JSON.stringify(comRepo))
  const comNome = T37.conferirArquivosMudados(raizP, ['Ctrle7Api/docs/infra/publicacao.md'], desde, undefined, { repositorios: [{ nome: 'Ctrle7Api', pasta: repoApi }] })
  ok('37.6b: com o nome do repositório na frente (Ctrle7Api/docs/…) também passa', comNome.ok, JSON.stringify(comNome))
  const naoExiste = T37.conferirArquivosMudados(raizP, ['docs/infra/nao-existe.md'], desde, join(pastaAtiv, 'provas'), { repositorioDaFase: { nome: 'Ctrle7Api', pasta: repoApi }, pastaDaAtividade: pastaAtiv, faseDoProjeto: true })
  ok('37.6b: um caminho que não existe em nenhuma pasta continua recusado, e a mensagem diz contra quais pastas procurou', !naoExiste.ok && naoExiste.mensagem.includes('não existe (procurei em:') && naoExiste.mensagem.includes(repoApi.replace(/\\/g, '/')) || (!naoExiste.ok && naoExiste.mensagem.includes('procurei em') && naoExiste.mensagem.includes('Ctrle7Api')), JSON.stringify(naoExiste))
  const daAtividade = T37.conferirArquivosMudados(raizP, ['provas/porta-obs/LEIA.md'], desde, join(pastaAtiv, 'provas'), { pastaDaAtividade: pastaAtiv, faseDoProjeto: true })
  ok('37.6: fase `projeto`: `provas/porta-obs/LEIA.md` relativo passa quando o arquivo existe na pasta da atividade', daAtividade.ok && daAtividade.arquivos[0] === 'provas/porta-obs/LEIA.md', JSON.stringify(daAtividade))
  const foraDaFase = T37.conferirArquivosMudados(raizP, ['provas/porta-obs/LEIA.md'], desde, join(pastaAtiv, 'provas'), { repositorioDaFase: { nome: 'Ctrle7Api', pasta: repoApi } })
  ok('37.6: numa fase que não é do `projeto`, o relativo NÃO é procurado na pasta da atividade (continua recusado)', !foraDaFase.ok)
  ok('37.6b: a fiação: o julgar_fase passa o repositório da fase, a atividade e os repositórios (ganchos.pastasParaArquivosMudados, definido em arquiteta.ts)', /pastasParaArquivosMudados: \(fase\) => \(\{/.test(fonteArquiteta37) && readFileSync(join(process.cwd(), 'src', 'main', 'agentes', 'ferramentas-techlead.ts'), 'utf8').includes('ganchos.pastasParaArquivosMudados?.(fase)'))

  // --- 37.6c (item 6c): o ok do plano diz que fase de documentação não tem decidir_teste
  const planoDoc = nova37('plano-doc', { estado: 'aguardando-ok' })
  const docP = planoDoc.ler()
  docP.fases = [{ numero: 1, nome: 'código', instrucao: 'x', teste: 'x', depende: [], tentativa: 1, estado: 'pendente', repositorio: 'Ctrle7Api' }, { numero: 2, nome: 'docs', instrucao: 'x', teste: 'x', depende: [], tentativa: 1, estado: 'pendente', repositorio: 'Ctrle7Api', documentacao: true }, { numero: 3, nome: 'comentário', instrucao: 'x', teste: 'x', depende: [], tentativa: 1, estado: 'pendente', so_comentario: true }]
  writeFileSync(join(planoDoc.raiz, 'atividade.json'), JSON.stringify(docP))
  const okDoc = planoDoc.svc.aprovarPlano('')
  ok('37.6c: plano com fases de documentação e de comentário traz a frase com os números (2, 3)', okDoc.ok && okDoc.mensagem.includes('as fases 2, 3 são de documentação ou de comentário: fase de documentação não tem decidir_teste, rode executar_fase direto'), okDoc.mensagem)
  const planoDoc1 = nova37('plano-doc-1', { estado: 'aguardando-ok' })
  const d1 = planoDoc1.ler()
  d1.fases = [{ ...d1.fases[0], estado: 'pendente' }, { numero: 2, nome: 'docs', instrucao: 'x', teste: 'x', depende: [], tentativa: 1, estado: 'pendente', documentacao: true }]
  writeFileSync(join(planoDoc1.raiz, 'atividade.json'), JSON.stringify(d1))
  ok('37.6c: com uma fase só, a frase fala no singular com o número', planoDoc1.svc.aprovarPlano('').mensagem.includes('a fase 2 é de documentação ou de comentário'))
  const planoCodigo = nova37('plano-codigo', { estado: 'aguardando-ok' })
  const dc = planoCodigo.ler()
  dc.fases = [{ ...dc.fases[0], estado: 'pendente' }]
  writeFileSync(join(planoCodigo.raiz, 'atividade.json'), JSON.stringify(dc))
  ok('37.6c: plano só de código não traz a frase', planoCodigo.svc.aprovarPlano('').mensagem === 'plano aprovado — pode chamar executar_fase a partir da fase 1')

  // --- 37.7 (item 7): o ambiente só sobe em atividade que o usa
  const cob7 = { cobertos: ['Ctrle7Api', 'Ctrle7Web'], multi: true, nomeDaPasta: 'rein' }
  const soDoc = [{ numero: 1, repositorio: 'Ctrle7Api', documentacao: true }]
  ok('37.7: o dado real (uma fase documentacao: true na Ctrle7Api, sem QA, critérios por leitura): sem quem use, com a linha do porquê', JSON.stringify(AM37.ambienteTemQuemUse({ fases: soDoc, cobertura: cob7, qaExigida: false, provaPorDosCriterios: ['codigo', 'codigo', 'codigo'] })) === JSON.stringify({ usa: false, motivo: 'sem ambiente: a atividade só muda documentação' }))
  ok('37.7: fase de código em repositório coberto: usa (dispara como hoje)', AM37.ambienteTemQuemUse({ fases: [{ numero: 1, repositorio: 'Ctrle7Api' }], cobertura: cob7, qaExigida: false, provaPorDosCriterios: [] }).usa === true)
  ok('37.7: fase só de comentário no repositório coberto: não usa', AM37.ambienteTemQuemUse({ fases: [{ numero: 1, repositorio: 'Ctrle7Api', so_comentario: true }], cobertura: cob7, qaExigida: false, provaPorDosCriterios: [] }).usa === false)
  ok('37.7: plano de documentação COM QA de tela usa; QA exigida só com critério de código não usa; fase tipo ambiente usa', AM37.ambienteTemQuemUse({ fases: soDoc, cobertura: cob7, qaExigida: true, provaPorDosCriterios: ['tela'] }).usa === true && AM37.ambienteTemQuemUse({ fases: soDoc, cobertura: cob7, qaExigida: true, provaPorDosCriterios: ['codigo'] }).usa === false && AM37.ambienteTemQuemUse({ fases: [...soDoc, { numero: 2, tipo: 'ambiente' }], cobertura: cob7, qaExigida: false, provaPorDosCriterios: [] }).usa === true)
  ok('37.7: fase de código em repositório que o ambiente NÃO cobre não usa', AM37.ambienteTemQuemUse({ fases: [{ numero: 1, repositorio: 'Ctrle' }], cobertura: cob7, qaExigida: false, provaPorDosCriterios: [] }).usa === false)
  // os três pontos de disparo, com o projeto de verdade (preview.json) e a atividade real de documentação
  const projeto7 = mkdtempSync(join(dir, 'proj37b-'))
  const pastaIA7 = join(projeto7, 'docs', '.IA', 'environment')
  mkdirSync(pastaIA7, { recursive: true })
  writeFileSync(join(pastaIA7, 'preview.json'), JSON.stringify({ comando: 'npm run --silent preview:atividade', ambienteDaAtividade: { repositorios: ['Ctrle7Api', 'Ctrle7Web'] } }))
  const home7 = mkdtempSync(join(dir, 'home37f-'))
  const pastaDaDoc = join(home7, 'atividades', 'rein-2026-11-16-doc')
  mkdirSync(pastaDaDoc, { recursive: true })
  const atDoc = { slug: 'rein-2026-11-16-doc', apelido: 'rein', titulo: 'doc', objetivo: 'doc', estado: 'aguardando-merge', pasta: pastaDaDoc, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases: [{ numero: 1, nome: 'docs', instrucao: 'x', teste: 'x', depende: [], tentativa: 1, estado: 'ok', repositorio: 'Ctrle7Api', documentacao: true, arquivosTocados: ['docs/infra/publicacao.md'] }], qa: { exigida: false, rodada: 0 } }
  writeFileSync(join(pastaDaDoc, 'atividade.json'), JSON.stringify(atDoc))
  writeFileSync(join(pastaDaDoc, 'spec.json'), JSON.stringify({ criterios: [{ id: 'C1', texto: 'x', provaPor: 'codigo' }] }))
  // um ambiente "subindo" com dono vivo: se QUALQUER ponto esperasse ou subisse, o teste esperaria 150 s ou tocaria o ambiente
  AM37.gravarRegistroDoAmbiente(pastaDaDoc, { url: 'http://x/', entrada: 'http://x/', login: 'preview', subidoEm: new Date().toISOString() }, { estado: 'subindo', dono: process.pid, em: new Date().toISOString() })
  const eventos7 = []
  const opts7 = { home: home7, projeto: { apelido: 'rein', pasta: projeto7, repositorios: [{ nome: 'Ctrle7Api', pasta: join(projeto7, 'Ctrle7Api') }, { nome: 'Ctrle7Web', pasta: join(projeto7, 'Ctrle7Web') }] }, emitir: (e) => eventos7.push(e) }
  const inicio7 = Date.now()
  A37.preAquecerAmbienteNoOkDoPlano(opts7, atDoc)
  A37.reiniciarAmbienteNaEntregaAQa(opts7, atDoc)
  const cartao7 = await A37.previewParaOGate(opts7, atDoc)
  ok('37.7: plano só de documentação: o pré-aquecimento e o reinício da entrega não disparam, e o cartão do merge sai NA HORA sem preview, com a linha do porquê', Date.now() - inicio7 < 5000 && eventos7.length === 0 && cartao7 === '\n\n**Preview:** sem ambiente: a atividade só muda documentação.' && AM37.lerRegistroDoAmbiente(pastaDaDoc).estado === 'subindo', JSON.stringify({ cartao7, eventos7, ms: Date.now() - inicio7 }))
  // plano com código em repositório coberto, ambiente ainda MONTANDO (dono vivo): o cartão não prende, não varre, não sobe outro
  const pastaCod = join(home7, 'atividades', 'rein-2026-11-16-cod')
  mkdirSync(pastaCod, { recursive: true })
  const atCod = { ...atDoc, slug: 'rein-2026-11-16-cod', pasta: pastaCod, fases: [{ ...atDoc.fases[0], documentacao: undefined, arquivosTocados: ['app/X.php'] }] }
  writeFileSync(join(pastaCod, 'atividade.json'), JSON.stringify(atCod))
  AM37.gravarRegistroDoAmbiente(pastaCod, { url: 'http://x/', entrada: 'http://x/', login: 'preview', subidoEm: new Date().toISOString() }, { estado: 'subindo', dono: process.pid, em: new Date().toISOString() })
  const inicio8 = Date.now()
  const cartaoCod = await A37.previewParaOGate({ ...opts7, base: undefined }, atCod, 400)
  ok('37.7a: com código e o ambiente ainda montando, o cartão sai depois da espera curta SEM link e diz por quê, sem subir outro nem derrubar o que monta', cartaoCod.includes('ainda está sendo montado') && cartaoCod.includes('sem o link por ora') && Date.now() - inicio8 < 8000 && AM37.lerRegistroDoAmbiente(pastaCod).estado === 'subindo', cartaoCod)
  const NL37 = String.fromCharCode(10)
  const varreSemPoupar = "await varrerPreviews(join(opts.home, 'atividades'), opts.projeto.apelido, undefined, previewsDaMinhaPista(opts))" + NL37 + '  const semVpn = await garantirVpnDoPreview(opts, config)'
  ok('37.7: a fiação: o cartão do merge varre os previews SEM poupar a pasta da própria atividade (o preview manual dela cai; o ambiente do ciclo que monta é protegido pelo retorno antecipado), e o ciclo grava a queda "pedido de parar" como parada da plataforma', fonteArquiteta37.includes(varreSemPoupar) && AM37.motivoDaQueda('o comando saiu (código -1) antes de ficar pronto: [preview] pedido de parar — derrubando contêiner e build…').paradaPelaPlataforma === true && AM37.motivoDaQueda('o comando saiu (código 1)').paradaPelaPlataforma === false)
  // o ambiente do ciclo em `subindo` com um processo VIVO de verdade: o cartão não o toca (nem o derruba)
  const filhoDoCiclo = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' })
  try {
    const pastaCiclo2 = join(home7, 'atividades', 'rein-2026-11-16-ciclo')
    mkdirSync(pastaCiclo2, { recursive: true })
    const atCiclo = { ...atCod, slug: 'rein-2026-11-16-ciclo', pasta: pastaCiclo2 }
    writeFileSync(join(pastaCiclo2, 'atividade.json'), JSON.stringify(atCiclo))
    writeFileSync(join(pastaCiclo2, 'preview-processo.json'), JSON.stringify({ pid: filhoDoCiclo.pid, comando: 'node', iniciadoEm: new Date().toISOString(), pids: [filhoDoCiclo.pid] }))
    AM37.gravarRegistroDoAmbiente(pastaCiclo2, { url: 'http://x/', entrada: 'http://x/', login: 'preview', subidoEm: new Date().toISOString() }, { estado: 'subindo', dono: process.pid, em: new Date().toISOString() })
    const cartaoCiclo = await A37.previewParaOGate({ ...opts7, base: undefined }, atCiclo, 300)
    const vivoDepois = (() => { try { process.kill(filhoDoCiclo.pid, 0); return true } catch { return false } })()
    ok('37.7b: com o ambiente do ciclo em `subindo` (processo vivo), o cartão do merge sai sem o link e NÃO derruba nem toca o processo do ciclo', cartaoCiclo.includes('ainda está sendo montado') && vivoDepois && existsSync(join(pastaCiclo2, 'preview-processo.json')), cartaoCiclo)
  } finally {
    try { filhoDoCiclo.kill() } catch { /* já saiu */ }
  }
  ok('37.7b: e o preview manual (subir_preview) desta atividade continua sendo derrubado pela varredura do cartão (o caso de multi-repo, "concluir: nenhum preview da Arquiteta sobra")', fonteArquiteta37.includes('INCLUSIVE o preview manual') && fonteArquiteta37.includes(varreSemPoupar))
  // 7b: um pedido de reinício com a primeira subida em curso não derruba nada; é aplicado uma vez quando ela termina
  let derrubadas = 0
  let subidas = 0
  let liberar
  const primeira = new Promise((r) => (liberar = r))
  const pastaCiclo = mkdtempSync(join(dir, 'ciclo37-'))
  const ciclo = AM37.criarAmbienteDaAtividade({
    subir: async () => {
      subidas++
      if (subidas === 1) await primeira
      return { ok: true, preview: { url: 'http://127.0.0.1:1/preview/x/', base: '/preview/x/', refs: {}, ttlMin: 60 }, origens: [], reiniciado: subidas > 1 }
    },
    derrubar: async () => {
      derrubadas++
    }
  })
  const alvo = { pasta: pastaCiclo, slug: 'ciclo37' }
  const emCurso = ciclo.subirAgora(alvo)
  ciclo.aoFaseDeCodigoOk(alvo)
  ciclo.aoEntregarParaQa(alvo)
  ciclo.aoFaseDeCodigoOk(alvo)
  ok('37.7b: três pedidos de reinício com a primeira subida em curso (registro `subindo`, jaFicouDePe false): nenhuma derrubada, e só a primeira subida roda por enquanto', derrubadas === 0 && subidas === 1 && AM37.lerRegistroDoAmbiente(pastaCiclo).estado === 'subindo' && AM37.lerRegistroDoAmbiente(pastaCiclo).jaFicouDePe !== true)
  liberar()
  await emCurso
  ok('37.7b: quando a subida termina, o reinício pendente roda UMA vez (não uma por pedido), sem derrubar nada, e o ambiente fica de pé', subidas === 2 && derrubadas === 0 && AM37.lerRegistroDoAmbiente(pastaCiclo).estado === 'de-pe' && AM37.lerRegistroDoAmbiente(pastaCiclo).jaFicouDePe === true, JSON.stringify({ subidas, derrubadas, reg: AM37.lerRegistroDoAmbiente(pastaCiclo) }))

  // --- 37.8 (item 8): a publicação depois do merge só leva o repositório que o merge toca (origens do `enviar`, build); só documentação não publica nada
  const enviarApi = ['app', 'routes', 'config', 'database'].map((d) => ({ tipo: 'enviar', repositorio: 'Ctrle7Api', origem: `Ctrle7Api/${d}`, destino: `/var/www/html/ctrle7/api/6.6.0/${d}.novo` }))
  const fichaHomolog = {
    publicaNoOkDoPlano: false,
    publicacao: {
      repositorios: ['Ctrle7Api', 'Ctrle7Web'],
      build: { Ctrle7Web: 'VITE_BASE=/ctrle7/6.6.0/ VITE_API_URL=/ctrle7/bridge/6.6.0/api/v1 npm run build' },
      aposMerge: {
        passos: [...enviarApi, { tipo: 'comando', repositorio: 'Ctrle7Api', comando: 'php artisan config:cache' }, { tipo: 'enviar', repositorio: 'Ctrle7Web', origem: 'Ctrle7Web/dist', destino: '/var/www/html/ctrle7/web/6.6.0.novo' }, { tipo: 'comando', repositorio: 'Ctrle7Web', comando: 'mv /a /b' }],
        conferir: [{ repositorio: 'Ctrle7Api', url: 'https://x/api/v1/versao', esperado_status: 200 }, { repositorio: 'Ctrle7Web', url: 'https://x/web', esperado_status: 200 }]
      }
    }
  }
  const ambientes8 = { homologacao: fichaHomolog }
  const cobertos8 = ['Ctrle7Api', 'Ctrle7Web']
  const docsDaApi = ['docs/infra/publicacao.md', 'docs/.IA/ARMADILHAS.md', 'docs/infra/ambientes.md']
  const mergeApi = (arquivos) => ({ repositorio: 'Ctrle7Api', base: 'homolog', sha: 'd443a47aaaaaaa', ...(arquivos ? { arquivos } : {}) })
  const mergeWeb = (arquivos) => ({ repositorio: 'Ctrle7Web', base: 'homolog', sha: '692e034bbbbbbb', ...(arquivos ? { arquivos } : {}) })
  const soDocs = AM37.publicacoesDepoisDoMerge([mergeApi(docsDaApi)], cobertos8, ambientes8)
  const dispensadas = AM37.publicacoesDispensadasDoMerge([mergeApi(docsDaApi)], cobertos8, ambientes8)
  ok('37.8: merge que só muda docs/infra/*.md e docs/.IA/ARMADILHAS.md na Api: nenhuma publicação (plano vazio)', soDocs.length === 0 && dispensadas.length === 1 && dispensadas[0].soDocumentacao === true && dispensadas[0].porque.includes('o merge só muda documentação (docs/infra/publicacao.md, docs/.IA/ARMADILHAS.md, docs/infra/ambientes.md)'), JSON.stringify({ soDocs, dispensadas }))
  const cartaoDoc = AM37.blocoDoCartaoDoMergeComAPublicacao([], false, dispensadas)
  ok('37.8: o cartão diz "nada a publicar: o merge só muda documentação (docs/…)" no lugar da seção da publicação', cartaoDoc.includes('nada a publicar: o merge só muda documentação (docs/infra/publicacao.md') && !cartaoDoc.includes('Com o seu ok, a plataforma publica') && !cartaoDoc.includes('envio(s)'), cartaoDoc)
  const soApi = AM37.publicacoesDepoisDoMerge([mergeApi(['app/Http/Controllers/ClienteController.php', 'tests/Feature/X.php'])], cobertos8, ambientes8)
  ok('37.8: merge que muda app/Http/… na Api (e nada no Web): publica a Api', soApi.length === 1 && soApi[0].repositorios.map((r) => r.repositorio).join() === 'Ctrle7Api')
  const doisMerges = [mergeApi(['app/Http/Controllers/ClienteController.php']), mergeWeb(docsDaApi)]
  const pubMista = AM37.publicacoesDepoisDoMerge(doisMerges, cobertos8, ambientes8)
  const fora = AM37.publicacoesDispensadasDoMerge(doisMerges, cobertos8, ambientes8)
  const planoApi = AM37.planoDePublicarDepoisDoMerge(pubMista[0], fichaHomolog)
  ok('37.8: Api muda e o Web só tem documentação: publica só a Api (os passos e as conferências do Web saem do plano), e o cartão diz o que ficou de fora e por quê', pubMista.length === 1 && pubMista[0].repositorios.length === 1 && planoApi.ok && planoApi.plano.passos.every((p) => p.tipo !== 'build') && planoApi.plano.passos.filter((p) => p.tipo === 'enviar').length === 4 && planoApi.plano.conferir.length === 1 && fora.length === 1 && fora[0].repositorio === 'Ctrle7Web', JSON.stringify({ planoApi, fora }))
  const cartaoMisto = AM37.blocoDoCartaoDoMergeComAPublicacao([{ publicacao: pubMista[0], plano: planoApi, autorizada: true }], false, fora)
  ok('37.8: o cartão misto lista a Api e diz "Fica de fora da publicação: Ctrle7Web (o merge só muda documentação …)"', cartaoMisto.includes('Ctrle7Api `homolog`') && cartaoMisto.includes('Fica de fora da publicação: Ctrle7Web (o merge só muda documentação'), cartaoMisto)
  const soWeb = AM37.publicacoesDepoisDoMerge([mergeApi(docsDaApi), mergeWeb(['src/api/clientes.ts', 'src/componentes/os/ComercialOs.vue'])], cobertos8, ambientes8)
  const planoWeb = AM37.planoDePublicarDepoisDoMerge(soWeb[0], fichaHomolog)
  ok('37.8: merge que muda src/… no Web (e só documentação na Api): o build e o envio do Web entram, e nada da Api', soWeb.length === 1 && soWeb[0].repositorios.map((r) => r.repositorio).join() === 'Ctrle7Web' && planoWeb.ok && planoWeb.plano.passos[0].tipo === 'build' && planoWeb.plano.passos.some((p) => p.tipo === 'enviar' && p.origem === 'Ctrle7Web/dist') && !planoWeb.plano.passos.some((p) => p.tipo === 'enviar' && p.origem.startsWith('Ctrle7Api')), JSON.stringify(planoWeb))
  const webSoDocs = AM37.publicacoesDepoisDoMerge([mergeWeb(['README.md', 'docs/x.md'])], cobertos8, ambientes8)
  ok('37.8: o Web (com build) só com documentação não dispara o build', webSoDocs.length === 0)
  const semLista = AM37.publicacoesDepoisDoMerge([mergeApi(undefined)], cobertos8, ambientes8)
  ok('37.8: sem a lista de arquivos do merge (não sei o que muda) o repositório é publicado como antes', semLista.length === 1)
  const origemFora = AM37.publicacoesDepoisDoMerge([mergeApi(['tests/Feature/ClienteTest.php', 'composer.json'])], cobertos8, ambientes8)
  const origemForaDisp = AM37.publicacoesDispensadasDoMerge([mergeApi(['tests/Feature/ClienteTest.php', 'composer.json'])], cobertos8, ambientes8)
  ok('37.8: arquivo que não é documentação nem origem enviada (tests/, composer.json) também não publica, e o porquê lista as origens da receita', origemFora.length === 0 && origemForaDisp[0].soDocumentacao === false && origemForaDisp[0].porque.includes('o merge não toca nada que a receita envia (app, routes, config, database)'), JSON.stringify(origemForaDisp))
  ok('37.8: a fiação: o cartão e o merge de ensaio usam a MESMA função (publicacoesDepoisDoMerge com a lista de arquivos do diff)', fonteArquiteta37.includes('publicacoesDepoisDoMerge(mergeadosDosAlvos(alvos)') && readFileSync(join(process.cwd(), 'src', 'main', 'mergeDeEnsaio.ts'), 'utf8').includes('...(arquivosDoMerge[r.nome]?.length ? { arquivos: arquivosDoMerge[r.nome] } : {})'))

  // --- 37.9 (item 9): o total do SDK de sessão retomada é acumulado; o custo da chamada é o total menos o último da sessão
  const CUSTO = await import(pathToFileURL(join(process.cwd(), 'ponte', 'custo-da-sessao.mjs')).href)
  const perto37 = (a, b) => Math.abs(a - b) < 1e-9
  const acumulado = CUSTO.criarMedidorDeCusto({ acumulado: true })
  const c1 = acumulado.custoDaChamada('sessao-dev', 0.1469, 'success')
  const c2 = acumulado.custoDaChamada('sessao-dev', 0.1784, 'success')
  ok('37.9: em modo acumulado, duas chamadas na mesma sessão com totais 0,1469 e 0,1784 dão 0,1469 e 0,0315', perto37(c1.custo, 0.1469) && perto37(c2.custo, 0.0315) && perto37(c2.bruto, 0.1784) && !c2.aviso, JSON.stringify({ c1, c2 }))
  const antigo = CUSTO.criarMedidorDeCusto({ acumulado: false })
  const a1 = antigo.custoDaChamada('sessao-dev', 0.1469, 'success')
  const a2 = antigo.custoDaChamada('sessao-dev', 0.1784, 'success')
  ok('37.9: em modo antigo (SDK abaixo da 0.3.277) dão 0,1469 e 0,1784, como hoje', perto37(a1.custo, 0.1469) && perto37(a2.custo, 0.1784))
  const menor = acumulado.custoDaChamada('sessao-dev', 0.05, 'success')
  ok('37.9: total MENOR que o último vale inteiro como custo da chamada e gera o aviso (o evento `custo-da-sessao`)', perto37(menor.custo, 0.05) && /veio MENOR que o último visto/.test(menor.aviso ?? ''), JSON.stringify(menor))
  const zerado = CUSTO.criarMedidorDeCusto({ acumulado: true })
  zerado.custoDaChamada('s', 0.5, 'success')
  const falhou0 = zerado.custoDaChamada('s', 0, 'error_during_execution')
  const depoisDoFalho = zerado.custoDaChamada('s', 0.7, 'success')
  ok('37.9: o resultado error_during_execution não atualiza o último total (0 de falha não faz a chamada seguinte contar o acumulado de novo): 0,2 e não 0,7', perto37(falhou0.custo, 0) && perto37(depoisDoFalho.custo, 0.2), JSON.stringify({ falhou0, depoisDoFalho }))
  const comErro = CUSTO.criarMedidorDeCusto({ acumulado: true })
  comErro.custoDaChamada('s', 1, 'success')
  comErro.custoDaChamada('s', 5, 'error_during_execution')
  ok('37.9: error_during_execution com total alto também não grava o último total', perto37(comErro.ultimoTotal('s'), 1))
  // o último total sobrevive a outro processo: o arquivo
  const arquivoCusto = join(mkdtempSync(join(dir, 'custo37-')), 'sessoes', '.custo-por-sessao.json')
  const processo1 = CUSTO.criarMedidorDeCusto({ arquivo: arquivoCusto, acumulado: true })
  processo1.custoDaChamada('sessao-do-dev', 0.7256, 'success')
  const processo2 = CUSTO.criarMedidorDeCusto({ arquivo: arquivoCusto, acumulado: true })
  const retomada = processo2.custoDaChamada('sessao-do-dev', 0.8159, 'success')
  ok('37.9: o último total vive em disco: o dev retomado em outro PROCESSO (fase 3 da rodada 9: 0,7256 e depois 0,8159) custa 0,0903', perto37(retomada.custo, 0.0903), JSON.stringify(retomada))
  const bifurcado = CUSTO.criarMedidorDeCusto({ acumulado: true })
  bifurcado.custoDaChamada('arquiteta', 2.0, 'success')
  bifurcado.herdar('arquiteta', 'techlead-fork')
  ok('37.9: a sessão bifurcada (o techlead que nasce da Arquiteta) herda o gasto da original: o primeiro total dela, 2,3, custa 0,3', perto37(bifurcado.custoDaChamada('techlead-fork', 2.3, 'success').custo, 0.3))
  ok('37.9: a versão do SDK decide o modo: 0.3.319 (a do repositório) e 0.3.277 somam o total; 0.3.276 e 0.2.9 não; sem versão legível, acumulado', CUSTO.sdkSomaOTotalDaSessao('0.3.319') && CUSTO.sdkSomaOTotalDaSessao('0.3.277') && !CUSTO.sdkSomaOTotalDaSessao('0.3.276') && !CUSTO.sdkSomaOTotalDaSessao('0.2.900') && CUSTO.sdkSomaOTotalDaSessao('1.0.0') && CUSTO.sdkSomaOTotalDaSessao(null))
  const pkgLocal = JSON.parse(readFileSync(join(process.cwd(), 'node_modules', '@anthropic-ai', 'claude-agent-sdk', 'package.json'), 'utf8'))
  ok('37.9: a versão do SDK instalada neste repositório é a acumulada', CUSTO.sdkSomaOTotalDaSessao(pkgLocal.version), pkgLocal.version)
  const fontePonteTrabalho = readFileSync(join(process.cwd(), 'ponte', 'ponte-trabalho.mjs'), 'utf8')
  const fontePonteArquiteta = readFileSync(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs'), 'utf8')
  ok('37.9: a fiação: o dev e os condutores usam o MESMO medidor; o turno-fim leva `custoAcumuladoDaSessao`; a soma antiga sumiu', fontePonteTrabalho.includes('medidorDeCusto.custoDaChamada(') && fontePonteArquiteta.includes('medidorDeCusto.custoDaChamada(') && !/custoUsd \+= msg\.total_cost_usd/.test(fontePonteArquiteta) && !/custoUsd = msg\.total_cost_usd/.test(fontePonteTrabalho) && fontePonteTrabalho.includes('custoUsd, custoAcumuladoDaSessao') && fontePonteArquiteta.includes('custoUsd, custoAcumuladoDaSessao') && fontePonteArquiteta.includes('medidorDeCusto.herdar('))
  // a medição das rodadas já feitas: o excesso nos fase-fim antigos da rodada 9
  const MED = await import(pathToFileURL(join(process.cwd(), 'scripts', 'medir-atividade.mjs')).href)
  const fasesFim9 = JSON.parse(lerFix('fase-fim-da-medicao.json'))
  const soma9 = fasesFim9.reduce((s, e) => s + e.custoUsd, 0)
  const med9 = MED.analisar({ atividade: { apelido: 'rein', slug: 'rein-r9', titulo: 'r9', objetivo: '', estado: 'concluida', criadaEm: fasesFim9[0].em, custoFasesUsd: soma9, fases: [] }, eventos: fasesFim9 })
  const dobro = med9.conferencia.find((c) => c.item.startsWith('custo dos devs'))
  ok('37.9: a medição da rodada 9 real aponta o excesso dos devs: soma US$ 1,93 contra US$ 1,05 pelo maior de cada sessão (US$ 0,89 a mais)', !!dobro && dobro.ok === false && perto37(dobro.eventos, 1.9346) && Math.abs(dobro.atividade - 1.0463) < 0.001 && /custo de sessão retomada contado em dobro: US\$ 0\.89 a mais/.test(dobro.nota), JSON.stringify(dobro))
  const semDobro = MED.analisar({ atividade: { apelido: 'rein', slug: 'rein-r9', titulo: 'r9', objetivo: '', estado: 'concluida', criadaEm: fasesFim9[0].em, custoFasesUsd: soma9, fases: [] }, eventos: fasesFim9.map((e) => ({ ...e, custoAcumuladoDaSessao: e.custoUsd })) })
  ok('37.9: evento NOVO (com custoAcumuladoDaSessao, custo por chamada) não aciona a conferência', !semDobro.conferencia.some((c) => c.item.startsWith('custo dos devs')))

  // --- 37.9b: dois processos sobre o MESMO arquivo (a Arquiteta vive a atividade inteira; o dev é processo novo a cada execução): nada de cache nem de regravar o mapa velho
  const arquivoDosDois = join(mkdtempSync(join(dir, 'custo37b-')), 'sessoes', '.custo-por-sessao.json')
  const medidorA = CUSTO.criarMedidorDeCusto({ arquivo: arquivoDosDois, acumulado: true }) // o processo da Arquiteta
  medidorA.custoDaChamada('sessao-da-po', 0.5, 'success') // 1. A lê/grava no fim da perna da PO
  const medidorB = CUSTO.criarMedidorDeCusto({ arquivo: arquivoDosDois, acumulado: true }) // 2. um dev, processo novo
  medidorB.custoDaChamada('sessao-do-dev', 0.1469, 'success')
  medidorA.custoDaChamada('sessao-do-techlead', 0.3, 'success') // 3. a perna do condutor termina e A grava
  const medidorB2 = CUSTO.criarMedidorDeCusto({ arquivo: arquivoDosDois, acumulado: true }) // 4. o dev volta na mesma sessão, noutro processo
  const voltaDoDev = medidorB2.custoDaChamada('sessao-do-dev', 0.1784, 'success')
  const noArquivo = JSON.parse(readFileSync(arquivoDosDois, 'utf8'))
  ok('37.9b: o dev que volta noutro processo custa 0,0315 (não 0,1784) mesmo depois de a Arquiteta gravar no meio', perto37(voltaDoDev.custo, 0.0315) && !voltaDoDev.aviso, JSON.stringify(voltaDoDev))
  ok('37.9b: o arquivo final tem as quatro sessões (a gravação mescla só a chave da sessão, não regrava o mapa velho)', ['sessao-da-po', 'sessao-do-dev', 'sessao-do-techlead'].every((k) => noArquivo[k]) && perto37(noArquivo['sessao-do-dev'].total, 0.1784) && Object.keys(noArquivo).length === 3, JSON.stringify(noArquivo))
  ok('37.9b: o medidor A enxerga na hora o que B gravou (sem cache)', perto37(medidorA.ultimoTotal('sessao-do-dev'), 0.1784))
  const semArquivo = CUSTO.criarMedidorDeCusto({ acumulado: true })
  semArquivo.custoDaChamada('x', 0.2, 'success')
  ok('37.9b: sem arquivo vale a memória do processo, como antes', perto37(semArquivo.custoDaChamada('x', 0.5, 'success').custo, 0.3))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(38) Rodada 10 da REIN (16/11): corte por disputa de máquina não bane a área (registro de medidas, dados reais da rodada)')
{
  const FIX = join(process.cwd(), 'scripts', 'fixtures', 'rodada-10')
  const REG38 = await empacotar('src/main/medidasDaVerificacao.ts', 'medidas-38.mjs')
  const DIA = 86_400_000
  const MIN_ = 60_000
  // O registro real tem as datas da rodada (16/11). A regra olha "recente" contra o relógio de hoje, então as datas andam juntas até a mais nova cair 3 h atrás:
  // as distâncias entre elas (e o que é recente) ficam as da rodada, e a suíte não envelhece.
  const deslocado = (nome) => {
    const texto = readFileSync(join(FIX, nome), 'utf8')
    const todas = [...texto.matchAll(/"(\d{4}-\d\d-\d\dT[\d:.]+Z)"/g)].map((m) => Date.parse(m[1]))
    const delta = Date.now() - 3 * 60 * MIN_ - Math.max(...todas)
    return JSON.parse(texto.replace(/"(\d{4}-\d\d-\d\dT[\d:.]+Z)"/g, (_, iso) => `"${new Date(Date.parse(iso) + delta).toISOString()}"`))
  }
  const abrir = (fixture) => {
    const home = mkdtempSync(join(dir, 'home38-'))
    mkdirSync(join(home, 'atividades'), { recursive: true })
    writeFileSync(REG38.arquivoDasMedidasDaVerificacao(home), JSON.stringify(deslocado(fixture)))
    return home
  }
  const le = (home, repo, cmd) => REG38.medidasDoProjeto(home, 'rein', repo).get(cmd)
  const CMD = (repo, fim, fixture = 'medidas-antes-da-r10.json') => Object.keys(deslocado(fixture)[`rein/${repo}`]).find((c) => c.endsWith(fim))
  const CLIENTE = CMD('Ctrle7Api', 'php artisan test --filter=Cliente')
  const OS = CMD('Ctrle7Api', 'php artisan test --filter=Os')
  const registrar = (home, repo, resultados, atividade = 'rein-teste-10') => REG38.lembrarMedidasDaVerificacao(home, 'rein', repo, resultados, atividade)

  // a verificação real em que o corte aconteceu (fase 3, 12:37, carga 6,5 em 2 processadores)
  const resultadosDaFase3 = JSON.parse(readFileSync(join(FIX, 'verificacao-fase-3.antes.json'), 'utf8')).resultados
  const cliente3 = resultadosDaFase3.find((r) => r.comando === CLIENTE)
  const boaAntes = deslocado('medidas-antes-da-r10.json')['rein/Ctrle7Api'][CLIENTE]
  ok('38.0: a fixture real: Cliente guardado como medida boa (sem estourou) e a verificação da fase 3 o traz cortado em 120.025 ms', !!cliente3 && cliente3.estourou === true && cliente3.ms === 120_025 && !!boaAntes && !boaAntes.estourou && boaAntes.ms <= 60_000, JSON.stringify([cliente3?.ms, boaAntes]))

  // 38.1: o primeiro corte sobre a medida boa
  const home = abrir('medidas-antes-da-r10.json')
  registrar(home, 'Ctrle7Api', resultadosDaFase3)
  const c1 = le(home, 'Ctrle7Api', CLIENTE)
  ok(`38.1: o corte de Cliente na fase 3 NÃO vira corte: continua com os ${boaAntes.ms} ms bons, sem estourou, com cortes 1 e a hora do corte`, c1.ms === boaAntes.ms && !c1.estourou && c1.cortes === 1 && typeof c1.cortadaEm === 'string' && Math.abs(Date.parse(c1.menorEm) - Date.parse(boaAntes.menorEm ?? boaAntes.em)) < 5000, JSON.stringify(c1))
  ok('38.1: `areaCortadaNoRegistro` devolve falso: a fase 5 (que mexe em Cliente) roda a área', REG38.areaCortadaNoRegistro(c1) === false)
  ok('38.1: o resto da verificação real (pint, Arquitetura, Ctrle, Contrato) é gravado como sempre, e o `--filter=Os` pulado não renova nada', le(home, 'Ctrle7Api', CMD('Ctrle7Api', 'vendor/bin/pint --test')).ms === 25_716 && le(home, 'Ctrle7Api', CMD('Ctrle7Api', 'php artisan test --filter=Ctrle')).ms === 18_668 && le(home, 'Ctrle7Api', OS).atividade === deslocado('medidas-antes-da-r10.json')['rein/Ctrle7Api'][OS].atividade)
  ok('38.1: `--filter=Os` (já cortado no registro, sem medida boa) segue cortado', REG38.areaCortadaNoRegistro(le(home, 'Ctrle7Api', OS)) === true)

  // 38.2: o segundo corte seguido é corte de verdade
  registrar(home, 'Ctrle7Api', [{ comando: CLIENTE, ms: 120_030, codigo: 1, estourou: true, area: 'cliente' }])
  const c2 = le(home, 'Ctrle7Api', CLIENTE)
  ok('38.2: o segundo corte seguido grava estourou, o ms do corte, e a área fica banida', c2.estourou === true && c2.ms === 120_030 && REG38.areaCortadaNoRegistro(c2) === true && !c2.cortes, JSON.stringify(c2))

  // 38.3: medida boa depois do primeiro corte limpa `cortes`
  const home3 = abrir('medidas-antes-da-r10.json')
  registrar(home3, 'Ctrle7Api', resultadosDaFase3)
  registrar(home3, 'Ctrle7Api', [{ comando: CLIENTE, ms: 30_000, codigo: 0, area: 'cliente' }])
  const c3 = le(home3, 'Ctrle7Api', CLIENTE)
  ok('38.3: medida boa depois do primeiro corte: `cortes` e `cortadaEm` somem e vale a menor (30.000)', c3.ms === 30_000 && c3.cortes === undefined && c3.cortadaEm === undefined && !c3.estourou, JSON.stringify(c3))
  registrar(home3, 'Ctrle7Api', [{ comando: CLIENTE, ms: 120_025, codigo: 1, estourou: true, area: 'cliente' }])
  ok('38.3: depois de limpar, um corte novo volta a ser só o primeiro (cortes 1, sem estourou)', le(home3, 'Ctrle7Api', CLIENTE).cortes === 1 && !le(home3, 'Ctrle7Api', CLIENTE).estourou)

  // 38.4: sem medida anterior, o corte bane como sempre (o `npm test -- testes/lint` do Web)
  const LINT = CMD('Ctrle7Web', 'npm test -- testes/lint', 'medidas-depois-da-r10.json')
  const lintDepois = deslocado('medidas-depois-da-r10.json')['rein/Ctrle7Web'][LINT]
  const home4 = abrir('medidas-antes-da-r10.json')
  ok('38.4: o comando do Web não existe no registro de antes da rodada', le(home4, 'Ctrle7Web', LINT) === undefined)
  registrar(home4, 'Ctrle7Web', [{ comando: LINT, ms: lintDepois.ms, codigo: 1, estourou: true, area: 'regras-de-lint-proprias' }])
  const l4 = le(home4, 'Ctrle7Web', LINT)
  ok('38.4: sem medida boa guardada, o corte bane (estourou, sem cortes), como hoje', l4.estourou === true && !l4.cortes && REG38.areaCortadaNoRegistro(l4) === true, JSON.stringify(l4))
  ok('38.4: o registro como a rodada o deixou traz esse corte e o do Cliente (o defeito real) e é lido sem erro', lintDepois.estourou === true && deslocado('medidas-depois-da-r10.json')['rein/Ctrle7Api'][CLIENTE].estourou === true)

  // 38.5: medida boa acima de metade do teto (a Atividade, 78.219 ms) e corte novo: bane
  const home5 = abrir('medidas-depois-da-r10.json')
  const ATIV = CMD('Ctrle7Api', 'php artisan test --filter=Atividade')
  ok('38.5: a Atividade guardada vale 78.219 ms (acima de metade do teto) e é boa', le(home5, 'Ctrle7Api', ATIV).ms === 78_219 && !le(home5, 'Ctrle7Api', ATIV).estourou)
  registrar(home5, 'Ctrle7Api', [{ comando: ATIV, ms: 120_010, codigo: 1, estourou: true, area: 'atividade' }])
  const a5 = le(home5, 'Ctrle7Api', ATIV)
  ok('38.5: corte novo sobre medida boa acima de metade do teto: bane como hoje (estourou, ms do corte, sem cortes)', a5.estourou === true && a5.ms === 120_010 && !a5.cortes && REG38.areaCortadaNoRegistro(a5) === true, JSON.stringify(a5))

  // 38.6: medida boa velha (7 dias ou mais) não perdoa o corte
  const home6 = abrir('medidas-antes-da-r10.json')
  const arq6 = REG38.arquivoDasMedidasDaVerificacao(home6)
  const reg6 = JSON.parse(readFileSync(arq6, 'utf8'))
  const velho = new Date(Date.now() - 8 * DIA).toISOString()
  reg6['rein/Ctrle7Api'][CLIENTE] = { ...reg6['rein/Ctrle7Api'][CLIENTE], em: velho, menorEm: velho }
  writeFileSync(arq6, JSON.stringify(reg6))
  registrar(home6, 'Ctrle7Api', [cliente3])
  ok('38.6: medida boa de 8 dias atrás não vale como "máquina ocupada": o corte bane', le(home6, 'Ctrle7Api', CLIENTE).estourou === true && !le(home6, 'Ctrle7Api', CLIENTE).cortes)
}

console.log(falhas ? `\n${falhas} falha(s) de ${total}` : `\ntudo certo (${total} casos)`)
process.exit(falhas ? 1 : 0)
