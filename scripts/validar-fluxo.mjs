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
// Relatório
// ---------------------------------------------------------------------------

function fmtDelta(s) {
  if (s === null || s === undefined) return '—'
  return `+${s.toFixed(1)}s`
}

export function formatarRelatorio(apelido, tabela, checklist, meta = {}, vps = null) {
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
  if (comVps && tabela.length > 0) {
    vps = checarBacklogNaVps(slugAvaliado)
  }

  console.log(
    formatarRelatorio(
      apelido,
      tabela,
      checklist,
      { data, caminho, existeArquivo, desvioRelogioMs, slug: slugAvaliado, origemSlug },
      vps
    )
  )

  const falhouChecklist = tabela.length > 0 && checklist.some((i) => !i.naoExercitado && !i.ok)
  const falhouVps = vps !== null && !vps.ok
  process.exit(falhouChecklist || falhouVps ? 1 : 0)
}

if (ehChamadaDireta()) void main()
