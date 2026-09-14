// Contrato compartilhado entre main, preload e renderer.

export type ToolRequest = {
  id: string
  toolName: string
  input: Record<string, unknown>
  /** Frase pronta do SDK, ex.: "Claude quer executar Get-Date" */
  title?: string
  /** Rótulo curto, ex.: "Executar comando" */
  displayName?: string
  description?: string
  /** Por que esta ação não pôde ser desfeita automaticamente. */
  motivo?: string
}

export type VozEstado = 'parado' | 'carregando' | 'pronto' | 'erro'

/**
 * G.14 onda 3 (docs/G14-AUDITORIA.md §11c) — as preferências que hoje só
 * existiam como env var, agora com controle na aba CONFIGURAÇÃO. Espelha
 * `Preferencias` de `src/main/preferencias.ts` — uma verdade só (§0.3.2), este
 * tipo existe aqui só porque `shared/types.ts` é o contrato entre main e
 * renderer, e `preferencias.ts` (main) importaria `electron` transitivamente
 * se o tipo morasse só lá. `'auto'` é o roteador decidindo por turno (padrão).
 */
export type ModeloPreferido = 'auto' | 'haiku' | 'sonnet' | 'opus'

export type Preferencias = {
  versao: 2
  /** G.19 — quantos assuntos ela mantém abertos no contexto ao mesmo tempo (1–5; padrão 3). */
  assuntosAbertosMax: number
  /** G.19 — minutos sem fala sobre um assunto até o main fechá-lo (2–120; padrão 10). */
  assuntoOciosoMin: number
  /** G.19 — dias que um assunto fica na lista da tela depois de tocado (1–60; padrão 7). */
  assuntosRecentesDias: number
  /** G.20 §4 (decisão do Jean): o que o atalho global Ctrl+Espaço faz — abre o menu de comandos (padrão) ou o push-to-talk de antes. */
  atalhoCtrlEspaco: 'comandos' | 'falar'
  /**
   * G.24 §3.E (docs/G24-ANALISE-DE-USO-E-UX.md §3.E, "o filtro de fala da
   * Arquiteta"): `'marcos'` (padrão) — só pergunta/marco/achado chegam ao
   * chat e à fala; narração (a maioria, ~50 textos por atividade) fica só na
   * LINHA DO TEMPO, dentro de "ver tudo". `'tudo'` — nada é podado, como
   * sempre foi. O espelho e a LINHA DO TEMPO recebem os quatro tipos
   * SEMPRE, os dois valores só decidem o que sai do `trabalho.ts` para o
   * chat/fala (ver `case 'texto'`, `TrabalhoService`).
   */
  arquitetaNoChat: 'marcos' | 'tudo'
  modelo: ModeloPreferido
  especulacao: boolean
  backchannel: boolean
}

/** Snapshot do que está acontecendo no PC agora — ver contexto.ts (G.5). */
export type ResumoContexto = {
  programa: string | null
  titulo: string | null
  /** Em reunião OU tela cheia — voz calada, HUD só com o tick discreto. */
  discreto: boolean
  emReuniao: boolean
}

/**
 * Um gate do plano aberto (G.13 §9): a arquiteta do projeto `apelido` parou
 * e espera o ok do Jean sobre o `PLAN.md`. `texto` é o resumo que ela
 * escreveu ao pedir (`aprovar_plano`, arquiteta.ts) — o que a tela mostra ao
 * lado das chaves de decisão; `slug` aponta a pasta da atividade, para abrir
 * o `PLAN.md` de verdade.
 */
/**
 * G.17 §A (docs/G17-DECISOES-NA-CONVERSA.md): uma opção que a Arquiteta
 * oferece numa pergunta — rótulo curto e o porquê. A tela desenha cada uma
 * como chave no cartão de decisão; a recomendada vem marcada.
 */
export type OpcaoDaArquiteta = { rotulo: string; porque?: string }

/**
 * G.17 §A — uma pergunta da Arquiteta (tipo 'pergunta', não o gate do plano)
 * esperando o Jean, com as opções e a recomendação que ela escreveu em
 * `perguntar_ao_jean`. Sem `opcoes`, o cartão mostra só o texto e o campo.
 */
export type PerguntaAberta = {
  apelido: string
  id: string
  texto: string
  frase?: string
  opcoes?: OpcaoDaArquiteta[]
  /** O `rotulo` da opção recomendada, quando ela recomendou uma. */
  recomendacao?: string
  em?: string
  slug?: string
  titulo?: string
}

export type GateDoPlano = {
  apelido: string
  slug?: string
  titulo?: string
  texto: string
  em?: string
  /**
   * G.24 §3.D (docs/G24-ANALISE-DE-USO-E-UX.md §3.D, "o gate como
   * checklist"): as fases do plano, uma linha cada — o `numero`/`nome`/
   * `teste` de `Fase` (atividades.ts), copiados no instante de
   * `aprovar_plano` (arquiteta.ts) a partir do `atividade.json`. Ausente num
   * gate de uma ponte anterior a esta etapa, ou lido do `.pergunta.json`
   * gravado por ela: `CartaoDecisao.tsx` cai para `texto` (a prosa de
   * sempre) quando isto não vem.
   */
  fases?: Array<{ numero: number; nome: string; teste: string }>
  /**
   * G.24 §3.D: o campo `decisoes` do `aprovar_plano` — "o que você decidiu
   * SOZINHA", hoje enterrado no meio de `texto` em prosa. Estruturado aqui
   * para o cartão do gate destacar em bloco próprio, laranja; mesma régua de
   * ausência de `fases` acima.
   */
  decisoes?: string
}

/** Snapshot da atividade ativa num projeto — ver atividades.ts (G.7.6). */
export type ResumoAtividade = {
  projeto: string
  titulo: string
  estado: string
  /** O ambiente do DKT (docs/G8.8-AMBIENTE-DKT.md) de onde esta atividade partiu, quando houve um. */
  ambiente?: string
  /** A branch `mikoshi/<slug>` criada a partir da base do ambiente — só depois do plano aprovado. */
  branch?: string
  /** A pasta da atividade em `~/atividades/<slug>` (G.13 §9) — é por ele que a tela abre o `PLAN.md` na hora de aprovar. */
  slug?: string
  /**
   * G.13 §12 (docs/G13-PALCO-NO-USO-REAL.md §12): o Jean assumiu esta
   * atividade — a arquiteta está pausada e ele está no terminal embutido,
   * na MESMA sessão dela. Aditivo, calculado no emissor (`TrabalhoService`,
   * a partir do Set `assumidas`) — nunca persistido junto do resumo em si.
   * O card FASES usa para o pin "assumida por você" e para trocar a chave
   * `assumir` por `devolver`.
   */
  assumida?: boolean
  fases: Array<{
    numero: number
    nome: string
    estado: string
    tentativa: number
    /** Só preenchida na fase em curso — a dock mostra sem precisar abrir o doc (docs/G7.8-PALCO.md §7.8.5). */
    instrucao?: string
  }>
  /**
   * G.24 §3.B item 3 (docs/G24-ANALISE-DE-USO-E-UX.md): o custo ACUMULADO da
   * atividade — fases mais condução (`Atividade.custoTotalUsd` +
   * `custoConducaoUsd` em `atividades.ts`, já a soma pronta, não os dois
   * separados). O G.11 tirou custo do palco; a vitrine é o painel de
   * relance, e o Jean decidiu (2026-09-13) que custo aparece ali, não no
   * palco. Ausente numa atividade antiga sem os dois campos no disco — a
   * vitrine então mostra a linha sem o "US$".
   */
  custoTotalUsd?: number
} | null

/**
 * Um evento do espelho de trabalho (docs/G7.8-PALCO.md §7.8.5) — o que a
 * sessão remota (a ponte) está fazendo agora, num projeto específico.
 * Espelha 1:1 os eventos de `ponte-trabalho.mjs`/`trabalho.ts`, mas em
 * forma exibível (com timestamp, sem o encanamento de permissão que já
 * tem seu próprio canal via tool-request/tool-resolved).
 */
export type ItemTrabalho =
  | { tipo: 'inicio'; em: number; texto: string }
  /**
   * G.24 §3.E (docs/G24-ANALISE-DE-USO-E-UX.md §3.E, "o filtro de fala da
   * Arquiteta"): `classe` (o `tipo` que `classificarTexto`, em
   * `ponte/ponte-arquiteta.mjs`, deu a este texto — nome diferente do
   * `tipo` do item de fora para não colidir com ele) chega SÓ quando o
   * texto veio do canal `arquiteta`; o executor continua mandando `texto`
   * puro, sem classe nenhuma. O espelho recebe os quatro valores sempre —
   * quem decide o que vira "chat" é quem RENDERIZA (`FluxoBruto.tsx`, pela
   * preferência `arquitetaNoChat`), nunca este tipo em si.
   */
  | {
      tipo: 'texto'
      em: number
      texto: string
      classe?: 'narracao' | 'marco' | 'achado' | 'pergunta'
    }
  | { tipo: 'ferramenta'; em: number; nome: string; input: Record<string, unknown> }
  /** A saída real do comando/ferramenta — sem isto o espelho só narrava "usando X…". */
  | { tipo: 'saida'; em: number; texto: string; erro: boolean }
  | { tipo: 'fim'; em: number; resultado: string; custoUsd: number }
  /**
   * O envelope (docs/G8-MIKOSHI-SERVIDOR.md §5) negou a ferramenta e a sessão
   * seguiu. NÃO é erro: é o comportamento desejado sendo visto acontecer.
   * Tinha tipo 'erro' até a 8.7b, e o preço foi confiança — cinco itens
   * vermelhos num painel, três deles o envelope somente-leitura funcionando,
   * e o Jean lendo "acho que deu algo errado" (2026-09-03).
   */
  | { tipo: 'estacionado'; em: number; ferramenta: string; motivo: string }
  | { tipo: 'erro'; em: number; mensagem: string }

