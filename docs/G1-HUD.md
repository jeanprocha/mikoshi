# Mikoshi — G.1: HUD ✨

> A presença visual da Mikoshi: um núcleo vivo, sempre à vista, que mostra o que ela está fazendo — ouvindo, pensando, falando, olhando a tela, esperando você — sem nada para clicar. Orgânico, de outro mundo, na pegada do Jarvis.
> **Critério de aceite:** o orb fica no canto da tela o dia inteiro sem incomodar; reage em menos de 100 ms à sua voz e à dela; você sabe de relance se ela está ocupada, usando um sentido ou esperando uma decisão sua; custa menos de 3% de GPU e ~100 MB; e **nunca aparece na própria visão dela** (`ver_a_tela`).

**Status:** etapas 4.2–4.5 implementadas e 4.6/4.7 parcialmente (2026-08-22) — ver §9. **Falta a confirmação visual do Jean**: o app está rodando, mas não consegui tirar uma screenshot real para conferir (§9.4).

**Status (histórico):** planejado em 2026-08-22 · **Base:** spike de viabilidade rodado e medido (§1); voz, sentidos, roteador e orçamento prontos — todos viram sinais visuais aqui.

## 0. Por que este é "o principal"

Tudo que a Mikoshi faz hoje acontece dentro de uma janela de chat. Ela decide sozinha quando ouvir o PC, quando olhar a tela, quando subir de modelo, quando travar no Haiku — e o princípio do projeto é que o Jean **veja acontecendo**, porque é isso que torna a autonomia dela confiável em vez de assustadora. O HUD é a forma honesta disso: não decoração, e sim a janela para o que ela está fazendo agora.

O designer dos HUDs do Homem de Ferro e dos Vingadores, Jayse Hansen, resumiu a diferença entre interface de filme e interface real: no filme você precisa *"show graphically what the computer is doing. Whereas, with real UI's, you're usually attempting to hide it."* A Mikoshi é o caso raro em que a regra do filme é a regra certa: mostrar graficamente o que ela está fazendo **é** o requisito.

## 1. O que o spike provou (medido, não lido)

Um Electron mínimo ([`docs/hud/spike/`](hud/spike/LEIA-ME.md), roda com `./node_modules/.bin/electron docs/hud/spike/main.cjs`): janela transparente, sem moldura, sempre no topo, clique atravessando, um shader WebGL2 de orb orgânico (ruído fbm deslocando a esfera + fresnel + anéis com ticks) rodando solto, e uma screenshot da própria tela com e sem proteção de captura.

| Pergunta | Resultado |
|---|---|
| Renderiza transparente, no topo, no Windows 11 26200, Electron 39? | Sim. Shader a **179 fps sem cap** (a 4060 Ti não sente). |
| Custo de GPU? | **1–9 % da GPU inteira** com o shader solto a 179 fps — a 60 fps fica na casa de 1–3 %. Irrelevante perto do Whisper/Kokoro. |
| Custo de RAM? | Processo renderer do overlay ≈ **100 MB**; GPU process já é compartilhado com a janela principal. |
| **Some da captura de tela?** | **Sim — verificado por imagem.** Sem `setContentProtection` o orb aparece na screenshot; com, some por completo. `ver_a_tela` usa o mesmo `desktopCapturer` (`percepcao.ts:86`), então o HUD nunca entra na visão dela. |
| Clique atravessa? | `setIgnoreMouseEvents(true, { forward: true })` aceito sem erro; **não foi automatizado** — confirmar a olho (§7). |
| Transparência sobre conteúdo real? | **Não comprovada**: o resto da tela saiu preto nas duas capturas (monitor em repouso, provavelmente). Confirmar a olho. |

