#!/usr/bin/env node
/**
 * G.15 (0) (docs/G15-VELOCIDADE-DA-COMUNICACAO.md §7) — script de ANÁLISE,
 * roda FORA do app.
 *
 * Decisão do Jean (histórico do projeto): medição de desempenho só na VPS;
 * no Windows o mais leve possível. Por isso a instrumentação em si (G.15 0,
 * `src/main/agent.ts`/`turno.ts`/`index.ts`) é só log — campos a mais em
 * eventos que já existiam (`turno`, `uso-contexto`, `turn-result`,
 * `roteador`), sem timer novo, sem custo mensurável no app. Quem soma,
 * mediana e correlaciona é ESTE script, sob demanda, nunca o processo da
 * Mikoshi.
 *
 * Lê `~/Mikoshi/logs/<data>.jsonl` (padrão: hoje), junta os eventos do
 * MESMO turno pelo `turnoId` (o mesmo id de `novoTurnoDeVoz()`, index.ts —
 * sem ele não dava para correlacionar tokens com latência, achado §3 h do
 * doc) e imprime:
 *   - por modelo: N, mediana/p90 de `primeiroTokenMs` e `duracaoMs`
 *   - a correlação entre tokens de entrada (e cache lido) e `primeiroTokenMs`
 *     — Spearman (rho) mais uma tabela de buckets, sem dependência nova
 *   - a proporção de turnos com cache hit
 *   - a anatomia do prompt da sessão (evento `prompt-anatomia`)
 *   - uma leitura automática da "régua de decisão" da alavanca 0
 *
 * Roda sem quebrar contra um log de ANTES desta instrumentação (todo campo
 * novo ausente) — avisa "sem dados" em vez de imprimir `NaN`/`undefined`.
 * `scripts/testar-analisar-turnos.mjs` prova a matemática (junção, mediana/
 * p90, buckets, Spearman) contra um fixture sintético.
 *
 * Uso: npm run analisar:turnos -- [AAAA-MM-DD]
 */
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// ---------------------------------------------------------------------------
// Leitura e junção
// ---------------------------------------------------------------------------

export function hojeISO() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Cada linha é um evento do `AuditLog` (logger.ts) — JSON solto, um por linha. Linha corrompida (escrita parcial em disco) é ignorada; auditar o log não é o objetivo deste script. */
export function lerEventos(caminho) {
  if (!existsSync(caminho)) return []
  const linhas = readFileSync(caminho, 'utf8').split('\n').filter((l) => l.trim())
  const eventos = []
  for (const linha of linhas) {
    try {
      eventos.push(JSON.parse(linha))
    } catch {
      // ignora — ver comentário acima
    }
  }
  return eventos
}

/**
 * Junta `turno` (turno.ts) com `uso-contexto`/`roteador` do MESMO `turnoId`.
 * `turno` já carrega `entrada`/`cacheLido`/`primeiroTokenMs`/`contextoChars`
 * (G.15 0, `agent.ts`→`turno.ts`), então a junção aqui só ACRESCENTA o que
 * só existe nos outros dois: `contextoTotalTokens` (`uso-contexto.tokens` —
 * o tamanho da JANELA inteira depois do turno, a métrica original da
 * hipótese do doc, diferente de `entrada`, que é só o input desta chamada)
 * e `trocasDeModelo` (as entradas de `roteador` daquele turno, se subiu de
 * modelo no meio).
 *
 * Turnos sem `turnoId` (log de antes desta instrumentação, ou um `iniciar()`
 * chamado sem o terceiro argumento) entram em `semId` — contados à parte,
 * nunca descartados: `duracaoMs`/`modelo` deles ainda valem para a tabela
 * por modelo, só não têm como cruzar com `uso-contexto`/`roteador`.
 */
