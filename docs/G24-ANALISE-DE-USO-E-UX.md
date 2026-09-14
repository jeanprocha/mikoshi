# G.24 — Análise de uso e UX: o que os logs, os cards e a Arquiteta contam

**Pedido do Jean (2026-09-13):** "analise todo o fluxo da Mikoshi novamente, analise os logs, os cards, interação com a Arquiteta, e encontre pontos de melhoria, principalmente na usabilidade. Busque referências na web. Me surpreenda."

**Método.** Três levantamentos independentes, todos só leitura: (a) os logs de auditoria de 10 a 13/09 (29.005 linhas, sem citar texto de conversa); (b) o inventário da interface por código, arquivo a arquivo; (c) as sessões da Arquiteta na VPS (9 atividades em 5 dias, 3 com log evento a evento) e a metodologia viva. Por cima disso, a régua: os cinco princípios do `PRODUCT.md`, o norte Jarvis/Friday, e a literatura de tecnologia calma e custo de interrupção (fontes no fim).

**A frase que resume tudo:** a Mikoshi foi desenhada como um aplicativo que se abre, mas o Jean a usa como uma presença que se ouve. Os números abaixo mostram isso, e quase todas as propostas seguem dessa diferença.

## 1. Os fatos

| # | Fato | Número |
|---|---|---|
| 1 | Aberturas do palco em 4 dias | 160, das quais 117 pela vitrine |
| 2 | Aberturas sem nenhuma mensagem nem decisão (só leitura) | 121 de 160 (76%) |
| 3 | Duração típica de uma abertura | mediana 29 s; p90 6,5 min; máximo 3h17 |
| 4 | Mensagens por voz | 278 de 319 (87%) |
| 5 | Falas por voz com o palco FECHADO | 102 de 180 reais (57%) |
| 6 | Turnos que eram o Whisper transcrevendo silêncio como "Tchau, tchau." | 93 de 300 (31%) |
| 7 | Custo desses turnos fantasmas | US$ 25 de US$ 85 (31% do gasto de conversa) |
| 8 | Iniciativas dela (relato da volta, briefing, avisos) seguidas de palco aberto em 3 min | 12 de 34 (35%) |
| 9 | Aparições da vitrine que morreram sem virar palco | 43 de 196 (22%) — o bug corrigido hoje no G.20 §1.1 |
| 10 | Espera entre a Arquiteta perguntar e o Jean responder | mediana 3,5 min; máximo 6h35 |
| 11 | Quando o gate do plano foi ao vivo, o Jean decidiu em | 15 a 29 s |
| 12 | Fases planejadas → executadas, por atividade | 3→12, 7→12, 3→10, 6→11, 3→7, 2→4 |
| 13 | Textos da Arquiteta que chegam ao chat por atividade | 46 a 65, de 470 a 855 caracteres cada |
| 14 | `custoTotalUsd` de `atividade.json` vs custo real | conta só as fases; a condução fica de fora (US$ 10 vs US$ 44 numa atividade) |
| 15 | Aviso de conclusão | cortado no meio da palavra em ~500 caracteres por bloco; a autocrítica fica no `turno-fim`, que não é o aviso |
| 16 | Perguntas que empacotavam 3 decisões numa só | 2 de 2 vezes o Jean respondeu só 2 das 3 |
| 17 | Detector de reunião (`emReuniao`) | 0 disparos em 1.087 leituras de contexto |
| 18 | Tempo em primeiro plano | Claude Code 174 min, Chrome 148, Mikoshi 114 |
| 19 | Log evento a evento das atividades | sobrescrito a cada atividade nova do projeto: 6 de 9 já não têm rastro |
| 20 | Custo do modo trabalho em 4 dias | laboratorio US$ 77, dkt US$ 8, ctrle2 US$ 3 |

## 2. Diagnóstico: cinco verdades sobre o uso de hoje

### 2.1 A voz é o canal; o palco é a leitura