Duas consequências de desenho saíram daí: (1) **temos que limitar o fps nós mesmos** — janela transparente no Windows não está presa ao vsync, e 179 fps é desperdício puro; (2) a proteção de captura tem um bug conhecido depois de `hide()`/`show()` ([electron#29085](https://github.com/electron/electron/issues/29085)): a janela volta como retângulo preto na captura. **Nunca escondemos o overlay** — para "sumir", opacidade 0 ou mover para fora da tela; e reaplicamos `setContentProtection(true)` a cada `show` por segurança.

## 2. Direção visual — "orgânico, de outro mundo"

Hansen consultou pilotos de caça e disse que *"if you just started out to design something 'cool' in a HUD – you'd just end up with a bunch of circles and random text and I think it would just feel wrong."* O que faz parecer tecnologia de verdade é que **cada forma carrega um dado** e *"he knows where each piece of data lives and he can see at a glance whether it's OK."* Isso é o nosso norte: nada gira à toa; tudo que se move está dizendo algo.

### 2.1 O núcleo: o orb

A presença dela. Uma esfera que não é esfera — a superfície é deslocada por ruído simplex em 3D, com correntes de luz por dentro (fbm em camadas) e borda em fresnel que brilha. Respira em repouso, num período de 4–6 s, quase apagada. Cada estado muda parâmetros, não troca de objeto — a mesma coisa viva muda de humor:

| Estado | Sinal de origem | O que o orb faz |
|---|---|---|
| **repouso** | nenhum evento há >30 s | respiração lenta, brilho mínimo, anéis quase invisíveis, 10 fps |
| **acordou** (ouviu "Mikoshi") | `chamado` | contrai e acende em ~80 ms, um pulso no anel externo — o "oi?" visual |
| **escutando** | `gravando` + espectro do mic | superfície ondula com a sua voz (bandas graves deslocam mais), cor esfria para ciano-claro |
| **pensando** | turno em curso sem `text-delta` ainda | correntes internas aceleram, um segmento de arco gira — sem pulso de voz |
| **falando** | `voz-audio` + espectro da fala dela | pulsa com a voz dela (a "boca" do JARVIS Core: ondulação sincronizada ao áudio), núcleo vai a branco-quente |
| **usando um sentido** | `percepcao` | `ver_a_tela`: uma linha de varredura cruza o anel; `ouvir_o_pc`: ondas de sonar saindo do centro; `janela_ativa`: um tick rápido |
| **esperando você** (confirmação) | `tool-request` pendente | cor vira âmbar, pulso insistente no anel, micro-texto com a ação — clicar no orb abre o console no cartão. **É o estado mais importante**: hoje, com a janela escondida no tray, uma confirmação pendente é invisível |
| **trabalhando num projeto** | `trabalhar_no_projeto` | anel de progresso indefinido, cor mais densa |
| **modo econômico** | `orcamento.fracao ≥ 0,9` | dessaturado, brilho reduzido — ela "econômica" tem cara de econômica |
| **lembrete** | `lembrete-disparado` | expande, anel completa uma volta, toca junto com a fala |
| **erro / pânico** | `error` / `panico` | flash vermelho curto e colapso para repouso |

Prioridade quando coincidem: pânico > esperando você > erro > falando > escutando > sentido > pensando > trabalhando > acordou > repouso.

### 2.2 Os anéis: dado, não enfeite

Dois ou três anéis finos e concêntricos, contra-rotação lenta, com ticks. Cada um carrega um dado **em posição fixa** (para o olho aprender onde mora):

- **Arco do orçamento**: o anel externo se preenche com a fração do mês; muda para âmbar aos 80 %, vermelho aos 90 %. Já existe o dado (`orcamento`).
- **Ticks de sentidos**: três marcas pequenas que acendem quando o sentido correspondente está ativo.
- **Glifo do modelo**: uma letra em mono (H / S / O) no anel interno — troca com `modelo-trocado`, com o motivo no hover.
- **Escuta contínua**: um ponto que respira quando o wake word está ligado — um microfone sempre aberto precisa de um sinal claro de que está (princípio já escrito na UI atual).

### 2.3 Micro-texto: só quando significa algo

Tipografia mono condensada (§3), minúscula, aparecendo por 2–4 s e sumindo: a transcrição do que ela ouviu (como a Siri), a ferramenta em uso (`ver_a_tela`), a ação esperando confirmação. Hansen: *"everything is readable… all the text is related to the scene, and all the graphics had a purpose."* Nenhum texto aleatório.

### 2.4 Cor, profundidade, movimento

- **Cor**: ciano/teal como base (já é a marca da UI), branco-quente no núcleo quando fala, **âmbar** para "precisa de você", vermelho para pânico/erro, dessaturado no econômico. Decisão do Jean em §6 se quer o azul-reator + âmbar do filme em vez do ciano atual.
- **Profundidade**: orb, anéis e texto em planos diferentes com paralaxe sutil — inclinam ~3° na direção do mouse quando ele passa perto. Hansen mudou o HUD inteiro por causa do estéreo (*"once you put it in stereo, suddenly it would look like it was inside his face"*): profundidade é o que separa holograma de adesivo.
- **Movimento**: curvas exponenciais, nada linear; reações a eventos em <100 ms (voz é o laço central — atraso visual quebra a ilusão); entrada e saída "materializando" (partículas se juntam / se dispersam), nunca fade plano.
- **Som de interface** (opcional, §6): um chime curto ao acordar e ao pedir confirmação. JARVIS Core faz síntese procedural com Web Audio; aqui seria um sample de 200 ms, nada mais.

### 2.5 O console (janela atual) na mesma linguagem

A janela de chat continua existindo — é o "painel" onde as coisas longas acontecem (cartões de confirmação, respostas com detalhe, configurações). Ganha a mesma família tipográfica, os mesmos tons, cantos e linhas finas, e o cabeçalho vira uma versão achatada dos anéis (modelo, orçamento, sentidos em posição fixa). Clicar no orb traz o console; fechar o console devolve ao tray — o orb nunca some.

## 3. Arquitetura e pilha

### 3.1 Duas janelas, não uma

| Opção | Veredito |
|---|---|
| **Overlay separado ("presença") + console atual** | **Escolhida.** Overlay é transparente, sem moldura, clique atravessando, sempre no topo, não focável, fora da barra de tarefas — restrições hostis a uma janela de chat (sem redimensionar nativo, sem moldura, seleção de texto estranha). Separar mantém o chat normal e deixa o overlay obsessivamente leve. |
| Uma janela só, transparente, com o chat expandindo do orb | Rejeitada por isso mesmo; e o console já tem comportamento de tray e atalhos que não queremos reescrever. |
| Overlay em tela cheia desenhando anéis na tela toda (HUD do capacete) | Rejeitada como padrão — é o que Hansen chama de distrair do ator. Fica como **momento** opcional (varredura rápida quando ela "vê a tela"), §6. |

### 3.2 Processo principal — `src/main/hud.ts`

- Cria a `BrowserWindow` do overlay: `transparent`, `frame:false`, `alwaysOnTop` nível `'screen-saver'` (acima da barra de tarefas), `skipTaskbar`, `focusable:false`, `hasShadow:false`, `resizable:false`, `backgroundThrottling:false`; `setContentProtection(true)` no boot **e a cada show**; `setIgnoreMouseEvents(true, { forward: true })`.
- **Hotspot**: o renderer do overlay avisa "mouse sobre o orb" → `setIgnoreMouseEvents(false)`; ao sair, volta a `true`. Clique no orb → mostra o console. Arrastar pelo orb reposiciona; posição persiste em `config.json` (já existe, do orçamento) e é re-encaixada em `display-metrics-changed`.
- **Espelha os eventos**: o `emitToRenderer` de hoje passa a mandar `mikoshi:event` para as duas janelas. Nenhum evento novo de estado é necessário — `gravando`, `voz-audio`, `percepcao`, `tool-request`, `modelo-trocado`, `orcamento`, `panico`, `nota` já existem.
- **Sinais de áudio** (canal novo, `hud:sinal`, ~30 Hz): o console é o dono do microfone e da reprodução da fala; ele calcula e manda `{ mic: Float32Array(16), voz: Float32Array(16), pc: number }` para o main, que repassa ao overlay. 30 vezes por segundo, 33 floats — IPC trivial. O remetente usa o relógio de áudio/`setInterval`, **não** `requestAnimationFrame` (o console escondido no tray tem rAF estrangulado).
- **Desempenho**: o overlay regula o próprio fps — 60 ativo, 30 quando só respira, 10 após 30 s de repouso; pausa em `powerMonitor` `lock-screen`/`suspend`. DPR limitado a 1,5; bloom em meia resolução. Métricas (`app.getAppMetrics()` do renderer do overlay) vão para a auditoria a cada 5 min como `hud-desempenho`, para o critério de aceite ser verificável com dado, como o orçamento.

### 3.3 Renderer do overlay — `src/renderer/hud.html` + `src/renderer/src/hud/`

Segunda entrada do Vite (`rollupOptions.input` no `electron.vite.config.ts`), mesma CSP (`default-src 'self'`, sem inline script, fontes empacotadas). Arquivos previstos: `Hud.tsx` (composição e máquina de estados), `Orb.tsx` (malha + shader), `Aneis.tsx`, `Microtexto.tsx`, `sinais.ts` (suavização, bandas, decaimento), `estados.ts` (evento → estado, com a prioridade de §2.1), `preload` próprio expondo só `onEvent`, `onSinal`, `hoverOrb(bool)`, `abrirConsole()`, `moverPara(x,y)`.

### 3.4 Pilha (versões conferidas em 2026-08-22)

| Peça | Escolha | Por quê |
|---|---|---|
| 3D/shader | `three` 0.185 + `@react-three/fiber` 9.7 (exige React 19–19.2; temos 19.2.1) + `@react-three/drei` 10.7 | R3F deixa compor orb, anéis e texto como componentes com `useFrame`; shaders GLSL próprios para o orb — é onde mora o "alienígena", e nenhuma biblioteca entrega isso pronto |
| Bloom | `@react-three/postprocessing` 3.0 (`Bloom` simples, não `SelectiveBloom` — mais barato e basta: a cena inteira é o efeito) | O halo falso do spike funciona, mas bloom real em meia resolução dá o brilho de holograma sem o custo de desenhar à mão |
| 2D/DOM | `motion` 13 (ex-framer-motion) | micro-animações do micro-texto e do console; já é React 19 |
| Fontes | `@fontsource/share-tech-mono` + `@fontsource/rajdhani` (5.3), empacotadas | CSP é `default-src 'self'` — nada de Google Fonts em runtime. Mono para dado, condensada para rótulo. Orbitron só se quisermos um logotipo; em corpo de texto cansa |
| Rive | **não na v1** | estado da arte para animação vetorial autoral com máquina de estados, mas os anéis são **dirigidos por dado** (fração do orçamento, ticks) — mais simples em R3F/SVG do que editar no Rive. Revisitar se quisermos uma animação de entrada desenhada à mão |
| GSAP / Lottie | não | `motion` + `useFrame` cobrem; Lottie não é interativo |
| `electron-overlay-window` | não | resolve "grudar o overlay numa janela-alvo" (jogos); o nosso é avulso, o `BrowserWindow` puro basta |

## 4. Etapas

| Etapa | O que | Onde | Como se prova |
|---|---|---|---|
| **4.1 Direção visual em HTML** | Uma página com **3 direções** lado a lado, vivas (WebGL + CSS, sem build): (a) orb mineral — denso, facetado, luz interna; (b) orb plasma — fluido, véus de luz, mais "vivo"; (c) orb partículas — nuvem que se condensa (caminho do JARVIS Core). Mesmos estados simulados por botões. **Jean escolhe.** | `scratchpad` → depois `docs/hud/` | Jean olha e decide. Nada de código de produção antes disso |
| **4.2 Janela + encanamento** | `hud.ts`, preload, segunda entrada do Vite, eventos espelhados, hotspot, posição persistida, content protection, regulador de fps, métricas na auditoria. Orb placeholder (o shader do spike). | `main/hud.ts`, `renderer/hud.html`, `electron.vite.config.ts`, `index.ts` | teste automatizado da proteção de captura (o método do spike, reaproveitado); `hud-desempenho` no log; Jean confirma clique atravessando e transparência |
| **4.3 Sinais de áudio** | `AnalyserNode` na saída do `Reprodutor` (fala dela) e bandas do microfone (a partir dos quadros do worklet que já chegam); canal `hud:sinal` a 30 Hz; `sinais.ts` com suavização/decaimento. | `reprodutor.ts`, `gravador.ts`, `App.tsx`, `index.ts` | unitário em `sinais.ts` (bandas somam a energia, decaimento exponencial, sem NaN com silêncio) |
| **4.4 Orb de verdade** | R3F + shader da direção escolhida + bloom; máquina de estados ligada aos eventos com a prioridade de §2.1; reação <100 ms. | `hud/Orb.tsx`, `hud/estados.ts` | unitário em `estados.ts` (cada evento → estado; prioridade; volta ao repouso por tempo); medição de latência evento→frame no log |
| **4.5 Anéis e micro-texto** | Orçamento, sentidos, modelo, escuta contínua, transcrição, confirmação pendente — dados reais, posições fixas. | `hud/Aneis.tsx`, `hud/Microtexto.tsx` | Jean confere no uso; o arnês consegue disparar cada estado (já dirige a Mikoshi por script) |
| **4.6 Console na mesma linguagem** | Fontes, tons, cabeçalho "anéis achatados", cartão de confirmação e chips no mesmo desenho. | `App.tsx`, `components/*`, `main.css` | visual |
| **4.7 Polimento** | Paralaxe no hover, materializar/dispersar, repouso inteligente, ocultar sobre app em tela cheia (janela ativa já sai do `percepcao`), som opcional. | `hud/*`, `hud.ts` | visual + `hud-desempenho` dentro do orçamento |

Ordem: 4.1 → 4.2 → 4.3 → 4.4 → 4.5 → 4.6 → 4.7. A 4.1 é pequena e decide tudo; 4.2–4.4 são o núcleo e já entregam a presença viva; 4.5–4.7 são o que faz parecer de outro mundo em vez de "um orb". Estimativa: 4.1 meio dia; 4.2–4.4 dois dias; 4.5–4.7 dois dias.

## 5. Referências — o que aproveitar de cada uma

| Referência | O que tirar |
|---|---|
| [aguscruiz/voiceorb](https://github.com/aguscruiz/voiceorb) (MIT) | o modelo mental certo: **um** orb, quatro estados (idle/listening/thinking/speaking) mudando parâmetros de shader; FFT de 256 focando bandas médias (10–40) para voz; interpolação para não sacudir |
| [hnturk25/jarvis — JARVIS Core](https://github.com/hnturk25/jarvis) (MIT) | 9.300 partículas com shaders próprios, *"mouth-ripple vertex shaders"* dirigidos pelo áudio do TTS — é a referência para o estado **falando**; direção (c) da etapa 4.1 |
| [ElevenLabs UI — Orb](https://ui.elevenlabs.io/docs/components/orb) | orb de produção com estados de agente e entrada/saída de áudio; bom para calibrar "quanto reage" sem virar estroboscópio |
| [Codrops — 3D Audio Visualizer com Three.js, GSAP e Web Audio](https://tympanus.net/codrops/2025/06/18/coding-a-3d-audio-visualizer-with-three-js-gsap-web-audio-api/) | passo a passo de ligar `AnalyserNode` a uniforms |
| [Clicktorelease — vertex displacement com ruído](https://www.clicktorelease.com/blog/vertex-displacement-noise-3d-webgl-glsl-three-js/) | a técnica base da superfície orgânica |
| [Siri RE Shaders (iOS 27)](https://aaaa-zhen.github.io/siri-glsl/siri-wave.html) | aberração cromática e metaballs em GLSL puro — o "fluido" da direção (b) |
| [SmoothUI — Siri Orb](https://smoothui.dev/docs/components/siri-orb) | *"loud audio tightens the gradient, which reads as the orb focusing"* — a contração ao escutar |
| [Jayse Hansen em Pushing Pixels](https://www.pushing-pixels.org/2012/06/01/the-craft-of-screen-graphics-and-movie-user-interfaces-conversation-with-jayse-hansen.html) · [The Next Web](https://thenextweb.com/news/jayse-hansen-on-creating-tools-the-avengers-use-to-fight-evil-touch-interfaces-and-project-glass) | os princípios de §2: tudo legível e com propósito, dado em posição fixa, profundidade real, *"what distracted vs what enhanced"* |
| [HUDS+GUIS — Avengers](https://www.hudsandguis.com/home/2013/05/15/the-avengers) · [Iron Man 3 process reel](https://www.hudsandguis.com/home/2013/05/28/iron-man-3-hud-gfx-process-reel) | vocabulário visual: retículas, arcos, leituras, wireframes, a "prateleira" como âncora |
| [cam-hm/jarvis](https://github.com/cam-hm/jarvis) · [harsh-raj00/my-jarvis](https://github.com/harsh-raj00/my-jarvis) · [openclaw-jarvis-ui](https://github.com/jincocodev/openclaw-jarvis-ui) | o que **não** fazer: painéis cheios de widgets, cada um girando — é o *"bunch of circles and random text"* |
| [Electron — BrowserWindow](https://www.electronjs.org/docs/latest/api/browser-window) · [#29085](https://github.com/electron/electron/issues/29085) · [#23042](https://github.com/electron/electron/issues/23042) | `setContentProtection` → `WDA_EXCLUDEFROMCAPTURE` no Win10 2004+; o bug pós-`hide()`; clique-através só com `setIgnoreMouseEvents` |
| [R3F v9 / React 19](https://r3f.docs.pmnd.rs/tutorials/v9-migration-guide) · [react-postprocessing](https://github.com/pmndrs/react-postprocessing) · [100 dicas de desempenho Three.js](https://www.utsubo.com/blog/threejs-best-practices-100-tips) | compatibilidade e orçamento de GPU |
| [Rive vs Lottie 2026](https://unicornicons.com/learn/rive-vs-lottie) · [Fontsource](https://fontsource.org/fonts/share-tech-mono) · [fontes futuristas](https://madegooddesigns.com/futuristic-fonts/) | por que Rive fica para depois; fontes empacotadas |

## 6. Decisões do Jean (2026-08-22)

1. **Onde e que tamanho**: canto superior direito, ~220 px, arrastável — **sim**.
2. **Quanto HUD**: só presença (orb + anéis + micro-texto) e console na mesma linguagem — **o recomendado**. Nada de momentos de tela cheia.
3. **Cor base**: **azul-reator + acento quente** (ouro / âmbar / laranja), em vez do ciano atual. Paleta em [`hud/direcoes.html`](hud/direcoes.html): núcleo `#EAFBFF`, azul-claro `#7DF0FF`, azul `#38C3F5`, azul-profundo `#1A5FE0`, sombra `#071326`; quente ouro `#FFC857`, âmbar `#FFA62B`, laranja `#FF7A1A`; perigo `#FF3B3B`.
4. **Som de interface**: **sim** — chime curto ao acordar e ao pedir confirmação, só nesses dois.
5. **Etapa 4.1**: **"pode ser"** → feita: [`docs/hud/direcoes.html`](hud/direcoes.html), três direções vivas lado a lado, os onze estados por botão, áudio sintético para escutar/falar, chime, anéis com dado em posição fixa, paralaxe no hover, ciclo automático.
   - **Iteração 1** (A mineral / B plasma / C partículas): Jean descartou A e B — *"pense algo diferente, fora do comum"*. Lição: duas das três eram variações de "esfera com shader"; não era variedade de verdade.
   - **Iteração 2** (D cimática / E íris / C partículas): as duas novas **não são esfera**. **D** é uma membrana vibrante — figuras de Chladni, o som literalmente vira forma; cada estado tem a sua figura (anéis concêntricos ao ouvir o PC, pétalas ao olhar a tela, caos no pânico) e a voz muda os modos. **E** é um anel **oco** de 160 filamentos de luz em 3D (linhas instanciadas, não pontos): contrai como pupila ao escutar, vira forma de onda circular ao falar, se espalha em precessão ao pensar — o desktop aparece pelo meio. Jean: *"mantém o E e me mostra as outras opções"*.
   - **Iteração 3** (E íris / F nebulosa / G enxame) — **atual**. **F** é um vórtice de fumaça de tinta com rotação diferencial (o centro gira mais rápido e abre braços espirais logarítmicos) e um olho no meio: ondas ao ouvir o PC, camada contra-rotante ao pensar, estrias radiais com a voz ao falar, braços rasgados no pânico. **G** é comportamento **emergente de verdade**: 420 agentes com regras de cardume (coesão, separação, alinhamento, vórtice) simulados no CPU a cada quadro, com rastros — ninguém desenha a forma, ela nasce das regras: apertam numa bola ao escutar, circulam numa órbita ao pensar, pulsam com a voz ao falar, dispersam no pânico e voltam sozinhos. Dois bugs pegos na tela antes de entregar: o eixo do vórtice era vertical e a órbita aparecia como uma linha (vista de lado); e em "pensando" o vórtice vencia a coesão e o enxame espiralava para fora da tela — é física (órbita exige força centrípeta ∝ v²/r), resolvido com coesão maior, velocidade menor e uma parede macia. Jean: *"gostei da F e tive uma ideia: algo parecido, só que mais baseado no visual do buraco negro de Interstellar — Gargantua. Gere 6 variantes."* A iteração 3 (E/F/G) ficou preservada em [`hud/direcoes-iteracao3-iris-nebulosa-enxame.html`](hud/direcoes-iteracao3-iris-nebulosa-enxame.html); A–D não foram guardados (nada do HUD foi commitado ainda; os shaders estão descritos aqui e são rápidos de refazer).
   - **Iteração 4 — Gargantua** (atual, [`hud/direcoes.html`](hud/direcoes.html)). Referência estudada: o still do filme (sombra preta com o anel de fótons finíssimo colado nela; disco fino quase de lado cruzando na frente como faixa branco-dourada; o grande arco lenteado por cima e o arco fino por baixo; paleta creme/âmbar; textura em véus) e as fontes técnicas — [Physics World](https://physicsworld.com/a/decoding-the-dark-arts-of-interstellars-black-hole/), [CERN Courier](https://cerncourier.com/a/building-gargantua/), [o paper do DNGR](https://iopscience.iop.org/article/10.1088/0264-9381/32/6/065001) — que confirmam o que reproduzir: a **geometria** (lente, halo duplo, sombra) é o que importa; cor e Doppler o filme simplificou de propósito ("geometria preservada sobre fotometria"). **Implementado de verdade, não fingido**: cada pixel é um raio integrado pela geodésica nula de Schwarzschild (`d' = −1,5·h²·p/r⁵`, a equação de Binet em 3D; M=1, horizonte 2, esfera de fótons 3); o halo, o arco duplo e o anel de fótons **emergem da física** — não são desenhados. As seis variantes saem do **mesmo shader** mudando seis números: inclinação da câmera, sombra opaca/vazada, paleta, Doppler, espessura do disco (a nebulosa F vira o disco de fumaça), jato polar. **1 Clássica** (a do filme: 8,6°, quente, Doppler sutil) · **2 Reator** (mesma geometria, azul-reator; quente fica só para "esperando você") · **3 Vazada** (sombra transparente — o desktop aparece pelo buraco; só faz sentido como overlay) · **4 Olho** (72°, face-on: o disco vira íris, o anel de fótons a pupila; lê bem pequeno) · **5 Doppler** (26°, a física que o filme tirou: lado que vem azul-branco, lado que vai âmbar-vermelho — as duas paletas unidas pela física) · **6 Acreção** (a F sendo sugada: disco espesso de fumaça em espiral por cisalhamento kepleriano). Estados: escutando aperta o disco contra o horizonte; pensando gira mais rápido; falando pulsa a borda interna com a voz e dispara um jato polar; ouvindo o PC manda ondas pelo disco para dentro; esperando você vira quente e o anel pulsa; pânico rasga o disco. Dois acertos na tela antes de entregar: o campo de visão saiu apertado (sombra com 70% do palco, disco cortado — fator da projeção errado, corrigido para ~40%); e a Vazada sobre fundo preto não provava nada — ganhou um fundo visível atrás, só nela. Custo: seis ray-marchers de 120 passos a DPR 1 rodam lisos no painel; no HUD real seria um só.
   - **Veredito do Jean sobre a iteração 4:** *"horríveis, todos — parece amador, tudo pixelizado"*. Justo: para rodar seis ray-marchers ao mesmo tempo eu cortei para DPR 1 sem antialias, e a integração em 120 passos deixa bandas nas bordas finas (disco, anel de fótons) — exatamente onde o olho vai. Ficou com cara de protótipo cru. Lição para a 4.4: a qualidade de borda é o que separa "produto" de "demo"; resolução cheia, antialias e (se for ray-march) passo adaptativo fino perto das bordas não são opcionais. A página ficou guardada em [`hud/direcoes-iteracao4-gargantua.html`](hud/direcoes-iteracao4-gargantua.html) só como registro.
   - **Decisão: F · NEBULOSA, "por agora"** (Jean, 2026-08-22). [`hud/direcoes.html`](hud/direcoes.html) agora mostra só a F — grande e, ao lado, no **tamanho real do HUD** (220 px) sobre um fundo claro, em resolução cheia com antialias: se não ler ali, não lê no uso. É a referência visual da etapa 4.4.

## 7. Riscos

| Risco | Mitigação |
|---|---|
| Transparência e clique-através não foram confirmados a olho (desktop saiu preto na captura). | Primeira coisa da etapa 4.2 é você olhar. Se a transparência falhar no driver, fallback: cápsula opaca arredondada (`backgroundMaterial: 'acrylic'`, Win11 22H2+) — perde o "flutuando", mantém tudo o resto. |
| Clique-através regride entre versões do Electron (já aconteceu: #23042, #52456 no Linux). | Fixar versão; teste de fumaça manual no checklist de upgrade. |
| Proteção de captura vira retângulo preto depois de `hide()`/`show()` (#29085). | Nunca esconder; opacidade 0 / fora da tela; reaplicar `setContentProtection(true)` após cada `show`. Teste automatizado reaproveitando o spike. |
| Overlay em cima de jogo/vídeo em tela cheia incomoda. | Etapa 4.7: ocultar quando a janela ativa está em tela cheia (já lemos a janela ativa). Até lá: arrastar para o canto ou Ctrl+Alt+P. |
| GPU dividida com Whisper/Kokoro. | Medido: 1–9 % solto a 179 fps. Com cap a 60/30/10 e bloom em meia resolução, fica abaixo de 3 %. `hud-desempenho` no log vigia. |
| +~100 MB de RAM (PLANEJAMENTO §11). | Aceito; único processo novo. Só revisita Electron vs Tauri se isso incomodar de verdade. |
| Distrair em vez de ajudar — Hansen: *"what distracted you from the actor's performances vs. what enhanced"*. | Repouso quase invisível e a 10 fps; nada se move sem dado; modo "discreto" (só o orb, sem anéis) a um clique. |
| Duas janelas, dois renderers: estado divergir. | Overlay é **só leitor** dos mesmos eventos que o console já recebe; não tem estado próprio além de animação. |

## 8. Fora deste plano

- Instalador (G.2) — bloco próprio.
- Avatar/face de partículas estilo JARVIS Core — direção possível **depois** do orb; começar pela face é pular a etapa em que o orb vira uma presença que o Jean reconhece.
- HUD em mais de um monitor; temas alternativos; editor de aparência.
- Overlay grudado numa janela-alvo (jogos) — não é o nosso caso.

## 9. O que foi construído (2026-08-22, "execute todo o plano")

### 9.1 Etapas concluídas

| Etapa | Status | Onde |
|---|---|---|
| 4.2 Janela + encanamento | ✅ | `main/hud.ts`, `main/hudConfig.ts`, `preload/hud.ts`, `renderer/hud.html`, `electron.vite.config.ts` (build de dois preloads e duas páginas) |
| 4.3 Sinais de áudio | ✅ | `audio/gravador.ts` (proxy grave/agudo por taxa de cruzamento por zero), `audio/reprodutor.ts` (`AnalyserNode` de verdade na fala dela), `App.tsx` (intervalo de 30 Hz) |
| 4.4 Orb de verdade | ✅, **sem R3F** — ver §9.2 | `hud/Orb.tsx`, `hud/orbShader.ts`, `hud/estados.ts`, `hud/sinais.ts` |
| 4.5 Anéis e micro-texto | ✅ | `hud/Aneis.tsx`, `hud/Microtexto.tsx` — orçamento, sentidos, modelo, escuta contínua, transcrição, ação pendente: todos dados reais, não simulados |
| 4.6 Console na mesma linguagem | 🟡 parcial | fontes (Rajdhani/Share Tech Mono) e classe `.mikoshi-mono` aplicadas ao título, chip de modelo, chip de orçamento e rodapé de custo. **Não fiz**: cartão de confirmação redesenhado, cabeçalho como "anéis achatados" — ficaria maior do que cabia neste turno |
| 4.7 Polimento | 🟡 parcial | feitos: paralaxe no hover, fps regulado (60/30/10), chime, reencaixe automático se o monitor mudar. **Não fiz**: materializar/dispersar na transição, ocultar sobre app em tela cheia |

### 9.2 Desvio de arquitetura: sem three.js/R3F/postprocessing

O plano original (§3.4) previa `three` + `@react-three/fiber` + `@react-three/drei` + `@react-three/postprocessing` para o orb. **Não usei nenhum.** Motivo: a direção F · Nebulosa é um efeito 2D por natureza (um shader que calcula tudo em espaço de tela, sem malha 3D de verdade) — a "profundidade" do plano vem da inclinação por CSS 3D (`transform-style: preserve-3d`, já em `docs/hud/direcoes.html`), não de uma cena three.js. Reescrever esse shader já aprovado dentro de um `ShaderMaterial` do R3F, sob o mesmo prazo em que uma tentativa anterior (Gargantua) saiu "pixelizada e amadora" na avaliação do Jean, era arriscar perder de novo uma qualidade que já estava certa — por causa de uma biblioteca nova, não por causa do desenho. Fiquei com WebGL2 puro (a mesma classe de motor do `direcoes.html`, portada para `Orb.tsx` com `useImperativeHandle`, desenho fora do ciclo de render do React). `three`/R3F/`postprocessing`/`motion` **não foram instalados** — só `@fontsource/rajdhani` e `@fontsource/share-tech-mono` entraram no `package.json`. Se um dia quisermos um orb que seja de fato uma malha 3D (ex.: girar em torno de um eixo real, não só inclinar), revisitar R3F faz sentido; para a Nebulosa, não fazia diferença que justificasse o risco.

### 9.3 Simplificações e decisões que o plano não fechava

- **Sinal de áudio**: o plano falava em `{ mic: Float32Array(16), voz: Float32Array(16), pc: number }` (espectros de 16 bandas). O shader da Nebulosa só consome `nivel`/`grave`/`agudo` (três números), então o pacote real é `SinalAudio = { nivel, grave, agudo }` — mais simples, mesmo efeito. O microfone usa um proxy barato (taxa de cruzamento por zero, sem FFT, porque o worklet só entrega o quadro cru); a fala dela usa um `AnalyserNode` de verdade (a Web Audio já faz de graça).
- **Modo econômico não é um estado**: o §2.1 original listava "modo econômico" na tabela de estados. Na implementação virou um **modificador** (dessatura + reduz energia por cima do estado atual) — ela pode estar "escutando" e "econômica" ao mesmo tempo, e forçar isso a ser um estado exclusivo perderia essa composição.
- **Prioridade final**: pânico > esperando você > erro > lembrete > falando > escutando > vendo a tela > ouvindo o PC > pensando > trabalhando > acordou > repouso. O plano não fechava onde entrariam "erro", "lembrete" e "trabalhando" — essa é a ordem que ficou, com "acordou" propositalmente baixo (§2.1 original já dizia isso): ela cede lugar assim que algo de verdade acontece, em vez de travar a tela com o pulso de "oi?".
- **Cinco eventos novos** em `MikoshiEvent` (nenhum existia antes): `turno-iniciado` (para "pensando" aparecer antes do primeiro token), `acordou`, `ouvindo-voce`, `falando-mikoshi`, `escuta-continua`, `lembrete-disparado`. Todos espelhados para as duas janelas via `emitToRenderer`.
- **`hud.json` separado de `config.json`**: a posição do HUD não entra no `config.json` do orçamento — dois donos escrevendo o mesmo arquivo sem saber da chave um do outro apaga dado (o mesmo risco que o orçamento já preveniu com um arquivo por dono).

### 9.4 Verificação — o que deu para confirmar e o que não

- ✅ `npm run typecheck` limpo; eslint sem erros novos (os 5 "Cannot access refs during render" em `App.tsx` já existiam antes desta sessão — não são meus).
- ✅ 21 testes unitários de `estados.ts`/`sinais.ts` (prioridade, reversão por tempo, modo econômico como modificador, decaimento de áudio, ausência de NaN mesmo com `dt` inválido).
- ✅ App sobe sem erro no stderr; testado com o arnês em pelo menos 4 turnos reais (ferramenta reversível, comando irreversível negado duas vezes, tool-request/tool-resolved) — **zero erros de console no overlay** (`hud-console` no log, adicionado nesta sessão especificamente para isto: a janela é invisível de propósito, sem isso um erro de JS ali não apareceria em lugar nenhum).
- ⚠️ **Uma vez, não reproduzida**: dois `hud-console` de `"AudioContext encountered an error from the audio device"`, sem nenhum evento correspondente no log — meu palpite é uma falsa detecção de wake word pelo microfone real (o app não estava em modo silencioso), não algo causado pelo meu código; tentei reproduzir direto via `tool-request` pelo arnês e não aconteceu de novo. Protegido com `try/catch` de qualquer forma (silêncio é melhor que travar por causa de um chime).
- ❌ **Não confirmei visualmente por screenshot.** Tentei capturar a tela (mesmo método do spike) e veio 100% preta — **testei com e sem o app rodando, e as duas vieram pretas**, o que descarta o meu código como causa: era o monitor em standby, não um bug. **Mas o próprio uso do Jean confirmou o essencial**: o arquivo `~/Mikoshi/hud.json` apareceu com `{x: 4259, y: 675}` — coordenada no segundo monitor (DISPLAY2 começa em x=2560). Ele arrastou o orb. Isso prova de uma vez que a janela aparece, é visível no lugar certo, o hotspot pega o mouse, o arraste percorre renderer → IPC → `setPosition` → gravação debounced, e a posição sobrevive a reinícios. O que ainda depende só do olho dele: se o visual convence no tamanho real e se incomoda no uso diário.

### 9.6 Vazamento de memória encontrado e corrigido pela própria telemetria

O `hud-desempenho` (§9.1) foi criado para o critério de aceite virar dado — e pegou um problema real na primeira noite:

| | antes da correção | depois |
|---|---|---|
| 00:01 → 00:21 | 179 → 203 MB, **subindo ~1,2 MB/min** (monotônico) | — |
| 00:27 → 00:32 | — | **113 → 112 MB, estável** |

**Causa**: o laço chamava `setMicroTexto`/`setSnapshot` a cada 90 ms, e `snapshot()` devolve um objeto novo sempre — referência nova, então o React re-renderizava 11×/s mesmo com o HUD parado, recriando os ~60 elementos SVG dos anéis à toa.

**Correção** (`Hud.tsx`, `Aneis.tsx`): devolver o valor anterior no `setState` quando nada mudou (o React desiste do re-render), coordenadas dos ticks/segmentos pré-computadas no módulo em vez de a cada render, e `memo` no `Aneis`. Resultado: memória plana em ~112 MB, dentro do alvo de "~100 MB" do critério de aceite, e CPU em 0,5%.

Ressalva honesta: uma primeira medição minha somava **todos** os renderers (filtro largo demais) e mostrava 486 → 651 MB — número que não isola o HUD e não serve de conclusão. O renderer do console está em 323 MB (histórico de chat + modo dev); é pré-existente, não veio do HUD, e fica anotado como coisa a olhar noutro momento.

### 9.5 Arquivos novos

`src/main/hud.ts`, `src/main/hudConfig.ts`, `src/preload/hud.ts`, `src/preload/hud.d.ts`, `src/renderer/hud.html`, `src/renderer/src/hud/{Hud,Orb,Aneis,Microtexto}.tsx`, `src/renderer/src/hud/{estados,sinais,orbShader,main}.ts{,x}`, `src/renderer/src/hud/hud.css`.
