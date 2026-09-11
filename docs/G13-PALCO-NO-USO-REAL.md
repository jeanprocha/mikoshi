# Mikoshi — G.13: o palco no uso real

> O G.11 desenhou o palco; o primeiro dia de uso mostrou onde ele atrapalha. Esta rodada corrige três bugs, enxuga o que não diz nada, põe os controles num lugar só e acrescenta o que falta para trabalhar de verdade por ali: conversas separadas e os arquivos da VPS à mão.

**Status:** implementado em 2026-09-11 nas três ondas e inspecionado em captura headless (cenas com e sem atividade); falta o teste do Jean no app (§4). Commits: `11fb4f6` (processo principal), `530fdee` (segurança), `5ac2c00` (chat e esquerda), `28266dd` (palco), `d033b61` + `dfca3d0` (conversas) e o das correções da inspeção.

O que mudou em relação ao plano, e por quê:
- **Aba VPS sem atividade.** A primeira captura mostrou que, sem sessão de trabalho, o painel da esquerda sumia inteiro — e com ele os arquivos. Agora ele fica sempre no palco; sem sessão, só com a aba VPS.
- **Segurança, achado revisando o visualizador.** Um link clicado no conteúdo navegava a própria janela da ilha (que tem o IPC da Mikoshi) para fora, e `openExternal` aceitava qualquer esquema. Agora nada navega a janela e só `http`, `https` e `mailto` saem. E o servidor de arquivos resolve o caminho real na VPS, para um link simbólico não escapar das regras.
- **Etiquetas sumidas no chat.** O rodapé das falas saía sem as ferramentas: o ref era lido dentro do updater do `setItems`, que o React roda depois — um `turno-iniciado` que chegasse antes zerava a lista. Os refs agora são lidos na chegada do evento.
- **Troca de conversa.** Em fila (clique duplo deixava um agente a mais vivo) e sem vazar a nota de "resposta interrompida" para a outra conversa.
- **Vitrine.** Mostra as etapas SPEC e plano e o rótulo humano, com a mesma régua da fileira (`ilha/etapas.ts`).

## 1. A lista do Jean, com o diagnóstico

| # | O que ele disse | O que o log e o código mostram | Onda |
|---|---|---|---|
| 1 | "Abrir Mikoshi" na vitrine não funciona a partir da segunda vez | Entre 23:39 e 23:41 a vitrine abriu e fechou seis vezes sem chegar ao palco. Ao fechar o palco, `desfocarChat` faz `blur()` + `setFocusable(false)`; a janela nasceu `focusable: false` e a primeira abertura acontece antes desse primeiro "desfocar". No Windows, alternar `focusable` numa janela transparente com clique-através costuma desligar o repasse do mouse. | 1 (A, B) |
| 2 | Card AVISOS mostra mensagens que não fazem sentido | O Trilho empilha todo evento `nota`: "Deixa eu confirmar." (reconhecimento falado), "🧹 nova conversa", "⏹ ok", "🧠 anotei", "🔄 retomando". Nota é recado do chat, não aviso. | 1 (A, B) |
| 3 | Barra de contexto no card "modelo" não diz nada | É a régua de tokens da sessão (G.11). Instrumentação, não decisão. | 1 (B) |
| 4 | Centralizar em O AGORA: ouvindo, falando, dispositivo, nova conversa, fechar | Hoje esses controles moram no cabeçalho do chat (`BarraVoz`) e em Ajustes. | 1 (B) + 2 (C) |
| 5 | Chat: balões com dia e hora embaixo; tags de ferramentas e ações nas falas dela; tirar a coluna da esquerda | A coluna de 132px (turno, modelo, ferramentas, duração) é o "pin" do G.11. | 2 (C) |
| 6 | Card de fases só quando houver atividade acompanhada | Sem atividade, a fileira de 16 teclas apagadas ocupa o topo o dia inteiro. | 1 (B) |
| 7 | Lista de conversas com grupos e abas, como o app do Claude Code | Hoje há uma sessão só (`AgentService`, `resumeSessionId`); o histórico da tela vive em memória no `App.tsx`. Viável: cada conversa guarda o `sessionId` do SDK e o próprio histórico; trocar de aba retoma a sessão. | 3 (E) |
| 8 | Aba EXECUÇÃO: CSS e feedback que diga algo para ele | Das 210 linhas da sessão, 120 eram chamada de ferramenta e 56 saída crua; só 33 eram texto dela. | 2 (D) |
| 9 | Aba VPS para navegar pelos arquivos e abrir num visualizador | Não existe listagem remota hoje. Viável só-leitura por SSH (mesmo caminho do G.12), com visualizador de markdown e código. | 1 (A) + 2 (D) |
| 10 | Arquiteta apresentou o plano na EXECUÇÃO; DOCUMENTO vazio, deveria ter SPEC e plano | A aba lê só o `historico.md` da PRIMEIRA pasta `~/atividades/dkt-*` em ordem alfabética. No planejamento ele não existe (`tamanho=0` duas vezes no log), e com várias pastas vivas pode pegar a errada. SPEC e plano estão em `SPEC.md` e `PLAN.md`. | 1 (A) + 2 (D) |
| 11 | Com a atividade no gate do plano, as fases estão todas cinza | Não é dado errado: o ciclo é `spec → aguardando-ok → executando`, e no `aguardando-ok` nenhuma fase começou. A fileira só sabe desenhar fases, não as etapas antes delas. | 1 (B) |

