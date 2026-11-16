#!/usr/bin/env node
/**
 * O DEV, o REVISOR, a DOCUMENTAÇÃO e os OBSERVADORES FALSOS da simulação do G.29 (`scripts/simular-agentes.mjs`). A simulação copia
 * este arquivo para `<raiz>/mikoshi-ponte/ponte-trabalho.mjs`, que é onde `rodarExecutor` (src/main/arquiteta.ts) o procura; ele fala o
 * mesmo protocolo do ponte-trabalho de verdade: uma linha `iniciar` no stdin e eventos JSON no stdout, terminando em
 * `turno-fim`. Nenhum modelo, nenhum dólar.
 *
 *  - Fase de código (não `somenteLeitura`, sem `papel`): escreve arquivos de verdade no repositório do laboratório (a pasta de
 *    trabalho é o `cwd`), RODA o teste da fase de verdade e conta o que deu. Cada fase tem o seu roteiro (`OBRAS`, pelo NÚMERO da
 *    fase — a ordem é a do roteiro de scripts/lib/simulacao-agentes.mjs: 1 função, 2 rota, 3 tela, 4 camada de dados da triagem,
 *    5 caso de teste da correção do techlead, 6 ordenação da correção da QA, 7 fim de linha da correção do review):
 *      · a fase 2 deixa um teste que FALHA enquanto a camada de dados (fase 4, da triagem) não existe — é o que dá motivo real ao
 *        pedido de triagem (arquivo novo, fora do que a atividade tocou: o techlead não pode abrir a fase sozinho);
 *      · a fase 1, na PRIMEIRA tentativa, "escorrega": deixa o marcador `falha-tipos.marker`, que faz `node verificar.mjs tipos`
 *        (o `comandosDeVerificacao` do ambientes.json do laboratório) sair 1 — falha NOVA da verificação do projeto, que o
 *        `julgar_fase passou:true` recusa. Numa tentativa seguinte o dev lê no pedido (o complemento `instrucao` do techlead)
 *        qual `falha-<nome>.marker` remover e o remove.
 *  - Revisor (`somenteLeitura`, sem `papel`): devolve o veredito que o roteiro gravou em `veredito.txt`, ao lado deste arquivo.
 *  - Documentação (`papel: 'documentacao'`, a ferramenta `documentar` da Arquiteta): acrescenta uma seção a cada documento que o
 *    pedido lista na linha "**Arquivos…" (só `.md`/`.txt`…), como o subagente de documentação faria.
 *  - Observadores (`papel: 'observador'` e `'observador-po'`): respondem com uma linha, sem ler nada (a PO não lê código).
 *
 * Os eventos imitam os do ponte-trabalho real (`sessao`, `uso`, `texto`, `ferramenta-inicio`, `ferramenta-fim`,
 * `turno-fim`), para a Frequência da plataforma web ter o que mostrar. O ritmo (`SIM_RITMO`, ms) espaça os eventos.
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const AQUI = dirname(fileURLToPath(import.meta.url))
const RITMO = Number(process.env.SIM_RITMO ?? 0)
const POSICAO = process.env.SIM_POSICAO === 'fim' ? 'fim' : 'topo'
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms))
const emitir = (e) => process.stdout.write(`${JSON.stringify(e)}\n`)
/**
 * Sai só depois de o último evento sair do pipe e de o pai ter tempo de lê-lo (15/11, simulação intermitente): o pai
 * (src/main/arquiteta.ts, `proc.on('exit')`) rejeita com "encerrou sem resultado (código 0)" se o 'exit' chegar antes da última
 * linha do stdout, e o `process.exit(0)` logo após o `turno-fim` perdia essa corrida de vez em quando (a `documentar`, 2 em 20
 * rodadas, quase sempre em duas rodadas simultâneas: um engasgo da máquina atrasa o pai, e o 'exit' passa na frente do stdout). 150 e 400 ms
 * não bastaram; o pai não espera o filho sair (resolve no turno-fim), então 2 s de folga não custam tempo à rodada. O defeito do lado do
 * pai (devia esperar o 'close') está no relatório, não corrigido aqui.
 */
