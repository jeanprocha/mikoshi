#!/usr/bin/env node
/**
 * G.16 (docs/G16-VALIDACAO-DO-FLUXO-PELA-MIKOSHI.md §5) — script de ANÁLISE,
 * roda FORA do app, mesmo espírito de `scripts/analisar-turnos.mjs` (G.15 0):
 * "medição só na VPS; no Windows o mais leve possível" — a instrumentação em
 * si (`src/main/index.ts`/`trabalho.ts`/`ferramentas.ts`/`memoriaTrabalho.ts`,
 * `ponte/ponte-arquiteta.mjs`) é só LOG, campos a mais em eventos que já
 * existiam ou eventos novos baratos nos saltos do fluxo — nenhum timer novo,
 * nenhum poll novo. Quem MONTA a linha do tempo e confere o roteiro é este
 * script, sob demanda, nunca o processo da Mikoshi.
 *
 * Lê `~/Mikoshi/logs/<data>.jsonl` (padrão: hoje), filtra pelo `apelido`,
 * monta a linha do tempo dos 13 saltos do fluxo (§5 do doc) e imprime:
 *   (a) uma tabela — cada evento do fluxo, hora, Δ desde o anterior;
 *   (b) a lista de "esperar" do G.16 §2 com ✓/✗ derivada dos eventos;
 *   (c) opcionalmente (`--vps`), uma checagem só-leitura na VPS da pasta
 *       `~/backlog/<slug>` (`ls`/`cat`/`git log -1` — nunca `node testar.mjs`).
 *
 * Os 13 saltos e o evento que cada um usa (existente, enriquecido, ou novo —
 * ver o comentário completo em cada arquivo tocado):
 *   1. fluxo-pedido            (ferramentas.ts, entregar_a_arquiteta)
 *   2. arquiteta-sessao        (trabalho.ts, case 'sessao', canal arquiteta)
 *   3. fluxo-atividade         (trabalho.ts, case 'atividade')
 *   4. fluxo-spec / fluxo-plano(trabalho.ts, case 'atividade')
 *   5. arquiteta-perguntou     (trabalho.ts, case 'pergunta', enriquecido)
 *   6. fluxo-frase-falada      (index.ts, aoPerguntar/aoAvisar)
 *   7. gate na tela — `ui-observado` (renderer, `[obs] gate:aberto
 *      apelido=<apelido> slug=<slug ou ->`, `BarraDecisaoPlano.tsx` no mount;
 *      `index.ts`, `console-message`, transforma `[obs] ...` em
 *      `ui-observado` com `mensagem`). Prova o MONTE de fato da barra, não só
 *      que a pergunta chegou — cai no proxy antigo (`arquiteta-perguntou`
 *      tipo `gate-plano`) só quando o log não tem o `[obs]` (log de antes
 *      desta instrumentação).
 *   8. fluxo-decisao           (index.ts decidir-plano / ferramentas.ts responder_a_arquiteta)
 *   9. arquiteta-seguiu        (trabalho.ts, case 'resposta', enriquecido)
 *  10. fluxo-plano-refeito     (trabalho.ts, case 'atividade')
 *  11. fluxo-fase              (trabalho.ts, case 'atividade')
 *  12. fluxo-review            (trabalho.ts, case 'ferramenta-inicio')
 *  13. arquiteta-avisou / fluxo-backlog / fluxo-memoria
 *
 * Roda sem quebrar contra um log SEM nenhum destes eventos ("nada deste
 * apelido hoje", com elegância) — `scripts/testar-validar-fluxo.mjs` prova
 * a montagem da linha do tempo e o checklist contra fixtures sintéticos.
 *
 * Uso: npm run validar:fluxo -- <apelido> [AAAA-MM-DD] [--desde HH:MM] [--vps]
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// ---------------------------------------------------------------------------
// Leitura e filtro
// ---------------------------------------------------------------------------

export function hojeISO() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Cada linha é um evento do `AuditLog` (logger.ts) — JSON solto, um por linha. Linha corrompida é ignorada, mesma régua de `analisar-turnos.mjs`. */
export function lerEventos(caminho) {
  if (!existsSync(caminho)) return []
  const linhas = readFileSync(caminho, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
  const eventos = []
  for (const linha of linhas) {
    try {
      eventos.push(JSON.parse(linha))
    } catch {
      // ignora — log corrompido não é o objeto deste script
    }
  }
  return eventos
}

/** `AuditLog.write` carimba `ts` como "AAAA-MM-DD HH:MM:SS" em hora LOCAL — vira `Date` parseável trocando o espaço por 'T'. `null` se não der para parsear (linha sem `ts`, de um log de formato diferente). */
export function parseTs(ts) {
  if (typeof ts !== 'string') return null
  const d = new Date(ts.replace(' ', 'T'))
  return Number.isFinite(d.getTime()) ? d : null
}

/** Os únicos eventos que este script conhece — tudo mais no log do dia (turnos, voz, permissões…) não é do fluxo da atividade e fica de fora da tabela. */
export const EVENTOS_DO_FLUXO = new Set([
  'fluxo-pedido',
  'arquiteta-sessao',
  'fluxo-atividade',
  'fluxo-spec',
  'fluxo-plano',
  'arquiteta-perguntou',
  'fluxo-frase-falada',
  'fluxo-decisao',
  'arquiteta-seguiu',
  'fluxo-plano-refeito',
  'fluxo-fase',
  'fluxo-review',
  'arquiteta-avisou',
  'fluxo-backlog',
  'fluxo-memoria',
  // Salto 7 (gate na tela) — `[obs] gate:aberto ...` de `BarraDecisaoPlano.tsx`,
  // virado `ui-observado` por `index.ts` (`console-message`). Só `mensagem`,
  // sem `apelido` — `filtrarLinhaDoTempo` casa pelo texto da mensagem.
  'ui-observado',
  // Fora dos 13 saltos, mas é de onde sai o "custo" do salto 13 (ver o
  // comentário de `arquiteta-avisou` em trabalho.ts) — entra na tabela para
  // o Jean ver o número ao lado da conclusão, sem entrar no checklist.
  'trabalho-turno-fim'
])

/**
 * Filtra pelo `apelido`, pela janela `--desde` (opcional, "HH:MM" do MESMO
 * dia do arquivo) e pelo vocabulário de `EVENTOS_DO_FLUXO`, e ordena por
 * `ts`. Evento sem `apelido` (não deveria existir nesta lista, mas um log
 * de antes desta instrumentação pode ter um formato diferente) fica de fora
 * — não dá para saber de qual atividade era. EXCETO `ui-observado`: o
 * renderer não sabe carimbar `apelido` no evento do Electron
 * (`console-message` só entrega o texto), então o apelido mora DENTRO da
 * `mensagem` (`gate:aberto apelido=<apelido> slug=...`) — casado pelo texto.
 */
export function filtrarLinhaDoTempo(eventos, apelido, desdeHHMM) {
  const desdeMin = desdeHHMM ? horaParaMinutos(desdeHHMM) : null
  const filtrados = eventos.filter((e) => {
    if (!EVENTOS_DO_FLUXO.has(e.event)) return false
    if (e.event === 'ui-observado') {
      // `apelido=${apelido} ` com o espaço final: sem ele, filtrar por
      // "lab" casaria "laboratorio" também (prefixo sem fronteira de
      // palavra) — o `slug=` que sempre segue fecha a fronteira.
      if (typeof e.mensagem !== 'string' || !e.mensagem.startsWith(`gate:aberto apelido=${apelido} slug=`))
        return false
    } else if (e.apelido !== apelido) {
      return false
    }
    if (desdeMin !== null) {
      const d = parseTs(e.ts)
      if (!d) return false
      if (d.getHours() * 60 + d.getMinutes() < desdeMin) return false
    }
    return true
  })
  return filtrados
    .map((e) => ({ ...e, _data: parseTs(e.ts) }))
    .sort((a, b) => (a._data?.getTime() ?? 0) - (b._data?.getTime() ?? 0))
}

function horaParaMinutos(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm).trim())
  if (!m) return null
  return Number(m[1]) * 60 + Number(m[2])
}

