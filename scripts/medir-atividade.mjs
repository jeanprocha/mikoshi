#!/usr/bin/env node
/**
 * G.29 (PENDENCIAS-V2, item 20) — `npm run medir -- <pasta-ou-slug>`: o relatório pronto de UMA atividade, para medir
 * cada rodada de melhorias com a mesma régua (a atividade de teste da REIN, `docs/G29-ATIVIDADE-DE-TESTE-REIN.md`, é a
 * régua; este script é o metro).
 *
 * Roda FORA do app e sem modelo: só lê arquivos. Node puro, sem dependência. Na VPS o Jean roda com a pasta de
 * `~/backlog` (ou `~/atividades`, enquanto viva); o script nunca usa ssh.
 *
 * O que lê (tudo opcional menos o `atividade.json`):
 *   - `atividade.json`: o estado final (fases, custos, QA, triagens…);
 *   - o JSONL da sessão: `<pasta>/sessao.jsonl` quando a atividade já foi arquivada no backlog; enquanto viva, o
 *     `<raiz>/mikoshi-ponte/sessoes/arq-<apelido>.jsonl`, que é UM arquivo por projeto e acumula as atividades uma
 *     atrás da outra — por isso o script separa os eventos pelo slug, do mesmo jeito que a plataforma web
 *     (`mikoshi-web/servidor/historico.ts`, `Segmentador`);
 *   - `spec.json`, `plano.json`, `qa.json`, `pendencias.json`, `triagem.json`, `fases/`, `prompts/`.
 *
 * Regra de ouro: atividade antiga (setembro, sem `agente`, sem `uso`, sem `ms`) roda do mesmo jeito. O que o log não
 * traz sai como "n/d" na tela e `null` no `--json`, nunca como zero inventado nem como `NaN`.
 *
 * Uso:
 *   npm run medir -- <pasta-ou-slug> [--contra <outra pasta-ou-slug>] [--json] [--raiz <dir>] [--sessao <arquivo.jsonl>]
 *
 * Teste: `npm run test:medir` (`scripts/testar-medir-atividade.mjs`).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// ---------------------------------------------------------------------------
// Constantes: as réguas que o relatório aplica
// ---------------------------------------------------------------------------

const MIN = 60_000
/** Contexto por chamada acima disto vira alerta (decisão do Jean em 28/10: o dev que acumula sessão custou US$ 2,10 por fase). */
export const LIMITE_DE_CONTEXTO = 400_000
/**
 * Um trecho sem NENHUM evento, fora de ferramenta e de espera pelo Jean, mais longo que isto é "parada" (queda, reinício, o
 * vigia relançando) e não tempo de modelo. Dez minutos porque o modelo pensando num turno só passa de poucos minutos; o
 * "reinício de 15 min" da atividade de 27/10 entrou na média da perna do techlead sem este corte.
 */
export const LIMITE_DE_PARADA_MS = 10 * MIN
const PAPEIS = ['po', 'arquiteta', 'techlead', 'qa']
/** Quem roda como processo filho: o custo deles é custo de fase, não de condução. */
const FILHOS = ['executor', 'revisor', 'observador', 'documentacao']

// ---------------------------------------------------------------------------
// Leitura: JSONL, separação por atividade, localização da pasta
// ---------------------------------------------------------------------------

/**
 * Uma linha por evento. Linha quebrada (escrita parcial) ou sem `event` é ignorada. Bytes nulos saem antes do parse: a
 * queda da VPS de 25/10 deixou o `arq-rein.jsonl` com centenas de linhas de nulos, e o evento colado atrás delas deve ser
 * recuperado (o mesmo cuidado de `historico.ts` na web). `seq` é o número da linha, para a ordem ser estável.
 */
export function lerJsonl(texto) {
  const eventos = []
  String(texto ?? '')
    .split('\n')
    .forEach((linha, seq) => {
      linha = linha.replace(/\0/g, '').trim()
      if (!linha) return
      try {
        const ev = JSON.parse(linha)
        if (ev && typeof ev === 'object' && typeof ev.event === 'string')
          eventos.push({ ...ev, seq })
      } catch {
        // linha quebrada: medir não é auditar o log
      }
    })
  return eventos
}

/**
 * Separa os eventos de um JSONL compartilhado por slug: cada evento pertence ao slug do último `atividade` visto, e o que
 * vem antes do primeiro `atividade` de uma rodada (a abertura da sessão, o `estado_da_atividade`) pertence ao slug que
 * aparecer logo depois. Mesma regra do `Segmentador` da web — se uma mudar, a outra muda junto.
 */
export function eventosDoSlug(eventos, slug) {
  const saida = []
  let atual = null
  let pendentes = []
  for (const ev of eventos) {
    if (ev.event === 'sessao') {
      atual = null
      pendentes = [ev]
      continue
    }
    const marca =
      ev.event === 'atividade' && typeof ev.resumo?.slug === 'string' ? ev.resumo.slug : null
    if (marca) {
      atual = marca
      if (marca === slug) saida.push(...pendentes, ev)
      pendentes = []
      continue
    }
    if (atual === null) pendentes.push(ev)
    else if (atual === slug) saida.push(ev)
  }
  return saida
}

function lerJson(caminho) {
  try {
    return JSON.parse(readFileSync(caminho, 'utf8'))
  } catch {
    return null
  }
}

/** As raízes onde procurar um slug: só a de `--raiz` quando ela vem (pedido explícito não procura no HOME); senão `MIKOSHI_RAIZ`, o HOME. Sem repetir. */
function raizesDeBusca(extra, env = process.env) {
  const todas = extra ? [extra] : [env.MIKOSHI_RAIZ, env.HOME, homedir()]
  return [...new Set(todas.filter(Boolean).map((r) => resolve(r)))]
}

/**
 * `arg` é uma pasta de atividade (tem `atividade.json`) ou um slug — inteiro ou um pedaço dele, desde que só uma
 * atividade case. Procura em `<raiz>/atividades` e `<raiz>/backlog`. Devolve `{ pasta }` ou `{ erro }`.
 */
export function localizarAtividade(arg, { raiz, env = process.env } = {}) {
  const direto = resolve(arg)
  if (existsSync(join(direto, 'atividade.json'))) return { pasta: direto }
  const candidatos = []
  for (const r of raizesDeBusca(raiz, env)) {
    for (const local of ['atividades', 'backlog']) {
      const base = join(r, local)
      if (!existsSync(base)) continue
      let nomes = []
      try {
        nomes = readdirSync(base)
      } catch {
        continue
      }
      for (const nome of nomes) {
        if (existsSync(join(base, nome, 'atividade.json')))
          candidatos.push({ nome, pasta: join(base, nome) })
      }
    }
  }
  const exatos = candidatos.filter((c) => c.nome === arg)
  if (exatos.length >= 1) return { pasta: exatos[0].pasta }
  const parecidos = candidatos.filter((c) => c.nome.includes(arg))
  if (parecidos.length === 1) return { pasta: parecidos[0].pasta }
  if (parecidos.length > 1) {
    return {
      erro: `"${arg}" casa com mais de uma atividade:\n  ${parecidos.map((c) => c.nome).join('\n  ')}\nDiga o slug inteiro.`
    }
  }
  return {
    erro: `não achei a atividade "${arg}" (nem como pasta, nem como slug em ${raizesDeBusca(
      raiz,
      env
    )
      .map((r) => join(r, '{atividades,backlog}'))
      .join(' ou ')}).`
  }
}

function listarArquivos(pasta) {
  try {
    return readdirSync(pasta).map((nome) => {
      let tamanho = 0
      try {
        tamanho = statSync(join(pasta, nome)).size
      } catch {
        // some entre o readdir e o stat: o tamanho fica 0
      }
      return { nome, tamanho }
    })
  } catch {
    return []
  }
}

/** Tudo o que a análise precisa, lido do disco. Nada aqui calcula; `analisar` é pura. */
export function carregarAtividade(pasta, { sessao, raiz, env = process.env } = {}) {
  const atividade = lerJson(join(pasta, 'atividade.json'))
  if (!atividade) throw new Error(`atividade.json ilegível em ${pasta}`)
  let fonte = null
  let eventos = []
  const noBacklog = join(pasta, 'sessao.jsonl')
  const daRaiz = (r) => join(r, 'mikoshi-ponte', 'sessoes', `arq-${atividade.apelido}.jsonl`)
  const pai = dirname(pasta)
  const raizDaPasta = ['atividades', 'backlog'].includes(basename(pai)) ? dirname(pai) : null
  const candidatos = [
    sessao,
    existsSync(noBacklog) ? noBacklog : null,
    raizDaPasta ? daRaiz(raizDaPasta) : null,
    ...raizesDeBusca(raiz, env).map(daRaiz)
  ].filter(Boolean)
  for (const c of candidatos) {
    if (!existsSync(c)) continue
    fonte = c
    eventos = lerJsonl(readFileSync(c, 'utf8'))
    break
  }
  let doSlug = eventosDoSlug(eventos, atividade.slug)
  // Arquivo de UMA atividade sem nenhum `atividade` (sessão que morreu no começo): no backlog ele é dela de qualquer jeito.
  if (doSlug.length === 0 && fonte === noBacklog) doSlug = eventos
  const prompts = listarArquivos(join(pasta, 'prompts'))
  return {
    pasta,
    atividade,
    eventos: doSlug,
    fonteDoJsonl: fonte,
    spec: lerJson(join(pasta, 'spec.json')),
    plano: lerJson(join(pasta, 'plano.json')),
    qa: lerJson(join(pasta, 'qa.json')),
    pendencias: lerJson(join(pasta, 'pendencias.json')),
    triagem: lerJson(join(pasta, 'triagem.json')),
    prompts,
    fasesArquivos: listarArquivos(join(pasta, 'fases')).map((f) => f.nome)
  }
}

