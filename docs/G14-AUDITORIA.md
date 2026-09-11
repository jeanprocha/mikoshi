# G.14 — Auditoria só-leitura do frontend (2026-09-11)

> Produzida por um agente sem permissão de escrita, a partir de `docs/G14-REVISAO-DO-FRONTEND.md` §1–§2 e do `DESIGN.md`. Contrastes medidos com composição alpha (script Node); régua WCAG: ≥4,5:1 para texto; 3–4,5 só para rótulo ≥18px (ou ≥14px bold) e ícone; <3 reprova. Um rótulo em Share Tech Mono 10–11px normal **não** entra na exceção.

## 1. Contraste, medido

| # | Par | Razão | Veredito |
|---|---|---|---|
| 1 | Cinza Rótulo `#a1a1aa` / Painel `#1a1a1c` (pin) | 6,78:1 | OK |
| 2 | Cinza Rótulo / Cartão `#141416` | 7,18:1 | OK |
| 3 | Cinza Discreto `#71717a` / Painel | 3,60:1 | falha para texto <18px |
| 4 | Cinza Ocioso `#52525b` / Campo `#0f0f11` (placeholder) | 2,48:1 | **REPROVA** |
| 5 | Cinza Ocioso / Painel (selo "✗ negado", "estacionado", abas inativas do espelho) | 2,03–2,25:1 | **REPROVA** |
| 6 | Ferro `#3f3f46` / Tecla `#232326` (número da tecla apagada) | 1,50:1 | **REPROVA** (grave) |
| 7 | Prata `#d4d4d8` / Tecla | 10,60:1 | OK |
| 8 | Branco de Serigrafia @0,8 / Painel | 9,13:1 | OK |
| 9 | Branco de Serigrafia @0,8 / Cartão | 9,54:1 | OK |
| 10 | chave-perigo `#fca5a5` / `#2a1a1a` | 8,77:1 | OK |
| 11 | chave-primaria `#1a0d04` / Laranja | 7,65:1 | OK |
| 12 | tecla-ok Verde / `#1d2a22` | 7,50:1 | OK |
| 13 | tecla-curso Dourado / `#2e2913` | 9,17:1 | OK |
| 14 | chave-acao branco / Ciano Sólido | 5,36:1 | OK |
| 15 | Balão `#e6f8ff` / fundo do balão sobre Painel | 12,27:1 | OK |
| 16 | Serigrafia laranja / Painel e Cartão | 6,98–7,39:1 | OK |
| 17 | Ciano de Sinal / Painel (ícone ativo da dock) | 8,52:1 | OK |

Achados:
- **18** `assets/main.css:335-337` `.mk-campo::placeholder` — alta — 2,48:1. Subir para Cinza Rótulo.
- **19** `DESIGN.md` — média — a regra "Cinza Ocioso = placeholder" ficou para trás da correção que o pin já recebeu. Trocar o token do placeholder para Rótulo em `main.css:336` e no DESIGN.md.
- **20** `assets/main.css:184-198` `.mk-tecla` (Ferro sobre Tecla) — alta — 1,50:1: as teclas vazias são invisíveis (confirmado na captura). Subir para Discreto…
- **21** …e mesmo assim continua <4,5. A correção de verdade é a trilha de pontos da §3 do plano, que não desenha 11 teclas vazias.
- **22** `App.tsx:872` ("✗ negado"), `espelho.css:124`/`:86` (estacionado/vazio), `espelho.css:35` (`.mk-espelho-aba` inativa: EXECUÇÃO/DOCUMENTO) — alta — Ocioso sobre Painel. Abas inativas do espelho são navegação: subir para Rótulo.
- **23** `ilha.css:711` (`.ilha-ajustes-secao-titulo`), `:802`/`:781` (`.ilha-dock-secao-titulo`/`.ilha-dock-titulo`) — média — usar `.mk-serigrafia`.
- **24** `ilha.css:692` ("AJUSTES") e `main.css:381-385` (`.mk-aba-titulo` inativa) — média — Discreto 3,24–3,60:1: subir para Rótulo.
- **25** `main.css:316` `.mk-chave-fantasma` só com ícone — passa (≥3:1 para ícone). Registrado para deixar explícito que o mesmo token é certo num contexto e errado no outro.
- **26** `documentos.css:188` `.mk-documento-pdf-numero` — baixa — Discreto; subir.

