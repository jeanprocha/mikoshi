#!/usr/bin/env node
/**
 * A ARQUITETA (etapa 8.4b, docs/G8-MIKOSHI-SERVIDOR.md §0.6.3): a parte da
 * Mikoshi que veste arquiteta e conduz o ciclo da metodologia — rodando 100%
 * na VPS, sob tmux, escrevendo no mesmo JSONL que a Mikoshi já segue.
 *
 * É irmã do `ponte-trabalho.mjs`, e de propósito quase igual a ele: **a
 * arquiteta é só mais uma sessão destacada**. Toda a máquina da 8.4 é reusada
 * sem mudança — tmux, o fluxo de eventos em arquivo, o `tail -F` reconectável,
 * o arquivo sentinela do `interromper`. O que é novo são duas coisas:
 *
 *  1. **O conjunto de ferramentas.** Em vez das ferramentas de um executor
 *     (Bash, Read, Edit), ela recebe o ciclo de atividade
 *     (`arquiteta.bundle.mjs`, gerado de src/main/arquiteta.ts). É ela quem
 *     chama `executar_fase`, e a fase vira um processo FILHO deste — que é o
 *     buraco que a 8.4 deixou: a fase sobrevivia ao app fechar, mas a coleta de
 *     evidência, o julgamento e a chamada da fase seguinte não.
 *  2. **O canal de pergunta.** Quando ela precisa do Jean, emite um evento no
 *     JSONL e espera um ARQUIVO de resposta — mesmo padrão do sentinela do
 *     `interromper`. Se a Mikoshi estiver fechada, a pergunta fica no arquivo e
 *     aparece quando ela voltar (o `aguardando-jean` que a §5.5 disse que
 *     faltava). Esperando por arquivo, a arquiteta não consome turno nenhum.
 *
 * Argumentos posicionais e o resto por STDIN, como sempre: o pedido do Jean
 * passa fácil de dezenas de KB, e citação em camada é onde este projeto erra
 * (§6.2).
 *
 * Desde a 8.6 os CONTRATOS não vêm mais no hand-off: eles são lidos AQUI, de
 * `/home/jean/metodologia.md` (+ `claude-especialista.md`), que é onde os dois
 * documentos vivos passaram a morar (§0.6). O lado Windows manda o pedido e os
 * dados do projeto; o que dirige o comportamento mora na mesma máquina que
 * executa.
 */
import { createInterface } from 'readline'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { query } from '@anthropic-ai/claude-agent-sdk'

/** De quanto em quanto tempo olhamos os arquivos sentinela (interrupção e resposta do Jean). */
const SENTINELA_INTERVALO_MS = 700

const [, , modeloArg, sessaoArg, chaveArg] = process.argv

const BASE = join(process.env.HOME || '', 'mikoshi-ponte')
const SESSOES = join(BASE, 'sessoes')
const ARQUIVO_INTERROMPER = join(SESSOES, `${chaveArg}.interromper`)
const ARQUIVO_PERGUNTA = join(SESSOES, `${chaveArg}.pergunta.json`)
const ARQUIVO_RESPOSTA = join(SESSOES, `${chaveArg}.resposta.json`)

