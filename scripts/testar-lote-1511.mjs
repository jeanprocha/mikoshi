#!/usr/bin/env node
/**
 * TESTE SECO do lote de 15/11 (avaliação de 14/11: docs/AVALIACAO-FABLE-3-ATIVIDADES-1411.md e docs/AVALIACAO-FABLE-PROJETOS-1411.md).
 *
 *   node scripts/testar-lote-1511.mjs
 *
 *  (1) H2: o `atividade.json` é gravado por temporário + rename (a web e o Chat o leem enquanto ele é escrito);
 *  (2) A2: o texto final do turno da sessão só de leitura — o veredito que o hook de parada engoliu fica no `resultado`;
 *  (3) A3: o texto do revisor sem forma de veredito (`temFormaDeVeredito`) e o REVIEW.md "sem veredito" que não conta como review final;
 *  (4) A1/A2: a fiação da ponte (a variável do hook só nas sessões de leitura; a escolha do texto no `result`).
 *  (O H1, o aviso da experiência do `aprovar_spec`, está em testar-gate-spec.mjs; o fluxo completo do A3 em testar-agentes-ferramentas.mjs;
 *   o A4, a linha "reviews" da medição, em testar-medir-atividade.mjs.)
 */
import { buildSync } from 'esbuild'
import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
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
const dir = mkdtempSync(join(DIST_TESTE, 'lote-1511-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const S = await empacotar('src/main/atividades.ts', 'atividades.mjs')
const A = await empacotar('src/main/arquiteta.ts', 'arquiteta.mjs')
const PONTE = await import(pathToFileURL(join(process.cwd(), 'ponte', 'provas-e-conteineres.mjs')).href)

/** Um serviço de atividades numa casa temporária; o projeto precisa de docs/.IA para abrir atividade. */
function servico(home) {
  const pasta = join(home, 'projetos', 'lab')
  mkdirSync(join(pasta, 'docs', '.IA'), { recursive: true })
  return new S.AtividadeService({ home, projeto: { apelido: 'lab', pasta }, aoMudar: () => {} })
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(1) H2: o atividade.json é gravado de forma atômica')
{
  const home = mkdtempSync(join(dir, 'home-'))
  const svc = servico(home)
  const aberta = svc.iniciar('Gravação atômica', 'provar que o atividade.json nunca fica pela metade')
  ok('a atividade abriu', aberta.ok, aberta.mensagem)
  const pasta = aberta.atividade.pasta
  // várias gravações seguidas (cada mudança de estado passa por `salvar`)
  svc.registrarOlhadaNaExperiencia('verTela')
  svc.registrarOlhadaNaExperiencia('chamarApi')
  svc.registrarOlhadaNaExperiencia('lerLegado')
  const bruto = readFileSync(join(pasta, 'atividade.json'), 'utf8')
  let json = null
  try {
    json = JSON.parse(bruto)
  } catch {
    /* fica nulo */
  }
  ok('o arquivo final é JSON válido e traz a última gravação', json?.experienciaOlhada?.lerLegado === 1 && json?.titulo === 'Gravação atômica', bruto.slice(0, 300))
  const sobras = readdirSync(pasta).filter((n) => n.endsWith('.tmp') || n.includes('.tmp'))
  ok('não sobra arquivo temporário na pasta da atividade', sobras.length === 0, sobras.join(', '))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(2) A2: o texto do turno da sessão só de leitura (ponte/provas-e-conteineres.mjs)')
{
  const { escolherTextoFinalDoTurno: escolher, temFormaDeVeredito: forma } = PONTE
  const veredito = '**Veredito:** não liberar.\n- [corrige] src/a.ts:10 falta validar o CEP. Risco: comum; dano médio; sem janela.\nSuíte: rodada (10 testes, 0 vermelhos, npm test)'
  const hook = 'Não consegui cumprir o hook de parada: há um contêiner vivo.'
  ok('forma de veredito: "Veredito" em negrito, marcador de nível, linha "Suíte:", "Resposta:" do observador, "sem achados"',
    forma('**Veredito:** x') && forma('Veredito: x') && forma('- [nit] a.ts:1 x') && forma('Suíte: não rodada (motivo)') && forma('**Resposta:** a versão está em config/app.php') && forma('Resposta: x') && forma('Sem achados.'))
  ok('...e o texto do hook de parada, a frase solta e o vazio não têm forma de veredito', !forma(hook) && !forma('Terminei.') && !forma('') && !forma(undefined))
  const r1 = escolher({ textoFinal: hook, ultimoComForma: veredito, somenteLeitura: true, subtype: 'success' })
  ok('texto final sem forma + anterior com forma: o anterior vai em `resultado` e o começo do descartado em `resultadoFinalDescartado`', r1.resultado === veredito && r1.resultadoFinalDescartado === hook, JSON.stringify(r1))
  const r2 = escolher({ textoFinal: 'x'.repeat(900), ultimoComForma: veredito, somenteLeitura: true, subtype: 'success' })
  ok('...o texto descartado vai cortado (300 caracteres)', r2.resultadoFinalDescartado?.length === 300)
  const r3 = escolher({ textoFinal: veredito, ultimoComForma: '- [nit] outro texto anterior', somenteLeitura: true, subtype: 'success' })
  ok('texto final COM forma de veredito: vale o final, nada descartado', r3.resultado === veredito && !('resultadoFinalDescartado' in r3))
  const r4 = escolher({ textoFinal: hook, ultimoComForma: '', somenteLeitura: true, subtype: 'success' })
  ok('sem nenhum texto anterior com forma: o final como veio (o review dirá "sem veredito")', r4.resultado === hook && !('resultadoFinalDescartado' in r4))
  const r5 = escolher({ textoFinal: hook, ultimoComForma: veredito, somenteLeitura: false, subtype: 'success' })
  ok('sessão de escrita (dev): nunca troca o texto', r5.resultado === hook && !('resultadoFinalDescartado' in r5))
  const r6 = escolher({ textoFinal: '(terminou com problema: limite de turnos)', ultimoComForma: veredito, somenteLeitura: true, subtype: 'error_max_turns' })
  ok('fim com problema (subtype diferente de success): o aviso do problema não é escondido', r6.resultado.startsWith('(terminou com problema') && !('resultadoFinalDescartado' in r6))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(3) A3: o texto do revisor sem forma de veredito não conta como review')
{
  const forma = A.temFormaDeVeredito
  ok('o texto do hook de parada (a atividade 2 de 14/11) NÃO tem forma de veredito', !forma('Não consegui cumprir o hook de parada') && !forma('   ') && !forma(''))
  ok('veredito de verdade tem: "Veredito:", achado com marcador, "Suíte:", linha de critério ("C3 ATENDIDO"), "sem achados"',
    forma('Veredito: liberar') && forma('**Veredito** liberar') && forma('- [endurece] a.ts:1 x') && forma('Suíte: rodada (1 teste)') && forma('- **C3 ATENDIDO** — a.ts:4') && forma('Nenhum achado.'))
  // o REVIEW.md: o bloco "sem veredito" não é review final e um review final de verdade o substitui
  const home = mkdtempSync(join(dir, 'home-'))
  const svc = servico(home)
  const aberta = svc.iniciar('Review sem veredito', 'o revisor não entregou o veredito')
  const caminho = join(aberta.atividade.pasta, 'REVIEW.md')
  const ler = () => (existsSync(caminho) ? readFileSync(caminho, 'utf8') : '')
  const r = svc.registrarReview('final', undefined, '## Sem veredito\n\nSem veredito: o revisor não entregou o veredito (texto final: Não consegui cumprir o hook de parada)', { semVeredito: true })
  ok('registrarReview final com semVeredito grava o bloco "sem veredito"', r.ok && ler().includes('Sem veredito: o revisor não entregou o veredito (texto final: Não consegui') && ler().includes('# Review final SEM VEREDITO'), ler())
  ok('...mas não é review final: temReviewFinal falso, totalReviewsFinais intacto, sem o carimbo do último final', svc.temReviewFinal() === false && !(svc.obterAtiva().totalReviewsFinais ?? 0) && !svc.obterAtiva().ultimoReviewFinalEm)
  svc.registrarReview('final', undefined, '## Veredito do revisor\n\n- [nit] a.ts:1 x\nSuíte: rodada (1 teste, 0 vermelhos, npm test)')
  ok('o review final de verdade vale (temReviewFinal, 1 final) e leva o lugar do "sem veredito" no arquivo', svc.temReviewFinal() === true && svc.obterAtiva().totalReviewsFinais === 1 && ler().includes('## Veredito do revisor') && !ler().includes('Sem veredito:'), ler())
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(4) A1 e A2: a fiação na ponte de trabalho')
{
  const fonte = readFileSync(join(process.cwd(), 'ponte', 'ponte-trabalho.mjs'), 'utf8')
  const env = /env: \{[\s\S]*?NADA_RODANDO_SEM_DOCKER: '1'[\s\S]*?\},\s*\n\s*permissionMode/.exec(fonte)?.[0] ?? ''
  ok('A1: NADA_RODANDO_SEM_DOCKER vai só quando a sessão é de leitura (somenteLeitura ou observador), nunca para o executor',
    /\.\.\.\(somenteLeitura \|\| papel === 'observador' \|\| papel === 'observador-po' \? \{ NADA_RODANDO_SEM_DOCKER: '1' \} : \{\}\)/.test(env), env)
  ok('A2: o `result` passa pelo escolherTextoFinalDoTurno e o turno-fim leva o resultadoFinalDescartado',
    /escolherTextoFinalDoTurno\(\{ textoFinal: resultadoTexto/.test(fonte) && /event: 'turno-fim'[^\n]*resultadoFinalDescartado/.test(fonte))
  ok('A2: o laço guarda o último texto do assistente com forma de veredito, só na sessão de leitura', /if \(sessaoDeLeitura && temFormaDeVeredito\(bloco\.text\)\) ultimoComFormaDeVeredito = bloco\.text/.test(fonte))
}

// ---------------------------------------------------------------------------------------------------------------------------------
console.log('\n(5) A1 e A2 de verdade: a ponte de trabalho rodando contra um SDK falso')
{
  const ponte = join(dir, 'ponte')
  const sdk = join(ponte, 'node_modules', '@anthropic-ai', 'claude-agent-sdk')
  mkdirSync(sdk, { recursive: true })
  for (const f of ['ponte-trabalho.mjs', 'ferramentas-negadas.mjs', 'provas-e-conteineres.mjs']) copyFileSync(join(process.cwd(), 'ponte', f), join(ponte, f))
  writeFileSync(join(sdk, 'package.json'), JSON.stringify({ name: '@anthropic-ai/claude-agent-sdk', type: 'module', main: 'index.js' }))
  // O SDK falso: guarda o `env` que a ponte passou; o revisor diz o veredito e, depois, o hook de parada engole o texto final.
  const registro = join(dir, 'env-do-sdk.json')
  writeFileSync(
    join(sdk, 'index.js'),
    `import { writeFileSync } from 'node:fs'
export function query({ options }) {
  writeFileSync(${JSON.stringify(registro)}, JSON.stringify({ sem: options.env.NADA_RODANDO_SEM_DOCKER ?? null, sessao: options.env.MIKOSHI_SESSAO }))
  return {
    interrupt: async () => {},
    async *[Symbol.asyncIterator]() {
      yield { type: 'system', subtype: 'init', session_id: 's-falsa', model: 'modelo-falso' }
      yield { type: 'assistant', message: { content: [{ type: 'text', text: '**Veredito:** não liberar.\\n- [corrige] src/a.ts:10 falta validar o CEP. Risco: comum; dano médio; sem janela.\\nSuíte: não rodada (teste)' }] } }
      yield { type: 'assistant', message: { content: [{ type: 'text', text: 'Não consegui cumprir o hook de parada: há um contêiner vivo.' }] } }
      yield { type: 'result', subtype: 'success', result: 'Não consegui cumprir o hook de parada: há um contêiner vivo.', total_cost_usd: 0, session_id: 's-falsa' }
    }
  }
}
`
  )
  const rodar = (extra) =>
    new Promise((resolvePromise, rejeita) => {
      const proc = spawn('node', [join(ponte, 'ponte-trabalho.mjs'), 'modelo-falso', ''], { cwd: ponte, stdio: ['pipe', 'pipe', 'inherit'] })
      let buffer = ''
      const saida = []
      proc.stdout.on('data', (d) => {
        buffer += d
        let i
        while ((i = buffer.indexOf('\n')) >= 0) {
          try {
            saida.push(JSON.parse(buffer.slice(0, i)))
          } catch {
            /* ruído */
          }
          buffer = buffer.slice(i + 1)
        }
      })
      proc.on('error', rejeita)
      proc.on('exit', () => resolvePromise(saida))
      proc.stdin.end(`${JSON.stringify({ cmd: 'iniciar', pedidoBase64: Buffer.from('revise').toString('base64'), ...extra })}\n`)
      setTimeout(() => (proc.kill(), rejeita(new Error('a ponte falsa não terminou em 60 s'))), 60_000)
    })
  const revisor = await rodar({ somenteLeitura: true })
  const envRevisor = JSON.parse(readFileSync(registro, 'utf8'))
  const fimRevisor = revisor.find((e) => e.event === 'turno-fim')
  ok('A1: o revisor (somenteLeitura) recebe NADA_RODANDO_SEM_DOCKER=1 e MIKOSHI_SESSAO=revisor', envRevisor.sem === '1' && envRevisor.sessao === 'revisor', JSON.stringify(envRevisor))
  ok('A2: o hook de parada engoliu o texto final, mas o `turno-fim` leva o veredito em `resultado`', fimRevisor?.resultado?.startsWith('**Veredito:** não liberar') && fimRevisor.resultado.includes('[corrige] src/a.ts:10'), JSON.stringify(fimRevisor))
  ok('A2: ...e o começo do texto descartado vai em `resultadoFinalDescartado`', fimRevisor?.resultadoFinalDescartado?.startsWith('Não consegui cumprir o hook de parada'), JSON.stringify(fimRevisor))
  const dev = await rodar({})
  const envDev = JSON.parse(readFileSync(registro, 'utf8'))
  const fimDev = dev.find((e) => e.event === 'turno-fim')
  ok('A1: o executor (dev) NÃO recebe a variável (o contêiner dele é dele) e é MIKOSHI_SESSAO=executor', envDev.sem === null && envDev.sessao === 'executor', JSON.stringify(envDev))
  ok('A2: o executor não tem o texto trocado: o `resultado` é o final como veio, sem `resultadoFinalDescartado`', fimDev?.resultado?.startsWith('Não consegui cumprir o hook de parada') && !('resultadoFinalDescartado' in fimDev), JSON.stringify(fimDev))
}


console.log(falhas ? `\n${falhas} falha(s) de ${total}` : `\ntudo certo (${total} casos)`)
process.exit(falhas ? 1 : 0)
