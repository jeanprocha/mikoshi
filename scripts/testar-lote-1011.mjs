#!/usr/bin/env node
/**
 * TESTE SECO do lote de 10/11 (avaliação da atividade do card Cliente da Nova OS, REIN: 3h49, US$ 22,51, QA 11/13).
 *
 *   node scripts/testar-lote-1011.mjs
 *
 *  (1) a suíte INTEIRA roda em paralelo ao review final e a nota volta com o veredito; medição recortada não vale como suíte;
 *  (2) o vermelho antigo não reprova a medição (descrição do julgar_fase);
 *  (3) a publicação aceita até 25 passos;
 *  (4) contrato novo (rota, serviço externo) sem base da verdade segura o cartão de merge uma vez;
 *  (5) o passo `janela` da prova de tela.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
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
const dir = mkdtempSync(join(DIST_TESTE, 'lote-1011-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const fonte = readFileSync(join(process.cwd(), 'src', 'main', 'arquiteta.ts'), 'utf8')
const F = await empacotar('src/main/agentes/ferramentas-fechamento.ts', 'fechamento.mjs')

console.log('\n(1) suíte inteira em paralelo ao review final; medição recortada não vale')
{
  const i = fonte.indexOf('const suitesInteiras = ')
  const r = fonte.indexOf('const r = await rodarExecutor(', i)
  // 16/11 (C3): o review não espera mais a suíte; ela é lida (pronta ou ainda rodando) quando o revisor termina e registra a medida sozinha ao terminar.
  const leitura = fonte.indexOf('const medidasInteiras = suitesInteiras.flatMap', r)
  ok('a suíte começa ANTES do revisor e é LIDA depois dele, sem esperar', i > 0 && r > i && leitura > r && r - i < 400 && !fonte.includes('await Promise.all(suitesInteiras)'))
  const iniciar = fonte.indexOf('export function iniciarSuitesInteiras(')
  ok('cada medida é registrada ao terminar (vale no merge por suiteJaMedida) e a nota entra nas duas respostas do review', fonte.slice(iniciar, iniciar + 3500).includes('atividades.registrarSuiteMedida({ ...medida, iniciadaEm })') && (fonte.match(/\$\{notaDaSuite\}\$\{notaDasInteiras\}/g) ?? []).length === 2)
  ok('...só no review final com diff', fonte.includes("tipo === 'final' && !semDiffNoFinal ? iniciarSuitesInteiras(opts, atividades, a) : []"))
  const verde = F.notaDasSuitesInteiras([{ repositorio: 'Ctrle7Web', comando: 'npm test', codigo: 0, ms: 173000, resumo: 'ok' }])
  ok('nota verde: diz o repositório e o tempo, sem pedir nada', verde.includes('Ctrle7Web: verde') && verde.includes('173 s') && !verde.includes('[corrige]'), verde)
  const vermelha = F.notaDasSuitesInteiras([{ repositorio: 'Ctrle7Api', comando: 'php artisan test', codigo: 1, ms: 316000, resumo: 'FAILED RotasFechadasTest' }])
  ok('nota vermelha: traz o fim da saída e manda a falha nova para ESTA rodada de correção', vermelha.includes('RotasFechadasTest') && vermelha.includes('NESTA rodada de correção') && vermelha.includes('pendência registrada'), vermelha)
  ok('sem medida: nota vazia', F.notaDasSuitesInteiras([]) === '')
  ok('medição com --filter é recortada', F.medicaoRecortada({ teste: '`php artisan test --filter=Os`' }))
  ok('...com --testsuite também (o caso do card do Cliente)', F.medicaoRecortada({ teste: '`php artisan test --testsuite=Arquitetura --exclude-group=plantas`' }))
  ok('...vitest com arquivo também', F.medicaoRecortada({ teste: '`npm test -- src/x.test.ts`' }))
  ok('suíte inteira não é recortada', !F.medicaoRecortada({ teste: '`php artisan test`', testeDaFase: { comando: 'docker run --rm img php artisan test' } }) && !F.medicaoRecortada({ teste: '`npm run verificar`' }))
  const base = {
    suiteDoReview: { estado: 'rodada', texto: 'rodada', em: '2026-11-10T13:05:00Z' },
    suitesMedidas: [],
    fases: [
      { numero: 10, estado: 'ok', repositorio: 'Ctrle7Api', arquivosTocados: ['app/X.php'], concluidaEmIso: '2026-11-10T13:11:00Z' },
      { numero: 13, estado: 'ok', medicao: true, repositorio: 'Ctrle7Api', teste: '`php artisan test --filter=Os`', testeDaFase: { codigo: 0 }, concluidaEmIso: '2026-11-10T13:20:00Z' }
    ]
  }
  ok('reposComSuiteVelha: medição recortada depois da mudança NÃO cobre o repositório', F.reposComSuiteVelha(base, () => true).faltam.includes('Ctrle7Api'))
  const inteira = { ...base, fases: [base.fases[0], { ...base.fases[1], teste: '`php artisan test`' }] }
  ok('...a medição da suíte inteira cobre', F.reposComSuiteVelha(inteira, () => true).faltam.length === 0)
}

console.log('\n(2) o vermelho antigo não reprova a medição')
{
  const d = readFileSync(join(process.cwd(), 'src', 'main', 'agentes', 'descricoes.ts'), 'utf8')
  ok('o julgar_fase diz que medição só mede e que o vermelho registrado não reprova', d.includes('Medição só MEDE') && d.includes('não reprova a medição'))
  ok('...e que a suíte inteira é da plataforma (não se cria medição "da suíte completa")', d.includes('Não crie medição para "a suíte completa"'))
}

console.log('\n(3) publicação até 25 passos')
{
  ok('MAXIMO_DE_PASSOS_DA_PUBLICACAO é 25', /const MAXIMO_DE_PASSOS_DA_PUBLICACAO = 25\b/.test(fonte))
}

console.log('\n(4) contrato novo sem base da verdade')
{
  const diff = [
    'diff --git a/routes/api.php b/routes/api.php',
    '+++ b/routes/api.php',
    "+    Route::get('/cep/{cep}', [CepController::class, 'mostrar'])->where('cep', '[0-9]{8}');",
    '+++ b/config/cep.php',
    "+    'url' => env('VIACEP_URL', 'https://viacep.com.br/ws'),",
    '+++ b/tests/Feature/CepTest.php',
    "+    Http::fake(['https://viacep.com.br/*' => Http::response([])]);",
    "+    Route::get('/so-no-teste', fn () => 1);",
    '+++ b/app/Services/X.php',
    '+    // ver https://viacep.com.br/ para o formato',
    "+    $base = 'http://localhost:8000';",
    '+++ b/docs/integracoes/viacep.md',
    '+https://viacep.com.br/ws/01001000/json'
  ].join('\n')
  const achados = F.contratoNovoNoDiff(diff)
  ok('acha a rota nova do arquivo de rotas', achados.some((x) => x.includes('rota nova') && x.includes('/cep/{cep}')), JSON.stringify(achados))
  ok('acha o serviço externo na config', achados.some((x) => x.includes('serviço externo') && x.includes('viacep.com.br') && x.includes('config/cep.php')), JSON.stringify(achados))
  ok('ignora teste, comentário, localhost e documentação', achados.length === 2, JSON.stringify(achados))
  ok('diff sem contrato: nada', F.contratoNovoNoDiff('+++ b/src/x.ts\n+const a = 1').length === 0)
  const m = fonte.indexOf('if (!ativaAgora.contratoSemDocumentoAvisadoEm)')
  ok('o merge segura UMA vez, só sem documento da base da verdade, e registra o aviso', m > 0 && fonte.slice(m, m + 1800).includes('contrato.length && !temVerdade') && fonte.slice(m, m + 1800).includes('registrarAvisoDeContratoSemDocumento()'))
  ok('...e vem antes do cartão (depois da suíte velha)', m > fonte.indexOf('const suiteVelha = suiteVelhaNoMerge') && m < fonte.indexOf('const faltaImagemAntes = '))
}

console.log('\n(5) o passo janela da prova de tela')
{
  const N = await empacotar('src/main/navegador.ts', 'navegador.mjs')
  const v = N.validarPassos([{ acao: 'janela', largura: 390 }, { acao: 'janela', largura: 1280, altura: 800 }])
  ok('janela com largura (e altura) passa', v.ok === true && v.passos[0].largura === 390 && v.passos[1].altura === 800, JSON.stringify(v))
  const fora = N.validarPassos([{ acao: 'janela', largura: 100 }])
  ok('largura fora de 320–1920 é recusada', fora.ok === false && fora.motivo.includes('largura'), JSON.stringify(fora))
  const sem = N.validarPassos([{ acao: 'janela' }])
  ok('janela sem largura é recusada', sem.ok === false, JSON.stringify(sem))
  ok('a ferramenta testar_na_tela aceita janela, largura e altura', fonte.includes('| resposta | janela') && fonte.includes("largura: z.number().optional()"))
}

console.log('\n(6) o passo medir: estilo calculado e rolagem horizontal')
{
  const N = await empacotar('src/main/navegador.ts', 'navegador-medir.mjs')
  const v = N.validarPassos([{ acao: 'medir', alvo: 'Novo cliente' }, { acao: 'medir', alvo: 'Novo endereço', propriedades: ['font-size', 'Color'] }, { acao: 'medir', semRolagem: true }, { acao: 'medir' }])
  ok('medir com alvo, com propriedades, com semRolagem e vazio passam', v.ok === true && v.passos[1].propriedades[1] === 'color' && v.passos[2].semRolagem === true, JSON.stringify(v))
  ok('propriedades sem alvo é recusado', N.validarPassos([{ acao: 'medir', propriedades: ['color'] }]).ok === false)
  ok('propriedade que não é nome de CSS é recusada', N.validarPassos([{ acao: 'medir', alvo: 'x', propriedades: ['color; background:url(x)'] }]).ok === false)
  ok('mais de 12 propriedades é recusado', N.validarPassos([{ acao: 'medir', alvo: 'x', propriedades: Array.from({ length: 13 }, (_, i) => `p-${'a'.repeat(i + 1)}`) }]).ok === false)
  // 11/11 (7.3): semRolagem com alvo passou a valer — mede só aquele elemento (testar-lote-1111, testar-navegador R20).
  ok('semRolagem com alvo é aceito; com propriedades junto é recusado', N.validarPassos([{ acao: 'medir', alvo: 'x', semRolagem: true }]).ok === true && N.validarPassos([{ acao: 'medir', alvo: 'x', semRolagem: true, propriedades: ['color'] }]).ok === false)
  const cabe = N.resumirRolagem({ janela: 390, pagina: 390, passam: [], rolam: [] })
  ok('rolagem: página que cabe não tem rolagem', cabe.temRolagem === false && cabe.detalhe.includes('a página cabe'), cabe.detalhe)
  const passa = N.resumirRolagem({ janela: 390, pagina: 452, passam: ['<input> (até 452 px)'], rolam: [] })
  ok('rolagem: página mais larga diz quanto e quem passa da borda', passa.temRolagem && passa.detalhe.includes('62 px a mais') && passa.detalhe.includes('<input>'), passa.detalhe)
  ok('rolagem: contêiner que rola de lado conta como rolagem', N.resumirRolagem({ janela: 390, pagina: 390, passam: [], rolam: ['<div .dock>'] }).temRolagem === true)
  const est = N.resumirEstilo({ elemento: '<button .acao>', x: 10, y: 20, largura: 80, altura: 14, estilos: { 'font-size': '10px', color: 'rgb(1, 2, 3)' }, passaDaBorda: false }, 2)
  ok('estilo: elemento, caixa, as propriedades e o aviso de várias correspondências', est.includes('80×14 px em (10, 20)') && est.includes('font-size: 10px; color: rgb(1, 2, 3)') && est.includes('2 correspondências'), est)
  ok('a ferramenta testar_na_tela aceita medir, propriedades e semRolagem', fonte.includes('| janela | medir') && fonte.includes('propriedades: z.array(z.string()).optional()') && fonte.includes('semRolagem: z.boolean().optional()'))
  const d = readFileSync(join(process.cwd(), 'src', 'main', 'agentes', 'descricoes.ts'), 'utf8')
  ok('a QA é orientada a provar estilo e largura com medir (não mais "não testável")', d.includes('ESTILO E LARGURA') && d.includes('semRolagem: true'))
}

console.log('\n(7) avaliação de 10/11 à noite: preview do cartão, suíte na QA, publicação depois do review')
{
  const R = await empacotar('src/main/receitaDePublicacao.ts', 'receita.mjs')
  const P = await empacotar('src/main/publicacaoNoAr.ts', 'noar.mjs')
  const codigo = { nome: 'Abas no cabeçalho', instrucao: 'mexe na OsNova.vue' }
  const publica = { nome: 'Publicar o Web na homologação', instrucao: 'publicar_no_ambiente com o build', tipo: 'ambiente' }
  ok('publicação antes do review: recusada, mandando entregar_para_revisao', (R.recusaDePublicacaoAntesDoReview({ fases: [codigo, publica] }) ?? '').includes('entregar_para_revisao'))
  ok('...depois de liberada pela Arquiteta: passa', R.recusaDePublicacaoAntesDoReview({ fases: [codigo, publica], revisaoDoCodigo: { entregueEm: 'x', liberadaEm: 'y' } }) === null)
  ok('...com review final já gravado (atividade antiga): passa', R.recusaDePublicacaoAntesDoReview({ fases: [codigo, publica], totalReviewsFinais: 1 }) === null)
  ok('...plano só de ambiente (republicar): passa', R.recusaDePublicacaoAntesDoReview({ fases: [publica] }) === null)
  ok('...plano sem fase de publicação: passa', R.recusaDePublicacaoAntesDoReview({ fases: [codigo] }) === null)
  ok('as duas ferramentas de publicação usam a regra (push e plano no ambiente)', (fonte.match(/recusaDePublicacaoAntesDoReview\(/g) ?? []).length === 2)

  const fase = (n, iso, extra = {}) => ({ numero: n, nome: `f${n}`, estado: 'ok', concluidaEmIso: iso, arquivosTocados: ['src/x.vue'], ...extra })
  const pub = (em, extra = {}) => ({ em, atividade: 's', ambiente: 'homologacao', tipo: 'publicação', comando: 'troca de pasta', ok: true, ...extra })
  const emDia = P.ambienteDeTesteEmDia({ entradasDoIndice: [pub('2026-11-10T20:50:00Z')], fases: [fase(1, '2026-11-10T20:20:00Z'), fase(4, '2026-11-10T20:45:00Z')], slug: 's' })
  ok('homologação publicada depois da última fase: em dia (o cartão não sobe preview)', emDia?.ambiente === 'homologacao', JSON.stringify(emDia))
  ok('fase de código depois da publicação: não está em dia', P.ambienteDeTesteEmDia({ entradasDoIndice: [pub('2026-11-10T20:50:00Z')], fases: [fase(1, '2026-11-10T20:55:00Z')], slug: 's' }) === null)
  ok('sem publicação: não está em dia', P.ambienteDeTesteEmDia({ entradasDoIndice: [], fases: [fase(1, '2026-11-10T20:20:00Z')], slug: 's' }) === null)
  ok('publicação na produção não conta', P.ambienteDeTesteEmDia({ entradasDoIndice: [pub('2026-11-10T20:50:00Z', { ambiente: 'producao' })], fases: [fase(1, '2026-11-10T20:20:00Z')], slug: 's' }) === null)
  const dois = [fase(1, '2026-11-10T20:20:00Z', { repositorio: 'Ctrle7Api' }), fase(2, '2026-11-10T20:25:00Z', { repositorio: 'Ctrle7Web' })]
  ok('dois repositórios e só o Web publicado: não está em dia', P.ambienteDeTesteEmDia({ entradasDoIndice: [pub('2026-11-10T20:50:00Z', { repositorios: ['Ctrle7Web'] })], fases: dois, slug: 's' }) === null)
  ok('...os dois publicados: em dia', P.ambienteDeTesteEmDia({ entradasDoIndice: [pub('2026-11-10T20:40:00Z', { repositorios: ['Ctrle7Api'] }), pub('2026-11-10T20:50:00Z', { repositorios: ['Ctrle7Web'] })], fases: dois, slug: 's' }) !== null)
  const g = fonte.indexOf('async function previewParaOGate')
  ok('o preview do cartão consulta a homologação em dia ANTES de subir', g > 0 && fonte.indexOf('ambienteDeTesteEmDia(', g) > g && fonte.indexOf('ambienteDeTesteEmDia(', g) < fonte.indexOf('subirPreview(', g))

  ok('a entrega à QA adianta a suíte que envelheceu', /entregar_para_qa[\s\S]{0,900}adiantarSuitesVelhas\(opts, atividades, depois\)/.test(fonte))
  const m = fonte.indexOf('const adiantadas = SUITES_ADIANTADAS.get(a.slug)')
  ok('o merge espera a suíte adiantada antes de decidir o que falta medir', m > 0 && m < fonte.indexOf('const velha = reposComSuiteVelha(atividades.obterAtiva() ?? a, temSuite)'))
  const at = readFileSync(join(process.cwd(), 'src', 'main', 'atividades.ts'), 'utf8')
  ok('a medida adiantada vale pela hora de INÍCIO (correção no meio a deixa velha)', at.includes('em: iniciadaEm ?? new Date().toISOString()') && fonte.includes('registrarSuiteMedida({ repositorio: nome, comando, codigo, ms, resumo: saida.split'))
  const base = { suiteDoReview: { estado: 'rodada', em: '2026-11-10T20:34:00Z' }, fases: [fase(4, '2026-11-10T20:45:00Z', { repositorio: 'Ctrle7Web' })] }
  ok('suíte iniciada ANTES de uma correção não cobre a correção', F.reposComSuiteVelha({ ...base, suitesMedidas: [{ repositorio: 'Ctrle7Web', codigo: 0, em: '2026-11-10T20:44:00Z' }] }, () => true).faltam.includes('Ctrle7Web'))
  ok('...iniciada depois da última fase cobre', F.reposComSuiteVelha({ ...base, suitesMedidas: [{ repositorio: 'Ctrle7Web', codigo: 0, em: '2026-11-10T20:50:00Z' }] }, () => true).faltam.length === 0)
}

console.log(`\n${total - falhas}/${total} ok`)
process.exit(falhas ? 1 : 0)
