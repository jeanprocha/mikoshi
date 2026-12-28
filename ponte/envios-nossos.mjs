#!/usr/bin/env node
// O registro, por projeto, dos commits que NÓS enviamos para a base FORA de atividade (28/12/2026): a sessão do Claude Code que fez a tarefa
// "por conta" e deu o push.
//
// Por quê existe: a passada de documentação só sabe que uma mudança é nossa pela atividade. Sem atividade, o commit passava por trabalho de outra
// equipe, que só corrige o que ficou falso e nunca vira página nova: a regra nova não era documentada (medido: 0 de 8 pontos).
//
// O arquivo é `<casa>/tasks/<apelido>/documentacao/envios-nossos.jsonl`, só de acréscimo, uma linha por envio:
//   { em, repositorio, commit, card: '22685' | 'T3' | null, origem: 'por-conta' }
// `card` é o número do card do Azure ou o id de uma task (projeto sem Azure).
// Nada aqui lança: a leitura pula linha estragada (a passada não pode cair por causa dela) e a escrita devolve `{ ok: false, erro }`.
//
// Arquivo solto da ponte: só importa o Node e `trabalhos-rapidos.mjs`, que também só importa o Node (quem chama a linha de comando não pode
// arrastar a passada nem o SDK).
//
//   node envios-nossos.mjs declarar --projeto <apelido> --repositorio <Nome> --commit <sha> [--commit <sha>...] [--card <N|T3>] [--home <pasta>]
//   node envios-nossos.mjs listar --projeto <apelido> [--home <pasta>]
// `--commit` se repete porque um envio leva todos os commits que subiram, não só o último; se um for inválido, nada é gravado.
// Uma linha JSON no stdout; saída 0 se deu certo, 2 se não.
import { appendFileSync, mkdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ID_RE } from './trabalhos-rapidos.mjs'

export const APELIDO_RE = /^[a-z0-9][a-z0-9-]{0,39}$/
const REPOSITORIO_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/
const COMMIT_RE = /^[0-9a-f]{7,40}$/
const CARD_RE = /^[1-9]\d{2,8}$/
// O número do card ou o id de task, o mesmo que o registro do trabalho aceita.
const ehCard = (v) => CARD_RE.test(v) || ID_RE.test(v)

export const NOME_DOS_ENVIOS = 'envios-nossos.jsonl'

const ehTexto = (v) => typeof v === 'string'

export const arquivoDosEnvios = (home, apelido) =>
  join(home, 'tasks', apelido, 'documentacao', NOME_DOS_ENVIOS)

const lerBruto = (arquivo) => {
  try {
    return readFileSync(arquivo, 'utf8')
  } catch {
    return ''
  }
}

/**
 * Os envios de um projeto, na ordem em que foram declarados. Linha estragada é pulada e o par (repositório, commit) repetido vale uma vez só (duas
 * sessões podem declarar o mesmo ao mesmo tempo). Arquivo ausente ou apelido torto é lista vazia. Nunca lança.
 */
export function lerEnvios({ home, apelido } = {}) {
  try {
    if (!ehTexto(apelido) || !APELIDO_RE.test(apelido)) return []
    const porPar = new Map()
    for (const linha of lerBruto(arquivoDosEnvios(home, apelido)).split('\n')) {
      if (!linha.trim()) continue
      let e
      try {
        e = JSON.parse(linha)
      } catch {
        continue
      }
      if (!ehTexto(e?.repositorio) || !REPOSITORIO_RE.test(e.repositorio)) continue
      // O sha vai para a linha de comando do git na passada: só hexadecimal passa.
      if (!ehTexto(e.commit) || !COMMIT_RE.test(e.commit)) continue
      const par = `${e.repositorio} ${e.commit}`
      if (porPar.has(par)) continue
      porPar.set(par, { ...e, card: ehTexto(e.card) && ehCard(e.card) ? e.card : null })
    }
    return [...porPar.values()]
  } catch {
    return []
  }
}

/** Um commit só: o mesmo que `declararEnvios` com uma lista de um. */
export function declararEnvio({ commit, ...resto } = {}) {
  return declararEnvios({ ...resto, commits: [commit] })
}

/**
 * Valida TODOS os commits antes de gravar qualquer um (envio pela metade deixaria parte dele como de outra equipe) e acrescenta os que faltam.
 * Idempotente. `{ ok: true, declarado, declarados, arquivo }` ou `{ ok: false, erro }`. Nunca lança.
 */
