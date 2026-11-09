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
| 0.10 | **Fluxo V3** ([FLUXO-V3.md](FLUXO-V3.md), 30/10): review do código ANTES da publicação; build como passo do plano de publicação; corte por entrega com teto de fases por porte; fechamento enxuto; documentação da `.IA` em segundo plano depois do merge (documentador de fundo, commit só em `docs/.IA`, sem gate); ADR escrita na hora da decisão. Decidido em 30/10: a QA ganha ferramenta de leitura própria (F7). Falta o ok nos F1–F6 e na ordem. | F2, F3, F6 e F7 primeiro (pequenos, sem mudar estado); F1 e F4/F5 numa rodada só, medida com a régua. |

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
| 1.11 | **AL**: a 1.2 não cobre a fase de PROVA. Às 22:45 a pergunta ofereceu "refazer a prova com OS 1 e loja 3, custa uma fase"; o Jean aceitou; às 23:08 `acrescentar_fase` recusou por "uma rodada de correção por review". A atividade fechou sem prova com uma correção autorizada. Ou a regra admite fase de prova (origem `medicao`, que o 0.2 já cogitou) depois do review, ou a pergunta não oferece o que vai ser recusado. **Repetiu na P2b (29/10):** o review abriu 4 fases, a QA não voltou, e a Arquiteta do fechamento não tem `enviar_ao_ambiente` para republicar nem como escrever um `.php` de prova — o merge saiu com C1, C3 e C5 em sub-atividade (p-3). A regra precisa cobrir republicar + provar depois da correção do review (uma fase de ambiente e uma rodada de QA a mais, com o ok do Jean). | `arquiteta.ts`, `ferramentas-fechamento.ts` (`rodadaDeCorrecaoDoReviewJaRodou`, `perguntar_ao_jean`), `agentes/papeis.ts` (fechamento) | Simulação: pergunta depois do review com opção de fase de prova → ou a fase entra, ou a opção não aparece. |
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

**Da terceira atividade real** (`rein-2026-10-29-faca-a-os-do-c7-gerar-a-pendencia-…`, porte grande, 02:26 → 15:38 UTC: 13h11m,
US$ 78,42, 8h03m esperando o Jean — 3h33m e 2h22m de madrugada —, 5h08m sem as esperas; 36 cartões, 26 deles
`comando-no-ambiente`; 25 fases: 8 do plano e 17 acrescentadas, das quais 5 são CÓPIAS, 2 foram descartadas, 3 da QA, 4 do
review e 3 de ambiente; QA reprovada 0 de 8 em duas rodadas; merge nos dois repositórios com C1, C3 e C5 em sub-atividade
(p-3); juiz 7,1). Das 5h08m, 1h40m foram modelo e 3h28m ferramenta: ~2h20m de dev em 18 fases, 44 min de QA, 24 min de
review, ~40 min de publicação por cartão. AJ, AK, AM e AO provados (uma recusa no plano, contrato uma vez, JUIZ.md gravado,
38 `consultar_ambiente` do techlead sem cartão). AL repetiu: o review final abriu 4 fases (22–25, 21 min, US$ 5,87) e a QA não
voltou — fecharam só com teste e leitura (p-3). AN repetiu: 7 triagens em Haiku, 3 terminaram em pergunta ao Jean, e a t-3
acrescentou uma fase de "corrigir o binding" quando a causa era `config/` nunca publicada mais o opcache (o Jean resolveu).
A sessão que conduziu a atividade avaliou por outro ângulo em `docs/AVALIACAO-P2B-REIN.md` (publicação sem receita; a armadilha
do opcache já estava em `ARMADILHAS.md` da Api e ninguém leu; o gateway sem `X-Sessao` passou pelo techlead porque o teste com
`Http::fake` não confere cabeçalho; o QA ignorou o cliente 15493 da observação do plano). As duas listas estão juntas aqui.
Duas afirmações dela o log desta atividade não confirma: `git log`/`git status` pedindo cartão (0 nesta atividade; 3 "Era
LEITURA" — é da prova da P2a, antes do AO) e o complemento do cartão perdido ao clicar numa opção (as respostas das 08:12 e
15:30 trazem o complemento depois do rótulo; fica em 4.9 para o Jean dizer em qual cartão foi). Achados novos:

| # | Item | Onde | Pronto quando |
|---|---|---|---|
| 1.16 | **AQ**: `comandosDeTesteDaAtividade` procura o ambiente da atividade (`homologacao`) no `ambientes.json` do REPOSITÓRIO, que só declara `desenvolvimento` → lista VAZIA a atividade inteira. Efeito: `decidir_teste` recusou 21 vezes o docker declarado (a mensagem veio sem a lista de declarados); o harness rodou `php artisan test` no host (exit 255 em 50 ms) em 7 fases e o techlead julgou pelo relato do dev; `comandosDeVerificacao` (pint, types:check, lint:check) nunca rodou — verificação "n/d" nas 18 fases; `observar_projeto` recusou o docker ao techlead (04:36) e à Arquiteta (15:03); o brief do dev veio sem "comando desta máquina" (o executor fez `cat ambientes.json` por conta própria em cada fase); triagem t-6, pergunta ao Jean (12:07, 11,6 min) e a 2ª tentativa da fase 16 (Opus) só para um comando "aceito". Ambiente sem entrada no arquivo do repositório → união dos declarados (comando de teste é do repositório, como o comentário do G.22 já diz). | `arquiteta.ts` (`comandosDeTesteDaAtividade`) | Simulação com `ambiente: homologacao` e repositório só com `desenvolvimento`: docker aceito em `decidir_teste`, `teste-da-fase` roda o embrulho, verificação roda. |
| 1.17 | **AR**: fase em dobro na triagem. A Arquiteta (Haiku) chama `acrescentar_fase` (a perna oferece) e depois `responder_triagem` com `decisao: fase` e as MESMAS fases, que a ferramenta acrescenta de novo: 9/10, 11/12, 13/14, 16/17, 20/21 — 5 das 17 "acrescentadas". Cada cópia custou ao techlead uma `observar_projeto` e um `julgar_fase ja_existia`, e o checkpoint de replanejamento ("8 aprovadas, 8 acrescentadas") disparou às 13:21 com 4 fases reais, custando uma pergunta ao Jean (11 min). Tirar `acrescentar_fase` da perna de triagem (`responder_triagem` com "fase" É o acrescentar — o cabeçalho de `ferramentas-triagem.ts` já diz) e `responder_triagem` reaproveitar fase de mesmo nome acrescentada depois de `t.em`, em vez de duplicar. | `agentes/papeis.ts` (lista da triagem), `ferramentas-triagem.ts`, prompt da triagem ("Suas ferramentas nesta perna") | Simulação acrescentar + responder com o mesmo nome → uma fase só; cópia não conta no checkpoint. |
| 1.18 | **AS**: publicação em 26 cartões. A fase 8 (tipo ambiente) virou 8 envios e 18 comandos de escrita, um cartão cada (10:41 → 11:01, mais 3 às 13:40–14:04 para republicar), e o Jean ditou a ordem inteira no primeiro cartão (08:19). Faltou também o build do Web (3h30 parado numa pergunta cuja resposta estava na atividade de 26/10), foi só `app/` (sem `routes/`, `config/`, migration), e o reload do php-fpm exige sudo do Jean — tudo isso está em `docs/infra/publicacao.md` e em `ARMADILHAS.md` da Api, que ninguém leu. Duas camadas: (a) a ficha do ambiente ganha a RECEITA de publicação (pastas da Api, build do Web, caches, "reload do php-fpm: Jean"), que entra no plano desde o gate e no pacote da fase de ambiente; (b) `executar_no_ambiente`/`enviar_ao_ambiente` aceitam `passos` (envio ou comando, na ordem): UM cartão lista todos, Executar roda em sequência, para no primeiro erro e relata passo a passo; "um passo por ok" continua para comando solto. E a conferência pós-publicação: o que está no ar é o da branch (GET `/versao` ou um `grep` do diff no servidor), gravada em `provas/`. **Repetiu na quinta atividade (30/10), terceira seguida:** o Jean ditou a regra de novo em dois cartões; o conteúdo da receita, já medido, está em 1.31. | `arquiteta.ts` (handlers), `ponte/ambiente.mjs`, `ambientes.json` da ficha (`publicacao`), cartão na web (`Pedido.tsx`) | Publicar Api + Web em dois cartões (um por repositório), com a conferência gravada. |
| 1.19 | **AT**: QA rodada 2 (12:20, 13m48s) provou em homologação com código ANTERIOR às fases 15 e 16 — nada republicado desde a fase 8. Reprovou C1/C3 "por ambiente", gerou fases 18 e 19 (que nada mudaram: "já estava corrigido"), t-7, pergunta ao Jean (35 min), checkpoint e fase 20 — 1h50m entre a QA e a republicação. O mesmo se repetiu no fechamento: as fases 22–25 do review nunca foram publicadas, e o cartão do merge pediu ao Jean "republique antes de testar". `entregar_para_qa` (e `concluir`, para o roteiro do merge) conferem: QA que prova num ambiente da ficha (não no preview) com fase de código do repositório concluída DEPOIS da última publicação (fase tipo ambiente ou `enviar_ao_ambiente`) daquele repositório → entrega recusada: "republique antes ou prove no preview"; quando o ambiente expõe o commit (GET `/versao`), a régua é "commit no ar ≠ commit da branch". | `ferramentas-techlead.ts` (`entregar_para_qa`), `atividades.ts` (última publicação por repositório) | Simulação: fase de código depois da publicação → entrega recusada com a frase. |
| 1.20 | **AU**: fase de publicação nascida na triagem (fase 20) sem `tipo: ambiente` foi ao dev, que não tem ferramenta de ambiente: 1ª tentativa perdida ("ferramenta de ambiente negada", US$ 1,05), 2ª em Opus, e o techlead publicou por fora e "julgou" a fase. `acrescentar_fase`/`responder_triagem` aceitam `tipo: 'ambiente'` (como `definir_fases`) e recusam instrução que manda publicar/enviar ao servidor sem ele. **Furou na quinta (30/10):** a fase 9 da triagem t-1 (`git reset --hard` e `git pull` em `/var/www/html/ctrle7/api/6.6.0`, `repositorio: Ctrle7Api`) passou sem `tipo: ambiente` porque não diz "publicar" — o dev recusou (sem acesso remoto), tentativa perdida; ver 1.31. | `ferramentas-triagem.ts`, `atividades.ts` (`acrescentarFases`), descrições | Fase de triagem com "publique … em homologação" sem tipo → recusa; instrução com a pasta do ambiente da ficha ou `git` nela sem tipo → recusa. |
| 1.21 | **AV**: a QA gastou 19 provas de tela falhadas (14 na rodada 1, 5 na rodada 2; ~30 s cada, 25 dos 30 min da perna) procurando como criar uma OS pela tela: alvos que a tela não tem ("placeholder=Buscar cliente", "Cliente existente", "Manutenção de aquecedor"). Clicou em `<select>` como botão, repetiu o mesmo passo 5–6 vezes e ignorou o cliente 15493 que o Jean indicou no ok do plano. Quatro coisas: a ficha do navegador ganha `roteiros` do projeto (criar OS, abrir OS N) que a QA reutiliza; a prova de tela ganha o passo "escolher opção" para `<select>`; a prova falhada devolve os alvos clicáveis visíveis junto da foto, e a terceira falha no MESMO passo para a QA ("mude o caminho ou registre não-testável"); o prompt da QA traz as observações do plano (dados de prova que o Jean deu). **Repetiu na quarta atividade (29/10 à tarde):** 19 falhas em 15 min na "Nova OS", com a regra das 3 escrita no `comoProvar` e no pedido — a trava tem de ser da ferramenta, não do prompt; e a QA provou C3 com a OS que o script criou, chamando-a de "já publicada" (o review pegou). Mais duas coisas (da avaliação da sessão executora): (e) a QA nunca clicou na sugestão do cliente, então "Criar OS" ficou desabilitado — a prova falhada devolve os seletores (classe/id/placeholder) dos campos visíveis do diálogo, e a ficha do navegador pode trazer os seletores da tela (`.busca-cliente input`, `.lista-resultados .resultado`); (f) abriu a OS pelo número (`os?os=1013`) quando a rota recebe o id — roteiro "abrir OS" na ficha. **Terceira vez na quinta (30/10), já com os `data-testid` prontos:** 18 de 66 provas falhadas, 4 OS extras em homologação — ver 1.35. | ponte do navegador (prova de tela), `navegador.json` da REIN, prompt da QA | Rodada com ≤ 3 provas falhadas por critério e o cliente do plano usado. |
| 1.22 | **AW**: `consolidar` barrado pelo pre-commit do Ctrle7Web (`contar.js`: "componentes-sem-teste subiu de 0 para 1") depois da rodada de correção: `acrescentar_fase` recusada, pergunta ao Jean (18,8 min) e o Jean renomeou o teste à mão. (a) REIN, decisão do Jean: `node testes/verificacoes/contar.js` em `comandosDeVerificacao` do Web — com AQ corrigido, a fase 7 teria visto. (b) Plataforma: hook barrando o commit libera UMA fase de correção (origem `consolidacao`) em vez de pergunta. | `ferramentas-fechamento.ts` (`consolidar`, `rodadaDeCorrecaoDoReviewJaRodou`); `Ctrle7Web/docs/.IA/environment/ambientes.json` | Hook barrando → fase de correção sem cartão. |
| 1.23 | **AX**: `decidir_teste` em PHP se contradiz com Pest. O "caso" em `.php` exige nome de método (regex sem espaço), mas o `ja-coberto` exige o caso COMO ESTÁ no arquivo — e no Pest é `it('passa por toda rota da API no roteiro')`. Na fase 25 foram 4 recusas em série (14:53: com espaço → "é o NOME do método"; em snake_case e camelCase → "não está entre os reconhecidos"). Quando o arquivo usa `it(`/`test(` (Pest), o caso é texto livre e o `--filter` recebe a descrição entre aspas. | `ferramentas-techlead.ts` (`decidir_teste`, regex do caso ~L843 e `casosDoArquivoDeTeste`) | Simulação com arquivo Pest: a descrição passa e casa com `ja-coberto`. |
| 1.24 | **AY**: triagem em Haiku para DIAGNÓSTICO de ambiente erra — a t-3 abriu fase de código para um 500 que era `config/` não publicada mais opcache (p-1 descartou as fases 13 e 14). Complemento do AN (1.13): triagem cuja causa está no servidor manda o techlead MEDIR primeiro (`consultar_ambiente`: log, arquivos publicados, `/versao`) e só então decide; ou a triagem com `fase: tipo ambiente` ou motivo citando servidor/500/publicação sobe para Sonnet. **Repetiu na quinta (30/10):** a t-1 (Haiku, 3 min, US$ 1,02) decidiu `git reset --hard` como fase de dev, contra a regra que o Jean deu na quarta atividade — ver 1.31. | prompt da triagem, `ponte/metodologia.md`, `agentes/para-ponte.ts` (modelo por momento) | Triagem de ambiente sem fase de código por hipótese. |