export function juntarPorTurno(eventos) {
  const usoContextoPorId = new Map()
  const roteadorPorId = new Map()

  for (const evt of eventos) {
    if (evt.event === 'uso-contexto' && evt.turnoId) {
      // Best-effort (best-effort de verdade: `emitirUsoContexto` pode
      // rodar mais de uma vez por turno em teoria — a ÚLTIMA fica).
      usoContextoPorId.set(evt.turnoId, evt)
    } else if (evt.event === 'roteador' && evt.turnoId) {
      const lista = roteadorPorId.get(evt.turnoId) ?? []
      lista.push(evt)
      roteadorPorId.set(evt.turnoId, lista)
    }
  }

  const comId = []
  const semId = []
  for (const evt of eventos) {
    if (evt.event !== 'turno') continue
    const turno = { ...evt }
    if (turno.turnoId) {
      const uso = usoContextoPorId.get(turno.turnoId)
      if (uso && typeof uso.tokens === 'number') turno.contextoTotalTokens = uso.tokens
      turno.trocasDeModelo = roteadorPorId.get(turno.turnoId) ?? []
      comId.push(turno)
    } else {
      turno.trocasDeModelo = []
      semId.push(turno)
    }
  }
  return { turnos: [...comId, ...semId], comId: comId.length, semId: semId.length }
}

// ---------------------------------------------------------------------------
// Estatística — sem dependência nova
// ---------------------------------------------------------------------------

/** `null` para amostra vazia — nunca `NaN` escapando para o texto do relatório. */
export function mediana(valores) {
  const v = valores.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b)
  if (v.length === 0) return null
  const meio = Math.floor(v.length / 2)
  return v.length % 2 === 0 ? (v[meio - 1] + v[meio]) / 2 : v[meio]
}

/** Nearest-rank: p90 de N valores é o `ceil(0,9*N)`-ésimo menor (1-based). */
export function percentil(valores, p) {
  const v = valores.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b)
  if (v.length === 0) return null
  const idx = Math.min(v.length - 1, Math.max(0, Math.ceil((p / 100) * v.length) - 1))
  return v[idx]
}

function ranquear(valores) {
  const indices = valores.map((_, i) => i).sort((a, b) => valores[a] - valores[b])
  const rangos = new Array(valores.length)
  let i = 0
  while (i < indices.length) {
    let j = i
    while (j + 1 < indices.length && valores[indices[j + 1]] === valores[indices[i]]) j++
    // Empate: todo mundo no grupo recebe a média das posições (rank 1-based).
    const rankMedio = (i + j) / 2 + 1
    for (let k = i; k <= j; k++) rangos[indices[k]] = rankMedio
    i = j + 1
  }
  return rangos
}

/**
 * Correlação de Spearman (rho) entre pares `[x, y]` — mede se um sobe junto
 * com o outro, sem supor que a relação seja uma reta (a de Pearson supõe).
 * `null` quando não dá para calcular (menos de 2 pontos, ou uma das duas
 * colunas sem variação nenhuma — ex.: todo mundo com o mesmo `cacheLido`).
 */
export function correlacaoSpearman(pares) {
  const n = pares.length
  if (n < 2) return null
  const xs = pares.map((p) => p[0])
  const ys = pares.map((p) => p[1])
  const rx = ranquear(xs)
  const ry = ranquear(ys)
  const mx = rx.reduce((a, b) => a + b, 0) / n
  const my = ry.reduce((a, b) => a + b, 0) / n
  let num = 0
  let denX = 0
  let denY = 0
  for (let i = 0; i < n; i++) {
    const dx = rx[i] - mx
    const dy = ry[i] - my
    num += dx * dy
    denX += dx * dx
    denY += dy * dy
  }
  if (denX === 0 || denY === 0) return null
  return num / Math.sqrt(denX * denY)
}

/**
 * Alternativa mais legível que Spearman sozinho: ordena os pares por `x`,
 * corta em até `n` grupos de tamanho igual, e mostra a mediana de `y` em
 * cada um — dá para VER na tabela se `primeiroTokenMs` sobe junto com
 * `entrada`, sem precisar confiar num coeficiente só.
 */
export function buckets(pares, n = 4) {
  const ordenado = [...pares].sort((a, b) => a[0] - b[0])
  if (ordenado.length === 0) return []
  const tamanho = Math.max(1, Math.ceil(ordenado.length / n))
  const grupos = []
  for (let i = 0; i < ordenado.length; i += tamanho) {
    const fatia = ordenado.slice(i, i + tamanho)
    if (fatia.length === 0) continue
    grupos.push({
      min: fatia[0][0],
      max: fatia[fatia.length - 1][0],
      n: fatia.length,
      medianaY: mediana(fatia.map((p) => p[1]))
    })
  }
  return grupos
}

