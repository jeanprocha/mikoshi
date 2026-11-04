# Avaliação: as 3 últimas atividades reais da REIN e os prompts delas (04/11)

Atividades: **Serviço** (2.1 + 3.3), **Pedido** (o texto da 2.1) e **Dados fictícios**. As rodadas de teste de 02/11 ficaram de fora: param na SPEC.

Fontes: `npm run medir`, os eventos `sessao.jsonl`, os 60 prompts da pasta `prompts/` (a estrutura de todos; o texto de um ou dois por papel) e as sessões do chat.

Limites:
- Os valores em US$ são estimativas pelo preço da API. O do chat vem do evento `turno-fim`, que nenhum relatório mostrava.
- As economias são contas minhas, e parte delas se sobrepõe. Só uma atividade real mede de verdade.
- O peso das ferramentas foi medido de forma indireta (§2, item 2).

## 1. Os números

| | Serviço | Pedido | Dados fictícios | Meta (PENDENCIAS §1) |
|---|---|---|---|---|
| Custo | US$ 92,90 | US$ 10,18 | US$ 7,80 | ≤ 15 |
| Condução | 53% | 56% | 62% | ≤ 25% |
| Fundo (historiador, juiz, documentador) | US$ 6,39 | US$ 1,34 | US$ 0,93 | — |
| Chat da atividade (fora do total) | **US$ 91,16** | ~US$ 0,56 | ~US$ 2,40 | — |
| Trabalho sem espera | 4h55 | 38 min | 22 min | ≤ 60 min |
| Esperando o Jean | 22h19 (82%) | 35 min | 6h54 | — |
| Cartões ao Jean | 26 | 2 | 4 | ≤ 4 |
| Recusas de ferramenta | 81 | 6 | 4 | ≤ 6 |
| Custo do dev | US$ 28,32 | US$ 0,54 | US$ 0,38 | — |

**A leitura principal:** a atividade Dados fictícios teve US$ 0,38 de dev e custou US$ 7,80. Existe um piso de condução, e ele não depende do tamanho do trabalho.

## 2. Onde o dinheiro vaza, com a causa

| # | Vazamento | Medida | Causa | Economia estimada no Serviço |
|---|---|---|---|---|
| 1 | **Retomar uma sessão fria reescreve o contexto inteiro no cache** | 19 reescritas acima de 50 mil tokens, na Arquiteta e no techlead: US$ 24,70. Na Arquiteta são US$ 19,13, ou 67% do custo dela. Cada triagem pagou até US$ 2,19 só para abrir | O cache expira enquanto o cartão espera, ou o contrato do momento muda. A retomada acontece mesmo assim (item 8 de 28/10, `decidirSessaoDaPerna`). As 6 triagens custaram US$ 16,65 | ~US$ 15 (junto com o item 3) |
| 2 | **Todas as 48 ferramentas vão em toda perna** (medido depois, ver §11) | Os esquemas somam 181 mil caracteres (~53 mil tokens). A PO abre com 84 mil tokens, embora use 9 ferramentas (~10 mil). PO e Arquiteta, e também QA e techlead, compartilham o mesmo início de 62 mil tokens | Evidência indireta: se a lista fosse por papel, esse início não seria igual. O bloqueio por `disallowedTools` impede a chamada, mas não parece reduzir o que é enviado. **Confirmar primeiro** | ~US$ 9. Nas pequenas, ~15% |
| 3 | **O techlead nasce por fork com o contexto do plano** | Nasce com 209 mil tokens e chega a 427 mil, média de 270 mil. A leitura de cache é ~60% do custo dele (US$ 17,49). Mesmo assim fez 28 `observar_projeto` | O fork foi feito para evitar reler, e não evitou | ~US$ 6 |
| 4 | **A compactação nunca roda** | 0 compactações nas 3 atividades e no chat | A conta de 28/10 supõe janela de 200 mil. O contexto passou de 400 mil sem compactar, então a janela real é maior e o gatilho nunca chega | Viabiliza 1 e 3 |
| 5 | **O chat chegou a 679 mil tokens** | 68 turnos, 376 chamadas em Opus, 137 milhões de tokens lidos. O turno passou de US$ 0,11 a ~US$ 2. 303 Bash | Sem teto de contexto, e o custo não aparece em nenhum relatório | ~US$ 55 |
| 6 | **A nova tentativa sobe para Opus mesmo quando a falha é de texto** | Fases 4 e 5: da segunda à quinta tentativa com o dev em Opus, várias só para trocar comentário | `modeloSugeridoParaFase` não olha o motivo da falha | ~US$ 3 |
| 7 | **O historiador chama modelo 104 vezes** | US$ 6,19 só no Serviço | Escreve a cada marco; o `historico.md` é pouco lido | ~US$ 5 |

