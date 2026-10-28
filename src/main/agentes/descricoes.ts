/**
 * G.29 (docs/PLANO-G29.md §4 e docs/G29-REGRAS-PARA-FERRAMENTAS.md) — as DESCRIÇÕES das ferramentas por papel.
 *
 * Por que este arquivo existe: o contrato de cada agente foi partido em núcleo + um contrato por papel, cada um com teto de
 * 8 mil caracteres, e a regra operacional que SAIU do contrato (tetos, travas, "chame X antes de Y", a recusa reparadora)
 * mora agora na `description` da ferramenta que a aplica. O agente só vê as ferramentas do papel dele (`papeis.ts`), então a
 * regra que está na descrição chega exatamente a quem a usa — e não pesa no contrato de quem não a usa.
 *
 * Duas famílias de constantes:
 *  - `DESCRICAO_*`: a descrição INTEIRA de uma ferramenta nova (as oito do G.29).
 *  - `ACRESCIMO_*`: o parágrafo que o G.29 soma à descrição de uma ferramenta que já existia. O texto de hoje fica onde
 *    está (em `arquiteta.ts`): `scripts/testar-publicacao.mjs`, `testar-contexto-arquiteta.mjs` e outros conferem frases dele,
 *    e reescrever a descrição inteira junto com a mudança de comportamento esconderia o que mudou. Somar é o diff honesto.
 *
 * Sem importação de nada: só dados, como `papeis.ts` — a ponte e os testes leem estas constantes sem puxar o serviço. (Quem importa
 * ESTE módulo são `documentacao.ts` e `correcao-do-techlead.ts`, que pegam os tetos daqui: o número mora num lugar só.)
 */

/** Os tetos de escrita das ferramentas novas — um lugar só, para a descrição e o handler nunca divergirem no número. */
export const TETOS_DOS_AGENTES = {
  /** G.29 melhorias por agente, bloco 1 — `padroes` de uma fase: quantos itens e quanto cada um (a fonte da convenção cabe em 200). */
  padroesPorFase: 6,
  padrao: 200,
  /** O tempo de CADA comando de verificação do projeto (`comandosDeVerificacao`) que o harness roda antes e depois do dev, e quantas linhas guarda. */
  tempoDaVerificacaoMs: 120_000,
  linhasDaVerificacao: 20,
  /** `julgar_fase.veredito`: uma linha (mesmo teto de `marcar_fase`). */
  veredito: 200,
  /** `pedir_triagem.motivo`. */
  motivoDaTriagem: 600,
  /** `responder_triagem.texto`: o que o techlead lê no lugar do raciocínio da Arquiteta. */
  textoDaTriagem: 1500,
  /** `registrar_pendencias`: título e motivo de cada pendência. */
  tituloDaPendencia: 120,
  motivoDaPendencia: 400,
  /** `registrar_achado.oQue`. */
  oQueDoAchado: 600,
  /** `chamar_api`: o corpo mascarado que volta à QA. */
  corpoDaApi: 4000,
  /** `chamar_api`: o tempo da requisição. */
  timeoutDaApiMs: 30_000,
  /** G.29 melhorias por agente, bloco 4/5 — `ver_tela`: o texto visível devolvido (o inteiro, até 3.000, fica em `provas/qa/<n>/texto.txt`) e a espera do `esperar`. */
  textoDaTela: 4000,
  esperaDaTelaMs: 10_000,
  /** `dados_de_teste`: a saída devolvida à QA (a inteira fica em `provas/qa/dados-<acao>-<n>.txt`). */
  saidaDosDadosDeTeste: 4000,
  /**
   * G.29 melhorias por agente, bloco 1b, decisão 8 do Jean (27/10 à noite) — a correção do TECHLEAD: quantas por atividade, o tamanho
   * da instrução e do motivo. A 4ª, a instrução longa ou o motivo vazio é triagem (`correcao-do-techlead.ts` mede).
   */
  correcoesDoTechlead: 3,
  instrucaoDaCorrecao: 400,
  motivoDaCorrecao: 300,
  /** Decisão 9 — `documentar`: quantos arquivos, a instrução ao subagente, o porquê, e o corte da instrução curta (Haiku). */
  documentacaoArquivos: 10,
  documentacaoInstrucao: 1200,
  documentacaoMotivo: 300,
  documentacaoInstrucaoCurta: 400
} as const

// ---------------------------------------------------------------------------------------------------------------------
// TECHLEAD
// ---------------------------------------------------------------------------------------------------------------------

