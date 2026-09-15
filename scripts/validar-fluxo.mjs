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
 *   (d) também sob `--vps`: o PLACAR G.25 (docs/G25-LENTIDAO-DA-ARQUITETA.md
 *       §1, §8) — as mesmas medidas que provaram os 32,7 minutos originais,
 *       recalculadas contra `~/backlog/<slug>/sessao.jsonl` (cai para
 *       `~/atividades/<slug>/sessao.jsonl` se a atividade ainda estiver
 *       aberta, e para `~/mikoshi-ponte/sessoes/arq-<apelido>.jsonl` se
 *       nenhum dos dois existir), `atividade.json`, `historico.md` e
 *       `fases/` — sempre só leitura. Fonte ausente vira "– sem dado", nunca
 *       ✗: um log de antes de uma medida existir (ex.: `teste-da-fase`, item
 *       1 deste mesmo pacote de mudanças) não é um placar reprovado.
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
 *  10. fluxo-plano-refeito     (trabalho.ts, case 'pergunta' — G.17 §H: não
 *      sai mais de `case 'atividade'`. O teste do laboratório de 2026-09-11
 *      achou a contagem por transição de estado (`gateN` de `plano-proposto`)
 *      cega num caso real; agora conta `arquiteta-perguntou` tipo `gate-plano`
 *      cujo `em` é posterior a um `fluxo-decisao decisao=reprovar` — ESTE
 *      SCRIPT também recomputa o mesmo jeito, direto da linha do tempo, e não
 *      confia só no evento que `trabalho.ts` escreve, ver `checarEsperar`
 *      item 6, abaixo)
 *  11. fluxo-fase              (trabalho.ts, case 'atividade')
 *  12. fluxo-review            (trabalho.ts, case 'ferramenta-inicio' — G.17
 *      §H: loga o `tipo` do input SEMPRE (fase e final), não só o final; este
 *      script é quem decide que só `tipo=final` conta como "review final
 *      rodou", ver `checarEsperar` item 9)
 *  13. arquiteta-avisou / fluxo-backlog / fluxo-memoria
 *
 * Roda sem quebrar contra um log SEM nenhum destes eventos ("nada deste
 * apelido hoje", com elegância) — `scripts/testar-validar-fluxo.mjs` prova
 * a montagem da linha do tempo e o checklist contra fixtures sintéticos.
 *
 * G.17 §H — RELÓGIO: `desvioRelogioMs` (exportado por `desvioRelogioMsDoLog`)
 * é a MEDIANA de `em − chegouEm` (VPS menos PC) nos eventos `arquiteta-
 * perguntou` que carregam os dois — um número positivo é a VPS adiantada. O
 * relatório mostra o desvio estimado e DESCONTA ele de todo `atrasoMs`/
 * `atrasoDesdePerguntaMs` exibido na tabela, para um relógio da VPS fora de
 * sincronia não aparecer como latência de rede que não existiu.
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
 * dia do arquivo), pelo vocabulário de `EVENTOS_DO_FLUXO` e descarta
 * releitura do boot (`historico === true` — G.17 §J.2: o tail relê o JSONL
 * inteiro no boot, e sem isto as ~60 linhas de uma atividade de ONTEM
 * entravam como se fossem de agora). Ordena por `ts`. Evento sem `apelido`
 * (não deveria existir nesta lista, mas um log de antes desta
 * instrumentação pode ter um formato diferente) fica de fora — não dá para
 * saber de qual atividade era. EXCETO `ui-observado`: o renderer não sabe
 * carimbar `apelido` no evento do Electron (`console-message` só entrega o
 * texto), então o apelido mora DENTRO da `mensagem` (`gate:aberto
 * apelido=<apelido> slug=...`) — casado pelo texto.
 *
 * Não sabe nada de ATIVIDADE ainda — é a base sobre a qual a escolha do
 * slug e o recorte da janela (`recortarJanelaDoSlug`, abaixo) trabalham.
 */
function filtrarPorApelido(eventos, apelido, desdeHHMM) {
  const desdeMin = desdeHHMM ? horaParaMinutos(desdeHHMM) : null
  const filtrados = eventos.filter((e) => {
    if (!EVENTOS_DO_FLUXO.has(e.event)) return false
    if (e.historico === true) return false
    if (e.event === 'ui-observado') {
      // `apelido=${apelido} ` com o espaço final: sem ele, filtrar por
      // "lab" casaria "laboratorio" também (prefixo sem fronteira de
      // palavra) — o `slug=` que sempre segue fecha a fronteira.
      if (
        typeof e.mensagem !== 'string' ||
        !e.mensagem.startsWith(`gate:aberto apelido=${apelido} slug=`)
      )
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

/** O slug de `[obs] gate:aberto apelido=<apelido> slug=<slug>` — `null` se a mensagem não bater ou o slug vier "-" (gate sem atividade viva por trás, ou log de antes desta marca). */
export function slugDeMensagemGate(mensagem) {
  if (typeof mensagem !== 'string') return null
  const m = /\bslug=(\S+)/.exec(mensagem)
  if (!m || m[1] === '-' || m[1] === 'undefined') return null
  return m[1]
}

/** O slug do evento, se ele carregar um — direto no campo `slug` (a maioria dos saltos do fluxo), ou, só para `ui-observado`, embutido na `mensagem` (o renderer não tem como carimbar `slug` num evento do Electron). `null` para quem nunca carrega slug: `fluxo-pedido`, `arquiteta-sessao`, `arquiteta-perguntou`, `arquiteta-seguiu`, `fluxo-decisao`, `fluxo-frase-falada`, `fluxo-memoria`, `trabalho-turno-fim`, e `arquiteta-avisou` fora do tipo `concluida`. */
export function slugDoEvento(evt) {
  if (typeof evt.slug === 'string' && evt.slug) return evt.slug
  if (evt.event === 'ui-observado') return slugDeMensagemGate(evt.mensagem)
  return null
}

/**
 * G.17 §J.2 — o slug MAIS RECENTE (cronologicamente) entre os eventos já
 * filtrados por apelido (`filtrarPorApelido`, já ordenados por `ts`) — o
 * padrão quando `--slug` não é passado. Varre de trás para frente e para no
 * primeiro evento que carrega um slug. `null` sem nenhuma atividade
 * registrada ainda para este apelido (só `fluxo-pedido`/`arquiteta-sessao`
 * no log, por exemplo).
 */
export function slugMaisRecente(eventos) {
  for (let i = eventos.length - 1; i >= 0; i--) {
    const slug = slugDoEvento(eventos[i])
    if (slug) return slug
  }
  return null
}

/**
 * G.17 §J.2 — recorta a JANELA de uma atividade dentro do log já filtrado
 * por apelido: evento que carrega slug (campo próprio, ou embutido na
 * `mensagem` do `ui-observado`) só sobrevive quando é o slug escolhido;
 * evento que NUNCA carrega slug só sobrevive dentro da janela — do último
 * `fluxo-pedido` antes do primeiro `fluxo-atividade` do slug (o próprio
 * `fluxo-atividade`, se não houver pedido antes) até o primeiro
 * `fluxo-atividade` de OUTRO slug depois dele (ou o fim do arquivo).
 *
 * Sem isto, `primeiro(eventos, 'arquiteta-sessao')`/`'fluxo-pedido'` (em
 * `checarEsperar`) pegava sempre o PRIMEIRO do dia inteiro — de uma
 * atividade anterior, ou da releitura do boot — nunca o desta atividade
 * (achado do log de 2026-09-12, doc G17 §J.2).
 */
function recortarJanelaDoSlug(eventosBase, slug) {
  const primeiraAtividade = eventosBase.find(
    (e) => e.event === 'fluxo-atividade' && e.slug === slug
  )
  // Sem um `fluxo-atividade` deste slug no log não há como ancorar a
  // janela (log parcial, ou `--slug` de um valor que não existe) — cai só
  // na regra (b): mantém quem carrega este slug, mantém quem nunca carrega
  // slug nenhum (sem tentar recortar uma janela que não dá para calcular),
  // descarta só quem carrega OUTRO slug.
  if (!primeiraAtividade) {
    return eventosBase.filter((e) => {
      const slugDoEvt = slugDoEvento(e)
      return slugDoEvt === null || slugDoEvt === slug
    })
  }

  let inicio = primeiraAtividade._data
  for (const e of eventosBase) {
    if (
      e.event === 'fluxo-pedido' &&
      e._data &&
      e._data.getTime() < primeiraAtividade._data.getTime()
    ) {
      inicio = e._data // segue atualizando — fica o ÚLTIMO pedido antes da atividade
    }
  }
  let fim = null // null = fim do arquivo
  for (const e of eventosBase) {
    if (
      e.event === 'fluxo-atividade' &&
      e.slug !== slug &&
      e._data &&
      e._data.getTime() > primeiraAtividade._data.getTime()
    ) {
      fim = e._data
      break // a lista já vem ordenada por `ts` — o primeiro que bater é o certo
    }
  }

  return eventosBase.filter((e) => {
    const slugDoEvt = slugDoEvento(e)
    if (slugDoEvt !== null) return slugDoEvt === slug
    if (!e._data) return false
    if (e._data.getTime() < inicio.getTime()) return false
    if (fim && e._data.getTime() >= fim.getTime()) return false
    return true
  })
}

/**
 * Filtra pelo apelido, pela janela `--desde` e pelo vocabulário do fluxo
 * (como sempre) e agora também por UMA atividade — `slugAlvo` (de
 * `--slug`), ou, sem ele, a mais recente do log (`slugMaisRecente`). Sem
 * slug nenhum no log filtrado (nenhuma atividade registrada ainda para
 * este apelido), devolve a base sem recorte nenhum — não há o que escolher.
 */
export function filtrarLinhaDoTempo(eventos, apelido, desdeHHMM, slugAlvo) {
  const base = filtrarPorApelido(eventos, apelido, desdeHHMM)
  const slug = slugAlvo ?? slugMaisRecente(base)
  if (!slug) return base
  return recortarJanelaDoSlug(base, slug)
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

/** Mediana simples — `null` numa lista vazia. */
function mediana(numeros) {
  if (!numeros.length) return null
  const s = [...numeros].sort((a, b) => a - b)
  const meio = Math.floor(s.length / 2)
  return s.length % 2 === 1 ? s[meio] : (s[meio - 1] + s[meio]) / 2
}

/**
 * G.17 §H — o DESVIO DE RELÓGIO entre a VPS e o PC, estimado sem depender de
 * NTP nenhum: `arquiteta-perguntou` carrega os dois carimbos do MESMO
 * instante (`em`, da VPS; `chegouEm`, do PC no momento em que o evento
 * chegou) — a diferença `em − chegouEm` é positiva quando a VPS está
 * ADIANTADA. A MEDIANA (não a média) porque a latência de rede em si varia
 * evento a evento e pode inflar um outlier; a mediana absorve isso.
 *
 * `null` sem nenhum evento com os dois carimbos (log de antes desta
 * instrumentação, ou nenhum gate/pergunta chegou ainda).
 */
export function desvioRelogioMsDoLog(eventos) {
  const diffs = []
  for (const e of eventos) {
    if (e.event !== 'arquiteta-perguntou') continue
    if (typeof e.em !== 'string' || typeof e.chegouEm !== 'string') continue
    const em = Date.parse(e.em)
    const chegouEm = Date.parse(e.chegouEm)
    if (!Number.isFinite(em) || !Number.isFinite(chegouEm)) continue
    diffs.push(em - chegouEm)
  }
  return mediana(diffs)
}

/**
 * `eventos` já filtrados por `filtrarLinhaDoTempo` → os itens do "esperar"
 * do roteiro (G16-VALIDACAO-DO-FLUXO-PELA-MIKOSHI.md §2), cada um com
 * `ok`/`nome`/`detalhe`. TODOS contam para o código de saída — são o próprio
 * roteiro que o Jean vai seguir, não uma lista de "bônus".
 *
 * `desvioRelogioMs` (G.17 §H, `desvioRelogioMsDoLog` acima) é OPCIONAL —
 * `null`/ausente cai no comportamento de sempre (desconto zero), então um log
 * sem `arquiteta-perguntou.chegouEm` (de antes desta instrumentação) não
 * muda nada.
 */
export function checarEsperar(eventos, desvioRelogioMs = null) {
  const itens = []
  const desvio = desvioRelogioMs ?? 0

  // 1. pedido → sessão da Arquiteta em <60s, e atividade registrada em <15min
  //    (G.17 §H: eram um item só, "pedido → registrada em <60s" — o teste do
  //    laboratório mostrou que os 60s eram apertados demais para a
  //    ATIVIDADE (SPEC + discovery + plano), e o salto que de fato precisa
  //    ser rápido é abrir a SESSÃO da arquiteta, não terminar de registrar).
  const pedido = primeiro(eventos, 'fluxo-pedido')
  const sessaoArquiteta = primeiro(eventos, 'arquiteta-sessao')
  const primeiraAtividade = primeiro(eventos, 'fluxo-atividade')
  {
    const okTempo =
      pedido && sessaoArquiteta && pedido._data && sessaoArquiteta._data
        ? (sessaoArquiteta._data.getTime() - pedido._data.getTime()) / 1000
        : null
    itens.push({
      nome: '§2.1 pedido → sessão da Arquiteta (arquiteta-sessao) em <60s',
      ok: okTempo !== null && okTempo >= 0 && okTempo < 60,
      detalhe:
        !pedido || !sessaoArquiteta
          ? 'falta fluxo-pedido ou arquiteta-sessao'
          : `${okTempo?.toFixed(1)}s`
    })
  }
  {
    const okTempo =
      pedido && primeiraAtividade && pedido._data && primeiraAtividade._data
        ? (primeiraAtividade._data.getTime() - pedido._data.getTime()) / 1000
        : null
    itens.push({
      nome: '§2.1 pedido → atividade registrada em <15min',
      ok: okTempo !== null && okTempo >= 0 && okTempo < 900,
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

  // 3. frase falada do gate com atraso <3s e fonte 'arquiteta' — o atraso
  // MEDIDO (`Date.now() - Date.parse(pergunta.em)`, index.ts) mistura o
  // relógio do PC com o da VPS; G.17 §H desconta `desvioRelogioMs` (a VPS
  // adiantada faz `atrasoMs` medido sair NEGATIVO, o "achado" original desta
  // etapa) antes de comparar com os 3000ms.
  {
    const fraseGate = primeiro(eventos, 'fluxo-frase-falada', (e) => e.tipo === 'gate-plano')
    const atrasoAjustado =
      typeof fraseGate?.atrasoMs === 'number' ? fraseGate.atrasoMs + desvio : null
    const ok =
      !!fraseGate &&
      atrasoAjustado !== null &&
      atrasoAjustado < 3000 &&
      fraseGate.fonte === 'arquiteta'
    itens.push({
      nome: "§2.3 frase do gate falada com atraso <3s e fonte 'arquiteta'",
      ok,
      detalhe: !fraseGate
        ? 'falta fluxo-frase-falada (tipo gate-plano)'
        : `atrasoMs=${fraseGate.atrasoMs} (ajustado=${atrasoAjustado}, desvioRelogioMs=${desvio}) fonte=${fraseGate.fonte} silenciada=${fraseGate.silenciada}`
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

  // 5. decisão 'reprovar' com comentário — G.17 §J.2c: numa atividade que
  // nunca foi reprovada (rodou de primeira, aprovada de cara — o caso mais
  // comum), isto não é uma FALHA do fluxo, é um caminho que esta rodada não
  // exercitou. Sai com um terceiro estado (`naoExercitado`), símbolo '–' no
  // relatório, fora da contagem de falhas e do código de saída — só conta
  // como falha quando HOUVE reprovação e algo deu errado nela.
  const reprovou = primeiro(eventos, 'fluxo-decisao', (e) => e.decisao === 'reprovar')
  const houveReprovacao = !!reprovou
  {
    const ok =
      houveReprovacao &&
      typeof reprovou.tamanhoComentario === 'number' &&
      reprovou.tamanhoComentario > 0
    itens.push({
      nome: '§2.4 decisão "reprovar" com comentário',
      ok,
      naoExercitado: !houveReprovacao,
      detalhe: houveReprovacao
        ? `tamanhoComentario=${reprovou.tamanhoComentario} via=${reprovou.via}`
        : 'não exercitado nesta rodada — a atividade não teve reprovação'
    })
  }

  // 6. plano refeito (gate 2+) depois da reprovação — G.17 §H: olha DIRETO
  // para `arquiteta-perguntou` tipo `gate-plano` cujo `em` (VPS, ajustado
  // pelo desvio de relógio) é POSTERIOR ao `fluxo-decisao decisao=reprovar`,
  // em vez de depender de `fluxo-plano-refeito` (que por sua vez dependia de
  // uma transição de ESTADO que o teste do laboratório de 2026-09-11 achou
  // cega num caso real — ver o comentário no topo do arquivo). `trabalho.ts`
  // ainda escreve `fluxo-plano-refeito` (pela mesma régua, agora), mas este
  // item não depende mais dele — só da linha do tempo que já temos aqui.
  {
    const gatesDoPlano = eventos.filter(
      (e) => e.event === 'arquiteta-perguntou' && e.tipo === 'gate-plano'
    )
    const refeito =
      houveReprovacao && reprovou._data
        ? gatesDoPlano.find((g) => {
            const em = typeof g.em === 'string' ? Date.parse(g.em) : Number.NaN
            return Number.isFinite(em) && em - desvio >= reprovou._data.getTime()
          })
        : null
    itens.push({
      nome: '§2.4 plano refeito (gate 2+) depois da reprovação',
      ok: houveReprovacao && !!refeito,
      naoExercitado: !houveReprovacao,
      detalhe: !houveReprovacao
        ? 'não exercitado nesta rodada — a atividade não teve reprovação'
        : !refeito
          ? 'falta um arquiteta-perguntou (gate-plano) depois da reprovação'
          : `em=${refeito.em}`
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

  // 9. review final — G.17 §H: `fluxo-review` agora loga TODA chamada de
  // `revisar_mudanca` (fase e final, ver o comentário no topo do arquivo);
  // só `tipo=final` conta como "rodou o review final" — um review de FASE
  // não é o que este item pede.
  {
    const review = algum(eventos, 'fluxo-review', (e) => e.tipo === 'final')
    itens.push({
      nome: '§2.6 review final rodou',
      ok: review,
      detalhe: review ? 'ok' : 'falta fluxo-review (tipo=final)'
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
  // G.17 §H: NUNCA `~` dentro de aspas simples — `'~/backlog/...'` é texto
  // LITERAL para o `/bin/sh` da VPS (aspas simples não expandem nada, tilde
  // incluído), e por isso `ls`/`cat` sempre voltavam "não existe" mesmo com a
  // pasta presente (medido contra `laboratorio-2026-09-12-prioridade-nas-
  // tarefas`, real, na VPS — ver o roteiro de teste). `"$HOME"` dentro de
  // aspas DUPLAS expande normalmente, e como a expressão inteira não é mais
  // envolvida por aspas simples ao interpolar, ela chega expansível ao shell
  // remoto.
  const pasta = `"$HOME"/backlog/${slug}`
  try {
    const ls = ssh(host, `ls -1 ${pasta} 2>/dev/null || echo '(pasta não existe)'`)
    const presentes = ARQUIVOS_ESPERADOS_NO_BACKLOG.filter((a) => ls.split('\n').includes(a))
    const faltando = ARQUIVOS_ESPERADOS_NO_BACKLOG.filter((a) => !presentes.includes(a))
    const estado = ssh(
      host,
      `cat ${pasta}/atividade.json 2>/dev/null | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>{try{const j=JSON.parse(d);console.log(j.estado||'?')}catch{console.log('(sem atividade.json)')}})" 2>/dev/null || echo '(sem atividade.json)'`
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
// (d) --vps: o placar G.25 (docs/G25-LENTIDAO-DA-ARQUITETA.md §1, §8) — só
// leitura, mesma régua de checarBacklogNaVps: ls/cat, nunca node testar.mjs.
// Tudo abaixo até `buscarFontesDoPlacarG25NaVps` é PURO — recebe dados já
// lidos (de SSH ou de fixture sintética) e não sabe de rede nenhuma, para o
// teste seco (`testar-validar-fluxo.mjs`) provar as contas sem SSH.
// ---------------------------------------------------------------------------

/**
 * Cada linha do `sessao.jsonl` (`ponte-arquiteta.mjs` `enviar`, `arquiteta.ts`
 * `opts.emitir`) é JSON solto carimbado com `em` (ISO, `new Date().
 * toISOString()`) — DIFERENTE do `ts` "AAAA-MM-DD HH:MM:SS" do AuditLog do
 * Windows que `lerEventos`/`parseTs` (acima) entendem. `\r` sobra quando o
 * arquivo atravessa Windows↔VPS — cortado antes do parse, mesma régua de
 * `lerEventos` para linha corrompida (ignora, não derruba o script).
 */
export function parseJsonlSolto(conteudo) {
  if (typeof conteudo !== 'string') return []
  const eventos = []
  for (const linhaCrua of conteudo.split('\n')) {
    const linha = linhaCrua.replace(/\r$/, '').trim()
    if (!linha) continue
    try {
      eventos.push(JSON.parse(linha))
    } catch {
      // linha corrompida — ignora, mesma régua de lerEventos
    }
  }
  return eventos
}

/** `eventos` do `sessao.jsonl`, carimbados com `_t` (ms, de `em`) e ordenados. Evento sem `em` parseável fica de fora. */
export function ordenarSessaoPorEm(eventos) {
  return eventos
    .map((e) => ({ ...e, _t: typeof e.em === 'string' ? Date.parse(e.em) : Number.NaN }))
    .filter((e) => Number.isFinite(e._t))
    .sort((a, b) => a._t - b._t)
}

const FERRAMENTAS_DE_EXECUTAR_FASE = new Set([
  'mcp__arquiteta__executar_fase',
  'mcp__arquiteta__executar_fases'
])

/**
 * G.25 §1 — a MESMA máquina de estados que decompôs os 32,7 minutos:
 * **executor** (`ferramenta-inicio` de `executar_fase`/`executar_fases` até
 * o `fase-fim` CORRESPONDENTE) e **review** (`ferramenta-inicio` de
 * `revisar_mudanca` até o `fase-fim` correspondente) — os dois usam
 * `rodarExecutor` (`arquiteta.ts`) por baixo, que repassa CRU, para este
 * mesmo canal, cada evento do processo-filho (inclusive o `ferramenta-
 * inicio`/`ferramenta-fim` das ferramentas QUE ELE PRÓPRIO usa por dentro —
 * é por isso que um review real mostra `Bash`/`Read` intercalados entre o
 * `ferramenta-inicio` de `revisar_mudanca` e a volta: não é a Arquiteta
 * retomando o turno, é o revisor trabalhando) — e traduz o `turno-fim` do
 * filho para `fase-fim` sempre, mas SÓ carimba `fase: numero` quando
 * `rodarExecutor` foi chamado com `extra.fase` (o caso de `executar_fase`;
 * `revisar_mudanca` nunca passa `extra.fase`). Por isso o par certo é: um
 * `fase-fim` COM `fase` fecha o executor que abriu por último; um `fase-fim`
 * SEM `fase` fecha o review — nunca "o evento seguinte", que na prática é
 * quase sempre uma ferramenta do PRÓPRIO revisor, não a volta da Arquiteta
 * (medido contra o log real do laboratório: sem esta distinção, "review"
 * dava 6s onde o G.25 §1 mediu 181s e 226s).
 *
 * **Espera pelo Jean**: `pergunta` até a `resposta` do MESMO `id`. **Condução**
 * é o que sobra do tempo total depois de tirar os três. `eventos` já
 * ordenados por `ordenarSessaoPorEm`.
 *
 * G.25 §15, rodada 4i (item c) — `review` deixou de ser um único número
 * bracket (`ferramenta-inicio` de `revisar_mudanca` até o próximo `fase-fim`
 * SEM `fase`). Dois motivos: (1) esse bracket soma junto qualquer
 * `revisar_mudanca` — `tipo: 'fase'` OU `'final'` — sem separar o que
 * BLOQUEIA a Arquiteta do que não bloqueia; (2) um final que vira SÍNTESE
 * (G.25 §9 — os parciais resumidos, sem abrir sessão Opus nova) NUNCA passa
 * por `rodarExecutor`/`fase-fim` — o bracket ficava aberto pra sempre e
 * contaminava tudo depois dele. `reviewFinaisMs` (só `tipo: 'final'`, real +
 * síntese) agora soma o `ms` de `review-veredito` (G.25 §14 rodada 4h item
 * a — emitido pelo handler nos dois caminhos, com `tipo` e `ms` direto, sem
 * depender de `fase-fim`); sessão antiga sem `review-veredito` cai no
 * fallback: `ms` do `ferramenta-resultado` de `revisar_mudanca`, pareado por
 * `toolUseId` com o `ferramenta-inicio` que abriu (guarda o `tipo` de lá).
 * `reviewFundoMs` (parciais em fundo, NÃO bloqueiam) é novo aqui: soma
 * `review-fundo` `estado: 'iniciado'` até `'concluido'`/`'erro'`/`'coberto'`
 * da MESMA fase — informativo, nunca entra na subtração de `conducaoMs`.
 * Se a subtração ainda assim der negativo (fases em paralelo,
 * `executar_fases`), `conducaoMs` sai 0 e `conducaoSobreposta` avisa —
 * quem lê decide como mostrar isso (nunca como um 0,0 seco que parece alvo
 * batido).
 */
export function decomporSessaoG25(eventos) {
  if (eventos.length < 2) {
    return { totalMs: 0, executorMs: 0, reviewFinaisMs: 0, reviewFundoMs: 0, esperaMs: 0, conducaoMs: 0, conducaoSobreposta: false }
  }
  const totalMs = eventos[eventos.length - 1]._t - eventos[0]._t

  let executorMs = 0
  let executorAbertoEm = null
  let esperaMs = 0
  const perguntasAbertas = new Map()

  // review final (bloqueia): review-veredito.ms é a fonte preferida (tem
  // `tipo` e `ms` direto, os dois caminhos — real e síntese — emitem);
  // ferramenta-resultado.ms (pareado por toolUseId) é o fallback pra sessão
  // sem review-veredito (antes da rodada 4h). Nunca soma os dois: se a
  // sessão tem QUALQUER review-veredito de final, ele manda sozinho.
  const tipoRevisarMudancaPorToolUseId = new Map()
  let reviewFinaisViaVeredito = 0
  let vereditosDeFinalVistos = 0
  let reviewFinaisViaResultado = 0

  // parciais em fundo (não bloqueiam): review-fundo iniciado→concluido
  // (ou erro/coberto) da MESMA fase.
  let reviewFundoMs = 0
  const fundoAbertoPorFase = new Map()

  for (const e of eventos) {
    if (e.event === 'ferramenta-inicio' && FERRAMENTAS_DE_EXECUTAR_FASE.has(e.nome)) {
      if (executorAbertoEm === null) executorAbertoEm = e._t
    } else if (e.event === 'ferramenta-inicio' && e.nome === 'mcp__arquiteta__revisar_mudanca') {
      if (e.toolUseId) tipoRevisarMudancaPorToolUseId.set(e.toolUseId, e.input?.tipo === 'final' ? 'final' : 'fase')
    } else if (e.event === 'fase-fim') {
      if (typeof e.fase === 'number' && executorAbertoEm !== null) {
        executorMs += e._t - executorAbertoEm
        executorAbertoEm = null
      }
    } else if (e.event === 'review-veredito' && e.tipo === 'final' && typeof e.ms === 'number') {
      reviewFinaisViaVeredito += e.ms
      vereditosDeFinalVistos++
    } else if (
      e.event === 'ferramenta-resultado' &&
      e.nome === 'mcp__arquiteta__revisar_mudanca' &&
      typeof e.ms === 'number' &&
      e.toolUseId &&
      tipoRevisarMudancaPorToolUseId.get(e.toolUseId) === 'final'
    ) {
      reviewFinaisViaResultado += e.ms
    } else if (e.event === 'review-fundo' && e.estado === 'iniciado') {
      const chave = e.fase ?? '?'
      if (!fundoAbertoPorFase.has(chave)) fundoAbertoPorFase.set(chave, e._t)
    } else if (e.event === 'review-fundo' && (e.estado === 'concluido' || e.estado === 'erro' || e.estado === 'coberto')) {
      const chave = e.fase ?? '?'
      const abertoEm = fundoAbertoPorFase.get(chave)
      if (typeof abertoEm === 'number') {
        reviewFundoMs += e._t - abertoEm
        fundoAbertoPorFase.delete(chave)
      }
    } else if (e.event === 'pergunta' && typeof e.id === 'string') {
      perguntasAbertas.set(e.id, e._t)
    } else if (e.event === 'resposta' && typeof e.id === 'string' && perguntasAbertas.has(e.id)) {
      esperaMs += e._t - perguntasAbertas.get(e.id)
      perguntasAbertas.delete(e.id)
    }
  }
  const reviewFinaisMs = vereditosDeFinalVistos > 0 ? reviewFinaisViaVeredito : reviewFinaisViaResultado
  const conducaoBrutaMs = totalMs - executorMs - reviewFinaisMs - esperaMs
  const conducaoSobreposta = conducaoBrutaMs < 0
  const conducaoMs = Math.max(0, conducaoBrutaMs)
  return { totalMs, executorMs, reviewFinaisMs, reviewFundoMs, esperaMs, conducaoMs, conducaoSobreposta }
}

/** Soma de `texto` (toda fala da Arquiteta neste canal) mais `JSON.stringify(input)` de cada `ferramenta-inicio` `mcp__arquiteta__*` — o "livro por atividade" do G.25 §2. */
export function caracteresGeradosPelaArquiteta(eventos) {
  let total = 0
  for (const e of eventos) {
    if (e.event === 'texto' && typeof e.texto === 'string') total += e.texto.length
    if (
      e.event === 'ferramenta-inicio' &&
      typeof e.nome === 'string' &&
      e.nome.startsWith('mcp__arquiteta__')
    ) {
      total += JSON.stringify(e.input ?? {}).length
    }
  }
  return total
}

/** Tamanho (caracteres) do `evidencia` de cada `marcar_fase` — máximo e mediana, contra o `LIMITE_VEREDITO_FASE` (200) de `arquiteta.ts`. */
export function estatisticasVeredito(eventos) {
  const tamanhos = eventos
    .filter((e) => e.event === 'ferramenta-inicio' && e.nome === 'mcp__arquiteta__marcar_fase')
    .map((e) => String(e.input?.evidencia ?? '').length)
  if (!tamanhos.length) return { n: 0, max: null, mediana: null }
  return { n: tamanhos.length, max: Math.max(...tamanhos), mediana: mediana(tamanhos) }
}

const REGEX_FASE_DE_EVIDENCIA_OU_COMMIT = /evid[êe]ncia|commit|consolid/i

/** `atividade.json` → fases planejadas no gate (sem `acrescentadaEm`) vs. executadas (`estado !== 'pendente'`) e suas tentativas, mais a heurística "fase só para evidência/commit" (G.25 §8 alavanca 3 — deveria dar zero; virou a ferramenta `consolidar`). */
export function analisarFasesDoPlano(atividadeJson) {
  const fases = Array.isArray(atividadeJson?.fases) ? atividadeJson.fases : []
  const planejadas = fases.filter((f) => !f.acrescentadaEm).length
  const executadas = fases.filter((f) => f.estado && f.estado !== 'pendente')
  const tentativas = executadas.reduce((soma, f) => soma + (Number(f.tentativa) || 1), 0)
  const deEvidenciaOuCommit = fases.filter(
    (f) =>
      REGEX_FASE_DE_EVIDENCIA_OU_COMMIT.test(f.nome ?? '') ||
      REGEX_FASE_DE_EVIDENCIA_OU_COMMIT.test(f.instrucao ?? '')
  ).length
  return {
    totalFases: fases.length,
    planejadas,
    executadasNumero: executadas.length,
    tentativas,
    deEvidenciaOuCommit
  }
}

/** `Set` com o número de cada fase que teve `teste-da-fase` com `comando` reconhecido (item 1 deste mesmo pacote — `arquiteta.ts`, `executar_fase`). */
export function fasesComTesteReconhecido(eventos) {
  const numeros = new Set()
  for (const e of eventos) {
    if (e.event === 'teste-da-fase' && e.comando) numeros.add(e.numero)
  }
  return numeros
}

/** Contagem de `historiador-escreveu` por `tipo` — `fase` é o que este placar compara contra "1 por fase". */
export function contarHistoriador(eventos) {
  const porTipo = {}
  for (const e of eventos) {
    if (e.event !== 'historiador-escreveu') continue
    const t = e.tipo ?? '?'
    porTipo[t] = (porTipo[t] ?? 0) + 1
  }
  return porTipo
}

/** `Set` com o número de cada fase que teve `review-fundo` `estado: 'concluido'`. */
export function fasesComReviewDeFundoConcluido(eventos) {
  const numeros = new Set()
  for (const e of eventos) {
    if (e.event === 'review-fundo' && e.estado === 'concluido') numeros.add(e.fase)
  }
  return numeros
}

/** Quantas vezes `revisar_mudanca` rodou com `tipo: 'final'` — real E síntese juntos (ver `contarReviewFinalPorTipo` para separar). */
export function contarReviewFinal(eventos) {
  return eventos.filter(
    (e) =>
      e.event === 'ferramenta-inicio' &&
      e.nome === 'mcp__arquiteta__revisar_mudanca' &&
      e.input?.tipo === 'final'
  ).length
}

/**
 * G.25 §10 item 7 (rodada 4d) — `contarReviewFinal` sozinho mistura DUAS
 * coisas que o placar precisa separar: o review final REAL (sessão Opus de
 * verdade) e a SÍNTESE (G.25 §9: os parciais resumidos, sem abrir sessão
 * nova — `deveForcarSinteseNoTerceiroFinal`/`podeSintetizarFinal`,
 * `arquiteta.ts`). O sinal de síntese é o evento `review-fundo { estado:
 * 'sintese' }`, emitido exatamente uma vez por chamada que tomou esse
 * caminho (`opts.emitir`, logo depois de `atividades.registrarReview('final',
 * ...)` na síntese) — `real` é o total MENOS as sínteses, nunca negativo.
 */
export function contarReviewFinalPorTipo(eventos) {
  const total = contarReviewFinal(eventos)
  const sintese = eventos.filter((e) => e.event === 'review-fundo' && e.estado === 'sintese').length
  return { total, sintese, real: Math.max(0, total - sintese) }
}

/**
 * G.27 §6 — quantas vezes uma ferramenta `mcp__arquiteta__*` devolveu
 * `ok: false` nesta sessão (`ferramenta-resultado`, `ponte-arquiteta.mjs`),
 * e os nomes CURTOS (sem o prefixo `mcp__arquiteta__`) distintos que
 * recusaram — o placar mostra os dois. Alvo 0: toda recusa é uma chamada que
 * a Arquiteta fez fora do que a ferramenta aceita.
 */
export function recusasDeFerramenta(eventos) {
  const recusas = eventos.filter((e) => e.event === 'ferramenta-resultado' && e.ok === false)
  const nomes = [...new Set(recusas.map((e) => String(e.nome ?? '').replace(/^mcp__.*?__/, '')))].sort()
  return { total: recusas.length, nomes }
}

/** `true` se `consolidar` foi chamado alguma vez nesta sessão. */
export function consolidarFoiChamado(eventos) {
  return eventos.some((e) => e.event === 'ferramenta-inicio' && e.nome === 'mcp__arquiteta__consolidar')
}

/** O evento `modelo` com `motivo: 'pos-gate'`, ou `null`. */
export function modeloPosGateDaSessao(eventos) {
  return eventos.find((e) => e.event === 'modelo' && e.motivo === 'pos-gate') ?? null
}

/**
 * G.25 §9 (R4d, item 3.a): no modo `exec-plan` o plano já chega aprovado —
 * não há GATE nenhum para trocar de modelo no meio da sessão
 * (`jaNasceNoModeloPosGate`, `ponte-arquiteta.mjs`), então o evento `modelo
 * {motivo: 'pos-gate'}` nunca existe, e `modeloPosGateDaSessao` sempre
 * devolve `null` — a medição de "buscar" (2026-09-14) bateu nisso: a sessão
 * nasceu DIRETO em Sonnet (o `modelo` do evento `sessao`, a primeira linha
 * do jsonl) e o placar acusou "falta evento modelo" mesmo a alavanca 2
 * tendo funcionado. `true` quando o evento `sessao` já chega em Sonnet.
 */
export function sessaoNasceuEmSonnet(eventos) {
  const ev = eventos.find((e) => e.event === 'sessao')
  return !!ev && typeof ev.modelo === 'string' && ev.modelo.startsWith('claude-sonnet')
}

/** O `aviso` de conclusão com `boletim`, ou `null`. */
export function boletimDaSessao(eventos) {
  return eventos.find((e) => e.event === 'aviso' && e.tipo === 'concluida' && e.boletim) ?? null
}

/** Soma de `custoUsd` de todo `turno-fim` da sessão — cruza com `custoConducaoUsd` do `atividade.json`. */
export function somaTurnoFim(eventos) {
  return eventos
    .filter((e) => e.event === 'turno-fim' && typeof e.custoUsd === 'number')
    .reduce((soma, e) => soma + e.custoUsd, 0)
}

/**
 * G.25 §9 (R4d, item 3.c) — o "CICLO DE REVIEW": do FIM da última fase
 * NUMERADA do plano (o último `fase-fim` com `fase` numérico — o executor
 * fechando, não o review) até a CONCLUSÃO da atividade. É o gargalo que
 * sobrou depois da rodada 4 (§9 do documento): "buscar" ficou em 3,6 min de
 * fases mas 19,6 min neste trecho — review final esperando parcial,
 * vereditos longos, um segundo final pelo achado. Alvo <6min.
 *
 * "Conclusão" é o `aviso{tipo:'concluida'}` (o boletim, quando existe — o
 * marco mais preciso: é o que a Mikoshi mostra como "terminou"), senão o
 * `ferramenta-inicio` de `concluir_atividade`/`cancelar_atividade`. `eventos`
 * já ordenados (mesma convenção de `decomporSessaoG25`). `null` sem os dois
 * pontos (nenhuma fase numerada fechou nesta sessão, ou ela não concluiu/
 * cancelou).
 */
export function cicloDeReviewMs(eventos) {
  const fasesFechadas = eventos.filter((e) => e.event === 'fase-fim' && typeof e.fase === 'number')
  if (!fasesFechadas.length) return null
  const fimDaUltimaFase = fasesFechadas[fasesFechadas.length - 1]._t

  const boletim = boletimDaSessao(eventos)
  const conclusao =
    boletim?._t ??
    eventos.find(
      (e) =>
        e.event === 'ferramenta-inicio' &&
        (e.nome === 'mcp__arquiteta__concluir_atividade' || e.nome === 'mcp__arquiteta__cancelar_atividade')
    )?._t ??
    null
  if (typeof conclusao !== 'number' || conclusao < fimDaUltimaFase) return null
  return conclusao - fimDaUltimaFase
}

/** Quantidade de linhas `#### ... — o que aconteceu` no `historico.md` — a marca que `historiador.mjs` deixa a cada seção escrita. */
export function contarSecoesHistoriadorNoMd(conteudoMd) {
  if (typeof conteudoMd !== 'string' || !conteudoMd) return 0
  const m = conteudoMd.match(/^####.*o que aconteceu/gim)
  return m ? m.length : 0
}

/**
 * As 13 linhas do placar (tabela do pedido do Jean), cada uma
 * `{ nome, ok, detalhe }` — `ok` é `true`/`false`/`null` (`null` = "– sem
 * dado", fora da contagem de falhas). `fontes`: `{ eventosSessao,
 * atividadeJson, historicoMd, arquivosFases }` — `eventosSessao` é a lista
 * CRUA (não precisa vir ordenada; esta função ordena). Puro — nenhuma
 * chamada de rede aqui, é por isso que o teste seco passa fixtures direto.
 */
export function montarPlacarG25(fontes) {
  const linhas = []
  const eventos = ordenarSessaoPorEm(fontes?.eventosSessao ?? [])
  const semSessao = eventos.length === 0

  function semDado(nome, motivo) {
    linhas.push({ nome, ok: null, detalhe: `– sem dado${motivo ? ` (${motivo})` : ''}` })
  }

  // 1. tempo total
  if (semSessao) {
    semDado('tempo total', 'sem sessao.jsonl')
  } else {
    // G.25 §11 (rodada 4e, achado 3): o alvo é "até 14 minutos", não uma
    // faixa 8–14 — uma atividade mais RÁPIDA que 8 min não é um defeito
    // (a medição "renomear uma tarefa" fechou em 5,4 min e é o resultado
    // que o G.25 buscava, não uma falha do placar). Só o teto conta.
    const min = decomporSessaoG25(eventos).totalMs / 60000
    linhas.push({ nome: 'tempo total', ok: min <= 14, detalhe: `${min.toFixed(1)} min (alvo até 14)` })
  }

  // 2. decomposição — G.25 §15, rodada 4i (item c): ver o comentário de
  // `decomporSessaoG25` para o porquê de "review" virar dois números
  // (finais bloqueiam, parciais em fundo não) e a condução nunca sair "0,0"
  // seco quando as duas fases se sobrepõem.
  let decomp = null
  if (semSessao) {
    semDado('decomposição', 'sem sessao.jsonl')
  } else {
    decomp = decomporSessaoG25(eventos)
    const condMin = decomp.conducaoMs / 60000
    const trechoConducao = decomp.conducaoSobreposta
      ? `condução ≈0min (fases sobrepostas)`
      : `condução ${condMin.toFixed(1)}min (alvo <5)`
    linhas.push({
      nome: 'decomposição',
      ok: decomp.conducaoSobreposta ? null : condMin < 5,
      detalhe:
        `executor ${(decomp.executorMs / 60000).toFixed(1)}min · ` +
        `review final ${(decomp.reviewFinaisMs / 60000).toFixed(1)}min (bloqueia) · ` +
        `parciais em fundo ${(decomp.reviewFundoMs / 60000).toFixed(1)}min (não bloqueiam) · ` +
        `${trechoConducao} · ` +
        `espera pelo Jean ${(decomp.esperaMs / 60000).toFixed(1)}min`
    })
  }

  // 3. modelo pós-gate
  if (semSessao) {
    semDado('modelo pós-gate', 'sem sessao.jsonl')
  } else {
    const ev = modeloPosGateDaSessao(eventos)
    // G.25 §9 (R4d, item 3.a): sem o evento de troca, a sessão pode ainda
    // assim já ter NASCIDO em Sonnet (modo exec-plan, sem gate) — ver o
    // comentário de `sessaoNasceuEmSonnet`.
    const nasceuEmSonnet = !ev && sessaoNasceuEmSonnet(eventos)
    linhas.push({
      nome: 'modelo pós-gate',
      ok: (!!ev && typeof ev.modelo === 'string' && ev.modelo.includes('sonnet')) || nasceuEmSonnet,
      detalhe: ev
        ? `modelo=${ev.modelo}`
        : nasceuEmSonnet
          ? `nasceu em sonnet (${eventos.find((e) => e.event === 'sessao')?.modelo}, modo exec-plan — sem gate para trocar)`
          : 'falta evento modelo (motivo=pos-gate)'
    })
  }

  // 4. caracteres gerados
  if (semSessao) {
    semDado('caracteres gerados pela Arquiteta', 'sem sessao.jsonl')
  } else {
    const chars = caracteresGeradosPelaArquiteta(eventos)
    linhas.push({
      nome: 'caracteres gerados pela Arquiteta',
      ok: chars < 40000,
      detalhe: `${chars} caracteres (alvo <40 mil)`
    })
  }

  // 5. vereditos
  if (semSessao) {
    semDado('vereditos (marcar_fase)', 'sem sessao.jsonl')
  } else {
    const stats = estatisticasVeredito(eventos)
    if (stats.n === 0) {
      semDado('vereditos (marcar_fase)', 'nenhum marcar_fase na sessão')
    } else {
      linhas.push({
        nome: 'vereditos (marcar_fase)',
        ok: stats.max <= 200,
        detalhe: `max=${stats.max} mediana=${stats.mediana} (n=${stats.n}, alvo ≤200)`
      })
    }
  }

  // 6. fases (planejadas × executadas)
  let infoFases = null
  if (!fontes?.atividadeJson) {
    semDado('fases (planejadas × executadas)', 'sem atividade.json')
  } else {
    infoFases = analisarFasesDoPlano(fontes.atividadeJson)
    linhas.push({
      nome: 'fases (planejadas × executadas)',
      ok: infoFases.deEvidenciaOuCommit === 0,
      detalhe:
        `planejadas=${infoFases.planejadas} executadas=${infoFases.executadasNumero} ` +
        `tentativas=${infoFases.tentativas} de evidência/commit=${infoFases.deEvidenciaOuCommit} (alvo 0)`
    })
  }

  // 7. teste da fase
  if (semSessao) {
    semDado('teste da fase', 'sem sessao.jsonl')
  } else {
    const comTeste = fasesComTesteReconhecido(eventos)
    const alvo = infoFases ? infoFases.executadasNumero : null
    linhas.push({
      nome: 'teste da fase',
      ok: alvo === null ? comTeste.size > 0 : comTeste.size === alvo,
      detalhe:
        alvo === null
          ? `${comTeste.size} fase(s) com comando reconhecido (sem atividade.json para comparar)`
          : `${comTeste.size} de ${alvo} fase(s) executada(s) com comando reconhecido (alvo 1 por fase)`
    })
  }

  // 8. historiador
  if (semSessao) {
    semDado('historiador', 'sem sessao.jsonl')
  } else {
    const porTipo = contarHistoriador(eventos)
    const secoesNoMd = contarSecoesHistoriadorNoMd(fontes?.historicoMd)
    const alvo = infoFases ? infoFases.executadasNumero : null
    const deFase = porTipo.fase ?? 0
    linhas.push({
      nome: 'historiador',
      ok: alvo === null ? deFase > 0 : deFase === alvo,
      detalhe:
        `${deFase} evento(s) historiador-escreveu (tipo=fase)` +
        (alvo !== null ? ` de ${alvo} fase(s) (alvo 1 por fase)` : '') +
        ` · ${secoesNoMd} seção(ões) "o que aconteceu" no historico.md`
    })
  }

  // 9. reviews parciais
  if (semSessao) {
    semDado('reviews parciais', 'sem sessao.jsonl')
  } else {
    const concluidos = fasesComReviewDeFundoConcluido(eventos)
    const arquivosReview = (fontes?.arquivosFases ?? []).filter((a) => /^review-\d+\.md$/.test(a))
    linhas.push({
      nome: 'reviews parciais',
      ok: concluidos.size === arquivosReview.length,
      detalhe:
        `${concluidos.size} review-fundo concluído(s) · ${arquivosReview.length} arquivo(s) ` +
        `fases/review-N.md (alvo 1 por fase com mudança)`
    })
  }

  // 10. review final — G.25 §10 item 7 (rodada 4d): separa REAL de SÍNTESE
  // (ver `contarReviewFinalPorTipo`) — os dois contando juntos fazia uma
  // atividade com 1 review de verdade + 1 síntese (o desenho de duas
  // trilhas do G.25 §9, funcionando como planejado) acusar "2 de 1".
  if (semSessao) {
    semDado('review final', 'sem sessao.jsonl')
  } else {
    const { real, sintese } = contarReviewFinalPorTipo(eventos)
    linhas.push({ nome: 'review final', ok: real === 1, detalhe: `${real} real + ${sintese} síntese (alvo: 1 real)` })
  }

  // 11. consolidar
  if (semSessao) {
    semDado('consolidar', 'sem sessao.jsonl')
  } else {
    const chamou = consolidarFoiChamado(eventos)
    const fasesComGitCommit = infoFases
      ? (fontes.atividadeJson.fases ?? []).filter((f) => /git commit/i.test(f.instrucao ?? '')).length
      : null
    linhas.push({
      nome: 'consolidar',
      ok: chamou && (fasesComGitCommit === null || fasesComGitCommit === 0),
      detalhe:
        `consolidar ${chamou ? 'chamado' : 'NÃO chamado'}` +
        (fasesComGitCommit === null
          ? ''
          : ` · ${fasesComGitCommit} fase(s) de executor com "git commit" na instrução (alvo 0)`)
    })
  }

  // 12. boletim
  if (semSessao) {
    semDado('boletim', 'sem sessao.jsonl')
  } else {
    const av = boletimDaSessao(eventos)
    linhas.push({
      nome: 'boletim',
      ok: !!av && typeof av.boletim?.custoTempo === 'string',
      detalhe: av ? `custoTempo="${av.boletim?.custoTempo}"` : 'falta aviso (tipo=concluida) com boletim'
    })
  }

  // 13. custo — G.25 §11 (rodada 4e, achado 2 — "um custo só"): atividade.json
  // é a FONTE dos três números — `custoFasesUsd` (executores + reviews),
  // `custoConducaoUsd`, `custoTotalUsd = fases + condução`, gravados de
  // verdade ao concluir/cancelar (`atividades.ts#concluir`/`#cancelar`), não
  // recalculados aqui. O ✓ agora CONFERE a consistência (total persistido
  // bate com fases+condução), não só a presença. Atividade ANTIGA (de antes
  // desta rodada) só tem o `custoTotalUsd` velho, que era só fases apesar do
  // nome — cai para ele como `fasesUsd` (mesma migração de
  // `atividades.ts#lerEstado`), mas sem como conferir consistência (o total
  // nunca foi persistido de verdade nela) — sai ✓ só pela presença, como
  // antes desta rodada, para não quebrar leitura de atividade arquivada há
  // mais tempo.
  if (!fontes?.atividadeJson) {
    semDado('custo', 'sem atividade.json')
  } else {
    const a = fontes.atividadeJson
    const formatoNovo = typeof a.custoFasesUsd === 'number'
    const fasesUsd = formatoNovo ? a.custoFasesUsd : typeof a.custoTotalUsd === 'number' ? a.custoTotalUsd : null
    const conducaoUsd = typeof a.custoConducaoUsd === 'number' ? a.custoConducaoUsd : 0
    const totalCalculado = fasesUsd === null ? null : fasesUsd + conducaoUsd
    const totalPersistido = typeof a.custoTotalUsd === 'number' ? a.custoTotalUsd : null
    const bate = formatoNovo && totalPersistido !== null && totalCalculado !== null && Math.abs(totalPersistido - totalCalculado) < 0.0001
    const somaSessao = semSessao ? null : somaTurnoFim(eventos)
    const totalParaMostrar = formatoNovo && totalPersistido !== null ? totalPersistido : totalCalculado
    linhas.push({
      nome: 'custo',
      ok: formatoNovo ? bate : totalCalculado !== null,
      detalhe:
        totalParaMostrar === null
          ? 'atividade.json sem custoFasesUsd nem custoTotalUsd'
          : `US$ ${totalParaMostrar.toFixed(4)} (fases US$ ${fasesUsd.toFixed(4)} + condução US$ ${conducaoUsd.toFixed(4)})` +
            (formatoNovo && !bate ? ` — NÃO BATE: custoTotalUsd persistido diz US$ ${(totalPersistido ?? Number.NaN).toFixed(4)}` : '') +
            (formatoNovo ? '' : ' [formato antigo: sem custoFasesUsd/custoTotalUsd persistido de verdade]') +
            (somaSessao === null ? '' : ` · soma turno-fim da sessão US$ ${somaSessao.toFixed(4)}`)
    })
  }

  // 14. ciclo de review (G.25 §9, R4d, item 3.c)
  if (semSessao) {
    semDado('ciclo de review', 'sem sessao.jsonl')
  } else {
    const cicloMs = cicloDeReviewMs(eventos)
    if (cicloMs === null) {
      semDado('ciclo de review', 'sem fase numerada fechada, ou a atividade não concluiu/cancelou nesta sessão')
    } else {
      const min = cicloMs / 60000
      linhas.push({
        nome: 'ciclo de review',
        ok: min < 6,
        detalhe: `${min.toFixed(1)} min (alvo <6 — do fim da última fase até a conclusão)`
      })
    }
  }

  // 15. recusas de ferramenta (G.27 §6)
  if (semSessao) {
    semDado('recusas de ferramenta', 'sem sessao.jsonl')
  } else {
    const { total, nomes } = recusasDeFerramenta(eventos)
    linhas.push({
      nome: 'recusas de ferramenta',
      ok: total === 0,
      detalhe: `${total}${nomes.length ? ` (${nomes.join(', ')})` : ''} (alvo 0)`
    })
  }

  return linhas
}

/** As linhas de `montarPlacarG25` formatadas — ✓/✗/– por linha e um veredito de uma frase no fim. */
export function formatarPlacarG25(linhas) {
  const saida = []
  saida.push('-- (d) placar G.25 (docs/G25-LENTIDAO-DA-ARQUITETA.md) --')
  const largura = Math.max(...linhas.map((l) => l.nome.length), 'medida'.length)
  let falhas = 0
  let semDadoN = 0
  for (const l of linhas) {
    const marca = l.ok === null ? '–' : l.ok ? '✓' : '✗'
    if (l.ok === null) semDadoN++
    else if (!l.ok) falhas++
    saida.push(`${marca} ${l.nome.padEnd(largura)}  ${l.detalhe}`)
  }
  saida.push('')
  saida.push(
    falhas === 0
      ? semDadoN === 0
        ? 'Placar G.25: todas as medidas dentro do alvo.'
        : `Placar G.25: as medidas com dado bateram o alvo (${semDadoN} sem dado nesta rodada).`
      : `Placar G.25: ${falhas} medida(s) fora do alvo — ver detalhe acima.`
  )
  return saida.join('\n')
}

/**
 * G.25 §9 (R4d, item 3.b) — achado da medição de 2026-09-14: a cópia de
 * `copiarSessaoParaAtividade` acontece em `antesDeArquivar`, ANTES do
 * `aviso`/`turno-fim`/`processo-fim` — a rodada 4b acrescenta a CAUDA
 * (`acrescentarCaudaDaSessao`, `ponte-arquiteta.mjs`) para cobrir isso dali
 * para frente, mas um `sessao.jsonl` de ANTES dessa correção (ou uma cópia
 * que falhou por outro motivo) ainda pode parar no meio, e o placar
 * acusaria "falta boletim"/"turno-fim 0" numa atividade que na verdade
 * terminou normal — o `arq-<apelido>.jsonl` VIVO da ponte (mesma chave por
 * PROJETO, nunca apagado entre atividades) tem o resto.
 *
 * Só entra em ação quando o arquivado NÃO termina em `processo-fim`. Compara
 * `sessionId` (do evento `sessao`) para achar a JANELA certa dentro do jsonl
 * vivo — sem isso, uma atividade SEGUINTE que já tenha começado a escrever
 * na mesma chave vazaria para dentro deste placar. Pura: recebe os dois
 * arrays já parseados (`parseJsonlSolto`), sem SSH aqui.
 */
export function completarSessaoComPonteViva(eventosArquivados, eventosPonteViva) {
  if (!eventosArquivados?.length) return eventosArquivados ?? []
  if (eventosArquivados.some((e) => e.event === 'processo-fim')) return eventosArquivados
  const sessaoArquivada = eventosArquivados.find((e) => e.event === 'sessao')
  const sessionId = sessaoArquivada?.sessionId
  if (!sessionId || !eventosPonteViva?.length) return eventosArquivados

  const vivosOrdenados = ordenarSessaoPorEm(eventosPonteViva)
  const inicio = vivosOrdenados.findIndex((e) => e.event === 'sessao' && e.sessionId === sessionId)
  if (inicio === -1) return eventosArquivados
  const fimEncontrado = vivosOrdenados.findIndex((e, i) => i > inicio && e.event === 'processo-fim')
  const fim = fimEncontrado === -1 ? vivosOrdenados.length - 1 : fimEncontrado
  const janela = vivosOrdenados.slice(inicio, fim + 1)

  // Só o que o arquivado ainda não tem — chave simples (carimbo + tipo) que
  // basta para este uso (é o placar, não a fonte de verdade): duas linhas
  // do mesmo evento no mesmo milissegundo desta mesma sessão seriam uma
  // coincidência sem custo real de duplicar aqui.
  const jaTem = new Set(eventosArquivados.map((e) => `${e.em ?? ''}|${e.event}`))
  const faltando = janela.filter((e) => !jaTem.has(`${e.em ?? ''}|${e.event}`))
  return faltando.length ? [...eventosArquivados, ...faltando] : eventosArquivados
}

/**
 * Busca as quatro fontes do placar na VPS, só leitura (`cat`/`ls`, nunca
 * `node testar.mjs`) — resolve o `sessao.jsonl` na ordem do pedido: backlog
 * (atividade fechada) → atividades (ainda aberta) → o jsonl cru da ponte
 * (`arq-<apelido>.jsonl`, quando a atividade nunca teve `sessao.jsonl`
 * próprio — antes da cópia por atividade, G.24 A5, ou sem pasta nenhuma).
 * `null` sem slug — não há pasta para olhar.
 */
export function buscarFontesDoPlacarG25NaVps(slug, apelido, host = HOST_PADRAO) {
  if (!slug) return null
  const pastaBacklog = `"$HOME"/backlog/${slug}`
  const pastaAtividades = `"$HOME"/atividades/${slug}`
  const caminhoPonte = apelido ? `"$HOME"/mikoshi-ponte/sessoes/arq-${apelido}.jsonl` : null

  function catOuVazio(caminho) {
    try {
      return ssh(host, `cat ${caminho} 2>/dev/null || true`)
    } catch {
      return ''
    }
  }

  let sessaoTexto = catOuVazio(`${pastaBacklog}/sessao.jsonl`)
  let origemSessao = sessaoTexto.trim() ? 'backlog' : null
  if (!origemSessao) {
    sessaoTexto = catOuVazio(`${pastaAtividades}/sessao.jsonl`)
    origemSessao = sessaoTexto.trim() ? 'atividades (ainda aberta)' : null
  }
  if (!origemSessao && caminhoPonte) {
    sessaoTexto = catOuVazio(caminhoPonte)
    origemSessao = sessaoTexto.trim() ? 'ponte (arq-<apelido>.jsonl)' : null
  }

  const atividadeTexto = catOuVazio(`${pastaBacklog}/atividade.json`)
  let atividadeJson = null
  try {
    atividadeJson = atividadeTexto.trim() ? JSON.parse(atividadeTexto) : null
  } catch {
    atividadeJson = null
  }

  const historicoTexto = catOuVazio(`${pastaBacklog}/historico.md`)

  let arquivosFases = []
  try {
    const ls = ssh(host, `ls -1 ${pastaBacklog}/fases 2>/dev/null || true`)
    arquivosFases = ls
      .split('\n')
      .map((l) => l.replace(/\r$/, '').trim())
      .filter(Boolean)
  } catch {
    arquivosFases = []
  }

  let eventosSessao = origemSessao ? parseJsonlSolto(sessaoTexto) : []
  // G.25 §9 (R4d, item 3.b) — ver o comentário de `completarSessaoComPonteViva`:
  // só busca o jsonl vivo quando a fonte já resolvida NÃO é ele mesmo (senão
  // seria reler o mesmo arquivo à toa), e só entra em ação de fato quando o
  // arquivado não terminar em `processo-fim`.
  if (origemSessao && origemSessao !== 'ponte (arq-<apelido>.jsonl)' && caminhoPonte) {
    const ponteTexto = catOuVazio(caminhoPonte)
    if (ponteTexto.trim()) {
      eventosSessao = completarSessaoComPonteViva(eventosSessao, parseJsonlSolto(ponteTexto))
    }
  }

  return {
    origemSessao,
    eventosSessao,
    atividadeJson,
    historicoMd: historicoTexto.trim() ? historicoTexto : null,
    arquivosFases
  }
}

/**
 * G.28 E8 (docs/G28-EVOLUCAO-DO-FLUXO-DA-ARQUITETA.md §3/§6) — tenta o
 * PLACAR pelo ÍNDICE (`ponte/indice.mjs#consultarPlacar`, projetado do
 * `sessao.jsonl` num SQLite já pronto na VPS) antes do caminho por
 * arquivo, só leitura via SSH (`node indice.mjs consultar placar <slug>`,
 * nunca escreve nada). `null` em qualquer situação em que o índice não
 * ajuda — banco ausente, `node:sqlite` indisponível, ou a atividade não
 * está no índice ainda (SSH devolve `null` como JSON, ou lança) — e quem
 * chama (`main()`, abaixo) cai para `buscarFontesDoPlacarG25NaVps` +
 * `montarPlacarG25` como sempre. Índice INCOMPLETO por natureza (não
 * guarda texto — ver o comentário do topo de `ponte/indice.mjs`): as
 * linhas que dependem de texto cru já saem "– sem dado" de lá, formatadas
 * pelo MESMO `formatarPlacarG25` do caminho por arquivo.
 */
export function buscarPlacarViaIndiceNaVps(slug, host = HOST_PADRAO) {
  if (!slug) return null
  try {
    const saida = ssh(host, `node ~/mikoshi-ponte/indice.mjs consultar placar ${slug} 2>/dev/null`)
    const resultado = JSON.parse(saida)
    if (!resultado || !Array.isArray(resultado.linhas)) return null
    return resultado.linhas
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Relatório
// ---------------------------------------------------------------------------

function fmtDelta(s) {
  if (s === null || s === undefined) return '—'
  return `+${s.toFixed(1)}s`
}

export function formatarRelatorio(apelido, tabela, checklist, meta = {}, vps = null, placar = null) {
  const linhas = []
  linhas.push(`=== G.16 — validação do fluxo: ${apelido} (${meta.data ?? '?'}) ===`)
  // G.17 §J.2: qual ATIVIDADE (slug) este relatório avalia, e se veio de
  // `--slug` ou da escolha automática (a mais recente do log) — sem isto
  // não dá pra saber, só olhando os números, qual das atividades do dia
  // gerou este roteiro.
  linhas.push(
    meta.slug
      ? `Atividade avaliada: ${meta.slug} (${meta.origemSlug === '--slug' ? 'escolhida via --slug' : 'a mais recente do log'})`
      : 'Nenhuma atividade registrada ainda para este apelido — sem slug para escolher.'
  )
  if (meta.caminho)
    linhas.push(
      `Arquivo: ${meta.caminho}${meta.existeArquivo === false ? ' (não existe ainda)' : ''}`
    )
  // G.17 §H: o desvio estimado entre o relógio da VPS e o do PC — mostrado
  // sempre que dá para calcular, para o Jean ver o número por trás dos
  // `atrasoMs` ajustados na tabela/roteiro (ver `desvioRelogioMsDoLog`).
  if (typeof meta.desvioRelogioMs === 'number') {
    const sinal = meta.desvioRelogioMs >= 0 ? 'adiantada' : 'atrasada'
    linhas.push(
      `Desvio de relógio estimado (VPS − PC, mediana): ${meta.desvioRelogioMs.toFixed(0)}ms — a VPS parece ${sinal}.`
    )
  }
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
  // G.17 §J.2c: item "não exercitado" (§2.4 sem nenhuma reprovação nesta
  // atividade) sai com '–', fora da contagem de falhas — um roteiro sem
  // reprovação não é um fluxo quebrado, só um caminho que esta rodada não
  // passou por perto.
  let falhas = 0
  let exercitados = 0
  let naoExercitados = 0
  for (const item of checklist) {
    if (item.naoExercitado) {
      naoExercitados++
      linhas.push(`– ${item.nome}${item.detalhe ? ` — ${item.detalhe}` : ''}`)
      continue
    }
    exercitados++
    if (!item.ok) falhas++
    linhas.push(`${item.ok ? '✓' : '✗'} ${item.nome}${item.detalhe ? ` — ${item.detalhe}` : ''}`)
  }
  linhas.push('')
  linhas.push(
    falhas === 0
      ? naoExercitados === 0
        ? `Todos os ${checklist.length} itens do roteiro bateram.`
        : `Todos os ${exercitados} itens exercitados do roteiro bateram (${naoExercitados} não exercitado(s) nesta rodada).`
      : `${falhas} de ${exercitados} item(ns) do roteiro NÃO bateram — achado para a próxima rodada (G.16 §4).`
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

  if (placar) {
    linhas.push('')
    linhas.push(
      placar.origemSessao
        ? `(sessao.jsonl usado no placar: ${placar.origemSessao})`
        : '(nenhum sessao.jsonl achado — backlog, atividades nem a ponte; placar sai "– sem dado")'
    )
    linhas.push(formatarPlacarG25(placar.linhas))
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

async function main() {
  const argv = process.argv.slice(2)
  const posicionais = argv.filter((a) => !a.startsWith('--'))
  const apelido = posicionais[0]
  if (!apelido) {
    console.error(
      'Uso: npm run validar:fluxo -- <apelido> [AAAA-MM-DD] [--desde HH:MM] [--slug <slug>] [--vps]'
    )
    process.exit(1)
  }
  const data = /^\d{4}-\d{2}-\d{2}$/.test(posicionais[1] ?? '') ? posicionais[1] : hojeISO()
  const idxDesde = argv.indexOf('--desde')
  const desde = idxDesde >= 0 ? argv[idxDesde + 1] : undefined
  const idxSlug = argv.indexOf('--slug')
  const slugForcado = idxSlug >= 0 ? argv[idxSlug + 1] : undefined
  const comVps = argv.includes('--vps')

  const caminho = join(homedir(), 'Mikoshi', 'logs', `${data}.jsonl`)
  const existeArquivo = existsSync(caminho)
  const eventos = lerEventos(caminho)
  // G.17 §J.2: qual atividade este relatório avalia — `--slug`, ou a mais
  // recente do log filtrado por apelido (`--desde` já aplicado aqui, item
  // 4 da compatibilidade). `filtrarLinhaDoTempo` faz a MESMA escolha por
  // baixo dos panos quando não recebe `slugAlvo` — recalcular aqui só
  // para o cabeçalho é barato (é ler um JSONL de um dia, não uma sessão).
  const slugAvaliado = slugForcado ?? slugMaisRecente(filtrarPorApelido(eventos, apelido, desde))
  const origemSlug = slugForcado ? '--slug' : 'mais recente'
  const linhaDoTempo = filtrarLinhaDoTempo(eventos, apelido, desde, slugAvaliado ?? undefined)
  const tabela = montarTabela(linhaDoTempo)
  // G.17 §H: calculado ANTES do checklist — `checarEsperar` desconta este
  // desvio do atraso da frase do gate (item 3), ver `desvioRelogioMsDoLog`.
  const desvioRelogioMs = desvioRelogioMsDoLog(linhaDoTempo)
  const checklist = checarEsperar(linhaDoTempo, desvioRelogioMs)

  let vps = null
  let placar = null
  if (comVps && tabela.length > 0) {
    vps = checarBacklogNaVps(slugAvaliado)
    // (d) placar G.25: mesma condição do --vps (item 2 do pedido) — a busca
    // é independente de checarBacklogNaVps (fontes diferentes), então uma
    // pasta de backlog incompleta não impede o placar de tentar as suas.
    //
    // G.28 E8 — tenta o ÍNDICE primeiro (rápido, um SSH só); cai para a
    // leitura de arquivos de hoje (o caminho de sempre) se o índice não
    // existir ou não tiver esta atividade ainda. Nada do caminho por
    // arquivo foi removido — é só a ORDEM de tentativa que muda.
    const linhasPeloIndice = buscarPlacarViaIndiceNaVps(slugAvaliado)
    if (linhasPeloIndice) {
      console.error('placar: pelo índice')
      placar = { origemSessao: 'índice (ssh: node indice.mjs consultar placar)', linhas: linhasPeloIndice }
    } else {
      console.error('placar: por arquivos')
      const fontesPlacar = buscarFontesDoPlacarG25NaVps(slugAvaliado, apelido)
      if (fontesPlacar) {
        placar = { origemSessao: fontesPlacar.origemSessao, linhas: montarPlacarG25(fontesPlacar) }
      }
    }
  }

  console.log(
    formatarRelatorio(
      apelido,
      tabela,
      checklist,
      { data, caminho, existeArquivo, desvioRelogioMs, slug: slugAvaliado, origemSlug },
      vps,
      placar
    )
  )

  const falhouChecklist = tabela.length > 0 && checklist.some((i) => !i.naoExercitado && !i.ok)
  const falhouVps = vps !== null && !vps.ok
  process.exit(falhouChecklist || falhouVps ? 1 : 0)
}

if (ehChamadaDireta()) void main()
