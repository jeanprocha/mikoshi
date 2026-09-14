import { detectarChamado, levenshtein, normalizar } from './chamado'

/**
 * A ESCUTA PERMANENTE — SIMPLIFICADA (2026-09-09, decisão do Jean depois de
 * testar ao vivo o desenho de três estágios que docs/G10-CONVERSA.md §10.6
 * descrevia: "vamos fazer o seguinte, ela escuta e responde a tudo!"). Ele
 * trabalha sozinho e de fone, então "sempre que eu falar é com ela" deixou
 * de ser uma aproximação — é a regra.
 *
 * O QUE ESTE ARQUIVO NÃO FAZ MAIS, e por quê:
 *
 *  - NÃO classifica em para-ela/pensando-alto/outra-pessoa. Não existe mais
 *    triagem por Haiku aqui. Toda fala que sobra dos filtros abaixo vira
 *    turno — sem perguntar a nenhum modelo se "era para ela".
 *  - NÃO consulta o teto de interrupções de `iniciativas.ts` para nada que
 *    o Jean disse. Ver o comentário grande mais abaixo — é o achado do dia
 *    de hoje, e o motivo pelo qual isto NUNCA deveria voltar por engano.
 *  - NÃO guarda um buffer rolante de contexto. Toda fala virando turno quer
 *    dizer que o histórico da CONVERSA já é a memória — não existe mais
 *    "o que ela ouviu sem responder" para arrastar para o próximo turno.
 *  - NÃO age calada por conta própria (o "pensando-alto" que criava lembrete
 *    ou anotava sem falar). As ferramentas de iniciativa (`anotar_iniciativa`,
 *    `criar_lembrete`, `guardar_para_a_volta`) continuam existindo — ela
 *    ainda pode usá-las, por conta própria, dentro de um turno normal, pelo
 *    que o system prompt já ensina. O que sai é só o CAMINHO ESPECIAL que
 *    este arquivo tinha para chamá-las sem que houvesse turno nenhum.
 *
 * O QUE FICA, porque o motivo é técnico e não preferência:
 *
 *  1. FILTRO DE ECO (custo zero, roda sempre). A própria voz dela voltando
 *     pelo microfone precisa continuar sendo descartada: o cancelamento de
 *     eco do Chromium está desligado de propósito em `gravador.ts` (usava
 *     loopback do sistema e vazava áudio de vídeo), então sem este filtro
 *     ela transcreveria a si mesma e entraria em laço. Comparado contra as
 *     sentenças que ELA MESMA acabou de mandar para `falar()`
 *     (`registrarFalaIniciada`/`registrarFalaConfirmada`, chamadas por
 *     index.ts no MESMO lugar que já sabia esse texto — nunca uma terceira
 *     cópia do que ela disse).
 *  2. FRAGMENTO SEM CONTEÚDO e TRANSCRIÇÃO INCOERENTE (custo zero). Evita
 *     turno vazio ou alucinação do Whisper em ruído/música.
 *  3. `duranteFala` (ver o comentário "ESCOPO" mais abaixo) — não é mais uma
 *     guarda que IMPEDE `processar` de rodar enquanto ela fala (era assim
 *     até a G.10.8); hoje só decide, em `index.ts`, se um turno vira
 *     INTERRUPÇÃO (`cortar()`) ou turno normal — a decisão em si continua
 *     sendo só deste arquivo, dos mesmos filtros.
 *
 * O QUE ENTRA DE NOVO nesta reescrita:
 *
 *  - MODO DISCRETO só deixa o NOME virar turno (`EXCECAO_DISCRETO_SO_NOME`
 *    abaixo) — exceção proposta por julgamento, não pedida pelo Jean; ver o
 *    comentário da constante.
 *  - FRASE VELHA é descartada, não respondida tarde (`LIMITE_IDADE_MS`).
 *  - `escuta-decisao`: um evento POR FRASE OUVIDA (`registrar`, mais abaixo)
 *    — antes só existia `escuta-custo` agregado por hora, e numa sessão de
 *    teste curta isso não deixa rastro nenhum para investigar.
 *
 * O nome ("Mikoshi, ...") continua significando só urgência: vira turno com
 * `urgente: true`, e o roteador (`roteador.ts`, `esforcoDe`) lê isso para
 * não puxar o esforço para baixo — não é mais porta para nada, porque não
 * há mais porta.
 */

