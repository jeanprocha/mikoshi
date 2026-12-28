#!/usr/bin/env node
// Registrar uma PENDÊNCIA (P<n>) pela linha de comando, sem cartão (28/12/2026).
//
// Por quê existe: o dono decidiu que o problema ou a melhoria que uma sessão "por conta" encontra no meio de um card vira pendência da plataforma
// na hora, "não preciso aprovar". Medido em nove sessões: nenhuma registrou nada, porque o único caminho (`Registrar_Task`) abre cartão. Aquela
// ferramenta NÃO mudou: no chat da plataforma ela segue pedindo o ok.
//
// A pendência é criada pelo mesmo `criarTask` das demais. A origem é `chat`, que já é a das conversas do Claude Code (o mesmo `por: 'chat'` do
// registro de trabalho); o que distingue a sessão por conta é a marca `via: por-conta` no histórico, a nota da origem e o começo do texto.
//
//   node registrar-pendencia.mjs [--home <pasta>]   (um objeto JSON no stdin: projeto, card?, titulo, texto, nivel?)
// Uma linha JSON no stdout; saída 0 se gravou (ou se já existia), 2 se não.
import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { exigirProjeto, indiceDosCards } from './mcp-leitura.mjs'
import {
  MAX_PEDIDO,
  MAX_TITULO,
  ativarSeVazio,
  criarTask,
  listarTasks,
  reindexar,
  tasksAtivas
} from './tasks.mjs'
import { cardDoTrabalho } from './trabalhos-rapidos.mjs'

export const VIA_POR_CONTA = 'por-conta'
export const MIN_TEXTO = 40
export const NIVEIS = ['importante', 'normal']
// O modelo da task não tem campo de nível, e a lista (tela, `listar_tasks`, `pendencia.md`) mostra o título: é nele que o "importante" aparece.
export const MARCA_DE_IMPORTANTE = '[importante] '
const CHAVES = ['projeto', 'card', 'titulo', 'texto', 'nivel']

const NADA = 'Nada foi gravado.'
const recusa = (erro) => ({
  ok: false,
  erro: erro.includes(NADA) ? erro : `${erro.replace(/\.$/, '')}. ${NADA}`
})
const ehTexto = (v) => typeof v === 'string'

// Para comparar título: caixa, espaços e a marca de nível não fazem outra pendência.
const chaveDoTitulo = (t) => {
  const limpo = t.replace(/\s+/g, ' ').trim().toLowerCase()
  return limpo.startsWith(MARCA_DE_IMPORTANTE) ? limpo.slice(MARCA_DE_IMPORTANTE.length) : limpo
}

const saida = (task, card, repetida) => ({
  ok: true,
  id: task.id,
  titulo: task.titulo,
  card: card ?? null,
  nivel: task.titulo.startsWith(MARCA_DE_IMPORTANTE) ? 'importante' : 'normal',
  repetida
})

/**
 * O miolo comum (linha de comando e revisão da documentação): a pendência ABERTA de mesmo título, ou a nova por `criarTask`, com o índice refeito.
 * `{ ok, task, repetida, aviso? }` ou `{ ok: false, erro }`.
 */
export function gravarPendencia({
  home,
  apelido,
  titulo,
  pedido,
  origem,
  via,
  agora = new Date()
}) {
  const base = { home, apelido }
  const existentes = listarTasks(base)
  if (!existentes.ok)
    return { ok: false, erro: `não consegui ler as pendências de ${apelido}: ${existentes.erro}` }
  const repetida = existentes.tasks.find(
    (t) => t.status === 'pendencia' && chaveDoTitulo(t.titulo) === chaveDoTitulo(titulo)
  )
  if (repetida) return { ok: true, task: repetida, repetida: true }
  const criada = criarTask({ ...base, titulo, pedido, origem, pendencia: true, via, agora })
  if (!criada.ok) return { ok: false, erro: criada.erro }
  // A pendência JÁ está gravada: índice que falha vira aviso, nunca "nada foi gravado".
  const indice = tasksAtivas(base) ? reindexar(base) : ativarSeVazio(base)
  const aviso = !indice.ok ? indice.erro : indice.ativou === false ? indice.porque : undefined
  return { ok: true, task: criada.task, repetida: false, ...(aviso ? { aviso } : {}) }
}