// ---------------------------------------------------------------------------
// Intervalos: o tempo que o modelo esperou precisa ser contado uma vez só
// ---------------------------------------------------------------------------
// Ferramentas em paralelo, o `fase-fim` dentro do `executar_fase` e a espera pelo Jean dentro do `aprovar_plano` se
// sobrepõem. Somar os `ms` de cada uma contaria o mesmo minuto duas vezes e deixaria o "tempo de modelo" negativo; por isso
// tudo vira intervalo, a união é medida e a subtração é feita sobre intervalos.

function unir(intervalos) {
  const ord = intervalos.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])
  const r = []
  for (const [a, b] of ord) {
    const ultimo = r[r.length - 1]
    if (ultimo && a <= ultimo[1]) ultimo[1] = Math.max(ultimo[1], b)
    else r.push([a, b])
  }
  return r
}
const comprimento = (ints) => ints.reduce((s, [a, b]) => s + (b - a), 0)
function recortar(ints, lo, hi) {
  return unir(ints.map(([a, b]) => [Math.max(a, lo), Math.min(b, hi)]))
}
/** A − B, os dois já unidos. */
function subtrair(A, B) {
  const r = []
  for (const [a0, b0] of A) {
    let a = a0
    for (const [c, d] of B) {
      if (d <= a || c >= b0) continue
      if (c > a) r.push([a, c])
      a = Math.max(a, d)
      if (a >= b0) break
    }
    if (a < b0) r.push([a, b0])
  }
  return r
}

// ---------------------------------------------------------------------------
// Pequenos auxiliares sobre eventos
// ---------------------------------------------------------------------------

const tempoDe = (ev) => {
  const t = Date.parse(ev?.em)
  return Number.isFinite(t) ? t : null
}
/** `mcp__arquiteta__executar_fase` → `executar_fase`. */
const curto = (nome) => String(nome ?? '').replace(/^mcp__.*?__/, '')
/**
 * Chamada da PRÓPRIA perna (condução): ferramenta MCP da ponte. O `observar_projeto` aparece duas vezes no log antigo (uma
 * com o prefixo, outra "detalhe" sem ele); só a primeira conta. As do dev (Bash, Read, Edit) vêm com `ator: executor`.
 */
const ehChamadaDePerna = (ev) =>
  ev.event === 'ferramenta-inicio' &&
  String(ev.nome ?? '').startsWith('mcp__') &&
  !FILHOS.includes(ev.ator)
const modeloCurto = (m) => (m ? String(m).replace(/^claude-/, '') : null)
const somar = (xs) => xs.reduce((s, x) => s + (Number.isFinite(x) ? x : 0), 0)
const arredonda = (x, casas = 4) =>
  Number.isFinite(x) ? Math.round(x * 10 ** casas) / 10 ** casas : null

/** O `uso` tem dois formatos: o da ponte da Arquiteta (campos planos) e o do executor (`uso: {…_tokens}`), que a plataforma ecoa já achatado. */
function lerUso(ev) {
  const u = ev.uso ?? {}
  return {
    entrada: Number(ev.entrada ?? u.input_tokens ?? 0),
    saida: Number(ev.saida ?? u.output_tokens ?? 0),
    cacheEscrita: Number(ev.cacheEscrita ?? u.cache_creation_input_tokens ?? 0),
    cacheLeitura: Number(ev.cacheLeitura ?? u.cache_read_input_tokens ?? 0),
    custo: Number.isFinite(ev.custoEstimadoUsd) ? ev.custoEstimadoUsd : null
  }
}

// ---------------------------------------------------------------------------
// As pernas
// ---------------------------------------------------------------------------

/**
 * Como a sessão da perna começou. O evento `agente` pode trazer o campo (`sessao`: nova | retomada | fork) — a ponte da
 * rodada de 28/10 está passando a gravá-lo; antes, só o `motivo` ("retomada") e o evento `sessao-nova` dizem alguma coisa.
 * Sem nenhuma pista, `null` ("n/d") em vez de chutar "nova".
 */
function sessaoDaPerna(ev, eventosPerto) {
  const bruto = ev.sessao ?? ev.tipoDeSessao ?? ev.sessaoTipo
  const texto = typeof bruto === 'object' && bruto ? (bruto.tipo ?? bruto.modo) : bruto
  if (typeof texto === 'string' && texto) {
    const t = texto.toLowerCase()
    if (/fork/.test(t)) return 'fork'
    if (/retom|resume/.test(t)) return 'retomada'
    if (/nov/.test(t)) return 'nova'
    return t
  }
  if (ev.fork === true || ev.forkDe) return 'fork'
  if (ev.motivo === 'retomada') return 'retomada'
  if (eventosPerto.some((e) => e.event === 'sessao-nova')) return 'nova'
  return null
}

/** As pernas pelos eventos `agente`; sem nenhum (atividade do fluxo antigo) é uma perna só, "a Arquiteta única". */
export function montarPernas(eventos, fimMs) {
  const ags = eventos.filter((e) => e.event === 'agente' && tempoDe(e) !== null)
  if (ags.length === 0) {
    const primeiro = eventos.map(tempoDe).find((t) => t !== null) ?? fimMs
    const modelo = eventos.find((e) => e.event === 'sessao' && e.modelo)?.modelo ?? null
    return [
      {
        n: 1,
        papel: 'arquiteta',
        momento: null,
        modelo,
        motivo: null,
        sessao: null,
        inicio: primeiro,
        fim: fimMs,
        legado: true
      }
    ]
  }
  return ags.map((ev, i) => {
    const inicio = tempoDe(ev)
    const fim = i + 1 < ags.length ? tempoDe(ags[i + 1]) : fimMs
    const perto = eventos.filter(
      (e) =>
        e.event === 'sessao-nova' &&
        e.seq > ev.seq &&
        (tempoDe(e) ?? inicio) - inicio < 30_000 &&
        (e.papel ? e.papel === ev.papel : true)
    )
    return {
      n: i + 1,
      papel: ev.papel ?? ev.ator ?? 'arquiteta',
      momento: ev.momento ?? null,
      modelo: ev.modelo ?? null,
      motivo: ev.motivo ?? null,
      sessao: sessaoDaPerna(ev, perto),
      inicio,
      fim: Math.max(fim, inicio),
      legado: false
    }
  })
}

const pernaEm = (pernas, t) => {
  if (t === null) return null
  for (let i = pernas.length - 1; i >= 0; i--) if (t >= pernas[i].inicio) return pernas[i]
  return pernas[0] ?? null
}

// ---------------------------------------------------------------------------
// Esperas pelo Jean
// ---------------------------------------------------------------------------

/**
 * O tipo de um cartão ao Jean. Os cartões de COMANDO no ambiente (`executar_no_ambiente`, `enviar_ao_ambiente`, o plano de
 * publicação) saem como `pergunta` comum, com o botão "Executar" / "Executar o plano": contados à parte, porque é o número
 * que mostra se o ambiente de teste está pedindo um clique por `git fetch` (38 cartões na P1 da REIN, 26/10).
 */
export function tipoDoCartao(ev) {
  const tipo = ev.tipo ?? 'pergunta'
  if (
    tipo === 'pergunta' &&
    Array.isArray(ev.opcoes) &&
    ev.opcoes.some((o) => /^executar( o plano)?$/i.test(String(o?.rotulo ?? '').trim()))
  )
    return 'comando-no-ambiente'
  return tipo
}

