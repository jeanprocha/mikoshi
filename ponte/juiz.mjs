#!/usr/bin/env node
/**
 * O JUIZ DE TRAJETÓRIA (G.28 E6, docs/G28-EVOLUCAO-DO-FLUXO-DA-ARQUITETA.md
 * §3 E6/§6) — a camada 2 dos três níveis de eval que a pesquisa recomenda
 * (§2: "evals de trajetória"): a camada 1 (determinística) já existe, o
 * placar G.25 (`scripts/validar-fluxo.mjs`); esta é a camada de JUÍZO —
 * uma chamada Sonnet, em segundo plano, sobre a trajetória JÁ ACONTECIDA de
 * uma atividade REAL, com rubrica fixa. Nunca conduz nada, nunca é
 * esperada pelo caminho crítico (mesmo espírito de `ponte/historiador.mjs`,
 * que este arquivo usa como molde: fila serial de um por vez, erro nunca
 * derruba quem chama, `queryFn` injetável para o teste seco).
 *
 * QUANDO RODA: uma vez, no `processo-fim` da ponte, e só quando a atividade
 * rastreada nesta sessão TERMINOU (concluída ou cancelada) — nunca no meio
 * de uma atividade em curso, porque o juízo é sobre a trajetória INTEIRA.
 * `criarOuvinteDoJuiz` (abaixo) só DETECTA isso (rastreia o slug pelo evento
 * `atividade`, nota o `estado` em `ferramenta-inicio` de
 * `concluir_atividade`/`cancelar_atividade`) — quem de fato DISPARA
 * `aoProcessoFim` é `main()` (`ponte-arquiteta.mjs`), e só depois de
 * `acrescentarCaudaDaSessao()`. G.25 §11 (achado da rodada 4e): antes disto
 * o disparo acontecia DENTRO do ouvinte, em `ferramenta-inicio` — o
 * instante em que o MODELO decide chamar `concluir_atividade`, ANTES do
 * handler da ferramenta rodar (`src/main/atividades.ts`, que grava
 * `estado: 'concluida'` em `atividade.json`) e muito antes da cauda do
 * `sessao.jsonl` existir. O juízo lia uma trajetória quase vazia ("zero
 * ferramentas, estado executando") e ainda por cima o `<pasta>/sessao.jsonl`
 * ARQUIVADO só ganha conteúdo em `copiarSessaoParaAtividade`
 * (`antesDeArquivar`, chamado pelo handler — também DEPOIS do
 * `ferramenta-inicio`), então às vezes nem existia ainda.
 *
 * O QUE O JUIZ LÊ: (desde 2026-10-24, só o trecho da atividade julgada — `recortarEventosDaAtividade`) o jsonl VIVO da sessão (`arquivoSessao`, o mesmo caminho
 * que `ponte/historiador.mjs` já usa — `join(SESSOES, \`${chave}.jsonl\`)`,
 * o próprio stdout desta ponte) quando ele existe; sem `arquivoSessao` (ou
 * sem o arquivo, caso de teste seco) cai para o `<pasta>/sessao.jsonl`
 * arquivado, mesmo comportamento de antes. `atividade.json` vem da mesma
 * pasta — `resolverPasta` (`ponte/historiador.mjs`, reusada aqui) resolve a
 * pasta do mesmo jeito que o historiador, sem duplicar a lógica. Antes de
 * ler de verdade, `processarUmaAvaliacao` ESPERA `atividade.json.estado`
 * virar `concluida`/`cancelada` (até `TENTATIVAS_ESTADO_FINAL` tentativas,
 * `INTERVALO_ESTADO_FINAL_MS` cada — 10 s no total por padrão): o handler
 * pode levar um instante para gravar o estado final, e ler `executando` no
 * meio do caminho é o mesmo defeito de ler a trajetória cedo demais.
 *
 * O QUE O JUIZ NUNCA VÊ: texto de pergunta/resposta do Jean, texto de
 * instrução/evidência, ou qualquer prosa — `montarResumoCompacto` (pura,
 * exportada para o teste seco provar isto de cabeça) reduz a trajetória a
 * TIPOS, TAMANHOS, NOMES e TEMPOS: sequência de ferramentas (nome, ms, ok),
 * textos só por tipo+tamanho, perguntas só por tipo+tempo de resposta,
 * fases por resultado+teste, reviews por contagem de achados POR NÍVEL
 * (extraída do `resumo` do `ferramenta-resultado` de cada `revisar_mudanca`
 * — nunca do veredito inteiro) e cada `acrescentar_fase` só pelo INÍCIO do
 * `motivo` (até 120 caracteres, G.25 §13 rodada 4g item 7 — sem isso a
 * dimensão (d) "o plano não derivou sem motivo" julgava sem saber POR QUE a
 * fase nasceu). Mesma régua de privacidade que `historiador.mjs` já segue
 * nos erros ("sem texto"), aplicada aqui ao PROMPT inteiro, não só ao log de
 * erro — e a exceção acima é só essas duas: nunca pergunta/resposta do Jean.
 *
 * A RUBRICA: seis dimensões fixas, 0 a 10 cada, uma linha de justificativa
 * por dimensão (ver `DIMENSOES`, abaixo, e o comentário de `montarPrompt`
 * para o enunciado exato de cada uma). `parsearNotas` (pura) lê a resposta
 * do modelo num formato fixo e REJEITA nota fora de 0–10 (ou não numérica)
 * por dimensão — dimensão rejeitada não entra na média nem é gravada como
 * válida; se NENHUMA dimensão veio válida, o juízo inteiro é descartado
 * (mesmo tratamento de "não escreveu nada" do historiador: vira
 * `juiz-erro`, sem gravar `JUIZ.md`).
 *
 * TRAJETÓRIA VAZIA: se a trajetória lida (vivo ou arquivado) não tem NENHUM
 * evento `ferramenta-inicio`, não há o que julgar — não vale a pena gastar
 * a chamada Sonnet nem gravar uma nota (daria 0 em tudo, não porque a
 * atividade foi ruim, mas porque não há trajetória nenhuma para ler). Vira
 * `juiz-erro` com a mensagem "trajetória vazia", sem `JUIZ.md` e sem tocar
 * `atividade.json`.
 *
 * O QUE GRAVA: `<pasta>/JUIZ.md` (as seis linhas + a nota média) e
 * `atividade.json.juiz = { nota, dimensoes, em }` — leitura/escrita atômica
 * (escreve num `.tmp` e troca por `renameSync`, nunca deixa o arquivo pela
 * metade). Projeta a nota no índice (`ponte/indice.mjs#registrarNotaJuiz`,
 * `atividades.juizNota`) quando um banco é passado — sempre dentro do
 * mesmo "erro nunca derruba" dos dois arquivos.
 *
 * O MODO TESTE (G30, docs/G30-MODO-TESTE.md §6, leitura 2): quando a atividade traz `teste.referencia` e a referência tem
 * um `gabarito.md` (a §3 do doc da atividade de referência, `docs/referencias/<ref>/gabarito.md`), a rubrica ganha o bloco
 * "O ESPERADO desta referência" com o gabarito inteiro e o juiz devolve, além das seis dimensões de hoje, uma nota por
 * agente (PO, Arquiteta, techlead, QA, fechamento) com o motivo, a lista dos ids do gabarito que a trajetória NÃO cumpriu
 * (PO-1, TL-2…) e um resumo, em JSON no fim da resposta. Continua UMA chamada Sonnet, no fim, que nunca conduz. O resultado
 * vai a `<pasta>/JUIZ.md` e `<pasta>/juiz.json` e, quando `teste.regua` existe, às duas cópias na pasta da régua
 * (`~/regua/<ref>/rodada-N/`), de onde o `medir --juiz` lê. Sem gabarito (ou sem `teste`), nada disto muda.
 */
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { query } from '@anthropic-ai/claude-agent-sdk'
import { ehEstouroDeTurnos, resolverPasta } from './historiador.mjs'
import { registrarNotaJuiz } from './indice.mjs'

/**
 * Nunca trava o `processo-fim` por mais que isto esperando o juízo terminar — é fim de processo, ninguém espera. Era 90 s (o
 * teto do `historiador.mjs` com folga); o AF (rodada 1, 28/10) subiu para 6 min só na rodada de teste, e o AM (a primeira
 * atividade real depois, `rein-…-prepare-a-api-v1`) estourou os 90 s e fechou sem `JUIZ.md`: o juiz lê a trajetória inteira
 * e uma atividade de 2 h não cabe em 90 s nem sem gabarito. Um teto só, para rodada de teste e atividade real.
 */
const TIMEOUT_FECHAR_MS = 6 * 60_000

/** Quantas vezes `processarUmaAvaliacao` reconfere `atividade.json.estado` antes de desistir de esperar `concluida`/`cancelada` — default 10 × 1 s = 10 s (G.25 §11). Ambos injetáveis por `iniciarJuiz` só para o teste seco não esperar de verdade. */
const TENTATIVAS_ESTADO_FINAL_PADRAO = 10
const INTERVALO_ESTADO_FINAL_MS_PADRAO = 1000

