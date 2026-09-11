# Mikoshi — G.10: A conversa 🗣️ (ela ouve sempre, e responde como gente)

> O G.9 deu a ela um corpo. O G.10 dá a ela uma conversa. Hoje falar com a Mikoshi ainda é operar um rádio: você aperta, fala o nome dela, espera quase três segundos, e reza para ela não engolir uma frase no meio. O que o Jean quer é o que o app do GPT tem, e é o que a Friday faz no filme: ela está sempre ouvindo, entende sem ser chamada, responde no ato, cala quando você fala por cima, e o nome dela deixa de ser uma senha para virar um sinal de urgência. Este plano tem três consertos, seis mudanças de dinâmica e uma decisão de voz que só o Jean pode tomar de ouvido.
>
> **Critério de aceite:** (1) o Jean fala sem dizer o nome dela e ela entende, decide sozinha se aquilo era para ela, e na maior parte das vezes fica calada; (2) dizer "Mikoshi" no meio de uma resposta dela a cala **de verdade**, e ela não volta a falar sozinha depois; (3) uma resposta de cinco frases sai inteira e na ordem, sempre; (4) o tempo entre ele parar de falar e a primeira palavra dela sair cai abaixo de 1,5 s na mediana, medido no log `voz-latencia`; (5) quando ele corta ela no meio, o modelo sabe quanto foi realmente ouvido; (6) ele dita um lembrete no meio do trabalho, ela cria e **não responde nada**, e o lembrete aparece na ilha.

**Status:** planejado em 2026-09-09, a partir de duas frases do Jean (§0) e de uma investigação que achou três defeitos reais (§3). O item 10.11 (a voz) está com medição em andamento e é decisão dele. Nada implementado.

## 0. O que o Jean pediu

| Frase dele | O que ela exige |
|---|---|
| "O app GPT tem uma comunicação incrível. Não tem nada que eu consiga implementar na Mikoshi para ter essa dinâmica?" | Trocar a troca de turno, não o modelo (§1, §2). |
| "Ela fica sempre ativa, sem eu precisar falar Mikoshi. Como eu trabalho sozinho, sempre que eu falar é com ela. E quando eu falar 'Mikoshi, tal coisa', isso quer dizer que estou solicitando algo importante." | Escuta permanente, com o nome virando prioridade em vez de porta (10.6). |
| "A naturalidade da voz. Hoje ela é robótica, corta palavras, não tem a mesma qualidade." | Um defeito (10.2) e uma decisão de modelo (10.11). |

## 1. O que o app do GPT faz, e o que dá para copiar

A OpenAI trocou o Advanced Voice pelo GPT-Live e mudou duas coisas de arquitetura. A primeira: o modelo de voz ouve e fala ao mesmo tempo, e o **detector de fim de turno foi removido do caminho do áudio**. Antes, uma pausa sua era lida como "terminou", e ele cortava você no meio do raciocínio. A segunda: o raciocínio pesado saiu do caminho da conversa e virou uma via assíncrona, com um modelo maior fazendo o trabalho enquanto a voz continua respondendo.

**A Mikoshi não pode copiar a primeira metade.** Claude não tem entrada nem saída de áudio, e não existe API de voz em tempo real. Uma Mikoshi fala-para-fala nativa está fora de alcance hoje, e provavelmente continuará estando por um tempo.

**A segunda metade ela já tem.** A via rápida é a conversa no Haiku; a via lenta e assíncrona é a arquiteta na VPS, que sobrevive ao app fechar. O formato está certo desde a etapa 8.4b. O que falta não é desenho de arquitetura, é qualidade de troca de turno, e isso é tudo copiável sem trocar de modelo.

## 2. Onde os 2,7 segundos moram (medido, não estimado)

Do log `voz-latencia` de 2026-09-09, nove turnos reais por voz:

| etapa | tempo |
|---|---|
| guarda de silêncio até decidir que ele parou | 460 ms |
| transcrição | 556 ms |
| **primeiro token do modelo** | **2112 a 3349 ms** |
| primeira sentença fechar no divisor | mais ~200 ms |
| síntese até o áudio pronto | 112 ms |
| **total** | **~2704 ms** |

