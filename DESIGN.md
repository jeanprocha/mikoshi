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
    fontSize: "12px"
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
    textColor: "{colors.texto}"
    typography: "{typography.serigrafia}"
  pin:
    textColor: "{colors.cinza-ocioso}"
    typography: "{typography.pin}"
---

# Design System: Mikoshi

## Overview

**Creative North Star: "O Fio de Consciência"**

A Mikoshi não tem janela. Ela tem um fio de 2 pixels no topo da tela, rente à borda, que existe o dia inteiro por cima de tudo o que o Jean está fazendo — código, jogo, vídeo, reunião. Esse fio é o sistema visual inteiro reduzido à sua menor forma possível: uma vida contínua que muda de cor quando muda de situação, engrossa quando está acontecendo alguma coisa, e pisca só quando precisa da pessoa. Todo o resto — o dropdown de três botões, o painel de conversa — é esse mesmo fio se abrindo para baixo. Nada nasce em outro lugar da tela.

Disso decorre a densidade do sistema: quase nada é visível em repouso, e o que aparece aparece por invocação. A superfície é escura o suficiente para o desktop atrás dela continuar sendo o assunto (`#09090b` a 94%), os controles ficam apagados até o ponteiro chegar neles, e a única cor saturada em campo é a cor que carrega estado. Não há decoração: seguindo o G1, se algo se move é porque está dizendo algo. A herança do HUD (Rajdhani condensada para rótulo, Share Tech Mono para dado, o anel achatado do cabeçalho, o ciano) permanece intacta — o fio é o orb depois de ser espremido contra a borda da tela.

O anti-referência é explícito e quádruplo: isto não é um aplicativo de chat, não é uma janela do sistema operacional, não é ficção científica decorativa, e não tem tema claro. Cada uma dessas quatro tentações já foi recusada com motivo (ver Do's and Don'ts).

**Key Characteristics:**

- Repouso é ausência: 2px de linha e nada mais em 100% da tela.
- Uma cor, um significado — matiz diz o tipo de situação, pulso diz urgência, espessura diz discrição.
- Superfícies planas empilhadas por tom; sombra só para dizer "isto flutua sobre o desktop".
- Controles discretos até serem tocados: sem fundo em repouso, contraste só no hover.
- Mono é dado, condensada é prosa — nunca o contrário.
- Escuro sempre, sobre um desktop vivo que continua legível por trás.

## Colors

Uma base neutra fria quase preta (a escala zinc), atravessada por uma família de cores de estado que só aparecem em traços finos e curtos. A saturação é rara de propósito: em repouso não há nenhuma cor forte na tela.

### Primary

- **Ciano de Sinal** (`#38c3f5`): a cor de "ela está viva e disponível". Linha em repouso com escuta contínua ligada, borda-gradiente do anel achatado e do dropdown, foco do campo de texto, links no markdown, balão da fala do Jean, medidor do microfone. É a assinatura da marca e **nunca** significa alerta.
- **Ciano Claro** (`#7df0ff`): a versão acesa — micro-texto e glifos do HUD, rótulo de item ativo no dropdown. Usada como luz emitida sobre fundo escuro, nunca como fundo.
- **Ciano Sólido** (`#0e7490`) e seu hover (`#0891b2`): o único preenchimento saturado do sistema, reservado ao botão de ação primária (Enviar). Um por tela.

### Secondary — as cores de estado

Estas quatro existem para serem lidas de relance numa faixa de 2px, do outro lado da sala. Por isso cada matiz está deliberadamente longe das vizinhas.

- **Verde Feito** (`#34d17b`): turno em andamento (fixo) e turno recém-concluído (pulsando ~2,5s). Também o "permitido" do cartão de confirmação.
- **Laranja de Espera** (`#ff8130`): há uma confirmação pendente. A única categoria autorizada a interromper o olhar — pulsante e intensa ao mesmo tempo. Também o acento do cartão de confirmação em estado pendente.
- **Vermelho de Alarme** (`#ff3b3b`): erro ou pânico (`Ctrl+Alt+P`). Pulso curto de ~1,8s, depois some.
- **Dourado de Trabalho** (`#f2c94c`): modo trabalho. Não é um estado, é um tema — re-tinge ociosa, fazendo-algo e falando enquanto durar uma atividade.