export const DESCRICAO_JULGAR_FASE =
  `Julga UMA fase em um passo, sobre a evidência que \`executar_fase\` já devolveu (resumo do dev, saída do teste da fase, \`git diff --stat\` e o snapshot \`fases/fase-N.diff\`): substitui \`marcar_fase\` + \`registrar_evidencia\` para o techlead. ` +
  `\`passou: true\` fecha a fase; \`passou: false\` abre a tentativa seguinte da MESMA fase (visível no checklist, não escondida). ` +
  `O "passou" é do que o harness mostrou: não aceite "testei" sem saída, e dev que contraria o \`CLAUDE.md\` ou a \`.IA\` sem motivo volta na mesma fase (\`passou: false\`, com o motivo). ` +
  `A trava "não aprova sem ter olhado" é satisfeita pelo pacote de \`executar_fase\` — sem ele (a fase não rodou nesta tentativa, ou foi aberta por outro caminho) a ferramenta recusa e manda executar a fase ou rodar \`observar_projeto\`. ` +
  `\`veredito\`: UMA linha, até ${TETOS_DOS_AGENTES.veredito} caracteres — o comando e o que ele deu; a saída crua longa já está em \`fases/\` e \`provas/\`, cite o arquivo. ` +
  `\`achados\` é o que a evidência revelou ALÉM do plano, cada um com nível (bloqueia | corrige | endurece | nit), o quê e onde (arquivo:linha); vai para a fila \`fases/achados.jsonl\`. \`nit\`, \`endurece\` e \`corrige\` esperam o fechamento; \`bloqueia\` (impede um critério da SPEC) é aceito, mas a resposta manda \`pedir_triagem\` AGORA. Você não muda escopo: o que pede algo que a SPEC não prometeu vai para a fila ou para a triagem. O que é pequeno e está no contexto da atividade é SEU (decisão 8 do Jean): reexecute a fase com um complemento (\`executar_fase\` com \`instrucao\`) ou abra uma fase de correção (\`acrescentar_fase\`, \`origem: techlead\`, com os limites que a ferramenta mede) — e só depois, fora disso, \`pedir_triagem\`. A resposta de \`passou: false\` lembra as duas saídas. ` +
  `TERCEIRA falha da mesma fase: a falha é gravada, a fase fica esperando a triagem (\`executar_fase\` a recusa) e a resposta manda \`pedir_triagem\` — nunca uma quarta tentativa por conta própria (é o único gasto que vira pergunta). Respondida a triagem: "fase" ou "jean" liberam a quarta tentativa (\`executar_fase\`); "pendência" — feche a fase com \`passou: true\` citando a triagem (t-N) no veredito. ` +
  `\`ja_existia: true\` só com evidência de COMANDO (git log, git diff, o teste verde) de que o trabalho já estava feito antes da fase: ela fecha como ok mas o boletim a conta à parte, e se o dev da primeira fase diz que TODO o plano já estava pronto, confira por \`git log\`/\`git diff\`/teste e marque as demais sem executá-las. ` +
  `DUAS COBRANÇAS MECÂNICAS em \`passou: true\` (G.29 melhorias por agente, bloco 1): (1) \`padroes_conferidos: true\` é OBRIGATÓRIO quando a fase tem \`padroes\` (as convenções do projeto que o plano diz que ela segue; o pacote de \`executar_fase\` os lista) — você conferiu o diff (\`fases/fase-N.diff\`) contra CADA um e ele cumpre; se algum não é cumprido, reprove (\`passou: false\`) dizendo qual, que é o que o dev lê na tentativa seguinte. ` +
  `(2) A verificação mecânica do projeto (\`comandosDeVerificacao\` do ambientes.json: lint, typecheck…, rodada pelo harness antes e depois do dev, no bloco "Verificação do projeto" do pacote): se um comando que PASSAVA antes da fase falha agora, \`passou: true\` é recusado — mande o dev corrigir (\`passou: false\`, que abre a tentativa seguinte, e \`executar_fase\` de novo com o complemento na instrução) ou marque falhou. Falha que JÁ existia antes da fase não bloqueia: a resposta diz "já falhava antes" e a fase fecha. \`passou: false\` é sempre livre.`

export const DESCRICAO_REGISTRAR_ACHADO =
  `Põe um achado na fila \`fases/achados.jsonl\` (origem techlead): o que apareceu ALÉM do plano — um fato, não uma conclusão — com o nível (bloqueia | corrige | endurece | nit), o quê (até ${TETOS_DOS_AGENTES.oQueDoAchado} caracteres) e onde (arquivo:linha). ` +
  `A fila é lida pela Arquiteta na triagem e no fechamento; você não decide o destino dele. \`nit\`, \`endurece\` e \`corrige\` ficam na fila para o fechamento. ` +
  `\`bloqueia\` (impede um critério da SPEC de ser cumprido) RECUSA o registro e manda \`pedir_triagem\` — a triagem é agora, e o achado entra nela. Achado novo de uma fase vai melhor junto do \`julgar_fase\` (campo \`achados\`); esta ferramenta é para o que aparece fora do julgamento de uma fase.`

export const DESCRICAO_PEDIR_TRIAGEM =
  `Chama a Arquiteta para decidir o que o plano não prevê: abre \`triagem.json\` (uma por vez; com uma aberta a segunda é recusada) e a bola passa para ela. Você NUNCA fala com o Jean: a triagem tem três saídas — fase de correção agora (sem gate, se está no escopo), pendência para o fechamento, ou pergunta ao Jean (se muda escopo) — e é a Arquiteta quem escolhe. ` +
  `Use em duas situações: achado que \`bloqueia\` um critério da SPEC, e a terceira falha da mesma fase. Qualquer outro achado fica na fila para o fechamento. ` +
  `\`motivo\` até ${TETOS_DOS_AGENTES.motivoDaTriagem} caracteres: o fato e o que bloqueia, não a história — o resto vai em \`achados\` (ids a-N já registrados com registrar_achado ou julgar_fase). \`bloqueia: true\` quando a execução não pode seguir sem a decisão. ` +
  `Depois de chamar, ENCERRE o turno de trabalho: a resposta diz "triagem aberta; aguarde a decisão da arquiteta", a ponte troca a perna e você volta com a decisão em \`triagem.json\` — não faça mais nada nesta sessão, nem tente decidir sozinho.`

export const DESCRICAO_ENTREGAR_PARA_QA =
  `Entrega o trabalho: exige TODAS as fases ok (nenhuma em curso nem pendente) e passa a bola. Para onde vai é decidido pelo plano e pelo estado, não por você: \`qa\` quando o plano exige QA (algum critério se prova por tela ou API) e ela ainda não aprovou; \`revisao\` (review final da Arquiteta) quando o plano diz \`qa.exigida: false\`, quando a QA já aprovou (uma fase de correção do review final não volta à QA — o review seguinte é o veredito) ou quando a QA já usou as duas rodadas (a terceira só com o Jean). ` +
  `A resposta diz para onde foi e o motivo. Depois dela a sessão é de outro papel: não rode mais nada.`

