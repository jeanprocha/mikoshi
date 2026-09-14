# Mikoshi — G.16: validar o fluxo inteiro pela Mikoshi (laboratório)

> O Jean (2026-09-11): "Quero validar o fluxo completo novamente, mas agora através da Mikoshi, e não apenas avaliar a Arquiteta. Passar por todo o fluxo e possíveis etapas: solicitar a tarefa para a Mikoshi; gerar o SPEC.md nos documentos; gerar o PLAN.md e a notificação para eu interagir — esse ponto é importante, como está essa interação; reprovar o plano e comentar, e ela refazer com base nos comentários; ao aprovar, acompanhar as fases; o code review final também deve gerar um documento; no final, validar tudo o que fica na pasta backlog. Não precisa ser uma atividade complexa."

## 1. A atividade

Projeto **laboratorio** (`/home/jean/projetos/laboratorio`, CLI de tarefas em Node puro, gabarito `node testar.mjs`). Estado hoje: sem atividade viva; uma no backlog (`laboratorio-2026-09-04-dependencias-entre-tarefas`, 9 fases, 3 reviews). Pequena de propósito, mas com o que o fluxo precisa: uma decisão de produto que dá motivo real para reprovar o plano, um comando novo, uma mudança num comando existente, e o gabarito para provar.

**O pedido, dito para a Mikoshi, por cima — como você pediria na vida real:**

> "Mikoshi, pede pra Arquiteta colocar prioridade nas tarefas do laboratório."

Só isso. O desenho (níveis, padrão "média", `listar` mostrando e ordenando, gabarito verde) **não vai no pedido**: é a SPEC que tem que chegar lá — lendo o projeto e perguntando a você o que faltar (`perguntar_ao_jean`). Isso testa uma etapa a mais, a pergunta dela chegando pela frase falada e pela barra de decisão. O que você tem em mente, para responder quando ela perguntar (ou para conferir na SPEC, se ela não perguntar): três níveis (alta/média/baixa), sem prioridade conta como média, o `listar` mostra e tem `--por prioridade` ordenando da mais alta para a mais baixa, e o `testar.mjs` continua verde cobrindo o novo. Se ela inventar o desenho sozinha sem perguntar nada, é achado.

O que esperar de cada etapa está na §2; o comentário para reprovar o plano está pronto na §2.4.

## 2. O roteiro, etapa por etapa

### 2.1 Solicitar a tarefa
- Você fala o pedido; a Mikoshi confirma numa frase e chama `entregar_a_arquiteta` (o rodapé da resposta dela mostra "entregou à Arquiteta").
- **Esperar:** em até ~10 s a linha `LABORATORIO · <título> · escrevendo a SPEC` aparece no card FASES (LED dourado). Selecione a linha: a coluna da esquerda abre com LINHA DO TEMPO ("atividade registrada") e DOCUMENTO (a pasta ainda quase vazia).

### 2.2 SPEC.md — e a pergunta dela
- **Esperar, provavelmente antes da SPEC fechar:** a Arquiteta pergunta o que o pedido deixou aberto. A pergunta chega como a frase falada (escrita por ela) e o aviso no sino. Pergunta não é gate, então não tem barra de decisão: você responde por voz ou texto para a Mikoshi, que chama `responder_a_arquiteta` (ela sabe do que se trata pela linha de contexto do turno). Confira que a frase falada diz a pergunta de um jeito que dá para responder sem abrir nada, e que a linha do tempo ganha "perguntou: …" / "você respondeu: …".
- **Esperar:** o ponto `S` da trilha acende verde quando a SPEC fecha; em DOCUMENTO aparece `SPEC.md`; clique — abre na aba de documento. Confira que a SPEC diz o que você pediu (prioridade, os três comportamentos, "média" como padrão, gabarito verde) e nada a mais.

### 2.3 PLAN.md e a notificação — o ponto importante
- **Esperar, nesta ordem, sem você fazer nada:** (1) a Mikoshi **fala** a frase que a Arquiteta escreveu (ex.: "A arquiteta do laboratório terminou o plano e quer o seu ok: são N fases…") — sem passar pelo modelo, então em ~1 s depois de a Arquiteta parar; (2) a linha do card vira `esperando o seu ok no plano` (LED laranja) e o ponto `P` pisca dourado; (3) o sino da dock ganha +1 e o aviso traz a chave `ver o plano`; (4) `PLAN.md` aparece em DOCUMENTO.
- Abra o plano por qualquer das três portas (ponto P, "ver o plano", ou DOCUMENTO). **Esperar:** o `PLAN.md` na aba, e no rodapé a barra `O OK DO PLANO · LABORATORIO`: o resumo que ela escreveu, com a seção "o que eu decidi por conta própria", o campo de comentário, `aprovar` e `reprovar`.
- Anote o que sentiu: a frase falada foi suficiente para decidir sem abrir o plano? Faltou algo nela? Isso é o que vamos ajustar depois.

