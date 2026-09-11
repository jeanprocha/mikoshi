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

A metáfora que organiza o palco inteiro é a bateria eletrônica: o Jean opera a Mikoshi de longe, por voz, e o que ele precisa ver de relance é *em que passo estamos, quanto tempo esse passo está levando, e o que está esperando a minha mão* (THESIS, G11 §0). Por isso a fileira de dezesseis teclas — as fases de uma atividade do modo trabalho — atravessa o topo inteiro do palco como a única linha ininterrupta da tela, com um mostrador de sete segmentos vermelho contando o tempo ao lado. Custo e voz saem de cena: são instrumentação, não decisão, e o Jean pediu explicitamente que saíssem (2026-09-10): *"custo hoje e voz são informações que não precisam estar disponíveis assim; dá para usar melhor essa parte da tela."* A coluna que antes carregava esses chips virou o **trilho** — PENDÊNCIAS, O AGORA, AVISOS, a régua de modelo/contexto.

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

- **Ciano de Sinal** (`#38c3f5`): a cor de "ela está viva e disponível". Linha em repouso com escuta contínua ligada, LED de escuta, foco do campo de texto (`:focus`, troca de borda), caret e seleção de texto, links no markdown, balão da fala do Jean, wordmark MIKOSHI no cabeçalho do chat. É a assinatura da marca e **nunca** significa alerta.
- **Ciano Claro** (`#7df0ff`): a versão acesa — código inline no markdown, rótulo de sentido ativo (vendo a tela, ouvindo o PC) na barra de voz. Usada como luz emitida sobre fundo escuro, nunca como fundo.
- **Ciano Sólido** (`#0e7490`) e seu fundo de tecla que afunda (`#0a4f5f`): o único preenchimento saturado do sistema, reservado à chave de ação primária (Enviar). Uma por tela.

### Secondary — as cores de estado

Estas quatro existem para serem lidas de relance numa faixa de 2px, do outro lado da sala, ou numa tecla de 44px na fileira de passos. Por isso cada matiz está deliberadamente longe das vizinhas.

- **Verde Feito** (`#34d17b`): turno em andamento (fixo) e turno recém-concluído (pulsando ~2,5s) na linha; fase concluída (`.mk-tecla-ok`) na fileira de passos; o selo `✓ permitido` do cartão de confirmação e do marcador de pendência no chat.
- **Laranja de Espera** (`#ff8130`): há uma confirmação pendente. A única categoria autorizada a interromper o olhar — pulsante e intensa ao mesmo tempo na linha. Também o título do painel PENDÊNCIAS no trilho e na vitrine, o LED de pendência no cabeçalho do chat, e a chave PERMITIR.
- **Vermelho de Alarme** (`#ff3b3b`): erro ou pânico (`Ctrl+Alt+P`) na linha; a cor fixa do mostrador de sete segmentos (`.mk-mostrador`), sempre — não é um estado, é a identidade visual de "isto é tempo".
- **Dourado de Trabalho** (`#f2c94c`): fase em curso na fileira de passos (`.mk-tecla-curso`, pulsando com `ilha-respirar`), nome da fase ativa na linha de nomes abaixo da fileira, LED de aviso do tipo "lembrete" no trilho. Continua sendo tema, não estado — re-tinge ociosa, fazendo-algo e falando enquanto durar uma atividade de modo trabalho.

### Neutral

