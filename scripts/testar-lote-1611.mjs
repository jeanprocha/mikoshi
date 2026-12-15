#!/usr/bin/env node
/**
 * TESTE SECO do lote de 16/11 (rodada 10 da REIN): o caminho da suíte inteira no review e no fechamento.
 *
 *   node scripts/testar-lote-1611.mjs
 *
 *  (1) a suíte é medida de novo depois das correções (`reposComSuiteVelha` com "não rodada" + medida da plataforma; medição sem teste gravado não cobre);
 *  (2) fase que só roda a suíte é recusada (pela marca `medicao`, "sem mudar código", plataforma que vai medir) e os textos param de pedi-la;
 *  (3) uma suíte inteira por vez (fila) e a repetição única da suíte que falhou só por tempo esgotado;
 *  (4) o pedido ao revisor não manda rodar o que a plataforma já mediu;
 *  (5) descrições do entregar_para_qa e do consultar_ambiente; para-documentar.md na rodada de teste.
 *
 * Os dados são os arquivos reais da rodada 10 em scripts/fixtures/rodada-10/.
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
const dir = mkdtempSync(join(DIST_TESTE, 'lote-1611-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const FIX = 'scripts/fixtures/rodada-10'
const lerJson = (nome) => JSON.parse(readFileSync(join(FIX, nome), 'utf8'))
const F = await empacotar('src/main/agentes/ferramentas-fechamento.ts', 'fechamento.mjs')

console.log('\n(1) a suíte é medida de novo depois das correções (atividade real da rodada 10)')
{
  const r10 = lerJson('atividade-r10.json')
  const semMedicao = { ...r10, fases: r10.fases.filter((f) => !f.medicao) }
  // 17/11: a fase 1 real é do "projeto" (corpos de prova em provas/obs, sem comando de suíte): só a Api e o Web declaram suíte, como na ficha da rodada.
  const temReal = (r) => r === 'Ctrle7Api' || r === 'Ctrle7Web'
  const v0 = F.reposComSuiteVelha(semMedicao, temReal)
  ok('1.1: sem as fases 7 e 8, a suíte "não rodada" com medida da plataforma envelhece nos dois repositórios', v0.faltam.sort().join() === 'Ctrle7Api,Ctrle7Web' && v0.fases.join() === '5,6', JSON.stringify(v0))
  const v = F.reposComSuiteVelha(r10, temReal)
  ok('1.2: com as fases 7 (sem teste gravado) e 8 (teste 0): falta só a Api; as fases são 5 e 6', v.faltam.join() === 'Ctrle7Api' && v.fases.join() === '5,6', JSON.stringify(v))
  const fase7 = r10.fases.find((f) => f.numero === 7)
  ok('1.2: a fase 7 real fechou sem teste gravado e a 8 com saída 0', !fase7.testeDaFase && r10.fases.find((f) => f.numero === 8).testeDaFase.codigo === 0)
  const posterior = { repositorio: 'Ctrle7Api', comando: 'php artisan test', codigo: 0, ms: 1000, em: '2026-11-16T16:30:00.000Z' }
  const v2 = F.reposComSuiteVelha({ ...r10, suitesMedidas: [...r10.suitesMedidas, posterior] }, temReal)
  ok('1.3: uma medida da plataforma depois das 13:24:46 (BRT) tira a Api de `faltam`', v2.faltam.length === 0, JSON.stringify(v2))
  const anterior = { ...posterior, em: '2026-11-16T16:20:00.000Z' }
  ok('1.3: a medida de antes da última correção da Api não cobre', F.reposComSuiteVelha({ ...r10, suitesMedidas: [...r10.suitesMedidas, anterior] }, temReal).faltam.join() === 'Ctrle7Api')
  const m = F.suiteVelhaNoMerge(r10, temReal)
  ok('1.4: suiteVelhaNoMerge acompanha: recusa citando a Api e as fases 5, 6', /fases 5, 6/.test(String(m)) && /Ctrle7Api/.test(String(m)) && !/Ctrle7Web/.test(String(m)), String(m))
  ok('1.4: sem a falta, suiteVelhaNoMerge devolve null', F.suiteVelhaNoMerge({ ...r10, suitesMedidas: [...r10.suitesMedidas, posterior] }, temReal) === null)
  ok('1.5: repositório sem comando de suíte não entra', F.reposComSuiteVelha(semMedicao, (r) => r === 'Ctrle7Web').faltam.join() === 'Ctrle7Web')
  // 17/11: era "segue como antes (nada a comparar)" e foi o defeito grave: com a suíte do review cancelada e NENHUMA medida, o cartão do merge abria sem
  // suíte. Sem medida de um repositório com mudança de código, a suíte dele falta (e o fechamento a mede).
  ok('1.5: "não rodada" sem nenhuma medida da plataforma: cada repositório com código mudado falta (o cartão não abre sem medida)', F.reposComSuiteVelha({ ...r10, suitesMedidas: [] }, () => true).faltam.length > 0)
  const pendencias = F.suiteDoReviewPendente
  ok('1.6: a trava do "não rodada" não foi tocada (suiteDoReviewPendente existe)', typeof pendencias === 'function')
}

console.log('\n(2) fase que só roda a suíte é recusada, pela marca e pelo comando, e os textos param de pedi-la')
{
  const TR = await empacotar('src/main/agentes/ferramentas-triagem.ts', 'triagem.mjs')
  const r10 = lerJson('atividade-r10.json')
  const deAtividade = (n) => {
    const f = r10.fases.find((x) => x.numero === n)
    return { nome: f.nome, instrucao: f.instrucao, teste: f.teste, medicao: f.medicao, repositorio: f.repositorio, origem: f.origem }
  }
  const f7 = deAtividade(7)
  const f8 = deAtividade(8)
  ok('2.1: a fase 7 real é "só de suíte" ("sem mudar código" não conta como verbo de mudança)', TR.faseSoDeRodarSuite(f7) === true && TR.faseSoDeRodarSuite(f8) === true)
  ok('2.2: com a plataforma cobrindo, as fases 7 e 8 reais são recusadas', !!TR.recusaDeFaseSoDeSuite([f7], true) && !!TR.recusaDeFaseSoDeSuite([f8], true))
  const medira = (repo) => repo === 'Ctrle7Api' || repo === 'Ctrle7Web'
  const r7 = TR.recusaDeFaseSoDeSuite([f7], false, medira)
  const r8 = TR.recusaDeFaseSoDeSuite([f8], false, medira)
  ok('2.3: sem cobertura ainda, mas com comando de suíte declarado (a plataforma vai medir): as duas são recusadas', !!r7 && !!r8)
  ok('2.4: a mensagem diz o que vale (mediu em paralelo ao review e mede de novo, sozinha, antes do cartão do merge)', /em paralelo ao review/.test(r7) && /mede de novo, sozinha/.test(r7) && /antes do cartão do merge/.test(r7) && /nada foi acrescentado/.test(r7), r7)
  ok('2.5: repositório sem comando de suíte declarado: a fase de medição segue aceita', TR.recusaDeFaseSoDeSuite([f7], false, () => false) === null)
  ok('2.6: sem a função (como antes), a fase de medição sem cobertura é aceita', TR.recusaDeFaseSoDeSuite([f7], false) === null)
  const contagem = { nome: 'Contar as rotas do v1 sem middleware', instrucao: 'Rode o grep e relate quantas rotas do v1 não têm auth; não altere arquivo.', teste: '`grep -c "Route::" routes/api.php`: passou = número relatado', medicao: true, repositorio: 'Ctrle7Api' }
  ok('2.7: medição que não é a suíte (uma contagem) continua aceita, mesmo com a plataforma cobrindo', TR.recusaDeFaseSoDeSuite([contagem], true, medira) === null)
  const correcao = { nome: 'Api: espelhar a observação na leitura do cabeçalho', instrucao: 'Corrija o GET do cabeçalho para devolver a observação e acrescente o caso no teste; rode a suíte do arquivo e depois a suíte inteira da Api.', teste: '`php artisan test --filter=Cliente`: passou = verde', repositorio: 'Ctrle7Api' }
  ok('2.8: fase de correção de código que cita a suíte no texto continua aceita', TR.recusaDeFaseSoDeSuite([correcao], true, medira) === null)
  ok('2.9: "sem mudar/alterar/tocar/editar" também limpa a negação, e a marca medicao basta sem verbo na instrução', ['sem mudar', 'sem alterar', 'sem tocar', 'sem modificar', 'sem editar'].every((neg) => TR.faseSoDeRodarSuite({ nome: 'Medir a suíte inteira', instrucao: `Rode a suíte inteira e relate o total, ${neg} código.` }) === true) && TR.faseSoDeRodarSuite({ nome: 'Conferir', instrucao: 'Apenas rode.', teste: '`npm test`: passou = nada vermelho', medicao: true }) === true)
  ok('2.10: sem a marca, a fase com verbo de mudança segue fora da regra', TR.faseSoDeRodarSuite({ nome: 'Medir a suíte', instrucao: 'Corrija o teste e rode a suíte inteira.' }) === false)
  const fonteA = readFileSync('src/main/arquiteta.ts', 'utf8')
  ok('2.11: a fiação em acrescentar_fase passa o "repositório tem comando de suíte" (temSuiteNoRepositorio)', /recusaDeFaseSoDeSuite\(\s*fases,[\s\S]{0,260}temSuiteNoRepositorio\(opts, atividades, repositorio\)/.test(fonteA))
  // O que a trava do liberar/consolidar diz: com medida da plataforma ela não pede fase de medição que a recusa barraria.
  const semMedicoes = { ...r10, fases: r10.fases.filter((f) => !f.medicao) }
  ok('2.12: "não rodada" + medida da plataforma: liberar/consolidar não pedem a fase de medição (a recusa dela fecharia a saída)', F.suiteDoReviewPendente(semMedicoes, 'pendente-ou-ok') === null && F.suiteDoReviewPendente(semMedicoes, 'ok') === null)
  ok('2.13: "não rodada" sem nenhuma medida da plataforma segue pedindo a fase de medição', /FASE DE MEDIÇÃO/.test(String(F.suiteDoReviewPendente({ ...semMedicoes, suitesMedidas: [], pendencias: [] }, 'ok'))))
  const nota = F.notaDasSuitesInteiras(r10.suitesMedidas)
  ok('2.14: a nota ao Arquiteta diz que "Suíte: não rodada" é o esperado, sem fase de medição, e que a plataforma mede de novo', /"Suíte: não rodada" é o esperado/.test(nota) && /não abra fase de medição/.test(nota) && /mede de novo depois das fases de correção/.test(nota), nota.slice(0, 500))
  ok('2.15: o pedido da linha da suíte não promete mais a fase de medição', !/fase de medição/.test(F.PEDIDO_DA_LINHA_DA_SUITE.replace(/sem fase de medição/, '')) && /mede de novo depois das correções/.test(F.PEDIDO_DA_LINHA_DA_SUITE))
  const D = await empacotar('src/main/agentes/descricoes.ts', 'descricoes.mjs')
  const textos = [D.DESCRICAO_LIBERAR_PUBLICACAO, D.DESCRICAO_ENTREGAR_PARA_QA]
  ok('2.16: a descrição do liberar_publicacao diz que "não rodada" é o esperado, e a do entregar_para_qa manda `entregar_para_revisao` nos dois casos em que o review vem antes', /"Suíte: não rodada" é o esperado/.test(textos[0]) && !/REVIEW SEM SUÍTE NÃO LIBERA/.test(textos[0]) && /com fase de publicação ou repositório coberto pelo ambiente[^.]*entregar_para_revisao/.test(textos[1]))
  const meta = readFileSync('ponte/metodologia.md', 'utf8')
  ok('2.17: a metodologia (contrato da arquiteta e do revisor) não manda mais abrir fase de medição pelo "não rodada"', /fase de MEDIÇÃO da suíte é recusada/.test(meta) && /"não rodada" é o esperado/.test(meta) && !/até uma fase de medição\./.test(meta.split('## Contrato da arquiteta (v1')[0]))
}

console.log('\n(3) uma suíte inteira por vez, e a repetição única do tempo esgotado')
{
  const SA = await empacotar('src/main/suiteDaArvore.ts', 'suite-da-arvore.mjs')
  const V = await empacotar('src/main/vermelhosDaSuite.ts', 'vermelhos.mjs')
  // A saída real vem do docker na VPS, em LF; num checkout antigo no Windows a fixture pode estar em CRLF (o .gitattributes só vale para checkout novo).
  const semCR = (t) => t.replace(/\r\n/g, '\n')
  const log1 = semCR(readFileSync(join(FIX, 'medicao-web-1.saida.txt'), 'utf8'))
  const logRepeticao = semCR(readFileSync(join(FIX, 'medicao-web-repeticao.saida.txt'), 'utf8'))
  const r10 = lerJson('atividade-r10.json')
  const resumoApi = r10.suitesMedidas.find((s) => s.repositorio === 'Ctrle7Api').resumo
  const dorme = (ms) => new Promise((r) => setTimeout(r, ms))

  const nomes1 = V.soTempoEsgotado(log1)
  ok('3.1: medicao-web-1.saida.txt (3 testes, todos "Test timed out in 5000ms") é reconhecido como só tempo esgotado, com os 3 nomes', Array.isArray(nomes1) && nomes1.length === 3 && nomes1.every((n) => /^testes\/lint\/contador\.test\.ts > props-funcao em toda grafia > /.test(n)), JSON.stringify(nomes1))
  ok('3.2: medicao-web-repeticao.saida.txt (1 teste, tempo esgotado) idem', (V.soTempoEsgotado(logRepeticao) ?? []).length === 1)
  ok('3.3: a saída da Api da rodada (falha de asserção do Pest, campo `resumo`) não é só tempo esgotado', V.soTempoEsgotado(resumoApi) === null)
  // O log real traz a cor do terminal entre "Error" e ":"; troca só o primeiro tempo esgotado por uma falha de asserção.
  const mista = log1.replace(/Error(\u001b\[\d+m)?: Test timed out in 5000ms\./, 'AssertionError$1: expected 1 to be 2')
  ok('3.4: a mesma saída do Web com UM dos tempos esgotados trocado por asserção não é só tempo esgotado', mista !== log1 && V.soTempoEsgotado(mista) === null)
  ok('3.5: saída vazia, verde ou sem bloco FAIL não repete', V.soTempoEsgotado('') === null && V.soTempoEsgotado(' ✓ a.test.ts (2 tests) 10ms\n Tests  2 passed (2)') === null)
  ok('3.6: "Hook timed out" também conta (saída escrita à mão, no formato do Vitest)', JSON.stringify(V.soTempoEsgotado(' FAIL  a.test.ts [ a.test.ts ]\nError: Hook timed out in 10000ms.\n')) === '["a.test.ts [ a.test.ts ]"]')

  // A fila: nunca duas ao mesmo tempo, na ordem de chegada; a medida conta do início de verdade.
  let simultaneas = 0
  let maxSimultaneas = 0
  const eventos = []
  const fila = SA.criarSuiteDaArvore({
    hash: (pasta) => `h-${pasta}`,
    executar: async (pasta) => {
      simultaneas++
      maxSimultaneas = Math.max(maxSimultaneas, simultaneas)
      eventos.push(`início ${pasta}`)
      await dorme(60)
      eventos.push(`fim ${pasta}`)
      simultaneas--
      return { saida: 'ok', codigo: 0 }
    }
  })
  const t0 = Date.now()
  const [m1, m2, m3] = await Promise.all([fila.rodar('a-1', '/r/api', 'composer test'), fila.rodar('a-1', '/r/web', 'npm test'), fila.rodar('a-1', '/r/outro', 'npm test')])
  ok('3.7: três suítes pedidas juntas rodam uma depois da outra, nunca sobrepostas, na ordem de chegada', maxSimultaneas === 1 && eventos.join('|') === 'início /r/api|fim /r/api|início /r/web|fim /r/web|início /r/outro|fim /r/outro', eventos.join('|'))
  ok('3.8: a medida da segunda começa quando a primeira termina (iniciadaEm da 2ª >= início + ms da 1ª), e `ms` não inclui a espera na fila', Date.parse(m2.iniciadaEm) >= Date.parse(m1.iniciadaEm) + m1.ms - 5 && Date.parse(m3.iniciadaEm) >= Date.parse(m2.iniciadaEm) + m2.ms - 5 && m2.ms < 120 && m3.ms < 120 && Date.now() - t0 >= 170, JSON.stringify([m1, m2, m3].map((m) => [m.iniciadaEm, m.ms])))
  const mesma = await Promise.all([fila.rodar('a-1', '/r/api', 'composer test'), fila.rodar('a-1', '/r/api', 'composer test')])
  ok('3.9: o compartilhamento por árvore continua (mesma árvore: a medida pronta, sem rodar de novo)', mesma.every((m) => m.compartilhada === true) && eventos.length === 6)

  // A repetição.
  const sequencia = (...saidas) => {
    const chamadas = []
    const s = SA.criarSuiteDaArvore({
      hash: () => 'h',
      soTempoEsgotado: V.soTempoEsgotado,
      executar: async (pasta, comando) => {
        chamadas.push(`${pasta} ${comando}`)
        return saidas[Math.min(chamadas.length - 1, saidas.length - 1)]
      }
    })
    return { s, chamadas }
  }
  const verde = { saida: ' Test Files  1 passed (1)\n Tests  57 passed (57)', codigo: 0 }
  const a = sequencia({ saida: log1, codigo: 1 }, verde)
  const ra = await a.s.rodar('x', '/r/web', 'npm test')
  ok('3.10: o Web com 3 tempos esgotados (saída real) repete UMA vez e vale a segunda: verde, com a marca e os 3 nomes', a.chamadas.length === 2 && ra.codigo === 0 && ra.repetidaPorTempoEsgotado?.length === 3, JSON.stringify([a.chamadas.length, ra.codigo, ra.repetidaPorTempoEsgotado]))
  const b = sequencia({ saida: resumoApi, codigo: 1 }, verde)
  const rb = await b.s.rodar('x', '/r/api', 'php artisan test')
  ok('3.11: a saída da Api (asserção) NÃO repete: roda uma vez e devolve o vermelho sem marca', b.chamadas.length === 1 && rb.codigo === 1 && rb.repetidaPorTempoEsgotado === undefined)
  const c = sequencia({ saida: mista, codigo: 1 }, verde)
  const rc = await c.s.rodar('x', '/r/web', 'npm test')
  ok('3.12: mistura de tempo esgotado com asserção NÃO repete', c.chamadas.length === 1 && rc.codigo === 1 && rc.repetidaPorTempoEsgotado === undefined)
  const d = sequencia({ saida: log1, codigo: 1 }, { saida: logRepeticao, codigo: 1 }, verde)
  const rd = await d.s.rodar('x', '/r/web', 'npm test')
  ok('3.13: a repetição que falha de novo devolve o vermelho (a segunda saída), sem terceira rodada', d.chamadas.length === 2 && rd.codigo === 1 && rd.saida === logRepeticao && rd.repetidaPorTempoEsgotado?.length === 3, JSON.stringify([d.chamadas.length, rd.codigo]))
  const e = sequencia(verde)
  const re = await e.s.rodar('x', '/r/web', 'npm test')
  ok('3.14: suíte verde não repete e não leva marca', e.chamadas.length === 1 && re.repetidaPorTempoEsgotado === undefined)
  // A repetição fica sozinha na fila: uma segunda suíte pedida durante a primeira só começa depois da repetição.
  const ordem = []
  const f = SA.criarSuiteDaArvore({
    hash: (pasta) => `h-${pasta}`,
    soTempoEsgotado: V.soTempoEsgotado,
    executar: async (pasta) => {
      ordem.push(`início ${pasta}`)
      await dorme(30)
      ordem.push(`fim ${pasta}`)
      return ordem.filter((o) => o === 'início /r/web').length === 1 && pasta === '/r/web' ? { saida: log1, codigo: 1 } : verde
    }
  })
  await Promise.all([f.rodar('x', '/r/web', 'npm test'), f.rodar('x', '/r/api', 'composer test')])
  ok('3.15: a repetição roda ainda sozinha na fila: a outra suíte só começa depois dela', ordem.join('|') === 'início /r/web|fim /r/web|início /r/web|fim /r/web|início /r/api|fim /r/api', ordem.join('|'))
  const fonteA = readFileSync('src/main/arquiteta.ts', 'utf8')
  ok('3.16: a fiação: a suíte da árvore recebe soTempoEsgotado, e o evento suite-medida e a nota levam a marca', /criarSuiteDaArvore\(\{[^\n]*soTempoEsgotado \}\)/.test(fonteA) && (fonteA.match(/repetidaPorTempoEsgotado/g) ?? []).length >= 12)
  const nota = F.notaDasSuitesInteiras([{ repositorio: 'Ctrle7Web', comando: 'npm test', codigo: 0, ms: 1000, resumo: '', vermelhos: [], repetidaPorTempoEsgotado: nomes1 }])
  ok('3.17: o texto que vai para a Arquiteta diz "repetida uma vez por tempo esgotado" com os nomes', /repetida uma vez por tempo esgotado/.test(nota) && nomes1.every((n) => nota.includes(n)), nota)
}

console.log('\n(4) o pedido ao revisor não manda rodar o que a plataforma já mediu')
{
  const r10 = lerJson('atividade-r10.json')
  const pedidoReal = readFileSync(join(FIX, 'revisor-1.md'), 'utf8')
  const verif5 = lerJson('verificacao-fase-5.depois.json')
  const em = '2026-11-16T15:57:04.000Z'
  // O que o pedido real da rodada 10 trazia: as áreas do mapa e a lista de verificações declaradas (copiadas do revisor-1.md, não escritas à mão).
  const declaradas = (repo) => {
    const linha = pedidoReal.split('\n').find((l) => l.startsWith('**Verificações declaradas**')) ?? ''
    const trecho = linha.split(new RegExp(`${repo} \\(`))[1] ?? ''
    const ate = trecho.search(/; Ctrle7|\. Rode as verificações/)
    return [...(ate < 0 ? trecho : trecho.slice(0, ate)).matchAll(/`([^`]+)`/g)].map((m) => m[1]).filter((c) => !c.startsWith('cd '))
  }
  const declaradasApi = declaradas('Ctrle7Api')
  const declaradasWeb = declaradas('Ctrle7Web')
  ok('4.0: (o dado real) o pedido da rodada 10 trazia o "O que rodar", o "**Ctrle**: a SUÍTE INTEIRA" e as 5 verificações declaradas (3 do Web, 2 da Api)', /\*\*O que rodar \(só isto\):\*\*/.test(pedidoReal) && /\*\*Ctrle\*\*: a SUÍTE INTEIRA, porque o plano pediu/.test(pedidoReal) && declaradasApi.length === 2 && declaradasWeb.length === 3, JSON.stringify([declaradasApi.length, declaradasWeb.length]))

  const areasWeb = [
    { area: 'os', argumentos: '-- src/composables/os src/componentes/os', porque: ['src/api/os.ts', 'src/componentes/os/comercialos.vue'] },
    { area: 'cliente', argumentos: '-- Cliente useBuscaRemota', porque: ['src/componentes/os-nova/formulariodocliente.vue'] },
    { area: 'chamadas-da-api', argumentos: '-- src/api', porque: ['src/api/clientes.ts'] }
  ]
  const areasApi = [
    { area: 'os', argumentos: '--filter=Os', porque: ['app/http/resources/osresource.php'] },
    { area: 'cliente', argumentos: '--filter=Cliente', porque: ['app/http/requests/cliente/alterarclienterequest.php'] },
    { area: 'contrato', argumentos: '--testsuite=Contrato', porque: ['tests/contrato/sonda-contrato.json'] }
  ]
  const tocadosDe = (repo) => r10.fases.filter((f) => f.repositorio === repo && [3, 4, 5, 6].includes(f.numero)).flatMap((f) => f.arquivosTocados.map((c) => c.replace(`${repo}/`, '')))
  const entradas = [
    { nome: 'Ctrle7Web', areas: areasWeb, semMapa: false, arquivos: tocadosDe('Ctrle7Web') },
    { nome: 'Ctrle7Api', areas: areasApi, semMapa: false, arquivos: tocadosDe('Ctrle7Api') }
  ]
  ok('4.1: as entradas vêm dos arquivos tocados das fases 3 a 6 da atividade real', entradas[0].arquivos.length === 10 && entradas[1].arquivos.length === 27, JSON.stringify(entradas.map((e) => e.arquivos.length)))
  const comPlataforma = F.pedidoDeTestesPorArea(entradas, undefined, ['Ctrle7Api', 'Ctrle7Web'])
  ok('4.2: com a Api e o Web medidos pela plataforma o pedido não tem "O que rodar" nem filtro nem área, e diz que fica só o teste pontual', !/O que rodar/.test(comPlataforma.paragrafo) && !comPlataforma.paragrafo.includes('--filter=') && !comPlataforma.paragrafo.includes('--testsuite=') && !comPlataforma.paragrafo.includes('área **') && /teste pontual de um trecho do diff de que duvidar \(um arquivo, um teste\)/.test(comPlataforma.paragrafo) && comPlataforma.rodaAlgo === false, comPlataforma.paragrafo)
  ok('4.3: o REVIEW.md registra o que foi pedido de fato: uma linha por repositório medido, sem área', comPlataforma.lista.length === 2 && comPlataforma.lista.every((l) => /suíte inteira medida pela plataforma/.test(l) && !l.includes('--filter=')), comPlataforma.lista.join('\n'))
  const semPlataforma = F.pedidoDeTestesPorArea(entradas, undefined)
  ok('4.4: sem a plataforma medindo, o pedido de hoje continua igual (O que rodar, as áreas e os argumentos no fim do comando)', /\*\*O que rodar \(só isto\):\*\*/.test(semPlataforma.paragrafo) && semPlataforma.paragrafo.includes('área **os** → `--filter=Os`') && semPlataforma.paragrafo.includes('área **chamadas-da-api** → `-- src/api`') && semPlataforma.rodaAlgo === true && !/JÁ está rodando/.test(semPlataforma.paragrafo))
  const soApi = F.pedidoDeTestesPorArea(entradas, undefined, ['Ctrle7Api'])
  ok('4.5: só a Api medida: o Web segue com as áreas dele e a Api sai do "O que rodar"', soApi.paragrafo.includes('**Ctrle7Web**: área **os**') && !soApi.paragrafo.includes('--filter=Os') && soApi.rodaAlgo === true)

  const vApi = { nome: 'Ctrle7Api', numero: 5, em, resultados: verif5.resultados }
  ok('4.6: a verificação real da fase 5 (pint e Arquitetura rodaram) cobre as duas verificações declaradas da Api: nenhuma é pedida de novo', F.verificacoesQueFaltam(declaradasApi, vApi).length === 0, JSON.stringify(F.verificacoesQueFaltam(declaradasApi, vApi)))
  ok('4.7: o Web não tem verificação (o arquivo da fase 6 não está nos dados): as 3 checagens estáticas (vue-tsc, eslint, excecoes:contar) seguem pedidas', JSON.stringify(F.verificacoesQueFaltam(declaradasWeb, undefined)) === JSON.stringify(declaradasWeb) && declaradasWeb.some((c) => /vue-tsc/.test(c)) && declaradasWeb.some((c) => /eslint/.test(c)) && declaradasWeb.some((c) => /excecoes:contar/.test(c)))
  const vWebParcial = { nome: 'Ctrle7Web', numero: 6, em, resultados: [{ comando: declaradasWeb[0], codigo: 0, ms: 40000, linhas: ['ok'] }, { comando: declaradasWeb[1], codigo: 1, estourou: true, pulada: true, linhas: ['não rodou: a verificação passou do tempo'] }] }
  const faltamWeb = F.verificacoesQueFaltam(declaradasWeb, vWebParcial)
  ok('4.8: verificação que rodou só em parte: a que rodou sai do pedido; a que foi pulada ou cortada e a que nem entrou continuam pedidas', faltamWeb.length === 2 && faltamWeb[0] === declaradasWeb[1] && faltamWeb[1] === declaradasWeb[2])
  const par = F.paragrafoDaVerificacaoJaRodada([vApi])
  ok('4.9: o resultado entra no pedido: comando sem o embrulho docker, o código, o tempo, a hora e a fase', par.includes('`vendor/bin/pint --test` → 0 (67 s)') && par.includes('`php artisan test --testsuite=Arquitetura --exclude-group=plantas` → 0 (12 s)') && par.includes('Ctrle7Api, fase 5, às 15:57Z') && !par.includes('docker run') && !par.includes('ctrle7-php85-test'), par)
  ok('4.10: o que foi pulado aparece como "não rodou" com o motivo (a área cliente passou do teto de 120 s)', /`php artisan test --filter=Cliente`: não rodou \(área cliente: leva mais que o teto/.test(par), par)
  ok('4.11: o parágrafo manda ler em vez de rodar e deixa só o teste pontual', /não rode de novo o que está aqui/.test(par) && /teste pontual de um trecho do diff de que duvidar/.test(par))
  ok('4.12: sem nenhuma verificação, nenhum parágrafo', F.paragrafoDaVerificacaoJaRodada([]) === '')

  // O "Ctrle" do pedido real: o arquivo estava só CITADO na instrução da fase 3 (Ctrle/includes/classes/cadgeral.php:2619), a atividade não tocou o repositório.
  const CT = await empacotar('src/main/agentes/correcao-do-techlead.ts', 'correcao.mjs')
  const A = await empacotar('src/main/arquiteta.ts', 'arquiteta.mjs')
  const fasesOk = r10.fases.filter((f) => f.estado === 'ok').map((f) => ({ estado: 'ok', instrucao: f.instrucao, arquivosTocados: f.arquivosTocados }))
  const comCitados = CT.arquivosTocadosPelaAtividade(join(dir, 'sem-pasta'), fasesOk, A.arquivosCitados)
  const semCitados = CT.arquivosTocadosPelaAtividade(join(dir, 'sem-pasta'), fasesOk, () => [])
  ok('4.13: (a origem) com as citações da instrução entra "Ctrle/includes/classes/cadgeral.php"; só com o que foi tocado, nenhum arquivo do Ctrle', comCitados.some((c) => c.startsWith('Ctrle/')) && !semCitados.some((c) => c.startsWith('Ctrle/')), JSON.stringify(comCitados.filter((c) => c.startsWith('Ctrle/'))))
  const fonteA = readFileSync('src/main/arquiteta.ts', 'utf8')
  ok('4.14: a fiação: repositório só citado, sem arquivo tocado nem fase, fica fora do pedido (arquivosTocadosPorRepositorio)', /const reais = repartidosPorRepositorio\(a, arquivosTocadosPelaAtividade\(a\.pasta, a\.fases, \(\) => \[\]\)\)/.test(fonteA) && /reais\.some\(\(x\) => x\.nome === r\.nome && x\.arquivos\.length\) \|\| a\.fases\.some\(\(f\) => f\.repositorio === r\.nome\)/.test(fonteA))
  ok('4.15: a fiação: o pedido filtra as verificações declaradas pelas que a da última fase não rodou, traz o resultado e o REVIEW.md o grava', /verificacoesQueFaltam\(x\.comandos, jaRodadaDe\(x\.nome\)\)/.test(fonteA) && /paragrafoDaVerificacaoJaRodada\(verificacoesJaRodadas\)/.test(fonteA) && /verificação da fase \$\{v\.numero\}/.test(fonteA) && /lido\.arvore !== agora/.test(fonteA))
}

