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
 *  (4b) rodada 4 da REIN (15/11): a espera com login do preview, a entrega à QA que só reinicia com a árvore mudada e o ERR_NETWORK_CHANGED repetido uma vez;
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
const AP = await empacotar('src/main/ambienteDoProjeto.ts', 'ambiente-do-projeto.mjs')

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
  const finais = []
  const amb = M.criarAmbienteDaAtividade({ subir: f.subir, derrubar: async (p, o) => void (derrubadas.push(p), finais.push(!!o?.final)) })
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
  // 15/11 (Onda 0): o que está SUBINDO cai já (o pid está no disco) — esperar a subida de até 12 min para só então derrubar era o fechamento mais lento.
  ok('fechar com subida em curso derruba JÁ o que está subindo (derrubada comum, não final) e espera a volta acabar', derrubadas.length === 1 && finais[0] === false)
  f.termina(subiu('iii'))
  await fechando
  e = lerEstado(pasta)
  ok('depois: derrubou DE VEZ (final), marcou "encerrado" e tirou jaFicouDePe, e o resultado da volta que acabou não ressuscita o ambiente', derrubadas.length === 2 && derrubadas[1] === pasta && finais[1] === true && e.jaFicouDePe === undefined && e.estado === 'encerrado' && !amb.emAndamento(pasta), JSON.stringify(e))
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
console.log('\n(3b) 28/11: a falha de subida DO AMBIENTE vai para a memória do projeto no ponto único (volta), e a subida que dá certo a apaga')
{
  const SEMCOMPOSER = 'o comando saiu (código 127) antes de ficar pronto: OCI runtime exec failed: exec: "composer": executable file not found in $PATH'
  const home = pastaNova('home-memoria')
  const ficam = { home, apelido: 'empacotador' }
  const sobe = (motivo) => ({ subir: async () => (motivo ? { ok: false, motivo } : subiu('zzz')), derrubar: async () => {} })
  const fases = { pendentes: true }
  const montar = (motivo) => M.criarAmbienteDaAtividade({ ...sobe(motivo), memoriaDoProjeto: { ...ficam, antesDoCodigo: () => fases.pendentes } })
  const nova = (nome) => ({ pasta: pastaNova(nome), slug: nome })

  // falha do ambiente: grava no projeto e guarda a classificação no registro da atividade
  const a1 = nova('lab-preview-1')
  const r1 = await montar(SEMCOMPOSER).subirAgora(a1)
  const fora1 = AP.ambienteDoProjetoFora(home, 'empacotador')
  ok('subida que falha por falta do `composer` grava a memória do projeto (causa, ferramenta, atividade)', !r1.ok && fora1?.causa === 'ferramenta-ausente' && fora1.ferramenta === 'composer' && fora1.atividade === 'lab-preview-1' && fora1.vezes === 1, JSON.stringify(fora1))
  const reg1 = lerEstado(a1.pasta)
  ok('...e o registro da atividade guarda o que a classificação disse (do ambiente, causa, ferramenta, repetir não adianta)', reg1.estado === 'caiu' && reg1.falha?.doAmbiente === true && reg1.falha.causa === 'ferramenta-ausente' && reg1.falha.ferramenta === 'composer' && reg1.falha.repetirNaoAdianta === true, JSON.stringify(reg1))
  // a mesma causa em outra atividade continua a sequência
  const a2 = nova('lab-preview-2')
  await montar(SEMCOMPOSER).subirAgora(a2)
  const fora2 = AP.ambienteDoProjetoFora(home, 'empacotador')
  ok('a mesma causa em outra atividade continua a sequência (2 subidas, 2 atividades)', fora2?.vezes === 2 && fora2.atividades.join() === 'lab-preview-1,lab-preview-2', JSON.stringify(fora2))
  // subida que dá certo apaga, e o registro da atividade perde a classificação
  const rOk = await montar(null).subirAgora(a2)
  ok('subida que dá certo apaga a memória do projeto', rOk.ok && AP.ambienteDoProjetoFora(home, 'empacotador') === null)
  ok('...e o registro da atividade volta a "de pé" sem a classificação da falha', lerEstado(a2.pasta).estado === 'de-pe' && lerEstado(a2.pasta).falha === undefined)

  // parada pedida pela plataforma: não grava (nem classificação na atividade)
  const a3 = nova('lab-preview-3')
  await montar('o comando saiu (código -1) antes de ficar pronto: [preview] pedido de parar — derrubando contêiner e build…').subirAgora(a3)
  ok('a parada pedida pela plataforma NÃO grava a memória do projeto nem a classificação', AP.ambienteDoProjetoFora(home, 'empacotador') === null && lerEstado(a3.pasta).estado === 'caiu' && lerEstado(a3.pasta).falha === undefined && lerEstado(a3.pasta).motivo.includes('não é falha do ambiente'), JSON.stringify(lerEstado(a3.pasta)))

  // falha que pode ser do código (texto desconhecido, depois de fase de código): não grava; a classificação na atividade diz "não é do ambiente"
  const a4 = nova('lab-preview-4')
  fases.pendentes = false
  await montar('o build do front falhou: TS2304 Cannot find name x').subirAgora(a4)
  ok('falha que pode ser do código (texto desconhecido, com fase de código começada) NÃO grava a memória do projeto', AP.ambienteDoProjetoFora(home, 'empacotador') === null && lerEstado(a4.pasta).falha?.doAmbiente === false, JSON.stringify(lerEstado(a4.pasta)))

  // texto desconhecido ANTES do código (pré-aquecimento: nenhuma fase começou, ambiente nunca de pé, nenhum pedido de fase): conta como do ambiente
  const a5 = nova('lab-preview-5')
  fases.pendentes = true
  await montar('o comando saiu (código 1) antes de ficar pronto: algo que ninguém previu').subirAgora(a5)
  ok('texto desconhecido na subida ANTES de qualquer fase de código conta como do ambiente (causa antes-do-codigo)', AP.ambienteDoProjetoFora(home, 'empacotador')?.causa === 'antes-do-codigo')
  AP.registrarSubidaDoAmbienteDoProjeto(home, 'empacotador')
  // ...mas a subida pedida por uma fase (reiniciarDaFase) nunca é "antes do código", mesmo com as fases pendentes no retrato
  const a6 = nova('lab-preview-6')
  await montar('o comando saiu (código 1) antes de ficar pronto: algo que ninguém previu').reiniciarDaFase(a6)
  ok('...mas a subida pedida por uma fase de código NÃO é "antes do código": texto desconhecido não grava', AP.ambienteDoProjetoFora(home, 'empacotador') === null)
  // sem a dependência (testes antigos, derrubada avulsa) nada se grava
  const a7 = nova('lab-preview-7')
  await M.criarAmbienteDaAtividade({ ...sobe(SEMCOMPOSER) }).subirAgora(a7)
  ok('sem `memoriaDoProjeto` o ciclo é o de sempre: nada gravado', AP.ambienteDoProjetoFora(home, 'empacotador') === null && lerEstado(a7.pasta).estado === 'caiu')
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
console.log('\n(4b) rodada 4 da REIN (15/11), item 6: a prova com login do preview espera o ambiente montando; a entrega à QA só reinicia se a árvore mudou')
{
  // 6a: `entrar_como: preview` cujos passos não abrem URL nenhuma: a URL do login é do ambiente e conta para a espera.
  const pasta = pastaNova('ativ-espera-login')
  const raiz = 'http://127.0.0.1:47840/preview/ativ/'
  const registro = (estado, extra = {}) => writeFileSync(join(pasta, 'preview-ativo.json'), JSON.stringify({ url: raiz, entrada: `${raiz}entrada/`, login: 'preview', subidoEm: 'x', estado, em: 'x', dono: process.pid, ...extra }), 'utf8')
  writeFileSync(join(pasta, 'preview.json'), JSON.stringify({ pid: process.pid, base: '/preview/ativ/', url: `${raiz}entrada/`, rotas: [], refs: {}, subiuEm: 'x', ttlMin: 60, log: '' }), 'utf8')
  const config = { logins: { preview: { descricao: 'preview', url: `${raiz}entrada/`, passos: [{ acao: 'esperar', alvo: 'Início', ms: 1000 }], entrouQuando: { texto: 'Início' }, hosts: ['127.0.0.1:47840'], semSegredos: true } } }
  registro('reiniciando')
  let dormidas = 0
  const r = await N.executarNaTela({
    navegadorMjs: 'x',
    pastaDaAtividade: pasta,
    apelido: 'a',
    passos: [{ acao: 'esperar', ms: 100 }],
    entrarComo: 'preview',
    config,
    hostsExtras: [],
    antesDeAbrir: () => 'PAROU AQUI (passou da espera)',
    esperaDoAmbiente: { dormir: async () => { if (++dormidas === 2) registro('de-pe') } }
  })
  ok('6a: login "preview" sem passo de abrir, ambiente reiniciando: espera (2 voltas) e só então segue', dormidas === 2 && r.recusada && r.texto.includes('PAROU AQUI'), r.texto)
  const fonte = readFileSync('src/main/arquiteta.ts', 'utf8').replace(/\r\n/g, '\n')
  ok('6a: o wrapper de testar_na_tela também conta o `entrar_como: preview` como URL do ambiente', /aguardarAmbienteDaUrl\(a\.pasta, \[url_inicial,[^\n]*entrar_como === LOGIN_DO_PREVIEW/.test(fonte))

  // 6b: a entrega à QA com o ambiente de pé sobre a árvore de agora não reinicia; com a árvore mudada, reinicia.
  const f = subidorFalso()
  const pasta2 = pastaNova('ativ-entrega-em-dia')
  let emDia = true
  const amb = M.criarAmbienteDaAtividade({ subir: f.subir, derrubar: async () => {}, emDia: () => emDia })
  const alvo = { pasta: pasta2, slug: 'ativ' }
  amb.aoFaseDeCodigoOk(alvo)
  await soltar()
  f.termina(subiu('aaa'))
  await soltar()
  ok('6b (premissa): ambiente de pé na foto aaa, uma subida', lerEstado(pasta2).estado === 'de-pe' && f.chamadas.length === 1)
  amb.aoEntregarParaQa(alvo)
  await soltar()
  const e = lerEstado(pasta2)
  ok('6b: entrega à QA com a árvore igual à da foto: NÃO reinicia (continua de pé, sem subida nova) e grava a foto da entrega', e.estado === 'de-pe' && f.chamadas.length === 1 && f.abertas() === 0 && e.entrega?.foto?.Ctrle7Api === 'aaa' && typeof e.entrega.em === 'string', JSON.stringify(e))
  emDia = false
  amb.aoEntregarParaQa(alvo)
  await soltar()
  ok('6b: com a árvore mudada desde a foto, reinicia como sempre', lerEstado(pasta2).estado === 'reiniciando' && f.chamadas.length === 2)
  f.termina(subiu('bbb'))
  await soltar()
  ok('6b: ...e a foto da entrega é a da volta nova', lerEstado(pasta2).entrega?.foto?.Ctrle7Api === 'bbb')
  // emDia que lança ou ambiente que não está de pé: reinicia (na dúvida, reinicia)
  const pasta3 = pastaNova('ativ-entrega-duvida')
  const f3 = subidorFalso()
  const amb3 = M.criarAmbienteDaAtividade({ subir: f3.subir, derrubar: async () => {}, emDia: () => true })
  amb3.aoEntregarParaQa({ pasta: pasta3, slug: 'ativ' })
  await soltar()
  ok('6b: sem ambiente de pé (nunca subiu), a entrega sobe como sempre mesmo com emDia verdadeiro', f3.chamadas.length === 1 && lerEstado(pasta3).estado === 'subindo')
  // a comparação de verdade: previewEmDiaComAArvore compara a ÁRVORE git, não o commit, e na dúvida diz que NÃO está em dia
  const pasta4 = pastaNova('ativ-arvore')
  writeFileSync(join(pasta4, 'preview.json'), JSON.stringify({ pid: process.pid, base: '/preview/ativ/', url: `${raiz}x`, rotas: [], refs: { Api: 'sha-da-foto' }, arvores: { Api: pasta4 }, subiuEm: 'x', ttlMin: 60, log: '' }), 'utf8')
  ok('6b: árvore que não se consegue fotografar = não está em dia (reinicia)', P.previewEmDiaComAArvore(pasta4, () => ({ ok: false, motivo: 'sem git' })) === false)
  ok('6b: preview sem registro de árvores (preview do merge, antigo) = não está em dia', P.previewEmDiaComAArvore(pastaNova('ativ-sem-registro')) === false)
  const fonteAmb = readFileSync('src/main/arquiteta.ts', 'utf8').replace(/\r\n/g, '\n')
  ok('6b: o ambiente da sessão da Arquiteta injeta previewEmDiaComAArvore como `emDia`', /emDia: \(a\) => previewEmDiaComAArvore\(a\.pasta\)/.test(fonteAmb))

  // 6c: o navegador repete UMA vez o passo que cair em ERR_NETWORK_CHANGED (ponte/navegador.mjs; precisa do build da ponte)
  const { comNovaTentativaDeRede } = await import(pathToFileURL(join(process.cwd(), 'ponte', 'navegador.mjs')).href)
  const pausas = []
  const dormirFalso = async (ms) => void pausas.push(ms)
  let tentativas = 0
  const unica = await comNovaTentativaDeRede(async () => { if (++tentativas === 1) throw new Error('page.goto: net::ERR_NETWORK_CHANGED at http://x/'); return { detalhe: 'ok' } }, { pausaMs: 7, dormir: dormirFalso })
  ok('6c: o passo que cai em ERR_NETWORK_CHANGED é repetido uma vez, depois de uma pausa, e a segunda vale', tentativas === 2 && unica.detalhe === 'ok' && pausas.join() === '7')
  tentativas = 0
  let erroFinal = null
  try {
    await comNovaTentativaDeRede(async () => { tentativas++; throw new Error('net::ERR_NETWORK_CHANGED') }, { pausaMs: 1, dormir: dormirFalso })
  } catch (err) {
    erroFinal = err
  }
  ok('6c: o segundo ERR_NETWORK_CHANGED passa como erro (só UMA repetição)', tentativas === 2 && /ERR_NETWORK_CHANGED/.test(String(erroFinal?.message)))
  tentativas = 0
  let outro = null
  try {
    await comNovaTentativaDeRede(async () => { tentativas++; throw new Error('Timeout 5000ms exceeded') }, { pausaMs: 1, dormir: dormirFalso })
  } catch (err) {
    outro = err
  }
  ok('6c: outro erro (timeout) não é repetido', tentativas === 1 && /Timeout/.test(String(outro?.message)))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(5) a fiação em arquiteta.ts: onde dispara, onde derruba, e a descrição de subir_preview')
{
  const fonte = readFileSync('src/main/arquiteta.ts', 'utf8').replace(/\r\n/g, '\n')
  const conta = (re) => (fonte.match(re) ?? []).length
  ok('as duas portas do julgamento (julgar_fase e marcar_fase) disparam o ambiente', conta(/dispararAmbienteNaFase\(opts, ativaAgora, faseFechada\)/g) === 2)
  ok('a entrega à QA reinicia o ambiente só quando a atividade foi para a QA', /if \(depois\?\.estado === 'qa'\) \{[^}]*reiniciarAmbienteNaEntregaAQa\(opts, depois\)/s.test(fonte))
  ok('gate do merge, conclusão e cancelamento derrubam pelo controlador (e o que sobrar vai ao diário)', conta(/await fecharAmbienteDaAtividade\(opts, a\.pasta\)/g) === 3 && /const r = await ambienteDaSessao\(opts\)\.fechar\(pasta\)/.test(fonte))
  ok('nenhuma derrubada direta sobrou fora do subidor (derrubarPreview só no controlador)', conta(/await derrubarPreview\(a\.pasta\)/g) === 0 && /return derrubarPreview\(pasta, opcoesDaDerrubada\(opts, o\)\)/.test(fonte) && /return derrubarPreview\(pasta, \{ \.\.\.opcoes,/.test(fonte))
  ok('o cartão do merge reusa o ambiente de pé em vez de varrer e subir outro', /ambienteDaAtividade\?\.repositorios\.length\) \{[\s\S]*?const espera = await esperarAmbiente\(a\.pasta/.test(fonte))
  ok('a prova de tela, ver_tela e chamar_api esperam o ambiente antes de decidir login e hosts', conta(/aguardarAmbienteDaUrl\(/g) === 3)
  ok('subir_preview diz, numa frase, que é o caso raro', /Caso raro: nos repositórios que o projeto declara como ambiente da atividade/.test(fonte))
  const ponte = readFileSync('ponte/mudancas-da-plataforma.md', 'utf8').replace(/\r\n/g, '\n')
  const entrada = /## 2026-11-15 \d\d:\d\d\nO ambiente da atividade sobe e reinicia sozinho[^\n]*\n/.exec(ponte)
  ok('a entrada em mudancas-da-plataforma.md existe e tem até 450 caracteres', !!entrada && entrada[0].split('\n')[1].length <= 450, entrada?.[0].length)
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(7) 20/11 — o cartão do merge: preview que sobrevive à devolução e aviso do que a receita não leva')
{
  const ARQ = await empacotar('src/main/arquiteta.ts', 'arquiteta-cartao.mjs')
  const devolver = ARQ.deveDerrubarOAmbienteDoCartaoDoMerge
  ok('7.1: merge aprovado derruba o ambiente (a atividade vai fechar)', devolver({ aprovado: true, texto: 'pode ir' }, false) === true)
  ok('7.2: devolução do cartão (aprovado: false) mantém o ambiente de pé', devolver({ aprovado: false, texto: 'espere, quero ver antes' }, false) === false)
  ok('7.3: resposta que veio do chat (conferência) é devolução: mantém', devolver({ aprovado: false, porChat: true, texto: 'falta X' }, false) === false)
  ok('7.4: aprovado com comentário que pede mudança não faz merge, então mantém', devolver({ aprovado: true, texto: 'Ajuste antes do merge: troque o nome do botão' }, false) === false)
  ok('7.5: rodada de teste (o cartão é o último marco, a ponte fecha) derruba mesmo sem aprovação', devolver({ aprovado: false, texto: 'x' }, true) === true)
  const fonteA = readFileSync('src/main/arquiteta.ts', 'utf8').replace(/\r\n/g, '\n')
  ok('7.6: a fiação: o `finally` do cartão só derruba com o flag, que nasce verdadeiro (erro ao perguntar derruba) e vem da função pura', /let derrubarOAmbiente = true\n\s+try \{[\s\S]{0,4000}derrubarOAmbiente = deveDerrubarOAmbienteDoCartaoDoMerge\(resposta, !!a\.teste\)\n\s+\} finally \{(?:\n\s+\/\/[^\n]*)*\n\s+if \(derrubarOAmbiente\) await fecharAmbienteDaAtividade\(opts, a\.pasta\)/.test(fonteA))
  ok('7.7: o cartão seguinte reinicia o ambiente de pé se a árvore mudou (previewEmDiaComAArvore antes de mostrar o link)', /if \(!previewEmDiaComAArvore\(a\.pasta\)\) \{\n\s+const r = await ambienteDaSessao\(opts\)\.subirAgora\(a\)/.test(fonteA))

  const pub = { ambiente: 'homologacao', repositorios: [{ repositorio: 'Ctrle7Api', base: '6.6.0.1', sha: 'a'.repeat(40), arquivos: ['app/X.php', 'bootstrap/app.php', 'tests/XTest.php'] }] }
  const plano = M.planoDePublicarDepoisDoMerge(pub, { publicacao: { aposMerge: { passos: [{ tipo: 'enviar', origem: 'Ctrle7Api/app', destino: '/srv/api/app.novo' }, { tipo: 'enviar', origem: 'Ctrle7Api/routes', destino: '/srv/api/routes.novo' }], conferir: [] } } })
  const R = await empacotar('src/main/receitaDePublicacao.ts', 'receita-cartao.mjs')
  const naoLevados = [{ repositorio: 'Ctrle7Api', arquivos: R.arquivosQueAReceitaNaoLeva(pub.repositorios[0].arquivos, plano.plano.passos, 'Ctrle7Api') }]
  const comAviso = M.blocoDoCartaoDoMergeComAPublicacao([{ publicacao: pub, plano, autorizada: true, naoLevados }])
  ok('7.8: o cartão avisa "mudou e a receita não leva" com o arquivo, antes do ok, sem recusar', /mudou e a receita não leva: `bootstrap\/app\.php`/.test(comAviso) && !/XTest|app\/X\.php/.test(comAviso.split('mudou e a receita não leva')[1]) && comAviso.includes('Com o seu ok, a plataforma publica'), comAviso)
  const semAviso = M.blocoDoCartaoDoMergeComAPublicacao([{ publicacao: pub, plano, autorizada: true }])
  ok('7.9: sem arquivo fora da receita o cartão sai como sempre (nenhum aviso)', !semAviso.includes('a receita não leva') && M.blocoDoCartaoDoMergeComAPublicacao([{ publicacao: pub, plano, autorizada: true, naoLevados: [{ repositorio: 'Ctrle7Api', arquivos: [] }] }]) === semAviso)
  ok('7.10: a fiação: o cartão calcula o aviso do plano montado com o diff do merge', /arquivosQueAReceitaNaoLeva\(r\.arquivos \?\? \[\], montado\.plano\.passos, r\.repositorio\)/.test(fonteA))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(8) 28/11/2026: `copiaDoBanco` e `copia_nova` (refazer a cópia do banco do ambiente, uma vez, pelo comando do projeto)')
{
  const projeto = pastaNova('proj-copia')
  mkdirSync(join(projeto, 'docs', '.IA', 'environment'), { recursive: true })
  const grava = (obj) => writeFileSync(join(projeto, 'docs', '.IA', 'environment', 'preview.json'), JSON.stringify(obj), 'utf8')
  grava({ comando: 'x', copiaDoBanco: { envParaRefazer: { LAB_COPIA_PRAZO_MIN: '0', minuscula: '1', LAB_NUM: 3, LAB_QUEBRA: 'a\nb' } } })
  ok('8.1: o campo válido entra; nome torto, valor que não é texto e valor com quebra de linha ficam fora', JSON.stringify(P.lerConfigPreview(projeto).copiaDoBanco) === '{"envParaRefazer":{"LAB_COPIA_PRAZO_MIN":"0"}}', JSON.stringify(P.lerConfigPreview(projeto)))
  grava({ comando: 'x' })
  ok('8.2: sem o campo, nada muda', P.lerConfigPreview(projeto).copiaDoBanco === undefined)
  for (const torto of [{ envParaRefazer: [] }, { envParaRefazer: 'LAB=1' }, { envParaRefazer: {} }, { envParaRefazer: { a: 'b' } }, 'x', 7, null]) {
    grava({ comando: 'x', copiaDoBanco: torto })
    if (P.lerConfigPreview(projeto).copiaDoBanco !== undefined) ok(`8.3: campo torto ${JSON.stringify(torto)} equivale a não declarar`, false, JSON.stringify(P.lerConfigPreview(projeto)))
  }
  ok('8.3: campo torto (lista, texto, vazio, nome minúsculo, número, nulo) equivale a não declarar', true)

  // O comando de verdade: um processo que devolve, na entrada, o valor que LAB_COPIA_PRAZO_MIN tinha no ambiente dele.
  const script = join(dir, 'sobe-lab.mjs')
  writeFileSync(script, `console.log('MIKOSHI-PREVIEW ' + JSON.stringify({ rotas: [{ prefixo: '/' }], entrada: 'prazo=' + (process.env.LAB_COPIA_PRAZO_MIN ?? 'ausente') }))\nsetInterval(() => {}, 1000)\n`, 'utf8')
  const comando = `"${process.execPath}" "${script}"`
  const config = { comando, env: { LAB_COPIA_PRAZO_MIN: '720' }, copiaDoBanco: { envParaRefazer: { LAB_COPIA_PRAZO_MIN: '0' } } }
  const pasta = pastaNova('ativ-copia-nova')
  const base = { config, cwd: dir, pastaAtividade: pasta, slug: 'ativ', repos: [{ nome: 'web', pasta: '/x/web' }], fotografar: () => ({ ok: true, sha: 'aaa', limpa: true, arquivos: 0 }), prepararCache: () => ({ dir: join(pasta, 'preview-cache'), buildCompartilhado: true }), prazoMs: 10_000 }
  const normal = await P.subirPreviewDaArvore({ ...base })
  ok('8.4: subida normal: o comando recebe só o `env` do projeto', normal.ok && normal.preview.url.endsWith('prazo=720'), JSON.stringify(normal))
  const nova = await P.subirPreviewDaArvore({ ...base, copiaNova: true })
  ok('8.5: subida com copiaNova: as variáveis de refazer vão por cima do `env`, e o log diz que a cópia foi refeita', nova.ok && nova.preview.url.endsWith('prazo=0') && /cópia do banco REFEITA/.test(readFileSync(join(pasta, 'preview.log'), 'utf8')), JSON.stringify(nova))
  // 29/11 (rodada de teste 18): a subida com cópia nova refaz o banco, como a primeira; com o teto de 6 min do reinício a segunda da rodada estourou.
  ok('8.5b: a subida com copiaNova leva o teto da primeira subida (12 min), e o log diz por quê', P.tetoDaSubida({ copiaNova: true }).ms === P.PRAZO_PRIMEIRA_SUBIDA_MS && P.PRAZO_PRIMEIRA_SUBIDA_MS === 12 * 60_000 && /\(reinício com a cópia do banco refeita\)/.test(readFileSync(join(pasta, 'preview.log'), 'utf8')), readFileSync(join(pasta, 'preview.log'), 'utf8').slice(0, 600))
  const seguinte = await P.subirPreviewDaArvore({ ...base })
  ok('8.6: a subida seguinte, sem o pedido, volta ao normal (não é estado)', seguinte.ok && seguinte.preview.url.endsWith('prazo=720') && !/REFEITA/.test(readFileSync(join(pasta, 'preview.log'), 'utf8')), JSON.stringify(seguinte))
  ok('8.6b: ...e volta ao teto do reinício (6 min); a primeira subida segue com 12', P.tetoDaSubida({}).ms === P.PRAZO_PREVIEW_DA_ARVORE_MS && P.PRAZO_PREVIEW_DA_ARVORE_MS === 6 * 60_000 && P.tetoDaSubida({ primeiraSubida: true, copiaNova: true }).rotulo.startsWith('primeira subida') && /\(reinício\)/.test(readFileSync(join(pasta, 'preview.log'), 'utf8')), readFileSync(join(pasta, 'preview.log'), 'utf8').slice(0, 600))
  await P.derrubarPreview(pasta)
  const semCampo = await P.subirPreviewDaArvore({ ...base, config: { comando, env: config.env }, copiaNova: true })
  ok('8.7: copiaNova num projeto sem o campo: recusa dizendo que não declara, e nada sobe', !semCampo.ok && /não declara como refazer a cópia/.test(semCampo.motivo) && P.previewDePe(pasta) === null, JSON.stringify(semCampo))

  // O ciclo: o pedido chega ao subidor SÓ naquela volta; subirAgora nunca é dispensado por "árvore em dia"; o pedido não se perde se entra num ciclo em andamento.
  const opcoesVistas = []
  const pend = []
  const subidor = (alvo, opcoes) => new Promise((resolve) => (opcoesVistas.push(opcoes ?? null), pend.push(resolve)))
  const alvoC = { pasta: pastaNova('ativ-ciclo-copia'), slug: 'ativ' }
  const amb = M.criarAmbienteDaAtividade({ subir: subidor, derrubar: async () => {}, emDia: () => true })
  const p1 = amb.subirAgora(alvoC)
  await soltar()
  pend.shift()(subiu('aaa'))
  await p1
  const p2 = amb.subirAgora(alvoC, { copiaNova: true })
  await soltar()
  ok('8.8: com o ambiente de pé e "em dia", subirAgora com copiaNova sobe mesmo assim, levando o pedido', opcoesVistas.length === 2 && opcoesVistas[0] === null && opcoesVistas[1]?.copiaNova === true, JSON.stringify(opcoesVistas))
  const antesDaCopia = M.lerRegistroDoAmbiente(alvoC.pasta)?.copiaRefeitaEm
  pend.shift()(subiu('bbb'))
  await p2
  const depoisDaCopia = M.lerRegistroDoAmbiente(alvoC.pasta)?.copiaRefeitaEm
  ok('8.8b: a subida comum não grava hora de cópia; a que refez a cópia grava `copiaRefeitaEm` no registro', antesDaCopia === undefined && typeof depoisDaCopia === 'string' && !Number.isNaN(Date.parse(depoisDaCopia)), JSON.stringify({ antesDaCopia, depoisDaCopia }))
  ok(
    '8.8c: copiaRefeitaDesde: sim para a rodada aberta antes da cópia, não para a aberta depois, e não sem um dos dois lados',
    M.copiaRefeitaDesde({ copiaRefeitaEm: '2026-11-29T05:04:25.000Z' }, '2026-11-29T04:56:33.000Z') === true &&
      M.copiaRefeitaDesde({ copiaRefeitaEm: '2026-11-29T04:36:33.000Z' }, '2026-11-29T04:56:33.000Z') === false &&
      M.copiaRefeitaDesde({}, '2026-11-29T04:56:33.000Z') === false &&
      M.copiaRefeitaDesde({ copiaRefeitaEm: '2026-11-29T05:04:25.000Z' }, undefined) === false &&
      M.copiaRefeitaDesde(null, undefined) === false
  )
  const p3 = amb.subirAgora(alvoC)
  await soltar()
  ok('8.9: a subida seguinte não leva o pedido', opcoesVistas.length === 3 && opcoesVistas[2] === null, JSON.stringify(opcoesVistas))
  const p4 = amb.subirAgora(alvoC, { copiaNova: true })
  await soltar()
  pend.shift()(subiu('ccc'))
  await soltar()
  ok('8.10: o pedido que entra num ciclo em andamento vale para a volta seguinte dele (não se perde)', opcoesVistas.length === 4 && opcoesVistas[3]?.copiaNova === true, JSON.stringify(opcoesVistas))
  pend.shift()(subiu('ddd'))
  await Promise.all([p3, p4])
  ok('8.10b: a hora da cópia continua no registro depois de uma subida comum (o campo é a ÚLTIMA cópia refeita)', typeof M.lerRegistroDoAmbiente(alvoC.pasta)?.copiaRefeitaEm === 'string')

  // A ferramenta: recusa antes de derrubar qualquer coisa, e o texto/parâmetro estão na fiação.
  const ARQ2 = await empacotar('src/main/arquiteta.ts', 'arquiteta-copia.mjs')
  grava({ comando: 'x' })
  const r = await ARQ2.subirPreviewParaAArquiteta({ projeto: { pasta: projeto, apelido: 'lab' } }, { pasta: pastaNova('ativ-ferramenta') }, { copiaNova: true })
  ok('8.11: subir_preview com copia_nova num projeto sem o campo: recusa com o motivo', r.ok === false && /não declara como refazer a cópia do banco/.test(r.texto), r.texto)
  // 29/11 (rodada de teste 18): cinco cópias de ~6 min, uma só útil. A cópia pedida fora da prova da QA é recusada uma vez por rodada; a ordem vai na entrada da QA.
  grava({ comando: 'x', copiaDoBanco: { envParaRefazer: { LAB_COPIA_PRAZO_MIN: '0' } } })
  const entreRodadas = { pasta: pastaNova('ativ-entre-rodadas'), estado: 'executando', qa: { exigida: true, rodada: 1 } }
  const r1 = await ARQ2.subirPreviewParaAArquiteta({ projeto: { pasta: projeto, apelido: 'lab' } }, entreRodadas, { copiaNova: true })
  ok(
    '8.13: copia_nova pedida entre as rodadas da QA (atividade "executando", com QA): recusada na primeira vez, sem derrubar nada, dizendo por quê e o caso que vale',
    r1.ok === false && /fora da prova da QA/.test(r1.texto) && /grava de novo/.test(r1.texto) && /massa/.test(r1.texto) && /na segunda vez ela sobe/.test(r1.texto) && /Nada foi derrubado/.test(r1.texto),
    r1.texto
  )
  ok('8.14: a mesma chamada repetida na mesma rodada não é mais recusada', ARQ2.recusaDaCopiaNovaForaDaProva(entreRodadas) === null)
  ok('8.15: na rodada seguinte a recusa volta uma vez', typeof ARQ2.recusaDaCopiaNovaForaDaProva({ ...entreRodadas, qa: { exigida: true, rodada: 2 } }) === 'string')
  ok('8.16: na prova da QA (atividade "qa") a cópia nova não é recusada', ARQ2.recusaDaCopiaNovaForaDaProva({ pasta: pastaNova('ativ-na-prova'), estado: 'qa', qa: { exigida: true, rodada: 1 } }) === null)
  ok('8.17: atividade sem QA exigida: quem prova é a Arquiteta, e a cópia nova não é recusada', ARQ2.recusaDaCopiaNovaForaDaProva({ pasta: pastaNova('ativ-sem-qa'), estado: 'executando', qa: { exigida: false } }) === null && ARQ2.recusaDaCopiaNovaForaDaProva({ pasta: pastaNova('ativ-sem-qa-2'), estado: 'executando' }) === null)
  ok(
    '8.18: o roteiro da QA diz a ordem (gravar, refazer a cópia, ler, devolver) e que devolver antes apaga o que se ia ler; sem nome de sistema de projeto',
    /1\) grave/.test(P.ROTEIRO_DA_COPIA_PARA_A_QA) && /2\) chame subir_preview com copia_nova: true/.test(P.ROTEIRO_DA_COPIA_PARA_A_QA) && /3\) leia e prove/.test(P.ROTEIRO_DA_COPIA_PARA_A_QA) && /4\) só então devolva/.test(P.ROTEIRO_DA_COPIA_PARA_A_QA) && /Devolver o original antes de refazer a cópia apaga/.test(P.ROTEIRO_DA_COPIA_PARA_A_QA) && !/Ctrl-e|teste05|REIN/.test(P.ROTEIRO_DA_COPIA_PARA_A_QA + P.COPIA_ENTRE_RODADAS_PARA_O_TECHLEAD + P.COPIA_NOVA_FORA_DA_PROVA)
  )
  const fonteF = readFileSync('src/main/arquiteta.ts', 'utf8').replace(/\r\n/g, '\n')
  ok('8.12: a fiação: o parâmetro copia_nova da ferramenta chega a subirPreviewParaAArquiteta', /copia_nova: z\.boolean\(\)\.optional\(\)/.test(fonteF) && /subirPreviewParaAArquiteta\(opts, a, \{ copiaNova: args\.copia_nova === true \}\)/.test(fonteF))
  ok(
    '8.19: a fiação: em projeto que declara a cópia, estado_da_atividade leva o roteiro à QA e o aviso ao techlead, e a subida que refez a cópia manda ler antes de devolver',
    /papelDaPerna\(\)\.papel === 'qa' \? ROTEIRO_DA_COPIA_PARA_A_QA : COPIA_ENTRE_RODADAS_PARA_O_TECHLEAD/.test(fonteF) && /leia e prove ANTES de devolver o dado original/.test(fonteF)
  )
}

console.log(falhas ? `\n${falhas} falha(s) de ${total}` : `\ntudo certo (${total} casos)`)
process.exit(falhas ? 1 : 0)