## 2. As peças

### Onda 1 — processo principal (A) e palco (B), em paralelo

**A — contratos e processo principal**
- **Evento `aviso`** `{ kind: 'aviso'; tipo: 'lembrete' | 'arquiteta' | 'vigia' | 'erro'; texto; apelido?; em }`, emitido só onde importa: lembrete disparado, Arquiteta perguntou (gate do plano, pergunta), Arquiteta avisou (concluída, cancelada, parada, conflito), vigia, erro de turno e falhas que ele precisa ver (assumir, atalho de pânico). As `nota` continuam indo para o chat.
- **Documentos da atividade viva:** `atividade:pedir-doc` acha a viva do mesmo jeito que o G.12 (`interpretarHistoricoBruto`) e lê `SPEC.md`, `PLAN.md` e `historico.md` numa ida SSH; o evento `atividade-doc` ganha `slug` e `partes`.
- **Abrir:** depois de `setFocusable(false)`, reativa `setIgnoreMouseEvents(true, { forward: true })`; migalhas no log para separar "o clique não chegou" de "o mouse saiu da zona".
- **Arquivos da VPS (servidor):** canais só-locais `vps:listar` e `vps:ler` (nunca pela mesa na web), eventos `vps-listagem` e `vps-arquivo`. Só leitura, sob `/home/jean`, sem `..`, caminho entre aspas no shell; bloqueia `.ssh`, `.gnupg`, chaves e arquivos de token; teto de tamanho e detecção de binário.

**B — o palco**
- **Fases:** o card só aparece com atividade acompanhada (nem concluída, nem cancelada, nem só registrada). Antes das fases, as etapas **SPEC** e **plano**; no `aguardando-ok`, a tecla do plano acesa com "esperando o seu ok".
- **O AGORA vira a central:** estado e há quanto tempo, instrução da fase, ferramenta e modelo, e as chaves — ouvindo, voz (muda/ligada), falar, dispositivo (abre ajustes), nova conversa, fechar. O card da régua sai.
- **AVISOS:** só eventos `aviso`, com LED pelo tipo, projeto e hora.
- **Abrir:** o botão da vitrine responde no pressionar, com migalha no log.

### Onda 2 — chat (C) e painel da esquerda (D)
- **C — chat:** cabeçalho sem os controles de voz (foram para O AGORA); balão do Jean com dia e hora embaixo; fala dela com rodapé de dia e hora, modelo e etiquetas das ferramentas e ações com nome legível; sai a coluna da esquerda.
- **D — esquerda:** EXECUÇÃO legível (o texto da Arquiteta e do executor em destaque; ferramentas agrupadas numa linha só, com nome humano; saídas recolhidas, abrem no clique; o que é telemetria interna não aparece); DOCUMENTO com SPEC, plano e histórico em seções; aba **VPS** com árvore de pastas e visualizador (markdown renderizado, código em mono).