// --- O filtro de eco -------------------------------------------------------

/** Quanto tempo, depois do fim estimado/confirmado de uma fala dela, uma transcrição ainda pode ser eco (folga curta pedida pelo plano). */
const FOLGA_ECO_MS = 1500
/** Se `registrarFalaConfirmada` nunca chegar (turno cortado, reprodutor não confirmou), até quanto tempo depois do início uma fala ainda é considerada "em andamento" — generoso o bastante para a maior sentença falada de uma vez, sem virar memória permanente. */
const ESTIMATIVA_DURACAO_FALA_MS = 8000
/** Poda `falasDela` bem depois da maior janela de eco possível — não é "uma terceira cópia do que ela disse" (ver comentário do topo): é só o suficiente para comparar o eco, e morre sozinho em segundos. */
const MARGEM_RETENCAO_FALA_MS = ESTIMATIVA_DURACAO_FALA_MS + FOLGA_ECO_MS + 5_000

/**
 * Acima disto, duas transcrições contam como "a mesma frase" (pequena
 * variação de grafia do Whisper é normal, ver chamado.ts).
 *
 * Era 0,72 até a G.10.8 (docs/G10-CONVERSA.md §10.8, full-duplex) medir
 * contra a voz de PRODUÇÃO de hoje (mistura af_nova:0,15 sobre pf_dora,
 * velocidade 0,85 — sidecar.py, decisão de ouvido do Jean em 2026-09-09):
 * `voice/_medir_eco_voz_nova.py`, 10 frases típicas sintetizadas e
 * transcritas de volta pelo mesmo Whisper do sidecar — 9 saíram com
 * similaridade 0,966-1,000, mas "Mikoshi, que horas são?" voltou "Mikoshi e
 * que oração?" (0,714), ABAIXO do limiar antigo. Por isso 0,65: folga real
 * sobre o pior caso medido (0,714 − 0,65 ≈ 0,06), sem abrir mão de filtrar
 * fala genuinamente diferente — o teto continua alto o bastante porque quem
 * de fato protege contra falso positivo é a JANELA DE TEMPO de `ehVozDela`
 * (a folga curta depois do fim da fala dela), não este número sozinho.
 */
const LIMIAR_SIMILARIDADE_ECO = 0.65

const MIN_CARACTERES_UTEIS = 4
/** Interjeições e muletas que sozinhas não carregam pedido nenhum — distinto do ENCHIMENTO de chamado.ts (aquele tolera prefixo antes do nome; este decide se a frase INTEIRA está vazia). */
const PALAVRAS_SEM_CONTEUDO = new Set([
  'e', 'ah', 'eh', 'ai', 'oh', 'hum', 'hm', 'uh', 'tipo', 'entao', 'ne', 'ok',
  'ta', 'pois', 'bem', 'la', 'ali', 'isso', 'aquilo', 'oi'
])

/** Uma das sentenças que ELA falou recentemente — alimentado por index.ts nos DOIS pontos que já sabiam esse texto (nunca uma cópia nova). */
export type FalaDela = { texto: string; inicioMs: number; fimMs: number | null }

/** Diferença normalizada (0 a 1, 1 = idêntico) entre dois textos — mesma distância de chamado.ts (`levenshtein`), reusada, não reimplementada. */
export function similaridade(a: string, b: string): number {
  const na = normalizar(a)
  const nb = normalizar(b)
  if (!na && !nb) return 1
  if (!na || !nb) return 0
  const dist = levenshtein(na, nb)
  return 1 - dist / Math.max(na.length, nb.length)
}