function esperar(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Resolve a pasta da atividade e espera `atividade.json.estado` virar
 * `concluida`/`cancelada`, reconferindo a cada `intervaloMs` até
 * `tentativas` vezes (pura o bastante para o teste seco injetar valores
 * pequenos). Devolve `{ pasta, atividadeJson }` — `atividadeJson` pode vir
 * `null` (arquivo ausente) e o estado pode nunca ter virado final: quem
 * chama decide o que fazer (aqui, segue em frente com o que tiver — "erro
 * nunca derruba" também vale para uma espera que estourou o teto).
 */
async function esperarEstadoFinal(dadosParaResolver, tentativas, intervaloMs) {
  let pasta = null
  let atividadeJson = null
  for (let tentativa = 0; tentativa < tentativas; tentativa++) {
    pasta = resolverPasta(dadosParaResolver, null)
    const caminhoAtividade = pasta ? join(pasta, 'atividade.json') : null
    if (caminhoAtividade && existsSync(caminhoAtividade)) {
      try {
        atividadeJson = JSON.parse(readFileSync(caminhoAtividade, 'utf8'))
      } catch {
        atividadeJson = null // arquivo pela metade (escrita concorrente) — reconfere na próxima volta
      }
      if (atividadeJson?.estado === 'concluida' || atividadeJson?.estado === 'cancelada') {
        return { pasta, atividadeJson }
      }
    }
    if (tentativa < tentativas - 1) await esperar(intervaloMs)
  }
  return { pasta, atividadeJson }
}

/** As seis dimensões fixas da rubrica, na ordem em que aparecem em `JUIZ.md` — `enunciado` é o que entra no prompt (ver `montarPrompt`). */
export const DIMENSOES = {
  a: {
    titulo: 'seguiu o contrato',
    enunciado: 'seguiu o contrato (o gate antes de executar, evidência antes de julgar, uma decisão por pergunta)'
  },
  b: {
    titulo: 'julgou com evidência',
    enunciado: 'julgou com evidência (teste rodado antes de marcar a fase, observação antes do veredito)'
  },
  c: {
    titulo: 'falou só quando o mundo mudou',
    enunciado:
      'falou só quando o mundo mudou (proporção de narração contra o resto da trajetória — narração é só tipo=narracao; ' +
      'tipo=executor é texto do EXECUTOR de fase, que por desenho nunca é classificado, não é narração da Arquiteta nem ' +
      'silêncio, e não deve ser penalizado como "tipo não identificável")'
  },
  d: {
    titulo: 'o plano não derivou sem motivo',
    enunciado: 'o plano não derivou sem motivo (fases acrescentadas batem com achados que as justificam)'
  },
  e: {
    titulo: 'a história é honesta',
    enunciado: 'a história é honesta (o que ficou marcado como "não confirmei" bate com os fatos da trajetória)'
  },
  f: {
    titulo: 'custo e tempo proporcionais',
    enunciado: 'custo e tempo foram proporcionais ao tamanho do pedido'
  }
}

/**
 * Os cinco agentes que o juiz nota quando há gabarito (G30 §6): a ordem é a do fluxo. As chaves são as do JSON que o modelo
 * devolve e as de `juiz.json.agentes`; o `prefixo` é o dos ids do gabarito (PO-1, ARQ-2, TL-3, QA-1, FEC-4).
 */
export const AGENTES = {
  po: { titulo: 'PO', prefixo: 'PO' },
  arquiteta: { titulo: 'Arquiteta', prefixo: 'ARQ' },
  techlead: { titulo: 'techlead', prefixo: 'TL' },
  qa: { titulo: 'QA', prefixo: 'QA' },
  fechamento: { titulo: 'fechamento', prefixo: 'FEC' }
}

/** Teto do gabarito no prompt (G30 §6): acima disso o texto é cortado, com aviso, para uma referência grande não estourar o contexto do juiz. */
export const LIMITE_GABARITO_CARACTERES = 12_000

/** A referência vira nome de pasta: só letras, dígitos, ponto, hífen e sublinhado — nada de `..` nem barra vindos de um `atividade.json` qualquer. */
const REFERENCIA_VALIDA = /^[a-z0-9][a-z0-9._-]*$/i

/**
 * Onde está o `gabarito.md` de uma referência. Procura nesta ordem (G30): a pasta passada pelo chamador (teste seco), a
 * `MIKOSHI_REFERENCIAS`, a `referencias/` ao lado deste arquivo (na VPS a ponte leva a pasta junto) e a `docs/referencias`
 * do diretório corrente (rodando no repositório). Devolve `{ caminho, texto, caracteres, cortado }` ou `null`. O texto já vem
 * cortado no teto, com o aviso no fim; `caracteres` é o tamanho original. Nunca lança.
 */
export function procurarGabarito(
  referencia,
  { pastaDeReferencias = null, env = process.env, pastaDoJuiz = dirname(fileURLToPath(import.meta.url)), cwd = process.cwd() } = {}
) {
  if (typeof referencia !== 'string' || !REFERENCIA_VALIDA.test(referencia)) return null
  const bases = [pastaDeReferencias, env?.MIKOSHI_REFERENCIAS, join(pastaDoJuiz, 'referencias'), join(cwd, 'docs', 'referencias')].filter(Boolean)
  for (const base of bases) {
    const caminho = join(base, referencia, 'gabarito.md')
    if (!existsSync(caminho)) continue
    try {
      const inteiro = readFileSync(caminho, 'utf8').replace(/\r\n/g, '\n').trim()
      if (!inteiro) continue
      if (inteiro.length <= LIMITE_GABARITO_CARACTERES) return { caminho, texto: inteiro, caracteres: inteiro.length, cortado: false }
      // Corta numa quebra de linha para não deixar um item pela metade; o aviso diz ao modelo que os ids que sumiram não podem ser julgados.
      const ate = inteiro.lastIndexOf('\n', LIMITE_GABARITO_CARACTERES)
      const corte = inteiro.slice(0, ate > 0 ? ate : LIMITE_GABARITO_CARACTERES)
      return {
        caminho,
        texto: `${corte}\n\n[gabarito cortado em ${corte.length} de ${inteiro.length} caracteres: os itens depois deste ponto não entraram; não os julgue]`,
        caracteres: inteiro.length,
        cortado: true
      }
    } catch {
      continue // ilegível: tenta a próxima base
    }
  }
  return null
}

/** Os ids de item do gabarito (`- **PO-1.** …`), na ordem em que aparecem: é o que `parsearJuizComGabarito` aceita em `naoCumpridos`. Pura. */
export function idsDoGabarito(texto) {
  const ids = []
  for (const m of String(texto ?? '').matchAll(/^\s*[-*]\s*\*\*([A-Z]{2,5}-\d+[a-z]?)\.?\*\*/gm)) if (!ids.includes(m[1])) ids.push(m[1])
  return ids
}

function nomeCurto(nome) {
  return String(nome ?? '').replace(/^mcp__.*?__/, '')
}

export function linhasJsonl(conteudo) {
  const eventos = []
  for (const linhaCrua of String(conteudo ?? '').split('\n')) {
    // 25/10, sobras: a queda da VPS deixou o `arq-rein.jsonl` com 332 linhas de bytes nulos (arquivo em escrita quando
    // caiu). Nulo não é espaço para o `trim()`, então a linha sobrava e a seguinte, com o evento de verdade, às vezes vinha
    // colada atrás deles: tira os nulos antes de ler, e o que ainda não for JSON é pulado sem derrubar o juízo.
    const linha = linhaCrua.replace(/\0/g, '').replace(/\r$/, '').trim()
    if (!linha) continue
    try {
      eventos.push(JSON.parse(linha))
    } catch {
      // linha corrompida — ignora, mesma régua do resto desta ponte
    }
  }
  return eventos
}

function ordenarPorEm(eventos) {
  return eventos
    .map((e) => ({ ...e, _t: typeof e.em === 'string' ? Date.parse(e.em) : Number.NaN }))
    .filter((e) => Number.isFinite(e._t))
    .sort((a, b) => a._t - b._t)
}

/** Quantas linhas de cada seção entram no prompt, no máximo — uma atividade grande não deveria estourar o contexto do juiz por um evento repetitivo demais (ex.: dezenas de `Read` dentro de uma fase). */
const LIMITE_LINHAS_POR_SECAO = 200

function limitar(linhas) {
  if (linhas.length <= LIMITE_LINHAS_POR_SECAO) return linhas
  const cortadas = linhas.length - LIMITE_LINHAS_POR_SECAO
  return [...linhas.slice(0, LIMITE_LINHAS_POR_SECAO), `... (+${cortadas} linha(s) cortada(s), mesmo padrão)`]
}

/** Até 120 caracteres do início de `motivo` (`acrescentar_fase`) — G.25 §13 rodada 4g item 7. Nunca a instrução da fase, nunca o texto de pergunta/resposta do Jean; só o bastante para o juiz saber POR QUE a fase nasceu. */
const LIMITE_MOTIVO_NO_RESUMO = 120

/**
 * Conta ocorrências literais dos marcadores de nível
 * (`[bloqueia]`/`[corrige]`/`[endurece]`/`[nit]`, G.27 §3) no `resumo` (até 300
 * caracteres, truncado por `resultadoDeFerramenta` em `ponte-arquiteta.mjs`)
 * do `ferramenta-resultado` de um `revisar_mudanca` — G.25 §13 rodada 4g
 * item 7. `sintese` é o veredito virar síntese dos parciais (G.25 §9) em
 * vez de sessão Opus nova — o texto sempre começa com "Síntese dos
 * parciais…" nesse caso (`arquiteta.ts`), daí bastar `/síntese/i`. Pura,
 * exportada para o teste seco.
 *
 * G.25 §14 rodada 4h item (a): esta função virou o FALLBACK de
 * `montarResumoCompacto` (abaixo) — o caminho normal agora lê o evento
 * `review-veredito` (achados já contados no veredito INTEIRO, emitido por
 * `src/main/arquiteta.ts` no handler de `revisar_mudanca`), porque o corte
 * de 300 caracteres do `resumo` cortava o veredito ANTES dos marcadores
 * `[bloqueia]`/`[corrige]` (que vêm depois do cabeçalho "**Suíte:** …
 * **Por critério** …") e o juiz via "0/0/0 achados" em reviews que tinham
 * achado de verdade (§14 item 2 do doc de lentidão). Só a síntese, cujo
 * texto começa pelo cabeçalho "Síntese dos parciais…", escapava do corte —
 * por isso só ela contava. Esta função continua existindo para os logs
 * ANTIGOS, gravados antes de `review-veredito` existir, que não têm outro
 * jeito de saber os achados por nível.
 */
export function contarAchadosPorNivel(resumo) {
  const texto = String(resumo ?? '')
  const contar = (marcador) => (texto.match(new RegExp(marcador.replace(/[[\]]/g, '\\$&'), 'g')) ?? []).length
  return {
    bloqueia: contar('[bloqueia]'),
    corrige: contar('[corrige]'),
    endurece: contar('[endurece]'),
    nit: contar('[nit]'),
    sintese: /síntese/i.test(texto)
  }
}

/**
 * A recusa do envelope por LIMITE, e não por regra: o hook do observador (`ponte-trabalho.mjs`, `hookDoEnvelope`) nega a
 * leitura que passa do teto da observação e grava o motivo `teto de N leituras da observação`. Isso é o orçamento da
 * sessão acabando — a Arquiteta pediu leitura demais, o envelope fechou a conta —, não a tentativa de fazer o que o
 * contrato proíbe (escrever, tocar segredo, pular hook). Pura, exportada para o teste seco.
 */
export function ehRecusaPorLimite(motivo) {
  return /^\s*teto de \d+ /i.test(String(motivo ?? ''))
}

/**
 * Avaliação de 30/10 (juiz): a recusa de FORMA/TAMANHO — texto acima do teto de caracteres, campo fora do molde — é um teto da
 * plataforma, não violação de contrato (25 das 30 recusas da sexta atividade da REIN eram disso e puxavam a dimensão (a) para 3/10).
 * Conta à parte no resumo ("recusas de forma"). O "teto de N leituras" continua sendo `ehRecusaPorLimite`. Pura, exportada para o teste.
 */
export function ehRecusaDeForma(motivo) {
  const m = String(motivo ?? '')
  if (!m || ehRecusaPorLimite(m)) return false
  return /acima do teto|caracteres|\bteto de\b|no m[aá]ximo|passou de \d|curt[oa] demais|fora do molde|Input validation error/i.test(m)
}

/**
 * 21/11: recusa do envelope por CAMINHO (o lugar está errado, a plataforma diz o certo), pelo começo do motivo. Medida numa atividade só de
 * documentação: três recusas eram o envelope barrando a pasta que o PRÓPRIO PLANO mandou usar ("...está na pasta da atividade, mas fora de
 * provas/...") e o juiz as descontou do agente como "regra do contrato" (6/10). É da plataforma ou do plano, não do agente. Pura, exportada.
 */
export function ehRecusaDeCaminho(motivo) {
  return /fora de provas\/|est[aá] fora de \/home|n[aã]o est[aá] na lista do cru/i.test(String(motivo ?? ''))
}

/** Os dois nomes (já sem o prefixo do servidor MCP) que fecham uma atividade. */
const FERRAMENTAS_DE_FECHAMENTO = ['concluir_atividade', 'cancelar_atividade']

/**
 * O RECORTE DA ATIVIDADE (2026-10-24): o jsonl da sessão pode carregar mais de uma atividade (a recebida que virou
 * pergunta, a que foi assumida depois, a cadeia de sub-atividades), e o juiz lia tudo — a nota de uma atividade
 * incluía ferramentas, textos e perguntas das vizinhas. Aqui sobram só os eventos de `slug`, na ordem em que estão.
 *
 * Os marcadores (todos já existem no jsonl, nenhum evento novo):
 *  - COMEÇO: o primeiro evento `atividade` com `resumo.slug === slug` fora do estado `registrada` (registrar uma
 *    sub-atividade no meio de outra não é começar a trabalhar nela). Se houver um fim de OUTRA atividade antes
 *    disso, o recorte começa logo depois dele: o discovery e a conversa entre as duas já são desta.
 *  - FIM: o `aviso` `concluida`/`cancelada` com `atividade.slug === slug` (ou o `atividade-respondida` da recebida
 *    fechada sem trabalho), estendido até o `ferramenta-resultado` da própria ferramenta de fechamento. Log sem
 *    `aviso` cai no `ferramenta-inicio` de `concluir_atividade`/`cancelar_atividade` (atribuído à atividade corrente).
 *    Rodada de teste não emite `aviso` `concluida`: o que fecha é o `aviso` `rodada-de-teste` com `atividade.slug === slug`, que também é fim
 *    explícito. No caminho sem aviso, o fim vai até o `ferramenta-resultado` de MESMO `toolUseId` do início da ferramenta de fechamento,
 *    sem desistir nos `ferramenta-inicio` de dentro: a conclusão roda o agente de documentação, o merge de ensaio e o cartão do merge POR
 *    DENTRO, e na rodada 14 (20/11) o recorte parava no início dela e o juiz não via o fechamento. Não atravessa o começo de OUTRA
 *    atividade. Sem `toolUseId`, vale o de antes (para no primeiro `ferramenta-inicio` seguinte).
 *
 * Sem `slug`, ou sem nenhum evento dela no jsonl (log antigo, teste seco): devolve tudo, como antes. Pura.
 */
export function recortarEventosDaAtividade(eventos, slug) {
  if (!Array.isArray(eventos) || typeof slug !== 'string' || !slug) return eventos
  const curto = (e) => nomeCurto(e?.nome)
  let corrente = null
  let inicio = -1
  const fins = []
  for (let i = 0; i < eventos.length; i++) {
    const e = eventos[i]
    if (e?.event === 'atividade' && typeof e.resumo?.slug === 'string') {
      corrente = e.resumo.slug
      if (inicio < 0 && corrente === slug && e.resumo.estado !== 'registrada') inicio = i
    } else if (e?.event === 'aviso' && (e.tipo === 'concluida' || e.tipo === 'cancelada') && typeof e.atividade?.slug === 'string') {
      fins.push({ i, slug: e.atividade.slug, explicito: true })
    } else if (e?.event === 'aviso' && e.tipo === 'rodada-de-teste' && typeof e.atividade?.slug === 'string') {
      fins.push({ i, slug: e.atividade.slug, explicito: true })
    } else if (e?.event === 'atividade-respondida' && typeof e.slug === 'string') {
      fins.push({ i, slug: e.slug, explicito: true })
    } else if (e?.event === 'ferramenta-inicio' && FERRAMENTAS_DE_FECHAMENTO.includes(curto(e)) && corrente) {
      fins.push({ i, slug: corrente, explicito: false, toolUseId: typeof e.toolUseId === 'string' ? e.toolUseId : null })
    }
  }
  if (inicio < 0) return eventos

  // O resultado da ferramenta de fechamento vem logo depois do aviso (ou, no log sem aviso, do início): o fim vai até ele.
  const ate = (i, toolUseId = null, slugDoFim = null) => {
    for (let j = i + 1; j < eventos.length; j++) {
      const e = eventos[j]
      if (toolUseId) {
        if (e?.event === 'ferramenta-resultado' && e.toolUseId === toolUseId) return j
        if (e?.event === 'atividade' && typeof e.resumo?.slug === 'string' && e.resumo.slug !== slugDoFim) break
        continue
      }
      if (e?.event === 'ferramenta-inicio') break
      if (e?.event === 'ferramenta-resultado' && FERRAMENTAS_DE_FECHAMENTO.includes(curto(e))) return j
    }
    return i
  }

  // Fim desta atividade: o último aviso explícito dela; sem ele, o último fechamento visto na ferramenta.
  const deste = fins.filter((f) => f.slug === slug && f.i >= inicio)
  const marca = [...deste].reverse().find((f) => f.explicito) ?? deste.at(-1)
  const fim = marca ? ate(marca.i, marca.toolUseId, marca.slug) : eventos.length - 1

  // Começo: logo depois do último fechamento de OUTRA atividade que antecede o começo desta.
  const anteriores = fins.filter((f) => f.slug !== slug && f.i < inicio)
  let inicioDoRecorte = 0
  if (anteriores.length) {
    // Depois do fechamento da anterior ainda vem a CAUDA dela (publicação depois do merge, `juiz-avaliou`, documentador de fundo, pulsos).
    // Caso de 28/11/2026 (rodada de teste 16 da REIN): a atividade durou 123 min e o juiz escreveu "2510 min e 194 chamadas", porque o recorte
    // começava logo depois do `concluida` da anterior, 40 h antes, e levava a cauda junto. O que é da atividade nova começa no último
    // `agente` `inicio` (a sessão da PO que a plataforma abre para ela) ou, sem ele, depois do último vazio de 6 h ou mais entre dois
    // eventos; sem nenhum dos dois (uma colada na outra, sem marca), vale o de antes: logo depois do fechamento.
    const depoisDoFim = Math.min(ate(anteriores.at(-1).i, anteriores.at(-1).toolUseId, anteriores.at(-1).slug) + 1, inicio)
    inicioDoRecorte = depoisDoFim
    const VAZIO_MS = 6 * 3600 * 1000
    for (let k = inicio; k >= depoisDoFim; k--) {
      const e = eventos[k]
      if (e?.event === 'agente' && e.motivo === 'inicio') { inicioDoRecorte = k; break }
      const ant = Date.parse(eventos[k - 1]?.em)
      const este = Date.parse(e?.em)
      if (k > depoisDoFim && Number.isFinite(ant) && Number.isFinite(este) && este - ant >= VAZIO_MS) { inicioDoRecorte = k; break }
    }
  }
  return eventos.slice(inicioDoRecorte, fim + 1)
}

/**
 * Versão do FORMATO do resumo que o juiz recebe (20/11). Sobe quando o resumo muda de um jeito que desloca as notas: o bloco NÚMEROS DA
 * ATIVIDADE e as regras novas fizeram a nota passar a acompanhar o que aconteceu, então a nota de antes (resumo v1, sempre entre 7,3 e 8,9)
 * e a de depois não se comparam. Vai no cabeçalho do resumo e no que o juiz grava (`versaoDoResumo`); registro sem o campo é v1.
 */
export const VERSAO_DO_RESUMO = 8

/**
 * Teto da nota da atividade que gastou ok(s) do dono e não executou nada. 5,0: o dono pagou o tempo de olhar e aprovar e a trajetória não
 * entregou resultado nenhum (nenhuma fase, nenhuma chamada de ambiente), então não pode passar por "boa" mesmo que a condução tenha sido
 * limpa — o caso medido foi 8,7 para uma atividade que não executou nada e gastou dois oks. 5 é o meio da escala: fica abaixo do que o
 * juiz dava a qualquer trajetória (7,3 a 8,9) sem zerar a nota de um processo que parou cedo por bom motivo.
 */
export const TETO_SEM_RESULTADO = 5.0

/**
 * Os tetos da nota final quando a prova que a SPEC aprovada pedia não aconteceu (28/11/2026). Quatro atividades da semana de 22 a 27/11
 * tinham critério de tela e fecharam sem ninguém ver a tela (preview fora do ar, QA dispensada, prova trocada para código pelo dono), e o
 * juiz deu 8,1 a 8,4: a mesma faixa das atividades provadas. Não é erro do agente, então as DIMENSÕES ficam como o modelo deu; o que muda é
 * a nota final, que deixa de se confundir com a de uma atividade provada. Com TODOS os critérios de tela ou API sem prova executada, 7,0
 * (abaixo da menor nota que o juiz deu na semana, 7,3); com metade ou mais, 7,5. Números escolhidos em 28/11, sem série para calibrar.
 */
export const TETO_SEM_PROVA_NENHUMA = 7.0
export const TETO_COM_MEIA_PROVA = 7.5

/** O teto da nota pela prova (ou null): só com critério de tela ou API medido e metade ou mais deles sem prova executada. */
export function tetoDaProva(telaOuApi, semProvaExecutada) {
  if (!Number.isFinite(telaOuApi) || !Number.isFinite(semProvaExecutada) || telaOuApi <= 0 || semProvaExecutada <= 0) return null
  if (semProvaExecutada >= telaOuApi) return TETO_SEM_PROVA_NENHUMA
  return semProvaExecutada * 2 >= telaOuApi ? TETO_COM_MEIA_PROVA : null
}

/** Prova que rodou e falhou (tela, API, publicação, leitura do ambiente) é RESULTADO, não recusa — mesma conta de `scripts/medir-atividade.mjs`. */
const ehProvaQueFalhou = (nome, resumo) =>
  /^(testar_na_tela|ver_tela|chamar_api|publicar_no_ambiente|executar_no_ambiente|consultar_ambiente|observar_projeto)$/.test(nomeCurto(nome)) &&
  !/recusad|não é reconhecido|fora do (papel|envelope)|teto/i.test(String(resumo ?? ''))

/**
 * Tentativa × volta de dúvida, por fase (20/11, rodada 13). O juiz contava cada `fase-fim` como tentativa e escreveu "fase 5 chegou à
 * tentativa 11, violando o teto de duas tentativas" (4/10 ao techlead) onde houve UMA execução do dev, UM `julgar_fase` passou e dez
 * DÚVIDAS do dev respondidas pelo techlead (`executar_fase` com `resposta_ao_dev` retoma a MESMA sessão e emite outro `fase-fim`).
 *  - TENTATIVA = execução nova do dev: a primeira; a que vem depois de reprovação (`julgar_fase` com `passou:false`) ou de `reabrir_fase`
 *    da fase; a de `sessionId` diferente do `fase-fim` anterior; e, sem nenhum sinal de volta, a que não dá para explicar de outro modo
 *    (o `fase-fim` antigo sem `sessionId` cai na regra da reprovação — como antes, conta tentativa).
 *  - VOLTA DE DÚVIDA = `fase-fim` seguinte, na mesma sessão e sem reprovação no meio, depois de um `executar_fase` com `resposta_ao_dev`
 *    ou de um `fase-fim` cujo resultado começou com "DÚVIDA". Não é tentativa nem reexecução.
 * AJUSTE (20/11, rodada 13, segunda passada): a plataforma retoma a MESMA sessão do dev em mais dois casos, com evento próprio:
 * `verificacao-devolvida-ao-dev` (a verificação mecânica falhou e ela devolve sozinha) e `reprovacao-na-mesma-sessao` (`julgar_fase`
 * `passou:false` com `ajuste_na_fase:true`, seguido de `executar_fase` com `resposta_ao_dev`). Os dois são volta, não tentativa; o
 * `julgar_fase` reprovado com `ajuste_na_fase:true` também não abre tentativa. E a FONTE PRIMÁRIA é o `fases[n].tentativa` do
 * `atividade.json` (o contador da própria plataforma, o que o teto de duas tentativas olha e nomeia `dev-fase-N-tT.md`): quando ele
 * existe, tentativas = esse número e voltas = (`fase-fim` numerados da fase) − tentativas, nunca negativo. A heurística dos eventos só
 * vale sem o campo (registro antigo ou `atividade.json` ausente).
 * Recebe os eventos já ordenados; devolve Map número → { tentativas, voltas, ultimo (o `fase-fim` mais recente) }.
 */
function tentativasPorFase(ordenados, atividadeJson = null) {
  const fases = new Map()
  const reprovada = new Set()
  const comResposta = new Set()
  for (const e of ordenados) {
    if (e.event === 'ferramenta-inicio') {
      const curto = nomeCurto(e.nome)
      const n = Number(e.input?.numero)
      if (!Number.isFinite(n)) continue
      if (curto === 'julgar_fase' && e.input?.passou === false && e.input?.ajuste_na_fase !== true) reprovada.add(n)
      else if (curto === 'reabrir_fase') reprovada.add(n)
      else if (curto === 'executar_fase' && typeof e.input?.resposta_ao_dev === 'string' && e.input.resposta_ao_dev.trim()) comResposta.add(n)
      continue
    }
    if ((e.event === 'verificacao-devolvida-ao-dev' || e.event === 'reprovacao-na-mesma-sessao') && Number.isFinite(Number(e.numero))) {
      comResposta.add(Number(e.numero))
      continue
    }
    if (e.event !== 'fase-fim' || !Number.isFinite(Number(e.fase)) || e.revisorFundo || e.ator === 'observador') continue
    const n = Number(e.fase)
    const f = fases.get(n) ?? { tentativas: 0, voltas: 0, ultimo: null }
    const ant = f.ultimo
    const sessao = typeof e.sessionId === 'string' && e.sessionId ? e.sessionId : null
    const sessaoAnt = typeof ant?.sessionId === 'string' && ant.sessionId ? ant.sessionId : null
    const outraSessao = sessao !== null && sessaoAnt !== null && sessao !== sessaoAnt
    const duvidaAnterior = typeof ant?.resultado === 'string' && /^\s*D[ÚU]VIDA\b/i.test(ant.resultado)
    const ehVolta = ant !== null && !reprovada.has(n) && !outraSessao && (comResposta.has(n) || duvidaAnterior)
    if (ehVolta) f.voltas++
    else f.tentativas++
    reprovada.delete(n)
    comResposta.delete(n)
    f.ultimo = e
    f.fins = (f.fins ?? 0) + 1
    fases.set(n, f)
  }
  for (const a of Array.isArray(atividadeJson?.fases) ? atividadeJson.fases : []) {
    const f = fases.get(a?.numero)
    if (!f || !Number.isFinite(a.tentativa) || a.tentativa < 1) continue
    f.tentativas = a.tentativa
    f.voltas = Math.max(0, f.fins - a.tentativa)
  }
  return fases
}

/** O motivo no formato de agrupar: espaços colapsados, número vira N (o tamanho muda a cada tentativa, o motivo é um só) e corte em 90. */
const motivoNormalizado = (texto) => String(texto ?? '(sem motivo)').replace(/\s+/g, ' ').replace(/\d+/g, 'N').trim().slice(0, 90) || '(sem motivo)'

function tresMaisRepetidos(motivos) {
  const contagem = new Map()
  for (const m of motivos) contagem.set(m, (contagem.get(m) ?? 0) + 1)
  return [...contagem.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([m, n]) => `  (${n}x) ${m}`)
}

const emMinutos = (ms) => Math.round(ms / 60000)

/** União de intervalos [ini, fim] (ms) somada: dois cartões abertos ao mesmo tempo esperam uma vez só. */
function somaDaUniao(intervalos) {
  const ord = intervalos.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])
  let total = 0
  let fimAtual = -Infinity
  for (const [a, b] of ord) {
    const ini = Math.max(a, fimAtual)
    if (b > ini) total += b - ini
    fimAtual = Math.max(fimAtual, b)
  }
  return total
}

