# Mikoshi — G.14: revisão do frontend

> O G.11 desenhou o palco, o G.13 o pôs em uso. Uma semana de uso real deixou uma lista de atritos pequenos que, somados, fazem a tela parecer menos pronta do que é. Esta rodada revisa o frontend inteiro — cards, chaves, cores, contraste, cursor, tamanhos — e entrega o que o Jean pediu de novo.

O Jean (2026-09-11): "Revisar todo o frontend da Mikoshi, os cards, os botões, as cores. Analisar UI/UX; ponto do mouse vira mãozinha nos botões; conseguir ajustar o tamanho dos cards; melhorar o contraste dos textos; marcar melhor a aba aberta na conversa; conseguir arrastar conversas para dentro de grupo na dock da direita." E, no mesmo dia: "Refatorar o card superior FASES — uma versão mais minimalista, mais moderna, que combine mais com a proposta da Mikoshi."

## 1. Método

1. **Auditoria só-leitura** (um agente, sem editar nada): percorre `src/renderer/src/**` e `DESIGN.md`, mede o contraste de cada par texto/fundo dos tokens contra a régua WCAG (4,5:1 para texto, 3:1 para rótulo grande e ícone), lista todo controle clicável sem `cursor: pointer`, todo `title` faltando em controle com consequência, toda fonte fora da escala, todo estado de foco/hover/ativo inconsistente, e o que a captura headless mostra de desalinhado. Sai uma lista numerada com arquivo:linha, gravidade e a correção proposta.
2. **Ondas de correção**, cada uma com captura headless antes/depois e commit próprio.
3. **Teste do Jean** no app, com o roteiro no fim deste doc.

## 2. Os pedidos fixos

| # | Pedido | Onde | Nota |
|---|---|---|---|
| 1 | Mãozinha em todo botão | `assets/main.css` | Regra global para `button`, `[role=button]`, `a`, `label` de checkbox, e as linhas clicáveis (atividades, conversas, arquivos). Disabled volta a `default`. |
| 2 | Ajustar o tamanho dos cards | `Ilha.tsx`, `ilha.css` | Alças de arrasto entre as colunas do palco (esquerda ↔ chat ↔ trilho) e entre cabine ↔ espelho na coluna esquerda; largura da dock lateral do chat também. Limites mínimo/máximo, duplo clique na alça volta ao padrão, e o tamanho persiste (`localStorage`, por peça). |
| 3 | Contraste dos textos | tokens em `main.css`, `DESIGN.md` | Medir antes de mexer. Suspeitos: Cinza Discreto (`#71717a`) sobre Painel para rótulo, pin em Cinza Rótulo sobre Cartão, o texto das teclas apagadas em Ferro, o placeholder do campo. Subir o degrau, não inventar cor. |
| 4 | Marcar a aba de conversa aberta | `App.tsx`, `.mk-aba-ativa` | Hoje a diferença é fraca. Proposta: fundo Cartão, texto em Texto (não Prata), e um filete ciano de 2px na base — o mesmo vocabulário da linha de atividade selecionada. |
| 5 | Arrastar conversa para um grupo | `PainelConversas` (dock) | Arrastar uma conversa e soltar sobre o cabeçalho de um grupo chama `agruparConversa`; soltar em "sem grupo" tira do grupo; alvo de soltura destacado em ciano enquanto arrasta. Teclado: um menu "mover para…" na linha, para não depender só do arrasto. |
| 6 | FASES minimalista | `CardAtividades.tsx`, `LinhaDePassos.tsx` | Ver §3. |
| 7 | O AGORA vira CONFIGURAÇÃO | `PainelAgora.tsx`, Ajustes | Pedido do Jean (2026-09-11): "mudar para configuração, ajustar melhor as coisas ali e avaliar as opções que essa aba pode ter". O que é estado (LED, há mm:ss, instrução da fase, ferramenta·modelo) sai da aba e vai para onde já se lê estado — o cabeçalho do chat; a aba fica só com o que se configura: escuta, voz, dispositivo, e o que o painel Ajustes carrega hoje, fundido aqui. As opções novas saem da auditoria (§1, item 11): o que já existe como configuração no processo principal e ainda não tem controle na tela. |

