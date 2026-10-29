# Pendências v3 — depois da rodada 1 em modo teste (28/10)

> Substitui a lista viva da [PENDENCIAS-V2.md](PENDENCIAS-V2.md), que fica como diário (19 a 28/10). Aqui entra só o que
> ainda precisa ser feito, reavaliado item a item em 28/10 à noite, depois da rodada 1 da atividade de teste da REIN.
> Organizado em fases: cada fase tem um dono, um critério de "pronto" e só começa quando a anterior destravou.

## 1. O que a rodada 1 mostrou

A rodada 1 (`rein-2026-10-28-…-teste-1`, 16:13 → 18:25 UTC) rodou o fluxo inteiro em modo teste: PO, SPEC aprovada pelo
dublê, plano, techlead com 4 fases nos três repositórios (duas em paralelo), QA, review final, 2 fases de correção,
conferência pela Arquiteta, documentação em dois repositórios, pendências em lote e o gate do merge devolvido pelo
dublê. Nenhum clique do Jean. Medida com `medir --gabarito`, régua em `~/regua/rein-pendencia-na-os/` na VPS.

| Medida | Rodada 0 (gates do Jean) | Rodada 1 (modo teste) | Meta da §4 do G29 |
|---|---|---|---|
| Tempo sem esperas | 156 min | 132 min | ≤ 60 |
| Custo total | US$ 32,74 | US$ 23,77 | ≤ 15 |
| Condução | 39% | 45% | ≤ 25% |
| PO / Arquiteta / techlead / QA | 2,19 / 4,85 / 2,37 / 3,22 | 0,86 / 7,06 / 2,36 / 0,42 | 1,50 / 3,00 / 0,50 / 0,40 |
| Cartões ao Jean | 7 | 4 | ≤ 4 |
| Observações | 24 | 13 | plano ≤ 6, fechamento ≤ 2 |
| Recusas de ferramenta | 43 | 30 (25 por teto de tamanho) | ≤ 6 |
| QA | 2 rodadas, 35 provas de tela, 1 de 6 | 1 rodada, 2 provas de tela, 3 de 6 | 1 rodada, ≤ 5 provas |
| Fases | 7 (4 + 3) | 6 (4 + 2) | 4 a 5 |
| Placar do gabarito | 40 de 57 | 48 de 57 | 57 |
| Juiz (média por agente) | — | 6,4 (seis dimensões 7,3) | — |

**O que funcionou.** O fluxo dos agentes fecha de ponta a ponta sem o Jean; a QA ficou barata e certeira; o techlead
usou o grupo paralelo, decidiu os testes e cobrou o teste extra do dev (fase 3); a regra "uma rodada de correção por
review" segurou o laço; a Arquiteta mediu o banco antes de fechar e achou um defeito que nem a QA nem o review
pegariam. Oito das nove correções A-R da rodada 0 se provaram (a nona, triagem em Haiku, não foi exercitada: 0
triagens).

**O que não funcionou.** (a) A Arquiteta custa o dobro da meta: 17 min e 7 observações no plano, dois fechamentos de
20 min, 19 recusas dela — a maioria por teto de tamanho. (b) 25 das 30 recusas são "texto acima do teto": o modelo não
conta caracteres, e cada recusa é uma volta de Opus. (c) A PO não olhou a experiência (nenhum `ver_tela`/`chamar_api`),
e o plano nasceu sem a medição do banco que teria evitado o filtro `versao = 3`. (d) Dois dos seis critérios foram
provados só na demo do preview: a QA não alcança o Ctrl-e real. (e) A régua ainda tinha furos: a perna da PO sumia
da medição (AE), o juiz não rodava (AF), a retomada anunciava a rodada seguinte (AC) — corrigidos no dia.

**Veredito.** A plataforma está pronta para medir a si mesma sem o Jean; a rodada 2 será a primeira limpa (todas as
correções desde o início). As metas de tempo e custo ainda estão longe (132 min e US$ 24 contra 60 e 15) e o caminho
mais curto até elas passa pelos tetos (fase 2) e pelo custo da Arquiteta (fase 3), não por mais ferramenta.

