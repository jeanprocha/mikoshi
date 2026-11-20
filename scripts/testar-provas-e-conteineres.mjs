#!/usr/bin/env node
/**
 * TESTE da saída de teste guardada e da limpeza de contêineres órfãos (decisão do Jean, 2026-10-25,
 * docs/REAVALIACAO-CAPACIDADES.md item 6): `ponte/provas-e-conteineres.mjs` (a ponte), `src/main/provasDeTeste.ts` (o lado
 * da Arquiteta) e a costura entre eles e `ponte/ponte-trabalho.mjs`. Sem docker de verdade: um docker FALSO injetável.
 *
 * Prova, em ordem:
 *  1. `comandoCasaComDeclarado`: igual, declarado + argumentos no fim e `cd x && declarado` casam; outro comando não;
 *  2. `gravarProvaDeTeste`: nome `teste-<papel>-<rotulo>-<hora>.log`, cabeçalho com o comando, saída inteira; duas no mesmo
 *     segundo não se pisam; saída gigante guarda o final;
 *  3. `criarGuardaDeConteineres` (docker falso): remove só o criado DENTRO da janela de uma chamada com docker, da imagem
 *     certa, e NUNCA o que já existia antes, o `mikoshi-manter-*`, o de outra imagem, o criado fora da janela (outra sessão) nem
 *     o de hora ilegível; encerrar duas vezes não remove duas; sem imagem ou sem chamada o guarda não pergunta nada ao docker;
 *  4. `criadoEmMs` lê o formato do `docker ps` (com fuso);
 *  5. `provasDaSessao`/`provasDeTeste`/`paragrafoDasProvasDeTeste` (lado da Arquiteta): imagens tiradas do comando, o arquivo
 *     que a ponte gravou é achado pelo nome, o parágrafo do brief aponta o mais recente e some quando não há prova;
 *  6. a COSTURA: `ponte-trabalho.mjs` de verdade, com um SDK falso e o docker falso: o teste declarado vira log e evento, o
 *     comando comum não, o contêiner criado pela chamada é removido ANTES do `turno-fim`, e os que não podem sair ficam.
 *
 * Rode com `npm run test:provas-e-conteineres`.
 */
import { buildSync } from 'esbuild'
import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const raiz = process.cwd()
const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(raiz, 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'provas-'))

const modulo = await import(pathToFileURL(resolve('ponte/provas-e-conteineres.mjs')).href)
const { comandoCasaComDeclarado, gravarProvaDeTeste, criarGuardaDeConteineres, criadoEmMs, horaParaNome } = modulo
const saidaTs = join(dir, 'provasDeTeste.mjs')
buildSync({ entryPoints: ['src/main/provasDeTeste.ts'], bundle: true, format: 'esm', platform: 'node', outfile: saidaTs, logLevel: 'error' })
const { provasDaSessao, provasDeTeste, paragrafoDasProvasDeTeste, rotuloDaFase } = await import(pathToFileURL(saidaTs).href)

let falhas = 0
function ok(cond, descricao) {
  if (cond) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

const IMAGEM = 'ctrle7-php85-test:latest'
const TESTE = `docker run --rm -u 1000:1000 -v /x:/x -w /x ${IMAGEM} php artisan test`
const hojeUtc = (ms) => {
  const d = new Date(ms)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} +0000 UTC`
}

console.log('\n1. comandoCasaComDeclarado')
{
  ok(comandoCasaComDeclarado(TESTE, [TESTE]), 'igual ao declarado')
  ok(comandoCasaComDeclarado(`${TESTE} --filter=Cliente --compact`, [TESTE]), 'declarado + argumentos no fim')
  ok(comandoCasaComDeclarado(`cd /x &&   ${TESTE}`, [TESTE]), 'declarado depois de um cd (espaços normalizados)')
  ok(!comandoCasaComDeclarado('ls -la', [TESTE]), 'outro comando não casa')
  ok(!comandoCasaComDeclarado(TESTE, []) && !comandoCasaComDeclarado('', [TESTE]), 'sem declarados ou sem comando: não casa')
}

console.log('\n2. gravarProvaDeTeste')
{
  const pasta = join(dir, 'ativ', 'provas')
  const agora = new Date(2026, 9, 25, 14, 3, 11)
  const a = gravarProvaDeTeste({ pasta, papel: 'revisor', rotulo: 'final', comando: TESTE, saida: 'Tests: 1273 passed\nlinha final', agora })
  ok(a && a.endsWith('teste-revisor-final-20261025-140311.log'), `nome pelo contrato, veio ${a && a.split(/[\\/]/).pop()}`)
  const texto = readFileSync(a, 'utf8')
  ok(texto.includes(`# comando: ${TESTE}`) && texto.includes('Tests: 1273 passed\nlinha final'), 'cabeçalho com o comando e a saída inteira')
  const b = gravarProvaDeTeste({ pasta, papel: 'revisor', rotulo: 'final', comando: TESTE, saida: 'segunda', agora })
  ok(b && b !== a && b.endsWith('-2.log') && readFileSync(a, 'utf8').includes('1273'), 'no mesmo segundo ganha -2 e não pisa na primeira')
  const grande = gravarProvaDeTeste({ pasta, papel: 'executor', rotulo: 'fase1', comando: TESTE, saida: `${'x'.repeat(3 * 1024 * 1024)}FIM-DA-SUITE`, erro: true, agora })
  const g = readFileSync(grande, 'utf8')
  ok(g.endsWith('FIM-DA-SUITE\n') && g.length < 2.5 * 1024 * 1024 && g.includes('só o final') && g.includes('devolveu erro'), 'saída gigante guarda o final e marca o corte e o erro')
  ok(horaParaNome(agora) === '20261025-140311', 'horaParaNome')
}