Ordem sugerida antes da próxima atividade: 1.16 (uma linha, alavanca tudo), 1.17, 1.20 e 1.23 (pequenos), 1.19 (médio); 1.18 é
desenho com cartão novo e ficha; 1.21, 1.22 e 1.24 para depois. Depois da quarta atividade (29/10 à noite): 1.25 (uma linha,
tira ~20 cartões de cada publicação) e 1.27 (regex) primeiro; 1.26, 1.28 e 1.29 são médios; 1.21 ganhou urgência por ter repetido. Depois da quinta (30/10): 1.31 (a receita, com o conteúdo já medido) e 1.30 primeiro — são os 58 min de cartões; 1.32 e 1.34 pequenos; 1.33 e 1.35 médios; 1.36 quando houver fôlego.

**Feito em 29/10 à tarde (por decisão do Jean):** 1.16, 1.17, 1.20 e 1.23 — `comandosDeclarados` (comandosDeTeste.ts, pura: o
ambiente da atividade só manda quando declara o campo; senão a união) no lugar da busca pelo nome do ambiente; `acrescentar_fase`
saiu da perna de triagem e `responder_triagem` reaproveita fase de mesmo nome acrescentada depois de a triagem abrir
(`reaproveitadas`); `acrescentarFases` recusa fase que manda publicar no servidor sem `tipo: 'ambiente'`
(`MANDA_PUBLICAR_NO_SERVIDOR`) e a fase da triagem aceita `tipo`; `decidir_teste` aceita a descrição do `it(…)` em arquivo Pest
(`ehArquivoPest`). Testes em `testar-comandos-de-teste` (AQ puro), `testar-agentes-ferramentas` (AQ encanamento, AR, AU, AX),
`testar-agentes-estado` e `testar-agentes-pernas` (lista da triagem). Ficam 1.18, 1.19, 1.21, 1.22 e 1.24.

**Da quarta atividade real** (`rein-2026-10-29-prove-na-homologacao-…`, verificação de porte médio, 17:14 → 20:25 UTC: 3h10m,
US$ 17,36, 1h42m esperando o Jean — 42 min nos dois gates e 57 min em 25 cartões de ambiente —, 1h29m sem as esperas: 45 min
de modelo e 44 de ferramenta; 29 cartões; 6 fases do plano, 0 acrescentadas, 2 tentativas repetidas (o script de prova
consultava `temp_osn` por `codestoque`, coluna que não existe: a fase 2 foi corrigida e a 6 reexecutada); 1 triagem, com decisão
"jean"; QA em 1 rodada, 2 de 2 testáveis (os outros 4 são de código) depois de 19 provas falhadas; review final com 1 corrige,
2 endurece e 1 nit; 3 pendências, 1 virou atividade; merge só de documentação; juiz 7,5). Rodou inteira no `g29aa` (bundle na
VPS às 16:46 UTC). **AQ provado:** o docker declarado sob `desenvolvimento` valeu na atividade de homologação — `teste-da-fase`
e `verificacao-da-fase` (pint) rodaram no contêiner nas três fases com repositório, sem recusa de `decidir_teste` por comando.
AR, AU e AX não foram exercitados (nenhuma fase acrescentada; `sem-suite` pula a regra do caso). **AT não disparou** (a QA provou
depois da publicação). **AS repetiu** por uma causa nova e pequena (AZ, abaixo). **AV repetiu** tal e qual: 19 `testar_na_tela`
falhadas em 15 min na tela "Nova OS" (8 seletores diferentes para o campo de cliente), com a regra "se o mesmo passo falhar 3
vezes, pare" escrita no `comoProvar` da fase 5 E no pedido do Jean; a QA então provou C3 abrindo a OS que o script da fase 6
criou (OS 1013) e a chamou de "já publicada" — o review final pegou, virou p-1 e sub-atividade. O reload do php8.5-fpm, que o
pedido queria "num único cartão", custou uma triagem inteira (Haiku, sessão nova por contexto de 207 mil, 2 min, US$ 0,53, duas
trocas de perna) e nunca foi medido, porque a guarda recusou o `ps` (BB). A Arquiteta levou 7 recusas de forma (SPEC com 2.324
caracteres > 2.000; `definir_fases` sem `provaPor`; motivo de pendência 1.040 > 600; `concluir_atividade` três vezes: `a-1`
apontado duas vezes, depois `a-1` sem destino, depois `fraseParaOJean` 443 > 400) — cada uma, uma volta de Opus com ~200 mil
de contexto: é o item (b) da §1 de novo, para a fase 2. A sessão que executou avaliou por outro ângulo em
`docs/AVALIACAO-PROVA-P2B-REIN.md` e chegou aos mesmos cinco achados grandes; o que só ela viu está incorporado abaixo: o
cartão do reload oferecia "Faça o reload"/"Depois" (um clique que não roda nada, tomado como feito — em 1.28); os seletores
certos da "Nova OS" (`.busca-cliente input`, `.lista-resultados .resultado`, placeholder "Nome ou documento…") estavam no
código do Web, que a QA não lê, e `css=input:visible` pegou a busca global do Ctrl-e (em 1.21); a Arquiteta chutou nome de
coluna três vezes (`criada_em`, `fonte` nas consultas da SPEC; `codestoque` no script) sem ler o schema (1.29). Achados novos:

