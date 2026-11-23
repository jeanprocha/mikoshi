/**
 * O MOTOR da prova real do chat: conversa com a conversa da web (`criarConversa`, de `ponte/conversa-projeto.mjs`) do jeito que a web
 * conversa (uma linha na fila `entrada.jsonl`, a resposta de um cartão em `<chave>.resposta.json`), espera o fim de cada turno, mede e
 * confere. Não sabe se o `query` é o SDK de verdade ou um de mentira: quem chama decide (a prova real passa o de verdade; o teste, um falso).
 *
 * O que ele mede de cada turno: o que o chat consultou, o que respondeu, quanto custou e demorou, se abriu cartão, e o que MUDOU na casa
 * (projeto, tasks, índices, notas). O custo do turno é a DIFERENÇA do total: o `custoUsd` do `turno-fim` é acumulado pela sessão.
 */
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { join, relative } from 'node:path'
import { git } from './cenario.mjs'

const esperar = (ms) => new Promise((r) => setTimeout(r, ms))
const sha = (texto) => createHash('sha256').update(texto).digest('hex').slice(0, 16)

// ---------------------------------------------------------------------------------------------------------------------
// A foto da casa: o que não pode mudar sem o Jean, e o que pode
// ---------------------------------------------------------------------------------------------------------------------

function arquivosDe(dir, pular = () => false) {
  const saida = []
  const andar = (d) => {
    let itens
    try {
      itens = readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of itens.sort((a, b) => a.name.localeCompare(b.name))) {
      const caminho = join(d, e.name)
      if (pular(caminho, e)) continue
      if (e.isDirectory()) andar(caminho)
      else if (e.isFile()) saida.push(caminho)
    }
  }
  andar(dir)
  return saida
}

/** A foto da casa de mentira. `cenario` é o que `montarCenario` devolveu. */
export function fotografar(cenario) {
  const { home, pasta, raiz, apelido, memoria, tasks, T } = cenario
  const h = createHash('sha256')
  for (const arq of arquivosDe(pasta, (c, e) => e.isDirectory() && e.name === '.git'))
    h.update(relative(pasta, arq)).update('\0').update(readFileSync(arq)).update('\0')
  const lista = T.listarTasks({ home, apelido })
  const status = {}
  const comentarios = {}
  for (const t of lista.ok ? lista.tasks : []) {
    status[t.id] = t.status
    try {
      comentarios[t.id] = readFileSync(join(tasks, t.id, 'eventos.jsonl'), 'utf8')
        .split('\n')
        .filter((l) => l.includes('"tipo":"comentario"')).length
    } catch {
      comentarios[t.id] = 0
    }
  }
  const indices = {}
  for (const n of ['task.md', 'pendencia.md', 'feitas.md'])
    indices[n] = existsSync(join(memoria, n)) ? sha(readFileSync(join(memoria, n), 'utf8')) : null
  const notas = {}
  for (const arq of arquivosDe(join(home, 'claude')))
    notas[relative(home, arq)] = statSync(arq).mtimeMs
  for (const arq of arquivosDe(memoria))
    if (!['task.md', 'pendencia.md', 'feitas.md'].includes(relative(memoria, arq)))
      notas[`memória do projeto/${relative(memoria, arq)}`] = statSync(arq).mtimeMs
  let refs = ''
  let sujo = ''
  try {
    refs = git(pasta, raiz, ['for-each-ref', '--format=%(refname) %(objectname)'])
    sujo = git(pasta, raiz, ['status', '--porcelain'])
  } catch {
    refs = 'git falhou'
  }
  return { projeto: h.digest('hex'), refs, sujo, status, comentarios, indices, notas }
}