/** Cada `pergunta` com a sua `resposta` (pelo `id`). Resposta `previa` (o /exec-plan) é decisão que já veio no pedido, não espera. */
export function esperasDoJean(eventos, fimMs) {
  const respostas = new Map()
  for (const ev of eventos)
    if (ev.event === 'resposta' && !ev.previa && ev.id !== undefined)
      respostas.set(String(ev.id), ev)
  const previas = eventos.filter((e) => e.event === 'resposta' && e.previa).length
  const lista = []
  for (const ev of eventos) {
    if (ev.event !== 'pergunta') continue
    const inicio = tempoDe(ev)
    if (inicio === null) continue
    const resp = respostas.get(String(ev.id))
    const fimResp = resp ? tempoDe(resp) : null
    const fim = fimResp ?? fimMs
    const texto = String(ev.frase ?? ev.texto ?? '')
      .replace(/\s+/g, ' ')
      .trim()
    lista.push({
      id: String(ev.id),
      tipo: tipoDoCartao(ev),
      inicio,
      fim: Math.max(fim, inicio),
      ms: Math.max(0, fim - inicio),
      respondida: !!resp,
      aprovado: resp ? (resp.aprovado ?? null) : null,
      texto: texto.slice(0, 90)
    })
  }
  return {
    lista,
    totalMs: somar(lista.map((e) => e.ms)),
    previas,
    intervalos: unir(lista.map((e) => [e.inicio, e.fim]))
  }
}

// ---------------------------------------------------------------------------
// Ciclo de cada fase: do executar_fase ao julgar_fase/marcar_fase
// ---------------------------------------------------------------------------

function ciclosDasFases(eventos) {
  const abertas = new Map()
  const ciclos = new Map()
  for (const ev of eventos) {
    if (ev.event !== 'ferramenta-inicio') continue
    const nome = curto(ev.nome)
    const t = tempoDe(ev)
    if (t === null) continue
    if (nome === 'executar_fase' && Number.isInteger(ev.input?.numero))
      abertas.set(ev.input.numero, t)
    else if (nome === 'executar_fases' && Array.isArray(ev.input?.numeros))
      for (const n of ev.input.numeros) abertas.set(n, t)
    else if (
      (nome === 'julgar_fase' || nome === 'marcar_fase') &&
      Number.isInteger(ev.input?.numero) &&
      abertas.has(ev.input.numero)
    ) {
      const c = ciclos.get(ev.input.numero) ?? { ms: 0, vezes: 0 }
      c.ms += t - abertas.get(ev.input.numero)
      c.vezes += 1
      ciclos.set(ev.input.numero, c)
      abertas.delete(ev.input.numero)
    }
  }
  return ciclos
}

// ---------------------------------------------------------------------------
// A análise (pura: recebe o que `carregarAtividade` leu)
// ---------------------------------------------------------------------------

