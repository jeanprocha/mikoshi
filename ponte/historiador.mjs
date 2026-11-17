#!/usr/bin/env node
/**
 * O HISTORIADOR (G.25 §8, docs/G25-LENTIDAO-DA-ARQUITETA.md §7/§8) — a
 * TRILHA DE FUNDO que escreve `historico.md`, disparada por evento, nunca
 * esperada pelo caminho crítico.
 *
 * O problema que resolve: dos 32,7 minutos da atividade medida, ~11 foram a
 * Arquiteta (Opus) ESCREVENDO texto longo como entrada de ferramenta — a
 * história, os vereditos, as seções de review, em prosa cuidada. §7 do
 * documento separa isso em duas trilhas: a CRÍTICA (julgar em uma linha,
 * seguir) e a DE FUNDO (narrar bem, minutos depois, sem segurar a fila). Este
 * arquivo é a trilha de fundo: um processo em Haiku (barato, rápido — 80 a
 * 120 tokens/s) que lê os eventos crus da sessão desde o último marco e
 * escreve a seção, enquanto a Arquiteta já seguiu para a fase seguinte.
 *
 * `iniciarHistoriador({ pasta, arquivoSessao, emitir, modelo })` devolve
 * `{ aoMarco(tipo, dados), fechar() }`. `ponte-arquiteta.mjs` chama
 * `aoMarco` SEM `await` (fire-and-forget) nos três marcos que importam:
 *
 *  - `tipo: 'fase'` — uma fase foi marcada (`marcar_fase`, `dados: { numero,
 *    resultado, tentativa?, pasta? | home?, slug? }`);
 *  - `tipo: 'review'` — o review FINAL terminou (não o de fase, que é
 *    opcional e não vira marco — item 8 do contrato, a régua do degrau);
 *  - `tipo: 'conclusao'` / `tipo: 'cancelamento'` — a atividade fechou; este
 *    marco escreve a seção "## História da atividade" (até 3.000
 *    caracteres), a partir de TODOS os marcos anteriores, não só do último.
 *
 *  - G.29 (docs/PLANO-G29.md §3): `tipo: 'passagem'` — um papel passou a bola (`dados: { marco, papel, input?, em?, home, slug }`,
 *    com `marco` = `entregar_para_qa` | `entregar_veredito_qa` | `pedir_triagem` | `responder_triagem` | `registrar_pendencias`):
 *    uma seção curta no mesmo molde da do review, dizendo qual papel fez o quê; e `tipo: 'agente'` — o evento `agente` da ponte
 *    ("a bola passou para o techlead"), uma linha só, SEM modelo (o fato já está no evento).
 *
 * `dados.pasta` é o caminho já resolvido (uso direto, o teste seco inclusive);
 * `dados.home`/`dados.slug` deixam a resolução para a HORA em que a fila
 * chega neste marco (ver `pastaEfetiva`, mais abaixo) — o jeito certo de
 * chamar para `conclusao`/`cancelamento`, porque a pasta MUDA de
 * `atividades/<slug>` para `backlog/<slug>` durante o handler de
 * `concluir_atividade`/`cancelar_atividade`, e resolver cedo (no instante do
 * `aoMarco`) fixaria o caminho de ANTES do arquivamento.
 *
 * FILA DE UM POR VEZ: cada `aoMarco` encadeia na mesma promise — nunca duas
 * chamadas de Haiku ao mesmo tempo, nunca uma escrita pisando a outra no
 * mesmo arquivo. Erro em qualquer marco NUNCA derruba a ponte: é capturado
 * aqui, vira `historiador-erro` (só a mensagem do erro, nunca o texto que
 * estava sendo processado — a régua de privacidade de sempre desta ponte) e
 * a fila segue para o próximo marco. `fechar()` espera a fila esvaziar antes
 * do `processo-fim`, com teto de 60s — não vale travar o encerramento da
 * ponte por uma última seção de história.
 *
 * SEM DUAS SEÇÕES PARA O MESMO MARCO: a dedupe NÃO olha o texto do
 * cabeçalho — olha um MARCADOR próprio, um comentário HTML invisível na
 * leitura normal (`<!-- historiador: fase N tentativa T -->`,
 * `<!-- historiador: review-final -->`, `<!-- historiador: historia -->`).
 *
 * Por que não o cabeçalho: `atividades.ts#marcarFaseEmCurso` (linha ~1342)
 * já escreve `### Fase N · tentativa T (HH:MM)\n\n**Instrução:** ...` no
 * INÍCIO da fase — antes de `marcar_fase` chamar este historiador no FIM
 * dela. Se a dedupe olhasse esse mesmo cabeçalho, acharia "já existe" e
 * NUNCA escreveria o desfecho — o bug que este comentário documentava antes
 * (achado do R4b na revisão desta rodada). Por isso o historiador usa um
 * NÍVEL de cabeçalho PRÓPRIO (`####`, um degrau abaixo do `###` de
 * `atividades.ts`) e um marcador que só ELE escreve: a seção da fase nasce
 * em `atividades.ts` no início ("### Fase N · tentativa T — Instrução"), e o
 * desfecho do historiador entra LOGO DEPOIS, no fim do arquivo, como
 * "#### Fase N · tentativa T — o que aconteceu" — quem lê vê os dois juntos,
 * mas cada um é escrito (e deduplicado) por quem é dono dele.
 */
