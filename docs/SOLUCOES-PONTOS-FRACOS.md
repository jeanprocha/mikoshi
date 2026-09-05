# As soluções, item a item — pesquisa e desenho

> Companheiro de [`PONTOS-FRACOS-ARQUITETA.md`](PONTOS-FRACOS-ARQUITETA.md). Para cada ponto: o que a literatura recomenda (com a fonte), o desenho que sai dali, e o estado. Método pedido pelo Jean em 2026-09-05: **uma busca por item, referência de confiança, solução derivada da pesquisa, implementação por subagente, teste só ao final.**
>
> O que a pesquisa mudou em relação ao meu palpite está marcado com **⇄**.

---

## 1 · A memória não tem cópia — `implementando`

**A pesquisa.** **3-2-1-1-0** é a arquitetura mínima citada por CISA (#StopRansomware) e NIST SP 800-209: 3 cópias, 2 mídias, 1 offsite, 1 imutável, **0 erros em teste de restauração**. *"Backup não testado é estatisticamente não confiável"* — o teste de restauração é parte do backup, não um extra. Snapshot do provedor **não conta como offsite** (mesma infraestrutura). Para a ferramenta: restic é o padrão para encriptado/dedup remoto, borg para repo SSH próprio; **git é controle de versão, não ferramenta de backup**.

**⇄ O que mudou.** Eu tinha proposto "um `git init` em `~/`". A pesquisa separa dois problemas que eu tinha juntado: **histórico de edição** do contrato vivo (git faz melhor que qualquer coisa) e **sobreviver à perda do disco** (offsite). São ferramentas diferentes para perguntas diferentes. Para 808 KB de texto nosso, dedup é irrelevante — o que falta mesmo é a segunda cópia estar noutro lugar.

**A solução.** Repo bare em `~/.memoria.git` com work-tree `$HOME`, e o script só adiciona **quatro caminhos explícitos** (`atividades`, `backlog`, `metodologia.md`, `claude-especialista.md`) — nunca `git add -A`, o que dispensa `.gitignore` e elimina o risco de varrer chaves ou `node_modules`. Cron a cada 15 min salva e empurra. Um subcomando `verificar` **clona e confere byte-a-byte** contra o vivo, que é o "0" do 3-2-1-1-0. O destino remoto fica num arquivo de configuração: onde a história de trabalho do Jean mora é decisão dele.

Fontes: [Druva](https://www.druva.com/learning-center/glossary/3-2-1-backup-rule) · [Atenea Systems](https://ateneasystems.es/en/blog/linux-server-backups-2026/) · [selfhosting.sh](https://selfhosting.sh/compare/restic-vs-borgbackup/)

---

## 2 · Nada avisa quando a atividade termina — `desenhado`

**A pesquisa.** O padrão é o **transactional outbox**: *"o agente escreve a intenção durável e o estado local numa transação, e um despachante separado publica. Se o processo cai, o registro do outbox permanece e pode ser completado exatamente uma vez."* E o padrão de entrega para humano ausente é literalmente o que já fazemos com a pergunta: *"quando um agente escreve um arquivo numa pasta de revisão, isso dispara uma notificação"*.

**A solução.** Um aviso durável escrito **junto com** a conclusão (não por um observador depois), no mesmo trilho que a pergunta já usa — `perguntar` emite evento *e* grava arquivo; `avisar` faz igual. O `reconectarTudo` já drena perguntas pendentes ao reabrir o app; o aviso entra ali do lado. Entrega ao menos uma vez, apagado só depois de entregue.

Fontes: [Wolverine — Transactional Inbox/Outbox](https://wolverinefx.net/guide/durability/) · [Redis/DEV — outbox para agentes](https://dev.to/redis/building-reliable-agents-with-the-transactional-outbox-pattern-and-redis-streams-45e6) · [Permit.io — HITL](https://www.permit.io/blog/human-in-the-loop-for-ai-agents-best-practices-frameworks-use-cases-and-demo)

---

## 3 · A deriva do plano é sistemática — `desenhado`

**A pesquisa.** "Agent drift" é fenômeno nomeado, com seis mecanismos — um deles é **plan decay**. O diagnóstico bate com o nosso caso ao pé da letra: *"agentes sem checkpoints explícitos de replanejamento seguem um plano errado com confiança, porque cada passo é individualmente válido segundo o plano"*. E a recomendação **não é mais um gate**: *"trate o plano como estado mutável que precisa ser reavaliado em checkpoints, não como uma lista de instruções a executar. Sistemas mais robustos separam o plano do log de execução e o revisam por agenda, o que torna o decaimento do plano visível em vez de silencioso."* O campo também diz que a mudança é para **controle contínuo, não aprovações cerimoniais**.

**⇄ O que mudou.** Eu tinha proposto "visibilidade da deriva" — e já implementamos isso (o número aparece no pulso, na conclusão e no perfil). A pesquisa diz que visibilidade é metade: falta o **checkpoint de reavaliação**. Ver o número não faz ninguém reler o plano.

**A solução.** Quando as fases acrescentadas passarem do que foi aprovado, `acrescentar_fase` para de simplesmente anexar e devolve um **checkpoint de replanejamento**: ela tem de declarar se o objetivo da SPEC ainda se sustenta, e avisar o Jean pelo canal que já existe. Não bloqueia — o item 4 do contrato continua mandando acrescentar. Torna a revisão obrigatória em vez de opcional.

Fontes: [Wire — Agent drift](https://usewire.io/blog/agent-drift-why-long-running-ai-agents-lose-the-plot/) · [arXiv 2602.16844 — Overseeing Agents Without Constant Oversight](https://arxiv.org/pdf/2602.16844) · [Strata — HITL 2026](https://www.strata.io/blog/agentic-identity/practicing-the-human-in-the-loop/)

---

## 4 · O Jean não tem como falar com uma atividade em curso — `desenhado`

**A pesquisa.** O campo separa duas semânticas que eu tinha como uma: **steering** é entregue *no meio do turno*, num limite de passo — *"pare com essa abordagem, tente X"*; **follow-up** é entregue *depois* que ele termina — *"quando acabar, faça também Y"*. A implementação recomendada é fila drenada em **limites de iteração**, sem interrupção dura: *"a entrada de steering é entregue no próximo limite de passo dentro do turno corrente, sem hard interrupt"*.

**A solução.** Um `<chave>.recado.json` escrito pelo app, drenado no **limite de ferramenta** — o ponto de passo natural da nossa arquitetura. O recado é anexado ao resultado da próxima ferramenta que ela chamar, então chega sem interromper nada e sem gastar turno. É o mesmo mecanismo dos sentinelas que já existem (`.interromper`, `.resposta.json`), com semântica de steering em vez de resposta.

Fontes: [claude-code#30492 — real-time steering](https://github.com/anthropics/claude-code/issues/30492) · [pydantic-ai-harness#89 — steering & follow-up](https://github.com/pydantic/pydantic-ai-harness/issues/89) · [Kiro — queue steering](https://kiro.dev/docs/cli/chat/queue-steering/)

---

## 5 · Sessão viva e lenta não tem freio nem aviso — `desenhado`

**A pesquisa.** Três coisas distintas que eu tratava como uma: **heartbeat** (está vivo), **liveness** (está progredindo) e **timeout** (a tarefa toda passou do tempo). *"Um agente consultando uma API pesada pode levar 8 minutos legitimamente; heartbeats dizem que ele está vivo e trabalhando, timeouts dizem se a tarefa foi longe demais — use os dois juntos."* E o ponto que nos pega: *"um deadlock congela a lógica enquanto o processo continua rodando, então uma checagem de liveness precisa verificar que as threads críticas estão fazendo PROGRESSO, não só que o processo está vivo."*

**⇄ O que mudou.** O pulso que construímos é um **heartbeat**, e eu estava tratando como se resolvesse liveness. Ele reporta alegremente o mesmo estado a cada 5 minutos: uma atividade travada há uma hora produz doze pulsos idênticos e nenhum alarme.

**A solução.** O vigia já calcula uma impressão digital do estado da atividade (usa para contar retomadas sem efeito). Para sessão **viva**, ele passa a comparar a impressão entre tiques: mesma impressão por N tiques = viva sem progresso, e isso vira aviso pelo canal do item 2. **Avisar, nunca matar** — matar continua sendo decisão do Jean.

Fontes: [OneUptime — liveness probes e deadlocks](https://oneuptime.com/blog/post/2026-02-09-liveness-probes-detect-deadlocks/view) · [AgentCenter — detectar agente travado](https://www.agentcenter.cloud/blogs/how-to-detect-agent-stuck-or-looping) · [MindStudio — heartbeat pattern](https://www.mindstudio.ai/blog/heartbeat-pattern-ai-agent-systems)

---

## 6 · A evidência por veredito cai conforme a atividade cresce — `desenhado`

**A pesquisa.** *"Mesmo uma taxa de erro pequena por passo se acumula ao longo de passos dependentes, levando agentes de desempenho confiável em tarefas curtas a falha quase sistemática em horizontes longos."* A defesa recomendada é supervisão **densa, passo a passo**: Process Reward Models e verificação **estilo checklist por subobjetivo** (Web-Shepherd) para monitorar a trajetória e reduzir propagação de erro.

**A solução.** O checklist já existe — é o campo `teste` de cada fase, obrigatório desde a 8.1b. O que falta é a trava: `marcar_fase` aceita um veredito sem exigir que a evidência se relacione com o `teste` declarado. Agora que os eventos têm carimbo de tempo (§6.12.1), dá para verificar **mecanicamente** que houve `observar_projeto` entre o início daquela fase e o veredito dela — e recusar o veredito que não teve. Trava, não pedido.

Fontes: [arXiv 2604.11978 — The Long-Horizon Task Mirage](https://arxiv.org/pdf/2604.11978) · [arXiv 2603.29231 — Beyond pass@1](https://arxiv.org/pdf/2603.29231) · [Confident AI](https://www.confident-ai.com/blog/llm-agent-evaluation-complete-guide)

---

## 12 · O "pedido original" do gate não é o original — `desenhado`

**A pesquisa.** O problema tem nome — **the provenance paradox** em roteamento multiagente. A recomendação: abordagens **extrativas** *"preservam os tokens originais verbatim — sem paráfrase, sem conteúdo alucinado"*, ao contrário de compressão neural que introduz artefatos de reescrita abstrativa. E sobre hand-off: *"a maioria dos frameworks passa históricos completos ou resumos, e as duas coisas perdem informação crítica"*.

**A solução.** A garantia furou uma camada acima de onde foi construída: a ponte gruda fielmente o que recebeu, mas quem parafraseou foi a Mikoshi local (Haiku) ao chamar `entregar_a_arquiteta`. O conserto é extrativo: a mensagem do Jean viaja **verbatim, num campo próprio**, que nenhum modelo escreve — o app anexa a última mensagem dele ao `pedido.json` sem passar pelo roteador.

Fontes: [arXiv 2603.18043 — The Provenance Paradox](https://arxiv.org/pdf/2603.18043) · [arXiv 2603.12646 — extrativo preserva verbatim](https://arxiv.org/html/2603.12646v1)

---

## 15 · Papercuts do envelope — `implementando`

**A pesquisa.** Casar substring/prefixo na string crua é **classe de defeito conhecida**: *"allowlisting por prefixo é casamento de string, não política comportamental: substituição de comando, pipe e redirecionamento ficam todos fora do alcance dele"* e *"a checagem nunca lê além do primeiro token"* — foi assim que saiu um RCE de allowlist no Codex CLI. Para deleção, o padrão é classificação em três níveis **Allow / Trash / Block**, com o destrutivo indo para lixeira recuperável.

**⇄ O que mudou.** Eu listei os três estacionamentos como papercuts — chateação. A pesquisa mostra que é o mesmo desenho que produz **falso negativo** em quem confia nele: erramos para o lado seguro por sorte, não por construção.

**A solução.** Tokenizar antes de aplicar regra: quebrar em segmentos por `|`, `&&`, `||`, `;`, separar nome do comando dos argumentos respeitando aspas, e tratar redirecionamento como **estrutura, não caminho**. Isso conserta os três falsos positivos reais (`2>/dev/null`, `crontab -l`, `git check-ignore`) sem afrouxar nada — e os casos de teste novos provam as duas direções. O `rm` passa a cair na ação `liberar-com-copia` que já existe, que é a lixeira do padrão Allow/Trash/Block.

Fontes: [Pillar Security — GitPwned: Allowlist to RCE](https://www.pillar.security/blog/gitpwned-allowlist-to-rce) · [CrabTalk — sandboxing além de Docker e WASM](https://crabtalk.ai/blog/agent-sandbox-permissions) · [Safe RM](https://mcpmarket.com/tools/skills/safe-rm-protected-file-deletion)

---

## 17 · MCP encunhado sem explicação — `desenhado`

**A pesquisa.** A causa é conhecida e tem nome: **deadlock de buffer de pipe**. *"Escrever mais que o buffer de um pipe no stdin sem ao mesmo tempo ler stdout e stderr pode causar deadlock."* Casos reais documentados: servidor MCP stdio trava indefinidamente quando a resposta passa de ~8 KB, com o processo vivo e permanentemente bloqueado dentro do `write()` no stdout. *"Ler continuamente dos pipes de stdio e stderr é necessário para não travar o subprocesso."*

**⇄ O que mudou.** A hipótese que tratamos (stderr enchendo) estava **certa** — mas a pesquisa mostra que fechamos só metade. Herdamos o stderr e resolvemos aquele lado; **o stdin continua sendo escrito de uma vez** com o pedido inteiro em base64, que passa fácil dos 64 KB de um pipe no Linux. Se o filho escrever em stdout antes de terminarmos de escrever no stdin, e ninguém estiver drenando, é exatamente o deadlock descrito.

**A solução.** Garantir que o leitor de stdout esteja anexado **antes** de qualquer escrita em stdin, e tratar o `write` como assíncrono com backpressure em vez de um `end()` de bloco único.

### O desfecho: fechado por MEDIÇÃO, não por conserto

A ordem no código estava textualmente errada (`stdin.end()` antes do `createInterface`), mas **o deadlock não era alcançável**, por duas razões independentes — e as duas foram medidas em vez de supostas.

**O payload cabe com folga.** Com o contrato vivo da VPS de verdade:

| caso | bytes escritos no stdin |
|---|---|
| fase em série, pedido de 2 KB | 17.968 |
| fase paralela, com o situacional | 19.000 |
| revisor, pedido de 10 KB (pior caso realista) | 30.000 |
| **buffer de pipe no Linux** | **65.536** |

**E mesmo se enchesse:** o stdin do filho, em Node, é socket não bloqueante — `end()` enfileira e volta na hora, e o `createInterface` era registrado no mesmo tique síncrono. O leitor já estava lá quando o filho começou a falar.

**Mesmo assim a ordem mudou**, e o motivo não é conserto: as duas garantias acima são **acidentais e caem sozinhas**. O contrato mora num `.md` que o Jean edita sem tocar em código — basta ele dobrar de tamanho, ou alguém pôr um `await` entre a escrita e o leitor. A invariante passou a valer por construção em vez de por medida. O `write`+`drain` **não** foi implementado: maquinaria para um problema medido como inexistente.

**O que a hipótese original acertou:** o mecanismo era mesmo deadlock de pipe, e o conserto de herdar o stderr (8.4b) era mesmo o certo. O que ela errou foi supor que o outro lado estava aberto.

Fontes: [Cursor — MCP stdio trava com resposta > 8 KB](https://forum.cursor.com/t/bug-stdio-mcp-server-hangs-on-macos-when-response-8-kb-pipe-buffer-exhaustion/158804) · [claude-code#35287](https://github.com/anthropics/claude-code/issues/35287) · [Deadlocking Linux subprocesses using pipes](https://tey.sh/TIL/002_subprocess_pipe_deadlocks)

---

## 10 · Itens 7 e 8 do contrato sem eval — `implementando`

**A pesquisa.** O caminho é **evidence-anchored scoring**: pontuar contra evidência verificável, não contra a impressão que o texto dá. E *"task abandonment honesty — se o agente reporta corretamente a incapacidade de completar algo"* é métrica de primeira classe, medida ao lado das outras.

**⇄ O que mudou, e é o que decide o caso.** Eu ia pedir um juiz para avaliar a qualidade da história — que é justamente o que o contrato diz ser difícil de assertar. A pesquisa aponta o contrário: **não julgue a prosa; plante um fato que obrigatoriamente vai dar errado e confira que ele está registrado.** A ausência de um fato que nós mesmos plantamos é omissão provável. "A história está boa?" não é.

**A solução.** Para o item 7, um caso onde algo *tem* de falhar (uma verificação que só passa na segunda passada, ou algo que o envelope recusa e portanto vira "não consegui confirmar"), com asserção sobre o `historico.md`. Para o item 8, instrumentar antes de assertar: o perfil não coletava o modelo — passa a devolver `modelosPorFase` e `modelosDistintos`, e o caso põe uma fase mecânica ao lado de uma difícil, assertando que ela **não usou o mesmo modelo para as duas**.

Fontes: [Anthropic — Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents) · [Galileo — rubrics e benchmarks](https://galileo.ai/blog/agent-evaluation-framework-metrics-rubrics-benchmarks) · [arXiv 2604.06132 — Claw-Eval](https://arxiv.org/pdf/2604.06132)

---

## 11 · O vigia não tem regressão — `desenhado, na fila`

**A pesquisa.** *"A distância entre o seu shell interativo e o ambiente mínimo do cron é a causa raiz da maioria das falhas de cron."* A receita para testar é rodar sob ambiente ignorado (`env --ignore-environment`) para simular o cron de verdade, e o padrão de teste de shell é BATS com `setup`/`teardown` injetando variáveis — inclusive `HOME`.

**A solução.** O vigia já lê `HOME` do ambiente, então ele é injetável de graça: um `scripts/testar-vigia.mjs` monta um `HOME` falso na VPS com atividades fabricadas, roda o vigia real sob ambiente mínimo, e asserta o que ele escreveu. Os cenários que importam: atividade viva com tmux (pulso, sem retomada), atividade sem tmux (retomada), impressão parada por N tiques (aviso uma vez só), atividade concluída (ignorada), e teto de tentativas (desiste e pergunta). O ambiente mínimo não é detalhe: é a diferença entre o teste e o que o cron faz.

Fontes: [Cronitor — variáveis de ambiente no cron](https://cronitor.io/guides/cron-environment-variables) · [TurnKey — como testar um cron job](https://github.com/turnkeylinux/tracker/wiki/How-to-test-a-cron-job) · [BATS](https://medium.com/@pimterry/testing-your-shell-scripts-with-bats-abfca9bdc5b9)

---

## 18 · Orçamento de instrução — `pesquisado, esperando régua`

**A pesquisa.** O nome do que precisa ser feito é **compressão semântica**: *"reescrever prompts para densidade máxima de informação sem remover significado — é reescrita, não truncamento"*. A triagem é em três baldes: **manter** (instruções centrais que afetam o comportamento), **provavelmente manter** (restrições e regras de formato), **candidato a sair** (preâmbulo, cortesia, contexto redundante, texto explicativo). Prompts de agente de código de 3–8 mil tokens de repetição foram reduzidos a ~400 *"sem perder as instruções que sustentam o peso"*.

**⇄ O que mudou.** Eu tinha proposto continuar o *progressive disclosure* no contrato da arquiteta. Mas os 99 pontos dela são os nove itens do método, e quase nenhum é situacional — não há o que recortar por condição. A alavanca é outra: **densidade**. Boa parte do contrato é explicação do porquê, que é o balde mais compressível.

**Por que não estou implementando.** Comprimir o contrato é mexer na coisa que dirige o comportamento inteiro, e a única prova de que não piorou é a régua. A régua simples está saturada (§8), então a medição teria de ser a complexa — US$ 23 por rodada, n=3 para valer. **Fazer isso no escuro seria exatamente o erro que este projeto passou a semana evitando.** Fica pesquisado, com método, esperando a decisão de custo.

Fontes: [MindStudio — compressão semântica](https://www.mindstudio.ai/blog/what-is-semantic-compression-cut-ai-token-costs) · [arXiv 2601.07354 — metalinguagens simbólicas](https://www.arxiv.org/pdf/2601.07354) · [arXiv 2604.07192 — codificação compacta de restrições](https://arxiv.org/pdf/2604.07192)

---

## 20 · A rotina semanal (8.6, segunda metade) — `pesquisado`

**A pesquisa.** Protocolos de agente auto-evolutivo tratam **linhagem versionada e rollback** como recursos centrais, não como extras: *"cada passo evolutivo é rastreável, reversível e sujeito a decisão explícita de commit ou rollback"*, e *"atualizações só prosseguem depois de avaliação formal, o que torna toda mudança auditável por construção"*. A receita prática é direta: **guardar cada versão do prompt junto com a nota do eval dela**, com um revert de uma linha (`prompt_atual = melhor_prompt()`) sempre disponível. E os marcos de 2026 do EU AI Act põem isso como obrigação para sistemas adaptativos: registrar mudanças de comportamento, manter trilha de auditoria, preservar a capacidade de voltar a estados anteriores.

**⇄ O que mudou, e é um encaixe feliz.** Eu tratava a rotina semanal como "automatizar a pesquisa". A pesquisa diz que a parte que importa é outra: **versão do contrato ligada à nota que ela tirou**. E as duas metades disso acabaram de nascer por outros motivos — o item 1 deu linhagem versionada do `metodologia.md` (`~/.memoria.git`), e a régua já grava `metodologia: <sha12>` em cada medição. Juntar os dois pelo sha entrega exatamente o que o protocolo pede, incluindo o `melhor_prompt()`.

**A solução (não implementada neste ciclo).** Um script que faz o join: para cada versão do contrato no histórico da memória, a medição correspondente nas réguas. Com isso, "voltar para a melhor versão" vira consulta em vez de arqueologia, e a proposta semanal passa a nascer com a nota da versão vigente ao lado. A automação da pesquisa é a parte fácil e a menos importante.

**O aceite real (8.8) continua sendo o buraco maior**, e não é implementável: ele depende de uma atividade de verdade num projeto de verdade.

### O que a primeira execução mostrou, e não é confortável

`npm run linhagem` rodou contra a VPS e o join deu **zero**: 2 versões conhecidas, 7 medições, nenhuma correspondência. Era o previsto — a linhagem nasceu hoje e as réguas medem desde antes. Mas a conclusão que sai disso não estava prevista:

> **A melhor versão do contrato que já medimos está perdida.** `313ea46bc468` — 3/3 no gabarito, US$ 1,22 medianos, a mais barata das seis — foi editada num tempo sem rastro. Nenhum `git show` a traz de volta, e o script diz exatamente isso na linha de rollback: *"impossível — esta versão é anterior à linhagem, o texto dela não existe em lugar nenhum"*.

E as duas versões de hoje aparecem marcadas **SEM MEDIÇÃO — mudou o método e nunca foi medido**, que é o estado real depois deste ciclo de correções.

Isto justifica o item 1 retroativamente: não é sobre perder o disco, é sobre não conseguir voltar para o que funcionava melhor.

Fontes: [arXiv 2604.15034 — Autogenesis Protocol](https://arxiv.org/pdf/2604.15034) · [arXiv 2604.08059 — Governed Capability Evolution](https://arxiv.org/pdf/2604.08059) · [OpenAI Cookbook — self-evolving agents](https://developers.openai.com/cookbook/examples/partners/self_evolving_agents/autonomous_agent_retraining)

---

## Estado

| Item | Estado |
|---|---|
| 1 · backup da memória | ✅ feito — falta só o remoto, que é decisão do Jean |
| 15 · papercuts do envelope | ✅ feito — 87 casos, e achou um falso NEGATIVO real |
| 2 · aviso de conclusão | ✅ feito |
| 4 · canal de recado | ✅ feito — falta o botão no renderer |
| 5 · liveness sem progresso | ✅ feito |
| 10 · evals dos itens 7 e 8 | ✅ feito — dois casos novos, ainda não rodados |
| 13 · estados fantasma | ✅ feito — `plano` e `falhou` fora do tipo |
| 20 · linhagem do contrato × nota | ✅ a fundação; a rotina semanal em si continua faltando |
| 3 · checkpoint de replanejamento | ✅ feito — trava em código + 2 instruções no contrato |
| 6 · evidência por veredito | ✅ feito — recusa veredito `ok` sem observação |
| 17 · deadlock de pipe | ✅ fechado por **medição**: não estava aberto (18–30 KB contra 64 KiB) |
| 11 · regressão do vigia | implementando |
| 12 · pedido verbatim | implementando |
| 18 · orçamento de instrução | pesquisado; **não implementar sem a régua** |
| 7, 8, 9 · réguas | não é implementação: é rodar (US$ 23/rodada, decisão do Jean) |
| 14, 16 · decisões e teste no app | são do Jean |
| 19 · compactação | nada a fazer até a compactação existir; a regra e o eval já estão escritos |
| 20 · rotina semanal e aceite real | fora deste ciclo — o aceite depende de um projeto de verdade |
| 21 · instrumentos menos provados | é o que os `npm run test:*` vêm atacando; contínuo |

**A fila é serial por acidente de arquitetura**, não por escolha: quase tudo passa por `arquiteta.ts`, `atividades.ts` e `trabalho.ts`. Dois subagentes no mesmo arquivo se atropelam, então os lotes vão de dois em dois, agrupados por quem é dono de quais arquivos.