// ---------------------------------------------------------------------------
// (a) A TABELA — um evento do fluxo por linha, com o Δ desde o anterior
// ---------------------------------------------------------------------------

/** As chaves interessantes de cada evento, fora `event`/`ts`/`apelido`/`_data` — o que vira a coluna "campos" da tabela. */
function camposExtras(evt) {
  const ignorar = new Set(['event', 'ts', 'apelido', '_data'])
  return Object.entries(evt)
    .filter(([k, v]) => !ignorar.has(k) && v !== undefined)
    .map(([k, v]) => `${k}=${v}`)
    .join(' ')
}

/** `eventos` já filtrados por `filtrarLinhaDoTempo` (ordenados) → linhas da tabela, com Δ em segundos desde a linha anterior (`null` na primeira). */
export function montarTabela(eventos) {
  let anterior = null
  return eventos.map((e, i) => {
    const deltaS = anterior && e._data ? (e._data.getTime() - anterior.getTime()) / 1000 : null
    if (e._data) anterior = e._data
    return { n: i + 1, ts: e.ts, deltaS, evento: e.event, campos: camposExtras(e) }
  })
}

// ---------------------------------------------------------------------------
// (b) O checklist do "esperar" (G.16 §2)
// ---------------------------------------------------------------------------

function primeiro(eventos, nome, filtro) {
  for (const e of eventos) {
    if (e.event !== nome) continue
    if (filtro && !filtro(e)) continue
    return e
  }
  return null
}