**O chat valeu o custo.** Ele e o Jean barraram planos com defeito real: `numtemp` no lugar do id da OS, `lojaDaRequisicao` indo ao ar, passo sobre pasta apagada, republicação sem novidade. O problema é o contexto, não o modelo. Trocar para Sonnet pode custar justamente essa revisão, por isso não recomendo por enquanto.

## 3. Onde o tempo vaza

| O que parou | Minutos no Serviço |
|---|---|
| 15 cartões de comando e publicação | 516 |
| SPEC e plano (com uma devolução) | 401 |
| Perguntas da Arquiteta | 271 |
| Reload, feito à mão pelo Jean (2 cartões) | 119 |
| Merge (com uma devolução) | 33 |

Nas 4h55 sem espera: modelo 2h15, ferramentas 2h39 (fases 1h48, `observar_projeto` 35 min, review 12 min).

**O mesmo ponto que encarece, atrasa:** cada espera longa esfria o cache, e a retomada seguinte paga de novo.

## 4. O que os prompts mostram

| Papel | Tamanho | Problema |
|---|---|---|
| **Dev** | 20 a 55 KB | Os 23 prompts levam "O que o Claude Code sabe fazer" (~9 KB, conferido em 31/08), que fala de skills, subagentes e worktrees. O contrato ao lado diz "você não tem subagente" |
| **Dev** | | Regras velhas nos 23: "o review é a fase de teste, no fim do plano"; `REGRAS-NEGOCIO` (saiu da `.IA`); "quem decide é a arquiteta, na etapa de documentação" (agora é o documentador) |
| **Dev** | 37 a 42 KB | As tentativas 3 a 5 da fase 4 reenviam o pacote inteiro para trocar um comentário. Uma correção cabe num pacote curto |
| **Triagem** | 32 a 34 KB | Traz o mapa de testes, os acessos, as últimas atividades e as chamadas ao ambiente. O que importa é a triagem e as fases (6 KB) |
| **PO** | 34 a 41 KB | Traz o mapa de testes (2,7 KB) e as chamadas ao ambiente (2,6 KB), que ela não usa |
| **Todos** | | "As últimas atividades": 3 das 6 entradas são rodadas de teste "(sem resultado registrado)" |
| **Todos** | | O `CLAUDE.md` da REIN ainda diz "merge por pull request" no Ctrle, contra a decisão em vigor. A atividade que corrige isso está registrada desde 03/11 |
| **Ferramentas** | 181 KB | `definir_fases` tem 15 KB, `acrescentar_fase` 12 KB, `aprovar_spec` 10 KB, `concluir_atividade` 9 KB, `revisar_mudanca` 9 KB, `julgar_fase` 8 KB. Repetem o contrato |

## 5. Erros e decisões

| Atividade | O que aconteceu | Custo | O que evita |
|---|---|---|---|
| Serviço | Rastros: 5 tentativas nas fases 4 e 5, 6 triagens | ~US$ 30 | Lote de 04/11 (itens 1 e 2) |
| Serviço | 3 planos barrados: id trocado, grupo de preço errado, passo sobre pasta apagada | horas | Regra nova no plano; **a conferência devia ser do techlead, não do Jean** |
| Serviço | 2 rodadas de QA contra código velho | US$ 2 e a prova inteira na mão do Jean | Lote de 04/11 (item 4) |
| Serviço | QA não provou C2, C6 e C7: catálogo pequeno e 401 na api/v1 | prova manual | p-5 e 2.4 das pendências, ainda abertas |
| Serviço | 4 recusas no `julgar_fase` em fases de medição (pede diff e padrões) e 7 falhas de `testar_na_tela` | voltas de modelo | Medição dispensa o que não tem; `data-testid` (3.12) |
| Serviço | O teto de 5 fases juntou tudo: as fases 4 e 6 somaram 326 chamadas e US$ 17,84 | dev caro | Avisar quando uma fase cita arquivos demais |
| Pedido | US$ 10,18 para escrever um texto, com 15 observações | evitável | Lote de 04/11 (item 16) |
| Dados fictícios | A documentação da atividade anterior ficou na árvore e travou o plano | 144 min | **Vai repetir: ver §6** |