export const DESCRICAO_REGISTRAR_PENDENCIAS =
  `No FECHAMENTO, registra em lote o que ficou para depois: grava \`pendencias.json\` (a lista que o boletim mostra) e, para as que levam \`registrar: true\`, abre a atividade nova (\`registrar_sub_atividade\`, uma por pendência, sem entregar o pedido, com SPEC curta feita de título + motivo) e liga a pendência a ela. É o caminho normal de dar destino aos achados do review final e da fila que não viraram fase: dá baixa neles para o \`concluir_atividade\` não recusar. ` +
  `Cada pendência: \`titulo\` (até ${TETOS_DOS_AGENTES.tituloDaPendencia}), \`motivo\` (até ${TETOS_DOS_AGENTES.motivoDaPendencia}: POR QUE ficou para depois — vai no boletim), \`achados\` (ids a-N da fila que ela leva; o destino deles passa a ser a pendência), \`do_final\` (os achados [bloqueia]/[corrige] do review final que ela leva, pelo número da lista que \`concluir_atividade\` mostra, ou por trecho do texto / arquivo:linha) e \`nivel\`. ` +
  `\`registrar: true\` SÓ quando vale uma atividade própria (vai para o registro de dívida do projeto); \`false\` deixa a pendência anotada no boletim. Nada é registrado como atividade no meio da execução: este é o único momento. ` +
  `A pergunta "Atacar agora / Parar aqui" não existe mais como rotina: faça UMA perguntar_ao_jean só se uma pendência de nível bloqueia pede a decisão dele, e, quando a cadeia já tem atividades nascidas de achado, ofereça "Parar aqui" primeiro. O que está no ESCOPO da SPEC e ainda falta não é pendência: é fase de correção (acrescentar_fase, origem review). Tudo ou nada: se uma entrada é inválida, nenhuma é gravada.`

// ---------------------------------------------------------------------------------------------------------------------
// ARQUITETA (fechamento): documentar
// ---------------------------------------------------------------------------------------------------------------------

export const DESCRICAO_DOCUMENTAR =
  `Escreve ou corrige DOCUMENTAÇÃO por um subagente SEU de documentação — sem fase, sem techlead, sem dev (decisão 9 do Jean: documentação é exclusiva da Arquiteta; o plano não tem fase de documentação, e o achado de documento do review volta para você, não para o techlead). Só no FECHAMENTO. ` +
  `\`arquivos\` (até ${TETOS_DOS_AGENTES.documentacaoArquivos}, relativos ao repositório): SÓ documentação — .md, .markdown, .txt, .rst, \`docs/\` sem código, \`.IA/\`, \`CLAUDE.md\`, \`AGENTS.md\`; arquivo de código é recusado (comentário dentro de código é código: fase \`so_comentario\`, do techlead). ` +
  `\`instrucao\` (até ${TETOS_DOS_AGENTES.documentacaoInstrucao} caracteres): o QUE escrever em cada arquivo e de onde tirar o fato (arquivo:linha) — o subagente não vê o seu raciocínio. \`motivo\` (até ${TETOS_DOS_AGENTES.documentacaoMotivo}): o que o review, o teste ou a decisão mostrou que precisa estar escrito. \`base\` (opcional): "verdade" (\`docs/\` fora da \`.IA\`, README) ou "conhecimento" (\`docs/.IA\`, CLAUDE.md, AGENTS.md); sai dos arquivos quando omitida. \`repositorio\`: em projeto com vários. ` +
  `O subagente (Haiku com instrução de até ${TETOS_DOS_AGENTES.documentacaoInstrucaoCurta} caracteres e um arquivo; Sonnet no resto) roda com o envelope de documentação: escreve só documento, a \`.IA\` está liberada, ADR aceita não se edita (só se supera) e commit, push ou comando que muda estado é recusado — o commit é seu, por \`consolidar\`. ` +
  `A resposta traz o relato dele e o \`git diff --stat\` do que ele mudou. A ferramenta grava \`documentacoes\` na atividade (id d-N, arquivos, instrução, motivo, base, resumo, custo), o diff próprio em \`fases/doc-N.diff\`, soma o custo e emite \`documentacao-feita\`; os achados do review final cujo arquivo é documento e que o subagente tocou recebem baixa SOZINHOS (nada de fase, nada de novo review: \`documentar\` não invalida o review final). ` +
  `O que é da base da verdade segue passando pelo ok do Jean no merge (o cartão lista esses documentos à parte). Cada fato num lugar só; nada de diário, inventário ou relatório de review.`

// ---------------------------------------------------------------------------------------------------------------------
// ARQUITETA (triagem)
// ---------------------------------------------------------------------------------------------------------------------

export const DESCRICAO_RESPONDER_TRIAGEM =
  `Responde a triagem aberta pelo techlead — no mesmo \`triagem.json\` — e devolve a bola a ele. Três saídas e só três: ` +
  `\`fase\` (a correção está no escopo da SPEC: você acrescenta a(s) fase(s) AGORA, sem gate; o techlead as roda), \`pendencia\` (fica para o fechamento: vai para \`pendencias.json\`, sem atividade nova ainda) ou \`jean\` (muda escopo ou risco de produção: só é aceito depois de uma \`perguntar_ao_jean\` NESTA perna, depois que a triagem foi aberta — a resposta dele vai em \`texto\`). Atividade nova no meio da execução não existe. ` +
  `\`fases\` leva a instrução completa de cada fase (nome, instrucao até 800, teste até 300, atende, depende, comoProvar, padroes — obrigatório em fase de código quando o repositório tem CLAUDE.md ou .IA, ou "nenhum: <porquê>"): o techlead não vê o seu raciocínio, vê o que você escreveu. \`pendencias\` leva título, motivo e nível. \`texto\` (até ${TETOS_DOS_AGENTES.textoDaTriagem}) diz a decisão em palavras e o porquê — é a única coisa que o techlead lê da sua cabeça. ` +
  `Os achados que a triagem cita ganham destino (fase:N, pendencia:p-N) sozinhos. Fases acrescentadas aqui contam no checkpoint de replanejamento (passando do aprovado a ferramenta pergunta ao Jean por conta própria); não pergunte antes.`