/**
 * G.13 §11 (docs/G13-PALCO-NO-USO-REAL.md §11) — um evento da LINHA DO TEMPO
 * de uma atividade: fato, não fala. Derivado, nunca inventado, por
 * `src/main/linhaDoTempo.ts` (puro) a partir de três fontes que já existiam
 * (transição de `ResumoAtividade`, pergunta/resposta do canal da arquiteta,
 * anotação em `historico.md`) mais um quarto nó dinâmico (`agora`, só quando
 * há sessão rodando). `texto` já vem pronto para a tela — a frase humana que
 * `LinhaDoTempo.tsx` mostra ao lado do LED e da hora; a ÚNICA exceção é
 * `agora` com `ferramenta` preenchida, cujo nome humano nasce no RENDERER
 * (`components/nomesFerramentas.ts`), não aqui — main não duplica aquele mapa.
 *
 * `em` é sempre `Date.now()`-like (ms desde a época), a mesma unidade de
 * `ItemTrabalho.em` — nunca string ISO, para as duas listas ordenarem pela
 * mesma régua sem conversão.
 */
/**
 * G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.4) — uma atividade fechada
 * de `~/backlog/<slug>`, como o seletor da dock lateral a lista. `apelido` é
 * o projeto (o prefixo `<apelido>-` da pasta, casado contra os projetos
 * registrados; o campo `projeto` do `atividade.json` vence quando existe).
 * `estado` é o do `atividade.json` (`concluida`/`cancelada`, ou o que
 * estiver lá); `dataSlug` é a data da pasta (`AAAA-MM-DD`), `concluidaEm` o
 * carimbo ISO de fechamento quando o JSON o traz.
 */
/**
 * G.19 (docs/G19-ASSUNTOS.md) — um ASSUNTO: um pacote de contexto dentro da
 * conversa única da Mikoshi, guardado em `~/Mikoshi/assuntos/<categoria>/<id>.md`.
 * `aberto` = está carregado no contexto dela agora (no máximo
 * `assuntosAbertosMax`, ver Preferencias); `foco` = o último aberto ou
 * mencionado, a quem cada turno é atribuído. `tocadoEm`/`criadoEm` em ISO.
 * A lista que atravessa o evento `assuntos` só traz os dos últimos
 * `assuntosRecentesDias`; os mais antigos continuam no disco e na memória
 * da categoria.
 */
export type ItemDoAssunto = {
  id: string
  categoria: string
  titulo: string
  criadoEm: string
  tocadoEm: string
  aberto: boolean
  foco: boolean
}

/** G.19 — uma categoria de assuntos (uma pasta em `~/Mikoshi/assuntos/`). `automatica` = nasceu de um projeto registrado. `total` conta TODOS os assuntos dela, não só os recentes. */
export type CategoriaDeAssuntos = { nome: string; automatica: boolean; total: number }

export type ItemDoBacklog = {
  apelido: string
  slug: string
  titulo: string
  estado: string
  dataSlug: string | null
  concluidaEm: string | null
}

/**
 * G.24 §3.C (docs/G24-ANALISE-DE-USO-E-UX.md §3.C, "o boletim de entrega") —
 * as quatro linhas fixas do aviso de conclusão, no tom de quem reporta a um
 * comandante: o que ficou pronto, o que mudou do plano, o que não deu para
 * confirmar, e quanto custou/quanto levou. Computado em `AtividadeService.
 * concluir()` (atividades.ts) a partir do `atividade.json`, viaja pela
 * `Aviso`/`AvisoDaArquiteta` (arquiteta.ts/trabalho.ts) e chega aqui dentro
 * do nó `concluida` da linha do tempo — ver o comentário desse campo, abaixo.
 * `texto` (o resumo em prosa de sempre, no card/chat) continua existindo do
 * jeito que sempre foi: `boletim` é aditivo, não substitui nada.
 */
export type Boletim = {
  /** "Pronto": uma frase do que ficou entregue — o `resultado` de `concluir_atividade`. */
  pronto: string
  /** "Do plano": "N fase(s) aprovada(s), M acrescentada(s) pelo review, K refeita(s)". */
  doPlano: string
  /** "Não confirmei": o campo `nao_confirmado` de `concluir_atividade` — "nada" é resposta válida. */
  naoConfirmado: string
  /** "Custo e tempo": "US$ total (fases X + condução Y) em HH:MM". */
  custoTempo: string
  /**
   * G.25 §9 (R4d, item 6) — a QUINTA linha, opcional: só existe quando
   * `verificarProducaoAoConcluir` (`arquiteta.ts`) mediu uma publicação de
   * verdade em produção (projeto de deploy autônomo, `concluir_atividade`
   * recebeu `producao` e a ferramenta CONFERIU no git/Vercel). Uma linha:
   * "PR #N · merge `<hash>` em `<base>` · Vercel READY". Achado do ctrle2
   * (2026-09-14): o bloco Produção em prosa só ficava no `historico.md` —
   * `truncarNaFrase` cortava o texto do aviso antes de chegar nele; esta
   * linha CURTA nunca trunca.
   */
  producao?: string
  /**
   * G.27 §3 — a SEXTA linha, opcional: só existe quando algum achado `[nit]`
   * foi guardado nesta atividade (`AtividadeService.registrarPolimento`,
   * atividades.ts) — "N nits guardados em REVIEW.md". Nit nunca vira fase
   * nem pergunta ao Jean (item 5 da metodologia): esta linha é a única
   * notícia que ele recebe deles, sem precisar abrir o REVIEW.md.
   */
  nits?: string
  /**
   * G.28 §3 E5 (docs/G28-EVOLUCAO-DO-FLUXO-DA-ARQUITETA.md §3, "SPEC com
   * critérios testáveis") — a SÉTIMA linha, opcional: "N de M", N = quantos
   * `Criterio.id` da SPEC (`AtividadeService.criteriosCobertos`,
   * atividades.ts) estão citados no `atende` de ao menos uma fase `ok`.
   * Ausente quando a atividade não tem critérios numerados (SPEC sem "Como
   * saber que ficou certo" extraível) — mesma régua de `nits`/`producao`:
   * campo opcional, nunca uma linha "0 de 0".
   */
  criterios?: string
}

export type EventoDaLinhaDoTempo =
  | { tipo: 'registrada'; em: number; texto: string }
  | { tipo: 'spec-escrita'; em: number; texto: string }
  | { tipo: 'plano-proposto'; em: number; texto: string }
  | { tipo: 'plano-aprovado'; em: number; texto: string }
  | { tipo: 'fase-iniciada'; em: number; texto: string; numero: number; nome: string; tentativa: number }
  | {
      tipo: 'fase-concluida'
      em: number
      texto: string
      numero: number
      nome: string
      tentativa: number
      /** Do resumo, quando houver — hoje `ResumoAtividade` não carrega evidência, então fica ausente (ver G13-PALCO-NO-USO-REAL.md §11). */
      evidencia?: string
    }
  | { tipo: 'fase-reaberta'; em: number; texto: string; numero: number; nome: string; tentativa: number }
  | {
      tipo: 'concluida'
      em: number
      texto: string
      /**
       * G.24 §3.C: o boletim de quatro linhas, quando o evento `aviso` (tipo
       * `concluida`) chegou a tempo de ser casado com este nó — ver o
       * comentário de `case 'aviso'` em `trabalho.ts`. Ausente na releitura de
       * um JSONL de uma ponte anterior a esta etapa, ou quando a transição de
       * `atividade` chegou sem o `aviso` correspondente (degrada para o
       * `texto` de sempre, sem boletim).
       */
      boletim?: Boletim
    }
  | { tipo: 'cancelada'; em: number; texto: string }
  | { tipo: 'pergunta'; em: number; texto: string }
  | { tipo: 'resposta'; em: number; texto: string; aprovado?: boolean }
  /** `historico.md`, `## Título (hh:mm)`: `titulo` sem a hora, `corpo` as duas primeiras linhas não-vazias. */
  | { tipo: 'anotacao'; em: number; texto: string; titulo: string; corpo: string }
  /**
   * O nó dinâmico: o último item do espelho enquanto uma sessão está
   * rodando. `texto` preenchido quando o item era `tipo: 'texto'`;
   * `ferramenta` preenchido quando era `tipo: 'ferramenta'` (o nome humano
   * nasce no renderer — ver o comentário do tipo acima).
   */
  | { tipo: 'agora'; em: number; texto?: string; ferramenta?: { nome: string; input: Record<string, unknown> } }

/**
 * Uma entrada da listagem de uma pasta na VPS (G.13, item 9) — o `find
 * -printf` de `src/main/arquivosVps.ts` devolve tipo/tamanho/data/nome numa
 * linha só, por entrada.
 */
