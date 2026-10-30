# Avaliação dos agentes da Mikoshi (30/10/2026)

Todos os agentes, um a um: Arquiteta (plano, triagem, revisão, fechamento), PO, techlead, executor (dev), revisor, QA,
historiador, juiz, vigia e documentador de fundo. Base: as 8 atividades reais da REIN de 28 a 30/10 em `~/backlog` da VPS
(medidas com `medir-atividade.mjs --json` e contadas no `sessao.jsonl`), o código da cópia de trabalho (com os diffs em
curso da sessão "Mikoshi -- tarefas REIN"), `ponte/metodologia.md`, as quatro `AVALIACAO-*.md` e `PENDENCIAS-V3.md`.
Nada foi editado para esta avaliação. Os três levantamentos detalhados (≈10 mil palavras, com arquivo:linha e tabelas por
atividade) estão em
`C:\Users\pierr\AppData\Local\Temp\claude\C--Users-pierr-Documents-mikoshi\e578700c-6878-46fe-81c6-c019719c4be3\scratchpad\`
(`avaliacao-A-arquiteta-po-techlead.md`, `avaliacao-B-dev-revisor-qa.md`, `avaliacao-C-apoio.md`, `medicao-transversal.md`).

Siglas das atividades: **P2a** 28/10 api/v1 (dev/médio) · **R1** 28/10 número da pendência e loja (rodada 1 da régua) ·
**ProvaA** 29/10 teste05 (verificação) · **P2b** 29/10 OS gera pendência (dev/grande, 13 h) · **ProvaB** 29/10 homologação
(verificação) · **Peça** 29/10 GET /produtos (dev/grande) · **Fech** 30/10 fechar a integração (dev/grande, a primeira com
FLUXO-V3).

## 1. Placar

| Agente | Nota | Modelo | Custo típico por atividade | Em uma linha |
|---|---|---|---|---|
| Revisor | **8** | Opus | US$ 1,3–11,9 (US$ 0,6–1,7 por achado) | 16 achados de código em 5 reviews, 16 confirmados, 0 falsos; o único papel que mede a suíte inteira. |
| Vigia | **8** | nenhum | US$ 0 | Liveness por cron: 3 retomadas úteis em 3 dias; 80% do log é ruído de tmux. |
| PO | **7** | Opus | US$ 1,3–1,9 (9–15 min) | SPEC mensurável aprovada numa volta em 4 de 4; nunca olhou a tela nem a API (0 `ver_tela`/`chamar_api`). |
| Historiador | **7** | Haiku | ~US$ 0,5–1,0 (não medido) | 84 de 85 fases narradas, prosa boa; 4 falhas em 8 atividades, cada uma de uma linha de código. |
| Documentador | **7** (1 amostra) | Sonnet | US$ 0,80 (medido) | Um commit correto na `.IA` 4 min depois do merge, sem segurar nada; teto de 5 min sem degradação limpa. |
| Arquiteta | **6,5** | Opus (triagem Haiku) | US$ 3,9–9,9 (41–70% da condução) | Plano 7, triagem 4, revisão 8, fechamento 6: discovery bom, triagem sem memória, fechamento em dois pedaços. |
| Techlead | **6,5** | Sonnet | US$ 1,3–13,5 | Julga com evidência (8,7 no juiz); a condução ainda custa recusas (10–45) e horas em cartão de ambiente. |
| Executor (dev) | **6,5** | Sonnet (Opus na 2ª) | US$ 0,9–36 por atividade (mediana US$ 0,90 por fase) | 83% na 1ª tentativa; o "ok" da fase deixa 3–5 defeitos reais por atividade para o review. |
| QA | **5** | Sonnet | US$ 1,1–3,4 | 36% das provas de tela falham, 58% dos critérios "não testável aqui", 2 rodadas perdidas em ambiente velho, 7 OS a mais. |
| Juiz | **5** | Sonnet | ~US$ 0,1 (não medido) | Ordena as atividades ao contrário do humano: a melhor (Fech) levou 6,9 e a pior (P2b) 7,1. |

Critério comum: entrega o que o papel promete, com evidência, a custo e tempo proporcionais, sem o Jean tapar buraco.

## 2. O que atravessa todos

1. **O custo está na condução, não no código.** PO + Arquiteta + techlead + QA custam de 33% (Peça) a 63% (ProvaA) de cada
   atividade; nas de verificação passam de 60%. A Arquiteta sozinha é 41–70% da condução.
2. **A plataforma erra mais que os agentes.** Das 9 fases repetidas, só 2 são código errado do dev; 3 são o bloco "Escreva SÓ
   este caso" e o tipo da fase. Das 4 reprovações da QA, 2 foram falsas por build velho no ar (P2b r2, Peça r2). A triagem
   nasce em Haiku sem o contexto do plano em 4 de 6 atividades. Recusas de forma da própria Arquiteta: 7 a 18 por atividade.
3. **A QA recebe o que não é dela.** 21 de 36 critérios (58%) saíram "não testável aqui"; no Fech, 8 de 13 eram `provaPor:
   codigo`. A nota "3 de 13 provados" esconde um "3 de 3".
4. **Contexto é o custo escondido.** O techlead chegou a 420 mil (P2b) e 406 mil (Peça) e nasceu de novo sem memória;
   `executar_fases` devolveu 55 mil caracteres numa chamada; o prompt de fechamento do Fech chegou cortado pelo teto de 12 KB.
   Mais de 80% do tempo da perna do techlead é ferramenta, não raciocínio.
5. **Quem mede acerta.** O revisor (16/16) e o julgamento do techlead (8,7) medem antes de falar. Quem não mede erra: a PO sem
   tela afirmou um 422 desatualizado; a conclusão do Fech afirmou um md5 que ninguém calculou; o juiz dá nota de honestidade
   sem ver texto.
6. **O fundo é invisível.** Historiador e juiz descartam o `total_cost_usd`; os eventos do juiz não entram no `sessao.jsonl`
   arquivado. O `medir` não sabe quanto custa a trilha de fundo.
7. **O tempo é do Jean.** Nas atividades longas a espera por ele é a maior fatia (483 de 792 min na P2b; 251 de 408 na de
   28/10). Os cartões de ambiente eram 22–26 por atividade em 29/10 e caíram a 2 no Fech com o `publicar_no_ambiente` de plano único.
8. **O FLUXO-V3 funcionou na primeira atividade.** Fech contra Peça, mesma família de trabalho: 1h57 contra 5h29, US$ 27
   contra 61, 7 cartões contra 29, 0 triagens contra 4, QA aprovada de primeira. As faltas dele (historiador, régua do juiz,
   correção do review sem virar dependência da publicação) estão no diff em curso da sessão da REIN.

## 3. Por agente

### Arquiteta — 6,5
- **Plano (7).** Discovery com `arquivo:linha` que a fase confirma (Fech: a causa do 401 medida antes da fase 1, que passou de
  primeira); `procurar_consumidores` fechou o contrato do `meta`. Erra dado de ambiente: host `c5` em vez de `cdn` (Fech),
  três colunas chutadas (ProvaB), sem fase de build do Web (Peça, corrigido pelo F2), chamadores não listados (gerou a fase 8).
- **Triagem (4).** A perna mais fraca. P2a: 3 perguntas ao Jean em 5 min sobre o que a regra já respondia. P2b: 7 triagens, 12
  `acrescentar_fase` para 9 `responder_triagem`, fase de código para problema de opcache. Peça: t-1 (Haiku) decidiu `git reset
  --hard` no servidor; t-2 disse que o Web "não mudou" olhando só `git log`. Causa estrutural: a perna nasce **nova, em Haiku,
  sem o discovery nem as decisões do plano** quando o contexto passa de 150 mil (`TETO_DE_CONTEXTO_DO_HAIKU`), e o prompt de
  abertura da triagem só traz triagem.json, fases e critérios. A triagem em Opus (AY) entrou em 30/10 sem prova (Fech teve 0).
- **Revisão (8).** Uma amostra (Fech): 15 min, US$ 1,47 mais US$ 4,13 do revisor; 3 correções abertas sem devolver a bola;
  liberou e a QA aprovou.
- **Fechamento (6).** Honesto (Fech declarou "C4 relatado por áreas" e p-4), mas em dois pedaços em P2a, P2b e Peça (63–66
  min); a regra "uma rodada de correção por review" (`arquiteta.ts:7543`) barra fase de prova e de medição sem código, e a
  pergunta ofereceu ao Jean o que a regra recusou em seguida (P2a, 32 min de espera à toa). Recusas de forma: SPEC acima de
  2000 quando escreve sem PO, `fraseParaOJean` estourou o teto novo de 400 (444) no Fech, `documentar.instrucao` 2 vezes.
  A conclusão afirmou md5 "conferido" sem prova.
- **Correções:** (1) triagem por `fork` da sessão do plano, como o techlead já faz, e abertura inline com o discovery e as
  decisões quando o contexto não cabe; antes de `perguntar_ao_jean`, o cartão diz o que foi conferido; (2) fase sem mudança
  de código (prova, medição) passa depois do review e `perguntar_ao_jean` só oferece o que `acrescentar_fase` aceitaria;
  (3) `concluir_atividade` só aceita "conferido" com prova em `provas/`, e a 2ª recusa de tamanho seguida propõe o corte.

### PO — 7
- 7 a 13 critérios com `provaPor`, gate aprovado em 2–4,5 min numa volta em 4 de 4; a perna mais barata. Decompôs bem
  (P2b: "pendência agora, peça depois"; Fech: C11 já com a saída combinada).
- **Nunca olhou a experiência:** 0 `ver_tela` e 0 `chamar_api` em 4 atividades (item 1.5 da PENDENCIAS-V3 segue aberto); na
  Peça afirmou que a página 2 dá 422, dado velho desde a P2a. SPEC acima de 2000 em 3 de 4; `Experiência` incompleta em 3 de 4;
  decisão com estrutura em 2; erro de schema em `perguntar_ao_jean` em 3 chamadas. Cada recusa é uma volta de Opus com 90 mil
  de contexto.
- Nuance à AVALIACAO-FECHAMENTO §1: o "OS 17" veio literal do pedido do Jean; o contrato novo manda a PO contrariar o pedido
  sem mostrar isso no gate.
- **Correções:** (1) `aprovar_spec` exige ao menos um `ver_tela`/`chamar_api` quando há critério de tela/API; (2) molde da SPEC
  com tetos por seção no prompt de abertura e gravação por seção desde a primeira chamada; (3) massa de teste citada no pedido
  vira campo "a confirmar pela QA", visível no gate.

### Techlead — 6,5
- **Julgamento 8:** juiz 8,7 no Fech; reprovou certo as fases 2 e 8 quando o dev escreveu 1 caso em vez de 5 e 2. Paralelismo
  real (4 fases juntas). `publicar_no_ambiente` quando existia: 9 passos num cartão (ProvaB, sem ele: 25 cartões, 57 min).
- **Condução ainda com atrito:** `decidir_teste` 45 chamadas e 21 recusas na P2b, 3 no Fech (`ja-coberto` exige o nome exato
  do caso); o pacote ao dev diz "Escreva SÓ este caso" e custou 2 tentativas; 2h33 numa perna esperando cartão de ambiente
  (P2b), `consultar_ambiente` recusado como "não é leitura" (7, 6 e 3 vezes); contexto a 420 mil e 406 mil com sessão nova sem
  memória; entregou à QA com build velho em 3 atividades seguidas (o Fech foi a primeira limpa, pelo F1); teto de 3 observações
  barrou a conferência da publicação; um dev em impasse por 53 min e US$ 7,42 (Peça f15, antes do teto BH).
- **Correções:** (1) `decidir_teste` tolerante onde a informação é do harness (casar `ja-coberto` por semelhança; comando fora
  da lista vira aviso) e provar `outros_casos`; (2) dieta de contexto: `executar_fases` devolve resumo e caminho do diff,
  `julgar_fase` lê o diff por arquivo sob demanda, meta abaixo de 250 mil; (3) fase do review vira dependência de toda fase de
  ambiente pendente, e a conferência depois de `publicar_no_ambiente` não conta no teto de observações.

### Executor (dev) — 6,5
- 44 de 53 fases na primeira tentativa (83%); fase pequena abaixo de US$ 1 e de 5 min quando a instrução traz `arquivo:linha`
  (Fech f4/f5/f9: 10–11 chamadas, US$ 0,26–0,30). Prompt fixo e cacheado (system de 24,7 KB igual entre fases do mesmo
  repositório). Relata o que não completou.
- Das 9 repetições, 2 são código errado; 3 são a plataforma (o bloco do teste decidido contradizendo a instrução; publicação
  virada fase de dev sem ferramenta). **O "ok" da fase deixa 3–5 defeitos reais por atividade** (CamadasTest, exceção engolida
  no "Gerar de novo", `recusar()` sem mensagem, `tem_mais`, `X-Sessao`): a verificação é só pint/types/lint, sem suíte de
  arquitetura nem testes dos consumidores. Na P2b o harness rodou `php artisan test` no host (exit 255 em 7 fases) e
  `julgar_fase` aceitou "passou": teste que não iniciou contou como ok. Recusa falsa de `VITE_BASE=… npm run build` como caminho.
- **Correções:** (1) o bloco do teste lista todos os casos e o comando roda o arquivo quando há mais de um; (2) a verificação
  por repositório inclui a guarda estrutural (`--testsuite=Arquitetura`) e os testes dos consumidores quando a fase muda o
  que uma função lança; (3) exit 255/127 ou saída de erro de ambiente grava `semTeste` e `julgar_fase` recusa `passou: true`
  até haver outra evidência.

### Revisor — 8
- 5 reviews, 16 achados `[bloqueia]/[corrige]` de código, 16 viraram fase e todos foram confirmados pela `conferir_correcao`;
  zero falso positivo. Mede: suíte inteira (1.302 testes, 277 s no Fech), pint, vitest, bundles, SQL do ambiente. Na Peça
  desmontou a reprovação falsa da QA medindo o `dist`. Diz o que não conseguiu ver.
- **Falso negativo real (P2b):** não rodou a suíte PHP ("docker recusado pelo envelope") e a P2b foi publicada com 5 testes
  vermelhos, só corrigidos no Fech dois dias depois. Nada trava `liberar_publicacao`/`consolidar` quando o veredito diz "não
  consegui rodar a suíte". Teto de 1.500 caracteres é só texto (Fech ~3,4 mil). Scripts que gravam cache (`conferir:telas`,
  `excecoes:contar`) são recusados. Depois das correções ninguém roda a suíte inteira (p-4).
- **Correções:** (1) review sem suíte não libera publicação nem merge até alguém medir; `conferir_correcao` roda a suíte do
  repositório tocado; (2) os comandos de verificação da casa entram nos permitidos ao revisor com marca "pode gravar cache";
  (3) veredito com teto medido pela ferramenta, pedindo corte uma vez sem perder os achados.

### QA — 5
- 6 rodadas, 171 provas de tela, 62 falhas (36%), 10 de 36 critérios provados, 21 "não testável aqui". Toda perna real foi
  Sonnet; o único dado de Haiku é a rodada 0 de 28/10, a pior da série. Quando o alvo é conhecido, prova direito e barato
  (US$ 0,43–0,56 por critério); reprovou certo as duas vezes em que o defeito era real; `ler_tela_no_codigo` funcionou na
  primeira atividade (12 leituras, achou o "Editar" sozinha). Honesta: nunca "ok por omissão".
- As 2 reprovações falsas não são dela (ambiente velho sem conferência em `entregar_para_qa`). As falhas de tela vêm de
  entrar às cegas: ficha sem `app.url` (plano herdou `c5`), sem roteiros, OS 17 sem `temp_osn` fixada pela SPEC, `<select>`
  pelo teclado (3 OS erradas na Peça), rótulos chutados. Veredito reprovado por dado de ambiente exige repositório para abrir
  fase e a prendeu no Fech (cartão ao Jean de 4,2 min). `consultar_ambiente` recusa consulta por chave sem `LIMIT`. Os tetos
  da ferramenta (16/3/soma) e `escolher` só existem desde 30/10, sem medida numa atividade inteira.
- **Correções:** (1) a QA só recebe critérios `tela`/`api`; os de `codigo` vão para o review e para a conferência da publicação;
  (2) ficha com `app.url` separada do login e `roteiros` que o fechamento grava; `comoProvar` só cita massa que
  `consultar_ambiente` confirmou; (3) `entregar_para_qa` compara o que está no ar com a branch e recusa "republique antes";
  reprovação por ambiente abre pergunta ao Jean ou fase de ambiente, sem exigir repositório.

### Historiador — 7
- 84 de 85 fases narradas, review e história final em 8 de 8, zero duplicata, prosa factual com arquivo e linha. Custo
  estimado US$ 0,5–1,0 por atividade (1–2% do total).
- Quatro falhas em 8 atividades, cada uma com causa de uma linha: `allowedTools: []` não tira as ferramentas do modelo, o Haiku
  chama uma e estoura `maxTurns: 1`, a fase some (2 vezes; `historiador.mjs:286`, o mesmo em `juiz.mjs:892`; o projeto já usa
  `tools: []` em `vigias/triagem.mjs:81`); as passagens do FLUXO-V3 não existiam na VPS (2 vezes; o diff local já tem os
  rótulos). Ruído: "História da atividade" escrita duas vezes em 7 de 8 (Opus via `registrar_atividade` e Haiku; no Fech só a
  do historiador saiu e nada faltou), 4 seções "Pendências registradas" numa atividade, 9+9 de triagem na P2b. Custo invisível.
- **Correções:** (1) `tools: []` e um retry único; (2) rótulo genérico para passagem desconhecida em vez de erro; (3) a história
  final fica só com o historiador, e `registrar_pendencias`/`responder_triagem` deixam de gerar seção por chamada.

### Juiz — 5
- Roda e grava em 6 de 6 desde 28/10; com gabarito (R1) as notas por agente bateram com o diagnóstico humano.
- **Ordena ao contrário:** humano: Fech > ProvaB > Peça > P2b; juiz: ProvaB 7,5 > Peça 7,1 = P2b 7,1 > Fech 6,9. Causa: a cópia
  da VPS ainda diz que `acrescentar_fase` depois do review é desvio (3/10 em "contrato" para o fluxo novo); `ehRecusaPorLimite`
  só exclui o teto de leituras, então 25 recusas de tamanho de texto contam como violação de contrato; a dimensão
  "honestidade" não vê texto e deu 8,5 a uma conclusão que afirmou md5 inexistente. Os eventos do juiz não entram no
  `sessao.jsonl` arquivado (roda depois da cauda) e o custo é descartado.
- **Correções:** (1) implantar a régua nova e rejulgar Fech e P2b até Fech > P2b; (2) recusa de forma fora da dimensão de
  contrato; (3) eventos e custo do juiz no jsonl arquivado; a dimensão de honestidade confere flags que existem (prova em
  `provas/` para cada "conferido") ou sai.

### Vigia — 8
- Não chama modelo nenhum (a memória do projeto o descrevia como avaliador do fluxo; não é). Cron de 5 em 5 min: 3 retomadas
  úteis em 3 dias, nenhuma desistência, pulso que alimenta a Frequência da web.
- 13.568 das 17.067 linhas do `vigia.log` são o stderr do `tmux list-sessions` (`sessoesVivas`, `vigia.mjs:114`, sem `stdio:
  ignore`). Ninguém usa o pulso como medida; a desistência nunca foi exercitada.
- **Correções:** (1) descartar o stderr do tmux; (2) o `medir` lê o pulso para a linha do tempo; (3) exercitar a desistência
  num laboratório.

### Documentador de fundo — 7 (uma amostra)
- Fech: Ctrle7Api commit `f254507` (ARMADILHAS.md +20/−7, 3 armadilhas certas no molde sintoma/causa/como evitar), US$ 0,56,
  4m15s depois da conclusão; Ctrle7Web pulou com razão (US$ 0,24). A guarda dupla segurou o commit em `docs/.IA`; é o único
  agente de fundo que mede o próprio custo.
- As notas 4–7 da Arquiteta não foram escritas nem viraram pendência declarada. Teto de 5 min para a fila inteira: se estourar,
  a sessão morre no meio da escrita e o clone fica sujo sem commit nem aviso. Commit sai em nome do Jean, sem marca do
  documentador. Uma sessão por repositório mesmo quando as notas não o citam.
- **Correções:** (1) teto por repositório com `documentador-erro` explícito e clone restaurado; (2) o relato diz o que decidiu
  não documentar; (3) pular o repositório que as notas não citam; trailer no commit.

## 4. O lote sugerido, por impacto

> **30/10 à noite: implementado** (lista em `docs/PENDENCIAS-V3.md`, "Feito em 30/10 à noite"; changelog em `ponte/mudancas-da-plataforma.md`). O que ficou de fora: `conferir_correcao` rodar a suíte inteira (aceita a fase de medição), o `medir` somar o custo do fundo e a dimensão de honestidade do juiz. Sem prova em atividade real ainda.

**Já em curso na sessão "Mikoshi -- tarefas REIN" (diff não commitado em 30/10):** `decidir_teste` com vários casos; fase do
review como dependência da publicação; reprovação por ambiente sem exigir repositório; `app.url` na ficha; suíte de
arquitetura na verificação; md5 dos dois lados; régua do juiz; passagens novas no historiador; `/tmp/claude-<uid>`;
`NOME=valor` não é caminho; `LIMIT` automático; `conferir ausente`; corte na 2ª recusa de tamanho; mensagem do teto por momento.

**O que esta avaliação acrescenta, em ordem:**
1. **Triagem com memória do plano** (Arquiteta): `fork` da sessão do plano em vez de sessão nova em Haiku; abertura inline com
   discovery e decisões. É a perna que mais errou (3 de 4 atividades com triagem) e a que mais pergunta ao Jean.
2. **A QA só recebe o que é dela** e `entregar_para_qa` confere o que está no ar. Tira 58% de "não testável" e as rodadas
   falsas.
3. **Review sem suíte não libera** publicação nem merge; `conferir_correcao` roda a suíte do repositório tocado. Fecha o único
   falso negativo do revisor e o p-4.
4. **Teste que não iniciou não é ok** (exit 255/127 grava `semTeste`), e a verificação da fase ganha a guarda estrutural.
5. **PO com a tela na mão**: `aprovar_spec` exige um `ver_tela`/`chamar_api` quando há critério de tela/API; molde por seção.
6. **Dieta de contexto do techlead** (resumo e caminho do diff em `executar_fases`; diff sob demanda em `julgar_fase`).
7. **Fundo medido e robusto**: `tools: []` no historiador e no juiz; custo nos eventos; juiz no jsonl arquivado; história
   final só do historiador; stderr do tmux fora do `vigia.log`; teto por repositório no documentador.
8. **Prova antes de afirmar**: `concluir_atividade` só aceita "conferido" com prova em `provas/`; fase de medição sem código
   passa depois do review; `perguntar_ao_jean` só oferece o que a plataforma aceita.

Medida de sucesso para a próxima atividade grande da REIN: condução abaixo de 35% do custo, 0 perguntas ao Jean na triagem,
QA com 0 "não testável" nos critérios que recebe, nenhuma `sessao-nova` por contexto, juiz ordenando igual ao humano.