console.log('\n(5) descrições e a conclusão da rodada de teste')
{
  const D = await empacotar('src/main/agentes/descricoes.ts', 'descricoes5.mjs')
  const fonteA = readFileSync('src/main/arquiteta.ts', 'utf8')
  // O critério é o que o techlead enxerga (fase de publicação no plano, ou repositório coberto pelo ambiente da atividade), não "review à frente":
  // na rodada 10 ele chamou entregar_para_qa primeiro porque a descrição do entregar_para_revisao dizia "só existe em plano com fase de publicação".
  ok('5.1: o entregar_para_qa diz em quais dois casos a chamada é entregar_para_revisao', /com fase de publicação ou repositório coberto pelo ambiente: `entregar_para_revisao`/.test(D.DESCRICAO_ENTREGAR_PARA_QA))
  ok('5.1: o entregar_para_revisao vale nos dois casos, e não diz mais "só existe em plano com fase de publicação"', /plano com fase de publicação \(ambiente\), ou código em repositório coberto pelo ambiente da atividade/.test(D.DESCRICAO_ENTREGAR_PARA_REVISAO) && !/Só existe em plano com fase de publicação/.test(D.DESCRICAO_ENTREGAR_PARA_REVISAO))
  ok('5.2: o consultar_ambiente diz uma instrução por consulta e sem ";" em posição nenhuma', /UMA instrução por consulta, sem ";" em posição nenhuma/.test(fonteA))
  ok('5.3: a conclusão da rodada de teste grava o para-documentar.md pela MESMA função do caminho normal (uma só definição, duas chamadas)', (fonteA.match(/function gravarParaDocumentar\(/g) ?? []).length === 1 && (fonteA.match(/gravarParaDocumentar\(opts, /g) ?? []).length === 2 && /if \(a\.teste\) \{\s*gravarParaDocumentar\(opts, atividades\.obterAtiva\(\) \?\? a, paraDocumentar, documentacao\)\s*return \{ ok: false, mensagem: MENSAGEM_SEM_MERGE_NO_TESTE \}/.test(fonteA))
  ok('5.4: (o comportamento) numa rodada de teste com gate o arquivo existe depois do concluir_atividade: scripts/testar-multi-repo.mjs, caso (10a1)', existsSync('scripts/testar-multi-repo.mjs') && /\(10a1\) rodada de teste com gate/.test(readFileSync('scripts/testar-multi-repo.mjs', 'utf8')))
}

console.log(`\n${total - falhas}/${total} ok`)
process.exit(falhas ? 1 : 0)