## 2. As fases

### Fase 0 — decisões do Jean (destrava as outras; nada de código)

| # | Decisão | Recomendação |
|---|---|---|
| 0.1 | **W** — `MIKOSHI_MODELO_*` na VPS? Hoje valem os padrões: PO e Arquiteta Opus, techlead e QA Sonnet, triagem Haiku. | Deixar os padrões e medir a rodada 2. |
| 0.2 | **AD** — a pergunta ofereceu "corrigir agora" e `acrescentar_fase` recusou (uma rodada de correção por review). | A pergunta só oferece o que o estado permite; achado medido depois do review vira pendência. |
| 0.3 | **AI** — a rodada 1 publicou `mikoshi/…-teste-1` no Azure da Rein (três repositórios), como as branches de só leitura de 21/10 e as `feature/versao-no-sobre`. | Rodada de teste não publica (branch fica local); apagar as três famílias no remoto. |
| 0.4 | Confirmar o que decidi no lote de 28/10: compactação em 60 mil; teto de 6 observações no plano só com PO; `diff_lido` obrigatório; fluxo legado com dois reviews; raiz `/` como rota; revisor sem permissão automática pelo `CLAUDE.md`; barra AGORA fixa. | Confirmar; só o `DESIGN.md` da web precisa de ajuste. |
| 0.5 | `consultar_ambiente` pela regra do observador ([PLANO-CONSULTAR-AMBIENTE-OBSERVADOR.md](PLANO-CONSULTAR-AMBIENTE-OBSERVADOR.md) §4). | Opção A. |
| 0.6 | Cartões de comando no teste05 em atividade real (a P1 teve 38): classes pré-aprovadas (git da branch da atividade; rodar e apagar em `mikoshi-prova`)? | Sim, só no ambiente de teste e só nessas classes. |
| 0.7 | Infra e produto da Rein: `sudo` sem senha para `systemctl reload php8.5-fpm`; senha de banco versionada no Ctrle (`includes/classes/sql.class.php:35`); APK da homolog do Mobile em modo demonstração; "sem endereço" e espaço duplo na busca do C7; a ReinVPN derrubando a sessão do host Linux quando a VPS conecta. | São conversas com a Rein; a plataforma só avisa no cartão (VPN). |
| 0.8 | Sobras nos clones do Linux (`backup/linux-duas-bases-2026-10-19` e o `stash` da Api) e lixo na VPS que a guarda não me deixa apagar (`/tmp/mikoshi-teste-navegador-27764-…`, `~/regua/…/rodada-2/` vazia, `anterior-*` no servidor do C7). | Apagar. |
| 0.9 | Configuração só sua: `comandosDeVerificacao` do Web só com `lint:check` e `types:check`; `.env` vazio no clone da Api na VPS; token do Telegram; Node 24 no build do Web. | Fazer antes da rodada 2 o primeiro (8 min por fase de Web). |

**Decidido pelo Jean em 28/10 à noite:** 0.1 ok (padrões; medir a rodada 2) · 0.2 ok (a pergunta só oferece o que o
estado permite; achado medido depois do review vira pendência) · 0.3 ok (rodada de teste não publica; apagar as três
famílias no Azure) · 0.4 confirmado · 0.5 opção A · 0.6 ok (classes pré-aprovadas só no ambiente de teste) · 0.7 fica
registrado, cada ponto conforme a necessidade · 0.8 e 0.9: comandos gerados para o Jean aplicar (abaixo).

Fatos conferidos ao gerar os comandos: o `.env` do clone da Api na VPS já existe desde 25/10 (0.9 fechado nessa parte);
o Telegram (G.26) mora no app v1 (`src/main/telegram.ts`), que o Jean não usa — vai para a fase 5 como "levar à web";
as pastas `anterior-*` ficam no servidor de homologação do C7 e o caminho exato se confere pelo cartão antes de apagar.