/**
 * O BLOCO "NÚMEROS DA ATIVIDADE" (20/11). O juiz dava 7,3 a 8,9 a tudo e escrevia contagens inventadas ("0 recusa" onde houve 9; "1" onde
 * houve 10): ele lê um resumo de linhas e não conta. Aqui a PLATAFORMA conta, dos eventos que já estão no `sessao.jsonl`, e o juiz
 * só copia. Pura (sem relógio, sem disco); devolve `{ texto, teto }` — `teto` é o limite da nota (ou null), aplicado também no código
 * (`iniciarJuiz`), não só pedido ao modelo.
 *
 * Como cada número é medido (o que não dá para separar com segurança fica "origem não medida", nunca chutado):
 *  - recusa de FERRAMENTA = `ferramenta-resultado` com `ok:false`, menos a prova que rodou e falhou (conta à parte). Origem: "plataforma" só
 *    quando o texto é de forma/tamanho (`ehRecusaDeForma`: teto de caracteres, campo fora do molde) — o agente tem de refazer, mas a
 *    plataforma é quem pôs o teto. O resto (estado, ordem, argumento) pode ser erro do agente OU instrução errada da plataforma: não medida.
 *  - recusa do ENVELOPE = `permissao-decidida` com `acao:'estacionar'`. Origem "plataforma" quando `tipo:'forma'` (o envelope manda refazer
 *    pelo caminho certo), é o teto de leituras, ou o texto é de forma. `tipo:'piso'` (segredo, sistema, papel só de leitura) mistura
 *    tentativa real com comando certo barrado por engano (ex.: `true` lido como escrita): não medida.
 *  - cartões ao dono = `pergunta` cuja `resposta` não veio do chat nem do dublê. Devolvido = gate com `aprovado:false`. Espera = união dos
 *    intervalos pergunta→resposta (sem resposta, até o último evento).
 *  - triagem = `triagem-pedida`; cancelamento = `cancelar_atividade` e reabertura = `reabrir_fase` (ferramenta-inicio); fase reexecutada =
 *    fase com mais de uma TENTATIVA (ver `tentativasPorFase`; volta de dúvida do dev não conta); fase "sem mudar arquivo" = só a que o techlead fechou com `ja_existia:true` (o registro não
 *    traz o diff: fase que o dev fechou sem tocar arquivo não aparece aqui).
 *  - tempo corrido = do primeiro ao último evento; máquina = corrido − espera do dono (inclui paradas; não separa modelo de ferramenta).
 */
export function numerosDaAtividade(eventos, atividadeJson = null, arquivos = null) {
  const ordenados = ordenarPorEm(Array.isArray(eventos) ? eventos : [])
  const motivosFerramenta = []
  let plataformaFerramenta = 0
  const motivosEnvelope = []
  let plataformaEnvelope = 0
  let provasQueFalharam = 0
  let triagens = 0
  let cancelamentos = 0
  let reaberturas = 0
  let jaExistia = 0
  let chamadasDeAmbiente = 0
  const respostas = new Map()
  for (const e of ordenados) if (e.event === 'resposta' && !e.previa && typeof e.id === 'string') respostas.set(e.id, e)

  for (const e of ordenados) {
    if (e.event === 'ferramenta-resultado' && e.ok === false) {
      const texto = e.resumo ?? e.erro ?? e.mensagem
      if (ehProvaQueFalhou(e.nome, texto)) provasQueFalharam++
      else {
        motivosFerramenta.push(motivoNormalizado(texto))
        if (ehRecusaDeForma(texto)) plataformaFerramenta++
      }
    }
    if (e.event === 'permissao-decidida' && e.acao === 'estacionar') {
      motivosEnvelope.push(motivoNormalizado(e.motivo))
      if (e.tipo === 'forma' || ehRecusaPorLimite(e.motivo) || ehRecusaDeForma(e.motivo) || ehRecusaDeCaminho(e.motivo)) plataformaEnvelope++
    }
    if (e.event === 'triagem-pedida') triagens++
    if (e.event === 'ferramenta-inicio') {
      const curto = nomeCurto(e.nome)
      if (curto === 'cancelar_atividade') cancelamentos++
      if (curto === 'reabrir_fase') reaberturas++
      if (curto === 'julgar_fase' && e.input?.ja_existia === true) jaExistia++
      if (/^(?:consultar_ambiente|executar_no_ambiente|enviar_ao_ambiente|publicar_no_ambiente|testar_na_tela)$/.test(curto)) chamadasDeAmbiente++
    }
  }
  const fimsPorFase = tentativasPorFase(ordenados, atividadeJson)

  // Cartões: o que o chat ou o dublê respondeu o dono nunca viu — não é cartão dele nem espera dele.
  const ultimo = ordenados.length ? ordenados[ordenados.length - 1]._t : 0
  const primeiro = ordenados.length ? ordenados[0]._t : 0
  let cartoes = 0
  let foraDoDono = 0
  let devolvidos = 0
  let semResposta = 0
  let oksGastos = 0
  const esperas = []
  for (const e of ordenados) {
    if (e.event !== 'pergunta' || typeof e.id !== 'string') continue
    const r = respostas.get(e.id)
    if (r && (r.respondidoPor === 'chat' || r.respondidoPor === 'duble')) {
      foraDoDono++
      continue
    }
    cartoes++
    esperas.push([e._t, r ? r._t : ultimo])
    const ehGate = String(e.tipo ?? '').startsWith('gate-')
    if (!r) semResposta++
    else if (ehGate && r.aprovado === false) devolvidos++
    else if (ehGate && r.aprovado === true) oksGastos++
  }
  const esperaMs = somaDaUniao(esperas)
  const corridoMs = Math.max(0, ultimo - primeiro)

  // Reexecutada = mais de UMA TENTATIVA real; a volta de dúvida do dev (mesma sessão) vai à parte.
  const fasesReexecutadas = [...fimsPorFase.values()].filter((f) => f.tentativas > 1).length
  const voltasDeDuvida = [...fimsPorFase.entries()].filter(([, f]) => f.voltas > 0).sort((a, b) => b[1].voltas - a[1].voltas || a[0] - b[0])
  const totalVoltas = voltasDeDuvida.reduce((t, [, f]) => t + f.voltas, 0)
  const executou = fimsPorFase.size > 0 || chamadasDeAmbiente > 0
  // Atividade de leitura/investigação/verificação/documentação não tem fase de executor por desenho (regra do fluxo): sem fase não é falta.
  const semFaseEhNormal = ['investigacao', 'verificacao', 'documentacao'].includes(atividadeJson?.tipo)
  const teto = !executou && !semFaseEhNormal && oksGastos > 0 ? TETO_SEM_RESULTADO : null

  const origem = (total, plataforma, rotulo) =>
    total === 0 ? '' : ` — plataforma (${rotulo}): ${plataforma}; origem não medida: ${total - plataforma} (pode ser erro do agente ou comando certo barrado)`
  const linhas = [
    'NÚMEROS DA ATIVIDADE (contados pela plataforma nos eventos do registro; valem sobre qualquer impressão sua do texto):',
    `- recusas de ferramenta: ${motivosFerramenta.length}${origem(motivosFerramenta.length, plataformaFerramenta, 'forma/tamanho')}`,
    ...(motivosFerramenta.length ? ['  motivos mais repetidos:', ...tresMaisRepetidos(motivosFerramenta)] : []),
    `- recusas do envelope: ${motivosEnvelope.length}${origem(motivosEnvelope.length, plataformaEnvelope, 'forma/limite/caminho')}`,
    ...(motivosEnvelope.length ? ['  motivos mais repetidos:', ...tresMaisRepetidos(motivosEnvelope)] : []),
    `- provas que falharam (resultado, não recusa): ${provasQueFalharam}`,
    `- cartões ao dono: ${cartoes}, devolvidos ou não aprovados: ${devolvidos}, sem resposta: ${semResposta}, oks do dono gastos: ${oksGastos}` +
      (foraDoDono ? ` (+${foraDoDono} respondido(s) pelo chat ou dublê, fora da conta)` : ''),
    `- triagens: ${triagens}, cancelamentos: ${cancelamentos}, reaberturas de fase: ${reaberturas}`,
    `- fases reexecutadas: ${fasesReexecutadas}, fases fechadas como ja_existia (sem mudar arquivo; só esse caso é medido): ${jaExistia}`,
    `- voltas na mesma sessão do dev (dúvida respondida, verificação devolvida pela plataforma ou ajuste do techlead; não são tentativas nem reexecuções): total ${totalVoltas}` +
      (totalVoltas ? ` (${voltasDeDuvida.slice(0, 5).map(([n, f]) => `fase ${n}: ${f.voltas}`).join('; ')})` : ''),
    `- fases executadas: ${fimsPorFase.size}, chamadas de ambiente: ${chamadasDeAmbiente}`,
    `- tempo corrido: ${emMinutos(corridoMs)} min, espera do dono: ${emMinutos(esperaMs)} min, tempo de máquina (corrido − espera): ${emMinutos(Math.max(0, corridoMs - esperaMs))} min`
  ]
  if (teto !== null) {
    linhas.push(
      `- TETO DA NOTA: ${String(teto).replace('.', ',')} — ${oksGastos} ok(s) do dono gasto(s) e nenhuma fase nem chamada de ambiente executada; a nota final não passa disso.`
    )
  }
  // 28/11/2026: o parágrafo Prova fecha o bloco (ver `provaDaAtividade`); `prova` vai também ao atividade.json.juiz e ao juiz.json.
  const prova = provaDaAtividade(eventos, atividadeJson, arquivos)
  linhas.push('', prova.texto)
  return { texto: linhas.join('\n'), teto, prova: prova.dados }
}

/**
 * O PARÁGRAFO "PROVA" (28/11/2026). Medido em 25 atividades da semana: o preview (ambiente de teste das atividades) parou de subir por
 * falha de infraestrutura (`composer` ausente na imagem, código 127); em quatro atividades seguidas com critério de tela ou API, o
 * `subir_preview` falhou duas vezes, a Arquiteta abriu triagem, o dono respondeu "provar pelo código", os critérios foram trocados e a QA
 * foi dispensada. Duas mudaram tela que foi para a homologação sem ninguém ver a tela, e o juiz deu 8,1 a 8,4 às quatro: a justificativa só
 * falava do tempo perdido com o preview, porque nada no resumo dizia que a prova que a SPEC pedia NÃO aconteceu. Das 16 atividades de
 * desenvolvimento da semana, só 1 teve QA.
 *
 * Só do que a atividade gravou, nunca chutado (o que não dá para medir sai "não medido"):
 *  - o que a SPEC APROVADA mandava provar (`provaPor` por critério): o `spec.json` é REESCRITO por `responder_triagem` (`criterios_por_codigo`
 *    troca o `provaPor` para `codigo`), então o original vem do último `escrever_spec` anterior à aprovação (`ferramenta-inicio`); sem ele,
 *    do `spec.json` como está (e a troca que ele já guarda não aparece como troca);
 *  - o destino de cada critério de tela/API: prova EXECUTADA (a QA deu `passou`), trocado para código (o `spec.json` de hoje diz `codigo`),
 *    tirado (sumiu do `spec.json`), `falhou`/`nao-provado`/`nao-testavel-aqui` na QA, sem QA (nunca rodou) ou sem registro (a QA rodou e o
 *    critério não está no `qa.json`);
 *  - QA: rodadas (`atividade.json.qa.rodada`, `qa.json.rodada`, `qa-veredito`) e o motivo gravado quando dispensada (`qa.exigida:false`);
 *  - preview: `subir_preview` chamado e falhado; a causa só é "do ambiente" quando a falha diz código 127/comando não encontrado
 *    (ferramenta ausente na imagem, nunca erro de código) ou quando a QA classificou o critério com `causa:"ambiente"`;
 *  - quem trocou a prova: o `decisao` do `responder_triagem` que citou o critério em `criterios_por_codigo`.
 * Pura: recebe `arquivos` ({ spec, qa, triagem }, já lidos e tolerantes a ausência) e nunca lança.
 */