Sete em cada dez aberturas do palco são um relance: abre, lê, fecha em meia minuto. E mais da metade das falas acontece com o palco fechado. Ou seja, o gesto principal não é "abrir a Mikoshi e conversar", é "falar com ela do lugar onde estou e depois espiar o que ela respondeu". Hoje espiar custa o palco inteiro: véu escurecendo o desktop, grade de tela cheia, foco roubado, Esc para sair. É a tecnologia calma ao contrário: o que devia ficar na periferia da atenção exige o centro dela.

### 2.2 Ela conversa com a sala vazia

O Whisper, diante de silêncio ou ruído, escreve "Tchau, tchau." Isso passa pelos filtros da escuta (duas palavras: abaixo do mínimo do filtro de incoerência, que só olha frases de três ou mais) e vira um turno completo, com resposta falada, e abre uma sessão nova. Noventa e três vezes em quatro dias, um terço de todo o custo de conversa, e a Mikoshi se despedindo de ninguém quando o Jean sai da sala. É o defeito mais barato de corrigir e o de maior retorno de toda a análise.

### 2.3 A Arquiteta fala demais e conclui de menos

Por atividade, cinquenta textos dela chegam ao chat, em média meio parágrafo cada: "vou olhar o terreno", "agora insiro os casos", "fase 3 é edição de texto, haiku basta". É narração de si mesma. O que o Jean precisa ler está escondido: o aviso de conclusão sai cortado no meio da palavra, o custo verdadeiro (fases mais condução) não aparece em campo nenhum, e a parte mais honesta, a autocrítica, vive num evento que a interface não destaca. Um plano aprovado de três fases vira doze sem o Jean ver o crescimento no card, só a contagem subindo.

### 2.4 As decisões chegam mal empacotadas e esperam demais

Perguntas com três decisões dentro recebem duas respostas. A mesma pergunta se repete meia hora depois. E o tempo de espera não é o Jean sendo lento (ao vivo, ele decide em 20 segundos) mas o Jean estando longe: a mediana é 3 minutos, o máximo, seis horas e meia. O canal de aviso não o alcança fora do PC. Na literatura de interrupção, o achado clássico de Iqbal e Horvitz é que um alerta custa mais de 15 minutos de recuperação; aqui o problema é o oposto e igualmente caro: o alerta não chega quando ele poderia atender em 20 segundos.

### 2.5 A presença ainda rouba o foco

Três caminhos automáticos abrem o palco inteiro sem o Jean pedir: o relato da volta (quando ele volta da ociosidade, a primeira coisa que vê é o desktop escurecido), o aviso do vigia e um lembrete (este último com um `TODO` no código admitindo que é mais do que o G7.7 pediu). É a violação direta do princípio 2 do produto, "nada de janela que rouba foco". A pesquisa de assistentes proativos (CHI 2024) é clara: o usuário prefere que a assistente pergunte se pode falar, e só fale depois do sim.

## 3. Propostas

Ordenadas por retorno sobre esforço. Cada uma com o problema, o desenho e como medir que ficou certo.

### A. Cortes imediatos (uma rodada, código pequeno)

**A1. O "tchau" fantasma.** Na escuta contínua, três guardas: uma lista das alucinações conhecidas do Whisper em PT-BR ("Tchau, tchau.", "Obrigado.", "Legendas pela comunidade…", "Até a próxima." e afins) que nunca viram turno sem o nome dela; uma frase de duas palavras sem o nome só passa se o PC não estiver ocioso (`powerMonitor.getSystemIdleTime()` abaixo de 2 minutos); e o sidecar manda a duração de fala detectada pelo VAD, para que menos de 400 ms de voz não vire mensagem. Medir: `escuta-decisao` com motivo `alucinacao` no log e a linha "Tchau, tchau." sumindo dos `user-message`. Retorno: ~US$ 6 por dia e a Mikoshi deixa de falar sozinha.

**A2. Iniciativa nunca abre o palco.** Relato da volta, vigia e lembrete passam a fazer o mesmo que a Arquiteta já faz desde o G.17: a frase falada (se não estiver em modo discreto), o fio muda de cor, o sino sobe, e o palco só abre pela mão do Jean. Remover as três chamadas de `abrirChat()` nesses caminhos. Medir: zero `ilha:modo=palco` sem `abrir-pressionado`, `atalho-ctrl-espaco` ou bandeja antes.

