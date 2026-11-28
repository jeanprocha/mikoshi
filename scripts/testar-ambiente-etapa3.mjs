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
 *  (8) etapa 3b: a publicação na homologação DEPOIS do merge, pelo ok do merge (sem cartão; "prod" sempre com cartão; a volta do teste05 segue com a regra de hoje;
 *      o cartão do merge a lista; a falha registra o ambiente fora da base, com a volta pelo backup; repositório não coberto não muda).
 *  (9) etapa 3c: o cache do preview por atividade (a cópia do banco é da atividade, o build segue compartilhado por um elo) e a limpeza no fechamento.
 * (10) etapa 3c: o texto do cartão do merge sobre a volta do teste05 segue a ficha (ok do plano ou "Executar").
 * Nada aqui sobe preview: o registro do ambiente é escrito à mão e o subidor nunca roda.
 */
import { buildSync } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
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
const PV = await empacotar('src/main/preview.ts', 'preview.mjs')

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
  // 28/11: "caiu" só vale para o ambiente que JÁ esteve de pé (jaFicouDePe); sem isso a frase é "não subiu" (antes dizia "caiu" de um ambiente que nunca subiu e mandava repetir).
  ok('situação: caiu (já esteve de pé), causa que não é do ambiente = "caiu", com o motivo e o caminho antigo (subir_preview)', /caiu \(build falhou\)/.test(M.situacaoDoAmbienteNaEntrega(reg('caiu', { motivo: 'build falhou', jaFicouDePe: true }), false, true).motivo ?? '') && /subir_preview/.test(M.situacaoDoAmbienteNaEntrega(reg('caiu', { motivo: 'build falhou', jaFicouDePe: true }), false, true).motivo ?? ''))
  const SEMCOMPOSER = 'o comando saiu (código 127) antes de ficar pronto: OCI runtime exec failed: exec: "composer": executable file not found in $PATH'
  const doAmb = { doAmbiente: true, causa: 'ferramenta-ausente', ferramenta: 'composer', repetirNaoAdianta: true }
  const nuncaSubiuNaoAmb = M.situacaoDoAmbienteNaEntrega(reg('caiu', { motivo: 'build falhou' }), false, true).motivo ?? ''
  ok('situação: nunca subiu, causa que não é do ambiente = "não subiu" (não "caiu"), ainda com a saída subir_preview', /não subiu \(build falhou\)/.test(nuncaSubiuNaoAmb) && !/caiu/.test(nuncaSubiuNaoAmb) && /subir_preview/.test(nuncaSubiuNaoAmb), nuncaSubiuNaoAmb)
  const nuncaSubiuDoAmb = M.situacaoDoAmbienteNaEntrega(reg('caiu', { motivo: SEMCOMPOSER, falha: doAmb }), false, true).motivo ?? ''
  ok('situação: nunca subiu, causa do ambiente = "não subiu" e termina na saída (de quem é, não repetir, pedir_triagem), sem mandar chamar subir_preview', /não subiu/.test(nuncaSubiuDoAmb) && !/caiu/.test(nuncaSubiuDoAmb) && nuncaSubiuDoAmb.includes('do AMBIENTE') && nuncaSubiuDoAmb.includes('`composer`') && nuncaSubiuDoAmb.includes('NÃO chame subir_preview') && nuncaSubiuDoAmb.includes('pedir_triagem') && !/se ele (caiu|não subiu), chame/.test(nuncaSubiuDoAmb), nuncaSubiuDoAmb)
  const esteveDoAmb = M.situacaoDoAmbienteNaEntrega(reg('caiu', { motivo: SEMCOMPOSER, jaFicouDePe: true }), false, true, { desde: '2026-11-25T10:00:00.000Z', em: '2026-11-27T10:00:00.000Z', causa: 'ferramenta-ausente', ferramenta: 'composer', repetirNaoAdianta: true, motivo: SEMCOMPOSER, atividade: 'b', atividades: ['a', 'b'], vezes: 3 }).motivo ?? ''
  ok('situação: já esteve de pé e a causa é do ambiente (registro antigo, sem `falha`: classifica o motivo) = "caiu" + saída com o histórico do projeto', /caiu/.test(esteveDoAmb) && esteveDoAmb.includes('NÃO chame subir_preview') && esteveDoAmb.includes('3 subidas falhas em 2 atividades'), esteveDoAmb)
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
  ok('a publicação depois do merge é a 3b (seção 8): o plano da 3a continua sem fase de publicação na homologação', arq.includes('publicarHomologacaoDepoisDoMerge') && arq.includes('recusaDePublicacaoDeRepositorioCoberto(fases'))
  ok('NÃO mexe no banco do preview (3c)', !/bancoDoPreview|copiaDoBanco/i.test(readFileSync(join(process.cwd(), 'src', 'main', 'ambienteDaAtividade.ts'), 'utf8')))
  const semCampo = M.fasesForaDoAmbiente([{ numero: 1, repositorio: 'x' }], null)
  ok('projeto sem o campo: nenhuma das regras novas age (cobertura nula)', semCampo.length === 1 && M.recusaDePublicacaoDeRepositorioCoberto([faseDePublicar(1, 'Publicar na homologação', 'Publicar na homologação.')], FICHA, []) === '')
}