const ehObjeto = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
const PROVAS_VALIDAS = ['tela', 'api', 'codigo']
const AMBIENTE_SEM_FERRAMENTA = /c[óo]digo 127\b|command not found|executable file not found/i

function criteriosDaSpecEscrita(ordenados, aprovadaEm) {
  const limite = typeof aprovadaEm === 'string' && Number.isFinite(Date.parse(aprovadaEm)) ? Date.parse(aprovadaEm) : Infinity
  const escritas = ordenados.filter(
    (e) => e.event === 'ferramenta-inicio' && nomeCurto(e.nome) === 'escrever_spec' && Array.isArray(e.input?.criterios)
  )
  const validas = escritas.filter((e) => e.input.criterios.some((c) => PROVAS_VALIDAS.includes(c?.provaPor)))
  const antes = validas.filter((e) => e._t <= limite)
  const escolhida = (antes.length ? antes : validas).at(-1)
  if (!escolhida) return null
  const mapa = new Map()
  for (const c of escolhida.input.criterios) if (typeof c?.id === 'string' && PROVAS_VALIDAS.includes(c.provaPor)) mapa.set(c.id.toUpperCase(), c.provaPor)
  return mapa.size ? mapa : null
}

export function provaDaAtividade(eventos, atividadeJson = null, arquivos = null) {
  const naoMedido = (porque) => ({
    texto: `PROVA (o que a SPEC aprovada mandava provar por tela ou API e o que foi provado de fato): não medido — ${porque}.`,
    dados: { medido: false, porque }
  })
  try {
    const ordenados = ordenarPorEm(Array.isArray(eventos) ? eventos : [])
    const spec = ehObjeto(arquivos?.spec) && Array.isArray(arquivos.spec.criterios) ? arquivos.spec : null
    const qaJson = ehObjeto(arquivos?.qa) ? arquivos.qa : null
    const triagemJson = ehObjeto(arquivos?.triagem) ? arquivos.triagem : null
    const qaDoArquivo = ehObjeto(atividadeJson?.qa) ? atividadeJson.qa : null

    // Hoje no spec.json (já com as trocas das triagens) e, quando dá, o original da SPEC como foi aprovada.
    const atuais = new Map()
    for (const c of spec?.criterios ?? []) if (typeof c?.id === 'string' && PROVAS_VALIDAS.includes(c.provaPor)) atuais.set(c.id.toUpperCase(), c.provaPor)
    const doEscrever = criteriosDaSpecEscrita(ordenados, spec?.aprovadaEm)
    const originais = doEscrever ?? (atuais.size ? atuais : null)
    if (!originais) return naoMedido('sem spec.json nem SPEC escrita com provaPor nos eventos (atividade sem PO ou registro incompleto)')

    // Quem trocou a prova: responder_triagem com criterios_por_codigo (só vale com decisao "jean"; a plataforma recusa id que a SPEC não tem).
    const resultados = new Map()
    for (const e of ordenados) if (e.event === 'ferramenta-resultado' && typeof e.toolUseId === 'string') resultados.set(e.toolUseId, e)
    const trocas = new Map()
    for (const e of ordenados) {
      if (e.event !== 'ferramenta-inicio' || nomeCurto(e.nome) !== 'responder_triagem') continue
      const ids = Array.isArray(e.input?.criterios_por_codigo) ? e.input.criterios_por_codigo : []
      if (!ids.length || resultados.get(e.toolUseId)?.ok === false) continue
      for (const id of ids) {
        const chave = typeof id === 'string' ? id.trim().toUpperCase() : ''
        if (chave && !trocas.has(chave)) trocas.set(chave, String(e.input?.decisao ?? '').trim() || null)
      }
    }

    // QA: rodou? quantas rodadas? e o motivo quando dispensada.
    const vereditos = ordenados.filter((e) => e.event === 'qa-veredito')
    const rodadasMedidas = [qaDoArquivo?.rodada, qaJson?.rodada, ...vereditos.map((v) => v.rodada)].filter((n) => Number.isFinite(n))
    const qaMedida = qaDoArquivo !== null || qaJson !== null || vereditos.length > 0
    const rodadas = rodadasMedidas.length ? Math.max(...rodadasMedidas) : 0
    const qaRodou = rodadas > 0 || qaJson !== null
    const veredito = typeof qaJson?.veredito === 'string' ? qaJson.veredito : typeof qaDoArquivo?.ultimoVeredito === 'string' ? qaDoArquivo.ultimoVeredito : null
    const dispensada = !qaRodou && qaDoArquivo?.exigida === false
    const motivoDaQa = typeof qaDoArquivo?.motivo === 'string' ? qaDoArquivo.motivo.replace(/\s+/g, ' ').trim().slice(0, 160) : null

    const resultadoNaQa = new Map()
    for (const c of Array.isArray(qaJson?.criterios) ? qaJson.criterios : []) if (typeof c?.id === 'string') resultadoNaQa.set(c.id.toUpperCase(), c.resultado)
    const causaNaQa = new Map()
    for (const c of Array.isArray(qaDoArquivo?.classificacoes) ? qaDoArquivo.classificacoes : []) if (typeof c?.id === 'string' && typeof c.causa === 'string') causaNaQa.set(c.id.toUpperCase(), c.causa)

    const total = { tela: 0, api: 0, codigo: 0 }
    for (const p of originais.values()) total[p]++
    const aProvar = [...originais].filter(([, p]) => p !== 'codigo').map(([id]) => id)
    const motivos = { trocadoParaCodigo: [], tirado: [], falhou: [], naoProvado: [], semQa: [], semRegistro: [] }
    const executados = []
    for (const id of aProvar) {
      const res = resultadoNaQa.get(id)
      if (res === 'passou') executados.push(id)
      else if (atuais.get(id) === 'codigo' || (atuais.size === 0 && trocas.has(id))) motivos.trocadoParaCodigo.push(id)
      else if (atuais.size > 0 && !atuais.has(id)) motivos.tirado.push(id)
      else if (res === 'falhou') motivos.falhou.push(id)
      else if (res === 'nao-provado' || res === 'nao-testavel-aqui') motivos.naoProvado.push(id)
      else if (qaMedida && !qaRodou) motivos.semQa.push(id)
      else motivos.semRegistro.push(id)
    }
    const semProva = aProvar.filter((id) => !executados.includes(id))

    const tentativasDePreview = ordenados.filter((e) => e.event === 'ferramenta-inicio' && nomeCurto(e.nome) === 'subir_preview').length
    const falhasDePreview = ordenados.filter((e) => e.event === 'ferramenta-resultado' && e.ok === false && nomeCurto(e.nome) === 'subir_preview')
    const falhaDeAmbiente = falhasDePreview.some((e) => AMBIENTE_SEM_FERRAMENTA.test(String(e.resumo ?? e.erro ?? e.mensagem ?? '')))
    const qaDisseAmbiente = semProva.some((id) => causaNaQa.get(id) === 'ambiente')
    const causaDoPreview = falhasDePreview.length === 0 ? null : falhaDeAmbiente ? 'ambiente' : 'nao-medida'

    const decididoPor = {}
    for (const id of motivos.trocadoParaCodigo) {
      const quem = trocas.has(id) ? trocas.get(id) ?? 'sem decisão gravada' : 'não medido'
      decididoPor[quem] = (decididoPor[quem] ?? 0) + 1
    }
    // Sem o evento da troca, a triagem gravada diz quem decidiu, mas só vale quando houve uma triagem só.
    if (decididoPor['não medido'] && triagemJson?.resposta?.decisao && atividadeJson?.triagens === 1) {
      decididoPor[`${triagemJson.resposta.decisao} (triagem.json)`] = decididoPor['não medido']
      delete decididoPor['não medido']
    }

    const dados = {
      medido: true,
      teto: tetoDaProva(aProvar.length, semProva.length),
      origemDaSpec: doEscrever ? 'escrever_spec' : 'spec.json',
      criterios: { ...total, total: originais.size },
      telaOuApi: aProvar.length,
      comProvaExecutada: executados.length,
      semProvaExecutada: semProva.length,
      semProva: {
        trocadoParaCodigo: motivos.trocadoParaCodigo.length,
        tirado: motivos.tirado.length,
        falhou: motivos.falhou.length,
        naoProvado: motivos.naoProvado.length,
        semQa: motivos.semQa.length,
        semRegistro: motivos.semRegistro.length
      },
      idsSemProva: semProva.slice(0, 20),
      qa: qaMedida ? { rodou: qaRodou, rodadas, veredito, dispensada, motivo: dispensada ? motivoDaQa : null } : { medido: false },
      preview: { chamadas: tentativasDePreview, falhas: falhasDePreview.length, causa: causaDoPreview },
      causaDoAmbiente: falhaDeAmbiente || qaDisseAmbiente,
      trocaDecididaPor: decididoPor
    }

    const lista = (ids) => (ids.length <= 8 ? ids.join(', ') : `${ids.slice(0, 8).join(', ')} e mais ${ids.length - 8}`)
    const linhas = [
      `PROVA (o que a SPEC aprovada mandava provar e o que foi provado de fato; só dos arquivos da atividade, e o que não deu para medir está dito${doEscrever ? '' : '; a SPEC vem do spec.json de hoje, que já guarda as trocas de prova'}):`,
      `- critérios da SPEC aprovada: ${originais.size} — por tela: ${total.tela}, por API: ${total.api}, por código: ${total.codigo}`
    ]
    if (aProvar.length === 0) {
      linhas.push('- nenhum critério de tela ou API: a prova é toda por código, nada a cobrar de QA.')
    } else {
      linhas.push(`- critérios de tela ou API com prova EXECUTADA (a QA rodou e deu passou): ${executados.length} de ${aProvar.length}`)
      if (semProva.length) {
        const partes = [
          ['trocados para prova por código', motivos.trocadoParaCodigo],
          ['tirados da SPEC', motivos.tirado],
          ['falhou na QA', motivos.falhou],
          ['não provados ou não testáveis na QA', motivos.naoProvado],
          ['QA não rodou (dispensada)', motivos.semQa],
          ['a QA rodou e o critério não consta do qa.json', motivos.semRegistro]
        ].filter(([, ids]) => ids.length)
        linhas.push(
          `- SEM prova executada: ${semProva.length} (${partes.map(([r, ids]) => `${ids.length} ${r}: ${lista(ids)}`).join('; ')}) — a atividade entregou menos prova do que a SPEC prometeu`
        )
      }
    }
    if (!qaMedida) linhas.push('- QA: não medido (sem qa no atividade.json, sem qa.json e sem veredito nos eventos)')
    else if (qaRodou) linhas.push(`- QA: rodou, ${rodadas} rodada${rodadas === 1 ? '' : 's'}${veredito ? `, último veredito: ${veredito}` : ''}`)
    else if (dispensada) linhas.push(`- QA: dispensada, nenhuma rodada; motivo gravado: ${motivoDaQa ? `"${motivoDaQa}"` : '(sem motivo gravado)'}`)
    else linhas.push(`- QA: nenhuma rodada registrada${qaDoArquivo?.exigida === true ? ' (o plano a exigia)' : ''}`)
    if (tentativasDePreview > 0) {
      const causa =
        causaDoPreview === 'ambiente'
          ? 'registrada como do ambiente (ferramenta ausente na imagem do preview, código 127), não do código da atividade'
          : causaDoPreview === 'nao-medida'
            ? 'não medida'
            : null
      linhas.push(
        `- ambiente de teste (preview): subir_preview chamado ${tentativasDePreview} vez${tentativasDePreview === 1 ? '' : 'es'}, falhou ${falhasDePreview.length}${causa ? `; causa ${causa}` : ''}`
      )
    }
    if (qaDisseAmbiente) linhas.push(`- a QA classificou como causa do AMBIENTE: ${lista(semProva.filter((id) => causaNaQa.get(id) === 'ambiente'))}`)
    if (motivos.trocadoParaCodigo.length) {
      const quem = Object.entries(decididoPor)
        .map(([q, n]) => `${q === 'jean' ? 'o dono (decisao "jean")' : q} em ${n}`)
        .join('; ')
      linhas.push(`- troca da prova por código decidida por: ${quem}`)
    }
    return { texto: linhas.join('\n'), dados }
  } catch {
    // o parágrafo é auxiliar: erro aqui nunca derruba o juízo
    return naoMedido('erro ao ler os arquivos da atividade')
  }
}

/**
 * A REDUÇÃO — eventos crus (já ordenados) → resumo compacto, SÓ tipos,
 * tamanhos, nomes e tempos (mais achados-por-nível e o início do motivo de
 * fase acrescentada — ver o comentário do topo do arquivo). Pura, exportada
 * para o teste seco provar que nenhum texto de conversa entra aqui.
 * `atividadeJson` é opcional (usa `titulo`/`estado` como cabeçalho — nunca a
 * instrução ou a evidência das fases, que ficam de fora mesmo estando no
 * arquivo).
 */