/** A transcrição é a própria voz dela voltando pelo microfone (dentro da janela em que ela falava + folga curta)? */
export function ehVozDela(texto: string, falasDela: readonly FalaDela[], agoraMs: number): boolean {
  for (const fala of falasDela) {
    const fimJanela = (fala.fimMs ?? fala.inicioMs + ESTIMATIVA_DURACAO_FALA_MS) + FOLGA_ECO_MS
    if (agoraMs < fala.inicioMs || agoraMs > fimJanela) continue
    if (similaridade(texto, fala.texto) >= LIMIAR_SIMILARIDADE_ECO) return true
  }
  return false
}

/** Fragmento curto demais ou só interjeição/muleta — sem conteúdo para julgar nada. */
export function ehFragmentoSemConteudo(texto: string): boolean {
  const norm = normalizar(texto)
  if (norm.length < MIN_CARACTERES_UTEIS) return true
  const palavras = norm.split(' ').filter(Boolean)
  const uteis = palavras.filter((p) => !PALAVRAS_SEM_CONTEUDO.has(p))
  return uteis.length === 0
}

/**
 * Cheira a alucinação de transcrição (ruído/música virando texto) — muita
 * repetição da mesma palavra em pouca variedade, ou uma palavra repetida
 * várias vezes seguidas. Frases curtas (< 3 palavras) já caíram no filtro
 * anterior e não passam por aqui.
 */
export function pareceIncoerente(texto: string): boolean {
  const palavras = normalizar(texto).split(' ').filter(Boolean)
  if (palavras.length < 3) return false
  const unicas = new Set(palavras)
  if (unicas.size / palavras.length < 0.35) return true
  let seguidas = 1
  for (let i = 1; i < palavras.length; i++) {
    seguidas = palavras[i] === palavras[i - 1] ? seguidas + 1 : 1
    if (seguidas >= 4) return true
  }
  return false
}

// --- O "tchau" fantasma: alucinações conhecidas do Whisper em PT-BR --------

/**
 * G.24 §2.2 (docs/G24-ANALISE-DE-USO-E-UX.md): diante de silêncio ou ruído
 * ambiente, o Whisper local não fica calado — ele ALUCINA texto, e em PT-BR
 * quase sempre a mesma dúzia de frases (o mesmo viés visto em legendas
 * automáticas de vídeo, o corpus mais próximo do que o modelo treinou para
 * "áudio sem fala"). A pior delas, "Tchau, tchau.", passou pelos filtros
 * acima 93 vezes em 4 dias de escuta contínua (evento `escuta-decisao`,
 * `passou: true`, `comNome: false`, `tamanho: 13`) — 31% de todo o custo de
 * conversa do período, cada uma virando turno pago, resposta FALADA e uma
 * sessão nova, a Mikoshi se despedindo de ninguém. `ehFragmentoSemConteudo`
 * não pega (a frase tem conteúdo de verdade, não é lixo) e `pareceIncoerente`
 * só examina frases de três palavras ou mais ("tchau tchau" são só duas).
 *
 * Frases pré-normalizadas (sem acento/pontuação, minúsculas — mesma forma
 * que `normalizar` produz) para comparar direto, sem reprocessar a lista a
 * cada frase ouvida. Uma frase da lista NUNCA vira turno sem o nome dela —
 * ver `ehAlucinacaoWhisper` e o motivo `'alucinacao'` em `processar`.
 */
const ALUCINACOES_WHISPER = new Set([
  'tchau tchau',
  'tchau',
  'obrigado',
  'obrigada',
  'obrigado por assistir',
  'ate a proxima',
  'ate mais',
  'legendas pela comunidade amara org',
  'inscreva se no canal',
  'valeu',
  'boa noite',
  'amem',
  'hmm'
])