- **Véu** (`rgba(0, 0, 0, 0.55)`): o palco (`docs/G7.8-PALCO.md` §7.8.3) escurece o desktop atrás dele com esta cor — só opacidade, sem `backdrop-filter`. O desktop continua reconhecível por trás.
- **Vazio** (`#0c0c0e`) e **Mostrador** (`#0a0a0b`): os dois tons mais escuros do sistema — fundo do mostrador de sete segmentos e do `<pre>` de comando cru no cartão de confirmação. Abaixo deles só há o desktop.
- **Carvão de Painel** (`#1a1a1c`) com borda **`#2a2a2e`**: todo painel — o chat inteiro, o espelho, os ajustes, cada seção do trilho, a fileira de passos, a dock de atividade. É a superfície-mãe do sistema.
- **Tecla** (`#232326`) com borda **`#2f2f33`** e sombra-que-afunda **`#141416`**: o corpo de toda tecla/chave em repouso. A cor `#141416` também é o fundo do cartão dentro de um painel já rotulado (`--mk-cartao`).
- **Ferro** (`#3f3f46`): o número apagado de uma tecla vazia na fileira de passos, a barra de rolagem.
- **Cinza Ocioso** (`#52525b`): LED apagado, fase pendente, campo de confirmação sem uso. Reservado a estados de "nada aqui ainda" — não é mais a cor de texto de leitura secundária (ver a correção abaixo).
- **Cinza Discreto** (`#71717a`): rótulo de controle em repouso, título de seção discreta (AJUSTES, DOCK).
- **Cinza Rótulo** (`#a1a1aa`): a cor do **pin** — a leitura de máquina de segunda ordem ao lado de cada resposta (turno, modelo, ferramenta, duração) e de cada linha do trilho. Corrigido em 2026-09-10: o pin nasceu em Cinza Ocioso e mediu 2,4:1 de contraste sobre o painel — ilegível a um braço de distância. Subiu para Cinza Rótulo.
- **Branco de Serigrafia** (`#e4e4e7`, a 0,8 de opacidade): a cor do rótulo serigrafado (`.mk-serigrafia`) — `FASES`, `PENDÊNCIAS`, `O AGORA`, `AVISOS`, `MODELO`, `CONTEXTO`. Deliberadamente mais frio e mais apagado que Texto — é rótulo gravado na chapa, não conteúdo.
- **Prata** (`#d4d4d8`): texto de chave/botão, descrição do cartão de confirmação.
- **Texto** (`#f4f4f5`): corpo de texto e resposta dela — a cor mais "branca" do sistema, reservada a conteúdo real, nunca a rótulo.

### Named Rules

**A Regra Uma Cor, Um Significado.** Um matiz carrega exatamente uma categoria de situação em todo o sistema. Se o verde já quer dizer "fase concluída/turno feito", nada mais no produto pode ser verde. Antes de introduzir uma cor, verifique se o significado já não tem dono — foi assim que o pin ganhou Cinza Rótulo em vez de uma cor nova, e que o rótulo serigrafado ganhou Branco de Serigrafia em vez de reaproveitar Texto por preguiça.

**A Regra do Alerta Intocável.** Vermelho e laranja nunca são re-tingidos por tema. O dourado do modo trabalho re-tinge ociosa, fazendo-algo e falando; para de re-tingir no instante em que a situação vira alerta. O Vermelho de Alarme também é, sozinho, a cor fixa de todo mostrador de tempo — nunca muda com o estado do que está sendo cronometrado.

**A Regra da Pilha Única.** Só existe uma linha no topo da tela, então só existe uma cor de status por vez nela. A ordem é fixa: vermelho → laranja → verde-finalizou → falando → ouvindo-você → fazendo algo → modo trabalho → ociosa.

## Typography

**Prosa:** Rajdhani (com `system-ui`, `Segoe UI`, `sans-serif`)
**Dado:** Share Tech Mono (com `ui-monospace`, `Consolas`, `monospace`)

**Character:** As duas fontes do HUD original continuam com papéis rígidos. Rajdhani carrega prosa e rótulo de prosa (a fala dela, a fala do Jean, o corpo dos painéis de ajustes e espelho). Share Tech Mono carrega toda leitura de máquina — e no G.11 ela também é a fonte do próprio wordmark MIKOSHI, que deixou de ter um tamanho de "display" só seu e passou a usar a mesma escala serigrafada (10px, caixa-alta) de qualquer outro rótulo gravado no painel. Não existe mais uma régua de tamanho exclusiva para "coisa grande no cabeçalho" — o painel de máquina não tem hero, tem etiquetas.

### Hierarchy

