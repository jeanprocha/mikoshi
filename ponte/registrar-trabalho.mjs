#!/usr/bin/env node
// O `Registrar_Trabalho` em linha de comando, para a sessão do Claude Code que faz a tarefa "por conta" (28/12/2026).
//
// Por quê existe: a ferramenta MCP abre um cartão de permissão a cada chamada, e nas sessões por conta isso segurava o fechamento (medido: 126
// minutos de espera em 8 cartões) para o que é só uma anotação. O Jean decidiu que ali o registro não pede cartão. A marca do cartão na
// ferramenta MCP NÃO mudou: no chat da plataforma ela segue valendo.
//
// Não há lógica de registro aqui: a chamada passa pelo mesmo servidor e pela mesma ferramenta (conferência de argumentos, validações, gravação,
// pedido de documentação, disparo da passada e texto da recusa). Só muda a `via` do registro. Com a passada ligada no projeto, `documentacao.passada`
// diz se ela foi disparada (28/12: o merge que a sessão acabou de fazer não espera a hora cheia).
//
//   node registrar-trabalho.mjs [--home <pasta>]   (um objeto JSON no stdin: projeto, card, assunto, conclusao, documentar?, fonte?,
//                                               decisoes?, pendencias?, gravado?)
// Uma linha JSON no stdout; saída 0 se gravou, 2 se não.
import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { criarServidor } from './mcp-da-mikoshi.mjs'
import { ferramentasDeEscrita } from './mcp-escrita.mjs'

export const VIA_POR_CONTA = 'por-conta'

const recusa = (erro) => ({ ok: false, erro })

/**
 * Grava o registro e devolve a resposta da ferramenta com `ok: true`, ou `{ ok: false, erro }`. Nunca lança.
 * `opcoes` (rede, chave, documentação) só a suíte troca; o que ficar de fora é o padrão da ferramenta.
 */
export async function registrarPorConta({ home, entrada, ...opcoes } = {}) {
  try {
    if (entrada === null || typeof entrada !== 'object' || Array.isArray(entrada))
      return recusa('a entrada tem de ser um objeto JSON. Nada foi gravado.')
    // No chat o card é opcional; aqui o trabalho é sempre o de um card, e sem ele o registro não apareceria em consultar_card nem em ver_task.
    if (entrada.card === undefined || entrada.card === null || entrada.card === '')
      return recusa(
        'card: este comando é para trabalho por conta de um card; informe o número dele. Nada foi gravado.'
      )
    const ferramenta = ferramentasDeEscrita({
      ...opcoes,
      casa: home,
      viaDoTrabalho: VIA_POR_CONTA
    }).find((f) => f.name === 'Registrar_Trabalho')
    const r = await criarServidor([ferramenta]).atender({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: ferramenta.name, arguments: entrada }
    })
    const texto = r.result?.content?.[0]?.text ?? r.error?.message ?? 'a ferramenta não respondeu'
    if (r.error || r.result?.isError) return recusa(texto)
    return { ok: true, ...JSON.parse(texto) }
  } catch (e) {
    return recusa(e?.message ?? String(e))
  }
}

async function linhaDeComando(argv) {
  // Argumento torto se recusa: um `--hmoe` calado gravaria na casa de verdade.
  if (
    argv.length &&
    !(argv.length === 2 && argv[0] === '--home' && argv[1] && !argv[1].startsWith('--'))
  )
    return recusa(
      `argumento inválido: ${argv.join(' ')} (só --home <pasta>; o registro vai no stdin). Nada foi gravado.`
    )
  const home = argv[1] ?? (process.env.MIKOSHI_HOME || process.env.HOME || homedir())
  let entrada
  try {
    let bruto = ''
    process.stdin.setEncoding('utf8')
    for await (const pedaco of process.stdin) bruto += pedaco
    // O BOM é o que o PowerShell põe no que manda pelo cano.
    entrada = JSON.parse(bruto.replace(/^\uFEFF/, ''))
  } catch {
    return recusa('a entrada não é JSON válido: mande um objeto JSON pelo stdin. Nada foi gravado.')
  }
  return registrarPorConta({ home, entrada })
}

const rodandoDireto = () => {
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
  } catch {
    return false
  }
}
if (rodandoDireto()) {
  const saida = await linhaDeComando(process.argv.slice(2))
  process.stdout.write(`${JSON.stringify(saida)}\n`)
  process.exitCode = saida.ok ? 0 : 2
}