/** Remove repetições consecutivas ("tchau tchau tchau" → "tchau") — o Whisper às vezes repete a mesma alucinação várias vezes seguidas em vez de uma só. */
function colapsarRepeticoes(palavras: readonly string[]): string {
  const out: string[] = []
  for (const p of palavras) {
    if (out.length === 0 || out[out.length - 1] !== p) out.push(p)
  }
  return out.join(' ')
}

/**
 * A frase INTEIRA é (ou é uma repetição de) uma das alucinações clássicas do
 * Whisper para silêncio/ruído — não uma frase real com essas palavras dentro
 * ("obrigado" sozinho cai aqui; "obrigado pela ajuda com o deploy" não, tem
 * conteúdo além da alucinação).
 */
export function ehAlucinacaoWhisper(texto: string): boolean {
  const norm = normalizar(texto)
  if (!norm) return false
  if (ALUCINACOES_WHISPER.has(norm)) return true
  const colapsada = colapsarRepeticoes(norm.split(' ').filter(Boolean))
  return colapsada !== norm && ALUCINACOES_WHISPER.has(colapsada)
}

// --- Ociosidade: frase curta sem nome, com o Jean fora do PC ---------------

/** Até quantas palavras uma frase SEM NOME ainda conta como "curta" para o filtro de ociosidade (item 2, G.24 A1) — acima disso, mesmo com o PC ocioso, ela vira turno normalmente (guarda o comportamento de sempre para frases longas). */
const MAX_PALAVRAS_FRASE_CURTA_OCIOSA = 3

function contarPalavras(texto: string): number {
  return normalizar(texto).split(' ').filter(Boolean).length
}

// --- Modo discreto: exceção proposta ---------------------------------------

/**
 * Numa reunião ou com a tela cheia (`contexto.discreto`), o Jean está
 * falando com OUTRAS PESSOAS — "tudo que eu falo é com ela" deixa de ser
 * verdade justamente ali. Isto é julgamento meu (2026-09-09), não pedido
 * dele: ele disse "ela escuta e responde a tudo", sem falar de reunião. Por
 * segurança, em modo discreto só o NOME ainda vira turno (a resposta
 * também não é FALADA nesse caso — `falar()` em index.ts já recusa sozinha
 * quando `contexto.discreto` é verdadeiro — mas o turno em si, sem isto,
 * ainda apareceria escrito no chat e consumiria um turno de modelo por
 * cada frase de uma reunião).
 *
 * Para desligar esta exceção (voltar a "tudo vira turno, mesmo em
 * reunião"), troque para `false` — uma linha, de propósito.
 */
const EXCECAO_DISCRETO_SO_NOME = true

// --- Frase velha: descartada, não respondida tarde -------------------------

/**
 * Acima disto (fim da fala → o instante em que `processar` decide), a frase
 * é descartada como `velha` em vez de virar turno. Decisão do Jean,
 * 2026-09-09: responder uma pergunta de um minuto atrás é PIOR do que ficar
 * quieta — ele nem lembra mais o que perguntou, e a resposta cai fora de
 * contexto no meio de outra coisa.
 *
 * 25s cobre a transcrição (algumas centenas de ms, medido em `voz-latencia`)
 * com uma folga generosa para qualquer fila/IPC no caminho, sem deixar a
 * Mikoshi comentar algo que já saiu do assunto. Não é o limite que EXPLICA
 * o "um minuto" relatado — a investigação de 2026-09-09 (ver o commit desta
 * mudança) aponta a causa mais provável para a triagem por Haiku que este
 * arquivo tinha e que SAIU (uma chamada de rede por frase sem nome, disparada
 * sem fila nenhuma por frase — `voz:ambiente` em index.ts é fire-and-forget).
 * Esta constante é a rede de segurança para quando, por qualquer outro
 * motivo, o atraso voltar a acontecer.
 */
const LIMITE_IDADE_MS = 25_000