**A3. O custo verdadeiro e o aviso inteiro.** `custoTotalUsd` passa a somar a condução (o `turno-fim.custoUsd` da sessão da Arquiteta), e o aviso de conclusão perde o corte de 500 caracteres por bloco. Medir: o número do card bate com o que a Arquiteta escreve na história.

**A4. Uma decisão por pergunta.** Regra na metodologia e trava na ferramenta: `perguntar_ao_jean` recusa texto com mais de uma pergunta (heurística: mais de um "?" fora de citação) e pede que ela divida; e uma pergunta com o mesmo enquadramento de outra já respondida na mesma atividade é recusada com "você já tem a resposta". Medir: perguntas respondidas por inteiro.

**A5. Log por atividade.** O `arq-<apelido>.jsonl` vai para a pasta da atividade ao fechar, e segue com ela para o backlog. Hoje o rastro evento a evento de 6 das 9 atividades já se perdeu, e sem ele não há auditoria.

**A6. Miudezas achadas de passagem.** O nome de ferramenta com erro de digitação (`mcp__mikoski__historico_do_projeto`, sem o "h", ao lado do certo); um respiro de 200 ms antes de fechar a vitrine ao sair do hover (o log mostra o hover ligando e desligando quatro vezes no mesmo segundo); e o detector de reunião, que não disparou nenhuma vez em 4 dias, precisa de um teste com uma chamada real do WhatsApp para saber se está quebrado ou se só não houve reunião.

### B. O modo relance: a vitrine responde a visita de 30 segundos

O que o Jean vai ver 76% das vezes que passa o mouse no fio é o que ele quer saber sem abrir nada. A vitrine ganha três linhas que hoje não tem:

1. **A última fala dela**, duas linhas, com "ouvir" ao lado. É o motivo da maioria das aberturas, e hoje só existe dentro do palco.
2. **A decisão pendente, com os botões.** O `CartaoDecisao` já existe; ele entra na vitrine com as opções e a recomendada pré-marcada. Aprovar um gate vira um clique no fio, sem palco, como o `ToolCard` de permissão já faz ali.
3. **A atividade em uma linha:** projeto, fase N de M com o nome da fase, tempo, e o custo acumulado da atividade. O G.11 decidiu que custo não ocupa o palco; a vitrine é outra coisa: é o painel de relance, e o custo é o dado que mais muda a decisão de deixar rodar ou parar.

O palco continua sendo o lugar da conversa longa, do documento e do terminal. Medir: a proporção de sessões de palco só de leitura cair de 76% para menos de 40%.

### C. O boletim de entrega

O aviso de conclusão vira um boletim de quatro linhas, no tom de quem reporta a um comandante: **o que ficou pronto** (uma frase), **o que mudou do plano** ("3 fases aprovadas, 9 acrescentadas pelo review, 1 refeita"), **o que eu não consegui confirmar** (a autocrítica que hoje mora no `turno-fim`), e **custo e tempo** (fases mais condução, duração). Embaixo, "ver a história" abre o `historico.md` já na aba de documentos. A frase falada continua curta, como hoje. Isso é a parte que mais aproxima a Arquiteta do Jarvis: reportar status sem ser perguntada, com número, sem se narrar.

### D. O gate como checklist

O cartão do gate hoje mostra um resumo em prosa de 1.400 a 3.500 caracteres. Passa a mostrar: as fases, uma linha cada, com o nome e o critério de "passou"; o bloco **"decidi sem perguntar"** em destaque laranja, porque é o campo que a própria metodologia chama de o mais importante do passo e hoje está enterrado na prosa; e o custo estimado. Aprovar continua um clique; reprovar continua exigindo o motivo. "Ver o plano" para quem quiser a prosa. Medir: tempo de decisão do gate ao vivo continuar abaixo de 30 s mesmo em planos de 6 fases.

### E. O filtro de fala da Arquiteta