| # | Item | Onde | Pronto quando |
|---|---|---|---|
| 1.25 | **AZ**: o techlead não tem `publicar_no_ambiente`. O plano mandou "monte UM plano em publicar_no_ambiente com estes 15 passos" (fase 4) e "com 4 passos" (fase 5), e o próprio texto que `executar_fase` devolve numa fase de ambiente diz "cumpra com … publicar_no_ambiente (a publicação com mais de um passo, num ok só)" (`arquiteta.ts` ~L8032) — mas `FERRAMENTAS_POR_PAPEL.techlead` não a lista (só `arquiteta-fechamento`). O techlead anotou "publicar_no_ambiente não está nas ferramentas do techlead" (evidencia-fase4.txt) e publicou passo a passo: 15 cartões na fase 4 (18:43 → 19:16, 33 min para `mv` e `artisan` de segundos), 4 na fase 5, 6 na fase 6 — 57 min do Jean. É a camada (b) do AS (1.18) que JÁ EXISTE; falta dar a ferramenta a quem executa a fase de ambiente (com o mesmo botão "Executar o plano"). A camada (a), a receita na ficha, continua em 1.18. | `agentes/papeis.ts` (lista do techlead), `testar-agentes-pernas` (linha de ferramentas), `testar-agentes-ferramentas` | Fase de ambiente com N passos → 1 cartão; a lab prova o techlead chamando `publicar_no_ambiente`. |
| 1.26 | **BA**: `sem-suite` é a situação errada para "fase sem teste" e ainda roda o corredor. As fases 1–3 não tinham teste a escrever (assinatura md5 da árvore, script descartável em `provas/`, build do `dist/`), e a única saída do techlead foi declarar `sem-suite` — uma afirmação sobre o REPOSITÓRIO, falsa para a Ctrle7Api. Depois disso `comandoDoTesteDecidido` montou o corredor declarado com o arquivo e o caso: `php artisan test provas/api/assinatura.txt --filter="grava commit, …"` (exit 2), `npm test -- dist/index.html -t "build de produção…"` (exit 1), `php artisan test provas/prova-api/prova.php --filter="script descartável…"` (exit 2, duas vezes). O techlead recebeu "saiu 2 — forte evidência de falhou" nas quatro e julgou `passou: true` nas quatro, com razão: o portão do teste virou ruído. Antes disso, `decidir_teste` recusou duas vezes os comandos de conferência que o techlead quis (o md5 e o `ls dist && grep …`), porque `sem-suite` só aceita `php -l`. Situação nova `sem-teste` (fase que não escreve teste: a prova é o `comoProvar` e comandos de leitura): o corredor NÃO monta (`teste-da-fase` com `comando: null` e "não se aplica" no pacote), e `comando` aceita leitura (`cat`, `grep`, `ls`, `md5sum`, `php -l`) que o harness roda e anexa. `sem-suite` fica para repositório sem suíte de verdade (e recusa quando a ficha declara `comandosDeTeste`). | `ferramentas-techlead.ts` (`decidirTeste`, `comandoDoTesteDecidido`, `blocoDoTesteDecididoParaODev`), `arquiteta.ts` (teste da fase), `atividades.ts` (tipo) | Simulação: fase `sem-teste` → `teste-da-fase` sem comando, leitura anexada; `sem-suite` com `comandosDeTeste` declarado → recusa. |
| 1.27 | **BB**: duas leituras recusadas pela guarda, as duas conferidas com `classificar` do `risco.ts`: (a) `ps -o pid,lstart,cmd -C php-fpm8.5`, `ps -eo pid,lstart,cmd \| grep php-fpm` e `ps aux` caem em "lê o ambiente de outros processos (ps com opção de ambiente)" — a regra confunde `-e` (todos os processos) e `-o …cmd` com o `e`/`environ` do BSD; o techlead queria o `lstart` do php-fpm para MEDIR o reload (o review final marcou a falta como [endurece]); (b) `LC_ALL=C find … \| sort \| xargs md5sum \| cut \| md5sum` é "irreversível" por causa do prefixo `LC_ALL=C` (a mesma linha com `env LC_ALL=C sort` é livre; `xargs md5sum` e `md5sum` são livres) — custou duas recusas e um contorno. Tirar os prefixos `NOME=valor` antes de classificar (só quando o resto é leitura) e deixar o `ps` sem `e`/`environ`/`eww` como leitura (`-o pid,lstart,comm`, `-C`, `-e`, `aux`). | `risco.ts` (`LEITURA_PURA`, regra do `ps`), `testar-risco.mjs` | Os três `ps` e o `LC_ALL=C find` da atividade classificados como livres; `ps e`/`ps -o environ` seguem recusados. |
| 1.28 | **BC**: o techlead não tem um cartão "faça você". O reload do php8.5-fpm exige `sudo`, que a guarda recusa sempre — e o techlead não pode perguntar ao Jean: foi `pedir_triagem` (bloqueia) → Arquiteta em Haiku (sessão nova, 2 min, US$ 0,53) → `perguntar_ao_jean` (1,2 min) → `responder_triagem` → techlead retomado: 3,5 min e duas trocas de perna para o "único cartão" do pedido, e sem medição depois (BB). `executar_no_ambiente` com comando que a ficha marca como "do Jean" (a receita do AS: "reload do php-fpm: Jean"; ou `sudo`/`systemctl` na pasta do ambiente) emite um cartão "rode você no servidor: `…` — e clique Feito", grava a resposta como evidência e devolve ao techlead, que mede em seguida (`ps -o lstart`). Sem triagem e sem Arquiteta. E o cartão é de CONFIRMAÇÃO, no passado: "Rodei" / "Ainda não" — o de 19:18 oferecia "Faça o reload" / "Depois", o clique não roda nada e a Arquiteta seguiu como se estivesse feito (`perguntar_ao_jean` recusa opção no imperativo quando a pergunta pede uma ação do Jean fora da plataforma). | `arquiteta.ts` (handler de `executar_no_ambiente`, `perguntar_ao_jean`), `Pedido.tsx` (cartão "faça você"), ficha do ambiente | Fase de publicação com reload → 1 cartão do techlead com "Rodei", resposta em `provas/`, `ps` conferido. |
| 1.29 | **BD**: SQL chutado três vezes na mesma atividade — `criada_em` e `fonte` nas consultas da SPEC (17:26, 17:27, "Unknown column") e `codestoque` em `temp_osn` no script da fase 2, que custou a tentativa 1 da fase 6, a OS 12 e a pendência 975186 na base. Ninguém leu `information_schema.COLUMNS` antes de escrever. Duas camadas: `consultar_ambiente` tipo `sql`, ao receber "Unknown column 'X' in …", roda `SHOW COLUMNS FROM <tabela>` e anexa as colunas à resposta (a correção vem na mesma volta); e a fase cuja instrução manda escrever SQL ou script contra tabela do legado leva as colunas da tabela no pacote (a Arquiteta consulta antes de `definir_fases`, ou a ferramenta recusa instrução com `SELECT`/`FROM <tabela>` sem a consulta no `observacoes/`). | `ponte/ambiente.mjs` (sql), `arquiteta.ts` (`consultar_ambiente`), `ponte/metodologia.md` | Consulta com coluna errada devolve as colunas da tabela; fase com SQL sem schema consultado → recusa. |

**Feito em 29/10 à noite (por decisão do Jean):** 1.25, 1.26, 1.27, 1.28 e 1.29 — `publicar_no_ambiente` na lista do techlead
(`papeis.ts`); situação `sem-teste` em `decidir_teste` (`ehSituacaoSemCorredor`, `ehComandoDeLeituraDaFase`; `comandoDoTesteDecidido` não
monta corredor e o harness não roda teste na fase; `sem-suite` recusado com comando declarado); `psComOpcaoDeAmbiente` só olha o estágio do
`ps` e `ehLeitura` tira o prefixo `NOME=valor` (`risco.ts`); cartão "faça você" (`COMANDO_DO_JEAN`, botões "Rodei"/"Ainda não") em
`executar_no_ambiente` e recusa de opção no imperativo em `perguntar_ao_jean` (`OPCAO_NO_IMPERATIVO`); `sqlSchema.ts` novo — colunas da tabela
anexadas à consulta que falha por coluna desconhecida, e `definirFases`/`acrescentarFases` recusam SQL em tabela sem schema consultado
(`sqlSemSchemaNaFase`). Testes: `testar-risco` (BB), `testar-sql-schema` (novo), `testar-agentes-ferramentas` (BA, BC), `testar-agentes-estado`.
O que NÃO tem prova a seco e fica para a próxima atividade da REIN: o cartão de `publicar_no_ambiente` pelo techlead de ponta a ponta (a lab
não alcança a ponte de ambientes) e o SHOW COLUMNS de verdade contra o banco da homologação.