// --- O TETO DE INTERRUPÇÕES NÃO GOVERNA MAIS ESTE CAMINHO -------------------
//
// Achado em campo, 2026-09-09 (o teste ao vivo que motivou esta reescrita
// inteira): o Jean falou cinco perguntas em sequência, sem dizer o nome dela
// em três delas. A versão anterior deste arquivo tratava CADA pergunta sem
// nome como "ela não foi chamada, então responder agora é interromper de
// verdade" e cobrava do MESMO teto (`iniciativas.ts`, 3/hora) que existe para
// impedir a INICIATIVA PRÓPRIA dela — avisos de vigia, o relato da volta, o
// briefing da manhã — de virar tagarelice. Na terceira pergunta sem nome, o
// teto estourou e ela ficou muda, sem avisar por quê: o log real da sessão
// (~/Mikoshi/logs/2026-09-09.jsonl, evento `iniciativa-interrupcao`,
// 22:32–22:35) mostra exatamente três interrupções registradas e nenhuma
// depois — o sintoma que o Jean descreveu ("falei umas 4/5 vezes e ela ficou
// muda depois da terceira").
//
// O erro foi de ESPECIFICAÇÃO, não de código: responder ao que ELE PERGUNTOU
// nunca deveria contar como "ela interrompendo por conta própria" — é
// exatamente o oposto do que o teto existe para impedir. Por isso este
// arquivo, na reescrita de 2026-09-09, PAROU de chamar `podeInterromper` /
// `registrarInterrupcao` / `guardarParaAVolta` para qualquer fala do Jean —
// nem sem nome, nem depois de qualquer outro estágio. O teto continua de pé,
// sem uma linha alterada, em `iniciativas.ts`, e continua sendo consultado
// por quem fala sem ter sido chamada (briefingManha.ts, os avisos de
// iniciativa) — só não por aqui.
//
// Se um dia alguém achar que "simplificar" é fazer este arquivo voltar a
// consultar o teto para uma pergunta do Jean: não. Este comentário (e o log
// de 2026-09-09) é o motivo.

// --- O serviço --------------------------------------------------------------

export type DecisaoEscuta = { tipo: 'nada' } | { tipo: 'turno'; texto: string; urgente: boolean }

/** Por que uma frase foi descartada — os únicos motivos que existem hoje. */
export type MotivoDescarte =
  | 'eco'
  | 'alucinacao'
  | 'vazia'
  | 'incoerente'
  | 'ociosidade'
  | 'discreto-sem-nome'
  | 'velha'

type LogLike = { write: (evento: string, dados?: Record<string, unknown>) => void }

/**
 * Os dois tempos que `index.ts` consegue medir no caminho de hoje, sem tocar
 * `gravador.ts`/preload (fora do escopo desta reescrita — ver o comentário de
 * `LIMITE_IDADE_MS`): `chegadaMs` é quando o áudio da frase chegou ao main
 * process (medido ali, antes de chamar `voz.transcrever`); `sttMs` é quanto a
 * transcrição em si custou. `total_ms` no log (`agoraMs - chegadaMs`) inclui
 * `sttMs` mais o que sobra de fila/IPC — a diferença entre os dois é o que
 * separa "a transcrição é lenta" de "algo antes ou depois dela está lento".
 */
export type TemposEscuta = { chegadaMs: number; sttMs: number }

type Opcoes = {
  log?: LogLike
  agora?: () => Date
  /**
   * G.24 §2.2/A1: "o PC está ocioso agora?" — usada só pelo motivo
   * `'ociosidade'` (frase curta sem nome). Opcional e injetada de fora
   * (`index.ts`, com `powerMonitor.getSystemIdleTime()`) pelo MESMO motivo de
   * `agora`/`log`: este arquivo continua sem `electron` (ver o comentário da
   * classe). Sem a função, `ociosidade` nunca dispara — comportamento antigo
   * preservado para quem instancia sem passar nada (os testes, por exemplo).
   */
  ocioso?: () => boolean
}