## 6. Dois problemas abertos agora

1. **O clone do Ctrle está sujo.** O documentador deixou `docs/.IA/ARMADILHAS.md` e `docs/.IA/README.md` em stage, e o commit foi recusado porque ali só se escreve em `api/v1`. **A próxima atividade (2.2 lojas) deve parar no plano por árvore suja**, como aconteceu na Dados fictícios.
2. **A documentação do Serviço se perdeu.** Api: estourou o teto de 240 s. Ctrle: commit recusado. Web: pulado. Ninguém avisou o Jean. As notas continuam em `observacoes/para-documentar.md` (11,6 KB).

## 7. Melhorias por frente

### Chat na web
- Mostrar o custo do chat, que hoje não é registrado.
- Teto de contexto: acima de ~150 mil, sessão nova com o resumo das notas dele.
- Aviso do acompanhamento já com o cartão, o comando e o diff, para reduzir o Bash por turno.

### Fluxo da Arquiteta
- Retomar só com o cache vivo ou contexto pequeno; senão, sessão nova com as decisões do plano.
- Triagem com prompt curto: a própria triagem e as fases.
- **Caminho curto para atividade pequena:** uma fase não precisa de 4 pernas e 3 prompts de 30 a 40 KB.

### Agentes
- Techlead sem fork, conferindo cada parâmetro do plano contra o código antes do cartão.
- Dev: tentativa por guarda ou texto não sobe de modelo e leva pacote curto.
- Contrato do dev sem as regras velhas e sem o bloco do Claude Code.
- QA: resolver o login da api/v1 (p-5).
- Historiador só nos marcos, sem modelo quando o fato já está no evento.

### Ferramentas
- Enviar só as ferramentas do papel.
- Encurtar as descrições maiores, deixando a regra no contrato ou na recusa.
- `julgar_fase` sem exigir diff e padrões em fase de medição.
- Implementar as classes pré-aprovadas (0.6 e 4.2), decididas em 28/10 e ainda não feitas.
- O "Rodei" entra no índice como `leitura`; deveria ser `escrita`.

### Agilidade
- Publicações de teste aprovadas de uma vez, no ok do plano.
- `sudo` sem senha só para o reload (0.7).
- Receita do `teste05` e pasta de prova da homologação (1.61 e 1.62).

### Documentação
- Documentador: falha avisa o Jean e tenta de novo; teto proporcional às notas; o que é do Ctrle vai para a `.IA` da Api, como manda o padrão; nunca deixar stage para trás.
- Prompts sem rodadas de teste nas últimas atividades.
- Rodar a atividade já registrada que corrige o `CLAUDE.md` da REIN.
- Pendências que viram atividade: as 9 pastas mais novas de `~/atividades` estão só registradas, entre 47 no total. Falta uma triagem periódica.

## 8. Cruzamento com a PENDENCIAS-V3

| Pendência | Situação à luz desta avaliação |
|---|---|
| 0.6 e 4.2, classes pré-aprovadas | Decidido em 28/10 e não implementado. É o maior ganho de tempo disponível |
| 0.7, `sudo` do reload | Aberto. Custou 119 min nesta atividade |
| 1.61 a 1.63 | Abertos (lote de 04/11) |
| 2.2, tetos de tamanho | Ainda há recusas por tamanho (`pedir_triagem`, `responder_triagem`, `registrar_atividade`), mas caíram muito |
| 2.3, custo da Arquiteta | **Causa nova:** a meta de US$ 4 não sai sem resolver a retomada fria. Mexer no fechamento não basta |
| 2.4 e 3.11 (p-5), QA contra o real | Repetiu: C6 e C7 sem prova. Sobe de prioridade |
| 2.6, Api antes do Web | Aplicável às próximas; não medido aqui |
| 3.5, decisões em vigor | Repetiu: `CLAUDE.md` contraditório em todo prompt de condução |
| 3.12, `data-testid` | Repetiu: 7 falhas de `testar_na_tela` |
| 4.1, provas como origem do envio | Repetiu: script de prova no servidor |
| 4.3, registro | Repetiu: `plano.json` sem a fase da QA, ainda explicado no `medir` |
| 4.10, historiador | Amplia: além da duplicação, o custo de US$ 6,19 |