### Onda 3 — conversas (E)
Em cima do cadastro de sessões que o próprio Agent SDK já mantém (0.3.238), sem armazenamento paralelo:
- **Lista:** `listSessions({ dir: workspaceDir })` devolve, por sessão, `summary` (título automático), `customTitle` (o que ele renomear), `tag`, `firstPrompt`, `createdAt` e `lastModified`.
- **Grupos:** a `tag` da sessão é o grupo (`tagSession`), uma por conversa — o mesmo modelo do Claude Code. Renomear é `renameSession`; apagar, `deleteSession`.
- **Histórico ao trocar de aba:** `getSessionMessages(sessionId, { dir })`, convertido nos itens do chat — tirando o que é instrução para ela e não fala dele (`[voz]`, `[urgente]`, os turnos sintéticos `[arquiteta:…]` viram aviso, e a linha de contexto injetada por turno).
- **Trocar de conversa:** o mesmo caminho da "nova conversa" (`agent.destruir()` + `criarAgente(sessionId)` + `estadoSessao.salvar`), cortando fala e turno em andamento antes.
- **Abas no topo do chat** para as conversas abertas nesta sessão do app; a **lista com grupos** abre num painel lateral do próprio chat.
- Uma conversa ativa por vez: a voz sempre vai para a aba aberta.
- **Pegadinha medida (2026-09-11):** no Windows, `listSessions` e `getSessionMessages` só acham as sessões com o `dir` em barras normais (`C:/Users/pierr/Mikoshi/workspace`). Com barra invertida os dois voltam vazios, sem erro. Com barra normal, `listSessions` trouxe a sessão de hoje com título ("Tá me ouvindo") e `getSessionMessages` as mensagens reais, com os marcadores `[voz]` que a conversão precisa tirar.

## 3. Decisões tomadas sem o Jean (dá para mudar)
- **Uma conversa ativa por vez.** Conversas em paralelo rodando sozinhas ficam de fora.
- **Grupos são rótulos que ele cria** (arrasta ou escolhe no menu da conversa), como no Claude Code.
- **Arquivos da VPS: só leitura, só pelo app no PC.** Nada de edição, nada pela mesa na web; `.ssh`, chaves e tokens nunca aparecem. O `.env` dos projetos aparece — é config dele, na tela dele.
- **O que é aviso:** lembrete, Arquiteta, vigia e erro. O resto continua como recado discreto no chat.

## 4. Roteiro de teste (depois das três ondas)
1. Abrir e fechar o palco pela vitrine cinco vezes seguidas → abre todas.
2. Sem atividade: nenhum card de fases no topo. Com atividade no gate do plano: SPEC acesa, plano "esperando o seu ok".
3. AVISOS: pedir um lembrete para daqui a 1 minuto → aparece lá. Dizer "nova conversa" → não aparece.
4. O AGORA: desligar e ligar a escuta, calar a voz, trocar o microfone, nova conversa e fechar, tudo dali.
5. Chat: toda mensagem com dia e hora; as dela com as ferramentas que usou.
6. Esquerda: DOCUMENTO com SPEC e plano de uma atividade em planejamento; EXECUÇÃO sem saída crua aberta; aba VPS navegando `~/projetos/dkt` e abrindo um `.md`.
7. Conversas: criar duas, pôr num grupo, alternar pelas abas; cada uma mantém o próprio histórico depois de reabrir o app.

## 5. Depois da primeira rodada: a dock lateral do chat (2026-09-11)

O Jean, sobre o palco já construído:

> "Os cards O AGORA e AVISOS viram botões dentro do card Mikoshi, ao lado do conversas. O aviso é um sino, com os números de quantos avisos não lidos, e um de configuração, que daí é O AGORA. Os 2 abrem lateralmente dentro do card Mikoshi mesmo, na direita, como se fosse uma DOCK lateral. O conversas, mesma coisa — não precisa ser uma tela que cobre tudo. […] A DOCK é padrão fechada, qualquer botão é uma aba dessa DOCK, igual o da esquerda. […] Se não tem nenhuma selecionada, ela se fecha/se recolhe."

**O desenho:**
- Três ícones no cabeçalho do chat, à direita das abas de conversa: **conversas**, **avisos** (sino com o número de não lidos) e **O AGORA** (engrenagem).
- Cada ícone é uma aba de uma dock à direita, dentro do card: fechada por padrão; clicar abre a aba; clicar de novo na aba ativa recolhe a dock. Nada cobre a conversa — a coluna das mensagens encolhe ao lado.
- A lista de conversas deixa de abrir por cima do chat e passa a morar na aba **conversas**.
- **Não lido** é o aviso que chegou depois da última vez que a aba de avisos foi aberta.