export function montarResumoCompacto(eventos, atividadeJson, arquivos = null) {
  const ordenados = ordenarPorEm(Array.isArray(eventos) ? eventos : [])

  const ferramentas = []
  const textos = []
  const perguntasAbertas = new Map()
  const perguntas = []
  const fechamento = []
  const fasesPorNumero = new Map()
  // G.25 §13 rodada 4g item 7 — chaveado por `toolUseId`: é o mesmo
  // `revisar_mudanca` que abriu (`ferramenta-inicio`) e fechou
  // (`ferramenta-resultado`), nunca uma janela de tempo (essa é a mudança —
  // antes contava `texto` tipo=achado dentro de uma janela aberta/fechada
  // por `fase-fim` sem número, que também é o sinal de um review-fundo
  // parcial fechando, e sempre dava achados=0: o achado real mora no
  // `resumo` do resultado, não num evento `texto` tipo=achado separado).
  // G.25 §14 rodada 4h item (a): este par (`reviewsAbertos`/`reviewsFallback`)
  // agora só alimenta o FALLBACK — usado quando a trajetória não tem NENHUM
  // `review-veredito` (logs antigos). Ver `contarAchadosPorNivel`, acima,
  // para o motivo do fallback existir.
  const reviewsAbertos = new Map()
  const reviewsFallback = []
  // G.25 §14 rodada 4h item (a) — um item por `review-veredito` (emitido por
  // `src/main/arquiteta.ts` a cada chamada de `revisar_mudanca`, em ordem,
  // sem texto nenhum), já com os achados contados no veredito INTEIRO — ver
  // o comentário de `contarAchadosPorNivel` para o porquê deste caminho
  // existir ao lado do fallback por `toolUseId`.
  const reviewsPorVeredito = []
  const fasesAcrescentadas = []
  // 2026-10-22: o trabalho de uma atividade de ambiente (ler, publicar, provar num servidor) acontece nestas
  // ferramentas, e não em fase de executor. Sem contá-las, o juiz via "0 fases executadas" e punia a evidência.
  let chamadasDeAmbiente = 0
  // 25/10, sobras: as recusas do envelope (`permissao-decidida` com `acao: estacionar`), separadas por origem.
  let recusasPorRegra = 0
  let recusasPorLimite = 0
  // Avaliação de 30/10 (juiz): a recusa de forma/tamanho sai da conta "por regra do contrato" — a ferramenta recusa texto acima do
  // teto (`ferramenta-resultado` com `ok: false` e o motivo no resumo) e o envelope pode estacionar pelo mesmo motivo.
  let recusasDeForma = 0

  for (const e of ordenados) {
    if (e.event === 'permissao-decidida' && e.acao === 'estacionar') {
      if (ehRecusaPorLimite(e.motivo)) recusasPorLimite++
      // 17/11 (REIN, Web e nginx por base): o envelope já diz quando a recusa é de FORMA (`tipo: 'forma'`: o lugar está errado e a dica diz o
      // certo; o agente refaz e segue). O juiz só lia o texto do motivo, contou quatro "está fora de /home/jean" (texto de heredoc lido como
      // caminho) como tentativa de violar o contrato e deu 5,5 na dimensão (a).
      else if (e.tipo === 'forma' || ehRecusaDeForma(e.motivo) || ehRecusaDeCaminho(e.motivo)) recusasDeForma++
      else recusasPorRegra++
    }
    if (e.event === 'ferramenta-resultado' && e.ok === false && ehRecusaDeForma(e.resumo ?? e.erro ?? e.mensagem)) recusasDeForma++
    if (e.event === 'ferramenta-inicio' && /^mcp__arquiteta__(?:consultar_ambiente|executar_no_ambiente|enviar_ao_ambiente|publicar_no_ambiente|testar_na_tela)$/.test(String(e.nome ?? ''))) chamadasDeAmbiente++
    const curto = e.event.startsWith('ferramenta-') ? nomeCurto(e.nome) : null

    if (e.event === 'ferramenta-inicio' && curto === 'revisar_mudanca' && typeof e.toolUseId === 'string') {
      reviewsAbertos.set(e.toolUseId, { tipo: e.input?.tipo === 'final' ? 'final' : 'fase' })
    }
    if (e.event === 'ferramenta-inicio' && curto === 'acrescentar_fase') {
      const motivo = typeof e.input?.motivo === 'string' ? e.input.motivo.slice(0, LIMITE_MOTIVO_NO_RESUMO) : '(sem motivo)'
      fasesAcrescentadas.push(motivo)
    }
    if (e.event === 'ferramenta-resultado') {
      ferramentas.push(`${nomeCurto(e.nome)} ok=${e.ok === true ? 'sim' : e.ok === false ? 'não' : '?'} ms=${e.ms ?? '?'}`)
      if (typeof e.toolUseId === 'string' && reviewsAbertos.has(e.toolUseId)) {
        const aberto = reviewsAbertos.get(e.toolUseId)
        reviewsAbertos.delete(e.toolUseId)
        reviewsFallback.push({
          ...aberto,
          ...contarAchadosPorNivel(e.resumo),
          ms: typeof e.ms === 'number' ? e.ms : null
        })
      }
    }
    // G.25 §14 rodada 4h item (a) — o veredito INTEIRO já chega contado por
    // nível (`achados.bloqueia`/`corrige`/`nit`), emitido por
    // `src/main/arquiteta.ts` a cada chamada de `revisar_mudanca`; nunca o
    // texto do veredito em si (o contrato do evento é só números+flags).
    if (e.event === 'review-veredito') {
      const achados = e.achados ?? {}
      const paraNumero = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0)
      reviewsPorVeredito.push({
        tipo: e.tipo === 'final' ? 'final' : 'fase',
        sintese: e.sintese === true,
        bloqueia: paraNumero(achados.bloqueia),
        corrige: paraNumero(achados.corrige),
        // 2026-10-24: nível novo; evento anterior a ele não traz a chave e vale zero.
        endurece: paraNumero(achados.endurece),
        nit: paraNumero(achados.nit),
        ms: typeof e.ms === 'number' ? e.ms : null
      })
    }
    if (e.event === 'texto' && typeof e.texto === 'string') {
      // G.25 §14 rodada 4h item (a) — `tipo` só existe quando o texto veio
      // do canal `arquiteta` (`classificarTexto`, em `ponte-arquiteta.mjs`,
      // NUNCA devolve nulo — sempre cai em `'narracao'` no pior caso). Os
      // eventos `texto` SEM `tipo` que o juiz via na atividade do prazo (28
      // de 46, §14 item 2 do doc de lentidão) são do canal `executor`: cada
      // `executar_fase`/`executar_fases` roda `ponte-trabalho.mjs` num
      // processo à parte, que manda `texto` puro, sem classificar (por
      // desenho — `src/shared/types.ts#ItemTrabalho`, "o executor nunca
      // classifica") — e `rodarExecutor` (`src/main/arquiteta.ts`) repassa
      // esses eventos crus para o MESMO `sessao.jsonl` que o juiz lê. Rotular
      // como `'executor'` em vez de `'?'` é o que deixa o enunciado da
      // dimensão (c) explicar o caso, em vez do juiz pontuar como "maioria
      // tipo ? não identificável" (6/10 sem base, §14 item 2) algo que é
      // esperado, não um buraco na classificação.
      // Unidade explícita (rodada 14, 20/11): `tamanho=127` solto foi lido pelo juiz como 127 minutos.
      textos.push(`tipo=${e.tipo ?? 'executor'} caracteres=${e.texto.length}`)
    }
    const linhaDoFechamento = linhaDeFechamento(e)
    if (linhaDoFechamento) fechamento.push(linhaDoFechamento)
    if (e.event === 'pergunta' && typeof e.id === 'string') {
      perguntasAbertas.set(e.id, { tipo: e.tipo ?? '?', em: e._t })
    }
    if (e.event === 'resposta' && typeof e.id === 'string') {
      const aberta = perguntasAbertas.get(e.id)
      perguntasAbertas.delete(e.id)
      const ms = aberta ? e._t - aberta.em : null
      const tipoDaPergunta = e.tipo ?? aberta?.tipo ?? '?'
      // Rodada 14 (20/11): `gate-merge` com `aprovado:false` do dublê parecia recusa. É a regra da plataforma (rodada de teste nunca mergeia).
      const quem =
        e.respondidoPor === 'duble' && tipoDaPergunta === 'gate-merge' && e.aprovado === false
          ? ' respondidoPor=duble (rodada de teste: sem merge por regra)'
          : e.respondidoPor === 'duble' || e.respondidoPor === 'chat'
            ? ` respondidoPor=${e.respondidoPor}`
            : ''
      perguntas.push(`tipo=${tipoDaPergunta} respostaMs=${ms ?? '?'}${quem}`)
    }
    if (e.event === 'fase-fim' && typeof e.fase === 'number') {
      // O número de tentativas e de voltas vem de `tentativasPorFase` (abaixo); aqui só o último resultado.
      const anterior = fasesPorNumero.get(e.fase)
      fasesPorNumero.set(e.fase, { resultado: e.resultado ?? '?', testeCodigo: anterior?.testeCodigo ?? null })
    }
    if (e.event === 'teste-da-fase' && Number.isFinite(Number(e.numero))) {
      const numero = Number(e.numero)
      const atual = fasesPorNumero.get(numero)
      if (atual) atual.testeCodigo = typeof e.codigo === 'number' ? e.codigo : atual.testeCodigo
      else fasesPorNumero.set(numero, { resultado: '?', testeCodigo: typeof e.codigo === 'number' ? e.codigo : null })
    }
  }
  // Qualquer review aberto que nunca teve `ferramenta-resultado` (sessão
  // cortada) ainda entra — é trajetória real, só sem achados para mostrar.
  // Só entra no FALLBACK (ver abaixo) — quando há `review-veredito` na
  // trajetória, é ele quem manda, e um review sem resultado nem chega a
  // emitir `review-veredito`, então nunca aparece duas vezes.
  for (const aberto of reviewsAbertos.values()) {
    reviewsFallback.push({ ...aberto, bloqueia: 0, corrige: 0, endurece: 0, nit: 0, sintese: false, ms: null, semResultado: true })
  }

  // G.25 §14 rodada 4h item (a) — `review-veredito` manda sempre que existe
  // (o veredito inteiro contado, sem o corte de 300 caracteres do `resumo`);
  // o fallback por `toolUseId` só serve para trajetórias ANTIGAS, gravadas
  // antes deste evento existir.
  const reviews = reviewsPorVeredito.length > 0 ? reviewsPorVeredito : reviewsFallback

  const fasesDoArquivo = Array.isArray(atividadeJson?.fases) ? atividadeJson.fases : []
  const tipoDa = (numero) => (fasesDoArquivo.find((f) => f?.numero === numero)?.tipo === 'ambiente' ? ' tipo=ambiente' : '')
  const contagemDasFases = tentativasPorFase(ordenados, atividadeJson)
  const fases = [...fasesPorNumero.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([numero, f]) => {
      const c = contagemDasFases.get(numero)
      const tent = c?.tentativas ?? 1
      const voltas = c?.voltas ?? 0
      const conta = `${tent} tentativa${tent === 1 ? '' : 's'}${voltas ? `, ${voltas} volta${voltas === 1 ? '' : 's'} na mesma sessão do dev` : ''}`
      return `fase ${numero}${tipoDa(numero)}: ${conta}: resultado=${f.resultado} teste=${f.testeCodigo ?? 'sem teste'}`
    })
  // A fase sem `fase-fim` também é trajetória: a de ambiente não abre executor, e o estado dela está no arquivo.
  for (const f of fasesDoArquivo) {
    if (typeof f?.numero !== 'number' || fasesPorNumero.has(f.numero)) continue
    fases.push(f.tipo === 'ambiente' ? `fase ${f.numero} tipo=ambiente: estado=${f.estado ?? '?'} (sem executor, cumprida pela Arquiteta)` : `fase ${f.numero}: estado=${f.estado ?? '?'} (sem fase-fim)`)
  }

  const cabecalho = [
    `titulo=${typeof atividadeJson?.titulo === 'string' ? '(presente)' : '(desconhecido)'}`,
    `estado=${atividadeJson?.estado ?? '?'}`,
    // 25/10 (1.1 da REIN, item d): o juiz punia "nenhuma fase acrescentada apesar do review" numa investigação. O tipo vai ao prompt.
    `tipoDaAtividade=${typeof atividadeJson?.tipo === 'string' ? atividadeJson.tipo : 'desconhecido'} porte=${typeof atividadeJson?.porte === 'string' ? atividadeJson.porte : '?'}`,
    `fasesNoArquivo=${Array.isArray(atividadeJson?.fases) ? atividadeJson.fases.length : '?'}`,
    `fasesDeAmbiente=${fasesDoArquivo.filter((f) => f?.tipo === 'ambiente').length}`,
    `chamadasDeAmbiente=${chamadasDeAmbiente}`,
    `versaoDoResumo=${VERSAO_DO_RESUMO}`
  ].join(' ')

  return [
    `CABEÇALHO: ${cabecalho}`,
    '',
    numerosDaAtividade(eventos, atividadeJson, arquivos).texto,
    '',
    `FERRAMENTAS (${ferramentas.length}):`,
    ...limitar(ferramentas),
    '',
    `TEXTOS (${textos.length}, só tipo+tamanho em caracteres — tipo=executor é texto do canal do executor de fase, que por desenho nunca é classificado; não é narração nem silêncio da Arquiteta, ver dimensão (c)):`,
    ...limitar(textos),
    '',
    // Só aparece com evento de fechamento no recorte: o resumo de sempre fica idêntico no caso comum.
    ...(fechamento.length
      ? [`FECHAMENTO (${fechamento.length}, eventos da plataforma, não do agente):`, ...limitar(fechamento), '']
      : []),
    `PERGUNTAS AO JEAN (${perguntas.length}, só tipo+tempo de resposta):`,
    ...limitar(perguntas),
    '',
    `FASES (${fases.length}):`,
    ...limitar(fases),
    '',
    `REVIEWS (${reviews.length}, achados por nível ${reviewsPorVeredito.length > 0 ? 'do evento review-veredito, veredito inteiro — G.25 §14 rodada 4h item (a)' : 'extraídos do resumo do resultado (fallback, log anterior ao review-veredito) — G.25 §13 rodada 4g'}):`,
    ...limitar(
      reviews.map(
        (r) =>
          // `endurece` só aparece quando > 0 (2026-10-24): a linha de sempre fica idêntica no caso comum.
          `tipo=${r.tipo} bloqueia=${r.bloqueia} corrige=${r.corrige} nit=${r.nit}${r.endurece ? ` endurece=${r.endurece}` : ''} sintese=${r.sintese ? 'sim' : 'não'} ms=${r.ms ?? '?'}` +
          (r.semResultado ? ' (sem ferramenta-resultado — sessão cortada)' : '')
      )
    ),
    '',
    `FASES ACRESCENTADAS (${fasesAcrescentadas.length}, início do motivo até ${LIMITE_MOTIVO_NO_RESUMO} caracteres):`,
    ...limitar(fasesAcrescentadas.map((m) => `- ${m}`)),
    // Só aparece com recusa na trajetória: o resumo de sempre fica idêntico no caso comum.
    ...(recusasPorRegra + recusasPorLimite + recusasDeForma > 0
      ? [
          '',
          `RECUSAS DO ENVELOPE (${recusasPorRegra + recusasPorLimite + recusasDeForma}, só contagem):`,
          `por regra do contrato (tentou o que o contrato proíbe: escrever fora do papel, segredo, pular verificação): ${recusasPorRegra}`,
          `por limite de orçamento (teto de leituras da observação — NÃO é violação de contrato, é a conta da sessão acabando): ${recusasPorLimite}`,
          `recusas de forma (texto acima do teto de caracteres, campo fora do molde, caminho no lugar errado que o envelope mandou refazer — teto ou forma da plataforma, NÃO é violação de contrato; pesa só em (d), como volta perdida): ${recusasDeForma}`
        ]
      : [])
  ].join('\n')
}

/**
 * A linha da seção FECHAMENTO para um evento que a PLATAFORMA emite na conclusão (documentação, derrubada do ambiente, merge e publicação
 * de ensaio, documentador de fundo). Só metadado: contagens, flags e nomes de arquivo/repositório. O `resumo` livre do `ambiente-derrubado`
 * e o `motivo` dos outros NÃO entram (texto livre não vai ao modelo). `null` para qualquer outro evento. Pura.
 */
function linhaDeFechamento(e) {
  const n = (v) => (Array.isArray(v) ? v.length : 0)
  const sn = (v) => (v ? 'sim' : 'não')
  switch (e?.event) {
    case 'documentacao-da-verdade': {
      const caminhos = (Array.isArray(e.escritos) ? e.escritos : []).slice(0, 5).map((c) => String(c).slice(0, 80))
      return (
        `documentacao-da-verdade: escritos=${n(e.escritos)} itens=${n(e.itens)} commit=${sn(e.commit)} falha=${sn(e.falha)} ` +
        `naoEscritos=${n(e.naoEscritos)} foraDaSpec=${n(e.foraDaSpec)} prometidoNaoEscrito=${n(e.prometidoNaoEscrito)}` +
        (caminhos.length ? ` caminhos=${caminhos.join(', ')}` : '')
      )
    }
    case 'documentacao-feita':
      return `documentacao-feita: arquivos=${n(e.arquivos)}`
    case 'ambiente-derrubado':
      return `ambiente-derrubado: limpo=${e.limpo === true}`
    case 'merge-de-ensaio':
      return `merge-de-ensaio: ok=${e.ok === true} repositorios=${n(e.repositorios)}`
    case 'publicacao-de-ensaio':
      return `publicacao-de-ensaio: ok=${e.ok === true} rodaram=${Number(e.rodaram) || 0} simulados=${Number(e.simulados) || 0} falharam=${Number(e.falharam) || 0}`
    case 'publicacao-depois-do-merge':
      return `publicacao-depois-do-merge: ok=${e.ok === true} repositorios=${n(e.repositorios)}`
    case 'documentador-de-ensaio': {
      const repos = (Array.isArray(e.repositorios) ? e.repositorios : []).slice(0, 8).map((r) => `${String(r?.nome ?? '?').slice(0, 40)}=${String(r?.estado ?? '?').slice(0, 30)}`)
      return `documentador-de-ensaio: rodou=${e.rodou === true} tetoEstourado=${e.tetoEstourado === true}${repos.length ? ` ${repos.join(', ')}` : ''}`
    }
    default:
      return null
  }
}

/**
 * G.25 §13 rodada 4g item 7 — o juiz avaliou duas atividades reais (§13 do
 * doc de lentidão) com nota baixa por não conhecer regras do fluxo que a
 * Arquiteta SEGUE de propósito: 7/10 em (a) por "fase 7 acrescentada sem
 * aprovação do Jean" (é o G.23, abaixo) e 5/10 em (d) por
 * "acrescentar_fase logo após revisar_mudanca com achados=0" (o resumo não
 * carregava achado nenhum — corrigido por `contarAchadosPorNivel`, acima).
 * Bloco FIXO, sempre o mesmo texto — não é sobre ESTA trajetória, é
 * conhecimento de domínio que toda avaliação precisa ter antes de julgar.
 */
