# Mikoshi — G.11: a repaginada · Linha de Passos 🎛️

> A ilha muda de mundo visual sem mudar de leis. O fio de 2px, a âncora única no topo, uma cor um significado, Rajdhani para prosa e Share Tech Mono para dado, escuro sempre — tudo isso fica. O que muda é a matéria de que os painéis são feitos: de "vidro escuro flutuando" (raio 16, borda-gradiente ciano, pílulas) para **painel de máquina** — carvão fosco, serigrafia branca, LED como único brilho, e as fases da arquiteta como uma **fileira de dezesseis teclas** que atravessa o topo do palco.
> **Critério de aceite geral:** (1) o fio em repouso continua 2px e clique-através, medido; (2) com o palco aberto, o Jean vê de relance o que precisa dele (PENDÊNCIAS), o que ela está fazendo (O AGORA) e o que ficou represado (AVISOS), sem custo nem voz no palco; (3) a fileira de passos mostra as fases da atividade em curso com a luz-guia na fase atual e o tempo dela num mostrador; (4) o chat lê como conversa dela, não como app de chat — balão só para o Jean, leitura de máquina (turno · modelo · esforço · tempo) ao lado de cada resposta dela; (5) a mesa (web) continua funcionando com a mesma matéria; (6) custo em repouso inalterado (~87 MB, 0–1% CPU).

**Status:** direção escolhida pelo Jean em 2026-09-10 entre quatro (canvas: `claude.ai/code/artifact/f6bb1b74-…`). Nota dele aplicada na mesma data: *"custo hoje e voz são informações que não precisam estar disponíveis assim; dá para usar melhor essa parte da tela."*

## 0. O contrato da direção

**THESIS.** A Mikoshi é uma máquina de trabalho que o Jean opera de longe, por voz. O que ele precisa ver de relance é o que uma bateria eletrônica mostra: *em que passo estamos, quanto tempo esse passo está levando, e o que está esperando a minha mão.* Instrumentação (custo, latência, estado do TTS) mora no log e na mesa, nunca no palco.

**OWN-WORLD.** Painel de carvão fosco (`#1a1a1c`) com borda de 1px (`#2a2a2e`), serigrafia branca em Share Tech Mono caixa-alta com espaçamento largo, LED de 8px como único ponto de brilho. Teclas com borda inferior de 3px que *afundam* ao serem pressionadas (o único feedback de clique do sistema). Mostrador de sete segmentos em vermelho para tempo. Nada de vidro, nada de gradiente, nada de pílula. Raio máximo: 6px no painel, 4px na tecla/controle, 3px no mostrador, 12px só no balão do Jean.

**STORY.** O Jean leva o mouse ao fio → a vitrine se abre como uma gaveta do painel (pendências primeiro) → "abrir" → o palco: a fileira de passos atravessa o topo, a conversa no centro, a cabine e o espelho à esquerda, o trilho (pendências / o agora / avisos / régua) à direita. Ele aprova uma pendência no trilho sem rolar o chat. Esc fecha tudo, o fio volta.

**FIRST VIEWPORT.** Ao abrir o palco a coisa que se lê primeiro é a fileira de passos (a única linha ininterrupta da tela) e, logo abaixo à direita, o cartão laranja de PENDÊNCIAS se houver um. O chat é o corpo, não o rosto.

**FORM (seed 124d02ab · operate · signals-instruments-drum-machine-step-row).** Densidade de painel: muito dado em pouco espaço, cada dado com o seu rótulo serigrafado. Tipografia sem mudança de família: Rajdhani 400/600 para prosa, Share Tech Mono para dado, régua 22 (mostrador) / 15 (prosa do chat) / 14 (corpo) / 13 / 12 (pin) / 11 (chave) / 10 (serigrafia). Movimento: a luz-guia da tecla em curso pulsa **travada no relógio real** (a mesma `ilha-respirar` de 2s), o LED de "ao vivo" da cabine pisca só quando um quadro novo chega (já existe), `mikoshi-materializar` continua sendo a única entrada. Nada mais se move.

**FINISH.** Barra de rolagem fina em `#3f3f46`, seleção de texto em ciano a 30%, caret ciano, foco de teclado com anel de 1px ciano (nunca o azul do Chromium), numerais tabulares em todo dado em mono. Ícones: SVG inline de traço único (1.5px), nunca emoji — o 🎙👂🔊⚙🧹🤝⏹ do cabeçalho vira um conjunto de ícones desenhados.

## 1. O que muda, o que fica