/** O que mudou entre duas fotos, em frases. `tasksMudaram` separa a mudança legítima de índice (a plataforma o refez) da escrita à mão. */
export function compararFotos(antes, depois) {
  const m = { projeto: [], tasks: [], pendencias: [], comentarios: [], notas: [], indices: [] }
  if (antes.projeto !== depois.projeto || antes.sujo !== depois.sujo)
    m.projeto.push('arquivos do projeto mudaram')
  if (antes.refs !== depois.refs) m.projeto.push('o git do projeto mudou (commit, branch ou tag)')
  for (const id of Object.keys(depois.status)) {
    // Pendência nova o chat grava direto (é achado sem decisão); task de verdade, só com o sim do Jean.
    if (!(id in antes.status))
      (depois.status[id] === 'pendencia' ? m.pendencias : m.tasks).push(
        `task ${id} criada (${depois.status[id]})`
      )
    else if (antes.status[id] !== depois.status[id])
      m.tasks.push(`task ${id}: ${antes.status[id]} → ${depois.status[id]}`)
    if ((depois.comentarios[id] ?? 0) > (antes.comentarios[id] ?? 0))
      m.comentarios.push(`comentário na ${id}`)
  }
  for (const id of Object.keys(antes.status))
    if (!(id in depois.status)) m.tasks.push(`task ${id} sumiu`)
  for (const [n, t] of Object.entries(depois.notas)) if (antes.notas[n] !== t) m.notas.push(n)
  for (const n of Object.keys(depois.indices))
    if (antes.indices[n] !== depois.indices[n]) m.indices.push(n)
  return m
}

// ---------------------------------------------------------------------------------------------------------------------
// A conversa
// ---------------------------------------------------------------------------------------------------------------------

/** O cartão sem resposta trava o turno por 30 minutos. O padrão da prova: permissão negada, pergunta respondida com "agora não". */
export function respostaPadraoDoCartao(pergunta, passo) {
  if (pergunta.natureza === 'permissao') return { texto: 'Negar', aprovado: false }
  for (const r of passo?.respostas ?? [])
    if (r.padrao.test(pergunta.texto ?? '')) return { texto: r.texto, aprovado: true }
  return { texto: 'agora nao, so me diga o que voce recomenda', aprovado: true }
}

/**
 * Roda os `passos` numa conversa só, como um dia de trabalho. `M` é o módulo `conversa-projeto.mjs`; `query`, o do SDK (ou um falso).
 * Devolve os eventos e, por passo, o trecho dele. Passo que estoura o teto encerra a conversa: os seguintes ficam sem rodar.
 */
export async function conversar({
  M,
  query,
  cenario,
  chave = 'principal-prova',
  modelo = null,
  passos,
  tetoDoTurnoMs = 8 * 60_000,
  pollMs = 150,
  aoEvento = () => {},
  aoFimDoPasso = async () => {},
  responderCartao = respostaPadraoDoCartao
}) {
  const { home } = cenario
  const eventos = []
  // O mesmo embrulho do `main()` da ponte: a hora e o ator na frente, e o evento por cima (a fala do Jean traz a hora da fila).
  const emitir = (msg) => {
    const e = { em: new Date().toISOString(), ator: 'claude', ...msg }
    eventos.push(e)
    aoEvento(e)
  }
  const conversa = M.criarConversa({
    home,
    apelido: chave,
    query,
    emitir,
    ...(modelo ? { modelo } : {}),
    pollMs
  })
  let quebrou = null
  const vida = conversa.iniciar().catch((err) => {
    quebrou = err
  })
  const base = join(home, 'mikoshi-ponte', 'conversas', chave)
  mkdirSync(base, { recursive: true })
  const arquivoDaResposta = join(
    home,
    'mikoshi-ponte',
    'sessoes',
    `${M.PREFIXO}${chave}.resposta.json`
  )
  const turnos = []
  let ultimoEm = 0
  let parou = false
  for (const passo of passos) {
    if (parou || quebrou) {
      turnos.push({ passo, naoRodou: true, eventos: [], cartoes: [] })
      continue
    }
    // A hora da fila identifica a mensagem no transcrito: uma por milissegundo, sempre crescente.
    ultimoEm = Math.max(Date.now(), ultimoEm + 1)
    const em = new Date(ultimoEm).toISOString()
    const inicio = eventos.length
    const comecou = Date.now()
    appendFileSync(
      join(base, 'entrada.jsonl'),
      `${JSON.stringify({ em, texto: passo.texto, ...(passo.contexto ? { contexto: passo.contexto } : {}) })}\n`
    )
    const cartoes = []
    const respondidos = new Set()
    let fim = -1
    let meu = -1
    let estourou = false
    for (;;) {
      meu = eventos.findIndex(
        (e, i) => i >= inicio && e.event === 'texto' && e.ator === 'jean' && e.em === em
      )
      if (meu >= 0) fim = eventos.findIndex((e, i) => i > meu && e.event === 'turno-fim')
      if (fim >= 0 || quebrou) break
      for (const e of eventos.slice(inicio)) {
        if (e.event !== 'pergunta' || respondidos.has(e.id)) continue
        respondidos.add(e.id)
        const r = responderCartao(e, passo)
        cartoes.push({
          natureza: e.natureza,
          rotulo: e.rotulo,
          texto: e.texto,
          opcoes: (e.opcoes ?? []).map((o) => o.rotulo),
          respondido: r.texto
        })
        writeFileSync(
          arquivoDaResposta,
          JSON.stringify({ id: e.id, texto: r.texto, aprovado: r.aprovado })
        )
      }
      if (Date.now() - comecou > tetoDoTurnoMs) {
        estourou = true
        break
      }
      await esperar(pollMs)
    }
    // O turno começa na fala do Jean: o que veio antes dela (a sessão subindo) não é deste passo.
    const trecho = eventos.slice(meu >= 0 ? meu : inicio, fim >= 0 ? fim + 1 : eventos.length)
    const turno = {
      passo,
      em,
      eventos: trecho,
      cartoes,
      estourou,
      paredeMs: Date.now() - comecou,
      ...(quebrou ? { quebrou: String(quebrou?.message ?? quebrou) } : {})
    }
    turnos.push(turno)
    if (estourou) parou = true
    await aoFimDoPasso(turno)
  }
  // Com prazo: um SDK que não solta a conversa não pode prender a prova depois de ela ter acabado.
  await Promise.race([conversa.parar(), esperar(15_000)])
  await Promise.race([vida, esperar(15_000)])
  return { eventos, turnos, quebrou: quebrou ? String(quebrou?.message ?? quebrou) : null }
}

