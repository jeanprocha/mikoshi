# G.28 — O fluxo da Arquiteta visto por inteiro, e para onde ele pode ir

**Pedido do Jean (2026-09-14):** "faça uma geral em todo o fluxo da Arquiteta, a comunicação com a Mikoshi, o metodologia.md e as ferramentas que ela tem acesso; use como base para pesquisar na web formas de melhorar todo o fluxo; por hora não aplique, gere o documento com sugestões de evolução."

**Método.** Um inventário só leitura do código e da metodologia (atores, ferramentas, máquina de estados, canais, evals, números de forma), feito hoje, sobre a versão com a rodada 4 e a 4b em curso; e uma pesquisa em oito frentes: os padrões de agentes da Anthropic, o guia de escrever ferramentas, execução durável, tamanho de prompt e obediência a regras, evals de trajetória, os recursos do Agent SDK de 2026, spec-driven development e protocolos entre agentes. Nada foi aplicado.

## 1. O fluxo como é hoje, em uma página

**Os atores.** A Mikoshi (Windows) entrega um pedido por SSH a um script na VPS que abre a **Arquiteta** sob tmux: Opus até o gate do plano, Sonnet 5 depois, trocado em pleno voo por interrupção e retomada da mesma sessão. Ela conduz por ferramentas MCP próprias e abre processos filhos: o **executor** por fase (Sonnet por padrão, ferramentas embutidas do SDK sob o envelope e um hook `PreToolUse`), o **revisor** (mesma ponte, só leitura, Opus no final, Sonnet nos parciais de fundo), o **historiador** (Haiku, sem ferramentas, em segundo plano), e conta com o **vigia** (cron, sem modelo) para retomar sessão parada. A comunicação com o Jean é por arquivos sentinela (`.pergunta.json`, `.resposta.json`, `.recado.json`, `.interromper`, `.aviso.json` com outbox transacional) e por um JSONL de eventos que o Windows segue e o historiador relê.

**As ferramentas.** 30 declaradas: 16 de ciclo, 3 de leitura, e até 11 de integração liberadas pela ficha de acessos (Vercel e `publicar_branch`); GitHub e Railway entram como servidores MCP externos. `registrar_atividade` roteia pelo nome da seção; `executar_fase` roda o teste da fase; `marcar_fase` tem a trava "não aprova sem ter olhado"; `consolidar` commita sem executor; `perguntar_ao_jean` recusa duas perguntas numa e pergunta repetida.

**A máquina de estados.** `registrada → spec → aguardando-ok → executando → concluida | cancelada`, em `atividade.json`, com fases `pendente | em-curso | ok`, tentativas, custos de fase e condução, `perguntasRespondidas`, e arquivamento para `~/backlog` com o `sessao.jsonl`.

**A metodologia.** 41.616 caracteres; o contrato da arquiteta tem 30.036 e vai inteiro no system prompt de toda sessão, mais 8.943 do `claude-especialista.md`, mais o bloco do modo e a ficha de acessos: cerca de **40 mil caracteres, uns 11 mil tokens, antes da primeira palavra do pedido**. Nove itens, dois contratos menores para executor e revisor, seções situacionais reanexadas por gatilho.

**Os evals.** 11 casos reais na VPS (sessão de verdade, custam dinheiro), o bench, o placar G.25 do `validar:fluxo`, e uma dezena de testes secos por pedaço.

**Números que pesam.** `arquiteta.ts` 3.681 linhas; 24 eventos distintos; regras que só existem no texto (esforço proporcional, modelo por fase) e regras que só existem no código (a trava de observação, a pergunta única, a troca de modelo); o item 7 do contrato, a história, sem eval nenhum.

## 2. O que a pesquisa diz, tema a tema