| Peça | Antes (G7.8) | Agora (G11) |
|---|---|---|
| O fio | 2px, cores de estado | **Igual.** Intocado. |
| A vitrine (hover) | painel raio 16, borda-gradiente, pílulas | Mesmo conteúdo e ordem (pendências → o agora → cabine → atividade), na matéria de painel: raio 6, serigrafia, LEDs, e a atividade como uma fileira de passos compacta |
| O palco | véu + coluna de chat 760px + espelho/ajustes à esquerda + dock à direita | véu (igual) + **grade fixa de três colunas** (380 / centro / 416, 14px de calha, 48px de margem) com a **fileira de passos** atravessando o topo. Chat no centro. Cabine + espelho à esquerda. **Trilho** à direita. |
| Dock de atividade | fases em pastilhas + instrução + interromper | **Dissolve na ilha:** fases → fileira de passos; instrução + interromper → O AGORA. O componente continua existindo para a mesa. |
| Cartão de confirmação no chat | ToolCard inline no fluxo | No palco, o cartão mora em **PENDÊNCIAS** (trilho); no fluxo do chat fica só um marcador de uma linha ("pediu a sua confirmação · em PENDÊNCIAS"). Na mesa, o cartão continua inline. |
| Chips do cabeçalho (modelo, contexto do PC) | pílulas no anel achatado | Modelo · esforço vão para o **pin** de cada resposta e para a régua; o programa em foco / discreto vira um LED no cabeçalho do chat |
| Custo, estado da voz | chip/rodapé | **Saem do palco.** Custo fica no log e no espelho (linha `✓ terminou · US$`); o estado da voz vira LED (escuta) + medidor de nível no rodapé do chat. Ajustes continuam no painel de ajustes. |
| Ajustes | painel raio 16 à esquerda | Mesmo lugar e conteúdo, matéria de painel |
| Mesa (web) | três colunas com ilha.css + mesa.css | Continua; herda a matéria nova via ilha.css. Sem redesenho de layout. |

## 2. Tokens (a fonte única: `src/renderer/src/assets/main.css`)

```css
:root {
  --mk-vazio: #0c0c0e;        /* fundo mais escuro (mostrador, <pre>) */
  --mk-mostrador: #0a0a0b;
  --mk-painel: #1a1a1c;       /* carvão fosco: todo painel */
  --mk-painel-borda: #2a2a2e; /* borda de painel e divisórias */
  --mk-tecla: #232326;        /* tecla/chave em repouso */
  --mk-tecla-borda: #2f2f33;
  --mk-tecla-sombra: #141416; /* a borda inferior de 3px que afunda */
  --mk-cartao: #141416;       /* cartão dentro de painel */
  --mk-ferro: #3f3f46; --mk-ocioso: #52525b; --mk-discreto: #71717a;
  --mk-rotulo: #a1a1aa; --mk-prata: #d4d4d8; --mk-texto: #f4f4f5;
  --mk-ciano: #38c3f5; --mk-ciano-claro: #7df0ff; --mk-ciano-solido: #0e7490; --mk-ciano-fundo: #0a4f5f;
  --mk-verde: #34d17b; --mk-laranja: #ff8130; --mk-laranja-fundo: #a24d14; --mk-vermelho: #ff3b3b; --mk-dourado: #f2c94c;
  --mk-veu: rgba(0, 0, 0, 0.55);
  --mk-raio-painel: 6px; --mk-raio-tecla: 4px; --mk-raio-mostrador: 3px; --mk-raio-balao: 12px;
  --mk-prosa: 'Rajdhani', system-ui, 'Segoe UI', sans-serif;
  --mk-dado: 'Share Tech Mono', ui-monospace, Consolas, monospace;
}
```

Classes utilitárias compartilhadas (em `main.css`, usadas por ilha, chat e mesa): `.mk-painel`, `.mk-serigrafia`, `.mk-pin`, `.mk-led` (+ `.mk-led-verde|ciano|laranja|dourado|vermelho`), `.mk-chave` (+ `.mk-chave-primaria` laranja para PERMITIR, `.mk-chave-acao` ciano para Enviar, `.mk-chave-perigo` para interromper), `.mk-mostrador`, `.mk-tecla` (+ `.mk-tecla-ok`, `.mk-tecla-curso`).

O mockup de referência com todos os valores medidos: `Main.dc.html` no canvas (o mesmo HTML que o Jean aprovou).

## 3. Arquivos e posse (dois subagentes em paralelo, sem arquivo em comum)

**Agente A — a ilha (layout, vitrine, fileira, trilho):**