import { appendFileSync, existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { query } from '@anthropic-ai/claude-agent-sdk'

/**
 * A mesma frase de `REGRA_DE_IDIOMA` em `src/main/metodologia.ts`. Repetida aqui de propósito: este arquivo é um
 * `.mjs` solto na VPS (sem bundle), e importar o bundle da metodologia só por uma linha criaria uma dependência de
 * carga que o historiador, que tem de degradar sem derrubar a ponte, não deve ter.
 */
const REGRA_DE_IDIOMA =
  'Escreva tudo em português do Brasil, inclusive a `description` dos comandos. Não traduza nomes de código, comandos nem a saída de programas.'

/** Item 4 da metodologia (G.25 §8 alavanca 1): a história é curta, escrita para quem lê, não para encher página. */
const LIMITE_SECAO = 900
/** Item 7 da metodologia: a história da atividade, escrita uma vez, no fim. */
const LIMITE_HISTORIA_ATIVIDADE = 3000
/** Nunca trava o `processo-fim` por mais que isto esperando a fila esvaziar. */
const TIMEOUT_FECHAR_MS = 60_000
/** Quanto do historico.md/eventos já escritos entra no prompt da história final — não a sessão inteira. */
const JANELA_CONTEXTO_HISTORIA = 8000

/**
 * O LIMITE do pedido ao modelo (26/10, REIN: "Prompt is too long · ~266194 tokens (limit 200000)" às 00:12). O marco de fase
 * e o de review mandavam TODOS os eventos crus desde o marco anterior — e numa atividade longa (muita saída de comando,
 * leitura de arquivo) isso passa do contexto do Haiku, o marco vira `historiador-erro` e a seção nunca é escrita. Agora o
 * pedido inteiro é estimado e cortado para ficar abaixo de ~150 mil tokens (folga de 25% sobre o limite de 200 mil, porque a
 * estimativa é por caracteres): o que MANDA são os eventos mais recentes (o desfecho da fase), cada evento tem um teto, e o
 * que ficou de fora vira UMA linha de resumo (quantos, de que tipo) em vez de sumir calado.
 */
const CHARS_POR_TOKEN = 3
const LIMITE_TOKENS_PEDIDO = 150_000
/** O teto de UM evento (um bloco da sessão): saída de comando e leitura de arquivo podem ter centenas de milhares de caracteres. */
const TETO_POR_EVENTO = 4000

/** Avaliação de 30/10 (historiador): quantas vezes a chamada ao modelo tenta antes de o marco virar `historiador-erro` (a 2ª só quando o turno único estourou). */
const TENTATIVAS_DA_CHAMADA = 2

/** O `result` do SDK (subtype `error_max_turns`) ou o erro lançado que dizem "estourou o turno único" — é o caso que merece a 2ª tentativa. */
export function ehEstouroDeTurnos(msgOuErro) {
  if (!msgOuErro) return false
  if (msgOuErro.subtype === 'error_max_turns') return true
  return /maximum number of turns/i.test(String(msgOuErro.message ?? msgOuErro.result ?? msgOuErro))
}

/** Estimativa grosseira e conservadora (pt-BR e JSON ficam em ~3 caracteres por token, ou menos). */
export function estimarTokens(texto) {
  return Math.ceil(String(texto ?? '').length / CHARS_POR_TOKEN)
}

/** O tipo de um evento da sessão, para o resumo do que foi omitido ("ferramenta-resultado", "ferramenta-inicio"…). */
function tipoDoEvento(linha) {
  try {
    const e = JSON.parse(linha)
    if (e && typeof e.event === 'string') return e.event
  } catch {
    // linha que não é JSON (truncada, ou texto solto): conta como "outro"
  }
  return 'outro'
}

/**
 * Cabe os eventos crus (JSONL, um por linha) em `orcamentoChars` caracteres: do FIM para o começo (o recente manda), cada
 * linha com o teto `TETO_POR_EVENTO`, e as mais antigas que não couberam viram uma linha de resumo no topo. Pura.
 */
export function ajustarEventos(brutos, orcamentoChars) {
  const linhas = String(brutos ?? '')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => (l.length > TETO_POR_EVENTO ? `${l.slice(0, TETO_POR_EVENTO)} …[+${l.length - TETO_POR_EVENTO} caracteres cortados]` : l))
  const orcamento = Math.max(0, orcamentoChars)
  let usado = 0
  let corte = linhas.length
  for (let i = linhas.length - 1; i >= 0; i--) {
    if (usado + linhas[i].length + 1 > orcamento) break
    usado += linhas[i].length + 1
    corte = i
  }
  const omitidas = linhas.slice(0, corte)
  const mantidas = linhas.slice(corte)
  if (!omitidas.length) return { texto: mantidas.join('\n'), omitidos: 0 }
  const porTipo = new Map()
  for (const l of omitidas) {
    const t = tipoDoEvento(l)
    porTipo.set(t, (porTipo.get(t) ?? 0) + 1)
  }
  const resumo = [...porTipo.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([t, n]) => `${t} ×${n}`)
    .join(', ')
  const aviso = `(${omitidas.length} evento(s) MAIS ANTIGO(S) foram omitidos para caber no limite do modelo — por tipo: ${resumo}. Os de baixo são os mais recentes.)`
  return { texto: [aviso, ...mantidas].join('\n'), omitidos: omitidas.length }
}