export type EntradaVps = {
  nome: string
  tipo: 'pasta' | 'arquivo' | 'link'
  tamanho: number
  modificadoEm: string
}

/**
 * Uma conversa do cadastro que o próprio Agent SDK mantém (G.13, item 7 —
 * `docs/G13-PALCO-NO-USO-REAL.md`, Onda 3), convertida de `SDKSessionInfo`
 * por `src/main/conversas.ts`. `grupo` é a `tag` da sessão (mesmo modelo do
 * Claude Code — uma por conversa); `criadaEm` vem de `createdAt`, que o SDK
 * só preenche quando consegue extrair do primeiro registro do transcript
 * (por isso `| null`, nunca um valor inventado).
 */
export type ConversaResumo = {
  sessionId: string
  titulo: string
  grupo: string | null
  criadaEm: number | null
  atualizadaEm: number
}

/**
 * Um item da conversa retomada (G.13, item 7), convertido de
 * `SessionMessage[]` por `src/main/conversas.ts` — a mesma forma que
 * `App.tsx` já sabe desenhar (balão do Jean, fala dela com etiquetas de
 * ferramenta, nota discreta), só que reidratada do disco em vez de vivida ao
 * vivo. `em: null` quando a transcrição não tinha o `uuid` no mapa de
 * timestamps (melhor esforço, ver `src/main/conversas.ts`).
 */
export type ItemDeHistorico =
  | {
      tipo: 'jean'
      texto: string
      porVoz: boolean
      em: number | null
      /** G.13 §10: os anexos que foram junto (só nome e tipo — o conteúdo não volta do histórico). */
      anexos?: Array<{ nome: string; mime: string }>
      /** G.20 §3: a fala dela que esta mensagem respondeu (o marcador é tirado do texto ao reabrir a conversa). */
      respostaA?: { trecho: string }
    }
  | { tipo: 'mikoshi'; texto: string; ferramentas: string[]; em: number | null }
  | { tipo: 'nota'; texto: string; em: number | null }

/**
 * G.13 §7 (docs/G13-PALCO-NO-USO-REAL.md) — as duas sessões da aba TERMINAL
 * da dock do chat: `local` é o shell do PC (`pwsh.exe`/`powershell.exe`),
 * `vps` é `ssh -tt` para a VPS. Só estas duas — `src/main/terminais.ts`
 * chaveia por este tipo, então um terceiro valor não tem onde morar.
 */
export type TipoTerminal = 'local' | 'vps'

