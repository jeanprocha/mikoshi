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

console.log(`\n${falhas ? `FALHOU: ${falhas} de ${total}` : `OK: ${total} verificações`}`)
process.exit(falhas ? 1 : 0)