### Neutral

- **Véu** (`rgba(0, 0, 0, 0.55)`): o palco (docs/G7.8-PALCO.md §7.8.3) escurece o desktop atrás dele com esta cor — só opacidade, sem `backdrop-filter`. O desktop continua reconhecível por trás; não é uma segunda superfície da marca, é o gesto de "isto ficou em segundo plano".
- **Vazio** (`#09090b`): o fundo de todo painel (dropdown a 94% de opacidade, painel de conversa a 95%) e o fundo dos blocos de código. É o mais escuro que existe; abaixo dele só há o desktop.
- **Carvão** (`#18181b`): superfície elevada dentro de um painel — cartão de confirmação, campo de texto, fundo do anel achatado (a 50%).
- **Grafite** (`#27272a`): a linha divisória padrão (todas as bordas de header, footer e cartão) e o fundo de botão em hover.
- **Ferro** (`#3f3f46`): borda de controle e barra de rolagem.
- **Cinza Ocioso** (`#52525b`): a linha quando ela está ociosa e sem escuta — quase invisível de propósito. Também o "negado" do cartão de confirmação.
- **Cinza Discreto** (`#71717a`): rótulo de controle em repouso. É a cor mais frequente da interface e a que sustenta a regra dos controles discretos.
- **Cinza Rótulo** (`#a1a1aa`) e **Prata** (`#d4d4d8`): texto secundário e texto de botão ativo.
- **Texto** (`#f4f4f5`): corpo de texto e resposta dela.

### Named Rules

**A Regra Uma Cor, Um Significado.** Um matiz carrega exatamente uma categoria de situação em todo o sistema. Se o verde já quer dizer "fazendo algo", nada mais no produto pode ser verde — foi por isso que o modo trabalho, originalmente esmeralda (G7 §5), virou dourado. Antes de introduzir uma cor, verifique se o significado já não tem dono.

**A Regra do Alerta Intocável.** Vermelho e laranja nunca são re-tingidos por tema. O dourado do modo trabalho re-tinge ociosa, fazendo-algo e falando; para de re-tingir no instante em que a situação vira alerta. Cor de alarme não muda de roupa.

**A Regra da Pilha Única.** Só existe uma linha, então só existe uma cor por vez. A ordem é fixa: vermelho → laranja → verde-finalizou → falando → ouvindo-você → fazendo algo → modo trabalho → ociosa. Estado novo entra nessa pilha ou não entra.

## Typography

**Display / Data Font:** Share Tech Mono (com `monospace`)
**Body Font:** Rajdhani (com `system-ui`, `Segoe UI`, `sans-serif`)

**Character:** Duas fontes com papéis rígidos e complementares. Rajdhani é condensada, alta e neutra — carrega prosa e rótulo sem ocupar largura, o que importa num painel de 640px sobre a tela de trabalho de outra pessoa. Share Tech Mono é técnica e espaçada — carrega tudo que é leitura de máquina: o wordmark MIKOSHI, nome de ferramenta, nome de modelo, número de fase, o programa em foco. O contraste entre as duas é o que diz, sem legenda, o que é fala e o que é telemetria.

### Hierarchy

- **Display** (Share Tech Mono, 400, 18px, `tracking-wide`, em ciano): só o wordmark MIKOSHI no cabeçalho do painel. Não existe segunda ocorrência.
- **Title** (Rajdhani, 600, 14px): títulos dentro da resposta em markdown e rótulo de item do dropdown.
- **Body** (Rajdhani, 400, 14px, `line-height 1.625`): a fala dela e a fala do Jean. Coluna limitada a `max-w-3xl` dentro do painel de 640px.
- **Label** (Rajdhani, 400, 12px): todo controle — botões do cabeçalho, caixas de seleção, avisos, notas de sistema centralizadas.
- **Data** (Share Tech Mono, 400, 12px, `tracking-wide`): chips de modelo, contexto percebido, cabeçalho do cartão de confirmação (em CAIXA ALTA), pastilhas de fase de atividade.
- **Micro** (Share Tech Mono, 400, 10px, `letter-spacing 0.1em`): estados de confirmação (`✓ PERMITIDO`, `✗ NEGADO`) e o micro-texto do HUD.

### Named Rules

