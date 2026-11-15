#!/usr/bin/env node
/**
 * TESTE SECO do ambiente por atividade, etapa 1 (desenho de 15/11: o projeto declara, a plataforma sobe e derruba, os agentes só usam).
 *
 *   node scripts/testar-ambiente-da-atividade.mjs
 *
 *  (1) o campo `ambienteDaAtividade` do preview.json (sem ele, nada muda);
 *  (2) quem dispara: a fase de código ok em repositório coberto — e só ela;
 *  (3) o ciclo com subidor falso: a primeira sobe, a seguinte reinicia, o reinício em curso não empilha, a entrega à QA grava a foto,
 *      a falha vira `caiu` com o motivo, o fechamento derruba e marca `encerrado`;
 *  (4) a prova de tela espera o ambiente subindo/reiniciando (com teto) e só então confere se o preview é velho;
 *  (5) a fiação em `arquiteta.ts` (os pontos de disparo e de derrubada) e a descrição de `subir_preview`.
 * Nada aqui sobe preview de verdade: o subidor é falso e o tempo da espera é injetado.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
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
const dir = mkdtempSync(join(DIST_TESTE, 'ambiente-da-atividade-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const P = await empacotar('src/main/preview.ts', 'preview.mjs')
const M = await empacotar('src/main/ambienteDaAtividade.ts', 'ambiente.mjs')
const N = await empacotar('src/main/navegador.ts', 'navegador.mjs')

const pastaNova = (nome) => {
  const p = join(dir, nome)
  mkdirSync(p, { recursive: true })
  return p
}
const lerEstado = (pasta) => JSON.parse(readFileSync(join(pasta, 'preview-ativo.json'), 'utf8'))
const soltar = () => new Promise((r) => setImmediate(r))

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(1) preview.json: o campo ambienteDaAtividade é opcional e sem ele nada muda')
{
  const projeto = pastaNova('proj-config')
  mkdirSync(join(projeto, 'docs', '.IA', 'environment'), { recursive: true })
  const grava = (obj) => writeFileSync(join(projeto, 'docs', '.IA', 'environment', 'preview.json'), JSON.stringify(obj), 'utf8')
  grava({ repositorio: 'Ctrle7Web', comando: 'npm run --silent preview:atividade', env: { PREVIEW_FONTE: 'ctrle' }, vpn: true })
  const sem = P.lerConfigPreview(projeto)
  ok('sem o campo, a config é a de sempre (nenhuma chave nova)', sem.ambienteDaAtividade === undefined && sem.vpn === true && sem.repositorio === 'Ctrle7Web' && Object.keys(sem).sort().join() === 'comando,env,repositorio,vpn', JSON.stringify(sem))
  grava({ comando: 'x', ambienteDaAtividade: { repositorios: ['Ctrle7Api', ' Ctrle7Web ', '', 3] } })
  ok('com o campo: os repositórios, aparados, sem vazios nem não-texto', JSON.stringify(P.lerConfigPreview(projeto).ambienteDaAtividade) === '{"repositorios":["Ctrle7Api","Ctrle7Web"]}', JSON.stringify(P.lerConfigPreview(projeto)))
  grava({ comando: 'x', ambienteDaAtividade: { repositorios: [] } })
  ok('lista vazia ou torta equivale a não declarar', P.lerConfigPreview(projeto).ambienteDaAtividade === undefined)
  grava({ comando: 'x', ambienteDaAtividade: 'Ctrle7Api' })
  ok('valor que não é lista também', P.lerConfigPreview(projeto).ambienteDaAtividade === undefined)
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(2) quem dispara: fase de código ok em repositório coberto, e só ela')
{
  const cobertos = ['Ctrle7Api', 'Ctrle7Web']
  const ctx = { multi: true, nomeDaPasta: 'rein', tocadosPelaAtividade: ['Ctrle7Api'] }
  const fase = (extra) => ({ numero: 1, nome: 'f', estado: 'ok', repositorio: 'Ctrle7Api', ...extra })
  ok('fase de código ok na Api: dispara', M.faseDisparaAmbiente(cobertos, fase(), ctx))
  ok('fase de código ok no Web: dispara', M.faseDisparaAmbiente(cobertos, fase({ repositorio: 'Ctrle7Web' }), ctx))
  ok('repositório NÃO coberto (o legado): não dispara', !M.faseDisparaAmbiente(cobertos, fase({ repositorio: 'Ctrle7' }), ctx))
  ok('sem o campo no projeto: não dispara nunca', !M.faseDisparaAmbiente(undefined, fase(), ctx) && !M.faseDisparaAmbiente([], fase(), ctx))
  ok('fase de ambiente, de documentação, só comentário e medição: não disparam', !M.faseDisparaAmbiente(cobertos, fase({ tipo: 'ambiente' }), ctx) && !M.faseDisparaAmbiente(cobertos, fase({ documentacao: true }), ctx) && !M.faseDisparaAmbiente(cobertos, fase({ so_comentario: true }), ctx) && !M.faseDisparaAmbiente(cobertos, fase({ medicao: true }), ctx))
  ok('fase que não está ok (ainda em curso): não dispara', !M.faseDisparaAmbiente(cobertos, fase({ estado: 'em-curso' }), ctx))
  ok('fase "já existia" sem arquivo tocado (nada novo): não dispara', !M.faseDisparaAmbiente(cobertos, fase({ arquivosTocados: [] }), ctx))
  ok('fase sem repositório num projeto com vários: vale pelo que a atividade já tocou', M.faseDisparaAmbiente(cobertos, fase({ repositorio: undefined }), ctx) && !M.faseDisparaAmbiente(cobertos, fase({ repositorio: undefined }), { ...ctx, tocadosPelaAtividade: ['Ctrle7'] }))
  ok('projeto de pasta só: a fase sem repositório vale como a pasta', M.faseDisparaAmbiente(['rein'], fase({ repositorio: undefined }), { multi: false, nomeDaPasta: 'rein', tocadosPelaAtividade: [] }) && !M.faseDisparaAmbiente(['outra'], fase({ repositorio: undefined }), { multi: false, nomeDaPasta: 'rein', tocadosPelaAtividade: [] }))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(3) o ciclo com subidor falso: sobe, reinicia, não empilha, grava a foto da entrega, cai e encerra')
function subidorFalso() {
  const chamadas = []
  const pendentes = []
  return {
    chamadas,
    subir: (alvo) =>
      new Promise((resolve) => {
        chamadas.push(alvo)
        pendentes.push(resolve)
      }),
    /** Termina a volta mais antiga ainda aberta. */
    termina(resultado) {
      const r = pendentes.shift()
      if (!r) throw new Error('nenhuma subida em andamento')
      r(resultado)
    },
    abertas: () => pendentes.length
  }
}
const preview = (sha, extra = {}) => ({ pid: process.pid, base: '/preview/ativ/', url: 'http://127.0.0.1:47840/preview/ativ/entrar?cliente=demo', rotas: [{ prefixo: '/' }], refs: { Ctrle7Api: sha, Ctrle7Web: `${sha}-web` }, subiuEm: '2026-11-15T11:00:00.000Z', ttlMin: 1440, log: '', ...extra })
const subiu = (sha) => ({ ok: true, preview: preview(sha), origens: [], reiniciado: false, repositorio: 'Ctrle7Web' })
{
  const pasta = pastaNova('ativ-ciclo')
  const f = subidorFalso()
  const derrubadas = []
  const amb = M.criarAmbienteDaAtividade({ subir: f.subir, derrubar: async (p) => void derrubadas.push(p) })
  const alvo = { pasta, slug: 'ativ' }

  amb.aoFaseDeCodigoOk(alvo)
  await soltar()
  ok('a primeira fase ok: o estado é "subindo" (com a raiz do preview) e o subidor foi chamado uma vez', lerEstado(pasta).estado === 'subindo' && lerEstado(pasta).url.endsWith('/preview/ativ/') && f.chamadas.length === 1, JSON.stringify(lerEstado(pasta)))
  ok('a chamada não segura a perna: voltou antes de a subida terminar', amb.emAndamento(pasta))
  f.termina(subiu('aaa'))
  await soltar()
  let e = lerEstado(pasta)
  ok('terminou: "de-pe", com a entrada de demonstração, a foto das árvores, a hora e o repositório', e.estado === 'de-pe' && e.entrada.includes('/entrar?cliente=demo') && e.foto.Ctrle7Api === 'aaa' && typeof e.em === 'string' && e.repositorio === 'Ctrle7Web' && !('motivo' in e), JSON.stringify(e))
  ok('e o ciclo se fechou (nada em andamento)', !amb.emAndamento(pasta))

  amb.aoFaseDeCodigoOk(alvo)
  await soltar()
  ok('a fase seguinte REINICIA: estado "reiniciando", os dados do ambiente anterior ficam à vista', lerEstado(pasta).estado === 'reiniciando' && lerEstado(pasta).entrada.includes('/entrar') && f.chamadas.length === 2)
  // três fases ok enquanto o reinício está em curso: uma volta a mais, não três
  amb.aoFaseDeCodigoOk(alvo)
  amb.aoFaseDeCodigoOk(alvo)
  amb.aoFaseDeCodigoOk(alvo)
  await soltar()
  ok('pedidos durante o reinício não empilham: nenhuma subida nova ainda', f.chamadas.length === 2 && f.abertas() === 1)
  f.termina(subiu('bbb'))
  await soltar()
  e = lerEstado(pasta)
  ok('terminou a volta, e o ambiente segue "reiniciando" (a foto nasceu velha), com UMA volta a mais rodando', e.estado === 'reiniciando' && f.chamadas.length === 3 && f.abertas() === 1, JSON.stringify(e))
  f.termina(subiu('ccc'))
  await soltar()
  e = lerEstado(pasta)
  ok('depois da volta extra: de pé na foto mais nova, e só 3 subidas no total (1 + 1 + a marca única)', e.estado === 'de-pe' && e.foto.Ctrle7Api === 'ccc' && f.chamadas.length === 3 && !amb.emAndamento(pasta), JSON.stringify(e))

  // entrega à QA
  amb.aoEntregarParaQa(alvo)
  await soltar()
  f.termina(subiu('ddd'))
  await soltar()
  e = lerEstado(pasta)
  ok('entrega à QA: reinicia no código final e grava a foto em `entrega`', e.estado === 'de-pe' && e.entrega?.foto?.Ctrle7Api === 'ddd' && typeof e.entrega.em === 'string' && f.chamadas.length === 4, JSON.stringify(e))
  // entrega que chega com um reinício de fase já em curso: a foto da entrega é a da volta que começa DEPOIS
  amb.aoFaseDeCodigoOk(alvo)
  await soltar()
  amb.aoEntregarParaQa(alvo)
  await soltar()
  f.termina(subiu('eee'))
  await soltar()
  e = lerEstado(pasta)
  ok('entrega durante um reinício em curso: a volta que já rodava não vale como entrega (segue "reiniciando")', e.estado === 'reiniciando' && e.entrega?.foto?.Ctrle7Api === 'ddd', JSON.stringify(e))
  f.termina(subiu('fff'))
  await soltar()
  e = lerEstado(pasta)
  ok('...e a volta seguinte é a da entrega: a foto dela é a nova', e.estado === 'de-pe' && e.entrega.foto.Ctrle7Api === 'fff', JSON.stringify(e))
  // fase de código depois da QA: a foto da entrega deixa de valer
  amb.aoFaseDeCodigoOk(alvo)
  await soltar()
  f.termina(subiu('ggg'))
  await soltar()
  ok('fase de código depois da entrega invalida a foto dela (`entrega` some)', lerEstado(pasta).entrega === undefined && lerEstado(pasta).foto.Ctrle7Api === 'ggg')
  // subir_preview manual passa pelo mesmo ciclo e devolve o resultado
  const manual = amb.subirAgora(alvo)
  await soltar()
  f.termina(subiu('hhh'))
  const r = await manual
  ok('subir_preview manual usa o mesmo ciclo e devolve o resultado', r.ok && r.preview.refs.Ctrle7Api === 'hhh' && lerEstado(pasta).estado === 'de-pe')
  ok('nenhum arquivo temporário sobra na pasta (gravação por rename)', !readdirSync(pasta).some((n) => n.endsWith('.tmp')), readdirSync(pasta).join())

  // fechamento
  amb.aoFaseDeCodigoOk(alvo)
  await soltar()
  const fechando = amb.fechar(pasta)
  await soltar()
  ok('fechar com subida em curso espera ela terminar antes de derrubar', derrubadas.length === 0)
  f.termina(subiu('iii'))
  await fechando
  e = lerEstado(pasta)
  ok('depois: derrubou, marcou "encerrado", e o resultado da volta que acabou não ressuscita o ambiente', derrubadas.length === 1 && derrubadas[0] === pasta && e.estado === 'encerrado' && !amb.emAndamento(pasta), JSON.stringify(e))
  amb.aoFaseDeCodigoOk(alvo)
  await soltar()
  ok('uma atividade encerrada que volta ao trabalho (merge devolvido) sobe de novo como "subindo"', lerEstado(pasta).estado === 'subindo')
  f.termina(subiu('jjj'))
  await soltar()
}
{
  // falha de subida
  const pasta = pastaNova('ativ-caiu')
  const amb = M.criarAmbienteDaAtividade({ subir: async () => ({ ok: false, motivo: 'o comando saiu (código 3) antes de ficar pronto: '.padEnd(500, 'x') }), derrubar: async () => {} })
  amb.aoFaseDeCodigoOk({ pasta, slug: 'ativ' })
  await soltar()
  await soltar()
  const e = lerEstado(pasta)
  ok('subida que falha vira "caiu" com o motivo curto (até 300 caracteres)', e.estado === 'caiu' && e.motivo.startsWith('o comando saiu') && e.motivo.length <= 300, JSON.stringify(e))
  // subidor que lança
  const pasta2 = pastaNova('ativ-lanca')
  const amb2 = M.criarAmbienteDaAtividade({ subir: async () => { throw new Error('boom') }, derrubar: async () => {} })
  amb2.aoFaseDeCodigoOk({ pasta: pasta2, slug: 'ativ' })
  await soltar()
  await soltar()
  ok('subidor que lança também vira "caiu", sem derrubar a ponte', lerEstado(pasta2).estado === 'caiu' && lerEstado(pasta2).motivo.includes('boom'))
  // projeto sem ambiente: fechar não inventa registro
  const pasta3 = pastaNova('ativ-sem')
  const amb3 = M.criarAmbienteDaAtividade({ subir: async () => ({ ok: false, motivo: 'x' }), derrubar: async () => {} })
  await amb3.fechar(pasta3)
  ok('fechar onde nunca houve ambiente não cria preview-ativo.json (projeto sem o campo fica como era)', !readdirSync(pasta3).includes('preview-ativo.json'))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(4) a prova de tela espera o ambiente subindo/reiniciando, com teto, e só recusa o velho se ele estiver de pé')
{
  const pasta = pastaNova('ativ-espera')
  const raiz = 'http://127.0.0.1:47840/preview/ativ/'
  const registro = (estado, extra = {}) => writeFileSync(join(pasta, 'preview-ativo.json'), JSON.stringify({ url: raiz, entrada: `${raiz}entrar?cliente=demo`, login: 'preview', subidoEm: 'x', estado, em: 'x', dono: process.pid, ...extra }), 'utf8')
  // o processo "de pé" é o desta suíte (pid vivo), para `previewDePe` enxergar
  writeFileSync(join(pasta, 'preview.json'), JSON.stringify({ pid: process.pid, base: '/preview/ativ/', url: `${raiz}entrar?cliente=demo`, rotas: [], refs: {}, subiuEm: 'x', ttlMin: 60, log: '' }), 'utf8')
  const passos = [{ acao: 'abrir', url: `${raiz}entrar?cliente=demo` }]
  const parada = () => 'PAROU AQUI (passou da espera e da conferência de preview velho)'

  registro('reiniciando')
  let dormidas = 0
  const dormir = async () => {
    dormidas++
    if (dormidas === 3) registro('de-pe')
  }
  const r1 = await N.executarNaTela({ navegadorMjs: 'x', pastaDaAtividade: pasta, apelido: 'a', passos, config: null, hostsExtras: [], antesDeAbrir: parada, esperaDoAmbiente: { dormir } })
  ok('"reiniciando": espera (3 voltas aqui) e segue — não recusa como "preview velho" nem como "host fora"', dormidas === 3 && r1.recusada && r1.texto.includes('PAROU AQUI'), r1.texto)

  registro('subindo')
  dormidas = 0
  const r2 = await N.executarNaTela({ navegadorMjs: 'x', pastaDaAtividade: pasta, apelido: 'a', passos, config: null, hostsExtras: [], antesDeAbrir: parada, esperaDoAmbiente: { tetoMs: 2000, dormir: async () => void dormidas++ } })
  ok('"subindo" que não termina: recusa com o motivo depois do teto, dizendo que não conta nas tentativas', r2.recusada && /ainda está subindo depois de 2 s/.test(r2.texto) && /não conta nas tentativas/.test(r2.texto) && dormidas === 4, r2.texto)

  registro('caiu', { motivo: 'o comando saiu (código 3)' })
  const r3 = await N.executarNaTela({ navegadorMjs: 'x', pastaDaAtividade: pasta, apelido: 'a', passos, config: null, hostsExtras: [], antesDeAbrir: parada, esperaDoAmbiente: { dormir: async () => { throw new Error('não deveria esperar') } } })
  ok('"caiu": recusa na hora, com o motivo e o caminho (subir_preview)', r3.recusada && r3.texto.includes('caiu (o comando saiu (código 3))') && r3.texto.includes('subir_preview'), r3.texto)

  registro('de-pe')
  const r4 = await N.executarNaTela({ navegadorMjs: 'x', pastaDaAtividade: pasta, apelido: 'a', passos, config: null, hostsExtras: M.hostsDoAmbienteDePe(pasta), antesDeAbrir: parada, esperaDoAmbiente: { dormir: async () => { throw new Error('não deveria esperar') } } })
  ok('"de-pe": segue direto, sem espera', r4.recusada && r4.texto.includes('PAROU AQUI'), r4.texto)

  registro('reiniciando')
  const r5 = await N.executarNaTela({
    navegadorMjs: 'x',
    pastaDaAtividade: pasta,
    apelido: 'a',
    passos: [{ acao: 'abrir', url: 'http://127.0.0.1:47840/outra-coisa/' }],
    config: null,
    hostsExtras: [],
    esperaDoAmbiente: { dormir: async () => { throw new Error('prova fora do ambiente não espera') } }
  })
  ok('prova numa URL que NÃO é do ambiente (teste05, homologação) não espera por ele', r5.recusada && !r5.texto.includes('reiniciando'), r5.texto)

  // dono morto: o estado "reiniciando" é lixo de uma ponte que caiu — não prende a prova
  registro('reiniciando', { dono: 2147483000 })
  const e6 = await N.aguardarAmbienteDaUrl(pasta, [`${raiz}entrar`], { dormir: async () => { throw new Error('não deveria esperar') } })
  ok('estado "reiniciando" de uma ponte que já morreu não prende a prova (dono sem processo)', e6 === null, JSON.stringify(e6))

  // a espera em si
  registro('reiniciando')
  let n = 0
  const e7 = await M.esperarAmbiente(pasta, { tetoMs: 10_000, passoMs: 1000, dormir: async () => { if (++n === 2) registro('de-pe') } })
  ok('esperarAmbiente devolve esperou=true e o estado final', e7.esperou && !e7.esgotou && e7.estado === 'de-pe', JSON.stringify(e7))
  const e8 = await M.esperarAmbiente(pasta)
  ok('de pé: não espera nada', !e8.esperou && !e8.esgotou)
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(5) a fiação em arquiteta.ts: onde dispara, onde derruba, e a descrição de subir_preview')
{
  const fonte = readFileSync('src/main/arquiteta.ts', 'utf8').replace(/\r\n/g, '\n')
  const conta = (re) => (fonte.match(re) ?? []).length
  ok('as duas portas do julgamento (julgar_fase e marcar_fase) disparam o ambiente', conta(/dispararAmbienteNaFase\(opts, ativaAgora, faseFechada\)/g) === 2)
  ok('a entrega à QA reinicia o ambiente só quando a atividade foi para a QA', /if \(depois\?\.estado === 'qa'\) \{[^}]*reiniciarAmbienteNaEntregaAQa\(opts, depois\)/s.test(fonte))
  ok('gate do merge, conclusão e cancelamento derrubam pelo controlador', conta(/await ambienteDaSessao\(opts\)\.fechar\(a\.pasta\)/g) === 3)
  ok('nenhuma derrubada direta sobrou fora do subidor (derrubarPreview só no controlador)', conta(/await derrubarPreview\(a\.pasta\)/g) === 0 && /derrubar: \(pasta\) => derrubarPreview\(pasta\)/.test(fonte))
  ok('o cartão do merge reusa o ambiente de pé em vez de varrer e subir outro', /ambienteDaAtividade\?\.repositorios\.length\) \{\n\s+await esperarAmbiente\(a\.pasta\)/.test(fonte))
  ok('a prova de tela, ver_tela e chamar_api esperam o ambiente antes de decidir login e hosts', conta(/aguardarAmbienteDaUrl\(/g) === 3)
  ok('subir_preview diz, numa frase, que é o caso raro', /Caso raro: nos repositórios que o projeto declara como ambiente da atividade/.test(fonte))
  const ponte = readFileSync('ponte/mudancas-da-plataforma.md', 'utf8').replace(/\r\n/g, '\n')
  const entrada = /## 2026-11-15 \d\d:\d\d\nO ambiente da atividade sobe e reinicia sozinho[^\n]*\n/.exec(ponte)
  ok('a entrada em mudancas-da-plataforma.md existe e tem até 450 caracteres', !!entrada && entrada[0].split('\n')[1].length <= 450, entrada?.[0].length)
}

console.log(falhas ? `\n${falhas} falha(s) de ${total}` : `\ntudo certo (${total} casos)`)
process.exit(falhas ? 1 : 0)
