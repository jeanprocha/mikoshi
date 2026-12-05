// As ferramentas do servidor MCP da Mikoshi que GRAVAM (o protocolo está em mcp-da-mikoshi.mjs; as de leitura, em
// mcp-leitura.mjs).
//
// Decisão do Jean (29/11/2026): o que ele responde pela conversa no Claude Code é gravado EM NOME DELE, marcado como
// vindo de lá (`via: claude-code`), e cada gravação passa antes pelo cartão de permissão do cliente, que mostra o
// texto exato. Disso saem as regras deste arquivo:
// - O cartão de permissão É o ok dele. Estas ferramentas nunca entram em lista de permissão automática
//   (`mcp__mikoshi__responder_po` liberada sem cartão tira a única conferência que existe), e por isso se anunciam
//   ao cliente como ferramentas que gravam.
// - A autoria `jean` não é enfeite: a PO só aceita como resposta do dono, e como o "sim" de uma divisão, um
//   comentário `por: jean` (po-das-tasks.mjs). Gravado como `chat`, nada destrava e ele teria de responder na web.
// - O que o assistente escreve por conta própria vai como `chat`, nunca como `jean`: autoria não se forja.
// - Toda gravação passa pelo módulo das tasks (trava, validação, histórico) e refaz o índice como a CLI dele faz.
//   Nada aqui escreve arquivo por conta própria.
// - Nada aqui responde cartão de atividade (ok de SPEC, plano, merge, conclusão): esses seguem na web.
//
// Decisão do Jean (02/12/2026, feita em 05/12): a conversa ABRE a atividade. Ele pede ("gere a SPEC"), a sessão escreve o
// PEDIDO da atividade e chama `iniciar_atividade`; o cartão de permissão do Claude é o botão "Iniciar atividade" dele.
// Quem escreve a SPEC é a PO de dentro da atividade: a conversa não escreve SPEC e o `/exec-spec` saiu de uso.
// - A abertura NÃO é feita aqui: a ferramenta chama a rota da web (`POST /api/projetos/<apelido>/atividades`), a mesma
//   do botão "Nova atividade", para valer tudo o que ela confere (Arquiteta ocupada, onboarding, tamanho) num lugar só.
// - A web só aceita escrita de quem o Jean liberou. A conversa tem a chave dela em `~/acessos/_web/chave-do-claude-code`,
//   gerada e liberada por ele no terminal (`mikoshi-web/servidor/chave.ts conversa`, com "sim" digitado). O arquivo fica no
//   cofre que o envelope dos agentes da atividade recusa tocar: agente de atividade não abre atividade nem por aqui. A
//   chave nunca entra em resposta, erro ou registro desta ferramenta.