/**
 * O serviço da escuta permanente. Sem `electron` de propósito (mesmo motivo
 * de `iniciativas.ts`/`briefingManha.ts`): `index.ts` decide QUANDO chamar
 * `processar` (olhando `duranteFala`/mudo) e o que fazer com a `DecisaoEscuta`
 * que volta (só ele sabe montar um turno de verdade — `enviarAoAgente`, o
 * divisor de sentenças, o `AgentService`).
 */
export class EscutaService {
  private falasDela: FalaDela[] = []
  private agora: () => Date
  private ocioso: () => boolean

  constructor(private opts: Opcoes) {
    this.agora = opts.agora ?? ((): Date => new Date())
    this.ocioso = opts.ocioso ?? ((): boolean => false)
  }

  // --- Fala DELA (filtro de eco) -------------------------------------------

  /** Chamado por index.ts (`falarSentenca`) sempre que uma sentença é mandada para `falar()` — o MESMO texto que já ia para o TTS, não uma cópia nova. */
  registrarFalaIniciada(texto: string, quandoMs: number): void {
    this.falasDela.push({ texto, inicioMs: quandoMs, fimMs: null })
    this.podarFalasDela(quandoMs)
  }

  /** Chamado por index.ts (canal `voz:sentenca-tocada`) quando o reprodutor confirma que aquela sentença tocou até o fim. */
  registrarFalaConfirmada(texto: string, quandoMs: number): void {
    // Casa pelo TEXTO (não por índice/posição): várias sentenças podem estar
    // "em voo" ao mesmo tempo (fila FIFO de voice.ts) — pega a mais antiga
    // ainda sem fim marcado, que é a que terminou primeiro.
    for (const fala of this.falasDela) {
      if (fala.texto === texto && fala.fimMs === null) {
        fala.fimMs = quandoMs
        break
      }
    }
    this.podarFalasDela(quandoMs)
  }

  private podarFalasDela(agoraMs: number): void {
    const limite = agoraMs - MARGEM_RETENCAO_FALA_MS
    this.falasDela = this.falasDela.filter((f) => f.inicioMs >= limite)
  }

  // --- Instrumentação (item 1 da entrega de 2026-09-09) --------------------

  /**
   * Um evento por frase ouvida — nunca o texto integral (§5 de
   * docs/G10-CONVERSA.md, o compromisso de privacidade da escuta permanente):
   * no máximo os 40 primeiros caracteres, e só quando a decisão foi
   * DESCARTAR, para o Jean auditar um falso negativo (algo que devia ter
   * virado turno e não virou) sem o log guardar em disco tudo que é dito
   * perto do microfone.
   */
  private registrar(
    passou: boolean,
    texto: string,
    comNome: boolean,
    agoraMs: number,
    tempos: TemposEscuta | undefined,
    motivo?: MotivoDescarte
  ): void {
    this.opts.log?.write('escuta-decisao', {
      passou,
      motivo: motivo ?? null,
      comNome,
      tamanho: texto.length,
      stt_ms: tempos?.sttMs ?? null,
      // `agoraMs` é o relógio do CHAMADOR (o `agoraMs` recebido por
      // `processar`, não `this.agora()`) — de propósito: um teste que injeta
      // tempos artificiais precisa que a conta bata com o que ele passou, e
      // em produção os dois são a mesma coisa (index.ts sempre chama com
      // `Date.now()`).
      total_ms: tempos ? agoraMs - tempos.chegadaMs : null,
      ...(motivo ? { trecho: texto.slice(0, 40) } : {})
    })
  }