export function analisar({
  atividade: a,
  eventos: todos,
  spec = null,
  plano = null,
  qa = null,
  pendencias = null,
  triagem = null,
  prompts = [],
  fonteDoJsonl = null
}) {
  const eventos = [...todos].sort((x, y) => (x.seq ?? 0) - (y.seq ?? 0))
  const avisos = []
  const tempos = eventos.map(tempoDe).filter((t) => t !== null)
  const primeiroEvento = tempos.length ? Math.min(...tempos) : null
  const ultimoEvento = tempos.length ? Math.max(...tempos) : null
  const criada = Date.parse(a.criadaEm)
  const concluida = Date.parse(a.concluidaEm)
  // A PO começa antes do `iniciar_atividade` gravar a criação; o relógio da atividade parte do que vier primeiro.
  const inicioMs = Number.isFinite(criada)
    ? primeiroEvento !== null
      ? Math.min(criada, primeiroEvento)
      : criada
    : primeiroEvento
  // Depois da conclusão ainda saem o juiz, o historiador e o `turno-fim`: não são tempo de trabalho da atividade.
  const fimMs = Number.isFinite(concluida) ? concluida : (ultimoEvento ?? inicioMs)
  if (!eventos.length)
    avisos.push(
      'sem JSONL da sessão: os blocos de tempo, pernas, esperas, contexto e recusas ficam vazios (só o atividade.json foi lido).'
    )

  const pernas = montarPernas(eventos, fimMs ?? 0)
  const esperas = esperasDoJean(eventos, fimMs ?? 0)

  // ----- o que ocupa a perna: ferramenta (união dos `ms`), espera pelo Jean e parada -----
  const intervalosDeFerramenta = unir(
    eventos.flatMap((ev) => {
      const t = tempoDe(ev)
      if (t === null || !Number.isFinite(ev.ms) || ev.ms <= 0) return []
      if (
        ev.event === 'ferramenta-resultado' &&
        String(ev.nome ?? '').startsWith('mcp__') &&
        !FILHOS.includes(ev.ator)
      )
        return [[t - ev.ms, t]]
      // O filho de uma fase já está dentro do `executar_fase`; a união resolve a sobreposição. O revisor de fundo roda EM
      // PARALELO com o modelo (não o faz esperar), então não é tempo de ferramenta.
      if (ev.event === 'fase-fim' && !ev.revisorFundo && ev.ator !== 'observador')
        return [[t - ev.ms, t]]
      return []
    })
  )
  const ferramentaSemEspera = subtrair(intervalosDeFerramenta, esperas.intervalos)
  const ocupado = unir([...intervalosDeFerramenta, ...esperas.intervalos])
  // Paradas: os buracos entre eventos consecutivos que nem ferramenta nem espera explicam.
  const paradas = []
  const ordenados = tempos.filter((t) => t <= (fimMs ?? Infinity)).sort((x, y) => x - y)
  for (let i = 1; i < ordenados.length; i++) {
    if (ordenados[i] - ordenados[i - 1] <= LIMITE_DE_PARADA_MS) continue
    for (const [x, y] of subtrair([[ordenados[i - 1], ordenados[i]]], ocupado))
      if (y - x >= LIMITE_DE_PARADA_MS) paradas.push([x, y])
  }
  const intervalosDeParada = unir(paradas)

  // ----- uso: custo por papel e contexto por chamada -----
  const usos = eventos
    .filter((e) => e.event === 'uso')
    .map((e) => ({ ev: e, t: tempoDe(e), ...lerUso(e) }))
  const custoPorPapelMedido = {}
  for (const u of usos)
    if (u.custo !== null && u.ev.ator)
      custoPorPapelMedido[u.ev.ator] = (custoPorPapelMedido[u.ev.ator] ?? 0) + u.custo

  const refusasTodas = eventos.filter((e) => e.event === 'ferramenta-resultado' && e.ok === false)
  const fasesFim = eventos.filter((e) => e.event === 'fase-fim')

  const pernasMedidas = pernas.map((p) => {
    const dentro = (ev) => {
      const t = tempoDe(ev)
      return (
        t !== null &&
        t >= p.inicio &&
        (t < p.fim || (p === pernas[pernas.length - 1] && t <= p.fim))
      )
    }
    const doEvento = eventos.filter(dentro)
    const dura = Math.max(0, p.fim - p.inicio)
    const chamadas = doEvento.filter(
      (e) => ehChamadaDePerna(e) && (p.legado || !e.ator || e.ator === p.papel)
    )
    const obs = chamadas.filter((e) => curto(e.nome) === 'observar_projeto').length
    const custoUsos = usos.filter(
      (u) => dentro(u.ev) && (p.legado ? !FILHOS.includes(u.ev.ator) : u.ev.ator === p.papel)
    )
    const temCusto = custoUsos.some((u) => u.custo !== null)
    const filhosNaPerna = fasesFim.filter(dentro)
    const ferr = comprimento(recortar(ferramentaSemEspera, p.inicio, p.fim))
    const esp = comprimento(recortar(esperas.intervalos, p.inicio, p.fim))
    const par = comprimento(recortar(subtrair(intervalosDeParada, ocupado), p.inicio, p.fim))
    const modelo = Math.max(
      0,
      dura - comprimento(recortar(unir([...ocupado, ...intervalosDeParada]), p.inicio, p.fim))
    )
    return {
      n: p.n,
      papel: p.papel,
      momento: p.momento,
      modelo: p.modelo,
      motivo: p.motivo,
      sessao: p.sessao,
      inicio: p.inicio,
      fim: p.fim,
      duracaoMs: dura,
      custoUsd: temCusto ? arredonda(somar(custoUsos.map((u) => u.custo))) : null,
      custoDosFilhosUsd: filhosNaPerna.length
        ? arredonda(somar(filhosNaPerna.map((e) => e.custoUsd)))
        : null,
      chamadas: chamadas.length,
      observacoes: obs,
      recusas: refusasTodas.filter((e) => dentro(e) && (p.legado || !e.ator || e.ator === p.papel))
        .length,
      ferramentaMs: ferr,
      esperaDoJeanMs: esp,
      paradaMs: par,
      modeloMs: modelo
    }
  })

  // ----- observações por momento (a régua do teto de observar_projeto) -----
  const observacoesPorMomento = {}
  for (const p of pernasMedidas) {
    const chave = p.momento ? `${p.papel}/${p.momento}` : p.papel
    observacoesPorMomento[chave] = (observacoesPorMomento[chave] ?? 0) + p.observacoes
  }

  // ----- fases -----
  const ciclos = ciclosDasFases(eventos)
  const emParalelo = new Set(
    eventos
      .filter((e) => e.event === 'paralelo-inicio')
      .flatMap((e) => (Array.isArray(e.fases) ? e.fases : []))
  )
  const origemDaFase = (f) => f.origem ?? (f.acrescentadaEm ? 'acrescentada' : 'plano')
  const fases = (a.fases ?? []).map((f) => {
    const n = f.numero
    const devs = fasesFim.filter(
      (e) => e.fase === n && !e.revisorFundo && e.ator !== 'revisor' && e.ator !== 'observador'
    )
    const comMs = devs.filter((e) => Number.isFinite(e.ms))
    const testes = eventos.filter((e) => e.event === 'teste-da-fase' && e.numero === n)
    const ultimoTeste = testes[testes.length - 1] ?? null
    const verifs = eventos.filter((e) => e.event === 'verificacao-da-fase' && e.numero === n)
    const ultimaVerif = verifs[verifs.length - 1] ?? null
    // Falha NOVA = o comando saiu com erro agora e passava antes da fase (`antes: 0`): a culpa é da fase. O que já falhava antes não é dela.
    const falhasDe = (ev) => {
      const rs = Array.isArray(ev.resultados) ? ev.resultados : []
      return {
        novas: rs.filter((r) => r.codigo !== 0 && r.antes === 0).map((r) => r.comando),
        jaFalhava: rs
          .filter((r) => r.codigo !== 0 && r.antes !== undefined && r.antes !== 0)
          .map((r) => r.comando),
        semLinhaDeBase: rs
          .filter((r) => r.codigo !== 0 && r.antes === undefined)
          .map((r) => r.comando),
        comandos: rs.length
      }
    }
    let verificacao = null
    if (ultimaVerif) {
      const ultima = falhasDe(ultimaVerif)
      verificacao = {
        novaFalha: ultima.novas.length > 0,
        ...ultima,
        // A tentativa de antes quebrou a verificação e a de agora não: a fase se corrigiu, mas custou uma volta.
        novaFalhaEmTentativaAnterior: verifs.slice(0, -1).some((v) => falhasDe(v).novas.length > 0)
      }
    }
    const modeloDoFim = [...devs].reverse().find((e) => e.modelo)?.modelo
    const chamadasDoDev = eventos.filter(
      (e) =>
        e.event === 'ferramenta-inicio' &&
        e.fase === n &&
        !String(e.nome ?? '').startsWith('mcp__') &&
        !(e.nome === 'observar_projeto' && !e.toolUseId)
    ).length
    const ciclo = ciclos.get(n)
    return {
      numero: n,
      nome: f.nome,
      origem: origemDaFase(f),
      repositorio: f.repositorio ?? null,
      kind:
        f.tipo === 'ambiente'
          ? 'ambiente'
          : f.documentacao
            ? 'documentacao'
            : f.so_comentario
              ? 'so_comentario'
              : null,
      estado: f.estado,
      tentativas: f.tentativa ?? (devs.length || null),
      devMs: comMs.length ? somar(comMs.map((e) => e.ms)) : null,
      devCustoUsd: devs.length ? arredonda(somar(devs.map((e) => e.custoUsd))) : null,
      cicloMs: ciclo ? ciclo.ms : null,
      testeCodigo: ultimoTeste ? ultimoTeste.codigo : null,
      testeRodadas: testes.length,
      verificacao,
      modelo: modeloCurto(f.modelo ?? modeloDoFim),
      emParalelo: emParalelo.has(n),
      chamadasDoDev
    }
  })

  // ----- contexto por chamada -----
  const agrupar = (chave) => {
    const g = new Map()
    for (const u of usos) {
      const k = chave(u)
      if (k === null || k === undefined) continue
      const x = g.get(k) ?? {
        chamadas: 0,
        maxCacheLeitura: 0,
        somaCacheLeitura: 0,
        custoUsd: 0,
        comCusto: false,
        acima: 0
      }
      x.chamadas++
      x.maxCacheLeitura = Math.max(x.maxCacheLeitura, u.cacheLeitura)
      x.somaCacheLeitura += u.cacheLeitura
      if (u.custo !== null) {
        x.custoUsd += u.custo
        x.comCusto = true
      }
      if (u.cacheLeitura > LIMITE_DE_CONTEXTO) x.acima++
      g.set(k, x)
    }
    return [...g.entries()]
      .map(([k, x]) => ({
        chave: k,
        chamadas: x.chamadas,
        maxCacheLeitura: x.maxCacheLeitura,
        mediaCacheLeitura: Math.round(x.somaCacheLeitura / x.chamadas),
        custoUsd: x.comCusto ? arredonda(x.custoUsd) : null,
        acimaDoLimite: x.acima,
        alerta: x.maxCacheLeitura > LIMITE_DE_CONTEXTO
      }))
      .sort(
        (p, q) =>
          ordemDoPapel(p.chave) - ordemDoPapel(q.chave) ||
          String(p.chave).localeCompare(String(q.chave), 'pt', { numeric: true })
      )
  }
  const contexto = {
    limite: LIMITE_DE_CONTEXTO,
    porPapel: agrupar((u) => u.ev.ator ?? 'sem-ator'),
    porFase: agrupar((u) =>
      Number.isInteger(u.ev.fase) && (u.ev.ator === 'executor' || !u.ev.ator) ? u.ev.fase : null
    ),
    chamadas: usos.length,
    maxCacheLeitura: usos.length ? Math.max(...usos.map((u) => u.cacheLeitura)) : null
  }

  // ----- recusas -----
  const porPapelEFerr = new Map()
  const exemplos = []
  for (const ev of refusasTodas) {
    const papel = ev.ator ?? pernaEm(pernas, tempoDe(ev))?.papel ?? '?'
    const ferr = curto(ev.nome)
    const k = `${papel}\u0000${ferr}`
    porPapelEFerr.set(k, (porPapelEFerr.get(k) ?? 0) + 1)
    exemplos.push({
      papel,
      ferramenta: ferr,
      comeco: String(ev.resumo ?? '')
        .replace(/\s+/g, ' ')
        .slice(0, 110)
    })
  }
  const recusas = {
    total: refusasTodas.length,
    porPapel: contar(exemplos.map((e) => e.papel)),
    porFerramenta: contar(exemplos.map((e) => e.ferramenta)),
    porPapelEFerramenta: [...porPapelEFerr.entries()]
      .map(([k, n]) => ({ papel: k.split('\u0000')[0], ferramenta: k.split('\u0000')[1], n }))
      .sort((x, y) => y.n - x.n),
    tetosDeObservacao: eventos.filter((e) => e.event === 'observacao-recusada').length,
    exemplos: exemplos.slice(0, 12)
  }

  // ----- QA -----
  const criteriosDaSpec = new Map((spec?.criterios ?? plano?.criterios ?? []).map((c) => [c.id, c]))
  const criteriosDaQa = Array.isArray(qa?.criterios) ? qa.criterios : []
  const eventosDeTela = eventos.filter((e) => e.event === 'tela')
  const eventosDeApi = eventos.filter((e) => e.event === 'api')
  const doAtorQa = (e) => !e.ator || e.ator === 'qa'
  const qaRelatorio = {
    existe: !!qa || !!a.qa,
    exigida: a.qa?.exigida ?? null,
    motivo: a.qa?.motivo ?? null,
    rodadas: a.qa?.rodada ?? qa?.rodada ?? null,
    veredito: a.qa?.ultimoVeredito ?? qa?.veredito ?? null,
    criterios: criteriosDaQa.map((c) => ({
      id: c.id,
      provaPor: criteriosDaSpec.get(c.id)?.provaPor ?? null,
      resultado: c.resultado,
      prova: c.prova ?? null,
      detalhe: String(c.como ?? c.oQueVi ?? c.porque ?? '')
        .replace(/\s+/g, ' ')
        .slice(0, 100),
      semProva: c.resultado === 'passou' && !c.prova
    })),
    provados: criteriosDaQa.filter((c) => c.resultado === 'passou').length,
    total: criteriosDaQa.length || criteriosDaSpec.size || (a.criterios ?? []).length,
    notas: Array.isArray(qa?.notas) ? qa.notas.length : 0,
    provasDeTela: eventosDeTela.filter(doAtorQa).length,
    provasDeTelaOk: eventosDeTela.filter(doAtorQa).filter((e) => e.ok === true).length,
    provasDeApi: eventosDeApi.filter(doAtorQa).length,
    vereditos: eventos
      .filter((e) => e.event === 'qa-veredito')
      .map((e) => ({
        rodada: e.rodada ?? null,
        veredito: e.veredito,
        provados: e.provados ?? null,
        total: e.total ?? null
      }))
  }

  // ----- cabeçalho -----
  const conducaoPorPapel = a.custoPorPapelUsd ?? null
  const somaDaConducao = conducaoPorPapel ? somar(Object.values(conducaoPorPapel)) : null
  const conducao = somaDaConducao ?? a.custoConducaoUsd ?? null
  // Atividade gravada antes do G.25 §11 (rodada 4e) só tem `custoTotalUsd`, que então era SÓ o das fases (`lerEstado` do app migra do mesmo jeito):
  // o total de verdade é esse valor mais a condução. Conferido contra a soma dos fase-fim da fixture laboratorio-2026-09-14.
  const antigo = !Number.isFinite(a.custoFasesUsd) && Number.isFinite(a.custoTotalUsd)
  const fasesUsd = Number.isFinite(a.custoFasesUsd)
    ? a.custoFasesUsd
    : antigo
      ? a.custoTotalUsd
      : null
  const total = antigo
    ? arredonda(fasesUsd + (conducao ?? 0))
    : Number.isFinite(a.custoTotalUsd)
      ? arredonda(a.custoTotalUsd)
      : fasesUsd !== null || conducao !== null
        ? arredonda((fasesUsd ?? 0) + (conducao ?? 0))
        : null
  const estados = []
  for (const ev of eventos) {
    const e = ev.event === 'atividade' ? ev.resumo?.estado : null
    if (e && estados[estados.length - 1] !== e) estados.push(e)
  }
  if (a.estado && estados[estados.length - 1] !== a.estado) estados.push(a.estado)
  const dosPlano = fases.filter((f) => f.origem === 'plano')
  const acrescentadas = fases.filter((f) => f.origem !== 'plano')
  const porOrigem = contar(acrescentadas.map((f) => f.origem))
  const reviewsFinais = eventos.filter((e) => e.event === 'review-veredito' && e.tipo === 'final')
  const duracao = inicioMs !== null && fimMs !== null ? Math.max(0, fimMs - inicioMs) : null
  const cartoes = contar(eventos.filter((e) => e.event === 'pergunta').map(tipoDoCartao))
  const permissoesPedidas = eventos.filter((e) => e.event === 'permissao-pedido').length
  const listaDePendencias = Array.isArray(pendencias?.pendencias)
    ? pendencias.pendencias
    : Array.isArray(a.pendencias)
      ? a.pendencias
      : []
  const eventoDePendencias = eventos.filter((e) => e.event === 'pendencias-registradas')
  const custoDosFilhos = somar(fasesFim.map((e) => e.custoUsd))
  const cabecalho = {
    titulo: a.titulo,
    slug: a.slug,
    projeto: a.apelido,
    tipo: a.tipo ?? null,
    porte: a.porte ?? null,
    estado: a.estado,
    estados,
    criadaEm: a.criadaEm ?? null,
    concluidaEm: a.concluidaEm ?? null,
    duracaoMs: duracao,
    esperaDoJeanMs: esperas.totalMs,
    duracaoSemEsperaMs: duracao !== null ? Math.max(0, duracao - esperas.totalMs) : null,
    paradaMs: comprimento(intervalosDeParada),
    custo: {
      totalUsd: total,
      fasesUsd,
      conducaoUsd: conducao,
      conducaoPct: total ? arredonda((conducao ?? 0) / total, 4) : null,
      conducaoFonte:
        somaDaConducao !== null
          ? 'custoPorPapelUsd'
          : a.custoConducaoUsd !== undefined
            ? 'custoConducaoUsd (pode ser só a última perna: atividade de antes de 28/10)'
            : null,
      porPapel: conducaoPorPapel
        ? Object.entries(conducaoPorPapel).map(([papel, usd]) => ({
            papel,
            usd: arredonda(usd),
            pct: somaDaConducao ? arredonda(usd / somaDaConducao, 4) : null
          }))
        : [],
      porPapelMedidoNosEventos: Object.fromEntries(
        Object.entries(custoPorPapelMedido).map(([k, v]) => [k, arredonda(v)])
      ),
      dosFilhosNosEventosUsd: fasesFim.length ? arredonda(custoDosFilhos) : null
    },
    fases: {
      total: fases.length,
      noPlano: dosPlano.length,
      noPlanoAprovado: Array.isArray(plano?.fases) ? plano.fases.length : null,
      acrescentadas: acrescentadas.length,
      acrescentadasPorOrigem: porOrigem,
      documentacaoOuComentario: fases.filter(
        (f) => f.kind === 'documentacao' || f.kind === 'so_comentario'
      ).length,
      emParalelo: fases.filter((f) => f.emParalelo).length,
      gruposParalelos: a.paralelizavel ?? plano?.paralelizavel ?? null
    },
    tentativas: {
      total: somar(fases.map((f) => f.tentativas)),
      repetidas: somar(fases.map((f) => (f.tentativas ?? 1) - 1)),
      fasesRepetidas: fases.filter((f) => (f.tentativas ?? 1) > 1).map((f) => f.numero)
    },
    triagens: a.triagens ?? eventos.filter((e) => e.event === 'triagem-pedida').length,
    correcoesDoTechlead:
      a.correcoesDoTechlead ?? eventos.filter((e) => e.event === 'correcao-do-techlead').length,
    reviews: {
      finais: a.totalReviewsFinais ?? reviewsFinais.length,
      sinteses: reviewsFinais.filter((e) => e.sintese).length,
      parciais: eventos.filter((e) => e.event === 'review-veredito' && e.tipo !== 'final').length,
      achados: reviewsFinais.map((e) => e.achados ?? null)
    },
    qa: {
      rodadas: qaRelatorio.rodadas,
      veredito: qaRelatorio.veredito,
      provados: qaRelatorio.provados,
      total: qaRelatorio.total,
      exigida: qaRelatorio.exigida
    },
    documentacoes: (a.documentacoes ?? []).length,
    pendencias:
      listaDePendencias.length ||
      (eventoDePendencias.length ? somar(eventoDePendencias.map((e) => e.quantas)) : 0),
    pendenciasComAtividade: listaDePendencias.filter((p) => p.subAtividade).length,
    cartoesAoJean: {
      total: Object.values(cartoes).reduce((s, n) => s + n, 0) + permissoesPedidas,
      porTipo: {
        ...cartoes,
        ...(permissoesPedidas ? { 'permissao-pedido': permissoesPedidas } : {})
      },
      comandosNoAmbiente: cartoes['comando-no-ambiente'] ?? 0,
      respostasPrevias: esperas.previas
    },
    observacoes: {
      total: somar(Object.values(observacoesPorMomento)),
      porMomento: observacoesPorMomento
    },
    recusas: recusas.total,
    maiorCacheLeitura: contexto.maxCacheLeitura,
    pernas: pernas.length,
    prompts: {
      arquivos: prompts.length,
      bytes: somar(prompts.map((p) => p.tamanho)),
      maior: prompts.length ? [...prompts].sort((x, y) => y.tamanho - x.tamanho)[0] : null
    }
  }

  // ----- conferência: o JSONL contra o atividade.json -----
  const conferencia = []
  if (fasesFim.length && fasesUsd !== null) {
    const d = custoDosFilhos - fasesUsd
    conferencia.push({
      item: 'soma dos fase-fim.custoUsd × custoFasesUsd',
      eventos: arredonda(custoDosFilhos),
      atividade: arredonda(fasesUsd),
      diferenca: arredonda(d),
      ok: Math.abs(d) < 0.05
    })
  }
  if (somaDaConducao !== null && a.custoConducaoUsd !== undefined) {
    const d = somaDaConducao - a.custoConducaoUsd
    conferencia.push({
      item: 'soma de custoPorPapelUsd × custoConducaoUsd',
      eventos: arredonda(somaDaConducao),
      atividade: arredonda(a.custoConducaoUsd),
      diferenca: arredonda(d),
      ok: Math.abs(d) < 0.05
    })
  }
  if (Number.isFinite(a.custoTotalUsd) && fasesUsd !== null && !antigo) {
    const d = a.custoTotalUsd - fasesUsd - (a.custoConducaoUsd ?? 0)
    conferencia.push({
      item: 'custoTotalUsd × custoFasesUsd + custoConducaoUsd',
      eventos: arredonda(fasesUsd + (a.custoConducaoUsd ?? 0)),
      atividade: arredonda(a.custoTotalUsd),
      diferenca: arredonda(d),
      ok: Math.abs(d) < 0.05
    })
  }
  if (Array.isArray(plano?.fases))
    conferencia.push({
      item: 'fases do plano.json × fases do plano em atividade.json',
      eventos: plano.fases.length,
      atividade: dosPlano.length,
      diferenca: dosPlano.length - plano.fases.length,
      ok: dosPlano.length === plano.fases.length
    })
  if (Number.isFinite(a.triagens)) {
    const n = eventos.filter((e) => e.event === 'triagem-pedida').length
    if (eventos.length)
      conferencia.push({
        item: 'triagens: eventos × atividade.json',
        eventos: n,
        atividade: a.triagens,
        diferenca: n - a.triagens,
        ok: n === a.triagens
      })
  }

  return {
    fonteDoJsonl,
    eventos: eventos.length,
    avisos,
    cabecalho,
    pernas: pernasMedidas,
    esperas: {
      lista: esperas.lista.map(({ id, tipo, inicio, ms, respondida, aprovado, texto }) => ({
        id,
        tipo,
        inicio,
        ms,
        respondida,
        aprovado,
        texto
      })),
      totalMs: esperas.totalMs,
      previas: esperas.previas
    },
    paradas: paradas.map(([x, y]) => ({ inicio: x, fim: y, ms: y - x })),
    fases,
    contexto,
    recusas,
    qa: qaRelatorio,
    triagem: triagem
      ? {
          id: triagem.id ?? null,
          aberta: !triagem.resposta,
          fase: triagem.fase ?? null,
          decisao: triagem.resposta?.decisao ?? null
        }
      : null,
    conferencia
  }
}