/** Os eventos para o pedido, dado o texto que já vai ANTES deles: o que sobra do limite de tokens, com folga para o fecho. */
function eventosParaOPedido(brutos, textoAntes, textoDepois = '') {
  const orcamento = LIMITE_TOKENS_PEDIDO * CHARS_POR_TOKEN - textoAntes.length - textoDepois.length - 500
  return ajustarEventos(brutos, orcamento).texto
}

function horaAgora() {
  const d = new Date()
  const dois = (n) => String(n).padStart(2, '0')
  return `${dois(d.getHours())}:${dois(d.getMinutes())}`
}

/**
 * O MARCADOR — a chave de dedupe de verdade, um comentário HTML que não
 * aparece na leitura normal do `.md` e que SÓ o historiador escreve (nunca
 * colide com o `### Fase N · tentativa T` que `atividades.ts` já escreve no
 * início da fase — ver o comentário do topo do arquivo).
 */
function marcadorDeFase(numero, tentativa) {
  return `<!-- historiador: fase ${numero} tentativa ${tentativa} -->`
}
const MARCADOR_REVIEW_FINAL = '<!-- historiador: review-final -->'
/**
 * G.29: o marcador de uma passagem de bola. Leva o carimbo do evento (`em`) e não um contador, porque a mesma passagem
 * acontece mais de uma vez na atividade (duas rodadas de QA, duas triagens) e um contador por processo recomeçaria do 1
 * num processo relançado — a segunda rodada sumiria como "duplicata". Sem `em` (chamador antigo), cai num contador.
 */
function marcadorDePassagem(marco, chave) {
  return `<!-- historiador: passagem ${marco} ${chave} -->`
}
/** O título (humano) de cada passagem e o limite do corpo — curto: é um resumo de fatos, não uma narrativa. */
const ROTULO_DA_PASSAGEM = {
  // FLUXO-V3: as duas passagens da revisão do código antes da publicação (a sexta atividade da REIN deu "passagem desconhecida").
  entregar_para_revisao: 'Código entregue para a revisão',
  liberar_publicacao: 'Publicação liberada',
  entregar_para_qa: 'Entrega do techlead',
  entregar_veredito_qa: 'Veredito da QA',
  pedir_triagem: 'Triagem pedida',
  responder_triagem: 'Triagem respondida',
  registrar_pendencias: 'Pendências registradas'
}
const LIMITE_PASSAGEM = 500
/** Como a linha do evento `agente` chama cada papel. */
const NOME_DO_PAPEL = { po: 'a PO', arquiteta: 'a Arquiteta', techlead: 'o techlead', qa: 'a QA' }
/** Avaliação de 30/10 (historiador): as passagens que viram UMA linha de fato (sem modelo) — a entrada da ferramenta já diz tudo. */
const PASSAGENS_SEM_MODELO = new Set(['registrar_pendencias', 'responder_triagem'])

/** A linha de fato de uma passagem sem modelo: quem, o quê, e o que a entrada traz de identificável (nunca o texto inteiro). Pura, exportada para o teste. */
export function linhaDaPassagemSemModelo(marco, papel, input) {
  const quem = NOME_DO_PAPEL[papel] ?? papel
  const umaLinha = (t, n) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
  if (marco === 'responder_triagem') {
    const decisao = input?.decisao ? ` — decisão "${umaLinha(input.decisao, 40)}"` : ''
    const fases = Array.isArray(input?.fases) && input.fases.length ? `, ${input.fases.length} fase(s) nova(s)` : ''
    const pendencias = Array.isArray(input?.pendencias) && input.pendencias.length ? `, ${input.pendencias.length} pendência(s)` : ''
    const texto = input?.texto ? `: ${umaLinha(input.texto, 200)}` : ''
    return `${quem} respondeu a triagem (\`responder_triagem\`)${decisao}${fases}${pendencias}${texto}`
  }
  const lista = Array.isArray(input?.pendencias) ? input.pendencias : []
  const titulos = lista.map((p) => umaLinha(p?.titulo, 80)).filter(Boolean)
  return `${quem} registrou ${lista.length || 'as'} pendência(s) (\`registrar_pendencias\`)${titulos.length ? `: ${titulos.join('; ').slice(0, 300)}` : ''}`
}
const MARCADOR_HISTORIA = '<!-- historiador: historia -->'

