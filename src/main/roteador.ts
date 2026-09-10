/**
 * Escolhe o modelo pela COMPLEXIDADE DA AÇÃO, não pelo tamanho da frase.
 *
 * A ideia (do Jean): cada pedido é, no fundo, um tipo de ação — conversar,
 * buscar no PC, buscar na web, usar um programa, mexer em código. Cada tipo
 * tem uma dificuldade própria, e o modelo deveria acompanhar.
 *
 * O problema é que o tipo da ação só se conhece DURANTE o turno: quando a
 * mensagem chega, ainda não se sabe se ela vai pesquisar ou editar código —
 * quem decide isso é o modelo, já rodando. Por isso a decisão acontece em
 * dois momentos:
 *
 * 1. Antes do turno, um palpite barato pelo texto (zero latência, zero custo).
 *    Uma avaliação por LLM aqui custaria 0,5–1,5 s em TODO turno, para
 *    economizar em alguns — inaceitável num orçamento de voz de ~2,4 s.
 * 2. Durante o turno, a chamada de ferramenta confirma ou corrige o palpite.
 *    Aí não é adivinhação: é a ação de verdade, vista antes de executar.
 *
 * A escalada é de mão única dentro do turno — subir de modelo no meio é
 * seguro, mas descer deixaria a resposta incoerente com o que já foi dito.
 */

export type Complexidade = 'baixa' | 'media' | 'alta'

const MODELO_POR_COMPLEXIDADE: Record<Complexidade, string> = {
  baixa: 'claude-haiku-4-5',
  media: 'claude-sonnet-5',
  alta: 'claude-opus-5'
}

const ORDEM: Complexidade[] = ['baixa', 'media', 'alta']

export function modeloDe(c: Complexidade): string {
  return MODELO_POR_COMPLEXIDADE[c]
}

export function maiorComplexidade(a: Complexidade, b: Complexidade): Complexidade {
  return ORDEM.indexOf(a) >= ORDEM.indexOf(b) ? a : b
}

/**
 * Complexidade da ação que uma ferramenta representa.
 *
 * É o sinal mais confiável que temos, porque descreve o que vai acontecer de
 * fato — não o que a frase parecia pedir.
 */
export function complexidadeDaFerramenta(ferramenta: string): Complexidade {
  // Decisão do Jean (2026-08-25): Opus fica reservado só para a GERAÇÃO DO
  // PLANO (definir_fases) — é ali que "chato, minucioso, pragmático" (G.7.6)
  // realmente compensa o custo.
  if (ferramenta === 'mcp__mikoshi__definir_fases') return 'alta'
  // Segunda decisão do mesmo dia: DESPACHAR trabalho para a ponte não exige
  // modelo — quem pensa é o executor (o Claude Code na máquina do projeto,
  // que consome a ASSINATURA do Jean, não a API). O turno da arquiteta aqui
  // é repassar o pedido e resumir a volta: Haiku dá conta, e é onde o
  // dinheiro de API realmente se economiza. Estas ferramentas ficam de fora
  // de qualquer escalada — caem no default 'baixa' lá embaixo:
  // trabalhar_no_projeto, executar_fase, discovery_projeto,
  // onboarding_projeto (nenhuma listada aqui de propósito).
  //
  // Controlar mouse e teclado: cada passo depende de interpretar uma tela e
  // decidir o próximo — errar aqui mexe no computador do Jean.
  if (
    ferramenta.startsWith('mcp__mikoshi__clicar') ||
    ferramenta.startsWith('mcp__mikoshi__digitar') ||
    ferramenta.startsWith('mcp__mikoshi__teclar') ||
    ferramenta === 'mcp__mikoshi__controlar_o_pc'
  ) {
    return 'alta'
  }
  // Editar arquivo é mais delicado que criar: precisa entender o que já está lá.
  if (ferramenta === 'Edit' || ferramenta === 'MultiEdit' || ferramenta === 'NotebookEdit') {
    return 'alta'
  }
  // Buscar e sintetizar, rodar comandos, ler tela: passo intermediário.
  if (
    ferramenta === 'WebSearch' ||
    ferramenta === 'WebFetch' ||
    ferramenta === 'Bash' ||
    ferramenta === 'PowerShell' ||
    ferramenta === 'Write' ||
    ferramenta === 'mcp__mikoshi__ver_a_tela' ||
    ferramenta === 'mcp__mikoshi__ouvir_o_pc'
  ) {
    return 'media'
  }
  // Ler arquivo, consultar memória, abrir programa, janela ativa: diretas.
  return 'baixa'
}