console.log('\n(8) etapa 3b: a publicação na homologação depois do merge, pelo ok do merge')
{
  const A = await empacotar('src/main/arquiteta.ts', 'arquiteta.mjs')
  const F = await empacotar('src/main/ambientesForaDaBase.ts', 'fora.mjs')
  const AM = await empacotar('src/main/ambientes.ts', 'ambientes.mjs')
  const SHA_API = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678'
  const SHA_WEB = '9f8e7d6c5b4a39281706f5e4d3c2b1a098765432'
  const mergeados = [
    { repositorio: 'Ctrle7Api', base: '6.6.0.1', sha: SHA_API },
    { repositorio: 'Ctrle7Web', base: '6.6.0.1', sha: SHA_WEB },
    { repositorio: 'Ctrle', base: '6.6.0.1', sha: 'ffffffffffffffffffffffffffffffffffffffff' }
  ]
  const aposMerge = {
    passos: [
      { tipo: 'enviar', origem: 'Ctrle7Api/app', destino: '/srv/api/app.novo' },
      { tipo: 'comando', comando: 'mv /srv/api/app /srv/api/app.pub31' },
      { tipo: 'comando', comando: 'mv /srv/api/app.novo /srv/api/app' }
    ],
    conferir: [{ comando: 'cat /srv/api/COMMIT.txt', esperado_texto: '{sha7:Ctrle7Api}' }],
    voltar: [{ tipo: 'comando', comando: 'mv /srv/api/app.pub31 /srv/api/app' }]
  }
  const ambientes = {
    homologacao: { publicaNoOkDoPlano: true, publicacao: { receita: ['x'], repositorios: ['Ctrle7Api', 'Ctrle7Web'], build: { Ctrle7Web: 'npm run build' }, aposMerge } },
    teste05: { publicaNoOkDoPlano: true, publicacao: { receita: ['y'], repositorios: ['Ctrle'] } },
    producao: { publicaNoOkDoPlano: true, publicacao: { receita: ['z'], repositorios: ['Ctrle7Api'], aposMerge } }
  }

  // --- o que o ok do merge publica, e a autorização
  const pubs = M.publicacoesDepoisDoMerge(mergeados, COBERTOS, ambientes)
  ok('o merge dos cobertos publica na homologação (só ela: o legado é do teste05; "prod" fica de fora)', pubs.length === 1 && pubs[0].ambiente === 'homologacao' && pubs[0].repositorios.map((r) => r.repositorio).join() === 'Ctrle7Api,Ctrle7Web', JSON.stringify(pubs))
  ok('repositório não coberto (o legado): nada a publicar pelo ok do merge — comportamento de hoje', M.publicacoesDepoisDoMerge([mergeados[2]], COBERTOS, ambientes).length === 0 && M.publicacoesDepoisDoMerge(mergeados, [], ambientes).length === 0)
  const aut = (extra) => M.origemDaAutorizacaoDaPublicacao({ publicaNoOkDoPlano: true, ambiente: 'homologacao', temAtividade: true, estado: 'aguardando-merge', ...extra })
  ok('o ok do merge publica a homologação sem cartão', aut({ aposOMerge: true }) === 'merge')
  ok('a volta do teste05 (sem o ok do merge) segue com a regra de hoje: ok do plano se a ficha marca, cartão se não', aut({ ambiente: 'teste05' }) === 'plano' && M.origemDaAutorizacaoDaPublicacao({ publicaNoOkDoPlano: false, ambiente: 'teste05', temAtividade: true, estado: 'aguardando-merge' }) === null)
  ok('o ok do merge sem a marca da ficha pede cartão próprio', M.origemDaAutorizacaoDaPublicacao({ publicaNoOkDoPlano: false, ambiente: 'homologacao', temAtividade: true, aposOMerge: true }) === null)
  ok('"prod" pede cartão sempre, com o ok do merge ou do plano', aut({ ambiente: 'producao', aposOMerge: true }) === null && aut({ ambiente: 'api-prod' }) === null && aut({ ambiente: 'Producao-PROD', aposOMerge: true }) === null)
  ok('antes do ok do plano, sem o ok do merge: cartão (como era)', aut({ estado: 'plano' }) === null && aut({ estado: 'aguardando-ok' }) === null)
  ok('sem atividade ativa: cartão', aut({ aposOMerge: true, temAtividade: false }) === null)
  ok('o registro diz "Ok do merge" (e continua "Ok herdado do plano" / "Resposta do Jean")', A.tituloDaRespostaDaPublicacao(false, true) === 'Ok do merge' && A.tituloDaRespostaDaPublicacao(true) === 'Ok herdado do plano' && A.tituloDaRespostaDaPublicacao(false) === 'Resposta do Jean')
  const rodou = { ok: true, passos: [{ n: 1, tipo: 'comando', rotulo: 'x', estado: 'rodou', ok: true, saida: '', duracaoMs: 10 }], conferencias: [] }
  ok('o resultado diz "pelo ok do merge"', /pelo ok do merge/.test(A.textoDoResultadoDaPublicacao('homologacao', rodou, 'merge')) && /pelo ok do plano/.test(A.textoDoResultadoDaPublicacao('homologacao', rodou, true)))

  // --- o plano montado: build a partir da ficha, passos e conferência com o commit do merge
  const plano = M.planoDePublicarDepoisDoMerge(pubs[0], ambientes.homologacao)
  ok('o plano: build do Web (comando exato da ficha) antes do envio, da troca por pasta e da conferência', plano.ok && plano.plano.passos[0].tipo === 'build' && plano.plano.passos[0].repositorio === 'Ctrle7Web' && plano.plano.passos[0].comando === 'npm run build' && plano.plano.passos.length === 4 && plano.plano.passos[1].tipo === 'enviar', JSON.stringify(plano))
  ok('a conferência leva o commit do merge de cada repositório (`{sha7:Repo}`)', plano.ok && plano.plano.conferir[0].esperado_texto === SHA_API.slice(0, 7))
  ok('o plano diz o porquê com "Ok do merge" e cabe no teto do porquê (600)', plano.ok && plano.plano.porque.startsWith('Ok do merge') && plano.plano.porque.length <= 600 && plano.plano.porque.length >= 10)
  ok('a ficha declara a volta pelo backup, e ela vai no plano', plano.ok && plano.plano.voltar?.length === 1)
  ok('sem `aposMerge` na ficha: a plataforma não inventa passo', M.planoDePublicarDepoisDoMerge(pubs[0], { publicacao: { build: { Ctrle7Web: 'npm run build' } } }).ok === false)
  const torta = M.planoDePublicarDepoisDoMerge(pubs[0], { publicacao: { aposMerge: { passos: [{ tipo: 'comando', comando: 'echo {sha7}' }], conferir: [] } } })
  ok('`{sha7}` sem repositório com dois repositórios no merge: recusa em vez de publicar texto torto', torta.ok === false && /sha7/.test(torta.motivo), JSON.stringify(torta))
  const umSo = M.planoDePublicarDepoisDoMerge({ ambiente: 'homologacao', repositorios: [mergeados[0]] }, { publicacao: { aposMerge: { passos: [{ tipo: 'comando', comando: 'echo {sha7} {base}' }], conferir: [] } } })
  ok('`{sha7}` e `{base}` valem quando só um repositório entrou no merge', umSo.ok && umSo.plano.passos[0].comando === `echo ${SHA_API.slice(0, 7)} 6.6.0.1`)

  // --- o cartão do merge lista o que será publicado
  const bloco = M.blocoDoCartaoDoMergeComAPublicacao([{ publicacao: pubs[0], plano, autorizada: true }], true)
  ok('o cartão do merge lista repositório, ambiente, build e conferência', bloco.includes('Ctrle7Api') && bloco.includes('Ctrle7Web') && bloco.includes('`homologacao`') && bloco.includes('npm run build') && bloco.includes('cat /srv/api/COMMIT.txt') && bloco.includes(SHA_API.slice(0, 7)), bloco)
  ok('...diz que é um clique só, que a volta do teste05 segue com o cartão próprio e o que acontece se falhar', /um clique só/.test(bloco) && /volta do teste05 à base segue a regra da ficha dele/.test(bloco) && /fora da base/.test(bloco))
  // 15/11 (rodada 2, item 4c): "dita acima" só quando o cartão de fato traz o bloco da volta do teste05
  const semVolta = M.blocoDoCartaoDoMergeComAPublicacao([{ publicacao: pubs[0], plano, autorizada: true }])
  ok('...sem o bloco da volta do teste05 no cartão: não diz "dita acima" nem fala do teste05', !semVolta.includes('dita acima') && !semVolta.includes('teste05') && /um clique só\)/.test(semVolta), semVolta)
  ok('...e avisa quando uma publicação pedirá cartão à parte (ficha sem a marca)', M.blocoDoCartaoDoMergeComAPublicacao([{ publicacao: pubs[0], plano, autorizada: false }]).includes('cartão à parte'))
  ok('...e sem publicação não acrescenta nada ao cartão', M.blocoDoCartaoDoMergeComAPublicacao([]) === '')
  ok('...e a ficha sem o plano aparece no cartão como "não publico", com o motivo', M.blocoDoCartaoDoMergeComAPublicacao([{ publicacao: pubs[0], plano: M.planoDePublicarDepoisDoMerge(pubs[0], {}), autorizada: true }]).includes('não publico'))
  const avisoPlano = A.avisoDePublicacaoNoOk([{ tipo: 'ambiente' }], () => ambientes, COBERTOS)
  ok('o aviso "sem novo cartão" sai do cartão do plano para o ambiente que só serve repositório coberto, e fica para o legado', !avisoPlano.includes('homologacao') && avisoPlano.includes('teste05'), avisoPlano)

  // --- a publicação ponta a ponta, com o ambiente e a publicação falsos
  const roda = async (opcoes = {}) => {
    const reg = { fora: [], na: [], publicadas: [] }
    const deps = {
      ficha: (amb) => ambientes[amb],
      cabecaDoClone: (repo) => opcoes.cabeca?.(repo) ?? mergeados.find((m) => m.repositorio === repo)?.sha ?? null,
      publicar: async (p) => {
        reg.publicadas.push(p)
        return p.passos.some((x) => x.comando?.startsWith('mv /srv/api/app.pub31')) ? (opcoes.voltar ?? { saida: 'Os 1 passos rodaram, pelo ok do merge.', erro: false }) : (opcoes.publicar ?? { saida: 'Os 4 passos rodaram, pelo ok do merge.\nTodas as conferências passaram: a publicação está provada.', erro: false })
      },
      registrarForaDaBase: (amb, base, saida) => reg.fora.push({ amb, base, saida }),
      registrarNaBase: (amb) => reg.na.push(amb),
      truncar: (t, n) => (t.length > n ? t.slice(0, n) : t)
    }
    return { texto: await M.publicarDepoisDoMerge(pubs[0], deps), reg }
  }
  const bom = await roda()
  ok('o ok do merge publica na homologação a partir da base: um plano, o build dentro, e o ambiente sai da lista de fora da base', bom.reg.publicadas.length === 1 && bom.reg.publicadas[0].ambiente === 'homologacao' && bom.reg.publicadas[0].passos[0].tipo === 'build' && bom.reg.na.join() === 'homologacao' && bom.reg.fora.length === 0, JSON.stringify(bom.reg))
  ok('...e o fechamento mostra a homologação igual à base, com o commit', /homologacao igual à `6\.6\.0\.1`/.test(bom.texto) && bom.texto.includes(SHA_API.slice(0, 7)), bom.texto)
  const ruim = await roda({ publicar: { saida: 'O plano PAROU no passo 3. Rodaram 2 de 4, o passo 3 FALHOU e 1 não rodaram.', erro: true } })
  ok('a falha da publicação registra o ambiente fora da base, com a homologação no backup (a volta da ficha roda)', ruim.reg.fora.length === 1 && ruim.reg.fora[0].amb === 'homologacao' && ruim.reg.fora[0].base === '6.6.0.1' && ruim.reg.publicadas.length === 2 && ruim.reg.publicadas[1].passos[0].comando === 'mv /srv/api/app.pub31 /srv/api/app' && ruim.reg.na.length === 0, JSON.stringify(ruim.reg))
  ok('...e o boletim diz que não foi publicado, que a volta rodou e que o defeito vira atividade nova', /NÃO foi publicado/.test(ruim.texto) && /volta pelo backup da troca por pasta rodou/.test(ruim.texto) && /atividade nova/.test(ruim.texto), ruim.texto)
  // 24/11 (task 22462): todos os passos rodaram e só a conferência falhou — a troca FOI feita; o boletim não pode dizer que o build é o de antes nem tentar voltar.
  const soConferencia = await roda({ publicar: { saida: 'Os passos rodaram, MAS alguma conferência FALHOU: a publicação NÃO está provada.', erro: true, passosRodaram: true } })
  ok('(a) só a conferência falhou: o título diz publicado, mas a conferência falhou, e que o build novo já está no ar', /publicado a partir da `6\.6\.0\.1`, mas a conferência falhou/.test(soConferencia.texto) && /build novo já está no ar/.test(soConferencia.texto) && /voltar é publicar de novo o commit anterior/.test(soConferencia.texto), soConferencia.texto)
  ok('(a) ...não roda `voltar` (um único plano publicado), não diz "NÃO foi publicado" nem "build de antes" nem que há backup no servidor', soConferencia.reg.publicadas.length === 1 && !/NÃO foi publicado|build de antes|está no servidor/.test(soConferencia.texto), soConferencia.texto)
  ok('(a) ...e continua registrando fora da base, com o motivo verdadeiro', soConferencia.reg.fora.length === 1 && /troca foi feita/.test(soConferencia.reg.fora[0].saida) && soConferencia.reg.na.length === 0, JSON.stringify(soConferencia.reg.fora))
  ok('(b) passo que falhou (sem `passosRodaram`): continua "NÃO foi publicado" e roda a volta', ruim.reg.publicadas.length === 2 && /NÃO foi publicado/.test(ruim.texto) && /continua com o build de antes/.test(ruim.texto))
  const semErro = await roda({ publicar: { saida: 'Os passos rodaram, MAS alguma conferência FALHOU: a publicação NÃO está provada.', erro: false } })
  ok('conferência vermelha sem erro da ferramenta também é falha (o ambiente fica fora da base)', semErro.reg.fora.length === 1 && semErro.reg.na.length === 0)
  const negou = await roda({ publicar: { saida: 'O Jean NÃO aprovou; nada rodou.', erro: false } })
  ok('cartão negado (ficha sem a marca): nada publicado, ambiente fora da base', negou.reg.fora.length === 1 && negou.reg.na.length === 0)
  const voltaFalha = await roda({ publicar: { saida: 'O plano PAROU no passo 2 ... FALHOU', erro: true }, voltar: { saida: 'passo 1 FALHOU', erro: true } })
  ok('a volta que também falha vira alerta de ambiente parcial', /TAMBÉM falhou/.test(voltaFalha.texto) && voltaFalha.reg.fora.length === 1)
  const clone = await roda({ cabeca: () => 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef' })
  ok('clone fora do commit do merge: não publica (nada enviado), registra fora da base', clone.reg.publicadas.length === 0 && clone.reg.fora.length === 1 && /não está no commit do merge/.test(clone.texto))
  const semFicha = await M.publicarDepoisDoMerge(pubs[0], { ficha: () => ({ publicacao: {} }), cabecaDoClone: () => SHA_API, publicar: async () => ({ saida: '', erro: false }), registrarForaDaBase: () => {}, registrarNaBase: () => {}, truncar: (t) => t })
  ok('ficha sem `aposMerge`: não publica e diz por quê', /aposMerge/.test(semFicha) && /NÃO foi publicado/.test(semFicha))
  const semVoltar = await M.publicarDepoisDoMerge(pubs[0], { ficha: () => ({ publicacao: { repositorios: ['Ctrle7Api'], aposMerge: { passos: [{ tipo: 'comando', comando: 'x' }], conferir: [] } } }), cabecaDoClone: (r) => mergeados.find((m) => m.repositorio === r).sha, publicar: async () => ({ saida: 'FALHOU', erro: true }), registrarForaDaBase: () => {}, registrarNaBase: () => {}, truncar: (t) => t })
  ok('falha sem `voltar` na ficha: diz que nada foi desfeito sozinho', /não declara `publicacao\.aposMerge\.voltar`/.test(semVoltar))

  // --- o alerta no topo do boletim (a lista de ambientes fora da base)
  const home = mkdtempSync(join(dir, 'home-'))
  F.marcarAmbienteForaDaBase(home, 'rein', { ambiente: 'homologacao', base: '6.6.0.1', em: '2026-11-15T14:00:00Z', atividade: '7-8', saida: 'passo 3 FALHOU', tipo: 'publicacao' })
  const alerta = F.avisoDosAmbientesForaDaBase(F.ambientesForaDaBase(home, 'rein'))
  ok('o registro de publicação que falhou vira alerta próprio (não o texto da volta do git)', alerta.includes('homologacao fora da `6.6.0.1`') && /publicação depois dele não foi concluída/.test(alerta) && !/checkout -f/.test(alerta) && alerta.includes('passo 3 FALHOU'), alerta)
  F.marcarAmbienteForaDaBase(home, 'rein', { ambiente: 'teste05', base: '6.6.0.1', em: '2026-11-15T14:00:00Z', atividade: '7-8', saida: 'x' })
  ok('o registro da volta do teste05 segue com o alerta de sempre', /checkout -f -B 6\.6\.0\.1/.test(F.avisoDosAmbientesForaDaBase(F.ambientesForaDaBase(home, 'rein').filter((r) => r.ambiente === 'teste05'))))

  // --- a ficha: `aposMerge` validada como dado
  const projeto = mkdtempSync(join(dir, 'proj-'))
  mkdirSync(join(projeto, 'docs', '.IA', 'environment'), { recursive: true })
  const fichaJson = (aposMergeDaFicha) => ({ homologacao: { host: 'h', pasta: '/srv', branchBase: '6.6.0.1', publicacao: { receita: ['a'], repositorios: ['Ctrle7Api'], ...(aposMergeDaFicha === undefined ? {} : { aposMerge: aposMergeDaFicha }) } } })
  const gravaFicha = (obj) => writeFileSync(join(projeto, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify(obj))
  gravaFicha(fichaJson(aposMerge))
  const lida = AM.lerAmbientes(projeto)
  ok('a ficha com `aposMerge` é lida e o plano sai dela', lida.homologacao.publicacao.aposMerge.passos.length === 3 && lida.homologacao.publicacao.aposMerge.voltar.length === 1)
  gravaFicha(fichaJson({ passos: [{ tipo: 'sudo', comando: 'x' }], conferir: [] }))
  let recusou = ''
  try {
    AM.lerAmbientes(projeto)
  } catch (e) {
    recusou = String(e.message)
  }
  ok('passo mal formado na ficha: erro claro, nada de plano torto', /aposMerge\.passos\[0\]/.test(recusou), recusou)

  // --- 15/11 (ajuste final da 3b): `repositorio` por item — atividade só do Web não envia as pastas da Api
  const porRepo = {
    passos: [
      { tipo: 'enviar', origem: 'Ctrle7Api/app', destino: '/srv/api/app.novo', repositorio: 'Ctrle7Api' },
      { tipo: 'comando', comando: 'mv /srv/api/app.novo /srv/api/app', repositorio: 'Ctrle7Api' },
      { tipo: 'enviar', origem: 'Ctrle7Web/dist', destino: '/srv/web/6.6.0.novo', repositorio: 'Ctrle7Web' },
      { tipo: 'comando', comando: 'echo sempre' }
    ],
    conferir: [
      { comando: 'cat /srv/api/COMMIT.txt', esperado_texto: '{sha7:Ctrle7Api}', repositorio: 'Ctrle7Api' },
      { comando: 'test -f /srv/web/6.6.0/index.html', repositorio: 'Ctrle7Web' },
      { url: 'https://h/versao', esperado_status: 200 }
    ],
    voltar: [{ tipo: 'comando', comando: 'mv /srv/api/app.pub /srv/api/app', repositorio: 'Ctrle7Api' }]
  }
  const fichaRepo = { publicacao: { repositorios: ['Ctrle7Api', 'Ctrle7Web'], build: { Ctrle7Web: 'npm run build' }, aposMerge: porRepo } }
  const soWeb = M.planoDePublicarDepoisDoMerge({ ambiente: 'homologacao', repositorios: [mergeados[1]] }, fichaRepo)
  ok('só o Web mergeado: só os passos do Web e os sem `repositorio` (build + envio do Web + echo)', soWeb.ok && soWeb.plano.passos.length === 3 && soWeb.plano.passos[0].tipo === 'build' && soWeb.plano.passos[1].origem === 'Ctrle7Web/dist' && soWeb.plano.passos[2].comando === 'echo sempre', JSON.stringify(soWeb))
  ok('...as conferências do Api saem, e `{sha7:Ctrle7Api}` não recusa o plano; a do Web e a sem campo ficam', soWeb.ok && soWeb.plano.conferir.length === 2 && soWeb.plano.conferir[0].comando.includes('index.html') && soWeb.plano.conferir[1].url === 'https://h/versao')
  ok('...o `voltar` do Api também sai (nenhum `mv` da Api num merge só do Web)', soWeb.ok && soWeb.plano.voltar === undefined)
  ok('...e o campo `repositorio` não vai para o plano', soWeb.ok && soWeb.plano.passos.filter((x) => x.tipo !== 'build').every((x) => !('repositorio' in x)) && soWeb.plano.conferir.every((x) => !('repositorio' in x)))
  const osDois = M.planoDePublicarDepoisDoMerge({ ambiente: 'homologacao', repositorios: [mergeados[0], mergeados[1]] }, fichaRepo)
  ok('os dois mergeados: todos os passos (build + 4), as 3 conferências e a volta', osDois.ok && osDois.plano.passos.length === 5 && osDois.plano.conferir.length === 3 && osDois.plano.conferir[0].esperado_texto === SHA_API.slice(0, 7) && osDois.plano.voltar?.length === 1, JSON.stringify(osDois))
  const soApi = M.planoDePublicarDepoisDoMerge({ ambiente: 'homologacao', repositorios: [mergeados[0]] }, fichaRepo)
  ok('só a Api mergeada: sem build e sem passo do Web', soApi.ok && soApi.plano.passos.every((x) => x.tipo !== 'build' && !String(x.origem ?? '').startsWith('Ctrle7Web')) && soApi.plano.passos.length === 3)
  const fichaDeRepo = (aposMergeDaFicha, repositorios = ['Ctrle7Api', 'Ctrle7Web']) => ({ homologacao: { host: 'h', pasta: '/srv', branchBase: '6.6.0.1', publicacao: { receita: ['a'], repositorios, aposMerge: aposMergeDaFicha } } })
  gravaFicha(fichaDeRepo(porRepo))
  const lidaRepo = AM.lerAmbientes(projeto)
  ok('a ficha com `repositorio` nos itens é lida e o campo se mantém', lidaRepo.homologacao.publicacao.aposMerge.passos[2].repositorio === 'Ctrle7Web' && lidaRepo.homologacao.publicacao.aposMerge.conferir[0].repositorio === 'Ctrle7Api' && lidaRepo.homologacao.publicacao.aposMerge.voltar[0].repositorio === 'Ctrle7Api')
  for (const [onde3, ficha] of [
    ['passos[0]', { ...porRepo, passos: [{ tipo: 'comando', comando: 'x', repositorio: 'Outro' }] }],
    ['conferir[0]', { passos: porRepo.passos, conferir: [{ comando: 'x', repositorio: 'Outro' }] }],
    ['voltar[0]', { ...porRepo, voltar: [{ tipo: 'comando', comando: 'x', repositorio: 'Outro' }] }]
  ]) {
    gravaFicha(fichaDeRepo(ficha))
    let erro = ''
    try {
      AM.lerAmbientes(projeto)
    } catch (e) {
      erro = String(e.message)
    }
    ok(`\`repositorio\` desconhecido em ${onde3}: recusado na leitura, com o nome do campo`, erro.includes(`aposMerge.${onde3}.repositorio`) && erro.includes('Outro'), erro)
  }
  gravaFicha(fichaDeRepo(porRepo, ['Ctrle7Web']))
  let semLista = ''
  try {
    AM.lerAmbientes(projeto)
  } catch (e) {
    semLista = String(e.message)
  }
  ok('`repositorio` fora de `publicacao.repositorios` (a lista do ambiente não o inclui): recusado', /Ctrle7Api/.test(semLista), semLista)

  // --- a fiação em arquiteta.ts
  const arq = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
  ok('o concluir publica a homologação depois do merge e depois da volta do teste05', arq.includes('publicarNaHomologacao?: PublicacaoDaHomologacao[]') && arq.indexOf('planoDeVoltarParaABase(p)') < arq.indexOf('publicarHomologacaoDepoisDoMerge(p)', arq.indexOf('planoDeVoltarParaABase(p)')))
  ok('só a publicação da homologação leva `aposOMerge`; a volta do teste05 NÃO (cartão próprio como hoje)', /aposOMerge: true/.test(arq) && /publicarNoAmbienteComOk\(planoDeVoltarParaABase\(p\)\)/.test(arq))
  ok('a falha registra o ambiente fora da base com o tipo "publicacao"', arq.includes("atividades.registrarAmbienteForaDaBase(ambiente, base, saida, 'publicacao')"))
  ok('o cartão do merge leva o bloco da publicação e o aviso do ok do plano sai do cartão do plano dos cobertos', arq.includes('${blocoVermelhos}${blocoDepois}${blocoPublicacaoDoMerge}${preview}') && arq.includes('avisoDePublicacaoNoOk(fases, ler, coberturaDoAmbienteDe(opts)?.cobertos ?? [])'))
  ok('"No ar agora" do cartão conhece o que será publicado depois do merge', arq.includes('aPublicarNaHomologacao.map((p) => p.ambiente)'))
}

console.log('\n(9) etapa 3c: o cache do preview é da atividade; a limpeza é no fechamento')
{
  const lab = mkdtempSync(join(dir, 'cache-'))
  const comum = join(lab, 'cache-comum')
  mkdirSync(join(comum, 'build', 'abc'), { recursive: true })
  writeFileSync(join(comum, 'build', 'abc', 'index.html'), 'build compartilhado\n')
  const config = { comando: 'falso', ambienteDaAtividade: { repositorios: ['web'] }, env: { PREVIEW_CACHE_DIR: comum } }
  const pastaA = join(lab, 'atividades', 'rein-a')
  const pastaB = join(lab, 'atividades', 'rein-b')
  mkdirSync(pastaA, { recursive: true })
  mkdirSync(pastaB, { recursive: true })

  // o elo do build: com o build comum, liga; sem ele ou se o elo falhar, não lança e diz que o build vai a frio
  const ligacoes = []
  const a1 = PV.prepararCacheDaAtividade(pastaA, config, (alvo, elo) => ligacoes.push([alvo, elo]))
  ok('o cache da atividade é uma pasta dentro dela e o `build` dela é ligado ao build da pasta comum', a1.dir === join(pastaA, 'preview-cache') && a1.buildCompartilhado === true && ligacoes.length === 1 && ligacoes[0][0] === join(comum, 'build') && ligacoes[0][1] === join(pastaA, 'preview-cache', 'build'), JSON.stringify([a1, ligacoes]))
  const a2 = PV.prepararCacheDaAtividade(pastaB, { ...config, env: { PREVIEW_CACHE_DIR: join(lab, 'nao-existe') } }, () => ligacoes.push(['x', 'x']))
  ok('sem build comum: o cache é próprio, o build vai a frio e nada é ligado', a2.dir === join(pastaB, 'preview-cache') && a2.buildCompartilhado === false && ligacoes.length === 1, JSON.stringify(a2))
  const a3 = PV.prepararCacheDaAtividade(pastaB, config, () => {
    throw new Error('EPERM: symlink sem privilégio')
  })
  ok('elo que falha (symlink sem privilégio no Windows): não lança e o build vai a frio', a3.buildCompartilhado === false)

  // o que a plataforma passa ao comando
  const chamadas = []
  const subirFalso = async (a) => (chamadas.push(a), { ok: true, preview: { pid: 0, base: `/preview/${a.slug}/`, url: 'u', rotas: [], refs: a.refs, subiuEm: new Date().toISOString(), ttlMin: 1, log: join(a.pastaAtividade, 'preview.log') } })
  const fotografar = () => ({ ok: true, sha: 'a'.repeat(40), limpa: true, arquivos: 0 })
  const sobe = (pastaAtividade, cfg, extra = {}) => PV.subirPreviewDaArvore({ config: cfg, cwd: '/x/web', pastaAtividade, slug: 's', repos: [{ nome: 'web', pasta: '/x/web' }], fotografar, subir: subirFalso, prepararCache: (p) => ({ dir: join(p, 'preview-cache'), buildCompartilhado: true }), ...extra })
  await sobe(pastaA, config)
  await sobe(pastaB, config)
  ok('o comando recebe PREVIEW_CACHE_DIR próprio de cada atividade (a cópia do banco não é mais compartilhada)', chamadas[0].envExtra.PREVIEW_CACHE_DIR === join(pastaA, 'preview-cache') && chamadas[1].envExtra.PREVIEW_CACHE_DIR === join(pastaB, 'preview-cache') && chamadas[0].envExtra.PREVIEW_CACHE_DIR !== chamadas[1].envExtra.PREVIEW_CACHE_DIR, JSON.stringify(chamadas.map((c) => c.envExtra)))
  ok('a cópia vale a atividade toda (o prazo padrão de 60 min refaria o dado da QA no meio): 1440 min', chamadas[0].envExtra.PREVIEW_COPIA_PRAZO_MIN === '1440')
  await sobe(pastaA, { ...config, env: { ...config.env, PREVIEW_COPIA_PRAZO_MIN: '30' } })
  ok('o prazo que o projeto fixa no preview.json (env) não é trocado', chamadas[2].envExtra.PREVIEW_COPIA_PRAZO_MIN === undefined && chamadas[2].config.env.PREVIEW_COPIA_PRAZO_MIN === '30')
  await sobe(pastaA, { comando: 'falso' })
  ok('projeto sem ambienteDaAtividade: nada muda (sem cache próprio, sem prazo)', chamadas[3].envExtra.PREVIEW_CACHE_DIR === undefined && chamadas[3].envExtra.PREVIEW_COPIA_PRAZO_MIN === undefined)
  const quebrou = await sobe(pastaA, config, {
    prepararCache: () => {
      throw new Error('disco cheio')
    }
  })
  ok('cache que não se prepara: o preview sobe como antes, sem derrubar a subida', quebrou.ok === true && chamadas[4].envExtra.PREVIEW_CACHE_DIR === undefined)

  // a limpeza: o cache da atividade sai, o build comum fica (o elo sai antes do rm)
  let elo = false
  try {
    mkdirSync(join(pastaA, 'preview-cache'), { recursive: true })
    symlinkSync(join(comum, 'build'), join(pastaA, 'preview-cache', 'build'), 'dir')
    elo = true
  } catch {
    console.log('  (sem symlink neste Windows: a prova do elo de verdade fica para o Linux)')
  }
  mkdirSync(join(pastaA, 'preview-cache'), { recursive: true })
  writeFileSync(join(pastaA, 'preview-cache', 'copia.json'), '{}')
  ok('apagarCacheDaAtividade apaga o cache e devolve true; sem cache devolve false', PV.apagarCacheDaAtividade(pastaA) === true && !existsSync(join(pastaA, 'preview-cache')) && PV.apagarCacheDaAtividade(pastaA) === false)
  ok('...e o build comum, que o elo apontava, continua inteiro', readFileSync(join(comum, 'build', 'abc', 'index.html'), 'utf8').includes('build compartilhado'))
  if (elo) ok('...(com o elo de verdade: symlink)', existsSync(join(comum, 'build')) && !existsSync(join(pastaA, 'preview-cache', 'build')))

  // o fechamento (merge, conclusão, cancelamento) derruba e depois limpa; a falha de um não impede o outro
  const ordem = []
  const ctrl = M.criarAmbienteDaAtividade({ subir: async () => ({ ok: false, motivo: 'x' }), derrubar: async (p) => ordem.push(['derrubar', p]), limparCache: (p) => ordem.push(['limpar', p]) })
  await ctrl.fechar(pastaB)
  ok('fechar derruba o ambiente e depois apaga o cache, da mesma atividade', JSON.stringify(ordem) === JSON.stringify([['derrubar', pastaB], ['limpar', pastaB]]), JSON.stringify(ordem))
  const ctrl2 = M.criarAmbienteDaAtividade({
    subir: async () => ({ ok: false, motivo: 'x' }),
    derrubar: async () => {
      throw new Error('não caiu')
    },
    limparCache: (p) => ordem.push(['limpar2', p])
  })
  await ctrl2.fechar(pastaB)
  ok('o derrubar que falha não impede a limpeza do cache', ordem.at(-1)?.[0] === 'limpar2')
  const ctrl3 = M.criarAmbienteDaAtividade({
    subir: async () => ({ ok: false, motivo: 'x' }),
    derrubar: async () => {},
    limparCache: () => {
      throw new Error('presa')
    }
  })
  let lancou = false
  try {
    await ctrl3.fechar(pastaB)
  } catch {
    lancou = true
  }
  ok('a limpeza que falha não segura o fechamento', !lancou)
  const arq9 = readFileSync('src/main/arquiteta.ts', 'utf8')
  ok('a fiação: o controlador da sessão liga a limpeza (apagarCacheDaAtividade)', /limparCache: apagarCacheDaAtividade/.test(arq9))
}

console.log('\n(10) etapa 3c: o texto do cartão do merge sobre a volta do teste05 segue a ficha')
{
  const comOkDoPlano = M.textoDaVoltaDoTeste({ nome: 'Ctrle', base: '6.6.0.1', ambiente: 'teste05', publicaNoOkDoPlano: true })
  const comExecutar = M.textoDaVoltaDoTeste({ nome: 'Ctrle', base: '6.6.0.1', ambiente: 'teste05', publicaNoOkDoPlano: false })
  ok('com publicaNoOkDoPlano na ficha: a volta roda pelo ok do plano, sem novo cartão, e não promete "Executar"', /roda pelo ok do plano, sem novo cartão/.test(comOkDoPlano) && !/Executar/.test(comOkDoPlano) && comOkDoPlano.includes('`teste05`') && comOkDoPlano.includes('git checkout -B 6.6.0.1 origin/6.6.0.1'), comOkDoPlano)
  ok('sem a marca na ficha: "peço o seu Executar", como antes', /peço o seu "Executar"/.test(comExecutar) && !/ok do plano/.test(comExecutar) && comExecutar.includes('`teste05`'), comExecutar)
  ok('ambiente com "prod" no nome pede o Executar mesmo com a marca (prod nunca é automático)', /peço o seu "Executar"/.test(M.textoDaVoltaDoTeste({ nome: 'Ctrle', base: 'main', ambiente: 'producao', publicaNoOkDoPlano: true })))
  const arq10 = readFileSync('src/main/arquiteta.ts', 'utf8')
  ok('a fiação: o cartão do merge usa textoDaVoltaDoTeste com a ficha de cada ambiente, e a frase fixa "peço o seu Executar" saiu de lá', arq10.includes('textoDaVoltaDoTeste({ nome: m.nome, base: m.base, ambiente: x, publicaNoOkDoPlano: fichaDoAmbiente(opts, x)?.publicaNoOkDoPlano === true })') && !arq10.includes('Depois do merge de ${m.nome}, peço o seu'))
}

console.log('\n(11) rodada 2 da REIN (15/11): pré-aquecer no ok do plano, suíte sem duplicar, textos do cartão, isolamento')
{
  const arq = readFileSync('src/main/arquiteta.ts', 'utf8')
  // item 2: pré-aquecer o ambiente no ok do plano
  ok('o ok do plano sobe o ambiente em segundo plano (pelo ciclo da etapa 1), só se o plano acabou de ser aprovado, e não bloqueia', arq.includes('preAquecerAmbienteNoOkDoPlano(opts, depois, ') && arq.includes("antes === 'aguardando-ok' && depois?.estado === 'executando'") && arq.includes('.subirAgora(a)') && arq.includes('.catch(() => {})'))
  ok('o pré-aquecimento só vale com ambienteDaAtividade declarado (projeto sem o campo não muda)', /function preAquecerAmbienteNoOkDoPlano[\s\S]{0,400}if \(!cobertos\?\.length\) return/.test(arq))
  const pasta2 = mkdtempSync(join(dir, 'preaquecer-'))
  const chamadas = []
  const ctrl = M.criarAmbienteDaAtividade({
    subir: async () => {
      chamadas.push('subir')
      await new Promise((r) => setTimeout(r, 30))
      return { ok: true, preview: { url: 'http://x/', refs: {}, ttlMin: 60 }, origens: [], reiniciado: chamadas.length > 1 }
    },
    derrubar: async () => {}
  })
  const pre = ctrl.subirAgora({ pasta: pasta2, slug: 'x-1' })
  const fase = ctrl.reiniciarDaFase({ pasta: pasta2, slug: 'x-1' })
  const [r1, r2] = await Promise.all([pre, fase])
  ok('fase de código ok com o pré-aquecimento ainda rodando: não empilha, roda UMA volta a mais (reinício), nunca duas subidas ao mesmo tempo', r1.ok && r2.ok && chamadas.length === 2 && ctrl.emAndamento(pasta2) === false, JSON.stringify(chamadas))

  // item 3: a suíte inteira não roda duas vezes na mesma árvore
  const SA = await empacotar('src/main/suiteDaArvore.ts', 'suite-da-arvore.mjs')
  let rodou = 0
  let arvore = 'h1'
  const suite = SA.criarSuiteDaArvore({
    hash: () => arvore,
    executar: async () => {
      rodou++
      await new Promise((r) => setTimeout(r, 40))
      return { saida: 'ok', codigo: 0 }
    }
  })
  const tres = await Promise.all([suite.rodar('a-1', '/r/api', 'composer test'), suite.rodar('a-1', '/r/api', 'composer test'), suite.rodar('a-1', '/r/api', 'composer test')])
  ok('três pedidos em paralelo na mesma árvore: a suíte roda UMA vez e os três recebem a mesma medida (a mesma hora de início)', rodou === 1 && tres.every((m) => m.iniciadaEm === tres[0].iniciadaEm) && tres.filter((m) => m.compartilhada).length === 2 && suite.emAndamento() === 0, JSON.stringify(tres))
  const depois = await suite.rodar('a-1', '/r/api', 'composer test')
  ok('depois de terminar, na mesma árvore: reaproveita a medida já feita (não roda de novo)', rodou === 1 && depois.compartilhada === true)
  arvore = 'h2'
  const nova = await suite.rodar('a-1', '/r/api', 'composer test')
  ok('árvore que mudou: roda de novo', rodou === 2 && nova.compartilhada === false)
  const [x1, x2] = await Promise.all([suite.rodar('a-1', '/r/web', 'npm test'), suite.rodar('a-1', '/r/api', 'composer test')])
  ok('repositório diferente na mesma árvore não se junta (o Web roda a sua; a Api reaproveita a dela)', rodou === 3 && !x1.compartilhada && x2.compartilhada, `rodou=${rodou}`)
  const outra = await suite.rodar('a-2', '/r/api', 'composer test')
  ok('outra atividade (mesmo caminho e hash) não herda a medida', outra.compartilhada === false && rodou === 4)
  arvore = null
  await Promise.all([suite.rodar('a-1', '/r/api', 'composer test'), suite.rodar('a-1', '/r/api', 'composer test')])
  ok('árvore que não dá para medir (hash nulo): sem prova de igualdade, cada pedido roda', rodou === 6)
  let falhou = false
  const quebra = SA.criarSuiteDaArvore({ hash: () => 'h', executar: async () => { throw new Error('boom') } })
  await quebra.rodar('a', '/r', 'x').catch(() => { falhou = true })
  ok('execução que lança não deixa a suíte presa como "em curso"', falhou && quebra.emAndamento() === 0)
  ok('a fiação: adiantar na QA, o review em paralelo e o fechamento passam todos por rodarSuiteDaArvore', (arq.match(/rodarSuiteDaArvore\(/g) ?? []).length >= 1 && /iniciarSuitesInteiras[\s\S]{0,2500}rodarSuiteDaArvore\b/.test(arq) && /adiantarSuitesVelhas[\s\S]{0,2500}rodarSuiteDaArvore\(/.test(arq) && /rodar: typeof rodarSuiteDaArvore = rodarSuiteDaArvore[\s\S]{0,2500}const \{ saida, codigo, ms(?:, repetidaPorTempoEsgotado)?(?:, cortadaNoTeto)?(?:, cancelada)? \} = await rodar\(/.test(arq))

  // item 4a: o link do preview no cartão sai relativo quando a origem é a padrão local
  ok('link do cartão com a origem padrão local: relativo (/preview/<slug>/entrada/)', PV.urlDoPreviewParaOCartao('http://127.0.0.1:47840/preview/rein-x/entrada/') === '/preview/rein-x/entrada/' && PV.urlDoPreviewParaOCartao('http://127.0.0.1:47840/preview/rein-x/') === '/preview/rein-x/')
  ok('...e com origem configurada (domínio público) fica como está', PV.urlDoPreviewParaOCartao('https://mikoshi-vps.dev/preview/rein-x/') === 'https://mikoshi-vps.dev/preview/rein-x/')
  ok('a fiação: os dois links do cartão usam urlDoPreviewParaOCartao e a URL que a Arquiteta e os agentes recebem segue absoluta', (arq.match(/\[abrir o sistema desta branch\]\(\$\{urlDoPreviewParaOCartao\(/g) ?? []).length === 2 && arq.includes('URL: ${r.preview.url}'))

  // item 4b: quem escreveu a documentação
  const F = await empacotar('src/main/agentes/ferramentas-fechamento.ts', 'fechamento.mjs')
  const doc = (id, origem) => ({ id, base: 'verdade', arquivos: ['docs/a.md'], motivo: 'm', ...(origem ? { origem } : {}) })
  const blocoAgente = F.blocoDaDocumentacaoNoCartao([doc('d-1', 'agente')])
  ok('a escrita do agente de documentação tem o título próprio e não o da arquiteta', blocoAgente.includes('**Documentação escrita pelo agente de documentação (base da verdade):**') && !blocoAgente.includes('pela arquiteta'), blocoAgente)
  const blocoArq = F.blocoDaDocumentacaoNoCartao([doc('d-1')])
  ok('o documentar da Arquiteta mantém o título de hoje', blocoArq.includes('**Documentação escrita pela arquiteta (documentar):**') && !blocoArq.includes('pelo agente'), blocoArq)
  const misto = F.blocoDaDocumentacaoNoCartao([doc('d-1'), doc('d-2', 'agente')])
  ok('as duas juntas: cada entrada sob o título certo', misto.indexOf('pela arquiteta') < misto.indexOf('d-1') && misto.indexOf('d-1') < misto.indexOf('pelo agente de documentação') && misto.indexOf('pelo agente de documentação') < misto.indexOf('d-2'), misto)
  ok('a documentação da base da verdade grava origem "agente" (registrarDocumentacao) e o tipo aceita', arq.includes("origem: 'agente'") && /origem\?: 'agente'/.test(readFileSync('src/main/atividades.ts', 'utf8')))
  ok('a fiação: o cartão do merge só passa true à volta do teste05 quando há texto dela (depoisDoMerge.length > 0)', arq.includes('depoisDoMerge.length > 0'))

  // item 5: isolamento da rodada de teste (o comportamento está em scripts/testar-contexto-projeto.mjs)
  ok('a fiação: observar_projeto recusa o comando que cita atividade de depois do mundo, antes de rodar, e a registrada posterior some do estado_da_atividade', arq.includes('recusaDoMundoDaRodada(comandos, rodadasEscondidasDaSessao(opts))') && arq.includes('atividades.listarRegistradas().filter((r) => !posterioresDoMundo.has(r.slug))'))
}

console.log(`\n${total - falhas}/${total} ok`)
process.exit(falhas ? 1 : 0)
