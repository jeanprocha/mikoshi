---
name: Mikoshi
description: A camada de sobreposição de uma assistente que mora no PC — um painel de máquina que só aparece quando é chamado.
colors:
  veu: "rgba(0, 0, 0, 0.55)"
  ciano-sinal: "#38c3f5"
  ciano-claro: "#7df0ff"
  ciano-solido: "#0e7490"
  ciano-fundo: "#0a4f5f"
  verde-feito: "#34d17b"
  laranja-espera: "#ff8130"
  laranja-fundo: "#a24d14"
  vermelho-alarme: "#ff3b3b"
  dourado-trabalho: "#f2c94c"
  vazio: "#0c0c0e"
  mostrador: "#0a0a0b"
  painel: "#1a1a1c"
  painel-borda: "#2a2a2e"
  tecla: "#232326"
  tecla-borda: "#2f2f33"
  tecla-sombra: "#141416"
  cartao: "#141416"
  campo: "#0f0f11"
  pendencia-borda: "#4a3018"
  ferro: "#3f3f46"
  cinza-ocioso: "#52525b"
  cinza-discreto: "#71717a"
  cinza-rotulo: "#a1a1aa"
  branco-serigrafia: "#e4e4e7"
  prata: "#d4d4d8"
  texto: "#f4f4f5"
  balao-fundo: "rgba(56, 195, 245, 0.14)"
  balao-borda: "rgba(56, 195, 245, 0.28)"
  balao-texto: "#e6f8ff"
typography:
  mostrador:
    fontFamily: "Share Tech Mono, monospace"
    fontSize: "22px"
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: "0.12em"
  fala:
    fontFamily: "Rajdhani, system-ui, Segoe UI, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.55
    letterSpacing: "normal"
  title:
    fontFamily: "Rajdhani, system-ui, Segoe UI, sans-serif"
    fontSize: "14px"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "normal"
  body:
    fontFamily: "Rajdhani, system-ui, Segoe UI, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "normal"
  label:
    fontFamily: "Rajdhani, system-ui, Segoe UI, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "normal"
  pin:
    fontFamily: "Share Tech Mono, monospace"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0.04em"
  chave:
    fontFamily: "Share Tech Mono, monospace"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: "0.08em"
  serigrafia:
    fontFamily: "Share Tech Mono, monospace"
    fontSize: "10px"
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: "0.14em"
rounded:
  mostrador: "3px"
  tecla: "4px"
  painel: "6px"
  balao: "12px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  calha: "14px"
  lg: "16px"
  xl: "20px"
  margem-palco: "48px"
components:
  status-line:
    backgroundColor: "{colors.ciano-sinal}"
    width: "320px"
    height: "2px"
  status-line-intensa:
    backgroundColor: "{colors.ciano-sinal}"
    width: "320px"
    height: "3px"
  painel:
    backgroundColor: "{colors.painel}"
    borderColor: "{colors.painel-borda}"
    textColor: "{colors.texto}"
    rounded: "{rounded.painel}"
    padding: "12px 14px"
  cartao:
    backgroundColor: "{colors.cartao}"
    borderColor: "{colors.painel-borda}"
    rounded: "{rounded.tecla}"
    padding: "12px 14px"
  tecla:
    backgroundColor: "{colors.tecla}"
    borderColor: "{colors.tecla-borda}"
    textColor: "{colors.ferro}"
    rounded: "{rounded.tecla}"
    height: "44px"
  tecla-ok:
    backgroundColor: "#1d2a22"
    borderColor: "#2c4a37"
    textColor: "{colors.verde-feito}"
  tecla-curso:
    backgroundColor: "#2e2913"
    borderColor: "#6b5a1c"
    textColor: "{colors.dourado-trabalho}"
  chave:
    backgroundColor: "{colors.tecla}"
    borderColor: "{colors.tecla-borda}"
    textColor: "{colors.prata}"
    typography: "{typography.chave}"
    rounded: "{rounded.tecla}"
    padding: "7px 14px"
  chave-primaria:
    backgroundColor: "{colors.laranja-espera}"
    textColor: "#1a0d04"
    typography: "{typography.chave}"
    rounded: "{rounded.tecla}"
    padding: "7px 14px"
  chave-acao:
    backgroundColor: "{colors.ciano-solido}"
    textColor: "#ffffff"
    typography: "{typography.title}"
    rounded: "{rounded.tecla}"
    padding: "10px 16px"
  chave-perigo:
    backgroundColor: "#2a1a1a"
    borderColor: "#4a2222"
    textColor: "#fca5a5"
    typography: "{typography.chave}"
    rounded: "{rounded.tecla}"
    padding: "7px 14px"
  campo:
    backgroundColor: "{colors.campo}"
    borderColor: "{colors.painel-borda}"
    textColor: "{colors.texto}"
    typography: "{typography.body}"
    rounded: "{rounded.tecla}"
    padding: "10px 14px"
  mostrador:
    backgroundColor: "{colors.mostrador}"
    borderColor: "{colors.painel-borda}"
    textColor: "{colors.vermelho-alarme}"
    typography: "{typography.mostrador}"
    rounded: "{rounded.mostrador}"
    padding: "4px 10px"
  led:
    backgroundColor: "{colors.painel-borda}"
    width: "8px"
    height: "8px"
    rounded: "9999px"
  balao:
    backgroundColor: "{colors.balao-fundo}"
    borderColor: "{colors.balao-borda}"
    textColor: "{colors.balao-texto}"
    typography: "{typography.fala}"
    rounded: "{rounded.balao}"
    padding: "9px 13px"
  serigrafia:
    textColor: "{colors.branco-serigrafia}"
    typography: "{typography.serigrafia}"
  pin:
    textColor: "{colors.cinza-rotulo}"
    typography: "{typography.pin}"
---

# Design System: Mikoshi

## Overview

**Creative North Star: "O Fio de Consciência"**

A Mikoshi não tem janela. Ela tem um fio de 2 pixels no topo da tela, rente à borda, que existe o dia inteiro por cima de tudo o que o Jean está fazendo — código, jogo, vídeo, reunião. Isso não mudou no G.11 (`docs/G11-LINHA-DE-PASSOS.md`, 2026-09-10): o fio continua o sistema visual inteiro reduzido à sua menor forma possível, e continua intocado — zero mudança de geometria ou cor. O que mudou é a matéria de que o resto é feito. Onde antes tudo era vidro escuro flutuando (raio 16, borda-gradiente ciano, pílula), agora é **painel de máquina**: carvão fosco (`#1a1a1c`), borda de 1px, serigrafia branca em Share Tech Mono caixa-alta, e o LED de 8px como único ponto de brilho da interface. É a mesma presença, escondida atrás de outro material — o rack de um instrumento, não a vitrine de uma loja.

O que organiza o palco inteiro é sempre a mesma pergunta: o Jean opera a Mikoshi de longe, por voz, e o que ele precisa ver de relance é *em que passo estamos, quanto tempo esse passo está levando, e o que está esperando a minha mão* (THESIS, G11 §0). A resposta do G.11 foi a bateria eletrônica — uma fileira de dezesseis teclas atravessando o topo inteiro do palco, com um mostrador de sete segmentos vermelho contando o tempo ao lado; a G.14 (`docs/G14-REVISAO-DO-FRONTEND.md` §3, 2026-09-11) trocou essa resposta por outra mais leve: uma **trilha de pontos**, não uma bateria — a fase de uma atividade do modo trabalho é um ponto que existe ou não existe, nunca uma tecla apagada "de convite" (ver Card de Atividades, mais abaixo). Custo e voz saem de cena: são instrumentação, não decisão, e o Jean pediu explicitamente que saíssem (2026-09-10): *"custo hoje e voz são informações que não precisam estar disponíveis assim; dá para usar melhor essa parte da tela."* A coluna que antes carregava esses chips virou o **trilho**. O uso real (G.13, `docs/G13-PALCO-NO-USO-REAL.md`, 2026-09-10/11) enxugou o palco mais uma vez: o trilho ficou só com PENDÊNCIAS, a régua de modelo/contexto saiu ("isso não me diz nada"), O AGORA e AVISOS viraram abas de uma **dock lateral dentro do card do chat**, e a fileira de fases só existe quando há atividade em andamento — dentro do **card de atividades**, que nasce recolhido numa lista e expande as fases da atividade que o Jean selecionar.

A densidade do sistema continua a mesma: quase nada é visível em repouso, e o que aparece aparece por invocação. A herança do HUD permanece — Rajdhani condensada para prosa, Share Tech Mono para dado, o ciano como cor de sinal — mas o vocabulário de forma trocou de vidro/pílula para metal/tecla: cada controle agora é uma tecla física com borda inferior de 3px que afunda ao ser pressionada, o único feedback de clique do sistema.

O anti-referência é explícito e quádruplo, e nenhum dos quatro mudou: isto não é um aplicativo de chat, não é uma janela do sistema operacional, não é ficção científica decorativa, e não tem tema claro.

**Key Characteristics:**

- Repouso é ausência: 2px de linha e nada mais em 100% da tela.
- O palco é um painel de máquina, não uma janela de vidro: carvão fosco, serigrafia, LED como único brilho.
- A fileira de passos é a única linha ininterrupta do palco — bateria eletrônica, não checklist.
- Uma cor, um significado — matiz diz o tipo de situação, pulso diz urgência, espessura diz discrição.
- Superfícies planas empilhadas por tom; sombra só para dizer "isto flutua sobre o desktop" ou "isto é luz emitida".
- A tecla que afunda (borda inferior de 3px) é o único feedback de clique — nunca sombra de elevação em botão.
- Mono é dado, condensada é prosa — nunca o contrário.
- Escuro sempre, sobre um desktop vivo que continua legível por trás.

## Colors

Uma base neutra fria quase preta, atravessada por uma família de cores de estado que só aparecem em traços finos e curtos, LEDs de 8px e teclas acesas. A saturação é rara de propósito: em repouso não há nenhuma cor forte na tela.

### Primary

- **Ciano de Sinal** (`#38c3f5`): a cor de "ela está viva e disponível". Linha em repouso com escuta contínua ligada, LED de escuta, foco do campo de texto (`:focus`, troca de borda), caret e seleção de texto, links no markdown, balão da fala do Jean, wordmark MIKOSHI no cabeçalho do chat, a linha selecionada no card de atividades (borda + filete de 2px à esquerda) e o ícone da aba aberta na dock do chat. É a assinatura da marca e **nunca** significa alerta.
- **Ciano Claro** (`#7df0ff`): a versão acesa — código inline no markdown, rótulo de sentido ativo (vendo a tela, ouvindo o PC) na barra de voz. Usada como luz emitida sobre fundo escuro, nunca como fundo.
- **Ciano Sólido** (`#0e7490`) e seu fundo de tecla que afunda (`#0a4f5f`): o único preenchimento saturado do sistema, reservado à chave de ação primária (Enviar). Uma por tela.

### Secondary — as cores de estado

Estas quatro existem para serem lidas de relance numa faixa de 2px, do outro lado da sala, ou numa tecla de 44px na fileira de passos. Por isso cada matiz está deliberadamente longe das vizinhas.