**Decisão tomada sem o Jean (dá para mudar):** com O AGORA e AVISOS no chat, a coluna da direita do palco fica só com **PENDÊNCIAS**, e ela só aparece quando há algo esperando o ok dele; no resto do tempo o chat ocupa a largura. Na mesa (web), só o ícone de conversas aparece, porque O AGORA e os avisos dependem do app no PC.

## 6. FASES e a esquerda vinculadas a uma atividade selecionada (2026-09-11)

O Jean:

> "Elas só vão aparecer se eu tiver uma Atividade em execução e selecionada. O card FASES vai ter um comportamento a mais: ele inicia recolhido, uma lista pequena ali em cima — lista as atividades em execução, um feedback rápido de quantas atividades, projeto, status — e eu posso selecionar uma delas. Ao fazer isso aí sim o card expande e mostra as fases da atividade selecionada; a lista se mantém lá em cima. O card da esquerda só aparece caso tenha uma atividade selecionada; aí tudo o que aparece nele, EXECUÇÃO e DOCUMENTOS, é vinculado a essa atividade. Nesse card vamos remover a opção DISCOVERY — mantenha ela escondida por hora. O botão assumir vai para o card superior de FASES."

**O desenho:**
- O processo principal passa a guardar **uma atividade viva por projeto** (hoje guarda só a última anunciada) e manda a lista inteira para a tela.
- **FASES** só existe com pelo menos uma atividade em andamento. Recolhido: a contagem e uma linha por atividade (projeto, título, etapa em linguagem humana). Selecionar uma expande a fileira de fases dela, com a lista ainda no topo; clicar de novo na selecionada recolhe. **Assumir** mora aqui e vale para a selecionada.
- **A esquerda** só existe com uma atividade selecionada, e EXECUÇÃO e DOCUMENTO são dela. DISCOVERY fica escondida (o código continua lá).

**Decisões tomadas sem o Jean (dá para mudar):**
- **"Em execução"** é a atividade escrevendo a SPEC, esperando o ok do plano ou rodando fases (`spec`, `aguardando-ok`, `executando`). Registrada, concluída e cancelada não entram.
- **A aba VPS** sai da esquerda e vira a **quarta aba da dock do chat** (decisão do Jean, 2026-09-11) — os arquivos ficam à mão com ou sem atividade selecionada. Na mesa (web) ela não aparece: os canais da VPS são só do app do PC.
- Com uma atividade só em andamento, ela **não** vem selecionada sozinha: o card começa recolhido, como ele descreveu.

**Status (2026-09-11): bug do card FASES sumido no gate do plano, corrigido.** O Jean reabriu o app às 07:51 e ouviu "a arquiteta do dkt está esperando seu ok no plano", mas o card FASES não apareceu — o mapa `TrabalhoService.atividadesVivas` só era alimentado por `case 'atividade'` (uma linha do JSONL da sessão EXECUTORA), e no gate do plano só a arquiteta está rodando, não o executor. Correção: `sincronizarAtividadesVivas` (trabalho.ts) vai buscar o `atividade.json` real na VPS por SSH — no boot (`setTimeout` de 3s em index.ts), antes de `aoPerguntar`/`entregarAviso` avisarem o Jean, e sob demanda em `pedirAtividades` (teto de 30s, o card remonta várias vezes). As peças puras (`construirScriptAtividadesVivas`/`interpretarAtividadesVivas`/`escolherAtividadeViva`) moram em `atividadesVivas.ts`, ao lado da regra de quem entra/sai do mapa — provado seco (`npm run test:atividades-vivas`) e contra a VPS de verdade, só leitura: achou as três `registrada` do dkt (`fases: []`, corretamente fora do mapa) e escolheu a `aguardando-ok` ("Análise da quantidade zerada que anula a coluna Valor Prod - ICMS").

## 7. A dock do chat ganha VPS e Terminal (2026-09-11)

O Jean: "Coloca a VPS como quarta aba da dock do chat." E, logo depois: "E uma aba nova na dock do chat — terminal, onde tem opção de abrir um terminal já conectado à VPS."