function algum(eventos, nome, filtro) {
  return primeiro(eventos, nome, filtro) !== null
}

/**
 * `eventos` já filtrados por `filtrarLinhaDoTempo` → os 11 itens do "esperar"
 * do roteiro (G16-VALIDACAO-DO-FLUXO-PELA-MIKOSHI.md §2), cada um com
 * `ok`/`nome`/`detalhe`. TODOS contam para o código de saída — são o próprio
 * roteiro que o Jean vai seguir, não uma lista de "bônus".
 */
export function checarEsperar(eventos) {
  const itens = []

  // 1. pedido → registrada em <60s
  const pedido = primeiro(eventos, 'fluxo-pedido')
  const primeiraAtividade = primeiro(eventos, 'fluxo-atividade')
  {
    const okTempo =
      pedido && primeiraAtividade && pedido._data && primeiraAtividade._data
        ? (primeiraAtividade._data.getTime() - pedido._data.getTime()) / 1000
        : null
    itens.push({
      nome: '§2.1 pedido → atividade registrada em <60s',
      ok: okTempo !== null && okTempo >= 0 && okTempo < 60,
      detalhe:
        !pedido || !primeiraAtividade
          ? 'falta fluxo-pedido ou fluxo-atividade'
          : `${okTempo?.toFixed(1)}s`
    })
  }

  // 2. SPEC antes do plano
  {
    const spec = primeiro(eventos, 'fluxo-spec')
    const plano = primeiro(eventos, 'fluxo-plano')
    const ok =
      !!spec &&
      !!plano &&
      spec._data &&
      plano._data &&
      spec._data.getTime() <= plano._data.getTime()
    itens.push({
      nome: '§2.2/§2.3 SPEC escrita antes do plano proposto',
      ok,
      detalhe:
        !spec || !plano ? 'falta fluxo-spec ou fluxo-plano' : `SPEC ${spec.ts} · plano ${plano.ts}`
    })
  }

  // 3. frase falada do gate com atraso <3s e fonte 'arquiteta'
  {
    const fraseGate = primeiro(eventos, 'fluxo-frase-falada', (e) => e.tipo === 'gate-plano')
    const ok =
      !!fraseGate &&
      typeof fraseGate.atrasoMs === 'number' &&
      fraseGate.atrasoMs < 3000 &&
      fraseGate.fonte === 'arquiteta'
    itens.push({
      nome: "§2.3 frase do gate falada com atraso <3s e fonte 'arquiteta'",
      ok,
      detalhe: !fraseGate
        ? 'falta fluxo-frase-falada (tipo gate-plano)'
        : `atrasoMs=${fraseGate.atrasoMs} fonte=${fraseGate.fonte} silenciada=${fraseGate.silenciada}`
    })
  }

  // 4. gate na tela — a barra MONTOU de fato (BarraDecisaoPlano.tsx, `[obs]
  // gate:aberto` → ui-observado). Cai no proxy antigo (a pergunta chegou ao
  // PC, sem provar o monte) só quando o log não tem o `[obs]` — log de antes
  // desta instrumentação.
  {
    const gateAberto = primeiro(
      eventos,
      'ui-observado',
      (e) => typeof e.mensagem === 'string' && e.mensagem.startsWith('gate:aberto apelido=')
    )
    const perguntaGate = primeiro(eventos, 'arquiteta-perguntou', (e) => e.tipo === 'gate-plano')
    itens.push({
      nome: gateAberto
        ? '§2.3 gate visível na tela (a barra montou — [obs] gate:aberto)'
        : '§2.3 gate visível na tela (proxy: pergunta chegou ao PC — sem [obs] gate:aberto no log)',
      ok: !!gateAberto || !!perguntaGate,
      detalhe: gateAberto
        ? gateAberto.mensagem
        : perguntaGate
          ? `chegouEm=${perguntaGate.chegouEm} (proxy)`
          : 'falta ui-observado (gate:aberto) e arquiteta-perguntou (tipo gate-plano)'
    })
  }

  // 5. decisão 'reprovar' com comentário
  const reprovou = primeiro(eventos, 'fluxo-decisao', (e) => e.decisao === 'reprovar')
  {
    const ok =
      !!reprovou && typeof reprovou.tamanhoComentario === 'number' && reprovou.tamanhoComentario > 0
    itens.push({
      nome: '§2.4 decisão "reprovar" com comentário',
      ok,
      detalhe: reprovou
        ? `tamanhoComentario=${reprovou.tamanhoComentario} via=${reprovou.via}`
        : 'falta fluxo-decisao (reprovar)'
    })
  }

  // 6. plano refeito (gate 2) depois da reprovação
  {
    const refeito = primeiro(eventos, 'fluxo-plano-refeito', (e) => e.gateN >= 2)
    const ok =
      !!reprovou &&
      !!refeito &&
      reprovou._data &&
      refeito._data &&
      refeito._data.getTime() >= reprovou._data.getTime()
    itens.push({
      nome: '§2.4 plano refeito (gate 2) depois da reprovação',
      ok,
      detalhe: !reprovou
        ? 'sem reprovação para comparar'
        : !refeito
          ? 'falta fluxo-plano-refeito'
          : `gateN=${refeito.gateN}`
    })
  }

  // 7. decisão 'aprovar'
  {
    const aprovou = primeiro(eventos, 'fluxo-decisao', (e) => e.decisao === 'aprovar')
    itens.push({
      nome: '§2.5 decisão "aprovar"',
      ok: !!aprovou,
      detalhe: aprovou ? `via=${aprovou.via}` : 'falta fluxo-decisao (aprovar)'
    })
  }

  // 8. ao menos uma fase concluída
  {
    const fase = primeiro(eventos, 'fluxo-fase', (e) => e.tipo === 'fase-concluida')
    itens.push({
      nome: '§2.5 ao menos uma fase concluída',
      ok: !!fase,
      detalhe: fase
        ? `numero=${fase.numero} tentativa=${fase.tentativa}`
        : 'falta fluxo-fase (fase-concluida)'
    })
  }

  // 9. review final
  {
    const review = algum(eventos, 'fluxo-review')
    itens.push({
      nome: '§2.6 review final rodou',
      ok: review,
      detalhe: review ? 'ok' : 'falta fluxo-review'
    })
  }

  // 10. concluída
  {
    const concluida = primeiro(eventos, 'arquiteta-avisou', (e) => e.tipo === 'concluida')
    itens.push({
      nome: '§2.7 atividade concluída',
      ok: !!concluida,
      detalhe: concluida ? `slug=${concluida.slug}` : 'falta arquiteta-avisou (concluida)'
    })
  }

  // 11. memória gravada
  {
    const memoria = algum(eventos, 'fluxo-memoria')
    itens.push({
      nome: '§2.7 memória do trabalho gravada',
      ok: memoria,
      detalhe: memoria ? 'ok' : 'falta fluxo-memoria'
    })
  }

  return itens
}