async function sairDepoisDeEscoar(codigo) {
  await new Promise((ok) => process.stdout.write('', ok))
  await dormir(2000)
  process.exit(codigo)
}
const de64 = (b) => (b ? Buffer.from(b, 'base64').toString('utf8') : '')

// ---------------------------------------------------------------------------------------------------------------------
// As obras de cada fase: arquivos que o dev escreve e o que ele conta no fim. Todo arquivo novo de src/ abre com um comentário de
// uma linha e todo teste termina com "ok: …" — são as convenções do CLAUDE.md do laboratório, que o plano cita em `padroes`.
// ---------------------------------------------------------------------------------------------------------------------

// Sem a linha de fim de propósito: é o achado [corrige] do review final, e a fase 7 o conserta.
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
  '// A rota das vencidas: lê as tarefas pela camada de dados e devolve só as vencidas, da mais antiga à mais nova.\n' +
  "import { lerTarefas } from './dados.js'\n" +
  "import { separarVencidas } from './vencidas.js'\n" +
  'export function rotaVencidas(hoje) {\n  return separarVencidas(lerTarefas(), hoje).vencidas\n}\n'

// Importa a rota por import dinâmico: sem `src/dados.js` o teste cai com ERR_MODULE_NOT_FOUND (falha de verdade).
const TESTE_2 =
  "import assert from 'node:assert/strict'\n" +
  "const { rotaVencidas } = await import('../src/rota-vencidas.js')\n" +
  "assert.deepEqual(rotaVencidas('2026-10-27').map((t) => t.id), [3, 1])\n" +
  "console.log('ok: rotaVencidas devolve só as vencidas, da mais antiga')\n"

// Sem citar fase, QA ou critério no texto do código: o julgar_fase recusa código que fala da plataforma (decisão de 02/11, conferido em 15/11).
const TELA_JS =
  '// A tela da lista: marca as tarefas vencidas e, com a ordem pedida, agrupa as vencidas no topo ou no fim.\n' +
  "import { separarVencidas } from './vencidas.js'\n" +
  '// Hoje a ordem é a do cadastro; a posição das vencidas vem de src/ordenacao.json (escolha de quem usa a lista).\n' +
  "export function renderTela(tarefas, hoje, ordem = 'cadastro') {\n" +
  '  const { vencidas } = separarVencidas(tarefas, hoje)\n' +
  "  const marca = (t) => `<li class=\"${vencidas.includes(t) ? 'vencida' : 'em-dia'}\">${t.titulo} — vence ${t.vence}</li>`\n" +
  '  const emDia = tarefas.filter((t) => !vencidas.includes(t))\n' +
  "  const lista = ordem === 'vencidas-no-topo' ? [...vencidas, ...emDia] : ordem === 'vencidas-no-fim' ? [...emDia, ...vencidas] : tarefas\n" +
  '  return `<main data-ordem="${ordem}"><ul>${lista.map(marca).join(\'\')}</ul></main>`\n' +
  '}\n'

// Só a tarefa vencida: é o furo que o techlead vê ao julgar a fase 3 e conserta na fase 5 (correção dele, sem triagem).
const TESTE_3 =
  "import assert from 'node:assert/strict'\n" +
  "import { renderTela } from '../src/tela.js'\n" +
  "const html = renderTela([{ titulo: 'A', vence: '2026-10-01' }, { titulo: 'B', vence: '2026-12-01' }], '2026-10-27')\n" +
  "assert.ok(html.includes('class=\"vencida\"') && html.includes('B'))\n" +
  "console.log('ok: a tela marca as vencidas')\n"

