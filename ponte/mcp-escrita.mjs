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
// - Nada aqui abre atividade nem responde cartão de atividade. Registrar uma task (02/12) não abre atividade: ela
//   nasce em "nova", para a PO, e quem abre a atividade continua sendo o Jean, na web.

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
import { dicaDeCard, exigirProjeto, lerAtividade, situacaoDe } from './mcp-leitura.mjs'

/** A marca de por onde a gravação chegou (ver `comentar` em tasks.mjs). */
const VIA = 'claude-code'
// O mesmo teto do comentário no módulo das tasks e da resposta na web (`responderAPo`): acima disso ele recusa.
const MAX_TEXTO = 2000

/** O que vale para as ferramentas que gravam; vai ao modelo junto com as instruções de leitura. */
export const INSTRUCOES_DA_ESCRITA = [
  'As ferramentas responder_po, comentar_task e registrar_task GRAVAM na plataforma, e o cliente pede o ok do Jean num cartão de permissão a cada chamada: esse cartão é o ok dele, não peça para liberar sem cartão.',
  // O cartão é do cliente: não se sabe se o do celular mostra a entrada inteira. O texto na conversa é o que
  // o Jean confere de certeza, e não custa uma ida e volta a mais (vai na mesma fala da chamada).
  'Na mesma fala em que chamar uma delas, escreva antes o texto exato que vai gravar, para o Jean conferir mesmo que o cartão não o mostre inteiro.',
  'Só grave como do Jean o que ele disse nesta conversa, nas palavras dele. Uma nota sua (análise, achado) vai com autor "chat". Nunca responda à PO por ele nem complete o que ele não disse: pergunte.',
  'Antes de responder à PO, leia a task (ver_task) e confira com o Jean a resposta de cada pergunta.',
  'Só registre task quando o Jean pedir para registrar, com o título e o pedido nas palavras dele. Achado ou ideia sua não vira task por conta própria: diga a ele e deixe que ele peça.'
].join('\n')

const ehTexto = (v) => typeof v === 'string'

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

/** As ferramentas que gravam, sobre a mesma casa da plataforma que as de leitura. */
export function ferramentasDeEscrita({ casa }) {
  if (!ehTexto(casa) || !casa) throw new Error('ferramentasDeEscrita: falta a casa da plataforma')

  return [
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
        'GRAVA em nome do Jean. Registra uma task nova num projeto: o que o Jean pediu nesta conversa para registrar. `titulo` é uma linha com o que fazer; `pedido` (opcional) é o pedido dele inteiro, nas palavras dele, com o que ele contou do contexto (onde aparece, um exemplo, o número do chamado). A task nasce em "nova" e a PO a pega sozinha para escrever a SPEC ou perguntar. Não abre atividade: isso continua sendo do Jean, na web. Só chame quando ele pedir para registrar; achado ou ideia sua não vira task por conta própria. Antes, confira com listar_tasks se já não existe uma task aberta para o mesmo assunto.',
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
          oQueAconteceAgora:
            'A task está em "nova". Com a PO ligada, ela pega a task sozinha (a fila roda de poucos em poucos minutos): a task vai a "aberta" com a SPEC, ou a "espera você" se sobrar pergunta. Abrir a atividade continua sendo do Jean, na web. Confira depois com ver_task.',
          ...refazerIndice({ home: casa, apelido })
        }
      }
    }
  ]
}