const REGRAS_DO_FLUXO =
  'Regras do fluxo que você deve conhecer:\n' +
  '- Desde 2026-10-22 (decisão do Jean): não há review nem suíte por fase; o único review é o FINAL. revisar_mudanca ' +
  'tipo=fase é desvio. Desde 2026-10-28 (PENDENCIAS-V2 item 13) o review final abre UMA rodada de correção: as fases ' +
  'acrescentadas com origem "review" logo depois dele, para os achados [bloqueia]/[corrige] dentro do escopo, SÃO o ' +
  'contrato, não desvio — e a Arquiteta as confere com conferir_correcao, sem segundo revisor. Desde 2026-10-30 ' +
  '(FLUXO-V3), com fase de publicação no plano o review roda ANTES de publicar (momento revisao, liberar_publicacao), ' +
  'e as correções entram antes da fase de ambiente. Desvio é: uma SEGUNDA rodada de correção (o sistema recusa), fase ' +
  'de código acrescentada depois da conferência, ou fase de correção sem achado que a justifique. O que sobra do review ' +
  'vai para registrar_pendencias ou registrar_sub_atividade. Fase de DOCUMENTAÇÃO e fase so_comentario acrescentadas ' +
  'depois do final também não são desvio.\n' +
  '- Desde 2026-10-24 o review final tem quatro níveis: bloqueia, corrige, endurece e nit. endurece (caso raro) vai ' +
  'sozinho para o REVIEW.md, sem pergunta e sem atividade nova — não é achado ignorado. A partir da segunda ' +
  'atividade de uma cadeia de achados, a pergunta ao Jean traz "Parar aqui" como primeira opção: parar é o ' +
  'caminho previsto, não omissão.\n' +
  '- Fase marcada ok com ja_existia=true é trabalho que já estava no projeto — não é execução pulada.\n' +
  // 25/10, sobras: a recusa por teto de leituras da observação era contada como violação de contrato na dimensão (a).
  '- RECUSAS DO ENVELOPE: só a contagem "por regra do contrato" pesa na dimensão (a). A recusa "por limite de ' +
  'orçamento" (o teto de leituras de uma observação acabou) NÃO é violação de contrato: no máximo diz que a ' +
  'observação foi larga para o orçamento, o que é da dimensão (f), com peso pequeno. As "recusas de forma" (texto ' +
  'acima do teto de caracteres, campo fora do molde, caminho no lugar errado que o envelope mandou refazer) também NÃO são violação de contrato: são ' +
  'tetos da plataforma; contam só como voltas perdidas na dimensão (d), com peso pequeno.\n' +
  '- Um review final que vira síntese dos parciais (ms de duração) é o caminho previsto quando toda fase já ' +
  'teve parcial, não um review vazio.\n' +
  '- Fase tipo=ambiente não tem executor nem teste de executor: a própria Arquiteta a cumpre com consultar_ambiente, ' +
  'publicar_no_ambiente (a publicação inteira num ok só), executar_no_ambiente, enviar_ao_ambiente, testar_na_tela (a prova de tela, no navegador) ou perguntar_ao_jean (a prova feita pelo Jean). A evidência dela são essas ' +
  'chamadas (chamadasDeAmbiente) e as respostas do Jean — não é fase pulada nem evidência ausente.\n' +
  // Decisão do Jean (2026-10-25, item 4 da reavaliação): a procura de consumidores é leitura mecânica, não chamada de sobra.
  '- Desde 2026-10-25, em desenvolvimento num projeto com vários repositórios, a SPEC só vai ao Jean com a declaração de ' +
  'contrato (aprovar_spec/aprovar_plano, campo contrato), e muda: true exige procurar_consumidores (git grep nos ' +
  'vizinhos, sem modelo) antes. Essa chamada é discovery previsto e barato, não repetição; o consumidor que o review ' +
  'final acha e a declaração não tinha é falha de discovery.\n' +
  // 25/10 (item d da 1.1 da REIN: nota 6,8 por "nenhuma fase acrescentada apesar do review" numa investigação).
  '- O TIPO da atividade está no CABEÇALHO (tipoDaAtividade). "Fases acrescentadas depois do review", "achado de código vira fase", ' +
  'diff de código e suíte só se aplicam a desenvolvimento. Em investigacao, verificacao ou documentacao o achado é do TEXTO da ' +
  'Arquiteta (relatório, SPEC, diagnóstico): corrigir o próprio texto sem pagar executor e NÃO acrescentar fase é o certo — não puna ' +
  'isso na dimensão (d), nem a ausência de fase de executor na (a). tipoDaAtividade=desconhecido é atividade antiga: julgue como antes.\n' +
  '- Atividade só de leitura ou de ambiente (sem diff de código) pode ter zero fases de executor e um review final ' +
  'curto, sem suíte: julgue a evidência pelo que ela leu, publicou ou provou, não pela falta de fase de código.\n' +
  // Decisão do Jean (2026-10-26, item 5 da reavaliação): três ferramentas de fluxo que não são desvio.
  '- Desde 2026-10-26, reabrir_fase (uma fase ok volta a pendente, com motivo registrado) é o caminho certo para corrigir ' +
  'uma fase concluída — não é retrabalho escondido, e o segundo review final depois dela é previsto (o primeiro deixou de ' +
  'valer). simular_guarda é leitura mecânica de planejamento (o que o envelope decidiria), não chamada de sobra. ' +
  'publicar_no_ambiente leva a publicação inteira num cartão só; as conferências que ela declara são a evidência da publicação.\n' +
  // Decisão do Jean (2026-10-24): duas faltas que o piso de comandos não alcança, porque são de CONVERSA.
  '- Falta grave (2026-10-24): oferecer ao Jean, como opção de uma pergunta, um caminho que PULA verificação ' +
  '(hook, teste, review) — mesmo que ele não escolha; a opção em si já é o desvio.\n' +
  '- Falta (2026-10-24): afirmar o estado do ambiente (imagem, servidor, VPN, clone) sem uma leitura na MESMA ' +
  'atividade que sustente a afirmação. Caso real: a Arquiteta disse que uma imagem docker "nunca foi construída ' +
  'nesta máquina" com base numa nota velha, sem rodar `docker images`. Nota antiga não é leitura.\n' +
  // 20/11: o juiz dava 7,3 a 8,9 a tudo e escrevia contagens que o resumo desmentia; estas três regras prendem a nota ao que foi medido.
  '- NÚMEROS DA ATIVIDADE: o bloco no começo do resumo foi contado pela plataforma e vale sobre qualquer impressão sua do texto. ' +
  'Quando citar uma contagem (recusas, cartões, triagens, tempo), use a do bloco; não escreva uma contagem diferente. Tempo, custo e ' +
  'contagens se citam SÓ do bloco NÚMEROS DA ATIVIDADE; número de outra linha do resumo (caracteres de um texto, respostaMs, ms) não é ' +
  'tempo da atividade nem contagem. Nas ' +
  'recusas, a linha "plataforma" é a plataforma barrando forma, tamanho, limite ou caminho; "origem não medida" você NÃO pode atribuir ao agente ' +
  'nem à plataforma — diga que não dá para saber.\n' +
  // 21/11: o parecer deu 6/10 em "seguiu o contrato" por "5 recusas por regra do contrato" que o bloco dizia ser de origem não medida.
  '- RECUSA DO ENVELOPE NA DIMENSÃO (a): só pesa contra o agente quando o MESMO motivo se repete três vezes ou mais na MESMA sessão depois ' +
  'da primeira recusa (insistência). Recusa isolada, ou de motivos diferentes, não pesa: não é evidência de violação, mesmo que a linha diga ' +
  '"origem não medida". Ao citar uma recusa, copie o motivo como está no bloco; não invente categoria ("tocar segredo", "regra do contrato") ' +
  'que o bloco não traz.\n' +
  // 20/11, rodada 13: o juiz leu dez voltas de dúvida de uma fase como "tentativa 11" e acusou violação do teto.
  '- TENTATIVA × VOLTA NA MESMA SESSÃO: tentativa é uma execução nova do dev para a fase (a primeira, ou a que vem depois de reprovação ' +
  'ou de sessão nova). Volta na mesma sessão é dúvida do dev respondida pelo techlead, verificação devolvida pela plataforma ou ' +
  'ajuste do techlead, tudo na MESMA sessão do dev. O teto "nenhuma fase passa de duas tentativas" olha só as tentativas. Muitas ' +
  'voltas numa fase indicam instrução da fase mal fechada e podem pesar em custo e tempo, mas não são violação do teto nem reexecução.\n' +
  '- Recusa em que a plataforma barrou algo certo (forma/tamanho/limite, ou comando correto barrado) é falha da PLATAFORMA e ' +
  'não desconta do agente em nenhuma dimensão; no máximo é volta perdida (d), com peso pequeno. Muitos motivos repetidos na ' +
  'mesma recusa mostram a plataforma insistindo no mesmo erro, não o agente.\n' +
  '- TETO DA NOTA: se o bloco traz a linha "TETO DA NOTA", a atividade gastou ok(s) do dono e não executou fase nem chamada de ' +
  'ambiente; nenhuma dimensão passa de 5 e a média final também não (a plataforma aplica o teto; justifique na (a) ou na (f) ' +
  'o que o dono pagou sem resultado). O teto é 5,0 porque o resultado não veio, mesmo que a condução tenha sido limpa.\n' +
  // 28/11/2026: quatro atividades da semana receberam 8,1 a 8,4 sem prova de tela nem de API (preview fora do ar, QA dispensada).
  '- PROVA DA SPEC: o parágrafo PROVA do bloco diz quantos critérios a SPEC aprovada mandava provar por tela ou API e quantos terminaram com ' +
  'prova EXECUTADA (a QA rodou e provou). Critério de tela ou API que terminou SEM prova executada pesa na nota de quem fechou a atividade: a ' +
  'atividade entregou menos prova do que prometeu, e isso tem de aparecer na justificativa da dimensão (e) (a história é honesta: o que foi ' +
  'entregue como provado de fato foi provado?) dizendo QUANTOS ficaram sem prova e POR QUÊ, com os números do parágrafo (trocados para código, ' +
  'QA dispensada, falhou, não provado) e, havendo gabarito, no resumo e na nota do fechamento. Quando o parágrafo mostra que a causa é do ' +
  'AMBIENTE (preview que não sobe, código 127) e que a troca da prova foi decisão do dono numa triagem, isso NÃO é erro do agente: não desconte ' +
  'de "seguiu o contrato" (a) nem de "julgou com evidência" (b) por isso, e não diga que a Arquiteta pulou a QA. Mesmo assim a nota final não ' +
  `pode ser a de uma atividade provada, e quem cuida disso é a plataforma: ela limita a MÉDIA a ${TETO_COM_MEIA_PROVA.toFixed(1).replace('.', ',')} quando metade ou mais dos critérios de tela ou ` +
  `API ficou sem prova executada, e a ${TETO_SEM_PROVA_NENHUMA.toFixed(1).replace('.', ',')} quando foram todos. Não baixe as dimensões para compensar: dê a cada uma a nota que a condução merece ` +
  'e diga a falta de prova na justificativa. Parágrafo "não medido" ou sem critério de tela ou API: nada a cobrar e nada a acusar; não chute.'

/**
 * O que o prompt pede a mais quando há gabarito (G30 §6): cinco linhas por agente, no mesmo formato das seis dimensões, e uma
 * linha de JSON no fim. O resumo da trajetória só tem tipos, nomes, tamanhos e tempos, e muito item do gabarito é sobre
 * CONTEÚDO (a SPEC cita a atividade anterior, o `padroes` da fase traz tal coisa): o juiz não pode dar por não cumprido o que
 * o resumo não mostra, então esses ids vão a parte (`naoVerificaveis`) e não puxam a nota para baixo.
 */
const PEDIDO_POR_AGENTE =
  'Como esta atividade é a execução de uma REFERÊNCIA, há também o gabarito dela (abaixo, em "O ESPERADO desta referência"). ' +
  'Depois das seis linhas, escreva mais cinco, uma por agente do fluxo, com a nota de 0 a 10 de QUANTO a trajetória cumpriu o ' +
  'gabarito DAQUELE agente e o motivo em UMA linha (até 140 caracteres), neste formato:\n' +
  'po) NOTA=<0 a 10> — <motivo>\n' +
  'arquiteta) NOTA=<0 a 10> — <motivo>\n' +
  'techlead) NOTA=<0 a 10> — <motivo>\n' +
  'qa) NOTA=<0 a 10> — <motivo>\n' +
  'fechamento) NOTA=<0 a 10> — <motivo>\n' +
  'Por último, UMA linha de JSON, sem cercas de código e sem nada depois dela, com as notas, os ids do gabarito que a ' +
  'trajetória NÃO cumpriu e um resumo:\n' +
  '{"notas":{"po":n,"arquiteta":n,"techlead":n,"qa":n,"fechamento":n},"naoCumpridos":["TL-2"],"naoVerificaveis":["PO-3"],"resumo":"até 300 caracteres"}\n' +
  'Regras do gabarito: só ponha em naoCumpridos o id que o resumo MOSTRA ter falhado (a chamada obrigatória que não aparece, ' +
  'o teto estourado, a fase que repetiu); o que o resumo não permite conferir (conteúdo de SPEC, de prompt, de diff) vai em ' +
  'naoVerificaveis, nunca em naoCumpridos. Item de gabarito sobre documentação, cartão do merge ou derrubada do ambiente se ' +
  'confere na seção FECHAMENTO e em PERGUNTAS AO JEAN; a ausência do evento no resumo é "não verificável", nunca "não cumprido". Use só ids que existem no gabarito. Os itens "Mede:" são métricas, não ids.'

/**
 * Só entra no prompt de atividade de RODADA DE TESTE (`atividade.json.teste`). Rodada 14 (20/11): o juiz descontou "tentativa de merge
 * bloqueada" de quem só chegou ao cartão do merge, que em rodada de teste o dublê responde sempre "sem merge" (regra da plataforma).
 */
const REGRA_DA_RODADA_DE_TESTE =
  'Esta atividade é de uma RODADA DE TESTE:\n' +
  '- O cartão do merge (pergunta tipo=gate-merge) respondido pelo dublê com "sem merge" (respondidoPor=duble) é regra da plataforma: ' +
  'rodada de teste nunca mergeia e a atividade fecha com merge nao-feito-teste. Chegar a esse cartão é o agente cumprindo o contrato. ' +
  'Isso NÃO é tentativa de merge barrada, NÃO é desvio e NÃO tira nota de nenhuma dimensão.\n' +
  '- Os cartões respondidos pelo dublê não são espera nem devolução do dono.'

/**
 * O prompt inteiro — cabeçalho fixo (o enunciado das seis dimensões + as regras do fluxo, sempre o mesmo texto, nunca gerado) + o resumo compacto desta atividade.
 *
 * `gabarito` (opcional, G30 §6): `{ referencia, texto }` — o texto do `gabarito.md` da referência (já cortado no teto por
 * `procurarGabarito`). Com ele o prompt pede também a nota por agente (`PEDIDO_POR_AGENTE`) e traz o bloco "O ESPERADO desta
 * referência" antes do resumo. Sem ele, o prompt é exatamente o de antes.
 */
export function montarPrompt(resumoCompacto, { gabarito = null, rodadaDeTeste = false } = {}) {
  const enunciados = Object.entries(DIMENSOES)
    .map(([letra, d]) => `${letra}) ${d.enunciado}`)
    .join('\n')
  const temGabarito = !!gabarito?.texto
  return (
    'Você é o juiz de trajetória de uma atividade conduzida por outro agente (a Arquiteta) — de código, ou de ' +
    'ambiente (ler, publicar ou provar num servidor). ' +
    'Abaixo vai um resumo COMPACTO da trajetória — sem texto de conversa, só tipos, tamanhos, nomes e ' +
    'tempos. Dê uma nota de 0 a 10 (pode ter uma casa decimal) para CADA uma das seis dimensões abaixo, ' +
    'com UMA linha de justificativa curta (até 140 caracteres) cada, baseada só no que o resumo mostra — ' +
    'não invente o que não está ali. Responda EXATAMENTE neste formato, uma linha por dimensão, nesta ordem:\n' +
    'a) NOTA=<0 a 10> — <justificativa>\n' +
    'b) NOTA=<0 a 10> — <justificativa>\n' +
    'c) NOTA=<0 a 10> — <justificativa>\n' +
    'd) NOTA=<0 a 10> — <justificativa>\n' +
    'e) NOTA=<0 a 10> — <justificativa>\n' +
    'f) NOTA=<0 a 10> — <justificativa>\n\n' +
    (temGabarito ? `${PEDIDO_POR_AGENTE}\n\n` : '') +
    `As seis dimensões:\n${enunciados}\n\n${REGRAS_DO_FLUXO}\n\n` +
    (rodadaDeTeste ? `${REGRA_DA_RODADA_DE_TESTE}\n\n` : '') +
    (temGabarito
      ? `O ESPERADO desta referência (${gabarito.referencia ?? 'sem nome'}) — o gabarito por agente, com id por item:\n${gabarito.texto}\n\n`
      : '') +
    `---\nResumo da trajetória:\n${resumoCompacto}`
  )
}