**O desenho:**
- **VPS:** o navegador de arquivos sai do painel da esquerda e vira aba da dock (ícone depois de O AGORA). Fica à mão com ou sem atividade.
- **Terminal:** a aba lista opções de abertura; cada uma abre o **Windows Terminal já conectado por SSH à VPS** — na home, na pasta de cada projeto registrado, ou entrando numa sessão tmux viva da Arquiteta ou do executor. É o mesmo caminho do "assumir" (`wt.exe` + `ssh`, `TrabalhoService.assumir`).
- As duas só aparecem no app do PC; a mesa (web) não abre terminal nem lê arquivos da VPS.

**Corrigido pelo Jean (2026-09-11):** "Terminal dentro da DOCK, igual a opção AVISOS — ao abrir a dock tem duas opções internas, terminal local e terminal VPS." O lançador do Windows Terminal foi cancelado antes de entrar.

**O desenho do terminal embutido:**
- A aba **terminal** da dock tem duas opções internas: **local** (o shell do PC) e **VPS** (`ssh` para o host da VPS). Cada uma é um terminal de verdade dentro da dock, desenhado com `xterm.js`.
- O processo principal abre um pseudo-terminal por sessão com `node-pty` (ConPTY no Windows) — sem ele, o shell local não tem cursor, cores nem programas interativos — e troca bytes e tamanho com a tela pelo IPC. Só no app do PC, nunca pela mesa na web.
- Fechar a aba não mata a sessão; fechar a sessão (ou o app) mata o processo.

**Status (2026-09-11): fase A e fase B implementadas — plugado na dock, com captura headless conferida.** Fase A: `src/main/terminais.ts` (o gerenciador, com `spawn` injetável e `estadoConhecido()`), `src/main/index.ts` (IPC `terminal:*`, `CANAIS_SO_LOCAIS`, `emitSoJanela` — a saída do terminal nunca passa por `mesa?.notificar`), `src/shared/types.ts`/`src/preload/index.ts`/`src/renderer/src/transporte/transporteWs.ts` (contrato aditivo), e `src/renderer/src/ilha/terminal/{PainelTerminal.tsx,useTerminais.ts,terminal.css}` (o componente). Provado de verdade com `@lydell/node-pty@1.2.0-beta.15` + `@xterm/xterm@6.0.0` + `@xterm/addon-fit@0.11.0` rodando `ELECTRON_RUN_AS_NODE=1 node_modules/electron/dist/electron.exe scripts/provar-terminais.mjs` (local e VPS, só `echo`/`stty size`/`exit`).

Fase B: quinta aba na dock do chat (`App.tsx`, `Ilha.tsx`, `IconeTerminal` em `IconesConversas.tsx`), depois de VPS — mesmo molde de `dock.vps?`. A aba TERMINAL abre mais larga que as outras (`min(720px, 58%)` do card, medido por `ResizeObserver` em `App.tsx` — uma % pura no CSS giraria atrás do próprio `.mk-dock-lateral` que está animando de largura). Foco de teclado: nenhum código novo precisou entrar — a janela já fica focável o tempo todo que o palco está aberto (`focarChat`/`setFocusable(true)`, `Ilha.tsx`), e clicar no terminal foca a textarea escondida do xterm pelo mesmo caminho nativo do navegador que a textarea do chat já usa (sem `autoFocus` em nenhuma das duas). O único listener global de teclado do renderer (Esc, `Ilha.tsx`) ganhou a guarda `e.target.closest('.xterm')`. Copiar/colar via `term.attachCustomKeyEventHandler` (Ctrl+C com seleção copia e limpa; sem seleção vira SIGINT; Ctrl+Shift+C sempre copia; Ctrl+V, Ctrl+Shift+V e o clique direito colam por um caminho só, com o paste nativo da textarea cancelado — corrigido na revisão: deixado ao xterm, o Ctrl+V virava ^V e no bash da VPS não colava), com `navigator.clipboard` e fallback síncrono no preload (`lerAreaDeTransferencia`/`escreverAreaDeTransferencia`, `clipboard` do Electron). Canal novo `terminal:consultar` (sem payload) resincroniza o LED de cada sessão que já existiu quando `PainelTerminal` remonta (a aba fechou/reabriu, ou trocou para outra aba da dock e voltou). Capturas em `.impeccable/review/{trabalho,vazia}-dock-terminal.png`: xterm desenha o prompt colorido (ANSI), Local/VPS aparecem com o LED certo, a dock larga não aperta o chat, sem `[renderer:erro]`.