**A Regra Mono é Dado.** Share Tech Mono aparece se e somente se o conteúdo veio de uma máquina e não de uma conversa: identificador, comando, número, estado. Prosa em mono é erro, e dado em Rajdhani também.

**A Regra do Caixa-Alta Curto.** CAIXA ALTA existe só em mono e só em rótulo de até três palavras (`PERMITIR`, `✓ PERMITIDO`, nome da ferramenta). Frase inteira em caixa alta não existe neste sistema.

## Layout

A ilha ocupa a tela inteira e não desenha quase nada. Tudo é uma coluna única, centralizada horizontalmente e ancorada no topo: a zona de hover (`.ilha-zona`) cresce de `320×2px` em repouso para `440×230px` com o dropdown aberto, e para o que o painel de conversa pedir. Não há lacuna entre o gatilho e o que ele abre — a zona é contínua, para o ponteiro descer sem nunca "sair".

O painel de conversa é fixo em 640px de largura e no máximo 74vh de altura, com header, faixa de atividade opcional, corpo rolável e footer. Dentro dele, o conteúdo se limita a `max-w-3xl` e o ritmo é o da escala de 4px do Tailwind: `4 / 8 / 12 / 16 / 20`. Padding de painel é 20px na horizontal e 12–16px na vertical; entre mensagens, 12px.

O comportamento responsivo não é sobre tamanho de tela — é sobre largura do painel. O cabeçalho abandona informação em ordem de importância conforme aperta: o chip de modelo some abaixo de `lg` (1024px), as caixas de seleção somem abaixo de `sm` (640px), o chip de contexto some abaixo de `md` (768px). O que nunca some é o wordmark, a barra de voz e o botão de nova conversa.

### Named Rules

**A Regra dos 2px.** A área interativa em repouso é a borda mesma, e nunca cresce. Com 10px de gatilho, jogando em borderless, cliques perto do topo da tela iam para a ilha em vez do jogo (medido pelo Jean em 2026-08-25). A zona só pode crescer **depois** que o ponteiro já está dentro dela. Qualquer proposta que aumente a superfície interativa em repouso está errada por construção.

**A Regra da Âncora Única.** Tudo nasce no topo central e desce. Não existe elemento da Mikoshi ancorado em canto, rodapé ou lateral da tela — quem procura por ela olha para um lugar só.

## Elevation & Depth

O sistema é plano. A profundidade vem de empilhamento tonal — `#09090b` (painel) → `#18181b` (cartão, campo) → `#27272a` (botão em hover) — e de bordas de 1px em Grafite, nunca de sombra. Botão, cartão, chip e input não têm `box-shadow`.

A sombra existe para exatamente uma coisa: dizer que um painel está flutuando sobre o desktop do Jean, que é conteúdo real de outra aplicação e não um fundo do produto. Por isso ela é grande, difusa e escura.

O glow colorido não é sombra: é a própria linha emitindo luz quando está intensa ou pulsando. Nunca aparece em superfície, só em traço de 2–4px.

### Shadow Vocabulary

- **Painel flutuante** (`box-shadow: 0 12px 40px rgba(0, 0, 0, 0.5)`): dropdown da ilha. A única sombra desenhada à mão do sistema.
- **Painel de conversa** (`shadow-2xl` + `backdrop-blur`): o painel maior, que também desfoca o que passa por trás.
- **Brilho de linha intensa** (`box-shadow: 0 0 6px 0 color-mix(in srgb, var(--linha-cor) 70%, transparent)`): estado em andamento.
- **Brilho de linha pulsante** (`0 0 10px 0` a 80% no pico do pulso): estado que pede atenção.

**O Véu Não Borra.** Escurecer o que ficou atrás é suficiente para dizer "isto é secundário agora" — desfocar custa GPU numa tela inteira sem ganhar legibilidade nenhuma. `backdrop-filter` fica reservado ao painel pequeno que já o usava (o chat original), nunca a uma superfície do tamanho da tela.

### Named Rules

**A Regra do Plano por Padrão.** Superfícies são planas em repouso e continuam planas em hover. Se um elemento precisou de sombra para se separar do que está atrás, o problema é de tom, não de elevação — escureça o fundo ou acrescente 1px de Grafite.

## Shapes

Duas formas, e a distinção entre elas é semântica.