/** Papéis da condução primeiro (na ordem do fluxo), depois os filhos; fase (número) fica na ordem natural. */
function ordemDoPapel(chave) {
  const i = [...PAPEIS, ...FILHOS].indexOf(chave)
  return i >= 0 ? i : 99
}

function contar(itens) {
  const r = {}
  for (const x of itens) r[x] = (r[x] ?? 0) + 1
  return r
}

// ---------------------------------------------------------------------------
// Formatação em texto
// ---------------------------------------------------------------------------

const ND = 'n/d'
export function fmtDur(ms) {
  if (!Number.isFinite(ms)) return ND
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  const rs = s % 60
  if (m < 60) return `${m}m${String(rs).padStart(2, '0')}s`
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}m`
}
export const fmtMin = (ms) =>
  Number.isFinite(ms) ? `${(ms / MIN).toFixed(1).replace('.', ',')} min` : ND
export function fmtUsd(x) {
  if (!Number.isFinite(x)) return ND
  return `US$ ${x.toFixed(Math.abs(x) < 0.1 && x !== 0 ? 3 : 2).replace('.', ',')}`
}
const fmtPct = (x) => (Number.isFinite(x) ? `${(x * 100).toFixed(0)}%` : ND)
export function fmtTokens(n) {
  if (!Number.isFinite(n)) return ND
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2).replace('.', ',')} mi`
  if (n >= 1000) return `${Math.round(n / 1000)} mil`
  return String(n)
}
const hora = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString().slice(11, 19) : ND)
const dataHora = (iso) => {
  const t = Date.parse(iso)
  return Number.isFinite(t) ? new Date(t).toISOString().replace('T', ' ').slice(0, 16) + 'Z' : ND
}
const ou = (x) => (x === null || x === undefined || x === '' ? ND : x)