// ---------------------------------------------------------------------------
// (c) --vps: checagem só-leitura do backlog
// ---------------------------------------------------------------------------

const HOST_PADRAO = process.env.MIKOSHI_VALIDAR_HOST || 'mikoshi'
const ARQUIVOS_ESPERADOS_NO_BACKLOG = [
  'atividade.json',
  'SPEC.md',
  'PLAN.md',
  'REVIEW.md',
  'historico.md'
]

function ssh(host, comando) {
  return execFileSync('ssh', ['-o', 'BatchMode=yes', host, comando], {
    encoding: 'utf8',
    timeout: 20_000,
    maxBuffer: 8 * 1024 * 1024
  })
}

/**
 * Só leitura, de propósito (`ls`/`cat`/`git log -1`) — NUNCA `node testar.mjs`,
 * que executaria código do projeto. `slug` vem do próprio log (`arquiteta-avisou`/
 * `fluxo-atividade`); sem slug não há pasta para olhar.
 */
export function checarBacklogNaVps(slug, host = HOST_PADRAO) {
  if (!slug) return { ok: false, detalhe: 'sem slug conhecido — nenhum evento do log trouxe um' }
  const pasta = `~/backlog/${slug}`
  try {
    const ls = ssh(host, `ls -1 '${pasta}' 2>/dev/null || echo '(pasta não existe)'`)
    const presentes = ARQUIVOS_ESPERADOS_NO_BACKLOG.filter((a) => ls.split('\n').includes(a))
    const faltando = ARQUIVOS_ESPERADOS_NO_BACKLOG.filter((a) => !presentes.includes(a))
    const estado = ssh(
      host,
      `cat '${pasta}/atividade.json' 2>/dev/null | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>{try{const j=JSON.parse(d);console.log(j.estado||'?')}catch{console.log('(sem atividade.json)')}})" 2>/dev/null || echo '(sem atividade.json)'`
    ).trim()
    return {
      ok: faltando.length === 0 && estado === 'concluida',
      pasta,
      presentes,
      faltando,
      estado
    }
  } catch (err) {
    return { ok: false, detalhe: `SSH falhou: ${String(err.message || err).slice(0, 300)}` }
  }
}