- **Mostrador** (Share Tech Mono, 400, 22px, `letter-spacing 0.12em`, sempre vermelho): só o tempo — da fase em curso ou do turno aberto. Fundo próprio (`#0a0a0b`), nunca solto sobre painel.
- **Fala** (Rajdhani, 400, 15px, `line-height 1.55`): a resposta dela e a fala do Jean no balão. Coluna limitada a `max-w-3xl`.
- **Title** (Rajdhani, 600, 14px): o rótulo da chave de ação primária (Enviar) e títulos dentro da resposta em markdown.
- **Body** (Rajdhani, 400, 14px): o campo de texto do rodapé, os textos de descrição do cartão de confirmação, a prosa dos painéis de ajustes/espelho/dock.
- **Label** (Rajdhani, 400, 13px): a leitura de nome de modelo na régua do trilho e rótulos de mesma escala fora da leitura de máquina em mono.
- **Pin** (Share Tech Mono, 400, 11px, `letter-spacing 0.04em`, Cinza Rótulo): a leitura de máquina de segunda ordem — turno, modelo · esforço, nome de ferramenta, duração do turno, "há mm:ss", timestamps. Sempre `tabular-nums`.
- **Chave** (Share Tech Mono, 400, 11px, `letter-spacing 0.08em`): o rótulo de toda tecla exceto Enviar (que usa Title/Rajdhani, porque é rótulo de ação de conversa, não leitura de máquina).
- **Serigrafia** (Share Tech Mono, 400, 10px, `letter-spacing 0.14em`, CAIXA ALTA, Branco de Serigrafia a 0,8 de opacidade): cabeçalho de cada seção do painel — `FASES`, `PENDÊNCIAS`, `O AGORA`, `AVISOS`, `MODELO`, `CONTEXTO`, `AJUSTES`, `MICROFONE`, `SISTEMA` — e o wordmark `MIKOSHI` (esse, em ciano).

### Named Rules

**A Regra Mono é Dado.** Share Tech Mono aparece se e somente se o conteúdo veio de uma máquina e não de uma conversa: identificador, comando, número, estado, rótulo serigrafado. Prosa em mono é erro, e dado em Rajdhani também.

**A Regra do Caixa-Alta Curto.** CAIXA ALTA existe só em mono e só em rótulo de até três palavras (`PERMITIR`, `✓ permitido`, o nome de uma seção do trilho). Frase inteira em caixa alta não existe neste sistema.

## Layout

O palco (`docs/G7.8-PALCO.md` §7.8.3, geometria nova em G.11 §3) é uma grade fixa de três colunas dentro de 48px de margem em cada lado: **380px** (cabine + espelho/ajustes) / **`minmax(0, 1fr)`** (o chat) / **416px** (o trilho), com 14px de calha entre elas. A fileira de passos atravessa as três colunas na primeira linha da grade — é a única peça que não respeita a divisão em colunas, porque é a única linha ininterrupta do palco por desenho.

O véu (`.ilha-veu`) e o painel de ajustes são `position: fixed`/item de grade próprio; os demais itens do palco — a fileira de passos, a coluna esquerda, o chat, o trilho — são todos filhos diretos do mesmo container CSS Grid e precisam de `position: relative` para pintar acima do véu. Sem isso, um item estático pinta atrás do véu `fixed` e todo clique nele — inclusive em PERMITIR — vai para o véu e fecha o palco em vez de agir. Achado na captura headless de 2026-09-10; corrigido antes do primeiro commit do build.

A vitrine (o hover no fio) é uma coluna única de 320px (340px com cartão de confirmação dentro), ordem fixa por urgência: pendências → o agora → cabine → atividade. Dentro do chat, o conteúdo se limita a `max-w-3xl` e o ritmo segue a escala `4 / 8 / 12 / 16 / 20`; o pin de cada resposta ocupa 132px fixos à esquerda da prosa.

### Named Rules

**A Regra dos 2px.** A área interativa em repouso é a borda mesma, e nunca cresce. Com 10px de gatilho, jogando em borderless, cliques perto do topo da tela iam para a ilha em vez do jogo (medido pelo Jean em 2026-08-25). Esta seção é intocada pelo G.11 por decisão explícita do contrato (`docs/G11-LINHA-DE-PASSOS.md` §1: "O fio — igual. Intocado.").

**A Regra da Âncora Única.** Tudo nasce no topo central e desce. Não existe elemento da Mikoshi ancorado em canto, rodapé ou lateral da tela — quem procura por ela olha para um lugar só.