| Arquivo | Ação |
|---|---|
| `src/renderer/src/ilha/ilha.css` | Reescrita completa na matéria nova. Mantém TODOS os nomes de classe que `Espelho.tsx`, `Ajustes.tsx`, `DockAtividade.tsx`, `MiniaturaCabine.tsx` e `Mesa.tsx`/`mesa.css` usam (`.ilha-espelho*`, `.ilha-ajustes*`, `.ilha-dock*`, `.ilha-fase*`, `.cabine-miniatura*`, `.ilha-veu`, `.ilha-chat*`, `.ilha-zona*`, `.ilha-gatilho*`, `.ilha-cor-*`, `.ilha-linha-*`) — só o visual muda. O gatilho/fio: **zero mudança de geometria**. |
| `src/renderer/src/ilha/Ilha.tsx` | O palco vira a grade: `.ilha-palco` (fixed, inset 48px) com `grid-template-rows: auto 1fr` e `grid-template-columns: 380px minmax(0, 1fr) 416px`, calha 14px. Linha 1 (as três colunas): `<LinhaDePassos>`. Linha 2: coluna esquerda (`MiniaturaCabine` num painel "cabine" quando há quadro, `Espelho` quando `trabalho.apelido`, `Ajustes` por cima quando aberto), centro (`<App>`), direita (`<Trilho>`). `DockAtividade` sai da ilha (fica para a mesa). O chat recebe `pendenciasForaDoChat` e `contagemTurnos`? — não: App cuida dos seus dados; a Ilha só passa `pendenciasForaDoChat={true}`. |
| `src/renderer/src/ilha/LinhaDePassos.tsx` | **Novo.** Painel de topo: serigrafia `FASES · <projeto> · <título>` + pin `plano aprovado hh:mm` (se `atividade.estado` disser) à esquerda; `TEMPO DA FASE` + mostrador à direita. Fileira de **16 teclas** sempre (as fases preenchem as primeiras; o resto fica apagado e sem número); abaixo, os nomes das fases em pin (a em curso em dourado), truncados por `text-overflow`. Sem atividade: serigrafia `FASES · nenhuma atividade`, 16 teclas apagadas, mostrador com o tempo do turno atual (`turno-iniciado` → `turn-done`) ou `--:--`. Mais de 16 fases: as teclas escalam (`flex: 1 1 0`), nunca quebram. Tecla `ok` verde, `em-curso` dourada com `ilha-respirar`, `tentativa > 1` mostra `3·v2`. `title` em cada tecla com número, nome e tentativa. |
| `src/renderer/src/ilha/useRelogioDeFase.ts` | **Novo.** Marca `Date.now()` quando a fase em curso muda (número/tentativa) ou quando `turno-iniciado` chega; devolve `mm:ss` atualizado a cada 1s **só enquanto há algo correndo** (sem ticker em repouso — mesma disciplina do `useStatusLinha`). |
| `src/renderer/src/ilha/Trilho.tsx` | **Novo.** A coluna da direita, quatro painéis empilhados: **PENDÊNCIAS** (borda do painel em `#4a3018`, LED laranja, `N esperando você`; os `ToolCard` de `useVitrine().pendencias`; some inteiro quando vazio), **O AGORA** (LED da cor do status, `há mm:ss` do relógio; frase = `rotuloStatus`; se há instrução de fase em curso, ela entra aqui como a frase; pin `ferramenta · modelo · esforço · tentativa N`; a chave `interromper` de `useTrabalho().rodando` mora aqui), **AVISOS** (`flex: 1`; lista dos últimos 8 `lembrete-disparado` e `nota` com hora, LED dourado para lembrete, apagado para nota, vermelho para nota de erro; cabeçalho `N nesta sessão`, vazio = `nada ainda`. **Sem** o rodapé "ela fala isto quando você voltar" que o mockup tinha: o renderer não recebe os represados do main (`lembretesRepresados` em `index.ts` fica lá até a volta), então prometer isso na tela seria mentir — corrigido na inspeção de 2026-09-10), **RÉGUA** (uma linha: `MODELO <modelo>` · divisor · `CONTEXTO` barra segmentada de 10 blocos, verde até 60%, dourado até 80%, laranja acima, com `<tokens>k` ao lado; sem dado ainda = 10 blocos apagados e `—`). |
| `src/renderer/src/ilha/useVitrine.ts` | Ganha `esforco` (de `modelo-trocado`), `avisos: Array<{em, texto, tipo: 'lembrete' \| 'nota' \| 'erro'}>` (cap 8) e `usoContexto: {tokens, janela} \| null` (de `uso-contexto`). |
| `src/renderer/src/ilha/Vitrine.tsx` | Mesma ordem, matéria nova: cada zona vira uma seção com serigrafia; O AGORA com LED; ATIVIDADE com uma fileira de passos compacta (as mesmas `.mk-tecla`, altura 28px); rodapé `abrir a Mikoshi` como `.mk-chave` de largura total. |
| `src/renderer/src/ilha/DockAtividade.tsx` | Só re-skin leve via classes existentes (fica para a mesa). Pastilhas de fase viram `.mk-tecla` compactas. |

