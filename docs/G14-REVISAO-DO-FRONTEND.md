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

## 5. Roteiro de teste (preenchido ao fim)
