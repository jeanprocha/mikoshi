# G.29 — Os agentes da atividade

> Desenho de 2026-10-27, a partir da ideia do Jean: dividir a responsabilidade da Arquiteta, que hoje comanda tudo, em agentes com papel próprio (PO, Arquiteta, techlead, devs e QA). É proposta para ele reagir; nada aqui está implementado. Base: `G28-EVOLUCAO-DO-FLUXO-DA-ARQUITETA.md` (E1, E2, E3, E5), `V2-FEEDBACK-FLUXO.md` (A1, A2, A3, A8), `PENDENCIAS-V2.md` (seção "Parado em 26/10" e a P1 da REIN), `CHECKLIST-MELHORIAS.md` (bloco 1, níveis de atividade) e a avaliação de 27/10 (os números da §1).
>
> **Vocabulário.** *Agente* é o papel técnico: uma sessão própria do Agent SDK, com contrato, ferramentas, modelo e esforço escolhidos para o papel. É o que a Arquiteta, o executor, o revisor, o historiador e o juiz já são hoje, sem esse nome. *Persona* é voz e personalidade (`persona.md`); não é o assunto deste documento.

## 0. Em uma tela

```
pedido do Jean (plataforma web)
   │
   ▼
┌──────┐  SPEC.md + spec.json      ┌──────────────────┐
│  PO  │──────────────────────────►│ gate da SPEC     │ (Jean)
└──────┘                           └────────┬─────────┘
   ▲  "SPEC inviável" (teto 2)              │ aprovada
   │                                        ▼
   │                               ┌──────────────────┐  PLAN.md + plano.json   ┌──────────────────┐
   └───────────────────────────────│    ARQUITETA     │────────────────────────►│ gate do plano    │ (Jean)
                                   └──────────────────┘                         └────────┬─────────┘
                                      ▲         │ triagem: fase agora │ pendência        │ aprovado
                                      │         ▼                                        ▼
                                      │  ┌──────────────────┐   fases.json, achados.jsonl, triagem.json
                                      └──│    TECHLEAD      │◄──────────────────────────────────────┐
                                         └────────┬─────────┘                                       │
                                                  │ uma fase por dev (contexto fresco; worktree se paralela)
                                                  ▼                                                 │
                                         ┌──────────────────┐  diff + resumo de fatos + teste da fase │
                                         │  DEV (executor)  │────────────────────────────────────────┘
                                         └──────────────────┘   (o harness roda o teste, guarda diff e evidência)
                                                  │ techlead: "pronto para QA"
                                                  ▼
                                         ┌──────────────────┐  QA.md + qa.json (veredito por critério, com prova)
                                         │       QA         │── reprovado → techlead (teto 2 rodadas) ──┐
                                         └────────┬─────────┘                                            │
                                                  │ aprovado                                             ▼
                                                  ▼                                            (fase de correção,
                                         ┌──────────────────┐                                   sem gate se dentro
                                         │    ARQUITETA     │ review final · consolidar ·        do escopo da SPEC)
                                         │   (fechamento)   │ documentar · boletim · concluir
                                         └────────┬─────────┘
                                                  ▼
                                         gate do merge (Jean) · juiz · historiador · backlog
```

O que o Jean clica continua sendo o que clica hoje: SPEC, plano, cada comando no ambiente, merge. A QA não é um gate: o veredito dela chega anexado ao gate do merge.

## 1. Por que dividir — os números de 27/10

| Medida | Valor | O que diz |
|---|---|---|
| Condução na REIN (18 a 26/10) | US$ 447 de US$ 957 (47%) | A sessão que conduz custa quase o mesmo que as fases que produzem. |
| Atividades registradas sem fase na baia da REIN | 19 (11 só em 26/10) | "Atacar agora" um achado cria atividade, não fase; cada uma vai custar uma SPEC. |
| Canceladas na REIN | 21 atividades, US$ 167 (17%) | Entendimento errado antes do plano, ou rodada que não fechou. |
| Contrato por sessão | 70.488 caracteres (eram 41.616 em setembro) | Um contrato só para todos os papéis cresce sem parar; a pesquisa diz que regra em contexto longo decai. |
| P1 de 26/10 | 19 fases, 38 cartões, US$ 32, 5 h | Cada descoberta custou uma rodada inteira de condução. |
| `src/main/arquiteta.ts` | 9.173 linhas | Todo papel novo entra no mesmo arquivo. |

O que a divisão compra, se feita como a §2 manda: **contrato curto por papel** (cada agente lê só o que o papel exige), **contexto fresco por papel** (o leitor que não escreveu o documento é quem acha o erro), **condução barata** (o laço de fase sai da sessão em Opus), **triagem** (achado vira fase ou pendência, nunca atividade por conta própria) e **critério provado** (a QA fecha "entreguei o que prometi" em vez de "o diff está bom").

## 2. Os princípios do desenho