// ---------------------------------------------------------------------------------------------------------------------
// QA
// ---------------------------------------------------------------------------------------------------------------------

export const DESCRICAO_ENTREGAR_VEREDITO_QA =
  `Entrega o veredito da QA, critério por critério, na ordem da SPEC: grava \`qa.json\` e o \`QA.md\` do Jean (gerado do JSON). Todo critério que se prova por tela ou API (\`provaPor\` em spec.json) PRECISA de resultado: \`passou\` (com \`prova\` — a pasta em provas/ que a ferramenta gravou — e \`como\`), \`falhou\` (com \`oQueVi\` e \`esperava\`, o que o techlead lê para corrigir) ou \`nao-testavel-aqui\` (com \`porque\`: login que não entra, CAPTCHA, host fora da ficha, só se prova por código…). Passou SEM prova é recusado; nunca ok por omissão. ` +
  `\`veredito\`: \`aprovado\` só se nenhum critério falhou — a QA não aprova parcialmente; \`reprovado\` exige ao menos um \`falhou\`. O que você achou FORA dos critérios vai em \`notas\` (nível, o quê, onde): nunca reprova por gosto, e as notas entram na fila de achados. ` +
  `Reprovado: cada critério que falhou vira uma fase de correção para o techlead (sem gate) e a atividade volta a ele. Aprovado: segue para o review final. São duas rodadas de QA por atividade; na terceira a ferramenta recusa e a Arquiteta pergunta ao Jean. Você não lê código, não conserta e não discute arquitetura — critério que a interface não prova é \`nao-testavel-aqui\`, com o motivo.`

export const DESCRICAO_CHAMAR_API =
  `Faz UMA requisição HTTP para provar um critério de API, sem ler código — a prova de API da QA, irmã de \`testar_na_tela\`. Só hosts DECLARADOS para o projeto (\`navegador.json\` da ficha: \`hosts\`, hosts dos logins, e os endereços dos ambientes do \`ambientes.json\`); outro host é recusado ANTES de qualquer conexão, com a lista do que vale. Só http e https. ` +
  `\`metodo\`, \`url\`, \`cabecalhos\` e \`corpo\` (texto, ou objeto que vira JSON). \`esperar\` (opcional) confere a resposta: \`status\` exato e/ou \`contem\` (um texto que o corpo deve ter) — a falha da conferência vem escrita no resultado, não só o status. ` +
  `Tudo o que é segredo sai mascarado do que você lê e do que fica gravado: os valores do \`segredos.env\` do projeto, cabeçalhos de autorização e cookies, \`Bearer\`/JWT e campos de nome sensível. Fica em \`provas/qa/<n>/requisicao.json\` e \`resposta.json\`; cite essa pasta em \`prova\` do critério. Devolve status, cabeçalhos relevantes e o corpo mascarado (até ${TETOS_DOS_AGENTES.corpoDaApi} caracteres). Tempo limite de ${TETOS_DOS_AGENTES.timeoutDaApiMs / 1000} s. ` +
  `Onde mexer: no C7 de homologação e na base teste05 pode criar dado de teste; NUNCA em produção. Falha idêntica duas vezes seguidas é sistemática: o resultado traz o diagnóstico em campo próprio (\`bloqueio\`) — relate-o literalmente em vez de tentar de novo. ` +
  `Para a PO (G29 melhorias, item 16) a ferramenta é SÓ de leitura: \`GET\` e \`HEAD\`, para ver como o produto responde hoje antes de escrever o que muda; \`POST\`, \`PUT\`, \`PATCH\`, \`DELETE\` e \`OPTIONS\` são recusados para ela antes de qualquer conexão.`

export const DESCRICAO_VER_TELA =
  `Abre UMA URL no navegador (o mesmo de \`testar_na_tela\`: Chromium sem janela), entra com o login da ficha se houver, LÊ o texto visível da tela e tira uma foto — sem roteiro. É para EXPLORAR: a QA vê como a tela está antes de escrever o roteiro de prova; a PO vê como o produto é hoje antes de escrever o que muda (o discovery dela é pela experiência, não pelo código). ` +
  `Só hosts DECLARADOS para o projeto (\`navegador.json\` da ficha: \`hosts\`, os dos logins, e o preview vivo da atividade); outro host é recusado ANTES de abrir o navegador, com a lista do que vale. \`url\` é o endereço completo; \`esperar\` (opcional) é um texto curto que precisa aparecer antes da leitura (até ${TETOS_DOS_AGENTES.esperaDaTelaMs / 1000} s); \`entrar_como\` (opcional) é o nome de um login da ficha — sem ele a ferramenta escolhe o login que serve ao host da URL, e sem login para o host abre sem entrar. ` +
  `Grava em \`provas/qa/<n>/\` (\`tela.png\`, \`texto.txt\`) e devolve o texto visível (mascarado; até ${TETOS_DOS_AGENTES.textoDaTela} caracteres, o resto está no arquivo) e o caminho da pasta: cite-a em \`prova\` do critério quando a tela for a prova. A prova completa (rede, console) fica na \`provas/tela-<hora>/\` de sempre. ` +
  `NÃO clica, não digita e não preenche nada: fluxo de usuário é \`testar_na_tela\` (da QA). CAPTCHA, login que não entra e host fora da ficha: pare e relate o \`bloqueio\` literal; repetir dá o mesmo resultado.`

