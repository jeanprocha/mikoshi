#!/usr/bin/env node
/**
 * O DEV e o REVISOR FALSOS da simulação do G.29 (`scripts/simular-agentes.mjs`). A simulação copia este arquivo para
 * `<raiz>/mikoshi-ponte/ponte-trabalho.mjs`, que é onde `rodarExecutor` (src/main/arquiteta.ts) o procura; ele fala o
 * mesmo protocolo do ponte-trabalho de verdade: uma linha `iniciar` no stdin e eventos JSON no stdout, terminando em
 * `turno-fim`. Nenhum modelo, nenhum dólar.
 *
 *  - Fase de código (não `somenteLeitura`): escreve arquivos de verdade no repositório do laboratório (a pasta de trabalho
 *    é o `cwd`), RODA o teste da fase de verdade e conta o que deu. Cada fase tem o seu roteiro (`OBRAS`): a fase 2
 *    deixa um teste que FALHA enquanto a camada de dados (fase 4, da triagem) não existe — é o que dá motivo real às
 *    duas reprovações do techlead e ao pedido de triagem.
 *  - Revisor (`somenteLeitura`): devolve o veredito que o roteiro gravou em `veredito.txt`, ao lado deste arquivo.
 *
 * Os eventos imitam os do ponte-trabalho real (`sessao`, `uso`, `texto`, `ferramenta-inicio`, `ferramenta-fim`,
 * `turno-fim`), para a Frequência da plataforma web ter o que mostrar. O ritmo (`SIM_RITMO`, ms) espaça os eventos.
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const AQUI = dirname(fileURLToPath(import.meta.url))
const RITMO = Number(process.env.SIM_RITMO ?? 0)
const POSICAO = process.env.SIM_POSICAO === 'fim' ? 'fim' : 'topo'
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms))
const emitir = (e) => process.stdout.write(`${JSON.stringify(e)}\n`)
const de64 = (b) => (b ? Buffer.from(b, 'base64').toString('utf8') : '')

// ---------------------------------------------------------------------------------------------------------------------
// As obras de cada fase: arquivos que o dev escreve e o que ele conta no fim.
// ---------------------------------------------------------------------------------------------------------------------

// Sem a linha de fim de propósito: é o achado [corrige] do review final, e a fase 6 o conserta.
const VENCIDAS_JS =
  '// Separa as tarefas vencidas das que ainda estão no prazo. A data de "hoje" vem de fora, para o teste não depender do relógio.\n' +
  'export function separarVencidas(tarefas, hoje) {\n' +
  '  const vencidas = tarefas.filter((t) => t.vence < hoje).sort((a, b) => a.vence.localeCompare(b.vence))\n' +
  '  const emDia = tarefas.filter((t) => t.vence >= hoje)\n' +
  '  return { vencidas, emDia }\n' +
  '}'

const TESTE_1 =
  "import assert from 'node:assert/strict'\n" +
  "import { separarVencidas } from '../src/vencidas.js'\n" +
  "const { vencidas, emDia } = separarVencidas([{ id: 1, vence: '2026-10-20' }, { id: 2, vence: '2026-11-05' }, { id: 3, vence: '2026-10-15' }], '2026-10-27')\n" +
  'assert.deepEqual(vencidas.map((t) => t.id), [3, 1])\n' +
  'assert.deepEqual(emDia.map((t) => t.id), [2])\n' +
  "console.log('ok: separarVencidas separa e ordena da mais antiga')\n"

const ROTA_VENCIDAS_JS =
  "import { lerTarefas } from './dados.js'\n" +
  "import { separarVencidas } from './vencidas.js'\n" +
  'export function rotaVencidas(hoje) {\n  return separarVencidas(lerTarefas(), hoje).vencidas\n}\n'

// Importa a rota por import dinâmico: sem `src/dados.js` o teste cai com ERR_MODULE_NOT_FOUND (falha de verdade).
const TESTE_2 =
  "import assert from 'node:assert/strict'\n" +
  "const { rotaVencidas } = await import('../src/rota-vencidas.js')\n" +
  "assert.deepEqual(rotaVencidas('2026-10-27').map((t) => t.id), [3, 1])\n" +
  "console.log('ok: rotaVencidas devolve só as vencidas, da mais antiga')\n"

const TELA_JS =
  "import { separarVencidas } from './vencidas.js'\n" +
  '// Hoje a ordem é a do cadastro; a posição das vencidas vem de src/ordenacao.json (fase de correção da QA).\n' +
  "export function renderTela(tarefas, hoje, ordem = 'cadastro') {\n" +
  '  const { vencidas } = separarVencidas(tarefas, hoje)\n' +
  "  const marca = (t) => `<li class=\"${vencidas.includes(t) ? 'vencida' : 'em-dia'}\">${t.titulo} — vence ${t.vence}</li>`\n" +
  '  const emDia = tarefas.filter((t) => !vencidas.includes(t))\n' +
  "  const lista = ordem === 'vencidas-no-topo' ? [...vencidas, ...emDia] : ordem === 'vencidas-no-fim' ? [...emDia, ...vencidas] : tarefas\n" +
  '  return `<main data-ordem="${ordem}"><ul>${lista.map(marca).join(\'\')}</ul></main>`\n' +
  '}\n'

const TESTE_3 =
  "import assert from 'node:assert/strict'\n" +
  "import { renderTela } from '../src/tela.js'\n" +
  "const html = renderTela([{ titulo: 'A', vence: '2026-10-01' }, { titulo: 'B', vence: '2026-12-01' }], '2026-10-27')\n" +
  "assert.ok(html.includes('class=\"vencida\"') && html.includes('B'))\n" +
  "console.log('ok: a tela marca as vencidas')\n"

const DADOS_JS =
  "import { readFileSync } from 'node:fs'\n" +
  'export function lerTarefas() {\n' +
  "  return JSON.parse(readFileSync(new URL('./tarefas.json', import.meta.url), 'utf8'))\n}\n"

const TESTE_4 =
  "import assert from 'node:assert/strict'\n" +
  "import { lerTarefas } from '../src/dados.js'\n" +
  'assert.equal(lerTarefas().length, 4)\n' +
  "console.log('ok: lerTarefas lê as quatro tarefas do laboratório')\n"

const TESTE_5 = (posicao) =>
  "import assert from 'node:assert/strict'\n" +
  "import { readFileSync } from 'node:fs'\n" +
  "const cfg = JSON.parse(readFileSync(new URL('../src/ordenacao.json', import.meta.url), 'utf8'))\n" +
  `assert.equal(cfg.vencidas, '${posicao}')\n` +
  "console.log('ok: a ordenação pedida pelo Jean está no src/ordenacao.json')\n"

const TESTE_6 =
  "import assert from 'node:assert/strict'\n" +
  "import { readFileSync } from 'node:fs'\n" +
  "assert.ok(readFileSync(new URL('../src/vencidas.js', import.meta.url), 'utf8').endsWith('\\n'))\n" +
  "console.log('ok: src/vencidas.js termina com a linha de fim padrão')\n"

/** Roteiro por fase: o que escrever, o que dizer e o teste. `tentativa` conta quantas vezes ESTA fase já rodou. */
function obra(n, tentativa, cwd) {
  switch (n) {
    case 1:
      return {
        arquivos: { 'src/vencidas.js': VENCIDAS_JS, 'testes/fase-1.mjs': TESTE_1 },
        teste: 'testes/fase-1.mjs',
        fala: 'Vou criar a função que separa as vencidas e o teste dela.'
      }
    case 2:
      return {
        arquivos: { 'src/rota-vencidas.js': ROTA_VENCIDAS_JS, 'testes/fase-2.mjs': TESTE_2 },
        teste: 'testes/fase-2.mjs',
        fala:
          tentativa === 1
            ? 'Vou criar a rota das vencidas, lendo as tarefas pela camada de dados.'
            : `Tentativa ${tentativa}: reescrevo a rota e rodo o teste de novo.`,
        // O que o dev conta quando o teste falha: a causa está fora do escopo da fase, e é isso que a triagem decide.
        aoFalhar:
          'A rota está escrita, mas o teste da fase falha: ela precisa ler as tarefas de `src/dados.js`, que não existe no repositório, e criá-lo está fora do escopo desta fase. Não improvisei uma camada de dados.'
      }
    case 3:
      return {
        arquivos: { 'src/tela.js': TELA_JS, 'testes/fase-3.mjs': TESTE_3 },
        teste: 'testes/fase-3.mjs',
        fala: 'Vou criar a tela da lista com as vencidas marcadas.'
      }
    case 4:
      return {
        arquivos: { 'src/dados.js': DADOS_JS, 'testes/fase-4.mjs': TESTE_4 },
        teste: 'testes/fase-4.mjs',
        fala: 'Fase da triagem: crio a camada de dados que a rota precisa.'
      }
    case 5:
      return {
        arquivos: {
          'src/ordenacao.json': `${JSON.stringify({ vencidas: POSICAO }, null, 2)}\n`,
          'testes/fase-5.mjs': TESTE_5(POSICAO)
        },
        teste: 'testes/fase-5.mjs',
        fala: `Correção da QA: a página não agrupava as vencidas. Gravo a ordenação "${POSICAO}" que o Jean escolheu.`
      }
    case 6: {
      const atual = existsSync(join(cwd, 'src/vencidas.js'))
        ? readFileSync(join(cwd, 'src/vencidas.js'), 'utf8')
        : VENCIDAS_JS
      return {
        arquivos: {
          'src/vencidas.js': atual.endsWith('\n') ? atual : `${atual}\n`,
          'testes/fase-6.mjs': TESTE_6
        },
        teste: 'testes/fase-6.mjs',
        fala: 'Correção do review final: terminar src/vencidas.js com a linha de fim padrão.'
      }
    }
    default:
      return {
        arquivos: { [`src/extra-fase-${n}.js`]: `export const fase = ${n}\n` },
        teste: null,
        fala: `Fase ${n}: não há roteiro de simulação para ela; escrevo um arquivo qualquer.`
      }
  }
}

