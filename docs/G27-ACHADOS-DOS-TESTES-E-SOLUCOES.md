# G.27 — Os achados dos dois testes de 2026-09-14 e as melhores soluções para cada um

**Pedido do Jean:** "gere uma lista com os pontos encontrados no teste, e pesquise na web as melhores soluções para cada".

**Os dois testes:** (1) laboratorio, `/exec-plan` "buscar tarefa pelo título", 00:29–00:52, medido pelo placar G.25 (§9 do G.25); (2) ctrle2, "ambiente da Vercel ao lado da versão", 00:30–00:52, primeira atividade de ponta a ponta até a produção com deploy autônomo (G.22), relatada pela sessão do G.22. Os dois rodaram com a mesma metodologia viva e o mesmo código da rodada 4.

Cada ponto abaixo diz onde apareceu, o que já foi feito, o que a pesquisa recomenda e a decisão proposta.

## 1. O ciclo de review domina o tempo

**Onde:** laboratorio, 19,6 dos 23,2 min entre o fim da fase 3 e a conclusão; ctrle2, 3 reviews finais e US$ 7,70 por uma linha na tela. O padrão: review final → achado → fase pequena → review final inteiro de novo.

**Feito na rodada 4b (em curso):** o segundo review final vira síntese dos parciais quando todas as fases desde o último final já têm review parcial concluído e a fila não tem achado grave; o final não espera parcial (cancela o da última fase, que ele cobre) e não espera mais que 20 s por nenhum.