Só três tipos de texto dela chegam ao chat e à voz: **pergunta**, **marco** (fase concluída, plano proposto, commit, cancelada) e **achado** (algo errado, algo que ela não conseguiu confirmar, custo passando de um degrau). Todo o resto é narração e vai para a linha do tempo, dentro de "ver tudo", onde já mora o fluxo bruto. Dois lugares para implementar, e vale fazer os dois: a metodologia ganha a regra "fale com o Jean só quando o mundo mudou", e a ponte classifica cada evento `texto` (`tipo: 'narracao' | 'marco' | 'achado' | 'pergunta'`), com o chat mostrando as narrações consecutivas dobradas numa única linha discreta com a última frase. Medir: textos por atividade no chat caírem de ~50 para menos de 10.

### F. A Mikoshi no bolso

As esperas de horas acontecem quando o Jean não está no PC, e é exatamente aí que a decisão levaria 20 segundos. A proposta do G.4 (item 4, bot no Telegram via Tailscale) resolve isso e deveria subir para o topo da fila: os cartões de decisão e o boletim de entrega chegam no celular com botões inline; a resposta volta pelo mesmo canal `responderPergunta` de hoje. Medir: o máximo da espera cair de horas para minutos.

### G. Falar com a atividade que está rodando

O canal "recado do Jean" existe na metodologia e nunca foi usado em cinco dias, porque não há gesto para ele na interface. Proposta: com uma atividade selecionada no card FASES, o campo do chat mostra uma ficha "para a Arquiteta do dkt", como a ficha de "responder" já faz; o texto vai pelo canal de recado, sem passar pela Mikoshi. Medir: primeiro `recado` de verdade no log.

### H. Toques de personagem

Três detalhes pequenos, todos baratos, todos na direção do Jarvis: um earcon de 200 ms quando ela reconhece o nome (hoje o único sinal é o LED, que ele não olha se está em outra tela); o fio pulsando em laranja enquanto há uma decisão esperando (a cor já tem esse significado; falta a pulsação ser exclusiva de "esperando você"); e, ao voltar de uma ausência longa, ela perguntar "está aí?" antes de despejar o relato da volta, como a pesquisa recomenda, em vez de falar de imediato.

## 4. Sequência recomendada e o que depende do Jean

**Rodada 1 (imediata):** A1 a A6. Sem decisão de desenho, só correção.
**Rodada 2 (o relance e o boletim):** B, C, D. Mexe na vitrine, no aviso e no cartão do gate. Precisa de um teste seu de dois dias de uso antes de fechar.
**Rodada 3 (o canal e o filtro):** E, F, G, H. E e F mudam a metodologia e a ponte; F traz uma dependência nova (Telegram).

Decisões que são suas antes de eu planejar as rodadas 2 e 3:

1. **Custo na vitrine** (B3): o G.11 tirou custo do palco; aceita ele no painel de relance, ou fica só no boletim de entrega?
2. **Filtro de fala** (E): quer que a narração dela deixe de chegar ao chat de vez, ou prefere uma preferência em CONFIGURAÇÃO ("Arquiteta: só marcos / tudo")?
3. **Telegram** (F): sobe para a próxima rodada ou fica atrás do modo relance?
4. **Relato da volta**: com A2, ele deixa de abrir o palco. Quer que ele continue falado, ou vira só a linha na vitrine e o sino?

## 5. Fontes

