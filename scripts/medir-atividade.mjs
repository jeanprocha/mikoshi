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
 *   npm run medir -- <pasta-ou-slug> [--contra <outra pasta-ou-slug>] [--gabarito <arquivo.json>] [--juiz] [--diff-contra <pasta da outra rodada>] [--json] [--raiz <dir>] [--sessao <arquivo.jsonl>]
 *
 * `--gabarito` confere o relatório contra `docs/referencias/<ref>/gabarito.json` (ver "Gabarito" abaixo): uma linha por
 * conferência e o placar "N de M".
 *
 * Modo teste (G30, docs/G30-MODO-TESTE.md §6): `--juiz` acrescenta a seção 11 (o `juiz.json` que o juiz de trajetória grava: nota por
 * agente, itens do gabarito não cumpridos, resumo; com `--contra`, compara as notas) e `--diff-contra <pasta da outra rodada>` a seção 12
 * (os arquivos e as linhas que o código tocou, por repositório, contra os instantâneos da outra rodada). `linhaDaRegua` e
 * `cabecalhoDaRegua` montam a linha de `~/regua/<ref>/REGUA.md`, para a ponte e este script contarem a rodada do mesmo jeito.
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
/** Os momentos de condução do fluxo (papel, e papel/momento na Arquiteta), na ordem em que acontecem. */
const MOMENTOS_DO_FLUXO = ['po', 'arquiteta/plano', 'techlead', 'qa', 'arquiteta/fechamento']
/** As origens que uma fase pode ter em atividade.json (ja-existia é a marca que o marcar_fase põe por cima da de origem). */
const ORIGENS_DE_FASE = ['plano', 'qa', 'review', 'triagem', 'techlead', 'ja-existia']
/** Quem roda como processo filho: o custo deles é custo de fase, não de condução. */
const FILHOS = ['executor', 'revisor', 'observador', 'documentacao']
/** Os eventos da trilha de fundo que trazem o custo do próprio agente (historiador, juiz e documentador). */
const EVENTOS_DO_FUNDO = ['historiador-escreveu', 'juiz-avaliou', 'documentacao', 'documentador-pulou']
/** Os eventos que a ponte grava ao ABRIR uma perna, antes do `sessao` (ver `eventosDoSlug`). */
const ABERTURA_DE_PERNA = new Set(['agente', 'hooks-da-perna', 'sessao-nova'])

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
  // Rodada 1 em modo teste (28/10): a PO abre a atividade com o slug comum e `marcarTeste` o renomeia para `-teste-N` logo
  // depois — o primeiro `atividade` do jsonl vem com o slug SEM o sufixo e a perna da PO inteira (8 min, o modelo dela e a
  // sessão) ficava de fora da medição. O slug sem sufixo é a mesma atividade.
  const mesmo = (m) => m === slug || (typeof m === 'string' && slug.startsWith(m) && /^-teste-\d+$/.test(slug.slice(m.length)))
  for (let i = 0; i < eventos.length; i++) {
    const ev = eventos[i]
    if (ev.event === 'sessao') {
      // A ponte de 28/10 grava a ABERTURA da perna (`agente`, `hooks-da-perna`, `sessao-nova`) ANTES do `sessao`. Na PO que
      // abre a atividade o `agente` (motivo `inicio`) vem antes de a sessão saber o slug: sem este recuo o `pendentes = [ev]`
      // abaixo o jogava fora e a 1ª perna (15 min e o custo da PO na rodada 0) sumia da tabela de pernas.
      const abertura = []
      for (let j = i - 1; j >= 0 && ABERTURA_DE_PERNA.has(eventos[j].event); j--) {
        const dt = Math.abs((tempoDe(ev) ?? 0) - (tempoDe(eventos[j]) ?? Infinity))
        if (dt > 30_000) break
        abertura.unshift(eventos[j])
      }
      // Só recua quando a abertura ainda não tem dono: início do arquivo ou perna que COMEÇA a atividade (`inicio`). Uma
      // retomada/troca de papel já está no slug certo (`atual`) e continua lá.
      const semDono = abertura.length > 0 && (atual === null || abertura.some((x) => x.motivo === 'inicio'))
      if (semDono) {
        // Se `atual` era este slug, as linhas já foram para a saída: tira para a re-entrada abaixo não duplicar.
        if (mesmo(atual)) for (const x of abertura) {
          const k = saida.lastIndexOf(x)
          if (k >= 0) saida.splice(k, 1)
        }
      }
      atual = null
      pendentes = semDono ? [...abertura, ev] : [ev]
      continue
    }
    const marca =
      ev.event === 'atividade' && typeof ev.resumo?.slug === 'string' ? ev.resumo.slug : null
    if (marca) {
      atual = marca
      if (mesmo(marca)) saida.push(...pendentes, ev)
      pendentes = []
      continue
    }
    if (atual === null) pendentes.push(ev)
    else if (mesmo(atual)) saida.push(ev)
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

/**
 * O texto da SPEC por parte, em minúsculas e sem acento, para o gabarito conferir CONTEÚDO (02/11, testes da etapa SPEC): os
 * critérios, o dentro, o fora, as decisões e o objetivo — e `tudo`, a soma. Sem acento porque o modelo alterna "endereço"/"endereco".
 */
export function textoDaSpec(spec) {
  const limpar = (v) =>
    (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : x?.texto ?? JSON.stringify(x ?? ''))).join('\n') : String(v ?? ''))
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
  const partes = {
    objetivo: limpar(spec?.objetivo),
    criterios: limpar(spec?.criterios),
    dentro: limpar(spec?.dentro),
    fora: limpar(spec?.fora),
    decisoes: limpar(spec?.decisoes),
    experiencia: limpar(spec?.experiencia)
  }
  return { ...partes, tudo: Object.values(partes).join('\n') }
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

/**
 * Onde COMEÇA esta atividade num jsonl que atravessa atividades (o da sessão da ponte é por projeto, e o `sessao.jsonl` das
 * rodadas de teste de 15/11 veio com as rodadas anteriores dentro: 10h06m medidos em vez de 1h44m). O início é o evento
 * `agente` de motivo `inicio` mais recente até `criadaEm` + 1 min (a PO abre a perna segundos antes do iniciar_atividade), de até 30 min
 * antes e sem evento `atividade` de OUTRO slug entre ele e a criação (senão é da atividade anterior). Atividade criada pelo chat,
 * sem PO, não tem esse evento: vale `criadaEm` menos 2 min. Sem `criadaEm` legível não corta. Atividade antiga, cujo jsonl já começa depois
 * do corte, sai igual. Mesma regra de `inicioDaAtividadeNoJsonl` em ponte/ponte-arquiteta.mjs — se uma mudar, a outra muda junto.
 */
export function recorteDaAtividade(eventos, criadaEm, slug = null) {
  const criada = Date.parse(criadaEm)
  if (!Number.isFinite(criada)) return eventos
  let inicio = -1
  eventos.forEach((ev, i) => {
    const t = Date.parse(ev?.em)
    if (ev?.event !== 'agente' || ev.motivo !== 'inicio' || !Number.isFinite(t)) return
    if (t > criada + 60_000 || t < criada - 30 * 60_000) return
    inicio = i
  })
  if (inicio >= 0 && slug) {
    for (let i = inicio + 1; i < eventos.length; i++) {
      const t = Date.parse(eventos[i].em)
      if (Number.isFinite(t) && t > criada + 60_000) break
      const outro = eventos[i].event === 'atividade' ? eventos[i].resumo?.slug : null
      if (typeof outro === 'string' && outro !== slug && !slug.startsWith(outro)) {
        inicio = -1
        break
      }
    }
  }
  // A abertura da perna (`sessao`, `sessao-nova`, `hooks-da-perna`) é gravada em volta do `agente`: entra junto, até 30 s antes.
  if (inicio > 0) {
    const t0 = Date.parse(eventos[inicio].em)
    while (inicio > 0 && (ABERTURA_DE_PERNA.has(eventos[inicio - 1].event) || eventos[inicio - 1].event === 'sessao') && t0 - Date.parse(eventos[inicio - 1].em) <= 30_000) inicio--
  }
  if (inicio < 0) {
    const corte = criada - 2 * 60_000
    inicio = eventos.findIndex((ev) => {
      const t = Date.parse(ev?.em)
      return Number.isFinite(t) && t >= corte
    })
    if (inicio < 0) return []
  }
  return inicio > 0 ? eventos.slice(inicio) : eventos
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
    // 15/11: o jsonl da sessão é do projeto; fica só o que é desta atividade (as pastas já copiadas inteiras também).
    eventos = recorteDaAtividade(lerJsonl(readFileSync(c, 'utf8')), atividade.criadaEm, atividade.slug)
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
    // 02/11: a rodada que para na SPEC (`ate: spec`) fecha com o cartão aberto, sem spec.json — vale a SPEC proposta ao Jean.
    spec: lerJson(join(pasta, 'spec.json')) ?? lerJson(join(pasta, 'spec-proposta.json')),
    specProposta: !existsSync(join(pasta, 'spec.json')) && existsSync(join(pasta, 'spec-proposta.json')),
    plano: lerJson(join(pasta, 'plano.json')),
    qa: lerJson(join(pasta, 'qa.json')),
    // 15/11: as rodadas anteriores da QA ficam em qa.rodada-N.json (o qa.json só guarda a última); a foto do ambiente está em cada uma.
    qasArquivadas: listarArquivos(pasta)
      .map((x) => x.nome)
      .filter((n) => /^qa\.rodada-\d+\.json$/.test(n))
      .sort()
      .map((n) => lerJson(join(pasta, n)))
      .filter(Boolean),
    // 15/11: o registro do ambiente da atividade e o resultado do agente de documentação da base da verdade (ambos opcionais).
    ambiente: lerJson(join(pasta, 'preview-ativo.json')),
    documentacaoDaVerdade: lerJson(join(pasta, 'observacoes', 'documentacao-da-verdade.json')),
    pendencias: lerJson(join(pasta, 'pendencias.json')),
    triagem: lerJson(join(pasta, 'triagem.json')),
    prompts,
    fasesArquivos: listarArquivos(join(pasta, 'fases')).map((f) => f.nome),
    // 08/11: a prova de tela que leu a resposta da Api (passo `resposta`) grava respostas-api.json — ela também é prova de API.
    provasComApi: provasDeTelaComApi(join(pasta, 'provas')),
    chat: resumoDoChat([...(raizDaPasta ? [raizDaPasta] : []), ...raizesDeBusca(raiz, env)], atividade.slug)
  }
}

/** Os nomes das pastas de prova de tela que têm `respostas-api.json` (a prova de tela que também provou a Api). */
export function provasDeTelaComApi(dirProvas) {
  try {
    return readdirSync(dirProvas).filter((n) => existsSync(join(dirProvas, n, 'respostas-api.json')))
  } catch {
    return []
  }
}

/**
 * O chat da atividade (`cp-ca-<slug>.jsonl`): 04/11, o do Serviço custou US$ 91 e nenhum relatório dizia. `custoUsd` do `turno-fim` é acumulado por
 * processo: quando ele cai, o processo reiniciou, e soma-se o que veio antes. `null` sem chat.
 */