**A Regra da Camada Acima do Véu.** Todo item novo que entrar na grade do palco (`.ilha-zona-palco`) precisa de `position: relative` explícito. É um item de grid CSS "de verdade" competindo com um irmão `fixed`, e sem posicionamento próprio ele perde a briga de pintura silenciosamente — o sintoma é um botão que parece existir mas não responde a clique.

## Elevation & Depth

O sistema continua plano. A profundidade vem de empilhamento tonal — Carvão de Painel (`#1a1a1c`) → Tecla/Cartão (`#232326`/`#141416`) → Mostrador (`#0a0a0b`) — e de bordas de 1px, nunca de sombra de elevação em botão, cartão, chip ou campo.

O G.11 introduziu um segundo vocabulário de profundidade, que não é sombra: **luz**. Todo painel ganha um fiapo de realce no topo (`inset 0 1px 0 rgba(255,255,255,0.04)`) — a chapa pegando uma luz de cima, não uma borda desenhada. O LED é o único ponto de brilho verdadeiro do sistema: 8px, apagado por padrão (Cinza Ocioso), e quando aceso emite um glow de 8px na própria cor (`box-shadow: 0 0 8px`). A tecla em curso (`.mk-tecla-curso`) e a tecla concluída (`.mk-tecla-ok`) usam o mesmo princípio — glow de 8–14px na cor do estado, nunca sombra escura. O mostrador de sete segmentos tem `text-shadow` vermelho de 6px, como um display de LED de verdade.

A sombra escura (cast shadow) continua reservada a uma única coisa: dizer que um painel flutua sobre o desktop real do Jean — a vitrine no hover e o dropdown que a antecede. Por isso ela é grande, difusa e escura, nunca aplicada a um controle interno.

**O Véu Não Borra.** Escurecer o que ficou atrás é suficiente para dizer "isto é secundário agora" — desfocar custa GPU numa tela inteira sem ganhar legibilidade nenhuma. `backdrop-filter` nunca é usado numa superfície do tamanho da tela.

### Shadow Vocabulary

- **Painel flutuante** (`box-shadow: 0 12px 40px rgba(0, 0, 0, 0.5)`): a vitrine que abre no hover do fio. A única sombra escura desenhada à mão do sistema.
- **Realce de painel** (`box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04)`): em todo `.mk-painel`, `.ilha-espelho` e `.ilha-ajustes` — o topo pegando luz, não uma borda.
- **Glow de LED** (`box-shadow: 0 0 8px <cor a 0.8>`): em `.mk-led-verde/ciano/laranja/dourado/vermelho`. O único brilho colorido do sistema fora da linha e da tecla.
- **Glow de tecla concluída** (`box-shadow: 0 0 8px rgba(52, 209, 123, 0.35)`) e **glow de tecla em curso** (`box-shadow: 0 0 14px rgba(242, 201, 76, 0.65), inset 0 0 0 1px rgba(242, 201, 76, 0.5)`): na fileira de passos e na vitrine compacta.
- **Brilho do mostrador** (`text-shadow: 0 0 6px rgba(255, 59, 59, 0.6)`): no `.mk-mostrador`, sempre.
- **Brilho de linha intensa/pulsante** (herdado, intocado): estado em andamento ou que pede atenção no fio de 2px.

### Named Rules

**A Regra do Plano por Padrão.** Superfícies são planas em repouso e continuam planas em hover. Se um elemento precisou de sombra escura para se separar do que está atrás, o problema é de tom — escureça o fundo ou acrescente 1px de borda de painel. Sombra escura é só para o que flutua sobre o desktop; brilho colorido é só para o que está aceso (LED, tecla de estado, mostrador, linha).

## Shapes

Duas formas, e a pílula como forma de controle saiu do sistema no G.11.

**Tecla** (`4px`, `--mk-raio-tecla`) é a única forma de controle que existe agora: toda chave (`.mk-chave` e variantes), toda tecla da fileira de passos, o campo de texto. Toda tecla carrega a mesma assinatura — borda de 1px na cor do corpo e **borda inferior de 3px** numa cor mais escura, que é o relevo da tecla física. Ao ser pressionada (`:active`), a borda inferior cai para 1px e o conteúdo desce 2px — a tecla afunda. É o único feedback de clique do sistema; não existe mudança de opacidade nem de escala no `:active` de uma tecla.

