// O registro de TRABALHOS RÁPIDOS de cada projeto (24/12/2026): o resultado de uma tarefa pequena, verificação ou análise curta que o Jean
// pediu direto na conversa do Claude Code ("faz isso rapidinho"), com ou sem atividade rodando.
//
// Por quê existe: o resultado desse trabalho ficava só na memória da sessão que o fez. Outra sessão, uma sessão nova, as atividades e o
// documentador não sabiam que ele existiu, e a verificação era refeita (ou, pior, o que o trabalho deixou gravado no ambiente de teste ficava
// sem dono). Não é atividade nem task: é um registro DO PROJETO, num lugar que todos leem.
//
// O arquivo é `<casa>/tasks/<apelido>/trabalhos-rapidos.jsonl`, só de acréscimo, uma linha por registro:
//   { id: 'R12', em, por: 'chat', via, assunto, card?, conclusao, gravado?, documentar?: { fato, fonte, repositorio, pedido? } }
// - `id`: R1, R2... sequencial POR PROJETO, fácil de citar ("veja o R12"). Duas sessões registram ao mesmo tempo, então o número se dá debaixo de uma
//   trava exclusiva (uma pasta ao lado do arquivo, o mesmo padrão de `.dificuldades.trava`), nunca pela contagem de linhas: linha estragada não pode
//   fazer um número se repetir.
// - `documentar.pedido`: o slug do item que foi para a fila da documentação. Só se sabe DEPOIS de gravar (o id do registro é o id do item do pedido),
//   e o arquivo não se reescreve: entra uma segunda linha `{ id, em, tipo: 'pedido', pedido }`, que a leitura junta ao registro de mesmo id.
// - Registro errado se corrige com outro registro, nunca editando linha.
//
// Nada aqui lança na LEITURA: arquivo ausente é lista vazia e linha estragada é pulada (quem lê, lê de uma ferramenta de leitura e não pode cair
// por causa de uma linha ruim). Só a escrita lança, e com o texto pronto para a sessão.
//
// Arquivo solto da ponte: só importa o Node (a passada de documentação, que traz o SDK, e `tasks.mjs` NUNCA são importados daqui).

import { appendFileSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'

// Cópias fiéis de `APELIDO_RE` e `ID_RE` de `tasks.mjs` (24/12/2026). Repetidas de propósito: este módulo é importado por `card-na-abertura.mjs`, que
// roda na instância e na CLI da VPS e não pode arrastar o módulo das tasks (nem `memoria-do-projeto.mjs` e `chave-da-sessao.mjs`, que ele importa).
// A suíte `test:mcp` confere que o `source` e as `flags` continuam iguais.
export const APELIDO_RE = /^[a-z0-9][a-z0-9-]{0,39}$/
export const ID_RE = /^(?:[TP][1-9]\d{0,4}|[1-9]\d{2,8})(?:\.[1-9]\d{0,2})?$/

export const MIN_ASSUNTO = 10
export const MAX_ASSUNTO = 160
export const MIN_CONCLUSAO = 40
export const MAX_CONCLUSAO = 2000
export const MAX_GRAVADO = 1000
// O mesmo teto de texto de um item do pedido da passada (`MAXIMO_DO_TEXTO_DO_PEDIDO`, passada-de-documentacao.mjs). Repetido aqui porque importar
// a passada traz o SDK; a suíte confere que os dois números são o mesmo.
export const MAX_FATO = 1200
export const MAX_FONTE = 1200

export const NOME_DO_REGISTRO = 'trabalhos-rapidos.jsonl'
const NOME_DA_TRAVA = '.trabalhos-rapidos.trava'
// A trava é segurada por milissegundos. Velha (processo que morreu no meio) se quebra depressa, porque quem espera é uma sessão com o Jean olhando.
export const TRAVA_VELHA_MS = 15_000
export const ESPERA_DA_TRAVA_MS = 20_000
const PASSO_DA_TRAVA_MS = 15

const ehTexto = (v) => typeof v === 'string'
const ehObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

export const pastaDoProjeto = (home, apelido) => join(home, 'tasks', apelido)
export const caminhoDoRegistro = (home, apelido) => join(pastaDoProjeto(home, apelido), NOME_DO_REGISTRO)

function exigirApelido(apelido) {
  if (!ehTexto(apelido) || !APELIDO_RE.test(apelido)) throw new Error(`projeto inválido: ${JSON.stringify(apelido)}. Nada foi gravado.`)
  return apelido
}

/**
 * O `card` de um registro, como TEXTO: o número do card do Azure (3 a 9 dígitos; inteiro ou texto, com ou sem "#") ou o id de uma task (o mesmo
 * formato que as ferramentas de task aceitam: T3, P4, 22143.1). Ausente fica `undefined`; qualquer outra coisa lança. É texto porque o registro
 * serve aos dois e a comparação é sempre entre textos.
 */
export function cardDoTrabalho(card, { nada = 'Nada foi gravado.' } = {}) {
  if (card === undefined || card === null || card === '') return undefined
  const texto = typeof card === 'number' ? (Number.isInteger(card) ? String(card) : '') : ehTexto(card) ? card.trim().replace(/^#/, '') : ''
  if (!/^\d{3,9}$/.test(texto) && !ID_RE.test(texto))
    throw new Error(`card inválido (${JSON.stringify(card)}): é o número do card do Azure (de 3 a 9 dígitos), o id de uma task (T3, 22143.1) ou fica de fora. ${nada}`)
  return texto
}

/**
 * A `fonte` de um fato a documentar: `<Repositório>/<caminho do arquivo>`, com `:linha` (ou `:de-ate`) opcional no fim. O primeiro pedaço tem de ser
 * um repositório do projeto (`repositorios`; sem a lista, só a forma é conferida); o resto é um caminho RELATIVO ao repositório: sem "..", sem
 * começar por "/" ou "~", sem barra invertida. Não se confere aqui se o arquivo existe: quem confere é a passada, contra a base. Lança com o texto pronto.
 * `{ repositorio, caminho }`, o caminho com o `:linha` que veio (a passada o tira ao conferir).
 */
export function fonteDoTrabalho(fonte, repositorios) {
  const nada = 'Nada foi gravado.'
  const forma = '`fonte` é "<Repositório>/<caminho do arquivo>", por exemplo "Ctrle7Api/app/Services/X.php:42"'
  if (!ehTexto(fonte) || !fonte.trim()) throw new Error(`fonte: ${forma}. ${nada}`)
  const texto = fonte.trim()
  if (/[\r\n\0\\]/.test(texto) || texto.length > MAX_FONTE) throw new Error(`fonte: ${forma}, numa linha, sem barra invertida e com até ${MAX_FONTE} caracteres. ${nada}`)
  const barra = texto.indexOf('/')
  if (barra <= 0) throw new Error(`fonte: falta o caminho do arquivo depois do repositório. ${forma}. ${nada}`)
  const repositorio = texto.slice(0, barra)
  const caminho = texto.slice(barra + 1)
  if (Array.isArray(repositorios) && !repositorios.includes(repositorio))
    throw new Error(`fonte: "${repositorio}" não é um repositório deste projeto. Os que existem: ${repositorios.map((r) => `"${r}"`).join(', ') || '(nenhum)'}. ${nada}`)
  const semLinha = caminho.replace(/:\d+(-\d+)?$/, '')
  const pedacos = semLinha.split('/')
  if (!semLinha || caminho.startsWith('~') || pedacos.some((p) => p === '' || p === '.' || p === '..'))
    throw new Error(`fonte: o caminho "${caminho}" tem de ser relativo ao repositório, sem "..", sem "~" e sem começar ou terminar por "/". ${forma}. ${nada}`)
  return { repositorio, caminho }
}

const umaLinha = (t) => t.replace(/\s+/g, ' ').trim()

/**
 * Confere e normaliza o que a sessão mandou, ANTES de gravar qualquer coisa. Devolve o registro sem `id` e sem `em`
 * (`{ assunto, conclusao, card?, gravado?, documentar?: { fato, fonte, repositorio } }`) ou lança, e toda recusa termina em "Nada foi gravado.".
 * `repositorios`: os do projeto, para conferir o primeiro pedaço da `fonte`; `undefined` confere só a forma (a ferramenta usa isso para recusar
 * o que é barato antes de perguntar à web quais são os repositórios).
 */
export function validarTrabalho({ assunto, card, conclusao, documentar, fonte, gravado } = {}, { repositorios } = {}) {
  const nada = 'Nada foi gravado.'
  if (!ehTexto(assunto) || !assunto.trim()) throw new Error(`assunto: escreva numa linha o que foi o trabalho. ${nada}`)
  if (/[\r\n]/.test(assunto.trim())) throw new Error(`assunto: tem de ser uma linha só, sem quebra de linha (o que mais houver vai em \`conclusao\`). ${nada}`)
  const linha = umaLinha(assunto)
  if (linha.length < MIN_ASSUNTO || linha.length > MAX_ASSUNTO)
    throw new Error(`assunto: tem de ter de ${MIN_ASSUNTO} a ${MAX_ASSUNTO} caracteres (tem ${linha.length}). ${nada}`)
  if (!ehTexto(conclusao) || !conclusao.trim()) throw new Error(`conclusao: escreva o que foi feito, o que ficou provado e como. ${nada}`)
  const fim = conclusao.trim()
  if (fim.length < MIN_CONCLUSAO || fim.length > MAX_CONCLUSAO)
    throw new Error(`conclusao: tem de ter de ${MIN_CONCLUSAO} a ${MAX_CONCLUSAO} caracteres (tem ${fim.length}): o que foi feito, o que ficou provado e como. ${nada}`)
  let guardado
  if (gravado !== undefined && gravado !== null) {
    if (!ehTexto(gravado)) throw new Error(`gravado: tem de ser texto. ${nada}`)
    if (gravado.trim()) {
      guardado = gravado.trim()
      if (guardado.length > MAX_GRAVADO) throw new Error(`gravado: passa de ${MAX_GRAVADO} caracteres (tem ${guardado.length}). Diga só o que continua no ambiente. ${nada}`)
    }
  }
  const fato = documentar === undefined || documentar === null || (ehTexto(documentar) && !documentar.trim()) ? undefined : documentar
  const comFonte = fonte !== undefined && fonte !== null && !(ehTexto(fonte) && !fonte.trim())
  if (fato !== undefined && !ehTexto(fato)) throw new Error(`documentar: tem de ser texto, um fato só. ${nada}`)
  if (fato !== undefined && !comFonte) throw new Error(`documentar: sem \`fonte\` não vale. Diga o arquivo que prova o fato ("<Repositório>/<caminho>") ou tire o \`documentar\`. ${nada}`)
  if (fato === undefined && comFonte) throw new Error(`fonte: só vale junto com \`documentar\` (o fato que ela prova). Escreva o fato ou tire a \`fonte\`. ${nada}`)
  const cardTexto = cardDoTrabalho(card)
  const texto = {
    assunto: linha,
    conclusao: fim,
    ...(cardTexto !== undefined ? { card: cardTexto } : {}),
    ...(guardado !== undefined ? { gravado: guardado } : {})
  }
  if (fato === undefined) return texto
  const f = fato.trim()
  if (f.length > MAX_FATO) throw new Error(`documentar: passa de ${MAX_FATO} caracteres (tem ${f.length}). É UM fato só, curto. ${nada}`)
  const { repositorio } = fonteDoTrabalho(fonte, repositorios)
  return { ...texto, documentar: { fato: f, fonte: fonte.trim(), repositorio } }
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms))

/** Pega a trava do projeto (um `mkdir`, atômico). Espera quem a tem; velha demais é de um processo que morreu e se quebra. Devolve a função que a solta. */
async function pegarTrava(home, apelido, { velhaMs = TRAVA_VELHA_MS, esperaMs = ESPERA_DA_TRAVA_MS } = {}) {
  const pasta = pastaDoProjeto(home, apelido)
  mkdirSync(pasta, { recursive: true })
  const trava = join(pasta, NOME_DA_TRAVA)
  const limite = Date.now() + esperaMs
  for (;;) {
    try {
      mkdirSync(trava)
      return () => rmSync(trava, { recursive: true, force: true })
    } catch (e) {
      if (e?.code !== 'EEXIST') throw e
    }
    try {
      if (Date.now() - statSync(trava).mtimeMs > velhaMs) {
        rmSync(trava, { recursive: true, force: true })
        continue
      }
    } catch {
      continue // sumiu entre a checagem e a leitura: tenta de novo
    }
    if (Date.now() > limite) throw new Error('o registro de trabalhos rápidos está ocupado por outra sessão há mais de 20 s. Tente de novo em instantes. Nada foi gravado.')
    await esperar(PASSO_DA_TRAVA_MS)
  }
}

/** O maior número de id `R<n>` que o arquivo já viu, lido do TEXTO cru de cada linha (linha estragada que ainda mostre o id também conta). */
function maiorIdDoArquivo(arquivo) {
  let maior = 0
  let bruto = ''
  try {
    bruto = readFileSync(arquivo, 'utf8')
  } catch {
    return 0
  }
  for (const m of bruto.matchAll(/"id"\s*:\s*"R(\d+)"/g)) maior = Math.max(maior, Number(m[1]))
  return maior
}

/**
 * Grava um registro novo e devolve o que gravou (com `id` e `em`). Valida de novo (a ferramenta já validou, mas o módulo não confia em quem chama).
 * `agora` e as opções da trava só a suíte troca. Lança com o texto pronto.
 */
export async function registrarTrabalho({ home, apelido, via, repositorios, agora, trava: opcoesDaTrava, ...campos }) {
  exigirApelido(apelido)
  const v = validarTrabalho(campos, { repositorios })
  const soltar = await pegarTrava(home, apelido, opcoesDaTrava)
  try {
    const arquivo = caminhoDoRegistro(home, apelido)
    const id = `R${maiorIdDoArquivo(arquivo) + 1}`
    const em = (typeof agora === 'function' ? agora() : agora instanceof Date ? agora : new Date()).toISOString()
    // A ordem das chaves é a de leitura de quem abre o arquivo à mão.
    const registro = {
      id,
      em,
      por: 'chat',
      via: ehTexto(via) && via ? via : 'desconhecida',
      assunto: v.assunto,
      ...(v.card !== undefined ? { card: v.card } : {}),
      conclusao: v.conclusao,
      ...(v.gravado !== undefined ? { gravado: v.gravado } : {}),
      ...(v.documentar ? { documentar: v.documentar } : {})
    }
    appendFileSync(arquivo, `${JSON.stringify(registro)}\n`, 'utf8')
    return registro
  } finally {
    soltar()
  }
}

/** Anota, com uma linha nova, o slug do item que foi para a fila da documentação a partir do registro `id`. Nunca lança (o registro já está gravado). */
export function anotarPedidoDoTrabalho({ home, apelido, id, pedido, agora }) {
  try {
    exigirApelido(apelido)
    const em = (typeof agora === 'function' ? agora() : agora instanceof Date ? agora : new Date()).toISOString()
    appendFileSync(caminhoDoRegistro(home, apelido), `${JSON.stringify({ id, em, tipo: 'pedido', pedido })}\n`, 'utf8')
    return true
  } catch {
    return false
  }
}

/**
 * Os trabalhos de um projeto, do mais NOVO para o mais antigo (pelo número do id, que cresce sempre). A linha `tipo: 'pedido'` se junta ao registro
 * de mesmo id (em `documentar.pedido`); linha estragada ou de forma errada é pulada; arquivo ausente ou apelido torto é lista vazia. Nunca lança.
 */
export function lerTrabalhos({ home, apelido }) {
  try {
    exigirApelido(apelido)
    const bruto = readFileSync(caminhoDoRegistro(home, apelido), 'utf8')
    const porId = new Map()
    const pedidos = new Map()
    for (const linha of bruto.split('\n')) {
      if (!linha.trim()) continue
      let r
      try {
        r = JSON.parse(linha)
      } catch {
        continue
      }
      if (!ehObjeto(r) || !ehTexto(r.id) || !/^R\d+$/.test(r.id)) continue
      if (r.tipo === 'pedido') {
        if (ehTexto(r.pedido) && r.pedido) pedidos.set(r.id, r.pedido)
        continue
      }
      if (!ehTexto(r.assunto) || !ehTexto(r.conclusao) || !ehTexto(r.em)) continue
      if (!porId.has(r.id)) porId.set(r.id, r)
    }
    return [...porId.values()]
      .map((r) => {
        const pedido = pedidos.get(r.id)
        return pedido && ehObjeto(r.documentar) ? { ...r, documentar: { ...r.documentar, pedido } } : r
      })
      .sort((a, b) => Number(b.id.slice(1)) - Number(a.id.slice(1)))
  } catch {
    return []
  }
}

/** Os trabalhos que tratam de um card ou de uma task (qualquer um dos `cards` dados, comparados como texto), do mais novo para o mais antigo. */
export function trabalhosDoCard(trabalhos, ...cards) {
  const quais = new Set(cards.filter((c) => c !== undefined && c !== null && c !== '').map((c) => String(c)))
  return quais.size ? trabalhos.filter((t) => ehTexto(t.card) && quais.has(t.card)) : []
}