- **Verde Feito** (`#34d17b`): turno em andamento (fixo) e turno recém-concluído (pulsando ~2,5s) na linha; fase concluída — `.ilha-trilha-ponto-ok` na trilha de fases do card de atividades (G.14 §3), `.mk-tecla-ok` na versão compacta da vitrine e na mesa; o selo `✓ permitido` do cartão de confirmação e do marcador de pendência no chat.
- **Laranja de Espera** (`#ff8130`): há uma confirmação pendente. A única categoria autorizada a interromper o olhar — pulsante e intensa ao mesmo tempo na linha. Também o título do painel PENDÊNCIAS no trilho e na vitrine, o LED de pendência no cabeçalho do chat, o contador de avisos não lidos no sino da dock, o LED de uma atividade que espera o ok do Jean (`aguardando-ok`) no card de atividades, e a chave PERMITIR.
- **Vermelho de Alarme** (`#ff3b3b`): erro ou pânico (`Ctrl+Alt+P`) na linha; a cor fixa do mostrador de sete segmentos (`.mk-mostrador`), sempre — não é um estado, é a identidade visual de "isto é tempo".
- **Dourado de Fase em Curso** (`#f2c94c`): G.17 §E (docs/G17-DECISOES-NA-CONVERSA.md §E, 2026-09-11) encolheu o que era "Dourado de Trabalho" — o teste do laboratório (§E, achado de 2026-09-11) mostrou o Jean lendo a linha amarela como um pedido da sua mão, quando era só a arquiteta trabalhando normalmente. Dourado deixou de ser TEMA (não re-tinge mais ociosa/fazendo-algo/falando) e sobrou só para: `.ilha-trilha-ponto-curso` na trilha de fases do card de atividades (G.14 §3) — a etapa/fase que está de fato em progresso agora, pulsando com `ilha-respirar` — e o LED de aviso do tipo "lembrete" na aba AVISOS. O ponto PLANO em `aguardando-ok` NÃO é mais dourado — é laranja (`.ilha-trilha-ponto-aguardando`/`.mk-tecla-aguardando`), a mesma categoria de "esperando você" da linha e do LED do card FASES (que agora usa Ciano de Sinal para `spec`/`executando`, não mais dourado).

### Neutral