export const DESCRICAO_DADOS_DE_TESTE =
  `Cria ou limpa a MASSA DE TESTE no ambiente de teste da ficha de QA, para provar um critério que depende de dado (um cliente com endereço, uma OS aberta). \`acao: "criar"\` roda os comandos de \`dadosDeTeste.criar\` da ficha (Configuração → QA, na web); \`acao: "limpar"\` roda os de \`dadosDeTeste.limpar\` — chame \`limpar\` depois da prova para não deixar sujeira. ` +
  `Roda no \`ambienteDeTeste\` da ficha, pela MESMA via de \`executar_no_ambiente\` (a mesma guarda de escrita: ambiente com \`escrita: true\`, nada de sudo, nada fora da pasta do ambiente; um comando que ela recusaria recusa a lista inteira, ANTES de rodar e de acordar o Jean). \`ambiente\` é opcional e, se vier, precisa ser exatamente o da ficha. ` +
  `Cartão: SEM cartão quando a ficha marca \`podeCriarDados\` (o Jean pré-aprovou a massa de teste) e o ambiente não é produção; COM o cartão de sempre (só o botão "Executar" roda, uma vez, a lista inteira) caso contrário. Ambiente de produção (o nome diz "prod") é recusado SEMPRE, nem com o ok do Jean. A PO não tem esta ferramenta. ` +
  `Os comandos rodam em ordem e param no primeiro que falha. A saída, mascarada, volta a você e fica em \`provas/qa/dados-<acao>-<n>.txt\`. Ficha sem \`ambienteDeTeste\` ou sem comandos: recusa dizendo onde o Jean preenche — o critério que depende da massa vira \`nao-testavel-aqui\`, com este motivo; não contorne.`

// ---------------------------------------------------------------------------------------------------------------------
// Acréscimos às ferramentas que já existiam
// ---------------------------------------------------------------------------------------------------------------------

export const ACRESCIMO_INICIAR_ATIVIDADE_SEM_PO = `\n\nSEM PO: tipo diferente de desenvolvimento, ou desenvolvimento de porte pequeno, é caminho da ARQUITETA (SPEC e plano num ok só). Se quem chama é a PO, a ferramenta abre a atividade, diz "este caminho é da arquiteta" e a ponte passa a bola — a PO encerra o turno sem escrever SPEC nem plano.`

export const ACRESCIMO_APROVAR_SPEC = `\n\nG.29 — \`criterios_prova\`: para cada critério C1…Cn, por onde alguém que NÃO leu o código provaria que ficou certo — \`tela\` (a QA abre o sistema), \`api\` (a QA chama o endpoint) ou \`codigo\` (só se prova lendo o código, fica para o review final). É esse campo que decide se a QA existe e o que ela testa. Obrigatório quando a atividade tem PO; sem PO a ferramenta assume \`codigo\` e avisa. A SPEC aprovada vira \`spec.json\` (a passagem para a Arquiteta, a QA e o techlead): a recusa por \`provaPor\` faltando vem ANTES de acordar o Jean.`

/**
 * Bloco 4 (itens 14, 15 e 17): o que `aprovar_spec` confere SÓ na perna da PO — a Arquiteta sem PO (SPEC e plano num ok só) escreve a própria
 * SPEC e não passa por estas travas.
 */
export const ACRESCIMO_APROVAR_SPEC_DA_PO =
  `\n\nG.29 melhorias por agente, bloco 4 — travas da PO, todas ANTES de acordar o Jean: ` +
  `(1) \`decisoes\` é só de PRODUTO: decisão que cita caminho de arquivo, nome de função/classe ou \`snake_case\`, ou as palavras "estado", "campo", "coluna", "tabela", "enum" e "schema" é recusada ("a decisão N fala de estrutura") — o como vai na seção "Perguntas para a Arquiteta" da SPEC (\`registrar_atividade\`, secao "SPEC — Perguntas para a Arquiteta", um item por linha) e vira \`perguntasParaArquiteta\` no \`spec.json\`; a seção "Decidi sozinha" do SPEC.md passa pela mesma régua. ` +
  `(2) Quando algum critério de \`criterios_prova\` é \`tela\` ou \`api\`, o SPEC.md precisa da seção "## Experiência" (ou "## Experiência do usuário"): o fluxo passo a passo (lista numerada), os textos que a pessoa lê (entre aspas), o que muda em cada tela e um cenário "Cn: quando … então …" por critério de tela ou API. A recusa diz o que falta e traz o molde; o texto da seção vai para \`experiencia\` no \`spec.json\`. ` +
  `(3) AVISA, sem recusar, o critério que fala a língua do desenvolvedor (código de saída, "exit", status HTTP, nome de arquivo ou de função): detalhe técnico é prova do plano, não critério. ` +
  // REIN 27/10 23:57: a PO declarou `muda: false` sem olhar porque o gate pedia consumidores e ela não tem `procurar_consumidores`.
  `(4) CONTRATO (projeto com vários repositórios, desenvolvimento): você não procura consumidores. Declare \`contrato: { muda, o_que, confirmar_pela_arquiteta: true }\` — sem consumidores — e o gate recusa sem a marca; o contrato vai ao Jean como "a confirmar pela Arquiteta no plano" e ela o completa em \`aprovar_plano\`.`