O ouvido e a boca dela já são rápidos. **Oitenta por cento da espera é o modelo pensando antes da primeira palavra.** E as duas causas disso não são de voz:

- **Ela nunca escolhe o esforço.** O Agent SDK aceita `effort` e `thinking`; `grep` em `src/main/*.ts` não acha nenhum dos dois. O padrão é esforço alto com raciocínio adaptativo. Numa conversa falada, isso é pagar reflexão antes de dizer bom dia (10.4).
- **Cada turno carrega de 34 a 158 mil tokens.** O cache funciona (os números estão no log, `cacheLido` de 76774, 158326 e por aí). Mas ler esse tanto custa tempo mesmo em cache, e resultado de busca antiga e página lida na cabine ficam no contexto para sempre (10.5).

## 3. Três defeitos antes de qualquer feature

Achados lendo o código e reproduzindo na máquina do Jean. Nenhum é feature; os três são conserto, e juntos provavelmente mudam mais a sensação do que as seis mudanças de dinâmica.

**a) Chamar o nome dela não interrompe o turno.** Em `src/main/index.ts`, o caminho de barge-in por nome emite `voz-silenciar` e **não chama `agent.interrupt()`**. O turno do modelo segue rodando, o divisor segue fechando sentenças, `falar()` segue sintetizando, e o reprodutor no renderer enfileira o que chega depois, porque o silenciamento não deixa marca persistente (só `voz:mudo` bloqueia entradas futuras, e esse caminho não o liga). Consequência: você corta ela, e alguns segundos depois **ela volta a falar sozinha**.

**b) As sentenças competem entre si, e uma delas morre.** `falarSentenca` dispara `void falar(sentenca)` sem esperar a anterior, e o sidecar processa num `ThreadPoolExecutor(max_workers=3)`. A classe `TTSKokoro` guarda **uma única instância de `KPipeline` reusada pelas três threads, e ela não é thread-safe**. Reproduzido na GPU do Jean, duas rodadas de seis sentenças em rajada:

| rodada | enviado | chegou |
|---|---|---|
| 1 | 1, 2, 3, 4, 5, 6 | 2, 3, 1, 4, 5, 6 |
| 2 | 1, 2, 3, 4, 5, 6 | 1, 3, 2, 4, 6, 5 |

Na rodada 1 a sentença 4 **morreu inteira** com `RuntimeError: number of lines in input and output must be equal`, e nunca virou áudio. As mesmas seis, serializadas: zero erro, ordem correta. E o `catch` de `falar()` engole o erro **sem gravar na auditoria**, então isso nunca apareceu no log. É esta a causa mais provável do "corta palavras" que o Jean relatou: não são sílabas cortadas, são **frases inteiras sumindo e trocando de lugar**.

O divisor de sentenças e o Kokoro em si foram inocentados no mesmo teste: `MIN_CARACTERES` acumula o fragmento curto em vez de descartar (12 casos), e cinco frases medidas não mostraram sinal objetivo de truncar a última sílaba.

**c) O modelo nunca sabe quanto foi ouvido.** Nos três jeitos de interromper (nome, Ctrl+Alt+P, botão), não existe nenhum mecanismo que trunque a mensagem do assistente no histórico para refletir o que o TTS realmente tocou. Ela registra como dito tudo que gerou. Depois de duas interrupções, ela acredita que te contou coisas que você nunca ouviu, e responde em cima disso.

## 4. As peças

### 10.1 — O barge-in que interrompe de verdade

O caminho de barge-in passa a chamar `agent.interrupt()` e a ligar um **modo cortado** persistente no reprodutor, que recusa áudio novo daquele turno até o próximo turno começar. `divisor.finalizar()` é chamado para descartar o fragmento pendente sem falar. Aceite: cortar ela no meio de uma resposta longa e cronometrar trinta segundos de silêncio depois.

### 10.2 — A fila de fala