**Novos, fora da lista:** itens 1 a 7 da §2, os dois problemas da §6, o bloco do Claude Code e as regras velhas do dev, e o caminho curto.

## 9. Ordem proposta

- **Agora:** limpar o clone do Ctrle e refazer a documentação do Serviço (§6).
- **Onda 1, sem decisão do Jean, a partir do lote de 04/11:**
  - confirmar e aplicar as ferramentas por papel;
  - limpar os prompts;
  - tentativa sem subir modelo;
  - corrigir o documentador;
  - historiador por marcos;
  - medição no `julgar_fase`;
  - custo do chat visível.
- **Onda 2, com decisão do Jean:** ver §10.
- **Medir:** a 2.2 (lojas) como régua, contra o Serviço.

## 10. Decisões do Jean

1. **Rever o item 8 de 28/10 (uma sessão só, techlead por fork)?** Recomendo: retomar só com o cache vivo ou contexto abaixo de ~100 mil; senão, sessão nova com as decisões do plano. O risco é reler mais; os números dizem que compensa.
2. **Publicação em `homologacao` e `teste05` aprovada no ok do plano?** Recomendo que sim, só nesses dois ambientes de teste. Merge, SPEC e plano seguem como cliques dele. Muda a regra de 22/10, que inclui o Executar.
3. **Teto de contexto no chat, com sessão nova acima de ~150 mil?** Recomendo que sim, mantendo o Opus.
4. **Pedir à Rein o `sudo` sem senha só para o reload?** Recomendo que sim.

## 11. O que foi decidido e aplicado depois (04/11)

O Jean escolheu o caderno em vez da sessão única (a simulação deu US$ 42 a US$ 132 para a sessão única no Serviço, contra US$ 18,73), e aprovou a onda 1, a publicação no ok do plano e o teto do chat.

- **Ferramentas:** medição real em Haiku com 12 ferramentas. `disallowedTools` e `allowedTools` mantêm 13.924 tokens; `.disable()` no servidor reduz para 4.673. Agora cada perna liga só as dela.
- **Caderno:** `caderno.md` por atividade, com `anotar_no_caderno`. Vai na abertura de PO, Arquiteta e techlead. A plataforma anota sozinha as respostas do Jean, as decisões do plano e as da triagem.
- **Sessões:** sem fork; retoma só com cache vivo (30 min) e contexto até 100 mil tokens.
- **Prompts:** sem o bloco do Claude Code e as regras velhas no dev; a PO sem mapa de testes e sem chamadas ao ambiente; triagem, revisão e fechamento só com o que usam; sem rodadas de teste nas últimas atividades.
- **Modelo:** só teste vermelho sobe o degrau.
- **Fase de medição:** pode nascer no plano, e o `julgar_fase` não exige padrões nela.
- **Historiador:** a seção da fase sai dos eventos, sem modelo.
- **Documentador:** teto proporcional às notas, nada fica em stage, falha avisa o Jean, e o que é de repositório restrito vai para o dono.
- **Publicação:** ambiente com `publicaNoOkDoPlano` na ficha roda o plano sem cartão depois do ok do plano, e o cartão do plano avisa. Fora disso, segue com cartão.
- **Chat:** acima de 150 mil tokens, escreve a passagem e segue em sessão nova, com o Opus. O `medir` mostra o custo do chat. Na tela não, porque o Jean tirou o custo do rodapé do chat.

**Ficou de fora:** encurtar as descrições das ferramentas maiores e o pacote curto de nova tentativa do dev. Com as ferramentas por papel, ficam para depois da medição na 2.2.