// ---------------------------------------------------------------------------------------------------------------------

let uso = 0
const usoFalso = (modelo, saida) =>
  emitir({
    event: 'uso',
    modelo,
    idMensagem: `dev-${process.pid}-${++uso}`,
    uso: {
      input_tokens: 1800,
      output_tokens: saida,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 9000
    }
  })

async function rodarFase(msg, pedido, sistema) {
  // A prova de teste que o ponte-trabalho de verdade grava em <atividade>/provas/ e anuncia (a tela mostra "Teste da fase" por ela).
  const { gravarProvaDeTeste } = await import('./provas-e-conteineres.mjs').catch(() => ({}))
  const modelo = 'claude-sonnet-5'
  const n = Number(/fase (\d+)/.exec(sistema)?.[1] ?? /fase (\d+)/i.exec(pedido)?.[1] ?? 0)
  const estado = join(AQUI, '.dev-falso.json')
  const contagem = existsSync(estado) ? JSON.parse(readFileSync(estado, 'utf8')) : {}
  const tentativa = (contagem[n] = (contagem[n] ?? 0) + 1)
  writeFileSync(estado, JSON.stringify(contagem), 'utf8')
  const cwd = process.cwd()
  const o = obra(n, tentativa, cwd)

  emitir({ event: 'sessao', sessionId: `dev-f${n}-t${tentativa}`, modelo })
  usoFalso(modelo, 420)
  emitir({ event: 'texto', texto: o.fala })
  await dormir(RITMO)
  const tocados = []
  for (const [caminho, conteudo] of Object.entries(o.arquivos)) {
    const id = `dev-tu-${n}-${tentativa}-${tocados.length}`
    emitir({
      event: 'ferramenta-inicio',
      toolUseId: id,
      nome: 'Write',
      input: { file_path: join(cwd, caminho), content: String(conteudo).slice(0, 240) },
      modelo
    })
    mkdirSync(dirname(join(cwd, caminho)), { recursive: true })
    writeFileSync(join(cwd, caminho), conteudo, 'utf8')
    emitir({
      event: 'ferramenta-fim',
      toolUseId: id,
      saida: `File created successfully at: ${join(cwd, caminho)}`,
      erro: false,
      ms: 4
    })
    tocados.push(caminho)
    await dormir(RITMO / 2)
  }
  let passou = true
  let saida = '(sem teste)'
  if (o.teste) {
    const id = `dev-tu-${n}-${tentativa}-teste`
    const comando = `node ${o.teste}`
    emitir({
      event: 'ferramenta-inicio',
      toolUseId: id,
      nome: 'Bash',
      input: { command: comando, description: 'roda o teste da fase' },
      modelo
    })
    const inicio = Date.now()
    try {
      saida = execFileSync('node', [o.teste], {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 30_000
      }).trim()
    } catch (err) {
      passou = false
      saida =
        `${err.stdout ?? ''}${err.stderr ?? ''}`.trim().split('\n').slice(0, 12).join('\n') ||
        String(err.message)
    }
    emitir({
      event: 'ferramenta-fim',
      toolUseId: id,
      saida: saida.slice(0, 1500),
      erro: !passou,
      ms: Date.now() - inicio
    })
    if (msg.provas && gravarProvaDeTeste) {
      const caminho = gravarProvaDeTeste({
        pasta: msg.provas.pasta,
        papel: msg.provas.papel,
        rotulo: msg.provas.rotulo,
        comando,
        saida: saida || '(sem saída)',
        erro: !passou
      })
      if (caminho)
        emitir({ event: 'prova-de-teste', caminho, comando: comando.slice(0, 300), erro: !passou })
    }
    await dormir(RITMO / 2)
  }
  usoFalso(modelo, 260)
  const resultado = passou
    ? `${o.fala} Fase ${n}: arquivos ${tocados.join(', ')}. Teste ${o.teste ?? '(nenhum)'}: ${saida.split('\n').pop()}`
    : `${o.aoFalhar ?? 'O teste da fase falhou.'} Arquivos: ${tocados.join(', ')}. Saída do teste:\n${saida.split('\n').slice(0, 4).join('\n')}`
  emitir({ event: 'turno-fim', resultado, custoUsd: 0.012, sessionId: `dev-f${n}-t${tentativa}` })
}