### 2.4 Reprovar com comentário → ela refaz
- Escreva no campo e clique `reprovar` (sem comentário ele não envia — confira isso também). Comentário sugerido, que muda o plano de verdade:

  > "Não quero comando separado. A prioridade entra como opção `--prioridade alta|media|baixa` no `nova`, e um comando `prioridade` só para trocar depois. E no `listar`, marque as de prioridade alta com `!` na frente do título, não só a palavra."

- **Esperar:** a barra vira "✓ resposta entregue — ela segue de onde parou"; a Mikoshi diz uma frase na conversa (sem chamar a ferramenta de novo); o ponto P volta a dourado "em trabalho" e a linha do tempo ganha "você reprovou: «…»". Em 1–3 min, a Arquiteta **pede o ok de novo**: nova frase falada, nova barra. Abra o `PLAN.md` de novo (chave `atualizar` na aba): tem que refletir o comentário (`--prioridade` no `nova`, o `!`), e a seção "o que eu decidi por conta própria" tem que dizer o que ela mudou. Se ela ignorou algo do comentário, é achado.

### 2.5 Aprovar e acompanhar as fases
- Clique `aprovar` (comentário opcional). **Esperar:** "resposta entregue"; a linha vira `fase 1 de N` (LED dourado); a trilha mostra os pontos das fases: em curso pulsando, concluídos verdes; a LINHA DO TEMPO cresce ação por ação (fase iniciada/concluída, anotações do `historico.md`, o nó "agora" com o fluxo bruto recolhido). Deixe correr; se quiser, abra `historico.md` no meio.
- Se ela perguntar algo no meio (`perguntar_ao_jean`): frase falada + aviso + a mesma barra de decisão — responda por ali ou por voz.

### 2.6 Review final → documento
- **Esperar:** antes de propor commit, ela roda o review final (Opus, só-leitura); em DOCUMENTO aparece `REVIEW.md` (G.13 §13) logo depois do PLAN: cabeçalho, o que ela pediu ao revisor, os caminhos tocados, a cobertura medida pelo git, o veredito integral e a seção "o que a Arquiteta decidiu com cada achado". Se o review achar algo, a trilha ganha fases novas (e a linha do tempo mostra "fase acrescentada").

### 2.7 Conclusão e o backlog
- **Esperar:** a Mikoshi fala a frase de conclusão (escrita pela Arquiteta), a linha some do card FASES, e a memória do trabalho grava a linha no diário e em `~/Mikoshi/memoria/projetos/laboratorio.md`.
- Na aba VPS da dock, abra `backlog/laboratorio-2026-09-11-<slug>/` e confira, um a um: `atividade.json` (`estado: concluida`, `concluidaEm`, `consolidacao`, custo, todas as fases `ok`), `SPEC.md`, `PLAN.md` (com a revisão pós-reprovação), `REVIEW.md`, `historico.md` (o fim conta consolidação, custo, "N fases, todas ok"). Pergunte à Mikoshi "qual foi a última tarefa feita no laboratório?" — ela responde com esta, sem olhar git.
- No projeto: `git log` do laboratório tem o commit da atividade (ou o histórico diz por que não commitou); `node testar.mjs` verde.

## 3. O que já sabemos que falta antes de rodar
- **`REVIEW.md`** não existe hoje — em implementação (G.13 §13).
- **A ponte precisa ser implantada na VPS** com a frase da Arquiteta (G.15 d), o `fs.watch` (G.15 g), o marcador de assumida (G.13 §12) e o `REVIEW.md` (G.13 §13) — passo manual, com o ok do Jean.
- Reabrir a Mikoshi com `npm run iniciar` depois disso.

## 4. O que anotar durante o teste
Cada "esperar" que não bater é um achado para a próxima rodada. Os pontos que mais interessam: a frase falada no gate (bastou? soou natural?), o tempo entre a Arquiteta parar e você ser avisado, se o plano refeito honrou o comentário, e o que faltou no `REVIEW.md` e no backlog.

