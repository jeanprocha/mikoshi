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
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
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

console.log(`\n${falhas ? `FALHOU: ${falhas} de ${total}` : `OK: ${total} verificações`}`)
process.exit(falhas ? 1 : 0)