/**
 * Pedidos que envolvem MEXER em código — passo intermediário (Sonnet). Não
 * sobe a Opus: decisão do Jean (2026-08-25) de reservar o Opus só para a
 * geração do plano (`complexidadeDaFerramenta`, `definir_fases`).
 *
 * Sem `\b` no fim de propósito: as alternativas que são PREFIXOS (refator…,
 * implement…, compil…) nunca casariam, porque a borda de palavra exigiria que
 * o termo terminasse ali. Isso passou despercebido até um teste falhar — e
 * dois outros só passavam por acidente, casando com outra palavra da frase.
 */
const SINAIS_TECNICOS =
  /\b(?:c[óo]digo|codigo|reposit[óo]rio|repo\b|bug\b|refator|implement|compil|build\b|deploy|migra[çc][ãa]o|algoritmo|debug|stack\s*trace|pull\s*request)/i

/**
 * Substantivos que SOZINHOS não querem dizer nada.
 *
 * "projeto" derrubou a primeira medição: a pergunta "o que é a Fase 3 do nosso
 * projeto?" — conversa pura — foi parar no Opus. Palavra comum no dia a dia
 * aqui; só conta como sinal forte quando vem junto de um verbo de ação.
 */
const SUBSTANTIVO_FRACO =
  /\b(?:projeto|script|fun[çc][ãa]o|classe|componente|arquitetura|programa[çc][ãa]o|teste[s]?)\b/i

const VERBO_DE_ACAO =
  /\b(?:mexe|mex[ea]r|altera|alterar|muda|mudar|corrig|conserta|arruma|cria|criar|escrev|adiciona|remove|apaga|roda|rodar|executa|analisa|investiga|revisa|melhora|otimiza|trabalha|termina|continua|quebr|falh|erro)/i

/** Pede o modelo mais forte explicitamente — a palavra do Jean vence tudo. */
// `caprich\w*` (não `caprich` cru): o `\b` no fim da regex exigia borda logo
// após o "h", então "capricha"/"caprichar" NUNCA casaram — o ramo esteve
// quebrado desde a criação (mesma armadilha documentada em SINAIS_TECNICOS,
// que esta regex tinha escapado). Achado em 2026-08-25, testando a
// prioridade capricho > despacho-a-projeto.
const PEDIU_CAPRICHO =
  /\b(?:pensa\s+(?:com\s+calma|bem|direito)|caprich\w*|com\s+cuidado|analisa\s+(?:bem|a\s+fundo)|detalhadamente|opus|modelo\s+(?:forte|bom|melhor))\b/i

/** Pede rapidez — aceita o modelo mais leve de propósito. */
const PEDIU_RAPIDO = /\b(?:r[áa]pido|resumid[oa]|resposta\s+curta|s[óo]\s+me\s+diz|haiku)\b/i

/**
 * Sinais de que a resposta exige mais de um passo — foi exatamente onde o
 * Haiku falhou no roteiro ("me lembra daqui a 3 horas" exige calcular a hora
 * antes de agendar, e ele parou para perguntar as horas).
 */
const MULTIPLOS_PASSOS =
  /\b(?:daqui\s+a|em\s+\d+\s+(?:minuto|hora|dia)|depois\s+(?:de|que)|primeiro.*(?:depois|ent[ãa]o)|e\s+(?:depois|ent[ãa]o)\b|compar|entre\s+.*\s+e\s+|calcul|quanto\s+(?:tempo|falta)|diferen[çc]a\s+entre)/i