/** Cria a pendência (ou devolve a aberta de mesmo título). Nunca lança. `agora` só a suíte troca. */
export function registrarPendencia({ home, entrada, agora = new Date() } = {}) {
  try {
    if (entrada === null || typeof entrada !== 'object' || Array.isArray(entrada))
      return recusa('a entrada tem de ser um objeto JSON')
    const estranhas = Object.keys(entrada).filter((k) => !CHAVES.includes(k))
    if (estranhas.length)
      return recusa(
        `chave desconhecida: ${estranhas.join(', ')}. As que valem: ${CHAVES.join(', ')}`
      )
    const apelido = exigirProjeto(home, entrada.projeto)
    // O que liga a pendência a alguém daqui a um mês: o número do card do Azure ou o id de uma task QUE EXISTE (28/12/2026: projeto sem
    // Azure só tem a task para isso). Sem nenhum dos dois, só no projeto sem cards guardados: onde há card, ele continua obrigatório.
    const card = cardDoTrabalho(entrada.card)
    const ehCard = card !== undefined && /^\d{3,9}$/.test(card)
    if (card === undefined && indiceDosCards(home, apelido) !== null)
      return recusa('card: informe o número do card do Azure (de 3 a 9 dígitos)')
    if (card !== undefined && !ehCard) {
      const lidas = listarTasks({ home, apelido })
      if (!lidas.ok) return recusa(`não consegui ler as tasks de ${apelido}: ${lidas.erro}`)
      if (!lidas.tasks.some((t) => t.id === card))
        return recusa(
          `card: a task ${card} não existe neste projeto (informe o id de uma task que exista ou o número do card do Azure)`
        )
    }
    const rotulo = card === undefined ? '' : `${ehCard ? 'card' : 'task'} ${card}`
    const nivel = entrada.nivel ?? 'normal'
    if (!NIVEIS.includes(nivel))
      return recusa(`nivel: é "importante" ou "normal" (veio ${JSON.stringify(entrada.nivel)})`)
    if (!ehTexto(entrada.titulo) || !entrada.titulo.trim())
      return recusa('titulo: escreva numa linha o que é a pendência')
    if (/[\r\n]/.test(entrada.titulo.trim()))
      return recusa('titulo: tem de ser uma linha só, sem quebra')
    const semMarca = entrada.titulo.trim().replace(/^\[importante\]\s*/i, '')
    const titulo = `${nivel === 'importante' ? MARCA_DE_IMPORTANTE : ''}${semMarca}`
    if (!semMarca) return recusa('titulo: escreva numa linha o que é a pendência')
    if (titulo.length > MAX_TITULO)
      return recusa(
        `titulo: passa do limite de ${MAX_TITULO} caracteres (tem ${titulo.length}${nivel === 'importante' ? `, contando a marca "${MARCA_DE_IMPORTANTE.trim()}"` : ''})`
      )
    const texto = ehTexto(entrada.texto) ? entrada.texto.trim() : ''
    if (texto.length < MIN_TEXTO)
      return recusa(
        `texto: diga o que foi visto, onde, por que importa e o que fazer, com pelo menos ${MIN_TEXTO} caracteres (tem ${texto.length})`
      )
    const data = new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    }).format(agora)
    const inicio = rotulo ? `${rotulo[0].toUpperCase()}${rotulo.slice(1)}. ` : ''
    const pedido = `${inicio}Registrada por uma sessão por conta em ${data}.\n\n${texto}`
    if (pedido.length > MAX_PEDIDO)
      return recusa(
        `texto: passa do limite de ${MAX_PEDIDO - (pedido.length - texto.length)} caracteres (tem ${texto.length})`
      )

    const g = gravarPendencia({
      home,
      apelido,
      titulo,
      pedido,
      // A nota é o que a tela e o `pendencia.md` mostram no lugar da data: leva o card ou a task, quando há, e a data.
      origem: {
        tipo: 'chat',
        ...(card === undefined ? {} : { ref: card }),
        nota: `${rotulo ? `${rotulo}, ` : ''}por conta, ${data}`
      },
      via: VIA_POR_CONTA,
      agora
    })
    if (!g.ok) return recusa(g.erro)
    return { ...saida(g.task, card, g.repetida), ...(g.aviso ? { avisoDoIndice: g.aviso } : {}) }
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
      `argumento inválido: ${argv.join(' ')} (só --home <pasta>; a pendência vai no stdin)`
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
    return recusa('a entrada não é JSON válido: mande um objeto JSON pelo stdin')
  }
  return registrarPendencia({ home, entrada })
}

const rodandoDireto = () => {
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
  } catch {
    return false
  }
}
if (rodandoDireto()) {
  const resposta = await linhaDeComando(process.argv.slice(2))
  process.stdout.write(`${JSON.stringify(resposta)}\n`)
  process.exitCode = resposta.ok ? 0 : 2
}