**Da quinta atividade real** (`rein-2026-10-29-faca-a-busca-de-peca-…`, desenvolvimento de porte grande, 21:30 → 02:59 UTC: 5h29m,
US$ 61,05 — fases e reviews 41,03, condução 20,02 (33%: Arquiteta 8,28, techlead 7,36, QA 2,55, PO 1,85) —, 63,8 min esperando o
Jean em 29 cartões (6 min nos três gates e na pergunta da PO; 58 min em 22 cartões de ambiente e 3 perguntas), 4h25m sem as
esperas; 18 fases (8 do plano, 10 acrescentadas: 3 triagem, 2 QA, 1 techlead, 2 review, 2 ja-existia), 3 tentativas repetidas
(6, 9, 15); 4 triagens (3 em Haiku); QA em 2 rodadas, 66 provas de tela (18 falhadas), 5 de 9 provados, C6 reprovado nas duas;
review final 2 bloqueia + 3 corrige; 6 pendências; merge em 2 repositórios com uma ADR; juiz 7,1). Primeira a rodar inteira no
`g29ab`. **Provados:** AZ — o techlead chamou `publicar_no_ambiente` 4 vezes (11, 3 e 2 passos rodaram num ok cada; 1 recusado
pela guarda por caminho relativo, 1 pelo Jean); BA — `sem-teste` nas fases 9, 10, 13 e 17, nenhum corredor rodou nelas, leitura
anexada (`git log`, `php -l`); BB — `ps -o pid,lstart,comm -C php-fpm8.5` aceito às 00:15 e nenhuma leitura recusada por `ps` ou
prefixo; BC — o cartão "faça você" do reload saiu do techlead às 00:13 com Rodei/Ainda não, respondido em 1,8 min, gravado em
`consultas-ao-ambiente.md` e medido em seguida (o `julgar_fase` 8 cita o worker novo); BD camada 1 — a consulta com `criado_em`
(01:33) voltou com as colunas de `os3_os` e a seguinte usou `created_at`. BD camada 2 (recusa de fase com SQL sem schema), AR,
AX e AT não foram exercitados. **O que não caiu:** os cartões de ambiente — 22 contra 25 na quarta, porque envios e `rm` ficaram
soltos (BE); a receita de publicação (AS, terceira vez: BF); a QA procurando a tela (AV, terceira vez: BJ) e provando um build
velho (BG). Dois custos novos e grandes: 53 min e US$ 7,42 do dev num impasse (BH) e 54 min do C6 falso (BG). Achados novos:

| # | Item | Onde | Pronto quando |
|---|---|---|---|
| 1.30 | **BE**: `enviar_ao_ambiente` não confere o destino antes do cartão. `database.novo` já existia (sobra da pub29b); o techlead escreveu no próprio cartão "se recusar por já existir, apago a sobra antes", o Jean clicou, a ponte esperou 12 min (719 s, 23:21 → 23:33) e falhou em `mkdir: File exists` — mais dois cartões (o `rm` e o reenvio). E os envios e escritas continuam soltos: 22 cartões de ambiente (23:11 → 01:11, 58 min do Jean) mesmo com o AZ, porque o plano serviu só para os `mv` (4 planos: 11, 3, 3 recusado e 2 passos) — 5 envios e 6 `rm -rf` de sobras foram um cartão cada, embora `publicar_no_ambiente` já aceite passo `enviar` e `rm`. (a) `enviar_ao_ambiente` roda `test -e <destino>` (leitura) antes do cartão e recusa com "já existe: apague no plano ou troque o nome"; (b) a fase de ambiente é UM plano — a 2ª escrita ou envio solto na mesma fase devolve "junte no plano (passo enviar/comando)", e o texto que `executar_fase` dá à fase de ambiente diz que envios, `rm` de sobras e `mv` vão juntos. | `arquiteta.ts` (`enviar_ao_ambiente`, `executar_no_ambiente`, texto da fase de ambiente ~L8087), descrições | Publicação da Api (4 envios + 8 `mv` + migrate/caches + 6 `rm`) em 1 cartão; destino existente recusado sem cartão. |
| 1.31 | **BF**: a receita de publicação segue na cabeça do Jean (1.18, terceira atividade seguida). A triagem t-1 (Haiku) decidiu `git reset --hard` + `git pull` como fase de DEV (fase 9, `Ctrle7Api`): a guarda recusou o reset duas vezes (certo — "apaga o que o git não versiona, inclusive a .IA"), o Jean ditou a ordem num cartão (23:12: backup, fetch, reset) e oito minutos depois a regra de verdade (23:20: "não mexa no git do servidor: troca de pastas .novo + mv .pubNN, md5 contra a branch"); o dev recusou a fase 9 (sem acesso remoto), tentativa perdida, triagem t-3 para descartá-la (p-1). O build do Web não estava no plano: triagem t-2 e uma pergunta ao Jean com a recomendação errada ("dist/ está OK") → fase 10. A publicação deixou a própria camada de sobras (`app/config/database/routes.pub30a`, `backup-pub30a.tgz`, web `6.6.0.pub30a` e `.pub30b`, cinco `6.6.0.anterior-*`: p-3) — o próximo pedido terá outro C9 — e o techlead propôs apagar o `6.6.0.pub30a` (o Web de ANTES da atividade) no plano seguinte; o Jean barrou. O conteúdo da receita já está medido: Api por troca de pastas (`app`, `routes`, `config`, `database` → `.novo`, `mv` para `.pubNN`, `migrate --force`, `config:cache`, `route:cache`); Web por build (`npm ci` + `VITE_BASE`/`VITE_API_URL`, `COMMIT.txt`) e troca de pasta; reload do php8.5-fpm pelo Jean (cartão Rodei) e `ps -o lstart` depois; conferência por `/versao` e `grep` no bundle; nunca git no servidor; UM backup por publicação (o `.pubNN` anterior sai no mesmo plano; o de antes da atividade, nunca). Vai para o `ambientes.json` da REIN (campo `publicacao`) e entra no plano desde o gate (fase de build + fase de ambiente com a receita no pacote). Complementos: AU (1.20) também recusa instrução que cita a pasta do ambiente da ficha ou `git` nela sem `tipo: ambiente`; o plano de publicação recusa `rm` de pasta que o índice de escritas registrou como backup de outra publicação. | ficha da REIN (`ambientes.json`), `atividades.ts` (`definirFases`/`acrescentarFases`), `ferramentas-triagem.ts`, prompt do plano, `arquiteta.ts` (guarda do plano) | O plano da próxima publicação nasce com build + fase de ambiente com a receita; fase de dev com caminho do servidor → recusa; o Jean não dita a ordem em cartão nenhum. |
| 1.32 | **BG**: a QA provou em homologação um build velho. C6 reprovado nas duas rodadas (00:18 e 00:45): na 1ª o defeito era real (dois botões "Criar OS" em v-if/v-else → fase 11); na 2ª o código já estava certo, mas o Web no ar era o pub30a (build das 00:08, anterior à fase 11) — a fase 12 "corrigir" não achou nada, a 13 refez o build, a republicação foi às 01:11 e NINGUÉM reabriu a tela depois (o fechamento provou por `grep` no bundle e deixou "não confirmado" no histórico). 54 min (00:18 → 01:12), 2 rodadas de QA (US$ 2,54 de condução), fases 11-13, e o review final gastou o "NÓ" nisso. A plataforma sabe as duas horas: o índice de escritas do ambiente (`registrarEscritaNoIndice`) tem a última publicação, e a fase de correção tem repositório e hora. `entregar_para_qa` com prova hospedada (o `comoProvar` cita o ambiente) e fase de correção em repositório publicado DEPOIS da última publicação → recusa: "o build no ar é das HH:MM, anterior à fase N — publique (fase de ambiente) antes da QA"; e o prompt da QA traz a hora do build no ar. | `ferramentas-techlead.ts` (`entregar_para_qa`), índice de escritas do ambiente, prompt da QA | Correção do Web depois da publicação → a entrega à QA exige republicação; a QA não reprova por build defasado. |
| 1.33 | **BH**: beco sem fim na fase 15. O dev levou 53 min e US$ 7,42 (12% da atividade; 72 chamadas; contexto a 399 mil) para provar que `tem_mais` não tem correção stateless com `(page, itens, total)` — e saiu sem diff do item 1. O techlead então pediu triagem (bloqueia), a Arquiteta ofereceu 3 opções ao Jean, que deu uma quarta (o front decide pelo `meta.total`): fases 17 e 18, 5 min de trabalho. A instrução vinha do review final ("corrija a fórmula") como [bloqueia], sem olhar se era corrigível; e o dev não tem teto de impasse. (a) Executor: ao concluir que a instrução não se cumpre como escrita, para em ≤ 10 min e devolve "impasse: <fato>, <alternativas>" (bloco no prompt do dev; o harness marca o `fase-fim` como `impasse`), e o techlead vai direto à triagem com os achados. (b) Teto por fase: fase sem diff depois de N min (ou 2× o custo médio das fases do plano) é interrompida e julgada como impasse. (c) O revisor que marca [bloqueia] numa fórmula diz a correção que espera ou "decisão de contrato — triagem", nunca só "corrija". | prompt do executor, `arquiteta.ts` (`executar_fase`, tetos da fase), prompt do revisor | Fase sem diff para em ≤ 10 min com "impasse"; nenhuma fase passa de 2× a média sem ser interrompida. |
| 1.34 | **BI**: a Arquiteta perguntou ao Jean o que ela mesma mede: "o dist/ em `/var/www/html/ctrle7/web/6.6.0` está atualizado?" (00:07:49), com a opção "Conferir no servidor — você acessa o servidor remoto" e a recomendação errada ("dist/ está OK, use o que tem"); o Jean respondeu em 18 s e mandou gerar. Ela tinha `consultar_ambiente` (chamou 30 vezes na atividade). `perguntar_ao_jean` recusa pergunta sobre estado de arquivo, pasta ou serviço de um ambiente da ficha ("meça com consultar_ambiente: `ls -la`, `cat COMMIT.txt`, `/versao`") — complemento de AN e AY. | `arquiteta.ts` (`perguntar_ao_jean`) | Pergunta sobre o servidor → recusa com a consulta sugerida. |
| 1.35 | **BJ**: a QA de novo (terceira repetição do AV, agora com os `data-testid` no ar): 66 provas de tela, 18 falhadas (27%), 40 min nas duas rodadas. "Nova OS" pelo texto do menu falhou 2× no começo; a troca de loja no `<select>` por teclado (ArrowDown, letra T) criou 3 OS por engano na loja TUBIS (1014, 1015, 1016), e a rodada 2 criou outra (1018) em vez de reusar a 17 — quatro OS reais em homologação, cada uma com pendência no Ctrl-e (`temp_osn` 975188-975192), anotadas em p-2 e sujando o C8 da próxima prova. O passo "escolher opção" do select (1.21) vira urgente; a rodada 2 recebe os dados da rodada 1 (`qa.json` guarda "OS criada: 17") e reusa quando o critério não é "criar"; e a criação de dado em ambiente hospedado tem teto por atividade (a SPEC diz "uma OS criada do zero": a 2ª criação pede confirmação do techlead). | ponte do navegador, prompt da QA, `qa.json` (dados da rodada) | Rodada com ≤ 3 falhas e nenhuma OS extra. |
| 1.36 | **BK**: miúdos da quinta atividade. `chamar_api` negado ao techlead (00:15:38; conferiu por `curl` em `consultar_ambiente`): dar ao techlead para a conferência pós-publicação pela URL da ficha. `marcar_fase` negado ao techlead (02:45:57; o caminho é `julgar_fase ja_existia` — a resposta da triagem deve dizer). `responder_triagem` com campo `registrar` desconhecido (1). Recusas de forma, 20 (juiz): `pedir_triagem` motivo > 600 ×2 (727, 965), `decidir_teste` caso > 200 ×2, `julgar_fase` veredito > 400, SPEC > 2000 ×2, rótulo de opção > 40, critérios não reconhecidos (formato "## Como saber que ficou certo"), `aprovar_spec` ×2 — item (b) da §1 de novo. `consultar_ambiente` recusa `../../web/` ("sobe") mas aceita o caminho absoluto: a ficha da REIN tem só a pasta da api, e o web é irmão — ficha com as duas pastas, ou a recusa dizer "use o caminho absoluto". A leitura da fase `sem-teste` roda na pasta do repositório: `ls provas/dist-pub30a/` saiu 2 e `cat provas/dist-pub30b/COMMIT.txt` saiu 1 (as provas ficam na atividade) — o resultado diz a pasta em que rodou e aceita caminho da atividade. Fase 6 tentativa 1 perdida (Opus na 2ª, US$ 3,79 no total) porque `TabelaItensOs.vue` estava no `naoTocar` da fase 5, ainda em curso: `executar_fase` de fase cujo `naoTocar` cobre arquivo de que ela precisa espera a dona terminar, em vez de mandar o dev parar. `executar_fases` devolveu 55 mil caracteres (acima do teto da ferramenta). | vários | — |
| 1.37 | **BL** (decisão do Jean, 30/10): ferramenta de leitura só para a QA. A QA não lê código e por isso procurou a tela às cegas em três atividades (modo de edição, seletores, rotas estavam no `.vue`). Dar Read/Grep/Glob nativos não é seguro: a perna roda com `tools: []` e o gancho de permissão não dispara em toda chamada (memória "SDK aprova leitura sem canUseTool"). Ferramenta MCP `ler_tela_no_codigo` (grep, ler trecho, listar) com a checagem DENTRO do handler: só `src/`, `resources/`, `app/` dos repositórios do projeto; nunca `.env*`, `.git`, `docs/.IA/environment`, `~/acessos`, `..`; teto de 60 linhas por leitura e 20 chamadas por rodada; cada chamada vai para `provas/qa/leituras.md`. O prompt da QA passa a dizer "antes de procurar um alvo, leia o componente da tela (data-testid, rota, modo de edição)". | `arquiteta.ts` (ferramenta), `papeis.ts` (lista da QA), `ferramentas-qa.ts`, lab | A lab prova a leitura dentro de `src/` e a recusa fora; a próxima rodada da QA tem ≤ 3 provas falhadas. |