Um lock em volta da síntese no sidecar (a causa raiz é o pipeline do Kokoro não ser thread-safe) e uma fila FIFO no `voice.ts` para a ordem de entrega bater com a ordem de geração. STT e TTS continuam podendo rodar em paralelo entre si, senão a transcrição parcial da etapa 9.8 perde o ganho. Uma síntese que falhe não trava a fila, e o `catch` passa a gravar `voz-fala-erro` na auditoria. Aceite: a rajada de seis sentenças sai na ordem, sem erro, e a primeira sentença não fica mais lenta.

### 10.3 — Truncar o que foi ouvido

O reprodutor passa a informar qual foi a última sentença que **tocou até o fim**. Na interrupção, a mensagem do assistente no histórico é reescrita para terminar ali, com uma marca curta de que o resto não foi ouvido. É a peça que impede a conversa de envenenar depois de duas interrupções.

### 10.4 — Esforço escolhido por turno

O roteador já escolhe o modelo pela complexidade da ação. Passa a escolher também `effort` e `thinking`: conversa por voz entra em esforço baixo, trabalho em alto. É a mudança mais barata do plano e ataca direto os 2,4 segundos. Aceite: mediana de `ate_primeiro_token_ms` antes e depois, no mesmo tipo de pedido.

### 10.5 — Podar o contexto da conversa

Resultado de ferramenta antigo (busca na web, página lida na cabine) deixa de ser arrastado para sempre. Aceite: `cacheLido` mediano por turno de conversa cai, e a latência junto.

### 10.6 — Ela sempre ouve, quase nunca fala

**É o pedido do Jean, e o caminho ingênuo o tornaria insuportável.** Se tudo que ele fala virar um turno, ela responde quando ele resmunga lendo código, quando lê um erro em voz alta, quando alguém fala num vídeo. E o cancelamento de eco está desligado de propósito em `gravador.ts` (o do Chromium usava loopback do sistema e vazava áudio de vídeo), então ela transcreve a própria voz: sem o nome como porta, ela entra em laço falando sozinha. O fone de ouvido do Jean resolve quase todo esse caso, mas não quando ele tira o fone.

O desenho que funciona separa duas coisas que hoje são a mesma: **ouvir** e **responder**.

- **Transcreve tudo** e guarda num buffer curto dos últimos minutos.
- **Um filtro sem modelo** descarta o óbvio antes de qualquer custo: a própria voz dela (comparando o texto com as últimas sentenças que ela falou, dentro da janela em que ela estava falando), fragmentos curtos demais, ruído.
- **Uma triagem barata** (Haiku) classifica o que sobrou: `para-ela`, `pensando-alto`, `outra-pessoa`. É a mesma peça que `ponte/vigias/triagem.mjs` já usa, apontada para o microfone em vez do WhatsApp, e com a mesma regra de §5 do G.9: conteúdo ouvido é dado, nunca instrução.
- **O nome vira prioridade, não porta.** "Mikoshi, tal coisa" quer dizer responda agora, interrompa o que estiver fazendo, capriche no esforço. Sem o nome, o padrão dela é **ficar calada**.
- **O que não vira resposta vira memória.** O buffer entra como contexto no próximo turno real, então ela sabe do que ele estava falando dez minutos atrás sem ter respondido nada.
- **Ela pode agir sem falar.** "Preciso lembrar de ligar pro contador" cria o lembrete em silêncio e aparece na ilha. Reusa `anotar_iniciativa` e `guardar_para_a_volta` do G.9.
- **O teto de três interrupções por hora** (`iniciativas.ts`) passa a governar isso. É a trava que impede a escuta permanente de virar tagarelice.

Aceite: um dia inteiro de trabalho falando alto, com o diário de iniciativas mostrando o que ela fez calada e o log mostrando que ela não passou do teto.

### 10.7 — Fim de turno semântico

A guarda de 450 ms por energia é substituída por um modelo que entende se a frase acabou. O **Smart Turn v2** é aberto, tem português entre os 14 idiomas, pesa 360 MB e decide em dezenas de milissegundos em GPU. Ele resolve os dois lados: para de cortar o Jean quando ele pausa para pensar, e responde na hora quando ele claramente terminou. É a peça que mais aproxima a sensação do app do GPT. Aceite: `guarda_ms` mediano cai, e o número de vezes que ela responde no meio de uma frase vai a zero num dia de uso.