function enviar(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`)
}

let queryAtual = null
let iniciado = false
let foiInterrompido = false
let sessaoAtual = sessaoArg || null
/**
 * A resposta que o Jean deu para uma pergunta feita numa VIDA ANTERIOR desta
 * sessão (etapa 8.7a).
 *
 * Existe por um buraco concreto: a arquiteta espera a resposta polindo um
 * arquivo DENTRO do processo dela. Se o processo morre (VPS reiniciada, tmux
 * derrubado), a pergunta continua no disco, o Jean responde, e a resposta cai
 * num arquivo que ninguém mais lê — a atividade fica parada *parecendo
 * respondida*, que é pior do que parecer parada.
 *
 * Pré-semear o `.resposta.json` não resolveria: `perguntar()` apaga a resposta
 * velha ANTES de perguntar, justamente para que resposta atrasada não envenene
 * pergunta nova. Então a resposta vem pelo pedido, explícita, e é consumida
 * pela primeira pergunta DO MESMO TIPO — o tipo é a única checagem porque é a
 * que evita o acidente que importa: o ok de um plano ser lido como resposta a
 * outra dúvida qualquer.
 */
let respostaPrevia = null

/**
 * O canal de pergunta (§C da 8.4b).
 *
 * Duas saídas para o mesmo pedido, e as duas importam:
 *  - o **evento** no JSONL, que a Mikoshi vê na hora se estiver acompanhando;
 *  - o **arquivo**, que é o que sobra quando ela não está. Sem ele, uma
 *    pergunta feita com o app fechado só existiria numa linha do meio de um
 *    arquivo de log, e o Jean nunca saberia que alguém o espera.
 *
 * A resposta volta por arquivo, no mesmo padrão do sentinela do `interromper`
 * — e quem apaga é este lado, o que serve de confirmação de que chegou.
 */
function perguntar({ tipo, texto }) {
  const id = `${Date.now()}`
  if (respostaPrevia && respostaPrevia.tipo === tipo) {
    const previa = respostaPrevia
    respostaPrevia = null // uma vez só: a segunda pergunta é pergunta de verdade
    const resposta = { texto: String(previa.texto ?? ''), aprovado: previa.aprovado === true }
    enviar({ event: 'resposta', id, tipo, ...resposta, previa: true })
    return Promise.resolve(resposta)
  }
  const pergunta = { id, tipo, texto, em: new Date().toISOString() }
  try {
    // A resposta de uma pergunta anterior que ficou para trás envenenaria
    // esta: some antes de perguntar.
    rmSync(ARQUIVO_RESPOSTA, { force: true })
    writeFileSync(ARQUIVO_PERGUNTA, JSON.stringify(pergunta, null, 2), 'utf8')
  } catch (err) {
    // Sem arquivo a pergunta ainda vai pelo evento — degradar é melhor que parar.
    enviar({ event: 'erro', mensagem: `não consegui gravar a pergunta: ${String(err)}` })
  }
  enviar({ event: 'pergunta', ...pergunta })

  return new Promise((resolve) => {
    const timer = setInterval(() => {
      if (!existsSync(ARQUIVO_RESPOSTA)) return
      let r
      try {
        r = JSON.parse(readFileSync(ARQUIVO_RESPOSTA, 'utf8'))
      } catch {
        return // escrita no meio: tenta de novo no próximo tique
      }
      // Resposta de OUTRA pergunta (o Jean respondeu tarde a algo já resolvido)
      // não pode ser lida como resposta desta.
      if (r.id && r.id !== id) return
      clearInterval(timer)
      rmSync(ARQUIVO_RESPOSTA, { force: true })
      rmSync(ARQUIVO_PERGUNTA, { force: true })
      const resposta = { texto: String(r.texto ?? ''), aprovado: r.aprovado === true }
      enviar({ event: 'resposta', id, tipo, ...resposta })
      resolve(resposta)
    }, SENTINELA_INTERVALO_MS)
  })
}

/** Igual ao do ponte-trabalho.mjs: interromper sem stdio é um arquivo que este processo observa. */
function observarSentinela(caminho) {
  const timer = setInterval(() => {
    if (!existsSync(caminho)) return
    try {
      rmSync(caminho, { force: true })
    } catch {
      // pior caso: interromper duas vezes — inofensivo
    }
    foiInterrompido = true
    enviar({ event: 'interrompido' })
    queryAtual?.interrupt().catch(() => {})
  }, SENTINELA_INTERVALO_MS)
  timer.unref()
}

/**
 * `import()` dinâmico, pelo mesmo motivo do envelope no ponte-trabalho.mjs: um
 * import estático que falta derruba o módulo antes de qualquer linha rodar, e
 * aqui ninguém está lendo o stderr — o arquivo de eventos ficaria vazio e a
 * Mikoshi só veria "a sessão terminou sem dizer nada".
 */
/**
 * Os dois contratos, lidos do lugar vivo NA VPS (etapa 8.6).
 *
 * `import()` dinâmico pelo mesmo motivo do bundle das ferramentas: um import
 * estático que falta derruba o módulo antes de qualquer linha rodar, e o
 * arquivo de eventos ficaria vazio. Aqui, além disso, dá para degradar — sem
 * contrato a arquiteta ainda tem as ferramentas do ciclo, mas fica sem método,
 * então isso vira um `erro` visível e não um comportamento estranho e mudo.
 */
async function carregarContratosDaVps(home) {
  try {
    const mod = await import('./metodologia.bundle.mjs')
    const { arquiteta, executor } = mod.carregarContratos(home, BASE)
    if (!arquiteta || !executor) {
      throw new Error(
        `${home}/metodologia.md não tem as duas seções ("## Contrato da arquiteta" e "## Contrato do executor")`
      )
    }
    return { arquiteta, executor }
  } catch (err) {
    enviar({
      event: 'erro',
      mensagem:
        `não consegui carregar a metodologia em ${home}/metodologia.md: ` +
        `${String(err?.message || err)}. A semente fica em ${BASE}/metodologia.md — ` +
        `rode \`npm run build:ponte\` no repositório da Mikoshi para reenviar a ponte.`
    })
    return null
  }
}

async function carregarFerramentas() {
  try {
    const mod = await import('./arquiteta.bundle.mjs')
    if (typeof mod.criarFerramentasArquiteta !== 'function') {
      throw new Error('bundle sem `criarFerramentasArquiteta`')
    }
    return mod.criarFerramentasArquiteta
  } catch (err) {
    enviar({
      event: 'erro',
      mensagem:
        `as ferramentas da arquiteta não chegaram na VPS ` +
        `(~/mikoshi-ponte/arquiteta.bundle.mjs): ${String(err?.message || err)}. ` +
        `Gere com \`npm run build:ponte\` no repositório da Mikoshi e tente de novo.`
    })
    return null
  }
}