**Feito em 30/10 de madrugada (por decisão do Jean, com `docs/AVALIACAO-PECA-REIN.md`):** 1.30 (BE: `ls -d` do destino antes do cartão em
`enviar_ao_ambiente`; teto de 2 escritas soltas por fase de ambiente, a 3ª manda para o plano), 1.31 (BF: `publicacao` na ficha — `receitaDePublicacao.ts`,
`ambientes.ts`; receita no plano e na fase; `definir_fases` exige fase de build; git "nunca" e backup da própria atividade como guarda; `MEXE_NO_SERVIDOR`
estende o AU; `git checkout -- .`/`restore .`/`stash` barrados no `risco.ts`), 1.32 (BG: `publicacaoNoAr.ts`, `entregar_para_qa`/`concluir_atividade`
recusam publicação defasada; `Fase.concluidaEmIso`), 1.33 (BH: `agentes/impasse.ts`, vigia de 15 min sem escrita com sentinela de interrupção, fase
em IMPASSE sem tentativa 2 até a triagem, bloco do dev e frase do revisor), 1.34 (BI: `perguntar_ao_jean` recusa pergunta sobre o estado do
servidor), 1.35 (BJ: passo `escolher`, limite de 3 falhas no mesmo passo e 15 provas por rodada NA ferramenta, `dados_criados` no veredito e
"REUSE" na rodada seguinte, `roteiros` em `navegador.json`), 1.36 (BK: `chamar_api` ao techlead, leitura `sem-teste` em `provas/` roda na atividade,
recusa de `..` diz "use o caminho absoluto", resposta da triagem diz `julgar_fase ja_existia`), 1.24 (AY: triagem de ambiente/contrato no Opus,
`modeloPorque` no evento) e a linha "Tetos de texto" em todo prompt (item (b) da §1). Testes novos: `testar-receita-de-publicacao`,
`testar-publicacao-no-ar`, `testar-impasse`; casos em risco, ambientes, navegador, pernas, estado e na lab (BI, BF/BE, BG, BH, B/C/D da QA).
**Ficou de fora, por decisão a tomar:** (a) a QA ler o código do Web (Read/Grep/Glob) — a perna da QA não tem ferramenta nativa e o gancho de
permissão não dispara em toda chamada; o caminho seguro é uma ferramenta MCP só de leitura para a QA, ou `observar_projeto` com teto — é
mudança do contrato "sem ler código", do Jean; (b) o review final ANTES da publicação (AVALIACAO §2.1) — muda a ordem dos estados; com o BG
a correção pós-review exige republicar, que é o custo de hoje; (c) `.IA` da REIN: o `publicacao` da ficha (`docs/.IA/environment/ambientes.json`
do projeto rein) é documentação do projeto — o conteúdo pronto está no fecho desta rodada e entra pela Arquiteta ou pela mão do Jean;
(d) o esquema de `navegador.json` é da mikoshi-web (`servidor/qa.ts`): a tela de Configuração precisa conhecer `roteiros` para não os perder.
**Sem prova real ainda:** o vigia de impasse com o SDK de verdade, a triagem no Opus numa atividade, o `ls -d` contra o servidor da REIN e
o plano único com envios e `rm` juntos.

**Feito em 30/10 de manhã (lote FLUXO-V3, `docs/FLUXO-V3.md` §5, por decisão do Jean — "implantar com todas as recomendações"):** F1 (o review do
código ANTES da publicação, só em plano com fase de publicação: `Atividade.revisaoDoCodigo`, `entregarParaRevisao`/`liberarPublicacao`, o momento
`revisao` da Arquiteta em `papeis.ts`/`metodologia.md`, `entregar_para_revisao` do techlead, `liberar_publicacao` que exige o review final e
achado com destino, `entregar_para_qa` recusada antes da liberação, abertura inline da revisão na ponte, fechamento enxuto); F2 (o passo
`build` do plano de `publicar_no_ambiente`, `ambiente.mjs`, `buildQueFaltaNoPlano`; `definir_fases` não exige mais fase de build); F3
(`recusaDoCorteDoPlano` 2/3/5 fases de código por porte e `faseSoDePontosDeProva`, ambos recusa em `definir_fases`); F4 (`documentar` só base
da verdade; `concluir_atividade.para_documentar` → `observacoes/para-documentar.md`); F5 (`ponte/documentador.mjs`: Sonnet, só `docs/.IA`,
commit na base depois do merge, push onde o deploy é autônomo, `documentacao-pendente.md` onde o merge é do Jean; linha na Frequência da web);
F6 (rodada 2 da QA herda o que passou; abertura lista "A PROVAR"); F7 (`ler_tela_no_codigo`); 0.10 (`natureza`/`rotulo` declarados em cada
`perguntar`); o cartão da web ganhou o refino do plano de fases. Provas secas: lab dos agentes (bloco F1, F6/F7, (16) refeito para a recusa),
`testar-agentes-estado` (c-v3), `testar-documentador` (novo), `testar-publicacao` (bloco 11), `testar-metodologia`. NÃO provado em atividade
real: a ordem nova inteira numa atividade da REIN, o documentador contra um repositório de verdade e o passo build contra o servidor — a
sexta atividade real é a régua.

**A sexta atividade real (30/10 de manhã, "feche a integração da OS com o Ctrl-e", `docs/AVALIACAO-FECHAMENTO-REIN.md`)** foi a primeira com o
FLUXO-V3, que fez o que prometia: 1h57 e US$ 26,97 (a quinta: 5h29 e US$ 61,05), 9 fases (6 do plano + 3 do review), 0 triagens, 7 cartões
(3 de ambiente), 30 recusas, QA aprovada na primeira rodada — o review rodou antes da publicação e a QA mediu o código final pela primeira vez em
quatro atividades; o documentador de fundo commitou a `.IA` da Api (`f254507`). Juiz 6,9 (a régua dele estava velha: BS). Achados:

