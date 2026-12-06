#!/usr/bin/env node
// O servidor MCP da Mikoshi para o Claude Code: a porta por onde a sessão de trabalho do Jean (a que mora
// na VPS e ele alcança do computador e do celular) enxerga a plataforma.
//
// Por quê existe: em 29/11/2026 o Jean decidiu conversar só com o Claude Code; a Mikoshi fica de motor e
// painel. Sem esta porta a sessão dele teria de adivinhar onde a plataforma guarda as coisas e ler arquivo
// por arquivo, e cada sessão adivinharia de um jeito.
//
// As ferramentas de leitura estão em mcp-leitura.mjs e as que gravam, em mcp-escrita.mjs: separadas para a
// regra "nada aqui grava" de um arquivo não depender de quem lê o outro. O que grava entra uma ferramenta
// por vez; abrir atividade e responder cartão ainda não existem aqui.
//
// É stdio puro escrito à mão (JSON-RPC por linha), sem o pacote do MCP: os .mjs soltos da ponte só importam
// vizinhos, o Node e o SDK, e o pacote só existe aqui como dependência indireta do SDK (some num upgrade).

import { realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createInterface } from 'node:readline'

export const NOME_DO_SERVIDOR = 'mikoshi'
export const VERSAO_DO_SERVIDOR = '0.1.0'

// As revisões do protocolo cujo formato de ferramentas é o que este arquivo fala. O cliente pede uma; se
// for desconhecida, respondemos a mais nova daqui e ele decide se segue (é o que a especificação manda).
const PROTOCOLOS = ['2025-06-18', '2025-03-26', '2024-11-05']

const ERRO = {
  analise: -32700,
  pedidoInvalido: -32600,
  metodo: -32601,
  parametros: -32602,
  interno: -32603
}

function resposta(id, result) {
  return { jsonrpc: '2.0', id, result }
}

function falha(id, code, message) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message } }
}

/** O texto de uma ferramenta vira o conteúdo da resposta; objeto vira JSON legível. */
function conteudo(valor) {
  const text = typeof valor === 'string' ? valor : JSON.stringify(valor, null, 2)
  return { content: [{ type: 'text', text }] }
}

/**
 * Nome de argumento que a ferramenta não tem, ou obrigatório que faltou, vira uma recusa que diz os nomes certos.
 * Por quê: o Claude Code muitas vezes chama a ferramenta SEM ter o esquema à vista (ferramenta carregada sob
 * demanda) e chuta o nome. No primeiro uso real (29/11) ele mandou `slug` onde era `atividade`, e a resposta
 * "atividade inválida: undefined" não dizia o que consertar. O `additionalProperties: false` do esquema é só
 * anúncio: quem o faz valer é esta função.
 */
function argumentosForaDoEsquema(esquema, argumentos) {
  if (argumentos === null || typeof argumentos !== 'object' || Array.isArray(argumentos)) {
    return 'os argumentos têm de ser um objeto'
  }
  const aceitos = Object.keys(esquema?.properties ?? {})
  const obrigatorios = Array.isArray(esquema?.required) ? esquema.required : []
  const estranhos = Object.keys(argumentos).filter((k) => !aceitos.includes(k))
  const faltam = obrigatorios.filter((k) => argumentos[k] === undefined || argumentos[k] === null)
  if (!estranhos.length && !faltam.length) return null
  const partes = []
  if (estranhos.length) partes.push(`argumento desconhecido: ${estranhos.join(', ')}`)
  if (faltam.length) partes.push(`falta: ${faltam.join(', ')}`)
  const lista = aceitos.map((k) => (obrigatorios.includes(k) ? `${k} (obrigatório)` : k)).join(', ')
  return `${partes.join('; ')}. Esta ferramenta aceita: ${lista || 'nenhum argumento'}`
}

/**
 * Monta o servidor em cima de uma lista de ferramentas ({ name, description, inputSchema, executar }).
 * Separado do stdio para a suíte chamar `atender` direto, sem processo filho.
 * `instrucoes` é o texto que o cliente mostra ao modelo junto das ferramentas: o lugar das regras que valem
 * para todas elas (o que é índice e não se edita, quem dá os oks).
 */