**Painel** (`6px`, `--mk-raio-painel`) é toda superfície: o chat, o trilho e cada uma das suas quatro seções, a vitrine, a fileira de passos, o espelho, os ajustes, a dock de atividade. Não há mais raio decrescente por profundidade (o antigo 16→12→10→8→6 do G7.8) — o sistema agora usa só quatro raios fixos por papel semântico: **Painel 6** (superfície), **Tecla 4** (controle e cartão-dentro-de-painel), **Mostrador 3** (o display de tempo), **Balão 12** (só a fala do Jean, com o canto inferior direito quebrado a 4px — o único elemento com assimetria proposital).

Bordas são sempre 1px na borda de painel (`#2a2a2e`) ou de tecla (`#2f2f33`). O cartão de confirmação deixou de ter borda superior de 2px colorida — ele agora vive dentro de um painel PENDÊNCIAS já rotulado em laranja, então não precisa mais se apresentar sozinho.

**LED** é a única forma verdadeiramente circular do sistema (`border-radius: 50%`, 8×8px) — reservada a indicador de estado pontual, nunca usada como forma de controle clicável.

### Named Rules

**A Regra da Tecla que Afunda.** Borda inferior de 3px em raio 4px, caindo para 1px com deslocamento de 2px no `:active`, é o único dispositivo de feedback de clique do sistema — copiado ao pixel do mockup aprovado pelo Jean (`docs/G11-LINHA-DE-PASSOS.md` §0 FORM, seed `124d02ab`) e registrado como exceção sancionada do detector de design (`.impeccable/config.json`, regra `border-accent-on-rounded`). Nenhum outro elemento ganha esse tratamento, e nenhuma tecla ganha sombra de elevação além dele.

## Components

### Fileira de Passos (componente-assinatura)

A única linha ininterrupta do palco, atravessando as três colunas da grade pelo topo. Dezesseis teclas sempre visíveis (mais, se a atividade tiver mais fases — `flex: 1 1 0` deixa a fileira encolher em vez de quebrar linha); as fases preenchem as primeiras, o resto fica apagado e sem número, um convite mudo. Abaixo da fileira, uma segunda linha com o nome de cada fase truncado por `text-overflow`, a fase em curso em dourado.

- **Cabeçalho:** serigrafia `FASES · <projeto> · <título>` (ou `FASES · nenhuma atividade`) à esquerda; `TEMPO DA FASE` (ou `TEMPO DO TURNO` sem atividade) + o mostrador de sete segmentos à direita.
- **Tecla concluída:** `.mk-tecla-ok`, verde, glow de 8px.
- **Tecla em curso:** `.mk-tecla-curso` + `.ilha-passo-pulsar`, dourada, glow de 14px, pulsando em 2s travado no relógio real — a única outra coisa que se move no palco além do pulso "ao vivo" da cabine.
- **Tentativa > 1:** a tecla mostra `3·v2` em vez de só `3`; o `title` do elemento sempre carrega número, nome e tentativa por extenso.

### Trilho (componente-assinatura)

A coluna direita do palco (416px): quatro painéis empilhados, leitura sem configuração.

- **PENDÊNCIAS:** só existe quando há pelo menos uma — borda de painel em `#4a3018`, título serigrafado em laranja, LED laranja + `N esperando você`. Contém os `ToolCard` pendentes na íntegra (o único lugar do palco onde o cartão de confirmação aparece — no chat, com `pendenciasForaDoChat`, sobra só um marcador de uma linha).
- **O AGORA:** LED na cor do status do fio, `há mm:ss`; a frase é a instrução da fase em curso quando existe uma, senão o rótulo de status genérico; um pin com `ferramenta · modelo · esforço · tentativa N`; a chave `interromper` mora aqui quando algo está rodando.
- **AVISOS:** `flex: 1`, rolável; lista dos últimos lembretes/notas com hora, LED dourado para lembrete e vermelho para nota de erro; cabeçalho `N nesta sessão` ou `nada ainda`.
- **A régua:** uma linha só — `MODELO <nome>`, um divisor vertical, e `CONTEXTO` como um **VU de 10 blocos**: a cor de cada bloco é fixa pela própria posição (6 verdes, 2 dourados, 2 laranjas), e o nível de uso decide quantos acendem. Não é uma barra que muda de cor inteira conforme o uso sobe — é um medidor, como um VU de áudio. Achado corrigido na inspeção de 2026-09-10 (a primeira versão pintava a régua inteira de laranja).