export function declararEnvios({ home, apelido, repositorio, commits, card, agora } = {}) {
  const recusa = (texto) => ({ ok: false, erro: `${texto} Nada foi gravado.` })
  if (!ehTexto(apelido) || !APELIDO_RE.test(apelido))
    return recusa(`projeto inválido: ${JSON.stringify(apelido ?? null)}.`)
  if (!ehTexto(repositorio) || !REPOSITORIO_RE.test(repositorio))
    return recusa(
      `repositório inválido: ${JSON.stringify(repositorio ?? null)} (é o nome dele no projeto, sem caminho).`
    )
  const lista = Array.isArray(commits) && commits.length ? commits : [undefined]
  const shas = []
  for (const commit of lista) {
    const sha = ehTexto(commit) ? commit.toLowerCase() : ''
    if (!COMMIT_RE.test(sha))
      return recusa(
        `commit inválido: ${JSON.stringify(commit ?? null)} (é o sha, de 7 a 40 caracteres hexadecimais).`
      )
    if (!shas.includes(sha)) shas.push(sha)
  }
  const semCard = card === undefined || card === null || card === ''
  const numero = semCard ? null : String(card)
  if (!semCard && !ehCard(numero))
    return recusa(
      `card inválido: ${JSON.stringify(card)} (é o número do card do Azure, de 3 a 9 dígitos, o id de uma task como T3, ou fica de fora).`
    )
  try {
    // Sem a pasta, o apelido está errado: criar aqui deixaria o envio num projeto que passada nenhuma lê.
    let pasta = null
    try {
      pasta = statSync(join(home, 'tasks', apelido))
    } catch {
      /* não existe */
    }
    if (!pasta?.isDirectory())
      return recusa(`projeto desconhecido: ${apelido} (não existe a pasta dele em tasks/).`)
    const arquivo = arquivoDosEnvios(home, apelido)
    const ja = new Set(
      lerEnvios({ home, apelido })
        .filter((e) => e.repositorio === repositorio)
        .map((e) => e.commit)
    )
    const novos = shas.filter((sha) => !ja.has(sha))
    if (!novos.length) return { ok: true, declarado: false, declarados: 0, arquivo }
    mkdirSync(dirname(arquivo), { recursive: true })
    const antes = lerBruto(arquivo)
    const em = (
      typeof agora === 'function' ? agora() : agora instanceof Date ? agora : new Date()
    ).toISOString()
    const linhas = novos
      .map(
        (commit) =>
          `${JSON.stringify({ em, repositorio, commit, card: numero, origem: 'por-conta' })}\n`
      )
      .join('')
    // Linha cortada no meio (processo que morreu) não pode engolir a nova.
    appendFileSync(arquivo, `${antes && !antes.endsWith('\n') ? '\n' : ''}${linhas}`, 'utf8')
    return { ok: true, declarado: true, declarados: novos.length, arquivo }
  } catch (e) {
    return { ok: false, erro: `não consegui gravar o envio: ${e?.message ?? e}` }
  }
}

function linhaDeComando(argv) {
  const [comando, ...resto] = argv
  const aceitas = {
    declarar: ['projeto', 'repositorio', 'commit', 'card', 'home'],
    listar: ['projeto', 'home']
  }[comando]
  if (!aceitas) return { ok: false, erro: 'comando desconhecido: use "declarar" ou "listar".' }
  const opcoes = {}
  const commits = []
  for (let i = 0; i < resto.length; i += 2) {
    const nome = resto[i].startsWith('--') ? resto[i].slice(2) : ''
    const valor = resto[i + 1]
    // Opção torta se recusa: um `--crad` calado gravaria o envio sem o card.
    if (!aceitas.includes(nome) || valor === undefined || valor.startsWith('--'))
      return { ok: false, erro: `argumento inválido ou sem valor: ${resto[i]}. Nada foi gravado.` }
    if (nome === 'commit') commits.push(valor)
    // Só o commit se repete: de duas vezes `--card` ou `--projeto`, escolher uma calado gravaria no lugar errado.
    else if (Object.hasOwn(opcoes, nome))
      return { ok: false, erro: `--${nome} repetido (só --commit se repete). Nada foi gravado.` }
    else opcoes[nome] = valor
  }
  const home = opcoes.home ?? homedir()
  const apelido = opcoes.projeto
  if (comando === 'declarar')
    return declararEnvios({
      home,
      apelido,
      repositorio: opcoes.repositorio,
      commits,
      card: opcoes.card
    })
  if (!ehTexto(apelido) || !APELIDO_RE.test(apelido))
    return { ok: false, erro: `projeto inválido: ${JSON.stringify(apelido ?? null)}.` }
  return {
    ok: true,
    arquivo: arquivoDosEnvios(home, apelido),
    envios: lerEnvios({ home, apelido })
  }
}

const rodandoDireto = () => {
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
  } catch {
    return false
  }
}
if (rodandoDireto()) {
  const saida = linhaDeComando(process.argv.slice(2))
  process.stdout.write(`${JSON.stringify(saida)}\n`)
  process.exitCode = saida.ok ? 0 : 2
}