/** Tabela de colunas alinhadas. `cols`: `{ t: título, d: true para alinhar à direita }`. */
export function tabela(cols, linhas) {
  const txt = linhas.map((l) => cols.map((_, i) => String(l[i] ?? '')))
  const larg = cols.map((c, i) => Math.max(c.t.length, ...txt.map((l) => l[i].length)))
  const cel = (s, i) => (cols[i].d ? s.padStart(larg[i]) : s.padEnd(larg[i]))
  return [
    cols
      .map((c, i) => cel(c.t, i))
      .join('  ')
      .trimEnd(),
    larg
      .map((w) => '-'.repeat(w))
      .join('  ')
      .trimEnd(),
    ...txt.map((l) =>
      l
        .map((s, i) => cel(s, i))
        .join('  ')
        .trimEnd()
    )
  ].map((l) => '  ' + l)
}

const pares = (obj) =>
  Object.entries(obj ?? {})
    .map(([k, v]) => `${k} ${v}`)
    .join(' · ')

export function formatarTexto(r) {
  const c = r.cabecalho
  const L = []
  const titulo = (t) => L.push('', `## ${t}`)
  // Rótulo alinhado numa coluna só: o olho acha a medida sem caçar.
  const kv = (rot, texto) => L.push(`${rot.padEnd(18)}${texto}`)
  L.push(`# ${c.titulo}`)
  for (const av of r.avisos) L.push(`! ${av}`)
  kv('slug', `${c.slug}`)
  kv(
    'projeto',
    `${c.projeto}   tipo/porte ${c.tipo || c.porte ? `${ou(c.tipo)}/${ou(c.porte)}` : ND}   estado ${c.estado}`
  )
  kv('estados', `${c.estados.length ? c.estados.join(' → ') : ND}`)
  kv(
    'criada',
    `${dataHora(c.criadaEm)}  →  concluída ${c.concluidaEm ? dataHora(c.concluidaEm) : '(em curso)'}`
  )
  kv(
    'duração',
    `${fmtDur(c.duracaoMs)} no total · ${fmtMin(c.esperaDoJeanMs)} esperando o Jean · ${fmtDur(c.duracaoSemEsperaMs)} sem as esperas${c.paradaMs ? ` · ${fmtMin(c.paradaMs)} parada sem evento (queda/reinício?)` : ''}`
  )
  kv(
    'custo',
    `${fmtUsd(c.custo.totalUsd)} = fases e reviews ${fmtUsd(c.custo.fasesUsd)} + condução ${fmtUsd(c.custo.conducaoUsd)} (${fmtPct(c.custo.conducaoPct)})`
  )
  if (c.custo.porPapel.length)
    kv(
      'condução',
      `${c.custo.porPapel.map((p) => `${p.papel} ${fmtUsd(p.usd)} (${fmtPct(p.pct)})`).join(' · ')}`
    )
  else {
    // Sem `custoPorPapelUsd` no atividade.json (atividade de antes do G.29), os eventos `uso` ainda dão a conta por papel, se existirem.
    const medido = Object.entries(c.custo.porPapelMedidoNosEventos).filter(([papel]) =>
      ['po', 'arquiteta', 'techlead', 'qa'].includes(papel)
    )
    kv(
      'condução',
      medido.length
        ? `por papel (medido nos eventos uso, o atividade.json não tem custoPorPapelUsd): ${medido.map(([papel, usd]) => `${papel} ${fmtUsd(usd)}`).join(' · ')}`
        : `por papel: ${ND} (o atividade.json não tem custoPorPapelUsd e o log não tem eventos uso)`
    )
  }
  if (c.custo.conducaoFonte && !c.custo.porPapel.length) kv('', `fonte: ${c.custo.conducaoFonte}`)
  const f = c.fases
  kv(
    'fases',
    `${f.total} (plano ${f.noPlano}${f.noPlanoAprovado !== null ? `, aprovado com ${f.noPlanoAprovado}` : ''}; acrescentadas ${f.acrescentadas}${f.acrescentadas ? ` [${pares(f.acrescentadasPorOrigem)}]` : ''}; doc/comentário ${f.documentacaoOuComentario}; em paralelo ${f.emParalelo})${f.gruposParalelos?.length ? ` grupos ${JSON.stringify(f.gruposParalelos)}` : ''}`
  )
  kv(
    'tentativas',
    `${c.tentativas.total} (repetidas ${c.tentativas.repetidas}${c.tentativas.fasesRepetidas.length ? ` nas fases ${c.tentativas.fasesRepetidas.join(', ')}` : ''}) · triagens ${c.triagens} · correções do techlead ${c.correcoesDoTechlead}`
  )
  kv(
    'reviews',
    `${c.reviews.finais} finais (${c.reviews.sinteses} síntese) · ${c.reviews.parciais} parciais${
      c.reviews.achados.filter(Boolean).length
        ? ' · achados ' +
          c.reviews.achados
            .filter(Boolean)
            .map((x) => `b${x.bloqueia ?? 0}/c${x.corrige ?? 0}/n${x.nit ?? 0}`)
            .join(' → ')
        : ''
    }`
  )
  kv(
    'QA',
    r.qa.existe
      ? `${c.qa.exigida === null ? ND : c.qa.exigida ? 'exigida' : 'não exigida'} · rodadas ${ou(c.qa.rodadas)} · veredito ${ou(c.qa.veredito)} · ${c.qa.provados} de ${c.qa.total} critérios provados`
      : 'sem QA nesta atividade (fluxo anterior ao G.29 ou qa: false)'
  )
  kv(
    'documentações',
    `${c.documentacoes} · pendências ${c.pendencias}${c.pendenciasComAtividade ? ` (${c.pendenciasComAtividade} viraram atividade)` : ''}`
  )
  kv(
    'cartões ao Jean',
    `${c.cartoesAoJean.total}${Object.keys(c.cartoesAoJean.porTipo).length ? ` (${pares(c.cartoesAoJean.porTipo)})` : ''}${c.cartoesAoJean.respostasPrevias ? ` · ${c.cartoesAoJean.respostasPrevias} gate(s) já respondido(s) no pedido` : ''}`
  )
  kv(
    'observar_projeto',
    `${c.observacoes.total}${Object.keys(c.observacoes.porMomento).length ? ` (${pares(c.observacoes.porMomento)})` : ''} · recusas ${c.recusas} · maior cacheLeitura ${fmtTokens(c.maiorCacheLeitura)}`
  )
  if (c.prompts.arquivos)
    kv(
      'prompts',
      `${c.prompts.arquivos} arquivos gravados, ${Math.round(c.prompts.bytes / 1024)} KB (o maior: ${c.prompts.maior.nome}, ${Math.round(c.prompts.maior.tamanho / 1024)} KB)`
    )
  if (r.fonteDoJsonl) kv('jsonl', `${r.fonteDoJsonl} (${r.eventos} eventos desta atividade)`)

  titulo('1. Pernas')
  if (!r.pernas.length) L.push('  (nenhuma)')
  else {
    L.push(
      ...tabela(
        [
          { t: '#', d: true },
          { t: 'papel/momento' },
          { t: 'modelo' },
          { t: 'sessão' },
          { t: 'início' },
          { t: 'duração', d: true },
          { t: 'custo', d: true },
          { t: 'filhos', d: true },
          { t: 'chamadas', d: true },
          { t: 'observar', d: true },
          { t: 'recusas', d: true }
        ],
        r.pernas.map((p) => [
          p.n,
          p.momento ? `${p.papel}/${p.momento}` : p.papel,
          ou(modeloCurto(p.modelo)),
          ou(p.sessao),
          hora(p.inicio),
          fmtDur(p.duracaoMs),
          fmtUsd(p.custoUsd),
          fmtUsd(p.custoDosFilhosUsd),
          p.chamadas,
          p.observacoes,
          p.recusas
        ])
      )
    )
    L.push(
      '  custo = condução da perna (eventos uso do papel); filhos = devs e revisores (fase-fim) que terminaram na perna.'
    )
  }

  titulo('2. Tempo de modelo × ferramenta por perna')
  if (r.pernas.length) {
    L.push(
      ...tabela(
        [
          { t: '#', d: true },
          { t: 'papel/momento' },
          { t: 'duração', d: true },
          { t: 'modelo', d: true },
          { t: 'ferramenta', d: true },
          { t: 'esp. Jean', d: true },
          { t: 'parada', d: true },
          { t: '% modelo', d: true }
        ],
        r.pernas.map((p) => [
          p.n,
          p.momento ? `${p.papel}/${p.momento}` : p.papel,
          fmtDur(p.duracaoMs),
          fmtDur(p.modeloMs),
          fmtDur(p.ferramentaMs),
          fmtDur(p.esperaDoJeanMs),
          p.paradaMs ? fmtDur(p.paradaMs) : '-',
          p.duracaoMs ? fmtPct(p.modeloMs / p.duracaoMs) : ND
        ])
      )
    )
    const t = (k) => somar(r.pernas.map((p) => p[k]))
    L.push(
      `  total: modelo ${fmtDur(t('modeloMs'))} · ferramenta ${fmtDur(t('ferramentaMs'))} (inclui o dev dentro de executar_fase) · espera do Jean ${fmtDur(t('esperaDoJeanMs'))} · parada ${fmtDur(t('paradaMs'))}`
    )
    L.push(
      '  ferramenta = união dos ms de ferramenta-resultado e fase-fim, sem a espera do Jean; modelo = duração − ferramenta − espera − parada.'
    )
  }
  for (const p of r.paradas)
    L.push(`  parada: ${hora(p.inicio)} → ${hora(p.fim)} (${fmtMin(p.ms)} sem nenhum evento)`)

  titulo('3. Esperas pelo Jean')
  if (!r.esperas.lista.length)
    L.push(
      `  nenhuma pergunta no log${r.esperas.previas ? ` (${r.esperas.previas} gate(s) respondido(s) já no pedido)` : ''}`
    )
  else {
    L.push(
      ...tabela(
        [
          { t: 'tipo' },
          { t: 'a partir de' },
          { t: 'minutos', d: true },
          { t: 'resposta' },
          { t: 'sobre' }
        ],
        r.esperas.lista.map((e) => [
          e.tipo,
          hora(e.inicio),
          fmtMin(e.ms).replace(' min', ''),
          e.respondida
            ? e.tipo.startsWith('gate-')
              ? e.aprovado === true
                ? 'aprovou'
                : 'não aprovou'
              : 'respondeu'
            : 'SEM RESPOSTA',
          e.texto
        ])
      )
    )
    L.push(`  total: ${fmtMin(r.esperas.totalMs)} em ${r.esperas.lista.length} cartão(ões)`)
  }

  titulo('4. Fases')
  if (!r.fases.length) L.push('  (a atividade não tem fases)')
  else {
    L.push(
      ...tabela(
        [
          { t: 'nº', d: true },
          { t: 'fase' },
          { t: 'origem' },
          { t: 'repo' },
          { t: 'tent', d: true },
          { t: 'dev', d: true },
          { t: 'custo dev', d: true },
          { t: 'ciclo', d: true },
          { t: 'teste' },
          { t: 'verificação' },
          { t: 'modelo' },
          { t: 'ferr. dev', d: true }
        ],
        r.fases.map((f) => [
          f.numero,
          (f.nome ?? '').slice(0, 34) +
            (f.kind ? ` [${f.kind}]` : '') +
            (f.emParalelo ? ' ||' : ''),
          f.origem,
          ou(f.repositorio),
          ou(f.tentativas),
          fmtDur(f.devMs),
          fmtUsd(f.devCustoUsd),
          fmtDur(f.cicloMs),
          f.testeCodigo === null ? ND : f.testeCodigo === 0 ? 'ok' : `exit ${f.testeCodigo}`,
          !f.verificacao
            ? ND
            : f.verificacao.novaFalha
              ? `NOVA FALHA (${f.verificacao.novas.join('; ').slice(0, 30)})`
              : f.verificacao.jaFalhava.length
                ? 'já falhava'
                : f.verificacao.semLinhaDeBase.length
                  ? 'falhou (sem base)'
                  : f.verificacao.novaFalhaEmTentativaAnterior
                    ? 'ok (falhou antes)'
                    : 'ok',
          ou(f.modelo),
          f.chamadasDoDev || ND
        ])
      )
    )
    L.push(
      '  dev = duração do executor (fase-fim.ms, somando tentativas); ciclo = do executar_fase ao julgar_fase/marcar_fase; teste = código do teste-da-fase; || = rodou em paralelo.'
    )
  }

  titulo(`5. Contexto por chamada (cacheLeitura; alerta acima de ${fmtTokens(LIMITE_DE_CONTEXTO)})`)
  if (!r.contexto.chamadas)
    L.push('  sem eventos "uso" neste log (atividade de antes da instrumentação de 22/10)')
  else {
    const linhasDe = (xs) =>
      xs.map((x) => [
        String(x.chave),
        x.chamadas,
        fmtTokens(x.maxCacheLeitura),
        fmtTokens(x.mediaCacheLeitura),
        fmtUsd(x.custoUsd),
        x.alerta ? `ALERTA (${x.acimaDoLimite} chamada(s))` : ''
      ])
    const cols = (nome) => [
      { t: nome },
      { t: 'chamadas', d: true },
      { t: 'maior', d: true },
      { t: 'média', d: true },
      { t: 'custo', d: true },
      { t: '' }
    ]
    L.push('  por papel:', ...tabela(cols('papel'), linhasDe(r.contexto.porPapel)))
    if (r.contexto.porFase.length)
      L.push('  por fase (dev):', ...tabela(cols('fase'), linhasDe(r.contexto.porFase)))
  }

  titulo('6. Recusas')
  if (!r.recusas.total)
    L.push(
      `  nenhuma ferramenta recusada${r.recusas.tetosDeObservacao ? ` (tetos de observação: ${r.recusas.tetosDeObservacao})` : ''}`
    )
  else {
    L.push(
      ...tabela(
        [{ t: 'papel' }, { t: 'ferramenta' }, { t: 'recusas', d: true }],
        r.recusas.porPapelEFerramenta.map((x) => [x.papel, x.ferramenta, x.n])
      )
    )
    L.push(
      `  total ${r.recusas.total} · por papel: ${pares(r.recusas.porPapel)}${r.recusas.tetosDeObservacao ? ` · tetos de observação: ${r.recusas.tetosDeObservacao}` : ''}`
    )
    L.push('  o começo do motivo:')
    for (const e of r.recusas.exemplos) L.push(`    [${e.papel}] ${e.ferramenta}: ${e.comeco}`)
  }

  titulo('7. QA')
  const q = r.qa
  if (!q.existe) L.push('  sem QA nesta atividade')
  else {
    L.push(
      `  ${q.exigida === null ? ND : q.exigida ? 'exigida' : 'não exigida'}${q.motivo ? ` (${q.motivo})` : ''} · rodadas ${ou(q.rodadas)} · veredito ${ou(q.veredito)} · provas de tela ${q.provasDeTela} (${q.provasDeTelaOk} ok) · provas de API ${q.provasDeApi} · notas ${q.notas}`
    )
    if (q.vereditos.length)
      L.push(
        `  vereditos: ${q.vereditos.map((v) => `rodada ${ou(v.rodada)} ${v.veredito}${v.provados !== null ? ` (${v.provados}/${v.total})` : ''}`).join(' → ')}`
      )
    if (q.criterios.length)
      L.push(
        ...tabela(
          [
            { t: 'critério' },
            { t: 'provaPor' },
            { t: 'resultado' },
            { t: 'prova' },
            { t: 'o que a QA viu' }
          ],
          q.criterios.map((k) => [
            k.id,
            ou(k.provaPor),
            k.resultado + (k.semProva ? ' (SEM PROVA)' : ''),
            ou(k.prova),
            k.detalhe
          ])
        )
      )
    else L.push('  sem qa.json nesta pasta: os critérios por resultado não estão disponíveis')
  }
  if (r.triagem)
    L.push(
      '',
      `triagem.json: ${r.triagem.aberta ? 'ABERTA' : 'respondida'} (fase ${ou(r.triagem.fase)}${r.triagem.decisao ? `, decisão ${r.triagem.decisao}` : ''})`
    )

  titulo('8. Conferência com o atividade.json')
  if (!r.conferencia.length) L.push('  nada a conferir (faltam eventos ou campos)')
  else
    for (const x of r.conferencia)
      L.push(
        `  ${x.ok ? 'ok ' : 'DIVERGE'}  ${x.item}: ${ou(x.eventos)} × ${ou(x.atividade)} (dif. ${ou(x.diferenca)})`
      )
  return L.join('\n') + '\n'
}

