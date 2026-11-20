#!/usr/bin/env node
/**
 * TESTE SECO do lote de tempo de máquina (16/11, atividade real só da Api, VPS de 2 processadores).
 *
 *   node scripts/testar-tempo-de-maquina.mjs
 *
 *  (C2) toda medição grava a carga da máquina (`cargaDaMaquina.ts`): módulo com `/proc/stat` injetado, e o campo no evento/JSON da verificação;
 *  (C5) ambiente e preview só quando alguém vai usar;
 *  (C4) suíte cortada no teto não vira veredito;
 *  (C8.3) o texto do comando que não rodou ou foi cortado diz o motivo real;
 *  (C3) o review não fica parado esperando a suíte inteira.
 */
import { buildSync } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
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
const dir = mkdtempSync(join(DIST_TESTE, 'tempo-de-maquina-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const fonteArquiteta = readFileSync('src/main/arquiteta.ts', 'utf8')

console.log('\n(C2) a carga da máquina junto de cada medição')
{
  const C = await empacotar('src/main/cargaDaMaquina.ts', 'carga.mjs')
  const procStat = (total, steal) => `cpu  ${total - steal - 100} 0 50 50 0 0 0 ${steal} 0 0\ncpu0 1 2 3 4 5 6 7 8 9 10\nintr 1\n`
  ok('C2.1: /proc/stat: soma user..steal (sem guest) e separa o steal', JSON.stringify(C.lerContadoresDoProcStat('cpu  100 10 20 300 5 1 2 7 50 5\ncpu0 1 1 1 1 1 1 1 1 0 0')) === JSON.stringify({ total: 445, steal: 7 }))
  ok('C2.2: texto sem a linha "cpu" ou com número quebrado → null', C.lerContadoresDoProcStat('intr 1') === null && C.lerContadoresDoProcStat('cpu  1 2 x 4 5 6 7 8') === null && C.lerContadoresDoProcStat('cpu  1 2') === null)
  let leitura = procStat(1000, 10)
  const medir = C.criarMedidorDaCarga({ plataforma: 'linux', loadavg: () => [3.456, 2.1, 1], cpus: () => 2, lerProcStat: () => leitura })
  const r1 = medir()
  ok('C2.3: primeira leitura: carga arredondada, cpus e o steal desde o boot (10/1000)', r1.carga1 === 3.46 && r1.carga5 === 2.1 && r1.cpus === 2 && r1.steal === 0.01, JSON.stringify(r1))
  leitura = procStat(1400, 210) // +400 de total, +200 de steal desde a leitura anterior
  ok('C2.4: a segunda leitura é a fração do intervalo (200/400), não do boot', medir().steal === 0.5)
  leitura = procStat(1400, 210) // nenhum intervalo medido
  ok('C2.5: sem intervalo medido, o campo steal some em vez de dividir por zero', !('steal' in medir()))
  const semProc = C.criarMedidorDaCarga({ plataforma: 'linux', loadavg: () => [1, 1, 1], cpus: () => 2, lerProcStat: () => null })()
  ok('C2.6: sem /proc/stat (contêiner estranho) devolve o retrato sem steal', semProc.cpus === 2 && !('steal' in semProc))
  ok('C2.7: no Windows o retrato some (loadavg() lá é só zeros e fingiria folga)', C.criarMedidorDaCarga({ plataforma: 'win32' })() === null)
  ok('C2.8: leitor que lança nunca derruba a medição', C.criarMedidorDaCarga({ plataforma: 'linux', loadavg: () => { throw new Error('x') } })() === null)

  // O campo chega no resultado da verificação (JSON .depois.json e evento): `rodarVerificacoes` carimba, `fecharVerificacao` repassa.
  const T = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'techlead.mjs')
  const feitos = await T.rodarVerificacoes(['cmd-a'], async () => ({ saida: 'ok', codigo: 0 }))
  const esperaCarga = process.platform === 'win32' ? feitos[0].carga === undefined : typeof feitos[0].carga?.cpus === 'number'
  ok('C2.9: rodarVerificacoes carimba a carga em cada resultado (no Windows, nada)', esperaCarga, JSON.stringify(feitos[0]))
  const carga = { carga1: 4.5, carga5: 3.9, cpus: 2, steal: 0.12 }
  const pasta = mkdtempSync(join(dir, 'fases-'))
  const fechada = T.fecharVerificacao(pasta, 1, [{ comando: 'c', codigo: 0, linhas: [] }], [{ comando: 'c', codigo: 0, linhas: [], ms: 5, carga }])
  ok('C2.10: o resultado do evento verificacao-da-fase leva o campo carga', JSON.stringify(fechada.resultados[0].carga) === JSON.stringify(carga), JSON.stringify(fechada.resultados[0]))
  const noArquivo = JSON.parse(readFileSync(join(pasta, 'verificacao-fase-1.depois.json'), 'utf8'))
  ok('C2.11: e o fases/verificacao-fase-N.depois.json guarda o mesmo campo', JSON.stringify(noArquivo.resultados[0].carga) === JSON.stringify(carga))
  const semCarga = T.fecharVerificacao(pasta, 2, [], [{ comando: 'c', codigo: 0, linhas: [], ms: 5 }])
  ok('C2.12: sem retrato, o evento fica exatamente como era (sem a chave)', !('carga' in semCarga.resultados[0]))
  ok('C2.13: a fiação: os 3 pontos de início e os 3 de medida (adiantada, em paralelo, fechamento) carimbam suite-medida-inicio e suite-medida', (fonteArquiteta.match(/event: 'suite-medida(?:-inicio)?'[^\n]*campoDaCarga\(\)/g) ?? []).length === 6)
}

console.log('\n(C5) ambiente e preview só quando alguém vai usar')
{
  const { mkdirSync: mk, mkdtempSync: mkt, writeFileSync: wf } = await import('node:fs')
  const AM = await empacotar('src/main/ambienteDaAtividade.ts', 'ambiente.mjs')
  const A = await empacotar('src/main/arquiteta.ts', 'arquiteta.mjs')
  const cob = { cobertos: ['Ctrle7Api', 'Ctrle7Web'], multi: true, nomeDaPasta: 'rein' }
  const soApi = [{ numero: 1, repositorio: 'Ctrle7Api', comRotasDeEnsaio: false }]
  const uso = { criteriosConhecidos: true, repositorioDoPreview: 'Ctrle7Web' }
  const quem = (x) => AM.ambienteTemQuemUse({ fases: soApi, cobertura: cob, qaExigida: false, provaPorDosCriterios: ['codigo', 'codigo'], uso, ...x })
  const r1 = quem({})
  ok('C5.1: só Api + QA dispensada + critérios por código + sem rota de ensaio: ninguém usa, com o porquê', r1.usa === false && /QA está dispensada/.test(r1.motivo) && /Ctrle7Web/.test(r1.motivo), JSON.stringify(r1))
  ok('C5.2: com QA exigida usa', quem({ qaExigida: true, provaPorDosCriterios: ['codigo'] }).usa === true)
  ok('C5.3: com critério de tela (ou de API) usa', quem({ provaPorDosCriterios: ['codigo', 'tela'] }).usa === true && quem({ provaPorDosCriterios: ['api'] }).usa === true)
  ok('C5.4: fase no repositório que o preview mostra (Web) usa', quem({ fases: [{ numero: 1, repositorio: 'Ctrle7Web', comRotasDeEnsaio: false }] }).usa === true)
  ok('C5.5: fase da Api com rota de ensaio (o ensaio de API usa o ambiente) usa', quem({ fases: [{ numero: 1, repositorio: 'Ctrle7Api', comRotasDeEnsaio: true }] }).usa === true)
  ok('C5.6: dado faltando (SPEC ilegível ou preview.json sem repositório) mantém o "usa" de hoje', quem({ uso: { criteriosConhecidos: false, repositorioDoPreview: 'Ctrle7Web' } }).usa === true && quem({ uso: { criteriosConhecidos: true, repositorioDoPreview: null } }).usa === true && quem({ uso: undefined }).usa === true)
  ok('C5.7: fase de ambiente usa; documentação continua "só muda documentação"', quem({ fases: [{ numero: 1, tipo: 'ambiente' }] }).usa === true && quem({ fases: [{ numero: 1, repositorio: 'Ctrle7Api', documentacao: true }] }).motivo === 'sem ambiente: a atividade só muda documentação')

  // Os três pontos com o projeto de verdade: preview.json com `repositorio` (Web) e a cobertura Api + Web, a atividade só da Api.
  const projeto = mkt(join(dir, 'proj-'))
  mk(join(projeto, 'docs', '.IA', 'environment'), { recursive: true })
  wf(join(projeto, 'docs', '.IA', 'environment', 'preview.json'), JSON.stringify({ repositorio: 'Ctrle7Web', comando: 'npm run --silent preview:atividade', ambienteDaAtividade: { repositorios: ['Ctrle7Api', 'Ctrle7Web'] } }))
  const home = mkt(join(dir, 'home-'))
  // A SPEC válida (o lerSpec recusa a incompleta, e SPEC ilegível é "dado faltando", que mantém o "usa").
  const specDe = (...provas) => ({ tipo: 'desenvolvimento', porte: 'medio', objetivo: 'Api atende todas as bases', dentro: ['x'], fora: [], criterios: provas.map((p, i) => ({ id: `C${i + 1}`, texto: 'quando X, então Y', provaPor: p })), contrato: { muda: false }, decidiSozinha: [], aprovadaEm: '2026-11-16T21:00:00.000Z' })
  const nova = (nome, fases, spec, qa = { exigida: false, rodada: 0 }) => {
    const pasta = join(home, 'atividades', nome)
    mk(pasta, { recursive: true })
    const at = { slug: nome, apelido: 'rein', titulo: 't', objetivo: 'o', estado: 'aguardando-merge', pasta, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases, qa }
    wf(join(pasta, 'atividade.json'), JSON.stringify(at))
    if (spec) wf(join(pasta, 'spec.json'), JSON.stringify(spec))
    AM.gravarRegistroDoAmbiente(pasta, { url: 'http://x/', entrada: 'http://x/', login: 'preview', subidoEm: new Date().toISOString() }, { estado: 'subindo', dono: process.pid, em: new Date().toISOString() })
    return at
  }
  const fase = (extra = {}) => ({ numero: 1, nome: 'f', instrucao: 'x', teste: 'x', depende: [], tentativa: 1, estado: 'ok', repositorio: 'Ctrle7Api', arquivosTocados: ['app/X.php'], ...extra })
  const eventos = []
  const opts = { home, projeto: { apelido: 'rein', pasta: projeto, repositorios: [{ nome: 'Ctrle7Api', pasta: join(projeto, 'Ctrle7Api') }, { nome: 'Ctrle7Web', pasta: join(projeto, 'Ctrle7Web') }] }, emitir: (e) => eventos.push(e) }
  const soDaApi = nova('so-api', [fase({ comoProvar: 'Sem QA (provas por código): o review final roda o teste.' })], specDe('codigo'))
  const t0 = Date.now()
  A.preAquecerAmbienteNoOkDoPlano(opts, soDaApi)
  A.reiniciarAmbienteNaEntregaAQa(opts, soDaApi)
  const cartao = await A.previewParaOGate(opts, soDaApi)
  ok('C5.8: atividade só da Api, QA dispensada, critérios por código: não aquece, não reinicia e o cartão sai NA HORA com a linha "Preview: …" e o motivo', Date.now() - t0 < 5000 && eventos.length === 0 && /^\n\n\*\*Preview:\*\* sem ambiente: a QA está dispensada/.test(cartao) && AM.lerRegistroDoAmbiente(soDaApi.pasta).estado === 'subindo', cartao)
  const comTela = nova('com-tela', [fase()], specDe('codigo', 'tela'))
  ok('C5.9: com um critério de tela o mesmo plano usa o ambiente (a regra de hoje: o cartão espera o ambiente que monta)', A.ambienteDaAtividadeTemQuemUse(opts, comTela).usa === true)
  ok('C5.10: com QA exigida usa', A.ambienteDaAtividadeTemQuemUse(opts, nova('com-qa', [fase()], specDe('codigo'), { exigida: true, rodada: 0 })).usa === true)
  ok('C5.11: com fase no Web (o repositório do preview) usa', A.ambienteDaAtividadeTemQuemUse(opts, nova('no-web', [fase({ repositorio: 'Ctrle7Web' })], specDe('codigo'))).usa === true)
  ok('C5.12: com rota de ensaio no comoProvar da fase da Api usa', A.ambienteDaAtividadeTemQuemUse(opts, nova('com-ensaio', [fase({ comoProvar: 'ensaio: GET /clientes/623 → 200' })], specDe('codigo'))).usa === true)
  ok('C5.13: sem spec.json legível (dado faltando) usa, como hoje', A.ambienteDaAtividadeTemQuemUse(opts, nova('sem-spec', [fase()], null)).usa === true)
}

console.log('\n(C4) suíte cortada no teto não vira veredito')
{
  const SA = await empacotar('src/main/suiteDaArvore.ts', 'suite-da-arvore.mjs')
  const FE = await empacotar('src/main/agentes/ferramentas-fechamento.ts', 'fechamento.mjs')
  const TETO = 1_200_000
  const cortada = '  PASS  Tests\\Feature\\AFeatureTest\n  FAILED  Tests\\Feature\\OsFiltroPorAtividadeTest > it recorta como o relatório\n  ✓ it x 5.1s'
  const cheia = cortada + '\n\n  Tests:    1 failed, 1551 passed (10347 assertions)\n  Duration: 819.41s'
  const c = SA.camposDoVeredito(cortada, true, TETO)
  ok('C4.1: saída cortada: semVeredito, teto em minutos, vermelhos e falharam vazios, lista parcial só como informação', c.semVeredito === true && c.tetoMin === 20 && c.vermelhos.length === 0 && c.falharam === null && c.vermelhosParciais?.length === 1 && /OsFiltroPorAtividadeTest/.test(c.vermelhosParciais[0]), JSON.stringify(c))
  const v = SA.camposDoVeredito(cheia, false, TETO)
  ok('C4.2: saída completa e vermelha: como hoje (vermelhos e falharam, sem marca)', v.vermelhos.some((n) => /OsFiltroPorAtividadeTest/.test(n)) && v.falharam === 1 && !('semVeredito' in v) && !('vermelhosParciais' in v), JSON.stringify(v))
  ok('C4.3: o corte sem nenhum vermelho reconhecido também é sem veredito (sem lista parcial)', SA.camposDoVeredito('só texto', true, TETO).semVeredito === true && !('vermelhosParciais' in SA.camposDoVeredito('só texto', true, TETO)))
  // A suíte da árvore repassa o corte do processo (`estourou` do executarBruto) como `cortadaNoTeto`.
  const suite = SA.criarSuiteDaArvore({ hash: () => null, executar: async () => ({ saida: cortada, codigo: 1, estourou: true }) })
  const m = await suite.rodar('a', '/p', 'cmd')
  const suiteOk = SA.criarSuiteDaArvore({ hash: () => null, executar: async () => ({ saida: cheia, codigo: 1 }) })
  const m2 = await suiteOk.rodar('a', '/p', 'cmd')
  ok('C4.4: processo morto no teto → cortadaNoTeto; terminou sozinha → sem a marca', m.cortadaNoTeto === true && !('cortadaNoTeto' in m2))
  // O texto que a Arquiteta lê (nota do review) e o cartão.
  const medCortada = { repositorio: 'Ctrle7Api', comando: 'php artisan test', codigo: 1, ms: 1200296, resumo: '…', ...c }
  const nota = FE.notaDasSuitesInteiras([medCortada])
  ok('C4.5: a nota diz "sem veredito (cortada no teto de 20 min)" e NÃO lista o vermelho como resultado nem pede correção', /sem veredito \(cortada no teto de 20 min/.test(nota) && /NÃO é resultado/.test(nota) && !/saiu 1/.test(nota) && !/vermelhos pelo nome/.test(nota) && !/falha NOVA que o review não citou/.test(nota), nota)
  const notaVermelha = FE.notaDasSuitesInteiras([{ repositorio: 'Ctrle7Api', comando: 'php artisan test', codigo: 1, ms: 819000, resumo: '…', ...v }])
  ok('C4.6: suíte vermelha completa: a nota é a de hoje (saiu 1, vermelhos pelo nome, pede comparar com a base)', /saiu 1/.test(notaVermelha) && /vermelhos pelo nome/.test(notaVermelha) && /falha NOVA/.test(notaVermelha) && !/sem veredito/.test(notaVermelha))
  const base = { repositorio: 'Ctrle7Api', comando: 'c', codigo: 1, ms: 1, resumo: '' }
  const ativ = { suitesMedidas: [{ ...base, em: '2026-11-16T23:25:00.000Z', ...c }] }
  ok('C4.7: o cartão do merge não reaproveita medida cortada (mede de novo), a menos que o Jean tenha aceitado seguir assim', FE.suiteJaMedida(ativ, 'Ctrle7Api', '2026-11-16T23:00:00.000Z') === null && FE.suiteJaMedida({ suitesMedidas: [{ ...ativ.suitesMedidas[0], aceitaPeloJean: 'sigam' }] }, 'Ctrle7Api', '2026-11-16T23:00:00.000Z') !== null)
  const fonte = readFileSync('src/main/arquiteta.ts', 'utf8').replace(/\r\n/g, '\n')
  ok('C4.8: a fiação: os 3 pontos que gravam a medida usam camposDoVeredito e o merge tem o texto próprio "NÃO tem veredito"', (fonte.match(/camposDoVeredito\(saida, cortadaNoTeto, TEMPO_DA_SUITE_NO_FECHAMENTO_MS\)/g) ?? []).length === 3 && fonte.includes('NÃO tem veredito, nem verde nem vermelho'))
}

console.log('\n(C8.3) o texto do comando pulado ou cortado diz o motivo real')
{
  const T = await empacotar('src/main/agentes/ferramentas-techlead.ts', 'techlead-83.mjs')
  const pasta = mkdtempSync(join(dir, 'fases83-'))
  // O dado real (fases/verificacao-fase-2.depois.json da atividade só da Api): `os` PULADA (sem ms, codigo 0) e `cliente` cortada nos 120 s.
  const pulada = { comando: 'php artisan test --filter=Os', codigo: 0, linhas: ['área os: leva mais que o teto (120 s); fica para a suíte inteira do review'], area: 'os', estourou: true, pulada: true }
  const cortadaNoTeto = { comando: 'php artisan test --filter=Cliente', codigo: 1, linhas: ['…'], ms: 120083, estourou: true, area: 'cliente' }
  const f = T.fecharVerificacao(pasta, 2, [], [pulada, cortadaNoTeto])
  const [rOs, rCliente] = f.resultados
  ok('C8.3.1: a área pulada leva o motivo "pulada: …", sem a palavra "não terminou" nem tempo de execução', rOs.pulada === true && rOs.ms === undefined && /^pulada: a última medida dela passou do teto de 120 s/.test(rOs.motivo) && !/não terminou/.test(rOs.motivo), JSON.stringify(rOs))
  ok('C8.3.2: o comando cortado de verdade diz "cortada no teto de 120 s: sem veredito"', rCliente.motivo === 'cortada no teto de 120 s: sem veredito', JSON.stringify(rCliente))
  ok('C8.3.3: o comando que terminou não ganha motivo', !('motivo' in T.fecharVerificacao(pasta, 3, [], [{ comando: 'c', codigo: 0, linhas: [], ms: 5 }]).resultados[0]))
  ok('C8.3.4: o resumo que o techlead lê já distinguia ("não rodou" × "não terminou em 120 s")', /`[^`]*Os` → 0 \(antes \?, não rodou\)/.test(f.verificacao.resumo) && /Cliente` → 1 \(antes \?, não terminou em 120 s: sem veredito\)/.test(f.verificacao.resumo), f.verificacao.resumo)
}

console.log('\n(C3) o review não fica parado esperando a suíte')
{
  const A = await empacotar('src/main/arquiteta.ts', 'arquiteta-c3.mjs')
  const FE = await empacotar('src/main/agentes/ferramentas-fechamento.ts', 'fechamento-c3.mjs')
  const registradas = []
  const eventos = []
  const atividades = { obterAtiva: () => ({ slug: 'c3', suitesMedidas: [] }), registrarSuiteMedida: (m) => registradas.push(m) }
  const opts = { emitir: (e) => eventos.push(e) }
  const ativ = { slug: 'c3' }
  const repos = [{ nome: 'Ctrle7Api', comando: 'php artisan test', pasta: '/p' }]
  const medidaDe = (codigo, saida = 'ok') => ({ saida, codigo, ms: 7000, iniciadaEm: '2026-11-16T23:25:10.000Z', compartilhada: false })
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms))

  // 1) o revisor termina ANTES da suíte: a ferramenta lê `medida === null` e devolve sem esperar, dizendo que ela ainda roda
  let terminar
  const demorada = () => new Promise((r) => (terminar = () => r(medidaDe(1, '  FAILED  Tests\\Feature\\XTest > it faz y\n  Tests:    1 failed, 9 passed'))))
  const emCurso = A.iniciarSuitesInteiras(opts, atividades, ativ, { repos, rodar: demorada })
  const t0 = Date.now()
  const aindaRodando = emCurso.filter((s) => !s.medida)
  ok('C3.1: a suíte ainda roda quando o revisor termina: sem medida, e a leitura é imediata (nada para esperar)', aindaRodando.length === 1 && Date.now() - t0 < 100 && registradas.length === 0)
  const nota = FE.notaDasSuitesInteiras([], aindaRodando.map((s) => ({ repositorio: s.repositorio, comando: s.comando, comecouEm: s.comecouEm, tetoMin: 20 })))
  ok('C3.2: a nota diz "ainda está rodando", que o resultado chega no retorno da próxima ferramenta e que não é para abrir fase de medição', /ainda está rodando/.test(nota) && /PRÓXIMA ferramenta/.test(nota) && /fase de medição/.test(nota) && !/saiu|verde/.test(nota.replace(/"A suíte terminou: verde \/ vermelhos …"/, '')), nota)
  ok('C3.3: com a suíte rodando a trava "Suíte: não rodada → fase de medição" não dispara (a medida ainda não foi gravada)', FE.suiteDoReviewPendente({ fases: [], pendencias: [], suiteDoReview: { estado: 'nao-rodada', texto: 'não rodada', em: 'x' }, suitesMedidas: [] }, 'pendente-ou-ok', undefined, { suiteEmSegundoPlano: true }) === null)
  for (const s of aindaRodando) s.anunciada = true // o que o handler faz ao devolver
  terminar()
  await esperar(20)
  ok('C3.4: a suíte termina DEPOIS: a medida é registrada sozinha, pela hora de início, com o evento marcado depoisDoReview', registradas.length === 1 && registradas[0].iniciadaEm === '2026-11-16T23:25:10.000Z' && registradas[0].codigo === 1 && eventos.some((e) => e.event === 'suite-medida' && e.depoisDoReview === true && e.emParaleloAoReview === true), JSON.stringify(eventos))
  const avisos = A.avisosPendentesDaSuite('c3')
  ok('C3.5: ...e o aviso "a suíte terminou: vermelhos X" fica para o retorno da próxima ferramenta', avisos.length === 1 && /A suíte inteira de Ctrle7Api terminou/.test(avisos[0]) && /vermelhos pelo nome/.test(avisos[0]) && /XTest/.test(avisos[0]), JSON.stringify(avisos))
  ok('C3.6: o aviso da suíte verde e o da cortada no teto', /terminou \(7 s\): verde/.test(FE.avisoDaSuiteQueTerminou({ repositorio: 'Ctrle7Api', comando: 'c', codigo: 0, ms: 7000 })) && /sem veredito/.test(FE.avisoDaSuiteQueTerminou({ repositorio: 'Ctrle7Api', comando: 'c', codigo: 1, ms: 1200296, semVeredito: true, tetoMin: 20 })))

  // 2) a suíte termina ANTES do revisor: igual a hoje (a medida vai na nota, nenhum aviso depois)
  registradas.length = 0
  eventos.length = 0
  const atividades2 = { obterAtiva: () => ({ slug: 'c3-antes', suitesMedidas: [] }), registrarSuiteMedida: (m) => registradas.push(m) }
  const rapida = A.iniciarSuitesInteiras(opts, atividades2, { slug: 'c3-antes' }, { repos, rodar: async () => medidaDe(0) })
  await esperar(20)
  const prontas = rapida.flatMap((s) => (s.medida ? [s.medida] : []))
  const nota2 = FE.notaDasSuitesInteiras(prontas, [])
  ok('C3.7: suíte pronta antes do revisor: medida registrada, nota "verde" como hoje, sem "ainda rodando" e sem aviso depois', prontas.length === 1 && registradas.length === 1 && /verde/.test(nota2) && !/ainda está rodando/.test(nota2) && A.avisosPendentesDaSuite('c3-antes').length === 0 && !eventos.some((e) => e.depoisDoReview), nota2)
  ok('C3.8: as duas coisas juntas (uma pronta, uma rodando) saem na mesma nota', /verde/.test(FE.notaDasSuitesInteiras(prontas, [{ repositorio: 'Ctrle7Web', comando: 'npm test', comecouEm: '2026-11-16T23:25:10.000Z', tetoMin: 20 }])) && /Ctrle7Web: a suíte inteira ainda está rodando/.test(FE.notaDasSuitesInteiras(prontas, [{ repositorio: 'Ctrle7Web', comando: 'npm test', comecouEm: '2026-11-16T23:25:10.000Z', tetoMin: 20 }])))

  // --- cancelar a suíte velha quando uma fase de código começa
  const SA = await empacotar('src/main/suiteDaArvore.ts', 'suite-cancelavel.mjs')
  const { execFile } = await import('node:child_process')
  // O mesmo `execFile` do `executarBruto`, com `signal`: o processo morre de verdade (um node de 60 s, que só termina se for morto).
  const executarDeVerdade = (pasta, comando, sinal) =>
    new Promise((resolve) => {
      const inicio = Date.now()
      execFile(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], { signal: sinal }, (err, so, se) => resolve({ saida: `${so}${se}`, codigo: err ? 1 : 0, cancelada: !!sinal?.aborted, ms: Date.now() - inicio }))
    })
  const suite = SA.criarSuiteDaArvore({ hash: () => 'h1', executar: executarDeVerdade })
  const t1 = Date.now()
  const emCursoReal = suite.rodar('cancela', '/p', 'cmd')
  await esperar(300)
  const cancelou = suite.cancelar('cancela')
  const resultado = await emCursoReal
  ok('C3.12: cancelar(slug) mata o processo da suíte em curso (em ms, não em 60 s) e a promessa resolve com cancelada: true', cancelou === 1 && resultado.cancelada === true && Date.now() - t1 < 10000, JSON.stringify({ cancelou, resultado, ms: Date.now() - t1 }))
  ok('C3.13: sem suíte em curso, cancelar não faz nada; e a medida cancelada não vira cache: a mesma árvore roda de verdade de novo', suite.cancelar('cancela') === 0 && suite.cancelar('outra') === 0 && suite.emAndamento() === 0)
  let rodou = 0
  const suite2 = SA.criarSuiteDaArvore({ hash: () => 'h2', executar: async () => (rodou++, { saida: 'ok', codigo: 0 }) })
  const nova = await suite2.rodar('x', '/p', 'cmd')
  ok('C3.14: a suíte que termina sozinha não é marcada cancelada', !('cancelada' in nova) && rodou === 1)

  // O handler: suíte em curso + fase de CÓDIGO → cancelada, sem medida, sem aviso, com evento; documentação/comentário → não cancela.
  const eventosC = []
  const optsC = { emitir: (e) => eventosC.push(e) }
  const registradasC = []
  const atividadesC = { obterAtiva: () => ({ slug: 'cc', suitesMedidas: [] }), registrarSuiteMedida: (m) => registradasC.push(m) }
  const executarLonga = (pasta, comando, sinal) => new Promise((resolve) => sinal.addEventListener('abort', () => resolve({ saida: 'parcial', codigo: 1, cancelada: true })))
  const suiteLonga = SA.criarSuiteDaArvore({ hash: () => 'hc', executar: executarLonga })
  const viaHandler = A.iniciarSuitesInteiras(optsC, atividadesC, { slug: 'cc' }, { repos, rodar: (slug, pasta, comando) => suiteLonga.rodar(slug, pasta, comando) })
  const cancelarDe = (fase, suiteDe = suiteLonga) => A.cancelarSuiteAoComecarFaseDeCodigo(optsC, 'cc', fase, suiteDe)
  ok('C3.15: fase só de documentação, só de comentário, de ambiente ou de medição não cancela a suíte em curso', cancelarDe({ numero: 1, documentacao: true }) === 0 && cancelarDe({ numero: 1, so_comentario: true }) === 0 && cancelarDe({ numero: 1, tipo: 'ambiente' }) === 0 && cancelarDe({ numero: 1, medicao: true }) === 0 && !eventosC.some((e) => e.event === 'suite-cancelada'))
  ok('C3.16: antes do cancelamento a suíte aparece como ainda rodando; com a suíte do módulo vazia, uma fase de código não faz nada', viaHandler[0].medida === null && !viaHandler[0].cancelada && A.cancelarSuiteAoComecarFaseDeCodigo(optsC, 'cc', { numero: 2 }) === 0)
  ok('C3.16b: fase de CÓDIGO começa com a suíte em curso: cancela 1 e emite suite-cancelada com o motivo', cancelarDe({ numero: 3 }) === 1 && eventosC.some((e) => e.event === 'suite-cancelada' && e.fase === 3 && /código/.test(e.motivo)))
  await esperar(30)
  ok('C3.17: suíte cancelada: sem medida registrada, sem aviso pendente, evento suite-cancelada com os ms que rodou', registradasC.length === 0 && A.avisosPendentesDaSuite('cc').every((x) => /sem medida/i.test(x)) && viaHandler[0].cancelada === true && eventosC.some((e) => e.event === 'suite-cancelada' && typeof e.ms === 'number'), JSON.stringify(eventosC))
  const aindaRodando2 = viaHandler.filter((s) => !s.medida && !s.cancelada)
  ok('C3.18: o handler não a trata como "ainda rodando" (nem pede nada ao revisor depois)', aindaRodando2.length === 0)
  const t3 = Date.now()
  await A.esperarSuitesEmSegundoPlano('cc')
  ok('C3.19: depois do cancelamento a espera (merge/consolidar) resolve na hora', Date.now() - t3 < 200)

  // A fiação.
  const fonteC = readFileSync('src/main/arquiteta.ts', 'utf8').replace(/\r\n/g, '\n')
  ok('C3.20: a fiação: o ponto estreito é logo depois de gravar o pedido do dev, antes da linha de base da verificação', /gravarPromptDoDev\(atividade\.pasta, fase,[^\n]*\n[^\n]*\n\s*cancelarSuiteAoComecarFaseDeCodigo\(opts, atividade\.slug, fase, undefined,/.test(fonteC) && fonteC.includes('...(sinal ? { signal: sinal } : {})'))


  // 20/11 (lacuna 2 do fim de atividade): cancelar só a suíte do repositório da fase, e todo cancelamento avisa o techlead.
  // A fila roda UMA suíte por vez: a primeira chamada roda, a segunda espera; `iniciadas` mostra quem de fato começou.
  const iniciadas = []
  const executarMarcando = (pasta, comando, sinal) => new Promise((resolve) => (iniciadas.push(pasta), sinal.addEventListener('abort', () => resolve({ saida: 'parcial', codigo: 1, cancelada: true }))))
  const pendente = (p) => Promise.race([p, esperar(60).then(() => 'rodando')])
  const suiteDois = SA.criarSuiteDaArvore({ hash: (p) => `h-${p}`, executar: executarMarcando })
  const emA = suiteDois.rodar('dois', '/repo-a', 'cmd')
  const emB = suiteDois.rodar('dois', '/repo-b', 'cmd')
  await esperar(20)
  ok('C3.21: cancelar(slug, pasta) aborta só a suíte daquela pasta: a da outra pasta não é cancelada e começa quando a fila anda', suiteDois.cancelar('dois', '/repo-a') === 1 && (await emA).cancelada === true && (await pendente(emB)) === 'rodando' && iniciadas.join() === '/repo-a,/repo-b')
  ok('C3.21b: sem pasta cancela todas da atividade (o comportamento antigo)', suiteDois.cancelar('dois') === 1 && (await emB).cancelada === true)
  const eventosD = []
  const optsD = { emitir: (e) => eventosD.push(e) }
  const suiteTres = SA.criarSuiteDaArvore({ hash: (p) => `h-${p}`, executar: executarMarcando })
  const sA = suiteTres.rodar('tres', '/repo-a', 'cmd')
  const sB = suiteTres.rodar('tres', '/repo-b', 'cmd')
  await esperar(20)
  const n1 = A.cancelarSuiteAoComecarFaseDeCodigo(optsD, 'tres', { numero: 4, repositorio: 'Web' }, suiteTres, '/repo-b')
  const avisosD = A.avisosPendentesDaSuite('tres')
  ok('C3.22: a fase de código do Web cancela só a suíte do Web (1); a da Api segue rodando', n1 === 1 && (await pendente(sA)) === 'rodando')
  ok('C3.23: o cancelamento deixa evento com o repositório e UM aviso ao techlead: aquela suíte ficou sem medida e quando será medida de novo', eventosD.some((e) => e.event === 'suite-cancelada' && e.repositorio === 'Web' && e.fase === 4) && avisosD.length === 1 && /Web/.test(avisosD[0]) && /sem medida/i.test(avisosD[0]) && /cartão de merge/.test(avisosD[0]) && !/Api/.test(avisosD[0]), JSON.stringify({ eventosD, avisosD }))
  suiteTres.cancelar('tres')
  await sA
  await sB
  const suiteQuatro = SA.criarSuiteDaArvore({ hash: (p) => `h-${p}`, executar: executarMarcando })
  const q1 = suiteQuatro.rodar('quatro', '/repo-a', 'cmd')
  const q2 = suiteQuatro.rodar('quatro', '/repo-b', 'cmd')
  await esperar(20)
  const n2 = A.cancelarSuiteAoComecarFaseDeCodigo(optsD, 'quatro', { numero: 5 }, suiteQuatro)
  ok('C3.24: fase sem pasta de repositório (na raiz do projeto) mantém o cancelamento amplo (2) e o aviso diz "todas"', n2 === 2 && (await q1).cancelada === true && (await q2).cancelada === true && /todas/.test(A.avisosPendentesDaSuite('quatro')[0]) && eventosD.some((e) => e.escopo === 'todas'))
  const n3 = A.cancelarSuiteAoComecarFaseDeCodigo(optsD, 'quatro', { numero: 6, repositorio: 'Web' }, suiteQuatro, '/repo-b')
  ok('C3.25: sem suíte em curso naquele repositório não cancela nada nem avisa de novo', n3 === 0 && A.avisosPendentesDaSuite('quatro').length === 1)
  ok('C3.26: a fiação passa a pasta do repositório da fase (e nada na raiz do projeto)', /cancelarSuiteAoComecarFaseDeCodigo\(opts, atividade\.slug, fase, undefined, naRaiz \? undefined : pastaDaFase\)/.test(fonteC))

  // A fiação do handler e do ponto de entrega.
  const fonte = readFileSync('src/main/arquiteta.ts', 'utf8').replace(/\r\n/g, '\n')
  ok('C3.9: a fiação: o handler de revisar_mudanca não espera mais a suíte (nenhum await Promise.all(suitesInteiras)) e anuncia a que ainda roda', !/await Promise\.all\(suitesInteiras\)/.test(fonte) && fonte.includes('s.anunciada = true') && fonte.includes('notaDasSuitesInteiras(medidasInteiras, aindaRodando)'))
  ok('C3.10: a fiação: `entregar` (saída de toda ferramenta da Arquiteta) anexa os avisos da suíte; o merge e o consolidar esperam a que ainda roda', /AVISOS_DA_SUITE\.get\(slugDosAvisos\)/.test(fonte) && /await esperarSuitesEmSegundoPlano\(a\.slug\)/.test(fonte) && /guardarSuiteEmCurso\(a\.slug, nome, fim\)/.test(fonte) && /SUITES_ADIANTADAS\.set\(slug, \[\.\.\.\(SUITES_ADIANTADAS\.get\(slug\) \?\? \[\]\), fim\]\)/.test(fonte))
  const descricoes = readFileSync('src/main/agentes/descricoes.ts', 'utf8')
  ok('C3.11: a descrição de revisar_mudanca e o pedido ao revisor não prometem mais a suíte junto do veredito', descricoes.includes('SUÍTE INTEIRA EM SEGUNDO PLANO') && /devolve quando o REVISOR termina/.test(descricoes) && !readFileSync('src/main/agentes/ferramentas-fechamento.ts', 'utf8').includes('entra no veredito quando ela terminar'))
}

console.log('\n(C13) o retorno de concluir_atividade leva a suíte medida')
{
  const SA = await empacotar('src/main/suiteDaArvore.ts', 'suite-retorno.mjs')
  const hora = (iso) => iso.slice(11, 16)
  const docker = 'docker run --rm -v "$PWD":/app -w /app php:8.3 php artisan test --parallel'
  const medidas = [
    { repositorio: 'Ctrle7Api', em: '2026-11-19T13:00:00.000Z', comando: docker, codigo: 1, falharam: 12, vermelhos: ['A'] },
    { repositorio: 'Ctrle7Api', em: '2026-11-19T16:40:00.000Z', comando: docker, codigo: 0, falharam: 0, vermelhos: [] },
    { repositorio: 'Ctrle7Web', em: '2026-11-19T16:41:00.000Z', comando: 'npm test', codigo: 1, falharam: 3, vermelhos: ['x', 'y', 'z'] },
    { repositorio: 'Mist', em: '2026-11-19T16:42:00.000Z', comando: 'npm test', codigo: 1, falharam: null, semVeredito: true, tetoMin: 20 }
  ]
  const t = SA.linhasDaSuiteNoRetorno(medidas, hora)
  ok('C13.1: uma linha por repositório, a medida mais recente de cada (a verde da Api, não a vermelha antiga)', t.split('\n- ').length === 4 && /Ctrle7Api: `php artisan test --parallel` — saída 0, verde; medida às 16:40/.test(t) && !/12 falharam/.test(t), t)
  ok('C13.2: comando sem o embrulho do contêiner, código de saída, quantos falharam e a hora', /Ctrle7Web: `npm test` — saída 1, VERMELHA \(3 falharam\); medida às 16:41/.test(t) && !/docker run/.test(t), t)
  ok('C13.3: suíte cortada no teto diz que não há veredito (não é verde nem vermelha)', /Mist: `npm test` — saída 1, cortada no teto de 20 min, SEM veredito/.test(t) && !/Mist[^\n]*VERMELHA/.test(t), t)
  ok('C13.4: vermelhos que o Jean aceitou aparecem na linha', /aceitos pelo Jean/.test(SA.linhasDaSuiteNoRetorno([{ ...medidas[2], aceitaPeloJean: 'vermelhos que o Jean já aceitou antes' }], hora)))
  ok('C13.5: sem medida nenhuma o retorno não ganha nada', SA.linhasDaSuiteNoRetorno(undefined, hora) === '' && SA.linhasDaSuiteNoRetorno([], hora) === '')
  const fonte13 = readFileSync('src/main/arquiteta.ts', 'utf8').replace(/\r\n/g, '\n')
  ok('C13.6: a fiação: a lista é lida antes de `concluir` (que move a pasta) e entra na resposta final depois do bloco do merge', /const suitesDoFim = \(atividades\.obterAtiva\(\) \?\? a\)\?\.suitesMedidas\n\s+const r = atividades\.concluir\(/.test(fonte13) && /blocoDoMergeNoRetorno\(producaoVerificada\.bloco, blocoDepoisDoMerge\)\}\$\{linhasDaSuiteNoRetorno\(suitesDoFim, horaLocal\)\}/.test(fonte13))
}

console.log('\n(C9) o contêiner do comando cortado/cancelado morre junto (cidfile + docker kill)')
{
  const K = await empacotar('src/main/conteinerDoComando.ts', 'conteiner-do-comando.mjs')
  const ARQ = await empacotar('src/main/arquiteta.ts', 'arquiteta-conteiner.mjs')
  const aspa = (c) => c

  // Função pura.
  const ins = (c) => K.inserirCidfile(c, '/tmp/x/cid')
  ok('C9.1: insere --cidfile logo depois de `docker run`', ins('docker run --rm -u 1000:1000 img php artisan test') === `docker run --cidfile ${aspa('/tmp/x/cid')} --label mikoshi.plataforma=1 --rm -u 1000:1000 img php artisan test`, ins('docker run --rm img'))
  ok('C9.1a: o rótulo `mikoshi.plataforma=1` vem junto do cidfile (a varredura de sobras reconhece o contêiner por ele) e só uma vez', ins('docker run --rm img ls').includes(' --label mikoshi.plataforma=1 ') && ins('docker run --rm img ls').split('--label').length === 2)
  ok('C9.1b: caminho com espaço vai entre aspas', K.inserirCidfile('docker run img', '/tmp/a b/cid').includes(process.platform === 'win32' ? '"/tmp/a b/cid"' : "'/tmp/a b/cid'"))
  ok('C9.2: não insere se o comando já traz --cidfile', ins('docker run --cidfile /a/b --rm img') === null && ins('docker run --cidfile=/a/b img') === null)
  ok('C9.3: não insere sem `docker run` (nem com `docker ps`/`docker exec`; sem cidfile, sem rótulo)', ins('php artisan test') === null && ins('docker exec x ls') === null && ins('docker ps') === null)
  ok('C9.4: não insere com duas ocorrências de `docker run `', ins('docker run a x && docker run b y') === null)
  ok('C9.5: comando composto com uma ocorrência: insere nela', ins('cd x && docker run --rm img vendor/bin/pint --test | tail -5') === `cd x && docker run --cidfile ${aspa('/tmp/x/cid')} --label mikoshi.plataforma=1 --rm img vendor/bin/pint --test | tail -5`)
  const semDocker = K.prepararComandoComCidfile('npm test')
  ok('C9.6: prepararComandoComCidfile sem docker run volta igual, sem cidfile e sem diretório', semDocker.comando === 'npm test' && !semDocker.cidfile && !semDocker.dir)
  const comDocker = K.prepararComandoComCidfile('docker run --rm img ls')
  ok('C9.7: com docker run cria o diretório (cidfile NÃO existe ainda: o docker recusa um que exista) e aponta o comando para ele', !!comDocker.dir && existsSync(comDocker.dir) && !existsSync(comDocker.cidfile) && comDocker.comando.includes(comDocker.cidfile))
  await K.liberarConteiner(comDocker, { cortado: false, cancelado: false })
  ok('C9.8: liberar apaga o diretório', !existsSync(comDocker.dir))
  const doisCaminhos = new Set([K.prepararComandoComCidfile('docker run a').cidfile, K.prepararComandoComCidfile('docker run a').cidfile])
  ok('C9.9: o caminho é único por execução', doisCaminhos.size === 2)

  // liberarConteiner com executor falso.
  const ID = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2'
  const comId = (conteudo) => {
    const p = K.prepararComandoComCidfile('docker run --rm img ls')
    if (conteudo !== null) writeFileSync(p.cidfile, conteudo)
    return p
  }
  const chamadas = []
  const matar = async (id) => void chamadas.push(id)
  let p = comId(`${ID}\n`)
  let morto = await K.liberarConteiner(p, { cortado: true, cancelado: false, matar, esperaMs: 5 })
  ok('C9.10: corte no teto: `docker kill <id>` com o id lido do cidfile, e o diretório apagado', morto === ID && chamadas.length === 1 && chamadas[0] === ID && !existsSync(p.dir), JSON.stringify(chamadas))
  chamadas.length = 0
  p = comId(ID)
  morto = await K.liberarConteiner(p, { cortado: false, cancelado: true, matar, esperaMs: 5 })
  ok('C9.11: cancelamento por sinal: idem', morto === ID && chamadas.length === 1 && !existsSync(p.dir))
  chamadas.length = 0
  p = comId(ID)
  morto = await K.liberarConteiner(p, { cortado: false, cancelado: false, matar, esperaMs: 5 })
  ok('C9.12: término normal: sem kill, e o cidfile apagado', morto === null && chamadas.length === 0 && !existsSync(p.dir))
  p = comId(null)
  let erro = null
  try {
    morto = await K.liberarConteiner(p, { cortado: true, cancelado: false, matar, esperaMs: 5 })
  } catch (e) {
    erro = e
  }
  ok('C9.13: corte com cidfile inexistente: sem kill, sem erro, diretório apagado', erro === null && morto === null && chamadas.length === 0 && !existsSync(p.dir))
  p = comId('')
  morto = await K.liberarConteiner(p, { cortado: true, cancelado: false, matar, esperaMs: 5 })
  ok('C9.14: corte com cidfile vazio: sem kill', morto === null && chamadas.length === 0 && !existsSync(p.dir))
  p = comId('isto nao e um id; rm -rf /')
  morto = await K.liberarConteiner(p, { cortado: true, cancelado: false, matar, esperaMs: 5 })
  ok('C9.15: conteúdo que não parece id de contêiner nunca vai ao `docker kill`', morto === null && chamadas.length === 0)
  p = comId(null)
  setTimeout(() => writeFileSync(p.cidfile, ID), 30)
  morto = await K.liberarConteiner(p, { cortado: true, cancelado: false, matar, esperaMs: 200 })
  ok('C9.16: o cidfile aparece logo depois do corte: a segunda leitura o pega', morto === ID)
  p = comId(ID)
  erro = null
  try {
    await K.liberarConteiner(p, { cortado: true, cancelado: false, matar: async () => { throw new Error('contêiner já saiu') }, esperaMs: 5 })
  } catch (e) {
    erro = e
  }
  ok('C9.17: `docker kill` que falha (contêiner já saiu) é ignorado', erro === null && !existsSync(p.dir))

  // `executarBruto` de ponta a ponta com um "docker" de mentira: o script lê o `--cidfile` do argv, grava o id e dorme.
  const falso = resolve(dir, 'docker-falso.mjs')
  writeFileSync(falso, `import { writeFileSync } from 'node:fs'\nconst i = process.argv.indexOf('--cidfile')\nif (i > 0 && process.argv[i + 1]) writeFileSync(process.argv[i + 1], '${ID}')\nif (process.argv.includes('dormir')) setTimeout(() => {}, 5000)\n`)
  const cmdFalso = (extra) => `node ${aspa(falso.replace(/\\/g, '/'))} docker run --rm img ${extra}`
  const mortos = []
  const ganchos = { matar: async (id) => void mortos.push(id), esperaMs: 20 }
  let r = await ARQ.executarBruto(tmpdir(), cmdFalso('dormir'), 1500, true, undefined, ganchos)
  ok('C9.18: executarBruto cortado no teto: estourou e `docker kill` com o id do cidfile ANTES de resolver', r.estourou === true && mortos.length === 1 && mortos[0] === ID, JSON.stringify({ r, mortos }))
  mortos.length = 0
  const ctl = new AbortController()
  setTimeout(() => ctl.abort(), 1200)
  r = await ARQ.executarBruto(tmpdir(), cmdFalso('dormir'), 30000, true, ctl.signal, ganchos)
  ok('C9.19: executarBruto cancelado por sinal: cancelada e `docker kill` com o id', r.cancelada === true && !r.estourou && mortos.length === 1 && mortos[0] === ID, JSON.stringify({ r, mortos }))
  mortos.length = 0
  r = await ARQ.executarBruto(tmpdir(), cmdFalso('sair'), 10000, true, undefined, ganchos)
  ok('C9.20: executarBruto que termina sozinho: sem kill, código 0', r.codigo === 0 && !r.estourou && mortos.length === 0, JSON.stringify({ r, mortos }))
  r = await ARQ.executarBruto(tmpdir(), 'node -p 42', 10000, true, undefined, ganchos)
  ok('C9.21: comando sem docker run roda como antes', r.codigo === 0 && r.saida.includes('42') && mortos.length === 0)
}

console.log('\n(C10) o cartão do merge nunca abre sem a suíte medida sobre o código final (atividade real da REIN, 17/11)')
{
  const A = await empacotar('src/main/arquiteta.ts', 'arquiteta-c10.mjs')
  const FE = await empacotar('src/main/agentes/ferramentas-fechamento.ts', 'fechamento-c10.mjs')
  // As horas são as da atividade real: review 06:07:32, suíte do review cancelada às 06:08:08 pela fase 4 (correção, de código), fase 4 fechou 06:09:18.
  const fase = (numero, concluidaEmIso, extra = {}) => ({ numero, repositorio: 'Ctrle7Api', estado: 'ok', concluidaEmIso, arquivosTocados: ['Ctrle7Api/app/Services/Os/CriarOs.php'], ...extra })
  const fases = [fase(1, '2026-11-17T05:35:03.576Z'), fase(2, '2026-11-17T05:43:57.581Z'), fase(3, '2026-11-17T06:05:45.012Z'), fase(4, '2026-11-17T06:09:18.200Z', { origem: 'review' })]
  const doReview = { estado: 'nao-rodada', texto: 'não rodada (a plataforma mede a suíte inteira em paralelo)', em: '2026-11-17T06:07:32.989Z', emParaleloPelaPlataforma: true }
  const real = { slug: 'real', fases, suiteDoReview: doReview, suitesMedidas: [] }
  const tem = () => true

  const v = FE.reposComSuiteVelha(real, tem)
  ok('C10.1: a sequência real (suíte do review cancelada, NENHUMA medida): a Api está com a suíte velha e a última mudança é a da fase 4', v.faltam.join() === 'Ctrle7Api' && v.ultimas.Ctrle7Api === '2026-11-17T06:09:18.200Z' && v.fases.join() === '1,2,3,4', JSON.stringify(v))
  ok('C10.1b: ...e suiteVelhaNoMerge também acusa (era null: o cartão abria)', /Ctrle7Api/.test(String(FE.suiteVelhaNoMerge(real, tem))))

  // O corredor e o serviço de mentira: o que o `concluir_atividade` faz com a lista acima.
  const montar = (suitesMedidas, rodarComo) => {
    const ativ = { ...real, suitesMedidas: [...suitesMedidas] }
    const eventos = []
    const rodou = []
    const atividades = {
      obterAtiva: () => ativ,
      registrarSuiteMedida: (m) => ativ.suitesMedidas.push({ ...m, em: '2026-11-17T06:20:00.000Z' })
    }
    const rodar = async (slug, pasta, comando) => (rodou.push({ slug, pasta, comando }), rodarComo)
    return { ativ, eventos, rodou, atividades, rodar, opts: { emitir: (e) => eventos.push(e) } }
  }
  const verde = { saida: 'Tests: 1350 passed', codigo: 0, ms: 300000, iniciadaEm: '2026-11-17T06:10:00.000Z', compartilhada: false }
  const medirAgora = (m, ultima) => A.medidaDaSuiteAntesDoCartao(m.opts, m.atividades, m.ativ, 'Ctrle7Api', '/p/api', 'php artisan test', ultima, m.rodar)

  const m1 = montar([], verde)
  const r1 = await medirAgora(m1, v.ultimas.Ctrle7Api)
  ok('C10.2: sem medida nenhuma, o fechamento MEDE a suíte inteira da Api, esperando (o corredor roda uma vez, com o comando e a pasta)', m1.rodou.length === 1 && m1.rodou[0].comando === 'php artisan test' && m1.rodou[0].pasta === '/p/api' && r1.reaproveitada === false && r1.medida.codigo === 0, JSON.stringify({ rodou: m1.rodou, r1 }))
  ok('C10.3: a medida fica gravada (o cartão a traz) e o evento suite-medida-inicio sai', m1.ativ.suitesMedidas.length === 1 && m1.eventos.some((e) => e.event === 'suite-medida-inicio') && m1.eventos.some((e) => e.event === 'suite-medida' && e.codigo === 0))
  ok('C10.4: depois dela a Api não está mais velha (não mede duas vezes)', FE.reposComSuiteVelha(m1.ativ, tem).faltam.length === 0 && FE.suiteVelhaNoMerge(m1.ativ, tem) === null)

  const valida = { repositorio: 'Ctrle7Api', comando: 'php artisan test', codigo: 0, ms: 1000, resumo: 'ok', em: '2026-11-17T06:12:00.000Z' }
  const comValida = { ...real, suitesMedidas: [valida] }
  ok('C10.5: medida válida DEPOIS da última mudança de código: nada a medir', FE.reposComSuiteVelha(comValida, tem).faltam.length === 0)
  const m5 = montar([valida], verde)
  const r5 = await medirAgora(m5, '2026-11-17T06:09:18.200Z')
  ok('C10.5b: ...e se o fechamento for chamado assim mesmo, reaproveita a medida e não roda de novo', m5.rodou.length === 0 && r5.reaproveitada === true && r5.medida.em === valida.em)

  const anterior = { ...valida, em: '2026-11-17T06:06:11.000Z' } // a do review, iniciada ANTES da correção da fase 4
  ok('C10.6: medida anterior à correção (a suíte do review que terminou, de antes da fase 4): mede de novo', FE.reposComSuiteVelha({ ...real, suitesMedidas: [anterior] }, tem).faltam.join() === 'Ctrle7Api')
  const m6 = montar([anterior], verde)
  const r6 = await medirAgora(m6, '2026-11-17T06:09:18.200Z')
  ok('C10.6b: ...e o fechamento a mede, sem reaproveitar a velha', m6.rodou.length === 1 && r6.reaproveitada === false)

  ok('C10.7: nunca houve medida E o revisor não declarou a suíte da plataforma em paralelo (review sem suíte por outro motivo): mede', FE.reposComSuiteVelha({ ...real, suiteDoReview: { ...doReview, emParaleloPelaPlataforma: undefined } }, tem).faltam.join() === 'Ctrle7Api')
  ok('C10.7b: a suíte do review declarada como "não declarada" (revisor sem a linha "Suíte: …") também mede', FE.reposComSuiteVelha({ ...real, suiteDoReview: { ...doReview, estado: 'nao-declarada', emParaleloPelaPlataforma: undefined } }, tem).faltam.join() === 'Ctrle7Api')
  ok('C10.7c: sem NENHUM registro do review final (suiteDoReview ausente: atividade antiga ou sem review) segue como antes: a guarda é a do review', FE.reposComSuiteVelha({ ...real, suiteDoReview: undefined }, tem).faltam.length === 0)
  ok('C10.8: repositório sem comando de suíte declarado: não mede (como hoje)', FE.reposComSuiteVelha(real, () => false).faltam.length === 0)
  const soDocs = { ...real, fases: [fase(1, '2026-11-17T05:35:03.576Z', { arquivosTocados: ['Ctrle7Api/docs/ARMADILHAS.md'] }), fase(2, '2026-11-17T05:43:57.581Z', { arquivosTocados: [] })] }
  ok('C10.8b: só documentação ou fase sem arquivo tocado não pede suíte', FE.reposComSuiteVelha(soDocs, tem).faltam.length === 0)
  const comMedicaoOk = { ...real, fases: [...fases, { numero: 5, repositorio: 'Ctrle7Api', estado: 'ok', medicao: true, concluidaEmIso: '2026-11-17T06:15:00.000Z', testeDaFase: { codigo: 0, comando: 'php artisan test' } }] }
  ok('C10.8c: uma fase de medição da suíte inteira ok depois da última mudança também cobre (como antes)', FE.reposComSuiteVelha(comMedicaoOk, tem).faltam.length === 0)
  const comSuiteDeOutroRepo = { ...real, suiteDoReview: { ...doReview }, suitesMedidas: [{ ...valida, repositorio: 'Ctrle7Web', em: '2026-11-17T06:06:11.000Z' }] }
  ok('C10.8d: a medida do review é de OUTRO repositório: a Api (sem medida própria) continua faltando, com o review não servindo de marco', FE.reposComSuiteVelha(comSuiteDeOutroRepo, tem).faltam.join() === 'Ctrle7Api')
  const rodadaPeloRevisor = { ...real, suiteDoReview: { estado: 'rodada', texto: 'rodada (1350 testes, 0 vermelhos, php artisan test)', em: '2026-11-17T06:07:32.989Z' } }
  ok('C10.9: o review que RODOU a suíte segue sendo o marco (só a fase 4, depois dele, envelhece)', FE.reposComSuiteVelha(rodadaPeloRevisor, tem).fases.join() === '4')

  const mCancel = montar([], { saida: 'parcial', codigo: 1, ms: 5000, iniciadaEm: '2026-11-17T06:10:00.000Z', cancelada: true })
  const rCancel = await medirAgora(mCancel, v.ultimas.Ctrle7Api)
  ok('C10.10: suíte cancelada no fechamento (uma fase de código começou no meio): devolve "cancelada" e não grava medida', rCancel.cancelada === true && mCancel.ativ.suitesMedidas.length === 0)
  const semVeredito = { ...valida, em: '2026-11-17T06:12:00.000Z', semVeredito: true, tetoMin: 20, codigo: 1 }
  const mTeto = montar([semVeredito], verde)
  const rTeto = await medirAgora(mTeto, '2026-11-17T06:09:18.200Z')
  ok('C10.11: a medida cortada no teto SEM veredito não vale: o fechamento mede de novo', mTeto.rodou.length === 1 && rTeto.reaproveitada === false)

  const fonteMerge = readFileSync('src/main/arquiteta.ts', 'utf8').replace(/\r\n/g, '\n')
  ok('C10.12: a fiação: o `mergeComOkDoJean` mede pela `medidaDaSuiteAntesDoCartao`, depois de esperar as suítes em segundo plano, e antes do contrato novo/cartão', /await Promise\.all\(adiantadas\)[\s\S]{0,1500}reposComSuiteVelha\(atividades\.obterAtiva\(\) \?\? a, temSuite\)[\s\S]{0,900}await medidaDaSuiteAntesDoCartao\(opts, atividades, a, nome, pasta, comando/.test(fonteMerge))
}

console.log('\n(C11) consolidar e acrescentar_fase não se contradizem: a suíte que vale é a do cartão do merge')
{
  const FE = await empacotar('src/main/agentes/ferramentas-fechamento.ts', 'fechamento-c11.mjs')
  const TR = await empacotar('src/main/agentes/ferramentas-triagem.ts', 'triagem-c11.mjs')
  const fases = [{ numero: 1, repositorio: 'Ctrle7Api', estado: 'ok', concluidaEmIso: '2026-11-17T06:05:45.012Z', arquivosTocados: ['Ctrle7Api/app/X.php'] }]
  const base = { fases, pendencias: [], suitesMedidas: [], suiteDoReview: { estado: 'nao-rodada', texto: 'não rodada (a plataforma mede a suíte inteira em paralelo)', em: '2026-11-17T06:07:32.989Z', emParaleloPelaPlataforma: true } }
  ok('C11.1: suíte do review CANCELADA pela fase de correção (sem medida, sem segundo plano): consolidar e liberar não pedem fase de medição', FE.suiteDoReviewPendente(base, 'ok') === null && FE.suiteDoReviewPendente(base, 'pendente-ou-ok') === null)
  ok('C11.2: suíte do review ainda em SEGUNDO PLANO: idem (e o consolidar espera por ela, `esperarSuitesEmSegundoPlano`)', FE.suiteDoReviewPendente(base, 'ok', undefined, { suiteEmSegundoPlano: true }) === null)
  const semParalelo = { ...base, suiteDoReview: { ...base.suiteDoReview, emParaleloPelaPlataforma: undefined, texto: 'não rodada (docker recusado)' } }
  const recusa = String(FE.suiteDoReviewPendente(semParalelo, 'ok'))
  ok('C11.3: projeto SEM medição em paralelo e revisor sem suíte: a recusa de sempre, pedindo a fase de medição', /o review final NÃO rodou a suíte/.test(recusa) && /FASE DE MEDIÇÃO/.test(recusa), recusa.slice(0, 200))
  ok('C11.4: a pendência com "suíte" no título e o repositório sem suíte seguem como saída da recusa antiga', FE.suiteDoReviewPendente({ ...semParalelo, pendencias: [{ titulo: 'Suíte inteira não medida' }] }, 'ok') === null && FE.suiteDoReviewPendente(semParalelo, 'ok', undefined, { repositorioSemSuite: true }) === null)
  // A contradição de ponta a ponta: o que a recusa do consolidar mandava fazer, o acrescentar_fase recusava.
  const medicao = { nome: 'Medir a suíte inteira da Ctrle7Api', instrucao: 'rode só o comando e relate a contagem; não altere arquivo', teste: '`php artisan test`: passou = verde', medicao: true, repositorio: 'Ctrle7Api', origem: 'review' }
  ok('C11.5: a fase de medição que a recusa antiga pedia é recusada por acrescentar_fase (a contradição que a atividade real mostrou); agora o consolidar não a pede', !!TR.recusaDeFaseSoDeSuite([medicao], false, () => true) && FE.suiteDoReviewPendente(base, 'ok') === null)
  const fonte = readFileSync('src/main/arquiteta.ts', 'utf8').replace(/\r\n/g, '\n')
  ok('C11.6: a fiação: o review final grava `emParaleloPelaPlataforma` quando largou a suíte (e a trava do consolidar lê o registro, não a lista de medidas)', /registrarSuiteDoReview\(suiteDoFinal, \{ emParaleloPelaPlataforma: suitesInteiras\.length > 0 \}\)/.test(fonte))
}

console.log('\n(C12) registrar_pendencias não duplica')
{
  const FE = await empacotar('src/main/agentes/ferramentas-fechamento.ts', 'fechamento-c12.mjs')
  const ES = await empacotar('src/main/agentes/estado.ts', 'estado-c12.mjs')
  const pasta = mkdtempSync(join(dir, 'pendencias-'))
  const ativ = { slug: 'p', pasta, estado: 'revisao', titulo: 'T', fases: [] }
  const eventos = []
  const ctx = {
    atividades: { obterAtiva: () => ativ, achadosDoFinalEmAberto: () => [], gravarPendencias: () => undefined, registrarAchadosDoFinal: () => undefined, registrar: () => undefined },
    validarTetos: () => null,
    emitir: (e) => eventos.push(e)
  }
  const deps = { partirDeSugerido: () => ({}) }
  const titulo = 'RotasFechadasTest: rota do v1 fora da lista pública responde 404 em vez de 401 (já vermelho na homolog)'
  const r1 = await FE.registrarPendencias(ctx, { pendencias: [{ titulo, motivo: 'vermelho que já existia na homologação', nivel: 'nit', registrar: false }] }, deps)
  const r2 = await FE.registrarPendencias(ctx, { pendencias: [{ titulo: `  ${titulo.toUpperCase()}. `, motivo: 'motivo novo e mais claro', nivel: 'endurece', registrar: false }] }, deps)
  const lista = ES.lerPendencias(pasta).valor
  ok('C12.1: duas chamadas com o mesmo título (a segunda em outra caixa e com pontuação): UMA entrada só', lista.length === 1 && lista[0].id === 'p-1', JSON.stringify(lista))
  ok('C12.2: a segunda atualizou motivo e nível da existente', lista[0].motivo === 'motivo novo e mais claro' && lista[0].nivel === 'endurece')
  ok('C12.3: o retorno diz que atualizou e não criou outra', /p-1/.test(r2.texto ?? r2.mensagem ?? JSON.stringify(r2)) && /atualiz/.test(JSON.stringify(r2)) && /sem entrada nova|não criei outra/.test(JSON.stringify(r2)), JSON.stringify(r2).slice(0, 500))
  ok('C12.3b: a primeira chamada seguiu como sempre (uma pendência nova)', /1 pendência\(s\) nova\(s\) em pendencias\.json/.test(JSON.stringify(r1)) && !/já existia/.test(JSON.stringify(r1)))
  const r3 = await FE.registrarPendencias(ctx, { pendencias: [{ titulo: 'Outra coisa que ficou', motivo: 'fora do escopo', nivel: 'nit', registrar: false }, { titulo, motivo: 'de novo', nivel: 'nit', registrar: false }, { titulo: 'Outra coisa que ficou', motivo: 'repetida no mesmo lote', nivel: 'corrige', registrar: false }] }, deps)
  const lista3 = ES.lerPendencias(pasta).valor
  ok('C12.4: título novo cria entrada; repetida do arquivo e repetida dentro do lote só atualizam (p-1 e p-2 no total)', lista3.length === 2 && lista3[0].id === 'p-1' && lista3[1].id === 'p-2' && lista3[0].motivo === 'de novo' && lista3[1].motivo === 'repetida no mesmo lote' && lista3[1].nivel === 'corrige', JSON.stringify(lista3) + JSON.stringify(r3).slice(0, 300))
  ok('C12.5: o evento diz só quantas nasceram de verdade', eventos.filter((e) => e.event === 'pendencias-registradas').map((e) => e.quantas).join() === '1,0,1', JSON.stringify(eventos))
}

console.log(`\n${falhas ? `FALHOU: ${falhas} de ${total}` : `OK: ${total} verificações`}`)
process.exit(falhas ? 1 : 0)