createInterface({ input: process.stdin }).on('line', (linha) => {
  let msg
  try {
    msg = JSON.parse(linha)
  } catch {
    return
  }
  if (msg.cmd === 'iniciar' && !iniciado) {
    iniciado = true
    const de64 = (b) => (b ? Buffer.from(b, 'base64').toString('utf8') : '')
    if (msg.respostaPrevia && typeof msg.respostaPrevia.texto === 'string') {
      respostaPrevia = {
        tipo: msg.respostaPrevia.tipo === 'gate-plano' ? 'gate-plano' : 'pergunta',
        texto: msg.respostaPrevia.texto,
        aprovado: msg.respostaPrevia.aprovado === true
      }
    }
    main({
      pedido: de64(msg.pedidoBase64),
      projeto: msg.projeto,
      home: msg.home
    }).catch((err) => {
      if (foiInterrompido) {
        enviar({
          event: 'turno-fim',
          sessionId: sessaoAtual,
          custoUsd: 0,
          resultado: 'Arquiteta interrompida — o turno foi cortado no meio.',
          subtype: 'interrompido'
        })
        process.exit(0)
      }
      enviar({ event: 'erro', mensagem: String(err?.stack || err) })
      process.exit(1)
    })
  }
})

async function main({ pedido, projeto, home }) {
  const criar = await carregarFerramentas()
  if (!criar) process.exit(1)
  const contratos = await carregarContratosDaVps(home)
  if (!contratos) process.exit(1)
  const systemPrompt = contratos.arquiteta
  observarSentinela(ARQUIVO_INTERROMPER)

  const servidor = criar({
    home,
    base: BASE,
    projeto,
    contratoExecutor: contratos.executor,
    emitir: enviar,
    perguntar
  })

  // Só o ciclo de atividade (§A da 8.4b): a arquiteta NÃO edita arquivo nem
  // roda comando por conta própria — quem toca o projeto é o executor, por
  // `executar_fase`, e a evidência vem por `observar_projeto`, que passa pelo
  // classificador. Restringir aqui é o que impede a arquiteta de virar mais um
  // executor com outro nome.
  const permitidas = [
    'iniciar_atividade',
    'registrar_atividade',
    'definir_fases',
    // As três da 8.5. Precisam estar NOMEADAS aqui: a lista abaixo é
    // fechada, e ferramenta nova nasce negada — foi assim que o
    // `entregar_a_arquiteta` derrubou o caminho principal no 1º aceite da
    // 8.4b (docs/G8-MIKOSHI-SERVIDOR.md §6.3).
    'acrescentar_fase',
    'registrar_sub_atividade',
    'assumir_atividade',
    'aprovar_plano',
    'perguntar_ao_jean',
    'executar_fase',
    'observar_projeto',
    'marcar_fase',
    'concluir_atividade',
    'cancelar_atividade'
  ].map((n) => `mcp__arquiteta__${n}`)

  // `allowedTools` é a primeira porta; esta é a segunda, e existe porque a
  // §5.4.1 item 4 mostrou que o SDK libera comandos triviais sem consultar o
  // `canUseTool` — a recíproca vale: não se confia numa porta só. Aqui a regra
  // é mais simples que a do envelope, porque a resposta certa é sempre a
  // mesma: fora do ciclo de atividade, a arquiteta não age.
  const canUseTool = async (toolName, input) => {
    if (permitidas.includes(toolName)) return { behavior: 'allow', updatedInput: input }
    const motivo =
      'a arquiteta não age no projeto por conta própria — quem toca o código é o executor, por executar_fase, e evidência se colhe com observar_projeto'
    enviar({ event: 'permissao-decidida', toolName, acao: 'estacionar', motivo })
    return { behavior: 'deny', message: `Fora do papel da arquiteta: ${motivo}.` }
  }

  queryAtual = query({
    prompt: pedido,
    options: {
      ...(modeloArg ? { model: modeloArg } : {}),
      ...(systemPrompt ? { systemPrompt } : {}),
      mcpServers: { arquiteta: servidor },
      allowedTools: permitidas,
      permissionMode: 'default',
      canUseTool,
      ...(sessaoArg ? { resume: sessaoArg } : {})
    }
  })

  let sessionId = sessaoArg || null
  let custoUsd = 0
  let resultadoTexto = ''
  let subtype = 'success'

  for await (const msg of queryAtual) {
    if (msg.type === 'system' && msg.subtype === 'init') {
      sessionId = msg.session_id
      sessaoAtual = sessionId
      enviar({ event: 'sessao', sessionId, modelo: msg.model })
    } else if (msg.type === 'assistant') {
      for (const bloco of msg.message?.content ?? []) {
        if (bloco.type === 'text' && bloco.text) enviar({ event: 'texto', texto: bloco.text })
        else if (bloco.type === 'tool_use')
          enviar({
            event: 'ferramenta-inicio',
            toolUseId: bloco.id,
            nome: bloco.name,
            input: bloco.input
          })
      }
    } else if (msg.type === 'result') {
      subtype = msg.subtype
      resultadoTexto =
        msg.subtype === 'success' ? msg.result : `(terminou com problema: ${msg.subtype})`
      custoUsd = msg.total_cost_usd ?? 0
      sessionId = msg.session_id ?? sessionId
    }
  }

  enviar({ event: 'turno-fim', sessionId, custoUsd, resultado: resultadoTexto, subtype })
  process.exit(0)
}