import {
  ID_RE,
  MAX_PEDIDO,
  MAX_TITULO,
  ativarSeVazio,
  comentar,
  criarTask,
  lerTask,
  listarTasks,
  mudarStatus,
  reindexar,
  statusAtual,
  tasksAtivas
} from './tasks.mjs'
import { existsSync, readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { dicaDeCard, exigirProjeto, lerAtividade, situacaoDe } from './mcp-leitura.mjs'

/** A marca de por onde a gravação chegou (ver `comentar` em tasks.mjs). */
const VIA = 'claude-code'
// O mesmo teto do comentário no módulo das tasks e da resposta na web (`responderAPo`): acima disso ele recusa.
const MAX_TEXTO = 2000
// O pedido de uma atividade vai até 20 000 caracteres na web (`LIMITE_PEDIDO`, mikoshi-web/servidor/projetos.ts): o mesmo aqui,
// para a recusa sair antes do cartão de permissão e não depois dele.
const MAX_PEDIDO_DA_ATIVIDADE = 20_000
// Menos que isto não é um pedido que a PO consiga transformar em SPEC sem perguntar tudo de novo.
const MIN_PEDIDO_DA_ATIVIDADE = 40
/** Onde a web escuta na VPS (`MIKOSHI_PORTA`, padrão 47840, só em 127.0.0.1: mikoshi-web/servidor/config.ts). */
const ENDERECO_DA_WEB = `http://127.0.0.1:${process.env.MIKOSHI_PORTA || 47840}`
const ESPERA_DA_WEB_MS = 60_000
/** O comando que só o Jean roda, no terminal dele (pede um "sim" digitado): libera a conversa para abrir atividade. */
const COMANDO_DA_CHAVE = 'ssh -t mikoshi node --no-warnings mikoshi-web/servidor/chave.ts conversa'

/** O que vale para as ferramentas que gravam; vai ao modelo junto com as instruções de leitura. */
export const INSTRUCOES_DA_ESCRITA = [
  // O cliente corta as instruções de um servidor em 2048 caracteres (`CLAUDE_CODE_MAX_MCP_DESCRIPTION_LENGTH`), somadas às de
  // leitura: linha nova aqui tem de caber, e a suíte confere. Regra de uma ferramenta só vai na descrição dela.
  'iniciar_atividade, responder_po, comentar_task e registrar_task GRAVAM na plataforma, e o cliente pede o ok do Jean num cartão de permissão a cada chamada: esse cartão é o ok dele, não peça para liberar sem cartão.',
  // O cartão é do cliente: não se sabe se o do celular mostra a entrada inteira. O texto na conversa é o que
  // o Jean confere de certeza, e não custa uma ida e volta a mais (vai na mesma fala da chamada).
  'Na mesma fala em que chamar uma delas, escreva antes o texto exato que vai gravar, para o Jean conferir mesmo que o cartão não o mostre inteiro.',
  'Só grave como do Jean o que ele disse nesta conversa, nas palavras dele. Uma nota sua (análise, achado) vai com autor "chat". Nunca responda à PO por ele nem complete o que ele não disse: pergunte.',
  'Antes de responder à PO, leia a task (ver_task) e confira com o Jean a resposta de cada pergunta.',
  'Só registre task quando o Jean pedir para registrar, com o título e o pedido nas palavras dele. Achado ou ideia sua não vira task por conta própria: diga a ele e deixe que ele peça.',
  'Quando o Jean pedir uma atividade (ele pode dizer "gere a SPEC"), escreva o PEDIDO, não a SPEC: quem a escreve é a PO da atividade. Mostre o pedido e chame iniciar_atividade na mesma fala. Nunca use /exec-spec.'
].join('\n')

const ehTexto = (v) => typeof v === 'string'
const soOQueTemNaResposta = (o) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))

function exigirId(id) {
  if (!ehTexto(id) || !ID_RE.test(id))
    throw new Error(`id de task inválido: ${JSON.stringify(id)}. Exemplos: 22143, 22143.1, T3, P4`)
  return id
}

function exigirTexto(valor, nome) {
  if (!ehTexto(valor) || !valor.trim()) throw new Error(`${nome}: não pode ficar vazio`)
  const texto = valor.trim()
  if (texto.length > MAX_TEXTO)
    throw new Error(
      `${nome}: passa do limite de ${MAX_TEXTO} caracteres (tem ${texto.length}). Resuma ou divida em dois comentários`
    )
  return texto
}

/** A última atividade ligada à task, se estiver correndo: é o caso em que o "espera você" é um cartão, não a PO. */
function atividadeCorrendo(casa, task) {
  const slug = task.atividades?.[task.atividades.length - 1]
  if (!ehTexto(slug)) return null
  const achada = lerAtividade(casa, slug)
  return achada && situacaoDe(achada.a, achada.raiz) === 'viva' ? slug : null
}

/**
 * Refaz o índice da memória do projeto depois de gravar, igual a `executarComando` da CLI das tasks: reindexa quando o
 * projeto já vive no contrato das tasks, ou ativa quando está vazio. Projeto com pendência ainda escrita à mão NÃO é
 * reindexado (o índice apagaria o texto do chat): a gravação já valeu, e o índice que não saiu vira aviso, nunca erro.
 */