## 5. Instrumentação

Regra do Jean que vale aqui: "no Windows, o mais leve possível; medição só na VPS." Por isso a instrumentação inteira é LOG — linhas com campos a mais em eventos que já existiam, ou eventos novos baratos nos saltos do fluxo (`~/Mikoshi/logs/<data>.jsonl`, `AuditLog` — `src/main/logger.ts`). Nenhum timer novo, nenhum poll novo. Nunca loga o TEXTO do pedido, da pergunta, do comentário ou da frase — só tamanhos, tipos, ids e horas. Quem MONTA a linha do tempo e confere o roteiro é um script à parte, `scripts/validar-fluxo.mjs`, sob demanda — o mesmo desenho de `scripts/analisar-turnos.mjs` (G.15 0).

### Os 13 saltos e o evento de cada um

| # | Salto | Evento | Onde |
|---|---|---|---|
| 1 | pedido chegou | `fluxo-pedido` (novo) — `apelido`, `tamanhoPedido` | `ferramentas.ts`, `entregar_a_arquiteta` |
| 2 | sessão da Arquiteta subiu | `arquiteta-sessao` (já existia) — `apelido`, `id` | `trabalho.ts`, `case 'sessao'` (canal arquiteta) |
| 3 | transição do resumo | `fluxo-atividade` (novo) — `apelido`, `slug`, `estado`, `fases`, `faseEmCurso`, `tentativa` | `trabalho.ts`, `case 'atividade'` |
| 4 | SPEC.md / PLAN.md | `fluxo-spec` / `fluxo-plano` (novos, `gateN`) — mesma transição `spec → aguardando-ok` | `trabalho.ts`, `case 'atividade'` (reusa `novosEventos` de `diferencaDeResumos`, sem duplicar a lógica) |
| 5 | pergunta chegou ao PC | `arquiteta-perguntou` (enriquecido) — + `em` (VPS), `chegouEm` (PC), `temFrase` | `trabalho.ts`, `case 'pergunta'` |
| 6 | a Mikoshi FALOU a frase | `fluxo-frase-falada` (novo) — `apelido`, `tipo`, `atrasoMs`, `fonte: 'arquiteta'\|'banco'`, `silenciada` | `index.ts`, `aoPerguntar`/`aoAvisar` |
| 7 | gate na tela | `ui-observado` (`[obs] gate:aberto apelido=<apelido> slug=<slug ou ->`, virado evento por `index.ts`) | `BarraDecisaoPlano.tsx`, no mount |
| 8 | decisão (aprovar/reprovar) | `fluxo-decisao` (novo) — `apelido`, `decisao`, `tamanhoComentario`, `atrasoDesdePerguntaMs`, `via: 'tela'\|'voz'` | `index.ts` (`arquiteta:decidir-plano`) e `ferramentas.ts` (`responder_a_arquiteta`) |
| 9 | Arquiteta leu a resposta | `arquiteta-seguiu` (enriquecido) — + `em` (VPS, já carimbado por `enviar()` na ponte — nada mudou do lado da VPS) | `trabalho.ts`, `case 'resposta'` |
| 10 | plano refeito (gate ≥ 2) | `fluxo-plano-refeito` (novo) — `apelido`, `slug`, `gateN` | `trabalho.ts`, `case 'atividade'` (mesmo laço do salto 4) |
| 11 | fase iniciada/concluída/reaberta | `fluxo-fase` (novo) — `apelido`, `slug`, `tipo`, `numero`, `tentativa` | `trabalho.ts`, `case 'atividade'` (mesmo laço) |
| 12 | review final | `fluxo-review` (novo) — `apelido`, `slug` (só quando `revisar_mudanca` roda com `tipo: 'final'`) | `trabalho.ts`, `case 'ferramenta-inicio'` (canal arquiteta) |
| 13 | conclusão / backlog / memória | `arquiteta-avisou` (enriquecido, + `slug`/`em`), `fluxo-backlog` (novo), `fluxo-memoria` (novo, + `apelido`/`arquivo`) | `trabalho.ts` (`entregarAviso`, `sincronizarAtividadesVivasDeUmProjeto`), `memoriaTrabalho.ts` |

O custo do salto 13 não vem do `aviso` em si (`concluir_atividade`/`cancelar_atividade` não carregam `custoUsd`) — sai do `trabalho-turno-fim` mais próximo do mesmo `apelido`, que já loga `custoUsd` desde antes do G.16; o validador só olha os dois lado a lado na tabela.