- Iqbal & Horvitz, "Disruption and Recovery of Computing Tasks" (CHI 2007): https://www.microsoft.com/en-us/research/wp-content/uploads/2016/11/CHI_2007_Iqbal_Horvitz-1.pdf
- Gloria Mark, "The Cost of Interrupted Work: More Speed and Stress" (CHI 2008): https://ics.uci.edu/~gmark/chi08-mark.pdf
- "Better to Ask Than Assume: Proactive Voice Assistants' Communication Strategies That Respect User Agency" (CHI 2024): https://dl.acm.org/doi/full/10.1145/3613904.3642193
- Amber Case, "Calm Technology: Principles and Patterns for Non-Intrusive Design": https://principles.design/examples/principles-of-calm-technology
- "Ambient Agent Presence: Desktop Companions and the Observability Surface for Autonomous AI" (Zylos Research, 2026): https://zylos.ai/research/2026-07-16-ambient-agent-presence-desktop-companions-observability/
- "How to Design Human-in-the-loop for AI Agents" (AI UX Playground): https://aiuxplayground.substack.com/p/how-to-design-human-in-the-loophitl
- "Progressive Disclosure: From Training Wheels to Week-Long AI Agents" (UX Tigers): https://www.uxtigers.com/post/progressive-disclosure
- "Where the Review Point Moved" (DEV Community, sobre revisar diffs de agentes): https://dev.to/tmfrisinger/where-the-review-point-moved-466
- Claude Cowork, plano visível e progresso na barra lateral (Vellum, 2026): https://www.vellum.ai/blog/official-claude-cowork-breakdown
- "Designing a Command Palette" (Destiner): https://destiner.io/blog/post/designing-a-command-palette/
- Siri com brilho na borda da tela como indicador de escuta (Pocket-lint): https://www.pocket-lint.com/how-to-get-new-siri-look-glowing-border/

## 7. Execução (2026-09-13, "execute todos os pontos")

O Jean mandou executar tudo, com agentes Sonnet. As quatro decisões do §4 seguem o desenho do doc, com estes padrões: (1) custo aparece na vitrine (painel de relance), não no palco; (2) o filtro de fala da Arquiteta é regra na metodologia e classificação na ponte, com uma preferência em CONFIGURAÇÃO "Arquiteta no chat: só marcos / tudo" (padrão: só marcos); (3) Telegram entra na rodada 3, o código fica pronto e a criação do bot (token) é do Jean; (4) o relato da volta continua falado quando não está discreto, mais a linha na vitrine e o sino, sem abrir o palco.

Territórios por rodada (um arquivo, um dono; ninguém toca o do outro na mesma rodada):

| Rodada | Agente | Pontos | Território |
|---|---|---|---|
| 1 | R1a | A1, A2, A6 (typo, reunião) | `src/main/escuta.ts`, `src/main/index.ts`, `src/main/contexto.ts`, `src/main/ferramentas.ts`/`agent.ts` (typo), `scripts/testar-escuta*.mjs` |
| 1 | R1b | A3, A4, A5 | `src/main/arquiteta.ts`, `src/main/atividades.ts`, `ponte/ponte-arquiteta.mjs`, `ponte/metodologia.md`, testes da arquiteta |
| 2 | R2a | B (relance), A6 (respiro do hover) | `src/renderer/src/ilha/Vitrine.tsx`, `useVitrine.ts`, `vitrineRegras.ts`, `Ilha.tsx`, `ilha.css`, `src/shared/types.ts` (só campos da vitrine), `src/main/index.ts` (só emissão dos campos novos) |
| 2 | R2b | C (boletim), D (gate checklist) | `src/main/arquiteta.ts`, `src/main/fraseDaArquiteta.ts`, `src/main/trabalho.ts`, `src/renderer/src/components/CartaoDecisao.tsx`, `PainelAvisos.tsx`, `LinhaDoTempo.tsx`, `src/shared/types.ts` (só campos do gate/aviso) |
| 3 | R3a | E (filtro de fala), G (recado) | `ponte/ponte-arquiteta.mjs`, `ponte/metodologia.md`, `src/main/trabalho.ts`, `src/main/preferencias.ts`, `src/renderer/src/App.tsx`, `Configuracao.tsx` |
| 3 | R3b | F (Telegram), H (toques) | `src/main/telegram.ts` (novo), `src/main/index.ts`, `src/main/iniciativas.ts`, `src/renderer/src/ilha/useStatusLinha.ts`, `ilha.css`, `useMikoshiRuntime.ts`, `docs/PENDENTE-JEAN.md` |

Cada rodada fecha com typecheck, build e as suítes `test:*` verdes, commit, e o registro aqui.