1. **Agente é sessão, não prompt.** Cada agente é uma sessão própria do SDK, com contrato de até 8 mil caracteres, ferramentas só do papel, modelo e esforço do papel. Cinco instruções na mesma sessão não mudam nada: mesmo contexto, mesmo custo, mais conversa.
2. **Passagem por arquivo, nunca por chat.** Cada agente entra lendo arquivos da pasta da atividade e sai gravando arquivos. O que o harness lê é JSON com esquema; o que o Jean lê é markdown. `atividade.json` continua a verdade; cada agente escreve só a sua parte, e o harness valida (A8 do feedback).
3. **O harness verifica; o agente julga.** Rodar o teste da fase, guardar diff e evidência, contar custo e tempo, aplicar o envelope e o sandbox é código na ponte. O veredito "passou" é do harness, com a saída anexada (A3).
4. **Os gates do Jean são fixos e não aumentam:** SPEC, plano, cada comando no ambiente, merge. Correção dentro do escopo da SPEC aprovada não volta ao gate; mudança de escopo volta. A espera pela decisão foi o maior tempo morto medido na v1 e não pode crescer com a divisão.
5. **Todo loop tem teto, e o teto estaciona.** Ao bater o teto, o agente pergunta ao Jean (uma decisão por pergunta, com opções); nunca cancela sozinho nem insiste.
6. **O caminho depende do tipo e do porte** (bloco 1 do checklist, já decidido em 23/10). Nem toda atividade passa por todos os agentes (§3.2).
7. **Um agente não sabe o que o outro pensou; sabe o que o outro escreveu.** É essa independência que dá valor ao leitor fresco. Não há "memória compartilhada" fora dos arquivos.
8. **Ninguém escreve na `.IA` fora da etapa de documentação da Arquiteta.** Regra de hoje, mantida (`padrao-ia`).
9. **Nenhum agente abre atividade nova durante a execução.** Só a Arquiteta registra pendências, e só no fechamento, em lote, visível no boletim.

## 3. O fluxo passo a passo

### 3.1 Os passos e os estados

| # | Passo | Agente | Entra com | Sai com | Estado em `atividade.json` | Gate |
|---|---|---|---|---|---|---|
| 1 | Pedido | plataforma web | texto do Jean | `arq-<apelido>.pedido.json` | `registrada` | — |
| 2 | Entendimento e SPEC | **PO** | pedido, `.IA` (produto, regras, decisões), ficha (nomes), registradas do projeto | `SPEC.md`, `spec.json` (tipo, porte, critérios) | `spec` | **SPEC** |
| 3 | Plano | **Arquiteta** | `spec.json`, `.IA`, código (leitura), consumidores, mapa de testes | `PLAN.md`, `plano.json` (fases, `atende`, teste, escopo de teste, `qa`) | `plano` → `aguardando-ok` | **plano** |
| 4 | Execução por fases | **techlead** + **devs** | `plano.json`, `fases.json`, `CLAUDE.md`/`.IA`, branch | `fases.json` (status, tentativas, evidência), `achados.jsonl`, `triagem.json` | `executando` | cartão por comando no ambiente (como hoje) |
| 5 | Triagem (quando o techlead pede) | **Arquiteta** | `triagem.json`, `achados.jsonl`, `spec.json` | fase acrescentada em `plano.json`, ou pendência anotada | `executando` | só se mudar escopo |
| 6 | Prova pela interface | **QA** | `spec.json` (critérios), `plano.json` (como provar), ficha (hosts, `entrarComo`), preview ou ambiente de teste | `QA.md`, `qa.json`, `provas/qa/` | `qa` | — |
| 7 | Fechamento | **Arquiteta** | tudo acima, `REVIEW` do revisor | review final, consolidação, documentação, boletim, pendências registradas | `revisao` → `aguardando-merge` | **merge** |
| 8 | Conclusão | harness | — | `JUIZ.md`, histórico, pasta para `~/backlog` | `concluida` | — |

Estados novos: `plano`, `qa` e `revisao`. Os demais já existem (`registrada`, `spec`, `aguardando-ok`, `executando`, `aguardando-merge`, `concluida`, `cancelada`). A plataforma web mostra "quem está com a bola" pelo estado e pelo `ator` do evento, que a instrumentação de 23/10 já grava.

### 3.2 O caminho por tipo e porte

| Tipo (bloco 1) | PO | Arquiteta (plano) | techlead + devs | QA | Arquiteta (fechamento) |
|---|---|---|---|---|---|
| consulta | — | — | — | — | — (responde direto, sem atividade, como hoje) |
| sem desenvolvimento (investigação curta, verificação, uma leitura ou um comando) | — | a Arquiteta abre um subagente (só leitura, ou execução com cartão) e responde na hora | — | — | conclusão curta (decisão 3 da §10) |
| investigação de porte médio ou grande | SPEC curta | relatório, sem fases de código | só leituras, se houver | — | conclusão |
| verificação ou ambiente | — | passos no servidor | executa com cartão | — | conclusão |
| documentação | SPEC e plano num ok só (a Arquiteta faz os dois) | | um dev | — | review de coerência, merge com ok |
| desenvolvimento, porte pequeno | a Arquiteta faz SPEC e plano num ok só | | sim | se há tela ou API alcançável | completo |
| desenvolvimento, porte médio ou grande | sim | sim | sim | se há tela ou API alcançável | completo |

A PO só existe onde o entendimento do pedido é o risco: desenvolvimento de porte médio ou grande, e investigação. Nos outros tipos a Arquiteta escreve SPEC e plano como hoje. A QA só existe onde há o que provar pela interface; o plano declara `qa: false` com o motivo quando não há, e o review final fica como único veredito.

## 4. Os agentes, um por um

Cada agente é descrito pelo mesmo molde: missão, modelo e esforço, o que recebe, o que entrega, ferramentas, o núcleo do contrato, o que não faz, quando pergunta ao Jean, para quem devolve e com que teto, o que herda do código de hoje, e como medir.