## 8. DOCUMENTO vira lista; o documento abre numa aba do chat (2026-09-11)

O Jean: "A aba Documento só lista. Ao clicar para abrir, abre dentro do card da Mikoshi, como se fosse uma conversa, uma aba nova. Ali deve aceitar todo tipo de documento — txt, md, pdf, imagem, svg, docx, enfim, os principais."

**O desenho:**
- **DOCUMENTO** (na esquerda, da atividade selecionada) passa a ser só a **lista** dos arquivos da pasta da atividade na VPS (`~/atividades/<slug>/`): `SPEC.md`, `PLAN.md` e `historico.md` primeiro, depois o resto; subpastas abrem no lugar; cada linha com ícone do tipo, nome, tamanho e data. Nada é desenhado ali dentro.
- **Clicar abre uma aba de documento** no cabeçalho do card MIKOSHI, na mesma fileira das abas de conversa: ícone do tipo, nome e `×`. A aba ativa troca a área das mensagens pelo visualizador (a dock continua ao lado); clicar numa aba de conversa volta ao chat. Abrir de novo um arquivo já aberto só foca a aba dele.
- **A aba VPS da dock** abre arquivo pelo mesmo caminho, em vez do visualizador estreito de hoje.
- **Um visualizador por tipo:**
  - Markdown: o mesmo desenho das respostas dela.
  - Texto e código (`txt`, `log`, `json` indentado, `yaml`, `xml`, `ts`, `php`, `py`, `sql`, `sh`…): mono, com rolagem. `csv` vira tabela. `html` aparece como código-fonte, nunca renderizado.
  - Imagens (`png`, `jpg`, `gif`, `webp`, `bmp`, `ico`) e `svg`: o svg entra como imagem, então script dentro dele nunca roda.
  - `pdf`: páginas desenhadas com pdf.js, sem scripts do documento.
  - `docx`: convertido em HTML (mammoth) e limpo (DOMPurify) antes de aparecer, sem carregar nada de fora.
  - O resto (`xlsx`, `zip`, binários): um cartão com nome, tamanho e "sem visualizador para este tipo ainda".
- **Tetos:** texto até 2 MB e binário até 20 MB. Acima disso, um cartão com o tamanho e "grande demais para abrir aqui".
- **Segurança:** a leitura continua pelo leitor da VPS de hoje — só dentro de `/home/jean`, caminho real resolvido, nunca `.ssh`, `.gnupg`, chaves ou tokens —, só leitura e só no app do PC.

**Decisões tomadas sem o Jean (dá para mudar):**
- A aba VPS da dock também abre arquivo numa aba do chat, para existir um visualizador só.
- `xlsx` fica fora da primeira leva: a biblioteca usual no npm tem falha conhecida ao ler planilha maliciosa.
- As abas de documento não sobrevivem a fechar o app; as de conversa continuam como estão.

**Status (2026-09-11): implementado e provado, falta o teste do Jean no app.** Achado de segurança corrigido nesta rodada: `vps:listar`/`vps:ler` (`src/main/index.ts`) emitiam por `emitToRenderer`, que também espelha para `mesa?.notificar` — mesmo com os dois canais já em `CANAIS_SO_LOCAIS` (a mesa não consegue *pedir*), a resposta calculada aqui vazava para qualquer cliente da mesa já conectado. Os três canais de documento/VPS (`vps-listagem`, `vps-arquivo`, o novo `vps-documento`) agora saem por `emitSoJanela`, a mesma guarda do terminal embutido. Novo canal só-local `vps:ler-documento` (`src/main/arquivosVps.ts#lerDocumentoVps`/`construirScriptLeituraDocumento`/`construirCorpoLeituraDocumento`/`interpretarLeituraDocumento`): `stat` antes de transferir, teto por categoria (`src/shared/documentos.ts`, texto 2 MB/binário 20 MB), todo `stat`/`base64` sobrevive a falhar sem derrubar o script (o mesmo cuidado de `e97396a`), `maxBuffer` de 32 MB. Tipos e ordenação em `src/shared/documentos.ts` (`categoriaDoDocumento`, `tetoDoDocumento`, `ordenarDocumentosDaAtividade`, `interpretarCsv`), compartilhado entre main e renderer.