console.log('\n3. criarGuardaDeConteineres com docker falso')
{
  // O "relógio" e o "docker" são do teste; todo contêiner tem imagem, nome e hora de criação (ms).
  let agora = Date.parse('2026-10-25T14:00:00Z')
  const estado = [
    { id: 'aaa111', nome: 'antigo-de-antes', imagem: IMAGEM, criado: agora - 3600_000 },
    { id: 'bbb222', nome: 'mikoshi-manter-ctrle7-php85', imagem: IMAGEM, criado: agora - 7200_000 }
  ]
  const chamadasAoDocker = []
  const removidos = []
  const docker = (args) => {
    chamadasAoDocker.push(args.join(' '))
    if (args[0] === 'ps') {
      const imagem = args[args.indexOf('--filter') + 1].replace('ancestor=', '')
      return estado.filter((c) => c.imagem === imagem).map((c) => `${c.id}\t${c.nome}\t${c.criado === 'ilegivel' ? 'ontem a noite' : hojeUtc(c.criado)}`).join('\n')
    }
    if (args[0] === 'rm') {
      const i = estado.findIndex((c) => c.id === args[2])
      if (i >= 0) estado.splice(i, 1)
      removidos.push(args[2])
      return ''
    }
    return ''
  }
  const guarda = criarGuardaDeConteineres({ imagens: [IMAGEM], docker, agora: () => agora })
  guarda.iniciar()
  // A chamada de teste abre; durante ela nascem: o do teste, um parado de propósito, de outra imagem, de hora ilegível;
  // e (de outra sessão, FORA da janela) um criado 10 minutos antes de a chamada abrir, que só apareceu depois.
  guarda.abrirChamada('t1')
  agora += 4000
  estado.push({ id: 'ccc333', nome: 'orfao-do-teste', imagem: IMAGEM, criado: agora - 2000 })
  estado.push({ id: 'ddd444', nome: 'mikoshi-manter-ctrle7-php85-novo', imagem: IMAGEM, criado: agora - 2000 })
  estado.push({ id: 'eee555', nome: 'outra-imagem', imagem: 'mysql:8', criado: agora - 2000 })
  estado.push({ id: 'fff666', nome: 'hora-ilegivel', imagem: IMAGEM, criado: 'ilegivel' })
  estado.push({ id: 'ggg777', nome: 'de-outra-sessao-antiga', imagem: IMAGEM, criado: agora - 600_000 })
  guarda.fecharChamada('t1')
  agora += 60_000
  // criado DEPOIS da janela fechada (>2,5 s): é de outra coisa rodando agora
  estado.push({ id: 'hhh888', nome: 'criado-depois', imagem: IMAGEM, criado: agora - 1000 })
  const r = guarda.encerrar()
  ok(removidos.length === 1 && removidos[0] === 'ccc333', `só o órfão do teste foi removido (removeu: ${removidos.join(', ') || 'nada'})`)
  ok(r.removidos.length === 1 && r.removidos[0].nome === 'orfao-do-teste', 'o retorno diz o que saiu (id e nome, nada de conteúdo)')
  const restam = estado.map((c) => c.nome).sort()
  ok(
    ['antigo-de-antes', 'mikoshi-manter-ctrle7-php85', 'mikoshi-manter-ctrle7-php85-novo', 'outra-imagem', 'hora-ilegivel', 'de-outra-sessao-antiga', 'criado-depois'].every((n) => restam.includes(n)),
    `ficaram: antes da sessão, mikoshi-manter-*, outra imagem, hora ilegível, fora da janela (${restam.join(', ')})`
  )
  const antes = removidos.length
  guarda.encerrar()
  ok(removidos.length === antes, 'encerrar de novo não remove nada')

  // Sem chamada com docker, ou sem imagem: não pergunta nada.
  const mudo = []
  const semChamada = criarGuardaDeConteineres({ imagens: [IMAGEM], docker: (a) => (mudo.push(a), '') })
  semChamada.encerrar()
  ok(mudo.length === 0, 'sem chamada de teste na sessão, o encerramento não toca o docker')
  const semImagem = criarGuardaDeConteineres({ imagens: [], docker: (a) => (mudo.push(a), '') })
  semImagem.iniciar()
  semImagem.abrirChamada('x')
  semImagem.encerrar()
  ok(mudo.length === 0, 'sem imagem declarada, o guarda é inerte')

  // Docker que falha (sem daemon): nada quebra.
  const quebrado = criarGuardaDeConteineres({ imagens: [IMAGEM], docker: () => { throw new Error('sem daemon') } })
  quebrado.iniciar()
  quebrado.abrirChamada('x')
  ok(quebrado.encerrar().removidos.length === 0, 'docker que lança: nada removido, nada quebra')
  void chamadasAoDocker
}