### 4.1 PO

**Missão.** Entender o pedido como produto e escrevê-lo de um jeito que o Jean confirme antes de qualquer plano: objetivo, o que entra, o que fica fora, e critérios de aceite numerados que a QA consiga provar pela interface. É a primeira metade do que a Arquiteta faz hoje até o gate da SPEC (`PLANO-GATE-SPEC.md`), numa sessão própria.

**Modelo e esforço.** Opus, esforço médio. Entender errado o pedido é o erro mais caro do fluxo (as 21 canceladas), e é aqui que ele nasce.

**Recebe.** O pedido verbatim; a `.IA` do projeto nas partes de produto, regras de negócio e decisões (não o código); a ficha de acessos só com os nomes; a lista de atividades registradas e concluídas do projeto, para não duplicar e para citar a anterior; `mudancas-da-plataforma.md`.

**Entrega.** `SPEC.md` para o Jean e `spec.json` para o harness:

```json
{
  "tipo": "desenvolvimento", "porte": "medio",
  "objetivo": "…",
  "dentro": ["…"], "fora": ["…"],
  "criterios": [{ "id": "C1", "quando": "…", "entao": "…", "provaPor": "tela|api|codigo" }],
  "contrato": { "muda": true, "oQue": "…", "confirmarPelaArquiteta": true },
  "decidiSozinha": [{ "tema": "…", "decisao": "…", "porque": "…" }],
  "perguntasFeitas": ["…"]
}
```

Cada critério diz por onde se prova (`provaPor`). É esse campo que depois decide se a QA existe e o que ela testa; o que só se prova por código fica para o review final.

**Ferramentas.** `estado_da_atividade`, `iniciar_atividade`, `observar_projeto` (leitura), `registrar_atividade` (SPEC e decisões), `perguntar_ao_jean`, `aprovar_spec`, `cancelar_atividade` (quando o pedido é consulta ou já foi feito). Nada de execução, git, ambiente ou Vercel.

**Contrato (núcleo).**
- Você escreve o que o Jean quer, não como fazer. Tecnologia, arquivos e fases são da Arquiteta.
- Cada critério é uma frase "quando X, então Y", provável por alguém que não leu o código.
- Uma decisão por pergunta, com opções e recomendação; pergunte só o que muda o escopo. O resto você decide e lista em "decidi sozinha".
- Procure atividade anterior parecida antes de escrever; cite-a.
- Não expanda o pedido. O que o Jean não pediu e você acha que falta vai em "fora do escopo", com uma linha de porquê.
- Termine chamando o gate da SPEC.

**Não faz.** Não lê código além de `README`, `CLAUDE.md` e `.IA`; não escolhe branch nem repositório; não escreve plano; não abre sub-atividade.

**Pergunta ao Jean.** Quando o pedido admite duas leituras que mudam o escopo ou o critério. Nunca para escolher tecnologia.

**Devolve e recebe.** A Arquiteta devolve "SPEC inviável" com o motivo técnico (`triagem.json` com `origem: "arquiteta"`); a PO reescreve e pede o gate de novo. Teto: duas devoluções; na terceira, pergunta ao Jean com as duas versões.

**Herda de hoje.** O discovery, o gate da SPEC, "uma decisão por pergunta" e pergunta repetida recusada, o campo `contrato` da SPEC (a parte "muda contrato?"), `exigeOkSpec`, `specTamanhoNoOk`.

**Medir.** Tamanho da SPEC no ok, número de perguntas, devoluções no gate, itens em "decidi sozinha" que o Jean reverteu, canceladas por entendimento errado.

### 4.2 Arquiteta

**Missão.** Tecnologia e método. Da SPEC aprovada ao plano; decidir, na triagem, o que entra agora e o que vira pendência; no fim, o review final, a consolidação, a documentação e a conclusão. Deixa de conduzir fase a fase.

**Modelo e esforço.** Opus. Esforço alto até o gate do plano; médio na triagem e no fechamento.

**Três momentos, três sessões.** A Arquiteta é chamada no plano, na triagem (só quando o techlead pede) e no fechamento. Cada momento é uma sessão nova, com o estado lido da pasta (A1 do feedback: contexto fresco a partir de arquivos, não sessão longa). A sessão de hoje já é relançada sem `resume` a cada resposta do Jean, então isso é formalizar o que já acontece. Custo aceito: cada momento relê a pasta; por isso o pacote de entrada de cada momento é o arquivo do agente anterior mais o status, nunca o histórico inteiro.

**Recebe.** No plano: `spec.json`, `.IA` inteira, o código (leitura), `procurar_consumidores`, o mapa de testes do projeto, a ficha com a política de git. Na triagem: `triagem.json`, `achados.jsonl`, `fases.json`, `spec.json`. No fechamento: tudo isso mais `qa.json` e o veredito do revisor.

**Entrega.** `PLAN.md` e `plano.json` (fases com instrução, teste, `atende: [Cn]`, `depende`, modelo sugerido, repositório, escopo de teste, `qa: true|false` com motivo); depois, decisões de triagem (fase acrescentada em `plano.json`, ou pendência em `pendencias.json`); no fim, `REVIEW.md` (síntese), consolidação, documentação na `.IA`, boletim e as pendências registradas em lote.