// ---------------------------------------------------------------------------
// Relatório
// ---------------------------------------------------------------------------

/** `eventos` já lidos (ver `lerEventos`) → um relatório estruturado (números, não texto) — separado de `formatarRelatorio` para o teste seco poder checar os NÚMEROS sem parsear texto impresso. */
export function analisar(eventos) {
  const { turnos, comId, semId } = juntarPorTurno(eventos)

  const porModeloMapa = new Map()
  for (const t of turnos) {
    const modelo = t.modelo ?? '?'
    if (!porModeloMapa.has(modelo)) porModeloMapa.set(modelo, [])
    porModeloMapa.get(modelo).push(t)
  }
  const porModelo = [...porModeloMapa.entries()]
    .map(([modelo, lista]) => {
      const primeiroToken = lista.map((t) => t.primeiroTokenMs).filter((v) => typeof v === 'number')
      const duracao = lista.map((t) => t.duracaoMs).filter((v) => typeof v === 'number')
      return {
        modelo,
        n: lista.length,
        primeiroTokenN: primeiroToken.length,
        primeiroTokenMedianaMs: mediana(primeiroToken),
        primeiroTokenP90Ms: percentil(primeiroToken, 90),
        duracaoMedianaMs: mediana(duracao),
        duracaoP90Ms: percentil(duracao, 90)
      }
    })
    .sort((a, b) => b.n - a.n)

  const primeiroTokenGeral = turnos.map((t) => t.primeiroTokenMs).filter((v) => typeof v === 'number')

  const comTokens = turnos.filter((t) => typeof t.entrada === 'number')
  const comCacheHit = comTokens.filter((t) => (t.cacheLido ?? 0) > 0)
  const razoesCache = comTokens
    .filter((t) => t.entrada > 0)
    .map((t) => (t.cacheLido ?? 0) / t.entrada)

  const paresEntrada = turnos
    .filter((t) => typeof t.entrada === 'number' && typeof t.primeiroTokenMs === 'number')
    .map((t) => [t.entrada, t.primeiroTokenMs])
  const paresCacheLido = turnos
    .filter((t) => typeof t.cacheLido === 'number' && typeof t.primeiroTokenMs === 'number')
    .map((t) => [t.cacheLido, t.primeiroTokenMs])
  const paresContextoTotal = turnos
    .filter((t) => typeof t.contextoTotalTokens === 'number' && typeof t.primeiroTokenMs === 'number')
    .map((t) => [t.contextoTotalTokens, t.primeiroTokenMs])

  const anatomias = eventos
    .filter((e) => e.event === 'prompt-anatomia')
    .map((e) => ({ ts: e.ts, ...e }))

  return {
    totalEventos: eventos.length,
    totalTurnos: turnos.length,
    turnosComId: comId,
    turnosSemId: semId,
    porModelo,
    primeiroTokenGeral: {
      n: primeiroTokenGeral.length,
      medianaMs: mediana(primeiroTokenGeral),
      p90Ms: percentil(primeiroTokenGeral, 90)
    },
    cache: {
      comDadosDeToken: comTokens.length,
      comCacheHit: comCacheHit.length,
      proporcaoCacheHit: comTokens.length > 0 ? comCacheHit.length / comTokens.length : null,
      razaoCacheLidoSobreEntradaMediana: razoesCache.length > 0 ? mediana(razoesCache) : null
    },
    correlacoes: {
      entradaXPrimeiroToken: {
        n: paresEntrada.length,
        spearman: paresEntrada.length >= 2 ? correlacaoSpearman(paresEntrada) : null,
        buckets: paresEntrada.length >= 2 ? buckets(paresEntrada, 4) : []
      },
      cacheLidoXPrimeiroToken: {
        n: paresCacheLido.length,
        spearman: paresCacheLido.length >= 2 ? correlacaoSpearman(paresCacheLido) : null,
        buckets: paresCacheLido.length >= 2 ? buckets(paresCacheLido, 4) : []
      },
      contextoTotalXPrimeiroToken: {
        n: paresContextoTotal.length,
        spearman: paresContextoTotal.length >= 2 ? correlacaoSpearman(paresContextoTotal) : null,
        buckets: paresContextoTotal.length >= 2 ? buckets(paresContextoTotal, 4) : []
      }
    },
    anatomias
  }
}