### Vitrine

O painel que a Mikoshi abre no hover do fio — leitura e decisão, zero configuração, mesma ordem fixa do trilho/palco (pendências → o agora → cabine → atividade), na matéria de painel (raio 6, serigrafia, LEDs) em vez do vidro/pílula anterior. A fileira de fases aqui é uma versão compacta das mesmas `.mk-tecla` (28×28px). O rodapé é sempre a chave `abrir a Mikoshi`, de largura total.

### Buttons (Chaves)

- **Chave** (`.mk-chave`): a base — corpo Tecla (`#232326`/`#2f2f33`), texto Prata, mono 11px. Toda tecla afunda no clique (ver Shapes).
- **Ação primária** (Enviar, `.mk-chave-acao`): Ciano Sólido, texto branco, rótulo em Title/Rajdhani (não mono — é rótulo de conversa, não leitura de máquina). Existe uma por tela.
- **Primária de confirmação** (PERMITIR, `.mk-chave-primaria`): Laranja de Espera, texto `#1a0d04`.
- **Perigo** (interromper, `.mk-chave-perigo`): corpo vermelho-escuro (`#2a1a1a`/`#4a2222`), texto `#fca5a5`. Fica acima do campo no chat, ou dentro do painel O AGORA no trilho — nunca no lugar do Enviar.
- **Fantasma** (`.mk-chave-fantasma`): sem fundo nem borda até o hover — o cabeçalho inteiro do chat (nova conversa, fechar, ajustes) nasce assim.

### Tool Card

O cartão de confirmação — o momento em que ela para e espera uma decisão. Vive dentro de um painel PENDÊNCIAS já rotulado (trilho ou vitrine) ou, na mesa, sozinho no fluxo do chat.

- **Forma:** raio 4px (Tecla), fundo Cartão (`#141416`), borda de painel, 12px de padding. Sem borda superior colorida — essa responsabilidade agora é do painel que o envolve.
- **Estados:** pendente = título em laranja; permitido = selo `✓ permitido` verde; negado = selo `✗ negado` (Cinza Ocioso, sem cor de leitura).
- **Ordem de leitura, obrigatória:** nome da ferramenta em serigrafia laranja → a explicação em prosa do que aquilo faz → o aviso "não dá para desfazer" com o motivo, em laranja → só então o comando cru num `<pre>` em mono sobre fundo Mostrador, `max-h-48`, rolável.
- **No chat, com `pendenciasForaDoChat`:** um marcador de uma linha (LED + pin) — `pediu a sua confirmação · em PENDÊNCIAS, à direita` → `✓ permitido` / `✗ negado`.

### Inputs

- **Campo de texto** (`.mk-campo`): fundo `#0f0f11`, borda de painel, raio 4px, placeholder em Cinza Ocioso. O foco troca a borda para Ciano de Sinal — sem anel, sem glow, sem deslocamento.
- **Medidor de nível** (rodapé do chat): seis barras de 4px de largura, alturas fixas, verdes conforme o nível de voz — apagadas (borda de painel) em repouso.
- **Caixas de seleção** (Ajustes): nativas, 12×12px, dentro de um `<label>` inteiro clicável.

### LED

O único ponto de brilho verdadeiro do sistema — 8px, circular, apagado (borda de painel) por padrão. Uma cor, um significado: verde = escuta/feito, ciano = sinal, laranja = pendência, dourado = aviso do tipo lembrete/modo trabalho, vermelho = erro/nota de erro.

### Balão

Só a fala do Jean ganha um — ciano a 14% de fundo, borda ciano a 28%, raio 12px com o canto inferior direito quebrado a 4px (`12px 12px 4px 12px`), alinhado à direita, até 78% de largura. Quando a fala veio por voz, carrega o ícone de microfone desenhado. A resposta dela nunca tem balão — é prosa direta com o pin ao lado.

### Ícones