const TESTE_3_COM_EM_DIA =
  "import assert from 'node:assert/strict'\n" +
  "import { renderTela } from '../src/tela.js'\n" +
  "const html = renderTela([{ titulo: 'A', vence: '2026-10-01' }, { titulo: 'B', vence: '2026-12-01' }], '2026-10-27')\n" +
  "assert.ok(html.includes('class=\"vencida\"') && html.includes('B'))\n" +
  "// A tarefa em dia sai com a classe em-dia e sem a marca de vencida (uma tela que marcasse tudo como vencida passaria no caso acima).\n" +
  "assert.ok(html.includes('class=\"em-dia\">B') && !html.includes('class=\"vencida\">B'))\n" +
  "console.log('ok: a tela marca as vencidas e deixa as em dia sem marca')\n"

const DADOS_JS =
  '// A camada de dados: lê as tarefas do laboratório de src/tarefas.json.\n' +
  "import { readFileSync } from 'node:fs'\n" +
  'export function lerTarefas() {\n' +
  "  return JSON.parse(readFileSync(new URL('./tarefas.json', import.meta.url), 'utf8'))\n}\n"

const TESTE_4 =
  "import assert from 'node:assert/strict'\n" +
  "import { lerTarefas } from '../src/dados.js'\n" +
  'assert.equal(lerTarefas().length, 4)\n' +
  "console.log('ok: lerTarefas lê as quatro tarefas do laboratório')\n"

const TESTE_ORDENACAO = (posicao) =>
  "import assert from 'node:assert/strict'\n" +
  "import { readFileSync } from 'node:fs'\n" +
  "const cfg = JSON.parse(readFileSync(new URL('../src/ordenacao.json', import.meta.url), 'utf8'))\n" +
  `assert.equal(cfg.vencidas, '${posicao}')\n` +
  "console.log('ok: a ordenação pedida pelo Jean está no src/ordenacao.json')\n"

const TESTE_FIM_DE_LINHA =
  "import assert from 'node:assert/strict'\n" +
  "import { readFileSync } from 'node:fs'\n" +
  "assert.ok(readFileSync(new URL('../src/vencidas.js', import.meta.url), 'utf8').endsWith('\\n'))\n" +
  "console.log('ok: src/vencidas.js termina com a linha de fim padrão')\n"

/**
 * Roteiro por fase: o que escrever, o que dizer e o teste. `tentativa` conta quantas vezes ESTA fase já rodou; `pedido` é o que o
 * techlead mandou (a instrução, com o complemento da reexecução, se houve).
 */