// ---------------------------------------------------------------------------
// Relatório
// ---------------------------------------------------------------------------

function fmtDelta(s) {
  if (s === null || s === undefined) return '—'
  return `+${s.toFixed(1)}s`
}

export function formatarRelatorio(apelido, tabela, checklist, meta = {}, vps = null) {
  const linhas = []
  linhas.push(`=== G.16 — validação do fluxo: ${apelido} (${meta.data ?? '?'}) ===`)
  if (meta.caminho)
    linhas.push(
      `Arquivo: ${meta.caminho}${meta.existeArquivo === false ? ' (não existe ainda)' : ''}`
    )
  linhas.push('')

  if (tabela.length === 0) {
    linhas.push(
      `Nada deste apelido ("${apelido}") no log de hoje ainda — sem eventos do fluxo para mostrar.`
    )
    return linhas.join('\n')
  }

  linhas.push('-- (a) linha do tempo --')
  const larguraEvento = Math.max(...tabela.map((l) => l.evento.length), 'evento'.length)
  for (const l of tabela) {
    linhas.push(
      `${String(l.n).padStart(2)}  ${l.ts}  Δ${fmtDelta(l.deltaS).padStart(9)}  ${l.evento.padEnd(larguraEvento)}  ${l.campos}`
    )
  }
  linhas.push('')

  linhas.push('-- (b) o roteiro do G.16 §2 --')
  let falhas = 0
  for (const item of checklist) {
    if (!item.ok) falhas++
    linhas.push(`${item.ok ? '✓' : '✗'} ${item.nome}${item.detalhe ? ` — ${item.detalhe}` : ''}`)
  }
  linhas.push('')
  linhas.push(
    falhas === 0
      ? `Todos os ${checklist.length} itens do roteiro bateram.`
      : `${falhas} de ${checklist.length} item(ns) do roteiro NÃO bateram — achado para a próxima rodada (G.16 §4).`
  )

  if (vps) {
    linhas.push('')
    linhas.push('-- (c) o backlog na VPS (--vps, só leitura) --')
    if (vps.detalhe && !vps.pasta) {
      linhas.push(vps.detalhe)
    } else {
      linhas.push(`Pasta: ${vps.pasta}`)
      linhas.push(`Estado em atividade.json: ${vps.estado}`)
      linhas.push(`Presentes: ${vps.presentes.join(', ') || '(nenhum)'}`)
      if (vps.faltando.length) linhas.push(`Faltando: ${vps.faltando.join(', ')}`)
      linhas.push(
        vps.ok ? '✓ backlog completo' : '✗ backlog incompleto ou estado diferente de "concluida"'
      )
    }
  }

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

function slugMaisRecente(tabela) {
  for (let i = tabela.length - 1; i >= 0; i--) {
    const campos = tabela[i].campos
    const m = /\bslug=(\S+)/.exec(campos)
    if (m && m[1] !== 'undefined') return m[1]
  }
  return null
}

async function main() {
  const argv = process.argv.slice(2)
  const posicionais = argv.filter((a) => !a.startsWith('--'))
  const apelido = posicionais[0]
  if (!apelido) {
    console.error('Uso: npm run validar:fluxo -- <apelido> [AAAA-MM-DD] [--desde HH:MM] [--vps]')
    process.exit(1)
  }
  const data = /^\d{4}-\d{2}-\d{2}$/.test(posicionais[1] ?? '') ? posicionais[1] : hojeISO()
  const idxDesde = argv.indexOf('--desde')
  const desde = idxDesde >= 0 ? argv[idxDesde + 1] : undefined
  const comVps = argv.includes('--vps')

  const caminho = join(homedir(), 'Mikoshi', 'logs', `${data}.jsonl`)
  const existeArquivo = existsSync(caminho)
  const eventos = lerEventos(caminho)
  const linhaDoTempo = filtrarLinhaDoTempo(eventos, apelido, desde)
  const tabela = montarTabela(linhaDoTempo)
  const checklist = checarEsperar(linhaDoTempo)

  let vps = null
  if (comVps && tabela.length > 0) {
    vps = checarBacklogNaVps(slugMaisRecente(tabela))
  }

  console.log(formatarRelatorio(apelido, tabela, checklist, { data, caminho, existeArquivo }, vps))

  const falhouChecklist = tabela.length > 0 && checklist.some((i) => !i.ok)
  const falhouVps = vps !== null && !vps.ok
  process.exit(falhouChecklist || falhouVps ? 1 : 0)
}

if (ehChamadaDireta()) void main()