**Aplicado em 28/10 à noite (0.8 e 0.9):** lixo da VPS apagado; no Azure da Rein foram as três famílias E as branches
`mikoshi/*` já mergeadas (29 na Api, 15 no Web, 5 no Ctrle; sobraram só as de atividades abertas); nos clones do Linux
(`~/Documentos/rein/ctrle7/`) as branches de backup e o stash da `.IA` antiga (ficou o `stash@{0}` do WIP da integração de
15/10, anterior à P1, para o Jean olhar); `comandosDeVerificacao` do Web na VPS só com `types:check` e `lint:check` na
imagem Node 24 (o `ambientes.json` do Web é ignorado pelo git: configuração local, sem commit). Falta só as pastas
`anterior-*` no servidor do C7, por cartão da Mikoshi.

**Pronto quando:** as nove linhas têm resposta registrada aqui. ✔

### Fase 1 — antes da rodada 2 (plataforma, pequeno, um dia)

| # | Item | Onde | Pronto quando |
|---|---|---|---|
| 1.1 | **AI**: `publicar_branch` em atividade com marca `teste` não faz `push` ("rodada de teste: a branch fica local"). | `arquiteta.ts`, handler de `publicar_branch`; teste em `testar-agentes-pernas` | A rodada 2 fecha sem branch nova no Azure. |
| 1.2 | **AD** (conforme 0.2): `perguntar_ao_jean` conhece o estado — depois do review final, a opção "corrigir nesta atividade" não entra; ou a regra admite origem `medicao`. | `arquiteta.ts`, `ferramentas-fechamento.ts` | Simulação com pergunta pós-review sem a opção. |
| 1.3 | **AH**: o juiz recebe as conferências do gabarito já decididas pelo `medir` e só nota o que o resumo permite; o resto vai em "não verificáveis". | `ponte/juiz.mjs` (`montarPrompt`, `parsearJuizComGabarito`) | `juiz.json` da rodada sem contradizer o `medicao.json`. |
| 1.4 | **AG**: o fim da rodada fecha o turno com `subtype: 'rodada-de-teste'`, não "erro durante a execução". | `ponte-arquiteta.mjs`, `fimDaRodada` | `turno-fim` limpo no jsonl. |
| 1.5 | PO olha a experiência: o contrato da PO manda ao menos um `ver_tela` ou `chamar_api` sobre a tela ou rota do pedido antes da SPEC (PO-2b do gabarito falhou nas duas rodadas). | `ponte/metodologia.md` (contrato da PO) | PO-2b ok na rodada 2. |
| 1.6 | Arquiteta mede o ambiente antes do plano quando a fase toca dado real: `definir_fases` exige `consultar_ambiente` ou cita a medida da PO quando uma fase filtra por campo de banco (o `versao = 3` da rodada 1). | `ferramentas-fechamento.ts`/`arquiteta.ts`, descrição de `definir_fases` | ARQ-3 com evidência citada. |
| 1.7 | Filtro de acompanhamento (`/tmp/filtro-rein.mjs`) imprime o início de ferramenta uma vez só; quem conta observações conta pelos resultados. | `scripts/` (versionar o filtro) | Sem "→" em dobro. |
| 1.8 | `docs/G29-ROTEIRO-DE-TESTE.md` ganha a receita da rodada: abrir pela CLI, acompanhar, o que conferir no fim, comparar com `--contra`/`--diff-contra`. | `docs/` | Jean abre a rodada 2 sozinho. |

