#!/usr/bin/env node
/**
 * A ARQUITETA (etapa 8.4b, docs/G8-MIKOSHI-SERVIDOR.md §0.6.3): a parte da
 * Mikoshi que veste arquiteta e conduz o ciclo da metodologia — rodando 100%
 * na VPS, sob tmux, escrevendo no mesmo JSONL que a Mikoshi já segue.
 *
 * É irmã do `ponte-trabalho.mjs`, e de propósito quase igual a ele: **a
 * arquiteta é só mais uma sessão destacada**. Toda a máquina da 8.4 é reusada
 * sem mudança — tmux, o fluxo de eventos em arquivo, o `tail -F` reconectável,
 * o arquivo sentinela do `interromper`. O que é novo são duas coisas:
 *
 *  1. **O conjunto de ferramentas.** Em vez das ferramentas de um executor
 *     (Bash, Read, Edit), ela recebe o ciclo de atividade
 *     (`arquiteta.bundle.mjs`, gerado de src/main/arquiteta.ts). É ela quem
 *     chama `executar_fase`, e a fase vira um processo FILHO deste — que é o
 *     buraco que a 8.4 deixou: a fase sobrevivia ao app fechar, mas a coleta de
 *     evidência, o julgamento e a chamada da fase seguinte não.
 *  2. **O canal de pergunta.** Quando ela precisa do Jean, emite um evento no
 *     JSONL e espera um ARQUIVO de resposta — mesmo padrão do sentinela do
 *     `interromper`. Se a Mikoshi estiver fechada, a pergunta fica no arquivo e
 *     aparece quando ela voltar (o `aguardando-jean` que a §5.5 disse que
 *     faltava). Esperando por arquivo, a arquiteta não consome turno nenhum.
 *
 * Argumentos posicionais e o resto por STDIN, como sempre: o pedido do Jean
 * passa fácil de dezenas de KB, e citação em camada é onde este projeto erra
 * (§6.2).
 *
 * Desde a 8.6 os CONTRATOS não vêm mais no hand-off: eles são lidos AQUI, de
 * `/home/jean/metodologia.md` (+ `claude-especialista.md`), que é onde os dois
 * documentos vivos passaram a morar (§0.6). O lado Windows manda o pedido e os
 * dados do projeto; o que dirige o comportamento mora na mesma máquina que
 * executa.
 */
import { createInterface } from 'readline'
import { appendFileSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, watch, writeFileSync } from 'fs'
import { execFileSync } from 'child_process'
import { createHash } from 'crypto'
import { dirname, join, resolve as resolverCaminho, sep } from 'path'
import { fileURLToPath } from 'url'
import { query } from '@anthropic-ai/claude-agent-sdk'
import { iniciarHistoriador } from './historiador.mjs'
import { executorDe } from './chave-da-sessao.mjs'
// FLUXO-V3 F5 (docs/FLUXO-V3.md §4) — o documentador de fundo: a `.IA` de cada repositório tocado, escrita e commitada DEPOIS do
// merge, no mesmo molde do historiador (fila de um por vez, erro nunca derruba esta ponte, `fechar()` antes do `processo-fim`).
import { iniciarDocumentador } from './documentador.mjs'
import { documentacaoPorPassada, enfileirarEDispararPassada } from './passada-de-documentacao.mjs'
// 23/12 — o registro de dificuldades: a varredura do projeto é solta num processo à parte quando a atividade conclui (nenhum agente muda).
import { dispararVarredura as dispararVarreduraDeDificuldades } from './dificuldades.mjs'
import { lerCardPelaWeb } from './mcp-web.mjs'
import { abreComCardNaAbertura, blocoDoCardNaAbertura, blocoDosTrabalhosDaAtividade, ehArquitetaQueEscreveASpec, passoDoCardNaAbertura } from './card-na-abertura.mjs'
import { lerCardPelaVps } from './ambiente-por-procuracao.mjs'
// G.28 E8/E6 (docs/G28-EVOLUCAO-DO-FLUXO-DA-ARQUITETA.md §3/§6) — o índice
// consultável sobre o log e o juiz de trajetória, os dois em segundo plano,
// no MESMO molde do historiador acima (erro nunca derruba esta ponte).
import { abrirIndice, projetarEvento } from './indice.mjs'
import { ajusteDaConducao, medidorDaPonte } from './custo-da-sessao.mjs'
import { criarOuvinteDoJuiz, expandirHome as expandirHomeDaRegua, iniciarJuiz, textoDoJuizParaRegua } from './juiz.mjs'
// G.25 §12 item 1 (rodada 4f) — a lista de ferramentas de harness negadas,
// compartilhada com `ponte-trabalho.mjs` (ver o comentário do módulo).
import { FERRAMENTAS_DE_HARNESS } from './ferramentas-negadas.mjs'
import { comSemAtribuicao } from './sem-atribuicao.mjs'

/**
 * G.15 (g), docs/G15-VELOCIDADE-DA-COMUNICACAO.md §5: até aqui os arquivos
 * sentinela (a resposta do Jean, o pedido de interromper) só eram vistos por
 * `setInterval` de 700 ms — até 700 ms de espera, ~350 ms em média, em cada
 * ida (o achado do §1.C/§3(g) do documento). Agora `watch()` (fs.watch) na
 * PASTA reage assim que o arquivo é criado — o `write` do lado da Mikoshi
 * dispara o evento quase na hora (dezenas de ms, o RTT de rede). O poll
 * continua, só que BEM mais espaçado: é a rede de segurança para o caso (raro,
 * a VPS aqui é disco local) de `fs.watch` perder um evento, não o caminho
 * principal.
 */
const POLL_DE_RESERVA_MS = 5000

/**
 * ITEM 19 (docs/PONTOS-FRACOS-ARQUITETA.md): "compactação de contexto — a
 * regra existe, o mecanismo não". Confirmado por `grep` antes de mexer: nem
 * aqui, nem em `src/main/arquiteta.ts`, nem em `src/main/conversa.ts` havia
 * `autoCompactEnabled`/`autoCompactWindow` nenhum — uma atividade longa
 * ESTOURA hoje em vez de degradar. O mecanismo que faltava é o mesmo da
 * G.10.5 (`src/main/agent.ts`, `JANELA_AUTOCOMPACT`, resolvido no commit
 * `179ad11` do mesmo dia): `Options.settings` aceita `autoCompactEnabled`/
 * `autoCompactWindow`/`precomputeCompactionEnabled` (sdk.d.ts:7642,7415,7646),
 * a compactação é suffix-preserving (`SDKCompactBoundaryMessage.compact_metadata
 * .preserved_segment`/`preserved_messages`, sdk.d.ts:3159-3184), e não existe
 * `clearToolUses`/`contextManagement` neste SDK (zero ocorrências, conferido
 * de novo aqui, não só copiado do comentário de lá).
 *
 * A JANELA AQUI NÃO REUSA o número de `agent.ts` (80 mil) — o critério é
 * outro, e é o motivo do item 19 ter sido escrito para a arquiteta separado
 * do resto: ela lê EVIDÊNCIA CRUA (`observar_projeto`/`revisar_mudanca` rodam
 * `git diff`/log de comando pelo `execFile` de `observar()`, com `maxBuffer:
 * 4 * 1024 * 1024` — um ÚNICO retorno de ferramenta pode ser gigante, ao
 * contrário de qualquer ferramenta da conversa local ou desta ponte de chat,
 * que devolvem texto curto), e o custo de estourar não é um turno lento — é
 * a ATIVIDADE INTEIRA perdida, porque não há como retomar uma sessão que
 * morreu de contexto cheio no meio de uma fase (poderia ser horas de
 * trabalho, contra os "sete minutos" que motivaram a 10.5).
 *
 * A CONTA (estimativa por contagem de caracteres, NÃO por telemetria — este
 * mecanismo nunca rodou numa atividade real de horas; ver o item 19 do
 * `docs/PONTOS-FRACOS-ARQUITETA.md` atualizado por esta mudança):
 *  - O CUSTO FIXO por turno é o `systemPrompt` (só "## Contrato da
 *    arquiteta" de `metodologia.md` — 26.024 caracteres nas linhas 25-217 da
 *    semente em `ponte/metodologia.md`, medido com `wc -c`; o contrato do
 *    executor e o do revisor NÃO entram aqui, só na sessão-FILHA de cada
 *    fase/review) mais os ~17 esquemas de ferramenta que `criarFerramentasArquiteta`
 *    registra (`src/main/arquiteta.ts`) — descrições longas de propósito
 *    (cada uma é a única instrução que a arquiteta tem para aquela
 *    ferramenta). A ~4 caracteres por token (proporção usual para
 *    português/markdown), a conta fica por volta de 14-15 mil tokens fixos
 *    ANTES de qualquer evidência entrar — mais alto que os 27 mil medidos no
 *    PC (`agent.ts`) não seriam por acaso: lá o número é medido de verdade;
 *    aqui é estimado, e a estimativa É menor porque a arquiteta não carrega
 *    ferramentas de sentidos/memória/projetos que o PC carrega.
 *  - O TETO é a janela de contexto do modelo — 200 mil tokens é o valor
 *    documentado publicamente pela Anthropic para os modelos Claude atuais
 *    (não confirmado neste `sdk.d.ts`, que não declara um default de
 *    `contextWindow` por modelo — por isso "documentado publicamente", não
 *    "conferido no arquivo", e é a diferença que este comentário está
 *    marcando de propósito, no mesmo espírito de "confira você mesmo antes
 *    de usar"). Passar disso é o estouro que o item 19 descreve.
 *  - ERRAR PARA O LADO CONSERVADOR: o custo de compactar cedo demais aqui é
 *    perder um pouco de contexto recente ainda descartável; o custo de
 *    compactar tarde demais é a atividade inteira. Por isso a janela fica
 *    numa fração BEM menor do teto do que os ~80 mil de `agent.ts` (que são
 *    ~40% da zona patológica medida de 193 mil) — 60 mil é ~30% dos 200 mil,
 *    de propósito mais folgado.
 *  - 60 mil ainda fica claramente acima do custo fixo estimado (14-15 mil) —
 *    não compacta a cada chamada trivial — e dá margem para uma evidência de
 *    tamanho médio (um diff de algumas dezenas de milhares de tokens) ainda
 *    caber num turno sem estourar antes do próximo ciclo de compactação.
 *
 * Quando esta ponte tiver rodado de verdade numa atividade de horas, o
 * ajuste é AQUI, com a medição ao lado — mesmo padrão do comentário de
 * `JANELA_AUTOCOMPACT` em `agent.ts`, que este comentário imitou de
 * propósito em vez de inventar um formato novo.
 *
 * 28/10 (leitura CORRIGIDA em 20/11, ver o bloco abaixo): a atividade de teste da REIN mostrou que o número não é o gatilho: com 120 mil a
 * PO compactou duas vezes em 2,5 min (95 mil → 5,7 mil, 120 s; 89 mil → 6,5 mil, 131 s), porque o rabo preservado reentra e estoura de
 * novo: um LAÇO de 2 min por turno. A "folga" que se concluiu ali era engano: o número é a JANELA, e os 60 mil que se mantiveram por isso
 * eram descartados pelo SDK (abaixo do piso de 100 mil), por isso a compactação nunca rodou (0 `contexto-podado` em 1.189 `uso`).
 */
/**
 * 20/11 (CAUSA DA COMPACTAÇÃO QUE NUNCA RODOU, medida no SDK 0.3.238 instalado — o binário `claude` de
 * `@anthropic-ai/claude-agent-sdk-linux-x64`, o `sdk.d.ts` só diz "Auto-compact window size"):
 *  1. o schema da configuração é `autoCompactWindow: int().min(1e5).max(1e6).optional().catch(void 0)`: o piso é 100 mil e valor fora
 *     da faixa NÃO dá erro, vira `undefined` em silêncio. Os 60 mil de antes eram descartados, a configuração nunca valeu.
 *  2. sem ela a janela é a do modelo, e o gatilho é janela − 33 mil. Nos registros de 20/11 a Arquiteta passou de 190 mil sem uma poda
 *     (`contexto-podado` zero, 173/180/182/191 mil em chamadas seguidas): a janela efetiva dela não é de 200 mil (o gatilho seria 167 mil).
 *  3. e o número NÃO é a folga que o comentário de 28/10 supunha: é a JANELA (`$8()` faz `min(janelaDoModelo, autoCompactWindow)`), e o
 *     gatilho é janela − min(saídaMáxima, 20 mil) − 13 mil. Os 120 mil de 28/10 valiam (> 100 mil): gatilho 87 mil, e mediu-se 95 e 89 mil.
 * Logo o valor certo para compactar perto do teto é teto + 33 mil, derivado abaixo, nunca um número solto.
 */
export const RESERVA_DA_SAIDA_DO_RESUMO_NO_SDK = 20_000
export const FOLGA_DO_GATILHO_NO_SDK = 13_000
export const PISO_DA_JANELA_NO_SDK = 100_000
/**
 * Onde a compactação automática deve disparar (tokens de contexto), e o teto que decide retomar sessão: é o mesmo número.
 * 20/11, rodada 12 do modo teste (janela do modelo medida: 1.000.000): com 150 mil ela disparou 5 vezes em 90 min (entre 149 e 156 mil,
 * caindo a 5–11 mil; 30 a 95 s cada) e o saldo em dinheiro foi nulo: ~US$ 1,5 de custo (a chamada de resumo, que não entra em `uso`,
 * mais a regravação do cache) contra até US$ 1,3 de leitura de cache poupada; em 2 das 5 perdeu. O ponto de equilíbrio fica entre 11 e 21
 * chamadas depois dela. Com 180 mil (janela 213 mil, dentro de 100 mil–1 milhão do SDK; gatilho = janela − 33 mil) ela vira rede de
 * segurança para o contexto que cresce de verdade (atividades reais terminaram entre 154 e 212 mil), não rotina de 20 em 20 minutos.
 * Mesmo assim ela vale mais que a troca para sessão nova por contexto grande (16/11: 2 trocas, a 157 e 160 mil), que perde tudo.
 */
export const GATILHO_DE_COMPACTACAO_DA_ARQUITETA = 180_000
/** Depois de compactar, o contexto tem de ficar abaixo disto (fração do gatilho); senão o próximo turno recompacta (laço de 28/10). */
export const FRACAO_MAXIMA_DEPOIS_DE_COMPACTAR = 0.6

/** O `autoCompactWindow` que faz o SDK compactar em `gatilho` tokens: gatilho + reserva do resumo + folga, nunca abaixo do piso do SDK. */
export function janelaDeCompactacao(gatilho = GATILHO_DE_COMPACTACAO_DA_ARQUITETA) {
  return Math.max(PISO_DA_JANELA_NO_SDK, Math.round(gatilho) + RESERVA_DA_SAIDA_DO_RESUMO_NO_SDK + FOLGA_DO_GATILHO_NO_SDK)
}

const JANELA_AUTOCOMPACT_ARQUITETA = janelaDeCompactacao()

/**
 * O `subtype` de um `result` que não foi `success` chega do SDK em inglês (`error_max_turns`...), e o texto
 * "(terminou com problema: ...)" vira o resumo da fase na Frequência. Aqui vai em português; um código que não
 * conhecemos passa como veio — melhor um código cru que um motivo inventado.
 */
function motivoDoFimComProblema(subtype) {
  const conhecidos = {
    error_max_turns: 'limite de turnos atingido',
    error_during_execution: 'erro durante a execução',
    error_max_budget_usd: 'limite de custo atingido',
    error_max_structured_output_retries: 'limite de tentativas da saída estruturada atingido'
  }
  return conhecidos[subtype] ?? subtype
}

/**
 * G.29: as ferramentas que passam a bola entre papéis. Cada uma é um MARCO próprio: `classificarTexto` trata o texto que as
 * acompanha como `marco`, e o historiador escreve uma seção curta por elas (`criarOuvinteDoHistoriador`). Nomes CURTOS.
 */
export const PASSAGENS_DE_BOLA = ['entregar_para_qa', 'entregar_para_revisao', 'liberar_publicacao', 'entregar_veredito_qa', 'pedir_triagem', 'responder_triagem', 'registrar_pendencias']

/**
 * Item C da rodada 0 da REIN (PENDENCIAS-V2, 28/10): as ferramentas de ENTREGA — as únicas cujo `tool_result` passa a bola NO MEIO do
 * turno. Medido em 28/10: a troca de papel acontecia no primeiro `tool_result` que mudava o estado (o `acrescentar_fase` origem review
 * do fechamento levou a atividade a `executando`) e cortou o turno da Arquiteta — o `[corrige]` do Mobile ficou sem fase e virou
 * pendência. Qualquer outra mudança de estado espera o FIM do turno, onde a checagem do fim da perna já existe. `iniciar_atividade`
 * e `assumir_atividade` entram porque a própria ferramenta diz "a ponte passa a bola" (perfil que dispensa a PO; atividade assumida
 * que é de outro papel); `reabrir_fase` não entra: o techlead continua com a bola. Nomes CURTOS, como `PASSAGENS_DE_BOLA`.
 */
export const FERRAMENTAS_DE_ENTREGA = ['aprovar_spec', 'aprovar_plano', 'entregar_para_qa', 'entregar_veredito_qa', 'pedir_triagem', 'responder_triagem', 'iniciar_atividade', 'assumir_atividade']

/**
 * Item D7 da rodada 0 da REIN (PENDENCIAS-V2, 28/10), a forma final: PREVENÇÃO em vez de recusa explicativa. Medido no SDK real
 * (/tmp/teste-hook-disallowed.mjs): ferramenta em `disallowedTools` some da lista do modelo e NEM o gancho `PreToolUse` NEM o `canUseTool`
 * são consultados quando ele tenta chamá-la ("No matching deferred tools found" / "Permission … denied"); a recusa que lista as
 * ferramentas do papel só existiria expondo os 41 esquemas em toda perna — dezenas de KB por turno para a QA e o techlead. Então a
 * abertura de TODA perna termina com a lista das ferramentas do papel e cita, nominalmente, as que ele costuma confundir (a QA bateu 3
 * vezes em `observar_projeto`; o techlead tentou `testar_na_tela`; na triagem a Arquiteta tentou `marcar_fase`).
 */
const FERRAMENTAS_QUE_O_PAPEL_CONFUNDE = {
  po: ['definir_fases', 'executar_fase'],
  'arquiteta-plano': ['executar_fase', 'marcar_fase', 'julgar_fase'],
  'arquiteta-triagem': ['marcar_fase', 'executar_fase', 'definir_fases'],
  'arquiteta-fechamento': ['executar_fase', 'julgar_fase', 'testar_na_tela'],
  techlead: ['testar_na_tela', 'definir_fases', 'perguntar_ao_jean'],
  qa: ['observar_projeto', 'executar_fase', 'julgar_fase']
}
/** A linha do fecho de toda abertura: as ferramentas da perna (nomes curtos) e as de outro papel que a chamada nega. Vazia sem lista. */
export function linhaDasFerramentasDaPerna(papel, momento, ferramentas) {
  // O caderno tem a regra dele na abertura, logo acima desta linha.
  const lista = (Array.isArray(ferramentas) ? ferramentas : []).map((n) => String(n).replace(/^mcp__arquiteta__/, '')).filter((n) => n && n !== 'anotar_no_caderno')
  if (!lista.length) return ''
  const chave = papel === 'arquiteta' ? `arquiteta-${momento ?? 'plano'}` : papel
  const confunde = (FERRAMENTAS_QUE_O_PAPEL_CONFUNDE[chave] ?? []).filter((n) => !lista.includes(n))
  // 08/12: a lista vai em nome curto (é mais legível e é como as descrições citam), mas a chamada pelo nome curto falha — ver
  // `nomeSemPrefixoNoResultado`. A frase fica no meio da linha: o fim dela é conferido por regex nos testes.
  const exemplo = lista.find((n) => !n.startsWith('mcp__'))
  const prefixo = exemplo ? ` Chame cada uma pelo nome completo, com o prefixo mcp__arquiteta__ (ex.: mcp__arquiteta__${exemplo}): "No such tool available" quer dizer nome sem o prefixo, nunca ferramenta tirada.` : ''
  return `Suas ferramentas nesta perna: ${lista.join(', ')}.${prefixo} Não existe outra: o que não está aqui (${confunde.length ? `${confunde.join(', ')}…` : 'as dos outros papéis'}) é de outro papel e a chamada é negada.`
}
/**
 * PENDENCIAS-V3 1.36 (BK, 30/10): a função que monta a linha "Tetos de texto" vem do bundle dos papéis (`linhaDosTetosDeTexto`, que lê
 * `TETOS_DOS_AGENTES` — o mesmo número que a ferramenta usa para recusar). A ponte a recebe de `carregarAgentes` por `fixarLinhaDosTetos`:
 * este módulo não importa o bundle (ele é carregado por `import()` dinâmico, para a ponte subir mesmo sem ele). Sem função, sem linha.
 */
let linhaDosTetosDoBundle = null
export function fixarLinhaDosTetos(fn) {
  linhaDosTetosDoBundle = typeof fn === 'function' ? fn : null
}
/** A linha dos tetos de texto das ferramentas do papel (vazia sem o bundle novo, ou para papel que ele não conhece). */
export function linhaDosTetosDaPerna(papel, momento) {
  try {
    return linhaDosTetosDoBundle ? String(linhaDosTetosDoBundle(papel, momento) ?? '') : ''
  } catch {
    return ''
  }
}
/** Avaliação de 30/10 (PO): a tabela `TETOS_DOS_AGENTES` do bundle, para o molde da SPEC na abertura da PO citar os números da ferramenta (nunca copiados à mão). */
let tetosDosAgentes = null
export function fixarTetosDosAgentes(tetos) {
  tetosDosAgentes = tetos && typeof tetos === 'object' ? tetos : null
}

/**
 * Avaliação de 30/10 (PO): o molde da SPEC na ABERTURA da PO — a seção "Experiência" saiu incompleta em 3 de 4 atividades e a SPEC
 * passou do teto em 3 de 4, porque o molde e os tetos só apareciam na recusa de `aprovar_spec`/`registrar_atividade`. Os números vêm
 * de `TETOS_DOS_AGENTES` (`fixarTetosDosAgentes`); sem o bundle, o molde sai sem número. Exportada para o teste.
 */
export function moldeDaSpecParaAPo() {
  const T = tetosDosAgentes ?? {}
  const secao = Number.isFinite(T.secaoDoRegistro) ? ` (até ${T.secaoDoRegistro} caracteres cada)` : ''
  const discovery = Number.isFinite(T.secaoDeDiscovery) ? ` (até ${T.secaoDeDiscovery})` : ''
  return (
    `Molde da SPEC — prefira escrever_spec (a SPEC inteira, estruturada, numa chamada); para gravar por seção: \`secao: "SPEC — Escopo"\` (uma seção por \`registrar_atividade\`; o SPEC.md acumula e a última versão de cada seção vale)${secao}: ` +
    '"SPEC — Objetivo" (o que muda para quem usa); "SPEC — Escopo" (dentro / fora); "SPEC — Decidi sozinha" (só produto — nada de estado, campo, coluna, tabela, arquivo ou função); ' +
    '"SPEC — Como saber que ficou certo" (C1, C2… uma por linha, "quando X, Y deve acontecer"); "SPEC — Experiência" (fluxo numerado, os textos que a pessoa lê entre aspas, o que muda em cada tela e um cenário "Cn: quando … então …" por critério de tela/API); ' +
    `"SPEC — Perguntas para a Arquiteta" (um item por linha: o como, que é dela). O discovery (o que existe hoje, medidas, caminhos) NÃO vai na SPEC: seção à parte "Discovery — o que existe hoje"${discovery}. ` +
    'Massa de teste citada no pedido (uma OS, um id) vira "a confirmar pela QA", não critério fixo. Com critério de tela/API, olhe a experiência antes de `aprovar_spec`: ao menos um `ver_tela` ou um `chamar_api` GET. ' +
    'Com card: as decisões do time que valem aqui vão em `decisoesDoTime` do escrever_spec (seção "Decisões do time que valem aqui" do SPEC.md), com a origem como a abertura as lista.'
  )
}
/**
 * `texto` + a linha das ferramentas (quando há lista), separados por linha em branco; logo abaixo dela, na linha seguinte, os tetos de
 * texto das ferramentas do papel (o limite só aparecia NA recusa: 20 recusas de forma na quinta atividade da REIN, cada uma uma volta
 * de modelo com ~200 mil de contexto).
 */
const comFerramentas = (texto, papel, momento, ferramentas) => {
  const linha = linhaDasFerramentasDaPerna(papel, momento, ferramentas)
  if (!linha) return texto
  const tetos = linhaDosTetosDaPerna(papel, momento)
  return `${texto}\n\n${linha}${tetos ? `\n${tetos}` : ''}`
}

/** Quantas vezes, num mesmo processo, um turno terminado em texto vira pergunta ao Jean (ver o fim do laço de pernas). */
const MAX_TEXTO_VIRA_PERGUNTA = 5
/**
 * Item E da rodada 0 da REIN (PENDENCIAS-V2, 28/10): quantas vezes POR PERNA a ponte devolve o techlead/a QA à própria sessão
 * ("chame entregar_para_qa" / "entregue o veredito") antes de o texto virar pergunta ao Jean. Medido em 28/10: o techlead terminou o
 * turno com texto ("encerro minha sessão") com todas as fases ok em `executando`, virou cartão e o Jean levou 26 min para responder.
 * Uma vez: na segunda, aí sim é pergunta (algo de verdade o impede).
 */
const MAX_CUTUCADAS_SEM_ENTREGA = 1

/**
 * Esta ponte é a da pista `vps` de um projeto COM executor? Só então ela precisa ignorar, em `~/atividades`, o espelho das atividades
 * que rodam nas instâncias. Dentro da instância `MIKOSHI_EXECUTOR` existe (e não há `projetos.json`): lá nada muda, como em todo projeto
 * sem executor. Lê o `projetos.json` a cada chamada de propósito: a ponte é um processo longo e a web edita o arquivo.
 */
export function ehPontePistaVps(home, apelido) {
  if (!home || !apelido || process.env.MIKOSHI_EXECUTOR) return false
  return !!executorDe(home, apelido)
}

/**
 * Duas pistas: o que só quem monta o contexto sabe — a pista (`ehPontePistaVps`) e a atividade em curso (`atividadeViva`, que já ignora o
 * espelho de outra pista e a `registrada`). O contexto não lê variável de ambiente nem escolhe "a primeira pasta que achar".
 * Exportada para a suíte provar a fiação com o `blocoContextoDoProjeto` real (a `montarBlocoContexto` é um fecho do `main`).
 */
export function extrasDaPistaDoContexto(home, apelido) {
  if (!apelido) return {}
  const slugEmCurso = atividadeViva(home, apelido)?.slug
  return { ...(ehPontePistaVps(home, apelido) ? { soPistaVps: true } : {}), ...(slugEmCurso ? { slugEmCurso } : {}) }
}

/**
 * A atividade viva do projeto, lida direto do disco — a mesma regra de
 * `AtividadeService.obterAtiva` (src/main/atividades.ts): a pasta em
 * `~/atividades` com `atividade.json` deste apelido, fora de `concluida`,
 * `cancelada` e `registrada`. `null` sem projeto ou sem atividade.
 */
export function atividadeViva(home, apelido) {
  if (!home || !apelido) return null
  const soPistaVps = ehPontePistaVps(home, apelido)
  const raiz = join(home, 'atividades')
  let pastas = []
  try {
    pastas = readdirSync(raiz)
  } catch {
    return null
  }
  for (const nome of pastas.sort()) {
    try {
      const a = JSON.parse(readFileSync(join(raiz, nome, 'atividade.json'), 'utf8'))
      // A lista é a dos estados que NÃO têm sessão a conduzir. Os do G.29 (`plano`, `aguardando-ok`, `qa`, `revisao`,
      // `aguardando-merge`) ficam de fora dela de propósito: são todos vivos, e `scripts/testar-agentes-pernas.mjs` confere.
      if (a?.apelido !== apelido || ['concluida', 'cancelada', 'registrada'].includes(a.estado)) continue
      // Pista `vps` de projeto com executor: a pasta espelhada de uma atividade de instância não é desta ponte (nem para conduzir, nem para fechar).
      if (soPistaVps && a.pista !== 'vps') continue
      // `pasta` entrou com o G.29: a decisão da perna (`decidirPerna`) lê `triagem.json` e `atividade.json` da pasta viva.
      return { slug: a.slug ?? nome, titulo: String(a.titulo ?? nome), estado: String(a.estado ?? ''), pasta: join(raiz, nome) }
    } catch {
      // pasta sem atividade.json legível: não é atividade
    }
  }
  return null
}

/**
 * O que fecha o cartão do gate sob "o pedido" (24/10). `mensagemDoJean` é a mensagem que abriu a SESSÃO (ou o
 * último pedido novo, depois de uma atividade fechada) — serve à atividade que nasceu dela. Numa atividade
 * ASSUMIDA de uma registrada (achado de outra, ou "anota para depois") ela é o pedido de OUTRA: o que o Jean
 * escreveu à origem, ou só "Assuma X", um comando. Foi o que o cartão mostrou em 24/10. Nesse caso o texto certo é
 * o objetivo da própria atividade, que a Arquiteta registrou ao anotar o achado — e o título diz isso, porque
 * não é palavra do Jean e fingir que é seria a mentira que o campo `mensagemJeanBase64` existe para evitar.
 * Sem atividade viva, ou viva de pedido comum, vale a mensagem literal. `null`: o cartão sai sem o bloco.
 */
export function pedidoDoGate(home, apelido, mensagem) {
  if (home && apelido) {
    try {
      const viva = atividadeViva(home, apelido)
      if (viva) {
        const a = JSON.parse(readFileSync(join(home, 'atividades', viva.slug, 'atividade.json'), 'utf8'))
        const objetivo = String(a?.objetivo ?? '').trim()
        if ((a?.origem || a?.assumidaDeRegistrada) && objetivo) {
          const deOnde = a.origem?.titulo ? ` (achado durante "${a.origem.titulo}")` : ''
          return { titulo: `O objetivo desta atividade, como foi registrado${deOnde}`, texto: objetivo }
        }
      }
    } catch {
      // sem ler a atividade, cai na mensagem da sessão — o comportamento de antes
    }
  }
  const literal = String(mensagem ?? '').trim()
  return literal ? { titulo: 'O pedido, como o Jean escreveu', texto: literal } : null
}

/**
 * O pedido que era só uma pergunta: a plataforma abriu a atividade no envio
 * (estado `recebida`), a Arquiteta respondeu sem `iniciar_atividade`, e o turno
 * acabou. A resposta vira o "Resultado" no `historico.md`, a atividade fecha como
 * concluída e respondida, e a pasta vai para o backlog — o mesmo destino do
 * `concluir` (src/main/atividades.ts, `arquivarPasta`). Falha em qualquer passo
 * não derruba a sessão: a atividade fica onde está, visível.
 */
export function fecharRecebida(home, slug, resposta, custoUsd = 0) {
  const pasta = join(home, 'atividades', slug)
  const arquivo = join(pasta, 'atividade.json')
  try {
    const a = JSON.parse(readFileSync(arquivo, 'utf8'))
    if (a.estado !== 'recebida') return false
    const agora = new Date()
    const hora = `${String(agora.getHours()).padStart(2, '0')}:${String(agora.getMinutes()).padStart(2, '0')}`
    appendFileSync(join(pasta, 'historico.md'), `\n## Resultado (${hora})\n\n${String(resposta ?? '').trim() || '(sem texto)'}\n\n_Pedido respondido sem abrir trabalho: a Arquiteta respondeu e a atividade fechou como respondida._\n`, 'utf8')
    a.estado = 'concluida'
    a.respondida = true
    a.concluidaEm = agora.toISOString()
    a.custoConducaoUsd = (a.custoConducaoUsd ?? 0) + (Number(custoUsd) || 0)
    a.custoTotalUsd = (a.custoFasesUsd ?? 0) + a.custoConducaoUsd
    const destino = join(home, 'backlog', slug)
    mkdirSync(join(home, 'backlog'), { recursive: true })
    writeFileSync(arquivo, JSON.stringify(a, null, 2), 'utf8')
    // A conversa vai junto, como no concluir: sem o sessao.jsonl a atividade no backlog não teria histórico.
    copiarSessaoParaAtividade(pasta)
    renameSync(pasta, destino)
    a.pasta = destino
    writeFileSync(join(destino, 'atividade.json'), JSON.stringify(a, null, 2), 'utf8')
    return true
  } catch {
    return false
  }
}

/**
 * "Assuma a atividade registrada X" (2026-10-24): o pedido nasceu como `recebida` e é só um comando — o
 * `assumir_atividade` recusa enquanto há outra ativa, e a Arquiteta cancelava a casca para poder assumir (uma
 * atividade `cancelada` com custo de condução, espalhada pela Visão geral). Esta função roda ANTES do
 * `assumir_atividade` (hook `PreToolUse`, ver `hookAssumirFechaRecebida`): a recebida sem trabalho fecha como
 * respondida, no mesmo caminho de `fecharRecebida`, e a vaga fica livre. Só a `recebida` — qualquer outra ativa
 * continua recusando, como sempre. Custo zero na casca: o gasto até aqui segue na conta da atividade assumida.
 */
export function fecharRecebidaAoAssumir(home, apelido, slugAssumido, emitir) {
  // Sob executor, assumir outra registrada que não a da abertura é recusado pela ferramenta; fechar a recebida antes dessa recusa
  // deixaria a instância sem atividade por nada (mesma regra de `recusaDeAssumirSobExecutor`, em arquiteta.ts).
  if (process.env.MIKOSHI_EXECUTOR && process.env.MIKOSHI_ASSUMIR_SLUG !== slugAssumido) return false
  const viva = atividadeViva(home, apelido)
  if (!viva || viva.estado !== 'recebida' || viva.slug === slugAssumido) return false
  const fechou = fecharRecebida(home, viva.slug, `Era um comando, não um trabalho novo: a Arquiteta assumiu a atividade registrada \`${slugAssumido}\`.`, 0)
  if (fechou) emitir?.({ event: 'atividade-respondida', slug: viva.slug, motivo: 'assumiu-registrada' })
  return fechou
}

/** O hook `PreToolUse` do SDK para `mcp__arquiteta__assumir_atividade`: nunca bloqueia a ferramenta, só limpa a casca. */
export function hookAssumirFechaRecebida(home, apelido, emitir) {
  return async (input) => {
    try {
      const slug = typeof input?.tool_input?.slug === 'string' ? input.tool_input.slug : ''
      if (slug) fecharRecebidaAoAssumir(home, apelido, slug, emitir)
    } catch {
      // limpar a casca é conveniência; a ferramenta segue e recusa sozinha se houver outra ativa
    }
    return {}
  }
}

/**
 * ATIVIDADE NOVA, SESSÃO NOVA (2026-10-24). Em 23/10 a sessão da Arquiteta levou para uma atividade nova toda a
 * conversa da anterior: contexto velho, cache caro, decisões misturadas. O caminho: a atividade A fecha, a
 * Arquiteta pergunta "e agora?" (`perguntar_ao_jean`), o processo espera, e a resposta do Jean — que é um pedido
 * novo — cai na MESMA conversa. Quando isso acontece (uma atividade fechou nesta sessão e não há outra viva), a
 * resposta abre uma sessão nova do SDK, sem `resume`; o que é do projeto volta pelo prompt de sistema, e o que é
 * da atividade fechada está na pasta dela. Só no modo de sempre: `consulta` não tem atividade, e `exec-spec`/
 * `exec-plan` carregam a SPEC no prompt de sistema (uma sessão nova repetiria a execução).
 */
export function devePedirSessaoNova({ modo, encerrada, viva }) {
  return !modo && !!encerrada && !viva
}

/** O que a sessão nova lê primeiro: por que ela é nova, a pergunta que ficou sem resposta na antiga e o que o Jean disse. */
export function promptDeSessaoNova({ encerrada, pergunta, resposta }) {
  const como = encerrada?.tipo === 'cancelada' ? 'cancelada' : 'concluída'
  return (
    `Esta é uma sessão NOVA, de propósito: a atividade \`${encerrada?.slug ?? '?'}\` foi ${como} na conversa anterior, e o que o Jean ` +
    `disse agora é outro assunto — não carregue a conversa dela. O que importa dela está na pasta (no backlog, \`historico.md\`) ` +
    `e no contexto do projeto acima; leia só se o pedido novo depender disso.\n\n` +
    `A pergunta que a sessão anterior fez ao Jean antes de acabar:\n\n${String(pergunta ?? '').trim() || '(sem texto)'}\n\n` +
    `A resposta dele — trate como o pedido novo:\n\n${String(resposta ?? '').trim() || '(sem texto)'}\n\n` +
    `Se for trabalho, abra a atividade (iniciar_atividade) como sempre; se for uma pergunta ou um comando curto, ` +
    `responda direto, sem abrir atividade.`
  )
}

/** Eventos de um jsonl da sessão (linhas que não são JSON são ignoradas). */
function lerEventosDoJsonl(arquivo) {
  try {
    return readFileSync(arquivo, 'utf8')
      .split('\n')
      .map((l) => {
        try {
          return JSON.parse(l)
        } catch {
          return null
        }
      })
      .filter(Boolean)
  } catch {
    return []
  }
}

/**
 * A retomada (`resume`) de uma sessão que já carregou OUTRA atividade (2026-10-24): o vigia e a web relançam com o
 * último `sessionId` do jsonl, e se uma atividade fechou nessa sessão antes de a viva de agora começar, a conversa
 * traz o que não é desta. Devolve `false` só nesse caso — a retomada no meio da MESMA atividade (nenhum fechamento
 * de outra antes do começo dela, ou sessão que o jsonl não conhece) continua igual. Pura.
 */
export function deveRetomarSessao({ sessaoArg, eventos, slugVivo }) {
  if (!sessaoArg || !slugVivo || !Array.isArray(eventos)) return true
  const daSessao = eventos.findIndex((e) => e?.event === 'sessao' && e.sessionId === sessaoArg)
  if (daSessao < 0) return true
  const comeco = eventos.findIndex((e, i) => i > daSessao && e?.event === 'atividade' && e.resumo?.slug === slugVivo && e.resumo.estado !== 'registrada')
  const fechouOutra = eventos.findIndex(
    (e, i) =>
      i > daSessao &&
      (comeco < 0 || i < comeco) &&
      // Só atividade de verdade (concluída ou cancelada): a recebida fechada como respondida era um comando, sem conversa de trabalho.
      e?.event === 'aviso' &&
      (e.tipo === 'concluida' || e.tipo === 'cancelada') &&
      e.atividade?.slug &&
      e.atividade.slug !== slugVivo
  )
  return fechouOutra < 0
}

/** O objeto `settings` de `query()` — extraído para o teste seco conferir sem montar toda a sessão (`scripts/testar-poda-arquiteta.mjs`). */
export function configCompactacao() {
  // 20/11: a atribuição de agente em commit/PR fica desligada em toda sessão da ponte (`sem-atribuicao.mjs`). A Arquiteta não tem
  // Bash (`tools: []`), mas as ferramentas de integração escrevem commit/PR e o `settings` é um só: compactação e atribuição saem juntas.
  return comSemAtribuicao({
    autoCompactEnabled: true,
    autoCompactWindow: JANELA_AUTOCOMPACT_ARQUITETA,
    // Calcula o resumo em segundo plano ANTES de precisar dele — sem isto, o
    // turno que cruza a janela pagaria a chamada de resumo em cima da
    // evidência que está processando, o oposto do que este mecanismo quer.
    precomputeCompactionEnabled: true
  })
}

/**
 * `configCompactacao()` para a query de uma sessão: igual, salvo se a ponte desligou a compactação automática dela
 * (`avaliarCompactacao`). Separada de `configCompactacao` para essa manter o `return comSemAtribuicao({...})` que o teste de assinatura confere.
 */
export function configCompactacaoDaSessao(desligada = false) {
  const base = configCompactacao()
  return desligada ? { ...base, autoCompactEnabled: false, precomputeCompactionEnabled: false } : base
}

/**
 * A guarda contra o laço de 28/10 (duas compactações em 2,5 min): depois de cada compactação, o contexto que sobrou tem de ficar bem
 * abaixo do gatilho. Pura. `meta` é o `compact_metadata`; `compactacoesNoProcesso` já conta esta. Devolve `{ desligar, motivo }`.
 *  - `post_tokens` conhecido e acima de `FRACAO_MAXIMA_DEPOIS_DE_COMPACTAR` do gatilho: o rabo preservado reentra e recompacta já.
 *  - `msDesdeAnterior` (tempo desde a compactação anterior da sessão, `null` se não houve): menos de `INTERVALO_MINIMO_ENTRE_COMPACTACOES_MS`
 *    é o laço de 28/10 (2,5 min entre duas), mesmo com `post_tokens` baixo.
 *  - `post_tokens` desconhecido: não dá para medir, então a SEGUNDA compactação do mesmo processo já desliga.
 */
export const INTERVALO_MINIMO_ENTRE_COMPACTACOES_MS = 10 * 60_000
export function avaliarCompactacao(meta, { gatilho = GATILHO_DE_COMPACTACAO_DA_ARQUITETA, compactacoesNoProcesso = 1, msDesdeAnterior = null } = {}) {
  const depois = Number.isFinite(meta?.post_tokens) ? meta.post_tokens : null
  const limite = Math.round(gatilho * FRACAO_MAXIMA_DEPOIS_DE_COMPACTAR)
  if (depois !== null && depois >= limite) return { desligar: true, motivo: 'contexto-depois-alto', tokensDepois: depois, limite }
  if (Number.isFinite(msDesdeAnterior) && msDesdeAnterior < INTERVALO_MINIMO_ENTRE_COMPACTACOES_MS) return { desligar: true, motivo: 'recompactou-logo', tokensDepois: depois, limite }
  if (depois === null && compactacoesNoProcesso >= 2) return { desligar: true, motivo: 'compactou-de-novo-sem-medida', tokensDepois: null, limite }
  return { desligar: false, motivo: null, tokensDepois: depois, limite }
}

/**
 * Traduz `compact_metadata` (a mensagem `compact_boundary` do SDK) nos
 * eventos que vão para o JSONL da sessão — pura, sem I/O, para o teste seco
 * conferir sem rodar `main()` inteiro.
 *
 * Espelha `registrarContextoPodado` de `agent.ts` (mesma checagem de
 * `raboPreservado`, mesmo par de eventos) — reimplementado aqui em vez de
 * importado de lá pelo mesmo motivo de sempre nesta ponte: este arquivo
 * bundla sozinho para a VPS, sem depender de `agent.ts` (que tem outras
 * responsabilidades — roteador, Electron-adjacent — que esta ponte não
 * carrega).
 */
export function traduzirContextoPodado(meta) {
  const tokensAntes = meta.pre_tokens
  const tokensDepois = meta.post_tokens ?? null
  const tokensRemovidos = tokensDepois !== null ? tokensAntes - tokensDepois : null
  const raboPreservado = meta.preserved_segment !== undefined || meta.preserved_messages !== undefined
  const evento = {
    event: 'contexto-podado',
    gatilho: meta.trigger,
    tokensAntes,
    tokensDepois,
    tokensRemovidos,
    duracaoMs: meta.duration_ms,
    raboPreservado
  }
  const alerta = raboPreservado
    ? null
    : { event: 'contexto-podado-resumiu-tudo', gatilho: meta.trigger, tokensAntes }
  return { evento, alerta }
}

/**
 * G.24 §3.E (docs/G24-ANALISE-DE-USO-E-UX.md §3.E, "o filtro de fala da
 * Arquiteta") — o achado: 46 a 65 textos dela por atividade chegam ao chat,
 * quase todos narração de si mesma ("vou olhar o terreno", "agora insiro os
 * casos"). Esta função classifica cada bloco `text` que ela emite ANTES de
 * ele virar evento, para o Windows decidir o que chega ao chat/fala
 * (`arquitetaNoChat: 'marcos'`) e o que só fica na LINHA DO TEMPO, dentro de
 * "ver tudo" — ela nunca decide isso escrevendo, decide sozinha por regra.
 *
 * DETERMINÍSTICA e BARATA de propósito (regex sobre o texto + o nome da
 * ferramenta que veio junto, nunca um modelo): um evento a mais por bloco de
 * texto não pode custar uma chamada de API. `contexto` é o que a ferramenta
 * que ACOMPANHA este texto na MESMA mensagem do turno sabe dizer — quem
 * monta (o loop de `main()`, mais abaixo) acha o próximo `tool_use` do MESMO
 * `content[]`, então "junto de/antes de" descrito no doc é literal: o texto
 * nasceu antes do `tool_use` no array, na mesma mensagem do modelo.
 *
 * Prioridade FIXA, na ordem em que o doc as descreve — uma pergunta que
 * também cita "concluída" continua pergunta, um marco que também cita
 * "erro" continua marco (fechar a fase apontando um erro nela é o marco,
 * não o achado — o achado é para quando NADA mais aconteceu além do
 * problema):
 *
 *  1. `pergunta` — o texto acompanha `perguntar_ao_jean`, ou termina numa
 *     pergunta claramente dirigida a ele (não qualquer "?" solto: uma
 *     dúvida que ela só está pensando alto em voz alta não cita "você"/
 *     "Jean").
 *  2. `marco` — o mundo mudou: `marcar_fase` com `resultado: 'ok'` (a fase
 *     "passou"), `aprovar_plano`, `concluir_atividade`, `cancelar_atividade`,
 *     `acrescentar_fase`; OU o texto já anuncia isso sozinho, com uma das
 *     palavras fortes do doc ("Fase N concluída", "commit", "cancelada",
 *     "concluída") — cobre a narração de um marco numa mensagem separada da
 *     chamada que o efetivou.
 *  3. `achado` — algo errado, algo que ela não confirmou, custo passando de
 *     um degrau: "não consegui", "não confirmei", "falhou", "erro",
 *     "defeito", "atenção", "custo" com número por perto, "diferença",
 *     "cuidado".
 *  4. `narracao` — todo o resto: o que ela vai fazer, não o que mudou.
 *
 * @param {string} texto
 * @param {{ ferramenta?: string | null, input?: Record<string, unknown> | null } | null} [contexto]
 * @returns {'narracao' | 'marco' | 'achado' | 'pergunta'}
 *
 * G.25 §14 rodada 4h item (a) — investigado o "28 de 46 `texto` sem `tipo`"
 * da atividade do prazo (§14 item 2 de docs/G25-LENTIDAO-DA-ARQUITETA.md):
 * ESTA função nunca devolve nulo (o item 4 abaixo, NARRAÇÃO, é o catch-all —
 * lida a função inteira e o teste dela, `scripts/testar-poda-arquiteta.mjs`,
 * confirma). E `classificarTexto` só é chamada NESTE arquivo, na linha do
 * `enviar({ event: 'texto', … tipo: classificarTexto(...) })` logo abaixo de
 * `main()` (grep confere: nenhum outro chamador em produção) — então os
 * `texto` sem `tipo` na trajetória real não passam por aqui. A causa é
 * outra: `src/shared/types.ts#ItemTrabalho` documenta que `tipo`/`classe`
 * "chega SÓ quando o texto veio do canal `arquiteta`... o executor continua
 * mandando texto puro, sem classe nenhuma" — por DESENHO (`ponte-trabalho.mjs`
 * nunca classifica), e `rodarExecutor` (`src/main/arquiteta.ts`) repassa
 * esses eventos crus do executor de fase para o MESMO `sessao.jsonl` que o
 * juiz lê. Por isso esta função e a linha de emissão abaixo ficam intocadas
 * — não há nulo para converter em `tipo: 'relato'` aqui; a correção mora do
 * lado de quem LÊ (`ponte/juiz.mjs#montarResumoCompacto`, que agora rotula
 * esses `texto` sem `tipo` como `'executor'`, explicado na dimensão (c) do
 * juízo, em vez de pontuar como "tipo não identificável").
 */
export function classificarTexto(texto, contexto = null) {
  const corpo = String(texto ?? '').trim()
  // G.27 (bug herdado do R4b/R4d): `contexto.ferramenta` chega com o prefixo
  // do servidor MCP (`mcp__arquiteta__marcar_fase`, o `bloco.name` cru do
  // SDK — ver `contexto`, mais abaixo, montado com `ferramentaAcompanhante.name`)
  // — comparar sem cortar NUNCA batia com `'marcar_fase'`/`'aprovar_plano'`/
  // etc., e a classificação de MARCO por ferramenta nunca disparou em
  // produção. MESMO corte que `criarOuvinteDoHistoriador` já usa por este
  // motivo exato, duplicado aqui de propósito (mesma régua daquele comentário).
  const ferramenta = contexto?.ferramenta ? String(contexto.ferramenta).replace(/^mcp__.*?__/, '') : null
  const input = contexto?.input ?? null

  // 1. PERGUNTA
  if (ferramenta === 'perguntar_ao_jean') return 'pergunta'
  // `\b` depois de "ê" não fecha certo (não-ASCII, fora de \w em modo sem
  // `/u`) — a fronteira é feita à mão com classes de não-letra dos dois
  // lados, em vez de `\b`, que falharia silenciosamente bem aqui.
  if (/\?\s*$/.test(corpo) && /(^|[^a-zà-ÿ])(voc[eê]|jean)([^a-zà-ÿ]|$)/i.test(corpo)) return 'pergunta'

  // 2. MARCO — pela ferramenta que acompanha...
  // G.29: `julgar_fase` é o `marcar_fase` do techlead (passou: boolean em vez de resultado).
  const faseQuePassou = (ferramenta === 'marcar_fase' && input?.resultado === 'ok') || (ferramenta === 'julgar_fase' && input?.passou === true)
  const ferramentaDeMarco =
    PASSAGENS_DE_BOLA.includes(ferramenta) ||
    ferramenta === 'aprovar_spec' ||
    ferramenta === 'aprovar_plano' ||
    ferramenta === 'concluir_atividade' ||
    ferramenta === 'cancelar_atividade' ||
    ferramenta === 'acrescentar_fase'
  if (faseQuePassou || ferramentaDeMarco) return 'marco'
  // ...ou pelo próprio texto, quando ele já anuncia o marco sozinho.
  if (
    /fase\s+\d+\s+conclu[ií]da/i.test(corpo) ||
    /\bcommit\b/i.test(corpo) ||
    /\bcancelada\b/i.test(corpo) ||
    /conclu[ií]da/i.test(corpo)
  )
    return 'marco'

  // 3. ACHADO
  if (
    /não consegui/i.test(corpo) ||
    /não confirmei/i.test(corpo) ||
    /falhou/i.test(corpo) ||
    /\berro\b/i.test(corpo) ||
    /defeito/i.test(corpo) ||
    /aten[cç][aã]o/i.test(corpo) ||
    /custo[^\n]{0,40}\d/i.test(corpo) ||
    /diferen[cç]a/i.test(corpo) ||
    /cuidado/i.test(corpo)
  )
    return 'achado'

  // 4. NARRAÇÃO — o que sobra, e é a maioria (o achado do doc).
  return 'narracao'
}

/** `tool_result.content` vem string OU array de blocos (Messages API) — normaliza para texto. Mesmo helper de `ponte-trabalho.mjs`, duplicado aqui de propósito (processos diferentes, sem import entre os dois). */
function textoDoResultado(conteudo) {
  if (typeof conteudo === 'string') return conteudo
  if (Array.isArray(conteudo)) {
    return conteudo
      .map((b) => (typeof b?.text === 'string' ? b.text : ''))
      .filter(Boolean)
      .join('\n')
  }
  return ''
}

/** Truncado a 300 caracteres — o `resumo` do evento `ferramenta-resultado` (G.27 §6), não a saída inteira (que já vai por `ferramenta-fim`, quando a própria ferramenta a emite). */
const LIMITE_RESUMO_RESULTADO = 300

/**
 * G.27 §6 — dado o texto CRU do resultado de UMA ferramenta `mcp__arquiteta__*`
 * (mais se o SDK já marcou `is_error`), decide `ok` e o `resumo` que o evento
 * `ferramenta-resultado` carrega. Pura, para o teste seco conferir sem montar
 * `main()` inteiro (`scripts/testar-poda-arquiteta.mjs`).
 *
 * `ok: false` quando o texto começa com "Recusado", "erro", "não consegui" ou
 * "Não dá" (case-insensitive — são as recusas em prosa que `arquiteta.ts`
 * devolve com `erro(...)`/mensagens de recusa, G.27 §6), OU quando o SDK já
 * marcou `is_error`.
 *
 * `resumo` NUNCA existe para `perguntar_ao_jean` (nome CURTO, sem o prefixo
 * `mcp__arquiteta__`): o texto que essa ferramenta devolve é a RESPOSTA do
 * Jean, não algo que a ponte deva gravar de novo no log — só `ok`/`ms`
 * viajam para ela.
 */
export function resultadoDeFerramenta(nomeCurto, textoResultado, isError) {
  const texto = String(textoResultado ?? '').trim()
  const ok = isError === true ? false : !/^(recusado|erro|n[aã]o consegui|n[aã]o d[aá])/i.test(texto)
  // PENDENCIAS-V2 item 7 (a) (REIN 27/10: a 1ª `perguntar_ao_jean` da PO foi RECUSADA e o `ferramenta-resultado` saiu sem `resumo`,
  // então a tela não mostrou por quê): a RECUSA de qualquer ferramenta leva `resumo` — ela é texto da plataforma, não a resposta do
  // Jean. Só o retorno ok de `perguntar_ao_jean` continua sem resumo (esse sim é a resposta dele).
  return {
    ok,
    ...(nomeCurto === 'perguntar_ao_jean' && ok ? {} : { resumo: texto.slice(0, LIMITE_RESUMO_RESULTADO) })
  }
}

/**
 * O RASTREADOR DA COMPACTAÇÃO — a metade "reforço" do item 3 do pedido de
 * 2026-09-10 (ver o comentário de `contextoFoiPodado` em
 * `src/main/arquiteta.ts`, `OpcoesArquiteta`, para a defesa PRINCIPAL: o
 * estado real mora no disco, atividade.json/PLAN.md/historico.md, e nenhuma
 * compactação apaga isso).
 *
 * Fica ligado depois de um `compact_boundary` que RESUMIU TUDO (o `alerta`
 * de `traduzirContextoPodado` não é `null`) e é CONSUMIDO pela primeira
 * chamada de ferramenta seguinte — `contextoFoiPodado()` devolve o valor e
 * desliga, mesma regra de "quem consumiu é quem sabe que consumiu" que
 * `recadoPendente`/`.recado.json` já seguem nesta ponte (ver `recadoPendente`,
 * mais abaixo). Uma função só, não um objeto com campo público, para a única forma
 * de ligar ser passando por `marcarSeResumiuTudo` — ninguém liga sem passar
 * por uma compactação de verdade.
 */
export function criarRastreadorDeCompactacao() {
  let pendente = false
  return {
    marcarSeResumiuTudo(alerta) {
      if (alerta) pendente = true
    },
    contextoFoiPodado() {
      const v = pendente
      pendente = false
      return v
    }
  }
}

/**
 * G.25 §8, trilha de fundo — o ouvinte que alimenta o HISTORIADOR
 * (`ponte/historiador.mjs`) nos três marcos que importam, extraído numa
 * função pura (recebe `historiador`/`home` prontos, nunca monta sessão nem
 * lê `process.argv`) para o teste seco simular os eventos crus e provar que
 * `aoMarco` é chamado — mesmo molde de `classificarTexto`/
 * `criarRastreadorDeCompactacao`. `main()`, abaixo, só faz
 * `ouvinteGeral = criarOuvinteDoHistoriador(historiador, home)` quando o
 * historiador existe (`modo !== 'consulta'`, ver o comentário de lá).
 *
 * O ESTADO que este ouvinte precisa para os três marcos, mantido em
 * fechamento (não em variável de módulo — não sobrevive além de uma
 * chamada, e cada atividade nova recomeça do zero):
 *
 *  - `slugAtividade`: do evento `atividade` (`resumo.slug`,
 *    `src/main/atividades.ts`) — a ÚNICA fonte, e por isso não trava a
 *    `pasta` nem em `atividades/` nem em `backlog/`: `home`/`slug` vão
 *    para o historiador, que resolve NA HORA (`pastaEfetiva`, ver o
 *    comentário lá — é o que evita a corrida com o arquivamento).
 *  - `tipoDeReviewEmCurso`: entre o `ferramenta-inicio` de
 *    `revisar_mudanca` e o `fase-fim` que fecha aquela sessão — sem
 *    `fase` no evento é sempre review (execução de fase SEMPRE leva
 *    `fase`, `rodarExecutor` em `arquiteta.ts`), mas review de FASE e
 *    review FINAL são o mesmo formato de evento; só o `tipo` do
 *    `ferramenta-inicio` que os separa, e só o final vira marco (item 8
 *    do contrato — o de fase é opcional, à régua do degrau).
 *
 * @param {{ aoMarco: (tipo: string, dados: Record<string, unknown>) => unknown }} historiador
 * @param {string} home
 */
export function criarOuvinteDoHistoriador(historiador, home) {
  let slugAtividade = null
  let tipoDeReviewEmCurso = null
  return (msg) => {
    if (msg.event === 'atividade' && typeof msg.resumo?.slug === 'string') {
      slugAtividade = msg.resumo.slug
      return
    }
    // G.29: o evento `agente` vira uma linha no histórico ("a bola passou para o techlead"), sem modelo.
    if (msg.event === 'agente') {
      historiador.aoMarco('agente', { papel: msg.papel, momento: msg.momento, motivo: msg.motivo, em: msg.em, home, slug: slugAtividade })
      return
    }
    if (msg.event !== 'ferramenta-inicio' && msg.event !== 'fase-fim') return
    /**
     * G.25 §9 (R4d, achado do R4b): `msg.nome` de um `ferramenta-inicio`
     * chega com o prefixo do servidor MCP (`mcp__arquiteta__marcar_fase`,
     * não `marcar_fase`) — é o `bloco.name` cru do SDK (`enviar({ event:
     * 'ferramenta-inicio', nome: bloco.name, ... })`, mais abaixo). Comparar
     * sem cortar o prefixo NUNCA batia, e o historiador nunca disparou em
     * produção (achado da medição de 2026-09-14, §9 do documento). MESMO
     * corte que `src/main/trabalho.ts` já usa por este motivo exato
     * (`nomeCurto`, G.17 §H) — duplicado aqui de propósito, mesma régua
     * daquele comentário: este arquivo e `trabalho.ts` são processos
     * diferentes.
     */
    const nome = msg.event === 'ferramenta-inicio' ? String(msg.nome ?? '').replace(/^mcp__.*?__/, '') : null
    if (msg.event === 'ferramenta-inicio' && (nome === 'marcar_fase' || nome === 'julgar_fase')) {
      const numero = Number(msg.input?.numero)
      if (Number.isFinite(numero)) {
        // `julgar_fase({ numero, passou })`: o veredito do techlead vira o mesmo "ok"/"falhou" do `marcar_fase`.
        const resultado = nome === 'julgar_fase' ? (msg.input?.passou === true ? 'ok' : 'falhou') : msg.input?.resultado
        historiador.aoMarco('fase', { numero, resultado, home, slug: slugAtividade })
      }
    } else if (msg.event === 'ferramenta-inicio' && PASSAGENS_DE_BOLA.includes(nome)) {
      // G.29: cada passagem de bola é um marco próprio; `ator` é o papel que a fez (a ponte o carimba em todo evento).
      historiador.aoMarco('passagem', { marco: nome, papel: msg.ator ?? 'arquiteta', input: msg.input, em: msg.em, home, slug: slugAtividade })
    } else if (msg.event === 'ferramenta-inicio' && nome === 'revisar_mudanca') {
      tipoDeReviewEmCurso = msg.input?.tipo === 'final' ? 'final' : 'fase'
    } else if (msg.event === 'fase-fim' && msg.fase === undefined) {
      // O `fase-fim` que fecha o review FINAL não é o único que chega sem
      // `fase` — o revisor de FUNDO (`criarRevisorDeFundo`,
      // `src/main/arquiteta.ts`) também roda por `rodarExecutor` sem
      // `extra.fase` (ele não é uma fase do plano) e o eco do executor
      // (mesmo `opts.emitir`, ver o comentário de `enviar()`, mais abaixo)
      // chega aqui do MESMO jeito. Sem o marcador `revisorFundo` (que
      // `rodarExecutor`/`criarRevisorDeFundo` passam a anexar a esse eco),
      // um review de fundo terminando ENQUANTO o final está em curso
      // fecharia o marco errado — `toolUseId` não ajuda aqui porque o
      // revisor de fundo roda num PROCESSO FILHO à parte
      // (`ponte-trabalho.mjs` via `spawn`), com seu próprio espaço de
      // `tool_use_id`, sem relação nenhuma com o `toolUseId` do
      // `revisar_mudanca` que a Arquiteta chamou — não há id para
      // correlacionar entre os dois processos.
      if (tipoDeReviewEmCurso === 'final' && !msg.revisorFundo) {
        historiador.aoMarco('review', { home, slug: slugAtividade })
      }
      if (!msg.revisorFundo) tipoDeReviewEmCurso = null
    } else if (msg.event === 'ferramenta-inicio' && (nome === 'concluir_atividade' || nome === 'cancelar_atividade')) {
      historiador.aoMarco(nome === 'concluir_atividade' ? 'conclusao' : 'cancelamento', {
        home,
        slug: slugAtividade
      })
    }
  }
}

/**
 * FLUXO-V3 F5 (docs/FLUXO-V3.md §4) — o ouvinte que dispara o DOCUMENTADOR DE FUNDO (`ponte/documentador.mjs`) quando
 * `concluir_atividade` TERMINA sem erro. O historiador ouve o `ferramenta-inicio` (a conclusão como marco da história);
 * aqui o gatilho é o FIM — o `ferramenta-resultado` (G.27 §6, emitido no laço de `tool_result` mais abaixo) com `ok: true` —
 * porque só depois do handler inteiro é que o merge aconteceu, o `para-documentar.md` está gravado e a pasta já foi (ou
 * está indo) para o backlog. `ok` vem de `resultadoDeFerramenta`: `is_error` do SDK ou texto que começa por "recusado"/
 * "erro"/"não consegui" — a conclusão recusada (fila de achados, publicação defasada, gate negado) NÃO documenta nada.
 * Mesmo rastreio de slug do historiador (evento `atividade`, `resumo.slug`), no próprio fechamento: `home`/`slug` vão ao
 * documentador, que resolve a pasta NA HORA (`resolverPasta`). Pura, como `criarOuvinteDoHistoriador`, pelo mesmo motivo.
 *
 * @param {{ aoConcluir: (dados: { slug: string | null }) => unknown }} documentador
 * @param {string} home
 */
export function criarOuvinteDoDocumentador(documentador, home) {
  let slugAtividade = null
  return (msg) => {
    if (msg.event === 'atividade' && typeof msg.resumo?.slug === 'string') {
      slugAtividade = msg.resumo.slug
      return
    }
    if (msg.event !== 'ferramenta-resultado') return
    const nome = String(msg.nome ?? '').replace(/^mcp__.*?__/, '')
    if (nome !== 'concluir_atividade' || msg.ok !== true) return
    documentador.aoConcluir({ home, slug: slugAtividade })
  }
}

/**
 * 21/12 — o ouvinte que dispara a PASSADA DE DOCUMENTAÇÃO (`ponte/passada-de-documentacao.mjs`) quando `concluir_atividade` termina sem erro, nos
 * projetos que ligaram a chave `documentacaoPorPassada`. Mesmo gatilho do documentador de fundo (o `ferramenta-resultado` com `ok`), mas aqui a
 * ponte só ENFILEIRA e solta um corredor num processo à parte: a passada roda depois que esta ponte já saiu, sem segurar a entrega. Pura, como os
 * outros ouvintes: `disparar({ home, apelido, slug })` é injetado (em produção, `enfileirarEDispararPassada`) e nunca lança.
 *
 * @param {(dados: { home: string, apelido: string, slug: string }) => unknown} disparar
 */
export function criarOuvinteDaPassada(disparar, home, apelido) {
  let slugAtividade = null
  return (msg) => {
    if (msg.event === 'atividade' && typeof msg.resumo?.slug === 'string') {
      slugAtividade = msg.resumo.slug
      return
    }
    if (msg.event !== 'ferramenta-resultado') return
    const nome = String(msg.nome ?? '').replace(/^mcp__.*?__/, '')
    if (nome !== 'concluir_atividade' || msg.ok !== true || !slugAtividade) return
    try {
      disparar({ home, apelido, slug: slugAtividade })
    } catch {
      /* enfileirar é rastro: nunca derruba a conclusão */
    }
  }
}

/**
 * 23/12 — o ouvinte que dispara a varredura do REGISTRO DE DIFICULDADES (`ponte/dificuldades.mjs`) quando `concluir_atividade` termina sem erro.
 * Mesmo gatilho e mesmo molde do da passada, mas vale para QUALQUER projeto com apelido (não depende da chave da passada). A ponte só solta o
 * processo; a varredura espera a cauda do `sessao.jsonl` chegar à pasta da atividade. Pura: `disparar({ home, apelido, slug })` é injetado e
 * nunca lança.
 *
 * @param {(dados: { home: string, apelido: string, slug: string }) => unknown} disparar
 */
export function criarOuvinteDasDificuldades(disparar, home, apelido) {
  let slugAtividade = null
  return (msg) => {
    if (msg.event === 'atividade' && typeof msg.resumo?.slug === 'string') {
      slugAtividade = msg.resumo.slug
      return
    }
    if (msg.event !== 'ferramenta-resultado') return
    const nome = String(msg.nome ?? '').replace(/^mcp__.*?__/, '')
    if (nome !== 'concluir_atividade' || msg.ok !== true || !slugAtividade) return
    try {
      disparar({ home, apelido, slug: slugAtividade })
    } catch {
      /* o registro é rastro: nunca derruba a conclusão */
    }
  }
}

/**
 * 23/12 — o ouvinte das dificuldades, ou `null`. Só a pista da VPS dispara (dentro da instância o pós-fechamento faz isso quando a pasta volta
 * à VPS), e não em modo consulta, em rodada de teste nem sem fundo (as simulações). Sem apelido não há onde gravar.
 */
export function ouvinteDasDificuldadesSeLigado({ modo, teste, executor, semFundo, apelido, home, disparar }) {
  return modo !== 'consulta' && !teste && !executor && !semFundo && apelido ? criarOuvinteDasDificuldades(disparar, home, apelido) : null
}

/**
 * 21/12 — quem faz o documentador de fundo. Com a chave da passada ligada ele é o INERTE, na VPS e dentro da instância: a passada de
 * documentação é o único fluxo que escreve a base, e dois escritores no mesmo projeto se pisariam. Injetado (teste) ou modo consulta vencem.
 */
export function escolherDocumentador({ injetado, modo, semFundo, passadaLigada, criar }) {
  if (injetado !== undefined) return injetado
  if (modo === 'consulta') return null
  return semFundo || passadaLigada ? DOCUMENTADOR_INERTE : criar()
}

/**
 * 21/12 — o ouvinte da passada, ou `null`. Só a pista da VPS dispara: dentro da instância (`MIKOSHI_EXECUTOR`) nada é disparado, porque o
 * pós-fechamento (`ponte/pos-fechamento.mjs`) enfileira quando a pasta da atividade volta à VPS.
 */
export function ouvinteDaPassadaSeLigada({ passadaLigada, executor, semFundo, apelido, home, disparar }) {
  return passadaLigada && !executor && !semFundo && apelido ? criarOuvinteDaPassada(disparar, home, apelido) : null
}

/**
 * G.28 E8 (docs/G28-EVOLUCAO-DO-FLUXO-DA-ARQUITETA.md §3/§6) — o ouvinte
 * que alimenta o ÍNDICE (`ponte/indice.mjs#projetarEvento`) com TODO evento
 * emitido, não só os três marcos do historiador: `projetarEvento` sabe
 * ignorar o que não usa. Rastreia o slug do MESMO jeito que
 * `criarOuvinteDoHistoriador` (evento `atividade`, `resumo.slug`) — os dois
 * ouvintes duplicam esse rastreio de propósito, cada um no seu próprio
 * fechamento: são independentes (um índice quebrado nunca deveria tirar o
 * historiador do ar, e vice-versa).
 *
 * Quem chama (`enviar()`, abaixo) já embrulha esta chamada em try/catch —
 * aqui dentro não precisa, mas `projetarEvento` em si já é defensiva
 * (nunca lança por evento com campo faltando, só ignora).
 */
export function criarOuvinteDoIndice(db) {
  let slugAtividade = null
  return (msg) => {
    if (msg.event === 'atividade' && typeof msg.resumo?.slug === 'string') slugAtividade = msg.resumo.slug
    projetarEvento(db, slugAtividade, msg)
  }
}

/**
 * G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4) — as ferramentas do CICLO de
 * atividade: o que a arquiteta chama para CONDUZIR de verdade (abrir, propor
 * plano, rodar fase, fechar). Fechada de propósito (§6.3 de
 * docs/G8-MIKOSHI-SERVIDOR.md): ferramenta nova nasce negada, nunca liberada
 * por omissão — nomes CURTOS, sem o prefixo `mcp__arquiteta__`
 * (`ferramentasPermitidas`, abaixo, aplica o prefixo).
 */
const FERRAMENTAS_DO_CICLO = [
  'iniciar_atividade',
  'registrar_atividade',
  // 15/11 (avaliação de 14/11, foco 1.1): a PO grava a SPEC inteira, estruturada (src/main/agentes/ferramentas-spec.ts).
  'escrever_spec',
  'definir_fases',
  'ajustar_plano',
  'acrescentar_fase',
  'registrar_sub_atividade',
  'assumir_atividade',
  // docs/PLANO-GATE-SPEC.md: o ok do Jean na SPEC, antes do plano.
  'aprovar_spec',
  'aprovar_plano',
  'perguntar_ao_jean',
  'executar_fase',
  'executar_fases',
  // 2026-10-25 (item 2 da reavaliação): sobe o preview da atividade sobre a árvore de trabalho, durante as fases.
  'subir_preview',
  // 2026-10-25 (item 1 da reavaliação): o navegador da Arquiteta — prova de tela e de fluxo de usuário (src/main/navegador.ts, ponte/navegador.mjs).
  'testar_na_tela',
  // 2026-10-25 (item 4 da reavaliação): a procura mecânica de consumidores nos repositórios vizinhos, antes da SPEC (src/main/consumidores.ts).
  // Grava no estado da atividade que rodou — por isso é do ciclo, e não uma das três de leitura pura.
  'procurar_consumidores',
  // 2026-10-26 (item 5 da reavaliação): leitura que antecipa o envelope — o que ele decidiria sobre um comando ou caminho, por papel (src/main/arquiteta.ts, `simular_guarda`).
  // Fica no ciclo e não entre as três de leitura pura: monta o contexto da atividade ativa e do ambiente, como as sessões de fase.
  'simular_guarda',
  'revisar_mudanca',
  'marcar_fase',
  // 2026-10-26 (item 5): volta uma fase `ok` para pendente, com motivo, em vez de abrir fase nova para corrigir a concluída.
  'reabrir_fase',
  // G.25 §8 (R4b, mesma rodada): `consolidar` (git add nominal + commit, sem
  // executor — alavanca 3) e `registrar_evidencia` (grava
  // `<pasta>/evidencia-fase<N>.txt`, saída crua sem limite — alavanca 1) são
  // ferramentas NOVAS do ciclo. Fechada por nome, como toda esta lista
  // (§6.3 de docs/G8-MIKOSHI-SERVIDOR.md): sem entrar aqui, o SDK as
  // registra no servidor MCP mas nunca as auto-aprova (`allowedTools`) —
  // ficariam "sujeitas a permissão" sem ninguém para responder (§5.4.1 item
  // 4, a mesma lição do `Agent`/`Task`, §6.7).
  'consolidar',
  'registrar_evidencia',
  'concluir_atividade',
  'cancelar_atividade',
  // 2026-10-21: escrita em homologação, um comando por ok do Jean (o ok é da
  // própria ferramenta). Fica fora do modo consulta, que só lê.
  'executar_no_ambiente',
  // Mesmo dia: copiar uma pasta da VPS (um build) para o ambiente, também com ok por envio.
  'enviar_ao_ambiente',
  // 2026-10-26 (item 5 da reavaliação): a publicação inteira (envio, troca, conferência) num cartão e num ok só. Escrita: fora do modo consulta.
  'publicar_no_ambiente',
  // 2026-10-26 (item 5): troca só a mensagem do último commit ainda não publicado da branch da atividade.
  'corrigir_commit'
]

/**
 * As três de SÓ LEITURA — nunca mudam nada no projeto nem no estado da
 * atividade. `revisar_mudanca` NÃO entra aqui apesar de "revisar" soar como
 * leitura: ela abre uma sessão-filha E grava o veredito em REVIEW.md — é
 * ciclo, não consulta.
 */
const FERRAMENTAS_DE_LEITURA = ['estado_da_atividade', 'observar_projeto', 'consultar_ambiente']

/**
 * G.20 §4 — as ferramentas MCP liberadas para `allowedTools`, por modo. PURA
 * (sem `home`/`projeto`/nada por perto), extraída para o teste seco conferir
 * sem montar sessão nenhuma (`scripts/testar-poda-arquiteta.mjs`).
 *
 * `'consulta'`: só as três de leitura — o Jean fez uma pergunta pelo comando
 * `/arquiteta`, e a arquiteta responde sem tocar em atividade nenhuma (não
 * inicia, não avança fase, não pede aprovação — ver `BLOCO_CONSULTA`, mais
 * abaixo). Qualquer outro valor (`undefined` incluso — o modo de sempre): o
 * ciclo inteiro (§A da 8.4b), leitura e condução juntas.
 *
 * `geral` (G.20 §7, docs/G20-AJUSTES-DE-INTERFACE.md §7): a consulta SEM
 * projeto (`/arquiteta` sem como inferir o apelido, `trabalho.ts` manda
 * `projeto.apelido === 'geral'`) — as três de leitura são todas ligadas a um
 * projeto que não existe aqui, então nenhuma MCP nasce. Sobra o que os
 * builtins do modo consulta já liberam (hoje, nada — `tools: []` fecha as
 * embutidas nos dois modos, ver `main()`); ignorado quando `modo !== 'consulta'`.
 */
export function ferramentasPermitidas(modo, geral = false) {
  if (modo === 'consulta' && geral) return []
  const nomes =
    modo === 'consulta' ? FERRAMENTAS_DE_LEITURA : [...FERRAMENTAS_DE_LEITURA, ...FERRAMENTAS_DO_CICLO]
  return nomes.map((n) => `mcp__arquiteta__${n}`)
}

/**
 * G.20 §4 — o bloco fixo que entra no fim do `systemPrompt` só no modo
 * consulta (`main({ modo: 'consulta' })`). O contrato da arquiteta
 * (`contratos.arquiteta`) continua o mesmo — este bloco só MUDA o que ela faz
 * com ele: sem ciclo, sem plano, só a visão técnica que já tem por ler o
 * projeto.
 */
const BLOCO_CONSULTA =
  'MODO CONSULTA — o Jean te fez uma pergunta direta, sem abrir atividade. Responda como a arquiteta deste projeto: visão técnica, do projeto, dos ambientes e do que já foi feito (leia o que precisar). NÃO inicie atividade, NÃO proponha plano, NÃO chame ferramenta do ciclo — só leitura. Responda em markdown, direto, em até ~400 palavras salvo pedido em contrário. Se a pergunta pedir um trabalho de verdade, diga isso em uma frase e pare: ele pede como uma atividade nova, pela tela da Mikoshi.'

/**
 * G.20 §7 — soma ao `BLOCO_CONSULTA` só quando a consulta é geral
 * (`projeto.apelido === 'geral'`): sem projeto na mão, a pergunta é sobre a
 * metodologia/o modo de trabalho, não sobre código — e ela não tem como ler
 * nada de um projeto que não existe (`ferramentasPermitidas` fecha as três
 * de leitura ligadas a projeto acima).
 */
const BLOCO_CONSULTA_GERAL =
  ' Esta consulta não é sobre um projeto específico: responda sobre a metodologia, sobre como você trabalha, e diga em uma frase se a resposta mudaria com um projeto na mão.'

/**
 * G.21 §1.4 (docs/G21-EXEC-SPEC-E-PLAN.md §1.4): o prefixo comum aos dois
 * blocos de `/exec-spec`/`/exec-plan` — "o mesmo começo" que o desenho
 * descreve. Termina em `registrar_atividade` (a SPEC gravada literal),
 * porque é dali que os dois modos se separam: `exec-spec` segue a
 * metodologia normal a partir daí (discovery, `definir_fases`,
 * `aprovar_plano` — o gate de verdade); `exec-plan` já chega com o plano
 * pronto e o gate PRÉ-aprovado (ver `blocoExecPlan`, `respostaPrevia` e o
 * consumo dela em `perguntar()`, acima).
 */
const PREFIXO_EXEC =
  'O Jean entregou uma SPEC PRONTA E APROVADA (abaixo, em JSON). NÃO interrogue, NÃO reescreva e NÃO resuma a SPEC: chame iniciar_atividade com este titulo e este objetivo (e ambiente/branch se vierem), depois registrar_atividade com seção SPEC e o corpo LITERAL.'

/**
 * `main({ modo: 'exec-spec', documento })` — o hand-off de `/exec-spec`
 * (G.21 §1.1/§1.4): a Arquiteta abre a atividade com a SPEC do Jean como
 * está e segue o item 2 da metodologia (discovery, plano, o gate de sempre).
 */
export function blocoExecSpec(documento) {
  return (
    `${PREFIXO_EXEC} Daí em diante siga o item 2 da metodologia: discovery na .IA e no código, ` +
    `definir_fases, aprovar_plano — a SPEC já é dele, então não há aprovar_spec; o gate do plano continua sendo dele.\n\n${JSON.stringify(documento, null, 2)}`
  )
}

/**
 * `main({ modo: 'exec-plan', documento, plano })` — o hand-off de
 * `/exec-plan` (G.21 §1.1/§1.4): a Arquiteta grava a SPEC E o plano
 * exatamente como o Jean escreveu, e o gate já nasce aprovado — a
 * `respostaPrevia: { tipo: 'gate-plano', aprovado: true }` que `trabalho.ts`
 * manda junto é quem faz `aprovar_plano` voltar aprovada na hora (ver
 * `perguntar()`, acima); este bloco só instrui o CAMPO `decisoes` a refletir
 * isso.
 */
export function blocoExecPlan(documento, plano) {
  return (
    `${PREFIXO_EXEC} e chame definir_fases com EXATAMENTE estas fases, teste_final e criterios_aceite ` +
    `(JSON abaixo), sem acrescentar, tirar ou reescrever. Depois chame aprovar_plano normalmente — a resposta ` +
    `do Jean já está registrada e volta aprovada na hora; no campo decisoes escreva "nenhuma: SPEC e plano ` +
    `vieram prontos do Jean". Daí em diante, execução, review e conclusão como sempre.\n\n` +
    `${JSON.stringify(documento, null, 2)}\n\n${JSON.stringify(plano, null, 2)}`
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// G.29 (docs/PLANO-G29.md §1) — as PERNAS POR PAPEL.
//
// Um agente é uma perna com contrato, ferramentas e modelo próprios. Nada abaixo muda o que as ferramentas fazem: a ponte
// só lê o `atividade.json` depois de cada ferramenta e, se o papel que está com a bola mudou, fecha a perna e abre outra.
// Tudo aqui é puro (recebe o disco por argumento e devolve dados) para `scripts/testar-agentes-pernas.mjs` conferir sem
// montar sessão; quem tem estado é `main()`.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * G.29, passo 2: o historiador e o juiz SEM modelo, com a mesma interface que `main()` usa deles (`aoMarco`/`fechar` e
 * `aoProcessoFim`/`fechar`). Valem quando `MIKOSHI_SEM_FUNDO=1` (a simulação local de `scripts/simular-agentes.mjs`); em
 * produção a variável não existe e nada disto roda.
 */
const HISTORIADOR_INERTE = {
  aoMarco: () => undefined,
  fechar: async () => undefined
}
const JUIZ_INERTE = {
  aoProcessoFim: () => undefined,
  fechar: async () => undefined
}
/** FLUXO-V3 F5: o documentador de fundo também chama modelo (Sonnet) e commita — inerte na simulação, pelo mesmo motivo. */
const DOCUMENTADOR_INERTE = {
  aoConcluir: () => undefined,
  fechar: async () => undefined
}

/** Teto de trocas de perna num processo: um papel que ficasse indo e voltando sem ninguém avançar o estado não vira laço infinito. */
const MAX_TROCAS_DE_PERNA = 40

function lerJsonSeguro(arquivo) {
  try {
    return JSON.parse(readFileSync(arquivo, 'utf8'))
  } catch {
    return null
  }
}

/**
 * Quem está com a bola AGORA, lido do disco (nunca de argumento de linha de comando: a web e o vigia relançam a sessão sem
 * saber de papéis). Devolve `{ papel, momento?, legado, atividade, pasta }`:
 *  - `legado: true` é a Arquiteta de antes do G.29 — os modos `consulta`/`exec-spec`/`exec-plan`, a atividade gravada sem
 *    `comPo` nem `agente`, e a ponte sem o bundle dos papéis. Nessa perna NADA muda: contrato inteiro, todas as ferramentas
 *    do ciclo, a troca Opus → Sonnet no gate do plano. É o degrau de segurança para a atividade em curso no dia da troca.
 *  - `atividade` é o `atividade.json` da viva (ou `null`); a ponte usa `comPo` e `sessoes` dele.
 * `recebida` nunca é legada, mesmo sem os campos: a plataforma web a cria no envio, antes de qualquer papel existir.
 */
export function decidirPerna({ agentes, home, apelido, modo }) {
  if (!agentes || modo) return { papel: 'arquiteta', legado: true, atividade: null, pasta: null }
  const viva = atividadeViva(home, apelido)
  const atividade = viva?.pasta ? lerJsonSeguro(join(viva.pasta, 'atividade.json')) : null
  if (!viva || !atividade) return { ...agentes.papelAtual({ estado: null }), legado: false, atividade: null, pasta: null }
  const estado = String(atividade.estado ?? '')
  const legada = agentes.ehLegada(atividade)
  if (legada && estado !== 'recebida') return { papel: 'arquiteta', legado: true, atividade, pasta: viva.pasta }
  const r = agentes.papelAtual({
    estado,
    perfil: { tipo: atividade.tipo ?? null, porte: atividade.porte ?? null },
    // Só importa em `executando`; ler o arquivo nos outros estados seria trabalho para nada.
    triagemAberta: estado === 'executando' && !!agentes.triagemAberta(viva.pasta),
    // FLUXO-V3 (30/10): em `revisao`, a Arquiteta está no review do código (antes da publicação) enquanto `revisaoDoCodigo` não
    // tiver `liberadaEm`; depois disso `revisao` volta a ser o fechamento de sempre.
    revisaoDoCodigoAberta: estado === 'revisao' && !!atividade.revisaoDoCodigo && !atividade.revisaoDoCodigo.liberadaEm,
    legado: legada
  })
  return { ...r, legado: false, atividade, pasta: viva.pasta }
}

/**
 * 20/11 (decisão do Jean) — A SPEC DE PASSAGEM. Com `/exec-spec` e uma SPEC pronta no padrão, a atividade abre SEM a PO regravar a SPEC: a
 * plataforma lê o documento (`agentes.lerSpecPronta`, sem modelo), chama as MESMAS ferramentas que a PO chamaria (`iniciar_atividade`,
 * `escrever_spec`, `aprovar_spec`, pelos handlers — as mesmas validações, os mesmos tetos, a mesma gravação) e o cartão de aprovação ao Jean
 * é o de sempre. Roda na abertura da perna da PO, ANTES de a sessão do modelo existir.
 *
 * Por que aqui e não no `modo: 'exec-spec'` que já existe: o pedido da WEB não tem `modo` (o `pedido.json` traz `cmd: 'iniciar'` e o texto em
 * `pedidoBase64`/`mensagemJeanBase64`, e a web não interpreta a barra). Era por isso que `/exec-spec REIN …` entrava como pedido comum e ia
 * à PO — os slugs `…-exec-spec-rein-…` são o texto do comando virando título. O `modo` só vem do app desktop (`index.ts`), que não é referência.
 *
 * A passagem NUNCA impede uma atividade de abrir: qualquer dúvida (documento fora do padrão, campo faltando, validação que reprova, a
 * abertura recusada, o Jean ou o chat devolvendo a SPEC) devolve `destino: 'po'` com o bloco que a PO recebe — a lista dos problemas como
 * ponto de partida, e o que a plataforma já fez. Devolve, pelo `destino`:
 *  - `nada`: não é `/exec-spec` com documento, ou a chave está desligada (o padrão), ou já há atividade em curso — a PO abre como sempre;
 *  - `po`: a PO abre, e `bloco` vai depois da abertura dela;
 *  - `bola`: o Jean aprovou a SPEC e o estado já é `plano` — a ponte passa a bola à Arquiteta, sem sessão de PO;
 *  - `rodada-encerrada`: a rodada de teste fechou no cartão (`--ate spec`) — não há perna seguinte.
 * Cada desfecho vira o evento `spec-de-passagem` (`resultado`: caiu-na-po, gravada, aprovada, devolvida), que a medição lê.
 * Tudo entra por argumento, para o teste seco rodar sem modelo, sem SDK e sem a VPS.
 */
export async function abrirPelaPassagemDaSpec({ agentes, texto, projeto, estadoDaViva, pastaDaViva, base, env = process.env, multiRepo = false, chamar, enviar: emitir, aoAbrir = () => {}, rodadaEncerrada = () => false }) {
  // DESLIGADA POR PADRÃO: a primeira coisa é a chave, antes de ler o pedido. Desligada nada roda, nada é emitido e a abertura da PO é a de
  // sempre (o rastro de "passagem desligada" em toda atividade seria ruído num caminho que não mudou).
  if (typeof agentes?.passagemLigada !== 'function' || !agentes.passagemLigada({ env, base, pastaDoProjeto: projeto?.pasta }).ligada) return { destino: 'nada' }
  const pedidoDeExec = typeof agentes?.pedidoDeExecSpec === 'function' && typeof agentes?.lerSpecPronta === 'function' ? agentes.pedidoDeExecSpec(texto) : null
  if (!pedidoDeExec) return { destino: 'nada' }
  // Só na abertura: com a atividade já em curso (relançamento, vigia) quem decide é o fluxo de sempre.
  if (estadoDaViva && estadoDaViva !== 'recebida') return { destino: 'nada' }
  const cai = (motivo, problemas, extras = {}) => {
    const jaAbriu = !!extras.jaAbriu
    const jaGravouASpec = !!extras.jaGravouASpec
    // `devolvida` não é falha da passagem (a SPEC foi gravada e foi ao cartão): o evento diz isso, e a medição não a conta como queda na PO.
    emitir({ event: 'spec-de-passagem', resultado: motivo === 'devolvida' || (motivo === 'aprovar_spec' && jaGravouASpec) ? 'devolvida' : 'caiu-na-po', motivo, problemas: problemas.map((p) => String(p).slice(0, 300)).slice(0, 20), jaAbriu, jaGravouASpec })
    return { destino: 'po', bloco: agentes.blocoParaAPo({ motivo: extras.motivoEmPalavras ?? motivo, problemas, jaAbriu, jaGravouASpec, ...(extras.devolucao ? { devolucao: extras.devolucao } : {}) }) }
  }
  // O projeto da web já foi escolhido: um apelido DIFERENTE na primeira linha ("/exec-spec dkt" num pedido do rein) é dúvida de verdade.
  if (pedidoDeExec.apelidoDito && projeto?.apelido && pedidoDeExec.apelidoDito.toLowerCase() !== String(projeto.apelido).toLowerCase()) {
    return cai('projeto-diferente', [`a primeira linha diz "/exec-spec ${pedidoDeExec.apelidoDito}" e o pedido é do projeto "${projeto.apelido}".`])
  }
  const leitura = agentes.lerSpecPronta(pedidoDeExec.documento)
  // O documento disse tipo/porte que DISPENSAM a PO (documentação, verificação, investigação ou desenvolvimento pequeno: SPEC e plano num ok
  // só, da Arquiteta). Não há SPEC da PO a poupar, então a plataforma só ABRE a atividade com o perfil do documento (o que a PO faria com
  // `iniciar_atividade`) e passa a bola à Arquiteta, que escreve a SPEC e o plano como sempre. Recusa da abertura: a PO abre como hoje.
  if (!leitura.ok && leitura.motivo === 'perfil-sem-po' && leitura.abertura) {
    const aberta = await chamar('iniciar_atividade', {
      titulo: leitura.abertura.titulo,
      objetivo: leitura.abertura.objetivo,
      tipo: leitura.abertura.tipo,
      porte: leitura.abertura.porte,
      ...(leitura.abertura.ambiente ? { ambiente: leitura.abertura.ambiente } : {}),
      ...(leitura.abertura.branch ? { branch: leitura.abertura.branch } : {})
    })
    if (aberta.isError) return cai('iniciar_atividade', [aberta.texto.slice(0, 600)], { motivoEmPalavras: 'a abertura da atividade foi recusada' })
    aoAbrir()
    // 21/11 (primeira atividade real pela passagem, documento 100% no padrão): a Arquiteta redigitou a SPEC inteira em 10 chamadas de
    // `registrar_atividade`. Sem problema da SPEC, a plataforma grava a SPEC do dono pelo MESMO caminho. Nunca pela metade: os tamanhos são
    // conferidos antes da primeira gravação e, se uma chamada recusar mesmo assim, o SPEC.md e o estado voltam ao que eram.
    let specGravada = false
    let porque
    if (leitura.spec && typeof agentes.registrosDaSpecSemPo === 'function') {
      const reg = agentes.registrosDaSpecSemPo(leitura.spec)
      if (!reg.ok) porque = reg.porque
      else {
        const pasta = pastaDaViva()
        const guardado = {}
        if (pasta) for (const arq of ['SPEC.md', 'atividade.json']) guardado[arq] = existsSync(join(pasta, arq)) ? readFileSync(join(pasta, arq), 'utf8') : null
        let recusa = pasta ? null : 'a plataforma não achou a pasta da atividade'
        for (const r of recusa ? [] : reg.registros) {
          const g = await chamar('registrar_atividade', { secao: r.secao, texto: r.texto })
          if (g.isError) {
            recusa = `"${r.secao}": ${g.texto.slice(0, 200)}`
            break
          }
        }
        if (recusa) {
          porque = `a gravação foi recusada (${recusa}); o que entrou foi desfeito`
          for (const [arq, conteudo] of Object.entries(guardado)) {
            try {
              if (conteudo === null) rmSync(join(pasta, arq), { force: true })
              else writeFileSync(join(pasta, arq), conteudo, 'utf8')
            } catch {
              porque += ` (não consegui restaurar ${arq})`
            }
          }
        } else specGravada = true
      }
    }
    // 22/12: a marca de que a SPEC gravada é a do Jean e ninguém mexeu nela (hash do SPEC.md). A guarda das decisões do time do gate (`aprovar_spec`/`aprovar_plano`)
    // a dispensa enquanto o hash bate: cobrar citação da Arquiteta sobre o texto do Jean seria fazê-la reescrever o que ele já decidiu.
    if (specGravada) {
      try {
        const pastaDaSpec = pastaDaViva()
        if (pastaDaSpec) writeFileSync(join(pastaDaSpec, 'passagem-da-spec.json'), `${JSON.stringify({ aguardando: false, em: new Date().toISOString(), semPo: true, specMdSha256: createHash('sha256').update(readFileSync(join(pastaDaSpec, 'SPEC.md'), 'utf8'), 'utf8').digest('hex') }, null, 2)}\n`, 'utf8')
      } catch {
        // sem a marca só falta a dispensa: a Arquiteta cita as decisões (ou diz "nenhuma") como em qualquer SPEC dela
      }
    }
    emitir({ event: 'spec-de-passagem', resultado: 'aberta-sem-po', tipo: leitura.abertura.tipo, porte: leitura.abertura.porte, specGravada, ...(porque ? { porque: porque.slice(0, 300) } : {}), ...(leitura.ignorados?.length ? { ignorados: leitura.ignorados.length } : {}) })
    return { destino: 'bola', ...(specGravada ? { blocoParaArquiteta: agentes.BLOCO_DA_SPEC_JA_GRAVADA } : {}) }
  }
  if (!leitura.ok) {
    return cai(leitura.motivo, leitura.problemas, {
      motivoEmPalavras:
        leitura.motivo === 'validacao'
          ? 'o documento não passa nas regras de escrever_spec (as mesmas que a PO enfrenta)'
          : leitura.motivo === 'perfil-indeterminado'
            ? 'tipo ou porte não determinado (o documento não os diz, e quem escolhe é a PO)'
            : 'o documento não está no padrão de SPEC (docs/PADRAO-SPEC-E-PLAN.md)'
    })
  }
  const spec = leitura.spec
  const ch = agentes.chamadasDaPassagem(spec, { multiRepo })

  const aberta = await chamar('iniciar_atividade', ch.iniciar)
  if (aberta.isError) return cai('iniciar_atividade', [aberta.texto.slice(0, 600)], { motivoEmPalavras: 'a abertura da atividade foi recusada' })
  aoAbrir()
  const pasta = pastaDaViva()
  if (!pasta) return cai('sem-pasta', ['a atividade abriu mas a plataforma não achou a pasta dela.'], { jaAbriu: true, motivoEmPalavras: 'a pasta da atividade não apareceu' })
  // A marca avisa o `escrever_spec` (que o handler chama sem opções) de que ESTA gravação é a da passagem; se ele recusar, ela é desfeita para a
  // PO, que escreverá a SPEC depois, não herdar a dispensa das decisões.
  agentes.gravarMarcaDaPassagem(pasta, { aguardando: true, em: new Date().toISOString() })
  const desfazerMarca = () => agentes.gravarMarcaDaPassagem(pasta, { aguardando: false, em: new Date().toISOString() })
  const escrita = await chamar('escrever_spec', ch.escrever)
  if (escrita.isError) {
    desfazerMarca()
    return cai('escrever_spec', [escrita.texto.slice(0, 900)], { jaAbriu: true, motivoEmPalavras: 'a gravação da SPEC foi recusada' })
  }
  emitir({ event: 'spec-de-passagem', resultado: 'gravada', criterios: spec.entrada.criterios.length, provaPorDeduzida: spec.provaPorDeduzida.map((d) => `${d.id}:${d.provaPor}`), avisos: spec.avisos.slice(0, 5) })

  const gate = await chamar('aprovar_spec', ch.aprovar)
  if (rodadaEncerrada()) {
    emitir({ event: 'spec-de-passagem', resultado: 'aprovada', porque: 'rodada de teste encerrada no cartão da SPEC' })
    return { destino: 'rodada-encerrada' }
  }
  if (!gate.isError && /^O Jean aprovou a SPEC/.test(gate.texto)) {
    emitir({ event: 'spec-de-passagem', resultado: 'aprovada' })
    return { destino: 'bola' }
  }
  // A SPEC está gravada. Recusa de forma do `aprovar_spec` (nada foi ao Jean), devolução do Jean ou conferência do chat: a PO segue daqui.
  const devolveu = !gate.isError
  return cai(devolveu ? 'devolvida' : 'aprovar_spec', gate.isError ? [gate.texto.slice(0, 1500)] : [], {
    jaAbriu: true,
    jaGravouASpec: true,
    motivoEmPalavras: devolveu ? 'o cartão da SPEC voltou sem o ok do Jean (devolvido por ele, ou pela conferência do chat)' : 'o aprovar_spec recusou o pedido (nada foi ao Jean)',
    ...(devolveu ? { devolucao: gate.texto.slice(0, 4000) } : {})
  })
}

/**
 * O que a escolha do modelo precisa da triagem aberta (`triagem.json` + o plano): o motivo, o `bloqueia` e se a fase citada é de
 * ambiente. `null` sem triagem aberta ou sem o bundle novo (a ponte velha segue no Haiku de sempre).
 */
export function triagemParaOModelo(agentes, pasta) {
  const t = agentes?.triagemAberta ? agentes.triagemAberta(pasta) : null
  if (!t) return null
  let faseDeAmbiente = false
  if (t.fase != null) {
    const atividade = lerJsonSeguro(join(pasta, 'atividade.json'))
    const plano = lerJsonSeguro(join(pasta, 'plano.json'))
    const acha = (lista) => (Array.isArray(lista) ? lista.find((f) => f?.numero === t.fase) : undefined)
    faseDeAmbiente = (acha(atividade?.fases) ?? acha(plano?.fases))?.tipo === 'ambiente'
  }
  return { motivo: t.motivo, bloqueia: t.bloqueia === true, faseDeAmbiente }
}

/** Mesma perna = mesmo papel, mesmo momento e mesma natureza (legada ou não). */
/**
 * 14/11 (ponto 3 da avaliação da semana, mudança 5): o texto com que o turno terminou NÃO vira cartão ao Jean quando a atividade está em
 * `qa` ou `revisao` e a vez é de outro papel (o que `decidirPerna` escolheria não é a perna que terminou). Na 7.5 (13/11) o techlead
 * terminou três turnos dizendo "o Jean não precisa fazer nada" com a QA por começar (o teto de trocas de perna tinha estourado), e cada
 * texto virou um cartão — 22 min do Jean. Nos outros estados, e quando a vez é da própria perna, o cartão continua: pode ser um impasse.
 */
export function fimDeTurnoSemCartao(estado, perna, alvo) {
  if (estado !== 'qa' && estado !== 'revisao') return false
  if (!perna || perna.legado || !alvo?.atividade || alvo.legado) return false
  return !mesmaPerna(perna, alvo)
}

/**
 * 14/11 (ponto 6 da avaliação da semana, docs/AVALIACAO-PONTO-6-LEGADO.md): o que a PO e a Arquiteta do plano levam do legado na abertura —
 * os parâmetros lidos quando a atividade nasceu (`legado-na-abertura.md` na pasta dela, gravado por `prepararLegadoDaAtividade`) e as
 * últimas linhas dos fatos de ambiente que o chat anota (`~/claude/<apelido>/fatos-de-ambiente.md`, com data e fonte). Na semana de 09/11
 * "cidade pelo nome" estava documentado desde 10/11 e custou 3 fases em 13/11; os fatos do chat só o chat lia. `''` sem nada a mostrar.
 */
export function blocoDoLegadoNaAbertura(perna, home, apelido, fs = { existsSync, readFileSync }) {
  const ehDela = perna?.papel === 'po' || (perna?.papel === 'arquiteta' && perna?.momento === 'plano')
  if (!ehDela || perna.legado) return ''
  const partes = []
  try {
    const cache = perna.pasta ? join(perna.pasta, 'legado-na-abertura.md') : null
    if (cache && fs.existsSync(cache)) partes.push(String(fs.readFileSync(cache, 'utf8')).trim())
    const fatos = home && apelido ? join(home, 'claude', apelido, 'fatos-de-ambiente.md') : null
    if (fatos && fs.existsSync(fatos)) {
      const linhas = String(fs.readFileSync(fatos, 'utf8'))
        .split('\n')
        .map((l) => l.trimEnd())
        .filter((l) => l.trim() && !l.startsWith('#'))
        .slice(-25)
      if (linhas.length)
        partes.push(`### Fatos de ambiente anotados pelo chat (as últimas ${linhas.length} linhas; cada uma traz data e fonte — confira o que pesar na SPEC)\n\n${linhas.join('\n')}`)
    }
  } catch {
    return ''
  }
  return partes.length ? `\n\n---\n\n## O legado hoje, antes da ${perna.papel === 'po' ? 'SPEC' : 'decisão do plano'}\n\n${partes.join('\n\n')}\n\nPara ver o que a api/v1 devolve hoje, use ler_legado (GET assinado, sem cartão).` : ''
}

export function mesmaPerna(a, b) {
  return !!a && !!b && a.papel === b.papel && (a.momento ?? null) === (b.momento ?? null) && !!a.legado === !!b.legado
}

// ---------------------------------------------------------------------------------------------------------------------
// Item 8 (PENDENCIAS-V2, 28/10, pedido do Jean): a Arquiteta é UMA sessão, retomada nos três momentos (plano, triagem,
// fechamento), e o techlead nasce por FORK dela. Revê a decisão 1 do G29 ("três sessões").
//
// Por quê: cada momento nascia fresco e relia o projeto — na REIN de 27/10, 13 `observar_projeto` no plano e 2 em cada fechamento,
// e a Arquiteta "nasceu fresca" três vezes. A mesma sessão já leu o código; o `resume` aceita system prompt e modelo novos, então o
// contrato do momento troca a cada retomada. 04/11: o techlead deixou de herdar por fork, e a retomada só vale com o cache vivo e contexto
// abaixo do teto; o que uma perna precisa da outra vai pelo caderno (`caderno.md`). A PO NÃO entra (ela lê docs e tela; o que sabe vai por spec.json e discovery) e dev, QA e revisor
// seguem frescos (independência). O que ameaça a ideia é o contexto: sessão que passou da janela ou foi compactada nasce de novo.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Passou disto (tokens do contexto da última chamada da sessão), a perna seguinte NÃO retoma: nasce fresca com o prompt inline.
 * Mede-se entrada + cache escrito + cache lido da última `uso`: só o cache lido subconta quando o cache expirou na espera pelo Jean.
 */
// 12/11 (análise das 7.6/7.7 da REIN): 100 mil era pouco — a sessão já nasce com ~53 mil (contrato, ferramentas, plano), sobravam
// ~47 mil e o techlead recomeçava frio a cada 2–3 fases (6 sessões novas na 7.6b; o fechamento da 7.7a entrou sem lembrar da
// publicação que tinha falhado). Com o cache vivo, retomar 150 mil custa leitura de cache, bem menos que reler o projeto.
export const TETO_DE_CONTEXTO_DA_ARQUITETA = GATILHO_DE_COMPACTACAO_DA_ARQUITETA
/**
 * 04/11 (docs/AVALIACAO-ULTIMAS-3-ATIVIDADES.md): sessão parada há mais que isto retoma fria e reescreve o contexto inteiro no cache (US$ 24,70 no
 * Serviço, com sessões de até 370 mil tokens). Mediu-se acerto até 17 min e erro a partir de 36 min. Fria nasce nova: o que importa está no caderno.
 */
export const CACHE_VIVO_MS = 30 * 60_000
/** O caderno da atividade: o conhecimento que PO, Arquiteta e techlead compartilham sem compartilhar a sessão (`anotar_no_caderno`). */
export const ARQUIVO_DO_CADERNO = 'caderno.md'
/** O Haiku (triagem, techlead, QA) tem janela de 200 mil: retomar nele uma sessão de 300 mil estouraria na primeira chamada. */
export const TETO_DE_CONTEXTO_DO_HAIKU = 150_000

/** O teto de contexto para retomar/forkar uma sessão NESTE modelo. */
export function tetoDeContexto(modelo) {
  return /haiku/i.test(String(modelo ?? '')) ? Math.min(TETO_DE_CONTEXTO_DA_ARQUITETA, TETO_DE_CONTEXTO_DO_HAIKU) : TETO_DE_CONTEXTO_DA_ARQUITETA
}

/** Os atores de `uso` que são processos filhos (fase, revisor, observador): o contexto deles não é o da sessão da perna. */
const ATORES_DE_PROCESSO_FILHO = ['executor', 'revisor', 'observador']

/**
 * Quanto contexto cada sessão da ponte carrega e se foi compactada, pelo fluxo de eventos. O `sessao` abre a atribuição; o último
 * `uso` do ator da perna dá os tokens; um `contexto-podado` marca a sessão. Pura: alimenta-se evento a evento (`ver`) e lê-se por id.
 */
export function criarRastreadorDeContexto() {
  let sessaoAtual = null
  const porSessao = new Map()
  const doId = (id) => {
    let c = porSessao.get(id)
    if (!c) porSessao.set(id, (c = { tokens: null, cacheLeitura: null, podado: false, ultimoUsoEm: null, compactacaoDesligada: false, ultimaCompactacaoEm: null }))
    return c
  }
  return {
    ver(e) {
      if (!e) return
      // O `sessao` de um processo filho (a fase do dev, o revisor) é o eco da sessão DELE: não troca a atribuição da perna.
      if (e.event === 'sessao' && typeof e.sessionId === 'string') {
        if (!ATORES_DE_PROCESSO_FILHO.includes(e.ator)) sessaoAtual = e.sessionId
        return
      }
      if (!sessaoAtual) return
      if (e.event === 'uso' && !ATORES_DE_PROCESSO_FILHO.includes(e.ator) && Number.isFinite(e.cacheLeitura)) {
        const c = doId(sessaoAtual)
        c.cacheLeitura = e.cacheLeitura
        c.tokens = e.cacheLeitura + (Number(e.cacheEscrita) || 0) + (Number(e.entrada) || 0)
        if (typeof e.em === 'string') c.ultimoUsoEm = e.em
      } else if (e.event === 'contexto-podado' && e.raboPreservado !== true) {
        // Item 8 (28/10): a compactação do SDK preserva o rabo (`raboPreservado`), e uma sessão assim continua retomável; só a que
        // resumiu TUDO perde o fio e desqualifica a retomada. Sem o campo (evento antigo), vale o lado conservador: podado.
        doId(sessaoAtual).podado = true
      } else if (e.event === 'contexto-podado-resumiu-tudo') doId(sessaoAtual).podado = true
      // 20/11: a guarda do laço (`avaliarCompactacao`) desligou a compactação automática DESTA sessão; as queries seguintes (e o processo
      // relançado, que lê o jsonl) a abrem com ela desligada. `ultimaCompactacaoEm` alimenta o intervalo mínimo entre duas.
      if (e.event === 'compactacao-desligada') doId(sessaoAtual).compactacaoDesligada = true
      if (e.event === 'contexto-podado' && typeof e.em === 'string') doId(sessaoAtual).ultimaCompactacaoEm = e.em
    },
    de: (id) => ({ ...(porSessao.get(id) ?? { tokens: null, cacheLeitura: null, podado: false, ultimoUsoEm: null, compactacaoDesligada: false, ultimaCompactacaoEm: null }) }),
    limpar() {
      sessaoAtual = null
      porSessao.clear()
    }
  }
}

/** O contexto de uma sessão lido de um jsonl da ponte (processo anterior, relançado pelo vigia/web). */
export function contextoDaSessaoNoJsonl(eventos, sessionId) {
  const r = criarRastreadorDeContexto()
  for (const e of Array.isArray(eventos) ? eventos : []) r.ver(e)
  return r.de(sessionId)
}

/**
 * Como a perna `perna` abre a sessão. Pura. Devolve `{ sessao, resume?, mesmaPerna?, descarte?, lancadorDescartado? }`:
 *  - `retomada` + `mesmaPerna`: o processo foi relançado e `lancador` é a sessão que este papel gravou — continua a conversa (a regra de antes);
 *  - `retomada` (sem `mesmaPerna`): a MESMA sessão num momento/volta novo. Arquiteta: `sessoes.arquiteta`, nos três momentos. Techlead:
 *    `sessoes.techlead`, só quando `volta` (a perna anterior era de outro papel dentro deste processo: triagem, QA, review);
 *  - `fork`: o techlead que ainda não tem sessão própria nasce de uma cópia da `sessoes.arquiteta` (só a primeira perna dele);
 *  - `nova`: sem sessão a aproveitar, ou `descarte` (contexto passou do teto/foi compactado: `sessao-nova` motivo `contexto-grande`).
 * `contextoDe(id)` lê `{ tokens, podado }`; `modelo` é o da perna (o teto do Haiku é menor); `descartadas` é o Map id → descarte dos ids
 * que não se retomam mais (a mesma perna seguinte também nasce nova, e o evento diz por quê).
 * `lancador` é o `sessionId` com que o processo foi lançado (só no arranque): vale como "mesma perna" se for o do papel.
 */
export function decidirSessaoDaPerna({ perna, lancador = null, volta = false, contextoDe = () => ({ tokens: null, podado: false }), modelo = null, descartadas = new Map(), agora = Date.now() }) {
  const s = perna?.atividade?.sessoes ?? {}
  const dono = s[perna?.papel] ?? null
  if (lancador && dono && lancador === dono) return { sessao: 'retomada', resume: dono, mesmaPerna: true }
  const nova = (descarte) => ({ sessao: 'nova', ...(descarte ? { descarte } : {}), ...(lancador ? { lancadorDescartado: lancador } : {}) })
  // Passou do teto ou foi compactada? `null` = pode aproveitar.
  const problemaDeContexto = (id) => {
    const c = contextoDe(id) ?? {}
    const teto = tetoDeContexto(modelo)
    if (c.podado) return { sessionId: id, motivo: 'contexto-grande', razao: 'podado', tokens: c.tokens ?? null, teto }
    if (Number.isFinite(c.tokens) && c.tokens > teto) return { sessionId: id, motivo: 'contexto-grande', razao: 'tokens', tokens: c.tokens, teto }
    const paradaHa = c.ultimoUsoEm ? agora - Date.parse(c.ultimoUsoEm) : Number.NaN
    if (Number.isFinite(paradaHa) && paradaHa > CACHE_VIVO_MS) return { sessionId: id, motivo: 'cache-frio', razao: 'parada', tokens: c.tokens ?? null, paradaMs: paradaHa, teto }
    return null
  }
  // Aproveita a sessão `id` (retomando-a ou forkando-a) se ela serve; senão a perna nasce nova, e o `descarte` diz por quê.
  const aproveitar = (id, comoSessao) => {
    if (descartadas.has(id)) return nova(descartadas.get(id))
    const problema = problemaDeContexto(id)
    return problema ? nova(problema) : { sessao: comoSessao, resume: id, mesmaPerna: false }
  }
  if (perna?.papel === 'arquiteta') return s.arquiteta ? aproveitar(s.arquiteta, 'retomada') : nova()
  if (perna?.papel === 'techlead') {
    // 04/11: o techlead não nasce mais por fork da Arquiteta. Ele herdava 209 mil tokens do plano e mesmo assim fez 28 `observar_projeto`.
    if (volta && s.techlead) return aproveitar(s.techlead, 'retomada')
  }
  return nova()
}

// ---------------------------------------------------------------------------------------------------------------------
// Item 19 (PENDENCIAS-V2, 28/10): os prompts de cada perna ficam na pasta da atividade, para o Jean (e quem mede) ler o que o
// agente de fato recebeu — `prompts/NN-<papel>[-<momento>].md`. Antes só o contrato, no repositório, e o prompt de abertura, que
// a ponte monta, não ficavam em lugar nenhum.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Grava `prompts/NN-<papel>[-<momento>].md` em `pasta` (NN = o próximo número livre, dois dígitos). Escrita atômica (arquivo
 * temporário + rename). Devolve o caminho. `dados`: `{ papel, momento?, modelo, sessao, sessionId, de?, systemPrompt, prompt }`.
 */
export function gravarPromptDaPerna(pasta, dados, agora = new Date()) {
  const dir = join(pasta, 'prompts')
  mkdirSync(dir, { recursive: true })
  let maior = 0
  for (const nome of readdirSync(dir)) {
    const m = /^(\d+)-/.exec(nome)
    if (m) maior = Math.max(maior, Number(m[1]))
  }
  const nn = String(maior + 1).padStart(2, '0')
  const nome = `${nn}-${dados.papel}${dados.momento ? `-${dados.momento}` : ''}.md`
  const cabecalho = [
    `# Perna ${nn} — ${dados.papel}${dados.momento ? ` / ${dados.momento}` : ''}`,
    '',
    `- hora: ${agora.toISOString()}`,
    `- papel: ${dados.papel}`,
    ...(dados.momento ? [`- momento: ${dados.momento}`] : []),
    `- modelo: ${dados.modelo ?? '(o padrão do SDK)'}`,
    `- sessao: ${dados.sessao}`,
    `- id da sessão: ${dados.sessionId ?? '(não informado)'}`,
    ...(dados.de ? [`- ${dados.sessao === 'fork' ? 'fork de' : 'retomada de'}: ${dados.de}`] : [])
  ].join('\n')
  const texto = `${cabecalho}\n\n## System prompt\n\n${String(dados.systemPrompt ?? '')}\n\n## Prompt de abertura\n\n${String(dados.prompt ?? '')}\n`
  const destino = join(dir, nome)
  const temporario = join(dir, `.${nome}.tmp`)
  writeFileSync(temporario, texto, 'utf8')
  renameSync(temporario, destino)
  return destino
}

// ---------------------------------------------------------------------------------------------------------------------
// G.29 melhorias por agente, itens 9 e 10 (docs/G29-MELHORIAS-POR-AGENTE.md §2.4 e §7): o prompt de abertura da triagem e do
// fechamento da Arquiteta traz o CONTEÚDO inline, lido do disco pela ponte, e `observar_projeto` tem teto nessas duas pernas.
//
// Por quê: na primeira atividade real com agentes ("Arquivar tarefas", 27/10, 71 min) a Arquiteta em Opus chamou
// `observar_projeto` 22 vezes (5 no plano, 7 nos três fechamentos, 8 nas duas triagens; cada uma abre um observador Sonnet de
// 30 a 60 s) e passou ~32 min relendo o projeto antes de cada decisão, inclusive onde o pedido do techlead já dizia tudo.
// Na triagem ela ainda tentou `marcar_fase` e mandou um `python3 -c` ler `plano.json`: sinal de que o prompt não trazia o que
// ela precisa. A saída é entregar o material (barato: a ponte lê arquivo, sem modelo) e limitar a releitura.
// ---------------------------------------------------------------------------------------------------------------------

/** Quantas chamadas de `observar_projeto` a Arquiteta faz numa perna de triagem ou de fechamento; a 3ª é recusada. */
export const TETO_OBSERVACOES_POR_PERNA = 2
/**
 * Item 3 (PENDENCIAS-V2, 28/10): o mesmo teto no momento do PLANO, mas maior. Na segunda atividade real (REIN, 27/10, "versão no
 * Sobre") a Arquiteta fez 13 `observar_projeto` só no plano (15 min de Opus) com a SPEC e as perguntas da PO já na pasta. O prompt
 * de abertura do plano agora traz o material (SPEC, perguntas da PO, discovery dela, índice da `.IA`); 6 deixa o plano explorar o
 * que falta sem reler o que já veio. Só com PO: sem PO o discovery é todo da Arquiteta e não há o que o prompt tenha trazido.
 */
export const TETO_OBSERVACOES_NO_PLANO = 6
/**
 * Rodada 0 da REIN (28/10): o techlead fez 6 `observar_projeto` na perna (meta do gabarito: 2), a maior parte lendo o plano e o
 * REVIEW.md pelo observador — material que a abertura agora traz inline (item N). A meta continua 2; o teto DURO é 3, pela mesma
 * mecânica do plano e do fechamento (gancho + `tetoDeObservacao` consultada pela ferramenta).
 */
export const TETO_OBSERVACOES_DO_TECHLEAD = 3
/** O tamanho máximo do prompt de abertura (plano, triagem, fechamento), com tudo dentro (inclusive o aviso do que foi cortado). */
export const TETO_PROMPT_DE_ABERTURA = 12000
export const FERRAMENTA_OBSERVAR = 'mcp__arquiteta__observar_projeto'
/** A recusa da 3ª observação: aponta para o que o prompt de abertura já trouxe e diz o que fazer se faltou algo. */
export const MENSAGEM_TETO_DE_OBSERVACOES =
  `teto de ${TETO_OBSERVACOES_POR_PERNA} observações nesta perna: o prompt de abertura já trouxe a triagem/o review, os achados, as fases e os critérios. ` +
  'Decida com isso (`responder_triagem` / siga o fechamento) e, se faltou algo que só uma leitura resolve, diga o quê no texto da decisão — vira melhoria do prompt.'
/** A recusa da 7ª observação no plano (item 3): o que o prompt trouxe e como gastar o que falta. */
export const MENSAGEM_TETO_DE_OBSERVACOES_NO_PLANO =
  `teto de ${TETO_OBSERVACOES_NO_PLANO} observações nesta perna: o prompt de abertura já trouxe a SPEC, as perguntas da PO, o discovery dela e o índice da \`.IA\`. ` +
  'Decida com isso; o que faltar, numa observação que junte vários comandos.'
/** A recusa da 4ª observação do techlead (rodada 0): o que a abertura já trouxe e o que fazer em vez de reler. */
export const MENSAGEM_TETO_DE_OBSERVACOES_DO_TECHLEAD =
  `teto de ${TETO_OBSERVACOES_DO_TECHLEAD} observações nesta perna: o prompt trouxe o plano, os critérios e as correções; ` +
  'decida o teste com decidir_teste (ela já lista os testes da área) e rode a fase.'
/** A mesma recusa quando só falta a fase de ambiente: o que se lê agora é o servidor, e isso é `consultar_ambiente`, que não tem teto. */
export const MENSAGEM_TETO_DE_OBSERVACOES_DO_TECHLEAD_NA_PUBLICACAO =
  `teto de ${TETO_OBSERVACOES_DO_TECHLEAD} observações nesta perna: o código já foi julgado fase a fase. ` +
  'O que falta é a fase de ambiente — publique com publicar_no_ambiente (o envio já confere a impressão digital dos dois lados) e confira o que está no ar com consultar_ambiente, que não conta neste teto.'

/**
 * 17/11 (REIN, Api por base): o teto do techlead era 3 por PERNA, e a perna dele cobre todas as fases do plano. As três foram gastas na
 * fase 1 (um teste cortado no teto e um pacote vazio, dois defeitos da plataforma); na fase 2 apareceu um teste vermelho de verdade, a
 * 4ª observação foi recusada e ele devolveu a fase ao dev sem ver. O teto cresce 1 a cada fase que a perna FECHA: as fases `ok` agora
 * (o `atividade.json` da pasta) que não estavam `ok` quando a perna abriu (`perna.atividade`). Sem pasta ou sem o arquivo, zero.
 */
export function fasesFechadasNaPerna(perna) {
  if (!perna?.pasta) return 0
  const numerosOk = (a) => new Set((Array.isArray(a?.fases) ? a.fases : []).filter((f) => f?.estado === 'ok').map((f) => f.numero))
  const atual = lerJsonSeguro(join(perna.pasta, 'atividade.json'))
  if (!atual) return 0
  const antes = numerosOk(perna.atividade)
  return [...numerosOk(atual)].filter((n) => !antes.has(n)).length
}

/**
 * O teto de `observar_projeto` da perna, ou `null` se ela não tem: a Arquiteta na triagem e no fechamento (2), no plano com PO (6) e
 * o techlead (3, rodada 0 da REIN, mais 1 por fase que a perna fechou). Plano sem PO, PO, QA e a perna legada ficam sem.
 */
export function tetoDeObservacoes(perna) {
  if (!perna || perna.legado) return null
  if (perna.papel === 'techlead') return TETO_OBSERVACOES_DO_TECHLEAD + fasesFechadasNaPerna(perna)
  if (perna.papel !== 'arquiteta') return null
  if (perna.momento === 'triagem' || perna.momento === 'revisao' || perna.momento === 'fechamento') return TETO_OBSERVACOES_POR_PERNA
  if (perna.momento === 'plano' && perna.atividade?.comPo === true) return TETO_OBSERVACOES_NO_PLANO
  return null
}

/** A perna tem teto de observações? */
export function pernaTemTetoDeObservacao(perna) {
  return tetoDeObservacoes(perna) !== null
}

/** A mensagem de recusa da perna (a do plano é outra: o que o prompt trouxe lá não é o que a triagem recebe). */
export function mensagemDoTeto(perna) {
  if (perna?.papel === 'techlead') {
    // BT (AVALIACAO-FECHAMENTO-REIN, 30/10): na publicação o teto mandava "decidir o teste", que não tem nada a ver com o momento.
    // A perna guarda o atividade.json de quando abriu; as fases mudam dentro dela, então relê da pasta.
    const atual = (perna.pasta ? lerJsonSeguro(join(perna.pasta, 'atividade.json')) : null) ?? perna.atividade
    const fases = Array.isArray(atual?.fases) ? atual.fases : []
    const soFaltaAmbiente = fases.length > 0 && fases.every((f) => f?.estado === 'ok' || f?.tipo === 'ambiente') && fases.some((f) => f?.tipo === 'ambiente' && f?.estado !== 'ok')
    const mensagem = soFaltaAmbiente ? MENSAGEM_TETO_DE_OBSERVACOES_DO_TECHLEAD_NA_PUBLICACAO : MENSAGEM_TETO_DE_OBSERVACOES_DO_TECHLEAD
    // 17/11: com fases já fechadas na perna o teto é maior que 3, e a recusa diz o número que valeu.
    const fechadas = fasesFechadasNaPerna(perna)
    return fechadas
      ? mensagem.replace(`teto de ${TETO_OBSERVACOES_DO_TECHLEAD} observações nesta perna`, `teto de ${TETO_OBSERVACOES_DO_TECHLEAD + fechadas} observações nesta perna (${TETO_OBSERVACOES_DO_TECHLEAD}, mais 1 por fase fechada)`)
      : mensagem
  }
  return perna?.momento === 'plano' ? MENSAGEM_TETO_DE_OBSERVACOES_NO_PLANO : MENSAGEM_TETO_DE_OBSERVACOES
}

/** Pura: a `n`-ésima chamada de `observar_projeto` desta perna (1 = a primeira) passa? */
export function observacaoPassa(perna, n) {
  const teto = tetoDeObservacoes(perna)
  return teto === null || n <= teto
}

/**
 * Quantas `observar_projeto` a MESMA perna já fez antes de este processo abrir (o vigia/a web relança e retoma por `resume`:
 * a sessão continua, então o contador não zera). Anda o jsonl de trás para frente até o `agente` que abriu a perna; uma
 * `retomada` da mesma perna é atravessada, qualquer outra abertura é a fronteira. Sem o jsonl (ou sem a abertura nele): zero.
 */
export function observacoesJaFeitasNoJsonl(eventos, perna) {
  if (!Array.isArray(eventos) || !perna) return 0
  let n = 0
  for (let i = eventos.length - 1; i >= 0; i--) {
    const e = eventos[i]
    if (e?.event === 'agente') {
      const mesma = e.papel === perna.papel && (e.momento ?? null) === (perna.momento ?? null)
      if (mesma && e.motivo === 'retomada') continue
      return mesma ? n : 0
    }
    if (e?.event === 'ferramenta-inicio' && e.nome === FERRAMENTA_OBSERVAR && (e.ator ?? perna.papel) === perna.papel) n++
  }
  return 0
}

const lerTextoSeguro = (arquivo) => {
  try {
    return readFileSync(arquivo, 'utf8')
  } catch {
    return ''
  }
}

/** Corta em `max` caracteres e termina com "…" (nunca passa de `max`). */
function cortarTexto(texto, max) {
  const t = String(texto ?? '').trim()
  return t.length <= max ? t : `${t.slice(0, Math.max(0, max - 1)).trimEnd()}…`
}
/** Uma linha só: quebras e espaços repetidos viram um espaço, depois corta. */
const emUmaLinha = (texto, max) => cortarTexto(String(texto ?? '').replace(/\s+/g, ' '), max)

/** Junta itens (um por linha) sem passar de `max`; o que não coube vira uma linha dizendo quantos ficaram de fora. */
function listarComLimite(itens, max, rotulo) {
  const saida = []
  let usado = 0
  for (let i = 0; i < itens.length; i++) {
    const item = itens[i]
    if (usado + item.length + 1 > max && saida.length > 0) {
      saida.push(`… mais ${itens.length - i} ${rotulo} não listados (teto da seção)`)
      return saida.join('\n')
    }
    saida.push(saida.length === 0 && item.length > max ? cortarTexto(item, max) : item)
    usado += item.length + 1
  }
  return saida.join('\n')
}

/**
 * Os blocos `diff --git` de um diff em texto: arquivo (o lado `b/`), linhas +/- e o texto do bloco. A contagem é da ponte, sem
 * git: só vale depois do primeiro `@@` (antes dele `---`/`+++` são cabeçalho, não linha mudada).
 */
function blocosDoDiff(diff) {
  const mapa = new Map()
  for (const parte of String(diff ?? '').split(/^(?=diff --git )/m)) {
    const cab = /^diff --git a\/(.*) b\/(.*?)\r?(?:\n|$)/.exec(parte)
    if (!cab) continue
    let mais = 0
    let menos = 0
    let emHunk = false
    let binario = false
    for (const linha of parte.split('\n')) {
      if (!emHunk) {
        if (linha.startsWith('@@')) emHunk = true
        else if (/^(Binary files|GIT binary patch)/.test(linha)) binario = true
        continue
      }
      if (linha.startsWith('+')) mais++
      else if (linha.startsWith('-')) menos++
    }
    mapa.set(cab[2], { mais, menos, binario, texto: parte })
  }
  return mapa
}
const linhaDeStat = (arquivo, info) => `${arquivo} | ${info.binario ? 'binário' : `+${info.mais} -${info.menos}`}`

/** Os números de `fases/fase-N.diff` gravados, em ordem. */
function numerosDeSnapshot(pasta) {
  try {
    return readdirSync(join(pasta, 'fases'))
      .map((nome) => /^fase-(\d+)\.diff$/.exec(nome))
      .filter(Boolean)
      .map((m) => Number(m[1]))
      .sort((a, b) => a - b)
  } catch {
    return []
  }
}
const lerSnapshot = (pasta, n) => blocosDoDiff(lerTextoSeguro(join(pasta, 'fases', `fase-${n}.diff`)))

/**
 * O que a fase `n` mexeu, em linhas de stat: os arquivos cujo bloco no `fase-N.diff` difere do snapshot anterior (os snapshots
 * são ACUMULADOS da atividade, então o +/- é o do arquivo inteiro até ali, não só da fase).
 */
function statDaFase(pasta, n, numeros) {
  if (!numeros.includes(n)) return []
  const atual = lerSnapshot(pasta, n)
  const anterior = [...numeros].reverse().find((k) => k < n)
  const antes = anterior === undefined ? new Map() : lerSnapshot(pasta, anterior)
  const linhas = []
  for (const [arquivo, info] of atual) if (antes.get(arquivo)?.texto !== info.texto) linhas.push(linhaDeStat(arquivo, info))
  return linhas
}

/**
 * O que a atividade inteira mudou, sem rodar git: a união dos arquivos de todos os `fase-N.diff`. Os snapshots são acumulados,
 * então o mais recente de cada arquivo vence (somar contaria duas vezes); um arquivo que sumiu dos snapshots mais novos
 * (revertido) fica marcado com a última fase em que apareceu.
 */
function statAgregado(pasta) {
  const numeros = numerosDeSnapshot(pasta)
  if (!numeros.length) return null
  const uniao = new Map()
  for (const n of numeros) for (const [arquivo, info] of lerSnapshot(pasta, n)) uniao.set(arquivo, { ...info, ultima: n })
  const ultimo = numeros[numeros.length - 1]
  const linhas = [...uniao].map(([arquivo, info]) => `${linhaDeStat(arquivo, info)}${info.ultima < ultimo ? ` (só até fase-${info.ultima}.diff)` : ''}`)
  const mais = [...uniao.values()].reduce((s, i) => s + i.mais, 0)
  const menos = [...uniao.values()].reduce((s, i) => s + i.menos, 0)
  return { arquivos: uniao.size, mais, menos, linhas }
}

/** As fases da atividade: o estado vivo é do `atividade.json`; sem ele, o `plano.json` (tudo pendente). */
function fasesDaPasta(pasta, atividade) {
  const plano = lerJsonSeguro(join(pasta, 'plano.json'))
  const doPlano = new Map((Array.isArray(plano?.fases) ? plano.fases : []).map((f) => [f.numero, f]))
  const lista = Array.isArray(atividade?.fases) && atividade.fases.length ? atividade.fases : Array.isArray(plano?.fases) ? plano.fases : []
  return lista.map((f) => ({
    numero: f.numero,
    nome: f.nome ?? '',
    estado: f.estado ?? 'pendente',
    tentativa: f.tentativa ?? 1,
    origem: f.origem ?? doPlano.get(f.numero)?.origem ?? 'plano',
    atende: Array.isArray(f.atende) ? f.atende : Array.isArray(doPlano.get(f.numero)?.atende) ? doPlano.get(f.numero).atende : [],
    instrucao: f.instrucao ?? '',
    dispensada: !!f.dispensada
  }))
}
const cabecalhoDaFase = (f) =>
  `Fase ${f.numero} «${f.nome}» — ${f.dispensada ? 'DISPENSADA pela triagem (não rodou)' : f.estado}, tentativa ${f.tentativa}, origem ${f.origem}${f.atende.length ? `, atende ${f.atende.join(', ')}` : ''}`

function lerAchadosDaPasta(pasta) {
  return lerTextoSeguro(join(pasta, 'fases', 'achados.jsonl'))
    .split('\n')
    .map((l) => {
      try {
        return JSON.parse(l)
      } catch {
        return null
      }
    })
    .filter((a) => a && typeof a === 'object' && typeof a.id === 'string')
}
const linhaDeAchado = (a, marca) =>
  `- ${a.id} [${a.nivel}] ${marca ? `(${marca}) ` : ''}origem ${a.origem}${a.fase ? `, fase ${a.fase}` : ''} — ${emUmaLinha(a.oQue, 400)} — onde: ${emUmaLinha(a.onde, 160)}${a.destino ? ` — destino: ${a.destino}` : ''}`

function criteriosDaPasta(pasta, atividade) {
  const spec = lerJsonSeguro(join(pasta, 'spec.json'))
  const lista = Array.isArray(spec?.criterios) && spec.criterios.length ? spec.criterios : Array.isArray(atividade?.criterios) ? atividade.criterios : []
  return lista.filter((c) => c?.id).map((c) => `- ${c.id}${c.provaPor ? ` [${c.provaPor}]` : ''}: ${emUmaLinha(c.texto, 300)}`)
}

/**
 * Monta o prompt dentro do teto: `abertura` e `fecho` ficam sempre; as seções entram na ordem (a de cima é a que mais pesa) e a
 * que não cabe é cortada com "…" ou, se nem um pedaço útil sobra, fica de fora — e um aviso no fim diz o que foi cortado, para a
 * Arquiteta saber que o que lê está incompleto. O total nunca passa de `teto`.
 */
export function comporComTeto({ abertura, secoes, fecho, teto = TETO_PROMPT_DE_ABERTURA, observacoes = TETO_OBSERVACOES_POR_PERNA }) {
  const RESERVA_DO_AVISO = 520
  const espaco = teto - abertura.length - fecho.length - 2 - RESERVA_DO_AVISO
  const partes = [abertura]
  const cortadas = []
  const omitidas = []
  let usado = 0
  for (const s of secoes) {
    const bloco = `\n\n### ${s.titulo}\n${s.texto}`
    if (omitidas.length === 0 && usado + bloco.length <= espaco) {
      partes.push(bloco)
      usado += bloco.length
    } else if (omitidas.length === 0 && espaco - usado > 240) {
      partes.push(`${bloco.slice(0, espaco - usado - 1).trimEnd()}…`)
      usado = espaco
      cortadas.push(s.titulo)
    } else {
      omitidas.push(s.titulo)
    }
  }
  if (cortadas.length || omitidas.length) {
    const o = [
      cortadas.length ? `cortada(s) no fim: ${cortadas.join('; ')}` : '',
      omitidas.length ? `fora por falta de espaço: ${omitidas.join('; ')}` : ''
    ].filter(Boolean)
    // Item O: a QA não tem `observar_projeto` (`observacoes: 0`) — o que faltou ela diz no veredito, em `notas`.
    const saida = observacoes > 0 ? `Se a decisão depende do que ficou de fora, é para isso que servem as ${observacoes} observações.` : 'O que faltou e pesou, diga em `notas` do veredito (ou em `estado_da_atividade`).'
    // `cortarTexto` apara as quebras do começo, por isso o "\n\n" entra por fora; a conta fecha em RESERVA_DO_AVISO.
    partes.push(
      `\n\n${cortarTexto(
        `(Aviso: o prompt de abertura tem teto de ${TETO_PROMPT_DE_ABERTURA} caracteres e o que aparece acima está incompleto — ${o.join(' | ')}. ${saida})`,
        RESERVA_DO_AVISO - 2
      )}`
    )
  }
  partes.push(`\n\n${fecho}`)
  return partes.join('')
}

/** A frase final dos dois prompts: manda decidir com o que está escrito e avisa do teto. */
const FRASE_DO_TETO = `Decida com o que está acima; \`observar_projeto\` nesta perna tem teto de ${TETO_OBSERVACOES_POR_PERNA} chamadas.`
const FRASE_DO_TETO_NO_PLANO = `Decida com o que está acima; \`observar_projeto\` nesta perna tem teto de ${TETO_OBSERVACOES_NO_PLANO} chamadas — o que faltar, numa observação que junte vários comandos.`

/** A seção das fases em jogo da triagem: a da triagem e as que não fecharam, com instrução, resumo do dev e o que mexeram. */
function secaoDasFasesDaTriagem(pasta, fases, triagem) {
  const numeros = numerosDeSnapshot(pasta)
  const emJogo = fases.filter((f) => f.numero === triagem?.fase || f.estado !== 'ok')
  if (!emJogo.length) return '(nenhuma fase em jogo: todas estão ok)'
  const itens = emJogo.map((f) => {
    const linhas = [`${cabecalhoDaFase(f)}${f.numero === triagem?.fase ? ' ← a da triagem' : ''}`]
    if (f.instrucao) linhas.push(`  instrução (resumida): ${emUmaLinha(f.instrucao, 300)}`)
    const resumo = lerTextoSeguro(join(pasta, 'fases', `fase-${f.numero}.resumo.md`)).replace(/^# Fase [^\n]*\n+/, '')
    if (resumo.trim()) linhas.push(`  resumo do dev (fases/fase-${f.numero}.resumo.md): ${emUmaLinha(resumo, 800)}`)
    const stat = statDaFase(pasta, f.numero, numeros)
    if (stat.length) linhas.push(`  mexeu em (fases/fase-${f.numero}.diff; +/- acumulado do arquivo):\n${stat.slice(0, 12).map((l) => `    ${l}`).join('\n')}${stat.length > 12 ? `\n    … e mais ${stat.length - 12} arquivos` : ''}`)
    return linhas.join('\n')
  })
  return listarComLimite(itens, 4500, 'fases')
}

/**
 * O prompt de abertura da Arquiteta na TRIAGEM, com o material inline (item 9).
 *
 * `retomada` (item 8): a Arquiteta volta pela MESMA sessão do plano, que já leu o código e conhece os critérios; então o prompt
 * perde o que ela sabe (os critérios) e mantém o que é NOVO desde o plano — o pedido do techlead, os achados, o resumo do dev e o
 * que a fase mexeu. Não vira só um apontamento ("leia triagem.json") porque ela não tem `Read`: teria de gastar as duas
 * observações do teto para ler um arquivo de poucas linhas, que é o defeito que o item 9 tirou.
 */
function aberturaInlineDaTriagem(pasta, { retomada = false, ferramentas = [], decisoesDoPlano = '', complementos = '' } = {}) {
  const atividade = lerJsonSeguro(join(pasta, 'atividade.json'))
  const triagem = lerJsonSeguro(join(pasta, 'triagem.json'))
  const achados = lerAchadosDaPasta(pasta)
  const citados = new Set(Array.isArray(triagem?.achados) ? triagem.achados : [])
  const doDisco = achados.filter((a) => citados.has(a.id) || (a.nivel === 'bloqueia' && !a.destino))
  const textoDaTriagem = triagem
    ? `${triagem.id ?? 't-?'} · fase ${triagem.fase ?? '(nenhuma)'} · bloqueia: ${triagem.bloqueia ? 'sim' : 'não'} · achados citados: ${[...citados].join(', ') || 'nenhum'}\nmotivo: ${cortarTexto(triagem.motivo, 1800)}`
    : '(não encontrei triagem.json na pasta — confira com estado_da_atividade)'
  const faltantes = [...citados].filter((id) => !achados.some((a) => a.id === id))
  const itensDeAchado = doDisco.map((a) => linhaDeAchado(a, citados.has(a.id) ? (a.nivel === 'bloqueia' && !a.destino ? 'citado; bloqueia sem destino' : 'citado') : 'bloqueia sem destino'))
  const textoDosAchados = (itensDeAchado.length ? listarComLimite(itensDeAchado, 4000, 'achados') : '(nenhum achado citado nem bloqueio aberto)') +
    (faltantes.length ? `\n(citados e não encontrados em fases/achados.jsonl: ${faltantes.join(', ')})` : '')
  const criterios = criteriosDaPasta(pasta, atividade)
  // Avaliação de 30/10 (triagem): a sessão NOVA (contexto passou do teto, 4 de 6 atividades) nascia só com triagem.json, fases e
  // critérios — sem o discovery do plano nem as decisões em vigor, e decidiu errado em 3 (git reset --hard, "o Web não mudou").
  const memoriaDoPlano = retomada
    ? []
    : [
        { titulo: 'Discovery do plano (historico.md: o que o plano mediu — as seções de discovery/evidência, as mais recentes por último)', texto: discoveryDoPlanoNaPasta(pasta) },
        { titulo: 'Decisões em vigor (spec.json, o gate do plano e o que o Jean escreveu nos cartões)', texto: decisoesEmVigorNaPasta(pasta, { decisoesDoPlano, complementos }) }
      ]
  return comporComTeto({
    abertura: `${retomada
      ? 'Você é a Arquiteta, agora no momento da TRIAGEM — a MESMA conversa do plano: você já conhece o código que leu e o que decidiu. ' +
        'O contrato e as ferramentas são os da triagem. O techlead pediu uma decisão e está parado esperando. Comece por `estado_da_atividade`. ' +
        'A ponte já leu da pasta da atividade o que é novo desde o plano (abaixo); responda com `responder_triagem`.'
      : 'Você é a Arquiteta, no momento da TRIAGEM. Sessão nova: o techlead pediu uma decisão e está parado esperando. Comece por `estado_da_atividade`. ' +
        'A ponte já leu da pasta da atividade o que você precisa (abaixo), inclusive o discovery do plano e as decisões em vigor; responda com `responder_triagem`.'
    } ${FRASE_ANTES_DE_PERGUNTAR_NA_TRIAGEM}`,
    secoes: [
      { titulo: 'triagem.json (o pedido do techlead, ainda sem resposta)', texto: textoDaTriagem },
      { titulo: 'fases/achados.jsonl: os achados citados e os que bloqueiam sem destino', texto: textoDosAchados },
      { titulo: 'plano.json / atividade.json: as fases em jogo', texto: secaoDasFasesDaTriagem(pasta, fasesDaPasta(pasta, atividade), triagem) },
      ...memoriaDoPlano,
      ...(retomada ? [] : [{ titulo: 'spec.json: os critérios', texto: criterios.length ? listarComLimite(criterios, 1800, 'critérios') : '(sem critérios gravados)' }])
    ],
    fecho: comFerramentas(FRASE_DO_TETO, 'arquiteta', 'triagem', ferramentas)
  })
}

/** Avaliação de 30/10 (triagem, item c): a linha fixa da abertura — 3 perguntas ao Jean em 5 min sobre o que a regra já respondia (A1). */
const FRASE_ANTES_DE_PERGUNTAR_NA_TRIAGEM =
  'Antes de `perguntar_ao_jean`, diga no cartão o que conferiu (`observar_projeto`, `estado_da_atividade`, o que está no ar) — pergunta sem conferência é o que a avaliação de 30/10 mais puniu.'
/** Os tetos das duas seções de memória do plano na abertura da triagem (avaliação de 30/10). */
const TETO_DISCOVERY_NA_TRIAGEM = 2500
const TETO_DECISOES_NA_TRIAGEM = 1200

/**
 * As seções de discovery/evidência/decisão do `historico.md` (as que `registrar_atividade` grava como `## <seção> (HH:MM)`), do FIM para o
 * começo até `teto` caracteres — o recente manda; a mais antiga que não coube é cortada pelo INÍCIO. Pura, exportada para o teste.
 */
export function discoveryDoHistorico(texto, teto = TETO_DISCOVERY_NA_TRIAGEM) {
  const secoes = String(texto ?? '')
    .replace(/\r\n/g, '\n')
    .split(/\n(?=## )/)
    .filter((s) => /^## [^\n]*(discovery|descobert|evid[êe]ncia|decis)/i.test(s) && !/^## História da atividade/i.test(s))
    .map((s) => s.trim())
  if (!secoes.length) return '(o historico.md não tem seção de discovery nem de decisão — o plano não registrou o que mediu)'
  const escolhidas = []
  let usado = 0
  for (let i = secoes.length - 1; i >= 0; i--) {
    const s = secoes[i]
    if (usado + s.length + 2 <= teto) {
      escolhidas.unshift(s)
      usado += s.length + 2
      continue
    }
    const sobra = teto - usado - 2
    if (sobra > 200) escolhidas.unshift(`…(cortado no início; ${s.length - sobra} caracteres a menos — a seção inteira está no historico.md)\n${s.slice(s.length - sobra)}`)
    else if (i < secoes.length - 1) escolhidas.unshift(`(…e mais ${i + 1} seção(ões) anterior(es) no historico.md)`)
    break
  }
  return escolhidas.join('\n\n')
}
function discoveryDoPlanoNaPasta(pasta) {
  return discoveryDoHistorico(lerTextoSeguro(join(pasta, 'historico.md')))
}

/**
 * As decisões em vigor: as da SPEC (`spec.json`: `spec.decisoes`), as do gate do plano (`aprovar_plano.decisoes`, lidas do jsonl por
 * `decisoesDoPlanoNoJsonl`) e os complementos do Jean nos cartões (`blocoDosComplementosDoJean`). Teto 1200. Pura, exportada para o teste.
 */
export function decisoesEmVigor({ spec = null, decisoesDoPlano = '', complementos = '' } = {}, teto = TETO_DECISOES_NA_TRIAGEM) {
  const itens = []
  const daSpec = Array.isArray(spec?.spec?.decisoes) ? spec.spec.decisoes : Array.isArray(spec?.decisoes) ? spec.decisoes : []
  for (const d of daSpec) if (String(d ?? '').trim()) itens.push(`- (SPEC) ${emUmaLinha(d, 300)}`)
  if (String(decisoesDoPlano ?? '').trim()) itens.push(`- (plano, aprovar_plano) ${emUmaLinha(decisoesDoPlano, 500)}`)
  for (const linha of String(complementos ?? '').split('\n')) if (linha.trim()) itens.push(linha.trim().startsWith('-') ? linha.trim() : `- ${linha.trim()}`)
  if (!itens.length) return '(nenhuma decisão registrada: SPEC sem "decidi sozinha", plano sem decisões, nenhum complemento do Jean)'
  return listarComLimite(itens, teto, 'decisões')
}
function decisoesEmVigorNaPasta(pasta, extras) {
  return decisoesEmVigor({ spec: lerJsonSeguro(join(pasta, 'spec.json')), ...extras })
}

/** O `decisoes` da ÚLTIMA pergunta `gate-plano` desta atividade no jsonl (o `aprovar_plano` o manda no cartão; `desde` corta as atividades anteriores). Pura. */
export function decisoesDoPlanoNoJsonl(eventos, desde = '') {
  let ultima = ''
  for (const e of Array.isArray(eventos) ? eventos : []) {
    if (e?.event !== 'pergunta' || e.tipo !== 'gate-plano') continue
    if (desde && String(e.em ?? '') < desde) continue
    if (typeof e.decisoes === 'string' && e.decisoes.trim()) ultima = e.decisoes.trim()
  }
  return ultima
}

/** O último bloco do REVIEW.md (o review final), entre os marcadores que `registrarReview` grava; até `max` caracteres. */
function ultimoReviewFinal(pasta, max) {
  const texto = lerTextoSeguro(join(pasta, 'REVIEW.md'))
  const abre = '<!-- review-final -->'
  const i = texto.lastIndexOf(abre)
  if (i === -1) return null
  const corpo = texto.slice(i + abre.length)
  const f = corpo.indexOf('<!-- /review-final -->')
  const bloco = (f === -1 ? corpo : corpo.slice(0, f)).trim()
  return bloco.length <= max ? bloco : `${bloco.slice(0, max - 1).trimEnd()}…\n(cortado: o review final tem ${bloco.length} caracteres; REVIEW.md está inteiro na pasta)`
}

/** O resumo de `qa.json`: veredito, rodada, cada critério com o resultado (e o que a QA viu, se falhou) e as notas. */
function resumoDaQa(pasta) {
  const qa = lerJsonSeguro(join(pasta, 'qa.json'))
  if (lerJsonSeguro(join(pasta, 'atividade.json'))?.encerradaSemCodigo) return '(QA dispensada: a atividade foi encerrada sem código; os critérios ficam não provados porque ela parou antes do código)'
  if (!qa) return '(qa.json não existe: a QA não rodou nesta atividade)'
  const criterios = (Array.isArray(qa.criterios) ? qa.criterios : []).map(
    (c) => `- ${c.id}: ${c.resultado}${c.resultado === 'falhou' ? ` — viu: ${emUmaLinha(c.oQueVi, 200)}; esperava: ${emUmaLinha(c.esperava, 160)}` : ''}${c.resultado === 'nao-testavel-aqui' ? ` — ${emUmaLinha(c.porque, 200)}` : ''}`
  )
  const notas = (Array.isArray(qa.notas) ? qa.notas : []).map((n) => `- nota [${n.nivel}] ${emUmaLinha(n.oQue, 200)} — ${emUmaLinha(n.onde, 120)}`)
  // BO: reprovado que chega ao fechamento é o que não tinha fase de código para corrigir (ou o teto de rodadas) — a decisão é dela.
  const reprovado =
    qa.veredito === 'reprovado'
      ? '\n⚠ A QA REPROVOU e a correção não voltou ao techlead: o critério que falhou não tem fase de código que o atenda (falha de ambiente ou de dado), ou as rodadas acabaram. Decida antes de concluir: fase de ambiente (acrescentar_fase tipo ambiente), fase de código com "repositorio", ou perguntar_ao_jean (ex.: criar a massa de teste que falta).'
      : ''
  return `rodada ${qa.rodada}, veredito: ${qa.veredito}${reprovado}\n${listarComLimite([...criterios, ...notas], 1600, 'itens')}`
}

/**
 * FLUXO-V3 (30/10): o prompt de abertura da Arquiteta na REVISÃO do código — antes da publicação. O que ela precisa: as fases (as de
 * código ok, a de ambiente pendente), os critérios, o diff somado, os achados abertos da fila e, na retomada depois de uma pergunta,
 * o review que já saiu. Nada de QA (ela ainda não rodou) nem de pendências/consolidação (são do fechamento).
 */
function aberturaInlineDaRevisao(pasta, { retomada = false, ferramentas = [] } = {}) {
  const atividade = lerJsonSeguro(join(pasta, 'atividade.json'))
  const fases = fasesDaPasta(pasta, atividade)
  const criterios = criteriosDaPasta(pasta, atividade)
  const review = ultimoReviewFinal(pasta, 4000)
  const abertos = lerAchadosDaPasta(pasta).filter((a) => !a.destino)
  const stat = statAgregado(pasta)
  const ambiente = fases.filter((f) => f.tipo === 'ambiente' && f.estado !== 'ok').map((f) => `${f.numero} («${f.nome}»)`)
  const passos =
    'O que fazer, nesta ordem: (1) `revisar_mudanca` com `tipo: "final"` — um só, em Opus; (2) cada [bloqueia]/[corrige] no escopo vira fase de correção com `acrescentar_fase` (origem review; a atividade NÃO volta ao techlead ainda), o que está fora do escopo vai em `registrar_pendencias`; (3) `liberar_publicacao` — a bola volta ao techlead para as correções e a fase de ambiente, e a QA prova o build final. Não há segundo review: a correção é conferida no fechamento com `conferir_correcao`.'
  return comporComTeto({
    abertura: retomada
      ? `Você é a Arquiteta, agora no momento da REVISÃO do código — a MESMA conversa do plano: você já conhece o código que leu e o que decidiu. As fases de código terminaram e a publicação (fase ${ambiente.join(', ') || 'de ambiente'}) ainda NÃO aconteceu: o review final é agora, antes de publicar. Comece por \`estado_da_atividade\`. ${passos}`
      : `Você é a Arquiteta, no momento da REVISÃO do código. Sessão nova: as fases de código terminaram e a publicação (fase ${ambiente.join(', ') || 'de ambiente'}) ainda NÃO aconteceu: o review final é agora, antes de publicar. Comece por \`estado_da_atividade\`. A ponte já leu da pasta da atividade o que você precisa (abaixo). ${passos}`,
    secoes: [
      {
        titulo: retomada ? 'plano.json / atividade.json: o status das fases' : 'plano.json / atividade.json e spec.json: o status das fases e os critérios',
        texto: `${fases.length ? listarComLimite(fases.map(cabecalhoDaFase), 1800, 'fases') : '(sem fases gravadas)'}${retomada ? '' : `\n\nCritérios:\n${criterios.length ? listarComLimite(criterios, 1500, 'critérios') : '(sem critérios gravados)'}`}`
      },
      ...(review ? [{ titulo: 'REVIEW.md: o review final que já saiu nesta revisão', texto: review }] : []),
      { titulo: 'fases/achados.jsonl: os achados abertos (sem destino)', texto: abertos.length ? listarComLimite(abertos.map((a) => linhaDeAchado(a)), 1500, 'achados') : 'nenhum' },
      {
        titulo: 'fases/fase-N.diff: o que a atividade mudou (a ponte somou, sem rodar git)',
        texto: stat ? `${stat.arquivos} arquivo(s), +${stat.mais} -${stat.menos}\n${listarComLimite(stat.linhas, 2200, 'arquivos')}` : '(sem snapshots fase-N.diff em fases/)'
      }
    ],
    fecho: comFerramentas(FRASE_DO_TETO, 'arquiteta', 'revisao', ferramentas)
  })
}

/** O prompt de abertura da Arquiteta no FECHAMENTO, com o material inline (item 9). `retomada`: ver `aberturaInlineDaTriagem` (item 8) — sem os critérios, que ela conhece do plano. */
function aberturaInlineDoFechamento(pasta, { retomada = false, ferramentas = [] } = {}) {
  const atividade = lerJsonSeguro(join(pasta, 'atividade.json'))
  const fases = fasesDaPasta(pasta, atividade)
  const criterios = criteriosDaPasta(pasta, atividade)
  const review = ultimoReviewFinal(pasta, 4000)
  // FLUXO-V3: com o review feito na revisão (antes da publicação), o fechamento é enxuto — conferir, pendências, consolidar, concluir.
  const reviewNaRevisao = !!atividade?.revisaoDoCodigo?.liberadaEm
  // 16/11 (rodada 7 da REIN): atividade encerrada sem código pela triagem — não há diff, QA nem merge; o fechamento só conclui, com o resultado honesto.
  const semCodigo = atividade?.encerradaSemCodigo
  const oQueFazer = semCodigo
    ? `Esta atividade foi ENCERRADA SEM CÓDIGO pela triagem ${semCodigo.triagem} (decisão do Jean): ${emUmaLinha(semCodigo.motivo, 400)} Evidência: ${emUmaLinha(semCodigo.evidencia, 400)} As fases ${(semCodigo.fases ?? []).join(', ')} foram dispensadas, a QA NÃO roda (os critérios ficam "não provados: a atividade parou antes do código") e não há commit, review final nem merge. Não rode revisar_mudanca e não acrescente fase. Registre o que ficou (registrar_pendencias, se não estiver em pendencias.json) e conclua com concluir_atividade: "resultado" honesto ("parou na prova: …"), "consolidacao" dizendo que não havia o que commitar, e "nao_confirmado" com os critérios não provados.`
    : reviewNaRevisao
      ? 'O review final JÁ FOI FEITO na revisão, antes da publicação: aqui é o fechamento ENXUTO — conferir (conferir_correcao se houve correção; o veredito da QA contra os achados), pendências em lote, consolidar e concluir (com `para_documentar`: a .IA é do documentador de fundo, depois do merge). Não rode revisar_mudanca de novo.'
      : 'O review final, a consolidação, a documentação e a conclusão são seus.'
  const pendencias = lerJsonSeguro(join(pasta, 'pendencias.json'))?.pendencias
  const itensDePendencia = (Array.isArray(pendencias) ? pendencias : []).map(
    (p) => `- ${p.id} [${p.nivel}] ${emUmaLinha(p.titulo, 160)} — motivo: ${emUmaLinha(p.motivo, 200)}${p.achados?.length ? ` — achados ${p.achados.join(', ')}` : ''}${p.subAtividade ? ` — sub-atividade ${p.subAtividade}` : ''}`
  )
  const abertos = lerAchadosDaPasta(pasta).filter((a) => !a.destino)
  const stat = statAgregado(pasta)
  const textoDePendencias =
    `pendencias.json:${itensDePendencia.length ? `\n${listarComLimite(itensDePendencia, 2500, 'pendências')}` : ' nenhuma registrada'}\n` +
    `achados abertos (fases/achados.jsonl, sem destino):${abertos.length ? `\n${listarComLimite(abertos.map((a) => linhaDeAchado(a)), 1500, 'achados')}` : ' nenhum'}`
  return comporComTeto({
    abertura: retomada
      ? 'Você é a Arquiteta, agora no momento do FECHAMENTO — a MESMA conversa do plano: você já conhece o código que leu e o que decidiu. ' +
        'O contrato e as ferramentas são os do fechamento. As fases terminaram. Comece por `estado_da_atividade`. ' +
        `A ponte já leu da pasta da atividade o que é novo desde o plano (abaixo). ${oQueFazer}`
      : 'Você é a Arquiteta, no momento do FECHAMENTO. Sessão nova: as fases terminaram. Comece por `estado_da_atividade`. ' +
        `A ponte já leu da pasta da atividade o que você precisa (abaixo). ${oQueFazer}`,
    secoes: [
      {
        titulo: retomada ? 'plano.json / atividade.json: o status das fases' : 'plano.json / atividade.json e spec.json: o status das fases e os critérios',
        texto: `${fases.length ? listarComLimite(fases.map(cabecalhoDaFase), 1800, 'fases') : '(sem fases gravadas)'}${retomada ? '' : `\n\nCritérios:\n${criterios.length ? listarComLimite(criterios, 1500, 'critérios') : '(sem critérios gravados)'}`}`
      },
      {
        titulo: reviewNaRevisao ? 'REVIEW.md: o review final (feito na revisão, antes da publicação — vale; não repita)' : 'REVIEW.md: o último review final',
        texto: review ?? (reviewNaRevisao ? '(REVIEW.md sem o bloco do review final — confira com estado_da_atividade)' : '(REVIEW.md ainda não tem review final — o review final é seu, com `revisar_mudanca`)')
      },
      { titulo: 'qa.json / QA.md: o resumo da QA', texto: resumoDaQa(pasta) },
      { titulo: 'pendencias.json e os achados abertos', texto: textoDePendencias },
      {
        titulo: 'fases/fase-N.diff: o que a atividade mudou (a ponte somou, sem rodar git)',
        texto: stat ? `${stat.arquivos} arquivo(s), +${stat.mais} -${stat.menos}\n${listarComLimite(stat.linhas, 2200, 'arquivos')}` : '(sem snapshots fase-N.diff em fases/)'
      }
    ],
    fecho: comFerramentas(FRASE_DO_TETO, 'arquiteta', 'fechamento', ferramentas)
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// Item 3 (PENDENCIAS-V2, 28/10): o prompt de abertura do PLANO traz o material inline, como o da triagem e o do fechamento.
//
// Por quê: na REIN de 27/10 ("versão no Sobre") a Arquiteta fez 13 `observar_projeto` no plano (15 min de Opus) com a SPEC, as
// perguntas da PO e o discovery dela já na pasta da atividade — o prompt antigo só mandava "leia SPEC.md e spec.json", e ela não
// tem `Read`: cada leitura era um observador. A ponte lê a pasta (barato: arquivo, sem modelo) e entrega.
// ---------------------------------------------------------------------------------------------------------------------

/** O resumo de `spec.json` para o plano: objetivo, critérios com `provaPor`, dentro/fora, decisões, perguntas da PO e a experiência (800). */
function textoDoSpecJson(spec) {
  if (!spec) return '(spec.json ainda não existe: sem PO a SPEC é sua, e vai em `registrar_atividade` + `aprovar_spec`)'
  const linhas = [`objetivo: ${emUmaLinha(spec.objetivo, 500)}`, `tipo ${spec.tipo ?? '?'} · porte ${spec.porte ?? '?'} · contrato ${spec.contrato?.muda ? `muda${spec.contrato.oQue ? ` (${emUmaLinha(spec.contrato.oQue, 200)})` : ''}` : 'não muda'}`]
  const lista = (titulo, itens, max) => itens.length && linhas.push(`${titulo}:\n${listarComLimite(itens, max, 'itens')}`)
  const criterios = (Array.isArray(spec.criterios) ? spec.criterios : []).filter((c) => c?.id).map((c) => `- ${c.id}${c.provaPor ? ` [${c.provaPor}]` : ''}: ${emUmaLinha(c.texto, 300)}`)
  lista('critérios (id [provaPor])', criterios, 1400)
  lista('dentro', (Array.isArray(spec.dentro) ? spec.dentro : []).map((x) => `- ${emUmaLinha(x, 200)}`), 500)
  lista('fora', (Array.isArray(spec.fora) ? spec.fora : []).map((x) => `- ${emUmaLinha(x, 200)}`), 400)
  lista('decisões da PO (decidiSozinha)', (Array.isArray(spec.decidiSozinha) ? spec.decidiSozinha : []).map((d) => `- ${emUmaLinha(d?.tema, 80)}: ${emUmaLinha(d?.decisao, 200)} (porque: ${emUmaLinha(d?.porque, 160)})`), 700)
  lista('perguntasParaArquiteta (cada uma se responde no plano)', (Array.isArray(spec.perguntasParaArquiteta) ? spec.perguntasParaArquiteta : []).map((p, i) => `${i + 1}. ${emUmaLinha(p, 400)}`), 1200)
  if (typeof spec.experiencia === 'string' && spec.experiencia.trim()) {
    linhas.push(`experiência (resumo; a seção inteira está no SPEC.md):\n${cortarTexto(spec.experiencia, 800)}`)
  }
  return linhas.join('\n')
}

/**
 * As seções "Discovery" que a PO registrou, do `SPEC.md` e do `historico.md`: cada bloco de título (## a ####) que fala em
 * discovery, descoberta ou evidência, até o próximo título do mesmo nível ou acima. Até `max` caracteres no total.
 */
export function discoveryDaPo(pasta, max = 2000) {
  const blocos = []
  for (const arquivo of ['SPEC.md', 'historico.md']) {
    const linhas = lerTextoSeguro(join(pasta, arquivo)).split(/\r?\n/)
    for (let i = 0; i < linhas.length; i++) {
      const t = /^(#{2,4})\s+(.*)$/.exec(linhas[i])
      if (!t || !/discovery|descoberta|evid[eê]ncia/i.test(t[2])) continue
      let fim = i + 1
      while (fim < linhas.length) {
        const n = /^(#{2,4})\s/.exec(linhas[fim])
        if (n && n[1].length <= t[1].length) break
        fim++
      }
      blocos.push(`${linhas.slice(i, fim).join('\n').trim()}\n(de ${arquivo})`)
    }
  }
  return blocos.length ? cortarTexto(blocos.join('\n\n'), max) : null
}

/** Os títulos de um índice grande: os cabeçalhos e os itens de lista que são link, uma linha cada (até 120 caracteres). */
function soOsTitulos(texto) {
  return String(texto ?? '')
    .split(/\r?\n/)
    .filter((l) => /^\s{0,3}(#{1,4}\s|[-*]\s+\[)/.test(l))
    .map((l) => cortarTexto(l.trim(), 120))
    .join('\n')
}

/** O índice da `.IA` de cada repositório (`docs/.IA/README.md` ou `.IA/README.md`): inteiro até `max`; passando, só os títulos. */
export function indicesDaIa(repositorios, max = 1500) {
  const saida = []
  for (const r of Array.isArray(repositorios) ? repositorios : []) {
    if (!r?.pasta) continue
    for (const rel of [join('docs', '.IA', 'README.md'), join('.IA', 'README.md')]) {
      const texto = lerTextoSeguro(join(r.pasta, rel)).trim()
      if (!texto) continue
      const aviso = `\n(só os títulos: o índice tem ${texto.length} caracteres)`
      const corpo = texto.length <= max ? texto : `${cortarTexto(soOsTitulos(texto) || texto, max - aviso.length)}${aviso}`
      saida.push({ titulo: `Índice da .IA — ${r.nome ?? 'projeto'} (${rel.replace(/\\/g, '/')})`, texto: corpo })
      break
    }
  }
  return saida
}

/**
 * O prompt de abertura da Arquiteta no PLANO quando a sessão é NOVA (item 3): o pedido do Jean, o `spec.json`, o discovery da PO e o
 * índice da `.IA` de cada repositório, dentro dos 12 mil de `comporComTeto`. O pedido entra como SEÇÃO (cortada em 3.500) e não na
 * abertura, que nunca é cortada: um pedido de dezenas de KB estouraria o teto.
 */
/** O maior pedido que a Nova atividade aceita (mikoshi-web, `LIMITE_PEDIDO`). Acima disso só chega por relançamento, e aí o corte protege o prompt. */
const TETO_DO_PEDIDO_NO_PLANO = 20_000

function aberturaInlineDoPlano(pasta, { pedido = '', comPo = true, repositorios = [], ferramentas = [] } = {}) {
  const spec = lerJsonSeguro(join(pasta, 'spec.json'))
  const discovery = discoveryDaPo(pasta, 2000)
  const semPo = ' Nesta atividade não há PO: a SPEC também é sua (se a atividade ainda não existir, abra com `iniciar_atividade`; o ok da SPEC vai em `aprovar_spec`).'
  const pedidoLiteral = String(pedido ?? '').trim()
  return comporComTeto({
    abertura:
      'Você é a Arquiteta, no momento do PLANO. Sessão nova. Comece por `estado_da_atividade`. ' +
      'A ponte já leu da pasta da atividade o que você precisa (abaixo): a SPEC aprovada é o escopo.' +
      // O "como" é da Arquiteta (G29 item 14): a PO decide o produto e deixa as perguntas dela em `perguntasParaArquiteta`.
      `${comPo ? ' A PO decidiu o produto; o como é seu.' : semPo} ` +
      'Se `spec.json` tiver `perguntasParaArquiteta`, responda cada uma no plano (na instrução da fase que a resolve ou em `decisoes` do gate).',
    secoes: [
      ...(pedidoLiteral ? [{ titulo: 'O pedido do Jean, como ele escreveu', texto: `> ${cortarTexto(pedidoLiteral, TETO_DO_PEDIDO_NO_PLANO).replace(/\n/g, '\n> ')}` }] : []),
      { titulo: 'spec.json: o que a PO fechou', texto: textoDoSpecJson(spec) },
      { titulo: 'Discovery que a PO registrou (SPEC.md / historico.md)', texto: discovery ?? '(a PO não registrou seção de discovery)' },
      ...indicesDaIa(repositorios, 1500)
    ],
    // Sem PO o discovery é todo dela e `observar_projeto` não tem teto (ver `tetoDeObservacoes`).
    fecho: comFerramentas(comPo ? FRASE_DO_TETO_NO_PLANO : 'Parta do que está acima; `observar_projeto` é o que você usa para o resto do discovery.', 'arquiteta', 'plano', ferramentas),
    observacoes: TETO_OBSERVACOES_NO_PLANO,
    // 04/11: o pedido do Jean chegava à Arquiteta cortado em 3.500 caracteres, sem aviso: o do Serviço tinha 7,6 mil e perdeu a segunda metade. Ele vai
    // inteiro; o que passa dos 3.500 aumenta o teto, para não tirar espaço da SPEC, do discovery e dos índices.
    teto: TETO_PROMPT_DE_ABERTURA + Math.max(0, Math.min(pedidoLiteral.length, TETO_DO_PEDIDO_NO_PLANO) - 3500)
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// Itens N e O da rodada 0 da REIN (PENDENCIAS-V2, 28/10): as aberturas do techlead e da QA trazem o CONTEÚDO inline.
//
// Medido em 28/10: as aberturas mandavam "leia `plano.json`/`spec.json`/`qa.json`/`REVIEW.md`" a papéis que não têm ferramenta de
// leitura — a QA bateu 3 vezes em `observar_projeto` (recusado) e o techlead gastou 6 observações lendo o plano e o REVIEW pelo
// observador (meta: 2). E a QA não recebeu o preview (nem a entrada de demonstração, nem o aviso de que o preview não alcança o
// Ctrl-e): raiz dos 45 min dela presa na ferramenta. A ponte lê a pasta (arquivo, sem modelo) e entrega, como o plano já fazia.
// ---------------------------------------------------------------------------------------------------------------------

/** As fases com o que o techlead precisa de cada uma: o vivo do `atividade.json` (estado, repositório, instrução) mais o `plano.json` (depende, teste, padrões, comoProvar). */
function fasesParaOTechlead(pasta, atividade) {
  const plano = lerJsonSeguro(join(pasta, 'plano.json'))
  const doPlano = new Map((Array.isArray(plano?.fases) ? plano.fases : []).map((f) => [f.numero, f]))
  const vivas = new Map((Array.isArray(atividade?.fases) ? atividade.fases : []).map((f) => [f.numero, f]))
  const numeros = [...new Set([...doPlano.keys(), ...vivas.keys()])].sort((a, b) => a - b)
  return numeros.map((n) => {
    const p = doPlano.get(n) ?? {}
    const v = vivas.get(n) ?? {}
    const lista = (x) => (Array.isArray(x) ? x : typeof x === 'string' && x.trim() ? x.split(/[,;]/).map((s) => s.trim()) : [])
    return {
      numero: n,
      nome: v.nome ?? p.nome ?? '',
      repositorio: v.repositorio ?? p.repositorio ?? null,
      estado: v.estado ?? 'pendente',
      tentativa: v.tentativa ?? 1,
      origem: v.origem ?? p.origem ?? 'plano',
      depende: lista(v.depende ?? p.depende),
      atende: lista(v.atende ?? p.atende),
      teste: v.teste ?? p.teste ?? '',
      padroes: Array.isArray(p.padroes) ? p.padroes : Array.isArray(v.padroes) ? v.padroes : [],
      instrucao: v.instrucao ?? '',
      comoProvar: p.comoProvar ?? v.comoProvar ?? '',
      // 17/11 (22:10, REIN, merge na homolog): o que diz se a fase tem teste a decidir (ver `fasesSemTesteADecidir`).
      tipo: v.tipo ?? p.tipo ?? null,
      documentacao: !!(v.documentacao ?? p.documentacao),
      so_comentario: !!(v.so_comentario ?? p.so_comentario),
      medicao: !!(v.medicao ?? p.medicao)
    }
  })
}
const linhaDaFaseDoPlano = (f) =>
  `Fase ${f.numero} «${f.nome}»${f.repositorio ? ` [${f.repositorio}]` : ''} — ${f.estado}${f.origem !== 'plano' ? `, origem ${f.origem}` : ''}; depende: ${f.depende.length ? f.depende.join(', ') : 'nada'}; ` +
  `atende: ${f.atende.length ? f.atende.join(', ') : 'nenhum critério'}; teste: ${emUmaLinha(f.teste, 220) || '(sem teste)'}${f.padroes.length ? `; padrões: ${emUmaLinha(f.padroes.join(' · '), 240)}` : ''}`

/** Os achados `[bloqueia]`/`[corrige]` do último review final (as linhas do REVIEW.md) e os da fila (`achados.jsonl`, origem review, sem destino). */
function achadosDoReviewParaOTechlead(pasta) {
  const linhas = []
  const review = ultimoReviewFinal(pasta, 20000) ?? ''
  for (const l of review.split('\n')) if (/^\s*[-*]\s*\[(bloqueia|corrige)\]/i.test(l)) linhas.push(emUmaLinha(l.trim(), 400))
  for (const a of lerAchadosDaPasta(pasta)) {
    if (a.origem === 'review' && (a.nivel === 'bloqueia' || a.nivel === 'corrige') && !a.destino) linhas.push(linhaDeAchado(a))
  }
  return linhas
}

/** O que a QA viu e esperava em cada critério que falhou (do `qa.json`), para o techlead corrigir sem reler o arquivo. */
function falhasDaQaParaOTechlead(pasta) {
  const qa = lerJsonSeguro(join(pasta, 'qa.json'))
  if (!qa) return []
  const falhas = (Array.isArray(qa.criterios) ? qa.criterios : []).filter((c) => c.resultado === 'falhou')
  return falhas.map((c) => `- ${c.id} falhou${c.como ? ` (como: ${emUmaLinha(c.como, 160)})` : ''} — viu: ${emUmaLinha(c.oQueVi, 300)}; esperava: ${emUmaLinha(c.esperava, 200)}`)
}

/**
 * O prompt de abertura do TECHLEAD com o material inline (item N). `sessao`: `nova` (sessão fresca), `fork` (cópia da sessão da
 * Arquiteta do plano, item 8) ou `retomada` (a volta à própria sessão depois da QA, do review ou de outra mudança); `origem` diz de
 * onde vem a volta (`qa`, `review`, `outra`). Primeira perna: o plano resumido (fases com número, nome, repositório, depende, atende,
 * teste e padrões em uma linha; grupos paralelos; `qa.exigida`; escopo de teste) e os critérios da SPEC em uma linha cada. Volta: o
 * status das fases, as fases de correção abertas com o motivo (origem qa/review/triagem) e, se houver, os achados `[bloqueia]`/
 * `[corrige]` do REVIEW.md e as falhas do `qa.json`. Teto de 12 mil (`comporComTeto`). Sem "leia plano.json": ele não tem `Read`.
 */
/**
 * 17/11 (22:10, REIN, merge na homolog): a abertura do techlead dizia "em CADA fase, primeiro `decidir_teste`", e ele o chamou nas duas
 * fases de medição (recusado: "não tem teste a decidir"); na atividade anterior, na de documentação. A mesma regra de
 * `faseExigeTesteDecidido` (ferramentas-techlead.ts): ambiente, documentação, só comentário e medição não têm teste a decidir.
 * Devolve a frase do começo já com as fases abertas que ficam fora do `decidir_teste`. Pura. Exportada para o lab.
 */
export function comecoDoTechlead(fases) {
  const abertas = (Array.isArray(fases) ? fases : []).filter((f) => f.estado !== 'ok')
  const semTeste = abertas.filter((f) => f.tipo === 'ambiente' || f.documentacao || f.so_comentario || f.medicao).map((f) => f.numero)
  if (!semTeste.length) return 'Comece por `estado_da_atividade`. Em CADA fase, primeiro `decidir_teste` e depois `executar_fase` (sem o teste decidido, `executar_fase` é recusada).'
  if (semTeste.length === abertas.length) {
    return 'Comece por `estado_da_atividade`. Nenhuma fase aberta deste plano tem teste a decidir (são de documentação, só comentário, medição ou ambiente): NÃO chame `decidir_teste`, vá direto ao `executar_fase` de cada uma.'
  }
  return (
    'Comece por `estado_da_atividade`. Em cada fase de código, primeiro `decidir_teste` e depois `executar_fase` (sem o teste decidido, `executar_fase` é recusada). ' +
    `${semTeste.length === 1 ? `A fase ${semTeste[0]} NÃO tem` : `As fases ${semTeste.join(', ')} NÃO têm`} teste a decidir (documentação, só comentário, medição ou ambiente): nela${semTeste.length === 1 ? '' : 's'}, vá direto ao \`executar_fase\`.`
  )
}

function aberturaInlineDoTechlead(pasta, { sessao = 'nova', origem = 'outra', ferramentas = [] } = {}) {
  const atividade = lerJsonSeguro(join(pasta, 'atividade.json'))
  const plano = lerJsonSeguro(join(pasta, 'plano.json'))
  const fases = fasesParaOTechlead(pasta, atividade)
  const comecar = comecoDoTechlead(fases)
  const volta = sessao === 'retomada'
  // 14/11: a rodada extra que o Jean liberou com condição volta ao techlead (não à QA) — a abertura diz a condição antes de tudo.
  const condicaoDaExtra = atividade?.qa?.extraLiberada && atividade?.qa?.condicaoDaExtra ? String(atividade.qa.condicaoDaExtra) : ''
  const motivoDaVolta = condicaoDaExtra
    ? `O Jean liberou mais uma rodada de QA com uma condição: "${condicaoDaExtra.slice(0, 600)}". Cumpra a condição (ela pode pedir publicação, massa ou ajuste de ambiente) e entregue com \`entregar_para_qa\`, com a fumaça.`
    : origem === 'qa'
      ? atividade?.qa?.aClassificar
        ? `A QA reprovou ${(atividade.qa.aClassificar.criterios ?? []).map((c) => c.id).join(', ')} na rodada ${atividade.qa.aClassificar.rodada} e a atividade voltou para \`executando\` SEM fase de correção: nada roda antes de \`classificar_reprovacao\`. Investigue a causa de cada falha (o qa.json, a prova em provas/, ler_diff_da_fase, consultar_ambiente) e classifique — só "codigo" abre fase; ambiente e massa você corrige sem fase; "criterio" vai à triagem.`
        : 'A QA reprovou a entrega e a atividade voltou para `executando`: as fases de correção com origem qa (abaixo), se houver, dizem o que falhou; sem elas, resolva o que impediu a prova e entregue de novo.'
      : origem === 'review'
        ? atividade?.revisaoDoCodigo?.liberadaEm
          ? 'A Arquiteta fez o review do código e LIBEROU a publicação: a atividade voltou para `executando`. Cumpra primeiro as fases de correção com origem review (abaixo, se houver), depois a fase de ambiente (a publicação: o build é um passo do plano de publicar_no_ambiente), e entregue com `entregar_para_qa` — a QA prova o build final.'
          : 'O review final da Arquiteta pediu correção e a atividade voltou para `executando`: as fases de correção com origem review (abaixo) e os achados do review dizem o quê.'
        : 'O estado mudou desde o seu último turno (abaixo, o que a ponte leu da pasta).'
  const correcoes = fases.filter((f) => f.estado !== 'ok' && f.origem !== 'plano' && f.origem !== 'ja-existia')
  // Numa sessão nova ou num fork que já encontra fases de correção (o relançamento depois da QA/do review), a abertura diz de onde vêm.
  const avisoDeCorrecoes = !volta && (atividade?.qa?.aClassificar || condicaoDaExtra)
    ? ` ${motivoDaVolta}`
    : !volta && correcoes.length ? ` ${origem === 'qa' || origem === 'review' ? motivoDaVolta : 'Há fase(s) de correção aberta(s) (abaixo): elas vêm antes do resto.'}` : ''
  const abertura =
    sessao === 'fork'
      ? `Você é o techlead desta atividade. Esta conversa nasceu de uma CÓPIA da sessão da Arquiteta que fez o plano: o que ela leu do projeto você já tem; ` +
        `o que ela decidiu está resumido abaixo (plano.json e spec.json). O papel agora é outro: o contrato acima é o seu, e as ferramentas de plano ficaram com ela. ` +
        `O plano está aprovado.${avisoDeCorrecoes} ${comecar} Siga o laço de fase.`
      : volta
        ? `Você volta à condução desta atividade — a MESMA conversa de antes: você já conhece o plano e o código das fases. ${motivoDaVolta} Siga o laço de fase de onde parou. ${comecar}`
        : `Você é o techlead desta atividade. Sessão nova: o plano está aprovado.${avisoDeCorrecoes} ${comecar} A ponte já leu da pasta da atividade o que você precisa (abaixo). Siga o laço de fase.`
  const secoes = []
  if (!volta) {
    secoes.push({ titulo: 'plano.json: as fases (número, nome, repositório, estado, depende, atende, teste, padrões)', texto: fases.length ? listarComLimite(fases.map(linhaDaFaseDoPlano), 5200, 'fases') : '(sem fases gravadas — confira com estado_da_atividade)' })
    const grupos = Array.isArray(plano?.paralelizavel) && plano.paralelizavel.length ? plano.paralelizavel : Array.isArray(atividade?.paralelizavel) ? atividade.paralelizavel : []
    const qa = plano?.qa ?? atividade?.qa ?? null
    secoes.push({
      titulo: 'plano.json: grupos paralelos, QA e escopo de teste',
      texto:
        `grupos que podem rodar juntos (executar_fases): ${grupos.length ? grupos.map((g) => `[${g.join(', ')}]`).join(', ') : 'nenhum — fases em série'}\n` +
        `qa.exigida: ${qa ? (qa.exigida ? 'sim' : `não${qa.motivo ? ` (${emUmaLinha(qa.motivo, 200)})` : ''}`) : '(plano sem o campo qa)'}${qa?.modelo ? ` · modelo da QA: ${qa.modelo}` : ''}\n` +
        `escopo de teste do plano: ${emUmaLinha(plano?.escopoDeTeste ?? atividade?.escopoDeTeste ?? '', 300) || '(não declarado)'}`
    })
    const criterios = criteriosDaPasta(pasta, atividade)
    secoes.push({ titulo: 'spec.json: os critérios (id [provaPor])', texto: criterios.length ? listarComLimite(criterios, 1800, 'critérios') : '(sem critérios gravados)' })
  } else {
    secoes.push({ titulo: 'plano.json / atividade.json: o status das fases', texto: fases.length ? listarComLimite(fases.map(cabecalhoDaFase), 1600, 'fases') : '(sem fases gravadas)' })
  }
  if (correcoes.length) {
    const itens = correcoes.map((f) => `${cabecalhoDaFase(f)}${f.repositorio ? ` [${f.repositorio}]` : ''}\n  motivo/instrução: ${emUmaLinha(f.instrucao, 500) || '(sem instrução gravada)'}\n  teste: ${emUmaLinha(f.teste, 200) || '(sem teste)'}`)
    secoes.push({ titulo: 'Fases de correção abertas (origem qa/review/triagem/techlead) e o motivo de cada uma', texto: listarComLimite(itens, 2600, 'fases') })
  }
  const doReview = achadosDoReviewParaOTechlead(pasta)
  if (doReview.length) secoes.push({ titulo: 'REVIEW.md / fases/achados.jsonl: os achados [bloqueia] e [corrige] do review final', texto: listarComLimite(doReview, 2200, 'achados') })
  const daQa = falhasDaQaParaOTechlead(pasta)
  if (daQa.length) secoes.push({ titulo: 'qa.json: o que a QA viu e esperava nos critérios que falharam', texto: listarComLimite(daQa, 1800, 'critérios') })
  return comporComTeto({
    abertura,
    secoes,
    fecho: comFerramentas(
      `Siga o laço de fase com o que está acima; \`observar_projeto\` é para o que o pacote de \`executar_fase\` não trouxer (meta: 2 por perna; teto de ${TETO_OBSERVACOES_DO_TECHLEAD} chamadas, mais 1 a cada fase que você fechar). ` +
        (fases.some((f) => f.tipo === 'ambiente' && f.estado !== 'ok') && !atividade?.revisaoDoCodigo
          ? 'Este plano tem fase de publicação: com as fases de CÓDIGO ok, chame `entregar_para_revisao` (o review vem antes de publicar; a fase de ambiente fica para depois da liberação). Depois da publicação, `entregar_para_qa`. Não termine o turno com texto.'
          : 'Com todas as fases ok, chame `entregar_para_qa` — não termine o turno com texto.'),
      'techlead',
      undefined,
      ferramentas
    ),
    observacoes: TETO_OBSERVACOES_DO_TECHLEAD
  })
}

/**
 * 20/11: `<endereço do preview>` no `comoProvar` é o único marcador que a plataforma resolve (o plano o aceita só em projeto com preview): ao
 * montar o prompt da QA troca pela `url` do `preview-ativo.json`. Sem preview de pé deixa o texto (o prompt já diz "sem preview de pé agora").
 * Gêmea de `resolverMarcadoresDoComoProvar` em `src/main/agentes/ferramentas-triagem.ts`.
 */
export function trocarEnderecoDoPreview(texto, url) {
  const u = typeof url === 'string' ? url.trim() : ''
  return u ? texto.replace(/<\s*endere[cç]o\s+do\s+preview\s*>/gi, u) : texto
}

/**
 * Os critérios com `provaPor` e, para cada fase que os atende, o `comoProvar` INTEIRO — é o roteiro da QA.
 *
 * Avaliação de 30/10 (QA): os critérios `provaPor: codigo` NÃO são listados um a um (21 de 36 critérios saíram "não testável aqui"
 * porque chegavam à QA): viram UMA linha-resumo no fim — a mesma frase que `estado_da_atividade` usa (Frente B) — e ficam fora do veredito.
 */
function criteriosComComoProvar(pasta, atividade, urlDoPreview = null) {
  const spec = lerJsonSeguro(join(pasta, 'spec.json'))
  const lista = Array.isArray(spec?.criterios) && spec.criterios.length ? spec.criterios : Array.isArray(atividade?.criterios) ? atividade.criterios : []
  const fases = fasesParaOTechlead(pasta, atividade)
  const validos = lista.filter((c) => c?.id)
  const deCodigo = validos.filter((c) => c.provaPor === 'codigo').map((c) => String(c.id))
  const linhas = validos
    .filter((c) => c.provaPor !== 'codigo')
    .map((c) => {
      const id = String(c.id).toUpperCase()
      const cabeca = `- ${c.id}${c.provaPor ? ` [${c.provaPor}]` : ''}: ${emUmaLinha(c.texto, 400)}`
      const delas = fases.filter((f) => f.atende.some((x) => String(x).trim().toUpperCase() === id))
      const como = delas.filter((f) => f.comoProvar?.trim()).map((f) => `  como provar (fase ${f.numero} «${f.nome}»): ${trocarEnderecoDoPreview(f.comoProvar.trim().replace(/\s*\n\s*/g, ' '), urlDoPreview)}`)
      return `${cabeca}\n${como.length ? como.join('\n') : '  (sem comoProvar no plano: diga isso no relato e não invente a rota)'}`
    })
  if (deCodigo.length) linhas.push(`- Critérios de código (${deCodigo.join(', ')}): ficam com o review e a conferência da publicação; não entram no seu veredito.`)
  return linhas
}

/** O que o plano avisou sobre o PREVIEW (as frases do `comoProvar` que o citam: o que ele não alcança, por onde entrar). */
function avisosDoPlanoSobreOPreview(pasta, atividade) {
  const frases = []
  for (const f of fasesParaOTechlead(pasta, atividade)) {
    if (!f.comoProvar) continue
    for (const frase of f.comoProvar.replace(/\s*\n\s*/g, ' ').split(/(?<=[.;!?])\s+/)) if (/preview/i.test(frase)) frases.push(`- (fase ${f.numero}) ${emUmaLinha(frase, 400)}`)
  }
  return frases
}

/**
 * 12/11: as provas de tela que deram certo nesta atividade (`provas/tela-*` com `resultado.json` ok), da mais nova, até 3 — os passos
 * de `passos.json` sem o login (a ficha já o faz), para a rodada seguinte copiar em vez de reescrever seletores. Seção vazia sem nenhuma.
 */
export function roteirosQueAndaram(pasta) {
  const provas = join(pasta, 'provas')
  let pastas = []
  try {
    pastas = readdirSync(provas).filter((d) => d.startsWith('tela-')).sort().reverse()
  } catch {
    return []
  }
  const roteiros = []
  for (const d of pastas) {
    if (roteiros.length >= 3) break
    const resultado = lerJsonSeguro(join(provas, d, 'resultado.json'))
    const passos = lerJsonSeguro(join(provas, d, 'passos.json'))?.passos
    if (resultado?.ok !== true || !Array.isArray(passos) || passos.length < 2) continue
    roteiros.push(`- provas/${d}: ${cortarTexto(JSON.stringify(passos), 900)}`)
  }
  return roteiros.length
    ? [{ titulo: 'Roteiros que ANDARAM nas rodadas anteriores (copie os seletores; o login a ficha já faz)', texto: roteiros.join('\n') }]
    : []
}

/** O `preview-ativo.json` da pasta da atividade (gravado por `subir_preview`: `url`, `entrada`, `login`, `subidoEm`, `repositorio`). `null` sem preview de pé. */
export function previewAtivoDaPasta(pasta) {
  const p = pasta ? lerJsonSeguro(join(pasta, 'preview-ativo.json')) : null
  return p && typeof p.url === 'string' && p.url.trim() ? p : null
}

/**
 * O prompt de abertura da QA com o material inline (item O): os critérios com `provaPor` e o `comoProvar` inteiro de cada fase que
 * os atende; a ficha de QA (hosts, logins por nome); a URL do preview se já está de pé (`preview-ativo.json`), com "entre por esta
 * URL, não pelo login da ficha"; o que o plano avisou sobre o preview; e, na rodada 2, o `qa.json` da rodada 1 e a última resposta
 * do Jean a uma pergunta da QA (para a sessão nova não repetir a pergunta). Sem "leia spec.json/plano.json/qa.json".
 */
function aberturaInlineDaQa(pasta, { ficha = null, respostaDoJean = null, dadosCriados = '', complementos = '', ferramentas = [] } = {}) {
  const atividade = lerJsonSeguro(join(pasta, 'atividade.json'))
  const preview = previewAtivoDaPasta(pasta)
  const criterios = criteriosComComoProvar(pasta, atividade, preview?.url ?? null)
  const avisos = avisosDoPlanoSobreOPreview(pasta, atividade)
  const qaAnterior = lerJsonSeguro(join(pasta, 'qa.json'))
  const listaDaRodadaParcial = listaDaRodadaParcialDaQa(qaAnterior, atividade?.qa?.falhasConhecidas)
  // `PreviewAtivo` (navegador.ts): `entrada` é a URL de demonstração COMPLETA (por onde se entra), `url` a raiz do preview.
  // 15/11 (ambiente por atividade): o ambiente é da plataforma e reinicia sozinho; `estado` ausente é o registro antigo (de pé).
  const montando = preview && (preview.estado === 'subindo' || preview.estado === 'reiniciando')
  const textoDoPreview = montando
    ? `O ambiente da atividade está ${preview.estado} agora (a plataforma o sobe e reinicia sozinha, a cada fase e na entrega). testar_na_tela, ver_tela e chamar_api no preview ESPERAM ele ficar de pé; a entrada, quando estiver, é ${preview.entrada || preview.url}.`
    : preview && preview.estado === 'caiu'
      ? `O ambiente da atividade CAIU${preview.motivo ? ` (${preview.motivo})` : ''}: chame subir_preview para levantá-lo antes de provar a tela.`
      : preview
    ? `De pé — entre por: ${preview.entrada || preview.url} (raiz do preview: ${preview.url})${preview.login ? ` — login "${preview.login}"` : ''}${preview.repositorio ? ` · repositório ${preview.repositorio}` : ''}${preview.subidoEm ? ` · subiu em ${preview.subidoEm}` : ''}.\n` +
      'No preview, entre por esta URL, não pelo login da ficha: o preview tem dados de demonstração e a entrada já vem aberta.'
    : 'Sem preview de pé agora. Critério de tela: prove nos hosts da ficha (abaixo) ou, se o projeto declara preview, suba com `subir_preview` e entre pela URL que ele devolver (não pelo login da ficha).'
  const secoes = [
    { titulo: 'spec.json + plano.json: os critérios (id [provaPor]) e como provar cada um', texto: criterios.length ? listarComLimite(criterios, 5200, 'critérios') : '(sem critérios gravados — confira com estado_da_atividade)' },
    { titulo: 'preview-ativo.json: o preview da atividade', texto: textoDoPreview },
    ...(avisos.length ? [{ titulo: 'O que o plano avisou sobre o preview (o que ele não alcança, por onde entrar)', texto: listarComLimite(avisos, 1200, 'avisos') }] : []),
    { titulo: 'navegador.json: a ficha de QA', texto: ficha ?? fichaDeQaParaOPrompt(null) },
    // F6 (FLUXO-V3): a rodada 2 re-prova SÓ o que falhou; o que passou herda a prova (a ferramenta copia). A lista sai do `criterios[].resultado`.
    ...(qaAnterior
      ? [{ titulo: `qa.json: a rodada anterior (${qaAnterior.rodada ?? '?'}) — prove de novo só o que falhou, e não repita o que passou`, texto: `${listaDaRodadaParcial.texto ? `${listaDaRodadaParcial.texto}\n` : ''}${resumoDaQa(pasta)}` }]
      : []),
    // 30/10 (REIN, quinta atividade): a rodada 1 criou a OS 17 e a rodada 2 criou a 1018. O dado que a rodada anterior declarou em `dados_criados` chega aqui.
    ...(dadosCriados ? [{ titulo: 'Dados criados pelas rodadas anteriores (qa.json → dados_criados)', texto: dadosCriados }] : []),
    // 12/11 (7.7b da REIN): a rodada 2 nasceu sem os passos da rodada 1 e chutou seletores ("Cliente novo" em vez de
    // `papel=button:Novo cliente`) — 3 falhas e ~3 min. Os roteiros que ANDARAM (prova ok) vêm prontos para copiar.
    ...(qaAnterior ? roteirosQueAndaram(pasta) : []),
    ...(respostaDoJean
      ? [{ titulo: 'A última resposta do Jean a uma pergunta da QA (não pergunte de novo)', texto: `pergunta: ${emUmaLinha(respostaDoJean.pergunta, 500)}\nresposta: ${cortarTexto(respostaDoJean.resposta, 1000)}` }]
      : []),
    // BP: o que o Jean escreveu nos cartões dos outros papéis (host, OS que serve, dado que falta) vale para a prova.
    ...(complementos ? [{ titulo: 'O que o Jean escreveu nos cartões desta atividade (vale para você: host, massa de teste, o que não usar)', texto: complementos }] : [])
  ]
  return comporComTeto({
    abertura:
      'Você é a QA desta atividade. Sessão nova. Comece por `estado_da_atividade`. A ponte já leu da pasta da atividade o que você precisa (abaixo). ' +
      (ferramentas.some((n) => /ler_tela_no_codigo$/.test(String(n)))
        ? 'Você prova pela interface: não leia o diff nem julgue o código; para achar seletor, rota, data-testid e o texto de um botão, use `ler_tela_no_codigo` (código lido não é prova).'
        : 'Você prova pela interface: não leia o código nem o diff.'),
    secoes,
    fecho: comFerramentas(
      listaDaRodadaParcial.aProvar.length
        ? `Rodada ${listaDaRodadaParcial.rodada}: prove SÓ ${listaDaRodadaParcial.aProvar.join(', ')} (${listaDaRodadaParcial.semProva ? 'falharam ou ficaram sem prova na rodada anterior' : 'falharam na rodada anterior'}) e entregue com \`entregar_veredito_qa\` apenas esses — os já provados herdam a prova da rodada anterior e não se reprovam; critério que falhou e não vier é recusado.${listaDaRodadaParcial.naoRefazer.length ? ` ${listaDaRodadaParcial.naoRefazer.join(', ')} também herdam (defeito já registrado): não os refaça.` : ''} Se faltou algo, diga em \`notas\`; não termine o turno com texto.`
        : 'Prove com o que está acima e entregue com `entregar_veredito_qa`, critério por critério, com a prova de cada um — se faltou algo, diga em `notas`; não termine o turno com texto.',
      'qa',
      undefined,
      ferramentas
    ),
    observacoes: 0
  })
}

/**
 * F6 (FLUXO-V3, quinta atividade da REIN: a rodada 2 re-provou tudo, 54 min): do `qa.json` REPROVADO da rodada anterior sai o que a
 * rodada nova prova (os `falhou`) e o que herda a prova sem reprova (`passou`, e `nao-testavel-aqui` com o mesmo motivo). `entregar_veredito_qa`
 * faz a herança de verdade; aqui só se diz à QA, com os ids, o que ela NÃO precisa repetir. Sem falha na anterior, `aProvar` é vazio e nada muda.
 */
export function listaDaRodadaParcialDaQa(qaAnterior, falhasConhecidas = {}) {
  const criterios = Array.isArray(qaAnterior?.criterios) ? qaAnterior.criterios.filter((c) => c?.id) : []
  const ids = (resultado) => criterios.filter((c) => c.resultado === resultado).map((c) => String(c.id))
  const falhou = ids('falhou')
  const naoProvado = ids('nao-provado')
  if (qaAnterior?.veredito !== 'reprovado' || (!falhou.length && !naoProvado.length)) return { texto: '', aProvar: [], rodada: null, semProva: false, naoRefazer: [] }
  const n = Number(qaAnterior.rodada) || 1
  // 21/12 (falha conhecida): o que o defeito já registrado como pendência reprovou NÃO se refaz, nem o "nao-provado" que só espera por ele
  // ("depende de Cx: …", também em cadeia). A mesma regra de `repartirRestoDaQa` (src/main/atividades.ts): este arquivo é solto e não a importa.
  const conhecidas = falhou.filter((id) => falhasConhecidas?.[id.toUpperCase()])
  const dependentes = new Set()
  const deps = (c) => {
    const m = /\bdepende\s+(?:d[eoa]s?\s+)?(C\d+(?:\s*(?:,|e|\+)\s*C\d+)*)\s*[:—-]\s*\S/i.exec(String(c.porque ?? ''))
    return m ? [...new Set([...m[1].matchAll(/C\d+/gi)].map((x) => x[0].toUpperCase()))] : []
  }
  const presas = new Set(conhecidas.map((id) => id.toUpperCase()))
  for (let mudou = true; mudou; ) {
    mudou = false
    for (const c of criterios.filter((x) => x.resultado === 'nao-provado')) {
      const id = String(c.id).toUpperCase()
      const d = deps(c)
      if (dependentes.has(id) || !d.length || !d.every((x) => presas.has(x) || dependentes.has(x))) continue
      dependentes.add(id)
      mudou = true
    }
  }
  const falhouAProvar = falhou.filter((id) => !presas.has(id.toUpperCase()))
  const semProvaAProvar = naoProvado.filter((id) => !dependentes.has(id.toUpperCase()))
  const aProvar = [...falhouAProvar, ...semProvaAProvar]
  const passaram = ids('passou')
  const semAlcance = ids('nao-testavel-aqui')
  const dosDependentes = naoProvado.filter((id) => dependentes.has(id.toUpperCase()))
  const partes = [
    falhouAProvar.length ? `${falhouAProvar.join(', ')} (falharam na rodada ${n})` : '',
    semProvaAProvar.length ? `${semProvaAProvar.join(', ')} (ficaram sem prova na rodada ${n})` : ''
  ].filter(Boolean)
  const linhas = [
    aProvar.length ? `A PROVAR nesta rodada (${n + 1}): ${partes.join('; ')}.` : `A PROVAR nesta rodada (${n + 1}): nada — só restam critérios com defeito já registrado.`,
    conhecidas.length
      ? `NÃO REFAÇA (defeito já registrado; vale o resultado da rodada ${n}): ${conhecidas.map((id) => `${id} (pendência ${falhasConhecidas[id.toUpperCase()].pendencia})`).join(', ')}${dosDependentes.length ? `; e os que dependem deles: ${dosDependentes.join(', ')}` : ''}.`
      : '',
    passaram.length ? `Já provados na rodada ${n} (herdam sem reprova — não os prove de novo): ${passaram.join(', ')}.` : '',
    semAlcance.length ? `Não testáveis na rodada ${n} (herdam o motivo): ${semAlcance.join(', ')}.` : ''
  ].filter(Boolean)
  return { texto: linhas.join('\n'), aProvar, rodada: n + 1, semProva: semProvaAProvar.length > 0, naoRefazer: [...conhecidas, ...dosDependentes] }
}

/**
 * O prompt do techlead quando a conversa vem de OUTRA sessão (item 8). `fork`: o techlead nasce de uma cópia da sessão da
 * Arquiteta do plano — ele leu o que ela leu, mas o papel agora é outro e o contrato do system prompt é o dele. `retomada`: ele volta
 * à própria sessão depois da QA reprovar ou do review pedir correção (a volta da triagem tem `promptDeVoltaDaTriagem`).
 * Item N: com a `pasta` o material vai inline (`aberturaInlineDoTechlead`); sem ela, o apontamento curto de antes (a reserva).
 */
export function promptDoTechleadEmOutraSessao(sessao, origem = 'outra', pasta = null, ferramentas = []) {
  if (pasta) return aberturaInlineDoTechlead(pasta, { sessao, origem, ferramentas })
  const comecar = 'Comece por `estado_da_atividade`. Em CADA fase, primeiro `decidir_teste` e depois `executar_fase` (sem o teste decidido, `executar_fase` é recusada).'
  if (sessao === 'fork') {
    return comFerramentas(
      `Você é o techlead desta atividade. Esta conversa nasceu de uma CÓPIA da sessão da Arquiteta que fez o plano: o que ela leu do projeto você já tem; ` +
        `o que ela decidiu está em \`plano.json\` e \`spec.json\`. O papel agora é outro: o contrato acima é o seu, e as ferramentas de plano ficaram com ela. ` +
        `O plano está aprovado. ${comecar} Siga o laço de fase.`,
      'techlead',
      undefined,
      ferramentas
    )
  }
  const motivo =
    origem === 'qa'
      ? 'A QA reprovou a entrega e a atividade voltou para `executando`. Se o estado_da_atividade mostrar REPROVAÇÃO A CLASSIFICAR, nada roda antes de `classificar_reprovacao` (a causa de cada falha, com a evidência); as fases de correção com `origem: qa` dizem o que já foi aberto.'
      : origem === 'review'
        ? 'O review final da Arquiteta pediu correção e a atividade voltou para `executando`: as fases de correção com `origem: review` dizem o quê.'
        : 'O estado mudou desde o seu último turno.'
  return comFerramentas(`Você volta à condução desta atividade — a MESMA conversa de antes: você já conhece o plano e o código das fases. ${motivo} Siga o laço de fase de onde parou. ${comecar}`, 'techlead', undefined, ferramentas)
}

/**
 * O que o agente lê ao abrir uma sessão NOVA. Curto de propósito: o contrato já diz como trabalhar; aqui só vai o que ler
 * na pasta da atividade e por onde começar (G29 §2.2, "passagem por arquivo, nunca por chat"). `pedido` é o texto do Jean
 * como ele escreveu — só a PO e a Arquiteta do plano o recebem (os outros agentes trabalham a partir da SPEC aprovada).
 *
 * Item 8: `sessao: 'retomada'` é a Arquiteta que volta pela sessão do plano num momento novo (triagem ou fechamento) — o prompt leva
 * só o que mudou desde então. `pasta` ausente = o apontamento curto de sempre (a reserva, sem ler o disco).
 * Item 3: o plano com `pasta` traz o material inline (`aberturaInlineDoPlano`); `repositorios` são os do projeto (`{ nome, pasta }`).
 */
export function promptDeAbertura(papel, momento, { pedido = '', comPo = true, pasta = null, sessao = 'nova', repositorios = [], origem = 'outra', fichaDeQa = null, respostaDoJean = null, dadosCriados = '', complementos = '', decisoesDoPlano = '', ferramentas = [] } = {}) {
  const pedidoLiteral = String(pedido ?? '').trim()
  const blocoDoPedido = pedidoLiteral ? `\n\nO pedido do Jean, como ele escreveu:\n\n> ${pedidoLiteral.replace(/\n/g, '\n> ')}` : ''
  const comecar = 'Comece por `estado_da_atividade`.'
  // Item D7: toda abertura termina com a lista das ferramentas da perna (`linhaDasFerramentasDaPerna`); sem lista, nada muda.
  const fechar = (texto) => comFerramentas(texto, papel, momento, ferramentas)
  if (papel === 'techlead' && (sessao === 'fork' || sessao === 'retomada')) return promptDoTechleadEmOutraSessao(sessao, origem, pasta, ferramentas)
  if (papel === 'po') {
    // Avaliação de 30/10 (PO): o molde da SPEC com os tetos por seção vai na abertura, não só na recusa (ver `moldeDaSpecParaAPo`).
    return fechar(
      `Você é a PO desta atividade. Sessão nova: o que vale está na pasta da atividade, não numa conversa anterior. ${comecar} ` +
        `Se já houver atividade, leia na pasta dela o \`SPEC.md\` e o \`spec.json\` (se existirem) antes de escrever qualquer coisa; ` +
        `se não houver, entenda o pedido e abra com \`iniciar_atividade\`.\n\n${moldeDaSpecParaAPo()}${blocoDoPedido}`
    )
  }
  if (papel === 'arquiteta' && momento === 'triagem') {
    // G.29 melhorias por agente, item 9: com a pasta da atividade o conteúdo vai inline (sem ela, o apontamento curto de antes).
    if (pasta) return aberturaInlineDaTriagem(pasta, { retomada: sessao === 'retomada', ferramentas, decisoesDoPlano, complementos })
    return fechar(
      `Você é a Arquiteta, no momento da TRIAGEM. Sessão nova: o techlead pediu uma decisão e está parado esperando. ${comecar} ` +
        'Leia na pasta da atividade `triagem.json` (o pedido do techlead, ainda sem `resposta`), `fases/achados.jsonl`, `spec.json` e `plano.json`, ' +
        'e responda com `responder_triagem`.'
    )
  }
  if (papel === 'arquiteta' && momento === 'revisao') {
    if (pasta) return aberturaInlineDaRevisao(pasta, { retomada: sessao === 'retomada', ferramentas })
    return fechar(
      `Você é a Arquiteta, no momento da REVISÃO do código, antes da publicação. ${sessao === 'retomada' ? 'É a mesma conversa do plano.' : 'Sessão nova.'} ${comecar} ` +
        'Leia na pasta da atividade `spec.json`, `plano.json` e `fases/achados.jsonl`. Faça o review final com `revisar_mudanca` (tipo final), abra as correções (acrescentar_fase, origem review) e libere a publicação com `liberar_publicacao`.'
    )
  }
  if (papel === 'arquiteta' && momento === 'fechamento') {
    if (pasta) return aberturaInlineDoFechamento(pasta, { retomada: sessao === 'retomada', ferramentas })
    return fechar(
      `Você é a Arquiteta, no momento do FECHAMENTO. Sessão nova: as fases terminaram. ${comecar} ` +
        'Leia na pasta da atividade `spec.json`, `plano.json`, `qa.json` e `QA.md` (se a QA rodou), `REVIEW.md` e `pendencias.json` (se existirem) ' +
        'e `fases/achados.jsonl`. O review final, a consolidação, a documentação e a conclusão são seus.'
    )
  }
  if (papel === 'arquiteta' && pasta && sessao === 'nova') return aberturaInlineDoPlano(pasta, { pedido, comPo, repositorios, ferramentas })
  if (papel === 'arquiteta') {
    const semPo = comPo
      ? ''
      : ' Nesta atividade não há PO: a SPEC também é sua (se a atividade ainda não existir, abra com `iniciar_atividade`; o ok da SPEC vai em `aprovar_spec`).'
    return fechar(
      `Você é a Arquiteta, no momento do PLANO. ${sessao === 'retomada' ? 'É a mesma conversa de antes, agora com o contrato do plano.' : 'Sessão nova.'} ${comecar} ` +
        'Leia na pasta da atividade `SPEC.md` e `spec.json` (a SPEC aprovada é o escopo) e, se já existirem, `PLAN.md` e `plano.json`. ' +
        // G.29 item 14: a PO deixa o "como" em `perguntasParaArquiteta`; cada item é respondido no plano, nunca ignorado.
        'Se `spec.json` tiver `perguntasParaArquiteta`, responda cada uma no plano (na instrução da fase que a resolve ou em `decisoes` do gate).' +
        `${semPo}${blocoDoPedido}`
    )
  }
  if (papel === 'techlead') {
    // Item N: com a pasta o plano, os critérios e (na volta) as correções/achados/falhas vão inline; sem ela, o apontamento curto (a reserva).
    if (pasta) return aberturaInlineDoTechlead(pasta, { sessao: 'nova', origem, ferramentas })
    return fechar(
      `Você é o techlead desta atividade. Sessão nova: o plano está aprovado. ${comecar} ` +
        'Em CADA fase, primeiro `decidir_teste` e depois `executar_fase` (sem o teste decidido, `executar_fase` é recusada). ' +
        '`estado_da_atividade` mostra as fases (plano.json) e os critérios (spec.json); se a QA reprovou, as fases de correção com `origem: qa` dizem o que falhou; ' +
        'se o review final pediu correção, as com `origem: review`. Siga o laço de fase.'
    )
  }
  if (papel === 'qa') {
    // Item O: com a pasta os critérios com o comoProvar, a ficha, o preview e a rodada anterior vão inline; sem ela, o apontamento curto.
    if (pasta) return aberturaInlineDaQa(pasta, { ficha: fichaDeQa, respostaDoJean, dadosCriados, complementos, ferramentas })
    return fechar(
      `Você é a QA desta atividade. Sessão nova. ${comecar} ` +
        '`estado_da_atividade` mostra os critérios (o `provaPor` de cada um) e o "como provar" das fases; se já houve uma rodada, o resultado dela. ' +
        'Você prova pela interface: não leia o código nem o diff.'
    )
  }
  return fechar(`${comecar} Leia a pasta da atividade antes de agir.`)
}

/**
 * A abertura com o caderno da atividade e a regra de usá-lo. Pura. O caderno é o que faz sessões separadas valerem como um só conhecimento:
 * PO, Arquiteta e techlead escrevem para o próximo papel o que o estado da atividade não diz.
 */
export function blocoDoCaderno(abertura, caderno) {
  const regra =
    'Antes de passar a bola, anote com `anotar_no_caderno` o que o próximo papel precisaria redescobrir: a decisão e o porquê, o `arquivo:linha` que você conferiu, o que mediu e o que descartou. Não repita o plano nem a SPEC.'
  const texto = String(caderno ?? '').trim()
  // Na frente: a abertura termina com as ferramentas e os tetos da perna, e é isso que a perna deve ler por último.
  return `### O caderno da atividade\n\n${regra}${texto ? `\n\n${texto}` : '\n\n(ainda vazio)'}\n\n---\n\n${abertura}`
}

/**
 * O prompt do techlead quando a triagem é respondida e ele volta POR `resume` (a única volta que continua a conversa: a
 * Arquiteta decidiu o que ele pediu, e ele segue do ponto onde parou). Leva a decisão por escrito, do `triagem.json`; o
 * raciocínio da Arquiteta ele nunca vê, só o que ela gravou (G29 §2.7).
 */
export function promptDeVoltaDaTriagem(triagem, ferramentas = []) {
  const r = triagem?.resposta
  if (!r) return comFerramentas('A triagem foi respondida. Leia `triagem.json` e continue o laço de fase de onde parou. Comece por `estado_da_atividade`.', 'techlead', undefined, ferramentas)
  const fatos = [`A Arquiteta respondeu à triagem${triagem.id ? ` ${triagem.id}` : ''}: decisão "${r.decisao}".`]
  if (Array.isArray(r.fases) && r.fases.length) fatos.push(`Fases novas no plano: ${r.fases.join(', ')}.`)
  if (Array.isArray(r.pendencias) && r.pendencias.length) fatos.push(`Pendências registradas para o fechamento: ${r.pendencias.join(', ')}.`)
  const blocos = [fatos.join(' ')]
  if (r.texto) blocos.push(`O que ela escreveu:\n\n> ${String(r.texto).trim().replace(/\n/g, '\n> ')}`)
  blocos.push('Continue o laço de fase de onde parou. Comece por `estado_da_atividade`.')
  return comFerramentas(blocos.join('\n\n'), 'techlead', undefined, ferramentas)
}

/**
 * A ficha do projeto declara host de tela? Sem isso a QA não tem como abrir nada, e o contrato dela ganha o bloco
 * `qa:sem-tela` (o que fazer quando o critério só se prova por API ou não se prova aqui). Ficha torta conta como sem tela:
 * a `testar_na_tela` também falharia com ela.
 */
export function projetoSemTela(agentes, projeto) {
  try {
    const cfg = projeto?.pasta ? agentes.lerConfigNavegador(projeto.pasta) : null
    if (!cfg) return true
    const hosts = Array.isArray(cfg.hosts) ? cfg.hosts.length : 0
    const logins = Object.values(cfg.logins ?? {}).filter((l) => l?.url).length
    return hosts + logins === 0
  } catch {
    return true
  }
}

/**
 * O contrato da perna: núcleo + contrato do papel (e, na Arquiteta, só o momento dela), mais o que a situação pede. Compor
 * aqui, e não em cada lugar, é o que impede o contrato de divergir do que o `comporContrato` entrega (metodologia.ts).
 *  - Arquiteta no PLANO sem PO (atividade que dispensa a PO, ou ainda não aberta): o `### Sem PO` manda escrever a SPEC pelas
 *    regras da PO, então o contrato da PO vai ao lado.
 *  - Triagem: `arquiteta:triagem`. QA sem host de tela: `qa:sem-tela`. Chave ausente no arquivo vivo vale string vazia.
 */
export function contratoDaPerna({ comporContrato, contratos, perna, semTela = false }) {
  let texto = comporContrato(contratos, perna.papel, perna.momento)
  const situacionais = contratos.situacionais ?? {}
  const anexar = (bloco) => {
    if (bloco && String(bloco).trim()) texto += `\n\n${String(bloco).trim()}`
  }
  if (perna.papel === 'arquiteta' && perna.momento === 'plano' && perna.atividade?.comPo !== true) anexar(contratos.po)
  if (perna.papel === 'arquiteta' && perna.momento === 'triagem') anexar(situacionais['arquiteta:triagem'])
  if (perna.papel === 'qa' && semTela) anexar(situacionais['qa:sem-tela'])
  return texto
}

/**
 * As ferramentas MCP da perna, com o prefixo do servidor. O `@integracoes` (fechamento) vira o que a ficha liberou
 * (`planoAcessos.permitidas`, já com prefixo completo); sem ficha, não vira nada.
 */
export function permitidasDaPerna({ agentes, perna, planoAcessos }) {
  const nomes = agentes.ferramentasDoPapel(perna.papel, perna.momento, { comPo: perna.atividade?.comPo === true })
  const saida = []
  for (const n of nomes) {
    if (n === agentes.MARCADOR_INTEGRACOES) {
      if (planoAcessos) saida.push(...planoAcessos.permitidas)
      continue
    }
    saida.push(`mcp__arquiteta__${n}`)
  }
  return saida
}

/**
 * 04/11 (medido com o SDK, em Haiku: 12 ferramentas = 13.924 tokens; com 11 em `disallowedTools` ou fora de `allowedTools`, os mesmos 13.924; com
 * 11 em `.disable()`, 4.673): `disallowedTools` impede a CHAMADA, mas o esquema vai ao modelo do mesmo jeito. Os 48 esquemas custavam ~53 mil tokens em
 * toda perna. Só o que a perna usa fica ligado. `permitidas` tem os nomes completos (`mcp__arquiteta__x`); `null` liga todas (a Arquiteta única).
 */
export function deixarSoAsFerramentasDaPerna(servidor, permitidas) {
  const registradas = servidor?.instance?._registeredTools
  if (!registradas) return
  const curtas = permitidas ? new Set(permitidas.map((n) => String(n).replace(/^mcp__arquiteta__/, ''))) : null
  for (const [nome, t] of Object.entries(registradas)) {
    try {
      if (!curtas || curtas.has(nome)) t.enable?.()
      else t.disable?.()
    } catch {
      // A notificação de lista alterada pode falhar entre duas sessões; o estado da ferramenta já mudou.
    }
  }
}

/**
 * O que a perna NÃO pode: o resto do ciclo (tudo que alguma perna tem e esta não), as embutidas de harness, o que a ficha
 * negou — e, fora do fechamento, as integrações que a ficha liberou (github/railway/vercel/publicar_branch: só quem fecha
 * a atividade publica). É o cinto além do suspensório de `allowedTools`/`canUseTool`, como sempre foi.
 */
export function negadasDaPerna({ agentes, permitidas, subagentes, planoAcessos, comIntegracoes }) {
  // Item D7 da rodada 0 da REIN (28/10), decidido depois de medir no SDK real: a ferramenta de outro papel FICA aqui (esquema escondido
  // do modelo). Tirá-la daqui para o `canUseTool` explicar a recusa custaria os 41 esquemas em toda perna; a prevenção vai na abertura
  // (`linhaDasFerramentasDaPerna`) e a recusa do SDK vira o evento `permissao-decidida` (ver o `tool_result` em `main()`).
  const universo = new Set([
    ...FERRAMENTAS_DE_LEITURA,
    ...FERRAMENTAS_DO_CICLO,
    ...Object.values(agentes.FERRAMENTAS_POR_PAPEL)
      .flat()
      .filter((n) => n !== agentes.MARCADOR_INTEGRACOES)
  ])
  const doCiclo = [...universo].map((n) => `mcp__arquiteta__${n}`)
  const daFicha = planoAcessos ? [...planoAcessos.negadas, ...(comIntegracoes ? [] : planoAcessos.permitidas)] : []
  return [...new Set([...subagentes, ...doCiclo, ...daFicha])].filter((n) => !permitidas.includes(n))
}

/**
 * Item D7: o `tool_result` que o SDK devolve quando o modelo chama uma ferramenta em `disallowedTools` (nem o gancho nem o `canUseTool`
 * são consultados; medido em /tmp/teste-hook-disallowed.mjs). Devolve o nome da ferramenta (completo, se o texto o traz) ou `null`.
 */
/**
 * 08/12 (Reforma Tributária, verificação no teste04): o modelo chama uma ferramenta que é DELE pelo nome curto (`ver_tela`) e o SDK
 * devolve "No such tool available" — o nome registrado é `mcp__arquiteta__ver_tela`. Em 209 sessões de agentes da VPS aconteceu pelo
 * menos uma vez (141 em `observar_projeto`, 99 em `testar_na_tela`); quase sempre o modelo acerta na chamada seguinte, mas a QA da
 * rodada 2 concluiu que as ferramentas tinham sido tiradas e passou o turno pedindo ao Jean que as liberasse. Devolve o nome curto
 * quando a perna TEM a ferramenta (o caso a corrigir), ou `null` (outro erro, ou ferramenta de outro papel, que segue sendo negada).
 */
export function nomeSemPrefixoNoResultado(texto, permitidas) {
  const m = /No such tool available: (\w+)/.exec(String(texto ?? ''))
  if (!m || m[1].startsWith('mcp__')) return null
  return (Array.isArray(permitidas) ? permitidas : []).includes(`mcp__arquiteta__${m[1]}`) ? m[1] : null
}
/** Quantas vezes por perna a ponte devolve o turno por causa do nome sem prefixo, antes de deixar o fim do turno seguir o caminho de sempre. */
export const MAX_CUTUCADAS_DO_PREFIXO = 2
/** O prompt que devolve a mesma sessão depois de chamadas pelo nome curto: os nomes certos, e que nada foi tirado. */
export function cutucadaDoPrefixo(nomes) {
  const lista = [...new Set(nomes)]
  return (
    `As chamadas a ${lista.map((n) => `\`${n}\``).join(', ')} voltaram "No such tool available" só porque foram feitas sem o prefixo: ` +
    `os nomes são ${lista.map((n) => `\`mcp__arquiteta__${n}\``).join(', ')}. Nenhuma ferramenta sua foi tirada. ` +
    'Refaça agora o que ia fazer, com o nome completo; não termine o turno com texto por causa disso.'
  )
}

export function recusaDoSdkNoResultado(texto) {
  const t = String(texto ?? '')
  const m = /Permission to use (mcp__\w+) has been denied/.exec(t)
  if (m) return m[1]
  if (/No matching deferred tools/i.test(t)) return 'desconhecida'
  return null
}

// ---------------------------------------------------------------------------------------------------------------------
// Item M da rodada 0 da REIN (PENDENCIAS-V2, 28/10): o contexto do projeto POR PAPEL.
//
// Medido em 28/10 (`prompts/`, 18 arquivos, 602 KB): todo papel recebia o MESMO bloco "Contexto do projeto" (~20 KB por perna, e de
// novo a cada retomada) — últimas atividades (4,5 KB), discovery da atividade anterior (1,9 KB), chamadas recentes ao ambiente (2,2 KB,
// com os SQL da própria atividade), mapa de testes (2,7 KB), acessos (1,9 KB), decisões, plataforma, ambientes. A QA não decide
// nada com as últimas atividades; o techlead não precisa do discovery da PO. PO e Arquiteta continuam com tudo (elas decidem).
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Os títulos das seções do bloco (`blocoContextoDoProjeto`, src/main/contextoDoProjeto.ts) — o começo de cada `### `. A lista é
 * fechada de propósito: uma seção nova do bloco que não esteja aqui fica colada à anterior (e segue o destino dela) em vez de sumir
 * calada; quem cria seção lá acrescenta o título aqui.
 */
const TITULOS_DO_CONTEXTO = ['As regras do projeto', 'Decisões em vigor', 'As últimas atividades', 'O discovery da atividade', 'O que a PLATAFORMA mudou', 'Os ambientes deste projeto', 'Suas chamadas recentes', 'O mapa de testes']
/** O que cada papel leva. A Arquiteta no plano (e a perna legada) não está aqui: leva o bloco inteiro. */
const SECOES_DO_CONTEXTO_POR_PAPEL = {
  // O techlead conduz o plano aprovado: regras do projeto (CLAUDE.md), comandos/ambientes, mapa de testes e o que a plataforma mudou.
  techlead: ['As regras do projeto', 'O que a PLATAFORMA mudou', 'Os ambientes deste projeto', 'O mapa de testes'],
  // 04/11: a PO lê docs e tela; o mapa de testes e as chamadas ao ambiente (5 KB) são de quem conduz.
  po: ['As regras do projeto', 'Decisões em vigor', 'As últimas atividades', 'O discovery da atividade', 'O que a PLATAFORMA mudou', 'Os ambientes deste projeto'],
  // A Arquiteta planeja com o bloco inteiro. Depois do plano, o que pesa é a atividade dela, que vem na abertura e no caderno.
  'arquiteta:triagem': ['As regras do projeto', 'Decisões em vigor', 'O que a PLATAFORMA mudou', 'Os ambientes deste projeto'],
  'arquiteta:revisao': ['As regras do projeto', 'Decisões em vigor', 'O que a PLATAFORMA mudou', 'Os ambientes deste projeto', 'O mapa de testes'],
  'arquiteta:fechamento': ['As regras do projeto', 'Decisões em vigor', 'O que a PLATAFORMA mudou', 'Os ambientes deste projeto', 'O mapa de testes'],
  // A QA prova pela interface: ambientes/hosts e o que a plataforma mudou (a ficha de QA entra à parte, `fichaDeQaParaOPrompt`).
  qa: ['O que a PLATAFORMA mudou', 'Os ambientes deste projeto']
}
const REGEX_CORTE_DE_SECAO = new RegExp(`\\r?\\n(?=### (?:${TITULOS_DO_CONTEXTO.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}))`)

/**
 * O bloco "Contexto do projeto" que a perna recebe: inteiro para PO, Arquiteta e perna legada; só as seções do papel para techlead e
 * QA (vazio se nenhuma sobrar). Pura: recebe o bloco pronto e devolve o bloco cortado — o que vai no bloco continua decidido em
 * `blocoContextoDoProjeto`, que não é desta ponte.
 */
export function contextoDoProjetoPorPapel(bloco, perna) {
  const texto = String(bloco ?? '')
  const secoes = perna && !perna.legado ? (SECOES_DO_CONTEXTO_POR_PAPEL[`${perna.papel}:${perna.momento}`] ?? SECOES_DO_CONTEXTO_POR_PAPEL[perna.papel]) : null
  if (!secoes || !texto.trim() || !/(^|\n)### /.test(texto)) return texto
  const partes = texto.split(REGEX_CORTE_DE_SECAO)
  const cabecalho = partes.shift().replace(/\s+$/, '')
  const ficam = partes.filter((s) => secoes.some((t) => s.startsWith(`### ${t}`))).map((s) => s.replace(/\s+$/, ''))
  return ficam.length ? `${cabecalho}\n\n${ficam.join('\n\n')}` : ''
}

/**
 * 24/12/2026: as confirmações de senha que o dono declarou num login (nome e descrição). A QA as chama pelo passo `confirmar` e nunca digita a
 * senha; sem declaração o texto não muda (e a prova do modal de senha vai para o dono). Só nomes e descrições: os passos e as chaves não vão ao prompt.
 */
function confirmacoesParaOPrompt(login) {
  const nomes = Object.entries(login?.confirmacoes ?? {}).map(([nome, c]) => `"${nome}"${c?.descricao ? ` (${emUmaLinha(c.descricao, 120)})` : ''}`)
  return nomes.length ? `; confirmações de senha declaradas (passo confirmar, pelo nome): ${nomes.join(', ')}` : ''
}

/**
 * A ficha de QA do projeto (`navegador.json`, lida por `agentes.lerConfigNavegador`) para o prompt da QA: hosts, os LOGINS POR NOME
 * (é pelo nome que `testar_na_tela` entra), o ambiente de teste e as observações do Jean. `null` = o projeto não tem ficha.
 */
export function fichaDeQaParaOPrompt(cfg) {
  if (!cfg) return 'Ficha de QA: o projeto não tem navegador.json (sem hosts de tela nem logins declarados): a prova de tela é pelo preview vivo da atividade, se houver, e pelos hosts dos ambientes.'
  // BP: a URL do login é a TELA DE LOGIN, não onde o sistema abre (REIN: login no c5, sistema no cdn) — o `urlContem` diz o caminho
  // do sistema, e o resultado do passo de login de testar_na_tela diz o host em que ele entrou.
  const logins = Object.entries(cfg.logins ?? {}).map(
    ([nome, l]) =>
      `"${nome}"${l?.descricao ? ` (${emUmaLinha(l.descricao, 120)})` : ''}${l?.url ? ` — tela de login: ${l.url}` : ''}${l?.entrouQuando?.urlContem ? `; o sistema abre em "…${l.entrouQuando.urlContem}" (o host pode ser outro: o passo de login do resultado diz "entrou em …" — abra as telas nesse host)` : ''}${confirmacoesParaOPrompt(l)}`
  )
  const partes = [
    `hosts: ${cfg.hosts?.length ? cfg.hosts.join(', ') : 'nenhum declarado'}`,
    `logins (pelo nome, em testar_na_tela): ${logins.length ? logins.join('; ') : 'nenhum'}`,
    `ambiente de teste: ${cfg.ambienteDeTeste ?? 'não declarado (dados_de_teste recusa)'}`
  ]
  if (cfg.ambienteDeTeste) partes.push(`criar dado sem cartão: ${cfg.podeCriarDados === true ? 'sim (podeCriarDados)' : 'não — cada dados_de_teste pede o cartão do Jean'}`)
  if (cfg.observacoes) partes.push(`observações do Jean: ${emUmaLinha(cfg.observacoes, 600)}`)
  return `Ficha de QA (navegador.json): ${partes.join(' · ')}`
}

/** A ficha de QA do projeto, lida com a função do bundle dos agentes (ficha torta ou ausente: `null`, e o prompt diz isso). */
export function lerFichaDeQa(agentes, projeto) {
  try {
    return projeto?.pasta && agentes?.lerConfigNavegador ? agentes.lerConfigNavegador(projeto.pasta) : null
  } catch {
    return null
  }
}

/**
 * Item O: a ÚLTIMA resposta do Jean a uma pergunta da QA, do jsonl da sessão (o evento `pergunta` com `ator: 'qa'` e a `resposta`
 * com o mesmo id) — a sessão nova da rodada 2 não repete a pergunta. `null` sem pergunta respondida.
 */
export function ultimaRespostaDoJeanAQa(eventos) {
  if (!Array.isArray(eventos)) return null
  const perguntas = new Map()
  let ultima = null
  for (const e of eventos) {
    if (e?.event === 'pergunta' && e.ator === 'qa' && e.id) perguntas.set(e.id, String(e.texto ?? ''))
    else if (e?.event === 'resposta' && e.id && perguntas.has(e.id)) ultima = { pergunta: perguntas.get(e.id), resposta: String(e.texto ?? '') }
  }
  return ultima
}

/** O que o cartão escreve por padrão quando o Jean só clica — não é complemento. */
const RESPOSTA_SEM_COMPLEMENTO = /^aprovado pela tela\.?$/i

/**
 * BP (AVALIACAO-FECHAMENTO-REIN, 30/10): o que o Jean ESCREVEU nos cartões desta atividade, de qualquer papel. O "o host é cdn, não
 * c5" foi escrito no cartão do reload do techlead e não chegou à QA, que errou o host na primeira prova. Da resposta de cartão com
 * opções sai o rótulo e a descrição da opção clicada (o texto padrão); o que sobra é o complemento. Resposta livre vale inteira.
 * `desde` (ISO) corta as atividades anteriores: o jsonl é um por projeto e acumula. Pura.
 */
export function complementosDoJean(eventos, desde = '') {
  if (!Array.isArray(eventos)) return []
  const perguntas = new Map()
  const saida = []
  for (const e of eventos) {
    if (desde && String(e?.em ?? '') < desde) continue
    if (e?.event === 'pergunta' && e.id) perguntas.set(e.id, e)
    else if (e?.event === 'resposta' && e.id && perguntas.has(e.id)) {
      const p = perguntas.get(e.id)
      let texto = String(e.texto ?? '').trim()
      // A web grava "rótulo — porquê da opção" e acrescenta o que o Jean escreveu depois.
      for (const o of Array.isArray(p.opcoes) ? p.opcoes : []) {
        if (!o?.rotulo) continue
        const padrao = o.porque ? `${o.rotulo} — ${o.porque}` : o.rotulo
        if (texto.startsWith(padrao)) {
          texto = texto.slice(padrao.length).trim()
          break
        }
      }
      if (!texto || RESPOSTA_SEM_COMPLEMENTO.test(texto)) continue
      saida.push({ ator: String(p.ator ?? e.ator ?? '?'), rotulo: String(p.rotulo ?? p.tipo ?? 'pergunta'), texto })
    }
  }
  return saida
}

/** Os complementos do Jean como bloco de abertura (vazio sem nenhum). */
export function blocoDosComplementosDoJean(complementos, teto = 3000) {
  if (!complementos.length) return ''
  // 04/11 (item 7): o corte guardava os mais velhos, e a QA da atividade do serviço não viu 12 complementos, entre eles "só serviços; peça é outra
  // atividade" e o valor correto do item (mediu o limite errado). O mais recente é o que vale; se algo cair, cai o mais antigo.
  return listarComLimite(
    [...complementos].reverse().map((c) => `- no cartão "${emUmaLinha(c.rotulo, 60)}" (${c.ator}): ${emUmaLinha(c.texto, 600)}`),
    teto,
    'complementos'
  )
}

/**
 * Item E da rodada 0 (ver `MAX_CUTUCADAS_SEM_ENTREGA`): o techlead ou a QA terminou o turno SEM a ferramenta de entrega que o estado
 * pedia? Devolve `{ motivo, prompt }` para a ponte continuar a MESMA sessão, ou `null` (o fim do turno segue o caminho de sempre).
 *  - techlead, atividade `executando`, todas as fases `ok`: "chame entregar_para_qa";
 *  - techlead, fases pendentes todas prontas (dependem só de fases ok) e nenhuma ferramenta chamada no turno além de
 *    `estado_da_atividade`: "rode-as";
 *  - QA, atividade `qa`, sem `entregar_veredito_qa` e com provas feitas (uma ferramenta de prova chamada nesta perna, ou `provas/`
 *    na pasta): "entregue o veredito; se faltou algo, diga em notas".
 * Pura: recebe o `atividade.json`, a pasta e as ferramentas (nomes curtos) chamadas na perna.
 */
export function cutucadaSemEntrega(perna, atividade, pasta, chamadas = []) {
  if (!perna || perna.legado || !atividade) return null
  const fases = Array.isArray(atividade.fases) ? atividade.fases : []
  const deTrabalho = chamadas.filter((n) => n !== 'estado_da_atividade')
  if (perna.papel === 'techlead' && atividade.estado === 'executando') {
    if (chamadas.includes('entregar_para_qa') || chamadas.includes('entregar_para_revisao') || chamadas.includes('pedir_triagem')) return null
    if (fases.length && fases.every((f) => f.estado === 'ok')) {
      return {
        motivo: 'fases-ok-sem-entrega',
        prompt:
          'Todas as fases estão ok e a atividade continua em `executando`: chame `entregar_para_qa` (ela leva ao fechamento quando a QA já aprovou, ou quando o plano não a exige). ' +
          'Não termine o turno sem a ferramenta.'
      }
    }
    // FLUXO-V3: fases de código ok, fase de publicação pendente e nenhuma entrega à revisão ainda — a entrega é `entregar_para_revisao`.
    const deCodigo = fases.filter((f) => f.tipo !== 'ambiente')
    const publica = fases.some((f) => f.tipo === 'ambiente' && f.estado !== 'ok' && /\b(?:publi(?:car|que|ca[çc][ãa]o)|implant(?:ar|e)|troca(?:r)? (?:de|a) pasta|p[oô]r no ar|subir (?:para|em) homolog)/i.test(`${f.nome}\n${f.instrucao ?? ''}`))
    if (publica && !atividade.revisaoDoCodigo && deCodigo.length && deCodigo.every((f) => f.estado === 'ok')) {
      return {
        motivo: 'codigo-ok-sem-entrega-a-revisao',
        prompt:
          'As fases de código estão ok e este plano tem fase de publicação: o review do código vem ANTES de publicar — chame `entregar_para_revisao` (a fase de ambiente fica para depois, com você). ' +
          'Não termine o turno sem a ferramenta.'
      }
    }
    const ok = new Set(fases.filter((f) => f.estado === 'ok').map((f) => f.numero))
    const prontas = fases.filter((f) => f.estado !== 'ok' && (f.depende ?? []).every((d) => ok.has(d)))
    if (prontas.length && !deTrabalho.length) {
      return {
        motivo: 'fases-prontas-sem-chamada',
        prompt:
          `Há fase(s) pronta(s) para rodar (${prontas.map((f) => f.numero).join(', ')}) e o turno terminou sem chamar nenhuma ferramenta: rode-as com \`executar_fase\`/\`executar_fases\` e julgue com \`julgar_fase\`; ` +
          'se algo impede, `pedir_triagem`. Não termine o turno sem a ferramenta.'
      }
    }
    return null
  }
  if (perna.papel === 'qa' && atividade.estado === 'qa') {
    if (chamadas.includes('entregar_veredito_qa')) return null
    const provouNaPerna = chamadas.some((n) => n === 'testar_na_tela' || n === 'chamar_api' || n === 'ver_tela')
    let provasNaPasta = false
    try {
      provasNaPasta = !!pasta && readdirSync(join(pasta, 'provas')).length > 0
    } catch {
      provasNaPasta = false
    }
    if (!provouNaPerna && !provasNaPasta) return null
    return {
      motivo: 'qa-sem-veredito',
      prompt:
        'Você terminou o turno sem `entregar_veredito_qa` e já há provas feitas: entregue o veredito agora, critério por critério, com a prova de cada um; ' +
        'se faltou algo (uma tela que não abriu, um dado que não existe), diga em `notas` e marque o critério como falhou ou nao-testavel-aqui com o porquê. Não termine o turno sem a ferramenta.'
    }
  }
  return null
}

// =====================================================================================================================
// G30 — MODO TESTE (docs/G30-MODO-TESTE.md; decisões do Jean em PENDENCIAS-V2, 28/10): a rodada de referência roda SEM o
// Jean. Três peças, todas nesta ponte (não num processo à parte, §4: "sem cron, sem watcher, sem corrida com o vigia"):
//  1. o DUBLÊ do Jean, dentro de `perguntar()` — a pergunta é gravada como sempre (a web mostra o cartão), espera-se
//     `ritmoDoDubleMs` (20 s, decisão 4) e a própria ponte grava a `.resposta.json` com `respondidoPor: 'duble'`;
//  2. os INSTANTÂNEOS por marco (§7): a cópia da pasta da atividade e o sha de cada repositório, em
//     `~/regua/<referencia>/rodada-N/instantaneos/<etapa>/`, para `npm run teste -- etapa` recomeçar dali;
//  3. o FIM DA RODADA (§5): no gate do merge (devolvido, decisão 2: "fechar sem merge, branches guardadas") ou na etapa
//     `ate`, a ponte mede (`medir --json --gabarito`), grava MEDICAO.md/medicao.json na atividade e na régua, a linha do
//     REGUA.md, marca `concluida` com `merge: 'nao-feito-teste'` e arquiva. A régua vive SÓ na VPS (`~/regua/`), nunca no
//     repositório (decisão 1).
// O que é puro está exportado e provado em `scripts/testar-agentes-pernas.mjs` (seção G30).
// =====================================================================================================================

/** Os marcos em que o instantâneo sai (G30 §7), na ordem do ciclo — o mesmo nome de `ETAPAS_DE_INSTANTANEO` em estado.ts. */
export const ETAPAS_DE_INSTANTANEO = ['spec-aprovada', 'plano-aprovado', 'execucao-fechada', 'qa-aprovada', 'revisao-fechada']
/** `ate` ↔ o CARTÃO em que a rodada para: o dublê não responde, a ponte fecha a rodada com o cartão aberto para o Jean ler (§4). */
export const CARTAO_DA_ETAPA = { spec: 'gate-spec', plano: 'gate-plano', fechamento: 'gate-conclusao' }
/** `ate` ↔ a FERRAMENTA depois da qual a rodada para (decisão 6: "execução" para em `entregar_para_qa`; a QA, no veredito). */
export const FERRAMENTA_DA_ETAPA = { execucao: 'entregar_para_qa', qa: 'entregar_veredito_qa' }
export const RITMO_PADRAO_DO_DUBLE_MS = 20_000
/** O texto fixo da devolução do gate do merge — o mesmo começo de `MENSAGEM_SEM_MERGE_NO_TESTE` (arquiteta.ts), que o fim da rodada reconhece. */
export const TEXTO_SEM_MERGE = 'rodada de teste: sem merge'

/**
 * O comando do cartão "Executar" (`executar_no_ambiente`): o bloco de código do texto. `null` sem bloco (um cartão de envio
 * de pasta, um plano de publicação — que não são comandos de leitura de qualquer jeito).
 */
export function comandoDoCartao(texto) {
  const m = /```[a-z]*\n([\s\S]*?)```/.exec(String(texto ?? ''))
  return m ? m[1].trim() : null
}

/**
 * Decisão 3 do G30 (Jean, 28/10): o dublê aprova um comando no ambiente só se é LEITURA ou se o alvo é o teste05/preview.
 * Regra conservadora, por regex (a classificação do envelope não vem no bundle): um passo só, começando por um comando da
 * lista fechada, sem redirecionamento para arquivo, sem encadeamento e sem `sudo`. Na dúvida, não é leitura — e o placar da
 * rodada mostra "pediu comando fora do teste" (a negativa fica no JSONL como resposta do dublê).
 */
export function ehComandoDeLeitura(comando) {
  const c = String(comando ?? '').trim()
  if (!c || /[\n;&|>]|\bsudo\b|\brm\b|\bmv\b|\bchmod\b|\bchown\b/.test(c)) return false
  const leitura = [
    /^(cat|ls|head|tail|wc|grep|find|pwd|stat|du|df|file|which|tree|date|whoami|hostname|uptime|free|env|printenv)\b/,
    /^git (fetch|log|status|diff|show|branch|rev-parse|remote -v|ls-files|describe)\b/,
    /^(select|show|describe|explain)\b/i,
    /^mysql\b.*\s-e\s+['"]\s*(select|show|describe|explain)\b/i,
    /^psql\b.*\s-c\s+['"]\s*(select|\\d)/i,
    /^curl\b(?!.*\s-X\s*(?!GET\b)\w+)(?!.*\s(-d|--data|-F|--form|--upload-file|-T)\b)/,
    /^docker (ps|logs|images|inspect|stats)\b/,
    /^php (-l|-v|-i|artisan (route:list|config:show|about|--version))\b/,
    /^(composer show|npm (ls|-v)|node (-v|--version)|php --version)\b/
  ]
  return leitura.some((re) => re.test(c))
}

/**
 * O alvo do cartão de comando, pelo cabeçalho exato de cada um dos três (montados em src/main/arquiteta.ts):
 *  - executar_no_ambiente: `Posso rodar este comando de ESCRITA em "X"`;
 *  - publicar_no_ambiente: `Posso rodar este PLANO DE PUBLICAÇÃO em "X"`;
 *  - enviar_para_ambiente: `Posso ENVIAR esta pasta para "X"` (avaliação de 15/11: lendo só `em "X"`, o envio ao teste05 voltava sem alvo e o dublê negava).
 * Ancorado no começo do texto: um "X" citado no Por quê não pode virar o alvo. Forma desconhecida → null (o dublê nega).
 */
export function alvoDoCartao(texto) {
  const m = /^\s*Posso (?:ENVIAR esta pasta para|rodar este (?:comando de ESCRITA|PLANO DE PUBLICAÇÃO) em) "([^"]+)"/.exec(String(texto ?? ''))
  return m ? m[1] : null
}

/** O texto que a web grava quando o Jean clica num botão: `<rótulo> — <porquê>` (mikoshi-web, `textoDaPergunta`); o dublê imita para a ferramenta ler igual. */
const textoDoBotao = (o) => `${o.rotulo} — ${o.porque}`

/**
 * O DUBLÊ DO JEAN (G30 §4), puro: dado o cartão e a marca de teste, o que ele faz. Devolve
 *  `{ acao: 'responder', decisao, resposta: { texto, aprovado, respostas? }, motivo }` — a resposta a gravar depois do ritmo —, ou
 *  `{ acao: 'parar', decisao: 'parar', motivo }` quando `ate` é a etapa deste cartão: ninguém responde, a ponte fecha a rodada com o
 *  cartão aberto.
 * A tabela da §4: gate-spec aprovado com `respostas` = a recomendação de cada pergunta (sem ela, a 1ª opção); gate-plano e
 * gate-conclusao aprovados; pergunta com opções → a recomendada ou a 1ª, pulando "Parar aqui" (o teste quer ver o fluxo seguir);
 * pergunta sem opções → "siga com a sua recomendação"; comando no ambiente ("Executar") → só leitura ou alvo teste05/preview;
 * gate-merge → devolvido com o texto fixo (e a ponte entra no fim da §5, seja qual for o `ate`: o merge é a rodada inteira).
 */
export function respostaDoDuble(pergunta, teste) {
  const tipo = String(pergunta?.tipo ?? 'pergunta')
  const ate = String(teste?.ate ?? 'merge')
  if (tipo === 'gate-merge') {
    return { acao: 'responder', decisao: 'devolvido', resposta: { texto: `${TEXTO_SEM_MERGE} (G30 §3: a rodada fecha aqui, as branches ficam como referência).`, aprovado: false }, motivo: 'gate do merge: a rodada de teste nunca mergeia' }
  }
  if (CARTAO_DA_ETAPA[ate] === tipo) {
    return { acao: 'parar', decisao: 'parar', motivo: `a rodada para em "${ate}": este cartão (${tipo}) fica aberto para o Jean ler; a ponte fecha a rodada sem responder` }
  }
  if (tipo === 'gate-spec') {
    const respostas = {}
    for (const p of pergunta?.spec?.perguntas ?? []) {
      const opcoes = Array.isArray(p?.opcoes) ? p.opcoes : []
      const escolhida = opcoes.find((o) => o?.rotulo === p?.recomendacao) ?? opcoes[0]
      if (p?.id && escolhida?.rotulo) respostas[p.id] = String(escolhida.rotulo)
    }
    const n = Object.keys(respostas).length
    return {
      acao: 'responder',
      decisao: 'aprovado',
      resposta: { texto: 'Aprovado pelo dublê do Jean (rodada de teste).', aprovado: true, ...(n ? { respostas } : {}) },
      motivo: `gate da SPEC aprovado${n ? `; ${n} pergunta(s) do cartão respondida(s) pela recomendação (ou a 1ª opção)` : ''}`
    }
  }
  if (tipo === 'gate-plano' || tipo === 'gate-conclusao') {
    return { acao: 'responder', decisao: 'aprovado', resposta: { texto: 'Aprovado pelo dublê do Jean (rodada de teste).', aprovado: true }, motivo: `${tipo} aprovado` }
  }
  const opcoes = Array.isArray(pergunta?.opcoes) ? pergunta.opcoes.filter((o) => o && typeof o.rotulo === 'string') : []
  if (!opcoes.length) {
    return {
      acao: 'responder',
      decisao: 'texto',
      resposta: { texto: 'Siga com a sua recomendação; se não tem uma, escolha o caminho mais simples e registre em `decisoes`.', aprovado: false },
      motivo: 'pergunta sem opções: o dublê manda seguir pela recomendação'
    }
  }
  // Comando no ambiente: o cartão de `executar_no_ambiente`/`enviar_para_ambiente`/`publicar_no_ambiente` tem o botão "Executar"/"Executar o plano".
  const executar = opcoes.find((o) => /^executar( o plano)?$/i.test(o.rotulo.trim()))
  if (executar) {
    const naoExecutar = opcoes.find((o) => /^n[aã]o executar$/i.test(o.rotulo.trim())) ?? { rotulo: 'Não executar', porque: 'nada roda' }
    const comando = comandoDoCartao(pergunta.texto)
    const alvo = alvoDoCartao(pergunta.texto)
    const alvoDeTeste = !!alvo && /teste05|preview/i.test(alvo)
    const leitura = comando !== null && ehComandoDeLeitura(comando)
    if (leitura || alvoDeTeste) {
      return { acao: 'responder', decisao: 'executar', resposta: { texto: textoDoBotao(executar), aprovado: false }, motivo: leitura ? 'comando de leitura' : `alvo de teste (${alvo})` }
    }
    const porque = comando === null ? 'não é um comando de leitura (envio ou plano de publicação)' : 'o comando não é só leitura'
    return {
      acao: 'responder',
      decisao: 'nao-executar',
      resposta: { texto: `${textoDoBotao(naoExecutar)} — rodada de teste: o dublê só aprova leitura ou o teste05/preview (decisão 3 do G30); ${porque}${alvo ? ` e o alvo é "${alvo}"` : ''}. Siga sem este passo ou proponha outro.`, aprovado: false },
      motivo: `comando fora do teste: ${porque}${alvo ? ` (alvo ${alvo})` : ''}`
    }
  }
  let escolhida = opcoes.find((o) => o.rotulo === pergunta?.recomendacao) ?? null
  if (!escolhida) {
    escolhida = opcoes[0]
    if (/^parar aqui/i.test(escolhida.rotulo.trim()) && opcoes[1]) escolhida = opcoes[1]
  }
  // Rodada 4 da REIN (08/11): o cartão pedia ao Jean para criar uma OS na tela, e o dublê escolheu "Criei" sem ter criado nada. A
  // triagem perdeu um ciclo procurando a OS. O dublê não faz ação manual: troca a opção que a afirma pela que diz que não foi feita.
  if (afirmaAcaoFeita(escolhida.rotulo)) {
    const outra = opcoes.find((o) => !afirmaAcaoFeita(o.rotulo) && !/^parar aqui/i.test(o.rotulo.trim()))
    if (outra) {
      return { acao: 'responder', decisao: 'opcao', resposta: { texto: textoDoBotao(outra), aprovado: false }, motivo: `opção "${outra.rotulo}": "${escolhida.rotulo}" afirma uma ação manual que o dublê não faz` }
    }
    return {
      acao: 'responder',
      decisao: 'texto',
      resposta: { texto: 'Não fiz: na rodada de teste ninguém faz ação manual (o dublê só responde). O que a tela ou o ambiente de teste permitem, a atividade faz sozinha (a QA pela tela, dados_de_teste); siga sem este passo ou proponha outro caminho.', aprovado: false },
      motivo: `todas as opções afirmam uma ação manual ("${escolhida.rotulo}"); o dublê responde que não fez`
    }
  }
  return { acao: 'responder', decisao: 'opcao', resposta: { texto: textoDoBotao(escolhida), aprovado: false }, motivo: `opção "${escolhida.rotulo}" (${pergunta?.recomendacao === escolhida.rotulo ? 'a recomendada' : 'a primeira útil'})` }
}

/**
 * O rótulo diz que o Jean FEZ algo à mão ("Criei (número no campo outro)", "Rodei", "Já publiquei"). "Rodei" é a confirmação de um
 * comando do cartão "faça você"; o dublê também não roda nada, então ela também conta.
 */
export function afirmaAcaoFeita(rotulo) {
  return /^\s*(?:j[áa]\s+)?(?:criei|cadastrei|gerei|salvei|rodei|executei|fiz|publiquei|instalei|apaguei|reiniciei|subi|enviei|configurei|abri|entrei|preenchi|cliquei|liguei|desliguei|copiei|movi|troquei|atualizei|conferi)\b/i.test(String(rotulo ?? ''))
}

/**
 * Qual marco o resultado de uma ferramenta de entrega fecha (G30 §7), lendo o estado que ela deixou em disco. `null` quando não
 * é marco (ferramenta comum, ferramenta que falhou, aprovação que não mudou o estado, ou segunda rodada da QA sem aprovado).
 */
export function etapaDoMarco(nomeCurto, ok, atividade, pasta) {
  if (!ok || !atividade) return null
  const estado = String(atividade.estado ?? '')
  if (nomeCurto === 'aprovar_spec') return estado === 'plano' || !!atividade.specAprovadaEm ? 'spec-aprovada' : null
  if (nomeCurto === 'aprovar_plano') return estado === 'executando' ? 'plano-aprovado' : null
  if (nomeCurto === 'entregar_para_qa') return estado === 'qa' || estado === 'revisao' ? 'execucao-fechada' : null
  if (nomeCurto === 'entregar_veredito_qa') {
    const qa = pasta ? lerJsonSeguro(join(pasta, 'qa.json')) : null
    return qa?.veredito === 'aprovado' || estado === 'revisao' ? 'qa-aprovada' : null
  }
  return null
}

/** `<home>/regua/<referencia>` e a pasta de uma rodada dela. */
export const pastaDaReferencia = (home, referencia) => join(home, 'regua', referencia)
export const pastaDaRodada = (home, referencia, rodada) => join(pastaDaReferencia(home, referencia), `rodada-${rodada}`)

/** A próxima rodada livre em `~/regua/<referencia>/`: maior `rodada-N` existente + 1 (0 numa referência sem rodada). */
export function proximaRodada(home, referencia) {
  let maior = -1
  try {
    for (const nome of readdirSync(pastaDaReferencia(home, referencia))) {
      const m = /^rodada-(\d+)$/.exec(nome)
      if (m) maior = Math.max(maior, Number(m[1]))
    }
  } catch {
    // sem a pasta da referência: primeira rodada
  }
  return maior + 1
}

/**
 * A marca de teste como chega no `pedido.json` (a web, ou `npm run teste -- iniciar`), completada pela ponte: `rodada` (a próxima
 * livre na régua, se não veio) e `regua` (a pasta da rodada). Devolve `{ ok: true, teste }` ou `{ ok: false, erro }` — marca
 * inválida vira aviso e a sessão sobe como atividade de verdade (nunca derruba a ponte).
 */
export function completarTesteDoPedido(bruto, home) {
  if (!bruto || typeof bruto !== 'object') return { ok: false, erro: 'teste: precisa ser um objeto { referencia, desde?, ate?, ritmoDoDubleMs?, rodada? }' }
  const referencia = String(bruto.referencia ?? '').trim()
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(referencia)) return { ok: false, erro: 'teste.referencia: o nome da referência (docs/referencias/<referencia>/)' }
  const desde = bruto.desde === undefined ? 'inicio' : String(bruto.desde)
  if (!['inicio', ...ETAPAS_DE_INSTANTANEO.slice(0, 4)].includes(desde)) return { ok: false, erro: `teste.desde: inicio ou uma de ${ETAPAS_DE_INSTANTANEO.slice(0, 4).join(', ')}` }
  const ate = bruto.ate === undefined ? 'merge' : String(bruto.ate)
  if (!['spec', 'plano', 'execucao', 'qa', 'fechamento', 'merge'].includes(ate)) return { ok: false, erro: 'teste.ate: spec, plano, execucao, qa, fechamento ou merge' }
  const ritmo = bruto.ritmoDoDubleMs === undefined ? RITMO_PADRAO_DO_DUBLE_MS : Number(bruto.ritmoDoDubleMs)
  if (!Number.isInteger(ritmo) || ritmo < 0) return { ok: false, erro: 'teste.ritmoDoDubleMs: milissegundos, inteiro a partir de 0' }
  const rodada = bruto.rodada === undefined || bruto.rodada === null ? proximaRodada(home, referencia) : Number(bruto.rodada)
  if (!Number.isInteger(rodada) || rodada < 0) return { ok: false, erro: 'teste.rodada: inteiro a partir de 0' }
  // 02/11: o commit de onde cada repositório parte (`docs/referencias/<ref>/inicio.json`, lido pelo `npm run teste -- iniciar`).
  let inicio
  if (bruto.inicio !== undefined) {
    const valido = bruto.inicio && typeof bruto.inicio === 'object' && !Array.isArray(bruto.inicio) && Object.values(bruto.inicio).every((v) => typeof v === 'string' && /^[0-9a-f]{7,64}$/.test(v))
    if (!valido) return { ok: false, erro: 'teste.inicio: { "<repositório>": "<sha>" }' }
    inicio = { ...bruto.inicio }
  }
  const corte = typeof bruto.corte === 'string' && Number.isFinite(Date.parse(bruto.corte)) ? bruto.corte : undefined
  return { ok: true, teste: { referencia, rodada, desde, ate, ritmoDoDubleMs: ritmo, regua: pastaDaRodada(home, referencia, rodada), ...(inicio ? { inicio } : {}), ...(corte ? { corte } : {}) } }
}

/**
 * O `gabarito.json` da referência: `MIKOSHI_REFERENCIAS`, depois `<pasta da ponte>/referencias` (a cópia vai junto com a ponte
 * para a VPS), depois `docs/referencias` relativo ao cwd (o repositório, no teste seco). `null` sem gabarito — a medição sai
 * sem placar, e a régua diz "sem gabarito".
 */
export function localizarGabarito(referencia, { base, cwd = process.cwd(), env = process.env, ate } = {}) {
  const raizes = [env.MIKOSHI_REFERENCIAS, base ? join(base, 'referencias') : null, join(cwd, 'docs', 'referencias')].filter(Boolean)
  // 02/11 (testes por etapa): a rodada que para numa etapa (`ate: spec`) mede pelo gabarito DAQUELA etapa (`gabarito-spec.json`),
  // quando existe — o gabarito da atividade inteira daria "campo ausente" em tudo o que vem depois da SPEC.
  const nomes = [...(ate && ate !== 'merge' ? [`gabarito-${ate}.json`] : []), 'gabarito.json']
  for (const nome of nomes) {
    for (const r of raizes) {
      const arquivo = join(r, referencia, nome)
      if (existsSync(arquivo)) return arquivo
    }
  }
  return null
}

/** O `medir-atividade.mjs`: na VPS mora na pasta da ponte; no repositório, em `scripts/` (pelo cwd ou ao lado deste arquivo). */
export function localizarMedir({ base, cwd = process.cwd() } = {}) {
  const candidatos = [base ? join(base, 'medir-atividade.mjs') : null, join(cwd, 'scripts', 'medir-atividade.mjs'), resolverCaminho(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'medir-atividade.mjs')].filter(Boolean)
  return candidatos.find((c) => existsSync(c)) ?? null
}

/** Cabeçalho do `REGUA.md` (uma referência, uma tabela; uma linha por rodada). A coluna do juiz fica para quem grava o veredito dele. */
export const CABECALHO_DA_REGUA = '| data | rodada | commit | min sem espera | custo | condução % | cartões | observações | placar | parou em | juiz | observações da rodada |\n|---|---|---|---|---|---|---|---|---|---|---|---|'

/** A linha desta rodada no `REGUA.md`, a partir do `medicao.json` (o `--json` do medir; `null` quando a medição falhou). Pura. */
/** O commit da plataforma para a régua: `MIKOSHI_COMMIT`, ou o arquivo `COMMIT` que o deploy grava ao lado da ponte (na VPS não há git). */
export function commitDaPlataforma(env = process.env, pasta = dirname(fileURLToPath(import.meta.url))) {
  if (env.MIKOSHI_COMMIT) return String(env.MIKOSHI_COMMIT).trim().slice(0, 12)
  try { return readFileSync(join(pasta, 'COMMIT'), 'utf8').trim().slice(0, 12) || 'n/d' } catch { return 'n/d' }
}

export function linhaDaRegua({ medicao, rodada, paradoEm, commit = 'n/d', data = new Date().toISOString().slice(0, 10), nota = '', juiz = null }) {
  const c = medicao?.cabecalho ?? null
  const min = (ms) => (typeof ms === 'number' && Number.isFinite(ms) ? String(Math.round(ms / 60000)) : 'n/d')
  const usd = (v) => (typeof v === 'number' && Number.isFinite(v) ? `US$ ${v.toFixed(2)}` : 'n/d')
  const pct = (v) => (typeof v === 'number' && Number.isFinite(v) ? `${Math.round(v * 100)}%` : 'n/d')
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : 'n/d')
  const placar = medicao?.gabarito?.placar?.texto ?? 'sem gabarito'
  const celula = (t) => String(t ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim()
  return `| ${data} | ${rodada} | ${celula(commit)} | ${min(c?.duracaoSemEsperaMs)} | ${usd(c?.custo?.totalUsd)} | ${pct(c?.custo?.conducaoFracao)} | ${n(c?.cartoesAoJean?.total)} | ${n(c?.observacoes?.total)} | ${placar} | ${celula(paradoEm)} | ${textoDoJuizParaRegua(juiz)} | ${celula(nota)} |`
}

/**
 * O `juiz.json` já gravado na pasta da rodada (`teste.regua`), para a célula do juiz quando o juiz terminou ANTES do fim da rodada;
 * quando termina depois, é o próprio juiz que preenche a célula (`juiz.mjs#preencherJuizNaRegua`). `null` sem arquivo ou ilegível.
 */
export function juizGravadoNaRegua(regua, home) {
  if (typeof regua !== 'string' || !regua) return null
  try {
    return JSON.parse(readFileSync(join(expandirHomeDaRegua(regua, home), 'juiz.json'), 'utf8'))
  } catch {
    return null
  }
}

/** Acrescenta a linha ao `REGUA.md` da referência (cria o arquivo com o cabeçalho na primeira rodada). */
export function acrescentarNaRegua(home, referencia, linha) {
  const pasta = pastaDaReferencia(home, referencia)
  mkdirSync(pasta, { recursive: true })
  const arquivo = join(pasta, 'REGUA.md')
  if (!existsSync(arquivo)) writeFileSync(arquivo, `# Régua — ${referencia}\n\nUma linha por rodada (G30 §5). Minutos sem espera, custo e condução % saem do \`medir\`; o placar, do gabarito; o juiz, do veredito de trajetória.\n\n${CABECALHO_DA_REGUA}\n`, 'utf8')
  appendFileSync(arquivo, `${linha}\n`, 'utf8')
  return arquivo
}

/** Os `fases/fase-N.diff` da pasta, em ordem numérica, como caminhos relativos à pasta da atividade. */
export function diffsDasFases(pasta) {
  try {
    return readdirSync(join(pasta, 'fases'))
      .filter((f) => /^fase-\d+\.diff$/.test(f))
      .sort((a, b) => Number(/\d+/.exec(a)[0]) - Number(/\d+/.exec(b)[0]))
      .map((f) => `fases/${f}`)
  } catch {
    return []
  }
}

const gitLeitura = (pasta, args) => {
  try {
    return execFileSync('git', ['-C', pasta, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim()
  } catch {
    return null
  }
}

/**
 * Os repositórios do instantâneo (G30 §7): nome, pasta, branch da atividade, base, `baseSha` (o `origin/<base>`, ou a base local
 * sem remoto), `sha` (o commit da branch da atividade quando ela existe no clone E está à frente da base; senão `null`, e a árvore
 * se restaura aplicando os `diffs` sobre `baseSha`) e `diffs` (os `fases/fase-N.diff` gravados até o marco — num projeto com vários
 * repositórios cada diff traz os três com o prefixo do repositório; a restauração filtra por ele). `baseDe(atividade, repo)` vem do
 * bundle (`baseDoRepositorio`/`branchBaseDaAtividade`); sem ele, a base fica `null` e o sha também.
 */
export function repositoriosDoInstantaneo({ projeto, atividade, pasta, baseDe = () => null }) {
  const lista = projeto?.repositorios?.length
    ? projeto.repositorios.filter((r) => !r.somenteLeitura).map((r) => ({ nome: r.nome, pasta: r.pasta, repo: r }))
    : projeto?.pasta
      ? [{ nome: projeto.apelido ?? 'projeto', pasta: projeto.pasta, repo: null }]
      : []
  const diffs = diffsDasFases(pasta)
  return lista.map(({ nome, pasta: pastaDoClone, repo }) => {
    const branch = atividade?.branches?.[nome] ?? atividade?.branch ?? null
    let base = null
    try {
      base = baseDe(atividade, repo) ?? null
    } catch {
      base = null
    }
    const baseSha = base ? (gitLeitura(pastaDoClone, ['rev-parse', '--verify', '--quiet', `origin/${base}`]) || gitLeitura(pastaDoClone, ['rev-parse', '--verify', '--quiet', base])) : null
    const shaDaBranch = branch ? gitLeitura(pastaDoClone, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]) : null
    const sha = shaDaBranch && shaDaBranch !== baseSha ? shaDaBranch : null
    return { nome, pasta: pastaDoClone, branch, base, baseSha: baseSha || null, sha, diffs }
  })
}

/**
 * Grava o instantâneo de uma etapa (G30 §7): `instantaneos/<etapa>/atividade/` (cópia da pasta, ATÔMICA — pasta temporária ao
 * lado e `rename`) e `instantaneo.json`. Idempotente: a etapa que já tem instantâneo não é regravada (o 1º `entregar_para_qa` é
 * o marco, não o 2º depois de uma correção). Devolve `{ pasta, instantaneo }` ou `null` quando já existia.
 */
export function gravarInstantaneo({ etapa, teste, atividade, pasta, projeto, baseDe, agora = new Date() }) {
  const destino = join(teste.regua, 'instantaneos', etapa)
  if (existsSync(join(destino, 'instantaneo.json'))) return null
  mkdirSync(destino, { recursive: true })
  const temporaria = `${destino}.tmp-${process.pid}-${Date.now()}`
  rmSync(temporaria, { recursive: true, force: true })
  cpSync(pasta, join(temporaria, 'atividade'), { recursive: true })
  const instantaneo = {
    etapa,
    em: agora.toISOString(),
    slug: atividade.slug,
    estado: atividade.estado,
    referencia: teste.referencia,
    rodada: teste.rodada,
    repositorios: repositoriosDoInstantaneo({ projeto, atividade, pasta, baseDe })
  }
  writeFileSync(join(temporaria, 'instantaneo.json'), `${JSON.stringify(instantaneo, null, 2)}\n`, 'utf8')
  rmSync(destino, { recursive: true, force: true })
  renameSync(temporaria, destino)
  return { pasta: destino, instantaneo }
}

/**
 * Roda o `medir` sobre a pasta da atividade (G30 §5 itens 1 e 2): o `--json --gabarito` (vira `medicao.json`) e a saída de texto
 * (vira `MEDICAO.md`). Nunca lança: falha vira `{ erro }` nos dois, e a rodada fecha do mesmo jeito — medir a menos não é motivo
 * para deixar a atividade viva.
 */
export function medirRodada({ pasta, teste, home, base, cwd = process.cwd(), env = process.env }) {
  const medir = localizarMedir({ base, cwd })
  const gabarito = localizarGabarito(teste.referencia, { base, cwd, env, ate: teste.ate })
  if (!medir) return { medicao: null, texto: null, gabarito, erro: 'medir-atividade.mjs não está na pasta da ponte nem em scripts/' }
  const rodar = (extra) => {
    try {
      return execFileSync(process.execPath, [medir, ...extra, ...(gabarito ? ['--gabarito', gabarito] : []), pasta], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 64 * 1024 * 1024,
        env: { ...env, HOME: home, MIKOSHI_RAIZ: home }
      })
    } catch (err) {
      const saida = String(err?.stderr || err?.message || err).trim()
      throw new Error(saida.slice(0, 600))
    }
  }
  let medicao = null
  let texto = null
  let erro = null
  try {
    medicao = JSON.parse(rodar(['--json']))
  } catch (err) {
    erro = `medir --json: ${String(err?.message || err)}`
  }
  try {
    texto = rodar([])
  } catch (err) {
    erro = `${erro ? `${erro}; ` : ''}medir (texto): ${String(err?.message || err)}`
  }
  return { medicao, texto, gabarito, erro }
}

/**
 * Os dois textos da medição de uma rodada de teste (`medicao.json` e `MEDICAO.md`). Pura. Saiu do `fimDaRodada` em 15/11 para o
 * `npm run teste -- fechar` (rodada travada) gravar EXATAMENTE o mesmo que o fim normal grava.
 */
export function documentosDaMedicao({ teste, paradoEm, slug, m, em, fechadaAMao = false }) {
  // 15/11 (rodada 5): `fechadaAMao` separa, no medicao.json, a rodada fechada por `npm run teste -- fechar` (placar baixo por travar, não por fluxo ruim) das completas.
  const cabecalhoDaRodada = { referencia: teste.referencia, rodada: teste.rodada, desde: teste.desde, ate: teste.ate, paradoEm, slug, em, gabarito: m.gabarito, ...(fechadaAMao ? { fechadaAMao: true } : {}), ...(m.erro ? { erro: m.erro } : {}) }
  const medicaoJson = m.medicao ? { ...m.medicao, rodadaDeTeste: cabecalhoDaRodada } : { rodadaDeTeste: cabecalhoDaRodada }
  const medicaoMd =
    `# Medição — ${teste.referencia}, rodada ${teste.rodada}\n\n` +
    `- atividade: \`${slug}\`\n- desde: ${teste.desde} · até: ${teste.ate} · parou em: **${paradoEm}${fechadaAMao ? ' (fechada à mão)' : ''}**\n- gabarito: ${m.gabarito ?? 'não encontrado (sem placar)'}\n- medido em: ${em}\n` +
    (m.erro ? `- ⚠ a medição falhou: ${m.erro}\n` : '') +
    `\n## O que o medir disse\n\n\`\`\`\n${m.texto ?? '(sem saída)'}\n\`\`\`\n`
  return { medicaoJson, medicaoMd }
}

/** Grava `medicao.json` e `MEDICAO.md` em cada pasta (a da atividade e a da régua). Devolve o texto do erro, ou `null`. Nunca lança. */
export function gravarMedicaoDaRodada({ pastas, medicaoJson, medicaoMd }) {
  try {
    for (const dir of pastas) {
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'medicao.json'), `${JSON.stringify(medicaoJson, null, 2)}\n`, 'utf8')
      writeFileSync(join(dir, 'MEDICAO.md'), medicaoMd, 'utf8')
    }
    return null
  } catch (err) {
    return String(err?.message || err)
  }
}

/** git que lança (o `gitLeitura` engole o erro): o guardar-e-desfazer do fechamento precisa saber se cada passo deu certo. Devolve Buffer. */
function gitOuLanca(pasta, args) {
  return execFileSync('git', ['-C', pasta, ...args], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 512 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
}

/**
 * O que a rodada interrompida deixou NO CLONE, na branch dela (medido na rodada interrompida em 20/11: o dev estava no meio de uma edição, 6 arquivos
 * sujos, e o fechamento só avisava; o clone seguia na branch da rodada e travaria a próxima atividade de verdade do projeto). Roda ANTES de
 * `devolverClonesABase`, que se recusa a mexer em árvore suja: aqui o que sobrou vira patch na pasta da régua e a árvore volta ao HEAD, e o
 * `devolverClonesABase` encontra o clone limpo.
 *
 * Quem é "da rodada": só o clone que ESTÁ na branch da atividade (`atividade.branches[repo]`, ou `atividade.branch`). Clone em outra branch (ou
 * repositório que a rodada não tocou, sujo de antes) fica intocado: o `devolverClonesABase` segue só avisando, como sempre.
 * Arquivo NOVO não rastreado: o registro não diz quem o criou, só o mtime. Os de mtime posterior à `criadaEm` da atividade são da rodada (cópia
 * conferida byte a byte, depois apagado); os mais velhos ficam e são avisados.
 * NADA se desfaz sem o patch escrito e conferido (`git apply --check -R`, o que prova que ele reverte o que ele guarda): se qualquer passo falha, o clone fica como está.
 * Com `seco`, só lê (status) e diz o que faria. Nunca lança.
 */
export function guardarSobrasDosClones({ projeto, atividade, pastaDeGuarda, seco = false }) {
  const linhas = []
  const prefixo = seco ? '[seco] ' : ''
  const repos = (projeto?.repositorios?.length ?? 0) >= 2 ? projeto.repositorios.map((r) => ({ nome: r.nome, pasta: r.pasta })) : projeto?.pasta ? [{ nome: 'projeto', pasta: projeto.pasta }] : []
  const criada = Date.parse(atividade?.criadaEm ?? '')
  for (const { nome, pasta } of repos) {
    try {
      if (!pasta || gitLeitura(pasta, ['rev-parse', '--is-inside-work-tree']) !== 'true') continue
      const branchDaRodada = atividade?.branches?.[nome] ?? atividade?.branch ?? Object.values(atividade?.branches ?? {})[0]
      if (!branchDaRodada) continue
      const atual = gitLeitura(pasta, ['rev-parse', '--abbrev-ref', 'HEAD'])
      if (atual !== branchDaRodada) continue
      // Rastreados mudados (preparado ou não) e novos não rastreados, separados: `status --porcelain` repete o nome antigo nos renomeados.
      const nomesMudados = gitOuLanca(pasta, ['diff', 'HEAD', '--name-only', '-z']).toString('utf8').split('\0').filter(Boolean)
      const novos = gitOuLanca(pasta, ['ls-files', '--others', '--exclude-standard', '-z']).toString('utf8').split('\0').filter(Boolean)
      if (!nomesMudados.length && !novos.length) continue
      const rastreadosSujos = nomesMudados.length
      // Quais não rastreados são da rodada: mtime depois da criação da atividade (sem `criadaEm` legível, nenhum: na dúvida, não apaga).
      const daRodada = []
      const deAntes = []
      for (const rel of novos) {
        try {
          const st = lstatSync(join(pasta, rel))
          if (st.isFile() && Number.isFinite(criada) && st.mtimeMs >= criada) daRodada.push(rel)
          else deAntes.push(rel)
        } catch {
          deAntes.push(rel)
        }
      }
      const arquivoPatch = join(pastaDeGuarda, `${nome}.patch`)
      const pastaNovos = join(pastaDeGuarda, `${nome}-novos`)
      if (seco) {
        if (rastreadosSujos) linhas.push(`${prefixo}${nome}: na branch da rodada \`${atual}\` com ${rastreadosSujos} ${rastreadosSujos === 1 ? 'arquivo modificado' : 'arquivos modificados'}: guardaria o \`git diff HEAD\` em ${arquivoPatch}, conferiria que reverte limpo e devolveria a árvore ao HEAD`)
        if (daRodada.length) linhas.push(`${prefixo}${nome}: guardaria em ${pastaNovos} e apagaria ${daRodada.length} ${daRodada.length === 1 ? 'arquivo novo' : 'arquivos novos'} criado(s) pela rodada: ${daRodada.slice(0, 5).join(', ')}${daRodada.length > 5 ? ', …' : ''}`)
        if (deAntes.length) linhas.push(`${prefixo}⚠ ${nome}: ${deAntes.length} arquivo(s) novo(s) mais velho(s) que a atividade ou ilegíveis (${deAntes.slice(0, 5).join(', ')}): não tocaria; o clone continuaria na branch da rodada`)
        continue
      }
      let patchEscrito = null
      if (rastreadosSujos) {
        const patch = gitOuLanca(pasta, ['diff', 'HEAD', '--binary'])
        if (!patch.length) {
          linhas.push(`- ⚠ ${nome}: \`git diff HEAD\` veio vazio com a árvore suja, não desfiz nada (está em \`${atual}\`)`)
          continue
        }
        let destino = arquivoPatch
        for (let n = 2; existsSync(destino); n++) destino = join(pastaDeGuarda, `${nome}-${n}.patch`)
        mkdirSync(pastaDeGuarda, { recursive: true })
        writeFileSync(destino, patch)
        if (!readFileSync(destino).equals(patch)) throw new Error(`o patch gravado em ${destino} não confere com o diff`)
        gitOuLanca(pasta, ['apply', '--check', '-R', destino])
        patchEscrito = destino
      }
      const salvos = []
      for (const rel of daRodada) {
        const origem = join(pasta, rel)
        const copia = join(pastaNovos, rel)
        mkdirSync(dirname(copia), { recursive: true })
        cpSync(origem, copia)
        if (!readFileSync(origem).equals(readFileSync(copia))) throw new Error(`a cópia de ${rel} em ${copia} não confere`)
        salvos.push(rel)
      }
      // Só aqui, com patch e cópias conferidos, a árvore volta ao HEAD (preparado e não preparado) e os novos da rodada saem.
      if (patchEscrito) gitOuLanca(pasta, ['reset', '--hard', 'HEAD'])
      for (const rel of salvos) rmSync(join(pasta, rel), { force: true })
      if (patchEscrito) linhas.push(`- ${nome}: ${rastreadosSujos} ${rastreadosSujos === 1 ? 'arquivo modificado' : 'arquivos modificados'} na branch da rodada \`${atual}\` guardados em ${patchEscrito} (confere com \`git apply --check -R\`); árvore devolvida ao HEAD`)
      if (salvos.length) linhas.push(`- ${nome}: ${salvos.length} ${salvos.length === 1 ? 'arquivo novo criado' : 'arquivos novos criados'} pela rodada copiado(s) para ${pastaNovos} e apagado(s) do clone`)
      if (deAntes.length) linhas.push(`- ⚠ ${nome}: ${deAntes.length} arquivo(s) novo(s) mais velho(s) que a atividade ou ilegíveis (${deAntes.slice(0, 5).join(', ')}${deAntes.length > 5 ? ', …' : ''}): não sei se são da rodada, não toquei; o clone fica na branch da rodada até alguém decidir`)
    } catch (err) {
      const msg = String(err?.stderr?.toString?.() || err?.message || err).split('\n')[0]
      linhas.push(`${prefixo}- ⚠ ${nome}: não consegui guardar o que sobrou da rodada (${msg}); não desfiz nada, o clone fica como está`)
    }
  }
  return linhas
}

/**
 * A VPN que sobe quando a atividade abre (13/12, decisão do Jean, por projeto: `ligarNaAtividade` na tela Rede). Roda no começo de
 * toda sessão de atividade (a recebida que a web acabou de criar, a retomada, o relançamento): é o caminho por onde toda atividade
 * passa. Quem decide é `vpnNaAberturaDaAtividade` (ambiente.mjs): sem a opção, sem atividade viva ou com a VPN já de pé, nada.
 * Espera a subida (até ~1 min, só quando ela estava fora) para a primeira ferramenta já achar a rede. Nunca impede a sessão: o
 * vigia de 5 min tenta de novo. `carregar` só o teste troca.
 */
export async function ligarVpnNaAbertura(home, projeto, emitir, carregar = () => import(new URL('./ambiente.mjs', import.meta.url).href)) {
  if (!home || !projeto?.apelido || !projeto?.pasta) return null
  if (!atividadeViva(home, projeto.apelido)) return null
  // Sem ficha de VPN, nem carrega o ambiente.mjs: ele lê as variáveis de ambiente na carga, e a opção mora na ficha.
  if (!existsSync(join(home, 'acessos', projeto.apelido, 'vpn', 'config.json'))) return null
  try {
    const mod = await carregar()
    if (typeof mod?.vpnNaAberturaDaAtividade !== 'function') return null
    const r = await mod.vpnNaAberturaDaAtividade(projeto.pasta)
    if (r?.ligou || r?.ok === false || r?.desligadaAMao) emitir?.({ event: 'vpn-da-atividade', momento: 'abertura', ok: r.ok !== false, ligou: !!r.ligou, saida: String(r.saida ?? '').slice(0, 400) })
    return r
  } catch (err) {
    emitir?.({ event: 'vpn-da-atividade', momento: 'abertura', ok: false, ligou: false, saida: String(err?.message || err).slice(0, 400) })
    return null
  }
}

/**
 * A VPN da atividade no fechamento à mão. O fim normal (`derrubarVpnDaAtividade`, src/main/arquiteta.ts, depois de concluir/cancelar) chama
 * `vpnFimDaAtividade` do ambiente.mjs; o `fechar` não passa por lá (ele nunca tem uma sessão da Arquiteta, que é quem chama aquela função), e
 * a VPN subida sem timer ficava de pé até o vigia de 5 min (que só roda na ponte viva). `vpn` = `{ tipo(pastaDoProjeto), derrubar(pastaDoProjeto) }`
 * injetado pelo CLI (ambiente.mjs). Não derruba se OUTRA atividade viva do mesmo projeto existe (a VPN é do projeto). Nunca lança.
 * @returns {Promise<{ acao: 'sem-dependencia'|'sem-vpn'|'outra-atividade'|'derrubaria'|'derrubada'|'falhou', texto?: string }>}
 */
async function tratarVpn({ vpn, projeto, atividade, slug, home, seco }) {
  if (!vpn) return { acao: 'sem-dependencia' }
  try {
    const tipo = vpn.tipo(projeto.pasta)
    // openvpn3 e, desde 06/12, a snx-rs da DKT: as duas ficam de pé durante a atividade (ambiente.mjs, `garantirVpnDaAtividade`).
    if (tipo !== 'openvpn3' && tipo !== 'snx-rs') return { acao: 'sem-vpn', texto: `projeto sem VPN de atividade (${tipo})` }
    const outra = outraAtividadeViva(home, atividade?.apelido, slug)
    if (outra) return { acao: 'outra-atividade', texto: outra }
    if (seco) return { acao: 'derrubaria' }
    const r = await vpn.derrubar(projeto.pasta)
    return r?.ok === false ? { acao: 'falhou', texto: String(r.saida ?? '').slice(0, 200) } : { acao: 'derrubada', texto: String(r?.saida ?? '').slice(0, 200) }
  } catch (err) {
    return { acao: 'falhou', texto: String(err?.message || err).slice(0, 200) }
  }
}

function descricaoDaVpn(r) {
  switch (r.acao) {
    case 'sem-dependencia':
      return '⚠ VPN: este fechar não tem como derrubar a VPN (bundle antigo): confira à mão se ela ficou de pé'
    case 'sem-vpn':
      return `VPN: ${r.texto}, nada a derrubar`
    case 'outra-atividade':
      return `VPN: fica de pé, a atividade \`${r.texto}\` do mesmo projeto ainda está aberta`
    case 'derrubaria':
      return 'derrubaria a VPN da atividade (nenhuma outra atividade aberta do projeto)'
    case 'derrubada':
      return `VPN da atividade derrubada (${r.texto || 'sem saída'})`
    default:
      return `⚠ VPN: não consegui derrubar (${r.texto}); o vigia de 5 min a derruba, ou derrube à mão`
  }
}

/** O slug de outra atividade viva (fora registrada/concluida/cancelada) do mesmo projeto em `home/atividades`, ou null. A mesma regra do `atividadeViva` do ambiente.mjs. */
function outraAtividadeViva(home, apelido, slugDaRodada) {
  try {
    for (const d of readdirSync(join(home, 'atividades'), { withFileTypes: true })) {
      if (!d.isDirectory() || d.name === slugDaRodada) continue
      const a = lerJsonSeguro(join(home, 'atividades', d.name, 'atividade.json'))
      if (a?.apelido === apelido && !['registrada', 'concluida', 'cancelada'].includes(a.estado)) return typeof a.slug === 'string' ? a.slug : d.name
    }
  } catch {
    // sem pasta de atividades: nenhuma outra
  }
  return null
}

/**
 * 15/11 (rodada 3 da REIN): FECHA À MÃO uma rodada de teste travada (a Arquiteta num laço de cartões, a sessão da ponte morta), do jeito que
 * o fim da rodada da ponte (`fimDaRodada`) fecharia: derruba o ambiente, copia a sessão, marca `concluida` com `merge: 'nao-feito-teste'` e arquiva
 * (`concluirRodadaDeTeste`), devolve os clones à base (as branches ficam LOCAIS), mede (`medirRodada`), grava MEDICAO.md/medicao.json na pasta e na
 * régua e acrescenta a linha do REGUA.md com "fechada à mão: <motivo>". Chamada por `npm run teste -- fechar` (scripts/teste-regua.mjs), que recusa
 * antes se a sessão tmux da ponte está de pé. Tudo injetável (`svc`, `ferramentas`, `derrubarAmbiente`, `vpn`) para o teste seco; com `seco`, só diz o que faria.
 * @returns {Promise<{ ok: boolean, linhas: string[], pasta?: string, erro?: string }>}
 */
export async function fecharRodadaDeTesteTravada({ home, base, projeto, slug, motivo = 'rodada travada', seco = false, svc, ferramentas = {}, derrubarAmbiente = null, vpn = null, jsonlDaSessao = null, arquivoDaPergunta = null, agora = () => new Date() }) {
  const linhas = []
  const viva = join(home, 'atividades', slug)
  const arquivada = join(home, 'backlog', slug)
  const pastaAntes = existsSync(join(viva, 'atividade.json')) ? viva : existsSync(join(arquivada, 'atividade.json')) ? arquivada : null
  if (!pastaAntes) return { ok: false, linhas, erro: `não achei ${slug} em ${join(home, 'atividades')} nem em ${join(home, 'backlog')}` }
  const atividade = lerJsonSeguro(join(pastaAntes, 'atividade.json'))
  const teste = atividade?.teste
  if (!teste || typeof teste.referencia !== 'string' || !Number.isInteger(teste.rodada) || typeof teste.regua !== 'string') return { ok: false, linhas, erro: `${slug} não é uma rodada de teste (sem a marca teste no atividade.json)` }
  if (atividade.merge === 'nao-feito-teste' && pastaAntes === arquivada) return { ok: false, linhas, erro: `${slug} já está fechada (merge: nao-feito-teste, em ${arquivada})` }
  const paradoEm = typeof atividade.estado === 'string' && atividade.estado ? atividade.estado : 'travada'
  const nota = `fechada à mão: ${motivo}`
  const jaTemSessao = (() => {
    try {
      return statSync(join(pastaAntes, 'sessao.jsonl')).size > 0
    } catch {
      return false
    }
  })()
  const temJsonl = !!jsonlDaSessao && existsSync(jsonlDaSessao)
  if (seco) {
    linhas.push(`[seco] atividade ${slug} (estado ${atividade.estado}), referência ${teste.referencia}, rodada ${teste.rodada}, parada em "${paradoEm}"`)
    linhas.push(`[seco] derrubaria o ambiente da atividade (preview, cópia do banco e preview-cache de ${pastaAntes})`)
    linhas.push(jaTemSessao ? '[seco] a sessao.jsonl já está na pasta: não copiaria de novo' : temJsonl ? `[seco] copiaria a sessão de ${jsonlDaSessao} para ${join(pastaAntes, 'sessao.jsonl')} (cortada no início da atividade)` : '[seco] sem jsonl da sessão para copiar')
    linhas.push(pastaAntes === viva ? `[seco] marcaria ${slug} como concluida com merge: nao-feito-teste e a arquivaria em ${arquivada}` : '[seco] a atividade já está no backlog: só marcaria merge: nao-feito-teste')
    linhas.push(...guardarSobrasDosClones({ projeto, atividade, pastaDeGuarda: teste.regua, seco: true }))
    linhas.push('[seco] devolveria os clones à base (as branches da rodada ficam locais, sem push)')
    linhas.push(`[seco] ${descricaoDaVpn(await tratarVpn({ vpn, projeto, atividade, slug, home, seco: true }))}`)
    linhas.push(`[seco] mediria (medir --json --gabarito), gravaria MEDICAO.md e medicao.json na pasta e em ${teste.regua}`)
    linhas.push(`[seco] acrescentaria a linha da régua em ${join(home, 'regua', teste.referencia, 'REGUA.md')} com a observação "${nota}"`)
    return { ok: true, linhas, pasta: pastaAntes }
  }
  // 1. o ambiente cai ANTES de arquivar (o preview é achado pela pasta viva da atividade).
  if (derrubarAmbiente) {
    try {
      const relato = await derrubarAmbiente(pastaAntes)
      // 15/11 (Onda 0): "derrubado" só com a conferência feita (processo e contêineres do preview). Na rodada 5 o `fechar` disse "derrubado" com
      // o `preview.js` e duas cópias do banco ainda de pé. Sem relato (bundle antigo) a linha não afirma nada além do que o bundle fazia.
      if (relato && typeof relato.limpo === 'boolean') {
        linhas.push(relato.limpo ? `- ambiente da atividade derrubado e conferido (cópia do banco e preview-cache apagados): ${relato.resumo}` : `- ⚠ ambiente da atividade NÃO foi derrubado por inteiro — ${relato.resumo}. Rode o fechar de novo ou derrube à mão o que sobrou antes de abrir a próxima rodada`)
      } else linhas.push('- ambiente da atividade derrubado (sem conferência: o bundle não devolveu o relato)')
    } catch (err) {
      linhas.push(`- ⚠ não consegui derrubar o ambiente: ${String(err?.message || err)}`)
    }
  } else linhas.push('- ⚠ sem a função de derrubar o ambiente (bundle antigo): o ambiente não foi tocado')
  // 2. a sessão vai para a pasta (se ainda não foi), depois o estado: concluida sem merge, arquivada.
  if (!jaTemSessao && temJsonl) {
    copiarSessaoParaAtividade(pastaAntes, jsonlDaSessao)
    linhas.push('- sessão da ponte copiada para sessao.jsonl da atividade')
  }
  const fecho = svc.concluirRodadaDeTeste(slug, paradoEm)
  if (!fecho?.ok) return { ok: false, linhas, erro: `não consegui marcar a rodada como concluída: ${fecho?.mensagem ?? 'serviço de atividades indisponível'}` }
  linhas.push(`- ${fecho.mensagem}`)
  const pasta = fecho.pasta ?? arquivada
  // O cartão aberto da sessão morta vai junto com a atividade (como no fim normal), senão a web o mostra como pergunta sem atividade.
  try {
    if (arquivoDaPergunta && existsSync(arquivoDaPergunta) && existsSync(pasta)) {
      renameSync(arquivoDaPergunta, join(pasta, 'cartao-aberto-no-fim.json'))
      linhas.push('- cartão aberto guardado em cartao-aberto-no-fim.json')
    }
  } catch (err) {
    linhas.push(`- ⚠ não consegui tirar o cartão aberto de sessoes/: ${String(err?.message || err)}`)
  }
  // 3. o que a rodada deixou sujo na branch dela vira patch (e a árvore volta ao HEAD) ANTES de os clones voltarem à base: o `devolverClonesABase` não
  // mexe em árvore suja e, na rodada interrompida de 20/11, deixou o clone na branch da rodada com 6 arquivos modificados.
  linhas.push(...guardarSobrasDosClones({ projeto, atividade, pastaDeGuarda: teste.regua }))
  // os clones voltam à base; as branches ficam (locais).
  if (typeof ferramentas.devolverClonesABase === 'function') {
    try {
      const feitas = ferramentas.devolverClonesABase({ projeto, home, base }, atividade)
      linhas.push(...(feitas.length ? ['- clones depois do fechamento:', ...feitas.map((l) => `  ${l}`)] : ['- clones já na base']))
    } catch (err) {
      linhas.push(`- ⚠ não consegui devolver os clones à base: ${String(err?.message || err)}`)
    }
  } else linhas.push('- ⚠ sem devolverClonesABase (bundle antigo): os clones ficaram onde estão')
  // 3b. a VPN da atividade (sobe sem desligamento automático e só cai no fim dela) cai pelo mesmo caminho do fim normal.
  linhas.push(`- ${descricaoDaVpn(await tratarVpn({ vpn, projeto, atividade, slug, home, seco: false }))}`)
  // 4. medir e gravar, na atividade e na régua; a linha do REGUA.md.
  const m = medirRodada({ pasta, teste, home, base })
  const em = agora().toISOString()
  const { medicaoJson, medicaoMd } = documentosDaMedicao({ teste, paradoEm, slug, m, em, fechadaAMao: true })
  const falha = gravarMedicaoDaRodada({ pastas: [pasta, teste.regua], medicaoJson, medicaoMd })
  linhas.push(falha ? `- ⚠ não consegui gravar a medição: ${falha}` : `- medição gravada em ${pasta} e em ${teste.regua}${m.erro ? ` (⚠ a medição falhou: ${m.erro.slice(0, 120)})` : ''}`)
  try {
    const arquivoRegua = acrescentarNaRegua(home, teste.referencia, linhaDaRegua({ medicao: m.medicao, rodada: teste.rodada, paradoEm: `${paradoEm} (fechada à mão)`, commit: commitDaPlataforma(), juiz: juizGravadoNaRegua(teste.regua, home), nota }))
    linhas.push(`- linha da régua em ${arquivoRegua} (placar: ${m.medicao?.gabarito?.placar?.texto ?? 'sem gabarito'})`)
  } catch (err) {
    linhas.push(`- ⚠ não consegui escrever a linha da régua: ${String(err?.message || err)}`)
  }
  return { ok: true, linhas, pasta }
}

/**
 * O estado do modo teste desta sessão (ver `prepararModoTeste`, dentro de `main()`): `null` fora dele. `perguntar()` o consulta
 * em toda pergunta — a marca vale pelo DISCO (`atividade.json.teste` da viva) e, antes de a atividade existir (a PO na recebida),
 * pela marca do pedido.
 */
let modoTeste = null

const [, , modeloArg, sessaoArg, chaveArg] = process.argv

const BASE = join(process.env.HOME || '', 'mikoshi-ponte')
const SESSOES = join(BASE, 'sessoes')
// 16/11 (rodada 9, item 9): `total_cost_usd` de sessão retomada já traz o gasto de antes; o custo de cada perna é o total MENOS o último total da sessão.
const medidorDeCusto = medidorDaPonte(SESSOES)
const ARQUIVO_INTERROMPER = join(SESSOES, `${chaveArg}.interromper`)
const ARQUIVO_PERGUNTA = join(SESSOES, `${chaveArg}.pergunta.json`)
const ARQUIVO_RESPOSTA = join(SESSOES, `${chaveArg}.resposta.json`)
/** O aviso durável (item 2): o que sobra quando ela CONCLUI com o app fechado. */
const ARQUIVO_AVISO = join(SESSOES, `${chaveArg}.aviso.json`)
/** O recado do Jean para uma atividade em curso (item 4) — steering, não interrupção. */
const ARQUIVO_RECADO = join(SESSOES, `${chaveArg}.recado.json`)
// 17/11 (noite): a lista de repositórios com as regras que a web grava cada vez que o Jean salva as regras de um deles (`fichaMudou`).
const ARQUIVO_REPOSITORIOS = join(SESSOES, `${chaveArg}.repositorios.json`)

/**
 * 17/11 (noite, REIN, Ctrl-e acha o C7): a Arquiteta achou pela `simular_guarda` que a ficha só deixava escrever em `api/v1` do Ctrle e
 * pediu ao Jean para ampliar a regra. Ele salvou e respondeu o cartão; a guarda seguiu negando, porque esta ponte recebe a lista de
 * repositórios UMA vez, no pedido de abertura. A saída foi cancelar e reenviar o pedido: 12 minutos e três cartões.
 *
 * Aplica à lista que a sessão JÁ TEM (`atuais`, mexida no lugar: as ferramentas guardam o mesmo objeto) as REGRAS da lista nova
 * (`novos`, já validada): escrita só em, protegidos, merge do Jean, e o só leitura quando ele ENTRA. O que mudaria o chão da atividade
 * no meio dela não vale nesta sessão e é dito: repositório que entrou ou saiu, base trocada, só leitura retirado (a branch dele não foi
 * criada). Devolve o que mudou e o que ficou para a próxima, em frases para o agente. Pura fora a mutação de `atuais`. Exportada para o lab.
 */
export function aplicarRegrasRelidas(atuais, novos) {
  const mudancas = []
  const ignoradas = []
  const lista = (v) => (Array.isArray(v) ? v : [])
  const igual = (a, b) => JSON.stringify([...lista(a)].sort()) === JSON.stringify([...lista(b)].sort())
  const dizer = (v, vazio) => (lista(v).length ? lista(v).map((c) => `\`${c}\``).join(', ') : vazio)
  for (const atual of atuais) {
    const novo = novos.find((n) => n.nome === atual.nome && n.pasta === atual.pasta)
    if (!novo) {
      ignoradas.push(`${atual.nome} saiu da lista da ficha (nesta sessão ele segue como estava)`)
      continue
    }
    if (!igual(atual.escritaSoEm, novo.escritaSoEm)) {
      mudancas.push(`${atual.nome}: escrita só em ${dizer(novo.escritaSoEm, 'lugar nenhum em especial (o repositório inteiro)')} (antes: ${dizer(atual.escritaSoEm, 'o repositório inteiro')})`)
      if (lista(novo.escritaSoEm).length) atual.escritaSoEm = [...novo.escritaSoEm]
      else delete atual.escritaSoEm
    }
    if (!igual(atual.protegidos, novo.protegidos)) {
      mudancas.push(`${atual.nome}: arquivos protegidos agora: ${dizer(novo.protegidos, 'nenhum')}`)
      if (lista(novo.protegidos).length) atual.protegidos = [...novo.protegidos]
      else delete atual.protegidos
    }
    if (!!atual.mergeDoJean !== !!novo.mergeDoJean) {
      mudancas.push(`${atual.nome}: o merge ${novo.mergeDoJean ? 'passou a ser do Jean' : 'deixou de ser do Jean'}`)
      if (novo.mergeDoJean) atual.mergeDoJean = true
      else delete atual.mergeDoJean
    }
    // 19/12: sem copiar o campo, o "vale já" do conector (mudar_regras_do_repositorio) seria mentira para a atividade em curso.
    if (!!atual.baseAndaSozinha !== !!novo.baseAndaSozinha) {
      mudancas.push(`${atual.nome}: a base ${novo.baseAndaSozinha ? 'passou a receber commits de fora (se andar e juntar sem conflito, o merge é um merge commit da plataforma)' : 'deixou de ser marcada como a que anda sozinha (volta a exigir avanço rápido)'}`)
      if (novo.baseAndaSozinha) atual.baseAndaSozinha = true
      else delete atual.baseAndaSozinha
    }
    if (novo.somenteLeitura && !atual.somenteLeitura) {
      mudancas.push(`${atual.nome}: passou a ser só leitura`)
      atual.somenteLeitura = true
    } else if (!novo.somenteLeitura && atual.somenteLeitura) {
      ignoradas.push(`${atual.nome} deixou de ser só leitura na ficha (só vale na próxima atividade: a branch dele não foi criada nesta)`)
    }
    if ((novo.branchBase ?? '') !== (atual.branchBase ?? '')) ignoradas.push(`a base de ${atual.nome} mudou na ficha, de ${atual.branchBase ?? '?'} para ${novo.branchBase ?? '?'} (só vale na próxima atividade)`)
  }
  for (const novo of novos) if (!atuais.some((x) => x.nome === novo.nome && x.pasta === novo.pasta)) ignoradas.push(`${novo.nome} entrou na ficha agora (só participa da próxima atividade)`)
  return { mudancas, ignoradas }
}

/**
 * A leitura do arquivo que a web grava (`arq-<apelido>.repositorios.json`: `{ em, repositorios }`): devolve a lista crua quando ela é
 * MAIS NOVA que `desde` (a hora em que esta sessão leu a ficha pela última vez), senão `null`. JSON pela metade (a web no meio da
 * escrita) também dá `null`: a próxima chamada lê inteiro. Exportada para o lab.
 */
export function listaDeRepositoriosMaisNova(arquivo, desde) {
  if (!existsSync(arquivo)) return null
  let f
  try {
    f = JSON.parse(readFileSync(arquivo, 'utf8'))
  } catch {
    return null
  }
  if (typeof f?.em !== 'string' || !Array.isArray(f.repositorios) || !(f.em > desde)) return null
  return { em: f.em, repositorios: f.repositorios }
}

/**
 * O CARIMBO DE TEMPO (2026-09-04) — e por que ele nasce aqui.
 *
 * Até hoje só o evento `pergunta` levava hora, e por acidente: ele carrega o
 * `em` porque o mesmo objeto vira o `.pergunta.json`. Todo o resto chegava sem
 * marca, e quem lê — `trabalho.ts` — fabricava `Date.now()` no instante da
 * LEITURA. Isso é hora de leitura, não hora do fato: quando o `tail -F`
 * reconecta e relê o backlog, eventos separados por horas ganham o mesmo
 * instante e o espelho mente sobre quando as coisas aconteceram.
 *
 * Sem hora na origem também não existe duração por fase nem "maior silêncio" —
 * os dois sinais que faltavam para explicar POR QUE uma rodada ficou cara
 * (docs/PESQUISA-METODOLOGIA-2026-09.md, ponto 5).
 *
 * Este é o ponto ÚNICO de aplicação: `emitir: enviar` (mais abaixo), então tudo
 * o que o bundle `arquiteta.bundle.mjs` emite passa por aqui também. A única
 * linha do JSONL que continua sem `em` é o `processo-fim`, escrito pelo shell.
 *
 * O spread vem DEPOIS do carimbo de propósito: quem já traz `em` próprio (o
 * `pergunta`) continua vencendo, e o `tempoAteGateS` não muda de semântica.
 */
/**
 * G.25 §8, alavanca 2 (docs/G25-LENTIDAO-DA-ARQUITETA.md §8): o ouvinte de UM
 * TIRO do gate do plano — armado por `main()` só enquanto a perna atual ainda
 * está em Opus, e disparado bem aqui, dentro de `enviar()`, porque é
 * `enviar()` quem vê TODO evento que sai da sessão, inclusive os que nascem
 * dentro de `perguntar()` (é lá que o gate resolve).
 *
 * `tipo: 'gate-plano'` só tem UM emissor no contrato inteiro:
 * `opts.perguntar({ tipo: 'gate-plano', ... })` dentro de `aprovar_plano`
 * (`src/main/arquiteta.ts`) — nenhum outro `perguntar()` usa este tipo. Ouvir
 * por ELE, em vez de inspecionar o formato do `resumo` de `event: 'atividade'`
 * (que pertence a `atividades.ts`, território do R4b nesta mesma rodada),
 * mantém a troca de modelo funcionando mesmo que a forma do resumo mude por
 * baixo: o contrato do gate é desta ponte, não do lado de lá.
 *
 * `null` fora de uma perna que ainda pode trocar — nunca dispara duas vezes
 * (a segunda vez que o gate aparecer aprovado, se é que aparece de novo, não
 * há mais o que trocar).
 */
let ouvinteGatePlano = null

/**
 * G.25 §8, trilha de fundo (docs/G25-LENTIDAO-DA-ARQUITETA.md §7) — o
 * segundo ouvinte geral de `enviar()`, armado por `main()` para alimentar o
 * HISTORIADOR (`ponte/historiador.mjs`) nos três marcos que importam.
 *
 * Por que aqui e não no `for await` de `main()`: os eventos que marcam os
 * três momentos (`atividade`, `fase-fim`) nascem DENTRO dos handlers de
 * ferramenta do `arquiteta.bundle.mjs`, chamando `opts.emitir` (=`enviar`)
 * diretamente — não passam pelo `for await` sobre `queryAtual`, que só vê
 * `assistant`/`system`/`result` do PRÓPRIO SDK. `ferramenta-inicio`, por
 * outro lado, nasce no `for await` — mas passa por aqui do MESMO jeito
 * (`enviar()` é o único lugar que vê TODO evento, de qualquer origem), então
 * um ouvinte só, aqui, cobre os dois casos sem duplicar a lógica em dois
 * lugares.
 */
let ouvinteGeral = null

/**
 * G.25 §11 — o ouvinte do JUIZ (`criarOuvinteDoJuiz`, `ponte/juiz.mjs`),
 * hasteado à parte (não só dentro de `ouvinteGeral`) porque `main()` precisa
 * ler `ouvinteJuiz.encerramentoDetectado()` DEPOIS do laço principal, perto
 * de `acrescentarCaudaDaSessao()` — é ali que o juiz de fato dispara, não
 * mais dentro do ouvinte (ver o comentário de `criarOuvinteDoJuiz`).
 */
let ouvinteJuiz = null

/**
 * G.28 E8 — o ouvinte do ÍNDICE (`criarOuvinteDoIndice`, acima), armado por
 * `main()` só quando `abrirIndice()` conseguiu abrir o banco. Slot
 * SEPARADO de `ouvinteGeral` (não composto nele) de propósito: o item 2 do
 * pedido é explícito — "chama `projetarEvento` em `enviar()`... dentro de
 * try/catch; erro no índice NUNCA derruba a ponte" — e isolar o slot deixa
 * esse try/catch cobrir SÓ o índice, sem also engolir um erro real do
 * historiador/juiz (que já tratam os próprios erros por dentro).
 */
let ouvinteIndice = null
/** `true` depois do primeiro `indice-erro` desta sessão — "uma vez por sessão" (item 2 do pedido), não um `indice-erro` por evento. */
let avisouErroIndice = false

/**
 * Sessão nova por atividade (ver `devePedirSessaoNova`): `encerradaNaSessao` guarda a última atividade que
 * fechou (aviso `concluida`/`cancelada`) NESTA conversa; `sessaoNovaPendente` é a pergunta+resposta que o laço de
 * pernas de `main()` leva para a sessão nova; `contextoDaSessao` é o que `perguntar()` precisa para olhar o disco.
 */
let encerradaNaSessao = null
let sessaoNovaPendente = null
let contextoDaSessao = null

/**
 * G.29 (PLANO-G29 §3: "todos os eventos passam a carregar `ator` = papel"): o papel da perna corrente, que `enviar` carimba em
 * todo evento que NÃO traz o seu (o executor, o revisor e o observador chegam etiquetados por `rodarExecutor`, e a etiqueta
 * deles vence). `aplicarPerna` o atualiza a cada perna; na Arquiteta única (modos, atividade legada, papéis desligados) fica
 * 'arquiteta', como sempre foi.
 */
let atorCorrente = 'arquiteta'

/**
 * Item 8: quanto contexto cada sessão deste processo carrega (último `uso`) e se foi compactada (`contexto-podado`). É o que a guarda
 * de `decidirSessaoDaPerna` consulta ANTES de retomar a sessão da Arquiteta ou de forkar o techlead. O que veio de processos
 * anteriores está no jsonl (`contextoDeSessao`, em `main`).
 */
const contextoPorSessao = criarRastreadorDeContexto()

function enviar(msg) {
  // Carimbado UMA VEZ aqui — o `em` deste objeto (não o `msg` cru) é o que
  // vai para o stdout E para os ouvintes (`ouvinteIndice`/`ouvinteGeral`),
  // que precisam do carimbo para atribuir tempo aos eventos (G.28 E8: sem
  // isto, `projetarEvento` não saberia QUANDO o evento aconteceu).
  const completo = { em: new Date().toISOString(), ator: atorCorrente, ...msg }
  process.stdout.write(`${JSON.stringify(completo)}\n`)
  contextoPorSessao.ver(completo)
  if (completo.event === 'aviso' && (completo.tipo === 'concluida' || completo.tipo === 'cancelada') && completo.atividade?.slug) {
    encerradaNaSessao = { slug: completo.atividade.slug, tipo: completo.tipo }
  }
  if (ouvinteGatePlano && completo.event === 'resposta' && completo.tipo === 'gate-plano' && completo.aprovado === true) {
    const chamar = ouvinteGatePlano
    ouvinteGatePlano = null
    chamar()
  }
  if (ouvinteIndice) {
    try {
      ouvinteIndice(completo)
    } catch (err) {
      if (!avisouErroIndice) {
        avisouErroIndice = true
        // "sem texto" (mesma régua do historiador) — só a mensagem do erro,
        // nunca o evento que estava sendo projetado. Escrito direto no
        // stdout (não por `enviar()`, que é quem está no meio de rodar) —
        // mesmo carimbo de tempo, sem reentrância.
        process.stdout.write(
          `${JSON.stringify({ em: new Date().toISOString(), ator: atorCorrente, event: 'indice-erro', mensagem: String(err?.message || err).slice(0, 300) })}\n`
        )
      }
    }
  }
  if (ouvinteGeral) ouvinteGeral(completo)
}

/**
 * G.25 §8, alavanca 2 — o modelo da condução DEPOIS do gate do plano
 * aprovar: Sonnet 5 por padrão (gera ~2x mais rápido que Opus e custa um
 * quinto, docs/G25-LENTIDAO-DA-ARQUITETA.md §6), sobrescrito por
 * `MIKOSHI_ARQUITETA_MODELO_EXECUCAO` para quem quiser medir outro sem mexer
 * em código. Opus continua no plano (antes do gate) e no review final (sessão
 * separada, aberta por `revisar_mudanca` → `rodarExecutor` em `arquiteta.ts`,
 * que já fixa Opus e não é tocada aqui).
 */
export function modeloPosGate() {
  return process.env.MIKOSHI_ARQUITETA_MODELO_EXECUCAO || 'claude-sonnet-5-5'
}

let queryAtual = null
let iniciado = false
let foiInterrompido = false
let sessaoAtual = sessaoArg || null
/**
 * A resposta que o Jean deu para uma pergunta feita numa VIDA ANTERIOR desta
 * sessão (etapa 8.7a).
 *
 * Existe por um buraco concreto: a arquiteta espera a resposta polindo um
 * arquivo DENTRO do processo dela. Se o processo morre (VPS reiniciada, tmux
 * derrubado), a pergunta continua no disco, o Jean responde, e a resposta cai
 * num arquivo que ninguém mais lê — a atividade fica parada *parecendo
 * respondida*, que é pior do que parecer parada.
 *
 * Pré-semear o `.resposta.json` não resolveria: `perguntar()` apaga a resposta
 * velha ANTES de perguntar, justamente para que resposta atrasada não envenene
 * pergunta nova. Então a resposta vem pelo pedido, explícita, e é consumida
 * pela primeira pergunta DO MESMO TIPO — o tipo é a única checagem porque é a
 * que evita o acidente que importa: o ok de um plano ser lido como resposta a
 * outra dúvida qualquer.
 */
let respostaPrevia = null
/**
 * A MENSAGEM DO JEAN, LETRA POR LETRA — guardada para ser grudada no gate.
 *
 * A metade MEDIDA do conserto de §6.7: o `decisoes` do `aprovar_plano` obriga a
 * arquiteta a declarar o que decidiu sozinha, mas quem responde é ela — e o
 * defeito original foi justamente uma escolha que não chegou ao gate. Este
 * texto não passa por ela: sai daqui, literal, e é por ele que o Jean vê a
 * distância entre o que pediu e o que ela entendeu. Foi assim que o "projeto
 * mikoshi-ponte" (ele tinha dito outro) apareceu no primeiro ciclo real — e só
 * porque quem lia o gate tinha a mensagem dele ao lado.
 *
 * ## Por que é um campo PRÓPRIO, e não mais o `pedido` (item 12, 2026-09-05)
 *
 * Até hoje isto era o `pedido` do hand-off, e a garantia furava uma camada
 * acima de onde tinha sido construída. O `pedido` é escrito por um modelo: a
 * Mikoshi local, em Haiku, ao chamar `entregar_a_arquiteta`. No primeiro uso no
 * laboratório o gate mostrou, sob o título "O pedido, como o Jean escreveu", um
 * texto REESCRITO — com um caminho (`~/.tarefas.json`) que ele nunca digitou e
 * uma cláusula acrescentada. A arquiteta chegou a escrever no gate que não
 * tinha aberto "o arquivo real do Jean", preocupada com um arquivo que só
 * existia porque a paráfrase o inventou (docs/QUESTOES-8.7c.md).
 *
 * A ponte não errou — ela grudou fielmente o que recebeu. Literal em relação ao
 * hand-off não é literal em relação ao Jean. Então o texto passou a viajar num
 * campo que NENHUM modelo escreve (`mensagemJeanBase64`), copiado pelo app da
 * mensagem que o Jean digitou/falou, antes de qualquer turno. É a recomendação
 * extrativa da pesquisa (arXiv 2603.18043): preservar os tokens originais
 * verbatim, em vez de comprimir por reescrita.
 *
 * **Sem fallback para o `pedido`, de propósito.** Se o campo não vier, o gate
 * sai sem o bloco. Um bloco que às vezes é a palavra dele e às vezes é a
 * paráfrase de um modelo é pior que bloco nenhum: quem lê não teria como saber
 * qual dos dois está vendo, e é exatamente por acreditar nele que o Jean toma a
 * decisão do gate.
 */
let mensagemDoJean = ''

/** O teto do comando de um cartão de escrita (o pedido ao executor tem teto próprio, menor; este é o do cartão). */
export const TETO_DO_COMANDO_DA_ACAO = 60_000

/** A origem do envio num cartão (B3b): relativa à casa, em `projetos/<apelido>/<pasta>[/…]` ou `atividades/<slug>/provas[/…]`, segmentos simples; a MESMA régua de `RE_ORIGEM_DO_ENVIO` (src/main/escritasNaVps.ts) e do executor. */
const RE_ORIGEM_DA_ACAO = /^(?:projetos\/[A-Za-z0-9_][A-Za-z0-9._-]*\/[A-Za-z0-9_][A-Za-z0-9._-]*(?:\/[A-Za-z0-9_][A-Za-z0-9._-]*)*|atividades\/[A-Za-z0-9_][A-Za-z0-9._-]*\/provas(?:\/[A-Za-z0-9_][A-Za-z0-9._-]*)*)$/

/** B4: o destino de um passo `enviar`, como no envio avulso: absoluto, só `[A-Za-z0-9_./-]`, sem `..`, até 300 caracteres. */
const destinoDaAcaoValido = (d) => typeof d === 'string' && d.length <= 300 && /^\/[A-Za-z0-9_./-]+$/.test(d) && !d.split('/').includes('..')

/** B4: a parte de `acaoDoCartaoValida` do plano. Devolve o objeto limpo ou `null`. Cada conferência leva só os campos que a ferramenta recebe, com o tipo certo. */
function acaoDePlanoValida(acao, ambiente, pasta) {
  const { passos, conferir, digests } = acao
  if (!Array.isArray(passos) || passos.length < 1 || passos.length > 25) return null
  const passosLimpos = []
  let envios = 0
  for (const p of passos) {
    if (p?.tipo === 'comando') {
      if (typeof p.comando !== 'string' || !p.comando.trim() || p.comando.length > TETO_DO_COMANDO_DA_ACAO) return null
      passosLimpos.push({ tipo: 'comando', comando: p.comando })
    } else if (p?.tipo === 'enviar') {
      if (typeof p.origem !== 'string' || p.origem.length > 300 || !RE_ORIGEM_DA_ACAO.test(p.origem) || !destinoDaAcaoValido(p.destino)) return null
      passosLimpos.push({ tipo: 'enviar', origem: p.origem, destino: p.destino })
      envios++
    } else return null
  }
  if (!Array.isArray(digests) || digests.length !== envios || digests.some((d) => typeof d !== 'string' || !/^[0-9a-f]{32}$/.test(d))) return null
  if (!Array.isArray(conferir) || conferir.length > 5) return null
  const conferirLimpo = []
  for (const c of conferir) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) return null
    const temComando = typeof c.comando === 'string' && c.comando.trim() !== ''
    const temUrl = typeof c.url === 'string' && c.url.trim() !== ''
    // Exatamente um entre comando e url, como a guarda da ponte exige: conferência torta não vira cartão que o executor não saberia ler.
    if (temComando === temUrl || (c.comando !== undefined && !temComando) || (c.url !== undefined && !temUrl)) return null
    if ((temComando ? c.comando : c.url).length > TETO_DO_COMANDO_DA_ACAO) return null
    if (c.esperado_texto !== undefined && (typeof c.esperado_texto !== 'string' || c.esperado_texto.length > TETO_DO_COMANDO_DA_ACAO)) return null
    if (c.esperado_status !== undefined && !(Number.isInteger(c.esperado_status) && c.esperado_status >= 100 && c.esperado_status <= 599)) return null
    if (c.esperado_vazio !== undefined && c.esperado_vazio !== true) return null
    conferirLimpo.push({
      ...(temComando ? { comando: c.comando } : { url: c.url }),
      ...(c.esperado_texto !== undefined ? { esperado_texto: c.esperado_texto } : {}),
      ...(c.esperado_status !== undefined ? { esperado_status: c.esperado_status } : {}),
      ...(c.esperado_vazio === true ? { esperado_vazio: true } : {})
    })
  }
  // `opcoes` é obrigatória e só leva `reloadDepoisDosPassos` (booleano): é a única coisa que a instância escolhe no pedido, e o dono a aprova junto do resto.
  const o = acao.opcoes
  if (!o || typeof o !== 'object' || Array.isArray(o) || typeof o.reloadDepoisDosPassos !== 'boolean') return null
  return { funcao: 'plano', ambiente, pasta, passos: passosLimpos, conferir: conferirLimpo, digests, opcoes: { reloadDepoisDosPassos: o.reloadDepoisDosPassos } }
}

/**
 * B3a/B3b: a forma do campo `acao` de um cartão — o que o Executar deste cartão autoriza, para o executor do notebook conferir. `pasta` é a do projeto
 * RELATIVA à casa (com `/`, sem `..`), como a leitura por procuração já manda. Três formas (cada uma com o seu `funcao`):
 *  - `{ funcao: 'escrita', ambiente, pasta, comando }`;
 *  - `{ funcao: 'envio', ambiente, pasta, origem, destino, digest, arquivos, bytes }` (`origem` relativa à casa; `digest` é o md5 de 32 letras de `impressaoDigitalLocal`);
 *  - `{ funcao: 'dados-de-teste', ambiente, pasta, operacao: 'criar' | 'limpar' }` (os comandos NÃO vão: quem decide quais rodam é a ficha da VPS);
 *  - `{ funcao: 'plano', ambiente, pasta, passos, conferir, digests, opcoes: { reloadDepoisDosPassos } }` (B4, o cartão "Executar o plano"): `passos` são SÓ os que tocam o servidor, `{ tipo: 'comando', comando }`
 *    ou `{ tipo: 'enviar', origem, destino }` (origem como a do envio); `conferir`, as conferências como a ferramenta as recebe (snake_case); `digests`, a impressão digital
 *    de cada `enviar`, na ordem; `opcoes`, a opção que a instância escolhe no pedido. Os mesmos que vão no pedido à VPS: o executor confere o texto que o dono leu contra eles.
 * Devolve o objeto limpo (só os campos da forma) ou `null` se a forma não fecha.
 */
export function acaoDoCartaoValida(acao) {
  if (!acao || typeof acao !== 'object' || Array.isArray(acao)) return null
  const { funcao, ambiente, pasta } = acao
  if (funcao !== 'escrita' && funcao !== 'envio' && funcao !== 'dados-de-teste' && funcao !== 'plano') return null
  if (typeof ambiente !== 'string' || !ambiente.trim() || ambiente.length > 200) return null
  if (typeof pasta !== 'string' || !pasta.trim() || pasta.length > 1000 || pasta.startsWith('/') || pasta.split('/').includes('..')) return null
  if (funcao === 'escrita') {
    const { comando } = acao
    if (typeof comando !== 'string' || !comando.trim() || comando.length > TETO_DO_COMANDO_DA_ACAO) return null
    return { funcao, ambiente, pasta, comando }
  }
  if (funcao === 'plano') return acaoDePlanoValida(acao, ambiente, pasta)
  if (funcao === 'dados-de-teste') {
    const { operacao } = acao
    if (operacao !== 'criar' && operacao !== 'limpar') return null
    return { funcao, ambiente, pasta, operacao }
  }
  const { origem, destino, digest, arquivos, bytes } = acao
  if (typeof origem !== 'string' || origem.length > 300 || !RE_ORIGEM_DA_ACAO.test(origem)) return null
  if (typeof destino !== 'string' || destino.length > 300 || !/^\/[A-Za-z0-9_./-]+$/.test(destino) || destino.split('/').includes('..')) return null
  if (typeof digest !== 'string' || !/^[0-9a-f]{32}$/.test(digest)) return null
  if (!Number.isInteger(arquivos) || arquivos < 1 || !Number.isSafeInteger(bytes) || bytes < 0) return null
  return { funcao, ambiente, pasta, origem, destino, digest, arquivos, bytes }
}

/**
 * O canal de pergunta (§C da 8.4b).
 *
 * Duas saídas para o mesmo pedido, e as duas importam:
 *  - o **evento** no JSONL, que a Mikoshi vê na hora se estiver acompanhando;
 *  - o **arquivo**, que é o que sobra quando ela não está. Sem ele, uma
 *    pergunta feita com o app fechado só existiria numa linha do meio de um
 *    arquivo de log, e o Jean nunca saberia que alguém o espera.
 *
 * A resposta volta por arquivo, no mesmo padrão do sentinela do `interromper`
 * — e quem apaga é este lado, o que serve de confirmação de que chegou.
 */
export function perguntar({ tipo, texto, frase, opcoes, recomendacao, fases, decisoes, repositorios, spec, natureza, rotulo, conferencia, conferenciaDoChat, prazoMs, acao }) {
  const id = `${Date.now()}`
  // B3a: `perguntaId` volta junto da resposta para a ferramenta poder citar ESTE cartão no pedido à VPS (o executor confere o cartão pelo id).
  const comId = (resposta) => ({ ...resposta, perguntaId: id })
  if (respostaPrevia && respostaPrevia.tipo === tipo) {
    const previa = respostaPrevia
    respostaPrevia = null // uma vez só: a segunda pergunta é pergunta de verdade
    const resposta = { texto: String(previa.texto ?? ''), aprovado: previa.aprovado === true }
    enviar({ event: 'resposta', id, tipo, ...resposta, previa: true })
    return Promise.resolve(comId(resposta))
  }
  // O pedido literal vai nos dois gates do entendimento: a SPEC é onde a
  // distância entre o pedido e o que ela entendeu mais importa
  // (docs/PLANO-GATE-SPEC.md D4).
  // 24/10: o bloco é o da atividade DESTE gate — `pedidoDoGate` troca a mensagem da sessão pelo objetivo quando a
  // atividade foi assumida de uma registrada (ver o comentário lá).
  const pedidoDoBloco = tipo === 'gate-plano' || tipo === 'gate-spec' ? pedidoDoGate(contextoDaSessao?.home, contextoDaSessao?.apelido, mensagemDoJean) : null
  const corpo = pedidoDoBloco ? `${texto}\n\n---\n\n**${pedidoDoBloco.titulo}:**\n\n> ${pedidoDoBloco.texto.replace(/\n/g, '\n> ')}` : texto
  // G.15 (d): `frase` viaja ao lado do `texto` completo — é o que o PC fala
  // na hora, sem turno de modelo (ver o comentário de `Pergunta.frase` em
  // arquiteta.ts). `...(frase ? { frase } : {})` porque um bundle ANTERIOR a
  // esta mudança nunca manda o campo, e `frase: undefined` viraria uma chave
  // vazia no JSON em vez de simplesmente não existir.
  //
  // G.17 §A: `opcoes`/`recomendacao` seguem o MESMO molde — só em
  // `perguntar_ao_jean` (nunca em `aprovar_plano`, que não os manda), e
  // ausentes numa sessão presa a um bundle anterior a esta etapa. Gravados
  // no `.pergunta.json` e no evento `pergunta` do JSONL, para a tela montar
  // o cartão com os botões sem precisar voltar até a arquiteta.
  //
  // G.24 §3.D: `fases`/`decisoes` seguem o MESMO molde — só em `aprovar_plano`
  // (nunca em `perguntar_ao_jean`, que não os manda), ausentes numa sessão
  // presa a um bundle anterior a esta etapa.
  // 14/12: o PRAZO da pergunta (`perguntar_ao_jean` com `recomendacao`, ver `prazo-da-pergunta.ts`): passado ele, o cartão fecha e a Arquiteta segue a
  // recomendação. Só `tipo: 'pergunta'` (um gate nunca vence) e nunca na rodada de teste, onde o dublê já responde em 20 s. Sessão que morre durante o
  // prazo (VPS reiniciada, tmux derrubado) NÃO é tratada: o temporizador morre com o processo e o `.pergunta.json` fica esperando o Jean, como antes do prazo.
  // B3a: `acao` (o que a aprovação deste cartão autoriza, hoje só a escrita no ambiente do cliente) vai tal qual no `.pergunta.json` e no evento,
  // para o executor do notebook conferi-lo contra o texto que o dono leu. Malformada NÃO entra no cartão (cartão sem `acao` nunca autoriza nada).
  const acaoDoCartao = acao === undefined ? null : acaoDoCartaoValida(acao)
  if (acao !== undefined && !acaoDoCartao) enviar({ event: 'aviso', tipo: 'cartao-acao', texto: 'o campo `acao` do cartão está malformado e foi descartado: o cartão sai sem ele (nada será autorizado por ele).' })
  const prazoDaPergunta = tipo === 'pergunta' && Number.isFinite(prazoMs) && prazoMs > 0 && !(modoTeste?.atual() ?? null) ? Math.round(prazoMs) : null
  const pergunta = {
    id,
    tipo,
    // 30/10 (pedido do Jean): o cartão diz QUEM pede — o papel da perna que chamou. O evento já levava `ator` pelo `enviar`;
    // o `.pergunta.json` que a web lê, não. Sem a perna (ponte antiga ou pergunta solta), a tela deduz pelo tipo.
    ...(atorCorrente ? { ator: atorCorrente } : {}),
    // 30/10: a natureza e o rótulo que a ferramenta declarou (aprovação, permissão, confirmação, pergunta, replanejamento) — a web
    // os mostra no cabeçalho do cartão; sem eles (bundle anterior), ela deduz pela forma.
    ...(natureza ? { natureza } : {}),
    ...(rotulo ? { rotulo } : {}),
    texto: corpo,
    ...(frase ? { frase } : {}),
    ...(opcoes ? { opcoes } : {}),
    ...(recomendacao ? { recomendacao } : {}),
    ...(acaoDoCartao ? { acao: acaoDoCartao } : {}),
    ...(fases ? { fases } : {}),
    ...(decisoes ? { decisoes } : {}),
    // docs/PLANO-MERGE-MULTI-REPO.md §2.3: só no `gate-merge` — o que entra em cada base.
    ...(repositorios ? { repositorios } : {}),
    // docs/PLANO-GATE-SPEC.md §2.3: no `gate-spec` (e no `gate-plano` fundido) — a SPEC estruturada para o cartão.
    ...(spec ? { spec } : {}),
    // 14/11 (ponto 3, mudança 1): `pedir` — a web segura o cartão até o chat conferir e, se ele recomenda devolver, devolve sozinha
    // (`respondidoPor: 'chat'`); `feita` — o cartão de depois, com os pontos e a resposta do emissor em `conferenciaDoChat`.
    ...(conferencia === 'pedir' || conferencia === 'feita' ? { conferencia } : {}),
    ...(conferenciaDoChat ? { conferenciaDoChat } : {}),
    ...(prazoDaPergunta ? { venceEm: new Date(Date.now() + prazoDaPergunta).toISOString() } : {}),
    em: new Date().toISOString()
  }
  try {
    // A resposta de uma pergunta anterior que ficou para trás envenenaria
    // esta: some antes de perguntar.
    rmSync(ARQUIVO_RESPOSTA, { force: true })
    writeFileSync(ARQUIVO_PERGUNTA, JSON.stringify(pergunta, null, 2), 'utf8')
  } catch (err) {
    // Sem arquivo a pergunta ainda vai pelo evento — degradar é melhor que parar.
    enviar({ event: 'erro', mensagem: `não consegui gravar a pergunta: ${String(err)}` })
  }
  enviar({ event: 'pergunta', ...pergunta })

  // G30 §4 — o DUBLÊ DO JEAN. A pergunta já está no disco e no JSONL (a web mostra o cartão, a Frequência mostra o gate);
  // numa rodada de teste a própria ponte grava a resposta depois de `ritmoDoDubleMs`, pela tabela de `respostaDoDuble`. A marca
  // vale pelo disco (`atividade.json.teste`) ou, antes de a atividade existir, pelo pedido — ver `modoTeste.atual()`.
  const testeDaRodada = modoTeste?.atual() ?? null
  // G30 §7, o 5º marco: `concluir_atividade` aceito até o cartão do fim (gate do merge, ou gate da conclusão quando não há o que
  // mergear) — o instantâneo `revisao-fechada` sai ANTES de o dublê responder, com a pasta como o fechamento a deixou.
  if (testeDaRodada && (tipo === 'gate-merge' || tipo === 'gate-conclusao')) modoTeste.instantaneo('revisao-fechada')
  const duble = testeDaRodada ? respostaDoDuble(pergunta, testeDaRodada) : null
  if (duble?.acao === 'parar') {
    // `ate` é a etapa deste cartão: ninguém responde. A ponte fecha a rodada (§5), que leva o `.pergunta.json` para a pasta
    // arquivada (`cartao-aberto-no-fim.json`), e a ferramenta volta sem aprovação para a perna terminar.
    enviar({ event: 'duble', tipo, decisao: 'parar', texto: duble.motivo })
    return modoTeste.fimDaRodada(String(testeDaRodada.ate)).then(() => comId({
      texto: `${TEXTO_SEM_MERGE}: a rodada de teste parou em "${testeDaRodada.ate}" com este cartão aberto para o Jean — a ponte já mediu, gravou a régua e arquivou a atividade. Não há mais nada a fazer: encerre o turno.`,
      aprovado: false
    }))
  }

  return new Promise((resolve) => {
    let resolvido = false
    // G.15 (g): fs.watch na pasta reage assim que `.resposta.json` aparece; o
    // poll de 5s abaixo é só a reserva (ver o comentário de POLL_DE_RESERVA_MS).
    let watcher = null
    try {
      if (existsSync(SESSOES)) watcher = watch(SESSOES, () => tentarLer())
    } catch {
      // sem watch (pasta sumiu, FS sem suporte): sobra o poll de reserva
    }
    const poll = setInterval(() => tentarLer(), POLL_DE_RESERVA_MS)
    poll.unref()
    // G30 §4: o ritmo do dublê — 20 s por cartão (decisão 4), para a web mostrar o gate e a resposta e o `medir` descontar.
    // Se o Jean responder antes (a web grava a `.resposta.json` dele), vale a dele e o dublê fica quieto. Sem `unref()` de
    // propósito: é o dublê quem segura o processo até responder, como o Jean seguraria.
    let temporizadorDoDuble = null
    if (duble?.acao === 'responder') {
      temporizadorDoDuble = setTimeout(() => {
        temporizadorDoDuble = null
        if (resolvido || existsSync(ARQUIVO_RESPOSTA)) return
        try {
          writeFileSync(ARQUIVO_RESPOSTA, JSON.stringify({ id, ...duble.resposta, respondidoPor: 'duble', em: new Date().toISOString() }, null, 2), 'utf8')
          enviar({ event: 'duble', tipo, decisao: duble.decisao, texto: duble.motivo })
        } catch (err) {
          enviar({ event: 'erro', mensagem: `o dublê não conseguiu gravar a resposta: ${String(err)}` })
          return
        }
        tentarLer()
      }, testeDaRodada.ritmoDoDubleMs)
    }
    // 14/12: o vencimento. Relê ANTES de vencer: a resposta (ou o pedido de cancelamento) que chegou no instante do prazo vale, e o Jean nunca
    // perde para o relógio. Quem "responde" é o prazo, e o evento diz isso (`respondidoPor: 'prazo'`), para a medição e a tela não o contarem como ele.
    let temporizadorDoPrazo = null
    if (prazoDaPergunta) {
      temporizadorDoPrazo = setTimeout(() => {
        temporizadorDoPrazo = null
        if (resolvido) return
        tentarLer()
        if (resolvido) return
        resolvido = true
        parar()
        rmSync(ARQUIVO_RESPOSTA, { force: true })
        rmSync(ARQUIVO_PERGUNTA, { force: true })
        const minutos = prazoDaPergunta / 60_000
        const resposta = { texto: `O prazo de ${Number.isInteger(minutos) ? minutos : minutos.toFixed(1)} min venceu sem resposta do Jean: a Arquiteta segue a recomendação${recomendacao ? ` ("${recomendacao}")` : ''}. Não é resposta dele.`, aprovado: false, porPrazo: true }
        enviar({ event: 'resposta', id, tipo, texto: resposta.texto, aprovado: false, respondidoPor: 'prazo' })
        resolve(comId(resposta))
      }, prazoDaPergunta)
    }
    function parar() {
      clearInterval(poll)
      if (temporizadorDoPrazo) clearTimeout(temporizadorDoPrazo)
      if (temporizadorDoDuble) clearTimeout(temporizadorDoDuble)
      try {
        watcher?.close()
      } catch {
        // já fechado ou nunca abriu — sem consequência
      }
    }
    function tentarLer() {
      if (resolvido) return
      // 08/12: o pedido de cancelamento não espera o cartão ser respondido (cada resposta à QA sem ferramenta gerava outro cartão, e o
      // pedido nunca era lido). O cartão sai, e a resposta diz que foi o cancelamento. Quem pode cancelar recebe o pedido aqui e ele sai
      // do disco; quem não pode deixa o pedido para a perna da Arquiteta, que a ponte abre no fim deste turno.
      const cancelamento = pedidoDeCancelamentoPendente()
      if (cancelamento) {
        resolvido = true
        parar()
        rmSync(ARQUIVO_RESPOSTA, { force: true })
        rmSync(ARQUIVO_PERGUNTA, { force: true })
        if (!pernaSemCancelar()) consumirPedidoDeCancelamento()
        enviar({ event: 'resposta', id, tipo, texto: cancelamento, aprovado: false, respondidoPor: 'cancelamento' })
        resolve(comId({ texto: cancelamento, aprovado: false, cancelamento: true }))
        return
      }
      if (!existsSync(ARQUIVO_RESPOSTA)) return
      let r
      try {
        r = JSON.parse(readFileSync(ARQUIVO_RESPOSTA, 'utf8'))
      } catch {
        return // escrita no meio: tenta de novo no próximo evento/tique
      }
      // Resposta de OUTRA pergunta (o Jean respondeu tarde a algo já resolvido)
      // não pode ser lida como resposta desta.
      if (r.id && r.id !== id) return
      resolvido = true
      parar()
      rmSync(ARQUIVO_RESPOSTA, { force: true })
      rmSync(ARQUIVO_PERGUNTA, { force: true })
      const resposta = { texto: String(r.texto ?? ''), aprovado: r.aprovado === true }
      // PENDENCIAS-V2 item 15: as respostas às perguntas da PO no gate da SPEC (`respostas: { id: texto }`, gravadas pela web no
      // `.resposta.json`) voltam a `aprovar_spec` junto com o ok. Só strings não vazias; qualquer outra forma é ignorada.
      if (r.respostas && typeof r.respostas === 'object' && !Array.isArray(r.respostas)) {
        const limpas = Object.fromEntries(Object.entries(r.respostas).filter(([k, v]) => typeof k === 'string' && typeof v === 'string' && v.trim()).map(([k, v]) => [k, v.trim()]))
        if (Object.keys(limpas).length) resposta.respostas = limpas
      }
      // 14/11 (ponto 3, mudança 1): a devolução da conferência é do chat (só num cartão `pedir`, que o Jean ainda não viu). A ferramenta
      // do ok a trata como volta ao emissor, não como devolução do Jean.
      const doChat = r.respondidoPor === 'chat' && conferencia === 'pedir' && resposta.aprovado !== true
      if (doChat) resposta.porChat = true
      // G30 §4: a resposta do dublê sai no JSONL com `respondidoPor: 'duble'` — é por isto que o `medir` separa "esperas pelo
      // Jean" (zero numa rodada de teste) de "ritmo do dublê", e a web mostra "respondido pelo dublê". A do Jean segue sem o campo.
      enviar({ event: 'resposta', id, tipo, ...resposta, ...(r.respondidoPor === 'duble' ? { respondidoPor: 'duble' } : doChat ? { respondidoPor: 'chat' } : {}) })
      // Uma atividade fechou aqui e esta pergunta é a conversa seguinte: o laço de pernas abre sessão nova.
      if (tipo === 'pergunta' && contextoDaSessao && devePedirSessaoNova({ modo: contextoDaSessao.modo, encerrada: encerradaNaSessao, viva: atividadeViva(contextoDaSessao.home, contextoDaSessao.apelido) })) {
        sessaoNovaPendente = { encerrada: encerradaNaSessao, pergunta: texto, resposta: resposta.texto }
      }
      resolve(comId(resposta))
    }
  })
}

/**
 * O canal de AVISO (item 2 de docs/PONTOS-FRACOS-ARQUITETA.md) — irmão do
 * `perguntar`, e de propósito quase igual a ele.
 *
 * O buraco que ele fecha: a pergunta sobrevive ao app fechado porque vira
 * ARQUIVO; a conclusão não virava nada. A atividade fechava, a pasta migrava
 * para `~/backlog/`, o vigia parava de olhar (atividade concluída é ignorada) e
 * o Jean só descobria abrindo o app e reparando na falta.
 *
 * As mesmas duas saídas da pergunta, pelo mesmo motivo: o **evento**, que a
 * Mikoshi vê na hora se estiver acompanhando, e o **arquivo**, que é o que
 * sobra quando ela não está. Quem apaga é o lado do app, DEPOIS de entregar —
 * é assim que a entrega fica confirmada (transactional outbox, ver
 * docs/SOLUCOES-PONTOS-FRACOS.md §2).
 *
 * Diferença única para o `perguntar`: aqui não se espera nada. Avisar não é
 * perguntar — a atividade já acabou, não há o que aguardar.
 */
function avisar({ tipo, atividade, texto, frase, boletim, ...extras }) {
  const aviso = {
    id: `${Date.now()}`,
    tipo,
    em: new Date().toISOString(),
    atividade,
    texto: String(texto ?? ''),
    // G.15 (d): mesma regra da `pergunta` acima — só entra a chave quando
    // veio frase de verdade (`concluir_atividade`/`cancelar_atividade`, que
    // agora a exigem); `parada`/`conflito` nunca mandam.
    ...(frase ? { frase } : {}),
    // G.24 §3.C: idem — só `concluir_atividade` manda `boletim`.
    ...(boletim ? { boletim } : {}),
    // G30 §5: o aviso `rodada-de-teste` leva `placar`, `regua` e `paradoEm` — campos próprios, que só ele manda.
    ...extras
  }
  try {
    writeFileSync(ARQUIVO_AVISO, JSON.stringify(aviso, null, 2), 'utf8')
  } catch (err) {
    // Sem arquivo o aviso ainda vai pelo evento — degradar é melhor que parar.
    enviar({ event: 'erro', mensagem: `não consegui gravar o aviso: ${String(err)}` })
  }
  enviar({ event: 'aviso', ...aviso })
}

/**
 * O recado do Jean esperando (item 4), lido e CONSUMIDO num movimento só.
 *
 * Quem apaga é este lado porque é este lado que sabe que consumiu — mesma
 * regra do `.resposta.json`. Chamado a cada retorno de ferramenta (ver
 * `entregar`, em arquiteta.ts), então o caminho normal é não existir arquivo
 * nenhum: `existsSync` primeiro, e nada mais acontece.
 *
 * JSON quebrado devolve `null` SEM apagar: quase sempre é o app no meio da
 * escrita, e a próxima ferramenta lê o arquivo inteiro.
 */
function recadoPendente() {
  if (!existsSync(ARQUIVO_RECADO)) return null
  let r
  try {
    r = JSON.parse(readFileSync(ARQUIVO_RECADO, 'utf8'))
  } catch {
    return null
  }
  const t = String(r?.texto ?? '').trim()
  // O pedido de cancelamento só serve a quem tem `cancelar_atividade`: entregue à QA ou ao techlead, ele se perdia (08/12). Fica no disco
  // para a ponte passar a vez à Arquiteta (`pernaDoCancelamento`, em `main`).
  if (ehPedidoDeCancelamento(t) && pernaSemCancelar()) return null
  try {
    rmSync(ARQUIVO_RECADO, { force: true })
  } catch {
    // pior caso: o mesmo recado chega duas vezes — chato, não perigoso
  }
  // 21/12: a passada de documentação grava `autor: "plataforma"`; a entrega diz que o aviso é da plataforma, não do Jean. Sem `autor` (o recado de sempre): só o texto.
  return t ? { texto: t, autor: typeof r?.autor === 'string' && r.autor.trim() ? r.autor.trim().slice(0, 40) : null } : null
}

/**
 * 08/12 (Reforma Tributária, verificação no teste04): o pedido de cancelamento da web e do MCP é um recado com a frase fixa de
 * `fraseDoCancelamento` (servidor/recado.ts da mikoshi-web) — "O Jean pediu para cancelar esta atividade: <motivo>. Chame
 * cancelar_atividade.". Como recado comum, ele só era lido no retorno de uma ferramenta, por quem estivesse com a vez, e esperava o cartão
 * aberto ser respondido. Com a vez na QA (que não tem `cancelar_atividade`) e a QA devolvendo cartão a cada resposta, o pedido de 14:00
 * nunca chegou à Arquiteta. Agora a ponte o reconhece pela frase: encerra a espera do cartão (`perguntar`) e passa a vez à Arquiteta.
 */
export function ehPedidoDeCancelamento(texto) {
  return /^O Jean pediu para cancelar esta atividade\b/.test(String(texto ?? '').trim())
}

/** `true` quando a perna corrente não tem `cancelar_atividade` (QA, techlead, triagem). `main` a define; fora dela, ninguém pede. */
let pernaSemCancelar = () => false

/** O texto do pedido de cancelamento esperando no `.recado.json`, SEM consumir; `null` sem pedido (ou com um recado comum). */
function pedidoDeCancelamentoPendente() {
  if (!existsSync(ARQUIVO_RECADO)) return null
  try {
    const t = String(JSON.parse(readFileSync(ARQUIVO_RECADO, 'utf8'))?.texto ?? '').trim()
    return ehPedidoDeCancelamento(t) ? t : null
  } catch {
    return null // escrita no meio: a próxima leitura pega
  }
}

/** Consome o pedido de cancelamento (só ele: um recado comum fica para `recadoPendente`) e devolve o texto. */
function consumirPedidoDeCancelamento() {
  const t = pedidoDeCancelamentoPendente()
  if (!t) return null
  try {
    rmSync(ARQUIVO_RECADO, { force: true })
  } catch {
    // pior caso: a Arquiteta recebe o pedido de novo no retorno da ferramenta — e cancela do mesmo jeito
  }
  return t
}

/**
 * A ordem que abre a perna da Arquiteta chamada só para cancelar. Curta de propósito: o contrato do fechamento (o system prompt da perna)
 * fala de review e merge, e nada disso vale aqui. Exportada para o teste.
 */
export function ordemDoCancelamento(pedido, papelAnterior) {
  const deQuem = { po: 'da PO', techlead: 'do techlead', qa: 'da QA', arquiteta: 'da Arquiteta' }[papelAnterior] ?? 'de outro papel'
  return (
    `${String(pedido ?? '').trim() || 'O Jean pediu para cancelar esta atividade.'}\n\n` +
    `O pedido chegou com a vez ${deQuem}, que não pode cancelar; a ponte passou a vez a você só para isto. Chame \`cancelar_atividade\` agora, ` +
    'com o motivo do Jean em poucas palavras e a `fraseParaOJean`. Não faça review, fechamento, merge nem outra chamada antes.'
  )
}

/**
 * G.24 A5 (docs/G24-ANALISE-DE-USO-E-UX.md §3.A, item 19): o jsonl da
 * SESSÃO (`SESSOES/<chave>.jsonl`, `<chave>` = `arq-<apelido>`) mora numa
 * chave por PROJETO, não por atividade — quando a próxima atividade deste
 * mesmo projeto começa, o rastro evento a evento da que acabou de fechar já
 * era (6 de 9 atividades dos últimos 5 dias perderam o rastro assim). Mover
 * a escrita para uma chave por atividade seria trocar de mecanismo (o
 * `tail -F` do lado Windows depende do nome de arquivo de hoje); COPIAR para
 * dentro da pasta da atividade, no fechamento, é o fio mínimo — o original
 * continua exatamente onde está e continua sendo sobrescrito depois, mas a
 * cópia já não está mais lá para ser atropelada.
 *
 * Chamada por `AtividadeService.arquivarPasta` (`antesDeArquivar`, ver
 * `atividades.ts`) com a pasta da atividade AINDA em `atividades/` — ou
 * seja, ANTES do `renameSync` para o backlog.
 *
 * `appendFileSync` (não sobrescreve) porque a MESMA atividade pode ter
 * passado por mais de uma sessão de condução (a VPS reiniciou, o Jean
 * reconectou) — cada sessão nova começa um jsonl novo na mesma chave, e a
 * segunda cópia não pode apagar o rastro da primeira.
 *
 * Nunca lança: sem jsonl (sessão que nunca chegou a escrever nada) não há o
 * que copiar, e uma falha aqui — permissão, disco cheio — é auditoria a
 * menos, não motivo para a atividade deixar de fechar.
 */
export function copiarSessaoParaAtividade(pastaAtividade, origemDoJsonl = null) {
  // (a regra do recorte está em `inicioDaAtividadeNoJsonl`, logo abaixo desta função)
  // `origemDoJsonl`: o `npm run teste -- fechar` (15/11) copia o jsonl da sessão de OUTRA ponte (a que travou), não o desta.
  const origem = origemDoJsonl ?? join(SESSOES, `${chaveArg}.jsonl`)
  try {
    if (!existsSync(origem)) return
    // Buffer, não `'utf8'`: o offset guardado para a CAUDA (`acrescentarCaudaDaSessao`,
    // abaixo) precisa ser em BYTES — `.length` de uma string decodificada
    // não bate com bytes quando o conteúdo tem acento (UTF-8 multi-byte), e
    // um offset errado cortaria a cauda no meio de um caractere.
    const bufferOrigem = readFileSync(origem)
    if (!bufferOrigem.length) return
    const destino = join(pastaAtividade, 'sessao.jsonl')
    const existente = existsSync(destino) ? readFileSync(destino, 'utf8') : ''
    // Cada linha do jsonl já termina em "\n" (é assim que `enviar()`/o
    // espelho escrevem) — a quebra só falta se uma cópia anterior, por
    // algum motivo, não tiver terminado com ela.
    const precisaDeQuebra = existente.length > 0 && !existente.endsWith('\n')
    // 15/11: só a partir do início DESTA atividade — o arquivo é do projeto e trazia as anteriores. O offset da cauda
    // (abaixo) continua sendo o do arquivo de origem inteiro, não o do recorte.
    let texto = bufferOrigem.toString('utf8')
    try {
      const a = JSON.parse(readFileSync(join(pastaAtividade, 'atividade.json'), 'utf8'))
      const linhas = texto.split('\n')
      const desde = inicioDaAtividadeNoJsonl(linhas, a?.criadaEm, typeof a?.slug === 'string' ? a.slug : null)
      if (desde > 0) texto = linhas.slice(desde).join('\n')
    } catch {
      // sem atividade.json legível não há como cortar: copia tudo, como antes
    }
    if (texto) appendFileSync(destino, `${precisaDeQuebra ? '\n' : ''}${texto}`, 'utf8')
    // G.25 §9 (R4d): esta cópia acontece em `antesDeArquivar`, ANTES do
    // `aviso`/`turno-fim` que este mesmo processo ainda vai escrever, e
    // ANTES do `processo-fim` que `rodar-arquiteta.sh` escreve DEPOIS deste
    // processo sair (ver o comentário de `acrescentarCaudaDaSessao`, logo
    // abaixo, para o resto). Guardamos a PASTA e o offset EM BYTES agora —
    // `acrescentarCaudaDaSessao()` lê de novo, no fim de `main()`, e
    // acrescenta só o que veio depois deste ponto.
    ultimaCopiaDeSessao = { pastaNoMomentoDaCopia: pastaAtividade, offsetBytes: bufferOrigem.length }
  } catch (err) {
    enviar({
      event: 'erro',
      mensagem: `não consegui copiar o jsonl da sessão (${chaveArg}) para a atividade: ${String(err)}`
    })
  }
}

/** Preenchido por `copiarSessaoParaAtividade`; consumido (e zerado) por `acrescentarCaudaDaSessao`. */
let ultimaCopiaDeSessao = null

/**
 * Onde COMEÇA esta atividade dentro do jsonl da sessão (que é por projeto e atravessa atividades). Regra de 15/11 (rodada 2
 * da REIN: o sessao.jsonl veio com 2.800 linhas das rodadas 0 e 1 e a medição deu 10h06m em vez de 1h44m). O início é o
 * evento `agente` de motivo `inicio` mais recente até `criadaEm` + 1 min (a PO abre a perna uns segundos antes do
 * `iniciar_atividade`), desde que seja de até 30 min antes e que nenhum evento `atividade` de OUTRO slug apareça entre ele e a
 * criação (senão ele é da atividade anterior). Sem ele — atividade criada pelo chat, sem PO —, `criadaEm` menos 2 min.
 * Mesma regra de `inicioDaAtividade` em scripts/medir-atividade.mjs: se uma mudar, a outra muda junto.
 * Devolve o índice da primeira linha a copiar (0 sem `criadaEm` legível: copia tudo, como sempre foi).
 */
export function inicioDaAtividadeNoJsonl(linhas, criadaEm, slug = null) {
  const criada = Date.parse(criadaEm)
  if (!Number.isFinite(criada)) return 0
  const lidas = linhas.map((l) => {
    try {
      const ev = JSON.parse(l)
      return { ev, t: Date.parse(ev?.em) }
    } catch {
      return { ev: null, t: NaN }
    }
  })
  let inicio = -1
  for (let i = 0; i < lidas.length; i++) {
    const { ev, t } = lidas[i]
    if (ev?.event !== 'agente' || ev.motivo !== 'inicio' || !Number.isFinite(t)) continue
    if (t > criada + 60_000 || t < criada - 30 * 60_000) continue
    inicio = i // o mais recente até o limite (as linhas vêm em ordem de gravação)
  }
  if (inicio >= 0 && slug) {
    for (let i = inicio + 1; i < lidas.length; i++) {
      if (Number.isFinite(lidas[i].t) && lidas[i].t > criada + 60_000) break
      const outro = lidas[i].ev?.event === 'atividade' ? lidas[i].ev.resumo?.slug : null
      if (typeof outro === 'string' && outro !== slug && !slug.startsWith(outro)) {
        inicio = -1
        break
      }
    }
  }
  // A abertura da perna (`sessao`, `sessao-nova`, `hooks-da-perna`) é gravada em volta do `agente`: entra junto, até 30 s antes.
  if (inicio > 0) {
    const t0 = lidas[inicio].t
    while (inicio > 0 && ['agente', 'hooks-da-perna', 'sessao-nova', 'sessao'].includes(lidas[inicio - 1].ev?.event) && t0 - lidas[inicio - 1].t <= 30_000) inicio--
  }
  if (inicio >= 0) return inicio
  const corte = criada - 2 * 60_000
  const primeira = lidas.findIndex(({ t }) => Number.isFinite(t) && t >= corte)
  return primeira < 0 ? lidas.length : primeira
}

/**
 * Resolve a pasta de UMA atividade a partir do caminho que ela tinha no
 * momento da cópia (sempre `<home>/atividades/<slug>` — é o que
 * `antesDeArquivar` passa para `copiarSessaoParaAtividade`, ANTES do
 * `renameSync` para o backlog): entre a cópia e o fim do processo, o
 * handler de `concluir_atividade`/`cancelar_atividade` pode já ter movido a
 * pasta para `<home>/backlog/<slug>`. MESMO padrão de `pastaEfetiva` em
 * `ponte/historiador.mjs` (que resolve do mesmo jeito, a partir de
 * `home`/`slug` em vez de um caminho — aqui só temos o caminho, então a
 * troca é a última parte dele: `atividades` → `backlog`).
 */
function pastaAtividadeAgora(pastaNoMomentoDaCopia) {
  if (existsSync(pastaNoMomentoDaCopia)) return pastaNoMomentoDaCopia
  const partes = pastaNoMomentoDaCopia.split(sep)
  const slug = partes.pop()
  partes.pop() // 'atividades'
  const emBacklog = join(partes.join(sep) || sep, 'backlog', slug)
  return existsSync(emBacklog) ? emBacklog : pastaNoMomentoDaCopia
}

/**
 * A CAUDA do `sessao.jsonl` (G.25 §9, R4d — achado da medição de
 * 2026-09-14, §9 do documento): `copiarSessaoParaAtividade` roda em
 * `antesDeArquivar`, e o `sessao.jsonl` arquivado parava ali — sem o
 * `aviso` (quando há), sem `turno-fim`, e por isso o placar
 * (`scripts/validar-fluxo.mjs`) acusava "falta boletim"/"turno-fim 0" numa
 * atividade que tinha os dois no jsonl VIVO. Chamada aqui, perto de
 * `historiador.fechar()` — o último ponto deste processo antes de `sair(0)`
 * — acrescenta o que ficou de fora: tudo que `SESSOES/<chave>.jsonl` ganhou
 * DEPOIS do offset guardado na cópia. `processo-fim` em si NUNCA entra
 * aqui — é escrito pelo shell (`rodar-arquiteta.sh`) DEPOIS deste processo
 * morrer, fora do alcance de qualquer coisa que rode dentro dele;
 * `scripts/validar-fluxo.mjs` compensa isso lendo o `arq-<apelido>.jsonl`
 * vivo quando o arquivado não termina em `processo-fim` (item 3.b).
 *
 * IDEMPOTENTE: sem `ultimaCopiaDeSessao` (nenhuma atividade fechou nesta
 * sessão de condução) não faz nada; uma segunda chamada também não faz
 * nada, porque a primeira já zerou `ultimaCopiaDeSessao` — a mesma cauda
 * nunca é escrita duas vezes. Nunca lança, mesma régua de
 * `copiarSessaoParaAtividade`: falha aqui é auditoria a menos, não motivo
 * para o processo não terminar.
 */
export function acrescentarCaudaDaSessao() {
  if (!ultimaCopiaDeSessao) return
  const { pastaNoMomentoDaCopia, offsetBytes } = ultimaCopiaDeSessao
  ultimaCopiaDeSessao = null
  try {
    const origem = join(SESSOES, `${chaveArg}.jsonl`)
    if (!existsSync(origem)) return
    const bufferOrigem = readFileSync(origem)
    if (bufferOrigem.length <= offsetBytes) return // nada novo desde a cópia
    const cauda = bufferOrigem.slice(offsetBytes).toString('utf8')
    if (!cauda) return
    const pastaAgora = pastaAtividadeAgora(pastaNoMomentoDaCopia)
    const destino = join(pastaAgora, 'sessao.jsonl')
    // Sem a cópia original (a pasta sumiu, ou `antesDeArquivar` nunca
    // rodou), não há o que completar — completar um arquivo que não existe
    // criaria um `sessao.jsonl` só de cauda, sem o resto da sessão.
    if (!existsSync(destino)) return
    const existente = readFileSync(destino, 'utf8')
    const precisaDeQuebra = existente.length > 0 && !existente.endsWith('\n')
    appendFileSync(destino, `${precisaDeQuebra ? '\n' : ''}${cauda}`, 'utf8')
  } catch (err) {
    enviar({
      event: 'erro',
      mensagem: `não consegui completar a cauda do sessao.jsonl (${chaveArg}): ${String(err)}`
    })
  }
}

/**
 * Igual ao do ponte-trabalho.mjs: interromper sem stdio é um arquivo que este
 * processo observa.
 *
 * G.15 (g): `fs.watch` na pasta de sessões reage assim que o arquivo aparece
 * — o poll de `POLL_DE_RESERVA_MS` continua, só que como reserva (ver o
 * comentário da constante, no topo).
 */
function observarSentinela(caminho) {
  // Nunca para de observar (nem no watch, nem no poll) — igual ao
  // comportamento de sempre: a mesma sessão pode ser interrompida mais de
  // uma vez ao longo da vida do processo (uma por fase, por exemplo).
  try {
    if (existsSync(SESSOES)) {
      const watcher = watch(SESSOES, () => tentar())
      watcher.unref?.()
    }
  } catch {
    // sem watch (pasta sumiu, FS sem suporte): sobra o poll de reserva
  }
  const poll = setInterval(() => tentar(), POLL_DE_RESERVA_MS)
  poll.unref()
  function tentar() {
    if (!existsSync(caminho)) return
    try {
      rmSync(caminho, { force: true })
    } catch {
      // pior caso: interromper duas vezes — inofensivo
    }
    foiInterrompido = true
    enviar({ event: 'interrompido' })
    queryAtual?.interrupt().catch(() => {})
  }
}

/**
 * `import()` dinâmico, pelo mesmo motivo do envelope no ponte-trabalho.mjs: um
 * import estático que falta derruba o módulo antes de qualquer linha rodar, e
 * aqui ninguém está lendo o stderr — o arquivo de eventos ficaria vazio e a
 * Mikoshi só veria "a sessão terminou sem dizer nada".
 */
/**
 * Os dois contratos, lidos do lugar vivo NA VPS (etapa 8.6).
 *
 * `import()` dinâmico pelo mesmo motivo do bundle das ferramentas: um import
 * estático que falta derruba o módulo antes de qualquer linha rodar, e o
 * arquivo de eventos ficaria vazio. Aqui, além disso, dá para degradar — sem
 * contrato a arquiteta ainda tem as ferramentas do ciclo, mas fica sem método,
 * então isso vira um `erro` visível e não um comportamento estranho e mudo.
 */
async function carregarContratosDaVps(home) {
  try {
    const mod = await import('./metodologia.bundle.mjs')
    const todos = mod.carregarContratos(home, BASE)
    const { arquiteta, executor, revisor } = todos
    // Falta de contrato derruba a sessão em vez de degradar, e o revisor entrou
    // nessa regra junto com os outros dois (8.7a): uma sessão de review com
    // system prompt vazio devolveria opinião solta com cara de veredito — que é
    // o defeito exato que a ferramenta veio consertar.
    const faltando = [
      !arquiteta && '## Contrato da arquiteta',
      !executor && '## Contrato do executor',
      !revisor && '## Contrato do revisor'
    ].filter(Boolean)
    if (faltando.length) {
      throw new Error(
        `${home}/metodologia.md não tem ${faltando.join(', ')} — a seção existe na semente em ${BASE}/metodologia.md; copie de lá para o arquivo vivo`
      )
    }
    // G.29: devolve TUDO (núcleo, PO, techlead, QA, avisos…), não só os três de antes — a perna de cada papel compõe o dela.
    // Os novos não são obrigatórios aqui: sem eles a ponte cai na Arquiteta única de antes (ver `carregarAgentes`).
    return todos
  } catch (err) {
    enviar({
      event: 'erro',
      mensagem:
        `não consegui carregar a metodologia em ${home}/metodologia.md: ` +
        `${String(err?.message || err)}. A semente fica em ${BASE}/metodologia.md — ` +
        `rode \`npm run build:ponte\` no repositório da Mikoshi para reenviar a ponte.`
    })
    return null
  }
}

/**
 * O `deploy` que o documentador de fundo recebe. Fora do executor vale o da ficha de acessos (`autonomo` commita a `.IA` na base e faz
 * `git push origin <base>`; sem ficha, `jean`). SOB EXECUTOR vale sempre `jean`: a instância tem a ficha sintética (`autonomo` para o
 * cartão de merge), mas o git remoto ali é da plataforma, o `push` do documentador falha e deixaria um commit na base local que nunca
 * volta para a VPS. Com `jean` ele só abre uma worktree local, deixa o diff como pendência na pasta da atividade e a `.IA` fora do git
 * segue voltando pelo executor. Exportada para o teste.
 */
export function deployDoDocumentador(estadoFicha, env = process.env) {
  if (env.MIKOSHI_EXECUTOR) return 'jean'
  return estadoFicha?.estado === 'ok' ? estadoFicha.politica.deploy : 'jean'
}

async function carregarFerramentas() {
  try {
    const mod = await import('./arquiteta.bundle.mjs')
    if (typeof mod.criarFerramentasArquiteta !== 'function') {
      throw new Error('bundle sem `criarFerramentasArquiteta`')
    }
    // `estimarCustoUsd` vem do MESMO import — nunca um segundo `import()`
    // separado para a mesma função (src/main/custos.ts, reexportada por
    // arquiteta.ts). Ausente numa ponte/bundle antigos: `null` aqui e a
    // estimativa de condução fica indisponível, sem derrubar nada (ver o uso
    // em `main()`).
    //
    // G.22 (fase 4/5): `lerFicha`/`planoDeIntegracoes` vêm do MESMO bundle,
    // pelo mesmo motivo (`src/main/acessos.ts`, reexportado por
    // `arquiteta.ts` com `export * from './acessos'`) — nenhuma entrada de
    // build própria. Ausentes numa ponte/bundle anteriores a esta etapa:
    // `null`, e a sessão sobe exatamente como hoje, sem integração nenhuma.
    //
    // `validarRepositorios`/`blocoRepositorios` (PLANO-MULTI-REPO, fase 1) só
    // chegavam pelos testes, que injetam `ferramentas` prontas: até 2026-10-22
    // a sessão real nunca recebeu o bloco "Repositórios deste projeto". O
    // `blocoContextoDoProjeto` vem junto, pelo mesmo caminho.
    return {
      criar: mod.criarFerramentasArquiteta,
      estimarCustoUsd: mod.estimarCustoUsd ?? null,
      lerFicha: mod.lerFicha ?? null,
      planoDeIntegracoes: mod.planoDeIntegracoes ?? null,
      validarRepositorios: mod.validarRepositorios ?? null,
      blocoRepositorios: mod.blocoRepositorios ?? null,
      blocoContextoDoProjeto: mod.blocoContextoDoProjeto ?? null,
      // G30: o instantâneo precisa da base de cada repositório e o fim da rodada devolve os clones à base (as branches ficam).
      // Mesmo import, mesma regra: ausentes num bundle antigo, o instantâneo sai sem sha e os clones ficam onde estão.
      baseDoRepositorio: mod.baseDoRepositorio ?? null,
      branchBaseDaAtividade: mod.branchBaseDaAtividade ?? null,
      devolverClonesABase: mod.devolverClonesABase ?? null,
      // 15/11 (plano de performance, 2.1): o merge de ensaio do fim da rodada de teste. Ausente num bundle antigo: a rodada fecha como sempre.
      mergeDeEnsaio: mod.mergeDeEnsaioDaAtividade ?? null
    }
  } catch (err) {
    enviar({
      event: 'erro',
      mensagem:
        `as ferramentas da arquiteta não chegaram na VPS ` +
        `(~/mikoshi-ponte/arquiteta.bundle.mjs): ${String(err?.message || err)}. ` +
        `Gere com \`npm run build:ponte\` no repositório da Mikoshi e tente de novo.`
    })
    return null
  }
}

/**
 * G.29 — o que a ponte precisa para conduzir por papéis: a tabela de papéis/ferramentas/modelo e o `AtividadeService`
 * (`agentes.bundle.mjs`, de `src/main/agentes/para-ponte.ts`) e o `comporContrato` (`metodologia.bundle.mjs`).
 *
 * Devolve `{ agentes, comporContrato, motivo }`. `agentes` é `null` (e `motivo` diz por quê) quando os papéis ficam
 * DESLIGADOS — bundle ausente (ponte velha na VPS), `comporContrato` ausente, ou contrato de PO/techlead/QA vazio (o vivo
 * e a semente não os têm). Desligado não é erro: a ponte conduz como antes do G.29, com a Arquiteta única, e o evento
 * `agentes-desligados` deixa escrito que foi assim. `comporContrato` ainda sai quando só os papéis faltam, porque o núcleo
 * (com a regra de idioma) vale também para a Arquiteta única.
 */
async function carregarAgentes(contratos) {
  let comporContrato = null
  try {
    const m = await import('./metodologia.bundle.mjs')
    if (typeof m.comporContrato === 'function') comporContrato = m.comporContrato
  } catch {
    // ponte anterior ao núcleo: o contrato da arquiteta segue como está
  }
  if (!comporContrato) return { agentes: null, comporContrato: null, motivo: 'metodologia.bundle.mjs sem comporContrato' }
  const faltando = ['po', 'techlead', 'qa'].filter((p) => !String(contratos?.[p] ?? '').trim())
  if (faltando.length) return { agentes: null, comporContrato, motivo: `sem contrato de ${faltando.join(', ')}` }
  try {
    const mod = await import('./agentes.bundle.mjs')
    // `MODELO_PADRAO_HAIKU` (item 18): o `modeloDoPapel` novo recebe o momento — um bundle velho (assinatura antiga) escolheria o modelo errado calado.
    for (const n of ['papelAtual', 'ferramentasDoPapel', 'modeloDoPapel', 'MODELO_PADRAO_HAIKU', 'AtividadeService', 'ehLegada', 'triagemAberta']) {
      if (mod[n] === undefined) throw new Error(`bundle sem \`${n}\``)
    }
    fixarLinhaDosTetos(mod.linhaDosTetosDeTexto)
    fixarTetosDosAgentes(mod.TETOS_DOS_AGENTES)
    return { agentes: mod, comporContrato, motivo: null }
  } catch (err) {
    fixarLinhaDosTetos(null)
    fixarTetosDosAgentes(null)
    return { agentes: null, comporContrato, motivo: `agentes.bundle.mjs: ${String(err?.message || err)}` }
  }
}

/** O `assumir.slug` do `pedido.json`, só se tiver a forma de um slug de atividade (a mesma de `mcp-escrita.mjs`); senão `''`. */
export function slugParaAssumir(assumir) {
  const slug = assumir && typeof assumir === 'object' ? assumir.slug : undefined
  return typeof slug === 'string' && /^[a-z0-9][a-z0-9-]{0,159}$/.test(slug) ? slug : ''
}

/**
 * O que a PO lê além do texto que a web escreveu quando a abertura é de uma registrada: a instrução não depende da redação da web.
 * Vazio sem `MIKOSHI_ASSUMIR_SLUG`. `quando` só a PO recebe (as outras pernas não abrem registrada).
 */
export function blocoDeAssumirNaAbertura(slug) {
  if (!slug) return ''
  return `\n\n## Esta abertura é de uma atividade REGISTRADA\nAssuma a registrada \`${slug}\` com \`assumir_atividade\` (slug \`${slug}\`, declarando tipo e porte como em \`iniciar_atividade\`). NÃO abra atividade nova. O rascunho da SPEC está em \`~/atividades/${slug}/SPEC.md\`: leia-o depois de assumir e parta dele.`
}

createInterface({ input: process.stdin }).on('line', (linha) => {
  let msg
  try {
    msg = JSON.parse(linha)
  } catch {
    return
  }
  if (msg.cmd === 'iniciar' && !iniciado) {
    iniciado = true
    const de64 = (b) => (b ? Buffer.from(b, 'base64').toString('utf8') : '')
    // G.21 §1.4: `documentoBase64`/`planoBase64` são JSON em base64 (o
    // mesmo `extra.documento`/`{fases,testeFinal,criteriosAceite}` que
    // `trabalho.entregarAArquiteta` montou) — `null` quando ausentes ou
    // corrompidos, e `blocoExecSpec`/`blocoExecPlan` recebem o que vier
    // (produção nunca manda `modo` exec sem o documento junto).
    const deJson64 = (b) => {
      const texto = de64(b)
      if (!texto) return null
      try {
        return JSON.parse(texto)
      } catch {
        return null
      }
    }
    if (msg.respostaPrevia && typeof msg.respostaPrevia.texto === 'string') {
      respostaPrevia = {
        // Os três gates casam pelo próprio tipo (docs/PLANO-GATE-SPEC.md): antes,
        // tudo que não era `gate-plano` virava `pergunta`, e um `gate-merge`
        // relançado nunca encontrava a resposta dele.
        tipo: ['gate-spec', 'gate-plano', 'gate-merge', 'gate-conclusao'].includes(msg.respostaPrevia.tipo) ? msg.respostaPrevia.tipo : 'pergunta',
        texto: msg.respostaPrevia.texto,
        aprovado: msg.respostaPrevia.aprovado === true
      }
    }
    // G.20 §4 / G.21 §1.4: `modo: 'consulta'` é o comando `/arquiteta`;
    // `'exec-spec'`/`'exec-plan'` é `/exec-spec`/`/exec-plan` (G.21). Qualquer
    // outro valor (inclusive ausente, de um lado Windows que ainda não manda
    // o campo) é o hand-off de sempre, sem mudança nenhuma.
    const modo =
      msg.modo === 'consulta' || msg.modo === 'exec-spec' || msg.modo === 'exec-plan' ? msg.modo : undefined
    main({
      pedido: de64(msg.pedidoBase64),
      // Abertura de uma registrada sob executor: a web grava `assumir: { slug }` no `pedido.json` (a instância é dela, `at-<slug>`).
      ...(slugParaAssumir(msg.assumir) ? { assumirSlug: slugParaAssumir(msg.assumir) } : {}),
      // O campo que nenhum modelo escreve (item 12). Ausente = gate sem o
      // bloco, e não o `pedido` no lugar dele.
      mensagemJean: de64(msg.mensagemJeanBase64),
      projeto: msg.projeto,
      home: msg.home,
      modo,
      // G30 §3: a marca de teste do `pedido.json` (a web, "Abrir como teste"; ou `npm run teste -- iniciar`). Ausente = de sempre.
      ...(msg.teste ? { teste: msg.teste } : {}),
      ...(modo === 'exec-spec' || modo === 'exec-plan' ? { documento: deJson64(msg.documentoBase64) } : {}),
      ...(modo === 'exec-plan' ? { plano: deJson64(msg.planoBase64) } : {})
    }).catch((err) => {
      if (foiInterrompido) {
        enviar({
          event: 'turno-fim',
          sessionId: sessaoAtual,
          custoUsd: 0,
          resultado: 'Arquiteta interrompida — o turno foi cortado no meio.',
          subtype: 'interrompido'
        })
        process.exit(0)
      }
      enviar({ event: 'erro', mensagem: String(err?.stack || err) })
      process.exit(1)
    })
  }
})

/**
 * G30 — o estado do MODO TESTE de uma sessão (guardado em `modoTeste`, acima, para `perguntar()` alcançar). Tudo o que lê a
 * atividade lê do DISCO na hora (`atividadeViva` + `atividade.json`): a marca pode nascer no meio da sessão (o `iniciar_atividade`
 * da PO) e a pasta muda de nome (`-teste-N`) e de lugar (backlog) ao longo da rodada.
 *  - `atual()`: a marca que vale agora — a da atividade viva, ou a do pedido enquanto a atividade não existe (a PO na recebida);
 *  - `aoResultadoDeFerramenta()`: os marcos (§7) e o fim na etapa `ate`/no gate do merge devolvido (§5); devolve `true` quando a
 *    rodada fechou, e a perna é interrompida;
 *  - `fimDaRodada()`: a §5 — a sessão copiada para a pasta, `concluirRodadaDeTeste` (concluida, `merge: 'nao-feito-teste'`,
 *    `paradoEm`, arquivo), clones à base (branches ficam), `medir --json --gabarito` + texto em `medicao.json`/`MEDICAO.md` (na
 *    atividade e na régua), a linha do `REGUA.md` e o aviso `rodada-de-teste`. Idempotente: a segunda chamada não faz nada.
 */
function prepararModoTeste({ testeDaSessao, home, projeto, ferramentas, registrar, custoDaConducaoUsd = null, fecharContaDaConducao = null, documentador = null }) {
  const apelido = projeto.apelido
  // A base de cada repositório, pelo bundle: multi-repo por `baseDoRepositorio` (ambientes.json do repositório, senão a ficha);
  // uma pasta só por `branchBaseDaAtividade` (o ambiente declarado). Sem as funções (bundle antigo), base e sha ficam `null`.
  const baseDe = (atividade, repo) => {
    if (repo && typeof ferramentas.baseDoRepositorio === 'function') return ferramentas.baseDoRepositorio(atividade, repo) ?? null
    if (!repo && typeof ferramentas.branchBaseDaAtividade === 'function') return ferramentas.branchBaseDaAtividade({ projeto, home, base: BASE }, atividade) ?? null
    return null
  }
  const lerViva = () => {
    const viva = atividadeViva(home, apelido)
    const atividade = viva ? lerJsonSeguro(join(viva.pasta, 'atividade.json')) : null
    return { viva, atividade }
  }
  const marcaValida = (t) => !!t && typeof t === 'object' && typeof t.referencia === 'string' && typeof t.regua === 'string' && Number.isInteger(t.rodada)
  return {
    sessao: testeDaSessao,
    slug: null,
    pasta: null,
    encerrada: false,
    paradoEm: null,
    /** A última marca lida do disco neste processo: vale depois de a atividade ser arquivada (o `concluir_atividade` do gate-conclusao fecha antes de o fim da rodada rodar). */
    ultima: null,
    atual() {
      const { viva, atividade } = lerViva()
      if (viva) {
        this.slug = viva.slug
        this.pasta = viva.pasta
        if (marcaValida(atividade?.teste)) {
          this.ultima = atividade.teste
          return atividade.teste
        }
        // Atividade viva SEM a marca e sessão com marca: só a casca `recebida` (a PO ainda vai abrir a atividade) herda o pedido —
        // uma atividade de verdade em curso nunca ganha dublê por causa de um pedido de teste que chegou depois.
        return viva.estado === 'recebida' ? this.sessao : null
      }
      return this.ultima ?? this.sessao
    },
    instantaneo(etapa) {
      const { viva, atividade } = lerViva()
      if (!viva || !marcaValida(atividade?.teste)) return null
      try {
        const r = gravarInstantaneo({ etapa, teste: atividade.teste, atividade, pasta: viva.pasta, projeto, baseDe })
        if (r) enviar({ event: 'instantaneo', etapa, slug: viva.slug, pasta: r.pasta, repositorios: r.instantaneo.repositorios.map(({ nome, branch, base, baseSha, sha, diffs }) => ({ nome, branch, base, baseSha, sha, diffs: diffs.length })) })
        return r
      } catch (err) {
        enviar({ event: 'aviso', tipo: 'instantaneo', texto: `não consegui gravar o instantâneo "${etapa}": ${String(err?.message || err)}` })
        return null
      }
    },
    async aoResultadoDeFerramenta(nomeCurto, ok, textoDoResultadoDaFerramenta) {
      if (this.encerrada) return false
      const teste = this.atual()
      if (!teste) return false
      const { viva, atividade } = lerViva()
      const etapa = etapaDoMarco(nomeCurto, ok, atividade, viva?.pasta)
      if (etapa) this.instantaneo(etapa)
      if (ok && FERRAMENTA_DA_ETAPA[teste.ate] === nomeCurto) {
        await this.fimDaRodada(teste.ate)
        return true
      }
      if (nomeCurto === 'concluir_atividade') {
        // O gate do merge devolvido pelo dublê (o texto fixo da recusa) OU a atividade já fechada pelo handler (gate-conclusao
        // aprovado, ou projeto sem gate): nos dois casos o fim da §5 é agora.
        const chegouAoMerge = String(textoDoResultadoDaFerramenta ?? '').includes(TEXTO_SEM_MERGE)
        const fechada = !viva && !!this.slug && lerJsonSeguro(join(home, 'backlog', this.slug, 'atividade.json'))?.estado === 'concluida'
        if (chegouAoMerge || fechada) {
          await this.fimDaRodada('merge')
          return true
        }
      }
      return false
    },
    async fimDaRodada(paradoEm) {
      if (this.encerrada) return
      this.encerrada = true
      this.paradoEm = paradoEm
      const teste = this.atual()
      const { viva, atividade: atividadeViva_ } = lerViva()
      const slug = viva?.slug ?? this.slug
      if (!teste || !slug) {
        enviar({ event: 'aviso', tipo: 'rodada-de-teste', texto: `o fim da rodada de teste chegou sem atividade (parou em ${paradoEm}) — nada a medir.` })
        return
      }
      this.slug = slug
      const atividadeAntes = atividadeViva_ ?? lerJsonSeguro(join(home, 'backlog', slug, 'atividade.json'))
      // 15/11 (plano de performance, 2.1): a rodada que chegou ao cartão do merge faz o MERGE DE ENSAIO antes de qualquer coisa ser fechada —
      // ANTES de copiar a sessão (os eventos entram na medição), de derrubar o ambiente e de devolver os clones. Nunca derruba o fim da rodada.
      if (paradoEm === 'merge' && atividadeAntes) await this.mergeDeEnsaio({ teste, slug, atividade: atividadeAntes, pastaDaAtividade: viva?.pasta ?? join(home, 'backlog', slug) })
      // O que a condução gastou até aqui é desta rodada (mesmo recorte de `concluir_atividade`).
      if (viva && custoDaConducaoUsd) registrar((svc) => svc?.registrarCustoConducao(custoDaConducaoUsd()))
      // A sessão vai para a pasta ANTES de arquivar — é o que `antesDeArquivar` faria no serviço das ferramentas.
      if (viva) copiarSessaoParaAtividade(viva.pasta)
      let fecho = null
      registrar((svc) => {
        fecho = svc?.concluirRodadaDeTeste(slug, paradoEm) ?? null
      })
      if (!fecho?.ok) enviar({ event: 'aviso', tipo: 'rodada-de-teste', texto: `não consegui fechar a rodada de teste como concluída sem merge: ${fecho?.mensagem ?? 'serviço de atividades indisponível'}` })
      else if (viva) fecharContaDaConducao?.()
      const pasta = fecho?.pasta ?? join(home, 'backlog', slug)
      // A rodada que para num cartão (`ate`) deixava o `.pergunta.json` em `sessoes/` depois de arquivar: sem atividade viva,
      // a web o mostrava na tela do projeto como pergunta "antes de abrir a atividade" (02/11). O cartão vai junto com a
      // atividade arquivada — o conteúdo dele já está lá (spec-proposta.json, PLAN.md…).
      try {
        if (existsSync(ARQUIVO_PERGUNTA) && existsSync(pasta)) renameSync(ARQUIVO_PERGUNTA, join(pasta, 'cartao-aberto-no-fim.json'))
      } catch (err) {
        enviar({ event: 'aviso', tipo: 'rodada-de-teste', texto: `não consegui tirar o cartão aberto de sessoes/: ${String(err?.message || err)}` })
      }
      // Decisão 2 do Jean: as branches FICAM só locais (15/11: rodada de teste nunca faz push) como referência da rodada; só os clones voltam à base.
      if (atividadeAntes && typeof ferramentas.devolverClonesABase === 'function') {
        try {
          const linhas = ferramentas.devolverClonesABase({ projeto, home, base: BASE }, atividadeAntes)
          if (linhas.length) enviar({ event: 'aviso', tipo: 'clone-na-base', texto: `Clones depois da rodada de teste:\n${linhas.join('\n')}` })
        } catch (err) {
          enviar({ event: 'aviso', tipo: 'clone-na-base', texto: `não consegui devolver os clones à base: ${String(err?.message || err)}` })
        }
      }
      // §5 itens 1 e 2: a medição, na atividade e na régua.
      const m = medirRodada({ pasta, teste, home, base: BASE })
      const em = new Date().toISOString()
      const { medicaoJson, medicaoMd } = documentosDaMedicao({ teste, paradoEm, slug, m, em })
      const falhaAoGravar = gravarMedicaoDaRodada({ pastas: [pasta, teste.regua], medicaoJson, medicaoMd })
      if (falhaAoGravar) enviar({ event: 'aviso', tipo: 'rodada-de-teste', texto: `não consegui gravar a medição: ${falhaAoGravar}` })
      // §5 item 5: a linha da régua. `MIKOSHI_COMMIT` é o commit da plataforma (na VPS não há git da ponte); sem ele, "n/d".
      const placar = m.medicao?.gabarito?.placar ?? null
      let arquivoRegua = null
      try {
        arquivoRegua = acrescentarNaRegua(
          home,
          teste.referencia,
          linhaDaRegua({ medicao: m.medicao, rodada: teste.rodada, paradoEm, commit: commitDaPlataforma(), juiz: juizGravadoNaRegua(teste.regua, home), nota: m.erro ? `medição falhou: ${m.erro.slice(0, 80)}` : m.gabarito ? `desde ${teste.desde}` : `sem gabarito; desde ${teste.desde}` })
        )
      } catch (err) {
        enviar({ event: 'aviso', tipo: 'rodada-de-teste', texto: `não consegui escrever a linha da régua: ${String(err?.message || err)}` })
      }
      avisar({
        tipo: 'rodada-de-teste',
        atividade: { titulo: atividadeAntes?.titulo ?? slug, slug },
        texto: `Rodada de teste ${teste.rodada} da referência **${teste.referencia}** encerrada em "${paradoEm}", sem merge (as branches ficam como referência). Placar do gabarito: ${placar?.texto ?? 'sem gabarito'}. Medição em ${join(pasta, 'MEDICAO.md')} e na régua ${teste.regua}${arquivoRegua ? ` (linha em ${arquivoRegua})` : ''}.`,
        frase: `Rodada de teste ${teste.rodada} encerrada: placar ${placar?.texto ?? 'sem gabarito'}.`,
        placar,
        regua: teste.regua,
        paradoEm,
        referencia: teste.referencia,
        rodada: teste.rodada
      })
    },
    /**
     * 15/11 (plano de performance, 2.1): roda o merge de ensaio (`src/main/mergeDeEnsaio.ts`, pelo bundle) numa pasta de trabalho sob a pasta da
     * régua da rodada, e grava `ensaio.json` + `ENSAIO.md` na atividade e na régua. Só a rodada de teste que chegou ao merge chama; a fechada
     * à mão e a atividade de verdade não. O teto de 20 min é do módulo; aqui há só o cinto (a promessa dele nunca rejeita, e o erro vira aviso).
     */
    async mergeDeEnsaio({ teste, slug, atividade, pastaDaAtividade }) {
      if (typeof ferramentas.mergeDeEnsaio !== 'function') return null
      try {
        const relatorio = await ferramentas.mergeDeEnsaio({ projeto, home, base: BASE }, atividade, {
          raiz: join(teste.regua, 'ensaio'),
          documentador: documentador && typeof documentador.aoConcluir === 'function' ? (dados) => documentador.aoConcluir(dados) : null,
          pastaDaAtividade,
          pastasDoRelatorio: [pastaDaAtividade, teste.regua],
          emitir: enviar
        })
        if (relatorio?.erros?.length) enviar({ event: 'aviso', tipo: 'rodada-de-teste', texto: `O merge de ensaio terminou com erro: ${relatorio.erros.slice(0, 3).join(' | ')}` })
        return relatorio
      } catch (err) {
        enviar({ event: 'aviso', tipo: 'rodada-de-teste', texto: `O merge de ensaio caiu e a rodada segue: ${String(err?.message || err)}` })
        return null
      }
    },
    /** O que o juiz precisa quando a rodada parou antes de `concluir_atividade` (ver o fim de `main()`). */
    encerramentoParaOJuiz() {
      return this.encerrada && this.slug ? { home, slug: this.slug, estado: 'concluida' } : null
    }
  }
}

/**
 * `queryFn`/`ferramentas`/`contratos`/`sair` são injetáveis — mesmo padrão de
 * `AgentServiceOptions.queryFn`/`ConversaServiceOptions.queryFn`
 * (`src/main/agent.ts`/`conversa.ts`) — e existem só para
 * `scripts/testar-poda-arquiteta.mjs`: sem eles, produção continua chamando
 * `query()` de verdade, carregando ferramentas/contratos dos bundles e do
 * `metodologia.md` na VPS, e derrubando o PROCESSO no fim do turno — exatamente
 * como antes desta mudança. O teste passa os quatro para rodar `main()` inteiro
 * sem rede, sem modelo, sem depender de
 * `ponte/arquiteta.bundle.mjs`/`ponte/metodologia.bundle.mjs` já estarem
 * construídos, E sem `process.exit()` matar o processo do TESTE no meio dele —
 * `main()` é escrita para um `node` de vida curta (um turno, um processo), e o
 * teste seco roda vários turnos no mesmo processo `node scripts/testar-poda-arquiteta.mjs`.
 */
export async function main({
  pedido,
  mensagemJean,
  projeto,
  home,
  // G.20 §4: `'consulta'` é o comando `/arquiteta` — sessão nova, só leitura,
  // sem ciclo (ver `ferramentasPermitidas`/`BLOCO_CONSULTA`, acima). G.21
  // §1.4: `'exec-spec'`/`'exec-plan'` é `/exec-spec`/`/exec-plan` — ciclo
  // completo (nada muda em `ferramentasPermitidas`/`disallowedTools`/
  // `maxTurns`, só o `systemPrompt` ganha o bloco fixo, abaixo), com a SPEC
  // (e o plano) prontos em `documento`/`plano`. Qualquer outro valor é o
  // hand-off de sempre.
  modo,
  // G.21 §1.4: só lidos quando `modo` é `'exec-spec'`/`'exec-plan'` — o
  // objeto que `blocoExecSpec`/`blocoExecPlan` embutem no `systemPrompt`.
  documento = null,
  plano = null,
  queryFn = query,
  ferramentas: ferramentasInjetadas,
  contratos: contratosInjetados,
  // G.22 (fase 4/5): injetável para `scripts/testar-poda-arquiteta.mjs`, mesmo
  // padrão de `queryFn`/`ferramentas`/`contratos` — em produção lê a ficha de
  // verdade em `${home}/acessos/<apelido>/ACESSOS.md` (fs real do Node,
  // passado aqui e não importado dentro de `acessos.ts`, que fica livre de
  // I/O). `null` (o padrão do teste que não passa nada) cai no mesmo `null`
  // de uma ponte sem `lerFicha` no bundle — ver `lerFichaEfetiva` abaixo.
  lerFicha: lerFichaInjetada,
  // G.29, passo 2 (simulação sem modelo): o historiador e o juiz são os dois únicos "fundos" que chamam modelo por conta
  // própria (Haiku e Sonnet). `scripts/simular-agentes.mjs` os desliga — por estas duas injeções ou, se `main()` nasce
  // pelo stdin, por `MIKOSHI_SEM_FUNDO=1` — para a simulação não gastar um token. `undefined` = os de verdade; `null` = nenhum.
  historiador: historiadorInjetado,
  juiz: juizInjetado,
  // FLUXO-V3 F5: o documentador de fundo, injetável como o historiador (a simulação sem modelo passa `null`).
  documentador: documentadorInjetado,
  // 21/12: quem enfileira a passada de documentação (injetável para a suíte; em produção, o de `passada-de-documentacao.mjs`).
  disparadorDaPassada: disparadorDaPassadaInjetado,
  // 23/12: quem solta a varredura do registro de dificuldades (injetável para a suíte; em produção, `dispararVarredura` de `dificuldades.mjs`).
  disparadorDasDificuldades: disparadorDasDificuldadesInjetado,
  // G30 §3: a marca de teste do pedido (`{ referencia, desde?, ate?, ritmoDoDubleMs?, rodada? }`); `null` = atividade de verdade.
  teste = null,
  sair = (codigo) => process.exit(codigo),
  // A registrada que esta abertura deve assumir (`pedido.json` → `assumir.slug`, já validado). Vai para o ambiente ANTES de as ferramentas
  // existirem: `assumir_atividade` (no bundle) e o hook do `PreToolUse` leem `MIKOSHI_ASSUMIR_SLUG` para a guarda sob executor.
  assumirSlug = ''
}) {
  if (assumirSlug) process.env.MIKOSHI_ASSUMIR_SLUG = assumirSlug
  mensagemDoJean = mensagemJean || ''
  contextoPorSessao.limpar()
  modoTeste = null
  const ferramentas = ferramentasInjetadas ?? (await carregarFerramentas())
  if (!ferramentas) {
    sair(1)
    return
  }
  const { criar, estimarCustoUsd } = ferramentas
  // docs/PLANO-MULTI-REPO.md (fase 1): a lista de repositórios vem no pedido,
  // da plataforma. Inválida, a atividade NÃO abre: seguir como "pasta só" abria sem NENHUMA regra por repositório (branch base,
  // "escrita só em", protegidos) e o defeito só aparecia depois do plano, com dois oks do dono gastos (18/11, ficha do Ctrle com
  // 30 entradas). `validarRepositorios` só devolve `ok: false` quando a ficha TEM lista (ausente/vazia é válida), então projeto
  // de pasta única continua abrindo como sempre. O mesmo evento `erro` que a abertura já usa (bundle ausente) chega à tela com
  // o motivo e o que corrigir; o processo sai com 1. Ponte com bundle antigo (sem `validarRepositorios`) ignora o campo.
  if (projeto && ferramentas.validarRepositorios) {
    const v = ferramentas.validarRepositorios(projeto.pasta ?? '', projeto.repositorios)
    if (!v.ok) {
      enviar({
        event: 'erro',
        tipo: 'repositorios-invalidos',
        mensagem: `A atividade não abriu: a lista de repositórios da ficha do projeto está inválida (${v.motivo}). Corrija a lista na ficha do projeto (regras dos repositórios) e abra a atividade de novo.`
      })
      sair(1)
      return
    } else {
      projeto = { apelido: projeto.apelido, pasta: projeto.pasta, ...(v.repositorios.length ? { repositorios: v.repositorios } : {}) }
    }
  }
  if (modo !== 'consulta') await ligarVpnNaAbertura(home, projeto, enviar)
  const contratos = contratosInjetados ?? (await carregarContratosDaVps(home))
  if (!contratos) {
    sair(1)
    return
  }
  // G.29: o que a metodologia viva precisou contornar (seção que veio da semente, contrato da arquiteta ainda no formato
  // antigo…) fica no log — aviso para o Jean, não erro: a sessão sobe do mesmo jeito.
  if (Array.isArray(contratos.avisos) && contratos.avisos.length) {
    enviar({ event: 'contratos-aviso', avisos: contratos.avisos })
  }
  // G.29: os papéis só ligam com o bundle e os contratos completos; senão a ponte conduz como antes (Arquiteta única).
  // Nos modos consulta/exec-* ela é sempre a de antes, então nem tenta.
  const carga = await carregarAgentes(contratos)
  const agentes = modo ? null : carga.agentes
  const comporContrato = carga.comporContrato
  if (!modo && !agentes) enviar({ event: 'agentes-desligados', motivo: carga.motivo })
  // O contrato da Arquiteta única (modos e atividade legada): núcleo + contrato inteiro, ou só o contrato, na ponte antiga.
  const contratoDaArquitetaUnica = comporContrato ? comporContrato(contratos, 'arquiteta') : contratos.arquiteta
  // G.20 §7: a consulta é GERAL quando `trabalho.ts` mandou o envelope
  // `{ apelido: 'geral' }` (sem projeto para inferir) — só faz sentido dentro
  // do modo consulta; um `modo` de condução normal nunca chega com esse
  // apelido.
  const ehGeral = modo === 'consulta' && projeto?.apelido === 'geral'
  // G.20 §4: o contrato de sempre continua a base nos dois modos — o bloco
  // de consulta só ACRESCENTA a instrução de não conduzir, nunca substitui a
  // visão técnica/do projeto que o contrato já dá. G.20 §7: geral soma mais
  // uma frase (`BLOCO_CONSULTA_GERAL`) por cima.
  const systemPromptBase =
    modo === 'consulta'
      ? `${contratoDaArquitetaUnica}\n\n${BLOCO_CONSULTA}${ehGeral ? BLOCO_CONSULTA_GERAL : ''}`
      : modo === 'exec-spec'
        ? `${contratoDaArquitetaUnica}\n\n${blocoExecSpec(documento)}`
        : modo === 'exec-plan'
          ? `${contratoDaArquitetaUnica}\n\n${blocoExecPlan(documento, plano)}`
          : contratoDaArquitetaUnica

  // G.22 (fase 4/5, docs/G22-INTEGRACOES-E-ACESSOS.md §2.5): a FICHA DE
  // ACESSOS deste projeto — lida AQUI, na VPS (ela é a verdade, não o PC), e
  // só quando há projeto de verdade (`ehGeral` nunca tem ficha — `lerFicha`
  // já devolve 'ausente' para o apelido 'geral', mas pular a chamada evita um
  // `projeto?.apelido` vazio virando caminho de arquivo por acidente).
  //
  // `lerFichaEfetiva` é `null` em três casos, tratados IGUAL — sessão sobe
  // exatamente como antes desta etapa, sem integração nenhuma: (1) o teste
  // passou `lerFicha: null` de propósito (não é o que está sendo provado
  // ali); (2) ninguém passou nada E o bundle não trouxe `lerFicha` (ponte
  // anterior a esta etapa); (3) o projeto não tem `apelido` (não deveria
  // acontecer em produção, mas não é motivo para derrubar a sessão).
  const lerFichaEfetiva =
    lerFichaInjetada ?? (ferramentas.lerFicha ? (h, ap) => ferramentas.lerFicha(h, ap, { existsSync, readFileSync }) : null)
  const estadoFicha =
    lerFichaEfetiva && projeto?.apelido ? lerFichaEfetiva(home, projeto.apelido) : { estado: 'ausente' }

  if (estadoFicha.estado === 'invalida') {
    // "o evento de aviso que já existe" (G.22 §2.5 fase 4): o mesmo `event:
    // 'aviso'` que `avisar()` emite para o ciclo de atividade — aqui é
    // informativo, sem atividade nenhuma por trás, então vai direto por
    // `enviar()` (sem o arquivo `.aviso.json`: não há o que o Jean precise
    // encontrar se o app estiver fechado, a ficha continua lá esperando ser
    // corrigida). Comportamento de hoje continua: sem integração nenhuma.
    enviar({
      event: 'aviso',
      tipo: 'ficha-invalida',
      texto: `A ficha de acessos deste projeto (${home}/acessos/${projeto?.apelido}/ACESSOS.md) está inválida: ${estadoFicha.motivo} — seguindo sem nenhuma integração, como se não houvesse ficha.`
    })
  }

  const planoAcessos =
    estadoFicha.estado === 'ok' && ferramentas.planoDeIntegracoes
      ? ferramentas.planoDeIntegracoes({
          politica: estadoFicha.politica,
          documento: estadoFicha.documento,
          modo,
          ponteDir: BASE
        })
      : null

  const blocoRepos = ferramentas.blocoRepositorios ? ferramentas.blocoRepositorios(projeto) : ''
  // Consulta geral não tem projeto; as outras levam regras, decisões e as últimas atividades.
  // Um erro aqui nunca derruba a sessão: sem o bloco, ela sobe como antes.
  // Função e não valor: a sessão nova por atividade (laço de pernas, abaixo) remonta o bloco, porque a atividade
  // que acabou de fechar pode ter mudado regras, decisões e a lista das últimas atividades.
  const montarBlocoContexto = () => {
    if (ehGeral || !ferramentas.blocoContextoDoProjeto) return ''
    try {
      // `base`: onde moram o mudancas-da-plataforma.md e o índice das chamadas ao ambiente (bloco 4, 2026-10-26).
      // 02/11: rodada de teste com ponto de partida fixo — o mundo termina na data da referência (`teste.corte`, do inicio.json).
      const corte = typeof teste?.corte === 'string' && Number.isFinite(Date.parse(teste.corte)) ? teste.corte : undefined
      return ferramentas.blocoContextoDoProjeto(projeto, home, { existsSync, readFileSync, readdirSync }, {
        base: BASE,
        agora: Date.now(),
        ...(corte ? { corte } : {}),
        ...extrasDaPistaDoContexto(home, projeto?.apelido)
      })
    } catch (err) {
      enviar({ event: 'aviso', tipo: 'contexto-do-projeto', texto: `não consegui montar o contexto do projeto: ${String(err?.message || err)}` })
      return ''
    }
  }
  // G.29: `base` é o contrato da perna (núcleo + contrato do papel, ver `contratoDaPerna`); sem ele vale o da Arquiteta única
  // (`systemPromptBase`: os modos, ou a atividade legada). O resto — repositórios, contexto do projeto e a ficha de acessos —
  // vai a todo papel: a PO precisa das decisões, o techlead do ambiente de teste, a QA dos hosts e do `entrarComo`.
  const comporSystemPrompt = (blocoContexto, base = systemPromptBase) => `${base}${blocoRepos}${blocoContexto}${planoAcessos ? planoAcessos.blocoPrompt : ''}`
  // O contexto do projeto é remontado na sessão nova por atividade (a que fechou pode ter mudado regras e decisões).
  let blocoContextoAtual = montarBlocoContexto()
  let systemPrompt = comporSystemPrompt(blocoContextoAtual)
  contextoDaSessao = { home, apelido: projeto?.apelido, modo }

  const integracoesParaCriar =
    estadoFicha.estado === 'ok' && planoAcessos
      ? {
          politica: estadoFicha.politica,
          ferramentasVercel: planoAcessos.ferramentasVercel,
          publicarBranch: planoAcessos.publicarBranch,
          caminhoContaEnv: join(home, 'acessos', '_contas', `${estadoFicha.politica.conta}.env`)
        }
      : undefined

  observarSentinela(ARQUIVO_INTERROMPER)

  // O reforço do item 3 (ver `criarRastreadorDeCompactacao`, acima).
  const rastreadorCompactacao = criarRastreadorDeCompactacao()
  /** Quantas compactações este processo viu (a guarda do laço, `avaliarCompactacao`). */
  let compactacoesNoProcesso = 0
  const janelasVistas = new Set()

  /**
   * G.25 §8, trilha de fundo (`ponte/historiador.mjs`) — só existe no ciclo
   * de verdade (não em `modo: 'consulta'`, que nunca abre atividade nenhuma:
   * sem `iniciar_atividade`/`marcar_fase`/`revisar_mudanca`/
   * `concluir_atividade`, os três marcos nunca disparariam, e construir o
   * historiador ali seria trabalho para nada).
   *
   * `arquivoSessao` é o MESMO caminho que `copiarSessaoParaAtividade` já usa
   * como origem (`join(SESSOES, \`${chaveArg}.jsonl\`)`) — é o próprio stdout
   * desta ponte, redirecionado para arquivo por `rodar-arquiteta.sh`: o
   * historiador lê de volta o que esta sessão acabou de escrever, o mesmo
   * arquivo que o `tail -F` do Windows já segue.
   */
  const historiador =
    historiadorInjetado !== undefined
      ? historiadorInjetado
      : modo === 'consulta'
        ? null
        : process.env.MIKOSHI_SEM_FUNDO === '1'
          ? HISTORIADOR_INERTE
          : iniciarHistoriador({
              pasta: null,
              arquivoSessao: join(SESSOES, `${chaveArg}.jsonl`),
              emitir: enviar
            })

  /**
   * FLUXO-V3 F5 (docs/FLUXO-V3.md §4) — o DOCUMENTADOR DE FUNDO (`ponte/documentador.mjs`), mesma condição de existência do
   * historiador (só no ciclo de verdade; inerte com `MIKOSHI_SEM_FUNDO=1`; injetável pelo teste). `deploy` vem da ficha de
   * acessos (G.22): `autonomo` (REIN) commita e publica a `.IA` na base; `jean` (DKT) deixa o diff como pendência — e sem
   * ficha vale `jean`, o degrau seguro. Quem o dispara é `criarOuvinteDoDocumentador`, no `ouvinteGeral` abaixo.
   */
  const passadaLigada = modo !== 'consulta' && documentacaoPorPassada(home, projeto?.apelido, projeto?.pasta)
  const documentador = escolherDocumentador({
    injetado: documentadorInjetado,
    modo,
    semFundo: process.env.MIKOSHI_SEM_FUNDO === '1',
    passadaLigada,
    criar: () =>
      iniciarDocumentador({
        home,
        emitir: enviar,
        deploy: deployDoDocumentador(estadoFicha),
        // 20/11: o custo do documentador cai DEPOIS do `custo-final` e nunca entrava no custo gravado da atividade (US$ 7,46 em 17 a 20/11).
        // Soma no `atividade.json` já arquivado, pelo slug de origem da passada, com o papel `documentador` (a conta por papel mostra o fundo
        // à parte da Arquiteta). `atividadesSvc` e `registrar` nascem abaixo: só são lidos quando uma passada termina, bem depois.
        somarCusto: ({ slug, usd }) => {
          let somado = null
          registrar((svc) => {
            somado = svc?.somarCustoNaArquivada?.(slug, 'documentador', usd) ?? null
          })
          return somado
        }
      })
  })

  /**
   * G.28 E8 — o ÍNDICE (`ponte/indice.mjs`), aberto uma vez por processo
   * (mesma exceção de `modo: 'consulta'` do historiador, acima: sem ciclo
   * de atividade, não há o que projetar). `abrirIndice` pode falhar (disco
   * cheio, `node:sqlite` indisponível numa VPS mais velha) — capturado
   * aqui, fora do `enviar()`, porque É a ABERTURA que falhou, não a
   * projeção de um evento; o índice simplesmente fica ausente pelo resto
   * do processo (`ouvinteIndice` continua `null`), e `validar-fluxo.mjs`
   * cai para o caminho por arquivo (item 3 do pedido).
   */
  let indiceDb = null
  if (modo !== 'consulta') {
    try {
      indiceDb = abrirIndice()
      ouvinteIndice = criarOuvinteDoIndice(indiceDb)
    } catch (err) {
      enviar({ event: 'indice-erro', mensagem: String(err?.message || err).slice(0, 300) })
    }
  }

  /**
   * G.28 E6 — o JUIZ DE TRAJETÓRIA (`ponte/juiz.mjs`), mesma condição de
   * existência do historiador. Recebe `indiceDb` (pode ser `null`, se a
   * abertura acima falhou) para projetar a nota em `atividades.juizNota`
   * quando o índice existe — sem depender dele para funcionar (`JUIZ.md`/
   * `atividade.json.juiz` são a fonte, o índice é só mais um lugar para
   * consultar a mesma nota).
   *
   * `arquivoSessao`: MESMO caminho vivo que o historiador usa (ver o
   * comentário dele, acima) — G.25 §11: o juiz lê este arquivo em vez do
   * `<pasta>/sessao.jsonl` arquivado, que só ganha conteúdo bem mais tarde
   * (`copiarSessaoParaAtividade`/`acrescentarCaudaDaSessao`).
   */
  const juiz =
    juizInjetado !== undefined
      ? juizInjetado
      : modo === 'consulta'
        ? null
        : process.env.MIKOSHI_SEM_FUNDO === '1'
          ? JUIZ_INERTE
          : iniciarJuiz({ home, emitir: enviar, indiceDb, arquivoSessao: join(SESSOES, `${chaveArg}.jsonl`) })

  // Um só `ouvinteGeral` (o slot que já existia para o historiador) agora
  // compõe historiador + juiz — os dois rastreiam o slug do MESMO jeito,
  // cada um no seu próprio fechamento (`criarOuvinteDoHistoriador`/
  // `criarOuvinteDoJuiz`), e nenhum dos dois pode derrubar o outro: cada
  // ouvinte já embrulha o que faz de verdade (`aoMarco`) numa fila com
  // `.catch()` própria — o juiz é a exceção: `criarOuvinteDoJuiz` só
  // DETECTA (G.25 §11), quem dispara é `main()`, depois da cauda (ver perto
  // de `acrescentarCaudaDaSessao()`, mais abaixo).
  // 21/12: só a pista da VPS dispara a passada; dentro da instância (`MIKOSHI_EXECUTOR`) nada é disparado, o pós-fechamento faz isso na VPS.
  const ouvintePassada = ouvinteDaPassadaSeLigada({ passadaLigada, executor: !!process.env.MIKOSHI_EXECUTOR, semFundo: process.env.MIKOSHI_SEM_FUNDO === '1', apelido: projeto?.apelido, home, disparar: disparadorDaPassadaInjetado ?? enfileirarEDispararPassada })
  // 23/12: o registro de dificuldades vale para todo projeto com apelido. Espera 90 s: a cauda do `sessao.jsonl` e a pasta em `backlog/` chegam depois do fim da ferramenta.
  const ouvinteDificuldades = ouvinteDasDificuldadesSeLigado({ modo, teste, executor: !!process.env.MIKOSHI_EXECUTOR, semFundo: process.env.MIKOSHI_SEM_FUNDO === '1', apelido: projeto?.apelido, home, disparar: disparadorDasDificuldadesInjetado ?? ((d) => dispararVarreduraDeDificuldades({ ...d, espera: 90 })) })
  if (historiador || juiz || documentador || ouvintePassada || ouvinteDificuldades) {
    const ouvinteHistoriador = historiador ? criarOuvinteDoHistoriador(historiador, home) : null
    ouvinteJuiz = juiz ? criarOuvinteDoJuiz(home) : null
    // FLUXO-V3 F5: o documentador de fundo entra na mesma composição, no próprio fechamento (um não derruba o outro).
    const ouvinteDocumentador = documentador ? criarOuvinteDoDocumentador(documentador, home) : null
    ouvinteGeral = (msg) => {
      if (ouvinteHistoriador) ouvinteHistoriador(msg)
      if (ouvinteJuiz) ouvinteJuiz(msg)
      if (ouvinteDocumentador) ouvinteDocumentador(msg)
      if (ouvintePassada) ouvintePassada(msg)
      if (ouvinteDificuldades) ouvinteDificuldades(msg)
    }
  }

  // `modeloDoTurno` vem do `system:init` (mesmo `msg.model` que já alimentava o evento `sessao`) porque é o único
  // lugar em que o SDK diz qual modelo está rodando.
  let modeloDoTurno = null
  // Instrumentação (2026-10-22): o PORQUÊ de cada ferramenta é a última frase que a Arquiteta disse antes de
  // chamá-la, e o uso de cada chamada ao modelo vira um evento `uso` — uma vez por mensagem do modelo (o SDK
  // pode repetir a mesma `message.id` quando divide uma resposta em pedaços).
  let ultimaNarracao = ''
  const mensagensComUso = new Set()
  // ESTIMATIVA DE CONDUÇÃO (src/main/custos.ts). Decisão do Jean (2026-10-25): a condução de cada atividade é só o
  // que foi gasto ENQUANTO ela esteve ativa. Este processo atravessa várias atividades seguidas (a Arquiteta fecha
  // uma, pergunta "e agora?" e o pedido novo cai na mesma conversa), e o acumulado antigo era do processo inteiro:
  // em 24/10 cada atividade da cadeia gravou o acumulado — 4,6 → 7,1 → 10,1 → 13,2 → 16,6 → 17,7 — e a Visão geral,
  // o Traço e o total da semana (~US$ 830) contaram o mesmo gasto várias vezes. Agora a conta é a SOMA das
  // estimativas por mensagem (os mesmos números dos eventos `uso`, cada um no preço do modelo que o gerou — o
  // acumulado antigo repreçava as pernas de Opus pelo Sonnet pós-gate e somava a mesma `message.id` repetida pelo
  // SDK) menos o que as atividades já fechadas levaram.
  let conducaoEstimadaUsd = 0
  let conducaoJaAtribuidaUsd = 0
  /** 17/11: a conta de uma atividade foi fechada DENTRO da chamada em curso (o ajuste do custo real dessa chamada já não é da próxima atividade). */
  let contaFechadaNaChamada = false
  // `null` quando o bundle não trouxe `estimarCustoUsd` (ponte antiga) — e
  // `custoDaConducaoUsd` fica de fora do objeto de opções nesse caso, o que
  // faz `estado_da_atividade` mostrar só as fases, como sempre mostrou.
  const custoDaConducaoUsd = estimarCustoUsd ? () => Math.max(0, conducaoEstimadaUsd - conducaoJaAtribuidaUsd) : null
  /** A atividade fechou (concluir/cancelar/respondida): o que a condução gastou até aqui é dela; a próxima começa do zero. */
  /** 17/11 (noite): o slug da atividade cuja conta fechou nesta chamada: é no `atividade.json` arquivado dela que entra o acerto do custo real. */
  let slugDaContaFechada = null
  const fecharContaDaConducao = estimarCustoUsd
    ? (slug) => {
        const levou = custoDaConducaoUsd()
        conducaoJaAtribuidaUsd = conducaoEstimadaUsd
        contaFechadaNaChamada = true
        slugDaContaFechada = typeof slug === 'string' && slug ? slug : null
        return levou
      }
    : null

  /**
   * G.27 §6 — o `toolUseId` de cada `ferramenta-inicio` (`bloco.type ===
   * 'tool_use'`, abaixo) até o `tool_result` correspondente chegar: guarda o
   * NOME (o `tool_result` da API não carrega nome, só `tool_use_id`) e o
   * instante, para `ms` ser medido entre os dois. `Map`, não objeto — chaves
   * são ids do SDK, nunca previsíveis. Vive pelo `main()` inteiro (mesma
   * régua de `conducaoEstimadaUsd`, acima): uma troca de perna (`resume`) não perde
   * o par — o `tool_use_id` continua o mesmo id do SDK.
   */
  const inicioDeFerramenta = new Map()

  /**
   * G.29 — a perna que está rodando AGORA. As ferramentas a consultam por `papelAtual` (`opts.papelAtual`) para saber quem
   * as chamou; começa na Arquiteta de antes (`legado`) e `aplicarPerna` (no laço de pernas, abaixo) a troca a cada perna.
   */
  let pernaCorrente = { papel: 'arquiteta', legado: true, atividade: null, pasta: null }
  /**
   * G.29 — o único jeito de a ponte gravar no `atividade.json`: o `AtividadeService` (o mesmo código das ferramentas), em vez
   * de reescrever o JSON à mão aqui. `aoMudar` fica mudo: a troca de perna não é transição de estado, e o evento `atividade`
   * que a plataforma lê continua vindo das ferramentas. `null` com os papéis desligados.
   */
  const atividadesSvc =
    agentes && home && projeto?.apelido
      ? new agentes.AtividadeService({ home, projeto: { apelido: projeto.apelido, pasta: projeto.pasta }, aoMudar: () => {} })
      : null
  /** Gravar o papel/sessão/custo nunca derruba a sessão: é registro, e a atividade segue sem ele. */
  const registrar = (acao) => {
    try {
      acao(atividadesSvc)
    } catch (err) {
      enviar({ event: 'aviso', tipo: 'registro-do-papel', texto: `não consegui gravar o registro do papel na atividade: ${String(err?.message || err)}` })
    }
  }

  // --- G30: o modo teste desta sessão ------------------------------------------------------------------------------------
  // A marca do pedido é completada aqui (`rodada` = a próxima livre na régua, `regua` = a pasta dela) e vai às ferramentas por
  // `criar({ teste })`: `iniciar_atividade`/`assumir_atividade` a copiam para o `atividade.json`. Marca inválida é aviso, não
  // erro — a sessão sobe como atividade de verdade. Só no ciclo de verdade (os modos não têm cartão de ciclo) e com os papéis
  // ligados (o fim da rodada fecha pelo `AtividadeService`).
  let testeDaSessao = null
  if (teste && !modo) {
    // Retomada (o vigia relança com o MESMO pedido.json, que não traz `rodada`) de uma atividade que já tem a marca no disco: a marca
    // é a dela. Recompletar daria "a próxima livre" — em 28/10 a retomada na QA da rodada 1 anunciou "rodada 2" e criou
    // `~/regua/<ref>/rodada-2/` vazia (o dublê e o fim da rodada já liam o disco; só o anúncio e a pasta saíam errados).
    const vivaMarcada = projeto?.apelido ? atividadeViva(home, projeto.apelido) : null
    const marcaNoDisco = vivaMarcada ? lerJsonSeguro(join(vivaMarcada.pasta, 'atividade.json'))?.teste : null
    const c =
      marcaNoDisco && typeof marcaNoDisco.referencia === 'string' && Number.isInteger(marcaNoDisco.rodada) && typeof marcaNoDisco.regua === 'string'
        ? { ok: true, teste: marcaNoDisco, doDisco: true }
        : completarTesteDoPedido(teste, home)
    if (c.ok) {
      testeDaSessao = c.teste
      // A pasta da rodada na régua nasce já: é ela que reserva o número (`proximaRodada` conta por ela) — uma rodada que morre
      // antes do primeiro marco não deixa a seguinte reusar o número. Falha aqui não derruba a sessão.
      try {
        if (!c.doDisco) mkdirSync(testeDaSessao.regua, { recursive: true })
      } catch {
        // sem a pasta, o instantâneo/fim tentam de novo
      }
    } else enviar({ event: 'aviso', tipo: 'teste-invalido', texto: `A marca de teste do pedido veio inválida (${c.erro}) — seguindo como atividade de verdade, com o Jean nos cartões.` })
  }
  if (!modo && projeto?.apelido && atividadesSvc) {
    modoTeste = prepararModoTeste({ testeDaSessao, home, projeto, ferramentas, registrar, custoDaConducaoUsd, fecharContaDaConducao, documentador })
    if (testeDaSessao) enviar({ event: 'modo-teste', referencia: testeDaSessao.referencia, rodada: testeDaSessao.rodada, desde: testeDaSessao.desde, ate: testeDaSessao.ate, ritmoDoDubleMs: testeDaSessao.ritmoDoDubleMs, regua: testeDaSessao.regua })
  }

  // 17/11 (noite): a ficha relida a cada retorno de ferramenta (ver `aplicarRegrasRelidas`). Só em projeto de vários repositórios, que é
  // onde a lista existe; a hora de partida é a desta sessão, então o que a web gravou antes dela (e já veio no pedido) não conta.
  let fichaLidaEm = new Date().toISOString()
  // 20/11: sessão que NASCEU sem lista é projeto de pasta única de verdade — lista inválida já não chega aqui (a atividade nem abre, ver a
  // validação na entrada de `main`), então não há mais o caso "nasceu sem lista por a ficha estar quebrada" que esta releitura não alcançava.
  const fichaMudou = () => {
    if (!projeto?.repositorios?.length || !ferramentas.validarRepositorios) return null
    const nova = listaDeRepositoriosMaisNova(ARQUIVO_REPOSITORIOS, fichaLidaEm)
    if (!nova) return null
    fichaLidaEm = nova.em
    const v = ferramentas.validarRepositorios(projeto.pasta ?? '', nova.repositorios)
    if (!v.ok) {
      enviar({ event: 'aviso', tipo: 'ficha-relida-invalida', texto: `As regras dos repositórios foram salvas na ficha, mas a lista veio inválida (${v.motivo}): esta sessão segue com as regras de antes.` })
      return null
    }
    const { mudancas, ignoradas } = aplicarRegrasRelidas(projeto.repositorios, v.repositorios)
    if (!mudancas.length && !ignoradas.length) return null
    enviar({ event: 'ficha-relida', mudancas, ignoradas })
    return (
      (mudancas.length
        ? `**A ficha do projeto mudou agora** (o Jean salvou as regras dos repositórios): ${mudancas.join('; ')}. Já vale nesta sessão a partir desta chamada, para o dev, o revisor e a documentação que nascerem daqui em diante: confira com \`simular_guarda\` antes de seguir.`
        : '**A ficha do projeto foi salva agora**, sem mudar regra que valha nesta sessão.') + (ignoradas.length ? ` Não vale nesta sessão: ${ignoradas.join('; ')}.` : '')
    )
  }

  // 21/12: a MESMA leitura do card serve ao fecho da atividade (`concluir_atividade`) e à abertura da PO (`passoDoCardNaAbertura`, mais abaixo).
  const lerCardDaPonte = process.env.MIKOSHI_EXECUTOR
    ? // Abertura de uma registrada na instância: ela ainda não é "viva" (`registrada` fica fora de `atividadeViva`), mas a pasta dela é onde o retrato tem de chegar.
      lerCardPelaVps({ casa: home, slug: (apelidoDoPedido) => atividadeViva(home, apelidoDoPedido)?.slug ?? (slugParaAssumir({ slug: process.env.MIKOSHI_ASSUMIR_SLUG }) || undefined) })
    : lerCardPelaWeb({ casa: home })
  const servidor = criar({
    home,
    base: BASE,
    // As duas pistas: projeto com executor visto da VPS — o serviço só enxerga e só cria atividade da pista `vps`.
    ...(projeto?.apelido && ehPontePistaVps(home, projeto.apelido) ? { soPistaVps: true } : {}),
    // G.29: quem está com a bola nesta perna — `{ papel, momento? }`. As ferramentas que dependem do papel (a triagem só vale
    // para quem pediu, o veredito só para a QA) leem daqui; o estado em si, elas leem do `atividade.json`.
    papelAtual: () => ({ papel: pernaCorrente.papel, ...(pernaCorrente.momento ? { momento: pernaCorrente.momento } : {}) }),
    // Item A (rodada 0 da REIN): o teto de observações por perna, consultado pelo handler de `observar_projeto` (ver `tetoDeObservacao`,
    // definida mais abaixo, junto do gancho — a seta adia a leitura para a hora da chamada).
    tetoDeObservacao: () => tetoDeObservacao(),
    // 16/11 (rodada 7 da REIN, achado 1): a observação que a própria ferramenta recusa antes de rodar não gasta o teto.
    devolverObservacao: () => devolverObservacao(),
    projeto,
    contratoExecutor: contratos.executor,
    contratoRevisor: contratos.revisor,
    // As secoes que valem so numa situacao (fase paralela, git cego): elas
    // sairam do contrato base para nao gastar orcamento de instrucao em toda
    // sessao, e a arquiteta anexa cada uma a quem esta naquela situacao.
    situacionais: contratos.situacionais ?? {},
    emitir: enviar,
    perguntar,
    avisar,
    // 21/12: a leitura do card do Azure no fecho da atividade. Na VPS a ponte chama a web local; dentro da instância (MIKOSHI_EXECUTOR) não há web nem
    // arquivo da VPS: o pedido vai pelo canal do ambiente (função `card`), o executor lê na VPS e devolve o retrato em `atividades/<slug>/card/`.
    // O slug se resolve na hora da leitura (a ponte nasce antes de a atividade existir): na instância só há uma atividade viva.
    lerCard: lerCardDaPonte,
    recadoPendente,
    fichaMudou,
    // G.24 A5: ver o comentário de `copiarSessaoParaAtividade`, acima.
    copiarSessaoParaAtividade,
    contextoFoiPodado: rastreadorCompactacao.contextoFoiPodado,
    ...(custoDaConducaoUsd ? { custoDaConducaoUsd, fecharContaDaConducao } : {}),
    ...(integracoesParaCriar ? { integracoes: integracoesParaCriar } : {}),
    // G.25 §10 item 2 (rodada 4d): o MESMO `modo`/`documento` que montou
    // `blocoExecSpec`/`blocoExecPlan` no `systemPrompt`, acima — repassado
    // para `iniciar_atividade` gravar `Atividade.modo` e `Atividade.criterios`
    // em código, sem depender de a arquiteta reescrever o que já leu.
    ...(modo === 'exec-spec' || modo === 'exec-plan' ? { modo, documento } : {}),
    // G30 §3: a marca de teste completada, para `iniciar_atividade`/`assumir_atividade` copiarem (as ferramentas não leem o pedido).
    ...(testeDaSessao ? { teste: testeDaSessao } : {}),
    // 29/11/2026: o pedido como o Jean escreveu, para `iniciar_atividade` guardá-lo no `historico.md` quando a atividade nasce sem a casca da web.
    // Só o `mensagemJean` (o campo que nenhum modelo escreve): o `pedido` pode ter sido redigido por um modelo, e gravá-lo como palavra do Jean seria mentira.
    ...(String(mensagemJean ?? '').trim() ? { pedidoDoJean: String(mensagemJean) } : {})
  })

  // Só o ciclo de atividade (§A da 8.4b): a arquiteta NÃO edita arquivo nem
  // roda comando por conta própria — quem toca o projeto é o executor, por
  // `executar_fase`, e a evidência vem por `observar_projeto`, que passa pelo
  // classificador. Restringir aqui é o que impede a arquiteta de virar mais um
  // executor com outro nome. G.20 §4: em modo consulta, `permitidas` fica só
  // com as três de leitura (`ferramentasPermitidas`, topo do arquivo) — o
  // MESMO mecanismo de fechar por nome, um degrau mais apertado. G.20 §7: em
  // consulta GERAL, nem essas três (não há projeto para elas lerem).
  // G.22 (fase 4/5): a lista fechada de sempre, MAIS o que a ficha liberou
  // (`planoAcessos.permitidas` — já com o prefixo completo, `mcp__github__…`/
  // `mcp__railway__…`/`mcp__arquiteta__…`). Sem ficha (ou ficha inválida/sem
  // plano), `planoAcessos` é `null` e nada muda aqui — a mesma lista de
  // sempre, do mesmo jeito que antes desta etapa.
  // G.29: `let` — cada perna tem a sua lista (`aplicarPerna`); a da Arquiteta única é a de sempre.
  const permitidasDaArquitetaUnica = [...ferramentasPermitidas(modo, ehGeral), ...(planoAcessos ? planoAcessos.permitidas : [])]
  let permitidas = permitidasDaArquitetaUnica
  // 08/12: o pedido de cancelamento fica no disco enquanto a perna corrente não pode cumpri-lo (ver `recadoPendente`).
  pernaSemCancelar = () => !!pernaCorrente && !pernaCorrente.legado && modo !== 'consulta' && !permitidas.includes('mcp__arquiteta__cancelar_atividade')

  // As embutidas de HARNESS (subagente, agendamento, outra sessão/canal),
  // negadas pelo nome (§6.7).
  //
  // `Agent` é o nome atual; `Task` é o antigo, e os dois continuam vivos ao
  // mesmo tempo — a CLI ainda lista `Task` no `system:init` e o modelo emite
  // `Agent` no `tool_use`. É exatamente nessa costura que o buraco aparecia:
  // `allowedTools`/`canUseTool` não casavam com a chamada, e o `Agent` passava
  // sem que o `canUseTool` fosse sequer consultado. Por isso os DOIS nomes —
  // e, desde o G.25 §12 (rodada 4f), o resto da lista compartilhada com
  // `ponte-trabalho.mjs` (`ferramentas-negadas.mjs`): aqui é cinto além do
  // suspensório (`tools: []`, abaixo, já esvazia as embutidas), mas manter as
  // duas listas divergindo foi exatamente o que deixou o executor sem essa
  // proteção.
  const subagentes = FERRAMENTAS_DE_HARNESS

  // `allowedTools` é a primeira porta; esta é a segunda, e existe porque a
  // §5.4.1 item 4 mostrou que o SDK libera comandos triviais sem consultar o
  // `canUseTool` — a recíproca vale: não se confia numa porta só. Aqui a regra
  // é mais simples que a do envelope, porque a resposta certa é sempre a
  // mesma: fora do ciclo de atividade, a arquiteta não age.
  // G.29 melhorias por agente, item 10 — o TETO de `observar_projeto` por perna da Arquiteta na triagem e no fechamento
  // (`TETO_OBSERVACOES_POR_PERNA`); item 3 de 28/10: também no plano com PO (`TETO_OBSERVACOES_NO_PLANO`, 6; ver `tetoDeObservacoes`).
  // Na atividade de 27/10 ela fez 22 observações em 32 min de Opus (8 só nas duas triagens, 7 nos
  // fechamentos), relendo o projeto onde o prompt já tinha de trazer o material (item 9, acima). O contador é da PERNA: zera quando
  // `aplicarPerna` abre uma perna nova e NÃO zera numa retomada por `resume` da mesma (a sessão continua; ver o jsonl, lá).
  // `allowedTools` auto-aprova a ferramenta e o SDK nem consulta o `canUseTool` para ela (memória sdk-leitura-sem-canusetool),
  // então a regra vale no hook `PreToolUse` (o que de fato barra) E no `canUseTool` (cinto); o mesmo `tool_use_id` não conta duas vezes.
  let observacoesNaPerna = 0
  const observacoesPorChamada = new Map()
  /**
   * Item A da rodada 0 da REIN (28/10): os `tool_use_id` que o gancho/`canUseTool` contaram E deixaram passar, até o handler da ferramenta
   * consumi-los (`tetoDeObservacao`, abaixo). Medido em 28/10: o plano fez 12 observações com teto 6 e nenhuma recusa (perna nascida por
   * troca PO → plano num processo que começou na PO; um experimento com o SDK real, `/tmp/teste-hook-2queries.mjs`, mostrou que a 2ª
   * `query()` de um processo GANHA e PERDE ganchos normalmente, então a causa não é "só a primeira query registra"), e dois
   * `observar_projeto` em paralelo no mesmo turno geraram UM `hook-observacao`. A terceira barreira é o próprio handler: ele pergunta à
   * ponte o número desta chamada; uma chamada que o gancho já contou sai desta fila (não conta duas vezes), uma que NÃO passou pelo gancho
   * entra na contagem com um id sintético. O gancho e o `canUseTool` continuam como estão (as primeiras barreiras).
   */
  const observacoesAEntregarAoHandler = []
  const recusarObservacaoDeMais = (toolName, toolUseId) => {
    if (toolName !== FERRAMENTA_OBSERVAR || !pernaTemTetoDeObservacao(pernaCorrente)) return null
    const jaContada = !!toolUseId && observacoesPorChamada.has(toolUseId)
    const n = jaContada ? observacoesPorChamada.get(toolUseId) : ++observacoesNaPerna
    if (toolUseId && !jaContada) observacoesPorChamada.set(toolUseId, n)
    if (observacaoPassa(pernaCorrente, n)) {
      if (toolUseId && !jaContada) observacoesAEntregarAoHandler.push(toolUseId)
      return null
    }
    if (!jaContada) {
      enviar({ event: 'observacao-recusada', papel: pernaCorrente.papel, momento: pernaCorrente.momento, n })
      enviar({ event: 'permissao-decidida', toolName, acao: 'estacionar', motivo: `teto de ${tetoDeObservacoes(pernaCorrente)} observações por perna (${pernaCorrente.papel}${pernaCorrente.momento ? `/${pernaCorrente.momento}` : ''}), chamada ${n}` })
    }
    return mensagemDoTeto(pernaCorrente)
  }
  const hookTetoDeObservacoes = async (input) => {
    // 28/10 (REIN): 12 observações no plano com teto 6 e nenhuma recusa; o teste seco passa e o SDK real nega por hook (provado em
    // /tmp/teste-hook-mcp.mjs). Este evento diz se o gancho é chamado e com que nome — é o que falta para achar a diferença.
    enviar({ event: 'hook-observacao', tool: input?.tool_name ?? null, toolUseId: input?.tool_use_id ?? null, n: observacoesNaPerna + 1, teto: tetoDeObservacoes(pernaCorrente) })
    const recusa = recusarObservacaoDeMais(input?.tool_name, input?.tool_use_id)
    return recusa ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: recusa } } : {}
  }
  /**
   * Item A: a terceira barreira, consultada pelo handler de `observar_projeto` (`opts.tetoDeObservacao`, arquiteta.ts) no começo de cada
   * chamada. Devolve `{ teto, n, mensagem }` — o handler recusa quando `n > teto` — ou `null` quando a perna não tem teto. A contagem
   * fica aqui, por perna (zera em `aplicarPerna`, carrega do jsonl na retomada): uma chamada que o gancho já contou sai da fila
   * `observacoesAEntregarAoHandler`; uma que não passou por ele é contada agora, com id sintético, e o `hook-observacao` com
   * `onde: 'ferramenta'` deixa escrito que o gancho não a viu.
   */
  // Rodada 1 da REIN (28/10, tarde): com a fila acima o plano fez 10 observações, o gancho viu 5 e a ferramenta não recusou nenhuma
  // — o handler é quem vê TODA chamada real, então a contagem dele é a verdade: `chamadasAoHandler` cresce a cada chamada e `n` é o
  // maior entre ela e o que o gancho já contou para o mesmo id (a fila só evita contar em dobro). O evento sai só para a não vista.
  let chamadasAoHandler = 0
  const tetoDeObservacao = () => {
    if (!pernaTemTetoDeObservacao(pernaCorrente)) return null
    const teto = tetoDeObservacoes(pernaCorrente)
    const contada = observacoesAEntregarAoHandler.shift()
    const doGancho = contada !== undefined && observacoesPorChamada.has(contada) ? observacoesPorChamada.get(contada) : null
    chamadasAoHandler++
    const n = Math.max(doGancho ?? 0, chamadasAoHandler, doGancho === null ? ++observacoesNaPerna : observacoesNaPerna)
    if (doGancho === null) observacoesPorChamada.set(`ferramenta-${n}`, n)
    if (n > observacoesNaPerna) observacoesNaPerna = n
    if (doGancho === null) enviar({ event: 'hook-observacao', tool: FERRAMENTA_OBSERVAR, toolUseId: null, n, teto, onde: 'ferramenta', chamadasAoHandler })
    return { teto, n, mensagem: mensagemDoTeto(pernaCorrente) }
  }

  /**
   * 16/11 (rodada 7 da REIN, achado 1): na rodada, um `observar_projeto` cru foi recusado INTEIRO pela ferramenta (`cut` fora da lista)
   * e mesmo assim comeu uma das 6 do plano — a 7ª chamada, com só 5 leituras úteis, bateu no teto e a varredura dos testes ficou de
   * fora. O gancho conta ANTES de a ferramenta validar; quando o handler recusa sem ter rodado nada (`ok: false`), ele chama isto e a
   * contagem desce. Só desce o que foi contado: a que o teto recusou nunca chega aqui, e a que rodou e falhou (saída ≠ 0) continua contando.
   */
  const devolverObservacao = () => {
    if (!pernaTemTetoDeObservacao(pernaCorrente)) return
    if (observacoesNaPerna > 0) observacoesNaPerna--
    if (chamadasAoHandler > 0) chamadasAoHandler--
  }

  const canUseTool = async (toolName, input, opcoes) => {
    const recusaDeObservacao = recusarObservacaoDeMais(toolName, opcoes?.toolUseID)
    if (recusaDeObservacao) return { behavior: 'deny', message: recusaDeObservacao }
    if (permitidas.includes(toolName)) return { behavior: 'allow', updatedInput: input }
    if (subagentes.includes(toolName)) {
      // Terceira porta, e a que deixa rastro: se um `Agent` chegar até aqui,
      // o motivo específico aparece no JSONL e a §6.7 não precisa ser
      // redescoberta lendo turno por turno.
      const motivo =
        'subagente nasce sem as ferramentas do ciclo e sem acesso ao projeto — o que ele "revisar" é palpite, e o julgamento voltaria como se fosse evidência'
      enviar({ event: 'permissao-decidida', toolName, acao: 'estacionar', motivo })
      return { behavior: 'deny', message: `Fora do papel da arquiteta: ${motivo}.` }
    }
    // G.29: nas pernas por papel a recusa diz de quem é a perna e o que ela TEM — o agente que bateu numa ferramenta de outro
    // papel (a QA tentando ler arquivo, o techlead tentando mudar o plano) corrige no turno seguinte em vez de insistir.
    if (!pernaCorrente.legado) {
      const meus = permitidas.filter((n) => n.startsWith('mcp__arquiteta__')).map((n) => n.replace('mcp__arquiteta__', ''))
      const motivo = `a ferramenta não é do papel ${pernaCorrente.papel}${pernaCorrente.momento ? ` (${pernaCorrente.momento})` : ''}; as deste papel são: ${meus.join(', ')}`
      enviar({ event: 'permissao-decidida', toolName, acao: 'estacionar', motivo })
      return { behavior: 'deny', message: `Fora do papel: ${motivo}.` }
    }
    const motivo =
      'a arquiteta não age no projeto por conta própria — quem toca o código é o executor, por executar_fase, e evidência se colhe com observar_projeto'
    enviar({ event: 'permissao-decidida', toolName, acao: 'estacionar', motivo })
    return { behavior: 'deny', message: `Fora do papel da arquiteta: ${motivo}.` }
  }

  /**
   * G.25 §8, alavanca 2 — a condução muda de modelo NO MEIO da mesma
   * atividade: Opus até o gate do plano aprovar, Sonnet 5 (`modeloPosGate()`)
   * dali em diante. O SDK não troca modelo DENTRO de um `query()` em curso
   * (`options.model` só vale na abertura da sessão) — a troca é FECHAR a
   * query atual (`queryAtual.interrupt()`) e abrir outra com `resume` no
   * MESMO `sessionId` e o novo `model`, a mesma mecânica que já existia aqui
   * para reconectar uma sessão morta (`resume: sessaoArg`, o que este loop
   * generaliza), só que disparada de DENTRO do próprio processo — sem
   * depender do lado Windows relançar nada (`trabalho.ts` não é território
   * desta rodada, e hoje ele nunca passa um `sessaoArg` de verdade: os dois
   * `argumentos: [chave, modelo, '']` de `entregarAArquiteta`/
   * `consultarArquiteta` mandam sessão vazia sempre — a troca em pleno voo
   * tinha que viver 100% aqui, ou não aconteceria).
   *
   * `modo === 'exec-plan'` (G.21): o plano já chega APROVADO — não há gate
   * para esperar (`aprovar_plano` volta aprovado na hora, via
   * `respostaPrevia`), então a sessão nasce DIRETO no modelo pós-gate, sem
   * jamais interromper nada. Nos outros modos (hand-off normal e
   * `exec-spec`), a primeira perna roda no `modeloArg` de sempre (Opus) e
   * troca UMA vez, no instante em que `enviar()` (topo do arquivo) detecta o
   * gate aprovado e chama `ouvinteGatePlano`.
   *
   * Cada iteração deste `for` é uma PERNA: uma chamada a `queryFn`, um
   * `for await` até o fim (natural ou por interrupção). Duas pernas no
   * caminho normal (Opus → Sonnet), uma só no exec-plan e no caminho sem
   * gate nenhum (consulta).
   */
  const jaNasceNoModeloPosGate = modo === 'exec-plan'
  let modeloCorrente = jaNasceNoModeloPosGate ? modeloPosGate() : modeloArg || undefined
  let promptCorrente = pedido
  let resumeCorrente = sessaoArg || undefined
  // Relançada (vigia/web) numa sessão que já carregou outra atividade: a viva de agora começa conversa nova.
  if (resumeCorrente && modo !== 'consulta') {
    const slugVivo = atividadeViva(home, projeto?.apelido)?.slug
    if (!deveRetomarSessao({ sessaoArg: resumeCorrente, eventos: lerEventosDoJsonl(join(SESSOES, `${chaveArg}.jsonl`)), slugVivo })) {
      enviar({ event: 'sessao-nova', motivo: 'atividade-anterior-fechada', slug: slugVivo, retomadaDescartada: resumeCorrente })
      resumeCorrente = undefined
    }
  }
  let jaTrocouModelo = jaNasceNoModeloPosGate

  /**
   * G.29 — as PERNAS POR PAPEL. Cada iteração do `for` abaixo é uma perna de UM papel (ou a da Arquiteta única, `legado`).
   * `pernaPendente` é a perna que o laço vai ABRIR na próxima iteração (`aplicarPerna` troca contrato, ferramentas e modelo);
   * as pernas que continuam a mesma (resposta do Jean, texto que vira pergunta) não a mexem.
   */
  /**
   * 08/12: a perna da Arquiteta que só cancela. `fechamento` porque é o momento dela com `cancelar_atividade` em qualquer estado; o
   * prompt é só a ordem (`ordemDoCancelamento`, posta na abertura da perna pelo laço). `null` sem atividade viva.
   */
  const pernaDoCancelamento = () => {
    const viva = atividadeViva(home, projeto?.apelido)
    const atividade = viva?.pasta ? lerJsonSeguro(join(viva.pasta, 'atividade.json')) : null
    if (!viva || !atividade) return null
    return { papel: 'arquiteta', momento: 'fechamento', legado: false, atividade, pasta: viva.pasta, cancelamento: true }
  }
  let pernaPendente = decidirPerna({ agentes, home, apelido: projeto?.apelido, modo })
  // O vigia relança a perna de quem tem a vez; com um pedido de cancelamento esperando e a vez num papel que não cancela, abre a Arquiteta.
  if (!pernaPendente.legado && pernaPendente.atividade && modo !== 'consulta' && pedidoDeCancelamentoPendente() && !agentes.ferramentasDoPapel(pernaPendente.papel, pernaPendente.momento, { comPo: pernaPendente.atividade?.comPo === true }).includes('cancelar_atividade')) {
    pernaPendente = pernaDoCancelamento() ?? pernaPendente
  }
  // Os eventos do arranque (o aviso de sessão nova, por exemplo) já saem como do papel que vai abrir.
  atorCorrente = pernaPendente.legado ? 'arquiteta' : pernaPendente.papel
  let motivoDaPerna = 'inicio'
  let trocasDePerna = 0
  // O modelo que o lançador mandou vale para a PO e a Arquiteta (Opus, ou o capricho do Jean); o do vigia numa atividade em
  // `executando` é o da execução, que NÃO é o da Arquiteta da triagem — então não conta como capricho.
  // Item B da rodada 0 da REIN (28/10): um Haiku no argumento também não é capricho — é o modelo da última perna (a QA, a triagem) que um
  // relançamento repassa (`respostas.ts` da web manda o `modelo` da última sessão depois do gate). Na rodada 0 o fechamento foi julgado pelo
  // teto do Haiku (150 mil) e descartou a sessão do plano (159 mil): a guarda de contexto e `modeloDoPapel` têm de ver o modelo da PERNA
  // NOVA, e um Haiku herdado do lançador no `modeloArg` chegaria a `modeloDoPapel('arquiteta', 'fechamento', modeloArg)` como se fosse Opus.
  const modeloOpusArg = modeloArg && modeloArg !== modeloPosGate() && !/haiku/i.test(modeloArg) ? modeloArg : undefined
  // O disallowed e o MCP de integrações da Arquiteta única (os de sempre) e os da perna corrente.
  const disallowedDaArquitetaUnica = [
    ...(modo === 'consulta'
      ? [
          ...subagentes,
          ...(ehGeral ? [...FERRAMENTAS_DE_LEITURA, ...FERRAMENTAS_DO_CICLO] : FERRAMENTAS_DO_CICLO).map((n) => `mcp__arquiteta__${n}`)
        ]
      : subagentes),
    ...(planoAcessos ? planoAcessos.negadas : [])
  ]
  let disallowedAtual = disallowedDaArquitetaUnica
  let comIntegracoes = true

  /** Item O: o que só a ponte sabe e a abertura da QA precisa — a ficha do projeto e a última resposta do Jean a uma pergunta da QA (do jsonl). */
  const extrasDaAberturaDaQa = (perna) =>
    perna.papel === 'qa'
      ? {
          fichaDeQa: fichaDeQaParaOPrompt(lerFichaDeQa(agentes, projeto)),
          respostaDoJean: ultimaRespostaDoJeanAQa(lerEventosDoJsonl(join(SESSOES, `${chaveArg}.jsonl`))),
          // Ponte antiga (bundle sem a função) segue sem o bloco, como sempre foi.
          dadosCriados: perna.pasta && agentes.blocoDosDadosCriados ? agentes.blocoDosDadosCriados(perna.pasta) : '',
          complementos: complementosDaAtividade(perna)
        }
      : {}
  /** BP: os complementos do Jean nos cartões DESTA atividade (o jsonl é do projeto e acumula; corta pela criação da atividade). */
  function complementosDaAtividade(perna) {
    try {
      const desde = perna.pasta ? String(lerJsonSeguro(join(perna.pasta, 'atividade.json'))?.criadaEm ?? '') : ''
      return desde ? blocoDosComplementosDoJean(complementosDoJean(lerEventosDoJsonl(join(SESSOES, `${chaveArg}.jsonl`)), desde)) : ''
    } catch {
      return ''
    }
  }
  /** Item N: de onde vem a volta do techlead (o que a abertura dele destaca): a QA reprovou, o review pediu correção, ou outra mudança. */
  // FLUXO-V3: a volta depois da revisão do código (momento `revisao`) também é 'review' — a abertura diz o que fazer com as correções e a publicação.
  const origemDaVoltaDoTechlead = (anterior) => (anterior?.papel === 'qa' ? 'qa' : anterior?.papel === 'arquiteta' && (anterior.momento === 'fechamento' || anterior.momento === 'revisao') ? 'review' : 'outra')

  /** O prompt de uma sessão NOVA do papel (ver `promptDeAbertura`). No lançamento leva também o que o lançador mandou, se diferir do pedido. */
  /** Item D7: as ferramentas da perna (nomes curtos, as da ficha com o prefixo próprio) para a linha do fecho de toda abertura. */
  const ferramentasDaPerna = (perna) => permitidasDaPerna({ agentes, perna, planoAcessos }).map((n) => n.replace(/^mcp__arquiteta__/, ''))

  /** 21/12: o que o passo da abertura achou do card e da documentação (`passoDoCardNaAbertura`); só a PO nova do lançamento o recebe. */
  let cardNaAbertura = null
  /**
   * O passo da abertura da PO: lê o card da atividade que a web criou (a casca `recebida`, com o `card`) pelo MESMO leitor do fecho, deixa o retrato e as
   * decisões do time em `<pasta da atividade>/card/` e vê se a documentação está em dia (atrasada, só avisa: 28/12). Atividade sem casca (a PO ainda vai abri-la) ou sem card
   * não lê nada: só o aviso da documentação vale (na instância, que só vê o estado pela leitura do card, nem ele). Nunca lança.
   */
  const abrirComOCard = async () => {
    try {
      // A registrada que esta abertura assume na instância (`assumir.slug` do pedido) ainda não é "viva", mas é nela que o retrato e as decisões do time
      // têm de ficar: depois do `assumir_atividade` ela é a atividade, e a guarda de `aprovar_spec` as lê da pasta dela.
      const slugAssumido = slugParaAssumir({ slug: process.env.MIKOSHI_ASSUMIR_SLUG })
      const pastaDaRegistrada = slugAssumido && process.env.MIKOSHI_EXECUTOR && existsSync(join(home, 'atividades', slugAssumido, 'atividade.json')) ? join(home, 'atividades', slugAssumido) : null
      const viva = projeto?.apelido ? (atividadeViva(home, projeto.apelido) ?? (pastaDaRegistrada ? { pasta: pastaDaRegistrada } : null)) : null
      const ficha = viva?.pasta ? lerJsonSeguro(join(viva.pasta, 'atividade.json')) : null
      let card = null
      if (ficha) {
        try {
          card = agentes?.cardDaAtividade ? (agentes.cardDaAtividade(ficha)?.card ?? null) : Number.isInteger(ficha.card) && ficha.card > 0 ? ficha.card : null
        } catch {
          card = null
        }
      }
      const r = await passoDoCardNaAbertura({
        home,
        apelido: projeto?.apelido,
        pasta: viva?.pasta ?? null,
        card: viva?.pasta ? card : null,
        lerCard: lerCardDaPonte,
        naInstancia: !!process.env.MIKOSHI_EXECUTOR,
        emitir: enviar
      })
      return { ...r, pasta: viva?.pasta ?? null }
    } catch (err) {
      enviar({ event: 'card-na-abertura', ok: false, motivo: String(err?.message || err).slice(0, 300) })
      return null
    }
  }
  /**
   * 24/12/2026: os trabalhos rápidos do card (`card/<N>.trabalhos.json` da pasta da atividade, que a abertura da PO grava na VPS e a leitura do card traz
   * para a instância) na abertura de QUALQUER perna: a QA que abre a tela pela URL de novo, depois de uma sessão do chat provar que só o menu serve, é o caso
   * que o originou. Só a leitura da pasta; nunca lança (erro vira bloco vazio), porque nada daqui pode impedir uma sessão de abrir.
   */
  const trabalhosDoCardNaPerna = (perna) => {
    try {
      if (!perna || perna.legado) return ''
      return blocoDosTrabalhosDaAtividade(perna.pasta ?? atividadeViva(home, projeto?.apelido)?.pasta)
    } catch {
      return ''
    }
  }
  const promptDaPernaNova = (perna, { lancamento = false, anterior = null, semOCard = false } = {}) => {
    const literal = pedidoDoGate(home, projeto?.apelido, mensagemDoJean)?.texto ?? ''
    // Item 3: o plano traz o material inline, e o índice da `.IA` vem de cada repositório do projeto (ou da pasta, se for de um só).
    const repositorios = projeto?.repositorios?.length ? projeto.repositorios : projeto?.pasta ? [{ nome: projeto.apelido ?? 'projeto', pasta: projeto.pasta }] : []
    const abertura = promptDeAbertura(perna.papel, perna.momento, {
      pedido: literal || pedido,
      comPo: perna.atividade?.comPo === true,
      pasta: perna.pasta ?? null,
      repositorios,
      origem: origemDaVoltaDoTechlead(anterior),
      ferramentas: ferramentasDaPerna(perna),
      ...extrasDaAberturaDaQa(perna),
      ...extrasDaAberturaDaTriagem(perna)
    })
    // 14/11 (ponto 6): o legado hoje (parâmetros lidos e fatos de ambiente) na abertura da PO e da Arquiteta do plano.
    const assumirNaAbertura = perna.papel === 'po' && lancamento ? blocoDeAssumirNaAbertura(process.env.MIKOSHI_ASSUMIR_SLUG) : ''
    // 21/12: o card do Azure e as decisões do time (e, se a documentação estava atrasada, o aviso) vão no bloco de abertura, não no system prompt.
    // 22/12: também a Arquiteta sem PO, que escreve a SPEC (`ehArquitetaQueEscreveASpec`). No arranque ela recebe o passo que acabou de rodar; quando a PO abriu a
    // atividade e passou a bola (o perfil dispensa a PO só depois de `iniciar_atividade`), o resultado do passo da PO, já em mãos, vai à sessão nova dela, sem reler
    // o card. A SPEC que a passagem leu do Jean (`semOCard`) não leva o bloco: é o texto dele. A Arquiteta do plano de uma atividade COM PO não o recebe.
    const escreveASpecSemPo = ehArquitetaQueEscreveASpec(perna)
    const recebeOCard = (perna.papel === 'po' && lancamento) || (escreveASpecSemPo && !semOCard && (lancamento || anterior?.papel === 'po'))
    const cardNaAberturaDaPo = recebeOCard ? blocoDoCardNaAbertura(cardNaAbertura, cardNaAbertura?.pasta ?? perna.pasta, { papel: perna.papel }) : ''
    // Quem recebe o bloco do card (a PO e a Arquiteta que escreve a SPEC) já tem os trabalhos nele: não vão duas vezes.
    const trabalhosDoCard = recebeOCard ? '' : trabalhosDoCardNaPerna(perna)
    return comOCaderno(comOQueAcompanhou(`${abertura}${blocoDoLegadoNaAbertura(perna, home, projeto?.apelido)}${assumirNaAbertura}${cardNaAberturaDaPo}${trabalhosDoCard}`, { lancamento, literal }), perna)
  }
  /** Avaliação de 30/10 (triagem): a sessão NOVA da triagem leva as decisões do gate do plano (jsonl) e os complementos do Jean nos cartões. */
  const extrasDaAberturaDaTriagem = (perna) => {
    if (perna.papel !== 'arquiteta' || perna.momento !== 'triagem' || !perna.pasta) return {}
    try {
      const desde = String(lerJsonSeguro(join(perna.pasta, 'atividade.json'))?.criadaEm ?? '')
      return { decisoesDoPlano: decisoesDoPlanoNoJsonl(lerEventosDoJsonl(join(SESSOES, `${chaveArg}.jsonl`)), desde), complementos: complementosDaAtividade(perna) }
    } catch {
      return {}
    }
  }

  /**
   * Relançada pelo vigia/web numa perna nova (ou numa retomada de OUTRA perna, item 8): o texto do lançador (a resposta do Jean, o
   * aviso da retomada) não pode se perder; ele vai depois da abertura, quando difere do pedido literal do gate.
   */
  /** O caderno vai na abertura dos três papéis que o compartilham; dev, QA e revisor recebem só o pacote deles. */
  const comOCaderno = (abertura, perna) => {
    if (!['po', 'arquiteta', 'techlead'].includes(perna.papel)) return abertura
    let texto = ''
    try {
      const pasta = perna.pasta ?? atividadeViva(home, projeto?.apelido)?.pasta
      if (pasta && existsSync(join(pasta, ARQUIVO_DO_CADERNO))) texto = readFileSync(join(pasta, ARQUIVO_DO_CADERNO), 'utf8')
    } catch {
      // Sem o caderno a perna segue: a pasta da atividade continua lá.
    }
    return blocoDoCaderno(abertura, texto)
  }
  const comOQueAcompanhou = (abertura, { lancamento = false, literal = '' } = {}) => {
    const lancado = String(pedido ?? '').trim()
    return lancamento && literal && lancado && lancado !== literal.trim() ? `${abertura}

---

O que acompanhou este lançamento:

${lancado}` : abertura
  }

  /**
   * O modelo da perna (item 18): a régua por momento de `modeloDoPapel`. A perna pode mudar de modelo numa sessão retomada (o `resume`
   * aceita `model`). Decisões do Jean depois da rodada 0 (28/10): a QA leva o modelo que o plano escolheu (`plano.json.qa.modelo`, lido
   * da pasta da perna) e o techlead é no mínimo Sonnet — a variável que o baixaria é ignorada e o `aviso` sai UMA vez por processo.
   * `escolherModeloDoPapel` é do bundle novo; um bundle anterior cai no `modeloDoPapel` de sempre.
   */
  const avisosDeModeloEmitidos = new Set()
  /** Por que a perna usa o modelo que usa, quando saiu da regra padrão (triagem de ambiente no Opus): vai no evento `agente` como `modeloPorque`. */
  let modeloPorque = null
  const modeloDaPerna = (perna) => {
    // PENDENCIAS-V3 1.24/1.31: a triagem de ambiente ou contrato (motivo, fase de ambiente ou `bloqueia`) vai ao modelo forte — o Haiku
    // decidiu `git reset --hard` no servidor e leu `git log` de fases sem commit na quinta atividade da REIN.
    const extras =
      perna.papel === 'qa' && perna.pasta
        ? { modeloDaQa: lerJsonSeguro(join(perna.pasta, 'plano.json'))?.qa?.modelo ?? null }
        : perna.papel === 'arquiteta' && perna.momento === 'triagem' && perna.pasta
          ? { triagem: triagemParaOModelo(agentes, perna.pasta) }
          : {}
    const escolha = agentes.escolherModeloDoPapel ? agentes.escolherModeloDoPapel(perna.papel, perna.momento, modeloOpusArg, process.env, extras) : { modelo: agentes.modeloDoPapel(perna.papel, perna.momento, modeloOpusArg, process.env, extras) }
    if (escolha.aviso && !avisosDeModeloEmitidos.has(escolha.aviso)) {
      avisosDeModeloEmitidos.add(escolha.aviso)
      enviar({ event: 'aviso', tipo: 'modelo-abaixo-do-piso', papel: perna.papel, texto: escolha.aviso })
    }
    modeloPorque = escolha.porque ?? null
    return escolha.modelo
  }

  // --- Item 8: como cada perna abre a sessão (nova, retomada ou fork) --------------------------------------------------------
  /** Como a perna que está abrindo (ou a próxima) usa a sessão: `{ sessao: 'nova'|'retomada'|'fork', resume?, mesmaPerna }`. Vai no evento `agente` e em `prompts/`. */
  let sessaoDaPerna = { sessao: 'nova', mesmaPerna: false }
  /** `true` só na primeira chamada de `query()` do techlead que nasce por fork: o `forkSession` não vale nas continuações (texto → pergunta, troca de modelo). */
  let forkCorrente = false
  /** Ids de sessão que a ponte não retoma mais (contexto grande, ou a retomada falhou), com o motivo: a Arquiteta/techlead seguinte nasce nova e grava o id novo. */
  const sessoesDescartadas = new Map()
  /** Os eventos de um processo anterior (vigia/web relançaram) estão no jsonl; os deste, no rastreador de `enviar`. */
  const contextoDeSessao = (id) => {
    const memoria = contextoPorSessao.de(id)
    const disco = contextoDaSessaoNoJsonl(lerEventosDoJsonl(join(SESSOES, `${chaveArg}.jsonl`)), id)
    return { tokens: memoria.tokens ?? disco.tokens, cacheLeitura: memoria.cacheLeitura ?? disco.cacheLeitura, podado: memoria.podado || disco.podado, ultimoUsoEm: memoria.ultimoUsoEm ?? disco.ultimoUsoEm, compactacaoDesligada: memoria.compactacaoDesligada || disco.compactacaoDesligada, ultimaCompactacaoEm: memoria.ultimaCompactacaoEm ?? disco.ultimaCompactacaoEm }
  }

  /**
   * Decide e ANUNCIA a sessão da perna: `decidirSessaoDaPerna` + os eventos `sessao-nova` (motivo `contexto-grande` quando a guarda
   * de compactação manda nascer fresca; `papel-diferente` quando o lançador trouxe uma sessão que não é do papel). `anterior` é a perna
   * que acabou de passar a bola neste processo (nenhuma no arranque); `lancamento`, o arranque do processo.
   */
  const escolherSessao = (perna, { anterior = null, lancamento = false } = {}) => {
    const d = decidirSessaoDaPerna({
      perna,
      lancador: lancamento ? (resumeCorrente ?? null) : null,
      volta: !!anterior,
      contextoDe: contextoDeSessao,
      modelo: modeloDaPerna(perna),
      descartadas: sessoesDescartadas
    })
    const rotulo = { ator: perna.papel, papel: perna.papel, ...(perna.momento ? { momento: perna.momento } : {}) }
    if (d.descarte) {
      sessoesDescartadas.set(d.descarte.sessionId, d.descarte)
      enviar({
        event: 'sessao-nova',
        motivo: d.descarte.motivo,
        ...rotulo,
        retomadaDescartada: d.descarte.sessionId,
        razao: d.descarte.razao,
        tokens: d.descarte.tokens,
        teto: d.descarte.teto
      })
    } else if (d.sessao === 'nova' && d.lancadorDescartado) {
      enviar({ event: 'sessao-nova', motivo: 'papel-diferente', ...rotulo, retomadaDescartada: d.lancadorDescartado })
    }
    sessaoDaPerna = { sessao: d.sessao, ...(d.resume ? { resume: d.resume } : {}), mesmaPerna: !!d.mesmaPerna }
    resumeCorrente = d.resume
    forkCorrente = d.sessao === 'fork'
    return d
  }

  /** O prompt de abertura da perna conforme a sessão que `escolherSessao` decidiu. A retomada da MESMA perna segue com o texto do lançador (`pedido`). */
  const promptDaSessao = (perna, d, { anterior = null, lancamento = false, semOCard = false } = {}) => {
    if (d.sessao === 'nova') return promptDaPernaNova(perna, { lancamento, anterior, semOCard })
    if (d.mesmaPerna) return pedido
    const literal = pedidoDoGate(home, projeto?.apelido, mensagemDoJean)?.texto ?? ''
    let abertura
    const ferramentas = ferramentasDaPerna(perna)
    if (perna.papel === 'techlead' && d.sessao === 'fork') {
      // Item N: o fork leva o plano resumido e os critérios inline (a pasta) e, se já há correções abertas, de onde vêm; sem pasta, o apontamento curto.
      abertura = promptDeAbertura('techlead', undefined, { sessao: 'fork', pasta: perna.pasta ?? null, origem: origemDaVoltaDoTechlead(anterior), ferramentas })
    } else if (perna.papel === 'techlead') {
      abertura =
        anterior?.papel === 'arquiteta' && anterior.momento === 'triagem'
          ? promptDeVoltaDaTriagem(lerJsonSeguro(join(perna.pasta, 'triagem.json')), ferramentas)
          : promptDoTechleadEmOutraSessao('retomada', origemDaVoltaDoTechlead(anterior), perna.pasta ?? null, ferramentas)
    } else {
      abertura = promptDeAbertura(perna.papel, perna.momento, { pedido: literal || pedido, comPo: perna.atividade?.comPo === true, pasta: perna.pasta ?? null, sessao: 'retomada', ferramentas })
    }
    // 24/12: a sessão retomada de OUTRA perna (ou o fork do techlead) também abre sabendo dos trabalhos rápidos do card; a da MESMA perna (acima) já os viu.
    return comOCaderno(comOQueAcompanhou(`${abertura}${trabalhosDoCardNaPerna(perna)}`, { lancamento, literal }), perna)
  }

  // --- Item 19: os prompts de cada perna na pasta da atividade -----------------------------------------------------------------
  /** Pernas que abriram antes de a atividade existir (a PO, antes do `iniciar_atividade`): gravam assim que a pasta nascer. */
  const promptsPendentes = []
  let avisouErroDePrompts = false
  const descarregarPrompts = () => {
    if (!promptsPendentes.length || modo === 'consulta') return
    const pasta = atividadeViva(home, projeto?.apelido)?.pasta
    if (!pasta) return
    while (promptsPendentes.length) {
      const { dados, agora } = promptsPendentes.shift()
      try {
        gravarPromptDaPerna(pasta, dados, agora)
      } catch (err) {
        // Registro nunca derruba a sessão: a atividade segue sem o arquivo, e o aviso sai uma vez.
        if (!avisouErroDePrompts) {
          avisouErroDePrompts = true
          enviar({ event: 'aviso', tipo: 'prompts-da-perna', texto: `não consegui gravar prompts/ na pasta da atividade: ${String(err?.message || err)}` })
        }
      }
    }
  }

  /** Abre a perna: contrato, ferramentas, modelo e o registro de quem tem a bola. A Arquiteta única (`legado`) não muda nada do que era. */
  const aplicarPerna = (perna, motivo) => {
    pernaCorrente = perna
    atorCorrente = perna.legado ? 'arquiteta' : perna.papel
    // Perna nova zera o contador de observações; a `retomada` (processo relançado por `resume` da MESMA perna) conta o que o jsonl já viu.
    observacoesPorChamada.clear()
    observacoesAEntregarAoHandler.length = 0
    chamadasAoHandler = 0
    observacoesNaPerna = !perna.legado && motivo === 'retomada' && pernaTemTetoDeObservacao(perna) ? observacoesJaFeitasNoJsonl(lerEventosDoJsonl(join(SESSOES, `${chaveArg}.jsonl`)), perna) : 0
    // Item E: as ferramentas chamadas nesta perna e as cutucadas já dadas (a continuação da mesma perna não zera: é a mesma sessão).
    chamadasNaPerna.length = 0
    cutucadasSemEntrega = 0
    nomesSemPrefixo.clear()
    cutucadasDoPrefixo = 0
    if (perna.legado) {
      permitidas = permitidasDaArquitetaUnica
      disallowedAtual = disallowedDaArquitetaUnica
      comIntegracoes = true
      deixarSoAsFerramentasDaPerna(servidor, null)
      systemPrompt = comporSystemPrompt(blocoContextoAtual)
      return
    }
    permitidas = permitidasDaPerna({ agentes, perna, planoAcessos })
    comIntegracoes = agentes.ferramentasDoPapel(perna.papel, perna.momento, { comPo: perna.atividade?.comPo === true }).includes(agentes.MARCADOR_INTEGRACOES)
    disallowedAtual = negadasDaPerna({ agentes, permitidas, subagentes, planoAcessos, comIntegracoes })
    deixarSoAsFerramentasDaPerna(servidor, permitidas)
    modeloCorrente = modeloDaPerna(perna)
    // Item M (rodada 0 da REIN): o contexto do projeto é POR PAPEL — techlead e QA levam só as seções deles (`contextoDoProjetoPorPapel`);
    // a QA leva ainda a ficha de QA do projeto, como seção própria. PO e Arquiteta continuam com o bloco inteiro.
    const contextoDaPerna = contextoDoProjetoPorPapel(blocoContextoAtual, perna)
    const fichaDaQa = perna.papel === 'qa' ? `\n\n### Ficha de QA do projeto\n\n${fichaDeQaParaOPrompt(lerFichaDeQa(agentes, projeto))}` : ''
    systemPrompt = comporSystemPrompt(
      `${contextoDaPerna}${fichaDaQa}`,
      contratoDaPerna({ comporContrato, contratos, perna, semTela: perna.papel === 'qa' && projetoSemTela(agentes, projeto) })
    )
    registrar((svc) => svc?.definirAgente(perna.papel))
    // Item 8: `sessao` diz se a perna abriu conversa nova, retomou a sessão (a da Arquiteta, nos três momentos) ou nasceu de um fork
    // (o techlead); `sessaoDe` é a sessão retomada/forkada. Item 18: `modelo` é o DA PERNA — retomar a sessão do plano (Opus) na triagem
    // (Haiku) é permitido, e é este evento que mostra a troca.
    enviar({
      event: 'agente',
      papel: perna.papel,
      ...(perna.momento ? { momento: perna.momento } : {}),
      modelo: modeloCorrente,
      ...(modeloPorque ? { modeloPorque } : {}),
      motivo,
      sessao: sessaoDaPerna.sessao,
      ...(sessaoDaPerna.resume ? { sessaoDe: sessaoDaPerna.resume } : {})
    })
  }

  // A sessão do papel só se retoma se for a MESMA que ele gravou em `atividade.sessoes`; a do lançador (a última do jsonl) de
  // outro papel, ou que o disco não conhece, vira sessão nova — com o aviso, para o log dizer por que a conversa recomeçou.
  // Item 8: duas exceções, ambas decididas por `decidirSessaoDaPerna` — a Arquiteta retoma `sessoes.arquiteta` mesmo que o lançador
  // tenha trazido outra (a última do jsonl costuma ser a do techlead ou da QA), e o techlead que ainda não tem sessão nasce por fork dela.
  if (!pernaPendente.legado) {
    const d = escolherSessao(pernaPendente, { lancamento: true })
    if (d.mesmaPerna) motivoDaPerna = 'retomada'
    else {
      // 21/12: o card e as decisões do time chegam à PO ANTES do primeiro turno (documentação atrasada vira aviso, sem espera). Nunca impede a sessão.
      if (abreComCardNaAbertura({ perna: pernaPendente, d, modo, lancamento: true })) cardNaAbertura = await abrirComOCard()
      promptCorrente = promptDaSessao(pernaPendente, d, { lancamento: true })
    }
  }
  /** Item 19: `true` entre abrir uma perna (`aplicarPerna`) e o `init` dela, que é quando o id da sessão existe e o prompt se grava. */
  let pernaRecemAberta = false
  /** Item E: os nomes CURTOS das ferramentas que a perna corrente chamou (zera em `aplicarPerna`) e quantas vezes ela já foi cutucada sem entrega. */
  const chamadasNaPerna = []
  let cutucadasSemEntrega = 0
  /** 08/12: as ferramentas da perna chamadas pelo nome curto neste turno (e não refeitas com o nome completo depois) e as voltas já dadas por isso. */
  const nomesSemPrefixo = new Set()
  let cutucadasDoPrefixo = 0

  let sessionId = sessaoArg || null
  // SOMADO por perna, não substituído: `total_cost_usd` de uma sessão
  // RETOMADA (`resume`) começa do zero de novo (documentado no SDK — "resumed
  // sessions start fresh") — se a troca de modelo abrir uma segunda perna, o
  // custo da primeira (a perna em Opus) só sobrevive se for somado aqui ANTES
  // de a segunda sobrescrever. Sem isto, `turno-fim` mentiria pra baixo toda
  // vez que a troca acontecesse.
  let custoUsd = 0
  /** 16/11 (rodada 9, item 9): o `total_cost_usd` BRUTO da última perna (a medição confere o custo da chamada contra ele). */
  let custoAcumuladoDaSessao = 0
  /**
   * 17/11: a soma das estimativas por mensagem DESTA chamada (do último `result` para cá) e o papel que as gerou. No `result`, a
   * diferença para o custo real da chamada entra na conta do papel (`ajusteDaConducao`, custo-da-sessao.mjs).
   */
  let estimadoDaChamadaUsd = 0
  let papelDoEstimado = null
  let resultadoTexto = ''
  let subtype = 'success'
  let textosViraramPergunta = 0
  /** 20/11: a SPEC de passagem é tentada UMA vez por processo, na primeira abertura da PO (`abrirPelaPassagemDaSpec`). */
  let passagemTentada = false

  for (;;) {
    let trocaPendente = false
    // G.29: a troca de papel que ESTA perna pediu (`interrupt()` no ponto da checagem) e a da Arquiteta única são coisas
    // diferentes; só a segunda existe na perna `legado`.
    let trocaDePapel = null
    if (pernaPendente) {
      if (pernaPendente.cancelamento) {
        // O pedido sai do disco aqui, quando a perna que o cumpre abre (antes, ele ficava esperando por quem não podia cumpri-lo).
        const papelAnterior = pernaCorrente.legado ? 'arquiteta' : pernaCorrente.papel
        const pedidoDoCancelamento = consumirPedidoDeCancelamento()
        promptCorrente = ordemDoCancelamento(pedidoDoCancelamento, motivoDaPerna === 'inicio' ? decidirPerna({ agentes, home, apelido: projeto?.apelido, modo }).papel : papelAnterior)
        enviar({ event: 'cancelamento-encaminhado', de: motivoDaPerna === 'inicio' ? null : papelAnterior, texto: String(pedidoDoCancelamento ?? '').slice(0, 300) })
      }
      aplicarPerna(pernaPendente, motivoDaPerna)
      pernaPendente = null
      pernaRecemAberta = true
    }
    // Item 19: só a primeira `query()` de uma perna grava prompt (as continuações — texto que vira pergunta, troca de modelo — são a mesma perna).
    const abriuPernaNova = pernaRecemAberta
    pernaRecemAberta = false
    // Item 8: a retomada/fork que esta `query()` TENTA (a retomada da mesma perna, relançada, já era assim e segue sem rede de proteção).
    const tentouRetomar = abriuPernaNova && !pernaCorrente.legado && !!resumeCorrente && !sessaoDaPerna.mesmaPerna
    let recebeuInit = false
    let erroDaRetomada = null
    let resultadoDaPerna = null
    if (!jaTrocouModelo && pernaCorrente.legado) {
      ouvinteGatePlano = () => {
        trocaPendente = true
      }
    }

    // Os hooks da perna: o do "assuma a registrada" (fora da consulta, com projeto) e o teto de observações (só nas pernas que o têm).
    const hooksPreToolUse = [
      ...(modo !== 'consulta' && projeto?.apelido ? [{ matcher: 'mcp__arquiteta__assumir_atividade', hooks: [hookAssumirFechaRecebida(home, projeto.apelido, enviar)] }] : []),
      ...(modo !== 'consulta' && pernaTemTetoDeObservacao(pernaCorrente) ? [{ matcher: FERRAMENTA_OBSERVAR, hooks: [hookTetoDeObservacoes] }] : [])
    ]
    // 28/10: o que esta query() registra de hook (ver `hook-observacao`).
    if (!pernaCorrente.legado) enviar({ event: 'hooks-da-perna', papel: pernaCorrente.papel, momento: pernaCorrente.momento ?? null, teto: tetoDeObservacoes(pernaCorrente), matchers: hooksPreToolUse.map((h) => h.matcher) })
    // 20/11: a SPEC DE PASSAGEM (ver `abrirPelaPassagemDaSpec`): com `/exec-spec` e uma SPEC pronta, a plataforma abre a atividade, grava a SPEC e
    // leva o cartão ao Jean SEM sessão de modelo da PO. Uma tentativa por processo, só na abertura da PO (nunca nos modos do app, nem em retomada).
    if (abriuPernaNova && !passagemTentada && !modo && !resumeCorrente && !pernaCorrente.legado && pernaCorrente.papel === 'po' && agentes) {
      passagemTentada = true
      const viva = atividadeViva(home, projeto?.apelido)
      const passagem = await abrirPelaPassagemDaSpec({
        agentes,
        texto: mensagemDoJean || pedido,
        projeto,
        estadoDaViva: viva?.estado ?? null,
        pastaDaViva: () => atividadeViva(home, projeto?.apelido)?.pasta ?? null,
        base: BASE,
        multiRepo: (projeto?.repositorios?.length ?? 0) >= 2,
        enviar,
        // A atividade nasceu agora: a PO é o papel dela (o loop faria o mesmo na primeira mensagem de ferramenta), senão o `atividade.json` seria lido como legado.
        aoAbrir: () => registrar((svc) => svc?.definirAgente('po')),
        rodadaEncerrada: () => !!modoTeste?.encerrada,
        // Os handlers das MESMAS ferramentas que a PO chamaria, com os mesmos eventos que o laço de mensagens emite para uma chamada dela.
        chamar: async (nomeCurto, args) => {
          const toolUseId = `passagem-${nomeCurto}-${Date.now()}`
          const nome = `mcp__arquiteta__${nomeCurto}`
          const em = Date.now()
          chamadasNaPerna.push(nomeCurto)
          enviar({ event: 'ferramenta-inicio', toolUseId, nome, input: args, ator: pernaCorrente.papel, modelo: 'plataforma (SPEC de passagem, sem modelo)' })
          let r
          try {
            r = await servidor.instance._registeredTools[nomeCurto].handler(args, {})
          } catch (err) {
            r = { isError: true, content: [{ type: 'text', text: `erro: ${String(err?.message || err)}` }] }
          }
          const textoDoRetorno = textoDoResultado(r?.content)
          const { ok, resumo } = resultadoDeFerramenta(nomeCurto, textoDoRetorno, r?.isError === true)
          enviar({ event: 'ferramenta-resultado', toolUseId, nome, ok, ms: Date.now() - em, ...(resumo !== undefined ? { resumo } : {}) })
          if (modoTeste && !modoTeste.encerrada) await modoTeste.aoResultadoDeFerramenta(nomeCurto, ok, textoDoRetorno)
          return { texto: textoDoRetorno, isError: !ok }
        }
      })
      if (passagem.destino === 'rodada-encerrada' || (modoTeste?.encerrada && !foiInterrompido)) {
        // G30 §5: a rodada de teste fechou no cartão da SPEC (`--ate spec`): nada mais a fazer, o processo termina como no fim de qualquer turno.
        subtype = 'success'
        resultadoTexto = `Rodada de teste encerrada (parou em ${modoTeste?.paradoEm ?? 'spec'}); a SPEC chegou ao cartão por passagem, sem a PO.`
        break
      }
      if (passagem.destino === 'bola') {
        // O Jean aprovou a SPEC (`plano`): a vez é da Arquiteta. Mesma passagem de bola do fim de uma perna (mais abaixo), sem perna de PO para acabar.
        const alvo = decidirPerna({ agentes, home, apelido: projeto?.apelido, modo })
        if (alvo.atividade && !alvo.legado && !mesmaPerna(pernaCorrente, alvo)) {
          trocasDePerna++
          const anterior = pernaCorrente
          const d = escolherSessao(alvo, { anterior })
          promptCorrente = promptDaSessao(alvo, d, { anterior, semOCard: true }) + (passagem.blocoParaArquiteta ? `\n\n---\n\n${passagem.blocoParaArquiteta}` : '')
          motivoDaPerna = 'troca'
          pernaPendente = alvo
          continue
        }
      }
      if (passagem.destino === 'po' && passagem.bloco) promptCorrente = `${promptCorrente}\n\n---\n\n${passagem.bloco}`
    }
    queryAtual = queryFn({
      prompt: promptCorrente,
      options: {
        ...(modeloCorrente ? { model: modeloCorrente } : {}),
        // 08/11 (decisão do Jean): a QA no desenho do dev — executa o roteiro dos critérios e relata; raciocinar mais só custa tempo.
        // 08/11: o techlead decide o teste e julga pelo pacote — raciocínio médio basta (o padrão, alto, gastava ~11 s por chamada).
        ...(pernaCorrente?.papel === 'qa' ? { effort: 'low' } : pernaCorrente?.papel === 'techlead' ? { effort: 'medium' } : {}),
        ...(systemPrompt ? { systemPrompt } : {}),
        // G.22 (fase 4/5): `github`/`railway` entram aqui SEM `env` nenhum — os
        // wrappers (`ponte/integracoes/mcp-github.sh`/`mcp-railway.sh`) leem o
        // `.env` da conta sozinhos; nenhum token passa pelo `mcpServers` do SDK
        // (que vira argv/`--mcp-config` do processo, legível por `ps`).
        // G.29: github/railway só sobem na perna que as usa (o fechamento) — as outras não têm as ferramentas e não pagam a partida.
        mcpServers: { arquiteta: servidor, ...(planoAcessos && comIntegracoes ? planoAcessos.mcpServers : {}) },
        // Item 19 (ver o comentário de `JANELA_AUTOCOMPACT_ARQUITETA`, no topo
        // do arquivo, para a conta): liga a poda automática do SDK.
        settings: configCompactacaoDaSessao(!!resumeCorrente && contextoDeSessao(resumeCorrente).compactacaoDesligada),
        // A porta ZERO, e a única que fecha de verdade: `tools: []` esvazia o
        // conjunto BASE de embutidas — nenhuma nasce, então não há o que negar
        // depois. As ferramentas de `mcpServers` não passam por aqui e
        // continuam inteiras; é o próprio SDK que separa as duas listas.
        //
        // Ela existe porque `allowedTools` NÃO é uma cerca: é uma lista de
        // auto-aprovação. Ferramenta de fora dela não fica proibida, fica
        // "sujeita a permissão" — e no caso do `Agent` essa permissão foi
        // concedida sem passar pelo `canUseTool`, que é como a arquiteta abriu
        // subagente duas vezes num turno de 2026-08-31 (§6.7).
        tools: [],
        // Cinto além do suspensório: se um dia `tools` mudar de semântica ou uma
        // embutida voltar por outro caminho (preset, skill, herança de sessão
        // retomada), estes dois nomes continuam removidos do contexto do modelo.
        // G.20 §4: em modo consulta, o ciclo inteiro entra aqui TAMBÉM — mesmo
        // cinto e suspensório de sempre: `allowedTools`/`canUseTool` já negam
        // (a segunda e a terceira porta), `disallowedTools` é a primeira. G.20
        // §7: em consulta GERAL as três de leitura entram junto (nenhuma MCP
        // sobra — `permitidas` já está vazia, `ferramentasPermitidas` acima).
        // G.22 (fase 4/5): `planoAcessos.negadas` some ao final dos dois ramos
        // — as sempre-negadas de conta (§2.5 item 5) e o que a ficha não
        // liberou neste nível, valendo nos dois modos (consulta e ciclo).
        // G.29: a lista é da perna (`aplicarPerna`); a da Arquiteta única é exatamente a expressão que morava aqui.
        disallowedTools: disallowedAtual,
        allowedTools: permitidas,
        // Os hooks de um repositório (docs-protegidos, parar-sem-review) reconhecem as
        // sessões da Mikoshi por esta variável — ver ponte-trabalho.mjs.
        env: { ...process.env, MIKOSHI_SESSAO: 'arquiteta', ...(pernaCorrente.legado ? {} : { MIKOSHI_PAPEL: pernaCorrente.papel }) },
        permissionMode: 'default',
        canUseTool,
        // G.20 §4: teto de turnos só na consulta — é pergunta e resposta, não
        // uma condução que pode legitimamente levar horas (o modo de sempre
        // não tem teto nenhum, de propósito).
        ...(modo === 'consulta' ? { maxTurns: 12 } : {}),
        // `forkSession` (item 8): o techlead que nasce da Arquiteta do plano — o SDK abre uma sessão NOVA com a história da
        // `resume` e deixa a da Arquiteta como está (o `init` devolve o id do fork).
        ...(resumeCorrente ? { resume: resumeCorrente, ...(forkCorrente ? { forkSession: true } : {}) } : {}),
        // "Assuma a registrada X" não deixa a casca `recebida` do próprio pedido barrar o assumir (ver o hook). E o teto de
        // observações da triagem/fechamento (G.29 melhorias por agente, item 10): o hook é o que barra, ver `recusarObservacaoDeMais`.
        ...(hooksPreToolUse.length ? { hooks: { PreToolUse: hooksPreToolUse } } : {})
      }
    })

    const resumeDaChamada = resumeCorrente
    const eraFork = forkCorrente
    forkCorrente = false
    let trocouNestaPerna = false
    let abrindoSessaoNova = false
    /** G30: a rodada de teste fechou nesta perna (fim da §5) e a query foi interrompida de propósito. */
    let encerrandoRodada = false
    /** Item C: a mensagem `user` corrente trouxe o `tool_result` de uma ferramenta de entrega? (ver `FERRAMENTAS_DE_ENTREGA`) */
    let respondeuEntrega = false

    try {
      for await (const msg of queryAtual) {
        if (msg.type === 'system' && msg.subtype === 'init') {
          recebeuInit = true
          sessionId = msg.session_id
          sessaoAtual = sessionId
          modeloDoTurno = msg.model
          enviar({
            event: 'sessao',
            sessionId,
            modelo: msg.model,
            ...(pernaCorrente.legado ? {} : { papel: pernaCorrente.papel, ...(pernaCorrente.momento ? { momento: pernaCorrente.momento } : {}), sessao: sessaoDaPerna.sessao })
          })
          // Item 19: o system prompt e o prompt de abertura desta perna, na pasta da atividade (ou em memória até ela existir).
          if (abriuPernaNova && !pernaCorrente.legado && modo !== 'consulta') {
            promptsPendentes.push({
              agora: new Date(),
              dados: {
                papel: pernaCorrente.papel,
                momento: pernaCorrente.momento,
                modelo: modeloCorrente ?? msg.model,
                sessao: sessaoDaPerna.sessao,
                sessionId,
                de: sessaoDaPerna.resume,
                systemPrompt,
                prompt: promptCorrente
              }
            })
            descarregarPrompts()
          }
          // G.29: a sessão do papel fica no `atividade.json`; é por ela que a MESMA volta ao mesmo papel (relançamento, triagem
          // respondida) retoma a conversa em vez de abrir outra. Sem atividade viva ainda (a PO antes do `iniciar_atividade`)
          // o serviço não acha onde gravar e a PO simplesmente não tem sessão registrada — o relançamento abre uma nova.
          if (!pernaCorrente.legado) registrar((svc) => svc?.gravarSessaoDoPapel(pernaCorrente.papel, sessionId))
          // A atividade viva (a recebida no envio, ou a que esta sessão retoma) marca o começo do registro: a tela
          // mostra o que acontece desde o primeiro passo, sem esperar o iniciar_atividade (2026-10-22).
          const vivaNoInicio = modo === 'consulta' ? null : atividadeViva(home, projeto?.apelido)
          if (vivaNoInicio) enviar({ event: 'atividade', resumo: { projeto: projeto?.apelido, slug: vivaNoInicio.slug, titulo: vivaNoInicio.titulo, estado: vivaNoInicio.estado } })
        } else if (msg.type === 'assistant') {
          // ACUMULA o `usage` de CADA mensagem — não substitui: o SDK manda o
          // uso da chamada de API que gerou ESTA mensagem, não um total corrido,
          // e uma condução de várias idas e voltas faz várias chamadas no mesmo
          // turno (ver `custos.ts` para por que isto precisa existir).
          const uso = msg.message?.usage
          const idMensagem = msg.message?.id
          if (uso && (!idMensagem || !mensagensComUso.has(idMensagem))) {
            if (idMensagem) mensagensComUso.add(idMensagem)
            const modeloDaMensagem = msg.message?.model ?? modeloDoTurno
            const custoEstimadoUsd = estimarCustoUsd && modeloDaMensagem ? estimarCustoUsd(modeloDaMensagem, uso) : null
            // A condução da atividade viva é a soma destes mesmos números (ver `conducaoEstimadaUsd`, acima).
            if (Number.isFinite(custoEstimadoUsd)) {
              conducaoEstimadaUsd += custoEstimadoUsd
              estimadoDaChamadaUsd += custoEstimadoUsd
              papelDoEstimado = pernaCorrente.papel
              // G.29: a mesma estimativa, por papel — é o número que mostra se o techlead em Sonnet baixou a conta da Arquiteta.
              // A deduplicação por `message.id` acima vale para os dois totais.
              registrar((svc) => svc?.somarCustoDoPapel(pernaCorrente.papel, custoEstimadoUsd))
            }
            enviar({
              event: 'uso',
              ator: pernaCorrente.papel,
              modelo: modeloDaMensagem,
              entrada: uso.input_tokens ?? 0,
              saida: uso.output_tokens ?? 0,
              cacheEscrita: uso.cache_creation_input_tokens ?? 0,
              cacheLeitura: uso.cache_read_input_tokens ?? 0,
              custoEstimadoUsd
            })
          }
          // G.24 §3.E: cada bloco de texto ganha `tipo` (`classificarTexto`,
          // acima) ANTES de sair — o `contexto` é o próximo `tool_use` do MESMO
          // `content[]` (a mensagem inteira deste turno do modelo), o "junto
          // de/antes de" do doc. `conteudo` é lido uma vez fora do loop (não
          // `msg.message?.content` de novo a cada iteração) só por clareza — o
          // valor não muda no meio do `for`.
          //
          // G.25 §14 rodada 4h item (a): esta linha (e `classificarTexto`,
          // acima) ficam INTOCADAS de propósito — só cobre o texto da
          // ARQUITETA, que `classificarTexto` sempre classifica (nunca
          // nulo). Os `texto` sem `tipo` vistos na atividade do prazo são do
          // canal do EXECUTOR (`ponte-trabalho.mjs`, outro processo, nunca
          // passa por aqui) — ver o comentário de `classificarTexto`, acima,
          // para a investigação completa.
          const conteudo = msg.message?.content ?? []
          for (let i = 0; i < conteudo.length; i++) {
            const bloco = conteudo[i]
            if (bloco.type === 'text' && bloco.text) {
              const ferramentaAcompanhante = conteudo
                .slice(i)
                .find((b) => b.type === 'tool_use')
              const contexto = ferramentaAcompanhante
                ? { ferramenta: ferramentaAcompanhante.name, input: ferramentaAcompanhante.input }
                : null
              ultimaNarracao = bloco.text
              enviar({ event: 'texto', texto: bloco.text, tipo: classificarTexto(bloco.text, contexto) })
            } else if (bloco.type === 'tool_use') {
              // G.27 §6 — guarda nome+instante para o `tool_result`
              // correspondente (branch `msg.type === 'user'`, abaixo) medir
              // `ms` e não precisar carregar o nome sozinho.
              inicioDeFerramenta.set(bloco.id, { nome: bloco.name, em: Date.now() })
              // Item E: o que a perna chamou (nome curto) — é por isto que o fim do turno sabe se a entrega foi feita.
              chamadasNaPerna.push(String(bloco.name ?? '').replace(/^mcp__.*?__/, ''))
              // Refeita com o nome completo, a chamada pelo nome curto deixa de pedir a volta do fim do turno (o modelo já se corrigiu).
              if (String(bloco.name ?? '').startsWith('mcp__arquiteta__')) nomesSemPrefixo.delete(String(bloco.name).slice('mcp__arquiteta__'.length))
              enviar({
                event: 'ferramenta-inicio',
                toolUseId: bloco.id,
                nome: bloco.name,
                input: bloco.input,
                ator: pernaCorrente.papel,
                modelo: msg.message?.model ?? modeloDoTurno,
                ...(ultimaNarracao ? { porque: ultimaNarracao.replace(/\s+/g, ' ').trim().slice(0, 240) } : {})
              })
            }
          }
        } else if (msg.type === 'user') {
          respondeuEntrega = false
          // G.27 §6 — o RESULTADO de cada ferramenta `mcp__arquiteta__*`: até
          // esta mudança a ponte nunca via `msg.type === 'user'` (só
          // 'system'/'assistant'/'result' eram tratados aqui), e o log nunca
          // guardava o que uma ferramenta MCP devolveu — só o pedido
          // (`ferramenta-inicio`). `ponte-trabalho.mjs` já trata este tipo de
          // mensagem para Bash/Read/Edit; o SDK entrega o `tool_result` da
          // MESMA forma para ferramentas MCP em processo (`tool()` desta
          // ponte) — só faltava alguém ouvir aqui.
          // Item 19: a PO abre a atividade (`iniciar_atividade`) no meio da perna; o prompt dela esperava a pasta.
          if (promptsPendentes.length) descarregarPrompts()
          for (const bloco of msg.message?.content ?? []) {
            if (bloco.type !== 'tool_result') continue
            const info = inicioDeFerramenta.get(bloco.tool_use_id)
            inicioDeFerramenta.delete(bloco.tool_use_id)
            const nome = info?.nome ?? null
            // 08/12: a ferramenta é da perna e foi chamada pelo nome curto. Ela não rodou, então não conta como chamada (era por isso que a
            // QA sem veredito não ganhava a cutucada "entregue o veredito"), e o fim do turno devolve a sessão com o nome certo.
            const semPrefixo = nomeSemPrefixoNoResultado(textoDoResultado(bloco.content), permitidas)
            if (semPrefixo) {
              nomesSemPrefixo.add(semPrefixo)
              const k = chamadasNaPerna.lastIndexOf(semPrefixo)
              if (k >= 0) chamadasNaPerna.splice(k, 1)
              enviar({ event: 'ferramenta-sem-prefixo', nome: semPrefixo, papel: pernaCorrente.legado ? 'arquiteta' : pernaCorrente.papel })
            }
            // Item D7: a recusa do SDK a uma ferramenta de outro papel (em `disallowedTools`) vira `permissao-decidida`, para a medição
            // contar como "fora do papel" — o gancho e o `canUseTool` não a veem.
            if (!pernaCorrente.legado) {
              const recusada = recusaDoSdkNoResultado(textoDoResultado(bloco.content))
              if (recusada) {
                const toolName = nome ?? recusada
                enviar({ event: 'permissao-decidida', toolName, acao: 'estacionar', motivo: `ferramenta de outro papel (${pernaCorrente.papel}${pernaCorrente.momento ? `/${pernaCorrente.momento}` : ''}): o SDK negou (disallowedTools)` })
              }
            }
            // Só `mcp__arquiteta__*` — ferramenta embutida (se alguma
            // sobrar liberada) não é o alvo deste evento (G.27 §6: "para
            // toda ferramenta mcp__arquiteta__*").
            if (!nome || !nome.startsWith('mcp__arquiteta__')) continue
            const nomeCurto = nome.replace(/^mcp__.*?__/, '')
            // Item C: só o resultado de uma ferramenta de ENTREGA pode passar a bola no meio do turno (ver `FERRAMENTAS_DE_ENTREGA`).
            if (FERRAMENTAS_DE_ENTREGA.includes(nomeCurto)) respondeuEntrega = true
            const { ok, resumo } = resultadoDeFerramenta(
              nomeCurto,
              textoDoResultado(bloco.content),
              bloco.is_error === true
            )
            enviar({
              event: 'ferramenta-resultado',
              toolUseId: bloco.tool_use_id,
              nome,
              ok,
              ms: info ? Date.now() - info.em : null,
              ...(resumo !== undefined ? { resumo } : {})
            })
            // G30 §5 e §7: o resultado de uma ferramenta de entrega é um MARCO (instantâneo) e, na etapa `ate` ou depois do gate
            // do merge devolvido, o FIM da rodada — a ponte mede, grava a régua e arquiva; a perna é interrompida logo abaixo.
            if (modoTeste && !encerrandoRodada) {
              const encerrou = await modoTeste.aoResultadoDeFerramenta(nomeCurto, ok, textoDoResultado(bloco.content))
              if (encerrou) {
                encerrandoRodada = true
                await queryAtual.interrupt()
              }
            }
          }
        } else if (msg.type === 'system' && msg.subtype === 'compact_boundary') {
          // Item 19: até esta mudança, `handle()` — aqui, este `for await` —
          // ignorava qualquer `subtype` de sistema que não fosse `'init'`. Se o
          // SDK já compactasse sozinho por algum default, nada disto teria
          // aparecido no log. `traduzirContextoPodado`/`criarRastreadorDeCompactacao`
          // estão no topo do arquivo, puros, para o teste seco conferir sem
          // montar sessão nenhuma.
          const { evento, alerta } = traduzirContextoPodado(msg.compact_metadata)
          const idDaSessao = sessionId ?? resumeCorrente
          const anterior = idDaSessao ? contextoDeSessao(idDaSessao).ultimaCompactacaoEm : null
          const msDesdeAnterior = anterior ? Date.now() - Date.parse(anterior) : null
          enviar(evento)
          if (alerta) enviar(alerta)
          rastreadorCompactacao.marcarSeResumiuTudo(alerta)
          // 20/11: um evento por compactação (acima: antes, depois, duração) e, se o que sobrou volta a encher logo, desliga a automática
          // desta sessão em vez de deixar o laço de 28/10 correr. `applyFlagSettings` só vale em entrada por streaming: se falhar, a
          // marca no jsonl desliga na próxima `query()` da sessão (e no processo relançado).
          compactacoesNoProcesso += 1
          const juizo = avaliarCompactacao(msg.compact_metadata, { compactacoesNoProcesso, msDesdeAnterior: Number.isFinite(msDesdeAnterior) ? msDesdeAnterior : null })
          if (juizo.desligar) {
            let aplicado = false
            try {
              await queryAtual.applyFlagSettings({ autoCompactEnabled: false, precomputeCompactionEnabled: false })
              aplicado = true
            } catch {
              aplicado = false
            }
            enviar({ event: 'compactacao-desligada', motivo: juizo.motivo, tokensDepois: juizo.tokensDepois, limite: juizo.limite, msDesdeAnterior: Number.isFinite(msDesdeAnterior) ? msDesdeAnterior : null, aplicadoAgora: aplicado })
          }
        } else if (msg.type === 'result') {
          resultadoDaPerna = msg.subtype
          subtype = msg.subtype
          // 20/11: a janela de contexto que o SDK informa por modelo (`modelUsage[modelo].contextWindow`, sdk.d.ts `ModelUsage`). Fica no
          // registro uma vez por valor, para a medição conferir a janela efetiva contra o gatilho (`GATILHO_DE_COMPACTACAO_DA_ARQUITETA`).
          for (const [modeloDaJanela, mu] of Object.entries(msg.modelUsage ?? {})) {
            const chave = `${modeloDaJanela}:${mu?.contextWindow}`
            if (Number.isFinite(mu?.contextWindow) && !janelasVistas.has(chave)) {
              janelasVistas.add(chave)
              enviar({ event: 'janela-do-modelo', modelo: modeloDaJanela, janela: mu.contextWindow, autoCompactWindow: JANELA_AUTOCOMPACT_ARQUITETA, gatilho: GATILHO_DE_COMPACTACAO_DA_ARQUITETA })
            }
          }
          resultadoTexto =
            msg.subtype === 'success' ? msg.result : `(terminou com problema: ${motivoDoFimComProblema(msg.subtype)})`
          // O fork nasce com o gasto da Arquiteta, que não é custo do techlead; o resto é total menos o último visto da mesma sessão.
          if (eraFork && resumeDaChamada && msg.session_id) medidorDeCusto.herdar(resumeDaChamada, msg.session_id)
          // 17/11: a perna que ESTA ponte interrompeu (troca de papel, troca de modelo, sessão nova, fim da rodada de teste) terminou bem: o
          // total dela é lembrado. A troca de PAPEL tem marca própria (`trocaDePapel`, posta no `tool_result` da entrega, antes deste
          // `result`); `trocouNestaPerna` é só a troca de modelo depois do ok do plano. Sem ela aqui, a perna retomada da Arquiteta e a do
          // techlead pagaram a anterior de novo (REIN, decisões da 22460: US$ 2,10 por uma perna de 0,85 e 0,58 por uma de 0,16).
          const daChamada = medidorDeCusto.custoDaChamada(msg.session_id ?? sessionId, msg.total_cost_usd, msg.subtype, { interrompidaDeProposito: trocouNestaPerna || abrindoSessaoNova || encerrandoRodada || !!trocaDePapel })
          custoUsd += daChamada.custo
          custoAcumuladoDaSessao = daChamada.bruto
          // 17/11 (REIN, Api por base): o custo REAL desta chamada contra a soma das estimativas dela. A diferença (a saída e o
          // raciocínio que o `usage` de cada mensagem não traz) entra na conta do papel e na condução viva, só para cima. A perna que
          // FECHA a atividade concilia depois de a conta ter sido fechada (o `result` chega no fim do turno): o evento fica como registro.
          {
            const papelDaChamada = papelDoEstimado ?? pernaCorrente.papel
            const ajusteUsd = ajusteDaConducao(estimadoDaChamadaUsd, daChamada.custo)
            if (ajusteUsd > 0) conducaoEstimadaUsd += ajusteUsd
            if (contaFechadaNaChamada) {
              // Conta já fechada nesta chamada: o ajuste é da atividade que fechou, não da que vier depois na mesma conversa.
              // 17/11 (noite): e vai para o `atividade.json` dela, já arquivado (antes ficava só neste evento, e o custo gravado saía
              // abaixo do real: US$ 4,72 por 5,50 na REIN). Junto vai o que a chamada gastou DEPOIS de fechar a conta (o texto final do
              // turno, estimado mensagem a mensagem e sem atividade viva para receber: US$ 0,08 na atividade dos docs da Api). Só quando
              // nenhuma atividade nova nasceu nesta mesma chamada; aí o que veio depois é dela, e só o ajuste é da que fechou.
              // Bundle antigo, sem a função, segue como era.
              const slugFechado = slugDaContaFechada
              let semAtividadeViva = false
              registrar((svc) => {
                semAtividadeViva = !!svc && !svc.obterAtiva()
              })
              const doFimUsd = slugFechado && semAtividadeViva ? Math.max(ajusteUsd, conducaoEstimadaUsd - conducaoJaAtribuidaUsd) : ajusteUsd
              conducaoJaAtribuidaUsd += doFimUsd
              if (doFimUsd > 0 && !pernaCorrente.legado && slugFechado) {
                registrar((svc) => {
                  const corrigido = svc?.somarCustoNaArquivada?.(slugFechado, papelDaChamada, doFimUsd)
                  if (corrigido) enviar({ event: 'custo-final-corrigido', slug: corrigido.slug, papel: papelDaChamada, ajusteUsd: Math.round(doFimUsd * 1e6) / 1e6, totalUsd: Math.round(corrigido.totalUsd * 1e6) / 1e6 })
                })
              }
            } else if (ajusteUsd > 0 && !pernaCorrente.legado) registrar((svc) => svc?.somarCustoDoPapel(papelDaChamada, ajusteUsd))
            if (estimadoDaChamadaUsd > 0 || daChamada.custo > 0) {
              enviar({ event: 'custo-conciliado', ator: papelDaChamada, estimadoUsd: Math.round(estimadoDaChamadaUsd * 1e6) / 1e6, realUsd: daChamada.custo, ajusteUsd, ...(contaFechadaNaChamada ? { depoisDeFechar: true } : {}), sessionId: msg.session_id ?? sessionId })
            }
            estimadoDaChamadaUsd = 0
            papelDoEstimado = null
            contaFechadaNaChamada = false
            slugDaContaFechada = null
          }
          if (daChamada.aviso) enviar({ event: 'custo-da-sessao', aviso: daChamada.aviso, sessionId: msg.session_id ?? sessionId, custoAcumuladoDaSessao: daChamada.bruto })
          sessionId = msg.session_id ?? sessionId
        }

        // G.25 §8: checado a CADA mensagem — é a primeira oportunidade depois
        // que `perguntar()` resolveu o gate aprovado, na mesma régua de
        // `recadoPendente` (checa a cada retorno de ferramenta, não espera um
        // ponto "melhor" que pode nunca vir).
        // Sessão nova por atividade: a resposta do Jean (um pedido novo, depois de uma atividade fechada) chegou
        // pelo `perguntar()`; a conversa velha não continua. O `interrupt()` é o mesmo da troca de modelo.
        if (sessaoNovaPendente && !abrindoSessaoNova && !trocouNestaPerna) {
          abrindoSessaoNova = true
          await queryAtual.interrupt()
        }
        // G30: a rodada fechou dentro de `perguntar()` (`ate` num cartão) — a perna não tem mais o que fazer; interrompe aqui.
        if (modoTeste?.encerrada && !encerrandoRodada) {
          encerrandoRodada = true
          await queryAtual.interrupt()
        }
        if (trocaPendente && !jaTrocouModelo) {
          trocaPendente = false
          ouvinteGatePlano = null
          jaTrocouModelo = true
          trocouNestaPerna = true
          enviar({ event: 'modelo', modelo: modeloPosGate(), motivo: 'pos-gate' })
          // Não damos `break` aqui: o `interrupt()` pode fazer o SDK terminar
          // a query de duas formas (um `result` final com `subtype:
          // 'interrupt'`, OU o `for await` lançando) — deixamos o PRÓPRIO
          // `for await` drenar, é dali que `custoUsd`/`subtype`/
          // `resultadoTexto` desta perna saem certos, sem duplicar a lógica.
          await queryAtual.interrupt()
        }
        // G.29 — a troca de PAPEL, no mesmo ponto da troca de modelo (depois de cada mensagem), mas só quando a mensagem é um
        // `tool_result` (`user`): a ferramenta que mudou o estado já terminou e seu resultado já está na conversa, então
        // interromper aqui nunca corta uma ferramenta no meio — e, no caso da triagem, o techlead que volta por `resume` não
        // encontra um `tool_use` sem resposta. As outras mensagens não são o lugar: o estado em disco ainda é o de antes
        // delas. O que escapar daqui é pego no fim da perna (abaixo).
        // Item C (rodada 0 da REIN, 28/10): e só quando a ferramenta que acabou de responder é de ENTREGA (`respondeuEntrega`) — o
        // `acrescentar_fase` do fechamento mudava o estado e cortava o turno da Arquiteta no meio (o `[corrige]` do Mobile ficou sem fase);
        // agora qualquer outra mudança de estado espera o fim do turno, onde a checagem do fim da perna já existe.
        // 08/12: o pedido de cancelamento corta a perna de quem não pode cumpri-lo no primeiro retorno de ferramenta — o techlead no meio
        // das fases não tem por que seguir. Fora do teto de trocas: é uma passagem só, e a atividade fecha nela.
        if (msg.type === 'user' && !trocaDePapel && !abrindoSessaoNova && !trocouNestaPerna && !foiInterrompido && pernaSemCancelar() && pedidoDeCancelamentoPendente()) {
          const alvo = pernaDoCancelamento()
          if (alvo) {
            trocaDePapel = alvo
            await queryAtual.interrupt()
          }
        }
        if (!pernaCorrente.legado && msg.type === 'user' && !trocaDePapel && !abrindoSessaoNova && !trocouNestaPerna && !foiInterrompido && trocasDePerna < MAX_TROCAS_DE_PERNA) {
          const alvo = decidirPerna({ agentes, home, apelido: projeto?.apelido, modo })
          if (alvo.atividade && !alvo.legado && !mesmaPerna(pernaCorrente, alvo)) {
            if (respondeuEntrega) {
              trocaDePapel = alvo
              await queryAtual.interrupt()
            }
          } else if (alvo.atividade && !alvo.legado && alvo.atividade.agente !== alvo.papel) {
            // Mesma perna, mas o `agente` do disco está atrás (a PO abriu a atividade agora): a plataforma lê o campo, então acerta.
            registrar((svc) => svc?.definirAgente(alvo.papel))
          }
        }
      }
    } catch (err) {
      ouvinteGatePlano = null
      if (abrindoSessaoNova) {
        // Mesma lógica da troca de modelo: o `interrupt()` derrubou o `for await`, e isso é esperado.
        enviar({ event: 'sessao-nova-aviso', mensagem: `conversa encerrada para abrir sessão nova: ${String(err?.message || err)}` })
      } else if (encerrandoRodada) {
        // G30: o `interrupt()` do fim da rodada derrubou o `for await` — esperado, a atividade já está fechada e medida.
        enviar({ event: 'rodada-de-teste-aviso', mensagem: `perna interrompida no fim da rodada de teste: ${String(err?.message || err)}` })
      } else if (trocaDePapel) {
        // Mesma lógica: o `interrupt()` que passa a bola de um papel ao outro derrubou o `for await`, e isso é esperado.
        enviar({ event: 'agente-troca-aviso', mensagem: `perna do papel ${pernaCorrente.papel} interrompida para passar a bola a ${trocaDePapel.papel}: ${String(err?.message || err)}` })
      } else if (trocouNestaPerna) {
        // O `interrupt()` para trocar de modelo derrubou o `for await` em vez
        // de fechar com um `result` — ESPERADO (é a mesma forma que o
        // interromper do Jean já pode tomar, ver `foiInterrompido` no `catch`
        // de fora de `main()`): não é erro da atividade, é o custo de reabrir
        // a query noutro modelo. Loga por auditoria e segue para a perna
        // seguinte.
        enviar({
          event: 'modelo-troca-aviso',
          mensagem: `sessão interrompida para trocar para ${modeloPosGate()} — retomando com resume: ${String(err?.message || err)}`
        })
      } else if (tentouRetomar && !recebeuInit && !foiInterrompido) {
        // Item 8: a sessão a retomar/forkar não abriu (sumiu do disco do SDK, arquivo corrompido…): não é erro da atividade. A reserva
        // — sessão nova com o prompt inline — vem logo abaixo.
        erroDaRetomada = err
      } else {
        throw err // erro de verdade, ou o interromper do Jean — o catch de fora cuida
      }
    }
    ouvinteGatePlano = null

    // Item 8, a reserva: a retomada/fork falhou ANTES do `init` (nada foi dito ao modelo). A perna nasce nova com o prompt inline —
    // o material que a Arquiteta/techlead teria vindo da conversa — e o id que não abriu fica descartado.
    if (tentouRetomar && !recebeuInit && !foiInterrompido && (erroDaRetomada || (resultadoDaPerna && resultadoDaPerna !== 'success'))) {
      const descartada = resumeCorrente
      sessoesDescartadas.set(descartada, { sessionId: descartada, motivo: 'retomada-falhou', razao: 'falhou', tokens: null, teto: null })
      enviar({
        event: 'sessao-nova',
        motivo: 'retomada-falhou',
        papel: pernaCorrente.papel,
        ...(pernaCorrente.momento ? { momento: pernaCorrente.momento } : {}),
        retomadaDescartada: descartada,
        mensagem: String(erroDaRetomada?.message || erroDaRetomada || resultadoTexto || resultadoDaPerna).slice(0, 300)
      })
      sessaoDaPerna = { sessao: 'nova', mesmaPerna: false }
      resumeCorrente = undefined
      promptCorrente = promptDaPernaNova(pernaCorrente)
      pernaRecemAberta = true
      subtype = 'success'
      resultadoTexto = ''
      continue
    }

    // G30 §5: a rodada de teste fechou (medida, régua gravada, atividade arquivada) — não há perna seguinte nem pergunta a fazer:
    // o processo termina como no fim de qualquer turno (turno-fim, historiador, cauda, juiz).
    if (modoTeste?.encerrada && !foiInterrompido) {
      subtype = 'success'
      resultadoTexto = resultadoTexto || `Rodada de teste encerrada (parou em ${modoTeste.paradoEm ?? 'fim'}).`
      break
    }

    if (abrindoSessaoNova && sessaoNovaPendente && !foiInterrompido) {
      const { encerrada, pergunta, resposta } = sessaoNovaPendente
      sessaoNovaPendente = null
      encerradaNaSessao = null
      enviar({ event: 'sessao-nova', motivo: 'atividade-fechada-e-pedido-novo', slugAnterior: encerrada?.slug, sessaoAnterior: sessionId })
      // O pedido literal do gate passa a ser o que o Jean acabou de dizer, não o da atividade que fechou.
      mensagemDoJean = resposta
      // Antes do gate do plano a condução é Opus de novo, e a troca para o modelo pós-gate rearma.
      modeloCorrente = modeloArg || undefined
      jaTrocouModelo = false
      blocoContextoAtual = montarBlocoContexto()
      promptCorrente = promptDeSessaoNova({ encerrada, pergunta, resposta })
      resumeCorrente = undefined
      forkCorrente = false
      sessaoDaPerna = { sessao: 'nova', mesmaPerna: false }
      // G.29: sem atividade viva o papel é o de quem abre — a PO (`aplicarPerna` recompõe o contrato e o contexto novos). Com os
      // papéis desligados é a Arquiteta única, como era.
      pernaPendente = decidirPerna({ agentes, home, apelido: projeto?.apelido, modo })
      motivoDaPerna = 'inicio'
      continue
    }

    if (trocouNestaPerna && !foiInterrompido) {
      // O Jean não pediu para parar no meio da troca — reabre com o mesmo
      // sessionId (retomada, não fork: sem `forkSession`) e o modelo pós-gate.
      // O prompt novo NÃO é o pedido original de novo (isso pareceria um
      // pedido NOVO para quem lê a sessão retomada) — é só a instrução de
      // continuar.
      modeloCorrente = modeloPosGate()
      promptCorrente =
        'A sessão foi retomada em outro modelo — não é um pedido novo, é a MESMA atividade, só que a ' +
        'condução passou a rodar num modelo diferente depois do gate do plano aprovar. Continue ' +
        'exatamente de onde parou, sem repetir nada que já foi feito e sem recomeçar a conversa.'
      resumeCorrente = sessionId
      continue
    }

    // G.29 — passar a bola. A perna pode ter acabado sem a checagem acima ver a mudança (a ferramenta que mudou o estado foi a
    // última coisa que o modelo fez, ou o SDK não entregou o `tool_result` como mensagem): relê o estado e, se o papel
    // mudou, abre a perna do papel novo em vez de tratar o fim do turno como texto solto. Só com atividade viva — fechada, o
    // fluxo de sempre (sessão nova por atividade, ou o fim do processo) é quem decide o que vem.
    // 08/12: o pedido de cancelamento chegou durante o turno de quem não pode cumpri-lo: a vez vai à Arquiteta, antes de qualquer outra regra
    // do fim do turno (o texto da QA virava cartão, e o pedido esperava a resposta).
    if (!trocaDePapel && !foiInterrompido && pernaSemCancelar() && pedidoDeCancelamentoPendente()) trocaDePapel = pernaDoCancelamento()
    if (!trocaDePapel && !pernaCorrente.legado && !foiInterrompido && modo !== 'consulta' && trocasDePerna < MAX_TROCAS_DE_PERNA) {
      const alvo = decidirPerna({ agentes, home, apelido: projeto?.apelido, modo })
      if (alvo.atividade && !alvo.legado && !mesmaPerna(pernaCorrente, alvo)) trocaDePapel = alvo
    }
    if (trocaDePapel && !foiInterrompido) {
      trocasDePerna++
      if (trocasDePerna === MAX_TROCAS_DE_PERNA) {
        enviar({ event: 'aviso', tipo: 'trocas-de-perna', texto: `Esta sessão já passou a bola ${MAX_TROCAS_DE_PERNA} vezes entre os papéis; a próxima passagem não será feita aqui (o vigia retoma, se a atividade seguir parada).` })
      }
      const anterior = pernaCorrente
      const alvo = trocaDePapel
      // Item 8 (28/10) — a sessão de cada passagem de bola, por `decidirSessaoDaPerna`:
      //  - Arquiteta: SEMPRE a mesma sessão (`sessoes.arquiteta`), retomada com o contrato do momento (plano → triagem → fechamento);
      //  - techlead: a primeira perna dele nasce por FORK da sessão da Arquiteta do plano; as voltas (depois da triagem, da QA, do
      //    review) retomam `sessoes.techlead`;
      //  - PO, QA (e dev/revisor, que nem são pernas): sessão nova — independência de quem não escreveu o que lê;
      //  - sessão que passou de `TETO_DE_CONTEXTO_DA_ARQUITETA` (ou foi compactada): nasce nova, com o prompt inline e `sessao-nova`
      //    motivo `contexto-grande`.
      // Antes (decisão 1 do G29) só a volta do techlead depois da triagem continuava a conversa; as demais abriam do zero.
      const d = escolherSessao(alvo, { anterior })
      promptCorrente = promptDaSessao(alvo, d, { anterior })
      // `retomada` (motivo) é a volta do techlead depois da triagem, como sempre foi; o resto é `troca` (a sessão está em `sessao`).
      motivoDaPerna = d.sessao === 'retomada' && anterior.papel === 'arquiteta' && anterior.momento === 'triagem' && alvo.papel === 'techlead' ? 'retomada' : 'troca'
      pernaPendente = alvo
      continue
    }

    // 08/12: o turno terminou depois de chamar pelo nome curto uma ferramenta da perna (sem refazer com o nome completo). Antes de a
    // cutucada da entrega ou o cartão ao Jean entrarem, a mesma sessão volta com os nomes certos.
    if (!foiInterrompido && modo !== 'consulta' && subtype === 'success' && nomesSemPrefixo.size && cutucadasDoPrefixo < MAX_CUTUCADAS_DO_PREFIXO) {
      cutucadasDoPrefixo++
      const nomes = [...nomesSemPrefixo]
      nomesSemPrefixo.clear()
      enviar({ event: 'turno-sem-prefixo', papel: pernaCorrente.legado ? 'arquiteta' : pernaCorrente.papel, nomes, texto: resultadoTexto.trim().slice(0, 300) })
      promptCorrente = cutucadaDoPrefixo(nomes)
      resumeCorrente = sessionId
      continue
    }

    // Item E da rodada 0 da REIN (28/10): o techlead (ou a QA) terminou o turno SEM a ferramenta de entrega que o estado pedia — na
    // rodada 0 "encerro minha sessão" com todas as fases ok em `executando` virou cartão ao Jean (26 min). Antes de o texto virar
    // pergunta, a ponte devolve a MESMA sessão com a instrução ("chame entregar_para_qa" / "entregue o veredito"), uma vez por perna
    // (`MAX_CUTUCADAS_SEM_ENTREGA`); na segunda, aí sim é pergunta: algo de verdade o impede.
    if (!foiInterrompido && modo !== 'consulta' && subtype === 'success' && !pernaCorrente.legado && resultadoTexto.trim() && cutucadasSemEntrega < MAX_CUTUCADAS_SEM_ENTREGA) {
      const viva = atividadeViva(home, projeto?.apelido)
      const cutucada = viva ? cutucadaSemEntrega(pernaCorrente, lerJsonSeguro(join(viva.pasta, 'atividade.json')), viva.pasta, chamadasNaPerna) : null
      if (cutucada) {
        cutucadasSemEntrega++
        enviar({ event: 'turno-sem-entrega', papel: pernaCorrente.papel, motivo: cutucada.motivo, chamadas: [...new Set(chamadasNaPerna)], texto: resultadoTexto.trim().slice(0, 300) })
        promptCorrente = cutucada.prompt
        resumeCorrente = sessionId
        continue
      }
    }

    // 2026-10-22 (prova da entrada da REIN, 0.3): o turno terminou com texto
    // solto — um roteiro para o Jean — e a atividade continuava em curso. O
    // processo saía, o vigia relançava minutos depois só para perguntar o que
    // o texto já pedia, e o Jean não tinha onde responder (a tela recusa
    // resposta com a sessão parada). Agora o próprio texto vira a pergunta, o
    // processo espera aqui e a resposta reabre a sessão. Teto por processo,
    // para um turno que só devolve texto nunca virar um laço.
    if (!foiInterrompido && modo !== 'consulta' && subtype === 'success' && textosViraramPergunta < MAX_TEXTO_VIRA_PERGUNTA) {
      const viva = atividadeViva(home, projeto?.apelido)
      // A recebida que ela não assumiu era só uma pergunta: a resposta fecha a atividade (2026-10-22).
      if (viva?.estado === 'recebida') {
        // O custo da casca é o que a condução gastou desde o último fechamento. O `custoUsd` real é do processo
        // inteiro: numa cadeia de atividades da mesma sessão ele levaria o gasto das anteriores (24/10). Sem
        // estimador (ponte antiga), cai no real de sempre.
        const conducaoDaRecebida = fecharContaDaConducao ? fecharContaDaConducao() : custoUsd
        if (fecharRecebida(home, viva.slug, resultadoTexto, conducaoDaRecebida)) enviar({ event: 'atividade-respondida', slug: viva.slug })
        break
      }
      // 14/11 (ponto 3, mudança 5): em `qa`/`revisao` com a vez de outro papel, o texto não acorda o Jean — o processo termina e o vigia
      // retoma a perna certa (é o que já acontece quando o teto de trocas de perna estoura).
      if (viva && resultadoTexto.trim() && !pernaCorrente.legado && fimDeTurnoSemCartao(viva.estado, pernaCorrente, decidirPerna({ agentes, home, apelido: projeto?.apelido, modo }))) {
        enviar({ event: 'fim-de-turno-sem-cartao', papel: pernaCorrente.papel, estado: viva.estado, texto: resultadoTexto.trim().slice(0, 300) })
        break
      }
      if (viva && !existsSync(ARQUIVO_PERGUNTA) && resultadoTexto.trim()) {
        textosViraramPergunta++
        // G.29: quem terminou o turno com texto é o papel da perna (a PO, o techlead…), não sempre a Arquiteta.
        const [artigo, quem] = pernaCorrente.legado
          ? ['A', 'Arquiteta']
          : { po: ['A', 'PO'], arquiteta: ['A', 'Arquiteta'], techlead: ['O', 'techlead'], qa: ['A', 'QA'] }[pernaCorrente.papel] ?? ['A', 'Arquiteta']
        const podePerguntar = permitidas.includes('mcp__arquiteta__perguntar_ao_jean')
        const resposta = await perguntar({
          tipo: 'pergunta',
          texto: `${resultadoTexto.trim()}\n\n---\n\n_${artigo} ${quem} terminou o turno com este texto e a atividade "${viva.titulo}" continua em curso. Responda aqui para ${artigo === 'O' ? 'ele' : 'ela'} seguir._`,
          frase: `${artigo} ${quem === 'Arquiteta' ? 'arquiteta' : quem} do ${projeto?.apelido ?? 'projeto'} deixou um texto para você e está esperando a resposta para seguir.`
        })
        // 08/12: o cartão foi encerrado pelo pedido de cancelamento; quem não pode cancelar não volta a falar — a vez vai à Arquiteta.
        const alvoDoCancelamento = resposta.cancelamento && pernaSemCancelar() ? pernaDoCancelamento() : null
        if (alvoDoCancelamento) {
          trocasDePerna++
          escolherSessao(alvoDoCancelamento, { anterior: pernaCorrente })
          motivoDaPerna = 'troca'
          pernaPendente = alvoDoCancelamento
          continue
        }
        promptCorrente =
          `O Jean respondeu ao texto com que você terminou o turno anterior (a atividade "${viva.titulo}" continua em curso; ` +
          // O techlead e a QA não têm `perguntar_ao_jean`: mandar "pergunte" a quem não pode seria uma instrução impossível.
          (podePerguntar
            ? 'quando o próximo passo for dele, mande pelo perguntar_ao_jean em vez de encerrar o turno com texto):'
            : 'siga com as ferramentas do seu papel em vez de encerrar o turno com texto):') +
          `\n\n${resposta.texto || '(sem texto)'}`
        resumeCorrente = sessionId
        continue
      }
    }

    break
  }

  // `custoUsd` AQUI é o REAL — a soma dos `total_cost_usd` de CADA perna
  // (ver o comentário da declaração, acima, para por que soma em vez de
  // substituir). NÃO trocamos este evento pela estimativa: `turno-fim`
  // continua sendo o número exato de sempre, porque é dele que o histórico
  // de custo já existente depende. A estimativa de `conducaoEstimadaUsd` (acima) é
  // OUTRO número, vivo, lido por `estado_da_atividade` DURANTE o turno — os
  // dois convivem de propósito, e se divergirem não é bug desta ponte: um é
  // estimativa de tabela de preço, o outro é o que a API realmente cobrou
  // (cache, desconto por lote, o preço do dia podem diferir da tabela em
  // custos.ts). A divergência é informação para calibrar a tabela, não
  // defeito para caçar aqui.
  descarregarPrompts() // item 19: a perna que abriu sem atividade (e a abriu depois) ainda tem o prompt em memória
  enviar({ event: 'turno-fim', sessionId, custoUsd, custoAcumuladoDaSessao, resultado: resultadoTexto, subtype })
  // 02/11 (testes por etapa): a rodada que termina SEM ter aberto a atividade (a PO concluiu que o pedido já estava feito) não chegava
  // ao fim da rodada — nada na régua, e quem esperava a medição esperava para sempre. Fica o registro do desfecho, com a fala final.
  if (testeDaSessao?.regua) {
    try {
      if (!existsSync(join(testeDaSessao.regua, 'medicao.json')) && !existsSync(join(testeDaSessao.regua, 'MEDICAO.md'))) {
        mkdirSync(testeDaSessao.regua, { recursive: true })
        writeFileSync(
          join(testeDaSessao.regua, 'MEDICAO.md'),
          `# Medição — ${testeDaSessao.referencia}, rodada ${testeDaSessao.rodada}\n\n- desde: ${testeDaSessao.desde} · até: ${testeDaSessao.ate} · parou em: **sem atividade** (a sessão terminou sem abrir a atividade)\n- custo: US$ ${Number(custoUsd || 0).toFixed(2)}\n- terminou em: ${new Date().toISOString()}\n\n## A fala final da sessão\n\n${String(resultadoTexto || '(sem texto)').slice(0, 3000)}\n`,
          'utf8'
        )
        writeFileSync(join(testeDaSessao.regua, 'medicao.json'), `${JSON.stringify({ referencia: testeDaSessao.referencia, rodada: testeDaSessao.rodada, paradoEm: 'sem-atividade', custoUsd, resultado: String(resultadoTexto || '').slice(0, 3000) }, null, 2)}\n`, 'utf8')
      }
    } catch {
      // só registro: a sessão fecha do mesmo jeito
    }
  }
  // Espera a fila do historiador esvaziar (teto de 60s, `fechar()` em
  // `ponte/historiador.mjs`) ANTES do `processo-fim` que `rodar-arquiteta.sh`
  // escreve depois deste processo sair — sem isto, a última seção (a
  // "História da atividade", se a atividade concluiu/cancelou agora) corre
  // risco de nunca ser escrita: `sair(0)` mata o processo, e uma promise
  // pendente não sobrevive a `process.exit()`.
  if (historiador) await historiador.fechar()
  // FLUXO-V3 F5: a sessão de documentação de fundo da atividade que acabou de concluir pode estar no meio (Sonnet lendo e
  // escrevendo a .IA) — `fechar()` espera a fila com teto próprio (5 min, `ponte/documentador.mjs`), pelo mesmo motivo do historiador.
  if (documentador) await documentador.fechar()
  // G.25 §9 (R4d) — ver o comentário de `acrescentarCaudaDaSessao`, acima:
  // depois do `historiador.fechar()` (que pode ter emitido
  // `historiador-escreveu`/`historiador-erro` nesse meio-tempo) é o ÚLTIMO
  // ponto para completar o `sessao.jsonl` arquivado antes de `sair(0)`.
  acrescentarCaudaDaSessao()
  // G.25 §11 — o JUIZ dispara AQUI, depois da cauda, não mais dentro do
  // ouvinte em `ferramenta-inicio` (achado da rodada 4e: disparar cedo lia
  // uma trajetória quase vazia, antes do handler de `concluir_atividade`
  // gravar `estado: 'concluida'`). `ouvinteJuiz.encerramentoDetectado()`
  // devolve o que o ouvinte notou durante a sessão (`null` se nenhuma
  // atividade concluiu/cancelou aqui) — só então `aoProcessoFim` enfileira
  // a avaliação de verdade. `fechar()` continua com teto próprio de 90s
  // (`TIMEOUT_FECHAR_MS`, `ponte/juiz.mjs`) — "é fim de processo, ninguém
  // espera": nunca trava `sair(0)` além disso.
  if (juiz) {
    // G30 §5 item 6: o juiz roda como hoje no fim do processo. Numa rodada parada ANTES de `concluir_atividade` (ate = spec,
    // plano, execucao, qa) o ouvinte não viu a ferramenta de fechamento — o modo teste diz ao juiz que a atividade fechou.
    const dadosEncerramento = ouvinteJuiz?.encerramentoDetectado?.() ?? modoTeste?.encerramentoParaOJuiz?.() ?? null
    // O juiz lê a trajetória inteira e não cabia nos 90 s nem em atividade real (AF e AM, 28/10): `fechar` espera até 6 min.
    if (dadosEncerramento) juiz.aoProcessoFim(dadosEncerramento)
    await juiz.fechar()
  }
  // O índice não precisa de `fechar()` — cada `projetarEvento` já commitou
  // na hora (SQLite sem transação aberta entre chamadas); só fecha o
  // arquivo para o SO liberar o handle antes do processo sair.
  if (indiceDb) {
    try {
      indiceDb.close()
    } catch {
      // já vai sair(0) de qualquer forma — nada a fazer com um erro aqui.
    }
  }
  sair(0)
}