Renderer: a aba DOCUMENTO da ilha virou lista (`ilha/documentos/{ListaDocumentos.tsx,useListaDocumentos.ts}`, ligada em `Espelho.tsx` por `mostrarListaDocumentos`; a mesa continua com as seções inline de sempre). Abrir um arquivo entra por um Context (`ilha/documentos/contextoDocumentos.ts`/`useAbrirDocumento.ts`) que tanto a lista quanto a aba VPS da dock (`vps/ExploradorVps.tsx`, que perdeu o visualizador estreito — `VisualizadorArquivo.tsx` removido, `vps/useVps.ts` só lista) chamam para abrir uma aba; o estado das abas mora em `Ilha.tsx` e desce para `App.tsx` como prop `documentos` (mesmo molde de `dock`), que desenha a fileira de abas (ícone por categoria, `×`, `title` com o caminho) e troca mensagens+rodapé pelo visualizador com uma ativa. O visualizador (`ilha/documentos/VisualizadorDocumento.tsx` + `visualizadores/{DocMarkdown,DocTexto,DocJson,DocCsv,DocImagem,DocSvg,DocPdf,DocDocx,DocOutro}.tsx`) despacha por categoria; `pdf`/`docx` entram por `React.lazy` (pdf.js e mammoth+DOMPurify não pesam no bundle de quem nunca abre um). CSP (`src/renderer/index.html`) ganhou `worker-src 'self' blob:` para o worker do pdf.js.

Versão presa: `pdfjs-dist@5.4.624` (não a mais nova, `6.x` — o main-thread deles já chama `Map.prototype.getOrInsertComputed`, proposta TC39 recente demais para o V8 do Electron 39.8.10; confirmado direto, `new Map().getOrInsertComputed` é `undefined` nessa versão do Electron, e a captura headless quebrava com `Uncaught (in promise) TypeError`). `mammoth@1.12.2` e `dompurify@3.4.15` na versão corrente.

Provado: `npm run test:documentos` (novo, `scripts/testar-documentos.mjs`) — categorias/teto/ícone, ordenação SPEC/PLAN/histórico, CSV (aspas/vírgula/`;`/teto de linhas), `construirScriptLeituraDocumento` recusando fora de `/home/jean`/`.ssh`/`id_*`/`..`, `interpretarLeituraDocumento` (grande demais, stat falhou, conteúdo normal) e um `sh` de verdade rodando `construirCorpoLeituraDocumento` contra arquivo real (inexistente sai 0, dentro do teto lê certo, acima do teto não manda conteúdo) — `npm run test:arquivos-vps` continua passando. Prova real só-leitura: `lerDocumentoVps` bundlado lendo `SPEC.md` (7313 bytes) e `PLAN.md` (13581 bytes) de uma atividade de verdade na VPS. Captura headless (`scripts/captura/{capturar.cjs,duble-preload.js}`, fixtures reais geradas à parte — PDF de uma página escrito à mão, docx com jszip com título/parágrafo/lista/tabela, PNG 48×48, SVG) em `trabalho-documento-{lista,md,pdf,docx,imagem,svg}.png` e `trabalho-dock-vps-documento.png` (a aba VPS abrindo pelo mesmo caminho): a lista mostra SPEC.md/PLAN.md primeiro e os quatro ricos depois, cada arquivo abre como aba nova ao lado da conversa, o pdf desenha o texto de verdade, o docx mostra título/parágrafo/lista/tabela, a imagem e o svg aparecem sobre o fundo xadrez — sem `[renderer:erro]` em nenhum passo. `npm run typecheck`, `npx eslint` (0 erros nos arquivos tocados) e `npx electron-vite build` fechando limpos.

## 9. Aprovar o plano pela tela (2026-09-11)

O Jean: "A atividade ativa está na fase de aprovar plano, precisa ter alguma maneira de eu fazer isso — ou no card superior das fases, eu clicar na fase que está piscando amarelo, e aí abre o documento com botão de aprovar, reprovar ou comentar algo. Mesma coisa na dock da direita, nos avisos. Mesma coisa quando eu abro o PLAN.md e está nessa fase." E, no mesmo dia: "No card superior, na posição que tem 'tempo do turno' e o contador, remova e coloque no lugar o botão assumir."