**Rodada 1: feita (2026-09-13, commit `3145228`).** A1: `escuta.ts` ganhou `ALUCINACOES_WHISPER` (motivo `alucinacao`, "Tchau, tchau." e afins nunca viram turno sem o nome) e o motivo `ociosidade` (frase de até 3 palavras sem o nome não passa com o PC ocioso há 2 min, `powerMonitor.getSystemIdleTime`); o motivo `curta` ficou de fora porque o evento de transcrição não traz duração de voz do VAD (só o tamanho do buffer, que inclui silêncio de cauda). A2: `abrirChat()` saiu do relato da volta/briefing, do aviso do vigia e do lembrete; o relato da volta passou a emitir `aviso` `tipo: 'volta'` (sino, LED apagado); o briefing ficou só com a fala e o fio. A6: o typo `mikoski` não existe mais no código (era artefato de log antigo); o detector de reunião estava QUEBRADO: Teams novo e WhatsApp são apps empacotados e o registro de consentimento do microfone usa o nome do pacote (`MSTeams_…`, `…WhatsAppDesktop_…`), não o do processo — `contexto.ts` ganhou `PACOTES_REUNIAO` e `whatsapp.root` em `APPS_REUNIAO`. A3: o custo de condução já existia desde o G.8.8, mas `cancelar_atividade` não o registrava e o texto do aviso não o citava; agora os dois citam "fases + condução", e o corte de 500 caracteres virou `truncarNaFrase(1600)` marcado com "…". A4: `perguntar_ao_jean` recusa mais de uma pergunta (conta `?` fora de crase/aspas, teto 1 + opções) e pergunta repetida na mesma atividade (12 primeiras palavras ou Jaccard ≥ 0,7, `Atividade.perguntasRespondidas` persistido); frase na metodologia. A5: `arquivarPasta` copia `sessoes/<chave>.jsonl` para `<pasta>/sessao.jsonl` (append) antes de mover para o backlog. Testes novos: `test:uma-decisao-por-pergunta` (27), `test:log-por-atividade` (11); `test:escuta` 12/12; `test:avisos` estendido. Metodologia viva na VPS: implantada com o ok do Jean (2026-09-14 01:02 UTC), backup `~/metodologia.md.bak-2026-09-13-c`, md5 novo `2d5a45f1…` = semente de `3145228`; o diff contra o backup é só o parágrafo de `perguntar_ao_jean` (a frase da pergunta única). Roteiro do Jean: reabrir com `npm run iniciar`; ficar em silêncio 3 min com a escuta ligada → nenhum turno "Tchau"; voltar de uma ausência → a frase falada e o sino, sem o palco abrir; uma chamada no WhatsApp → `contexto` com `emReuniao: true` no log.

**Rodada 2: feita (2026-09-13/14).** B, o modo relance: a vitrine ganhou `secoesVisiveis()` (`vitrineRegras.ts`, função pura da ordem PENDÊNCIAS → DECISÃO → o agora → ELA DISSE → atividade → A CABINE → botão), a seção DECISÃO com o mesmo `CartaoDecisao` do chat (pergunta ou gate mais antigo, "+N esperando"), ELA DISSE (última fala dela em duas linhas com hora e "ouvir", evento novo `ultima-fala` emitido em `index.ts` ao fechar o turno e na fala por iniciativa — essas linhas de `index.ts` foram parar no commit `c338d02` da sessão do G.22, que commitou o arquivo no meio da edição), e a atividade em uma linha com `fase N de M · nome`, tempo e `US$` (`ResumoAtividade.custoTotalUsd` = fases + condução, em `atividades.ts#resumo()`). A6: respiro de 220 ms ao sair do hover, com `definirHoverJanela(false)` adiado junto (senão a janela virava clique-através com a vitrine ainda visível). Captura `captura-out/g24-vitrine-relance.png` (cena `vitrine-relance` em `capturar-g24.cjs`). C, o boletim: `concluir_atividade` ganhou o campo obrigatório `nao_confirmado`; o aviso `concluida` carrega `boletim { pronto, doPlano, naoConfirmado, custoTempo }` (contas de deriva reusando `acrescentadaEm`, sem campo `origem` novo); a Linha do Tempo abre o boletim no nó `concluida` com "ver a história" (`historico.md` do backlog); `fraseDoBoletim()` pronta em `fraseDaArquiteta.ts` (ainda não ligada em `index.ts`). D, o gate: `aprovar_plano` manda `fases [{numero, nome, teste}]` e `decisoes`; `CartaoDecisao` mostra o checklist e o bloco laranja "decidi sem perguntar", caindo no `texto` quando os campos não vêm. Testes: `test:boletim` (novo), `test:vitrine` 25, `test:contraste`, `test:poda-arquiteta`, `test:avisos`, `test:gate-do-plano`, `test:permitidas`, `test:linha-do-tempo`, `test:situacionais`, `test:travas` verdes; typecheck e build limpos. A ponte e a metodologia não mudaram de contrato nesta rodada (a ponte só repassa campos novos); a ponte entra na VPS no próximo `npm run iniciar`.

