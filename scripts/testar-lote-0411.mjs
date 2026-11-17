#!/usr/bin/env node
/**
 * `node scripts/testar-lote-0411.mjs` — as funções puras do lote da avaliação de 04/11 (REIN, serviço do C7 pela api/v1,
 * docs/AVALIACAO-SERVICO-REIN.md). Seco: nenhum modelo, nenhum git, nenhum servidor.
 *
 *  1. Rastro: "C6 da SPEC" e "(C6/C7 da SPEC)" são pegos, o produto "(C7)" não; a recusa lista tudo; só o que a fase tocou conta.
 *  2. Publicação: o envio idêntico ao que está no ar é achado; a impressão digital sai da saída do passo; só o que troca
 *     código do servidor pede reload (o site estático não).
 *  3. Índice: a impressão digital sobrevive à leitura da linha.
 *  4. Suíte velha no merge: a fase de código depois da suíte recusa; a medição posterior libera; repositório sem suíte não conta.
 *  5. O script PHP por redirecionamento é recusado, menos na pasta de prova da ficha.
 *  6. O teto da QA conta as rodadas que o Jean liberou.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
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
const dirBundle = mkdtempSync(join(DIST_TESTE, 'lote-0411-'))
function bundlar(entrada, nome) {
  const outfile = join(dirBundle, `${nome}.mjs`)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
  return pathToFileURL(outfile).href
}
const R = await import(bundlar('src/main/rastros.ts', 'rastros'))
const P = await import(bundlar('src/main/publicacaoNoAr.ts', 'publicacao'))
const I = await import(bundlar('src/main/indiceDoAmbiente.ts', 'indice'))
const A = await import(bundlar('src/main/atividades.ts', 'atividades'))
const F = await import(bundlar('src/main/agentes/ferramentas-fechamento.ts', 'fechamento'))
const Q = await import(bundlar('src/main/arquiteta.ts', 'arquiteta'))
const Am = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ambiente.mjs')).href)

console.log('\n(1) Rastro da plataforma')
{
  ok('"C6 da SPEC" é rastro', R.rastrosDaPlataforma('cobre o C6 da SPEC').length > 0)
  ok('"(C6/C7 da SPEC)" é rastro', R.rastrosDaPlataforma('cobre (C6/C7 da SPEC)').length > 0)
  ok('"(C6)" é rastro', R.rastrosDaPlataforma('a regra (C6) vale').length > 0)
  ok('o produto "(C7)" não é rastro', R.rastrosDaPlataforma('o sistema novo (C7) chama a API').length === 0)
  const muitos = Array.from({ length: 9 }, (_, i) => ({ arquivo: `a${i}.php`, trecho: 'QA', linha: `// QA ${i}` }))
  const lista = R.listaDosRastros(muitos)
  ok('a recusa lista os 9, e não 6', muitos.every((m) => lista.includes(m.arquivo)), lista)
  ok('a lista tem teto declarado', /e mais 3/.test(R.listaDosRastros(muitos, 6)))
  const diff = ['diff --git a/Api/x.php b/Api/x.php', '+++ b/Api/x.php', '+// QA', 'diff --git a/Ctrle/y.php b/Ctrle/y.php', '+++ b/Ctrle/y.php', '+ok', 'diff --git a/Ctrle/z.php b/Ctrle/z.php', '+++ b/Ctrle/z.php', '+z'].join('\n')
  const soCtrle = R.diffSoDaFase(diff, ['Ctrle/y.php'], 'Ctrle/')
  ok('a fase do Ctrle não responde pelas linhas da Api', !soCtrle.includes('x.php') && soCtrle.includes('y.php'), soCtrle)
  ok('nem pelo arquivo que ela não tocou', !soCtrle.includes('z.php'), soCtrle)
}

console.log('\n(2) Publicação')
{
  const saida = 'enviados 3 arquivo(s) para /x/6.6.0.novo; lá chegaram: 3; impressão digital 0123456789abcdef0123456789abcdef, igual nos dois lados'
  const digitais = P.digitaisDosEnvios([{ destino: '/x/6.6.0.novo', saida }, { destino: '/y', saida: 'impressão digital DIFERENTE' }])
  ok('a impressão digital sai da saída, com o destino final sem .novo', digitais['/x/6.6.0'] === '0123456789abcdef0123456789abcdef' && Object.keys(digitais).length === 1, JSON.stringify(digitais))
  const entradas = [
    { em: '2026-11-03T10:00:00Z', atividade: 's', ambiente: 'h', tipo: 'publicação', comando: 'x', ok: true, digitais: { '/x/6.6.0': 'velho' } },
    { em: '2026-11-03T12:00:00Z', atividade: 's', ambiente: 'h', tipo: 'publicação', comando: 'x', ok: true, digitais: { '/x/6.6.0': 'novo' } },
    { em: '2026-11-03T13:00:00Z', atividade: 's', ambiente: 'h', tipo: 'publicação', comando: 'x', ok: false, digitais: { '/x/6.6.0': 'falhou' } },
    { em: '2026-11-03T13:00:00Z', atividade: 's', ambiente: 'outro', tipo: 'publicação', comando: 'x', ok: true, digitais: { '/x/6.6.0': 'outro-amb' } }
  ]
  const igual = P.enviosSemNovidade([{ destino: '/x/6.6.0.novo', origem: '/o' }], entradas, 'h', () => 'novo')
  ok('envio igual ao último que deu certo naquele ambiente: sem novidade', igual.join() === '/x/6.6.0', igual.join())
  ok('envio diferente tem novidade', P.enviosSemNovidade([{ destino: '/x/6.6.0.novo', origem: '/o' }], entradas, 'h', () => 'velho').length === 0)
  ok('destino nunca enviado tem novidade', P.enviosSemNovidade([{ destino: '/w.novo', origem: '/o' }], entradas, 'h', () => 'novo').length === 0)
  ok('sem como medir, não afirma nada', P.enviosSemNovidade([{ destino: '/x/6.6.0.novo', origem: '/o' }], entradas, 'h', () => null).length === 0)

  const extra = ['/var/www/web']
  const troca = (passos) => P.planoTrocaCodigoDoServidor(passos, extra)
  ok('envio à pasta do ambiente troca código', troca([{ tipo: 'enviar', destino: '/var/www/api.novo' }]))
  ok('envio só ao site estático (escritaExtra) não pede reload', !troca([{ tipo: 'enviar', destino: '/var/www/web/6.6.0.novo' }, { tipo: 'comando', comando: 'mv /var/www/web/6.6.0.novo /var/www/web/6.6.0' }]))
  ok('git checkout na pasta do ambiente troca código', troca([{ tipo: 'comando', comando: 'git checkout feat/x' }]))
  ok('comando de leitura não troca', !troca([{ tipo: 'comando', comando: 'php artisan --version' }]))
  ok('build sozinho não troca', !troca([{ tipo: 'build', comando: 'npm run build' }]))

  const status = [' M app/A.php', '?? app/Nova.php', '?? captainhook.json', '?? app/Pasta/', ' M includes/definitions.php', 'R  velho.php -> novo.php'].join('\n')
  const fora = P.linhasForaDoCommit(status, ['Api/app/Nova.php', 'Api/app/Pasta/X.php'], 'Api/', ['includes/definitions.php'])
  ok('rastreado modificado conta', fora.includes(' M app/A.php'), fora.join())
  ok('arquivo novo da atividade conta (a classe fora do commit)', fora.includes('?? app/Nova.php') && fora.includes('?? app/Pasta/'), fora.join())
  ok('arquivo solto de outra origem não trava o merge', !fora.includes('?? captainhook.json'), fora.join())
  ok('arquivo protegido não conta', !fora.some((l) => l.includes('definitions.php')), fora.join())
  ok('árvore limpa não tem linha', P.linhasForaDoCommit('', [], '', []).length === 0)
}

console.log('\n(3) Índice')
{
  const linha = JSON.stringify({ em: '2026-11-03T10:00:00Z', atividade: 's', ambiente: 'h', tipo: 'publicação', comando: 'x', ok: true, digitais: { '/x': 'abc' } })
  const [e] = I.entradasDaAtividade('/b', 'p', 's', { existsSync: () => true, readFileSync: () => `${linha}\n` })
  ok('a impressão digital sobrevive à leitura da linha', e?.digitais?.['/x'] === 'abc', JSON.stringify(e))
}

console.log('\n(4) Suíte velha no merge')
{
  const suite = { estado: 'rodada', texto: 'Suíte: rodada', em: '2026-11-03T10:00:00.000Z' }
  const fase = (numero, extra) => ({ numero, nome: `f${numero}`, estado: 'ok', ...extra })
  const comSuite = () => true
  ok('sem fase depois da suíte: em dia', F.suiteVelhaNoMerge({ suiteDoReview: suite, fases: [fase(1, { concluidaEmIso: '2026-11-03T09:00:00.000Z', repositorio: 'Api' })] }, comSuite) === null)
  const velha = F.suiteVelhaNoMerge({ suiteDoReview: suite, fases: [fase(2, { concluidaEmIso: '2026-11-03T11:00:00.000Z', repositorio: 'Api' })] }, comSuite)
  ok('fase de código depois da suíte: recusa e diz o caminho', /fases 2/.test(velha ?? '') && /medicao: true/.test(velha ?? ''), velha)
  ok(
    'medição do mesmo repositório depois dela libera',
    F.suiteVelhaNoMerge({ suiteDoReview: suite, fases: [fase(2, { concluidaEmIso: '2026-11-03T11:00:00.000Z', repositorio: 'Api' }), fase(3, { concluidaEmIso: '2026-11-03T12:00:00.000Z', repositorio: 'Api', medicao: true, testeDaFase: { codigo: 0 } })] }, comSuite) === null
  )
  // 16/11 (rodada 10 da REIN): a medição fechada sem teste gravado (pela triagem) não mediu nada e não cobre.
  ok(
    'medição do mesmo repositório SEM teste gravado não libera',
    F.suiteVelhaNoMerge({ suiteDoReview: suite, fases: [fase(2, { concluidaEmIso: '2026-11-03T11:00:00.000Z', repositorio: 'Api' }), fase(3, { concluidaEmIso: '2026-11-03T12:00:00.000Z', repositorio: 'Api', medicao: true })] }, comSuite) !== null
  )
  ok(
    'medição de OUTRO repositório não libera',
    F.suiteVelhaNoMerge({ suiteDoReview: suite, fases: [fase(2, { concluidaEmIso: '2026-11-03T11:00:00.000Z', repositorio: 'Api' }), fase(3, { concluidaEmIso: '2026-11-03T12:00:00.000Z', repositorio: 'Ctrle', medicao: true })] }, comSuite) !== null
  )
  ok('repositório sem suíte não tem o que medir', F.suiteVelhaNoMerge({ suiteDoReview: suite, fases: [fase(2, { concluidaEmIso: '2026-11-03T11:00:00.000Z', repositorio: 'Ctrle' })] }, () => false) === null)
  ok('fase de ambiente não conta', F.suiteVelhaNoMerge({ suiteDoReview: suite, fases: [fase(2, { concluidaEmIso: '2026-11-03T11:00:00.000Z', tipo: 'ambiente' })] }, comSuite) === null)
  // 6.3 da REIN (07/11): a fase 4 fechou com o diff vazio e pediu uma medição que só repetiu a suíte do review.
  ok('(6.3) fase sem arquivo tocado não envelhece a suíte', F.suiteVelhaNoMerge({ suiteDoReview: suite, fases: [fase(4, { concluidaEmIso: '2026-11-03T11:00:00.000Z', repositorio: 'Api', arquivosTocados: [] })] }, comSuite) === null)
  ok('(6.3) a mesma fase com arquivo tocado envelhece', F.suiteVelhaNoMerge({ suiteDoReview: suite, fases: [fase(4, { concluidaEmIso: '2026-11-03T11:00:00.000Z', repositorio: 'Api', arquivosTocados: ['Api/app/x.php'] })] }, comSuite) !== null)
  // 06/11 (6.2 da REIN): o formato real. A medição fechava sem `concluidaEmIso`, e o teste acima, que o inventava, não via a trava.
  const real = {
    suiteDoReview: { estado: 'rodada', texto: 'rodada', em: '2026-11-05T23:20:06.475Z' },
    fases: [
      fase(9, { concluidaEmIso: '2026-11-06T01:11:52.779Z', repositorio: 'Ctrle7Api', acrescentadaEm: '2026-11-06T01:02:11.578Z' }),
      fase(10, { repositorio: 'Ctrle7Api', medicao: true, acrescentadaEm: '2026-11-06T01:28:02.951Z', testeDaFase: { codigo: 0 } })
    ]
  }
  ok('medição antiga, sem carimbo, nascida depois da última fase: libera', F.suiteVelhaNoMerge(real, comSuite) === null, F.suiteVelhaNoMerge(real, comSuite))
  const antes = { ...real, fases: [real.fases[0], fase(10, { repositorio: 'Ctrle7Api', medicao: true, acrescentadaEm: '2026-11-06T01:00:00.000Z' })] }
  ok('medição sem carimbo nascida ANTES da última fase: não libera', F.suiteVelhaNoMerge(antes, comSuite) !== null)
  ok('medição com carimbo não pede republicação', P.ehFaseDeCodigoOk({ numero: 10, nome: 'm', estado: 'ok', medicao: true, repositorio: 'Ctrle7Api', concluidaEmIso: '2026-11-06T01:41:00.000Z' }) === false)
  // 17/11: era "sem suíte registrada: quem cobra é outra guarda" (null), e a outra guarda só olha "não rodada": o hole que deixou o cartão abrir sem suíte.
  // Sem marco do review, a mudança de código sem medida depois dela envelhece a suíte (o fechamento a mede).
  ok('sem suíte registrada do review: a mudança de código sem medida depois dela pede a suíte (o fechamento mede)', F.suiteVelhaNoMerge({ fases: [fase(2, { concluidaEmIso: '2026-11-03T11:00:00.000Z' })] }, comSuite) !== null)
}

console.log('\n(5) Script PHP por redirecionamento')
{
  ok('printf para .php na pasta servida: recusa', /php -r/.test(Am.redirecionamentoParaPhp(undefined, "printf '<?php x' > prova.php") ?? ''))
  ok('>> também', Am.redirecionamentoParaPhp(undefined, "echo x >> '/var/www/html/a.php'") !== null)
  ok('na pasta de prova da ficha passa', Am.redirecionamentoParaPhp('/home/a/prova', "printf x > /home/a/prova/p.php") === null)
  ok('fora dela não', Am.redirecionamentoParaPhp('/home/a/prova', 'printf x > /var/www/p.php') !== null)
  ok('comando sem redirecionamento passa', Am.redirecionamentoParaPhp(undefined, "php -r 'echo 1 ?>'") === null)
  ok('o teto mínimo do plano é 1 passo', Am.MINIMO_DE_PASSOS_DO_PLANO === 1)
}

console.log('\n(6) Teto da QA')
{
  ok('sem extra, o teto é o de sempre', A.limiteDeRodadasDaQa({ qa: { rodada: 2 } }) === A.LIMITE_DE_RODADAS_DA_QA)
  ok('cada rodada liberada soma um', A.limiteDeRodadasDaQa({ qa: { rodadasExtras: 1 } }) === A.LIMITE_DE_RODADAS_DA_QA + 1)
}


console.log('\n(7) O caderno')
{
  const home = mkdtempSync(join(tmpdir(), 'lote-0411-'))
  const pasta = join(home, 'proj')
  mkdirSync(join(pasta, '.IA'), { recursive: true })
  const svc = new A.AtividadeService({ home, projeto: { apelido: 'lab', pasta }, aoMudar: () => {} })
  ok('sem atividade: recusa', !svc.anotarNoCaderno('PO', 'x').ok)
  svc.iniciar('Trabalho de teste', 'Objetivo do teste')
  const a = svc.obterAtiva()
  if (a) {
    const caminho = join(a.pasta, 'caderno.md')
    ok('anota com quem e quando', svc.anotarNoCaderno('PO', 'O catálogo vem do legado.').ok && /## PO · \d\d\/\d\d \d\d:\d\d/.test(readFileSync(caminho, 'utf8')))
    ok('acumula', svc.anotarNoCaderno('Arquiteta', 'Usa o molde da peça.').ok && readFileSync(caminho, 'utf8').includes('O catálogo vem do legado.') && readFileSync(caminho, 'utf8').includes('molde da peça'))
    ok('nota vazia é recusada', !svc.anotarNoCaderno('PO', '   ').ok)
    ok('nota longa é recusada', !svc.anotarNoCaderno('PO', 'x'.repeat(A.TETO_DA_NOTA_DO_CADERNO + 1)).ok)
    for (let i = 0; i < 5; i++) svc.anotarNoCaderno('Techlead', 'y'.repeat(A.TETO_DA_NOTA_DO_CADERNO))
    const cheio = svc.anotarNoCaderno('Techlead', 'z'.repeat(2400))
    ok('passou do teto: pede o resumo', !cheio.ok && /substituir_tudo/.test(cheio.mensagem), cheio.mensagem)
    ok('a resposta do Jean nunca é recusada', svc.anotarNoCaderno('Jean', 'a OS é a 1021', { daPlataforma: true }).ok && readFileSync(caminho, 'utf8').includes('a OS é a 1021'))
    ok('o resumo troca tudo', svc.anotarNoCaderno('Arquiteta', 'Resumo do que vale.', { substituirTudo: true }).ok && !readFileSync(caminho, 'utf8').includes('yyyy') && readFileSync(caminho, 'utf8').includes('Resumo do que vale.'))
  } else ok('abriu a atividade do teste', false)
  ok('a resposta sem texto próprio não vai ao caderno', Q.complementoDaResposta([{ rotulo: 'Sim', porque: 'Segue.' }], 'Sim — Segue.') === '' && Q.complementoDaResposta(undefined, 'Aprovado pela tela.') === '')
  ok('o que o Jean escreveu vai, sem o texto do botão', Q.complementoDaResposta([{ rotulo: 'Sim', porque: 'Segue.' }], 'Sim — Segue. A OS é a 1021') === 'A OS é a 1021')
}

console.log('\n(8) Modelo, publicação e documentador')
{
  ok('teste vermelho sobe o degrau', Q.tentativaParaOModelo({ tentativa: 2, testeAnteriorFalhou: true }) === 2)
  ok('tentativa por texto ou guarda não sobe', Q.tentativaParaOModelo({ tentativa: 5 }) === 1)
  const fases = [{ tipo: 'ambiente' }]
  ok('o ok do plano diz o que autoriza', /homologacao e teste05 rodam sem novo cartão/.test(Q.avisoDePublicacaoNoOk(fases, () => ({ homologacao: { publicaNoOkDoPlano: true }, teste05: { publicaNoOkDoPlano: true }, producao: {} }))))
  ok('plano sem fase de ambiente não fala disso', Q.avisoDePublicacaoNoOk([{}], () => ({ homologacao: { publicaNoOkDoPlano: true } })) === '')
  ok('ficha ilegível não derruba o cartão', Q.avisoDePublicacaoNoOk(fases, () => { throw new Error('x') }) === '')
}

console.log(`\n${total - falhas}/${total} ok`)
if (falhas) process.exit(1)