- **Véu** (`rgba(0, 0, 0, 0.55)`): o palco (`docs/G7.8-PALCO.md` §7.8.3) escurece o desktop atrás dele com esta cor — só opacidade, sem `backdrop-filter`. O desktop continua reconhecível por trás.
- **Vazio** (`#0c0c0e`) e **Mostrador** (`#0a0a0b`): os dois tons mais escuros do sistema — fundo do mostrador de sete segmentos e do `<pre>` de comando cru no cartão de confirmação. Abaixo deles só há o desktop.
- **Carvão de Painel** (`#1a1a1c`) com borda **`#2a2a2e`**: todo painel — o chat inteiro (com a dock lateral dentro dele, inclusive a aba CONFIGURAÇÃO), o espelho, o trilho, o card de atividades. É a superfície-mãe do sistema.
- **Tecla** (`#232326`) com borda **`#2f2f33`** e sombra-que-afunda **`#141416`**: o corpo de toda tecla/chave em repouso. A cor `#141416` também é o fundo do cartão dentro de um painel já rotulado (`--mk-cartao`).
- **Ferro** (`#3f3f46`): o número apagado de uma tecla vazia na fileira de passos, a barra de rolagem.
- **Cinza Ocioso** (`#52525b`): LED apagado, fase pendente, campo de confirmação sem uso. Reservado a estados de "nada aqui ainda" — não é mais a cor de texto de leitura secundária (ver a correção abaixo), e desde o G.14 §1 (2026-09-11) não é mais placeholder nenhum: o placeholder do campo também subiu para Cinza Rótulo (media 2,48:1 sobre o campo — reprovava).
- **Cinza Discreto** (`#71717a`): rótulo de controle em repouso quando o controle é grande o bastante ou é só ícone (`.mk-chave-fantasma`, ≥3:1 aceito) — nunca mais título de seção ou aba de texto pequeno: media 3,60:1 sobre o painel e reprovava como AJUSTES/DOCK/aba de conversa/número de página do pdf o usavam (G.14 §1, achados #23/#24/#26, 2026-09-11). Essas subiram para Cinza Rótulo, ou para Branco de Serigrafia quando o rótulo é de seção (`.mk-serigrafia`).
- **Cinza Rótulo** (`#a1a1aa`): a cor do **pin** — a leitura de máquina de segunda ordem ao lado de cada resposta (turno, modelo, ferramenta, duração) e de cada linha do trilho. Corrigido em 2026-09-10: o pin nasceu em Cinza Ocioso e mediu 2,4:1 de contraste sobre o painel — ilegível a um braço de distância. Subiu para Cinza Rótulo.
- **Branco de Serigrafia** (`#e4e4e7`, a 0,8 de opacidade): a cor do rótulo serigrafado (`.mk-serigrafia`) — `FASES`, `PENDÊNCIAS`, `CONFIGURAÇÃO`, `AVISOS`, `VPS`. Deliberadamente mais frio e mais apagado que Texto — é rótulo gravado na chapa, não conteúdo.
- **Prata** (`#d4d4d8`): texto de chave/botão, descrição do cartão de confirmação.
- **Texto** (`#f4f4f5`): corpo de texto e resposta dela — a cor mais "branca" do sistema, reservada a conteúdo real, nunca a rótulo.

### Named Rules

**A Regra Uma Cor, Um Significado.** Um matiz carrega exatamente uma categoria de situação em todo o sistema. Se o verde já quer dizer "fase concluída/turno feito", nada mais no produto pode ser verde. Antes de introduzir uma cor, verifique se o significado já não tem dono — foi assim que o pin ganhou Cinza Rótulo em vez de uma cor nova, e que o rótulo serigrafado ganhou Branco de Serigrafia em vez de reaproveitar Texto por preguiça.

**A Regra do Alerta Intocável.** Vermelho e laranja nunca são re-tingidos por tema. Trabalhando normalmente nunca é amarelo — amarelo pedia a mão do Jean sem precisar (achado do teste de 2026-09-11, G.17 §E, docs/G17-DECISOES-NA-CONVERSA.md §E): dourado deixou de ser um tema que re-tingia ociosa/fazendo-algo/falando, e sobrou só para o ponto da fase em curso na trilha e o LED de lembrete — nunca mais para a linha de status. O Vermelho de Alarme também é, sozinho, a cor fixa de todo mostrador de tempo — nunca muda com o estado do que está sendo cronometrado.

**A Regra da Pilha Única.** Só existe uma linha no topo da tela, então só existe uma cor de status por vez nela. A ordem é fixa: vermelho → laranja → verde-finalizou → falando → ouvindo-você → fazendo algo → ociosa (G.17 §E, docs/G17-DECISOES-NA-CONVERSA.md §E: o degrau "modo trabalho" saiu — trabalhando normalmente é ciano, o mesmo degrau de "ociosa"/"ouvindo", não mais um degrau próprio na pilha).

## Typography

**Prosa:** Rajdhani (com `system-ui`, `Segoe UI`, `sans-serif`)
**Dado:** Share Tech Mono (com `ui-monospace`, `Consolas`, `monospace`)

**Character:** As duas fontes do HUD original continuam com papéis rígidos. Rajdhani carrega prosa e rótulo de prosa (a fala dela, a fala do Jean, o corpo dos painéis de ajustes e espelho). Share Tech Mono carrega toda leitura de máquina — e no G.11 ela também é a fonte do próprio wordmark MIKOSHI, que deixou de ter um tamanho de "display" só seu e passou a usar a mesma escala serigrafada (10px, caixa-alta) de qualquer outro rótulo gravado no painel. Não existe mais uma régua de tamanho exclusiva para "coisa grande no cabeçalho" — o painel de máquina não tem hero, tem etiquetas.

### Hierarchy

- **Mostrador** (Share Tech Mono, 400, 22px, `letter-spacing 0.12em`, sempre vermelho): só o tempo — da fase em curso ou do turno aberto. Fundo próprio (`#0a0a0b`), nunca solto sobre painel.
- **Fala** (Rajdhani, 400, 15px, `line-height 1.55`): a resposta dela, no bloco de fala, e a fala do Jean no balão. Coluna limitada a `max-w-3xl`.
- **Title** (Rajdhani, 600, 14px): o rótulo da chave de ação primária (Enviar) e títulos dentro da resposta em markdown.
- **Body** (Rajdhani, 400, 14px): o campo de texto do rodapé, os textos de descrição do cartão de confirmação, a prosa dos painéis de espelho/dock (inclusive CONFIGURAÇÃO).
- **Label** (Rajdhani, 400, 13px): rótulos de prosa nessa escala, fora da leitura de máquina em mono.
- **Pin** (Share Tech Mono, 400, 11px, `letter-spacing 0.04em`, Cinza Rótulo): a leitura de máquina de segunda ordem — turno, modelo · esforço, nome de ferramenta, duração do turno, "há mm:ss", timestamps. Sempre `tabular-nums`.
- **Chave** (Share Tech Mono, 400, 11px, `letter-spacing 0.08em`): o rótulo de toda tecla exceto Enviar (que usa Title/Rajdhani, porque é rótulo de ação de conversa, não leitura de máquina).
- **Serigrafia** (Share Tech Mono, 400, 10px, `letter-spacing 0.14em`, CAIXA ALTA, Branco de Serigrafia a 0,8 de opacidade): cabeçalho de cada seção do painel — `FASES`, `PENDÊNCIAS`, `CONFIGURAÇÃO`, `AVISOS`, `VPS`, `ESCUTA`, `MICROFONE`, `SISTEMA`, `CONVERSA` — e o wordmark `MIKOSHI` (esse, em ciano).

### Named Rules

**A Regra Mono é Dado.** Share Tech Mono aparece se e somente se o conteúdo veio de uma máquina e não de uma conversa: identificador, comando, número, estado, rótulo serigrafado. Prosa em mono é erro, e dado em Rajdhani também.

**A Regra do Caixa-Alta Curto.** CAIXA ALTA existe só em mono e só em rótulo de até três palavras (`PERMITIR`, `✓ permitido`, o nome de uma seção do trilho). Frase inteira em caixa alta não existe neste sistema.

## Layout

O palco (`docs/G7.8-PALCO.md` §7.8.3, geometria nova em G.11 §3) é uma grade de três colunas dentro de 48px de margem em cada lado: **380px** (cabine + espelho/ajustes) / **`minmax(0, 1fr)`** (o chat) / **416px** (o trilho), com 14px de calha entre elas — esses três números são o PADRÃO, não mais um teto fixo: G.14 onda 2 (achados #51-53, `docs/G14-AUDITORIA.md`) deu às duas colunas laterais, à altura da cabine e à largura da dock do chat alças de arrasto (ver "Alças de redimensionar", abaixo). O card de atividades atravessa as três colunas na primeira linha da grade — é a única peça que não respeita a divisão em colunas, porque é a única linha ininterrupta do palco por desenho.

Desde o G.13 §6 as peças do palco aparecem só quando têm o que dizer: o card de atividades só com atividade em andamento, o trilho só com pendência. G.18 (`docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md`, 2026-09-12) mudou a regra da coluna esquerda: ela deixou de depender de seleção e passou a existir SEMPRE — é a **dock de atividade** (ver "Dock de Atividade", abaixo), com dois estados (recolhida 44px / expandida) em vez de existir-ou-não. Por isso a grade não usa `grid-column`/`grid-row` fixos: `gradePalco()` (`Ilha.tsx`) monta o `grid-template-areas` com as peças presentes, e cada item declara só a própria área (`fases`, `esquerda`, `chat`, `trilho`). Qualquer combinação fecha sem buraco.

O véu (`.ilha-veu`) e o painel de ajustes são `position: fixed`/item de grade próprio; os demais itens do palco — a fileira de passos, a coluna esquerda, o chat, o trilho — são todos filhos diretos do mesmo container CSS Grid e precisam de `position: relative` para pintar acima do véu. Sem isso, um item estático pinta atrás do véu `fixed` e todo clique nele — inclusive em PERMITIR — vai para o véu e fecha o palco em vez de agir. Achado na captura headless de 2026-09-10; corrigido antes do primeiro commit do build.

A vitrine (o hover no fio) é uma coluna única de 320px (340px com cartão de confirmação dentro), ordem fixa por urgência: pendências → o agora → cabine → atividade. Dentro do chat, o conteúdo se limita a `max-w-3xl` e o ritmo segue a escala `4 / 8 / 12 / 16 / 20`. A antiga coluna de 132px do pin à esquerda da prosa saiu no G.13: o pin agora é o rodapé de cada fala (dia e hora, e na dela também modelo, ferramentas e duração).

### Named Rules

**A Regra dos 2px.** A área interativa em repouso é a borda mesma, e nunca cresce. Com 10px de gatilho, jogando em borderless, cliques perto do topo da tela iam para a ilha em vez do jogo (medido pelo Jean em 2026-08-25). Esta seção é intocada pelo G.11 por decisão explícita do contrato (`docs/G11-LINHA-DE-PASSOS.md` §1: "O fio — igual. Intocado.").

**A Regra da Âncora Única.** Tudo nasce no topo central e desce. Não existe elemento da Mikoshi ancorado em canto, rodapé ou lateral da tela — quem procura por ela olha para um lugar só.

**A Regra da Camada Acima do Véu.** Todo item novo que entrar na grade do palco (`.ilha-zona-palco`) precisa de `position: relative` explícito. É um item de grid CSS "de verdade" competindo com um irmão `fixed`, e sem posicionamento próprio ele perde a briga de pintura silenciosamente — o sintoma é um botão que parece existir mas não responde a clique.

### Alças de redimensionar

G.14 onda 2 (achados #51-53, `docs/G14-AUDITORIA.md`; pedido do Jean, 2026-09-11: "conseguir ajustar o tamanho dos cards"). Quatro peças do palco arrastam: a coluna esquerda (cabine + espelho), o trilho, a altura da cabine dentro da esquerda, e a largura da dock do chat. Cada uma é uma alça de 6px — invisível em repouso, um filete Ciano de Sinal no hover/arrasto (`.ilha-alca`, `ilha.css`/`main.css`), `cursor: col-resize`/`row-resize`, `role="separator"` + `aria-orientation` (`AlcaRedimensionar.tsx`). O arrasto usa `setPointerCapture` no próprio elemento — nunca um `mousemove` em `window` — e soma o delta do ponteiro a um valor-base medido no instante do `pointerdown`, nunca a um estado React desatualizado.

- **Limites:** esquerda 300–620px; trilho 320–640px; cabine 120–420px de altura; dock 280–900px, e nunca mais que 70% da largura do card (o card pode ser mais estreito que 900px). A aba TERMINAL da dock, que já pedia mais espaço que as outras (`min(720px, 58%)` do card), continua com esse piso PRÓPRIO por cima do que o Jean arrastou — a largura da aba é `max(persistida, mínimo do terminal)`, nunca menos que o que o xterm precisa para ser útil. A alça da coluna esquerda só existe com a dock de atividade EXPANDIDA (G.18) — recolhida, os 44px são fixos, não arrastáveis.
- **Padrão e duplo clique:** 380 (esquerda) / 416 (trilho) / proporção da imagem (cabine — sem número nenhum até o Jean arrastar) / 340 (dock). Duplo clique numa alça devolve o campo dela a este padrão.
- **Persistência:** um objeto só, `localStorage['mikoshi.palco.tamanhos']`, versionado — `{ versao: 2, esquerda, trilho, cabine, dock, esquerdaRecolhida }` desde o G.18 (`docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md` §1.1, 2026-09-12; `esquerdaRecolhida: boolean`, padrão `false` — a dock de atividade nasce expandida), lido no primeiro render. Um objeto `versao: 1` de verdade MIGRA para 2 somando `esquerdaRecolhida: false` — os campos que o Jean já tinha arrastado sobrevivem; qualquer outra versão desconhecida, ou um valor corrompido (tipo errado, fora da faixa, JSON quebrado), cai no padrão DAQUELE campo — nunca trava o primeiro render nem derruba os campos vizinhos que ainda são válidos. A lógica pura mora em `ilha/palco/tamanhos.ts`, testada por `scripts/testar-tamanhos-palco.mjs` (`npm run test:tamanhos-palco`); o hook que lê/escreve de verdade é `usePalcoRedimensionavel.ts` — duas instâncias (`Ilha.tsx` para esquerda/trilho/cabine/recolhida, `App.tsx` para a dock do chat, que também existe na mesa) sobre o MESMO objeto, cada uma relendo o disco antes de escrever para não apagar o campo que a outra acabou de mudar.
- **Durante o arrasto:** toda transição do palco desliga e a seleção de texto do `<body>` some (classe `mikoshi-arrastando-palco`) — sem isso o painel corre atrás do ponteiro e um arrasto rápido "pinta" a tela. O xterm da aba terminal refaz o próprio `fit` sozinho (já tinha `ResizeObserver`) assim que a dock muda de largura.

## Elevation & Depth

O sistema continua plano. A profundidade vem de empilhamento tonal — Carvão de Painel (`#1a1a1c`) → Tecla/Cartão (`#232326`/`#141416`) → Mostrador (`#0a0a0b`) — e de bordas de 1px, nunca de sombra de elevação em botão, cartão, chip ou campo.

O G.11 introduziu um segundo vocabulário de profundidade, que não é sombra: **luz**. Todo painel ganha um fiapo de realce no topo (`inset 0 1px 0 rgba(255,255,255,0.04)`) — a chapa pegando uma luz de cima, não uma borda desenhada. O LED é o único ponto de brilho verdadeiro do sistema: 8px, apagado por padrão (Cinza Ocioso), e quando aceso emite um glow de 8px na própria cor (`box-shadow: 0 0 8px`). A tecla em curso (`.mk-tecla-curso`) e a tecla concluída (`.mk-tecla-ok`) usam o mesmo princípio — glow de 8–14px na cor do estado, nunca sombra escura. O mostrador de sete segmentos tem `text-shadow` vermelho de 6px, como um display de LED de verdade.

A sombra escura (cast shadow) continua reservada a uma única coisa: dizer que um painel flutua sobre o desktop real do Jean — a vitrine no hover e o dropdown que a antecede. Por isso ela é grande, difusa e escura, nunca aplicada a um controle interno.

**O Véu Não Borra.** Escurecer o que ficou atrás é suficiente para dizer "isto é secundário agora" — desfocar custa GPU numa tela inteira sem ganhar legibilidade nenhuma. `backdrop-filter` nunca é usado numa superfície do tamanho da tela.

### Shadow Vocabulary

- **Painel flutuante** (`box-shadow: 0 12px 40px rgba(0, 0, 0, 0.5)`): a vitrine que abre no hover do fio. A única sombra escura desenhada à mão do sistema.
- **Realce de painel** (`box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04)`): em todo `.mk-painel` e `.ilha-espelho` — o topo pegando luz, não uma borda.
- **Glow de LED** (`box-shadow: 0 0 8px <cor a 0.8>`): em `.mk-led-verde/ciano/laranja/dourado/vermelho`. O único brilho colorido do sistema fora da linha e da tecla.
- **Glow de tecla concluída** (`box-shadow: 0 0 8px rgba(52, 209, 123, 0.35)`) e **glow de tecla em curso** (`box-shadow: 0 0 14px rgba(242, 201, 76, 0.65), inset 0 0 0 1px rgba(242, 201, 76, 0.5)`): na fileira de passos e na vitrine compacta.
- **Brilho do mostrador** (`text-shadow: 0 0 6px rgba(255, 59, 59, 0.6)`): no `.mk-mostrador`, sempre.
- **Brilho de linha intensa/pulsante** (herdado, intocado): estado em andamento ou que pede atenção no fio de 2px.

### Named Rules

**A Regra do Plano por Padrão.** Superfícies são planas em repouso e continuam planas em hover. Se um elemento precisou de sombra escura para se separar do que está atrás, o problema é de tom — escureça o fundo ou acrescente 1px de borda de painel. Sombra escura é só para o que flutua sobre o desktop; brilho colorido é só para o que está aceso (LED, tecla de estado, mostrador, linha).

## Shapes

Duas formas, e a pílula como forma de controle saiu do sistema no G.11.

**Tecla** (`4px`, `--mk-raio-tecla`) é a única forma de controle que existe agora: toda chave (`.mk-chave` e variantes), toda tecla da fileira de passos, o campo de texto. Toda tecla carrega a mesma assinatura — borda de 1px na cor do corpo e **borda inferior de 3px** numa cor mais escura, que é o relevo da tecla física. Ao ser pressionada (`:active`), a borda inferior cai para 1px e o conteúdo desce 2px — a tecla afunda. É o único feedback de clique do sistema; não existe mudança de opacidade nem de escala no `:active` de uma tecla.

**Painel** (`6px`, `--mk-raio-painel`) é toda superfície: o chat, o trilho, a vitrine, o card de atividades, o espelho, os ajustes — e o bloco da fala dela, que é um painel pequeno dentro do chat. Não há mais raio decrescente por profundidade (o antigo 16→12→10→8→6 do G7.8) — o sistema agora usa só quatro raios fixos por papel semântico: **Painel 6** (superfície), **Tecla 4** (controle e cartão-dentro-de-painel), **Mostrador 3** (o display de tempo), **Balão 12** (só a fala do Jean, com o canto inferior direito quebrado a 4px — o único elemento com assimetria proposital).

Bordas são sempre 1px na borda de painel (`#2a2a2e`) ou de tecla (`#2f2f33`). O cartão de confirmação deixou de ter borda superior de 2px colorida — ele agora vive dentro de um painel PENDÊNCIAS já rotulado em laranja, então não precisa mais se apresentar sozinho.

**LED** é a única forma verdadeiramente circular do sistema (`border-radius: 50%`, 8×8px) — reservada a indicador de estado pontual, nunca usada como forma de controle clicável.

### Named Rules

**A Regra da Tecla que Afunda.** Borda inferior de 3px em raio 4px, caindo para 1px com deslocamento de 2px no `:active`, é o único dispositivo de feedback de clique do sistema — copiado ao pixel do mockup aprovado pelo Jean (`docs/G11-LINHA-DE-PASSOS.md` §0 FORM, seed `124d02ab`) e registrado como exceção sancionada do detector de design (`.impeccable/config.json`, regra `border-accent-on-rounded`). Nenhum outro elemento ganha esse tratamento, e nenhuma tecla ganha sombra de elevação além dele.

## Components

### Card de Atividades (componente-assinatura)

A primeira linha do palco, atravessando as três colunas — e só quando existe pelo menos uma atividade em andamento (`spec`, `aguardando-ok` ou `executando`, em qualquer projeto). Sem atividade, o card some (G.13 §6); a coluna esquerda, desde o G.18 (`docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md`, 2026-09-12), não depende mais dele — ela é a **Dock de Atividade** (ver abaixo) e existe sempre. Repaginado na G.14 §3 (`docs/G14-REVISAO-DO-FRONTEND.md` §3 "O card FASES, minimalista", 2026-09-11): o card que pesava dezesseis teclas mesmo com três fases (G14-AUDITORIA §9) virou um cabeçalho, uma lista leve e uma trilha.

- **Um cabeçalho só:** serigrafia `FASES · N atividades em andamento` à esquerda; a chave `assumir`/`devolver`, só quando há uma atividade selecionada, à direita. O segundo cabeçalho serigrafado que a fileira desenhava por baixo dela mesma (`FASES · <projeto> · <título>`, G14-AUDITORIA #58) some — não sobrava razão para dois.
- **A chave `assumir`/`devolver` (G.13 §12, docs/G13-PALCO-NO-USO-REAL.md §12):** a mesma posição, o texto e o ícone (`IconeAssumir`/`IconeDevolver`, o segundo espelhado do primeiro) alternam conforme `assumida` do resumo da atividade selecionada. `assumir` — `title` "Pausa a arquiteta e abre a sessão dela no terminal — a partir daqui, você opera." — pausa a arquiteta (sem cancelar a atividade) e abre a dock na aba TERMINAL, opção `vps`, já dentro do `claude --resume` da MESMA sessão dela. `devolver` — `title` "Sai do terminal e relança a arquiteta de onde parou." — sai do terminal, tira o marcador e relança a arquiteta em modo autônomo na mesma sessão. Reescrita da chave `assumir` antiga (docs/G7.8-PALCO.md §7.8.6), que abria o Windows Terminal FORA da Mikoshi retomando a sessão do executor — nunca a da arquiteta; a versão nova não fecha mais o palco (fechar esconderia o terminal que acabou de abrir).
- **Recolhido (o padrão):** uma linha de ~36px por atividade, sem fundo nem borda de tecla — LED (laranja se espera o ok do Jean, ciano se está trabalhando normalmente — G.17 §E, docs/G17-DECISOES-NA-CONVERSA.md §E: dourado saiu daqui, sobrou só para o ponto da fase em curso na trilha), o projeto em pin caixa-alta, o título em prosa truncado em Prata, o pin dourado "assumida por você" quando `assumida` (G.13 §12), a etapa em linguagem humana à direita (`rotuloEtapa`: "esperando o seu ok no plano", "fase 2 de 3"). O hover só troca o fundo para Cartão — sem borda. Nenhuma vem selecionada sozinha.
- **Selecionada:** fundo Cartão e um filete ciano de 2px à esquerda (`inset 2px 0 0 var(--mk-ciano)`, o mesmo vocabulário da aba de conversa ativa e do alvo de soltura da dock); o título sobe de Prata para Texto. Abaixo da lista, que continua em cima, abre a trilha de fases DAQUELA atividade (ver Trilha de Fases). Clicar na mesma linha recolhe (a Dock de Atividade perde o contexto, volta a "sem atividade"); clicar em outra troca. A Dock de Atividade (LINHA DO TEMPO e DOCUMENTOS — ver Dock de Atividade e Linha do Tempo, abaixo) passa a mostrar a atividade selecionada.
- **Altura:** recolhido cabe em cabeçalho + ~36px por atividade; expandido acrescenta a trilha inteira (título de prosa + linha de pontos + nomes) — menos da metade da altura da fileira de dezesseis teclas que existia antes.

### Trilha de Fases

G.14 §3: o que era a fileira de passos — dezesseis teclas sempre visíveis, a maioria apagada e sem número quando a atividade tinha poucas fases (G14-AUDITORIA #59/#61, e o pior contraste medido no sistema: Ferro sobre Tecla a 1,50:1, achado #20) — virou uma **trilha**: uma linha fina de 1px (Painel-borda) atravessando o card, com um ponto por etapa/fase que EXISTE de verdade, nunca uma casa vazia (resolve #20/#21 "de graça", como já previa a G14-AUDITORIA). Acima da trilha, o título da atividade selecionada + a etapa em linguagem humana (`rotuloEtapa`), numa única linha de prosa, sem serigrafia — a serigrafia do cabeçalho do card já basta.

G.17 §G (docs/G17-DECISOES-NA-CONVERSA.md §G, 2026-09-11) — uma atividade real chegou a 11 fases no teste do laboratório, e a trilha original (nome embaixo de TODO ponto) encavalava a partir de umas 8-9. Duas mudanças: o número/letra migrou para DENTRO do ponto (por isso ele cresceu de 12px para 16px, mono 10px), e o nome por extenso só aparece embaixo para `S`, `P`, o ponto EM CURSO e o que está sob o mouse — os outros ficam só com o número, título continua em todos. Com mais de 8 pontos no total (etapas + fases), a trilha quebra em duas fileiras de tamanho igual, cada uma com a própria linha fina contínua, a segunda começando alinhada à esquerda como a primeira.

- **Ponto** (`.ilha-trilha-ponto`, círculo de 16px, número/letra mono 10px dentro): concluído verde com glow de 8px (o mesmo glow do LED); em curso dourado pulsando (`ilha-respirar`, 2s travado no relógio real, `prefers-reduced-motion` desligando a animação); esperando você (o ponto PLANO em `aguardando-ok`, G.17 §E) laranja pulsando, mesmo desenho; pendente apagado (Ferro sobre borda de painel — não mais Ferro sobre Tecla, que era o par ilegível). Nunca a forma de um controle comum (DESIGN.md Shapes) — só o ponto PLANO ganha `<button>`.
- **Etapas antes das fases:** `S` (SPEC) e `P` (PLANO) abrem a trilha, sempre com nome visível embaixo (a única exceção à regra de "só S/P/curso/hover" — elas são as duas âncoras fixas da trilha); no gate do plano, SPEC já está verde e PLANO laranja pulsando (G.17 §E: "esperando você", não mais dourado) — a trilha nunca fica toda apagada com uma atividade viva. **G.13 §9, preservado na G.14:** no gate do plano, o ponto PLANO pulsando vira `<button>` (`title` "esperando o seu ok — abrir o plano") e abre o `PLAN.md` da atividade numa aba de documento — só quando dá para achar a pasta (o `slug` da atividade ou, na falta dele, o do gate); sem nenhum dos dois o ponto continua inerte, sem cursor de clique.
- **Tentativa > 1:** o nome embaixo do ponto ganha um `v2` ao lado, em Cinza Rótulo (era `3·v2` dentro da tecla).
- O cabeçalho serigrafado e a chave `assumir` que moravam aqui (G.13 §9) subiram para o cabeçalho único do Card de Atividades, acima — o tempo (`há mm:ss`) continua só na faixa "ao vivo" do cabeçalho do chat (G.14 onda 3, ver Dock do Chat).

### Dock de Atividade (componente-assinatura)

G.18 (`docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md`, 2026-09-12, `DockLateral.tsx`) — a antiga coluna esquerda do palco (cabine + espelho), que até aqui só existia com uma atividade selecionada: agora é uma dock lateral que existe SEMPRE, como um menu lateral, em dois estados. **Pedido do Jean:** *"fazer ela ser sempre visível, mas de uma outra maneira. Ela é uma dock lateral, que tem a versão recolhida e expandida (...) hoje é Linha do Tempo e Documentos."*

- **Recolhida (44px, fixo, não arrastável):** um trilho vertical com um ícone por aba — LINHA DO TEMPO (um relógio) e DOCUMENTOS (uma folha) — e, no rodapé, o ícone de expandir. Sem título, sem texto, só os ícones com `title`; o ativo acende Ciano de Sinal (o mesmo par medido em `testar-contraste.mjs`, "ícone ativo da dock"). Clicar num ícone expande a dock JÁ NAQUELA aba.
- **Expandida (300–620px, a largura de sempre, com alça de arrasto e duplo clique voltando a 380):** um cabeçalho com o **contexto**, a miniatura da cabine (só quando há quadro, com a própria alça de altura — intocada desde o G.14), e o `Espelho` (LINHA DO TEMPO/DOCUMENTOS) — ou o seletor de backlog no lugar do Espelho, quando aberto.
- **O estado recolhida/expandida** persiste em `localStorage['mikoshi.palco.tamanhos']` (`esquerdaRecolhida`, ver Alças de redimensionar) — sobrevive a fechar e reabrir o palco.

**O contexto** (`ContextoDaDock`, `ilha/dock/useContextoDaDock.ts`) diz qual atividade a dock está mostrando — nasce `null` ("sem atividade") e tem duas fontes, nunca as duas ao mesmo tempo:

- **Fonte 1, o card FASES:** selecionar uma linha vira contexto `viva`; desmarcar (clicar de novo) ou a atividade concluir/cancelar volta o contexto para... não exatamente `null` — se ela SAI da lista de vivas enquanto está selecionada, o contexto vira `backlog` sozinho, com o MESMO slug/título (J.6: o Jean não perde acesso à LINHA DO TEMPO/DOCUMENTOS/REVIEW.md do que acabou de fechar só porque o card sumiu).
- **Fonte 2, o backlog:** a chave `backlog` no cabeçalho abre, DENTRO da dock, um **seletor** (`SeletorBacklog.tsx`) no lugar do Espelho. **Pedido do Jean (mesmo dia): "filtrar por projeto e também por dia, sempre o mais atual em cima."** Dois filtros em cima, como pins clicáveis (mesma matéria de `.mk-pin`, mas CLICÁVEL — o ativo ganha o filete/fundo de `.mk-espelho-aba-ativa`): PROJETO (`todos` + um pin por apelido presente no backlog) e DIA (`todos` + um pin por data presente, mais recente à esquerda, `DD/MM`). Abaixo, a lista — SEMPRE mais recente em cima (a régua já vem ordenada do main; o seletor só FILTRA, nunca reordena) — `data · título · estado`, com o apelido em pin quando o filtro de projeto é `todos`. Escolher uma linha põe o contexto em `backlog` e fecha o seletor; uma chave `fechar` volta ao Espelho sem escolher nada.
- O cabeçalho mostra o título (Texto) e o pin `apelido · viva` (com LED ciano) ou `apelido · concluída 12/09 03:08` (sem LED, o `estado`+`concluidaEm` do item); o slug vai no `title`. Sem contexto: "sem atividade" + a dica, em Cinza Rótulo, "selecione uma no card FASES, ou escolha uma do backlog". A chave `×` (`IconeFechar`) só existe com contexto — volta a `null`. `backlog` (abrir o seletor) e `‹` (recolher) existem sempre.

**O Espelho por origem:** LINHA DO TEMPO de uma atividade `viva` é a de sempre (JSONL + `historico.md` + o nó `agora`); de uma atividade `backlog`, `historico.md` da pasta encerrada, SEM o nó `agora` nem o fluxo bruto atrás dele (não há sessão rodando) — só a lista de fatos. DOCUMENTOS lê de `/home/jean/atividades/<slug>` (viva) ou `/home/jean/backlog/<slug>` (backlog); o recarregamento automático ao chegar um evento `atividade` do projeto só vale para a viva. Sem contexto, as duas abas mostram "sem atividade" com a chave `backlog` ao lado — a Dock de Atividade nunca fica muda.

### Trilho (componente-assinatura)

A coluna direita do palco (416px), e só com pendência: desde o G.13 ela carrega um painel só.

- **PENDÊNCIAS:** só existe quando há pelo menos uma — borda de painel em `#4a3018`, título serigrafado em laranja, LED laranja + `N esperando você`. Contém os `ToolCard` pendentes na íntegra (o único lugar do palco onde o cartão de confirmação aparece — no chat, com `pendenciasForaDoChat`, sobra só um marcador de uma linha).

O AGORA e AVISOS moravam aqui até o G.13 e viraram abas da dock do chat; a régua de modelo/contexto saiu do palco. G.14 onda 3: O AGORA virou CONFIGURAÇÃO (ver Dock do Chat) — o estado que a aba mostrava foi para a faixa "ao vivo" do cabeçalho.

### Linha do Tempo

G.13 §11 (`docs/G13-PALCO-NO-USO-REAL.md` §11, 2026-09-11): a aba que era EXECUÇÃO, na coluna esquerda do espelho — o Jean pediu "um card que mostra o timeline da atividade, ação por ação". A aba trocou de rótulo (só o rótulo — o identificador interno continua `'execucao'`) e o que ela desenha deixou de ser o fluxo bruto da sessão (texto/ferramenta/saída, na ordem em que a ponte manda — **156 textos, 120 ferramentas, 56 saídas num dia só**, medido nesta rodada) para virar uma lista de FATOS: transição de estado da atividade, pergunta/resposta do gate, anotação da Arquiteta.

- **Cada nó:** um LED de 8px numa linha vertical fina e contínua (`--mk-painel-borda`, 1px) à esquerda — verde para concluída/fase concluída/plano aprovado, dourado para fase iniciada/o nó "agora", laranja para pergunta/plano proposto, vermelho para cancelada/fase reaberta, apagado (a cor de repouso do LED) para registro e anotação. À direita, a hora em pin e a frase pronta ("fase 2 · criar índice — concluída (1ª tentativa)", "pediu o seu ok no plano", "você aprovou: «…»", "anotou: Medições da duração real").
- **Fase concluída e anotação** abrem no clique (seta de acordeão, o mesmo `IconeSeta` de 10px do resto do espelho) — a evidência da tentativa, quando o resumo trouxer, ou o corpo da anotação.
- **O último nó, "agora":** só existe com sessão rodando — o último texto/ferramenta do espelho, mesmo nome humano de sempre (`components/nomesFerramentas.ts`). É a ÚNICA ponte com o fluxo bruto: atrás dele, recolhida, uma chave fantasma `ver tudo` abre o fluxo inteiro de hoje (o mesmo desenho que a aba tinha antes desta rodada, intocado).
- **Vazio:** "nada ainda — a Arquiteta ainda não começou", mesmo tom de `mk-espelho-vazio`.
- **Truncamento (G.17 §D, `docs/G17-DECISOES-NA-CONVERSA.md` §D, 2026-09-11):** a frase de pergunta, resposta, anotação e do nó "agora" trunca a 2 linhas (`.mk-clamp-2`) — a MESMA seta de acordeão que já existia para fase concluída/anotação agora também abre/fecha estas (a seta nasce clicável para os quatro tipos, não só os dois de antes); os outros tipos (registrada, spec, plano proposto/aprovado, cancelada) já nascem curtos e continuam sem seta.

### Barra de Assuntos (componente-assinatura)

G.19 (`docs/G19-ASSUNTOS.md`, 2026-09-12, `BarraAssuntos.tsx`) — uma coluna à esquerda da conversa, DENTRO do card MIKOSHI (a Dock do Chat, abaixo, continua à direita, sem mudar de lugar). **Pedido do Jean:** em vez de abrir várias conversas para mudar de assunto, gerenciar a conversa ÚNICA da Mikoshi por assunto — categorias como PESSOAL/DKT/REIN, cada uma com os assuntos falados nos últimos N dias (`assuntosRecentesDias`, ver CONFIGURAÇÃO abaixo). Visual copiado da barra de conversas do Claude Code (o print que ele mandou), no mesmo vocabulário do resto do sistema — serigrafia, Tecla, LED — não um componente novo do zero.

- **Dois estados:** expandida (240px) e recolhida (36px, um trilho vertical com só o ícone de assuntos) — ao contrário da Dock de Atividade e da Dock do Chat, a largura NÃO é ajustável, não há alça. O estado persiste em `localStorage['mikoshi.assuntos.recolhida']`, chave própria (não entra no objeto `mikoshi.palco.tamanhos`, que é de outra rodada).
- **Categorias:** cabeçalho serigrafado com `+` (novo assunto na categoria, campo inline — Enter cria e abre) e seta para recolher a seção. Ordem: as que têm pelo menos um assunto ABERTO primeiro, depois alfabética; dentro de cada uma, os assuntos por `tocadoEm` decrescente. Uma categoria sem assunto recente aparece recolhida sozinha, só com o total em pin (`PESSOAL · 20`) — os 20 continuam existindo, só não couberam nos últimos N dias.
- **Os três marcadores,** a régua central do componente: LED ciano cheio com glow (`.mk-led.mk-led-ciano`, reaproveitado ao pixel) — aberto E em foco, o que está carregado no contexto dela AGORA; LED ciano vazado (mesma borda, sem preenchimento) — aberto, mas não é para quem o próximo turno vai; ponto Cinza Discreto, sem glow — só apareceu essa semana, nenhuma carga. Nunca uma cor nova para dizer isso (Colors, "Uma Cor, Um Significado") — só o peso do mesmo ciano, e o Cinza Discreto de sempre para "não é urgente, é só informação".
- **Menu ⋯** (aparece no hover da linha, mesmo padrão de `ListaDeConversas`): renomear (campo inline), mover para categoria… (a alternativa por teclado ao arrastar), fechar (só quando o assunto está aberto). Clicar na linha abre o assunto (`abrirAssunto`, o pacote de contexto sobe sem virar ferramenta — G19-ASSUNTOS.md §2.5). Arrastar um assunto até outra categoria (`moverAssunto`) reaproveita o `dragstart`/`drop` de `ListaDeConversas` ao pixel — tipo próprio no `dataTransfer` (`application/x-mikoshi-assunto`, nunca `text/plain`, que qualquer seleção de texto arrastada por engano também preenche).
- **Rodapé:** `+ assunto` mora no cabeçalho de cada categoria (acima); `+ categoria`, no rodapé da barra inteira, é um campo de DOIS passos — nome da categoria, Enter, título do primeiro assunto, Enter — porque uma categoria nunca nasce vazia (G19-ASSUNTOS.md §1.2).
- **O pin do foco no cabeçalho do card:** a faixa "ao vivo" (ver Dock do Chat, abaixo), ao lado do wordmark MIKOSHI, ganha `PESSOAL · Melhorar meu currículo` truncado quando existe um assunto em foco — a mesma dupla categoria+título que a linha da barra mostra, só que ESTA fica visível mesmo com a barra recolhida ou com o Jean olhando outra aba da dock.
- **A nota no chat:** `↳ assunto: PESSOAL · Melhorar meu currículo` (e, no fechamento por ócio, `↳ assunto fechado: …`) é uma linha discreta sem voz — o mesmo desenho das notas de hoje (ver Balão e Bloco de Fala, abaixo), não um componente à parte. É o "log na tela" que o Jean pediu para a troca de assunto não precisar de anúncio falado.

### Dock do Chat

Uma gaveta lateral **dentro** do card MIKOSHI, à direita da conversa — não uma tela por cima (G.13, pedido do Jean em 2026-09-11). Os ícones moram no cabeçalho do chat, ao lado da aba da conversa. G.20 §2 (`docs/G20-AJUSTES-DE-INTERFACE.md` §2, 2026-09-12): ordem final da direita — `+` (nova conversa) · conversas · o sino (AVISOS, com o número de não lidos num LED laranja) · a VPS · o terminal · a engrenagem (CONFIGURAÇÃO) · fechar. A dock nasce fechada (`width: 0`); clicar num ícone abre a aba dele (340px, borda esquerda de painel, transição de largura, desligada em `prefers-reduced-motion`); clicar no ícone da aba aberta recolhe. Abrir AVISOS marca tudo como visto.

G.14 onda 3 (`docs/G14-REVISAO-DO-FRONTEND.md` §2 item 7; `docs/G14-AUDITORIA.md` §11, 2026-09-11): O AGORA virou **CONFIGURAÇÃO** — pedido do Jean, "mudar para configuração, ajustar melhor as coisas ali e avaliar as opções que essa aba pode ter". O que era ESTADO (LED, `há mm:ss`, a frase da fase em curso, o pin ferramenta·modelo·esforço) saiu da aba e foi para a **faixa "ao vivo"** do cabeçalho do chat, ao lado do wordmark MIKOSHI — sempre visível, sem clique, compacta (uma linha, com `title` na frase truncada), vale na Ilha e na mesa (`agora`, a mesma prop de `dock`; `faixaAoVivo.ts` é a fórmula única que os dois hospedeiros chamam). `interromper` continua só no rodapé do chat (o de dentro da antiga O AGORA saiu — duplicado); `nova conversa` já era ícone no cabeçalho (idem); `fechar` virou ícone fantasma no cabeçalho, ao lado dos existentes — G.20 §2 tirou o fantasma dele (ver abaixo). O painel lateral próprio `Ajustes.tsx` também some — o que ele desenhava (MICROFONE, SISTEMA) funde com o corpo da aba.

G.20 §2 (`docs/G20-AJUSTES-DE-INTERFACE.md` §2, 2026-09-12): pedido do Jean — "o microfone deve ir lá para baixo ao lado do clipe... configuração no final da direita, mais próximo do X... o X deve ter uma borda, ele é um botão à parte". Três mudanças: (1) `fechar` deixa de ser `.mk-chave-fantasma` — agora `.mk-chave` (corpo Tecla, borda de painel, como as outras chaves normais) com `margin-left: 8px` para o vão maior que o separa das abas da dock; continua só o ícone, mesmo `title="Fechar a Mikoshi (Esc)"`, nenhum comportamento mudou. (2) `IconeAjustes` foi redesenhado — engrenagem de anel + furo central + 8 dentes retangulares (4 retos, 4 na diagonal), 16×16, traço 1.5, sem preenchimento; o "sol" de raios anterior saiu. (3) `falar` (push-to-talk) saiu do cabeçalho e foi para o **rodapé** do chat, entre o medidor de nível e o clipe de anexar (`[medidor] [microfone] [clipe] [campo] [Enviar]`) — mesmo botão fantasma, mesmo `onClick`/`title`, ciano enquanto `runtime.gravando`; só na Ilha (`runtime` presente), a mesa continua sem microfone. G.20 §5.1 (`docs/G20-AJUSTES-DE-INTERFACE.md` §5.1, 2026-09-12): o microfone chegou com `padding: 6px` — diferente do `padding: 10px` do clipe ao lado, dois tamanhos na mesma fileira. Agora os dois são IDÊNTICOS (`padding: 10px`, mesma classe, mesmo ícone), e a fileira inteira alinha pelo CENTRO vertical quando o campo tem uma linha só (`items-center`; a partir de duas linhas o campo cresce e a fileira volta a alinhar pela base, `items-end`, como sempre foi). G.20 §5.1b (`docs/G20-AJUSTES-DE-INTERFACE.md` §5.1b, 2026-09-12): o `padding` igual não bastava — Enviar, campo e ícones ainda tinham três alturas diferentes. Agora é uma altura só, 40px, para os cinco: medidor, microfone, clipe, campo (1 linha) e Enviar, gaps de 12px entre eles.

G.17 §D (`docs/G17-DECISOES-NA-CONVERSA.md` §D, 2026-09-11): a frase da faixa "ao vivo" passou a ser sobre a atividade **selecionada** no Card de Atividades (a Ilha já sabia `selecionada`; a mesa, sem seleção própria, usa a que ela mostra) — sem seleção, só o LED e o rótulo de status curto ("ociosa", "falando"…); com seleção, `arquiteta · <apelido> · <etapa>` (`fase 3 de 8`, ou `esperando o seu ok no plano`/`escrevendo a SPEC` fora do modo execução — o MESMO texto do Card de Atividades, `ilha/etapas.ts`). A `instrucao` da fase inteira sai do cabeçalho de vez — mora só no `title` do ponto, na trilha.

- **conversas:** a lista de conversas do SDK, com grupos e abas para alternar. G.14 onda 2 (achados #54-57, `docs/G14-AUDITORIA.md`; pedido do Jean, 2026-09-11: "conseguir arrastar conversas para dentro de grupo"): cada linha é arrastável (HTML5 DnD nativo, tipo próprio `application/x-mikoshi-conversa` — nunca `text/plain`, que qualquer seleção de texto também preenche), cursor `grab`/`grabbing`. Soltar sobre o cabeçalho de um grupo (ou sobre "sem grupo") agrupa/desagrupa; o alvo sob o arrasto ganha o mesmo destaque da linha selecionada (`inset 2px 0 0 var(--mk-ciano)` + fundo Tecla). Soltar no PRÓPRIO grupo não faz nada. Cancelar (Esc, soltar fora) limpa o destaque. O menu "mover para grupo…" da linha continua — a alternativa por teclado. Funciona também na mesa (DnD é do navegador, não do Electron).
- **CONFIGURAÇÃO** (`Configuracao.tsx`, G.14 onda 3): quatro seções serigrafadas, só a Ilha monta (a mesa não tem microfone):
  - **ESCUTA:** "ouvindo" (escuta contínua) e "voz" (mudo) como **chaves com estado** — corpo Tecla + LED aceso quando ligada, `mk-chave-fantasma` quando não (mesmo par que já existia, só de casa nova); push-to-talk é só texto explicativo do atalho real (`Ctrl+Espaço`, `globalShortcut` em `src/main/index.ts`) — não é uma chave, é um gesto de teclado sempre ativo.
  - **MICROFONE:** o `SeletorMicrofone` inteiro — lista de dispositivos (LED marca o ativo), medidor de nível (barra reta, raio de Tecla — sem pílula), checkbox de processamento do Chromium. G.14 onda 3, achado #64: reescrito em tokens `--mk-*` (era o único componente ainda em zinc/cyan cru do Tailwind).
  - **SISTEMA:** iniciar com o Windows, ela percebe o PC — os mesmos dois toggles que `Ajustes.tsx` desenhava.
  - **CONVERSA** (novo, §11c): um **seletor de modelo** (`<select>` nativo, tokens de campo — automático/haiku/sonnet/opus) e dois toggles ("responder antes de eu terminar de falar" = especulação; "confirmações curtas enquanto eu falo" = backchannel). As três eram só env var (`MIKOSHI_MODEL`/`MIKOSHI_ESPECULACAO`/`MIKOSHI_BACKCHANNEL`) — persistidas agora em `~/Mikoshi/preferencias.json` (`src/main/preferencias.ts`), com a env var ainda por cima quando definida: o campo trava (`disabled`, opacidade 0,5) com `title` explicando por quê. Modelo fixo vale a partir do PRÓXIMO turno; especulação/backchannel valem na hora.
  - **ASSUNTOS** (G.19, `docs/G19-ASSUNTOS.md` §3.3, 2026-09-12): três campos numéricos, mesma matéria de campo do seletor de modelo acima — quantos assuntos ela mantém abertos ao mesmo tempo (1–5), depois de quantos minutos sem fala ela fecha um sozinha (2–120), e quantos dias um assunto tocado continua na Barra de Assuntos (1–60). Nenhum é travado por env — não existe variável para eles; o clamp da faixa é local (no campo) E no main, então um valor fora da faixa nunca fica pisando na tela.
- **AVISOS:** só lembrete, aviso da Arquiteta e erro — com hora, LED laranja para lembrete, dourado para arquiteta/vigia e vermelho para erro. Ruído de sistema não entra. Nunca texto longo — o `texto` do aviso é sempre curto (truncado a 2 linhas, `.mk-clamp-2`, se um evento antigo ainda mandar mais). G.17 §A (`docs/G17-DECISOES-NA-CONVERSA.md` §A, 2026-09-11): a antiga chave fantasma `ver o plano` virou `abrir`, genérica — quando o aviso é uma pergunta ou o gate do plano, ela rola até o Cartão de Decisão correspondente no CHAT (acima) e o destaca por 1s, em vez de abrir o `PLAN.md` direto (o "ver o plano" de verdade agora mora DENTRO do cartão do gate); quando o aviso é a conclusão de uma atividade, abriria a LINHA DO TEMPO do projeto selecionado — por ora só fecha a dock (a LINHA DO TEMPO mora na coluna esquerda, fora do alcance do Provider que a dock usa para isto, `ilha/perguntas/contextoFocoChat.ts`).
- **VPS:** o explorador de arquivos da VPS, só leitura: atalhos `projetos`/`atividades`/`backlog`, caminho clicável, lista com tamanho e data. Clicar num arquivo abre uma aba de documento no card (ver Abas de Documento). Nunca mostra `.ssh`, `.gnupg`, chaves ou tokens. Só existe no app local, nunca na mesa.
- **terminal:** duas opções internas lado a lado, `local` (PowerShell do PC) e `vps` (`ssh` para a VPS), cada uma com um LED (verde viva, apagado nunca aberta/encerrada, vermelho erro). Cada uma é um terminal de verdade (xterm.js sobre um pseudo-terminal no processo principal), pintado com os tokens da ilha sobre fundo Mostrador, e fica montada ao trocar de opção para não perder a rolagem. Rodapé em pin com `shell local`/`ssh · vps` e a chave de perigo `encerrar`; encerrada, `abrir de novo`. É a única aba mais larga que 340px: `min(720px, 58%)` do card, porque um terminal com 40 colunas não serve. Fechar a aba não mata a sessão; fechar a sessão ou o app, sim. Só no app local; nada do que passa por ali vai para o log ou para a mesa.

### Vitrine

O painel que a Mikoshi abre no hover do fio — leitura e decisão, zero configuração, mesma ordem fixa do trilho/palco (pendências → o agora → cabine → atividade), na matéria de painel (raio 6, serigrafia, LEDs) em vez do vidro/pílula anterior. A fileira de fases aqui é uma versão compacta das mesmas `.mk-tecla` (28×28px). O rodapé é sempre a chave `abrir a Mikoshi`, de largura total.

G.20 §1 (`docs/G20-AJUSTES-DE-INTERFACE.md` §1, 2026-09-12): "o agora" perdeu o cabeçalho O AGORA e o pin de modelo/esforço (o modelo já aparece no rodapé de cada fala do chat) — virou UMA linha: LED do status + rótulo (+ a ferramenta em ciano quando há uma rodando); `discreto` (modo reunião, voz calada) continua, como sufixo `· sem voz` na mesma linha, porque não é o padrão. Quando o rótulo é um dos dois estados-padrão de `useStatusLinha` (`ouvindo`/`ociosa`) e não há ferramenta, pendência, lembrete, atividade viva nem quadro da cabine, a vitrine inteira encolhe para "sem novidades" (LED apagado) + a chave `abrir a Mikoshi` — a regra é a função pura `semNovidades` (`src/renderer/src/ilha/vitrineRegras.ts`). ATIVIDADE perdeu o cabeçalho próprio (a linha `[projeto] título · etapa` já diz o que é); PENDÊNCIAS e A CABINE mantêm o deles. As zonas apertaram de `10px 12px` para `8px 12px`, gap interno de 6px para 4px.

### Buttons (Chaves)

- **Chave** (`.mk-chave`): a base — corpo Tecla (`#232326`/`#2f2f33`), texto Prata, mono 11px. Toda tecla afunda no clique (ver Shapes).
- **Ação primária** (Enviar, `.mk-chave-acao`): Ciano Sólido, texto branco, rótulo em Title/Rajdhani (não mono — é rótulo de conversa, não leitura de máquina). Existe uma por tela.
- **Primária de confirmação** (PERMITIR, `.mk-chave-primaria`): Laranja de Espera, texto `#1a0d04`.
- **Perigo** (interromper, `.mk-chave-perigo`): corpo vermelho-escuro (`#2a1a1a`/`#4a2222`), texto `#fca5a5`. Fica acima do campo no chat — nunca no lugar do Enviar. G.14 onda 3: o duplicado que morava na antiga aba O AGORA saiu; só existe mais aqui.
- **Fantasma** (`.mk-chave-fantasma`): sem fundo nem borda até o hover — as abas da dock no cabeçalho do chat (nova conversa, conversas/avisos/vps/terminal/CONFIGURAÇÃO) e o microfone `falar`, agora no rodapé (G.20 §2, `docs/G20-AJUSTES-DE-INTERFACE.md` §2, 2026-09-12). `fechar` SAIU do fantasma no G.20 §2 — é `.mk-chave` normal (corpo Tecla, borda), porque é um botão à parte, não uma aba da dock.
- **Chave com estado** (ESCUTA, `Configuracao.tsx`, G.14 onda 3): a mesma `.mk-chave`, mas o próprio ESTADO decide a variante — ligada é o corpo cheio (com um LED aceso ao lado), desligada é `.mk-chave-fantasma`. Nenhuma classe nova: é a combinação de duas que já existiam, nunca as duas ao mesmo tempo na mesma chave.
- **Aba** (`.mk-aba`/`.mk-aba-ativa`): seletor de estado, não ação — nunca afunda como as outras chaves. G.14 §1 (achados #32/#34–36, 2026-09-11): a inativa ganhou hover (`.mk-aba:not(.mk-aba-ativa):hover`, fundo Tecla); a ativa, além do fundo Tecla que já tinha, ganhou um filete `box-shadow: inset 0 -2px 0 var(--mk-ciano)` na base — o mesmo vocabulário de `.mk-lista-item-ativa` — e o texto subiu de Prata para Texto. Vale para as duas famílias que reaproveitam a MESMA classe: aba de conversa e aba de documento (Abas de Documento, abaixo).

Regra global de cursor (`assets/main.css`, G.14 §1, achado #28, 2026-09-11): `button:not(:disabled)`, `[role='button']:not([aria-disabled='true'])` e `label:has(input[type='checkbox'])` ganham `cursor: pointer`; `:disabled`, `cursor: default` — antes cada classe declarava (ou esquecia de declarar, achado #27) o próprio cursor.

### Tool Card

O cartão de confirmação — o momento em que ela para e espera uma decisão. Vive dentro de um painel PENDÊNCIAS já rotulado (trilho ou vitrine) ou, na mesa, sozinho no fluxo do chat.

- **Forma:** raio 4px (Tecla), fundo Cartão (`#141416`), borda de painel, 12px de padding. Sem borda superior colorida — essa responsabilidade agora é do painel que o envolve.
- **Estados:** pendente = título em laranja; permitido = selo `✓ permitido` verde; negado = selo `✗ negado` em Branco de Serigrafia (era Cinza Ocioso no chat — 2,03:1, reprovava — e já Serigrafia no cartão; unificado no G.14 §1, achado #69, 2026-09-11).
- **Ordem de leitura, obrigatória:** nome da ferramenta em serigrafia laranja → a explicação em prosa do que aquilo faz → o aviso "não dá para desfazer" com o motivo, em laranja → só então o comando cru num `<pre>` em mono sobre fundo Mostrador, `max-h-48`, rolável.
- **No chat, com `pendenciasForaDoChat`:** um marcador de uma linha (LED + pin) — `pediu a sua confirmação · em PENDÊNCIAS, à direita` → `✓ permitido` / `✗ negado`.

### Cartão de Decisão

G.17 §A (`docs/G17-DECISOES-NA-CONVERSA.md` §A, 2026-09-11, `CartaoDecisao.tsx`) — a mesma matéria do Tool Card, mas SEMPRE no fluxo do chat (nunca no trilho): o momento em que a Arquiteta para no meio do trabalho e espera uma decisão sobre a PRÓPRIA condução dela, não sobre uma ferramenta. Dois modos, uma peça só, um item PRÓPRIO da conversa (`kind: 'decisao'`) no lugar em que a pergunta/gate chegou — nunca sticky, nunca abrindo o palco sozinho (a regra vale igual à do cartão de confirmação: pendência vira cor na linha, o palco só abre por gesto do Jean).

- **Forma:** a mesma do Tool Card — raio 4px (Tecla), fundo Cartão, borda de painel, 12px de padding.
- **Modo pergunta:** serigrafia laranja `A ARQUITETA DO <APELIDO> PERGUNTA` + pin com a hora; o texto dela em markdown, numa caixa rolável até 240px; as opções como chaves empilhadas de largura total (rótulo em negrito, o porquê em pin abaixo) — a recomendada com o pin `· recomendada` em Ciano Claro e pré-selecionada; uma opção a mais, `outro`, abre o campo de texto (`mk-campo`); selecionar uma chave marca ela (filete ciano à esquerda, o mesmo vocabulário da linha selecionada do Card de Atividades) e desmarca a outra — o campo, uma vez aberto, continua disponível como complemento de uma opção normal (os dois valores viajam juntos em `responderPergunta`). A chave `responder` (`mk-chave-primaria`) fica desabilitada até ter opção OU texto.
- **Modo gate do plano:** mesma casca, serigrafia `A ARQUITETA DO <APELIDO> QUER O SEU OK NO PLANO`, o resumo dela (markdown rolável), a chave `ver o plano` (`mk-chave-acao`, não fantasma — abre o `PLAN.md` na mesma aba de documento de sempre), o campo de comentário e `aprovar`/`reprovar` (reprovar com o campo vazio destaca a borda em vez de enviar) — a MESMA lógica de `plano/BarraDecisaoPlano.tsx`, que continua existindo por dentro do `PLAN.md` também.
- **Respondido:** o corpo recolhe numa linha-selo verde (`✓ respondido: <opção ou "outro">` / `✓ aprovado` / `✓ reprovado`), com uma chave fantasma `abrir`/`fechar` que reexpande o que foi perguntado e respondido — sem apagar o cartão, mesmo espírito do `✓ permitido` do Tool Card. Se a pergunta/gate sumir da lista sem que ESTE cartão tenha mandado nada (o Jean decidiu por voz), a linha nasce `✓ respondido por voz` / `✓ decidido por voz` em vez de ficar presa em "aguardando".
- **Destaque:** a chave `abrir` de um aviso (AVISOS, abaixo) rola até o cartão certo e o pulsa em ciano por 1s (`prefers-reduced-motion` desliga a animação) — nunca uma cor nova, o pulso usa a MESMA Regra Uma Cor, Um Significado.
- Vale pela mesa também — decidir por voz ou pela tela é sempre do Jean, onde ele estiver (mesmo princípio do gate do plano, G.13 §9).

### Inputs

- **Campo de texto** (`.mk-campo`): fundo `#0f0f11`, borda de painel, raio 4px, placeholder em Cinza Rótulo (era Cinza Ocioso — 2,48:1 sobre o campo, reprovava; corrigido no G.14 §1, achado #18, 2026-09-11). O foco troca a borda para Ciano de Sinal — sem anel, sem glow, sem deslocamento.
- **Medidor de nível** (rodapé do chat, e o mesmo desenho — barra reta, raio de Tecla — no medidor do microfone dentro de CONFIGURAÇÃO): barras/barra verdes conforme o nível de voz, apagadas (borda de painel/Tecla) em repouso.
- **Caixas de seleção** (CONFIGURAÇÃO — ESCUTA/SISTEMA/CONVERSA): nativas, 12×12px, dentro de um `<label>` inteiro clicável.
- **Seletor de modelo** (`<select>` nativo, `.ilha-config-select`, G.14 onda 3): corpo Tecla, texto Prata, mono 11px — a mesma matéria de campo do resto do sistema, só com as opções nativas do navegador em vez de um dropdown desenhado. `:disabled` (travado por env) cai para opacidade 0,5, `cursor: default` — a regra global de cursor já cobre o resto.

### LED

O único ponto de brilho verdadeiro do sistema — 8px, circular, apagado (borda de painel) por padrão. Uma cor, um significado: verde = escuta/feito, ciano = sinal, laranja = pendência, dourado = aviso do tipo lembrete/modo trabalho, vermelho = erro/nota de erro.

### Balão e Bloco de Fala

A fala do Jean ganha o balão — ciano a 14% de fundo, borda ciano a 28%, raio 12px com o canto inferior direito quebrado a 4px (`12px 12px 4px 12px`), alinhado à direita, até 78% de largura. Quando a fala veio por voz, carrega o ícone de microfone desenhado. Embaixo, alinhado à direita, o pin com dia e hora (`hoje 07:15`). Quando o Jean respondeu diretamente a uma fala dela (G.20 §3, `docs/G20-AJUSTES-DE-INTERFACE.md` §3, 2026-09-12), uma linha extra nasce ACIMA do texto, dentro do próprio balão: `↳ «trecho»` (`.mk-resposta-citacao`, Cinza Rótulo, 12px, uma linha só, ellipsis) — a citação da fala que ele respondeu.

A resposta dela ganha, desde o G.13, um **bloco de fala** (`.mk-fala-bloco`) — e não um balão: fundo Cartão (`#141416`), borda de painel, raio 6 (Painel), padding 10/14, sem rabicho, sem sombra, sem cor. É prosa num painel pequeno, não bolha de aplicativo de chat. Desde o G.20 §3, o dia/hora SAIU do rodapé do bloco: vira um `mk-pin` de 11px numa linha própria logo abaixo dele (`.mk-fala-linha`) — o espelho exato do pin do balão do Jean, acima. O rodapé que sobra DENTRO do bloco é só `modelo · o que ela usou (em linguagem humana: "pesquisou no Google", "cabine navegar") · duração`.

**A barra de ações, FORA do bloco** (G.20 §5.2, `docs/G20-AJUSTES-DE-INTERFACE.md` §5.2, 2026-09-12 — antes vivia dentro do bloco, `position: absolute` no canto superior direito, G.20 §3): três chaves fantasma 16×16 (`.mk-fala-acoes`) — **copiar**, **responder**, **ouvir** — moram agora na MESMA linha do `dia hora`, `.mk-fala-linha`, à ESQUERDA dela: `[copiar][responder][ouvir]  hoje 13:01`. Essa linha existe sempre que há hora ou ações a mostrar (é onde a hora já morava); os ícones nascem com opacidade 0 (o espaço já reservado, nada se desloca quando aparecem) e sobem para 1 num fade de 120ms no `:hover` ou `:focus-within` do WRAPPER que envolve bloco+linha (`.mk-fala-wrapper`, não mais o bloco sozinho — um clique que tire o mouse por um instante não fecha a barra debaixo dele). Só aparecem com a fala pronta (`item.done`, nunca durante o streaming). `ouvir` só existe quando o transporte implementa `lerEmVozAlta` (a ilha; a mesa não tem voz).

- **Copiar** escreve dois sabores no clipboard de uma vez (`ClipboardItem`): `text/html` é o `innerHTML` do próprio `.mk-fala` daquele bloco, `text/plain` é o markdown original — colar num editor rico mantém títulos/listas/negrito, colar num campo de texto dá o markdown cru. Falhando (sem `ClipboardItem`, ou a escrita em si falha), cai em `writeText`. O ícone vira um check por 1,5s e o `title` diz "copiado".
- **Responder** guarda o trecho (função pura `trechoParaResposta`, `components/acoesDaFala.ts`: tira markdown, corta a ~200 caracteres) e abre, acima do campo, a ficha `↩ respondendo: «trecho»` (`.mk-resposta-pendente` — mesma matéria de tecla rasa que `.mk-ficha-anexo`, na MESMA fileira das fichas de anexo). Enviar leva o trecho como `respostaA` e limpa a ficha; Esc no campo também limpa (e não fecha o palco naquele mesmo toque de tecla).
- **Ouvir** chama `lerEmVozAlta(id, texto)`; enquanto aquele bloco está sendo lido (`case 'leitura'`, evento `{ id, estado }`), o ícone vira "parar" em ciano — clicar de novo corta a leitura.

O bloco **ARQUITETA** (G.20 §4, `docs/G20-AJUSTES-DE-INTERFACE.md` §4) é o MESMO `.mk-fala-bloco`, só com um filete de 2px em Ciano de Sinal à esquerda (`.mk-fala-arquiteta`, `box-shadow: inset 2px 0 0 var(--mk-ciano)`) e o pin do rodapé trocado por `ARQUITETA · <apelido>` em vez de modelo/ferramentas/duração — nasce em "a arquiteta está olhando…" pulsando e vira a resposta em markdown (ou o erro, em Cinza Rótulo); a barra de ações na linha de baixo (G.20 §5.2) é a mesma, só que aparece apenas depois de responder (`estado === 'respondeu'`).

### Menu de Comandos

G.20 §4 (`docs/G20-AJUSTES-DE-INTERFACE.md` §4, 2026-09-12) — comandos de barra no campo do chat, começando por `/` e limitados ao COMEÇO da mensagem (nunca no meio de uma frase já escrita). Três comandos: `/arquiteta [apelido] pergunta`, que consulta a Arquiteta do projeto em modo de leitura (visão técnica, VPS, projetos) em vez da Mikoshi; e, desde G.21 (`docs/G21-EXEC-SPEC-E-PLAN.md` §1.5, 2026-09-12), `/exec-spec [apelido]` e `/exec-plan [apelido]` — entregam à Arquiteta um SPEC.md ou um PLAN.md já prontos (anexo ou colado abaixo do comando; o PLAN carrega a SPEC dentro e o gate já nasce aprovado). Os três têm o mesmo nível de apelido — `sugestoes` (abaixo) trata o nome do comando de forma genérica.

Um popover `.mk-cartao` (`MenuDeComandos.tsx`, `components/menuDeComandos.css`) nasce ACIMA do campo (`position: absolute; bottom: 100%`, dentro de um wrapper `position: relative` que envolve só o `<textarea>` — nunca empurra o resto da fileira do rodapé). Sem `<input>` próprio: o teclado inteiro é do `<textarea>` do chat. Dois níveis:

- **Nível comando** — o rascunho é `/` seguido de um nome parcial (`sugestoes`, `components/comandos.ts`, pura): a lista filtra `COMANDOS` pelo prefixo, cada linha com o nome em Texto e a descrição em Cinza Rótulo (`/e` ou `/ex` mostram `exec-spec` e `exec-plan`; `/a`, `arquiteta`).
- **Nível apelido** — depois de `/arquiteta `, `/exec-spec ` ou `/exec-plan `, a lista filtra os apelidos dos projetos (evento `projetos`, pedido por `listarProjetos()` no mount, junto de `listarConversas`) pelo que foi digitado.

O item realçado pelas setas ↑↓ usa o MESMO filete/fundo das abas ativas do sistema (`.mk-menu-comandos-item-ativo`: fundo Tecla + `box-shadow: inset 2px 0 0 var(--mk-ciano)`, o mesmo vocabulário de `.mk-aba-ativa`/`.mk-lista-item-ativa`). Enter/Tab completam (`/arquiteta ` ou `/arquiteta dkt `) sem nunca enviar; Esc fecha o menu — e tem prioridade sobre a ficha "respondendo" (G.20 §3) no MESMO toque de tecla: menu aberto fecha o menu primeiro, só um Esc livre (sem menu) limpa a ficha. O menu abre sozinho a cada tecla digitada quando `sugestoes(...)` deixa de ser `null`; fecha ao enviar, ao ficar `null`, ou ao o campo perder o foco (com um pequeno atraso — o clique num item usa `onMouseDown` + `preventDefault`, então o foco normalmente nunca sai do campo).

**Regra da primeira linha** (G.21 §1.5): o menu só considera a PRIMEIRA linha do rascunho — `sugestoes` devolve `null`, incondicional, assim que há um `\n` nele. É o caso do Jean colando um SPEC/PLAN markdown de várias linhas embaixo do comando (`/exec-spec dkt` + Enter + o arquivo colado): a quebra de linha fecha o menu e ele não reabre enquanto houver alguma no rascunho, mesmo se a primeira linha sozinha ainda pareceria um comando válido. Enter com o menu FECHADO continua enviando a mensagem; Shift+Enter quebra linha como sempre — nenhum dos dois muda.

**Ctrl+Espaço** (decisão do Jean, mesma seção do doc): o atalho global deixou de ser só push-to-talk — a preferência `atalhoCtrlEspaco` (`'comandos'` padrão, `'falar'` para quem quer o antigo, CONFIGURAÇÃO → ESCUTA) decide. Em `'comandos'`, o main foca o chat e manda `atalho-ctrl-espaco`: campo vazio insere `/` e abre o menu; já começando por `/`, só abre; qualquer outro texto, nada. O botão de microfone do rodapé continua igual nos dois casos — só o `title` mudou, para "Falar — push-to-talk" (sem citar mais um atalho fixo).

### Abas de Documento

Um documento aberto (da aba DOCUMENTO da atividade ou da aba VPS da dock) vira uma aba no cabeçalho do card MIKOSHI, na mesma fileira das abas de conversa: ícone do tipo, nome em mono truncado, `title` com o caminho inteiro e `×`. A aba ativa troca a área das mensagens e o rodapé de entrada pelo visualizador; a dock continua ao lado, e clicar numa conversa volta ao chat. Abrir de novo um documento já aberto só foca a aba dele. As abas não sobrevivem a fechar o app.

- **Cabeçalho do visualizador:** o caminho em pin, o tamanho, o estado do download quando há um em curso (`baixando…`, `salvo` + `mostrar na pasta`, ou a mensagem de erro), a chave `baixar` (ícone de download, `IconeBaixar`) e a chave `atualizar` — nesta ordem, `baixar` sempre à esquerda de `atualizar`. O cabeçalho é o MESMO para qualquer estado do corpo (carregando, erro, "grande demais", "sem visualizador", conteúdo normal): `baixar` funciona mesmo para um documento que o visualizador não desenha.
- **Seletor de versões (G.17 §C, docs/G17-DECISOES-NA-CONVERSA.md §C, 2026-09-11):** `PLAN.md`/`SPEC.md` continuam um arquivo único, crescendo por cabeçalhos datados (`## Plano (hh:mm)`, `## Plano — revisão (hh:mm)`, `## Plano aprovado pelo Jean (hh:mm)`, `## Fase acrescentada durante a execução (hh:mm)`; `## SPEC (hh:mm)`, `## SPEC — o que mudou … (hh:mm)`) — nada muda no arquivo nem na metodologia. `versoesDoDocumento` (`shared/documentos.ts`) fatia esse markdown em versões puras; quando há mais de uma, `DocMarkdown.tsx` desenha um seletor de chaves pequenas (`mk-chave` + `mk-aba-ativa` na ativa) no topo do documento — `v1 hh:mm`, `revisão hh:mm`, `aprovado hh:mm`, `+fase hh:mm`, `atual` — e mostra só a fatia da versão escolhida; `atual` (o padrão) mostra o arquivo inteiro. A lista DOCUMENTO mostra `· N versões` em pin na linha do `PLAN.md`/`SPEC.md`, mas só depois de o documento já ter sido aberto uma vez nesta sessão (`cacheVersoes.ts`) — ler o arquivo só para contar seria uma leitura de VPS a mais por linha da lista, sempre.
- **Por tipo:** Markdown com o desenho da fala dela (coluna `max-w-3xl`); texto, código e `html` em mono sobre Mostrador (html sempre como código-fonte, nunca renderizado), quebra de linha LIGADA por padrão (`overflow-wrap: anywhere` — nunca rolagem horizontal, mesmo com uma string sem espaço nenhum); `json` indentado, quebra de linha sempre ligada, sem opção de desligar; `csv` em tabela mono 11px com cabeçalho fixo, com rolagem horizontal (é a única — tabela precisa); imagem e `svg` como `<img>` sobre xadrez discreto (o svg nunca entra inline); `pdf` em páginas brancas desenhadas sob demanda; `docx` convertido e limpo, com a tipografia de prosa da ilha, listas com marcador e tabela com borda de painel; o resto, um cartão "sem visualizador para este tipo ainda".
- **Tetos:** texto até 2 MB, binário até 20 MB; acima disso, um cartão com o tamanho. **Baixar** (G.13 §8 fase 2) ignora esse teto — vale o teto de TRANSFERÊNCIA (500 MB), confirmado ANTES de abrir qualquer janela. Abre `dialog.showSaveDialog` do Windows sugerindo a pasta Downloads e um nome seguro como `defaultPath` — o Jean escolhe pasta e nome finais; cancelar a janela volta ao estado de antes, sem erro. `mostrar na pasta` chama `shell.showItemInFolder`, nunca `shell.openPath` — mostrar, nunca abrir/executar o que foi baixado.
- A aba DOCUMENTO da esquerda é só a lista (SPEC, PLAN e histórico primeiro); nada é desenhado nela.
- **Barra de decisão do plano (G.13 §9):** quando a aba aberta é o `PLAN.md` de uma atividade com gate aberto (comparado pelo `slug` do gate, ou pelo apelido no início do slug do caminho sem ele), um rodapé fixo abaixo do corpo — serigrafia laranja `O OK DO PLANO · <apelido>`, o resumo da Arquiteta num `.mk-cartao` rolável (`max-height` ~180px, `Markdown.tsx`), o campo `comentário — obrigatório para reprovar` e as chaves `aprovar` (`.mk-chave-primaria`) e `reprovar` (`.mk-chave-perigo`). Reprovar com o campo vazio destaca a borda em vez de enviar. Decidido, a barra inteira vira uma linha verde `✓ resposta entregue — ela segue de onde parou` (o mesmo desenho do `✓ permitido`); erro, a mensagem em laranja e as chaves voltam. A mesma barra aparece pelo mesmo `PLAN.md` aberto pela aba VPS da dock — é o mesmo visualizador.

### Ícones

SVG inline, um só molde: `viewBox 0 0 16 16`, traço único de 1.5px, `currentColor`, sem preenchimento, ponta arredondada (`Icones.tsx`). Substituem por completo o antigo conjunto de emoji do cabeçalho (`🎙👂🔊⚙🧹🤝⏹`) — o revisor de acabamento do build fechou com `ship` só depois de trocar o último `✕` remanescente por `IconeFechar`.

## Do's and Don'ts

### Do:

- **Do** empilhar por tom — Carvão de Painel (`#1a1a1c`) → Tecla/Cartão (`#232326`/`#141416`) → Mostrador (`#0a0a0b`) — quando precisar separar superfícies. É a única ferramenta de profundidade que o sistema tem, além de luz.
- **Do** usar a tecla que afunda (borda inferior de 3px → 1px, deslocamento de 2px no `:active`) como único feedback de clique. Nenhum outro dispositivo de elevação em botão.
- **Do** dar `position: relative` a todo item novo da grade do palco — um irmão `position: fixed` (o véu) rouba a pintura, e o sintoma é clique morto, não erro visível (achado de 2026-09-10).
- **Do** usar Cinza Rótulo (`#a1a1aa`), não Cinza Ocioso (`#52525b`), para o pin sobre painel — o ocioso mediu 2,4:1 de contraste e ficou ilegível a um braço de distância.
- **Do** mostrar uma peça do palco só quando ela tem o que dizer — card de atividades sem atividade e trilho sem pendência não existem, e a grade fecha sem buraco (`gradePalco`). A coluna esquerda é a exceção desde o G.18: ela é a Dock de Atividade, e existe sempre (recolhida ou expandida), com ou sem contexto.
- **Do** dar `title` a todo controle que tem consequência — o Jean decide sem abrir documentação.
- **Do** usar `mikoshi-materializar` (0,32s, `cubic-bezier(0.16, 1, 0.3, 1)`) para tudo que entra em cena. Fade plano não existe aqui.
- **Do** medir antes de afirmar que algo é leve. O overlay em repouso custa ~87 MB e 0–1% de CPU porque isso foi medido, não estimado.
- **Do** deixar a regra global de cursor decidir (`assets/main.css`, G.14 §1, 2026-09-11): mãozinha em todo `button`/`[role=button]` habilitado e em todo `label` de checkbox, seta em todo `:disabled` — não declare `cursor` de novo por classe a não ser que precise de uma EXCEÇÃO à regra.

### Don't:

- **Don't** crescer a área interativa em repouso além dos 2px da borda do fio. Isso rouba clique de jogo em borderless — já aconteceu, e o G.11 não tocou nessa regra por decisão explícita do contrato.
- **Don't** colocar custo ou estado da voz de volta no palco. O Jean pediu que saíssem em 2026-09-10 — ficam no log e na mesa, nunca entre a fileira de passos e o trilho.
- **Don't** usar pílula como forma de controle. A pílula saiu do sistema no G.11; Tecla (raio 4) é a única forma de controle agora. Pílula sobrevive só como forma do LED (círculo) por ser um indicador, não um controle.
- **Don't** introduzir um matiz novo sem verificar se o significado já tem dono, nem re-tingir Vermelho de Alarme ou Laranja de Espera com o tema dourado do modo trabalho.
- **Don't** pôr borda superior colorida em cartão de confirmação — essa responsabilidade é do painel PENDÊNCIAS que já o envolve, desde o G.11.
- **Don't** reintroduzir borda-gradiente, máscara de anel ou qualquer vidro/blur decorativo — essa técnica saiu por completo com o "Anel Achatado" do G7.8 (`.mikoshi-anel-achatado`, removida do CSS).
- **Don't** usar emoji como ícone. Todo ícone é SVG desenhado de traço único, 1.5px, `currentColor` (`Icones.tsx`).
- **Don't** transformar isto num aplicativo de chat: sem avatar, sem bolha com rabicho ou cor para as respostas dela (o bloco de fala é painel, não balão), sem "digitando…" com três pontinhos. Só a fala do Jean ganha balão.
- **Don't** recolocar barra ou medidor de contexto no palco. A régua saiu no G.13 porque, nas palavras do Jean, "isso não me diz nada".
- **Don't** fazer o palco parecer uma janela do sistema: sem barra de título, sem minimizar/maximizar, sem moldura, sem menu.
- **Don't** acrescentar ficção científica decorativa — linha de varredura, grade hexagonal, ruído, texto randômico. Se gira, está dizendo algo.
- **Don't** criar superfície clara, tema claro ou cartão branco. Ela vive sobre o desktop escuro dele o dia inteiro.
- **Don't** pôr sombra escura em tecla, cartão, chip ou campo. Sombra escura é só para painel que flutua sobre o desktop; brilho colorido é só para o que está aceso.
- **Don't** usar Share Tech Mono em prosa, nem Rajdhani em identificador, comando ou número.
- **Don't** abrir nada sozinho na tela. Pendência vira cor na linha; o palco só abre por gesto do Jean.