**Ferramentas.** `estado_da_atividade`, `observar_projeto`, `procurar_consumidores`, `consultar_ambiente` (leitura, para planejar), `definir_fases`, `acrescentar_fase` (só na triagem), `aprovar_plano`, `perguntar_ao_jean`, `registrar_atividade` (decisões, review, história), `registrar_sub_atividade` (só no fechamento), `revisar_mudanca` (abre o revisor), `consolidar`, `corrigir_commit`, `publicar_branch`, `publicar_no_ambiente`, `vercel_*`, `concluir_atividade`, `cancelar_atividade`.

Saem dela, para o techlead, os devs e a QA: `executar_fase`, `executar_fases`, `marcar_fase`, `registrar_evidencia`, `reabrir_fase`, `executar_no_ambiente`, `enviar_ao_ambiente`, `subir_preview`, `testar_na_tela`, `simular_guarda`.

**Contrato (núcleo).**
- A SPEC aprovada é o escopo. Fase que não atende critério não entra; critério sem fase é plano incompleto (`definir_fases` já recusa os dois).
- Cada fase é atômica, com teste que prova o critério e com o que não tocar.
- Na triagem, três saídas e só três: fase de correção agora (sem gate, se dentro do escopo), pendência para o fechamento, ou pergunta ao Jean (se muda escopo). Nunca atividade nova no meio.
- No fechamento: o review final julga o diff contra a SPEC, lê a QA e os achados de fundo; o que não foi feito vira pendência registrada em lote, com o motivo, no boletim.
- Documentar é decidir o que vira conhecimento (`.IA`), não narrar.

**Não faz.** Não conduz fase; não roda teste; não escreve código; não responde pelo Jean; não abre sub-atividade durante a execução.

**Pergunta ao Jean.** Mudança de escopo, risco de produção, decisão de produto que a SPEC não cobre, e o checkpoint de replanejamento (hoje existe: fases acrescentadas além do plano).

**Devolve e recebe.** Devolve a SPEC à PO quando é inviável. Recebe do techlead a triagem. Recebe da QA o veredito, pelo techlead ou direto quando a QA aprova.

**Herda de hoje.** Tudo o que faz hoje menos a condução: discovery técnico, plano com `atende`, régua de modelo por fase (E9, sugere; o techlead aplica), review final e parciais, consolidação, publicação, documentação, boletim, juiz.

**Medir.** Custo de condução por atividade (meta: abaixo de 25% do total), fases acrescentadas além do plano, devoluções da SPEC, pendências registradas por atividade, critérios cobertos N de M.

### 4.3 Techlead

**Missão.** Executar o plano aprovado, fase a fase, com os devs; aplicar os padrões do projeto (`CLAUDE.md`, `.IA`, skills `dev-*`); julgar cada fase pela evidência que o harness traz; juntar o que apareceu além do plano e levar à Arquiteta sem decidir escopo. É o E1 do G28 com nome: o laço de fase sai da Arquiteta.

**Modelo e esforço.** Sonnet, esforço médio. O que é mecânico no laço (rodar o teste, guardar diff e evidência, review parcial em fundo, historiador, próxima fase) é código na ponte e não chama modelo. O techlead é chamado por fase para o que exige julgamento: montar o pacote do dev, ler o retorno, julgar passou ou não, decidir segunda tentativa ou escalar. Hoje são cinco a oito passos de condução por fase em Opus ou Sonnet; a meta é dois ou três em Sonnet.

**Recebe.** `plano.json`, `fases.json` (status), `spec.json` (critérios), `CLAUDE.md` e `.IA` do repositório, mapa de testes, ficha (branch da atividade, política de git, ambiente de teste), `mudancas-da-plataforma.md`.

**Entrega.** `fases.json` atualizado por fase (`status`, `tentativas`, `evidencia`, snapshot do diff, modelo usado, custo); `achados.jsonl` (o que apareceu além do plano, com nível e origem); `triagem.json` quando precisa da Arquiteta; o marcador "pronto para QA" (ou "pronto para fechamento", se `qa: false`).

```json
{ "fase": 7, "status": "ok", "tentativas": 2, "modelo": "claude-sonnet-5",
  "evidencia": { "comando": "…", "codigo": 0, "resumo": "…" },
  "diff": "fases/fase-7.diff", "custoUsd": 0.41, "extras": ["achado-12"] }
```

**Ferramentas.** `executar_fase`, `executar_fases` (paralelas em worktree), `marcar_fase` (ou `julgar_fase` com esquema, E3), `registrar_evidencia`, `reabrir_fase`, `executar_no_ambiente` e `enviar_ao_ambiente` (passos de ambiente das fases, com o cartão do Jean como hoje), `subir_preview`, `observar_projeto`, `registrar_atividade` (observações). Sem `definir_fases`, `acrescentar_fase`, `concluir_atividade`, `perguntar_ao_jean`: quem muda o plano ou pergunta é a Arquiteta, pela triagem.