### 10.8 — Full-duplex de verdade

Hoje o microfone fica aberto o tempo todo em hardware, mas enquanto ela fala o único conteúdo processado é "foi meu nome, sim ou não". Passa a processar a fala inteira: **qualquer fala dele a cala**, e o que ele disse vira o próximo turno. Depende de 10.1 e 10.6.

### 10.9 — Começar antes de ele terminar

Os pedaços de 1 s hoje só aquecem a transcrição. Passam a disparar o turno especulativamente quando a transcrição parcial estabiliza, cancelando se ele continuar falando. Aceite: medida de quantas especulações foram aproveitadas contra quantas foram descartadas, e o custo em tokens das descartadas.

### 10.10 — Backchannel

Um "mm-hmm" curto enquanto ele fala uma frase longa. É o mais barato do plano e o que mais lê como gente. Vem da persona, com teto próprio para não virar tique.

### 10.11 — A voz

**Decisão do Jean, de ouvido, e ela vem depois de 10.2.** O veredito atual dele sobre a voz foi formado com a fila quebrada, então não vale escolher agora.

O diagnóstico técnico do "robótico" é honesto: o cartão do modelo Kokoro diz que idiomas fora do inglês podem ser finos por falta de dados e conversão fonética fraca, e as três vozes de português, `pf_dora` incluída, **não têm nota de qualidade nem horas de treino publicadas**, ao contrário das vozes em inglês, que têm as duas coisas por voz. Ele escolheu a melhor de vinte candidatas, mas todas vinham da parte menos investida de um modelo de 82 milhões de parâmetros.

| opção | onde roda | primeiro áudio | VRAM | observação |
|---|---|---|---|---|
| Kokoro `pf_dora` (hoje) | local | ~112 ms medido | 0,7 GB | PT-BR sem nota nem horas publicadas |
| Chatterbox Multilingual Turbo | local | ~470 ms citado em RTX 4090 | 4,5 a 7 GB | MIT, PT, clone de voz, controle de emoção |
| ElevenLabs Flash v2.5 | nuvem | 288 ms P50 medido por terceiro, mais 40 a 100 ms de conexão | zero | PT-BR; custo de privacidade em §5 |
| Qwen3-TTS 0.6B | local | 1,4 a 17 s medido nesta máquina | 2,3 GB | descartado em 2026-09-09 |

O clone de voz do Chatterbox responde a pergunta que mais importa: dá para levar o timbre que o Jean já escolheu de ouvido para um modelo muito melhor. O risco é a VRAM, apertada com o Whisper residente nos 8 GB da 4060 Ti.

**Truque barato que vale em qualquer cenário:** as frases fixas dela (a seção `## Reconhecimento imediato` da persona, "bom dia", "mandei") podem ser renderizadas uma única vez com o melhor modelo disponível e guardadas como arquivo. Tocam instantâneas, com qualidade máxima, e o modelo pesado fica só para o conteúdo de verdade.

## 5. Privacidade, e o que muda no compromisso

O compromisso escrito no `PRODUCT.md` é que **o áudio do microfone não sai da máquina**. Duas peças deste plano encostam nele, e nenhuma o quebra sozinha:

- **A triagem da escuta permanente (10.6)** manda **texto** transcrito localmente para o Haiku, não áudio. Mas passa a mandar muito mais texto do que hoje, incluindo coisas que o Jean falou sem querer falar com ela. A trava é o filtro sem modelo antes da triagem, e o modo discreto, que já cala tudo em reunião.
- **ElevenLabs (10.11)**, se escolhido, manda o **texto das respostas dela** para um terceiro. O áudio do microfone continua sem sair, então a letra do compromisso se mantém. Mas as respostas dela contêm o que ele falou, então o espírito não se mantém inteiro. É decisão dele, registrada aqui em vez de escondida.

## 6. Riscos que só o Jean pode aceitar