/**
 * O ESFORÇO (G.10.4, docs/G10-CONVERSA.md §10.4) — o roteador já escolhia o
 * MODELO pela complexidade; até 2026-09-09 nada escolhia o esforço, e todo
 * turno rodava no padrão do SDK (esforço alto, raciocínio adaptativo). O
 * achado do G.10 §2 mediu 2,1 a 3,3 s até o primeiro token, e 80% dessa
 * espera é o modelo pensando antes de dizer "bom dia" — pagar reflexão alta
 * numa conversa falada é o oposto do que uma resposta rápida pede.
 *
 * `EffortLevel` do SDK aceita mais tiers (`xhigh`, `max`) que este mapa não
 * usa — os três bastam para acompanhar `Complexidade`, e usar só três é o
 * que faz a tabela abaixo ficar auditável de cabeça.
 */
export type Esforco = 'low' | 'medium' | 'high'

const ESFORCO_POR_COMPLEXIDADE: Record<Complexidade, Esforco> = {
  baixa: 'low',
  media: 'medium',
  alta: 'high'
}

const ORDEM_ESFORCO: Esforco[] = ['low', 'medium', 'high']

/**
 * Turno por voz PUXA O ESFORÇO PARA BAIXO um tier (decisão do Jean, §10.4):
 * "latência percebida vale mais que profundidade numa conversa falada". Um
 * turno de texto usa o esforço cheio da complexidade; um turno por voz nunca
 * passa de 'medium', mesmo numa tarefa 'alta' — ela ainda escala para o Opus
 * (a FERRAMENTA continua correta), só pensa mais rápido antes de responder.
 * `baixa` já está no piso ('low') e não desce mais — não existe tier abaixo.
 *
 * `urgente` (G.10.6, docs/G10-CONVERSA.md §10.6, estágio 2 da escuta
 * permanente) é "o nome dela foi dito" — o próprio Jean chamando, não
 * conversa pega de raspão pelo microfone. O pedido era "o roteador recebe
 * um degrau a mais de esforço": em vez de inventar um QUARTO tier acima de
 * 'high' (que não existe — `ORDEM_ESFORCO` já é o teto), o degrau a mais é
 * relativo ao que um turno por voz normal receberia — `urgente` simplesmente
 * DESLIGA o puxão para baixo do parágrafo acima, devolvendo o esforço cheio
 * da complexidade. Continua no máximo igual ao de um turno de TEXTO da mesma
 * complexidade, nunca mais que isso: "prioridade" não é desculpa para gastar
 * mais do que ela gastaria escrevendo a mesma pergunta.
 */
export function esforcoDe(complexidade: Complexidade, porVoz: boolean, urgente = false): Esforco {
  const base = ESFORCO_POR_COMPLEXIDADE[complexidade]
  if (!porVoz || urgente) return base
  const idx = ORDEM_ESFORCO.indexOf(base)
  return ORDEM_ESFORCO[Math.max(0, idx - 1)]
}

/**
 * Nem todo modelo aceita o parâmetro `effort` — achado do G.10 (2026-09-09):
 * o Haiku 4.5 RECUSA a chamada com erro quando ele é enviado. O SDK expõe
 * essa informação de verdade — `ModelInfo.supportsEffort`/
 * `supportedEffortLevels` (`node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts:1271`,
 * pacote 0.3.238) — mas só em runtime, por `Query.supportedModels()`
 * (sdk.d.ts:2528), um control request que exige uma `Query` já existindo.
 * `palpitarComplexidade`/`decidirRoteamento` decidem o roteamento do
 * PRIMEIRO turno antes de qualquer `Query` existir (agent.ts,
 * `rotearPeloTexto`) — não é que a chamada seria lenta, é que a informação
 * literalmente não existe ainda nesse instante. E mesmo depois que a sessão
 * existe, `roteador.ts` continua de propósito sem importar o SDK nem nada
 * assíncrono (é por isso que `scripts/testar-esforco.mjs` bundla e chama
 * estas funções direto, sem rede, sem modelo) — buscar em runtime aqui
 * significaria ou tornar o roteador impuro, ou fazer o caminho quente
 * esperar por um control request, a mesma espera que a 10.4 existe para
 * cortar.
 *
 * Testado e confirmado: nenhum dos dois jeitos dá para fazer sem piorar o
 * que já foi consertado. A lista fica ESTÁTICA e por confirmação, não por
 * suposição (falha fechada, mesmo espírito do `risco.ts`): Sonnet 5 e Opus 5
 * entram porque são os ÚNICOS outros modelos que `MODELO_POR_COMPLEXIDADE`
 * usa — excluir os dois também deixaria a 10.4 inteira sem efeito prático,
 * já que 'baixa' (Haiku) nunca aceitaria o parâmetro de qualquer jeito. Um
 * modelo novo que entrar no roteador algum dia começa DE FORA desta lista,
 * por desenho — precisa ser confirmado e acrescentado de propósito, nunca
 * herdar suporte por semelhança de nome.
 *
 * O meio-termo que NÃO exige tornar o roteador impuro: `agent.ts`
 * (`verificarDerivaDeEsforco`) pergunta ao SDK uma vez, DEPOIS que a sessão
 * já iniciou, só para CONFERIR esta lista contra `ModelInfo.supportsEffort`
 * — nunca para decidir. Uma divergência vira `roteador-deriva-esforco` no
 * log, em vez de a lista aqui ficar errada em silêncio.
 */