`ponte/ponte-arquiteta.mjs` **não precisou mudar**: todo `enviar()` já carimba `em` (o instante do fato, na VPS) em toda mensagem por padrão, então o salto 9 só precisou ler `msg.em`, que já viajava. Como nada foi tocado na ponte, **esta parte do G.16 não depende de reimplantação na VPS** — só de reabrir a Mikoshi com o `main` novo (item da §3 que ainda vale é o das OUTRAS frentes: `REVIEW.md`, o marcador de assumida).

### O salto 7 (gate na tela) — fechado (2026-09-11, mudança à parte)

O roteiro (G16, no pedido original) sugeria uma linha `console.info('[obs] gate:aberto apelido=…')` em `BarraDecisaoPlano.tsx` — permitido por ser renderer e ser só log. A rodada que escreveu o resto desta instrumentação trabalhou sob um território fechado (`src/main/index.ts`, `trabalho.ts`, `ferramentas.ts`, `memoriaTrabalho.ts`, `ponte/ponte-arquiteta.mjs`, mais os dois scripts novos e o `package.json`) para não colidir com as outras duas frentes rodando em paralelo (assumir/devolver, `REVIEW.md`) — `BarraDecisaoPlano.tsx` ficou de fora, e `scripts/validar-fluxo.mjs` cobria a ausência com um PROXY: considerava o gate "visível" no instante em que `arquiteta-perguntou` (tipo `gate-plano`) chegava — um limite inferior honesto, mas que não provava que a barra MONTOU de fato.

Numa mudança à parte, `BarraDecisaoPlano.tsx` ganhou um `useEffect` no mount: `console.info('[obs] gate:aberto apelido=<apelido> slug=<slug ou ->')` (`gate.slug` vem de `GateDoPlano`, `-` quando ausente). `index.ts` (`console-message`) já convertia qualquer `[obs] ...` em `ui-observado` com `mensagem` — nada mudou ali. `scripts/validar-fluxo.mjs` passou a procurar `ui-observado` com `mensagem` começando por `gate:aberto apelido=<apelido>` como prova PRIMÁRIA do salto 7 (o monte de fato, não só a pergunta chegando); o proxy antigo (`arquiteta-perguntou` tipo `gate-plano`) continua valendo como fallback só para log de ANTES desta instrumentação, onde o `[obs]` nunca existiu. `ui-observado` não carrega `apelido` próprio (o evento do Electron só entrega o texto) — `filtrarLinhaDoTempo` casa pelo apelido DENTRO da `mensagem`. Provado por `scripts/testar-validar-fluxo.mjs`.

### O validador — `npm run validar:fluxo -- <apelido> [AAAA-MM-DD] [--desde HH:MM] [--vps]`

`scripts/validar-fluxo.mjs`: lê o log do dia, filtra pelo `apelido` (e por `--desde`, se dado), monta a linha do tempo dos eventos acima em ordem e imprime (a) uma tabela — hora e Δ desde o evento anterior — e (b) os 11 itens do roteiro §2 com ✓/✗ (pedido→atividade em <60s; SPEC antes do plano; frase do gate com atraso <3s e fonte `'arquiteta'`; gate visível na tela (`[obs] gate:aberto`, com o proxy antigo só de fallback para log sem a instrumentação); reprovar com comentário; plano refeito depois; aprovar; ≥1 fase concluída; review final; concluída; memória gravada). Sai `1` se algum item do roteiro falhar (ou, com `--vps`, se o backlog remoto não bater). Com `--vps`, faz UMA checagem só-leitura (`ls`/`cat` por `ssh -o BatchMode=yes mikoshi`) da pasta `~/backlog/<slug>` — nunca `node testar.mjs`. Sem dependência nova. `scripts/testar-validar-fluxo.mjs` (`npm run test:validar-fluxo`) prova a montagem e o checklist contra fixtures sintéticos, sem SSH nem app de verdade.

### Status (2026-09-11, esta rodada)