function obra(n, tentativa, cwd, pedido) {
  // 15/11 (3c): no roteiro do ambiente da atividade o review vem ANTES da QA, então a correção do review nasce como fase 6 e a da QA
  // como fase 7; o conteúdo de cada uma não muda, só o número (e o nome do arquivo de teste, que segue o número).
  const k = process.env.SIM_AMBIENTE === '1' && (n === 6 || n === 7) ? 13 - n : n
  switch (k) {
    case 1: {
      // Tentativa 1: o dev diz "pronto" com o typecheck do projeto quebrado por causa dele (o marcador). Nas seguintes, o complemento
      // do techlead nomeia o marcador, e o dev o remove.
      const marcadores = tentativa === 1 ? ['falha-tipos.marker'] : [...pedido.matchAll(/falha-(\w+)\.marker/g)].map((m) => m[0])
      return {
        arquivos: {
          'src/vencidas.js': VENCIDAS_JS,
          'testes/fase-1.mjs': TESTE_1,
          ...(tentativa === 1 ? { 'falha-tipos.marker': 'x\n' } : {})
        },
        remover: tentativa === 1 ? [] : [...new Set(marcadores)],
        teste: 'testes/fase-1.mjs',
        fala:
          tentativa === 1
            ? 'Vou criar a função que separa as vencidas e o teste dela.'
            : `Tentativa ${tentativa}: tiro o marcador que o techlead apontou e rodo o teste de novo.`
      }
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
        arquivos: { 'testes/fase-3.mjs': TESTE_3_COM_EM_DIA },
        teste: 'testes/fase-3.mjs',
        fala: 'Correção do techlead: acrescento ao teste da tela o caso da tarefa em dia.'
      }
    case 6:
      return {
        arquivos: {
          'src/ordenacao.json': `${JSON.stringify({ vencidas: POSICAO }, null, 2)}\n`,
          [`testes/fase-${n}.mjs`]: TESTE_ORDENACAO(POSICAO)
        },
        teste: `testes/fase-${n}.mjs`,
        fala: `Correção da QA: a página não agrupava as vencidas. Gravo a ordenação "${POSICAO}" que o Jean escolheu.`
      }
    case 7: {
      const atual = existsSync(join(cwd, 'src/vencidas.js'))
        ? readFileSync(join(cwd, 'src/vencidas.js'), 'utf8')
        : VENCIDAS_JS
      return {
        arquivos: {
          'src/vencidas.js': atual.endsWith('\n') ? atual : `${atual}\n`,
          [`testes/fase-${n}.mjs`]: TESTE_FIM_DE_LINHA
        },
        teste: `testes/fase-${n}.mjs`,
        fala: 'Correção do review final: terminar src/vencidas.js com a linha de fim padrão.'
      }
    }
    default:
      return {
        arquivos: { [`src/extra-fase-${n}.js`]: `// Arquivo sem roteiro na simulação (fase ${n}).\nexport const fase = ${n}\n` },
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
  // 15/11 (1.2): o harness devolve a falha NOVA da verificação à MESMA sessão do dev (resume) antes do pacote chegar ao techlead. O dev falso
  // não a conserta de propósito: o roteiro da simulação quer a falha chegando ao techlead (a recusa do passou:true e a reexecução com
  // complemento). A volta não conta como tentativa do roteiro (a contagem só anda nas fases de verdade).
  if (/rodada pelo harness/.test(pedido)) {
    emitir({ event: 'sessao', sessionId: `dev-f${n}-t${contagem[n] ?? 1}`, modelo })
    usoFalso(modelo, 120)
    emitir({ event: 'texto', texto: 'Recebi a falha da verificação; não consigo corrigi-la nesta volta.' })
    emitir({ event: 'turno-fim', resultado: 'Volta da verificação: a falha segue; relato sem mudar arquivo.', custoUsd: 0.004, sessionId: `dev-f${n}-t${contagem[n] ?? 1}` })
    return
  }
  const tentativa = (contagem[n] = (contagem[n] ?? 0) + 1)
  writeFileSync(estado, JSON.stringify(contagem), 'utf8')
  const cwd = process.cwd()
  const o = obra(n, tentativa, cwd, pedido)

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
  for (const caminho of o.remover ?? []) {
    const id = `dev-tu-${n}-${tentativa}-rm-${caminho}`
    emitir({
      event: 'ferramenta-inicio',
      toolUseId: id,
      nome: 'Bash',
      input: { command: `rm ${caminho}`, description: 'tira o marcador que quebra a verificação' },
      modelo
    })
    rmSync(join(cwd, caminho), { force: true })
    emitir({ event: 'ferramenta-fim', toolUseId: id, saida: '', erro: false, ms: 3 })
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

/** A seção que o subagente de documentação acrescenta ao README (o que a atividade entrega, em palavras de quem usa). */
const SECAO_DO_README = () =>
  '\n## Tarefas vencidas\n\n' +
  `A listagem do laboratório marca cada tarefa vencida com "[VENCIDA]" e agrupa as vencidas ${POSICAO === 'fim' ? 'no fim' : 'no topo'} da lista. ` +
  'A consulta `GET /api/tarefas?vencidas=1` devolve só as vencidas, da mais antiga à mais nova. "Vencida" é a tarefa cuja data de vencimento (AAAA-MM-DD) é anterior a hoje.\n'

async function rodarDocumentacao(pedido) {
  const modelo = 'claude-haiku-4-5'
  emitir({ event: 'sessao', sessionId: `doc-${process.pid}`, modelo })
  usoFalso(modelo, 300)
  emitir({ event: 'texto', texto: 'Leio o pedido da Arquiteta e escrevo só os documentos que ela listou.' })
  await dormir(RITMO)
  // O pedido lista os documentos numa linha "**Arquivos…"; o falso acrescenta uma seção a cada um.
  const linha = pedido.split('\n').find((l) => l.startsWith('**Arquivos')) ?? ''
  const arquivos = [...linha.matchAll(/([\w./-]+\.(?:md|markdown|txt|rst))/g)].map((m) => m[1])
  const cwd = process.cwd()
  for (const [i, a] of arquivos.entries()) {
    const id = `doc-tu-${process.pid}-${i}`
    emitir({
      event: 'ferramenta-inicio',
      toolUseId: id,
      nome: 'Edit',
      input: { file_path: join(cwd, a), new_string: SECAO_DO_README().slice(0, 200) },
      modelo
    })
    mkdirSync(dirname(join(cwd, a)), { recursive: true })
    appendFileSync(join(cwd, a), SECAO_DO_README())
    emitir({ event: 'ferramenta-fim', toolUseId: id, saida: `The file ${join(cwd, a)} has been updated.`, erro: false, ms: 5 })
    await dormir(RITMO / 2)
  }
  usoFalso(modelo, 200)
  emitir({
    event: 'turno-fim',
    resultado: `Documentei ${arquivos.join(', ') || '(nenhum arquivo)'}: acrescentei a seção "Tarefas vencidas".`,
    custoUsd: 0.01,
    sessionId: `doc-${process.pid}`
  })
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
    if (msg.papel === 'observador-po') {
      // A PO olha o produto, não o código: o observador dela só responde sobre o que o README diz.
      emitir({
        event: 'turno-fim',
        resultado:
          '**Resposta:** simulação — o README diz só que o laboratório é uma "CLI de tarefas em Node puro" (README.md:3); não fala de tarefas vencidas nem de rota.',
        custoUsd: 0,
        sessionId: 'observador-po-falso'
      })
    } else if (msg.papel === 'observador' && pedido.startsWith('# Decisão de documentação da base da verdade')) {
      // 15/11: a sessão de DECISÃO do agente de documentação da base da verdade (src/main/agentes/documentacaoDaVerdade.ts). Padrão: "nada".
      // O cenário pede um item pela variável SIM_DOC_VERDADE_ITEM (o caminho do documento, ex.: docs/produto/vencidas.md), e o dublê da
      // escrita (`rodarDocumentacao`) o escreve. SIM_DOC_VERDADE_RESPOSTA troca a resposta inteira (para provar json inválido).
      const item = process.env.SIM_DOC_VERDADE_ITEM
      const bloco = item
        ? { itens: [{ arquivo: item, instrucao: 'Documente as tarefas vencidas (src/vencidas.js:6): a listagem as marca e agrupa.', motivo: 'o comportamento novo precisa estar escrito na base da verdade' }], nada: '' }
        : { itens: [], nada: 'a simulação não muda contrato' }
      emitir({
        event: 'turno-fim',
        resultado: process.env.SIM_DOC_VERDADE_RESPOSTA ?? `Li o pedido e conferi o diff.\n\n\`\`\`json\n${JSON.stringify(bloco)}\n\`\`\``,
        custoUsd: 0.02,
        sessionId: 'decisao-doc-falsa'
      })
    } else if (msg.papel === 'observador') {
      emitir({
        event: 'turno-fim',
        resultado: '**Resposta:** simulação — o observador não roda.',
        custoUsd: 0,
        sessionId: 'observador-falso'
      })
    } else if (msg.papel === 'documentacao') await rodarDocumentacao(pedido)
    else if (msg.somenteLeitura) await rodarRevisor()
    else await rodarFase(msg, pedido, sistema)
    await sairDepoisDeEscoar(0)
  } catch (err) {
    emitir({ event: 'erro', mensagem: String(err?.stack || err) })
    process.exit(1)
  }
})