**Feito em 28/10 à noite (antes das tarefas da REIN, por decisão do Jean):** 1.1, 1.2 e 1.6 — `publicar_branch` sem push em
rodada de teste; `perguntar_ao_jean` recusa opção de correção depois da rodada do review (mesma conta de `acrescentar_fase`,
`rodadaDeCorrecaoDoReviewJaRodou`); `definir_fases` recusa fase que filtra por campo de banco sem medida nesta atividade
(`fasesQueFiltramPorBancoSemMedida`, só com ambiente declarado e sem `observacoes/consultas-ao-ambiente.md`). Os outros
cinco (1.3, 1.4, 1.5, 1.7, 1.8) ficam para antes da rodada 2.

**Da primeira atividade real depois das correções** (`rein-2026-10-28-prepare-a-api-v1-do-ctrl-e-…`, 21:01 → 23:19 UTC,
2h18m, US$ 22,71, 51 min de espera pelo Jean, 11 cartões, 0 de 7 critérios provados; merge na 6.6.0.1 com C1, C2, C4 e C6
em pendência, por escolha do Jean no cartão das 23:08). O plano levou 15 min do ok da SPEC ao cartão (a rodada 1 levou
14m35s na mesma perna): 8 min de discovery, 4 min de geração e registros, e 2,5 min em três recusas seguidas do
`aprovar_plano`. Achados novos, na mesma lista:

| # | Item | Onde | Pronto quando |
|---|---|---|---|
| 1.9 | **AJ**: `aprovar_plano` recusa um campo por vez (frase falada > 300, depois `contrato.nasce_em` com nome composto "Ctrle (api/v1, branch 6.6.0.1)", depois falta do Core nos consumidores) e cada recusa regera o pedido inteiro (~10 mil caracteres, ~35 s de Opus). Validar tudo numa passada e devolver todas as recusas juntas; `nasce_em` aceita o nome do repositório como prefixo. | `arquiteta.ts`, handler de `aprovar_plano` (`validarContrato`, teto de `fraseParaOJean`) | Simulação com os três erros juntos recebe UMA recusa listando os três. |
| 1.10 | **AK**: o cartão do plano mostra a seção do contrato duas vezes, e a segunda sob o título "A SPEC mudou depois do seu ok" (o bloco D5, feito para a SPEC que voltou ao discovery). Na REIN é sempre assim, porque a PO sobe o contrato "a confirmar pela Arquiteta". O Jean leu como mudança nas costas dele. O bloco D5 não repete a seção do contrato que o próprio cartão já traz; quando é só ela, diz "a seção do contrato que a PO deixou para a Arquiteta entrou na SPEC; o ok do plano é o ok dela". A regra (texto não reabre o gate, critério reabre) fica. | `arquiteta.ts` (`specMudou`, `specDepoisDoOk`) | Cartão de plano com contrato pendente traz a seção uma vez e sem o título "mudou". |
| 1.11 | **AL**: a 1.2 não cobre a fase de PROVA. Às 22:45 a pergunta ofereceu "refazer a prova com OS 1 e loja 3, custa uma fase"; o Jean aceitou; às 23:08 `acrescentar_fase` recusou por "uma rodada de correção por review". A atividade fechou sem prova com uma correção autorizada. Ou a regra admite fase de prova (origem `medicao`, que o 0.2 já cogitou) depois do review, ou a pergunta não oferece o que vai ser recusado. | `arquiteta.ts`, `ferramentas-fechamento.ts` (`rodadaDeCorrecaoDoReviewJaRodou`, `perguntar_ao_jean`) | Simulação: pergunta depois do review com opção de fase de prova → ou a fase entra, ou a opção não aparece. |
| 1.12 | **AM**: o juiz estourou os 90 s numa atividade real ("tempo esgotado (90 s): o processo saiu antes de o juiz terminar") e o backlog ficou sem `JUIZ.md` e sem nota. O AF só alongou para 6 min nas rodadas de teste. Mesma espera fora do modo teste. | `ponte-arquiteta.mjs` (`juiz.aoProcessoFim`, `demorado`), `ponte/juiz.mjs` (`TIMEOUT_FECHAR_MS`) | `JUIZ.md` gravado no backlog de uma atividade real. |
| 1.13 | **AN**: a Arquiteta em triagem (Haiku) perguntou ao Jean três vezes em 5 min o que a regra já responde (commit manual fora da Mikoshi; fase 6 impossível porque o executor não dá push; "marco a fase 5 como falhou?") e a terceira esperou 10,5 min. A perna de triagem conhece o que ela não pode (sem `consolidar`/`publicar_branch`, push negado ao executor) e devolve a fase de ambiente ao fechamento sem perguntar. | `ponte/metodologia.md` (triagem), prompt da perna `arquiteta/triagem` | Rodada 2 com fase de ambiente e 0 perguntas na triagem. |

