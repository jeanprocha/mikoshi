#!/usr/bin/env node
/**
 * A ponte (docs/G7-MODO-TRABALHO.md §2): roda NA máquina onde o projeto mora
 * (hoje só via SSH, ver TrabalhoService), nunca no Windows da Mikoshi. Um
 * pedido por processo — a Mikoshi spawna isto (local ou por `ssh host node
 * ...`) e manda o pedido pela primeira linha do stdin, e conversa por stdio
 * JSONL enquanto ele roda. "Continua de onde parou" funciona por `resume`,
 * não por manter o processo vivo entre mensagens — mais simples e mais
 * robusto a uma queda de SSH do que segurar uma sessão aberta parada.
 *
 * Pedido e system prompt vêm pelo STDIN, não por argv — achado testando a
 * etapa 7.6 (G7.6-ATIVIDADES.md): um system prompt com o contrato do
 * executor + o session.md + o index.md do projeto passa fácil de dezenas de
 * KB, e isso estourava o limite de tamanho de linha de comando do Windows
 * ao montar o `ssh host "... 'base64-gigante' ..."` — o comando chegava
 * TRUNCADO do outro lado (erro real: "zsh:1: unmatched '"). Só `modelo` e
 * `resume` (curtos, formato fixo) continuam por argv.
 *
 * Este arquivo NÃO decide permissão sozinha: cada pedido de ferramenta vira
 * um evento `permissao-pedido` que espera a resposta vir pelo stdin — quem
 * decide (risco.ts, cartão no console) é sempre o lado da Mikoshi.
 *
 * `cwd` não é passado por argumento: quem chama já dá `cd` na pasta do
 * projeto antes de rodar isto (o comando SSH inteiro é `cd '<pasta>' &&
 * node ponte-trabalho.mjs ...`) — o SDK usa `process.cwd()` sozinho.
 */
import { createInterface } from 'readline'
import { query } from '@anthropic-ai/claude-agent-sdk'

const PERMISSAO_TIMEOUT_MS = 10 * 60_000

const [, , modeloArg, sessaoArg] = process.argv

function enviar(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`)
}

/** Truncado a ~4KB por evento — o espelho (docs/G7.8-PALCO.md §7.8.5) mostra a saída real, não o comando inteiro. */
const LIMITE_SAIDA = 4000

/** tool_result.content vem string OU array de blocos (Messages API) — normaliza para texto. */
function textoDoResultado(conteudo) {
  if (typeof conteudo === 'string') return conteudo
  if (Array.isArray(conteudo)) {
    return conteudo
      .map((b) => (typeof b?.text === 'string' ? b.text : ''))
      .filter(Boolean)
      .join('\n')
  }
  return ''
}

const pendentes = new Map()
let proximoId = 1
let queryAtual = null
let iniciado = false

createInterface({ input: process.stdin }).on('line', (linha) => {
  let msg
  try {
    msg = JSON.parse(linha)
  } catch {
    return // linha de ruído: ignora
  }
  if (msg.cmd === 'iniciar' && !iniciado) {
    iniciado = true
    const pedido = Buffer.from(msg.pedidoBase64, 'base64').toString('utf8')
    const systemPrompt = msg.systemPromptBase64
      ? Buffer.from(msg.systemPromptBase64, 'base64').toString('utf8')
      : undefined
    main(pedido, systemPrompt).catch((err) => {
      enviar({ event: 'erro', mensagem: String(err?.stack || err) })
      process.exit(1)
    })
  } else if (msg.cmd === 'permissao-resposta') {
    const resolver = pendentes.get(msg.id)
    if (resolver) {
      pendentes.delete(msg.id)
      resolver({ aprovado: msg.aprovado === true, motivo: msg.motivo })
    }
  } else if (msg.cmd === 'interromper') {
    queryAtual?.interrupt().catch(() => {})
  }
})

/** Serializa o pedido para o outro lado do túnel — não decide nada aqui. */
const canUseTool = async (toolName, input, ctx) => {
  const id = String(proximoId++)
  enviar({
    event: 'permissao-pedido',
    id,
    toolName,
    input,
    title: ctx.title,
    description: ctx.description
  })
  const resposta = await new Promise((resolve) => {
    pendentes.set(id, resolve)
    setTimeout(() => {
      if (pendentes.has(id)) {
        pendentes.delete(id)
        resolve({ aprovado: false, motivo: 'a Mikoshi não respondeu a tempo' })
      }
    }, PERMISSAO_TIMEOUT_MS)
  })
  // A negação agora vem com MOTIVO (docs/G8-MIKOSHI-SERVIDOR.md §5): fora do
  // envelope, quem responde é o envelope.ts do lado da Mikoshi, na hora — e a
  // sessão precisa saber POR QUE para relatar em vez de tentar de novo.
  return resposta.aprovado
    ? { behavior: 'allow', updatedInput: input }
    : {
        behavior: 'deny',
        message: resposta.motivo
          ? `Fora do envelope desta sessão: ${resposta.motivo}. Não tente contornar — encerre relatando o que ficou pendente e por quê.`
          : 'O Jean negou esta ação.'
      }
}

async function main(pedido, systemPrompt) {
  queryAtual = query({
    prompt: pedido,
    options: {
      ...(modeloArg ? { model: modeloArg } : {}),
      ...(systemPrompt ? { systemPrompt } : {}),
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
    } else if (msg.type === 'user') {
      // A saída real de cada ferramenta (Bash, Read, Edit) — sem isto, o
      // espelho só mostrava "usando Bash…" e nunca o resultado (achado
      // planejando a 7.8.5, docs/G7.8-PALCO.md §7.8.5).
      for (const bloco of msg.message?.content ?? []) {
        if (bloco.type !== 'tool_result') continue
        const texto = textoDoResultado(bloco.content).trim()
        if (texto) {
          enviar({
            event: 'ferramenta-fim',
            toolUseId: bloco.tool_use_id,
            saida: texto.slice(0, LIMITE_SAIDA),
            erro: bloco.is_error === true
          })
        }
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