**Workflow antes de agente.** A régua da Anthropic continua a de 2024 e foi reafirmada em 2026: cinco padrões de workflow (encadeamento, roteamento, paralelização, avaliador-otimizador, orquestrador-trabalhadores) e um único padrão de agente, onde o modelo decide o controle; "comece pelo mais simples e só adicione agente quando o workflow não bastar" ([Building Effective Agents](https://www.anthropic.com/engineering/building-effective-agents); [os seis padrões em 2026](https://dev.to/hiroki-kameyama/do-anthropics-six-agent-design-patterns-still-hold-up-in-2026-4b0b)). O ciclo de fase da Mikoshi (executar, testar, julgar, revisar, seguir) é previsível: é workflow, e hoje é o modelo quem o pilota passo a passo.

**Ferramentas como contrato.** O guia da Anthropic para escrever ferramentas: poucas, de alta alavancagem, com nomes em namespace e descrições que carregam a regra; a ferramenta é o contrato entre o sistema determinístico e o agente que erra ([Writing effective tools for agents](https://www.anthropic.com/engineering/writing-tools-for-agents)). Uma regra que mora na descrição da ferramenta é lida a cada chamada; uma regra no meio de 30 mil caracteres de contrato, não.

**Tamanho do prompt e obediência.** A adesão a instruções cai com o tamanho e a complexidade do contexto; o raciocínio começa a degradar por volta de 3 mil tokens de instrução, o que está "no meio" é o que mais se perde, e restrições do tipo "não faça" persistem enquanto as do tipo "faça sempre" decaem ao longo de contextos longos ([Omission Constraints Decay, 2026](https://arxiv.org/pdf/2604.20911); [The Compliance Gap](https://arxiv.org/pdf/2605.01771); [instruction adherence in agent config files](https://arxiv.org/pdf/2605.10039); [context engineering 2026](https://sourcegraph.com/blog/context-engineering)). Os 11 mil tokens de contrato explicam por que a metodologia precisou de tantas travas em código: o texto sozinho não segura.

**Execução durável.** Em 2026 o padrão para agentes de longa duração é checkpoint por passo, retomada sem repetir trabalho nem pagar tokens de novo, e humano-no-laço como "suspender e retomar", indistinguível por fora de uma recuperação de crash ([Temporal, the thread is the workflow](https://temporal.io/blog/manetu-the-thread-is-the-workflow); [Zylos, durable execution for agent runtimes](https://zylos.ai/research/2026-04-24-durable-execution-agent-runtimes/); [LangGraph persistence](https://www.inngest.com/blog/durable-execution-key-to-harnessing-ai-agents)). O Agent SDK trouxe `resume`, `fork` e `resume_at` por mensagem ([sessions](https://platform.claude.com/docs/en/agent-sdk/sessions); [resume_at](https://github.com/anthropics/claude-agent-sdk-python/issues/690)). O `atividade.json` mais o JSONL já são uma execução durável artesanal; o que falta é usar as primitivas do SDK em vez de reconstruir.

**Hooks e o harness.** O SDK expõe 33 eventos de ciclo de vida; os cinco de produção são `PreToolUse`, `PostToolUse`, `UserPromptSubmit`, `SessionStart` e `Stop`, e `Stop`/`SubagentStop` devolvem `additionalContext` para estender o turno ([hooks no Agent SDK](https://platform.claude.com/docs/en/agent-sdk/hooks); [playbook 2026](https://www.totalum.app/blog/claude-code-hooks-totalum)). A equipe da LangChain subiu do 30º ao 5º lugar no Terminal Bench sem trocar o modelo, só mexendo no harness ([harness engineering](https://www.faros.ai/blog/harness-engineering)).

**Evals de trajetória.** Três camadas: verificações determinísticas por passo (testes, lint, tipos, custo zero, ~70% das regressões), métricas de trajetória (a ferramenta certa, na ordem certa) e um juiz LLM com rubrica sobre amostras semanais, calibrado contra humanos; e um "SWE-bench interno" com uns 20 casos reais da própria história vale mais que qualquer ranking público ([Langfuse, agent evaluation](https://langfuse.com/resources/engineering/ai-agent-evaluation); [AgentLens, trajectory reviews](https://arxiv.org/pdf/2607.06624); [agent evals, Wolfe](https://cameronrwolfe.substack.com/p/agent-evals)).

**Spec-driven development.** A SPEC como artefato primário, tarefas ligadas a requisitos (o `tasks.md` do Kiro rastreia cada tarefa a um requisito), critérios em notação EARS ("quando X, o sistema deve Y") que força frase testável ([SDD em 2026](https://dev.to/krlz/spec-driven-development-in-2026-what-it-is-the-tooling-and-how-teams-actually-use-it-2fk2); [Spec Kit vs Kiro](https://codemyspec.com/blog/spec-kit-vs-kiro)). O padrão SPEC/PLAN da Mikoshi já é isso; falta a rastreabilidade fase → critério.

**Comunicação e sistema de registro.** A2A, MCP e filas resolvem transporte e contrato; a lição de 2026 é que o sistema de registro fica num banco, não no histórico de mensagens ([Oracle, agent communication matrix](https://blogs.oracle.com/developers/the-agent-communication-matrix-when-mcp-a2a-and-plain-rest-each-win)); e "o log é o agente": o evento é a verdade, tudo o mais é projeção ([The Log is the Agent](https://arxiv.org/pdf/2605.21997)). O JSONL da Mikoshi já é esse log; o que ele não tem é índice.

## 3. Sugestões de evolução, em ordem

### E1. A Arquiteta vira tratadora de exceções; o ciclo de fase vira código

**Hoje:** para cada fase, o modelo decide executar, lê o retorno, decide observar, julga, decide acrescentar, decide a próxima. São cinco a oito passos de condução por fase, e a metodologia gasta páginas dizendo como fazer o que é sempre igual.

**Sugestão:** o laço de fase passa para o harness (a ponte): executor → teste da fase pelo harness → passou? → snapshot do diff, review parcial em fundo, historiador, próxima fase, sem chamada ao modelo. A Arquiteta é chamada só nas exceções: teste falhou duas vezes, achado `bloqueia` na fila, pergunta do executor, fim das fases (síntese e conclusão). É o padrão orquestrador-trabalhadores com o orquestrador de verdade sendo código, e o modelo entrando como avaliador quando o mundo saiu do previsto. Continua sendo ela quem faz SPEC, plano, julgamentos difíceis e a conclusão.

**Ganho estimado:** a atividade "buscar" cairia de 23 para uns 8 minutos com o mesmo review; e o contrato encolhe, porque o "como conduzir" deixa de ser texto.
**Risco:** perder julgamento onde ele importava; por isso o gatilho de exceção precisa ser conservador no começo (qualquer teste vermelho, qualquer achado acima de `nit`).
**Medir:** passos de condução por fase (hoje 5 a 8), tempo entre fases, e os 11 evals continuando verdes.

### E2. Metodologia em camadas: um núcleo curto, o resto em ferramentas e seções por gatilho

**Hoje:** 40 mil caracteres antes do pedido, com regras que a pesquisa diz que decaem em contexto longo, e um histórico de travas em código criadas justamente porque o texto não segurou.

**Sugestão:** três camadas. (1) Um **núcleo** de até 8 mil caracteres com os invariantes que nunca mudam (o que é atividade, os cinco gestos, o que é dela e o que é do Jean, o tom). (2) As **regras operacionais** migram para onde são lidas na hora: a descrição e o esquema de cada ferramenta, com recusa reparadora; o que hoje é "escreva para máquina" vira o `max` do campo. (3) As **seções situacionais**, que já existem (homolog, gate-recusa, paralela, git-cego), passam a ser a regra, não a exceção: cada item do contrato ganha um gatilho e só entra quando o gatilho dispara. O `claude-especialista.md` deixa de ir para os três contratos e vai só para o executor, onde é usado.

**Ganho:** menos tokens por passo (mais rápido e mais barato em toda chamada), e obediência maior às regras que ficaram. **Medir:** tamanho do prompt por sessão e a taxa de recusa de ferramentas por atividade (recusa é regra desobedecida).

### E3. Menos ferramentas, com esquema, e o veredito como ferramenta

**Hoje:** 30 ferramentas; `registrar_atividade` decide o destino pelo nome da seção ("review", "achado", "spec", texto livre); `marcar_fase` e `registrar_evidencia` separadas; `executar_fase` e `executar_fases`; o veredito do revisor é prosa que uma heurística tenta parsear.

**Sugestão, pelo guia da Anthropic:** consolidar em ferramentas de alta alavancagem com esquema: `julgar_fase({ numero, passou, evidencia: { comando, codigo, resumo }, achados: [...] })` no lugar de `marcar_fase` + `registrar_evidencia`; `registrar_decisao({ tema, decisao, motivo })` e `registrar_historia(...)` no lugar do roteamento por nome de seção; `executar_fase({ numeros: [...] })` unificada; e `entregar_veredito({ achados: [{ arquivo, linha, gravidade: 'bloqueia'|'corrige'|'nit', oQue, porQue, correcao }], comoOlhei, naoVerifiquei })` para o revisor, que é o que o G.27 já pediu. Nomes com namespace (`atividade.*`, `fase.*`, `review.*`, `git.*`, `vercel.*`).

**Ganho:** a regra vive no esquema; o parser heurístico de achados some; a fila de achados e o boletim leem dados, não texto. **Risco:** migração das ferramentas quebra os evals existentes; fazer com os evals rodando antes e depois.

### E4. Retomar e bifurcar pela sessão, não por processo novo

**Hoje:** a troca de modelo já usa `resume` na mesma sessão; uma fase que falha abre um executor novo do zero; a recuperação do vigia relança a Arquiteta e ela relê a pasta.

**Sugestão:** usar `fork` e `resume_at` do SDK: a segunda tentativa de uma fase nasce de um fork da sessão do executor no ponto antes do erro, com a mensagem de falha anexada, em vez de uma sessão nova que relê tudo; a Arquiteta, ao ser retomada pelo vigia, retoma a própria sessão em vez de renascer e reler. A "perna" da troca de modelo vira a primitiva geral de retomada, para crash e para humano-no-laço, como a literatura de execução durável manda.

**Ganho:** tentativas mais baratas e mais coerentes (o executor lembra o que tentou). **Medir:** custo e tempo da segunda tentativa versus a primeira.

### E5. SPEC com critérios testáveis e rastreabilidade fase → critério

**Hoje:** a SPEC tem "Como saber que ficou certo" em prosa; o plano tem fases com teste; nada liga uma fase a um critério; o review final revisa o diff, não a cobertura do que foi prometido.

**Sugestão:** os critérios de aceite em forma EARS ("quando X, o sistema deve Y", um por linha, numerados); cada fase declara `atende: [C1, C3]`; `definir_fases` recusa critério sem fase e fase sem critério; o review final e o boletim reportam "critérios cobertos N de M" e o teste final vira a lista dos critérios com o resultado de cada um. O padrão SPEC/PLAN e a skill nos três hosts ganham isso.

**Ganho:** a deriva do plano fica visível como "critério sem fase" em vez de "fases a mais"; a conclusão passa a ser "entreguei o que prometi", não "o diff está bom". **Custo:** pequeno, é formato.

### E6. Evals a partir das sessões reais, com um juiz em segundo plano

**Hoje:** 11 evals reais, caros, rodados à mão; o placar G.25 mede forma; a história não tem eval; cada atividade real arquiva o `sessao.jsonl` e ninguém o reaproveita.

**Sugestão, pelas três camadas da pesquisa:** (1) o placar G.25 como camada determinística, rodado automaticamente ao arquivar a atividade e gravado em `atividade.json` (`placar`); (2) um **juiz de trajetória** em Sonnet, rubrica fixa (seguiu o contrato? julgou com evidência? falou só quando o mundo mudou? a história é honesta?), rodando na trilha de fundo sobre cada sessão arquivada, com nota e três linhas, também em `atividade.json`; (3) um **SWE-bench interno**: as atividades reais do laboratorio e do ctrle2 viram casos de replay (mesmo pedido, mesmo commit de partida) para comparar versões da metodologia por número, não por impressão. As 11 evals continuam para regressão do método.

**Ganho:** cada atividade real vira medição de graça; mudança na metodologia passa a ter antes e depois. **Medir:** correlação do juiz com o seu veredito nas primeiras 20 atividades.

### E7. Hooks do SDK no lugar de código dentro das ferramentas

**Hoje:** o teste da fase roda dentro de `executar_fase`; a contagem de observações vive na ferramenta; a trava "não conclui com fase aberta" está no handler; o recado é anexado ao resultado da próxima ferramenta pela ponte.

**Sugestão:** mover o que é ciclo de vida para hooks: `PostToolUse` em `Edit`/`Write` do executor roda lint e teste e devolve o resultado como contexto; `Stop` do executor anexa o teste da fase; `SubagentStop`/fim de sessão do revisor entrega o veredito estruturado; `UserPromptSubmit` da Arquiteta injeta o recado e o estado. É onde a LangChain achou 25 posições de benchmark.

**Ganho:** menos código dentro das ferramentas, comportamento determinístico e testável fora do modelo. **Risco:** o executor fica mais "falante" com contexto de hook; medir tokens por fase.

### E8. Um índice consultável sobre o log, mantendo o JSONL como verdade

**Hoje:** perguntas abertas, custos, fases e placares são lidos relendo arquivos (JSONL, `atividade.json`, `.pergunta.json`) por SSH; o placar reconstrói tudo a cada rodada.

**Sugestão:** o JSONL continua a fonte de verdade ("o log é o agente"); a ponte projeta os eventos num SQLite pequeno na VPS (`~/mikoshi-ponte/indice.db`: atividades, fases, perguntas, custos, placares), e o Windows consulta o índice em vez de reler. A vitrine, o card FASES, o Telegram e o placar passam a ler o mesmo lugar.

**Ganho:** consultas instantâneas, menos SSH, e a base para o E6. **Custo:** um módulo de projeção e uma migração inicial.

### E9. Modelo por fase mecânico, e Haiku onde a fase é texto

**Hoje:** a régua do item 8 é texto; a Arquiteta escolheu Haiku para README uma vez e Sonnet nas outras; uma fase de doc custou o mesmo que uma de código.

**Sugestão:** a régua vira função: fase que só toca `.md`/`.txt`, ou cuja instrução tem menos de 400 caracteres e um único arquivo, roda em Haiku 4.5 por padrão; segunda tentativa sobe um degrau; o prefixo do executor (contrato, `.IA`, SPEC) fica estável entre fases para o cache pegar. A Arquiteta pode subir, nunca descer.

**Ganho:** custo por fase pequena cai 3 a 5 vezes. **Medir:** custo médio de fase por tipo.

### E10. Observabilidade com nomes convencionados e resultado de ferramenta

**Hoje:** 24 eventos com nomes próprios, sem o resultado das ferramentas (G.27 §6).

**Sugestão:** adotar as convenções GenAI do OpenTelemetry nos nomes dos campos (`gen_ai.tool.name`, `gen_ai.usage.*`) sem trocar o transporte, e o evento `ferramenta-resultado` com resumo e `ok`, opt-in para conteúdo como a convenção manda. Prepara o dia em que o log for lido por outra ferramenta.

## 4. Como sequenciar

**Onda 1, sem mudar o contrato:** E10 (resultado de ferramenta), E9 (modelo mecânico), E5 (critérios EARS no padrão e no parser), E8 (índice). Baixo risco, medição imediata.

**Onda 2, o núcleo:** E3 (ferramentas com esquema, veredito estruturado) e E2 (metodologia em camadas) juntas, porque uma alimenta a outra: cada regra que sai do texto entra num esquema. Com os 11 evals como rede.

**Onda 3, o salto:** E1 (ciclo de fase no harness) apoiado em E7 (hooks) e E4 (fork/resume). É a mudança que leva a atividade típica para menos de 10 minutos sem perder o review, e é a que precisa de mais cuidado.

**E6 atravessa as três ondas:** o juiz de trajetória e o replay são o que dizem se cada onda melhorou ou piorou.

**Decisões que são do Jean antes de começar:** (1) aceita a Arquiteta virar tratadora de exceções, com o laço de fase em código? É a mudança de identidade do sistema. (2) O núcleo da metodologia em 8 mil caracteres: quem escreve, ele ou eu, e ele revisa? (3) Critérios EARS numerados na SPEC valem como o novo padrão do `/exec-spec`? (4) O juiz de trajetória custa uma chamada Sonnet por atividade; aceita?

## 6. Execução (2026-09-14, "vamos atacar os pontos de evolução")

Decisões assumidas pelas recomendações: (1) a Arquiteta vira tratadora de exceções na onda 3, depois de o Jean testar a onda 2; (2) o núcleo da metodologia é escrito por mim e revisado por ele; (3) critérios numerados e testáveis viram o padrão do `/exec-spec` e da skill; (4) o juiz de trajetória em Sonnet roda por atividade, em segundo plano. E10 já entrou na rodada 4c (`ferramenta-resultado`). A VPS tem Node 22.23 com `node:sqlite` disponível (experimental), então o índice do E8 usa o módulo nativo, sem dependência.

| Onda | Agente | Pontos | Território |
|---|---|---|---|
| 1 | A | E5 (critérios testáveis e rastreabilidade), E9 (modelo por fase mecânico) | `src/main/documentosAprovados.ts`, `src/main/arquiteta.ts`, `src/main/atividades.ts`, `docs/PADRAO-SPEC-E-PLAN.md`, `ponte/metodologia.md` (itens 2 e 8), skill nos três hosts, testes |
| 1 | B | E8 (índice consultável), E6 (juiz de trajetória em segundo plano) | `ponte/indice.mjs` (novo), `ponte/juiz.mjs` (novo), `ponte/ponte-arquiteta.mjs`, `scripts/validar-fluxo.mjs` (leitura do índice), testes |
**Onda 1: feita (2026-09-14, commits `4b12264`, `cac6c16`, `664aa71`).** E5: padrão com `C1: quando X, Y` e `atende` por fase, parser com as faltas novas (critério sem fase, fase citando critério inexistente, PLAN sem `atende`), `Atividade.criterios`/`Fase.atende`, `definir_fases`/`acrescentar_fase` validando, boletim `criterios: "N de M"`, review final julgando por critério, skill nos três hosts (`b044fb35…`), exemplos no formato novo. E9: `modeloSugeridoParaFase` (Haiku para texto ou fase curta de um arquivo, Sonnet no resto, degrau acima na segunda tentativa) e `resolverModeloDaFase` (só sobe), 14 casos. E8: `ponte/indice.mjs` com `node:sqlite` (sete tabelas, idempotente, CLI `reprojetar`/`consultar` com cinco consultas, placar pelo índice em `validar:fluxo`), ligado em `enviar()` da ponte. E6: `ponte/juiz.mjs` em Sonnet, seis dimensões, `JUIZ.md` e `atividade.json.juiz`, sem texto do Jean no prompt (canário testado), disparado na conclusão com teto de 90 s. Metodologia viva: implantada com o ok do Jean, backup `~/metodologia.md.bak-2026-09-14-c`, md5 `99b86114…` = semente de `664aa71`; diff de sete parágrafos reescritos nos itens 2, 5 e 8, nenhuma linha perdida. O código entra na VPS no próximo `npm run iniciar`. Rascunho do núcleo (E2) entregue ao Jean em `docs/METODOLOGIA-NUCLEO-RASCUNHO.md` (4.730 caracteres).

| 2 | depois da revisão do núcleo pelo Jean | E3 (ferramentas com esquema, veredito por ferramenta), E2 (metodologia em camadas) | `arquiteta.ts`, `metodologia.md`, ponte, evals |
| 3 | depois do teste do Jean | E1 (ciclo de fase no harness), E7 (hooks), E4 (fork e retomada) | ponte, `arquiteta.ts`, `ponte-trabalho.mjs` |

## 5. Fontes

- Anthropic, Building Effective Agents: https://www.anthropic.com/engineering/building-effective-agents
- Anthropic, Writing effective tools for agents: https://www.anthropic.com/engineering/writing-tools-for-agents
- Os seis padrões em 2026: https://dev.to/hiroki-kameyama/do-anthropics-six-agent-design-patterns-still-hold-up-in-2026-4b0b
- Omission Constraints Decay While Commission Constraints Persist (2026): https://arxiv.org/pdf/2604.20911
- The Compliance Gap (2026): https://arxiv.org/pdf/2605.01771
- Instruction Adherence in Coding Agent Configuration Files (2026): https://arxiv.org/pdf/2605.10039
- Sourcegraph, Context Engineering (2026): https://sourcegraph.com/blog/context-engineering
- Temporal, The thread is the Workflow: https://temporal.io/blog/manetu-the-thread-is-the-workflow
- Zylos, Durable Execution for AI Agent Runtimes (2026): https://zylos.ai/research/2026-04-24-durable-execution-agent-runtimes/
- Inngest, Durable Execution for AI agents: https://www.inngest.com/blog/durable-execution-key-to-harnessing-ai-agents
- Claude Agent SDK, sessions: https://platform.claude.com/docs/en/agent-sdk/sessions
- Claude Agent SDK, hooks: https://platform.claude.com/docs/en/agent-sdk/hooks
- resume_at (claude-agent-sdk-python #690): https://github.com/anthropics/claude-agent-sdk-python/issues/690
- Faros, Harness Engineering: https://www.faros.ai/blog/harness-engineering
- Langfuse, AI agent evaluation: https://langfuse.com/resources/engineering/ai-agent-evaluation
- AgentLens, trajectory reviews (2026): https://arxiv.org/pdf/2607.06624
- Cameron Wolfe, Agent Evaluation: https://cameronrwolfe.substack.com/p/agent-evals
- Spec-Driven Development in 2026: https://dev.to/krlz/spec-driven-development-in-2026-what-it-is-the-tooling-and-how-teams-actually-use-it-2fk2
- Spec Kit vs Kiro: https://codemyspec.com/blog/spec-kit-vs-kiro
- Oracle, The Agent Communication Matrix: https://blogs.oracle.com/developers/the-agent-communication-matrix-when-mcp-a2a-and-plain-rest-each-win
- The Log is the Agent (2026): https://arxiv.org/pdf/2605.21997
- OpenTelemetry, GenAI observability (2026): https://opentelemetry.io/blog/2026/genai-observability/
