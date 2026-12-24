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
// por vez.
//
// É stdio puro escrito à mão (JSON-RPC por linha), sem o pacote do MCP: os .mjs soltos da ponte só importam
// vizinhos, o Node e o SDK, e o pacote só existe aqui como dependência indireta do SDK (some num upgrade).
//
// O processo de vida longa é só uma CASCA (`servirPorCasca`): ela fala o protocolo com o cliente e entrega cada
// pedido a um processo filho novo (`--uma-chamada`), que importa o código que está no disco naquele instante.
// Por quê: o Claude Code sobe este servidor uma vez por sessão e há sessão que fica dias aberta. Em 19/12/2026
// uma, com o servidor de pé desde 10/12, não via o cartão `at-<slug>.pergunta.json` (regra de 17/12) e o
// `responder_cartao` dizia "não tem cartão aberto agora"; havia 26 processos assim na VPS, cada um com o código
// do dia em que abriu, por mais que a ponte fosse implantada. Reimportar no mesmo processo não resolve: módulo
// ESM importado não se recarrega, e os vizinhos estáticos (mcp-leitura, chave-da-sessao...) ficariam velhos
// mesmo assim. Processo por chamada resolve de uma vez: carregar as ferramentas leva ~16 ms (o processo todo,
// ~45 ms) e nenhuma ferramenta guarda estado em memória entre chamadas.

import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createInterface } from 'node:readline'

export const NOME_DO_SERVIDOR = 'mikoshi'
export const VERSAO_DO_SERVIDOR = '0.1.0'

/** O argumento que faz o arquivo atender UMA mensagem e sair: é como a casca chama o filho. */
export const ARGUMENTO_UMA_CHAMADA = '--uma-chamada'
// Teto de uma chamada na casca: acima da mais lenta que as ferramentas esperam hoje (180 s: ligar VPN, sincronizar
// o Azure, testar banco). Passou disso o filho é morto e a casca segue servindo.
export const TETO_DA_CHAMADA_MS = 15 * 60_000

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
 * Devolve os argumentos com o tipo que o esquema ATUAL da ferramenta declara, quando o cliente os mandou como texto.
 * Por quê: a sessão do Claude Code guarda a lista de ferramentas de quando abriu. Em 19/12/2026 a
 * `mudar_regras_do_repositorio` ganhou o booleano `baseAndaSozinha`; uma sessão aberta antes chamou com `true`,
 * mas como o parâmetro não existe no esquema que ELA guardou, o cliente o mandou como texto ("true") e a
 * ferramenta recusou. Isto só é possível porque o filho da casca carrega o esquema de agora. Só converte para
 * o tipo declarado (texto simples em `type`) e deixa como veio o que não converte limpo: a ferramenta reclama
 * do jeito dela. Parâmetro `string` nunca é tocado. Função pura: devolve objeto novo.
 */
export function ajustarAoEsquema(esquema, argumentos) {
  if (argumentos === null || typeof argumentos !== 'object' || Array.isArray(argumentos)) {
    return argumentos
  }
  const props = esquema?.properties ?? {}
  const novo = { ...argumentos }
  for (const [nome, valor] of Object.entries(argumentos)) {
    if (typeof valor !== 'string') continue
    const tipo = props[nome]?.type
    if (typeof tipo !== 'string') continue
    const texto = valor.trim()
    if (tipo === 'boolean') {
      const t = texto.toLowerCase()
      if (t === 'true') novo[nome] = true
      else if (t === 'false') novo[nome] = false
    } else if (tipo === 'integer') {
      if (/^-?\d+$/.test(texto)) novo[nome] = Number(texto)
    } else if (tipo === 'number') {
      if (/^-?\d+(\.\d+)?$/.test(texto) && Number.isFinite(Number(texto))) {
        novo[nome] = Number(texto)
      }
    } else if (tipo === 'array' || tipo === 'object') {
      try {
        const v = JSON.parse(valor)
        const certo =
          tipo === 'array'
            ? Array.isArray(v)
            : v !== null && typeof v === 'object' && !Array.isArray(v)
        if (certo) novo[nome] = v
      } catch {
        // JSON inválido: fica como veio.
      }
    }
  }
  return novo
}