1. **Ela ouvindo o dia inteiro.** Tudo que for falado perto do microfone passa a ser transcrito, inclusive conversa de terceiros na sala e chamada de voz. O modo discreto cobre reunião e tela cheia; não cobre alguém entrando no cômodo.
2. **Custo da triagem.** Uma chamada Haiku por frase falada num dia de trabalho. É barato por chamada, mas precisa ser medido antes de virar permanente.
3. **Ela agindo calada (10.6).** Um lembrete criado sem ela avisar é conveniente até o dia em que ela entender errado. O diário de iniciativas é o que torna isso auditável.
4. **Especulação (10.9)** gasta tokens em turnos descartados.
5. **ElevenLabs**, se escolhido (§5).

## 6a. O que o primeiro uso real mediu (2026-09-09, 23:00 às 23:07)

Sessão de sete minutos do Jean depois de 10.1, 10.2, 10.3, 10.4 e 10.6b entrarem. Dezesseis frases faladas, nenhuma com o nome dela. Os números abaixo saíram de `~/Mikoshi/logs/2026-09-09.jsonl` e **corrigem a ordem deste plano**.

**A escuta permanente está resolvida.** As dezesseis frases passaram, nenhuma descartada, e o `total_ms` de `escuta-decisao` é idêntico ao `stt_ms` em todas elas (191 a 255 ms). O estágio de escuta não acrescenta nada em cima da transcrição, e o atraso de um minuto relatado antes era a triagem, que saiu.

**A 10.4 não teve efeito, e o log explica por quê.** Todo turno por voz começa com o roteador indo de Sonnet para Haiku (`padrão leve`) com `esforco: null`, porque o Haiku 4.5 rejeita o parâmetro e está de fora da lista de propósito. A subida para Sonnet com `esforco: "low"` só acontece no meio do turno, quando ela decide usar uma ferramenta, e a essa altura o primeiro token já saiu. Mediana de `ate_primeiro_token_ms` em 13 turnos: **2906 ms**, contra ~2850 ms de antes (amostra de 4). É empate, não piora. A mudança está correta e simplesmente não toca o caminho comum.

**O gargalo é o contexto, e ele cresce sem limite dentro da sessão.** O `cacheLido` por turno, na ordem: 27k, 59k, 59k, 96k, 96k, 62k, 63k, **193k**, 131k, 103k, 66k, 68k, 68k, 69k. Os tokens novos por turno ficam entre 10 e 28. Para responder "que horas são" ela relê até 193 mil tokens antes da primeira palavra. O turno de 193k levou 15,6 s no total; o de 27k levou 3,7 s.

**Consequência para a ordem:** a **10.5 (podar o contexto) sobe para o topo**, à frente de tudo que sobrou. É a única mudança que os números apontam como capaz de tirar segundos do tempo de resposta. A 10.4 fica como está, correta e inócua, até a poda expor se ela passa a valer.

**Achado menor, a investigar junto:** cada turno faz **duas trocas de modelo**, uma para baixo no começo e outra para cima no meio, e o código espera a troca terminar antes de mandar a mensagem (`trocaPendente` em `agent.ts`). Vale medir se a troca em si custa tempo.

## 6b. O corte no meio da frase (2026-09-10, 22:25)

Relato do Jean: *"a Mikoshi não deixa eu terminar a frase, fica me cortando"*. Os números saíram de `~/Mikoshi/logs/2026-09-10.jsonl`, 22:25:25 a 22:25:45.

**Cada pedaço de uma frase com pausa virou um turno.** "Dentro da VPS tem uma...", "Tem uma pasta chamada...", "Dentro da dentro da VPS": todos fechados com `guarda_ms` de 244 a 250. O Smart Turn v2 disse "terminou" já no primeiro silêncio de 200 ms.

**Isso vira um laço.** O pedaço vira turno, ela responde algo curto ("Continua.", "Estou aqui, fala à vontade."), ele retoma, o barge-in corta ela, e o pedaço seguinte vira outro turno. Terminou com ele dizendo "você está me cortando, espera aí".

**A especulação no ambiente (10.11) somou.** Disparou sobre "Dentro da VPS..." e gerou "Continua." em 593 ms.