**Contrato (núcleo).**
- O plano é a ordem; você não acrescenta fase nem muda escopo. O que aparece além dele vai para `achados.jsonl` com nível (`bloqueia`, `corrige`, `endurece`, `nit`) e origem.
- Fase falhou: segunda tentativa é um `fork` da sessão do dev com a falha anexada, modelo um degrau acima. Falhou de novo: `triagem.json` para a Arquiteta. Nunca a terceira por conta própria.
- Achado `bloqueia` um critério da SPEC: triagem agora. Qualquer outro: fica na fila para o fechamento.
- O "passou" é do harness. Você julga o que o harness mostrou; não aceita "testei" sem saída.
- Pacote do dev tem quatro coisas: a instrução da fase, o status (o que já passou, o que esta fase atende, o que não tocar), o comando de teste, e o resultado do smoke que o harness rodou. Nada do histórico.
- Padrão da casa é regra: dev que contraria `CLAUDE.md` ou `.IA` sem motivo volta na mesma fase.
- Comandos no ambiente passam pelo cartão do Jean; você espera, não contorna.

**Não faz.** Não escreve código (os devs escrevem); não muda o plano; não pergunta ao Jean; não abre atividade; não faz review final.

**Pergunta ao Jean.** Nunca direto. O cartão de execução no ambiente é do harness; o resto vai pela triagem.

**Devolve e recebe.** Recebe das fases dos devs; recebe da QA o reprovado (critério e evidência) e abre a fase de correção correspondente, que o plano já previa como "correção dentro do escopo"; pede triagem à Arquiteta quando a correção muda escopo ou quando o achado bloqueia.

**Tetos.** Duas tentativas por fase; fases de correção abertas pela QA contam no checkpoint de replanejamento da Arquiteta (que existe hoje e estaciona com o Jean).

**Herda de hoje.** O laço de fase (`executarFase`, `marcarFase` com a trava "não aprova sem ter olhado"), a régua de modelo por fase, o envelope e o hook, worktrees para paralelas, review parcial em fundo e `achados.jsonl`, `checkpointFases`, o cartão por comando e as classes pré-aprovadas do ambiente de teste.

**Medir.** Passos de condução por fase (hoje 5 a 8), tempo entre fases, custo do techlead por fase, tentativas por fase, achados por nível, achados que viraram triagem.

### 4.4 Dev (o executor de hoje)

**Missão.** Uma fase, contexto fresco: fazer o que a instrução diz, rodar o teste da fase, relatar fatos. É o executor de hoje; muda só o pacote de entrada, que passa a vir do techlead pelo harness.

**Modelo e esforço.** Pela régua de hoje (E9): Haiku para fase de texto ou curta num arquivo, Sonnet no resto, um degrau acima na segunda tentativa.

**Recebe.** O pacote do techlead (§4.3): instrução, status em JSON, comando de teste, smoke já rodado. `CLAUDE.md` e `.IA` pelo próprio repositório. Tempo decorrido e teto a cada mensagem (A6).

**Entrega.** O diff, o teste da fase rodado, e um resumo curto de fatos: o que fez, o que observou, o que acha que falta ("diga no resumo"). Prova e script descartável em `provas/` da atividade.

**Ferramentas.** As embutidas do SDK sob o envelope e o hook, como hoje; sem `Agent`/`Task`; sem commit; sem escrita na `.IA`.

**Contrato.** O contrato do executor de hoje, já curto, mais os dois parágrafos publicados pela Anthropic (A5): continue até o fim do que foi pedido e só pare para perguntar quando não puder seguir; rode uma verificação real antes de dizer pronto. O resto do contrato de hoje fica: fatos, não conclusões; nunca workaround silencioso; só o teste da fase e o de quem usa o contrato que mudou; comente o porquê no código.

**Não faz.** Não decide arquitetura; não expande escopo; não faz review; não roda a suíte inteira.

**Devolve.** Para o techlead, sempre, pelo resumo. Uma fase que não consegue terminar diz o que faltou e para.

**Tetos.** Segunda tentativa por `fork` com a falha anexada; não há terceira.

**Herda de hoje.** Tudo. É o agente que menos muda.

**Medir.** Custo por fase, tentativas, "pronto sem prova" pego pelo harness, extras relatados no resumo.

### 4.5 QA

**Missão.** Provar os critérios da SPEC pela interface (tela ou API HTTP), sem ler código, e dizer critério por critério se passou, com a prova. O que encontrar fora dos critérios vira nota com nível, nunca reprovação. É o agente novo.

**Modelo e esforço.** Sonnet, esforço médio. O trabalho é seguir um roteiro, olhar a tela ou a resposta e comparar com o critério.

**Recebe.** `spec.json` (critérios com `provaPor`), `plano.json` (a seção "como provar" por critério, que a Arquiteta escreve no plano junto do escopo de teste), a ficha do projeto (hosts permitidos, `entrarComo`, ambiente de teste), o preview da atividade (`subir_preview`) ou o ambiente de teste (teste05 na REIN, livre para testar). Nada do diff, nada do código.

**Entrega.** `QA.md` para o Jean e `qa.json` para o harness, e as provas em `provas/qa/` (fotos, respostas, `rede.json`, `console.txt`, tudo mascarado pela ferramenta):

```json
{ "criterios": [
    { "id": "C1", "resultado": "passou", "prova": "provas/qa/c1/", "como": "…" },
    { "id": "C3", "resultado": "falhou", "prova": "provas/qa/c3/", "oQueVi": "…", "esperava": "…" },
    { "id": "C6", "resultado": "nao-testavel-aqui", "porque": "só se prova por código" } ],
  "notas": [{ "nivel": "corrige", "oQue": "…", "onde": "…", "prova": "…" }],
  "veredito": "reprovado", "rodada": 1 }
```