export type MikoshiEvent =
  | { kind: 'session-init'; model: string }
  | { kind: 'voz-status'; estado: VozEstado; detalhe?: string }
  /**
   * G.14 §7 — escuta depois do reload (docs/G14-REVISAO-DO-FRONTEND.md §7):
   * aditivo — antes o `mudo` do main (`src/main/index.ts`, bandeja ou
   * `voz:mudo`) só chegava ao renderer de rebote, via `voz-silenciar` quando
   * LIGAVA (nunca ao desligar, e nunca de novo depois de um reload). Este
   * evento é a fonte de verdade explícita do toggle em si — `definirMudo`
   * emite sempre, nos dois sentidos, e `did-finish-load` reemite o valor
   * atual para um renderer recém-nascido.
   */
  | { kind: 'voz-mudo'; mudo: boolean }
  /** G.20 §3: estado da leitura em voz alta pedida pelo alto-falante de uma fala dela (`lerEmVozAlta`). `fim` também quando cortada. */
  | { kind: 'leitura'; id: string; estado: 'lendo' | 'fim' }
  /** G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4): uma consulta `/arquiteta` — o bloco ARQUITETA no chat nasce em `pensando` e vira `respondeu` (com `texto` em markdown) ou `erro` (com `texto` do erro). */
  | {
      kind: 'consulta-arquiteta'
      id: string
      /** G.20 §7: `null` = consulta GERAL (sem projeto — sobre a metodologia, sobre como ela trabalha); a ponte roda sem pasta de projeto. */
      apelido: string | null
      pergunta: string
      estado: 'pensando' | 'respondeu' | 'erro'
      texto?: string
    }
  /** G.20 §4: resposta a `listarProjetos` — os apelidos registrados, para o segundo nível do menu de `/`. */
  | { kind: 'projetos'; apelidos: string[] }
  /** G.20 §4: o atalho global Ctrl+Espaço foi pressionado — o renderer decide pela preferência `atalhoCtrlEspaco` (menu do `/` ou push-to-talk). Substitui `voz-alternar-gravacao` como emissor do atalho. */
  | { kind: 'atalho-ctrl-espaco' }
  | { kind: 'voz-alternar-gravacao' }
  | { kind: 'voz-transcrito'; texto: string }
  /**
   * Prévia da fala em andamento (docs/G9-CABINE.md §4 9.8 item 2, fase 8a) —
   * melhor esforço do sidecar sobre o áudio acumulado até agora, nunca a
   * transcrição definitiva (essa só sai em 'voz-transcrito', no bloco
   * final). A barra de voz mostra em cinza; nunca vira mensagem no chat.
   */
  | { kind: 'voz-transcrito-parcial'; texto: string }
  /**
   * `turnoId` (G.10.1, docs/G10-CONVERSA.md §10.1) é o mesmo id de
   * `voice.ts`/`filasFala` — reusado, não um segundo identificador
   * (§0.3.2): é o que deixa o Reprodutor recusar áudio de um turno já
   * cortado mesmo que ele chegue DEPOIS do 'voz-silenciar' (a viagem
   * main→sidecar→renderer é assíncrona). `sentenca` (G.10.3, §10.3) é o
   * texto que este áudio fala — o Reprodutor devolve ao main, pelo canal
   * 'voz:sentenca-tocada', qual foi a última que tocou até o FIM; sem
   * carregar o texto aqui não haveria como ele dizer qual.
   */
  | { kind: 'voz-audio'; audioBase64: string; formato: string; turnoId: string; sentenca: string }
  /**
   * `turnoCortado` (G.10.1), quando presente, é o `turnoId` que acabou de
   * ser interrompido — liga o MODO CORTADO POR TURNO no Reprodutor (áudio
   * daquele turno específico passa a ser recusado, ver reprodutor.ts).
   * Ausente nos usos que não são um CORTE de verdade (mudo, nova conversa):
   * aí é só "para o que estiver tocando e esvazia a fila", sem marcar
   * turno nenhum.
   */
  | { kind: 'voz-silenciar'; turnoCortado?: string }
  /** A Mikoshi pediu para escutar o PC (ferramenta `ouvir_o_pc`). */
  | { kind: 'voz-capturar-pc'; id: string; segundos: number }
  /** Um sentido dela ligou/desligou — para o indicador na UI. */
  | { kind: 'percepcao'; sentido: string; ativo: boolean }
  /** Guardou cópia antes de alterar — a ação foi liberada por ser reversível. */
  | { kind: 'backup-feito'; arquivos: string[] }
  /** Aviso discreto no chat (ex.: "⏹" quando ela é interrompida). */
  | { kind: 'nota'; texto: string }
  /**
   * G.13 (docs/G13-PALCO-NO-USO-REAL.md, item 2): o card AVISOS do palco lia
   * TODO `nota` — recado do chat (reconhecimento falado, "nova conversa",
   * "ok") que não é aviso nenhum. Este evento é o canal SEPARADO, só para o
   * que precisa aparecer ali: lembrete disparado, a arquiteta perguntando ou
   * avisando (concluiu, cancelou, parou, conflito no merge), o vigia, e um
   * erro de turno de verdade. `nota` continua existindo do jeito que sempre
   * foi — o chat ainda usa.
   */
  | {
      kind: 'aviso'
      // G.24 §2.5/A2 (docs/G24-ANALISE-DE-USO-E-UX.md): 'volta' é o relato do
      // que aconteceu enquanto o Jean estava ausente — a mesma régua do G.17
      // §A ("nada abre a tela sozinha") chegou até aqui só agora porque, até
      // então, `falarComoAssistente` (index.ts) não emitia `aviso` nenhum —
      // só a frase falada e o texto no fio, sem sino em AVISOS.
      tipo: 'lembrete' | 'arquiteta' | 'vigia' | 'erro' | 'volta'
      texto: string
      apelido?: string
      em: number
      /**
       * G.13 §9 / G.17 §A: quando o aviso é do canal da Arquiteta, a chave
       * que a aba AVISOS mostra para navegar até o cartão certo — "ver o
       * plano" no gate, "ver a pergunta" na dúvida aberta; `concluida` não
       * tem cartão para abrir (a atividade já fechou), só o rótulo do
       * desfecho. Ausente nos avisos que não são da Arquiteta (`lembrete`,
       * `vigia`, `erro`) ou que não cabem nestes três (`cancelada`,
       * `parada`, `conflito` — sem cartão nem chave própria ainda).
       */
      acao?: 'gate-plano' | 'pergunta' | 'concluida'
      /**
       * G.17 §A: o id da `PerguntaAberta`/gate que este aviso resume —
       * junto com `acao`, é o que a tela usa para achar o cartão certo sem
       * casar por texto. Ausente quando `acao` não vem.
       */
      perguntaId?: string
      /** G.17 §A: o slug da atividade, quando já conhecido — mesmo campo de `GateDoPlano.slug`, pode chegar depois. */
      slug?: string
    }
  /**
   * G.24 §3.B item 1 (docs/G24-ANALISE-DE-USO-E-UX.md) — a última fala DELA
   * (não a do Jean) na conversa atual, para a vitrine mostrar sem abrir o
   * palco: duas linhas com "ouvir" ao lado, o motivo de 76% das aberturas do
   * palco serem só leitura. Emitido em `index.ts` de dois lugares — o
   * `aoFinalizar` de `RegistradorDeTurno` (turno de verdade) e
   * `falarComoAssistente` (relato da volta, briefing) — sempre que a
   * resposta tem texto de verdade (nunca um turno só de ferramenta, sem
   * fala). `id` é o que `lerEmVozAlta`/`leitura` usam para casar o pedido de
   * voz com a resposta — nunca precisa bater com nenhum outro id do sistema,
   * só ser único por fala.
   */
  | { kind: 'ultima-fala'; texto: string; em: number; id: string }
  /**
   * G.14 §7 (docs/G14-REVISAO-DO-FRONTEND.md §7) — o vigia de memória do
   * palco (`index.ts#medirPalco`, `MEMORIA_AVISO_MB`) viu o renderer passar
   * de 2,5 GB. O zelador do renderer (`zeladorUserTiming.ts`,
   * `useZeladorMemoriaAlta`) limpa o User Timing NA HORA ao receber isto,
   * fora do ciclo normal de 2s, e loga um `console.warn`. Só um aviso — o
   * palco continua de pé (`MEMORIA_SOLTAR_MB`, bem mais alto, é quem decide
   * soltar a janela).
   */
  | { kind: 'memoria-alta'; memoriaMB: number }
  /**
   * G.13 §9 (docs/G13-PALCO-NO-USO-REAL.md): os gates do plano abertos —
   * a lista INTEIRA de perguntas `gate-plano` da arquiteta esperando o Jean,
   * uma por projeto. Emitida quando uma pergunta chega, em resposta a
   * `pedirGatesDoPlano`, e de novo (sem o projeto) depois de `decidirPlano`.
   * Vale pela mesa também — decidir o plano é do Jean autenticado onde
   * estiver.
   */
  | { kind: 'gates-do-plano'; gates: GateDoPlano[] }
  /**
   * G.17 §A — as perguntas (tipo 'pergunta') da Arquiteta abertas agora, uma
   * por projeto, para o cartão de decisão no chat. Emitida quando uma chega,
   * em resposta a `pedirPerguntasAbertas`, e de novo (sem a respondida)
   * depois de `responderPergunta`. Vale pela mesa também.
   */
  | { kind: 'perguntas-abertas'; perguntas: PerguntaAberta[] }
  /** Resposta a `responderPergunta` — `ok` quando foi depositada para a arquiteta; `erro` em PT-BR quando não deu. */
  | { kind: 'pergunta-respondida'; apelido: string; id: string; ok: boolean; erro?: string }
  /** Resposta a `decidirPlano` — `ok` quando a resposta foi depositada para a arquiteta; `erro` em PT-BR quando não deu. */
  | { kind: 'plano-decidido'; apelido: string; ok: boolean; erro?: string }
  /**
   * O roteador trocou de modelo no meio da conversa (ver roteador.ts).
   * `esforco` (G.11, docs/G11-LINHA-DE-PASSOS.md §3) é o `this.esforcoAtual`
   * de `agent.ts` NO MOMENTO desta troca — o pin de cada resposta mostra
   * "modelo · esforço" juntos porque a tabela do roteador só sobe (um
   * `esforco` diferente sempre vem com um `modelo` diferente também, nunca
   * os dois trocando em telas separadas). `null` é Haiku 4.5, que não aceita
   * o parâmetro (ver o comentário de `aplicarRoteamento` em agent.ts).
   */
  | {
      kind: 'modelo-trocado'
      modelo: string
      motivo: string
      esforco: 'low' | 'medium' | 'high' | null
    }
  /** Ctrl+Alt+P: mata qualquer execução em andamento (turno, fala, gravação). */
  | { kind: 'panico' }
  /** Estado atual de "iniciar com o Windows" — reportado no boot e após mudança. */
  | { kind: 'autostart'; ligado: boolean }
  /**
   * G.14 onda 3 — resposta a `pedirPreferencias`, e reemitido depois de
   * `definirPreferencias`. `travados` diz quais campos a env var está
   * mandando AGORA (`MIKOSHI_MODEL`/`MIKOSHI_ESPECULACAO`/`MIKOSHI_BACKCHANNEL`)
   * — a aba CONFIGURAÇÃO desabilita esses controles com um `title` explicando
   * por quê, em vez de deixar o Jean mudar algo que a env var vai ignorar.
   */
  | {
      kind: 'preferencias'
      preferencias: Preferencias
      travados: { modelo: boolean; especulacao: boolean; backchannel: boolean }
    }
  | { kind: 'text-delta'; text: string }
  | { kind: 'block-done' }
  | { kind: 'tool-start'; toolName: string }
  | { kind: 'tool-request'; request: ToolRequest }
  | { kind: 'tool-resolved'; id: string; approved: boolean }
  | {
      kind: 'turn-done'
      /** Acumulado da sessão inteira — o que o rodapé já mostrava. */
      costUsd: number
      /** O que ESTE turno custou — é isto que o orçamento mensal soma. */
      custoDoTurno: number
      durationMs: number
      isError: boolean
      errorText?: string
      /**
       * G.15 (0) (docs/G15-VELOCIDADE-DA-COMUNICACAO.md §7) — instrumentação
       * SÓ-LOG da hipótese "o tempo até o 1º token depende do tamanho do
       * contexto por turno" (achado §3 h do doc). Todos os campos abaixo são
       * opcionais e best-effort: nascem em `agent.ts` (`handle()`), viajam
       * por este MESMO evento até `turno.ts` (`RegistradorDeTurno.observar`)
       * para irem juntos no registro `turno` do log — é a forma mais simples
       * de fazer o dado chegar lá sem um segundo canal, já que o registrador
       * só enxerga o que passa por `MikoshiEvent`.
       *
       * `turnoId` é o mesmo id de `novoTurnoDeVoz()` (index.ts) — o "id
       * comum" que falta hoje para juntar `turno`/`uso-contexto`/`roteador`/
       * `turn-result` do MESMO turno no log (sem ele não dá para
       * correlacionar tokens com latência, achado do doc).
       */
      turnoId?: string
      /** Instante do primeiro conteúdo do turno (texto OU ferramenta) menos o instante de `enviarAoAgente` (`turno-iniciado`) — a métrica central da hipótese "alavanca 0". */
      primeiroTokenMs?: number
      /** Igual a `primeiroTokenMs`, só presente quando o PRIMEIRO conteúdo foi uma chamada de ferramenta (sem preâmbulo em texto) — distingue "pensando o que responder" de "decidindo qual ferramenta chamar". */
      primeiraFerramentaMs?: number
      /** `usage.input_tokens`/`output_tokens`/`cache_creation_input_tokens`/`cache_read_input_tokens` do `result` do SDK — os mesmos 4 já gravados em `turn-result`, repetidos aqui para o registro `turno` não depender de outra linha do log. `cacheLido` é a peça-chave: alto e o 1º token ainda demora, o problema não é o tamanho do prompt. */
      entrada?: number
      saida?: number
      cacheEscrito?: number
      cacheLido?: number
      /** Tamanho em caracteres da `linhaDeContexto()` deste turno (hook `UserPromptSubmit`) — estimativa de tokens é chars/3,5, feita pelo script de análise, nunca aqui. */
      contextoChars?: number
    }
  | { kind: 'error'; message: string }
  /**
   * G.11 (docs/G11-LINHA-DE-PASSOS.md §3): o quanto do contexto da sessão já
   * está ocupado, para a régua do trilho (Agente A, `Trilho.tsx`). Emitido
   * por `agent.ts` logo depois de `turn-done`, via `q.getContextUsage()` do
   * SDK (`sdk.d.ts` → `SDKControlGetContextUsageResponse`) — best-effort:
   * some quando a chamada falha, a régua fica com os blocos apagados.
   * `tokens` é `totalTokens`; `janela` é `JANELA_AUTOCOMPACT` (o mesmo
   * limite contra o qual a poda automática já compara, não o `maxTokens` cru
   * do modelo — é essa janela que decide quando a Mikoshi esquece).
   */
  | {
      kind: 'uso-contexto'
      tokens: number
      janela: number
      /** G.15 (0) — mesmo `turnoId` de `turn-done`, para correlacionar no log (ver comentário de `turn-done` acima). */
      turnoId?: string
    }
  /** Mensagem enviada ao agente (texto, voz ou teste) — o HUD mostra "pensando" a partir daqui, antes do primeiro token. */
  | { kind: 'turno-iniciado' }
  /** Ouviu o próprio nome na escuta contínua — o pulso de "oi?" do HUD. */
  | { kind: 'acordou' }
  /** Captura de microfone em andamento (explícita ou pela escuta contínua). */
  | { kind: 'ouvindo-voce'; ativo: boolean }
  /** Reprodução da fala dela em andamento (Reprodutor.falando). */
  | { kind: 'falando-mikoshi'; ativo: boolean }
  /** Um lembrete disparou — antes da nota, para o HUD reagir na hora certa. */
  | { kind: 'lembrete-disparado'; texto: string }
  /** Escuta contínua (wake word) ligada/desligada — o ponto que respira no anel. */
  | { kind: 'escuta-continua'; ligado: boolean }
  /** A sessão do agente foi zerada — o console limpa o histórico exibido.
   * Único emissor real: `comecarNovaConversa()`. Achado testando: o botão da UI
   * já limpava a tela sozinho (otimista), mas o arnês de testes chama a MESMA
   * função sem passar pelo botão — sem este evento, cada rodada de teste
   * empilhava no `items` para sempre. Foi o que inflou o renderer do console
   * a 323 MB numa única noite de testes (ver G1-HUD.md §9.6, achado irmão). */
  | { kind: 'nova-conversa' }
  /** Programa em foco / modo discreto mudou (ver contexto.ts, G.5). */
  | { kind: 'contexto'; resumo: ResumoContexto }
  /** Estado atual de "ela percebe o que estou fazendo" — reportado no boot e após mudança. */
  | { kind: 'contexto-percebendo'; ligado: boolean }
  /** Atividade (G.7.6) mudou de estado ou de fase — null quando nenhuma está ativa. */
  | { kind: 'atividade'; resumo: ResumoAtividade }
  /**
   * Uma atividade viva POR PROJETO (G.13, docs/G13-PALCO-NO-USO-REAL.md §6) —
   * ao contrário de `atividade` acima (só a última anunciada, de qualquer
   * projeto), esta é a lista INTEIRA de quem está em andamento agora: SPEC
   * sendo escrita, esperando o ok do plano, ou rodando fases. Um projeto sai
   * da lista quando conclui, cancela, ou fica só registrado (ver
   * `src/main/atividadesVivas.ts`).
   */
  | {
      kind: 'atividades'
      lista: NonNullable<ResumoAtividade>[]
      /**
       * G.17 §I (docs/G17-DECISOES-NA-CONVERSA.md §I) — quantas atividades
       * `registrada` (achados que viraram outra atividade, esperando a vez)
       * cada projeto tem agora, pelo apelido. Aditivo e opcional: um projeto
       * sem nenhuma registrada nem aparece na chave. Alimenta o pin "N
       * mapeadas" do card FASES — inclusive para projeto que não tem
       * atividade em andamento nenhuma (por isso não é um campo dentro de
       * `ResumoAtividade`: aquele só existe por LINHA da lista, e o caso que
       * mais importa aqui é o projeto que não tem linha nenhuma).
       */
      mapeadas?: Record<string, number>
    }
  /** Pedido de fora da UI (bandeja, orb, lembrete) para abrir o painel de chat da ilha. */
  | { kind: 'abrir-chat' }
  /** Um item novo no espelho de trabalho de um projeto (docs/G7.8-PALCO.md §7.8.5). */
  | { kind: 'trabalho'; apelido: string; item: ItemTrabalho }
  /** Resposta a `pedirEspelhoTrabalho` — hidrata o painel com o que já aconteceu. */
  | { kind: 'trabalho-espelho'; apelido: string; itens: ItemTrabalho[] }
  /**
   * G.13 §11 (docs/G13-PALCO-NO-USO-REAL.md §11) — resposta a
   * `pedirLinhaDoTempo`, e reemitido (com debounce de 300ms) a cada evento
   * novo do JSONL daquele projeto. `eventos` já vem mesclado e ordenado
   * (`src/main/linhaDoTempo.ts#mesclar`) — a tela só desenha.
   */
  | {
      kind: 'linha-do-tempo'
      apelido: string
      /**
       * G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.3): preenchido sempre
       * que o pedido veio com slug (uma atividade do backlog, ou a viva
       * pedida pelo slug) — a tela casa apelido+slug, para a linha do tempo
       * de uma atividade fechada nunca se misturar com a da viva do mesmo
       * projeto. Ausente nos reenvios espontâneos da viva (comportamento de
       * antes do G.18).
       */
      slug?: string
      eventos: EventoDaLinhaDoTempo[]
    }
  /**
   * G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.4) — resposta a
   * `pedirBacklog`: TODA atividade fechada (`~/backlog/*`) dos hosts remotos
   * dos projetos registrados, numa ida SSH só por host, mais recente
   * primeiro. `erro` preenchido (e `itens` vazio) quando não deu para falar
   * com o host.
   */
  | { kind: 'backlog'; itens: ItemDoBacklog[]; erro?: string }
  /**
   * G.19 (docs/G19-ASSUNTOS.md) — a lista de assuntos e categorias, emitida
   * em resposta a `listarAssuntos` e sozinha a cada mudança (abriu, fechou,
   * trocou o foco, renomeou, moveu, um turno tocou um assunto). `recentes`
   * já vem filtrada pelos últimos `assuntosRecentesDias` e ordenada por
   * `tocadoEm` desc; os abertos aparecem nela mesmo que mais antigos.
   */
  | { kind: 'assuntos'; categorias: CategoriaDeAssuntos[]; recentes: ItemDoAssunto[] }
  /**
   * Resposta a `pedirDocAtividade` — o `.md` (ou o overview do discovery)
   * renderizado. `markdown` continua preenchido para compatibilidade (mesa,
   * Espelho atual — G.12.2): para `tipo: 'atividade'`, junta `## SPEC`,
   * `## Plano` e `## Histórico` (só as seções que existirem); `null` quando
   * não há atividade viva nem nenhum dos três arquivos.
   *
   * `slug`/`partes` (G.13, onda 2 — DOCUMENTO passa a mostrar SPEC e plano
   * separados, não só o `historico.md`, ver docs/G13-PALCO-NO-USO-REAL.md
   * item 10): a atividade viva é achada do MESMO jeito que
   * `historico_do_projeto` (`interpretarHistoricoBruto`), não mais pela
   * primeira pasta em ordem alfabética — com sub-atividades "registrada"
   * convivendo na VPS, a ordem alfabética podia pegar a pasta errada.
   */
  | {
      kind: 'atividade-doc'
      apelido: string
      tipo: 'atividade' | 'overview'
      markdown: string | null
      slug?: string
      partes?: { spec?: string; plano?: string; historico?: string }
    }
  /**
   * Estado da conexão com o servidor da mesa (docs/G9-CABINE.md §4 9.5) —
   * evento SINTÉTICO, criado pelo `transporteWs.ts` no próprio renderer, não
   * emitido pelo main: o IPC nunca desconecta (é o mesmo processo), então só
   * a implementação WebSocket do transporte produz este evento. A mesa usa
   * para pintar a faixa do topo; a Ilha (transporte IPC) nunca o recebe.
   */
  | { kind: 'transporte'; estado: 'conectado' | 'desconectado' | 'recusado' }
  /**
   * Miniatura ao vivo da cabine (docs/G9-CABINE.md §4 9.3) — 320px por
   * padrão, a cada ~2s enquanto há consumidor (a vitrine aberta ou a mesa
   * visível) e a cabine não está ociosa. `ausente: true` é o sinal de "parei
   * de mandar quadro, a cabine está ociosa" (ver `src/main/miniaturaCabine.ts`)
   * — sem ele a UI teria de inventar um timeout próprio para saber quando
   * sumir com a imagem congelada em vez de ler o mesmo dado que decidiu parar.
   */
  | { kind: 'cabine-miniatura'; ausente: true }
  | {
      kind: 'cabine-miniatura'
      ausente?: false
      jpegBase64: string
      largura: number
      altura: number
      url: string
      titulo: string
      em: number
    }
  /**
   * Resposta a `listarVps` (G.13, docs/G13-PALCO-NO-USO-REAL.md item 9) —
   * só-leitura, só sob `/home/jean` na VPS (ver `src/main/arquivosVps.ts`).
   * `erro` preenchido (caminho inválido, falha de SSH) nunca vira exceção —
   * `entradas` some vazio junto.
   */
  | { kind: 'vps-listagem'; caminho: string; entradas: EntradaVps[]; erro?: string }
  /**
   * Resposta a `lerArquivoVps`. `conteudo: null` quando é binário
   * (`binario: true`) ou quando a leitura falhou (`erro` preenchido);
   * `truncado: true` quando o arquivo passou do teto (512 KB).
   */
  | {
      kind: 'vps-arquivo'
      caminho: string
      conteudo: string | null
      tamanho: number
      truncado: boolean
      binario: boolean
      erro?: string
    }
  /**
   * Resposta a `lerDocumentoVps` (G.13 §8, docs/G13-PALCO-NO-USO-REAL.md §8)
   * — o conteúdo de uma aba de documento do card MIKOSHI, sempre em base64
   * (texto ou binário — quem decodifica é o visualizador de cada categoria,
   * `ilha/documentos/`). `base64: null` quando `erro` está preenchido
   * (caminho inválido, arquivo inexistente ou maior que o teto da categoria —
   * `shared/documentos.ts#tetoDoDocumento`); `tamanho` vem preenchido mesmo
   * no caso "grande demais", para o cabeçalho mostrar o tamanho de verdade.
   */
  | {
      kind: 'vps-documento'
      caminho: string
      nome: string
      tamanho: number
      base64: string | null
      erro?: string
    }
  /**
   * G.13 §8 fase 2 (docs/G13-PALCO-NO-USO-REAL.md §8) — resposta a
   * `baixarDocumentoVps`: até dois disparos por download, sempre com o mesmo
   * `caminho` de quem pediu (o visualizador casa pelo caminho, mesmo padrão
   * de `vps-documento`). `'baixando'` assim que o main começa (antes de
   * abrir a janela "salvar como" — só abre depois de confirmar que o
   * arquivo existe e cabe no teto); depois, `'concluido'` com `destino` — o
   * caminho que o Jean escolheu na janela — ou `'erro'` com a mensagem em
   * PT-BR (`src/main/arquivosVps.ts#baixarDocumentoVps`); `'cancelado'`
   * quando ele fecha a janela sem escolher (não é erro). Nunca pela mesa:
   * mesma guarda de `vps-documento` (`emitSoJanela`, nunca `emitToRenderer`)
   * — arquivo do PC do Jean não atravessa a rede.
   */
  | {
      kind: 'vps-download'
      caminho: string
      estado: 'baixando' | 'concluido' | 'erro' | 'cancelado'
      destino?: string
      erro?: string
    }
  /**
   * Resposta a `listarConversas` (G.13, item 7) — o cadastro de sessões do
   * SDK, já ordenado por `atualizadaEm` desc. `ativa` é o `sessionId` do
   * agente AGORA (`null` só no instante entre destruir o agente antigo e o
   * novo terminar de nascer); reemitido depois de `nova-conversa` e de um
   * `session-init` para a aba nova aparecer sem o Jean pedir de novo.
   */
  | { kind: 'conversas'; lista: ConversaResumo[]; ativa: string | null }
  /**
   * Resposta a `abrirConversa` — o histórico convertido (`ItemDeHistorico[]`)
   * da sessão que acabou de virar a ativa. `App.tsx` troca os itens do chat
   * por este conteúdo, do mesmo jeito que `nova-conversa` os zera.
   */
  | { kind: 'conversa-aberta'; sessionId: string; itens: ItemDeHistorico[] }
  /**
   * G.13 §7 (docs/G13-PALCO-NO-USO-REAL.md) — um pedaço de saída de uma
   * sessão de terminal embutido (xterm.js escreve `dados` direto). Vem já
   * COALESCIDO por `src/main/terminais.ts` (pedaços chegando em rajada viram
   * uma mensagem só a cada ~8ms) — sem isto, um `ls` colorido ou um `cat`
   * grande inundaria o IPC. Nunca passa por `emitToRenderer`/`mesa`: bytes de
   * um shell (inclusive senhas digitadas) não atravessam a rede — só a
   * janela local recebe (ver o comentário de `emitSoJanela` em `index.ts`).
   */
  | { kind: 'terminal-saida'; tipo: TipoTerminal; dados: string }
  /**
   * Resposta a `abrirTerminal`/`fecharTerminal`, e emitido sozinho quando o
   * processo do pty sai. `buffer` (o anel acumulado, teto ~256 KB) só vem
   * preenchido na resposta a `abrir` — é a rehidratação da aba ao remontar
   * ou do renderer inteiro ao recarregar; `erro` vem preenchido quando o
   * `spawn` do pty falhou (ex.: `ssh.exe` ausente do PATH). Mesmo canal
   * só-janela de `terminal-saida`.
   */
  | {
      kind: 'terminal-estado'
      tipo: TipoTerminal
      vivo: boolean
      codigoSaida?: number
      buffer?: string
      erro?: string
    }
  /**
   * G.13 §12 (docs/G13-PALCO-NO-USO-REAL.md §12) — resposta a `assumirTrabalho`:
   * a arquiteta foi pausada (ou já não estava rodando) e a sessão dela é
   * conhecida — o renderer abre a dock na aba TERMINAL, opção `vps`, e
   * chama `abrirTerminal('vps', cols, rows, { assumir: apelido })`.
   * `erro` vem preenchido (sem `sessaoId`) quando não dá para assumir —
   * projeto não registrado, ou a sessão da arquiteta ainda desconhecida
   * (item 2d do §12: nada abre nesse caso).
   */
  | { kind: 'assumir-pronto'; apelido: string; sessaoId?: string; erro?: string }
  /**
   * G.13 §12 — resposta a `devolverTrabalho`: o marcador `assumida` saiu, a
   * arquiteta foi relançada em modo autônomo na mesma sessão, e o resumo da
   * atividade já reemitiu (`atividades`) sem `assumida`. Só confirmação —
   * o card já reage ao `atividades` sozinho.
   */
  | { kind: 'devolvido'; apelido: string }