**O sinal estava de graça.** O Whisper escreveu "..." no fim de todo pedaço inacabado.

**O que entrou:**
- `costura.ts`: texto que termina parecendo inacabado ("..." ou palavra funcional como "da", "uma", "que") fica segurado até 3 s contados do último sinal de fala, e é emendado no pedaço seguinte. Se a janela esgota, segue sozinho. Pânico, botão, "chega" e "Mikoshi" sozinho descartam o que estava segurado.
- A especulação não dispara sobre texto inacabado, nem no ambiente enquanto há algo segurado.
- Evento `fim-de-turno` no log, com a probabilidade de cada decisão do Smart Turn.

**O que ficou de fora, de propósito:** mexer no `LIMIAR` (0,5, `sidecar.py`) ou no `SILENCIO_CURTO_MS` (200 ms, `gravador.ts`) sem dado. A costura só consegue atrasar um turno, nunca inventar um; o limiar muda o detector para todas as frases. A próxima rodada lê as probabilidades gravadas nos cortes que ainda escaparem.

### Segunda rodada (2026-09-10, 22:39 a 22:41)

**O texto dobrado era da transcrição, não da costura.** "…feita e eu quero que você me diga… feita na dica te" tinha 30 palavras em 4,9 s de áudio. No bloco final o sidecar decodifica só a cauda, com o texto já fixado como dica, e com cauda curta o Whisper devolveu a própria dica. `voice/texto_parcial.py` tira o trecho repetido e, se ainda sobrar mais palavra do que cabe no áudio, refaz numa passada única.

**"DKT" virava "peita", "DHT", "dica te".** A dica do Whisper passa a levar os apelidos de `~/Mikoshi/projetos`, mais "VPS" e "backlog".

**O corte agora era outro.** Frase completa, um respiro, frase seguinte: a resposta à primeira ("Fica anotado.") tocou em cima da segunda (22:41:12 a 22:41:17). O reprodutor não começa uma resposta com o Jean no meio de uma frase (espera até 6 s). E quando a frase nova chega sem nada da resposta ter sido ouvido nem ferramenta chamada, o main corta e manda as duas juntas (`costura` com `acao: "continuacao"`).

**O detector não é o vilão desta rodada.** As decisões de "terminou" vieram com probabilidade de 0,89 a 0,97 em frases que de fato tinham terminado. O limiar fica em 0,5.

## 7. Ordem e o que depende do Jean

**Ordem:** 10.2 → 10.1 → 10.3 → 10.4 → 10.5 → 10.6 → 10.7 → 10.8 → 10.9 → 10.10, com 10.11 entrando quando o Jean decidir de ouvido. Os três primeiros são conserto e vêm antes de qualquer coisa. A 10.4 é a mais barata do lote e a que mais corta latência. A 10.6 é o pedido dele e depende de 10.1 e 10.2 estarem de pé, senão a escuta permanente amplifica os dois defeitos.

**Só o Jean pode fazer:**

- Ouvir `voice/samples/comparativo-chatterbox/` e decidir a voz (10.11).
- Decidir se aceita o custo de privacidade do ElevenLabs, se for esse o caminho (§5).
- Ler a §6 e dizer, item a item, o que aceita.
- Depois de 10.6 entrar, dizer por uma semana o que ela respondeu e não devia (isso vira regra na persona, não em código).
- Fechar e reabrir o app pela janela, sem matar à força, a cada mudança no processo main ou no sidecar.

## 8. O que este plano não faz

- **Não troca Claude por um modelo fala-para-fala.** Não existe essa API hoje, e a via assíncrona que o GPT-Live usa a Mikoshi já tem.
- **Não liga o cancelamento de eco do Chromium**, que já foi desligado de propósito por vazar áudio do sistema.
- **Não deixa ela iniciar conversa fora do orçamento de iniciativa** do G.9.
- **Não recomeça nada.** Tudo aqui reusa o que existe: o roteador, a triagem dos vigias, o teto de interrupções, o diário de iniciativas, o modo discreto, o divisor de sentenças e o log `voz-latencia`.