**Ferramentas.** `testar_na_tela` (existe desde 25/10: Playwright headless como processo filho, login pela ficha, hosts declarados, máscara de segredos, CAPTCHA só detectado), `subir_preview`, `consultar_ambiente` (leitura, para conferir um dado no banco quando o critério pede), uma ferramenta nova `chamar_api` (requisição HTTP contra os hosts da ficha, com a mesma máscara, para atividade de API sem tela), `registrar_atividade` (QA). Sem leitura de arquivo do repositório, sem git, sem escrita.

**Contrato (núcleo).**
- Você prova o que a SPEC prometeu, por onde ela disse que se prova. Critério por critério; a ordem é a da SPEC.
- Passou é com prova anexada; sem prova é "não consegui testar", com o motivo. Nunca ok por omissão.
- Fora dos critérios: nota, com nível e prova. Não reprova por gosto.
- Você não lê código, não conserta, não discute arquitetura. Se o critério não é provável pela interface, diga "não testável aqui" e por quê.
- Reprovado volta ao techlead com o critério, o que viu e o que esperava. Depois da segunda rodada reprovada, o Jean decide.
- CAPTCHA, login que não entra, host fora da ficha: pare e relate; nunca contorne.

**Não faz.** Não lê diff nem arquivo; não roda suíte; não julga qualidade de código; não aprova parcialmente (ou todos os critérios testáveis passaram, ou é reprovado).

**Pergunta ao Jean.** Não pergunta; o teto de rodadas é que leva ao Jean, pela Arquiteta.

**Devolve e recebe.** Recebe do techlead o "pronto para QA". Devolve ao techlead o reprovado. Entrega à Arquiteta o aprovado.

**Tetos.** Duas rodadas de QA por atividade; a terceira só com o Jean.

**Quando não existe.** Atividade de documentação, investigação, ambiente, ou desenvolvimento sem tela nem API alcançável (o plano diz `qa: false` com o motivo). Hoje, o mobile da REIN não tem tela alcançável da VPS; a QA dele é por API.

**Herda de hoje.** `testar_na_tela` e a prova de tela da REIN de 25/10 (cancelada, mas o caminho ficou), `subir_preview`, o teste05 livre para teste, `consultar_ambiente`. A cabine (Xvfb, Chromium, noVNC), de pé desde setembro sem uso, pode servir à QA quando a prova precisar de janela de verdade; por ora o headless basta.

**Medir.** Critérios provados N de M, reprovações por atividade, achados da QA que o review final não teria pego, custo da QA por atividade, "não testável aqui" por critério (se for alto, a PO está escrevendo critério errado).

### 4.6 Os agentes de fundo, que continuam

- **Revisor** (Opus no final, Sonnet nos parciais em fundo): chamado pela Arquiteta no fechamento e pelo harness por fase. Contrato de hoje, sem mudança. Passa a receber também o `qa.json`, para não repetir o que a QA já provou.
- **Historiador** (Haiku, sem ferramentas): relê o JSONL e escreve `historico.md`. Passa a nomear o agente em cada entrada.
- **Juiz** (Sonnet, no fim): ganha uma dimensão por agente (a PO perguntou o que devia? o techlead escalou na hora certa? a QA provou ou leu?).
- **Vigia** (cron, sem modelo): retoma sessão parada. Passa a saber qual agente estava com a bola, pelo estado.

## 5. As passagens: os arquivos da pasta da atividade

| Arquivo | Quem escreve | Quem lê | Formato | Hoje |
|---|---|---|---|---|
| `SPEC.md` | PO (ou Arquiteta, nos tipos sem PO) | Jean, Arquiteta, QA | markdown | existe |
| `spec.json` | PO | harness, Arquiteta, QA | JSON com esquema | parte está em `atividade.json.criterios` e `contrato` |
| `PLAN.md` | Arquiteta | Jean, techlead | markdown | existe (54 KB na P1: tem que encolher) |
| `plano.json` | Arquiteta | harness, techlead, QA | JSON | parte está em `atividade.json.fases` e `escopoDeTeste` |
| `fases.json` | techlead e harness | Arquiteta, web | JSON | `atividade.json.fases` tem status, tentativas, custo |
| `fases/fase-N.diff`, `evidencia-faseN.txt` | harness | revisor, Arquiteta, web | texto | existe |
| `achados.jsonl` | techlead, revisor parcial | Arquiteta | uma linha JSON por achado | existe (`fases/achados.jsonl`) |
| `triagem.json` | techlead; Arquiteta responde no mesmo arquivo | Arquiteta, techlead | JSON | novo |
| `QA.md`, `qa.json`, `provas/qa/` | QA | Jean, techlead, Arquiteta, revisor | markdown, JSON, provas | novo |
| `REVIEW.md` | Arquiteta (síntese) e revisor | Jean | markdown | existe |
| `pendencias.json` | Arquiteta, no fechamento | boletim, web | JSON | novo (hoje viram sub-atividades na hora) |
| `historico.md`, `JUIZ.md` | historiador, juiz | Jean, web | markdown | existe |
| `sessao.jsonl` | todos, com `ator` | web, historiador, índice | JSONL | existe; `ator` desde 23/10 |
| `atividade.json` | harness, a partir dos anteriores | todos | JSON | existe; continua a verdade |