const MODELOS_COM_EFFORT = new Set(['claude-sonnet-5', 'claude-opus-5'])

export function modeloAceitaEsforco(modelo: string): boolean {
  return MODELOS_COM_EFFORT.has(modelo)
}

/** Modelo + esforço para uma complexidade — uma verdade só (§0.3.2), usada tanto no palpite inicial quanto na escalada por ferramenta (agent.ts). `esforco` já sai `null` quando o modelo não aceita o parâmetro. `urgente` repassa para `esforcoDe` (G.10.6). */
export function decidirRoteamento(
  complexidade: Complexidade,
  porVoz: boolean,
  urgente = false
): { modelo: string; esforco: Esforco | null } {
  const modelo = modeloDe(complexidade)
  const esforco = modeloAceitaEsforco(modelo) ? esforcoDe(complexidade, porVoz, urgente) : null
  return { modelo, esforco }
}

/**
 * O marcador que `index.ts` (`MARCADOR_VOZ`) grudou no fim do texto quando a
 * pergunta foi dita em voz alta — mesma regex que já stripava o marcador
 * aqui dentro antes da 10.4, agora também a fonte de `porVoz` (ver o
 * comentário de `palpitarComplexidade`).
 */
const MARCADOR_VOZ_SUFIXO = /\s*\[voz\]\s*$/

/**
 * O marcador que `index.ts` (`MARCADOR_URGENTE`) grudou DEPOIS de
 * `MARCADOR_VOZ` (G.10.6, docs/G10-CONVERSA.md §10.6, estágio 2): "o nome
 * dela foi dito". Sempre acompanha `MARCADOR_VOZ` na prática — a escuta
 * permanente só marca urgência num turno que já é por voz — mas os dois são
 * lidos e removidos de forma independente aqui, pela mesma razão de sempre
 * (§0.3.2): um dia alguém pode querer marcar urgência sem o marcador de voz,
 * e a stripagem não deveria depender da ordem em que os dois foram colados.
 */
const MARCADOR_URGENTE_SUFIXO = /\s*\[urgente\]\s*$/

export type Palpite = {
  complexidade: Complexidade
  motivo: string
  fixado: boolean
  porVoz: boolean
  /** G.10.6: o nome dela foi dito — vira "um degrau a mais de esforço" (ver `esforcoDe`). */
  urgente: boolean
}