| # | Item | Onde | Pronto quando |
|---|---|---|---|
| 1.38 | **BM**: `decidir_teste` grava UM caso e o dev lê "escreva SÓ este caso". A fase 2 pedia cinco, a 8 pedia dois; nas duas o dev escreveu um, o techlead reprovou e a tentativa 2 completou (~US$ 1,60 e 6 min). `outros_casos` (até 8, `{arquivo?, caso}`, só novo/estendido): o dev recebe a lista inteira, o comando roda os arquivos decididos inteiros, `julgar_fase` aceita os arquivos dos outros casos; a resposta de `decidir_teste` sem a lista lembra "se a instrução pede mais de um caso, decida de novo com outros_casos". | `ferramentas-techlead.ts`, `atividades.ts` (`TesteDecidido.outros`), descrição | Fase de N casos fecha na tentativa 1. |
| 1.39 | **BN**: as correções do review não viravam dependência da publicação — o techlead propôs "a 8 e a 6 podem rodar juntas" (seria o build velho na QA de novo). `acrescentarFases`: fase de código nova entra no `depende` de toda fase de ambiente que ainda não rodou, e a resposta diz. | `atividades.ts` (`acrescentarFases`) | A publicação nunca roda antes do último código. |
| 1.40 | **BO**: veredito reprovado de critério que só a fase de publicação atende (sem repositório), num projeto de vários repositórios: `acrescentarFases` recusava ("diga em qual repositório") e a QA ficou presa — a falha era de dado (OS 17 sem `temp_osn`). Agora a rodada conta e a bola vai à Arquiteta (`revisao`, `paraArquiteta`), que decide: fase de ambiente, fase de código com repositório, ou pergunta ao Jean; a abertura do fechamento avisa do reprovado. | `atividades.ts` (`registrarVereditoQa`), `ferramentas-qa.ts`, `ponte-arquiteta.mjs` (`resumoDaQa`) | Reprovado por ambiente não trava a QA. |
| 1.41 | **BP**: o host da tela. O plano disse c5 (a tela de LOGIN) e o sistema abre no cdn; o "use cdn" do Jean foi escrito no cartão do techlead e não chegou à QA. (a) O passo de login de `testar_na_tela` diz "entrou em <origem/caminho> — abra as telas neste host"; (b) a ficha no prompt da QA rotula "tela de login" e diz onde o sistema abre (`urlContem`); (c) `complementosDoJean`: o que o Jean ESCREVEU nos cartões desta atividade (de qualquer papel; o texto padrão da opção sai) vai à abertura da QA. | `ponte/navegador.mjs`, `ponte-arquiteta.mjs` | A primeira prova da QA abre no host certo. |
| 1.42 | **BQ**: (a) a fase 3 pôs um ternário de domínio num Repository e só o review pegou (`CamadasTest`). A suíte `--testsuite=Arquitetura` entra nos `comandosDeVerificacao` da Api — é DADO da ficha da REIN (`Ctrle7Api/docs/.IA/environment/ambientes.json`), não código: entra pela mão do Jean. (b) A suíte inteira depois da correção do review (p-4) foi recusada pela regra "uma rodada de correção"; `conferir_correcao` sem suíte inteira é decisão do Jean de 27/10 (~19 min) — **decisão a tomar**: fase de medição isenta da regra, ou a suíte inteira no `conferir_correcao`. | ficha da REIN; `arquiteta.ts` (`acrescentar_fase`, `conferir_correcao`) | (a) entra na ficha; (b) decidido. |
| 1.43 | **BR**: o md5 da `app` nunca foi comparado com o da branch e a conclusão disse que foi. O envio (`enviar_ao_ambiente` e o passo `enviar` do plano) calcula a impressão digital dos dois lados (md5 dos arquivos em ordem de caminho, igual a `find . -type f | sort | md5sum`) e diz "igual nos dois lados" — diferente vira falha do envio. | `ponte/ambiente.mjs` (`impressaoDigitalLocal`, `lerSaidaDoEnvio`) | A conferência C8 sai pronta do envio. |
| 1.44 | **BS**: a régua do juiz dizia "achado do review final NÃO vira fase" (regra de 22/10) e deu 3/10 em "seguiu o contrato" pela rodada de correção, que é o fluxo de 28/10 e do FLUXO-V3. A regra agora diz que a rodada de correção É o contrato e que desvio é a segunda rodada. | `ponte/juiz.mjs`, `testar-juiz` | Nota (a) sem punir a rodada de correção. |
| 1.45 | **BT**: miúdos. O historiador não conhecia `entregar_para_revisao`/`liberar_publicacao` ("passagem desconhecida"). O revisor não lia a saída da própria tarefa em segundo plano (`/tmp/claude-<uid>/…`, envelope) e rodou a suíte de novo — a pasta entra nas raízes extras. `VITE_*=` dentro de `bash -lc '…'` virava caminho fora da raiz. `consultar_ambiente` no MariaDB acrescenta `LIMIT 100` quando a falta do limite é a única objeção. Passo `conferir` com `ausente: true` (a QA provou "o Ver mais sumiu" por um clique que falhou). Teto de 5 falhas somadas por rodada de tela, em passos diferentes. A segunda tentativa do mesmo campo depois de uma recusa por tamanho ganha folga de 15% (4 recusas no fechamento; a SPEC fica de fora). A mensagem do teto de observações do techlead na publicação manda a `consultar_ambiente`, não a `decidir_teste`. Regras no `metodologia.md`: a SPEC descreve a massa de teste pelo tipo (nunca "a OS 17"); fase que muda o que uma função lança leva os chamadores na instrução; o host da tela não é o do login. | vários | — |