/**
 * A régua de decisão do doc (§7): lida automaticamente a partir do que este
 * recorte de log já mostra — só um PALPITE inicial para o Jean conferir, não
 * substitui a leitura humana dos números acima.
 */
export function regraDeDecisao(relatorio) {
  if (relatorio.cache.comDadosDeToken === 0) {
    return 'sem dados de tokens/cache ainda — rode a Mikoshi com esta instrumentação (G.15 0) e tente de novo.'
  }
  const razao = relatorio.cache.razaoCacheLidoSobreEntradaMediana
  const primeiroToken = relatorio.primeiroTokenGeral.medianaMs
  if (razao !== null && razao < 0.5) {
    return (
      `cache_lido/entrada na mediana é ${(razao * 100).toFixed(0)}% (< 50%) — o cache NÃO está pegando. ` +
      'A alavanca é estabilizar o PREFIXO do prompt (o que muda cedo no system prompt/contexto invalida o cache inteiro atrás daquele ponto).'
    )
  }
  if (primeiroToken === null) {
    return 'cache parece pegar (>= 50% na mediana), mas ainda não há dado de primeiroTokenMs para confirmar o efeito na latência.'
  }
  if (primeiroToken > 2000) {
    return (
      `cache pega (cache_lido/entrada >= 50% na mediana) mas o 1º token ainda leva ${Math.round(primeiroToken)} ms na mediana (> 2 s). ` +
      'A alavanca é o TAMANHO do que muda por turno (a parte NÃO cacheada), não o prefixo fixo.'
    )
  }
  return (
    `cache pega e o 1º token já está em ${Math.round(primeiroToken)} ms na mediana (<= 2 s). ` +
    'Neste recorte a hipótese "tamanho do contexto" não parece ser o gargalo — olhar as outras alavancas do G.15 (SSH persistente, notificação da arquiteta sem modelo).'
  )
}

function fmtMs(v) {
  return v === null || v === undefined ? '—' : `${Math.round(v)}`
}

function fmtN(v) {
  return v === null || v === undefined ? '—' : `${v}`
}

function linhaTabela(colunas, larguras) {
  return colunas.map((c, i) => String(c).padEnd(larguras[i])).join('  ')
}

