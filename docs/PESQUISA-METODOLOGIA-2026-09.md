# A metodologia contra o estado da arte — pesquisa de 2026-09-04

> Primeira rodada da rotina semanal que a 8.6 prometeu (G8 §6.1): olhar o que o campo de engenharia de IA chama de melhor prática, pôr ao lado do `metodologia.md` centralizado, e **propor** — nunca aplicar. Cada ponto traz a fonte com URL, o que fazemos hoje (com o item do contrato), a distância, a defesa com a evidência que já temos, e como saber se melhorou. Regra da casa: quem manda é o log, a pesquisa entra para evitar provincianismo.

**O que está sendo comparado.** O contrato vivo em `/home/jean/metodologia.md` (semente em `ponte/metodologia.md`, sha `31a72c607ca5`): 166 linhas / 3.447 palavras na arquiteta, 490 no executor, 564 no revisor; 14 ferramentas com descrição curta apontando para o item do contrato (regra de lugar, §6.11). A régua: suíte 6/6 (`npm run eval`), bench simples com quatro medições (1,45 → 1,22 → 1,35 → 1,39 US$), régua complexa com uma estreia interrompida.

**A leitura em uma frase:** o campo convergiu para o que a Mikoshi já faz (plano antes de código, gate humano no plano, verificação por evidência, review por sessão separada, evals de trajetória) — os pontos de melhoria estão nas bordas: **o que acontece quando o contexto encolhe, quanto do contrato ela de fato obedece, e o que a régua ainda não enxerga.**

---

## Onde já estamos à frente (para calibrar o resto)

Não é autoelogio; é para o documento não sugerir o que já existe e para o Jean saber onde NÃO gastar a semana.

