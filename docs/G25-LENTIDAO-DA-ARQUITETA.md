# G.25 — Onde a Arquiteta gasta o tempo (e como voltar aos 15 minutos)

**Pedido do Jean (2026-09-13):** "uma atividade que eu faço direto no Claude Code vai uns 10/15 minutos; usando a Arquiteta vai para 40/50 minutos. Quero entender onde está a demora a mais e se conseguimos melhorar."

**Caso medido:** a atividade "Reabrir tarefa fechada" (laboratorio, 2026-09-13 01:55 a 02:28). É o caso limpo: plano entregue pronto pelo `/exec-plan`, gate aprovado na hora, nenhuma pergunta ao Jean, nenhuma espera. Tudo que aconteceu foi a Arquiteta trabalhando. Fontes: o log evento a evento da sessão na VPS (`arq-laboratorio.jsonl`, 530 eventos) e o log do Windows (`trabalho-fase-fim`, `fluxo-fase`, `fluxo-review`).

## 1. Os 32,7 minutos, decompostos

| Onde | Tempo | Detalhe |
|---|---|---|
| Condução da Arquiteta (Opus pensando e escrevendo entre um passo e outro) | 15 min | 170 intervalos; mediana 1,6 s; 37 intervalos acima de 10 s somam 11,5 min |
| Sessões de executor (15, uma por fase ou tentativa) | 10 a 11 min | fase típica 26 a 37 s; a fase 2 levou 149 s (tentativa 1) + 33 s (tentativa 2) |
| Reviews finais (2, Opus) | 6,8 min | 181 s e 226 s |
| Nascimento de cada executor (do `executar_fase` à primeira ferramenta dele) | 1,5 min no total | 4 a 7 s por sessão; dois casos de 13 s e um de 47 s |

O que NÃO é o problema: subir o processo do executor (5 s), a ponte, o SSH, a fila de eventos. O executor em si é tão rápido quanto o Claude Code direto, porque é o Claude Code.

## 2. O que a condução estava fazendo nos 15 minutos

Os 37 intervalos longos são todos a mesma coisa: **a Arquiteta escrevendo texto longo como entrada de ferramenta**. Em ordem de custo:

| Ferramenta | Chamadas | Tamanho típico da entrada | Exemplo |
|---|---|---|---|
| `acrescentar_fase` | 10 | 2.000 a 6.600 caracteres | o campo `motivo` virou uma redação sobre cada achado do review |
| `marcar_fase` | 13 | 1.200 a 2.100 caracteres | veredito em prosa a cada fase |
| `registrar_atividade` | 4 | 1.800 a 6.800 caracteres | a história e a seção de decisões do review |
| `concluir_atividade` | 3 | 3.800 caracteres cada | **chamada três vezes**: as duas primeiras falharam e ela reescreveu tudo |
| textos avulsos no chat | 65 | 31.000 caracteres no total | narração de si mesma |

No total ela gerou **126 mil caracteres, cerca de 36 mil tokens de saída**. A velocidade de geração do Opus (50 a 70 tokens por segundo) explica sozinha 9 a 12 minutos. A Arquiteta não é lenta para pensar; é lenta porque escreve um livro por atividade, e a metodologia manda ("uma história que alguém entenda daqui a três meses", "declare o destino de cada achado").

## 3. As alavancas, com a economia estimada

| # | Alavanca | Economia na atividade medida | O que muda |
|---|---|---|---|
| 1 | **Escrever para máquina, não para leitor.** `marcar_fase` recebe veredito de uma linha mais o arquivo de evidência (comando e saída, não prosa); `acrescentar_fase` tem `motivo` de até 300 caracteres e `instrucao` de até 800; a história é escrita UMA vez, no fim, com até 3.000 caracteres. As ferramentas recusam acima do limite. | 7 a 9 min | `arquiteta.ts` (limites nos schemas), `metodologia.md` (itens 4, 6 e 7) |
| 2 | **Condução em Sonnet depois do plano.** Opus fica onde decide: o plano e o review final. A execução (julgar fase, observar, acrescentar) roda em Sonnet 5, que gera cerca de duas vezes mais rápido e custa um quinto. | 4 a 6 min | `ponte-arquiteta.mjs` (troca de modelo ao aprovar o plano; o SDK permite `model` por turno) |
| 3 | **Sem fases de evidência nem fase de commit.** As fases 4 e 11 existiram só para rodar `node testar.mjs`, porque a observação não rodava testes; desde o G.23 ela roda. A fase 12 foi um executor inteiro para dar `git commit`: vira uma ferramenta `consolidar` que a própria Arquiteta chama. | 2 a 3 min e US$ 1,75 | `arquiteta.ts` (ferramenta `consolidar`), `metodologia.md` item 6 |
| 4 | **Um review final, não dois.** O segundo review existiu porque o primeiro gerou seis fases. Com o G.23 (achado não essencial vai ao Jean, não vira fase), a atividade típica fecha com um review. Manter Opus nele, como o Jean decidiu. | 3 a 4 min | já em vigor pelo G.23; medir |
| 5 | **Chamada que falha não se repete inteira.** `concluir_atividade` falhou duas vezes e cada tentativa regenerou 3.800 caracteres; `perguntar_ao_jean` teve o mesmo padrão em outras atividades ("encadeamento recusado"). A ferramenta que recusa deve dizer exatamente o que corrigir e aceitar a correção sem o resto; e o que falhou por validação de formato deve ser aceito com aviso quando o conteúdo é bom. | 1 min por falha | `arquiteta.ts` (mensagens de recusa), investigar o motivo das duas recusas de `concluir_atividade` |
| 6 | **Julgar fase em um passo.** Hoje cada fase custa cinco passos de condução: executor volta, observar (1 a 3 vezes), marcar, acrescentar ou seguir, executar. Se a ponte roda sozinha o `teste` da fase (é um comando na maioria dos casos) e devolve a saída junto com o relato do executor, a Arquiteta julga em um passo. | 2 a 3 min | `ponte-arquiteta.mjs`/`arquiteta.ts` (`executar_fase` devolve `saidaDoTeste`) |

Somando as seis, a mesma atividade cairia de 32,7 para **algo entre 10 e 14 minutos**, na faixa do Claude Code direto. A diferença que sobra é o review final, que é exatamente o que o Claude Code direto não faz.

O outro lado da lentidão, que este caso não tem, é a **espera pelo Jean**: na atividade do ctrle2 do mesmo dia, 44 dos 98 minutos foram uma pergunta sem resposta. Isso o G.24 resolve com o modo relance e o Telegram (frente 1).

## 4. Decisões do Jean