export function criarServidor(ferramentas, { instrucoes } = {}) {
  const porNome = new Map(ferramentas.map((f) => [f.name, f]))

  async function atender(mensagem) {
    if (
      !mensagem ||
      typeof mensagem !== 'object' ||
      mensagem.jsonrpc !== '2.0' ||
      typeof mensagem.method !== 'string'
    ) {
      return falha(mensagem?.id, ERRO.pedidoInvalido, 'pedido inválido')
    }
    const { id, method, params } = mensagem
    // Notificação (sem id) nunca tem resposta, nem de erro.
    const notificacao = id === undefined || id === null
    if (notificacao) return null

    if (method === 'initialize') {
      const pedida = params?.protocolVersion
      return resposta(id, {
        protocolVersion: PROTOCOLOS.includes(pedida) ? pedida : PROTOCOLOS[0],
        capabilities: { tools: {} },
        serverInfo: { name: NOME_DO_SERVIDOR, version: VERSAO_DO_SERVIDOR },
        ...(instrucoes ? { instructions: instrucoes } : {})
      })
    }
    if (method === 'ping') return resposta(id, {})
    if (method === 'tools/list') {
      return resposta(id, {
        tools: ferramentas.map((f) => ({
          name: f.name,
          // O nome de exibição (opcional): o cliente pode mostrá-lo no cartão de permissão no lugar do nome técnico.
          ...(f.title ? { title: f.title } : {}),
          description: f.description,
          inputSchema: f.inputSchema,
          // Diz ao cliente se a chamada muda alguma coisa (`grava` na definição) e que não sai da máquina. O
          // cliente decide o que faz com isso; a ferramenta que grava nunca se anuncia como leitura.
          annotations: f.grava
            ? {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: false,
                openWorldHint: false
              }
            : { readOnlyHint: true, openWorldHint: false },
          // A anotação acima não segura nada: no modo `auto` do Claude Code (o padrão das sessões do controle
          // remoto) a chamada de ferramenta MCP vai a um classificador, que aprova sem perguntar. Esta marca é
          // a que obriga o cartão de permissão a cada chamada, em qualquer modo, sem "não perguntar de novo" e
          // por cima de regra de permissão; onde ninguém pode responder, a chamada é negada. O cartão é o ok
          // do Jean para gravar em nome dele, então quem grava não pode depender do modo da sessão. Tem de
          // ser o booleano `true`: outro valor o cliente ignora.
          ...(f.grava ? { _meta: { 'anthropic/requiresUserInteraction': true } } : {})
        }))
      })
    }
    if (method === 'tools/call') {
      const ferramenta = porNome.get(params?.name)
      if (!ferramenta) return falha(id, ERRO.parametros, `ferramenta desconhecida: ${params?.name}`)
      const argumentos = params.arguments ?? {}
      const recusa = argumentosForaDoEsquema(ferramenta.inputSchema, argumentos)
      if (recusa) return resposta(id, { ...conteudo(recusa), isError: true })
      try {
        return resposta(id, conteudo(await ferramenta.executar(argumentos)))
      } catch (e) {
        // Erro da ferramenta volta como resultado com isError (o modelo lê e corrige o pedido); erro de
        // protocolo é só para o que o cliente não tem como consertar.
        return resposta(id, { ...conteudo(e?.message ?? String(e)), isError: true })
      }
    }
    return falha(id, ERRO.metodo, `método desconhecido: ${method}`)
  }

  return { atender, ferramentas }
}

/** Liga o servidor à entrada e saída padrão: uma mensagem JSON por linha, nos dois sentidos. */
export function servirPorStdio(servidor, { entrada = process.stdin, saida = process.stdout } = {}) {
  const linhas = createInterface({ input: entrada, crlfDelay: Infinity })
  // As respostas saem na ordem em que os pedidos chegaram: uma fila evita que uma leitura lenta deixe
  // a resposta seguinte passar na frente e embaralhe quem lê por ordem.
  let fila = Promise.resolve()
  linhas.on('line', (linha) => {
    if (!linha.trim()) return
    fila = fila.then(async () => {
      let mensagem
      try {
        mensagem = JSON.parse(linha)
      } catch {
        saida.write(JSON.stringify(falha(null, ERRO.analise, 'JSON inválido')) + '\n')
        return
      }
      const devolver = await servidor
        .atender(mensagem)
        .catch((e) => falha(mensagem?.id, ERRO.interno, e?.message ?? String(e)))
      if (devolver) saida.write(JSON.stringify(devolver) + '\n')
    })
  })
  return new Promise((resolver) => linhas.on('close', () => fila.then(resolver)))
}

// Só serve quando é o arquivo executado. Importado (pela suíte, e pelo implantador, que importa de verdade todo
// .mjs que mudou, com a entrada em /dev/null) não faz nada. O `realpathSync` é para o caso de o cliente chamar
// por um link: sem ele o servidor sairia calado e o cliente só veria "falhou ao conectar".
let rodandoDireto = false
try {
  rodandoDireto =
    Boolean(process.argv[1]) &&
    import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
} catch {
  // sem argv[1] ou caminho inexistente: é importação
}
if (rodandoDireto) {
  const { ferramentasDeLeitura, INSTRUCOES_DO_SERVIDOR } = await import('./mcp-leitura.mjs')
  const { ferramentasDeEscrita, INSTRUCOES_DA_ESCRITA } = await import('./mcp-escrita.mjs')
  const { ferramentasDoAmbiente } = await import('./mcp-ambiente.mjs')
  const { ferramentasDaConfiguracao } = await import('./mcp-configuracao.mjs')
  // A casa é onde moram `tasks/`, `atividades/`, `backlog/` e `mikoshi-ponte/`; MIKOSHI_HOME existe para a suíte e
  // para provar contra uma cópia. Nada além do protocolo pode sair no stdout; aviso e erro vão para o stderr.
  const casa = process.env.MIKOSHI_HOME || process.env.HOME
  await servirPorStdio(
    criarServidor(
      [
        ...ferramentasDeLeitura({ casa }),
        ...ferramentasDeEscrita({ casa }),
        ...ferramentasDoAmbiente({ casa }),
        ...ferramentasDaConfiguracao({ casa })
      ],
      {
        instrucoes: `${INSTRUCOES_DO_SERVIDOR}\n${INSTRUCOES_DA_ESCRITA}`
      }
    )
  )
}