**Pílula** (`9999px`) é controle: qualquer coisa clicável no cabeçalho, chips de estado, pastilhas de fase, o botão de fechar. Uma pílula sempre significa "isto responde ao clique ou carrega um estado momentâneo".

**Painel** (`16px`) é superfície: o dropdown e o painel de conversa. Dentro de um painel, os raios diminuem conforme o elemento fica mais interno e mais técnico: 12px para campo e botão de envio, 10px para item do dropdown, 8px para cartão de confirmação e bloco de código, 6px para o `<pre>` do comando e os botões PERMITIR/NEGAR.

Bordas são sempre 1px em Grafite ou Ferro; a exceção é o cartão de confirmação, que ganha uma **borda superior de 2px na cor do estado** — o "arco" do anel do HUD reduzido a um traço reto, e o mesmo gesto do fio no topo da tela repetido no topo do cartão.

O balão da fala do Jean quebra o raio no canto inferior direito (`rounded-2xl rounded-br-sm`) — o único elemento com assimetria proposital, apontando para quem falou.

### Named Rules

**A Regra do Raio Decrescente.** Quanto mais interno e mais técnico o elemento, menor o raio. Painel 16 → campo 12 → item 10 → cartão 8 → comando 6 → dado bruto 0. Um raio grande dentro de um raio pequeno nunca acontece.

## Components

### Status Line (componente-assinatura)

A linha do topo da tela. É o único elemento sempre presente e o mais importante do sistema.

- **Forma:** 320×2px, cantos inferiores de 3px, encostada na borda superior.
- **Repouso:** a cor do estado a 55% de opacidade (`color-mix`), sem brilho.
- **Intensa** (algo em andamento — falando, ouvindo, modo trabalho): 3px, cor sólida, brilho de 6px. Presença sem alarme.
- **Pulsante** (esperando você, erro, finalizou): animação `ilha-pulso` de 1,1s, oscilando entre 2px/55% e 4px/100% com brilho de 10px.
- **Hover:** 3px. Afordância de interface, independente e distinguível da cor de status.
- **Transições:** 160ms `ease` em `background`, `height` e `box-shadow`.

### Dropdown

- **Forma:** 420px de largura, raio 16px, fundo Vazio a 94%, 10px de padding, 6px entre itens.
- **Borda:** gradiente de 1px que vai de Ciano a 50% no topo até transparente aos 60% — a mesma técnica de máscara do anel achatado. Luz que cai de cima, não contorno.
- **Entrada:** `mikoshi-materializar` (0,32s) — condensa de desfocado e menor, nunca fade plano.
- **Itens:** raio 10px, fundo Grafite a 60%, texto Prata, 10×14px de padding. Hover leva a Ciano a 15% e o texto a branco. Ativo é Ciano a 22% com texto Ciano Claro. Desabilitado é opacidade 0,4.

### Buttons

- **Primário** (Enviar): Ciano Sólido, texto branco, raio 12px, 16×10px, peso 500. Hover clareia para `#0891b2`; desabilitado é opacidade 0,4. Existe um por tela.
- **Fantasma** (todo o cabeçalho): sem fundo, texto Cinza Discreto, forma de pílula, 10×4px. O hover é que traz fundo (Grafite a 70%) e texto Prata.
- **Destrutivo/interromper**: borda e fundo em vermelho profundo (`red-900` / `red-950` a 60%), texto `red-300`, pílula. Fica **acima** do campo, nunca no lugar do Enviar.
- **Confirmação** (PERMITIR / NEGAR): mono, raio 6px, 14×6px. PERMITIR é preenchido na cor do estado pendente; NEGAR é só borda em Ferro.

### Inputs

- **Campo de texto:** fundo Carvão, borda 1px Grafite, raio 12px, 16×10px, placeholder em `zinc-600`. O foco troca a borda para Ciano escuro (`cyan-700`) — sem anel, sem glow, sem deslocamento.
- **Caixas de seleção:** 12×12px, nativas, dentro de um `<label>` inteiro clicável com rótulo de 12px e `title` explicando a consequência.
- **Medidor de nível:** trilho de 8px de altura, raio pleno, fundo Grafite; preenchimento em Ciano quando há sinal e Cinza quando não há, com transição de 75ms.