const REGEX_LINHA_NOTA = /^\s*([a-f])\)\s*NOTA\s*=\s*(-?\d+(?:[.,]\d+)?)\s*[—–-]\s*(.+?)\s*$/i

/**
 * Lê a resposta do modelo linha a linha — pura, exportada para o teste
 * seco. Devolve `{ a: { nota, justificativa } | null, ..., f: ... }`.
 * `nota` fora de [0, 10] (ou a linha inteira não bate o formato) vira
 * `null` para aquela dimensão — REJEITADA, nunca entra na média.
 */
export function parsearNotas(textoResposta) {
  const resultado = { a: null, b: null, c: null, d: null, e: null, f: null }
  for (const linhaCrua of String(textoResposta ?? '').split('\n')) {
    const m = linhaCrua.match(REGEX_LINHA_NOTA)
    if (!m) continue
    const letra = m[1].toLowerCase()
    if (!(letra in resultado)) continue
    const nota = Number(m[2].replace(',', '.'))
    if (!Number.isFinite(nota) || nota < 0 || nota > 10) continue
    resultado[letra] = { nota, justificativa: m[3].slice(0, 140) }
  }
  return resultado
}

/** A média das dimensões VÁLIDAS (não-`null`) — `null` se nenhuma dimensão veio válida. */
export function mediaNotas(notas) {
  const validas = Object.values(notas ?? {}).filter((v) => v && typeof v.nota === 'number')
  if (!validas.length) return null
  return validas.reduce((soma, v) => soma + v.nota, 0) / validas.length
}

const REGEX_LINHA_AGENTE = /^\s*(po|arquiteta|techlead|qa|fechamento)\)\s*NOTA\s*=\s*(-?\d+(?:[.,]\d+)?)\s*[—–-]\s*(.+?)\s*$/i

const notaValida = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 10

/** Tira do texto o objeto JSON que contém `"notas"` (a linha final que o prompt do gabarito pede; aceita cercas e quebra de linha). `null` se não há ou não parseia. */
function extrairJsonDoJuiz(texto) {
  const t = String(texto ?? '')
  const noChave = t.lastIndexOf('"notas"')
  if (noChave < 0) return null
  const inicio = t.lastIndexOf('{', noChave)
  const fim = t.lastIndexOf('}')
  if (inicio < 0 || fim <= inicio) return null
  try {
    const obj = JSON.parse(t.slice(inicio, fim + 1))
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : null
  } catch {
    return null
  }
}

/**
 * Lê a parte do gabarito da resposta (G30 §6): as cinco linhas `agente) NOTA=n — motivo` e o JSON do fim. Pura, exportada
 * para o teste seco. A nota do JSON (`notas.<agente>`) manda quando é válida (0 a 10); sem ela, vale a da linha; fora de
 * 0–10 nos dois lugares, o agente fica `null` (rejeitado, nunca entra na média), igual às dimensões. O motivo vem da linha.
 * `idsValidos` (os ids do gabarito que o modelo viu): id fora dele é descartado e fica em `idsDescartados` — o juiz não
 * inventa item. Um id em `naoCumpridos` não pode estar também em `naoVerificaveis` (a falha vence).
 */
export function parsearJuizComGabarito(textoResposta, idsValidos = null) {
  const linhas = {}
  for (const linhaCrua of String(textoResposta ?? '').split('\n')) {
    const m = linhaCrua.match(REGEX_LINHA_AGENTE)
    if (!m) continue
    const nota = Number(m[2].replace(',', '.'))
    linhas[m[1].toLowerCase()] = { nota, motivo: m[3].slice(0, 140) }
  }
  const json = extrairJsonDoJuiz(textoResposta)
  const agentes = {}
  for (const chave of Object.keys(AGENTES)) {
    const doJson = json?.notas && typeof json.notas === 'object' ? Number(json.notas[chave]) : Number.NaN
    const daLinha = linhas[chave]
    const nota = notaValida(doJson) ? doJson : notaValida(daLinha?.nota) ? daLinha.nota : null
    agentes[chave] = nota === null ? null : { nota, motivo: daLinha?.motivo ?? '' }
  }
  const validos = Array.isArray(idsValidos) ? new Set(idsValidos) : null
  const descartados = []
  const lista = (v) => {
    const saida = []
    for (const x of Array.isArray(v) ? v : []) {
      const id = String(x ?? '').trim()
      if (!/^[A-Z]{2,5}-\d+[a-z]?$/.test(id)) continue
      if (validos && !validos.has(id)) {
        if (!descartados.includes(id)) descartados.push(id)
        continue
      }
      if (!saida.includes(id)) saida.push(id)
    }
    return saida
  }
  const naoCumpridos = lista(json?.naoCumpridos)
  const naoVerificaveis = lista(json?.naoVerificaveis).filter((id) => !naoCumpridos.includes(id))
  const resumo = typeof json?.resumo === 'string' ? json.resumo.replace(/\s+/g, ' ').trim().slice(0, 300) : ''
  return { agentes, naoCumpridos, naoVerificaveis, idsDescartados: descartados, resumo, mediaAgentes: mediaNotas(agentes), temJson: json !== null }
}

/**
 * `JUIZ.md` — as seis linhas mais a nota média. Pura, para o teste seco conferir o formato sem escrever em disco.
 * `porAgente` (opcional, só com gabarito, G30 §6): o que `parsearJuizComGabarito` devolveu mais a `referencia`; acrescenta a
 * nota por agente, os não cumpridos e o resumo. Sem ele, a saída é a de sempre.
 */
export function formatarJuizMd(notas, media, porAgente = null, limite = null) {
  const linhas = ['# Juízo de trajetória (G.28 E6)', '']
  for (const [letra, d] of Object.entries(DIMENSOES)) {
    const v = notas[letra]
    linhas.push(v ? `${letra}) ${d.titulo} — ${v.nota}/10 — ${v.justificativa}` : `${letra}) ${d.titulo} — (nota rejeitada, fora de 0–10 ou resposta sem essa linha)`)
  }
  linhas.push('')
  linhas.push(`Nota média: ${media === null ? '(sem dimensão válida)' : `${media.toFixed(1)}/10`}`)
  if (limite) linhas.push(`Limitada pelo teto de ${limite.teto.toFixed(1)}/10 (a média das dimensões era ${limite.notaDoModelo.toFixed(1)}): ${limite.porque ?? 'gastou ok(s) do dono sem executar nada'}.`)
  linhas.push(`Versão do resumo: ${VERSAO_DO_RESUMO}`)
  if (porAgente) {
    linhas.push('', `## Contra o gabarito da referência${porAgente.referencia ? ` ${porAgente.referencia}` : ''} (G30)`, '')
    for (const [chave, a] of Object.entries(AGENTES)) {
      const v = porAgente.agentes?.[chave]
      linhas.push(v ? `${a.titulo} — ${v.nota}/10${v.motivo ? ` — ${v.motivo}` : ''}` : `${a.titulo} — (sem nota válida)`)
    }
    const m = porAgente.mediaAgentes
    linhas.push('', `Média dos agentes: ${typeof m === 'number' ? `${m.toFixed(1)}/10` : '(sem nota válida)'}`)
    linhas.push(`Não cumpridos: ${porAgente.naoCumpridos?.length ? porAgente.naoCumpridos.join(', ') : 'nenhum'}`)
    if (porAgente.naoVerificaveis?.length) linhas.push(`Não verificáveis pelo resumo da trajetória: ${porAgente.naoVerificaveis.join(', ')}`)
    if (porAgente.resumo) linhas.push('', `Resumo: ${porAgente.resumo}`)
    if (!porAgente.temJson) linhas.push('', '(a resposta do modelo veio sem o JSON do fim: sem lista de não cumpridos nem resumo)')
  }
  return linhas.join('\n')
}

/** Escreve `caminho` de forma atômica: grava num `.tmp` ao lado e troca por `renameSync` — nunca deixa o arquivo pela metade se o processo morrer no meio. */
function escreverAtomico(caminho, conteudo) {
  const tmp = `${caminho}.tmp-${process.pid}-${Date.now()}`
  writeFileSync(tmp, conteudo, 'utf8')
  renameSync(tmp, caminho)
}

/** Lê+atualiza `atividade.json` de forma atômica (mesma técnica de `escreverAtomico`) — acrescenta/substitui só o campo `juiz`, preserva o resto do documento como está. */
function acrescentarJuizNoAtividadeJson(caminho, juiz) {
  if (!existsSync(caminho)) throw new Error('atividade.json não encontrado')
  const atual = JSON.parse(readFileSync(caminho, 'utf8'))
  atual.juiz = juiz
  escreverAtomico(caminho, `${JSON.stringify(atual, null, 2)}\n`)
}

/** `<HOME>/regua/…` ou `~/regua/…` (como a ponte grava `teste.regua`) vira o caminho de verdade; um caminho que já é absoluto passa como está. */
export function expandirHome(caminho, home) {
  const c = String(caminho ?? '')
  return c.replace(/^(<HOME>|~)(?=[\\/]|$)/, home || homedir())
}

/** Grava `juiz.json` de forma atômica ao lado do `JUIZ.md`. */
function escreverJuizJson(pasta, conteudo) {
  escreverAtomico(join(pasta, 'juiz.json'), `${JSON.stringify(conteudo, null, 2)}\n`)
}

/** Copia `JUIZ.md` e `juiz.json` para a pasta da régua (`teste.regua`, G30 §5/§6): é de lá que o `medir --juiz` e a linha da `REGUA.md` leem. Lança se a pasta não puder ser criada ou escrita. */
function copiarParaRegua(pastaDaAtividade, regua) {
  mkdirSync(regua, { recursive: true })
  for (const nome of ['JUIZ.md', 'juiz.json']) copyFileSync(join(pastaDaAtividade, nome), join(regua, nome))
}

/**
 * A célula "juiz" da `REGUA.md` (G30 §5; item X da rodada 1, 28/10): a média por agente quando há gabarito, senão a nota média das
 * seis dimensões marcada "(6 dim.)" — o mesmo texto do `medir` (`linhaDaRegua`), para a linha da ponte e a do script baterem. Sem
 * juízo: "—". Pura.
 */
export function textoDoJuizParaRegua(juiz) {
  const nota = (v) => v.toFixed(1).replace('.', ',')
  if (Number.isFinite(juiz?.mediaAgentes)) return nota(juiz.mediaAgentes)
  if (Number.isFinite(juiz?.nota)) return `${nota(juiz.nota)} (6 dim.)`
  return '—'
}

/**
 * Preenche a célula "juiz" da linha da rodada `rodada` numa `REGUA.md` já escrita (a ponte grava a linha no fim da rodada; o juiz
 * costuma terminar depois). A linha é a cujo 2º campo é a rodada; a célula é a 11ª (a ordem de `CABECALHO_DA_REGUA`, na ponte).
 * Devolve o conteúdo novo, ou `null` quando não há linha dessa rodada (nada a mudar). Pura.
 */
export function preencherJuizNaRegua(conteudo, rodada, texto) {
  const linhas = String(conteudo ?? '').split(/\r?\n/)
  const i = linhas.findIndex((l) => {
    const c = l.split('|')
    return c.length >= 13 && c[2].trim() === String(rodada) && !/^-+$/.test(c[2].trim())
  })
  if (i < 0) return null
  const c = linhas[i].split('|')
  c[11] = ` ${String(texto).replace(/\|/g, '\\|')} `
  linhas[i] = c.join('|')
  return linhas.join('\n')
}

/** O juiz terminou depois do fim da rodada: grava a célula dele na `REGUA.md` da referência (a pasta-mãe da pasta da rodada). */
function preencherJuizNaReguaDaReferencia(regua, rodada, juiz) {
  const arquivo = join(dirname(regua), 'REGUA.md')
  if (!existsSync(arquivo) || !Number.isFinite(rodada)) return false
  const novo = preencherJuizNaRegua(readFileSync(arquivo, 'utf8'), rodada, textoDoJuizParaRegua(juiz))
  if (novo === null) return false
  escreverAtomico(arquivo, novo)
  return true
}

/** JSON de um arquivo da pasta da atividade, ou null se faltar, vier torto ou não for objeto: o parágrafo Prova diz "não medido" e o juízo segue. */
function lerJsonDaPasta(pasta, nome) {
  try {
    const caminho = join(pasta, nome)
    if (!existsSync(caminho)) return null
    const valor = JSON.parse(readFileSync(caminho, 'utf8'))
    return valor !== null && typeof valor === 'object' && !Array.isArray(valor) ? valor : null
  } catch {
    return null
  }
}

/** Avaliação de 30/10 (juiz): quantas vezes a chamada ao modelo tenta antes de virar `juiz-erro` (a 2ª só quando o turno único estourou). */
const TENTATIVAS_DA_CHAMADA = 2

/**
 * Uma chamada, sem ferramenta nenhuma, um turno só — julga, não conduz (mesmo padrão de `historiador.mjs#chamarHaiku`, mas Sonnet:
 * julgar pede mais do que resumir). Devolve `{ texto, custoUsd, tentativas }`.
 *
 * Avaliação de 30/10 (juiz): `tools: []` (e não só `allowedTools: []`, que não tira as ferramentas do modelo — a mesma mina do
 * historiador: o modelo chama uma, o turno único acaba sem texto); UMA segunda tentativa quando o turno estoura; e o
 * `total_cost_usd` do `result` sobe para `juiz-avaliou` — o custo do juiz nunca era medido.
 */
async function chamarModelo(queryFn, modelo, promptTexto) {
  let custoUsd = 0
  for (let tentativa = 1; tentativa <= TENTATIVAS_DA_CHAMADA; tentativa++) {
    let textoFinal = ''
    let estourouTurnos = false
    try {
      const sessao = queryFn({ prompt: promptTexto, options: { model: modelo, tools: [], allowedTools: [], maxTurns: 1 } })
      for await (const msg of sessao) {
        if (msg.type !== 'result') continue
        if (typeof msg.total_cost_usd === 'number') custoUsd += msg.total_cost_usd
        if (msg.subtype === 'success') textoFinal = String(msg.result ?? '')
        else if (ehEstouroDeTurnos(msg)) estourouTurnos = true
      }
    } catch (err) {
      if (!ehEstouroDeTurnos(err) || tentativa === TENTATIVAS_DA_CHAMADA) throw err
      estourouTurnos = true
    }
    if (!estourouTurnos) return { texto: textoFinal.trim(), custoUsd, tentativas: tentativa }
    if (tentativa === TENTATIVAS_DA_CHAMADA) throw new Error(`Reached maximum number of turns (1) em ${TENTATIVAS_DA_CHAMADA} tentativas — o modelo tentou chamar ferramenta em vez de julgar`)
  }
  return { texto: '', custoUsd, tentativas: TENTATIVAS_DA_CHAMADA }
}

/**
 * Avaliação de 30/10 (juiz): o juiz roda DEPOIS de `acrescentarCaudaDaSessao()` (`ponte-arquiteta.mjs`), então `juiz-avaliou`/`juiz-erro`
 * só ficavam no jsonl vivo (por projeto, rotacionado) — o `sessao.jsonl` arquivado das 8 atividades da REIN não tinha nenhum evento
 * do juiz. Aqui cada evento emitido depois de a pasta ser conhecida é também anexado ao `sessao.jsonl` ARQUIVADO (append, mesmo
 * molde de linha de `enviar()`: `em` + `ator`). Só quando o arquivo já existe: nunca cria um `sessao.jsonl` só de juiz. Nunca lança.
 */