/** Bloco 4 (item 16): o `observar_projeto` da PO. */
export const ACRESCIMO_OBSERVAR_PROJETO_DA_PO =
  `\n\nPARA A PO (G29 melhorias, item 16): o discovery dela é pela EXPERIÊNCIA, não pelo código. A ferramenta recusa, ANTES de abrir o observador, comando que lê código-fonte (\`cat src/x.js\`, \`grep -rn x src/\`, \`npm test\`) e o observador dela roda com um envelope que só deixa ler README, \`docs/\`, a \`.IA\` (menos \`environment/\`), \`*.md\`, textos de interface (\`*.po\`, \`*.json\` em locales/lang/i18n, \`*.php\` em lang/) e templates de tela (\`*.blade.php\`, \`*.vue\`, \`*.tsx\`/\`*.jsx\` em pages/views/screens/components — para ler os TEXTOS); \`grep\` só sobre esses caminhos, com caminho explícito. A recusa diz "a PO olha o produto, não o código: pergunte à Arquiteta": o que só o código responde vai para a seção "Perguntas para a Arquiteta" da SPEC. Para saber como o produto se comporta hoje, use \`ver_tela\` e \`chamar_api\` (GET/HEAD).`

export const ACRESCIMO_DEFINIR_FASES =
  `\n\nG.29 — o plano também vira \`plano.json\` (fases, escopo de teste e QA). \`comoProvar\` (por fase): o que a QA faz para provar o que a fase entrega, em passos que não dependem de ler o código — escreva quando a fase deixa um critério de tela ou API observável. \`qa\`: \`{ exigida, motivo }\`; sem ele a ferramenta calcula (exigida se algum critério tem \`provaPor\` tela ou api E a ficha declara hosts para a QA provar); você pode forçar \`exigida: false\` com o \`motivo\` por escrito — sem QA o review final é o único veredito. ` +
  `A ferramenta RECUSA fase de "atualizar documentação", "registrar no ANDAMENTO", "relatório de review em arquivo" ou "code review da casa" (documentar é da arquiteta, no fechamento, por \`documentar\`, e a conferência visual \`conferir:telas\` só vale no review final), e AVISA quando a instrução manda \`git push\` ou escrever na \`.IA\` numa fase comum (o envelope recusa no meio da fase: rode simular_guarda antes). DOCUMENTAÇÃO NÃO É FASE (decisão 9 do Jean): com a perna da arquiteta (plano, triagem, fechamento), a ferramenta RECUSA fase cujo alvo é só documento — instrução cujos arquivos citados são todos de documentação, nome ou instrução que começa por README, docs, documentar ou ADR sem citar arquivo de código, ou \`documentacao: true\` — e manda para o \`documentar\` do fechamento. Exceção: atividade de tipo \`documentacao\` (cujo objetivo É a doc), onde a fase \`documentacao: true\` segue como sempre. ` +
  `\`padroes\` (por fase, até ${TETOS_DOS_AGENTES.padroesPorFase} itens de ${TETOS_DOS_AGENTES.padrao} caracteres): as convenções do projeto que a fase segue, cada uma COM A FONTE — "CLAUDE.md: todo comando novo entra na linha de uso de bin/tarefa.js", "docs/.IA/decisoes/0003-camadas.md: domínio sem I/O", "como bin/tarefa.js faz com o comando prazo: caso de CLI em testar.mjs". É OBRIGATÓRIO (não vazio) em toda fase de atividade de desenvolvimento quando o repositório da fase tem \`CLAUDE.md\` ou uma \`.IA\` com conteúdo, salvo fase de ambiente ou de documentação; a ferramenta recusa com "fase N sem padroes" e aceita \`nenhum: <porquê>\`, que fica registrado. Vão para o \`PLAN.md\` (linha "padrões:") e para o \`plano.json\`; o dev as lê no pedido ("confira antes de dizer pronto") e o techlead as cobra no \`julgar_fase\` (\`padroes_conferidos\`). Padrão que o plano não diz é padrão que o review acha depois. ` +
  `FASE POR ENTREGA (item 11 do G29): uma fase é o que um teste prova. Domínio, porta e apresentação do MESMO comando ficam numa fase quando um único teste de CLI ou de rota os cobre; camadas viram fases separadas só quando cada uma tem teste e entrega próprios. A ferramenta AVISA (não recusa) acima de 6 fases em porte médio, 3 em pequeno e 10 em grande ("N fases para porte X…"): o aviso vai ao PLAN.md ("aviso do corte:") e ao cartão do gate, e na atividade de 27/10 as 9 fases por camada custaram 9 sessões de dev. ` +
  `PARALELISMO (item 12): a ferramenta lê os arquivos que cada instrução cita e devolve "grupos que podem rodar juntos: [2,3], [5,6]" — fases sem arquivo citado em comum e sem dependência entre si, que o techlead roda com executar_fases (também em plano.json, atividade.json e PLAN.md). Se você declarou \`depende\` entre fases que não compartilham arquivo, a resposta avisa ("fases N e M não compartilham arquivo citado: se a dependência é só de ordem, tire-a para rodarem juntas"). Cite o arquivo na instrução: fase sem arquivo citado não entra em grupo. ` +
  `\`comoProvar\` (item 19): OBRIGATÓRIO em toda fase que atende critério com \`provaPor\` tela ou api — "fase N atende C2 (api) sem comoProvar: diga a chamada ou os passos de tela, o dado de entrada e o que deve aparecer"; a recusa vem ANTES de gravar. Sem PO (tudo \`codigo\`) nada muda.`