/**
 * Argumento que a ferramenta já teve e largou (`aposentados` na definição). A sessão do Claude Code guarda a lista de ferramentas de quando abriu e continua
 * mandando o argumento velho: recusá-lo como "desconhecido" faria uma atividade deixar de abrir por um campo que não muda mais nada. Ele é descartado em
 * silêncio, ANTES da conferência do esquema, e nunca chega à ferramenta. Função pura: devolve objeto novo.
 */
function semOsAposentados(ferramenta, argumentos) {
  const velhos = Array.isArray(ferramenta.aposentados) ? ferramenta.aposentados : []
  if (!velhos.length || argumentos === null || typeof argumentos !== 'object' || Array.isArray(argumentos)) return argumentos
  return Object.fromEntries(Object.entries(argumentos).filter(([k]) => !velhos.includes(k)))
}

/**
 * Monta o servidor em cima de uma lista de ferramentas ({ name, description, inputSchema, executar }).
 * Separado do stdio para a suíte chamar `atender` direto, sem processo filho.
 * `instrucoes` é o texto que o cliente mostra ao modelo junto das ferramentas: o lugar das regras que valem
 * para todas elas (o que é índice e não se edita, quem dá os oks).
 */
export function criarServidor(ferramentas, { instrucoes } = {}) {
  const porNome = new Map(ferramentas.map((f) => [f.name, f]))
  const porNomeSemCaixa = new Map(ferramentas.map((f) => [f.name.toLowerCase(), f]))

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
        // listChanged: a casca avisa o cliente quando o código novo mudou a lista de ferramentas.
        capabilities: { tools: { listChanged: true } },
        serverInfo: { name: NOME_DO_SERVIDOR, version: VERSAO_DO_SERVIDOR },
        ...(instrucoes ? { instructions: instrucoes } : {})
      })
    }
    if (method === 'ping') return resposta(id, {})
    if (method === 'tools/list') {
      return resposta(id, {
        // `oculta` (24/12/2026): a ferramenta segue atendida em `tools/call`, mas não se anuncia. É o que mantém viva, para a sessão
        // aberta antes da mudança, a `responder_cartao` que as nove ferramentas novas substituíram, sem o modelo novo a enxergar.
        tools: ferramentas.filter((f) => !f.oculta).map((f) => ({
          name: f.name,
          // O nome de exibição (opcional): o cliente pode mostrá-lo no cartão de permissão no lugar do nome técnico.
          ...(f.title ? { title: f.title } : {}),
          description: f.description,
          inputSchema: f.inputSchema,
          // Diz ao cliente se a chamada muda alguma coisa (`grava` na definição) e que não sai da máquina. O
          // cliente decide o que faz com isso; a ferramenta que grava nunca se anuncia como leitura.
          // `annotations.title` repete o `title` (24/12/2026): há clientes que só leem o título de dentro das anotações.
          annotations: f.grava
            ? {
                ...(f.title ? { title: f.title } : {}),
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: false,
                openWorldHint: false
              }
            : { ...(f.title ? { title: f.title } : {}), readOnlyHint: true, openWorldHint: false },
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
      // Nome exato primeiro; se não achar, sem diferenciar maiúsculas de minúsculas (24/12/2026). As ferramentas que gravam passaram a ter o nome
      // com inicial maiúscula (é ele que o cartão de permissão mostra como título), e a sessão aberta antes da mudança guarda a lista antiga
      // e continua chamando `aprovar_spec`, `ligar_vpn`... em minúsculas. Os nomes só diferem em maiúsculas de si mesmos, então não há ambiguidade.
      const ferramenta = porNome.get(params?.name) ?? porNomeSemCaixa.get(String(params?.name ?? '').toLowerCase())
      if (!ferramenta) return falha(id, ERRO.parametros, `ferramenta desconhecida: ${params?.name}`)
      // `adaptar` (24/12/2026): a sessão aberta antes de uma mudança de formato guarda a lista antiga e chama com os nomes antigos. O passo
      // da ferramenta traduz o formato antigo para o atual ANTES de qualquer conferência, e diz se a chamada veio no formato antigo
      // (`formatoAntigo`), que o `executar` recebe no segundo parâmetro: é o único jeito de ele saber, e o cliente nunca o manda. Não é o
      // `aposentados`: aquele só descarta o argumento que deixou de existir; aqui o argumento muda de nome ou de forma.
      let bruto = params.arguments ?? {}
      let formatoAntigo = false
      if (typeof ferramenta.adaptar === 'function' && bruto !== null && typeof bruto === 'object' && !Array.isArray(bruto)) {
        const adaptado = ferramenta.adaptar(bruto)
        bruto = adaptado.argumentos
        formatoAntigo = adaptado.formatoAntigo === true
      }
      const argumentos = ajustarAoEsquema(ferramenta.inputSchema, semOsAposentados(ferramenta, bruto))
      const recusa = argumentosForaDoEsquema(ferramenta.inputSchema, argumentos)
      if (recusa) return resposta(id, { ...conteudo(recusa), isError: true })
      try {
        return resposta(id, conteudo(await ferramenta.executar(argumentos, { formatoAntigo })))
      } catch (e) {
        // Erro da ferramenta volta como resultado com isError (o modelo lê e corrige o pedido); erro de
        // protocolo é só para o que o cliente não tem como consertar.
        return resposta(id, { ...conteudo(e?.message ?? String(e)), isError: true })
      }
    }
    return falha(id, ERRO.metodo, `método desconhecido: ${method}`)
  }

  return { atender, ferramentas, instrucoes }
}

/**
 * A "impressão" da lista de ferramentas: o hash do que o cliente enxerga (tools/list + instruções). A casca a
 * compara entre chamadas para perceber que o código mudou no disco e avisar o cliente.
 */
export async function impressaoDoServidor(servidor) {
  const lista = await servidor.atender({ jsonrpc: '2.0', id: 0, method: 'tools/list' })
  return createHash('sha1')
    .update(
      JSON.stringify({ lista: lista?.result ?? null, instrucoes: servidor.instrucoes ?? null })
    )
    .digest('hex')
}

// CONTRATO ENTRE VERSÕES: o envelope `{ resposta, impressao }` (escrito aqui por `atenderUmaChamada`, lido por
// `ultimoEnvelope`) liga uma casca que pode estar aberta há dias, com o código antigo da casca, ao filho da
// versão nova que está no disco. Por isso ele só pode ganhar campo OPCIONAL; nunca mudar nem tirar o que existe.
/**
 * O modo do filho: lê UMA mensagem da entrada, atende e escreve uma só linha, o envelope
 * `{ resposta, impressao }`. Devolve false se a entrada acabou sem mensagem.
 */
export async function atenderUmaChamada(
  servidor,
  { entrada = process.stdin, saida = process.stdout } = {}
) {
  const linha = await new Promise((resolver) => {
    const linhas = createInterface({ input: entrada, crlfDelay: Infinity })
    linhas.on('line', (l) => {
      if (!l.trim()) return
      // Resolve ANTES de fechar: o close é síncrono e resolveria com null na frente.
      resolver(l)
      linhas.close()
    })
    linhas.on('close', () => resolver(null))
  })
  if (linha === null) return false
  let devolver
  try {
    const mensagem = JSON.parse(linha)
    devolver = await servidor
      .atender(mensagem)
      .catch((e) => falha(mensagem?.id, ERRO.interno, e?.message ?? String(e)))
  } catch {
    devolver = falha(null, ERRO.analise, 'JSON inválido')
  }
  const envelope = JSON.stringify({
    resposta: devolver ?? null,
    impressao: await impressaoDoServidor(servidor)
  })
  await new Promise((resolver) => saida.write(envelope + '\n', resolver))
  return true
}

/** A última linha não vazia do stdout do filho que seja um envelope válido (lixo antes dele não atrapalha). */
function ultimoEnvelope(texto) {
  const linhas = texto.split('\n').filter((l) => l.trim())
  for (let i = linhas.length - 1; i >= 0; i--) {
    try {
      const o = JSON.parse(linhas[i])
      if (o && typeof o === 'object' && 'resposta' in o && typeof o.impressao === 'string') return o
    } catch {
      // não é JSON: pode ser lixo impresso antes do envelope
    }
  }
  return null
}

/** Sobe um filho, lhe dá uma linha e junta o que ele devolve: `{ envelope }` ou `{ motivo }` (curto, para o erro). */
function rodarFilho(filho, linha, tetoMs) {
  return new Promise((resolver) => {
    let processo
    try {
      processo = spawn(filho.comando, filho.argumentos, { stdio: ['pipe', 'pipe', 'inherit'] })
    } catch (e) {
      resolver({ motivo: `não subiu: ${e?.code ?? e?.message}` })
      return
    }
    let fim = false
    let saida = ''
    const terminar = (r) => {
      if (fim) return
      fim = true
      clearTimeout(prazo)
      resolver(r)
    }
    const prazo = setTimeout(() => {
      processo.kill('SIGKILL')
      terminar({ motivo: `passou de ${Math.round(tetoMs / 1000)} s e foi encerrada` })
    }, tetoMs)
    processo.stdout.setEncoding('utf8')
    processo.stdout.on('data', (d) => (saida += d))
    processo.stdin.on('error', () => {})
    processo.on('error', (e) => terminar({ motivo: `não subiu: ${e?.code ?? e?.message}` }))
    // 'close' (e não 'exit'): só vem depois de o stdout ser lido até o fim.
    processo.on('close', (codigo, sinal) => {
      if (codigo !== 0) {
        terminar({
          motivo: sinal ? `encerrada por ${sinal}` : `o processo saiu com código ${codigo}`
        })
        return
      }
      const envelope = ultimoEnvelope(saida)
      terminar(envelope ? { envelope } : { motivo: 'o processo não devolveu uma resposta válida' })
    })
    processo.stdin.end(linha + '\n')
  })
}

/**
 * A casca: liga a entrada e a saída ao cliente sem guardar lógica de ferramenta. `filho` diz como subir o
 * processo de uma chamada ({ comando, argumentos }); vem por parâmetro para a suíte usar um operário de mentira.
 * Só o `ping` (protocolo puro) e a notificação (sem resposta) não sobem filho.
 */
export function servirPorCasca({
  filho,
  tetoMs = TETO_DA_CHAMADA_MS,
  entrada = process.stdin,
  saida = process.stdout
}) {
  const linhas = createInterface({ input: entrada, crlfDelay: Infinity })
  // Mesma fila do servirPorStdio: as respostas saem na ordem dos pedidos, mesmo que uma chamada seja lenta.
  let fila = Promise.resolve()
  let ultimaImpressao = null
  const escrever = (o) => saida.write(JSON.stringify(o) + '\n')
  linhas.on('line', (linha) => {
    if (!linha.trim()) return
    fila = fila.then(async () => {
      let mensagem
      try {
        mensagem = JSON.parse(linha)
      } catch {
        escrever(falha(null, ERRO.analise, 'JSON inválido'))
        return
      }
      const objeto = mensagem && typeof mensagem === 'object' && !Array.isArray(mensagem)
      const id = objeto ? mensagem.id : undefined
      // Notificação bem formada: nada a responder, então nada a subir. Pedido malformado vai ao filho, que
      // responde o erro de sempre.
      if (objeto && typeof mensagem.method === 'string' && (id === undefined || id === null)) return
      if (objeto && mensagem.jsonrpc === '2.0' && mensagem.method === 'ping') {
        escrever(resposta(id, {}))
        return
      }
      const r = await rodarFilho(filho, linha, tetoMs)
      if (!r.envelope) {
        const texto = `o conector da Mikoshi não conseguiu rodar esta chamada (${r.motivo}). Tente de novo; se repetir, a ponte pode estar no meio de uma implantação.`
        escrever(
          objeto && mensagem.method === 'tools/call'
            ? resposta(id, { ...conteudo(texto), isError: true })
            : falha(id, ERRO.interno, texto)
        )
        return
      }
      if (r.envelope.resposta) escrever(r.envelope.resposta)
      // O código no disco mudou desde a última chamada: o cliente relê a lista (é o que impede a sessão de dias
      // de ficar com ferramenta velha na cabeça do modelo). A primeira impressão só fica de referência.
      if (ultimaImpressao !== null && r.envelope.impressao !== ultimaImpressao) {
        escrever({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' })
      }
      ultimaImpressao = r.envelope.impressao
    })
  })
  return new Promise((resolver) => linhas.on('close', () => fila.then(resolver)))
}

/**
 * Como a casca sobe o filho: o caminho do próprio arquivo, ABSOLUTO mas SEM seguir link. O cliente chama com
 * caminho relativo (`node mikoshi-ponte/mcp-da-mikoshi.mjs`, cwd na casa), então fixamos o absoluto na partida.
 * Não usa `realpathSync` de propósito: se um dia `~/mikoshi-ponte` (ou o arquivo) virar link trocado a cada
 * implantação, o caminho real fixaria a versão antiga para sempre, que é o defeito que a casca existe para
 * consertar; o caminho nominal sempre aponta para o que está implantado.
 */
export function filhoDaCasca(argv1, execPath, execArgv) {
  return { comando: execPath, argumentos: [...execArgv, resolve(argv1), ARGUMENTO_UMA_CHAMADA] }
}

/** Monta o servidor de verdade: importa as ferramentas AGORA (por isso só o filho, a cada chamada, chama isto). */
export async function montarServidorDaCasa() {
  const { ferramentasDeLeitura, INSTRUCOES_DO_SERVIDOR } = await import('./mcp-leitura.mjs')
  const { ferramentasDeEscrita, INSTRUCOES_DA_ESCRITA } = await import('./mcp-escrita.mjs')
  const { identidadeDaSessao, pastaDeLidosPadrao } = await import('./mcp-lidos.mjs')
  const { ferramentasDoAmbiente } = await import('./mcp-ambiente.mjs')
  const { ferramentasDaConfiguracao } = await import('./mcp-configuracao.mjs')
  // A casa é onde moram `tasks/`, `atividades/`, `backlog/` e `mikoshi-ponte/`; MIKOSHI_HOME existe para a suíte e
  // para provar contra uma cópia. Nada além do protocolo pode sair no stdout; aviso e erro vão para o stderr.
  const casa = process.env.MIKOSHI_HOME || process.env.HOME
  // A sessão é a casca que subiu este filho (ver mcp-lidos.mjs): é de quem são os cartões lidos que a leitura anota e a escrita confere.
  const sessao = identidadeDaSessao()
  const pastaDeLidos = pastaDeLidosPadrao()
  return criarServidor(
    [
      ...ferramentasDeLeitura({ casa, pastaDeLidos, sessao }),
      ...ferramentasDeEscrita({ casa, pastaDeLidos, sessao }),
      ...ferramentasDoAmbiente({ casa }),
      ...ferramentasDaConfiguracao({ casa })
    ],
    { instrucoes: `${INSTRUCOES_DO_SERVIDOR}\n${INSTRUCOES_DA_ESCRITA}` }
  )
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
  if (process.argv.includes(ARGUMENTO_UMA_CHAMADA)) {
    // Filho de uma chamada: atende, escreve o envelope e sai (uma ferramenta pode deixar handle aberto).
    const atendeu = await atenderUmaChamada(await montarServidorDaCasa())
    process.exit(atendeu ? 0 : 2)
  }
  await servirPorCasca({ filho: filhoDaCasca(process.argv[1], process.execPath, process.execArgv) })
}