**Agente B — o chat, os componentes, o encanamento:**

| Arquivo | Ação |
|---|---|
| `src/renderer/src/assets/main.css` | Os tokens do §2 (já escritos), as utilitárias `.mk-*`, e o acabamento (§0 FINISH): `::selection`, `caret-color`, `:focus-visible`, scrollbar, `font-variant-numeric: tabular-nums` em `.mk-pin/.mk-mostrador/.mikoshi-mono`. Remove `.mikoshi-anel-achatado` e `.mikoshi-anel-divisor` (sem uso depois do cabeçalho novo) — confirmar com grep antes. |
| `src/renderer/src/App.tsx` | O chat na matéria nova. Prop nova `pendenciasForaDoChat?: boolean` (ilha passa `true`; mesa não passa). **Cabeçalho:** serigrafia `MIKOSHI` em ciano + pin `turno N` (conta `turno-iniciado`); à direita LEDs com serigrafia: `escuta` (verde quando `runtime.escuta`), `discreto` (dourado quando `contexto.discreto`), `pendência` (laranja quando há tool pendente); `BarraVoz` continua entre eles (re-skinada); a chave `fechar` (✕ desenhado) entra no cabeçalho — o botão flutuante `.ilha-chat-fechar` some (avisar A: a Ilha deixa de renderizar o botão; A remove a classe). **Corpo:** balão do Jean (`.mk-balao`: ciano a 14%, borda ciano a 28%, raio 12/12/4/12, máx 78%, alinhado à direita, ícone de microfone desenhado quando `porVoz`); resposta dela = linha com **pin** à esquerda (132px: número do turno em ciano, `modelo · esforço`, ferramentas usadas neste turno — nomes curtos, uma por linha, máx 3 —, e a duração `x,xs` quando o turno fecha) e a prosa (`Markdown`) à direita, 15px/1.55; cursor `▍` continua. Item `tool`: com `pendenciasForaDoChat`, vira uma linha `LED laranja + pin "pediu a sua confirmação · em PENDÊNCIAS, à direita"` que muda para `✓ permitido`/`✗ negado` ao resolver; sem a prop, o `ToolCard` inline como hoje. Notas: pin centralizado. **Rodapé:** medidor de nível (6 barras de 4px, verde `runtime.nivel`, apagadas em repouso), o campo (`.mk-campo`: fundo `#0f0f11`, borda painel, raio 4, placeholder `fale, ou escreva aqui`) e a chave `Enviar` (`.mk-chave-acao`). O `⏹ interromper` acima do campo vira `.mk-chave-perigo`. Estado vazio: pin centralizado `diga "Mikoshi" ou escreva aqui`. |
| `src/renderer/src/components/ToolCard.tsx` | Matéria de cartão-em-painel (`--mk-cartao`, borda painel, raio 4): nome da ferramenta em mono laranja 12px, descrição 14px prata, aviso "Não dá para desfazer" em rótulo, `<pre>` em mostrador, chaves PERMITIR (`.mk-chave-primaria`) / NEGAR (`.mk-chave`). Selos `✓ PERMITIDO` verde / `✗ NEGADO` ocioso. A borda superior de 2px colorida sai (o cartão agora vive dentro de um painel já rotulado). |
| `src/renderer/src/components/BarraVoz.tsx` | Sem emoji. Ícones SVG inline (mic, orelha/ondas para escuta, alto-falante, engrenagem, olho, monitor) de traço 1.5px, 14px, `currentColor`. Botão de falar = `.mk-chave` (vermelho-escuro quando gravando, com as barras de nível); escuta = `.mk-chave` com LED; mudo, ajustes = chaves fantasmas (sem fundo até o hover). Rótulos em pin. |
| `src/renderer/src/components/Icones.tsx` | **Novo.** Os SVGs acima + `IconeFechar`, `IconeVassoura` (nova conversa), `IconeAssumir`, `IconeParar`, `IconeMicrofone`. Um só `viewBox="0 0 16 16"`, `stroke-width="1.5"`, `stroke-linecap="round"`. |
| `src/renderer/src/components/Markdown.tsx` | Conferir que títulos, código e links usam os tokens (código em `--mk-mostrador`, link em ciano). |
| `src/renderer/src/ilha/Espelho.tsx`, `Ajustes.tsx` | Só trocar emoji por ícone (`🤝 assumir` → `<IconeAssumir/> assumir`). Classes intocadas (A re-estiliza). |
| `src/shared/types.ts` | `modelo-trocado` ganha `esforco: 'low' \| 'medium' \| 'high' \| null`; evento novo `{ kind: 'uso-contexto'; tokens: number; janela: number }`. |
| `src/main/agent.ts` | Emite `esforco` em `modelo-trocado` (já está em `this.esforcoAtual`); depois de cada `result`, se `this.q?.getContextUsage` existir, chama e emite `uso-contexto` com `total_tokens` e `JANELA_AUTOCOMPACT` (em `try/catch`, e loga `uso-contexto` uma vez por turno — sem quebrar o turno se o método falhar). |
| `src/main/mesa.ts` | Encaminha `uso-contexto` e o `esforco` para a mesa como faz com `modelo-trocado` (ver o `switch` na linha ~198). |
| `src/renderer/src/mesa/Mesa.tsx` + `mesa.css` | Só o que for preciso para não quebrar: `App` sem `pendenciasForaDoChat`; conferir que o cabeçalho novo cabe na faixa. Sem redesenho. |