/** `relatorio` de `analisar()` → texto pronto para `console.log`. `meta` é só informativo (caminho do arquivo, se existia). */
export function formatarRelatorio(relatorio, meta = {}) {
  const linhas = []
  linhas.push(`=== G.15 (0) — análise de turnos: ${meta.data ?? '?'} ===`)
  if (meta.caminho) linhas.push(`Arquivo: ${meta.caminho}${meta.existeArquivo === false ? ' (não existe ainda)' : ''}`)
  linhas.push(
    `Eventos lidos: ${relatorio.totalEventos}  ·  Turnos: ${relatorio.totalTurnos} ` +
      `(${relatorio.turnosComId} com turnoId, ${relatorio.turnosSemId} sem — de antes desta instrumentação)`
  )
  linhas.push('')

  linhas.push('-- Por modelo: primeiroTokenMs / duracaoMs (mediana, p90) --')
  if (relatorio.porModelo.length === 0) {
    linhas.push('(nenhum turno no recorte)')
  } else {
    const larguras = [22, 6, 28, 22]
    linhas.push(linhaTabela(['modelo', 'N', 'primeiroTokenMs (med/p90)', 'duracaoMs (med/p90)'], larguras))
    for (const m of relatorio.porModelo) {
      const primeiroTokenTxt =
        m.primeiroTokenN === 0
          ? 'sem dados de primeiro token ainda'
          : `${fmtMs(m.primeiroTokenMedianaMs)} / ${fmtMs(m.primeiroTokenP90Ms)} (N=${m.primeiroTokenN})`
      linhas.push(
        linhaTabela(
          [m.modelo, fmtN(m.n), primeiroTokenTxt, `${fmtMs(m.duracaoMedianaMs)} / ${fmtMs(m.duracaoP90Ms)}`],
          larguras
        )
      )
    }
  }
  linhas.push('')

  linhas.push('-- Cache (usage.cache_read_input_tokens do SDK) --')
  if (relatorio.cache.comDadosDeToken === 0) {
    linhas.push('sem dados de tokens/cache ainda (log de antes desta instrumentação, ou nenhum turno rodou hoje).')
  } else {
    const pct = relatorio.cache.proporcaoCacheHit === null ? '—' : `${(relatorio.cache.proporcaoCacheHit * 100).toFixed(0)}%`
    const razao =
      relatorio.cache.razaoCacheLidoSobreEntradaMediana === null
        ? '—'
        : `${(relatorio.cache.razaoCacheLidoSobreEntradaMediana * 100).toFixed(0)}%`
    linhas.push(
      `turnos com dado de token: ${relatorio.cache.comDadosDeToken}  ·  com cache hit (cacheLido > 0): ${relatorio.cache.comCacheHit} (${pct})`
    )
    linhas.push(`cache_lido / entrada, mediana: ${razao}`)
  }
  linhas.push('')

  const nomesCorrelacao = {
    entradaXPrimeiroToken: 'entrada (input_tokens) × primeiroTokenMs',
    cacheLidoXPrimeiroToken: 'cacheLido (cache_read_input_tokens) × primeiroTokenMs',
    contextoTotalXPrimeiroToken: 'contextoTotalTokens (uso-contexto.tokens) × primeiroTokenMs'
  }
  linhas.push('-- Correlação com primeiroTokenMs --')
  let algumaCorrelacao = false
  for (const [chave, nome] of Object.entries(nomesCorrelacao)) {
    const c = relatorio.correlacoes[chave]
    if (c.n === 0) continue
    algumaCorrelacao = true
    const rho = c.spearman === null ? '—' : c.spearman.toFixed(2)
    linhas.push(`${nome}  (N=${c.n}, Spearman rho=${rho})`)
    for (const b of c.buckets) {
      linhas.push(`  faixa ${fmtN(b.min)}–${fmtN(b.max)} (n=${b.n}): mediana primeiroTokenMs = ${fmtMs(b.medianaY)}`)
    }
  }
  if (!algumaCorrelacao) linhas.push('sem pares suficientes ainda (precisa de primeiroTokenMs + tokens no mesmo turno).')
  linhas.push('')

  linhas.push('-- Anatomia do prompt (evento prompt-anatomia, uma vez por sessão) --')
  if (relatorio.anatomias.length === 0) {
    linhas.push('nenhum registro neste log ainda.')
  } else {
    for (const a of relatorio.anatomias) {
      linhas.push(
        `[${a.ts}] total=${fmtN(a.promptTotalChars)} chars (~${fmtN(a.estimativaTokensPrompt)} tok. estimado) · ` +
          `regrasFixas=${fmtN(a.regrasFixasChars)} · blocoMemoria=${fmtN(a.blocoMemoriaChars)} · ` +
          `persona=${fmtN(a.personaChars)} · secaoProjetos=${fmtN(a.secaoProjetosChars)} · ` +
          `servidoresMcp=${fmtN(a.numServidoresMcp)}`
      )
      if (a.blocoMemoriaPartes) {
        const p = a.blocoMemoriaPartes
        linhas.push(
          `           blocoMemoria em partes: perfil=${fmtN(p.perfil)} · diario=${fmtN(p.diario)} · procedimentos=${fmtN(p.procedimentos)} · projetos=${fmtN(p.projetos)}`
        )
      }
    }
  }
  linhas.push('')

  linhas.push('-- Régua de decisão (G.15 (0), doc §7) --')
  linhas.push(regraDeDecisao(relatorio))

  return linhas.join('\n')
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function ehChamadaDireta() {
  const argv1 = process.argv[1]
  if (!argv1) return false
  try {
    return import.meta.url === pathToFileURL(argv1).href
  } catch {
    return false
  }
}

function main() {
  const data = process.argv[2] ?? hojeISO()
  const caminho = join(homedir(), 'Mikoshi', 'logs', `${data}.jsonl`)
  const existeArquivo = existsSync(caminho)
  const eventos = lerEventos(caminho)
  const relatorio = analisar(eventos)
  console.log(formatarRelatorio(relatorio, { data, caminho, existeArquivo }))
}

if (ehChamadaDireta()) main()