  /**
   * G.10.11 (docs/G10-CONVERSA.md §10.11) — os MESMOS filtros baratos de
   * `processar` (eco, fragmento vazio, incoerente, modo discreto sem nome),
   * aplicados a um texto PARCIAL de uma fala do modo AMBIENTE que ainda está
   * ACONTECENDO (a especulação, `especulacao.ts`, via index.ts). É o risco
   * real de estender a especulação ao ambiente: sem isto, um texto parcial
   * que é só o ECO da própria voz dela (o cancelador de eco do Chromium está
   * desligado de propósito, ver o comentário do topo do arquivo) dispararia
   * um turno adiantado em cima de si mesma — exatamente o laço que o filtro
   * de eco existe para impedir.
   *
   * Duas diferenças de propósito para `processar`, as duas de propósito:
   *  - NÃO checa frase velha (`LIMITE_IDADE_MS`): não faz sentido para um
   *    texto de uma fala que ainda está em andamento agora mesmo.
   *  - NÃO grava `escuta-decisao`: esse log é "um evento por FRASE OUVIDA"
   *    (ver o comentário do topo do arquivo) — a frase final, quando chegar,
   *    ainda passa por `processar` e loga do jeito de sempre; logar aqui
   *    também duplicaria o evento para a MESMA frase, só que fatiada.
   *
   * Devolve só o motivo (ou `null` se passou) — quem decide o que fazer com
   * isso (descartar a especulação, seguir sem disparar) é o chamador.
   */
  filtrarParcial(texto: string, agoraMs: number, discreto: boolean): MotivoDescarte | null {
    if (ehVozDela(texto, this.falasDela, agoraMs)) return 'eco'
    if (ehFragmentoSemConteudo(texto)) return 'vazia'
    if (pareceIncoerente(texto)) return 'incoerente'
    if (EXCECAO_DISCRETO_SO_NOME && discreto && !detectarChamado(texto).chamou) return 'discreto-sem-nome'
    return null
  }

  /**
   * O ponto de entrada único: uma frase transcrita pela escuta ambiente —
   * COM ou SEM ela estando falando no momento (G.10.8, ver o comentário
   * "ESCOPO" abaixo: `index.ts` chama isto sempre, `duranteFala` só decide
   * se um turno vira INTERRUPÇÃO). Devolve o que `index.ts` deve fazer:
   * nada, ou um turno (com o texto já sem o nome, se veio com ele, e a
   * urgência decidida).
   *
   * `tempos`, quando o chamador consegue medir (ver `TemposEscuta`), alimenta
   * o log de instrumentação E a checagem de frase velha (`LIMITE_IDADE_MS`).
   * Sem ele — testes, ou um caminho que não mede —, o log sai com os tempos
   * em `null` e a checagem de idade não roda (não há como saber se é velha
   * sem saber quando chegou).
   */
  async processar(
    textoTranscrito: string,
    agoraMs: number = this.agora().getTime(),
    discreto = false,
    tempos?: TemposEscuta
  ): Promise<DecisaoEscuta> {
    const texto = textoTranscrito.trim()
    if (!texto) return { tipo: 'nada' }

    // Calculado uma vez, usado tanto na lógica quanto no log — mesmo quando a
    // frase é descartada antes de decidir nada sobre o nome, é informação
    // barata (regex, sem modelo) e útil para auditar um falso negativo.
    const { chamou, comando } = detectarChamado(texto)

    // --- filtro sem modelo, custo zero, roda sempre -----------------------
    if (ehVozDela(texto, this.falasDela, agoraMs)) {
      this.registrar(false, texto, chamou, agoraMs, tempos, 'eco')
      return { tipo: 'nada' }
    }
    // G.24 §2.2/A1: a alucinação clássica do Whisper para silêncio/ruído
    // ("Tchau, tchau.", entre outras — ver ALUCINACOES_WHISPER) TEM conteúdo
    // (não cai em `ehFragmentoSemConteudo`) e costuma ser curta demais para
    // `pareceIncoerente` (que só examina 3+ palavras) — checada ANTES dos
    // dois, com o próprio nome como única saída.
    if (!chamou && ehAlucinacaoWhisper(texto)) {
      this.registrar(false, texto, chamou, agoraMs, tempos, 'alucinacao')
      return { tipo: 'nada' }
    }
    if (ehFragmentoSemConteudo(texto)) {
      this.registrar(false, texto, chamou, agoraMs, tempos, 'vazia')
      return { tipo: 'nada' }
    }
    if (pareceIncoerente(texto)) {
      this.registrar(false, texto, chamou, agoraMs, tempos, 'incoerente')
      return { tipo: 'nada' }
    }

    // G.24 §2.2/A1: uma frase CURTA sem nome só passa se o Jean estiver de
    // fato ali — com o PC ocioso (`this.ocioso()`), o custo/risco de um
    // falso positivo (ruído, TV, outra pessoa) sobe e o retorno de responder
    // cai a zero (não tem quem ouça). Frase comprida guarda o comportamento
    // de sempre — é o texto mais barato de errar por excesso de cautela.
    if (!chamou && contarPalavras(texto) <= MAX_PALAVRAS_FRASE_CURTA_OCIOSA && this.ocioso()) {
      this.registrar(false, texto, chamou, agoraMs, tempos, 'ociosidade')
      return { tipo: 'nada' }
    }

    // --- modo discreto: só o nome vira turno (exceção proposta) -----------
    if (EXCECAO_DISCRETO_SO_NOME && discreto && !chamou) {
      this.registrar(false, texto, chamou, agoraMs, tempos, 'discreto-sem-nome')
      return { tipo: 'nada' }
    }

    // --- frase velha: descartada, não respondida tarde ---------------------
    // Vale para NOMEADA e não-nomeada: responder tarde a "Mikoshi, que horas
    // são" é igualmente pior do que ficar quieta.
    if (tempos && agoraMs - tempos.chegadaMs > LIMITE_IDADE_MS) {
      this.registrar(false, texto, chamou, agoraMs, tempos, 'velha')
      return { tipo: 'nada' }
    }

    // --- vira turno ---------------------------------------------------------
    // Sem triagem: tudo que sobrou dos filtros acima é dele falando com ela.
    // O nome, quando veio, só decide DUAS coisas — nenhuma delas é "se ela
    // ouve": o texto do comando (sem o nome na frente) e `urgente` (o
    // roteador sobe um degrau de esforço, `esforcoDe` em roteador.ts). Sem o
    // teto de interrupções: ver o comentário grande acima ("O TETO DE
    // INTERRUPÇÕES NÃO GOVERNA MAIS ESTE CAMINHO").
    this.registrar(true, texto, chamou, agoraMs, tempos)
    return { tipo: 'turno', texto: chamou ? comando : texto, urgente: chamou }
  }
}