function refazerIndice(base) {
  const i = tasksAtivas(base) ? reindexar(base) : ativarSeVazio(base)
  if (i.ok && i.ativou === false && i.porque) return { avisoDoIndice: i.porque }
  return i.ok ? {} : { avisoDoIndice: i.erro }
}

/** O projeto cuja pasta contém `pasta` (a sessão do Claude Code roda dentro da pasta do projeto), ou null. */
function projetoDaPasta(casa, pasta) {
  if (!ehTexto(pasta) || !pasta) return null
  let lista = []
  try {
    lista = JSON.parse(readFileSync(join(casa, 'mikoshi-web', 'projetos.json'), 'utf8'))
  } catch {
    return null
  }
  const dentro = (raiz) =>
    pasta === raiz || pasta.startsWith(raiz.endsWith(sep) ? raiz : `${raiz}${sep}`)
  const achados = (Array.isArray(lista) ? lista : []).filter(
    (p) => p && ehTexto(p.apelido) && ehTexto(p.pasta) && p.pasta && dentro(p.pasta)
  )
  // Pasta de um projeto dentro da de outro: vale a mais funda.
  achados.sort((a, b) => b.pasta.length - a.pasta.length)
  return achados[0]?.apelido ?? null
}

/** A chave da conversa, do cofre (ver o cabeçalho). `null` quando o Jean ainda não a liberou. */
function chaveDoCofre(casa) {
  const arquivo = join(casa, 'acessos', '_web', 'chave-do-claude-code')
  if (!existsSync(arquivo)) return null
  const chave = readFileSync(arquivo, 'utf8').trim()
  return /^[0-9a-f]{64}$/.test(chave) ? chave : null
}

/**
 * As ferramentas que gravam, sobre a mesma casa da plataforma que as de leitura. As três últimas opções só a suíte troca:
 * `fetchFn` (a rede), `pastaDaSessao` (a pasta em que a sessão do Claude Code roda; o padrão é a do processo, que o cliente
 * abre dentro da pasta do projeto) e `chaveDaConversa` (o padrão lê o cofre).
 */