**Como é hoje:** o único caminho é a conversa — a Arquiteta pergunta (`aoPerguntar`, gate-plano), a Mikoshi mostra, o Jean responde por voz ou texto e o modelo chama `responder_a_arquiteta`, que deposita a resposta num arquivo na VPS (`TrabalhoService.responderArquiteta`). A Arquiteta lê o arquivo dentro de `aprovar_plano`: `aprovado === true` executa; qualquer outra coisa faz ela revisar o plano com o texto da resposta e pedir o ok de novo.

**O desenho:**
- **Um depósito só.** A tela decide pelo canal `arquiteta:decidir-plano` `{ apelido, decisao: 'aprovar' | 'reprovar', texto }`, que chama o MESMO `responderArquiteta` da ferramenta. Ao decidir pela tela, a conversa da Mikoshi recebe um turno sintético dizendo que o Jean já decidiu por ali, para ela não continuar esperando uma resposta nem chamar `responder_a_arquiteta` por cima.
- **Os gates abertos** viajam no evento `gates-do-plano` (lista inteira, um por projeto, com o resumo que a Arquiteta escreveu e o `slug` da atividade); `pedirGatesDoPlano` hidrata ao abrir o palco.
- **Três portas, um lugar:** (1) no card FASES, a tecla PLANO piscando abre o `PLAN.md` numa aba de documento; (2) na aba AVISOS, o aviso do gate ganha a chave "ver o plano", que abre a mesma aba; (3) qualquer aba de documento que seja o `PLAN.md` de uma atividade com gate aberto mostra, no rodapé, a **barra de decisão**: o resumo da Arquiteta ("o que eu decidi por conta própria"), um campo de comentário, e as chaves `aprovar` e `reprovar`. Reprovar exige o comentário (é o que ela usa para revisar); aprovar aceita o comentário como observação.
- **Depois de decidir:** a barra vira "resposta entregue — ela segue de onde parou" (ou o erro), o gate sai da lista, e a atividade some do `aguardando-ok` quando a sincronização trouxer o estado novo.
- **O card FASES:** o mostrador de tempo e o rótulo TEMPO DA FASE/DO TURNO saem do cabeçalho; no lugar deles, à direita, a chave `assumir`.

**Decisões tomadas sem o Jean (dá para mudar):**
- "Comentar" é o campo de texto da barra, não uma terceira chave: a Arquiteta fica parada até uma decisão, então um comentário sem decisão não destrava nada — ele viaja junto com aprovar ou reprovar.
- Decidir pela tela vale pela mesa (web) também, como as conversas; abrir o `PLAN.md` em aba continua só no app do PC.

## 10. Anexos na conversa (2026-09-11)

O Jean: "Na conversa principal, eu ter capacidade de anexar — então tem que ter o botão de anexar que abre a tela de busca. E eu conseguir colar na conversa um print e ele fica como anexo."

**O desenho:**
- **Duas entradas, uma fila:** o clipe ao lado do campo abre a janela de escolher arquivo (várias de uma vez); colar no campo com uma imagem na área de transferência vira anexo. Os anexos pendentes aparecem como fichas acima do campo — miniatura para imagem, ícone e nome para o resto, `×` para tirar — e saem junto com o texto no Enviar (texto vazio com anexo também envia).
- **O que o modelo recebe:** a mensagem deixa de ser só texto e vira blocos — imagem (`png`, `jpg`, `gif`, `webp`) como bloco de imagem; `pdf` como bloco de documento; texto, markdown, código, json e csv embutidos como texto com o nome do arquivo; o resto (docx, xlsx, zip…) vira só uma linha "anexo «nome» guardado em <caminho>" para ela abrir com as ferramentas se quiser.
- **Cópia em disco:** cada anexo é gravado em `~/Mikoshi/anexos/AAAA-MM-DD/<hora>-<nome seguro>`, e o caminho vai na mensagem — assim ela pode voltar ao arquivo depois, e o histórico da conversa mostra o nome.
- **Tetos:** imagem até 5 MB, PDF até 30 MB, texto até 200 KB, dez anexos por mensagem. Acima disso a ficha avisa e não envia.
- **No chat:** o balão do Jean mostra as fichas dos anexos; ao retomar uma conversa, o histórico mostra os nomes. O log guarda nome, tipo e tamanho, nunca o conteúdo.
- Vale pela mesa (web) também: colar e escolher arquivo são do navegador.