function escaparRegex(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * O texto menciona um projeto REGISTRADO (registro de projetos, G.7)?
 *
 * É o sinal de que o pedido vai ser delegado à ponte — e lá quem pensa é o
 * executor, consumindo a assinatura. O turno da arquiteta vira despacho, e
 * despacho roda no Haiku. Apelidos são slugs minúsculos ("dkt"); a
 * comparação ignora caixa e exige borda de palavra ("dkt" não casa com
 * "produkt"). Um apelido que seja palavra comum do dia a dia geraria falso
 * positivo — o custo disso é um turno no Haiku que talvez merecesse Sonnet,
 * e a escalada por ferramenta corrige se ele resolver agir localmente.
 */
function mencionaProjeto(texto: string, apelidos: string[]): string | null {
  for (const apelido of apelidos) {
    if (apelido.length < 2) continue
    if (new RegExp(`\\b${escaparRegex(apelido)}\\b`, 'i').test(texto)) return apelido
  }
  return null
}

/**
 * Palpite inicial pelo texto — barato e falível de propósito.
 *
 * O padrão é o modelo LEVE, e isso é uma correção de rumo. A primeira versão
 * começava no Sonnet "por segurança", mas como a escalada é de mão única, o
 * roteador só podia terminar igual ou mais caro que o Sonnet fixo — foi o que
 * a medição mostrou (US$0,41 contra US$0,30). Sem padrão barato não existe
 * economia; existe só um Sonnet com um desvio ocasional para o Opus.
 *
 * Começar barato é defensável porque a escalada acontece ANTES da ferramenta
 * rodar: se ela decide pesquisar na web, sobe para o Sonnet e é o Sonnet que
 * lê o resultado e responde. O que fica de fato no modelo leve é conversa e
 * consulta direta — onde ele acertou 9 de 10 na medição. A única falha foi um
 * pedido que exigia calcular a hora antes de agendar, e é exatamente isso que
 * MULTIPLOS_PASSOS intercepta aqui embaixo.
 *
 * `fixado` marca o caso em que o Jean pediu o modelo explicitamente; aí a
 * escalada por ferramenta não deve mexer.
 *
 * `porVoz` (G.10.4) é lido do MESMO marcador que já era stripado aqui antes
 * de qualquer análise (`MARCADOR_VOZ` de index.ts, ` [voz]` no fim do texto)
 * — uma verdade só (§0.3.2): em vez de index.ts guardar à parte "isto veio
 * por voz" e o roteador reconhecer o marcador para outra coisa (removê-lo do
 * texto), esta função lê o mesmo marcador nos dois sentidos. `urgente`
 * (G.10.6) é o mesmo esquema para ` [urgente]`.
 */
export function palpitarComplexidade(texto: string, apelidosDeProjetos: string[] = []): Palpite {
  const urgente = MARCADOR_URGENTE_SUFIXO.test(texto)
  const semUrgente = texto.replace(MARCADOR_URGENTE_SUFIXO, '')
  const porVoz = MARCADOR_VOZ_SUFIXO.test(semUrgente)
  const t = semUrgente.replace(MARCADOR_VOZ_SUFIXO, '').trim()

  if (PEDIU_CAPRICHO.test(t)) {
    return { complexidade: 'alta', motivo: 'o Jean pediu capricho', fixado: true, porVoz, urgente }
  }
  if (PEDIU_RAPIDO.test(t)) {
    return { complexidade: 'baixa', motivo: 'o Jean pediu rapidez', fixado: true, porVoz, urgente }
  }
  // Delegação a projeto registrado VENCE os sinais técnicos de propósito:
  // "cria um componente no dkt" menciona código, mas quem vai criar é o
  // executor na ponte (assinatura) — o turno daqui é despacho, e despacho
  // é Haiku (decisão do Jean, 2026-08-25). A escalada por ferramenta cobre
  // o caso raro de ela resolver agir localmente em vez de delegar.
  const projeto = mencionaProjeto(t, apelidosDeProjetos)
  if (projeto) {
    return {
      complexidade: 'baixa',
      motivo: `delega ao projeto "${projeto}" (o executor pensa)`,
      fixado: false,
      porVoz,
      urgente
    }
  }
  if (SINAIS_TECNICOS.test(t)) {
    return { complexidade: 'media', motivo: 'menciona código', fixado: false, porVoz, urgente }
  }
  // "projeto", "função", "teste" sozinhos são palavra de conversa. Só valem
  // como sinal forte acompanhados de um verbo de ação.
  if (SUBSTANTIVO_FRACO.test(t) && VERBO_DE_ACAO.test(t)) {
    return { complexidade: 'media', motivo: 'pede ação sobre o projeto', fixado: false, porVoz, urgente }
  }
  if (MULTIPLOS_PASSOS.test(t)) {
    return { complexidade: 'media', motivo: 'exige passo intermediário', fixado: false, porVoz, urgente }
  }
  return { complexidade: 'baixa', motivo: 'padrão leve, sobe se precisar', fixado: false, porVoz, urgente }
}