// ---------------------------------------------------------------------------
// Comparação lado a lado (--contra)
// ---------------------------------------------------------------------------

/** Os números do cabeçalho em ordem fixa — as duas colunas da comparação e a lista do `--json` partem daqui. */
export function numerosDoCabecalho(r) {
  const c = r.cabecalho
  const pr = (papel) => c.custo.porPapel.find((p) => p.papel === papel)?.usd ?? null
  const mom = (k) => c.observacoes.porMomento[k] ?? null
  return [
    ['duração total', c.duracaoMs, fmtDur],
    ['  esperas pelo Jean', c.esperaDoJeanMs, fmtDur],
    ['  sem as esperas', c.duracaoSemEsperaMs, fmtDur],
    ['custo total', c.custo.totalUsd, fmtUsd],
    ['  fases e reviews', c.custo.fasesUsd, fmtUsd],
    ['  condução', c.custo.conducaoUsd, fmtUsd],
    ['  condução %', c.custo.conducaoPct, fmtPct],
    ['  PO', pr('po'), fmtUsd],
    ['  Arquiteta', pr('arquiteta'), fmtUsd],
    ['  techlead', pr('techlead'), fmtUsd],
    ['  QA', pr('qa'), fmtUsd],
    ['fases (total)', c.fases.total, String],
    ['  do plano', c.fases.noPlano, String],
    ['  acrescentadas', c.fases.acrescentadas, String],
    ['  em paralelo', c.fases.emParalelo, String],
    ['tentativas repetidas', c.tentativas.repetidas, String],
    ['triagens', c.triagens, String],
    ['correções do techlead', c.correcoesDoTechlead, String],
    ['reviews finais', c.reviews.finais, String],
    ['QA: rodadas', c.qa.rodadas, String],
    [
      'QA: critérios provados',
      r.qa.existe && c.qa.total ? c.qa.provados : null,
      (v) => `${v} de ${c.qa.total}`
    ],
    ['documentações', c.documentacoes, String],
    ['pendências', c.pendencias, String],
    ['cartões ao Jean', c.cartoesAoJean.total, String],
    ['  só de comando no ambiente', c.cartoesAoJean.comandosNoAmbiente, String],
    ['observar_projeto (total)', c.observacoes.total, String],
    ['  arquiteta/plano', mom('arquiteta/plano'), String],
    ['  arquiteta/triagem', mom('arquiteta/triagem'), String],
    ['  arquiteta/fechamento', mom('arquiteta/fechamento'), String],
    ['recusas de ferramenta', c.recusas, String],
    ['pernas', c.pernas, String],
    ['maior cacheLeitura', c.maiorCacheLeitura, fmtTokens]
  ]
}