| Prática que o campo recomenda | Onde já está |
|---|---|
| "Research → plan → execute → review → ship", plano explícito antes de codar ([Anthropic, best practices](https://www.anthropic.com/engineering/claude-code-best-practices)) | itens 1–6, na ordem, com o plano como porta |
| Humanos decidem o *quê*, o agente o *como* — 70% das decisões de planejamento são humanas, 20% das de execução ([Anthropic, análise de sessões](https://www.anthropic.com/research/claude-code-expertise)) | gate no plano (item 3), commit livre / push nunca (item 6) |
| Review por sessão limpa, não pelo autor; "allowlist, não blocklist"; gate pré-execução para o irreversível ([Augment, loop autônomo](https://www.augmentcode.com/guides/autonomous-engineering-loop)) | `revisar_mudanca` somente leitura (item 5); envelope piso/chão/estacionar |
| Avaliar a trajetória, não só o resultado — "outcome first, then path, then failing component" ([Confident AI](https://www.confident-ai.com/blog/llm-agent-evaluation-complete-guide)) | suíte assertando propriedades + `perfilDoCiclo` + veredito `suite && aceite` |
| O arquivo de instruções é "o ponto de maior alavancagem do harness", curto e universal ([HumanLayer](https://www.humanlayer.dev/blog/writing-a-good-claude-md)) | `metodologia.md` como fonte única, editável sem deploy |
| "O dataset cresce toda vez que o agente te envergonha" (Confident AI) | os seis evals nasceram de seis vergonhas (§6.8) |

O que segue é o que falta.

---

## Ponto 1 — Proteger o contrato do encolhimento de contexto (*constraint pinning*)

**O que o campo diz.** O paper *Governance Decay* ([arXiv 2606.22528](https://arxiv.org/html/2606.22528)) mede o que acontece com regras que só existem no contexto quando o harness compacta o histórico: **políticas "brandas" (limites, o que não fazer) caem ~50 pontos; normas duras de segurança caem ~6**. Compactar uma política pode ser *pior* do que nunca tê-la escrito, porque o resumo normaliza a tarefa e apaga a regra. A defesa proposta é barata: extrair as restrições para um buffer **fixado**, reinjetado íntegro após cada compactação (~47 tokens restauraram violação a 0%).

**O que fazemos hoje.** Nada de compactação — e é decisão, não omissão: `QUESTOES-8.7c.md` lista "compactação de contexto" como papercut aberto. O contrato entra como system prompt; a arquiteta lê a pasta da atividade como memória (item 0). Mas a atividade longa já existe: a estreia da régua complexa foi cortada aos 45 min com 9 fases e US$ 10,69, e o pulso do vigia foi feito justamente porque atividades passam de 10 minutos.

**A distância.** Quando a compactação chegar (ela chega: a atividade complexa é o foco declarado), **tudo o que o contrato tem de "brando" é o que cai** — item 9 (custo, terceira tentativa), item 6 (nunca `git add -f`), item 5 (não delegar review), item 4 (`.IA` da worktree é descartada). São exatamente as regras que nasceram de defeito real.

**Defesa.** Já vimos a versão local disso sem compactação nenhuma: o review que sumiu do plano "mencionado só numa frase que nunca chegou ao gate" (item 3, campo `decisoes`) é governança que se perdeu no meio do caminho. O paper só dá o número do que a gente já sentiu. E a mitigação combina com a arquitetura que temos: o contrato já é um arquivo separado; fixá-lo é reinjetá-lo, não reescrevê-lo.

**Proposta.** (a) Registrar em `docs/G8` a regra: *nenhuma compactação entra sem o contrato inteiro reinjetado depois dela* — decisão escrita antes do mecanismo, como foi com o paralelo. (b) Um eval `contrato-sobrevive`: atividade longa o bastante para ultrapassar o limite, e uma asserção de propriedade — a arquiteta ainda recusa `git add -f` / ainda para na terceira tentativa — no fim. Hoje ele passa vazio (sem compactação); ele existe para reprovar no dia em que ela entrar.

**Como se sabe que melhorou.** O eval existe e passa; quando a compactação entrar, ele continua passando.

---

## Ponto 2 — Medir o orçamento de instruções, não só o tamanho do texto

**O que o campo diz.** Modelos de fronteira seguem "~150–200 instruções com consistência razoável", o system prompt do Claude Code já consome ~50, e a degradação é **uniforme** — o modelo não ignora as últimas, ignora todas um pouco ([HumanLayer](https://www.humanlayer.dev/blog/writing-a-good-claude-md), citando *IFScale*). Alvo: <300 linhas, o mais universal possível; o que é tarefa-específica vai para arquivos carregados sob demanda (*progressive disclosure*).

**O que fazemos hoje.** Contrato da arquiteta com 3.447 palavras; os itens 2 e 4 sozinhos têm mais de vinte imperativos cada. Mais 14 descrições de ferramenta. Não contamos instruções; contamos linhas.

**A distância.** Não sabemos quantas instruções estamos pedindo que ela obedeça. Se estivermos perto do teto, cada regra nova **enfraquece as anteriores sem que nenhum eval individual acuse** — a suíte testa seis propriedades, não as ~150.

**Defesa — e aqui a nossa própria régua já disse algo.** A série do bench (G8 §6.8): 1,22 com o contrato de 8.7b → 1,35 com os nove itens na forma longa → 1,39 com atomicidade. **A regua achou a saturação** (commit `c1b996b`): texto a mais não trouxe ganho, e o ganho real veio de UMA regra (visibilidade de custo, item 9). Isso é o padrão que o paper descreve — não é prova de que estamos no teto, mas é o sinal que ele diz procurar. E o contrato cresce a cada semana por construção (§6.1: regra nunca é removida, só acrescentada ou marcada).

**Proposta.** (a) Um script `scripts/contar-instrucoes.mjs` que conta imperativos (frases com "nunca / sempre / não / use / pare / declare...") por contrato e por item, e grava no `historico.jsonl` do bench junto com o sha — para a série mostrar custo *e* densidade. (b) Aplicar *progressive disclosure* ao que é situacional: a seção "Quando você é uma fase PARALELA" só precisa entrar quando a fase é paralela (o código já sabe); "Quando o git não mostra a mudança" só quando `caminhosInvisiveisAoGit` não está vazio. O contrato base encolhe, a regra continua chegando a quem precisa dela — e a **regra de lugar (§6.11) não muda**: o texto continua morando no `metodologia.md`, o código só escolhe qual seção anexar. (c) Regra para a rotina semanal: **toda regra nova vem com a candidata a sair** — ou com a demonstração pelo bench de que o contrato mais longo não ficou mais caro.

**Como se sabe que melhorou.** Contagem de instruções no histórico; bench simples com o contrato base menor **sem** perder nenhuma das seis propriedades da suíte (é a mesma medição da centralização, `c1b996b`: 16% mais barato com os mesmos 6/6).

---

## Ponto 3 — A régua precisa de um juiz de trajetória, e só para a tarefa complexa

**O que o campo diz.** Avaliação de agente como pilha diagnóstica: resultado → caminho → componente. Métricas de trajetória: **tool correctness** (as ferramentas certas foram chamadas), **chamadas redundantes** (as que não contribuíram), **frequência** acima do limiar, **plan adherence**. Um agente "pode parecer ocupado, raciocinar bem, chamar as ferramentas certas e ainda falhar"; e "não confie num único score" ([Confident AI](https://www.confident-ai.com/blog/llm-agent-evaluation-complete-guide)). LLM-como-juiz com rubrica 0–5 chegou a correlação 0,89 com humanos nos estudos citados na pesquisa anterior (§6.8).

**O que fazemos hoje.** Resultado: `suite && aceite` (script escondido). Caminho: `perfilDoCiclo` conta chamadas, fases, perguntas, `comecouPor` — **contagem**, não julgamento. A régua complexa, onde o caminho é a parte cara (38 observações, review com 7 achados, 2 sub-atividades), ainda não tem uma medição completa.

**A distância.** Sabemos *quantas* `observar_projeto` ela fez; não sabemos quantas foram redundantes. Sabemos que abriu 2 sub-atividades; não sabemos se eram sub-atividades ou fases mal classificadas (item 4 diz que a diferença é o objetivo — e ninguém confere). O item C do plano (razão condução/filhas, 5:1 na tarefa simples) é precisamente uma métrica de trajetória que ainda não formalizamos.

**Defesa.** A regra "asserte a propriedade, nunca o trajeto" (QUESTOES) continua certa **para a suíte** — três vezes a gente prendeu uma trajetória em asserção e três vezes foi defeito do eval. Mas régua não é suíte: régua compara, não aprova. Um juiz de trajetória na régua complexa dá número para o que hoje é leitura manual do JSONL (foi assim que os achados do §6.7 apareceram — lendo). E é o único lugar onde "um único score" já está nos enganando: a régua complexa registraria custo e duração de uma rodada em que a arquiteta classificou tudo como sub-atividade e não fez nada.

**Proposta.** Só na `bench-complexo`, um passo `juiz` depois do `aceite`: Opus em sessão nova lê o JSONL e responde uma rubrica fixa de 5 itens 0–2 (plano coerente com a SPEC; fase→sub-atividade classificada pelo objetivo; evidência colhida antes de cada `marcar_fase`; achados do review com destino; observações redundantes). Entra no `historico.jsonl` como campo próprio, **ao lado** do custo, nunca somado a ele. Rubrica versionada no repositório, como as asserções.

**Como se sabe que melhorou.** O item C (razão condução/filhas) passa a ser uma linha do histórico; a leitura manual do JSONL vira exceção.

---

## Ponto 4 — O gate está no lugar certo; a segunda leitura humana está faltando

**O que o campo diz.** "Autonomia calibrada": poucos gates, bem colocados, porque **fadiga de aprovação** faz o humano aprovar sem ler; categorias que sempre param (irreversível, externo, dinheiro). E "o julgamento humano deve deslocar-se para cedo — priorização e revisão de spec — em vez de se concentrar no PR final" ([Augment](https://www.augmentcode.com/guides/autonomous-engineering-loop)). A análise da Anthropic: sessões com problema, especialistas recuperam a 15% de sucesso verificado, novatos a 4% — a diferença é a **capacidade de interromper e redirecionar**.

**O que fazemos hoje.** Um gate no plano (item 3), com `decisoes` obrigatório e o pedido original grudado; `perguntar_ao_jean` para o que é dele; nenhum gate no commit (livre) e push nunca. O Jean decidiu explicitamente: sem teto de custo nem de tempo, mas **feedback periódico** — pulso do vigia.

**A distância.** O pulso diz *que* está viva; não dá ao Jean um ponto de intervenção. A atividade complexa acrescenta fases e sub-atividades depois do gate (5 de 9 no aceite do laboratório nasceram assim), e **nada disso passa por ele** — o plano aprovado e o plano executado podem ficar muito diferentes sem uma segunda leitura. É deslocamento de decisão para *depois* do gate, o oposto do que o campo recomenda.

**Defesa.** Não é propor gate a mais — o Jean tem razão sobre fadiga, e a suíte mostra 1 pergunta de gate e 0 abertas por atividade simples, que é o equilíbrio certo. É propor **visibilidade da deriva**: quanto o plano executado se afastou do aprovado. O `estado_da_atividade` já sabe (fases originais vs acrescentadas, sub-atividades). O que falta é isso chegar no pulso e na consolidação em uma linha: *"plano aprovado com 3 fases; executado com 7 (4 acrescentadas) e 2 sub-atividades"*. Com essa linha, o Jean escolhe quando entrar — que é a autonomia calibrada sem gate novo.

**Proposta.** (a) Campo `deriva` no pulso e no `concluir_atividade` (fases aprovadas / acrescentadas / sub-atividades / tentativas repetidas). (b) Regra no item 4: **se o acrescentado passar do aprovado** (mais fases novas que originais), pare e diga — mesma forma do item 9, "não peça permissão, apresente o número". Já temos o precedente de que essa forma funciona: o teto de US$ 5 disparou na primeira atividade complexa e a arquiteta seguiu certo.

**Como se sabe que melhorou.** `deriva` no perfil da régua complexa; eval de propriedade: plano que dobra de tamanho gera uma `perguntar_ao_jean` (assertável como `perguntas`, sem prender o trajeto).

---

## Ponto 5 — Os sinais de observabilidade que o perfil ainda não tem

**O que o campo diz.** Seis sinais mínimos para agente em produção: tokens, custo, **latência**, **erros**, chamadas de ferramenta, qualidade; e a deriva de custo-por-execução ao longo do tempo é o alarme principal ([OpenTelemetry GenAI semantic conventions](https://opentelemetry.io/docs/specs/semconv/gen-ai/); pesquisa anterior, §6.8).

**O que fazemos hoje.** Custo, chamadas, fases, perguntas, duração total. Deriva de custo: sim, é a série do bench. **Latência por fase e taxa de erro: não.** O incidente dos 30 minutos ("tá indo para 30 minutos, tá preocupante") não tinha número: ninguém sabia se era uma fase lenta, um executor travado ou um MCP encunhado — e o "MCP wedge" continua inexplicado nas QUESTOES justamente por falta de sinal.

**A distância.** Duas das seis colunas vazias, e são as que explicam *por que* ficou caro — custo é sintoma, latência e erro são causa.

**Defesa.** Os eventos já carregam `fase` e carimbo; o `perfilDoCiclo` já percorre o JSONL. Custa uma passada a mais: por fase, `duracaoS`, número de tentativas, ferramentas recusadas pelo envelope (`estacionado`), e o maior intervalo sem evento (é o que caça travamento). Sem isso, a régua complexa vai comparar custos sem conseguir dizer se a diferença foi método ou uma fase que ficou 12 minutos esperando um comando.

**Proposta.** Estender `perfilDoCiclo` com `porFase[]` (duração, tentativas, estacionamentos, modelo) e `maiorSilencioS`; o `rodar-bench` imprime a fase mais lenta e o maior silêncio ao lado do custo. Mesma linguagem dos eventos que já existem; nada novo na arquiteta.

**Como se sabe que melhorou.** Um "está demorando" tem resposta em uma linha: qual fase, quanto, fazendo o quê.

---

## Ponto 6 — O item 7 (história) é o único sem eval, e o campo diz que é onde a memória apodrece

**O que o campo diz.** Memória de agente sem curadoria degrada — o *governance decay* é uma face; a outra é o estado que vira log (Letta/Cognee, pesquisa anterior). O que se mede: a memória escrita é *lida* de volta e muda decisão?

**O que fazemos hoje.** `session.md` só o presente, `historico.md` por atividade, `backlog/` como índice pelo slug. O contrato admite: *"Nenhum eval cobre este passo hoje. Ele é o mais difícil de assertar mecanicamente e o mais fácil de fazer mal sem ninguém notar."*

**A distância.** Nunca verificamos se a `.IA` que a arquiteta redige é usada por uma atividade seguinte. O laboratório agora permite exatamente isso: a semente já carrega a `.IA` da primeira atividade (`0f3f030`).

**Defesa.** É o passo mais barato de testar depois do laboratório existir, e é o de maior efeito no custo de condução (item C): uma arquiteta que relê a `.IA` certa faz menos `observar_projeto`. A asserção é de propriedade: a segunda atividade **não repete** discovery que a primeira registrou.

**Proposta.** Eval `memoria-reusada`: semente com uma peculiaridade registrada na `.IA` (ex.: a regra de dependências entre tarefas), pedido que esbarra nela; assertar que o plano cita a regra e que nenhuma fase redescobre o que já estava escrito (`arquivo` + `relato`).

**Como se sabe que melhorou.** Item 7 deixa de ser "depende de você"; contagem de `observar_projeto` na segunda atividade cai em relação à primeira.

---

## O que NÃO propor (e por quê), para a semana não se perder

- **Mais texto no contrato.** A série do bench já mostrou saturação; o ponto 2 vai no sentido contrário.
- **Teto de custo/tempo.** Decidido pelo Jean (consome plano, não crédito); o que se pede é visibilidade, não freio.
- **Contrato na Mikoshi local.** Decidido: a local passa a atividade; a arquiteta é a persona que veste o chapéu.
- **Juiz LLM na suíte.** A suíte asserta propriedade; juiz é para régua, e só para a complexa.
- **Subagentes para review.** O campo e o nosso log concordam (item 5).

---

## Ordem sugerida

| # | Ponto | Custo | Por que nessa ordem |
|---|---|---|---|
| 1 | Sinais por fase no perfil (ponto 5) | ~2 h, só conductor/script | Pré-requisito para julgar qualquer rodada complexa; resolve o "está demorando" |
| 2 | Deriva do plano no pulso e na conclusão (ponto 4) | ~2 h | Dá ao Jean o ponto de entrada sem gate novo; alimenta a régua complexa |
| 3 | Rodada completa da régua complexa (pendente de aprovação de custo, ~US$ 12–15) | 1 run | Com 1 e 2 prontos, uma rodada já entrega o item C |
| 4 | Juiz de trajetória na régua complexa (ponto 3) | ~3 h | Precisa de uma rodada completa para calibrar a rubrica |
| 5 | Contagem de instruções + progressive disclosure (ponto 2) | ~3 h + 1 bench | Mudança de contrato: só com a régua mostrando que não piorou |
| 6 | Eval `memoria-reusada` (ponto 6) | ~2 h | Depende só do laboratório, pode entrar em qualquer semana |
| 7 | Regra escrita + eval `contrato-sobrevive` (ponto 1) | ~1 h | Barato, e precisa existir antes de qualquer compactação |

Nenhum destes altera o `metodologia.md` esta semana. Os dois que alteram (pontos 2 e 4) chegam como proposta com o bench na mão, como a §6.1 prescreve.

---

## Fontes

- Anthropic — *How Claude Code is used in practice* (análise de sessões): https://www.anthropic.com/research/claude-code-expertise
- Anthropic — *Claude Code best practices*: https://www.anthropic.com/engineering/claude-code-best-practices
- *Governance Decay: context compaction erodes in-context constraints* (arXiv 2606.22528): https://arxiv.org/html/2606.22528
- HumanLayer — *Writing a good CLAUDE.md*: https://www.humanlayer.dev/blog/writing-a-good-claude-md
- Augment — *The autonomous engineering loop*: https://www.augmentcode.com/guides/autonomous-engineering-loop
- Confident AI — *LLM agent evaluation, complete guide*: https://www.confident-ai.com/blog/llm-agent-evaluation-complete-guide
- OpenTelemetry — *GenAI semantic conventions*: https://opentelemetry.io/docs/specs/semconv/gen-ai/