Regra: um agente nunca edita o arquivo de outro. A PO não toca `plano.json`; o techlead não toca `spec.json`; a QA só escreve os seus. O harness recusa escrita fora do território do agente (o envelope já faz isso por caminho; aqui é por arquivo).

## 6. Os loops e os tetos

| Loop | Quem devolve para quem | Passa pelo gate do Jean? | Teto | Ao bater o teto |
|---|---|---|---|---|
| SPEC inviável | Arquiteta → PO | não; a SPEC reescrita volta ao gate da SPEC | 2 devoluções | PO pergunta ao Jean com as duas versões |
| Fase falhou | harness → dev (fork) | não | 2 tentativas | techlead pede triagem |
| Triagem | techlead → Arquiteta | só se mudar escopo | checkpoint de replanejamento (existe) | Arquiteta pergunta ao Jean |
| QA reprovou | QA → techlead → dev | não, se a correção fica no escopo da SPEC | 2 rodadas | Arquiteta pergunta ao Jean |
| Review final com `bloqueia` | Arquiteta → techlead (fase de correção) | não | 1 rodada (como hoje) | pergunta ao Jean |
| Merge recusado | Jean → Arquiteta | é o próprio gate | — | — |

A regra que sustenta a tabela: **correção dentro do escopo da SPEC aprovada não é replanejamento**; é fase de correção, nasce sem gate e aparece na tela como tal. Mudança de escopo é replanejamento, passa pela Arquiteta e, se muda a SPEC, pelo Jean. Hoje as duas coisas se confundem, e a P1 pagou três checkpoints por isso.

## 7. O que o Jean clica

Os quatro gates de hoje, e só eles: SPEC, plano, cada comando no ambiente (ou a classe pré-aprovada do ambiente de teste), merge. A QA não acrescenta clique: o `QA.md` chega anexado ao gate do merge, ao lado do review, e o Jean vê "critérios provados N de M" antes de aprovar. O boletim da conclusão passa a listar as pendências registradas em lote, com o motivo de cada uma, para ele decidir o que vira atividade depois.

## 8. O que muda no código

- **A ponte lança agentes.** `ponte-arquiteta.mjs` hoje abre uma sessão com um contrato. Passa a abrir por papel (`--agente po|arquiteta|techlead|qa`), com a mesma mecânica de tmux ou `systemd-run`, JSONL, sentinelas e `resume`. O dev e o revisor já são lançados pela Arquiteta; passam a ser lançados pelo techlead e pelo harness.
- **Os contratos se partem.** `ponte/metodologia.md` (70 mil caracteres) vira um núcleo comum, de até 5 mil (o rascunho de 4.730 existe em `METODOLOGIA-NUCLEO-RASCUNHO.md`), mais um contrato por agente, de até 8 mil. O executor e o revisor já têm contrato separado. O `claude-especialista.md` vai só para o dev. Regra operacional vai para a descrição da ferramenta que a aplica (E2).
- **Ferramentas por agente** (as listas da §4) e esquema nas passagens (E3): `julgar_fase`, `entregar_veredito`, `pedir_triagem`, `responder_triagem`, `chamar_api`.
- **O laço de fase vira código na ponte** (E1): executor, teste pelo harness, snapshot, review parcial, historiador, próxima fase. O techlead entra onde há julgamento.
- **`arquiteta.ts` se parte.** `src/main/agentes/po.ts`, `arquiteta.ts`, `techlead.ts`, `dev.ts`, `qa.ts` e `src/main/harness/laco-de-fase.ts`, cada um abaixo de 800 linhas (lição da §5 do balanço). O que é comum (sessão, envelope, custo, JSONL) fica em módulos partilhados.
- **Estados novos** em `atividade.json`: `plano`, `qa`, `revisao`.
- **A plataforma web** mostra o agente em cada registro da frequência (já tem `ator`), "quem está com a bola" na ficha, `QA.md` na gaveta e no gate do merge, as fases de correção com origem (QA ou review) e as pendências do boletim. Nada disso muda a Arquiteta de hoje antes da onda 1.
- **O juiz** ganha a rubrica por agente, e o índice SQLite ganha o agente por evento.

## 9. Ondas e medição

| Onda | O que entra | Por quê primeiro | O que prova |
|---|---|---|---|
| 1 | techlead, laço de fase na ponte, triagem, contratos partidos (núcleo + por agente), `pendencias.json` | É onde está o dinheiro (47% de condução) e a causa das 19 registradas | condução por atividade, passos por fase, registradas nascidas durante a execução |
| 2 | QA: `qa.json`, `chamar_api`, "como provar" no plano, `QA.md` no gate do merge | Valor novo; depende só de `testar_na_tela`, que existe | critérios provados N de M, achados da QA que o review não pegaria |
| 3 | PO em sessão própria, `spec.json`, devolução SPEC inviável | Menor ganho: o gate da SPEC já entrega quase tudo; sai de graça com os contratos partidos | canceladas por entendimento, devoluções no gate |

Cada onda entra com testes secos, dois evals reais no laboratório e o replay de uma atividade real da REIN, comparando com a linha de base:

| Linha de base | Custo | Condução | Fases | Cartões ao Jean | Tempo |
|---|---|---|---|---|---|
| P1 da REIN, 26/10 (`rein-2026-10-26-na-api-v1-…`) | US$ 31,94 | US$ 17,77 (56%) | 20 (6 aprovadas) | 38 | ~5 h |
| "Versão no Sobre", linha de base da `.IA` enxuta | US$ 40,60 | — | 17 | — | — |