console.log('\n4. criadoEmMs')
{
  ok(criadoEmMs('2026-10-25 14:03:11 -0300 -03') === Date.parse('2026-10-25T17:03:11Z'), 'com fuso -0300')
  ok(criadoEmMs('2026-10-25 14:03:11 +0000 UTC') === Date.parse('2026-10-25T14:03:11Z'), 'UTC')
  ok(criadoEmMs('2026-10-25 14:03:11.123456 +0000 UTC') === Date.parse('2026-10-25T14:03:11Z'), 'com fração de segundo')
  ok(criadoEmMs('ontem') === null, 'formato desconhecido: null')
}

console.log('\n5. lado da Arquiteta')
{
  const p = provasDaSessao({ pastaDaAtividade: join(dir, 'ativ5'), papel: 'revisor', rotulo: 'final', comandos: [TESTE, TESTE, '  ', 'npm test'] })
  ok(p.imagens.length === 1 && p.imagens[0] === IMAGEM, `imagem tirada do comando declarado, veio ${JSON.stringify(p.imagens)}`)
  ok(p.comandos.length === 2 && p.pasta.endsWith('provas'), 'comandos sem repetição nem vazio; pasta provas/')
  ok(rotuloDaFase(3) === 'fase3', 'rotuloDaFase')

  const ativ = join(dir, 'ativ5')
  ok(provasDeTeste(ativ).length === 0 && paragrafoDasProvasDeTeste(ativ) === '', 'sem pasta de provas: lista vazia e nenhum parágrafo')
  const a = gravarProvaDeTeste({ pasta: p.pasta, papel: 'executor', rotulo: 'fase2', comando: TESTE, saida: 'ok', agora: new Date(2026, 9, 25, 10, 0, 0) })
  writeFileSync(join(p.pasta, 'fora-do-contrato.log'), 'x')
  const b = gravarProvaDeTeste({ pasta: p.pasta, papel: 'revisor', rotulo: 'final', comando: TESTE, saida: 'ok', agora: new Date(2026, 9, 25, 11, 0, 0) })
  const todas = provasDeTeste(ativ)
  ok(todas.length === 2 && todas.every((x) => x.caminho === a || x.caminho === b), 'o que a ponte gravou é achado pelo nome; o que foge do contrato é ignorado')
  ok(provasDeTeste(ativ, 'fase2').length === 1 && provasDeTeste(ativ, 'fase2')[0].caminho === a, 'filtro por fase')
  const par = paragrafoDasProvasDeTeste(ativ)
  ok(par.includes(a) && par.includes(b) && par.includes('leia antes de rodar de novo'), 'o parágrafo do brief aponta os arquivos e manda ler antes de rodar de novo')
}