1. **Condução em Sonnet** depois do gate (alavanca 2)? Opus continua no plano e no review final. Recomendo sim.
2. **Limites de escrita** (alavanca 1): os números propostos (veredito 1 linha, motivo 300, instrução 800, história 3.000) valem, ou prefere mais folga na história?
3. **Ferramenta `consolidar`** (alavanca 3): a Arquiteta commita direto, sem executor. Recomendo sim.
4. **Teste da fase rodando na ponte** (alavanca 6): muda o contrato de `executar_fase`. Recomendo sim, na rodada seguinte à do G.24.

## 6. Pesquisa: o que existe hoje para cada alavanca

Pedido do Jean (2026-09-13): "pesquise soluções modernas para cada ponto; o objetivo é deixar ela mais rápida sem perder qualidade; nem tudo precisa fazer parte do fluxo principal, algumas coisas podem rodar em segundo plano". A dica reorganiza as alavancas em duas trilhas (§7). Antes, o que a pesquisa trouxe, alavanca a alavanca.

**Alavanca 1, escrever menos.** A literatura de 2026 converge: tokens de saída dominam a latência e o custo de um laço de agente; esquemas estruturados cortam de 30 a 50% dos tokens de resposta em tarefas de código; e "se o modelo escreve 2.000 tokens onde 200 bastavam, os 1.800 a mais entram em todos os passos seguintes da sessão" ([Redis, LLM token optimization](https://redis.io/blog/llm-token-optimization-speed-up-apps/); [The New Stack, cut coding agent tokens](https://thenewstack.io/cut-coding-agent-tokens/)). O padrão chamado *"input pesado, saída magra"* (contexto grande, resposta em JSON curto) mediu 43% a menos de latência total ([Maxim, 2026](https://www.getmaxim.ai/articles/reduce-llm-cost-and-latency-a-comprehensive-guide-for-2026/)). Tradução para cá: o veredito de fase vira um objeto curto (`passou`, `evidencia: arquivo`, `nota ≤ 200`), não prosa; a prosa passa a ser escrita por outro processo (§7).

**Alavanca 2, modelo da condução.** Haiku 4.5 gera 80 a 120 tokens/s e responde o primeiro token abaixo de 600 ms; Sonnet fica no meio; Opus é o mais lento por token ([benchmarks de latência 2026](https://www.kunalganglani.com/blog/llm-api-latency-benchmarks-2026); [Sonnet 5 vs Haiku 4.5 vs Opus 5](https://theaicareerlab.com/blog/which-claude-model-should-you-use)). O *fast mode* (2,5× mais tokens/s no Opus 5, mesmo modelo) existe, mas só na API paga com o cabeçalho `fast-mode-2026-02-01` e a preço premium ([docs](https://platform.claude.com/docs/en/build-with-claude/fast-mode)); a Mikoshi consome a assinatura pelo SDK, então não se aplica. O que se aplica: conduzir em Sonnet 5 e julgar fase em Haiku 4.5 quando o veredito é mecânico (teste passou, diff só no arquivo previsto). Opus 4.8/5 têm o "dial de esforço" (`effort`), que reduz o pensamento em passos rotineiros ([effort dial e fast mode](https://technspire.com/en/blog/claude-opus-4-8-s-effort-dial-and-fast)): verificar se o Agent SDK expõe `effort` por chamada; se sim, `low` nos passos de julgamento.

**Alavanca 3, consolidar sem executor.** Não precisa de pesquisa: é uma ferramenta que faz `git add` nominal e `git commit` com a mensagem que a Arquiteta já escreve. O que a pesquisa acrescenta é que o commit deve ser feito pelo *harness*, determinístico, e não pelo modelo ([Anatomy of an Agent Harness, LangChain](https://www.langchain.com/blog/the-anatomy-of-an-agent-harness); [Agent Harness Engineering, Addy Osmani](https://addyosmani.com/blog/agent-harness-engineering/)).

**Alavanca 4, um review em vez de dois, e review fora do caminho crítico.** O estado da arte em review de PR é *incremental*: uma passada inicial e depois uma passada por commit, focada no que mudou, com um sintetizador que deduplica os achados ([CodeRabbit e o pipeline scout, lead reviewer, especialistas, sintetizador, em Critique](https://www.critique.sh/ai-code-review-guide); [Mastra, AI code review tools 2026](https://mastra.ai/articles/ai-code-review-tools)). Tradução: o review de cada fase roda **em segundo plano, em paralelo com a fase seguinte**, sobre o diff daquela fase; o review final vira a síntese dos parciais mais uma passada curta sobre o delta desde o último parcial. Continua Opus no final, como o Jean decidiu, mas lê muito menos.

**Alavanca 5, falha de chamada não regenera tudo.** A recomendação de harness engineering é que a validação de ferramenta seja *reparadora*: recusar com a correção exata e aceitar o conteúdo já produzido ([The Ideal Harness, hooks PreToolUse/PostToolUse com piso determinístico](https://github.com/bharat3645/The-Ideal-Harness)). Complemento direto da Anthropic: o *fine-grained tool streaming* (`eager_input_streaming` por ferramenta) entrega o input longo enquanto ele é gerado, então uma validação pode recusar cedo em vez de esperar 3.800 caracteres ([docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/fine-grained-tool-streaming)). Aqui vale mais o primeiro: mensagens de recusa que dizem o que trocar, e aceitar-com-aviso quando só o formato falhou.

**Alavanca 6, o teste da fase rodando no harness.** É o padrão dominante de 2026: o harness roda testes, lint e typecheck depois de cada edição (hook `PostToolUse`) e devolve a saída ao modelo, "loop até passar ou parar" ([LangChain](https://www.langchain.com/blog/the-anatomy-of-an-agent-harness); [OpenDev, eventos de ciclo de vida com hooks assíncronos](https://arxiv.org/html/2603.05344v1)). A ponte da Mikoshi já tem o hook `PreToolUse` (G.22); falta o `PostToolUse`/fim de sessão que roda o `teste` da fase e anexa a saída (últimas 30 linhas e código de saída) ao relato do executor. Com isso o julgamento é um passo.

**A dica do Jean, na literatura.** "O log é o agente": o evento é a fonte de verdade e tudo que é narrativa é uma projeção do log, feita por outro processo, fora do caminho crítico ([The Log is the Agent, 2026](https://arxiv.org/pdf/2605.21997)); tracing e resumo ficam em callbacks assíncronos ([MLflow, agent observability 2026](https://mlflow.org/articles/what-is-agent-observability-a-2026-developer-guide/)); e o trabalho recorrente de revisão roda como agente de fundo disparado por evento, não por alguém pedindo ([OpenHands, background agents](https://www.openhands.dev/blog/background-agents-for-coding-tasks)). Fases paralelas em worktrees já existem aqui; a orquestração de 2026 trata a worktree como unidade de isolamento e agenda em cima dela ([git worktrees e agentes paralelos](https://www.developersdigest.tech/blog/git-worktrees-claude-code-parallel-agents-guide)).

## 7. O desenho revisado: duas trilhas

**Trilha principal**, o único caminho que o relógio do Jean vê:

1. SPEC e plano: Opus, como hoje (é onde a qualidade nasce).
2. Gate.
3. Por fase: executor em Sonnet numa **sessão reaproveitada** (o SDK retoma por `sessionId`; poupa os 5 s de nascimento e a releitura dos mesmos arquivos) → o **harness roda o `teste` da fase** e anexa a saída → a Arquiteta julga **em um passo** com veredito estruturado curto (Sonnet; Haiku quando o teste é o critério inteiro).
4. `consolidar`: ferramenta determinística, sem executor.
5. Review final: Opus, sobre a síntese dos reviews parciais mais o delta.

**Trilha de fundo**, disparada por evento, nunca esperada:

- **O historiador.** Um processo em Haiku (ou Sonnet, se a qualidade pedir) lê o `sessao.jsonl` e escreve `historico.md`, a seção de destinos do `REVIEW.md` e o boletim de entrega, a partir dos eventos e dos vereditos curtos. A Arquiteta para de escrever prosa; a prosa continua existindo, com a mesma riqueza, minutos depois.
- **O revisor de fase.** A cada `marcar_fase` com `passou`, uma sessão de review parcial (Sonnet, degrau acima do executor como a metodologia já manda) roda sobre o diff da fase, em paralelo com a fase seguinte. Achados vão para uma fila; o review final os sintetiza.
- **Contabilidade e memória.** Custo por fase e condução, `fluxo-memoria` do projeto, índice do backlog: tudo por evento, fora do laço.
- **Batedor (opcional, medir antes).** Enquanto a fase N roda, um Haiku lê os arquivos que a fase N+1 vai tocar e prepara um resumo de contexto para o executor. Só vale se a releitura de arquivos aparecer como custo real depois das outras mudanças.

**Estimativa para a atividade medida:** plano 1 min, gate 0,5, cinco fases a ~45 s (executor 30 s, teste 5 a 10 s, julgamento 5 s) ≈ 4 min, consolidar 10 s, review final 2 a 3 min: **8 a 9 minutos** no caminho crítico, com a história pronta um ou dois minutos depois. Sem perda de qualidade: o review continua Opus, o teste passa a ser medido em vez de lido, e a história fica igual, só que escrita por quem não está segurando a fila.

**Decisão 5 para o Jean:** a trilha de fundo é um processo novo na VPS (o historiador). Aceita um processo a mais por atividade, ou prefere que o historiador rode dentro da própria ponte, ao fim de cada fase, numa chamada Haiku sem bloquear?

## 8. Execução (rodada 4 do G.24, 2026-09-14)

O Jean mandou executar com as recomendações. Decisões assumidas: (1) condução em Sonnet 5 depois do gate, Opus no plano e no review final; (2) limites: veredito de `marcar_fase` até 200 caracteres mais o arquivo de evidência, `motivo` de `acrescentar_fase` até 300, `instrucao` até 800, história até 3.000 escrita uma vez; (3) ferramenta `consolidar`; (4) `executar_fase` roda o `teste` da fase e devolve a saída; (5) historiador dentro da ponte, chamada Haiku sem bloquear ao fim de cada fase e na conclusão.

| Agente | Alavancas | Território |
|---|---|---|
| R4a | 2 (Sonnet após o gate), historiador (§7 trilha de fundo), reaproveitar a sessão do executor | `ponte/ponte-arquiteta.mjs`, `ponte/historiador.mjs` (novo), `ponte/ponte-trabalho.mjs`, testes da ponte |
| R4b | 1 (limites), 3 (`consolidar`), 5 (recusa reparadora), 6 (teste na `executar_fase`), metodologia itens 4, 6 e 7 | `src/main/arquiteta.ts`, `src/main/atividades.ts`, `ponte/metodologia.md`, testes da arquiteta |
| R4c (depois) | revisor de fase em segundo plano | os dois lados, com R4a e R4b fechados |

**R4a e R4b: feitos (2026-09-14).** Alavanca 2: a ponte roda em "pernas" — Opus até o `resposta` do gate com `aprovado: true`, então `interrupt()` no `query` corrente e reabertura com `resume: sessionId` e `model: claude-sonnet-5` (`modeloPosGate()`, `MIKOSHI_ARQUITETA_MODELO_EXECUCAO`); `exec-plan` já nasce em Sonnet; evento `modelo { motivo: 'pos-gate' }`; o custo passou a SOMAR por perna (uma sessão retomada zera `total_cost_usd`). Historiador: `ponte/historiador.mjs`, Haiku sem ferramentas, fila serial, marcos `fase`/`review`/`conclusao`/`cancelamento`, escreve `#### Fase N · tentativa T — o que aconteceu` no fim do `historico.md` com marcador próprio (`<!-- historiador: … -->`) para não colidir com o `### Fase N` que `atividades.ts` escreve no início da fase; resolve a pasta na hora de processar (a atividade muda para `backlog/` na conclusão); erro nunca derruba; `fechar()` drena até 60 s; `test:historiador` 7. Reaproveitar sessão do executor: o transporte já existia (`sessaoArg` → `resume`); `executar_fase` passa a retomar a sessão da fase anterior quando `depende` a inclui e o modelo bate (`Fase.sessionId`/`modelo`). Alavanca 1: constantes `LIMITE_VEREDITO_FASE 200`, `LIMITE_MOTIVO_FASE 300`, `LIMITE_INSTRUCAO_FASE 800`, `LIMITE_TESTE_FASE 300`, `LIMITE_SECAO_REGISTRO 1500`, `LIMITE_HISTORIA_ATIVIDADE 3000` (uma vez), `LIMITE_RESULTADO_CONCLUSAO 1200`, todas com recusa reparadora; ferramenta `registrar_evidencia(numero, texto)` para a saída crua. Alavanca 3: `consolidar({ mensagem, arquivos? })`, git add nominal + commit, recusa na branch base. Alavanca 5: as recusas de `concluir_atividade` de 2026-09-13 aconteciam ANTES do handler, no validador zod do SDK MCP — o candidato é `fraseParaOJean` (`max(240)`) estourando; agora tem mensagem própria e `nao_confirmado` vazio vira "nada" com aviso. Alavanca 6: `executar_fase` extrai o primeiro comando entre crases do campo `teste` que `ehComandoDeTeste` aceita, roda com 5 min e anexa "Teste da fase: … saiu N — últimas 30 linhas"; conta como observação para `marcar_fase`. Metodologia semente: três parágrafos nos itens 4, 6 e 7. `FERRAMENTAS_DO_CICLO` ganhou `consolidar` e `registrar_evidencia` (19). Testes: permitidas, poda-arquiteta, atividades-vivas, review-md, situacionais, travas, boletim, validar-fluxo, ferramentas, envelope, historiador — verdes; typecheck e build limpos. **R4c: feito (2026-09-14).** `historiador.mjs` entrou na lista do `scp` em `trabalho.ts`. Revisor de fase em segundo plano em `arquiteta.ts` (`criarRevisorDeFundo`, fila serial, `rodarExecutor` injetável): a cada `marcar_fase` ok grava `fases/fase-<N>.diff` (`git diff HEAD` completo) e dispara, sem await, uma sessão de review somente leitura em Sonnet 5 sobre os arquivos tocados desde o snapshot anterior (`arquivosTocadosEntreSnapshots`, por bloco de arquivo do diff); fase sem mudança não dispara nada; saída em `fases/review-<N>.md` e achados em `fases/achados.jsonl` (heurística `- ` + `arquivo:linha`; "sem achados" não suja a fila); eventos `review-fundo { fase, estado }` e `review-fundo-erro` só no JSONL. `revisar_mudanca` final espera os pendentes (teto 3 min), lê a fila e o delta desde o último snapshot e manda ao revisor final "confirme, descarte ou acrescente; revise por inteiro só o que mudou". Sem snapshot, o final é o de antes. Metodologia semente item 5: parágrafo do review parcial. `test:review-fundo` 12 casos. Metodologia viva na VPS: implantada com o ok do Jean (2026-09-14), backup `~/metodologia.md.bak-2026-09-13-e`, md5 `dd487f12…` = semente de `a617b1d`; o diff contra o backup são os quatro parágrafos da rodada 4.

## 9. Primeira medição depois da rodada 4 (2026-09-14 00:29–00:52, "buscar tarefa pelo título")

`/exec-plan laboratorio` com `docs/exemplos/PLAN-laboratorio-buscar.md` (3 fases). Placar por `npm run validar:fluxo -- laboratorio --vps` e leitura do `sessao.jsonl`.

| medida | reabrir (antes) | buscar (depois) |
|---|---|---|
| tempo total | 32,7 min | **23,2 min** |
| as fases do plano (do gate ao fim da fase 3) | — | **3,6 min** |
| executor | 11,0 min (15 sessões) | 2,6 min (5 sessões) |
| reviews finais | 6,8 min (2) | 3,2 min (2: 1,0 + 2,2) |
| condução + reviewers escrevendo | 15,0 min | 15,2 min |
| espera pelo Jean | 0 | 2,1 min (1 pergunta, achado não essencial) |
| caracteres gerados | 126 mil | 45,8 mil |
| vereditos de `marcar_fase` | mediana 1.014 | mediana 101, máx 144 |
| fases planejadas → executadas | 3 → 12 | 3 → 5 (2 do review 1, essenciais e simples) |
| fases só de evidência ou commit | 8 | 0 (`consolidar` chamado; teste da fase 5 de 5) |
| custo | US$ 14,3 | US$ 5,7 (fases 4,93 + condução 0,80) |

**O que funcionou:** a atividade em si ficou em 3,6 minutos, na faixa do Claude Code direto; a sessão nasceu em Sonnet (modo exec-plan); o teste da fase chegou junto em todas; vereditos de uma linha; `consolidar` sem fase de commit; 4 reviews parciais rodaram em paralelo; o custo caiu 60%.

**Onde foram os outros 19,6 minutos:** o ciclo de review. Do fim da fase 3 (00:33:17) à conclusão (00:52:47): o review final 1 esperou o parcial da fase 3 terminar (`aguardarPendentes`, no caminho crítico), rodou 1,0 min e o revisor escreveu um veredito de 5.772 caracteres (84 s só de geração); a Arquiteta avaliou os achados (`registrar_atividade` 1,2k), abriu as fases 4 e 5 (essenciais e simples, pelo G.23), rodou (49 s), review final 2 sobre o delta (2,2 min, veredito de 5.885 caracteres), achado não essencial → pergunta ao Jean (2,1 min), conclusão. A regra do G.23 funcionou como desenhada; o custo agora é o REVISOR falando demais e o final esperando parcial.

**Falhas encontradas:** (1) o historiador não disparou nenhuma vez: `ponte-arquiteta.mjs` compara `msg.nome === 'marcar_fase'`, mas o evento traz `nome: 'mcp__arquiteta__marcar_fase'` — nunca casa; (2) o `sessao.jsonl` arquivado para no meio de `concluir_atividade` (a cópia acontece em `arquivarPasta`, antes do `aviso`, do `turno-fim` e do `processo-fim`), por isso o placar acusou "falta boletim" e "turno-fim 0" — o vivo tem os dois; (3) o placar não reconhece sessão nascida em Sonnet (`sessao.modelo`) como "modelo pós-gate".

**Rodada 4b: feita (2026-09-14).** Historiador: o ouvinte virou `criarOuvinteDoHistoriador` e corta o prefixo `mcp__…__` do nome (o bug), mais a etiqueta `revisorFundo` no `fase-fim` para o parcial não fechar o marco do final. Cauda do `sessao.jsonl`: `acrescentarCaudaDaSessao()` no `processo-fim`, por offset em bytes, idempotente. Placar: caso "nasceu em Sonnet", complemento pelo jsonl vivo por `sessionId`, linha "ciclo de review". Review final: cancela os parciais não iniciados (`review-fundo { estado: 'coberto' }`) e espera no máximo 20 s pelo em andamento. Teto do revisor (1.500 caracteres, achados em lista) no contrato e nos dois pedidos. Do G.27: boletim com a linha `producao`, que vai primeiro no texto do aviso (Linha do Tempo e Telegram mostram); segundo review final vira síntese dos parciais quando toda fase desde o último final tem parcial concluído e a fila não tem achado grave (`podeSintetizarFinal`). Testes: 31 casos novos em seis suítes; typecheck e build limpos. Achado deixado para a 4c: `classificarTexto` tem o mesmo bug de prefixo. A VPS só vê o código no próximo `npm run iniciar`. Metodologia viva: implantada (2026-09-14, ok prévio do Jean), backup `~/metodologia.md.bak-2026-09-14-a`, md5 `365146be…` = semente de `2f13de4`; o vivo antes já era a semente da sessão do G.22 (`3d6c57e4…`), e o diff é só o parágrafo do teto do revisor, nenhuma linha perdida.

**Rodada 4c: feita (2026-09-14, pontos 1, 3 e 6 do G.27).** Régua de parada: `deveForcarSinteseNoTerceiroFinal` — depois de fase nascida de achado de review, o terceiro final em diante é sempre síntese, nunca Opus (`Atividade.primeiroReviewFinalEm`/`totalReviewsFinais`). Três níveis: o contrato do revisor exige `[bloqueia]`, `[corrige]` ou `[nit]` em cada achado (`FRASE_NIVEIS_DE_ACHADO`, a mesma nos dois pedidos); `extrairAchados` lê o marcador (sem marcador = corrige; "crítico/grave/alta" = bloqueia); `revisar_mudanca` devolve os achados agrupados com o destino (bloqueia e corrige simples → fase; corrige não simples → uma pergunta; nit → nada); os nits são gravados pela própria ferramenta em `## Polimento (nits guardados)` do `REVIEW.md` (`registrarPolimento`, `Atividade.nitsGuardados`) e o boletim ganha `nits`, mostrado na Linha do Tempo e no Telegram. Resultado de ferramenta: a ponte passou a tratar `msg.type === 'user'` (onde o SDK entrega o `tool_result`) e emite `ferramenta-resultado { toolUseId, nome, ok, ms, resumo }` para toda `mcp__arquiteta__*`, sem `resumo` em `perguntar_ao_jean`; o placar ganhou "recusas de ferramenta". Bug herdado de `classificarTexto` (prefixo) corrigido. Testes: casos novos em seis suítes; typecheck e build limpos. Metodologia viva: implantada com o ok do Jean (2026-09-14), backup `~/metodologia.md.bak-2026-09-14-b`, md5 `bbaae186…` = semente de `a2b90cf`; o diff são os dois parágrafos reescritos (item 5 e o teto do revisor), duas linhas trocadas, nenhuma perdida. O código entra na VPS no próximo `npm run iniciar`.

**Rodada 4b (correções e o próximo corte), como foi planejada:** prefixo do nome no historiador; cauda do `sessao.jsonl` no `processo-fim`; placar com o caso Sonnet-de-nascença e leitura do vivo quando o arquivado não tem `processo-fim`; o review final NÃO espera parcial (o parcial da última fase é cancelado — o final o cobre) e não espera mais que 20 s por nenhum; o contrato do revisor ganha teto (veredito até 1.500 caracteres, achados em lista `arquivo:linha`, sem narrar como revisou) e o pedido de review em `rodarExecutor` repete o teto. Alvo da próxima medição: ciclo de review abaixo de 6 min, total abaixo de 12.

## 10. Segunda medição (2026-09-14 09:29–09:38, "buscar" de novo, atividade `…-buscar-tarefa-pelo-titulo-2`)

**Ressalva que muda a leitura:** o `buscar` JÁ EXISTIA no clone (commit `eca6837` da primeira rodada, na branch em que o clone estava). Os três executores das fases 1 a 3 relataram "já está implementado, não fiz nada" e a Arquiteta marcou as três como ok com evidência (suíte verde, código conferido). Então esta rodada mediu a máquina (gate, fases, review, síntese, consolidação, boletim, historiador, índice, juiz) com trabalho zero nas fases do plano, não o tempo de uma atividade real. A medição de tempo válida ainda precisa de um PLAN de coisa nova.

| medida | reabrir (12/09) | buscar 1 (00:29) | buscar 2 (09:29) |
|---|---|---|---|
| tempo total | 32,7 min | 23,2 min | **9,7 min** |
| executor / review / condução | 11,0 / 6,8 / 15,0 | 2,6 / 3,2 / 15,2 | 3,1 / 5,0 / **1,7** |
| textos da Arquiteta | 65 (31k) | 46k chars | 28 (13,8k) |
| reviews finais | 2 | 2 | 1 real (3,1 min) + 1 **síntese (24 s)** |
| ciclo de review (fim da última fase → conclusão) | — | 11,0 min | 0,7 min |
| custo | US$ 14,3 | US$ 5,7 | **US$ 3,57** (fases 2,62 + condução 0,95) |
| espera pelo Jean | 0 | 2,1 min | 0 |

**O que funcionou pela primeira vez:** nasceu em Sonnet; condução em 1,7 min; historiador escreveu as seções "o que aconteceu" de cada fase e a história; o review final achou a regex com caracteres combinantes literais (`[̀-ͯ]`, ilegível) e abriu a fase 4 como `corrige` simples; o executor da fase 4 (tentativa 1) leu errado o arquivo e disse "já está assim", a Arquiteta julgou `falhou` com evidência (`grep -c u0300 = 0`) e a tentativa 2 editou por bytes e passou — a trava de evidência funcionou contra um relato falso; o segundo review final foi síntese em 24 s; `consolidar`; boletim com `nits: 2 guardados`; `JUIZ.md` com nota 7,0 e críticas certas (viu que as 3 fases "já estavam prontas", contou o chatter); `atividade.json` com `criterios C1–C4` e `atende` na fase 2; o placar rodou pelo índice.

**Defeitos achados (rodada 4d):** (1) `fraseParaOJean` acima de 240 caracteres recusada pelo validador do SDK MCP com a mensagem crua em JSON (`too_big`), de novo — a recusa reparadora de `ferramentaEstrita.ts` só cobre `unrecognized_keys`; (2) a SPEC literal do `/exec-plan` (2.164 caracteres) estourou o limite de 1.500 de `registrar_atividade` seção SPEC e obrigou a Arquiteta a dividir em duas chamadas — a SPEC entregue pronta não devia ter limite, e os critérios estruturados (`documento.criterios`) já viajam e deviam ser gravados direto; (3) `observar_projeto` recusou `sed -n '1,15p;55,66p' README.md` e `grep -n "u0300\|\\u03" src/tarefas.js` — o `;` e o `\|` DENTRO de aspas foram lidos como encadeamento: o classificador precisa tirar o conteúdo entre aspas antes de procurar operadores; (4) `historiador-erro` e `juiz-erro` por `ENOENT` em `~/atividades/<slug>/` depois da pasta ter ido para `~/backlog/` — o marco da última fase e o arquivo temporário do juiz resolvem a pasta cedo demais; (5) o boletim não trouxe a linha `criterios` apesar de `atividade.json` ter os quatro e a fase 2 com `atende`; (6) o índice ficou com `estado: executando` para a atividade concluída (a projeção ignora o `atividade` com `resumo: null` da conclusão); (7) placar: "teste da fase 5 de 4" conta tentativas contra fases, e a síntese conta como segundo review final; (8) `marcar_fase` chamada duas vezes para a fase 2 ("não está em curso"); (9) a metodologia não diz o que fazer quando a fase já está pronta ao começar — as três foram marcadas ok como se entregues, e o boletim disse "3 aprovadas" sem "já existiam".

**Rodada 4d: feita (2026-09-14).** (1) `ferramentaEstrita.ts` planta mensagem reparadora em todo check de `.max()`/`.min()` e nos leafs (`invalid_type`, `invalid_value`) — o `finalizeIssue` do zod v4 lê a mensagem do CHECK, não do schema do campo; a de `fraseParaOJean` agora diz "312 caracteres; o limite é 240 — encurte só esse campo". (2) `Atividade.modo`; a SPEC de `/exec-spec`/`/exec-plan` aceita 6.000; `Atividade.criterios` gravado direto de `documento.criterios` na abertura, regex só como reserva. (3) `neutralizarConteudoEntreAspas()` só na classificação de `observar_projeto`; `risco.ts` intocado. (4) historiador e juiz resolvem a pasta de novo logo antes de cada escrita, depois do `await` do modelo — a pasta mudava durante a chamada. (5) `concluir_atividade` remontava o boletim e esquecia `criterios`. (6) o índice marca `concluida|cancelada` pelo `aviso` (também `cancelada`) ou pelo par `concluir_atividade`/`ferramenta-resultado ok`. (7) placar: teste por fase distinta; "review final N real + M síntese" (coluna `reviews.sintese`). (8) `marcar_fase` repetida com o mesmo resultado responde "já está ok, siga" e não dispara review de fundo de novo (`Fase.jaEstavaOk`). (9) `marcar_fase.ja_existia` → `Fase.origem 'ja-existia'`, boletim "N já existiam", frase no item 4. Testes: 13 suítes verdes; typecheck e build limpos. Metodologia viva: implantada com o ok do Jean (2026-09-14), backup `~/metodologia.md.bak-2026-09-14-d`, md5 `06464b6f…` = semente de `0fcb30e`; o diff é só a frase do item 4 (fase já pronta ao começar), nenhuma linha perdida. O código entra na VPS no próximo `npm run iniciar`.

## 11. A medição válida (2026-09-14 13:28–13:33, "renomear uma tarefa")

Primeira atividade com trabalho de verdade depois das rodadas 4 a 4d: `/exec-plan` com `docs/exemplos/PLAN-laboratorio-renomear.md`, três fases, código novo em quatro arquivos (commit `2436bff` no laboratorio, +133/−3).

| medida | reabrir (12/09, antes de tudo) | renomear (14/09) |
|---|---|---|
| tempo total | 32,7 min | **5,4 min** |
| fases do plano | 3 → 12 executadas | 3 → 3 (53 s, 63 s, 27 s) |
| executor / review / condução | 11,0 / 6,8 / 15,0 min | 2,1 / 1,4 / 1,9 min |
| reviews finais | 2 em Opus, vereditos de 5,8 mil caracteres | 1 real (3 achados, todos `[nit]`, guardados, sem fase nem pergunta) |
| reviews parciais | 0 | 2 em fundo (fases 1 e 2); o da 3 coberto pelo final |
| textos da Arquiteta | 65 (31 mil caracteres) | 19 (8,6 mil) |
| chamadas de ferramenta | 194 | 21, zero recusas |
| teste da fase | 0 | 3 de 3, `node testar.mjs` em 1,4 a 2,1 s |
| historiador | não existia | seções de fase, review e conclusão |
| critérios | não existiam | 4 de 4 cobertos, no boletim |
| espera pelo Jean | 0 | 0 |
| custo | US$ 14,3 | **US$ 2,61** (fases 2,23 + condução 0,38) |

Seis vezes mais rápido e cinco vezes e meia mais barato, com a mesma forma de trabalho (três fases, review final, história), e abaixo dos 10 a 15 minutos do Claude Code direto. A meta do G.25 (8 a 14 min) foi superada por baixo.

**Três defeitos vistos nesta rodada (4e):** (1) o juiz deu 0 em tudo, com a justificativa "zero ferramentas, estado executando" — ele leu a trajetória cedo demais, antes da cauda do `sessao.jsonl` e da conclusão gravada; precisa esperar a cauda ou ler o jsonl vivo da sessão, e o `atividade.json` já com `concluida`; (2) três custos que não batem: o boletim diz US$ 2,61 (fases 2,23 + condução 0,38), o `atividade.json` guarda `custoTotalUsd` 2,23 (só fases, a soma da A3 não chegou lá) e o índice soma 1,17 (só os `fase-fim`, sem os reviews) — uma conta só, em um lugar só, e os outros leem; (3) o placar marca ✗ em "tempo total 5,4 min (alvo 8–14)": o alvo é "até 14", não uma faixa. Observação sem defeito: a fase 3 (README) rodou em Sonnet porque a instrução cita `bin/tarefa.js` num exemplo de comando; a heurística do E9 viu um `.js` e não ofereceu Haiku.

**Rodada 4e: feita (2026-09-14, commit `9db6915`).** O juiz disparava no `ferramenta-inicio` de `concluir_atividade`, antes do handler gravar `concluida` e antes da cauda; agora `main()` o dispara depois de `acrescentarCaudaDaSessao()`, ele lê o jsonl vivo, espera o estado final (até 10 s) e não grava nota em trajetória vazia. Custo: `custoFasesUsd` (o que `somarCusto` soma, com migração do campo antigo), `custoTotalUsd` = fases + condução persistido de verdade, evento `custo-final` para o índice, placar confere a soma; o pulso do vigia lia o campo velho e foi ajustado. Alvo do tempo total "até 14". `arquivosCitados` ignora arquivos dentro de exemplos de comando entre crases (`node …`, `npm …`, `git …`, `grep …`): a fase do README agora resolve Haiku. Testes: 11 suítes verdes, `test:juiz` 22, `test:indice` 21, `test:modelo-por-fase` 17. **Ponte na VPS:** com o ok do Jean, copiei à mão o que o `npm run iniciar` copiaria (`ponte-arquiteta.mjs`, `ponte-trabalho.mjs`, `historiador.mjs`, `indice.mjs`, `juiz.mjs`, `vigia.mjs`, os bundles, `ambiente.mjs`, `cabine.mjs`, `conversa.mjs`, `package.json`, `claude-especialista.md`), backup em `~/mikoshi-ponte/backup-2026-09-14-a/`, `node --check` ok nos seis `.mjs`, md5 idêntico ao local em `ponte-arquiteta.mjs`, `arquiteta.bundle.mjs`, `juiz.mjs` e `indice.mjs`. A próxima atividade já roda com as rodadas 4 a 4e sem reabrir a Mikoshi.

## 12. O teste complexo (2026-09-14 21:23–21:29, "etiquetas nas tarefas") — cancelado na fase 4

Seis fases, sete critérios. Fases 1 a 3 (domínio, `src/tarefas.js`) passaram em 66, 45 e 28 s, com teste e evidência; dois reviews parciais rodaram em fundo; custo até ali US$ 2,39. A fase 4 (`formatar.js`) travou e a Arquiteta, depois de três tentativas recusadas, perguntou ao Jean, que mandou parar; ela cancelou. Tempo total 5,9 min, nada consolidado.

**A cadeia do travamento, pelo `sessao.jsonl`:** o executor da fase 4 leu `session.md` e `formatar.js`, e então **lançou um subagente** (`Agent`, "buscar etiquetasDe e seção de formatação em testar.mjs"), **agendou um despertar** (`ScheduleWakeup` de 20 min, depois cancelado) e chamou `ListAgents` — ferramentas do harness que um executor de fase não devia ter. Em seguida, três `Read` (de `testar.mjs` a partir da linha 225, e de `tarefas.js`) voltaram com a mensagem genérica do SDK "The user doesn't want to take this action right now. STOP…", que NÃO é a do envelope ("Fora do envelope desta sessão…") nem gerou `permissao-decidida`: o harness entrou num estado em que negava as chamadas do executor, provavelmente pelo subagente em fundo. O executor disse "Parei — o sistema indicou que a ação não deve prosseguir" e a fase terminou sem editar. A Arquiteta chamou `executar_fase 4` de novo três vezes e recebeu "a fase 4 já está em curso" (correto, mas a recusa não dizia que o caminho é `marcar_fase` falhou para abrir a tentativa 2). `executar_fases [2, 4]`, antes disso, tinha sido recusado por árvore suja (as fases 1 a 3 não estavam commitadas — por desenho o commit vem no fim, então o paralelo nunca é possível depois da fase 1). E `cancelar_atividade` foi recusada uma vez com o JSON cru do validador (`fraseParaOJean` acima de 240): a correção da 4d não chegou a esse caminho.

**Rodada 4f:** (1) executor e revisor recebem `disallowedTools` com as ferramentas de harness (`Agent`, `Task`, `ScheduleWakeup`, `ListAgents`, `SendMessage`, `Monitor`, `Cron*`, `Task*`, `Workflow`, `*PlanMode`, `AskUserQuestion`), como a Arquiteta já tem; toda negação que não venha do envelope vira evento `permissao-negada-pelo-sdk`; (2) `executar_fase` numa fase em curso responde com o caminho (`marcar_fase` falhou → tentativa nova) e, quando o relato do executor diz que ele foi barrado, o retorno já diagnostica; (3) validação de tamanho dentro do handler para os campos com teto, porque o validador do SDK ignora a mensagem plantada; (4) `executar_fases` com árvore suja diz "chame `consolidar` das fases ok antes", e a metodologia diz o mesmo; (5) contrato do executor: "você não tem subagente, agendamento nem outras sessões; ferramenta negada é para relatar e parar".

**Rodada 4f: feita (2026-09-14, commit `91d7920`).** `ponte/ferramentas-negadas.mjs` exporta `FERRAMENTAS_DE_HARNESS` (19 nomes) usada pela Arquiteta e agora também pelo executor e revisor (`disallowedTools` em `ponte-trabalho.mjs`); toda negação com o texto genérico do SDK vira `permissao-negada-pelo-sdk`. `Fase.emCursoDesde` e a recusa de `executar_fase` em fase em curso com o caminho (`marcar_fase` falhou → tentativa nova); `relatoBarradoPeloHarness()` antepõe o diagnóstico ao retorno. `validarTetos()` no topo dos handlers substitui `.max`/`.min` do zod nos campos com teto (`fraseParaOJean`, `resumo`, `decisoes`, `pergunta`, `instrucao`, `teste`, `motivo`, `evidencia`, `resultado`, `consolidacao`) — a mensagem chega em português, provado por teste contra o handler real. `executar_fases` com árvore suja manda `consolidar` antes; metodologia (item 4 e contrato do executor) com as duas frases. Suíte rápida 61/61, typecheck e build limpos. Ponte copiada à mão para a VPS (backup `~/mikoshi-ponte/backup-2026-09-14-b/`, inclusive o módulo novo). Metodologia viva: implantada com o ok do Jean (2026-09-14), backup `~/metodologia.md.bak-2026-09-14-e`, md5 `3cc24904…` = semente de `91d7920`; o diff é o parágrafo do paralelo reescrito e a frase nova do contrato do executor, nenhuma linha perdida.

## 13. O teste complexo, de novo (2026-09-14 21:59–22:12, "etiquetas nas tarefas", atividade `…-etiquetas-nas-tarefas-2`)

Mesmo PLAN do §12 (seis fases, sete critérios), rodado depois da rodada 4f. Fechou inteira: commit `158071d` no laboratório (5 arquivos, +291/−8), `node testar.mjs` verde, sete critérios cobertos no boletim, zero recusas de ferramenta, zero negações do SDK, executor sem sair dos trilhos (as ferramentas de harness negadas na 4f não apareceram). Juiz 6,9/10.

| medida | renomear (§11) | etiquetas-2 |
|---|---|---|
| tempo total | 5,4 min | **12,6 min** |
| fases | 3 → 3 | 6 → 7 (uma nascida do review final, regra do G.23) |
| duração das fases | 53 / 63 / 27 s | 60 / 29 / 20 / 49 / **144** / 35 s, e 119 s a fase 7 |
| executor / review / condução / espera | 2,1 / 1,4 / 1,9 / 0 min | 6,7 / 5,1 / **0,8** / 0 min |
| reviews finais | 1 real | 1 real (Opus, 2,5 min, um `[corrige]` + nota "C5 parcial") + 1 síntese (32 ms) |
| reviews parciais | 2 | 3 concluídos (fases 1–3), 3 "cobertos" pelo final (4–6), 1 iniciado na fase 7 |
| modelo por fase | Sonnet | Sonnet em 6, **Haiku na fase 6** (README) — a régua E9 mecânica funcionou |
| textos da Arquiteta | 19 (8,6 mil) | 38 (19,5 mil) |
| chamadas de ferramenta | 21 | 36 (10 `observar_projeto`, 7 `executar_fase`, 7 `marcar_fase`, 2 `revisar_mudanca`, 1 `consolidar`) |
| historiador | sim | 9 escritas |
| custo | US$ 2,61 | **US$ 4,48** (fases 3,70 + condução 0,78) |

A condução caiu para 0,8 min numa atividade de sete fases — era 15 min no reabrir. O tempo agora é o dos executores (6,7 min) e do review (5,1 min); a Arquiteta virou coordenação barata.

**O que não estava limpo na medição.** O laboratório começou esta atividade com a árvore SUJA: o cancelamento do §12 deixou as fases 1 a 3 (domínio inteiro de `src/tarefas.js` e os testes) no working tree. O executor da fase 1 leu tudo, viu que "as fases 1, 2 e 3 já estão implementadas" e não editou nada; os das fases 2 e 3 idem. A Arquiteta marcou as três como `ok` com o aviso no campo `achados`, sem usar `ja_existia` (existe no `marcar_fase` desde a 4d) e sem perguntar. Custou 1,8 min e US$ 0,45 para descobrir três vezes a mesma coisa. O trabalho real foi das fases 4 a 7 — então os 12,6 min são "seis fases, três delas já prontas". O juiz apontou isso na dimensão (e), 6,5: "a divergência foi relatada, mas nunca houve confirmação".

**Quatro defeitos no código, todos no revisor de fundo e no índice — nenhum no fluxo da Arquiteta:**

1. **A síntese disparou com o parcial da fase 7 ainda rodando.** `marcar_fase 7` às 01:11:06, `review-fundo fase 7 iniciado` no mesmo segundo, `revisar_mudanca final` às 01:11:10 — e a ferramenta respondeu em 32 ms com "toda fase desde o último review final já passou por um review PARCIAL concluído". Não passou: o parcial da 7 terminou às 01:12:51, um minuto depois da atividade concluída. Causa em `arquiteta.ts`: `podeSintetizarFinal` olha `resultadoDesdeUltimoFinal`, um Map que só recebe a fase quando o parcial dela TERMINA (ou é cancelado). A fase em andamento e as da fila não estão no Map, o mapa estava vazio depois do primeiro final, e `[].every(…)` é `true`. A decisão de sintetizar acontece na linha 3631, ANTES do `aguardarPendentes` da linha 3696 — que esperaria os 20 s e avisaria "parcial pendente". Consequência: o segundo final "confirmou" a correção do README e a asserção nova de C5 sem ninguém ter lido o diff da fase 7. O parcial que terminou depois gravou em `achados.jsonl` de uma atividade já concluída, e o custo dele ficou fora do `custo-final`.

2. **Linha sem marcador vira `[corrige]`.** `classificarGravidadeAchado` devolve `corrige` para qualquer linha "- " sem `[bloqueia]/[corrige]/[nit]`. O revisor da fase 2 escreveu quatro linhas de contexto ("Vi: …", "a ordem título→etiquetas bate…", "Não consegui verificar `bin/tarefa.js` porque não existe ainda") e o da fase 3 escreveu "- sem achados" — os cinco entraram em `achados.jsonl` como `corrige`. A síntese do item 1 entregou "**[corrige] (4)** — decida" à Arquiteta, e ela gastou uma volta confirmando à mão que `bin/tarefa.js` existe (é o `naoConfirmado` do boletim). Nada disso era achado.

3. **A síntese junta os achados de TODAS as fases, não só das fases desde o último final.** `agruparAchadosPorNivel(itensDeAchadosDeFundo(a.pasta))` lê o arquivo inteiro; o primeiro final (real) já tinha julgado os parciais das fases 1 a 3, e o segundo final os apresentou de novo. É por isso que a nota obsoleta "anterior à fase 5" reapareceu.

4. **O snapshot do diff é tirado quando o parcial COMEÇA, não quando a fase fecha.** `processarFase` roda `git diff HEAD` ao sair da fila serial; com parciais de 90–100 s e fases de 20–50 s, a fila atrasa e o "diff da fase 2" (tirado às 01:02:51) já continha o `formatar.js` da fase 4, e o "da fase 3" (01:04:30) a porta da fase 5 pela metade. O revisor da fase 2 revisou a fase 4 sem saber. Os rótulos de `fase-N.diff`/`review-N.md` estão errados quando a fila atrasa — e a fila SEMPRE atrasa, porque revisar demora mais que executar. Além disso o índice corrompe o custo depois de fechar: `custo-final` gravou condução 0,7814 às 01:11:56 e o `turno-fim` das 01:12:02 recalculou a coluna pela soma de `sessoes` (0,6996) — o placar imprimiu 0,6996 enquanto o boletim dizia 0,7814, e o `custoTotalUsd` do índice ficou 4,4788, que não é a soma das duas colunas.

**Dois pontos do juiz, para calibrar o juiz e não a Arquiteta:** (a) 7/10 por "fase 7 acrescentada sem aprovação" — a regra do G.23 (essencial e simples vira fase sozinha) está certa e o juiz não a conhece; (d) 5/10 por "acrescentar_fase com achados=0" — o review real tinha um `[corrige]` documentado; o resumo compacto que o juiz recebe não carrega os achados do review. As duas dimensões avaliaram com dado que faltava no prompt.

**Rodada 4g (proposta, para o Jean decidir):** (1) `podeSintetizarFinal` só decide DEPOIS de `aguardarPendentes`, e trata fase na fila ou em andamento como "não coberta" — sem parcial concluído para cada fase desde o último final, o final é real; (2) linha sem marcador vira `nota` (nova gravidade, não decide nada e não vai à Arquiteta), "sem achados" em qualquer forma não vira achado; o pedido ao revisor de fundo ganha a frase "linha sem marcador é descartada"; (3) a síntese filtra `achados.jsonl` pelas fases desde o último final; (4) o snapshot do diff sai no `aoFaseOk` (na hora do `marcar_fase`), gravado em `fase-N.diff` ali mesmo, e a fila só lê; (5) no índice, `turno-fim` não sobrescreve `custoConducaoUsd` depois de um `custo-final` (flag na linha da atividade); (6) `iniciar_atividade` avisa árvore suja em projeto sem branch base — "N arquivos modificados antes de começar" — para a Arquiteta decidir entre `consolidar` como resto da anterior, marcar `ja_existia`, ou perguntar, sem gastar três executores; (7) o prompt do juiz ganha a regra do G.23 e a contagem de achados por review no resumo compacto. Nenhum dos sete mexe na metodologia viva. Testes: `testar-review-fundo.mjs` ganha o caso "fase em andamento ⇒ sem síntese" e "linha sem marcador ⇒ nota"; `testar-indice.mjs` o caso "turno-fim depois de custo-final".

## 5. Status

- Medição feita em 2026-09-13, sem alteração de código. Pesquisa (§6) e desenho de duas trilhas (§7) no mesmo dia. Rodada 4 (§8) executada em 2026-09-14.
- 2026-09-14 (noite): etiquetas-2 (§13) fechou inteira em 12,6 min / US$ 4,48 depois da 4f — quatro defeitos no revisor de fundo/índice e a rodada 4g proposta, aguardando o ok do Jean.