SVG inline, um só molde: `viewBox 0 0 16 16`, traço único de 1.5px, `currentColor`, sem preenchimento, ponta arredondada (`Icones.tsx`). Substituem por completo o antigo conjunto de emoji do cabeçalho (`🎙👂🔊⚙🧹🤝⏹`) — o revisor de acabamento do build fechou com `ship` só depois de trocar o último `✕` remanescente por `IconeFechar`.

## Do's and Don'ts

### Do:

- **Do** empilhar por tom — Carvão de Painel (`#1a1a1c`) → Tecla/Cartão (`#232326`/`#141416`) → Mostrador (`#0a0a0b`) — quando precisar separar superfícies. É a única ferramenta de profundidade que o sistema tem, além de luz.
- **Do** usar a tecla que afunda (borda inferior de 3px → 1px, deslocamento de 2px no `:active`) como único feedback de clique. Nenhum outro dispositivo de elevação em botão.
- **Do** dar `position: relative` a todo item novo da grade do palco — um irmão `position: fixed` (o véu) rouba a pintura, e o sintoma é clique morto, não erro visível (achado de 2026-09-10).
- **Do** usar Cinza Rótulo (`#a1a1aa`), não Cinza Ocioso (`#52525b`), para o pin sobre painel — o ocioso mediu 2,4:1 de contraste e ficou ilegível a um braço de distância.
- **Do** desenhar a régua de contexto como um VU — cor fixa por posição do bloco, nível decide quantos acendem — nunca como uma barra inteira que muda de matiz conforme o uso sobe.
- **Do** dar `title` a todo controle que tem consequência — o Jean decide sem abrir documentação.
- **Do** usar `mikoshi-materializar` (0,32s, `cubic-bezier(0.16, 1, 0.3, 1)`) para tudo que entra em cena. Fade plano não existe aqui.
- **Do** medir antes de afirmar que algo é leve. O overlay em repouso custa ~87 MB e 0–1% de CPU porque isso foi medido, não estimado.

### Don't:

- **Don't** crescer a área interativa em repouso além dos 2px da borda do fio. Isso rouba clique de jogo em borderless — já aconteceu, e o G.11 não tocou nessa regra por decisão explícita do contrato.
- **Don't** colocar custo ou estado da voz de volta no palco. O Jean pediu que saíssem em 2026-09-10 — ficam no log e na mesa, nunca entre a fileira de passos e o trilho.
- **Don't** usar pílula como forma de controle. A pílula saiu do sistema no G.11; Tecla (raio 4) é a única forma de controle agora. Pílula sobrevive só como forma do LED (círculo) por ser um indicador, não um controle.
- **Don't** introduzir um matiz novo sem verificar se o significado já tem dono, nem re-tingir Vermelho de Alarme ou Laranja de Espera com o tema dourado do modo trabalho.
- **Don't** pôr borda superior colorida em cartão de confirmação — essa responsabilidade é do painel PENDÊNCIAS que já o envolve, desde o G.11.
- **Don't** reintroduzir borda-gradiente, máscara de anel ou qualquer vidro/blur decorativo — essa técnica saiu por completo com o "Anel Achatado" do G7.8 (`.mikoshi-anel-achatado`, removida do CSS).
- **Don't** usar emoji como ícone. Todo ícone é SVG desenhado de traço único, 1.5px, `currentColor` (`Icones.tsx`).
- **Don't** transformar isto num aplicativo de chat: sem avatar, sem balão para as respostas dela, sem "digitando…" com três pontinhos. Só a fala do Jean ganha balão.
- **Don't** fazer o palco parecer uma janela do sistema: sem barra de título, sem minimizar/maximizar, sem moldura, sem menu.
- **Don't** acrescentar ficção científica decorativa — linha de varredura, grade hexagonal, ruído, texto randômico. Se gira, está dizendo algo.
- **Don't** criar superfície clara, tema claro ou cartão branco. Ela vive sobre o desktop escuro dele o dia inteiro.
- **Don't** pôr sombra escura em tecla, cartão, chip ou campo. Sombra escura é só para painel que flutua sobre o desktop; brilho colorido é só para o que está aceso.
- **Don't** usar Share Tech Mono em prosa, nem Rajdhani em identificador, comando ou número.
- **Don't** abrir nada sozinho na tela. Pendência vira cor na linha; o palco só abre por gesto do Jean.