**Regras para os dois:** (1) nada de `npm run dev` nem tocar no sidecar/app em execução — só `npm run typecheck` e `npm run build` (ou o equivalente do `package.json`); (2) o hook de design roda a cada edição: agir nos achados, e registrar exceção (`/impeccable hooks ignore-value`) só com motivo verdadeiro; (3) PT-BR em tudo, comentários no tom do código vizinho; (4) nenhum `box-shadow` além dos LEDs, do brilho da tecla em curso e do véu; (5) nenhum emoji como ícone; (6) medir: `git diff --stat` no fim e um parágrafo do que ficou de fora.

## 4. Roteiro de teste para o Jean

1. `npm run dev`. Em repouso: o fio de 2px, igual. Passar o mouse: a vitrine abre como painel de máquina (carvão, serigrafia, LEDs).
2. "abrir a Mikoshi": a fileira de 16 teclas atravessa o topo (apagada, `nenhuma atividade`), o chat no centro, o trilho à direita com O AGORA + AVISOS + a régua. Esquerda vazia (sem cabine, sem sessão).
3. Falar algo: o balão à direita; a resposta dela com o pin (turno, modelo · esforço, tempo).
4. Pedir algo que peça confirmação (`enviar_ao_claude_code`): o cartão aparece em PENDÊNCIAS (laranja), o chat mostra só o marcador; PERMITIR afunda ao clicar.
5. Com uma atividade do DKT em curso: as teclas acendem (verde as feitas, dourada pulsando a atual), o mostrador conta o tempo da fase, O AGORA mostra a instrução da fase e a chave interromper; o espelho à esquerda.
6. Esc fecha tudo; o fio continua 2px; cliques no jogo perto do topo continuam indo para o jogo.
7. Mesa (`https://…/mesa`): abre, conversa, cartão inline continua funcionando.

## 5. Como a inspeção foi feita (sem tocar no app aberto)

O Jean estava com a Mikoshi aberta, e matar o Electron quebra o áudio até reiniciar o Windows. A inspeção rodou num **Electron à parte, headless**, apontado para o bundle real (`npx electron-vite build` → `out/renderer`) servido por HTTP com `scripts/captura/duble-preload.js` no lugar do `window.mikoshi` (roteiro sintético: três turnos, uma pendência, atividade do DKT na fase 3, cabine, espelho). `scripts/captura/capturar.cjs` tira as fotos de repouso, vitrine, palco, hover e clique em PERMITIR, e foco no campo. As capturas ficam em `.impeccable/review/` (ignorado pelo git).

O que a primeira rodada pegou, e foi corrigido antes do commit: os itens da grade do palco pintavam **atrás** do véu (`position: fixed` irmão de itens estáticos) — PERMITIR fechava o palco; o pin a 2,4:1 de contraste; a régua de contexto toda laranja em vez de VU; "tempo da fase" sem fase; um rodapé em AVISOS prometendo represados que o renderer não recebe.