export function ferramentasDeEscrita({ casa, fetchFn, pastaDaSessao, chaveDaConversa }) {
  if (!ehTexto(casa) || !casa) throw new Error('ferramentasDeEscrita: falta a casa da plataforma')
  const rede = fetchFn ?? fetch
  const lerChave = chaveDaConversa ?? (() => chaveDoCofre(casa))
  const projetoDaSessao = () => projetoDaPasta(casa, pastaDaSessao ?? process.cwd())

  return [
    {
      name: 'iniciar_atividade',
      // O nome que o cliente pode mostrar no cartão de permissão: é o botão do Jean.
      title: 'Iniciar atividade',
      grava: true,
      description:
        'GRAVA em nome do Jean e ABRE uma atividade na Mikoshi: ela começa a rodar e a gastar na hora. Use quando o Jean pedir a atividade (ele pode dizer "gere a SPEC": o que você escreve é o PEDIDO; a SPEC é da PO de dentro da atividade, que pergunta o que faltar pelos cartões). Na mesma fala, escreva o pedido inteiro para ele ler e chame a ferramenta: o cartão de permissão é o botão "Iniciar atividade" dele. `pedido`: a primeira linha é um título curto (vira o nome da atividade); depois, o que ele quer e por quê, nas palavras dele; o que vocês levantaram nesta conversa (onde fica, o que já existe, um exemplo); o card do Azure pelo código e nome, se houver, com o que dele importa (consultar_card); as decisões que ele já tomou e o que fica de fora. Não escreva critérios de aceite, fases nem o como: isso é da PO e da Arquiteta. Nunca comece com /exec-spec. `projeto` é o da pasta desta sessão. Uma atividade por projeto de cada vez: com a Arquiteta ocupada nele, a plataforma recusa. Depois acompanhe com ver_atividade e esperando_voce; os oks (SPEC, plano, merge) continuam nos cartões da web.',
      inputSchema: {
        type: 'object',
        properties: {
          projeto: {
            type: 'string',
            description: 'Apelido do projeto (ex.: rein, dkt): o da pasta desta sessão.'
          },
          pedido: {
            type: 'string',
            description: `O pedido da atividade, de ${MIN_PEDIDO_DA_ATIVIDADE} a ${MAX_PEDIDO_DA_ATIVIDADE} caracteres, com o título na primeira linha.`
          },
          confirmar_outro_projeto: {
            type: 'boolean',
            description:
              'Só `true` quando o Jean confirmou nesta conversa que a atividade é de OUTRO projeto, que não o da pasta desta sessão.'
          }
        },
        required: ['projeto', 'pedido'],
        additionalProperties: false
      },
      async executar({ projeto, pedido, confirmar_outro_projeto: outroProjeto } = {}) {
        const apelido = exigirProjeto(casa, projeto)
        if (!ehTexto(pedido) || !pedido.trim()) throw new Error('pedido: não pode ficar vazio')
        const texto = pedido.trim()
        if (/^\/exec-(spec|plan)\b/i.test(texto))
          throw new Error(
            'pedido: não comece com /exec-spec nem /exec-plan. A conversa manda o PEDIDO; quem escreve a SPEC é a PO de dentro da atividade (decisão do Jean, 02/12). Tire a linha do comando e mande o pedido em texto. Nada foi aberto.'
          )
        if (texto.length < MIN_PEDIDO_DA_ATIVIDADE)
          throw new Error(
            `pedido: curto demais (${texto.length} caracteres; o mínimo é ${MIN_PEDIDO_DA_ATIVIDADE}). Diga o que o Jean quer e por quê, com o título na primeira linha. Nada foi aberto.`
          )
        if (texto.length > MAX_PEDIDO_DA_ATIVIDADE)
          throw new Error(
            `pedido: passa do limite de ${MAX_PEDIDO_DA_ATIVIDADE} caracteres (tem ${texto.length}). O pedido diz o que e por quê; o detalhe a PO e a Arquiteta leem no código. Nada foi aberto.`
          )
        // Atividade aberta no projeto errado roda e gasta no repositório errado: a pasta da sessão diz qual é o projeto dela.
        const daSessao = projetoDaSessao()
        if (daSessao && daSessao !== apelido && outroProjeto !== true)
          throw new Error(
            `Esta sessão roda na pasta do projeto ${daSessao} e o pedido é para ${apelido}. Nada foi aberto. Se é mesmo em ${apelido}, confirme com o Jean e chame de novo com confirmar_outro_projeto: true.`
          )
        const chave = lerChave()
        if (!chave)
          throw new Error(
            `A conversa ainda não está liberada para abrir atividade, e nada foi aberto. Quem libera é o Jean, uma vez, no terminal dele: \`${COMANDO_DA_CHAVE}\` (pede um "sim" digitado). Enquanto isso, ele pode abrir pela web, em Nova atividade, com este mesmo pedido.`
          )
        const controle = new AbortController()
        const prazo = setTimeout(() => controle.abort(), ESPERA_DA_WEB_MS)
        let resposta
        try {
          resposta = await rede(`${ENDERECO_DA_WEB}/api/projetos/${apelido}/atividades`, {
            method: 'POST',
            // Sem Origin: a web aceita o pedido local que traz a chave (é o mesmo que ela exige do navegador).
            headers: { 'content-type': 'application/json', 'x-mikoshi-chave': chave },
            body: JSON.stringify({ pedido: texto }),
            signal: controle.signal
          })
        } catch (e) {
          const porque =
            e?.name === 'AbortError'
              ? `sem resposta em ${ESPERA_DA_WEB_MS / 1000} s`
              : String(e?.message ?? e)
          // Sem resposta não dá para saber se abriu: mandar de novo às cegas poderia abrir duas.
          throw new Error(
            `A web da Mikoshi não respondeu (${porque.split(chave).join('***')}). NÃO chame de novo sem conferir: veja com listar_atividades se a atividade nasceu, e avise o Jean.`
          )
        } finally {
          clearTimeout(prazo)
        }
        let corpo = null
        try {
          corpo = await resposta.json()
        } catch {
          // resposta sem JSON: vale o status
        }
        if (resposta.status === 401)
          throw new Error(
            `A plataforma recusou a chave da conversa (não liberada, ou revogada), e nada foi aberto. Quem libera é o Jean, no terminal dele: \`${COMANDO_DA_CHAVE}\`.`
          )
        if (!resposta.ok || corpo?.ok !== true) {
          const mensagem =
            ehTexto(corpo?.mensagem) && corpo.mensagem
              ? corpo.mensagem
              : `a web respondeu ${resposta.status}`
          throw new Error(`A plataforma não abriu a atividade: ${mensagem} Nada foi aberto.`)
        }
        if (corpo.onboarding === true) {
          return {
            iniciada: false,
            projeto: apelido,
            naFila: true,
            oQueAconteceAgora:
              'Este projeto ainda não tem a documentação (.IA): a plataforma abriu primeiro a atividade de onboarding, e o pedido ficou na fila para rodar depois dela. Acompanhe com listar_atividades e esperando_voce.'
          }
        }
        return soOQueTemNaResposta({
          iniciada: true,
          projeto: apelido,
          atividade: ehTexto(corpo.slug) ? corpo.slug : undefined,
          titulo: texto.split('\n')[0].slice(0, 120),
          autor: 'jean',
          via: VIA,
          oQueAconteceAgora:
            'A atividade está aberta e a Arquiteta já subiu. A PO lê o pedido e escreve a SPEC, ou pergunta o que faltar; o primeiro cartão para o Jean aparece na web da Mikoshi. Acompanhe com ver_atividade e esperando_voce, e diga a ele quando houver cartão.'
        })
      }
    },
    {
      name: 'responder_po',
      grava: true,
      description:
        'GRAVA em nome do Jean. Responde às perguntas (ou à proposta de divisão) que a PO deixou numa task parada em "espera você": registra a resposta como comentário do Jean e devolve a task à fila da PO, que roda de novo sozinha e lê a resposta. `resposta` é o que o Jean disse nesta conversa, nas palavras dele, cobrindo cada pergunta (para a divisão: "sim" ou o ajuste). Só chame depois de ele dar a resposta; nunca responda por ele. Leia a task com ver_task antes. Não serve para cartão de atividade (SPEC, plano, merge): esse se responde na web.',
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'Apelido do projeto (ex.: rein).' },
          id: { type: 'string', description: 'Id da task que espera a resposta (ex.: T3).' },
          resposta: {
            type: 'string',
            description: `A resposta do Jean, nas palavras dele, de 1 a ${MAX_TEXTO} caracteres.`
          }
        },
        required: ['projeto', 'id', 'resposta'],
        additionalProperties: false
      },
      executar({ projeto, id, resposta } = {}) {
        const apelido = exigirProjeto(casa, projeto)
        const base = { home: casa, apelido, id: exigirId(id) }
        const texto = exigirTexto(resposta, 'resposta')
        const lida = lerTask(base)
        if (!lida.ok) throw new Error(`${lida.erro}.${dicaDeCard(casa, apelido, id)}`)
        const task = lida.task
        const exibido = statusAtual(task, { home: casa })
        // A mesma regra da web (`responderAPo`): só a task parada NA PO. O "espera você" que vem de uma atividade
        // correndo é um cartão da Arquiteta, e responder a PO ali devolveria à fila uma task que está executando.
        const correndo = atividadeCorrendo(casa, task)
        if (correndo && exibido === 'espera-voce') {
          throw new Error(
            `A task ${id} tem a atividade ${correndo} correndo: o que ela espera do Jean é um cartão da atividade (ok de SPEC, plano ou merge), não perguntas da PO. Esse cartão se responde na web da Mikoshi.`
          )
        }
        if (task.status !== 'espera-voce' || exibido !== 'espera-voce' || correndo) {
          throw new Error(
            `A task ${id} não está esperando resposta à PO: o status dela é "${exibido}". responder_po só vale para task em "espera você" com perguntas da PO; para deixar um comentário, use comentar_task.`
          )
        }
        const comentou = comentar({ ...base, de: 'jean', texto, via: VIA })
        if (!comentou.ok) throw new Error(`não gravei a resposta: ${comentou.erro}`)
        const voltou = mudarStatus({ ...base, para: 'nova' })
        if (!voltou.ok) {
          // O comentário já está no disco: dizer isso evita a resposta gravada duas vezes e a PO lendo as duas.
          throw new Error(
            `A resposta ficou registrada como comentário do Jean, mas a task não voltou a "nova" (${voltou.erro}). NÃO envie a resposta de novo; avise o Jean para devolver a task à PO pela web.`
          )
        }
        return {
          gravado: true,
          projeto: apelido,
          id,
          autor: 'jean',
          via: VIA,
          resposta: texto,
          status: 'nova',
          oQueAconteceAgora:
            'A PO pega a task de novo sozinha (a fila roda de poucos em poucos minutos) e lê esta resposta: a task vai a "aberta" com a SPEC, ou volta a "espera você" se sobrar dúvida. Confira depois com ver_task.',
          ...refazerIndice({ home: casa, apelido })
        }
      }
    },
    {
      name: 'comentar_task',
      grava: true,
      description:
        'GRAVA um comentário numa task. Com `autor: "jean"` (o padrão) é o que o Jean disse nesta conversa, nas palavras dele; com `autor: "chat"` é uma nota SUA (uma análise, um achado, um resumo do que foi combinado), que nunca é atribuída a ele. Não muda o status nem acorda a PO: para responder às perguntas dela use responder_po.',
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'Apelido do projeto (ex.: rein).' },
          id: {
            type: 'string',
            description: 'Id da task (ex.: T3, P4). Card do Azure não é task.'
          },
          texto: { type: 'string', description: `O comentário, de 1 a ${MAX_TEXTO} caracteres.` },
          autor: {
            type: 'string',
            enum: ['jean', 'chat'],
            description: '"jean": palavras do Jean (padrão). "chat": nota sua, do assistente.'
          }
        },
        required: ['projeto', 'id', 'texto'],
        additionalProperties: false
      },
      executar({ projeto, id, texto, autor = 'jean' } = {}) {
        const apelido = exigirProjeto(casa, projeto)
        const base = { home: casa, apelido, id: exigirId(id) }
        if (autor !== 'jean' && autor !== 'chat')
          throw new Error(
            `autor inválido: ${JSON.stringify(autor)}. Use "jean" (palavras do Jean) ou "chat" (nota sua)`
          )
        const corpo = exigirTexto(texto, 'texto')
        const comentou = comentar({ ...base, de: autor, texto: corpo, via: VIA })
        if (!comentou.ok)
          throw new Error(
            `não gravei o comentário: ${comentou.erro}.${dicaDeCard(casa, apelido, id)}`
          )
        return {
          gravado: true,
          projeto: apelido,
          id,
          autor,
          via: VIA,
          texto: corpo,
          status: statusAtual(comentou.task, { home: casa }),
          ...refazerIndice({ home: casa, apelido })
        }
      }
    },
    {
      // 02/12 (DKT): projeto sem Azure não ganha task sozinho, e o Jean registra as dele "à mão". Pela conversa, é esta
      // ferramenta. A origem é `jean`, como na tela ("quem usa a tela é o dono"), com a marca de por onde chegou.
      name: 'registrar_task',
      grava: true,
      description:
        'GRAVA em nome do Jean. Registra uma task nova num projeto: o que o Jean pediu nesta conversa para registrar. `titulo` é uma linha com o que fazer; `pedido` (opcional) é o pedido dele inteiro, nas palavras dele, com o que ele contou do contexto (onde aparece, um exemplo, o número do chamado). A task fica registrada em "nova", para depois; a PO das tasks só a pega se estiver ligada (desde 02/12 está desligada). Não abre atividade: para executar agora, o caminho é iniciar_atividade. Só chame quando ele pedir para registrar; achado ou ideia sua não vira task por conta própria. Antes, confira com listar_tasks se já não existe uma task aberta para o mesmo assunto.',
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'Apelido do projeto (ex.: dkt, rein).' },
          titulo: {
            type: 'string',
            description: `O que fazer, numa linha só, de 1 a ${MAX_TITULO} caracteres.`
          },
          pedido: {
            type: 'string',
            description: `O pedido do Jean, nas palavras dele, com até ${MAX_PEDIDO} caracteres. Deixe de fora se ele só deu o título.`
          },
          pai: {
            type: 'string',
            description: 'Id da task-mãe, quando o Jean pediu uma subtarefa (ex.: T3, 22143).'
          }
        },
        required: ['projeto', 'titulo'],
        additionalProperties: false
      },
      executar({ projeto, titulo, pedido, pai } = {}) {
        const apelido = exigirProjeto(casa, projeto)
        const base = { home: casa, apelido }
        if (!ehTexto(titulo) || !titulo.trim()) throw new Error('titulo: não pode ficar vazio')
        const linha = titulo.trim()
        if (pedido !== undefined && !ehTexto(pedido)) throw new Error('pedido: tem de ser texto')
        // Pedido em branco é pedido que não veio: a task nasce só com o título, como na tela.
        const corpo = pedido?.trim() ? pedido.trim() : undefined
        const mae = pai === undefined ? undefined : exigirId(pai)
        // A conversa pode repetir a chamada (o cartão demorou, o modelo tentou de novo): duas tasks iguais abertas
        // fariam a PO escrever duas SPECs. A tela não tem esta guarda porque lá o Jean vê a lista ao criar.
        const existentes = listarTasks(base)
        if (!existentes.ok)
          throw new Error(`não consegui ler as tasks de ${apelido}: ${existentes.erro}`)
        const igual = (t) => t.replace(/\s+/g, ' ').trim().toLowerCase()
        const repetida = existentes.tasks.find(
          (t) => !['finalizada', 'cancelada'].includes(t.status) && igual(t.titulo) === igual(linha)
        )
        if (repetida) {
          throw new Error(
            `Já existe uma task aberta com este título em ${apelido}: ${repetida.id} (status "${statusAtual(repetida, { home: casa })}"). Não gravei outra. Se é o mesmo assunto, use comentar_task nela; se é outro, mude o título.`
          )
        }
        const criada = criarTask({
          ...base,
          titulo: linha,
          ...(corpo !== undefined ? { pedido: corpo } : {}),
          origem: { tipo: 'jean' },
          ...(mae !== undefined ? { pai: mae } : {}),
          via: VIA
        })
        if (!criada.ok) throw new Error(`não gravei a task: ${criada.erro}`)
        return {
          gravado: true,
          projeto: apelido,
          id: criada.task.id,
          titulo: criada.task.titulo,
          ...(corpo !== undefined ? { pedido: corpo } : {}),
          ...(criada.task.pai ? { pai: criada.task.pai } : {}),
          autor: 'jean',
          via: VIA,
          status: criada.task.status,
          oQueAconteceAgora: existsSync(join(casa, 'mikoshi-ponte', 'po-das-tasks.ligada'))
            ? 'A task está em "nova". A PO das tasks está ligada e a pega sozinha (a fila roda de poucos em poucos minutos): a task vai a "aberta" com a SPEC, ou a "espera você" se sobrar pergunta. Confira depois com ver_task.'
            : 'A task está registrada, em "nova", e fica parada: a PO das tasks está desligada (decisão do Jean, 02/12). Quando ele quiser executá-la, escreva o pedido e use iniciar_atividade.',
          ...refazerIndice({ home: casa, apelido })
        }
      }
    }
  ]
}