/** Sinal de áudio ao vivo para o HUD — nível geral e um corte grave/agudo bem simples (não é FFT: ver gravador.ts). */
export type SinalAudio = { nivel: number; grave: number; agudo: number }

/**
 * G.13 §10 (docs/G13-PALCO-NO-USO-REAL.md): um anexo da fala do Jean —
 * um print colado no campo ou um arquivo escolhido pelo clipe. Viaja em
 * base64 junto com o texto; o processo principal decide como vira bloco
 * da mensagem ao modelo (imagem, documento PDF ou texto embutido) e
 * guarda uma cópia em `~/Mikoshi/anexos/`.
 */
export type Anexo = {
  nome: string
  /** O MIME que o navegador/leitor informou (`image/png`, `application/pdf`, `text/markdown`…). */
  mime: string
  tamanho: number
  base64: string
}

export type MikoshiApi = {
  /** `anexos` (G.13 §10): prints e arquivos que acompanham o texto — pode vir vazio ou ausente. */
  /** G.20 §3 (docs/G20-AJUSTES-DE-INTERFACE.md §3): `respostaA` = o Jean clicou "responder" numa fala dela — `trecho` é o começo do texto respondido; o main monta o marcador que o modelo lê. */
  send: (text: string, anexos?: Anexo[], respostaA?: { trecho: string }) => void
  respondTool: (id: string, approved: boolean) => void
  interrupt: () => void
  /** Registra o listener e devolve a função de cleanup. */
  onEvent: (cb: (evt: MikoshiEvent) => void) => () => void

  /** Áudio gravado (PCM16 16 kHz mono) → transcreve e envia ao agente. */
  enviarAudio: (pcm: ArrayBuffer) => void
  /**
   * Fase 8a (docs/G9-CABINE.md §4 9.8 item 2): o mesmo áudio de `enviarAudio`,
   * mandado em pedaços de ~1s enquanto o Jean ainda fala (`final: false`,
   * `id` agrupa os pedaços da mesma fala) e um bloco final (`final: true`,
   * com o ÁUDIO INTEIRO — o gravador já o acumula do mesmo jeito de sempre)
   * quando o detector de silêncio fecha. `guardaMs` (só no bloco final) é
   * quanto tempo o detector esperou depois do último som antes de decidir
   * que a fala acabou — existe só para o log de latência, ver `index.ts`.
   * Ela existe para o sidecar aquecer a transcrição ANTES do fim da fala; o
   * caminho antigo (`enviarAudio`) continua servindo de fallback quando o
   * transporte não implementa este método (ver `gravador.ts`/`useMikoshiRuntime.ts`).
   *
   * `ambiente` (G.10.11, docs/G10-CONVERSA.md §10.11): os pedaços desta MESMA
   * fala vieram da escuta CONTÍNUA, não de Ctrl+Espaço — `gravador.ts` agora
   * manda pedaço parcial nos dois modos (antes só explícito), guardado por um
   * mínimo de voz real (`MIN_QUADROS_FALA_AMBIENTE`) para não gastar STT em
   * ruído. O main usa esta marca para decidir SE especula (`ESPECULACAO_LIGADA`
   * cala o custo inteiro quando desligada) e, ao disparar, passar o texto
   * pelos MESMOS filtros de `escuta.ts` (eco/vazio/incoerente/discreto) antes
   * de virar turno — ver o comentário grande em `index.ts` ('voz:audio-parcial').
   * `undefined`/`false` (o padrão, inclusive no bloco final explícito de
   * `onFim`) é o comportamento de sempre.
   */
  enviarAudioParcial: (
    id: string,
    pcm: ArrayBuffer,
    final: boolean,
    guardaMs?: number,
    ambiente?: boolean
  ) => void
  /**
   * Frase captada pela escuta contínua. O main transcreve e só age se ela
   * começava com "Mikoshi"; `duranteFala` endurece o critério enquanto a
   * própria Mikoshi está falando. `id`/`guardaMs` (G.10.11): o MESMO `id` da
   * gravação (agrupa qualquer pedaço parcial já mandado dela, ver
   * `enviarAudioParcial` acima — fecha a sessão incremental do sidecar, se
   * alguma foi aberta) e o MESMO campo `guardaMs` do bloco final explícito
   * (quanto o detector esperou depois do último som) — antes só existia no
   * caminho explícito, e o log `voz-latencia` mentia por omissão para quem só
   * usa a escuta contínua (achado do log real de 2026-09-10).
   */
  enviarAmbiente: (pcm: ArrayBuffer, duranteFala: boolean, id: string, guardaMs: number) => void
  /**
   * G.10.7 (docs/G10-CONVERSA.md §10.7, fim de turno semântico): pergunta ao
   * Smart Turn v2 (sidecar) se a CAUDA da fala acumulada até agora (últimos
   * ~8s — `gravador.ts` decide a janela) parece terminada. Único método
   * deste contrato que devolve uma RESPOSTA (`ipcRenderer.invoke`) em vez de
   * mandar e seguir: todo o resto do protocolo é fila/evento porque o main
   * empurra a resposta depois, de volta pelo `onEvent` (ex.:
   * `voz-transcrito-parcial`) — mas `gravador.ts` precisa da resposta ANTES
   * de decidir se corta a gravação, dentro do laço síncrono do worklet;
   * esperar um evento correlacionado por id chegaria ao mesmo resultado com
   * mais peça móvel. REJEITA (não resolve `false`) quando o modelo não
   * carregou no sidecar ou a chamada falhou — é o sinal que `gravador.ts`
   * usa para cair no comportamento antigo (só energia, `SILENCIO_MS`).
   * Opcional: só a Ilha (IPC) implementa — a mesa (WS) não tem um sidecar
   * por perto para perguntar (mesmo motivo de `enviarAudio`/`voz:ambiente`
   * serem só-locais, ver CANAIS_SO_LOCAIS em index.ts).
   */
  perguntarFimDeTurno?: (pcm: ArrayBuffer) => Promise<boolean>
  /**
   * G.10.10 (docs/G10-CONVERSA.md §10.10, backchannel): pede um "mm-hmm"
   * curto — o gravador.ts já decidiu QUANDO vale a pena pedir (tempo de
   * fala + o Smart Turn v2 confirmando que ele ainda não terminou); quem
   * recebe (`falarBackchannel`, index.ts) decide SE de verdade fala (mudo,
   * discreto, qual frase da persona). Sem resposta — dispara e segue, como
   * `enviarAmbiente`: se a Mikoshi ficar calada desta vez (mudo, discreto,
   * sem frase na persona), não há nada para o chamador fazer com isso.
   * Opcional: só a Ilha (IPC) implementa — mesmo motivo de
   * `perguntarFimDeTurno` (a mesa não tem sidecar/persona por perto).
   */
  pedirBackchannel?: () => void
  /**
   * G.14 §7 — escuta depois do reload (docs/G14-REVISAO-DO-FRONTEND.md §7):
   * cinto e suspensório do item (2) — `did-finish-load` (main) já reemite
   * 'voz-status' sozinho depois de um reload, mas este canal cobre qualquer
   * montagem tardia deste hook (`useMikoshiRuntime.ts`, chamado no mount).
   * Resposta é o MESMO evento 'voz-status' de sempre, nenhum formato novo.
   * Opcional: só a Ilha (IPC) implementa — mesmo motivo de
   * `perguntarFimDeTurno`/`pedirBackchannel` (a mesa não tem sidecar de voz
   * por perto; ver CANAIS_SO_LOCAIS em index.ts).
   */
  pedirVozStatus?: () => void
  /** G.20 §3: lê a fala inteira em voz alta, sem teto de sentenças e sem respeitar o modo discreto (pedido explícito). Só-local, como o microfone. */
  lerEmVozAlta?: (id: string, texto: string) => void
  /** G.20 §3: corta a leitura em andamento (o mesmo corte de sempre). Só-local. */
  pararLeitura?: () => void
  /**
   * G.13 §7 fase B (docs/G13-PALCO-NO-USO-REAL.md) — fallback de área de
   * transferência via `clipboard` do Electron, para quando
   * `navigator.clipboard` falha dentro do `BrowserWindow` (permissão negada,
   * contexto sem gesto do usuário reconhecido). Só o terminal embutido usa
   * (Ctrl+C/Ctrl+Shift+C/Ctrl+Shift+V/clique direito, `PainelTerminal.tsx`).
   * SÍNCRONO (ao contrário de `navigator.clipboard`, que é Promise) — é a
   * própria API do Electron. Opcional: só a Ilha (preload) implementa — a
   * mesa roda num navegador comum, sem `clipboard` nativo do Electron por
   * perto, e usa só `navigator.clipboard` mesmo (sem fallback; de todo jeito
   * a mesa nunca monta o terminal).
   */
  lerAreaDeTransferencia?: () => string
  /** Ver `lerAreaDeTransferencia`. */
  escreverAreaDeTransferencia?: (texto: string) => void
  /** Devolve ao main o áudio do PC que a Mikoshi pediu para escutar. */
  responderCapturaPc: (id: string, pcm: ArrayBuffer | null) => void
  /** Liga/desliga a fala da Mikoshi. */
  definirMudo: (mudo: boolean) => void
  /**
   * G.10.3 (docs/G10-CONVERSA.md §10.3): o Reprodutor confirma que UMA
   * sentença tocou até o FIM (nunca a que foi cortada no meio — ver
   * reprodutor.ts). Só-local (CANAIS_SO_LOCAIS em index.ts): a mesa nunca
   * monta um Reprodutor (useMikoshiRuntime.ts é exclusivo da Ilha).
   */
  sentencaTocada: (turnoId: string, sentenca: string) => void
  /** Encerra a sessão atual do agente; a memória em arquivo continua intacta. */
  novaConversa: () => void
  /** Pede o estado atual de "iniciar com o Windows" (vem via evento 'autostart'). */
  pedirAutostart: () => void
  /** Só muda quando o Jean decide explicitamente pela UI. */
  definirAutostart: (ligado: boolean) => void
  /** Pede o estado atual de "ela percebe o que estou fazendo" (vem via 'contexto-percebendo'). */
  pedirContexto: () => void
  /** Toggle de privacidade do G.5 — só muda quando o Jean decide. */
  definirContexto: (ligado: boolean) => void
  /** G.14 onda 3: pede o estado atual das preferências CONVERSA (vem via 'preferencias'). Vale pela mesa também. */
  pedirPreferencias: () => void
  /** Set parcial — só os campos presentes mudam. `modelo` vale a partir do PRÓXIMO turno; especulação/backchannel valem na hora. Vem via 'preferencias'. */
  definirPreferencias: (parcial: Partial<Omit<Preferencias, 'versao'>>) => void

  // --- A ilha (docs/G7.7-OVERLAY.md): a janela principal virou overlay ---
  /** true = mouse sobre o gatilho/dropdown/chat: a janela deixa de ser clique-através. */
  definirHoverJanela: (hover: boolean) => void
  /** Abriu o painel de chat — a janela vira focável para aceitar digitação. */
  focarChat: () => void
  /** Fechou o painel de chat (Esc/botão) — devolve o foco para quem estava antes. */
  desfocarChat: () => void

  // --- Espelhos do modo trabalho (docs/G7.8-PALCO.md §7.8.5) ---
  /** Pede o resumo da atividade já ativa em disco — sem isto, reabrir o app com uma atividade em andamento deixava a UI cega até a próxima transição. */
  pedirAtividadeAtiva: () => void
  /** Pede a lista inteira de atividades vivas, uma por projeto (vem via `atividades`). Vale pela mesa também. */
  pedirAtividades: () => void
  /** G.13 §9: pede os gates do plano abertos (vem via `gates-do-plano`). Vale pela mesa também. */
  pedirGatesDoPlano: () => void
  /** G.17 §A: pede as perguntas abertas da Arquiteta (vem via `perguntas-abertas`). Vale pela mesa também. */
  pedirPerguntasAbertas: () => void
  /**
   * G.17 §A: a resposta do Jean a uma pergunta da Arquiteta, pela tela — o
   * MESMO depósito de `responder_a_arquiteta`. `opcao` é o rótulo escolhido
   * (ou ausente, quando ele escreveu "outro"); `texto` é o que ele escreveu
   * (pode ser vazio se escolheu uma opção). Vem via `pergunta-respondida`.
   */
  responderPergunta: (apelido: string, id: string, resposta: { opcao?: string; texto: string }) => void
  /**
   * G.13 §9: a decisão do Jean sobre o plano, pela tela — o MESMO depósito
   * que `responder_a_arquiteta` usa quando ele decide pela conversa
   * (`TrabalhoService.responderArquiteta`). `aprovar` põe a arquiteta para
   * executar; `reprovar` faz ela revisar o plano com o `texto` e pedir o ok
   * de novo (por isso o texto é obrigatório ao reprovar). Vem via
   * `plano-decidido`.
   */
  decidirPlano: (apelido: string, decisao: 'aprovar' | 'reprovar', texto: string) => void
  /** Pede o buffer já acumulado do espelho de um projeto (vem via 'trabalho-espelho'). */
  pedirEspelhoTrabalho: (apelido: string) => void
  /**
   * G.13 §11: pede a LINHA DO TEMPO de uma atividade (vem via
   * `linha-do-tempo`) — chamado ao abrir a aba, e reemitido sozinho a cada
   * evento novo do projeto (não precisa ser chamado de novo por polling).
   * Vale pela mesa também, mesmo motivo de `pedirEspelhoTrabalho`.
   */
  pedirLinhaDoTempo: (apelido: string, slug?: string) => void
  /**
   * G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.4): pede a lista de
   * atividades fechadas de todos os projetos (vem via `backlog`) — chamado
   * quando o seletor de backlog da dock lateral abre. Vale pela mesa também.
   */
  pedirBacklog: () => void
  /** G.20 §4: pede os apelidos dos projetos registrados (vem via `projetos`). Vale pela mesa. */
  listarProjetos: () => void
  // --- Assuntos (G.19, docs/G19-ASSUNTOS.md) ---
  /** Pede a lista (vem via `assuntos`). Vale pela mesa também. */
  listarAssuntos: () => void
  /** Abre (carrega no contexto dela) um assunto existente pela tela — o mesmo caminho da ferramenta `abrir_assunto`; o pacote entra no próximo turno. */
  abrirAssunto: (id: string) => void
  /** Fecha um assunto aberto agora (resumo por Haiku, memória da categoria), sem esperar o ócio. */
  fecharAssunto: (id: string) => void
  /** Cria um assunto novo, já aberto e em foco, numa categoria (nova ou existente). */
  criarAssunto: (categoria: string, titulo: string) => void
  renomearAssunto: (id: string, titulo: string) => void
  moverAssunto: (id: string, categoria: string) => void
  /** Interrompe a sessão de trabalho em andamento — a única ação da dock. */
  interromperTrabalho: (apelido: string) => void
  /**
   * Manda um RECADO para a arquiteta que está conduzindo a atividade
   * (item 4 de docs/PONTOS-FRACOS-ARQUITETA.md): chega anexado ao resultado da
   * próxima ferramenta que ela chamar, sem cortar o turno. É o meio-termo que
   * faltava entre responder uma pergunta e matar a sessão.
   */
  recadoTrabalho: (apelido: string, texto: string) => void
  /** Pede o conteúdo do doc da atividade ou do overview do discovery (vem via 'atividade-doc'). */
  pedirDocAtividade: (apelido: string, tipo: 'atividade' | 'overview') => void
  /**
   * "Assumir" (G.13 §12, docs/G13-PALCO-NO-USO-REAL.md §12) — pausa a
   * arquiteta (sem cancelar a atividade) e prepara a MESMA sessão dela
   * para o terminal embutido; a resposta chega por `assumir-pronto`, e é
   * ela (não esta chamada) que diz se dá para abrir. Reescrito nesta
   * rodada: antes abria o Windows Terminal (`wt.exe`) retomando a sessão
   * do EXECUTOR — a saída consciente do princípio 1 ("dentro da Mikoshi
   * nunca se opera") virou "operar sem sair da Mikoshi", com a mesma
   * sessão da arquiteta, no terminal da própria dock.
   */
  assumirTrabalho: (apelido: string) => void
  /**
   * "Devolver" (G.13 §12) — a chave que troca de lugar com `assumir`
   * enquanto a atividade está assumida: sai do `claude` no terminal
   * embutido (se a sessão vps estiver viva), tira o marcador `assumida` e
   * relança a arquiteta em modo autônomo na mesma sessão. Resposta por
   * `devolvido`.
   */
  devolverTrabalho: (apelido: string) => void

  // --- A cabine (docs/G9-CABINE.md §4 9.3) ---
  /**
   * A vitrine aberta ou a mesa visível chamam isto para dizer que alguém
   * está olhando — é o que liga/desliga o laço de `MiniaturaCabineService`
   * do lado do main (custo zero sem consumidor). Cada lado manda o par
   * certo: `true` ao montar/ficar visível, `false` ao desmontar/ficar
   * oculto.
   */
  observarCabine: (ativo: boolean) => void
  /**
   * "Assumir a cabine" (docs/G9-CABINE.md §4 9.3): só a Ilha implementa de
   * verdade (precisa de `shell.openExternal` do Electron) — a mesa mostra
   * "assumir pelo PC" em vez de expor este botão, porque o túnel SSH que
   * abre o noVNC é sempre o do PC do Jean, nunca o do navegador de onde a
   * mesa é servida.
   */
  assumirCabine: () => void

  // --- Arquivos da VPS (G.13, docs/G13-PALCO-NO-USO-REAL.md item 9) ---
  /**
   * Pede a listagem de uma pasta sob `/home/jean` na VPS (vem via
   * `vps-listagem`). Só-local (CANAIS_SO_LOCAIS em index.ts): nunca pela mesa
   * na web — arquivos do PC do Jean não atravessam a rede sem ele decidir.
   */
  listarVps: (caminho: string) => void
  /** Pede o conteúdo de um arquivo sob `/home/jean` na VPS (vem via `vps-arquivo`). Só-local, mesmo motivo de `listarVps`. */
  lerArquivoVps: (caminho: string) => void
  /**
   * G.13 §8: pede o conteúdo de um documento para abrir numa aba do card
   * MIKOSHI (vem via `vps-documento`) — o teto depende da categoria do
   * arquivo, decidida no main (`lerDocumentoVps`/`shared/documentos.ts`).
   * Só-local, mesmo motivo de `listarVps`/`lerArquivoVps`.
   */
  lerDocumentoVps: (caminho: string) => void
  /**
   * G.13 §8 fase 2 (docs/G13-PALCO-NO-USO-REAL.md §8): baixa o documento
   * inteiro — abre a janela "salvar como" do Windows (decisão do Jean),
   * sugerindo a pasta Downloads e um nome seguro; vem via `vps-download`,
   * até dois disparos: `'baixando'` e depois `'concluido'`/`'erro'`/
   * `'cancelado'` (o Jean fechou a janela sem escolher). Só-local, mesmo
   * motivo de `lerDocumentoVps`; funciona também para um documento sem
   * visualizador ou maior que o teto de leitura — o download não passa pelo
   * teto da tela.
   */
  baixarDocumentoVps: (caminho: string) => void
  /**
   * G.13 §8 fase 2: `shell.showItemInFolder` no arquivo já baixado — NUNCA
   * `shell.openPath` (mostrar na pasta, não abrir/executar o que foi
   * baixado). O main só aceita um `destino` que ele mesmo salvou nesta
   * sessão (`destinoPermitido`, `main/downloads.ts`) — qualquer outro
   * caminho é recusado em silêncio. Só-local, mesmo motivo de `lerDocumentoVps`.
   */
  mostrarDownloadNaPasta: (destino: string) => void

  // --- Conversas (G.13, docs/G13-PALCO-NO-USO-REAL.md item 7) ---
  /** Pede o cadastro de conversas (vem via `conversas`). Vale pela mesa também — é o Jean autenticado. */
  listarConversas: () => void
  /**
   * Troca a conversa ativa: se `sessionId` já é a ativa, só reemite o
   * histórico; senão corta fala/turno em andamento e retoma essa sessão do
   * SDK (vem via `conversa-aberta`, seguido de `conversas` atualizada).
   */
  abrirConversa: (sessionId: string) => void
  /** Renomeia a conversa (`renameSession` do SDK) — reemite `conversas`. */
  renomearConversa: (sessionId: string, titulo: string) => void
  /** Põe/tira a conversa de um grupo (`tagSession` do SDK, `null` tira) — reemite `conversas`. */
  agruparConversa: (sessionId: string, grupo: string | null) => void

  // --- Terminal embutido (G.13 §7, docs/G13-PALCO-NO-USO-REAL.md) ---
  /**
   * Abre a sessão `tipo` (cria o pty se ainda não existe; se já está viva,
   * só reemite o estado com o buffer acumulado) — vem via `terminal-estado`.
   * `cols`/`rows` são a medida do terminal no instante do clique na aba.
   * Só-local (CANAIS_SO_LOCAIS em index.ts): a mesa na web nunca abre nem vê
   * terminal — bytes de um shell do PC do Jean não atravessam a rede.
   *
   * G.13 §12: o quarto argumento, opcional, é o "assumir" — só o APELIDO
   * do projeto, nunca o comando em si (o comando nasce no main, a partir
   * do registro, com o id de sessão validado como UUID e a pasta escapada
   * — ver `TrabalhoService.comandoAssumir`). Vale só para `tipo: 'vps'`;
   * chamado depois de `assumir-pronto` chegar sem erro.
   */
  abrirTerminal: (
    tipo: TipoTerminal,
    cols: number,
    rows: number,
    opts?: { assumir: string }
  ) => void
  /** Manda o que foi digitado/colado para o pty. Só-local, mesmo motivo de `abrirTerminal`. */
  escreverTerminal: (tipo: TipoTerminal, dados: string) => void
  /** Redimensiona o pty (ResizeObserver + fit do xterm decidem quando). Só-local. */
  redimensionarTerminal: (tipo: TipoTerminal, cols: number, rows: number) => void
  /** Mata a sessão — fechar só a ABA (desmontar o componente) não chama isto. Só-local. */
  fecharTerminal: (tipo: TipoTerminal) => void
  /**
   * G.13 §7 fase B: pede `terminal-estado` (sem buffer) de cada sessão que
   * já existiu — a dock remonta `PainelTerminal` toda vez que a aba
   * fecha/reabre ou troca para outra aba, e sem isto o LED de uma sessão
   * ainda viva no main voltava para "nunca aberta" nesse remonte.
   * `PainelTerminal` chama uma vez no mount. Só-local, mesmo motivo dos
   * outros métodos de terminal.
   */
  consultarTerminais: () => void
}

/** API exposta só na janela do HUD (overlay) — deliberadamente menor que MikoshiApi. */
export type HudApi = {
  onEvent: (cb: (evt: MikoshiEvent) => void) => () => void
  onSinal: (cb: (sinal: SinalAudio) => void) => () => void
  /** true = mouse sobre o orb: a janela deixa de ser clique-através. */
  definirHover: (hover: boolean) => void
  /** Arrastou o orb — delta em pixels de tela. */
  arrastar: (dx: number, dy: number) => void
  /** Soltou o arraste — agora persiste a posição. */
  soltarArraste: () => void
  /** Clicou sem arrastar — traz o console para frente. */
  abrirConsole: () => void
}