export const ACRESCIMO_ACRESCENTAR_FASE =
  `\n\nG.29 — \`origem\`: de onde a fase vem — \`triagem\` (na triagem, o techlead roda em seguida) ou \`review\` (no fechamento, depois do review final). Depois do review final a ferramenta passa a ACEITAR a fase de correção com \`origem: review\` (antes recusava): o que está no ESCOPO da SPEC e o review apontou vira fase, sem gate e sem atividade nova; o review final deixa de valer (o seguinte confere o código novo), a atividade volta ao techlead e depois ao fechamento. O que está FORA do escopo é pendência (registrar_pendencias), não fase. ` +
  `\`achados\` cita os ids a-N da fila que a fase resolve (o destino deles vira fase:N). Os tetos continuam: motivo 300, instrucao 800, teste 300; a ferramenta que recusa por limite diz o campo, quantos vieram e o que fazer. O checkpoint de replanejamento conta as fases acrescentadas e, passando do aprovado, devolve o texto de UMA pergunta ao Jean (Continuar / Parar aqui / Replanejar): faça só essa, e só quando a ferramenta mandar. A fase de correção que a QA abre (veredito reprovado) não passa por aqui e não conta. ` +
  `\`origem: techlead\` (decisão 8 do Jean, 27/10): o TECHLEAD também chama esta ferramenta, SÓ com essa origem e dentro de limites que ela mede — a fase serve a critério que a SPEC já aprovou (\`atende\`), a instrução cita só arquivos que a atividade já tocou ou os testes deles (nunca documentação) e tem até ${TETOS_DOS_AGENTES.instrucaoDaCorrecao} caracteres, o \`motivo\` diz o que o review, o teste ou a verificação mostrou, e são no máximo ${TETOS_DOS_AGENTES.correcoesDoTechlead} por atividade. Ela nasce com \`depende\` das fases ok que tocaram os mesmos arquivos e NÃO conta no checkpoint de replanejamento (é correção dentro do escopo). Estourou um limite: a recusa diz qual, e o caminho é pedir_triagem. Você, arquiteta, não usa \`origem: techlead\`. ` +
  `\`padroes\`: as convenções do projeto que a fase de correção segue, com a fonte (até ${TETOS_DOS_AGENTES.padroesPorFase} itens de ${TETOS_DOS_AGENTES.padrao} caracteres); obrigatório (não vazio, ou \`nenhum: <porquê>\`) em fase de código de atividade de desenvolvimento quando o repositório tem \`CLAUDE.md\` ou \`.IA\` com conteúdo — a fase de correção do review é onde a convenção esquecida mais aparece. Vai para o \`PLAN.md\` e o \`plano.json\`; o dev lê, o techlead cobra. ` +
  `UMA RODADA DE CORREÇÃO POR REVIEW (item 13 do G29): depois do 2º review final, \`origem: review\` é recusada ("uma rodada de correção por review; o resto é pendência") — o que sobrou vira registrar_pendencias ou pergunta ao Jean. A correção do techlead (\`origem: techlead\`) e \`documentar\` continuam livres. As fases acrescentadas entram na conta do paralelismo: a resposta repete "grupos que podem rodar juntos" e avisa dependência declarada entre fases sem arquivo em comum (item 12).`

export const ACRESCIMO_EXECUTAR_FASE =
  `\n\nG.29 — o PACOTE que volta: o relato do dev, a saída do teste da fase, o \`git diff --stat\` e a lista dos arquivos que ESTA fase tocou. O snapshot do diff fica em \`fases/fase-N.diff\` e o resumo do dev em \`fases/fase-N.resumo.md\`; para o techlead isso conta como a observação da tentativa (\`julgar_fase\` não pede \`observar_projeto\` depois). O dev recebe do harness, além da instrução: o status da atividade em JSON (fases já ok, o que esta fase atende, arquivos que NÃO deve tocar porque são de outras fases pendentes) e o resultado do smoke (\`comandoDeFumaca\` do ambientes.json), quando o projeto declara um. Dê ao dev a instrução do que fazer e como entregar, nunca o porquê. ` +
  `O pedido do dev leva também os \`padroes\` da fase ("Padrões do projeto que esta fase segue (confira antes de dizer pronto)") e, se o projeto declara \`comandosDeVerificacao\` no ambientes.json, quais são. O harness roda esses comandos ANTES do dev (linha de base, \`fases/verificacao-fase-N.antes.json\`: comando, código, últimas 20 linhas; até ${TETOS_DOS_AGENTES.tempoDaVerificacaoMs / 1000} s por comando, na pasta do repositório da fase ou na worktree da fase paralela) e DEPOIS (\`…depois.json\`), e o pacote traz o bloco "Verificação do projeto: \`npm run lint\` → 0 (antes 0) · \`tsc\` → 1 (antes 0, NOVO)", com as últimas linhas do que falhou de novo; o evento \`verificacao-da-fase\` leva o mesmo. Falha NOVA (passava antes) impede \`julgar_fase passou: true\`; falha que já existia é dita e não bloqueia. Numa tentativa seguinte da mesma fase, o comando que passava na base da primeira continua valendo como passava (o defeito que a tentativa anterior criou é da fase). Sem \`comandosDeVerificacao\`, nada roda e nada aparece. ` +
  `TRECHOS CITADOS (item 22 do G29): para cada \`arquivo:linha\` ou \`arquivo:ini-fim\` que a instrução da fase cita, o harness lê o trecho (±20 linhas; até 6 referências e 4 mil caracteres no total) e o anexa ao pedido do dev em "Trechos citados no plano (já lidos; use-os em vez de reler o arquivo inteiro)", numerado; arquivo inexistente vira "não encontrado", e arquivo grande citado SEM linha ganha só o aviso "arquivo de N KB: leia por trecho (\`grep -n\`, \`sed -n\`)". Por isso a instrução que diz "depois do bloco \`prazo\` (testar.mjs:640)" poupa ao dev ler o arquivo inteiro. ` +
  `Modelo: o das fases é a régua (haiku com instrução de até 400 caracteres que cita um único arquivo, mesmo com teste a rodar (o teste é do harness); sonnet no resto; a segunda tentativa sobe um degrau sozinha). Você pode SUBIR, nunca descer; subir para Opus é sinal de que o plano deixou decisão para o executor — releia a instrução e feche a decisão antes de pedir. Fable não é opção de fase (custa o dobro do Opus e quem executa fase não decide desenho): o schema recusa e lista os modelos aceitos. A terceira falha da mesma fase não abre quarta tentativa: pedir_triagem, não executar_fase de novo.`