### Tool Card (componente-assinatura)

O cartão de confirmação — o momento em que ela para e espera uma decisão.

- **Forma:** raio 8px, fundo Carvão a 70%, borda 1px Grafite, 12px de padding, e uma borda superior de 2px na cor do estado.
- **Estados:** pendente = Laranja de Espera; permitido = Verde Feito com selo `✓ PERMITIDO`; negado = Cinza Ocioso com selo `✗ NEGADO`.
- **Ordem de leitura, obrigatória:** nome da ferramenta em mono CAIXA ALTA → a explicação em prosa do que aquilo faz → o aviso "não dá para desfazer" com o motivo → só então o comando cru num `<pre>` de 6px, `max-h-48`, rolável. O Jean nega o que não entende, e decifrar PowerShell não é tarefa dele.

### Chips

- **Chip de dado** (modelo, contexto, fase): pílula, mono 12px, sem fundo, texto Cinza Rótulo, com `title` explicando de onde o dado veio.
- **Pastilha de fase:** pílula, mono, 8×2px. Concluída = Verde Feito sobre fundo da mesma cor a 18%; em curso = Dourado de Trabalho a 18% com `animate-pulse`; pendente = Grafite com texto Cinza Ocioso. *Dívida conhecida: o código ainda usa `emerald-900/300` e `amber-900/300` do Tailwind aqui — é a mesma divergência já corrigida no cartão de confirmação, e cai sob a Regra Uma Cor, Um Significado.*
- **Chip de sentido ativo** (vendo a tela, ouvindo o PC): violeta com anel de 1px, com ícone pulsando. Aparece só enquanto o sentido está em uso.

### Anel Achatado

O cabeçalho do painel não é uma fileira de botões: é o anel do HUD achatado numa tira. Fundo Carvão a 50%, forma de pílula, e no lugar do anel externo uma borda-gradiente de 1px (transparente → Ciano a 40% → transparente) desenhada com máscara. Entre os segmentos, no lugar dos ticks, divisores de 1px que desvanecem nas pontas. Novo item de cabeçalho entra **dentro** do anel, com divisor, nunca solto ao lado.

## Do's and Don'ts

### Do:

- **Do** deixar controle sem fundo em repouso (texto `#71717a`, forma de pílula) e trazer contraste só no hover. Discrição é requisito, não estilo.
- **Do** usar `mikoshi-materializar` (0,32s, `cubic-bezier(0.16, 1, 0.3, 1)`) para tudo que entra em cena. Fade plano não existe aqui.
- **Do** dar `title` a todo controle que tem consequência — o Jean decide sem abrir documentação.
- **Do** empilhar por tom (`#09090b` → `#18181b` → `#27272a`) quando precisar separar superfícies.
- **Do** explicar antes de mostrar o comando: prosa primeiro, dado bruto depois.
- **Do** medir antes de afirmar que algo é leve. O overlay em repouso custa ~87 MB e 0–1% de CPU porque isso foi medido, não estimado.

### Don't:

- **Don't** crescer a área interativa em repouso além dos 2px da borda. Isso rouba clique de jogo em borderless — já aconteceu.
- **Don't** introduzir um matiz novo sem verificar se o significado já tem dono, nem re-tingir vermelho e laranja com o tema dourado.
- **Don't** transformar isto num aplicativo de chat: sem avatar, sem balão para as respostas dela, sem "digitando…" com três pontinhos, sem foto no cabeçalho. Só a fala do Jean ganha balão.
- **Don't** fazer a ilha parecer uma janela do sistema: sem barra de título, sem minimizar/maximizar, sem moldura, sem menu.
- **Don't** acrescentar ficção científica decorativa — linha de varredura, grade hexagonal, ruído, texto randômico. Se gira, está dizendo algo (G1 §2).
- **Don't** criar superfície clara, tema claro ou cartão branco. Ela vive sobre o desktop escuro dele o dia inteiro.
- **Don't** pôr sombra em botão, cartão, chip ou campo. Sombra é só para painel que flutua sobre o desktop.
- **Don't** usar Share Tech Mono em prosa, nem Rajdhani em identificador, comando ou número.
- **Don't** abrir nada sozinho na tela. Pendência vira cor na linha; o painel só abre por gesto do Jean.