## 2. Cursor

Não há regra global de `cursor: pointer`; cada classe declara a sua (20+ ocorrências).
- **27** `components/SeletorMicrofone.tsx:48-59` — alta — botões da lista de microfone sem cursor.
- **28** `assets/main.css` — média — acrescentar `button:not(:disabled), [role='button']:not([aria-disabled='true']) { cursor: pointer }` e `:disabled { cursor: default }` global.
- **29** `App.tsx:685` aba de documento ativa `disabled` — baixa — conferir se não fica com mãozinha.
- **30** `documentos/visualizadores/*.tsx` — checagem pontual de `div onClick` sem cursor.

## 3. Foco, hover, ativo

| Classe | Hover | `:focus-visible` | `:active` afunda | Nota |
|---|---|---|---|---|
| `.mk-chave` e variantes | não | global (`main.css:71-77`) | sim (`main.css:278-281`) | conforme a regra |
| `.mk-chave-fantasma` | sim (`main.css:318-323`) | global | sim | ok |
| `.mk-aba`/`.mk-aba-ativa` | **não** | global | não (seletor de estado) | sem affordance |
| `.ilha-atividades-linha` | sim, borda ciano | global | não | ok |
| `.mk-espelho-aba` | sim | global | não | ok |
| `.ilha-espelho-aba` (legado) | — | — | — | morto (#63) |
| `.mk-lista-item` (conversas) | sim | global | não | ok |

- **31** `App.tsx:709-768` ícones da dock — baixa — a aba ativa muda só a cor do ícone; dar fundo Tecla também.
- **32** `main.css:365-380` `.mk-aba` — média — sem hover: `.mk-aba:not(.mk-aba-ativa):hover { background: var(--mk-tecla) }`.
- **33** `main.css:71-77` — baixa — conferir o anel de foco sobre `.mk-aba-fechar` (16×16).

## 4. Abas de conversa

- **34** `main.css:363-380` — alta — `.mk-aba-ativa` só muda fundo para Tecla e texto para Prata; não existe filete ciano.
- **35** Fundo da aba ativa (`#232326`) contra o painel (`#1a1a1c`): ~1,04:1 — a caixa da aba não se destaca, só o texto.
- **36** Correção: `box-shadow: inset 0 -2px 0 var(--mk-ciano)` em `.mk-aba-ativa` (mesmo vocabulário de `.mk-lista-item-ativa`, `main.css:475`) e texto em Texto (`#f4f4f5`).

## 5. Fontes fora da escala (10/11/13/14/15/22)

- **37** `App.tsx:621` (wordmark 12px — deveria ser serigrafia 10px), `App.tsx:881`, `App.tsx:1201`.
- **38** `espelho.css:61`, `:187`, `:200` — 12px.
- **39** `ilha.css:191`, `:293`, `:575`, `:604`, `:641`, `:654`, `:756`, `:1022` — 12px (vários legados).
- **40** `documentos.css:84` — 12,5px.
- **41** `mesa/mesa.css:195` — 18px.
- **42** Regra: 12px não tem papel na escala — vira label (13) quando é prosa curta, pin/chave (11) quando é leitura de máquina.

## 6. `title` ausente em controle com consequência

- **43** `ToolCard.tsx:80-85` PERMITIR — alta.
- **44** `ToolCard.tsx:86-89` NEGAR — média.
- **45** `App.tsx:953-959` Enviar — baixa.
- **46** `App.tsx:927-936` interromper (rodapé) — média.
- **47** `PainelAgora.tsx:80-87` interromper — média.
- **48** `DockAtividade.tsx:74-77` interromper trabalho (mesa) — média.
- **49** `PainelTerminal.tsx:332-334` encerrar — média.
- **50** Ícones da dock já têm `title`.

## 7. Cards e tamanhos

- **51** `Ilha.tsx:43-67` `gradePalco` — alta — nenhum redimensionamento: 380/1fr/416 fixos em JS; dock 340px fixo em classe; terminal `min(720px,58%)`; nada persistido (só mic/escuta/processamento em `useMikoshiRuntime.ts:12-14`).
- **52** Alças naturais: (i) borda direita de `.ilha-esquerda` (`ilha.css:485-492`); (ii) borda esquerda de `.ilha-trilho` (`ilha.css:845-852`); (iii) entre cabine e espelho (`.ilha-espelho` `flex:1`, `ilha.css:517-527`) → altura em px persistida. A dock (`main.css:525-527`) vira variável CSS lida do `localStorage`.
- **53** `Ajustes.tsx` e `Espelho.tsx` partilham a área `esquerda` — a alça move os dois.

## 8. Conversas e grupos

- **54** `App.tsx:1051-1256` `ListaDeConversas` — agrupa por `c.grupo` e chama `onAgrupar` → `transporte.agruparConversa` (`App.tsx:1002`). Hoje só pelo menu "mover para grupo…" (`App.tsx:1182-1226`).
- **55** alta — zero HTML5 DnD (`draggable`/`onDragStart`/`onDrop` inexistentes).
- **56** `key={c.sessionId}` (`App.tsx:1132`) e `key={sessionId}` (`App.tsx:638`) já estáveis; DnD nativo basta; alvo = `.mk-lista-grupo-cabecalho` (`App.tsx:1117-1127`); destaque = `inset 2px 0 0 var(--mk-ciano)`.
- **57** O menu por teclado já existe; falta só o arrasto.

## 9. O card FASES hoje

- **58** Cabeçalho duplicado: `FASES · N ATIVIDADES` (`CardAtividades.tsx:40`) e `FASES · <projeto> · <título>` (`LinhaDePassos.tsx:106-109`) — alta.
- **59** `TOTAL_TECLAS = 16` (`LinhaDePassos.tsx:17`): com 3 fases, 11 teclas em branco, invisíveis (1,50:1) — alta.
- **60** Linha recolhida ≈34–36px — já perto do alvo.
- **61** Expandido: cabeçalho (~30) + fileira de 44px fixos (`main.css:184-198`) + nomes (~18): a fileira sozinha gasta quase o orçamento inteiro da trilha proposta (~64) — alta.
- **62** `.ilha-atividades` padding 12/18/14, gap 10 — baixa.
- **63** CSS legado morto: `.ilha-fase*` (`ilha.css:285-294`) e `.ilha-espelho-aba*` (`ilha.css:477-484`, `:534-556`) — ~120 linhas.

## 10. Outros achados

- **64** `SeletorMicrofone.tsx` — alta — único componente sem tokens `--mk-*` (zinc/cyan do Tailwind cru): reescrever com `mk-*`.
- **65** `mesa/mesa.css` — média — 31 hex literais quase iguais aos tokens (`#09090b` vs `#0a0a0b`, `#27272a` vs `#2a2a2e`); usar `var(--mk-*)`.
- **66** `components/BarraVoz.tsx` — média — órfão (nenhum import); remover.
- **67** `prefers-reduced-motion` só cobre a dock: `mikoshi-materializar` (`main.css:91-109`), `ilha-pulso` (`ilha.css:123-136`), `ilha-respirar` (`ilha.css:300-316`), `cabine-pulso-quadro` (`ilha.css:259-268`), `ilha-veu-entrar` (`ilha.css:327-336`) não checam — média.
- **68** `Espelho.tsx:334` `.mk-espelho-slug` truncado sem `title` — baixa.
- **69** "✗ negado" em Ocioso no chat (`App.tsx:872`) e em Serigrafia no cartão (`ToolCard.tsx:45`) — baixa — unificar em Serigrafia.
- **70** `.ilha-passo-pulsar` sem reduced-motion (idem #67).
- **71** `documentos.css:146-150` `#232326` literal 4× em vez de `var(--mk-tecla)` — baixa.
- **72** `espelho.css:54` gap 5px, `:172` padding 3px 6px — baixa.

## 11. O AGORA e Ajustes — inventário e proposta da aba CONFIGURAÇÃO

**PainelAgora.tsx hoje:** LED + "há mm:ss" (`:72-75`, estado), frase da fase/status (`:76-78`, estado), pin ferramenta·modelo·esforço (`:79`, estado), interromper (`:80-87`, ação → `trabalho:interromper`), ouvindo (`:89-102`, config no renderer, `localStorage['mikoshi.escuta']`), voz/mudo (`:104-111`, config de sessão → `voz:mudo`), falar (`:113-124`, ação momentânea), dispositivo (`:126-139`, abre Ajustes; mostra o mic ativo), nova conversa (`:141-148`, ação → `chat:nova-conversa`), fechar (`:150-157`, UI).

**Ajustes.tsx hoje:** `SeletorMicrofone` (lista, medidor, checkbox processamento — `localStorage`), iniciar com o Windows (`config:autostart`/`config:pedir-autostart`, `index.ts:423-424,1795`), ela percebe o PC (`config:contexto`/`config:pedir-contexto`, `index.ts:1803-1811`).

**(a) Estado vs configuração.** Estado (LED + há mm:ss, frase da fase, pin ferramenta·modelo, nome do mic ativo) vai para uma faixa fixa no cabeçalho do chat, ao lado do wordmark — sempre visível, sem clique. Interromper continua no rodapé do chat quando há turno rodando (o de O AGORA sai). Nova conversa já é ícone no cabeçalho (o botão duplicado sai). Fechar vira ícone no cabeçalho. Falar (push-to-talk) precisa continuar a um clique — ícone no cabeçalho também.
Viram CONFIGURAÇÃO: ouvindo (escuta contínua), voz (mudo), microfone completo (lista + medidor + processamento), iniciar com o Windows, ela percebe o PC.

**(b) Fusão.** O painel Ajustes inteiro vira o corpo da aba CONFIGURAÇÃO da dock (mesmo molde de `PainelAvisos`). Some o painel lateral `.ilha-ajustes` (`ilha.css:668-756`) e a linha `temEsquerda = selecionada != null || ajustesAberto` (`Ilha.tsx:273`).

**(c) Configurações que existem no processo principal e não têm controle na tela:**

| Fonte | O que controla | Proposta |
|---|---|---|
| `MIKOSHI_MODEL` (`agent.ts:104`, `conversa.ts:71`, `subagenteProjeto.ts:17`) | trava um modelo fixo, desliga o roteador (`roteador.ts`) | seletor "modelo: automático / haiku / sonnet / opus"; canal novo `config:modelo` |
| `MIKOSHI_ESPECULACAO` (`index.ts:683-688`) | o turno adiantado pela fala parcial (`especulacao.ts`) | toggle "responder antes de eu terminar de falar"; `config:especulacao` |
| `MIKOSHI_BACKCHANNEL` (`index.ts:858-861`) | as confirmações curtas enquanto o Jean fala (`backchannel.ts`) | toggle "confirmações curtas enquanto eu falo"; `config:backchannel` |
| `MIKOSHI_USAR_API` (`env.ts:29`) | API paga em vez da assinatura | **não expor** — risco de gasto |
| modo discreto (`contexto.ts:130`) | derivado de reunião/tela cheia, sem flag manual | seria feature nova (`config:discreto-manual`), não exposição |

## Ordem sugerida de ondas

- **Onda 1 — troca de token e atributo, risco quase zero:** contraste (#18, #20, #22, #23, #24, #26), `title` (#43–49), cursor global (#28) + SeletorMicrofone (#27), filete da aba ativa (#34–36), hover da aba (#32), ícone ativo da dock com fundo (#31), reduced-motion (#67, #70).
- **Onda 2 — os pedidos estruturais:** alças de redimensionar + persistência (#51–53); arrastar conversa para grupo (#54–57); card FASES como trilha de pontos (#58–62, resolve #20/#21 de graça).
- **Onda 3 — consistência e limpeza:** CONFIGURAÇÃO no lugar de O AGORA + Ajustes (§11); tokens em `SeletorMicrofone` (#64) e `mesa.css` (#65); remover `BarraVoz.tsx` (#66) e o CSS legado (#63); 12px soltos (#37–41); espaçamentos ímpares (#72).