Implementado e provado a seco (`npm run test:validar-fluxo`, mais `test:gate-do-plano`/`test:aviso-direto`/`test:memoria-trabalho`/`test:linha-do-tempo` continuam verdes, `typecheck:node` e `electron-vite build` passam). Rodado contra o log real de hoje: para `dkt` monta a tabela do que já aconteceu (sessões, perguntas, avisos antigos) e marca ✗ nos 11 itens porque o log de hoje não tem NENHUM salto desta instrumentação nova (é tudo anterior a ela) — sem quebrar, como esperado; para `laboratorio` diz "nada deste apelido hoje" — a atividade do §1 ainda não foi pedida. **Ainda não foi testado ao vivo** contra uma atividade real conduzida com este código no ar — isso só acontece quando o Jean rodar o roteiro da §2. O salto 7 (gate na tela) foi fechado numa mudança à parte em 2026-09-11 — ver a nota logo abaixo da tabela.

## §6 Placar G.25

A seção (d) de `scripts/validar-fluxo.mjs`, impressa junto com (a)/(b)/(c) quando `--vps` está presente — as mesmas medidas que provaram os 32,7 minutos de `docs/G25-LENTIDAO-DA-ARQUITETA.md` §1 e as decisões executadas em §8, recalculadas para QUALQUER atividade, não só a medida à mão naquele dia. Só leitura, mesma régua de `checarBacklogNaVps`: `ls`/`cat` na VPS, nunca `node testar.mjs`.

Fontes (todas opcionais — fonte ausente vira "– sem dado" na linha, nunca ✗): `~/backlog/<slug>/sessao.jsonl` (cai para `~/atividades/<slug>/sessao.jsonl` se a atividade ainda estiver aberta, e para `~/mikoshi-ponte/sessoes/arq-<apelido>.jsonl` — o jsonl cru da ponte — se nenhum dos dois existir), `~/backlog/<slug>/atividade.json`, `~/backlog/<slug>/historico.md`, `~/backlog/<slug>/fases/` (nomes de arquivo, para contar `review-N.md`). `slug` é o mesmo já resolvido pelo resto do script (`--slug`, ou o mais recente do log do Windows).

As 13 medidas, cada uma com o alvo do pedido do Jean:

| medida | alvo |
|---|---|
| tempo total (primeiro → último evento da sessão) | 8 a 14 min |
| decomposição — executor / review / condução / espera pelo Jean (mesma máquina de estados do G.25 §1: executor entre `ferramenta-inicio` de `executar_fase` e `fase-fim`; review entre `ferramenta-inicio` de `revisar_mudanca` e o evento seguinte da sessão; espera entre `pergunta` e `resposta` do mesmo id; condução é o resto) | condução < 5 min |
| modelo pós-gate (`modelo` com `motivo: 'pos-gate'`) | presente, sonnet |
| caracteres gerados pela Arquiteta (`texto` + `input` das `ferramenta-inicio` `mcp__arquiteta__*`) | < 40 mil |
| vereditos (`evidencia` de `marcar_fase`) — máximo e mediana | ≤ 200 |
| fases planejadas (sem `acrescentadaEm`) vs. executadas/tentativas, e quantas batem a heurística "evidência/commit" no nome ou na instrução | 0 fases de evidência/commit |
| teste da fase (`teste-da-fase` com `comando`) por fase executada | 1 por fase |
| historiador (`historiador-escreveu` tipo `fase`, e seções `#### … — o que aconteceu` no `historico.md`) | 1 por fase |
| reviews parciais (`review-fundo` `concluido` vs. arquivos `fases/review-N.md`) | 1 por fase com mudança |
| review final (`revisar_mudanca` tipo `final`) | 1 |
| consolidar (chamado, e nenhuma fase de executor com "git commit" na instrução) | sim |
| boletim (`aviso` `concluida` com `boletim.custoTempo`) | presente |
| custo (`custoTotalUsd` + `custoConducaoUsd` do `atividade.json`, cruzado com a soma de `turno-fim.custoUsd` da sessão) | total citado |

Cada linha sai `✓`/`✗` contra o alvo, ou `–` ("sem dado") quando a fonte não existe — nunca conta como falha do checklist principal (a). No fim, uma frase de veredito. As funções que calculam cada medida são puras (`decomporSessaoG25`, `caracteresGeradosPelaArquiteta`, `estatisticasVeredito`, `analisarFasesDoPlano`, `montarPlacarG25`, …) — recebem eventos/JSON já lidos, não sabem de SSH, e é por isso que `scripts/testar-validar-fluxo.mjs` prova as contas contra uma fixture sintética sem precisar da VPS.

Comando: `npm run validar:fluxo -- <apelido> [AAAA-MM-DD] [--vps]` (o mesmo de sempre — não há flag nova; o placar entra junto de (c) sob `--vps`).