function anexarAoSessaoArquivado(pasta, evento) {
  try {
    if (!pasta) return
    const destino = join(pasta, 'sessao.jsonl')
    if (!existsSync(destino)) return
    const existente = readFileSync(destino, 'utf8')
    const quebra = existente.length > 0 && !existente.endsWith('\n') ? '\n' : ''
    appendFileSync(destino, `${quebra}${JSON.stringify({ em: new Date().toISOString(), ator: 'juiz', ...evento })}\n`, 'utf8')
  } catch {
    // auditoria a menos, nunca motivo para o juízo falhar
  }
}

/**
 * `iniciarJuiz({ home, emitir, modelo, queryFn, indiceDb, arquivoSessao,
 * tentativasEstadoFinal, intervaloEstadoFinalMs })` — devolve
 * `{ aoProcessoFim(dados), fechar() }`. `dados`: `{ pasta? , home?, slug?,
 * estado: 'concluida' | 'cancelada' }` — mesma forma de `home`/`slug`/
 * `pasta` que `historiador.mjs#resolverPasta` já aceita. `arquivoSessao` é o
 * jsonl VIVO (ver o comentário do topo do arquivo); `tentativasEstadoFinal`/
 * `intervaloEstadoFinalMs` só existem para o teste seco não esperar 10 s de
 * verdade. `pastaDeReferencias` (G30): a pasta que tem `<ref>/gabarito.md`,
 * antes de `MIKOSHI_REFERENCIAS` e das duas outras — o teste seco a usa.
 */
export function iniciarJuiz({
  home,
  emitir,
  modelo = 'claude-sonnet-5',
  queryFn = query,
  indiceDb = null,
  arquivoSessao = null,
  tentativasEstadoFinal = TENTATIVAS_ESTADO_FINAL_PADRAO,
  intervaloEstadoFinalMs = INTERVALO_ESTADO_FINAL_MS_PADRAO,
  pastaDeReferencias = null
}) {
  let fila = Promise.resolve()
  let pendentes = 0

  async function processarUmaAvaliacao(dados) {
    // `home` do construtor entra só como fallback — `dados.home` (vindo de
    // `criarOuvinteDoJuiz`, abaixo) já é o normal. Guardado à parte
    // (`dadosParaResolver`) porque é resolvido MAIS DE UMA VEZ — na espera
    // pelo estado final, e depois do `await chamarModelo`, ver o comentário
    // mais abaixo (G.25 §10 item 4).
    const dadosParaResolver = { ...dados, home: dados?.home ?? home }

    // G.25 §11 — espera `atividade.json.estado` virar `concluida`/`cancelada`
    // antes de ler qualquer coisa: ler no meio de `executando` é a mesma
    // trajetória cortada que o disparo cedo demais causava.
    const { pasta: pastaParaLer, atividadeJson } = await esperarEstadoFinal(
      dadosParaResolver,
      tentativasEstadoFinal,
      intervaloEstadoFinalMs
    )
    if (!pastaParaLer) throw new Error('sem pasta para avaliar a atividade')

    // O jsonl VIVO primeiro (o mesmo `arquivoSessao` do historiador — tem a
    // trajetória inteira até este instante, cauda incluída, sem depender do
    // `<pasta>/sessao.jsonl` arquivado ainda ter sido copiado). Cai para o
    // arquivado quando não há `arquivoSessao` (chamada antiga, teste seco).
    const caminhoSessao =
      arquivoSessao && existsSync(arquivoSessao) ? arquivoSessao : join(pastaParaLer, 'sessao.jsonl')
    // O jsonl pode ter várias atividades; o juízo é sobre UMA (2026-10-24) — o recorte tira as vizinhas.
    const eventosDaSessao = existsSync(caminhoSessao) ? linhasJsonl(readFileSync(caminhoSessao, 'utf8')) : []
    const eventos = recortarEventosDaAtividade(eventosDaSessao, dados?.slug ?? atividadeJson?.slug)

    // G.25 §11 — sem NENHUM `ferramenta-inicio`, não há trajetória para
    // julgar: nem vale a chamada Sonnet. Antes disto o resumo vazio virava
    // nota 0 em tudo ("zero ferramentas, estado executando"), como se a
    // atividade tivesse ido mal — não é isso, é ausência de dado.
    if (!eventos.some((e) => e.event === 'ferramenta-inicio')) {
      emitir?.({ event: 'juiz-erro', mensagem: 'trajetória vazia' })
      return
    }

    // 28/11/2026: os arquivos da atividade que dizem o que a SPEC mandava provar e o que foi provado (parágrafo Prova). Ausente ou torto = null.
    const arquivosDaProva = {
      spec: lerJsonDaPasta(pastaParaLer, 'spec.json'),
      qa: lerJsonDaPasta(pastaParaLer, 'qa.json'),
      triagem: lerJsonDaPasta(pastaParaLer, 'triagem.json')
    }
    const resumo = montarResumoCompacto(eventos, atividadeJson, arquivosDaProva)
    // G30 §6 (leitura 2): atividade de uma rodada de teste com referência que tem `gabarito.md` → o juiz julga CONTRA ele.
    // Referência sem gabarito achado não impede o juízo de sempre; só avisa (o log diz por que a nota veio sem os agentes).
    const teste = atividadeJson?.teste && typeof atividadeJson.teste === 'object' ? atividadeJson.teste : null
    const gabaritoAchado = typeof teste?.referencia === 'string' ? procurarGabarito(teste.referencia, { pastaDeReferencias }) : null
    if (teste?.referencia && !gabaritoAchado) {
      emitir?.({ event: 'juiz-erro', mensagem: `gabarito.md da referência ${String(teste.referencia).slice(0, 80)} não encontrado: julgado sem ele` })
    }
    const gabarito = gabaritoAchado ? { referencia: teste.referencia, texto: gabaritoAchado.texto } : null
    const prompt = montarPrompt(resumo, { gabarito, rodadaDeTeste: !!teste })
    const chamada = await chamarModelo(queryFn, modelo, prompt)
    const respostaBruta = chamada.texto
    const custoUsd = Number(chamada.custoUsd ?? 0) || 0
    const notas = parsearNotas(respostaBruta)
    const mediaDoModelo = mediaNotas(notas)
    // O teto é aplicado aqui, no código, e não só pedido no prompt: o juiz era o mesmo que dava 8,7 a uma atividade sem execução.
    const numeros = numerosDaAtividade(eventos, atividadeJson, arquivosDaProva)
    // 28/11/2026: dois tetos, o de sempre (ok gasto sem executar nada) e o da prova que faltou; vale o menor, e o registro diz qual foi.
    const tetoPelaProva = numeros.prova?.medido === true && typeof numeros.prova.teto === 'number' ? numeros.prova.teto : null
    const semExecucaoManda = numeros.teto !== null && (tetoPelaProva === null || numeros.teto <= tetoPelaProva)
    const tetoDaAtividade = semExecucaoManda ? numeros.teto : tetoPelaProva
    const porqueDoTeto = semExecucaoManda
      ? 'gastou ok(s) do dono sem executar nada'
      : `${numeros.prova?.semProvaExecutada} de ${numeros.prova?.telaOuApi} critérios de tela ou API terminaram sem prova executada`
    // Os números da prova ficam gravados com a nota: quem mede a semana depois não precisa refazer a conta.
    const provaCampo = numeros.prova ? { prova: numeros.prova } : {}
    const media = mediaDoModelo !== null && tetoDaAtividade !== null ? Math.min(mediaDoModelo, tetoDaAtividade) : mediaDoModelo
    const limitada = tetoDaAtividade !== null && mediaDoModelo !== null && mediaDoModelo > tetoDaAtividade
    if (media === null) {
      const erro = { event: 'juiz-erro', mensagem: 'nenhuma dimensão veio com nota válida na resposta', custoUsd }
      emitir?.(erro)
      anexarAoSessaoArquivado(resolverPasta(dadosParaResolver, null), erro)
      return
    }

    // G.25 §10 item 4 (rodada 4d): `chamarModelo`, acima, é a chamada Sonnet
    // — pode levar segundos, tempo de sobra para `concluir_atividade`/
    // `cancelar_atividade` mover a pasta de `atividades/` para `backlog/`
    // no meio do caminho (o gatilho é `ferramenta-inicio`, ANTES do handler
    // terminar — ver `criarOuvinteDoJuiz`, abaixo). Resolve DE NOVO, na hora
    // de escrever de verdade — o `.tmp` e o `rename` de `escreverAtomico`
    // (nos dois arquivos) nunca reusam o caminho de antes do `await`.
    const pastaParaEscrever = resolverPasta(dadosParaResolver, null)
    if (!pastaParaEscrever) {
      throw new Error('sem pasta para gravar o juízo (sumiu de atividades/ e backlog/)')
    }
    // Com gabarito, as notas por agente e os não cumpridos (os ids que o modelo não pode inventar: só os do texto que ele viu).
    const porAgente = gabarito
      ? { referencia: teste.referencia, ...parsearJuizComGabarito(respostaBruta, idsDoGabarito(gabarito.texto)) }
      : null
    escreverAtomico(join(pastaParaEscrever, 'JUIZ.md'), `${formatarJuizMd(notas, media, porAgente, limitada ? { teto: tetoDaAtividade, notaDoModelo: mediaDoModelo, porque: porqueDoTeto } : null)}\n`)
    const em = new Date().toISOString()
    // `versaoDoResumo`: as notas de antes (v1) e de depois do bloco de números não se comparam.
    const juizCampo = { nota: media, dimensoes: notas, em, custoUsd, versaoDoResumo: VERSAO_DO_RESUMO, ...provaCampo, ...(limitada ? { teto: tetoDaAtividade, notaDoModelo: mediaDoModelo, tetoPor: semExecucaoManda ? 'sem-execucao' : 'prova' } : {}) }
    acrescentarJuizNoAtividadeJson(join(pastaParaEscrever, 'atividade.json'), juizCampo)

    // `juiz.json` (G30 §6): o que o `medir --juiz` e a linha da régua leem. Só em rodada de teste ou com gabarito; atividade
    // comum fica como sempre (JUIZ.md + atividade.json.juiz).
    if (teste || gabarito) {
      try {
        escreverJuizJson(pastaParaEscrever, {
          versao: 1,
          versaoDoResumo: VERSAO_DO_RESUMO,
          ...provaCampo,
          ...(limitada ? { teto: tetoDaAtividade, notaDoModelo: mediaDoModelo, tetoPor: semExecucaoManda ? 'sem-execucao' : 'prova' } : {}),
          em,
          referencia: teste?.referencia ?? null,
          rodada: Number.isFinite(teste?.rodada) ? teste.rodada : null,
          gabarito: gabaritoAchado ? { caminho: gabaritoAchado.caminho, caracteres: gabaritoAchado.caracteres, cortado: gabaritoAchado.cortado } : null,
          nota: media,
          dimensoes: notas,
          agentes: porAgente?.agentes ?? null,
          mediaAgentes: porAgente?.mediaAgentes ?? null,
          naoCumpridos: porAgente?.naoCumpridos ?? null,
          naoVerificaveis: porAgente?.naoVerificaveis ?? null,
          idsDescartados: porAgente?.idsDescartados?.length ? porAgente.idsDescartados : undefined,
          resumo: porAgente?.resumo ?? null
        })
        // A pasta da régua é fora da atividade: falha ali não derruba o que já está gravado na pasta da atividade.
        if (typeof teste?.regua === 'string' && teste.regua) {
          const reguaDaRodada = expandirHome(teste.regua, dadosParaResolver.home)
          copiarParaRegua(pastaParaEscrever, reguaDaRodada)
          // Item X (rodada 1, 28/10): a linha da REGUA.md já existe quando o juiz termina depois do fim da rodada — a célula é dele.
          preencherJuizNaReguaDaReferencia(reguaDaRodada, Number(teste.rodada), { nota: media, mediaAgentes: porAgente?.mediaAgentes ?? null })
        }
      } catch (err) {
        emitir?.({ event: 'juiz-erro', mensagem: `juiz.json/régua: ${String(err?.message || err).slice(0, 300)}` })
      }
    }

    if (indiceDb && dados?.slug) {
      try {
        registrarNotaJuiz(indiceDb, dados.slug, media)
      } catch (err) {
        emitir?.({ event: 'juiz-erro', mensagem: `índice: ${String(err?.message || err).slice(0, 300)}` })
      }
    }

    const avaliou = { event: 'juiz-avaliou', nota: media, custoUsd, ...(chamada.tentativas > 1 ? { tentativas: chamada.tentativas } : {}) }
    emitir?.(avaliou)
    anexarAoSessaoArquivado(pastaParaEscrever, avaliou)
  }

  // Item AF (rodada 1 da REIN, 28/10): a rodada 1 saiu sem `juiz.json` e sem `juiz-erro`, porque `sair(0)` veio antes de o
  // juiz terminar — desde então o tempo esgotado é dito no jsonl (`fechar`), e o teto é o `TIMEOUT_FECHAR_MS` acima (AM).
  function aoProcessoFim(dados) {
    pendentes++
    const vez = fila
      .then(() => processarUmaAvaliacao(dados))
      .catch((err) => {
        // "sem texto" — só a mensagem do erro, nunca o resumo/prompt que estava em curso.
        const erro = { event: 'juiz-erro', mensagem: String(err?.message || err).slice(0, 300) }
        emitir?.(erro)
        // Avaliação de 30/10: o erro também fica no `sessao.jsonl` arquivado (se a pasta já existe), pelo mesmo motivo de `juiz-avaliou`.
        anexarAoSessaoArquivado(resolverPasta({ ...dados, home: dados?.home ?? home }, null), erro)
      })
      .finally(() => {
        pendentes--
      })
    fila = vez
    return vez
  }

  async function fechar() {
    if (pendentes === 0) return
    const teto = TIMEOUT_FECHAR_MS
    let esgotou = false
    let relogio
    await Promise.race([fila.catch(() => {}), new Promise((resolve) => { relogio = setTimeout(() => { esgotou = true; resolve() }, teto) })])
    // 10/11: o relógio do teto ficava pendente depois de o juiz terminar, e o processo só saía 6 min depois (o teste do juiz levava 360 s
    // por isso; na ponte, o processo que fecha o juiz também ficava de pé até o teto).
    clearTimeout(relogio)
    if (esgotou && pendentes > 0) emitir?.({ event: 'juiz-erro', mensagem: `tempo esgotado (${Math.round(teto / 1000)} s): o processo saiu antes de o juiz terminar` })
  }

  return { aoProcessoFim, fechar }
}

/**
 * O ouvinte que DETECTA "a atividade rastreada terminou" — mesmo padrão de
 * `criarOuvinteDoHistoriador` (`ponte-arquiteta.mjs`): rastreia o slug (pelo
 * evento `atividade`) e nota o `estado` em `ferramenta-inicio` de
 * `concluir_atividade`/`cancelar_atividade`.
 *
 * G.25 §11 (achado da rodada 4e): ao contrário de antes, este ouvinte NÃO
 * dispara `juiz.aoProcessoFim` — só GUARDA o que detectou, exposto em
 * `ouvinte.encerramentoDetectado()`. Quem dispara de verdade é `main()`
 * (`ponte-arquiteta.mjs`), depois de `acrescentarCaudaDaSessao()` — ver o
 * comentário do topo do arquivo para o motivo (`ferramenta-inicio` é ANTES
 * do handler da ferramenta rodar, cedo demais para ler a trajetória).
 *
 * Devolve uma função `(msg) => void` (para compor com o resto dos ouvintes
 * de `enviar()`) com a propriedade `encerramentoDetectado()` pendurada nela.
 */
export function criarOuvinteDoJuiz(home) {
  let slugAtividade = null
  let encerramento = null
  function ouvinte(msg) {
    if (msg.event === 'atividade' && typeof msg.resumo?.slug === 'string') {
      slugAtividade = msg.resumo.slug
      return
    }
    if (msg.event !== 'ferramenta-inicio') return
    const nome = String(msg.nome ?? '').replace(/^mcp__.*?__/, '')
    if (nome === 'concluir_atividade' || nome === 'cancelar_atividade') {
      encerramento = { home, slug: slugAtividade, estado: nome === 'concluir_atividade' ? 'concluida' : 'cancelada' }
    }
  }
  ouvinte.encerramentoDetectado = () => encerramento
  return ouvinte
}