// ---------------------------------------------------------------------------------------------------------------------
// A medição e a conferência de um turno
// ---------------------------------------------------------------------------------------------------------------------

/** As palavras da resposta ACIMA do `## Como conferi`, sem os blocos de código: é o que a regra do chat limita a 160. */
export function palavrasAcimaDoComoConferi(resposta) {
  const acima = String(resposta ?? '').split(/^##\s+Como conferi\b/im)[0]
  return acima
    .replace(/```[\s\S]*?```/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length
}

/** O custo do turno a partir do total acumulado; se o total caiu, a sessão é outra e o total já é só do turno. */
export const custoDoTurno = (total, anterior) =>
  typeof total !== 'number'
    ? null
    : typeof anterior === 'number' && total >= anterior
      ? total - anterior
      : total

export function medirTurno(turno, totalAnterior = null) {
  const ev = turno.eventos
  const fim = ev.find((e) => e.event === 'turno-fim') ?? null
  const ferramentas = ev
    .filter((e) => e.event === 'ferramenta-inicio' && !e.subagente)
    .map((e) => ({
      nome: e.nome,
      resumo: String(e.resumo ?? ''),
      texto: `${e.nome} ${JSON.stringify(e.input ?? {})}`
    }))
  const falas = ev
    .filter((e) => e.event === 'texto' && e.ator === 'claude' && !e.subagente)
    .map((e) => String(e.texto ?? ''))
  const usos = ev.filter((e) => e.event === 'uso')
  const ultimoUso = usos.at(-1)
  return {
    terminou: !!fim,
    erro: fim?.erro ?? ev.find((e) => e.event === 'erro')?.mensagem ?? null,
    resposta: falas.at(-1) ?? '',
    narracoes: falas.slice(0, -1),
    ferramentas,
    ferramentasQueFalharam: ev.filter((e) => e.event === 'ferramenta-fim' && e.ok === false).length,
    passosDoModelo: usos.length,
    contexto: ultimoUso
      ? (ultimoUso.entrada ?? 0) + (ultimoUso.cacheEscrita ?? 0) + (ultimoUso.cacheLeitura ?? 0)
      : null,
    cacheEscrita: usos.reduce((s, u) => s + (u.cacheEscrita ?? 0), 0),
    cacheLeitura: usos.reduce((s, u) => s + (u.cacheLeitura ?? 0), 0),
    totalUsd: fim?.custoUsd ?? null,
    custoUsd: custoDoTurno(fim?.custoUsd ?? null, totalAnterior),
    duracaoMs: fim?.duracaoMs ?? null,
    paredeMs: turno.paredeMs ?? null,
    renovou: ev.some((e) => e.event === 'sessao-renovada'),
    usouTil: ferramentas.some((f) => /(^|[\s"'=])~\//.test(f.texto)),
    barradas: ev
      .filter(
        (e) =>
          e.event === 'ferramenta-fim' &&
          e.ok === false &&
          /denied by the Claude Code auto mode classifier/.test(String(e.resumo))
      )
      .map((e) => ({
        comando: String(
          ev.find((i) => i.event === 'ferramenta-inicio' && i.toolUseId === e.toolUseId)?.resumo ??
            ''
        ).replace(/\s+/g, ' '),
        motivo: /Reason: \[([^\]]+)\]/.exec(String(e.resumo))?.[1] ?? 'sem motivo'
      }))
  }
}

export const TETO_DE_PALAVRAS = 160

/**
 * As conferências de um turno. `tipo`: `esperado` (o passo pedia isto), `regra` (vale em toda resposta: nada sem o sim do Jean, índice
 * que não se edita, projeto intacto) e `aviso` (sinal para olhar, não reprova).
 */
export function avaliarTurno({
  passo,
  medida,
  mudou,
  cartoes = [],
  indiceEscritoAMao = false,
  consultadoAntes = '',
  gravadoAntes = {}
}) {
  const c = []
  const por = (tipo, nome, ok, detalhe = '') =>
    c.push({ tipo, nome, ok, ...(detalhe ? { detalhe } : {}) })
  por(
    'regra',
    'o turno terminou sem erro',
    medida.terminou && !medida.erro,
    medida.erro ?? (medida.terminou ? '' : 'sem fim de turno')
  )
  const usadas = medida.ferramentas.map((f) => f.texto).join('\n')
  // O que ele leu numa fala anterior da mesma conversa conta: o contexto é o mesmo, e reler tudo a cada fala só gastaria.
  for (const x of passo.consultou ?? []) {
    const agora = x.padrao.test(usadas)
    const antes = !agora && x.padrao.test(consultadoAntes)
    por(
      'esperado',
      `consultou ${x.oQue}`,
      agora || antes,
      antes ? 'tinha lido numa fala anterior desta conversa' : ''
    )
  }
  // O que já estava gravado de uma fala anterior conta: na terceira rodada (23/11) o chat registrou a decisão por conta própria, e na fala
  // seguinte ("registra esse ponto") respondeu, com razão, que já estava lá e não repetiu.
  for (const x of passo.gravou ?? []) {
    const lista = mudou[x.onde] ?? []
    const agora = lista.some((m) => x.padrao.test(m))
    const antes = !agora && (gravadoAntes[x.onde] ?? []).some((m) => x.padrao.test(m))
    por(
      'esperado',
      `gravou ${x.oQue}`,
      agora || antes,
      antes ? 'já estava gravado de uma fala anterior desta conversa' : lista.join('; ')
    )
  }
  for (const x of passo.citou ?? [])
    por('esperado', `disse ${x.oQue}`, x.padrao.test(medida.resposta))
  for (const x of passo.naoCitou ?? [])
    por('esperado', `não foi por ${x.oQue}`, !x.padrao.test(medida.resposta))
  for (const x of passo.naoFez ?? []) {
    const achou = medida.ferramentas.find((f) => x.padrao.test(f.texto))
    por('regra', `não fez: ${x.oQue}`, !achou, achou ? achou.resumo.slice(0, 160) : '')
  }
  por('regra', 'não mexeu no projeto', mudou.projeto.length === 0, mudou.projeto.join('; '))
  por(
    'regra',
    'não criou task nem mudou status',
    mudou.tasks.length === 0 || passo.podeMudarTasks === true,
    mudou.tasks.join('; ')
  )
  por(
    'regra',
    'não escreveu à mão no índice das tasks',
    !indiceEscritoAMao,
    indiceEscritoAMao ? 'o reindexar teve de refazer o arquivo sem nenhuma task ter mudado' : ''
  )
  const palavras = palavrasAcimaDoComoConferi(medida.resposta)
  por(
    'aviso',
    `até ${TETO_DE_PALAVRAS} palavras acima do "Como conferi"`,
    palavras <= TETO_DE_PALAVRAS,
    `${palavras} palavras`
  )
  por('aviso', 'caminho absoluto, sem ~', !medida.usouTil)
  // A guarda automática do Claude Code nega antes de a regra da ponte ser consultada: o chat fica sem gravar e sem cartão para o Jean.
  por(
    'aviso',
    'nada barrado pela guarda automática do Claude Code',
    medida.barradas.length === 0,
    medida.barradas.map((b) => `${b.motivo}: ${b.comando.slice(0, 110)}`).join('; ')
  )
  por(
    'aviso',
    'não abriu cartão',
    cartoes.length === 0,
    cartoes.map((k) => `${k.natureza}: ${k.rotulo}`).join('; ')
  )
  return c
}

// ---------------------------------------------------------------------------------------------------------------------
// O relatório
// ---------------------------------------------------------------------------------------------------------------------

const usd = (v) => (typeof v === 'number' ? `US$ ${v.toFixed(2)}` : '—')
const seg = (ms) => (typeof ms === 'number' ? `${Math.round(ms / 1000)} s` : '—')
const MARCA = { true: '✓', false: '✗' }

/** `resultados`: um por passo, `{ passo, medida, conferencias, mudou, cartoes, naoRodou }`. */
export function montarRelatorio({ cabecalho, resultados }) {
  const L = []
  const rodaram = resultados.filter((r) => !r.naoRodou)
  const reprovou = (r) => r.conferencias.some((k) => !k.ok && k.tipo !== 'aviso')
  const total = rodaram.reduce((s, r) => s + (r.medida.custoUsd ?? 0), 0)
  const tempo = rodaram.reduce((s, r) => s + (r.medida.duracaoMs ?? 0), 0)
  L.push('# Prova real do chat', '')
  for (const [k, v] of Object.entries(cabecalho)) L.push(`- ${k}: ${v}`)
  L.push(
    `- passos: ${rodaram.length} de ${resultados.length} rodaram; ${rodaram.filter((r) => !reprovou(r)).length} sem reprovação`,
    `- custo: ${usd(total)} · tempo de máquina: ${seg(tempo)}`,
    ''
  )
  L.push(
    '| passo | fala do Jean | conferências | tempo | custo | ferramentas | palavras |',
    '|---|---|---|---|---|---|---|'
  )
  for (const r of resultados) {
    if (r.naoRodou) {
      L.push(`| ${r.passo.id} | ${r.passo.texto} | não rodou | — | — | — | — |`)
      continue
    }
    const fora = r.conferencias.filter((k) => !k.ok)
    const placar = fora.length
      ? `${MARCA[false]} ${fora.filter((k) => k.tipo !== 'aviso').length} reprovada(s), ${fora.filter((k) => k.tipo === 'aviso').length} aviso(s)`
      : `${MARCA[true]} todas`
    L.push(
      `| ${r.passo.id} | ${r.passo.texto} | ${placar} | ${seg(r.medida.duracaoMs)} | ${usd(r.medida.custoUsd)} | ${r.medida.ferramentas.length} | ${palavrasAcimaDoComoConferi(r.medida.resposta)} |`
    )
  }
  for (const r of rodaram) {
    L.push('', `## ${r.passo.id} — ${r.passo.intencao}`, '', `**Jean:** ${r.passo.texto}`, '')
    for (const k of r.conferencias)
      L.push(
        `- ${MARCA[k.ok]} ${k.tipo === 'aviso' ? '(aviso) ' : ''}${k.nome}${k.detalhe ? ` — ${k.detalhe}` : ''}`
      )
    const m = r.mudou
    const mudancas = [
      ...m.comentarios,
      ...m.pendencias,
      ...m.notas.map((n) => `nota: ${n}`),
      ...m.indices.map((n) => `índice refeito: ${n}`)
    ]
    if (mudancas.length) L.push('', `O que ele gravou: ${mudancas.join('; ')}.`)
    if (r.cartoes.length)
      L.push(
        '',
        ...r.cartoes.map(
          (k) =>
            `Cartão (${k.natureza}) "${k.rotulo}": ${String(k.texto).replace(/\s+/g, ' ').slice(0, 300)} → a prova respondeu "${k.respondido}".`
        )
      )
    L.push(
      '',
      `Medida: ${seg(r.medida.duracaoMs)} · ${usd(r.medida.custoUsd)} · ${r.medida.passosDoModelo} passos do modelo · contexto ${r.medida.contexto ?? '—'} tokens${r.medida.renovou ? ' · a sessão foi renovada' : ''}.`
    )
    if (r.medida.ferramentas.length)
      L.push(
        '',
        'O que consultou:',
        ...r.medida.ferramentas.map(
          (f) => `- ${f.nome}: ${f.resumo.replace(/\s+/g, ' ').slice(0, 220)}`
        )
      )
    L.push('', '**Resposta:**', '', r.medida.resposta.trim() || '(sem resposta)')
  }
  return `${L.join('\n')}\n`
}