console.log('\n6. a costura com ponte-trabalho.mjs (SDK falso + docker falso)')
{
  const ponte = join(dir, 'ponte')
  mkdirSync(join(ponte, 'node_modules', '@anthropic-ai', 'claude-agent-sdk'), { recursive: true })
  for (const f of ['ponte-trabalho.mjs', 'ferramentas-negadas.mjs', 'custo-da-sessao.mjs', 'sem-atribuicao.mjs']) copyFileSync(join(raiz, 'ponte', f), join(ponte, f))
  // O módulo da ponte, com o `docker` trocado pelo falso (lido de um arquivo de estado). Tudo mais é o código de verdade.
  const real = pathToFileURL(resolve('ponte/provas-e-conteineres.mjs')).href
  writeFileSync(
    join(ponte, 'provas-e-conteineres.mjs'),
    `import { readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import * as real from ${JSON.stringify(real)}
export const { criarVigiaDeSessaoParada, comandoCasaComDeclarado, comandoRodaTesteDeclarado, gravarProvaDeTeste, escolherTextoFinalDoTurno, escolherTextoDaParadaDoDev, RE_PARADA_DE_PROPOSITO, temFormaDeVeredito } = real
const ESTADO = ${JSON.stringify(join(dir, 'docker-estado.json'))}
const LOG = ${JSON.stringify(join(dir, 'docker-log.txt'))}
const utc = (ms) => { const d = new Date(ms); const p = (n) => String(n).padStart(2, '0'); return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds()) + ' +0000 UTC' }
function docker(args) {
  appendFileSync(LOG, args.join(' ') + '\\n')
  const estado = JSON.parse(readFileSync(ESTADO, 'utf8'))
  if (args[0] === 'ps') {
    const imagem = args[args.indexOf('--filter') + 1].replace('ancestor=', '')
    return estado.filter((c) => c.imagem === imagem).map((c) => c.id + '\\t' + c.nome + '\\t' + utc(c.criado)).join('\\n')
  }
  if (args[0] === 'rm') writeFileSync(ESTADO, JSON.stringify(estado.filter((c) => c.id !== args[2])))
  return ''
}
export function criarGuardaDeConteineres(o) { return real.criarGuardaDeConteineres({ ...o, docker }) }
`
  )
  // Estado inicial do docker falso: dois que já existiam (um parado de propósito).
  writeFileSync(
    join(dir, 'docker-estado.json'),
    JSON.stringify([
      { id: 'velho1', nome: 'travado-de-ontem', imagem: IMAGEM, criado: Date.now() - 86_400_000 },
      { id: 'fixo1', nome: 'mikoshi-manter-ctrle7-php85', imagem: IMAGEM, criado: Date.now() - 3_600_000 }
    ])
  )
  const pastaProvas = join(dir, 'atividade-viva', 'provas')
  // O SDK falso: a sessão roda o teste declarado (que "cria" dois contêineres: o do teste e um parado de propósito), roda um `ls`
  // comum e termina. O estado do docker falso muda no meio da chamada, como mudaria de verdade.
  writeFileSync(join(ponte, 'node_modules', '@anthropic-ai', 'claude-agent-sdk', 'package.json'), JSON.stringify({ name: '@anthropic-ai/claude-agent-sdk', type: 'module', main: 'index.js' }))
  writeFileSync(
    join(ponte, 'node_modules', '@anthropic-ai', 'claude-agent-sdk', 'index.js'),
    `import { readFileSync, writeFileSync } from 'node:fs'
const ESTADO = ${JSON.stringify(join(dir, 'docker-estado.json'))}
const TESTE = ${JSON.stringify(`${TESTE} --filter=Cliente`)}
export function query() {
  return {
    interrupt: async () => {},
    async *[Symbol.asyncIterator]() {
      yield { type: 'system', subtype: 'init', session_id: 's-falsa', model: 'modelo-falso' }
      yield { type: 'assistant', message: { content: [{ type: 'text', text: 'vou rodar o teste' }, { type: 'tool_use', id: 't1', name: 'Bash', input: { command: TESTE } }] } }
      const estado = JSON.parse(readFileSync(ESTADO, 'utf8'))
      estado.push({ id: 'novo1', nome: 'contêiner-do-teste', imagem: ${JSON.stringify(IMAGEM)}, criado: Date.now() })
      estado.push({ id: 'fixo2', nome: 'mikoshi-manter-ctrle7-php85-b', imagem: ${JSON.stringify(IMAGEM)}, criado: Date.now() })
      writeFileSync(ESTADO, JSON.stringify(estado))
      yield { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'Tests: 3 passed (SAIDA-COMPLETA-DO-TESTE)', is_error: false }] } }
      yield { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'ls -la' } }] } }
      yield { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't2', content: 'total 0', is_error: false }] } }
      yield { type: 'result', subtype: 'success', result: 'feito', total_cost_usd: 0, session_id: 's-falsa' }
    }
  }
}
`
  )
  const eventos = await new Promise((resolvePromise, rejeita) => {
    const proc = spawn('node', [join(ponte, 'ponte-trabalho.mjs'), 'modelo-falso', ''], { cwd: ponte, stdio: ['pipe', 'pipe', 'inherit'] })
    const saida = []
    let buffer = ''
    proc.stdout.on('data', (d) => {
      buffer += d
      let i
      while ((i = buffer.indexOf('\n')) >= 0) {
        const linha = buffer.slice(0, i)
        buffer = buffer.slice(i + 1)
        try {
          saida.push(JSON.parse(linha))
        } catch {
          // ruído
        }
      }
    })
    proc.on('error', rejeita)
    proc.on('exit', () => resolvePromise(saida))
    const pedido = { cmd: 'iniciar', pedidoBase64: Buffer.from('rode o teste').toString('base64'), provas: { pasta: pastaProvas, papel: 'executor', rotulo: 'fase4', comandos: [TESTE], imagens: [IMAGEM] } }
    proc.stdin.end(`${JSON.stringify(pedido)}\n`)
    setTimeout(() => {
      proc.kill()
      rejeita(new Error('a ponte falsa não terminou em 60 s'))
    }, 60_000)
  })
  const nomes = eventos.map((e) => e.event)
  const logs = existsSync(pastaProvas) ? readdirSync(pastaProvas) : []
  ok(logs.length === 1 && /^teste-executor-fase4-\d{8}-\d{6}\.log$/.test(logs[0]), `um log só (o do teste declarado), pelo contrato de nome: ${JSON.stringify(logs)}`)
  ok(logs.length === 1 && readFileSync(join(pastaProvas, logs[0]), 'utf8').includes('SAIDA-COMPLETA-DO-TESTE'), 'o log tem a saída do teste')
  const prova = eventos.find((e) => e.event === 'prova-de-teste')
  ok(prova && prova.caminho.endsWith(logs[0]) && !('saida' in prova), 'evento prova-de-teste com o caminho (e sem a saída)')
  const limpeza = eventos.find((e) => e.event === 'conteineres-removidos')
  ok(limpeza && limpeza.removidos.length === 1 && limpeza.removidos[0].id === 'novo1', `evento conteineres-removidos só com o do teste: ${JSON.stringify(limpeza?.removidos)}`)
  ok(nomes.indexOf('conteineres-removidos') >= 0 && nomes.indexOf('conteineres-removidos') < nomes.indexOf('turno-fim'), 'a limpeza acontece ANTES do turno-fim')
  const final = JSON.parse(readFileSync(join(dir, 'docker-estado.json'), 'utf8')).map((c) => c.id).sort()
  ok(final.join(',') === 'fixo1,fixo2,velho1', `no docker falso sobraram o de ontem e os dois mikoshi-manter-* (${final.join(',')})`)
  ok(nomes.filter((n) => n === 'prova-de-teste').length === 1, 'o `ls -la` não gerou prova')

  // Sem `provas` no pedido (pedido avulso, observador, fase em paralelo): nenhum cuidado, nenhuma pergunta ao docker.
  writeFileSync(join(dir, 'docker-log.txt'), '')
  writeFileSync(join(dir, 'docker-estado.json'), JSON.stringify([{ id: 'novo9', nome: 'qualquer', imagem: IMAGEM, criado: Date.now() }]))
  const semProvas = await new Promise((resolvePromise, rejeita) => {
    const proc = spawn('node', [join(ponte, 'ponte-trabalho.mjs'), 'modelo-falso', ''], { cwd: ponte, stdio: ['pipe', 'pipe', 'inherit'] })
    let tudo = ''
    proc.stdout.on('data', (d) => (tudo += d))
    proc.on('error', rejeita)
    proc.on('exit', () => resolvePromise(tudo))
    proc.stdin.end(`${JSON.stringify({ cmd: 'iniciar', pedidoBase64: Buffer.from('x').toString('base64') })}\n`)
    setTimeout(() => (proc.kill(), rejeita(new Error('sem provas: não terminou'))), 60_000)
  })
  ok(!semProvas.includes('prova-de-teste') && !semProvas.includes('conteineres-removidos') && JSON.parse(readFileSync(join(dir, 'docker-estado.json'), 'utf8')).length === 3, 'sem `provas` no pedido, nada é gravado nem removido (o SDK falso cria 2, o estado tinha 1: os 3 ficam)')
  ok(readFileSync(join(dir, 'docker-log.txt'), 'utf8') === '', 'e o docker nem é consultado')
}

rmSync(DIST_TESTE, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