// ESCOPO — G.10.8 (docs/G10-CONVERSA.md §10.8, full-duplex, 2026-09-10):
// ATÉ AQUI, este comentário dizia que `processar` nunca era chamado enquanto
// ela fala — `index.ts` usava `detectarChamado` direto (maxPosicao 0, só o
// nome como primeira palavra), por medo de o filtro de eco comparar a
// própria fala em andamento contra si mesma tarde demais. Investigando para
// esta entrega: a janela de `ehVozDela` (`FOLGA_ECO_MS` depois do fim
// ESTIMADO ou confirmado da fala, `ESTIMATIVA_DURACAO_FALA_MS` quando ainda
// não confirmou) já cobre com folga o caso de chamar `processar` NO MEIO da
// fala dela — o "agora" de uma transcrição que chega enquanto ela ainda fala
// está sempre dentro dessa janela, nunca depois. O medo original era sobre a
// FOLGA DE SIMILARIDADE, não sobre a janela de tempo — e essa folga foi
// medida e apertada nesta mesma entrega (`LIMIAR_SIMILARIDADE_ECO`, ver a
// constante e `voice/_medir_eco_voz_nova.py`, contra a voz de produção de
// hoje). Por isso `index.ts` (`voz:ambiente`) agora chama `processar` SEMPRE
// — com `duranteFala` ou sem —, e qualquer turno que sobrar dos filtros
// interrompe ela (`cortar()`) quando `duranteFala` for verdadeiro. Este
// arquivo continua sem saber nada de interrupção (isso é do `index.ts`,
// `cortar()`) — só filtra, do mesmo jeito, os dois casos.