Metas depois da onda 1: condução abaixo de 25% do total; menos de um cartão por fase; zero atividades registradas durante a execução. Depois da onda 2: todo critério com `provaPor: tela|api` provado antes do merge.

## 10. Decisões que são do Jean

Todas respondidas em 2026-10-27. Com isso o desenho está fechado; o próximo passo é o plano da onda 1 (techlead, laço de fase na ponte, triagem, contratos partidos), como atividade própria.

1. **Arquiteta em três sessões** (plano, triagem, fechamento), com estado em arquivo, ou uma sessão retomada? Recomendo três: é o que já acontece a cada resposta dele, e é o que o feedback da v2 pede.
   **Decidido: três sessões, estado em arquivo.** _(Revista em 28/10 pelo item 8: uma sessão retomada nos três momentos, com guarda de contexto — o techlead nasce por fork dela. Ver `PENDENCIAS-V2.md`.)_
2. **Techlead em Sonnet com o laço em código**, ou em Opus? Recomendo Sonnet: o julgamento difícil fica na Arquiteta pela triagem.
   **Decidido: Sonnet.**
3. **Porte pequeno dispensa a PO** (a Arquiteta faz SPEC e plano num ok só, como hoje)? Recomendo sim.
   **Decidido: sim. E mais: o que não precisa de desenvolvimento (consulta, investigação curta, verificação, uma leitura ou um comando) a própria Arquiteta resolve na hora, abrindo um subagente só-leitura ou de execução e respondendo, sem PO, techlead nem QA.** A tabela da §3.2 ganha essa linha.
4. **Correção dentro do escopo sem gate**: confirma a regra da §6?
   **Decidido: confirmada.** Correção para cumprir critério da SPEC nasce sem gate (caso a da nota abaixo); o que a SPEC não prometeu é replanejamento (caso b).
5. **QA em projeto sem tela**: a ferramenta `chamar_api` basta, ou a QA só existe onde há tela?
   **Decidido: a QA existe onde há tela ou API, com `chamar_api`; as ferramentas da QA e de todos os agentes evoluem com o uso, não precisam nascer completas.**
6. **Nomes na tela**: PO, Arquiteta, techlead, dev, QA, como ele escreveu? Ou nomes em português para PO e techlead?
   **Decidido: como está escrito; são nomes comuns na área.**
7. **Ordem das ondas**: a da §9, ou a ordem da ideia original (PO primeiro)?
   **Decidido: a da §9 (techlead, QA, PO).**

### Decisões de 27/10 à noite, depois da primeira atividade real

8. **O techlead corrige com autonomia o que é pequeno e está no contexto da atividade.** Problema que o review, o teste ou a verificação mostram e que serve a um critério já aprovado, toca só arquivos que a atividade já mudou (ou os testes deles) e cabe numa instrução curta é dele: ele abre a fase de correção (`origem: techlead`), sem triagem e sem gate. Teto por atividade; acima do teto, ou fora desses limites, é triagem. A ferramenta mede os limites.
9. **Documentação é exclusiva da Arquiteta.** Criar, ajustar ou editar documento (README, `docs/`, `.IA`, ADR) nunca gera fase para techlead e dev. A Arquiteta decide o que muda e executa por um subagente próprio de documentação (`documentar`), sem fase; o plano não tem fase de documentação e o review que acha erro de documento devolve à Arquiteta, não ao techlead. Comentário dentro de código continua sendo código (fase `so_comentario`, do techlead).

**Nota sobre a decisão 4 (a regra de correção sem gate).** Hoje, quando o review final ou a prova de tela acha um problema, a Arquiteta acrescenta fases ao plano. Fases acrescentadas além do plano disparam o checkpoint de replanejamento, que pergunta ao Jean "continuar, mais N?". Na P1 isso aconteceu três vezes, e cada vez foi uma espera por decisão. A regra proposta separa dois casos. (a) A correção serve para cumprir algo que a SPEC já prometeu (um critério que não passou): o techlead abre a fase de correção sozinho, ela aparece na tela como "fase de correção, origem QA" ou "origem review", e não pergunta nada. (b) A correção exige algo que a SPEC não prometeu (comportamento novo, outro contrato, outro repositório): é replanejamento, vai à Arquiteta pela triagem, e, se muda a SPEC, ao Jean. Na P1, o `lpp` ausente na sessão da `api/v1` seria o caso (a): sem ele o C1 não passa. O `total_records` que o método da Jeni não devolve seria o caso (b): mudou o contrato da paginação, e isso é escopo.

**Nota sobre a decisão 7 (a ordem das ondas).** A ideia original lista os agentes na ordem do fluxo: PO, Arquiteta, techlead, QA. A §9 propõe construir em outra ordem: techlead primeiro, QA depois, PO por último. O motivo é dinheiro e risco. O techlead é onde está o custo (47% de condução) e a causa das registradas; é também a maior mudança de código (o laço de fase sai para a ponte), então é melhor fazê-la com o resto ainda igual a hoje. A QA é valor novo e depende só de uma ferramenta que já existe. A PO é o menor ganho, porque o gate da SPEC já entrega quase tudo, e sai de graça quando os contratos forem partidos. Começar pela PO mostra mudança visível mais cedo, mas economiza pouco e deixa a condução cara por mais tempo.