export function formatarComparacao(a, b, nomeA = 'A', nomeB = 'B') {
  const na = numerosDoCabecalho(a)
  const nb = numerosDoCabecalho(b)
  const cur = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
  const linhas = na.map(([rot, va, f], i) => {
    const vb = nb[i][1]
    const fa = va === null || va === undefined ? ND : f(va)
    const fb = vb === null || vb === undefined ? ND : f(vb)
    let delta = ''
    if (Number.isFinite(va) && Number.isFinite(vb) && va !== vb) {
      const d = vb - va
      delta = (d > 0 ? '+' : '-') + f(Math.abs(d)).trim()
    }
    return [rot, fa, fb, delta]
  })
  const L = [
    '# Comparação',
    `  A: ${a.cabecalho.titulo} (${a.cabecalho.slug})`,
    `  B: ${b.cabecalho.titulo} (${b.cabecalho.slug})`,
    ''
  ]
  L.push(
    ...tabela(
      [
        { t: 'medida' },
        { t: cur(nomeA, 18), d: true },
        { t: cur(nomeB, 18), d: true },
        { t: 'B − A', d: true }
      ],
      linhas
    )
  )
  return L.join('\n') + '\n'
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

export function lerArgumentos(argv) {
  const r = { pastaOuSlug: null, contra: null, json: false, raiz: null, sessao: null, ajuda: false }
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i]
    if (x === '--json') r.json = true
    else if (x === '--ajuda' || x === '-h' || x === '--help') r.ajuda = true
    else if (x === '--contra') r.contra = argv[++i] ?? null
    else if (x === '--raiz') r.raiz = argv[++i] ?? null
    else if (x === '--sessao') r.sessao = argv[++i] ?? null
    else if (x.startsWith('--')) throw new Error(`opção desconhecida: ${x}`)
    else if (!r.pastaOuSlug) r.pastaOuSlug = x
    else throw new Error(`argumento a mais: ${x}`)
  }
  return r
}

const AJUDA = `npm run medir -- <pasta-ou-slug> [--contra <outra pasta-ou-slug>] [--json] [--raiz <dir>] [--sessao <arquivo.jsonl>]

  <pasta-ou-slug>  a pasta da atividade (tem atividade.json) ou o slug, inteiro ou um pedaço único dele;
                   o slug é procurado em <raiz>/atividades e <raiz>/backlog (raiz: --raiz, MIKOSHI_RAIZ ou o HOME).
  --contra         compara com outra atividade, lado a lado, nos números do cabeçalho.
  --json           saída para máquina (o relatório inteiro; com --contra, { a, b, comparacao }).
  --sessao         o JSONL da sessão, se não estiver onde o script procura.
`

function carregar(arg, opcoes) {
  const achou = localizarAtividade(arg, { raiz: opcoes.raiz })
  if (achou.erro) throw new Error(achou.erro)
  return analisar(carregarAtividade(achou.pasta, { sessao: opcoes.sessao, raiz: opcoes.raiz }))
}

export function executar(argv, escrever = (t) => process.stdout.write(t)) {
  const op = lerArgumentos(argv)
  if (op.ajuda || !op.pastaOuSlug) {
    escrever(AJUDA)
    return op.ajuda ? 0 : 2
  }
  const a = carregar(op.pastaOuSlug, op)
  const b = op.contra ? carregar(op.contra, { raiz: op.raiz }) : null
  if (op.json) {
    escrever(
      JSON.stringify(
        b
          ? {
              a,
              b,
              comparacao: numerosDoCabecalho(a).map(([rotulo, va], i) => ({
                medida: rotulo.trim(),
                a: va,
                b: numerosDoCabecalho(b)[i][1]
              }))
            }
          : a,
        null,
        2
      ) + '\n'
    )
    return 0
  }
  // Com --contra o que interessa é a régua lado a lado; o relatório inteiro de cada uma sai sem o --contra.
  escrever(b ? formatarComparacao(a, b) : formatarTexto(a))
  return 0
}

function ehChamadaDireta() {
  const argv1 = process.argv[1]
  if (!argv1) return false
  try {
    return import.meta.url === pathToFileURL(argv1).href
  } catch {
    return false
  }
}

if (ehChamadaDireta()) {
  try {
    process.exitCode = executar(process.argv.slice(2))
  } catch (err) {
    process.stderr.write(`medir: ${err instanceof Error ? err.message : String(err)}\n`)
    process.exitCode = 2
  }
}