**Feito em 30/10 à tarde (por decisão do Jean, com `docs/AVALIACAO-FECHAMENTO-REIN.md` — "monte o lote com os itens da avaliação, por
impacto"):** 1.38 a 1.41, 1.43 a 1.45 e a parte de prompt do 1.42. Fica com o Jean: o 1.42 (a) (a linha na ficha da Api) e a decisão do 1.42 (b).

**Feito em 30/10 à noite (lote da avaliação de todos os agentes, `docs/AVALIACAO-AGENTES.md` §4 — "aplicar os pontos nos agentes"):**
triagem com memória do plano (abertura em sessão nova com discovery e decisões; triagem em Opus retoma a sessão; "diga o que conferiu" antes de
perguntar); a QA só recebe critérios tela/api e a conta é só deles; `entregar_veredito_qa` grava `roteiros` que andaram na ficha; a entrega à QA
é por repositório e recusa envio com impressão digital diferente (índice do ambiente com `repositorios`/`impressao`); review sem suíte não libera
publicação nem commit até uma fase de MEDIÇÃO (`medicao: true`; linha `Suíte:` obrigatória no veredito do revisor); teste que não iniciou
(255/127 ou < 1 s) não é ok (`teste_nao_rodou_porque`); `aprovar_spec` exige uma olhada na experiência; `definir_fases` recusa massa concreta
sem `consultar_ambiente`; dieta de contexto do techlead (diff inline até 3 mil, caminho do `.diff`); história final só do historiador;
`concluir_atividade` recusa "md5 conferido" sem prova; historiador/juiz com `tools: []`, retry, custo medido e juiz no jsonl arquivado; recusa de
forma fora da nota de contrato; documentador com teto por repositório, "Não documentei" e trailer; `vigia.log` limpo. Provas secas: lab
"tudo certo", `test:agentes-estado` (h), `test:publicacao-no-ar` 55, `test:historiador` 19, `test:juiz` 59, `test:documentador` 9,
`test:agentes-pernas` 416, `test:metodologia`, web 304+. NÃO provado em atividade real; a próxima atividade grande da REIN é a régua
(metas: condução < 35%, 0 perguntas na triagem, nenhuma `sessao-nova` por contexto, juiz ordenando igual ao humano). Fica para depois:
`conferir_correcao` rodar a suíte (hoje aceita a medição); `medir` somando o custo do fundo; a dimensão "honestidade" do juiz.

**Feito em 31/10 de madrugada (a Conversa, `docs/CONVERSA-NA-WEB.md`, decisão do Jean em 30/10):** E1 a E4 — Claude Code puro por
projeto dentro da web, no lugar da Frequência: `ponte/conversa-projeto.mjs` + unidade `mikoshi-conversa@<apelido>`; a aba Conversa na
web (rotas, SSE, cartão, caixa); o clone `~/projetos/mikoshi` na VPS com a receita local `scripts/implantar-ponte.sh` (a ponte passa a
ser implantada pela VPS); as casas `~/claude/<apelido>/`; provado com o laboratorio, a REIN (avaliação da última atividade) e a
Mikoshi (uma correção real com commit, push e implantação pela receita, todos por cartão). O token do GitHub da VPS (`teste1mi`, fine-grained, vence em 15/11/2026) ganhou acesso a `mikoshi`, `mikoshi-web` e
`prototio-ctrle-v2` em 31/10: o clone segue `origin/g29-agentes` e faz push direto; o remoto `espelho` fica de reserva.

**A sétima atividade real (01/11, "GET /clientes/{cod} pelos métodos da Jeni", só no Ctrle, `docs/AVALIACAO-GET-CLIENTES-REIN.md`):** o
trabalho técnico foi o melhor até aqui (zero pontes SQL; a prova em processo no teste05 achou o `catalogocontatos` que a Jeni não carrega; o
dev desmentiu com medição um `[bloqueia]` do review e a Arquiteta mudou de posição em 2 min), mas custou US$ 32,63 e 9h50 de espera em 8
cartões — 4 deles por lacuna da plataforma num repositório sem suíte e publicado por git. Juiz 7,5. Itens 1 a 6 do lote dela:

| # | Item | Onde | Pronto quando |
|---|---|---|---|
| 1.46 | **CA**: commit e push no meio da atividade. A fase de ambiente busca a branch no origin e só o `consolidar` do fechamento commitava: o Jean commitou e deu push à mão 4 vezes (2 triagens, ~2 h). `publicar_codigo` (techlead): commita SÓ os `arquivosTocados` das fases de código ok com mudança pendente (com `arquivos`, só esses, e recusa o que não for de fase — documentação é do `consolidar`), só na branch da atividade, recusa com fase de código em curso, e dá `git push -u origin <branch>`; rodada de teste não publica. Contrato do techlead: "fase de ambiente que busca a branch: antes, `publicar_codigo`; nunca peça commit ou push ao Jean". | `arquiteta.ts` (`publicarCodigoDaAtividade`), `papeis.ts`, `metodologia.md`, `ferramentas-triagem.ts` | Nenhum cartão de push na próxima atividade do Ctrle. |
| 1.47 | **CB**: a trava "o review não rodou a suíte" num repositório sem suíte. `suiteDoReviewPendente` ganha `repositorioSemSuite` (todos os repositórios de código da atividade sem comando de teste declarado) e honra a pendência com "suíte" no título — a saída que o próprio texto oferecia e não valia. Vale em `liberar_publicacao`, `consolidar` e nos avisos do `conferir_correcao` (o hotfix de 01/11 só cobria o `consolidar`). | `ferramentas-fechamento.ts`, `ferramentas-techlead.ts` (contexto), `arquiteta.ts` | Sem fase de medição inventada nem cartão de 6 h. |
| 1.48 | **CC**: "o que está no ar" num ambiente que é checkout git. A regra só contava `publicação`/`envio`: o `git checkout -B` do techlead (gravado como "escrita") não contava, e o envio de `provas/f3` (o script da prova) contava como "a última entrega de arquivo". `contaComoPublicacao`: checkout/switch/pull/reset --hard/merge no clone contam; envio da pasta `provas/` não. | `publicacaoNoAr.ts` | Nenhum plano de publicação "só para o registro ver". |
| 1.49 | **CD**: a medição apagou a documentação. O marco do pacote é o último `fase-N.diff`, e o README que o `documentar` escreveu depois dele aparecia como tocado pela fase de medição; a recusa mandava `git checkout --` e o dev apagou o d-1. Os arquivos das `documentacoes` da atividade não contam como diff da medição, e a recusa não manda mais `git checkout --`. | `ferramentas-techlead.ts` (`julgar_fase`) | Medição depois do `documentar` fecha na tentativa 1. |
| 1.50 | **CE**: o estado do servidor vem do registro. A conferência `git log -1` de uma publicação grava o commit no índice (`noAr`); o cartão de merge mostra "No ar agora" por ambiente de teste, do registro (a Arquiteta afirmou 860a1dfef com e48b75911 no ar). Com o merge pelo cartão, o push das branches não diz mais "o PR é do Jean" (virou "o PR é seu" na conclusão). | `indiceDoAmbiente.ts`, `arquiteta.ts` (`noArNosAmbientesDeTeste`, `publicarPorRepositorio`) | Cartão de merge e conclusão sem estado inventado. |
| 1.51 | **CF**: o teste05 depois do merge. O concluir devolvia "falta publicar no teste05 (`git pull --ff-only`)", arquivava a atividade e a sessão terminava — ninguém publicava, e o `pull` nem tiraria o clone da branch da atividade. Agora o próprio `concluir_atividade`, depois do merge e antes de arquivar, pede o "Executar o plano" (`git fetch origin <base>`, `git checkout -B <base> origin/<base>`, confere `git log -1` = o commit do merge) pelo mesmo caminho da `publicar_no_ambiente` (corpo extraído para `publicarNoAmbienteComOk`). | `arquiteta.ts` (`mergeComOkDoJean`, `planoDeVoltarParaABase`, `concluir_atividade`) | O teste05 volta para a base no fim de toda atividade do Ctrle. |

**Feito em 01/11 (por decisão do Jean: "itens 1 a 6"):** 1.46 a 1.51. Provas secas: `test:publicacao-no-ar` (bloco 10), `testar-multi-repo`
(z3q `publicar_codigo`; z3p o cartão e o "Executar" pós-merge), `testar-agentes-ferramentas` (suíte e medição de 01/11), `testar-metodologia`.
NÃO provado em atividade real. Ficam para depois (itens 7 a 12 da avaliação): limites de tamanho no schema (13 de 37 recusas), `documentar`
num segundo repositório sem branch (o falso "não mudou": `diffDoProjeto` só olha os repositórios com branch da atividade), historiador que
pergunta e entrega do techlead com texto de outra atividade, documentador de fundo no repositório-dono, `contrato.consumidores` sem o Core
só leitura, e o revisor que cita armadilha fora do contexto dela.

**A oitava e a nona atividades reais (02/11, B1 "cliente do C7 todo pela api/v1" e "dados fictícios nos testes",
`docs/AVALIACAO-CLIENTE-API-V1-REIN.md`):** execução limpa (zero repetições, condução em 38%, o `publicar_codigo` rodou sozinho), mas
dado real de cliente entrou em teste versionado pelas fases de "correção" da QA e um "Aprovar" com texto de ajuste fez o merge — o
commit `4e2a17c` ficou no histórico da `homolog` da Ctrle7Api (o Jean decidiu não reescrever: a Azure exige ForcePush). Lote feito
em 02/11 ("1 ao 10 e C1 a C5", mais: nada de Mikoshi/agentes no repositório do projeto; ação recomendada em destaque e botão no chat):

| # | Item | Onde | Pronto quando |
|---|---|---|---|
| 1.52 | Ok de merge cujo comentário pede mudança (`comentarioPedeMudanca`) não vira merge; a web pede confirmação ao aprovar com comentário (mikoshi-web). | `arquiteta.ts` (`mergeComOkDoJean`) | "Aprovar" com "Ajuste…" não mergeia. |
| 1.53 | Massa da QA e rastro da plataforma no diff: `rastros.ts` (termos de `qa*.json`, nomes em maiúsculas e códigos; Mikoshi/agente/QA/fase/rodada/(Cn)); recusa no `julgar_fase` (`conferirDiffDaFase`) e antes de todo commit (`publicar_codigo`, `consolidar`, `corrigir_commit`); termo que já existia no repositório não conta; documentação fica fora do rastro. | `rastros.ts`, `arquiteta.ts`, `ferramentas-techlead.ts` | As fases 9 e 10 da B1 seriam recusadas. |
| 1.54 | QA: `nao-provado` (não conseguiu provar nesta rodada) reprova sem fase de código e volta ao techlead para a rodada seguinte; o contrato manda achar a massa com `consultar_ambiente` antes da tela. | `estado.ts`, `ferramentas-qa.ts`, `atividades.ts`, `metodologia.md` | A rodada 1 da B1 viraria rodada 2 direto. |
| 1.55 | Fase que só toca teste não pede republicação (`soMexeuEmTeste`); o `publicar_codigo` continua commitando teste. | `publicacaoNoAr.ts`, `arquiteta.ts` | Sem o 2º plano e o 2º reload da B1. |
| 1.56 | Árvore suja vista ANTES do cartão do plano (`arvoresSujasAntesDoPlano`); o documentador de fundo abortado guarda o patch em `observacoes/documentacao-pendente.md` e devolve o clone limpo (`guardarEDesfazer`). | `arquiteta.ts`, `documentador.mjs` | Nenhum ok dado duas vezes. |
| 1.57 | `acrescentar_fase`: a dependência da fase nova numa publicação pendente cai (a publicação passa a depender dela) e qualquer outro ciclo é recusado sem gravar (`cicloDeDependencias`). | `atividades.ts` | Sem a triagem e a fase 8 duplicada. |
| 1.58 | `registrar_prova` (Arquiteta, revisão e fechamento): texto em `provas/<nome>.md`. | `arquiteta.ts`, `papeis.ts` | O C11 vai para `provas/c11.md`. |
| 1.59 | Folga de tamanho 20% (30% na segunda tentativa); "No ar agora" em todo ambiente onde a atividade publicou; exemplo da frase falada sem "DKT". | `arquiteta.ts` | Metade das recusas por tamanho some. |
| 1.60 | Nada de plataforma no repositório do projeto: branch padrão `feat/<slug>` (`branchPadraoDaAtividade`), merge sem "Feito pela Mikoshi", documentador sem slug nem trailer, contrato do executor e do revisor. | `atividades.ts`, `arquiteta.ts`, `documentador.mjs`, `metodologia.md` | Nenhum rastro novo nos repositórios da REIN. |
| C1–C5 | Chat da atividade: o aviso leva os botões do cartão; QA, triagem e fases acrescentadas avisam; aviso sem ação não abre turno; ação recomendada em destaque e botão que responde o cartão (marcador `acao`); a Conversa sabe que "Aprovar" com comentário é ok, roda o comando antes de recomendar e não commita fora de atividade. | mikoshi-web (sessão do acompanhamento), `conversa-projeto.mjs` | A próxima atividade com o chat sem "cole no cartão" num cartão de botões. |

Provas secas: `test:lote-0211` (33), `testar-documentador`, `testar-agentes-ferramentas` (nao-provado). NÃO provado em atividade real.

**Lote de 04/11 (avaliação do serviço, [AVALIACAO-SERVICO-REIN.md](AVALIACAO-SERVICO-REIN.md), tabela "O que foi aplicado"):** itens 1 a 13, 15, 16, regras do chat e aviso na tela; o 14 foi avaliado e não pede ferramenta. Prova seca: `test:lote-0411`. NÃO provado em atividade real: a prova é a 2.2 (lojas). Sobra fora do código:

| # | Item | Dono | Pronto quando |
|---|---|---|---|
| 1.61 | ✔ 04/11: receita do `teste05` gravada na ficha; publicar lá deixa o reload pendente. | — | Feito (a VPS guarda a ficha, fora do git). |
| 1.62 | ✔ 04/11: `/home/atualizador/mikoshi-prova` criada na homologação e gravada como `provaSemCartao`. | — | Feito. |
| 1.63 | Molde com comentários p-1 e p-2 na REIN. | atividade da REIN | O molde não ensina o comentário proibido. |
| 1.64 | Encurtar as descrições das ferramentas maiores (`definir_fases` 15 KB, `acrescentar_fase` 12 KB, `aprovar_spec` 10 KB) e o pacote curto de nova tentativa do dev. | plataforma | Decidir depois da medição na 2.2. |
| 1.65 | `sudo` sem senha só para o reload: regra instalada em 04/11 nos dois servidores (`/etc/sudoers.d/atualizador-reload-php`). A plataforma roda o comando exato da ficha (`publicacao.reloadAutomatico`), depois dos passos e antes das conferências. Sem prova real: a 2.2. | — | O reload roda dentro do plano de publicação, sem cartão. |
| 1.66 | **VPN por atividade, sem pedir ao Jean** (decisão do Jean, 08/11, na atividade do preview com a fonte ctrle: a fase 3 parou num cartão só para ele ligar a ReinVPN). Os agentes ligam a VPN do projeto sozinhos quando precisam; a VPN fica de pé enquanto a atividade precisar, sem o desligamento de 5 min (`VPN_LIMITE=300` no `~/acessos/bin/vpn-openvpn3.sh`, armado por `comVpn` a cada operação); e cai SEMPRE no fim da atividade (concluída ou cancelada). Troca a regra da Fase 4 do G.8.8a (sobe, faz uma coisa, derruba) para a openvpn3; DKT (snx-rs) segue as regras antigas. ✔ 09/11, implementado sem prova real: sem timer nenhum (decisão do Jean: "o desligar é garantido no fim de toda atividade") — `comVpn`/`garantirVpnDaAtividade` com atividade viva sobem com `VPN_LIMITE=0` e não derrubam; `vpnFimDaAtividade` no concluir/cancelar; o vigia de 5 min (`fecharVpnsSemAtividade`) derruba a que ficou sem atividade; o script na VPS (backup `vpn-openvpn3.sh.bak-2026-11-09`) grava a marca "sem limite", e o botão da Conexão deixa de rearmar os 5 min; `preview.json` com `"vpn": true`; `perguntar_ao_jean` recusa "ligue a VPN"/"desligue o timer"; o estado lê o timer DESTE perfil (lia o homem-morto do DKT). Achado de 09/11: a ReinVPN reconecta a cada ~4 min com ~2 min sem tráfego (suspeita: o mesmo login ligado em outra máquina). | plataforma | Uma atividade da REIN liga a VPN sem cartão, a QA usa o preview ctrle com ela de pé, e a VPN cai no fechamento (`tun0` some), medido. |

**Pronto quando:** tudo testado a seco, implantado com backup, `COMMIT` da VPS atualizado e a rodada 2 aberta.

### Fase 2 — rodada 2 e os tetos (medir antes de mexer)

| # | Item | Pronto quando |
|---|---|---|
| 2.1 | Rodar a rodada 2 inteira (`npm run teste -- iniciar rein-pendencia-na-os`), sem hotfix no meio; comparar com `--contra` e `--diff-contra` contra as rodadas 0 e 1. | `REGUA.md` com três linhas e o juiz preenchido sozinho. |
| 2.2 | **Tetos de tamanho** (25 das 30 recusas). **Os falados subiram em 28/10 à noite**, por decisão do Jean com duas atividades reais medidas (15 recusas por teto, sempre os mesmos campos): `fraseParaOJean` e `veredito` 300→400, motivo da pendência e instrução da correção do techlead 400→600, resultado da conclusão 1200→1600. O resto: com a rodada 2 medida, decidir por campo — subir os falados (`fraseParaOJean` 300→400, `veredito` 300→400, `instrucao` 800/1200→1200/1600, `motivo` 400→600) ou a ferramenta cortar sozinha e avisar. SPEC e registros ficam como estão (vão ao cartão). | Recusas por teto ≤ 5 na rodada 3. |
| 2.3 | Custo da Arquiteta (US$ 7 contra 3 de meta): o fechamento em dois pedaços custou 40 min; avaliar `conferir_correcao` com o diff já no prompt de abertura da volta, e o `documentar` em uma chamada por repositório com o texto pronto. | Arquiteta ≤ US$ 4 na rodada 3. |
| 2.4 | QA contra o Ctrl-e real (dois de seis critérios provados só na demo): ou a Api de homologação apontando para o Ctrl-e do teste05, ou uma imagem Docker do Ctrle (PHP com `pdo_mysql`, configuração fora do git). É desenho; decidir com o Jean depois da rodada 2. | C1/C2/C5 provados fora da demo. |
| 2.5 | Testar uma etapa só (`npm run teste -- etapa --desde qa`) a partir dos instantâneos da rodada 2, para provar o modo por etapa do G30 §7. | Uma rodada parcial medida. |
| 2.6 | **Porte grande com Api + Web + publicação** (P2b, 29/10): provar a Api por chamada ANTES das fases do Web e a tela depois — o plano põe a fase de ambiente e uma prova por `chamar_api` logo depois das fases da Api, e a QA de tela só entra com a Api já provada no ar. É regra de plano (`definir_fases` avisa quando as fases de Web vêm antes de qualquer prova da Api). | Plano de porte grande com a prova da Api antes do Web. |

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
| 3.9 | **Teste de gateway confere cabeçalho** (P2b, 29/10): o gateway saiu sem `X-Sessao` e o teste com `Http::fake` passou porque não confere cabeçalho; só a tela pegou. Regra no `CLAUDE.md` da Api: teste de adaptador do legado usa `Http::assertSent` com os cabeçalhos da sessão. | Atividade curta na Api (regra + os testes de gateway que existem). |
| 3.10 | **Ficha da REIN:** receita de publicação da homologação (para 1.18), `node testes/verificacoes/contar.js` em `comandosDeVerificacao` do Web (1.22a), roteiros de tela do C7 (1.21), e `homologacao`/`teste05` apontando os `comandosDeTeste` de `desenvolvimento` enquanto 1.16 não entra. | Configuração pelo Jean; sem código. |
| 3.11 | As sub-atividades que a P2b deixou registradas: p-3 (provar C1, C3 e C5 na tela com o código final), p-4 (ramos 409/422/500/timeout no teste do gateway), p-5 (a ficha de QA não autentica a api/v1 do C7: handoff de sessão) e p-6 (base da verdade: o 409 e as três razões de não ter pendência). | p-3 primeiro, depois a peça. |
| 3.12 | **Fica da prova da P2b (29/10 à tarde):** criar a OS PELA TELA em homologação e ver a pendência (p-1, já registrada como atividade; p-3 da linha acima está feita, menos isso); `SELECT COUNT(*) FROM temp_osn WHERE os_id = 13 AND versao = 3` tem de dar 1 (a conferência da atividade contou por `numtemp`, que sempre dá 1); `data-testid` nos campos de cliente, loja e "Criar OS" da Nova OS (Ctrle7Web) para a QA; sobras no servidor (`6.6.0.pub29b`, `*.pub29b`, `app.anterior`, `database.novo`) e a OS 12 / pendência 975186 na base de teste — somam à atividade de sobras de 26/10. | Atividades da REIN; a primeira é a p-1. |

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
| 4.8 | `consolidar`/`publicar_branch` só existem no fechamento (`FERRAMENTAS_POR_PAPEL`): uma fase de ambiente que depende da branch publicada (um `git pull` no servidor) não cabe na execução — atrito da P2a e da P2b, contornado publicando por cópia de pastas. Decidir: a fase de ambiente pode pedir a publicação da branch ao techlead (sem merge), com o ok do Jean no cartão. | `agentes/papeis.ts`, `arquiteta.ts` |
| 4.9 | A verificar com o Jean: a avaliação da P2b diz que o complemento escrito no cartão se perdeu ao clicar numa opção (resposta gravada só com o rótulo). As respostas das 08:12 e 15:30 do dia trazem o complemento; falta saber em qual cartão não trouxe. | `Pedido.tsx` (campo "Outro, ou um complemento") |
| 4.10 | Registro da quarta atividade: `registrar_atividade` aceitou `secao: "placeholder", texto: "placeholder"` (a QA, 19:52:53, na primeira chamada da perna) e o `historico.md` ganhou um "## placeholder"; o historiador escreveu "História da atividade" duas vezes (20:21 e a final) e falhou uma vez na fase 2 ("Reached maximum number of turns (1)"); a narração da fase 6 chama os critérios de "C1 (abertura de OS), C2 (criação de pendência)". Recusar seção fora da lista e texto curto; uma história só; o historiador recebe os critérios pelo id. | `arquiteta.ts` (`registrar_atividade`), historiador |
| 4.11 | Critérios herdados renumerados: o pedido falava em C1, C2, C3 e C5 (da P2b); a SPEC criou C1–C6 próprios e o título ficou "C1, C2, C3 e C5" com outro sentido (os C4 e C6 novos estão dentro, e o "fora" cita "C4, C6, C7 e C8 da anterior"). Critério herdado guarda o id de origem ("C3 ← P2b C1") na SPEC, no cartão e na QA. | `aprovar_spec`, cartão do gate-spec |
| 4.12 | Miúdos da quarta atividade: `julgar_fase` 3 sugeriu "suba preview e prove com testar_na_tela" numa fase sem diff (build do `dist/`) — a heurística "mexeu na interface" olha o repositório, não o diff; `QA.md` diz "2 de 6 critérios provados" quando 4 são de código (dizer "2 de 2 testáveis"); `executar_no_ambiente` recusou `cd A && php artisan migrate --force` por "um passo por ok" quando o plano pedia caminho absoluto (o `cd` é redundante: a ferramenta já roda na pasta — dizer isso na recusa). | `ferramentas-techlead.ts`, `qa.ts`, `arquiteta.ts` |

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