**Rodada 3: feita (2026-09-14).** E, o filtro de fala: `ponte-arquiteta.mjs` classifica cada evento `texto` em `pergunta | marco | achado | narracao` (`classificarTexto`, determinística, 20 casos em `test:poda-arquiteta`); a metodologia semente ganhou "Fale com o Jean só quando o mundo mudou" no fim do item 4; preferência `arquitetaNoChat: 'marcos' | 'tudo'` (padrão marcos) em CONFIGURAÇÃO › CONVERSA. Correção da análise: a narração NUNCA chegou ao chat como falas dela — ela mora em `FluxoBruto.tsx`, atrás do "ver tudo" da Linha do Tempo; a poda visual foi feita lá (marcos esconde narração; tudo dobra corridas em "… +N"), e o corte de geração de verdade é a regra na metodologia (é a alavanca 1 do G.25). G, o recado: o canal inteiro já existia (`ARQUIVO_RECADO`, `mandarRecado`, IPC `trabalho:recado`, preload `recadoTrabalho`) — faltava só o gesto: botão "recado" no rodapé com a ficha "para a Arquiteta do <apelido>", Esc desliga, Enviar manda pelo canal; `Ilha.tsx` deriva `atividadeExecutando` da seleção do card FASES. F, Telegram: `src/main/telegram.ts` (Bot API por `fetch`, long polling, um chat só, backoff 1→30 s, logs sem texto nem token), ligado em `index.ts` em `aoPerguntar` (decisão e gate com botões inline, recomendada marcada, "outro…"), `aoAvisar` (`concluida` com boletim) e respondendo pelos mesmos despachos da tela; desligado sem `~/Mikoshi/telegram.txt`; `docs/G26-TELEGRAM.md` e item em PENDENTE-JEAN; `test:telegram` 7 casos. H: earcon de duas notas ao reconhecer o nome (respeita mudo e discreto); o fio só pulsa com decisão sua pendente (`useStatusLinha.ts`); relato da volta vira "Você voltou. Quer o relato do que aconteceu?" com o relato guardado 2 min e entregue se o Jean disser sim (`iniciativas.ts#relatoPendente`, consumido em `linhaDeContexto`); ficou de fora o clique no aviso `volta` pedindo o relato (território de `PainelAvisos`/`Ilha`, próxima rodada). Testes: `test:iniciativas` 20, `test:telegram` 7, `test:preferencias`, `test:espelho`, `test:metodologia`, `test:linha-do-tempo`, `test:gate-do-plano`, `test:permitidas` verdes; typecheck e build limpos. Metodologia viva na VPS: implantada com o ok do Jean (2026-09-14), backup `~/metodologia.md.bak-2026-09-13-d`, md5 `caf1653e…` = semente de `d2e421f`; o diff contra o backup é só o parágrafo "Fale com o Jean só quando o mundo mudou".

## 6. Status

- Análise: feita em 2026-09-13, sem alteração de código.
- Já corrigido no mesmo dia, fora deste doc: o botão "abrir a Mikoshi" (G.20 §1.1), o Ctrl+Espaço (G.20 §4.2), os achados de review avaliados e os testes na observação (G.23).
- Aguardando as quatro decisões do §4 para planejar as rodadas 2 e 3. A rodada 1 pode começar com um "ok".