**O que a pesquisa diz:** o estado da arte é o review *incremental*: uma passada completa e depois passadas por commit focadas só no que mudou, com um sintetizador deduplicando ([CodeRabbit, pipeline scout → lead → especialistas → sintetizador, em Critique](https://www.critique.sh/ai-code-review-guide); [Mastra, tools 2026](https://mastra.ai/articles/ai-code-review-tools)). A prática do Google é a régua para "quando parar": aprova-se quando o CL melhora a saúde do código, não quando está perfeito ([The Standard of Code Review](https://google.github.io/eng-practices/review/reviewer/standard.html)). E o laço infinito de nits é um problema conhecido, com o remédio de não bloquear por polimento ([The Infinite Loop of PR Nits](https://luismori.dev/article/infinite-loop-nit-comments-perfect-prs/)).

**Decisão proposta:** manter a síntese da 4b e acrescentar a régua de parada: depois de uma fase que nasceu de achado do review, não há terceiro review final; a atividade fecha com a síntese. Medir na próxima atividade: ciclo de review abaixo de 6 min.

## 2. O revisor escreve demais

**Onde:** laboratorio, vereditos finais de 5.772 e 5.885 caracteres, 84 s só de geração num deles.

**Feito na 4b:** teto no contrato do revisor (1.500 caracteres, achados em lista `arquivo:linha — o quê — por quê`, uma linha de "como olhei", uma de "não verifiquei") e a mesma frase no pedido que a ferramenta monta.

**O que a pesquisa diz:** pedir estrutura fixa por achado ("princípio violado, trecho, correção") melhora clareza e reduz verbosidade; revisores humanos preferiram "explica o problema em uma frase, diz a correção, mostra um exemplo" ([relato de experiência da Ericsson](https://arxiv.org/html/2507.19115v2)); prompts estruturados chegaram a 93% de acerto em review na Meta ([VentureBeat](https://venturebeat.com/orchestration/metas-new-structured-prompting-technique-makes-llms-significantly-better-at)); e a saída estruturada nativa (JSON com esquema) é o jeito de 2026 de garantir formato ([structured output 2026](https://dev.to/pockit_tools/llm-structured-output-in-2026-stop-parsing-json-with-regex-and-do-it-right-34pk)).

**Decisão proposta:** próximo passo depois do teto em texto: o veredito vira ferramenta (`entregar_veredito`) com esquema fixo por achado (`arquivo`, `linha`, `gravidade`, `oQue`, `porQue`, `correcao`), e a prosa deixa de existir. A fila de achados da 4c já lê esse formato.

## 3. Achado de review: o que vira fase sozinho e o que vai ao Jean

**Onde:** laboratorio, review 1 → 2 fases "essenciais e simples" automáticas; review 2 → 1 achado não essencial → pergunta ao Jean → 2,1 min de espera. ctrle2, "um detalhe de doc" → você escolheu "completar agora" → fase de uma linha → review inteiro.

**Feito:** G.23 (essencial e simples vira fase; o resto vai ao Jean numa pergunta só).

**O que a pesquisa diz:** a convenção `nit:` do Google marca o que é polimento opcional, e só `blocker:`/`issue:` podem segurar um merge; se só sobram nits, aprova-se ([o que é nit](https://www.augmentcode.com/guides/what-does-nit-mean-in-code-review); [nitpicks vs must-fix](https://www.propelcode.ai/blog/code-review-nitpicks-vs-must-fix-issues)). Para agentes: bloqueio humano só em correção, segurança e manutenibilidade de longo prazo; auth, cobrança, migração e dependência exigem dono ([safer defaults](https://www.kunalganglani.com/blog/code-review-automation-defaults)); um revisor de IA que deixa dez comentários de estilo ensina o humano a ignorar o review ([code review best practices 2026](https://codeant.ai/blogs/code-review-best-practices)).

**Decisão proposta:** três níveis no veredito, `bloqueia | corrige | nit`. `bloqueia` vira fase sozinho; `corrige` também, se simples; `nit` NUNCA vira fase nem pergunta na hora: vai para uma seção "polimento" do `REVIEW.md` e para o backlog da atividade, e o Jean vê no boletim ("3 nits guardados"). Isso remove a pergunta de 2,1 min e a fase de uma linha do ctrle2.

## 4. Atrito de permissão na revisão

**Onde:** ctrle2, 14 de 157 comandos do revisor negados: encadeados de leitura (`ls …; grep …`, `for …`) barrados pela régua "revisão só lê"; e dois falsos positivos do hook: um `grep` cujo padrão de busca continha `import\.meta\.env` tratado como "toca segredo", e `ls ../.IA` tratado como "fora da pasta".

**Feito:** nada ainda. Território do envelope e do hook, que a sessão do G.22 acabou de mexer.

**O que a pesquisa diz:** classificar por AST, não por regex no texto cru: parsers `tree-sitter-bash` expandem pipes, `;`, `&&`, laços e `$( )` numa lista plana de comandos-folha, e o comando composto é seguro se toda folha for de leitura ([opencode #20298](https://github.com/anomalyco/opencode/issues/20298); [wave-agent, julgamento estrutural de comandos compostos](https://github.com/netease-lcap/wave-agent/pull/2082)). Regex no texto cru é exatamente a fonte dos falsos positivos: um identificador dentro de um argumento ou de um heredoc vira "comando destrutivo" ([Astra #697](https://github.com/matrixorigin/Astra/pull/697)). Para caminhos, a régua é resolver com `realpath` e comparar com a raiz, não olhar `../` no texto. E o princípio de fundo: allowlist falha aberta, sandbox falha fechada — o envelope da VPS já é o sandbox, então a classificação pode ser mais permissiva com leitura ([PandaStack, sandbox de shell](https://www.pandastack.ai/blog/sandbox-ai-agent-shell-commands/)).

**Decisão proposta:** para a sessão do G.22, no `envelope.ts`: (a) parsear o comando com `tree-sitter-bash` (ou o `bash-parser` do npm, sem binário) e liberar o composto quando toda folha é livre ou de teste; (b) argumentos de `grep`/`rg` depois do padrão nunca contam como caminho nem como segredo; (c) `../` resolve por `realpath` contra a raiz do envelope.

## 5. O aviso de conclusão escondia a prova de produção

**Onde:** ctrle2, o bloco "Produção: PR #2 · merge … · Vercel READY" só no `historico.md`; o aviso cortava antes. Laboratorio: o placar acusou "falta boletim" porque o `sessao.jsonl` arquivado parava antes do aviso.

**Feito na 4b:** o boletim ganha a linha `producao`, que vai PRIMEIRO no texto do aviso; a cauda do `sessao.jsonl` é acrescentada no `processo-fim`.

**O que a pesquisa diz:** é o princípio BLUF (*bottom line up front*) e a pirâmide invertida: a conclusão primeiro, o detalhe depois, porque o corte sempre acontece no fim. Em agentes, o disclosure progressivo: nível 1 é o resultado e o que precisa de decisão; nível 2 é o rastro completo, um clique adiante ([Progressive Disclosure, UX Tigers](https://www.uxtigers.com/post/progressive-disclosure)).

**Decisão:** a 4b resolve. O boletim é o nível 1; "ver a história" é o nível 2.

## 6. O log não guarda o resultado das ferramentas

**Onde:** ctrle2, `concluir_atividade` chamada duas vezes com 7 s de intervalo e "o log não guardou a saída da primeira", então não dá para afirmar se a trava de produção recusou. Laboratorio (reabrir): o mesmo, três chamadas e nenhuma saída. O `sessao.jsonl` tem `ferramenta-inicio` com o input, mas não o resultado das ferramentas MCP.

**Feito:** nada.

**O que a pesquisa diz:** as convenções GenAI do OpenTelemetry (v1.42, junho de 2026, ainda experimentais) gravam cada chamada de ferramenta como span filho com entrada e saída; por padrão só metadados (nome, duração, tokens), e o conteúdo entra como *evento* do span, opt-in, para poder ser filtrado sem mexer no código ([OpenTelemetry, GenAI observability](https://opentelemetry.io/blog/2026/genai-observability/); [Greptime, MCP tools no OTel](https://greptime.com/blogs/2026-05-09-opentelemetry-genai-semantic-conventions)). "Resumo do agente é boa UX, mas péssima evidência para auditoria" ([Braintrust, agent observability 2026](https://www.braintrust.dev/articles/agent-observability-complete-guide-2026)).

**Decisão proposta:** evento `ferramenta-resultado { toolUseId, nome, ok, ms, resumo }` na ponte para toda ferramenta `mcp__arquiteta__*`, com `resumo` = as primeiras 300 caracteres do retorno (o retorno é texto dela para ela, não conversa do Jean), e `ok: false` quando começa com "Recusado"/"erro". É o que faltou para auditar a trava e as recusas de `concluir_atividade`.

## 7. Custo por sessão de executor em fase minúscula

**Onde:** laboratorio, 5 sessões de executor custaram US$ 4,93 (uma fase de README custou o mesmo que uma de código); ctrle2, US$ 7,70 no total por uma linha.

**Feito na rodada 4:** sessão reaproveitada entre fases dependentes; Sonnet na condução.

**O que a pesquisa diz:** roteamento por tamanho da tarefa: Haiku 4.5 para edições simples, navegação e doc, 3× mais barato que Sonnet, com leitura de cache a um décimo ([Augment, routing guide 2026](https://www.augmentcode.com/guides/ai-model-routing-guide)); o cache de prompt da Anthropic dura 5 min de inatividade e se renova a cada chamada, então sessões consecutivas com o mesmo prefixo pagam 10% da entrada ([Anthropic, prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)).

**Decisão proposta:** a Arquiteta já escolhe o modelo por fase (item 8 da metodologia) e escolheu Haiku para README no "reabrir"; falta a régua ser mecânica: fase que toca só `.md`/`.txt` ou cujo diff esperado é de uma linha roda em Haiku por padrão, e o prefixo do executor (contrato, `.IA`, SPEC) fica estável entre fases para o cache pegar.

## 8. Sobras no repositório depois do deploy

**Onde:** ctrle2, o clone ficou na branch da atividade; duas branches já mergeadas continuam no GitHub; uma sub-atividade registrada.

**Feito:** nada. Operação no GitHub, com ok do Jean.

**O que a pesquisa diz:** o GitHub apaga a branch de origem sozinho ao mergear, por configuração do repositório (`delete_branch_on_merge`, via `gh api repos/{owner}/{repo} --method PATCH --field delete_branch_on_merge=true`) ([GitHub Docs](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-the-automatic-deletion-of-branches)); `gh pr merge --delete-branch` falha dentro de worktree e o remédio é mergear e apagar a remota em dois passos ([cli/cli #13380](https://github.com/cli/cli/issues/13380)); `git worktree remove` não apaga a branch, é um passo à parte ([worktree cleanup](https://arbitlab.com/blog/git-worktree-cleanup)).

**Decisão proposta:** nos projetos com `deploy: "autonomo"`, ligar `delete_branch_on_merge` no repositório uma vez (com o ok do Jean), e a consolidação da Arquiteta terminar com `git checkout <base> && git pull` no clone e `git branch -d` da branch local. As duas branches remotas de hoje, ele apaga.

## 9. Caminhos que os testes não exercitaram

**Onde:** ctrle2, a herança de ambiente (ela declarou `ambiente: producao` sozinha) e uma recusa real da trava de produção. Laboratorio: nenhuma reprovação de gate, nenhuma pergunta pré-plano.

**Decisão proposta:** dois testes dirigidos, baratos: um `/exec-spec` no ctrle2 SEM `## Ambiente` (força a herança) e um `/exec-plan` no laboratorio com um teste final impossível de passar (força o "não confirmei" e a recusa de concluir). Não é pesquisa; é roteiro.

## 10. Três bugs meus, já na 4b

O historiador nunca disparou (comparação sem o prefixo `mcp__arquiteta__`), o `sessao.jsonl` arquivado sem a cauda, e o placar sem o caso "nasceu em Sonnet". Sem pesquisa; conserto.

## Resumo para decidir

| # | ponto | estado | decisão pedida |
|---|---|---|---|
| 1 | ciclo de review domina | 4b em curso | régua de parada: sem terceiro final |
| 2 | revisor escreve demais | 4b em curso | veredito por ferramenta com esquema |
| 3 | achado: fase, pergunta ou nit | G.23 feito | três níveis; nit nunca pergunta |
| 4 | atrito de permissão na revisão | aberto | sessão do G.22: AST, grep, realpath |
| 5 | aviso escondia produção | 4b em curso | — |
| 6 | log sem resultado de ferramenta | aberto | evento `ferramenta-resultado` |
| 7 | custo de sessão em fase minúscula | parcial | Haiku mecânico para doc |
| 8 | sobras no repositório | aberto | `delete_branch_on_merge` + checkout da base |
| 9 | caminhos não exercitados | aberto | dois testes dirigidos |
| 10 | bugs do historiador, cauda, placar | 4b em curso | — |
