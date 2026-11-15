#!/usr/bin/env node
/**
 * TESTE SECO do ambiente por atividade, etapa 3a (desenho de 15/11): nos repositórios COBERTOS (`ambienteDaAtividade` do preview.json) o plano não tem
 * publicação na homologação nem build, a entrega à QA exige o ambiente de pé, a QA prova sempre nele e o veredito fica amarrado à foto.
 *
 *   node scripts/testar-ambiente-etapa3.mjs
 *
 *  (1) o plano: sem fase de publicação, aceito; com publicação na homologação (repositório coberto), recusado com a explicação; o legado (teste05) segue;
 *  (2) a regra do que está no ar não vigia o repositório coberto, e continua vigiando o legado;
 *  (3) a entrega à QA: aceita com o ambiente de pé e sem publicação, recusada com o ambiente fora; a fumaça roda no ambiente;
 *  (4) a prova fora do ambiente é recusada sempre nos critérios cobertos — e só neles (o legado prova no teste05);
 *  (5) o veredito grava a foto do ambiente; código que muda depois invalida a prova dos critérios afetados, e a conclusão os cobra;
 *  (6) a atividade mista: o legado é publicado primeiro, o ambiente cobre o resto;
 *  (7) a fiação (arquiteta.ts: os três pontos do plano, o concluir, o ctx) e o projeto sem o campo, que não muda.
 * Nada aqui sobe preview: o registro do ambiente é escrito à mão e o subidor nunca roda.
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
const dir = mkdtempSync(join(DIST_TESTE, 'ambiente-etapa3-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const M = await empacotar('src/main/ambienteDaAtividade.ts', 'ambiente.mjs')
const S = await empacotar('src/main/atividades.ts', 'atividades.mjs')
const T = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'techlead.mjs')
const Q = await empacotar('src/main/agentes/ferramentas-qa.ts', 'qa.mjs')
const E = await empacotar('src/main/agentes/estado.ts', 'estado.mjs')
const P = await empacotar('src/main/publicacaoNoAr.ts', 'publicacao.mjs')

const COBERTOS = ['Ctrle7Api', 'Ctrle7Web']
const COBERTURA = { cobertos: COBERTOS, multi: true, nomeDaPasta: 'rein' }
// A ficha da REIN: a homologação serve os dois repositórios cobertos; o teste05, o legado.
const FICHA = {
  homologacao: { publicacao: { receita: ['x'], repositorios: ['Ctrle7Api', 'Ctrle7Web'] } },
  teste05: { publicacao: { receita: ['y'], repositorios: ['Ctrle'] } }
}
const faseDePublicar = (numero, nome, instrucao) => ({ numero, nome, tipo: 'ambiente', instrucao })

console.log('\n(1) o plano: repositório coberto não tem publicação na homologação')
{
  const semPublicar = [
    { numero: 1, nome: 'Rota nova na Api', instrucao: 'Criar a rota GET /clientes/{id}/enderecos em app/Http/Controllers', repositorio: 'Ctrle7Api' },
    { numero: 2, nome: 'Tela no Web', instrucao: 'Mostrar a lista em src/views/Cliente.vue', repositorio: 'Ctrle7Web' }
  ]
  ok('plano de repositório coberto sem fase de publicação: aceito', M.recusaDePublicacaoDeRepositorioCoberto(semPublicar, FICHA, COBERTOS) === '')
  const comPublicar = [...semPublicar, faseDePublicar(3, 'Publicar na homologação', 'Publicar a branch na homologação (troca de pastas, build do Web) e conferir o /versao.')]
  const r = M.recusaDePublicacaoDeRepositorioCoberto(comPublicar, FICHA, COBERTOS)
  ok('fase de publicação na homologação para repositório coberto: recusada', r !== '' && r.includes('fase 3'), r)
  ok('...com a explicação: depois do merge, pela plataforma; a QA prova no ambiente da atividade', r.includes('depois do merge, pela plataforma') && r.includes('a QA prova no ambiente da atividade'), r)
  ok('...e nomeia os repositórios que a homologação serve', r.includes('Ctrle7Api, Ctrle7Web'), r)
  const build = [...semPublicar, faseDePublicar(3, 'Publicar o build do Web', 'Implantar o build do Web (npm run build) na homologação.')]
  ok('a fase que publica o build na homologação também é recusada (o build é da plataforma, depois do merge)', M.recusaDePublicacaoDeRepositorioCoberto(build, FICHA, COBERTOS) !== '')
  const legado = [
    { numero: 1, nome: 'Rota no legado', instrucao: 'Escrever bin/os.php', repositorio: 'Ctrle' },
    faseDePublicar(2, 'Publicar no teste05', 'Publicar a branch no teste05: checkout no clone e conferir o /versao.')
  ]
  ok('legado: fase de publicação no teste05 aceita como hoje', M.recusaDePublicacaoDeRepositorioCoberto(legado, FICHA, COBERTOS) === '')
  const mista = [...semPublicar, { numero: 3, nome: 'Rota no legado', instrucao: 'Escrever bin/os.php', repositorio: 'Ctrle' }, faseDePublicar(4, 'Publicar no teste05', 'Publicar a branch no teste05 e conferir o /versao.')]
  ok('atividade mista: a publicação do legado no teste05 passa', M.recusaDePublicacaoDeRepositorioCoberto(mista, FICHA, COBERTOS) === '')
  const mistaErrada = [...mista, faseDePublicar(5, 'Publicar na homologação', 'Publicar na homologação o Web.')]
  const re = M.recusaDePublicacaoDeRepositorioCoberto(mistaErrada, FICHA, COBERTOS)
  ok('atividade mista: só a fase da homologação é recusada, a do teste05 não é citada', re.includes('fase 5') && !re.includes('fase 4'), re)
  ok('projeto sem o campo (simulação, lab): nada é recusado', M.recusaDePublicacaoDeRepositorioCoberto(comPublicar, FICHA, []) === '')
  ok('fase de publicação que cita um ambiente sem repositório declarado na ficha: não é adivinhada', M.recusaDePublicacaoDeRepositorioCoberto([faseDePublicar(1, 'Publicar', 'Publicar na homologação.')], { homologacao: { publicacao: { receita: ['x'] } } }, COBERTOS) === '')
}

console.log('\n(2) o que está no ar: o coberto sai da conta, o legado fica')
{
  const slug = 'rein-2026-11-15-x'
  const iso = (min) => new Date(Date.parse('2026-11-15T12:00:00Z') + min * 60_000).toISOString()
  const fase = (numero, repositorio, min) => ({ numero, nome: `fase ${numero}`, estado: 'ok', repositorio, concluidaEmIso: iso(min), arquivosTocados: [`${repositorio}/x.php`] })
  const publicacao = (ambiente, repositorios, min) => ({ em: iso(min), atividade: slug, ambiente, tipo: 'publicação', comando: '3 passo(s)', ok: true, repositorios })
  const args = (fases, entradas) => ({ entradasDoIndice: entradas, fases, slug, ambientesDosRepositorios: { Ctrle7Api: ['homologacao'], Ctrle7Web: ['homologacao'], Ctrle: ['teste05'] } })
  const fases = [fase(1, 'Ctrle7Api', 30)]
  const antiga = [publicacao('homologacao', ['Ctrle7Web'], 10)]
  ok('controle: sem o filtro, a fase da Api sem publicação própria deixa a regra "defasada"', P.publicacaoDefasada(args(fases, antiga)).defasada === true)
  const filtradas = M.fasesForaDoAmbiente(fases, COBERTURA)
  ok('fasesForaDoAmbiente tira a fase de repositório coberto', filtradas.length === 0)
  ok('...e a regra do que está no ar fica inerte para ela', P.publicacaoDefasada(args(filtradas, antiga)).defasada === false)
  const legado = [fase(1, 'Ctrle', 30)]
  const noTeste05 = [publicacao('teste05', ['Ctrle'], 10)]
  ok('o legado continua vigiado: fase depois da publicação no teste05 = defasada', P.publicacaoDefasada(args(M.fasesForaDoAmbiente(legado, COBERTURA), noTeste05)).defasada === true)
  ok('fase de ambiente nunca sai da lista', M.fasesForaDoAmbiente([{ numero: 1, tipo: 'ambiente' }], COBERTURA).length === 1)
  ok('sem cobertura (projeto sem o campo): a lista volta inteira', M.fasesForaDoAmbiente(fases, null).length === 1 && M.fasesForaDoAmbiente(fases, { ...COBERTURA, cobertos: [] }).length === 1)
  ok('projeto de uma pasta só: fase sem repositorio vale como o repositório da pasta', M.fasesForaDoAmbiente([{ numero: 1, estado: 'ok' }], { cobertos: ['lab'], multi: false, nomeDaPasta: 'lab' }).length === 0)
  ok('multi-repo: fase sem repositorio não é adivinhada como coberta', M.fasesForaDoAmbiente([{ numero: 1, estado: 'ok' }], COBERTURA).length === 1)
}

console.log('\n(3) a entrega à QA: o ambiente de pé no lugar da publicação')
{
  const faseOk = (numero, extra = {}) => ({ numero, nome: `fase ${numero}`, instrucao: 'x', teste: 'x', depende: [], tentativa: 1, estado: 'ok', ...extra })
  const nova = (nome, extra) => {
    // Uma casa por atividade: o serviço só enxerga UMA ativa por projeto.
    const home = mkdtempSync(join(dir, 'home-'))
    const slug = `lab-2026-11-15-${nome}`
    const raiz = join(home, 'atividades', slug)
    mkdirSync(raiz, { recursive: true })
    writeFileSync(join(raiz, 'atividade.json'), JSON.stringify({ slug, apelido: 'lab', titulo: nome, objetivo: nome, estado: 'executando', pasta: raiz, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases: [], ...extra }))
    const svc = new S.AtividadeService({ home, projeto: { apelido: 'lab', pasta: join(home, 'projetos', 'lab') }, aoMudar: () => {} })
    return { svc, raiz, slug, ler: () => JSON.parse(readFileSync(join(raiz, 'atividade.json'), 'utf8')) }
  }
  const resposta = (status) => ({ ok: true, texto: `GET http://127.0.0.1:47840/preview/x/api/itens → ${status} OK (40 ms)\nCorpo…` })
  const dePe = { coberta: true, dePe: true, url: 'http://127.0.0.1:47840/preview/lab-2026-11-15-entrega/' }
  const fora = { coberta: true, dePe: false, motivo: 'o ambiente da atividade caiu (build falhou), e a QA prova nele: chame subir_preview.' }
  const ctxDe = (at, situacao, extra = {}) => ({
    atividades: at.svc,
    emitir: () => {},
    papelAtual: () => ({ papel: 'techlead' }),
    entradasDoIndice: () => [],
    ambientesDosRepositorios: () => ({ Ctrle7Api: ['homologacao'], Ctrle7Web: ['homologacao'], Ctrle: ['teste05'] }),
    coberturaDoAmbiente: () => COBERTURA,
    situacaoDoAmbiente: async () => situacao,
    ...extra
  })
  const fases = () => [faseOk(1, { repositorio: 'Ctrle7Api', concluidaEmIso: new Date().toISOString() })]

  const a1 = nova('entrega', { qa: { exigida: true, rodada: 0 }, fases: fases() })
  const semFumaca = await T.entregarParaQa(ctxDe(a1, dePe), {}, { chamar: async () => resposta(200) })
  ok('repositório coberto, ambiente de pé, QA exigida: sem fumaça recusa e aponta o ambiente da atividade (não a homologação)', !semFumaca.ok && semFumaca.texto.includes('ambiente da atividade') && semFumaca.texto.includes(dePe.url) && a1.ler().estado === 'executando', semFumaca.texto)
  const ruim = await T.entregarParaQa(ctxDe(a1, dePe), { fumaca: [{ metodo: 'GET', url: `${dePe.url}api/itens` }] }, { chamar: async () => resposta(500) })
  ok('a fumaça roda no ambiente: 500 segura a bola', !ruim.ok && ruim.texto.includes('a bola NÃO passou') && a1.ler().estado === 'executando', ruim.texto)
  const chamadas = []
  const boa = await T.entregarParaQa(ctxDe(a1, dePe), { fumaca: [{ metodo: 'GET', url: `${dePe.url}api/itens`, esperar: { status: 200 } }] }, { chamar: async (item) => (chamadas.push(item.url), resposta(200)) })
  ok('sem NENHUMA publicação no índice, a entrega é aceita com o ambiente de pé e a fumaça ok', boa.ok && a1.ler().estado === 'qa' && chamadas[0]?.startsWith(dePe.url), boa.texto)

  const a2 = nova('entrega-fora', { qa: { exigida: true, rodada: 0 }, fases: fases() })
  const recusada = await T.entregarParaQa(ctxDe(a2, fora), { fumaca: [{ metodo: 'GET', url: 'http://x/y' }] }, { chamar: async () => resposta(200) })
  ok('ambiente fora (caiu): a entrega é recusada com o motivo, e a bola não passa', !recusada.ok && recusada.texto.includes('caiu') && recusada.texto.includes('subir_preview') && a2.ler().estado === 'executando', recusada.texto)

  const a3 = nova('sem-qa', { qa: { exigida: false, motivo: 'só código', rodada: 0 }, fases: fases() })
  let consultou = false
  const aoFechamento = await T.entregarParaQa(ctxDe(a3, fora, { situacaoDoAmbiente: async () => ((consultou = true), fora) }), {}, {})
  ok('entrega que vai ao fechamento (sem QA): o ambiente não é exigido nem consultado', aoFechamento.ok && !consultou && a3.ler().estado === 'revisao', aoFechamento.texto)

  // O código velho na homologação não segura mais a entrega de repositório coberto.
  const slugV = 'lab-2026-11-15-velho'
  const a4 = nova('velho', { qa: { exigida: true, rodada: 0 }, fases: [faseOk(1, { repositorio: 'Ctrle7Api', concluidaEmIso: new Date().toISOString() })] })
  const publicacaoAntiga = (slug) => ({ em: new Date(Date.now() - 3_600_000).toISOString(), atividade: slug, ambiente: 'homologacao', tipo: 'publicação', comando: '3 passo(s)', ok: true, repositorios: ['Ctrle7Web'] })
  void slugV
  const fumaca = [{ metodo: 'GET', url: `${dePe.url}api/itens` }]
  const semFiltro = await T.entregarParaQa(ctxDe(a4, dePe, { coberturaDoAmbiente: undefined, entradasDoIndice: (slug) => [publicacaoAntiga(slug)] }), { fumaca }, { chamar: async () => resposta(200) })
  ok('controle: sem a cobertura, a publicação antiga de OUTRO repositório da homologação ainda recusa a entrega', !semFumaca.ok && !semFiltro.ok && /nenhuma publica/i.test(semFiltro.texto), semFiltro.texto)
  const comFiltro = await T.entregarParaQa(ctxDe(a4, dePe, { entradasDoIndice: (slug) => [publicacaoAntiga(slug)] }), { fumaca }, { chamar: async () => resposta(200) })
  ok('com a cobertura: a regra do que está no ar não vigia o repositório coberto, e a entrega passa', comFiltro.ok && a4.ler().estado === 'qa', comFiltro.texto)

  // O projeto que não declarou o ambiente (a simulação): nada muda.
  const a5 = nova('sem-campo', { qa: { exigida: true, rodada: 0 }, fases: fases() })
  const semCampo = await T.entregarParaQa({ ...ctxDe(a5, dePe), coberturaDoAmbiente: () => null, situacaoDoAmbiente: async () => ({ coberta: false }) }, {}, {})
  ok('projeto sem o campo no preview.json: a entrega é como sempre foi (sem ambiente a exigir, sem fumaça)', semCampo.ok && a5.ler().estado === 'qa', semCampo.texto)

  // As quatro respostas puras da situação do ambiente.
  const reg = (estado, extra = {}) => ({ url: 'http://127.0.0.1:1/preview/x/', entrada: 'http://127.0.0.1:1/preview/x/entrar', login: 'preview', subidoEm: 'agora', estado, ...extra })
  ok('situação: de pé e processo vivo', M.situacaoDoAmbienteNaEntrega(reg('de-pe'), true, true).dePe === true)
  ok('situação: de pé no registro mas processo morto = fora', M.situacaoDoAmbienteNaEntrega(reg('de-pe'), false, true).dePe === false)
  ok('situação: caiu = fora, com o motivo', /caiu \(build falhou\)/.test(M.situacaoDoAmbienteNaEntrega(reg('caiu', { motivo: 'build falhou' }), false, true).motivo ?? ''))
  ok('situação: nunca subiu = fora, dizendo isso', /nunca subiu/.test(M.situacaoDoAmbienteNaEntrega(null, false, true).motivo ?? ''))
  ok('situação: atividade que não toca coberto = não coberta', M.situacaoDoAmbienteNaEntrega(null, false, false).coberta === false)
}

console.log('\n(4) a prova fora do ambiente é recusada sempre, só nos critérios cobertos')
{
  const pasta = mkdtempSync(join(dir, 'ativ-'))
  const slug = 'rein-2026-11-15-prova'
  const ambienteUrl = `http://127.0.0.1:47840/preview/${slug}/`
  const gravar = (rel, nome, conteudo) => { mkdirSync(join(pasta, rel), { recursive: true }); writeFileSync(join(pasta, rel, nome), JSON.stringify(conteudo)) }
  gravar('provas/qa/1', 'requisicao.json', { metodo: 'GET', url: 'https://cdn.rein.net.br/ctrle7/6.6.0/api/v1/clientes/1' })
  gravar('provas/qa/2', 'requisicao.json', { metodo: 'GET', url: `${ambienteUrl}api/v1/clientes/1` })
  gravar('provas/qa/3', 'requisicao.json', { metodo: 'GET', url: 'https://cdn.rein.net.br/ctrle7/teste05/api/v1/vendedores' })
  const spec = { tipo: 'desenvolvimento', porte: 'medio', objetivo: 'provar', dentro: ['x'], fora: [], criterios: [
    { id: 'C1', texto: 'quando chama a rota da Api, então devolve', provaPor: 'api' },
    { id: 'C2', texto: 'quando chama a outra rota da Api, então devolve', provaPor: 'api' },
    { id: 'C3', texto: 'quando chama a rota do legado, então devolve', provaPor: 'api' }
  ], contrato: { muda: false }, decidiSozinha: [], aprovadaEm: new Date().toISOString() }
  writeFileSync(join(pasta, 'spec.json'), JSON.stringify(spec))
  writeFileSync(join(pasta, 'preview-ativo.json'), JSON.stringify({ url: ambienteUrl, entrada: `${ambienteUrl}entrar`, login: 'preview', subidoEm: 'agora', estado: 'de-pe', foto: { Ctrle7Api: 'aaa111', Ctrle7Web: 'bbb222' }, entrega: { em: 'agora', foto: { Ctrle7Api: 'aaa111', Ctrle7Web: 'bbb222' } } }))
  const fases = [
    { numero: 1, nome: 'Api', estado: 'ok', sessionId: 's1', repositorio: 'Ctrle7Api', atende: ['C1', 'C2'], concluidaEmIso: '2026-11-15T12:00:00Z' },
    { numero: 2, nome: 'Legado', estado: 'ok', sessionId: 's2', repositorio: 'Ctrle', atende: ['C3'], concluidaEmIso: '2026-11-15T12:10:00Z' }
  ]
  let gravado = null
  const montar = (extra = {}) => ({
    atividades: {
      obterAtiva: () => ({ estado: 'qa', pasta, slug, qa: { exigida: true, rodada: 0, rodadaAbertaEm: new Date(Date.now() - 600_000).toISOString() }, fases }),
      registrarVereditoQa: (v) => ((gravado = v), { ok: true, mensagem: 'ok' })
    },
    emitir: () => {},
    papelAtual: () => ({ papel: 'qa' }),
    coberturaDoAmbiente: () => COBERTURA,
    ...extra
  })
  const criterio = (id, prova) => ({ id, resultado: 'passou', prova, como: 'GET e conferi o corpo' })
  const rodar = (criterios, ctx = montar()) => {
    try {
      return Q.entregarVereditoQa(ctx, { veredito: 'aprovado', criterios })
    } catch (e) {
      return { ok: false, texto: `(explodiu: ${e.message})` }
    }
  }
  // O resumo.md não existe nas pastas de API, então a conferência de passo que falhou não interfere.
  const r1 = rodar([criterio('C1', 'provas/qa/1'), criterio('C2', 'provas/qa/2'), criterio('C3', 'provas/qa/3')])
  ok('C1 coberto provado no teste05 (fora do ambiente): recusado, e só o C1 é apontado', !r1.ok && /C1 \(prova em cdn\.rein\.net\.br\)/.test(r1.texto) && !/C2 \(prova/.test(r1.texto) && !/C3 \(prova/.test(r1.texto), r1.texto)
  ok('...a recusa manda provar no ambiente da atividade', r1.texto.includes(ambienteUrl), r1.texto)
  const r2 = rodar([criterio('C1', 'provas/qa/2'), criterio('C2', 'provas/qa/2'), criterio('C3', 'provas/qa/3')])
  ok('coberto no ambiente + legado no teste05: aceito (o legado prova no teste05, como hoje)', r2.ok, r2.texto)
  const qa = JSON.parse(readFileSync(join(pasta, 'qa.json'), 'utf8'))
  ok('o qa.json grava a foto do ambiente em que a prova foi feita (a da entrega)', qa.ambiente?.foto?.Ctrle7Api === 'aaa111' && qa.ambiente?.foto?.Ctrle7Web === 'bbb222', JSON.stringify(qa.ambiente))
  ok('...e o QA.md a mostra', /Ambiente da prova \(foto\): Ctrle7Api aaa111/.test(readFileSync(join(pasta, 'QA.md'), 'utf8')))
  const r3 = rodar([criterio('C1', 'provas/qa/2'), criterio('C2', 'provas/qa/2'), criterio('C3', 'provas/qa/1')], montar({ coberturaDoAmbiente: () => null }))
  ok('controle: sem cobertura declarada, vale a regra de antes (preview de pé + código mudou = tudo provado fora é recusado, inclusive o legado)', !r3.ok && /C3 \(prova em/.test(r3.texto), r3.texto)
  const ids = M.criteriosDoAmbiente(fases, ['C1', 'C2', 'C3'], COBERTURA)
  ok('criteriosDoAmbiente: C1 e C2 (fase da Api) são do ambiente; C3 (fase do legado) não', ids.has('C1') && ids.has('C2') && !ids.has('C3'), [...ids].join())
  const misto = M.criteriosDoAmbiente([{ numero: 1, repositorio: 'Ctrle7Api', atende: ['C1'] }, { numero: 2, repositorio: 'Ctrle', atende: ['C1'] }], ['C1'], COBERTURA)
  ok('critério atendido por fase coberta E por fase do legado: não é recusado (cada lado prova onde está)', !misto.has('C1'))
  const semFase = M.criteriosDoAmbiente([{ numero: 1, repositorio: 'Ctrle7Web', atende: ['C1'] }], ['C1', 'C9'], COBERTURA)
  ok('critério sem fase que o atenda, numa atividade só de código coberto: é do ambiente', semFase.has('C9'))
}

console.log('\n(5) o veredito amarrado à foto: código que muda depois invalida a prova')
{
  const iso = (min) => new Date(Date.parse('2026-11-15T12:00:00Z') + min * 60_000).toISOString()
  const qa = (extra = {}) => ({ em: iso(0), criterios: [{ id: 'C1', resultado: 'passou' }, { id: 'C2', resultado: 'passou' }, { id: 'C3', resultado: 'passou' }, { id: 'C4', resultado: 'nao-testavel-aqui' }], ...extra })
  const fase = (numero, repositorio, min, extra = {}) => ({ numero, nome: `f${numero}`, estado: 'ok', repositorio, concluidaEmIso: iso(min), arquivosTocados: [`${repositorio}/x.php`], ...extra })
  const chamar = (fases, extra = {}) => M.provasInvalidadasPelaMudanca({ qa: qa(), fases, cobertura: COBERTURA, registro: null, ...extra })
  const r = chamar([fase(1, 'Ctrle7Api', 30, { atende: ['C2'] })])
  ok('fase de código coberto ok depois do veredito: invalida só os critérios que ela atende', r.ids.join() === 'C2' && r.fases.join() === '1', JSON.stringify(r))
  ok('fase que não disse o que atende (a de correção do review): invalida todos os provados', chamar([fase(1, 'Ctrle7Web', 30)]).ids.join() === 'C1,C2,C3')
  ok('fase com atende [] (infraestrutura): não invalida nada', chamar([fase(1, 'Ctrle7Api', 30, { atende: [] })]).ids.length === 0)
  ok('fase ANTES do veredito: nada', chamar([fase(1, 'Ctrle7Api', -5, { atende: ['C1'] })]).ids.length === 0)
  ok('fase do legado depois do veredito: nada (ela se vigia pela publicação no teste05)', chamar([fase(1, 'Ctrle', 30, { atende: ['C1'] })]).ids.length === 0)
  ok('fase só de teste, de documentação ou de ambiente depois do veredito: nada', chamar([fase(1, 'Ctrle7Api', 30, { atende: ['C1'], arquivosTocados: ['tests/Feature/XTest.php'] }), fase(2, 'Ctrle7Api', 31, { atende: ['C1'], documentacao: true }), { numero: 3, nome: 'amb', estado: 'ok', tipo: 'ambiente', concluidaEmIso: iso(40) }]).ids.length === 0)
  ok('o critério que se prova por código não é cobrado (não é da QA)', chamar([fase(1, 'Ctrle7Api', 30)], { idsDeCodigo: ['C3'] }).ids.join() === 'C1,C2')
  ok('sem veredito legível: nada', M.provasInvalidadasPelaMudanca({ qa: null, fases: [fase(1, 'Ctrle7Api', 30)], cobertura: COBERTURA, registro: null }).ids.length === 0)
  const comFoto = { estado: 'de-pe', foto: { Ctrle7Api: 'novo', Ctrle7Web: 'w' } }
  ok('a foto de agora DIFERENTE da da prova: a invalidação vale', chamar([fase(1, 'Ctrle7Api', 30, { atende: ['C2'] })], { qa: qa({ ambiente: { foto: { Ctrle7Api: 'velho', Ctrle7Web: 'w' } } }), registro: comFoto }).ids.join() === 'C2')
  ok('a foto de agora IGUAL à da prova (a fase "ok" não mudou nada no coberto): nada é cobrado', chamar([fase(1, 'Ctrle7Api', 30, { atende: ['C2'] })], { qa: qa({ ambiente: { foto: { Ctrle7Api: 'novo', Ctrle7Web: 'w' } } }), registro: comFoto }).ids.length === 0)
  ok('ambiente caído: a foto não prova nada, e a invalidação vale', chamar([fase(1, 'Ctrle7Api', 30, { atende: ['C2'] })], { qa: qa({ ambiente: { foto: { Ctrle7Api: 'novo', Ctrle7Web: 'w' } } }), registro: { ...comFoto, estado: 'caiu' } }).ids.join() === 'C2')
  ok('fotoDaProva prefere a foto da entrega (o código final) à de agora', M.fotoDaProva({ estado: 'de-pe', foto: { a: '2' }, entrega: { em: 'e', foto: { a: '1' } } })?.foto.a === '1' && M.fotoDaProva(null) === null)

  const validado = E.validarQa({ rodada: 1, em: iso(0), veredito: 'aprovado', criterios: [{ id: 'C1', resultado: 'passou', prova: 'provas/qa/1' }], ambiente: { foto: { Ctrle7Api: 'aaa', lixo: 3 }, em: iso(0) } })
  ok('o qa.json preserva o campo ambiente (só texto na foto)', validado.ok && JSON.stringify(validado.valor.ambiente.foto) === '{"Ctrle7Api":"aaa"}', JSON.stringify(validado))
  ok('qa.json antigo (sem o campo) continua válido', E.validarQa({ rodada: 1, em: iso(0), veredito: 'aprovado', criterios: [{ id: 'C1', resultado: 'passou', prova: 'p' }] }).ok)
}

console.log('\n(5b) a ordem do fluxo nos cobertos: review antes da QA; prova refeita sem cartão')
{
  const faseOk = (numero, extra = {}) => ({ numero, nome: `fase ${numero}`, instrucao: 'x', teste: 'x', depende: [], tentativa: 1, estado: 'ok', ...extra })
  const nova = (nome, extra, opcoes = {}) => {
    const home = mkdtempSync(join(dir, 'home-'))
    const slug = `lab-2026-11-15-${nome}`
    const raiz = join(home, 'atividades', slug)
    mkdirSync(raiz, { recursive: true })
    writeFileSync(join(raiz, 'atividade.json'), JSON.stringify({ slug, apelido: 'lab', titulo: nome, objetivo: nome, estado: 'executando', pasta: raiz, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases: [], ...extra }))
    const svc = new S.AtividadeService({ home, projeto: { apelido: 'lab', pasta: join(home, 'projetos', 'lab') }, aoMudar: () => {}, ...opcoes })
    return { svc, raiz, ler: () => JSON.parse(readFileSync(join(raiz, 'atividade.json'), 'utf8')) }
  }
  const cobertura = () => COBERTURA
  const fases = [faseOk(1, { repositorio: 'Ctrle7Api', atende: ['C1'] })]
  const at = nova('review-antes', { qa: { exigida: true, rodada: 0 }, fases }, { cobertura })
  const direta = at.svc.entregarParaQa()
  ok('coberto + QA exigida: entregar_para_qa antes do review é recusada e manda entregar_para_revisao', !direta.ok && /entregar_para_revisao/.test(direta.mensagem) && /ANTES da QA/.test(direta.mensagem), direta.mensagem)
  const r = at.svc.entregarParaRevisao()
  ok('...entregar_para_revisao vale SEM fase de publicação no plano e leva a "revisao"', r.ok && at.ler().estado === 'revisao' && !!at.ler().revisaoDoCodigo, r.mensagem)
  const semReview = at.svc.liberarPublicacao()
  ok('...liberar_publicacao exige o review final rodado', !semReview.ok && /review final ainda não rodou/.test(semReview.mensagem), semReview.mensagem)
  const d = at.ler()
  writeFileSync(join(at.raiz, 'atividade.json'), JSON.stringify({ ...d, ultimoReviewFinalEm: new Date(Date.now() + 1000).toISOString() }))
  const lib = at.svc.liberarPublicacao()
  ok('...liberada, volta ao techlead, e a mensagem não cita fase de ambiente que não existe', lib.ok && at.ler().estado === 'executando' && at.ler().agente === 'techlead' && !/fase de ambiente/.test(lib.mensagem), lib.mensagem)
  const qa = at.svc.entregarParaQa()
  ok('...e então entregar_para_qa abre a QA', qa.ok && qa.destino === 'qa' && at.ler().estado === 'qa', qa.mensagem)
  ok('um review por atividade: a segunda entrega à revisão é recusada', !at.svc.entregarParaRevisao().ok)

  const semCampo = nova('sem-campo', { qa: { exigida: true, rodada: 0 }, fases })
  ok('projeto sem o campo (simulação): entregar_para_revisao recusada e entregar_para_qa direta, como sempre', semCampo.svc.entregarParaRevisao().ok === false && semCampo.svc.entregarParaQa().ok === true)
  const semQa = nova('sem-qa', { qa: { exigida: false, rodada: 0 }, fases }, { cobertura })
  ok('coberto mas SEM QA exigida: a entrega é direta ao fechamento, como antes', semQa.svc.entregarParaQa().destino === 'revisao')
  const legado = nova('legado', { qa: { exigida: true, rodada: 0 }, fases: [faseOk(1, { repositorio: 'Ctrle' })] }, { cobertura })
  ok('só legado (fora do ambiente): sem review antes da QA, como hoje', legado.svc.entregarParaQa().destino === 'qa')
  const docs = nova('so-docs', { qa: { exigida: true, rodada: 0 }, fases: [faseOk(1, { repositorio: 'Ctrle7Api', documentacao: true })] }, { cobertura })
  ok('fase só de documentação em repositório coberto não puxa o review antes da QA', docs.svc.entregarParaQa().destino === 'qa')

  // O código coberto muda depois do veredito: rodada normal da QA, aberta pela plataforma, sem cartão.
  const aprovada = (extra = {}) => ({ exigida: true, rodada: 1, ultimoVeredito: 'aprovado', provadosPorRodada: [], ...extra })
  const comInvalida = nova('refaz', { qa: aprovada(), fases: [faseOk(1, { repositorio: 'Ctrle7Api' }), faseOk(2, { repositorio: 'Ctrle7Api', origem: 'review', atende: ['C2'] })] }, { cobertura, provasInvalidadas: () => ['C2'] })
  ok('entregaVaiAoFechamento: com prova invalidada e rodada livre, a entrega NÃO vai ao fechamento', comInvalida.svc.entregaVaiAoFechamento() === false)
  const e = comInvalida.svc.entregarParaQa()
  const q = comInvalida.ler().qa
  ok('a entrega abre a rodada 2 da QA sozinha, só com os critérios afetados, sem cartão (nada de rodada extra)', e.ok && e.destino === 'qa' && e.rodada === 2 && q.aProvarDeNovo?.join() === 'C2' && !q.rodadasExtras && q.ultimoVeredito === undefined, JSON.stringify({ e, q }))
  const semInvalida = nova('nao-refaz', { qa: aprovada(), fases: [faseOk(1, { repositorio: 'Ctrle7Api' })] }, { cobertura, provasInvalidadas: () => [] })
  ok('sem prova invalidada: a entrega depois do aprovado vai ao fechamento, como sempre', semInvalida.svc.entregaVaiAoFechamento() === true && semInvalida.svc.entregarParaQa().destino === 'revisao')
  const noTeto = nova('teto', { qa: aprovada({ rodada: 6 }), fases: [faseOk(1, { repositorio: 'Ctrle7Api' })] }, { cobertura, provasInvalidadas: () => ['C1'] })
  ok('no teto de rodadas: não abre sozinha — vai ao fechamento, onde o pedir_rodada_extra_da_qa (clique do Jean) é o caminho', noTeto.svc.entregaVaiAoFechamento() === true && noTeto.svc.entregarParaQa().destino === 'revisao')
  const arq = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
  ok('o concluir: com rodada livre manda a entrega do techlead (sem cartão); o pedir_rodada_extra_da_qa só no teto', arq.includes('abre na entrega do techlead (entregar_para_qa), sem cartão ao Jean') && arq.includes('chegaram ao teto: só com o ok do Jean (pedir_rodada_extra_da_qa)'))
  ok('a perna da QA lê quais critérios provar de novo', arq.includes('PROVE DE NOVO só'))
}

console.log('\n(6) a atividade mista: o legado é publicado primeiro')
{
  const slug = 'rein-2026-11-15-mista'
  const iso = (min) => new Date(Date.parse('2026-11-15T12:00:00Z') + min * 60_000).toISOString()
  const fase = (numero, repositorio, min) => ({ numero, nome: `fase ${numero}`, estado: 'ok', repositorio, concluidaEmIso: iso(min), arquivosTocados: [`${repositorio}/x.php`] })
  const fases = [fase(1, 'Ctrle', 10), fase(2, 'Ctrle7Api', 20)]
  const args = (entradas) => ({ entradasDoIndice: entradas, fases: M.fasesForaDoAmbiente(fases, COBERTURA), slug, para: 'qa', ambientesDosRepositorios: { Ctrle7Api: ['homologacao'], Ctrle7Web: ['homologacao'], Ctrle: ['teste05'] } })
  const teste05 = (min) => ({ em: iso(min), atividade: slug, ambiente: 'teste05', tipo: 'publicação', comando: 'checkout', ok: true, repositorios: ['Ctrle'] })
  const semPublicar = P.publicacaoDefasada(args([]))
  ok('mista, legado ainda não publicado e nenhuma publicação: a regra é inerte (o plano é que exige a fase do teste05)', semPublicar.defasada === false)
  const publicadoAntes = P.publicacaoDefasada(args([teste05(15)]))
  ok('mista, legado publicado e a fase da Api (coberta) depois dele: não defasada — o ambiente cobre a Api', publicadoAntes.defasada === false, publicadoAntes.mensagem)
  const legadoMudou = P.publicacaoDefasada({ ...args([teste05(5)]) })
  ok('mista, fase do legado DEPOIS da publicação no teste05: defasada — o legado republica primeiro', legadoMudou.defasada === true && /teste05/.test(legadoMudou.mensagem), legadoMudou.mensagem)
}

console.log('\n(7) a fiação e o projeto sem o campo')
{
  const arq = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
  const tec = readFileSync(join(process.cwd(), 'src', 'main', 'agentes', 'ferramentas-techlead.ts'), 'utf8')
  const qaSrc = readFileSync(join(process.cwd(), 'src', 'main', 'agentes', 'ferramentas-qa.ts'), 'utf8')
  const desc = readFileSync(join(process.cwd(), 'src', 'main', 'agentes', 'descricoes.ts'), 'utf8')
  ok('o plano: a recusa do repositório coberto está no ponto que definir_fases, aprovar_plano e acrescentar_fase compartilham', /recusaDePublicacaoDeRepositorioCoberto\(fases, ambientesDaFicha, coberturaDoAmbienteDe\(opts\)\?\.cobertos \?\? \[\], primeiroNumero\)/.test(arq) && /\[doCoberto, doBuild, doServidor\]/.test(arq))
  ok('o concluir: a regra do que está no ar sem as fases cobertas, e a cobrança das provas invalidadas', /fases: fasesForaDoAmbiente\(a\.fases, coberturaDoAmbienteDe\(opts\)\),\s*slug: a\.slug,\s*para: 'concluir'/.test(arq) && arq.includes('provasInvalidadasPelaMudanca({'))
  ok('o ctx dos agentes leva a cobertura e a situação do ambiente', arq.includes('coberturaDoAmbiente: () => coberturaDoAmbienteDe(opts)') && arq.includes('situacaoDoAmbiente: (a) => situacaoDoAmbienteDaEntrega(opts, a)'))
  ok('a entrega à QA e o aviso por fase leem a regra do que está no ar sem as fases cobertas', (tec.match(/fasesForaDoAmbiente\(/g) ?? []).length === 2)
  ok('o veredito da QA grava a foto e filtra os critérios do ambiente', qaSrc.includes('fotoDaProva(lerRegistroDoAmbiente(a.pasta))') && qaSrc.includes('criteriosDoAmbiente('))
  ok('as descrições de definir_fases e entregar_para_qa dizem a regra em uma frase', /COBERTO pelo ambiente da atividade: o plano não leva fase de publicação na homologação nem de build/.test(desc) && /Em repositório COBERTO pelo ambiente da atividade a entrega exige o ambiente de pé/.test(desc))
  ok('NÃO há publicação depois do merge nesta etapa (é a 3b): o concluir não publica na homologação', !/publicarNaHomologacaoDepoisDoMerge|publicarDepoisDoMerge/.test(arq))
  ok('NÃO mexe no banco do preview (3c)', !/bancoDoPreview|copiaDoBanco/i.test(readFileSync(join(process.cwd(), 'src', 'main', 'ambienteDaAtividade.ts'), 'utf8')))
  const semCampo = M.fasesForaDoAmbiente([{ numero: 1, repositorio: 'x' }], null)
  ok('projeto sem o campo: nenhuma das regras novas age (cobertura nula)', semCampo.length === 1 && M.recusaDePublicacaoDeRepositorioCoberto([faseDePublicar(1, 'Publicar na homologação', 'Publicar na homologação.')], FICHA, []) === '')
}

console.log(`\n${total - falhas}/${total} ok`)
process.exit(falhas ? 1 : 0)