export const ACRESCIMO_EXECUTAR_FASES = `\n\nG.29 — rode juntas só as fases SEM dependência entre si (com as mesmas já concluídas), cada uma na sua worktree; exige árvore limpa (com mudança não commitada, \`consolidar\` as fases já ok antes). Cada fase devolve o seu pacote (relato, diff --stat, arquivos tocados) e grava \`fases/fase-N.resumo.md\`; a evidência de paralelas vem misturada e a \`.IA\` das worktrees é cópia de leitura. A segunda colisão do mesmo par de fases não ganha outra fase de resolução: o plano estava errado — \`pedir_triagem\`. Os GRUPOS que podem rodar juntos já vêm calculados pelo plano (item 12 do G29): \`estado_da_atividade\` os mostra ("grupos que podem rodar juntos: [2,3]") e \`plano.json\` os guarda em \`paralelizavel\`; use um grupo por chamada, quando todas as fases dele estiverem prontas, em vez de rodar uma a uma o que o plano mostra independente.`

export const ACRESCIMO_REVISAR_MUDANCA = `\n\nG.29 — quando a QA já rodou, o pedido ao revisor leva o \`qa.json\` ("a QA já provou: …; não repita; julgue o diff"): ele não refaz a prova de tela e julga o código. UMA RODADA DE CORREÇÃO (item 13 do G29): o 2º final só roda se alguma fase mudou CÓDIGO depois do 1º (fase de documentação e só-comentário não contam). Se só documentação mudou, ou nada, a resposta é "o review final anterior vale: só documentação mudou desde ele" — sem revisor, sem síntese — e o concluir_atividade aceita. Não existe 3º final, nem com revisor nem síntese: a 3ª chamada é recusada ("duas rodadas de review já rodaram"), e o que sobrou vira registrar_pendencias ou pergunta ao Jean. O review é sempre FINAL e sempre Opus. O evento \`review-veredito\` leva \`bloqueia\`, \`corrige\`, \`endurece\`, \`nit\`, \`final\` e \`sintese\`. Achado cujo \`onde\` é arquivo de DOCUMENTAÇÃO (README, docs/, .IA) não vira fase nem pendência: o destino é \`documentar\` (decisão 9 do Jean), que não pede segunda rodada de review.`

export const ACRESCIMO_CONCLUIR_ATIVIDADE = `\n\nG.29 — fecha pelo fechamento (estado "revisao"): com o gate do merge a atividade fica em "aguardando-merge" até o Jean responder, e volta a "revisao" se ele recusar. O boletim lista as pendências de \`pendencias.json\` (o aviso de conclusão leva o número delas) e o custo por papel. Achado do review final em aberto continua recusando a conclusão — dê o destino com \`registrar_pendencias\` (o caminho normal), \`achados_resolvidos\` (comentário/documentação/evidência já corrigidos; documentação: "como" é "documentar d-N", e achado de documento que \`documentar\` mudou já recebe baixa sozinho) ou \`achados_descartados\` (só com a palavra do Jean). \`achados_resolvidos\` e \`do_final\` apontam o achado pelo NÚMERO da lista, pelo \`arquivo:linha\` do "onde" ("README.md:12") ou por um trecho do texto; a recusa lista os achados em aberto com índice e "onde". Achado [bloqueia]/[corrige] da fila de achados sem destino também recusa.`

export const ACRESCIMO_SUBIR_PREVIEW = `\n\nG.29 — a QA também sobe o preview (estado "qa"): a prova de tela dela é sobre a árvore de trabalho de agora, e a URL entra nos hosts permitidos de \`testar_na_tela\`.`

export const ACRESCIMO_TESTAR_NA_TELA = `\n\nG.29 — esta é a ferramenta da QA: critério com \`provaPor: tela\` se prova aqui, um por vez, e a pasta \`provas/tela-<hora>\` vai em \`prova\` do critério no \`entregar_veredito_qa\`. Falha idêntica duas vezes seguidas é sistemática: não tente de novo, relate o \`bloqueio\` literal.`

export const ACRESCIMO_PERGUNTAR_AO_JEAN = `\n\nUma decisão por pergunta (texto com mais de uma pergunta e pergunta repetida na atividade são recusados). Falha idêntica duas vezes seguidas é sistemática: "tentar de novo" não é a primeira opção, a pergunta cita o \`bloqueio\` da ferramenta literal e a hipótese vai marcada como hipótese. Na triagem, perguntar ao Jean é a terceira saída, e só vale se a decisão muda escopo ou risco de produção.`

export const ACRESCIMO_REABRIR_FASE = `\n\nG.29 — para o techlead: a MESMA fase volta a pendente (nunca uma fase nova para corrigir a concluída) e o review final que já tinha rodado deixa de valer. Só vale com a atividade em "executando" (a tua perna); depois de entregar para a QA ou para o fechamento, quem corrige é a fase de correção que o veredito abre.`

export const ACRESCIMO_MARCAR_FASE = `\n\nG.29 — modo antigo: \`marcar_fase\` continua valendo para a Arquiteta que conduz tudo (atividade sem agentes, /exec-spec e /exec-plan). O techlead usa \`julgar_fase\`, que já traz a evidência no pacote de \`executar_fase\`.`
