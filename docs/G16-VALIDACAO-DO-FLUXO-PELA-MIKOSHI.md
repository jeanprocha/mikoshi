# Mikoshi — G.16: validar o fluxo inteiro pela Mikoshi (laboratório)

> O Jean (2026-09-11): "Quero validar o fluxo completo novamente, mas agora através da Mikoshi, e não apenas avaliar a Arquiteta. Passar por todo o fluxo e possíveis etapas: solicitar a tarefa para a Mikoshi; gerar o SPEC.md nos documentos; gerar o PLAN.md e a notificação para eu interagir — esse ponto é importante, como está essa interação; reprovar o plano e comentar, e ela refazer com base nos comentários; ao aprovar, acompanhar as fases; o code review final também deve gerar um documento; no final, validar tudo o que fica na pasta backlog. Não precisa ser uma atividade complexa."

## 1. A atividade

Projeto **laboratorio** (`/home/jean/projetos/laboratorio`, CLI de tarefas em Node puro, gabarito `node testar.mjs`). Estado hoje: sem atividade viva; uma no backlog (`laboratorio-2026-09-04-dependencias-entre-tarefas`, 9 fases, 3 reviews). Pequena de propósito, mas com o que o fluxo precisa: uma decisão de produto que dá motivo real para reprovar o plano, um comando novo, uma mudança num comando existente, e o gabarito para provar.

**O pedido, dito para a Mikoshi (por voz ou texto), nas suas palavras — sugestão:**

> "Mikoshi, manda para a Arquiteta uma atividade no laboratório: quero que as tarefas tenham prioridade. Um comando novo `prioridade <número> <alta|media|baixa>` para definir, o `listar` mostrando a prioridade de cada tarefa, e a opção `--por prioridade` no `listar` para ordenar da mais alta para a mais baixa. Tarefa sem prioridade definida conta como média. O `testar.mjs` tem que continuar verde e cobrir o que for novo."

O que esperar de cada etapa está na §2; o comentário para reprovar o plano está pronto na §2.4.

## 2. O roteiro, etapa por etapa

### 2.1 Solicitar a tarefa
- Você fala o pedido; a Mikoshi confirma numa frase e chama `entregar_a_arquiteta` (o rodapé da resposta dela mostra "entregou à Arquiteta").
- **Esperar:** em até ~10 s a linha `LABORATORIO · <título> · escrevendo a SPEC` aparece no card FASES (LED dourado). Selecione a linha: a coluna da esquerda abre com LINHA DO TEMPO ("atividade registrada") e DOCUMENTO (a pasta ainda quase vazia).

### 2.2 SPEC.md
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