async function rodarRevisor() {
  const modelo = 'claude-opus-5'
  const veredito = existsSync(join(AQUI, 'veredito.txt'))
    ? readFileSync(join(AQUI, 'veredito.txt'), 'utf8').trim()
    : 'sem achados'
  emitir({ event: 'sessao', sessionId: `revisor-${process.pid}`, modelo })
  usoFalso(modelo, 700)
  emitir({
    event: 'texto',
    texto: 'Leio o diff acumulado da atividade contra a SPEC e o que a QA já provou.'
  })
  await dormir(RITMO)
  const id = `rev-tu-${process.pid}`
  emitir({
    event: 'ferramenta-inicio',
    toolUseId: id,
    nome: 'Bash',
    input: { command: 'git diff main...HEAD --stat', description: 'diff da atividade' },
    modelo
  })
  await dormir(RITMO / 2)
  emitir({
    event: 'ferramenta-fim',
    toolUseId: id,
    saida: 'src/vencidas.js | 6 ++++++\nsrc/tela.js | 9 +++++++++\n(simulação)',
    erro: false,
    ms: 11
  })
  usoFalso(modelo, 500)
  emitir({
    event: 'turno-fim',
    resultado: veredito,
    custoUsd: 0.05,
    sessionId: `revisor-${process.pid}`
  })
}

let dado = ''
process.stdin.on('data', (c) => (dado += c))
process.stdin.on('end', async () => {
  try {
    const msg = JSON.parse(dado.split('\n')[0])
    const pedido = de64(msg.pedidoBase64)
    const sistema = de64(msg.systemPromptBase64)
    appendFileSync(
      join(AQUI, 'execucoes.jsonl'),
      `${JSON.stringify({ em: new Date().toISOString(), cwd: process.cwd(), somenteLeitura: !!msg.somenteLeitura, papel: msg.papel ?? null, provas: msg.provas ? { pasta: msg.provas.pasta, papel: msg.provas.papel, rotulo: msg.provas.rotulo, comandos: msg.provas.comandos } : null, pedido: pedido.slice(0, 400) })}\n`
    )
    if (msg.papel === 'observador') {
      emitir({
        event: 'turno-fim',
        resultado: '**Resposta:** simulação — o observador não roda.',
        custoUsd: 0,
        sessionId: 'observador-falso'
      })
    } else if (msg.somenteLeitura) await rodarRevisor()
    else await rodarFase(msg, pedido, sistema)
    process.exit(0)
  } catch (err) {
    emitir({ event: 'erro', mensagem: String(err?.stack || err) })
    process.exit(1)
  }
})