**Da segunda atividade real** (`rein-2026-10-29-prove-no-teste05-…`, 00:24 → 01:25 UTC, verificação: 1h01m, US$ 8,99, 27 min de
espera, 8 cartões, review ok em 8 de 9 critérios, JUIZ.md gravado — AM provado; `aprovar_plano` com UMA recusa — AJ provado).
Dos 8 cartões, 5 foram `comando-no-ambiente` e 4 deles eram LEITURA (`git log -1 --oneline` duas vezes, `cat` e `grep` da
saída da prova), rotulados "comando de ESCRITA". Causa: o techlead não tinha `consultar_ambiente` (o SDK negou "ferramenta
de outro papel" às 01:09) e só lhe restava `executar_no_ambiente`, que não distingue leitura. Das 18 recusas, 8 são teto de
tamanho (fase 2.2).

| # | Item | Onde | Pronto quando |
|---|---|---|---|
| 1.15 | **AP**: a prova devolveu 67 KB; o SDK guardou a saída num arquivo de resultados que o techlead não leu ("truncou em 2 KB") e ele gastou 10 min, 3 cartões e uma fase para recuperá-la (C8 reprovado no review). `consultar_ambiente` e `executar_no_ambiente` gravam saída acima de 8 KB inteira em `provas/ambiente/<hora>-<comando>.txt` e devolvem cabeça, cauda e o caminho. | `arquiteta.ts` (`guardarSaidaGrandeDoAmbiente`) | Prova grande lida pelo techlead sem volta extra. **Feito em 28/10 à noite**, teste em `testar-publicacao`. |
| 1.14 | **AO**: o techlead lê o servidor sem cartão — ganha `consultar_ambiente`; e `executar_no_ambiente` reconhece comando de leitura (a guarda de `consultar_ambiente`) e o roda sem cartão, dizendo "Era LEITURA". | `agentes/papeis.ts`, `arquiteta.ts` (handler de `executar_no_ambiente`) | Atividade com prova no teste05 sem cartão de leitura. **Feito em 28/10 à noite**, testes em `testar-publicacao` e `testar-agentes-estado`. |

**Feito em 28/10 à noite (antes da atividade de prova, por decisão do Jean):** 1.9, 1.10 e 1.12 — `validarContrato` acumula os
problemas e `aprovar_plano` junta frase, tetos e contrato numa recusa numerada (`juntarProblemas`), com o nome da ficha aceito
como prefixo (`resolverNomeDoRepositorio`); o gate do plano tira a seção do contrato do bloco "mudou" (`semASecaoDoContrato`)
e a mostra uma vez, com a frase do que o ok significa, também na volta seguinte à devolução; o juiz tem um teto só de 6 min
(`TIMEOUT_FECHAR_MS`), sem `demorado`. Testes em `testar-consumidores` (AJ) e `testar-agentes-ferramentas` P5 (AK). Ficam 1.11
(AL, é desenho) e 1.13 (AN, medir na rodada 2).

**Pronto quando:** tudo testado a seco, implantado com backup, `COMMIT` da VPS atualizado e a rodada 2 aberta.

### Fase 2 — rodada 2 e os tetos (medir antes de mexer)

| # | Item | Pronto quando |
|---|---|---|
| 2.1 | Rodar a rodada 2 inteira (`npm run teste -- iniciar rein-pendencia-na-os`), sem hotfix no meio; comparar com `--contra` e `--diff-contra` contra as rodadas 0 e 1. | `REGUA.md` com três linhas e o juiz preenchido sozinho. |
| 2.2 | **Tetos de tamanho** (25 das 30 recusas). **Os falados subiram em 28/10 à noite**, por decisão do Jean com duas atividades reais medidas (15 recusas por teto, sempre os mesmos campos): `fraseParaOJean` e `veredito` 300→400, motivo da pendência e instrução da correção do techlead 400→600, resultado da conclusão 1200→1600. O resto: com a rodada 2 medida, decidir por campo — subir os falados (`fraseParaOJean` 300→400, `veredito` 300→400, `instrucao` 800/1200→1200/1600, `motivo` 400→600) ou a ferramenta cortar sozinha e avisar. SPEC e registros ficam como estão (vão ao cartão). | Recusas por teto ≤ 5 na rodada 3. |
| 2.3 | Custo da Arquiteta (US$ 7 contra 3 de meta): o fechamento em dois pedaços custou 40 min; avaliar `conferir_correcao` com o diff já no prompt de abertura da volta, e o `documentar` em uma chamada por repositório com o texto pronto. | Arquiteta ≤ US$ 4 na rodada 3. |
| 2.4 | QA contra o Ctrl-e real (dois de seis critérios provados só na demo): ou a Api de homologação apontando para o Ctrl-e do teste05, ou uma imagem Docker do Ctrle (PHP com `pdo_mysql`, configuração fora do git). É desenho; decidir com o Jean depois da rodada 2. | C1/C2/C5 provados fora da demo. |
| 2.5 | Testar uma etapa só (`npm run teste -- etapa --desde qa`) a partir dos instantâneos da rodada 2, para provar o modo por etapa do G30 §7. | Uma rodada parcial medida. |

**Pronto quando:** a rodada 3 fecha com recusas ≤ 10, Arquiteta ≤ US$ 4 e a QA provando fora da demo.

### Fase 3 — atividades da REIN (pela plataforma, uma a uma)

| # | Atividade | Observação |
|---|---|---|
| 3.1 | **Pendência na OS de verdade** (a p-1 já nasceu registrada): a rota sem `versao = 3`, a sessão do legado no gateway, o cabeçalho no Web. As branches de teste são referência, não ponto de partida. | A primeira atividade real depois das rodadas; medir com `npm run medir`. |
| 3.2 | **Reavaliação da suíte de testes da Ctrle7Api** (decisão de 28/10: dev escreve, techlead decide e confere redundância, Arquiteta dona do mapa); depois Web e Mobile. | Entrega o `mapaDeTestes` atualizado e os testes redundantes removidos. |
| 3.3 | Hook `docs-protegidos` cobrindo o `CLAUDE.md` nos três repositórios. | |
| 3.4 | Receita da imagem `ctrle7-php85-test` versionada na Api (`~/mikoshi-ponte/Dockerfile.ctrle7-php85`). | |
| 3.5 | "Decisões em vigor" da REIN: merge na 6.6.0.1 pela plataforma sem PR; busca leve; c5 pela VPS; banco do teste05 só leitura pelo `consultar_ambiente` (o `CLAUDE.md` da REIN contradiz). | Configuração + pedido de documentação. |
| 3.6 | ADR de 2026-10-15 marcado como superado; registrar na `.IA` da Api como a 6.6.0.1 recebe código. | Atividade curta de documentação. |
| 3.7 | Nits: README da `.IA` da Api ("analisado antes de ser aceito"); comentários do Mobile citando `PLAN.md`/`DESIGN.md`; `description` do `revisor-ctrle7-mobile`; `api/v1/README.md` do Ctrle sobre o dono do contrato (conferir se a 1.2 já corrigiu). | Um pedido de documentação só. |
| 3.8 | As ~137 pendências de `docs/mapa-docs-c7/pendencias-migracao.md` (backlog do REIN, triagem pela PO). | |

### Fase 4 — plataforma, ganhos menores (quando houver fôlego)

| # | Item | Onde |
|---|---|---|
| 4.1 | `enviar_ao_ambiente` aceita `provas/` da atividade como origem (P1: cópia dentro do repositório, risco de commit). | `arquiteta.ts` |
| 4.2 | Classes pré-aprovadas no ambiente de teste (conforme 0.6). | `envelope.ts`, `ambiente.mjs`, ficha do ambiente |
| 4.3 | Registro: `plano.json` guarda o retrato do plano aprovado (`paralelizavel`) e recebe a fase aberta pela QA; `custoConducaoUsd` como soma por papel; `teste-da-fase` com `fase`; `review-veredito` com contagens; `achados_resolvidos` casando por `arquivo:linha`; contagem do `concluir_atividade`. | `atividades.ts`, `arquiteta.ts` |
| 4.4 | Guardas: `tar -t`/`tar -tzf` como leitura; `repositorio: "projeto"` igual em todas as ferramentas; aviso de dependência lendo `import`; timer do openvpn3 conferido ao vivo. | `risco.ts`, `envelope.ts`, `ferramentas-fechamento.ts` |
| 4.5 | `dados_de_teste` contra servidor de verdade (única ferramenta do G29 ainda sem prova real) e a triagem em Haiku (0 triagens até aqui). | Provar na primeira atividade que as use. |
| 4.6 | Regra "fato com fonte" no `documentar` (toda afirmação nova cita linha de código ou decisão) — conferir se já existe. | `agentes/documentacao.ts` |
| 4.7 | Triagem sem fase (`fases: []`) — avaliar se ainda faz falta com consulta direta e investigação de SPEC curta. | `ferramentas-fechamento.ts` |

### Fase 5 — web e DKT (sem urgência)

| # | Item |
|---|---|
| 5.1 | Botão "limpar a fila" do onboarding; "ligar a VPN por N horas"; `DESIGN.md` da web com a barra AGORA. |
| 5.2 | `consultar_ambiente` para o DKT: SQL Server pela ficha, dois bancos no mesmo ambiente, túnel SSH. Só quando o DKT voltar. |
| 5.3 | Telegram (G.26) ligado quando houver token. |

## 3. O que saiu da lista (obsoleto ou provado)

- A quarta rodada da "versão no Sobre": a régua é a atividade de teste da REIN.
- Terceiro review final, síntese forçada, parcial pendente: um review final só e `conferir_correcao` (item 13).
- "Atacar agora" de achado de documentação criando atividade: `documentar` dá baixa e fase de documentação passa depois do review.
- Fases em paralelo em multi-repo, dev acumulando contexto, recusas citando `marcar_fase`, triagem com 3-4 observações,
  9 fases em série, QA trocando ids, `comoProvar` sem rota, reconhecedor com `docker run`, `aprovar_spec` exigindo
  consumidores da PO, `ver_tela` ao techlead, dependência na mesma chamada de `acrescentar_fase`, teste05 na ficha:
  fechados pelo lote de 28/10 e provados nas rodadas 0 e 1.
- Review final sem o "antes" fora de git: a documentação da REIN mora no git da Api desde 21/10.
- Fork e retomada, `executar_fases` entre repositórios, Chromium na QA, hook do teto: provados.
- ReinVPN derrubando a rede da VPS (23/10): 75+ ciclos limpos desde então; observação, não pendência.
- V e Z da rodada 1 (teto furado por chamadas paralelas): leitura errada do filtro de acompanhamento.
- A, B, C, D, E, F, G, H, I, J, K, L, M, N/O, P, Q, R, S, T, U, X, Y, AA, AB, AC, AE, AF: corrigidos e implantados em 28/10
  (backups `g29f` a `g29p` na VPS; detalhe na [PENDENCIAS-V2.md](PENDENCIAS-V2.md)).