export function resumoDoChat(raizes, slug) {
  const caminho = raizes.map((r) => join(r, 'mikoshi-ponte', 'sessoes', `cp-ca-${slug}.jsonl`)).find((c) => existsSync(c))
  if (!caminho) return null
  const eventos = lerJsonl(readFileSync(caminho, 'utf8'))
  let custo = 0
  let ultimo = 0
  let turnos = 0
  let maiorContexto = 0
  let renovacoes = 0
  for (const e of eventos) {
    if (e.event === 'turno-fim') {
      turnos++
      const c = Number(e.custoUsd) || 0
      if (c < ultimo) custo += ultimo
      ultimo = c
    } else if (e.event === 'uso') {
      maiorContexto = Math.max(maiorContexto, (Number(e.entrada) || 0) + (Number(e.cacheEscrita) || 0) + (Number(e.cacheLeitura) || 0))
    } else if (e.event === 'sessao-renovada') renovacoes++
  }
  return { custoUsd: custo + ultimo, turnos, maiorContexto, renovacoes }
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
        sessaoDe: null,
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
        // a ponte de 28/10 grava o `sessao-nova` ANTES do `agente` da mesma perna; a anterior, depois dele
        Math.abs((tempoDe(e) ?? Infinity) - inicio) < 30_000 &&
        (e.papel ? e.papel === ev.papel : true)
    )
    return {
      n: i + 1,
      papel: ev.papel ?? ev.ator ?? 'arquiteta',
      momento: ev.momento ?? null,
      modelo: ev.modelo ?? null,
      motivo: ev.motivo ?? null,
      sessao: sessaoDaPerna(ev, perto),
      // A sessão de onde a retomada/o fork saiu (o `agente` grava `sessaoDe`): é o que a seção de tetos e sessões mostra.
      sessaoDe: typeof ev.sessaoDe === 'string' ? ev.sessaoDe : null,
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

/**
 * Cada `pergunta` com a sua `resposta` (pelo `id`). Resposta `previa` (o /exec-plan) é decisão que já veio no pedido, não espera.
 *
 * Resposta com `respondidoPor: 'duble'` (o dublê do Jean da rodada de teste, G30) não é espera pelo Jean: é o "ritmo do
 * dublê". Ela entra na lista (o cartão existiu e é contado), mas fica fora do `totalMs` e dos `intervalos` — o tempo em que a
 * ferramenta ficou parada esperando o dublê é tempo de ferramenta, e a espera pelo Jean de uma rodada de teste dá zero.
 * `papelEm(t)` (opcional) diz de quem era a perna no instante `t` quando a `pergunta` não traz `ator`.
 */
export function esperasDoJean(eventos, fimMs, papelEm = () => null) {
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
    const tipo = tipoDoCartao(ev)
    const duble = resp?.respondidoPor === 'duble'
    // 14/11 (ponto 3, mudança 1): o cartão que o chat devolveu na conferência o Jean nunca viu — é tempo do chat, não espera dele.
    const chat = resp?.respondidoPor === 'chat'
    // 14/12: o prazo venceu e a Arquiteta seguiu a recomendação (`perguntar_ao_jean`): o Jean não respondeu, então não é espera DELE. Soma à parte
    // (`prazoMs`), como o dublê: o tempo fica na ferramenta, que de fato esperou o relógio.
    const prazo = resp?.respondidoPor === 'prazo'
    const texto = String(ev.frase ?? ev.texto ?? '')
      .replace(/\s+/g, ' ')
      .trim()
    const aprovado = resp ? (resp.aprovado ?? null) : null
    lista.push({
      id: String(ev.id),
      tipo,
      papel: PAPEIS.includes(ev.ator) ? ev.ator : (papelEm(inicio) ?? null),
      inicio,
      fim: Math.max(fim, inicio),
      ms: Math.max(0, fim - inicio),
      respondida: !!resp,
      aprovado,
      // O que o cartão virou, na língua do gabarito: gate aprovado ou devolvido, pergunta respondida, ou nada ainda.
      resposta: !resp
        ? 'sem-resposta'
        : tipo.startsWith('gate-')
          ? aprovado === true
            ? 'aprovou'
            : 'devolveu'
          : 'respondeu',
      respondidoPor: duble ? 'duble' : chat ? 'chat' : prazo ? 'prazo' : 'jean',
      texto: texto.slice(0, 90)
    })
  }
  const doJean = lista.filter((e) => e.respondidoPor === 'jean')
  return {
    lista,
    totalMs: somar(doJean.map((e) => e.ms)),
    dubleMs: somar(lista.filter((e) => e.respondidoPor === 'duble').map((e) => e.ms)),
    chatMs: somar(lista.filter((e) => e.respondidoPor === 'chat').map((e) => e.ms)),
    prazoMs: somar(lista.filter((e) => e.respondidoPor === 'prazo').map((e) => e.ms)),
    previas,
    intervalos: unir(doJean.map((e) => [e.inicio, e.fim]))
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

/**
 * 15/11 (avaliação de 14/11, 6.4): as dúvidas do dev. O `fase-fim` do dev que parou perguntando leva `impasse: true` e `impasseMotivo: 'duvida'`
 * (src/main/arquiteta.ts, o relato de dúvida); só o dev conta (revisor e observador não têm fase de dev). `fases` traz cada fase uma vez.
 */
export function duvidasDoDev(fasesFim) {
  const duvidas = fasesFim.filter((e) => e.impasse === true && e.impasseMotivo === 'duvida' && e.ator !== 'revisor' && e.ator !== 'observador')
  return { total: duvidas.length, fases: [...new Set(duvidas.map((e) => e.fase).filter((f) => f !== undefined && f !== null))] }
}

/**
 * 15/11 (ambiente por atividade, ensaio, ordem review x QA, agente de documentação da verdade): os blocos novos da medição. Todos leem o
 * que existir e dão zeros/`null` quando a atividade é de antes — nunca lançam. Puras.
 */

/**
 * O ambiente da atividade (`preview-ativo.json`). `declarado`: o projeto declara `ambienteDaAtividade` no preview.json, que mora na .IA do
 * PROJETO e não na pasta da atividade; a medição só tem a pasta da atividade, então infere pelo registro: só o ambiente novo grava `foto`.
 * (Ressalva: o `subir_preview` manual também grava `foto`, então `declarado` é "o ambiente novo subiu", não prova da declaração.)
 */
export function blocoDoAmbiente(registro, eventos = []) {
  // 15/11 (Ondas 0 e 1 do plano de performance): o último evento de cada tipo vale; sem evento, `null` (atividade de antes não é "falso").
  const ultimo = (tipo) => [...eventos].reverse().find((e) => e.event === tipo) ?? null
  const preaquecido = ultimo('ambiente-preaquecido')
  const derrubado = ultimo('ambiente-derrubado')
  const r = registro && typeof registro === 'object' ? registro : null
  const nomes = (foto) => (foto && typeof foto === 'object' ? Object.keys(foto).sort() : [])
  const daEntrega = nomes(r?.entrega?.foto)
  const daFoto = nomes(r?.foto)
  return {
    declarado: daFoto.length > 0 || daEntrega.length > 0,
    registro: !!r,
    estadoFinal: typeof r?.estado === 'string' ? r.estado : null,
    entregaComFoto: daEntrega.length > 0,
    // a foto do reinício da entrega é o código final que a QA prova; sem ela, a foto de agora
    repositoriosNaFoto: daEntrega.length ? daEntrega : daFoto,
    preaquecido: preaquecido ? preaquecido.ok === true : null,
    motivoDoPreaquecimento: typeof preaquecido?.motivo === 'string' ? preaquecido.motivo : null,
    derrubadaLimpa: derrubado && typeof derrubado.limpo === 'boolean' ? derrubado.limpo : null
  }
}

/**
 * O ensaio de API depois de cada fase (evento `ensaio-da-fase` {numero, verde, rotas}). Uma fase pode ter mais de um (volta do dev):
 * vale o ÚLTIMO de cada `numero`. `verde: null` é ensaio que não concluiu: conta em `fases`, mas nem verde nem vermelho.
 */
export function blocoDoEnsaio(eventos) {
  const doEnsaio = eventos.filter((e) => e.event === 'ensaio-da-fase')
  const ultimoPorFase = new Map()
  for (const e of doEnsaio) ultimoPorFase.set(e.numero ?? `sem-numero-${ultimoPorFase.size}`, e)
  const finais = [...ultimoPorFase.values()]
  // 15/11 (Onda 1): ensaio ADIADO (`adiado: true`, `verde: null`) = o ambiente ainda montava; roda na verificação seguinte. A espera é a soma dos `ms`
  // do item "ensaio de API no ambiente da atividade" nas verificações; o adiado não tem item, então o que dá para medir é o "(N s)" que a linha do
  // evento traz (quanto o ensaio esperou o ambiente antes de desistir). `comoMediu` diz isso no JSON.
  const adiados = doEnsaio.filter((e) => e.adiado === true)
  const msDasVerificacoes = somar(
    eventos
      .filter((e) => e.event === 'verificacao-da-fase')
      .flatMap((e) => (Array.isArray(e.resultados) ? e.resultados : []))
      .filter((r) => r?.comando === 'ensaio de API no ambiente da atividade')
      .map((r) => Number(r.ms))
  )
  const msDosAdiados = somar(adiados.map((e) => {
    const m = /\((\d+) s\)/.exec(String(e.linha ?? ''))
    return m ? Number(m[1]) * 1000 : 0
  }))
  return {
    adiados: adiados.length,
    msDeEspera: msDasVerificacoes + msDosAdiados,
    msNasVerificacoes: msDasVerificacoes,
    msNosAdiados: msDosAdiados,
    comoMediu: 'msNasVerificacoes: soma do ms do item "ensaio de API no ambiente da atividade" em verificacao-da-fase; msNosAdiados: o "(N s)" da linha de cada ensaio-da-fase adiado (espera pelo ambiente antes de adiar)',
    fases: finais.length,
    verdes: finais.filter((e) => e.verde === true).length,
    vermelhos: finais.filter((e) => e.verde === false).length,
    rotas: somar(finais.map((e) => Number(e.rotas) || 0)),
    eventos: doEnsaio.length
  }
}

/**
 * 15/11 (Onda 1): as voltas na MESMA sessão do dev (não é sessão nova). `verificacaoNaMesmaSessao`: eventos `verificacao-devolvida-ao-dev` (a falha
 * nova da verificação voltou ao dev); `fasesComVoltaDaVerificacao`: fases distintas; `reprovacaoNaMesmaSessao`: eventos `reprovacao-na-mesma-sessao`.
 */
export function blocoDasVoltas(eventos) {
  const daVerificacao = eventos.filter((e) => e.event === 'verificacao-devolvida-ao-dev')
  return {
    verificacaoNaMesmaSessao: daVerificacao.length,
    fasesComVoltaDaVerificacao: new Set(daVerificacao.map((e) => e.numero).filter((n) => n !== undefined && n !== null)).size,
    reprovacaoNaMesmaSessao: eventos.filter((e) => e.event === 'reprovacao-na-mesma-sessao').length
  }
}

/**
 * O review final veio antes da QA? Compara o veredito do primeiro review final (o instante mais cedo que a medição tem; o review termina
 * antes do veredito, então "veredito antes da QA" é conservador) com o início da primeira perna da QA. `null` sem um dos dois.
 */
export function ordemDoReviewEDaQa(reviewsFinaisTodos, pernas, atividade) {
  const doEvento = reviewsFinaisTodos.map(tempoDe).filter((t) => t !== null)
  const gravado = Date.parse(atividade?.primeiroReviewFinalEm)
  const review = doEvento.length ? Math.min(...doEvento) : Number.isFinite(gravado) ? gravado : null
  const qa = pernas.filter((p) => p.papel === 'qa').map((p) => p.inicio)
  const inicioDaQa = qa.length ? Math.min(...qa) : null
  return { reviewAntesDaQa: review !== null && inicioDaQa !== null ? review < inicioDaQa : null }
}

/** Quantas rodadas da QA (o qa.json e os qa.rodada-N.json) trazem a foto do ambiente em que provaram (campo `ambiente.foto`). */
export function provasComFotoDoAmbiente(qa, arquivadas = []) {
  return [qa, ...arquivadas].filter((q) => q && typeof q === 'object' && q.ambiente && q.ambiente.foto && typeof q.ambiente.foto === 'object' && Object.keys(q.ambiente.foto).length > 0).length
}

/**
 * O agente de documentação da base da verdade. Lê o evento `documentacao-da-verdade` (que não traz `estado`: deriva por falha/escritos) e,
 * sem evento, o `observacoes/documentacao-da-verdade.json`; quando o arquivo existe, o `estado` dele (que distingue nada de escrito) vale.
 * O passo "pulado" não grava arquivo nem emite evento: some como `rodou: false`. `custoUsd` soma os eventos (o reaproveitado vem com 0).
 * O custo JÁ está no custoTotalUsd/custoFasesUsd da atividade (`somarCusto` na decisão e na escrita): não se soma a nenhum total aqui.
 */
export function blocoDaDocumentacaoDaVerdade(eventos, gravado) {
  const doEvento = eventos.filter((e) => e.event === 'documentacao-da-verdade')
  const efetivo = [...doEvento].reverse().find((e) => !e.reaproveitado) ?? doEvento[doEvento.length - 1] ?? null
  const g = gravado && typeof gravado === 'object' ? gravado : null
  const fonte = efetivo ?? g
  if (!fonte) return { rodou: false, estado: null, escritos: [], commit: null, ms: null, custoUsd: 0, falha: null, reaproveitado: false, fonte: null }
  const escritos = Array.isArray(fonte.escritos) ? fonte.escritos.map(String) : []
  const falha = typeof fonte.falha === 'string' && fonte.falha ? fonte.falha : null
  const derivado = falha ? 'falhou' : escritos.length ? 'escrito' : 'nada'
  // 20/11 (rodada 12): `concluir_atividade` pode voltar e rodar o passo de novo; a última passada conclui "nada" ("já está coberto") depois de a
  // primeira ter escrito e commitado. Qualquer evento com `escritos` e sem falha faz o estado ser "escrito", seja qual for o último.
  const escreveram = doEvento.filter((e) => Array.isArray(e.escritos) && e.escritos.length && !e.falha)
  const escritosDeTodas = [...new Set(escreveram.flatMap((e) => e.escritos.map(String)))]
  const commitDeTodas = [...escreveram].reverse().find((e) => typeof e.commit === 'string' && e.commit)?.commit ?? null
  const custo = doEvento.length ? somar(doEvento.map((e) => e.custoUsd)) : Number(g?.custoUsd) || 0
  return {
    rodou: true,
    estado: escreveram.length ? 'escrito' : ['pulado', 'nada', 'escrito', 'falhou'].includes(g?.estado) ? g.estado : derivado,
    escritos: escreveram.length ? escritosDeTodas : escritos,
    commit: escreveram.length ? commitDeTodas : typeof fonte.commit === 'string' && fonte.commit ? fonte.commit : null,
    ms: Number.isFinite(fonte.ms) ? fonte.ms : null,
    custoUsd: arredonda(custo),
    falha,
    reaproveitado: !!efetivo?.reaproveitado,
    fonte: efetivo ? 'evento' : 'arquivo'
  }
}

/**
 * 15/11 (plano de performance, 2.1): o MERGE DE ENSAIO do fim da rodada de teste (`src/main/mergeDeEnsaio.ts`). Lê os três eventos que ele emite
 * (`merge-de-ensaio`, `publicacao-de-ensaio`, `documentador-de-ensaio`); sem nenhum, `rodou: false` (atividade de verdade, rodada parada antes do
 * merge ou de antes do ensaio) — nunca chuta. `publicacao.ok` é `null` quando a ficha não tem plano (não é falha). Pura.
 */
export function blocoDoEnsaioDoMerge(eventos) {
  const doTipo = (tipo) => eventos.filter((e) => e.event === tipo)
  const merges = doTipo('merge-de-ensaio')
  const pubs = doTipo('publicacao-de-ensaio')
  const docs = doTipo('documentador-de-ensaio')
  if (!merges.length && !pubs.length && !docs.length) return { rodou: false, mergeOk: null, publicacao: null, documentador: null, ms: null }
  const merge = merges[merges.length - 1] ?? null
  const doc = docs[docs.length - 1] ?? null
  const n = (k) => somar(pubs.map((p) => p[k]))
  const comPlano = pubs.filter((p) => p.ok !== null && p.ok !== undefined)
  const estados = {}
  for (const r of Array.isArray(doc?.repositorios) ? doc.repositorios : []) estados[String(r.nome)] = String(r.estado)
  return {
    rodou: true,
    mergeOk: merge ? merge.ok === true : null,
    publicacao: pubs.length
      ? { ok: comPlano.length ? comPlano.every((p) => p.ok === true) : null, passos: n('passos'), rodaram: n('rodaram'), simulados: n('simulados'), falharam: n('falharam') }
      : null,
    documentador: doc ? { estados, tetoEstourado: doc.tetoEstourado === true } : null,
    ms: somar([merge?.ms, ...pubs.map((p) => p.ms), doc?.ms])
  }
}

/**
 * O que o cartão do gate do merge trouxe. O texto vem inteiro no evento `pergunta` (tipo gate-merge); vale o ÚLTIMO cartão (o que o Jean
 * viu por último). `null` quando não houve cartão de merge ou o evento não traz o texto — nunca chuta.
 */
export function blocoDoCartaoDoMerge(eventos) {
  const cartoes = eventos.filter((e) => e.event === 'pergunta' && e.tipo === 'gate-merge')
  const ultimo = cartoes[cartoes.length - 1]
  if (!ultimo || typeof ultimo.texto !== 'string' || !ultimo.texto) return { cartoes: cartoes.length, listaPublicacao: null, blocoDaDocumentacao: null }
  const t = ultimo.texto
  return {
    cartoes: cartoes.length,
    // blocoDoCartaoDoMergeComAPublicacao (src/main/ambienteDaAtividade.ts)
    listaPublicacao: /a plataforma publica depois do merge/.test(t),
    // blocoDaDocumentacaoNoCartao (documentar, base da verdade) ou blocoDoAvisoDaDocumentacaoDaVerdade (passo falhou)
    blocoDaDocumentacao: /Documentação escrita pel[ao] (?:arquiteta|agente de documentação)[^\n]*\n(?:[^\n]*\n)*?- [^\n]*\(base da verdade\)/.test(t) || /Documentação da base da verdade pendente/.test(t)
  }
}

export function analisar({
  chat = null,
  ambiente = null,
  documentacaoDaVerdade = null,
  qasArquivadas = [],
  atividade: a,
  eventos: todos,
  spec = null,
  specProposta = false,
  plano = null,
  qa = null,
  pendencias = null,
  triagem = null,
  prompts = [],
  fonteDoJsonl = null,
  provasComApi = []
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
  const esperas = esperasDoJean(eventos, fimMs ?? 0, (t) => pernaEm(pernas, t)?.papel ?? null)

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

  // 12/11 (análise das 7.6/7.7 da REIN): "recusas 46" misturava a ferramenta que RECUSOU (pedido fora da regra) com a prova que rodou e
  // FALHOU (tela que não mostrou o texto, publicação com passo vermelho, grep sem resultado). A prova falhada é resultado, não recusa.
  const ehProvaQueFalhou = (e) =>
    /^(testar_na_tela|ver_tela|chamar_api|publicar_no_ambiente|executar_no_ambiente|consultar_ambiente|observar_projeto)$/.test(curto(e.nome)) &&
    !/recusad|não é reconhecido|fora do (papel|envelope)|teto/i.test(String(e.resumo ?? ''))
  const resultadosFalhos = eventos.filter((e) => e.event === 'ferramenta-resultado' && e.ok === false)
  const provasQueFalharam = resultadosFalhos.filter(ehProvaQueFalhou)
  const refusasTodas = resultadosFalhos.filter((e) => !ehProvaQueFalhou(e))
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
    // O teto de observar_projeto da perna (itens A e B da rodada 0): o que a ponte registrou ao abrir a perna
    // (`hooks-da-perna`), as chamadas que passaram pelo gancho (`hook-observacao`) e as que o teto recusou.
    const hooks = doEvento.filter((e) => e.event === 'hooks-da-perna')
    const hooksDaPerna = hooks[hooks.length - 1] ?? null
    const passaramPeloGancho = doEvento.filter((e) => e.event === 'hook-observacao')
    const recusadasPeloTeto = doEvento.filter((e) => e.event === 'observacao-recusada')
    const tetoDoGancho = Number.isFinite(hooksDaPerna?.teto) ? hooksDaPerna.teto : null
    const tetoVisto = passaramPeloGancho.map((e) => e.teto).find((t) => Number.isFinite(t))
    const gancho = hooksDaPerna
      ? {
          teto: tetoDoGancho,
          observarNoGancho: (hooksDaPerna.matchers ?? []).some((m) => curto(m) === 'observar_projeto')
        }
      : null
    return {
      n: p.n,
      papel: p.papel,
      momento: p.momento,
      modelo: p.modelo,
      motivo: p.motivo,
      sessao: p.sessao,
      sessaoDe: p.sessaoDe ?? null,
      inicio: p.inicio,
      fim: p.fim,
      duracaoMs: dura,
      teto: {
        // `valor`: o teto que a perna levou (do gancho; o do `hook-observacao` quando só ele existe); null = sem teto / n/d
        valor: tetoDoGancho ?? tetoVisto ?? null,
        gancho,
        hookObservacao: passaramPeloGancho.length,
        maiorN: passaramPeloGancho.length
          ? Math.max(...passaramPeloGancho.map((e) => (Number.isFinite(e.n) ? e.n : 0)))
          : null,
        recusadasPeloTeto: recusadasPeloTeto.length
      },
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
  // Os cinco momentos do fluxo entram sempre, com 0 quando a perna não existiu ou não observou: o gabarito lê
  // "porMomento.techlead" e um caminho ausente seria "campo ausente", não "zero observações". No fluxo antigo (uma perna
  // legada) não há momento nenhum, e zero inventado seria mentira: fica só o que o log tem.
  const observacoesPorMomento = Object.fromEntries(
    pernas.some((p) => p.legado) ? [] : MOMENTOS_DO_FLUXO.map((k) => [k, 0])
  )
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
      // 16/11 (rodada 8, item C): fase dispensada pela triagem fica `ok` sem ter rodado; sem esta marca, "fases ok" a contava como entregue.
      dispensada: !!f.dispensada,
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
  // Todas as recusas, com o começo inteiro do motivo: o gabarito filtra por trecho do motivo ("fora do papel").
  const listaDeRecusas = []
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
    listaDeRecusas.push({
      papel,
      ferramenta: ferr,
      motivo: String(ev.resumo ?? '')
        .replace(/\s+/g, ' ')
        .slice(0, 300)
    })
  }
  const recusas = {
    total: refusasTodas.length,
    provasQueFalharam: provasQueFalharam.length,
    porPapel: contar(exemplos.map((e) => e.papel)),
    porFerramenta: contar(exemplos.map((e) => e.ferramenta)),
    porPapelEFerramenta: [...porPapelEFerr.entries()]
      .map(([k, n]) => ({ papel: k.split('\u0000')[0], ferramenta: k.split('\u0000')[1], n }))
      .sort((x, y) => y.n - x.n),
    tetosDeObservacao: eventos.filter((e) => e.event === 'observacao-recusada').length,
    exemplos: exemplos.slice(0, 12),
    lista: listaDeRecusas
  }

  // ----- chamadas de ferramenta por papel (o `evento` do gabarito: "o techlead usou executar_fases?") -----
  // Só as MCP da própria perna (ehChamadaDePerna): a cópia "detalhe" do observar_projeto e as do dev não entram.
  const chamadasPorPapel = {}
  for (const ev of eventos) {
    if (!ehChamadaDePerna(ev)) continue
    const papel = ev.ator ?? pernaEm(pernas, tempoDe(ev))?.papel
    if (!papel) continue
    const nome = curto(ev.nome)
    chamadasPorPapel[papel] ??= {}
    chamadasPorPapel[papel][nome] = (chamadasPorPapel[papel][nome] ?? 0) + 1
  }

  // ----- tetos e sessões (itens A e B da rodada 0) -----
  const sessoesNovas = eventos
    .filter((e) => e.event === 'sessao-nova')
    .map((e) => {
      const t = tempoDe(e)
      // a perna que ESTA sessão abriu: a primeira do mesmo papel que começa logo depois (a ponte grava o sessao-nova antes do agente)
      const daPerna =
        pernasMedidas.find(
          (p) => t !== null && p.inicio >= t - 1000 && p.inicio - t < 30_000 && (!e.papel || p.papel === e.papel)
        ) ?? pernaEm(pernasMedidas, t)
      return {
        em: t,
        perna: daPerna?.n ?? null,
        papel: e.papel ?? daPerna?.papel ?? null,
        momento: e.momento ?? daPerna?.momento ?? null,
        motivo: e.motivo ?? null,
        razao: e.razao ?? null,
        tokens: Number.isFinite(e.tokens) ? e.tokens : null,
        teto: Number.isFinite(e.teto) ? e.teto : null,
        descartada: e.retomadaDescartada ?? null
      }
    })
  const retomadasEForks = pernasMedidas
    .filter((p) => p.sessao === 'retomada' || p.sessao === 'fork')
    .map((p) => ({
      perna: p.n,
      papel: p.papel,
      momento: p.momento,
      tipo: p.sessao,
      de: p.sessaoDe
    }))
  const tetos = {
    porPerna: pernasMedidas.map((p) => ({
      perna: p.n,
      papel: p.papel,
      momento: p.momento,
      ...p.teto
    })),
    recusadasPeloTeto: somar(pernasMedidas.map((p) => p.teto.recusadasPeloTeto)),
    sessoesNovas,
    sessoesNovasPorContexto: sessoesNovas.filter((s) => s.motivo === 'contexto-grande').length,
    retomadasEForks,
    retomadas: retomadasEForks.filter((x) => x.tipo === 'retomada').length,
    forks: retomadasEForks.filter((x) => x.tipo === 'fork').length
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
    // 15/11: rodadas cujo veredito ficou amarrado à foto do ambiente da atividade (qa.json + qa.rodada-N.json)
    provasComFotoDoAmbiente: provasComFotoDoAmbiente(qa, qasArquivadas),
    total: criteriosDaQa.length || criteriosDaSpec.size || (a.criterios ?? []).length,
    notas: Array.isArray(qa?.notas) ? qa.notas.length : 0,
    provasDeTela: eventosDeTela.filter(doAtorQa).length,
    provasDeTelaOk: eventosDeTela.filter(doAtorQa).filter((e) => e.ok === true).length,
    provasDeApi:
      eventosDeApi.filter(doAtorQa).length +
      eventosDeTela.filter(doAtorQa).filter((e) => typeof e.pasta === 'string' && provasComApi.includes(basename(e.pasta))).length,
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
  // 15/11: a mesma regra da plataforma (`conducaoDaAtividade`): o maior entre a soma por papel e o `custoConducaoUsd` gravado.
  const conducao = somaDaConducao !== null || Number.isFinite(a.custoConducaoUsd) ? Math.max(somaDaConducao ?? 0, a.custoConducaoUsd ?? 0) : null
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
  // 15/11 (avaliação de 14/11, item A4): o review final SEM veredito (`semVeredito: true`) não é review: conta à parte, fora dos achados.
  const reviewsFinaisTodos = eventos.filter((e) => e.event === 'review-veredito' && e.tipo === 'final')
  const reviewsFinais = reviewsFinaisTodos.filter((e) => !e.semVeredito)
  const duracao = inicioMs !== null && fimMs !== null ? Math.max(0, fimMs - inicioMs) : null
  // 21/11: o cartão que a conferência do chat devolveu o dono nunca viu — saiu como "cartões ao Jean 3" quando ele viu 2 (o total da espera já
  // o excluía, o cabeçalho e a tabela não). O do dublê segue contado (a rodada de teste mede o cartão que ele respondeu).
  const idsDoChat = new Set(esperas.lista.filter((x) => x.respondidoPor === 'chat').map((x) => x.id))
  const cartoes = contar(
    eventos.filter((e) => e.event === 'pergunta' && !idsDoChat.has(String(e.id))).map(tipoDoCartao)
  )
  const permissoesPedidas = eventos.filter((e) => e.event === 'permissao-pedido').length
  const listaDePendencias = Array.isArray(pendencias?.pendencias)
    ? pendencias.pendencias
    : Array.isArray(a.pendencias)
      ? a.pendencias
      : []
  const eventoDePendencias = eventos.filter((e) => e.event === 'pendencias-registradas')
  const custoDosFilhos = somar(fasesFim.map((e) => e.custoUsd))
  // A trilha de fundo (docs/AVALIACAO-AGENTES.md, "O fundo é invisível"): historiador, juiz e documentador rodam fora das
  // fases e fora da condução, então o custo deles não entra em `custoFasesUsd` nem em `custoPorPapelUsd` — só existe nos
  // próprios eventos. Sem esta soma, o medir não sabia quanto custa o fundo. `documentador-pulou` às vezes vem sem custo
  // (pulou antes de chamar a sessão): entra só quando traz o número.
  // 20/11: a ponte passou a SOMAR o custo do documentador ao `atividade.json` (papel `documentador` em `custoPorPapelUsd`, que entra na condução e no
  // total). Quando esse papel está lá, os eventos do documentador NÃO entram de novo no fundo (seria o terceiro custo em dobro do projeto);
  // atividade antiga, sem o papel, segue como era: o documentador é custo a mais, somado dos eventos.
  const documentadorNoTotalUsd = Number(conducaoPorPapel?.documentador) > 0 ? arredonda(Number(conducaoPorPapel.documentador)) : null
  const EVENTOS_DO_DOCUMENTADOR = ['documentacao', 'documentador-pulou']
  const doFundo = eventos.filter(
    (e) => EVENTOS_DO_FUNDO.includes(e.event) && Number.isFinite(e.custoUsd) && !(documentadorNoTotalUsd !== null && EVENTOS_DO_DOCUMENTADOR.includes(e.event))
  )
  const fundoUsd = doFundo.length ? arredonda(somar(doFundo.map((e) => e.custoUsd))) : null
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
    // o tempo em que a ferramenta esperou o dublê do Jean (rodada de teste): não é espera pelo Jean, é o ritmo do dublê
    ritmoDoDubleMs: esperas.dubleMs,
    // 14/12: o tempo dos cartões que o prazo fechou (a recomendação foi seguida sem o Jean): NÃO entra em `esperaDoJeanMs`
    esperaPorPrazoMs: esperas.prazoMs,
    duracaoSemEsperaMs: duracao !== null ? Math.max(0, duracao - esperas.totalMs) : null,
    paradaMs: comprimento(intervalosDeParada),
    custo: {
      totalUsd: total,
      fasesUsd,
      conducaoUsd: conducao,
      // Em PERCENTUAL (0 a 100), que é como o gabarito e a régua falam ("condução até 25%"); a fração para o texto fica à parte.
      conducaoPct: total ? arredonda(((conducao ?? 0) / total) * 100, 2) : null,
      conducaoFracao: total ? arredonda((conducao ?? 0) / total, 4) : null,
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
      dosFilhosNosEventosUsd: fasesFim.length ? arredonda(custoDosFilhos) : null,
      // O fundo (historiador, juiz, documentador): fora do total, das fases e da condução — é custo a mais, não parcela.
      fundoUsd,
      // O documentador já está no total (papel `documentador`): `null` na atividade antiga, onde ele ainda é custo a mais dentro do `fundoUsd`.
      documentadorNoTotalUsd,
      chat
    },
    fases: {
      total: fases.length,
      dispensadas: fases.filter((f) => f.dispensada).length,
      entregues: fases.filter((f) => !f.dispensada).length,
      noPlano: dosPlano.length,
      noPlanoAprovado: Array.isArray(plano?.fases) ? plano.fases.length : null,
      acrescentadas: acrescentadas.length,
      acrescentadasPorOrigem: porOrigem,
      // Todas as fases por origem (as do plano também), com 0 nas origens que não houve: "porOrigem.review" é um número.
      porOrigem: {
        ...Object.fromEntries(ORIGENS_DE_FASE.map((o) => [o, 0])),
        ...contar(fases.map((f) => f.origem))
      },
      documentacao: fases.filter((f) => f.kind === 'documentacao').length,
      documentacaoOuComentario: fases.filter(
        (f) => f.kind === 'documentacao' || f.kind === 'so_comentario'
      ).length,
      emParalelo: fases.filter((f) => f.emParalelo).length,
      gruposParalelos: a.paralelizavel ?? plano?.paralelizavel ?? null
    },
    // Fases cuja verificação do projeto (lint, tipos…) quebrou por culpa da fase: em qualquer tentativa, e só na última.
    verificacao: {
      fasesComFalhaNova: fases.filter(
        (f) => f.verificacao && (f.verificacao.novaFalha || f.verificacao.novaFalhaEmTentativaAnterior)
      ).length,
      fasesComFalhaNovaNaUltima: fases.filter((f) => f.verificacao?.novaFalha).length
    },
    tentativas: {
      total: somar(fases.map((f) => f.tentativas)),
      repetidas: somar(fases.map((f) => (f.tentativas ?? 1) - 1)),
      fasesRepetidas: fases.filter((f) => (f.tentativas ?? 1) > 1).map((f) => f.numero)
    },
    triagens: a.triagens ?? eventos.filter((e) => e.event === 'triagem-pedida').length,
    correcoesDoTechlead:
      a.correcoesDoTechlead ?? eventos.filter((e) => e.event === 'correcao-do-techlead').length,
    // 15/11 (avaliação de 14/11, 6.4): as dúvidas do dev (fase-fim com impasse de motivo 'duvida') eram invisíveis: 4 na atividade 2.
    duvidasDoDev: duvidasDoDev(fasesFim),
    reviews: {
      finais: a.totalReviewsFinais ?? reviewsFinais.length,
      sinteses: reviewsFinais.filter((e) => e.sintese).length,
      parciais: eventos.filter((e) => e.event === 'review-veredito' && e.tipo !== 'final').length,
      achados: reviewsFinais.map((e) => e.achados ?? null),
      semVeredito: reviewsFinaisTodos.length - reviewsFinais.length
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
      // o mesmo número com o nome que o gabarito lê, e o total SEM os de comando (a régua do doc: "sem os de comando")
      comando: cartoes['comando-no-ambiente'] ?? 0,
      semComando:
        Object.values(cartoes).reduce((s, n) => s + n, 0) +
        permissoesPedidas -
        (cartoes['comando-no-ambiente'] ?? 0),
      respondidosPeloDuble: esperas.lista.filter((x) => x.respondidoPor === 'duble').length,
      respondidosPeloChat: idsDoChat.size,
      respondidosPorPrazo: esperas.lista.filter((x) => x.respondidoPor === 'prazo').length,
      respostasPrevias: esperas.previas
    },
    observacoes: {
      total: somar(Object.values(observacoesPorMomento)),
      porMomento: observacoesPorMomento
    },
    recusas: recusas.total,
    provasQueFalharam: recusas.provasQueFalharam,
    tetos: {
      recusasDoTeto: tetos.recusadasPeloTeto,
      sessoesNovasPorContexto: tetos.sessoesNovasPorContexto,
      retomadas: tetos.retomadas,
      forks: tetos.forks
    },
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
    // O custoFasesUsd da atividade soma TODA sessão-filha (atividades.somarCusto): os devs (fase-fim), os revisores (fase-fim),
    // a documentação (documentacao-feita.custoUsd — não emite fase-fim) e os observadores do observar_projeto. A conferência
    // mostra a composição em vez de comparar só os fase-fim.
    const dosDevs = fasesFim.filter((e) => e.ator !== 'revisor' && e.ator !== 'observador')
    const dosRevisores = fasesFim.filter((e) => e.ator === 'revisor')
    const dosObservadores = fasesFim.filter((e) => e.ator === 'observador')
    const docs = eventos.filter((e) => e.event === 'documentacao-feita')
    const usoDe = (ator) => somar(usos.filter((u) => u.ev.ator === ator).map((u) => u.custo))
    const docsUsd = somar(docs.map((e) => e.custoUsd)) || usoDe('documentacao')
    // Sem fase-fim do revisor/observador no log, a única pista é a estimativa dos eventos uso.
    const revisoresUsd = dosRevisores.length ? somar(dosRevisores.map((e) => e.custoUsd)) : usoDe('revisor')
    const observadoresEstimados = !dosObservadores.length && usoDe('observador') > 0
    const observadoresUsd = dosObservadores.length ? somar(dosObservadores.map((e) => e.custoUsd)) : usoDe('observador')
    const partes = [
      { rotulo: 'devs', usd: somar(dosDevs.map((e) => e.custoUsd)), n: dosDevs.length, fonte: 'fase-fim' },
      { rotulo: 'revisores', usd: revisoresUsd, n: dosRevisores.length, fonte: dosRevisores.length ? 'fase-fim' : 'uso' },
      {
        rotulo: 'documentações',
        usd: docsUsd,
        n: docs.length,
        fonte: docs.some((e) => Number.isFinite(e.custoUsd)) ? 'documentacao-feita' : 'uso'
      },
      {
        rotulo: 'observações',
        usd: observadoresUsd,
        n: dosObservadores.length || usos.filter((u) => u.ev.ator === 'observador').length,
        fonte: observadoresEstimados ? 'estimativa dos uso' : 'fase-fim'
      }
    ].filter((p) => p.usd > 0 || p.n > 0)
    const somaDasPartes = somar(partes.map((p) => p.usd))
    const residuo = fasesUsd - somaDasPartes
    // Resíduo positivo com observações estimadas: o custo real do SDK é maior que a estimativa dos uso (nos devs 26% e no
    // revisor 35% acima, na rodada 0), e o observar_projeto não emite fase-fim. Explicado, mas só enquanto não passar do
    // tamanho das próprias observações; acima disso, ou negativo, é divergência de verdade.
    const explicado = residuo >= 0.05 && observadoresEstimados && residuo <= observadoresUsd
    const bate = Math.abs(residuo) < 0.05
    conferencia.push({
      item: 'custoFasesUsd: devs + revisores + documentações + observações',
      eventos: arredonda(somaDasPartes),
      atividade: arredonda(fasesUsd),
      diferenca: arredonda(somaDasPartes - fasesUsd),
      ok: bate || explicado,
      estado: bate ? 'ok' : explicado ? 'explicado' : 'diverge',
      composicao: partes.map((p) => ({ ...p, usd: arredonda(p.usd) })),
      residuo: arredonda(residuo),
      nota: bate
        ? null
        : explicado
          ? 'resíduo = diferença entre a estimativa dos eventos uso das observações e o custo que o SDK cobrou (o observar_projeto não emite fase-fim)'
          : 'resíduo que a composição não explica'
    })
    // 16/11 (rodada 9, item 9): o `total_cost_usd` de sessão RETOMADA é acumulado (SDK >= 0.3.277); a ponte antiga somava e o dev que voltava na mesma sessão
    // entrava duas vezes. Nos `fase-fim` ANTIGOS (sem `custoAcumuladoDaSessao`) o custo real de uma sessão é o MAIOR `custoUsd` dela; a diferença é o excesso.
    // Evento novo (a ponte já guarda custo por chamada) não entra: o maior valor dele não é o total da sessão.
    const antigosDosDevs = dosDevs.filter((e) => e.sessionId && Number.isFinite(e.custoUsd) && e.custoAcumuladoDaSessao === undefined)
    const maiorPorSessao = new Map()
    for (const e of antigosDosDevs) maiorPorSessao.set(e.sessionId, Math.max(maiorPorSessao.get(e.sessionId) ?? 0, e.custoUsd))
    const comRepeticao = antigosDosDevs.filter((e) => antigosDosDevs.filter((x) => x.sessionId === e.sessionId).length > 1)
    if (comRepeticao.length) {
      const somaAntiga = somar(antigosDosDevs.map((e) => e.custoUsd))
      const certa = [...maiorPorSessao.values()].reduce((s, n) => s + n, 0)
      const excesso = somaAntiga - certa
      if (excesso > 0.005)
        conferencia.push({
          item: 'custo dos devs: soma dos fase-fim × maior custo de cada sessão',
          eventos: arredonda(somaAntiga),
          atividade: arredonda(certa),
          diferenca: arredonda(excesso),
          ok: false,
          estado: 'diverge',
          composicao: [{ rotulo: 'devs pelo maior de cada sessão', usd: arredonda(certa), n: maiorPorSessao.size, fonte: 'fase-fim' }],
          residuo: arredonda(excesso),
          nota: `custo de sessão retomada contado em dobro: US$ ${arredonda(excesso).toFixed(2)} a mais (o total do SDK de uma sessão retomada já traz o gasto de antes; a soma deveria ser US$ ${arredonda(certa).toFixed(2)})`
        })
    }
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
  if (Array.isArray(plano?.fases)) {
    // O plano.json recebe a fase do review (acrescentar_fase) mas NÃO as da devolução da QA (origem qa; depois do marcar_fase
    // a origem vira ja-existia): limitação conhecida da plataforma. Só vira DIVERGE a diferença que não for essa.
    const doPlanoJson = new Set(plano.fases.map((f) => f.numero))
    const daAtividade = new Set((a.fases ?? []).map((f) => f.numero))
    const foraDoPlanoJson = (a.fases ?? []).filter((f) => !doPlanoJson.has(f.numero))
    const daQa = foraDoPlanoJson.filter(
      (f) => !!f.acrescentadaEm && (f.origem === 'qa' || f.origem === 'ja-existia')
    )
    const outras = foraDoPlanoJson.filter((f) => !daQa.includes(f))
    const soNoPlanoJson = plano.fases.filter((f) => !daAtividade.has(f.numero))
    const nums = (xs) => xs.map((f) => f.numero).join(', ')
    const notas = []
    if (daQa.length)
      notas.push(
        'fase(s) ' + nums(daQa) + ' (devolução da QA) não entram no plano.json — limitação conhecida da plataforma'
      )
    if (outras.length) notas.push('fase(s) ' + nums(outras) + ' só no atividade.json')
    if (soNoPlanoJson.length) notas.push('fase(s) ' + nums(soNoPlanoJson) + ' só no plano.json')
    conferencia.push({
      item: 'fases do plano.json × fases do atividade.json',
      eventos: plano.fases.length,
      atividade: (a.fases ?? []).length,
      diferenca: (a.fases ?? []).length - plano.fases.length,
      ok: !outras.length && !soNoPlanoJson.length,
      estado: outras.length || soNoPlanoJson.length ? 'diverge' : daQa.length ? 'explicado' : 'ok',
      nota: notas.length ? notas.join('; ') : null
    })
  }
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

  // O que a SPEC e o plano prometeram, em forma de número: é o que o gabarito confere ("5 ou mais critérios", "3 repositórios").
  const specResumo = spec
    ? {
        criterios: (spec.criterios ?? []).map((c) => ({ id: c.id, provaPor: c.provaPor ?? null })),
        provaPor: {
          tela: 0,
          api: 0,
          codigo: 0,
          ...contar((spec.criterios ?? []).map((c) => c.provaPor).filter(Boolean))
        },
        contrato: { muda: typeof spec.contrato?.muda === 'boolean' ? spec.contrato.muda : null },
        perguntasParaArquiteta: (spec.perguntasParaArquiteta ?? []).map((x) =>
          String(x).replace(/\s+/g, ' ').slice(0, 140)
        ),
        aprovadaEm: spec.aprovadaEm ?? null,
        // 02/11 (testes da etapa SPEC): o TEXTO, para o gabarito conferir conteúdo ("contem"/"dentre"), não só contagens.
        texto: textoDaSpec(spec),
        // a SPEC veio da proposta (o cartão ficou aberto: rodada que parou na SPEC), não do spec.json aprovado
        proposta: specProposta === true
      }
    : null
  // Grupos que rodaram juntos: o declarado no plano; sem ele (o plano.json perde o campo depois da execução), os do log.
  const gruposDoLog = eventos
    .filter((e) => e.event === 'paralelo-inicio' && Array.isArray(e.fases))
    .map((e) => e.fases)
  const fasesDoPlanoJson = Array.isArray(plano?.fases)
    ? plano.fases.filter((f) => (f.origem ?? 'plano') === 'plano')
    : null
  const planoResumo =
    plano || a.fases?.length
      ? {
          // as fases do plano que o Jean aprovou (origem plano); as acrescentadas depois ficam de fora
          fases: fasesDoPlanoJson ? fasesDoPlanoJson.length : dosPlano.length,
          repositorios: [...new Set(dosPlano.map((f) => f.repositorio).filter(Boolean))],
          paralelizavel: a.paralelizavel ?? plano?.paralelizavel ?? gruposDoLog,
          aprovadoEm: plano?.aprovadoEm ?? null
        }
      : null

  return {
    fonteDoJsonl,
    eventos: eventos.length,
    avisos,
    cabecalho,
    spec: specResumo,
    plano: planoResumo,
    pernas: pernasMedidas,
    tetos,
    chamadasPorPapel,
    esperas: {
      lista: esperas.lista.map(
        ({ id, tipo, papel, inicio, ms, respondida, aprovado, resposta, respondidoPor, texto }) => ({
          id,
          tipo,
          papel,
          inicio,
          ms,
          respondida,
          aprovado,
          resposta,
          respondidoPor,
          texto
        })
      ),
      totalMs: esperas.totalMs,
      dubleMs: esperas.dubleMs,
      prazoMs: esperas.prazoMs,
      previas: esperas.previas
    },
    paradas: paradas.map(([x, y]) => ({ inicio: x, fim: y, ms: y - x })),
    fases,
    contexto,
    recusas,
    qa: qaRelatorio,
    ambiente: blocoDoAmbiente(ambiente, eventos),
    ensaio: blocoDoEnsaio(eventos),
    ensaioDoMerge: blocoDoEnsaioDoMerge(eventos),
    voltas: blocoDasVoltas(eventos),
    ordem: ordemDoReviewEDaQa(reviewsFinaisTodos, pernas, a),
    documentacaoDaVerdade: blocoDaDocumentacaoDaVerdade(eventos, documentacaoDaVerdade),
    cartaoDoMerge: blocoDoCartaoDoMerge(eventos),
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

export function formatarTexto(r, gabarito = null) {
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
    // A 1ª perna (a PO que recebeu o pedido) começa no mesmo minuto da criação: o segundo mostra que nenhuma ficou de fora.
    `${dataHora(c.criadaEm)}${r.pernas.length && !r.pernas[0].legado ? ` (1ª perna: ${r.pernas[0].papel} às ${hora(r.pernas[0].inicio)})` : ''}  →  concluída ${c.concluidaEm ? dataHora(c.concluidaEm) : '(em curso)'}`
  )
  kv(
    'duração',
    `${fmtDur(c.duracaoMs)} no total · ${fmtMin(c.esperaDoJeanMs)} esperando o Jean${c.ritmoDoDubleMs ? ` (e ${fmtMin(c.ritmoDoDubleMs)} de ritmo do dublê, que não conta como espera)` : ''}${c.esperaPorPrazoMs ? ` (e ${fmtMin(c.esperaPorPrazoMs)} em cartões que o prazo fechou, sem o Jean)` : ''} · ${fmtDur(c.duracaoSemEsperaMs)} sem as esperas${c.paradaMs ? ` · ${fmtMin(c.paradaMs)} parada sem evento (queda/reinício?)` : ''}`
  )
  kv(
    'custo',
    `${fmtUsd(c.custo.totalUsd)} = fases e reviews ${fmtUsd(c.custo.fasesUsd)} + condução ${fmtUsd(c.custo.conducaoUsd)} (${fmtPct(c.custo.conducaoFracao)})`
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
  kv(
    'fundo',
    c.custo.documentadorNoTotalUsd !== null
      ? `${fmtUsd(c.custo.fundoUsd)} (historiador e juiz, somados dos eventos deles: custo A MAIS, fora do total acima) · documentador ${fmtUsd(c.custo.documentadorNoTotalUsd)}: já incluído no total`
      : `${fmtUsd(c.custo.fundoUsd)} (historiador, juiz e documentador de fundo, somados dos eventos deles: custo A MAIS, fora do total acima)`
  )
  if (c.custo.chat) {
    kv('chat', `${fmtUsd(c.custo.chat.custoUsd)} em ${c.custo.chat.turnos} turnos · maior contexto ${fmtTokens(c.custo.chat.maiorContexto)} · ${c.custo.chat.renovacoes} renovação(ões) (custo A MAIS, fora do total acima)`)
  }
  const f = c.fases
  kv(
    'fases',
    `${f.total}${f.dispensadas ? ` (${f.dispensadas} dispensada(s) pela triagem, ${f.entregues} entregue(s))` : ''} (plano ${f.noPlano}${f.noPlanoAprovado !== null ? `, aprovado com ${f.noPlanoAprovado}` : ''}; acrescentadas ${f.acrescentadas}${f.acrescentadas ? ` [${pares(f.acrescentadasPorOrigem)}]` : ''}; doc/comentário ${f.documentacaoOuComentario}; em paralelo ${f.emParalelo})${f.gruposParalelos?.length ? ` grupos ${JSON.stringify(f.gruposParalelos)}` : ''}`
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
            .map((x) => `b${x.bloqueia ?? 0}/c${x.corrige ?? 0}/e${x.endurece ?? 0}/n${x.nit ?? 0}`)
            .join(' → ')
        : ''
    }${c.reviews.semVeredito ? ` · sem veredito: ${c.reviews.semVeredito}` : ''}`
  )
  kv('dúvidas do dev', c.duvidasDoDev.total ? `${c.duvidasDoDev.total} (fases ${c.duvidasDoDev.fases.length ? c.duvidasDoDev.fases.join(', ') : ND})` : '0')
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
  if (r.ambiente.registro || r.ambiente.preaquecido !== null || r.ensaio.fases || r.ensaio.adiados || r.voltas?.verificacaoNaMesmaSessao || r.voltas?.reprovacaoNaMesmaSessao || r.documentacaoDaVerdade.rodou || r.ordem.reviewAntesDaQa !== null || r.qa.provasComFotoDoAmbiente)
    kv(
      'ambiente e docs',
      `ambiente ${r.ambiente.registro ? `${ou(r.ambiente.estadoFinal)}${r.ambiente.entregaComFoto ? ' com foto da entrega' : ''} (${r.ambiente.repositoriosNaFoto.join(', ') || 'sem foto'})` : 'sem registro'} · pré-aquecido ${r.ambiente.preaquecido === null ? ND : r.ambiente.preaquecido ? 'sim' : `não (${r.ambiente.motivoDoPreaquecimento ?? ND})`} · derrubada ${r.ambiente.derrubadaLimpa === null ? ND : r.ambiente.derrubadaLimpa ? 'limpa' : 'suja'} · ensaio ${r.ensaio.fases} fase(s) (${r.ensaio.verdes} verde, ${r.ensaio.vermelhos} vermelho, ${r.ensaio.rotas} rota(s); ${r.ensaio.adiados} adiado(s); espera ${Math.round(r.ensaio.msDeEspera / 1000)} s) · voltas na mesma sessão: verificação ${r.voltas.verificacaoNaMesmaSessao} (${r.voltas.fasesComVoltaDaVerificacao} fase(s)), reprovação ${r.voltas.reprovacaoNaMesmaSessao} · review antes da QA ${r.ordem.reviewAntesDaQa === null ? ND : r.ordem.reviewAntesDaQa ? 'sim' : 'não'} · QA com foto ${r.qa.provasComFotoDoAmbiente} rodada(s) · doc. da verdade ${r.documentacaoDaVerdade.rodou ? `${r.documentacaoDaVerdade.estado} (${r.documentacaoDaVerdade.escritos.length} arquivo(s), US$ ${r.documentacaoDaVerdade.custoUsd})` : 'não rodou'}${r.cartaoDoMerge.listaPublicacao === null ? '' : ` · cartão do merge: publicação ${r.cartaoDoMerge.listaPublicacao ? 'sim' : 'não'}, documentação ${r.cartaoDoMerge.blocoDaDocumentacao ? 'sim' : 'não'}`}`
    )
  if (r.ensaioDoMerge?.rodou) {
    const e = r.ensaioDoMerge
    const pub = e.publicacao ? `publicação de ensaio ${e.publicacao.ok === null ? 'sem plano' : e.publicacao.ok ? 'ok' : 'FALHOU'} (${e.publicacao.rodaram} rodou, ${e.publicacao.simulados} simulado, ${e.publicacao.falharam} falhou)` : 'sem publicação de ensaio'
    const docu = e.documentador ? `documentador ${Object.entries(e.documentador.estados).map(([k, v]) => `${k}: ${v}`).join(', ') || 'sem repositório'}${e.documentador.tetoEstourado ? ' (teto estourado)' : ''}` : 'documentador não rodou'
    kv('merge de ensaio', `merge ${e.mergeOk === null ? ND : e.mergeOk ? 'ok' : 'FALHOU'} · ${pub} · ${docu} · ${Math.round((e.ms ?? 0) / 1000)} s`)
  }
  kv(
    'cartões ao Jean',
    `${c.cartoesAoJean.total}${Object.keys(c.cartoesAoJean.porTipo).length ? ` (${pares(c.cartoesAoJean.porTipo)})` : ''}${c.cartoesAoJean.respostasPrevias ? ` · ${c.cartoesAoJean.respostasPrevias} gate(s) já respondido(s) no pedido` : ''}`
  )
  kv(
    'observar_projeto',
    `${c.observacoes.total}${Object.keys(c.observacoes.porMomento).length ? ` (${pares(c.observacoes.porMomento)})` : ''} · recusas ${c.recusas}${c.provasQueFalharam ? ` (+ ${c.provasQueFalharam} provas que rodaram e falharam)` : ''} · maior cacheLeitura ${fmtTokens(c.maiorCacheLeitura)}`
  )
  kv(
    'tetos e sessões',
    `${c.tetos.recusasDoTeto} recusa(s) do teto de observações · ${c.tetos.sessoesNovasPorContexto} sessão(ões) nova(s) por contexto grande · retomadas ${c.tetos.retomadas} · forks ${c.tetos.forks}`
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
          { t: 'papel' },
          { t: 'a partir de' },
          { t: 'minutos', d: true },
          { t: 'quem respondeu' },
          { t: 'resposta' },
          { t: 'sobre' }
        ],
        r.esperas.lista.map((e) => [
          e.tipo,
          ou(e.papel),
          hora(e.inicio),
          fmtMin(e.ms).replace(' min', ''),
          // a resposta do dublê (rodada de teste) é o ritmo dele, não espera pelo Jean: a coluna separa as duas
          // 21/11: a devolução da conferência do chat também não é do dono (a coluna dizia "Jean" para ela)
          e.respondida ? (e.respondidoPor === 'duble' ? 'dublê' : e.respondidoPor === 'chat' ? 'chat (conferência)' : e.respondidoPor === 'prazo' ? 'prazo (sem o Jean)' : 'Jean') : '-',
          e.respondida
            ? e.tipo.startsWith('gate-')
              ? e.aprovado === true
                ? 'aprovou'
                : 'não aprovou'
              : e.respondidoPor === 'prazo'
                ? 'seguiu a recomendação'
                : 'respondeu'
            : 'SEM RESPOSTA',
          e.texto
        ])
      )
    )
    const doDuble = r.esperas.lista.filter((e) => e.respondidoPor === 'duble')
    const doChat = r.esperas.lista.filter((e) => e.respondidoPor === 'chat')
    L.push(
      `  total: ${fmtMin(r.esperas.totalMs)} esperando o Jean em ${r.esperas.lista.length - doDuble.length - doChat.length} cartão(ões)` +
        (doDuble.length
          ? ` · ritmo do dublê: ${fmtMin(r.esperas.dubleMs)} em ${doDuble.length} cartão(ões) (fora da espera pelo Jean)`
          : '')
    )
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
    for (const x of r.conferencia) {
      // "explicado" = a diferença existe mas tem causa conhecida (a nota diz qual): não é DIVERGE.
      const rotulo = x.estado === 'explicado' ? 'explicado' : x.ok ? 'ok' : 'DIVERGE'
      const num = x.composicao ? fmtUsd : ou
      L.push(
        `  ${rotulo.padEnd(9)}  ${x.item}: ${num(x.eventos)} × ${num(x.atividade)} (dif. ${num(x.diferenca)})`
      )
      if (x.composicao)
        L.push(
          `             = ${x.composicao.map((p) => `${p.rotulo} ${fmtUsd(p.usd)} (${p.n}, ${p.fonte})`).join(' + ')} + resíduo ${fmtUsd(x.residuo)}`
        )
      if (x.nota) L.push(`             ${x.nota}`)
    }

  titulo('9. Tetos e sessões')
  L.push(
    '  teto do observar_projeto por perna — teto/no gancho: o que o hooks-da-perna registrou (o matcher de observar_projeto está lá?);',
    '  passaram: chamadas que o gancho viu (hook-observacao); maior n: a maior contagem que ele viu; recusadas: observacao-recusada.'
  )
  L.push(
    ...tabela(
      [
        { t: '#', d: true },
        { t: 'papel/momento' },
        { t: 'teto', d: true },
        { t: 'no gancho' },
        { t: 'passaram', d: true },
        { t: 'maior n', d: true },
        { t: 'recusadas', d: true },
        { t: 'observar', d: true }
      ],
      r.tetos.porPerna.map((p, i) => [
        p.perna,
        p.momento ? `${p.papel}/${p.momento}` : p.papel,
        p.valor !== null ? p.valor : p.gancho ? '-' : ND,
        p.gancho ? (p.gancho.observarNoGancho ? 'sim' : 'NÃO') : ND,
        p.hookObservacao,
        ou(p.maiorN),
        p.recusadasPeloTeto,
        r.pernas[i].observacoes
      ])
    )
  )
  L.push(
    `  recusas do teto: ${r.tetos.recusadasPeloTeto} · "-" = a perna não tem teto; n/d = o log não traz hooks-da-perna (ponte anterior a 28/10).`
  )
  L.push('  sessões novas (sessao-nova):')
  if (!r.tetos.sessoesNovas.length) L.push('    nenhuma')
  else
    L.push(
      ...tabela(
        [
          { t: 'hora' },
          { t: 'perna', d: true },
          { t: 'papel/momento' },
          { t: 'motivo' },
          { t: 'razão' },
          { t: 'tokens × teto', d: true },
          { t: 'descartou' }
        ],
        r.tetos.sessoesNovas.map((x) => [
          hora(x.em),
          ou(x.perna),
          x.momento ? `${x.papel}/${x.momento}` : ou(x.papel),
          ou(x.motivo),
          ou(x.razao),
          x.tokens !== null || x.teto !== null ? `${fmtTokens(x.tokens)} × ${fmtTokens(x.teto)}` : ND,
          x.descartada ? String(x.descartada).slice(0, 8) : '-'
        ])
      )
    )
  const porSessao = contar(r.pernas.map((p) => p.sessao ?? ND))
  L.push(`  pernas por sessão: ${pares(porSessao)}`)
  for (const x of r.tetos.retomadasEForks)
    L.push(
      `    perna ${x.perna} ${x.momento ? `${x.papel}/${x.momento}` : x.papel}: ${x.tipo}${x.de ? ` da sessão ${String(x.de).slice(0, 8)}` : ''}`
    )
  if (gabarito) L.push(...formatarGabarito(gabarito))
  L.push(...secoesExtras(r))
  return L.join('\n') + '\n'
}

/** As seções que só saem quando pedidas: o juiz (`--juiz`, `r.juiz`; `null` = pedido e sem juízo) e o código (`--diff-contra`, `r.codigoContra`). */
function secoesExtras(r) {
  return [...(r.juiz !== undefined ? formatarJuiz(r.juiz) : []), ...(r.codigoContra ? formatarCodigo(r.codigoContra) : [])]
}

// ---------------------------------------------------------------------------
// Gabarito (--gabarito <arquivo.json>)
// ---------------------------------------------------------------------------
// O gabarito é uma lista de conferências sobre o MESMO objeto que o `--json` imprime (docs/referencias/<ref>/gabarito.json).
// Cada uma lê um valor — por `caminho`, ou contando `evento`s, `esperas` ou `recusas` — e o compara com `valor` por `op`.

/** `a.b[papel=po][0].c` → [{chave:'a'},{chave:'b'},{filtro:['papel','po']},{indice:0},{chave:'c'}]. Ponto só separa fora de colchete; chave com barra é literal. */
function tokensDoCaminho(caminho) {
  const toks = []
  let atual = ''
  const fecha = () => {
    if (atual) toks.push({ chave: atual })
    atual = ''
  }
  for (let i = 0; i < caminho.length; i++) {
    const ch = caminho[i]
    if (ch === '.') fecha()
    else if (ch === '[') {
      fecha()
      const j = caminho.indexOf(']', i)
      if (j < 0) throw new Error(`caminho com "[" sem "]": ${caminho}`)
      const dentro = caminho.slice(i + 1, j)
      const eq = dentro.indexOf('=')
      if (eq > 0) toks.push({ filtro: [dentro.slice(0, eq), dentro.slice(eq + 1)] })
      else if (/^\d+$/.test(dentro)) toks.push({ indice: Number(dentro) })
      else throw new Error(`colchete que não é [chave=valor] nem [n]: [${dentro}] em ${caminho}`)
      i = j
    } else atual += ch
  }
  fecha()
  return toks
}

/** Lê um caminho no relatório. `{ achou: false }` quando alguma etapa não existe (nunca lança por causa do dado). */
export function lerCaminho(raiz, caminho) {
  let cur = raiz
  for (const t of tokensDoCaminho(caminho)) {
    if (t.chave !== undefined) {
      if (cur !== null && typeof cur === 'object' && !Array.isArray(cur) && Object.hasOwn(cur, t.chave))
        cur = cur[t.chave]
      else if (t.chave === 'length' && (Array.isArray(cur) || typeof cur === 'string')) cur = cur.length
      else return { achou: false }
    } else if (t.filtro) {
      if (!Array.isArray(cur)) return { achou: false }
      cur = cur.filter((x) => x !== null && typeof x === 'object' && String(x[t.filtro[0]]) === t.filtro[1])
    } else {
      if (!Array.isArray(cur) || t.indice >= cur.length) return { achou: false }
      cur = cur[t.indice]
    }
    if (cur === undefined) return { achou: false }
  }
  return { achou: true, valor: cur }
}

const mesmo = (x, y) => JSON.stringify(x) === JSON.stringify(y)
const OPS = ['==', '!=', '<=', '>=', 'contem', 'nao-contem', 'existe']

function compara(op, veio, esperado) {
  const contem = () => {
    if (typeof veio === 'string') return veio.toLowerCase().includes(String(esperado).toLowerCase())
    if (Array.isArray(veio)) return veio.some((x) => mesmo(x, esperado))
    return false
  }
  switch (op) {
    case '==':
      return mesmo(veio, esperado)
    case '!=':
      return !mesmo(veio, esperado)
    case '<=':
      return Number.isFinite(veio) && veio <= esperado
    case '>=':
      return Number.isFinite(veio) && veio >= esperado
    case 'contem':
      return contem()
    case 'nao-contem':
      return !contem()
    case 'existe':
      return (veio !== undefined && veio !== null) === (esperado !== false)
    default:
      return false
  }
}

const mostra = (v) =>
  v === null || v === undefined
    ? ND
    : typeof v === 'string'
      ? JSON.stringify(v)
      : typeof v === 'object'
        ? JSON.stringify(v).slice(0, 80)
        : String(v)

/** Uma conferência do gabarito: `{ id, ok, veio, texto, esperado, motivo? }`. Nada aqui lança por causa do dado: o que falta vira FALHOU. */
function conferirUma(r, c) {
  const base = { id: c.id ?? '?', texto: c.texto ?? '' }
  const esperadoTxt = c.op === 'existe' ? (c.valor === false ? 'não existe' : 'existe') : `${c.op} ${c.dentre ? `dentre ${mostra(c.dentre)}` : mostra(c.valor)}`
  if (!OPS.includes(c.op)) return { ...base, ok: false, veio: null, esperado: String(c.op), motivo: `operador desconhecido "${c.op}"` }
  let achado
  if (typeof c.caminho === 'string') achado = lerCaminho(r, c.caminho)
  else if (c.evento) {
    // chamadas MCP da perna daquele papel, por nome (ferramenta-inicio); sem JSONL não há o que contar
    const nomes = [].concat(c.evento.nome ?? [])
    achado = r.eventos
      ? { achou: true, valor: somar(nomes.map((n) => r.chamadasPorPapel?.[c.evento.papel]?.[n] ?? 0)) }
      : { achou: false }
  } else if (c.esperas) {
    achado = r.eventos
      ? {
          achou: true,
          valor: r.esperas.lista.filter(
            (e) =>
              e.tipo === c.esperas.tipo &&
              (c.esperas.papel === undefined || e.papel === c.esperas.papel) &&
              (c.esperas.resposta === undefined || e.resposta === c.esperas.resposta)
          ).length
        }
      : { achou: false }
  } else if (c.recusas) {
    const trecho = c.recusas.motivo === undefined ? null : String(c.recusas.motivo).toLowerCase()
    achado = r.eventos
      ? {
          achou: true,
          valor: r.recusas.lista.filter(
            (x) => x.papel === c.recusas.papel && (trecho === null || x.motivo.toLowerCase().includes(trecho))
          ).length
        }
      : { achou: false }
  } else return { ...base, ok: false, veio: null, esperado: esperadoTxt, motivo: 'conferência sem caminho, evento, esperas nem recusas' }

  // `existe` responde também ao que não está lá; as outras operações não têm o que comparar.
  if (!achado.achou && c.op !== 'existe')
    return { ...base, ok: false, veio: null, esperado: esperadoTxt, motivo: 'campo ausente' }
  const veio = achado.achou ? achado.valor : undefined
  if (veio === null && c.op !== 'existe')
    return { ...base, ok: false, veio: null, esperado: esperadoTxt, motivo: 'sem dado (n/d)' }
  // `dentre`: qualquer um dos valores serve; nas operações negativas, nenhum deles pode servir.
  const alvos = Array.isArray(c.dentre) ? c.dentre : [c.valor]
  const negativa = c.op === '!=' || c.op === 'nao-contem'
  const ok = negativa ? alvos.every((v) => compara(c.op, veio, v)) : alvos.some((v) => compara(c.op, veio, v))
  return { ...base, ok, veio: veio === undefined ? null : veio, esperado: esperadoTxt }
}

/** Aplica o gabarito ao relatório (`analisar`). Devolve `{ referencia, versao, placar: { ok, total, texto }, conferencias }`. */
export function avaliarGabarito(r, gabarito) {
  if (!gabarito || !Array.isArray(gabarito.conferencias))
    throw new Error('gabarito sem a lista "conferencias"')
  const conferencias = gabarito.conferencias.map((c) => conferirUma(r, c))
  const ok = conferencias.filter((c) => c.ok).length
  return {
    referencia: gabarito.referencia ?? null,
    versao: gabarito.versao ?? null,
    placar: { ok, total: conferencias.length, texto: `${ok} de ${conferencias.length}` },
    conferencias
  }
}

/** A seção do gabarito no texto: uma linha por conferência e o placar. */
export function formatarGabarito(g) {
  const L = ['', `## 10. Gabarito${g.referencia ? ` ${g.referencia}` : ''}${g.versao ? ` v${g.versao}` : ''}`]
  for (const c of g.conferencias)
    L.push(
      c.ok
        ? `  ok      ${c.id} — ${c.texto}`
        : `  FALHOU  ${c.id} — ${c.texto}: esperado ${c.esperado}, veio ${c.motivo === 'campo ausente' ? 'campo ausente' : mostra(c.veio)}${c.motivo && c.motivo !== 'campo ausente' ? ` (${c.motivo})` : ''}`
    )
  L.push(`  placar: ${g.placar.texto}`)
  return L
}

// ---------------------------------------------------------------------------
// O juiz de trajetória (--juiz) — G30 §6, leitura 2
// ---------------------------------------------------------------------------
// O juiz (`ponte/juiz.mjs`) grava `juiz.json` na pasta da atividade e, em rodada de teste, na pasta da régua
// (`atividade.json.teste.regua`, `~/regua/<ref>/rodada-N/`). Aqui só se LÊ: nota por agente, os ids do gabarito textual que
// a trajetória não cumpriu e o resumo. A seção é a 11 (e a do código a 12) porque a 10 já é o gabarito mecânico.

const fmtNota = (n) => (Number.isFinite(n) ? n.toFixed(1).replace('.', ',') : ND)
/** Os agentes do juiz, na ordem do fluxo (as mesmas chaves de `AGENTES` em `ponte/juiz.mjs` e do `juiz.json`). */
const AGENTES_DO_JUIZ = [
  ['po', 'PO'],
  ['arquiteta', 'Arquiteta'],
  ['techlead', 'techlead'],
  ['qa', 'QA'],
  ['fechamento', 'fechamento']
]

/** `<HOME>/regua/…` e `~/regua/…` (como a ponte grava `teste.regua`) viram o caminho de verdade, a partir de `base`. */
function expandirHome(caminho, base) {
  return String(caminho ?? '').replace(/^(<HOME>|~)(?=[\\/]|$)/, base)
}

/** As pastas onde a régua da atividade pode estar: o `teste.regua` expandido com cada raiz de busca (e o HOME). Sem `teste.regua`, nenhuma. */
function pastasDaRegua(atividade, { raiz, env = process.env } = {}) {
  const regua = atividade?.teste?.regua
  if (typeof regua !== 'string' || !regua) return []
  const bases = [...new Set([...raizesDeBusca(raiz, env), resolve(homedir())])]
  return [...new Set(bases.map((b) => resolve(expandirHome(regua, b))))]
}

/**
 * O juízo gravado de uma atividade: `<pasta>/juiz.json`, depois o `juiz.json` da pasta da régua, depois (atividade julgada
 * antes do modo teste) o campo `juiz` do `atividade.json`, que só tem a nota e as seis dimensões. `null` quando não há nada
 * (a atividade não foi julgada, ou o juiz ainda não rodou). Devolve o conteúdo do arquivo mais `fonte`.
 */
export function lerJuiz(dados, { raiz, env = process.env } = {}) {
  const candidatos = [join(dados.pasta, 'juiz.json'), ...pastasDaRegua(dados.atividade, { raiz, env }).map((p) => join(p, 'juiz.json'))]
  for (const c of candidatos) {
    const j = existsSync(c) ? lerJson(c) : null
    if (j && typeof j === 'object') return { ...j, fonte: c }
  }
  const antigo = dados.atividade?.juiz
  if (antigo && typeof antigo === 'object' && Number.isFinite(antigo.nota))
    return { versao: 0, em: antigo.em ?? null, nota: antigo.nota, dimensoes: antigo.dimensoes ?? null, agentes: null, mediaAgentes: null, naoCumpridos: null, naoVerificaveis: null, resumo: null, fonte: join(dados.pasta, 'atividade.json') }
  return null
}

/** As linhas da seção "11. Juiz de trajetória". `juiz` é o que `lerJuiz` devolveu, ou `null`. */
export function formatarJuiz(juiz) {
  const L = ['', '## 11. Juiz de trajetória']
  if (!juiz) {
    L.push('  sem juiz: nenhum juiz.json na pasta da atividade nem na da régua (a atividade não foi julgada, ou o juiz ainda não terminou).')
    return L
  }
  L.push(
    `  fonte ${juiz.fonte}${juiz.referencia ? ` · referência ${juiz.referencia}` : ''}${Number.isFinite(juiz.rodada) ? ` · rodada ${juiz.rodada}` : ''}${juiz.em ? ` · julgado em ${dataHora(juiz.em)}` : ''}`
  )
  const agentes = juiz.agentes && typeof juiz.agentes === 'object' ? juiz.agentes : null
  if (agentes) {
    L.push(
      ...tabela(
        [{ t: 'agente' }, { t: 'nota', d: true }, { t: 'motivo' }],
        AGENTES_DO_JUIZ.map(([chave, nome]) => [nome, agentes[chave] ? fmtNota(agentes[chave].nota) : ND, agentes[chave]?.motivo ?? ''])
      )
    )
    L.push(`  média dos agentes: ${Number.isFinite(juiz.mediaAgentes) ? `${fmtNota(juiz.mediaAgentes)}/10` : ND}`)
  } else L.push('  sem nota por agente (o juiz rodou sem o gabarito textual da referência).')
  if (Array.isArray(juiz.naoCumpridos))
    L.push(`  não cumpridos do gabarito: ${juiz.naoCumpridos.length ? juiz.naoCumpridos.join(', ') : 'nenhum'}`)
  if (Array.isArray(juiz.naoVerificaveis) && juiz.naoVerificaveis.length)
    L.push(`  não verificáveis pelo resumo da trajetória: ${juiz.naoVerificaveis.join(', ')}`)
  if (juiz.resumo) L.push(`  resumo: ${juiz.resumo}`)
  if (juiz.dimensoes && typeof juiz.dimensoes === 'object') {
    const dims = Object.entries(juiz.dimensoes)
    L.push(`  as seis dimensões (média ${fmtNota(juiz.nota)}/10): ${dims.map(([letra, d]) => `${letra} ${d ? fmtNota(d.nota) : ND}`).join(' · ')}`)
  } else if (Number.isFinite(juiz.nota)) L.push(`  nota média: ${fmtNota(juiz.nota)}/10`)
  return L
}

// ---------------------------------------------------------------------------
// O código contra a rodada anterior (--diff-contra) — G30 §6, leitura 3
// ---------------------------------------------------------------------------
// Só informativo: não há "certo", é para o Jean olhar quando o placar mudar. A unidade é o diff que o harness guarda por fase
// (`fases/fase-N.diff`, o do repositório inteiro DESDE a base da atividade, ou seja, acumulado: o da fase 7 contém o da 3).
// Por isso a união é por ARQUIVO e vale a contagem da última fase que o traz (somar contaria duas vezes). A pasta do
// instantâneo é `instantaneos/revisao-fechada/` da rodada (ou o último que existir); como a rodada 0 não gravou
// instantâneos, uma pasta de atividade com `fases/` também serve de lado da comparação.

/** Lê um diff unificado e conta as linhas +/- por arquivo (`b/` do cabeçalho). Pura. Arquivo apagado conta pelo `a/`. */
export function contarDiff(texto) {
  const arquivos = new Map()
  let atual = null
  let emHunk = false
  const garante = (caminho) => {
    if (!arquivos.has(caminho)) arquivos.set(caminho, { add: 0, rem: 0 })
    return arquivos.get(caminho)
  }
  for (const linha of String(texto ?? '').replace(/\r/g, '').split('\n')) {
    if (linha.startsWith('diff --git ')) {
      // `a/x b/x`: sem aspas nem espaço no caminho a divisão é a última " b/"; com espaço, o `+++` abaixo corrige.
      const resto = linha.slice('diff --git '.length)
      const i = resto.lastIndexOf(' b/')
      atual = i >= 0 ? resto.slice(i + 3) : null
      emHunk = false
      if (atual) garante(atual)
      continue
    }
    if (emHunk) {
      if (!atual) continue
      if (linha.startsWith('@@')) continue
      if (linha.startsWith('+')) garante(atual).add++
      else if (linha.startsWith('-')) garante(atual).rem++
      continue
    }
    if (linha.startsWith('+++ ')) {
      const alvo = linha.slice(4).trim()
      if (alvo.startsWith('b/')) {
        atual = alvo.slice(2)
        garante(atual)
      }
    } else if (linha.startsWith('@@')) emHunk = true
  }
  return arquivos
}

/** O primeiro trecho do caminho é o repositório (`Ctrle7Api/app/…`); arquivo na raiz fica em "(raiz)". */
const repositorioDoCaminho = (caminho) => (caminho.includes('/') ? caminho.slice(0, caminho.indexOf('/')) : '(raiz)')

/** Os `fase-N.diff` de uma pasta, na ordem das fases. */
function diffsDasFases(pastaDeFases) {
  let nomes = []
  try {
    nomes = readdirSync(pastaDeFases)
  } catch {
    return []
  }
  return nomes
    .map((nome) => ({ nome, n: Number(/^fase-(\d+)\.diff$/.exec(nome)?.[1]) }))
    .filter((x) => Number.isFinite(x.n))
    .sort((x, y) => x.n - y.n)
}

/** Os shas por repositório que o `instantaneo.json` traz, se trouxer (`repositorios`/`shas`/`branches`, objeto ou lista). Formato tolerante: o que não se entende fica de fora. */
function shasDoInstantaneo(json) {
  const bruto = json?.repositorios ?? json?.shas ?? json?.branches
  const saida = {}
  const curto = (s) => (typeof s === 'string' && /^[0-9a-f]{7,40}$/i.test(s) ? s.slice(0, 10) : null)
  if (Array.isArray(bruto)) {
    for (const x of bruto) {
      const nome = x?.repositorio ?? x?.nome ?? x?.repo
      const sha = curto(x?.sha ?? x?.commit ?? x?.head)
      if (typeof nome === 'string' && sha) saida[nome] = sha
    }
  } else if (bruto && typeof bruto === 'object') {
    for (const [nome, v] of Object.entries(bruto)) {
      const sha = curto(typeof v === 'string' ? v : (v?.sha ?? v?.commit ?? v?.head))
      if (sha) saida[nome] = sha
    }
  }
  return saida
}

/**
 * O que uma pasta (rodada, instantâneo ou atividade) diz do código: por repositório, os arquivos tocados e as linhas. A
 * ordem de procura: `<pasta>/instantaneos/revisao-fechada/` (ou o último instantâneo com `instantaneo.json`), a própria
 * `<pasta>` se ela é um instantâneo, e a `<pasta>/fases/` de uma atividade. Devolve `{ ok: true, fonte, etapa, repositorios,
 * shas, diffs }` ou `{ ok: false, motivo }`. Nunca lança por causa do dado.
 */
export function lerCodigoDaRodada(caminho) {
  const pasta = resolve(caminho)
  if (!existsSync(pasta)) return { ok: false, motivo: `a pasta ${pasta} não existe` }
  let dir = null
  let fonte = null
  const raizInst = join(pasta, 'instantaneos')
  if (existsSync(raizInst)) {
    let etapas = []
    try {
      etapas = readdirSync(raizInst).filter((n) => existsSync(join(raizInst, n, 'instantaneo.json')))
    } catch {
      etapas = []
    }
    const escolhida =
      etapas.find((n) => n === 'revisao-fechada') ??
      // o último que existir: pelo `em` do instantaneo.json, e pelo nome quando não há
      [...etapas].sort((x, y) => {
        const tx = Date.parse(lerJson(join(raizInst, x, 'instantaneo.json'))?.em)
        const ty = Date.parse(lerJson(join(raizInst, y, 'instantaneo.json'))?.em)
        return (Number.isFinite(tx) && Number.isFinite(ty) ? tx - ty : 0) || x.localeCompare(y)
      })[etapas.length - 1]
    if (escolhida) {
      dir = join(raizInst, escolhida)
      fonte = `instantâneo ${escolhida}`
    }
  }
  if (!dir && existsSync(join(pasta, 'instantaneo.json'))) {
    dir = pasta
    fonte = `instantâneo ${basename(pasta)}`
  }
  if (!dir && diffsDasFases(join(pasta, 'fases')).length) {
    dir = pasta
    fonte = 'pasta da atividade (sem instantâneo)'
  }
  if (!dir) return { ok: false, motivo: `sem instantâneos em ${pasta} (nem instantaneos/, nem instantaneo.json, nem fases/*.diff)` }
  // Onde ficam os fase-N.diff dentro do instantâneo: ao lado do instantaneo.json (`fases/`) ou na cópia da pasta da atividade.
  const pastaDeFases = ['fases', join('atividade', 'fases'), join('pasta', 'fases')].map((p) => join(dir, p)).find((p) => diffsDasFases(p).length)
  const json = existsSync(join(dir, 'instantaneo.json')) ? lerJson(join(dir, 'instantaneo.json')) : null
  const shas = shasDoInstantaneo(json)
  if (!pastaDeFases) return { ok: false, motivo: `${fonte} sem fases/fase-N.diff em ${dir}`, fonte, shas }
  // Acumulado: a fase seguinte vale mais que a anterior para o mesmo arquivo.
  const porArquivo = new Map()
  const diffs = diffsDasFases(pastaDeFases)
  for (const d of diffs) {
    let texto = ''
    try {
      texto = readFileSync(join(pastaDeFases, d.nome), 'utf8')
    } catch {
      continue
    }
    for (const [arquivo, c] of contarDiff(texto)) porArquivo.set(arquivo, { ...c, fase: d.n })
  }
  const repositorios = {}
  for (const [arquivo, c] of [...porArquivo].sort((x, y) => x[0].localeCompare(y[0]))) {
    const repo = repositorioDoCaminho(arquivo)
    repositorios[repo] ??= { arquivos: {}, add: 0, rem: 0 }
    repositorios[repo].arquivos[arquivo] = { add: c.add, rem: c.rem }
    repositorios[repo].add += c.add
    repositorios[repo].rem += c.rem
  }
  return { ok: true, fonte, etapa: basename(dir), repositorios, shas, diffs: diffs.length }
}

/** A diferença entre dois `lerCodigoDaRodada` (os dois `ok`): por repositório, só em A, só em B e em comum. Pura. */
export function compararCodigo(a, b) {
  const repos = [...new Set([...Object.keys(a.repositorios), ...Object.keys(b.repositorios)])].sort()
  const porRepo = {}
  for (const repo of repos) {
    const da = a.repositorios[repo]?.arquivos ?? {}
    const db = b.repositorios[repo]?.arquivos ?? {}
    const soEmA = Object.keys(da).filter((x) => !(x in db))
    const soEmB = Object.keys(db).filter((x) => !(x in da))
    const emComum = Object.keys(da).filter((x) => x in db)
    porRepo[repo] = {
      a: { arquivos: Object.keys(da).length, add: a.repositorios[repo]?.add ?? 0, rem: a.repositorios[repo]?.rem ?? 0 },
      b: { arquivos: Object.keys(db).length, add: b.repositorios[repo]?.add ?? 0, rem: b.repositorios[repo]?.rem ?? 0 },
      soEmA,
      soEmB,
      emComum: emComum.length,
      // dos arquivos em comum, os que mudaram de tamanho: a rodada mexeu no mesmo arquivo, mas de outro jeito
      tamanhoDiferente: emComum.filter((x) => da[x].add !== db[x].add || da[x].rem !== db[x].rem)
    }
  }
  return { repositorios: porRepo, sha: { a: a.shas, b: b.shas } }
}

/** O número da rodada pelo nome da pasta (`…/rodada-3`); sem ele, o nome da pasta. */
const rotuloDaRodada = (caminho) => {
  const n = /rodada-(\d+)/i.exec(String(caminho))?.[1]
  if (n) return `rodada ${n}`
  const nome = basename(resolve(String(caminho)))
  return nome.length > 40 ? `${nome.slice(0, 39)}…` : nome
}

/** As linhas da seção "12. Código contra a rodada N". `c` é `{ rotulo, erro }` ou `{ rotulo, a, b, comparacao }` (ver `executar`). */
export function formatarCodigo(c) {
  const rotuloB = c.rotulo ?? 'a outra rodada'
  const L = ['', `## 12. Código contra ${rotuloB}`]
  if (c.erro) {
    L.push(`  ${c.erro}`)
    return L
  }
  const { a, b, comparacao } = c
  L.push(`  esta: ${a.fonte} (${a.diffs} diff(s) de fase) · ${rotuloB}: ${b.fonte} (${b.diffs} diff(s) de fase)`)
  L.push('  diff de fase = acumulado desde a base; por arquivo vale a última fase que o traz. Só informativo: não há "certo".')
  const repos = Object.entries(comparacao.repositorios)
  if (!repos.length) {
    L.push('  nenhum arquivo tocado em nenhuma das duas.')
    return L
  }
  L.push(
    ...tabela(
      [
        { t: 'repositório' },
        { t: 'arq. esta', d: true },
        { t: 'arq. outra', d: true },
        { t: 'em comum', d: true },
        { t: 'linhas esta', d: true },
        { t: 'linhas outra', d: true }
      ],
      repos.map(([repo, x]) => [repo, x.a.arquivos, x.b.arquivos, x.emComum, `+${x.a.add} -${x.a.rem}`, `+${x.b.add} -${x.b.rem}`])
    )
  )
  const sha = (lado) => Object.entries(comparacao.sha[lado] ?? {}).map(([r, s]) => `${r} ${s}`).join(' · ')
  if (sha('a') || sha('b')) L.push(`  shas: esta ${sha('a') || ND} · ${rotuloB} ${sha('b') || ND}`)
  const lista = (titulo, pegar) => {
    const linhas = []
    for (const [repo, x] of repos) {
      const arquivos = pegar(x)
      if (!arquivos.length) continue
      const mostrados = arquivos.slice(0, 40)
      linhas.push(`    ${repo}:`, ...mostrados.map((f) => `      ${f}`))
      if (arquivos.length > mostrados.length) linhas.push(`      (+${arquivos.length - mostrados.length})`)
    }
    L.push(`  ${titulo}: ${linhas.length ? '' : 'nenhum'}`.trimEnd(), ...linhas)
  }
  lista(`tocou nesta e não em ${rotuloB}`, (x) => x.soEmA)
  lista(`tocou em ${rotuloB} e não nesta`, (x) => x.soEmB)
  lista('nos dois, mas com linhas diferentes', (x) => x.tamanhoDiferente)
  return L
}

// ---------------------------------------------------------------------------
// A linha da régua (REGUA.md) — G30 §5
// ---------------------------------------------------------------------------
// `~/regua/<referencia>/REGUA.md` é uma tabela markdown com uma linha por rodada. Quem acrescenta a linha é a ponte, no fim
// da rodada (depois do `medir --json` e, se já houver, do juiz); este arquivo só sabe montar o texto, para a conta ser uma só.

const COLUNAS_DA_REGUA = ['Data', 'Rodada', 'Commit', 'Min sem espera', 'Custo', 'Condução', 'Cartões', 'Observações por momento', 'Placar', 'Juiz', 'Parou em']

/** O cabeçalho da tabela da régua: a linha de títulos e a de separação, em duas linhas. */
export function cabecalhoDaRegua() {
  return `| ${COLUNAS_DA_REGUA.join(' | ')} |\n| ${COLUNAS_DA_REGUA.map(() => '---').join(' | ')} |`
}

/** Os momentos do fluxo com o nome curto da tabela; um momento fora da lista aparece com o nome que tem. */
const NOME_CURTO_DO_MOMENTO = { po: 'po', 'arquiteta/plano': 'plano', techlead: 'tl', qa: 'qa', 'arquiteta/fechamento': 'fech' }

/**
 * A linha da tabela da régua para UMA rodada. `medicaoJson` é o que `medir --json` imprime (com `gabarito` se a ponte passou
 * `--gabarito`, e `juiz` se passou `--juiz`). `opcoes`: `rodada`, `commit` (da plataforma, os 7 primeiros caracteres),
 * `paradoEm` (a etapa onde a rodada acabou: `merge`, `qa`…), `data` (AAAA-MM-DD; sem ela, a da conclusão) e `juiz` (o
 * `juiz.json`, quando o medir não o trouxe porque o juiz roda depois). Campo que falta vira "n/d", nunca zero inventado.
 *
 * "Min sem espera" desconta a espera pelo Jean E o ritmo do dublê (G30 §4: "o `medir` desconta"): numa rodada de teste os 20 s
 * por cartão são do harness, não do fluxo.
 */
export function linhaDaRegua(medicaoJson, { rodada = null, commit = null, paradoEm = null, data = null, juiz = null } = {}) {
  const c = medicaoJson?.cabecalho ?? {}
  const celula = (v) => String(v ?? ND).replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim() || ND
  const quando = data ?? (typeof c.concluidaEm === 'string' ? c.concluidaEm.slice(0, 10) : null) ?? (typeof c.criadaEm === 'string' ? c.criadaEm.slice(0, 10) : null)
  const semEspera =
    Number.isFinite(c.duracaoMs) && Number.isFinite(c.esperaDoJeanMs) ? Math.max(0, c.duracaoMs - c.esperaDoJeanMs - (c.ritmoDoDubleMs || 0)) : null
  const pct = c.custo?.conducaoPct
  const cartoes = c.cartoesAoJean
  const momentos = Object.entries(c.observacoes?.porMomento ?? {})
    .map(([k, n]) => `${NOME_CURTO_DO_MOMENTO[k] ?? k} ${n}`)
    .join(' · ')
  const j = juiz ?? medicaoJson?.juiz ?? null
  const notaDoJuiz = Number.isFinite(j?.mediaAgentes) ? fmtNota(j.mediaAgentes) : Number.isFinite(j?.nota) ? `${fmtNota(j.nota)} (6 dim.)` : null
  return `| ${[
    quando,
    rodada,
    commit ? String(commit).slice(0, 7) : null,
    semEspera === null ? null : (semEspera / MIN).toFixed(1).replace('.', ','),
    Number.isFinite(c.custo?.totalUsd) ? fmtUsd(c.custo.totalUsd) : null,
    Number.isFinite(pct) ? `${Math.round(pct)}%` : null,
    cartoes ? `${cartoes.total}${cartoes.comandosNoAmbiente ? ` (${cartoes.comandosNoAmbiente} de comando)` : ''}` : null,
    momentos || null,
    medicaoJson?.gabarito?.placar?.texto ?? null,
    notaDoJuiz,
    paradoEm
  ]
    .map(celula)
    .join(' | ')} |`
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
    ['  condução %', c.custo.conducaoFracao, fmtPct],
    ['  PO', pr('po'), fmtUsd],
    ['  Arquiteta', pr('arquiteta'), fmtUsd],
    ['  techlead', pr('techlead'), fmtUsd],
    ['  QA', pr('qa'), fmtUsd],
    ['fases (total)', c.fases.total, String],
    ['  dispensadas pela triagem', c.fases.dispensadas, String],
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
    ['  recusas do teto de observação', c.tetos.recusasDoTeto, String],
    ['pernas', c.pernas, String],
    ['  sessões novas por contexto grande', c.tetos.sessoesNovasPorContexto, String],
    ['  retomadas', c.tetos.retomadas, String],
    ['  forks', c.tetos.forks, String],
    ['  ritmo do dublê', c.ritmoDoDubleMs, fmtDur],
    ['  fases com falha nova na verificação', c.verificacao.fasesComFalhaNova, String],
    ['maior cacheLeitura', c.maiorCacheLeitura, fmtTokens],
    // O juiz (`--juiz`, G30 §6): só aparece na comparação quando uma das duas tem juízo (o 4º item marca a linha como opcional).
    ['juiz: média dos agentes', r.juiz?.mediaAgentes ?? null, fmtNota, true],
    ...AGENTES_DO_JUIZ.map(([chave, nome]) => [`  ${nome}`, r.juiz?.agentes?.[chave]?.nota ?? null, fmtNota, true]),
    ['juiz: média das seis dimensões', r.juiz?.nota ?? null, fmtNota, true]
  ]
}

/** As linhas da comparação: as opcionais (juiz) só entram quando pelo menos um dos lados tem o número. */
function linhasDaComparacao(a, b) {
  const na = numerosDoCabecalho(a)
  const nb = numerosDoCabecalho(b)
  return na.map(([rotulo, va, f, opcional], i) => ({ rotulo, va, vb: nb[i][1], f, opcional: !!opcional })).filter((x) => !x.opcional || x.va != null || x.vb != null)
}

export function formatarComparacao(a, b, nomeA = 'A', nomeB = 'B') {
  const cur = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
  const linhas = linhasDaComparacao(a, b).map(({ rotulo: rot, va, vb, f }) => {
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
  const r = {
    pastaOuSlug: null,
    contra: null,
    json: false,
    raiz: null,
    sessao: null,
    gabarito: null,
    juiz: false,
    diffContra: null,
    ajuda: false
  }
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i]
    if (x === '--json') r.json = true
    else if (x === '--ajuda' || x === '-h' || x === '--help') r.ajuda = true
    else if (x === '--contra') r.contra = argv[++i] ?? null
    else if (x === '--raiz') r.raiz = argv[++i] ?? null
    else if (x === '--sessao') r.sessao = argv[++i] ?? null
    else if (x === '--gabarito') r.gabarito = argv[++i] ?? null
    else if (x === '--juiz') r.juiz = true
    else if (x === '--diff-contra') r.diffContra = argv[++i] ?? null
    else if (x.startsWith('--')) throw new Error(`opção desconhecida: ${x}`)
    else if (!r.pastaOuSlug) r.pastaOuSlug = x
    else throw new Error(`argumento a mais: ${x}`)
  }
  return r
}

const AJUDA = `npm run medir -- <pasta-ou-slug> [--contra <outra pasta-ou-slug>] [--gabarito <arquivo.json>] [--juiz] [--diff-contra <pasta da outra rodada>] [--json] [--raiz <dir>] [--sessao <arquivo.jsonl>]

  <pasta-ou-slug>  a pasta da atividade (tem atividade.json) ou o slug, inteiro ou um pedaço único dele;
                   o slug é procurado em <raiz>/atividades e <raiz>/backlog (raiz: --raiz, MIKOSHI_RAIZ ou o HOME).
  --contra         compara com outra atividade, lado a lado, nos números do cabeçalho.
  --gabarito       confere o relatório contra um gabarito (docs/referencias/<ref>/gabarito.json): uma linha por
                   conferência e o placar "N de M"; no --json, vira o campo "gabarito".
  --juiz           acrescenta a seção 11, o juiz de trajetória: lê o juiz.json (da pasta da atividade ou da régua,
                   atividade.json.teste.regua) e mostra a nota por agente, os itens do gabarito não cumpridos e o
                   resumo; sem juiz.json diz "sem juiz". No --json, vira o campo "juiz"; com --contra, compara as notas.
  --diff-contra    acrescenta a seção 12, o código contra a rodada da pasta dada (~/regua/<ref>/rodada-N): arquivos
                   tocados por repositório e linhas, lidos de instantaneos/revisao-fechada (ou do último instantâneo, ou
                   de uma pasta de atividade com fases/fase-N.diff); sem instantâneos, diz isso. No --json, "codigoContra".
  --json           saída para máquina (o relatório inteiro; com --contra, { a, b, comparacao }).
  --sessao         o JSONL da sessão, se não estiver onde o script procura.
`

/** Lê a atividade e devolve a análise junto com o que foi lido (a pasta e o `atividade.json`: o juiz e o código precisam deles). */
function carregarComDados(arg, opcoes) {
  const achou = localizarAtividade(arg, { raiz: opcoes.raiz })
  if (achou.erro) throw new Error(achou.erro)
  const dados = carregarAtividade(achou.pasta, { sessao: opcoes.sessao, raiz: opcoes.raiz })
  return { r: analisar(dados), dados }
}

/**
 * A seção do código (`--diff-contra`): o lado A é a rodada da própria atividade (`teste.regua`; sem instantâneos nela, a
 * pasta da atividade, que também guarda os `fases/fase-N.diff`) e o lado B é a pasta dada, que pode ser também um slug de
 * atividade. Nunca lança por causa do dado: o que falta vira `{ erro }`, e o resto do relatório segue.
 */
export function codigoContraRodada(dadosA, pastaB, { raiz, env = process.env } = {}) {
  const rotulo = rotuloDaRodada(pastaB)
  let caminhoB = pastaB
  if (!existsSync(resolve(pastaB))) {
    const achou = localizarAtividade(pastaB, { raiz, env })
    if (!achou.erro) caminhoB = achou.pasta
  }
  const b = lerCodigoDaRodada(caminhoB)
  let a = { ok: false, motivo: 'a atividade não tem pasta' }
  const motivos = []
  for (const tentativa of [...pastasDaRegua(dadosA.atividade, { raiz, env }), dadosA.pasta]) {
    a = lerCodigoDaRodada(tentativa)
    if (a.ok) break
    motivos.push(a.motivo)
  }
  if (!a.ok) return { rotulo, erro: `esta atividade: ${motivos.join('; ')}.` }
  if (!b.ok) return { rotulo, erro: `${rotulo}: ${b.motivo}. Sem instantâneos não há o que comparar; a próxima rodada de teste os grava.` }
  return { rotulo, a, b, comparacao: compararCodigo(a, b) }
}

export function executar(argv, escrever = (t) => process.stdout.write(t)) {
  const op = lerArgumentos(argv)
  if (op.ajuda || !op.pastaOuSlug) {
    escrever(AJUDA)
    return op.ajuda ? 0 : 2
  }
  const { r: a, dados: dadosA } = carregarComDados(op.pastaOuSlug, op)
  const dadosContra = op.contra ? carregarComDados(op.contra, { raiz: op.raiz }) : null
  const b = dadosContra?.r ?? null
  // --juiz: `juiz` é o juízo gravado (ou `null`, "sem juiz") nos dois lados; sem a opção o campo nem existe.
  if (op.juiz) {
    a.juiz = lerJuiz(dadosA, { raiz: op.raiz })
    if (b) b.juiz = lerJuiz(dadosContra.dados, { raiz: op.raiz })
  }
  // --diff-contra: o código desta atividade contra a rodada dada (leitura 3 do G30).
  if (op.diffContra) a.codigoContra = codigoContraRodada(dadosA, op.diffContra, { raiz: op.raiz })
  // O gabarito confere o relatório de A (o `--json` sem o próprio campo `gabarito`).
  let gabarito = null
  if (op.gabarito) {
    let bruto
    try {
      bruto = JSON.parse(readFileSync(op.gabarito, 'utf8'))
    } catch (err) {
      throw new Error(`não consegui ler o gabarito ${op.gabarito}: ${err instanceof Error ? err.message : String(err)}`)
    }
    gabarito = avaliarGabarito(a, bruto)
  }
  if (op.json) {
    if (gabarito) a.gabarito = gabarito
    escrever(
      JSON.stringify(
        b
          ? {
              a,
              b,
              comparacao: linhasDaComparacao(a, b).map(({ rotulo, va, vb }) => ({
                medida: rotulo.trim(),
                a: va,
                b: vb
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
  escrever(
    b
      ? formatarComparacao(a, b) + (gabarito ? formatarGabarito(gabarito).join('\n') + '\n' : '') + (secoesExtras(a).length ? secoesExtras(a).join('\n') + '\n' : '')
      : formatarTexto(a, gabarito)
  )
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