const CHAVE_HISTORIA_ATIVIDADE = '## História da atividade'

/** O marcador já está no historico.md desta pasta? `false` em qualquer falha de leitura — degrau seguro: sem certeza de duplicata, tenta escrever, e quem duplicaria de verdade é raro (mesmo marco processado duas vezes). */
function jaTemMarcador(caminho, marcador) {
  try {
    if (!existsSync(caminho)) return false
    return readFileSync(caminho, 'utf8').includes(marcador)
  } catch {
    return false
  }
}

/**
 * A pasta de uma atividade, resolvida NA HORA (não no instante em que quem
 * chama enfileirou o trabalho) — é o que evita a corrida com o
 * arquivamento: `concluir_atividade`/`cancelar_atividade` MOVE a pasta de
 * `atividades/<slug>` para `backlog/<slug>` durante o próprio handler, e
 * resolver cedo demais fixaria o caminho de ANTES da mudança.
 *
 * `dados.pasta` explícita vence tudo (o teste seco, ou um chamador que já
 * sabe o caminho exato). Senão, `dados.home`/`dados.slug` resolvem por
 * `existsSync`: `backlog/` é conferido primeiro (se a atividade já
 * arquivou, é lá que ela mora agora, e sempre vence `atividades/` quando as
 * duas existirem — não deveriam as duas ao mesmo tempo, mas se existirem,
 * já arquivada é a resposta certa). Sem `home`/`slug`, cai em `pastaPadrao`
 * — o default de quem já sabe a pasta de antemão.
 *
 * Exportada (G.28 E6, `ponte/juiz.mjs`) porque o juiz de trajetória
 * enfrenta EXATAMENTE o mesmo problema no `processo-fim` — reusa esta,
 * em vez de duplicar a resolução.
 */
/** A seção de uma fase a partir dos eventos dela: o veredito, o teste e o relato do dev. Pura. */
export function secaoDaFaseSemModelo(brutos, numero, resultado) {
  const eventos = String(brutos ?? '')
    .split('\n')
    .flatMap((l) => {
      try {
        return l.trim() ? [JSON.parse(l)] : []
      } catch {
        return []
      }
    })
  const teste = eventos.filter((e) => e.event === 'teste-da-fase' && e.numero === numero).pop()
  const fim = eventos.filter((e) => e.event === 'fase-fim' && e.ator === 'executor' && (e.fase === undefined || e.fase === numero)).pop()
  const linhas = [`Veredito: ${resultado}.`]
  // 17/11: o teste cortado no teto não terminou; "saiu com código 1" no histórico se lia como teste vermelho.
  if (teste?.comando && teste.cortadoNoTeto) linhas.push(`Teste: \`${String(teste.comando).slice(0, 200)}\` não terminou (cortado no teto de ${teste.tetoMin ?? '?'} min): sem veredito.`)
  else if (teste?.comando) linhas.push(`Teste: \`${String(teste.comando).slice(0, 200)}\` saiu com código ${teste.codigo ?? '?'}.`)
  if (typeof fim?.resultado === 'string' && fim.resultado.trim()) linhas.push(`Relato do dev:\n\n${fim.resultado.trim().slice(0, LIMITE_SECAO - 400)}`)
  return linhas.join('\n\n')
}

export function resolverPasta(dados, pastaPadrao = null) {
  if (dados && typeof dados.pasta === 'string' && dados.pasta) return dados.pasta
  if (dados && typeof dados.home === 'string' && typeof dados.slug === 'string' && dados.slug) {
    const emBacklog = join(dados.home, 'backlog', dados.slug)
    const emAtividades = join(dados.home, 'atividades', dados.slug)
    if (existsSync(emBacklog)) return emBacklog
    if (existsSync(emAtividades)) return emAtividades
  }
  return pastaPadrao || null
}

/**
 * `iniciarHistoriador` — ver o comentário do topo do arquivo para o
 * contrato inteiro.
 *
 * `queryFn`/`agora` são injetáveis, mesmo padrão de `ponte-arquiteta.mjs`
 * (`queryFn` em `main()`) — só para `scripts/testar-historiador.mjs`: em
 * produção `queryFn` é sempre o `query()` de verdade do SDK.
 */