**Status — onda 1 (2026-09-11):** itens 1, 3 e 4 implementados. **1 (cursor):** regra global em `assets/main.css` (`button:not(:disabled)`, `[role='button']:not([aria-disabled='true'])`, `label:has(input[type='checkbox'])` → `cursor: pointer`; `:disabled` → `default`) mais o cursor perdido de `SeletorMicrofone.tsx` (achado #27, resolvido pela regra global — nenhuma mudança extra nele). **3 (contraste):** a parte medida na auditoria §1 subiu de degrau — placeholder do campo, "✗ negado" (unificado em Branco de Serigrafia), abas/estado vazio/estacionado do espelho, AJUSTES/MICROFONE/SISTEMA/ATIVIDADE/FASES, aba de conversa/documento inativa, número de página do pdf — todos ≥4,5:1 agora, com `npm run test:contraste` (novo, `scripts/testar-contraste.mjs`) como régua permanente. Ferro/Tecla da fase vazia (achados #20/#21) ficou de fora — não estava na lista de contraste desta onda e o card FASES resolveu por outro caminho (trilha de pontos, §3). **4 (aba ativa):** `.mk-aba-ativa` ganhou o filete `inset 0 -2px 0 var(--mk-ciano)` e o texto subiu de Prata para Texto — vale para conversa e documento (mesma classe); a inativa ganhou hover (fundo Tecla). Itens 2, 5, 6 (parcial — ver §3) e 7 continuam para as próximas ondas.

**Status — onda 2, itens 2 e 5 (2026-09-11):** implementados (achados #51-57, `docs/G14-AUDITORIA.md`). **2 (tamanho dos cards):** quatro alças (`ilha/palco/AlcaRedimensionar.tsx`) — esquerda↔chat, chat↔trilho, cabine↔espelho (as três em `Ilha.tsx`) e a borda da dock do chat (`App.tsx`, também vale na mesa). Limites 300–620/320–640/120–420/280–900px (dock nunca >70% do card; a aba TERMINAL mantém o piso próprio por cima, `max(persistida, mínimo do terminal)`). Duplo clique volta ao padrão (380/416/proporção da imagem/340); um objeto só, `localStorage['mikoshi.palco.tamanhos']`, versionado, lido no primeiro render — a lógica pura (clamp/parse/migração de valor corrompido) mora em `ilha/palco/tamanhos.ts`, testada por `scripts/testar-tamanhos-palco.mjs` (`npm run test:tamanhos-palco`, 39 verificações). `gradePalco()` (`Ilha.tsx`) passa a receber as larguras em vez dos 380/416 fixos. **5 (arrastar conversa para grupo):** `ListaDeConversas` (`App.tsx`) — cada linha `draggable` (tipo próprio `application/x-mikoshi-conversa`), cabeçalho de grupo e "sem grupo" como alvo (`onDragOver`/`onDrop` → `onAgrupar`), destaque `inset 2px 0 0 var(--mk-ciano)` + fundo Tecla enquanto o arrasto está por cima, soltar no próprio grupo não faz nada, `dragend` limpa o destaque no cancelamento. Cursor `grab`/`grabbing` na linha; o menu "mover para grupo…" ganhou `title`. Prova visual: captura headless, `trabalho-palco-redimensionado.png` (colunas mudam de largura, grade fecha sem buraco) e `trabalho-dock-conversas-arrasto.png` (alvo "SEM GRUPO" destacado em ciano, `dragstart`/`dragover` disparados com um `DataTransfer` real). Detalhe em DESIGN.md, seção Layout ("Alças de redimensionar") e Dock do Chat.

**Status — onda 3, item 7 e limpeza (2026-09-11):** implementado (`docs/G14-AUDITORIA.md` §11, achados #64-66/#37-41/#30/#33/#68). **7 (O AGORA vira CONFIGURAÇÃO):** o estado (LED, `há mm:ss`, a frase da fase em curso ou o rótulo de status, o pin ferramenta·modelo·esforço) saiu da aba e foi para uma faixa "ao vivo" no cabeçalho do chat, ao lado do wordmark — uma fórmula só (`ilha/faixaAoVivo.ts#montarFaixaAoVivo`), que a Ilha (`useMikoshiRuntime`/`useStatusLinha`/`useRelogioDeFase`) e a mesa (os mesmos três hooks, sem `runtime` — `useStatusLinha` passou a aceitar a ausência) chamam igual, vale nos dois hospedeiros (`App.tsx`, prop `agora`). `interromper` (duplicado) e `nova conversa` (idem) saíram da aba; `falar` e `fechar` viraram ícones fantasma no cabeçalho, ao lado dos existentes (`onFechar`, prop nova de `App.tsx`; `falar` reusa `runtime` que o rodapé já recebia). A aba virou **CONFIGURAÇÃO** (`Configuracao.tsx`, ícone engrenagem mantido, `title="configuração"`) com quatro seções: ESCUTA (ouvindo/voz como chaves com estado; push-to-talk só texto do atalho real, `Ctrl+Espaço`, conferido em `src/main/index.ts`), MICROFONE (`SeletorMicrofone` fundido aqui), SISTEMA (autostart/contexto, o que `Ajustes.tsx` desenhava) e **CONVERSA**, nova — modelo (automático/haiku/sonnet/opus) e dois toggles (especulação, backchannel), as três chaves que só existiam como env var (`MIKOSHI_MODEL`/`MIKOSHI_ESPECULACAO`/`MIKOSHI_BACKCHANNEL`). Persistidas em `~/Mikoshi/preferencias.json` (`src/main/preferencias.ts`, `PreferenciasService`), lidas no boot com prioridade ABAIXO das env vars (que continuam mandando quando definidas — log `preferencia-ignorada-por-env`); canais `config:preferencias`/`config:pedir-preferencias` (não são só-locais — valem pela mesa também, exceto o microfone). O modelo fixo vale a partir do PRÓXIMO turno (`agent.ts`, `rotearPeloTexto` chama `opts.modeloFixo()` a cada `send()`, reaproveitando `trocaPendente`/`q.setModel` do roteador — nunca um segundo mecanismo); especulação e backchannel valem NA HORA (as duas flags, `especulacaoLigada`/`backchannelLigado` em `index.ts`, são lidas ao vivo em cada ponto de checagem, não capturadas uma vez no boot). `MIKOSHI_USAR_API` continua fora, por decisão (risco de gasto). O painel lateral `Ajustes.tsx` some por inteiro — `temEsquerda` (`Ilha.tsx`) volta a depender só da seleção de atividade, `gradePalco` simplifica. **Limpeza:** achado #66, `BarraVoz.tsx` removido (órfão, confirmado por grep); #65, `mesa/mesa.css` convertido a `var(--mk-*)` (as cores exatas — hover `#0891b2` e os raios de pílula/16px pré-existentes ficaram de fora, não são achados desta lista); #37-41, os `12px`/`12,5px`/`18px` soltos subiram para o degrau certo (11 mono/machine, 13 prosa curta, exceção: `mesa-login-titulo`/`mesa-pendencias-titulo`, mono+caixa-alta curta, foram para 10, serigrafia) em `App.tsx`, `ilha.css`, `espelho.css`, `documentos.css`, `mesa.css` — o wordmark do cabeçalho voltou a 10px puro (a classe, sem override inline); #30, conferido — o único `onClick` fora de `<button>`/`[role=button]` em `documentos/visualizadores/` (`DocTexto.tsx`) já É um `<button>`, já coberto pela regra global de cursor da onda 1, nenhuma mudança necessária; #33, conferido e corrigido — `.mk-aba-fechar` (16×16, perto da borda da fileira rolável) ganhou `outline-offset: -1px` no `:focus-visible` para o anel não ser cortado pelo `overflow` da fileira; #68, `Espelho.tsx` — o slug truncado (`.mk-espelho-slug`) ganhou `title`. Captura headless: `trabalho-cabecalho-ao-vivo.png` (a faixa com uma fase em curso, forçada via `window.__mikoshiForcarFaseEmCurso` no dublê), `trabalho-dock-configuracao.png`/`-travada.png` (modelo livre/travado por env) e `vazia-dock-configuracao.png` — as antigas `*-dock-agora.png` saíram.

## 3. O card FASES, minimalista

O que está pesado hoje: dezesseis teclas de 44px mesmo quando a atividade tem três fases (treze teclas vazias "de convite" que nunca se acendem), o cabeçalho serigrafado repetido duas vezes (o do card e o da fileira), e a lista + fileira + assumir empilhados em três blocos com bordas próprias.

Direção (a confirmar com o Jean antes de implementar):
- **Uma linha por atividade continua**, mas mais leve: sem fundo de tecla — só o LED, o projeto em pin, o título, a etapa à direita; a selecionada ganha o filete ciano à esquerda e nada mais.
- **As fases da selecionada viram uma trilha**, não uma fileira de teclas: uma linha fina atravessando o card, com um ponto por etapa/fase (S, P, 1…N) — só as que existem, sem casas vazias. Ponto concluído verde, em curso dourado pulsando, pendente apagado; o nome de cada fase embaixo do ponto, a em curso em dourado. Tentativa > 1 vira um pequeno `v2` ao lado do ponto.
- **Um cabeçalho só:** `FASES · N em andamento` à esquerda; `assumir` à direita (já decidido na §9 do G.13). O mostrador de tempo não volta.
- **Altura:** o card recolhido cabe em uma linha por atividade (~36px cada); expandido acrescenta a trilha (~64px). Menos da metade da altura de hoje.
- O que NÃO muda: os tokens, as três cores de estado, o pulso de 2s na fase em curso, a serigrafia.

**Status (2026-09-11):** implementado. `CardAtividades.tsx` ganhou o cabeçalho único (`FASES · N em andamento` + `assumir`, só com seleção); `LinhaDePassos.tsx` virou `TrilhaDeFases.tsx` — a fileira de dezesseis teclas saiu, entrou a trilha de pontos (`.ilha-trilha-*`, `ilha.css`), um ponto só para cada etapa/fase que existe (`S`, `P`, `1…N`, sem casa vazia), com o ponto PLANO clicável continuando a abrir o `PLAN.md` como antes (G.13 §9). `etapas.ts` ganhou `estadoDaEtapa`/`estadoDoPonto` ao lado de `classeDaEtapa` (que a Vitrine e a mesa continuam usando, intocadas nesta rodada). CSS legado removido: `.ilha-fase*` e `.ilha-espelho-aba*` (achado #63). `DESIGN.md` "Card de Atividades" e "Trilha de Fases" (ex-"Fileira de Passos") reescritos; a frase da Overview sobre a bateria eletrônica de dezesseis teclas, ajustada. Recolhido mede 36px por linha de atividade (igual à régua de antes, ~34–36px); expandido acrescenta ~24px de título de prosa + ~36px de trilha (linha de pontos + nomes) — abaixo do orçamento de ~64px da trilha sozinha porque não há mais fileira de 44px fixos para caber. Medido por CSS declarado, não por captura de régua física — ver o roteiro de teste do Jean para a confirmação visual.

## 4. Fora desta rodada
- Tema claro (não existe por decisão, DESIGN.md).
- Mudar o fio de 2px.
- Reorganizar a dock lateral ou a coluna esquerda (a linha do tempo da EXECUÇÃO tem plano próprio).

## 5. Roteiro de teste

As três ondas num roteiro só — vale para o app de verdade (`npm run dev`, ou o build instalado), não a captura headless. Onde faz diferença, "esperar" é o que a tela deve mostrar; se não bater, é achado novo, não confirmação.

### Onda 1 — cursor, contraste, aba ativa

1. Passe o mouse por qualquer chave (Enviar, interromper, ícones do cabeçalho, linha de uma conversa na dock) — **esperar:** mãozinha (`cursor: pointer`) em tudo que é clicável; um controle desabilitado (ex.: a aba de documento já ativa) mostra a seta normal.
2. Abra uma conversa antiga pela dock (ícone "conversas") e clique em outra aba já aberta no cabeçalho — **esperar:** a aba clicada ganha fundo mais claro e um filete ciano de 2px na base; o texto fica branco (não cinza) só nela.
3. Olhe o placeholder do campo ("fale, ou escreva aqui"), o pin de uma resposta (modelo/ferramenta/duração) e o selo "✗ negado" de um pedido negado — **esperar:** dá para ler os três sem esforçar a vista (nenhum cinza apagado sumindo no fundo escuro).

### Onda 2 — redimensionar e arrastar

4. Com o palco aberto e uma atividade selecionada, arraste a borda direita da coluna esquerda (cabine + espelho) — **esperar:** a coluna alarga/encolhe ao vivo, o chat cede espaço; duplo clique na borda volta ao tamanho padrão.
5. Arraste a borda esquerda do trilho (quando há uma pendência) e a borda entre cabine e espelho (altura) — mesma régua: arrasta ao vivo, duplo clique reseta.
6. Abra a dock do chat (qualquer aba) e arraste a borda esquerda dela — **esperar:** a dock alarga até no máximo ~70% da largura do card; feche e reabra o app — o tamanho que você deixou continua.
7. Na lista de conversas (dock), arraste uma conversa por cima de um grupo diferente e solte — **esperar:** o cabeçalho do grupo acende em ciano enquanto você arrasta por cima; ao soltar, a conversa muda de grupo. Soltar no PRÓPRIO grupo não faz nada; Esc no meio do arrasto cancela sem mudar nada.

### Onda 3 — FASES (trilha) e CONFIGURAÇÃO

8. Com uma atividade rodando fase, olhe o card FASES recolhido (a lista) e depois clique na linha dela — **esperar:** recolhido é uma linha fina por atividade, sem tecla nem número; expandido mostra uma trilha de pontos (um por etapa que existe de verdade, sem casa vazia/apagada) — o em curso pulsa dourado, os concluídos ficam verdes.
9. Olhe o cabeçalho do chat, ao lado do wordmark MIKOSHI (com o palco aberto) — **esperar:** uma faixa de uma linha só, com um LED, "há mm:ss", uma frase (a fase em curso, se houver, ou o status dela) e, se houver, `ferramenta · modelo · esforço`. Passe o mouse por cima da frase se ela estiver cortada — **esperar:** o texto inteiro aparece no balão do `title`.
10. No cabeçalho, ache os ícones "falar" (microfone) e "fechar" (✕), ao lado dos que já existiam (nova conversa, conversas, avisos, engrenagem, vps, terminal) — **esperar:** clicar em "falar" começa a gravar (o ícone fica ciano enquanto grava, igual ao Ctrl+Espaço); "fechar" fecha o palco, igual ao Esc.
11. Clique na engrenagem do cabeçalho — **esperar:** abre a aba **CONFIGURAÇÃO** (não mais "O AGORA") na dock, com quatro seções serigrafadas: ESCUTA, MICROFONE, SISTEMA, CONVERSA.
    - **ESCUTA:** clique em "ouvindo (escuta contínua)" — **esperar:** a chave acende (LED verde, fundo preenchido) e ela passa a reconhecer "Mikoshi" sem precisar de Ctrl+Espaço; clique de novo para desligar. Clique em "voz" — **esperar:** ela some de falar em voz alta até você clicar de novo (o rótulo muda para "voz (muda)"). Leia o texto abaixo dos dois — **esperar:** menciona Ctrl+Espaço como o atalho de segurar-para-falar (não é uma chave, é só a explicação).
    - **MICROFONE:** confira a lista de dispositivos, o medidor de nível (fale perto do mic — a barra tem que se mexer) e o checkbox de processamento do Chromium — **esperar:** clicar num dispositivo troca o microfone ativo (LED marca o escolhido); tudo com a mesma cor/fonte do resto do app (nada de cinza/ciano cru do navegador).
    - **SISTEMA:** "iniciar com o Windows" e "ela percebe o PC" — **esperar:** os dois continuam exatamente como no antigo painel Ajustes (que não existe mais como painel à parte).
    - **CONVERSA:** troque o seletor "modelo" para "sonnet" (ou outro) — **esperar:** a próxima mensagem que você mandar já responde com aquele modelo fixo (o pin da resposta mostra o nome); volte para "automático" e o roteador escolhe de novo por conta própria. Marque/desmarque "responder antes de eu terminar de falar" e "confirmações curtas enquanto eu falo" — **esperar:** efeito imediato, sem precisar mandar mensagem nenhuma (vale só por voz — não dá para notar em texto puro).
    - Se você tiver `MIKOSHI_MODEL` (ou as outras duas env vars) definida no ambiente antes de abrir o app — **esperar:** o campo correspondente aparece cinza/desabilitado, com um `title` explicando que a variável de ambiente está mandando.
12. Feche a aba CONFIGURAÇÃO (clique de novo na engrenagem) — **esperar:** a dock recolhe; reabrir o palco do zero não perde nada do que você configurou (persistido em disco, não só na sessão).

## 6. Verificação seca (para referência, não substitui o roteiro acima)

`npm run test:preferencias` (novo), `test:contraste`, `test:tamanhos-palco`, `test:linha-do-tempo`, `test:gate-do-plano`, `test:conversas`, `npm run typecheck`, `npx eslint` nos arquivos tocados, `npx electron-vite build` — todos verdes antes de pedir este roteiro ao Jean.

## 7. §7 — OOM do renderer (2026-09-11)

**Uso diário passa a ser `npm run iniciar`** (build da ponte + build de produção fresco + `electron-vite preview --skipBuild`, sem typecheck — isso é régua de commit, não de abrir o app; o mesmo `electron ./out/main/index.js` de sempre — `scripts/iniciar-mikoshi.vbs` já foi trocado para isto). `npm run dev` continua existindo, só para quando o Jean está vendo o código mudar ao vivo comigo. Decisão dele, no meio desta rodada: "essas medições de performance precisam rodar/existir apenas na VPS com as tarefas da Arquiteta; aqui no Windows precisa ser o mais leve possível."

### 7.1 O incidente

`~/Mikoshi/logs/2026-09-11.jsonl`: `palco-desempenho` mostra o renderer com 978 MB às 15:24, 8751 MB às 15:36, 12834 MB às 15:47 (palco aberto desde 15:24, reaberto 15:46:58 e nunca "desfocado" depois). Às 16:16:07 `console-erro-js`: "Uncaught DataCloneError: Failed to execute 'measure' on 'Performance': Data cannot be cloned, out of memory" e "Uncaught Error: Should not already be working."; às 16:16:21 `console-processo-morreu` `{reason:"oom", exitCode:-536870904}`. Entre 16:06 e 16:16 não houve ação do Jean — só o app parado com o palco aberto.

### 7.2 Diagnóstico (confirmado, com duas correções)

**Confirmado:** o `react-dom` de DESENVOLVIMENTO (19.2.8 nesta rodada — a versão exata muda com o tempo, mas o mecanismo é o mesmo; `node_modules/react-dom/cjs/react-dom-client.development.js`) chama `performance.mark`/`performance.measure` a cada render, atrás de `supportsUserTiming` — 17 chamadas no bundle, contadas com `grep -c "performance.measure\|performance.mark"` num bundle isolado (§7.4, prova A). O Chromium não tem teto para quantas entradas ficam na memória — só saem com `performance.clearMarks`/`clearMeasures`. `useRelogioDeFase` era chamado direto em `Ilha.tsx`/`Mesa.tsx` com um `setInterval` de 1s formatando "mm:ss"; como o resultado (`faixaAoVivo`) descia por prop para `App`, **o app inteiro re-renderizava a cada segundo** — o chat, a lista de atividades, tudo — multiplicando os renders por render-dom-dev sem teto nenhum.

**Duas correções ao que a investigação original assumiu** (marcadas "confira" — conferidas contra o código de verdade, não contra a suposição):

1. **O amostrador `palco-desempenho` NÃO era um `setInterval` de 5s** — era um `setTimeout` de 5s DISPARADO A CADA `'janela:focar-chat'` (index.ts, antiga `agendarMedicaoPalco`), cancelado em `'janela:desfocar-chat'`. Com o palco aberto continuamente (sem nenhum `desfocar-chat` no meio), a auditoria só ganhava UMA amostra por abertura — é por isso que o log tinha só três pontos (15:24/15:36/15:47) em vez de uma curva densa, e por isso ninguém viu o crescimento chegando antes das 16:16. (A causa das três amostras em ~23 minutos com o palco supostamente aberto o tempo todo não foi totalmente reconstituída — possivelmente `focar-chat` recebeu mais de uma chamada por algum caminho de hover/reentrada; não muda o diagnóstico nem a correção.)
2. **`emitToRenderer({kind:'panico'})` NÃO fechava o palco** — `App.tsx` só zerava `busy`/`activity` e postava a nota "pânico — tudo interrompido"; `Ilha.tsx` não tinha (e nunca teve) um case para `'panico'` no assinante de `abrir-chat`. Isto importa porque a correção do item 2 (`soltarJanela`) solta a janela no nível do SISTEMA OPERACIONAL (ignora mouse, tira foco) — sem o palco fechar também no nível do REACT (`modo` voltar a `'repouso'`), a próxima vez que o mouse entrasse na zona não reabriria a interatividade (o `useEffect` que reenvia `'janela:hover'`/`'janela:focar-chat'` só dispara quando `modo` MUDA, e ele já estava em `'palco'`) — a janela ficaria visualmente aberta e travada ao mesmo tempo, um segundo jeito (menor, mas real) de repetir o incidente. Corrigido: `Ilha.tsx` ganhou um case `'panico'` que fecha o palco de verdade (`useEffect` de `transporteIpc.onEvent`, perto de `'abrir-chat'`).

### 7.3 A correção

**1. Estancar o vazamento (renderer).**

- **1a — o zelador** (`src/renderer/src/observabilidade/zeladorUserTiming.ts`, chamado em `main.tsx` e `mesa/main.tsx`): um `setInterval` de 5s que limpa `performance.mark`/`measure` SE houver alguma coisa a limpar. Deliberadamente mínimo, por decisão do Jean — sem avisos periódicos, sem limiar de "acumulou demais": em produção (o uso diário, ver acima) é sempre um no-op, porque o react-dom de produção nunca escreve nada aqui; em dev é a rede de segurança. `useZeladorMemoriaAlta` (mesmo arquivo, chamado em `Ilha.tsx`/`Mesa.tsx`) escuta o evento `memoria-alta` do main (item 3) e limpa na hora, sem esperar o próprio ciclo de 5s.
- **1b — a faixa "ao vivo" ganhou relógio próprio.** `useRelogioDeFase.ts` não tem mais `setInterval`/`setState` de tick nenhum — devolve só `{ inicio, correndo }` (quando a contagem começou, se está correndo), sem formatar nada. Quem soma o "há mm:ss" é `components/FaixaAoVivo.tsx`, um componente NOVO com o PRÓPRIO `useState`+`setInterval` de 1s, isolado pela fronteira de re-render do React — `App`/`Ilha`/`Mesa` nunca mais re-renderizam por causa do segundo que passou (prova em 7.4, item D — delta de renders = 0 em 5s com o relógio correndo). `faixaAoVivo.ts#montarFaixaAoVivo` passou a receber o `RelogioFase` inteiro (não mais uma string `tempo` já formatada); `Ilha.tsx`/`Mesa.tsx` calculam o objeto com `useMemo`, nas deps só os campos que a fórmula de fato lê (`vitrine.atividade`/`ferramenta`/`modelo`/`esforco`, `status.rotulo`/`cor`, `relogio.inicio`/`correndo`) — nunca os objetos `vitrine`/`status` inteiros (que são novos a cada render dos próprios hooks), senão `App` receberia uma prop de identidade nova em todo render da Ilha por qualquer motivo, mesmo sem nada ter mudado de verdade.
- **1c — outros acumuladores, conferidos:**
  - **`useTrabalho.ts` (o espelho): ACUMULAVA sem teto** — `case 'trabalho': setItens((prev) => [...prev, evt.item])` empilhava para sempre enquanto uma sessão remota ficasse rodando com o espelho aberto. Corrigido: teto `ITENS_TRABALHO_MAX = 500`, mesmo espírito de `ITENS_MAX` (App.tsx) e `AVISOS_MAX` (useVitrine.ts).
  - **`useCabineMiniatura.ts` (a miniatura da cabine): estava certo** — `setQuadro({...})` SUBSTITUI o quadro anterior a cada evento `cabine-miniatura`, nunca concatena.
  - **`useLinhaDoTempo.ts` (a lista `linha-do-tempo`): estava certo** — `setEventos(evt.eventos)` recebe a lista JÁ mesclada e completa do main (debounce de 300ms, `linhaDoTempo.ts#mesclar` no main), e TROCA o estado inteiro — não concatena.

**2. Nunca mais travar o PC (main).** `src/main/zeladorMemoria.ts` (novo, sem `import` de `electron` — bundlável e testável a seco, `scripts/testar-zelador-memoria.mjs`) tem a lógica pura: `decidirPorMemoria(memoriaMB)` (`'nada' | 'avisar' | 'soltar'`) e `acaoDeSoltar(motivo)` (quem recarrega). `src/main/index.ts` ganhou `soltarJanela(motivo)`: `setIgnoreMouseEvents(true, {forward:true})`, `setFocusable(false)`, `blur()`, zera `ultimoHoverJanela`, para o vigia (`pararAmostragemPalco`), grava `auditoria.write('janela-solta', {motivo})` e, quando `acaoDeSoltar(motivo).recarregar` (render-process-gone / atalho / memória), recarrega 500ms depois com `renderer-recarregado` no log.

- `mainWindow.webContents.on('render-process-gone', ...)` e `on('unresponsive', ...)` (novo — não existia) chamam `soltarJanela` com o motivo certo; `on('responsive', ...)` (novo) só loga a recuperação. Para `'unresponsive'` (o renderer não morreu, pode voltar sozinho), `soltarJanela` também manda `{kind:'panico'}` — é o que fecha o palco no lado do React quando ele voltar a responder (ver 7.2, correção 2).
- Ctrl+Alt+P (pânico) chama `soltarJanela('panico')` ANTES do resto — funciona mesmo com o renderer morto, porque vive só no main. Continua mandando `{kind:'panico'}` para o renderer (se vivo) como antes.
- Ctrl+Alt+Shift+M ("me solta", NOVO) — `soltarJanela('atalho')`, que sempre recarrega. Loga se o registro do atalho falhar, mesmo padrão do pânico.

**3. Vigiar a memória (main) — a ÚNICA medição de desempenho que fica no Windows do Jean** (decisão dele, ver o topo desta §7). O amostrador antigo (`agendarMedicaoPalco`) era um `setTimeout` único por abertura (ver 7.2); virou `iniciarAmostragemPalco`/`pararAmostragemPalco`/`medirPalco` (index.ts): um `setInterval` de 30s ENQUANTO o palco está aberto (`'janela:focar-chat'`/`'janela:desfocar-chat'`). Os LIMIARES são checados em toda amostra (uma janela que passou de 6 GB não espera o log); a LINHA `palco-desempenho` no arquivo só é escrita a cada 4 amostras (2 minutos, não 30s — o Jean só precisa da curva ao longo do tempo). `MEMORIA_AVISO_MB = 2500`: `emitToRenderer({kind:'memoria-alta', memoriaMB})` (o zelador do renderer limpa na hora). `MEMORIA_SOLTAR_MB = 6000` (o incidente chegou a 12 834 — a régua fica bem abaixo, com folga para agir antes): `soltarJanela('memoria')` + recarrega. `memoria-alta` é um contrato aditivo novo em `src/shared/types.ts`.

`app.getAppMetrics()` varre todos os processos do Electron — poucos nesta app (raramente mais que 4-5), e a 30s o custo é irrelevante; considerei trocar por `process.getProcessMemoryInfo()` chamado DENTRO do renderer (via um canal IPC novo), mas isso trocaria uma leitura síncrona já barata por uma ida e volta nova, sem ganho que justifique a complexidade — mantido `getAppMetrics()`. `cpuPct` continua no log: vem do MESMO objeto que a memória (`proc.cpu`), sem custo extra.

**Outras medições de desempenho no renderer/main, revisadas:**
- `src/main/hud.ts#registrarMetricas` — existe no arquivo, mas o `HudService` nunca é instanciado (`// [orb hiberna — 7.8.2] hud.criar()`, comentado desde o G.7.8.2). Não roda. Nada a fazer.
- `src/main/overlaySpike.ts#registrarMetricas`/`performance.now()` — só ativa com `MIKOSHI_SPIKE_OVERLAY=1` (nunca setada em uso normal); o próprio arquivo se descreve como "Spike descartável da 7.7.1... nunca entra sozinho". Não roda em uso normal. Deixado como está — mexer em código de spike é fora do escopo desta correção.
- `src/main/miniaturaCabine.ts#registrarCusto` (`miniatura-custo`) — telemetria de um recurso DIFERENTE (tamanho/tempo do JPEG da cabine), não do loop de render; fica — mede uma feature separada, não duplica o vigia.
- `performance.now()` em `audio/reprodutor.ts`, `audio/gravador.ts`, `hud/Hud.tsx` — uso FUNCIONAL (janelas de guarda contra eco, cadência do laço de desenho do orb), não telemetria periódica logada; a duração do turno no pin da resposta é a mesma categoria — informação de uso, não instrumentação de desempenho. Ficam.
- O orb (`hud/Hud.tsx`, `hud/main.tsx`) nem entra no build: `hud.html`/`hud` saíram das entradas do Vite (`electron.vite.config.ts`, comentado desde 7.8.2) — o arquivo existe, mas não é compilado.

### 7.4 A prova (captura headless — sem tocar o app do Jean)

Todas as medições rodaram num Electron SEPARADO (`node_modules/electron/dist/electron.exe`, `userData` próprio), nunca no app do Jean.

**A — o mecanismo, confirmado.** Um componente isolado (`dist-teste/ticker.jsx`, descartável — um `<div>` com uma lista de 20 itens, re-renderizando a cada 1s, exatamente o padrão que `Ilha.tsx`/`Mesa.tsx` tinham ANTES da correção) bundlado com o react-dom de DESENVOLVIMENTO via esbuild `--define NODE_ENV=development` (sem depender de `npm run dev`/servidor nenhum — `dist-teste/bundlar-ticker.mjs`): **17 ocorrências** de `performance.measure`/`performance.mark` no bundle (bate com a investigação original). Medido 30s com `scripts/captura/medir-vazamento-dev.cjs`:

| | measures em t=0s | measures em t=30s |
|---|---|---|
| **sem o zelador** (`--zelador-desligado` equivalente) | 3 | **24** — cresce sem teto |
| **com o zelador** (limpeza a cada 5s) | 2 | **2** — plano |

**B — produção, limpa.** `grep -c "performance\.measure\|performance\.mark" out/renderer/assets/*.js` no bundle de produção (`npm run iniciar`/`electron-vite build`) → **0** ocorrências (o react-dom de produção nunca chama isto). Medido 30s com o palco aberto e uma fase em curso forçada (`scripts/captura/medir-memoria.cjs`, cena `trabalho`):

| | measures | heap usado |
|---|---|---|
| **t=0s** | 0 | 8 MB |
| **t=30s** | 0 | 7 MB |

**C — consumo de verdade, em produção** (`scripts/captura/medir-memoria.cjs`, mesma cena):

| | heap usado |
|---|---|
| **repouso** (fio de 2px, palco fechado, 30s) | 7 → 6 MB |
| **palco aberto 5 min** (fase em curso forçada, relógio correndo) | 8 → 8 MB, plano — nenhum crescimento nos 300s |

**D — o contador de renders (item 1b), instrumento temporário.** Uma linha em `App.tsx` incrementando `window.__mikoshiAppRenders` a cada render (removida depois desta prova — nunca ficou no código final). Com o relógio de fase correndo, 5s de espera: **81 → 81 renders (delta = 0)**. Antes da correção, o mesmo período forçaria ~5 renders de `App` só pelo tick do relógio (um por segundo) — a prova confirma que o tick não força mais NENHUM render de `App`/`Ilha`/`Mesa`.

**E — a recuperação da janela (item 2), sem tocar o app do Jean.** `scripts/captura/provar-recuperacao.cjs`: uma janela nas MESMAS condições do incidente (transparent + frame:false + alwaysOnTop + focusable), `webContents.forcefullyCrashRenderer()` com o "palco aberto" (focável, recebendo mouse). Log da captura:

```
[log] console-processo-morreu {"reason":"crashed"}
[log] janela-solta {"motivo":"render-process-gone"}
[log] renderer-recarregado {"motivo":"render-process-gone"}
[log] renderer-vivo-de-novo {...}
--- focusable depois de soltar = false (esperado: false) ---
--- o renderer recarregado responde a JS = true ---
RESULTADO prova-recuperacao ok=true
```

`soltarJanela` usa a MESMA `acaoDeSoltar` de `src/main/zeladorMemoria.ts` (bundlada, não reescrita à mão) — a prova roda a lógica de verdade, não uma cópia. Depois do reload, simular o mouse voltando à zona (`setFocusable(true)`) devolve a janela ao estado interativo — o mesmo caminho que `'janela:hover'` usa no app de verdade.

**Suítes secas:** `npm run test:zelador-memoria` (novo, 18 verificações — os limiares e quem recarrega), `test:contraste` (25/25), `test:tamanhos-palco`, `test:linha-do-tempo`, `test:preferencias` — todos verdes. `npm run typecheck` — 0 erros. `npx eslint` nos arquivos tocados — 0 erros NOVOS (2 erros `react-hooks/refs` pré-existentes em `Mesa.tsx:390/399`, fora do que esta rodada tocou; os milhares de avisos "Delete `␍`" são CRLF pré-existente em vários arquivos do repositório nesta máquina — `core.autocrlf=true`, documentado no próprio `.gitattributes` — não introduzido por esta rodada). `npx electron-vite build` — verde, 0 `performance.measure`/`mark` no bundle de produção (prova B).

### 7.5 Arquivos

**Novos:** `src/main/zeladorMemoria.ts`, `src/renderer/src/observabilidade/zeladorUserTiming.ts`, `src/renderer/src/components/FaixaAoVivo.tsx`, `scripts/testar-zelador-memoria.mjs`, `scripts/captura/medir-memoria.cjs`, `scripts/captura/medir-vazamento-dev.cjs`, `scripts/captura/provar-recuperacao.cjs`.

**Tocados:** `src/main/index.ts` (soltarJanela, o vigia novo, render-process-gone/unresponsive/responsive, Ctrl+Alt+P, Ctrl+Alt+Shift+M), `src/shared/types.ts` (`memoria-alta`), `src/renderer/src/main.tsx`/`mesa/main.tsx` (zelador), `src/renderer/src/ilha/useRelogioDeFase.ts` (sem tick), `src/renderer/src/ilha/faixaAoVivo.ts` (recebe `RelogioFase`), `src/renderer/src/App.tsx` (usa `FaixaAoVivoView`), `src/renderer/src/ilha/Ilha.tsx` (useMemo, useZeladorMemoriaAlta, case `'panico'`), `src/renderer/src/mesa/Mesa.tsx` (useMemo, useZeladorMemoriaAlta), `src/renderer/src/ilha/useTrabalho.ts` (teto), `package.json` (`npm run iniciar`), `scripts/iniciar-mikoshi.vbs` (usa `npm run iniciar`).

### 7.6 Roteiro de teste do Jean (também no topo de `docs/PENDENTE-JEAN.md`)

1. Suba a Mikoshi como sempre (o atalho já usa `npm run iniciar`). Deixe o palco aberto uns 15 minutos sem fazer nada. Olhe `~/Mikoshi/logs/<hoje>.jsonl` procurando `palco-desempenho` — esperar: `memoriaMB` estável, uma linha a cada ~2 minutos.
2. Ctrl+Alt+Shift+M ("me solta") — esperar: a janela solta o mouse na hora (dá para clicar em qualquer coisa atrás dela) e o palco recarrega sozinho, voltando ao fio de 2px.

### 7.7 Regressão achada e corrigida: escuta depois do reload (2026-09-11)

`soltarJanela` (item 2 desta §7) resolveu o travamento do mouse, mas abriu um buraco novo: `webContents.reload()` nasce um renderer do zero, e boa parte do "estado de boot" da Mikoshi só é mandada ao renderer QUANDO MUDA (ex.: `voz.onStatus`, `src/main/index.ts`, só dispara em transição — na prática uma vez, em `voz-pronta` ~12s depois do boot). O renderer novo nunca recebia nada disso: `vozEstado` ficava preso no `useState` inicial `'parado'`, e o efeito de `useMikoshiRuntime.ts` (`[vozEstado, escuta]`) mantinha a escuta contínua DESLIGADA no `Gravador` mesmo com a chave da tela mostrando ligada (a preferência, lida do `localStorage`, sobrevive ao reload; o estado real do microfone, não). Log real do incidente: dois `renderer-recarregado` às 18:39, zero `fim-de-turno` nos minutos seguintes — só Ctrl+Espaço (push-to-talk, não passa pela escuta contínua) funcionava.

Corrigido nas duas pontas: **(main)** `mainWindow.webContents.on('did-finish-load', ...)` (novo, `createWindow`) reemite o estado atual sempre que um load termina — `voz-status` (getter novo `VoiceService.estadoAtual`), `voz-mudo` (evento aditivo novo — antes `mudo` só saía de rebote via `voz-silenciar`, e só ao LIGAR) e `session-init` (getter novo `AgentService.modelo`, só se já houve sessão) — e grava `auditoria.write('renderer-rehidratado', {motivo, voz})`. Ficaram de fora, de propósito: gates-do-plano/atividades/atividade-ativa/conversas/terminais/autostart/contexto-percebendo/preferências (todos já pedidos pelo próprio renderer num `useEffect` de montagem, que o `reload()` já dispara de novo sozinho ao remontar a árvore React inteira) e `percepcao` (transiente por natureza, sem "estado atual" para reenviar). **(renderer)** canal só-local novo `voz:pedir-status`/`pedirVozStatus` (cinto e suspensório, chamado no mount de `useMikoshiRuntime`) e `escutaAtiva` (o `gravador.escutando` de verdade, separado da preferência `escuta`) — `Configuracao.tsx` só marca "ouvindo" quando as duas batem, e mostra "esperando a voz…" quando a preferência está ligada mas o `Gravador` ainda não. Prova: `scripts/captura/provar-recuperacao.cjs` estendido — depois do crash+reload, confirma `renderer-rehidratado` com `voz` presente, uma vez por load (sem duplicar).