export function iniciarHistoriador({ pasta, arquivoSessao, emitir, modelo = 'claude-haiku-4-5', queryFn = query, resumirFasesComModelo = false }) {
  /** Offset em CARACTERES já lidos de `arquivoSessao` — cada marco só manda o que é NOVO desde o marco anterior. */
  let offsetLido = 0
  /** Fase → quantas vezes `aoMarco('fase', ...)` já veio para ela nesta vida do processo (1ª chamada = tentativa 1). */
  const tentativaPorFase = new Map()
  /** A fila de um por vez — cada `aoMarco` encadeia aqui. */
  let fila = Promise.resolve()
  let pendentes = 0
  /** Contador de reserva das passagens que chegam sem o carimbo `em` (ver `marcadorDePassagem`). */
  let passagens = 0

  function proximaTentativa(numero) {
    const t = (tentativaPorFase.get(numero) ?? 0) + 1
    tentativaPorFase.set(numero, t)
    return t
  }

  /** Os eventos crus desde o último marco — nunca relê o que já foi mandado a um marco anterior. */
  function eventosNovos({ consumir = true } = {}) {
    try {
      if (!existsSync(arquivoSessao)) return ''
      const conteudo = readFileSync(arquivoSessao, 'utf8')
      const fatia = conteudo.slice(offsetLido)
      // G.29: a passagem de bola olha o que aconteceu perto dela SEM consumir — o marco de fase seguinte ainda precisa dos
      // eventos que a triagem (ou a entrega) interrompeu no meio, senão a seção da fase perderia a primeira metade.
      if (consumir) offsetLido = conteudo.length
      return fatia
    } catch {
      return ''
    }
  }

  /**
   * Uma chamada, sem ferramenta nenhuma, um turno só (`maxTurns: 1`) — é resumo, não conduz nada. Devolve `{ texto, custoUsd, tentativas }`.
   *
   * Avaliação de 30/10 (historiador): `allowedTools: []` NÃO tira as ferramentas do modelo, só não as pré-aprova — o Haiku decidia
   * chamar uma, o turno único acabava sem texto e a fase ficava sem narração ("Reached maximum number of turns (1)", 2 fases em 8
   * atividades). `tools: []` é o que tira as ferramentas de verdade (`allowedTools: []` fica, por compatibilidade). E se mesmo assim
   * o turno estourar, UMA segunda tentativa antes de desistir. `total_cost_usd` do `result` vai nos eventos: o fundo passa a ser medido.
   */
  async function chamarHaiku(promptTexto) {
    let custoUsd = 0
    for (let tentativa = 1; tentativa <= TENTATIVAS_DA_CHAMADA; tentativa++) {
      let textoFinal = ''
      let estourouTurnos = false
      try {
        const sessao = queryFn({
          prompt: promptTexto,
          // O resumo vai para o historico.md e aparece ao Jean; os eventos brutos que ele lê estão em inglês em boa parte
          // (nomes de ferramenta, saída de comando), e o modelo contaminava o texto com isso (24/10).
          options: { model: modelo, tools: [], allowedTools: [], maxTurns: 1, systemPrompt: REGRA_DE_IDIOMA }
        })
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
      if (tentativa === TENTATIVAS_DA_CHAMADA) throw new Error(`Reached maximum number of turns (1) em ${TENTATIVAS_DA_CHAMADA} tentativas — o modelo tentou chamar ferramenta em vez de escrever`)
    }
    return { texto: '', custoUsd, tentativas: TENTATIVAS_DA_CHAMADA }
  }

  /** O campo de custo dos eventos `historiador-escreveu` (só quando houve chamada ao modelo; a linha do agente não gasta nada). */
  const comCusto = (r) => ({ custoUsd: Number(r?.custoUsd ?? 0) || 0, ...(r?.tentativas > 1 ? { tentativas: r.tentativas } : {}) })

  /** Ver `resolverPasta` (exportada, abaixo) para o contrato inteiro — aqui só fixa `pasta` (o default deste historiador) como `pastaPadrao`. */
  function pastaEfetiva(dados) {
    return resolverPasta(dados, pasta)
  }

  async function escreverSecaoDeFase(dados, brutos) {
    const numero = Number(dados?.numero)
    if (!Number.isFinite(numero)) throw new Error('marco "fase" sem `numero` válido')
    const pastaParaChecar = pastaEfetiva(dados)
    if (!pastaParaChecar) throw new Error('sem pasta para escrever historico.md')
    const tentativa = Number.isFinite(Number(dados?.tentativa)) ? Number(dados.tentativa) : proximaTentativa(numero)
    const marcador = marcadorDeFase(numero, tentativa)
    if (jaTemMarcador(join(pastaParaChecar, 'historico.md'), marcador)) return

    const resultado = String(dados?.resultado ?? 'desconhecido')
    // 04/11: a seção da fase custava US$ 5,29 das 6,19 do historiador no Serviço, para repetir o que o relato do dev já diz. Sai dos eventos, sem modelo.
    let corpo = secaoDaFaseSemModelo(brutos, numero, resultado)
    let resposta = { custoUsd: 0 }
    if (resumirFasesComModelo) {
      const antes =
        `Escreva a seção da fase ${numero} (tentativa ${tentativa}, veredito da Arquiteta: "${resultado}") do ` +
        `historico.md de uma atividade de código. Até ${LIMITE_SECAO} caracteres: o que foi feito nesta fase, a ` +
        `evidência que confirma o veredito, e o que deu errado (se deu — "falhou" é veredito legítimo, diga por ` +
        `quê). Sem narrar intenção ("a Arquiteta decidiu", "resolvi olhar") — descreva o que aconteceu, direto, em ` +
        `prosa curta ou lista. NÃO escreva título nem cabeçalho — só o corpo.\n\n` +
        `---\nEventos brutos desta fase (JSONL, um evento por linha):\n`
      resposta = await chamarHaiku(antes + (eventosParaOPedido(brutos, antes) || '(nenhum evento novo capturado)'))
      corpo = resposta.texto
    }
    if (!corpo) return
    // G.25 §10 item 4 (rodada 4d): entre o `pastaEfetiva` de cima e aqui
    // houve um `await` (a chamada ao Haiku, que pode levar segundos) —
    // tempo de sobra para `concluir_atividade`/`cancelar_atividade` mover a
    // pasta de `atividades/` para `backlog/` no meio do caminho. Resolve DE
    // NOVO, na hora de escrever de verdade — nunca reusa o caminho de antes
    // do `await`.
    const pastaNaHora = pastaEfetiva(dados)
    if (!pastaNaHora) throw new Error('sem pasta para escrever historico.md (sumiu de atividades/ e backlog/)')
    // `####` — um degrau ABAIXO do `### Fase N · tentativa T` que
    // `atividades.ts` já escreve no início da fase (a instrução); esta
    // seção é o DESFECHO, acrescentada aqui, no fim do arquivo — quem lê o
    // historico.md vê os dois juntos, instrução e resultado, mesmo estando
    // em pontos diferentes do arquivo.
    appendFileSync(
      join(pastaNaHora, 'historico.md'),
      `\n#### Fase ${numero} · tentativa ${tentativa} — o que aconteceu (${horaAgora()})\n\n${marcador}\n\n${corpo.slice(0, LIMITE_SECAO)}\n`,
      'utf8'
    )
    emitir?.({ event: 'historiador-escreveu', tipo: 'fase', numero, tentativa, ...comCusto(resposta) })
  }

  async function escreverSecaoDeReview(dados, brutos) {
    const pastaParaChecar = pastaEfetiva(dados)
    if (!pastaParaChecar) throw new Error('sem pasta para escrever historico.md')
    if (jaTemMarcador(join(pastaParaChecar, 'historico.md'), MARCADOR_REVIEW_FINAL)) return
    const antes =
      `Escreva a seção do review FINAL desta atividade de código para o historico.md. Até ${LIMITE_SECAO} ` +
      `caracteres: o veredito do revisor, os achados principais, e o que a Arquiteta decidiu fazer com cada um ` +
      `(virou fase nova, foi para o Jean, ou foi descartado — e por quê). Sem narrar intenção, sem título nem ` +
      `cabeçalho — só o corpo.\n\n---\nEventos brutos do review (JSONL):\n`
    const prompt = antes + (eventosParaOPedido(brutos, antes) || '(nenhum evento novo capturado)')
    const resposta = await chamarHaiku(prompt)
    const corpo = resposta.texto
    if (!corpo) return
    // G.25 §10 item 4 — mesmo motivo de `escreverSecaoDeFase`: resolve DE
    // NOVO depois do `await chamarHaiku`, nunca reusa o caminho de antes.
    const pastaNaHora = pastaEfetiva(dados)
    if (!pastaNaHora) throw new Error('sem pasta para escrever historico.md (sumiu de atividades/ e backlog/)')
    appendFileSync(
      join(pastaNaHora, 'historico.md'),
      `\n#### Review final — o que aconteceu (${horaAgora()})\n\n${MARCADOR_REVIEW_FINAL}\n\n${corpo.slice(0, LIMITE_SECAO)}\n`,
      'utf8'
    )
    emitir?.({ event: 'historiador-escreveu', tipo: 'review', ...comCusto(resposta) })
  }

  /**
   * G.29: uma passagem de bola vira uma seção curta, "#### <rótulo> — <papel> (HH:MM)", com marcador próprio.
   *
   * Avaliação de 30/10 (historiador): marco sem rótulo na tabela NÃO é erro — ganha o rótulo genérico "Passagem: <marco>" e segue
   * (as duas passagens do FLUXO-V3 caíram em `throw` na VPS e a atividade ficou sem as seções). E `registrar_pendencias`/
   * `responder_triagem` deixam de ser uma chamada ao modelo cada (4 seções "Pendências registradas" numa atividade, 9+9 na P2b, que
   * só repetiam a entrada da ferramenta): viram UMA linha de fato, sem modelo, com o que a entrada já diz.
   */
  async function escreverSecaoDePassagem(dados, brutos) {
    const marco = String(dados?.marco ?? '')
    if (!marco) throw new Error('passagem sem `marco`')
    const rotulo = ROTULO_DA_PASSAGEM[marco] ?? `Passagem: ${marco}`
    const pastaParaChecar = pastaEfetiva(dados)
    if (!pastaParaChecar) throw new Error('sem pasta para escrever historico.md')
    const papel = String(dados?.papel ?? 'arquiteta')
    const marcador = marcadorDePassagem(marco, dados?.em ?? `n${++passagens}`)
    if (jaTemMarcador(join(pastaParaChecar, 'historico.md'), marcador)) return
    if (PASSAGENS_SEM_MODELO.has(marco)) {
      appendFileSync(join(pastaParaChecar, 'historico.md'), `\n_${horaAgora()} — ${linhaDaPassagemSemModelo(marco, papel, dados?.input)}._ ${marcador}\n`, 'utf8')
      emitir?.({ event: 'historiador-escreveu', tipo: 'passagem', marco, papel, custoUsd: 0 })
      return
    }
    const entrada = dados?.input ? JSON.stringify(dados.input).slice(0, 1500) : '(sem entrada)'
    const antes =
      `Escreva a seção curta "${rotulo}" do historico.md de uma atividade de código: ${NOME_DO_PAPEL[papel] ?? papel} chamou ` +
      `\`${marco}\`. Até ${LIMITE_PASSAGEM} caracteres: o que foi decidido ou entregue e o que ficou para o papel seguinte ` +
      `(com os números de fase, critério ou achado que aparecerem). Sem narrar intenção, sem título nem cabeçalho — só o corpo.\n\n` +
      `---\nEntrada da chamada (JSON):\n${entrada}\n\n---\nEventos recentes (JSONL):\n`
    const resposta = await chamarHaiku(antes + (eventosParaOPedido(brutos.slice(-6000), antes) || '(nenhum evento novo capturado)'))
    const corpo = resposta.texto
    if (!corpo) return
    // Mesmo motivo das outras seções: a pasta pode ter ido para o backlog durante a chamada ao modelo.
    const pastaNaHora = pastaEfetiva(dados)
    if (!pastaNaHora) throw new Error('sem pasta para escrever historico.md (sumiu de atividades/ e backlog/)')
    appendFileSync(
      join(pastaNaHora, 'historico.md'),
      `\n#### ${rotulo} — ${papel} (${horaAgora()})\n\n${marcador}\n\n${corpo.slice(0, LIMITE_PASSAGEM)}\n`,
      'utf8'
    )
    emitir?.({ event: 'historiador-escreveu', tipo: 'passagem', marco, papel, ...comCusto(resposta) })
  }

  /**
   * G.29: o evento `agente` vira uma linha ("a bola passou para o techlead"). Sem modelo — o evento já diz tudo. Sem pasta
   * ainda (o primeiro evento `agente` de uma sessão sai antes de a ponte conhecer a atividade) não é erro: não há onde escrever.
   */
  async function escreverLinhaDoAgente(dados) {
    const pastaParaEscrever = pastaEfetiva(dados)
    if (!pastaParaEscrever || !existsSync(join(pastaParaEscrever, 'historico.md'))) return
    const papel = String(dados?.papel ?? '')
    const quem = NOME_DO_PAPEL[papel] ?? papel
    const momento = dados?.momento ? ` (${dados.momento})` : ''
    const frase =
      dados?.motivo === 'troca'
        ? `a bola passou para ${quem}${momento}`
        : dados?.motivo === 'retomada'
          ? `${quem} retomou a própria conversa${momento}`
          : `${quem} abriu esta etapa${momento}`
    const marcador = `<!-- historiador: agente ${papel} ${dados?.em ?? `n${++passagens}`} -->`
    if (jaTemMarcador(join(pastaParaEscrever, 'historico.md'), marcador)) return
    appendFileSync(join(pastaParaEscrever, 'historico.md'), `\n_${horaAgora()} — ${frase}._ ${marcador}\n`, 'utf8')
    emitir?.({ event: 'historiador-escreveu', tipo: 'agente', papel })
  }

  async function escreverHistoriaDaAtividade(tipo, dados, brutos) {
    const pastaParaChecar = pastaEfetiva(dados)
    if (!pastaParaChecar) throw new Error('sem pasta para escrever historico.md')
    const caminhoParaChecar = join(pastaParaChecar, 'historico.md')
    if (jaTemMarcador(caminhoParaChecar, MARCADOR_HISTORIA)) return
    const jaEscrito = existsSync(caminhoParaChecar) ? readFileSync(caminhoParaChecar, 'utf8') : ''
    const veredito = tipo === 'cancelamento' ? 'CANCELADA' : 'concluída'
    const prompt =
      `Escreva "${CHAVE_HISTORIA_ATIVIDADE}" para o historico.md — o resumo final desta atividade de código, ` +
      `que foi ${veredito}, em até ${LIMITE_HISTORIA_ATIVIDADE} caracteres: o que foi pedido, o caminho até o ` +
      `fim (as fases, o que deu certo, o que não), as decisões que importaram e por quê. Sem narrar intenção — ` +
      `descreva o que aconteceu. Comece a resposta com o título "${CHAVE_HISTORIA_ATIVIDADE}" e depois o texto.` +
      `\n\n---\nhistorico.md já escrito, seção por seção (pode estar truncado no início):\n` +
      `${jaEscrito.slice(-JANELA_CONTEXTO_HISTORIA) || '(vazio)'}` +
      `\n\n---\nÚltimos eventos da sessão (pode estar truncado no início):\n` +
      `${brutos.slice(-JANELA_CONTEXTO_HISTORIA) || '(nenhum evento novo capturado)'}`
    const resposta = await chamarHaiku(prompt)
    const corpo = resposta.texto
    if (!corpo) return
    // O modelo pode ou não repetir o título sozinho (pedimos, mas é prosa
    // gerada) — tira se veio, e o título + marcador entram sempre pela
    // MESMA linha daqui, nunca do texto gerado, para o marcador nunca
    // depender do que o modelo escreveu.
    const semTitulo = corpo.trim().startsWith(CHAVE_HISTORIA_ATIVIDADE)
      ? corpo.trim().slice(CHAVE_HISTORIA_ATIVIDADE.length).trim()
      : corpo.trim()
    // G.25 §10 item 4 — mesmo motivo das duas funções acima: resolve DE
    // NOVO depois do `await chamarHaiku`, nunca reusa o caminho de antes.
    const pastaNaHora = pastaEfetiva(dados)
    if (!pastaNaHora) throw new Error('sem pasta para escrever historico.md (sumiu de atividades/ e backlog/)')
    appendFileSync(
      join(pastaNaHora, 'historico.md'),
      `\n${CHAVE_HISTORIA_ATIVIDADE}\n\n${MARCADOR_HISTORIA}\n\n${semTitulo.slice(0, LIMITE_HISTORIA_ATIVIDADE)}\n`,
      'utf8'
    )
    emitir?.({ event: 'historiador-escreveu', tipo, ...comCusto(resposta) })
  }

  async function processarUmMarco(tipo, dados) {
    if (tipo === 'agente') return escreverLinhaDoAgente(dados)
    if (tipo === 'passagem') return escreverSecaoDePassagem(dados, eventosNovos({ consumir: false }))
    const brutos = eventosNovos()
    if (tipo === 'fase') return escreverSecaoDeFase(dados, brutos)
    if (tipo === 'review') return escreverSecaoDeReview(dados, brutos)
    if (tipo === 'conclusao' || tipo === 'cancelamento') return escreverHistoriaDaAtividade(tipo, dados, brutos)
    throw new Error(`marco desconhecido: "${tipo}"`)
  }

  /**
   * Fire-and-forget de propósito — quem chama (`ponte-arquiteta.mjs`) NUNCA
   * dá `await` nisto: a fila abaixo é quem serializa, e o valor de retorno
   * só existe para o teste seco poder aguardar um marco específico.
   */
  function aoMarco(tipo, dados) {
    pendentes++
    const vez = fila
      .then(() => processarUmMarco(tipo, dados))
      .catch((err) => {
        // "sem texto" (G.25 §8): só a mensagem do erro, nunca o conteúdo que
        // estava sendo processado — a mesma régua de privacidade que o resto
        // desta ponte já segue.
        emitir?.({ event: 'historiador-erro', tipo, mensagem: String(err?.message || err).slice(0, 300) })
      })
      .finally(() => {
        pendentes--
      })
    fila = vez
    return vez
  }

  /** Espera a fila esvaziar antes do `processo-fim` — nunca mais que `TIMEOUT_FECHAR_MS`. */
  async function fechar() {
    if (pendentes === 0) return
    // 10/11: o relógio do teto é desligado quando a fila esvazia antes — pendente, ele segurava o processo vivo até o fim do teto.
    let relogio
    await Promise.race([fila.catch(() => {}), new Promise((resolve) => { relogio = setTimeout(resolve, TIMEOUT_FECHAR_MS) })])
    clearTimeout(relogio)
  }

  return { aoMarco, fechar }
}
